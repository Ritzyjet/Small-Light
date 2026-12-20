import type { QualityPreset } from '../tuning';
import { QUALITY_PRESETS, tuning } from '../tuning';

export function parseQuality(value: string | null | undefined): QualityPreset | null {
  return value && (QUALITY_PRESETS as string[]).includes(value) ? (value as QualityPreset) : null;
}

/**
 * Picks a preset when neither the URL nor saved settings name one.
 * Conservative: the target is a mid-range integrated GPU at 1080p (GDD 13).
 */
export function detectQuality(): QualityPreset {
  const cores = navigator.hardwareConcurrency ?? 4;
  const pixels = window.screen.width * window.screen.height * window.devicePixelRatio ** 2;
  if (cores <= 4) return 'low';
  if (cores >= 10 && pixels <= 3840 * 2160) return 'high';
  return 'medium';
}

export function pixelRatioFor(preset: QualityPreset): number {
  return Math.min(window.devicePixelRatio || 1, tuning.quality[preset].pixelRatioCap);
}
