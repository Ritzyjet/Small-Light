import { tuning } from '../tuning';

/**
 * A near miss (T3, trials doc, Traffic): a short burst of noise swept down through a band-pass, louder
 * and higher the faster the vehicle went by, so it reads as something passing close. Synthesized.
 */
export class Whoosh {
  private readonly noise: AudioBuffer;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
  ) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    // Audio noise needs no seed (D11).
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  /** Plays one pass at a relative speed (m/s). */
  play(speed: number): void {
    const w = tuning.audio.whoosh;
    const k = Math.min(1, speed / w.fullSpeed);
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = w.q;
    // The pitch falls as it passes (a doppler-like sweep).
    filter.frequency.setValueAtTime(w.freqHigh * (0.6 + 0.4 * k), now);
    filter.frequency.exponentialRampToValueAtTime(w.freqLow, now + w.time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(w.gain * (0.35 + 0.65 * k), now + w.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + w.time);
    src.connect(filter).connect(gain).connect(this.out);
    src.start(now, Math.random() * 0.5);
    src.stop(now + w.time + 0.05);
  }
}
