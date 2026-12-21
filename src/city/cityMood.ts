import { TIERS } from '../data/city/tiers';
import { tuning } from '../tuning';
import type { LightingOverride } from '../world/district';
import type { Landmark } from './landmarks';
import { Color } from 'three';

/**
 * Lantern City's tinted fog (T2, trials doc, Look: tinted fog; D135): the fog follows altitude and
 * tier, each tier's colors blending into the next over `tuning.trials.city.mood.blend` m around the
 * boundary, and near a glowing landmark it brightens toward that landmark's color.
 */

const COLOR_KEYS = ['fogColor', 'fogBelowColor', 'fogAboveColor', 'rimColor', 'skyColor', 'groundColor'] as const;
const a = new Color();
const b = new Color();
const g = new Color();

function tierMood(i: number): Record<(typeof COLOR_KEYS)[number], number> & { heightFog: number; fogDensity: number } {
  const f = TIERS[i]!.fog;
  return { fogColor: f.color, fogBelowColor: f.below, fogAboveColor: f.above, rimColor: f.rim, skyColor: f.sky, groundColor: f.ground, heightFog: f.height, fogDensity: f.density };
}

/** The mood at an absolute point, written into `out`. */
export function cityMood(x: number, y: number, z: number, landmarks: readonly Landmark[], out: LightingOverride): LightingOverride {
  const m = tuning.trials.city.mood;
  // The tier above and below the point, and how far between them it is.
  let upper = 0;
  let mix = 0;
  for (let i = 0; i < TIERS.length - 1; i++) {
    const bound = TIERS[i]!.bottom;
    if (y >= bound + m.blend) {
      upper = i;
      mix = 0;
      break;
    }
    if (y >= bound - m.blend) {
      upper = i;
      mix = (bound + m.blend - y) / (2 * m.blend);
      break;
    }
    upper = i + 1;
  }
  const lower = Math.min(TIERS.length - 1, upper + (mix > 0 ? 1 : 0));
  const A = tierMood(upper);
  const B = tierMood(lower);
  const t = mix * mix * (3 - 2 * mix);
  // The nearest glowing landmark brightens the fog toward its color.
  let glow = 0;
  let glowColor = 0;
  for (const l of landmarks) {
    const d = Math.hypot(x - l.center[0], y - l.center[1], z - l.center[2]);
    const k = Math.max(0, 1 - d / l.glowRadius);
    if (k > glow) {
      glow = k;
      glowColor = l.glow;
    }
  }
  g.set(glowColor);
  for (const key of COLOR_KEYS) {
    a.set(A[key]).lerp(b.set(B[key]), t);
    if (glow > 0 && key !== 'rimColor') a.lerp(b.copy(g).multiplyScalar(m.glowBrightness), glow * m.glow);
    out[key] = a.getHex();
  }
  out.heightFog = A.heightFog + (B.heightFog - A.heightFog) * t;
  out.fogDensity = (A.fogDensity + (B.fogDensity - A.fogDensity) * t) * m.density;
  out.ambientIntensity = m.ambient;
  out.hemisphereIntensity = m.hemisphere;
  out.keyIntensity = m.key;
  out.rimStrength = m.rim;
  return out;
}
