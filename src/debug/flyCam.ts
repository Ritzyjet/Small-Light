import { Vector3 } from 'three';
import type { CameraRig } from '../core/camera';
import type { Input } from '../core/input';
import { tuning } from '../tuning';

/**
 * Free-flying debug camera. In M0 it is the only controller; from M1 it is a debug toggle.
 * WASD move along the view, Space up, C down, Shift fast. Positions are local (floating origin).
 */
export class FlyCam {
  /** Current fixed-step position (local). */
  readonly position = new Vector3();
  private readonly previous = new Vector3();
  private readonly velocity = new Vector3();
  private readonly wish = new Vector3();
  private readonly fwd = new Vector3();
  private readonly rgt = new Vector3();

  constructor(
    private readonly rig: CameraRig,
    private readonly input: Input,
    start: Vector3,
  ) {
    this.teleport(start);
  }

  fixedUpdate(dt: number): void {
    const { move } = this.input;
    this.rig.forward(this.fwd);
    this.rig.right(this.rgt);
    const vertical = (this.input.isDown('jump') ? 1 : 0) - (this.input.isKeyDown('KeyC') ? 1 : 0);
    this.wish.set(0, 0, 0).addScaledVector(this.fwd, move.y).addScaledVector(this.rgt, move.x);
    this.wish.y += vertical;
    if (this.wish.lengthSq() > 1) this.wish.normalize();

    const speed = tuning.debugFly.speed * (this.input.isDown('stride') ? tuning.debugFly.fastMultiplier : 1);
    const k = 1 - Math.exp(-tuning.debugFly.response * dt);
    this.velocity.lerp(this.wish.multiplyScalar(speed), k);

    this.previous.copy(this.position);
    this.position.addScaledVector(this.velocity, dt);
  }

  /** Per rendered frame: apply look and place the camera between the last two fixed states. */
  render(alpha: number): void {
    this.rig.addLook(this.input.look);
    this.rig.applyRotation();
    this.rig.camera.position.lerpVectors(this.previous, this.position, alpha);
  }

  /** Floating-origin listener: shift both interpolation endpoints so nothing visibly moves. */
  onRebase(shift: Readonly<Vector3>): void {
    this.position.sub(shift);
    this.previous.sub(shift);
  }

  teleport(local: Vector3): void {
    this.position.copy(local);
    this.previous.copy(local);
    this.velocity.set(0, 0, 0);
  }

  get speed(): number {
    return this.velocity.length();
  }
}
