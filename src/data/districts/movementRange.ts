import { defineDistrict } from '../../world/district';
import type { SolidDef, Vec3 } from '../../world/district';

/**
 * The movement range (M1.5, D94): the M1 test chamber, kept as the fixture the movement acceptance
 * tests run on (`?world=range`). The game's chamber is now the streamed superstructure.
 *
 * M1 movement toy (GDD 14): one huge, empty test chamber.
 *
 * Layout (absolute meters, -z is "forward" from the spawn):
 * - A 320 m cliff block at the south end, spawn on top, facing north.
 * - A floor slab 3 km wide running 7 km north, cut by a 400 m chasm (the out-of-bounds pit).
 * - Walls 2 km tall on all sides; the ceiling is lost in fog.
 * - Five updraft vents; the first, at the cliff foot, can lift a glider back above the cliff top.
 * - An elevated rail loop at 35 m with one train, crossing the chasm on its beam.
 * - Steps and two ramps on the cliff top to test step-up and the slope limit.
 * - A seeded obstacle field: pillars, fins, weave clusters with beams, hanging cables, and four
 *   flight lines marked by rings (two easy, two tight). See ObstacleFieldDef.
 * - Playtest 2 (D49): a 1500 m spire with a spiral of balconies and its own updraft, two girders
 *   spanning wall to wall, three pendulum weights swinging out of the fog, and barges circling an
 *   updraft and the spire.
 */

const CLIFF_TOP = 320;
const FLOOR_THICKNESS = 200;

/** The spire: a 120 m square tower 1500 m tall, west of the long glide. */
const SPIRE = { x: -330, z: -2300, half: 60, height: 1500 };
/** Balconies every this many meters, stepping round the faces (N, E, S, W) as they rise. */
const BALCONY_STEP = 150;
const BALCONY_DEPTH = 24;

const SPIRE_FACES: Array<[dx: number, dz: number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const balconies: SolidDef[] = [];
const balconyLips: Array<{ center: Vec3; size: Vec3 }> = [];
for (let i = 1; i * BALCONY_STEP < SPIRE.height; i++) {
  const [dx, dz] = SPIRE_FACES[(i - 1) % 4]!;
  const out = SPIRE.half + BALCONY_DEPTH / 2;
  const y = i * BALCONY_STEP;
  const width = SPIRE.half * 2;
  const size: Vec3 = dx !== 0 ? [BALCONY_DEPTH, 4, width] : [width, 4, BALCONY_DEPTH];
  balconies.push({ center: [SPIRE.x + dx * out, y - 2, SPIRE.z + dz * out], size, material: 'dark' });
  const lip = SPIRE.half + BALCONY_DEPTH - 0.4;
  balconyLips.push({ center: [SPIRE.x + dx * lip, y + 0.1, SPIRE.z + dz * lip], size: dx !== 0 ? [0.8, 0.2, width] : [width, 0.2, 0.8] });
}

export const movementRange = defineDistrict({
  id: 'test-chamber',
  name: 'Movement range',
  palette: {
    rock: 0x2a2d3a,
    metal: 0x353a4a,
    dark: 0x1e2130,
    beacon: 0x6fb8d8,
    glow: [0.25, 1.6, 2.0],
    heat: [2.2, 1.2, 0.45],
    // M2: what the wake wave restores (GDD 9: strong color fields). The colors above stay the dormant look.
    awake: {
      rock: 0x9a5236,
      metal: 0x2f8a8e,
      dark: 0x4a2f7a,
      beacon: 0xa8f0ff,
      glow: [2.6, 1.5, 0.45],
      lamp: [3.4, 2.3, 1.1],
      machine: 0xe08a3c,
      landmark: [1.1, 0.6, 0.32],
    },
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

    // The spire and its balconies (D49).
    { center: [SPIRE.x, SPIRE.height / 2 - 10, SPIRE.z], size: [SPIRE.half * 2, SPIRE.height + 20, SPIRE.half * 2], material: 'metal' },
    ...balconies,
    // Two girders spanning the chamber wall to wall, high over the floor.
    { center: [0, 700, -1100], size: [3000, 40, 30], material: 'metal' },
    { center: [0, 850, -4900], size: [3000, 50, 36], material: 'dark' },
  ],

  glowEdges: [
    // The cliff lip, and the two lips of the chasm.
    { center: [0, CLIFF_TOP + 0.1, -99.6], size: [300, 0.2, 0.8] },
    { center: [0, 0.1, -3199.6], size: [3000, 0.2, 0.8] },
    { center: [0, 0.1, -3600.4], size: [3000, 0.2, 0.8] },
    // Balcony lips on the spire, and the top edges of the girders.
    ...balconyLips,
    { center: [0, 720.1, -1114.6], size: [3000, 0.2, 0.8] },
    { center: [0, 720.1, -1085.4], size: [3000, 0.2, 0.8] },
    { center: [0, 875.1, -4917.6], size: [3000, 0.2, 0.8] },
    { center: [0, 875.1, -4882.4], size: [3000, 0.2, 0.8] },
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
    // Playtest 2 (D44): far stronger and taller columns. The cliff-foot one lifts a glider
    // high above the cliff top.
    { base: [0, 0, -260], radius: 80, height: 1100, speed: 24 },
    { base: [-520, 0, -1550], radius: 70, height: 900, speed: 22 },
    { base: [560, 0, -2500], radius: 70, height: 1000, speed: 24 },
    { base: [-380, 0, -4300], radius: 70, height: 950, speed: 22 },
    { base: [-650, 0, -5500], radius: 85, height: 1300, speed: 28 },
    // Beside the spire's northwest corner, all the way up.
    { base: [-470, 0, -2140], radius: 45, height: 1500, speed: 26 },
    // Playtest 3 (D53): many more columns, spread over the whole floor.
    { base: [900, 0, -1250], radius: 70, height: 1100, speed: 24 },
    { base: [-1000, 0, -850], radius: 70, height: 1000, speed: 22 },
    { base: [150, 0, -1950], radius: 55, height: 950, speed: 22 },
    { base: [-1100, 0, -2950], radius: 75, height: 1250, speed: 26 },
    { base: [1000, 0, -3800], radius: 70, height: 1150, speed: 24 },
    { base: [100, 0, -5800], radius: 70, height: 1100, speed: 24 },
    { base: [-1150, 0, -6100], radius: 70, height: 1000, speed: 22 },
    { base: [650, 0, -5000], radius: 60, height: 800, speed: 22 },
  ],

  obstacles: {
    min: [-1420, -400, -6400],
    max: [1420, 1400, -600],
    // Playtest 3 (D53): far less open space, much more height variation.
    mesas: { count: 34, width: [70, 240], height: [60, 650], tiers: [1, 4] },
    islands: { count: 60, width: [30, 130], thickness: [8, 30], altitude: [120, 1000] },
    hanging: { count: 30, width: [40, 150], bottom: [550, 1150] },
    pillars: { count: 120, width: [8, 30], height: [150, 1300] },
    fins: { count: 55, thickness: 6, length: [30, 110], height: [180, 900] },
    clusters: { count: 14, radius: 75, pillars: [6, 10], width: [5, 12], height: [120, 620], minGap: 12, beamChance: 0.6, beamThickness: 3 },
    cables: { count: 180, thickness: 1.4, bottom: [120, 700] },
    railClearance: 40,
    updraftClearance: 35,
    keepClear: [[SPIRE.x, SPIRE.z, SPIRE.half * Math.SQRT2 + BALCONY_DEPTH + 20]],
    lines: [
      {
        // Straight off the cliff on the cruise glide slope (15:1), wide rings, wide corridor.
        label: 'Long glide',
        kind: 'easy',
        path: [[0, 300, -400], [0, 213, -1700], [0, 107, -3300], [0, 33, -4400]],
        clearance: 70,
        ringRadius: 32,
        ringTube: 3,
        ringSpacing: 500,
      },
      {
        // A sweeping left arc past two updrafts and over the chasm.
        label: 'West arc',
        kind: 'easy',
        path: [[-120, 280, -800], [-380, 230, -1250], [-720, 200, -2000], [-760, 170, -2900], [-560, 140, -3900], [-300, 110, -4900]],
        clearance: 55,
        ringRadius: 26,
        ringTube: 2.5,
        ringSpacing: 450,
      },
      {
        // A slalom between flanking pillars inside the rail loop: small rings, 16 m corridor.
        label: 'Pillar slalom',
        kind: 'tight',
        path: [[280, 240, -900], [420, 215, -1150], [300, 190, -1400], [440, 165, -1650], [320, 140, -1900], [430, 115, -2150]],
        clearance: 16,
        ringRadius: 11,
        ringTube: 1.5,
        ringSpacing: 140,
        flank: { kind: 'pillars', spacing: 45, width: [6, 14] },
      },
      {
        // A curtain of hanging cables on the far side of the chasm.
        label: 'Cable curtain',
        kind: 'tight',
        path: [[320, 190, -3400], [220, 160, -3900], [360, 130, -4400], [220, 100, -4900]],
        clearance: 14,
        ringRadius: 10,
        ringTube: 1.5,
        ringSpacing: 160,
        flank: { kind: 'cables', spacing: 22, width: [1.2, 2.5] },
      },
    ],
  },

  rails: [
    {
      // A roller coaster around the chamber: a lift hill on the east side, a 460 m drop, banked
      // sweeps at the far end, a run low over the chasm on the west side, and a dive back home.
      id: 'coaster',
      points: [
        [900, 120, -700],
        [1200, 380, -1500],
        [1150, 520, -2250],
        [980, 50, -2750],
        [1180, 300, -3250],
        [900, 440, -3900],
        [1150, 70, -4500],
        [1000, 160, -5500],
        [300, 150, -6050],
        [-600, 350, -5900],
        [-1200, 80, -5200],
        [-1000, 300, -4300],
        [-1250, 45, -3400],
        [-900, 260, -2500],
        [-1200, 140, -1700],
        [-700, 400, -1000],
        [-200, 90, -600],
        [400, 60, -520],
      ],
      pylonSpacing: 120,
      trains: [{ cars: 5, start: 0 }, { cars: 4, start: 7500 }],
    },
    {
      // D53: a loop climbing round the spire, through its updraft.
      id: 'spire-loop',
      points: [
        [-80, 220, -2300],
        [-150, 450, -2030],
        [-480, 640, -2020],
        [-620, 380, -2380],
        [-450, 110, -2620],
        [-150, 300, -2580],
      ],
      pylonSpacing: 110,
      trains: [{ cars: 4, start: 0 }, { cars: 3, start: 1000 }],
    },
    {
      // D53: a loop over the far floor, beyond the chasm.
      id: 'far-loop',
      points: [
        [600, 90, -4100],
        [350, 380, -4450],
        [-150, 540, -4650],
        [-500, 200, -5200],
        [-200, 60, -5600],
        [400, 260, -5500],
        [750, 430, -4850],
      ],
      pylonSpacing: 120,
      trains: [{ cars: 4, start: 0 }, { cars: 4, start: 1800 }],
    },
  ],

  movers: [
    // Pendulum weights on cables from the lost ceiling: one over the chasm, one far west, one east.
    { kind: 'pendulum', id: 'pendulum-chasm', pivot: [0, 1780, -3400], length: 1150, amplitudeDeg: 24, swingYawDeg: 90, phase: 0, size: [36, 60, 36] },
    { kind: 'pendulum', id: 'pendulum-far', pivot: [-700, 1780, -5900], length: 1000, amplitudeDeg: 28, swingYawDeg: 90, phase: 0.5, size: [30, 50, 30] },
    { kind: 'pendulum', id: 'pendulum-east', pivot: [700, 1780, -1700], length: 1050, amplitudeDeg: 25, swingYawDeg: 0, phase: 0.25, size: [32, 56, 32] },
    // Barges circling the east updraft, and higher up round the spire.
    { kind: 'orbit', id: 'barges-vent', center: [560, 560, -2500], radius: 220, speed: 22, count: 3, bob: 15, bobPeriod: 22, size: [24, 8, 60] },
    { kind: 'orbit', id: 'barges-spire', center: [SPIRE.x, 1150, SPIRE.z], radius: 190, speed: 18, count: 2, bob: 10, bobPeriod: 30, size: [20, 6, 48] },
  ],

  landmarks: [
    // A faint turning ring far beyond the north wall (stand-in for the Prism Rotor).
    { kind: 'ring', center: [0, 2900, -15000], radius: 1600, tube: 60, tiltDeg: 12, spinRate: 0.6, color: [0.32, 0.36, 0.48] },
  ],

  // M2 (GDD 7): three beacon nodes at different distances from the spawn, each with three echoes
  // in distant props. Wall lamps sit between ribs (every 220 m) so they can be seen.
  nodes: [
    {
      // Near: on the cliff top, about 135 m from the spawn.
      id: 'node-cliff',
      kind: 'beacon',
      position: [-70, CLIFF_TOP, 90],
      wakeRadius: 450,
      echoes: [
        { position: [-1498, 900, -810], size: [4, 36, 16], radius: 160 },
        { position: [1498, 650, -1250], size: [4, 36, 16], radius: 160 },
        { position: [-600, 726, -1100], size: [16, 12, 16], radius: 220 },
      ],
    },
    {
      // Middle: on the spire's first balcony, about 2.6 km out and 150 m up.
      id: 'node-spire',
      kind: 'beacon',
      position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - 16],
      wakeRadius: 700,
      echoes: [
        { position: [SPIRE.x, SPIRE.height + 12, SPIRE.z], size: [20, 24, 20], radius: 260 },
        { position: [-1498, 1200, -2570], size: [4, 36, 16], radius: 180 },
        { position: [1498, 1000, -2350], size: [4, 36, 16], radius: 180 },
      ],
    },
    {
      // Far: on the far floor beyond the chasm, about 5.2 km out. One echo reaches the far ring.
      id: 'node-far',
      kind: 'beacon',
      position: [30, 0, -5040],
      wakeRadius: 1000,
      echoes: [
        { position: [30, 1300, -6498], size: [36, 50, 4], radius: 320 },
        { position: [1498, 500, -5670], size: [4, 36, 16], radius: 180 },
        { position: [0, 2900, -15000], size: [80, 80, 80], radius: 1800 },
      ],
    },
  ],

  teleports: [
    { label: 'Cliff top (spawn)', position: [0, CLIFF_TOP, 200], yawDeg: 0 },
    { label: 'Cliff edge', position: [0, CLIFF_TOP, -90], yawDeg: 0 },
    { label: 'Steps and ramps', position: [90, CLIFF_TOP, 175], yawDeg: 0 },
    { label: 'Cliff foot updraft', position: [40, 0, -330], yawDeg: 0 },
    { label: 'Under the big drop', position: [1060, 0, -2900], yawDeg: 0 },
    { label: 'Chasm edge', position: [0, 0, -3170], yawDeg: 0 },
    { label: 'Slalom start', position: [280, 250, -820], yawDeg: 0, glide: true },
    { label: 'Cable curtain start', position: [330, 200, -3330], yawDeg: 0, glide: true },
    { label: 'Far floor', position: [0, 0, -5000], yawDeg: 0 },
    { label: 'Spire foot (climb)', position: [SPIRE.x + SPIRE.half + 2, 0, SPIRE.z], yawDeg: 90 },
    { label: 'Spire, first balcony', position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - BALCONY_DEPTH / 2], yawDeg: 0 },
    { label: 'Beside the chasm pendulum', position: [-300, 750, -3250], yawDeg: -90, glide: true },
    { label: 'Under the barges', position: [560, 400, -2150], yawDeg: 180, glide: true },
    { label: 'Along the girder', position: [-1200, 690, -1084], yawDeg: -90, glide: true },
    // M2 nodes: stand beside each one.
    { label: 'Node: cliff (near)', position: [-70, CLIFF_TOP, 92], yawDeg: 0 },
    { label: 'Node: spire balcony (middle)', position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - 18], yawDeg: 180 },
    { label: 'Node: far floor (far)', position: [30, 0, -5038], yawDeg: 0 },
  ],
});
