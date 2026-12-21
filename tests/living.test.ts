import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { worlds } from '../src/data/worlds';
import { TRAFFIC_ROUTES } from '../src/data/city/traffic';
import { RAIL_ROUTES } from '../src/data/city/rails';
import { cityLandmarks } from '../src/city/landmarks';
import { Player } from '../src/player/player';
import type { ViewInfo } from '../src/player/player';
import { tuning } from '../src/tuning';
import { applyProfile } from '../src/trials/profile';
import { TrialsMode } from '../src/trials/trials';
import { cityLiving } from '../src/living/layout';
import { pathClear } from '../src/living/paths';
import { Vehicle } from '../src/living/traffic';
import { TrafficVisuals } from '../src/living/trafficVisuals';
import { emptyRayHit } from '../src/world/collision';
import { buildWorld } from '../src/world/world';
import { TrainCar } from '../src/world/train';
import { ScriptedInput } from './helpers';

/**
 * Glide Trials T3, the living city (trials doc, The living city; Build plan T3), headless on the real
 * city world: traffic lanes, rail loops and trains, moving rings and ambient things (elevators and
 * platform carry are dropped, D151), and their budgets.
 */

const L = tuning.trials.living;
const DT = 1 / tuning.sim.hz;

function makeCity(seed = 'small-light') {
  applyProfile(tuning, tuning.trials.overrides, 'tuning');
  const def = worlds.trials!;
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const world = buildWorld(def, origin, new Rng(seed), seed);
  scene.add(world.colliderAnchor);
  /** The districts' own towables (train cars); living bodies are offered after them. */
  const fixed = world.towables.length;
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
  const trials = new TrialsMode(def.trials!, { scene, origin, player, avatar: { setGlow: () => undefined }, carriers: world.carriers, onRestart: () => undefined });
  const input = new ScriptedInput();
  const view: ViewInfo = { yaw: 0, forward: new Vector3(0, 0, -1) };
  /** One fixed step as main.ts runs it. */
  const step = () => {
    world.fixedUpdate(DT, player.position);
    world.superstructure?.update(player.position);
    trials.beforeStep(DT, input);
    player.fixedUpdate(DT, input, view);
    trials.afterStep(DT);
    origin.update(player.position);
  };
  return { world, origin, player, trials, input, view, step, scene, fixed, local: (v: Vector3) => origin.toLocal(v, new Vector3()) };
}

describe('traffic (trials doc, The living city: Traffic)', () => {
  const layout = cityLiving();

  it('has 12 lanes in the Boulevards, every route flown both ways, at 15 to 40 m/s, clear of structure', () => {
    expect(layout.lanes).toHaveLength(12);
    expect(TRAFFIC_ROUTES).toHaveLength(6);
    for (const lane of layout.lanes) {
      for (const p of lane.points) {
        expect(p[1]).toBeGreaterThanOrEqual(-400);
        expect(p[1]).toBeLessThanOrEqual(600);
      }
      expect(lane.speed).toBeGreaterThanOrEqual(15);
      expect(lane.speed).toBeLessThanOrEqual(40);
      expect(pathClear(lane.points, L.traffic.clearGap - 0.5, true, 20)).toBe(true);
    }
    // The two lanes of a route run opposite ways along the same streets.
    const h = makeCity();
    const lanes = h.world.living!.traffic.lanes;
    for (const r of TRAFFIC_ROUTES) {
      const [a, b] = lanes.filter((l) => l.def.route === r.id);
      const pa = new Vector3();
      const ta = new Vector3();
      const pb = new Vector3();
      const tb = new Vector3();
      a!.loop.sample(a!.loop.length * 0.13, pa, ta);
      // The nearest point of the other lane.
      let best = Infinity;
      let dot = 0;
      for (let s = 0; s < b!.loop.length; s += 4) {
        b!.loop.sample(s, pb, tb);
        const d = pb.distanceTo(pa);
        if (d < best) {
          best = d;
          dot = ta.dot(tb);
        }
      }
      expect(best).toBeLessThan(2 * L.traffic.laneOffset + 2);
      expect(dot).toBeLessThan(-0.9);
    }
  });

  it('pods, buses, cargo haulers and drones move with time alone, from the first second', () => {
    const h = makeCity();
    const t = h.world.living!.traffic;
    const types = new Set(t.vehicles.map((v) => v.type));
    expect([...types].sort()).toEqual(['bus', 'cargo', 'drone', 'pod']);
    const v = t.vehicles[37]!;
    const a = v.center(new Vector3());
    for (let k = 0; k < tuning.sim.hz; k++) h.world.fixedUpdate(DT);
    const b = v.center(new Vector3());
    expect(a.distanceTo(b)).toBeGreaterThan(v.lane.def.speed * 0.95);
    expect(a.distanceTo(b)).toBeLessThan(v.lane.def.speed * 1.05);
    // The same time gives the same place, whoever is watching.
    const p = new Vector3();
    const d = new Vector3();
    v.poseAt(1, p, d);
    expect(p.distanceTo(b)).toBeLessThan(1e-3);
  });

  it('at most 1500 vehicles are drawn, nearest first: bodies within 600 m, light streaks beyond', () => {
    const h = makeCity();
    const visuals = new TrafficVisuals(h.scene, h.world.living!.traffic, h.origin);
    const t = h.world.living!.traffic;
    for (const at of [new Vector3(0, 100, 0), new Vector3(-800, 40, -900), new Vector3(1500, 300, 1500), new Vector3(0, 2300, 0)]) {
      h.origin.update(h.local(at));
      visuals.update(h.local(at), 0);
      expect(visuals.drawn).toBeLessThanOrEqual(L.traffic.maxDrawn);
      const inRange = t.vehicles.filter((v) => v.center(new Vector3()).distanceTo(at) <= L.traffic.drawRange).length;
      expect(visuals.drawn).toBe(Math.min(inRange, L.traffic.maxDrawn));
      const near = t.vehicles.filter((v) => v.center(new Vector3()).distanceTo(at) <= L.traffic.streakFrom).length;
      expect(visuals.drawnNear).toBe(Math.min(near, visuals.drawn));
    }
    // With the budget below the vehicles in range, the farthest are the ones left out.
    const keep = L.traffic.maxDrawn;
    L.traffic.maxDrawn = 50;
    try {
      const at = new Vector3(-800, 40, -900);
      h.origin.update(h.local(at));
      visuals.update(h.local(at), 0);
      expect(visuals.drawn).toBe(50);
      const d = t.vehicles.map((v) => v.center(new Vector3()).distanceTo(at)).sort((a, b) => a - b);
      expect(visuals.drawnNear).toBe(d.slice(0, 50).filter((x) => x <= L.traffic.streakFrom).length);
    } finally {
      L.traffic.maxDrawn = keep;
    }
  });

  it('vehicles do not collide with the wanderer', () => {
    const h = makeCity();
    const v = h.world.living!.traffic.vehicles[5]!;
    const c = h.local(v.center(new Vector3()));
    h.world.superstructure!.buildAround(v.center(new Vector3()), 2);
    const hit = emptyRayHit();
    const from = c.clone().add(new Vector3(0, 0, -30));
    const ray = h.world.collider.raycast(from, new Vector3(0, 0, 1), 60, hit);
    expect(ray === null || ray.distance > 31).toBe(true);
  });

  it('the rope ties onto a vehicle for a tow, and letting go slings the wanderer on', () => {
    const h = makeCity();
    const living = h.world.living!;
    // A pod on the core lane, with the wanderer gliding 25 m beside and 10 m above it.
    const v = living.traffic.vehicles.find((x) => x.type === 'bus' && x.lane.def.route === 'lane-core')!;
    const c = v.center(new Vector3());
    const dir = v.heading(new Vector3());
    const side = new Vector3(dir.z, 0, -dir.x).normalize();
    const start = c.clone().addScaledVector(side, 25).add(new Vector3(0, 10, 0));
    h.player.startGlide(start, v.lane.def.speed, Math.atan2(-dir.x, -dir.z));
    h.origin.update(h.player.position);
    h.world.superstructure!.update(h.player.position, Infinity);
    h.world.fixedUpdate(0, h.player.position);
    living.offerTowables(h.world.towables, h.fixed, h.player.position, true);
    expect(h.world.towables).toContain(v);
    h.input.hold('grapple');
    let tied = false;
    for (let k = 0; k < 120 && !tied; k++) {
      const eye = h.player.position.clone().add(new Vector3(0, tuning.grapple.handHeight, 0));
      h.view.forward.copy(v.getPoint(new Vector3())).sub(eye).normalize();
      h.step();
      tied = h.player.tow?.target === v;
    }
    expect(tied).toBe(true);
    for (let k = 0; k < tuning.sim.hz * 2; k++) h.step();
    expect(h.player.tow?.target).toBe(v);
    // Towed along with it.
    expect(h.player.velocity.dot(dir)).toBeGreaterThan(v.lane.def.speed * 0.6);
    h.input.hold('grapple', false);
    h.step();
    expect(h.player.tow).toBeNull();
    expect(h.player.speed).toBeGreaterThan(tuning.glide.minSpeed);
  });

  it('a vehicle passing within 10 m is a near miss (once); one passing 15 m off is not', () => {
    for (const [off, want] of [
      [6, 1],
      [15, 0],
    ] as const) {
      const h = makeCity();
      const living = h.world.living!;
      const v = living.traffic.vehicles.find((x) => x.type === 'pod' && x.lane.def.route === 'lane-core')!;
      // Where the pod will be in 3 s, beside its path; the wanderer hangs there (slow fall).
      const p = new Vector3();
      const d = new Vector3();
      v.poseAt(3, p, d);
      const side = new Vector3(d.z, 0, -d.x).normalize();
      const at = p.clone().addScaledVector(side, off + v.hitRadius);
      h.player.teleport(at, 0);
      h.player.state = 'falling';
      h.origin.update(h.player.position);
      living.offerTowables(h.world.towables, h.fixed, h.player.position, true);
      let misses = 0;
      for (let k = 0; k < tuning.sim.hz * 5; k++) {
        h.world.fixedUpdate(DT, h.player.position);
        // Hold the wanderer in place: only the vehicle moves.
        h.player.teleport(at, 0);
        h.player.velocity.set(0, 0, 0);
        if (living.nearMiss(h.player.position, h.player.velocity) > 0) misses++;
      }
      expect(misses).toBe(want);
    }
  });

  it('every vehicle is a grapple body and a carrier', () => {
    const h = makeCity();
    for (const v of h.world.living!.traffic.vehicles.slice(0, 50)) {
      expect(v).toBeInstanceOf(Vehicle);
      expect(h.world.carriers).toContain(v);
    }
  });
});

describe('trains (trials doc, The living city: Trains; D152)', () => {
  it('six maglev loops with four trains each, on the rail system, moving from the first second', () => {
    const h = makeCity();
    expect(cityLiving().rails).toHaveLength(RAIL_ROUTES.length);
    expect(RAIL_ROUTES).toHaveLength(6);
    expect(h.world.trains).toHaveLength(6 * L.rails.trains);
    for (const t of h.world.trains) expect(t.cars).toHaveLength(L.rails.cars);
    const before = h.world.trains.map((t) => t.cars[0]!.center(new Vector3()));
    for (let q = 0; q < tuning.sim.hz; q++) h.world.fixedUpdate(DT);
    h.world.trains.forEach((t, q) => expect(t.cars[0]!.center(new Vector3()).distanceTo(before[q]!)).toBeGreaterThan(15));
  });

  it('two loops run through Central Station on its girders at 50 m and 120 m', () => {
    const st = cityLandmarks().list.find((l) => l.id === 'station')!;
    for (const id of ['rail-station-low', 'rail-station-high']) {
      const rail = cityLiving().rails.find((r) => r.id === id)!;
      // The loop passes the station block on both sides.
      const passing = rail.points.filter((p) => Math.abs(p[0] - st.center[0]) < 100);
      expect(passing.some((p) => p[2] < st.center[2])).toBe(true);
      expect(passing.some((p) => p[2] > st.center[2])).toBe(true);
    }
    expect(cityLiving().rails.find((r) => r.id === 'rail-station-low')!.points[0]![1]).toBeCloseTo(50.6, 3);
    expect(cityLiving().rails.find((r) => r.id === 'rail-station-high')!.points[0]![1]).toBeCloseTo(120.6, 3);
  });

  it('every car is a grapple target and a carrier', () => {
    const h = makeCity();
    const cars = h.world.trains.flatMap((t) => t.cars);
    expect(cars).toHaveLength(6 * L.rails.trains * L.rails.cars);
    for (const c of cars) {
      expect(c).toBeInstanceOf(TrainCar);
      expect(h.world.towables).toContain(c);
      expect(h.world.carriers).toContain(c);
    }
  });
});

describe('moving rings (trials doc, Rings: Moving; D153)', () => {
  it('24 moving rings ride drones and train cars, with stable ids', () => {
    const h = makeCity();
    const moving = h.trials.rings.rings.filter((r) => r.def.type === 'moving');
    expect(moving).toHaveLength(24);
    expect(moving.filter((r) => r.mover instanceof Vehicle)).toHaveLength(12);
    expect(moving.filter((r) => r.mover instanceof TrainCar)).toHaveLength(12);
    expect(moving.map((r) => r.def.id)).toContain('rail-sky-a-r1');
    expect(moving.map((r) => r.def.id)).toContain('lane-drones-a-r1');
  });

  for (const seed of ['small-light', 'second-seed', 'third']) {
    it(`each moving ring's disc stays clear of all structure along its carrier's whole loop (seed ${seed})`, { timeout: 600000 }, () => {
      const h = makeCity(seed);
      const st = h.world.superstructure!;
      const hit = emptyRayHit();
      const gap = tuning.trials.rings.moving.radius + L.ringMargin;
      const moving = h.trials.rings.rings.filter((r) => r.def.type === 'moving');
      const c = new Vector3();
      const n = new Vector3();
      const u = new Vector3();
      const w = new Vector3();
      const dir = new Vector3();
      for (const r of moving) {
        const lane = r.mover instanceof Vehicle ? r.mover.lane.loop : (r.mover as TrainCar).train.rail;
        const speed = r.mover instanceof Vehicle ? r.mover.lane.def.speed : (r.mover as TrainCar).train.speed;
        // One whole lap, sampled every 40 m of travel.
        const dt = 40 / speed;
        let prev: Vector3 | null = null;
        for (let t = 0; t < lane.length / speed; t += dt) {
          if (r.mover instanceof Vehicle) {
            r.mover.poseAt(t, c, n);
          } else {
            const car = r.mover as TrainCar;
            const keep = car.train.distance;
            car.train.distance = (keep + speed * t) % lane.length;
            car.center(c);
            car.heading(n);
            car.train.distance = keep;
          }
          c.add(new Vector3(...r.def.position));
          if (!prev || prev.distanceTo(c) > 60) {
            st.buildAround(c, 120);
            prev = c.clone();
          }
          u.crossVectors(n, new Vector3(0, 1, 0)).normalize();
          w.crossVectors(n, u);
          for (let k = 0; k < 8; k++) {
            const a = (Math.PI / 4) * k;
            dir.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
            const blocked = h.world.statics.raycast(h.local(c), dir, gap, hit);
            expect(blocked, `${r.def.id} at ${t.toFixed(0)} s, ray ${k}`).toBeNull();
          }
        }
      }
    });
  }

  it('a moving ring is taken at speed, chasing it or meeting it head on', () => {
    for (const id of ['lane-drones-a-r1', 'rail-sky-a-r1']) {
      for (const side of [1, -1] as const) {
        const h = makeCity();
        h.trials.run.start();
        const ring = h.trials.rings.rings.find((r) => r.def.id === id)!;
        // Aim where the ring will be in a second, from 60 m behind (or ahead) of that point.
        h.world.fixedUpdate(DT);
        const c = ring.mover!.center(new Vector3()).add(new Vector3(...ring.def.position));
        const head = ring.mover!.heading(new Vector3());
        const v = ring.mover instanceof Vehicle ? ring.mover.lane.def.speed : (ring.mover as TrainCar).train.speed;
        const meet = c.clone().addScaledVector(head, v);
        const speed = 60 + (side > 0 ? v : -v);
        const dir = head.clone().multiplyScalar(side);
        const start = meet.clone().addScaledVector(dir, -speed * 1);
        start.y -= tuning.player.height / 2;
        h.player.startGlide(start, Math.abs(speed), Math.atan2(-dir.x, -dir.z), Math.asin(Math.max(-1, Math.min(1, dir.y))));
        h.origin.update(h.player.position);
        h.world.superstructure!.update(h.player.position, Infinity);
        for (let q = 0; q < 3 * tuning.sim.hz && !h.trials.run.collected.has(id); q++) h.step();
        expect(h.trials.run.collected.has(id), `${id} side ${side}`).toBe(true);
      }
    }
  });
});

describe('ambient (trials doc, The living city: Ambient; D155)', () => {
  it('steam vents in the Underhive: small updrafts, each over a grate on a tower wall', () => {
    const v = L.vents;
    const vents = cityLiving().vents;
    expect(vents.length).toBeGreaterThanOrEqual(v.count * 0.75);
    const h = makeCity();
    for (const { updraft, grate } of vents) {
      expect(updraft.base[1]).toBeGreaterThanOrEqual(v.band[0]);
      expect(updraft.base[1]).toBeLessThanOrEqual(v.band[1]);
      // Small: weaker than an elevator shaft's +12 m/s in the doc.
      expect(updraft.speed).toBeLessThan(12);
      expect(h.world.updrafts.defs).toContainEqual(updraft);
      // The grate sits right under the column's base.
      expect(grate.y1).toBeCloseTo(updraft.base[1], 6);
      // Something solid under the column: a ray down from just above the grate hits it.
      const from = h.local(new Vector3(updraft.base[0], updraft.base[1] + 1, updraft.base[2]));
      h.world.superstructure!.buildAround(new Vector3(...updraft.base), 60);
      const hit = h.world.statics.raycast(from, new Vector3(0, -1, 0), 3, emptyRayHit());
      expect(hit, `vent at ${updraft.base.map(Math.round).join(', ')}`).not.toBeNull();
    }
  });

  it('ad blimps drift round avenue loops high in the city, from the first second', () => {
    const h = makeCity();
    const B = h.world.living!.blimps;
    expect(B.loops).toHaveLength(6);
    const a = new Vector3();
    const b = new Vector3();
    const d = new Vector3();
    for (let i = 0; i < B.loops.length; i++) {
      B.poseAt(i, 0, a, d);
      B.poseAt(i, 1, b, d);
      expect(a.distanceTo(b)).toBeCloseTo(L.blimps.speed, 0);
      expect(a.y).toBeGreaterThan(1400);
      // Clear of structure all the way round (the layout raises them until it is).
      expect(pathClear(cityLiving().blimps[i]!.points, Math.max(L.blimps.size[0], L.blimps.size[1]) / 2 + L.blimps.gap, true)).toBe(true);
    }
  });
});
