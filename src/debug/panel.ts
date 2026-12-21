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
  /** Glide Trials (trials doc, Debug panel additions; D124, D141-D145). */
  trials?: TrialsDebugDeps;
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

export interface TrialsDebugDeps {
  tiers: TeleportDef[];
  landmarks: TeleportDef[];
  cap: number;
  bar(): number;
  setBar(seconds: number): void;
  giveChain(n: number): void;
  hud: { get(): boolean; set(shown: boolean): void };
  rings: { showIds: boolean; showCones: boolean };
  hueAudit: { get(): boolean; set(on: boolean): void; share(): number | null };
  restartTimes(): readonly number[];
  openGlyphs(): void;
  openBench(): void;
}

export function createDebugPanel(deps: DebugPanelDeps): GUI {
  const gui = new GUI({ title: 'Small Light debug' });

  if (deps.trials) addTrialsFolder(gui, deps, deps.trials);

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
  addMovementPass(move);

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

/** Glide Trials: teleports by tier and landmark, the bar, a chain, the HUD, ring views and measurement. */
function addTrialsFolder(gui: GUI, deps: DebugPanelDeps, t: TrialsDebugDeps): void {
  const f = gui.addFolder('Glide Trials');
  const go = (list: TeleportDef[], label: string) => {
    const x = list.find((d) => d.label === label);
    if (x) deps.teleport(new Vector3(...x.position), MathUtils.degToRad(x.yawDeg), x.glide);
  };
  const tp = { tier: t.tiers[0]?.label ?? '', landmark: t.landmarks[0]?.label ?? '' };
  f.add(tp, 'tier', t.tiers.map((x) => x.label)).name('tier').onChange((v: string) => go(t.tiers, v));
  f.add({ go: () => go(t.tiers, tp.tier) }, 'go').name('teleport to tier');
  f.add(tp, 'landmark', t.landmarks.map((x) => x.label)).name('landmark').onChange((v: string) => go(t.landmarks, v));
  f.add({ go: () => go(t.landmarks, tp.landmark) }, 'go').name('teleport to landmark');

  const run = { bar: t.bar(), chain: tuning.trials.debug.chain };
  f.add(run, 'bar', 0, t.cap, 0.5).name('set time bar (s)').onChange((v: number) => t.setBar(v));
  setInterval(() => (run.bar = t.bar()), 500);
  f.add(run, 'chain', 1, 30, 1).name('chain to give');
  f.add({ give: () => t.giveChain(run.chain) }, 'give').name('give chain');

  const views = { hud: t.hud.get(), audit: t.hueAudit.get() };
  f.add(views, 'hud').name('HUD').onChange((v: boolean) => t.hud.set(v));
  f.add(t.rings, 'showIds').name('ring IDs');
  f.add(t.rings, 'showCones').name('ring approach cones');
  f.add(views, 'audit').name('hue audit (rings hidden)').onChange((v: boolean) => t.hueAudit.set(v));

  const read = { audit: '-', restart: '-' };
  f.add(read, 'audit').name('lime pixels').disable().listen();
  f.add(read, 'restart').name('restart from results').disable().listen();
  setInterval(() => {
    const share = t.hueAudit.share();
    read.audit = share === null ? '-' : `${(share * 100).toFixed(3)} %`;
    const times = t.restartTimes();
    read.restart = times.length ? `${times.at(-1)!.toFixed(0)} ms (max ${Math.max(...times).toFixed(0)}, ${times.length}×)` : '-';
  }, 500);
  f.add(t, 'openGlyphs').name('glyph sheet (new tab)');
  f.add(t, 'openBench').name('bench (new tab)');
}

/** The trials movement pass (D157-D161): a slider for every value it added or overrode. */
function addMovementPass(parent: GUI): void {
  const f = parent.addFolder('Movement pass (D157-D161)');
  const gl = tuning.glide;
  const glide = f.addFolder('Heavier glider (D157)');
  glide.add(gl, 'handsOffSpeedShare', 0.2, 1, 0.05).name('hands-off speed (share of cruise)');
  glide.add(gl, 'turnDragPerRad', 0, 15, 0.5).name('turn drag (m/s² per rad bank)');
  glide.add(gl, 'minSpeed', 6, 30, 0.5).name('stall speed');
  glide.add(gl, 'stallRecoverySpeed', 8, 34, 0.5).name('stall recovery speed');
  glide.add(gl, 'highSpeedDrag', 0, 1, 0.01).name('high-speed drag');
  const fa = tuning.falling;
  const tuck = f.addFolder('Tucked dive (D157)');
  tuck.add(fa, 'tuckDive').name('furl starts a tucked dive');
  tuck.add(fa, 'tuckGravityMultiplier', 1, 4, 0.05).name('tuck gravity ×');
  tuck.add(fa, 'tuckTerminalSpeed', 60, 200, 1).name('tuck terminal (m/s)');
  tuck.add(fa, 'tuckPitchTime', 0.05, 1.5, 0.05).name('nose-down time (s)');
  const aw = tuning.audio.wind;
  tuck.add(aw, 'tuckGain', 0, 1, 0.01).name('tuck sound gain');
  tuck.add(aw, 'tuckDuration', 0.05, 1.5, 0.01).name('tuck sound length (s)');
  tuck.add(aw.tuckFreq, '0', 50, 4000, 10).name('tuck sound from (Hz)');
  tuck.add(aw.tuckFreq, '1', 50, 8000, 10).name('tuck sound to (Hz)');
  const wall = f.addFolder('Wall unfurl (D158)');
  wall.add(tuning.wall, 'unfurlPush', 0, 12, 0.1).name('push off wall (m/s)');
  wall.add(tuning.wall, 'runCooldown', 0, 2, 0.05).name('re-run cooldown (s)');
  const gr = tuning.grapple;
  const rope = f.addFolder('Rope tension (D159)');
  rope.add(gr, 'tensionFrom', 0, 1, 0.01).name('tension starts (dist/length)');
  rope.add(gr, 'tensionTo', 0.5, 1.2, 0.01).name('tension full (dist/length)');
  rope.add(gr, 'sagShare', 0, 0.5, 0.01).name('slack sag (share of length)');
  rope.add(gr, 'sagMax', 0, 20, 0.5).name('slack sag max (m)');
  rope.add(gr, 'vibrateAmplitude', 0, 0.5, 0.01).name('vibration (m)');
  rope.add(gr, 'vibrateHz', 1, 60, 1).name('vibration (Hz)');
  rope.add(gr, 'tugDistance', 0, 2, 0.05).name('taut camera tug (m)');
  rope.add(gr, 'tugTime', 0.05, 1, 0.05).name('taut tug time (s)');
  rope.add(gr, 'rumbleTautStrong', 0, 1, 0.05).name('taut rumble strong');
  rope.add(gr, 'rumbleTautWeak', 0, 1, 0.05).name('taut rumble weak');
  rope.add(gr, 'rumbleTautMs', 0, 500, 10).name('taut rumble (ms)');
  rope.add(gr, 'rumbleTensionWeak', 0, 1, 0.05).name('tension rumble');
  rope.add(gr, 'rumbleTensionMs', 20, 500, 10).name('tension rumble period (ms)');
  rope.addColor(tuning.avatar, 'ropeTautColor').name('taut rope color');
  const ar = tuning.audio.rope;
  rope.add(ar.creakRate, '0', 0, 20, 0.5).name('creaks/s at start');
  rope.add(ar.creakRate, '1', 0, 30, 0.5).name('creaks/s at full');
  rope.add(ar, 'creakPitchOctaves', 0, 3, 0.1).name('creak/hum rise (octaves)');
  const sling = f.addFolder('Sling release (D160)');
  sling.add(gl, 'releaseFadeTime', 0, 2, 0.05).name('swing carry fade (s)');
  const d = tuning.debug;
  sling.add(d, 'flightVectors').name('show velocity / angular velocity');
  sling.add(d, 'velocityScale', 0.01, 1, 0.01).name('velocity arrow (m per m/s)');
  sling.add(d, 'angularScale', 0.5, 20, 0.5).name('angular arrow (m per rad/s)');
  const st = tuning.streaks;
  const flow = f.addFolder('Wind direction (D161)');
  flow.add(st, 'crossFlowGain', 0, 6, 0.1).name('streak cross-flow gain');
  flow.add(st, 'bankFlow', 0, 3, 0.05).name('streak bank flow');
  flow.add(st, 'flowResponse', 0.5, 30, 0.5).name('flow smoothing (1/s)');
  flow.add(aw, 'pan', 0, 1, 0.05).name('wind pan');
  flow.add(aw, 'flowOctaves', 0, 2, 0.05).name('wind up/down pitch (octaves)');
  f.close();
}
