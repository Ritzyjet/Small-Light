import { tuning } from '../tuning';
import type { RingDef, RingType } from './layout';
import { RING_TYPES } from './layout';

/**
 * One Glide Trials run (trials doc, A run): the draining time bar, the chain, the score and the
 * run's end. Pure state, driven by the fixed step, so it can be tested headless.
 *
 * ready → (the wanderer leaves the ledge, or fires the grapple) → running → (the bar empties) →
 * ending (controls live, the glider's lights fading) → results.
 */

export type RunPhase = 'ready' | 'running' | 'ending' | 'results';

export interface RingGain {
  ring: RingDef;
  /** Chain step this ring was taken at (0 for the first ring of a chain, D110). */
  step: number;
  /** Time added to the bar (s), before the cap; boost (m/s) and points, all scaled by the chain. */
  time: number;
  boost: number;
  points: number;
}

export class TrialRun {
  phase: RunPhase = 'ready';
  /** Seconds left on the bar. */
  bar = tuning.trials.run.startTime;
  /** Seconds since the clock started (time survived). */
  clock = 0;
  /** Seconds since the bar emptied. */
  endTimer = 0;
  /** Rings in the current chain (0 = no chain). */
  chain = 0;
  /** Seconds since the last ring. */
  sinceRing = Infinity;
  longestChain = 0;
  ringsTaken = 0;
  score = 0;
  /** Meters flown while the clock ran. */
  distance = 0;
  readonly byType = Object.fromEntries(RING_TYPES.map((t) => [t, 0])) as Record<RingType, number>;
  readonly collected = new Set<string>();
  /** Lantern City's tiers the wanderer has been in while the clock ran or the signal faded (D140). */
  readonly tiersVisited = new Set<string>();

  /** Drain now (s per s): grows linearly with rings taken, capped (D111). */
  get drain(): number {
    const r = tuning.trials.run;
    return r.drain * Math.min(1 + r.drainGrowth * this.ringsTaken, r.drainMax);
  }

  /** Time and boost multiplier for a ring taken at chain step `step`. */
  static chainMultiplier(step: number): number {
    const r = tuning.trials.run;
    return Math.min(1 + r.chainStep * step, r.chainMax);
  }

  static scoreMultiplier(step: number): number {
    const r = tuning.trials.run;
    return Math.min(1 + r.scoreStep * step, r.scoreMax);
  }

  /** The multiplier the next ring would get if taken now (the HUD's chain readout). */
  get nextMultiplier(): number {
    return TrialRun.chainMultiplier(this.chain);
  }

  /** Share of the chain window left (1 just after a ring, 0 when the chain breaks). */
  get chainLeft(): number {
    if (this.chain === 0) return 0;
    return Math.max(0, 1 - this.sinceRing / tuning.trials.run.chainWindow);
  }

  /** Starts the clock (the first step off the ledge, or the first grapple). */
  start(): void {
    if (this.phase === 'ready') this.phase = 'running';
  }

  update(dt: number): void {
    const r = tuning.trials.run;
    if (this.phase === 'running') {
      this.clock += dt;
      this.sinceRing += dt;
      if (this.chain > 0 && this.sinceRing > r.chainWindow) this.chain = 0;
      this.bar -= this.drain * dt;
      if (this.bar <= 0) this.end();
    } else if (this.phase === 'ending') {
      this.endTimer += dt;
      if (this.endTimer >= r.endTime) this.phase = 'results';
    }
  }

  /** Takes a ring, if the clock is running and it hasn't been taken this run. */
  collect(ring: RingDef): RingGain | null {
    if (this.phase !== 'running' || this.collected.has(ring.id)) return null;
    const r = tuning.trials.run;
    const t = tuning.trials.rings[ring.type];
    this.chain = this.chain > 0 && this.sinceRing <= r.chainWindow ? this.chain + 1 : 1;
    const step = this.chain - 1;
    const m = TrialRun.chainMultiplier(step);
    const gain: RingGain = { ring, step, time: t.time * m, boost: t.boost * m, points: Math.round(t.points * TrialRun.scoreMultiplier(step)) };
    this.bar = Math.min(this.bar + gain.time, r.cap);
    this.score += gain.points;
    this.ringsTaken++;
    this.byType[ring.type]++;
    this.collected.add(ring.id);
    this.sinceRing = 0;
    this.longestChain = Math.max(this.longestChain, this.chain);
    return gain;
  }

  /** Takes time off the bar (held Recover, D115). */
  charge(seconds: number): void {
    if (this.phase !== 'running') return;
    this.bar -= seconds;
    if (this.bar <= 0) this.end();
  }

  /** Empties the bar now (debug). */
  end(): void {
    if (this.phase !== 'running') return;
    this.bar = 0;
    this.chain = 0;
    this.phase = 'ending';
    this.endTimer = 0;
  }
}
