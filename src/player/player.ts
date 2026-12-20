import { MathUtils, Vector2, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Action } from '../core/input';
import { tuning } from '../tuning';
import type { CapsuleContact, CollisionWorld } from '../world/collision';
import { emptyContact, emptyRayHit, resetContact } from '../world/collision';
import type { Towable } from '../world/train';
import type { UpdraftField } from '../world/updrafts';
import { DEG, glideAcceleration, trimAngle } from './glideModel';

/**
 * The wanderer's movement (GDD 4). Physics runs at the fixed rate in local coordinates.
 *
 * States: grounded, falling, gliding, towed, recovering (soft catch). "Stumbled" is a timed
 * overlay on the current state (see DECISIONS.md), reported through `displayState`.
 * No state can kill; every way out of bounds ends in the soft catch.
 */

export type PlayerState = 'grounded' | 'falling' | 'gliding' | 'towed' | 'recovering';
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
}

export interface PlayerWorld {
  collision: CollisionWorld;
  updrafts: UpdraftField | null;
  towables: readonly Towable[];
  origin: FloatingOrigin;
  catchAltitude: number;
  /** Absolute bounds. */
  boundsMin: Vector3;
  boundsMax: Vector3;
}

export interface TowState {
  target: Towable;
  time: number;
  ropeLength: number;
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
  private stallRecovery = false;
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
  catchTimer = 0;
  private caught = false;
  catchCount = 0;
  /** Called at the moment of the catch teleport, with the new local feet position. */
  onCatchTeleport: ((local: Vector3) => void) | null = null;

  tow: TowState | null = null;
  grappleCooldown = 0;
  /** Set on release, for tests and tuning: speed right after the last tow release. */
  lastReleaseSpeed = 0;

  stumbleTimer = 0;
  private flutterTimer = 0;
  private flutterSink = 0;
  private readonly knockback = new Vector3();

  /** Updraft air speed at the player last step (for effects and debug). */
  air = 0;
  readonly contact: CapsuleContact = emptyContact();

  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly tmp3 = new Vector3();
  private readonly hit = emptyRayHit();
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
    return this.state === 'gliding' ? this.glideSpeed * Math.sin(this.glidePitch) + this.air : this.velocity.y;
  }

  get airborne(): boolean {
    return this.state === 'falling' || this.state === 'gliding' || this.state === 'towed';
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
  }

  /** Places the player standing at an absolute position (debug teleport, save restore). */
  teleport(absolute: Vector3, yaw?: number): void {
    this.world.origin.toLocal(absolute, this.position);
    this.previous.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.tow = null;
    this.state = 'grounded';
    this.sailOpen = 0;
    this.unfurling = false;
    this.skidTimer = 0;
    this.stumbleTimer = 0;
    this.coyote = 0;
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

  fixedUpdate(dt: number, input: ControlInput, view: ViewInfo): void {
    this.previous.copy(this.position);
    this.grappleCooldown = Math.max(0, this.grappleCooldown - dt);

    if (this.state !== 'recovering') {
      // Stuck recovery (GDD 4): hold Recover for 3 s.
      this.recoverHold = input.isDown('recover') ? this.recoverHold + dt : 0;
      if (this.recoverHold >= tuning.catch.recoverHoldTime) {
        this.recoverHold = 0;
        this.startCatch();
      } else if (this.outOfBounds()) {
        this.startCatch();
      }
    }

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
    }
    this.queuedLook.set(0, 0);

    // Grapple: from any state but recovery (D8).
    if (input.consumePressed('grapple') && this.state !== 'recovering' && this.state !== 'towed' && this.grappleCooldown <= 0) {
      const target = this.findGrappleTarget(view);
      if (target) this.attach(target);
    }

    // Sail animation follows the state.
    const sailTarget = this.unfurling || this.state === 'gliding' || this.state === 'towed' ? 1 : 0;
    const rate = dt / tuning.glide.unfurlTime;
    this.sailOpen = MathUtils.clamp(this.sailOpen + (sailTarget > this.sailOpen ? rate : -rate), 0, 1);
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

    // Gravity with quadratic drag toward terminal speed, then a hard cap.
    const g = tuning.grounded.gravity;
    v.y -= g * dt;
    const speed = v.length();
    const k = g / (f.terminalSpeed * f.terminalSpeed);
    if (speed > 0) v.multiplyScalar(Math.max(0, 1 - k * speed * dt));
    if (v.length() > f.terminalSpeed) v.setLength(f.terminalSpeed);

    const before = this.tmp3.copy(v);
    this.moveAndCollide(this.tmp.copy(v).multiplyScalar(dt), this.contact);

    if (this.contact.grounded) {
      this.land(before, this.contact.groundNormal);
      return;
    }
    if (this.contact.wallHit) this.slideAlong(v, this.contact.wallNormal);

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
    this.stallRecovery = false;
    this.flutterSink = 0;
  }

  /** World velocity implied by the glide state (excluding wind). */
  glideVelocity(out: Vector3): Vector3 {
    const c = Math.cos(this.glidePitch);
    return out.set(-Math.sin(this.heading) * c, Math.sin(this.glidePitch), -Math.cos(this.heading) * c).multiplyScalar(this.glideSpeed);
  }

  private stepGliding(dt: number, input: ControlInput): void {
    const gl = tuning.glide;
    if (input.consumePressed('jump')) {
      // Furl: drop into a fall carrying the current velocity.
      this.glideVelocity(this.velocity);
      this.state = 'falling';
      this.unfurling = false;
      return;
    }

    const trim = trimAngle();
    const maxDown = gl.maxDivePitchDeg * DEG;
    const maxUp = gl.maxClimbPitchDeg * DEG;

    // Mouse: X turns directly (with auto-roll), Y sets a held pitch offset.
    this.heading -= this.queuedLook.x * gl.mouseYawGain;
    this.mouseYawRate = MathUtils.lerp(this.mouseYawRate, (this.queuedLook.x * gl.mouseYawGain) / dt, 1 - Math.exp(-dt * 10));
    this.mousePitch = MathUtils.clamp(this.mousePitch + this.queuedLook.y * gl.mousePitchGain, maxDown - trim, maxUp - trim);

    // Keys / left stick: W dives, S pulls up, A/D bank.
    const pitchCmd = -input.move.y;
    let target = trim + this.mousePitch + (pitchCmd > 0 ? pitchCmd * (maxUp - trim) : pitchCmd * (trim - maxDown));
    target = MathUtils.clamp(target, maxDown, maxUp);

    // No hard stall: below the minimum speed the nose drops gently and speed rebuilds.
    // Hysteresis: once below minSpeed, keep the nose down until speed is clearly back.
    if (this.glideSpeed < gl.minSpeed) this.stallRecovery = true;
    else if (this.glideSpeed > gl.minSpeed + gl.stallRecoveryMargin) this.stallRecovery = false;
    if (this.stallRecovery) {
      const deficit = Math.max(0, gl.minSpeed - this.glideSpeed);
      const drop = Math.min(gl.noseDropMaxDeg, gl.noseDropMinDeg + deficit * gl.noseDropPerSpeedDeg) * DEG;
      target = Math.min(target, trim - drop);
      this.mousePitch = MathUtils.lerp(this.mousePitch, 0, 1 - Math.exp(-dt * 2));
    }
    const maxStep = gl.pitchRateDeg * DEG * dt;
    this.glidePitch += MathUtils.clamp(target - this.glidePitch, -maxStep, maxStep);

    // Bank: keys / stick set a bank angle and the turn rate follows from it (coordinated turn).
    // Mouse yaw was applied directly above; it only adds visual auto-roll, not extra turn.
    const bankLimit = gl.bankLimitDeg * DEG;
    const maxBankStep = gl.bankRateDeg * DEG * dt;
    this.keyBank += MathUtils.clamp(input.move.x * bankLimit - this.keyBank, -maxBankStep, maxBankStep);
    this.heading -= ((tuning.grounded.gravity * Math.tan(this.keyBank)) / Math.max(this.glideSpeed, gl.minSpeed)) * dt;
    const rollTarget = MathUtils.clamp(this.keyBank + this.mouseYawRate * gl.autoRollGain, -bankLimit, bankLimit);
    this.bank += MathUtils.clamp(rollTarget - this.bank, -maxBankStep, maxBankStep);

    // Energy: altitude ↔ speed.
    this.glideSpeed += glideAcceleration(this.glideSpeed, this.glidePitch) * dt;
    if (this.glideSpeed > gl.maxSpeed) {
      const bleed = (tuning.falling.terminalSpeed - gl.maxSpeed) / gl.overspeedBleedTime;
      this.glideSpeed = Math.max(gl.maxSpeed, this.glideSpeed - bleed * dt);
    }
    this.glideSpeed = Math.max(this.glideSpeed, gl.minimumAirspeed);

    // Stumble flutter: lift falls to half for a moment (GDD 8).
    if (this.flutterTimer > 0) {
      this.flutterTimer = Math.max(0, this.flutterTimer - dt);
      this.flutterSink -= (1 - tuning.hunter.flutterLiftMultiplier) * tuning.grounded.gravity * Math.cos(this.glidePitch) * dt;
    } else {
      this.flutterSink = MathUtils.lerp(this.flutterSink, 0, 1 - Math.exp(-dt * 2));
    }

    this.air = this.world.updrafts ? this.world.updrafts.sample(this.position) : 0;
    const v = this.glideVelocity(this.tmp2);
    const move = this.tmp.copy(v);
    move.y += this.air + this.flutterSink;
    move.add(this.knockback);
    this.knockback.multiplyScalar(Math.exp(-dt * 3));
    const before = this.tmp3.copy(move);
    this.moveAndCollide(move.multiplyScalar(dt), this.contact);

    if (this.contact.grounded) {
      this.land(before, this.contact.groundNormal);
      return;
    }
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

  // ───────────────────────── Grapple and tow ─────────────────────────

  /** The tow-able target the grapple would pick right now, or null (also used for the shimmer). */
  findGrappleTarget(view: ViewInfo): Towable | null {
    const gr = tuning.grapple;
    const eye = this.tmp2.copy(this.position);
    eye.y += tuning.camera.pivotHeight;
    const cosCone = Math.cos(gr.coneDeg * DEG);
    let best: Towable | null = null;
    let bestDist = Infinity;
    const p = this.tmp3;
    for (const t of this.world.towables) {
      t.getPoint(p);
      const to = p.sub(eye);
      const dist = to.length();
      if (dist > gr.range || dist < 0.5 || dist >= bestDist) continue;
      if (to.dot(view.forward) / dist < cosCone) continue;
      to.multiplyScalar(1 / dist);
      if (this.world.collision.raycast(eye, to, dist - gr.lineOfSightSlack, this.hit)) continue;
      best = t;
      bestDist = dist;
    }
    return best;
  }

  private attach(target: Towable): void {
    if (this.state === 'gliding') this.glideVelocity(this.velocity);
    target.getPoint(this.tmp);
    this.tow = { target, time: 0, ropeLength: Math.min(this.tmp.distanceTo(this.position), tuning.grapple.snapDistance) };
    this.state = 'towed';
    this.unfurling = false;
    this.skidTimer = 0;
  }

  private stepTowed(dt: number, input: ControlInput): void {
    const gr = tuning.grapple;
    const tow = this.tow;
    if (!tow) {
      this.state = 'falling';
      return;
    }
    tow.time += dt;
    const maxTime = tow.target.kind === 'whale' ? gr.whaleMaxAttachTime : gr.maxAttachTime;
    const targetVel = tow.target.getVelocity(this.tmp2);
    const point = tow.target.getPoint(this.tmp3);

    if (!input.isDown('grapple') || tow.time >= maxTime) {
      this.release(true, targetVel);
      return;
    }
    const toTarget = point.sub(this.position);
    const dist = toTarget.length();
    if (dist > gr.snapDistance) {
      this.release(false, targetVel);
      return;
    }
    toTarget.multiplyScalar(1 / Math.max(dist, 1e-6));

    const v = this.velocity;
    // Match the target's velocity within velocityMatchTime (≈95% after it).
    const k = 1 - Math.exp((-3 * dt) / gr.velocityMatchTime);
    v.lerp(targetVel, k);

    // The rope reels in to a trailing length and cannot stretch.
    tow.ropeLength = Math.max(gr.trailLength, tow.ropeLength - gr.reelSpeed * dt);
    if (dist > tow.ropeLength) {
      v.addScaledVector(toTarget, (dist - tow.ropeLength) * gr.ropeStiffness * dt);
      const separating = this.tmp.subVectors(v, targetVel).dot(toTarget);
      if (separating < 0) v.addScaledVector(toTarget, -separating);
    }

    // Steering on the rope: A/D swing sideways, W/S drop and rise. The sail carries the weight (D8).
    const side = this.tmp.crossVectors(toTarget, UP);
    if (side.lengthSq() > 1e-6) v.addScaledVector(side.normalize(), input.move.x * gr.towSteerAcceleration * dt);
    v.y += -input.move.y * gr.towSteerAcceleration * dt;

    this.air = this.world.updrafts ? this.world.updrafts.sample(this.position) : 0;
    this.moveAndCollide(this.tmp.copy(v).multiplyScalar(dt), this.contact);
    if (this.contact.grounded && v.y < 0) v.y = 0;
    if (this.contact.wallHit) this.slideAlong(v, this.contact.wallNormal);
    input.consumePressed('jump');
  }

  /** Lets go of the rope. With `bonus`, adds 20% of the target's speed (GDD 4); a snapped rope gives none (D7). */
  private release(bonus: boolean, targetVel: Vector3): void {
    const gr = tuning.grapple;
    const v = this.velocity;
    const speed = v.length();
    if (bonus && speed > 0.1) {
      const boosted = Math.min(gr.releaseSpeedCap, speed + gr.releaseBonusFraction * targetVel.length());
      v.setLength(Math.max(speed, boosted));
    }
    this.tow = null;
    this.grappleCooldown = gr.cooldown;
    this.enterGlide(v, this.heading);
    this.lastReleaseSpeed = this.glideSpeed;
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
const STEP_CONTACT = emptyContact();
const STEP_PROBE = new Vector3();
/** Center plus four points around the foot (x, z pairs, unit radius). */
const SNAP_OFFSETS = [0, 0, 1, 0, -1, 0, 0, 1, 0, -1];

const NO_INPUT: ControlInput = {
  move: new Vector2(),
  isDown: () => false,
  consumePressed: () => false,
};
