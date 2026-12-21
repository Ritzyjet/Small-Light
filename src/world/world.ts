import { Object3D, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Rng } from '../core/rng';
import { CollisionWorld } from './collision';
import type { DistrictDef, TeleportDef, Vec3 } from './district';
import { colliderGeometry } from './districtGeometry';
import { buildDistrictPhysics } from './districtPhysics';
import type { DistrictPhysics } from './districtPhysics';
import type { Towable, Train } from './train';
import { UpdraftField } from './updrafts';
import type { Mover } from './movers';
import type { BomberLine } from './bomberLine';
import { CompoundCollider } from './platforms';
import type { Collider, Platform } from './platforms';

/**
 * One continuous structure (GDD 5): the districts loaded together, sharing one collision, one set of
 * updrafts and one list of things to tow. There is no loading screen between them (M3): the Dark
 * Hull and the Dormant Hall are both loaded, and the small door between them is just a door.
 */
export interface WorldDef {
  id: string;
  districts: DistrictDef[];
  spawn: { position: Vec3; yawDeg: number };
  /** Falling below this absolute height triggers the soft catch (GDD 4). */
  catchAltitude: number;
}

export interface World {
  def: WorldDef;
  districts: DistrictPhysics[];
  colliderAnchor: Object3D;
  /** Static geometry only (the camera, chalk and aim use it). */
  collision: CollisionWorld;
  /**
   * What the wanderer collides with: static geometry plus moving platforms (M4). It remembers the
   * platform last stood on, so `carry` can move the wanderer with it.
   */
  collider: Collider & CompoundCollider;
  platforms: Platform[];
  bomberLines: BomberLine[];
  updrafts: UpdraftField;
  trains: Train[];
  movers: Mover[];
  towables: Towable[];
  /** Union of the districts' bounds: leaving it triggers the soft catch. */
  boundsMin: Vector3;
  boundsMax: Vector3;
  teleports: TeleportDef[];
  /** Door ids whose panels still block. */
  readonly closedDoors: ReadonlySet<string>;
  /** Stops a door panel blocking (rebuilds the collision). Returns false if it was already open. */
  openDoor(id: string): boolean;
  fixedUpdate(dt: number): void;
}

export function buildWorld(def: WorldDef, origin: FloatingOrigin, rng: Rng): World {
  const air = def.districts.flatMap((d) => d.air ?? []);
  const districts = def.districts.map((d) => buildDistrictPhysics(d, origin, rng.fork(`district:${d.id}`), air));
  const anchor = new Object3D();
  anchor.name = `${def.id}:collider-anchor`;
  origin.toLocal(new Vector3(0, 0, 0), anchor.position);

  const closed = new Set(districts.flatMap((d) => [...d.expanded.doorPanels.keys()]));
  const geometry = () =>
    colliderGeometry(
      districts.flatMap((d) => [...d.expanded.solids, ...[...d.expanded.doorPanels].filter(([id]) => closed.has(id)).map(([, panel]) => panel)]),
    );
  const collision = districts.length === 1 && closed.size === 0 ? districts[0]!.collision : new CollisionWorld(geometry(), anchor);
  // A single district keeps its own collision and anchor; otherwise the world's anchor is used.
  const colliderAnchor = collision === districts[0]?.collision ? districts[0].colliderAnchor : anchor;

  const trains = districts.flatMap((d) => d.trains);
  const platforms = districts.flatMap((d) => d.platforms);
  const bomberLines = districts.flatMap((d) => d.bomberLines);
  const movers = districts.flatMap((d) => d.movers);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const d of districts) {
    min.min(d.boundsMin);
    max.max(d.boundsMax);
  }

  return {
    def,
    districts,
    colliderAnchor,
    collision,
    collider: new CompoundCollider(collision, platforms, origin),
    platforms,
    bomberLines,
    updrafts: new UpdraftField(
      def.districts.flatMap((d) => d.updrafts),
      origin,
    ),
    trains,
    movers,
    towables: districts.flatMap((d) => d.towables),
    boundsMin: min,
    boundsMax: max,
    teleports: def.districts.flatMap((d) => d.teleports),
    closedDoors: closed,
    openDoor(id) {
      if (!closed.delete(id)) return false;
      collision.setGeometry(geometry());
      return true;
    },
    fixedUpdate(dt) {
      for (const d of districts) d.fixedUpdate(dt);
    },
  };
}

/** Which district an absolute point is in: the smallest whose bounds contain it, or null. */
export function districtAt(defs: readonly DistrictDef[], p: Vector3): DistrictDef | null {
  let best: DistrictDef | null = null;
  let bestVolume = Infinity;
  for (const d of defs) {
    const [a, b] = [d.bounds.min, d.bounds.max];
    if (p.x < a[0] || p.x > b[0] || p.y < a[1] || p.y > b[1] || p.z < a[2] || p.z > b[2]) continue;
    const v = (b[0] - a[0]) * (b[1] - a[1]) * (b[2] - a[2]);
    if (v < bestVolume) {
      best = d;
      bestVolume = v;
    }
  }
  return best;
}
