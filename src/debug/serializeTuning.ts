import { tuning } from '../tuning';

type Node = Record<string, unknown>;

/** Keys whose numbers are hex colors (shown as color pickers, copied as 0x…). */
export const COLOR_KEY = /(^|[a-z])(color|Color)s?$|^emissive$/;

/** The values as a TypeScript object literal, ready to paste over the object in tuning.ts. */
export function serializeTuning(value: unknown = tuning, key = '', indent = ''): string {
  const next = `${indent}  `;
  if (Array.isArray(value)) return `[${value.map((v) => serializeTuning(v, key, next)).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    const lines = Object.entries(value as Node).map(([k, v]) => `${next}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${serializeTuning(v, k, next)},`);
    return `{\n${lines.join('\n')}\n${indent}}`;
  }
  if (typeof value === 'number') {
    if (COLOR_KEY.test(key) && Number.isInteger(value) && value >= 0) return `0x${value.toString(16).padStart(6, '0')}`;
    return String(Number(value.toPrecision(6)));
  }
  return JSON.stringify(value);
}
