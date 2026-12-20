import GUI from 'lil-gui';
import { MathUtils, Vector3 } from 'three';
import type { FogExp2, Scene } from 'three';
import type { PlayerCamera } from '../player/playerCamera';
import type { QualityPreset } from '../tuning';
import { QUALITY_PRESETS, tuning } from '../tuning';
import type { TeleportDef } from '../world/district';
import type { Train } from '../world/train';
import type { UpdraftField } from '../world/updrafts';

/**
 * `?debug` panel (GDD 13): frame time (StatsOverlay), teleport, fog, quality, seed, plus M1 movement
 * tools. Per-district wake arrives with M2 and creature spawning with M5.
 */
export interface DebugPanelDeps {
  scene: Scene;
  fog: FogExp2;
  quality: QualityPreset;
  seed: string;
  teleports: TeleportDef[];
  teleport(absolute: Vector3, yaw: number): void;
  launchGlide(): void;
  triggerCatch(): void;
  stumble(): void;
  updrafts: UpdraftField;
  trains: Train[];
  camera: PlayerCamera;
  freeCamera: { get(): boolean; set(on: boolean): void };
  rebuildPost(): void;
  setQuality(preset: QualityPreset): void;
  saveSettings(): void;
}

export function createDebugPanel(deps: DebugPanelDeps): GUI {
  const gui = new GUI({ title: 'Small Light debug' });

  const world = gui.addFolder('World');
  const tp = {
    target: deps.teleports[0]?.label ?? '',
    go: () => {
      const t = deps.teleports.find((x) => x.label === tp.target);
      if (t) deps.teleport(new Vector3(...t.position), MathUtils.degToRad(t.yawDeg));
    },
  };
  world.add(tp, 'target', deps.teleports.map((t) => t.label)).name('teleport to');
  world.add(tp, 'go').name('teleport');
  world.add(deps, 'launchGlide').name('launch cruise glide (300 m)');
  const cam = { free: deps.freeCamera.get() };
  world.add(cam, 'free').name('free camera (F)').onChange((v: boolean) => deps.freeCamera.set(v)).listen();
  setInterval(() => (cam.free = deps.freeCamera.get()), 250);
  world.add(deps.updrafts, 'enabled').name('updrafts');
  const train = deps.trains[0];
  if (train) world.add(train, 'speed', 0, 60, 1).name('train speed (m/s)');
  world.add(tuning.origin, 'rebaseDistance', 500, 6000, 100).name('rebase distance (m)');

  const move = gui.addFolder('Movement');
  move.add(deps, 'triggerCatch').name('trigger soft catch');
  move.add(deps, 'stumble').name('stumble (creature bump)');
  move.add(tuning.glide, 'cruiseSpeed', 10, 30, 0.5).name('cruise speed');
  move.add(tuning.glide, 'cruiseSinkRate', 0.3, 4, 0.1).name('cruise sink');
  move.add(tuning.glide, 'pullUpEfficiency', 0.3, 1, 0.05).name('pull-up efficiency');
  move.add(tuning.glide, 'pitchRateDeg', 20, 200, 5).name('pitch rate (°/s)');
  move.add(tuning.glide, 'mousePitchGain', 0.2, 3, 0.1).name('mouse pitch gain');
  move.add(tuning.glide, 'mouseYawGain', 0.2, 3, 0.1).name('mouse yaw gain');
  move.add(tuning.grounded, 'walkSpeed', 1, 6, 0.1).name('walk speed');
  move.add(deps.camera, 'reduceMotion').name('reduce motion').onChange(deps.saveSettings);

  const fly = gui.addFolder('Free camera');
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
  const seed = {
    seed: deps.seed,
    reload: () => {
      const url = new URL(location.href);
      url.searchParams.set('seed', seed.seed);
      location.href = url.toString();
    },
  };
  seedFolder.add(seed, 'seed');
  seedFolder.add(seed, 'reload').name('reload with seed');

  move.close();
  fly.close();
  render.close();
  seedFolder.close();
  return gui;
}
