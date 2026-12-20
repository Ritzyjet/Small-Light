import { Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { MoverDef } from './district';
import type { GrappleBody } from './train';

/**
 * Huge moving machine parts (D49): pendulum weights swinging on cables out of the fog, and barges
 * circling at height. Kinematic, driven by time alone, so the same seed and time always give the
 * same place. Like the train they don't collide (D23); the rope ties onto them and the wanderer flies
 * on it like a kite (D45).
 */
export class Mover implements GrappleBody {
  readonly kind = 'mover' as const;
  readonly hitRadius: number;
  /** Seconds since the start of the world. */
  private time = 0;
  private readonly abs = new Vector3();
  private readonly vel = new Vector3();
  private readonly axis = new Vector3();
  private readonly half: number;

  constructor(
    readonly id: string,
    readonly def: MoverDef,
    /** For orbits with several barges: which one, spread evenly around the circle. */
    readonly index: number,
    private readonly origin: FloatingOrigin,
  ) {
    const [x, y, z] = def.size;
    this.hitRadius = Math.min(x, y, z) / 2;
    this.half = Math.max(x, z) / 2;
    this.update(0);
  }

  /** The swing period of a pendulum (s): 2π√(L/g). */
  get period(): number {
    const d = this.def;
    if (d.kind === 'pendulum') return 2 * Math.PI * Math.sqrt(d.length / tuning.grounded.gravity);
    return (2 * Math.PI * d.radius) / d.speed;
  }

  fixedUpdate(dt: number): void {
    this.update(this.time + dt);
  }

  /** Sets the clock (tests jump straight to a time). */
  update(time: number): void {
    this.time = time;
    const d = this.def;
    if (d.kind === 'pendulum') {
      const w = (2 * Math.PI) / this.period;
      const amp = (d.amplitudeDeg * Math.PI) / 180;
      const phase = w * time + d.phase * 2 * Math.PI;
      const theta = amp * Math.sin(phase);
      const thetaDot = amp * w * Math.cos(phase);
      const yaw = (d.swingYawDeg * Math.PI) / 180;
      const sx = Math.sin(yaw);
      const sz = Math.cos(yaw);
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      this.abs.set(d.pivot[0] + sx * s * d.length, d.pivot[1] - c * d.length, d.pivot[2] + sz * s * d.length);
      this.vel.set(sx * c * thetaDot * d.length, s * thetaDot * d.length, sz * c * thetaDot * d.length);
      // The weight hangs along the cable.
      this.axis.set(sx * s, -c, sz * s).negate();
    } else {
      const omega = d.speed / d.radius;
      const a = omega * time + (this.index / d.count) * Math.PI * 2;
      const bobW = (2 * Math.PI) / d.bobPeriod;
      const bobPhase = bobW * time + this.index;
      this.abs.set(d.center[0] + Math.cos(a) * d.radius, d.center[1] + Math.sin(bobPhase) * d.bob, d.center[2] + Math.sin(a) * d.radius);
      this.vel.set(-Math.sin(a) * d.speed, Math.cos(bobPhase) * d.bob * bobW, Math.cos(a) * d.speed);
      // Barges point along their path.
      this.axis.set(-Math.sin(a), 0, Math.cos(a));
    }
  }

  /** Absolute center. */
  center(out: Vector3): Vector3 {
    return out.copy(this.abs);
  }

  /** Unit long axis: up the cable for a pendulum weight, along the path for a barge. */
  heading(out: Vector3): Vector3 {
    return out.copy(this.axis);
  }

  /** Rope point (local): the top of a weight, the deck center of a barge. */
  getPoint(out: Vector3): Vector3 {
    out.copy(this.abs);
    if (this.def.kind === 'pendulum') out.addScaledVector(this.axis, this.def.size[1] / 2);
    else out.y += this.def.size[1] / 2;
    return out.sub(this.origin.offset);
  }

  getVelocity(out: Vector3): Vector3 {
    return out.copy(this.vel);
  }

  /** The body as a capsule along its long axis (local). */
  getSegment(outA: Vector3, outB: Vector3): void {
    const len = this.def.kind === 'pendulum' ? this.def.size[1] / 2 - this.hitRadius : this.half - this.hitRadius;
    outA.copy(this.abs).sub(this.origin.offset);
    outB.copy(outA).addScaledVector(this.axis, Math.max(0, len));
    outA.addScaledVector(this.axis, -Math.max(0, len));
  }
}

/** Every mover a district's data describes (orbits expand to one mover per barge). */
export function buildMovers(defs: readonly MoverDef[], origin: FloatingOrigin): Mover[] {
  const out: Mover[] = [];
  for (const d of defs) {
    const n = d.kind === 'orbit' ? d.count : 1;
    for (let i = 0; i < n; i++) out.push(new Mover(n > 1 ? `${d.id}:${i}` : d.id, d, i, origin));
  }
  return out;
}
