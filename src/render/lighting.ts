import { AmbientLight, Color, DirectionalLight, HemisphereLight, PointLight } from 'three';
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

/** Adds a view-angle (fresnel) rim to a standard material, so silhouettes of big forms read. */
export function applyRim<T extends MeshStandardMaterial>(material: T): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, rimUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float rimStrength;\nuniform float rimPower;\nuniform vec3 rimColor;')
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

const NUMBERS = ['ambientIntensity', 'hemisphereIntensity', 'keyIntensity', 'rimStrength', 'fogDensity'] as const;
const COLORS = ['ambientColor', 'skyColor', 'groundColor', 'keyColor', 'rimColor', 'fogColor'] as const;
type Mood = Record<(typeof NUMBERS)[number], number> & Record<(typeof COLORS)[number], Color>;

function emptyMood(): Mood {
  return {
    ambientIntensity: 0,
    hemisphereIntensity: 0,
    keyIntensity: 0,
    rimStrength: 0,
    fogDensity: 0,
    ambientColor: new Color(),
    skyColor: new Color(),
    groundColor: new Color(),
    keyColor: new Color(),
    rimColor: new Color(),
    fogColor: new Color(),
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
  }

  /** Materials that should get the rim. */
  static rim(materials: Material[]): void {
    for (const m of materials) if ((m as MeshStandardMaterial).isMeshStandardMaterial) applyRim(m as MeshStandardMaterial);
  }
}
