import { AmbientLight, BackSide, Color, DirectionalLight, HemisphereLight, Mesh, PointLight, ShaderMaterial, SphereGeometry } from 'three';
import type { FogExp2, Material, MeshStandardMaterial, Scene, Vector3 } from 'three';
import { tuning } from '../tuning';
import type { LightingOverride } from '../world/district';

/**
 * The visibility floor (playtest): dormant spaces stay dim and nearly monochrome, but their shapes
 * must read. A faint ambient + hemisphere fill, one directional key, a fresnel rim on big forms,
 * dark-blue fog instead of black, and a soft warm light that follows the wanderer.
 * Every value is read from `tuning.lighting` each frame, so the debug sliders apply live.
 */

/** Shared rim uniforms: every patched material points at these same objects. */
const rimUniforms = {
  rimStrength: { value: 0 },
  rimPower: { value: 3 },
  rimColor: { value: new Color() },
};

/**
 * M1.5 (D98): height fog, shared by every rim-patched material and the sky dome. The fog's color
 * turns from `heightFogBelow` looking down to `heightFogAbove` looking up (mixed over fogColor by
 * `heightFogAmount`), and it thickens looking down: dark below, a faint glow above.
 */
export const heightFogUniforms = {
  heightFogBelow: { value: new Color() },
  heightFogAbove: { value: new Color() },
  heightFogAmount: { value: 0 },
  heightFogSpread: { value: 0.5 },
  heightFogThick: { value: 0 },
};

/** GLSL: the height-fog color for a world-space view direction (needs the uniforms above and fogColor). */
export const HEIGHT_FOG_GLSL = /* glsl */ `
uniform vec3 heightFogBelow;
uniform vec3 heightFogAbove;
uniform float heightFogAmount;
uniform float heightFogSpread;
uniform float heightFogThick;
vec3 smallLightFogColor( vec3 fogBase, vec3 dir ) {
  float up = smoothstep( -heightFogSpread, heightFogSpread, dir.y );
  return mix( fogBase, mix( heightFogBelow, heightFogAbove, up ), heightFogAmount );
}
`;

/** Adds a view-angle (fresnel) rim to a standard material, so silhouettes of big forms read. */
export function applyRim<T extends MeshStandardMaterial>(material: T): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, rimUniforms, heightFogUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float rimStrength;\nuniform float rimPower;\nuniform vec3 rimColor;\n${HEIGHT_FOG_GLSL}`)
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          vec3 slFogDir = normalize( inverseTransformDirection( -vViewPosition, viewMatrix ) );
          float slFogDepth = vFogDepth * ( 1.0 + heightFogThick * heightFogAmount * max( 0.0, -slFogDir.y ) );
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp( - fogDensity * fogDensity * slFogDepth * slFogDepth );
          #else
            float fogFactor = smoothstep( fogNear, fogFar, slFogDepth );
          #endif
          gl_FragColor.rgb = mix( gl_FragColor.rgb, smallLightFogColor( fogColor, slFogDir ), fogFactor );
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rimFacing = 1.0 - saturate( dot( normalize( normal ), normalize( vViewPosition ) ) );
        totalEmissiveRadiance += rimColor * rimStrength * pow( rimFacing, rimPower );`,
      );
  };
  material.customProgramCacheKey = () => 'small-light-rim';
  return material;
}

const NUMBERS = ['ambientIntensity', 'hemisphereIntensity', 'keyIntensity', 'rimStrength', 'fogDensity', 'heightFog'] as const;
const COLORS = ['ambientColor', 'skyColor', 'groundColor', 'keyColor', 'rimColor', 'fogColor', 'fogBelowColor', 'fogAboveColor'] as const;
type Mood = Record<(typeof NUMBERS)[number], number> & Record<(typeof COLORS)[number], Color>;

function emptyMood(): Mood {
  return {
    ambientIntensity: 0,
    hemisphereIntensity: 0,
    keyIntensity: 0,
    rimStrength: 0,
    fogDensity: 0,
    heightFog: 0,
    ambientColor: new Color(),
    skyColor: new Color(),
    groundColor: new Color(),
    keyColor: new Color(),
    rimColor: new Color(),
    fogColor: new Color(),
    fogBelowColor: new Color(),
    fogAboveColor: new Color(),
  };
}

/** Where the camera is (M3): the district's dormant mood, its awake mood and how far it has woken. */
export interface LightingZone {
  dormant?: LightingOverride;
  awake?: LightingOverride;
  /** 0 = dormant, 1 = the awake mood. */
  wake: number;
}

export class WorldLighting {
  /** The mood shown now, easing toward the zone's target (tuning.lightingZones.blendTime). */
  private readonly mood = emptyMood();
  private readonly target = emptyMood();
  private readonly awakeMood = emptyMood();
  private hasMood = false;
  private readonly ambient = new AmbientLight();
  private readonly hemi = new HemisphereLight();
  private readonly key = new DirectionalLight();
  private readonly playerLight = new PointLight();
  private readonly background = new Color();
  /** M1.5: the sky dome, the height fog's gradient where there is no geometry (follows the camera). */
  private readonly dome: Mesh;
  private readonly domeFog = { value: new Color() };

  constructor(
    private readonly scene: Scene,
    private readonly fog: FogExp2,
  ) {
    // Direction-only lights are never rebased; the player light is placed every frame.
    for (const light of [this.ambient, this.hemi, this.key, this.key.target, this.playerLight]) {
      light.userData.noRebase = true;
    }
    this.key.position.set(-0.4, 0.6, -1);
    scene.add(this.ambient, this.hemi, this.key, this.key.target, this.playerLight);
    scene.background = this.background;
    this.dome = new Mesh(
      new SphereGeometry(1, 32, 16),
      new ShaderMaterial({
        uniforms: { ...heightFogUniforms, domeFog: this.domeFog },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position;
            vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
            gl_Position = p.xyww;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 domeFog;
          ${HEIGHT_FOG_GLSL}
          varying vec3 vDir;
          void main() {
            gl_FragColor = vec4( smallLightFogColor( domeFog, normalize( vDir ) ), 1.0 );
          }`,
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    );
    this.dome.userData.noRebase = true;
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;
    this.dome.scale.setScalar(1000);
    this.dome.onBeforeRender = (_r, _s, camera) => this.dome.position.copy(camera.position);
    this.dome.name = 'sky-dome';
    scene.add(this.dome);
    this.update(null);
  }

  /** The base mood (tuning.lighting) with a district's override on top. */
  private fill(out: Mood, o: LightingOverride | undefined): Mood {
    const l = tuning.lighting;
    for (const k of NUMBERS) out[k] = o?.[k] ?? (k === 'fogDensity' ? tuning.fog.density : l[k]);
    for (const k of COLORS) out[k].set(o?.[k] ?? l[k]);
    return out;
  }

  /**
   * Per frame. `follow` is the wanderer's local position (null: leave the player light where it is).
   * `zone` is the district the camera is in (M3); without one, tuning.lighting applies directly.
   */
  update(follow: Vector3 | null, zone: LightingZone | null = null, dt = 0): void {
    const l = tuning.lighting;
    const t = this.fill(this.target, zone?.dormant);
    if (zone?.awake && zone.wake > 0) {
      const a = this.fill(this.awakeMood, { ...zone.dormant, ...zone.awake });
      for (const k of NUMBERS) t[k] += (a[k] - t[k]) * zone.wake;
      for (const k of COLORS) t[k].lerp(a[k], zone.wake);
    }
    const m = this.mood;
    const k = this.hasMood ? 1 - Math.exp(-dt / Math.max(1e-3, tuning.lightingZones.blendTime)) : 1;
    this.hasMood = true;
    for (const key of NUMBERS) m[key] += (t[key] - m[key]) * k;
    for (const key of COLORS) m[key].lerp(t[key], k);

    this.ambient.color.copy(m.ambientColor);
    this.ambient.intensity = m.ambientIntensity;
    this.hemi.color.copy(m.skyColor);
    this.hemi.groundColor.copy(m.groundColor);
    this.hemi.intensity = m.hemisphereIntensity;
    this.key.color.copy(m.keyColor);
    this.key.intensity = m.keyIntensity;

    rimUniforms.rimStrength.value = m.rimStrength;
    rimUniforms.rimPower.value = l.rimPower;
    rimUniforms.rimColor.value.copy(m.rimColor);

    const p = l.playerLight;
    this.playerLight.color.set(p.color);
    this.playerLight.intensity = p.intensity;
    this.playerLight.distance = p.distance;
    this.playerLight.decay = p.decay;
    if (follow) this.playerLight.position.set(follow.x, follow.y + p.height, follow.z);

    this.fog.color.copy(m.fogColor);
    this.fog.density = m.fogDensity;
    this.scene.fog = tuning.fog.enabled ? this.fog : null;
    this.background.copy(m.fogColor);

    const h = heightFogUniforms;
    h.heightFogBelow.value.copy(m.fogBelowColor);
    h.heightFogAbove.value.copy(m.fogAboveColor);
    h.heightFogAmount.value = tuning.fog.enabled ? m.heightFog : 0;
    h.heightFogSpread.value = tuning.haze.spread;
    h.heightFogThick.value = tuning.haze.belowThickness;
    this.domeFog.value.copy(m.fogColor);
    this.dome.visible = m.heightFog > 0.001;
  }

  /** Materials that should get the rim. */
  static rim(materials: Material[]): void {
    for (const m of materials) if ((m as MeshStandardMaterial).isMeshStandardMaterial) applyRim(m as MeshStandardMaterial);
  }
}
