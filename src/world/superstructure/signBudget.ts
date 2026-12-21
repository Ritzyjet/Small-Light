/**
 * Lantern City's sign budget (trials doc: at most 600 sign quads drawn; D134). Signs come in per
 * cell part; the budget goes to the cells nearest the camera first. Re-run whenever cells come or go
 * and as the camera moves: a cell that drops out of the nearest set loses its signs (the farthest
 * lose theirs first), and a new nearby cell takes them over. Pure, so it can be tested headless.
 */

export interface SignSource {
  id: string;
  /** Distance from the camera to the cell (m). */
  d: number;
  /** Signs the cell part holds. */
  n: number;
}

/**
 * How many of each source's signs to draw: sources nearest first take all of theirs until the budget
 * runs out; the one at the edge takes what is left; the rest none. Ties go by id, so the result is
 * stable from frame to frame.
 */
export function allocateSigns(sources: readonly SignSource[], cap: number): Map<string, number> {
  const out = new Map<string, number>();
  const order = [...sources].sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let left = cap;
  for (const s of order) {
    const take = Math.max(0, Math.min(s.n, left));
    out.set(s.id, take);
    left -= take;
  }
  return out;
}
