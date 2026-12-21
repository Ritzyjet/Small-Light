import { Rng } from '../core/rng';
import { tuning } from '../tuning';

/**
 * Lantern City's invented sign script (D134, D145): a fixed alphabet of glyphs, each a pattern of
 * strokes on a 3 × 5 grid (bit `row * 3 + col`, row 0 at the top). Drawn from a seed, keeping only
 * patterns at least `minLetterDistance` cells away from every Latin letter and numeral in a 3 × 5
 * pixel font (mirrored, or moved a cell any way), so no glyph reads as one. `?glyphs` shows the whole set.
 */

/** A 3 × 5 pixel font, top row first: A-Z with second forms of a few, numerals, and a dash and a plus. */
const FONT: string[] = [
  '010101111101101', '110101110101110', '011100100100011', '110101101101110', '111100110100111',
  '111100110100100', '011100101101011', '101101111101101', '111010010010111', '001001001101010',
  '101101110101101', '100100100100111', '101111111101101', '101111111111101', '110101101101101',
  '010101101101010', '111101101101111', '110101110100100', '010101101110011', '110101110101101',
  '011100010001110', '111010010010010', '101101101101111', '101101101101010', '101101111111101',
  '101101010101101', '101101010010010', '111001010100111', '111100111001111', '011100111001110',
  // Numerals, alternates, a dash and a plus.
  '010110010010111', '110001010100111', '110001010001110', '101101111001001', '111100110001110',
  '011100110101010', '111001010010010', '010101010101010', '010101011001110', '111001111001111',
  '111001011001111', '111101111001111', '111101111101111', '111100100100111', '010010010010010',
  '100100110101110', '001001011101011', '000000111000000', '010010111010010',
];

const toMask = (bits: string) => [...bits].reduce((m, b, i) => (b === '1' ? m | (1 << i) : m), 0);
const mirror = (m: number) => {
  let out = 0;
  for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (m & (1 << (r * 3 + c))) out |= 1 << (r * 3 + (2 - c));
  return out;
};
const pop = (m: number) => {
  let n = 0;
  for (let x = m; x; x &= x - 1) n++;
  return n;
};

/** A pattern moved by whole cells (what falls off the grid is lost). */
const shift = (m: number, dx: number, dy: number) => {
  let out = 0;
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 3; c++) {
      if (!(m & (1 << (r * 3 + c)))) continue;
      const r2 = r + dy;
      const c2 = c + dx;
      if (r2 >= 0 && r2 < 5 && c2 >= 0 && c2 < 3) out |= 1 << (r2 * 3 + c2);
    }
  return out;
};

/** Every letter and numeral form the glyphs must stay away from: mirrored, and moved a cell any way. */
export const LETTER_MASKS: readonly number[] = [
  ...new Set(FONT.flatMap((f) => [toMask(f), mirror(toMask(f))]).flatMap((m) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => shift(m, dx, dy))))),
];

/** Cells a pattern would have to change to become a letter or numeral. */
export function letterDistance(mask: number): number {
  return Math.min(...LETTER_MASKS.map((l) => pop(l ^ mask)));
}

let cached: number[] | null = null;

/** The alphabet: `tuning.trials.city.glyphs.count` masks, the same every run. */
export function cityGlyphs(): number[] {
  if (cached) return cached;
  const g = tuning.trials.city.glyphs;
  const rng = new Rng(g.seed);
  const out: number[] = [];
  for (let tries = 0; out.length < g.count && tries < 100000; tries++) {
    const m = rng.int(0, (1 << 15) - 1);
    const n = pop(m);
    if (n < g.strokes[0] || n > g.strokes[1]) continue;
    if (letterDistance(m) < g.minLetterDistance) continue;
    if (out.some((o) => pop(o ^ m) < g.minGlyphDistance)) continue;
    out.push(m);
  }
  if (out.length < g.count) throw new Error(`cityGlyphs: only ${out.length} of ${g.count}`);
  cached = out;
  return out;
}
