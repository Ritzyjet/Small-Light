import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import { SHAFT_FRAGMENT, SHAFT_VERTEX } from '../wake/nodeVisuals';
import type { RingType } from './layout';
import type { LiveRing } from './rings';

/**
 * How the rings look (trials doc, Rings; D118). Each type has its own shape, all in the reserved lime,
 * bright enough for the bloom: standard, a hoop with four notches; tight, a smaller double hoop;
 * moving, a hoop with a trailing light streak; rare, a hoop with a white outer halo, seen only close
 * up; Discovery, a heavy hoop beside a tall lime shaft. A full hoop within `hoopRange`, a bright
 * pinprick out to `pinprickRange` (none for rare rings). Structure hides them: nothing is drawn
 * through walls. A taken ring swells and fades. One instanced mesh per shape.
 */

const Z = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);

/** Unit-radius hoop shapes, facing +Z. */
function shapeFor(type: RingType): BufferGeometry {
  const v = tuning.trials.visuals;
  const tube = v.tube;
  const hoop = (r: number, t = tube) => new TorusGeometry(r, t, 8, 72);
  const parts: BufferGeometry[] = [];
  if (type === 'standard') {
    parts.push(hoop(1));
    for (let i = 0; i < 4; i++) {
      const notch = new BoxGeometry(0.16, 0.07, 0.06);
      notch.translate(1.08, 0, 0);
      notch.rotateZ((i * Math.PI) / 2 + Math.PI / 4);
      parts.push(notch);
    }
  } else if (type === 'tight') {
    parts.push(hoop(1), hoop(0.8, tube * 0.8));
  } else if (type === 'discovery') {
    parts.push(hoop(1, tube * 1.7));
  } else {
    parts.push(hoop(1));
  }
  // Boxes carry no `uv` differences that matter; keep only what the basic material reads.
  for (const p of parts) {
    p.deleteAttribute('uv');
    p.deleteAttribute('normal');
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  if (!g) throw new Error(`ring shape ${type}`);
  return g;
}

interface Shape {
  mesh: InstancedMesh;
  rings: LiveRing[];
}

export class RingVisuals {
  private readonly shapes: Shape[] = [];
  private readonly halo: Shape;
  private readonly streak: Shape;
  private readonly points: Points;
  private readonly pointPos: Float32Array;
  private readonly pointAlpha: Float32Array;
  private readonly shafts: Array<{ ring: LiveRing; mesh: Mesh }> = [];
  /** When each ring was taken (render clock), for the burst. */
  private readonly takenAt = new Map<LiveRing, number>();
  private time = 0;
  /** Debug (the hue audit, D144): every ring mesh hidden, so only the rest of the scene is audited. */
  hidden = false;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly p = new Vector3();
  private readonly c = new Color();
  private readonly dir = new Vector3();

  constructor(
    scene: Scene,
    private readonly rings: readonly LiveRing[],
    private readonly origin: FloatingOrigin,
  ) {
    const v = tuning.trials.visuals;
    const lime = new Color(v.ringColor).multiplyScalar(v.intensity);
    const material = (color: Color) =>
      new MeshBasicMaterial({ color, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: DoubleSide, toneMapped: false });
    const add = (name: string, geometry: BufferGeometry, color: Color, members: LiveRing[]): Shape => {
      const mesh = new InstancedMesh(geometry, material(color), Math.max(1, members.length));
      mesh.count = members.length;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      for (let i = 0; i < members.length; i++) mesh.setColorAt(i, this.c.setScalar(1));
      mesh.frustumCulled = false;
      mesh.userData.noRebase = true;
      mesh.name = name;
      scene.add(mesh);
      return { mesh, rings: members };
    };
    for (const type of ['standard', 'tight', 'moving', 'rare', 'discovery'] as const) {
      const members = rings.filter((r) => r.def.type === type);
      if (members.length) this.shapes.push(add(`trial-rings:${type}`, shapeFor(type), lime, members));
    }
    // The rare rings' white halo.
    this.halo = add('trial-rings:halo', new TorusGeometry(v.haloScale, v.tube * 0.6, 6, 72), new Color(v.haloColor).multiplyScalar(v.haloGlow), rings.filter((r) => r.def.type === 'rare'));
    // The moving rings' trailing streak: a ribbon fading out behind the ring.
    const ribbon = new PlaneGeometry(0.18, 1, 1, 8);
    ribbon.translate(0, -0.5, 0);
    ribbon.rotateX(Math.PI / 2);
    const colors = new Float32Array(ribbon.attributes.position!.count * 3);
    for (let i = 0; i < ribbon.attributes.position!.count; i++) {
      const fade = 1 + ribbon.attributes.position!.getZ(i);
      colors.set([fade, fade, fade], i * 3);
    }
    ribbon.setAttribute('color', new BufferAttribute(colors, 3));
    this.streak = add('trial-rings:streak', ribbon, lime.clone().multiplyScalar(0.6), rings.filter((r) => r.def.type === 'moving'));
    (this.streak.mesh.material as MeshBasicMaterial).vertexColors = true;

    // Pinpricks far off, in one draw.
    this.pointPos = new Float32Array(rings.length * 3);
    this.pointAlpha = new Float32Array(rings.length);
    const pg = new BufferGeometry();
    pg.setAttribute('position', new BufferAttribute(this.pointPos, 3).setUsage(DynamicDrawUsage));
    pg.setAttribute('aAlpha', new BufferAttribute(this.pointAlpha, 1).setUsage(DynamicDrawUsage));
    this.points = new Points(
      pg,
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color(v.ringColor).multiplyScalar(v.pinprickGlow) }, uSize: { value: v.pinprickSize } },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          uniform float uSize;
          varying float vAlpha;
          void main() {
            vAlpha = aAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
            gl_PointSize = aAlpha > 0.0 ? uSize : 0.0;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() {
            float d = length( gl_PointCoord - 0.5 ) * 2.0;
            float a = vAlpha * smoothstep( 1.0, 0.2, d );
            gl_FragColor = vec4( uColor * a, a );
          }`,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    this.points.userData.noRebase = true;
    this.points.name = 'trial-rings:pinpricks';
    scene.add(this.points);

    // Discovery rings' lime shafts, beside the ring (D118).
    const shaftGeometry = new CylinderGeometry(1, 1, 1, 20, 24, true);
    shaftGeometry.translate(0, 0.4, 0);
    for (const ring of rings.filter((r) => r.def.type === 'discovery')) {
      const mesh = new Mesh(
        shaftGeometry,
        new ShaderMaterial({
          uniforms: {
            uRadius: { value: v.shaftRadius },
            uMinAngle: { value: v.shaftMinAngle },
            uWidth: { value: 1 },
            uColor: { value: new Color(v.ringColor) },
            uGlow: { value: v.shaftGlow },
            uBaseY: { value: 0 },
            uFade: { value: [v.shaftHeight * 0.35, v.shaftHeight * 0.1] },
          },
          vertexShader: SHAFT_VERTEX,
          fragmentShader: SHAFT_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          side: DoubleSide,
          fog: false,
        }),
      );
      mesh.scale.set(1, v.shaftHeight, 1);
      mesh.frustumCulled = false;
      mesh.userData.noRebase = true;
      mesh.name = `trial-shaft:${ring.def.id}`;
      scene.add(mesh);
      this.shafts.push({ ring, mesh });
    }
  }

  /** A ring was just taken: it bursts. */
  burst(ring: LiveRing): void {
    this.takenAt.set(ring, this.time);
  }

  /** A new run: every ring back. */
  reset(): void {
    this.takenAt.clear();
  }

  /** Per rendered frame, with the camera's local position. */
  update(dt: number, cameraLocal: Vector3): void {
    this.time += dt;
    const v = tuning.trials.visuals;
    const o = this.origin.offset;
    const camAbs = this.p.copy(cameraLocal).add(o).clone();

    const fade = (d: number, inner: number, outer: number) => Math.min(1, Math.max(0, (outer - d) / (outer - inner)));
    for (const shape of [...this.shapes, this.halo, this.streak]) {
      const isStreak = shape === this.streak;
      shape.rings.forEach((r, i) => {
        const d = camAbs.distanceTo(r.center);
        const range = r.def.type === 'rare' ? v.rareRange : v.hoopRange;
        let level = fade(d, range * 0.9, range);
        let scale = r.radius;
        if (r.taken) {
          const t0 = this.takenAt.get(r);
          const k = t0 === undefined ? 1 : (this.time - t0) / v.burstTime;
          level *= k >= 1 ? 0 : (1 - k) * (1 - k);
          scale *= 1 + v.burstScale * Math.min(1, k);
        }
        if (isStreak) {
          // Behind the ring (the ribbon runs back along -Z), below its rim, as long as the streak.
          this.s.set(level > 0 ? r.radius : 0, r.radius, v.streakLength);
          this.m.compose(this.p.copy(r.center).addScaledVector(UP, -r.radius).sub(o), this.q.setFromUnitVectors(Z, r.normal), this.s);
        } else {
          this.q.setFromUnitVectors(Z, r.normal);
          this.s.setScalar(level > 0 ? scale : 0);
          this.m.compose(this.p.copy(r.center).sub(o), this.q, this.s);
        }
        if (level <= 0) this.m.makeScale(0, 0, 0);
        shape.mesh.setMatrixAt(i, this.m);
        shape.mesh.setColorAt(i, this.c.setScalar(level));
      });
      shape.mesh.instanceMatrix.needsUpdate = true;
      if (shape.mesh.instanceColor) shape.mesh.instanceColor.needsUpdate = true;
    }

    // Pinpricks: between the hoop's range and the far range; none for rare or taken rings.
    this.rings.forEach((r, i) => {
      const d = camAbs.distanceTo(r.center);
      const show = !r.taken && r.def.type !== 'rare';
      this.pointAlpha[i] = show ? Math.min(1 - fade(d, v.hoopRange * 0.9, v.hoopRange), fade(d, v.pinprickRange * 0.9, v.pinprickRange)) : 0;
      this.pointPos[i * 3] = r.center.x - o.x;
      this.pointPos[i * 3 + 1] = r.center.y - o.y;
      this.pointPos[i * 3 + 2] = r.center.z - o.z;
    });
    this.points.geometry.attributes.position!.needsUpdate = true;
    this.points.geometry.attributes.aAlpha!.needsUpdate = true;

    for (const { ring, mesh } of this.shafts) {
      const base = this.p.copy(ring.center).addScaledVector(this.dir.set(ring.normal.z, 0, -ring.normal.x).normalize(), ring.radius * v.shaftOffset);
      mesh.position.set(base.x - o.x, base.y - o.y, base.z - o.z);
      (mesh.material as ShaderMaterial).uniforms.uBaseY!.value = base.y - o.y;
    }
    for (const mesh of [...this.shapes, this.halo, this.streak].map((x) => x.mesh)) mesh.visible = !this.hidden;
    this.points.visible = !this.hidden;
    for (const { mesh } of this.shafts) mesh.visible = !this.hidden;
  }
}
