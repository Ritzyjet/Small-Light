import GUI from 'lil-gui';
import type { Controller } from 'lil-gui';
import { tuning } from '../tuning';
import { COLOR_KEY, serializeTuning } from './serializeTuning';

/**
 * Backtick (`) toggles a panel with a control for every value in tuning.ts (playtest note 4),
 * plus a button that copies the current values to the clipboard as a tuning.ts object literal.
 * Debug tool only: present in dev builds or with ?debug.
 *
 * Most values apply live because code reads `tuning` when it uses them. Values read once at
 * startup (geometry, counts, layout helpers) need a reload; the copy button is how to keep them.
 */

type Node = Record<string, unknown>;

/** Keys whose numbers are whole counts. */
const COUNT_KEY = /count|Count|segments|Segments|particles|Particles|attempts|Attempts|Columns|samples|Samples|^passes$/;

/** A slider range guessed from the starting value: wide enough to explore, fine enough to tune. */
function sliderRange(key: string, value: number): [min: number, max: number, step: number] {
  if (COUNT_KEY.test(key)) return [0, Math.max(4, Math.ceil(Math.abs(value) * 4)), 1];
  const mag = Math.abs(value);
  const max = mag === 0 ? 1 : mag * 4;
  const min = value < 0 ? -max : 0;
  const raw = (max - min) / 1000;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = raw / p < 2 ? p : raw / p < 5 ? 2 * p : 5 * p;
  return [min, max, step];
}

function addValue(folder: GUI, obj: Node, key: string, label: string): Controller | null {
  const value = obj[key];
  if (typeof value === 'boolean') return folder.add(obj, key).name(label);
  if (typeof value === 'string') return folder.add(obj, key).name(label);
  if (typeof value === 'number') {
    if (COLOR_KEY.test(key)) return folder.addColor(obj, key).name(label);
    const [min, max, step] = sliderRange(key, value);
    return folder.add(obj, key, min, max, step).name(label);
  }
  return null;
}

function build(folder: GUI, node: Node, controllers: Controller[]): void {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) {
      // Ranges [min, max] and vectors: one slider per element.
      const names = value.length === 2 ? ['min', 'max'] : ['x', 'y', 'z', 'w'];
      value.forEach((v, i) => {
        if (typeof v !== 'number') return;
        const [min, max, step] = sliderRange(key, v);
        controllers.push(folder.add(value as unknown as Node, String(i), min, max, step).name(`${key} ${names[i] ?? i}`));
      });
    } else if (value !== null && typeof value === 'object') {
      const sub = folder.addFolder(key);
      sub.close();
      build(sub, value as Node, controllers);
    } else {
      const c = addValue(folder, node, key, key);
      if (c) controllers.push(c);
    }
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export function createTuningPanel(): GUI {
  const gui = new GUI({ title: 'Tuning (`)', width: 320 });
  Object.assign(gui.domElement.style, { left: '8px', right: 'auto', top: '190px', maxHeight: 'calc(100vh - 200px)', overflowY: 'auto' });
  gui.domElement.style.position = 'fixed';

  const controllers: Controller[] = [];
  const actions = {
    copy: () => {
      const text = `export const tuning = ${serializeTuning()};\n`;
      void copyText(text).then((ok) => {
        copyButton.name(ok ? 'copied' : 'copy failed (see console)');
        if (!ok) console.log(text);
        setTimeout(() => copyButton.name('copy values to clipboard'), 1500);
      });
    },
    refresh: () => controllers.forEach((c) => c.updateDisplay()),
  };
  const copyButton = gui.add(actions, 'copy').name('copy values to clipboard');
  gui.add(actions, 'refresh').name('refresh from game');
  build(gui, tuning as unknown as Node, controllers);
  gui.hide();

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat) return;
    e.preventDefault();
    if (gui._hidden) {
      actions.refresh();
      gui.show();
      // Free the mouse so the sliders can be used.
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      gui.hide();
    }
  });
  return gui;
}
