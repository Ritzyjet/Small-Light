import { tuning } from '../tuning';

/**
 * Fixed-timestep accumulator, kept free of the DOM so it can be unit-tested.
 * Physics runs at a fixed rate; rendering interpolates with `alpha`.
 */
export class FixedStepper {
  readonly step: number;
  private accumulator = 0;

  constructor(
    hz: number,
    private readonly maxFrameDt: number,
    private readonly maxSubsteps: number,
  ) {
    this.step = 1 / hz;
  }

  /** Advances by a frame of `frameDt` seconds; calls `fixed` zero or more times. Returns the interpolation alpha. */
  advance(frameDt: number, fixed: (dt: number) => void): number {
    this.accumulator += Math.min(Math.max(frameDt, 0), this.maxFrameDt);
    let steps = 0;
    while (this.accumulator >= this.step && steps < this.maxSubsteps) {
      fixed(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    // If we hit the cap, drop the backlog instead of spiralling.
    if (steps === this.maxSubsteps && this.accumulator >= this.step) {
      this.accumulator %= this.step;
    }
    return this.accumulator / this.step;
  }
}

export interface LoopHooks {
  /** Once per rendered frame, before any fixed steps (poll input here). */
  beginFrame(dt: number): void;
  /** Zero or more times per frame at the fixed rate. */
  fixedUpdate(dt: number): void;
  /** Once per rendered frame, after fixed steps. `alpha` in [0,1) interpolates between the last two fixed states. */
  render(dt: number, alpha: number): void;
}

export class Loop {
  private readonly stepper = new FixedStepper(tuning.sim.hz, tuning.sim.maxFrameDt, tuning.sim.maxSubsteps);
  private last = -1;
  private handle = 0;
  private running = false;

  constructor(private readonly hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.handle = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.handle);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    const dt = this.last < 0 ? 0 : Math.min((now - this.last) / 1000, tuning.sim.maxFrameDt);
    this.last = now;
    this.hooks.beginFrame(dt);
    const alpha = this.stepper.advance(dt, (step) => this.hooks.fixedUpdate(step));
    this.hooks.render(dt, alpha);
    this.handle = requestAnimationFrame(this.tick);
  };
}
