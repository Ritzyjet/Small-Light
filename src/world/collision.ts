import { Box3, DoubleSide, Line3, Ray, Vector3 } from 'three';
import type { BufferGeometry, Object3D } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { ExtendedTriangle } from 'three-mesh-bvh';

/**
 * Static collision against one merged BVH (GDD 13: three-mesh-bvh for static queries).
 *
 * The geometry is in absolute coordinates. `anchor` is a scene object at the local position of
 * the absolute origin; the floating origin moves it, so local query points are converted to
 * BVH space by subtracting `anchor.position`.
 *
 * All solids are closed boxes with outward normals, so a capsule that has sunk behind a face is
 * pushed out along that face's normal rather than further through it.
 */

export interface CapsuleContact {
  /** Any push-out happened. */
  hit: boolean;
  /** Touched a surface no steeper than the slope limit. */
  grounded: boolean;
  /** Steepest-up (largest y) push normal among walkable contacts. */
  readonly groundNormal: Vector3;
  /** Sum of non-walkable push normals (walls, ceilings, steep slopes), normalized. */
  readonly wallNormal: Vector3;
  wallHit: boolean;
}

export function emptyContact(): CapsuleContact {
  return { hit: false, grounded: false, groundNormal: new Vector3(0, 1, 0), wallNormal: new Vector3(), wallHit: false };
}

export function resetContact(c: CapsuleContact): CapsuleContact {
  c.hit = false;
  c.grounded = false;
  c.groundNormal.set(0, 1, 0);
  c.wallNormal.set(0, 0, 0);
  c.wallHit = false;
  return c;
}

export interface RayHit {
  distance: number;
  /** Local position. */
  readonly point: Vector3;
  readonly normal: Vector3;
}

export class CollisionWorld {
  bvh: MeshBVH;
  private readonly segment = new Line3();
  private readonly box = new Box3();
  private readonly triPoint = new Vector3();
  private readonly capPoint = new Vector3();
  private readonly dir = new Vector3();
  private readonly normal = new Vector3();
  private readonly ray = new Ray();

  constructor(
    geometry: BufferGeometry,
    private readonly anchor: Pick<Object3D, 'position'>,
  ) {
    this.bvh = new MeshBVH(geometry);
  }

  /** Replaces the collision geometry (M3: a door panel stops blocking once it is open). */
  setGeometry(geometry: BufferGeometry): void {
    this.bvh.geometry.dispose();
    this.bvh = new MeshBVH(geometry);
  }

  /**
   * Pushes a vertical capsule out of geometry. `feet` (local) is the bottom of the capsule and is
   * updated in place. `minGroundNormalY` is cos(slope limit).
   */
  resolveCapsule(feet: Vector3, radius: number, height: number, minGroundNormalY: number, out: CapsuleContact): void {
    const a = this.anchor.position;
    const seg = this.segment;
    seg.start.set(feet.x - a.x, feet.y - a.y + radius, feet.z - a.z);
    seg.end.set(seg.start.x, seg.start.y + height - 2 * radius, seg.start.z);
    const startY = seg.start.y;
    const startX = seg.start.x;
    const startZ = seg.start.z;

    for (let iteration = 0; iteration < 3; iteration++) {
      let pushed = false;
      this.box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end).expandByScalar(radius);
      this.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(this.box),
        intersectsTriangle: (tri: ExtendedTriangle) => {
          const d = tri.closestPointToSegment(seg, this.triPoint, this.capPoint);
          if (d >= radius) return false;
          tri.getNormal(this.normal);
          this.dir.subVectors(this.capPoint, this.triPoint);
          let depth: number;
          if (d < 1e-6 || this.dir.dot(this.normal) < 0) {
            // Behind the face: push out along the face normal.
            this.dir.copy(this.normal);
            depth = radius + d;
          } else {
            this.dir.multiplyScalar(1 / d);
            depth = radius - d;
          }
          seg.start.addScaledVector(this.dir, depth);
          seg.end.addScaledVector(this.dir, depth);
          pushed = true;
          out.hit = true;
          if (this.dir.y >= minGroundNormalY) {
            if (!out.grounded || this.dir.y > out.groundNormal.y) out.groundNormal.copy(this.dir);
            out.grounded = true;
          } else {
            out.wallNormal.add(this.dir);
            out.wallHit = true;
          }
          return false;
        },
      });
      if (!pushed) break;
    }

    if (out.wallHit && out.wallNormal.lengthSq() > 0) out.wallNormal.normalize();
    feet.x += seg.start.x - startX;
    feet.y += seg.start.y - startY;
    feet.z += seg.start.z - startZ;
  }

  /** First hit along a ray from a local origin, or null. `direction` must be unit length. */
  raycast(origin: Vector3, direction: Vector3, maxDistance: number, out: RayHit): RayHit | null {
    const a = this.anchor.position;
    this.ray.origin.set(origin.x - a.x, origin.y - a.y, origin.z - a.z);
    this.ray.direction.copy(direction);
    const hit = this.bvh.raycastFirst(this.ray, DoubleSide, 0, maxDistance);
    if (!hit || hit.distance > maxDistance) return null;
    out.distance = hit.distance;
    out.point.copy(hit.point).add(a);
    if (hit.face) out.normal.copy(hit.face.normal);
    else out.normal.set(0, 1, 0);
    return out;
  }
}

export function emptyRayHit(): RayHit {
  return { distance: 0, point: new Vector3(), normal: new Vector3() };
}
