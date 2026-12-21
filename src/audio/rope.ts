import { tuning } from '../tuning';

/**
 * Rope sounds (D51), all synthesized: a whoosh as the rope is thrown, a thump and a short creak as it
 * ties on, a soft pluck as it is let go, and a low hum while it is taut that rises with speed.
 * World sounds, not UI sounds (GDD 11).
 */
export class RopeSounds {
  private readonly noise: AudioBuffer;
  private readonly humGain: GainNode;
  private readonly humFilter: BiquadFilterNode;
  private hum = 0;
  private creakTimer = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    const r = tuning.audio.rope;
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    // Audio noise needs no seed (D11).
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.humFilter = ctx.createBiquadFilter();
    this.humFilter.type = 'bandpass';
    this.humFilter.frequency.value = r.humFreqLow;
    this.humFilter.Q.value = r.humQ;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    src.connect(this.humFilter).connect(this.humGain).connect(out);
    src.start();
  }

  /** The throw: a band-passed noise sweeping down as the rope flies out. */
  throw(): void {
    const r = tuning.audio.rope;
    const t = this.ctx.currentTime;
    const { filter, gain } = this.noiseBurst(r.throwDuration, r.throwGain);
    filter.frequency.setValueAtTime(r.throwFreq[1], t);
    filter.frequency.exponentialRampToValueAtTime(r.throwFreq[0], t + r.throwDuration);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(r.throwGain, t + r.throwDuration * 0.15);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + r.throwDuration);
  }

  /** Tying on: a low thump and a quick creak of fibre. */
  tie(): void {
    const r = tuning.audio.rope;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(r.tieFreq[1], t);
    osc.frequency.exponentialRampToValueAtTime(r.tieFreq[0], t + r.tieDuration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(r.tieGain, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + r.tieDuration);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + r.tieDuration + 0.05);
    const { filter, gain } = this.noiseBurst(r.creakDuration, r.creakGain);
    filter.frequency.value = r.creakFreq;
    filter.Q.value = r.creakQ;
    gain.gain.setValueAtTime(r.creakGain, t);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + r.creakDuration);
  }

  /** Letting go: a soft pluck. */
  release(): void {
    const r = tuning.audio.rope;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(r.releaseFreq[1], t);
    osc.frequency.exponentialRampToValueAtTime(r.releaseFreq[0], t + r.releaseDuration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(r.releaseGain, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + r.releaseDuration);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + r.releaseDuration + 0.05);
  }

  /**
   * Per frame, with the rope's tension 0-1 (D159): the hum fades in and rises in pitch as the rope
   * tenses, louder the faster the wanderer goes on it, and the rope creaks more often and higher.
   */
  update(dt: number, tension: number, speed: number): void {
    const r = tuning.audio.rope;
    const s = Math.min(1, speed / tuning.grapple.releaseSpeedCap);
    const target = r.humGain * tension * (r.humFloor + (1 - r.humFloor) * s);
    this.hum += (target - this.hum) * (1 - Math.exp(-dt * r.humResponse));
    const now = this.ctx.currentTime;
    this.humGain.gain.setTargetAtTime(this.hum, now, 0.03);
    this.humFilter.frequency.setTargetAtTime(r.humFreqLow + (r.humFreqHigh - r.humFreqLow) * tension, now, 0.05);
    if (tension <= 0) {
      this.creakTimer = 0;
      return;
    }
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creakTimer = 1 / (r.creakRate[0] + (r.creakRate[1] - r.creakRate[0]) * tension);
      this.creak(tension);
    }
  }

  /** A short creak of fibre, higher the tenser the rope. */
  private creak(tension: number): void {
    const r = tuning.audio.rope;
    const t = this.ctx.currentTime;
    const level = r.creakGain * (0.4 + 0.6 * tension);
    const { filter, gain } = this.noiseBurst(r.creakDuration, level);
    filter.frequency.value = r.creakFreq * Math.pow(2, tension * r.creakPitchOctaves);
    filter.Q.value = r.creakQ;
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + r.creakDuration);
  }

  private noiseBurst(duration: number, level: number): { filter: BiquadFilterNode; gain: GainNode } {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    src.connect(filter).connect(gain).connect(this.out);
    const t = this.ctx.currentTime;
    src.start(t, Math.random() * 0.5);
    src.stop(t + duration + 0.05);
    return { filter, gain };
  }
}
