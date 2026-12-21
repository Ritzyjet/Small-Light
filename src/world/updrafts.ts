import { MathUtils, Vector3 } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { UpdraftDef } from './district';

/**
 * Updraft columns as an upward air-velocity field (GDD 4, Lift sources).
 * Full strength in the core, easing to zero at the rim and over the top of the column,
 * so a glider climbs to a natural ceiling instead of hitting a wall.
 */
export class UpdraftField {
  enabled = true;
  /** Furnace columns' strength (0..1), eased toward how fully their valve's wave covers them (M4). */
  readonly strength = new Map<UpdraftDef, number>();

  constructor(
    readonly defs: readonly UpdraftDef[],
    private readonly origin: FloatingOrigin,
  ) {}

  /** How strongly a column blows (0..1): always fully, unless it waits on a node. */
  strengthOf(d: UpdraftDef): number {
    return d.node ? (this.strength.get(d) ?? 0) : 1;
  }

  /**
   * Furnace columns start as their valve's wave reaches the base, and come up to strength over
   * `updraft.wakeRamp` seconds (M4; GDD 7: a valve starts flows and updrafts).
   */
  gate(wake: { nodeCoverage(id: string, point: Vector3, time: number): number }, time: number, dt: number): void {
    const k = 1 - Math.exp(-dt / tuning.updraft.wakeRamp);
    for (const d of this.defs) {
      if (!d.node) continue;
      GATE_POINT.set(...d.base);
      const target = wake.nodeCoverage(d.node, GATE_POINT, time);
      const s = this.strength.get(d) ?? 0;
      this.strength.set(d, s + (target - s) * k);
    }
  }

  /** Upward air speed (m/s) at a local position. */
  sample(local: Vector3): number {
    if (!this.enabled) return 0;
    const o = this.origin.offset;
    const x = local.x + o.x;
    const y = local.y + o.y;
    const z = local.z + o.z;
    const edge = tuning.updraft.edgeFalloff;
    const top = tuning.updraft.topFade;
    let best = 0;
    for (const d of this.defs) {
      const h = y - d.base[1];
      if (h < 0 || h > d.height) continue;
      const r = Math.hypot(x - d.base[0], z - d.base[2]);
      if (r > d.radius) continue;
      const radial = 1 - MathUtils.smoothstep(r, d.radius * (1 - edge), d.radius);
      const vertical = 1 - MathUtils.smoothstep(h, d.height * (1 - top), d.height);
      best = Math.max(best, d.speed * radial * vertical * this.strengthOf(d));
    }
    return best;
  }
}

const GATE_POINT = new Vector3();
