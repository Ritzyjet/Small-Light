import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { tuning } from '../src/tuning';
import { makeHarness } from './helpers';
import type { Harness } from './helpers';

/**
 * Wall running and the slow climb (D46), on the real test-chamber collision.
 * The cliff block's north face is the plane z = -100, from x = -150 to 150, rising 320 m.
 */
const W = tuning.wall;
const FACE_Z = -100;

/** Gliding east along the cliff's north face, just off it. */
function glideAlongFace(h: Harness, x = -100, speed = tuning.glide.cruiseSpeed): void {
  h.player.startGlide(new Vector3(x, 200, FACE_Z - tuning.capsule.radius - 0.4), speed, -Math.PI / 2);
}

/** Stands facing a wall (view yaw so that "forward" points at -normal). */
function standFacing(h: Harness, abs: Vector3, normal: Vector3): void {
  h.player.teleport(abs);
  h.view.yaw = Math.atan2(normal.x, normal.z);
  h.view.forward.set(-normal.x, 0, -normal.z);
  h.run(0.2);
}

describe('wall running', () => {
  it('gliding close along a wall starts a run that keeps the speed and holds height at first', () => {
    const h = makeHarness({ updrafts: false });
    glideAlongFace(h);
    h.run(0.2, () => h.player.state === 'wallrunning');
    expect(h.player.state).toBe('wallrunning');
    expect(h.player.wallNormal.z).toBeLessThan(-0.9);
    expect(h.player.sailOpen).toBeLessThanOrEqual(1);
    const y0 = h.abs().y;
    h.run(W.runStickTime * 0.9);
    expect(h.player.state).toBe('wallrunning');
    expect(Math.abs(h.abs().y - y0)).toBeLessThan(3);
    expect(h.player.velocity.x).toBeGreaterThan(tuning.glide.cruiseSpeed * 0.9);
    // Keeps running along the face, not into or away from it.
    expect(Math.abs(h.abs().z - (FACE_Z - tuning.capsule.radius))).toBeLessThan(0.6);
  });

  it('a run builds speed like a dive, and rushes louder and wider than its speed (D52)', () => {
    const h = makeHarness({ updrafts: false });
    glideAlongFace(h, -140, 20);
    h.run(0.2, () => h.player.state === 'wallrunning');
    const v0 = h.player.speed;
    h.run(1.5);
    expect(h.player.state).toBe('wallrunning');
    expect(h.player.speed).toBeGreaterThan(v0 + W.runBoost * 1.5 * 0.8);
    expect(h.player.rushSpeed).toBeCloseTo(h.player.speed * W.rushMultiplier, 5);
  });

  it('running off the end of the wall carries on as a fall at speed; Space then unfurls into a glide', () => {
    const h = makeHarness({ updrafts: false });
    glideAlongFace(h, 100, 30);
    h.run(0.2, () => h.player.state === 'wallrunning');
    expect(h.player.state).toBe('wallrunning');
    h.run(3, () => h.player.state !== 'wallrunning');
    expect(h.player.state).toBe('falling');
    expect(h.abs().x).toBeGreaterThan(149);
    expect(h.player.velocity.length()).toBeGreaterThan(25);
    h.input.press('jump');
    h.run(tuning.glide.unfurlTime + 0.1);
    expect(h.player.state).toBe('gliding');
    expect(h.player.glideSpeed).toBeGreaterThan(20);
  });

  it('Space unfurls straight off the wall: a glide at once, the speed along it kept, pushed out a little (D158)', () => {
    const h = makeHarness({ updrafts: false });
    glideAlongFace(h);
    h.run(0.3, () => h.player.state === 'wallrunning');
    const along = h.player.velocity.x;
    h.input.press('jump');
    h.run(h.dt);
    expect(h.player.state).toBe('gliding');
    expect(h.player.sailOpen).toBe(1);
    const v = h.player.glideVelocity(new Vector3());
    // The face's outward normal is -z.
    expect(-v.z).toBeGreaterThan(W.unfurlPush * 0.9);
    expect(-v.z).toBeLessThan(W.unfurlPush * 1.5);
    expect(v.x).toBeCloseTo(along, 0);
    // No re-attach to the same wall, during the cooldown or after it.
    h.run(W.runCooldown + 0.4, () => h.player.state === 'wallrunning');
    expect(h.player.state).toBe('gliding');
  });

  it('a run slows to a stop or gravity takes over within its time limit, never sticking forever', () => {
    const h = makeHarness({ updrafts: false });
    glideAlongFace(h, -140, 14);
    h.run(0.3, () => h.player.state === 'wallrunning');
    expect(h.player.state).toBe('wallrunning');
    h.run(W.runMaxTime + 0.5, () => h.player.state !== 'wallrunning');
    expect(h.player.state).not.toBe('wallrunning');
  });

  it('flying straight at a wall does not run on it', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 200, FACE_Z - 20), tuning.glide.cruiseSpeed, Math.PI); // heading +z, into the face
    h.run(2, () => h.player.state === 'wallrunning');
    expect(h.player.state).not.toBe('wallrunning');
  });
});

describe('climbing', () => {
  it('pressing into a tall wall grabs it; W climbs slowly, S climbs down to the floor', () => {
    const h = makeHarness({ updrafts: false });
    standFacing(h, new Vector3(0, 0, FACE_Z - 1), new Vector3(0, 0, -1));
    expect(h.player.state).toBe('grounded');
    h.input.move.set(0, 1);
    h.run(W.climbGrabTime + 0.2, () => h.player.state === 'climbing');
    expect(h.player.state).toBe('climbing');
    const y0 = h.abs().y;
    h.run(3);
    const climbed = h.abs().y - y0;
    expect(climbed).toBeGreaterThan(W.climbSpeed * 3 * 0.85);
    expect(climbed).toBeLessThan(W.climbSpeed * 3 * 1.05);
    // Across the face too.
    h.input.move.set(1, 0);
    const x0 = h.abs().x;
    h.run(1);
    expect(Math.abs(h.abs().x - x0)).toBeGreaterThan(W.climbSpeed * 0.8);
    h.input.move.set(0, -1);
    h.run(6, () => h.player.state === 'grounded');
    expect(h.player.state).toBe('grounded');
  });

  it('climbing past a top edge pulls up onto it', () => {
    const h = makeHarness({ updrafts: false });
    // The 2.1 m block at the top of the steps on the cliff: its east face is x = 63.
    standFacing(h, new Vector3(64, 320, 141), new Vector3(1, 0, 0));
    h.input.move.set(0, 1);
    h.run(3, () => h.player.state === 'grounded' && h.abs().y > 321);
    expect(h.player.state).toBe('grounded');
    expect(h.abs().y).toBeCloseTo(322.1, 1);
    expect(h.abs().x).toBeLessThan(63);
  });

  it('Space pushes off the wall into a fall', () => {
    const h = makeHarness({ updrafts: false });
    standFacing(h, new Vector3(0, 0, FACE_Z - 1), new Vector3(0, 0, -1));
    h.input.move.set(0, 1);
    h.run(2);
    expect(h.player.state).toBe('climbing');
    h.input.move.set(0, 0);
    h.input.press('jump');
    h.run(h.dt);
    expect(h.player.state).toBe('falling');
    expect(h.player.velocity.z).toBeLessThan(0);
    h.run(2, () => h.player.state === 'grounded');
    expect(h.player.state).toBe('grounded');
  });

  it('a slow fall against a wall, pushing into it, grabs on', () => {
    const h = makeHarness({ updrafts: false });
    standFacing(h, new Vector3(0, 30, FACE_Z - 0.6), new Vector3(0, 0, -1));
    h.player.teleport(new Vector3(0, 30, FACE_Z - 0.6));
    h.player.state = 'falling';
    h.input.move.set(0, 1);
    h.run(1, () => h.player.state === 'climbing');
    expect(h.player.state).toBe('climbing');
    expect(h.abs().y).toBeGreaterThan(20);
  });
});
