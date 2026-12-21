import { Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { Carrier } from '../world/carrier';
import type { GrappleBody, Towable } from '../world/train';
import { Blimps } from './blimps';
import type { LivingLayout } from './layout';
import { pointSegmentDistance, Traffic } from './traffic';

/**
 * Lantern City's moving life (T3, trials doc, The living city): traffic, trains, elevators, people,
 * signs and ambient things. Logic only (no rendering), driven by time, stepped with the world, so
 * tests build exactly what the game runs. It offers the grapple the bodies near the wanderer and
 * reports near misses.
 */
export class LivingCity {
  readonly traffic: Traffic;
  readonly blimps: Blimps;
  /** Everything a moving ring can ride. */
  readonly carriers: Carrier[];
  /** Every moving body the rope can tie onto (tested only when near the wanderer). */
  readonly bodies: GrappleBody[];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly focusAbs = new Vector3();
  private readonly near: GrappleBody[] = [];
  private readonly armed = new Set<GrappleBody>();
  private refreshIn = 0;
  /** Near misses so far (debug and tests). */
  nearMisses = 0;

  constructor(
    readonly layout: LivingLayout,
    readonly origin: FloatingOrigin,
    seed: string,
  ) {
    this.traffic = new Traffic(layout.lanes, seed, origin);
    this.blimps = new Blimps(layout.blimps);
    this.carriers = [...this.traffic.vehicles];
    this.bodies = [...this.traffic.vehicles];
  }

  get time(): number {
    return this.traffic.time;
  }

  fixedUpdate(dt: number): void {
    this.traffic.fixedUpdate(dt);
  }

  /**
   * Keeps `list` (the world's towables) as its first `fixed` entries plus the living bodies within
   * reach of the wanderer (local position), refreshed a few times a second.
   */
  offerTowables(list: Towable[], fixed: number, focusLocal: Vector3, force = false): void {
    if (!force && --this.refreshIn > 0) return;
    const n = tuning.trials.living;
    this.refreshIn = n.refreshSteps;
    this.focusAbs.copy(focusLocal).add(this.origin.offset);
    list.length = fixed;
    this.near.length = 0;
    const r2 = n.nearRange * n.nearRange;
    for (const body of this.bodies) {
      (body as unknown as Carrier).center(this.a);
      if (this.a.distanceToSquared(this.focusAbs) <= r2) {
        list.push(body);
        this.near.push(body);
      }
    }
  }

  /**
   * After the wanderer's step: a near miss is a vehicle's body coming within `nearMiss` m while
   * moving faster than `minSpeed` relative to the wanderer. Each fires once until it is `rearm` m away.
   * Returns the fastest new near miss's relative speed (m/s), or 0.
   */
  nearMiss(focusLocal: Vector3, velocity: Vector3): number {
    const t = tuning.trials.living.traffic;
    let best = 0;
    for (const body of this.near) {
      body.getSegment(this.a, this.b);
      const d = pointSegmentDistance(focusLocal, this.a, this.b) - body.hitRadius;
      if (d > t.rearm) {
        this.armed.add(body);
        continue;
      }
      if (d > t.nearMiss || !this.armed.has(body)) continue;
      const rel = body.getVelocity(this.a).sub(velocity).length();
      if (rel < t.minSpeed) continue;
      this.armed.delete(body);
      this.nearMisses++;
      best = Math.max(best, rel);
    }
    return best;
  }
}
