import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cityPlan } from '../src/city/plan';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { lanternCity } from '../src/data/districts/lanternCity';
import { tierIndex } from '../src/data/city/tiers';
import { crowdFigures, FIGURE_STRIDE } from '../src/living/crowds';
import { CrowdVisuals } from '../src/living/crowdVisuals';
import { tuning } from '../src/tuning';
import { cellCollisionGeometry } from '../src/world/superstructure/streamer';
import { generateCell, makeGenContext } from '../src/world/superstructure/cellGen';
import type { Prim } from '../src/world/superstructure/cellGen';
import { superstructureKeepOuts } from '../src/world/superstructure/keepOuts';

/**
 * Lantern City's people (T3, D162) and grappleable signs (D164), from the real city generator.
 */
const C = tuning.superstructure.cellSize;
const P = tuning.trials.living.crowds;
const ctx = makeGenContext('small-light', superstructureKeepOuts(lanternCity, []), undefined, 'city');

/** Cells along the avenue and beside it, in every tier. */
function sampleCells(): Array<{ i: number; j: number; k: number; prims: Prim[] }> {
  const out: Array<{ i: number; j: number; k: number; prims: Prim[] }> = [];
  for (const y of [2400, 1600, 900, 100, -700, -1100, -2600])
    for (const [x, z] of [
      [-200, -1200],
      [600, 300],
      [-1500, 800],
      [1400, -2000],
    ]) {
      const i = Math.floor(x! / C);
      const j = Math.floor(y / C);
      const k = Math.floor(z! / C);
      out.push({ i, j, k, prims: generateCell(ctx, i, j, k, 2).prims });
    }
  return out;
}
const cells = sampleCells();

/** Figures of one cell's towers ('h') and kit ('m') parts. */
function figuresOf(c: { i: number; j: number; k: number; prims: Prim[] }): Float32Array[] {
  return [crowdFigures(c.prims.filter((p) => p.tier === 0), c.i, c.j, c.k, 'h'), crowdFigures(c.prims.filter((p) => p.tier === 1), c.i, c.j, c.k, 'm')];
}

/** Whether a point lies on top of a prim (within its footprint, at its top). */
function standsOn(p: Prim, x: number, y: number, z: number): boolean {
  const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
  const ex = (turned ? p.sz : p.sx) / 2 + 1e-3;
  const ez = (turned ? p.sx : p.sz) / 2 + 1e-3;
  return Math.abs(p.y + p.sy / 2 - y) < 1e-3 && Math.abs(x - p.x) <= ex && Math.abs(z - p.z) <= ez;
}

describe('crowds (trials doc, The living city: People; D162)', () => {
  it('stand on bridges, ledges, girders and roofs, the same every time a cell streams in', () => {
    let total = 0;
    const plan = cityPlan();
    for (const c of cells) {
      const [h, m] = figuresOf(c);
      expect(figuresOf(c)[1]).toEqual(m);
      for (const data of [h!, m!]) {
        for (let q = 0; q < data.length; q += FIGURE_STRIDE) {
          total++;
          const [x, y, z, , height, , , pace, paceYaw] = data.subarray(q, q + FIGURE_STRIDE);
          expect(height).toBeGreaterThanOrEqual(P.height[0]);
          // Both ends of its pacing are on the same top.
          for (const s of [-1, 1]) {
            const px = x! - Math.sin(paceYaw!) * pace! * s;
            const pz = z! - Math.cos(paceYaw!) * pace! * s;
            const onPrim = c.prims.some((p) => (p.kind === 'truss' || p.kind === 'rib' || p.kind === 'girder') && standsOn(p, px, y!, pz));
            const onRoof = plan.towersIn(px, px, pz, pz).some((t) => {
              const sec = t.sections[t.sections.length - 1]!;
              return Math.abs(sec.y1 - y!) < 1e-3 && px >= sec.x0 && px <= sec.x1 && pz >= sec.z0 && pz <= sec.z1;
            });
            expect(onPrim || onRoof, `figure at ${x?.toFixed(1)}, ${y?.toFixed(1)}, ${z?.toFixed(1)}`).toBe(true);
          }
        }
      }
    }
    expect(total).toBeGreaterThan(200);
  });

  it('are busiest in the Boulevards and Underhive, sparse in the Crown, rare in the Deep', () => {
    const perTier = [0, 0, 0, 0, 0];
    for (const c of cells) for (const d of figuresOf(c)) for (let q = 0; q < d.length; q += FIGURE_STRIDE) perTier[tierIndex(d[q + 1]!)]!++;
    const [crown, , boulevards, underhive, deep] = perTier;
    expect(boulevards!).toBeGreaterThan(crown! * 2);
    expect(underhive!).toBeGreaterThan(crown!);
    expect(deep!).toBeLessThan(boulevards! / 3);
  });

  it('never more than the budget, nearest first: the model within 80 m, silhouettes to 250 m, none beyond', () => {
    const scene = new Scene();
    const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
    const crowds = new CrowdVisuals(scene, origin);
    for (const c of cells) {
      crowds.setPart(`${c.i},${c.j},${c.k}:h`, 'h', c.i, c.j, c.k, c.prims.filter((p) => p.tier === 0));
      crowds.setPart(`${c.i},${c.j},${c.k}:m`, 'm', c.i, c.j, c.k, c.prims.filter((p) => p.tier === 1));
    }
    // A camera in the middle of the busiest cell's crowd.
    let best: Vector3 | null = null;
    let bestCount = -1;
    for (const c of cells) {
      const d = figuresOf(c)[1]!;
      if (d.length / FIGURE_STRIDE > bestCount) {
        bestCount = d.length / FIGURE_STRIDE;
        best = new Vector3(d[0]!, d[1]! + 3, d[2]!);
      }
    }
    const cam = best!.clone().sub(origin.offset);
    crowds.update(cam, null, 0, P.maxPeople);
    const all = crowds.drawn;
    expect(all).toBeGreaterThan(0);
    expect(all).toBeLessThanOrEqual(P.maxPeople);
    // Everything drawn is within 250 m of the camera, and only the near ones are models.
    const near = (crowds as unknown as { near: { count: number; instanceMatrix: { array: Float32Array } } }).near;
    const far = (crowds as unknown as { far: { count: number; instanceMatrix: { array: Float32Array } } }).far;
    const at = (m: { instanceMatrix: { array: Float32Array } }, q: number) => new Vector3(m.instanceMatrix.array[q * 16 + 12], m.instanceMatrix.array[q * 16 + 13], m.instanceMatrix.array[q * 16 + 14]);
    for (let q = 0; q < near.count; q++) expect(at(near, q).distanceTo(cam)).toBeLessThanOrEqual(P.nearRange + P.paceDistance[1] + 0.01);
    for (let q = 0; q < far.count; q++) expect(at(far, q).distanceTo(cam)).toBeLessThanOrEqual(P.farRange + P.paceDistance[1] + 3);
    // A tight budget keeps the nearest.
    crowds.update(cam, null, 0, 10);
    expect(crowds.drawn).toBe(Math.min(10, all));
    // Hiding the parts empties it.
    for (const c of cells) {
      crowds.setPart(`${c.i},${c.j},${c.k}:h`, 'h', c.i, c.j, c.k, null);
      crowds.setPart(`${c.i},${c.j},${c.k}:m`, 'm', c.i, c.j, c.k, null);
    }
    crowds.update(cam, null, 0, P.maxPeople);
    expect(crowds.drawn).toBe(0);
    expect(crowds.total).toBe(0);
  });
});

describe('grappleable signs (trials doc, Signs: a few can be grappled; D123, D164)', () => {
  it('a share of blade signs is solid, and has collision the rope can tie onto', () => {
    let blades = 0;
    let solid = 0;
    // A wider sample than the crowds' (blade signs are few per cell).
    const wide: typeof cells = [];
    for (let i = -6; i <= 5; i++)
      for (const y of [2400, 1600, 900, 100, -700, -2600]) {
        const j = Math.floor(y / C);
        const k = ((i * 7) % 9) - 4;
        wide.push({ i, j, k, prims: generateCell(ctx, i, j, k, 2).prims });
      }
    for (const c of wide) {
      for (const p of c.prims) {
        if (p.kind !== 'sign' || p.win !== 0) continue;
        blades++;
        if (p.collide) solid++;
      }
      const solidSigns = c.prims.filter((p) => p.kind === 'sign' && p.collide);
      if (solidSigns.length) expect(cellCollisionGeometry({ i: c.i, j: c.j, k: c.k, tier: 2, prims: solidSigns, patches: [] }, c.i * C, c.j * C, c.k * C)).not.toBeNull();
    }
    expect(blades).toBeGreaterThan(50);
    const share = solid / blades;
    expect(share).toBeGreaterThan(tuning.trials.city.grappleSignShare * 0.5);
    expect(share).toBeLessThan(tuning.trials.city.grappleSignShare * 1.6);
    // Billboards and pictograms stay flat light.
    for (const c of wide) for (const p of c.prims) if (p.kind === 'sign' && p.win !== 0) expect(p.collide).toBe(false);
  });
});

describe('figures in lit windows (D163)', () => {
  it('are a Lantern City value: the story keeps empty windows', () => {
    expect(tuning.superstructure.windows.figures).toBe(0);
    expect(tuning.trials.overrides.superstructure.windows.figures).toBeGreaterThan(0);
    expect(tuning.trials.overrides.superstructure.windows.figures).toBeLessThan(1);
  });
});
