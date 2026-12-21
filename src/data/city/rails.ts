/**
 * Lantern City's maglev loops (T3, trials doc, The living city: Trains): six loops, four trains each,
 * on the environment's rail system. Four run through the Skyline (the doc's "maglev rails"); two run
 * through Central Station on its girders at 50 m and 120 m (on top of their neon strips), so trains
 * enter and leave the hub on two levels. Coordinates are where the loop's streets should be (snapped to the plan's nearest
 * streets); `station` loops take the two east-west streets beside Central Station and the
 * north-south streets `reach` m either side of it. `y` is the rail top (m, Boulevard level = 0).
 * `ringTrains`: how many of the loop's trains carry a moving ring above their middle car. The
 * station's streets are narrow (26-34 m), too tight for a 12 m ring: its trains carry none.
 */

export interface RailRouteDef {
  id: string;
  x?: [number, number];
  z?: [number, number];
  station?: { reach: number };
  y: number;
  ringTrains: number;
}

export const RAIL_ROUTES: RailRouteDef[] = [
  { id: 'rail-station-low', station: { reach: 650 }, y: 50.6, ringTrains: 0 },
  { id: 'rail-station-high', station: { reach: 650 }, y: 120.6, ringTrains: 0 },
  { id: 'rail-sky-a', x: [-1500, 1500], z: [-1200, 1200], y: 720, ringTrains: 3 },
  { id: 'rail-sky-b', x: [-2400, 400], z: [-600, 2400], y: 900, ringTrains: 3 },
  { id: 'rail-sky-c', x: [-400, 2600], z: [-2600, 600], y: 1120, ringTrains: 3 },
  { id: 'rail-sky-d', x: [-3000, 3000], z: [-2800, 2800], y: 1380, ringTrains: 3 },
];
