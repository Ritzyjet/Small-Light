import { tuning } from '../tuning';

/**
 * Wake sounds (GDD 11), all synthesized world sounds:
 * - a low hum that rises while a node is held;
 * - a deep thump when it wakes, and a slow pad swell under the wave (at most one swell every
 *   `audio.minSwellInterval` seconds, never overlapping);
 * - a soft low chime when an echo arrives, quieter with distance.
 */
export class WakeSounds {
  private readonly humOsc: OscillatorNode;
  private readonly humGain: GainNode;
  private lastSwell = -Infinity;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    const w = tuning.audio.wake;
    this.humOsc = ctx.createOscillator();
    this.humOsc.type = 'triangle';
    this.humOsc.frequency.value = w.humFreq[0];
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humOsc.connect(this.humGain).connect(out);
    this.humOsc.start();
  }

  /** Per frame: `charge` 0..1 is the hold on the node in reach. */
  hum(charge: number): void {
    const w = tuning.audio.wake;
    const t = this.ctx.currentTime;
    this.humOsc.frequency.setTargetAtTime(w.humFreq[0] + (w.humFreq[1] - w.humFreq[0]) * charge, t, 0.05);
    this.humGain.gain.setTargetAtTime(charge > 0 ? w.humGain * (0.3 + 0.7 * charge) : 0, t, 0.08);
  }

  /** A node wakes: a deep thump, and the swell if one is allowed. */
  wake(): void {
    const w = tuning.audio.wake;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(w.wakeThumpFreq * 2, t);
    osc.frequency.exponentialRampToValueAtTime(w.wakeThumpFreq, t + 0.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(w.wakeThumpGain, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + w.wakeThumpDuration);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + w.wakeThumpDuration);
    this.swell();
  }

  /** GDD 11: rare and never overlapping. Returns whether it played. */
  swell(): boolean {
    const w = tuning.audio.wake;
    const t = this.ctx.currentTime;
    const length = w.swellAttack + w.swellRelease;
    if (t - this.lastSwell < Math.max(tuning.audio.minSwellInterval, length)) return false;
    this.lastSwell = t;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(w.swellGain, t + w.swellAttack);
    g.gain.linearRampToValueAtTime(0, t + length);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.linearRampToValueAtTime(1800, t + w.swellAttack);
    filter.frequency.linearRampToValueAtTime(400, t + length);
    filter.connect(g).connect(this.out);
    for (const f of w.swellChord) {
      for (const detune of [-6, 6]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = detune;
        o.connect(filter);
        o.start(t);
        o.stop(t + length);
      }
    }
    return true;
  }

  /** An echo arrived `distance` meters from the listener. */
  echo(distance: number): void {
    const w = tuning.audio.wake;
    if (distance > w.echoHearing) return;
    const t = this.ctx.currentTime;
    const level = w.echoGain * (1 - distance / w.echoHearing);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = w.echoFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.3);
    g.gain.exponentialRampToValueAtTime(1e-4, t + w.echoDuration);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + w.echoDuration);
  }
}
