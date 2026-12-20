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
 * tools, and per-district wake (M2). Creature spawning arrives with M5.
 */
export interface DebugPanelDeps {
  scene: Scene;
  fog: FogExp2;
  quality: QualityPreset;
  seed: string;
  teleports: TeleportDef[];
  teleport(absolute: Vector3, yaw: number, glide?: boolean): void;
  launchGlide(): void;
  /** Starts a glide beside the train, matching its heading, with the view on it. */
  besideTrain(): void;
  triggerCatch(): void;
  stumble(): void;
  updrafts: UpdraftField;
  trains: Train[];
  camera: PlayerCamera;
  freeCamera: { get(): boolean; set(on: boolean): void };
  rebuildPost(): void;
  setQuality(preset: QualityPreset): void;
  saveSettings(): void;
  /** M2: wake the district's nodes (D12). */
  wake: {
    nodes: string[];
    /** Wake one node now, with its wave and echoes. */
    activate(id: string): void;
    /** Set the district's wake: the first share of nodes awake at once, the rest asleep. */
    setLevel(fraction: number): void;
    level(): number;
    testVolumes: { testVolumes: boolean };
  };
}

export function createDebugPanel(deps: DebugPanelDeps): GUI {
  const gui = new GUI({ title: 'Small Light debug' });

  const wake = gui.addFolder('Wake (M2)');
  const wk = { node: deps.wake.nodes[0] ?? '', level: deps.wake.level() };
  wake.add(wk, 'node', deps.wake.nodes).name('node');
  wake.add({ go: () => deps.wake.activate(wk.node) }, 'go').name('wake node (wave)');
  wake.add(wk, 'level', 0, 1, 1 / Math.max(1, deps.wake.nodes.length)).name('district wake (instant)').onFinishChange((v: number) => deps.wake.setLevel(v));
  setInterval(() => (wk.level = deps.wake.level()), 500);
  wake.add(deps.wake.testVolumes, 'testVolumes').name('fill all 24 volume slots (cost test)');

  const world = gui.addFolder('World');
  const tp = {
    target: deps.teleports[0]?.label ?? '',
    go: () => {
      const t = deps.teleports.find((x) => x.label === tp.target);
      if (t) deps.teleport(new Vector3(...t.position), MathUtils.degToRad(t.yawDeg), t.glide);
    },
  };
  world.add(tp, 'target', deps.teleports.map((t) => t.label)).name('teleport to');
  world.add(tp, 'go').name('teleport');
  world.add(deps, 'launchGlide').name('launch cruise glide (300 m)');
  world.add(deps, 'besideTrain').name('glide beside the train');
  const cam = { free: deps.freeCamera.get() };
  world.add(cam, 'free').name('free camera (F)').onChange((v: boolean) => deps.freeCamera.set(v)).listen();
  setInterval(() => (cam.free = deps.freeCamera.get()), 250);
  world.add(deps.updrafts, 'enabled').name('updrafts');
  if (deps.trains.length > 0) {
    world.add(tuning.train, 'crestSpeed', 5, 60, 1).name('train crest speed');
    world.add(tuning.train, 'gravityScale', 0, 2, 0.05).name('train drop pull');
  }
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
  render.add(tuning.fog, 'enabled').name('fog');
  render.add(tuning.fog, 'density', 0, 0.0005, 0.000005).name('fog density');

  // Visibility floor (applies live: WorldLighting re-reads these every frame).
  const light = gui.addFolder('Lighting');
  const L = tuning.lighting;
  light.add(L, 'ambientIntensity', 0, 3, 0.01).name('ambient');
  light.add(L, 'hemisphereIntensity', 0, 4, 0.01).name('hemisphere');
  light.add(L, 'keyIntensity', 0, 4, 0.01).name('key light');
  light.add(L, 'rimStrength', 0, 2, 0.01).name('rim strength');
  light.add(L, 'rimPower', 0.5, 8, 0.1).name('rim sharpness');
  light.addColor(L, 'rimColor').name('rim color');
  light.addColor(L, 'fogColor').name('fog color');
  light.add(L.playerLight, 'intensity', 0, 400, 1).name('player light');
  light.add(L.playerLight, 'distance', 0, 200, 1).name('player light range');
  light.addColor(L.playerLight, 'color').name('player light color');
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
  light.close();
  seedFolder.close();
  return gui;
}
