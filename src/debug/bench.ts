import { Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import { tuning } from '../tuning';

/**
 * `?bench` (D142): flies a fixed scripted camera through each of Lantern City's tiers in turn and
 * measures, per tier, at the current quality setting:
 * - frame time: the wall-clock interval between drawn frames (performance.now), so it includes the
 *   browser's vsync wait; average, 1% low (the mean of the slowest 1% of frames), and worst;
 * - work time: the CPU time of each frame's update and draw calls (GPU time is not measurable here);
 * - draw calls and triangles per frame (renderer.info), average and most.
 * Results print to the console, show on screen and are kept in `window.__bench`.
 */

export interface BenchTier {
  tier: string;
  frames: number;
  avgMs: number;
  low1Ms: number;
  maxMs: number;
  workAvgMs: number;
  workLow1Ms: number;
  drawCallsAvg: number;
  drawCallsMax: number;
  trianglesAvg: number;
  /** T3 budgets: the most vehicles, people and sign quads drawn in any frame of the tier. */
  vehiclesMax: number;
  peopleMax: number;
  signsMax: number;
  /** Intervals longer than `bench.gap` (the page was suspended or hidden): left out, the clock paused. */
  gaps: number;
}

export interface BenchReport {
  quality: string;
  width: number;
  height: number;
  pixelRatio: number;
  userAgent: string;
  tiers: BenchTier[];
}

export interface BenchHost {
  quality: string;
  renderer: WebGLRenderer;
  /** Puts the camera (and the wanderer, so collision streams with it) at an absolute point. */
  place(abs: Vector3, yaw: number, pitch: number): void;
  /** What the living city draws this frame, against its budgets (T3). */
  counts?(): { vehicles: number; people: number; signs: number };
}

const lowMean = (xs: number[]) => {
  const s = [...xs].sort((a, b) => b - a);
  const n = Math.max(1, Math.ceil(s.length * 0.01));
  return s.slice(0, n).reduce((a, b) => a + b, 0) / n;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export class Bench {
  private tier = 0;
  /** Seconds since this tier began (settle included). */
  private t = 0;
  private last = -1;
  private frameStart = 0;
  private frames: number[] = [];
  private work: number[] = [];
  private calls: number[] = [];
  private tris: number[] = [];
  private budget = { vehicles: 0, people: 0, signs: 0 };
  private gaps = 0;
  readonly results: BenchTier[] = [];
  done = false;
  private readonly el: HTMLPreElement;
  private readonly p = new Vector3();

  /** The tiers flown: all, or those named in `?bench=a,b` (D146). */
  private readonly tiers: ReadonlyArray<{ id: string; y: number }>;

  constructor(private readonly host: BenchHost) {
    const want = new URLSearchParams(location.search).get('bench')?.split(',').filter(Boolean) ?? [];
    const all = tuning.trials.bench.tiers;
    this.tiers = want.length ? all.filter((t) => want.includes(t.id)) : all;
    this.el = document.createElement('pre');
    this.el.style.cssText = 'position:fixed;left:12px;bottom:12px;margin:0;padding:8px 10px;z-index:20;background:rgba(0,0,0,.72);color:#e8e6f0;font:12px/1.45 ui-monospace,Menlo,monospace;pointer-events:none';
    document.body.appendChild(this.el);
    this.place();
  }

  /** At the start of a frame's work (before updates). */
  beginFrame(): void {
    this.frameStart = performance.now();
  }

  /** Before the frame's update: where the camera is this frame. */
  place(): void {
    if (this.done) return;
    const b = tuning.trials.bench;
    const tier = this.tiers[this.tier]!;
    const fly = Math.max(0, this.t - b.settle);
    const swing = b.swing * Math.sin((fly / b.swingPeriod) * Math.PI * 2);
    this.p.set(b.x, tier.y, b.from - fly * b.speed);
    this.host.place(this.p, swing, b.pitch);
  }

  /** After the frame has been drawn. */
  endFrame(): void {
    if (this.done) return;
    const now = performance.now();
    const b = tuning.trials.bench;
    if (this.last >= 0) {
      const dt = now - this.last;
      // A suspended page (hidden or covered window) is not a frame: skip it, and the clock waits.
      if (dt > b.gap) this.gaps++;
      else this.t += dt / 1000;
      if (this.t > b.settle && dt <= b.gap) {
        const info = this.host.renderer.info.render;
        this.frames.push(dt);
        this.work.push(now - this.frameStart);
        this.calls.push(info.calls);
        this.tris.push(info.triangles);
        const c = this.host.counts?.();
        if (c) for (const k of ['vehicles', 'people', 'signs'] as const) this.budget[k] = Math.max(this.budget[k], c[k]);
      }
    }
    this.last = now;
    const tier = this.tiers[this.tier]!;
    this.el.textContent = `${this.table()}\nbench: ${tier.id} ${Math.max(0, this.t - b.settle).toFixed(1)} / ${b.seconds} s`;
    if (this.t >= b.settle + b.seconds) this.finishTier();
  }

  private finishTier(): void {
    const b = tuning.trials.bench;
    this.results.push({
      tier: this.tiers[this.tier]!.id,
      frames: this.frames.length,
      avgMs: mean(this.frames),
      low1Ms: lowMean(this.frames),
      maxMs: Math.max(...this.frames),
      workAvgMs: mean(this.work),
      workLow1Ms: lowMean(this.work),
      drawCallsAvg: mean(this.calls),
      drawCallsMax: Math.max(...this.calls),
      trianglesAvg: mean(this.tris),
      vehiclesMax: this.budget.vehicles,
      peopleMax: this.budget.people,
      signsMax: this.budget.signs,
      gaps: this.gaps,
    });
    this.gaps = 0;
    this.budget = { vehicles: 0, people: 0, signs: 0 };
    this.frames = [];
    this.work = [];
    this.calls = [];
    this.tris = [];
    this.t = 0;
    this.last = -1;
    this.tier++;
    if (this.tier < this.tiers.length) return;
    this.done = true;
    const report = this.report();
    console.info(`[bench] quality ${report.quality}, ${report.width}×${report.height} at ${report.pixelRatio}× pixels`);
    console.table(report.tiers.map((r) => ({ ...r, avgMs: +r.avgMs.toFixed(2), low1Ms: +r.low1Ms.toFixed(2), maxMs: +r.maxMs.toFixed(1), workAvgMs: +r.workAvgMs.toFixed(2), workLow1Ms: +r.workLow1Ms.toFixed(2), drawCallsAvg: +r.drawCallsAvg.toFixed(1), trianglesAvg: Math.round(r.trianglesAvg) })));
    Object.assign(window, { __bench: report });
    // Dev server only (D146): the report is written to bench/latest.json, so any browser tab can run it.
    if (import.meta.env.DEV) void fetch('/__bench', { method: 'POST', body: JSON.stringify({ ...report, table: this.table() }) }).catch(() => undefined);
    this.el.textContent = `${this.table()}\nbench done (window.__bench)`;
  }

  report(): BenchReport {
    const r = this.host.renderer;
    return { quality: this.host.quality, width: r.domElement.width, height: r.domElement.height, pixelRatio: r.getPixelRatio(), userAgent: navigator.userAgent, tiers: this.results };
  }

  private table(): string {
    const head = `quality ${this.host.quality}  ${this.host.renderer.domElement.width}×${this.host.renderer.domElement.height}\n` + 'tier         frames  avg ms  1% low  max ms  work ms  draws  tris   vehicles people signs gaps';
    const rows = this.results.map(
      (r) =>
        `${r.tier.padEnd(12)} ${String(r.frames).padStart(6)}  ${r.avgMs.toFixed(2).padStart(6)}  ${r.low1Ms.toFixed(2).padStart(6)}  ${r.maxMs.toFixed(1).padStart(6)}  ${r.workAvgMs.toFixed(2).padStart(7)}  ${r.drawCallsAvg.toFixed(0).padStart(5)}  ${`${(r.trianglesAvg / 1000).toFixed(0)}k`.padEnd(6)} ${String(r.vehiclesMax).padStart(8)} ${String(r.peopleMax).padStart(6)} ${String(r.signsMax).padStart(5)} ${String(r.gaps).padStart(4)}`,
    );
    return [head, ...rows].join('\n');
  }
}
