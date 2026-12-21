import { TRAFFIC_ROUTES } from '../data/city/traffic';
import type { ClearCapsule, RingDef } from '../trials/layout';
import { tuning } from '../tuning';
import { pathClear, pathClearance, snapStreet, streetLoop } from './paths';
import type { LaneDef } from './traffic';

/**
 * The living city's layout (T3): lanes, and what the generated dressing keeps clear for them. It is
 * built from the data in src/data/city/ and the city plan alone (planSeed, never `?seed=`), so moving
 * rings that ride it keep stable IDs. Pure: tests build exactly what the game builds.
 */
export interface LivingLayout {
  lanes: LaneDef[];
  /** Keep-outs for the cells' dressing (the generated bridges, cables, signs and lights). */
  clear: ClearCapsule[];
  /** Moving rings riding the living city's carriers (T3). */
  rings: RingDef[];
}

/** Traffic lanes from the route data: each route's two directions, raised until clear of structure. */
function buildLanes(clear: ClearCapsule[]): LaneDef[] {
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
      made = [
        { id: `${r.id}-a`, route: r.id, points: outer, speed: r.speed, mix: r.mix, ringDrones: r.ringDrones ?? 0 },
        { id: `${r.id}-b`, route: r.id, points: inner, speed: r.speed, mix: r.mix, ringDrones: r.ringDrones ?? 0 },
      ];
    }
    if (!made) throw new Error(`traffic route ${r.id}: no clear height`);
    for (const l of made) {
      lanes.push(l);
      clear.push(...pathClearance(l.points, t.clearRadius, true));
    }
  }
  return lanes;
}

function build(): LivingLayout {
  const clear: ClearCapsule[] = [];
  const lanes = buildLanes(clear);
  return { lanes, clear, rings: [] };
}

let cached: LivingLayout | null = null;

/** The living city's layout (built once, from the plan). */
export function cityLiving(): LivingLayout {
  if (!cached) cached = build();
  return cached;
}
