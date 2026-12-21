/**
 * D17: the rough top-level layout of the Well (absolute meters). Districts place themselves
 * against these; only what v1 has built so far is here.
 *
 * The Dormant Hall is a 600 m cavern centered on the origin, floor at y = 0. The Dark Hull runs
 * north to south behind (south of) the Hall's south wall, 120 m up, and opens through a small door
 * onto a ledge high on that wall: the first reveal (GDD 5, contrast rule).
 */
export const HALL = {
  /** Inner half-width of the Hall (GDD 6: about 600 m across). */
  half: 300,
  /** Wall thickness and height (the ceiling is lost in the dark above). */
  wall: 40,
  height: 520,
} as const;

/** The Dark Hull's floor height: the small door opens 120 m up the Hall's south wall. */
export const HULL_FLOOR = 120;

/** The Prism Rotor, far beyond the Hall's north window: the first landmark (GDD 5, 6). */
export const PRISM_ROTOR = { center: [0, 1500, -6000] as [number, number, number], radius: 900 };
