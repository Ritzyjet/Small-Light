import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import type { BufferGeometry, Material, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { applyRim } from '../render/lighting';
import { tuning } from '../tuning';
import type { Traffic, VehicleType } from './traffic';
import { VEHICLE_TYPES } from './traffic';

/**
 * Draws the traffic (T3; trials doc: level of detail is mandatory). Within `streakFrom` m a vehicle is
 * its body (one instanced mesh per type) and its lights (one instanced mesh for every vehicle's
 * headlights, tail lights and window strips); beyond, to `drawRange`, a light streak (one more
 * instanced mesh), white when it comes toward the camera and red when it goes away. At most
 * `maxDrawn` vehicles in all, nearest first. Six draw calls however many vehicles there are.
 */

/** An instanced mesh whose instances are rewritten every frame (local coordinates, no rebase). */
export function dynamicMesh(geometry: BufferGeometry, material: Material, capacity: number, name: string): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.instanceColor.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.userData.noRebase = true;
  mesh.name = name;
  return mesh;
}

/** Writes a box oriented along `f` (unit, forward) with world up kept, scaled (sx, sy, sz), at p + offset (right, up, forward). */
export function writeOriented(m: Float32Array, slot: number, p: Vector3, f: Vector3, sx: number, sy: number, sz: number, ox = 0, oy = 0, oz = 0): void {
  // right = up × f (flattened), up' = f × right.
  let rx = f.z;
  let rz = -f.x;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = f.y * rz;
  const uy = f.z * rx - f.x * rz;
  const uz = -f.y * rx;
  const o = slot * 16;
  m[o] = rx * sx;
  m[o + 1] = 0;
  m[o + 2] = rz * sx;
  m[o + 3] = 0;
  m[o + 4] = ux * sy;
  m[o + 5] = uy * sy;
  m[o + 6] = uz * sy;
  m[o + 7] = 0;
  m[o + 8] = f.x * sz;
  m[o + 9] = f.y * sz;
  m[o + 10] = f.z * sz;
  m[o + 11] = 0;
  m[o + 12] = p.x + rx * ox + ux * oy + f.x * oz;
  m[o + 13] = p.y + uy * oy + f.y * oz;
  m[o + 14] = p.z + rz * ox + uz * oy + f.z * oz;
  m[o + 15] = 1;
}

const rgb = (hex: number, k: number): [number, number, number] => [(((hex >> 16) & 255) / 255) * k, (((hex >> 8) & 255) / 255) * k, ((hex & 255) / 255) * k];

/** A type's body in meters, nose toward +z. */
function bodyGeometry(type: VehicleType): BufferGeometry {
  const [w, h, l] = tuning.trials.living.traffic.types[type].size;
  const parts: BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => parts.push(new BoxGeometry(sx, sy, sz).translate(x, y, z));
  if (type === 'pod') {
    box(w, h * 0.6, l, 0, -h * 0.2, 0);
    box(w * 0.78, h * 0.4, l * 0.5, 0, h * 0.3, -l * 0.08);
  } else if (type === 'bus') {
    box(w, h, l, 0, 0, 0);
    box(w * 0.5, h * 0.15, l * 0.7, 0, h * 0.57, 0);
  } else if (type === 'cargo') {
    box(w * 0.9, h, 6, 0, 0, l / 2 - 3);
    box(w * 0.3, h * 0.3, l - 6, 0, -h * 0.25, -3);
    for (let k = 0; k < 3; k++) box(w, h * 0.95, (l - 9) / 3 - 1.2, 0, 0, l / 2 - 7.5 - ((l - 9) / 3) * (k + 0.5));
  } else {
    box(w * 0.5, h, w * 0.5, 0, 0, 0);
    for (const [x, z] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      parts.push(new CylinderGeometry(w * 0.22, w * 0.22, h * 0.2, 10).translate((x * w) / 3, h * 0.35, (z * w) / 3));
      box(w * 0.36, h * 0.2, h * 0.2, (x * w) / 6, h * 0.25, (z * w) / 6);
    }
  }
  for (const p of parts) {
    p.deleteAttribute('uv');
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!;
}

export class TrafficVisuals {
  private readonly bodies: Record<VehicleType, InstancedMesh>;
  private readonly lights: InstancedMesh;
  private readonly streaks: InstancedMesh;
  private readonly dist: Float32Array;
  private readonly sorted: Float32Array;
  private readonly pos = new Vector3();
  private readonly dir = new Vector3();
  private readonly cam = new Vector3();
  private readonly head: [number, number, number];
  private readonly tail: [number, number, number];
  private readonly window: [number, number, number];
  private readonly oncoming: [number, number, number];
  private readonly away: [number, number, number];
  /** Drawn last frame: bodies, streaks (debug, bench and tests). */
  drawnNear = 0;
  drawnFar = 0;

  constructor(
    scene: Scene,
    private readonly traffic: Traffic,
    private readonly origin: FloatingOrigin,
  ) {
    const t = tuning.trials.living.traffic;
    const cap = t.maxDrawn;
    const body = applyRim(new MeshStandardMaterial({ color: t.bodyColor, roughness: 0.45, metalness: 0.6 }));
    this.bodies = Object.fromEntries(VEHICLE_TYPES.map((type) => [type, dynamicMesh(bodyGeometry(type), body, cap, `traffic:${type}`)])) as Record<VehicleType, InstancedMesh>;
    for (const m of Object.values(this.bodies)) {
      // Bodies take no instance color: drop it so the shader doesn't multiply by black.
      m.instanceColor = null;
      scene.add(m);
    }
    const lightGeo = new BoxGeometry(1, 1, 1).deleteAttribute('uv').deleteAttribute('normal');
    this.lights = dynamicMesh(lightGeo, new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), cap * 3, 'traffic:lights');
    scene.add(this.lights);
    this.streaks = dynamicMesh(
      lightGeo.clone(),
      new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, blending: AdditiveBlending, depthWrite: false }),
      cap,
      'traffic:streaks',
    );
    this.streaks.renderOrder = 2;
    scene.add(this.streaks);
    this.dist = new Float32Array(traffic.vehicles.length);
    this.sorted = new Float32Array(traffic.vehicles.length);
    this.head = rgb(t.headColor, t.lightGlow);
    this.tail = rgb(t.tailColor, t.lightGlow);
    this.window = rgb(t.windowColor, t.windowGlow);
    this.oncoming = rgb(t.headColor, t.streakGlow);
    this.away = rgb(t.tailColor, t.streakGlow);
  }

  /** Per frame, at the traffic's time plus `ahead` s (render interpolation). */
  update(cameraLocal: Vector3, ahead: number): void {
    const t = tuning.trials.living.traffic;
    const time = this.traffic.time + ahead;
    const vs = this.traffic.vehicles;
    const o = this.origin.offset;
    this.cam.copy(cameraLocal).add(o);
    // Distances first, so the budget goes to the nearest.
    let inRange = 0;
    for (let q = 0; q < vs.length; q++) {
      vs[q]!.poseAt(time, this.pos, this.dir);
      const d = this.pos.distanceTo(this.cam);
      this.dist[q] = d;
      if (d <= t.drawRange) this.sorted[inRange++] = d;
    }
    let limit = t.drawRange;
    if (inRange > t.maxDrawn) {
      const view = this.sorted.subarray(0, inRange).sort();
      limit = view[t.maxDrawn - 1]!;
    }
    const counts: Record<VehicleType, number> = { pod: 0, bus: 0, cargo: 0, drone: 0 };
    const lm = this.lights.instanceMatrix.array as Float32Array;
    const lc = this.lights.instanceColor!.array as Float32Array;
    const sm = this.streaks.instanceMatrix.array as Float32Array;
    const sc = this.streaks.instanceColor!.array as Float32Array;
    let nl = 0;
    let ns = 0;
    let near = 0;
    let drawn = 0;
    const setColor = (c: Float32Array, slot: number, col: readonly number[]) => {
      c[slot * 3] = col[0]!;
      c[slot * 3 + 1] = col[1]!;
      c[slot * 3 + 2] = col[2]!;
    };
    for (let q = 0; q < vs.length; q++) {
      const d = this.dist[q]!;
      if (d > limit || drawn >= t.maxDrawn) continue;
      drawn++;
      const v = vs[q]!;
      v.poseAt(time, this.pos, this.dir);
      this.pos.sub(o);
      const [w, h, l] = v.size;
      if (d <= t.streakFrom) {
        near++;
        const mesh = this.bodies[v.type];
        writeOriented(mesh.instanceMatrix.array as Float32Array, counts[v.type]++, this.pos, this.dir, 1, 1, 1);
        const spread = t.types[v.type].lights;
        writeOriented(lm, nl, this.pos, this.dir, w * spread, Math.max(0.3, h * 0.14), 0.25, 0, -h * 0.15, l / 2 + 0.1);
        setColor(lc, nl++, this.head);
        writeOriented(lm, nl, this.pos, this.dir, w * spread, Math.max(0.3, h * 0.14), 0.25, 0, -h * 0.15, -l / 2 - 0.1);
        setColor(lc, nl++, this.tail);
        if (v.type === 'pod' || v.type === 'bus') {
          writeOriented(lm, nl, this.pos, this.dir, w + 0.08, h * 0.16, l * 0.62, 0, h * 0.12, 0);
          setColor(lc, nl++, this.window);
        }
      } else {
        const len = Math.max(l, v.lane.def.speed * t.streakSeconds);
        writeOriented(sm, ns, this.pos, this.dir, t.streakWidth, t.streakWidth, len);
        // Coming toward the camera shows headlights; going away, tail lights.
        const toward = (this.cam.x - this.pos.x - o.x) * this.dir.x + (this.cam.y - this.pos.y - o.y) * this.dir.y + (this.cam.z - this.pos.z - o.z) * this.dir.z > 0;
        setColor(sc, ns++, toward ? this.oncoming : this.away);
      }
    }
    for (const type of VEHICLE_TYPES) {
      const m = this.bodies[type];
      m.count = counts[type];
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
    }
    this.lights.count = nl;
    this.lights.visible = nl > 0;
    this.lights.instanceMatrix.needsUpdate = true;
    this.lights.instanceColor!.needsUpdate = true;
    this.streaks.count = ns;
    this.streaks.visible = ns > 0;
    this.streaks.instanceMatrix.needsUpdate = true;
    this.streaks.instanceColor!.needsUpdate = true;
    this.drawnNear = near;
    this.drawnFar = ns;
  }

  /** Vehicles drawn last frame (bodies and streaks). */
  get drawn(): number {
    return this.drawnNear + this.drawnFar;
  }
}
