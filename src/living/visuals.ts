import type { Scene, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { LivingCity } from './living';
import type { Train } from '../world/train';
import { BlimpVisuals } from './blimps';
import { CrowdVisuals } from './crowdVisuals';
import { TrafficVisuals } from './trafficVisuals';
import { TrainVisuals } from './trainVisuals';

/** Draws the living city (T3): each system's own instanced meshes, all with level of detail. */
export class LivingVisuals {
  readonly traffic: TrafficVisuals;
  readonly trains: TrainVisuals;
  readonly blimps: BlimpVisuals;
  readonly crowds: CrowdVisuals;

  constructor(
    scene: Scene,
    readonly living: LivingCity,
    origin: FloatingOrigin,
    trains: readonly Train[],
  ) {
    this.traffic = new TrafficVisuals(scene, living.traffic, origin);
    this.trains = new TrainVisuals(scene, trains, origin);
    this.blimps = new BlimpVisuals(scene, living.blimps, origin);
    this.crowds = new CrowdVisuals(scene, origin);
  }

  /**
   * Per frame: the camera (local), how far past the last physics step the frame is (s), and the
   * glider (local, or null with the free camera) that nearby people turn toward. Train riders take
   * their share of the people budget first; crowds get the rest (D162).
   */
  update(cameraLocal: Vector3, ahead: number, focusLocal: Vector3 | null = null): void {
    const time = this.living.time + ahead;
    this.traffic.update(cameraLocal, ahead);
    this.trains.update(cameraLocal);
    this.blimps.update(time);
    this.crowds.update(cameraLocal, focusLocal, time, tuning.trials.living.crowds.maxPeople - this.trains.drawnFigures);
  }

  /** What is drawn now, against the budgets (debug panel, bench). */
  get counts(): { vehicles: number; people: number } {
    return { vehicles: this.traffic.drawn, people: this.trains.drawnFigures + this.crowds.drawn };
  }

  summary(): string {
    return `vehicles ${this.traffic.drawnNear}+${this.traffic.drawnFar}  riders ${this.trains.drawnFigures}  crowds ${this.crowds.drawn}/${this.crowds.total}`;
  }
}
