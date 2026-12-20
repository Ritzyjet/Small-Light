import { tuning } from '../tuning';

/**
 * Procedural wind (playtest note 2, GDD 11): looped noise through a band-pass whose loudness and
 * pitch follow airspeed, plus a low swell under hard climbs (the slingshot). No samples, no UI sounds.
 * Created after the title click, the user gesture browsers require for audio.
 */
export class Wind {
  private readonly ctx: AudioContext;
  private readonly rushGain: GainNode;
  private readonly rushFilter: BiquadFilterNode;
  private readonly liftGain: GainNode;
  /** Master volume (pause menu). */
  private readonly master: GainNode;
  private gain = 0;
  private freq = tuning.audio.wind.freqLow;
  private lift = 0;

  constructor(volume = 1) {
    const w = tuning.audio.wind;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(this.ctx.destination);
    const seconds = 2;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Brown-ish noise: integrated white noise, softer than hiss. Audio noise needs no seed (D11).
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + (Math.random() * 2 - 1) * 0.02) * 0.998;
      data[i] = last * 8;
    }

    const source = () => {
      const s = this.ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.start(0, Math.random() * seconds);
      return s;
    };

    this.rushFilter = this.ctx.createBiquadFilter();
    this.rushFilter.type = 'bandpass';
    this.rushFilter.Q.value = w.q;
    this.rushGain = this.ctx.createGain();
    this.rushGain.gain.value = 0;
    source().connect(this.rushFilter).connect(this.rushGain).connect(this.master);

    const liftFilter = this.ctx.createBiquadFilter();
    liftFilter.type = 'lowpass';
    liftFilter.frequency.value = w.liftFreq;
    this.liftGain = this.ctx.createGain();
    this.liftGain.gain.value = 0;
    source().connect(liftFilter).connect(this.liftGain).connect(this.master);
  }

  /** Per frame: airspeed (m/s), climb rate (m/s, up positive), and whether the wanderer is in the air. */
  update(dt: number, speed: number, climb: number, airborne: boolean): void {
    const w = tuning.audio.wind;
    const top = tuning.glide.maxSpeed;
    const audible = airborne || speed > w.footSilentBelow;
    const t = audible ? Math.min(1, Math.max(0, speed / top)) : 0;
    const gainTarget = w.gainIdle + (w.gainMax - w.gainIdle) * Math.pow(t, w.gainCurve);
    const freqTarget = w.freqLow + (w.freqHigh - w.freqLow) * t;
    const liftTarget = airborne ? Math.min(w.liftGainMax, Math.max(0, climb) * w.liftGainPerMs) : 0;
    const k = 1 - Math.exp(-w.response * dt);
    this.gain += (gainTarget - this.gain) * k;
    this.freq += (freqTarget - this.freq) * k;
    this.lift += (liftTarget - this.lift) * k;
    const now = this.ctx.currentTime;
    this.rushGain.gain.setTargetAtTime(this.gain, now, 0.03);
    this.rushFilter.frequency.setTargetAtTime(this.freq, now, 0.03);
    this.liftGain.gain.setTargetAtTime(this.lift, now, 0.03);
  }

  /** The shared audio graph, so other world sounds (the rope) go through the same volume. */
  get context(): AudioContext {
    return this.ctx;
  }
  get output(): AudioNode {
    return this.master;
  }

  setVolume(volume: number): void {
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.05);
  }

  /** Silence while paused. */
  suspend(on: boolean): void {
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  get level(): number {
    return this.gain;
  }
}
