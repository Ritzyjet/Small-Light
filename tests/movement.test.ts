import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { trimAngle, idealPullUpGain } from '../src/player/glideModel';
import { movementRange as chamber } from '../src/data/districts/movementRange';
import { tuning } from '../src/tuning';
import { makeHarness } from './helpers';

/**
 * M1 acceptance criteria (GDD 14), measured on the real test-chamber collision at the
 * real fixed rate, with the floating origin live. Thresholds come from tuning.acceptance.
 */
const A = tuning.acceptance.m1;

describe('glide model', () => {
  it('holds cruise speed and the cruise sink rate at trim', () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1200, -200), tuning.glide.cruiseSpeed, 0);
    const y0 = h.abs().y;
    h.run(10);
    expect(h.player.glideSpeed).toBeCloseTo(tuning.glide.cruiseSpeed, 1);
    expect((y0 - h.abs().y) / 10).toBeCloseTo(tuning.glide.cruiseSinkRate, 1);
  });

  it('matches the GDD pull-up formula at 55 m/s', () => {
    expect(idealPullUpGain(55)).toBeGreaterThan(A.minPullUpGain);
  });
});

describe('M1 acceptance', () => {
  it(`a ${A.diveHeight} m dive reaches at least ${A.minDiveSpeed} m/s`, () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1000, -200), tuning.glide.cruiseSpeed, 0);
    const y0 = h.abs().y;
    h.input.move.set(0, 1); // W: dive
    h.run(30, () => y0 - h.abs().y >= A.diveHeight);
    expect(y0 - h.abs().y).toBeGreaterThanOrEqual(A.diveHeight - 1);
    expect(h.player.state).toBe('gliding');
    expect(h.player.glideSpeed).toBeGreaterThanOrEqual(A.minDiveSpeed);
  });

  it(`pulling up out of that dive gains at least ${A.minPullUpGain} m`, () => {
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1000, -200), tuning.glide.cruiseSpeed, 0);
    const y0 = h.abs().y;
    h.input.move.set(0, 1);
    h.run(30, () => y0 - h.abs().y >= A.diveHeight);
    // Pull up (S) and measure from the bottom of the pull-out to the apex.
    h.input.move.set(0, -1);
    let lowest = h.abs().y;
    let highest = -Infinity;
    h.run(20, undefined, () => {
      const y = h.abs().y;
      lowest = Math.min(lowest, y);
      if (h.player.glidePitch > 0) highest = Math.max(highest, y);
    });
    expect(highest - lowest).toBeGreaterThanOrEqual(A.minPullUpGain);
  });

  it(`a cruise glide from ${A.diveHeight} m travels at least ${A.minCruiseGlideDistance} m`, () => {
    // Launch from just beyond the cliff, 300 m above the floor, flying north down the runway.
    const h = makeHarness({ updrafts: false });
    const start = new Vector3(0, A.diveHeight, -120);
    h.player.startGlide(start, tuning.glide.cruiseSpeed, 0);
    h.run(400, () => h.player.state !== 'gliding');
    const end = h.abs();
    expect(h.player.state).toBe('grounded');
    expect(h.player.skidTimer).toBe(0); // a cruise touchdown is a soft landing (D1)
    expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThanOrEqual(A.minCruiseGlideDistance);
  });

  it('stalls are real but never a trap (D41, D50; details in grapple.test.ts)', () => {
    // Holding full pull-up: it stalls and mushes downward, never climbing on for free.
    const h = makeHarness({ updrafts: false });
    h.player.startGlide(new Vector3(0, 1500, -200), tuning.glide.cruiseSpeed, 0);
    h.input.move.set(0, -1);
    h.run(10, () => h.player.stalled);
    expect(h.player.stalled).toBe(true);
    const yStall = h.abs().y;
    let highest = yStall;
    h.run(30, undefined, () => {
      highest = Math.max(highest, h.abs().y);
    });
    expect(highest).toBeLessThan(yStall + 30);
    expect(h.abs().y).toBeLessThan(yStall - 50);
    // Centering the stick flies out of it.
    h.input.move.set(0, 0);
    const steps = h.run(A.maxNeutralStallRecoverySeconds + 2, () => !h.player.stalled);
    expect(h.player.stalled).toBe(false);
    expect(steps * h.dt).toBeLessThan(A.maxNeutralStallRecoverySeconds);
    expect(h.player.state).toBe('gliding');
  });

  it('grappling the train and releasing beats the unassisted cruise speed (D9)', () => {
    const h = makeHarness({ updrafts: false });
    const car = h.physics.trains[0]!.cars[0]!;
    h.glideBeside(car);
    expect(h.grappleOnto(car)).toBe(true);
    h.run(4);
    expect(h.player.state).toBe('towed');
    h.input.hold('grapple', false);
    h.run(h.dt * 2);
    expect(h.player.state).toBe('gliding');
    expect(h.player.lastReleaseSpeed).toBeGreaterThan(tuning.glide.cruiseSpeed);
    expect(h.player.lastReleaseSpeed).toBeLessThanOrEqual(tuning.grapple.releaseSpeedCap + 1e-9);
  });
});

describe('M1 recovery from every out-of-bounds case', () => {
  const settle = (h: ReturnType<typeof makeHarness>) => {
    h.run(tuning.catch.fadeDuration + 0.5, () => h.player.state !== 'recovering' && h.player.catchCount > 0);
  };
  /** After a catch: standing on the recorded safe ground, inside bounds, and staying there. */
  const expectSafe = (h: ReturnType<typeof makeHarness>, safe: Vector3) => {
    expect(h.player.catchCount).toBe(1);
    expect(h.player.state).toBe('grounded');
    expect(h.abs().distanceTo(safe)).toBeLessThan(0.5);
    h.run(1);
    expect(h.player.state).toBe('grounded');
    expect(h.player.catchCount).toBe(1);
    const p = h.abs();
    expect(p.y).toBeGreaterThan(chamber.catchAltitude);
    expect(p.x).toBeGreaterThan(chamber.bounds.min[0]);
    expect(p.x).toBeLessThan(chamber.bounds.max[0]);
  };
  /** The safe ground in force when the catch began. */
  const safeAtCatch = (h: ReturnType<typeof makeHarness>) => h.player.lastSafe.clone();

  /** Stand somewhere for 2 s so it becomes the last safe ground. */
  const standAt = (h: ReturnType<typeof makeHarness>, p: Vector3) => {
    h.player.teleport(p);
    h.run(tuning.catch.safeGroundContactTime + 0.3);
    return h.player.lastSafe.clone();
  };

  it('walking off into the chasm', () => {
    const h = makeHarness();
    standAt(h, new Vector3(0, 0, -3150));
    h.input.move.set(0, 1);
    h.run(60, () => h.player.state === 'recovering');
    h.input.move.set(0, 0);
    expect(h.player.state).toBe('recovering');
    const safe = safeAtCatch(h);
    // Set down well back from the edge it walked off (the chasm starts at z = -3200).
    expect(safe.z).toBeGreaterThan(-3200 + 4);
    settle(h);
    expectSafe(h, safe);
  });

  it('gliding into the chasm', () => {
    const h = makeHarness({ updrafts: false });
    const safe = standAt(h, new Vector3(300, 0, -3000));
    // Launch high over the chasm and dive into it.
    h.player.startGlide(new Vector3(300, 60, -3300), tuning.glide.cruiseSpeed, 0, -0.6);
    h.input.move.set(0, 1);
    h.run(60, () => h.player.state === 'recovering');
    h.input.move.set(0, 0);
    expect(safeAtCatch(h).distanceTo(safe)).toBeLessThan(0.01);
    settle(h);
    expectSafe(h, safe);
  });

  it('falling straight down the chasm at terminal speed', () => {
    const h = makeHarness();
    const safe = standAt(h, new Vector3(0, 0, -3700));
    h.player.teleport(new Vector3(0, 800, -3400));
    h.player.state = 'falling';
    h.run(60, () => h.player.state === 'recovering');
    settle(h);
    expectSafe(h, safe);
  });

  it('above the ceiling bound, outside each wall, and at a non-finite position', () => {
    const cases = [
      new Vector3(0, chamber.bounds.max[1] + 50, -2000),
      new Vector3(chamber.bounds.max[0] + 30, 100, -2000),
      new Vector3(chamber.bounds.min[0] - 30, 100, -2000),
      new Vector3(0, 100, chamber.bounds.min[2] - 30),
      new Vector3(0, 100, chamber.bounds.max[2] + 30),
    ];
    for (const p of cases) {
      const h = makeHarness();
      const safe = standAt(h, new Vector3(0, 0, -1000));
      h.player.startGlide(p, tuning.glide.cruiseSpeed, 0);
      h.run(0.1);
      expect(h.player.state).toBe('recovering');
      settle(h);
      expectSafe(h, safe);
    }
    const h = makeHarness();
    const safe = standAt(h, new Vector3(0, 0, -1000));
    h.player.position.set(NaN, NaN, NaN);
    h.run(0.1);
    expect(h.player.state).toBe('recovering');
    settle(h);
    expectSafe(h, safe);
  });

  it('while towed by the train', () => {
    const h = makeHarness({ updrafts: false });
    const safe = standAt(h, new Vector3(0, 0, -1000));
    const car = h.physics.trains[0]!.cars[0]!;
    h.glideBeside(car, 30, 15);
    expect(h.grappleOnto(car)).toBe(true);
    h.player.startCatch(); // e.g. dragged past a bound
    settle(h);
    expect(h.player.tow).toBeNull();
    expectSafe(h, safe);
  });

  it('holding Recover for 3 s, from the ground and mid-air', () => {
    const h = makeHarness();
    const safe = standAt(h, new Vector3(0, 0, -1000));
    h.input.hold('recover');
    const steps = h.run(5, () => h.player.state === 'recovering');
    h.input.hold('recover', false);
    expect(steps * h.dt).toBeGreaterThanOrEqual(tuning.catch.recoverHoldTime - h.dt);
    expect(steps * h.dt).toBeLessThan(tuning.catch.recoverHoldTime + 0.05);
    settle(h);
    expectSafe(h, safe);

    const air = makeHarness();
    const airSafe = standAt(air, new Vector3(0, 0, -1000));
    air.player.startGlide(new Vector3(0, 600, -2000), tuning.glide.cruiseSpeed, 0);
    air.input.hold('recover');
    air.run(5, () => air.player.state === 'recovering');
    air.input.hold('recover', false);
    settle(air);
    expectSafe(air, airSafe);
  });

  it('with no safe ground recorded yet, it returns to the spawn', () => {
    const h = makeHarness();
    h.player.teleport(new Vector3(0, 0, -3197)); // 3 m from the edge: falls in before 2 s of contact
    h.player.lastSafe.set(...chamber.spawn.position);
    h.input.move.set(0, 1);
    h.run(60, () => h.player.state === 'recovering');
    h.input.move.set(0, 0);
    settle(h);
    expectSafe(h, new Vector3(...chamber.spawn.position));
  });
});

describe('on foot', () => {
  it('walks at walkSpeed (4.5 m/s) and strides at strideSpeed (7 m/s)', () => {
    const h = makeHarness();
    h.input.move.set(0, 1);
    h.run(2);
    expect(Math.hypot(h.player.velocity.x, h.player.velocity.z)).toBeCloseTo(tuning.grounded.walkSpeed, 2);
    h.input.hold('stride');
    h.run(1);
    expect(Math.hypot(h.player.velocity.x, h.player.velocity.z)).toBeCloseTo(tuning.grounded.strideSpeed, 2);
  });

  it('jumps about 1 m high', () => {
    const h = makeHarness();
    h.run(0.5);
    const y0 = h.abs().y;
    let apex = y0;
    h.input.press('jump');
    h.run(2, () => h.player.state === 'grounded' && h.abs().y <= y0 + 0.01 && apex > y0 + 0.5, () => {
      apex = Math.max(apex, h.abs().y);
    });
    expect(apex - y0).toBeGreaterThan(tuning.grounded.jumpHeight * 0.95);
    expect(apex - y0).toBeLessThan(tuning.grounded.jumpHeight * 1.05);
  });

  it('climbs 0.35 m steps but not a 0.6 m ledge', () => {
    const h = makeHarness();
    h.player.teleport(new Vector3(60, 320, 153));
    h.input.move.set(0, 1); // north, up the steps
    let top = 0;
    h.run(4, undefined, () => {
      top = Math.max(top, h.abs().y);
    });
    expect(top).toBeGreaterThan(320 + 2.0);

    const ledge = makeHarness();
    ledge.player.teleport(new Vector3(75, 320, 150));
    ledge.input.move.set(0, 1);
    ledge.run(4);
    expect(ledge.abs().y).toBeLessThan(320.1);
  });

  it('walks up a 30° ramp but not a 55° one', () => {
    const h = makeHarness();
    h.player.teleport(new Vector3(100, 320, 161));
    h.input.move.set(0, 1);
    let top = -Infinity;
    h.run(6, undefined, () => { top = Math.max(top, h.abs().y); });
    expect(top).toBeGreaterThan(323);

    const steep = makeHarness();
    steep.player.teleport(new Vector3(120, 320, 159));
    steep.input.move.set(0, 1);
    let steepTop = -Infinity;
    steep.run(6, undefined, () => { steepTop = Math.max(steepTop, steep.abs().y); });
    expect(steepTop).toBeLessThan(321.5);
  });

  it('walking off the cliff falls, unfurls on Space, and glides', () => {
    const h = makeHarness({ updrafts: false });
    h.player.teleport(new Vector3(0, 320, -95));
    h.input.move.set(0, 1);
    h.run(5, () => h.player.state === 'falling');
    expect(h.player.state).toBe('falling');
    h.input.move.set(0, 0);
    h.run(1);
    h.input.press('jump');
    h.run(tuning.glide.unfurlTime + 0.05);
    expect(h.player.state).toBe('gliding');
    h.run(3);
    expect(h.player.state).toBe('gliding');
    expect(h.player.glideSpeed).toBeGreaterThanOrEqual(tuning.glide.minSpeed);
  });

  it('a hard landing skid-rolls for 1.5 s and never damages', () => {
    const h = makeHarness();
    h.player.teleport(new Vector3(0, 60, -1000));
    h.player.state = 'falling';
    h.run(10, () => h.player.state === 'grounded');
    expect(h.player.skidTimer).toBeGreaterThan(tuning.landing.skidRollDuration - 0.05);
    h.run(tuning.landing.skidRollDuration + 0.1);
    expect(h.player.skidTimer).toBe(0);
    expect(h.player.state).toBe('grounded');
  });
});

describe('updrafts', () => {
  it('the cliff-foot updraft lifts a glider back above the cliff top', () => {
    const h = makeHarness({ updrafts: true });
    const vent = chamber.updrafts[0]!;
    h.player.startGlide(new Vector3(vent.base[0], 60, vent.base[2] + 10), tuning.glide.cruiseSpeed, 0);
    let top = 0;
    // Circle in the column: hold full bank.
    h.input.move.set(1, 0);
    h.run(90, undefined, () => {
      top = Math.max(top, h.abs().y);
    });
    expect(top).toBeGreaterThan(chamber.spawn.position[1] + 20);
  });

  it('the trim angle is a gentle descent', () => {
    expect(trimAngle()).toBeLessThan(0);
    expect(trimAngle()).toBeGreaterThan(-0.1);
  });
});
