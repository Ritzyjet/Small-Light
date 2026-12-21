import { Scene, Vector2, Vector3 } from 'three';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import type { Action } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { movementRange } from '../src/data/districts/movementRange';
import { Player } from '../src/player/player';
import type { ControlInput, ViewInfo } from '../src/player/player';
import { tuning } from '../src/tuning';
import { buildDistrictPhysics } from '../src/world/districtPhysics';
import type { DistrictPhysics } from '../src/world/districtPhysics';
import { TrainCar } from '../src/world/train';

/** Scripted input: set `move`, hold actions, or queue presses. */
export class ScriptedInput implements ControlInput {
  readonly move = new Vector2();
  readonly held = new Set<Action>();
  private readonly pressed = new Set<Action>();

  press(a: Action): void {
    this.pressed.add(a);
  }
  hold(a: Action, on = true): void {
    if (on) {
      if (!this.held.has(a)) this.pressed.add(a);
      this.held.add(a);
    } else this.held.delete(a);
  }
  isDown(a: Action): boolean {
    return this.held.has(a);
  }
  consumePressed(a: Action): boolean {
    return this.pressed.delete(a);
  }
}

export interface Harness {
  scene: Scene;
  origin: FloatingOrigin;
  physics: DistrictPhysics;
  player: Player;
  input: ScriptedInput;
  view: ViewInfo;
  dt: number;
  time: number;
  /** Runs the fixed loop for `seconds`, or until `until` returns true. Returns steps run. */
  run(seconds: number, until?: () => boolean, each?: () => void): number;
  abs(): Vector3;
  /** Points the view at an absolute target from the player's eye. */
  aimAt(target: Vector3): void;
  /**
   * Fires the rope at an absolute point, or at a train car (leading it by the rope's flight time),
   * and holds the button until the rope ties on or `timeout` passes. Returns whether it tied on.
   */
  grappleOnto(target: Vector3 | TrainCar, timeout?: number): boolean;
  /** Starts a cruise glide beside a car: `side` m off to its right, `up` m above its roof, flying with it. */
  glideBeside(car: TrainCar, side?: number, up?: number, speed?: number): void;
}

/** The real test chamber collision, headless, with the floating origin live. */
export function makeHarness(options: { updrafts?: boolean } = {}): Harness {
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const physics = buildDistrictPhysics(movementRange, origin, new Rng('small-light').fork('district:test-chamber'));
  scene.add(physics.colliderAnchor);
  physics.updrafts.enabled = options.updrafts ?? true;
  const spawn = new Vector3(...movementRange.spawn.position);
  const player = new Player(
    {
      collision: physics.collision,
      updrafts: physics.updrafts,
      towables: physics.towables,
      origin,
      catchAltitude: movementRange.catchAltitude,
      boundsMin: physics.boundsMin,
      boundsMax: physics.boundsMax,
    },
    spawn,
    0,
  );
  origin.onRebase((s) => player.onRebase(s));
  const input = new ScriptedInput();
  const view: ViewInfo = { yaw: 0, forward: new Vector3(0, 0, -1) };
  const dt = 1 / tuning.sim.hz;

  const h: Harness = {
    scene,
    origin,
    physics,
    player,
    input,
    view,
    dt,
    time: 0,
    run(seconds, until, each) {
      const steps = Math.round(seconds / dt);
      for (let i = 0; i < steps; i++) {
        physics.fixedUpdate(dt);
        player.fixedUpdate(dt, input, view);
        origin.update(player.position);
        h.time += dt;
        each?.();
        if (until?.()) return i + 1;
      }
      return steps;
    },
    abs() {
      return player.absolute();
    },
    aimAt(target: Vector3) {
      const eye = player.absolute().add(new Vector3(0, tuning.grapple.handHeight, 0));
      const dir = target.clone().sub(eye).normalize();
      view.forward.copy(dir);
      view.yaw = Math.atan2(-dir.x, -dir.z);
    },
    grappleOnto(target, timeout = 1) {
      const aimPoint = () => {
        if (target instanceof Vector3) return target;
        const p = target.getPoint(new Vector3()).add(origin.offset);
        const hand = player.absolute().add(new Vector3(0, tuning.grapple.handHeight, 0));
        const flight = p.distanceTo(hand) / tuning.grapple.shotSpeed;
        return p.addScaledVector(target.getVelocity(new Vector3()), flight).addScaledVector(player.velocity, -flight);
      };
      h.aimAt(aimPoint());
      input.hold('grapple');
      h.run(timeout, () => player.state === 'towed');
      return player.state === 'towed';
    },
    glideBeside(car, side = 40, up = 25, speed = tuning.glide.cruiseSpeed) {
      const p = car.getPoint(new Vector3()).add(origin.offset);
      const v = car.getVelocity(new Vector3());
      const right = new Vector3(-v.z, 0, v.x).normalize();
      player.startGlide(p.addScaledVector(right, side).add(new Vector3(0, up, 0)), speed, Math.atan2(-v.x, -v.z));
    },
  };
  return h;
}
