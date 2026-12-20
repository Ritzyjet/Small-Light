import type { QualityPreset } from '../tuning';
import { QUALITY_PRESETS, tuning } from '../tuning';

/**
 * The pause menu (GDD 12): the only real UI text in the game. Resume, volume, mouse sensitivity,
 * invert Y, reduce motion, quality (D6), the controls (D48) and restart.
 */

export interface PauseSettings {
  masterVolume: number;
  mouseSensitivity: number;
  invertY: boolean;
  reduceMotion: boolean;
  quality: QualityPreset;
}

export interface PauseMenuHooks {
  onResume(): void;
  onChange(settings: PauseSettings): void;
  onRestart(): void;
}

/** One row of the controls display: what it does, then keyboard/mouse and gamepad keys. */
interface ControlRow {
  action: string;
  keys: string[];
  pad: string[];
  /** A short line under the action, when the same keys do something else in a state. */
  note?: string;
}

/** D48: every control in the game, including wall running, climbing and flying on the rope. */
export const CONTROLS: Array<{ group: string; rows: ControlRow[] }> = [
  {
    group: 'On foot',
    rows: [
      { action: 'Move', keys: ['W', 'A', 'S', 'D'], pad: ['Left stick'] },
      { action: 'Look', keys: ['Mouse'], pad: ['Right stick'] },
      { action: 'Jump', keys: ['Space'], pad: ['A'] },
      { action: 'Stride', keys: ['Shift'], pad: ['LB'] },
      { action: 'Climb', keys: ['Walk into a tall wall'], pad: [], note: 'W/S up and down · A/D across · Space lets go · climb past the top to pull up' },
    ],
  },
  {
    group: 'In the air',
    rows: [
      { action: 'Open / close the glider', keys: ['Space'], pad: ['A'] },
      { action: 'Dive / climb', keys: ['W', 'S'], pad: ['Left stick'], note: 'Dive to gain speed, pull up to turn it back into height' },
      { action: 'Bank', keys: ['A', 'D'], pad: ['Left stick'] },
      { action: 'Steer', keys: ['Mouse'], pad: ['Right stick'] },
      { action: 'Wall run', keys: ['Fly close along a wall'], pad: [], note: 'W keeps running · Space kicks off · Space again opens the glider' },
    ],
  },
  {
    group: 'Rope',
    rows: [
      { action: 'Throw and hold', keys: ['Right mouse'], pad: ['RT'], note: 'Ties on where the small light sits · let go to release' },
      { action: 'Reel in', keys: ['Shift'], pad: ['LB'] },
      { action: 'Fly on the rope', keys: ['W', 'A', 'S', 'D', 'Mouse'], pad: ['Sticks'], note: 'Like a kite: swing around anchors, ride above moving things, let go to fling' },
    ],
  },
  {
    group: 'Other',
    rows: [
      { action: 'Recover', keys: ['Hold R'], pad: ['Hold Y'] },
      { action: 'Pause', keys: ['Esc'], pad: ['Start'] },
    ],
  },
];

export class PauseMenu {
  readonly element: HTMLDivElement;
  private open = false;
  private settings: PauseSettings;
  private confirmRestart: HTMLButtonElement | null = null;

  constructor(
    initial: PauseSettings,
    private readonly hooks: PauseMenuHooks,
  ) {
    this.settings = { ...initial };
    this.element = document.createElement('div');
    this.element.className = 'sl-overlay sl-pause hidden';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Paused');
    this.build();
    document.body.appendChild(this.element);
    this.element.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) {
        e.preventDefault();
        this.resume();
      }
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    if (this.open) return;
    this.open = true;
    this.resetRestart();
    this.element.classList.remove('hidden');
    this.element.querySelector<HTMLButtonElement>('.sl-resume')?.focus();
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.element.classList.add('hidden');
  }

  private resume(): void {
    this.hide();
    this.hooks.onResume();
  }

  private change(patch: Partial<PauseSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.hooks.onChange({ ...this.settings });
  }

  private build(): void {
    const m = tuning.pauseMenu;
    const panel = el('div', 'sl-pause-panel');
    const settingsCol = el('div', 'sl-pause-col');
    const resume = button('Resume', 'sl-button sl-resume');
    resume.addEventListener('click', () => this.resume());
    settingsCol.append(heading('Paused'), resume);

    settingsCol.append(
      slider('Volume', 0, 1, m.volumeStep, this.settings.masterVolume, (v) => this.change({ masterVolume: v })),
      slider('Mouse sensitivity', m.sensitivity[0], m.sensitivity[1], m.sensitivityStep, this.settings.mouseSensitivity, (v) => this.change({ mouseSensitivity: v })),
      toggle('Invert Y', this.settings.invertY, (v) => this.change({ invertY: v })),
      toggle('Reduce motion', this.settings.reduceMotion, (v) => this.change({ reduceMotion: v })),
      select('Quality', QUALITY_PRESETS, this.settings.quality, (v) => this.change({ quality: v as QualityPreset })),
    );

    const restart = button('Restart', 'sl-button sl-small');
    restart.addEventListener('click', () => {
      if (this.confirmRestart) return;
      restart.textContent = 'Restart: lose your place?';
      const yes = button('Yes, restart', 'sl-button sl-small');
      yes.addEventListener('click', () => this.hooks.onRestart());
      restart.after(yes);
      this.confirmRestart = yes;
    });
    restart.dataset.label = 'Restart';
    settingsCol.append(restart);

    const controlsCol = el('div', 'sl-pause-col sl-controls');
    controlsCol.append(heading('Controls'));
    for (const group of CONTROLS) {
      const table = el('table', 'sl-controls-table');
      const caption = el('caption');
      caption.textContent = group.group;
      table.append(caption);
      for (const row of group.rows) {
        const tr = el('tr');
        const what = el('td', 'sl-ctl-action');
        what.textContent = row.action;
        if (row.note) {
          const note = el('div', 'sl-ctl-note');
          note.textContent = row.note;
          what.append(note);
        }
        const keys = el('td', 'sl-ctl-keys');
        keys.append(...row.keys.map((k) => kbd(k)));
        const pad = el('td', 'sl-ctl-keys sl-ctl-pad');
        pad.append(...row.pad.map((k) => kbd(k)));
        tr.append(what, keys, pad);
        table.append(tr);
      }
      controlsCol.append(table);
    }

    panel.append(settingsCol, controlsCol);
    this.element.append(panel);
  }

  private resetRestart(): void {
    const restart = Array.from(this.element.querySelectorAll<HTMLButtonElement>('.sl-small')).find((b) => b.dataset.label === 'Restart');
    if (restart) restart.textContent = 'Restart';
    this.confirmRestart?.remove();
    this.confirmRestart = null;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function heading(text: string): HTMLElement {
  const h = el('h2', 'sl-pause-heading');
  h.textContent = text;
  return h;
}

function button(text: string, className: string): HTMLButtonElement {
  const b = el('button', className);
  b.type = 'button';
  b.textContent = text;
  return b;
}

function kbd(text: string): HTMLElement {
  const k = el('kbd', text.length > tuning.pauseMenu.wideKeyChars ? 'sl-kbd sl-kbd-wide' : 'sl-kbd');
  k.textContent = text;
  return k;
}

function row(label: string, control: HTMLElement): HTMLLabelElement {
  const l = el('label', 'sl-setting');
  const span = el('span');
  span.textContent = label;
  l.append(span, control);
  return l;
}

function slider(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void): HTMLElement {
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.addEventListener('input', () => onInput(Number(input.value)));
  return row(label, input);
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void): HTMLElement {
  const input = el('input');
  input.type = 'checkbox';
  input.checked = value;
  input.addEventListener('change', () => onChange(input.checked));
  return row(label, input);
}

function select(label: string, options: readonly string[], value: string, onChange: (v: string) => void): HTMLElement {
  const s = el('select');
  for (const o of options) {
    const opt = el('option');
    opt.value = o;
    opt.textContent = o[0]!.toUpperCase() + o.slice(1);
    s.append(opt);
  }
  s.value = value;
  s.addEventListener('change', () => onChange(s.value));
  return row(label, s);
}
