import { tuning } from '../tuning';
import type { RingType } from './layout';
import { RING_TYPES } from './layout';
import type { RingGain, TrialRun } from './run';
import { TIERS } from '../data/city/tiers';
import type { TierId } from '../data/city/tiers';

/**
 * The Glide Trials HUD (trials doc, HUD and results; D117, D127): HTML over the canvas, so it costs
 * no draw calls. A thin time bar at the top center (cyan, amber, hot pink; thickness pulsing under
 * 8 s), the chain count with its emptying arc under it, the score top right, the ring counter bottom
 * left, "+N s" labels, "signal lost", and the results screen. No minimap, no waypoint arrows.
 */

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

const CSS = `
.tr-hud { position: fixed; inset: 0; pointer-events: none; z-index: 5; font-family: ui-monospace, 'SF Mono', Menlo, monospace; color: #e8e6f0; text-shadow: 0 0 6px rgba(0,0,0,.8); }
.tr-hud.hidden .tr-hideable { display: none; }
.tr-bar { position: absolute; top: 3.2vh; left: 50%; transform: translateX(-50%); background: rgba(10,6,20,.62); border-radius: 3px; box-shadow: 0 0 0 1px rgba(255,255,255,.08); }
.tr-fill, .tr-flash { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; }
.tr-flash { opacity: 0; }
.tr-tick { position: absolute; top: -2px; bottom: -2px; width: 1px; background: rgba(232,230,240,.35); }
.tr-chain { position: absolute; top: calc(3.2vh + 22px); left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; font-size: 15px; }
.tr-chain svg { width: 34px; height: 34px; }
.tr-chain .n { position: absolute; left: 0; width: 34px; text-align: center; font-size: 13px; }
.tr-score { position: absolute; top: 3vh; right: 3vw; font-size: 20px; letter-spacing: .04em; }
.tr-count { position: absolute; bottom: 3vh; left: 3vw; font-size: 15px; }
.tr-gain { position: absolute; top: calc(3.2vh + 14px); font-size: 16px; font-weight: 600; transform: translateX(-50%); }
.tr-lost { position: absolute; top: 42%; width: 100%; text-align: center; font-size: 28px; letter-spacing: .3em; opacity: 0; text-transform: lowercase; }
.tr-results { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; pointer-events: auto; background: rgba(10,6,20,.55); z-index: 6; font-family: ui-monospace, 'SF Mono', Menlo, monospace; color: #e8e6f0; }
.tr-results.show { display: flex; }
.tr-panel { min-width: 340px; padding: 28px 34px; background: rgba(10,6,20,.88); border: 1px solid rgba(255,255,255,.12); border-radius: 6px; }
.tr-panel h2 { margin: 0 0 4px; font-size: 14px; letter-spacing: .3em; font-weight: 500; opacity: .7; }
.tr-panel .big { font-size: 44px; margin: 0 0 18px; }
.tr-panel table { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 22px; }
.tr-panel td { padding: 3px 0; }
.tr-panel td:last-child { text-align: right; }
.tr-panel button { font: inherit; font-size: 15px; padding: 10px 18px; background: transparent; color: inherit; border: 1px solid rgba(255,255,255,.35); border-radius: 4px; cursor: pointer; }
.tr-panel button:hover, .tr-panel button:focus { border-color: #fff; outline: none; }
`;

const TYPE_LABEL: Record<RingType, string> = { standard: 'Standard', tight: 'Tight', moving: 'Moving', rare: 'Rare', discovery: 'Discovery' };
const TIER_LABEL: Record<TierId, string> = { crown: 'Crown', skyline: 'Skyline', boulevards: 'Boulevards', underhive: 'Underhive', deep: 'Deep' };

/**
 * The results table's rows (trials doc, Results screen): rings by type, longest chain, time
 * survived, distance flown and, in Lantern City, the tiers visited top to bottom (D140).
 */
export function resultRows(run: TrialRun, city: boolean): Array<[string, string]> {
  const tiers = TIERS.filter((t) => run.tiersVisited.has(t.id));
  return [
    ['Rings', `${run.ringsTaken}`],
    ...RING_TYPES.filter((t) => run.byType[t] > 0).map((t): [string, string] => [`  ${TYPE_LABEL[t]}`, `${run.byType[t]}`]),
    ['Longest chain', `${run.longestChain}`],
    ['Time survived', clock(run.clock)],
    ['Distance flown', `${(run.distance / 1000).toFixed(2)} km`],
    ...(city ? [['Tiers visited', `${tiers.length} / ${TIERS.length}`] as [string, string], ...tiers.map((t): [string, string] => [`  ${TIER_LABEL[t.id]}`, ''])] : []),
  ];
}

export class TrialsHud {
  private readonly root: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly flash: HTMLDivElement;
  private readonly chain: HTMLDivElement;
  private readonly chainCount: HTMLDivElement;
  private readonly chainMult: HTMLSpanElement;
  private readonly arc: SVGCircleElement;
  private readonly score: HTMLDivElement;
  private readonly count: HTMLDivElement;
  private readonly lost: HTMLDivElement;
  private readonly results: HTMLDivElement;
  private readonly resultsBody: HTMLDivElement;
  /** What the bar shows (s): gains fill in over `gainFill`, drains show at once. */
  private shown: number;
  private fillFrom = 0;
  private fillTo = 0;
  private fillTime = Infinity;
  private time = 0;
  /** H: everything but the bar hidden during a run (D117). */
  hidden = false;
  /** Debug panel only (D124): the whole HUD, bar included, hidden (screenshots, the bench). */
  debugHidden = false;
  private readonly labels: Array<{ el: HTMLDivElement; age: number }> = [];
  private readonly circumference = 2 * Math.PI * 14;

  constructor(
    private readonly totalRings: number,
    onRunAgain: (pressedAt: number) => void,
    /** Lantern City: the results list the tiers visited. */
    private readonly city = false,
  ) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const p = tuning.trials.palette;
    this.root = div('tr-hud');
    this.bar = div('tr-bar', this.root);
    this.fill = div('tr-fill', this.bar);
    this.flash = div('tr-flash', this.bar);
    this.flash.style.background = hex(p.limeColor);
    const h = tuning.trials.hud;
    const ticks = Math.floor(tuning.trials.run.cap / h.tick);
    for (let i = 1; i < ticks; i++) div('tr-tick', this.bar).style.left = `${(i / ticks) * 100}%`;
    this.chain = div('tr-chain tr-hideable', this.root);
    const ring = div('', this.chain);
    ring.style.position = 'relative';
    ring.innerHTML = `<svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="2.5"/><circle class="arc" cx="17" cy="17" r="14" fill="none" stroke="${hex(p.cyanColor)}" stroke-width="2.5" stroke-linecap="round" transform="rotate(-90 17 17)"/></svg>`;
    this.arc = ring.querySelector('circle.arc') as SVGCircleElement;
    this.arc.style.strokeDasharray = `${this.circumference}`;
    this.chainCount = div('n', ring);
    this.chainCount.style.top = '9px';
    this.chainMult = document.createElement('span');
    this.chain.appendChild(this.chainMult);
    this.score = div('tr-score tr-hideable', this.root);
    this.count = div('tr-count tr-hideable', this.root);
    this.lost = div('tr-lost', this.root);
    this.lost.textContent = 'signal lost';
    document.body.appendChild(this.root);

    this.results = div('tr-results');
    const panel = div('tr-panel', this.results);
    const title = document.createElement('h2');
    title.textContent = 'RESULTS';
    panel.appendChild(title);
    this.resultsBody = div('', panel);
    const again = document.createElement('button');
    again.textContent = 'Run again (R)';
    again.addEventListener('click', (e) => onRunAgain(e.timeStamp));
    panel.appendChild(again);
    document.body.appendChild(this.results);

    this.shown = tuning.trials.run.startTime;
  }

  /** Debug: show the bar at its true value now (after the debug panel set it). */
  snap(): void {
    this.fillTime = Infinity;
  }

  /** A ring paid out: the new segment fills in with a lime flash, and a "+N s" label floats up. */
  gain(g: RingGain, barNow: number): void {
    this.fillFrom = this.shown;
    this.fillTo = barNow;
    this.fillTime = 0;
    const el = div('tr-gain', this.root);
    el.textContent = `+${g.time.toFixed(1)} s`;
    el.style.color = hex(tuning.trials.palette.limeColor);
    el.style.left = `calc(50% + ${(barNow / tuning.trials.run.cap - 0.5) * this.barWidth()}px)`;
    this.labels.push({ el, age: 0 });
  }

  /** Back to a fresh run. */
  reset(): void {
    this.shown = tuning.trials.run.startTime;
    this.fillTime = Infinity;
    for (const l of this.labels) l.el.remove();
    this.labels.length = 0;
    this.results.classList.remove('show');
  }

  get resultsShowing(): boolean {
    return this.results.classList.contains('show');
  }

  private barWidth(): number {
    return (tuning.trials.hud.barWidth * window.innerHeight) / 1080;
  }

  update(dt: number, run: TrialRun): void {
    const h = tuning.trials.hud;
    const p = tuning.trials.palette;
    const r = tuning.trials.run;
    this.time += dt;
    this.root.classList.toggle('hidden', this.hidden);
    this.root.style.display = this.debugHidden ? 'none' : '';

    // The bar.
    if (this.fillTime < h.gainFill) {
      this.fillTime += dt;
      const k = Math.min(1, this.fillTime / h.gainFill);
      this.shown = this.fillFrom + (this.fillTo - this.fillFrom) * k - (this.fillTo - run.bar);
    } else {
      this.shown = run.bar;
    }
    const width = this.barWidth();
    const scale = window.innerHeight / 1080;
    const pulse = run.bar < h.pulseBelow && run.phase === 'running' ? 1 + h.pulse * (0.5 + 0.5 * Math.sin(this.time * Math.PI * 2 * h.pulseHz)) : 1;
    this.bar.style.width = `${width}px`;
    this.bar.style.height = `${Math.max(4, h.barHeight * scale * pulse)}px`;
    this.fill.style.width = `${(Math.max(0, this.shown) / r.cap) * 100}%`;
    this.fill.style.background = hex(run.bar > h.amberBelow ? p.cyanColor : run.bar > h.pinkBelow ? p.amberColor : p.pinkColor);
    // The gained segment flashes lime as it fills, then fades.
    const flashK = this.fillTime < h.gainFill * 2 ? 1 - this.fillTime / (h.gainFill * 2) : 0;
    this.flash.style.opacity = `${flashK}`;
    this.flash.style.left = `${(Math.max(0, this.fillFrom) / r.cap) * 100}%`;
    this.flash.style.width = `${(Math.max(0, this.shown - this.fillFrom) / r.cap) * 100}%`;

    // The chain: count, next multiplier, and the window emptying.
    this.chainCount.textContent = `${run.chain}`;
    this.chainMult.textContent = `×${run.nextMultiplier.toFixed(2)}`;
    this.chain.style.opacity = run.chain > 0 ? '1' : '0.45';
    this.arc.style.strokeDashoffset = `${this.circumference * (1 - run.chainLeft)}`;

    this.score.textContent = `${run.score.toLocaleString('en-US')}`;
    this.count.textContent = `rings ${run.ringsTaken} / ${this.totalRings}`;

    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i]!;
      l.age += dt;
      const k = l.age / h.labelTime;
      l.el.style.transform = `translate(-50%, ${k * 22}px)`;
      l.el.style.opacity = `${Math.max(0, 1 - k)}`;
      if (k >= 1) {
        l.el.remove();
        this.labels.splice(i, 1);
      }
    }

    this.lost.style.opacity = run.phase === 'ending' ? `${Math.min(1, run.endTimer / 0.6)}` : '0';
    if (run.phase === 'results' && !this.resultsShowing) this.showResults(run);
  }

  private showResults(run: TrialRun): void {
    const rows = resultRows(run, this.city);
    this.resultsBody.innerHTML = '';
    const big = div('big', this.resultsBody);
    big.textContent = run.score.toLocaleString('en-US');
    const table = document.createElement('table');
    for (const [k, v] of rows) {
      const tr = table.insertRow();
      tr.insertCell().textContent = k;
      tr.insertCell().textContent = v;
    }
    this.resultsBody.appendChild(table);
    this.results.classList.add('show');
    (this.results.querySelector('button') as HTMLButtonElement).focus();
  }
}

function clock(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

function div(cls: string, parent?: HTMLElement): HTMLDivElement {
  const d = document.createElement('div');
  if (cls) d.className = cls;
  parent?.appendChild(d);
  return d;
}
