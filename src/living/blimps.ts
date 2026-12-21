import { BoxGeometry, InstancedBufferAttribute, MeshStandardMaterial, PlaneGeometry, SphereGeometry, Vector3 } from 'three';
import type { InstancedMesh, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { signMaterial } from '../city/signMaterial';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { hashString } from '../core/rng';
import { applyRim } from '../render/lighting';
import { tuning } from '../tuning';
import { RailLoop } from '../world/train';
import type { BlimpLoop } from './layout';
import { dynamicMesh } from './trafficVisuals';
import { writeBasis } from './trainVisuals';

/**
 * Ad blimps (T3, trials doc, The living city: Ambient; D155): slow airships drifting round avenue
 * loops high in the city, each with an animated glyph billboard down both flanks. Their place is a
 * function of time alone (the rail system's arc-length loop), so they move the same whether or not
 * anyone is near. They don't collide and aren't grapple targets.
 */
export class Blimps {
  readonly loops: RailLoop[];

  constructor(defs: readonly BlimpLoop[]) {
    this.loops = defs.map((d) => new RailLoop({ id: d.id, points: d.points, pylonSpacing: Infinity, trains: [] }));
  }

  /** Absolute center and unit heading of blimp `i` at a time. */
  poseAt(i: number, time: number, outPos: Vector3, outDir: Vector3): void {
    this.loops[i]!.sample(tuning.trials.living.blimps.speed * time, outPos, outDir);
  }
}

const PALETTE = ['magentaColor', 'cyanColor', 'violetColor', 'amberColor', 'pinkColor'] as const;

/** One instanced mesh for the bodies, one for the billboards (sign quads). Two draw calls. */
export class BlimpVisuals {
  private readonly bodies: InstancedMesh;
  private readonly panels: InstancedMesh;
  private readonly p = new Vector3();
  private readonly f = new Vector3();
  private readonly u = new Vector3();
  private readonly r = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(
    scene: Scene,
    private readonly blimps: Blimps,
    private readonly origin: FloatingOrigin,
  ) {
    const b = tuning.trials.living.blimps;
    const n = blimps.loops.length;
    // A long envelope (unit size, nose toward +z) with a cross of tail fins; scaled per instance.
    const envelope = new SphereGeometry(0.5, 28, 14);
    const finV = new BoxGeometry(0.02, 0.45, 0.16).translate(0, 0.28, -0.42);
    const finH = new BoxGeometry(0.45, 0.02, 0.16).translate(0, 0, -0.42);
    const gondola = new BoxGeometry(0.22, 0.12, 0.26).translate(0, -0.52, 0.05);
    const parts = [envelope, finV, finH, gondola].map((g) => g.deleteAttribute('uv').toNonIndexed());
    this.bodies = dynamicMesh(mergeGeometries(parts, false)!, applyRim(new MeshStandardMaterial({ color: b.bodyColor, roughness: 0.5, metalness: 0.3 })), Math.max(1, n), 'blimps');
    this.bodies.instanceColor = null;
    this.panels = dynamicMesh(new PlaneGeometry(1, 1), signMaterial(), Math.max(1, n * 2), 'blimps:billboards');
    // Each billboard: style 1 (billboard), a seed, its aspect, not the glyph sheet (D134).
    const sign = new Float32Array(n * 2 * 4);
    const pal = tuning.trials.palette;
    const glow = tuning.trials.city.signIntensity;
    const color = this.panels.instanceColor!.array as Float32Array;
    for (let i = 0; i < n * 2; i++) {
      const seed = hashString(`blimp:${i}`) % 9973;
      sign.set([1, seed, (b.size[2] * b.panel[0]) / (b.size[1] * b.panel[1]), 0], i * 4);
      const hex = pal[PALETTE[Math.floor(i / 2) % PALETTE.length]!];
      color.set([(((hex >> 16) & 255) / 255) * glow, (((hex >> 8) & 255) / 255) * glow, ((hex & 255) / 255) * glow], i * 3);
    }
    this.panels.geometry.setAttribute('aSign', new InstancedBufferAttribute(sign, 4));
    this.panels.instanceColor!.needsUpdate = true;
    scene.add(this.bodies, this.panels);
  }

  /** Billboards drawn (they count against the sign budget). */
  get signQuads(): number {
    return this.blimps.loops.length * 2;
  }

  update(time: number): void {
    const b = tuning.trials.living.blimps;
    const [w, h, l] = b.size;
    const bm = this.bodies.instanceMatrix.array as Float32Array;
    const pm = this.panels.instanceMatrix.array as Float32Array;
    const o = this.origin.offset;
    const n = this.blimps.loops.length;
    for (let i = 0; i < n; i++) {
      this.blimps.poseAt(i, time, this.p, this.f);
      this.p.sub(o);
      // Level flight: forward flattened, right and up from it.
      this.f.y = 0;
      this.f.normalize();
      this.r.crossVectors(this.up, this.f).normalize();
      this.u.crossVectors(this.f, this.r);
      writeBasis(bm, i, this.p, this.r, this.u, this.f, w, h, l, 0, 0, 0);
      for (const side of [-1, 1]) {
        // A plane spans its local x and y: along the blimp and up its flank, facing out.
        writeBasis(pm, i * 2 + (side > 0 ? 1 : 0), this.p, this.f, this.u, this.r, l * b.panel[0], h * b.panel[1], 1, 0, 0, side * (w / 2 + 0.4));
      }
    }
    this.bodies.count = n;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.panels.count = n * 2;
    this.panels.instanceMatrix.needsUpdate = true;
  }
}
