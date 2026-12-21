import { CatmullRomCurve3, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { RailLoopDef, TrainDef } from './district';

/** Something the grapple rope can hang from: a moving target (train car, later whales) or a static anchor. */
export interface Towable {
  readonly id: string;
  /** 'anchor' is a point on static geometry; 'whale' gets a longer attach limit (D3); 'mover' is D49. */
  readonly kind: 'train' | 'whale' | 'mover' | 'anchor';
  /** Rope attachment point, local coordinates. */
  getPoint(out: Vector3): Vector3;
  getVelocity(out: Vector3): Vector3;
  /** False while the rope cannot tie on, or must let go (a hull off its rail, M4). Absent: always. */
  canHold?(): boolean;
}

/** A moving target the rope can hit: its body as a capsule (segment a–b plus radius), local coordinates. */
export interface GrappleBody extends Towable {
  getSegment(outA: Vector3, outB: Vector3): void;
  readonly hitRadius: number;
}

const UP = new Vector3(0, 1, 0);

/**
 * A closed roller-coaster track: a centripetal Catmull-Rom loop through the data's control points,
 * pre-sampled by arc length. Each sample has a position (rail top), a unit tangent (climbs and drops
 * included) and a banked "up": turns lean the cars toward the felt force (g up plus the centripetal
 * acceleration at the coaster speed for that height).
 */
export class RailLoop {
  readonly length: number;
  /** Highest and lowest rail-top heights: the coaster speed is set by the drop from the top. */
  readonly topY: number;
  readonly bottomY: number;
  private readonly count: number;
  private readonly step: number;
  private readonly pos: Float32Array;
  private readonly tan: Float32Array;
  private readonly up: Float32Array;

  constructor(readonly def: RailLoopDef) {
    const t = tuning.train;
    const curve = new CatmullRomCurve3(def.points.map((p) => new Vector3(...p)), true, 'centripetal');
    curve.arcLengthDivisions = t.trackArcDivisions;
    this.length = curve.getLength();
    this.count = Math.max(8, Math.ceil(this.length / t.trackSampleSpacing));
    this.step = this.length / this.count;
    const n = this.count;
    this.pos = new Float32Array(n * 3);
    this.tan = new Float32Array(n * 3);
    this.up = new Float32Array(n * 3);
    const p = new Vector3();
    const d = new Vector3();
    let top = -Infinity;
    let bottom = Infinity;
    for (let i = 0; i < n; i++) {
      curve.getPointAt(i / n, p);
      curve.getTangentAt(i / n, d).normalize();
      p.toArray(this.pos, i * 3);
      d.toArray(this.tan, i * 3);
      top = Math.max(top, p.y);
      bottom = Math.min(bottom, p.y);
    }
    this.topY = top;
    this.bottomY = bottom;

    // Banking: up = g·UP + bankFactor · v² · (horizontal dT/ds), limited to maxBankDeg from vertical,
    // smoothed along the track so the cars roll into turns instead of snapping.
    const raw = new Float32Array(n * 3);
    const a = new Vector3();
    const b = new Vector3();
    const tanI = new Vector3();
    const u = new Vector3();
    const maxTan = Math.tan(t.maxBankDeg * (Math.PI / 180));
    for (let i = 0; i < n; i++) {
      a.fromArray(this.tan, ((i - 1 + n) % n) * 3);
      b.fromArray(this.tan, ((i + 1) % n) * 3);
      const curvature = b.sub(a).multiplyScalar(1 / (2 * this.step));
      curvature.y = 0;
      const v = this.speedAtHeight(this.pos[i * 3 + 1]!);
      const lateral = curvature.multiplyScalar(v * v * t.bankFactor);
      const g = tuning.grounded.gravity;
      if (lateral.length() > g * maxTan) lateral.setLength(g * maxTan);
      u.copy(UP).multiplyScalar(g).add(lateral).normalize();
      u.toArray(raw, i * 3);
    }
    const w = Math.max(1, Math.round(t.bankSmoothing / this.step));
    for (let i = 0; i < n; i++) {
      u.set(0, 0, 0);
      for (let k = -w; k <= w; k++) u.add(a.fromArray(raw, (((i + k) % n) + n) % n * 3));
      // Keep the up vector perpendicular to the track so cars sit on the rail on climbs.
      tanI.fromArray(this.tan, i * 3);
      u.addScaledVector(tanI, -u.dot(tanI)).normalize();
      u.toArray(this.up, i * 3);
    }
  }

  /** Coaster speed at a rail-top height: v² = crest² + 2·g·scale·(top − y), capped. */
  speedAtHeight(y: number): number {
    const t = tuning.train;
    const v2 = t.crestSpeed * t.crestSpeed + 2 * tuning.grounded.gravity * t.gravityScale * Math.max(0, this.topY - y);
    return Math.min(t.maxSpeed, Math.sqrt(v2));
  }

  private lerpArray(arr: Float32Array, s: number, out: Vector3): Vector3 {
    const n = this.count;
    const d = ((s % this.length) + this.length) % this.length;
    const f = d / this.step;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const k = f - Math.floor(f);
    return out.set(
      arr[i0 * 3]! + (arr[i1 * 3]! - arr[i0 * 3]!) * k,
      arr[i0 * 3 + 1]! + (arr[i1 * 3 + 1]! - arr[i0 * 3 + 1]!) * k,
      arr[i0 * 3 + 2]! + (arr[i1 * 3 + 2]! - arr[i0 * 3 + 2]!) * k,
    );
  }

  /** Absolute rail-top position and unit tangent at distance `s` along the loop. */
  sample(s: number, outPos: Vector3, outTangent: Vector3): void {
    this.lerpArray(this.pos, s, outPos);
    this.lerpArray(this.tan, s, outTangent).normalize();
  }

  /** Banked unit "up" of the cars at distance `s`. */
  upAt(s: number, out: Vector3): Vector3 {
    return this.lerpArray(this.up, s, out).normalize();
  }
}

/** Kinematic coaster train. Logic only; visuals live in the district visuals. */
export class Train {
  /** Distance of the lead car along the loop. */
  distance: number;
  /** Current speed along the track (all cars share it: the train is rigid). */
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
    for (let i = 0; i < def.cars; i++) this.cars.push(new TrainCar(this, i));
    this.speed = this.targetSpeed();
  }

  /** Speed from the height of the train's middle car (fast in the dips, slow over the crests). */
  private targetSpeed(): number {
    this.rail.sample(this.carDistance((this.cars.length - 1) / 2), this.tmpPos, this.tmpTan);
    return this.rail.speedAtHeight(this.tmpPos.y);
  }

  fixedUpdate(dt: number): void {
    this.speed = this.targetSpeed();
    this.distance = (this.distance + this.speed * dt) % this.rail.length;
  }

  /** Distance along the loop of a car's center. */
  carDistance(index: number): number {
    const t = tuning.train;
    return this.distance - index * (t.carLength + t.carGap);
  }

  /** Absolute center of a car, its unit heading, and (optionally) its banked up. */
  carTransform(index: number, outAbs: Vector3, outTangent: Vector3, outUp?: Vector3): void {
    const s = this.carDistance(index);
    this.rail.sample(s, outAbs, outTangent);
    const up = this.rail.upAt(s, outUp ?? this.tmpPos);
    outAbs.addScaledVector(up, tuning.train.carHeight / 2);
  }

  /** World velocity of a car: its tangent (climbs, drops and turns included) times the train speed. */
  carVelocity(index: number, out: Vector3): Vector3 {
    this.rail.sample(this.carDistance(index), this.tmpPos, this.tmpTan);
    return out.copy(this.tmpTan).multiplyScalar(this.speed);
  }
}

export class TrainCar implements GrappleBody {
  readonly id: string;
  readonly kind = 'train' as const;
  readonly hitRadius = Math.max(tuning.train.carWidth, tuning.train.carHeight) / 2;
  private readonly tan = new Vector3();
  private readonly up = new Vector3();

  constructor(
    readonly train: Train,
    readonly index: number,
  ) {
    this.id = `${train.id}:${index}`;
  }

  /** Roof center, local: where the rope ties on. */
  getPoint(out: Vector3): Vector3 {
    this.train.carTransform(this.index, out, this.tan, this.up);
    out.addScaledVector(this.up, tuning.train.carHeight / 2);
    return out.sub(this.train.origin.offset);
  }

  getVelocity(out: Vector3): Vector3 {
    return this.train.carVelocity(this.index, out);
  }

  /** Absolute center (a moving ring can ride it, T3). */
  center(out: Vector3): Vector3 {
    this.train.carTransform(this.index, out, this.tan, this.up);
    return out;
  }

  /** Unit direction of travel. */
  heading(out: Vector3): Vector3 {
    this.train.carTransform(this.index, this.up, out);
    return out;
  }

  /** The car's long axis, local. */
  getSegment(outA: Vector3, outB: Vector3): void {
    this.train.carTransform(this.index, outA, this.tan);
    outA.sub(this.train.origin.offset);
    const half = tuning.train.carLength / 2;
    outB.copy(outA).addScaledVector(this.tan, half);
    outA.addScaledVector(this.tan, -half);
  }
}
