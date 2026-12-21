import { MathUtils, Scene, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import { CameraRig } from './core/camera';
import { FloatingOrigin } from './core/floatingOrigin';
import { Input } from './core/input';
import type { Action } from './core/input';
import { Loop } from './core/loop';
import { Rng, seedFromSearch } from './core/rng';
import { clearSave, loadSave, loadSettings, writeSave, writeSettings } from './core/save';
import { DEFAULT_WORLD, worlds } from './data/worlds';
import { FlyCam } from './debug/flyCam';
import type { StatsOverlay } from './debug/stats';
import { Avatar } from './player/avatar';
import { Player } from './player/player';
import type { ViewInfo } from './player/player';
import { PlayerCamera } from './player/playerCamera';
import { AimMote, Gust, ScreenFade, SpeedStreaks } from './render/effects';
import { Wind } from './audio/wind';
import { RopeSounds } from './audio/rope';
import { WorldLighting } from './render/lighting';
import { PostChain } from './render/post';
import { detectQuality, parseQuality, pixelRatioFor } from './render/quality';
import { applyFog, createRenderer } from './render/renderer';
import type { QualityPreset } from './tuning';
import { tuning } from './tuning';
import { showFatal, showTitle } from './ui/title';
import { PauseMenu } from './ui/pauseMenu';
import { buildDistrictVisuals } from './world/districtVisuals';
import { carryOnPlatform } from './world/platforms';
import { buildWorld, districtAt } from './world/world';
import { Doors, buildDoorVisuals } from './world/doors';
import { buildChalkVisuals } from './trail/chalk';
import { buildLeftThings } from './trail/leftThings';
import type { LightingZone } from './render/lighting';
import { NodeInteraction, WakeField } from './wake/wakeField';
import { fillTestVolumes, updateWakeUniforms } from './wake/wakeMaterial';
import { NodeVisuals } from './wake/nodeVisuals';
import { WakeSounds } from './audio/wakeSounds';
import { NodeHums } from './audio/nodeHum';
import { SuperstructureVisuals, windowClock } from './world/superstructure/visuals';
import { applyWake } from './wake/wakeMaterial';
import { HazeLayers } from './render/haze';
import { DriftParticles } from './render/particles';
import { TrialsMode } from './trials/trials';
import { applyProfile } from './trials/profile';
import { RingDebug } from './debug/trialsDebug';
import { FlightVectors } from './debug/flightVectors';
import { HueAuditEffect, auditShare } from './render/hueAudit';
import type { Bench } from './debug/bench';
import { LivingVisuals } from './living/visuals';
import { Whoosh } from './audio/whoosh';
import { signClock } from './city/signMaterial';

const ACTIONS: Action[] = ['jump', 'grapple', 'stride', 'recover', 'interact'];

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const seed = seedFromSearch(location.search);
  const settings = loadSettings();
  let quality: QualityPreset = parseQuality(params.get('quality')) ?? settings.quality ?? detectQuality();
  tuning.input.invertY = settings.invertY;
  const baseSensitivity = tuning.input.mouseSensitivity;
  tuning.input.mouseSensitivity = baseSensitivity * settings.mouseSensitivity;

  const container = document.getElementById('app');
  if (!container) throw new Error('#app missing');
  // ?glyphs: the sign script's glyph sheet, a debug page of its own (D145).
  if (params.has('glyphs')) {
    const { showGlyphSheet } = await import('./debug/glyphSheet');
    showGlyphSheet(container);
    return;
  }

  let renderer: WebGLRenderer;
  try {
    renderer = createRenderer(container);
  } catch {
    showFatal('Small Light needs WebGL 2. Please try a recent desktop version of Chrome, Firefox or Safari.');
    return;
  }
  renderer.setPixelRatio(pixelRatioFor(quality));

  // World (D68): the Dark Hull and the Dormant Hall by default, ?world=chamber for the M1.5 superstructure, ?world=range for the old box.
  const worldId = params.get('world') ?? DEFAULT_WORLD;
  const worldDef = worlds[worldId] ?? worlds[DEFAULT_WORLD]!;
  const districts = worldDef.districts;
  // Glide Trials (glide-trials branch): its tuning profile goes over the story values for this mode only (D107).
  const trialsLayout = worldDef.trials ?? null;
  if (trialsLayout) applyProfile(tuning as unknown as Record<string, unknown>, tuning.trials.overrides);
  // ?bench: a scripted camera through Lantern City's tiers, measured (D142).
  const benchMode = params.has('bench') && trialsLayout?.city !== undefined;
  const rng = new Rng(seed);
  const scene = new Scene();
  const fog = applyFog(scene);
  const lighting = new WorldLighting(scene, fog);
  const rig = new CameraRig(container.clientWidth / Math.max(1, container.clientHeight));
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  // `?living=0` builds Lantern City without its moving life, for A/B benches (D151).
  const world = buildWorld(params.get('living') === '0' ? { ...worldDef, living: undefined } : worldDef, origin, rng, seed);
  scene.add(world.colliderAnchor);

  // The wake (GDD 7): saved nodes start awake with no wave.
  // A trial always starts on the Launch Ledge, with nothing carried over (D108).
  const save = trialsLayout ? null : loadSave(seed, undefined, worldDef.id);
  // D81: each node's wave lights only its own district.
  const nodeDistrict = new Map(districts.flatMap((d, i) => (d.nodes ?? []).map((n) => [n.id, i + 1] as const)));
  const wake = new WakeField({ nodes: districts.flatMap((d) => d.nodes ?? []) }, (id) => nodeDistrict.get(id) ?? 0);
  let simTime = 0;
  wake.restore(save?.activatedNodes ?? [], simTime);
  const interaction = new NodeInteraction(wake);
  const visuals = world.districts.map((d, i) => buildDistrictVisuals(scene, d, origin, rng.fork(`visuals:${d.def.id}`), wake, i + 1, world.updrafts));
  // M1.5: the streamed superstructure, its far silhouettes in haze, and drifting dust (D94-D100).
  const hostIndex = districts.findIndex((d) => d.superstructure);
  const superVisuals = world.superstructure
    ? new SuperstructureVisuals(scene, world.superstructure, origin, {
        palette: districts[hostIndex]!.palette,
        applyWake: (m, l) => applyWake(m, { ...l, district: hostIndex + 1 }),
        quality,
      })
    : null;
  const haze = world.superstructure ? new HazeLayers(scene, rng.fork('haze'), origin) : null;
  const particles = world.superstructure ? new DriftParticles(scene, rng.fork('particles'), origin, quality) : null;
  // T3: the living city's traffic, trains, elevators and people.
  const livingVisuals = world.living ? new LivingVisuals(scene, world.living, origin, world.trains) : null;
  // Blimp billboards are sign quads: the cells' signs leave room for them under the 600 budget.
  if (livingVisuals && superVisuals) superVisuals.signReserve = livingVisuals.blimps.signQuads;
  // D162: people stand on the cells' bridges, ledges, girders and roofs as they stream in.
  if (livingVisuals && superVisuals) superVisuals.onPart = (id, part, i, j, k, prims) => livingVisuals.crowds.setPart(id, part, i, j, k, prims);
  const nodeVisuals = new NodeVisuals(scene, wake, origin, (districts.find((d) => d.nodes?.length) ?? districts[0]!).palette);

  // The child's trail (GDD 10) and small doors (GDD 6). Doors that were opened stay open.
  for (const d of districts) {
    if (d.trail) buildChalkVisuals(scene, d.trail, world.collision, origin, `${seed}:${d.id}`);
    if (d.leftThings) buildLeftThings(scene, d.leftThings, origin);
  }
  const doors = new Doors(
    districts.flatMap((d) => d.doors ?? []),
    (id) => world.openDoor(id),
    save?.openedDoors ?? [],
  );
  const doorVisuals = districts.filter((d) => d.doors?.length).map((d) => buildDoorVisuals(scene, doors, d.doors!, origin, d.palette));
  /** Lighting zones (M3): the mood of the district the camera is in, and how far it has woken. */
  const zone: LightingZone = { wake: 0 };
  const zoneFor = (abs: Vector3): LightingZone | null => {
    const city = trials?.zone(abs);
    if (city) return city;
    const d = districtAt(districts, abs);
    if (!d || !d.lighting) return null;
    zone.dormant = d.lighting;
    zone.awake = d.lightingAwake;
    zone.wake = Math.max(0, ...(d.nodes ?? []).map((n) => wake.nodeProgress(n.id, simTime)));
    return zone;
  };
  const post = new PostChain(renderer, scene, rig.camera, quality);
  const input = new Input(renderer.domElement);

  // Player, restored to the last safe ground if there is a save.
  const spawnYaw = MathUtils.degToRad(worldDef.spawn.yawDeg);
  const start = save?.lastSafe ? new Vector3(...save.lastSafe) : new Vector3(...worldDef.spawn.position);
  const player = new Player(
    {
      collision: world.collider,
      updrafts: world.updrafts,
      towables: world.towables,
      origin,
      catchAltitude: worldDef.catchAltitude,
      deepDraft: worldDef.deepDraft,
      boundsMin: world.boundsMin,
      boundsMax: world.boundsMax,
    },
    start,
    spawnYaw,
  );
  rig.yaw = spawnYaw;
  rig.pitch = -0.2;
  const playerCamera = new PlayerCamera(rig, world.statics);
  playerCamera.reduceMotion = settings.reduceMotion;
  const avatar = new Avatar(scene, world.statics);
  // The first frame shows the whole superstructure in range, and collision is ready under the feet.
  world.superstructure?.update(player.position, Infinity);
  superVisuals?.prime(player.position);
  const gust = new Gust(scene, rng.fork('gust'));
  const fade = new ScreenFade();
  player.onCatchTeleport = (p) => gust.trigger(p);

  // Glide Trials T1: rings, the time bar, the run and quick restart.
  const trials: TrialsMode | null = trialsLayout
    ? new TrialsMode(trialsLayout, {
        scene,
        origin,
        player,
        avatar,
        carriers: world.carriers,
        onRestart: () => {
          rig.yaw = trials!.spawnYaw;
          rig.pitch = -0.2;
          world.superstructure?.update(player.position, Infinity);
          origin.update(player.position);
          if (started && !paused && !document.pointerLockElement) input.requestPointerLock();
        },
      })
    : null;

  /** Saves woken nodes and the last safe ground (GDD 7). */
  const writeNow = () =>
    !trialsLayout &&
    writeSave({
      version: 1,
      seed,
      world: worldDef.id,
      activatedNodes: [...wake.activated],
      openedDoors: doors.opened,
      lastSafe: player.lastSafe.toArray() as [number, number, number],
    });
  /** Debug: fill every wake volume slot, to measure the shader's cost (M2 acceptance). */
  const wakeDebug = { testVolumes: false };
  const cameraAbs = new Vector3();
  const zoneProbe = new Vector3();

  // Debug free camera (F with ?debug).
  const fly = new FlyCam(rig, input, player.position.clone().add(new Vector3(0, 3, 6)));
  let freeCamera = false;

  origin.onRebase((s) => {
    player.onRebase(s);
    playerCamera.onRebase(s);
    avatar.onRebase(s);
    gust.shift(s);
    fly.onRebase(s);
  });
  origin.update(player.position);

  const view: ViewInfo = { yaw: rig.yaw, forward: new Vector3(0, 0, -1), origin: rig.camera.position };
  const updateView = () => {
    view.yaw = rig.yaw;
    rig.forward(view.forward);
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
    superVisuals?.setQuality(preset);
    particles?.setQuality(preset);
    resize();
    settings.quality = preset;
    writeSettings(settings);
  };

  const setFreeCamera = (on: boolean) => {
    freeCamera = on;
    if (on) fly.teleport(rig.camera.position.clone());
  };

  // Backtick tuning panel: every value in tuning.ts, live, with copy to clipboard (dev builds or ?debug).
  if (debug || import.meta.env.DEV) {
    const { createTuningPanel } = await import('./debug/tuningPanel');
    createTuningPanel();
  }

  // Glide Trials debug views (D141, D144): ring IDs and cones, and the hue audit.
  let ringDebug: RingDebug | null = null;
  let hueAudit: HueAuditEffect | null = null;
  let auditShareNow: number | null = null;
  const auditBuffer = { data: null as Uint8Array | null };
  let auditFrame = 0;
  const setHueAudit = (on: boolean) => {
    if (!trials || on === (hueAudit !== null)) return;
    hueAudit = on ? new HueAuditEffect() : null;
    post.audit = hueAudit;
    post.rebuild();
    trials.visuals.hidden = on;
    auditShareNow = null;
  };
  let bench: Bench | null = null;

  let stats: StatsOverlay | null = null;
  let flightVectors: FlightVectors | null = null;
  if (debug) {
    const [{ StatsOverlay }, { createDebugPanel }] = await Promise.all([import('./debug/stats'), import('./debug/panel')]);
    stats = new StatsOverlay();
    flightVectors = new FlightVectors(scene);
    if (trials) ringDebug = new RingDebug(scene, trials.rings.rings, origin);
    const landmarkIds = new Set(trialsLayout?.city?.landmarks.map((l) => l.id) ?? []);
    const openWith = (set: Record<string, string>) => {
      const url = new URL(location.href);
      for (const [k, v] of Object.entries(set)) url.searchParams.set(k, v);
      window.open(url.toString(), '_blank');
    };
    createDebugPanel({
      trials:
        trials && ringDebug
          ? {
              tiers: world.teleports.filter((t) => t.label.startsWith('tier:')),
              landmarks: world.teleports.filter((t) => landmarkIds.has(t.label)),
              cap: tuning.trials.run.cap,
              bar: () => trials.run.bar,
              setBar: (v) => trials.debugSetBar(v),
              giveChain: (n) => trials.debugGiveChain(n),
              hud: { get: () => !(trials.hud?.debugHidden ?? false), set: (v) => trials.hud && (trials.hud.debugHidden = !v) },
              rings: ringDebug,
              hueAudit: { get: () => hueAudit !== null, set: setHueAudit, share: () => auditShareNow },
              restartTimes: () => trials.restartTimes,
              openGlyphs: () => openWith({ glyphs: '' }),
              openBench: () => openWith({ bench: '', quality }),
            }
          : undefined,
      scene,
      fog,
      quality,
      seed,
      teleports: world.teleports,
      teleport: (abs, yaw, glide) => {
        if (freeCamera) fly.teleport(origin.toLocal(abs));
        else if (glide) player.startGlide(abs, tuning.glide.cruiseSpeed, yaw);
        else player.teleport(abs, yaw);
        rig.yaw = yaw;
        origin.update(freeCamera ? fly.position : player.position);
      },
      besideTrain: () => {
        const car = world.trains[0]?.cars[1];
        if (!car) return;
        const p = car.getPoint(new Vector3()).add(origin.offset);
        const v = car.getVelocity(new Vector3());
        const right = new Vector3(-v.z, 0, v.x).normalize();
        player.startGlide(p.addScaledVector(right, tuning.debug.besideTrainOffset[0]).add(new Vector3(0, tuning.debug.besideTrainOffset[1], 0)), Math.max(tuning.glide.cruiseSpeed, v.length()), Math.atan2(-v.x, -v.z));
        origin.update(player.position);
      },
      launchGlide: () => {
        player.startGlide(new Vector3(worldDef.spawn.position[0], worldDef.spawn.position[1] + 40, worldDef.spawn.position[2] - 110), tuning.glide.cruiseSpeed, 0);
        origin.update(player.position);
      },
      triggerCatch: () => player.startCatch(),
      stumble: () => player.stumble(player.position.clone().add(new Vector3(0, 0, -5).applyAxisAngle(new Vector3(0, 1, 0), player.heading))),
      updrafts: world.updrafts,
      trains: world.trains,
      camera: playerCamera,
      freeCamera: { get: () => freeCamera, set: setFreeCamera },
      rebuildPost: () => post.rebuild(),
      setQuality,
      saveSettings: () => writeSettings({ ...settings, reduceMotion: playerCamera.reduceMotion }),
      wake: {
        nodes: wake.nodes.map((n) => n.id),
        activate: (id) => {
          if (wake.activate(id, simTime)) writeNow();
        },
        setLevel: (fraction) => {
          // D12: wake the first share of nodes at once, no wave.
          const count = Math.round(fraction * wake.nodes.length);
          wake.reset();
          wake.restore(wake.nodes.slice(0, count).map((n) => n.id), simTime);
          writeNow();
        },
        level: () => wake.districtWake,
        testVolumes: wakeDebug,
      },
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyF' && !e.repeat) setFreeCamera(!freeCamera);
    });
    Object.assign(window, {
      __sl: { scene, renderer, rig, origin, player, world, doors, playerCamera, input, stats, tuning, view, fly, setFreeCamera, wake, interaction, wakeDebug, simTime: () => simTime, writeNow, trials },
    });
  }

  const streaks = new SpeedStreaks(scene, new Rng(seed).fork('streaks'));
  const aimMote = new AimMote(scene);
  const aimPoint = new Vector3();
  const aimNormal = new Vector3();
  let wind: Wind | null = null;
  let rope: RopeSounds | null = null;
  let whoosh: Whoosh | null = null;
  let wakeSounds: WakeSounds | null = null;
  let hums: NodeHums | null = null;
  wake.events = {
    // The swell builds for as long as the wave travels to its radius.
    onActivate: (n) => wakeSounds?.wake(n.wakeRadius / tuning.activation.waveSpeed),
    onEcho: (v) => wakeSounds?.echo(v.center.distanceTo(cameraAbs)),
  };
  const heard = { shots: 0, ties: 0, releases: 0, tucks: 0, taut: 0 };
  const flowVelocity = new Vector3();
  const tugDir = new Vector3();
  let tensionRumble = 0;

  // Pause (GDD 12): Esc (leaving pointer lock) or Start opens the menu; the world stops while it is open.
  let started = false;
  let paused = false;
  const pauseMenu = new PauseMenu(
    {
      masterVolume: settings.masterVolume,
      mouseSensitivity: settings.mouseSensitivity,
      invertY: settings.invertY,
      reduceMotion: settings.reduceMotion,
      quality,
    },
    {
      onResume: () => setPaused(false),
      onChange: (s) => {
        settings.masterVolume = s.masterVolume;
        settings.mouseSensitivity = s.mouseSensitivity;
        settings.invertY = s.invertY;
        settings.reduceMotion = s.reduceMotion;
        tuning.input.mouseSensitivity = baseSensitivity * s.mouseSensitivity;
        tuning.input.invertY = s.invertY;
        playerCamera.reduceMotion = s.reduceMotion;
        wind?.setVolume(s.masterVolume);
        if (s.quality !== quality) setQuality(s.quality);
        else writeSettings(settings);
      },
      onRestart: () => {
        if (trials) {
          trials.restart(input);
          setPaused(false);
          return;
        }
        clearSave(seed, undefined, worldDef.id);
        location.reload();
      },
    },
  );
  const setPaused = (on: boolean) => {
    if (on === paused) return;
    paused = on;
    wind?.suspend(on);
    if (on) {
      pauseMenu.show();
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      pauseMenu.hide();
      input.requestPointerLock();
    }
  };
  document.addEventListener('pointerlockchange', () => {
    // The trials results free the cursor for their button: not a pause.
    if (started && !document.pointerLockElement && !freeCamera && !trials?.wantsCursor) setPaused(true);
  });
  let savedVersion = player.lastSafeVersion;
  let saveTimer = 0;
  let time = 0;
  const interp = new Vector3();
  const ropeTarget = new Vector3();

  const loop = new Loop({
    beginFrame(dt) {
      renderer.info.reset();
      if (bench) {
        bench.beginFrame();
        bench.place();
      }
      input.update(dt);
      if (input.consumePressed('pause') && started) setPaused(!paused);
      if (paused) {
        input.look.set(0, 0);
        return;
      }
      // Mouse look steers the glider in flight (and on the rope), and orbits the camera otherwise.
      if (!freeCamera && (player.state === 'gliding' || player.state === 'towed')) player.queueLook(input.look.x, input.look.y);
      else if (!freeCamera) rig.addLook(input.look);
      updateView();
    },
    fixedUpdate(dt) {
      if (paused) return;
      simTime += dt;
      world.fixedUpdate(dt, player.position);
      origin.rebaseDistance = tuning.origin.rebaseDistance;
      // Collision is built ahead around the wanderer, even under the free camera, which never collides (M1.5).
      world.superstructure?.update(player.position);
      if (freeCamera) {
        fly.fixedUpdate(dt);
        origin.update(fly.position);
        return;
      }
      // Furnace columns start as the valve's wave reaches them (M4); platforms carry whoever stands on them.
      world.updrafts.gate(wake, simTime, dt);
      trials?.beforeStep(dt, input);
      carryOnPlatform(world.collider, player.position, player.state === 'grounded');
      player.fixedUpdate(dt, input, view);
      // Rings are tested before the origin moves, so both ends of the step share one frame.
      trials?.afterStep(dt);
      // A vehicle passing within 10 m: a whoosh and a flare of the speed streaks (T3).
      const miss = world.living?.nearMiss(player.position, player.velocity) ?? 0;
      if (miss > 0) {
        whoosh?.play(miss);
        streaks.kick(tuning.trials.living.nearMissStreak.speed, tuning.trials.living.nearMissStreak.time);
      }
      origin.update(player.position);
      // Small doors grind open as the wanderer nears (D69); saved once passable.
      if (doors.fixedUpdate(dt, cameraAbs.copy(player.position).add(origin.offset))) writeNow();
      if (doors.started) wakeSounds?.door(tuning.doors.openTime);
      // Hold Interact beside a dormant node (GDD 7). Saved at once (step 4).
      const woke = interaction.update(dt, simTime, cameraAbs.copy(player.position).add(origin.offset), player.state === 'grounded', input.isDown('interact'));
      if (woke) writeNow();
    },
    render(dt, alpha) {
      time += dt;
      interp.lerpVectors(player.previous, player.position, alpha);
      if (bench) {
        rig.applyRotation();
        rig.camera.position.copy(fly.position);
      } else if (freeCamera) {
        fly.render(alpha);
      } else {
        const idle = input.move.lengthSq() === 0 && input.look.lengthSq() === 0 && !ACTIONS.some((a) => input.isDown(a));
        playerCamera.update(dt, player, interp, idle);
      }
      updateView();

      const canGrapple = !paused && !freeCamera && player.state !== 'towed' && player.state !== 'recovering' && player.grappleCooldown <= 0;
      const candidate = canGrapple ? player.findGrappleTarget(view) : null;
      const aiming = canGrapple && player.grappleAim(view, aimPoint, aimNormal);
      aimMote.update(dt, rig.camera, aiming ? aimPoint : null, aiming ? aimNormal : null);
      cameraAbs.copy(rig.camera.position).add(origin.offset);
      wake.update(simTime, cameraAbs, dt);
      updateWakeUniforms(wake, simTime, origin.offset);
      if (wakeDebug.testVolumes) fillTestVolumes(rig.camera.position, Infinity);
      nodeVisuals.update(dt, time, interaction);
      superVisuals?.update(rig.camera.position);
      // Signs breathe, scroll and flicker (T3, D154); Reduce motion holds them to a slow breath.
      signClock.uSignTime.value = time;
      signClock.uSignMotion.value = playerCamera.reduceMotion ? 0 : 1;
      const wf = tuning.superstructure.windows;
      windowClock.winTime.value = time;
      windowClock.winFigures.value = [wf.figures, wf.figureRate[0], wf.figureRate[1]];
      livingVisuals?.update(rig.camera.position, alpha / tuning.sim.hz, freeCamera ? null : interp);
      haze?.update(rig.camera.position);
      particles?.update(rig.camera.position, time, freeCamera ? 0 : player.draftLift, dt);
      const sh = tuning.wake.shaft;
      hums?.update(cameraAbs, rig.yaw, wake.activated, 0.5 + 0.5 * Math.sin((time * Math.PI * 2) / sh.breathPeriod));
      wakeSounds?.hum(interaction.charge);
      for (const v of visuals) v.update(dt, time, candidate?.id ?? null);
      for (const v of doorVisuals) v.update();
      avatar.update(dt, player, interp, player.ropeEnd(ropeTarget));
      if (trials) {
        trials.render(dt, rig.camera.position, input);
        if (trials.wantsCursor && document.pointerLockElement) document.exitPointerLock();
      }
      ringDebug?.update(rig.camera);
      gust.update(dt);
      fade.set(player.catchFade);
      // The mood follows the wanderer, not the camera: on the ledge outside the small door the camera
      // is still in the doorway, and the Hull's murk would hide the Hall (the reveal).
      const moodAt = freeCamera ? cameraAbs : zoneProbe.copy(interp).add(origin.offset);
      lighting.update(freeCamera ? null : interp, zoneFor(moodAt), dt);
      // D161: streaks and wind flow against the velocity as the camera sees it.
      if (freeCamera) flowVelocity.set(0, 0, 0);
      else player.flightVelocity(flowVelocity);
      const flying = player.state === 'gliding' || player.state === 'towed';
      streaks.update(dt, rig.camera, freeCamera ? 0 : player.rushSpeed, !playerCamera.reduceMotion && player.airborne, flowVelocity, flying ? player.bank : 0);
      wind?.update(dt, freeCamera ? 0 : player.rushSpeed, player.verticalSpeed, !freeCamera && player.airborne, streaks.flow);
      if (wind && player.tuckEvents !== heard.tucks) wind.tuck();
      if (rope) {
        if (player.shotsFired !== heard.shots) rope.throw();
        if (player.ropeTies !== heard.ties) rope.tie();
        if (player.ropeReleases !== heard.releases) rope.release();
        rope.update(dt, player.ropeTension, player.speed);
      }
      // D159: the rope going taut tugs the view toward the anchor and pulses the gamepad; a tense
      // rope buzzes it lightly.
      const gr = tuning.grapple;
      if (player.ropeTautEvents !== heard.taut && player.ropeEnd(tugDir)) {
        playerCamera.tug(tugDir.sub(player.hand(flowVelocity)));
        input.rumble(gr.rumbleTautStrong, gr.rumbleTautWeak, gr.rumbleTautMs);
      }
      tensionRumble -= dt;
      if (player.ropeTension > 0 && tensionRumble <= 0) {
        tensionRumble = gr.rumbleTensionMs / 1000;
        input.rumble(0, gr.rumbleTensionWeak * player.ropeTension, gr.rumbleTensionMs);
      }
      flightVectors?.update(player, interp);
      heard.shots = player.shotsFired;
      heard.ties = player.ropeTies;
      heard.releases = player.ropeReleases;
      heard.tucks = player.tuckEvents;
      heard.taut = player.ropeTautEvents;

      // Persist the last safe ground (GDD 7), at most every couple of seconds.
      saveTimer += dt;
      if (player.lastSafeVersion !== savedVersion && saveTimer > tuning.catch.safeGroundContactTime) {
        savedVersion = player.lastSafeVersion;
        saveTimer = 0;
        writeNow();
      }

      post.render(dt);
      trials?.frameDrawn();
      if (hueAudit && ++auditFrame % tuning.trials.debug.auditEvery === 0) auditShareNow = auditShare(renderer.getContext() as WebGL2RenderingContext, auditBuffer);
      bench?.endFrame();
      stats?.update(dt, renderer, {
        local: freeCamera ? fly.position : player.position,
        offset: origin.offset,
        rebases: origin.rebaseCount,
        speed: freeCamera ? fly.speed : player.speed,
        extra: [
          `state  ${freeCamera ? 'free camera' : player.displayState}${player.skidTimer > 0 ? ' (skid)' : ''}  air ${player.air.toFixed(1)} m/s`,
          `glide  pitch ${(MathUtils.radToDeg(player.glidePitch)).toFixed(1)}°  bank ${(MathUtils.radToDeg(player.bank)).toFixed(0)}°  fov ${rig.camera.fov.toFixed(1)}`,
          `tow    ${player.tow ? `${player.tow.target.id} ${player.tow.time.toFixed(1)} s` : candidate ? `candidate ${candidate.id}` : '-'}  release ${player.lastReleaseSpeed.toFixed(1)} m/s`,
          ...(trials
            ? [`trial  ${trials.run.phase}  bar ${trials.run.bar.toFixed(1)} s  drain ×${trials.run.drain.toFixed(3)}  chain ${trials.run.chain}  score ${trials.run.score}  rings ${trials.run.ringsTaken}`]
            : []),
          `catch  ${player.catchCount}  safe ${player.lastSafe.toArray().map((v) => v.toFixed(0)).join(', ')}${player.drafting ? `  deep draft ${player.draftLift.toFixed(0)} m/s` : ''}`,
          ...(livingVisuals ? [`living ${livingVisuals.summary()}  near misses ${world.living!.nearMisses}`] : []),
          ...(world.superstructure && superVisuals
            ? [`cells  ${superVisuals.cellCount} drawn  ${superVisuals.instanceCount} instances  ${world.superstructure.collisionCells} colliding  ${world.superstructure.content.size} cached`]
            : []),
          `wake   ${wake.activated.size}/${wake.nodes.length} nodes  volumes ${wake.uploaded.length}/${wake.volumes.length}${wakeDebug.testVolumes ? ' (test: all slots)' : ''}  hold ${interaction.target ? `${interaction.target.id} ${(interaction.charge * 100).toFixed(0)}%` : '-'}  cpu ${wake.lastUpdateMs.toFixed(3)} ms`,
        ],
      });
    },
  });
  loop.start();

  renderer.domElement.addEventListener('click', () => {
    if (paused) setPaused(false);
    else input.requestPointerLock();
  });
  if (benchMode) {
    // The bench flies on its own: no title, no audio, no pointer lock, no HUD.
    const { Bench } = await import('./debug/bench');
    setFreeCamera(true);
    if (trials?.hud) trials.hud.debugHidden = true;
    bench = new Bench({
      quality,
      renderer,
      counts: () => ({ vehicles: livingVisuals?.counts.vehicles ?? 0, people: livingVisuals?.counts.people ?? 0, signs: (superVisuals?.signsDrawn ?? 0) + (livingVisuals?.blimps.signQuads ?? 0) }),
      place: (abs, yaw, pitch) => {
        rig.yaw = yaw;
        rig.pitch = pitch;
        // The wanderer flies just ahead of and below the camera, as in play, so it is drawn and
        // collision streams around it.
        const ahead = rig.forward(new Vector3());
        ahead.y = 0;
        const [fwd, down] = tuning.trials.bench.wanderer;
        player.teleport(ahead.normalize().multiplyScalar(fwd).add(abs).setY(abs.y - down), yaw);
        fly.teleport(origin.toLocal(abs, new Vector3()));
        origin.update(fly.position);
      },
    });
    return;
  }
  await showTitle(save !== null);
  // The title click is the user gesture that lets audio start.
  wind = new Wind(settings.masterVolume);
  rope = new RopeSounds(wind.context, wind.output);
  whoosh = new Whoosh(wind.context, wind.output);
  wakeSounds = new WakeSounds(wind.context, wind.output);
  hums = new NodeHums(wind.context, wind.output, wake.nodes);
  if (debug) Object.assign((window as unknown as { __sl: object }).__sl, { wind, pauseMenu, setPaused });
  started = true;
  input.requestPointerLock();
}

main().catch((err: unknown) => {
  console.error(err);
  showFatal('Small Light could not start. See the browser console for details.');
});
