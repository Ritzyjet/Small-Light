import type { WorldDef } from '../world/world';
import { darkHull } from './districts/darkHull';
import { dormantHall } from './districts/dormantHall';
import { foundry } from './districts/foundry';
import { testChamber } from './districts/testChamber';

/**
 * The worlds the game can load (D17, D68). `well` is the game: the Dark Hull, the Dormant Hall and
 * the Foundry, loaded together so the small doors between them are just doors (GDD 5: no loading
 * screens). The catch altitude is the lowest of them: each district's floors keep the others safe.
 * `chamber` is the M1 movement test chamber (`?world=chamber`).
 */
export const worlds: Record<string, WorldDef> = {
  well: {
    id: 'well',
    districts: [darkHull, dormantHall, foundry],
    spawn: darkHull.spawn,
    catchAltitude: Math.min(darkHull.catchAltitude, dormantHall.catchAltitude, foundry.catchAltitude),
  },
  chamber: {
    id: 'chamber',
    districts: [testChamber],
    spawn: testChamber.spawn,
    catchAltitude: testChamber.catchAltitude,
  },
};

export const DEFAULT_WORLD = 'well';
