import { Vector3 } from 'three';
import { tuning } from '../tuning';
import type { Carrier } from '../world/carrier';
import type { RingDef, TrialsLayout } from './layout';
import { ringRadius } from './layout';

/**
 * The rings in the world (trials doc, Rings): where each one is this step, and the crossing test.
 * Detection (D114): each physics step, the segment from the wanderer's last capsule center to the new
 * one is tested against each ring's disc; a crossing within the ring's radius plus the capsule radius,
 * either way, takes it. A moving ring is tested in its own frame: both ends of the segment relative to
 * where the ring was at that end of the step. Rings don't collide.
 */

export interface LiveRing {
  readonly def: RingDef;
  readonly radius: number;
  /** Absolute center and unit normal now, and at the start of this step. */
  readonly center: Vector3;
  readonly normal: Vector3;
  readonly prevCenter: Vector3;
  readonly prevNormal: Vector3;
  /** What a moving ring rides (null for a static ring). */
  readonly mover: Carrier | null;
  /** Taken this run. */
  taken: boolean;
}

const rel0 = new Vector3();
const rel1 = new Vector3();
const at = new Vector3();
const n = new Vector3();

/**
 * Whether a segment crosses a disc, given both ends relative to the disc's center at that end of the
 * step and the disc's normal at each end. Returns the crossing fraction along the segment, or null.
 */
export function crossesDisc(a0: Vector3, a1: Vector3, n0: Vector3, n1: Vector3, radius: number): number | null {
  const d0 = a0.dot(n0);
  const d1 = a1.dot(n1);
  if ((d0 > 0 && d1 > 0) || (d0 < 0 && d1 < 0) || (d0 === 0 && d1 === 0)) return null;
  const t = d0 / (d0 - d1);
  at.lerpVectors(a0, a1, t);
  n.lerpVectors(n0, n1, t).normalize();
  const along = at.dot(n);
  return at.lengthSq() - along * along <= radius * radius ? t : null;
}

export class TrialRings {
  readonly rings: LiveRing[];

  constructor(layout: TrialsLayout, carriers: readonly Carrier[]) {
    const byId = new Map(carriers.map((c) => [c.id, c]));
    this.rings = layout.rings.map((def) => {
      const mover = def.anchor ? (byId.get(def.anchor.mover) ?? null) : null;
      if (def.anchor && !mover) throw new Error(`ring ${def.id}: no mover ${def.anchor.mover}`);
      const ring: LiveRing = {
        def,
        radius: ringRadius(def),
        center: new Vector3(...def.position),
        normal: new Vector3(...def.normal).normalize(),
        prevCenter: new Vector3(),
        prevNormal: new Vector3(),
        mover,
        taken: false,
      };
      this.pose(ring);
      ring.prevCenter.copy(ring.center);
      ring.prevNormal.copy(ring.normal);
      return ring;
    });
  }

  /** After the movers have stepped: moving rings follow them. */
  step(): void {
    for (const r of this.rings) {
      if (!r.mover) continue;
      r.prevCenter.copy(r.center);
      r.prevNormal.copy(r.normal);
      this.pose(r);
    }
  }

  /**
   * Rings whose disc the segment p0 → p1 (absolute capsule centers, start and end of the step)
   * crossed this step, nearest crossing first. Taken rings are skipped.
   */
  crossed(p0: Vector3, p1: Vector3): LiveRing[] {
    if (p0.distanceToSquared(p1) > tuning.trials.detection.maxStep ** 2) return [];
    const pad = tuning.capsule.radius;
    const hits: Array<[LiveRing, number]> = [];
    for (const r of this.rings) {
      if (r.taken) continue;
      const reach = r.radius + pad + tuning.trials.detection.maxStep;
      if (p1.distanceToSquared(r.center) > reach * reach) continue;
      rel0.subVectors(p0, r.prevCenter);
      rel1.subVectors(p1, r.center);
      const t = crossesDisc(rel0, rel1, r.prevNormal, r.normal, r.radius + pad);
      if (t !== null) hits.push([r, t]);
    }
    return hits.sort((a, b) => a[1] - b[1]).map((h) => h[0]);
  }

  reset(): void {
    for (const r of this.rings) r.taken = false;
  }

  private pose(r: LiveRing): void {
    if (!r.mover) return;
    r.mover.center(r.center).add(rel0.set(...r.def.position));
    // A ring rides facing along its carrier's travel, unless its data fixes the way it faces.
    if (r.def.anchor?.normal) r.normal.set(...r.def.anchor.normal).normalize();
    else r.mover.heading(r.normal);
  }
}
