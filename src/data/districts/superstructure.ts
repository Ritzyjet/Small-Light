import { defineDistrict } from '../../world/district';
import type { SolidDef, Vec3 } from '../../world/district';

/**
 * M1.5 (D94): the chamber reworked as an unknowable superstructure. No floor, no ceiling, no walls:
 * the streamed cells fill everything around these hand-placed things, which they keep clear of.
 *
 * Layout (absolute meters, -z is "forward" from the spawn):
 * - The anchor spar: a 70 m column lost in fog above and below, with the perch the wanderer
 *   starts on jutting from its north face at y 0.
 * - The first node, 650 m out and 60 m down on a hanging platform, in plain sight of the perch.
 * - The spire with its balconies (D49), its node on the first balcony; the far node on an island.
 * - Updraft columns rising out of the depths; three rail loops whose pylons drop into the dark;
 *   pendulums and barges; four flight lines kept clear through the cells.
 * - The deep draft 1200 m below the perch: falling that far, the wind lifts you back (D99).
 */

/** The perch's top (the spawn height) and the anchor spar it juts from. */
const PERCH = { y: 0, z: 248, width: 14, depth: 16 };
/** The perch reaches back 4 m into the spar's north face. */
const ANCHOR = { x: 0, z: PERCH.z + 4 + 35, half: 35, bottom: -3500, top: 3500 };
/** The first node's hanging platform. */
const FIRST = { x: 40, y: -60, z: -420 };
const DEEP_DRAFT = -1200;

/** The spire (D49): a 120 m square tower, now rising out of the depths. */
const SPIRE = { x: -330, z: -2300, half: 60, bottom: -2500, top: 1500 };
const BALCONY_STEP = 150;
const BALCONY_DEPTH = 24;
const FAR = { x: 30, y: -60, z: -5040 };

const SPIRE_FACES: Array<[dx: number, dz: number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const balconies: SolidDef[] = [];
const balconyLips: Array<{ center: Vec3; size: Vec3 }> = [];
for (let i = -5; i * BALCONY_STEP < SPIRE.top; i++) {
  if (i === 0) continue;
  const [dx, dz] = SPIRE_FACES[(((i - 1) % 4) + 4) % 4]!;
  const out = SPIRE.half + BALCONY_DEPTH / 2;
  const y = i * BALCONY_STEP;
  const width = SPIRE.half * 2;
  const size: Vec3 = dx !== 0 ? [BALCONY_DEPTH, 4, width] : [width, 4, BALCONY_DEPTH];
  balconies.push({ center: [SPIRE.x + dx * out, y - 2, SPIRE.z + dz * out], size, material: 'dark' });
  const lip = SPIRE.half + BALCONY_DEPTH - 0.4;
  balconyLips.push({ center: [SPIRE.x + dx * lip, y + 0.1, SPIRE.z + dz * lip], size: dx !== 0 ? [0.8, 0.2, width] : [width, 0.2, 0.8] });
}

/** Updraft columns: rising from just above the deep draft to the old chamber's heights. */
const column = (x: number, z: number, radius: number, top: number, speed: number) => ({
  base: [x, DEEP_DRAFT + 50, z] as Vec3,
  radius,
  height: top - (DEEP_DRAFT + 50),
  speed,
});

export const superstructure = defineDistrict({
  id: 'superstructure',
  name: 'Superstructure',
  palette: {
    rock: 0x2a2d3a,
    metal: 0x353a4a,
    dark: 0x1e2130,
    beacon: 0x6fb8d8,
    glow: [0.25, 1.6, 2.0],
    heat: [2.2, 1.2, 0.45],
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
  spawn: { position: [0, PERCH.y, PERCH.z - 4], yawDeg: 0 },
  // No floor: the deep draft catches instead (D99).
  catchAltitude: -1e9,
  // Everywhere: the superstructure has no edges.
  bounds: { min: [-1e7, -1e7, -1e7], max: [1e7, 1e7, 1e7] },
  superstructure: {
    deepDraft: DEEP_DRAFT,
    clear: [
      // The first node is in plain sight of the perch (D101).
      { from: [0, PERCH.y + 2, PERCH.z - 10], to: [FIRST.x, FIRST.y + 4, FIRST.z], radius: 34 },
      // ...and so is a long stretch of its shaft above it.
      { from: [0, PERCH.y + 2, PERCH.z - 10], to: [FIRST.x, FIRST.y + 700, FIRST.z], radius: 40 },
      { from: [FIRST.x, FIRST.y, FIRST.z], to: [FIRST.x, FIRST.y + 900, FIRST.z], radius: 40 },
      // Room around the perch to step off and unfurl.
      { from: [0, PERCH.y + 2, PERCH.z - 20], to: [0, PERCH.y - 60, PERCH.z - 160], radius: 45 },
    ],
    lines: [
      {
        // Straight off the perch on the cruise glide slope (15:1), past the first node.
        label: 'Long glide',
        kind: 'easy',
        path: [[0, -20, 150], [0, -105, -1150], [0, -210, -2700], [0, -285, -3850]],
        clearance: 60,
        ringRadius: 30,
        ringTube: 3,
        ringSpacing: 500,
      },
      {
        // A sweeping left arc past two updrafts.
        label: 'West arc',
        kind: 'easy',
        path: [[-120, -40, -800], [-380, -90, -1250], [-720, -120, -2000], [-760, -150, -2900], [-560, -180, -3900], [-300, -210, -4900]],
        clearance: 50,
        ringRadius: 26,
        ringTube: 2.5,
        ringSpacing: 450,
      },
      {
        // A slalom through the structure: small rings, a 16 m corridor.
        label: 'Slalom',
        kind: 'tight',
        path: [[280, -80, -900], [420, -105, -1150], [300, -130, -1400], [440, -155, -1650], [320, -180, -1900], [430, -205, -2150]],
        clearance: 16,
        ringRadius: 11,
        ringTube: 1.5,
        ringSpacing: 140,
      },
      {
        // Low and narrow beyond the spire.
        label: 'Narrows',
        kind: 'tight',
        path: [[320, -130, -3400], [220, -160, -3900], [360, -190, -4400], [220, -220, -4900]],
        clearance: 14,
        ringRadius: 10,
        ringTube: 1.5,
        ringSpacing: 160,
      },
    ],
  },

  solids: [
    // The anchor spar and the perch.
    { center: [ANCHOR.x, (ANCHOR.bottom + ANCHOR.top) / 2, ANCHOR.z], size: [ANCHOR.half * 2, ANCHOR.top - ANCHOR.bottom, ANCHOR.half * 2], material: 'metal' },
    { center: [0, PERCH.y - 3, PERCH.z - PERCH.depth / 2 + 2], size: [PERCH.width, 6, PERCH.depth + 4], material: 'metal' },
    // The first node's platform, hanging on a cable out of the fog.
    { center: [FIRST.x, FIRST.y - 4, FIRST.z], size: [30, 8, 30], material: 'dark' },
    { center: [FIRST.x, FIRST.y + 400, FIRST.z], size: [2, 800, 2], material: 'metal' },
    // The spire and its balconies (D49).
    { center: [SPIRE.x, (SPIRE.bottom + SPIRE.top) / 2, SPIRE.z], size: [SPIRE.half * 2, SPIRE.top - SPIRE.bottom, SPIRE.half * 2], material: 'metal' },
    ...balconies,
    // The far node's island, and its stalk down into the dark.
    { center: [FAR.x, FAR.y - 10, FAR.z], size: [80, 20, 80], material: 'rock' },
    { center: [FAR.x, FAR.y - 420, FAR.z], size: [24, 800, 24], material: 'dark' },
  ],

  glowEdges: [
    // The perch's lip, and the first platform's edges.
    { center: [0, PERCH.y + 0.1, PERCH.z - PERCH.depth + 0.4], size: [PERCH.width, 0.2, 0.8] },
    { center: [FIRST.x, FIRST.y + 0.1, FIRST.z - 15], size: [30, 0.2, 0.8] },
    { center: [FIRST.x, FIRST.y + 0.1, FIRST.z + 15], size: [30, 0.2, 0.8] },
    ...balconyLips,
  ],

  ribs: [],
  scatter: [],

  updrafts: [
    column(0, -260 + 40, 70, 500, 24),
    column(-520, -1550, 70, 900, 22),
    column(560, -2500, 70, 1000, 24),
    column(-380, -4300, 70, 950, 22),
    column(-650, -5500, 85, 1300, 28),
    // Beside the spire's northwest corner, all the way up.
    column(-470, -2140, 45, 1500, 26),
    column(900, -1250, 70, 1100, 24),
    column(-1000, -850, 70, 1000, 22),
    column(150, -1950, 55, 950, 22),
    column(-1100, -2950, 75, 1250, 26),
    column(1000, -3800, 70, 1150, 24),
    column(100, -5800, 70, 1100, 24),
    column(-1150, -6100, 70, 1000, 22),
    column(650, -5000, 60, 800, 22),
  ],

  rails: [
    {
      // The roller coaster (D53), its pylons now dropping into the dark.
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
      pylonSpacing: 240,
      trains: [{ cars: 5, start: 0 }, { cars: 4, start: 7500 }],
    },
    {
      id: 'spire-loop',
      points: [
        [-80, 220, -2300],
        [-150, 450, -2030],
        [-480, 640, -2020],
        [-620, 380, -2380],
        [-450, 110, -2620],
        [-150, 300, -2580],
      ],
      pylonSpacing: 220,
      trains: [{ cars: 4, start: 0 }, { cars: 3, start: 1000 }],
    },
    {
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
      pylonSpacing: 240,
      trains: [{ cars: 4, start: 0 }, { cars: 4, start: 1800 }],
    },
  ],

  movers: [
    { kind: 'pendulum', id: 'pendulum-chasm', pivot: [0, 1780, -3400], length: 1450, amplitudeDeg: 24, swingYawDeg: 90, phase: 0, size: [36, 60, 36] },
    { kind: 'pendulum', id: 'pendulum-far', pivot: [-700, 1780, -5900], length: 1300, amplitudeDeg: 28, swingYawDeg: 90, phase: 0.5, size: [30, 50, 30] },
    { kind: 'pendulum', id: 'pendulum-east', pivot: [700, 1780, -1700], length: 1350, amplitudeDeg: 25, swingYawDeg: 0, phase: 0.25, size: [32, 56, 32] },
    { kind: 'orbit', id: 'barges-vent', center: [560, 560, -2500], radius: 220, speed: 22, count: 3, bob: 15, bobPeriod: 22, size: [24, 8, 60] },
    { kind: 'orbit', id: 'barges-spire', center: [SPIRE.x, 1150, SPIRE.z], radius: 190, speed: 18, count: 2, bob: 10, bobPeriod: 30, size: [20, 6, 48] },
  ],

  landmarks: [
    // A faint turning ring far beyond everything (stand-in for the Prism Rotor).
    { kind: 'ring', center: [0, 2900, -15000], radius: 1600, tube: 60, tiltDeg: 12, spinRate: 0.6, color: [0.32, 0.36, 0.48] },
  ],

  // M2 nodes, now beacons (D101): each a warm shaft with strips converging on it.
  nodes: [
    {
      // The first: in plain sight of the perch, 650 m out and 60 m down.
      id: 'node-cliff',
      kind: 'beacon',
      position: [FIRST.x, FIRST.y, FIRST.z],
      wakeRadius: 900,
      guides: { count: 9, length: 700 },
      echoes: [
        { position: [ANCHOR.x - ANCHOR.half - 2, 260, ANCHOR.z], size: [4, 36, 16], radius: 200 },
        { position: [ANCHOR.x + ANCHOR.half + 2, -320, ANCHOR.z], size: [4, 36, 16], radius: 200 },
        { position: [FIRST.x, FIRST.y + 800, FIRST.z], size: [16, 12, 16], radius: 220 },
      ],
    },
    {
      // Middle: on the spire's first balcony, about 2.6 km out and 150 m up.
      id: 'node-spire',
      kind: 'beacon',
      position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - 16],
      wakeRadius: 1100,
      guides: { count: 8, length: 800 },
      echoes: [
        { position: [SPIRE.x, SPIRE.top + 12, SPIRE.z], size: [20, 24, 20], radius: 260 },
        { position: [SPIRE.x, -1200, SPIRE.z - SPIRE.half - 2], size: [16, 36, 4], radius: 220 },
        { position: [ANCHOR.x, 1400, ANCHOR.z - ANCHOR.half - 2], size: [16, 36, 4], radius: 200 },
      ],
    },
    {
      // Far: on an island 5 km out. One echo reaches the far ring.
      id: 'node-far',
      kind: 'beacon',
      position: [FAR.x, FAR.y, FAR.z],
      wakeRadius: 1400,
      guides: { count: 10, length: 900 },
      echoes: [
        { position: [FAR.x, FAR.y - 820, FAR.z], size: [36, 50, 36], radius: 320 },
        { position: [SPIRE.x, 900, SPIRE.z + SPIRE.half + 2], size: [16, 36, 4], radius: 180 },
        { position: [0, 2900, -15000], size: [80, 80, 80], radius: 1800 },
      ],
    },
  ],

  lighting: {
    fogColor: 0x161b28,
    fogDensity: 0.0006,
    fogBelowColor: 0x04060b,
    fogAboveColor: 0x46506a,
    heightFog: 1,
    ambientIntensity: 0.55,
    hemisphereIntensity: 1.0,
    skyColor: 0x6a7490,
    groundColor: 0x0c0e14,
  },
  lightingAwake: {
    fogColor: 0x2a1c2c,
    fogBelowColor: 0x0a0408,
    fogAboveColor: 0x8a6a58,
  },

  teleports: [
    { label: 'Perch (spawn)', position: [0, PERCH.y, PERCH.z - 4], yawDeg: 0 },
    { label: 'Perch edge', position: [0, PERCH.y, PERCH.z - PERCH.depth + 2], yawDeg: 0 },
    { label: 'Node: first (near)', position: [FIRST.x, FIRST.y, FIRST.z + 6], yawDeg: 0 },
    { label: 'Long glide start', position: [0, -20, 140], yawDeg: 0, glide: true },
    { label: 'West arc start', position: [-100, -35, -760], yawDeg: 30, glide: true },
    { label: 'Slalom start', position: [270, -75, -860], yawDeg: -30, glide: true },
    { label: 'Narrows start', position: [330, -125, -3360], yawDeg: 10, glide: true },
    { label: 'Spire, first balcony', position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - BALCONY_DEPTH / 2], yawDeg: 0 },
    { label: 'Node: spire balcony (middle)', position: [SPIRE.x, BALCONY_STEP, SPIRE.z - SPIRE.half - 18], yawDeg: 180 },
    { label: 'Node: far island (far)', position: [FAR.x, FAR.y, FAR.z + 6], yawDeg: 0 },
    { label: 'Beside the chasm pendulum', position: [-300, 300, -3250], yawDeg: -90, glide: true },
    { label: 'Under the barges', position: [560, 400, -2150], yawDeg: 180, glide: true },
    { label: 'Deep: just above the draft', position: [0, DEEP_DRAFT + 150, -400], yawDeg: 0, glide: true },
    { label: 'Far out (20 km)', position: [20000, 0, -20000], yawDeg: 0, glide: true },
  ],
});
