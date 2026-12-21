import { Vector2 } from 'three';
import { tuning } from '../tuning';

/**
 * Keyboard + mouse (Pointer Lock) and Gamepad API input, mapped to actions (GDD 4, controls table).
 * Axes are read every frame; button presses are latched until a consumer takes them,
 * so a press shorter than one fixed step is never lost.
 */

export type Action = 'jump' | 'grapple' | 'stride' | 'recover' | 'pause' | 'interact' | 'restart' | 'hud';

export interface Binding {
  keys: string[];
  mouseButtons: number[];
  /** Standard-mapping gamepad button indices. */
  padButtons: number[];
}

/** Standard gamepad mapping: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start. */
export const defaultBindings: Record<Action, Binding> = {
  jump: { keys: ['Space'], mouseButtons: [], padButtons: [0] },
  grapple: { keys: [], mouseButtons: [2], padButtons: [7] },
  stride: { keys: ['ShiftLeft', 'ShiftRight'], mouseButtons: [], padButtons: [4] },
  recover: { keys: ['KeyR'], mouseButtons: [], padButtons: [3] },
  pause: { keys: ['Escape'], mouseButtons: [], padButtons: [9] },
  interact: { keys: ['KeyE'], mouseButtons: [], padButtons: [2] },
  // Glide Trials only (D116, D117): hold to restart the run; toggle the HUD.
  restart: { keys: ['Backspace'], mouseButtons: [], padButtons: [8] },
  hud: { keys: ['KeyH'], mouseButtons: [], padButtons: [] },
};

const ACTIONS = Object.keys(defaultBindings) as Action[];
const MOVE_KEYS = { forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] };
const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace']);

export type Device = 'kbm' | 'gamepad';

export class Input {
  /** Movement intent: x = right, y = forward. Length <= 1. */
  readonly move = new Vector2();
  /** Look change this frame in radians: x = turn right, y = look up. */
  readonly look = new Vector2();
  lastDevice: Device = 'kbm';
  locked = false;
  bindings: Record<Action, Binding> = structuredClone(defaultBindings);

  private readonly keys = new Set<string>();
  /** Keys pressed since the last frame, held or not: a tap shorter than a frame still counts. */
  private readonly tapped = new Set<string>();
  private readonly mouseButtons = new Set<number>();
  private mouseDX = 0;
  private mouseDY = 0;
  private readonly down = new Set<Action>();
  private readonly pressed = new Set<Action>();
  private readonly released = new Set<Action>();
  private readonly cleanup: Array<() => void> = [];

  constructor(private readonly element: HTMLElement) {
    const on = <K extends keyof DocumentEventMap>(target: Document | Window | HTMLElement, type: K, fn: (e: DocumentEventMap[K]) => void) => {
      target.addEventListener(type, fn as EventListener);
      this.cleanup.push(() => target.removeEventListener(type, fn as EventListener));
    };

    on(window, 'keydown', (e) => {
      if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.tapped.add(e.code);
      this.lastDevice = 'kbm';
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => this.clearHeld());
    on(element, 'mousedown', (e) => {
      if (!this.locked) return;
      this.mouseButtons.add(e.button);
      this.lastDevice = 'kbm';
    });
    on(window, 'mouseup', (e) => this.mouseButtons.delete(e.button));
    on(element, 'contextmenu', (e) => e.preventDefault());
    on(document, 'mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    on(document, 'pointerlockchange', () => {
      this.locked = document.pointerLockElement === element;
      if (!this.locked) this.clearHeld();
    });
  }

  requestPointerLock(): void {
    if (this.locked) return;
    try {
      const result = this.element.requestPointerLock() as unknown;
      // Chrome returns a promise that rejects if called too soon after an exit.
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      // Pointer lock unavailable: mouse look simply stays off.
    }
  }

  /** Call once per rendered frame, before fixed steps. */
  update(dt: number): void {
    const pad = this.readGamepad();
    let mx = axis(this.keys, MOVE_KEYS.right) - axis(this.keys, MOVE_KEYS.left);
    let my = axis(this.keys, MOVE_KEYS.forward) - axis(this.keys, MOVE_KEYS.back);
    let lookX = this.mouseDX * tuning.input.mouseSensitivity;
    let lookY = -this.mouseDY * tuning.input.mouseSensitivity;
    this.mouseDX = 0;
    this.mouseDY = 0;

    if (pad) {
      const [lx, ly] = deadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, tuning.input.gamepadDeadzone);
      const [rx, ry] = deadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, tuning.input.gamepadDeadzone);
      if (lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0) this.lastDevice = 'gamepad';
      mx += lx;
      my -= ly;
      lookX += rx * tuning.input.gamepadLookSpeed * dt;
      lookY -= ry * tuning.input.gamepadLookSpeed * dt;
    }

    if (tuning.input.invertY) lookY = -lookY;
    this.move.set(mx, my);
    if (this.move.lengthSq() > 1) this.move.normalize();
    this.look.set(lookX, lookY);

    for (const action of ACTIONS) {
      const b = this.bindings[action];
      let isDown = b.keys.some((k) => this.keys.has(k) || this.tapped.has(k)) || b.mouseButtons.some((m) => this.mouseButtons.has(m));
      if (pad && b.padButtons.some((i) => buttonDown(pad, i))) {
        isDown = true;
        this.lastDevice = 'gamepad';
      }
      const wasDown = this.down.has(action);
      if (isDown && !wasDown) {
        this.down.add(action);
        this.pressed.add(action);
      } else if (!isDown && wasDown) {
        this.down.delete(action);
        this.released.add(action);
      }
    }
    this.tapped.clear();
  }

  isDown(action: Action): boolean {
    return this.down.has(action);
  }

  /** True once per press; the press stays latched until consumed. */
  consumePressed(action: Action): boolean {
    return this.pressed.delete(action);
  }

  consumeReleased(action: Action): boolean {
    return this.released.delete(action);
  }

  /**
   * D159: rumble on the connected gamepad, where the browser and pad support it (dual-rumble).
   * Magnitudes 0-1, duration ms. Does nothing on keyboard and mouse, or without support.
   */
  rumble(strong: number, weak: number, durationMs: number): void {
    if (this.lastDevice !== 'gamepad') return;
    const pad = this.readGamepad() as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null;
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return;
    act.playEffect('dual-rumble', { startDelay: 0, duration: durationMs, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => undefined);
  }

  /** Raw key query, for debug-only controls that have no game action. */
  isKeyDown(code: string): boolean {
    return this.keys.has(code);
  }

  dispose(): void {
    for (const fn of this.cleanup) fn();
    this.cleanup.length = 0;
  }

  private clearHeld(): void {
    this.keys.clear();
    this.mouseButtons.clear();
  }

  private readGamepad(): Gamepad | null {
    if (typeof navigator.getGamepads !== 'function') return null;
    for (const pad of navigator.getGamepads()) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }
}

function axis(keys: Set<string>, codes: string[]): number {
  return codes.some((c) => keys.has(c)) ? 1 : 0;
}

function buttonDown(pad: Gamepad, index: number): boolean {
  const button = pad.buttons[index];
  return !!button && (button.pressed || button.value > 0.5);
}

/** Radial deadzone with rescale so output still reaches 1. */
export function deadzone(x: number, y: number, zone: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len <= zone) return [0, 0];
  const scaled = Math.min(1, (len - zone) / (1 - zone));
  return [(x / len) * scaled, (y / len) * scaled];
}
