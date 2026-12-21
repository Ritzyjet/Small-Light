import { CITY_LIGHTS, TIERS, tierIndex } from '../data/city/tiers';
import { tuning } from '../tuning';
import type { ClearCapsule, LaunchDef, RingDef } from '../trials/layout';
import type { UpdraftDef, Vec3 } from '../world/district';
import { blocked, cellKey, prim } from '../world/superstructure/cellGen';
import type { Prim, Tier } from '../world/superstructure/cellGen';
import { cityPlan } from './plan';
import type { Block, CityPlan, Street } from './plan';

/**
 * Lantern City's hand-built landmarks (T2, trials doc, Landmarks; D132): eight set pieces, each with a
 * Discovery ring framing it. They are built from the city plan (planSeed only), as prims handed to the
 * cells they sit in, so they stream, collide and draw like the rest of the city. Their blocks are
 * reserved (no generated towers), and each keeps the generated dressing out of its volume.
 *
 * The Spindle also holds the Launch Ledge, where every run starts.
 */

export interface Landmark {
  id: string;
  /** A point at its heart, for the debug teleports and tinted fog (absolute). */
  center: Vec3;
  /** Fog near it is brighter and takes this color (T2 tinted fog), within `glowRadius`. */
  glow: number;
  glowRadius: number;
  discovery: RingDef;
}

export interface CityLandmarks {
  list: Landmark[];
  /** Every landmark prim by the cell its center is in. */
  byCell: Map<string, Prim[]>;
  prims: Prim[];
  clear: ClearCapsule[];
  updrafts: UpdraftDef[];
  launch: LaunchDef;
  /** Hand-placed solids (the Launch Ledge), as boxes. */
  solids: Array<{ x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }>;
}

const rgb = (hex: number, k: number): number[] => [(((hex >> 16) & 255) / 255) * k, (((hex >> 8) & 255) / 255) * k, ((hex & 255) / 255) * k];

/** Collects prims, splitting big boxes so no piece reaches further than the cells' overhang. */
class Builder {
  readonly prims: Prim[] = [];
  readonly clear: ClearCapsule[] = [];

  /** An axis-aligned box from its bounds. */
  box(kind: Prim['kind'], tier: Tier, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, set: Partial<Prim> = {}): void {
    const max = 2 * tuning.superstructure.overhang - 20;
    const nx = Math.max(1, Math.ceil((x1 - x0) / max));
    const ny = Math.max(1, Math.ceil((y1 - y0) / max));
    const nz = Math.max(1, Math.ceil((z1 - z0) / max));
    for (let a = 0; a < nx; a++)
      for (let b = 0; b < ny; b++)
        for (let c = 0; c < nz; c++) {
          const ax = x0 + ((x1 - x0) * a) / nx;
          const bx = x0 + ((x1 - x0) * (a + 1)) / nx;
          const ay = y0 + ((y1 - y0) * b) / ny;
          const by = y0 + ((y1 - y0) * (b + 1)) / ny;
          const az = z0 + ((z1 - z0) * c) / nz;
          const bz = z0 + ((z1 - z0) * (c + 1)) / nz;
          const p = prim(kind, tier, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, bx - ax, by - ay, bz - az);
          p.tint = TIERS[tierIndex((ay + by) / 2)]!.tint;
          Object.assign(p, set);
          if (kind === 'neon' || kind === 'sign' || kind === 'light') p.collide = false;
          this.prims.push(p);
        }
  }

  neon(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, k = tuning.trials.city.neon): void {
    this.box('neon', 0, x0, x1, y0, y1, z0, z1, { tint: rgb(color, k) });
  }

  /** Keeps generated dressing out of a capsule. */
  keep(from: Vec3, to: Vec3, radius: number): void {
    this.clear.push({ from, to, radius });
  }

  /** Keeps generated dressing out of a box (as a capsule along its longest side). */
  keepBox(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, pad = 10): void {
    const sx = x1 - x0;
    const sy = y1 - y0;
    const sz = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const cz = (z0 + z1) / 2;
    if (sy >= sx && sy >= sz) this.keep([cx, y0, cz], [cx, y1, cz], Math.hypot(sx, sz) / 2 + pad);
    else if (sx >= sz) this.keep([x0, cy, cz], [x1, cy, cz], Math.hypot(sy, sz) / 2 + pad);
    else this.keep([cx, cy, z0], [cx, cy, z1], Math.hypot(sx, sy) / 2 + pad);
  }
}

function reserve(plan: CityPlan, block: Block, id: string): void {
  for (const t of block.towers) plan.towers.splice(plan.towers.indexOf(t), 1);
  block.towers = [];
  block.plaza = false;
  block.reserved = id;
}

/** The free block nearest a point whose sides are at least `min` long (and at most `max`). */
function blockNear(plan: CityPlan, x: number, z: number, min = 0, max = Infinity): Block {
  let best: Block | null = null;
  let bd = Infinity;
  for (const b of plan.blocks) {
    if (b.reserved || b.plaza) continue;
    const w = Math.min(b.x1 - b.x0, b.z1 - b.z0);
    if (w < min || Math.max(b.x1 - b.x0, b.z1 - b.z0) > max) continue;
    const d = Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best!;
}

/** The street of an axis nearest a coordinate, at least `min` wide. */
function streetNear(plan: CityPlan, axis: 'x' | 'z', at: number, min: number): Street {
  const list = axis === 'x' ? plan.xStreets : plan.zStreets;
  let best = list[0]!;
  for (const s of list) if (s.width >= min && (best.width < min || Math.abs(s.center - at) < Math.abs(best.center - at))) best = s;
  return best;
}

const discovery = (id: string, position: Vec3, normal: Vec3): RingDef => ({ id: `discovery-${id}`, type: 'discovery', position, normal });

function build(plan: CityPlan): CityLandmarks {
  const L = CITY_LIGHTS;
  const b = new Builder();
  const list: Landmark[] = [];
  const updrafts: UpdraftDef[] = [];

  // ── The Spindle and the Launch Ledge ──
  const sp = plan.spindle;
  const topSec = sp.sections[sp.sections.length - 1]!;
  const ledgeTop = sp.top;
  const ledgeWest = sp.x0 - 26;
  // The ledge itself is a district solid (hand-placed, drawn and collided by the district).
  const ledge = { x0: ledgeWest, x1: topSec.x0 + 2, y0: ledgeTop - 6, y1: ledgeTop, z0: -8, z1: 8 };
  b.neon(ledgeWest, topSec.x0, ledgeTop - 0.4, ledgeTop + 0.1, -8.4, -7.6, L[1]);
  b.neon(ledgeWest, topSec.x0, ledgeTop - 0.4, ledgeTop + 0.1, 7.6, 8.4, L[1]);
  b.neon(ledgeWest - 0.4, ledgeWest + 0.4, ledgeTop - 0.4, ledgeTop + 0.1, -8, 8, L[1]);
  for (const s of sp.sections.slice(1)) {
    for (const [x, z] of [
      [s.x0, s.z0],
      [s.x1, s.z0],
      [s.x0, s.z1],
      [s.x1, s.z1],
    ] as const)
      b.neon(x - 0.8, x + 0.8, s.y0, s.y1, z - 0.8, z + 0.8, L[6], tuning.trials.city.neon * 0.8);
  }
  b.keep([ledgeWest, ledgeTop + 2, 0], [ledgeWest, ledgeTop - 80, -220], 40);
  const spStreet = plan.xStreets.find((s) => s.center > sp.x1)!;
  list.push({
    id: 'spindle',
    center: [(sp.x0 + sp.x1) / 2, sp.top, 0],
    glow: L[6],
    glowRadius: 400,
    discovery: discovery('spindle', [spStreet.center, 3150, 0], [0, 0, 1]),
  });
  const launch: LaunchDef = { spawn: [ledgeWest + 8, ledgeTop, 0], yawDeg: 0, center: [(ledgeWest + topSec.x0) / 2, 0], half: [(topSec.x0 - ledgeWest) / 2, 8], top: ledgeTop };

  // ── The Halo: a neon ring standing over a street between two reserved blocks, in the Skyline ──
  {
    const a = blockNear(plan, -1500, -1500, 150);
    const east = plan.blockAt(a.ix + 1, a.iz) ?? a;
    reserve(plan, a, 'halo');
    reserve(plan, east, 'halo');
    const cx = (a.x0 + east.x1) / 2;
    const cz = (a.z0 + a.z1) / 2;
    const cy = 1250;
    const R = Math.min(130, (east.x1 - a.x0) / 2 - 12);
    const ring = prim('ring', 0, cx, cy, cz, R, R * tuning.superstructure.ring.tube, 0);
    ring.axis = 2;
    ring.shade = 0.2;
    ring.tint = [0.6, 0.5, 0.8];
    b.prims.push(ring);
    const n = 96;
    for (let q = 0; q < n; q++) {
      const t = (q / n) * Math.PI * 2;
      const r = R + R * tuning.superstructure.ring.tube + 1.5;
      for (const dz of [-6, 6]) {
        const x = cx + Math.cos(t) * r;
        const y = cy + Math.sin(t) * r;
        b.neon(x - 2.2, x + 2.2, y - 2.2, y + 2.2, cz + dz - 1, cz + dz + 1, q % 2 ? L[0] : L[1]);
      }
    }
    b.keep([cx - R - 20, cy, cz], [cx + R + 20, cy, cz], R + 30);
    list.push({ id: 'halo', center: [cx, cy, cz], glow: L[0], glowRadius: 700, discovery: discovery('halo', [cx, cy, cz], [0, 0, 1]) });
  }

  // ── Central Station: a multi-level rail hub in the Boulevards ──
  {
    const blk = blockNear(plan, 1800, 700, 170);
    reserve(plan, blk, 'station');
    const { x0, x1, z0, z1 } = blk;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const decks = [-20, 50, 120, 190];
    const pier = 30;
    for (const [px, pz] of [
      [x0, z0],
      [x1 - pier, z0],
      [x0, z1 - pier],
      [x1 - pier, z1 - pier],
    ] as const)
      b.box('mass', 0, px, px + pier, plan.bottom, 262, pz, pz + pier, { shade: 0.3, win: 1.5, seed: 77 });
    for (const y of decks) {
      // A deck around a central well.
      const wx = (x1 - x0) * 0.28;
      const wz = (z1 - z0) * 0.28;
      b.box('mass', 0, x0, x1, y - 6, y, z0, cz - wz, { shade: 0.4 });
      b.box('mass', 0, x0, x1, y - 6, y, cz + wz, z1, { shade: 0.4 });
      b.box('mass', 0, x0, cx - wx, y - 6, y, cz - wz, cz + wz, { shade: 0.4 });
      b.box('mass', 0, cx + wx, x1, y - 6, y, cz - wz, cz + wz, { shade: 0.4 });
      // Rail strips along the deck edges.
      for (const z of [z0 + 0.6, z1 - 0.6]) b.neon(x0, x1, y - 1, y + 0.2, z - 0.6, z + 0.6, L[1]);
      for (const x of [x0 + 0.6, x1 - 0.6]) b.neon(x - 0.6, x + 0.6, y - 1, y + 0.2, z0, z1, L[1]);
    }
    b.box('mass', 0, x0 - 6, x1 + 6, 256, 262, z0 - 6, z1 + 6, { shade: 0.5 });
    // Rail beams leaving along the east-west streets on both sides.
    for (const side of [-1, 1] as const) {
      const st = side < 0 ? plan.zStreets.filter((s) => s.center < z0).pop()! : plan.zStreets.find((s) => s.center > z1)!;
      for (const y of [50, 120]) {
        b.box('girder', 0, x0 - 420, x1 + 420, y - 5, y, st.center - 5, st.center + 5, { shade: 0.6 });
        b.neon(x0 - 420, x1 + 420, y, y + 0.6, st.center - 0.5, st.center + 0.5, L[1]);
      }
    }
    b.keepBox(x0, x1, -40, 270, z0, z1, 8);
    list.push({ id: 'station', center: [cx, 85, cz], glow: L[1], glowRadius: 600, discovery: discovery('station', [cx, 85, cz], [1, 0, 0]) });
  }

  // ── The Sign Forest: hundreds of blade signs packed in one canyon ──
  {
    const st = streetNear(plan, 'x', -2400, 74);
    const zc = 1400;
    const za = zc - 320;
    const zb = zc + 320;
    const ring: RingDef = discovery('sign-forest', [st.center, 650, za + 40], [0, 0, 1]);
    const rc = ring.position;
    const cone = 1.5 * tuning.trials.rings.discovery.radius + tuning.trials.city.ringMargin;
    const c = tuning.trials.city;
    let rnd = 12345;
    const next = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let placed = 0;
    for (let tries = 0; placed < c.forestSigns && tries < c.forestSigns * 8; tries++) {
      const z = za + next() * (zb - za);
      const y = 250 + next() * 800;
      const side = next() < 0.5 ? -1 : 1;
      const probe = st.center + side * (st.width / 2 + 0.5);
      const hit = plan.sectionAt(probe, y, z);
      if (!hit) continue;
      const face = side > 0 ? hit.section.x0 : hit.section.x1;
      const w = c.blade.width[0] + next() * (c.blade.width[1] - c.blade.width[0]);
      const h = c.blade.height[0] + next() * (c.blade.height[1] - c.blade.height[0]);
      const out = c.blade.out[0] + next() * (c.blade.out[1] - c.blade.out[0]);
      const x = face - side * (out + w / 2);
      // Clear of the ring's cone.
      if (Math.abs(z - rc[2]) < 40 + 4 && Math.hypot(x - rc[0], y - rc[1]) < cone + w / 2 + h / 2) continue;
      if (Math.abs(x - st.center) < 14) continue;
      const p = prim('sign', 1, x, y, z, w, h, 0.3);
      p.collide = false;
      p.seed = Math.floor(next() * 65536);
      p.tint = rgb(L[[0, 1, 2, 4, 3][Math.floor(next() * 5)]!]!, c.signIntensity);
      b.prims.push(p);
      placed++;
    }
    b.keep([st.center, 650, za - 60], [st.center, 650, za + 160], 34);
    list.push({ id: 'sign-forest', center: [st.center, 650, zc], glow: L[0], glowRadius: 600, discovery: ring });
  }

  // ── Skybridge Mile: a kilometer-long bridge down an east-west avenue ──
  {
    const st = streetNear(plan, 'z', -2600, 96);
    const z = st.center;
    const y = 900;
    const half = 12;
    b.box('truss', 0, -500, 500, y - 8, y, z - half, z + half, { shade: 0.6, win: 1.8, seed: 5 });
    for (const side of [-1, 1]) b.neon(-500, 500, y, y + 1, z + side * half - 0.5, z + side * half + 0.5, L[1]);
    for (let x = -500; x <= 500; x += 250) {
      const fa = plan.sectionAt(x, y - 15, z - st.width / 2 - 0.5);
      const fb = plan.sectionAt(x, y - 15, z + st.width / 2 + 0.5);
      const a = fa ? fa.section.z1 : z - half;
      const c2 = fb ? fb.section.z0 : z + half;
      b.box('girder', 0, x - 4, x + 4, y - 18, y - 8, a, c2, { shade: 0.5 });
    }
    b.keep([-520, y - 4, z], [520, y - 4, z], half + 14);
    list.push({ id: 'skybridge', center: [125, y, z], glow: L[1], glowRadius: 600, discovery: discovery('skybridge', [125, 860, z], [1, 0, 0]) });
  }

  // ── The Glass Garden: a lit atrium inside a tower, reached only through a window gap ──
  {
    const blk = blockNear(plan, 2400, -1600, 150, 240);
    reserve(plan, blk, 'garden');
    const { x0, x1, z0, z1 } = blk;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const wall = 6;
    const ya = 600;
    const yb = 840;
    const top = 1400;
    const glass = { win: 3, seed: 91, shade: 0.5 };
    b.box('mass', 0, x0, x1, plan.bottom, ya, z0, z1, glass);
    b.box('mass', 0, x0, x1, yb, top, z0, z1, glass);
    // The atrium's walls: the west wall (facing the street) has the gap.
    const gap = { y0: 700, y1: 742, z0: cz - 22, z1: cz + 22 };
    b.box('mass', 0, x1 - wall, x1, ya, yb, z0, z1, glass);
    b.box('mass', 0, x0, x1, ya, yb, z0, z0 + wall, glass);
    b.box('mass', 0, x0, x1, ya, yb, z1 - wall, z1, glass);
    b.box('mass', 0, x0, x0 + wall, ya, gap.y0, z0 + wall, z1 - wall, glass);
    b.box('mass', 0, x0, x0 + wall, gap.y1, yb, z0 + wall, z1 - wall, glass);
    b.box('mass', 0, x0, x0 + wall, gap.y0, gap.y1, z0 + wall, gap.z0, glass);
    b.box('mass', 0, x0, x0 + wall, gap.y0, gap.y1, gap.z1, z1 - wall, glass);
    b.neon(x0 - 0.5, x0 + 0.5, gap.y0 - 0.6, gap.y0, gap.z0, gap.z1, L[5]);
    b.neon(x0 - 0.5, x0 + 0.5, gap.y1, gap.y1 + 0.6, gap.z0, gap.z1, L[5]);
    // Inside: glowing plant columns in planters, lit strips round the walls, clear of the ring's cone.
    for (let q = 0; q < 18; q++) {
      const a = (q / 18) * Math.PI * 2;
      const rx = (x1 - x0) / 2 - wall - 14;
      const rz = (z1 - z0) / 2 - wall - 14;
      const px = cx + Math.cos(a) * rx;
      const pz = cz + Math.sin(a) * rz;
      if (Math.abs(pz - cz) < 40) continue;
      const h = 30 + (q % 5) * 18;
      b.box('mass', 0, px - 5, px + 5, ya, ya + 6, pz - 5, pz + 5, { shade: 0.2 });
      b.neon(px - 1.2, px + 1.2, ya + 6, ya + 6 + h, pz - 1.2, pz + 1.2, q % 3 ? L[5] : L[1]);
    }
    for (const y of [ya + 1, yb - 2]) {
      b.neon(x0 + wall, x1 - wall, y - 0.5, y + 0.5, z0 + wall, z0 + wall + 1, L[5]);
      b.neon(x0 + wall, x1 - wall, y - 0.5, y + 0.5, z1 - wall - 1, z1 - wall, L[5]);
    }
    b.keepBox(x0, x1, ya - 20, top, z0, z1, 6);
    b.keep([x0 - 60, 721, cz], [x0, 721, cz], 30);
    list.push({ id: 'garden', center: [cx, 721, cz], glow: L[5], glowRadius: 300, discovery: discovery('garden', [cx, 721, cz], [1, 0, 0]) });
  }

  // ── Market Canyon: a crowded street market in the Underhive ──
  {
    const st = streetNear(plan, 'x', 1200, 64);
    const zc = 2800;
    const za = zc - 260;
    const zb = zc + 260;
    const ringZ = za + 50;
    let rnd = 777;
    const next = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (const y of [-960, -910, -860]) {
      for (let z = za; z < zb; z += 16 + next() * 10) {
        for (const side of [-1, 1]) {
          const hit = plan.sectionAt(st.center + side * (st.width / 2 + 0.5), y + 3, z);
          if (!hit) continue;
          const face = side > 0 ? hit.section.x0 : hit.section.x1;
          const depth = 5 + next() * 3;
          const w = 8 + next() * 6;
          const x = face - side * depth;
          if (Math.abs(z - ringZ) < 46 && Math.abs(y - -880) < 34) continue;
          const lo = Math.min(x, face);
          const hi = Math.max(x, face);
          b.box('rib', 1, lo, hi, y, y + 5, z - w / 2, z + w / 2, { shade: next() });
          // The awning, and a lantern on it.
          b.box('rib', 1, lo - (side > 0 ? 2 : 0), hi + (side < 0 ? 2 : 0), y + 5, y + 5.6, z - w / 2, z + w / 2, { shade: next(), tint: rgb(L[next() < 0.5 ? 8 : 7], 0.8) });
          const lx = x - side * 1;
          b.box('light', 2, lx - 0.6, lx + 0.6, y + 3, y + 4.2, z - 0.6, z + 0.6, { tint: rgb(L[next() < 0.6 ? 7 : 8], 1) });
        }
      }
    }
    // Lantern strings across the canyon, away from the ring.
    for (let z = za; z < zb; z += 22) {
      if (Math.abs(z - ringZ) < 50) continue;
      for (const y of [-870, -830]) {
        for (let x = st.center - st.width / 2 + 4; x < st.center + st.width / 2 - 4; x += 5) b.box('neon', 1, x - 0.5, x + 0.5, y - 0.5, y + 0.5, z - 0.5, z + 0.5, { tint: rgb(L[(x | 0) % 2 ? 7 : 8], tuning.trials.city.neon) });
      }
    }
    b.keep([st.center, -900, za - 10], [st.center, -900, zb + 10], st.width / 2);
    list.push({ id: 'market', center: [st.center, -880, zc], glow: L[7], glowRadius: 500, discovery: discovery('market', [st.center, -880, ringZ], [0, 0, 1]) });
  }

  // ── The Furnace: a vast glowing machine hall in the Deep, with strong updrafts ──
  {
    const a = blockNear(plan, -2600, -3200, 140);
    const e = plan.blockAt(a.ix + 1, a.iz);
    const s = plan.blockAt(a.ix, a.iz + 1);
    const se = plan.blockAt(a.ix + 1, a.iz + 1);
    const group = [a, e, s, se].filter((x): x is Block => !!x && !x.reserved);
    for (const blk of group) reserve(plan, blk, 'furnace');
    const x0 = Math.min(...group.map((g) => g.x0));
    const x1 = Math.max(...group.map((g) => g.x1));
    const z0 = Math.min(...group.map((g) => g.z0));
    const z1 = Math.max(...group.map((g) => g.z1));
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const core = prim('tank', 0, cx, -3250, cz, 70, 700, 0);
    core.axis = 1;
    core.shade = 0.2;
    core.tint = [0.5, 0.35, 0.4];
    b.prims.push(core);
    for (const y of [-3500, -3400, -3300, -3200, -3100, -2960]) b.neon(cx - 37, cx + 37, y - 3, y + 3, cz - 37, cz + 37, L[9], tuning.trials.city.neon * 1.4);
    // Machines round the core, linked to it by arms.
    for (let q = 0; q < 8; q++) {
      const t = (q / 8) * Math.PI * 2;
      const r = Math.min(x1 - x0, z1 - z0) / 2 - 60;
      const mx = cx + Math.cos(t) * r;
      const mz = cz + Math.sin(t) * r;
      const s2 = 36 + (q % 3) * 16;
      const y0 = -3500 + (q % 4) * 90;
      const y1 = y0 + 140 + (q % 3) * 120;
      b.box('mass', 0, mx - s2 / 2, mx + s2 / 2, y0, y1, mz - s2 / 2, mz + s2 / 2, { shade: 0.3, win: 0 });
      b.neon(mx - s2 / 2 - 0.6, mx + s2 / 2 + 0.6, y1 - 10, y1 - 6, mz - s2 / 2 - 0.6, mz + s2 / 2 + 0.6, L[9]);
      const ay = (y0 + y1) / 2;
      const ax0 = Math.min(mx, cx);
      const ax1 = Math.max(mx, cx);
      const az0 = Math.min(mz, cz);
      const az1 = Math.max(mz, cz);
      if (Math.abs(Math.cos(t)) > 0.7) b.box('girder', 0, ax0, ax1, ay - 5, ay + 5, mz - 5, mz + 5, { shade: 0.4 });
      else if (Math.abs(Math.sin(t)) > 0.7) b.box('girder', 0, mx - 5, mx + 5, ay - 5, ay + 5, az0, az1, { shade: 0.4 });
    }
    updrafts.push({ base: [cx, -2900, cz], radius: 60, height: 1300, speed: 34 });
    for (let q = 0; q < 3; q++) {
      const t = (q / 3) * Math.PI * 2 + 0.5;
      updrafts.push({ base: [cx + Math.cos(t) * 150, -3600, cz + Math.sin(t) * 150], radius: 40, height: 1800, speed: 26 });
    }
    b.keepBox(x0, x1, -3700, -2700, z0, z1, 0);
    list.push({ id: 'furnace', center: [cx, -2900, cz], glow: L[9], glowRadius: 900, discovery: discovery('furnace', [cx, -2650, cz], [0, 1, 0]) });
  }

  // Dressing (stalls, signs, lanterns, neon) never sits in a Discovery ring's approach (D119).
  const pl = tuning.trials.placement;
  const cones = list.map((l) => {
    const [x, y, z] = l.discovery.position;
    const [nx, ny, nz] = l.discovery.normal;
    const len = pl.coneLength;
    const r = (pl.coneWidth / 2) * tuning.trials.rings.discovery.radius + tuning.trials.city.ringMargin;
    return { ax: x - nx * len, ay: y - ny * len, az: z - nz * len, bx: x + nx * len, by: y + ny * len, bz: z + nz * len, r };
  });
  const dressing = new Set<Prim['kind']>(['sign', 'neon', 'light', 'rib']);
  b.prims.splice(0, b.prims.length, ...b.prims.filter((p) => !dressing.has(p.kind) || !blocked(p, cones)));

  const byCell = new Map<string, Prim[]>();
  const C = tuning.superstructure.cellSize;
  for (const p of b.prims) {
    const key = cellKey(Math.floor(p.x / C), Math.floor(p.y / C), Math.floor(p.z / C));
    let l = byCell.get(key);
    if (!l) byCell.set(key, (l = []));
    l.push(p);
  }
  for (const l of byCell.values()) l.sort((p, q) => p.tier - q.tier);
  return { list, byCell, prims: b.prims, clear: b.clear, updrafts, launch, solids: [ledge] };
}

let cached: CityLandmarks | null = null;

/** The landmarks (built once, after the plan; they reserve their blocks in it). */
export function cityLandmarks(): CityLandmarks {
  if (!cached) cached = build(cityPlan());
  return cached;
}
