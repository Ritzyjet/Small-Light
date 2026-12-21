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

/**
 * D2, the Foundry (M4): a sunken hall 2 km long and 400 m wide, its floor 380 m below the Hall's,
 * north-west of it. Roofless, like the Hall: the Well's dark is overhead. The wanderer comes in
 * through a small door at the end of the Hall's north archway, onto a balcony on its south wall.
 * Its walls stay below the Hall's view of the Prism Rotor.
 */
export const FOUNDRY = {
  /** Inner faces. */
  east: 100,
  west: -1900,
  south: -600,
  north: -1000,
  floor: -380,
  /** Side walls' tops; the west wall, which holds the vast doors, rises higher. */
  top: 140,
  westTop: 260,
  /** Bulkhead frames: their lintels stand clear above the walkways and the line. */
  bulkheadTop: 180,
  wall: 40,
} as const;

/** The Heart (D5), seen from the Foundry as a pale spire very far away (GDD 6 D2). */
export const HEART = { base: [-7000, -1200, -2100] as [number, number, number], height: 2600, radius: 70 };

/** A vast lamp hanging high in the Well, unlit (GDD 6 D2). */
export const VAST_LAMP = { center: [-3600, 2300, -2600] as [number, number, number], radius: 260 };
