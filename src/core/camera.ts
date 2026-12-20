import { Euler, MathUtils, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { tuning } from '../tuning';

/**
 * Owns the single PerspectiveCamera and its yaw/pitch.
 * Controllers (debug fly cam now, player chase/orbit camera in M1) set position and feed look.
 * The camera is not a scene child, so the floating origin does not move it: controllers do.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  yaw = 0;
  pitch = 0;
  private readonly euler = new Euler(0, 0, 0, 'YXZ');

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(tuning.camera.fov, aspect, tuning.camera.near, tuning.camera.far);
    this.camera.rotation.order = 'YXZ';
  }

  addLook(look: Vector2): void {
    this.yaw -= look.x;
    this.pitch = MathUtils.clamp(this.pitch + look.y, -tuning.camera.pitchLimit, tuning.camera.pitchLimit);
  }

  applyRotation(): void {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  /** Unit view direction (includes pitch). */
  forward(out = new Vector3()): Vector3 {
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    return out.set(0, 0, -1).applyEuler(this.euler);
  }

  /** Unit right vector on the horizontal plane. */
  right(out = new Vector3()): Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
