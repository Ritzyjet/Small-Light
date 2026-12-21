/**
 * Lantern City's crowds (T3, trials doc, The living city: People; D162). Where people stand, as
 * densities per tier (Crown, Skyline, Boulevards, Underhive, Deep): `chance` is the share of such
 * places with anyone on them, `perTen` the figures per 10 m of edge (roofs: per 10 m of roof edge,
 * standing near it and looking out). The Boulevards are busiest and the Underhive's markets next; the
 * Crown is sparse and the Deep nearly empty. Who stands where comes from the place itself (its
 * position and seed), so it is the same every time a cell streams in.
 */

type PerTier = [crown: number, skyline: number, boulevards: number, underhive: number, deep: number];

export interface CrowdSiteDef {
  /** Bridges ('truss'), ledges and balconies ('rib'), landmark girders ('girder', the station and Skybridge Mile), tower roofs. */
  kind: 'bridge' | 'ledge' | 'girder' | 'roof';
  chance: PerTier;
  perTen: PerTier;
  /** Narrowest top people stand on (m). */
  minWidth: number;
}

export const CROWD_SITES: CrowdSiteDef[] = [
  { kind: 'bridge', chance: [0.15, 0.5, 0.8, 0.7, 0.1], perTen: [0.6, 1.2, 2.2, 1.8, 0.4], minWidth: 2 },
  { kind: 'ledge', chance: [0.2, 0.45, 0.7, 0.6, 0.1], perTen: [0.8, 1.4, 2.4, 2.0, 0.5], minWidth: 2.4 },
  { kind: 'girder', chance: [0.4, 0.8, 1, 0.9, 0.2], perTen: [1, 1.6, 2.5, 2, 0.6], minWidth: 2.4 },
  { kind: 'roof', chance: [0.25, 0.35, 0.5, 0.5, 0], perTen: [0.5, 0.7, 1.1, 0.9, 0], minWidth: 8 },
];
