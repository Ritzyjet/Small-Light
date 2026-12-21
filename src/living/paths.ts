import { cityLandmarks } from '../city/landmarks';
import { cityPlan } from '../city/plan';
import type { Street } from '../city/plan';
import type { ClearCapsule } from '../trials/layout';
import { tuning } from '../tuning';
import type { Vec3 } from '../world/district';
import type { Prim } from '../world/superstructure/cellGen';
import { cellKey } from '../world/superstructure/cellGen';

/**
 * Shared geometry for the living city (T3): snapping data to the plan's streets, rounded rectangles
 * of streets for lanes and rail loops, and clearance against the city's structure (towers, crowns,
 * landmarks and the Launch Ledge). All of it comes from the plan, never from `?seed=` (D129).
 */

/** The street of an axis nearest a coordinate ('x': a north-south street at constant x). Narrow ones only if asked. */
export function snapStreet(axis: 'x' | 'z', at: number, kinds: ReadonlyArray<Street['kind']> = ['avenue', 'street']): Street {
  const plan = cityPlan();
  const list = (axis === 'x' ? plan.xStreets : plan.zStreets).filter((s) => kinds.includes(s.kind));
  let best = list[0]!;
  for (const s of list) if (Math.abs(s.center - at) < Math.abs(best.center - at)) best = s;
  return best;
}

/**
 * A closed loop along four streets (two north-south at x0 < x1, two east-west at z0 < z1) at height
 * y, pushed `offset` m outward from the streets' centerlines (negative: inward), with corners rounded
 * to `radius` and straights split every `step` m. It runs +x, +z, -x, -z, or the other way round
 * when `reverse` is set.
 */
export function streetLoop(x0: number, x1: number, z0: number, z1: number, y: number, offset: number, radius: number, step: number, reverse = false): Vec3[] {
  const P: Array<[number, number]> = [
    [x0 - offset, z0 - offset],
    [x1 + offset, z0 - offset],
    [x1 + offset, z1 + offset],
    [x0 - offset, z1 + offset],
  ];
  const r = Math.min(radius, (P[1]![0] - P[0]![0]) / 3, (P[2]![1] - P[1]![1]) / 3);
  const arc = tuning.trials.living.paths.cornerPoints;
  const out: Vec3[] = [];
  const dir = (a: [number, number], b: [number, number]): [number, number] => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  for (let q = 0; q < 4; q++) {
    const p = P[q]!;
    const din = dir(P[(q + 3) % 4]!, p);
    const dout = dir(p, P[(q + 1) % 4]!);
    // Arc from p - din·r to p + dout·r around c = p + (dout - din)·r.
    const cx = p[0] + (dout[0] - din[0]) * r;
    const cz = p[1] + (dout[1] - din[1]) * r;
    for (let k = 0; k <= arc; k++) {
      const t = ((k / arc) * Math.PI) / 2;
      out.push([cx - dout[0] * r * Math.cos(t) + din[0] * r * Math.sin(t), y, cz - dout[1] * r * Math.cos(t) + din[1] * r * Math.sin(t)]);
    }
    // The straight to the next corner's arc.
    const next = P[(q + 1) % 4]!;
    const sx = p[0] + dout[0] * r;
    const sz = p[1] + dout[1] * r;
    const ex = next[0] - dout[0] * r;
    const ez = next[1] - dout[1] * r;
    const n = Math.max(1, Math.round(Math.hypot(ex - sx, ez - sz) / step));
    for (let k = 1; k < n; k++) out.push([sx + ((ex - sx) * k) / n, y, sz + ((ez - sz) * k) / n]);
  }
  return reverse ? out.reverse() : out;
}

/** A path's points as clear capsules (each segment), `lift` m above the path, `radius` m around it. */
export function pathClearance(points: readonly Vec3[], radius: number, closed: boolean, lift = 0): ClearCapsule[] {
  const out: ClearCapsule[] = [];
  const n = points.length;
  for (let q = 0; q < (closed ? n : n - 1); q++) {
    const a = points[q]!;
    const b = points[(q + 1) % n]!;
    out.push({ from: [a[0], a[1] + lift, a[2]], to: [b[0], b[1] + lift, b[2]], radius });
  }
  return out;
}

/** Axis-aligned bounds of a landmark prim. */
function primBox(p: Prim): [number, number, number, number, number, number] {
  const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
  let hx = (turned ? p.sz : p.sx) / 2;
  let hy = p.sy / 2;
  let hz = (turned ? p.sx : p.sz) / 2;
  if (p.kind === 'tank') {
    const d = p.sx / 2;
    const l = p.sy / 2;
    hx = p.axis === 0 ? l : d;
    hy = p.axis === 1 ? l : d;
    hz = p.axis === 2 ? l : d;
  } else if (p.kind === 'ring') {
    hx = hy = hz = p.sx + p.sy;
  }
  return [p.x - hx, p.x + hx, p.y - hy, p.y + hy, p.z - hz, p.z + hz];
}

const boxGap = (x: number, y: number, z: number, b: readonly number[]): number => {
  const dx = Math.max(b[0]! - x, 0, x - b[1]!);
  const dy = Math.max(b[2]! - y, 0, y - b[3]!);
  const dz = Math.max(b[4]! - z, 0, z - b[5]!);
  return Math.hypot(dx, dy, dz);
};

/**
 * Distance (m, up to `within`) from a point to the city's solid structure: tower sections and
 * crowns, landmark prims (lights aside) and the Launch Ledge. Returns `within` if nothing is nearer.
 */
export function structureGap(x: number, y: number, z: number, within: number): number {
  const plan = cityPlan();
  let best = within;
  for (const t of plan.towersIn(x - within, x + within, z - within, z + within)) {
    for (const s of t.sections) best = Math.min(best, boxGap(x, y, z, [s.x0, s.x1, s.y0, s.y1, s.z0, s.z1]));
    const last = t.sections[t.sections.length - 1]!;
    best = Math.min(best, boxGap(x, y, z, [last.x0, last.x1, t.top, t.top + t.cap + t.mast, last.z0, last.z1]));
  }
  const L = cityLandmarks();
  const C = tuning.superstructure.cellSize;
  const r = Math.ceil(within / C);
  const ci = Math.floor(x / C);
  const cj = Math.floor(y / C);
  const ck = Math.floor(z / C);
  for (let a = -r - 1; a <= r + 1; a++)
    for (let b = -r - 1; b <= r + 1; b++)
      for (let c = -r - 1; c <= r + 1; c++) {
        for (const p of L.byCell.get(cellKey(ci + a, cj + b, ck + c)) ?? []) {
          if (p.kind === 'light') continue;
          best = Math.min(best, boxGap(x, y, z, primBox(p)));
        }
      }
  for (const s of L.solids) best = Math.min(best, boxGap(x, y, z, [s.x0, s.x1, s.y0, s.y1, s.z0, s.z1]));
  return best;
}

/** Whether every point of a closed or open polyline, sampled every `step` m, is at least `gap` m from structure. */
export function pathClear(points: readonly Vec3[], gap: number, closed: boolean, step = 10): boolean {
  const n = points.length;
  for (let q = 0; q < (closed ? n : n - 1); q++) {
    const a = points[q]!;
    const b = points[(q + 1) % n]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const k = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i < k; i++) {
      const t = i / k;
      if (structureGap(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, gap) < gap) return false;
    }
  }
  return true;
}
