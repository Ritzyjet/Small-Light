import { CITY_LIGHTS, TIERS, tierIndex } from '../data/city/tiers';
import { tuning } from '../tuning';
import { blocked, CellRng, cellKey, hash4, keepOutsNear, prim } from '../world/superstructure/cellGen';
import type { CellContent, GenContext, Prim, Tier } from '../world/superstructure/cellGen';
import { cityLandmarks } from './landmarks';
import { cityPlan } from './plan';
import type { CityPlan, Section, Street, Tower } from './plan';

/**
 * Lantern City's cells (T2, D129-D131): the same 400 m cells, streaming, collision and draw pools as
 * the M1.5 superstructure (environment-v1), filled from the city plan instead.
 *
 * - tier 0: the towers (clipped to the cell, split at tier boundaries so each part takes its tier's
 *   tint and windows), their crowns, masts and beacons, and the landmarks' big forms;
 * - tier 1: bridges, ledges and balconies, pipes, billboards;
 * - tier 2: cables, blade signs and pictograms, small lights.
 *
 * Towers come from the plan alone and keep out of nothing: rings are placed in the streets, clear of
 * every tower by construction (tested). Everything in tiers 1 and 2 keeps out of the keep-outs (ring
 * cones and sightlines, landmarks, updrafts), as in M1.5 (D96).
 */

const SALT = { dress: 21, small: 22, tower: 23 };

/** Tier boundaries inside the city (tops of the lower tiers), high to low. */
const BOUNDS = TIERS.slice(1).map((t) => t.top);

export function generateCityCell(ctx: GenContext, i: number, j: number, k: number, tier: Tier): CellContent {
  const plan = cityPlan();
  const C = tuning.superstructure.cellSize;
  const ov = tuning.superstructure.overhang;
  const x0 = i * C;
  const y0 = j * C;
  const z0 = k * C;
  const x1 = x0 + C;
  const y1 = y0 + C;
  const z1 = z0 + C;
  const prims: Prim[] = [];
  const keep = keepOutsNear(ctx, i, j, k);
  const landmarks = cityLandmarks();
  const own = landmarks.byCell.get(cellKey(i, j, k)) ?? [];
  /** Whether a box (yaw 0 or a quarter turn) stays inside the cell plus its overhang. */
  const inside = (p: Prim): boolean => {
    const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
    const hx = (p.kind === 'tank' ? (p.axis === 0 ? p.sy : p.sx) : turned ? p.sz : p.sx) / 2;
    const hz = (p.kind === 'tank' ? (p.axis === 2 ? p.sy : p.sx) : turned ? p.sx : p.sz) / 2;
    const hy = (p.kind === 'tank' ? (p.axis === 1 ? p.sy : p.sx) : p.sy) / 2;
    return p.x - hx >= x0 - ov && p.x + hx <= x1 + ov && p.y - hy >= y0 - ov && p.y + hy <= y1 + ov && p.z - hz >= z0 - ov && p.z + hz <= z1 + ov;
  };
  const dress = (p: Prim): boolean => {
    if (!inside(p) || blocked(p, keep)) return false;
    prims.push(p);
    return true;
  };

  // ── Tier 0: towers ──
  const towers = plan.towersIn(x0, x1, z0, z1);
  for (const t of towers) towerParts(t, x0, x1, y0, y1, z0, z1, prims, false);
  for (const p of own) if (p.tier === 0) prims.push(p);
  if (tier === 0) return { i, j, k, tier, prims, patches: [] };

  // ── Tier 1 and 2: dressing in the streets ──
  const cy = y0 + C / 2;
  const ti = tierIndex(cy);
  const c = tuning.trials.city;
  const dist = Math.hypot(x0 + C / 2, z0 + C / 2);
  const thin = 1 - Math.max(0, Math.min(1, (dist - c.radius) / c.fringe));
  const streets = plan.streetsIn(x0, x1, z0, z1);
  const count = (mean: number, r: CellRng) => (streets.length ? r.count(mean * thin, ctx.density) : 0);
  const spots = new Spots(plan, streets, x0, x1, y0, y1, z0, z1);
  const tiers = TIERS[ti]!;
  const colorOf = (r: CellRng, intensity: number): number[] => {
    const hex = CITY_LIGHTS[tiers.lights[Math.floor(r.next() * tiers.lights.length)]!]!;
    return [((hex >> 16) & 255) / 255 * intensity, ((hex >> 8) & 255) / 255 * intensity, (hex & 255) / 255 * intensity];
  };

  // Lattice braces (medium detail).
  const braces: Prim[] = [];
  for (const t of towers) if (t.style === 'lattice') towerParts(t, x0, x1, y0, y1, z0, z1, braces, true);
  prims.push(...braces.filter((p) => p.tier === 1));
  const r1 = new CellRng(hash4(ctx.seed, i, j, k, SALT.dress));
  // Bridges (in the Deep: thick machine layers with glowing vents under them).
  for (let n = count(c.bridges[ti]!, r1); n > 0; n--) {
    const s = spots.across(r1);
    if (!s) continue;
    const deep = tiers.id === 'deep';
    const width = r1.range(c.bridgeWidth) * (deep ? 3 : 1);
    const thick = r1.range(c.bridgeThickness) * (deep ? 4 : 1);
    const p = s.box('truss', 1, s.span + 2, thick, width);
    p.shade = r1.next();
    p.win = tiers.id === 'skyline' || tiers.id === 'boulevards' ? 2.2 * c.windows[ti]! : 0;
    p.seed = r1.next() * 1000;
    p.tint = TIERS[ti]!.tint;
    dress(p);
  }
  // Ledges and balconies.
  for (let n = count(c.ledges[ti]!, r1); n > 0; n--) {
    const s = spots.wall(r1);
    if (!s) continue;
    const out = r1.range(c.ledgeOut);
    const p = s.onWall('rib', 1, r1.range([8, 30]), r1.range([1.5, 3]), out, out / 2);
    p.shade = r1.next();
    p.tint = TIERS[ti]!.tint;
    dress(p);
  }
  // Pipes: along walls, up walls, and across streets.
  for (let n = count(c.pipes[ti]!, r1); n > 0; n--) {
    const d = r1.range(c.pipeDiameter);
    const roll = r1.next();
    if (roll < 0.3) {
      const s = spots.across(r1);
      if (!s) continue;
      const p = s.tube(d, s.span + 2);
      p.shade = r1.next();
      p.tint = TIERS[ti]!.tint;
      dress(p);
    } else {
      const s = spots.wall(r1);
      if (!s) continue;
      const p = s.pipe(d, roll < 0.65 ? 'along' : 'up', r1.range([40, 160]));
      p.shade = r1.next();
      p.tint = TIERS[ti]!.tint;
      dress(p);
    }
  }
  // Billboards: flat on a wall, facing the street.
  for (let n = count(c.signs[ti]! * 0.35, r1); n > 0; n--) {
    const s = spots.wall(r1);
    if (!s) continue;
    const p = s.billboard(r1.range(c.billboard.width), r1.range(c.billboard.height));
    p.seed = Math.floor(r1.next() * 65536);
    p.tint = colorOf(r1, c.signIntensity);
    dress(p);
  }
  for (const p of own) if (p.tier === 1) prims.push(p);
  if (tier === 1) return { i, j, k, tier, prims, patches: [] };

  const r2 = new CellRng(hash4(ctx.seed, i, j, k, SALT.small));
  // Cables across the streets.
  for (let n = count(c.cables[ti]!, r2); n > 0; n--) {
    const s = spots.across(r2);
    if (!s) continue;
    const th = r2.range(c.cableThickness);
    const p = s.box('cable', 2, s.span + 1, th, th);
    p.shade = r2.next();
    dress(p);
  }
  // Power and signal lines running along the streets (wide canyons and crossings are never empty).
  for (let n = count(c.alongCables[ti]!, r2); n > 0; n--) {
    const s = spots.along(r2);
    if (!s) continue;
    const th = r2.range(c.cableThickness);
    const len = r2.range(c.alongCableLength);
    const p = s.axis === 'x' ? prim('cable', 2, s.cross, s.y, s.along, th, th, len) : prim('cable', 2, s.along, s.y, s.cross, len, th, th);
    p.shade = r2.next();
    dress(p);
  }
  // Blade signs (out from a wall, facing along the street) and small pictograms flat on the wall.
  for (let n = count(c.signs[ti]!, r2); n > 0; n--) {
    const s = spots.wall(r2);
    if (!s) continue;
    const pict = r2.chance(0.3);
    const p = pict ? s.billboard(r2.range(c.pictogram), r2.range(c.pictogram), 2) : s.blade(r2.range(c.blade.width), r2.range(c.blade.height), r2.range(c.blade.out));
    p.seed = Math.floor(r2.next() * 65536);
    p.tint = colorOf(r2, c.signIntensity);
    // D164: a few blade signs are solid, so the rope ties onto them (from the seed: no extra draw).
    if (!pict && (p.seed % 1000) / 1000 < c.grappleSignShare) p.collide = true;
    dress(p);
  }
  // Small lights on the walls.
  for (let n = count(c.lights[ti]!, r2); n > 0; n--) {
    const s = spots.wall(r2);
    if (!s) continue;
    const size = r2.range(tuning.superstructure.light.size);
    const p = s.onWall('light', 2, size, size * r2.range([0.4, 1.2]), 0.4, 0.2);
    p.collide = false;
    p.tint = colorOf(r2, 1);
    dress(p);
  }
  for (const p of own) if (p.tier === 2) prims.push(p);
  return { i, j, k, tier, prims, patches: [] };
}

/** One tower's parts inside a cell: its sections clipped to the cell and split at tier bounds, then its crown. */
function towerParts(t: Tower, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, out: Prim[], detail: boolean): void {
  const c = tuning.trials.city;
  const spans: Array<[number, number, Section]> = [];
  for (const s of t.sections) {
    let a = Math.max(s.y0, y0);
    const b = Math.min(s.y1, y1);
    if (b <= a) continue;
    for (const bound of BOUNDS) {
      if (bound > a && bound < b) {
        spans.push([a, bound, s]);
        a = bound;
      }
    }
    spans.push([a, b, s]);
  }
  const midX = (t.x0 + t.x1) / 2;
  const midZ = (t.z0 + t.z1) / 2;
  const ownsCenter = midX >= x0 && midX < x1 && midZ >= z0 && midZ < z1;
  for (const [a, b, s] of spans) {
    const ti = tierIndex((a + b) / 2);
    const tint = TIERS[ti]!.tint.map((v) => v * (0.8 + 0.4 * t.shade));
    const win = c.windows[ti]! * t.windows * 2.5;
    const add = (kind: Prim['kind'], px0: number, px1: number, pz0: number, pz1: number, ya = a, yb = b, tier: Tier = 0) => {
      const cx0 = Math.max(px0, x0);
      const cx1 = Math.min(px1, x1);
      const cz0 = Math.max(pz0, z0);
      const cz1 = Math.min(pz1, z1);
      if (cx1 - cx0 < 0.05 || cz1 - cz0 < 0.05 || yb - ya < 0.05) return;
      const p = prim(kind, tier, (cx0 + cx1) / 2, (ya + yb) / 2, (cz0 + cz1) / 2, cx1 - cx0, yb - ya, cz1 - cz0);
      p.shade = t.shade;
      p.tint = tint;
      p.win = kind === 'mass' ? win : 0;
      p.seed = (t.id % 997) + ti * 0.37;
      out.push(p);
    };
    if (t.style === 'cylinder') {
      if (!ownsCenter) continue;
      const p = prim('tank', 0, (s.x0 + s.x1) / 2, (a + b) / 2, (s.z0 + s.z1) / 2, Math.min(s.x1 - s.x0, s.z1 - s.z0), b - a, 0);
      p.axis = 1;
      p.shade = t.shade;
      p.tint = tint;
      out.push(p);
    } else if (t.style === 'lattice') {
      const r = new CellRng(t.id * 7919 + 13);
      const col = r.range(c.lattice.column);
      const brace = r.range(c.lattice.brace);
      for (const [cx, cz] of [
        [s.x0, s.z0],
        [s.x1 - col, s.z0],
        [s.x0, s.z1 - col],
        [s.x1 - col, s.z1 - col],
      ] as const)
        add('girder', cx, cx + col, cz, cz + col);
      // The core, and braces around it at every level.
      const ix = (s.x1 - s.x0) * 0.25;
      const iz = (s.z1 - s.z0) * 0.25;
      add('mass', s.x0 + ix, s.x1 - ix, s.z0 + iz, s.z1 - iz);
      // Braces are medium detail: drawn near, gone in the fog with the rest of the kit (D138).
      if (detail) {
        for (let y = Math.ceil(a / brace) * brace; y < b; y += brace) {
          const h = col * 0.8;
          add('truss', s.x0, s.x1, s.z0, s.z0 + col, y - h / 2, y + h / 2, 1);
          add('truss', s.x0, s.x1, s.z1 - col, s.z1, y - h / 2, y + h / 2, 1);
          add('truss', s.x0, s.x0 + col, s.z0, s.z1, y - h / 2, y + h / 2, 1);
          add('truss', s.x1 - col, s.x1, s.z0, s.z1, y - h / 2, y + h / 2, 1);
        }
      }
    } else {
      add('mass', s.x0, s.x1, s.z0, s.z1);
    }
  }

  // The crown: a cap, a mast and its beacon, in whichever cells they reach.
  const last = t.sections[t.sections.length - 1]!;
  const ti = tierIndex(t.top);
  const tint = TIERS[ti]!.tint.map((v) => v * (0.8 + 0.4 * t.shade));
  if (t.cap > 0) {
    const ix = (last.x1 - last.x0) * 0.08;
    const iz = (last.z1 - last.z0) * 0.08;
    const ya = Math.max(t.top, y0);
    const yb = Math.min(t.top + t.cap, y1);
    if (yb > ya) {
      const cx0 = Math.max(last.x0 + ix, x0);
      const cx1 = Math.min(last.x1 - ix, x1);
      const cz0 = Math.max(last.z0 + iz, z0);
      const cz1 = Math.min(last.z1 - iz, z1);
      if (cx1 > cx0 && cz1 > cz0) {
        const p = prim('cap', 0, (cx0 + cx1) / 2, (ya + yb) / 2, (cz0 + cz1) / 2, cx1 - cx0, yb - ya, cz1 - cz0);
        p.shade = t.shade;
        p.tint = tint;
        out.push(p);
      }
    }
  }
  if (t.mast > 0) {
    const mx = (last.x0 + last.x1) / 2;
    const mz = (last.z0 + last.z1) / 2;
    if (mx >= x0 && mx < x1 && mz >= z0 && mz < z1) {
      const base = t.top + t.cap;
      const ya = Math.max(base, y0);
      const yb = Math.min(base + t.mast, y1);
      const w = Math.max(2, Math.min(8, (last.x1 - last.x0) * 0.05));
      if (yb > ya) {
        const p = prim('girder', 0, mx, (ya + yb) / 2, mz, w, yb - ya, w);
        p.shade = t.shade;
        p.tint = tint;
        out.push(p);
      }
      // An aircraft beacon at the tip.
      const tip = base + t.mast;
      if (tip >= y0 && tip < y1) {
        const b = prim('neon', 0, mx, tip + 2, mz, w * 1.6, 4, w * 1.6);
        b.collide = false;
        const hex = CITY_LIGHTS[t.top > 1800 ? 0 : 4]!;
        const k = c.beacon;
        b.tint = [((hex >> 16) & 255) / 255 * k, ((hex >> 8) & 255) / 255 * k, (hex & 255) / 255 * k];
        out.push(b);
      }
    }
  }
}

/** A place on a street's wall, or across a street between two walls, at one height. */
interface Spot {
  axis: 'x' | 'z';
  street: Street;
  along: number;
  y: number;
  /** The wall's face (cross coordinate) and the outward normal (into the street) of the chosen side. */
  face: number;
  normal: 1 | -1;
  /** For `across`: the face on the far side and the distance between the faces. */
  far: number;
  span: number;
  box(kind: Prim['kind'], tier: Tier, length: number, thick: number, width: number): Prim;
  onWall(kind: Prim['kind'], tier: Tier, width: number, height: number, depth: number, out: number): Prim;
  tube(diameter: number, length: number): Prim;
  pipe(diameter: number, dir: 'along' | 'up', length: number): Prim;
  billboard(width: number, height: number, style?: number): Prim;
  blade(width: number, height: number, out: number): Prim;
}

class Spots {
  constructor(
    private readonly plan: CityPlan,
    private readonly streets: Array<{ street: Street; axis: 'x' | 'z' }>,
    private readonly x0: number,
    private readonly x1: number,
    private readonly y0: number,
    private readonly y1: number,
    private readonly z0: number,
    private readonly z1: number,
  ) {}

  /** The wall face (cross coordinate) of the tower on one side of a street at (along, y), if any. */
  private faceAt(axis: 'x' | 'z', s: Street, along: number, y: number, side: 1 | -1): number | null {
    const probe = s.center + side * (s.width / 2 + 0.5);
    const hit = axis === 'x' ? this.plan.sectionAt(probe, y, along) : this.plan.sectionAt(along, y, probe);
    if (!hit) return null;
    const sec = hit.section;
    if (axis === 'x') return side > 0 ? sec.x0 : sec.x1;
    return side > 0 ? sec.z0 : sec.z1;
  }

  private pick(r: CellRng): { axis: 'x' | 'z'; street: Street; along: number; y: number } {
    const { street, axis } = this.streets[Math.floor(r.next() * this.streets.length)]!;
    const along = axis === 'x' ? this.z0 + r.next() * (this.z1 - this.z0) : this.x0 + r.next() * (this.x1 - this.x0);
    const y = this.y0 + r.next() * (this.y1 - this.y0);
    return { axis, street, along, y };
  }

  /** A point in a street's canyon (anywhere across it), for things that run along the street. */
  along(r: CellRng): { axis: 'x' | 'z'; cross: number; along: number; y: number } | null {
    const s = this.pick(r);
    const cross = s.street.center + (r.next() - 0.5) * (s.street.width - 12);
    return { axis: s.axis, cross, along: s.along, y: s.y };
  }

  wall(r: CellRng): Spot | null {
    const s = this.pick(r);
    const side: 1 | -1 = r.chance(0.5) ? 1 : -1;
    const face = this.faceAt(s.axis, s.street, s.along, s.y, side);
    if (face === null) return null;
    return this.spot(s.axis, s.street, s.along, s.y, face, side === 1 ? -1 : 1, face, 0);
  }

  across(r: CellRng): Spot | null {
    const s = this.pick(r);
    const a = this.faceAt(s.axis, s.street, s.along, s.y, -1);
    const b = this.faceAt(s.axis, s.street, s.along, s.y, 1);
    if (a === null || b === null) return null;
    return this.spot(s.axis, s.street, s.along, s.y, a, 1, b, b - a);
  }

  private spot(axis: 'x' | 'z', street: Street, along: number, y: number, face: number, normal: 1 | -1, far: number, span: number): Spot {
    /** A prim at (cross, y, along) in street coordinates; `crossSize` and `alongSize` are its extents. */
    const at = (kind: Prim['kind'], tier: Tier, cross: number, crossSize: number, height: number, alongSize: number): Prim =>
      axis === 'x' ? prim(kind, tier, cross, y, along, crossSize, height, alongSize) : prim(kind, tier, along, y, cross, alongSize, height, crossSize);
    return {
      axis,
      street,
      along,
      y,
      face,
      normal,
      far,
      span,
      box: (kind, tier, length, thick, width) => at(kind, tier, (face + far) / 2, length, thick, width),
      onWall: (kind, tier, width, height, depth, out) => at(kind, tier, face + normal * out, depth, height, width),
      tube: (diameter, length) => {
        const p = at('tank', 1, (face + far) / 2, 0, 0, 0);
        p.sx = diameter;
        p.sy = length;
        p.axis = axis === 'x' ? 0 : 2;
        return p;
      },
      pipe: (diameter, dir, length) => {
        const p = at('tank', 1, face + normal * (diameter / 2 + 0.4), 0, 0, 0);
        p.sx = diameter;
        p.sy = dir === 'up' ? Math.min(length, 120) : length;
        p.axis = dir === 'up' ? 1 : axis === 'x' ? 2 : 0;
        return p;
      },
      billboard: (width, height, style = 1) => {
        const p = at('sign', style === 1 ? 1 : 2, face + normal * 0.6, 0.3, height, width);
        // The plane faces into the street.
        p.yaw = axis === 'x' ? (normal > 0 ? Math.PI / 2 : -Math.PI / 2) : normal > 0 ? 0 : Math.PI;
        p.sx = width;
        p.sz = 0.3;
        p.win = style;
        p.collide = false;
        return p;
      },
      blade: (width, height, out) => {
        const p = at('sign', 2, face + normal * (out + width / 2), width, height, 0.3);
        // Perpendicular to the wall, facing along the street.
        p.yaw = axis === 'x' ? 0 : Math.PI / 2;
        p.sx = width;
        p.sz = 0.3;
        p.win = 0;
        p.collide = false;
        return p;
      },
    };
  }
}

