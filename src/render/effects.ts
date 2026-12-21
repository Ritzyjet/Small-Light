import { AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, Color, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Points, PointsMaterial, Quaternion, RingGeometry, Vector3 } from 'three';
import type { Camera, Scene } from 'three';
import type { Rng } from '../core/rng';
import { tuning } from '../tuning';

/** Full-screen fade used by the soft catch (GDD 4). A plain DOM layer: no text. */
export class ScreenFade {
  private readonly el: HTMLDivElement;
  private last = -1;

  constructor() {
    this.el = document.createElement('div');
    Object.assign(this.el.style, { position: 'fixed', inset: '0', background: '#05060a', opacity: '0', pointerEvents: 'none', zIndex: '5' });
    document.body.appendChild(this.el);
  }

  set(opacity: number): void {
    const o = Math.round(opacity * 1000) / 1000;
    if (o === this.last) return;
    this.last = o;
    this.el.style.opacity = String(o);
  }
}

/** The gust that sets the wanderer down after a catch: pale motes swirling out and up. */
export class Gust {
  private readonly points: Points;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly material: PointsMaterial;
  private age = Infinity;

  constructor(scene: Scene, rng: Rng) {
    const n = tuning.avatar.gustParticles;
    this.positions = new Float32Array(n * 3);
    this.velocities = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const s = rng.range(0.4, 1) * tuning.avatar.gustSpeed;
      this.velocities[i * 3] = Math.cos(a) * s;
      this.velocities[i * 3 + 1] = rng.range(0.5, 3);
      this.velocities[i * 3 + 2] = Math.sin(a) * s;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.material = new PointsMaterial({ color: 0xcfd8e8, size: 0.12, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
    this.points = new Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.userData.noRebase = true;
    this.points.visible = false;
    scene.add(this.points);
  }

  trigger(at: Vector3): void {
    this.age = 0;
    this.points.visible = true;
    const n = this.positions.length / 3;
    for (let i = 0; i < n; i++) {
      this.positions[i * 3] = at.x;
      this.positions[i * 3 + 1] = at.y + 0.3;
      this.positions[i * 3 + 2] = at.z;
    }
  }

  shift(s: Readonly<Vector3>): void {
    const n = this.positions.length / 3;
    const p = this.positions;
    for (let i = 0; i < n; i++) {
      p[i * 3] = p[i * 3]! - s.x;
      p[i * 3 + 1] = p[i * 3 + 1]! - s.y;
      p[i * 3 + 2] = p[i * 3 + 2]! - s.z;
    }
  }

  update(dt: number): void {
    if (this.age > tuning.avatar.gustDuration) {
      this.points.visible = false;
      return;
    }
    this.age += dt;
    const t = this.age / tuning.avatar.gustDuration;
    this.material.opacity = Math.sin(Math.PI * Math.min(1, t)) * 0.9;
    const n = this.positions.length / 3;
    const damp = Math.exp(-dt * 2.5);
    const p = this.positions;
    const v = this.velocities;
    for (let i = 0; i < n; i++) {
      v[i * 3] = v[i * 3]! * damp;
      v[i * 3 + 2] = v[i * 3 + 2]! * damp;
      p[i * 3] = p[i * 3]! + v[i * 3]! * dt;
      p[i * 3 + 1] = p[i * 3 + 1]! + v[i * 3 + 1]! * dt;
      p[i * 3 + 2] = p[i * 3 + 2]! + v[i * 3 + 2]! * dt;
    }
    this.points.geometry.attributes.position!.needsUpdate = true;
  }
}

/**
 * Speed streaks (playtest note 2): faint lines rushing past the camera at high speed.
 * Built in camera space and moved with the camera each frame, so never rebased.
 */
export class SpeedStreaks {
  private readonly lines: LineSegments;
  private readonly material: LineBasicMaterial;
  private readonly positions: Float32Array;
  private readonly seeds: Float32Array;

  constructor(scene: Scene, rng: Rng) {
    const s = tuning.streaks;
    this.positions = new Float32Array(s.count * 6);
    this.seeds = new Float32Array(s.count * 3);
    for (let i = 0; i < s.count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(s.radius[0], s.radius[1]);
      this.seeds[i * 3] = Math.cos(a) * r;
      this.seeds[i * 3 + 1] = Math.sin(a) * r;
      this.seeds[i * 3 + 2] = rng.range(0, s.depth);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.material = new LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false });
    this.lines = new LineSegments(geometry, this.material);
    this.lines.frustumCulled = false;
    this.lines.userData.noRebase = true;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  /** A near miss (T3): the streaks flare for `time` s as if `extra` m/s faster. */
  private flare = 0;
  private flareSpeed = 0;
  kick(extra: number, time: number): void {
    this.flare = time;
    this.flareSpeed = Math.max(extra, this.flare > 0 ? this.flareSpeed : 0);
  }

  /**
   * D161: the direction of travel through the air in camera space (unit, smoothed). The air, and the
   * streaks, flow the opposite way: diving streams them up past the glider, climbing down, banking
   * sideways. The wind's pan and filter follow it too.
   */
  readonly flow = new Vector3(0, 0, -1);
  private readonly flowTarget = new Vector3();
  private readonly invView = new Quaternion();
  private readonly axisU = new Vector3();
  private readonly axisW = new Vector3();

  /** `velocity` is the wanderer's world velocity; `bank` its bank (radians, + right). */
  update(dt: number, camera: Camera, rawSpeed: number, enabled: boolean, velocity: Vector3, bank: number): void {
    const s = tuning.streaks;
    this.updateFlow(dt, camera, velocity, bank);
    this.flare = Math.max(0, this.flare - dt);
    const speed = rawSpeed + (this.flare > 0 ? this.flareSpeed * Math.min(1, this.flare * 4) : 0);
    const t = enabled ? Math.min(1, Math.max(0, (speed - s.fromSpeed) / (s.fullSpeed - s.fromSpeed))) : 0;
    this.lines.visible = t > 0;
    if (t <= 0) return;
    this.material.opacity = s.opacity * t;
    this.lines.position.copy(camera.position);
    this.lines.quaternion.copy(camera.quaternion);
    const len = speed * s.lengthPerSpeed;
    // A tube of streaks around the line of travel through the camera: each starts `depth` ahead
    // along the travel direction and streams back past, its tail pointing the way it came from.
    const f = this.flow;
    const u = this.axisU.set(0, 1, 0).cross(f);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0).cross(f);
    u.normalize();
    const w = this.axisW.crossVectors(f, u);
    const p = this.positions;
    for (let i = 0; i < s.count; i++) {
      let d = this.seeds[i * 3 + 2]! + speed * dt;
      if (d > s.depth) d -= s.depth;
      this.seeds[i * 3 + 2] = d;
      const x = this.seeds[i * 3]!;
      const y = this.seeds[i * 3 + 1]!;
      const a = s.depth - d;
      const px = f.x * a + u.x * x + w.x * y;
      const py = f.y * a + u.y * x + w.y * y;
      const pz = f.z * a + u.z * x + w.z * y;
      p[i * 6] = px; p[i * 6 + 1] = py; p[i * 6 + 2] = pz;
      p[i * 6 + 3] = px + f.x * len; p[i * 6 + 4] = py + f.y * len; p[i * 6 + 5] = pz + f.z * len;
    }
    this.lines.geometry.attributes.position!.needsUpdate = true;
  }

  private updateFlow(dt: number, camera: Camera, velocity: Vector3, bank: number): void {
    const s = tuning.streaks;
    const speed = velocity.length();
    const target = this.flowTarget;
    if (speed < 0.5) {
      target.set(0, 0, -1);
    } else {
      target.copy(velocity).applyQuaternion(this.invView.copy(camera.quaternion).invert());
      target.x = target.x * s.crossFlowGain + bank * s.bankFlow * speed;
      target.y *= s.crossFlowGain;
      target.normalize();
    }
    this.flow.lerp(target, 1 - Math.exp(-s.flowResponse * dt));
    if (this.flow.lengthSq() < 1e-6) this.flow.copy(target);
    this.flow.normalize();
  }
}

/**
 * The aim mote (D47): where the rope would tie on, shown in the world, not on the screen. A small
 * warm ring and dot of hemp-colored light on the surface under the view's center, only while
 * something is in reach. It lies flat on that surface and keeps about the same size on screen
 * whatever the distance. No screen-space crosshair: the no-HUD rule holds.
 */
export class AimMote {
  private readonly group = new Group();
  private readonly material: MeshBasicMaterial;
  private readonly dotMaterial: MeshBasicMaterial;
  private opacity = 0;
  private readonly normalZ = new Vector3(0, 0, 1);
  private readonly tmp = new Vector3();
  private time = 0;

  constructor(scene: Scene) {
    const a = tuning.aim;
    const color = new Color(...a.color);
    // It is always the first surface along the view ray, so nothing solid stands in front of it except
    // the wanderer, who sits at the center of the view on foot: draw it over everything.
    this.material = new MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
    this.dotMaterial = this.material.clone();
    const ring = new Mesh(new RingGeometry(a.ringInner, 1, 32), this.material);
    const dot = new Mesh(new CircleGeometry(a.dotRadius, 16), this.dotMaterial);
    this.group.add(ring, dot);
    this.group.userData.noRebase = true;
    this.group.visible = false;
    this.group.renderOrder = 10;
    for (const c of this.group.children) c.renderOrder = 10;
    scene.add(this.group);
  }

  /** `point` and `normal` are local; null hides the mote (it fades out). */
  update(dt: number, camera: Camera, point: Vector3 | null, normal: Vector3 | null): void {
    const a = tuning.aim;
    this.time += dt;
    const target = point && a.enabled ? 1 : 0;
    this.opacity += (target - this.opacity) * (1 - Math.exp(-dt * a.fadeRate));
    if (point && normal) {
      this.group.position.copy(point).addScaledVector(normal, a.lift);
      this.group.quaternion.setFromUnitVectors(this.normalZ, normal);
      const dist = this.tmp.copy(camera.position).distanceTo(point);
      const pulse = 1 + Math.sin(this.time * Math.PI * 2 * a.pulseHz) * a.pulse;
      this.group.scale.setScalar(Math.max(a.minRadius, dist * a.angularSize) * pulse);
    }
    this.group.visible = this.opacity > 0.01;
    this.material.opacity = this.opacity * a.ringOpacity;
    this.dotMaterial.opacity = this.opacity * a.dotOpacity;
  }
}
