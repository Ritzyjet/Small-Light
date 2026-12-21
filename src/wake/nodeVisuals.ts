import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  ShaderMaterial,
  MeshBasicMaterial,
  OctahedronGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { BufferGeometry, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { PaletteDef, Vec3 } from '../world/district';
import { solidGeometry, tagWakeGroup } from '../world/districtGeometry';
import { applyWake } from './wakeMaterial';
import type { NodeInteraction, WakeField } from './wakeField';
import { guideRays } from '../world/superstructure/keepOuts';
import type { NodeDef } from '../world/district';

/** M1.5 (D101): the beacon's shaft. Never thinner on screen than `minAngle`; faded up and down. */
export const SHAFT_VERTEX = /* glsl */ `
uniform float uRadius;
uniform float uMinAngle;
uniform float uWidth;
varying vec3 vWorld;
varying vec3 vAxis;
varying vec3 vNormal2;
void main() {
  vec4 axis = modelMatrix * vec4( 0.0, position.y, 0.0, 1.0 );
  float d = length( cameraPosition - axis.xyz );
  float r = max( uRadius, d * uMinAngle ) * uWidth;
  vec3 n = normalize( vec3( position.x, 0.0, position.z ) );
  vec4 world = vec4( axis.xyz + n * r, 1.0 );
  vWorld = world.xyz;
  vAxis = axis.xyz;
  vNormal2 = n;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
export const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uGlow;
uniform float uBaseY;
uniform vec2 uFade;
uniform float uRadius;
varying vec3 vWorld;
varying vec3 vAxis;
varying vec3 vNormal2;
void main() {
  vec3 toCam = cameraPosition - vWorld;
  float facing = abs( dot( vNormal2, normalize( vec3( toCam.x, 0.0, toCam.z ) ) ) );
  float dy = vWorld.y - uBaseY;
  float vertical = dy > 0.0 ? exp( -dy / uFade.x ) : exp( dy / uFade.y );
  // Standing in it: fade, so the wanderer at the node is not blinded.
  float inside = smoothstep( uRadius * 1.2, uRadius * 5.0, length( cameraPosition.xz - vAxis.xz ) );
  float a = pow( facing, 1.6 ) * vertical * inside * uGlow;
  gl_FragColor = vec4( uColor * a, a );
}`;

/** Converging strips: light runs inward along them toward the node. */
const GUIDE_VERTEX = /* glsl */ `
attribute float aDist;
varying float vDist;
varying float vCam;
void main() {
  vDist = aDist;
  vec4 world = modelMatrix * vec4( position, 1.0 );
  vCam = length( cameraPosition - world.xyz );
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const GUIDE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uGlow;
uniform float uTime;
uniform float uSpeed;
uniform float uSpacing;
uniform float uLength;
uniform float uFar;
varying float vDist;
varying float vCam;
void main() {
  float phase = fract( ( vDist + uTime * uSpeed ) / uSpacing );
  float pulse = 0.3 + 0.7 * pow( 1.0 - phase, 5.0 );
  float near = mix( 1.0, uFar, clamp( vDist / uLength, 0.0, 1.0 ) );
  float a = pulse * near * uGlow * exp( -vCam / 3500.0 );
  gl_FragColor = vec4( uColor * a, a );
}`;

interface Beacon {
  id: string;
  shaft: Mesh;
  halo: Mesh;
  guides: Mesh | null;
  base: Vector3;
  /** 1 while dormant, easing to 0 once awake. */
  level: number;
}

/**
 * What the player sees of the wake system besides the wave itself (GDD 7):
 * - each node's core, floating over its pedestal: a faint slow pulse while dormant (the lit thing in
 *   the dark that draws you to it), brightening as Interact is held, steady and spinning once awake;
 * - echo lamps on distant structure, dark until their echo arrives (through the wake shader);
 * - the first-use key glyph (GDD 12, D5), shown beside a node in reach until the first node wakes.
 */
export class NodeVisuals {
  private readonly cores: Array<{ id: string; mesh: Mesh; material: MeshBasicMaterial; base: Vector3 }> = [];
  private readonly glyph: Sprite;
  private readonly coreColor: Color;
  /** Set once any node has ever been woken: the glyph has done its job. */
  taught: boolean;
  private readonly beacons: Beacon[] = [];

  constructor(
    scene: Scene,
    private readonly field: WakeField,
    private readonly origin: FloatingOrigin,
    palette: PaletteDef,
  ) {
    const w = tuning.wake;
    this.coreColor = new Color(...palette.awake.lamp);
    const coreGeometry = new OctahedronGeometry(w.coreSize, 0);
    for (const n of field.nodes) {
      const material = new MeshBasicMaterial({ color: this.coreColor.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false });
      const mesh = new Mesh(coreGeometry, material);
      const base = new Vector3(n.position[0], n.position[1] + w.coreHeight, n.position[2]);
      mesh.userData.noRebase = true;
      mesh.name = `node:${n.id}`;
      scene.add(mesh);
      this.cores.push({ id: n.id, mesh, material, base });
    }

    // Echo lamps: one merged mesh, each lamp tagged with its echo's group so it stays lit.
    const lampParts: BufferGeometry[] = [];
    for (const n of field.nodes) {
      n.echoes.forEach((e, i) => lampParts.push(tagWakeGroup(solidGeometry({ center: e.position, size: e.size }), field.echoGroup(n.id, i))));
    }
    if (lampParts.length) {
      const geometry = mergeGeometries(lampParts, false);
      lampParts.forEach((g) => g.dispose());
      if (geometry) {
        const lamps = new Mesh(
          geometry,
          applyWake(new MeshBasicMaterial({ color: 0xffffff }), {
            dormant: new Color(...w.lampDormant),
            awake: new Color(...palette.awake.lamp),
            awakeEmissive: new Color(0, 0, 0),
          }),
        );
        lamps.position.copy(origin.toLocal(new Vector3()));
        lamps.name = 'echo-lamps';
        scene.add(lamps);
      }
    }

    // M1.5 (D101): every node is a beacon: a warm shaft, a halo, and strips converging on it.
    const sh = w.shaft;
    const shaftGeometry = new CylinderGeometry(1, 1, 1, 20, 24, true);
    // Reaching three fade lengths below the node and the rest of the height above it.
    shaftGeometry.translate(0, 0.5 - (3 * sh.fade[1]) / sh.height, 0);
    for (const n of field.nodes) {
      const base = new Vector3(n.position[0], n.position[1] + w.coreHeight, n.position[2]);
      const make = (width: number, glow: number) => {
        const m = new Mesh(
          shaftGeometry,
          new ShaderMaterial({
            uniforms: {
              uRadius: { value: sh.radius },
              uMinAngle: { value: sh.minAngle },
              uWidth: { value: width },
              uColor: { value: new Color(...sh.color) },
              uGlow: { value: glow },
              uBaseY: { value: 0 },
              uFade: { value: [sh.fade[0], sh.fade[1]] },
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
        m.scale.set(1, sh.height, 1);
        m.userData.noRebase = true;
        m.frustumCulled = false;
        m.name = `beacon:${n.id}`;
        scene.add(m);
        return m;
      };
      const shaft = make(1, 1);
      const halo = make(sh.halo[0], sh.halo[1]);
      const guides = guideMesh(n);
      if (guides) scene.add(guides);
      this.beacons.push({ id: n.id, shaft, halo, guides, base, level: field.activated.has(n.id) ? 0 : 1 });
    }

    this.glyph = new Sprite(new SpriteMaterial({ map: keyGlyph('E'), transparent: true, depthWrite: false, opacity: 0 }));
    this.glyph.scale.setScalar(w.glyphSize);
    this.glyph.userData.noRebase = true;
    this.glyph.visible = false;
    scene.add(this.glyph);
    this.taught = field.activated.size > 0;
  }

  /** Per rendered frame. `interaction` gives the node in reach and the hold progress. */
  update(dt: number, time: number, interaction: NodeInteraction): void {
    const w = tuning.wake;
    const o = this.origin.offset;
    if (this.field.activated.size > 0) this.taught = true;
    for (const c of this.cores) {
      const awake = this.field.activated.has(c.id);
      const charging = interaction.target?.id === c.id ? interaction.charge : 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * Math.PI * 2 * w.corePulseHz);
      const dormant = w.coreDormantGlow[0] + (w.coreDormantGlow[1] - w.coreDormantGlow[0]) * pulse;
      const glow = awake ? w.coreAwakeGlow : dormant + (w.coreChargedGlow - dormant) * charging;
      c.material.color.copy(this.coreColor).multiplyScalar(glow);
      c.mesh.rotation.y += dt * (awake ? w.coreSpinAwake : w.coreSpinDormant + charging * w.coreSpinAwake);
      c.mesh.position.set(c.base.x - o.x, c.base.y - o.y + (awake ? 0 : 0.08 * Math.sin(time * 1.3)), c.base.z - o.z);
    }

    // Beacons breathe while dormant, and fade away once their node wakes.
    const sh = w.shaft;
    const breath = sh.breath[0] + (sh.breath[1] - sh.breath[0]) * (0.5 + 0.5 * Math.sin((time * Math.PI * 2) / sh.breathPeriod));
    for (const b of this.beacons) {
      const awake = this.field.activated.has(b.id);
      const target = awake ? sh.awake : 1;
      b.level += (target - b.level) * (1 - Math.exp(-dt * (awake ? 3 / sh.awakeFade : 2)));
      const charging = interaction.target?.id === b.id ? interaction.charge : 0;
      const glow = b.level * (breath + charging * 0.6);
      for (const [mesh, k] of [
        [b.shaft, 1],
        [b.halo, sh.halo[1]],
      ] as const) {
        const u = (mesh.material as ShaderMaterial).uniforms;
        u.uGlow!.value = glow * k;
        u.uBaseY!.value = b.base.y - o.y;
        mesh.position.set(b.base.x - o.x, b.base.y - o.y, b.base.z - o.z);
        mesh.visible = glow > 0.002;
      }
      if (b.guides) {
        const u = (b.guides.material as ShaderMaterial).uniforms;
        u.uGlow!.value = glow * w.guides.intensity;
        u.uTime!.value = time % 1000;
        b.guides.position.set(b.base.x - o.x, b.base.y - o.y, b.base.z - o.z);
        b.guides.visible = glow > 0.002;
      }
    }

    // The key glyph: only until the first wake, only while a node is in reach.
    const target = interaction.target;
    const show = !this.taught && target !== null;
    const m = this.glyph.material;
    m.opacity = Math.max(0, Math.min(1, m.opacity + (show ? dt : -dt) * 3));
    this.glyph.visible = m.opacity > 0.01;
    if (target) {
      this.glyph.position.set(target.position[0] - o.x, target.position[1] + w.glyphHeight - o.y, target.position[2] - o.z);
    }
  }
}

/** A node's converging strips as one mesh, relative to its core (D101). */
function guideMesh(n: NodeDef): Mesh | null {
  const rays = guideRays(n);
  if (!rays.length) return null;
  const g = tuning.wake.guides;
  const core: Vec3 = [n.position[0], n.position[1] + tuning.wake.coreHeight, n.position[2]];
  const parts: BufferGeometry[] = [];
  const m = new Matrix4();
  const up = new Vector3(0, 1, 0);
  for (const r of rays) {
    const dir = new Vector3(...r.dir);
    const from = new Vector3(r.from[0] - core[0], r.from[1] - core[1], r.from[2] - core[2]);
    const length = new Vector3(...r.to).distanceTo(new Vector3(...r.from));
    for (let d = 0; d + g.dash <= length; d += g.dash + g.gap) {
      const box = new BoxGeometry(g.width, g.width, g.dash);
      const center = from.clone().addScaledVector(dir, d + g.dash / 2);
      m.lookAt(new Vector3(), dir.clone().negate(), Math.abs(dir.y) > 0.99 ? new Vector3(1, 0, 0) : up);
      m.setPosition(center);
      box.applyMatrix4(m);
      const pos = box.getAttribute('position');
      const dist = new Float32Array(pos.count);
      for (let q = 0; q < pos.count; q++) dist[q] = Math.hypot(pos.getX(q), pos.getY(q), pos.getZ(q));
      box.setAttribute('aDist', new Float32BufferAttribute(dist, 1));
      box.deleteAttribute('uv');
      box.deleteAttribute('normal');
      parts.push(box);
    }
  }
  const geometry = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!geometry) return null;
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(...g.color) },
        uGlow: { value: 1 },
        uTime: { value: 0 },
        uSpeed: { value: g.flowSpeed },
        uSpacing: { value: g.flowSpacing },
        uLength: { value: n.guides!.length },
        uFar: { value: g.farGlow },
      },
      vertexShader: GUIDE_VERTEX,
      fragmentShader: GUIDE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    }),
  );
  mesh.userData.noRebase = true;
  mesh.frustumCulled = false;
  mesh.name = `guides:${n.id}`;
  return mesh;
}

/** A key-cap shape with its caption (D5: the one exception to "no letters"). */
function keyGlyph(caption: string): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const r = 22;
    const pad = 14;
    ctx.fillStyle = 'rgba(20, 22, 30, 0.55)';
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.9)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 240, 220, 0.95)';
    ctx.font = 'bold 60px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, size / 2, size / 2 + 3);
  }
  return new CanvasTexture(canvas);
}
