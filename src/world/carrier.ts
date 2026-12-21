import type { Vector3 } from 'three';

/**
 * Something a moving ring can ride (T3, trials doc: Moving rings ride a train, elevator or drone):
 * barges and weights (D49), train cars, elevator cabs and drones. Absolute coordinates.
 */
export interface Carrier {
  readonly id: string;
  /** Absolute center now. */
  center(out: Vector3): Vector3;
  /** Unit direction of travel (a ring riding it faces along it unless its data fixes a normal). */
  heading(out: Vector3): Vector3;
}
