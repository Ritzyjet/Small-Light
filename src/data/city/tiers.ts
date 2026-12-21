/**
 * Lantern City's tiers (trials doc, The city): altitude bands relative to the Boulevard level at 0 m,
 * top to bottom, with each tier's look. Colors are the doc's starting palette (tuning.trials.palette)
 * and darker or paler shades of it; none is in the reserved ring hue band (D122, tested).
 *
 * - `tint`: multiplies tower bodies (RGB, can exceed 1): pale spires above, dark machine below.
 * - `lights`: which of the city light colors (CITY_LIGHTS) this tier's small lights and signs use.
 * - `fog`: the tier's fog. `color` is the fog itself, `below` and `above` the height fog looking down
 *   and up, `height` how much of it shows, `density` FogExp2 density; `rim` the silhouette rim color.
 */

export type TierId = 'crown' | 'skyline' | 'boulevards' | 'underhive' | 'deep';

export interface TierDef {
  id: TierId;
  /** Bottom and top (m). The Crown has no top and the Deep no bottom in play; these bound generation. */
  bottom: number;
  top: number;
  tint: [number, number, number];
  lights: number[];
  fog: { color: number; below: number; above: number; height: number; density: number; rim: number; sky: number; ground: number };
}

/** The city's light and sign colors, by index (all from the doc's palette or its tier rows). */
export const CITY_LIGHTS = [
  0xff2bd6, // 0 magenta
  0x19e6ff, // 1 cyan
  0x8a4bff, // 2 violet
  0xffb02e, // 3 amber
  0xff4f8b, // 4 hot pink
  0x2ee6c8, // 5 steam teal
  0xdfeaff, // 6 ice white
  0xff8a1e, // 7 sodium orange
  0xd0203a, // 8 deep red
  0xff5a0a, // 9 furnace orange
  0x9ec8ff, // 10 pale blue
] as const;

export const TIERS: TierDef[] = [
  {
    id: 'crown',
    bottom: 1800,
    top: 3600,
    tint: [2.6, 2.75, 3.1],
    lights: [6, 10, 0],
    fog: { color: 0x2a3150, below: 0x1e1838, above: 0x6f7fa8, height: 0.85, density: 0.00055, rim: 0xb8c8ff, sky: 0x8090c0, ground: 0x281838 },
  },
  {
    id: 'skyline',
    bottom: 600,
    top: 1800,
    tint: [1.15, 1.0, 1.35],
    lights: [0, 1, 2, 0, 1],
    fog: { color: 0x2a1240, below: 0x180a2a, above: 0x4a2a70, height: 0.8, density: 0.0006, rim: 0xff2bd6, sky: 0x6a3a9a, ground: 0x200a30 },
  },
  {
    id: 'boulevards',
    bottom: -400,
    top: 600,
    tint: [1.1, 0.95, 1.05],
    lights: [4, 3, 1, 4, 3],
    fog: { color: 0x3a1430, below: 0x200818, above: 0x5a2238, height: 0.75, density: 0.0007, rim: 0xff4f8b, sky: 0x7a3048, ground: 0x2a0c14 },
  },
  {
    id: 'underhive',
    bottom: -1600,
    top: -400,
    tint: [1.05, 0.75, 0.6],
    lights: [7, 8, 5, 7],
    fog: { color: 0x3a1a0a, below: 0x1e0a04, above: 0x2a3a38, height: 0.75, density: 0.00085, rim: 0xff8a1e, sky: 0x5a3018, ground: 0x200a04 },
  },
  {
    id: 'deep',
    bottom: -5200,
    top: -1600,
    tint: [0.55, 0.4, 0.55],
    lights: [9, 2, 9],
    fog: { color: 0x1a0810, below: 0x401004, above: 0x1c0c2a, height: 0.85, density: 0.0007, rim: 0xff5a0a, sky: 0x2a1030, ground: 0x401004 },
  },
];

/** The tier an altitude is in (the Crown above its top, the Deep below its bottom). */
export function tierAt(y: number): TierDef {
  for (const t of TIERS) if (y >= t.bottom) return t;
  return TIERS[TIERS.length - 1]!;
}

export function tierIndex(y: number): number {
  return TIERS.indexOf(tierAt(y));
}
