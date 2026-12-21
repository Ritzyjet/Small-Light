import { MathUtils, Vector3 } from 'three';
import type { CameraRig } from '../core/camera';
import { tuning } from '../tuning';
import type { Collider } from '../world/platforms';
import { emptyRayHit } from '../world/collision';
import type { Player } from './player';

/**
 * Third-person camera (GDD 4, Camera).
 * - On foot and falling: orbit at 4.5 m, mouse controls it. Pulls back a little at fall speed.
 * - Gliding and towed: chase 9 m behind the velocity with smooth lag; mouse steers the glider.
 * - Never clips through scenery (raycast pull-in).
 * - FOV rises 70° → 85° with speed; vista drift pulls back to 25 m after 4 s still near an edge.
 * - Reduce motion disables FOV change and vista drift.
 */
export class PlayerCamera {
  reduceMotion = false;
  /** Seconds of no input while grounded. */
  stillTime = 0;
  drift = 0;
  nearEdge = false;

  private readonly pos = new Vector3();
  private initialized = false;
  private distance: number = tuning.camera.orbitDistance;
  private edgeTimer = 0;
  private fov: number = tuning.camera.fov;
  private readonly pivot = new Vector3();
  private readonly dir = new Vector3();
  private readonly target = new Vector3();
  private readonly look = new Vector3();
  private readonly tmp = new Vector3();
  private readonly side = new Vector3();
  /** 0..1: how far the camera has eased into its low-ceiling (corridor) placement (D71). */
  private lowCeiling = 0;
  private readonly hit = emptyRayHit();
  /** D159: a brief tug toward the anchor when the rope goes taut (unit direction, seconds left). */
  private readonly tugDir = new Vector3();
  private tugLeft = 0;

  constructor(
    private readonly rig: CameraRig,
    private readonly collision: Collider,
  ) {}

  /** D159: the rope went taut: tug the view toward the anchor (`dir`, any length). Off with Reduce motion. */
  tug(dir: Vector3): void {
    if (this.reduceMotion || dir.lengthSq() < 1e-8) return;
    this.tugDir.copy(dir).normalize();
    this.tugLeft = tuning.grapple.tugTime;
  }

  get chasing(): boolean {
    return this.player.state === 'gliding' || this.player.state === 'towed' || this.player.state === 'wallrunning';
  }

  private player!: Player;

  onRebase(shift: Readonly<Vector3>): void {
    this.pos.sub(shift);
  }

  /** `interp` is the interpolated feet position; `idle` = no input at all this frame. */
  update(dt: number, player: Player, interp: Vector3, idle: boolean): void {
    this.player = player;
    const c = tuning.camera;
    this.pivot.copy(interp);
    this.pivot.y += c.pivotHeight;

    if (!this.initialized) {
      this.rig.forward(this.dir);
      this.pos.copy(this.pivot).addScaledVector(this.dir, -c.orbitDistance);
      this.initialized = true;
    }

    this.updateVistaDrift(dt, player, idle);

    if (this.chasing) {
      // Chase: behind the flight direction, lagging smoothly.
      player.state === 'gliding' ? player.glideVelocity(this.dir) : this.dir.copy(player.velocity);
      if (this.dir.lengthSq() < 1) this.rig.forward(this.dir);
      this.dir.normalize();
      this.target.copy(this.pivot).addScaledVector(this.dir, -c.flightChaseDistance);
      this.target.y += c.chaseHeight;
      this.pos.lerp(this.target, 1 - Math.exp(-c.chaseResponse * dt));
      // Keep the lagged camera within a sensible distance band.
      this.tmp.subVectors(this.pos, this.pivot);
      const d = this.tmp.length();
      const maxD = c.flightChaseDistance * 1.8;
      if (d > maxD) this.pos.copy(this.pivot).addScaledVector(this.tmp, maxD / d);
      this.look.copy(this.pivot).addScaledVector(this.dir, c.lookAhead).sub(this.pos).normalize();
      this.rig.yaw = Math.atan2(-this.look.x, -this.look.z);
      this.rig.pitch = MathUtils.clamp(Math.asin(MathUtils.clamp(this.look.y, -1, 1)), -c.pitchLimit, c.pitchLimit);
    } else {
      // Orbit around the pivot; distance grows a little with fall speed.
      const fall = player.state === 'falling' ? MathUtils.clamp(player.speed / tuning.falling.terminalSpeed, 0, 1) : 0;
      const want = c.orbitDistance + this.drift + fall * c.fallExtraDistance;
      this.distance = MathUtils.lerp(this.distance, want, 1 - Math.exp(-4 * dt));
      this.rig.forward(this.dir);
      this.target.copy(this.pivot).addScaledVector(this.dir, -this.distance);
      // D71, low ceilings (the Dark Hull): rather than rise into the ceiling and be pulled in tight
      // behind the wanderer, the camera stays under it at full distance, looking along the corridor.
      // In a corridor the wanderer would hide everything ahead, so the camera also eases out over
      // the right shoulder (as far as the wall allows).
      this.tmp.set(0, 1, 0);
      const ceiling = this.collision.raycast(this.pivot, this.tmp, c.lowCeilingProbe, this.hit);
      this.lowCeiling = MathUtils.lerp(this.lowCeiling, ceiling ? 1 : 0, 1 - Math.exp(-c.lowCeilingResponse * dt));
      if (ceiling) {
        const maxY = this.pivot.y + ceiling.distance - c.collisionMargin;
        if (this.target.y > maxY) {
          const flat = Math.hypot(this.dir.x, this.dir.z);
          if (flat > 1e-3) {
            this.target.x = this.pivot.x - (this.dir.x / flat) * this.distance;
            this.target.z = this.pivot.z - (this.dir.z / flat) * this.distance;
          }
          this.target.y = maxY;
        }
      }
      if (this.lowCeiling > 0.01) {
        const flat = Math.hypot(this.dir.x, this.dir.z);
        if (flat > 1e-3) {
          this.side.set(-this.dir.z / flat, 0, this.dir.x / flat);
          const wall = this.collision.raycast(this.pivot, this.side, c.lowCeilingShoulder + c.collisionMargin, this.hit);
          const room = wall ? Math.max(0, wall.distance - c.collisionMargin) : c.lowCeilingShoulder;
          this.target.addScaledVector(this.side, Math.min(room, c.lowCeilingShoulder) * this.lowCeiling);
        }
      }
      this.pos.lerp(this.target, 1 - Math.exp(-c.orbitResponse * dt));
    }

    // Never clip through scenery: pull in along the pivot → camera ray.
    this.tmp.subVectors(this.pos, this.pivot);
    const dist = this.tmp.length();
    if (dist > 1e-3) {
      this.tmp.multiplyScalar(1 / dist);
      const hit = this.collision.raycast(this.pivot, this.tmp, dist + c.collisionMargin, this.hit);
      const safe = hit ? Math.max(c.minDistance, hit.distance - c.collisionMargin) : dist;
      this.rig.camera.position.copy(this.pivot).addScaledVector(this.tmp, Math.min(dist, safe));
    } else {
      this.rig.camera.position.copy(this.pos);
    }
    if (this.tugLeft > 0) {
      // Out and back: a quick sine pulse over the tug's time.
      const gr = tuning.grapple;
      this.tugLeft = Math.max(0, this.tugLeft - dt);
      const k = Math.sin(Math.PI * (1 - this.tugLeft / Math.max(gr.tugTime, 1e-3)));
      this.rig.camera.position.addScaledVector(this.tugDir, gr.tugDistance * k);
    }
    this.rig.applyRotation();

    // FOV with speed (airborne only).
    const speedT = player.airborne ? MathUtils.clamp((player.rushSpeed - tuning.glide.cruiseSpeed) / (c.fovFullSpeed - tuning.glide.cruiseSpeed), 0, 1) : 0;
    // The slingshot: a hard climb out of a dive widens the view a little more.
    const climb = player.state === 'gliding' ? Math.max(0, player.verticalSpeed) : 0;
    const climbKick = Math.min(c.climbFovMax, climb * c.climbFovPerMs);
    const fovTarget = this.reduceMotion ? c.fov : MathUtils.lerp(c.fov, c.fovMaxAtSpeed, speedT) + climbKick;
    this.fov = MathUtils.lerp(this.fov, fovTarget, 1 - Math.exp(-c.fovResponse * dt));
    if (Math.abs(this.rig.camera.fov - this.fov) > 0.01) {
      this.rig.camera.fov = this.fov;
      this.rig.camera.updateProjectionMatrix();
    }
  }

  /** After 4 s still near an edge, pull slowly back so the wanderer becomes tiny. Any input cancels. */
  private updateVistaDrift(dt: number, player: Player, idle: boolean): void {
    const c = tuning.camera;
    const still = idle && player.state === 'grounded' && !this.reduceMotion;
    this.stillTime = still ? this.stillTime + dt : 0;
    if (still) {
      this.edgeTimer -= dt;
      if (this.edgeTimer <= 0) {
        this.edgeTimer = c.edgeCheckInterval;
        this.nearEdge = this.checkNearEdge(player);
      }
    } else {
      this.edgeTimer = 0;
    }
    if (this.stillTime >= c.vistaDriftDelay && this.nearEdge) {
      this.drift = Math.min(c.vistaDriftMaxDistance - c.orbitDistance, this.drift + c.vistaDriftSpeed * dt);
    } else {
      this.drift = Math.max(0, this.drift - c.vistaReturnSpeed * dt);
    }
  }

  /**
   * D20: an edge is a drop of at least vistaEdgeDrop within vistaEdgeRadius. D71: only where the
   * wanderer could see it: a probe behind a wall (the void outside a corridor) is not an edge.
   */
  private checkNearEdge(player: Player): boolean {
    const c = tuning.camera;
    const down = new Vector3(0, -1, 0);
    const out = new Vector3();
    const eye = new Vector3(player.position.x, player.position.y + 1, player.position.z);
    const probe = new Vector3();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      out.set(Math.cos(a), 0, Math.sin(a));
      if (this.collision.raycast(eye, out, c.vistaEdgeRadius, this.hit)) continue;
      probe.copy(eye).addScaledVector(out, c.vistaEdgeRadius);
      const hit = this.collision.raycast(probe, down, c.vistaEdgeDrop + 1, this.hit);
      if (!hit) return true;
    }
    return false;
  }
}
