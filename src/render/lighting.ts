import { AmbientLight, Color, DirectionalLight, HemisphereLight, PointLight } from 'three';
import type { FogExp2, Material, MeshStandardMaterial, Scene, Vector3 } from 'three';
import { tuning } from '../tuning';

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

export class WorldLighting {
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

  /** Per frame. `follow` is the wanderer's local position (null: leave the player light where it is). */
  update(follow: Vector3 | null): void {
    const l = tuning.lighting;
    this.ambient.color.set(l.ambientColor);
    this.ambient.intensity = l.ambientIntensity;
    this.hemi.color.set(l.skyColor);
    this.hemi.groundColor.set(l.groundColor);
    this.hemi.intensity = l.hemisphereIntensity;
    this.key.color.set(l.keyColor);
    this.key.intensity = l.keyIntensity;

    rimUniforms.rimStrength.value = l.rimStrength;
    rimUniforms.rimPower.value = l.rimPower;
    rimUniforms.rimColor.value.set(l.rimColor);

    const p = l.playerLight;
    this.playerLight.color.set(p.color);
    this.playerLight.intensity = p.intensity;
    this.playerLight.distance = p.distance;
    this.playerLight.decay = p.decay;
    if (follow) this.playerLight.position.set(follow.x, follow.y + p.height, follow.z);

    this.fog.color.set(l.fogColor);
    this.fog.density = tuning.fog.density;
    this.scene.fog = tuning.fog.enabled ? this.fog : null;
    this.background.set(l.fogColor);
  }

  /** Materials that should get the rim. */
  static rim(materials: Material[]): void {
    for (const m of materials) if ((m as MeshStandardMaterial).isMeshStandardMaterial) applyRim(m as MeshStandardMaterial);
  }
}
