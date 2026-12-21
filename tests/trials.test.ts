import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { t1Layout } from '../src/data/trials/t1';
import { worlds } from '../src/data/worlds';
import type { ViewInfo } from '../src/player/player';
import { Player } from '../src/player/player';
import { tuning } from '../src/tuning';
import { lineOf, ringRadius } from '../src/trials/layout';
import type { RingDef, RingType } from '../src/trials/layout';
import { applyProfile } from '../src/trials/profile';
import { crossesDisc } from '../src/trials/rings';
import { TrialRun } from '../src/trials/run';
import { TrialsMode } from '../src/trials/trials';
import { emptyRayHit } from '../src/world/collision';
import { buildWorld } from '../src/world/world';
import { ScriptedInput } from './helpers';

/**
 * Glide Trials T1 (trials doc, Build plan): the tuning profile layer, ring detection, the time bar,
 * chain, boost, score, run end, results and quick restart, headless on the real trials world.
 */

const T = tuning.trials;
const DT = 1 / tuning.sim.hz;

function makeTrial(seed = 'small-light') {
  const def = worlds['trials-t1']!;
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
  world.superstructure!.update(player.position, Infinity);
  const trials = new TrialsMode(def.trials!, {
    scene,
    origin,
    player,
    avatar: { setGlow: () => undefined },
    carriers: world.carriers,
    onRestart: () => {
      world.superstructure!.update(player.position, Infinity);
      origin.update(player.position);
    },
  });
  const input = new ScriptedInput();
  const view: ViewInfo = { yaw: 0, forward: new Vector3(0, 0, -1) };
  const h = {
    world,
    origin,
    player,
    trials,
    input,
    view,
    step() {
      world.fixedUpdate(DT);
      world.superstructure!.update(player.position);
      trials.beforeStep(DT, input);
      player.fixedUpdate(DT, input, view);
      trials.afterStep(DT);
      origin.update(player.position);
    },
    run(seconds: number, until?: () => boolean): boolean {
      for (let i = 0, n = Math.round(seconds / DT); i < n; i++) {
        h.step();
        if (until?.()) return true;
      }
      return false;
    },
    ring: (id: string) => trials.rings.rings.find((r) => r.def.id === id)!,
    /** Glides straight at a ring's center from `back` m out along its normal (sign: which side). */
    glideThrough(id: string, speed: number, side: 1 | -1 = 1, back = 60, lateral = 0) {
      const r = h.ring(id);
      const dir = r.normal.clone().multiplyScalar(side);
      const right = new Vector3(-dir.z, 0, dir.x).normalize();
      const start = r.center.clone().addScaledVector(dir, -back).addScaledVector(right, lateral);
      start.y -= tuning.player.height / 2;
      player.startGlide(start, speed, Math.atan2(-dir.x, -dir.z), Math.asin(Math.max(-1, Math.min(1, dir.y))));
      origin.update(player.position);
      world.superstructure!.update(player.position, Infinity);
    },
  };
  return h;
}

/** Ring defs of a type from the T1 layout. */
const ofType = (type: RingType): RingDef[] => t1Layout.rings.filter((r) => r.type === type);

describe('the trials tuning profile (D107)', () => {
  it('merges overrides over existing values only, and the story values are untouched until it runs', () => {
    expect(tuning.glide.maxSpeed).toBe(95);
    const copy = JSON.parse(JSON.stringify(tuning)) as Record<string, unknown>;
    applyProfile(copy, { glide: { maxSpeed: 80, cruiseSpeed: 30 } });
    expect((copy.glide as { maxSpeed: number }).maxSpeed).toBe(80);
    expect((copy.glide as { cruiseSpeed: number }).cruiseSpeed).toBe(30);
    expect((copy.glide as { minSpeed: number }).minSpeed).toBe(tuning.glide.minSpeed);
    expect(() => applyProfile(copy, { glide: { notAValue: 1 } })).toThrow();
    expect(() => applyProfile(copy, { glide: 3 })).not.toThrow();
    expect(tuning.glide.maxSpeed).toBe(95);
    // The profile changes how far the city's structure is drawn (D138) and the glider's feel (D157).
    expect(Object.keys(tuning.trials.overrides)).toEqual(['glide', 'falling', 'superstructure']);
    expect(tuning.superstructure.radii.medium.huge).toBe(3600);
  });
});

describe('ring detection (D114)', () => {
  it('crosses a disc from either side within radius plus capsule, and never off it', () => {
    const n = new Vector3(0, 0, 1);
    const step = 95 * DT;
    const pad = 14 + tuning.capsule.radius;
    const seg = (x: number, z0: number, z1: number) => crossesDisc(new Vector3(x, 0, z0), new Vector3(x, 0, z1), n, n, pad);
    expect(seg(0, step / 2, -step / 2)).not.toBeNull();
    expect(seg(0, -step / 2, step / 2)).not.toBeNull();
    expect(seg(14.3, 0.4, -0.4)).not.toBeNull();
    expect(seg(14.5, 0.4, -0.4)).toBeNull();
    expect(seg(0, 0.9, 0.1)).toBeNull();
    // Ending exactly on the plane counts once (the next step starts on it and leaves).
    expect(seg(0, 0.5, 0)).not.toBeNull();
  });

  for (const speed of [95, 120]) {
    for (const side of [1, -1] as const) {
      it(`a real glide at ${speed} m/s takes a ring flying ${side > 0 ? 'forward' : 'backward'} through it`, () => {
        const h = makeTrial();
        h.trials.run.start();
        h.glideThrough('long-06', speed, side);
        h.run(1.2);
        expect(h.trials.run.collected.has('long-06')).toBe(true);
        expect(h.trials.run.ringsTaken).toBe(1);
      });
    }
  }

  it('a glide just outside the rim takes nothing', () => {
    const h = makeTrial();
    h.trials.run.start();
    h.glideThrough('long-06', 95, 1, 60, ringRadius(h.ring('long-06').def) + tuning.capsule.radius + 1.5);
    h.run(1.2);
    expect(h.trials.run.ringsTaken).toBe(0);
  });

  it('moving rings are taken at speed, chasing them or meeting them head on', () => {
    for (const side of [1, -1] as const) {
      const h = makeTrial();
      h.trials.run.start();
      // The barge's path curves: start close enough that the ring is still ahead when the glider arrives.
      h.glideThrough('barge-vent-a', side > 0 ? 60 : 50, side, side > 0 ? 30 : 90);
      h.run(4, () => h.trials.run.ringsTaken > 0);
      expect(h.trials.run.collected.has('barge-vent-a')).toBe(true);
    }
  });
});

describe('the run (trials doc, A run)', () => {
  it('waits on the ledge: hops do not start the clock; stepping off does', () => {
    const h = makeTrial();
    h.run(1);
    h.input.press('jump');
    h.run(1.5);
    expect(h.trials.run.phase).toBe('ready');
    expect(h.trials.run.bar).toBe(T.run.startTime);
    h.input.move.set(0, 1);
    expect(h.run(8, () => h.trials.run.phase === 'running')).toBe(true);
  });

  it('the first grapple starts the clock too', () => {
    const h = makeTrial();
    h.run(0.5);
    h.input.press('grapple');
    h.run(0.1);
    expect(h.trials.run.phase).toBe('running');
  });

  it('a run with no rings ends at 30 s, and the results come 3 s later', () => {
    const run = new TrialRun();
    run.start();
    for (let t = 0; t < 29.9; t += DT) run.update(DT);
    expect(run.phase).toBe('running');
    while (run.phase === 'running') run.update(DT);
    expect(run.clock).toBeGreaterThan(30 - DT);
    expect(run.clock).toBeLessThan(30 + DT);
    for (let t = 0; t < 2.9; t += DT) run.update(DT);
    expect(run.phase).toBe('ending');
    for (let t = 0; t < 0.2; t += DT) run.update(DT);
    expect(run.phase).toBe('results');
    // Rings taken after the bar empties don't count.
    expect(run.collect(t1Layout.rings[0]!)).toBeNull();
  });

  it('each ring type adds exactly its table time, boost and points', () => {
    for (const type of ['standard', 'tight', 'moving', 'rare', 'discovery'] as const) {
      const run = new TrialRun();
      run.start();
      const g = run.collect(ofType(type)[0]!)!;
      expect(g.time).toBe(T.rings[type].time);
      expect(g.boost).toBe(T.rings[type].boost);
      expect(g.points).toBe(T.rings[type].points);
      expect(run.bar).toBe(T.run.startTime + T.rings[type].time);
    }
  });

  it('the chain scales time and boost by 1 + 0.05 per step (max 1.5) and points by 1 + 0.1 (max 3)', () => {
    const run = new TrialRun();
    run.start();
    const rings = ofType('standard');
    let bar = run.bar;
    for (let k = 0; k < 24; k++) {
      run.update(1);
      bar -= run.drain * 1;
      const g = run.collect(rings[k]!)!;
      const m = Math.min(1 + 0.05 * k, 1.5);
      expect(g.step).toBe(k);
      expect(g.time).toBeCloseTo(4 * m, 10);
      expect(g.boost).toBeCloseTo(10 * m, 10);
      expect(g.points).toBe(Math.round(100 * Math.min(1 + 0.1 * k, 3)));
      bar = Math.min(bar + 4 * m, T.run.cap);
      expect(run.bar).toBeCloseTo(bar, 6);
      expect(run.bar).toBeLessThanOrEqual(T.run.cap);
    }
    expect(run.chain).toBe(24);
    // Over 5 s without a ring: the chain breaks, with no other penalty.
    run.update(5.01);
    expect(run.chain).toBe(0);
    expect(run.collect(rings[30]!)!.step).toBe(0);
    expect(run.longestChain).toBe(24);
  });

  it('the drain rises 0.4% per ring, to at most 1.6 times', () => {
    const run = new TrialRun();
    run.start();
    expect(run.drain).toBe(1);
    const all = t1Layout.rings;
    for (let i = 0; i < 50; i++) run.collect(all[i]!);
    expect(run.drain).toBeCloseTo(1.2, 10);
    run.ringsTaken = 500;
    expect(run.drain).toBeCloseTo(1.6, 10);
  });

  it('rings count in any order, each once per run', () => {
    const order = [...t1Layout.rings].sort((a, b) => (a.id < b.id ? 1 : -1));
    const run = new TrialRun();
    run.start();
    for (const r of order) {
      run.update(1);
      expect(run.collect(r)).not.toBeNull();
      expect(run.collect(r)).toBeNull();
    }
    expect(run.ringsTaken).toBe(t1Layout.rings.length);
    // In the world too: a later ring of a line, then an earlier one, then one on another line.
    const h = makeTrial();
    h.trials.run.start();
    for (const id of ['long-06', 'long-02', 'west-05']) {
      h.glideThrough(id, 40);
      h.run(2, () => h.trials.run.collected.has(id));
    }
    expect([...h.trials.run.collected]).toEqual(['long-06', 'long-02', 'west-05']);
  });

  it('held Recover costs 5 s of the bar', () => {
    const h = makeTrial();
    h.trials.run.start();
    const before = h.trials.run.bar;
    h.input.hold('recover');
    h.run(tuning.catch.recoverHoldTime + 0.05);
    h.input.hold('recover', false);
    const drained = h.trials.run.clock;
    expect(before - h.trials.run.bar).toBeCloseTo(T.run.recoverCost + drained, 1);
  });
});

describe('the boost (D113)', () => {
  it('adds the scaled boost along the flight and never past 95 m/s', () => {
    const h = makeTrial();
    for (const [start, expected] of [
      [30, 40],
      [90, 95],
    ] as const) {
      h.trials.restart();
      h.trials.run.start();
      h.glideThrough('long-06', start);
      let after = 0;
      h.run(3, () => {
        if (h.trials.run.ringsTaken === 0) return false;
        after = h.player.speed;
        return true;
      });
      expect(after).toBeGreaterThan(expected - 1.5);
      expect(after).toBeLessThanOrEqual(T.run.boostCap + 1e-9);
    }
  });

  it('a boost never cuts speed already above the cap, and goes along the facing when slow', () => {
    const h = makeTrial();
    h.player.startGlide(new Vector3(0, 0, -200), 100, 0);
    h.player.applyBoost(10, T.run.boostMinSpeed, T.run.boostCap);
    expect(h.player.speed).toBe(100);
    h.player.startGlide(new Vector3(0, 0, -200), 50, 0);
    h.player.applyBoost(10, T.run.boostMinSpeed, T.run.boostCap);
    expect(h.player.speed).toBe(60);
    // Falling slowly, facing west: the boost goes west.
    h.player.teleport(new Vector3(0, 40, -200), Math.PI / 2);
    h.player.state = 'falling';
    h.player.velocity.set(0, -5, 0);
    h.player.applyBoost(10, T.run.boostMinSpeed, T.run.boostCap);
    expect(h.player.velocity.x).toBeCloseTo(-10, 6);
    expect(h.player.velocity.y).toBeCloseTo(-5, 6);
  });
});

describe('restart (trials doc, A run)', () => {
  it('Run again (R) on the results puts a fresh run on the ledge; a 1 s Backspace hold restarts any time', () => {
    const h = makeTrial();
    h.trials.run.start();
    h.glideThrough('long-06', 40);
    h.run(2, () => h.trials.run.ringsTaken > 0);
    h.trials.run.end();
    // A Recover press from the flight is not a Run again.
    h.input.press('recover');
    h.run(T.run.endTime - 0.2);
    expect(h.trials.run.phase).toBe('ending');
    h.run(0.4);
    expect(h.trials.run.phase).toBe('results');
    h.input.press('recover');
    h.run(DT);
    expect(h.trials.run.phase).toBe('ready');
    expect(h.trials.run.bar).toBe(T.run.startTime);
    expect(h.trials.rings.rings.every((r) => !r.taken)).toBe(true);
    expect(h.player.state).toBe('grounded');
    expect(h.player.absolute().distanceTo(new Vector3(...t1Layout.launch.spawn))).toBeLessThan(0.5);

    h.input.move.set(0, 1);
    h.run(8, () => h.trials.run.phase === 'running');
    h.input.move.set(0, 0);
    h.input.hold('restart');
    expect(h.run(T.run.restartHold + 0.05, () => h.trials.run.phase === 'ready')).toBe(true);
    h.input.hold('restart', false);
  });
});

describe('the time economy (trials doc, Tests)', () => {
  /** A bot taking a line of standard rings `gap` m apart at `speed` m/s from the start of a run. */
  const bot = (speed: number, gap: number, rings = 40) => {
    const run = new TrialRun();
    run.start();
    const defs = ofType('standard');
    for (let i = 0; i < rings && run.phase === 'running'; i++) {
      for (let t = 0; t < gap / speed; t += DT) run.update(DT);
      run.collect(defs[i % defs.length]!);
    }
    return run;
  };

  it('following standard rings at 35 m/s breaks even; at 20 m/s it loses time', () => {
    const fast = bot(35, T.placement.spacing);
    expect(fast.phase).toBe('running');
    expect(fast.bar).toBeGreaterThanOrEqual(T.run.startTime);
    const slow = bot(20, T.placement.spacing);
    expect(slow.bar).toBeLessThan(T.run.startTime);
  });

  it('standard rings average 120-160 m apart along their lines', () => {
    const gaps: number[] = [];
    const std = ofType('standard');
    for (let i = 1; i < std.length; i++) {
      if (lineOf(std[i]!.id) !== lineOf(std[i - 1]!.id)) continue;
      gaps.push(new Vector3(...std[i]!.position).distanceTo(new Vector3(...std[i - 1]!.position)));
    }
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    expect(mean).toBeGreaterThanOrEqual(120);
    expect(mean).toBeLessThanOrEqual(160);
  });
});

describe('placement (trials doc, Rings; D119, D121)', () => {
  it('IDs are unique and the first five rings are a gentle dive line off the ledge', () => {
    const ids = t1Layout.rings.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const first = ['long-01', 'long-02', 'long-03', 'long-04', 'long-05'].map((id) => t1Layout.rings.find((r) => r.id === id)!);
    const ledge = new Vector3(t1Layout.launch.center[0], t1Layout.launch.top, t1Layout.launch.center[1] - t1Layout.launch.half[1]);
    expect(new Vector3(...first[0]!.position).distanceTo(ledge)).toBeLessThan(150);
    let prev = ledge;
    for (const r of first) {
      const p = new Vector3(...r.position);
      const drop = prev.y - p.y;
      const run = Math.hypot(p.x - prev.x, p.z - prev.z);
      expect(drop).toBeGreaterThan(0);
      expect(Math.atan2(drop, run)).toBeLessThan((20 * Math.PI) / 180);
      prev = p;
    }
  });

  for (const seed of ['small-light', 'second-seed', 'third']) {
    it(`every ring's approach cone is clear, and every standard ring sees two more rings or a beacon within 300 m (seed ${seed})`, { timeout: 120000 }, () => {
      const h = makeTrial(seed);
      const st = h.world.superstructure!;
      const hit = emptyRayHit();
      const p = T.placement;
      const local = (v: Vector3) => h.origin.toLocal(v, new Vector3());
      const statics = h.trials.rings.rings.filter((r) => !r.mover);
      for (const r of statics) {
        st.buildAround(r.center, 120);
        const len = r.def.type === 'tight' ? p.tightConeLength : p.coneLength;
        const n = r.normal;
        const u = new Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize();
        const w = new Vector3().crossVectors(n, u);
        // The cone's axis and its surface lines, each side: radius R at the ring, 1.5 R at the open end.
        for (let k = -1; k < 8; k++) {
          for (const side of [1, -1]) {
            const a = Math.PI * 0.25 * k;
            const radial = k < 0 ? new Vector3() : u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
            const at = (d: number) => r.center.clone().addScaledVector(n, side * d).addScaledVector(radial, r.radius * (1 + ((p.coneWidth / 2 - 1) * d) / len) * 0.98);
            const a0 = at(0);
            const a1 = at(len);
            const dir = a1.clone().sub(a0);
            const blocked = h.world.statics.raycast(local(a0), dir.clone().normalize(), dir.length(), hit);
            expect(blocked, `${r.def.id} cone ${k} side ${side}`).toBeNull();
          }
        }
      }
      const beacons = [...h.world.districts.flatMap((d) => d.def.nodes ?? []).map((nd) => new Vector3(nd.position[0], nd.position[1] + tuning.wake.coreHeight, nd.position[2]))];
      for (const r of statics.filter((x) => x.def.type === 'standard')) {
        let seen = 0;
        for (const o of [...h.trials.rings.rings.filter((x) => x !== r && !x.mover).map((x) => x.center), ...beacons]) {
          const d = o.distanceTo(r.center);
          if (d > p.sightRange) continue;
          for (let q = 0; q <= d; q += 100) st.buildAround(r.center.clone().lerp(o, q / d), 120);
          if (!h.world.statics.raycast(local(r.center), o.clone().sub(r.center).normalize(), d - 1, hit)) seen++;
        }
        expect(seen, `${r.def.id} sees ${seen}`).toBeGreaterThanOrEqual(p.sightCount);
      }
    });
  }
});
