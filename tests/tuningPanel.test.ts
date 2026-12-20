import { describe, expect, it } from 'vitest';
import { serializeTuning } from '../src/debug/serializeTuning';
import { tuning } from '../src/tuning';

describe('tuning copy (playtest note 4)', () => {
  it('copies every value as a literal that evaluates back to the same object', () => {
    const text = serializeTuning();
    const back = new Function(`return ${text};`)() as unknown;
    expect(back).toEqual(JSON.parse(JSON.stringify(tuning)));
  });

  it('writes colors as hex', () => {
    expect(serializeTuning()).toContain(`fogColor: 0x${tuning.lighting.fogColor.toString(16).padStart(6, '0')}`);
  });
});
