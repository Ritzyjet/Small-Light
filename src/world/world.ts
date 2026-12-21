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
import type { TrialsLayout } from '../trials/layout';
import type { BomberLine } from './bomberLine';
import { CompoundCollider } from './platforms';
import type { Collider, Platform } from './platforms';
import { CellStreamer } from './superstructure/streamer';
import { makeGenContext } from './superstructure/cellGen';
import { superstructureKeepOuts } from './superstructure/keepOuts';
import type { CapsuleContact, RayHit } from './collision';
import type { Carrier } from './carrier';
import { LivingCity } from '../living/living';
import type { LivingLayout } from '../living/layout';

/** Several static colliders as one: capsules resolve against each, rays return the nearest hit. */
export class UnionCollider implements Collider {
  private readonly tmp: RayHit = { distance: 0, point: new Vector3(), normal: new Vector3() };
  constructor(readonly parts: readonly Collider[]) {}

  resolveCapsule(feet: Vector3, radius: number, height: number, minGroundNormalY: number, out: CapsuleContact): void {
    for (const p of this.parts) p.resolveCapsule(feet, radius, height, minGroundNormalY, out);
  }

  raycast(origin: Vector3, direction: Vector3, maxDistance: number, out: RayHit): RayHit | null {
    let best: RayHit | null = null;
    let reach = maxDistance;
    for (const p of this.parts) {
      const hit = p.raycast(origin, direction, reach, this.tmp);
      if (hit && hit.distance <= reach) {
        reach = hit.distance;
        out.distance = hit.distance;
        out.point.copy(hit.point);
        out.normal.copy(hit.normal);
        best = out;
      }
    }
    return best;
  }
}

/**
 * One continuous structure (GDD 5): the districts loaded together, sharing one collision, one set of
 * updrafts and one list of things to tow. There is no loading screen between them (M3): the Dark
 * Hull and the Dormant Hall are both loaded, and the small door between them is just a door.
 */
export interface WorldDef {
  id: string;
  districts: DistrictDef[];
  spawn: { position: Vec3; yawDeg: number };
  /** Falling below this absolute height triggers the soft catch (GDD 4). -Infinity: never (the deep draft catches instead). */
  catchAltitude: number;
  /** M1.5 (D99): below this absolute height the deep draft lifts a falling wanderer back up. */
  deepDraft?: number;
  /** Glide Trials (glide-trials branch): the rings and the Launch Ledge. Present: this world is a trial. */
  trials?: TrialsLayout;
  /** Lantern City's moving life (T3): traffic, trains, elevators, people. */
  living?: LivingLayout;
}

export interface World {
  def: WorldDef;
  districts: DistrictPhysics[];
  colliderAnchor: Object3D;
  /** The districts' own static geometry (doors rebuild it). */
  collision: CollisionWorld;
  /** All static geometry: the districts' plus the streamed superstructure's cells (the camera and avatar use it). */
  statics: Collider;
  /** M1.5: the streamed superstructure, when a district has one. */
  superstructure: CellStreamer | null;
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
  /** T3: the living city (traffic, elevators, people), or null. */
  living: LivingCity | null;
  /** Everything a moving ring can ride: movers, train cars and the living city's vehicles and cabs. */
  carriers: Carrier[];
  /** What the rope can tie onto: the districts' own, then the living bodies near the wanderer (T3). */
  towables: Towable[];
  /** Union of the districts' bounds: leaving it triggers the soft catch. */
  boundsMin: Vector3;
  boundsMax: Vector3;
  teleports: TeleportDef[];
  /** Door ids whose panels still block. */
  readonly closedDoors: ReadonlySet<string>;
  /** Stops a door panel blocking (rebuilds the collision). Returns false if it was already open. */
  openDoor(id: string): boolean;
  /** Steps everything that moves; `focus` (the wanderer, local) picks the living bodies offered to the rope. */
  fixedUpdate(dt: number, focus?: Vector3): void;
}

export function buildWorld(def: WorldDef, origin: FloatingOrigin, rng: Rng, seed = 'small-light'): World {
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

  // M1.5: the streamed superstructure fills a district that asks for one (D94).
  const host = districts.find((d) => d.def.superstructure);
  const superstructure = host
    ? new CellStreamer(makeGenContext(seed, superstructureKeepOuts(host.def, host.expanded.solids), undefined, host.def.superstructure!.generator), origin)
    : null;
  const statics: Collider = superstructure ? new UnionCollider([collision, superstructure]) : collision;

  const trains = districts.flatMap((d) => d.trains);
  const platforms = districts.flatMap((d) => d.platforms);
  const bomberLines = districts.flatMap((d) => d.bomberLines);
  const movers = districts.flatMap((d) => d.movers);
  const living = def.living ? new LivingCity(def.living, origin, seed) : null;
  const towables = districts.flatMap((d) => d.towables);
  const fixedTowables = towables.length;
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
    statics,
    superstructure,
    collider: new CompoundCollider(statics, platforms, origin),
    platforms,
    bomberLines,
    updrafts: new UpdraftField(
      def.districts.flatMap((d) => d.updrafts),
      origin,
    ),
    trains,
    movers,
    living,
    carriers: [...movers, ...trains.flatMap((t) => t.cars), ...(living?.carriers ?? [])],
    towables,
    // No floor, no ceiling, no walls: a superstructure world has no bounds (D99).
    boundsMin: superstructure ? new Vector3(-Infinity, -Infinity, -Infinity) : min,
    boundsMax: superstructure ? new Vector3(Infinity, Infinity, Infinity) : max,
    teleports: def.districts.flatMap((d) => d.teleports),
    closedDoors: closed,
    openDoor(id) {
      if (!closed.delete(id)) return false;
      collision.setGeometry(geometry());
      return true;
    },
    fixedUpdate(dt, focus) {
      for (const d of districts) d.fixedUpdate(dt);
      if (living) {
        living.fixedUpdate(dt);
        if (focus) living.offerTowables(towables, fixedTowables, focus);
      }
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
