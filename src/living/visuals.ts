import type { Scene, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { LivingCity } from './living';
import { TrafficVisuals } from './trafficVisuals';

/** Draws the living city (T3): each system's own instanced meshes, all with level of detail. */
export class LivingVisuals {
  readonly traffic: TrafficVisuals;

  constructor(
    scene: Scene,
    readonly living: LivingCity,
    origin: FloatingOrigin,
  ) {
    this.traffic = new TrafficVisuals(scene, living.traffic, origin);
  }

  /** Per frame: the camera (local), how far past the last physics step the frame is (s), and wall time (s). */
  update(cameraLocal: Vector3, ahead: number, _time: number): void {
    this.traffic.update(cameraLocal, ahead);
  }

  /** What is drawn now, against the budgets (debug panel, bench). */
  get counts(): { vehicles: number; people: number } {
    return { vehicles: this.traffic.drawn, people: 0 };
  }

  summary(): string {
    return `vehicles ${this.traffic.drawnNear}+${this.traffic.drawnFar}`;
  }
}
