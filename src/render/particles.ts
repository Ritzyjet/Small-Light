import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three';
import type { Scene } from 'three';
import type { Rng } from '../core/rng';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { QualityPreset } from '../tuning';
import { tuning } from '../tuning';

/**
 * M1.5 (D100): dust and sparks. Each particle has a fixed seeded spot in a box that wraps around
 * the camera, drifting with the air; the wrap is done in the shader from the camera's absolute
 * position (taken modulo the box on the CPU, in double precision), so nothing is updated per
 * particle and the floating origin never shows. Passing dust is the cue for speed; sparks fall
 * and blink out. In the deep draft the dust streams upward.
 */
export class DriftParticles {
  private readonly dust: Points;
  private readonly sparks: Points;
  private readonly uniforms = {
    uCamMod: { value: new Vector3() },
    uCamLocal: { value: new Vector3() },
    uDrift: { value: new Vector3() },
    uBox: { value: 1 },
    uTime: { value: 0 },
  };
  private readonly drift = new Vector3();
  private readonly lift = new Vector3();

  constructor(
    scene: Scene,
    rng: Rng,
    private readonly origin: FloatingOrigin,
    quality: QualityPreset,
  ) {
    const p = tuning.particles;
    this.uniforms.uBox.value = p.box;
    const make = (count: number, size: number, color: number, spark: boolean): Points => {
      const max = Math.max(p.dust.high, p.sparks.high);
      const seeds = new Float32Array(max * 4);
      for (let q = 0; q < seeds.length; q++) seeds[q] = rng.next();
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(seeds.subarray(0, max * 3).slice(), 3));
      g.setAttribute('aPhase', new BufferAttribute(seeds.subarray(max * 3, max * 4).slice(), 1));
      g.setDrawRange(0, count);
      const m = new ShaderMaterial({
        uniforms: { ...this.uniforms, uSize: { value: size }, uColor: { value: new Color(color) }, uSpark: { value: spark ? 1 : 0 }, uFall: { value: p.sparkFall }, uLife: { value: p.sparkLife } },
        vertexShader: /* glsl */ `
          uniform vec3 uCamMod;
          uniform vec3 uCamLocal;
          uniform vec3 uDrift;
          uniform float uBox;
          uniform float uTime;
          uniform float uSize;
          uniform float uSpark;
          uniform float uFall;
          uniform float uLife;
          attribute float aPhase;
          varying float vAlpha;
          void main() {
            vec3 drift = vec3( 0.0 );
            float life = 1.0;
            if ( uSpark > 0.5 ) {
              float t = fract( uTime / uLife + aPhase );
              drift.y -= uFall * t * uLife;
              life = smoothstep( 0.0, 0.1, t ) * ( 1.0 - smoothstep( 0.6, 1.0, t ) );
            }
            // Wrap into the box around the camera.
            vec3 p = mod( position * uBox + drift - uCamMod, uBox ) - 0.5 * uBox;
            vec4 mv = modelViewMatrix * vec4( uCamLocal + p, 1.0 );
            gl_Position = projectionMatrix * mv;
            float d = length( p );
            // Fade at the box's edge and right at the eye.
            vAlpha = life * ( 1.0 - smoothstep( 0.32 * uBox, 0.5 * uBox, d ) ) * smoothstep( 0.8, 3.0, d );
            gl_PointSize = uSize * 600.0 / max( 1.0, -mv.z );
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float a = vAlpha * ( 1.0 - smoothstep( 0.2, 0.5, length( c ) ) );
            if ( a < 0.01 ) discard;
            gl_FragColor = vec4( uColor * a, a );
          }`,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      });
      const pts = new Points(g, m);
      pts.frustumCulled = false;
      pts.userData.noRebase = true;
      scene.add(pts);
      return pts;
    };
    this.dust = make(p.dust[quality], p.dustSize, p.dustColor, false);
    this.dust.name = 'dust';
    this.sparks = make(p.sparks[quality], p.sparkSize, p.sparkColor, true);
    this.sparks.name = 'sparks';
  }

  setQuality(q: QualityPreset): void {
    this.dust.geometry.setDrawRange(0, tuning.particles.dust[q]);
    this.sparks.geometry.setDrawRange(0, tuning.particles.sparks[q]);
  }

  /** Per frame: camera local position, elapsed time, and the deep draft's lift (m/s). */
  update(cameraLocal: Vector3, time: number, draftLift: number, dt: number): void {
    const p = tuning.particles;
    const box = p.box;
    const o = this.origin.offset;
    const u = this.uniforms;
    // The drift integrates (so the draft's stream can come and go without a jump), kept within the box.
    this.lift.set(p.drift[0], p.drift[1] + draftLift * p.draftStream, p.drift[2]);
    this.drift.addScaledVector(this.lift, dt);
    this.drift.set(this.drift.x % box, this.drift.y % box, this.drift.z % box);
    const mod = (v: number) => ((v % box) + box) % box;
    u.uCamMod.value.set(mod(cameraLocal.x + o.x - this.drift.x), mod(cameraLocal.y + o.y - this.drift.y), mod(cameraLocal.z + o.z - this.drift.z));
    u.uCamLocal.value.copy(cameraLocal);
    u.uTime.value = time % (p.sparkLife * 400);
  }
}
