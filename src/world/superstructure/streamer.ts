import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, TorusGeometry, Vector3 } from 'three';
import type { FloatingOrigin } from '../../core/floatingOrigin';
import { tuning } from '../../tuning';
import { CollisionWorld } from '../collision';
import type { CapsuleContact, RayHit } from '../collision';
import type { Collider } from '../platforms';
import { cellKey, generateCell } from './cellGen';
import type { CellContent, GenContext, Prim, Tier } from './cellGen';

/**
 * Streams the superstructure (M1.5, D94): generated cell content, cached and upgraded tier by tier
 * as the visuals ask for it, and collision for the cells around the wanderer. Collision is built
 * ahead (a few cells per step, nearest first) and dropped behind; a query that reaches a cell
 * without collision builds it on the spot, so nothing is ever passed through.
 *
 * Each cell's collision is stored relative to the cell's corner, so precision holds however far the
 * wanderer travels; queries convert through the floating origin.
 */

interface CollisionCell {
  i: number;
  j: number;
  k: number;
  /** null: nothing in the cell collides. */
  world: CollisionWorld | null;
  anchor: { position: Vector3 };
  /** Absolute bounds of the collision geometry. */
  min: Vector3;
  max: Vector3;
}

const BOX = new BoxGeometry(1, 1, 1);
const CYLINDER = new CylinderGeometry(0.5, 0.5, 1, tuning.superstructure.tank.segments, 1);
const TORUS = new TorusGeometry(1, tuning.superstructure.ring.tube, tuning.superstructure.ring.segments[1], tuning.superstructure.ring.segments[0]);

/** Collision triangles for one cell's colliding prims, relative to the cell's corner. */
export function cellCollisionGeometry(content: CellContent, cornerX: number, cornerY: number, cornerZ: number): BufferGeometry | null {
  const parts: Array<{ prim: Prim; template: BufferGeometry }> = [];
  let vertices = 0;
  let indices = 0;
  for (const p of content.prims) {
    if (!p.collide) continue;
    const template = p.kind === 'ring' ? TORUS : p.kind === 'tank' ? CYLINDER : BOX;
    parts.push({ prim: p, template });
    vertices += template.attributes.position!.count;
    indices += template.index!.count;
  }
  if (!parts.length) return null;
  const position = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  let v = 0;
  let n = 0;
  const tmp = new Vector3();
  for (const { prim: p, template } of parts) {
    const src = template.attributes.position!.array as Float32Array;
    const idx = template.index!.array;
    const base = v;
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    for (let q = 0; q < src.length; q += 3) {
      let x = src[q]!;
      let y = src[q + 1]!;
      let z = src[q + 2]!;
      if (p.kind === 'ring') {
        // Torus template lies in xy (axis z): scale by radius, then turn to the ring's axis.
        tmp.set(x * p.sx, y * p.sx, z * p.sx);
        if (p.axis === 1) tmp.set(tmp.x, tmp.z, tmp.y);
        else if (p.axis === 0) tmp.set(tmp.z, tmp.y, tmp.x);
      } else if (p.kind === 'tank') {
        // Cylinder template stands along y: diameter sx, length sy.
        tmp.set(x * p.sx, y * p.sy, z * p.sx);
        if (p.axis === 0) tmp.set(tmp.y, tmp.x, tmp.z);
        else if (p.axis === 2) tmp.set(tmp.x, tmp.z, tmp.y);
      } else {
        x *= p.sx;
        y *= p.sy;
        z *= p.sz;
        tmp.set(x * c + z * s, y, -x * s + z * c);
      }
      position[v * 3] = tmp.x + p.x - cornerX;
      position[v * 3 + 1] = tmp.y + p.y - cornerY;
      position[v * 3 + 2] = tmp.z + p.z - cornerZ;
      v++;
    }
    // Swapping two axes mirrors the shape: flip the winding so normals still face out.
    const mirrored = (p.kind === 'ring' || p.kind === 'tank') && p.axis !== (p.kind === 'ring' ? 2 : 1);
    for (let q = 0; q < idx.length; q += 3) {
      index[n++] = base + idx[q]!;
      index[n++] = base + (mirrored ? idx[q + 2]! : idx[q + 1]!);
      index[n++] = base + (mirrored ? idx[q + 1]! : idx[q + 2]!);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

export class CellStreamer implements Collider {
  /** Generated content by cell key (the visuals evict what they no longer draw). */
  readonly content = new Map<string, CellContent>();
  private readonly cells = new Map<string, CollisionCell>();
  private readonly abs = new Vector3();
  private readonly box = { min: new Vector3(), max: new Vector3() };
  /** Collision cells built (debug, tests). */
  builds = 0;

  constructor(
    readonly ctx: GenContext,
    private readonly origin: FloatingOrigin,
  ) {}

  get collisionCells(): number {
    return this.cells.size;
  }

  /** The cell's content, generated up to at least `tier`. */
  get(i: number, j: number, k: number, tier: Tier): CellContent {
    const key = cellKey(i, j, k);
    let c = this.content.get(key);
    if (!c || c.tier < tier) {
      c = generateCell(this.ctx, i, j, k, tier);
      this.content.set(key, c);
    }
    return c;
  }

  private collisionCell(i: number, j: number, k: number): CollisionCell {
    const key = cellKey(i, j, k);
    let cell = this.cells.get(key);
    if (cell) return cell;
    const C = tuning.superstructure.cellSize;
    const corner = new Vector3(i * C, j * C, k * C);
    const geometry = cellCollisionGeometry(this.get(i, j, k, 2), corner.x, corner.y, corner.z);
    const anchor = { position: new Vector3() };
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    if (geometry) {
      geometry.computeBoundingBox();
      min.copy(geometry.boundingBox!.min).add(corner);
      max.copy(geometry.boundingBox!.max).add(corner);
    }
    cell = { i, j, k, world: geometry ? new CollisionWorld(geometry, anchor) : null, anchor, min, max };
    this.cells.set(key, cell);
    this.builds++;
    return cell;
  }

  private place(cell: CollisionCell): void {
    const C = tuning.superstructure.cellSize;
    const o = this.origin.offset;
    cell.anchor.position.set(cell.i * C - o.x, cell.j * C - o.y, cell.k * C - o.z);
  }

  /**
   * Builds collision ahead around the wanderer (local position), at most `budget` cells, nearest
   * first, and drops cells far behind.
   */
  update(local: Vector3, budget = tuning.superstructure.collisionBudget): void {
    const t = tuning.superstructure;
    const C = t.cellSize;
    const a = this.origin.toAbsolute(local, this.abs);
    const reach = t.collisionRadius;
    const todo: Array<[number, number, number, number]> = [];
    for (let i = Math.floor((a.x - reach) / C); i <= Math.floor((a.x + reach) / C); i++)
      for (let j = Math.floor((a.y - reach) / C); j <= Math.floor((a.y + reach) / C); j++)
        for (let k = Math.floor((a.z - reach) / C); k <= Math.floor((a.z + reach) / C); k++) {
          if (this.cells.has(cellKey(i, j, k))) continue;
          const d = boxDistance(a, i * C, j * C, k * C, C);
          if (d <= reach) todo.push([d, i, j, k]);
        }
    todo.sort((x, y) => x[0] - y[0]);
    for (let q = 0; q < Math.min(budget, todo.length); q++) this.collisionCell(todo[q]![1], todo[q]![2], todo[q]![3]);
    for (const [key, cell] of this.cells) {
      if (boxDistance(a, cell.i * C, cell.j * C, cell.k * C, C) > t.collisionDrop) {
        cell.world?.bvh.geometry.dispose();
        this.cells.delete(key);
      }
    }
  }

  /** Builds collision for every cell within `radius` of an absolute point (long sightlines, tests). */
  buildAround(abs: Vector3, radius: number): void {
    const C = tuning.superstructure.cellSize;
    for (let i = Math.floor((abs.x - radius) / C); i <= Math.floor((abs.x + radius) / C); i++)
      for (let j = Math.floor((abs.y - radius) / C); j <= Math.floor((abs.y + radius) / C); j++)
        for (let k = Math.floor((abs.z - radius) / C); k <= Math.floor((abs.z + radius) / C); k++) this.collisionCell(i, j, k);
  }

  /** Cells (built now if need be) whose collision could touch an absolute box. */
  private forBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, build: boolean, visit: (c: CollisionCell) => void): void {
    const t = tuning.superstructure;
    const C = t.cellSize;
    const pad = t.overhang;
    for (let i = Math.floor((minX - pad) / C); i <= Math.floor((maxX + pad) / C); i++)
      for (let j = Math.floor((minY - pad) / C); j <= Math.floor((maxY + pad) / C); j++)
        for (let k = Math.floor((minZ - pad) / C); k <= Math.floor((maxZ + pad) / C); k++) {
          const cell = build ? this.collisionCell(i, j, k) : this.cells.get(cellKey(i, j, k));
          if (!cell?.world) continue;
          if (cell.max.x < minX || cell.min.x > maxX || cell.max.y < minY || cell.min.y > maxY || cell.max.z < minZ || cell.min.z > maxZ) continue;
          this.place(cell);
          visit(cell);
        }
  }

  resolveCapsule(feet: Vector3, radius: number, height: number, minGroundNormalY: number, out: CapsuleContact): void {
    const o = this.origin.offset;
    const b = this.box;
    b.min.set(feet.x + o.x - radius, feet.y + o.y, feet.z + o.z - radius);
    b.max.set(feet.x + o.x + radius, feet.y + o.y + height, feet.z + o.z + radius);
    this.forBox(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, true, (cell) => cell.world!.resolveCapsule(feet, radius, height, minGroundNormalY, out));
  }

  raycast(origin: Vector3, direction: Vector3, maxDistance: number, out: RayHit): RayHit | null {
    const o = this.origin.offset;
    const ax = origin.x + o.x;
    const ay = origin.y + o.y;
    const az = origin.z + o.z;
    const bx = ax + direction.x * maxDistance;
    const by = ay + direction.y * maxDistance;
    const bz = az + direction.z * maxDistance;
    let best: RayHit | null = null;
    // Short rays (camera, aim, rope) build what they need; long ones only see what is built.
    const build = maxDistance <= tuning.superstructure.cellSize;
    this.forBox(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), build, (cell) => {
      const hit = cell.world!.raycast(origin, direction, best ? best.distance : maxDistance, SCRATCH);
      if (hit && (!best || hit.distance < best.distance)) {
        best = out;
        out.distance = hit.distance;
        out.point.copy(hit.point);
        out.normal.copy(hit.normal);
      }
    });
    return best;
  }
}

const SCRATCH: RayHit = { distance: 0, point: new Vector3(), normal: new Vector3() };

/** Distance from an absolute point to the cube [x0, x0 + size] (and y, z). */
export function boxDistance(p: Vector3, x0: number, y0: number, z0: number, size: number): number {
  const dx = Math.max(x0 - p.x, 0, p.x - (x0 + size));
  const dy = Math.max(y0 - p.y, 0, p.y - (y0 + size));
  const dz = Math.max(z0 - p.z, 0, p.z - (z0 + size));
  return Math.hypot(dx, dy, dz);
}
