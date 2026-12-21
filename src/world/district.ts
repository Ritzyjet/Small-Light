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
  /** M3: never carved by air boxes (stairs, furniture and machinery standing inside a room). */
  keep?: boolean;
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
  /**
   * A furnace column (M4): still until this node wakes, then rising as its wave reaches the base
   * (GDD 7: a valve starts flows and updrafts).
   */
  node?: string;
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
export type LandmarkDef = RingLandmarkDef | SpireLandmarkDef | LampLandmarkDef;

export interface RingLandmarkDef {
  kind: 'ring';
  center: Vec3;
  radius: number;
  tube: number;
  tiltDeg: number;
  /** Degrees per second. */
  spinRate: number;
  color: Vec3;
}

/** A pale spire very far away (the Heart, seen from the Foundry). `center` is its base. */
export interface SpireLandmarkDef {
  kind: 'spire';
  center: Vec3;
  radius: number;
  height: number;
  color: Vec3;
}

/** A vast lamp hanging in the dark, unlit (GDD 6, D2). */
export interface LampLandmarkDef {
  kind: 'lamp';
  center: Vec3;
  radius: number;
  color: Vec3;
}

/**
 * A moving platform (M4, GDD 6 D2): a box that travels back and forth along a path at a steady
 * speed (eased at the ends) and pauses at each end. It can be stood on, and carries the wanderer.
 */
export interface PlatformDef {
  id: string;
  size: Vec3;
  /** Box centers along the way; it runs to the last and back. */
  path: Vec3[];
  /** Average speed along the path, m/s. */
  speed: number;
  /** Seconds it rests at each end. */
  pause: number;
  /** Start offset as a share of the full cycle (0..1). */
  phase: number;
  material: SolidMaterial;
}

/**
 * GDD 6 D2: a line making bombers for no one. Identical hulls hang from a rail, ride it from the
 * assembly housing to the end, and fall away into the void; new ones keep coming, forever.
 */
export interface BomberLineDef {
  id: string;
  /** The rail, as straight runs between these points (absolute). */
  rail: Vec3[];
  /** Hull speed along the rail, m/s. */
  speed: number;
  /** Seconds between hulls. */
  interval: number;
  /** How far along the rail a hull is still inside the assembly housing (not grappleable). */
  housing: number;
  /** Rail to hull center, m. */
  hang: number;
  /** Vast doors the hulls pass out through: they part for each one. */
  doors?: { center: Vec3; width: number; height: number; thickness: number };
}

/** Rows of identical, dust-free bombers parked in a hangar (GDD 6 D2). Visual only. */
export interface BomberRowsDef {
  /** Center of the first bomber. */
  origin: Vec3;
  /** Bombers along x, tiers up y, racks along z. */
  count: [x: number, y: number, z: number];
  step: Vec3;
  /** Heading of every bomber (0: nose toward +z). Alternate racks face the other way. */
  yawDeg: number;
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
  /**
   * D1b's lamp-spine beacon: a tall column of lamp rings above the node that light from the bottom
   * up when it wakes. The column is solid; the rings are visual.
   */
  spine?: { height: number; width: number; rings: number; /** From the node's ground point to the column's base center. */ offset: Vec3 };
  /** M1.5 (D101): strips of light converging on the node from all round, this many, this long (m). */
  guides?: { count: number; length: number };
}

/**
 * M1.5 (D94): a district with no floor and no ceiling, filled by the streamed superstructure.
 * Everything hand-placed in the district (solids, updrafts, rails, movers, landmarks, nodes and
 * these lines) is kept clear of the generated cells.
 */
export interface SuperstructureDef {
  /** Flight lines through the generated cells, marked by rings; `clearance` is a 3D radius here. */
  lines: FlightLineDef[];
  /** Extra clear capsules: sightlines from the start to the first node, perches. */
  clear?: Array<{ from: Vec3; to: Vec3; radius: number }>;
  /** Below this absolute height the deep draft lifts a falling wanderer back up (D99). */
  deepDraft: number;
  /** What fills the cells: the M1.5 superstructure (default) or Lantern City (Glide Trials T2, D129). */
  generator?: 'superstructure' | 'city';
}

/**
 * Interior spaces as boxes of air (M3, the Dark Hull): walls, floors and ceilings are generated
 * around each box, with openings wherever another air box crosses its boundary. Corridors,
 * rooms, doorways and shafts are all air boxes. Axis-aligned.
 */
export interface AirBoxDef {
  min: Vec3;
  max: Vec3;
  /** Material of the generated shell. */
  material?: SolidMaterial;
  /** Leave this face open (no shell): e.g. a ledge opening onto a cavern. */
  open?: Array<'x-' | 'x+' | 'y-' | 'y+' | 'z-' | 'z+'>;
}

/**
 * A small door (GDD 6, D1: 1.0 × 1.8 m) that slides open when the wanderer comes near. Its panel
 * blocks until it is mostly open; once open it stays open (saved).
 */
export interface DoorDef {
  id: string;
  /** Center of the doorway opening. */
  center: Vec3;
  /** Opening width and height, and the panel's thickness. */
  width: number;
  height: number;
  thickness: number;
  /** Axis the doorway faces through. */
  axis: 'x' | 'z';
  /** The panel slides this way along the wall (+1 or -1). */
  slide: 1 | -1;
  /** The span of the wall around the opening, along `axis` (absolute): its glowing frame runs through it. */
  wall: [number, number];
}

/** What a chalk mark shows (GDD 10). No letters or words. */
export type ChalkKind = 'arrow' | 'sun' | 'figure' | 'pair' | 'sail' | 'bird' | 'flower' | 'gapArrow' | 'house' | 'tally';

/**
 * A chalk mark. It is placed near a surface and snaps onto the first surface found along
 * `facing` reversed (a wall it faces out of, or the floor for 'floor').
 */
export interface ChalkMarkDef {
  kind: ChalkKind;
  /** Approximate position; the mark snaps onto the surface behind it. */
  position: Vec3;
  /** The direction the mark faces (out of its surface). 'floor' lies flat, facing up. */
  facing: 'x+' | 'x-' | 'z+' | 'z-' | 'floor';
  /** Height of the drawing (m). Children draw big. */
  size: number;
  /** Arrows: the absolute point they point toward (projected into the mark's plane). */
  pointTo?: Vec3;
  /** Marks at branching points must point the way (GDD 10); tests check these. */
  branch?: boolean;
}

/**
 * The child's chalk trail (GDD 10): the route (a polyline through the district) and its marks.
 * Maturity comes from distance along the whole-game trail (D15): `startDistance` is where this
 * district's route begins on it.
 */
export interface TrailDef {
  startDistance: number;
  route: Vec3[];
  marks: ChalkMarkDef[];
}

/** Objects the child left behind (GDD 10). Built from primitives; human-made, warm. */
export type LeftThingKind = 'mitten' | 'ball' | 'boot' | 'cup' | 'bird' | 'lantern' | 'blanket' | 'chalkStub' | 'ribbon';

export interface LeftThingDef {
  kind: LeftThingKind;
  /** Where it rests (on the floor, or a ledge). */
  position: Vec3;
  yawDeg: number;
  /** D16: the object the adult still carries at the end. */
  keepsake?: boolean;
  /** Part of a camp (GDD 10): several things together, outside the one-every-40–120 m spacing. */
  camp?: boolean;
}

/**
 * Per-district lighting (M3): the dormant mood of a space. While the camera is inside a district's
 * `bounds`, these values replace `tuning.lighting` (blended over `tuning.lightingZones.blendTime`).
 */
export interface LightingOverride {
  ambientIntensity?: number;
  ambientColor?: number;
  hemisphereIntensity?: number;
  skyColor?: number;
  groundColor?: number;
  keyIntensity?: number;
  keyColor?: number;
  rimStrength?: number;
  rimColor?: number;
  fogColor?: number;
  fogDensity?: number;
  /** M1.5 (D98): height fog. The fog's color looking down and looking up, and how much they replace `fogColor` (0-1). */
  fogBelowColor?: number;
  fogAboveColor?: number;
  heightFog?: number;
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
  /** Interior air boxes: their shells are generated (M3). */
  air?: AirBoxDef[];
  doors?: DoorDef[];
  trail?: TrailDef;
  leftThings?: LeftThingDef[];
  /** Strips that are dark while dormant and light once woken (GDD 6: exits visible as lit paths). */
  litPaths?: Array<{ center: Vec3; size: Vec3 }>;
  lighting?: LightingOverride;
  /** The mood once the district's nodes have woken, blended in as their waves cross it. */
  lightingAwake?: LightingOverride;
  platforms?: PlatformDef[];
  bomberLines?: BomberLineDef[];
  bomberRows?: BomberRowsDef[];
  /** D1: the Dark Hull never wakes; its surfaces ignore the wake entirely (no wave edge passes through). */
  neverWakes?: boolean;
  /** M1.5: the streamed superstructure fills this district (no floor, no ceiling). */
  superstructure?: SuperstructureDef;
  teleports: TeleportDef[];
}

export function defineDistrict(def: DistrictDef): DistrictDef {
  return def;
}
