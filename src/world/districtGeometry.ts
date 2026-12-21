import { BoxGeometry, Euler, Float32BufferAttribute, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rng } from '../core/rng';
import { tuning } from '../tuning';
import type { AirBoxDef, DistrictDef, DoorDef, NodeDef, SolidDef, SolidMaterial, Vec3 } from './district';
import { RailLoop } from './train';
import { basisToDeg, generateObstacles, lineDistance, pathLength, railDistance, ringSolids, samplePath, updraftDistance } from './obstacles';
import { carveInteriors } from './interiors';

/**
 * Turns district data into the full list of static solids (authored solids plus seeded ribs,
 * scatter blocks and rail pylons) and merged geometry for rendering and collision.
 * Pure: no scene, no renderer, so tests can build the same collision the game uses.
 */

export interface Band {
  center: Vec3;
  size: Vec3;
}

export interface ExpandedDistrict {
  solids: SolidDef[];
  /** Glowing bands on ribs (visual only). */
  bands: Band[];
  /** Rail beam segments (visual only: the train passes through the player, see DECISIONS). */
  beams: SolidDef[];
  /** M3: closed door panels, by door id. They collide until opened (not part of `solids`). */
  doorPanels: Map<string, SolidDef>;
}

/** The panel of a small door, closed, filling its doorway. */
export function doorPanel(d: DoorDef): SolidDef {
  const size: Vec3 = d.axis === 'z' ? [d.width, d.height, d.thickness] : [d.thickness, d.height, d.width];
  return { center: [...d.center], size, material: 'metal' };
}

/**
 * `worldAir`: air boxes of every district loaded with this one (M3), so a corridor in one district
 * can cut through a wall in another.
 */
export function expandDistrict(def: DistrictDef, rng: Rng, worldAir: readonly AirBoxDef[] = def.air ?? []): ExpandedDistrict {
  // M3: interiors first: shells around air boxes, and air carved out of the authored solids.
  const solids: SolidDef[] = carveInteriors(def.solids, def.air ?? [], tuning.interiors.wallThickness, worldAir);
  const bands: Band[] = [];
  const beams: SolidDef[] = [];

  const ribRng = rng.fork('ribs');
  for (const row of def.ribs) {
    const from = new Vector3(...row.from);
    const to = new Vector3(...row.to);
    const length = from.distanceTo(to);
    const along = to.clone().sub(from).normalize();
    const inward = new Vector3(...row.inward);
    const alongX = Math.abs(along.x) > Math.abs(along.z);
    for (let d = 0; d <= length; d += row.spacing) {
      const p = from.clone().addScaledVector(along, d).addScaledVector(inward, row.depth / 2);
      const size: Vec3 = alongX ? [row.width, row.height, row.depth] : [row.depth, row.height, row.width];
      // Ribs stand on the row's base height (`from.y`: 0 for the chamber and the Hall).
      solids.push({ center: [p.x, from.y + row.height / 2, p.z], size, material: 'dark' });
      if (ribRng.chance(row.bandChance)) {
        const y = from.y + ribRng.range(0.05, 0.9) * row.height;
        const s: Vec3 = [size[0] + 0.6, tuning.chamber.bandHeight, size[2] + 0.6];
        bands.push({ center: [p.x, y, p.z], size: s });
      }
    }
  }

  const floorTops = def.solids.filter((s) => !s.rotationDeg && Math.abs(s.center[1] + s.size[1] / 2) < 0.01);
  const onFloor = (x: number, z: number, margin: number) =>
    floorTops.some(
      (s) =>
        x > s.center[0] - s.size[0] / 2 + margin &&
        x < s.center[0] + s.size[0] / 2 - margin &&
        z > s.center[2] - s.size[2] / 2 + margin &&
        z < s.center[2] + s.size[2] / 2 - margin,
    );

  const rails = def.rails.map((r) => new RailLoop(r));
  const railPos = new Vector3();
  const railTan = new Vector3();
  const nearRail = (x: number, z: number, clearance: number) => railDistance(def, x, z) < clearance;
  const nearUpdraft = (x: number, z: number, clearance: number) =>
    def.updrafts.some((u) => Math.hypot(x - u.base[0], z - u.base[2]) < u.radius + clearance);

  const scatterRng = rng.fork('scatter');
  for (const sc of def.scatter) {
    let placed = 0;
    for (let attempt = 0; attempt < sc.count * 4 && placed < sc.count; attempt++) {
      const x = scatterRng.range(sc.min[0], sc.max[0]);
      const z = scatterRng.range(sc.min[2], sc.max[2]);
      const w = scatterRng.range(sc.size[0], sc.size[1]);
      const d = scatterRng.range(sc.size[0], sc.size[1]);
      const h = scatterRng.range(sc.height[0], sc.height[1]);
      const r = Math.hypot(w, d) / 2;
      if (Math.abs(x - sc.clearLaneX) < sc.clearLaneHalfWidth + r) continue;
      if (!onFloor(x, z, r) || nearRail(x, z, r + 10) || nearUpdraft(x, z, r + 15)) continue;
      solids.push({ center: [x, sc.min[1] + h / 2, z], size: [w, h, d], material: scatterRng.chance(0.5) ? 'metal' : 'rock' });
      placed++;
    }
  }

  // Nodes stand on pedestals (GDD 7); generated obstacles keep clear of them (D58).
  const nodes = def.nodes ?? [];
  const ped = tuning.wake.pedestalSize;
  for (const n of nodes) {
    solids.push({ center: [n.position[0], n.position[1] + ped[1] / 2, n.position[2]], size: [ped[0], ped[1], ped[2]], material: 'metal' });
    // D1b's lamp-spine: a tall column beside the node (its lamp rings are visual).
    if (n.spine) {
      const c = spineCenter(n);
      solids.push({ center: [c[0], c[1] + n.spine.height / 2, c[2]], size: [n.spine.width, n.spine.height, n.spine.width], material: 'dark' });
    }
  }
  // M1.5: the superstructure's flight lines are marked by rings (the cells keep clear of them).
  for (const line of def.superstructure?.lines ?? []) {
    const length = pathLength(line);
    const pos = new Vector3();
    const dir = new Vector3();
    for (let d = line.ringSpacing / 2; d < length; d += line.ringSpacing) {
      samplePath(line, d, pos, dir);
      solids.push(...ringSolids(pos, dir, line.ringRadius, line.ringTube));
    }
  }
  if (def.obstacles) {
    const keepClear = [...(def.obstacles.keepClear ?? []), ...nodes.map((n): [number, number, number] => [n.position[0], n.position[2], tuning.chamber.nodeClearance])];
    solids.push(...generateObstacles(def, { ...def.obstacles, keepClear }, rng.fork('obstacles')));
  }

  const t = tuning.chamber;
  const railUp = new Vector3();
  const railSide = new Vector3();
  rails.forEach((rail) => {
    // The beam follows the track's climbs, drops and banking.
    const segments = Math.ceil(rail.length / t.beamSegmentLength);
    const step = rail.length / segments;
    for (let i = 0; i < segments; i++) {
      const s = (i + 0.5) * step;
      rail.sample(s, railPos, railTan);
      rail.upAt(s, railUp);
      railSide.crossVectors(railUp, railTan).normalize();
      railUp.crossVectors(railTan, railSide).normalize();
      const c = railPos.addScaledVector(railUp, -t.beamHeight / 2);
      beams.push({
        center: [c.x, c.y, c.z],
        size: [t.beamWidth, t.beamHeight, step + 0.4],
        rotationDeg: basisToDeg(railSide, railUp, railTan),
        material: 'metal',
      });
    }
    const pylons = Math.floor(rail.length / rail.def.pylonSpacing);
    for (let i = 0; i < pylons; i++) {
      rail.sample(i * rail.def.pylonSpacing, railPos, railTan);
      // M1.5: with no floor, pylons drop from the track into the dark.
      if (def.superstructure) {
        const top = railPos.y - t.beamHeight;
        const drop = tuning.superstructure.pylonDrop;
        solids.push({ center: [railPos.x, top - drop / 2, railPos.z], size: [t.pylonSize, drop, t.pylonSize], material: 'metal' });
        continue;
      }
      if (!onFloor(railPos.x, railPos.z, t.pylonSize)) continue;
      // No pylon in a flight line's corridor or an updraft column: those stay clear.
      if (def.obstacles?.lines.some((l) => lineDistance(l, railPos.x, railPos.z) < l.clearance + t.pylonSize)) continue;
      if (updraftDistance(def, railPos.x, railPos.z) < t.pylonSize) continue;
      const h = railPos.y - t.beamHeight;
      solids.push({ center: [railPos.x, h / 2, railPos.z], size: [t.pylonSize, h, t.pylonSize], material: 'metal' });
    }
  });

  const doorPanels = new Map((def.doors ?? []).map((d) => [d.id, doorPanel(d)]));
  return { solids, bands, beams, doorPanels };
}

/** Ground center of a node's lamp spine. */
export function spineCenter(n: NodeDef): Vec3 {
  const o = n.spine?.offset ?? [0, 0, 0];
  return [n.position[0] + o[0], n.position[1] + o[1], n.position[2] + o[2]];
}

const tmpMatrix = new Matrix4();
const tmpQuat = new Quaternion();
const tmpEuler = new Euler();
const tmpPos = new Vector3();
const tmpScale = new Vector3(1, 1, 1);

/** A unit-transformed box geometry for one solid, in absolute coordinates. */
export function solidGeometry(s: { center: Vec3; size: Vec3; rotationDeg?: Vec3 }): BufferGeometry {
  const g = new BoxGeometry(s.size[0], s.size[1], s.size[2]);
  const r = s.rotationDeg ?? [0, 0, 0];
  tmpEuler.set(MathUtils.degToRad(r[0]), MathUtils.degToRad(r[1]), MathUtils.degToRad(r[2]));
  tmpQuat.setFromEuler(tmpEuler);
  tmpMatrix.compose(tmpPos.set(...s.center), tmpQuat, tmpScale);
  g.applyMatrix4(tmpMatrix);
  return g;
}

/** Merged geometry of all solids, for the BVH. Normals and UVs dropped: collision needs positions only. */
export function colliderGeometry(solids: readonly SolidDef[]): BufferGeometry {
  const parts = solids.map((s) => {
    const g = solidGeometry(s);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('collider merge failed');
  return merged;
}

/** Bounding-sphere radius of a box solid (its half diagonal). */
export function boundRadius(s: { size: Vec3 }): number {
  return Math.hypot(s.size[0], s.size[1], s.size[2]) / 2;
}

/** Marks every vertex of a box with its wake group (D60): `aWakeGroup`, 0 = none. */
export function tagWakeGroup(g: BufferGeometry, group: number): BufferGeometry {
  const n = g.getAttribute('position').count;
  g.setAttribute('aWakeGroup', new Float32BufferAttribute(new Float32Array(n).fill(group), 1));
  return g;
}

/** Merged render geometry per material; `wakeGroup` tags each box for the wake (D60). */
export function renderGeometries(
  solids: readonly SolidDef[],
  wakeGroup: (s: SolidDef) => number = () => 0,
): Map<SolidMaterial, BufferGeometry> {
  const groups = new Map<SolidMaterial, BufferGeometry[]>();
  for (const s of solids) {
    const list = groups.get(s.material) ?? [];
    list.push(tagWakeGroup(solidGeometry(s), wakeGroup(s)));
    groups.set(s.material, list);
  }
  const out = new Map<SolidMaterial, BufferGeometry>();
  for (const [material, parts] of groups) {
    const merged = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    if (merged) out.set(material, merged);
  }
  return out;
}
