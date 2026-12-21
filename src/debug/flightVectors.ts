import { ArrowHelper, Vector3 } from 'three';
import type { Scene } from 'three';
import type { Player } from '../player/player';
import { tuning } from '../tuning';

/**
 * D160: debug overlay for the sling release. An amber arrow from the wanderer along the velocity
 * (`velocityScale` m per m/s) and a cyan arrow along the angular velocity of the flight direction
 * (`angularScale` m per rad/s, right-hand rule: pitch, yaw and roll rates together). While a release
 * is still fading into normal control, the cyan arrow is drawn brighter. Toggle: tuning.debug.flightVectors.
 */
export class FlightVectors {
  private readonly velocity = new ArrowHelper(new Vector3(0, 0, -1), new Vector3(), 1, 0xffb02e);
  private readonly angular = new ArrowHelper(new Vector3(0, 1, 0), new Vector3(), 1, 0x2ee6ff);
  private readonly dir = new Vector3();
  private readonly from = new Vector3();

  constructor(scene: Scene) {
    for (const a of [this.velocity, this.angular]) {
      a.userData.noRebase = true;
      a.visible = false;
      a.renderOrder = 20;
      a.traverse((o) => {
        const m = (o as { material?: { depthTest: boolean; transparent: boolean } }).material;
        if (m) {
          m.depthTest = false;
          m.transparent = true;
        }
      });
      scene.add(a);
    }
  }

  /** `interp` is the interpolated feet position (local). */
  update(player: Player, interp: Vector3): void {
    const d = tuning.debug;
    const on = d.flightVectors;
    this.from.copy(interp);
    this.from.y += tuning.grapple.handHeight;
    this.place(this.velocity, on, player.flightVelocity(this.dir), d.velocityScale);
    this.place(this.angular, on, this.dir.copy(player.angularVelocity), d.angularScale);
    (this.angular.line.material as { opacity: number }).opacity = player.releaseFade > 0 ? 1 : 0.55;
  }

  private place(arrow: ArrowHelper, on: boolean, v: Vector3, scale: number): void {
    const len = v.length() * scale;
    arrow.visible = on && len > 0.05;
    if (!arrow.visible) return;
    arrow.position.copy(this.from);
    arrow.setDirection(v.normalize());
    arrow.setLength(len, Math.min(1.2, len * 0.25), Math.min(0.6, len * 0.12));
  }
}
