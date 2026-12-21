import { BoxGeometry, Color, IcosahedronGeometry, MeshBasicMaterial, Vector3 } from 'three';
import type { BufferGeometry, InstancedMesh, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { Prim } from '../world/superstructure/cellGen';
import { crowdFigures, FIGURE_STRIDE } from './crowds';
import { writeBasis } from './trainVisuals';
import { dynamicMesh } from './trafficVisuals';

/**
 * Lantern City's crowds (T3, D162): figures on bridges, ledges, landmark girders and roofs, from
 * each streamed cell part as it is shown. Nearest first, under the people budget (train riders take
 * theirs first): within `nearRange` a small hooded model (legs, coat, head and a pack on the back, so
 * which way it faces reads), to `farRange` a flat dark silhouette facing the camera, none beyond. A
 * share pace to and fro; within `turnRange` they turn toward the glider. Two draw calls.
 */
export class CrowdVisuals {
  private readonly near: InstancedMesh;
  private readonly far: InstancedMesh;
  private readonly sources = new Map<string, { data: Float32Array; min: Vector3; max: Vector3 }>();
  /** Candidates this frame: distance², source data, figure index. */
  private dist = new Float32Array(4096);
  private data: Float32Array[] = [];
  private index = new Int32Array(4096);
  private order = new Int32Array(4096);
  private readonly cam = new Vector3();
  private readonly focus = new Vector3();
  private readonly p = new Vector3();
  private readonly r = new Vector3();
  private readonly u = new Vector3(0, 1, 0);
  private readonly f = new Vector3();
  private readonly coats: Color[];
  /** Figures drawn last frame (near + far), and how many stand in the cells shown. */
  drawn = 0;
  total = 0;

  constructor(
    scene: Scene,
    private readonly origin: FloatingOrigin,
  ) {
    const c = tuning.trials.living.crowds;
    const cap = c.maxPeople;
    this.near = dynamicMesh(personGeometry(), new MeshBasicMaterial({ color: 0xffffff }), cap, 'crowds:near');
    this.far = dynamicMesh(new BoxGeometry(1, 1, 1).deleteAttribute('uv').deleteAttribute('normal'), new MeshBasicMaterial({ color: c.silhouetteColor }), cap, 'crowds:far');
    this.far.instanceColor = null;
    this.coats = c.coatColors.map((hex) => new Color(hex));
    scene.add(this.near, this.far);
  }

  /** A cell part was shown (its prims) or hidden (null). Only towers ('h') and kit ('m') carry people. */
  setPart(id: string, part: 'h' | 'm' | 's', i: number, j: number, k: number, prims: readonly Prim[] | null): void {
    if (part === 's') return;
    if (!prims) {
      if (this.sources.delete(id)) this.recount();
      return;
    }
    const data = crowdFigures(prims, i, j, k, part);
    if (data.length === 0) return;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (let q = 0; q < data.length; q += FIGURE_STRIDE) {
      min.min(this.p.set(data[q]!, data[q + 1]!, data[q + 2]!));
      max.max(this.p);
    }
    this.sources.set(id, { data, min, max });
    this.recount();
  }

  private recount(): void {
    let n = 0;
    for (const s of this.sources.values()) n += s.data.length / FIGURE_STRIDE;
    this.total = n;
  }

  /** Per frame: camera and glider (local), sim time (s), and how many people may be drawn. */
  update(cameraLocal: Vector3, focusLocal: Vector3 | null, time: number, budget: number): void {
    const c = tuning.trials.living.crowds;
    const o = this.origin.offset;
    this.cam.copy(cameraLocal).add(o);
    const hasFocus = focusLocal !== null;
    if (focusLocal) this.focus.copy(focusLocal).add(o);
    const far2 = c.farRange * c.farRange;
    const near2 = c.nearRange * c.nearRange;
    // Gather everything within farRange.
    let n = 0;
    this.data.length = 0;
    for (const s of this.sources.values()) {
      const dx = Math.max(s.min.x - this.cam.x, 0, this.cam.x - s.max.x);
      const dy = Math.max(s.min.y - this.cam.y, 0, this.cam.y - s.max.y);
      const dz = Math.max(s.min.z - this.cam.z, 0, this.cam.z - s.max.z);
      if (dx * dx + dy * dy + dz * dz > far2) continue;
      const d = s.data;
      for (let q = 0; q < d.length; q += FIGURE_STRIDE) {
        const ex = d[q]! - this.cam.x;
        const ey = d[q + 1]! - this.cam.y;
        const ez = d[q + 2]! - this.cam.z;
        const d2 = ex * ex + ey * ey + ez * ez;
        if (d2 > far2) continue;
        if (n === this.dist.length) this.grow();
        this.dist[n] = d2;
        this.data[n] = d;
        this.index[n] = q;
        n++;
      }
    }
    // Over budget: the nearest win.
    const limit = Math.max(0, Math.min(budget, c.maxPeople));
    let count = n;
    if (n > limit) {
      for (let q = 0; q < n; q++) this.order[q] = q;
      const sorted = this.order.subarray(0, n).sort((a, b) => this.dist[a]! - this.dist[b]!);
      count = limit;
      this.order.set(sorted.subarray(0, count));
    } else {
      for (let q = 0; q < n; q++) this.order[q] = q;
    }
    const nm = this.near.instanceMatrix.array as Float32Array;
    const nc = this.near.instanceColor!.array as Float32Array;
    const fm = this.far.instanceMatrix.array as Float32Array;
    let nn = 0;
    let nf = 0;
    const turn2 = c.turnRange * c.turnRange;
    for (let w = 0; w < count; w++) {
      const slot = this.order[w]!;
      const d = this.data[slot]!;
      const q = this.index[slot]!;
      const phase = d[q + 6]! * Math.PI * 2;
      // Pacing to and fro along its edge, facing the way it walks.
      let yaw = d[q + 3]!;
      let x = d[q]!;
      let z = d[q + 2]!;
      const pace = d[q + 7]!;
      if (pace > 0) {
        const s = (c.paceSpeed / pace) * time + phase;
        const py = d[q + 8]!;
        x += -Math.sin(py) * pace * Math.sin(s);
        z += -Math.cos(py) * pace * Math.sin(s);
        yaw = Math.cos(s) >= 0 ? py : py + Math.PI;
      } else {
        yaw += c.glance * Math.sin(time * c.glanceRate * Math.PI * 2 + phase);
      }
      const h = d[q + 4]!;
      const wd = d[q + 5]!;
      this.p.set(x - o.x, d[q + 1]! - o.y, z - o.z);
      if (this.dist[slot]! <= near2) {
        if (hasFocus) {
          const gx = this.focus.x - x;
          const gz = this.focus.z - z;
          const g2 = gx * gx + gz * gz + (this.focus.y - d[q + 1]!) ** 2;
          if (g2 < turn2) {
            const k = 1 - smooth((Math.sqrt(g2) - c.turnFull) / Math.max(1e-3, c.turnRange - c.turnFull));
            yaw = lerpAngle(yaw, Math.atan2(-gx, -gz), k);
          }
        }
        // Forward is -z at yaw 0 (the heading convention); the model's pack is on its back (+z).
        this.r.set(Math.cos(yaw), 0, -Math.sin(yaw));
        this.f.set(Math.sin(yaw), 0, Math.cos(yaw));
        const across = h * (wd / MODEL_WIDTH);
        writeBasis(nm, nn, this.p, this.r, this.u, this.f, across, h, across, 0, 0, 0);
        const coat = this.coats[Math.floor(d[q + 9]! * this.coats.length) % this.coats.length]!;
        nc[nn * 3] = coat.r;
        nc[nn * 3 + 1] = coat.g;
        nc[nn * 3 + 2] = coat.b;
        nn++;
      } else {
        // A flat silhouette turned to the camera.
        const fx = this.cam.x - x;
        const fz = this.cam.z - z;
        const fl = Math.hypot(fx, fz) || 1;
        this.f.set(fx / fl, 0, fz / fl);
        this.r.set(this.f.z, 0, -this.f.x);
        writeBasis(fm, nf, this.p, this.r, this.u, this.f, wd, h, 0.05, 0, h / 2, 0);
        nf++;
      }
    }
    this.near.count = nn;
    this.near.visible = nn > 0;
    this.near.instanceMatrix.needsUpdate = true;
    this.near.instanceColor!.needsUpdate = true;
    this.far.count = nf;
    this.far.visible = nf > 0;
    this.far.instanceMatrix.needsUpdate = true;
    this.drawn = nn + nf;
  }

  private grow(): void {
    const size = this.dist.length * 2;
    const dist = new Float32Array(size);
    dist.set(this.dist);
    this.dist = dist;
    const index = new Int32Array(size);
    index.set(this.index);
    this.index = index;
    this.order = new Int32Array(size);
  }
}

/** Shoulder width of the model at 1 m tall: figures are scaled by height, and across by their width over this. */
const MODEL_WIDTH = 0.3;

/** A hooded figure 1 m tall, feet at the origin, facing -z: legs, coat, shoulders, head, and a pack on the back. */
function personGeometry(): BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
  const head = new IcosahedronGeometry(0.075, 0).scale(0.9, 1.1, 0.95).translate(0, 0.9, 0);
  const parts = [
    box(0.09, 0.46, 0.1, -0.06, 0.23, 0),
    box(0.09, 0.46, 0.1, 0.06, 0.23, 0),
    box(0.26, 0.36, 0.16, 0, 0.62, 0),
    box(MODEL_WIDTH, 0.06, 0.17, 0, 0.78, 0),
    head,
    box(0.18, 0.2, 0.08, 0, 0.64, 0.12),
  ].map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.deleteAttribute('normal');
    return n;
  });
  return mergeGeometries(parts)!;
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
