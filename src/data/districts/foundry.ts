import { defineDistrict } from '../../world/district';
import type { AirBoxDef, PlatformDef, RibRowDef, SolidDef, UpdraftDef, Vec3 } from '../../world/district';
import { FOUNDRY, HALL, HEART, VAST_LAMP } from '../layout';

/**
 * D2, the Foundry (GDD 6, M4): factories still making bombers for no one. A sunken hall 2 km long,
 * 400 m wide, 520 m deep, roofless under the Well's dark. Dormant charcoal; awake ember orange,
 * sodium yellow, rust red and white-hot accents.
 *
 * Down the middle runs the bomber line: identical hulls hang from a rail, come out of the assembly
 * housing at the east end, ride west through the bulkheads, climb, part the vast doors in the west
 * wall and fall away into the void. Forever.
 *
 * The way through, east to west (absolute meters):
 *   the Hall's north archway → a small door → a low corridor → a balcony on the south wall, 380 m
 *   above the floor (the reveal) → gantry, a shuttle platform across a gap, gantry → a tunnel
 *   through bulkhead 1's pier → bay 2's platform and the valve → wake it: the furnaces below start,
 *   and their heat lifts the glider → a ledge on bulkhead 2's pier → a tunnel → the perch in bay 3
 *   → tow on a passing hull as the line climbs toward the doors → the exit ledge in the west wall,
 *   40 m up (its lift waits for M6). Bays 1–3 have lifts up from the floor (falling costs time).
 * The bulkheads are open portal frames, so the whole 2 km reads from the balcony (D83); heights do
 * the gating instead: furnace columns top out near y 32, the perch is at 10, the exit at 40.
 * About 3.5 minutes at the intended pace (D84).
 */

const F = FOUNDRY.floor;
const TOP = FOUNDRY.top;
const T = FOUNDRY.wall;
const E = FOUNDRY.east;
const W = FOUNDRY.west;
const S = FOUNDRY.south;
const N = FOUNDRY.north;
/** The bomber line runs down the middle. */
const LINE_Z = (S + N) / 2;
/** Where the void starts: bay 3's floor ends at a lip, and the line runs on over the dark drop. */
const LIP = -1450;
/** Bulkheads (x ranges): portal frames, a pier against each side wall and a lintel high up. */
const B1: [number, number] = [-530, -500];
const B2: [number, number] = [-1180, -1150];
/** The bottom of the side walls, out of sight in the drop. */
const DEEP = -800;
/** Bulkhead 2's ledge and the perch beyond it. */
const PERCH_Y = 10;
/** The exit ledge. */
const EXIT_Y = 40;
/** The valve: wakes the Foundry and starts the furnaces. */
const VALVE = 'foundry-valve';

/** The rail: flat through bays 1 and 2, then climbing in bay 3 to the vast doors. */
const RAIL: Vec3[] = [
  [80, -120, LINE_Z],
  [B2[0], -120, LINE_Z],
  [W + 20, 110, LINE_Z],
  [W - 90, 110, LINE_Z],
];

function railY(x: number): number {
  for (let i = 1; i < RAIL.length; i++) {
    const a = RAIL[i - 1]!;
    const b = RAIL[i]!;
    if (x <= a[0] && x >= b[0]) return a[1] + ((b[1] - a[1]) * (a[0] - x)) / (a[0] - b[0]);
  }
  return RAIL[RAIL.length - 1]![1];
}

function box(min: Vec3, max: Vec3, material: SolidDef['material']): SolidDef {
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    material,
  };
}

/** A portal frame carrying the rail: legs either side of the hulls' wings, a beam over the rail. */
function railFrame(x: number, bottom: number): SolidDef[] {
  const y = railY(x);
  return [
    box([x - 2, bottom, LINE_Z - 34], [x + 2, y + 5.5, LINE_Z - 30], 'dark'),
    box([x - 2, bottom, LINE_Z + 30], [x + 2, y + 5.5, LINE_Z + 34], 'dark'),
    box([x - 2, y + 2.6, LINE_Z - 34], [x + 2, y + 5.5, LINE_Z + 34], 'dark'),
  ];
}

/** A stamping press on bay 1's floor: two columns, a head beam and an anvil. Its hammer is a platform. */
function pressFrame(x: number, z: number): SolidDef[] {
  return [
    box([x - 16, F, z - 3], [x - 12, F + 104, z + 3], 'dark'),
    box([x + 12, F, z - 3], [x + 16, F + 104, z + 3], 'dark'),
    box([x - 16, F + 98, z - 4], [x + 16, F + 104, z + 4], 'metal'),
    box([x - 12, F, z - 12], [x + 12, F + 10, z + 12], 'metal'),
  ];
}
const PRESSES: Array<[number, number]> = [
  [-110, LINE_Z + 110],
  [-230, LINE_Z - 110],
  [-350, LINE_Z + 110],
  [-440, LINE_Z - 110],
];

/** Furnaces on bay 2's floor: cold until the valve wakes; then their heat rises 400 m (GDD 6 D2). */
const FURNACES: Array<[number, number]> = [
  [-720, -760],
  [-880, -880],
  [-1060, -700],
];
const FURNACE_HEIGHT = 30;

/** Rib rows on the side walls: huge repeated forms that make the length readable (GDD 5). */
function ribs(fromX: number, toX: number, z: number, inward: Vec3, height: number): RibRowDef {
  return { from: [fromX, F, z], to: [toX, F, z], spacing: 40, width: 10, depth: 8, height, inward, bandChance: 0.3 };
}

// The hangar (GDD 6 D2): behind bay 1 and 2's north wall, 500 m tall, racks of identical bombers.
const HANGAR = { west: -1100, east: -140, south: N - T, north: -1460, top: 120 };
const RACKS = 6;
const RACK_STEP = 70;
const TIERS = 18;
const TIER = 26;
const rackZ = (k: number) => HANGAR.south - 40 - k * RACK_STEP;
const racks: SolidDef[] = [];
for (let k = 0; k < RACKS; k++) {
  const z = rackZ(k);
  for (let t = 1; t <= TIERS; t++) racks.push(box([-1090, F + t * TIER - 1.2, z - 20], [-150, F + t * TIER, z + 20], 'metal'));
  for (const x of [-1090, -902, -714, -526, -338, -150]) {
    for (const side of [-1, 1]) racks.push(box([x - 1, F, z + side * 20 - 1], [x + 1, F + TIERS * TIER, z + side * 20 + 1], 'dark'));
  }
}

const air: AirBoxDef[] = [
  // The small door at the end of the Hall's north archway, and the low corridor beyond it.
  { min: [-0.5, 0, -HALL.half - HALL.wall - 81.2], max: [0.5, 1.8, -HALL.half - HALL.wall - 79.6] },
  { min: [-1.1, 0, S], max: [1.1, 2.2, -HALL.half - HALL.wall - 81], open: ['z-'] },
  // Walkway tunnels through the bulkheads.
  { min: [B1[0] - 1, 0, S - 7], max: [B1[1] + 1, 3, S - 1], open: ['x-', 'x+'] },
  { min: [B2[0] - 1, PERCH_Y, S - 12], max: [B2[1] + 1, PERCH_Y + 3, S - 4], open: ['x-', 'x+'] },
  // The hangar's opening in the north wall.
  { min: [-1060, F, N - T - 1], max: [-620, -60, N + 1], open: ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'] },
  // The vast doors' opening in the west wall: out over the dark drop.
  { min: [W - T - 1, 60, LINE_Z - 80], max: [W + 1, 150, LINE_Z + 80], open: ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'] },
  // The assembly housing's dark mouth, where new hulls come from.
  { min: [19, -150, LINE_Z - 30], max: [99, -108, LINE_Z + 30], open: ['x-'] },
  // The way on: a passage into the west wall from the exit ledge (its lift is M6).
  { min: [W - 31, EXIT_Y, S - 26], max: [W + 1, EXIT_Y + 6.5, S - 14], open: ['x+'] },
];

const platforms: PlatformDef[] = [
  // Bay 1: a shuttle across the gap between the gantries (moving platforms, GDD 6 D2).
  { id: 'bay1-shuttle', size: [10, 2, 8], path: [[-185, -1, S - 4], [-245, -1, S - 4]], speed: 4, pause: 3, phase: 0, material: 'metal' },
  // Lifts from the floor back up to the walkways: a fall costs time, never more.
  { id: 'bay1-lift', size: [8, 0.6, 8], path: [[-300, F, S - 13], [-300, -0.3, S - 13]], speed: 6, pause: 5, phase: 0.25, material: 'metal' },
  { id: 'bay2-lift', size: [8, 0.6, 8], path: [[-625, F, S - 15], [-625, -0.3, S - 15]], speed: 6, pause: 5, phase: 0.6, material: 'metal' },
  { id: 'bay3-lift', size: [8, 0.6, 8], path: [[-1255, F, S - 15], [-1255, PERCH_Y - 0.3, S - 15]], speed: 6, pause: 5, phase: 0.1, material: 'metal' },
  // Press hammers: timed machinery, stamping in turn.
  ...PRESSES.map(([x, z], i): PlatformDef => ({
    id: `press-${i}`,
    size: [22, 12, 22],
    path: [[x, F + 84, z], [x, F + 32, z]],
    speed: 12,
    pause: 1.2,
    phase: i * 0.21,
    material: 'metal',
  })),
];

const updrafts: UpdraftDef[] = FURNACES.map(([x, z]) => ({ base: [x, F + FURNACE_HEIGHT, z], radius: 45, height: 400, speed: 24, node: VALVE }));

export const foundry = defineDistrict({
  id: 'foundry',
  name: 'The Foundry',
  palette: {
    // Dormant: charcoal (GDD 6 D2).
    rock: 0x2e2c2a,
    metal: 0x3e3c3a,
    dark: 0x1f1d1c,
    beacon: 0x7a6a50,
    glow: [0.5, 0.34, 0.2],
    heat: [1.6, 0.6, 0.2],
    // Awake: rust red, sodium yellow, ember orange, white-hot accents.
    awake: {
      rock: 0x8a4630,
      metal: 0xd89a48,
      dark: 0x5c2c1c,
      beacon: 0xffd080,
      glow: [3.4, 2.6, 1.6],
      lamp: [3.8, 2.2, 0.9],
      machine: 0xe8b878,
      landmark: [0.9, 0.9, 0.95],
    },
  },
  spawn: { position: [0, 0, S - 4], yawDeg: 90 },
  catchAltitude: F - 60,
  bounds: { min: [W - T - 5, DEEP, HANGAR.north - T - 5], max: [E + T + 5, 400, -HALL.half - HALL.wall - 79] },
  air,
  solids: [
    // Floor under bays 1–3 (bay 3's ends at the lip; beyond it the line runs out over the drop).
    box([LIP, F - 10, N - T], [E + T, F, S + T], 'rock'),
    // Side walls, deep into the drop; the end walls.
    box([W - T, DEEP, S], [E + T, TOP, S + T], 'rock'),
    box([W - T, DEEP, N - T], [E + T, TOP, N], 'rock'),
    box([E, F - 10, N], [E + T, TOP, S], 'rock'),
    box([W - T, DEEP, N], [W, FOUNDRY.westTop, S], 'rock'),
    // Bulkheads: portal frames, open down the middle so the whole length reads.
    ...[B1, B2].flatMap(([x0, x1]) => [
      box([x0, F, S - 40], [x1, FOUNDRY.bulkheadTop, S], 'rock'),
      box([x0, F, N], [x1, FOUNDRY.bulkheadTop, N + 40], 'rock'),
      box([x0, FOUNDRY.bulkheadTop - 50, N + 40], [x1, FOUNDRY.bulkheadTop, S - 40], 'rock'),
    ]),
    // The assembly housing at the east end, on a plinth.
    box([20, -200, LINE_Z - 60], [E, -40, LINE_Z + 60], 'metal'),
    box([30, F, LINE_Z - 40], [E, -200, LINE_Z + 40], 'dark'),
    // The balcony where the corridor comes out, and the walkways along the south wall.
    box([-6, -3, S - 12], [6, 0, S], 'metal'),
    box([-180, -3, S - 8], [-6, 0, S], 'metal'),
    box([-500, -3, S - 8], [-250, 0, S], 'metal'),
    // Bay 2's platform, where the valve stands.
    box([-620, -4, S - 30], [B1[0], 0, S], 'metal'),
    // The ledge on bulkhead 2's pier, and the perch beyond it.
    box([B2[1], PERCH_Y - 4, S - 30], [B2[1] + 30, PERCH_Y, S], 'metal'),
    box([-1250, PERCH_Y - 4, S - 30], [B2[0], PERCH_Y, S], 'metal'),
    // The exit ledge in the far corner.
    box([W, EXIT_Y - 4, S - 40], [W + 40, EXIT_Y, S], 'metal'),
    // Furnaces.
    ...FURNACES.flatMap(([x, z]) => [box([x - 22, F, z - 22], [x + 22, F + FURNACE_HEIGHT, z + 22], 'dark'), box([x - 24, F, z - 24], [x + 24, F + 6, z + 24], 'metal')]),
    // Big dormant machines on bay 2's floor.
    box([-680, F, -980], [-600, F + 46, -930], 'metal'),
    box([-1130, F, -990], [-1070, F + 32, -930], 'metal'),
    box([-980, F, -640], [-930, F + 24, -610], 'dark'),
    // Presses in bay 1.
    ...PRESSES.flatMap(([x, z]) => pressFrame(x, z)),
    // Rail frames: on the floor in bays 1–3, then standing up out of the drop.
    ...[-120, -330, -700, -960, -1330].flatMap((x) => railFrame(x, F)),
    ...[-1570, -1760].flatMap((x) => railFrame(x, DEEP)),
    // The hangar: floor, walls (500 m tall), racks.
    box([HANGAR.west - T, F - 10, HANGAR.north - T], [HANGAR.east + T, F, HANGAR.south], 'rock'),
    box([HANGAR.west - T, F, HANGAR.north - T], [HANGAR.east + T, HANGAR.top, HANGAR.north], 'rock'),
    box([HANGAR.west - T, F, HANGAR.north], [HANGAR.west, HANGAR.top, HANGAR.south], 'rock'),
    box([HANGAR.east, F, HANGAR.north], [HANGAR.east + T, HANGAR.top, HANGAR.south], 'rock'),
    ...racks,
  ],
  glowEdges: [
    // The small door at the end of the Hall's archway: a warm outline, the only light at the end of it.
    { center: [0, 1.86, -HALL.half - HALL.wall - 79.95], size: [1.2, 0.08, 0.1] },
    { center: [-0.56, 0.93, -HALL.half - HALL.wall - 79.95], size: [0.08, 1.86, 0.1] },
    { center: [0.56, 0.93, -HALL.half - HALL.wall - 79.95], size: [0.08, 1.86, 0.1] },
    // Walkway lips, so every edge reads in the charcoal dark.
    { center: [0, 0.02, S - 11.95], size: [12, 0.05, 0.12] },
    { center: [-93, 0.02, S - 7.95], size: [174, 0.05, 0.12] },
    { center: [-179.95, 0.02, S - 4], size: [0.12, 0.05, 8] },
    { center: [-375, 0.02, S - 7.95], size: [250, 0.05, 0.12] },
    { center: [-250.05, 0.02, S - 4], size: [0.12, 0.05, 8] },
    { center: [-575, 0.02, S - 29.95], size: [90, 0.05, 0.12] },
    { center: [-619.95, 0.02, S - 15], size: [0.12, 0.05, 30] },
    { center: [B2[1] + 15, PERCH_Y + 0.02, S - 29.95], size: [30, 0.05, 0.12] },
    { center: [B2[1] + 29.95, PERCH_Y + 0.02, S - 15], size: [0.12, 0.05, 30] },
    { center: [-1215, PERCH_Y + 0.02, S - 29.95], size: [70, 0.05, 0.12] },
    { center: [-1249.95, PERCH_Y + 0.02, S - 15], size: [0.12, 0.05, 30] },
    { center: [W + 20, EXIT_Y + 0.02, S - 39.95], size: [40, 0.05, 0.12] },
    { center: [W + 39.95, EXIT_Y + 0.02, S - 20], size: [0.12, 0.05, 40] },
    // The lip where bay 3's floor ends over the drop.
    { center: [LIP + 0.15, F + 0.05, LINE_Z], size: [0.3, 0.1, 400] },
    // White-hot frame round the vast doors, and the housing's mouth.
    { center: [W + 0.3, 150.3, LINE_Z], size: [0.6, 0.6, 160] },
    { center: [W + 0.3, 105, LINE_Z - 80.3], size: [0.6, 90, 0.6] },
    { center: [W + 0.3, 105, LINE_Z + 80.3], size: [0.6, 90, 0.6] },
    { center: [19.7, -107.7, LINE_Z], size: [0.6, 0.6, 60] },
    { center: [19.7, -150.3, LINE_Z], size: [0.6, 0.6, 60] },
  ],
  // The way on, lit once the Foundry wakes: across the exit ledge into the passage.
  litPaths: [{ center: [W + 15, EXIT_Y + 0.03, S - 20], size: [30, 0.06, 2.5] }],
  ribs: [ribs(E - 20, W + 20, S, [0, 0, -1], -20 - F), ribs(E - 20, -600, N, [0, 0, 1], 500), ribs(-1080, W + 20, N, [0, 0, 1], 500)],
  scatter: [],
  updrafts,
  rails: [],
  platforms,
  bomberLines: [
    {
      id: 'foundry-line',
      rail: RAIL,
      speed: 18,
      interval: 12,
      housing: 85,
      hang: 12,
      doors: { center: [W - T / 2, 105, LINE_Z], width: 160, height: 90, thickness: 4 },
    },
  ],
  bomberRows: [{ origin: [-1070, F + 4, rackZ(0)], count: [20, TIERS + 1, RACKS], step: [46, TIER, -RACK_STEP], yawDeg: 0 }],
  landmarks: [
    // GDD 6 D2: a pale spire (the Heart) very far away, seen through the vast doors and over the walls...
    { kind: 'spire', center: HEART.base, radius: HEART.radius, height: HEART.height, color: [0.42, 0.42, 0.46] },
    // ...and, higher up, a vast unlit lamp.
    { kind: 'lamp', center: VAST_LAMP.center, radius: VAST_LAMP.radius, color: [0.1, 0.095, 0.09] },
  ],
  nodes: [
    {
      // GDD 7: a valve starts flows and updrafts. Its wave crosses the whole Foundry and the hangar.
      id: VALVE,
      kind: 'valve',
      position: [-590, 0, S - 18],
      wakeRadius: 1500,
      echoes: [
        // The assembly housing, the hangar's back wall, then the vast doors' lintel.
        { position: [60, -38, LINE_Z], size: [20, 4, 20], radius: 120 },
        { position: [-400, 110, HANGAR.north + 2], size: [14, 6, 4], radius: 220 },
        { position: [-850, 110, HANGAR.north + 2], size: [14, 6, 4], radius: 220 },
        { position: [W + 2, 200, LINE_Z], size: [4, 10, 30], radius: 220 },
      ],
    },
  ],
  doors: [
    {
      id: 'foundry-small-door',
      center: [0, 0.9, -HALL.half - HALL.wall - 80.25],
      width: 1,
      height: 1.8,
      thickness: 0.15,
      axis: 'z',
      slide: 1,
      wall: [-HALL.half - HALL.wall - 81, -HALL.half - HALL.wall - 80],
    },
  ],
  // The child came this way too (GDD 10): about 1.3 km into the trail (D15).
  trail: {
    startDistance: 1300,
    route: [
      [0, 0, -405],
      [0, 0, S - 4],
      [-500, 0, S - 4],
      [-590, 0, S - 15],
      [B2[1] + 15, PERCH_Y, S - 15],
      [-1215, PERCH_Y, S - 15],
      [W + 20, EXIT_Y, S - 20],
    ],
    marks: [
      { kind: 'arrow', position: [1, 0, -409], facing: 'floor', size: 1.3, pointTo: [0, 0, -421] },
      { kind: 'arrow', position: [0.4, 0, -510], facing: 'floor', size: 1.2, pointTo: [0, 0, S] },
      { kind: 'sun', position: [2.5, 0, S - 6], facing: 'floor', size: 1.5 },
      { kind: 'gapArrow', position: [-171, 0, S - 4], facing: 'floor', size: 1.4, pointTo: [-260, 0, S - 4] },
      { kind: 'arrow', position: [-430, 0, S - 4], facing: 'floor', size: 1.3, pointTo: [-520, 0, S - 4] },
      { kind: 'sail', position: [-606, 0, S - 24], facing: 'floor', size: 1.6 },
      { kind: 'arrow', position: [B2[1] + 10, PERCH_Y, S - 9], facing: 'floor', size: 1.3, pointTo: [B2[1], PERCH_Y, S - 8] },
      { kind: 'bird', position: [-1230, PERCH_Y, S - 20], facing: 'floor', size: 1.4 },
      { kind: 'gapArrow', position: [-1244, PERCH_Y, S - 26], facing: 'floor', size: 1.4, pointTo: [-1400, PERCH_Y, LINE_Z] },
      { kind: 'house', position: [W, EXIT_Y + 3, S - 31], facing: 'x+', size: 1.4 },
      { kind: 'arrow', position: [W + 10, EXIT_Y, S - 23], facing: 'floor', size: 1.3, pointTo: [W, EXIT_Y, S - 20] },
    ],
  },
  leftThings: [
    { kind: 'ribbon', position: [-4, 0, S - 9], yawDeg: 30 },
    { kind: 'cup', position: [-582, 0, S - 6], yawDeg: 0 },
    { kind: 'chalkStub', position: [-1238, PERCH_Y, S - 6], yawDeg: 60 },
    // The other mitten.
    { kind: 'mitten', position: [W + 6, EXIT_Y, S - 30], yawDeg: 200 },
  ],
  // A lighter, warm-grey haze: the machinery reads as dark silhouettes against it, nearest darkest,
  // so the 2 km length reads (GDD 5, technique 5).
  lighting: {
    ambientIntensity: 0.5,
    ambientColor: 0x3a3634,
    hemisphereIntensity: 1.1,
    skyColor: 0x6a625a,
    groundColor: 0x1a1614,
    keyIntensity: 0.38,
    keyColor: 0xa09284,
    rimStrength: 0.45,
    rimColor: 0x8a7a6a,
    fogColor: 0x2c2722,
    fogDensity: 0.0006,
  },
  lightingAwake: {
    ambientIntensity: 0.55,
    ambientColor: 0x6a4428,
    hemisphereIntensity: 1.3,
    skyColor: 0xffb060,
    groundColor: 0x3a1a10,
    keyIntensity: 0.9,
    keyColor: 0xffc070,
    rimStrength: 0.5,
    rimColor: 0xff8040,
    fogColor: 0x4a2a18,
    fogDensity: 0.0006,
  },
  teleports: [
    { label: 'Foundry: the small door at the end of the archway', position: [0, 0, -405], yawDeg: 0 },
    { label: 'Foundry: the balcony (the reveal)', position: [0, 0, S - 4], yawDeg: 90 },
    { label: 'Foundry: second gantry', position: [-300, 0, S - 4], yawDeg: 90 },
    { label: 'Foundry: beside the valve', position: [-586, 0, S - 14], yawDeg: 90 },
    { label: 'Foundry: ledge at bulkhead 2', position: [B2[1] + 15, PERCH_Y, S - 15], yawDeg: 90 },
    { label: 'Foundry: the perch over the line', position: [-1220, PERCH_Y, S - 15], yawDeg: 90 },
    { label: 'Foundry: exit ledge', position: [W + 20, EXIT_Y, S - 20], yawDeg: 90 },
    { label: 'Foundry: hangar', position: [-840, F, N - 20], yawDeg: 0 },
    { label: 'Foundry: bay 1 floor', position: [-300, F, LINE_Z], yawDeg: 90 },
  ],
});
