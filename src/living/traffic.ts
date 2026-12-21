import { Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { hashString } from '../core/rng';
import { tuning } from '../tuning';
import type { Carrier } from '../world/carrier';
import type { Vec3 } from '../world/district';
import { CellRng } from '../world/superstructure/cellGen';
import { RailLoop } from '../world/train';
import type { GrappleBody } from '../world/train';

/**
 * Air traffic (T3, trials doc, The living city: Traffic): lanes are closed splines along the streets
 * at set heights (the rail system's arc-length loop, D147), each flown one way at one speed. Every
 * vehicle's place is a function of time alone, so the city moves the same whether or not anyone is
 * near. Vehicles don't collide (trials doc, v1); they are grapple targets (tow and slingshot) and
 * can carry moving rings.
 */

export type VehicleType = 'pod' | 'bus' | 'cargo' | 'drone';
export const VEHICLE_TYPES: VehicleType[] = ['pod', 'bus', 'cargo', 'drone'];

export interface LaneDef {
  id: string;
  /** The route both of whose directions this lane is one of. */
  route: string;
  points: Vec3[];
  speed: number;
  mix: readonly number[];
  /** Drones at fixed places along the lane that carry moving rings (ids `${lane}:ring${k}`). */
  ringDrones: number;
}

const TAN = new Vector3();
const POS = new Vector3();

export class Lane {
  readonly loop: RailLoop;
  constructor(readonly def: LaneDef) {
    this.loop = new RailLoop({ id: def.id, points: def.points, pylonSpacing: Infinity, trains: [] });
  }
}

export class Vehicle implements GrappleBody, Carrier {
  readonly kind = 'mover' as const;
  readonly hitRadius: number;
  readonly size: readonly [number, number, number];
  private readonly half: number;

  constructor(
    readonly id: string,
    readonly traffic: Traffic,
    readonly lane: Lane,
    readonly type: VehicleType,
    /** Distance along the lane at time 0. */
    readonly s0: number,
    readonly bobPhase: number,
    /** Index into the traffic's vehicle list. */
    readonly index: number,
  ) {
    this.size = tuning.trials.living.traffic.types[type].size;
    this.hitRadius = Math.max(this.size[0], this.size[1]) / 2;
    this.half = Math.max(0, this.size[2] / 2 - this.hitRadius);
  }

  /** Absolute center and unit heading at a time. */
  poseAt(time: number, outPos: Vector3, outDir: Vector3): void {
    const t = tuning.trials.living.traffic;
    const L = this.lane.loop;
    L.sample(this.s0 + this.lane.def.speed * time, outPos, outDir);
    outPos.y += t.bob * Math.sin((time / t.bobPeriod) * Math.PI * 2 + this.bobPhase);
  }

  center(out: Vector3): Vector3 {
    this.poseAt(this.traffic.time, out, TAN);
    return out;
  }

  heading(out: Vector3): Vector3 {
    this.poseAt(this.traffic.time, POS, out);
    return out;
  }

  /** Roof center, local. */
  getPoint(out: Vector3): Vector3 {
    this.center(out);
    out.y += this.size[1] / 2;
    return out.sub(this.traffic.origin.offset);
  }

  getVelocity(out: Vector3): Vector3 {
    const t = tuning.trials.living.traffic;
    this.poseAt(this.traffic.time, POS, out);
    out.multiplyScalar(this.lane.def.speed);
    const w = (Math.PI * 2) / t.bobPeriod;
    out.y += t.bob * w * Math.cos(this.traffic.time * w + this.bobPhase);
    return out;
  }

  /** The body's long axis, local. */
  getSegment(outA: Vector3, outB: Vector3): void {
    this.poseAt(this.traffic.time, outA, TAN);
    outA.sub(this.traffic.origin.offset);
    outB.copy(outA).addScaledVector(TAN, this.half);
    outA.addScaledVector(TAN, -this.half);
  }
}

export class Traffic {
  /** Seconds since the world began. */
  time = 0;
  readonly lanes: Lane[];
  readonly vehicles: Vehicle[] = [];
  /** Vehicles carrying moving rings (stable ids, fixed places: no seed). */
  readonly ringDrones: Vehicle[] = [];

  constructor(
    defs: readonly LaneDef[],
    seed: string,
    readonly origin: FloatingOrigin,
  ) {
    const t = tuning.trials.living.traffic;
    this.lanes = defs.map((d) => new Lane(d));
    for (const lane of this.lanes) {
      const L = lane.loop.length;
      const d = lane.def;
      const fixed: number[] = [];
      for (let k = 0; k < d.ringDrones; k++) {
        const s = (L * (k + 0.5)) / d.ringDrones;
        fixed.push(s);
        const v = new Vehicle(`${d.id}:ring${k + 1}`, this, lane, 'drone', s, k, this.vehicles.length);
        this.vehicles.push(v);
        this.ringDrones.push(v);
      }
      // Seeded dressing (D11): the other vehicles' types and spacing follow ?seed=.
      const r = new CellRng(hashString(`traffic:${seed}:${d.id}`));
      const total = d.mix.reduce((a, b) => a + b, 0);
      const keep = t.types.drone.size[2] / 2 + t.gap[0];
      let n = 0;
      for (let s = r.range(t.gap); ; ) {
        let pick = r.next() * total;
        let q = 0;
        while (q < VEHICLE_TYPES.length - 1 && pick > d.mix[q]!) pick -= d.mix[q++]!;
        const type = VEHICLE_TYPES[q]!;
        const len = t.types[type].size[2];
        const mid = s + len / 2;
        if (mid + len / 2 + t.gap[0] > L) break;
        if (!fixed.some((f) => Math.abs(f - mid) < len / 2 + keep)) {
          this.vehicles.push(new Vehicle(`${d.id}:${++n}`, this, lane, type, mid, r.next() * Math.PI * 2, this.vehicles.length));
        }
        s += len + r.range(t.gap);
      }
    }
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
  }
}

/** Distance from a point to a segment (all absolute or all local). */
export function pointSegmentDistance(p: Vector3, a: Vector3, b: Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y, a.z + abz * t - p.z);
}
