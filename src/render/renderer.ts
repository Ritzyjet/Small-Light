import { FogExp2, NoToneMapping, WebGLRenderer } from 'three';
import type { Scene } from 'three';
import { tuning } from '../tuning';

/**
 * WebGL2 renderer. Tone mapping happens in the post chain, so the renderer itself does none.
 * Logarithmic depth handles near 0.3 m / far 30 km without z-fighting (see DECISIONS.md).
 */
export function createRenderer(container: HTMLElement): WebGLRenderer {
  const renderer = new WebGLRenderer({
    antialias: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
    logarithmicDepthBuffer: tuning.render.logarithmicDepth,
  });
  renderer.toneMapping = NoToneMapping;
  renderer.info.autoReset = false;
  renderer.setSize(container.clientWidth, container.clientHeight, false);
  container.appendChild(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  return renderer;
}

/** Strong exponential fog with a tinted horizon (GDD 5, technique 5). WorldLighting keeps it in sync with tuning. */
export function applyFog(scene: Scene): FogExp2 {
  const fog = new FogExp2(tuning.lighting.fogColor, tuning.fog.density);
  scene.fog = tuning.fog.enabled ? fog : null;
  return fog;
}
