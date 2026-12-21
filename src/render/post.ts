import { HalfFloatType } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import type { Effect } from 'postprocessing';
import type { QualityPreset } from '../tuning';
import { tuning } from '../tuning';

/**
 * Post chain (GDD 9): bloom (MUST), vignette (SHOULD), ACES tone mapping.
 * Fog tint grading is done by scene fog for now; a dedicated grade pass lands with the wake shader (M2).
 * All effects are merged into one EffectPass, so the chain costs one full-screen pass plus bloom mips.
 */
export class PostChain {
  readonly composer: EffectComposer;
  private readonly bloom: BloomEffect;
  private readonly vignette: VignetteEffect;
  private readonly toneMapping: ToneMappingEffect;
  private effectPass: EffectPass | null = null;
  /** Debug (D144): the hue audit, last in the chain while set. */
  audit: Effect | null = null;

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    private readonly camera: Camera,
    preset: QualityPreset,
  ) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: tuning.quality[preset].multisampling,
    });
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      intensity: tuning.bloom.intensity,
      luminanceThreshold: tuning.bloom.threshold,
      luminanceSmoothing: tuning.bloom.smoothing,
      radius: tuning.bloom.radius,
      resolutionScale: tuning.quality[preset].bloomResolution,
    });
    this.vignette = new VignetteEffect({ offset: tuning.vignette.offset, darkness: tuning.vignette.darkness });
    this.toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.rebuild();
  }

  /** Re-reads tuning values and enabled flags, rebuilding the merged pass if needed. */
  rebuild(): void {
    this.bloom.intensity = tuning.bloom.intensity;
    this.bloom.luminanceMaterial.threshold = tuning.bloom.threshold;
    this.bloom.luminanceMaterial.smoothing = tuning.bloom.smoothing;
    this.vignette.offset = tuning.vignette.offset;
    this.vignette.darkness = tuning.vignette.darkness;

    const effects: Effect[] = [];
    if (tuning.bloom.enabled) effects.push(this.bloom);
    if (tuning.vignette.enabled) effects.push(this.vignette);
    effects.push(this.toneMapping);
    if (this.audit) effects.push(this.audit);

    if (this.effectPass) {
      this.composer.removePass(this.effectPass);
      this.effectPass.dispose();
    }
    this.effectPass = new EffectPass(this.camera, ...effects);
    this.composer.addPass(this.effectPass);
  }

  setQuality(preset: QualityPreset): void {
    this.composer.multisampling = tuning.quality[preset].multisampling;
    this.bloom.resolution.scale = tuning.quality[preset].bloomResolution;
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }
}
