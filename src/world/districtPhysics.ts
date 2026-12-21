import { Object3D, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Rng } from '../core/rng';
import { CollisionWorld } from './collision';
import type { AirBoxDef, DistrictDef } from './district';
import { colliderGeometry, expandDistrict } from './districtGeometry';
import type { ExpandedDistrict } from './districtGeometry';
import { RailLoop, Train } from './train';
import type { Towable } from './train';
import { UpdraftField } from './updrafts';
import { buildMovers } from './movers';
import type { Mover } from './movers';
import { buildBomberLines } from './bomberLine';
import type { BomberLine } from './bomberLine';
import { Platform, pathMotion } from './platforms';

/**
 * Everything about a district that the simulation needs, with no rendering:
 * collision, updrafts, trains. The game and the tests build exactly the same thing.
 */
export interface DistrictPhysics {
  def: DistrictDef;
  expanded: ExpandedDistrict;
  /** Scene object marking the absolute origin; add it to the scene so the floating origin moves it. */
  colliderAnchor: Object3D;
  collision: CollisionWorld;
  updrafts: UpdraftField;
  trains: Train[];
  movers: Mover[];
  /** M4: the Foundry's bomber lines (their hulls are tow targets) and moving platforms. */
  bomberLines: BomberLine[];
  platforms: Platform[];
  towables: Towable[];
  boundsMin: Vector3;
  boundsMax: Vector3;
  fixedUpdate(dt: number): void;
}

export function buildDistrictPhysics(def: DistrictDef, origin: FloatingOrigin, rng: Rng, worldAir?: readonly AirBoxDef[]): DistrictPhysics {
  const expanded = expandDistrict(def, rng, worldAir);
  const anchor = new Object3D();
  anchor.name = `${def.id}:collider-anchor`;
  origin.toLocal(new Vector3(0, 0, 0), anchor.position);
  const collision = new CollisionWorld(colliderGeometry([...expanded.solids, ...expanded.doorPanels.values()]), anchor);
  const updrafts = new UpdraftField(def.updrafts, origin);
  const trains: Train[] = [];
  for (const rail of def.rails) {
    const loop = new RailLoop(rail);
    rail.trains.forEach((t, i) => trains.push(new Train(`${rail.id}:${i}`, loop, t, origin)));
  }
  const movers = buildMovers(def.movers ?? [], origin);
  const bomberLines = buildBomberLines(def.bomberLines ?? [], origin);
  const platforms = (def.platforms ?? []).map((p) => new Platform(p.id, new Vector3(...p.size), pathMotion(p), origin));
  return {
    def,
    expanded,
    colliderAnchor: anchor,
    collision,
    updrafts,
    trains,
    movers,
    bomberLines,
    platforms,
    towables: [...trains.flatMap((t) => t.cars), ...movers, ...bomberLines.flatMap((l) => l.hulls)],
    boundsMin: new Vector3(...def.bounds.min),
    boundsMax: new Vector3(...def.bounds.max),
    fixedUpdate(dt: number) {
      for (const t of trains) t.fixedUpdate(dt);
      for (const m of movers) m.fixedUpdate(dt);
      for (const l of bomberLines) l.fixedUpdate(dt);
      for (const p of platforms) p.fixedUpdate(dt);
    },
  };
}
