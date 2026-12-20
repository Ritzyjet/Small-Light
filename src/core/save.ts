import type { QualityPreset } from '../tuning';
import { QUALITY_PRESETS } from '../tuning';

/**
 * Save data and settings in localStorage (GDD 7, Persistence).
 * Every access is wrapped: storage may be missing, full, disabled or hold garbage.
 */

export interface SaveData {
  version: 1;
  /** Saves are per seed: a different seed is a different world. */
  seed: string;
  activatedNodes: string[];
  /** Absolute world position of the last safe ground, or null before the first. */
  lastSafe: [number, number, number] | null;
}

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  mouseSensitivity: number;
  invertY: boolean;
  reduceMotion: boolean;
  quality: QualityPreset | null;
}

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.8,
  musicVolume: 0.8,
  mouseSensitivity: 1,
  invertY: false,
  reduceMotion: false,
  quality: null,
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const saveKey = (seed: string) => `small-light:save:v1:${seed}`;
const SETTINGS_KEY = 'small-light:settings:v1';

function readJson(storage: StorageLike | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: StorageLike | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function emptySave(seed: string): SaveData {
  return { version: 1, seed, activatedNodes: [], lastSafe: null };
}

export function loadSave(seed: string, storage: StorageLike | null = defaultStorage()): SaveData | null {
  const data = readJson(storage, saveKey(seed));
  if (!isRecord(data) || data.version !== 1 || data.seed !== seed) return null;
  const nodes = Array.isArray(data.activatedNodes) ? data.activatedNodes.filter((n): n is string => typeof n === 'string') : [];
  const ls = data.lastSafe;
  const lastSafe =
    Array.isArray(ls) && ls.length === 3 && ls.every((v) => typeof v === 'number' && Number.isFinite(v))
      ? (ls as [number, number, number])
      : null;
  return { version: 1, seed, activatedNodes: nodes, lastSafe };
}

export function writeSave(data: SaveData, storage: StorageLike | null = defaultStorage()): boolean {
  return writeJson(storage, saveKey(data.seed), data);
}

export function clearSave(seed: string, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(saveKey(seed));
  } catch {
    // Nothing to do: storage unavailable.
  }
}

export function loadSettings(storage: StorageLike | null = defaultStorage()): Settings {
  const data = readJson(storage, SETTINGS_KEY);
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (!isRecord(data)) return s;
  if (isUnit(data.masterVolume)) s.masterVolume = data.masterVolume;
  if (isUnit(data.musicVolume)) s.musicVolume = data.musicVolume;
  if (typeof data.mouseSensitivity === 'number' && data.mouseSensitivity > 0 && data.mouseSensitivity <= 5) {
    s.mouseSensitivity = data.mouseSensitivity;
  }
  if (typeof data.invertY === 'boolean') s.invertY = data.invertY;
  if (typeof data.reduceMotion === 'boolean') s.reduceMotion = data.reduceMotion;
  if (typeof data.quality === 'string' && (QUALITY_PRESETS as string[]).includes(data.quality)) {
    s.quality = data.quality as QualityPreset;
  }
  return s;
}

export function writeSettings(settings: Settings, storage: StorageLike | null = defaultStorage()): boolean {
  return writeJson(storage, SETTINGS_KEY, settings);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isUnit(v: unknown): v is number {
  return typeof v === 'number' && v >= 0 && v <= 1;
}
