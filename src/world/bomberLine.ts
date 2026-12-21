import { MathUtils, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { BomberLineDef } from './district';
import type { GrappleBody } from './train';

/**
 * GDD 6 D2: factories still making bombers for no one. Identical hulls hang from a rail, ride it
 * from the assembly housing to the vast doors, part them, run off the end over the dark drop and
 * fall away into the void. Each hull goes round again (unseen, inside the housing), so the line
 * runs forever. Kinematic and driven by time alone: the same time always gives the same line.
 *
 * Hulls are moving grapple targets (the first train tow, M4); a hull that leaves the rail lets
 * the rope go (`canHold`).
 */
export type HullPhase = 'rail' | 'falling' | 'hidden';

export class BomberLine {
  /** Seconds since the start of the world. */
  time = 0;
  readonly hulls: BomberHull[] = [];
  readonly length: number;
  /** Seconds on the rail, and the full cycle of one hull (rail, fall, back round unseen). */
  readonly travelTime: number;
  readonly period: number;
  /** Arc length of the point on the rail nearest the doors (Infinity: no doors). */
  readonly doorDistance: number;
  private readonly points: Vector3[];
  private readonly cumulative: number[];

  constructor(
    readonly def: BomberLineDef,
    readonly origin: FloatingOrigin,
  ) {
    this.points = def.rail.map((p) => new Vector3(...p));
    this.cumulative = [0];
    for (let i = 1; i < this.points.length; i++) this.cumulative.push(this.cumulative[i - 1]! + this.points[i]!.distanceTo(this.points[i - 1]!));
    this.length = this.cumulative[this.cumulative.length - 1]!;
    this.travelTime = this.length / def.speed;
    const count = Math.ceil((this.travelTime + tuning.foundry.hullFallTime) / def.interval) + 1;
    this.period = count * def.interval;
    for (let i = 0; i < count; i++) this.hulls.push(new BomberHull(this, i));
    this.doorDistance = def.doors ? this.nearestDistance(new Vector3(...def.doors.center)) : Infinity;
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
  }

  /** Absolute point and unit tangent on the rail at arc length `s` (clamped to the ends). */
  sample(s: number, outPos: Vector3, outTangent: Vector3): void {
    const c = this.cumulative;
    const d = MathUtils.clamp(s, 0, this.length);
    let i = 1;
    while (i < c.length - 1 && c[i]! < d) i++;
    const a = this.points[i - 1]!;
    const b = this.points[i]!;
    const seg = c[i]! - c[i - 1]!;
    outTangent.subVectors(b, a).normalize();
    outPos.lerpVectors(a, b, seg > 0 ? (d - c[i - 1]!) / seg : 0);
  }

  /** Seconds into its cycle hull `index` is at `time`. Hull 0 leads. */
  hullClock(index: number, time = this.time): number {
    const p = this.period;
    return (((time - index * this.def.interval) % p) + p) % p;
  }

  /** How far open the vast doors are (0..1): they part ahead of each hull and close once it has gone. */
  doorOpenness(time = this.time): number {
    if (!Number.isFinite(this.doorDistance)) return 0;
    const f = tuning.foundry;
    let open = 0;
    for (const h of this.hulls) {
      const t = this.hullClock(h.index, time);
      if (t > this.travelTime + tuning.foundry.hullFallTime) continue;
      const delta = t * this.def.speed - this.doorDistance;
      const opening = MathUtils.smoothstep(delta, -f.doorOpenAhead - f.doorRamp, -f.doorOpenAhead);
      const closing = 1 - MathUtils.smoothstep(delta, f.doorClearAfter, f.doorClearAfter + f.doorRamp);
      open = Math.max(open, opening * closing);
    }
    return open;
  }

  private nearestDistance(p: Vector3): number {
    let best = 0;
    let bestD = Infinity;
    const pos = new Vector3();
    const tan = new Vector3();
    for (let s = 0; s <= this.length; s += 1) {
      this.sample(s, pos, tan);
      const d = pos.distanceToSquared(p);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
}

const tmpTan = new Vector3();

export class BomberHull implements GrappleBody {
  readonly id: string;
  readonly kind = 'train' as const;
  readonly hitRadius = tuning.foundry.bomber.hitRadius;
  private readonly abs = new Vector3();
  private readonly forward = new Vector3();
  private readonly vel = new Vector3();

  constructor(
    readonly line: BomberLine,
    readonly index: number,
  ) {
    this.id = `${line.def.id}:${index}`;
  }

  phase(time = this.line.time): HullPhase {
    const t = this.line.hullClock(this.index, time);
    if (t < this.line.travelTime) return 'rail';
    if (t < this.line.travelTime + tuning.foundry.hullFallTime) return 'falling';
    return 'hidden';
  }

  /** Arc length along the rail (beyond the end while falling). */
  distance(time = this.line.time): number {
    return this.line.hullClock(this.index, time) * this.line.def.speed;
  }

  /**
   * Absolute center, unit nose direction and velocity at `time`. On the rail it hangs below it;
   * off the end it keeps its speed, falls, and tips nose-down.
   */
  state(time: number, outCenter: Vector3, outForward: Vector3, outVelocity: Vector3): HullPhase {
    const line = this.line;
    const t = line.hullClock(this.index, time);
    const speed = line.def.speed;
    if (t < line.travelTime) {
      line.sample(t * speed, outCenter, outForward);
      outCenter.y -= line.def.hang;
      outVelocity.copy(outForward).multiplyScalar(speed);
      return 'rail';
    }
    line.sample(line.length, outCenter, tmpTan);
    outCenter.y -= line.def.hang;
    const fall = t - line.travelTime;
    const g = tuning.grounded.gravity;
    outVelocity.copy(tmpTan).multiplyScalar(speed);
    outCenter.addScaledVector(outVelocity, fall);
    outCenter.y -= 0.5 * g * fall * fall;
    outVelocity.y -= g * fall;
    // Tip toward the direction of travel as it falls.
    const tip = MathUtils.smoothstep(fall, 0, tuning.foundry.hullTipTime);
    outForward.copy(tmpTan).lerp(outVelocity.clone().normalize(), tip).normalize();
    return fall < tuning.foundry.hullFallTime ? 'falling' : 'hidden';
  }

  /** Whether the rope can tie on or stay tied: out of the housing and still on the rail. */
  canHold(): boolean {
    const t = this.line.hullClock(this.index);
    return t < this.line.travelTime && t * this.line.def.speed > this.line.def.housing;
  }

  private refresh(): void {
    this.state(this.line.time, this.abs, this.forward, this.vel);
  }

  /** Where the rope ties on (local): the top of the hull. */
  getPoint(out: Vector3): Vector3 {
    this.refresh();
    return out.copy(this.abs).sub(this.line.origin.offset).setY(this.abs.y - this.line.origin.offset.y + tuning.foundry.bomber.ropeHeight);
  }

  getVelocity(out: Vector3): Vector3 {
    this.refresh();
    return out.copy(this.vel);
  }

  /** The fuselage as a capsule (local). */
  getSegment(outA: Vector3, outB: Vector3): void {
    this.refresh();
    const half = tuning.foundry.bomber.length / 2 - this.hitRadius;
    outA.copy(this.abs).sub(this.line.origin.offset);
    outB.copy(outA).addScaledVector(this.forward, half);
    outA.addScaledVector(this.forward, -half);
  }
}

export function buildBomberLines(defs: readonly BomberLineDef[], origin: FloatingOrigin): BomberLine[] {
  return defs.map((d) => new BomberLine(d, origin));
}
