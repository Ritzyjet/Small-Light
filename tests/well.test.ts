import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { emptySave, loadSave, writeSave } from '../src/core/save';
import { darkHull } from '../src/data/districts/darkHull';
import { dormantHall } from '../src/data/districts/dormantHall';
import { HALL, HULL_FLOOR } from '../src/data/layout';
import { worlds } from '../src/data/worlds';
import { Player } from '../src/player/player';
import type { ViewInfo } from '../src/player/player';
import { lineJitter, maturityAt, placeMarks, routeDistance, routeLength } from '../src/trail/chalk';
import { tuning } from '../src/tuning';
import { NodeInteraction, WakeField } from '../src/wake/wakeField';
import type { Vec3 } from '../src/world/district';
import { Doors } from '../src/world/doors';
import { carveInteriors, subtractBox } from '../src/world/interiors';
import { emptyRayHit } from '../src/world/collision';
import { buildWorld, districtAt } from '../src/world/world';
import { ScriptedInput } from './helpers';

/** M3: the Dark Hull and the Dormant Hall, loaded together, headless, with the real wanderer. */
function makeWell(seed = 'small-light') {
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const def = worlds.well!;
  const world = buildWorld(def, origin, new Rng(seed));
  scene.add(world.colliderAnchor);
  const player = new Player(
    {
      collision: world.collision,
      updrafts: world.updrafts,
      towables: world.towables,
      origin,
      catchAltitude: def.catchAltitude,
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
  const doors = new Doors(darkHull.doors!, (id) => world.openDoor(id));
  let time = 0;
  return {
    world,
    player,
    input,
    view,
    doors,
    dt,
    get time() {
      return time;
    },
    abs: () => player.absolute(),
    /** Runs the fixed loop, doors included, for `seconds` or until `until`. */
    run(seconds: number, until?: () => boolean, each?: () => void) {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) {
        world.fixedUpdate(dt);
        player.fixedUpdate(dt, input, view);
        origin.update(player.position);
        doors.fixedUpdate(dt, player.absolute());
        time += dt;
        each?.();
        if (until?.()) return true;
      }
      return false;
    },
    face(dir: Vector3) {
      view.forward.copy(dir).normalize();
      view.yaw = Math.atan2(-dir.x, -dir.z);
    },
  };
}
type Well = ReturnType<typeof makeWell>;

/**
 * Walks the wanderer along a route of floor waypoints: steer at the next one, walk, and hop over
 * the first gap. Returns how far it got (index of the last waypoint reached).
 */
function walkRoute(w: Well, route: readonly Vec3[], timeout: number): number {
  let next = 1;
  const flat = new Vector3();
  w.run(timeout, () => next >= route.length, () => {
    const p = w.abs();
    const target = route[next]!;
    flat.set(target[0] - p.x, 0, target[2] - p.z);
    if (flat.length() < 0.6) {
      next++;
      return;
    }
    w.face(flat);
    w.input.move.set(0, 1);
    // The first gap (GDD 10: the gap arrow points across it): jump at its near lip.
    const gap = { z: 530, x: [-52, -28] as const };
    if (p.x > gap.x[0] && p.x < gap.x[1] && p.z > gap.z && p.z < gap.z + 0.9 && w.player.state === 'grounded') w.input.press('jump');
  });
  w.input.move.set(0, 0);
  return next - 1;
}

describe('interiors (air boxes)', () => {
  it('subtracting a box leaves exactly the rest of the volume', () => {
    const vol = (b: { min: Vec3; max: Vec3 }) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
    const s = { min: [0, 0, 0] as Vec3, max: [10, 10, 10] as Vec3 };
    const c = { min: [2, -5, 3] as Vec3, max: [4, 20, 6] as Vec3 };
    const pieces = subtractBox(s, c);
    expect(pieces.reduce((a, b) => a + vol(b), 0)).toBeCloseTo(1000 - 2 * 10 * 3, 6);
    expect(subtractBox(s, { min: [20, 0, 0], max: [30, 1, 1] })).toEqual([s]);
  });

  it('a corridor gets walls, floor and ceiling, opening where another air box joins it', () => {
    const solids = carveInteriors([], [
      { min: [0, 0, 0], max: [2, 2.2, 20] },
      { min: [2, 0, 9], max: [10, 2.2, 11] },
    ], 0.5);
    const inside = (p: Vec3) =>
      solids.some((s) => ([0, 1, 2] as const).every((k) => Math.abs(p[k] - s.center[k]) < s.size[k] / 2));
    expect(inside([1, 1, 5])).toBe(false); // corridor air
    expect(inside([2.2, 1, 5])).toBe(true); // its east wall
    expect(inside([2.2, 1, 10])).toBe(false); // the branch opening
    expect(inside([1, -0.2, 5])).toBe(true); // floor
    expect(inside([1, 2.4, 5])).toBe(true); // ceiling
  });
});

describe('Dark Hull (D1)', () => {
  it('is low and tight: 2.2 m corridors, the small door 1.0 × 1.8 m (GDD 6)', () => {
    const d = darkHull.doors![0]!;
    expect(d.width).toBe(tuning.districts.hull.doorWidth);
    expect(d.height).toBe(tuning.districts.hull.doorHeight);
    const heights = darkHull.air!.map((a) => a.max[1] - a.min[1]);
    // Corridors are the hull's corridor height; only the pipe gallery (and the gap's pit) differ.
    expect(heights.filter((h) => Math.abs(h - tuning.districts.hull.corridorHeight) < 1e-6).length).toBeGreaterThanOrEqual(10);
    expect(darkHull.neverWakes).toBe(true);
    expect(darkHull.nodes ?? []).toEqual([]);
  });

  it('the real wanderer walks the whole Hull, spawn to the small door, without a catch', () => {
    const w = makeWell();
    w.run(0.5);
    expect(w.player.state).toBe('grounded');
    const route = darkHull.trail!.route;
    // Stop just short of the door.
    const toDoor = [...route.slice(0, -1), [0, HULL_FLOOR, 302] as Vec3];
    const reached = walkRoute(w, toDoor, 400);
    expect(reached).toBe(toDoor.length - 1);
    // D19: a short Hull, a few minutes on foot (about 640 m).
    expect(w.time).toBeGreaterThan(100);
    expect(w.time).toBeLessThan(300);
    expect(w.player.catchCount).toBe(0);
  });

  it('the small door blocks until it opens, then the Hall is right there: no load (M3 acceptance)', () => {
    const w = makeWell();
    // Far from the door: it stays shut, and its panel blocks a walk straight at it.
    w.player.teleport(new Vector3(0, HULL_FLOOR, 312), 0);
    w.run(0.3);
    expect(w.doors.open.get('hull-small-door')).toBe(0);
    expect(w.world.closedDoors.has('hull-small-door')).toBe(true);
    const ray = w.world.collision.raycast(new Vector3(0, HULL_FLOOR + 0.9, 302), new Vector3(0, 0, -1), 10, emptyRayHit());
    expect(ray?.point.z).toBeGreaterThan(300);

    // Walk up: it grinds open, then stays open; the wanderer walks out onto the ledge.
    w.face(new Vector3(0, 0, -1));
    w.input.move.set(0, 1);
    const out = w.run(12, () => w.abs().z < HALL.half - 3);
    w.input.move.set(0, 0);
    expect(out).toBe(true);
    expect(w.doors.opened).toEqual(['hull-small-door']);
    expect(w.world.closedDoors.has('hull-small-door')).toBe(false);
    expect(w.player.state).toBe('grounded');
    expect(w.abs().y).toBeCloseTo(HULL_FLOOR, 0);
    // Through the door the camera is in the Hall's district (its mood takes over).
    expect(districtAt(worlds.well!.districts, w.abs())?.id).toBe('dormant-hall');
  });
});

describe('the child\u2019s chalk (GDD 10)', () => {
  const trail = darkHull.trail!;
  const w = makeWell();
  const placed = placeMarks(trail, w.world.collision);

  it('every mark lands on a surface: a wall, or the floor', () => {
    expect(placed.length).toBe(trail.marks.length);
    for (const m of placed) {
      const d = m.point.distanceTo(new Vector3(...m.def.position));
      expect(d, m.def.kind).toBeLessThan(tuning.chalk.snapDistance);
      if (m.def.facing === 'floor') expect(m.point.y).toBeCloseTo(HULL_FLOOR, 1);
    }
  });

  it('one mark every 30–80 m along the route, and one at every turn (GDD 10)', () => {
    const along = trail.marks
      .map((m) => routeDistance(trail.route, m.position))
      .filter((r) => r.off < 4)
      .map((r) => r.along)
      .sort((a, b) => a - b);
    const total = routeLength(trail.route);
    const gaps = [along[0]!, ...along.slice(1).map((a, i) => a - along[i]!), total - along[along.length - 1]!];
    expect(Math.max(...gaps)).toBeLessThanOrEqual(tuning.trail.markSpacing[1]);
    const mean = total / (along.length - 1);
    expect(mean).toBeGreaterThanOrEqual(tuning.trail.markSpacing[0]);
    // Every turn of the route gets a mark nearby; branch marks are arrows that point the way.
    for (let i = 1; i + 1 < trail.route.length; i++) {
      const [a, turn, b] = [trail.route[i - 1]!, trail.route[i]!, trail.route[i + 1]!];
      const d0 = new Vector3(turn[0] - a[0], 0, turn[2] - a[2]).normalize();
      const d1 = new Vector3(b[0] - turn[0], 0, b[2] - turn[2]).normalize();
      if (d0.dot(d1) > Math.cos(Math.PI / 6)) continue; // not a turn
      const near = trail.marks.some((m) => Math.hypot(m.position[0] - turn[0], m.position[2] - turn[2]) < 9);
      expect(near, `turn ${i}`).toBe(true);
    }
    for (const m of trail.marks.filter((m) => m.branch)) {
      expect(m.kind).toBe('arrow');
      expect(m.pointTo).toBeDefined();
    }
  });

  it('reads as a child\u2019s: big, low, wobbly, early on the trail (D15)', () => {
    for (const m of placed) {
      expect(m.maturity).toBeLessThan(tuning.trail.v1MaturitySpan[1] * 0.25);
      expect(lineJitter(m.maturity)).toBeGreaterThan(tuning.trail.lineJitterChild * 0.9);
      expect(m.def.size).toBeGreaterThanOrEqual(0.5);
      // Drawn by a small person: nothing above a child's reach.
      if (m.def.facing !== 'floor') expect(m.point.y - HULL_FLOOR + m.def.size / 2).toBeLessThan(2.1);
    }
    expect(maturityAt(trail, trail.route[0]!)).toBe(0);
  });

  it('arrows point the way the route goes', () => {
    for (const m of placed.filter((p) => p.def.pointTo)) {
      const dir = m.right.clone().multiplyScalar(Math.cos(m.angle)).addScaledVector(m.up, Math.sin(m.angle));
      const r0 = routeDistance(trail.route, [m.point.x, m.point.y, m.point.z]).along;
      const ahead = new Vector3(...m.def.pointTo!);
      const r1 = routeDistance(trail.route, [ahead.x, ahead.y, ahead.z]).along;
      expect(r1, m.def.kind).toBeGreaterThan(r0);
      // The drawn direction (in the mark's plane) matches the direction to its target.
      const want = ahead.sub(m.point);
      want.addScaledVector(m.normal, -want.dot(m.normal)).normalize();
      expect(dir.dot(want)).toBeGreaterThan(0.99);
    }
  });

  it('left things: one every 40–120 m, the carved bird at the camp (D16)', () => {
    const things = darkHull.leftThings!;
    const along = things
      .filter((t) => !t.camp)
      .map((t) => routeDistance(darkHull.trail!.route, t.position).along)
      .sort((a, b) => a - b);
    const gaps = along.slice(1).map((a, i) => a - along[i]!);
    expect(Math.max(along[0]!, ...gaps)).toBeLessThanOrEqual(tuning.trail.leftObjectSpacing[1]);
    const keep = things.filter((t) => t.keepsake);
    expect(keep.length).toBe(1);
    expect(keep[0]!.camp).toBe(true);
  });
});

describe('Dormant Hall (D1b)', () => {
  it('is a cavern about 600 m across, and its beacon\u2019s wave crosses all of it (GDD 6)', () => {
    expect(HALL.half * 2).toBe(tuning.districts.hall.diameter);
    const beacon = dormantHall.nodes![0]!;
    expect(beacon.spine).toBeDefined();
    const field = new WakeField(dormantHall);
    field.activate(beacon.id, 0);
    const done = beacon.wakeRadius / tuning.activation.waveSpeed;
    // Floor corners, wall tops and the ledge all wake.
    const H = HALL.half;
    for (const p of [[H, 0, H], [-H, 0, -H], [H, HALL.height, -H], [-H, HALL.height, H], [0, HULL_FLOOR, H - 2]] as Vec3[]) {
      expect(field.wakeAt(new Vector3(...p), done + 0.1).wake, p.join(',')).toBe(1);
      expect(field.wakeAt(new Vector3(...p), 0.5).wake).toBe(0);
    }
    // Echoes answer from beyond the Hall (the lost ceiling, the tower, the Prism Rotor).
    for (const e of beacon.echoes) expect(new Vector3(...e.position).distanceTo(new Vector3(...beacon.position))).toBeGreaterThan(beacon.wakeRadius);
  });

  it('three exits, lit paths once awake; two are out of reach (D18)', () => {
    expect(dormantHall.litPaths!.length).toBeGreaterThanOrEqual(3);
    const exits = dormantHall.air!;
    expect(exits.length).toBe(3);
    const reachable = exits.filter((a) => a.min[1] <= 0.01);
    expect(reachable.length).toBe(1);
    // The other two start well above the highest ground the wanderer can stand on (the ledge), and
    // the Hall has no lift to climb on.
    for (const a of exits.filter((e) => e.min[1] > 0.01)) expect(a.min[1]).toBeGreaterThan(HULL_FLOOR + 60);
    expect(dormantHall.updrafts.length).toBe(0);
  });

  it('first activation: glide down from the ledge, walk to the beacon, hold Interact', () => {
    const w = makeWell();
    const beacon = dormantHall.nodes![0]!;
    // Step off the ledge into a glide toward the beacon.
    w.player.startGlide(new Vector3(0, HULL_FLOOR - 1, HALL.half - 7), tuning.glide.cruiseSpeed, 0);
    const landed = w.run(90, () => w.player.state === 'grounded');
    expect(landed).toBe(true);
    expect(w.player.catchCount).toBe(0);
    const land = w.abs();
    expect(Math.abs(land.x)).toBeLessThan(HALL.half);
    expect(Math.abs(land.z)).toBeLessThan(HALL.half);
    // Walk to the beacon.
    const field = new WakeField(dormantHall);
    const hold = new NodeInteraction(field);
    walkRoute(w, [[land.x, 0, land.z], [beacon.position[0] + 1.5, 0, beacon.position[2] + 1.5]], 200);
    expect(hold.nodeInReach(w.abs())?.id).toBe(beacon.id);
    w.input.hold('interact');
    let woke: string | null = null;
    w.run(3, () => woke !== null, () => {
      woke = hold.update(w.dt, w.time, w.abs(), w.player.state === 'grounded', w.input.isDown('interact'));
    });
    expect(woke).toBe(beacon.id);
  });
});

describe('the well (D68)', () => {
  it('is one continuous structure: the Hull and the Hall share one collision, built for any seed', () => {
    for (const seed of ['small-light', 'a', 'b']) {
      const w = makeWell(seed);
      const hit = emptyRayHit();
      expect(w.world.collision.raycast(new Vector3(-121, HULL_FLOOR + 1, 800), new Vector3(0, -1, 0), 3, hit)).toBeTruthy();
      expect(w.world.collision.raycast(new Vector3(0, 5, 0), new Vector3(0, -1, 0), 10, hit)).toBeTruthy();
    }
  });

  it('saves opened doors and keeps worlds apart', () => {
    const storage = new Map<string, string>();
    const st = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) };
    writeSave({ ...emptySave('s'), openedDoors: ['hull-small-door'], lastSafe: [0, HULL_FLOOR, 296] }, st);
    expect(loadSave('s', st)?.openedDoors).toEqual(['hull-small-door']);
    expect(loadSave('s', st, 'chamber')).toBeNull();
    // A reopened game starts with the door open and passable.
    const w = makeWell();
    const doors = new Doors(darkHull.doors!, (id) => w.world.openDoor(id), loadSave('s', st)!.openedDoors);
    expect(doors.opened).toEqual(['hull-small-door']);
    expect(w.world.closedDoors.has('hull-small-door')).toBe(false);
  });
});
