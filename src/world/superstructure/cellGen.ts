import { hashString } from '../../core/rng';
import { tuning } from '../../tuning';
import { generateCityCell } from '../../city/cityGen';

/**
 * The superstructure's cells (M1.5, D94): 400 m cubes, each generated from its integer coordinates
 * and the seed alone, so any cell can be made in any order and is always the same. Pure data: no
 * scene, no collision. Three scales (D95):
 *
 * - tier 0, huge forms (hundreds of meters): spars running up and down through many cells, girders
 *   running across them, masses, rings;
 * - tier 1, medium (20-60 m): rib collars every 30-60 m along every spar and girder (the rhythm),
 *   accreted clusters with lit windows, trusses, tanks;
 * - tier 2, small detail (3-10 m): cables, lights and wall panels.
 *
 * Spars and girders line up across cells: their positions come from their column or row, and only
 * whether a cell holds a piece comes from the cell, in runs of several cells.
 *
 * Hand-placed things (updrafts, rails, flight lines, nodes and their sightlines, district solids)
 * are keep-out capsules: generated things that would reach into one are left out (D96).
 */

export type PrimKind =
  | 'spar'
  | 'girder'
  | 'mass'
  | 'cap'
  | 'ring'
  | 'rib'
  | 'cluster'
  | 'truss'
  | 'tank'
  | 'cable'
  | 'light'
  | 'panel'
  // Lantern City (T2): emissive sign quads and neon strips (never colliding).
  | 'sign'
  | 'neon';

export type Tier = 0 | 1 | 2;

/** One generated thing. Boxes rotate only about y (`yaw`); rings and tanks lie along `axis`. */
export interface Prim {
  kind: PrimKind;
  tier: Tier;
  /** Absolute center. */
  x: number;
  y: number;
  z: number;
  /** Box size; ring: sx = radius, sy = tube; tank: sx = diameter, sy = length. */
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  /** 0 = x, 1 = y, 2 = z. */
  axis: 0 | 1 | 2;
  collide: boolean;
  /** 0..1, for color variation; lights: which of the light colors. */
  shade: number;
  /** Cluster parts: window strength (0 = none) and a per-part seed. */
  win: number;
  seed: number;
  /** Panels: the patch they belong to (LOD is chosen per patch) and whether they show at LOD 2. */
  patch: number;
  major: boolean;
  /** Lantern City: an RGB multiplier on the prim's color (tower tints, neon and sign colors), or null. */
  tint: number[] | null;
}

/** A capsule generated things keep out of (absolute). */
export interface KeepOut {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  r: number;
}

export interface CellContent {
  i: number;
  j: number;
  k: number;
  /** Highest tier generated. */
  tier: Tier;
  prims: Prim[];
  /** Panel patches: absolute bounds center and radius, for per-patch LOD. */
  patches: Array<{ x: number; y: number; z: number; r: number }>;
}

export interface GenContext {
  seed: number;
  /** tuning.superstructure.density, read when the context is made. */
  density: number;
  keepOuts: KeepOut[];
  /** Which generator fills the cells: the M1.5 superstructure (default) or Lantern City (T2, D129). */
  kind?: 'superstructure' | 'city';
}

export function makeGenContext(seed: string, keepOuts: KeepOut[], density = tuning.superstructure.density, kind: GenContext['kind'] = 'superstructure'): GenContext {
  return { seed: hashString(`${kind === 'city' ? 'city' : 'superstructure'}:${seed}`), density, keepOuts, kind };
}

export function cellKey(i: number, j: number, k: number): string {
  return `${i},${j},${k}`;
}

/** Integer hash of a seed, three coordinates and a salt (murmur-style mixing). */
export function hash4(seed: number, a: number, b: number, c: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ Math.imul(a | 0, 0xcc9e2d51), 0x1b873593);
  h ^= h >>> 15;
  h = Math.imul(h ^ Math.imul(b | 0, 0x27d4eb2d), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ Math.imul(c | 0, 0x165667b1), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A tiny mulberry32 stream (allocation-light; same algorithm as core/rng). */
export class CellRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(r: readonly [number, number]): number {
    return r[0] + (r[1] - r[0]) * this.next();
  }
  int(r: readonly [number, number]): number {
    return r[0] + Math.floor(this.next() * (r[1] - r[0] + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  /** A count from a mean scaled by density: the mean times 0.5-1.5, rounded. */
  count(mean: number, density: number): number {
    return Math.round(mean * density * (0.5 + this.next()));
  }
}

const SALT = {
  column: 1,
  run: 2,
  rowX: 3,
  rowZ: 4,
  runX: 5,
  runZ: 6,
  cell: 7,
  medium: 8,
  small: 9,
};

export function prim(kind: PrimKind, tier: Tier, x: number, y: number, z: number, sx: number, sy: number, sz: number): Prim {
  return { kind, tier, x, y, z, sx, sy, sz, yaw: 0, axis: 1, collide: true, shade: 0.5, win: 0, seed: 0, patch: -1, major: false, tint: null };
}

// ───────────────────────── Spars and girders (shared by neighbours) ─────────────────────────

interface Spar {
  /** Index within its column. */
  n: number;
  x: number;
  z: number;
  w: number;
  d: number;
  runLen: number;
  runOffset: number;
  ribSpacing: number;
  ribPhase: number;
  ribThickness: number;
  ribOut: number;
}

function columnSpars(ctx: GenContext, i: number, k: number): Spar[] {
  const t = tuning.superstructure;
  const C = t.cellSize;
  const r = new CellRng(hash4(ctx.seed, i, 0, k, SALT.column));
  const n = r.int(t.spar.perColumn);
  const out: Spar[] = [];
  for (let s = 0; s < n; s++) {
    const runLen = r.int(t.spar.run);
    out.push({
      n: s,
      x: (i + r.range([0.12, 0.88])) * C,
      z: (k + r.range([0.12, 0.88])) * C,
      w: r.range(t.spar.width),
      d: r.range(t.spar.width),
      runLen,
      runOffset: r.int([0, runLen - 1]),
      ribSpacing: r.range(t.rib.spacing),
      ribPhase: r.next(),
      ribThickness: r.range(t.rib.thickness),
      ribOut: r.range(t.rib.out),
    });
  }
  return out;
}

function sparPresent(ctx: GenContext, i: number, k: number, s: Spar, j: number): boolean {
  const run = Math.floor((j + s.runOffset) / s.runLen);
  return new CellRng(hash4(ctx.seed, i, run, k, SALT.run + 16 * s.n)).chance(tuning.superstructure.spar.runChance);
}

interface Girder {
  /** 0 = along x, 2 = along z. */
  axis: 0 | 2;
  y: number;
  /** The coordinate across the run (z for an x girder, x for a z girder). */
  across: number;
  h: number;
  w: number;
  runLen: number;
  runOffset: number;
  ribSpacing: number;
  ribPhase: number;
  ribThickness: number;
  ribOut: number;
}

function rowGirder(ctx: GenContext, axis: 0 | 2, j: number, other: number): Girder | null {
  const t = tuning.superstructure;
  const C = t.cellSize;
  const r = new CellRng(hash4(ctx.seed, axis, j, other, axis === 0 ? SALT.rowX : SALT.rowZ));
  if (!r.chance(t.girder.chance)) return null;
  const runLen = r.int(t.girder.run);
  return {
    axis,
    y: (j + r.range([0.1, 0.9])) * C,
    across: (other + r.range([0.1, 0.9])) * C,
    h: r.range(t.girder.size),
    w: r.range(t.girder.size),
    runLen,
    runOffset: r.int([0, runLen - 1]),
    ribSpacing: r.range(t.rib.spacing),
    ribPhase: r.next(),
    ribThickness: r.range(t.rib.thickness),
    ribOut: r.range(t.rib.out),
  };
}

function girderPresent(ctx: GenContext, g: Girder, j: number, other: number, along: number): boolean {
  const run = Math.floor((along + g.runOffset) / g.runLen);
  const salt = g.axis === 0 ? SALT.runX : SALT.runZ;
  return new CellRng(hash4(ctx.seed, run, j, other, salt)).chance(tuning.superstructure.girder.runChance);
}

// ───────────────────────── Keep-outs ─────────────────────────

/** Squared distance between segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection 5.1.9). */
export function segmentDistanceSq(
  p1x: number,
  p1y: number,
  p1z: number,
  q1x: number,
  q1y: number,
  q1z: number,
  p2x: number,
  p2y: number,
  p2z: number,
  q2x: number,
  q2y: number,
  q2z: number,
): number {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s: number;
  let t: number;
  if (a <= 1e-9 && e <= 1e-9) {
    s = t = 0;
  } else if (a <= 1e-9) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const dx = p1x + d1x * s - (p2x + d2x * t);
  const dy = p1y + d1y * s - (p2y + d2y * t);
  const dz = p1z + d1z * s - (p2z + d2z * t);
  return dx * dx + dy * dy + dz * dz;
}

/** A prim as a capsule (axis segment and radius) that contains it. */
function primCapsule(p: Prim, out: KeepOut): KeepOut {
  if (p.kind === 'ring') {
    out.ax = out.bx = p.x;
    out.ay = out.by = p.y;
    out.az = out.bz = p.z;
    out.r = p.sx + p.sy;
    return out;
  }
  let hx = p.sx / 2;
  let hy = p.sy / 2;
  let hz = p.sz / 2;
  if (p.kind === 'tank') {
    const rad = p.sx / 2;
    const half = p.sy / 2;
    hx = hy = hz = rad;
    if (p.axis === 0) hx = half;
    else if (p.axis === 1) hy = half;
    else hz = half;
  }
  // Longest axis is the segment; the other two make the radius.
  let ax = 0;
  let ay = 0;
  let az = 0;
  let r: number;
  if (hx >= hy && hx >= hz) {
    ax = hx;
    r = Math.hypot(hy, hz);
  } else if (hy >= hz) {
    ay = hy;
    r = Math.hypot(hx, hz);
  } else {
    az = hz;
    r = Math.hypot(hx, hy);
  }
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  // Rotate the local axis vector about y.
  const wx = ax * c + az * s;
  const wz = -ax * s + az * c;
  out.ax = p.x - wx;
  out.ay = p.y - ay;
  out.az = p.z - wz;
  out.bx = p.x + wx;
  out.by = p.y + ay;
  out.bz = p.z + wz;
  out.r = r;
  return out;
}

const CAPSULE: KeepOut = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, r: 0 };

/** Whether a prim reaches into any of the keep-outs. */
export function blocked(p: Prim, keepOuts: readonly KeepOut[]): boolean {
  if (keepOuts.length === 0) return false;
  const c = primCapsule(p, CAPSULE);
  for (const k of keepOuts) {
    const reach = c.r + k.r;
    const d2 = segmentDistanceSq(c.ax, c.ay, c.az, c.bx, c.by, c.bz, k.ax, k.ay, k.az, k.bx, k.by, k.bz);
    if (d2 < reach * reach) return true;
  }
  return false;
}

/** The keep-outs that could touch cell (i, j, k) with its overhang. */
export function keepOutsNear(ctx: GenContext, i: number, j: number, k: number): KeepOut[] {
  const t = tuning.superstructure;
  const C = t.cellSize;
  // Huge forms can be as big as a cell plus its overhang.
  const pad = t.overhang + C;
  const minX = i * C - pad, maxX = (i + 1) * C + pad;
  const minY = j * C - pad, maxY = (j + 1) * C + pad;
  const minZ = k * C - pad, maxZ = (k + 1) * C + pad;
  return ctx.keepOuts.filter(
    (o) =>
      Math.max(o.ax, o.bx) + o.r >= minX &&
      Math.min(o.ax, o.bx) - o.r <= maxX &&
      Math.max(o.ay, o.by) + o.r >= minY &&
      Math.min(o.ay, o.by) - o.r <= maxY &&
      Math.max(o.az, o.bz) + o.r >= minZ &&
      Math.min(o.az, o.bz) - o.r <= maxZ,
  );
}

// ───────────────────────── The cell ─────────────────────────

/** A host surface things attach to: an axis-aligned box face. */
interface Face {
  host: Prim;
  /** Outward axis (0, 1, 2) and sign. */
  axis: 0 | 1 | 2;
  sign: 1 | -1;
}

const FACES: Array<[0 | 1 | 2, 1 | -1]> = [
  [0, 1],
  [0, -1],
  [2, 1],
  [2, -1],
  [1, 1],
  [1, -1],
];

function half(p: Prim, axis: 0 | 1 | 2): number {
  return (axis === 0 ? p.sx : axis === 1 ? p.sy : p.sz) / 2;
}
function center(p: Prim, axis: 0 | 1 | 2): number {
  return axis === 0 ? p.x : axis === 1 ? p.y : p.z;
}

/**
 * Generates cell (i, j, k) up to `tier`. The same arguments always give the same prims in the same
 * order, and a lower tier's prims are always a prefix of a higher tier's.
 */
export function generateCell(ctx: GenContext, i: number, j: number, k: number, tier: Tier): CellContent {
  if (ctx.kind === 'city') return generateCityCell(ctx, i, j, k, tier);
  const t = tuning.superstructure;
  const C = t.cellSize;
  const x0 = i * C;
  const y0 = j * C;
  const z0 = k * C;
  const keep = keepOutsNear(ctx, i, j, k);
  const prims: Prim[] = [];
  const patches: CellContent['patches'] = [];
  const lo = [x0 - t.overhang, y0 - t.overhang, z0 - t.overhang];
  const hi = [x0 + C + t.overhang, y0 + C + t.overhang, z0 + C + t.overhang];
  /** Adds a prim if it stays inside the cell's overhang and out of the keep-outs. */
  const add = (p: Prim): boolean => {
    const r = p.kind === 'ring' ? p.sx + p.sy : 0;
    const ex = r || (p.kind === 'tank' ? Math.max(p.sx, p.sy) : Math.hypot(p.sx, p.sz)) / 2;
    const ey = r || (p.kind === 'tank' ? Math.max(p.sx, p.sy) / 2 : p.sy / 2);
    if (p.x - ex < lo[0]! || p.x + ex > hi[0]! || p.y - ey < lo[1]! || p.y + ey > hi[1]! || p.z - ex < lo[2]! || p.z + ex > hi[2]!) return false;
    if (blocked(p, keep)) return false;
    prims.push(p);
    return true;
  };
  const cell = new CellRng(hash4(ctx.seed, i, j, k, SALT.cell));

  // ── Tier 0: huge forms ──
  const spars: Array<{ spar: Spar; prim: Prim }> = [];
  for (const s of columnSpars(ctx, i, k)) {
    if (!sparPresent(ctx, i, k, s, j)) continue;
    const p = prim('spar', 0, s.x, y0 + C / 2, s.z, s.w, C, s.d);
    p.shade = new CellRng(hash4(ctx.seed, i, s.n, k, 11)).next();
    if (!add(p)) continue;
    spars.push({ spar: s, prim: p });
    // A run's end gets a cap.
    const capH = cell.range(t.cap.height);
    for (const [dj, y] of [
      [1, y0 + C - capH / 2],
      [-1, y0 + capH / 2],
    ] as const) {
      if (sparPresent(ctx, i, k, s, j + dj)) continue;
      const cap = prim('cap', 0, s.x, y, s.z, s.w + t.cap.out * 2, capH, s.d + t.cap.out * 2);
      cap.shade = p.shade;
      add(cap);
    }
  }
  const girders: Array<{ girder: Girder; prim: Prim }> = [];
  for (const axis of [0, 2] as const) {
    const other = axis === 0 ? k : i;
    const along = axis === 0 ? i : k;
    const g = rowGirder(ctx, axis, j, other);
    if (!g || !girderPresent(ctx, g, j, other, along)) continue;
    const p =
      axis === 0
        ? prim('girder', 0, x0 + C / 2, g.y, g.across, C, g.h, g.w)
        : prim('girder', 0, g.across, g.y, z0 + C / 2, g.w, g.h, C);
    p.shade = cell.next();
    if (add(p)) girders.push({ girder: g, prim: p });
  }
  if (cell.chance(t.mass.chance)) {
    const p = prim(
      'mass',
      0,
      x0 + cell.range([0.15, 0.85]) * C,
      y0 + cell.range([0.15, 0.85]) * C,
      z0 + cell.range([0.15, 0.85]) * C,
      cell.range(t.mass.size),
      cell.range(t.mass.size),
      cell.range(t.mass.size),
    );
    p.shade = cell.next();
    add(p);
  }
  if (cell.chance(t.ring.chance)) {
    const host = spars.length ? spars[Math.floor(cell.next() * spars.length)]! : null;
    const radius = cell.range(t.ring.radius);
    const p = host
      ? prim('ring', 0, host.prim.x, y0 + cell.range([0.2, 0.8]) * C, host.prim.z, Math.max(radius, Math.hypot(host.spar.w, host.spar.d) / 2 + 20), 0, 0)
      : prim('ring', 0, x0 + cell.range([0.3, 0.7]) * C, y0 + cell.range([0.3, 0.7]) * C, z0 + cell.range([0.3, 0.7]) * C, radius, 0, 0);
    p.sy = p.sx * t.ring.tube;
    p.axis = host ? 1 : cell.chance(0.5) ? 0 : 2;
    p.shade = cell.next();
    add(p);
  }
  const hugeEnd = prims.length;
  if (tier === 0) return { i, j, k, tier, prims, patches };

  // ── Tier 1: ribs, clusters, trusses, tanks ──
  const med = new CellRng(hash4(ctx.seed, i, j, k, SALT.medium));
  for (const { spar: s, prim: host } of spars) {
    const first = Math.ceil((y0 - s.ribPhase * s.ribSpacing) / s.ribSpacing);
    for (let n = first; ; n++) {
      const y = n * s.ribSpacing + s.ribPhase * s.ribSpacing;
      if (y >= y0 + C) break;
      if (y < y0) continue;
      const rib = prim('rib', 1, host.x, y, host.z, s.w + s.ribOut * 2, s.ribThickness, s.d + s.ribOut * 2);
      rib.shade = host.shade;
      add(rib);
    }
  }
  for (const { girder: g, prim: host } of girders) {
    const start = g.axis === 0 ? x0 : z0;
    const first = Math.ceil((start - g.ribPhase * g.ribSpacing) / g.ribSpacing);
    for (let n = first; ; n++) {
      const a = n * g.ribSpacing + g.ribPhase * g.ribSpacing;
      if (a >= start + C) break;
      if (a < start) continue;
      const rib =
        g.axis === 0
          ? prim('rib', 1, a, host.y, host.z, g.ribThickness, g.h + g.ribOut * 2, g.w + g.ribOut * 2)
          : prim('rib', 1, host.x, host.y, a, g.w + g.ribOut * 2, g.h + g.ribOut * 2, g.ribThickness);
      rib.shade = host.shade;
      add(rib);
    }
  }

  const hosts = prims.slice(0, hugeEnd).filter((p) => p.kind === 'spar' || p.kind === 'girder' || p.kind === 'mass');
  /** A random point on a random face of a random host, inside this cell. */
  const pickFace = (r: CellRng): { face: Face; u: number; v: number; at: [number, number, number] } | null => {
    if (!hosts.length) return null;
    const host = hosts[Math.floor(r.next() * hosts.length)]!;
    const [axis, sign] = FACES[Math.floor(r.next() * FACES.length)]!;
    const at: [number, number, number] = [0, 0, 0];
    for (const a of [0, 1, 2] as const) {
      if (a === axis) {
        at[a] = center(host, a) + sign * half(host, a);
      } else {
        const cellLo = a === 0 ? x0 : a === 1 ? y0 : z0;
        const min = Math.max(center(host, a) - half(host, a), cellLo);
        const max = Math.min(center(host, a) + half(host, a), cellLo + C);
        if (max <= min) return null;
        at[a] = min + (max - min) * r.next();
      }
    }
    return { face: { host, axis, sign }, u: 0, v: 0, at };
  };

  // Clusters: parts accreted outward from a host face, mismatched sizes, some skewed, lit windows.
  const clusters = med.count(t.cluster.perCell, ctx.density);
  for (let c = 0; c < clusters; c++) {
    const spot = pickFace(med);
    const parts: Prim[] = [];
    let base: [number, number, number];
    let out: 0 | 1 | 2;
    let sign: 1 | -1;
    if (spot) {
      base = spot.at;
      out = spot.face.axis;
      sign = spot.face.sign;
    } else {
      // Nothing to cling to: a cluster hanging in the open, on a long cable (tier 2 adds it).
      base = [x0 + med.range([0.2, 0.8]) * C, y0 + med.range([0.2, 0.8]) * C, z0 + med.range([0.2, 0.8]) * C];
      out = 1;
      sign = -1;
    }
    const n = med.int(t.cluster.parts);
    const windows = med.chance(t.cluster.windowChance);
    for (let q = 0; q < n; q++) {
      const size: [number, number, number] = [med.range(t.cluster.size), med.range(t.cluster.size), med.range(t.cluster.size)];
      let c0: [number, number, number];
      if (q === 0) {
        c0 = [base[0], base[1], base[2]];
        c0[out] += sign * size[out] / 2;
      } else {
        // Stick to a random earlier part: outward, or to one side.
        const prev = parts[Math.floor(med.next() * parts.length)]!;
        const side = med.chance(0.5) ? out : med.chance(0.5) ? ((out + 1) % 3 as 0 | 1 | 2) : ((out + 2) % 3 as 0 | 1 | 2);
        const sgn = side === out ? sign : med.chance(0.5) ? 1 : -1;
        c0 = [prev.x, prev.y, prev.z];
        c0[side] += sgn * (half(prev, side) + size[side] / 2);
        for (const a of [0, 1, 2] as const) if (a !== side) c0[a] += (med.next() - 0.5) * (a === 0 ? prev.sx : a === 1 ? prev.sy : prev.sz) * 0.8;
      }
      const p = prim('cluster', 1, c0[0], c0[1], c0[2], size[0], size[1], size[2]);
      if (med.chance(0.3)) p.yaw = ((med.next() - 0.5) * 2 * t.cluster.skewDeg * Math.PI) / 180;
      p.shade = med.next();
      p.win = windows ? 0.5 + med.next() * 0.5 : 0;
      p.seed = med.next();
      if (add(p)) parts.push(p);
      else if (!parts.length) break;
    }
  }

  // Trusses: beams between two spars, or cantilevers out from a host ending in a block.
  const trusses = med.count(t.truss.perCell, ctx.density);
  for (let q = 0; q < trusses; q++) {
    const th = med.range(t.truss.thickness);
    if (spars.length >= 2 && med.chance(0.5)) {
      const a = spars[Math.floor(med.next() * spars.length)]!.prim;
      const b = spars[Math.floor(med.next() * spars.length)]!.prim;
      if (a === b) continue;
      const y = y0 + med.next() * C;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const p = prim('truss', 1, (a.x + b.x) / 2, y, (a.z + b.z) / 2, th, th, len);
      p.yaw = Math.atan2(dx, dz);
      p.shade = med.next();
      add(p);
      continue;
    }
    const spot = pickFace(med);
    if (!spot || spot.face.axis === 1) continue;
    const len = med.range(t.truss.length);
    const dir = spot.face.sign;
    const c0: [number, number, number] = [...spot.at];
    c0[spot.face.axis] += (dir * len) / 2;
    const p =
      spot.face.axis === 0 ? prim('truss', 1, c0[0], c0[1], c0[2], len, th, th) : prim('truss', 1, c0[0], c0[1], c0[2], th, th, len);
    p.shade = med.next();
    if (!add(p)) continue;
    const b = med.range(t.truss.endBlock);
    const end: [number, number, number] = [...spot.at];
    end[spot.face.axis] += dir * (len + b / 2);
    const block = prim('cluster', 1, end[0], end[1], end[2], b, b * med.range([0.6, 1.6]), b);
    block.shade = med.next();
    block.seed = med.next();
    block.win = med.chance(0.4) ? 0.6 : 0;
    add(block);
  }

  // Tanks: cylinders standing against spar sides.
  const tanks = med.count(t.tank.perCell, ctx.density);
  for (let q = 0; q < tanks; q++) {
    const spot = pickFace(med);
    if (!spot || spot.face.axis === 1) continue;
    const dia = med.range(t.tank.diameter);
    const len = med.range(t.tank.height);
    const c0: [number, number, number] = [...spot.at];
    c0[spot.face.axis] += spot.face.sign * (dia / 2 + 1);
    const p = prim('tank', 1, c0[0], c0[1], c0[2], dia, len, dia);
    p.axis = med.chance(0.7) ? 1 : spot.face.axis === 0 ? 2 : 0;
    p.shade = med.next();
    add(p);
  }
  // Masses hanging in the open, each on a cable that runs up out of the cell.
  const hanging = med.count(t.hanging.perCell, ctx.density);
  for (let q = 0; q < hanging; q++) {
    const sx = med.range(t.hanging.size);
    const sy = med.range(t.hanging.size) * 1.4;
    const sz = med.range(t.hanging.size);
    const x = x0 + med.range([0.05, 0.95]) * C;
    const y = y0 + med.range([0.05, 0.8]) * C;
    const z = z0 + med.range([0.05, 0.95]) * C;
    const p = prim('cluster', 1, x, y, z, sx, sy, sz);
    p.shade = med.next();
    p.seed = med.next();
    p.win = med.chance(0.5) ? 0.4 + med.next() * 0.4 : 0;
    if (!add(p)) continue;
    const top = y0 + C;
    const bottom = y + sy / 2;
    const th = med.range(t.hanging.cable);
    const cable = prim('cable', 1, x, (top + bottom) / 2, z, th, top - bottom, th);
    if (!add(cable)) prims.pop();
  }
  if (tier === 1) return { i, j, k, tier, prims, patches };

  // ── Tier 2: cables, lights, panels ──
  const small = new CellRng(hash4(ctx.seed, i, j, k, SALT.small));
  const hangFrom = prims.filter((p) => p.kind === 'girder' || p.kind === 'mass' || p.kind === 'truss' || p.kind === 'cluster');
  const cables = small.count(t.cable.perCell, ctx.density);
  for (let q = 0; q < cables; q++) {
    const th = small.range(t.cable.thickness);
    if (hangFrom.length && small.chance(0.75)) {
      const host = hangFrom[Math.floor(small.next() * hangFrom.length)]!;
      const len = small.range(t.cable.length);
      const reach = Math.max(1, Math.min(host.sx, host.sz) / 2 - 1);
      const x = host.x + (small.next() - 0.5) * 2 * reach;
      const z = host.z + (small.next() - 0.5) * 2 * reach;
      const top = host.y - host.sy / 2;
      const p = prim('cable', 2, x, top - len / 2, z, th, len, th);
      add(p);
    }
  }
  // Free cables through the whole cell, hanging from somewhere far above: no cell is ever empty.
  const free = small.count(t.cable.free, ctx.density);
  for (let q = 0; q < free; q++) {
    const th = small.range(t.cable.thickness) * 1.5;
    add(prim('cable', 2, x0 + small.next() * C, y0 + C / 2, z0 + small.next() * C, th, C, th));
  }

  // Lights and panels sit on the huge forms' faces and the ribs' edges.
  const lights = small.count(t.light.perCell, ctx.density);
  const ribs = prims.filter((p) => p.kind === 'rib');
  for (let q = 0; q < lights; q++) {
    const s = small.range(t.light.size);
    let p: Prim | null = null;
    if (ribs.length && small.chance(0.5)) {
      const rib = ribs[Math.floor(small.next() * ribs.length)]!;
      const [axis, sign] = FACES[Math.floor(small.next() * 4)]!;
      const at: [number, number, number] = [rib.x, rib.y, rib.z];
      at[axis] += sign * (half(rib, axis) + s / 2);
      const along = axis === 0 ? 2 : 0;
      at[along] += (small.next() - 0.5) * (along === 0 ? rib.sx : rib.sz) * 0.9;
      p = prim('light', 2, at[0]!, at[1]!, at[2]!, s, s, s);
    } else {
      const spot = pickFace(small);
      if (!spot) continue;
      const at = spot.at;
      at[spot.face.axis] += (spot.face.sign * s) / 2;
      p = prim('light', 2, at[0], at[1], at[2], s, s, s);
    }
    p.collide = false;
    p.shade = small.next();
    add(p);
  }

  for (const host of hosts) {
    for (const [axis, sign] of FACES) {
      if (axis === 1 && host.kind === 'spar') continue;
      if (!small.chance(t.panel.coverage)) continue;
      // A patch: a rectangle of tiles on this face, clipped to the cell.
      const ua = axis === 0 ? 2 : 0;
      const va = axis === 1 ? 2 : 1;
      const tile = small.range(t.panel.size);
      const cols = small.int(t.panel.patch);
      const rows = small.int(t.panel.patch);
      const uLo = Math.max(center(host, ua) - half(host, ua), ua === 0 ? x0 : z0);
      const uHi = Math.min(center(host, ua) + half(host, ua), (ua === 0 ? x0 : z0) + C);
      const vLo = Math.max(center(host, va) - half(host, va), va === 1 ? y0 : z0);
      const vHi = Math.min(center(host, va) + half(host, va), (va === 1 ? y0 : z0) + C);
      const w = Math.min(cols * tile, uHi - uLo);
      const h = Math.min(rows * tile, vHi - vLo);
      if (w < tile || h < tile) continue;
      const u0 = uLo + small.next() * (uHi - uLo - w);
      const v0 = vLo + small.next() * (vHi - vLo - h);
      const surface = center(host, axis) + sign * half(host, axis);
      const patch = patches.length;
      let any = false;
      // Uneven tiles: each row is cut into widths of one or two tiles.
      for (let v = v0; v + tile * 0.99 <= v0 + h; v += tile) {
        for (let u = u0; u + tile * 0.99 <= u0 + w; ) {
          const span = Math.min(small.chance(0.3) ? 2 : 1, Math.floor((u0 + w - u) / tile + 0.01)) * tile;
          const depth = small.range(t.panel.depth);
          const c0 = [0, 0, 0];
          c0[axis] = surface + (sign * depth) / 2;
          c0[ua] = u + span / 2;
          c0[va] = v + tile / 2;
          const size = [0, 0, 0];
          size[axis] = depth;
          size[ua] = span - 0.35;
          size[va] = tile - 0.35;
          const p = prim('panel', 2, c0[0]!, c0[1]!, c0[2]!, size[0]!, size[1]!, size[2]!);
          p.collide = false;
          p.axis = axis;
          p.shade = small.next();
          // Panels: \`win\` is the face's outward sign.
          p.win = sign;
          p.patch = patch;
          p.major = small.chance(t.panel.major);
          if (add(p)) any = true;
          u += span;
        }
      }
      if (any) {
        const pc = [0, 0, 0];
        pc[axis] = surface;
        pc[ua] = u0 + w / 2;
        pc[va] = v0 + h / 2;
        patches.push({ x: pc[0]!, y: pc[1]!, z: pc[2]!, r: Math.hypot(w, h) / 2 });
      }
    }
  }
  return { i, j, k, tier, prims, patches };
}

// ───────────────────────── Distances (the density rule, tests) ─────────────────────────

/** Distance from an absolute point to a prim's surface (0 inside). */
export function primDistance(p: Prim, x: number, y: number, z: number): number {
  let dx = x - p.x;
  let dy = y - p.y;
  let dz = z - p.z;
  if (p.kind === 'ring') {
    // Torus about `axis`.
    const along = p.axis === 0 ? dx : p.axis === 1 ? dy : dz;
    const planar = p.axis === 0 ? Math.hypot(dy, dz) : p.axis === 1 ? Math.hypot(dx, dz) : Math.hypot(dx, dy);
    return Math.max(0, Math.hypot(planar - p.sx, along) - p.sy);
  }
  if (p.kind === 'tank') {
    const along = p.axis === 0 ? dx : p.axis === 1 ? dy : dz;
    const planar = p.axis === 0 ? Math.hypot(dy, dz) : p.axis === 1 ? Math.hypot(dx, dz) : Math.hypot(dx, dy);
    const a = Math.max(0, Math.abs(along) - p.sy / 2);
    const b = Math.max(0, planar - p.sx / 2);
    return Math.hypot(a, b);
  }
  if (p.yaw !== 0) {
    const c = Math.cos(-p.yaw);
    const s = Math.sin(-p.yaw);
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    dx = lx;
    dz = lz;
  }
  const qx = Math.max(0, Math.abs(dx) - p.sx / 2);
  const qy = Math.max(0, Math.abs(dy) - p.sy / 2);
  const qz = Math.max(0, Math.abs(dz) - p.sz / 2);
  return Math.hypot(qx, qy, qz);
}
