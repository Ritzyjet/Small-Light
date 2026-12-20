import { Vector3 } from 'three';
import type { Object3D } from 'three';

/**
 * Floating origin (GDD 13, Precision).
 *
 * The scene is rendered in "local" coordinates near (0,0,0). `offset` is the absolute
 * world position of the local origin, held in JS doubles. When the focus (player or camera)
 * strays beyond `rebaseDistance`, every top-level scene object is shifted back by the same
 * amount and listeners are told, so the move is invisible.
 *
 * Objects whose position is a direction rather than a place (hemisphere/directional lights
 * and their targets) must set `userData.noRebase = true`.
 *
 * Data files and saves always use absolute coordinates; convert with toLocal/toAbsolute.
 */

export type RebaseListener = (shift: Readonly<Vector3>) => void;

/** Minimal scene shape so this can be tested without a renderer. */
export interface RebaseRoot {
  children: Object3D[];
}

export class FloatingOrigin {
  /** Absolute position of the local origin. */
  readonly offset = new Vector3();
  rebaseCount = 0;
  private readonly listeners = new Set<RebaseListener>();
  private readonly shift = new Vector3();

  constructor(
    private readonly root: RebaseRoot,
    public rebaseDistance: number,
    private readonly snap = 1,
  ) {}

  onRebase(fn: RebaseListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Rebases if `focusLocal` is beyond the threshold. Returns true if it did. */
  update(focusLocal: Vector3): boolean {
    const d2 = focusLocal.lengthSq();
    // A non-finite focus (a physics bug) must never poison the offset.
    if (!Number.isFinite(d2) || d2 <= this.rebaseDistance * this.rebaseDistance) return false;
    const s = this.snap;
    this.shift.set(Math.round(focusLocal.x / s) * s, Math.round(focusLocal.y / s) * s, Math.round(focusLocal.z / s) * s);
    this.rebase(this.shift);
    return true;
  }

  /** Moves the local origin by `shift` (in current local coordinates). */
  rebase(shift: Vector3): void {
    if (shift.x === 0 && shift.y === 0 && shift.z === 0) return;
    if (!Number.isFinite(shift.x + shift.y + shift.z)) return;
    const delta = shift.clone();
    for (const child of this.root.children) {
      if (child.userData.noRebase) continue;
      child.position.sub(delta);
    }
    this.offset.add(delta);
    this.rebaseCount++;
    for (const fn of this.listeners) fn(delta);
  }

  toLocal(absolute: Vector3, out = new Vector3()): Vector3 {
    return out.copy(absolute).sub(this.offset);
  }

  toAbsolute(local: Vector3, out = new Vector3()): Vector3 {
    return out.copy(local).add(this.offset);
  }
}
