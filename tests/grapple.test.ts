import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { tuning } from '../src/tuning';
import { movementRange } from '../src/data/districts/movementRange';
import { RailLoop } from '../src/world/train';
import type { Train } from '../src/world/train';
import { makeHarness } from './helpers';
import type { Harness } from './helpers';

/**
 * Grapple (D40), coaster train (D39) and real stalls (D41), alone and together, on the real
 * test-chamber collision at the real fixed rate.
 */
const G = tuning.grapple;
const A = tuning.acceptance.m1;
const DEG = Math.PI / 180;

/** Stands the wanderer still in mid-air (falling from rest). */
function hangAt(h: Harness, abs: Vector3): void {
  h.player.teleport(abs);
  h.player.state = 'falling';
}

/** Distance along the track of its steepest drop. */
function steepestDrop(rail: RailLoop): number {
  const p = new Vector3();
  const t = new Vector3();
  let best = 0;
  let at = 0;
  for (let s = 0; s < rail.length; s += 5) {
    rail.sample(s, p, t);
    if (t.y < best) {
      best = t.y;
      at = s;
    }
  }
  return at;
}

/** Puts the train so its lead car reaches the track point at `s` in about `seconds`. */
function placeTrainBefore(train: Train, s: number, metres: number): void {
  train.distance = (s - metres + train.rail.length) % train.rail.length;
  train.fixedUpdate(0);
}

describe('grapple: the rope', () => {
  it('every press fires a visible rope, even at nothing; a miss reels back in', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1200, -2000), tuning.glide.cruiseSpeed, 0);
    h.aimAt(h.abs().add(new Vector3(0, 500, 0))); // straight up: open air
    h.input.hold('grapple');
    h.run(h.dt);
    expect(h.player.shot).not.toBeNull();
    let longest = 0;
    h.run(1.5, () => h.player.shot === null, () => {
      if (h.player.shot?.phase === 'out') longest = Math.max(longest, h.player.shot.length);
      if (h.player.shot) expect(h.player.ropeEnd(new Vector3())).not.toBeNull();
    });
    expect(h.player.state).toBe('gliding');
    expect(longest).toBeGreaterThan(G.range * 0.95);
    expect(h.player.shot).toBeNull();

    // Press, let go, press again: each press is a new shot, with next to no cooldown.
    h.input.hold('grapple', false);
    h.run(0.05);
    const shots = new Set<object>();
    for (let i = 0; i < 4; i++) {
      h.input.hold('grapple');
      h.run(h.dt);
      if (h.player.shot) shots.add(h.player.shot);
      h.input.hold('grapple', false);
      h.run(Math.max(G.cooldown, 0.05) + 0.25);
    }
    expect(shots.size).toBe(4);
  });

  it('ties onto any solid geometry, with no cone: here a cliff face behind and to the side', () => {
    const h = makeHarness({ updrafts: false });
    // Flying east past the cliff's north face; the anchor point is back over the left shoulder.
    h.player.startGlide(new Vector3(60, 250, -150), tuning.glide.cruiseSpeed, -Math.PI / 2);
    const anchor = new Vector3(0, 270, -99.5);
    expect(h.grappleOnto(anchor)).toBe(true);
    expect(h.player.tow?.target.kind).toBe('anchor');
    const tied = h.player.tow!.target.getPoint(new Vector3()).add(h.origin.offset);
    expect(tied.z).toBeCloseTo(-100, 0);
  });

  it('a static anchor swings like a pendulum, the rope never stretches, and letting go keeps the momentum', () => {
    const h = makeHarness({ updrafts: false });
    // Hang 40 m out along the cliff face, level with an anchor on it, and drop into the swing.
    hangAt(h, new Vector3(40, 290, -103));
    expect(h.grappleOnto(new Vector3(0, 300, -99.5))).toBe(true);
    const rope = h.player.tow!.ropeLength;
    let maxStretch = 0;
    let lowest = Infinity;
    let speedAtBottom = 0;
    h.run(6, () => h.player.velocity.y > 0.5 && h.abs().y > lowest + 0.2, () => {
      const hand = h.player.hand(new Vector3());
      maxStretch = Math.max(maxStretch, hand.distanceTo(h.player.tow!.target.getPoint(new Vector3())) - h.player.tow!.ropeLength);
      const y = h.abs().y;
      if (y < lowest) {
        lowest = y;
        speedAtBottom = h.player.velocity.length();
      }
    });
    expect(maxStretch).toBeLessThan(0.05);
    // A pendulum from level: the bottom speed is close to √(2·g·drop).
    const drop = 290 - lowest;
    expect(drop).toBeGreaterThan(rope * 0.6);
    expect(speedAtBottom).toBeGreaterThan(Math.sqrt(2 * tuning.grounded.gravity * drop) * 0.85);

    // Let go on the way up: the release keeps the swing's speed and direction exactly.
    const before = h.player.velocity.clone();
    h.input.hold('grapple', false);
    h.run(h.dt);
    expect(h.player.state).toBe('gliding');
    expect(h.player.lastReleaseSpeed).toBeCloseTo(before.length(), 5);
    expect(h.player.glideVelocity(new Vector3()).normalize().dot(before.clone().normalize())).toBeGreaterThan(0.999);
  });

  it('swinging on a static anchor gains energy: each swing flings harder (D51)', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(60, 250, -140), 30, -Math.PI / 2);
    expect(h.grappleOnto(new Vector3(0, 300, -99.5))).toBe(true);
    const energy = () => h.player.velocity.lengthSq() / 2 + tuning.grounded.gravity * h.abs().y;
    h.run(0.3);
    const e0 = energy();
    let taut = 0;
    h.run(4, undefined, () => {
      if (h.player.ropeTaut) taut++;
    });
    expect(taut).toBeGreaterThan(0);
    expect(energy()).toBeGreaterThan(e0 + 200);
    expect(h.player.catchCount).toBe(0);
  });

  it('Shift reels in on a static anchor, and the rope never pays out by itself (D45)', () => {
    const h = makeHarness({ updrafts: false });
    hangAt(h, new Vector3(20, 280, -103));
    expect(h.grappleOnto(new Vector3(0, 300, -99.5))).toBe(true);
    const start = h.player.tow!.ropeLength;
    h.input.hold('stride');
    h.run(1);
    h.input.hold('stride', false);
    expect(h.player.tow!.ropeLength).toBeLessThan(start - G.reelSpeed * 0.9);
    const reeled = h.player.tow!.ropeLength;
    h.input.move.set(0, -1); // S pitches the sail now; it does not let rope out
    h.run(2);
    expect(h.player.tow!.ropeLength).toBeCloseTo(reeled, 5);
  });

  it('on the rope the sail keeps the glide controls: A/D bank and mouse turns, like free flight (D45)', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(60, 250, -150), tuning.glide.cruiseSpeed, -Math.PI / 2);
    expect(h.grappleOnto(new Vector3(0, 300, -99.5))).toBe(true);
    expect(h.player.state).toBe('towed');
    h.input.move.set(1, 0);
    h.run(0.5);
    expect(h.player.bank).toBeGreaterThan(20 * DEG);
    const heading = h.player.heading;
    h.player.queueLook(0.3, 0);
    h.run(h.dt);
    expect(Math.abs(h.player.heading - heading)).toBeGreaterThan(0.05);
  });
});

describe('coaster train', () => {
  const rail = new RailLoop(movementRange.rails[0]!);

  it('is a real coaster: steep drops and climbs, banked turns, fast in the dips and slow over crests', () => {
    const p = new Vector3();
    const t = new Vector3();
    const u = new Vector3();
    let steepestDown = 0;
    let steepestUp = 0;
    let maxBank = 0;
    let lowest = Infinity;
    for (let s = 0; s < rail.length; s += 2) {
      rail.sample(s, p, t);
      rail.upAt(s, u);
      steepestDown = Math.min(steepestDown, Math.asin(t.y) / DEG);
      steepestUp = Math.max(steepestUp, Math.asin(t.y) / DEG);
      const side = new Vector3().crossVectors(t, new Vector3(0, 1, 0)).normalize();
      maxBank = Math.max(maxBank, Math.abs(Math.asin(u.dot(side))) / DEG);
      lowest = Math.min(lowest, p.y);
      // Inside the chamber, clear of the walls' ribs, well above the floor.
      expect(Math.abs(p.x)).toBeLessThan(1400);
      expect(p.z).toBeLessThan(-400);
      expect(p.z).toBeGreaterThan(-6300);
    }
    expect(steepestDown).toBeLessThan(-45);
    expect(steepestUp).toBeGreaterThan(30);
    expect(maxBank).toBeGreaterThan(30);
    expect(lowest).toBeGreaterThan(20);
    expect(rail.speedAtHeight(rail.bottomY)).toBeGreaterThan(2.5 * rail.speedAtHeight(rail.topY));
    expect(rail.speedAtHeight(rail.bottomY)).toBeGreaterThan(80);
  });

  it('the train speeds up down the big drop', () => {
    const h = makeHarness({ updrafts: false });
    const train = h.physics.trains[0]!;
    const drop = steepestDrop(train.rail);
    placeTrainBefore(train, drop, 300);
    const atTop = train.speed;
    h.run(8, () => train.carDistance(2) > drop + 200);
    expect(train.speed).toBeGreaterThan(atTop + 25);
  });
});

/** Runs until the towing car has come out of the big drop and is level again (the bottom). */
function runToBottom(h: Harness, train: Train, car: Train['cars'][number], drop: number): void {
  const v = new Vector3();
  h.run(15, () => train.carDistance(car.index) > drop && car.getVelocity(v).y > -5);
}

describe('grapple onto the train', () => {
  /** On the train as it goes over the crest and down the big drop. */
  function towDownTheDrop() {
    const h = makeHarness({ updrafts: false });
    const train = h.physics.trains[0]!;
    const drop = steepestDrop(train.rail);
    placeTrainBefore(train, drop, 450);
    const car = train.cars[1]!;
    h.glideBeside(car, 35, 20);
    expect(h.grappleOnto(car)).toBe(true);
    return { h, train, car, drop };
  }

  it('drags the player to the car velocity fast, and follows its direction changes over the crest and down', () => {
    const { h, car } = towDownTheDrop();
    const cv = new Vector3();
    const first = car.getVelocity(new Vector3()).normalize();
    let matched = 0;
    let steps = 0;
    let turned = 0;
    h.run(2.5);
    h.run(6, undefined, () => {
      car.getVelocity(cv);
      steps++;
      const pv = h.player.velocity;
      if (pv.clone().normalize().dot(cv.clone().normalize()) > 0.95 && Math.abs(pv.length() - cv.length()) < cv.length() * 0.15) matched++;
      turned = Math.max(turned, Math.acos(Math.min(1, cv.clone().normalize().dot(first))) / DEG);
    });
    expect(h.player.state).toBe('towed');
    expect(turned).toBeGreaterThan(30); // the car's direction really changed (over the crest, down the drop)
    expect(matched / steps).toBeGreaterThan(0.9);
  });

  it("letting go at the bottom of the drop slingshots into flight along the car’s current direction", () => {
    const { h, train, car, drop } = towDownTheDrop();
    runToBottom(h, train, car, drop);
    const carVel = car.getVelocity(new Vector3());
    const towed = h.player.velocity.clone();
    h.input.hold('grapple', false);
    h.run(h.dt);
    expect(h.player.state).toBe('gliding');
    const release = h.player.glideVelocity(new Vector3());
    // Much faster than both the tow and the car, up to the cap, and thrown along the car's heading and up.
    expect(h.player.lastReleaseSpeed).toBeGreaterThan(Math.min(G.releaseSpeedCap * 0.98, carVel.length() * 1.3));
    expect(h.player.lastReleaseSpeed).toBeGreaterThan(Math.min(G.releaseSpeedCap * 0.98, towed.length() + 15));
    expect(h.player.lastReleaseSpeed).toBeGreaterThan(3 * tuning.glide.cruiseSpeed);
    expect(release.clone().normalize().dot(carVel.clone().normalize())).toBeGreaterThan(0.8);
    expect(release.y).toBeGreaterThan(towed.y);
  });

  it('after a fast release the glide carries on without stalling, and a pull-up turns that speed into big height', () => {
    const { h, train, car, drop } = towDownTheDrop();
    runToBottom(h, train, car, drop);
    h.input.hold('grapple', false);
    h.run(h.dt);
    const y0 = h.abs().y;
    h.input.move.set(0, -1); // pull up
    let top = y0;
    h.run(10, () => h.player.state !== 'gliding', () => {
      top = Math.max(top, h.abs().y);
    });
    expect(top - y0).toBeGreaterThan(150);
    // Coming out of the zoom climb it stalls at the top, as it should, and comes back by diving.
    h.input.move.set(0, 1);
    h.run(A.maxDiveStallRecoverySeconds + 1, () => !h.player.stalled);
    expect(h.player.stalled).toBe(false);
    h.input.move.set(0, 0);
    h.run(5);
    // The chamber is dense now (D53): it may also have met a wall and be running, climbing or falling.
    expect(h.player.state).not.toBe('recovering');
    expect(h.player.catchCount).toBe(0);
  });

  it('the tow lets go by itself after the attach limit, slingshot included', () => {
    const h = makeHarness({ updrafts: false });
    const car = h.physics.trains[0]!.cars[2]!;
    h.glideBeside(car, 30, 20);
    expect(h.grappleOnto(car)).toBe(true);
    h.run(G.maxAttachTime + 0.5, () => h.player.state !== 'towed');
    expect(h.player.state).toBe('gliding');
    expect(h.player.lastReleaseSpeed).toBeGreaterThan(h.physics.trains[0]!.speed);
  });
});

describe('real stalls (D41)', () => {
  /** Cruise high up, then hold full pull-up until the sail stalls. */
  function intoStall() {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1500, -2000), tuning.glide.cruiseSpeed, 0);
    h.input.move.set(0, -1);
    h.run(15, () => h.player.stalled);
    expect(h.player.stalled).toBe(true);
    return h;
  }

  it('a stall sags: lift drains and height is lost, but the nose stays where the player holds it (D50)', () => {
    const h = intoStall();
    const y0 = h.abs().y;
    const pitch0 = h.player.glidePitch;
    h.run(5); // still holding pull-up: the climb's momentum fades, then it mushes down
    expect(h.player.stalled).toBe(true);
    expect(h.player.glidePitch).toBeGreaterThan(pitch0 - 2 * DEG);
    expect(h.player.stallSink).toBeLessThan(-2);
    expect(h.player.verticalSpeed).toBeLessThan(-2);
    expect(h.abs().y).toBeLessThan(y0 + 30);
  });

  it(`diving recovers within ${A.maxDiveStallRecoverySeconds} s, and letting go of the stick within ${A.maxNeutralStallRecoverySeconds} s`, () => {
    for (const [stick, limit] of [[1, A.maxDiveStallRecoverySeconds], [0, A.maxNeutralStallRecoverySeconds]] as const) {
      const h = intoStall();
      const y0 = h.abs().y;
      h.input.move.set(0, stick);
      const steps = h.run(limit + 2, () => !h.player.stalled);
      expect(h.player.stalled).toBe(false);
      expect(steps * h.dt).toBeLessThan(limit);
      expect(y0 - h.abs().y).toBeLessThan(A.maxStallAltitudeLoss);
      // Back in a normal glide afterwards: no re-stall with the stick centered.
      h.input.move.set(0, 0);
      let restalled = false;
      h.run(6, undefined, () => {
        restalled ||= h.player.stalled;
      });
      expect(restalled).toBe(false);
      expect(h.player.glideSpeed).toBeGreaterThan(tuning.glide.minSpeed);
    }
  });

  it('diving recovers faster than mushing with the stick held back', () => {
    const time = (stick: number) => {
      const h = intoStall();
      h.input.move.set(0, stick);
      return h.run(20, () => !h.player.stalled) * h.dt;
    };
    expect(time(1)).toBeLessThan(time(-1));
  });

  it('a stall near the ground never kills: it ends on the ground', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(300, 40, -2000), 10, 0, 20 * DEG);
    h.input.move.set(0, -1);
    h.run(40, () => h.player.state === 'grounded');
    expect(h.player.state).toBe('grounded');
    expect(h.player.catchCount).toBe(0);
  });
});

/** The nearest point of static geometry within grapple range of the hand (absolute), searched by rays. */
function nearestSolid(h: Harness): Vector3 {
  const best = findNearestSolid(h);
  expect(best).not.toBeNull();
  return best!;
}

function findNearestSolid(h: Harness): Vector3 | null {
  const hand = h.player.hand(new Vector3());
  const dir = new Vector3();
  const hit = { point: new Vector3(), normal: new Vector3(), distance: 0 };
  let best: Vector3 | null = null;
  let bestD = G.range * 0.9;
  for (let pitch = -90; pitch <= 30; pitch += 10) {
    for (let yaw = 0; yaw < 360; yaw += 20) {
      dir.set(Math.cos(pitch * DEG) * Math.sin(yaw * DEG), Math.sin(pitch * DEG), Math.cos(pitch * DEG) * Math.cos(yaw * DEG));
      if (h.physics.collision.raycast(hand, dir, bestD, hit) && hit.distance > G.minRopeLength * 2) {
        bestD = hit.distance;
        best = hand.clone().addScaledVector(dir, hit.distance).add(h.origin.offset);
      }
    }
  }
  return best;
}

describe('the three together', () => {
  it('grappling out of a stall ends the stall and swings; letting go slowly falls, and Space unfurls into a glide', () => {
    const h = makeHarness({ updrafts: false });
    // Stall beside the cliff face, then rope onto it.
    h.player.startGlide(new Vector3(40, 250, -112), 15, Math.PI / 2, 25 * DEG);
    h.input.move.set(0, -1);
    h.run(5, () => h.player.stalled);
    expect(h.player.stalled).toBe(true);
    h.input.move.set(0, 0);
    expect(h.grappleOnto(new Vector3(h.abs().x - 10, 290, -99.5))).toBe(true);
    expect(h.player.stalled).toBe(false);
    expect(h.player.stallSink).toBe(0);
    // Hang until the swing has nearly died, then let go slowly: a fall, not a glide.
    h.input.move.set(0, -1); // let rope out to drop lower
    h.run(1);
    h.input.move.set(0, 0);
    h.run(15, () => h.player.velocity.length() < 4);
    h.input.hold('grapple', false);
    h.run(h.dt);
    expect(h.player.state).toBe('falling');
    h.input.press('jump');
    h.run(tuning.glide.unfurlTime + 0.1);
    expect(h.player.state).toBe('gliding');
    // It may stall at first (slow start) and then flies out of it by diving.
    h.input.move.set(0, 1);
    h.run(A.maxDiveStallRecoverySeconds + 1, () => !h.player.stalled && h.player.glideSpeed > tuning.glide.stallRecoverySpeed);
    expect(h.player.stalled).toBe(false);
  });

  it('train slingshot, then rope onto a pillar mid-flight and swing, then let go into a glide', () => {
    const h = makeHarness({ updrafts: false });
    const train = h.physics.trains[0]!;
    const car = train.cars[1]!;
    h.glideBeside(car, 35, 20);
    expect(h.grappleOnto(car)).toBe(true);
    h.run(4);
    h.input.hold('grapple', false);
    h.run(2); // fly clear of the train first
    expect(h.player.state).toBe('gliding');
    const flying = h.player.glideSpeed;
    // The flight threads pillars and beams; glide on until one is in reach (D160 changed the path a little).
    h.run(3, () => findNearestSolid(h) !== null);
    // Rope onto the nearest solid in reach (a pillar, a beam, the floor...): it ties on and swings.
    const target = nearestSolid(h);
    h.input.hold('grapple', false);
    h.run(G.cooldown + h.dt);
    const tied = h.grappleOnto(target);
    expect(tied).toBe(true);
    {
      expect(h.player.tow!.target.kind).toBe('anchor');
      h.run(0.5);
      const v = h.player.velocity.length();
      h.input.hold('grapple', false);
      h.run(h.dt);
      expect(h.player.lastReleaseSpeed).toBeCloseTo(Math.min(v, G.releaseSpeedCap), 3);
    }
    expect(flying).toBeGreaterThan(tuning.glide.cruiseSpeed);
    expect(h.player.catchCount).toBe(0);
  });
});
