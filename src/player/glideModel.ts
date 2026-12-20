import { MathUtils } from 'three';
import { tuning } from '../tuning';

/**
 * Arcade glide energy model (GDD 4, Unfurl and glide). Pure functions of tuning values.
 *
 * Speed changes along the flight path:
 *   descending:  dv/dt = -g·sinγ·boost(γ) − k·v²   (boost > 1 only on steep dives)·dragBlend(γ)
 *   climbing:    dv/dt = −g·sinγ / efficiency
 * The climb term makes a pull-up gain exactly efficiency × (v₀² − v₁²) / 2g of height, the GDD's
 * formula. Drag fades out over the first few degrees of climb so the two regimes join smoothly.
 * k is chosen so that at the trim angle the glider holds cruise speed with the cruise sink rate.
 */

export const DEG = Math.PI / 180;

/** Flight-path angle at which the glider sinks at the cruise sink rate (negative: descending). */
export function trimAngle(): number {
  const g = tuning.glide;
  return -Math.asin(g.cruiseSinkRate / g.cruiseSpeed);
}

/** Quadratic drag coefficient that balances gravity at trim and cruise speed. */
export function dragCoefficient(): number {
  const g = tuning.glide;
  return (tuning.grounded.gravity * (g.cruiseSinkRate / g.cruiseSpeed)) / (g.cruiseSpeed * g.cruiseSpeed);
}

/** Speed derivative along the flight path at speed v and flight-path angle gamma (radians). */
export function glideAcceleration(v: number, gamma: number): number {
  const gravity = tuning.grounded.gravity;
  const sin = Math.sin(gamma);
  if (gamma > 0) {
    const blend = 1 - MathUtils.smoothstep(gamma, 0, tuning.glide.dragFadeDeg * DEG);
    return (-gravity * sin) / tuning.glide.pullUpEfficiency - dragCoefficient() * v * v * blend;
  }
  return -gravity * sin * diveBoost(gamma) - dragCoefficient() * v * v;
}

/** Steep dives accelerate harder than gravity alone; shallow glides and trim are untouched. */
export function diveBoost(gamma: number): number {
  const gl = tuning.glide;
  const t = MathUtils.smoothstep(-gamma, gl.diveBoostStartDeg * DEG, gl.diveBoostFullDeg * DEG);
  return 1 + (gl.diveBoost - 1) * t;
}

/** Height gained by an ideal pull-up from v0 back to cruise (the GDD's formula). */
export function idealPullUpGain(v0: number): number {
  const g = tuning.glide;
  return (g.pullUpEfficiency * (v0 * v0 - g.cruiseSpeed * g.cruiseSpeed)) / (2 * tuning.grounded.gravity);
}
