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
  private readonly rushPan: StereoPannerNode;
  private readonly noiseBuffer: AudioBuffer;
  private pan = 0;
  private octaves = 0;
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
    this.rushPan = this.ctx.createStereoPanner();
    source().connect(this.rushFilter).connect(this.rushGain).connect(this.rushPan).connect(this.master);
    this.noiseBuffer = buffer;

    const liftFilter = this.ctx.createBiquadFilter();
    liftFilter.type = 'lowpass';
    liftFilter.frequency.value = w.liftFreq;
    this.liftGain = this.ctx.createGain();
    this.liftGain.gain.value = 0;
    source().connect(liftFilter).connect(this.liftGain).connect(this.master);
  }

  /**
   * Per frame: airspeed (m/s), climb rate (m/s, up positive), whether the wanderer is in the air, and
   * (D161) the direction of travel in camera space (the streaks' flow): the rush pans toward the side
   * the air comes from, and rises in pitch as it streams up past (diving), falls as it streams down.
   */
  update(dt: number, speed: number, climb: number, airborne: boolean, flow?: { x: number; y: number }): void {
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
    const panTarget = flow ? Math.max(-1, Math.min(1, flow.x * w.pan)) : 0;
    const octTarget = flow ? -flow.y * w.flowOctaves : 0;
    this.pan += (panTarget - this.pan) * k;
    this.octaves += (octTarget - this.octaves) * k;
    const now = this.ctx.currentTime;
    this.rushGain.gain.setTargetAtTime(this.gain, now, 0.03);
    this.rushFilter.frequency.setTargetAtTime(this.freq * Math.pow(2, this.octaves), now, 0.03);
    this.rushPan.pan.setTargetAtTime(this.pan, now, 0.03);
    this.liftGain.gain.setTargetAtTime(this.lift, now, 0.03);
  }

  /** D157: tucking into a dive: a short rush of air sweeping up. */
  tuck(): void {
    const w = tuning.audio.wind;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(w.tuckFreq[0], t);
    filter.frequency.exponentialRampToValueAtTime(w.tuckFreq[1], t + w.tuckDuration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(w.tuckGain, t + w.tuckDuration * 0.2);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + w.tuckDuration);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + w.tuckDuration + 0.05);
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
