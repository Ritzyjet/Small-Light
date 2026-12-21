import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import type { PerspectiveCamera, Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { LiveRing } from '../trials/rings';
import { tuning } from '../tuning';

/**
 * Glide Trials debug views (trials doc, Debug panel additions; D124, D141): ring IDs as labels over
 * the rings near the camera, and each ring's approach cones as wireframes, the same cones the
 * placement tests keep clear (radius R at the ring, `coneWidth` / 2 × R at `coneLength` each side;
 * `tightConeLength` for tight rings).
 */
export class RingDebug {
  showIds = false;
  showCones = false;
  private readonly labels: HTMLDivElement[] = [];
  private readonly root: HTMLDivElement;
  private readonly cones: LineSegments;
  private readonly positions: Float32Array;
  private readonly v = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly u = new Vector3();
  private readonly w = new Vector3();

  constructor(
    scene: Scene,
    private readonly rings: readonly LiveRing[],
    private readonly origin: FloatingOrigin,
  ) {
    const d = tuning.trials.debug;
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:7;font:11px ui-monospace,Menlo,monospace;color:#fff';
    document.body.appendChild(this.root);
    // Per cone: `rings` circles of `segments` lines, plus `generators` lines along it, both sides.
    const perSide = d.coneCircles * d.coneSegments + d.coneGenerators;
    this.positions = new Float32Array(d.maxCones * perSide * 2 * 2 * 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.cones = new LineSegments(geometry, new LineBasicMaterial({ color: d.coneColor, transparent: true, opacity: 0.7, depthTest: false }));
    this.cones.frustumCulled = false;
    this.cones.userData.noRebase = true;
    this.cones.renderOrder = 10;
    this.cones.name = 'debug:ring-cones';
    this.cones.visible = false;
    scene.add(this.cones);
  }

  /** Per rendered frame. */
  update(camera: PerspectiveCamera): void {
    const d = tuning.trials.debug;
    const o = this.origin.offset;
    const cam = this.v.copy(camera.position).add(o);
    const near = this.rings
      .map((r) => ({ r, dist: cam.distanceTo(r.center) }))
      .sort((x, y) => x.dist - y.dist);

    // Ring IDs.
    let shown = 0;
    if (this.showIds) {
      for (const { r, dist } of near) {
        if (shown >= d.maxLabels || dist > d.labelRange) break;
        const p = this.a.copy(r.center).sub(o).project(camera);
        if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) continue;
        const el = this.labels[shown] ?? this.addLabel();
        el.style.display = '';
        el.style.transform = `translate(${((p.x + 1) / 2) * innerWidth}px, ${((1 - p.y) / 2) * innerHeight}px) translate(-50%, -150%)`;
        el.textContent = `${r.def.id}${r.taken ? ' ✓' : ''} ${Math.round(dist)} m`;
        shown++;
      }
    }
    for (let i = shown; i < this.labels.length; i++) this.labels[i]!.style.display = 'none';

    // Approach cones.
    this.cones.visible = this.showCones;
    if (!this.showCones) return;
    const pl = tuning.trials.placement;
    let n = 0;
    const put = (p: Vector3) => {
      this.positions[n++] = p.x - o.x;
      this.positions[n++] = p.y - o.y;
      this.positions[n++] = p.z - o.z;
    };
    let cones = 0;
    for (const { r, dist } of near) {
      if (cones >= d.maxCones || dist > d.coneRange) break;
      cones++;
      const len = r.def.type === 'tight' ? pl.tightConeLength : pl.coneLength;
      const wide = (pl.coneWidth / 2) * r.radius;
      // A frame across the ring's normal.
      this.u.set(0, 1, 0);
      if (Math.abs(r.normal.y) > 0.9) this.u.set(1, 0, 0);
      this.u.cross(r.normal).normalize();
      this.w.crossVectors(r.normal, this.u).normalize();
      const point = (out: Vector3, along: number, rad: number, ang: number) =>
        out.copy(r.center).addScaledVector(r.normal, along).addScaledVector(this.u, Math.cos(ang) * rad).addScaledVector(this.w, Math.sin(ang) * rad);
      for (const side of [-1, 1]) {
        for (let c = 0; c < d.coneCircles; c++) {
          const k = (c + 1) / d.coneCircles;
          const along = side * len * k;
          const rad = r.radius + (wide - r.radius) * k;
          for (let s = 0; s < d.coneSegments; s++) {
            put(point(this.a, along, rad, (s / d.coneSegments) * Math.PI * 2));
            put(point(this.b, along, rad, ((s + 1) / d.coneSegments) * Math.PI * 2));
          }
        }
        for (let g = 0; g < d.coneGenerators; g++) {
          const ang = (g / d.coneGenerators) * Math.PI * 2;
          put(point(this.a, 0, r.radius, ang));
          put(point(this.b, side * len, wide, ang));
        }
      }
    }
    this.cones.geometry.setDrawRange(0, n / 3);
    (this.cones.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }

  private addLabel(): HTMLDivElement {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;left:0;top:0;padding:1px 4px;background:rgba(0,0,0,.6);border-radius:2px;white-space:nowrap';
    this.root.appendChild(el);
    this.labels.push(el);
    return el;
  }
}
