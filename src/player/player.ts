import { MathUtils, Vector2, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Action } from '../core/input';
import { tuning } from '../tuning';
import type { CapsuleContact } from '../world/collision';
import type { Collider } from '../world/platforms';
import { emptyContact, emptyRayHit, resetContact } from '../world/collision';
import type { GrappleBody, Towable } from '../world/train';
import type { UpdraftField } from '../world/updrafts';
import { DEG, glideAcceleration, handsOffAngle, trimAngle } from './glideModel';

/**
 * The wanderer's movement (GDD 4). Physics runs at the fixed rate in local coordinates.
 *
 * States: grounded, falling, gliding, towed, wall running and climbing (D46), recovering (soft catch). "Stumbled" is a timed
 * overlay on the current state (see DECISIONS.md), reported through `displayState`.
 * No state can kill; every way out of bounds ends in the soft catch.
 */

export type PlayerState = 'grounded' | 'falling' | 'gliding' | 'towed' | 'wallrunning' | 'climbing' | 'recovering';
export type DisplayState = PlayerState | 'stumbled';

/** What the player needs from input. `Input` satisfies it; tests script it. */
export interface ControlInput {
  readonly move: Vector2;
  isDown(action: Action): boolean;
  consumePressed(action: Action): boolean;
}

export interface ViewInfo {
  /** Camera yaw (radians): ground movement is relative to it. */
  yaw: number;
  /** Camera forward (unit): the grapple aims along it. */
  forward: Vector3;
  /** Camera position, local. The grapple aims where the view's center points; without it, from the eye. */
  origin?: Vector3;
}

export interface PlayerWorld {
  /** Static geometry, plus moving platforms where there are any (M4). */
  collision: Collider;
  updrafts: UpdraftField | null;
  towables: readonly Towable[];
  origin: FloatingOrigin;
  catchAltitude: number;
  /** M1.5 (D99): below this absolute height the deep draft lifts a falling wanderer back up. */
  deepDraft?: number;
  /** Absolute bounds. */
  boundsMin: Vector3;
  boundsMax: Vector3;
}

export interface TowState {
  target: Towable;
  time: number;
  ropeLength: number;
}

/**
 * The rope in flight after a press. The tip flies in a straight line through the world from where
 * it was fired (so what was aimed at is what it reaches, however fast the wanderer moves), then
 * ties on or reels back to the hand.
 */
export interface GrappleShot {
  /** Local point the tip left from. */
  start: Vector3;
  dir: Vector3;
  length: number;
  maxLength: number;
  phase: 'out' | 'back';
  /** Current tip position, local. */
  tip: Vector3;
}

/** A point on static geometry the rope is tied to. */
class StaticAnchor implements Towable {
  readonly id = 'anchor';
  readonly kind = 'anchor' as const;
  readonly point = new Vector3();
  getPoint(out: Vector3): Vector3 {
    return out.copy(this.point);
  }
  getVelocity(out: Vector3): Vector3 {
    return out.set(0, 0, 0);
  }
}

const UP = new Vector3(0, 1, 0);

export class Player {
  state: PlayerState = 'grounded';
  /** Feet position, local. */
  readonly position = new Vector3();
  readonly previous = new Vector3();
  /** World velocity in grounded, falling and towed states; derived from glide values while gliding. */
  readonly velocity = new Vector3();

  /** Glide state: airspeed, flight-path angle, heading (yaw, radians), bank (radians, + = right). */
  glideSpeed = 0;
  glidePitch = 0;
  heading = 0;
  /** Visual bank including auto-roll from mouse yaw. */
  bank = 0;
  /** Bank commanded by keys / stick; sets the turn rate. */
  private keyBank = 0;
  private mousePitch = 0;
  /** A real stall (D41): lift lost, nose down, until airspeed is back. */
  stalled = false;
  /** Extra downward speed from lost lift (≤ 0). */
  stallSink = 0;
  private stallTime = 0;
  private mouseYawRate = 0;
  private readonly queuedLook = new Vector2();

  /** 0 = stowed, 1 = fully open. Drives the sail animation. */
  sailOpen = 0;
  private unfurling = false;
  private unfurlTimer = 0;

  skidTimer = 0;
  private coyote = 0;
  private safeTimer = 0;
  private readonly safeTrail: SafeSample[] = [];
  /** Absolute position of the last safe ground. */
  readonly lastSafe = new Vector3();
  lastSafeVersion = 0;

  private recoverHold = 0;
  /** Times the held Recover has fired (trials charge for it, D115). */
  recoverCount = 0;
  catchTimer = 0;
  private caught = false;
  catchCount = 0;
  /** M1.5: carried by the deep draft, and its lift now (m/s, for the dust and the wind). */
  drafting = false;
  draftLift = 0;
  private draftTarget = 0;
  /** Lowest height since the draft last made progress, and how long it has made none. */
  private draftLow = 0;
  private draftStill = 0;
  /** Called at the moment of the catch teleport, with the new local feet position. */
  onCatchTeleport: ((local: Vector3) => void) | null = null;

  tow: TowState | null = null;
  /** The rope is at full length this step (drives the swing pump and the rope's hum). */
  ropeTaut = false;
  /** Event counters for sound: ropes thrown, ties made, lets go (bonus or not). */
  shotsFired = 0;
  ropeTies = 0;
  ropeReleases = 0;
  shot: GrappleShot | null = null;
  private readonly anchor = new StaticAnchor();
  grappleCooldown = 0;
  /** Set on release, for tests and tuning: speed right after the last tow release. */
  lastReleaseSpeed = 0;
  /** D159: hand-to-anchor distance over rope length while tied on (0 with no rope). */
  ropeRatio = 0;
  /** Times the rope has gone taut (camera tug, rumble). */
  ropeTautEvents = 0;
  /**
   * D160: after a release, the swing's angular velocity carried into the glide as rates (rad/s):
   * x pitch, y heading, z bank. `releaseFade` counts down from `glide.releaseFadeTime`.
   */
  readonly carriedRates = new Vector3();
  releaseFade = 0;
  /** D160: world angular velocity of the flight direction (rad/s), for the debug overlay. */
  readonly angularVelocity = new Vector3();
  private readonly lastFlightDir = new Vector3();
  private lastBank = 0;

  /** D157: furled mid-flight into a tucked dive; seconds since, and dives started (for the sound). */
  tucked = false;
  tuckTime = 0;
  tuckEvents = 0;

  stumbleTimer = 0;
  private flutterTimer = 0;
  private flutterSink = 0;
  private readonly knockback = new Vector3();

  /** Wall running and climbing (D46): the wall's outward normal (horizontal, unit). */
  readonly wallNormal = new Vector3();
  /** Seconds into the current wall run. */
  wallTime = 0;
  private wallCooldown = 0;
  private climbGrab = 0;

  /** Updraft air speed at the player last step (for effects and debug). */
  air = 0;
  readonly contact: CapsuleContact = emptyContact();

  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly tmp3 = new Vector3();
  private readonly hit = emptyRayHit();
  private aimHitStatic = false;
  private readonly minGroundY = Math.cos(tuning.grounded.slopeLimitDeg * DEG);

  constructor(
    readonly world: PlayerWorld,
    spawnAbsolute: Vector3,
    spawnYaw: number,
  ) {
    world.origin.toLocal(spawnAbsolute, this.position);
    this.previous.copy(this.position);
    this.lastSafe.copy(spawnAbsolute);
    this.heading = spawnYaw;
  }

  get displayState(): DisplayState {
    return this.stumbleTimer > 0 ? 'stumbled' : this.state;
  }

  get speed(): number {
    return this.state === 'gliding' ? this.glideSpeed : this.velocity.length();
  }

  /** Vertical speed in the world (m/s, up positive), including updraft lift while gliding. */
  get verticalSpeed(): number {
    return this.state === 'gliding' ? this.glideSpeed * Math.sin(this.glidePitch) + this.air + this.stallSink : this.velocity.y;
  }

  get airborne(): boolean {
    return this.state === 'falling' || this.state === 'gliding' || this.state === 'towed' || this.state === 'wallrunning';
  }

  /**
   * Speed as the wind, streaks and view feel it (D52): a wall run rushes like a much faster dive, with
   * the wall streaming past a meter away.
   */
  get rushSpeed(): number {
    return this.state === 'wallrunning' ? this.speed * tuning.wall.rushMultiplier : this.speed;
  }

  /** +1 when the wall being run along is on the right, -1 on the left (for the lean). */
  get wallSide(): number {
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    return this.wallNormal.x * rx + this.wallNormal.z * rz < 0 ? 1 : -1;
  }

  /** Mouse look while flying steers the glider; call once per rendered frame. */
  queueLook(x: number, y: number): void {
    this.queuedLook.x += x;
    this.queuedLook.y += y;
  }

  /** Absolute feet position. */
  absolute(out = new Vector3()): Vector3 {
    return this.world.origin.toAbsolute(this.position, out);
  }

  onRebase(shift: Readonly<Vector3>): void {
    this.position.sub(shift);
    this.previous.sub(shift);
    this.anchor.point.sub(shift);
    if (this.shot) {
      this.shot.start.sub(shift);
      this.shot.tip.sub(shift);
    }
  }

  /** Places the player standing at an absolute position (debug teleport, save restore). */
  teleport(absolute: Vector3, yaw?: number): void {
    this.world.origin.toLocal(absolute, this.position);
    this.previous.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.tow = null;
    this.shot = null;
    this.stalled = false;
    this.stallSink = 0;
    this.state = 'grounded';
    this.sailOpen = 0;
    this.unfurling = false;
    this.skidTimer = 0;
    this.stumbleTimer = 0;
    this.coyote = 0;
    this.wallCooldown = 0;
    this.climbGrab = 0;
    this.tucked = false;
    this.releaseFade = 0;
    this.ropeRatio = 0;
    this.clearSafeTrail();
    if (yaw !== undefined) this.heading = yaw;
  }

  /** Starts gliding at a given absolute position, speed and heading (debug and tests). */
  startGlide(absolute: Vector3, speed: number, heading: number, pitch = trimAngle()): void {
    this.teleport(absolute, heading);
    this.state = 'gliding';
    this.glideSpeed = speed;
    this.glidePitch = pitch;
    this.bank = 0;
    this.keyBank = 0;
    this.mousePitch = 0;
    this.sailOpen = 1;
  }

  /**
   * Glide Trials (D113): a ring's speed boost of `amount` m/s, along the velocity (or the facing below
   * `minSpeed`). It never takes speed above `cap`, and never cuts a speed already over it. Gliding
   * adds airspeed; falling, towed and wall running add velocity; on the ground or a wall, nothing.
   */
  applyBoost(amount: number, minSpeed: number, cap: number): void {
    const boosted = (old: number) => Math.max(old, Math.min(old + amount, cap));
    if (this.state === 'gliding') {
      this.glideSpeed = boosted(this.glideSpeed);
      return;
    }
    if (this.state !== 'falling' && this.state !== 'towed' && this.state !== 'wallrunning') return;
    const v = this.velocity;
    const speed = v.length();
    const dir = speed >= minSpeed ? this.tmp.copy(v).divideScalar(speed) : this.tmp.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    v.addScaledVector(dir, amount);
    const target = boosted(speed);
    const now = v.length();
    if (now > target) v.multiplyScalar(target / now);
  }

  fixedUpdate(dt: number, input: ControlInput, view: ViewInfo): void {
    this.previous.copy(this.position);
    this.grappleCooldown = Math.max(0, this.grappleCooldown - dt);
    this.wallCooldown = Math.max(0, this.wallCooldown - dt);

    if (this.state !== 'recovering') {
      // Stuck recovery (GDD 4): hold Recover for 3 s.
      this.recoverHold = input.isDown('recover') ? this.recoverHold + dt : 0;
      if (this.recoverHold >= tuning.catch.recoverHoldTime) {
        this.recoverHold = 0;
        this.recoverCount++;
        this.startCatch();
      } else if (this.outOfBounds()) {
        this.startCatch();
      }
    }

    this.updateDeepDraft(dt);

    const stumbling = this.stumbleTimer > 0;
    if (stumbling) this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
    const controls: ControlInput = stumbling ? NO_INPUT : input;

    switch (this.state) {
      case 'recovering':
        this.stepRecovering(dt);
        input.consumePressed('jump');
        input.consumePressed('grapple');
        break;
      case 'grounded':
        this.stepGrounded(dt, controls, view);
        break;
      case 'falling':
        this.stepFalling(dt, controls, view);
        break;
      case 'gliding':
        this.stepGliding(dt, controls);
        break;
      case 'towed':
        this.stepTowed(dt, input);
        break;
      case 'wallrunning':
        this.stepWallRunning(dt, controls);
        break;
      case 'climbing':
        this.stepClimbing(dt, controls);
        break;
    }
    this.queuedLook.set(0, 0);
    if (this.state !== 'falling') this.tucked = false;
    if (this.state !== 'gliding') this.releaseFade = 0;
    if (this.state !== 'towed') this.ropeRatio = 0;
    this.measureAngularVelocity(dt);

    // Grapple (D8, D40): every press fires the rope, from any state but recovery.
    if (input.consumePressed('grapple') && this.state !== 'recovering' && this.state !== 'towed' && this.grappleCooldown <= 0 && this.shot?.phase !== 'out') {
      this.fireShot(view);
    }
    this.stepShot(dt, input);

    // Sail animation follows the state.
    const sailTarget = this.unfurling || this.state === 'gliding' || this.state === 'towed' ? 1 : 0;
    const rate = dt / tuning.glide.unfurlTime;
    this.sailOpen = MathUtils.clamp(this.sailOpen + MathUtils.clamp(sailTarget - this.sailOpen, -rate, rate), 0, 1);
  }

  // ───────────────────────── Grounded ─────────────────────────

  private stepGrounded(dt: number, input: ControlInput, view: ViewInfo): void {
    const g = tuning.grounded;
    const v = this.velocity;
    let jumped = false;

    if (this.skidTimer > 0) {
      // Skid-roll after a hard landing: no control, friction only. Never damage.
      this.skidTimer = Math.max(0, this.skidTimer - dt);
      const h = Math.hypot(v.x, v.z);
      const nh = Math.max(0, h - tuning.landing.skidDeceleration * dt);
      if (h > 0) {
        v.x *= nh / h;
        v.z *= nh / h;
      }
      input.consumePressed('jump');
    } else {
      const speed = input.isDown('stride') ? g.strideSpeed : g.walkSpeed;
      const fx = -Math.sin(view.yaw);
      const fz = -Math.cos(view.yaw);
      const rx = Math.cos(view.yaw);
      const rz = -Math.sin(view.yaw);
      const tx = (fx * input.move.y + rx * input.move.x) * speed;
      const tz = (fz * input.move.y + rz * input.move.x) * speed;
      const dx = tx - v.x;
      const dz = tz - v.z;
      const dl = Math.hypot(dx, dz);
      const maxDelta = g.acceleration * dt;
      if (dl > maxDelta) {
        v.x += (dx / dl) * maxDelta;
        v.z += (dz / dl) * maxDelta;
      } else {
        v.x = tx;
        v.z = tz;
      }
      if (Math.hypot(tx, tz) > 0.1) this.heading = Math.atan2(-tx, -tz);
      if (input.consumePressed('jump')) {
        v.y = Math.sqrt(2 * g.gravity * g.jumpHeight);
        jumped = true;
      }
    }
    if (!jumped) v.y = 0;

    const start = this.tmp3.copy(this.position);
    this.moveAndCollide(this.tmp.copy(v).multiplyScalar(dt), this.contact);

    // Step up (GDD: 0.4 m) when a wall stops us and a walkable top is within reach.
    if (!jumped && this.contact.wallHit && Math.hypot(v.x, v.z) > 0.1) this.tryStepUp(start, v, dt);

    let grounded = this.contact.grounded && !jumped;
    if (!grounded && !jumped) grounded = this.snapToGround(g.stepUp + tuning.grounded.snapDistance);
    if (grounded && this.skidTimer <= 0 && this.tryGrab(dt, input, view)) return;

    if (grounded) {
      this.coyote = 0;
      if (this.skidTimer <= 0) this.recordSafeGround(dt);
      else this.clearSafeTrail();
    } else {
      this.coyote += dt;
      this.clearSafeTrail();
      if (jumped || this.coyote > tuning.grounded.coyoteTime) {
        this.state = 'falling';
        this.skidTimer = 0;
      }
    }
  }

  private tryStepUp(start: Vector3, v: Vector3, dt: number): void {
    const g = tuning.grounded;
    const trial = this.tmp2.copy(start);
    trial.y += g.stepUp;
    trial.x += v.x * dt;
    trial.z += v.z * dt;
    const c = resetContact(STEP_CONTACT);
    this.world.collision.resolveCapsule(trial, tuning.capsule.radius, tuning.player.height, this.minGroundY, c);
    // Probe for the step top just ahead, where the capsule's foot sphere will rest.
    const h = Math.hypot(v.x, v.z);
    const reach = tuning.capsule.radius + tuning.grounded.stepProbeMargin;
    const probeOrigin = STEP_PROBE.set(trial.x + (v.x / h) * reach, trial.y + 0.05, trial.z + (v.z / h) * reach);
    const down = this.tmp.set(0, -1, 0);
    const probe = this.world.collision.raycast(probeOrigin, down, g.stepUp + 0.1, this.hit);
    if (!probe || probe.normal.y < this.minGroundY) return;
    const rise = probe.point.y - start.y;
    if (rise < 0.01 || rise > g.stepUp + 0.01) return;
    // Only accept if we actually made horizontal progress.
    const before = Math.hypot(this.position.x - start.x, this.position.z - start.z);
    const after = Math.hypot(trial.x - start.x, trial.z - start.z);
    if (after <= before + 1e-4) return;
    this.position.set(trial.x, probe.point.y, trial.z);
    this.contact.grounded = true;
    this.contact.wallHit = false;
  }

  /**
   * Last safe ground (GDD 4, D10): the point where the player stood after 2 s of unbroken
   * contact with static ground, taken from 2 s back along their path, so a catch never sets
   * them down right at the edge they walked off.
   */
  private recordSafeGround(dt: number): void {
    const c = tuning.catch;
    this.safeTimer += dt;
    const sampleEvery = c.safeTrailInterval;
    const last = this.safeTrail[this.safeTrail.length - 1];
    if (!last || this.safeTimer - last.time >= sampleEvery) {
      const pooled = this.safeTrail.length >= SAFE_TRAIL_MAX ? this.safeTrail.shift()! : { time: 0, position: new Vector3() };
      pooled.time = this.safeTimer;
      this.world.origin.toAbsolute(this.position, pooled.position);
      this.safeTrail.push(pooled);
    }
    if (this.safeTimer < c.safeGroundContactTime) return;
    // Newest sample at least safeGroundContactTime old.
    let pick: SafeSample | undefined;
    for (const s of this.safeTrail) {
      if (this.safeTimer - s.time >= c.safeGroundContactTime) pick = s;
      else break;
    }
    if (!pick) return;
    if (pick.position.distanceToSquared(this.lastSafe) > 1) this.lastSafeVersion++;
    this.lastSafe.copy(pick.position);
    while (this.safeTrail.length > 1 && this.safeTrail[0] !== pick) this.safeTrail.shift();
  }

  private clearSafeTrail(): void {
    this.safeTimer = 0;
    this.safeTrail.length = 0;
  }

  /** Keeps feet on the ground over small drops (stairs down, slope changes). */
  private snapToGround(maxDrop: number): boolean {
    // A ring of rays under the foot sphere, so a foot resting on a step edge counts as supported.
    const down = this.tmp.set(0, -1, 0);
    const ring = tuning.capsule.radius * 0.9;
    let best = -Infinity;
    for (let i = 0; i < SNAP_OFFSETS.length; i += 2) {
      const origin = this.tmp2.set(this.position.x + SNAP_OFFSETS[i]! * ring, this.position.y + 0.05, this.position.z + SNAP_OFFSETS[i + 1]! * ring);
      const hit = this.world.collision.raycast(origin, down, maxDrop + 0.05, this.hit);
      if (hit && hit.normal.y >= this.minGroundY) best = Math.max(best, hit.point.y);
    }
    if (best === -Infinity) return false;
    this.position.y = best;
    return true;
  }

  // ───────────────────────── Falling ─────────────────────────

  private stepFalling(dt: number, input: ControlInput, view: ViewInfo): void {
    const f = tuning.falling;
    const v = this.velocity;

    if (!this.unfurling && input.consumePressed('jump')) {
      this.unfurling = true;
      this.unfurlTimer = 0;
    }

    // Light air control relative to the camera.
    const fx = -Math.sin(view.yaw);
    const fz = -Math.cos(view.yaw);
    const rx = Math.cos(view.yaw);
    const rz = -Math.sin(view.yaw);
    v.x += (fx * input.move.y + rx * input.move.x) * f.airControl * dt;
    v.z += (fz * input.move.y + rz * input.move.x) * f.airControl * dt;

    // Gravity with quadratic drag toward terminal speed, then a hard cap. D157: a tucked dive falls
    // harder and faster; the drag acts on the whole velocity, so the path steepens and keeps its run.
    if (this.tucked) this.tuckTime += dt;
    const g = tuning.grounded.gravity * (this.tucked ? f.tuckGravityMultiplier : 1);
    const terminal = this.tucked ? f.tuckTerminalSpeed : f.terminalSpeed;
    v.y -= g * dt;
    const speed = v.length();
    const k = g / (terminal * terminal);
    if (speed > 0) v.multiplyScalar(Math.max(0, 1 - k * speed * dt));
    if (v.length() > terminal) v.setLength(terminal);

    // M1.5: the deep draft brakes a fall while the sail opens.
    if (this.draftLift > 0) v.y = Math.min(v.y + this.draftLift * dt * tuning.deepDraft.fallBrake, Math.max(v.y, this.draftLift));
    const before = this.tmp3.copy(v);
    this.moveAndCollide(this.tmp.copy(v).multiplyScalar(dt), this.contact);

    if (this.contact.grounded) {
      this.land(before, this.contact.groundNormal);
      return;
    }
    if (this.contact.wallHit) this.slideAlong(v, this.contact.wallNormal);
    if (this.tryWallRun(v)) return;
    if (!this.unfurling && -v.y < tuning.wall.climbGrabMaxFallSpeed && this.tryGrab(dt, input, view)) return;

    if (this.unfurling) {
      this.unfurlTimer += dt;
      if (this.unfurlTimer >= tuning.glide.unfurlTime) {
        this.unfurling = false;
        this.enterGlide(v, view.yaw);
      }
    }
  }

  /** Touchdown from the air. D1: only speed along the ground normal decides soft or skid. */
  private land(velocityBefore: Vector3, normal: Vector3): void {
    const impact = Math.max(0, -velocityBefore.dot(normal));
    this.state = 'grounded';
    this.unfurling = false;
    this.coyote = 0;
    this.clearSafeTrail();
    this.velocity.copy(velocityBefore);
    this.velocity.y = 0;
    if (impact > tuning.landing.softLandingSpeed) {
      this.skidTimer = tuning.landing.skidRollDuration;
    } else {
      // Soft landing: furl and walk on, shedding flight speed quickly.
      const h = Math.hypot(this.velocity.x, this.velocity.z);
      const keep = Math.min(h, tuning.grounded.strideSpeed);
      if (h > 0) this.velocity.multiplyScalar(keep / h);
    }
  }

  // ───────────────────────── Gliding ─────────────────────────

  /** Converts a velocity into glide state (unfurl, tow release). */
  private enterGlide(v: Vector3, fallbackYaw: number): void {
    const gl = tuning.glide;
    const h = Math.hypot(v.x, v.z);
    this.state = 'gliding';
    this.glideSpeed = Math.max(v.length(), gl.minimumAirspeed);
    this.heading = h > 0.5 ? Math.atan2(-v.x, -v.z) : fallbackYaw;
    this.glidePitch = MathUtils.clamp(Math.atan2(v.y, Math.max(h, 1e-6)), gl.maxDivePitchDeg * DEG, gl.maxClimbPitchDeg * DEG);
    this.bank = 0;
    this.keyBank = 0;
    this.mousePitch = 0;
    this.stalled = false;
    this.stallTime = 0;
    this.stallSink = 0;
    this.flutterSink = 0;
  }

  /** D161: velocity through the world, including updraft lift and stall sag while gliding. */
  flightVelocity(out: Vector3): Vector3 {
    if (this.state !== 'gliding') return out.copy(this.velocity);
    this.glideVelocity(out);
    out.y += this.air + this.stallSink + this.flutterSink;
    return out;
  }

  /** World velocity implied by the glide state (excluding wind). */
  glideVelocity(out: Vector3): Vector3 {
    const c = Math.cos(this.glidePitch);
    return out.set(-Math.sin(this.heading) * c, Math.sin(this.glidePitch), -Math.cos(this.heading) * c).multiplyScalar(this.glideSpeed);
  }

  private stepGliding(dt: number, input: ControlInput): void {
    const gl = tuning.glide;
    if (input.consumePressed('jump')) {
      // Furl: drop into a fall carrying the current velocity; in trials a tucked dive (D157).
      this.glideVelocity(this.velocity);
      this.velocity.y += this.stallSink;
      this.stallSink = 0;
      this.state = 'falling';
      this.unfurling = false;
      if (tuning.falling.tuckDive) {
        this.tucked = true;
        this.tuckTime = 0;
        this.tuckEvents++;
      }
      return;
    }
    const maxDown = gl.maxDivePitchDeg * DEG;
    const maxUp = gl.maxClimbPitchDeg * DEG;
    this.steerGlide(dt, input, false);

    // Stumble flutter: lift falls to half for a moment (GDD 8).
    if (this.flutterTimer > 0) {
      this.flutterTimer = Math.max(0, this.flutterTimer - dt);
      this.flutterSink -= (1 - tuning.hunter.flutterLiftMultiplier) * tuning.grounded.gravity * Math.cos(this.glidePitch) * dt;
    } else {
      this.flutterSink = MathUtils.lerp(this.flutterSink, 0, 1 - Math.exp(-dt * 2));
    }

    this.air = (this.world.updrafts ? this.world.updrafts.sample(this.position) : 0) + this.draftLift;
    const v = this.glideVelocity(this.tmp2);
    const move = this.tmp.copy(v);
    move.y += this.air + this.flutterSink + this.stallSink;
    move.add(this.knockback);
    this.knockback.multiplyScalar(Math.exp(-dt * 3));
    const before = this.tmp3.copy(move);
    this.moveAndCollide(move.multiplyScalar(dt), this.contact);

    if (this.contact.grounded) {
      this.land(before, this.contact.groundNormal);
      return;
    }
    if (!this.stalled && this.tryWallRun(this.tmp3.copy(v).setY(v.y + this.air))) return;
    if (this.contact.wallHit) {
      // Lose the part of the velocity that went into the wall.
      this.slideAlong(v, this.contact.wallNormal);
      const h = Math.hypot(v.x, v.z);
      this.glideSpeed = v.length();
      if (h > 0.5) this.heading = Math.atan2(-v.x, -v.z);
      this.glidePitch = MathUtils.clamp(Math.atan2(v.y, Math.max(h, 1e-6)), maxDown, maxUp);
      if (this.glideSpeed < gl.furlBelowSpeed) {
        this.velocity.copy(v);
        this.state = 'falling';
      }
    }
  }

  /**
   * Glide steering and the energy model, shared by free flight and flight on the rope (D45):
   * mouse and keys set pitch and bank exactly the same way in both.
   */
  private steerGlide(dt: number, input: ControlInput, tethered: boolean): void {
    const gl = tuning.glide;
    const trim = handsOffAngle();
    const maxDown = gl.maxDivePitchDeg * DEG;
    const maxUp = gl.maxClimbPitchDeg * DEG;
    // D160: just after a release the swing's rotation carries on, and control fades in (w: 0 to 1).
    let w = 1;
    if (!tethered && this.releaseFade > 0) {
      const fade = Math.max(gl.releaseFadeTime, 1e-6);
      w = MathUtils.smoothstep(1 - this.releaseFade / fade, 0, 1);
      this.releaseFade = Math.max(0, this.releaseFade - dt);
      const carry = (1 - w) * dt;
      this.glidePitch = MathUtils.clamp(this.glidePitch + this.carriedRates.x * carry, -RELEASE_PITCH_MAX, RELEASE_PITCH_MAX);
      this.heading += this.carriedRates.y * carry;
      this.bank = MathUtils.clamp(this.bank + this.carriedRates.z * carry, -gl.bankLimitDeg * DEG, gl.bankLimitDeg * DEG);
    }

    // Mouse: X turns directly (with auto-roll), Y sets a held pitch offset.
    this.heading -= this.queuedLook.x * gl.mouseYawGain * w;
    this.mouseYawRate = MathUtils.lerp(this.mouseYawRate, (this.queuedLook.x * gl.mouseYawGain) / dt, 1 - Math.exp(-dt * 10));
    this.mousePitch = MathUtils.clamp(this.mousePitch + this.queuedLook.y * gl.mousePitchGain, maxDown - trim, maxUp - trim);

    // Keys / left stick: W dives, S pulls up, A/D bank.
    const pitchCmd = -input.move.y;
    let target = trim + this.mousePitch + (pitchCmd > 0 ? pitchCmd * (maxUp - trim) : pitchCmd * (trim - maxDown));
    target = MathUtils.clamp(target, maxDown, maxUp);

    // A stall (D41, D50): too slow and the sail stops carrying the wanderer. It never turns the
    // glider for the player: the nose stays where it is held. Instead the sail sags: lift drains away
    // (an extra sink), the drop feeds a little airspeed back, and the wings shudder. Holding the nose
    // up keeps it mushing; letting the nose fall or diving flies out of it.
    if (!this.stalled && this.glideSpeed < gl.minSpeed) {
      this.stalled = true;
      this.stallTime = 0;
    } else if (this.stalled && this.glideSpeed >= gl.stallRecoverySpeed) {
      this.stalled = false;
    }
    const pitchRate = gl.pitchRateDeg;
    if (this.stalled) {
      this.stallTime += dt;
      this.stallSink = Math.max(-gl.stallMaxSink, this.stallSink - gl.stallLiftLoss * tuning.grounded.gravity * dt);
      this.glideSpeed += gl.stallSpeedGain * tuning.grounded.gravity * dt;
    } else {
      this.stallSink *= Math.exp(-dt / gl.stallSinkRecoveryTime);
    }
    if (tethered) {
      // On the rope (D45) the rope sets the flight path; the controls turn it from there, like a kite:
      // S and mouse-up climb, W and mouse-down dive, and with no input it rides up gently.
      const gr = tuning.grapple;
      this.mousePitch = 0;
      const rate = (pitchCmd * gr.kitePitchRateDeg + gr.kiteClimbRateDeg) * DEG;
      this.glidePitch = MathUtils.clamp(this.glidePitch + rate * dt + this.queuedLook.y * gl.mousePitchGain, -Math.PI / 2, Math.PI / 2);
    } else {
      const maxStep = pitchRate * DEG * dt;
      this.glidePitch += MathUtils.clamp(target - this.glidePitch, -maxStep, maxStep) * w;
    }

    // Bank: keys / stick set a bank angle and the turn rate follows from it (coordinated turn).
    // Mouse yaw was applied directly above; it only adds visual auto-roll, not extra turn.
    const bankLimit = gl.bankLimitDeg * DEG;
    const maxBankStep = gl.bankRateDeg * DEG * dt;
    this.keyBank += MathUtils.clamp(input.move.x * bankLimit - this.keyBank, -maxBankStep, maxBankStep);
    this.heading -= ((tuning.grounded.gravity * Math.tan(this.keyBank)) / Math.max(this.glideSpeed, gl.minSpeed)) * dt * w;
    const wobble = this.stalled ? Math.sin(this.stallTime * Math.PI * 2 * gl.stallWobbleHz) * gl.stallWobbleDeg * DEG : 0;
    const rollTarget = MathUtils.clamp(this.keyBank + this.mouseYawRate * gl.autoRollGain + wobble, -bankLimit, bankLimit);
    this.bank += MathUtils.clamp(rollTarget - this.bank, -maxBankStep, maxBankStep) * w;

    // Energy: altitude ↔ speed. D157: banking costs speed in proportion to the bank angle.
    this.glideSpeed += glideAcceleration(this.glideSpeed, this.glidePitch) * dt;
    if (!tethered) this.glideSpeed -= gl.turnDragPerRad * Math.abs(this.bank) * dt;
    if (tethered) {
      // The rope, not the sail, sets the top speed while tied on.
      this.glideSpeed = MathUtils.clamp(this.glideSpeed, 0, tuning.grapple.releaseSpeedCap);
      return;
    }
    if (this.glideSpeed > gl.maxSpeed) {
      const bleed = (tuning.falling.terminalSpeed - gl.maxSpeed) / gl.overspeedBleedTime;
      this.glideSpeed = Math.max(gl.maxSpeed, this.glideSpeed - bleed * dt);
    }
    this.glideSpeed = Math.max(this.glideSpeed, gl.minimumAirspeed);
  }


  // ───────────────────────── Wall running and climbing (D46) ─────────────────────────

  /**
   * Feels for a wall at chest height along a horizontal direction. On a hit within the capsule radius
   * plus `reach`, writes its horizontal outward normal (pointing back toward the wanderer).
   */
  private feelWall(dirX: number, dirZ: number, reach: number, outNormal: Vector3): boolean {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-6) return false;
    const w = tuning.wall;
    const dir = WALL_DIR.set(dirX / len, 0, dirZ / len);
    const from = WALL_FROM.set(this.position.x, this.position.y + w.chestHeight, this.position.z);
    const hit = this.world.collision.raycast(from, dir, tuning.capsule.radius + reach, this.hit);
    if (!hit || Math.abs(hit.normal.y) > w.maxNormalY) return false;
    outNormal.copy(hit.normal);
    if (outNormal.dot(dir) > 0) outNormal.negate();
    outNormal.y = 0;
    if (outNormal.lengthSq() < 1e-6) return false;
    outNormal.normalize();
    return true;
  }

  /** From a fall or a glide: a wall close at the side while moving fast along it starts a run. */
  private tryWallRun(velocity: Vector3): boolean {
    const w = tuning.wall;
    if (this.wallCooldown > 0) return false;
    const hx = velocity.x;
    const hz = velocity.z;
    const h = Math.hypot(hx, hz);
    if (h < w.runMinSpeed) return false;
    const n = WALL_NORMAL;
    // Right of the motion is (-z, x); feel both sides.
    let found = this.feelWall(-hz, hx, w.runReach, n) || this.feelWall(hz, -hx, w.runReach, n);
    if (!found && this.contact.wallHit && Math.abs(this.contact.wallNormal.y) <= w.maxNormalY) {
      found = this.feelWall(-this.contact.wallNormal.x, -this.contact.wallNormal.z, w.runReach, n);
    }
    if (!found) return false;
    const into = hx * n.x + hz * n.z;
    const ax = hx - n.x * into;
    const az = hz - n.z * into;
    const along = Math.hypot(ax, az);
    if (along < w.runMinSpeed || along < h * w.runMinAlongShare) return false;
    this.velocity.set(ax, MathUtils.clamp(velocity.y, -w.runEntrySinkMax, w.runEntryRiseMax), az);
    this.wallNormal.copy(n);
    this.state = 'wallrunning';
    this.wallTime = 0;
    this.unfurling = false;
    this.stalled = false;
    this.stallSink = 0;
    this.flutterSink = 0;
    this.heading = Math.atan2(-ax, -az);
    return true;
  }

  private stepWallRunning(dt: number, input: ControlInput): void {
    const w = tuning.wall;
    const v = this.velocity;
    const n = this.wallNormal;
    if (input.consumePressed('jump')) {
      // D158: Space unfurls straight off the wall: the run's speed along it, a small push out so
      // the sail does not run straight back on, and the sail open at once.
      const along = v.x * n.x + v.z * n.z;
      v.x -= n.x * along;
      v.z -= n.z * along;
      v.addScaledVector(n, w.unfurlPush);
      this.leaveWall();
      this.enterGlide(v, this.heading);
      this.sailOpen = 1;
      return;
    }
    this.wallTime += dt;
    const into = v.x * n.x + v.z * n.z;
    v.x -= n.x * into;
    v.z -= n.z * into;
    const h = Math.hypot(v.x, v.z);
    // D52: a run builds speed like a dive (more with W held); S brakes.
    let speed = h;
    if (input.move.y < 0) speed = Math.max(0, speed - w.runBrake * dt);
    else if (speed > w.runMaxSpeed) speed = Math.max(w.runMaxSpeed, speed - w.runOverspeedBleed * dt);
    else speed = Math.min(w.runMaxSpeed, speed + (w.runBoost + (input.move.y > 0 ? w.runAcceleration : 0)) * dt);
    if (h > 1e-6) {
      v.x *= speed / h;
      v.z *= speed / h;
      this.heading = Math.atan2(-v.x, -v.z);
    }
    const grip = this.wallTime < w.runStickTime ? 0 : w.runGravityMax * MathUtils.smoothstep(this.wallTime, w.runStickTime, w.runMaxTime);
    v.y -= tuning.grounded.gravity * grip * dt;

    const move = this.tmp.copy(v).addScaledVector(n, -w.stickSpeed).multiplyScalar(dt);
    const before = this.tmp3.copy(v);
    this.moveAndCollide(move, this.contact);
    if (this.contact.grounded) {
      this.land(before, this.contact.groundNormal);
      return;
    }
    if (this.contact.wallHit && v.y > 0 && this.contact.wallNormal.y < -0.5) v.y = 0; // a ceiling
    // The wall ran out (an edge, a gap), or the run is spent: carry on falling at the same speed.
    if (!this.feelWall(-n.x, -n.z, w.runReach + 0.4, WALL_NORMAL) || speed < w.runEndSpeed || this.wallTime > w.runMaxTime) {
      this.leaveWall();
      return;
    }
    // Follow gentle curves and corners of the same wall.
    if (WALL_NORMAL.dot(n) > 0.7) n.copy(WALL_NORMAL);
  }

  private leaveWall(): void {
    this.state = 'falling';
    this.wallCooldown = tuning.wall.runCooldown;
    this.climbGrab = 0;
  }

  /**
   * Pressing into a wall that rises above the chest grabs it after a moment (on the ground, or falling
   * slowly enough). Low ledges are still jumped or stepped, never climbed.
   */
  private tryGrab(dt: number, input: ControlInput, view: ViewInfo): boolean {
    const w = tuning.wall;
    const m = input.move;
    if (this.wallCooldown > 0 || m.lengthSq() < 0.25) {
      this.climbGrab = 0;
      return false;
    }
    const dx = -Math.sin(view.yaw) * m.y + Math.cos(view.yaw) * m.x;
    const dz = -Math.cos(view.yaw) * m.y - Math.sin(view.yaw) * m.x;
    const n = WALL_NORMAL;
    if (!this.feelWall(dx, dz, w.climbReach, n) || -(dx * n.x + dz * n.z) / Math.hypot(dx, dz) < 0.7) {
      this.climbGrab = 0;
      return false;
    }
    this.climbGrab += dt;
    if (this.climbGrab < w.climbGrabTime) return false;
    this.climbGrab = 0;
    this.wallNormal.copy(n);
    this.state = 'climbing';
    this.velocity.set(0, 0, 0);
    this.unfurling = false;
    this.skidTimer = 0;
    this.heading = Math.atan2(n.x, n.z);
    this.clearSafeTrail();
    return true;
  }

  /** A slow climb: W up, S down, A/D across the face. Space pushes off; climbing past the top pulls up onto it. */
  private stepClimbing(dt: number, input: ControlInput): void {
    const w = tuning.wall;
    const n = this.wallNormal;
    const v = this.velocity;
    if (input.consumePressed('jump')) {
      v.set(n.x * w.climbJumpOut, w.climbJumpUp, n.z * w.climbJumpOut);
      this.leaveWall();
      return;
    }
    // Right along the face, as seen facing it: (-n) × up.
    v.set(n.z * input.move.x * w.climbSpeed, input.move.y * w.climbSpeed, -n.x * input.move.x * w.climbSpeed);
    const move = this.tmp.copy(v).addScaledVector(n, -w.stickSpeed).multiplyScalar(dt);
    this.moveAndCollide(move, this.contact);
    if (this.contact.grounded && input.move.y <= 0) {
      // Climbed back down to the floor.
      this.state = 'grounded';
      this.velocity.set(0, 0, 0);
      this.coyote = 0;
      return;
    }
    if (!this.feelWall(-n.x, -n.z, w.climbReach + 0.3, WALL_NORMAL)) {
      if (input.move.y > 0 && this.mantle(n)) return;
      this.velocity.set(0, 0, 0);
      this.leaveWall();
      return;
    }
    if (WALL_NORMAL.dot(n) > 0.5) n.copy(WALL_NORMAL);
    this.heading = Math.atan2(n.x, n.z);
  }

  /** Pulls up over a top edge onto walkable ground just beyond it. */
  private mantle(n: Vector3): boolean {
    const w = tuning.wall;
    const reach = tuning.capsule.radius + w.mantleReach;
    const from = WALL_FROM.set(this.position.x - n.x * reach, this.position.y + w.mantleProbeHeight, this.position.z - n.z * reach);
    const hit = this.world.collision.raycast(from, this.tmp.set(0, -1, 0), w.mantleProbeHeight + 0.2, this.hit);
    if (!hit || hit.normal.y < this.minGroundY) return false;
    this.position.set(from.x, hit.point.y + 0.02, from.z);
    this.state = 'grounded';
    this.velocity.set(0, 0, 0);
    this.coyote = 0;
    this.wallCooldown = tuning.wall.runCooldown;
    return true;
  }

  // ───────────────────────── Grapple and tow (D40) ─────────────────────────

  /** Where the rope leaves the wanderer (local). */
  hand(out: Vector3): Vector3 {
    return out.copy(this.position).addScaledVector(UP, tuning.grapple.handHeight);
  }

  /** The far end of the visible rope (local), or null with no rope out. */
  ropeEnd(out: Vector3): Vector3 | null {
    if (this.tow) return this.tow.target.getPoint(out);
    if (this.shot) return out.copy(this.shot.tip);
    return null;
  }

  /** D159: rope tension 0-1 from distance over length (slack below `tensionFrom`, full at `tensionTo`). */
  get ropeTension(): number {
    if (!this.tow) return 0;
    const gr = tuning.grapple;
    return MathUtils.smoothstep(this.ropeRatio, gr.tensionFrom, Math.max(gr.tensionTo, gr.tensionFrom + 1e-3));
  }

  /**
   * The point the view's center is on, within grapple range (or the farthest point if nothing is
   * hit), and the moving body that point belongs to, if any. Aims from the camera so what is under
   * the screen center is what the rope goes for.
   */
  private aim(view: ViewInfo, outPoint: Vector3): GrappleBody | null {
    const gr = tuning.grapple;
    const eye = this.hand(AIM_EYE);
    const from = AIM_FROM.copy(view.origin ?? eye);
    // Start level with the wanderer, so geometry between the camera and the player is ignored.
    from.addScaledVector(view.forward, Math.max(0, AIM_TMP.subVectors(eye, from).dot(view.forward)));
    const reach = gr.range + from.distanceTo(eye);
    // Static geometry first; a car in front of it (within the aim assist) wins.
    this.aimHitStatic = this.world.collision.raycast(from, view.forward, reach, this.hit) !== null;
    const wall = this.aimHitStatic ? this.hit.distance : reach;
    AIM_END.copy(from).addScaledVector(view.forward, wall);
    let best = wall;
    let body: GrappleBody | null = null;
    for (const t of this.world.towables) {
      const b = t as Partial<GrappleBody>;
      if (!b.getSegment || b.hitRadius === undefined || b.canHold?.() === false) continue;
      b.getSegment(SEG_A, SEG_B);
      const d = segmentDistance(from, AIM_END, SEG_A, SEG_B);
      const along = d.s * wall;
      if (d.distance <= b.hitRadius + gr.bodyAimAssist && along <= best) {
        best = along;
        body = t as GrappleBody;
      }
    }
    outPoint.copy(from).addScaledVector(view.forward, best);
    return body;
  }

  /**
   * Where the rope would tie on if fired now (D47, the aim mote): writes the point and the surface
   * normal and returns true when solid geometry or a moving body is under the view's center within
   * range of the hand; false when the rope would fly out and come back.
   */
  grappleAim(view: ViewInfo, outPoint: Vector3, outNormal: Vector3): boolean {
    const body = this.aim(view, outPoint);
    const hand = this.hand(this.tmp2);
    if (body) {
      body.getPoint(this.tmp);
      outNormal.subVectors(hand, outPoint).normalize();
      return this.tmp.distanceTo(hand) <= tuning.grapple.range + tuning.train.carLength;
    }
    // aim() leaves this.hit holding the static hit when there was one.
    if (!this.aimHitStatic) return false;
    const d = outPoint.distanceTo(hand);
    if (d > tuning.grapple.range || d < tuning.grapple.minRopeLength) return false;
    outNormal.copy(this.hit.normal);
    if (outNormal.dot(view.forward) > 0) outNormal.negate();
    return true;
  }

  /** The train car the rope would go for right now, or null (drives the candidate shimmer). */
  findGrappleTarget(view: ViewInfo): Towable | null {
    const body = this.aim(view, this.tmp3);
    if (!body) return null;
    return body.getPoint(this.tmp2).distanceTo(this.hand(this.tmp)) <= tuning.grapple.range + tuning.train.carLength ? body : null;
  }

  /** Fires the rope toward whatever is under the view's center. It always flies, hit or miss. */
  private fireShot(view: ViewInfo): void {
    this.aim(view, this.tmp3);
    const hand = this.hand(this.tmp2);
    const dir = new Vector3().subVectors(this.tmp3, hand);
    const dist = dir.length();
    if (dist < 1e-3) dir.copy(view.forward);
    else dir.multiplyScalar(1 / dist);
    // Fly a little past the aim point, so a moving car can still be met.
    const start = hand.clone();
    this.shotsFired++;
    this.shot = { start, dir, length: 0, maxLength: Math.min(tuning.grapple.range, dist + tuning.grapple.bodyAimAssist * 2), phase: 'out', tip: start.clone() };
  }

  private stepShot(dt: number, input: ControlInput): void {
    const shot = this.shot;
    if (!shot) return;
    const gr = tuning.grapple;
    if (this.state === 'towed' || this.state === 'recovering') {
      this.shot = null;
      return;
    }
    if (shot.phase === 'out') {
      if (!input.isDown('grapple')) {
        shot.phase = 'back';
      } else {
        const prev = shot.length;
        shot.length = Math.min(shot.maxLength, shot.length + gr.shotSpeed * dt);
        SHOT_A.copy(shot.start).addScaledVector(shot.dir, prev);
        SHOT_B.copy(shot.start).addScaledVector(shot.dir, shot.length);
        shot.tip.copy(SHOT_B);
        // Nearest hit along this step of the tip's flight: static geometry or a moving body.
        let hitAt = Infinity;
        let body: Towable | null = null;
        const hand = this.hand(SHOT_HAND);
        const seg = shot.length - prev;
        if (seg > 0 && this.world.collision.raycast(SHOT_A, shot.dir, seg, this.hit)) {
          const at = prev + this.hit.distance;
          if (SHOT_HIT.copy(shot.start).addScaledVector(shot.dir, at).distanceTo(hand) >= gr.minRopeLength) hitAt = at;
        }
        const segLen = seg;
        for (const t of this.world.towables) {
          const b = t as Partial<GrappleBody>;
          if (!b.getSegment || b.hitRadius === undefined || b.canHold?.() === false) continue;
          b.getSegment(SEG_A, SEG_B);
          const d = segmentDistance(SHOT_A, SHOT_B, SEG_A, SEG_B);
          const along = prev + d.s * segLen;
          if (d.distance <= b.hitRadius + gr.bodyAimAssist && along < hitAt) {
            hitAt = along;
            body = t;
          }
        }
        if (body) {
          this.attach(body);
          return;
        }
        if (hitAt < Infinity) {
          this.anchor.point.copy(shot.start).addScaledVector(shot.dir, hitAt);
          this.attach(this.anchor);
          return;
        }
        if (shot.length >= shot.maxLength) shot.phase = 'back';
      }
    }
    if (shot.phase === 'back') {
      // Reel the tip back to the hand, wherever the hand has got to.
      const hand = this.hand(SHOT_HAND);
      const toHand = SHOT_A.subVectors(hand, shot.tip);
      const d = toHand.length();
      const step = gr.retractSpeed * dt;
      if (d <= step) this.shot = null;
      else shot.tip.addScaledVector(toHand, step / d);
    }
  }

  private attach(target: Towable): void {
    const gr = tuning.grapple;
    if (this.state === 'gliding') {
      this.glideVelocity(this.velocity);
      this.velocity.y += this.stallSink;
    }
    const dist = target.getPoint(this.tmp).distanceTo(this.hand(this.tmp2));
    this.tow = { target, time: 0, ropeLength: Math.max(dist, gr.minRopeLength) };
    this.ropeTies++;
    this.shot = null;
    // Flight on the rope is a glide (D45): the sail opens, the same controls carry on.
    if (this.state !== 'gliding') {
      this.keyBank = 0;
      this.mousePitch = 0;
      this.bank = 0;
    }
    this.state = 'towed';
    this.unfurling = false;
    this.skidTimer = 0;
    this.stalled = false;
    this.stallSink = 0;
    this.glideFromVelocity(this.velocity, 0);
  }

  /** Sets airspeed, heading and flight-path angle from a world velocity (heading kept when near vertical). */
  private glideFromVelocity(v: Vector3, minSpeed: number): void {
    const h = Math.hypot(v.x, v.z);
    this.glideSpeed = Math.max(v.length(), minSpeed);
    if (h > 0.5) this.heading = Math.atan2(-v.x, -v.z);
    this.glidePitch = Math.atan2(v.y, Math.max(h, 1e-6));
  }

  /**
   * Flying on the rope (D45), like a kite: the sail flies with the usual glide controls and camera,
   * and the rope only stops the wanderer getting farther away than its length. When it goes taut it
   * turns the flight around the anchor instead of stopping it (a static anchor gives most of the
   * lost speed back along the new direction), and a moving target hauls the wanderer after it, hard
   * but not instantly. Shift reels in.
   */
  private stepTowed(dt: number, input: ControlInput): void {
    const gr = tuning.grapple;
    const tow = this.tow;
    if (!tow) {
      this.state = 'falling';
      return;
    }
    tow.time += dt;
    const moving = tow.target.kind !== 'anchor';
    const limit = !moving ? gr.swingMaxAttachTime : tow.target.kind === 'whale' ? gr.whaleMaxAttachTime : gr.maxAttachTime;
    const targetVel = tow.target.getVelocity(TOW_VEL);
    const point = tow.target.getPoint(TOW_POINT);

    // A target that leaves its track (a bomber hull running off the end of its line) lets go: the
    // release keeps the momentum and the bonus, as a let-go does.
    if (!input.isDown('grapple') || (limit > 0 && tow.time >= limit) || tow.target.canHold?.() === false) {
      this.release(true, targetVel);
      return;
    }
    const dist = point.distanceTo(this.hand(this.tmp2));
    if (moving && dist > gr.snapDistance) {
      this.release(false, targetVel);
      return;
    }
    if (input.isDown('stride')) tow.ropeLength = Math.max(gr.minRopeLength, tow.ropeLength - gr.reelSpeed * dt);

    this.steerGlide(dt, input, true);
    const v = this.glideVelocity(this.velocity);
    // A stalled sail carries no weight: on the rope that is a plain pendulum, so the part of gravity
    // across the flight path (which lift otherwise holds) acts too.
    this.stallSink = 0;
    if (this.stalled) {
      const c = Math.cos(this.glidePitch);
      const sin = Math.sin(this.glidePitch);
      const g = tuning.grounded.gravity * dt;
      v.x += -Math.sin(this.heading) * c * g * sin;
      v.y += -g + sin * g * sin;
      v.z += -Math.cos(this.heading) * c * g * sin;
    }
    if (moving) {
      // A towed kite rides along with its target: the wanderer's velocity relative to it dies away,
      // so the sail's own steering (turning, climbing, diving) moves it around the target.
      const rel = this.tmp3.subVectors(v, targetVel);
      v.addScaledVector(rel, -(1 - Math.exp(-dt * gr.towDamping)));
    }

    this.air = this.world.updrafts ? this.world.updrafts.sample(this.position) : 0;
    const move = this.tmp.copy(v);
    move.y += this.air;
    this.moveAndCollide(move.multiplyScalar(dt), this.contact);
    // Never lands while tied on: skims along the ground and walls instead.
    if (this.contact.grounded) this.slideAlong(v, this.contact.groundNormal);
    if (this.contact.wallHit) this.slideAlong(v, this.contact.wallNormal);
    const wasTaut = this.ropeTaut;
    this.constrainRope(point, targetVel, tow.ropeLength, moving, dt);
    if (this.ropeTaut && !wasTaut) this.ropeTautEvents++;
    this.ropeRatio = point.distanceTo(this.hand(this.tmp2)) / Math.max(tow.ropeLength, 1e-6);
    this.glideFromVelocity(v, 0);
    input.consumePressed('jump');
  }

  /**
   * The rope cannot get longer. Going taut on a static anchor turns the velocity along the swing and
   * gives back most of the speed the turn would cost (`ropeKeep`), so swings feed momentum. On a moving
   * target it pulls the relative velocity in at up to `towPull`, with a little stretch before it holds hard.
   */
  private constrainRope(point: Vector3, pointVel: Vector3, length: number, moving: boolean, dt: number): void {
    const gr = tuning.grapple;
    const out = ROPE_OUT.subVectors(this.hand(this.tmp2), point);
    const d = out.length();
    this.ropeTaut = false;
    if (d <= length - gr.tautSlack || d < 1e-6) return;
    if (d <= length) {
      // Within a hair of full length: taut, but nothing to pull back.
      this.ropeTaut = true;
      if (!moving) {
        const speed = this.velocity.length();
        if (speed > gr.ropeKeepMinSpeed) this.velocity.setLength(Math.min(gr.releaseSpeedCap, speed + gr.swingPump * dt));
      }
      return;
    }
    out.multiplyScalar(1 / d);
    const v = this.velocity;
    const rel = v.dot(out) - pointVel.dot(out);
    if (rel > 0) {
      if (moving) {
        v.addScaledVector(out, -Math.min(rel, gr.towPull * dt));
      } else {
        const before = v.length();
        v.addScaledVector(out, -rel);
        const after = v.length();
        if (after > gr.ropeKeepMinSpeed) v.setLength(after + (before - after) * gr.ropeKeep);
      }
    }
    // D51: a taut swing round a static anchor picks up speed, so every swing flings harder.
    this.ropeTaut = true;
    if (!moving) {
      const speed = v.length();
      if (speed > gr.ropeKeepMinSpeed) v.setLength(Math.min(gr.releaseSpeedCap, speed + gr.swingPump * dt));
    }
    const excess = d - length - (moving ? gr.towStretch : 0);
    if (excess > 0) {
      // Fully stretched: it holds hard, and no velocity is left heading away.
      const left = v.dot(out) - pointVel.dot(out);
      if (left > 0) v.addScaledVector(out, -left);
      this.moveAndCollide(ROPE_PULL.copy(out).multiplyScalar(-excess), ROPE_CONTACT);
    }
  }

  /**
   * Lets go. Momentum is kept as it is. From a moving target, `bonus` adds the slingshot: a share of
   * the target's current velocity plus an upward kick (a snapped rope gives none, D7). Fast enough
   * and the sail flies straight on, with the controls as they were; otherwise the wanderer falls and
   * Space unfurls.
   */
  private release(bonus: boolean, targetVel: Vector3): void {
    const gr = tuning.grapple;
    const v = this.velocity;
    const moving = this.tow !== null && this.tow.target.kind !== 'anchor';
    // D160: the sling. On a taut rope the velocity (relative to the target) is the swing's tangent:
    // nothing is left heading away from the anchor. The swing's angular velocity is r × v / |r|².
    const omega = RELEASE_OMEGA.set(0, 0, 0);
    if (this.tow) {
      const r = RELEASE_R.subVectors(this.hand(this.tmp2), this.tow.target.getPoint(this.tmp3));
      const rel = RELEASE_REL.subVectors(v, targetVel);
      const r2 = r.lengthSq();
      if (r2 > 1e-6) {
        if (this.ropeTaut) {
          const out = rel.dot(r) / r2;
          if (out > 0) {
            v.addScaledVector(r, -out);
            rel.addScaledVector(r, -out);
          }
        }
        omega.crossVectors(r, rel).multiplyScalar(1 / r2);
      }
    }
    if (bonus && moving) {
      const vy = targetVel.y < 0 ? targetVel.y * gr.slingshotDownward : targetVel.y;
      v.x += targetVel.x * gr.slingshotFraction;
      v.z += targetVel.z * gr.slingshotFraction;
      v.y += vy * gr.slingshotFraction + gr.slingshotLift;
    }
    if (v.length() > gr.releaseSpeedCap) v.setLength(gr.releaseSpeedCap);
    this.ropeReleases++;
    this.ropeTaut = false;
    this.tow = null;
    this.shot = null;
    this.grappleCooldown = gr.cooldown;
    if (v.length() >= gr.glideReleaseSpeed) {
      const gl = tuning.glide;
      this.state = 'gliding';
      this.glideFromVelocity(v, gl.minimumAirspeed);
      // D160: no clamp to the glide's pitch limits here: a steep sling keeps its true attitude, and
      // control (which keeps to the limits) fades in over the release fade.
      this.glidePitch = MathUtils.clamp(this.glidePitch, -RELEASE_PITCH_MAX, RELEASE_PITCH_MAX);
      this.stalled = this.glideSpeed < gl.minSpeed;
      this.stallTime = 0;
      this.stallSink = 0;
      this.lastReleaseSpeed = this.glideSpeed;
      // D160: attitude straight from the velocity (above), and the swing's rotation carried on.
      this.mousePitch = 0;
      this.carryRates(omega);
      this.releaseFade = gl.releaseFadeTime;
    } else {
      this.state = 'falling';
      this.lastReleaseSpeed = v.length();
    }
  }

  /** D160: turns an angular velocity into the glide's pitch, heading and bank rates. */
  private carryRates(omega: Vector3): void {
    const d = this.glideVelocity(this.tmp).normalize();
    const dd = this.tmp2.crossVectors(omega, d);
    const h2 = d.x * d.x + d.z * d.z;
    const pitchRate = dd.y / Math.max(Math.sqrt(h2), 0.1);
    const yawRate = h2 > 1e-4 ? (d.z * dd.x - d.x * dd.z) / h2 : 0;
    this.carriedRates.set(pitchRate, yawRate, omega.dot(d));
  }

  /** D160: the flight direction's turn rate plus the bank's roll rate, as a world vector (debug). */
  private measureAngularVelocity(dt: number): void {
    const dir = this.state === 'gliding' ? this.glideVelocity(this.tmp) : this.tmp.copy(this.velocity);
    const len = dir.length();
    const flying = this.state === 'gliding' || this.state === 'towed';
    if (len < 0.5 || dt <= 0) {
      this.angularVelocity.set(0, 0, 0);
      this.lastFlightDir.set(0, 0, 0);
      this.lastBank = this.bank;
      return;
    }
    dir.multiplyScalar(1 / len);
    if (this.lastFlightDir.lengthSq() > 0) {
      const turn = this.tmp2.crossVectors(this.lastFlightDir, dir).multiplyScalar(1 / dt);
      if (flying) turn.addScaledVector(dir, (this.bank - this.lastBank) / dt);
      this.angularVelocity.lerp(turn, 1 - Math.exp(-dt * 20));
    }
    this.lastFlightDir.copy(dir);
    this.lastBank = this.bank;
  }

  // ───────────────────────── Deep draft (M1.5, D99) ─────────────────────────

  /**
   * With no floor, the soft catch is a wind: below the draft's top a falling or gliding wanderer's
   * sail fills and the draft carries them back up to the height of their last safe ground. Caught
   * under something and not rising, it falls back to the fade catch.
   */
  private updateDeepDraft(dt: number): void {
    const top = this.world.deepDraft;
    const d = tuning.deepDraft;
    const airborne = this.state === 'falling' || this.state === 'gliding';
    // Only standing somewhere (or the fade catch) ends it: brushing a wall on the way up does not.
    if (top === undefined || this.state === 'grounded' || this.state === 'recovering' || this.state === 'towed') {
      this.drafting = false;
      this.draftLift = 0;
      return;
    }
    const y = this.world.origin.toAbsolute(this.position, this.tmp).y;
    if (!this.drafting && y < top) {
      this.drafting = true;
      this.draftTarget = Math.max(this.lastSafe.y + d.above, top + d.minRise);
      this.draftLow = y;
      this.draftStill = 0;
    }
    if (this.drafting && y >= this.draftTarget) this.drafting = false;
    let lift = 0;
    if (this.drafting && !airborne) {
      // On a wall or a handhold: hold the lift, and no clock runs.
      this.draftStill = 0;
      return;
    }
    if (this.drafting) {
      // Still sinking (the draft braking a fall) or rising is progress; hanging level is not.
      if (y < this.draftLow || y > this.draftLow + d.stuckRise) {
        this.draftLow = y;
        this.draftStill = 0;
      } else if ((this.draftStill += dt) >= d.stuckTime) {
        this.drafting = false;
        this.draftLift = 0;
        this.startCatch();
        return;
      }
      // The gust fills the sail.
      if (this.state === 'falling' && !this.unfurling) {
        this.unfurling = true;
        this.unfurlTimer = 0;
      }
      lift = y < top ? MathUtils.lerp(d.lift[0], d.lift[1], MathUtils.clamp((top - y) / d.ramp, 0, 1)) : d.lift[1];
      lift *= MathUtils.clamp((this.draftTarget - y) / d.ease, 0.2, 1);
    }
    this.draftLift += (lift - this.draftLift) * (1 - Math.exp(-dt * d.response));
    if (!this.drafting && this.draftLift < 0.05) this.draftLift = 0;
  }

  // ───────────────────────── Soft catch ─────────────────────────

  private outOfBounds(): boolean {
    const p = this.position;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return true;
    const a = this.world.origin.toAbsolute(p, this.tmp);
    const min = this.world.boundsMin;
    const max = this.world.boundsMax;
    return a.y < this.world.catchAltitude || a.x < min.x || a.x > max.x || a.z < min.z || a.z > max.z || a.y > max.y;
  }

  /** The soft catch (GDD 4): fade, then reappear on the last safe ground with a gust. */
  startCatch(): void {
    if (this.state === 'recovering') return;
    this.state = 'recovering';
    this.catchTimer = 0;
    this.caught = false;
    this.tow = null;
    this.shot = null;
    this.stalled = false;
    this.stallSink = 0;
    this.unfurling = false;
    this.stumbleTimer = 0;
    this.flutterTimer = 0;
    this.knockback.set(0, 0, 0);
    if (!Number.isFinite(this.position.x + this.position.y + this.position.z)) {
      this.world.origin.toLocal(this.lastSafe, this.position);
      this.previous.copy(this.position);
      this.velocity.set(0, 0, 0);
    }
  }

  /** 0 → 1 → 0 over the catch, for the screen fade. */
  get catchFade(): number {
    if (this.state !== 'recovering') return 0;
    const t = this.catchTimer / tuning.catch.fadeDuration;
    return t < 0.5 ? t * 2 : Math.max(0, 2 - t * 2);
  }

  private stepRecovering(dt: number): void {
    this.catchTimer += dt;
    if (!this.caught && this.catchTimer >= tuning.catch.fadeDuration / 2) {
      this.caught = true;
      this.catchCount++;
      this.world.origin.toLocal(this.lastSafe, this.position);
      this.previous.copy(this.position);
      this.velocity.set(0, 0, 0);
      this.glideSpeed = 0;
      this.sailOpen = 0;
      this.skidTimer = 0;
      this.onCatchTeleport?.(this.position);
    }
    if (this.catchTimer >= tuning.catch.fadeDuration) {
      this.state = 'grounded';
      this.coyote = 0;
      this.clearSafeTrail();
    }
  }

  // ───────────────────────── Stumble (creature bump, GDD 8) ─────────────────────────

  /** A bump: knockback away from `from` (local), 40% speed loss, and a short glider flutter. */
  stumble(from: Vector3): void {
    if (this.state === 'recovering' || this.stumbleTimer > 0) return;
    const h = tuning.hunter;
    const away = this.tmp.subVectors(this.position, from);
    if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
    away.normalize().multiplyScalar(h.knockbackSpeed);
    this.stumbleTimer = h.flutterDuration;
    if (this.state === 'gliding') {
      this.glideSpeed *= 1 - h.bumpSpeedLoss;
      this.flutterTimer = h.flutterDuration;
      this.knockback.copy(away);
    } else {
      this.velocity.multiplyScalar(1 - h.bumpSpeedLoss).add(away);
    }
    if (this.state === 'towed') {
      this.tow = null;
      this.shot = null;
      this.grappleCooldown = tuning.grapple.cooldown;
      this.enterGlide(this.velocity, this.heading);
    }
  }

  // ───────────────────────── Collision helpers ─────────────────────────

  /** Moves by `delta` in sub-steps no longer than half the capsule radius, so nothing tunnels. */
  private moveAndCollide(delta: Vector3, contact: CapsuleContact): void {
    resetContact(contact);
    const r = tuning.capsule.radius;
    const len = delta.length();
    const steps = Math.max(1, Math.ceil(len / (r * 0.5)));
    const step = delta.multiplyScalar(1 / steps);
    const c = resetContact(SUB_CONTACT);
    for (let i = 0; i < steps; i++) {
      this.position.add(step);
      resetContact(c);
      this.world.collision.resolveCapsule(this.position, r, tuning.player.height, this.minGroundY, c);
      if (!c.hit) continue;
      contact.hit = true;
      if (c.grounded) {
        if (!contact.grounded || c.groundNormal.y > contact.groundNormal.y) contact.groundNormal.copy(c.groundNormal);
        contact.grounded = true;
        // Remove the into-ground part of the remaining step.
        const into = step.dot(c.groundNormal);
        if (into < 0) step.addScaledVector(c.groundNormal, -into);
      }
      if (c.wallHit) {
        contact.wallHit = true;
        contact.wallNormal.add(c.wallNormal);
        const into = step.dot(c.wallNormal);
        if (into < 0) step.addScaledVector(c.wallNormal, -into);
      }
    }
    if (contact.wallHit && contact.wallNormal.lengthSq() > 0) contact.wallNormal.normalize();
  }

  private slideAlong(v: Vector3, normal: Vector3): void {
    const into = v.dot(normal);
    if (into < 0) v.addScaledVector(normal, -into);
  }
}

interface SafeSample {
  time: number;
  position: Vector3;
}
const SAFE_TRAIL_MAX = 64;

const SUB_CONTACT = emptyContact();
const ROPE_CONTACT = emptyContact();
const ROPE_OUT = new Vector3();
const RELEASE_OMEGA = new Vector3();
/** D160: a release keeps its pitch up to just short of vertical (where heading is lost). */
const RELEASE_PITCH_MAX = 89 * DEG;
const RELEASE_R = new Vector3();
const RELEASE_REL = new Vector3();
const ROPE_PULL = new Vector3();
const TOW_VEL = new Vector3();
const TOW_POINT = new Vector3();
const AIM_EYE = new Vector3();
const AIM_FROM = new Vector3();
const AIM_TMP = new Vector3();
const AIM_END = new Vector3();
const SEG_A = new Vector3();
const SEG_B = new Vector3();
const SHOT_HAND = new Vector3();
const SHOT_A = new Vector3();
const SHOT_B = new Vector3();
const SHOT_HIT = new Vector3();

/** Closest distance between segments p1–q1 and p2–q2, and the parameter `s` (0–1) on the first. */
export function segmentDistance(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): { distance: number; s: number } {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    s = 0;
    t = 0;
  } else if (a <= 1e-9) {
    t = MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) {
      s = MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-9 ? MathUtils.clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }
  const dx = rx + d1x * s - d2x * t;
  const dy = ry + d1y * s - d2y * t;
  const dz = rz + d1z * s - d2z * t;
  return { distance: Math.sqrt(dx * dx + dy * dy + dz * dz), s };
}
const STEP_CONTACT = emptyContact();
const WALL_DIR = new Vector3();
const WALL_FROM = new Vector3();
const WALL_NORMAL = new Vector3();
const STEP_PROBE = new Vector3();
/** Center plus four points around the foot (x, z pairs, unit radius). */
const SNAP_OFFSETS = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1];

const NO_INPUT: ControlInput = {
  move: new Vector2(),
  isDown: () => false,
  consumePressed: () => false,
};
