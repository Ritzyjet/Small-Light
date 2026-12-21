import { MathUtils } from 'three';
import { tuning } from '../tuning';

/**
 * Arcade glide energy model (GDD 4, Unfurl and glide). Pure functions of tuning values.
 *
 * Speed changes along the flight path:
 *   descending:  dv/dt = -g·sinγ·boost(γ) − D(v)   (boost > 1 only on steep dives)
 *   climbing:    dv/dt = −g·sinγ / efficiency − D(v)·dragBlend(γ)
 * D(v) = k·v² up to cruise speed; above it the excess grows only `highSpeedDrag` as fast (D44),
 * so speed built in a dive or a slingshot lasts.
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

/**
 * D157: the flight-path angle held with no pitch input: the one at which drag balances gravity at
 * `handsOffSpeedShare` of cruise speed. At 1 this is the trim angle and speed settles at cruise; below
 * 1 the glider flies flatter than trim, so above that speed it slowly loses speed.
 */
export function handsOffAngle(): number {
  const g = tuning.glide;
  if (g.handsOffSpeedShare >= 1) return trimAngle();
  const ratio = drag(g.cruiseSpeed * Math.max(0, g.handsOffSpeedShare)) / tuning.grounded.gravity;
  return -Math.asin(Math.min(1, ratio));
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
    return (-gravity * sin) / tuning.glide.pullUpEfficiency - drag(v) * blend;
  }
  return -gravity * sin * diveBoost(gamma) - drag(v);
}

/** Drag deceleration at airspeed v: quadratic to cruise, gentler above (D44). */
export function drag(v: number): number {
  const g = tuning.glide;
  const c2 = g.cruiseSpeed * g.cruiseSpeed;
  const v2 = v * v;
  return dragCoefficient() * (v2 <= c2 ? v2 : c2 + (v2 - c2) * g.highSpeedDrag);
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
