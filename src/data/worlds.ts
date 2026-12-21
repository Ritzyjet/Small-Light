import type { WorldDef } from '../world/world';
import { darkHull } from './districts/darkHull';
import { dormantHall } from './districts/dormantHall';
import { testChamber } from './districts/testChamber';

/**
 * The worlds the game can load (D17, D68). `well` is the game: the Dark Hull and the Dormant Hall,
 * loaded together so the small door between them is just a door (GDD 5: no loading screens).
 * `chamber` is the M1 movement test chamber (`?world=chamber`).
 */
export const worlds: Record<string, WorldDef> = {
  well: {
    id: 'well',
    districts: [darkHull, dormantHall],
    spawn: darkHull.spawn,
    catchAltitude: dormantHall.catchAltitude,
  },
  chamber: {
    id: 'chamber',
    districts: [testChamber],
    spawn: testChamber.spawn,
    catchAltitude: testChamber.catchAltitude,
  },
};

export const DEFAULT_WORLD = 'well';
