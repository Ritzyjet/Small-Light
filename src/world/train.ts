import { Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { RailLoopDef, TrainDef } from './district';

/** Something the grapple can tow from (GDD 4: tow-able targets are moving things). */
export interface Towable {
  readonly id: string;
  /** 'train' or 'whale' (D3 gives whales a longer attach limit). */
  readonly kind: 'train' | 'whale';
  /** Rope attachment point, local coordinates. */
  getPoint(out: Vector3): Vector3;
  getVelocity(out: Vector3): Vector3;
}

/**
 * A closed stadium-shaped rail loop. The lead straight runs along x = center + radius toward -z,
 * the far curve turns through -z, the return straight runs along x = center - radius toward +z.
 */
export class RailLoop {
  readonly length: number;
  private readonly straight: number;
  private readonly arc: number;

  constructor(readonly def: RailLoopDef) {
    this.straight = def.halfLength * 2;
    this.arc = Math.PI * def.radius;
    this.length = 2 * this.straight + 2 * this.arc;
  }

  /** Absolute rail-top position and unit tangent at distance `s` along the loop. */
  sample(s: number, outPos: Vector3, outTangent: Vector3): void {
    const { center, halfLength: hl, radius: r } = this.def;
    const [cx, cy, cz] = center;
    let d = ((s % this.length) + this.length) % this.length;
    if (d < this.straight) {
      outPos.set(cx + r, cy, cz + hl - d);
      outTangent.set(0, 0, -1);
      return;
    }
    d -= this.straight;
    if (d < this.arc) {
      // Far curve around (cx, cz - hl), from angle 0 (x = +r) to π (x = -r) through -z.
      const a = d / r;
      outPos.set(cx + r * Math.cos(a), cy, cz - hl - r * Math.sin(a));
      outTangent.set(-Math.sin(a), 0, -Math.cos(a));
      return;
    }
    d -= this.arc;
    if (d < this.straight) {
      outPos.set(cx - r, cy, cz - hl + d);
      outTangent.set(0, 0, 1);
      return;
    }
    d -= this.straight;
    const a = d / r;
    outPos.set(cx - r * Math.cos(a), cy, cz + hl + r * Math.sin(a));
    outTangent.set(Math.sin(a), 0, Math.cos(a));
  }
}

/** Kinematic train on a rail loop. Logic only; visuals live in TrainVisual. */
export class Train {
  /** Distance of the lead car along the loop. */
  distance: number;
  speed: number;
  readonly cars: TrainCar[] = [];
  private readonly tmpPos = new Vector3();
  private readonly tmpTan = new Vector3();

  constructor(
    readonly id: string,
    readonly rail: RailLoop,
    def: TrainDef,
    readonly origin: FloatingOrigin,
  ) {
    this.distance = def.start;
    this.speed = def.speed;
    for (let i = 0; i < def.cars; i++) this.cars.push(new TrainCar(this, i));
  }

  fixedUpdate(dt: number): void {
    this.distance = (this.distance + this.speed * dt) % this.rail.length;
  }

  /** Distance along the loop of a car's center. */
  carDistance(index: number): number {
    const t = tuning.train;
    return this.distance - index * (t.carLength + t.carGap);
  }

  /** Absolute center of a car (rail top + half height) and its unit heading. */
  carTransform(index: number, outAbs: Vector3, outTangent: Vector3): void {
    this.rail.sample(this.carDistance(index), outAbs, outTangent);
    outAbs.y += tuning.train.carHeight / 2;
  }

  carVelocity(index: number, out: Vector3): Vector3 {
    this.rail.sample(this.carDistance(index), this.tmpPos, this.tmpTan);
    return out.copy(this.tmpTan).multiplyScalar(this.speed);
  }
}

export class TrainCar implements Towable {
  readonly id: string;
  readonly kind = 'train' as const;
  private readonly tan = new Vector3();

  constructor(
    readonly train: Train,
    readonly index: number,
  ) {
    this.id = `${train.id}:${index}`;
  }

  getPoint(out: Vector3): Vector3 {
    this.train.carTransform(this.index, out, this.tan);
    out.y += tuning.train.carHeight / 2; // roof
    return out.sub(this.train.origin.offset);
  }

  getVelocity(out: Vector3): Vector3 {
    return this.train.carVelocity(this.index, out);
  }
}
