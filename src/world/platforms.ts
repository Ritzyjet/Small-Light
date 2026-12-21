import { BoxGeometry, Object3D, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { CapsuleContact, CollisionWorld, RayHit } from './collision';
import { CollisionWorld as BvhCollision } from './collision';
import type { PlatformDef } from './district';
import { tuning } from '../tuning';

/**
 * Moving platforms (M4, GDD 6 D2): kinematic boxes driven by time alone, that the wanderer can
 * stand on and be carried by. Each has its own small collision world whose anchor is moved with
 * it, so the same capsule code that handles static geometry handles it.
 */

/** What the wanderer collides with: static geometry, or static geometry plus moving platforms. */
export interface Collider {
  resolveCapsule(feet: Vector3, radius: number, height: number, minGroundNormalY: number, out: CapsuleContact): void;
  raycast(origin: Vector3, direction: Vector3, maxDistance: number, out: RayHit): RayHit | null;
}

/** A box moved by a function of time (absolute center). */
export class Platform {
  readonly collision: CollisionWorld;
  readonly anchor = new Object3D();
  /** Absolute center now, and at the previous step. */
  readonly center = new Vector3();
  readonly previous = new Vector3();
  readonly half: Vector3;
  readonly radius: number;
  time = 0;

  constructor(
    readonly id: string,
    readonly size: Vector3,
    private readonly motion: (time: number, out: Vector3) => Vector3,
    private readonly origin: FloatingOrigin,
  ) {
    this.half = size.clone().multiplyScalar(0.5);
    this.radius = this.half.length();
    this.anchor.userData.noRebase = true;
    this.collision = new BvhCollision(new BoxGeometry(size.x, size.y, size.z).deleteAttribute('normal').deleteAttribute('uv'), this.anchor);
    this.update(0);
    this.previous.copy(this.center);
  }

  fixedUpdate(dt: number): void {
    this.update(this.time + dt);
  }

  update(time: number): void {
    this.time = time;
    this.previous.copy(this.center);
    this.motion(time, this.center);
    this.anchor.position.copy(this.center).sub(this.origin.offset);
  }

  /** How far it moved in the last step (absolute). */
  delta(out: Vector3): Vector3 {
    return out.subVectors(this.center, this.previous);
  }

  /** Velocity over the last step. */
  velocity(dt: number, out: Vector3): Vector3 {
    return this.delta(out).multiplyScalar(1 / Math.max(1e-6, dt));
  }
}

/**
 * A ping-pong path through waypoints at a steady speed, eased at each end, pausing there.
 * Deterministic in time: the same time always gives the same place.
 */
export function pathMotion(def: PlatformDef): (time: number, out: Vector3) => Vector3 {
  const pts = def.path.map((p) => new Vector3(...p));
  const lengths = pts.slice(1).map((p, i) => p.distanceTo(pts[i]!));
  const total = lengths.reduce((a, b) => a + b, 0);
  const travel = total / def.speed;
  const cycle = 2 * (travel + def.pause);
  return (time, out) => {
    let t = (((time + def.phase * cycle) % cycle) + cycle) % cycle;
    let forward = true;
    if (t >= travel + def.pause) {
      t -= travel + def.pause;
      forward = false;
    }
    // Eased travel: smoothstep over the whole run, then the pause.
    const k = t >= travel ? 1 : t / travel;
    const e = k * k * (3 - 2 * k);
    let s = (forward ? e : 1 - e) * total;
    for (let i = 0; i < lengths.length; i++) {
      const len = lengths[i]!;
      if (s <= len || i === lengths.length - 1) return out.lerpVectors(pts[i]!, pts[i + 1]!, len > 0 ? Math.min(1, s / len) : 0);
      s -= len;
    }
    return out.copy(pts[0]!);
  };
}

/** Static collision plus moving platforms (M4). */
export class CompoundCollider implements Collider {
  private readonly local = new Vector3();

  constructor(
    readonly base: Collider,
    readonly platforms: readonly Platform[],
    private readonly origin: FloatingOrigin,
  ) {}

  resolveCapsule(feet: Vector3, radius: number, height: number, minGroundNormalY: number, out: CapsuleContact): void {
    this.base.resolveCapsule(feet, radius, height, minGroundNormalY, out);
    for (const p of this.platforms) {
      this.local.copy(p.center).sub(this.origin.offset);
      const dx = feet.x - this.local.x;
      const dy = feet.y + height / 2 - this.local.y;
      const dz = feet.z - this.local.z;
      const reach = p.radius + height;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      p.collision.resolveCapsule(feet, radius, height, minGroundNormalY, out);
    }
  }

  raycast(origin: Vector3, direction: Vector3, maxDistance: number, out: RayHit): RayHit | null {
    let best = this.base.raycast(origin, direction, maxDistance, out);
    let bestDistance = best ? best.distance : maxDistance;
    const tmp = { distance: 0, point: new Vector3(), normal: new Vector3() };
    for (const p of this.platforms) {
      const hit = p.collision.raycast(origin, direction, bestDistance, tmp);
      if (hit && hit.distance < bestDistance) {
        bestDistance = hit.distance;
        out.distance = hit.distance;
        out.point.copy(hit.point);
        out.normal.copy(hit.normal);
        best = out;
      }
    }
    return best;
  }

  /**
   * The platform right under a standing wanderer's feet (local), if any: a short ray down against
   * each nearby platform, which has already moved this step.
   */
  platformUnder(feet: Vector3): Platform | null {
    for (const p of this.platforms) {
      this.local.copy(p.center).sub(this.origin.offset);
      if (Math.abs(feet.x - this.local.x) > p.half.x + 1 || Math.abs(feet.z - this.local.z) > p.half.z + 1) continue;
      PROBE_FROM.set(feet.x, feet.y + tuning.platforms.probeUp, feet.z);
      if (p.collision.raycast(PROBE_FROM, DOWN, tuning.platforms.probeUp + tuning.platforms.probeDown, PROBE_HIT)) return p;
    }
    return null;
  }
}

const PROBE_FROM = new Vector3();
const DOWN = new Vector3(0, -1, 0);
const PROBE_HIT = { distance: 0, point: new Vector3(), normal: new Vector3() };

const CARRY = new Vector3();

/**
 * Before the wanderer's step, after the platforms have moved: a wanderer standing on one moves
 * with it (M4). Returns the platform, or null.
 */
export function carryOnPlatform(collider: CompoundCollider, position: Vector3, grounded: boolean): Platform | null {
  if (!grounded) return null;
  const p = collider.platformUnder(position);
  if (p) position.add(p.delta(CARRY));
  return p;
}
