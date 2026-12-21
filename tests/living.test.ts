import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { worlds } from '../src/data/worlds';
import { TRAFFIC_ROUTES } from '../src/data/city/traffic';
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
import { ScriptedInput } from './helpers';

/**
 * Glide Trials T3, the living city (trials doc, The living city; Build plan T3), headless on the real
 * city world: traffic lanes, rail loops, elevators, moving rings, people, signs and ambient things,
 * and their budgets.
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
