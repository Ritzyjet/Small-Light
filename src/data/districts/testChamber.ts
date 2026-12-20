import { defineDistrict } from '../../world/district';

/**
 * M1 movement toy (GDD 14): one huge, empty test chamber.
 *
 * Layout (absolute meters, -z is "forward" from the spawn):
 * - A 320 m cliff block at the south end, spawn on top, facing north.
 * - A floor slab 3 km wide running 7 km north, cut by a 400 m chasm (the out-of-bounds pit).
 * - Walls 2 km tall on all sides; the ceiling is lost in fog.
 * - Five updraft vents; the first, at the cliff foot, can lift a glider back above the cliff top.
 * - An elevated rail loop at 35 m with one train, crossing the chasm on its beam.
 * - Steps and two ramps on the cliff top to test step-up and the slope limit.
 */

const CLIFF_TOP = 320;
const FLOOR_THICKNESS = 200;

export const testChamber = defineDistrict({
  id: 'test-chamber',
  name: 'Test chamber',
  palette: {
    fog: 0x0d0f18,
    sky: 0x4a5888,
    ground: 0x0c0d14,
    rim: 0x5fe3ff,
    rock: 0x1b1c24,
    metal: 0x262a36,
    dark: 0x121319,
    glow: [0.25, 1.6, 2.0],
    heat: [2.2, 1.2, 0.45],
  },
  spawn: { position: [0, CLIFF_TOP, 200], yawDeg: 0 },
  catchAltitude: -150,
  bounds: { min: [-1500, -150, -6500], max: [1500, 1800, 500] },

  solids: [
    // Floor, south part (cliff side) and north part, with the chasm between z = -3200 and -3600.
    { center: [0, -FLOOR_THICKNESS / 2, -1350], size: [3000, FLOOR_THICKNESS, 3700], material: 'rock' },
    { center: [0, -FLOOR_THICKNESS / 2, -5050], size: [3000, FLOOR_THICKNESS, 2900], material: 'rock' },
    // The cliff block. North face at z = -100.
    { center: [0, CLIFF_TOP / 2, 100], size: [300, CLIFF_TOP, 400], material: 'metal' },
    // Walls, reaching below the floor so the chasm has sides.
    { center: [-1510, 600, -3000], size: [20, 2400, 7040], material: 'dark' },
    { center: [1510, 600, -3000], size: [20, 2400, 7040], material: 'dark' },
    { center: [0, 600, -6510], size: [3040, 2400, 20], material: 'dark' },
    { center: [0, 600, 510], size: [3040, 2400, 20], material: 'dark' },

    // Steps on the cliff top: 0.35 m rises (under the 0.4 m step-up), 1.2 m treads.
    { center: [60, CLIFF_TOP + 0.175, 150], size: [6, 0.35, 1.2], material: 'metal' },
    { center: [60, CLIFF_TOP + 0.35, 148.8], size: [6, 0.7, 1.2], material: 'metal' },
    { center: [60, CLIFF_TOP + 0.525, 147.6], size: [6, 1.05, 1.2], material: 'metal' },
    { center: [60, CLIFF_TOP + 0.7, 146.4], size: [6, 1.4, 1.2], material: 'metal' },
    { center: [60, CLIFF_TOP + 0.875, 145.2], size: [6, 1.75, 1.2], material: 'metal' },
    { center: [60, CLIFF_TOP + 1.05, 141], size: [6, 2.1, 7.2], material: 'metal' },
    // A 0.6 m ledge: too tall to step up, must be jumped.
    { center: [75, CLIFF_TOP + 0.3, 145], size: [6, 0.6, 6], material: 'metal' },
    // Ramps: 30° (walkable) and 55° (too steep), rising toward -z.
    { center: [100, CLIFF_TOP + 4.9, 150], size: [8, 1, 20], rotationDeg: [30, 0, 0], material: 'rock' },
    { center: [120, CLIFF_TOP + 7.7, 150], size: [8, 1, 20], rotationDeg: [55, 0, 0], material: 'rock' },
  ],

  ribs: [
    { from: [-1500, 0, 400], to: [-1500, 0, -6400], spacing: 220, width: 24, depth: 40, height: 2000, inward: [1, 0, 0], bandChance: 0.35 },
    { from: [1500, 0, 400], to: [1500, 0, -6400], spacing: 220, width: 24, depth: 40, height: 2000, inward: [-1, 0, 0], bandChance: 0.35 },
    { from: [-1400, 0, -6500], to: [1400, 0, -6500], spacing: 220, width: 24, depth: 40, height: 2000, inward: [0, 0, 1], bandChance: 0.35 },
  ],

  scatter: [
    { min: [-1400, 0, -3150], max: [1400, 0, -250], count: 160, size: [6, 40], height: [2, 26], clearLaneX: 0, clearLaneHalfWidth: 120 },
    { min: [-1400, 0, -6400], max: [1400, 0, -3650], count: 140, size: [6, 40], height: [2, 26], clearLaneX: 0, clearLaneHalfWidth: 120 },
  ],

  updrafts: [
    // At the cliff foot: tall enough to climb back above the cliff top.
    { base: [0, 0, -260], radius: 55, height: 480, speed: 12 },
    { base: [-520, 0, -1550], radius: 50, height: 320, speed: 10 },
    { base: [560, 0, -2500], radius: 50, height: 360, speed: 12 },
    { base: [-380, 0, -4300], radius: 50, height: 300, speed: 9 },
    { base: [-650, 0, -5500], radius: 60, height: 420, speed: 14 },
  ],

  rails: [
    {
      id: 'loop',
      center: [0, 35, -2900],
      halfLength: 1700,
      radius: 800,
      pylonSpacing: 120,
      trains: [{ speed: 35, cars: 5, start: 0 }],
    },
  ],

  landmarks: [
    // A faint turning ring far beyond the north wall (stand-in for the Prism Rotor).
    { kind: 'ring', center: [0, 2900, -15000], radius: 1600, tube: 60, tiltDeg: 12, spinRate: 0.6, color: [0.32, 0.36, 0.48] },
  ],

  teleports: [
    { label: 'Cliff top (spawn)', position: [0, CLIFF_TOP, 200], yawDeg: 0 },
    { label: 'Cliff edge', position: [0, CLIFF_TOP, -90], yawDeg: 0 },
    { label: 'Steps and ramps', position: [90, CLIFF_TOP, 175], yawDeg: 0 },
    { label: 'Cliff foot updraft', position: [40, 0, -330], yawDeg: 0 },
    { label: 'Under the rail', position: [760, 0, -2000], yawDeg: 90 },
    { label: 'Chasm edge', position: [0, 0, -3170], yawDeg: 0 },
    { label: 'Far floor', position: [0, 0, -5000], yawDeg: 0 },
  ],
});
