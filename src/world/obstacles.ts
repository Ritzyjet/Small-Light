import { Euler, MathUtils, Matrix4, Vector3 } from 'three';
import type { Rng } from '../core/rng';
import { tuning } from '../tuning';
import type { DistrictDef, FlightLineDef, ObstacleFieldDef, RailLoopDef, SolidDef, Vec3 } from './district';
import { RailLoop } from './train';

/**
 * Seeded obstacle field (playtest note 3): pillars, fins, weave clusters with cross-beams, hanging
 * cables, and flight lines marked by rings. Pure data in, solids out; the same seed always gives the
 * same field. Every generated obstacle keeps clear of the flight-line corridors, the updraft columns
 * and the rail loop, so the lift sources and the train stay usable.
 */

/** Coarse x/z polylines of each track, built once per track definition. */
const trackOutlines = new WeakMap<RailLoopDef, Float32Array>();
function trackOutline(r: RailLoopDef): Float32Array {
  let outline = trackOutlines.get(r);
  if (!outline) {
    const loop = new RailLoop(r);
    const n = Math.ceil(loop.length / tuning.chamber.trackOutlineSpacing);
    outline = new Float32Array((n + 1) * 2);
    const p = new Vector3();
    const t = new Vector3();
    for (let i = 0; i <= n; i++) {
      loop.sample((i / n) * loop.length, p, t);
      outline[i * 2] = p.x;
      outline[i * 2 + 1] = p.z;
    }
    trackOutlines.set(r, outline);
  }
  return outline;
}

/** Horizontal distance from (x, z) to the nearest track, or Infinity with no tracks. */
export function railDistance(def: DistrictDef, x: number, z: number): number {
  let best = Infinity;
  for (const r of def.rails) {
    const o = trackOutline(r);
    for (let i = 0; i + 3 < o.length; i += 2) {
      const ax = o[i]!;
      const az = o[i + 1]!;
      const abx = o[i + 2]! - ax;
      const abz = o[i + 3]! - az;
      const len2 = abx * abx + abz * abz;
      const t = len2 > 0 ? MathUtils.clamp(((x - ax) * abx + (z - az) * abz) / len2, 0, 1) : 0;
      best = Math.min(best, Math.hypot(x - (ax + abx * t), z - (az + abz * t)));
    }
  }
  return best;
}

/** Euler degrees (XYZ) for a box whose local x, y, z axes are the given unit vectors. */
export function basisToDeg(x: Vector3, y: Vector3, z: Vector3): Vec3 {
  basis.makeBasis(x, y, z);
  euler.setFromRotationMatrix(basis, 'XYZ');
  return [deg(euler.x), deg(euler.y), deg(euler.z)];
}

/** Horizontal distance from (x, z) to the nearest updraft column's edge (negative inside). */
export function updraftDistance(def: DistrictDef, x: number, z: number): number {
  let best = Infinity;
  for (const u of def.updrafts) best = Math.min(best, Math.hypot(x - u.base[0], z - u.base[2]) - u.radius);
  return best;
}

/** Horizontal distance from (x, z) to a flight line's path. */
export function lineDistance(line: FlightLineDef, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.path.length; i++) {
    const a = line.path[i]!;
    const b = line.path[i + 1]!;
    const abx = b[0] - a[0];
    const abz = b[2] - a[2];
    const len2 = abx * abx + abz * abz;
    const t = len2 > 0 ? MathUtils.clamp(((x - a[0]) * abx + (z - a[2]) * abz) / len2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - (a[0] + abx * t), z - (a[2] + abz * t)));
  }
  return best;
}

/** Point and unit direction at distance `d` along a line's path. */
export function samplePath(line: FlightLineDef, d: number, pos: Vector3, dir: Vector3): void {
  let left = d;
  for (let i = 0; i + 1 < line.path.length; i++) {
    const a = new Vector3(...line.path[i]!);
    const b = new Vector3(...line.path[i + 1]!);
    const len = a.distanceTo(b);
    if (left <= len || i + 2 === line.path.length) {
      dir.subVectors(b, a).normalize();
      pos.copy(a).addScaledVector(dir, Math.min(left, len));
      return;
    }
    left -= len;
  }
}

export function pathLength(line: FlightLineDef): number {
  let total = 0;
  for (let i = 0; i + 1 < line.path.length; i++) total += new Vector3(...line.path[i]!).distanceTo(new Vector3(...line.path[i + 1]!));
  return total;
}

const basis = new Matrix4();
const euler = new Euler();
const deg = (r: number) => MathUtils.radToDeg(r);

/** A ring of box segments facing `dir`, centered at `c`. */
export function ringSolids(c: Vector3, dir: Vector3, radius: number, tube: number): SolidDef[] {
  const t = tuning.chamber;
  const up = new Vector3(0, 1, 0);
  const right = new Vector3().crossVectors(dir, up);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up2 = new Vector3().crossVectors(right, dir).normalize();
  const out: SolidDef[] = [];
  const n = t.ringSegments;
  const len = ((2 * Math.PI * radius) / n) * t.ringSegmentOverlap;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const radial = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(up2, Math.sin(a));
    const tangent = right.clone().multiplyScalar(-Math.sin(a)).addScaledVector(up2, Math.cos(a));
    const third = new Vector3().crossVectors(tangent, radial);
    basis.makeBasis(tangent, radial, third);
    euler.setFromRotationMatrix(basis, 'XYZ');
    const p = c.clone().addScaledVector(radial, radius);
    out.push({ center: [p.x, p.y, p.z], size: [len, tube, tube], rotationDeg: [deg(euler.x), deg(euler.y), deg(euler.z)], material: 'beacon' });
  }
  return out;
}

/** A horizontal beam between two points at height y. */
function beamSolid(a: Vec3, b: Vec3, y: number, thickness: number): SolidDef {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  return {
    center: [(a[0] + b[0]) / 2, y, (a[2] + b[2]) / 2],
    size: [thickness, thickness, Math.hypot(dx, dz)],
    rotationDeg: [0, deg(Math.atan2(dx, dz)), 0],
    material: 'metal',
  };
}

interface Footprint {
  x: number;
  z: number;
  r: number;
}

export function generateObstacles(def: DistrictDef, field: ObstacleFieldDef, rng: Rng): SolidDef[] {
  const t = tuning.chamber;
  const out: SolidDef[] = [];
  const placed: Footprint[] = [];
  const base = field.min[1];
  const ceiling = field.max[1];

  /** Clear of everything that must stay usable, and of other obstacles by `gap`. */
  const free = (x: number, z: number, r: number, gap: number, ownLine?: FlightLineDef): boolean => {
    if (x - r < field.min[0] || x + r > field.max[0] || z - r < field.min[2] || z + r > field.max[2]) return false;
    if (railDistance(def, x, z) < r + field.railClearance) return false;
    if (updraftDistance(def, x, z) < r + field.updraftClearance) return false;
    for (const [kx, kz, kr] of field.keepClear ?? []) if (Math.hypot(x - kx, z - kz) < r + kr) return false;
    for (const line of field.lines) {
      if (lineDistance(line, x, z) < line.clearance + r - (line === ownLine ? t.flankTolerance : 0)) return false;
    }
    for (const p of placed) if (Math.hypot(x - p.x, z - p.z) < r + p.r + gap) return false;
    return true;
  };
  const column = (x: number, z: number, w: number, d: number, top: number, material: SolidDef['material']): SolidDef => ({
    center: [x, (base + top) / 2, z],
    size: [w, top - base, d],
    material,
  });

  // Flight lines first: rings, then the flanks that make tight lines tight.
  const lineRng = rng.fork('lines');
  const pos = new Vector3();
  const dir = new Vector3();
  for (const line of field.lines) {
    const length = pathLength(line);
    for (let d = line.ringSpacing / 2; d < length; d += line.ringSpacing) {
      samplePath(line, d, pos, dir);
      if (pos.y - line.ringRadius < t.ringFloorClearance) continue;
      if (updraftDistance(def, pos.x, pos.z) < line.ringRadius) continue;
      if (railDistance(def, pos.x, pos.z) < line.ringRadius + field.railClearance) continue;
      out.push(...ringSolids(pos, dir, line.ringRadius, line.ringTube));
    }
    if (!line.flank) continue;
    const right = new Vector3();
    let side = 1;
    for (let d = line.flank.spacing / 2; d < length; d += line.flank.spacing) {
      samplePath(line, d, pos, dir);
      right.set(-dir.z, 0, dir.x).normalize();
      const sides = line.flank.kind === 'cables' ? [1, -1] : [side];
      side = -side;
      for (const s of sides) {
        const w = lineRng.range(line.flank.width[0], line.flank.width[1]);
        const off = line.clearance + w / 2 + lineRng.range(0, t.flankJitter);
        const x = pos.x + right.x * off * s;
        const z = pos.z + right.z * off * s;
        if (!free(x, z, w / 2, t.flankGap, line)) continue;
        placed.push({ x, z, r: w / 2 });
        if (line.flank.kind === 'pillars') {
          out.push(column(x, z, w, w, pos.y + lineRng.range(t.flankPillarRise[0], t.flankPillarRise[1]), 'metal'));
        } else {
          const bottom = Math.max(t.ringFloorClearance, pos.y - lineRng.range(t.flankCableBelow[0], t.flankCableBelow[1]));
          out.push({ center: [x, (bottom + ceiling) / 2, z], size: [w, ceiling - bottom, w], material: 'metal' });
        }
      }
    }
  }

  const tries = t.placementAttempts;
  const randomXZ = (r: Rng): [number, number] => [r.range(field.min[0], field.max[0]), r.range(field.min[2], field.max[2])];

  // D53: big landforms first, so they get room. Mesas: stepped plateaus from the floor.
  const mesaRng = rng.fork('mesas');
  const ms = field.mesas;
  for (let k = 0, attempts = 0; ms && k < ms.count && attempts < ms.count * tries; attempts++) {
    const [x, z] = randomXZ(mesaRng);
    const w = mesaRng.range(ms.width[0], ms.width[1]);
    const d = mesaRng.range(ms.width[0], ms.width[1]);
    const r = Math.hypot(w, d) / 2;
    if (!free(x, z, r, t.looseGap)) continue;
    placed.push({ x, z, r });
    k++;
    const tiers = mesaRng.int(ms.tiers[0], ms.tiers[1]);
    let top = mesaRng.range(ms.height[0], ms.height[1]) / tiers;
    let bottom = base;
    let cx = x;
    let cz = z;
    let tw = w;
    let td = d;
    const material = mesaRng.chance(0.5) ? 'rock' : 'dark';
    for (let i = 0; i < tiers; i++) {
      out.push({ center: [cx, (bottom + top) / 2, cz], size: [tw, top - bottom, td], material });
      // The next tier: smaller, shifted within this one, a bit shorter.
      const shrink = mesaRng.range(t.mesaShrink[0], t.mesaShrink[1]);
      const nw = tw * shrink;
      const nd = td * shrink;
      cx += mesaRng.range(-(tw - nw) / 2, (tw - nw) / 2);
      cz += mesaRng.range(-(td - nd) / 2, (td - nd) / 2);
      tw = nw;
      td = nd;
      bottom = top;
      top += mesaRng.range(ms.height[0], ms.height[1]) / tiers * t.mesaTierHeight;
    }
  }

  // Floating islands, some with a block standing on them.
  const islandRng = rng.fork('islands');
  const is = field.islands;
  for (let k = 0, attempts = 0; is && k < is.count && attempts < is.count * tries; attempts++) {
    const [x, z] = randomXZ(islandRng);
    const w = islandRng.range(is.width[0], is.width[1]);
    const d = islandRng.range(is.width[0], is.width[1]);
    const r = Math.hypot(w, d) / 2;
    if (!free(x, z, r, t.looseGap)) continue;
    placed.push({ x, z, r });
    k++;
    const thick = islandRng.range(is.thickness[0], is.thickness[1]);
    const y = islandRng.range(is.altitude[0], is.altitude[1]);
    out.push({ center: [x, y, z], size: [w, thick, d], rotationDeg: [0, islandRng.range(0, 90), 0], material: 'rock' });
    if (islandRng.chance(t.islandTowerChance)) {
      const tw = w * islandRng.range(0.2, 0.45);
      const th = islandRng.range(t.islandTowerHeight[0], t.islandTowerHeight[1]);
      out.push({ center: [x, y + thick / 2 + th / 2, z], size: [tw, th, tw], material: 'dark' });
    }
  }

  // Blocks hanging out of the fog above.
  const hangRng = rng.fork('hanging');
  const hg = field.hanging;
  for (let k = 0, attempts = 0; hg && k < hg.count && attempts < hg.count * tries; attempts++) {
    const [x, z] = randomXZ(hangRng);
    const w = hangRng.range(hg.width[0], hg.width[1]);
    const d = hangRng.range(hg.width[0], hg.width[1]);
    const r = Math.hypot(w, d) / 2;
    if (!free(x, z, r, t.looseGap)) continue;
    placed.push({ x, z, r });
    k++;
    const bottom = hangRng.range(hg.bottom[0], hg.bottom[1]);
    out.push({ center: [x, (bottom + ceiling) / 2, z], size: [w, ceiling - bottom, d], material: hangRng.chance(0.5) ? 'dark' : 'metal' });
  }

  // Weave clusters: dense pillars joined by beams at varied heights.
  const clusterRng = rng.fork('clusters');
  const c = field.clusters;
  for (let k = 0, attempts = 0; k < c.count && attempts < c.count * tries; attempts++) {
    const [cx, cz] = randomXZ(clusterRng);
    if (!free(cx, cz, c.radius, 0)) continue;
    k++;
    const members: Array<{ at: Vec3; top: number }> = [];
    const want = clusterRng.int(c.pillars[0], c.pillars[1]);
    for (let i = 0, a = 0; i < want && a < want * tries; a++) {
      const ang = clusterRng.range(0, Math.PI * 2);
      const rad = Math.sqrt(clusterRng.next()) * c.radius;
      const x = cx + Math.cos(ang) * rad;
      const z = cz + Math.sin(ang) * rad;
      const w = clusterRng.range(c.width[0], c.width[1]);
      if (!free(x, z, w / 2, c.minGap)) continue;
      placed.push({ x, z, r: w / 2 });
      const top = clusterRng.range(c.height[0], c.height[1]);
      out.push(column(x, z, w, w, top, clusterRng.chance(0.5) ? 'dark' : 'metal'));
      members.push({ at: [x, 0, z], top });
      i++;
    }
    for (let i = 0; i + 1 < members.length; i++) {
      if (!clusterRng.chance(c.beamChance)) continue;
      const m0 = members[i]!;
      const m1 = members[i + 1]!;
      const y = clusterRng.range(t.beamMinHeight, Math.max(t.beamMinHeight, Math.min(m0.top, m1.top) - c.beamThickness));
      out.push(beamSolid(m0.at, m1.at, y, c.beamThickness));
    }
  }

  // Tall lone pillars at varied spacing.
  const pillarRng = rng.fork('pillars');
  const p = field.pillars;
  for (let k = 0, attempts = 0; k < p.count && attempts < p.count * tries; attempts++) {
    const [x, z] = randomXZ(pillarRng);
    const w = pillarRng.range(p.width[0], p.width[1]);
    const d = pillarRng.range(p.width[0], p.width[1]);
    if (!free(x, z, Math.hypot(w, d) / 2, t.looseGap)) continue;
    placed.push({ x, z, r: Math.hypot(w, d) / 2 });
    out.push(column(x, z, w, d, pillarRng.range(p.height[0], p.height[1]), pillarRng.chance(0.5) ? 'dark' : 'rock'));
    k++;
  }

  // Free-standing ribs (fins) at random yaw.
  const finRng = rng.fork('fins');
  const f = field.fins;
  for (let k = 0, attempts = 0; k < f.count && attempts < f.count * tries; attempts++) {
    const [x, z] = randomXZ(finRng);
    const len = finRng.range(f.length[0], f.length[1]);
    if (!free(x, z, len / 2, t.looseGap)) continue;
    placed.push({ x, z, r: len / 2 });
    const top = finRng.range(f.height[0], f.height[1]);
    out.push({ ...column(x, z, f.thickness, len, top, 'dark'), rotationDeg: [0, finRng.range(0, 180), 0] });
    k++;
  }

  // Cables hanging out of the fog.
  const cableRng = rng.fork('cables');
  const cb = field.cables;
  for (let k = 0, attempts = 0; k < cb.count && attempts < cb.count * tries; attempts++) {
    const [x, z] = randomXZ(cableRng);
    if (!free(x, z, cb.thickness / 2, t.looseGap / 2)) continue;
    placed.push({ x, z, r: cb.thickness / 2 });
    const bottom = cableRng.range(cb.bottom[0], cb.bottom[1]);
    out.push({ center: [x, (bottom + ceiling) / 2, z], size: [cb.thickness, ceiling - bottom, cb.thickness], material: 'metal' });
    k++;
  }

  return out;
}
