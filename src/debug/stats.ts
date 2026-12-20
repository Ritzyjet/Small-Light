import type { Vector3, WebGLRenderer } from 'three';

/** `?debug` overlay: frame time, draw calls, positions and origin state. Refreshed twice a second. */
export class StatsOverlay {
  private readonly el: HTMLPreElement;
  private frames = 0;
  private sumMs = 0;
  private maxMs = 0;
  private elapsed = 0;
  /** Last measured values, readable by automation. */
  readonly latest = { fps: 0, avgMs: 0, maxMs: 0, calls: 0, triangles: 0 };

  constructor() {
    this.el = document.createElement('pre');
    Object.assign(this.el.style, {
      position: 'fixed', left: '8px', top: '8px', margin: '0', padding: '6px 8px', zIndex: '20',
      font: '11px/1.35 ui-monospace, Menlo, monospace', color: '#d8f6ff', background: 'rgba(0,0,0,0.55)',
      pointerEvents: 'none', whiteSpace: 'pre',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(this.el);
  }

  update(dt: number, renderer: WebGLRenderer, info: { local: Vector3; offset: Vector3; rebases: number; speed: number; extra?: string[] }): void {
    const ms = dt * 1000;
    this.frames++;
    this.sumMs += ms;
    this.maxMs = Math.max(this.maxMs, ms);
    this.elapsed += dt;
    if (this.elapsed < 0.5) return;

    const l = this.latest;
    l.avgMs = this.sumMs / this.frames;
    l.fps = this.frames / this.elapsed;
    l.maxMs = this.maxMs;
    l.calls = renderer.info.render.calls;
    l.triangles = renderer.info.render.triangles;
    this.frames = 0;
    this.sumMs = 0;
    this.maxMs = 0;
    this.elapsed = 0;

    const abs = info.local.clone().add(info.offset);
    this.el.textContent = [
      `${l.fps.toFixed(0)} fps  ${l.avgMs.toFixed(2)} ms avg  ${l.maxMs.toFixed(1)} ms max`,
      `draw calls ${l.calls}  tris ${(l.triangles / 1000).toFixed(1)}k`,
      `local  ${fmt(info.local)}`,
      `abs    ${fmt(abs)}`,
      `origin ${fmt(info.offset)}  rebases ${info.rebases}`,
      `speed  ${info.speed.toFixed(1)} m/s`,
      ...(info.extra ?? []),
    ].join('\n');
  }

  dispose(): void {
    this.el.remove();
  }
}

function fmt(v: Vector3): string {
  return `${v.x.toFixed(1).padStart(9)} ${v.y.toFixed(1).padStart(8)} ${v.z.toFixed(1).padStart(9)}`;
}
