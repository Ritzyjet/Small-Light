import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { foundry } from '../src/data/districts/foundry';
import { FOUNDRY, HALL } from '../src/data/layout';
import { worlds } from '../src/data/worlds';
import { Player } from '../src/player/player';
import type { ViewInfo } from '../src/player/player';
import { placeMarks } from '../src/trail/chalk';
import { tuning } from '../src/tuning';
import { WakeField } from '../src/wake/wakeField';
import type { BomberHull } from '../src/world/bomberLine';
import { Doors } from '../src/world/doors';
import { emptyRayHit } from '../src/world/collision';
import { carryOnPlatform } from '../src/world/platforms';
import { buildWorld, districtAt } from '../src/world/world';
import { ScriptedInput } from './helpers';

/** M4: the whole well, headless, with the real wanderer, platforms that carry and furnaces that wake. */
function makeWell(seed = 'small-light') {
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const def = worlds.well!;
  const world = buildWorld(def, origin, new Rng(seed));
  scene.add(world.colliderAnchor);
  const nodeDistrict = new Map(def.districts.flatMap((d, i) => (d.nodes ?? []).map((n) => [n.id, i + 1] as const)));
  const wake = new WakeField({ nodes: def.districts.flatMap((d) => d.nodes ?? []) }, (id) => nodeDistrict.get(id) ?? 0);
  const player = new Player(
    {
      collision: world.collider,
      updrafts: world.updrafts,
      towables: world.towables,
      origin,
      catchAltitude: def.catchAltitude,
      boundsMin: world.boundsMin,
      boundsMax: world.boundsMax,
    },
    new Vector3(...foundry.spawn.position),
    Math.PI / 2,
  );
  origin.onRebase((s) => player.onRebase(s));
  const input = new ScriptedInput();
  const view: ViewInfo = { yaw: Math.PI / 2, forward: new Vector3(-1, 0, 0) };
  const dt = 1 / tuning.sim.hz;
  const doors = new Doors(
    def.districts.flatMap((d) => d.doors ?? []),
    (id) => world.openDoor(id),
  );
  let time = 0;
  const w = {
    world,
    wake,
    player,
    input,
    view,
    doors,
    origin,
    dt,
    get time() {
      return time;
    },
    abs: () => player.absolute(),
    /** The game's fixed step, in the game's order (main.ts). */
    run(seconds: number, until?: () => boolean, each?: () => void) {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) {
        time += dt;
        world.fixedUpdate(dt);
        world.updrafts.gate(wake, time, dt);
        carryOnPlatform(world.collider, player.position, player.state === 'grounded');
        player.fixedUpdate(dt, input, view);
        origin.update(player.position);
        doors.fixedUpdate(dt, player.absolute());
        wake.update(time, player.absolute(), dt);
        each?.();
        if (until?.()) return true;
      }
      return false;
    },
    face(dir: Vector3) {
      view.forward.copy(dir).normalize();
      view.yaw = Math.atan2(-dir.x, -dir.z);
    },
    /** Walks toward an absolute point (on the level), until within `near` m or `timeout` s. */
    walkTo(target: Vector3, timeout = 60, near = 1.5) {
      input.move.set(0, 1);
      input.hold('stride');
      const ok = w.run(timeout, () => Math.hypot(w.abs().x - target.x, w.abs().z - target.z) < near, () => w.face(target.clone().sub(w.abs()).setY(0)));
      input.move.set(0, 0);
      input.hold('stride', false);
      return ok;
    },
  };
  return w;
}

const F = FOUNDRY.floor;
const line = () => makeWell().world.bomberLines[0]!;

describe('the bomber line (GDD 6 D2)', () => {
  it('loops forever: hulls keep coming, a fixed interval apart, and every cycle repeats exactly (M4 acceptance)', () => {
    const l = line();
    const a = new Vector3();
    const b = new Vector3();
    const f = new Vector3();
    const v = new Vector3();
    for (const t of [0, 37.3, 1000, 123456.7]) {
      for (const h of l.hulls) {
        const pa = h.state(t, a, f, v);
        const pb = h.state(t + l.period, b, f, v);
        expect(pb).toBe(pa);
        expect(b.distanceTo(a)).toBeLessThan(1e-6);
      }
      // Most of the line is always on the rail; a new hull leaves the housing every interval.
      const onRail = l.hulls.filter((h) => h.phase(t) === 'rail').length;
      expect(onRail).toBeGreaterThanOrEqual(Math.floor(l.travelTime / l.def.interval));
    }
    const emerging = l.hulls.map((h) => l.hullClock(h.index, 0)).sort((x, y) => x - y);
    emerging.slice(1).forEach((c, i) => expect(c - emerging[i]!).toBeCloseTo(l.def.interval, 6));
  });

  it('hulls ride from the housing, through both bulkheads, part the vast doors, and fall away into the void', () => {
    const l = line();
    const h = l.hulls[0]!;
    const p = new Vector3();
    const f = new Vector3();
    const v = new Vector3();
    const doorX = l.def.doors!.center[0];
    let opened = 0;
    let closedBetween = false;
    let lowest = Infinity;
    for (let t = 0; t < l.period; t += 0.25) {
      const phase = h.state(t, p, f, v);
      if (phase === 'rail' && Math.abs(p.x - doorX) < 2) opened = Math.max(opened, l.doorOpenness(t));
      if (phase === 'falling') lowest = Math.min(lowest, p.y);
      if (l.doorOpenness(t) < 0.01) closedBetween = true;
    }
    // Fully open as each hull passes through the wall, and shut again between hulls.
    expect(opened).toBeGreaterThan(0.99);
    expect(closedBetween).toBe(true);
    // Out of sight: well below where the soft catch takes the wanderer.
    expect(lowest).toBeLessThan(foundry.catchAltitude - 200);
    // While on the rail, it never touches the walls, frames or bulkheads (they are open down the middle).
    const w = makeWell();
    const ray = emptyRayHit();
    for (let t = l.def.housing / l.def.speed; t < l.travelTime; t += 1) {
      h.state(t, p, f, v);
      const local = p.clone().sub(w.origin.offset);
      const side = new Vector3(-f.z, 0, f.x).normalize();
      // Along each wing, out to the tips.
      for (const s of [-1, 1]) expect(w.world.collision.raycast(local, side.clone().multiplyScalar(s), tuning.foundry.bomber.span / 2, ray), `t ${t}`).toBeNull();
    }
  });

  it('a hull can be grappled only outside the housing and on the rail, and lets the rope go at the end', () => {
    const l = line();
    const h = l.hulls[0]!;
    l.time = 0;
    expect(h.canHold()).toBe(false);
    l.time = (l.def.housing + 10) / l.def.speed;
    expect(h.canHold()).toBe(true);
    l.time = l.travelTime + 0.5;
    expect(h.canHold()).toBe(false);
  });

  it('the first train tow: from the perch, dive at a passing hull, ride the climbing line and let go toward the exit ledge', () => {
    const w = makeWell();
    const l = w.world.bomberLines[0]!;
    // Start gliding beside the line, level with a hull just past bulkhead 2.
    const h = l.hulls[0]!;
    const atDistance = 1290; // past bulkhead 2, where the rail starts to climb
    l.time = atDistance / l.def.speed;
    const p = h.getPoint(new Vector3()).add(w.origin.offset);
    w.player.startGlide(p.clone().add(new Vector3(0, 20, 60)), tuning.glide.cruiseSpeed, Math.PI / 2);
    // Aim at the hull and hold the rope.
    const aim = () => {
      const q = h.getPoint(new Vector3()).add(w.origin.offset);
      w.face(q.sub(w.abs().add(new Vector3(0, tuning.grapple.handHeight, 0))));
    };
    aim();
    w.input.hold('grapple');
    expect(w.run(2, () => w.player.state === 'towed', aim)).toBe(true);
    expect((w.player.tow!.target as BomberHull).id).toBe(h.id);
    // Ride up the line; it lets go by itself as the hull leaves the rail.
    let top = -Infinity;
    w.run(60, () => w.player.state !== 'towed', () => (top = Math.max(top, w.abs().y)));
    expect(w.player.state).not.toBe('towed');
    // The climb carried the wanderer far above anything a furnace column reaches.
    expect(top).toBeGreaterThan(80);
    w.input.hold('grapple', false);
  });
});

describe('the furnaces (GDD 7: a valve starts updrafts)', () => {
  it('are still until the valve wakes, then come up to strength as its wave arrives', () => {
    const w = makeWell();
    const furnace = foundry.updrafts[0]!;
    const core = new Vector3(furnace.base[0], furnace.base[1] + 100, furnace.base[2]);
    const local = () => core.clone().sub(w.origin.offset);
    w.run(1);
    expect(w.world.updrafts.sample(local())).toBe(0);
    w.wake.activate('foundry-valve', w.time);
    // The wave travels about 190 m at 80 m/s before it reaches the furnace, then the heat builds.
    w.run(1);
    expect(w.world.updrafts.sample(local())).toBeLessThan(1);
    w.run(12);
    expect(w.world.updrafts.sample(local())).toBeGreaterThan(furnace.speed * 0.95);
  });

  it('lift a glider above the ledge at bulkhead 2, but never high enough to glide on to the exit', () => {
    const w = makeWell();
    w.wake.activate('foundry-valve', w.time, true);
    w.run(15);
    const sink = tuning.glide.cruiseSinkRate;
    const exit = new Vector3(FOUNDRY.west + 20, 40, FOUNDRY.south - 20);
    for (const u of foundry.updrafts) {
      // The column's ceiling: where its core lift no longer beats a cruising glider's sink.
      let ceiling = u.base[1];
      for (let y = u.base[1]; y < u.base[1] + u.height; y += 0.5) {
        if (w.world.updrafts.sample(new Vector3(u.base[0], y, u.base[2]).sub(w.origin.offset)) > sink) ceiling = y;
      }
      // Above the perch (10 m) with room for a short glide to the ledge...
      expect(ceiling).toBeGreaterThan(18);
      // ...but a straight cruise glide from it falls well short of the exit ledge (the tow is the way).
      const ratio = tuning.glide.cruiseSpeed / sink;
      expect(ceiling - Math.hypot(exit.x - u.base[0], exit.z - u.base[2]) / ratio).toBeLessThan(exit.y - 20);
    }
  });

  it('a glider in a woken column climbs; in a cold one it sinks', () => {
    for (const awake of [false, true]) {
      const w = makeWell();
      if (awake) w.wake.activate('foundry-valve', w.time, true);
      w.run(15);
      const [fx, fy, fz] = foundry.updrafts[0]!.base;
      w.player.startGlide(new Vector3(fx, fy + 150, fz + 10), tuning.glide.cruiseSpeed, 0);
      const y0 = w.abs().y;
      w.run(2);
      if (awake) expect(w.abs().y).toBeGreaterThan(y0 + 20);
      else expect(w.abs().y).toBeLessThan(y0);
    }
  });
});

describe('moving platforms (GDD 6 D2)', () => {
  it('the shuttle carries the wanderer across the gap between the gantries', () => {
    const w = makeWell();
    const shuttle = w.world.platforms.find((p) => p.id === 'bay1-shuttle')!;
    // Wait for it at the east gantry's end, then step on.
    w.player.teleport(new Vector3(-175, 0, FOUNDRY.south - 4), Math.PI / 2);
    w.run(40, () => shuttle.center.x > -186 && shuttle.previous.x === shuttle.center.x);
    w.walkTo(new Vector3(-185, 0, FOUNDRY.south - 4), 5, 1);
    expect(w.player.state).toBe('grounded');
    // Ride: it carries the wanderer west, and they stay on it.
    w.run(25, () => shuttle.center.x < -244.5);
    expect(w.abs().x).toBeLessThan(-235);
    expect(w.abs().y).toBeCloseTo(0, 0);
    expect(w.player.state).toBe('grounded');
    // Step off onto the second gantry.
    expect(w.walkTo(new Vector3(-262, 0, FOUNDRY.south - 4), 8)).toBe(true);
    expect(w.abs().y).toBeCloseTo(0, 0);
  });

  it('a fall to the floor costs time, never more: the lift brings the wanderer back up to the walkway', () => {
    const w = makeWell();
    const lift = w.world.platforms.find((p) => p.id === 'bay1-lift')!;
    w.player.teleport(new Vector3(-300, F + 0.5, FOUNDRY.south - 13), Math.PI / 2);
    // Wait (standing on the floor beside the lift's foot) until it is down, then step on and ride.
    w.player.teleport(new Vector3(-300, F + 0.5, FOUNDRY.south - 24), 0);
    w.run(150, () => lift.center.y < F + 0.01);
    w.walkTo(new Vector3(-300, 0, FOUNDRY.south - 13), 5, 1);
    const ok = w.run(120, () => w.abs().y > -0.5 && w.player.state === 'grounded');
    expect(ok).toBe(true);
    // Then off onto the gantry.
    expect(w.walkTo(new Vector3(-300, 0, FOUNDRY.south - 4), 5, 1)).toBe(true);
    expect(w.abs().y).toBeCloseTo(0, 0);
    expect(w.player.catchCount).toBe(0);
  });
});

describe('the way in (contrast rule, GDD 5)', () => {
  it('a small door at the end of the Hall\u2019s archway, a low corridor, then the balcony 380 m above the floor', () => {
    const w = makeWell();
    w.player.teleport(new Vector3(0, 0, -HALL.half - 60), 0);
    expect(w.world.closedDoors.has('foundry-small-door')).toBe(true);
    expect(w.walkTo(new Vector3(0, 0, FOUNDRY.south - 4), 80, 1)).toBe(true);
    expect(w.doors.opened).toContain('foundry-small-door');
    expect(districtAt(worlds.well!.districts, w.abs())?.id).toBe('foundry');
    expect(w.abs().y).toBeCloseTo(0, 0);
    expect(w.abs().y - F).toBeGreaterThan(370);
  });

  it('the Foundry\u2019s wave lights only the Foundry; the Hall\u2019s only the Hall (D81)', () => {
    const w = makeWell();
    w.wake.activate('foundry-valve', 0, true);
    w.wake.update(1, new Vector3(-600, 0, -800), 1);
    const hallId = worlds.well!.districts.findIndex((d) => d.id === 'dormant-hall') + 1;
    const foundryId = worlds.well!.districts.findIndex((d) => d.id === 'foundry') + 1;
    // A point of the Hall well inside the valve's radius stays dark for the Hall's surfaces...
    const hallCorner = new Vector3(-HALL.half + 5, 100, -HALL.half + 5);
    expect(hallCorner.distanceTo(new Vector3(...foundry.nodes![0]!.position))).toBeLessThan(foundry.nodes![0]!.wakeRadius - 100);
    expect(w.wake.wakeAt(hallCorner, 1, 0, undefined, hallId).wake).toBe(0);
    // ...while the Foundry's own surfaces there are lit.
    expect(w.wake.wakeAt(hallCorner, 1, 0, undefined, foundryId).wake).toBe(1);
  });
});

describe('the Foundry\u2019s length (M4 acceptance: at least 3 minutes of glide and walking)', () => {
  it('walking in from the archway and across bay 1 to the valve already takes most of two minutes; the glides and the tow add the rest', () => {
    const w = makeWell();
    w.player.teleport(new Vector3(0, 0, -HALL.half - 60), 0);
    const t0 = w.time;
    expect(w.walkTo(new Vector3(0, 0, FOUNDRY.south - 4), 80, 1)).toBe(true);
    expect(w.walkTo(new Vector3(-176, 0, FOUNDRY.south - 4), 60, 1)).toBe(true);
    // Ride the shuttle (waiting for it).
    const shuttle = w.world.platforms.find((p) => p.id === 'bay1-shuttle')!;
    w.run(40, () => shuttle.center.x > -186 && shuttle.previous.x === shuttle.center.x);
    w.walkTo(new Vector3(-185, 0, FOUNDRY.south - 4), 5, 1);
    w.run(25, () => shuttle.center.x < -244.5);
    // Along the second gantry and through bulkhead 1's pier.
    expect(w.walkTo(new Vector3(-540, 0, FOUNDRY.south - 4), 80, 1)).toBe(true);
    expect(w.walkTo(new Vector3(-586, 0, FOUNDRY.south - 14), 20, 1.5)).toBe(true);
    const walked = w.time - t0;
    // The rest at cruise speed, never faster: the glides to the furnaces and on to the ledge, the walk
    // through bulkhead 2, the dive to the line and the tow to the exit (horizontal distances).
    const rest = (190 + 300 + 120) / tuning.glide.cruiseSpeed + 100 / 7 + (200 + 620 + 200) / tuning.glide.cruiseSpeed;
    expect(walked).toBeGreaterThan(90);
    expect(walked + rest).toBeGreaterThan(180);
  });
});

describe('the child\u2019s chalk in the Foundry (GDD 10)', () => {
  it('every mark lands on a surface, and the left things are on the walkways', () => {
    const w = makeWell();
    const trail = foundry.trail!;
    const placed = placeMarks(trail, w.world.collision);
    expect(placed.length).toBe(trail.marks.length);
    for (const m of placed) expect(m.point.distanceTo(new Vector3(...m.def.position)), m.def.kind).toBeLessThan(tuning.chalk.snapDistance);
    const ray = emptyRayHit();
    for (const t of foundry.leftThings!) {
      const at = new Vector3(...t.position).sub(w.origin.offset).add(new Vector3(0, 1, 0));
      const hit = w.world.collision.raycast(at, new Vector3(0, -1, 0), 2, ray);
      expect(hit, t.kind).not.toBeNull();
    }
  });
});
