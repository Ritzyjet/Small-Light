import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { Rng } from '../src/core/rng';
import { handsOffAngle, trimAngle } from '../src/player/glideModel';
import { SpeedStreaks } from '../src/render/effects';
import { applyProfile } from '../src/trials/profile';
import { tuning } from '../src/tuning';
import { makeHarness } from './helpers';
import type { Harness } from './helpers';

/**
 * The trials movement pass (D157-D161), on the real test-chamber collision at the real fixed rate.
 * Glider feel (D157) is the trials profile only; the wall unfurl (D158, in wall.test.ts), rope
 * tension (D159), sling release (D160) and wind direction (D161) apply to both modes.
 */
const DEG = Math.PI / 180;
type Node = Record<string, unknown>;
const story = JSON.parse(JSON.stringify(tuning)) as Node;

function withTrials(): void {
  beforeEach(() => applyProfile(tuning as unknown as Node, tuning.trials.overrides as unknown as Node));
  afterEach(() => applyProfile(tuning as unknown as Node, story));
}

/** Dives `drop` m from a cruise glide in open air, then pulls up: the height won from the bottom to the apex. */
function diveAndPullUp(drop = 300): number {
  const h = makeHarness({ updrafts: false });
  h.player.startGlide(new Vector3(0, 1000, -200), tuning.glide.cruiseSpeed, 0);
  const y0 = h.abs().y;
  h.input.move.set(0, 1);
  h.run(30, () => y0 - h.abs().y >= drop);
  h.input.move.set(0, -1);
  let lowest = h.abs().y;
  let highest = -Infinity;
  h.run(20, undefined, () => {
    const y = h.abs().y;
    lowest = Math.min(lowest, y);
    if (h.player.glidePitch > 0) highest = Math.max(highest, y);
  });
  return highest - lowest;
}

/** Glides toward an anchor on the cliff face, ropes onto it, and lets the swing run until it is taut. */
function swing(h: Harness): void {
  h.player.startGlide(new Vector3(60, 250, -140), 30, Math.PI / 2); // heading -x, toward the face's anchor
  expect(h.grappleOnto(new Vector3(0, 300, -99.5))).toBe(true);
}

const storyPullUp = diveAndPullUp();

describe('story glider is unchanged by the pass (D157)', () => {
  it('trims to cruise with no input, turns cost nothing, and furling is a plain fall', () => {
    expect(handsOffAngle()).toBe(trimAngle());
    expect(tuning.glide.turnDragPerRad).toBe(0);
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1200, -200), 30, 0);
    h.run(1);
    h.input.press('jump');
    h.run(h.dt);
    expect(h.player.state).toBe('falling');
    expect(h.player.tucked).toBe(false);
  });
});

describe('trials glider: heavier, height is speed (D157)', () => {
  withTrials();

  it('glides about 9:1 at trim', () => {
    const ratio = 1 / Math.tan(-trimAngle());
    expect(ratio).toBeGreaterThanOrEqual(8);
    expect(ratio).toBeLessThanOrEqual(10);
  });

  it('hands off, speed bleeds slowly and never trims back up to cruise', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1200, -200), 30, 0);
    const speeds: number[] = [];
    h.run(8, undefined, () => {
      if (Math.round(h.time / h.dt) % Math.round(1 / h.dt) === 0) speeds.push(h.player.glideSpeed);
    });
    // Falling every second (slowly: under 2.5 m/s each) until the stall speed.
    for (let i = 1; i < speeds.length && speeds[i - 1]! > tuning.glide.minSpeed; i++) {
      expect(speeds[i]!).toBeLessThan(speeds[i - 1]!);
      expect(speeds[i - 1]! - speeds[i]!).toBeLessThan(2.5);
    }
    // From below cruise it does not climb back to cruise either.
    const slow = makeHarness({ updrafts: false });
    slow.player.startGlide(new Vector3(0, 1200, -200), 20, 0);
    slow.run(6);
    expect(slow.player.glideSpeed).toBeLessThan(tuning.glide.cruiseSpeed - 2);
  });

  it('banking costs speed in proportion to the bank angle', () => {
    const lost = (bank: number) => {
      const h = makeHarness({ updrafts: false });
      h.player.startGlide(new Vector3(0, 1200, -200), 40, 0);
      h.input.move.set(bank, 0);
      h.run(3);
      return 40 - h.player.glideSpeed;
    };
    const straight = lost(0);
    const half = lost(0.5) - straight;
    const full = lost(1) - straight;
    expect(half).toBeGreaterThan(2);
    expect(full).toBeGreaterThan(half * 1.6);
  });

  it('pull-ups lose more energy than in the story, but a dive and pull-up still pays', () => {
    const trialsPullUp = diveAndPullUp();
    expect(trialsPullUp).toBeLessThan(storyPullUp * 0.95);
    expect(trialsPullUp).toBeGreaterThan(tuning.acceptance.m1.minPullUpGain * 0.6);
  });

  it('stalls sooner when slow', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1200, -200), 22, 0, 20 * DEG);
    h.input.move.set(0, -1);
    h.run(5, () => h.player.stalled);
    expect(h.player.stalled).toBe(true);
    expect(h.player.glideSpeed).toBeGreaterThan(story.glide ? (story.glide as { minSpeed: number }).minSpeed : 14);
  });

  it('furling mid-flight tucks into a dive: harder gravity, a higher terminal speed, the run kept', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1700, -200), 30, 0, 0);
    h.run(h.dt);
    h.input.press('jump');
    h.run(h.dt);
    expect(h.player.state).toBe('falling');
    expect(h.player.tucked).toBe(true);
    const tucks = h.player.tuckEvents;
    expect(tucks).toBe(1);
    h.run(2);
    const v = h.player.velocity;
    // A plain fall gains 19.6 m/s down in 2 s; tucked gains far more, and keeps most of its run.
    expect(-v.y).toBeGreaterThan(tuning.grounded.gravity * 2 * 1.4);
    expect(Math.hypot(v.x, v.z)).toBeGreaterThan(30 * 0.8);
    h.run(8);
    expect(h.player.state).toBe('falling');
    expect(h.player.velocity.length()).toBeGreaterThan(tuning.falling.terminalSpeed);
    expect(h.player.velocity.length()).toBeLessThanOrEqual(tuning.falling.tuckTerminalSpeed + 1e-6);
  });

  it('unfurling out of a tucked dive and pulling up slingshots high', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1700, -200), 30, 0, 0);
    h.run(h.dt);
    h.input.press('jump');
    h.run(4);
    h.input.press('jump');
    h.run(tuning.glide.unfurlTime + 0.05);
    expect(h.player.state).toBe('gliding');
    expect(h.player.tucked).toBe(false);
    expect(h.player.glideSpeed).toBeGreaterThan(60);
    h.input.move.set(0, -1);
    let lowest = h.abs().y;
    let highest = -Infinity;
    h.run(15, undefined, () => {
      const y = h.abs().y;
      lowest = Math.min(lowest, y);
      if (h.player.glidePitch > 0) highest = Math.max(highest, y);
    });
    expect(highest - lowest).toBeGreaterThan(100);
  });
});

describe('rope tension (D159)', () => {
  it('slack while closing on the anchor, then taut: tension follows distance over length from 0.8 to 1', () => {
    const h = makeHarness({ updrafts: false });
    swing(h);
    let minTension = Infinity;
    let maxTension = 0;
    const events = h.player.ropeTautEvents;
    h.run(4, undefined, () => {
      if (!h.player.tow) return;
      minTension = Math.min(minTension, h.player.ropeTension);
      maxTension = Math.max(maxTension, h.player.ropeTension);
    });
    expect(minTension).toBe(0);
    expect(maxTension).toBeGreaterThan(0.99);
    expect(h.player.ropeTautEvents).toBeGreaterThan(events);
    // The mapping itself.
    h.player.ropeRatio = 0.79;
    expect(h.player.ropeTension).toBe(0);
    h.player.ropeRatio = 0.9;
    expect(h.player.ropeTension).toBeCloseTo(0.5, 5);
    h.player.ropeRatio = 1;
    expect(h.player.ropeTension).toBe(1);
  });
});

describe('the sling release (D160)', () => {
  it("lets go along the swing's tangent with the attitude from the velocity, carrying its rotation", () => {
    const h = makeHarness({ updrafts: false });
    swing(h);
    // Let go once the rope has held taut for 0.15 s, so the measured turn rate has settled.
    let tautFor = 0;
    h.run(10, () => {
      tautFor = h.player.ropeTaut ? tautFor + h.dt : 0;
      return tautFor >= 0.15;
    });
    expect(h.player.ropeTaut).toBe(true);
    const anchor = h.player.tow!.target.getPoint(new Vector3());
    const r = h.player.hand(new Vector3()).sub(anchor);
    const v = h.player.velocity.clone();
    const omega = new Vector3().crossVectors(r, v).divideScalar(r.lengthSq());
    // The measured turn rate of the flight on the rope agrees with the swing's.
    expect(h.player.angularVelocity.length()).toBeGreaterThan(omega.length() * 0.6);
    h.input.hold('grapple', false);
    h.run(h.dt);
    expect(h.player.state).toBe('gliding');
    const out = h.player.glideVelocity(new Vector3());
    // Nothing left heading away from the anchor.
    expect(out.dot(r) / r.length()).toBeLessThan(0.5);
    // Attitude straight from the velocity, and the swing's rates carried.
    expect(h.player.releaseFade).toBeGreaterThan(0);
    expect(h.player.carriedRates.length()).toBeGreaterThan(omega.length() * 0.5);
    const pitch0 = h.player.glidePitch;
    h.run(0.1);
    // No snap toward the hands-off attitude: over 0.1 s the pitch moves by the carried rate, not 140°/s.
    const expected = pitch0 + h.player.carriedRates.x * 0.1;
    expect(Math.abs(h.player.glidePitch - expected)).toBeLessThan(3 * DEG + Math.abs(h.player.carriedRates.x) * 0.05);
    h.run(tuning.glide.releaseFadeTime);
    expect(h.player.releaseFade).toBe(0);
  });
});

describe('wind direction (D161)', () => {
  const flowFor = (velocity: Vector3, bank = 0, enabled = true) => {
    const scene = new Scene();
    const streaks = new SpeedStreaks(scene, new Rng('t').fork('streaks'));
    const camera = new PerspectiveCamera();
    for (let i = 0; i < 120; i++) streaks.update(1 / 60, camera, velocity.length(), enabled, velocity, bank);
    return { flow: streaks.flow.clone(), visible: scene.children.some((c) => c.visible) };
  };

  it('streaks stream up past a dive, down past a climb, and sideways in a bank', () => {
    // Camera looking along -z. Travel down and ahead: the air (and streaks) flow up.
    expect(flowFor(new Vector3(0, -40, -40)).flow.y).toBeLessThan(-0.3);
    expect(flowFor(new Vector3(0, 30, -40)).flow.y).toBeGreaterThan(0.3);
    expect(flowFor(new Vector3(0, 0, -60), 0.8).flow.x).toBeGreaterThan(0.2);
    expect(flowFor(new Vector3(0, 0, -60), -0.8).flow.x).toBeLessThan(-0.2);
    const level = flowFor(new Vector3(0, 0, -60)).flow;
    expect(level.z).toBeCloseTo(-1, 5);
  });

  it('Reduce motion hides the streaks but the wind still gets the flow', () => {
    const off = flowFor(new Vector3(0, -40, -40), 0, false);
    expect(off.visible).toBe(false);
    expect(off.flow.y).toBeLessThan(-0.3);
    expect(flowFor(new Vector3(0, -40, -40)).visible).toBe(true);
  });
});
