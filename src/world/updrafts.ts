import { MathUtils } from 'three';
import type { Vector3 } from 'three';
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

  constructor(
    readonly defs: readonly UpdraftDef[],
    private readonly origin: FloatingOrigin,
  ) {}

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
      best = Math.max(best, d.speed * radial * vertical);
    }
    return best;
  }
}
