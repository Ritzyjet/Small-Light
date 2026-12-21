import { superstructure } from '../districts/superstructure';
import type { RingDef, TrialsLayout } from '../../trials/layout';
import { ringsAlong, ringsAround } from '../../trials/layout';
import type { Vec3 } from '../../world/district';

/**
 * T1's rings (D126), in the M1.5 superstructure: standard rings along the two easy flight lines and a
 * loop around the anchor spar, tight rings along the two tight lines, moving rings riding the barges,
 * two rare solos and one Discovery ring framing the spire. The first five rings of the Long glide are
 * the gentle dive line off the Launch Ledge (the perch). Fixed data, no seed: players learn it.
 */

const line = (label: string): Vec3[] => {
  const l = superstructure.superstructure!.lines.find((x) => x.label === label);
  if (!l) throw new Error(`no flight line ${label}`);
  return l.path;
};

const moving = (id: string, mover: string, offsetUp: number): RingDef => ({ id, type: 'moving', position: [0, offsetUp, 0], normal: [0, 0, 1], anchor: { mover } });

export const t1Layout: TrialsLayout = {
  launch: {
    // The perch: 14 × 16 m, its top at 0, jutting north from the anchor spar.
    spawn: [0, 0, 244],
    yawDeg: 0,
    center: [0, 242],
    half: [7, 10],
    top: 0,
  },
  rings: [
    // Off the ledge and down the Long glide: the first five are the dive line (trials doc, Placement).
    ...ringsAlong('long', 'standard', line('Long glide')),
    ...ringsAlong('west', 'standard', line('West arc')),
    // A loop down around the anchor spar, under the ledge.
    ...ringsAround('spar-loop', 'standard', [0, 287], 110, -40, -130, 160, 6),
    // Tight rings thread the slalom and the narrows.
    ...ringsAlong('slalom', 'tight', line('Slalom')),
    ...ringsAlong('narrows', 'tight', line('Narrows')),
    // Moving rings ride the barges, above their decks.
    moving('barge-vent-a', 'barges-vent:0', 20),
    moving('barge-vent-b', 'barges-vent:1', 20),
    moving('barge-vent-c', 'barges-vent:2', 20),
    moving('barge-spire-a', 'barges-spire:0', 19),
    moving('barge-spire-b', 'barges-spire:1', 19),
    // Rare solos: under the ledge, and under the first node's platform.
    { id: 'rare-under-ledge', type: 'rare', position: [0, -40, 236], normal: [1, 0, 0] },
    { id: 'rare-under-node', type: 'rare', position: [40, -88, -420], normal: [1, 0, 0] },
    // A Discovery ring framing the spire for anyone gliding south toward it.
    { id: 'discovery-spire', type: 'discovery', position: [-330, -40, -2020], normal: [0, 0, -1] },
  ],
};
