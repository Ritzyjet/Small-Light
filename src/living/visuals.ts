import type { Scene, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { LivingCity } from './living';
import type { Train } from '../world/train';
import { BlimpVisuals } from './blimps';
import { TrafficVisuals } from './trafficVisuals';
import { TrainVisuals } from './trainVisuals';

/** Draws the living city (T3): each system's own instanced meshes, all with level of detail. */
export class LivingVisuals {
  readonly traffic: TrafficVisuals;
  readonly trains: TrainVisuals;
  readonly blimps: BlimpVisuals;

  constructor(
    scene: Scene,
    readonly living: LivingCity,
    origin: FloatingOrigin,
    trains: readonly Train[],
  ) {
    this.traffic = new TrafficVisuals(scene, living.traffic, origin);
    this.trains = new TrainVisuals(scene, trains, origin);
    this.blimps = new BlimpVisuals(scene, living.blimps, origin);
  }

  /** Per frame: the camera (local), and how far past the last physics step the frame is (s). */
  update(cameraLocal: Vector3, ahead: number): void {
    this.traffic.update(cameraLocal, ahead);
    this.trains.update(cameraLocal);
    this.blimps.update(this.living.time + ahead);
  }

  /** What is drawn now, against the budgets (debug panel, bench). */
  get counts(): { vehicles: number; people: number } {
    return { vehicles: this.traffic.drawn, people: this.trains.drawnFigures };
  }

  summary(): string {
    return `vehicles ${this.traffic.drawnNear}+${this.traffic.drawnFar}  riders ${this.trains.drawnFigures}`;
  }
}
