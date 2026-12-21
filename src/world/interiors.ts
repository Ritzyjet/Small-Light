import type { AirBoxDef, SolidDef, SolidMaterial, Vec3 } from './district';

/**
 * Interiors as boxes of air (M3). Each air box gets a closed shell of slabs (floor, ceiling and
 * four walls, `thickness` thick, overlapping at the corners), and then every air box is carved
 * out of every solid. Where two air boxes touch or overlap, the carving opens the way between
 * them: a corridor running into a room, a doorway through a wall, a shaft dropping out of a floor.
 * Pure and axis-aligned (rotated solids are left uncarved).
 */

const EPS = 1e-4;

interface Box {
  min: Vec3;
  max: Vec3;
}

function overlaps(a: Box, b: Box): boolean {
  for (let k = 0; k < 3; k++) if (a.min[k]! >= b.max[k]! - EPS || a.max[k]! <= b.min[k]! + EPS) return false;
  return true;
}

/** `s` minus `c`: up to six boxes covering what is left. */
export function subtractBox(s: Box, c: Box): Box[] {
  if (!overlaps(s, c)) return [s];
  const out: Box[] = [];
  const min: Vec3 = [...s.min];
  const max: Vec3 = [...s.max];
  for (let k = 0; k < 3; k++) {
    if (c.min[k]! > min[k]! + EPS) {
      const m: Vec3 = [...max];
      m[k] = c.min[k]!;
      out.push({ min: [...min], max: m });
      min[k] = c.min[k]!;
    }
    if (c.max[k]! < max[k]! - EPS) {
      const m: Vec3 = [...min];
      m[k] = c.max[k]!;
      out.push({ min: m, max: [...max] });
      max[k] = c.max[k]!;
    }
  }
  return out;
}

function toBox(s: SolidDef): Box {
  return {
    min: [s.center[0] - s.size[0] / 2, s.center[1] - s.size[1] / 2, s.center[2] - s.size[2] / 2],
    max: [s.center[0] + s.size[0] / 2, s.center[1] + s.size[1] / 2, s.center[2] + s.size[2] / 2],
  };
}

function toSolid(b: Box, material: SolidMaterial): SolidDef {
  return {
    center: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
    size: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]],
    material,
  };
}

const FACES = ['x-', 'x+', 'y-', 'y+', 'z-', 'z+'] as const;

/** The closed shell of one air box: six slabs, each overlapping its neighbors at the edges. */
function shell(a: AirBoxDef, thickness: number): Box[] {
  const out: Box[] = [];
  for (const face of FACES) {
    if (a.open?.includes(face)) continue;
    const k = face[0] === 'x' ? 0 : face[0] === 'y' ? 1 : 2;
    const plus = face[1] === '+';
    const min: Vec3 = [a.min[0] - thickness, a.min[1] - thickness, a.min[2] - thickness];
    const max: Vec3 = [a.max[0] + thickness, a.max[1] + thickness, a.max[2] + thickness];
    if (plus) min[k] = a.max[k]!;
    else max[k] = a.min[k]!;
    out.push({ min, max });
  }
  return out;
}

/**
 * Adds the shells of `air` to `solids`, then carves every air box out of every axis-aligned solid
 * not marked `keep`. `carveWith` (default: `air`) is every air box loaded, from any district.
 * Returns the new solid list. Tiny slivers (thinner than 1 mm) are dropped.
 */
export function carveInteriors(
  solids: readonly SolidDef[],
  air: readonly AirBoxDef[],
  thickness: number,
  carveWith: readonly AirBoxDef[] = air,
): SolidDef[] {
  if (carveWith.length === 0) return [...solids];
  const out: SolidDef[] = [];
  const carve = (start: Box, material: SolidMaterial) => {
    let pieces = [start];
    for (const a of carveWith) {
      const next: Box[] = [];
      for (const p of pieces) next.push(...subtractBox(p, a));
      pieces = next;
    }
    for (const p of pieces) {
      if (p.max[0] - p.min[0] > 1e-3 && p.max[1] - p.min[1] > 1e-3 && p.max[2] - p.min[2] > 1e-3) out.push(toSolid(p, material));
    }
  };
  for (const s of solids) {
    if (s.keep || (s.rotationDeg && s.rotationDeg.some((r) => r !== 0))) out.push(s);
    else carve(toBox(s), s.material);
  }
  for (const a of air) for (const b of shell(a, thickness)) carve(b, a.material ?? 'dark');
  return out;
}

/** Whether an absolute point lies inside any air box (tests, and lighting zones). */
export function inAir(air: readonly AirBoxDef[], p: Vec3): boolean {
  return air.some((a) => p[0] >= a.min[0] && p[0] <= a.max[0] && p[1] >= a.min[1] && p[1] <= a.max[1] && p[2] >= a.min[2] && p[2] <= a.max[2]);
}
