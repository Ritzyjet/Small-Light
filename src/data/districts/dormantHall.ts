import { defineDistrict } from '../../world/district';
import type { AirBoxDef, RibRowDef, SolidDef } from '../../world/district';
import { HALL, HULL_FLOOR, PRISM_ROTOR } from '../layout';

/**
 * D1b, the Dormant Hall (GDD 6): the first reveal. A cavern about 600 m across whose ceiling is
 * lost in the dark. Dormant indigo and charcoal; awake amber and rose gold. The wanderer steps out
 * of the Dark Hull's small door onto a ledge 120 m up its south wall, glides down, and wakes the
 * lamp-spine beacon in the middle: its color wave crosses the whole Hall.
 *
 * Three exits, lit paths once awake (GDD 6). D18: only the north archway is reachable in v1 (it
 * ends at a small door into the Foundry, D82); the great north window and the east opening are
 * high on the walls, above anything the wanderer can climb or glide to.
 */

const H = HALL.half;
const T = HALL.wall;
const TOP = HALL.height;
const NODE = { x: 0, z: 10 };

/** The north archway's tunnel: reachable, ending at the Foundry's small door (D18, D82). */
const archway: AirBoxDef = { min: [-20, 0, -H - T - 80], max: [20, 40, -H + 1], open: ['z+'] };
/** The great window high in the north wall: the Prism Rotor turns beyond it. Unreachable. */
const window_: AirBoxDef = { min: [-150, 200, -H - T - 5], max: [150, 420, -H + 5], open: ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'] };
/** A high opening in the east wall, leading into a short dark tunnel. Unreachable. */
const eastOpening: AirBoxDef = { min: [H - 1, 260, -40], max: [H + T + 60, 300, 40], open: ['x-'] };

/** Ribs up the inside of a wall: huge repeated forms, so 600 m reads (GDD 5). */
function ribs(from: [number, number], to: [number, number], inward: [number, number, number]): RibRowDef {
  return { from: [from[0], 0, from[1]], to: [to[0], 0, to[1]], spacing: 30, width: 9, depth: 7, height: 240, inward, bandChance: 0.35 };
}

/** Huge dormant machines standing on the floor. */
const machines: SolidDef[] = [
  { center: [-170, 45, -150], size: [44, 90, 60], material: 'metal' },
  { center: [-170, 100, -150], size: [24, 20, 40], material: 'dark' },
  { center: [175, 35, -170], size: [70, 70, 40], material: 'metal' },
  { center: [160, 30, 160], size: [40, 60, 40], material: 'metal' },
  { center: [-180, 25, 150], size: [60, 50, 50], material: 'metal' },
  // A fallen beam, lying across the west floor.
  { center: [-120, 4, 40], size: [110, 8, 8], rotationDeg: [0, 25, 0], material: 'dark' },
  // A low dais around the beacon.
  { center: [NODE.x, -0.3, NODE.z], size: [26, 1.2, 26], material: 'rock', keep: true },
];

export const dormantHall = defineDistrict({
  id: 'dormant-hall',
  name: 'The Dormant Hall',
  palette: {
    // Dormant: indigo and charcoal (GDD 6), above the visibility floor.
    rock: 0x2c2c42,
    metal: 0x36364e,
    dark: 0x1e1e30,
    beacon: 0x6a60b0,
    glow: [0.28, 0.24, 0.7],
    heat: [1.4, 0.7, 0.3],
    // Awake: amber and rose gold.
    awake: {
      rock: 0xa8684c,
      metal: 0xd39a70,
      dark: 0x6e3c3a,
      beacon: 0xffc070,
      glow: [2.6, 1.4, 0.5],
      lamp: [3.2, 2.0, 1.0],
      machine: 0xd08a5a,
      landmark: [1.2, 0.8, 0.55],
    },
  },
  spawn: { position: [0, HULL_FLOOR, 296], yawDeg: 0 },
  catchAltitude: -20,
  bounds: { min: [-H - T, -10, -H - T - 80], max: [H + T + 60, TOP + 80, H + 1] },
  lighting: {
    ambientIntensity: 0.4,
    ambientColor: 0x3a3a66,
    hemisphereIntensity: 0.9,
    skyColor: 0x55558c,
    groundColor: 0x16162a,
    keyIntensity: 0.4,
    keyColor: 0x8890c8,
    rimStrength: 0.4,
    rimColor: 0x8078c8,
    fogColor: 0x171528,
    fogDensity: 0.0011,
  },
  // Once the beacon wakes, the whole Hall warms (blended with the wave's progress).
  lightingAwake: {
    ambientIntensity: 0.6,
    ambientColor: 0x7a5a48,
    hemisphereIntensity: 1.4,
    skyColor: 0xffc49a,
    groundColor: 0x3a2420,
    keyIntensity: 1.0,
    keyColor: 0xffd0a0,
    rimStrength: 0.5,
    rimColor: 0xffb080,
    // Warm haze keeps the far wall far (pillar 1).
    fogColor: 0x3a2622,
    fogDensity: 0.0012,
  },

  air: [archway, window_, eastOpening],
  solids: [
    // Floor and four walls; the ceiling is lost in the dark above.
    { center: [0, -2.5, 0], size: [2 * (H + T), 5, 2 * (H + T)], material: 'rock' },
    { center: [0, TOP / 2, -H - T / 2], size: [2 * (H + T), TOP, T], material: 'rock' },
    { center: [0, TOP / 2, H + T / 2], size: [2 * (H + T), TOP, T], material: 'rock' },
    { center: [-H - T / 2, TOP / 2, 0], size: [T, TOP, 2 * H], material: 'rock' },
    { center: [H + T / 2, TOP / 2, 0], size: [T, TOP, 2 * H], material: 'rock' },
    // The ledge outside the small door, high on the south wall.
    { center: [0, HULL_FLOOR - 5, H - 2.5], size: [7, 10, 5], material: 'metal' },
    // A brace under the ledge.
    { center: [0, HULL_FLOOR - 30, H - 2], size: [4, 40, 4], material: 'dark' },
    ...machines,
    // A distant tower beyond the window, whose lamp answers the beacon (an echo).
    { center: [0, 380, -1400], size: [60, 760, 60], material: 'dark' },
    // A girder in the lost ceiling, far above, carrying lamps that answer too.
    { center: [0, 906, 0], size: [500, 8, 12], material: 'dark' },
  ],
  glowEdges: [
    // The ledge lip, so the first step out reads.
    { center: [0, HULL_FLOOR + 0.02, H - 5], size: [7, 0.05, 0.12] },
    // The archway's outline and the window's sill: exits read even while dormant.
    { center: [0, 40.2, -H - 0.2], size: [40.4, 0.4, 0.4] },
    { center: [-20.2, 20, -H - 0.2], size: [0.4, 40, 0.4] },
    { center: [20.2, 20, -H - 0.2], size: [0.4, 40, 0.4] },
    { center: [0, 199.8, -H - 0.2], size: [300, 0.4, 0.4] },
    { center: [H + 0.2, 259.8, 0], size: [0.4, 0.4, 80] },
  ],
  // GDD 6: three exits visible as lit paths. Dark while dormant; amber once the beacon wakes.
  litPaths: [
    // North, to the archway.
    { center: [NODE.x, 0.03, (NODE.z - 14 - H) / 2], size: [3, 0.06, NODE.z - 14 + H] },
    // To the window: across, then up the north wall.
    { center: [-30, 0.03, -H + 20], size: [60, 0.06, 3] },
    { center: [-60, 0.03, -H + 10], size: [3, 0.06, 20] },
    { center: [-60, 100, -H + 0.05], size: [3, 200, 0.1] },
    // East: across the floor, then up the east wall to the opening.
    { center: [(NODE.x + 14 + H) / 2, 0.03, NODE.z], size: [H - NODE.x - 14, 0.06, 3] },
    { center: [H - 0.05, 130, NODE.z], size: [0.1, 260, 3] },
  ],
  ribs: [
    ribs([-H + 15, -H], [-165, -H], [0, 0, 1]),
    ribs([165, -H], [H - 15, -H], [0, 0, 1]),
    ribs([-H + 15, H], [-15 - 30, H], [0, 0, -1]),
    ribs([45, H], [H - 15, H], [0, 0, -1]),
    ribs([-H, -H + 15], [-H, H - 15], [1, 0, 0]),
    ribs([H, -H + 15], [H, -60], [-1, 0, 0]),
    ribs([H, 60], [H, H - 15], [-1, 0, 0]),
  ],
  scatter: [{ min: [-H + 20, 0, -H + 20], max: [H - 20, 0, H - 40], count: 70, size: [4, 18], height: [2, 26], clearLaneX: NODE.x, clearLaneHalfWidth: 26 }],
  updrafts: [],
  rails: [],
  landmarks: [
    // The Prism Rotor, far beyond the window: faint and turning (GDD 6).
    { kind: 'ring', center: PRISM_ROTOR.center, radius: PRISM_ROTOR.radius, tube: 30, tiltDeg: 14, spinRate: 1.2, color: [0.13, 0.13, 0.22] },
  ],
  nodes: [
    {
      // GDD 6: a lamp-spine beacon whose wave crosses the whole Hall.
      id: 'hall-beacon',
      kind: 'beacon',
      position: [NODE.x, 0, NODE.z],
      wakeRadius: 760,
      spine: { height: 170, width: 3.2, rings: 16, offset: [0, 0, -9] },
      echoes: [
        // The lost ceiling: lamps far above answer first.
        { position: [-160, 900, 0], size: [14, 4, 14], radius: 140 },
        { position: [160, 900, 0], size: [14, 4, 14], radius: 140 },
        // The tower beyond the window, then (about 20 s later) the Prism Rotor itself.
        { position: [0, 770, -1400], size: [20, 14, 20], radius: 160 },
        { position: [PRISM_ROTOR.center[0], PRISM_ROTOR.center[1] - PRISM_ROTOR.radius, PRISM_ROTOR.center[2]], size: [40, 40, 40], radius: 2000 },
      ],
    },
  ],
  teleports: [
    { label: 'Hall: the ledge outside the small door', position: [0, HULL_FLOOR, H - 3], yawDeg: 0 },
    { label: 'Hall: beside the beacon', position: [NODE.x + 1.5, 0, NODE.z + 2], yawDeg: 0 },
    { label: 'Hall: north archway', position: [0, 0, -H + 10], yawDeg: 0 },
    { label: 'Hall: gliding in from the ledge', position: [0, HULL_FLOOR - 2, H - 20], yawDeg: 0, glide: true },
  ],
});
