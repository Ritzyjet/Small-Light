import { Vector3 } from 'three';
import { tuning } from '../tuning';
import { ringRadius, ringsAlong, ringsAround } from '../trials/layout';
import type { RingDef, RingType } from '../trials/layout';
import type { Vec3 } from '../world/district';
import { blocked, CellRng, primDistance, segmentDistanceSq } from '../world/superstructure/cellGen';
import type { KeepOut } from '../world/superstructure/cellGen';
import { hashString } from '../core/rng';
import { cityLandmarks } from './landmarks';
import type { CityLandmarks } from './landmarks';
import { CityPlan, cityPlan } from './plan';
import type { Street, Tower } from './plan';

/**
 * Lantern City's rings (T2, trials doc, Rings; D133). Hand-authored pieces (the dive line off the
 * Launch Ledge and the Discovery rings) plus generator-placed filler: lines of 3 to 8 along street
 * canyons, loops around Crown spires, drops spiraling down open shafts and tight threads through the
 * narrow streets. Everything comes from the plan seed, never `?seed=`, so IDs are stable.
 *
 * Every candidate is checked against the plan's towers and the landmarks before it is kept: each
 * ring's approach cones (both sides) and the chords to the next two rings of its line must be clear.
 * Generated dressing then keeps out of the same capsules (ringClearances), for any seed.
 */

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

function towerBoxes(t: Tower): Box[] {
  const out: Box[] = t.sections.map((s) => ({ ...s }));
  const last = t.sections[t.sections.length - 1]!;
  if (t.cap > 0 || t.mast > 0) out.push({ x0: last.x0, x1: last.x1, y0: t.top, y1: CityPlan.peak(t) + 6, z0: last.z0, z1: last.z1 });
  return out;
}

function pointBoxDistance(x: number, y: number, z: number, b: Box): number {
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dy = Math.max(b.y0 - y, 0, y - b.y1);
  const dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dy, dz);
}

/** Clearance checks against the plan's towers and the landmarks' prims. */
class Checker {
  constructor(
    private readonly plan: CityPlan,
    private readonly landmarks: CityLandmarks,
  ) {}

  /** Whether a capsule from a to b (radius r) is clear of every tower and landmark prim. */
  clear(a: Vector3, b: Vector3, r: number): boolean {
    const pad = r + 2;
    const x0 = Math.min(a.x, b.x) - pad;
    const x1 = Math.max(a.x, b.x) + pad;
    const z0 = Math.min(a.z, b.z) - pad;
    const z1 = Math.max(a.z, b.z) + pad;
    const len = a.distanceTo(b);
    const steps = Math.max(1, Math.ceil(len / 2));
    const boxes = [...this.plan.towersIn(x0, x1, z0, z1).flatMap(towerBoxes), ...this.landmarks.solids];
    for (let q = 0; q <= steps; q++) {
      const t = q / steps;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const z = a.z + (b.z - a.z) * t;
      for (const bx of boxes) if (pointBoxDistance(x, y, z, bx) < r) return false;
    }
    // Landmark prims: a quick capsule test first, then their exact distance along the segment.
    const k: KeepOut = { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, r };
    for (const p of this.landmarks.prims) {
      if (!blocked(p, [k])) continue;
      for (let q = 0; q <= steps; q++) {
        const t = q / steps;
        if (primDistance(p, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t) < r) return false;
      }
    }
    return true;
  }

  /** A ring's cones and the chords to the rings after it in its line. */
  ring(r: RingDef, line: readonly RingDef[], q: number): boolean {
    const p = tuning.trials.placement;
    const c = new Vector3(...r.position);
    const n = new Vector3(...r.normal);
    const len = r.type === 'tight' ? p.tightConeLength : p.coneLength;
    const wide = (p.coneWidth / 2) * ringRadius(r) + tuning.trials.city.ringMargin * 0.5;
    if (!this.clear(c.clone().addScaledVector(n, -len), c.clone().addScaledVector(n, len), wide)) return false;
    for (const k of [1, 2]) {
      const o = line[q + k];
      if (o && !this.clear(c, new Vector3(...o.position), p.chordRadius + 1)) return false;
    }
    return true;
  }

  line(rings: readonly RingDef[]): boolean {
    return rings.every((r, q) => this.ring(r, rings, q));
  }
}

/** Two lines' rings too close together (a ring inside another's cone). */
function crowds(a: readonly RingDef[], taken: readonly RingDef[]): boolean {
  const p = tuning.trials.placement;
  for (const r of a) {
    const c = new Vector3(...r.position);
    for (const o of taken) {
      const oc = new Vector3(...o.position);
      const on = new Vector3(...o.normal);
      const len = o.type === 'tight' ? p.tightConeLength : p.coneLength;
      const d2 = segmentDistanceSq(c.x, c.y, c.z, c.x, c.y, c.z, oc.x - on.x * len, oc.y - on.y * len, oc.z - on.z * len, oc.x + on.x * len, oc.y + on.y * len, oc.z + on.z * len);
      if (d2 < (ringRadius(r) + ringRadius(o) + 10) ** 2) return true;
    }
  }
  return false;
}

export interface CityRings {
  rings: RingDef[];
}

/** A street's centerline at one height, as a straight path from `a` to `b` along it, descending `drop`. */
function streetPath(axis: 'x' | 'z', s: Street, a: number, b: number, y: number, drop: number): Vec3[] {
  return axis === 'x'
    ? [
        [s.center, y, a],
        [s.center, y - drop, b],
      ]
    : [
        [a, y, s.center],
        [b, y - drop, s.center],
      ];
}

function build(): CityRings {
  const plan = cityPlan();
  const lm = cityLandmarks();
  const check = new Checker(plan, lm);
  const pl = tuning.trials.placement;
  const g = tuning.trials.city.rings;
  const r = new CellRng(hashString(`city-rings:${plan.seed}`));
  const all: RingDef[] = [];
  const keep = (line: RingDef[]): boolean => {
    if (!line.length || !check.line(line) || crowds(line, all)) return false;
    all.push(...line);
    return true;
  };

  // ── The dive line off the Launch Ledge: the first five rings, a gentle descent down the avenue ──
  const L = lm.launch;
  const diveX = plan.spindle.x0 - g.diveOffset;
  const y0 = L.top - g.diveDrop;
  const dive = ringsAlong('dive', 'standard', [
    [diveX, y0, L.center[1] - g.diveStart],
    [diveX, y0 - (pl.spacing * 4) / g.diveSlope, L.center[1] - g.diveStart - pl.spacing * 4],
  ]);
  if (!keep(dive)) throw new Error('the dive line is blocked');
  // ...continuing down the avenue, steeper, toward the Skyline.
  const last = dive[dive.length - 1]!.position;
  const avenueLen = pl.spacing * (g.avenueRings - 1);
  keep(
    ringsAlong('avenue', 'standard', [
      [diveX, last[1] - pl.spacing / g.diveSlope, last[2] - pl.spacing],
      [diveX * 0.3, last[1] - pl.spacing / g.diveSlope - avenueLen / g.avenueSlope, last[2] - pl.spacing - avenueLen],
    ]),
  );

  // ── Discovery rings at the landmarks ──
  for (const l of lm.list) {
    if (!check.ring(l.discovery, [l.discovery], 0)) throw new Error(`discovery ring ${l.discovery.id} is blocked`);
    all.push(l.discovery);
  }

  const inCore = (rs: RingDef[]) => rs.every((x) => Math.hypot(x.position[0], x.position[2]) < tuning.trials.city.radius - 200);
  const tryLine = (rs: RingDef[]) => inCore(rs) && keep(rs);

  // ── Loops around Crown spires that stand above their neighbors ──
  let loops = 0;
  const spires = plan.towers.filter((t) => t.top > 2300 && t !== plan.spindle).sort((a, b) => Math.hypot((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2) - Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2));
  for (const t of spires) {
    if (loops >= g.loops) break;
    const cx = (t.x0 + t.x1) / 2;
    const cz = (t.z0 + t.z1) / 2;
    const radius = Math.max(t.x1 - t.x0, t.z1 - t.z0) / 2 + g.loopGap;
    const top = Math.min(t.top - 40, 3000);
    const line = ringsAround(`loop-${t.id}`, 'standard', [cx, cz], radius, r.next() * 360, top, g.loopDrop, g.loopRings);
    if (tryLine(line)) loops++;
  }

  // ── Drops spiraling down open shafts (plazas) from the Skyline into the Boulevards ──
  let drops = 0;
  const plazas = plan.blocks.filter((b) => b.plaza && Math.min(b.x1 - b.x0, b.z1 - b.z0) > 150).sort((a, b) => Math.hypot((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2) - Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2));
  for (const b of plazas) {
    if (drops >= g.drops) break;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const top = 1400 - (drops % 3) * 500;
    const line = ringsAround(`drop-${b.ix}-${b.iz}`, 'standard', [cx, cz], g.dropRadius, r.next() * 360, top, g.dropDepth, g.dropRings);
    if (tryLine(line)) drops++;
  }

  // ── Street lines of 3 to 8 standard rings, in the Skyline, Boulevards, Underhive and a few in the Crown ──
  const bands: Array<{ y: [number, number]; share: number; prefix: string }> = [
    { y: [1950, 2800], share: g.crownShare, prefix: 'crown' },
    { y: [700, 1700], share: g.skylineShare, prefix: 'sky' },
    { y: [-300, 500], share: g.boulevardShare, prefix: 'blvd' },
    { y: [-1500, -500], share: g.underhiveShare, prefix: 'under' },
  ];
  const standardTarget = tuning.trials.city.rings.standard;
  const streetsAll: Array<{ axis: 'x' | 'z'; s: Street }> = [
    ...plan.xStreets.filter((s) => s.kind !== 'narrow').map((s) => ({ axis: 'x' as const, s })),
    ...plan.zStreets.filter((s) => s.kind !== 'narrow').map((s) => ({ axis: 'z' as const, s })),
  ];
  for (const band of bands) {
    const want = Math.round(standardTarget * band.share);
    let have = 0;
    for (let tries = 0; have < want && tries < 4000; tries++) {
      const { axis, s } = streetsAll[Math.floor(r.next() * streetsAll.length)]!;
      if (Math.abs(s.center) > tuning.trials.city.radius - 400) continue;
      const n = Math.min(8, Math.max(3, r.int([3, 8])));
      const len = pl.spacing * (n - 1);
      const lim = Math.sqrt(Math.max(0, (tuning.trials.city.radius - 400) ** 2 - s.center ** 2));
      const a = (r.next() * 2 - 1) * (lim - len);
      const dir = r.chance(0.5) ? 1 : -1;
      const y = band.y[0] + r.next() * (band.y[1] - band.y[0]);
      const drop = len / (g.lineSlope[0] + r.next() * (g.lineSlope[1] - g.lineSlope[0]));
      const id = `${band.prefix}-${axis}${s.index}-${Math.round(a / 10)}`;
      const line = ringsAlong(id, 'standard', streetPath(axis, s, a, a + dir * len, y, drop));
      if (line.length === n && tryLine(line)) have += n;
    }
  }

  // ── Tight threads through the narrow streets ──
  const narrow: Array<{ axis: 'x' | 'z'; s: Street }> = [
    ...plan.xStreets.filter((s) => s.kind === 'narrow').map((s) => ({ axis: 'x' as const, s })),
    ...plan.zStreets.filter((s) => s.kind === 'narrow').map((s) => ({ axis: 'z' as const, s })),
  ];
  let tight = 0;
  for (let tries = 0; tight < tuning.trials.city.rings.tight && tries < 4000; tries++) {
    const { axis, s } = narrow[Math.floor(r.next() * narrow.length)]!;
    if (Math.abs(s.center) > tuning.trials.city.radius - 400) continue;
    const n = 5;
    const len = g.tightSpacing * (n - 1);
    const lim = Math.sqrt(Math.max(0, (tuning.trials.city.radius - 400) ** 2 - s.center ** 2));
    const a = (r.next() * 2 - 1) * (lim - len);
    const y = r.chance(0.5) ? -1400 + r.next() * 900 : -300 + r.next() * 1500;
    const id = `thread-${axis}${s.index}-${Math.round(a / 10)}`;
    const line = ringsAlong(id, 'tight' as RingType, streetPath(axis, s, a, a + len, y, len / 10), g.tightSpacing);
    if (line.length === n && tryLine(line)) tight += n;
  }

  return { rings: all };
}

let cached: CityRings | null = null;

export function cityRings(): CityRings {
  if (!cached) cached = build();
  return cached;
}
