import GUI from 'lil-gui';
import type { FogExp2, Scene } from 'three';
import type { QualityPreset } from '../tuning';
import { QUALITY_PRESETS, tuning } from '../tuning';
import type { TeleportPoint } from '../world/testScene';

/**
 * `?debug` panel (GDD 13). M0 covers frame time (StatsOverlay), teleport, fog, post, quality and seed.
 * Per-district wake arrives with M2 and creature spawning with M5; they are added here then.
 */
export interface DebugPanelDeps {
  scene: Scene;
  fog: FogExp2;
  teleports: TeleportPoint[];
  teleport(point: TeleportPoint): void;
  rebuildPost(): void;
  setQuality(preset: QualityPreset): void;
  quality: QualityPreset;
  seed: string;
}

export function createDebugPanel(deps: DebugPanelDeps): GUI {
  const gui = new GUI({ title: 'Small Light debug' });

  const world = gui.addFolder('World');
  const tp = { target: deps.teleports[0]?.label ?? '', go: () => {
    const point = deps.teleports.find((t) => t.label === tp.target);
    if (point) deps.teleport(point);
  } };
  world.add(tp, 'target', deps.teleports.map((t) => t.label)).name('teleport to');
  world.add(tp, 'go').name('teleport');
  world.add(tuning.origin, 'rebaseDistance', 500, 6000, 100).name('rebase distance (m)');

  const fly = gui.addFolder('Fly camera');
  fly.add(tuning.debugFly, 'speed', 5, 400, 1).name('speed (m/s)');
  fly.add(tuning.debugFly, 'fastMultiplier', 1, 40, 1).name('shift multiplier');

  const render = gui.addFolder('Render');
  const q = { quality: deps.quality };
  render.add(q, 'quality', QUALITY_PRESETS).onChange((v: QualityPreset) => deps.setQuality(v));
  render.add(tuning.fog, 'enabled').name('fog').onChange((on: boolean) => {
    deps.scene.fog = on ? deps.fog : null;
  });
  render.add(tuning.fog, 'density', 0, 0.001, 0.00001).name('fog density').onChange((d: number) => {
    deps.fog.density = d;
  });
  render.add(tuning.bloom, 'enabled').name('bloom').onChange(deps.rebuildPost);
  render.add(tuning.bloom, 'intensity', 0, 4, 0.05).name('bloom intensity').onChange(deps.rebuildPost);
  render.add(tuning.bloom, 'threshold', 0, 2, 0.01).name('bloom threshold').onChange(deps.rebuildPost);
  render.add(tuning.vignette, 'enabled').name('vignette').onChange(deps.rebuildPost);

  const seedFolder = gui.addFolder('Seed');
  const seed = { seed: deps.seed, reload: () => {
    const url = new URL(location.href);
    url.searchParams.set('seed', seed.seed);
    location.href = url.toString();
  } };
  seedFolder.add(seed, 'seed');
  seedFolder.add(seed, 'reload').name('reload with seed');

  render.close();
  seedFolder.close();
  return gui;
}
