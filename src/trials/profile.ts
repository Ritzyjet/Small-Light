/**
 * The trials tuning profile layer (D107): merges `tuning.trials.overrides` over the live tuning
 * object when the trials world loads. Only keys that already exist are written, and only numbers,
 * booleans, strings and arrays of them; objects are merged key by key. The story game never calls it.
 */
type Node = Record<string, unknown>;

export function applyProfile(target: Node, overrides: Node, path = 'tuning'): void {
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in target)) throw new Error(`trials profile: ${path}.${key} is not a tuning value`);
    const current = target[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      if (current === null || typeof current !== 'object' || Array.isArray(current)) throw new Error(`trials profile: ${path}.${key} is not a group`);
      applyProfile(current as Node, value as Node, `${path}.${key}`);
    } else {
      target[key] = Array.isArray(value) ? [...value] : value;
    }
  }
}
