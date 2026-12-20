/**
 * District data format (GDD 13: "Adding a district should mean adding data, not code").
 * A district file is a plain typed object built with `defineDistrict`; it holds no logic.
 * All positions are absolute world coordinates in meters; angles in degrees.
 */

export type Vec3 = [x: number, y: number, z: number];

/** `beacon`: faintly glowing (flight rings), so a line reads from far away. */
export type SolidMaterial = 'rock' | 'metal' | 'dark' | 'beacon';

/** A static solid box. Solids are both visible and collidable. */
export interface SolidDef {
  center: Vec3;
  size: Vec3;
  /** Euler rotation in degrees (XYZ order). */
  rotationDeg?: Vec3;
  material: SolidMaterial;
}

/** Repeated ribs along the inside of a wall: huge repeated forms that make distance readable (GDD 5). */
export interface RibRowDef {
  /** Start and end of the row along the wall face. */
  from: Vec3;
  to: Vec3;
  spacing: number;
  /** Rib footprint along the row and out from the wall, and its height. */
  width: number;
  depth: number;
  height: number;
  /** Unit vector pointing from the wall into the room. */
  inward: Vec3;
  /** Chance that a rib carries a glowing band. */
  bandChance: number;
}

/** Scattered low blocks on a floor, for parallax at speed. Placement is seeded. */
export interface ScatterDef {
  min: Vec3;
  max: Vec3;
  count: number;
  size: [min: number, max: number];
  height: [min: number, max: number];
  /** Keep this half-width clear around x = clearLaneX (a landing and glide runway). */
  clearLaneX: number;
  clearLaneHalfWidth: number;
}

/**
 * A flyable line through the obstacle field (playtest note 3). Its corridor is kept clear of every
 * generated obstacle; rings mark it. Easy lines are wide; tight lines are flanked to make the player weave.
 */
export interface FlightLineDef {
  label: string;
  kind: 'easy' | 'tight';
  /** Waypoints the line passes through (absolute). Rings are centered on this path. */
  path: Vec3[];
  /** Horizontal half-width kept clear of generated obstacles around the path. */
  clearance: number;
  ringRadius: number;
  ringTube: number;
  /** Distance between rings along the path (the first sits half a spacing in). */
  ringSpacing: number;
  /** Tight lines: what flanks the corridor, placed every `flankSpacing` on alternating sides. */
  flank?: { kind: 'pillars' | 'cables'; spacing: number; width: [min: number, max: number] };
}

/** Seeded obstacle field for flying around (playtest note 3). Everything here collides. */
export interface ObstacleFieldDef {
  /** Region on x/z; min y is where columns start (below the floor), max y is the cable ceiling. */
  min: Vec3;
  max: Vec3;
  /** Tall free-standing pillars. */
  pillars: { count: number; width: [min: number, max: number]; height: [min: number, max: number] };
  /** Free-standing ribs (thin slabs) at random yaw. */
  fins: { count: number; thickness: number; length: [min: number, max: number]; height: [min: number, max: number] };
  /** Dense pillar groups to weave through; neighbors are joined by cross-beams. */
  clusters: {
    count: number;
    radius: number;
    pillars: [min: number, max: number];
    width: [min: number, max: number];
    height: [min: number, max: number];
    /** Minimum free gap between pillars in a cluster. */
    minGap: number;
    beamChance: number;
    beamThickness: number;
  };
  /** Cables hanging from the ceiling (lost in fog above). */
  cables: { count: number; thickness: number; bottom: [min: number, max: number] };
  /** D53: stepped plateaus rising from the floor, each tier smaller than the one below. */
  mesas?: { count: number; width: [min: number, max: number]; height: [min: number, max: number]; tiers: [min: number, max: number] };
  /** D53: slabs floating in mid-air (some carry a block on top), to land on, run along and climb. */
  islands?: { count: number; width: [min: number, max: number]; thickness: [min: number, max: number]; altitude: [min: number, max: number] };
  /** D53: huge blocks hanging out of the ceiling's fog. */
  hanging?: { count: number; width: [min: number, max: number]; bottom: [min: number, max: number] };
  /** Horizontal clearance kept around the rail loop and updraft columns. */
  railClearance: number;
  updraftClearance: number;
  /** Footprints (x, z, radius) kept clear of generated obstacles: big authored structures. */
  keepClear?: Array<[x: number, z: number, radius: number]>;
  lines: FlightLineDef[];
}

/** A pendulum weight swinging on a cable out of the fog (D49). */
export interface PendulumDef {
  kind: 'pendulum';
  id: string;
  pivot: Vec3;
  /** Cable length, pivot to the weight's center. */
  length: number;
  amplitudeDeg: number;
  /** Compass direction of the swing: 0 swings along z, 90 along x. */
  swingYawDeg: number;
  /** Start of the swing, as a share of the period. */
  phase: number;
  /** Weight size: x, y (along the cable), z. */
  size: Vec3;
}

/** Barges circling at height (D49). */
export interface OrbitDef {
  kind: 'orbit';
  id: string;
  center: Vec3;
  radius: number;
  /** Speed along the circle (m/s). */
  speed: number;
  /** Barges spread evenly around the circle. */
  count: number;
  /** Slow rise and fall (m) and its period (s). */
  bob: number;
  bobPeriod: number;
  /** Barge size: x (across), y (height), z (along the path). */
  size: Vec3;
}

export type MoverDef = PendulumDef | OrbitDef;

/** Updraft column (GDD 4, Lift sources). */
export interface UpdraftDef {
  base: Vec3;
  radius: number;
  height: number;
  /** Upward air speed at the core, m/s. */
  speed: number;
}

/**
 * A closed roller-coaster loop: a smooth curve through these control points (rail-top heights).
 * Speed follows height (tuning.train), turns bank automatically.
 */
export interface RailLoopDef {
  id: string;
  points: Vec3[];
  pylonSpacing: number;
  trains: TrainDef[];
}

export interface TrainDef {
  cars: number;
  /** Distance along the loop where the lead car starts. */
  start: number;
}

/** A far landmark impostor (GDD 5, technique 1). */
export interface LandmarkDef {
  kind: 'ring';
  center: Vec3;
  radius: number;
  tube: number;
  tiltDeg: number;
  /** Degrees per second. */
  spinRate: number;
  color: Vec3;
}

/**
 * A distant prop that answers a node's wave after a delay (GDD 7, step 3; delay = distance / echoSpeed, D13).
 * It is a lamp mounted on far structure; when its echo arrives it lights, and a small wave colors
 * the structure around it.
 */
export interface EchoDef {
  position: Vec3;
  /** Lamp box size (x, y, z), mounted at `position`. */
  size: Vec3;
  /** Radius of the small wave the echo spreads around itself. */
  radius: number;
}

/** GDD 7 node types. M2 builds beacons; the others' linked machinery arrives with their districts. */
export type NodeKind = 'beacon' | 'valve' | 'rail' | 'hatch' | 'rotor';

/** An activation node (GDD 7): hold Interact beside it to wake everything within `wakeRadius`. */
export interface NodeDef {
  id: string;
  kind: NodeKind;
  /** Ground point the node stands on (its pedestal sits on top). */
  position: Vec3;
  wakeRadius: number;
  echoes: EchoDef[];
}

export interface TeleportDef {
  label: string;
  position: Vec3;
  yawDeg: number;
  /** Start in a cruise glide (a start point in mid-air). */
  glide?: boolean;
}

/**
 * Lights and fog are global (tuning.lighting); a palette colors the district's own surfaces.
 * The base colors are the dormant look (the visibility floor, D36); `awake` is what the wake wave
 * restores (GDD 7, 9).
 */
export interface PaletteDef {
  rock: number;
  metal: number;
  dark: number;
  /** Flight rings. */
  beacon: number;
  /** HDR color for glowing bands (values above 1 bloom). */
  glow: Vec3;
  /** HDR color for vents and updraft motes. */
  heat: Vec3;
  /** Awake colors (GDD 9: strong color fields). Glow colors are HDR. */
  awake: {
    rock: number;
    metal: number;
    dark: number;
    beacon: number;
    glow: Vec3;
    /** Echo lamps and node cores once lit (HDR). */
    lamp: Vec3;
    /** Trains and movers. */
    machine: number;
    landmark: Vec3;
  };
}

export interface DistrictDef {
  id: string;
  name: string;
  palette: PaletteDef;
  spawn: { position: Vec3; yawDeg: number };
  /** Falling below this absolute height triggers the soft catch (GDD 4). */
  catchAltitude: number;
  /** Leaving this box triggers the soft catch. */
  bounds: { min: Vec3; max: Vec3 };
  solids: SolidDef[];
  /** Thin glowing strips that outline important edges (cliff lips, chasm sides). Visual only. */
  glowEdges: Array<{ center: Vec3; size: Vec3 }>;
  ribs: RibRowDef[];
  scatter: ScatterDef[];
  updrafts: UpdraftDef[];
  /** Optional seeded obstacle field. */
  obstacles?: ObstacleFieldDef;
  rails: RailLoopDef[];
  /** Huge moving parts the rope can tie onto (D49). */
  movers?: MoverDef[];
  landmarks: LandmarkDef[];
  /** Activation nodes (GDD 7). */
  nodes?: NodeDef[];
  teleports: TeleportDef[];
}

export function defineDistrict(def: DistrictDef): DistrictDef {
  return def;
}
