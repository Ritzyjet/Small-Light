import { tuning } from '../tuning';

/**
 * Wake sounds (GDD 11), all synthesized world sounds:
 * - a low hum that rises while a node is held;
 * - a deep thump when it wakes, and a slow pad swell under the wave (at most one swell every
 *   `audio.minSwellInterval` seconds, never overlapping);
 * - a soft low chime when an echo arrives, quieter with distance;
 * - M3: a small door grinding aside (filtered noise and a low scrape), ending in a clunk.
 */
export class WakeSounds {
  private readonly humOsc: OscillatorNode;
  private readonly humGain: GainNode;
  private lastSwell = -Infinity;
  private swellEnd = -Infinity;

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

  /** A node wakes: a deep thump, and the swell (if one is allowed) building for `buildTime` seconds. */
  wake(buildTime = 0): void {
    const w = tuning.audio.wake;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(w.wakeThumpFreq * 2, t);
    osc.frequency.exponentialRampToValueAtTime(w.wakeThumpFreq, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(w.wakeThumpGain, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + w.wakeThumpDuration);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + w.wakeThumpDuration);
    this.swell(buildTime);
  }

  /** GDD 11: rare and never overlapping. Grows over max(swellAttack, buildTime). Returns whether it played. */
  swell(buildTime = 0): boolean {
    const w = tuning.audio.wake;
    const t = this.ctx.currentTime;
    const attack = Math.max(w.swellAttack, buildTime);
    const peak = t + attack;
    const end = peak + w.swellHold + w.swellRelease;
    if (t < this.swellEnd || t - this.lastSwell < tuning.audio.minSwellInterval) return false;
    this.lastSwell = t;
    this.swellEnd = end;
    const g = this.ctx.createGain();
    // Slow at first, then gathering: an exponential-feeling build without a click at the start.
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(w.swellGain * 0.15, t + attack * 0.5);
    g.gain.linearRampToValueAtTime(w.swellGain, peak);
    g.gain.setValueAtTime(w.swellGain, peak + w.swellHold);
    g.gain.linearRampToValueAtTime(0, end);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(w.swellFilter[0], t);
    filter.frequency.exponentialRampToValueAtTime(w.swellFilter[1], peak);
    filter.frequency.setValueAtTime(w.swellFilter[1], peak + w.swellHold);
    filter.frequency.exponentialRampToValueAtTime(w.swellFilter[0], end);
    filter.connect(g).connect(this.out);
    for (const f of w.swellChord) {
      for (const detune of [-7, 0, 7]) {
        const o = this.ctx.createOscillator();
        o.type = f < 80 ? 'sine' : 'sawtooth';
        o.frequency.value = f;
        o.detune.value = detune;
        o.connect(filter);
        o.start(t);
        o.stop(end);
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

  /** A small door grinding open over `duration` seconds. */
  door(duration: number): void {
    const d = tuning.audio.door;
    const t = this.ctx.currentTime;
    const length = Math.ceil(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Brown-ish noise: a rough, low scrape.
    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + (Math.random() * 2 - 1) * 0.08) * 0.985;
      data[i] = last * 6;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(d.scrapeFreq[0], t);
    filter.frequency.linearRampToValueAtTime(d.scrapeFreq[1], t + duration);
    filter.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(d.scrapeGain, t + duration * 0.25);
    g.gain.setValueAtTime(d.scrapeGain, t + duration * 0.8);
    g.gain.linearRampToValueAtTime(0, t + duration);
    noise.connect(filter).connect(g).connect(this.out);
    noise.start(t);
    // The clunk as it stops.
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(d.clunkFreq * 1.6, t + duration);
    osc.frequency.exponentialRampToValueAtTime(d.clunkFreq, t + duration + 0.2);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0, t);
    cg.gain.setValueAtTime(d.clunkGain, t + duration);
    cg.gain.exponentialRampToValueAtTime(1e-4, t + duration + 0.9);
    osc.connect(cg).connect(this.out);
    osc.start(t);
    osc.stop(t + duration + 1);
  }
}
