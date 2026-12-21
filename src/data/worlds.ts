import type { WorldDef } from '../world/world';
import { darkHull } from './districts/darkHull';
import { dormantHall } from './districts/dormantHall';
import { foundry } from './districts/foundry';
import { movementRange } from './districts/movementRange';
import { lanternCity, cityLayout, livingLayout } from './districts/lanternCity';
import { superstructure } from './districts/superstructure';
import { t1Layout } from './trials/t1';
import { ringClearances } from '../trials/layout';
import type { DistrictDef } from '../world/district';

/**
 * The worlds the game can load (D17, D68). `well` is the game: the Dark Hull, the Dormant Hall and
 * the Foundry, loaded together so the small doors between them are just doors (GDD 5: no loading
 * screens). The catch altitude is the lowest of them: each district's floors keep the others safe.
 * `chamber` is the movement toy (`?world=chamber`): since M1.5 the streamed superstructure, with no
 * floor, no ceiling and no bounds; the deep draft catches a fall (D94, D99). `range` is the old box
 * chamber, kept as the fixture the movement tests run on (`?world=range`).
 */
/**
 * Glide Trials T1 (D108, D126): the M1.5 superstructure with its flight lines' marker rings taken
 * out (the trial rings replace them), and the rings' approach cones and sightlines kept clear of
 * generated structure (D119, D121). Same district id, so the same seed gives the same structure.
 */
const trialsSuperstructure: DistrictDef = {
  ...superstructure,
  // The perch's updraft would lift a glider over the fourth ring of the opening dive: moved 120 m west.
  updrafts: superstructure.updrafts.map((u, i) => (i === 0 ? { ...u, base: [u.base[0] - 120, u.base[1], u.base[2]] } : u)),
  superstructure: {
    ...superstructure.superstructure!,
    lines: superstructure.superstructure!.lines.map((l) => ({ ...l, ringSpacing: Infinity })),
    clear: [...(superstructure.superstructure!.clear ?? []), ...ringClearances(t1Layout.rings)],
  },
};

export const worlds: Record<string, WorldDef> = {
  /** Glide Trials since T2: Lantern City (D129). */
  trials: {
    id: 'trials',
    districts: [lanternCity],
    spawn: { position: cityLayout.launch.spawn, yawDeg: cityLayout.launch.yawDeg },
    catchAltitude: -Infinity,
    deepDraft: lanternCity.superstructure!.deepDraft,
    trials: cityLayout,
    living: livingLayout,
  },
  /** T1's test course in the M1.5 superstructure (`?world=trials-t1`), kept for the T1 tests. */
  'trials-t1': {
    id: 'trials-t1',
    districts: [trialsSuperstructure],
    spawn: { position: t1Layout.launch.spawn, yawDeg: t1Layout.launch.yawDeg },
    catchAltitude: -Infinity,
    deepDraft: superstructure.superstructure!.deepDraft,
    trials: t1Layout,
  },
  well: {
    id: 'well',
    districts: [darkHull, dormantHall, foundry],
    spawn: darkHull.spawn,
    catchAltitude: Math.min(darkHull.catchAltitude, dormantHall.catchAltitude, foundry.catchAltitude),
  },
  chamber: {
    // Its own save: positions saved in the old box chamber mean nothing here.
    id: 'superstructure',
    districts: [superstructure],
    spawn: superstructure.spawn,
    catchAltitude: -Infinity,
    deepDraft: superstructure.superstructure!.deepDraft,
  },
  range: {
    id: 'range',
    districts: [movementRange],
    spawn: movementRange.spawn,
    catchAltitude: movementRange.catchAltitude,
  },
};

/** On the glide-trials branch the game opens on Glide Trials (D108); `?world=well` is the story. */
export const DEFAULT_WORLD = 'trials';
