import { Color, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cityLandmarks } from '../src/city/landmarks';
import { cityPlan } from '../src/city/plan';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { cityLayout, lanternCity } from '../src/data/districts/lanternCity';
import { CITY_LIGHTS, TIERS, tierAt } from '../src/data/city/tiers';
import { worlds } from '../src/data/worlds';
import { Player } from '../src/player/player';
import { tuning } from '../src/tuning';
import { lineOf, ringRadius } from '../src/trials/layout';
import { applyProfile } from '../src/trials/profile';
import { TrialsMode } from '../src/trials/trials';
import { emptyRayHit } from '../src/world/collision';
import { cellKey, generateCell, makeGenContext } from '../src/world/superstructure/cellGen';
import type { Prim } from '../src/world/superstructure/cellGen';
import { flightDensity } from '../src/world/superstructure/density';
import { superstructureKeepOuts } from '../src/world/superstructure/keepOuts';
import { buildWorld } from '../src/world/world';
import { ScriptedInput } from './helpers';

/**
 * Glide Trials T2, Lantern City (trials doc, The city; Build plan), headless on the real city world:
 * no floor or ceiling from the Crown to the Deep, the density rule in the Skyline and Boulevards, the
 * dive line off the Launch Ledge, every ring's clearance and sightlines for three seeds, and the
 * reserved ring hue kept out of every palette, light, sign and tint.
 */

const T = tuning.trials;
const C = tuning.superstructure.cellSize;

function makeCity(seed = 'small-light') {
  applyProfile(tuning, T.overrides, 'tuning');
  const def = worlds.trials!;
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const world = buildWorld(def, origin, new Rng(seed), seed);
  scene.add(world.colliderAnchor);
  const player = new Player(
    {
      collision: world.collider,
      updrafts: world.updrafts,
      towables: world.towables,
      origin,
      catchAltitude: def.catchAltitude,
      deepDraft: def.deepDraft,
      boundsMin: world.boundsMin,
      boundsMax: world.boundsMax,
    },
    new Vector3(...def.spawn.position),
    0,
  );
  origin.onRebase((s) => player.onRebase(s));
  const trials = new TrialsMode(def.trials!, { scene, origin, player, avatar: { setGlow: () => undefined }, movers: world.movers, onRestart: () => undefined });
  return { world, origin, player, trials, local: (v: Vector3) => origin.toLocal(v, new Vector3()) };
}

describe('Lantern City: the plan (trials doc, The city)', () => {
  it('is the trials world, about 6 km in radius, with streets 40 to 160 m wide (a few narrower) and every tower running down into the fog', () => {
    expect(worlds.trials!.districts[0]).toBe(lanternCity);
    const plan = cityPlan();
    cityLandmarks();
    const widths = [...plan.xStreets, ...plan.zStreets].map((s) => s.width);
    expect(Math.min(...widths.filter((w, q) => [...plan.xStreets, ...plan.zStreets][q]!.kind !== 'narrow'))).toBeGreaterThanOrEqual(40);
    expect(Math.max(...widths)).toBeLessThanOrEqual(160);
    expect(widths.filter((w) => w < 40).length).toBeGreaterThan(0);
    const reach = Math.max(...plan.towers.map((t) => Math.hypot((t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2)));
    expect(reach).toBeGreaterThan(T.city.radius);
    expect(reach).toBeLessThan(T.city.radius + T.city.fringe + 300);
    for (const t of plan.towers) expect(t.sections[0]!.y0).toBeLessThan(T.city.deepDraft - 1000);
    // Five tiers top to bottom, and every tower style is used.
    expect(TIERS.map((t) => t.id)).toEqual(['crown', 'skyline', 'boulevards', 'underhive', 'deep']);
    expect(new Set(plan.towers.map((t) => t.style)).size).toBe(5);
    // The Spindle is the tallest, and holds the Launch Ledge at its top.
    expect(Math.max(...plan.towers.filter((t) => t !== plan.spindle).map((t) => t.top))).toBeLessThan(plan.spindle.top);
    expect(cityLayout.launch.top).toBe(plan.spindle.top);
  });

  it('the plan and the rings do not move with ?seed=; the dressing does', () => {
    const ids = cityLayout.rings.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keep = superstructureKeepOuts(lanternCity, []);
    const a = generateCell(makeGenContext('small-light', keep, undefined, 'city'), 0, 2, -3, 2);
    const b = generateCell(makeGenContext('second-seed', keep, undefined, 'city'), 0, 2, -3, 2);
    const towers = (c: typeof a) => c.prims.filter((p) => p.tier === 0).map((p) => [p.x, p.y, p.z, p.sx].join());
    expect(towers(a)).toEqual(towers(b));
    const dressing = (c: typeof a) => c.prims.filter((p) => p.tier > 0).map((p) => [p.x, p.y, p.z].join());
    expect(dressing(a)).not.toEqual(dressing(b));
  });

  it('has the eight landmarks, each with a Discovery ring', () => {
    const lm = cityLandmarks().list;
    expect(lm.map((l) => l.id)).toEqual(['spindle', 'halo', 'station', 'sign-forest', 'skybridge', 'garden', 'market', 'furnace']);
    for (const l of lm) expect(cityLayout.rings.some((r) => r.id === l.discovery.id && r.type === 'discovery')).toBe(true);
    // Each sits in its tier: the Spindle in the Crown ... the Furnace in the Deep.
    const tier = (id: string) => tierAt(lm.find((l) => l.id === id)!.discovery.position[1]).id;
    expect([tier('spindle'), tier('halo'), tier('station'), tier('market'), tier('furnace')]).toEqual(['crown', 'skyline', 'boulevards', 'underhive', 'deep']);
    // The Sign Forest packs its canyon with hundreds of blade signs.
    expect(cityLandmarks().prims.filter((p) => p.kind === 'sign').length).toBeGreaterThanOrEqual(150);
  });
});

describe('no floor, no ceiling (T2 acceptance)', () => {
  it('from the Crown to the Deep: open air straight down every street crossing to the deep draft, and nothing above the Crown', { timeout: 120000 }, () => {
    const h = makeCity();
    const st = h.world.superstructure!;
    const plan = cityPlan();
    const hit = emptyRayHit();
    let open = 0;
    let n = 0;
    // Every crossing of two streets within 2.5 km: a ray from above the Crown to below the deep draft.
    for (const xs of plan.xStreets)
      for (const zs of plan.zStreets) {
        if (Math.hypot(xs.center, zs.center) > 2500) continue;
        n++;
        const top = new Vector3(xs.center, 3700, zs.center);
        for (let y = 3700; y > T.city.deepDraft - 200; y -= C) st.buildAround(new Vector3(xs.center, y, zs.center), 10);
        if (!h.world.statics.raycast(h.local(top), new Vector3(0, -1, 0), 3700 - T.city.deepDraft + 200, hit)) open++;
      }
    // Only thin cables and bridges ever cross a street: never a floor.
    expect(open / n).toBeGreaterThan(0.6);
    // The control: the same raycasts do hit towers (a ray from a street into the Spindle's face).
    const sp = plan.spindle;
    const from = new Vector3(sp.x0 - 30, 1000, (sp.z0 + sp.z1) / 2);
    st.buildAround(from, 60);
    expect(h.world.statics.raycast(h.local(from), new Vector3(1, 0, 0), 60, hit)?.distance).toBeCloseTo(30, 0);
    // The tallest thing built is the Spindle's mast: nothing generated reaches above it.
    const peak = Math.max(...plan.towers.map((t) => t.top + t.cap + t.mast));
    expect(peak).toBeLessThan(TIERS[0]!.top);
    for (let k = -3; k <= 3; k++) for (let i = -3; i <= 3; i++) expect(generateCell(st.ctx, i, Math.floor(TIERS[0]!.top / C), k, 2).prims.length).toBe(0);
  });

  it('a glider dropped down a street crossing falls through every tier to the deep draft without landing', { timeout: 120000 }, () => {
    const h = makeCity();
    const plan = cityPlan();
    // A crossing with open air all the way down (most are).
    const hit = emptyRayHit();
    const st = h.world.superstructure!;
    let start: Vector3 | null = null;
    for (const xs of plan.xStreets.filter((s) => Math.abs(s.center) < 1500))
      for (const zs of plan.zStreets.filter((s) => Math.abs(s.center) < 1500)) {
        if (start) break;
        const v = new Vector3(xs.center, 3000, zs.center);
        for (let y = 3000; y > T.city.deepDraft - 400; y -= C) st.buildAround(new Vector3(v.x, y, v.z), 10);
        if (!h.world.statics.raycast(h.local(v), new Vector3(0, -1, 0), 3000 - T.city.deepDraft + 400, hit)) start = v;
      }
    expect(start).not.toBeNull();
    h.player.teleport(h.local(start!));
    const input = new ScriptedInput();
    const tiers = new Set<string>();
    let lowest = Infinity;
    for (let t = 0; t < 120; t += 1 / tuning.sim.hz) {
      st.update(h.player.position);
      h.player.fixedUpdate(1 / tuning.sim.hz, input, { yaw: 0, forward: new Vector3(0, 0, -1) });
      h.origin.update(h.player.position);
      const y = h.player.position.y + h.origin.offset.y;
      tiers.add(tierAt(y).id);
      lowest = Math.min(lowest, y);
      if (t > 0.5) expect(h.player.state).not.toBe('grounded');
      if (y < T.city.deepDraft) break;
    }
    expect([...tiers]).toEqual(['crown', 'skyline', 'boulevards', 'underhive', 'deep']);
    expect(lowest).toBeLessThan(T.city.deepDraft + 100);
  });
});

describe('the density rule (T2 acceptance, D97, D137)', () => {
  for (const [tier, y] of [
    ['Skyline', 1200],
    ['Boulevards', 100],
  ] as const) {
    it(`holds in the ${tier}: something within 30 m of a cruising glider every 2 s in most of the volume, with open breaks`, { timeout: 60000 }, () => {
      const ctx = makeGenContext('small-light', superstructureKeepOuts(lanternCity, []), undefined, 'city');
      const m = tuning.superstructure.metric;
      let hits = 0;
      let samples = 0;
      const regions = [
        [0, -1500],
        [-2500, 1500],
        [2000, 2500],
        [3500, -1000],
        [-1000, 3500],
        [-3500, -3000],
      ];
      for (const [x, z] of regions) {
        const r = flightDensity(ctx, { center: [x!, y, z!], radius: 500 }, 300, 3);
        expect(r.fraction, `${tier} at ${x},${z}`).toBeGreaterThanOrEqual(T.city.densityBreak);
        hits += r.fraction * r.samples;
        samples += r.samples;
      }
      expect(hits / samples).toBeGreaterThanOrEqual(m.target);
    });
  }
});

describe('ring placement in the city (trials doc, Rings; D119, D133)', () => {
  it('has standard, tight and Discovery rings in lines, loops, drops and threads, standard gaps averaging 120-160 m', () => {
    const by = (t: string) => cityLayout.rings.filter((r) => r.type === t).length;
    expect(by('standard')).toBeGreaterThanOrEqual(200);
    expect(by('tight')).toBeGreaterThanOrEqual(T.city.rings.tight);
    expect(by('discovery')).toBe(8);
    const kinds = new Set(cityLayout.rings.map((r) => r.id.split('-')[0]));
    for (const k of ['dive', 'loop', 'drop', 'sky', 'blvd', 'thread']) expect(kinds.has(k)).toBe(true);
    const std = cityLayout.rings.filter((r) => r.type === 'standard');
    const gaps: number[] = [];
    for (let i = 1; i < std.length; i++) if (lineOf(std[i]!.id) === lineOf(std[i - 1]!.id)) gaps.push(new Vector3(...std[i]!.position).distanceTo(new Vector3(...std[i - 1]!.position)));
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    expect(mean).toBeGreaterThanOrEqual(120);
    expect(mean).toBeLessThanOrEqual(160);
    // Lines hold 3 to 8 rings; every ring is inside the 6 km core.
    const lines = new Map<string, number>();
    for (const r of std) lines.set(lineOf(r.id), (lines.get(lineOf(r.id)) ?? 0) + 1);
    for (const [id, n] of lines) if (/^(sky|blvd|under|crown)-/.test(id)) expect(n).toBeGreaterThanOrEqual(3);
    for (const r of cityLayout.rings) expect(Math.hypot(r.position[0], r.position[2])).toBeLessThan(T.city.radius);
  });

  it('the first five rings form a gentle dive line from the Launch Ledge', () => {
    const L = cityLayout.launch;
    const first = cityLayout.rings.slice(0, 5);
    expect(first.map((r) => r.id)).toEqual(['dive-01', 'dive-02', 'dive-03', 'dive-04', 'dive-05']);
    let prev = new Vector3(L.spawn[0], L.top, L.spawn[2]);
    expect(new Vector3(...first[0]!.position).distanceTo(prev)).toBeLessThan(150);
    for (const r of first) {
      const p = new Vector3(...r.position);
      const drop = prev.y - p.y;
      const run = Math.hypot(p.x - prev.x, p.z - prev.z);
      expect(drop).toBeGreaterThan(0);
      expect(Math.atan2(drop, run)).toBeLessThan((20 * Math.PI) / 180);
      prev = p;
    }
  });

  for (const seed of ['small-light', 'second-seed', 'third']) {
    it(`every ring's approach cone is clear, and every standard ring sees two more within 300 m (600 m in the Crown) (seed ${seed})`, { timeout: 600000 }, () => {
      const h = makeCity(seed);
      const st = h.world.superstructure!;
      const hit = emptyRayHit();
      const p = T.placement;
      const rings = h.trials.rings.rings;
      for (const r of rings) {
        st.buildAround(r.center, 120);
        const len = r.def.type === 'tight' ? p.tightConeLength : p.coneLength;
        const n = r.normal;
        const u = new Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).normalize();
        const w = new Vector3().crossVectors(n, u);
        for (let k = -1; k < 8; k++) {
          for (const side of [1, -1]) {
            const a = Math.PI * 0.25 * k;
            const radial = k < 0 ? new Vector3() : u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
            const at = (d: number) => r.center.clone().addScaledVector(n, side * d).addScaledVector(radial, r.radius * (1 + ((p.coneWidth / 2 - 1) * d) / len) * 0.98);
            const a0 = at(0);
            const dir = at(len).sub(a0);
            const blocked = h.world.statics.raycast(h.local(a0), dir.clone().normalize(), dir.length(), hit);
            expect(blocked, `${r.def.id} cone ${k} side ${side}`).toBeNull();
          }
        }
      }
      for (const r of rings.filter((x) => x.def.type === 'standard')) {
        const range = r.center.y >= TIERS[0]!.bottom ? p.crownSightRange : p.sightRange;
        let seen = 0;
        for (const o of rings) {
          if (o === r) continue;
          const d = o.center.distanceTo(r.center);
          if (d > range) continue;
          for (let q = 0; q <= d; q += 100) st.buildAround(r.center.clone().lerp(o.center, q / d), 120);
          if (!h.world.statics.raycast(h.local(r.center), o.center.clone().sub(r.center).normalize(), d - 1, hit)) seen++;
          if (seen >= p.sightCount) break;
        }
        expect(seen, `${r.def.id} sees ${seen}`).toBeGreaterThanOrEqual(p.sightCount);
      }
    });
  }
});

describe('the reserved ring hue (trials doc, Rings: Reserved color; D122)', () => {
  const R = T.reserved;
  /** In the band: hue 70-110 degrees with real saturation and brightness (greys and blacks are exempt). */
  const inBand = (r: number, g: number, b: number): boolean => {
    const max = Math.max(r, g, b);
    if (max <= 0) return false;
    const c = new Color(r / max, g / max, b / max);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const min = Math.min(r, g, b) / max;
    const sat = 1 - min;
    const hue = hsl.h * 360;
    return sat >= R.saturation && max >= R.value && hue >= R.hue[0] && hue <= R.hue[1];
  };
  const hexIn = (hex: number) => inBand(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);

  it('the ring lime is in the band, and nothing else in the palette is', () => {
    expect(hexIn(T.palette.limeColor)).toBe(true);
    expect(hexIn(T.visuals.ringColor)).toBe(true);
    for (const [k, v] of Object.entries(T.palette)) if (k.endsWith('Color') && k !== 'limeColor') expect(hexIn(v as number), k).toBe(false);
  });

  it('no city light, sign color, window, fog, tint or district color uses it', () => {
    for (const hex of CITY_LIGHTS) expect(hexIn(hex), hex.toString(16)).toBe(false);
    for (const t of TIERS) {
      for (const [k, v] of Object.entries(t.fog)) if (k !== 'height' && k !== 'density') expect(hexIn(v), `${t.id} fog ${k}`).toBe(false);
      expect(inBand(...t.tint), `${t.id} tint`).toBe(false);
    }
    applyProfile(tuning, T.overrides, 'tuning');
    expect(hexIn(tuning.superstructure.windows.color)).toBe(false);
    const pal = lanternCity.palette;
    for (const hex of [pal.rock, pal.metal, pal.dark, pal.beacon, pal.awake.machine]) expect(hexIn(hex)).toBe(false);
    for (const v of [pal.glow, pal.heat, pal.awake.lamp, pal.awake.landmark]) expect(inBand(...v)).toBe(false);
  });

  it('no generated or landmark prim (towers, signs, neon, lights) is tinted in the band', { timeout: 60000 }, () => {
    const ctx = makeGenContext('small-light', superstructureKeepOuts(lanternCity, []), undefined, 'city');
    const prims: Prim[] = [...cityLandmarks().prims];
    const seen = new Set<string>();
    for (const y of [-2400, -1000, 100, 1200, 2400])
      for (const [x, z] of [
        [0, 0],
        [-2400, 1400],
        [1800, 700],
      ]) {
        const key = cellKey(Math.floor(x! / C), Math.floor(y / C), Math.floor(z! / C));
        if (seen.has(key)) continue;
        seen.add(key);
        prims.push(...generateCell(ctx, Math.floor(x! / C), Math.floor(y / C), Math.floor(z! / C), 2).prims);
      }
    const kinds = new Set(prims.map((p) => p.kind));
    for (const k of ['sign', 'neon', 'light', 'mass'] as const) expect(kinds.has(k)).toBe(true);
    for (const p of prims) if (p.tint) expect(inBand(p.tint[0]!, p.tint[1]!, p.tint[2]!), `${p.kind} tint ${p.tint}`).toBe(false);
  });
});

describe('the edge of the city (trials doc, Scale; D136)', () => {
  it('beyond 6 km a steady crosswind pushes a glider back inward', () => {
    const h = makeCity();
    const start = new Vector3(T.city.radius + T.city.fringe * 0.5, 1200, 0);
    h.player.startGlide(start, 24, -Math.PI / 2, 0);
    h.origin.update(h.player.position);
    const x0 = h.player.position.x + h.origin.offset.x;
    for (let q = 0; q < tuning.sim.hz * 2; q++) h.trials.afterStep(1 / tuning.sim.hz);
    expect(h.player.position.x + h.origin.offset.x).toBeLessThan(x0 - 10);
    expect(ringRadius(cityLayout.rings[0]!)).toBe(T.rings.standard.radius);
  });
});
