import type { WorldDef } from '../world/world';
import { darkHull } from './districts/darkHull';
import { dormantHall } from './districts/dormantHall';
import { foundry } from './districts/foundry';
import { movementRange } from './districts/movementRange';
import { superstructure } from './districts/superstructure';

/**
 * The worlds the game can load (D17, D68). `well` is the game: the Dark Hull, the Dormant Hall and
 * the Foundry, loaded together so the small doors between them are just doors (GDD 5: no loading
 * screens). The catch altitude is the lowest of them: each district's floors keep the others safe.
 * `chamber` is the movement toy (`?world=chamber`): since M1.5 the streamed superstructure, with no
 * floor, no ceiling and no bounds; the deep draft catches a fall (D94, D99). `range` is the old box
 * chamber, kept as the fixture the movement tests run on (`?world=range`).
 */
export const worlds: Record<string, WorldDef> = {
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

export const DEFAULT_WORLD = 'well';
