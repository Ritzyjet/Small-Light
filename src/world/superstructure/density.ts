import { tuning } from '../../tuning';
import { CellRng, cellKey, generateCell, primDistance, segmentDistanceSq } from './cellGen';
import type { CellContent, GenContext, KeepOut, Prim } from './cellGen';

/**
 * The density rule (M1.5, D97): at cruise speed, something should pass within `metric.near` m of
 * the glider at least every `metric.window` seconds. Measured by sampling straight glides (cruise
 * speed, a gentle glide attitude) from random points of open air: the share of glides that pass
 * within `near` of something. Points inside a keep-out (the clear lines) are not flight volume the
 * rule applies to.
 */
export interface DensityReport {
  fraction: number;
  samples: number;
}

export function flightDensity(
  ctx: GenContext,
  region: { center: [number, number, number]; radius: number },
  samples: number,
  seed = 1,
  cache = new Map<string, CellContent>(),
): DensityReport {
  const t = tuning.superstructure;
  const m = t.metric;
  const C = t.cellSize;
  const length = tuning.glide.cruiseSpeed * m.window;
  const r = new CellRng(seed);
  const cell = (i: number, j: number, k: number): CellContent => {
    const key = cellKey(i, j, k);
    let c = cache.get(key);
    if (!c) {
      c = generateCell(ctx, i, j, k, 2);
      cache.set(key, c);
    }
    return c;
  };
  const near = (x: number, y: number, z: number, reach: number): Prim[] => {
    const out: Prim[] = [];
    const pad = reach + t.overhang;
    for (let i = Math.floor((x - pad) / C); i <= Math.floor((x + pad) / C); i++)
      for (let j = Math.floor((y - pad) / C); j <= Math.floor((y + pad) / C); j++)
        for (let k = Math.floor((z - pad) / C); k <= Math.floor((z + pad) / C); k++) out.push(...cell(i, j, k).prims);
    return out;
  };
  const inKeepOut = (x: number, y: number, z: number, list: readonly KeepOut[]): boolean =>
    list.some((o) => segmentDistanceSq(x, y, z, x, y, z, o.ax, o.ay, o.az, o.bx, o.by, o.bz) < o.r * o.r);

  let hits = 0;
  let n = 0;
  let guard = 0;
  while (n < samples && guard++ < samples * 20) {
    // A random point in the region's ball.
    let ox: number, oy: number, oz: number;
    do {
      ox = r.next() * 2 - 1;
      oy = r.next() * 2 - 1;
      oz = r.next() * 2 - 1;
    } while (ox * ox + oy * oy + oz * oz > 1);
    const x = region.center[0] + ox * region.radius;
    const y = region.center[1] + oy * region.radius;
    const z = region.center[2] + oz * region.radius;
    if (inKeepOut(x, y, z, ctx.keepOuts)) continue;
    const prims = near(x, y, z, length + m.near);
    if (prims.some((p) => primDistance(p, x, y, z) <= 0)) continue;
    n++;
    const heading = r.next() * Math.PI * 2;
    const pitch = ((r.next() * 16 - 12) * Math.PI) / 180;
    const dx = -Math.sin(heading) * Math.cos(pitch);
    const dy = Math.sin(pitch);
    const dz = -Math.cos(heading) * Math.cos(pitch);
    // Only prims that could come near the path.
    const reach = length / 2 + m.near;
    const mx = x + (dx * length) / 2;
    const my = y + (dy * length) / 2;
    const mz = z + (dz * length) / 2;
    const close = prims.filter((p) => primDistance(p, mx, my, mz) <= reach);
    let passed = false;
    for (let s = 0; s <= length && !passed; s += 3) {
      const px = x + dx * s;
      const py = y + dy * s;
      const pz = z + dz * s;
      for (const p of close) {
        if (primDistance(p, px, py, pz) <= m.near) {
          passed = true;
          break;
        }
      }
    }
    if (passed) hits++;
  }
  return { fraction: n ? hits / n : 0, samples: n };
}
