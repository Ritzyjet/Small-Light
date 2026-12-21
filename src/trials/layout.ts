import { Vector3 } from 'three';
import type { Landmark } from '../city/landmarks';
import type { Vec3 } from '../world/district';
import { tuning } from '../tuning';

/**
 * Glide Trials ring data (trials doc, Rings): the ring kinds, a ring's data record, and the helpers the
 * layout data uses to lay rings along paths. Positions are absolute meters; ring IDs are stable
 * forever, because found-ring saves (T4) depend on them.
 */

export type RingType = keyof typeof tuning.trials.rings;
export const RING_TYPES = Object.keys(tuning.trials.rings) as RingType[];

export interface RingDef {
  /** Stable forever. */
  id: string;
  type: RingType;
  /** Absolute center; for a moving ring, the offset from its mover's center (m). */
  position: Vec3;
  /** Unit normal: the direction you fly through it (either way counts). Ignored for moving rings. */
  normal: Vec3;
  /** Defaults to the type's radius. */
  radius?: number;
  /**
   * Moving rings ride a carrier (a barge or weight, a train car, an elevator cab or a drone, by its
   * id); the normal follows its heading unless `normal` fixes it (T3).
   */
  anchor?: { mover: string; normal?: Vec3 };
}

/** Where a run starts: the Launch Ledge's walkable top (the clock waits until you leave it). */
export interface LaunchDef {
  spawn: Vec3;
  yawDeg: number;
  /** The ledge's footprint: center and half sizes (x, z), and its top height. */
  center: [x: number, z: number];
  half: [x: number, z: number];
  top: number;
}

export interface TrialsLayout {
  launch: LaunchDef;
  rings: RingDef[];
  /** Lantern City (T2): its landmarks, for tinted fog, the crosswind and debug teleports. */
  city?: { landmarks: Landmark[] };
}

export function ringRadius(r: RingDef): number {
  return r.radius ?? tuning.trials.rings[r.type].radius;
}

/**
 * Rings every `spacing` meters along a polyline, starting at its first point, each facing along the
 * path. IDs are `${prefix}-01`, `-02`, ... in path order.
 */
export function ringsAlong(prefix: string, type: RingType, path: readonly Vec3[], spacing = tuning.trials.placement.spacing, startAt = 0): RingDef[] {
  const out: RingDef[] = [];
  const pts = path.map((p) => new Vector3(...p));
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) total += pts[i]!.distanceTo(pts[i + 1]!);
  const pos = new Vector3();
  const dir = new Vector3();
  for (let d = startAt, n = 1; d <= total + 1e-6; d += spacing, n++) {
    let left = d;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = a.distanceTo(b);
      if (left <= len || i + 2 === pts.length) {
        dir.subVectors(b, a).normalize();
        pos.copy(a).addScaledVector(dir, Math.min(left, len));
        break;
      }
      left -= len;
    }
    out.push({ id: `${prefix}-${String(n).padStart(2, '0')}`, type, position: round(pos), normal: round(dir, 1e4) });
  }
  return out;
}

/**
 * A descending loop of rings around a vertical axis (a tower): `count` rings `spacing` apart along the
 * arc, dropping `drop` meters in all, each facing along the loop.
 */
export function ringsAround(prefix: string, type: RingType, center: [x: number, z: number], radius: number, startDeg: number, y0: number, drop: number, count: number, spacing = tuning.trials.placement.spacing): RingDef[] {
  const out: RingDef[] = [];
  const step = spacing / radius;
  const dy = count > 1 ? drop / (count - 1) : 0;
  for (let i = 0; i < count; i++) {
    const a = (startDeg * Math.PI) / 180 + i * step;
    const pos = new Vector3(center[0] + Math.sin(a) * radius, y0 - i * dy, center[1] - Math.cos(a) * radius);
    // Tangent of the circle (counter-clockwise seen from above), dipping with the drop.
    const dir = new Vector3(Math.cos(a) * spacing, -dy, Math.sin(a) * spacing).normalize();
    out.push({ id: `${prefix}-${String(i + 1).padStart(2, '0')}`, type, position: round(pos), normal: round(dir, 1e4) });
  }
  return out;
}

function round(v: Vector3, k = 100): Vec3 {
  return [Math.round(v.x * k) / k, Math.round(v.y * k) / k, Math.round(v.z * k) / k];
}

/** A capsule the generated structure keeps out of (the superstructure's `clear` list). */
export interface ClearCapsule {
  from: Vec3;
  to: Vec3;
  radius: number;
}

/**
 * What the generated structure keeps clear for the rings (D119, D121): each static ring's approach
 * cone on both sides (as a capsule as wide as the cone's open end), and the sightlines from each ring
 * to the next two in its line, so a line stays visible whatever the seed.
 */
export function ringClearances(rings: readonly RingDef[]): ClearCapsule[] {
  const p = tuning.trials.placement;
  const out: ClearCapsule[] = [];
  const statics = rings.filter((r) => !r.anchor);
  for (const r of statics) {
    const c = new Vector3(...r.position);
    const n = new Vector3(...r.normal);
    const len = r.type === 'tight' ? p.tightConeLength : p.coneLength;
    const from = c.clone().addScaledVector(n, -len);
    const to = c.clone().addScaledVector(n, len);
    out.push({ from: from.toArray() as Vec3, to: to.toArray() as Vec3, radius: (p.coneWidth / 2) * ringRadius(r) });
  }
  for (let i = 0; i < statics.length; i++) {
    const a = statics[i]!;
    for (const k of [1, 2]) {
      const b = statics[i + k];
      if (!b || lineOf(a.id) !== lineOf(b.id)) continue;
      out.push({ from: a.position, to: b.position, radius: p.chordRadius });
    }
  }
  return out;
}

/** The line a ring belongs to: its ID without the trailing number. */
export function lineOf(id: string): string {
  return id.replace(/-\d+$/, '');
}
