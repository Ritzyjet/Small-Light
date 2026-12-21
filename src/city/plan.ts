import { CellRng, hash4 } from '../world/superstructure/cellGen';
import { hashString } from '../core/rng';
import { tuning } from '../tuning';

/**
 * Lantern City's plan (T2, trials doc, The city): the street grid, its blocks and their towers. It comes
 * from `tuning.trials.city.planSeed` alone, never from `?seed=` (D129), so ring IDs and positions, which
 * live in the streets, hold for every seed; the seed changes only the dressing.
 *
 * Streets are vertical canyons between blocks: some run along z (at a constant x), some along x. An
 * avenue runs north-south through x = 0, and the Spindle stands on the block just east of it at z = 0.
 * Every tower runs down into the fog below the Deep and is never cut off by a floor.
 */

export type TowerStyle = 'slab' | 'stepped' | 'spire' | 'cylinder' | 'lattice';
const STYLES: TowerStyle[] = ['slab', 'stepped', 'spire', 'cylinder', 'lattice'];

/** A street: a canyon centered on `center` (its x for a north-south street, its z for an east-west one). */
export interface Street {
  center: number;
  width: number;
  kind: 'avenue' | 'street' | 'narrow';
  /** Stable index along its axis: 0 at the middle, negative west or north. */
  index: number;
}

/** One vertical span of a tower with its footprint (absolute meters). */
export interface Section {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface Tower {
  id: number;
  /** Base footprint. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  style: TowerStyle;
  /** Bottom to top; the first starts at the plan's bottom. */
  sections: Section[];
  /** Crown pieces above the last section: cap height and mast height (0 for none). */
  cap: number;
  mast: number;
  /** 0..1 per tower, for shade and window variation. */
  shade: number;
  /** Window strength factor. */
  windows: number;
}

export interface Block {
  ix: number;
  iz: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  plaza: boolean;
  /** A landmark's id when the block is hand-built instead (no generated towers). */
  reserved: string | null;
  towers: Tower[];
}

interface Span {
  a: number;
  b: number;
  /** Stable index: 0 is the block at or just past the middle. */
  index: number;
}

export class CityPlan {
  /** Streets at constant x (running north-south) and at constant z (running east-west), sorted. */
  readonly xStreets: Street[] = [];
  readonly zStreets: Street[] = [];
  /** Block spans along x and z, sorted. */
  readonly xSpans: Span[] = [];
  readonly zSpans: Span[] = [];
  readonly blocks: Block[] = [];
  private readonly grid = new Map<string, Block>();
  readonly towers: Tower[] = [];
  /** Where towers start (below the deep draft, lost in fog). */
  readonly bottom: number;
  /** The Spindle's block and tower (the tallest spire, holding the Launch Ledge). */
  readonly spindle: Tower;

  constructor(readonly seed: string) {
    const c = tuning.trials.city;
    const base = hashString(`city:${seed}`);
    const extent = c.radius + c.fringe;
    this.bottom = -5200;

    // Streets and block spans along each axis, outward from the middle.
    const axis = (salt: number, middleAvenue: boolean, streets: Street[], spans: Span[]) => {
      const r = new CellRng(hash4(base, salt, 0, 0, 1));
      const streetAt = (n: number): { kind: Street['kind']; width: number } => {
        if (n % c.avenueEvery === 0) return { kind: 'avenue', width: r.range(c.avenue) };
        if (r.chance(c.narrowChance)) return { kind: 'narrow', width: r.range(c.narrow) };
        return { kind: 'street', width: r.range(c.street) };
      };
      let pos: number;
      let neg: number;
      if (middleAvenue) {
        const w = r.range(c.avenue);
        streets.push({ center: 0, width: w, kind: 'avenue', index: 0 });
        pos = w / 2;
        neg = -w / 2;
      } else {
        const b = r.range(c.block);
        spans.push({ a: -b / 2, b: b / 2, index: 0 });
        pos = b / 2;
        neg = -b / 2;
      }
      // Outward on each side: block, street, block... (or street first after a middle block).
      for (const sign of [1, -1]) {
        let edge = sign > 0 ? pos : neg;
        let blockNext = middleAvenue;
        for (let n = 1; Math.abs(edge) < extent; blockNext = !blockNext) {
          if (blockNext) {
            const b = r.range(c.block);
            spans.push(sign > 0 ? { a: edge, b: edge + b, index: 0 } : { a: edge - b, b: edge, index: 0 });
            edge += sign * b;
          } else {
            const st = streetAt(n++);
            streets.push({ center: edge + (sign * st.width) / 2, width: st.width, kind: st.kind, index: 0 });
            edge += sign * st.width;
          }
        }
      }
      streets.sort((p, q) => p.center - q.center);
      spans.sort((p, q) => p.a - q.a);
    };
    axis(1, true, this.xStreets, this.xSpans);
    axis(2, false, this.zStreets, this.zSpans);
    this.fixSpans();

    // Blocks and their towers.
    let id = 0;
    for (const sx of this.xSpans) {
      for (const sz of this.zSpans) {
        const cx = (sx.a + sx.b) / 2;
        const cz = (sz.a + sz.b) / 2;
        const dist = Math.hypot(cx, cz);
        if (dist > extent) continue;
        const r = new CellRng(hash4(base, sx.index, 7, sz.index, 2));
        const block: Block = { ix: sx.index, iz: sz.index, x0: sx.a, x1: sx.b, z0: sz.a, z1: sz.b, plaza: false, reserved: null, towers: [] };
        this.blocks.push(block);
        this.grid.set(`${sx.index},${sz.index}`, block);
        // Beyond the core the city thins into fog.
        const fringe = Math.max(0, Math.min(1, (dist - c.radius) / c.fringe));
        if (r.chance(fringe * 0.85)) continue;
        if (r.chance(c.plazaChance) && dist > 400) {
          block.plaza = true;
          continue;
        }
        const n = r.int(c.towers);
        const alongX = sx.b - sx.a >= sz.b - sz.a;
        const len = alongX ? sx.b - sx.a : sz.b - sz.a;
        const alleys: number[] = [];
        for (let q = 0; q < n - 1; q++) alleys.push(r.range(c.alley));
        const free = len - alleys.reduce((s, v) => s + v, 0);
        if (free < n * 40) continue;
        // Tower lengths: random shares of the free length.
        const shares = Array.from({ length: n }, () => 0.6 + r.next());
        const total = shares.reduce((s, v) => s + v, 0);
        let at = alongX ? sx.a : sz.a;
        for (let q = 0; q < n; q++) {
          const l = (free * shares[q]!) / total;
          const fx0 = alongX ? at : sx.a;
          const fx1 = alongX ? at + l : sx.b;
          const fz0 = alongX ? sz.a : at;
          const fz1 = alongX ? sz.b : at + l;
          at += l + (alleys[q] ?? 0);
          const tower = this.makeTower(id++, r, fx0, fx1, fz0, fz1, dist, fringe);
          block.towers.push(tower);
          this.towers.push(tower);
        }
      }
    }

    // The Spindle: the block east of the middle avenue at z = 0, one tall spire.
    const sb = this.blockAt(this.xSpans.find((s) => s.a > 0)!.index, 0)!;
    for (const t of sb.towers) this.towers.splice(this.towers.indexOf(t), 1);
    sb.plaza = false;
    sb.reserved = 'spindle';
    const sp = SPINDLE;
    const w = sb.x1 - sb.x0;
    const d = sb.z1 - sb.z0;
    const inset = (f: number): Omit<Section, 'y0' | 'y1'> => ({ x0: sb.x0 + (w * (1 - f)) / 2, x1: sb.x1 - (w * (1 - f)) / 2, z0: sb.z0 + (d * (1 - f)) / 2, z1: sb.z1 - (d * (1 - f)) / 2 });
    const sections: Section[] = [];
    let y = this.bottom;
    for (const [f, top] of sp.sections) {
      sections.push({ y0: y, y1: top, ...inset(f) });
      y = top;
    }
    this.spindle = { id: id++, x0: sb.x0, x1: sb.x1, z0: sb.z0, z1: sb.z1, top: y, style: 'spire', sections, cap: 0, mast: sp.mast, shade: 0.8, windows: 1 };
    sb.towers = [this.spindle];
    this.towers.push(this.spindle);
  }

  /** Gives each span its index outward from the middle (the east side's first is 0 in x, the middle one in z). */
  private fixSpans(): void {
    const reindex = (spans: Span[], streets: Street[]) => {
      const first = spans.findIndex((s) => s.a >= -1e-6 || (s.a < 0 && s.b > 0));
      spans.forEach((s, q) => (s.index = q - first));
      const mid = streets.findIndex((s) => s.center >= 0);
      streets.forEach((s, q) => (s.index = q - mid));
    };
    reindex(this.xSpans, this.xStreets);
    reindex(this.zSpans, this.zStreets);
  }

  private makeTower(id: number, r: CellRng, x0: number, x1: number, z0: number, z1: number, dist: number, fringe: number): Tower {
    const c = tuning.trials.city;
    const t = c.top;
    const crown = t.crownChance * (1 + 1.5 * Math.max(0, 1 - dist / t.centerBoost));
    const roll = r.next();
    let top = roll < crown ? r.range(t.crown) : roll < crown + t.lowChance ? r.range(t.low) : r.range(t.skyline);
    top *= 1 - 0.6 * fringe;
    // Style: the Crown's towers are mostly pale spires.
    let style: TowerStyle;
    if (top > TIER_CROWN && r.chance(0.55)) style = 'spire';
    else {
      let pick = r.next() * c.style.reduce((s, v) => s + v, 0);
      let q = 0;
      while (q < c.style.length - 1 && pick > c.style[q]!) pick -= c.style[q++]!;
      style = STYLES[q]!;
    }
    const w = x1 - x0;
    const d = z1 - z0;
    if (style === 'cylinder' && Math.max(w, d) / Math.min(w, d) > 1.6) style = 'slab';
    const setbacks = style === 'slab' ? 1 : style === 'cylinder' ? r.int([1, 2]) : style === 'lattice' ? 1 : style === 'spire' ? 3 : r.int([3, c.setbacks[1]]);
    const from = top > 600 ? Math.max(0, top * c.setbackFrom) : -900;
    const sections: Section[] = [];
    let fx0 = x0;
    let fx1 = x1;
    let fz0 = z0;
    let fz1 = z1;
    let y = this.bottom;
    for (let q = 1; q <= setbacks; q++) {
      const at = from + ((top - from) * (q + r.range([-0.25, 0.25]))) / (setbacks + 1);
      if (at <= y + 40 || at >= top - 30) continue;
      sections.push({ y0: y, y1: at, x0: fx0, x1: fx1, z0: fz0, z1: fz1 });
      y = at;
      const step = r.range(c.inset) * (style === 'spire' ? 1.7 : 1);
      const ix = Math.min(step * w, (fx1 - fx0 - 24) / 2);
      const iz = Math.min(step * d, (fz1 - fz0 - 24) / 2);
      if (ix > 0) {
        fx0 += ix;
        fx1 -= ix;
      }
      if (iz > 0) {
        fz0 += iz;
        fz1 -= iz;
      }
    }
    sections.push({ y0: y, y1: top, x0: fx0, x1: fx1, z0: fz0, z1: fz1 });
    const cap = style === 'lattice' || style === 'cylinder' ? 0 : r.range(c.cap) * Math.max(0, top);
    const mast = style === 'spire' || (top > TIER_CROWN && r.chance(0.5)) ? r.range(c.mast) : 0;
    return { id, x0, x1, z0, z1, top, style, sections, cap: Math.min(cap, 60), mast, shade: r.next(), windows: 0.7 + 0.6 * r.next() };
  }

  blockAt(ix: number, iz: number): Block | undefined {
    return this.grid.get(`${ix},${iz}`);
  }

  /** Spans overlapping [a, b] (binary search). */
  private spansIn(spans: Span[], a: number, b: number): Span[] {
    let lo = 0;
    let hi = spans.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (spans[m]!.b < a) lo = m + 1;
      else hi = m;
    }
    const out: Span[] = [];
    for (let q = lo; q < spans.length && spans[q]!.a <= b; q++) out.push(spans[q]!);
    return out;
  }

  /** Blocks overlapping an absolute xz box. */
  blocksIn(x0: number, x1: number, z0: number, z1: number): Block[] {
    const out: Block[] = [];
    for (const sx of this.spansIn(this.xSpans, x0, x1))
      for (const sz of this.spansIn(this.zSpans, z0, z1)) {
        const b = this.blockAt(sx.index, sz.index);
        if (b) out.push(b);
      }
    return out;
  }

  /** Towers whose base footprint overlaps an absolute xz box. */
  towersIn(x0: number, x1: number, z0: number, z1: number): Tower[] {
    const out: Tower[] = [];
    for (const b of this.blocksIn(x0, x1, z0, z1)) for (const t of b.towers) if (t.x1 > x0 && t.x0 < x1 && t.z1 > z0 && t.z0 < z1) out.push(t);
    return out;
  }

  /** The tower section at an absolute point, if the point is inside one (crown pieces aside). */
  sectionAt(x: number, y: number, z: number): { tower: Tower; section: Section } | null {
    for (const t of this.towersIn(x, x, z, z)) {
      for (const s of t.sections) if (y >= s.y0 && y < s.y1 && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return { tower: t, section: s };
    }
    return null;
  }

  /** Streets (of either axis) whose canyons cross an absolute xz box. */
  streetsIn(x0: number, x1: number, z0: number, z1: number): Array<{ street: Street; axis: 'x' | 'z' }> {
    const out: Array<{ street: Street; axis: 'x' | 'z' }> = [];
    for (const s of this.xStreets) if (s.center + s.width / 2 > x0 && s.center - s.width / 2 < x1) out.push({ street: s, axis: 'x' });
    for (const s of this.zStreets) if (s.center + s.width / 2 > z0 && s.center - s.width / 2 < z1) out.push({ street: s, axis: 'z' });
    return out;
  }

  /** The street at an index along an axis ('x': a north-south street at constant x). */
  street(axis: 'x' | 'z', index: number): Street {
    const list = axis === 'x' ? this.xStreets : this.zStreets;
    return list.find((s) => s.index === index)!;
  }

  /** Every tower's highest point (its top, cap and mast). */
  static peak(t: Tower): number {
    return t.top + t.cap + t.mast;
  }
}

/** The Crown's bottom (m): towers above it are mostly spires. */
const TIER_CROWN = 1800;

/**
 * The Spindle (trials doc, Landmarks): sections as (share of the block's width, top), then the mast.
 * Its last section's roof is the Launch Ledge's height.
 */
export const SPINDLE = {
  sections: [
    [1, 1800],
    [0.78, 2500],
    [0.6, 3000],
    [0.44, 3320],
  ] as Array<[number, number]>,
  mast: 160,
};

let cached: CityPlan | null = null;

/** The one city plan (planSeed from tuning), built once. */
export function cityPlan(): CityPlan {
  const seed = tuning.trials.city.planSeed;
  if (!cached || cached.seed !== seed) cached = new CityPlan(seed);
  return cached;
}
