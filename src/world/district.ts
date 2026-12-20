/**
 * District data format (GDD 13: "Adding a district should mean adding data, not code").
 * A district file is a plain typed object built with `defineDistrict`; it holds no logic.
 * All positions are absolute world coordinates in meters; angles in degrees.
 */

export type Vec3 = [x: number, y: number, z: number];

export type SolidMaterial = 'rock' | 'metal' | 'dark';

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

/** Updraft column (GDD 4, Lift sources). */
export interface UpdraftDef {
  base: Vec3;
  radius: number;
  height: number;
  /** Upward air speed at the core, m/s. */
  speed: number;
}

/** A closed "stadium" loop of rail: two straights joined by half circles. */
export interface RailLoopDef {
  id: string;
  /** Center of the loop; y is the rail top height. */
  center: Vec3;
  /** Half the length of each straight, along z. */
  halfLength: number;
  /** Radius of the end curves; the straights sit at x = center ± radius. */
  radius: number;
  pylonSpacing: number;
  trains: TrainDef[];
}

export interface TrainDef {
  speed: number;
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

export interface TeleportDef {
  label: string;
  position: Vec3;
  yawDeg: number;
}

export interface PaletteDef {
  fog: number;
  sky: number;
  ground: number;
  rim: number;
  rock: number;
  metal: number;
  dark: number;
  /** HDR color for glowing bands (values above 1 bloom). */
  glow: Vec3;
  /** HDR color for vents and updraft motes. */
  heat: Vec3;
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
  ribs: RibRowDef[];
  scatter: ScatterDef[];
  updrafts: UpdraftDef[];
  rails: RailLoopDef[];
  landmarks: LandmarkDef[];
  teleports: TeleportDef[];
}

export function defineDistrict(def: DistrictDef): DistrictDef {
  return def;
}
