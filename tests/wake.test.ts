import { Color, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { loadSave, writeSave } from '../src/core/save';
import { movementRange } from '../src/data/districts/movementRange';
import { tuning } from '../src/tuning';
import type { DistrictDef, NodeDef } from '../src/world/district';
import { buildDistrictPhysics } from '../src/world/districtPhysics';
import { NodeInteraction, WakeField, coverage, edgeBand, edgeStrength, waveRadius } from '../src/wake/wakeField';
import { makeHarness } from './helpers';

/**
 * M2 acceptance (GDD 14): the wave reaches wakeRadius smoothly; never more than 3 flashes per second;
 * reload keeps activations. (24 volumes under 1 ms per frame is a GPU cost, measured in the browser;
 * the CPU side is checked here.)
 */

const DT = 1 / tuning.sim.hz;
const nodes = movementRange.nodes ?? [];
const nodeById = (id: string) => nodes.find((n) => n.id === id)!;

/** Relative luminance of a linear color. */
const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

class MemoryStorage {
  readonly data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

describe('the test chamber nodes', () => {
  it('has three nodes at clearly different distances from the spawn', () => {
    expect(nodes).toHaveLength(3);
    const spawn = new Vector3(...movementRange.spawn.position);
    const d = nodes.map((n) => spawn.distanceTo(new Vector3(...n.position))).sort((a, b) => a - b);
    expect(d[0]!).toBeLessThan(300);
    expect(d[1]!).toBeGreaterThan(1500);
    expect(d[2]!).toBeGreaterThan(d[1]! + 1500);
  });

  it('every node stands on solid ground with room around it, for three seeds', () => {
    const ped = tuning.wake.pedestalSize;
    for (const seed of ['small-light', 'wake-2', 'wake-3']) {
      const origin = new FloatingOrigin(new Scene(), tuning.origin.rebaseDistance, tuning.origin.snap);
      const physics = buildDistrictPhysics(movementRange, origin, new Rng(seed).fork('district:test-chamber'));
      const hit = { distance: 0, point: new Vector3(), normal: new Vector3() };
      for (const n of nodes) {
        const [x, y, z] = n.position;
        // The pedestal top is where it should be.
        expect(physics.collision.raycast(origin.toLocal(new Vector3(x, y + 50, z)), new Vector3(0, -1, 0), 100, hit), `${seed} ${n.id} pedestal`).toBeTruthy();
        expect(hit.distance).toBeCloseTo(50 - ped[1], 3);
        // Ground to stand on all round it, with nothing on top within reach.
        for (let a = 0; a < 8; a++) {
          const r = tuning.activation.interactRadius * 0.8;
          const p = new Vector3(x + Math.cos((a * Math.PI) / 4) * r, y + 30, z + Math.sin((a * Math.PI) / 4) * r);
          expect(physics.collision.raycast(origin.toLocal(p), new Vector3(0, -1, 0), 60, hit), `${seed} ${n.id} ground ${a}`).toBeTruthy();
          expect(hit.distance, `${seed} ${n.id} clear ${a}`).toBeCloseTo(30, 3);
        }
      }
    }
  });
});

describe('the color wave', () => {
  it('grows at the wave speed and reaches wakeRadius exactly, with no jumps', () => {
    for (const n of nodes) {
      const v = { radius: n.wakeRadius, start: 2 };
      expect(waveRadius(v, 1.9)).toBe(-1);
      const done = 2 + n.wakeRadius / tuning.activation.waveSpeed;
      let last = 0;
      for (let t = 2; t < done + 3; t += DT) {
        const r = waveRadius(v, t);
        expect(r).toBeGreaterThanOrEqual(last);
        expect(r - last).toBeLessThanOrEqual(tuning.activation.waveSpeed * DT + 1e-9);
        last = r;
      }
      expect(last).toBe(n.wakeRadius);
      expect(waveRadius(v, done - 0.1)).toBeLessThan(n.wakeRadius);
    }
  });

  it('colors any point through a soft ramp, never a hard step, and the front glow fades out after', () => {
    const v = { radius: 700, start: 0 };
    for (const d of [10, 200, 650]) {
      let last = 0;
      let rampStart = -1;
      let rampEnd = -1;
      for (let t = 0; t < 12; t += DT) {
        const c = coverage(d, waveRadius(v, t));
        expect(c).toBeGreaterThanOrEqual(last - 1e-12);
        expect(c - last).toBeLessThan(0.05);
        if (c > 0.01 && rampStart < 0) rampStart = t;
        if (c > 0.99 && rampEnd < 0) rampEnd = t;
        last = c;
      }
      expect(last).toBe(1);
      // The ramp lasts about frontWidth / waveSpeed (0.56 s), so it reads as a wash, not a pop.
      expect(rampEnd - rampStart).toBeGreaterThan(0.4);
    }
    // Edge strength: full while growing, then a continuous fade to zero.
    const done = 700 / tuning.activation.waveSpeed;
    let last = edgeStrength(v, done);
    expect(last).toBe(1);
    for (let t = done; t < done + tuning.wake.edgeFadeTime + 0.5; t += DT) {
      const e = edgeStrength(v, t);
      expect(e).toBeLessThanOrEqual(last);
      expect(last - e).toBeLessThan(0.05);
      last = e;
    }
    expect(last).toBe(0);
  });

  it('wakes props wholly inside the wave through their group flag, and leaves floors and walls to the wave', () => {
    const field = new WakeField(movementRange);
    const cliff = nodeById('node-cliff');
    const group = field.nodeGroup('node-cliff');
    expect(group).toBeGreaterThan(0);
    // The node's own pedestal is grouped; the floor slab and walls are not.
    expect(field.groupForProp(new Vector3(cliff.position[0], cliff.position[1] + 0.5, cliff.position[2]), 1)).toBe(group);
    expect(field.groupForProp(new Vector3(0, -100, -1350), 2000)).toBe(0);
    field.activate('node-cliff', 0);
    expect(field.flags[group]).toBe(0);
    const done = cliff.wakeRadius / tuning.activation.waveSpeed;
    for (let t = 0; t < done + DT * 2; t += DT) field.update(t, null, DT);
    expect(field.flags[group]).toBe(1);
  });

  it('keeps distant awake props awake when their wave is not among the 24 nearest volumes', () => {
    // A district with 30 nodes in a line, 1 km apart.
    const many: NodeDef[] = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, kind: 'beacon', position: [i * 1000, 0, 0], wakeRadius: 300, echoes: [] }));
    const def: DistrictDef = { ...movementRange, nodes: many };
    const saved = tuning.wake.maxGroups;
    tuning.wake.maxGroups = 64;
    try {
      const field = new WakeField(def);
      field.restore(many.map((n) => n.id), 0);
      // Camera at the far end: n0..n5 drop out of the nearest 24.
      field.update(1, new Vector3(29000, 0, 0), tuning.wake.sortInterval);
      expect(field.uploaded).toHaveLength(tuning.wake.maxVolumes);
      expect(field.uploaded.some((v) => v.id === 'n0')).toBe(false);
      const prop = new Vector3(20, 0, 0);
      const g = field.groupForProp(prop, 5);
      expect(field.wakeAt(prop, 1, g).wake).toBe(1);
      // The same point with no group would fall back to dormant: that is what the flag is for.
      expect(field.wakeAt(prop, 1, 0).wake).toBe(0);
    } finally {
      tuning.wake.maxGroups = saved;
    }
  });
});

describe('echoes', () => {
  it('fire in distant props with delays of distance / echoSpeed (D13)', () => {
    const field = new WakeField(movementRange);
    const arrivals: Array<{ id: string; time: number }> = [];
    field.events = { onEcho: (v, time) => arrivals.push({ id: v.id, time }) };
    field.activate('node-far', 0);
    const far = nodeById('node-far');
    for (let t = 0; t < 60; t += DT) field.update(t, null, DT);
    expect(arrivals).toHaveLength(far.echoes.length);
    far.echoes.forEach((e, i) => {
      const expected = new Vector3(...e.position).distanceTo(new Vector3(...far.position)) / tuning.activation.echoSpeed;
      const a = arrivals.find((x) => x.id === `node-far:echo:${i}`)!;
      expect(a.time).toBeGreaterThanOrEqual(expected - 1e-9);
      expect(a.time).toBeLessThan(expected + DT * 1.5);
    });
    // Delays differ with distance: the far ring answers last.
    const times = arrivals.map((a) => a.time);
    expect(Math.max(...times)).toBeGreaterThan(Math.min(...times) + 10);
  });

  it('every echo lamp lies outside its own node’s wave, so it only lights when its echo arrives', () => {
    for (const n of nodes) {
      for (const e of n.echoes) {
        const d = new Vector3(...e.position).distanceTo(new Vector3(...n.position));
        expect(d).toBeGreaterThan(n.wakeRadius);
      }
    }
  });
});

describe('accessibility: never more than 3 flashes per second', () => {
  it('holds for the worst case: all three nodes woken back to back, with every echo, seen from anywhere', () => {
    const field = new WakeField(movementRange);
    const pal = movementRange.palette;
    const dormant = lum(new Color(pal.rock));
    const awake = lum(new Color(pal.awake.rock)) + lum(new Color(pal.awake.rock)) * tuning.wake.awakeEmissive;
    const e = tuning.wake.edgeColor;
    const edge = lum(new Color(e[0], e[1], e[2])) * tuning.wake.edgeStrength;

    // Points: across the floor, and around every node and echo.
    const points: Vector3[] = [];
    for (let x = -1400; x <= 1400; x += 350) for (let z = 400; z >= -6400; z -= 400) points.push(new Vector3(x, 0, z));
    for (const n of nodes) {
      points.push(new Vector3(...n.position));
      for (const ec of n.echoes) points.push(new Vector3(...ec.position));
    }
    // The fastest a player can wake them: one per hold time.
    const order = ['node-cliff', 'node-spire', 'node-far'];
    const trace = points.map(() => [] as number[]);
    const out = { wake: 0, edge: 0 };
    for (let t = 0; t < 60; t += DT) {
      const k = Math.floor(t / tuning.activation.holdTime);
      if (k < order.length && !field.activated.has(order[k]!)) field.activate(order[k]!, t);
      field.update(t, null, DT);
      // Every volume uploaded (there are only 12): the worst case for overlap.
      field.uploaded = field.volumes.filter((v) => v.started);
      points.forEach((p, i) => {
        field.wakeAt(p, t, 0, out);
        trace[i]!.push(dormant + (awake - dormant) * out.wake + edge * out.edge);
      });
    }

    // A flash is a rise and a fall in luminance, each at least 10% of the brightest value (as in
    // WCAG's general flash rule). Count turning points with that hysteresis in any 1 s window.
    const window = Math.round(1 / DT);
    let worst = 0;
    for (const series of trace) {
      const top = Math.max(...series);
      const delta = 0.1 * top;
      const turns: number[] = [];
      let ref = series[0]!;
      let dir = 0;
      series.forEach((y, i) => {
        if (dir === 0) {
          if (y > ref + delta) [dir, ref] = [1, y];
          else if (y < ref - delta) [dir, ref] = [-1, y];
        } else if (dir > 0) {
          if (y > ref) ref = y;
          else if (y < ref - delta) {
            turns.push(i);
            [dir, ref] = [-1, y];
          }
        } else if (y < ref) ref = y;
        else if (y > ref + delta) {
          turns.push(i);
          [dir, ref] = [1, y];
        }
      });
      for (let i = 0; i < turns.length; i++) {
        let n = 0;
        while (i + n < turns.length && turns[i + n]! - turns[i]! < window) n++;
        worst = Math.max(worst, n / 2);
      }
    }
    expect(worst).toBeLessThanOrEqual(tuning.wake.maxFlashesPerSecond);
  });
});

describe('activation', () => {
  it('needs a 1.2 s hold beside a dormant node, on the ground; letting go drains it', () => {
    const field = new WakeField(movementRange);
    const hold = new NodeInteraction(field);
    const n = nodeById('node-cliff');
    const beside = new Vector3(n.position[0], n.position[1], n.position[2] + 2);
    let t = 0;
    const step = (held: boolean, grounded = true, at = beside) => hold.update(DT, (t += DT), at, grounded, held);

    // Out of reach, or airborne: nothing.
    for (let i = 0; i < 200; i++) expect(step(true, true, new Vector3(n.position[0], n.position[1], n.position[2] + tuning.activation.interactRadius + 1))).toBeNull();
    for (let i = 0; i < 200; i++) expect(step(true, false)).toBeNull();
    expect(field.activated.size).toBe(0);

    // Hold for half, let go: it drains back.
    for (let i = 0; i < 72; i++) step(true);
    expect(hold.charge).toBeCloseTo(0.5, 2);
    for (let i = 0; i < 72; i++) step(false);
    expect(hold.charge).toBe(0);

    // A full hold wakes it at 1.2 s.
    let steps = 0;
    let woke: string | null = null;
    while (!woke && steps < 1000) {
      woke = step(true);
      steps++;
    }
    expect(woke).toBe('node-cliff');
    expect(steps * DT).toBeCloseTo(tuning.activation.holdTime, 1);
    // Awake nodes are no longer targets.
    step(true);
    expect(hold.target).toBeNull();
  });

  it('works end to end with the real wanderer on the real chamber: walk up, hold Interact', () => {
    const h = makeHarness();
    const field = new WakeField(movementRange);
    const hold = new NodeInteraction(field);
    const n = nodeById('node-spire');
    h.player.teleport(new Vector3(n.position[0] + 6, n.position[1], n.position[2]), Math.PI / 2);
    h.run(0.5);
    expect(h.player.state).toBe('grounded');
    // Walk toward the node (-x) until it is in reach, then stop and hold Interact.
    h.view.yaw = Math.PI / 2;
    h.view.forward.set(-1, 0, 0);
    h.input.move.set(0, 1);
    h.run(3, () => hold.nodeInReach(h.abs()) !== null);
    h.input.move.set(0, 0);
    expect(hold.nodeInReach(h.abs())?.id).toBe('node-spire');
    h.input.hold('interact');
    let woke: string | null = null;
    h.run(3, () => woke !== null, () => {
      woke = hold.update(h.dt, h.time, h.abs(), h.player.state === 'grounded', h.input.isDown('interact'));
    });
    expect(woke).toBe('node-spire');
  });
});

describe('persistence', () => {
  it('reload keeps activations: woken nodes come back awake at once, with no wave', () => {
    const storage = new MemoryStorage();
    const before = new WakeField(movementRange);
    before.activate('node-cliff', 0);
    before.activate('node-far', 3);
    writeSave({ version: 1, seed: 'small-light', activatedNodes: [...before.activated], lastSafe: [1, 2, 3] }, storage);

    const save = loadSave('small-light', storage);
    expect(save?.activatedNodes).toEqual(['node-cliff', 'node-far']);
    const after = new WakeField(movementRange);
    const events: string[] = [];
    after.events = { onActivate: (n) => events.push(n.id), onEcho: (v) => events.push(v.id) };
    after.restore(save!.activatedNodes, 0);
    after.update(0, new Vector3(...movementRange.spawn.position), tuning.wake.sortInterval);

    expect([...after.activated]).toEqual(['node-cliff', 'node-far']);
    expect(events).toEqual([]);
    for (const v of after.volumes) {
      expect(v.complete).toBe(true);
      expect(edgeStrength(v, 0)).toBe(0);
      expect(waveRadius(v, 0)).toBe(v.radius);
      if (v.group > 0) expect(after.flags[v.group]).toBe(1);
    }
    // Awake from the first frame, at the node and at a far echo.
    const far = nodeById('node-far');
    expect(after.wakeAt(new Vector3(...far.position), 0).wake).toBe(1);
    expect(after.wakeAt(new Vector3(...far.echoes[0]!.position), 0).wake).toBe(1);
    // The sleeping node stays asleep.
    expect(after.wakeAt(new Vector3(...nodeById('node-spire').position), 0).wake).toBe(0);
  });

  it('tolerates missing, broken or foreign saves', () => {
    expect(loadSave('small-light', null)).toBeNull();
    const storage = new MemoryStorage();
    storage.setItem('small-light:save:v1:small-light', '{not json');
    expect(loadSave('small-light', storage)).toBeNull();
    // A save from before M3 has no world: it belongs to the test chamber, not the well (D68).
    storage.setItem('small-light:save:v1:small-light', JSON.stringify({ version: 1, seed: 'small-light', activatedNodes: ['node-cliff'], lastSafe: [0, 999, 0] }));
    expect(loadSave('small-light', storage)).toBeNull();
    storage.setItem('small-light:save:v1:small-light', JSON.stringify({ version: 1, seed: 'small-light', world: 'well', activatedNodes: ['node-cliff', 7, 'gone'], lastSafe: null }));
    const save = loadSave('small-light', storage)!;
    const field = new WakeField(movementRange);
    field.restore(save.activatedNodes, 0);
    expect([...field.activated]).toEqual(['node-cliff']);
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => undefined };
    expect(loadSave('small-light', throwing)).toBeNull();
    expect(writeSave({ version: 1, seed: 'x', activatedNodes: [], lastSafe: null }, throwing)).toBe(false);
  });
});

describe('cost', () => {
  it('the CPU side of 24 volumes (update, sort, uniform fill) stays far under 1 ms', async () => {
    const { updateWakeUniforms } = await import('../src/wake/wakeMaterial');
    const many: NodeDef[] = Array.from({ length: 24 }, (_, i) => ({ id: `n${i}`, kind: 'beacon', position: [i * 200, 0, 0], wakeRadius: 300, echoes: [] }));
    const field = new WakeField({ ...movementRange, nodes: many });
    many.forEach((n, i) => field.activate(n.id, i * 0.1));
    const cam = new Vector3();
    const offset = new Vector3();
    const frames = 2000;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      field.update(f / 60, cam, tuning.wake.sortInterval);
      updateWakeUniforms(field, f / 60, offset);
    }
    const perFrame = (performance.now() - t0) / frames;
    expect(field.uploaded).toHaveLength(24);
    expect(perFrame).toBeLessThan(0.1);
  });
});
