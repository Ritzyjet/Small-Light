import { cityPlan } from '../city/plan';
import { CROWD_SITES } from '../data/city/crowds';
import type { CrowdSiteDef } from '../data/city/crowds';
import { tierIndex } from '../data/city/tiers';
import { tuning } from '../tuning';
import { CellRng, hash4 } from '../world/superstructure/cellGen';
import type { Prim } from '../world/superstructure/cellGen';

/**
 * Where Lantern City's people stand (T3, D162). Pure: from a streamed cell part's prims (and, for
 * the towers' part, the city plan's roofs) to a flat list of figures, the same every time the cell
 * streams in. Figures never collide and nothing pushes the wanderer.
 *
 * Each figure is FIGURE_STRIDE floats: feet x, y, z (absolute), facing yaw (radians, 0 = looking
 * toward -z), height, width, phase (0..1), pace distance (m, 0 = standing), pace axis yaw, coat (0..1).
 */
export const FIGURE_STRIDE = 10;

const SITE: Record<string, CrowdSiteDef> = Object.fromEntries(CROWD_SITES.map((s) => [s.kind, s]));
const KIND: Partial<Record<Prim['kind'], CrowdSiteDef['kind']>> = { truss: 'bridge', rib: 'ledge', girder: 'girder' };

/** Figures on a cell part: `part` 'h' (towers: landmark girders and roofs) or 'm' (bridges and ledges). */
export function crowdFigures(prims: readonly Prim[], i: number, j: number, k: number, part: 'h' | 'm', seed = 0): Float32Array {
  const out: number[] = [];
  const C = tuning.superstructure.cellSize;
  for (const p of prims) {
    const kind = KIND[p.kind];
    if (!kind || (part === 'h') !== (kind === 'girder')) continue;
    // Only boxes turned a whole quarter: their tops are flat and level.
    const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
    const ex = turned ? p.sz : p.sx;
    const ez = turned ? p.sx : p.sz;
    const top = p.y + p.sy / 2;
    const rng = new CellRng(hash4(seed, Math.round(p.x * 4), Math.round(top * 4), Math.round(p.z * 4), 77));
    edge(out, rng, SITE[kind]!, p.x, top, p.z, ex, ez);
  }
  if (part === 'h') roofs(out, i, j, k, C, seed);
  return new Float32Array(out);
}

/** People along a flat top (centered at x, z; extents ex, ez), facing out across its short side. */
function edge(out: number[], rng: CellRng, site: CrowdSiteDef, x: number, top: number, z: number, ex: number, ez: number): void {
  const ti = tierIndex(top);
  const alongX = ex >= ez;
  const length = alongX ? ex : ez;
  const width = alongX ? ez : ex;
  const c = tuning.trials.living.crowds;
  if (width < site.minWidth || length < c.margin * 4 || !rng.chance(site.chance[ti]!)) return;
  const n = Math.round((length - c.margin * 2) * site.perTen[ti]! / 10 * (0.6 + 0.8 * rng.next()));
  for (let q = 0; q < n; q++) {
    const a = (rng.next() - 0.5) * (length - c.margin * 2);
    const b = (rng.next() - 0.5) * Math.max(0, width - c.margin * 2);
    const side = b >= 0 ? 1 : -1;
    // Looking out over the nearer long edge, give or take.
    const outYaw = alongX ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2;
    push(out, rng, alongX ? x + a : x + b, top, alongX ? z + b : z + a, outYaw + (rng.next() - 0.5) * 1.2, alongX ? Math.PI / 2 : 0, length / 2 - Math.abs(a) - c.margin);
  }
}

/** Roofs: towers whose top falls in this cell (owned by the cell holding its middle), people near the edge. */
function roofs(out: number[], i: number, j: number, k: number, C: number, seed: number): void {
  const x0 = i * C;
  const z0 = k * C;
  const y0 = j * C;
  const site = SITE.roof!;
  const c = tuning.trials.living.crowds;
  for (const t of cityPlan().towersIn(x0, x0 + C, z0, z0 + C)) {
    if (t.style === 'spire' || t.style === 'lattice' || t.style === 'cylinder') continue;
    const s = t.sections[t.sections.length - 1]!;
    const mx = (s.x0 + s.x1) / 2;
    const mz = (s.z0 + s.z1) / 2;
    if (s.y1 < y0 || s.y1 >= y0 + C || mx < x0 || mx >= x0 + C || mz < z0 || mz >= z0 + C) continue;
    const ti = tierIndex(s.y1);
    const rng = new CellRng(hash4(seed, t.id, 0, 0, 78));
    if (Math.min(s.x1 - s.x0, s.z1 - s.z0) < site.minWidth || !rng.chance(site.chance[ti]!)) continue;
    const w = s.x1 - s.x0;
    const d = s.z1 - s.z0;
    const n = Math.round((2 * (w + d)) * site.perTen[ti]! / 10 * (0.6 + 0.8 * rng.next()));
    const inset = c.margin + 0.6;
    for (let q = 0; q < n; q++) {
      // A point round the edge, a step in from it, looking out.
      let u = rng.next() * 2 * (w + d);
      let x: number;
      let z: number;
      let yaw: number;
      if (u < w) [x, z, yaw] = [s.x0 + u, s.z0 + inset, 0];
      else if ((u -= w) < d) [x, z, yaw] = [s.x1 - inset, s.z0 + u, -Math.PI / 2];
      else if ((u -= d) < w) [x, z, yaw] = [s.x1 - u, s.z1 - inset, Math.PI];
      else [x, z, yaw] = [s.x0 + inset, s.z1 - (u - w), Math.PI / 2];
      x = Math.min(s.x1 - inset, Math.max(s.x0 + inset, x));
      z = Math.min(s.z1 - inset, Math.max(s.z0 + inset, z));
      push(out, rng, x, s.y1, z, yaw + (rng.next() - 0.5) * 0.8, yaw + Math.PI / 2, 0);
    }
  }
}

function push(out: number[], rng: CellRng, x: number, y: number, z: number, yaw: number, paceYaw: number, room: number): void {
  const c = tuning.trials.living.crowds;
  const pace = rng.chance(c.paceShare) ? Math.min(Math.max(0, room), rng.range(c.paceDistance)) : 0;
  out.push(x, y, z, yaw, rng.range(c.height), rng.range(c.width), rng.next(), pace, paceYaw, rng.next());
}
