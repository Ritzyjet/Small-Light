import { defineDistrict } from '../../world/district';
import type { AirBoxDef, SolidDef, Vec3 } from '../../world/district';
import { HULL_FLOOR } from '../layout';

/**
 * D1, the Dark Hull (GDD 6): the compression before the first reveal. Low corridors (2.2 m), pipes,
 * vents, a single cyan rim light. It never wakes.
 *
 * The route, south to north (absolute meters, floor at y = HULL_FLOOR, inside the Dormant Hall's
 * south wall and beyond it):
 *   the waking nook → corridor A (north) → a T junction (a dead-end spur west, the way on east)
 *   → corridor B with a doorway pinch → the pipe gallery and the first gap → corridor C
 *   → a turn east past the first camp → corridor F north → a 40 m passage through the Hall's wall
 *   → the small door (1.0 × 1.8 m) → a ledge high over the Dormant Hall.
 * About 650 m (D68). Chalk marks every 30–80 m, one at every turn and branch (GDD 10).
 */

const Y = HULL_FLOOR;
const H = 2.2;
const W = 2;

/** A corridor between two points on the floor plan, axis-aligned, 2 m wide, 2.2 m high. */
function corridor(a: [number, number], b: [number, number], width = W, height = H): AirBoxDef {
  return {
    min: [Math.min(a[0], b[0]) - (a[0] === b[0] ? width / 2 : 0), Y, Math.min(a[1], b[1]) - (a[1] === b[1] ? width / 2 : 0)],
    max: [Math.max(a[0], b[0]) + (a[0] === b[0] ? width / 2 : 0), Y + height, Math.max(a[1], b[1]) + (a[1] === b[1] ? width / 2 : 0)],
  };
}

function room(min: [number, number], max: [number, number], height = H, floor = Y): AirBoxDef {
  return { min: [min[0], floor, min[1]], max: [max[0], floor + height, max[1]] };
}

/** Two pipes along the top corners of a corridor (visual weight, a little headroom lost). */
function pipes(a: AirBoxDef): SolidDef[] {
  const alongX = a.max[0] - a.min[0] > a.max[2] - a.min[2];
  const r = 0.18;
  const y = a.max[1] - r / 2 - 0.05;
  const out: SolidDef[] = [];
  for (const side of [0, 1]) {
    if (alongX) {
      const z = side ? a.max[2] - r / 2 - 0.05 : a.min[2] + r / 2 + 0.05;
      out.push({ center: [(a.min[0] + a.max[0]) / 2, y, z], size: [a.max[0] - a.min[0], r, r], material: 'metal', keep: true });
    } else {
      const x = side ? a.max[0] - r / 2 - 0.05 : a.min[0] + r / 2 + 0.05;
      out.push({ center: [x, y, (a.min[2] + a.max[2]) / 2], size: [r, r, a.max[2] - a.min[2]], material: 'metal', keep: true });
    }
  }
  return out;
}

/** Faint cyan vent slits low on a corridor wall, every `spacing` m (the visibility floor, D36). */
function vents(a: AirBoxDef, spacing = 16): Array<{ center: Vec3; size: Vec3 }> {
  const alongX = a.max[0] - a.min[0] > a.max[2] - a.min[2];
  const out: Array<{ center: Vec3; size: Vec3 }> = [];
  const from = alongX ? a.min[0] : a.min[2];
  const to = alongX ? a.max[0] : a.max[2];
  let side = 0;
  for (let t = from + spacing / 2; t < to - 1; t += spacing) {
    side ^= 1;
    if (alongX) out.push({ center: [t, Y + 0.25, side ? a.max[2] - 0.01 : a.min[2] + 0.01], size: [0.9, 0.12, 0.04] });
    else out.push({ center: [side ? a.max[0] - 0.01 : a.min[0] + 0.01, Y + 0.25, t], size: [0.04, 0.12, 0.9] });
  }
  return out;
}

// ── The route ──
const nook = room([-124, 818], [-118, 824]);
const corridorA = corridor([-121, 818], [-121, 700]);
const crossing = corridor([-160, 699], [-40, 699]);
const spur = room([-166, 695], [-160, 703]);
const corridorB1 = corridor([-41, 698], [-41, 630.3]);
/** The pinch: a doorway 1.0 × 1.8 m through a 0.6 m partition. */
const pinch: AirBoxDef = { min: [-41.5, Y, 629.3], max: [-40.5, Y + 1.8, 630.6] };
const corridorB2 = corridor([-41, 629.7], [-41, 560]);
/** The pipe gallery: taller, with the first gap across it. */
const gallery = room([-52, 500], [-28, 560], 8);
const gap: AirBoxDef = { min: [-52, Y - 3, 527], max: [-28, Y + 0.01, 530] };
const corridorC = corridor([-40, 500], [-40, 418]);
const corridorE = corridor([-41, 419], [20, 419]);
const camp = room([9, 420], [19, 426]);
const corridorF = corridor([0, 418], [0, 341]);
/** Through the Dormant Hall's 40 m wall, ending at the small door. */
const passage = corridor([0, 341], [0, 300.6]);
/** The small door's opening, open on the Hall side. */
const doorway: AirBoxDef = { min: [-0.5, Y, 299.4], max: [0.5, Y + 1.8, 300.8], open: ['z-'] };

const air: AirBoxDef[] = [nook, corridorA, crossing, spur, corridorB1, pinch, corridorB2, gallery, gap, corridorC, corridorE, camp, corridorF, passage, doorway];
const runs = [corridorA, crossing, corridorB1, corridorB2, corridorC, corridorE, corridorF, passage];

export const darkHull = defineDistrict({
  id: 'dark-hull',
  name: 'The Dark Hull',
  // Indigo-black (GDD 6). The Hull never wakes, so awake is the same.
  palette: {
    rock: 0x17162a,
    metal: 0x201f36,
    dark: 0x121124,
    beacon: 0x3fa8c8,
    glow: [0.12, 0.75, 1.05],
    heat: [1.6, 0.8, 0.3],
    awake: { rock: 0x17162a, metal: 0x201f36, dark: 0x121124, beacon: 0x3fa8c8, glow: [0.12, 0.75, 1.05], lamp: [2.6, 1.8, 1.0], machine: 0x2a2840, landmark: [0.3, 0.3, 0.4] },
  },
  neverWakes: true,
  spawn: { position: [-121, Y, 821], yawDeg: 0 },
  catchAltitude: Y - 20,
  bounds: { min: [-175, Y - 10, 299.4], max: [50, Y + 15, 830] },
  // A single cyan rim light; dense indigo murk (GDD 6). The player's warm light does the rest.
  lighting: {
    ambientIntensity: 0.32,
    ambientColor: 0x2a2850,
    hemisphereIntensity: 0.55,
    skyColor: 0x3a3a70,
    groundColor: 0x0c0b18,
    keyIntensity: 0.12,
    // In 2 m corridors almost every surface is seen at a grazing angle: keep the rim low.
    rimStrength: 0.22,
    rimColor: 0x3fd0ff,
    fogColor: 0x0b0a1a,
    fogDensity: 0.022,
  },

  air,
  solids: [
    ...runs.flatMap(pipes),
    ...pipes(gallery),
    // The gallery's big pipes: two trunks along it at head height and above, and a manifold.
    { center: [-50.5, Y + 3.2, 530], size: [1.2, 1.2, 60], material: 'metal', keep: true },
    { center: [-50.5, Y + 5.6, 530], size: [0.8, 0.8, 60], material: 'metal', keep: true },
    { center: [-29.5, Y + 4.6, 530], size: [1.6, 1.6, 60], material: 'metal', keep: true },
    { center: [-40, Y + 7.4, 515], size: [24, 0.6, 0.6], material: 'metal', keep: true },
    { center: [-40, Y + 7.4, 545], size: [24, 0.6, 0.6], material: 'metal', keep: true },
    // Steps out of the gap's pit at its east end (1 m, then 2 m), so a missed jump is a short climb.
    { center: [-29, Y - 2.5, 528.5], size: [2, 1, 3], material: 'metal', keep: true },
    { center: [-29, Y - 2, 528.5], size: [1, 2, 3], material: 'metal', keep: true },
  ],
  glowEdges: [
    ...runs.flatMap((a) => vents(a)),
    ...vents(gallery, 12),
    // The lips of the first gap, so it reads before you reach it.
    { center: [-40, Y + 0.02, 526.95], size: [24, 0.04, 0.1] },
    { center: [-40, Y + 0.02, 530.05], size: [24, 0.04, 0.1] },
  ],
  ribs: [],
  scatter: [],
  updrafts: [],
  rails: [],
  landmarks: [],

  doors: [{ id: 'hull-small-door', center: [0, Y + 0.9, 300.1], width: 1, height: 1.8, thickness: 0.15, axis: 'z', slide: 1, wall: [298.9, 300.6] }],

  // The child's trail (GDD 10), m ≈ 0 here (D15). Children draw big and low.
  trail: {
    startDistance: 0,
    route: [
      [-121, Y, 821],
      [-121, Y, 699],
      [-41, Y, 699],
      [-41, Y, 560],
      [-40, Y, 530],
      [-40, Y, 500],
      [-40, Y, 419],
      [0, Y, 419],
      [0, Y, 300],
    ],
    marks: [
      // On the nook's north wall, beside the way out: the first thing seen on waking.
      { kind: 'sun', position: [-123, Y + 1.05, 818.1], facing: 'z+', size: 0.95 },
      // In corridors the floor is the child's slate (wall marks there are only seen edge-on), and the
      // marks keep to the right of the way on, where the corridor camera can see past the wanderer (D71).
      { kind: 'arrow', position: [-120.5, Y, 775], facing: 'floor', size: 1.5, pointTo: [-120.5, Y, 760] },
      { kind: 'figure', position: [-120.55, Y, 730], facing: 'floor', size: 1.6 },
      { kind: 'arrow', position: [-120.4, Y, 700.2], facing: 'floor', size: 1.6, pointTo: [-80, Y, 699], branch: true },
      // On the wall that faces the way you came: seen from far down the corridor.
      { kind: 'arrow', position: [-120.3, Y + 0.85, 698.1], facing: 'z+', size: 0.9, pointTo: [-100, Y + 0.85, 698.1], branch: true },
      // The dead-end spur's reward: two figures on its end wall.
      { kind: 'pair', position: [-165.9, Y + 0.85, 699], facing: 'x+', size: 1.0 },
      { kind: 'arrow', position: [-80, Y, 699.5], facing: 'floor', size: 1.5, pointTo: [-60, Y, 699.5] },
      { kind: 'arrow', position: [-40.1, Y + 0.7, 699.4], facing: 'x-', size: 0.8, pointTo: [-41, Y + 0.7, 670], branch: true },
      { kind: 'flower', position: [-40.55, Y, 660], facing: 'floor', size: 1.3 },
      { kind: 'arrow', position: [-40.6, Y, 636], facing: 'floor', size: 1.4, pointTo: [-40.6, Y, 600] },
      { kind: 'sun', position: [-40.55, Y, 595], facing: 'floor', size: 1.4 },
      // The first gap: a jump drawn on the gallery wall, and an arrow at the near lip.
      { kind: 'gapArrow', position: [-51.9, Y + 1.1, 528.5], facing: 'x+', size: 1.4 },
      { kind: 'gapArrow', position: [-40, Y, 532.2], facing: 'floor', size: 1.6, pointTo: [-40, Y, 520] },
      { kind: 'arrow', position: [-42.6, Y + 0.8, 500.1], facing: 'z+', size: 0.8, pointTo: [-40, Y + 0.8, 470] },
      { kind: 'bird', position: [-39.55, Y, 465], facing: 'floor', size: 1.4 },
      { kind: 'arrow', position: [-39.6, Y, 420.6], facing: 'floor', size: 1.6, pointTo: [0, Y, 419] },
      { kind: 'arrow', position: [-39.5, Y + 0.85, 418.1], facing: 'z+', size: 0.9, pointTo: [-20, Y + 0.85, 418.1], branch: true },
      // The camp's wall: a house, the two of them, a sun, a bird.
      { kind: 'house', position: [14, Y + 1.0, 425.9], facing: 'z-', size: 1.0 },
      { kind: 'pair', position: [11.2, Y + 0.8, 425.9], facing: 'z-', size: 0.8 },
      { kind: 'sun', position: [17, Y + 1.3, 425.9], facing: 'z-', size: 0.6 },
      { kind: 'bird', position: [18.9, Y + 0.7, 423], facing: 'x-', size: 0.5 },
      { kind: 'arrow', position: [1.2, Y, 418.4], facing: 'floor', size: 1.6, pointTo: [0, Y, 380], branch: true },
      { kind: 'arrow', position: [0.5, Y, 380], facing: 'floor', size: 1.4, pointTo: [0.5, Y, 340] },
      { kind: 'figure', position: [0.5, Y, 345], facing: 'floor', size: 1.5 },
      { kind: 'sun', position: [0, Y, 304.5], facing: 'floor', size: 1.4 },
    ],
  },

  // Left things (GDD 10): small and childlike this early. One every 40–120 m, never in piles.
  leftThings: [
    { kind: 'mitten', position: [-121.3, Y, 760], yawDeg: 30 },
    { kind: 'ball', position: [-163.5, Y, 697.5], yawDeg: 0 },
    { kind: 'ribbon', position: [-95, Y, 699.4], yawDeg: 80 },
    { kind: 'chalkStub', position: [-40.6, Y, 640], yawDeg: 15 },
    { kind: 'boot', position: [-45, Y, 545], yawDeg: -20 },
    { kind: 'cup', position: [-40.5, Y, 450], yawDeg: 0 },
    // The first camp (GDD 10, SHOULD): a blanket, an unlit lantern, drawings on the wall, and the
    // carved wooden bird the adult still carries at the end (D16).
    { kind: 'blanket', position: [13.5, Y, 423.4], yawDeg: 5, camp: true },
    { kind: 'lantern', position: [17.6, Y, 424.8], yawDeg: 0, camp: true },
    { kind: 'bird', position: [12.6, Y + 0.04, 423.2], yawDeg: 160, camp: true, keepsake: true },
    { kind: 'ribbon', position: [0.4, Y, 380], yawDeg: 0 },
  ],

  teleports: [
    { label: 'Hull: waking nook (start)', position: [-121, Y, 821], yawDeg: 0 },
    { label: 'Hull: T junction', position: [-121, Y, 704], yawDeg: 0 },
    { label: 'Hull: pipe gallery, before the gap', position: [-40, Y, 540], yawDeg: 0 },
    { label: 'Hull: the camp', position: [5, Y, 419], yawDeg: -90 },
    { label: 'Hull: before the small door', position: [0, Y, 306], yawDeg: 0 },
  ],
});
