import { Vector3 } from 'three';
import type { Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Input } from '../core/input';
import { defaultBindings } from '../core/input';
import type { Avatar } from '../player/avatar';
import type { Player } from '../player/player';
import { tuning } from '../tuning';
import type { Carrier } from '../world/carrier';
import { TrialsHud } from './hud';
import type { TrialsLayout } from './layout';
import { cityMood } from '../city/cityMood';
import { tierAt } from '../data/city/tiers';
import type { LightingZone } from '../render/lighting';
import type { LightingOverride } from '../world/district';
import { RingVisuals } from './ringVisuals';
import { TrialRings } from './rings';
import { TrialRun } from './run';
import type { RingGain } from './run';

/**
 * Glide Trials mode (T1): owns the run, the rings, the HUD and quick restart, and talks to the
 * player only through its public state, `applyBoost` and teleports. Ticked from the main loop.
 */

export interface TrialsHost {
  scene: Scene;
  origin: FloatingOrigin;
  player: Player;
  avatar: Pick<Avatar, 'setGlow'>;
  /** Everything a moving ring can ride (T3: movers, train cars, vehicles, cabs). */
  carriers: readonly Carrier[];
  /** After a restart has put the wanderer back on the ledge (camera, streaming, origin). */
  onRestart: () => void;
}

const p0 = new Vector3();
const now = () => performance.now();
const p1 = new Vector3();

export class TrialsMode {
  run = new TrialRun();
  readonly rings: TrialRings;
  readonly visuals: RingVisuals;
  /** Null headless (tests): no DOM. */
  readonly hud: TrialsHud | null;
  private restartHold = 0;
  private recoverSeen: number;
  private shotsSeen: number;
  /** Set when a restart was asked for outside the fixed step (the results button). */
  private restartQueued = false;
  /** Restart timing (D143): when Run again was pressed, and the run being timed until its first frame. */
  private restartPressAt: number | null = null;
  private restartTiming: number | null = null;
  /** Wall-clock ms from Run again on the results screen to the first frame back on the ledge. */
  readonly restartTimes: number[] = [];
  /** The last ring gain (debug and tests). */
  lastGain: RingGain | null = null;
  readonly spawn: Vector3;
  readonly spawnYaw: number;

  constructor(
    readonly layout: TrialsLayout,
    private readonly host: TrialsHost,
  ) {
    this.rings = new TrialRings(layout, host.carriers);
    this.visuals = new RingVisuals(host.scene, this.rings.rings, host.origin);
    this.hud =
      typeof document === 'undefined'
        ? null
        : new TrialsHud(
            this.rings.rings.length,
            (pressedAt) => {
              this.restartPressAt ??= pressedAt;
              this.restartQueued = true;
            },
            layout.city !== undefined,
          );
    // Restart timing (D143): the moment Run again's key goes down on the results screen.
    if (typeof window !== 'undefined')
      window.addEventListener('keydown', (e) => {
        if (this.run.phase === 'results' && defaultBindings.recover.keys.includes(e.code)) this.restartPressAt ??= e.timeStamp;
      });
    this.recoverSeen = host.player.recoverCount;
    this.shotsSeen = host.player.shotsFired;
    this.spawn = new Vector3(...layout.launch.spawn);
    this.spawnYaw = (layout.launch.yawDeg * Math.PI) / 180;
  }

  /** The results are up: the cursor is free for the button, and that is not a pause. */
  get wantsCursor(): boolean {
    return this.run.phase === 'results';
  }

  /** Before the player steps: the restart hold, and Run again on the results screen. */
  beforeStep(dt: number, input: Pick<Input, 'isDown' | 'consumePressed'>): void {
    const r = tuning.trials.run;
    this.restartHold = input.isDown('restart') ? this.restartHold + dt : 0;
    // R is Run again only on the results; a press latched before them is dropped (D116).
    const again = input.consumePressed('recover');
    if (this.run.phase === 'results' && again) {
      this.restartQueued = true;
      // A gamepad press has no key event: time it from here.
      this.restartPressAt ??= now();
    }
    if (this.restartHold >= r.restartHold || this.restartQueued) {
      this.restartHold = 0;
      this.restartQueued = false;
      this.restart(input);
    }
  }

  /** Lantern City's edge: past `radius` the wind pushes inward, at full strength `fringe` m further. */
  private crosswind(dt: number): void {
    const c = tuning.trials.city;
    const d = Math.hypot(p1.x, p1.z);
    if (d <= c.radius) return;
    const k = Math.min(1, (d - c.radius) / c.fringe) * c.crosswind * dt;
    const pos = this.host.player.position;
    pos.x -= (p1.x / d) * k;
    pos.z -= (p1.z / d) * k;
  }

  /** Lantern City's tinted fog at an absolute point (null elsewhere: the district's own mood). */
  zone(abs: Vector3): LightingZone | null {
    if (!this.layout.city) return null;
    this.mood.dormant = cityMood(abs.x, abs.y, abs.z, this.layout.city.landmarks, this.moodOverride);
    return this.mood;
  }
  private readonly moodOverride: LightingOverride = {};
  private readonly mood: LightingZone = { wake: 0 };

  /** After the player has stepped (before the floating origin moves): clock, rings, boost. */
  afterStep(dt: number): void {
    const player = this.host.player;
    const run = this.run;
    const o = this.host.origin.offset;
    const half = tuning.player.height / 2;
    p0.copy(player.previous).add(o);
    p0.y += half;
    p1.copy(player.position).add(o);
    p1.y += half;

    // The clock starts the moment the wanderer leaves the ledge, or fires the grapple (D112).
    if (run.phase === 'ready' && (player.shotsFired !== this.shotsSeen || this.offLedge(p1))) run.start();
    this.shotsSeen = player.shotsFired;
    // Held Recover costs time; the deep draft's own fallback does not (D115).
    if (player.recoverCount !== this.recoverSeen) run.charge(tuning.trials.run.recoverCost);
    this.recoverSeen = player.recoverCount;

    // Beyond the city's core a steady crosswind pushes the glider back inward (T2, D136).
    if (this.layout.city) this.crosswind(dt);

    run.update(dt);
    // Tiers visited (results, D140): every tier the wanderer is in while the run is live.
    if (this.layout.city && (run.phase === 'running' || run.phase === 'ending')) run.tiersVisited.add(tierAt(p1.y).id);
    this.rings.step();
    const step = p0.distanceTo(p1);
    if (run.phase === 'running' && step <= tuning.trials.detection.maxStep) run.distance += step;
    if (run.phase !== 'running') return;
    for (const ring of this.rings.crossed(p0, p1)) {
      const gain = run.collect(ring.def);
      if (!gain) continue;
      ring.taken = true;
      this.lastGain = gain;
      player.applyBoost(gain.boost, tuning.trials.run.boostMinSpeed, tuning.trials.run.boostCap);
      this.visuals.burst(ring);
      this.hud?.gain(gain, run.bar);
    }
  }

  /** Per rendered frame. */
  render(dt: number, cameraLocal: Vector3, input: Input): void {
    if (input.consumePressed('hud') && this.hud) this.hud.hidden = !this.hud.hidden;
    this.visuals.update(dt, cameraLocal);
    this.hud?.update(dt, this.run);
    // The glider's lights fade as the signal goes (D127).
    const r = tuning.trials.run;
    const k = this.run.phase === 'ending' ? Math.min(1, this.run.endTimer / r.endTime) : this.run.phase === 'results' ? 1 : 0;
    this.host.avatar.setGlow(1 - (1 - r.endGlow) * k);
  }

  /**
   * After a frame has been drawn (main loop): the first frame after a restart from the results
   * closes the restart timing. From here the wanderer is on the ledge and takes input.
   */
  frameDrawn(): void {
    if (this.restartTiming === null) return;
    const ms = now() - this.restartTiming;
    this.restartTiming = null;
    this.restartTimes.push(ms);
    console.info(`[trials] restart from results: ${ms.toFixed(1)} ms`);
  }

  /** A fresh run: back on the ledge, every ring back, the clock stopped. */
  restart(input?: Pick<Input, 'consumePressed'>): void {
    this.restartTiming = this.restartPressAt;
    this.restartPressAt = null;
    this.run = new TrialRun();
    this.rings.reset();
    this.visuals.reset();
    this.hud?.reset();
    this.host.player.teleport(this.spawn, this.spawnYaw);
    this.host.player.lastSafe.copy(this.spawn);
    this.recoverSeen = this.host.player.recoverCount;
    this.shotsSeen = this.host.player.shotsFired;
    this.lastGain = null;
    // A press latched during the run must not start or end the next one.
    input?.consumePressed('recover');
    input?.consumePressed('restart');
    this.host.onRestart();
  }

  /** Debug panel (D124): sets the time bar (starting the clock if it is waiting). */
  debugSetBar(seconds: number): void {
    if (this.run.phase === 'ready') this.run.start();
    if (this.run.phase !== 'running') return;
    this.run.bar = Math.max(0.01, Math.min(seconds, tuning.trials.run.cap));
    this.hud?.snap();
  }

  /** Debug panel (D124): a chain of `n` rings, its window full (starting the clock if it is waiting). */
  debugGiveChain(n: number): void {
    if (this.run.phase === 'ready') this.run.start();
    if (this.run.phase !== 'running') return;
    this.run.chain = Math.max(0, Math.round(n));
    this.run.sinceRing = 0;
    this.run.longestChain = Math.max(this.run.longestChain, this.run.chain);
  }

  /** Off the ledge: airborne outside its footprint, or below its top. */
  private offLedge(abs: Vector3): boolean {
    const player = this.host.player;
    if (!player.airborne && player.state !== 'climbing') return false;
    const l = this.layout.launch;
    const outside = Math.abs(abs.x - l.center[0]) > l.half[0] || Math.abs(abs.z - l.center[1]) > l.half[1];
    return outside || abs.y - tuning.player.height / 2 < l.top - 1;
  }
}
