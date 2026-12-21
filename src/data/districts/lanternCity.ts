import { cityLandmarks } from '../../city/landmarks';
import { cityRings } from '../../city/ringGen';
import { cityLiving } from '../../living/layout';
import { ringClearances } from '../../trials/layout';
import type { TrialsLayout } from '../../trials/layout';
import { tuning } from '../../tuning';
import { defineDistrict } from '../../world/district';

/**
 * Lantern City (T2, trials doc, The city): one continuous vertical city with no ground and no ceiling.
 * The streamed cells (environment-v1's system, D94) are filled by the city generator (src/city/,
 * D129-D133); this district holds what is placed by hand: the updrafts of the Furnace, the rings'
 * and landmarks' clear volumes, the palette and the Launch Ledge spawn.
 */

const landmarks = cityLandmarks();
const rings = cityRings().rings;
/** T3: traffic, rail loops, elevators and crowds, and the moving rings riding them. */
export const livingLayout = cityLiving();

/** The city's trial layout: the Launch Ledge and every ring (IDs stable forever). */
export const cityLayout: TrialsLayout = { launch: landmarks.launch, rings: [...rings, ...livingLayout.rings], city: { landmarks: landmarks.list } };

export const lanternCity = defineDistrict({
  id: 'lantern-city',
  name: 'Lantern City',
  palette: {
    rock: 0x1c1430,
    metal: 0x1a1430,
    dark: 0x0a0614,
    beacon: 0x19e6ff,
    glow: [2.2, 0.3, 1.9],
    heat: [2.6, 0.9, 0.2],
    awake: {
      rock: 0x1c1430,
      metal: 0x1a1430,
      dark: 0x0a0614,
      beacon: 0x19e6ff,
      glow: [2.2, 0.3, 1.9],
      lamp: [2.6, 1.6, 0.4],
      machine: 0x8a4bff,
      landmark: [1.2, 0.3, 1.0],
    },
  },
  spawn: { position: landmarks.launch.spawn, yawDeg: landmarks.launch.yawDeg },
  // No floor: the deep draft catches instead (D99, D123).
  catchAltitude: -1e9,
  bounds: { min: [-1e7, -1e7, -1e7], max: [1e7, 1e7, 1e7] },
  superstructure: {
    generator: 'city',
    deepDraft: tuning.trials.city.deepDraft,
    lines: [],
    clear: [...landmarks.clear, ...ringClearances(rings), ...livingLayout.clear],
  },
  neverWakes: true,
  // The Launch Ledge, and the steam vents' grates (T3, D155).
  solids: [...landmarks.solids, ...livingLayout.vents.map((v) => v.grate)].map((b) => ({ center: [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2] as [number, number, number], size: [b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0] as [number, number, number], material: 'metal' as const })),
  glowEdges: [],
  ribs: [],
  scatter: [],
  updrafts: [...landmarks.updrafts, ...livingLayout.vents.map((v) => v.updraft)],
  rails: livingLayout.rails,
  landmarks: [],
  teleports: [
    { label: 'Launch Ledge', position: landmarks.launch.spawn, yawDeg: 0 },
    // One per tier (debug panel): just before the first ring line in it, gliding.
    ...(['crown', 'sky', 'blvd', 'under'] as const).map((prefix) => {
      const r = rings.find((x) => x.id.startsWith(`${prefix}-`))!;
      const [nx, ny, nz] = r.normal;
      return { label: `tier: ${prefix}`, position: [r.position[0] - nx * 150, r.position[1] - ny * 150 + 4, r.position[2] - nz * 150] as [number, number, number], yawDeg: (Math.atan2(-nx, -nz) * 180) / Math.PI, glide: true };
    }),
    { label: 'tier: deep', position: [landmarks.list.at(-1)!.discovery.position[0] + 300, -2700, landmarks.list.at(-1)!.discovery.position[2] + 300], yawDeg: 45, glide: true },
    ...landmarks.list.map((l) => ({ label: l.id, position: [l.discovery.position[0], l.discovery.position[1] + 60, l.discovery.position[2] + 120] as [number, number, number], yawDeg: 0, glide: true })),
  ],
});
