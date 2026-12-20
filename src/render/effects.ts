import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, PointsMaterial, Vector3 } from 'three';
import type { Scene } from 'three';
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
