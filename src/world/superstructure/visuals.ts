import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { BufferGeometry, Material, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../../core/floatingOrigin';
import { applyRim } from '../../render/lighting';
import type { QualityPreset } from '../../tuning';
import { tuning } from '../../tuning';
import type { WakeLook } from '../../wake/wakeMaterial';
import type { PaletteDef } from '../district';
import { tagWakeGroup } from '../districtGeometry';
import { signMaterial, spillMaterial } from '../../city/signMaterial';
import { allocateSigns } from './signBudget';
import { cellKey } from './cellGen';
import type { CellContent, Prim } from './cellGen';
import { boxDistance } from './streamer';
import type { CellStreamer } from './streamer';

/**
 * Draws the streamed superstructure (M1.5, D95): one instanced mesh per kind of thing, so the
 * whole structure costs about ten draw calls however many cells are shown.
 *
 * Every cell within the huge radius shows its huge forms; nearer cells add the medium kit, then the
 * small detail. Wall panels are shown per patch at three levels of detail (D95: Borg-like panels):
 * raised greebles near, plain plates further, only the major plates further still.
 *
 * Instances are written relative to an anchor near the camera, so precision holds however far
 * the wanderer goes; the anchor moves (and every instance is rewritten) only after long travel.
 */

type ApplyWake = <T extends MeshStandardMaterial | MeshBasicMaterial>(m: T, look: WakeLook) => T;

/** An instance color straight from a prim's tint (signs and their spill). */
function glowFrom(c: Float32Array, slot: number, p: Prim, k: number): void {
  const t = p.tint ?? [1, 1, 1];
  c[slot * 3] = t[0]! * k;
  c[slot * 3 + 1] = t[1]! * k;
  c[slot * 3 + 2] = t[2]! * k;
}

/** An instanced mesh holding blocks of instances, one block per cell part, compacted on removal. */
class Pool {
  readonly mesh: InstancedMesh;
  private capacity: number;
  private count = 0;
  private readonly blocks = new Map<string, { start: number; length: number }>();
  private dirty = false;
  private readonly extraSize: number;

  constructor(
    readonly name: string,
    geometry: BufferGeometry,
    material: Material,
    capacity: number,
    extra?: { name: string; size: number },
  ) {
    this.capacity = capacity;
    this.extraSize = extra?.size ?? 0;
    if (extra) geometry.setAttribute(extra.name, new InstancedBufferAttribute(new Float32Array(capacity * extra.size), extra.size));
    this.extraName = extra?.name ?? '';
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.userData.noRebase = true;
    this.mesh.name = `superstructure:${name}`;
  }
  private readonly extraName: string;

  get instances(): number {
    return this.count;
  }

  has(id: string): boolean {
    return this.blocks.has(id);
  }

  private grow(need: number): void {
    let cap = this.capacity;
    while (cap < need) cap *= 2;
    const m = new Float32Array(cap * 16);
    m.set(this.mesh.instanceMatrix.array as Float32Array);
    this.mesh.instanceMatrix = new InstancedBufferAttribute(m, 16);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const c = new Float32Array(cap * 3);
    c.set(this.mesh.instanceColor!.array as Float32Array);
    this.mesh.instanceColor = new InstancedBufferAttribute(c, 3);
    if (this.extraSize) {
      const e = new Float32Array(cap * this.extraSize);
      e.set(this.mesh.geometry.getAttribute(this.extraName).array as Float32Array);
      this.mesh.geometry.setAttribute(this.extraName, new InstancedBufferAttribute(e, this.extraSize));
    }
    this.capacity = cap;
  }

  /** Adds a block of `n` instances; `write(slot, q)` fills instance `slot` from item `q`. */
  add(id: string, n: number, write: (m: Float32Array, c: Float32Array, e: Float32Array | null, slot: number, q: number) => void): void {
    if (this.blocks.has(id) || n === 0) return;
    if (this.count + n > this.capacity) this.grow(this.count + n);
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const c = this.mesh.instanceColor!.array as Float32Array;
    const e = this.extraSize ? (this.mesh.geometry.getAttribute(this.extraName).array as Float32Array) : null;
    for (let q = 0; q < n; q++) write(m, c, e, this.count + q, q);
    this.blocks.set(id, { start: this.count, length: n });
    this.count += n;
    this.dirty = true;
  }

  remove(id: string): void {
    const b = this.blocks.get(id);
    if (!b) return;
    this.blocks.delete(id);
    const end = b.start + b.length;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    m.copyWithin(b.start * 16, end * 16, this.count * 16);
    const c = this.mesh.instanceColor!.array as Float32Array;
    c.copyWithin(b.start * 3, end * 3, this.count * 3);
    if (this.extraSize) {
      const e = this.mesh.geometry.getAttribute(this.extraName).array as Float32Array;
      e.copyWithin(b.start * this.extraSize, end * this.extraSize, this.count * this.extraSize);
    }
    for (const other of this.blocks.values()) if (other.start > b.start) other.start -= b.length;
    this.count -= b.length;
    this.dirty = true;
  }

  /** Moves every instance by -delta (the anchor moved by +delta). */
  shift(dx: number, dy: number, dz: number): void {
    const m = this.mesh.instanceMatrix.array as Float32Array;
    for (let q = 0; q < this.count; q++) {
      const o = q * 16;
      m[o + 12] = m[o + 12]! - dx;
      m[o + 13] = m[o + 13]! - dy;
      m[o + 14] = m[o + 14]! - dz;
    }
    this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.count = this.count;
    // An empty pool costs no draw call (the M1.5 superstructure never fills the city's pools).
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    if (this.extraSize) this.mesh.geometry.getAttribute(this.extraName).needsUpdate = true;
  }
}

/** Box, yawed: column-major T * Ry * S relative to the anchor. */
function writeBox(m: Float32Array, slot: number, p: Prim, ax: number, ay: number, az: number): void {
  const o = slot * 16;
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  m[o] = c * p.sx;
  m[o + 1] = 0;
  m[o + 2] = -s * p.sx;
  m[o + 3] = 0;
  m[o + 4] = 0;
  m[o + 5] = p.sy;
  m[o + 6] = 0;
  m[o + 7] = 0;
  m[o + 8] = s * p.sz;
  m[o + 9] = 0;
  m[o + 10] = c * p.sz;
  m[o + 11] = 0;
  m[o + 12] = p.x - ax;
  m[o + 13] = p.y - ay;
  m[o + 14] = p.z - az;
  m[o + 15] = 1;
}

/** Three columns and a translation. */
function writeColumns(m: Float32Array, slot: number, c0: number[], c1: number[], c2: number[], x: number, y: number, z: number): void {
  const o = slot * 16;
  m[o] = c0[0]!;
  m[o + 1] = c0[1]!;
  m[o + 2] = c0[2]!;
  m[o + 3] = 0;
  m[o + 4] = c1[0]!;
  m[o + 5] = c1[1]!;
  m[o + 6] = c1[2]!;
  m[o + 7] = 0;
  m[o + 8] = c2[0]!;
  m[o + 9] = c2[1]!;
  m[o + 10] = c2[2]!;
  m[o + 11] = 0;
  m[o + 12] = x;
  m[o + 13] = y;
  m[o + 14] = z;
  m[o + 15] = 1;
}

/** Ring: torus template in xy (axis z), turned (not mirrored) to the ring's axis. */
function writeRing(m: Float32Array, slot: number, p: Prim, ax: number, ay: number, az: number): void {
  const r = p.sx;
  if (p.axis === 2) writeColumns(m, slot, [r, 0, 0], [0, r, 0], [0, 0, r], p.x - ax, p.y - ay, p.z - az);
  else if (p.axis === 1) writeColumns(m, slot, [r, 0, 0], [0, 0, r], [0, -r, 0], p.x - ax, p.y - ay, p.z - az);
  else writeColumns(m, slot, [0, 0, -r], [0, r, 0], [r, 0, 0], p.x - ax, p.y - ay, p.z - az);
}

/** Tank: cylinder template along y (diameter 1, length 1), turned to its axis. */
function writeTank(m: Float32Array, slot: number, p: Prim, ax: number, ay: number, az: number): void {
  const d = p.sx;
  const l = p.sy;
  if (p.axis === 1) writeColumns(m, slot, [d, 0, 0], [0, l, 0], [0, 0, d], p.x - ax, p.y - ay, p.z - az);
  else if (p.axis === 0) writeColumns(m, slot, [0, -d, 0], [l, 0, 0], [0, 0, d], p.x - ax, p.y - ay, p.z - az);
  else writeColumns(m, slot, [d, 0, 0], [0, 0, l], [0, -d, 0], p.x - ax, p.y - ay, p.z - az);
}

/** Panel greeble: template faces +z; turned so +z is the face's outward normal. */
function writePanel(m: Float32Array, slot: number, p: Prim, ax: number, ay: number, az: number): void {
  const n = [0, 0, 0];
  n[p.axis] = p.win >= 0 ? 1 : -1;
  const ua = p.axis === 0 ? 2 : 0;
  const va = p.axis === 1 ? 2 : 1;
  const u = [0, 0, 0];
  const v = [0, 0, 0];
  u[ua] = 1;
  v[va] = 1;
  // Keep it a rotation: (u x v) . n must be +1.
  const cx = u[1]! * v[2]! - u[2]! * v[1]!;
  const cy = u[2]! * v[0]! - u[0]! * v[2]!;
  const cz = u[0]! * v[1]! - u[1]! * v[0]!;
  if (cx * n[0]! + cy * n[1]! + cz * n[2]! < 0) u[ua] = -1;
  const size = [p.sx, p.sy, p.sz];
  const su = size[ua]!;
  const sv = size[va]!;
  const sn = size[p.axis]!;
  writeColumns(
    m,
    slot,
    u.map((x) => x * su),
    v.map((x) => x * sv),
    n.map((x) => x * sn),
    p.x - ax,
    p.y - ay,
    p.z - az,
  );
}

/** A raised-plate greeble on a unit panel facing +z (LOD 0). */
function greebleGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  parts.push(new BoxGeometry(1, 1, 1));
  const raised = new BoxGeometry(0.64, 0.6, 0.5);
  raised.translate(0.04, 0, 0.5);
  parts.push(raised);
  const rail = new BoxGeometry(0.07, 0.86, 0.35);
  rail.translate(-0.41, 0, 0.5);
  parts.push(rail);
  const nub = new BoxGeometry(0.12, 0.12, 0.6);
  nub.translate(-0.41, 0.36, 0.55);
  parts.push(nub);
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

/**
 * Straylight windows (D95): a grid of small windows on a cluster part's faces, a seeded share of
 * them lit, dim while dormant and full once awake. Computed in the shader from the part's own
 * scaled local position, so they hold still under the floating origin.
 */
/**
 * D163: shared by every window material: wall time (s) and the window figures (share, drift rate
 * range in Hz). main.ts sets them each frame from tuning, so the sliders apply live.
 */
export const windowClock = { winTime: { value: 0 }, winFigures: { value: [0, 0, 0] } };

function applyWindows(material: MeshStandardMaterial): MeshStandardMaterial {
  const w = tuning.superstructure.windows;
  const uniforms = {
    winCell: { value: [w.cell[0], w.cell[1]] },
    winSize: { value: [w.size[0], w.size[1]] },
    winLit: { value: w.lit },
    winColor: { value: new Color(w.color).multiplyScalar(w.intensity) },
    ...windowClock,
  };
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWin;\nvarying vec3 vWinLocal;\nvarying vec3 vWinNormal;\nvarying vec2 vWin;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vWinLocal = transformed * vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
        #else
          vWinLocal = transformed;
        #endif
        vWinNormal = objectNormal;
        vWin = aWin;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec2 winCell;
        uniform vec2 winSize;
        uniform float winLit;
        uniform vec3 winColor;
        uniform float winTime;
        uniform vec3 winFigures;
        varying vec3 vWinLocal;
        varying vec3 vWinNormal;
        varying vec2 vWin;
        float winHash( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if ( vWin.x > 0.0 ) {
          vec3 an = abs( vWinNormal );
          vec2 uv = an.x > 0.5 ? vWinLocal.zy : an.z > 0.5 ? vWinLocal.xy : vec2( -1000.0 );
          vec2 cell = floor( uv / winCell );
          vec2 f = fract( uv / winCell );
          float inside = step( abs( f.x - 0.5 ), winSize.x * 0.5 ) * step( abs( f.y - 0.5 ), winSize.y * 0.5 );
          float lit = step( winHash( vec3( cell, vWin.y * 97.0 + sign( dot( vWinNormal, vec3( 1.0, 2.0, 3.0 ) ) ) ) ), winLit );
          #ifdef SMALL_LIGHT_WAKE
            float winWake = wakeAmount;
          #else
            float winWake = 0.0;
          #endif
          // D163: someone in a share of the lit windows, drifting slowly across it (head and shoulders).
          float fig = 0.0;
          if ( winFigures.x > 0.0 && lit * inside > 0.5 ) {
            float h2 = winHash( vec3( cell.yx, vWin.y * 13.0 + 5.0 ) );
            if ( h2 < winFigures.x ) {
              vec2 wm = winCell * winSize;
              vec2 wp = ( ( f - 0.5 ) / winSize + 0.5 ) * wm;
              float rate = mix( winFigures.y, winFigures.z, h2 / winFigures.x );
              float x = wm.x * ( 0.5 + 0.3 * sin( winTime * rate * 6.2832 + h2 * 40.0 ) );
              float head = step( length( wp - vec2( x, wm.y * 0.62 ) ), 0.13 );
              float body = step( abs( wp.x - x ), 0.23 ) * step( wp.y, wm.y * 0.47 );
              fig = max( head, body );
            }
          }
          totalEmissiveRadiance += winColor * inside * lit * ( 1.0 - 0.88 * fig ) * vWin.x * mix( 0.35, 1.0, winWake );
        }`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|small-light-windows`;
  return material;
}

interface CellState {
  i: number;
  j: number;
  k: number;
  key: string;
  /** Shown parts: huge, medium, small. */
  h: boolean;
  m: boolean;
  s: boolean;
  /** Per panel patch: -1 hidden, else the LOD shown. */
  panels: Int8Array | null;
}

export interface SuperstructureVisualsOptions {
  palette: PaletteDef;
  applyWake: ApplyWake;
  quality: QualityPreset;
}

export class SuperstructureVisuals {
  private readonly pools: Record<'huge' | 'ring' | 'kit' | 'tank' | 'cable' | 'light' | 'panel0' | 'panel1' | 'neon' | 'sign' | 'spill', Pool>;
  private readonly cells = new Map<string, CellState>();
  /** Absolute anchor the instances are written relative to. */
  private readonly anchor = new Vector3();
  private readonly lastEval = new Vector3(Infinity, 0, 0);
  private readonly cam = new Vector3();
  private queue: Array<{ d: number; state: CellState; part: 'h' | 'm' | 's' }> = [];
  private head = 0;
  private quality: QualityPreset;
  private readonly lightColors: Color[];
  /** Sign budget (D134): each shown cell part's signs, and how many of them are drawn now. */
  private readonly signSources = new Map<string, { st: CellState; prims: Prim[] }>();
  private readonly signShown = new Map<string, number>();
  private signsDirty = false;
  /** D162: told when a cell part is shown (its prims) or hidden (null): Lantern City's crowds stand on them. */
  onPart: ((id: string, part: 'h' | 'm' | 's', i: number, j: number, k: number, prims: readonly Prim[] | null) => void) | null = null;

  constructor(
    scene: Scene,
    private readonly streamer: CellStreamer,
    private readonly origin: FloatingOrigin,
    options: SuperstructureVisualsOptions,
  ) {
    const t = tuning.superstructure;
    const pal = options.palette;
    const aw = pal.awake;
    const look = (d: number, a: number) => ({ dormant: new Color(d), awake: new Color(a) });
    const std = (roughness: number, metalness: number) => applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness, metalness }));
    const structure = options.applyWake(std(0.75, 0.35), look(pal.metal, aw.metal));
    // Huge forms can carry windows too (Lantern City's towers, T2); M1.5's never do (win 0).
    const hugeMaterial = options.applyWake(applyWindows(std(0.75, 0.35)), look(pal.metal, aw.metal));
    const neonMaterial = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const dark = options.applyWake(std(0.85, 0.25), look(pal.dark, aw.dark));
    const kit = options.applyWake(applyWindows(std(0.8, 0.3)), look(pal.rock, aw.rock));
    const lightMaterial = options.applyWake(new MeshBasicMaterial({ color: 0xffffff }), {
      dormant: new Color(0.45, 0.45, 0.45),
      awake: new Color(1, 1, 1).multiplyScalar(t.lightIntensity),
      awakeEmissive: new Color(0, 0, 0),
    });
    const box = () => tagWakeGroup(new BoxGeometry(1, 1, 1), 0);
    this.pools = {
      huge: new Pool('huge', box(), hugeMaterial, 8192, { name: 'aWin', size: 2 }),
      ring: new Pool('ring', tagWakeGroup(new TorusGeometry(1, t.ring.tube, t.ring.segments[1], t.ring.segments[0]), 0), structure, 256),
      kit: new Pool('kit', box(), kit, 32768, { name: 'aWin', size: 2 }),
      tank: new Pool('tank', tagWakeGroup(new CylinderGeometry(0.5, 0.5, 1, t.tank.segments, 1), 0), structure, 2048),
      cable: new Pool('cable', box(), dark, 8192),
      light: new Pool('light', box(), lightMaterial, 8192),
      panel0: new Pool('panel0', tagWakeGroup(greebleGeometry(), 0), dark, 8192),
      panel1: new Pool('panel1', box(), dark, 16384),
      // Lantern City (T2): neon strips and beacons, sign faces and their light spill.
      neon: new Pool('neon', box(), neonMaterial, 1024),
      sign: new Pool('sign', new PlaneGeometry(1, 1), signMaterial(), 256, { name: 'aSign', size: 4 }),
      spill: new Pool('spill', new PlaneGeometry(1, 1), spillMaterial(), 256),
    };
    this.pools.spill.mesh.renderOrder = 2;
    for (const p of Object.values(this.pools)) scene.add(p.mesh);
    this.quality = options.quality;
    this.lightColors = [t.light.warmColor, t.light.coolColor, t.light.paleColor].map((c) => new Color(c));
    this.anchor.copy(origin.offset);
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    this.lastEval.set(Infinity, 0, 0);
  }

  get instanceCount(): number {
    return Object.values(this.pools).reduce((n, p) => n + p.instances, 0);
  }

  get cellCount(): number {
    return this.cells.size;
  }

  /** Per frame, with the camera's local position. */
  update(cameraLocal: Vector3): void {
    const t = tuning.superstructure;
    const r = t.radii[this.quality];
    const cam = this.origin.toAbsolute(cameraLocal, this.cam);

    // Re-anchor after long travel: every instance moves by the anchor's change.
    if (cam.distanceTo(this.anchor) > t.reanchorDistance) {
      const dx = cam.x - this.anchor.x;
      const dy = cam.y - this.anchor.y;
      const dz = cam.z - this.anchor.z;
      for (const p of Object.values(this.pools)) p.shift(dx, dy, dz);
      this.anchor.copy(cam);
    }

    if (cam.distanceTo(this.lastEval) > t.lodStep) {
      this.lastEval.copy(cam);
      this.evaluate(cam, r);
    }

    // Apply queued additions, nearest first, within the budget.
    this.drain(cam, r, t.visualBudget);
    this.updatePanels(cam, r);
    if (this.signsDirty) this.allocateSigns(cam);

    const o = this.origin.offset;
    for (const p of Object.values(this.pools)) {
      p.mesh.position.set(this.anchor.x - o.x, this.anchor.y - o.y, this.anchor.z - o.z);
      p.flush();
    }
  }

  /** Shows everything in range now (at load, so the first frame is whole). */
  prime(cameraLocal: Vector3): void {
    const r = tuning.superstructure.radii[this.quality];
    const cam = this.origin.toAbsolute(cameraLocal, this.cam);
    this.lastEval.copy(cam);
    this.evaluate(cam, r);
    this.drain(cam, r, Infinity);
    this.update(cameraLocal);
  }

  private drain(cam: Vector3, r: (typeof tuning.superstructure.radii)[QualityPreset], limit: number): void {
    const t = tuning.superstructure;
    let budget = limit;
    while (budget > 0 && this.head < this.queue.length) {
      const job = this.queue[this.head++]!;
      const st = job.state;
      if (!this.cells.has(st.key)) continue;
      const d = boxDistance(cam, st.i * t.cellSize, st.j * t.cellSize, st.k * t.cellSize, t.cellSize);
      const want = job.part === 'h' ? d <= r.huge : job.part === 'm' ? d <= r.medium : d <= Math.max(r.small, r.panels[2]);
      if (!want || st[job.part]) continue;
      this.show(st, job.part);
      budget--;
    }
  }

  /** Decides which cells show what; hides at once, queues what to show. */
  private evaluate(cam: Vector3, r: (typeof tuning.superstructure.radii)[QualityPreset]): void {
    const t = tuning.superstructure;
    const C = t.cellSize;
    const small = Math.max(r.small, r.panels[2]);
    const seen = new Set<string>();
    this.queue = [];
    this.head = 0;
    const n = Math.ceil(r.huge / C) + 1;
    const ci = Math.floor(cam.x / C);
    const cj = Math.floor(cam.y / C);
    const ck = Math.floor(cam.z / C);
    for (let i = ci - n; i <= ci + n; i++)
      for (let j = cj - n; j <= cj + n; j++)
        for (let k = ck - n; k <= ck + n; k++) {
          const d = boxDistance(cam, i * C, j * C, k * C, C);
          if (d > r.huge) continue;
          const key = cellKey(i, j, k);
          seen.add(key);
          let st = this.cells.get(key);
          if (!st) {
            st = { i, j, k, key, h: false, m: false, s: false, panels: null };
            this.cells.set(key, st);
          }
          if (!st.h) this.queue.push({ d, state: st, part: 'h' });
          if (d <= r.medium) {
            if (!st.m) this.queue.push({ d: d + 1, state: st, part: 'm' });
          } else if (st.m) this.hide(st, 'm');
          if (d <= small) {
            if (!st.s) this.queue.push({ d: d + 2, state: st, part: 's' });
          } else if (st.s) this.hide(st, 's');
        }
    for (const [key, st] of this.cells) {
      if (seen.has(key)) continue;
      this.hide(st, 's');
      this.hide(st, 'm');
      this.hide(st, 'h');
      this.cells.delete(key);
      this.streamer.content.delete(key);
    }
    this.queue.sort((a, b) => a.d - b.d);
    // The camera moved a LOD step: the nearest cells may have changed.
    this.signsDirty = true;
  }

  /** Sign quads the living city draws itself (blimp billboards, D155): kept out of the cells' budget. */
  signReserve = 0;

  /** Sign quads drawn now (the 600 budget, D134), the reserve aside. */
  get signsDrawn(): number {
    let n = 0;
    for (const v of this.signShown.values()) n += v;
    return n;
  }

  /** Signs drawn now, by cell part (debug and tests). */
  get signAllocation(): ReadonlyMap<string, number> {
    return this.signShown;
  }

  /** Signs each shown cell part holds (tests). */
  signsHeld(id: string): number {
    return this.signSources.get(id)?.prims.length ?? 0;
  }

  /**
   * Hands out the sign budget nearest cell first (D134): a cell that gains or loses signs is
   * rewritten; a cell at the budget's edge draws its signs nearest the camera.
   */
  private allocateSigns(cam: Vector3): void {
    this.signsDirty = false;
    const C = tuning.superstructure.cellSize;
    const city = tuning.trials.city;
    const want = allocateSigns(
      [...this.signSources].map(([id, s]) => ({ id, d: boxDistance(cam, s.st.i * C, s.st.j * C, s.st.k * C, C), n: s.prims.length })),
      city.maxSigns - this.signReserve,
    );
    const P = this.pools;
    const a = this.anchor;
    // Release first, so the pools never hold more than the budget.
    for (const [id, n] of want) {
      if ((this.signShown.get(id) ?? 0) === n) continue;
      P.sign.remove(id);
      P.spill.remove(id);
      if (n === 0) this.signShown.delete(id);
    }
    for (const [id, n] of want) {
      if (n === 0 || P.sign.has(id)) continue;
      const all = this.signSources.get(id)!.prims;
      const signs = n >= all.length ? all : [...all].sort((p, q) => Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) - Math.hypot(q.x - cam.x, q.y - cam.y, q.z - cam.z)).slice(0, n);
      P.sign.add(id, signs.length, (m, c, e, slot, q) => {
        const p = signs[q]!;
        writeBox(m, slot, p, a.x, a.y, a.z);
        glowFrom(c, slot, p, 1);
        e![slot * 4] = p.win;
        e![slot * 4 + 1] = p.seed;
        e![slot * 4 + 2] = p.sx / Math.max(0.1, p.sy);
        e![slot * 4 + 3] = 0;
      });
      P.spill.add(id, signs.length, (m, c, _e, slot, q) => {
        const p = signs[q]!;
        const nx = Math.sin(p.yaw);
        const nz = Math.cos(p.yaw);
        // Billboards and pictograms light the wall behind them; blades glow around themselves.
        const back = p.win >= 1 ? -0.4 : 0;
        writeBox(m, slot, { ...p, x: p.x + nx * back, z: p.z + nz * back, sx: p.sx * city.spillScale, sy: p.sy * city.spillScale }, a.x, a.y, a.z);
        glowFrom(c, slot, p, city.spillGlow);
      });
      this.signShown.set(id, n);
    }
  }

  private show(st: CellState, part: 'h' | 'm' | 's'): void {
    const tier = part === 'h' ? 0 : part === 'm' ? 1 : 2;
    const content = this.streamer.get(st.i, st.j, st.k, tier);
    const a = this.anchor;
    const prims = content.prims.filter((p) => p.tier === tier);
    const id = `${st.key}:${part}`;
    const P = this.pools;
    const shades = tuning.superstructure.shade;
    const shade = (c: Float32Array, slot: number, p: Prim) => {
      const v = shades[0] + (shades[1] - shades[0]) * p.shade;
      const t = p.tint;
      c[slot * 3] = v * (t ? t[0]! : 1);
      c[slot * 3 + 1] = v * (t ? t[1]! : 1);
      c[slot * 3 + 2] = v * (t ? t[2]! : 1);
    };
    const of = (kinds: Prim['kind'][]) => prims.filter((p) => kinds.includes(p.kind));
    /** Colors straight from the tint (neon, signs, city lights). */
    const glow = (c: Float32Array, slot: number, p: Prim, k = 1) => {
      const t = p.tint ?? [1, 1, 1];
      c[slot * 3] = t[0]! * k;
      c[slot * 3 + 1] = t[1]! * k;
      c[slot * 3 + 2] = t[2]! * k;
    };
    const neon = of(['neon']);
    P.neon.add(id, neon.length, (m, c, _e, slot, q) => (writeBox(m, slot, neon[q]!, a.x, a.y, a.z), glow(c, slot, neon[q]!)));
    // Signs wait for the budget, which goes to the nearest cells first (allocateSigns, D134).
    const signs = of(['sign']);
    if (signs.length) {
      this.signSources.set(id, { st, prims: signs });
      this.signsDirty = true;
    }
    if (part === 'h') {
      const boxes = of(['spar', 'girder', 'mass', 'cap']);
      P.huge.add(id, boxes.length, (m, c, e, slot, q) => {
        const p = boxes[q]!;
        writeBox(m, slot, p, a.x, a.y, a.z);
        shade(c, slot, p);
        e![slot * 2] = p.win;
        e![slot * 2 + 1] = p.seed;
      });
      const rings = of(['ring']);
      P.ring.add(id, rings.length, (m, c, _e, slot, q) => (writeRing(m, slot, rings[q]!, a.x, a.y, a.z), shade(c, slot, rings[q]!)));
      // Lantern City's cylinder towers are huge forms too.
      const tanks = of(['tank']);
      P.tank.add(id, tanks.length, (m, c, _e, slot, q) => (writeTank(m, slot, tanks[q]!, a.x, a.y, a.z), shade(c, slot, tanks[q]!)));
    } else if (part === 'm') {
      const kit = of(['rib', 'cluster', 'truss']);
      P.kit.add(id, kit.length, (m, c, e, slot, q) => {
        const p = kit[q]!;
        writeBox(m, slot, p, a.x, a.y, a.z);
        shade(c, slot, p);
        e![slot * 2] = p.win;
        e![slot * 2 + 1] = p.seed;
      });
      const tanks = of(['tank']);
      P.tank.add(id, tanks.length, (m, c, _e, slot, q) => (writeTank(m, slot, tanks[q]!, a.x, a.y, a.z), shade(c, slot, tanks[q]!)));
      const cables = of(['cable']);
      P.cable.add(id, cables.length, (m, c, _e, slot, q) => (writeBox(m, slot, cables[q]!, a.x, a.y, a.z), shade(c, slot, cables[q]!)));
    } else {
      const cables = of(['cable']);
      P.cable.add(id, cables.length, (m, c, _e, slot, q) => (writeBox(m, slot, cables[q]!, a.x, a.y, a.z), shade(c, slot, cables[q]!)));
      const lights = of(['light']);
      P.light.add(id, lights.length, (m, c, _e, slot, q) => {
        const p = lights[q]!;
        writeBox(m, slot, p, a.x, a.y, a.z);
        if (p.tint) {
          glow(c, slot, p);
          return;
        }
        const col = this.lightColors[Math.floor(p.shade * this.lightColors.length) % this.lightColors.length]!;
        c[slot * 3] = col.r;
        c[slot * 3 + 1] = col.g;
        c[slot * 3 + 2] = col.b;
      });
      st.panels = new Int8Array(content.patches.length).fill(-1);
    }
    st[part] = true;
    this.onPart?.(id, part, st.i, st.j, st.k, prims);
  }

  private hide(st: CellState, part: 'h' | 'm' | 's'): void {
    if (!st[part]) return;
    const id = `${st.key}:${part}`;
    for (const p of Object.values(this.pools)) p.remove(id);
    if (this.signSources.delete(id)) {
      this.signShown.delete(id);
      this.signsDirty = true;
    }
    if (part === 's' && st.panels) {
      for (let q = 0; q < st.panels.length; q++) this.setPanelLod(st, q, -1, null);
      st.panels = null;
    }
    st[part] = false;
    this.onPart?.(id, part, st.i, st.j, st.k, null);
  }

  /** Panel patches: three levels of detail by distance to each patch. */
  private updatePanels(cam: Vector3, r: (typeof tuning.superstructure.radii)[QualityPreset]): void {
    for (const st of this.cells.values()) {
      if (!st.s || !st.panels) continue;
      const content = this.streamer.content.get(st.key);
      if (!content) continue;
      for (let q = 0; q < st.panels.length; q++) {
        const patch = content.patches[q]!;
        const d = Math.max(0, Math.hypot(cam.x - patch.x, cam.y - patch.y, cam.z - patch.z) - patch.r);
        const lod = d <= r.panels[0] ? 0 : d <= r.panels[1] ? 1 : d <= r.panels[2] ? 2 : -1;
        if (lod !== st.panels[q]) this.setPanelLod(st, q, lod, content);
      }
    }
  }

  private setPanelLod(st: CellState, q: number, lod: number, content: CellContent | null): void {
    const id = `${st.key}:p${q}`;
    this.pools.panel0.remove(id);
    this.pools.panel1.remove(id);
    st.panels![q] = lod;
    if (lod < 0 || !content) return;
    const panels = content.prims.filter((p) => p.kind === 'panel' && p.patch === q && (lod < 2 || p.major));
    const a = this.anchor;
    const shades = tuning.superstructure.shade;
    const pool = lod === 0 ? this.pools.panel0 : this.pools.panel1;
    pool.add(id, panels.length, (m, c, _e, slot, n) => {
      const p = panels[n]!;
      if (lod === 0) writePanel(m, slot, p, a.x, a.y, a.z);
      else writeBox(m, slot, p, a.x, a.y, a.z);
      const v = shades[0] * 0.8 + (shades[1] * 1.1 - shades[0] * 0.8) * p.shade;
      c[slot * 3] = c[slot * 3 + 1] = c[slot * 3 + 2] = v;
    });
  }
}
