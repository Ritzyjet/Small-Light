/**
 * Lantern City's air traffic (T3, trials doc, The living city: Traffic): six routes in the Boulevards,
 * each a loop along four streets, flown both ways, so 12 lanes. Coordinates are where the route's
 * streets should be (snapped to the plan's nearest streets: avenues only where `avenues` is set),
 * and its height (m, Boulevard level = 0). Speeds are within the doc's 15-40 m/s. `mix` weighs the
 * vehicle types (pods, buses, cargo haulers, drones). `ringDrones`: how many drones on each of the
 * route's two lanes carry a moving ring (they fly avenues, wide enough for a ring above them).
 */

export interface TrafficRouteDef {
  id: string;
  x: [number, number];
  z: [number, number];
  y: number;
  speed: number;
  mix: [pod: number, bus: number, cargo: number, drone: number];
  avenues?: boolean;
  ringDrones?: number;
}

export const TRAFFIC_ROUTES: TrafficRouteDef[] = [
  { id: 'lane-core', x: [-1300, 1300], z: [-1000, 1000], y: 40, speed: 22, mix: [0.5, 0.25, 0.05, 0.2] },
  { id: 'lane-west', x: [-2600, 600], z: [-2200, 400], y: 140, speed: 34, mix: [0.45, 0.2, 0.15, 0.2] },
  { id: 'lane-east', x: [-600, 2800], z: [-600, 2600], y: 235, speed: 28, mix: [0.45, 0.25, 0.1, 0.2] },
  { id: 'lane-outer', x: [-3400, 3400], z: [-3000, 3000], y: 330, speed: 40, mix: [0.35, 0.15, 0.35, 0.15] },
  { id: 'lane-low', x: [-1800, 1800], z: [-2600, 2600], y: -120, speed: 18, mix: [0.4, 0.3, 0.1, 0.2] },
  { id: 'lane-drones', x: [-2000, 2000], z: [-1800, 1800], y: 470, speed: 16, mix: [0.3, 0.1, 0.05, 0.55], avenues: true, ringDrones: 6 },
];
