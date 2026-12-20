import { Color, Scene } from 'three';
import type { Vector3, WebGLRenderer } from 'three';
import { CameraRig } from './core/camera';
import { FloatingOrigin } from './core/floatingOrigin';
import { Input } from './core/input';
import { Loop } from './core/loop';
import { Rng, seedFromSearch } from './core/rng';
import { loadSave, loadSettings, writeSettings } from './core/save';
import { FlyCam } from './debug/flyCam';
import type { StatsOverlay } from './debug/stats';
import { PostChain } from './render/post';
import { detectQuality, parseQuality, pixelRatioFor } from './render/quality';
import { applyFog, createRenderer } from './render/renderer';
import type { QualityPreset } from './tuning';
import { tuning } from './tuning';
import { showFatal, showTitle } from './ui/title';
import { TELEPORTS, buildTestScene } from './world/testScene';

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const seed = seedFromSearch(location.search);
  const settings = loadSettings();
  let quality: QualityPreset = parseQuality(params.get('quality')) ?? settings.quality ?? detectQuality();
  tuning.input.invertY = settings.invertY;
  tuning.input.mouseSensitivity *= settings.mouseSensitivity;

  const container = document.getElementById('app');
  if (!container) throw new Error('#app missing');

  let renderer: WebGLRenderer;
  try {
    renderer = createRenderer(container);
  } catch {
    showFatal('Small Light needs WebGL 2. Please try a recent desktop version of Chrome, Firefox or Safari.');
    return;
  }
  renderer.setPixelRatio(pixelRatioFor(quality));

  const scene = new Scene();
  scene.background = new Color(tuning.fog.color);
  const fog = applyFog(scene);
  const rig = new CameraRig(container.clientWidth / Math.max(1, container.clientHeight));
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const world = buildTestScene(scene, origin, new Rng(seed).fork('m0-test-scene'));
  const post = new PostChain(renderer, scene, rig.camera, quality);
  const input = new Input(renderer.domElement);

  const start = TELEPORTS[0]!.position;
  const fly = new FlyCam(rig, input, origin.toLocal(start));
  rig.pitch = -0.15;
  origin.onRebase((shift) => fly.onRebase(shift));

  const teleportAbsolute = (absolute: Vector3) => {
    fly.teleport(origin.toLocal(absolute));
    origin.update(fly.position);
  };

  const resize = () => {
    const w = container.clientWidth;
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    post.setSize(w, h);
    rig.setAspect(w / h);
  };
  window.addEventListener('resize', resize);
  resize();

  const setQuality = (preset: QualityPreset) => {
    quality = preset;
    renderer.setPixelRatio(pixelRatioFor(preset));
    post.setQuality(preset);
    resize();
    writeSettings({ ...settings, quality: preset });
  };

  let stats: StatsOverlay | null = null;
  if (debug) {
    const [{ StatsOverlay }, { createDebugPanel }] = await Promise.all([import('./debug/stats'), import('./debug/panel')]);
    stats = new StatsOverlay();
    createDebugPanel({
      scene, fog, teleports: TELEPORTS, quality, seed,
      teleport: (p) => teleportAbsolute(p.position),
      rebuildPost: () => post.rebuild(),
      setQuality,
    });
  }

  // Exposed for debugging and automated checks only.
  if (debug) {
    Object.assign(window, { __sl: { scene, renderer, rig, origin, fly, stats, teleportAbsolute, tuning } });
  }

  const loop = new Loop({
    beginFrame(dt) {
      renderer.info.reset();
      input.update(dt);
    },
    fixedUpdate(dt) {
      fly.fixedUpdate(dt);
      origin.rebaseDistance = tuning.origin.rebaseDistance;
      origin.update(fly.position);
    },
    render(dt, alpha) {
      fly.render(alpha);
      world.update(dt);
      post.render(dt);
      stats?.update(dt, renderer, { local: fly.position, offset: origin.offset, rebases: origin.rebaseCount, speed: fly.speed });
    },
  });
  loop.start();

  renderer.domElement.addEventListener('click', () => input.requestPointerLock());
  await showTitle(loadSave(seed) !== null);
  input.requestPointerLock();
}

main().catch((err: unknown) => {
  console.error(err);
  showFatal('Small Light could not start. See the browser console for details.');
});
