import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { tuning } from '../src/tuning';
import { emptyRayHit } from '../src/world/collision';
import type { Mover } from '../src/world/movers';
import { makeHarness } from './helpers';

/** Playtest 2 environment (D49): the spire, the girders, pendulums and barges. */
describe('big structures', () => {
  it('the spire stands 1500 m tall with balconies to land on and its own updraft', () => {
    const h = makeHarness();
    const hit = emptyRayHit();
    const down = new Vector3(0, -1, 0);
    // Straight down onto the spire's roof.
    const top = h.physics.collision.raycast(new Vector3(-330, 1700, -2300).sub(h.origin.offset), down, 400, hit);
    expect(top?.point.clone().add(h.origin.offset).y).toBeCloseTo(1500, 0);
    // The first balcony (north face, 150 m) is walkable ground.
    const balcony = h.physics.collision.raycast(new Vector3(-330, 200, -2372).sub(h.origin.offset), down, 100, hit);
    expect(balcony?.point.clone().add(h.origin.offset).y).toBeCloseTo(150, 0);
    expect(h.physics.updrafts.sample(new Vector3(-470, 1200, -2140).sub(h.origin.offset))).toBeGreaterThan(15);
  });

  it('the updrafts lift a glider far higher than before', () => {
    const h = makeHarness();
    h.player.startGlide(new Vector3(0, 60, -260), tuning.glide.cruiseSpeed, 0);
    let top = 0;
    // Circle in the column.
    h.input.move.set(1, 0);
    h.run(60, undefined, () => {
      top = Math.max(top, h.abs().y);
    });
    expect(top).toBeGreaterThan(700);
  });
});

describe('moving things', () => {
  function pendulum(): { h: ReturnType<typeof makeHarness>; m: Mover } {
    const h = makeHarness({ updrafts: false });
    const m = h.physics.movers.find((x) => x.id === 'pendulum-chasm')!;
    return { h, m };
  }

  it('pendulums swing with the period of their cable, and their velocity matches their motion', () => {
    const { m } = pendulum();
    const L = (m.def as { length: number }).length;
    expect(m.period).toBeCloseTo(2 * Math.PI * Math.sqrt(L / tuning.grounded.gravity), 6);
    const a = new Vector3();
    const b = new Vector3();
    const v = new Vector3();
    for (const t of [0, 7, 19, 33]) {
      m.update(t);
      m.center(a);
      m.getVelocity(v);
      m.update(t + 0.001);
      m.center(b);
      expect(b.sub(a).divideScalar(0.001).distanceTo(v)).toBeLessThan(0.05);
    }
    // It really swings: hundreds of meters side to side, fast through the bottom.
    let minX = Infinity;
    let maxX = -Infinity;
    let fastest = 0;
    for (let t = 0; t < m.period; t += 0.5) {
      m.update(t);
      m.center(a);
      minX = Math.min(minX, a.x);
      maxX = Math.max(maxX, a.x);
      fastest = Math.max(fastest, m.getVelocity(v).length());
    }
    expect(maxX - minX).toBeGreaterThan(800);
    expect(fastest).toBeGreaterThan(35);
  });

  it('barges circle at their speed, and their velocity matches their motion', () => {
    const h = makeHarness({ updrafts: false });
    const barges = h.physics.movers.filter((x) => x.def.kind === 'orbit');
    expect(barges.length).toBe(5);
    const a = new Vector3();
    const b = new Vector3();
    const v = new Vector3();
    for (const m of barges) {
      m.update(12);
      m.center(a);
      m.getVelocity(v);
      m.update(12.001);
      m.center(b);
      expect(b.sub(a).divideScalar(0.001).distanceTo(v)).toBeLessThan(0.05);
    }
  });

  it('the rope ties onto a swinging weight and the wanderer flies along with it, then lets go into a glide', () => {
    const { h, m } = pendulum();
    // Glide alongside the weight as it passes the bottom of its swing.
    for (let i = 0; i < 2000 && m.getVelocity(new Vector3()).x < 40; i++) h.physics.fixedUpdate(h.dt);
    const c = m.center(new Vector3());
    const v = m.getVelocity(new Vector3());
    h.player.startGlide(c.clone().add(new Vector3(0, 30, 40)), 40, Math.atan2(-v.x, -v.z));
    expect(h.grappleOnto(m as never)).toBe(true);
    expect(h.player.tow?.target.kind).toBe('mover');
    h.run(1.5);
    expect(h.player.state).toBe('towed');
    const mv = m.getVelocity(new Vector3());
    expect(h.player.velocity.clone().sub(mv).length()).toBeLessThan(mv.length() * 0.6);
    h.input.hold('grapple', false);
    h.run(h.dt);
    expect(h.player.state).toBe('gliding');
  });
});
