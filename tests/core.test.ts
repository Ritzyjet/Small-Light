import { describe, expect, it } from 'vitest';
import { Group, Object3D, Scene, Vector3 } from 'three';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { FixedStepper } from '../src/core/loop';
import { Rng, hashString, seedFromSearch } from '../src/core/rng';
import { deadzone } from '../src/core/input';
import { clearSave, emptySave, loadSave, loadSettings, writeSave, DEFAULT_SETTINGS } from '../src/core/save';

describe('Rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng('abc');
    const b = new Rng('abc');
    const sa = Array.from({ length: 50 }, () => a.next());
    const sb = Array.from({ length: 50 }, () => b.next());
    expect(sa).toEqual(sb);
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('differs across seeds and forks are independent of call order', () => {
    expect(new Rng('a').next()).not.toEqual(new Rng('b').next());
    const r1 = new Rng('s');
    const f1 = r1.fork('x').next();
    const r2 = new Rng('s');
    r2.next();
    r2.next();
    expect(r2.fork('x').next()).toEqual(f1);
  });

  it('int is inclusive and within range', () => {
    const r = new Rng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(2, 5);
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(5);
    }
  });

  it('reads the seed from the query string', () => {
    expect(seedFromSearch('?seed=hello')).toBe('hello');
    expect(seedFromSearch('?debug')).toBe('small-light');
    expect(hashString('x')).toBe(hashString('x'));
  });
});

describe('FixedStepper', () => {
  it('runs whole steps and returns the remainder as alpha', () => {
    const s = new FixedStepper(100, 0.25, 50);
    let n = 0;
    const alpha = s.advance(0.035, () => n++);
    expect(n).toBe(3);
    expect(alpha).toBeCloseTo(0.5, 5);
  });

  it('clamps huge frames and caps substeps', () => {
    const s = new FixedStepper(120, 0.25, 12);
    let n = 0;
    const alpha = s.advance(5, () => n++);
    expect(n).toBe(12);
    expect(alpha).toBeGreaterThanOrEqual(0);
    expect(alpha).toBeLessThan(1);
  });

  it('keeps simulated time equal to real time over many frames', () => {
    const s = new FixedStepper(120, 0.25, 12);
    let simulated = 0;
    for (let i = 0; i < 600; i++) s.advance(1 / 60, (dt) => (simulated += dt));
    expect(simulated).toBeCloseTo(10, 1);
  });
});

describe('FloatingOrigin', () => {
  it('does nothing inside the threshold', () => {
    const scene = new Scene();
    const origin = new FloatingOrigin(scene, 3000);
    expect(origin.update(new Vector3(2999, 0, 0))).toBe(false);
    expect(origin.rebaseCount).toBe(0);
  });

  it('shifts top-level objects, keeps absolute positions, skips noRebase and notifies', () => {
    const scene = new Scene();
    const thing = new Object3D();
    thing.position.set(3100, 10, -50);
    const nested = new Object3D();
    nested.position.set(1, 2, 3);
    const group = new Group();
    group.add(nested);
    const light = new Object3D();
    light.position.set(0, 1, 0);
    light.userData.noRebase = true;
    scene.add(thing, group, light);

    const origin = new FloatingOrigin(scene, 3000);
    const focus = new Vector3(3200.4, 5, 0);
    const before = origin.toAbsolute(thing.position);
    let notified: Vector3 | null = null;
    origin.onRebase((s) => {
      notified = s.clone();
      focus.sub(s);
    });

    expect(origin.update(focus)).toBe(true);
    expect(notified).toEqual(new Vector3(3200, 5, 0));
    expect(origin.offset).toEqual(new Vector3(3200, 5, 0));
    expect(origin.toAbsolute(thing.position)).toEqual(before);
    expect(nested.position).toEqual(new Vector3(1, 2, 3)); // children move with their parent
    expect(group.position).toEqual(new Vector3(-3200, -5, 0));
    expect(light.position).toEqual(new Vector3(0, 1, 0));
    expect(focus.length()).toBeLessThan(1);
  });

  it('accumulates exactly over many rebases', () => {
    const scene = new Scene();
    const o = new Object3D();
    scene.add(o);
    const origin = new FloatingOrigin(scene, 3000);
    const focus = new Vector3();
    origin.onRebase((s) => focus.sub(s));
    for (let i = 0; i < 100; i++) {
      focus.x += 3001;
      origin.update(focus);
    }
    expect(origin.offset.x + focus.x).toBe(300100);
    expect(origin.toAbsolute(o.position).x).toBe(0);
  });
});

describe('FloatingOrigin guards', () => {
  it('ignores a non-finite focus', () => {
    const origin = new FloatingOrigin(new Scene(), 3000);
    expect(origin.update(new Vector3(NaN, 0, 0))).toBe(false);
    expect(origin.update(new Vector3(Infinity, 0, 0))).toBe(false);
    expect(origin.offset.toArray()).toEqual([0, 0, 0]);
  });
});

describe('deadzone', () => {
  it('zeros small input and reaches 1 at full deflection', () => {
    expect(deadzone(0.1, 0.05, 0.15)).toEqual([0, 0]);
    const [x, y] = deadzone(1, 0, 0.15);
    expect(x).toBeCloseTo(1);
    expect(y).toBe(0);
  });
});

describe('save', () => {
  const memory = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  };
  const broken = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {
      throw new Error('denied');
    },
  };

  it('round-trips per seed', () => {
    const st = memory();
    const data = { ...emptySave('s1'), activatedNodes: ['hall.beacon'], lastSafe: [1, 2, 3] as [number, number, number] };
    expect(writeSave(data, st)).toBe(true);
    expect(loadSave('s1', st)).toEqual(data);
    expect(loadSave('s2', st)).toBeNull();
    clearSave('s1', st);
    expect(loadSave('s1', st)).toBeNull();
  });

  it('tolerates missing, broken and garbage storage', () => {
    expect(loadSave('s', null)).toBeNull();
    expect(loadSave('s', broken)).toBeNull();
    expect(writeSave(emptySave('s'), broken)).toBe(false);
    expect(() => clearSave('s', broken)).not.toThrow();
    const st = memory();
    st.setItem('small-light:save:v1:s', '{not json');
    expect(loadSave('s', st)).toBeNull();
    st.setItem('small-light:settings:v1', JSON.stringify({ masterVolume: 9, invertY: true, quality: 'ultra' }));
    expect(loadSettings(st)).toEqual({ ...DEFAULT_SETTINGS, invertY: true });
  });
});
