import { BoxGeometry, MeshBasicMaterial, Vector3 } from 'three';
import type { InstancedMesh, Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { hashString } from '../core/rng';
import { tuning } from '../tuning';
import type { Train } from '../world/train';
import { CellRng } from '../world/superstructure/cellGen';
import { dynamicMesh } from './trafficVisuals';

/**
 * Lit cars full of silhouettes (T3, trials doc, The living city: Trains; D152). The rail system draws
 * the cars' bodies; this adds a warm window band down each side and dark figures standing in it,
 * banked with the car. Bands are drawn on every car (there are under a hundred); figures only within
 * `figureRange` m. Two draw calls.
 */

/** Writes a box with its own axes (right, up, forward: unit, orthogonal), scaled, at p + offset in those axes. */
export function writeBasis(m: Float32Array, slot: number, p: Vector3, r: Vector3, u: Vector3, f: Vector3, sx: number, sy: number, sz: number, ox: number, oy: number, oz: number): void {
  const o = slot * 16;
  m[o] = r.x * sx;
  m[o + 1] = r.y * sx;
  m[o + 2] = r.z * sx;
  m[o + 3] = 0;
  m[o + 4] = u.x * sy;
  m[o + 5] = u.y * sy;
  m[o + 6] = u.z * sy;
  m[o + 7] = 0;
  m[o + 8] = f.x * sz;
  m[o + 9] = f.y * sz;
  m[o + 10] = f.z * sz;
  m[o + 11] = 0;
  m[o + 12] = p.x + r.x * ox + u.x * oy + f.x * oz;
  m[o + 13] = p.y + r.y * ox + u.y * oy + f.y * oz;
  m[o + 14] = p.z + r.z * ox + u.z * oy + f.z * oz;
  m[o + 15] = 1;
}

interface Figure {
  /** Side (-1, 1), place along the car (m from its middle), height and width (m). */
  side: number;
  along: number;
  h: number;
  w: number;
}

export class TrainVisuals {
  private readonly bands: InstancedMesh;
  private readonly figures: InstancedMesh;
  private readonly cars: Array<{ train: Train; index: number; figures: Figure[] }>;
  private readonly p = new Vector3();
  private readonly f = new Vector3();
  private readonly u = new Vector3();
  private readonly r = new Vector3();
  private readonly cam = new Vector3();
  /** Figures drawn last frame (silhouettes count toward the people budget). */
  drawnFigures = 0;

  constructor(
    scene: Scene,
    trains: readonly Train[],
    private readonly origin: FloatingOrigin,
  ) {
    const t = tuning.trials.living.trainLook;
    const car = tuning.train;
    this.cars = trains.flatMap((train) =>
      train.cars.map((c) => {
        // Who is aboard is fixed per car (hashed from its id).
        const rng = new CellRng(hashString(`riders:${c.id}`));
        const figures: Figure[] = [];
        for (const side of [-1, 1]) {
          for (let x = -car.carLength / 2 + t.figureSpacing; x < car.carLength / 2 - t.figureSpacing / 2; x += t.figureSpacing) {
            if (rng.next() > t.figureFill) continue;
            figures.push({ side, along: x + (rng.next() - 0.5) * t.figureSpacing * 0.5, h: rng.range(t.figureHeight), w: rng.range(t.figureWidth) });
          }
        }
        return { train, index: c.index, figures };
      }),
    );
    const box = new BoxGeometry(1, 1, 1).deleteAttribute('uv').deleteAttribute('normal');
    const lit = tuning.trials.living.trainLook.windowColor;
    const glow = tuning.trials.living.trainLook.windowGlow;
    this.bands = dynamicMesh(box, new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), Math.max(1, this.cars.length * 2), 'trains:windows');
    // One color for every band: drop the instance color and tint the material instead.
    this.bands.instanceColor = null;
    (this.bands.material as MeshBasicMaterial).color.setHex(lit).multiplyScalar(glow);
    const total = this.cars.reduce((n, c) => n + c.figures.length, 0);
    this.figures = dynamicMesh(box.clone(), new MeshBasicMaterial({ color: t.figureColor }), Math.max(1, total), 'trains:riders');
    this.figures.instanceColor = null;
    scene.add(this.bands, this.figures);
  }

  update(cameraLocal: Vector3): void {
    const t = tuning.trials.living.trainLook;
    const car = tuning.train;
    const bm = this.bands.instanceMatrix.array as Float32Array;
    const fm = this.figures.instanceMatrix.array as Float32Array;
    const o = this.origin.offset;
    this.cam.copy(cameraLocal).add(o);
    let nb = 0;
    let nf = 0;
    const bandY = car.carHeight * t.bandY;
    const bandH = car.carHeight * t.bandHeight;
    for (const c of this.cars) {
      c.train.carTransform(c.index, this.p, this.f, this.u);
      const near = this.p.distanceTo(this.cam) <= t.figureRange;
      this.p.sub(o);
      this.r.crossVectors(this.u, this.f).normalize();
      this.u.crossVectors(this.f, this.r).normalize();
      for (const side of [-1, 1]) {
        writeBasis(bm, nb++, this.p, this.r, this.u, this.f, 0.12, bandH, car.carLength * t.bandLength, side * (car.carWidth / 2 + 0.04), bandY, 0);
      }
      if (!near) continue;
      for (const g of c.figures) {
        // Standing in the band: feet below it, head and shoulders against the light.
        writeBasis(fm, nf++, this.p, this.r, this.u, this.f, 0.14, g.h, g.w, g.side * (car.carWidth / 2 + 0.1), bandY - bandH / 2 + g.h / 2 - t.figureSink, g.along);
      }
    }
    this.bands.count = nb;
    this.bands.visible = nb > 0;
    this.bands.instanceMatrix.needsUpdate = true;
    this.figures.count = nf;
    this.figures.visible = nf > 0;
    this.figures.instanceMatrix.needsUpdate = true;
    this.drawnFigures = nf;
  }
}
