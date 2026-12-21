import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { superstructure } from '../src/data/districts/superstructure';
import { worlds } from '../src/data/worlds';
import type { ViewInfo } from '../src/player/player';
import { Player } from '../src/player/player';
import { tuning } from '../src/tuning';
import { NodeInteraction, WakeField } from '../src/wake/wakeField';
import { defineDistrict } from '../src/world/district';
import type { DistrictDef } from '../src/world/district';
import { emptyRayHit } from '../src/world/collision';
import { blocked, cellKey, generateCell, makeGenContext, primDistance } from '../src/world/superstructure/cellGen';
import type { Prim } from '../src/world/superstructure/cellGen';
import { flightDensity } from '../src/world/superstructure/density';
import { guideRays, superstructureKeepOuts } from '../src/world/superstructure/keepOuts';
import { SuperstructureVisuals } from '../src/world/superstructure/visuals';
import { buildWorld } from '../src/world/world';
import type { WorldDef } from '../src/world/world';
import { ScriptedInput } from './helpers';

/**
 * M1.5 environment rework (D94-D101), headless on the real streamed world: the cells, their
 * collision through the floating origin, the density rule, the clear lines, the deep draft and the
 * beacons.
 */

const C = tuning.superstructure.cellSize;

function makeChamber(def: WorldDef = worlds.chamber!, seed = 'small-light') {
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const world = buildWorld(def, origin, new Rng(seed), seed);
  scene.add(world.colliderAnchor);
  const player = new Player(
    {
      collision: world.collider,
      updrafts: world.updrafts,
      towables: world.towables,
      origin,
      catchAltitude: def.catchAltitude,
      deepDraft: def.deepDraft,
      boundsMin: world.boundsMin,
      boundsMax: world.boundsMax,
    },
    new Vector3(...def.spawn.position),
    0,
  );
  origin.onRebase((s) => player.onRebase(s));
  const input = new ScriptedInput();
  const view: ViewInfo = { yaw: 0, forward: new Vector3(0, 0, -1) };
  const dt = 1 / tuning.sim.hz;
  const h = {
    scene,
    origin,
    world,
    streamer: world.superstructure!,
    player,
    input,
    view,
    time: 0,
    run(seconds: number, until?: () => boolean): boolean {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) {
        h.time += dt;
        world.fixedUpdate(dt);
        world.superstructure?.update(player.position);
        player.fixedUpdate(dt, input, view);
        origin.update(player.position);
        if (until?.()) return true;
      }
      return false;
    },
    abs: () => player.position.clone().add(origin.offset),
  };
  return h;
}

const cellCache = new WeakMap<object, Map<string, Prim[]>>();
/** Every generated prim within `reach` of an absolute point (cells cached per context). */
function primsNear(ctx: ReturnType<typeof makeGenContext>, p: Vector3, reach: number): Prim[] {
  let cache = cellCache.get(ctx);
  if (!cache) cellCache.set(ctx, (cache = new Map()));
  const out: Prim[] = [];
  const pad = reach + tuning.superstructure.overhang;
  for (let i = Math.floor((p.x - pad) / C); i <= Math.floor((p.x + pad) / C); i++)
    for (let j = Math.floor((p.y - pad) / C); j <= Math.floor((p.y + pad) / C); j++)
      for (let k = Math.floor((p.z - pad) / C); k <= Math.floor((p.z + pad) / C); k++) {
        const key = cellKey(i, j, k);
        let prims = cache.get(key);
        if (!prims) cache.set(key, (prims = generateCell(ctx, i, j, k, 2).prims));
        out.push(...prims);
      }
  return out;
}

describe('the streamed cells (D94, D95)', () => {
  it('are made from their coordinates and the seed alone: same seed, same cell, in any order', () => {
    const a = makeGenContext('small-light', []);
    const b = makeGenContext('small-light', []);
    const other = makeGenContext('another-seed', []);
    const first = generateCell(a, 3, -2, 7, 2);
    generateCell(b, 9, 9, 9, 2);
    expect(JSON.stringify(generateCell(b, 3, -2, 7, 2))).toBe(JSON.stringify(first));
    expect(JSON.stringify(generateCell(other, 3, -2, 7, 2))).not.toBe(JSON.stringify(first));
    // A lower tier is a prefix of a higher one.
    const huge = generateCell(a, 3, -2, 7, 0).prims;
    expect(JSON.stringify(first.prims.slice(0, huge.length))).toBe(JSON.stringify(huge));
  });

  it('come in three scales: huge forms, medium kit with ribs every 30-60 m, small detail', () => {
    const ctx = makeGenContext('small-light', []);
    const count: Record<string, number> = {};
    const size: Record<string, number[]> = {};
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 4; k++)
        for (const p of generateCell(ctx, i, 0, k, 2).prims) {
          count[p.kind] = (count[p.kind] ?? 0) + 1;
          (size[p.kind] ??= []).push(p.kind === 'ring' ? p.sx * 2 : Math.max(p.sx, p.sy, p.sz));
        }
    for (const k of ['spar', 'cluster', 'truss', 'rib', 'cable', 'light', 'panel']) expect(count[k] ?? 0).toBeGreaterThan(0);
    const median = (k: string) => [...size[k]!].sort((a, b) => a - b)[Math.floor(size[k]!.length / 2)]!;
    expect(median('spar')).toBeGreaterThanOrEqual(C);
    expect(median('cluster')).toBeGreaterThan(15);
    expect(median('cluster')).toBeLessThan(65);
    expect(median('panel')).toBeGreaterThan(3);
    expect(median('panel')).toBeLessThan(13);
    // Ribs along a spar: one every 30-60 m.
    const sparRibs = generateCell(ctx, 0, 0, 0, 1).prims.filter((p) => p.kind === 'rib' && p.sy < 5);
    const byColumn = new Map<string, number[]>();
    for (const r of sparRibs) (byColumn.get(`${r.x},${r.z}`) ?? byColumn.set(`${r.x},${r.z}`, []).get(`${r.x},${r.z}`)!).push(r.y);
    for (const ys of byColumn.values()) {
      ys.sort((a, b) => a - b);
      for (let q = 1; q < ys.length; q++) {
        const gap = ys[q]! - ys[q - 1]!;
        expect(gap).toBeGreaterThanOrEqual(30 - 1e-6);
        expect(gap).toBeLessThanOrEqual(60 + 1e-6);
      }
    }
  });

  it('have no floor and no ceiling: nothing generated or hand-placed spans the space', () => {
    const ctx = makeGenContext('small-light', []);
    for (let j = -3; j <= 3; j++)
      for (const p of generateCell(ctx, 1, j, 1, 2).prims) {
        if (p.kind === 'ring') continue;
        // Girders are one cell long in one direction only; nothing is wide both ways.
        expect(Math.min(p.sx, p.sz)).toBeLessThan(C);
      }
    for (const s of superstructure.solids) expect(Math.min(s.size[0], s.size[2])).toBeLessThan(200);
    const w = makeChamber();
    expect(w.world.boundsMin.y).toBe(-Infinity);
    expect(w.world.boundsMax.y).toBe(Infinity);
    expect(worlds.chamber!.catchAltitude).toBe(-Infinity);
  });

  it('meet the density rule: something within 30 m of a cruising glider every 2 s in at least 80% of the flight volume', { timeout: 30000 }, () => {
    const m = tuning.superstructure.metric;
    // Generic structure, far from anything hand-placed.
    const generic = flightDensity(makeGenContext('small-light', []), { center: [40000, 1000, -30000], radius: 1500 }, 1200, 11);
    expect(generic.fraction).toBeGreaterThanOrEqual(m.target);
    // Another seed.
    expect(flightDensity(makeGenContext('second-seed', []), { center: [0, 0, 0], radius: 1500 }, 800, 5).fraction).toBeGreaterThanOrEqual(m.target);
    // Around the start, outside the clear lines and corridors.
    const w = makeChamber();
    const near = flightDensity(w.streamer.ctx, { center: [0, -100, -1500], radius: 1500 }, 800, 7);
    expect(near.fraction).toBeGreaterThanOrEqual(m.target);
    // Density is a tuning value: thinner structure fails the rule.
    const thin = flightDensity(makeGenContext('small-light', [], 0.3), { center: [40000, 1000, -30000], radius: 1500 }, 600, 11);
    expect(thin.fraction).toBeLessThan(generic.fraction - 0.1);
  });
});

describe('hand-placed things override the cells (D96)', () => {
  const w = makeChamber();
  const ctx = w.streamer.ctx;
  const def = superstructure;

  it('every flight line keeps its clear radius through the generated structure', { timeout: 60000 }, () => {
    for (const line of def.superstructure!.lines) {
      for (let q = 0; q + 1 < line.path.length; q++) {
        const a = new Vector3(...line.path[q]!);
        const b = new Vector3(...line.path[q + 1]!);
        const len = a.distanceTo(b);
        for (let d = 0; d <= len; d += 20) {
          const p = a.clone().lerp(b, d / len);
          let nearest = Infinity;
          for (const prim of primsNear(ctx, p, line.clearance + 50)) nearest = Math.min(nearest, primDistance(prim, p.x, p.y, p.z));
          expect(nearest, `${line.label} at ${p.toArray().map((v) => v.toFixed(0))}`).toBeGreaterThanOrEqual(line.clearance - 1e-6);
        }
      }
    }
  });

  it('a tight line is tight: something passes close along it', () => {
    const line = def.superstructure!.lines.find((l) => l.kind === 'tight')!;
    let close = 0;
    let samples = 0;
    for (let q = 0; q + 1 < line.path.length; q++) {
      const a = new Vector3(...line.path[q]!);
      const b = new Vector3(...line.path[q + 1]!);
      for (let d = 0; d <= 1; d += 0.1) {
        const p = a.clone().lerp(b, d);
        samples++;
        if (primsNear(ctx, p, 60).some((prim) => primDistance(prim, p.x, p.y, p.z) < 45)) close++;
      }
    }
    expect(close / samples).toBeGreaterThan(0.6);
  });

  it('updraft columns, rails, nodes and district solids stay clear of generated things', { timeout: 60000 }, () => {
    const keep = superstructureKeepOuts(def, w.world.districts[0]!.expanded.solids);
    for (const u of def.updrafts) {
      for (let y = u.base[1]; y < u.base[1] + u.height; y += 150) {
        const p = new Vector3(u.base[0], y, u.base[2]);
        for (const prim of primsNear(ctx, p, u.radius + 40)) expect(primDistance(prim, p.x, p.y, p.z)).toBeGreaterThanOrEqual(u.radius);
      }
    }
    for (const n of def.nodes!) {
      const p = new Vector3(...n.position);
      for (const prim of primsNear(ctx, p, 60)) expect(primDistance(prim, p.x, p.y, p.z)).toBeGreaterThan(tuning.superstructure.clearance.node - 1);
    }
    // The keep-out test itself: a prim through the perch is blocked.
    const through: Prim = { ...generateCell(ctx, 0, 0, 0, 0).prims[0]!, kind: 'mass', x: 0, y: 0, z: 240, sx: 20, sy: 20, sz: 20, yaw: 0 };
    expect(blocked(through, keep)).toBe(true);
  });

  it('the first node and a long stretch of its shaft are in plain sight from the start (D101)', () => {
    const spawn = new Vector3(...def.spawn.position).add(new Vector3(0, tuning.player.height, 0));
    const node = def.nodes![0]!;
    const core = new Vector3(node.position[0], node.position[1] + tuning.wake.coreHeight, node.position[2]);
    const hit = emptyRayHit();
    for (const target of [core, core.clone().setY(core.y + 200), core.clone().setY(core.y + 450), core.clone().setY(core.y + 650)]) {
      const length = spawn.distanceTo(target);
      for (let d = 0; d <= length; d += 150) w.streamer.buildAround(spawn.clone().lerp(target, d / length), 200);
      const from = w.origin.toLocal(spawn, new Vector3());
      const dir = target.clone().sub(spawn).normalize();
      const blocker = w.world.statics.raycast(from, dir, length - 4, hit);
      expect(blocker, `sightline to y ${target.y.toFixed(0)}`).toBeNull();
    }
    // The shaft never gets thinner on screen than its minimum angle: at 2 km it is meters wide.
    expect(2 * Math.max(tuning.wake.shaft.radius, 2000 * tuning.wake.shaft.minAngle)).toBeGreaterThanOrEqual(12);
  });
});

describe('streaming collision (D94)', () => {
  it('collides with generated structure 20 km out, through the floating origin, and drops what it left', () => {
    const w = makeChamber();
    const far = new Vector3(20000, 0, -20000);
    // Find a spar near there and glide straight at it.
    const ctx = w.streamer.ctx;
    let spar: Prim | null = null;
    for (let r = 0; r < 6 && !spar; r++)
      for (let i = -r; i <= r && !spar; i++)
        for (let k = -r; k <= r && !spar; k++)
          spar = generateCell(ctx, Math.floor(far.x / C) + i, 0, Math.floor(far.z / C) + k, 0).prims.find((p) => p.kind === 'spar') ?? null;
    expect(spar).not.toBeNull();
    const s = spar!;
    const start = new Vector3(s.x, s.y, s.z + s.sz / 2 + 90);
    w.player.startGlide(start, tuning.glide.cruiseSpeed, 0, 0);
    w.origin.update(w.player.position);
    expect(w.origin.rebaseCount).toBeGreaterThan(0);
    let inside = false;
    w.run(8, () => {
      const a = w.abs();
      if (Math.abs(a.x - s.x) < s.sx / 2 - 0.5 && Math.abs(a.z - s.z) < s.sz / 2 - 0.5 && Math.abs(a.y - s.y) < s.sy / 2) inside = true;
      return false;
    });
    expect(inside).toBe(false);
    // It hit the spar's face and slid or dropped: it never reached the far side.
    expect(w.abs().z).toBeGreaterThan(s.z - s.sz / 2);
    expect(w.streamer.collisionCells).toBeGreaterThan(0);
    expect(w.streamer.collisionCells).toBeLessThan(80);
    // Fly on 5 km: the old cells' collision is dropped.
    w.player.startGlide(new Vector3(25000, 0, -20000), tuning.glide.cruiseSpeed, 0);
    w.origin.update(w.player.position);
    w.run(0.5);
    expect(w.streamer.collisionCells).toBeLessThan(80);
  });

  it('the visuals draw cells within the huge radius only, in a handful of draw calls, and follow the camera', () => {
    const w = makeChamber();
    const visuals = new SuperstructureVisuals(w.scene, w.streamer, w.origin, { palette: superstructure.palette, applyWake: (m) => m, quality: 'medium' });
    const t0 = performance.now();
    visuals.prime(w.player.position);
    const primeMs = performance.now() - t0;
    expect(primeMs).toBeLessThan(4000);
    const r = tuning.superstructure.radii.medium;
    const expected = (4 / 3) * Math.PI * ((r.huge + C) / C) ** 3;
    expect(visuals.cellCount).toBeGreaterThan(expected * 0.5);
    expect(visuals.cellCount).toBeLessThan(expected * 1.5);
    const meshes = w.scene.children.filter((o) => o.name.startsWith('superstructure:') && o.visible);
    expect(meshes.length).toBeLessThanOrEqual(10);
    expect(visuals.instanceCount).toBeGreaterThan(10000);
    // 6 km on, everything shown is new and still within range.
    const cam = new Vector3(6000, 0, 0);
    w.origin.update(w.origin.toLocal(cam, new Vector3()));
    const local = w.origin.toLocal(cam, new Vector3());
    for (let f = 0; f < 400; f++) visuals.update(local);
    expect(visuals.cellCount).toBeGreaterThan(expected * 0.5);
    expect(visuals.cellCount).toBeLessThan(expected * 1.5);
    expect(w.streamer.content.has(cellKey(0, 0, 0))).toBe(false);
  });
});

describe('the deep draft (D99)', () => {
  it('lifts a falling wanderer back up to their last safe height, with no fade and no teleport', () => {
    const w = makeChamber();
    const top = worlds.chamber!.deepDraft!;
    w.player.teleport(new Vector3(40, top + 150, -300), 0);
    w.player.state = 'falling';
    w.origin.update(w.player.position);
    let lowest = Infinity;
    const back = w.run(90, () => {
      lowest = Math.min(lowest, w.abs().y);
      return w.abs().y >= w.player.lastSafe.y;
    });
    expect(back).toBe(true);
    expect(w.player.catchCount).toBe(0);
    expect(lowest).toBeLessThan(top);
    expect(lowest).toBeGreaterThan(top - 300);
  });

  it('a glider diving into it is turned round too', () => {
    const w = makeChamber();
    const top = worlds.chamber!.deepDraft!;
    w.player.startGlide(new Vector3(0, top + 60, -600), 50, 0, -0.6);
    w.origin.update(w.player.position);
    expect(w.run(90, () => w.abs().y >= w.player.lastSafe.y)).toBe(true);
    expect(w.player.catchCount).toBe(0);
  });

  it('caught under something and not rising, it falls back to the fade catch', () => {
    const lid = defineDistrict({
      ...superstructure,
      id: 'lid-test',
      // Too wide to glide out from under before the draft gives up.
      solids: [{ center: [0, -1240, 0], size: [3000, 10, 3000], material: 'dark' }],
      nodes: [],
      updrafts: [],
      rails: [],
      movers: [],
      superstructure: { ...superstructure.superstructure!, lines: [], clear: [] },
    } satisfies DistrictDef);
    const w = makeChamber({ id: 'lid', districts: [lid], spawn: lid.spawn, catchAltitude: -Infinity, deepDraft: -1200 });
    w.player.teleport(new Vector3(0, -1300, 0), 0);
    w.player.state = 'falling';
    w.origin.update(w.player.position);
    expect(w.run(40, () => w.player.catchCount > 0)).toBe(true);
  });
});

describe('node beacons (D101)', () => {
  it('reach further: Interact works from several meters away', () => {
    const field = new WakeField({ nodes: superstructure.nodes! });
    const hold = new NodeInteraction(field);
    const n = superstructure.nodes![0]!;
    const at = new Vector3(n.position[0] + 5, n.position[1], n.position[2]);
    let woke = null;
    for (let t = 0; t < 2 && !woke; t += 1 / 120) woke = hold.update(1 / 120, t, at, true, true);
    expect(woke).not.toBeNull();
  });

  it('strips converge on each node from all round', () => {
    for (const n of superstructure.nodes!) {
      const rays = guideRays(n);
      expect(rays.length).toBe(n.guides!.count);
      const core = new Vector3(n.position[0], n.position[1] + tuning.wake.coreHeight, n.position[2]);
      const yaws = rays.map((r) => {
        expect(new Vector3(...r.to).distanceTo(core)).toBeGreaterThan(new Vector3(...r.from).distanceTo(core));
        return Math.atan2(r.dir[0], r.dir[2]);
      });
      // Spread round the node: no half-circle is empty.
      const sorted = yaws.map((y) => (y + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
      const gaps = sorted.map((y, q) => (q === 0 ? y + Math.PI * 2 - sorted[sorted.length - 1]! : y - sorted[q - 1]!));
      expect(Math.max(...gaps)).toBeLessThan(Math.PI);
    }
  });
});
