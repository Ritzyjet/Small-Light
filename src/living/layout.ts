import { cityLandmarks } from '../city/landmarks';
import { cityPlan } from '../city/plan';
import { BLIMPS } from '../data/city/ambient';
import { RAIL_ROUTES } from '../data/city/rails';
import { cityRings } from '../city/ringGen';
import { hashString } from '../core/rng';
import { CellRng } from '../world/superstructure/cellGen';
import type { RailRouteDef } from '../data/city/rails';
import { TRAFFIC_ROUTES } from '../data/city/traffic';
import { ringClearances } from '../trials/layout';
import type { ClearCapsule, RingDef } from '../trials/layout';
import { tuning } from '../tuning';
import type { RailLoopDef, UpdraftDef, Vec3 } from '../world/district';
import { pathClear, pathClearance, snapStreet, streetLoop, structureGap } from './paths';
import type { LaneDef } from './traffic';

/**
 * The living city's layout (T3): traffic lanes, rail loops, the moving rings riding them, and what
 * the generated dressing keeps clear for them. It is built from the data in src/data/city/ and the
 * city plan alone (planSeed, never `?seed=`), so moving rings that ride it keep stable IDs. Pure:
 * tests build exactly what the game builds.
 */
export interface LivingLayout {
  lanes: LaneDef[];
  /** Maglev loops for the district's rail system (trains, cars, beams and keep-outs come with it). */
  rails: RailLoopDef[];
  /** Keep-outs for the cells' dressing (the generated bridges, cables, signs and lights). */
  clear: ClearCapsule[];
  /** Moving rings riding the living city's carriers: drones and train cars (T3). */
  rings: RingDef[];
  /** Steam vents: a grate on a tower wall (solid) and the small updraft rising from it (D155). */
  vents: Array<{ updraft: UpdraftDef; grate: Box }>;
  /** Ad blimps' loops along avenues, at the height they were found clear (D155). */
  blimps: BlimpLoop[];
}

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/** A blimp's loop along avenues, as a lane: points at its clear height. */
export interface BlimpLoop {
  id: string;
  points: Vec3[];
}

/** Traffic lanes from the route data: each route's two directions, raised until clear of structure. */
function buildLanes(clear: ClearCapsule[], rings: RingDef[]): LaneDef[] {
  const t = tuning.trials.living.traffic;
  const p = tuning.trials.living.paths;
  const lanes: LaneDef[] = [];
  for (const r of TRAFFIC_ROUTES) {
    const kinds = r.avenues ? (['avenue'] as const) : (['avenue', 'street'] as const);
    const x0 = snapStreet('x', r.x[0], kinds).center;
    const x1 = snapStreet('x', r.x[1], kinds).center;
    const z0 = snapStreet('z', r.z[0], kinds).center;
    const z1 = snapStreet('z', r.z[1], kinds).center;
    let made: LaneDef[] | null = null;
    for (let k = 0; k <= t.tries && !made; k++) {
      const y = r.y + k * t.bump;
      const outer = streetLoop(x0, x1, z0, z1, y, t.laneOffset, t.cornerRadius, p.step);
      const inner = streetLoop(x0, x1, z0, z1, y, -t.laneOffset, t.cornerRadius, p.step, true);
      if (!pathClear(outer, t.clearGap, true) || !pathClear(inner, t.clearGap, true)) continue;
      // Lanes whose drones carry rings keep the ring's sweep clear too.
      if (r.ringDrones && (!pathClear(lift(outer, t.ringLift), ringGap(), true) || !pathClear(lift(inner, t.ringLift), ringGap(), true))) continue;
      made = [
        { id: `${r.id}-a`, route: r.id, points: outer, speed: r.speed, mix: r.mix, ringDrones: r.ringDrones ?? 0 },
        { id: `${r.id}-b`, route: r.id, points: inner, speed: r.speed, mix: r.mix, ringDrones: r.ringDrones ?? 0 },
      ];
    }
    if (!made) throw new Error(`traffic route ${r.id}: no clear height`);
    for (const l of made) {
      lanes.push(l);
      clear.push(...pathClearance(l.points, t.clearRadius, true));
      if (!l.ringDrones) continue;
      clear.push(...pathClearance(l.points, ringGap(), true, t.ringLift));
      for (let k = 1; k <= l.ringDrones; k++) rings.push(movingRing(`${l.id}-r${k}`, `${l.id}:ring${k}`, t.ringLift));
    }
  }
  return lanes;
}

const lift = (points: readonly Vec3[], dy: number): Vec3[] => points.map((p) => [p[0], p[1] + dy, p[2]]);

/** How far a moving ring's center keeps from structure: its radius and a margin (m). */
const ringGap = (): number => tuning.trials.rings.moving.radius + tuning.trials.living.ringMargin;

/** A moving ring `up` m above its carrier's center, facing along its travel. */
const movingRing = (id: string, carrier: string, up: number): RingDef => ({ id, type: 'moving', position: [0, up, 0], normal: [0, 0, 1], anchor: { mover: carrier } });

/** The four streets a rail route runs along: from its data, or round Central Station. */
function railStreets(r: RailRouteDef): [x0: number, x1: number, z0: number, z1: number] {
  if (r.station) {
    const st = cityLandmarks().list.find((l) => l.id === 'station')!;
    const [cx, , cz] = st.center;
    const plan = cityPlan();
    // The streets right beside the block, where the station's girders leave (city/landmarks.ts).
    const z0 = plan.zStreets.filter((s) => s.center < cz).pop()!.center;
    const z1 = plan.zStreets.find((s) => s.center > cz)!.center;
    return [snapStreet('x', cx - r.station.reach).center, snapStreet('x', cx + r.station.reach).center, z0, z1];
  }
  return [snapStreet('x', r.x![0]).center, snapStreet('x', r.x![1]).center, snapStreet('z', r.z![0]).center, snapStreet('z', r.z![1]).center];
}

/**
 * Rail loops from the route data, along the streets' centerlines, raised until the cars and the
 * rings they carry clear the structure. Trains are spaced evenly; the first `ringTrains` carry a
 * moving ring above their middle car (ids `${route}-r1`, ...).
 */
function buildRails(clear: ClearCapsule[], rings: RingDef[]): RailLoopDef[] {
  const t = tuning.trials.living.rails;
  const p = tuning.trials.living.paths;
  const car = tuning.train;
  const out: RailLoopDef[] = [];
  // A ring rides above its car's center, half a car above the rail top; cars lean up to half a car
  // sideways in banked turns, so the ring's sweep is kept that much wider.
  const ringAt = car.carHeight / 2 + t.ringLift;
  const sway = car.carHeight / 2;
  for (const r of RAIL_ROUTES) {
    const [x0, x1, z0, z1] = railStreets(r);
    let points: Vec3[] | null = null;
    for (let k = 0; k <= t.tries && !points; k++) {
      const y = r.y + k * t.bump;
      const loop = streetLoop(x0, x1, z0, z1, y, 0, t.cornerRadius, p.step);
      if (!pathClear(lift(loop, car.carHeight / 2), t.carGap, true)) continue;
      if (r.ringTrains > 0 && !pathClear(lift(loop, ringAt), ringGap() + sway, true)) continue;
      points = loop;
    }
    if (!points) throw new Error(`rail route ${r.id}: no clear height`);
    // Lead cars spaced evenly round the loop (its length is only known once built: use the polyline's).
    let length = 0;
    for (let q = 0; q < points.length; q++) {
      const a = points[q]!;
      const b = points[(q + 1) % points.length]!;
      length += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const trains = Array.from({ length: t.trains }, (_, q) => ({ cars: t.cars, start: (length * q) / t.trains }));
    out.push({ id: r.id, points, pylonSpacing: Infinity, trains });
    if (r.ringTrains > 0) clear.push(...pathClearance(points, ringGap() + sway, true, ringAt));
    const mid = Math.floor(t.cars / 2);
    for (let q = 0; q < r.ringTrains; q++) rings.push(movingRing(`${r.id}-r${q + 1}`, `${r.id}:${q}:${mid}`, t.ringLift));
  }
  return out;
}

/** Distance from a point to a segment (absolute). */
function segmentGap(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = ab[0]! * ab[0]! + ab[1]! * ab[1]! + ab[2]! * ab[2]!;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0]! + (p[1] - a[1]) * ab[1]! + (p[2] - a[2]) * ab[2]!) / len2)) : 0;
  return Math.hypot(a[0] + ab[0]! * t - p[0], a[1] + ab[1]! * t - p[1], a[2] + ab[2]! * t - p[2]);
}

/**
 * Steam vents (trials doc, Ambient: steam vents can add small updrafts): grates on tower walls in
 * the Underhive, each with a small updraft rising from it. Placed from the plan alone (they are
 * solid and move the glider), kept apart, clear of structure up the column, and away from every
 * ring's approach cone and chords and every other living path.
 */
function buildVents(keep: readonly ClearCapsule[]): Array<{ updraft: UpdraftDef; grate: Box }> {
  const v = tuning.trials.living.vents;
  const plan = cityPlan();
  const rng = new CellRng(hashString(`${tuning.trials.city.planSeed}:vents`));
  const out: Array<{ updraft: UpdraftDef; grate: Box }> = [];
  // The grate covers the column's footprint, from the wall out.
  const half = v.radius + 1;
  const depth = half * 2;
  const reach = depth;
  for (let tries = 0; tries < v.tries && out.length < v.count; tries++) {
    const x = (rng.next() * 2 - 1) * v.within;
    const z = (rng.next() * 2 - 1) * v.within;
    const y = rng.range(v.band);
    const towers = plan.towersIn(x - 150, x + 150, z - 150, z + 150);
    if (!towers.length) continue;
    const tower = towers[Math.floor(rng.next() * towers.length)]!;
    const sec = tower.sections.find((s) => y >= s.y0 + 20 && y < s.y1 - 20);
    if (!sec) continue;
    // A face, and a place along it, away from the corners.
    const face = Math.floor(rng.next() * 4);
    const along = 0.2 + rng.next() * 0.6;
    const nx = face === 0 ? 1 : face === 1 ? -1 : 0;
    const nz = face === 2 ? 1 : face === 3 ? -1 : 0;
    const wx = nx > 0 ? sec.x1 : nx < 0 ? sec.x0 : sec.x0 + (sec.x1 - sec.x0) * along;
    const wz = nz > 0 ? sec.z1 : nz < 0 ? sec.z0 : sec.z0 + (sec.z1 - sec.z0) * along;
    // The column rises just out from the wall, over the grate.
    const cx = wx + nx * (v.radius + 1);
    const cz = wz + nz * (v.radius + 1);
    const base: Vec3 = [cx, y, cz];
    if (out.some((o) => Math.hypot(o.updraft.base[0] - cx, o.updraft.base[1] - y, o.updraft.base[2] - cz) < v.spacing)) continue;
    let clear = true;
    for (let h = v.grateHeight + 2; h <= v.height && clear; h += 10) clear = structureGap(cx, y + h, cz, v.radius) >= v.radius;
    // Clear of the rings' cones and chords, the lanes and rails, the landmarks' keep-outs.
    for (let h = 0; h <= v.height && clear; h += 10) {
      const p: Vec3 = [cx, y + h, cz];
      clear = keep.every((k) => segmentGap(p, k.from, k.to) > k.radius + reach);
    }
    if (!clear) continue;
    const grate: Box = {
      x0: nx === 0 ? cx - half : Math.min(wx, wx + nx * depth),
      x1: nx === 0 ? cx + half : Math.max(wx, wx + nx * depth),
      y0: y - v.grateHeight,
      y1: y,
      z0: nz === 0 ? cz - half : Math.min(wz, wz + nz * depth),
      z1: nz === 0 ? cz + half : Math.max(wz, wz + nz * depth),
    };
    out.push({ updraft: { base, radius: v.radius, height: v.height, speed: v.speed }, grate });
  }
  return out;
}

/** Ad blimps' loops along avenues, raised `bump` m at a time until the blimp's sweep clears structure. */
function buildBlimps(clear: ClearCapsule[]): BlimpLoop[] {
  const b = tuning.trials.living.blimps;
  const p = tuning.trials.living.paths;
  const out: BlimpLoop[] = [];
  const avenue = ['avenue'] as const;
  for (const d of BLIMPS) {
    const x0 = snapStreet('x', d.x[0], avenue).center;
    const x1 = snapStreet('x', d.x[1], avenue).center;
    const z0 = snapStreet('z', d.z[0], avenue).center;
    const z1 = snapStreet('z', d.z[1], avenue).center;
    const reach = Math.max(b.size[0], b.size[1]) / 2 + b.gap;
    let made: BlimpLoop | null = null;
    for (let k = 0; k <= b.tries && !made; k++) {
      const points = streetLoop(x0, x1, z0, z1, d.y + k * b.bump, 0, b.cornerRadius, p.step, d.reverse);
      if (!pathClear(points, reach, true)) continue;
      made = { id: d.id, points };
      clear.push(...pathClearance(points, reach, true));
    }
    if (!made) throw new Error(`blimp ${d.id}: no clear height`);
    out.push(made);
  }
  return out;
}

function build(): LivingLayout {
  const clear: ClearCapsule[] = [];
  const rings: RingDef[] = [];
  const lanes = buildLanes(clear, rings);
  const rails = buildRails(clear, rings);
  const blimps = buildBlimps(clear);
  // Vents are solid and push the glider: keep them off every ring's line and every living path.
  const statics = cityRings().rings;
  const vents = buildVents([...ringClearances(statics), ...cityLandmarks().clear, ...clear]);
  return { lanes, rails, clear, rings, vents, blimps };
}

let cached: LivingLayout | null = null;

/** The living city's layout (built once, from the plan). */
export function cityLiving(): LivingLayout {
  if (!cached) cached = build();
  return cached;
}
