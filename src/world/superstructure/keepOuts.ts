import { Vector3 } from 'three';
import { tuning } from '../../tuning';
import type { DistrictDef, NodeDef, SolidDef, Vec3 } from '../district';
import { RailLoop } from '../train';
import { hash4 } from './cellGen';
import type { KeepOut } from './cellGen';
import { hashString } from '../../core/rng';

/**
 * What the generated cells keep clear of (M1.5, D96): every hand-placed thing in a superstructure
 * district, as capsules. District data always wins over generated cells.
 */
export function superstructureKeepOuts(def: DistrictDef, solids: readonly SolidDef[]): KeepOut[] {
  const c = tuning.superstructure.clearance;
  const out: KeepOut[] = [];
  const seg = (a: Vec3 | Vector3, b: Vec3 | Vector3, r: number) => {
    const [ax, ay, az] = a instanceof Vector3 ? [a.x, a.y, a.z] : a;
    const [bx, by, bz] = b instanceof Vector3 ? [b.x, b.y, b.z] : b;
    out.push({ ax, ay, az, bx, by, bz, r });
  };

  for (const s of solids) {
    const [sx, sy, sz] = s.size;
    const [x, y, z] = s.center;
    if (s.rotationDeg) {
      seg(s.center, s.center, Math.hypot(sx, sy, sz) / 2 + c.margin);
    } else if (sy >= sx && sy >= sz) {
      seg([x, y - sy / 2, z], [x, y + sy / 2, z], Math.hypot(sx, sz) / 2 + c.margin);
    } else if (sx >= sz) {
      seg([x - sx / 2, y, z], [x + sx / 2, y, z], Math.hypot(sy, sz) / 2 + c.margin);
    } else {
      seg([x, y, z - sz / 2], [x, y, z + sz / 2], Math.hypot(sx, sy) / 2 + c.margin);
    }
  }
  for (const u of def.updrafts) seg(u.base, [u.base[0], u.base[1] + u.height, u.base[2]], u.radius + c.updraft);
  for (const r of def.rails) {
    const loop = new RailLoop(r);
    const step = 30;
    const a = new Vector3();
    const b = new Vector3();
    const tan = new Vector3();
    for (let s = 0; s < loop.length; s += step) {
      loop.sample(s, a, tan);
      loop.sample(Math.min(loop.length, s + step), b, tan);
      seg(a.clone(), b.clone(), c.rail);
    }
  }
  for (const line of def.superstructure?.lines ?? []) {
    for (let i = 0; i + 1 < line.path.length; i++) seg(line.path[i]!, line.path[i + 1]!, line.clearance);
  }
  for (const k of def.superstructure?.clear ?? []) seg(k.from, k.to, k.radius);
  for (const n of def.nodes ?? []) {
    seg(n.position, n.position, c.node);
    const sh = tuning.wake.shaft;
    seg([n.position[0], n.position[1] - sh.fade[1] * 1.5, n.position[2]], [n.position[0], n.position[1] + sh.fade[0] * 1.5, n.position[2]], c.shaft);
    for (const g of guideRays(n)) seg(g.from, g.to, c.guide);
  }
  for (const m of def.movers ?? []) {
    if (m.kind === 'pendulum') {
      const yaw = (m.swingYawDeg * Math.PI) / 180;
      const amp = (m.amplitudeDeg * Math.PI) / 180;
      const r = Math.max(...m.size) / 2 + c.mover;
      let prev: Vec3 | null = null;
      for (let q = -4; q <= 4; q++) {
        const a = (q / 4) * amp;
        const h = Math.sin(a) * m.length;
        const p: Vec3 = [m.pivot[0] + Math.sin(yaw) * h, m.pivot[1] - Math.cos(a) * m.length, m.pivot[2] + Math.cos(yaw) * h];
        seg(m.pivot, p, r);
        if (prev) seg(prev, p, r);
        prev = p;
      }
    } else {
      const r = Math.max(...m.size) / 2 + m.bob + c.mover;
      const n = 24;
      for (let q = 0; q < n; q++) {
        const a = (q / n) * Math.PI * 2;
        const b = ((q + 1) / n) * Math.PI * 2;
        seg(
          [m.center[0] + Math.cos(a) * m.radius, m.center[1], m.center[2] + Math.sin(a) * m.radius],
          [m.center[0] + Math.cos(b) * m.radius, m.center[1], m.center[2] + Math.sin(b) * m.radius],
          r,
        );
      }
    }
  }
  for (const l of def.landmarks) seg(l.center, l.center, l.radius + c.landmark);
  return out;
}

/**
 * A node's converging strips (D101): rays spread round the node, each a line of dashes from
 * `guides.start` m out to the node's `guides.length`. Seeded by the node's id only.
 */
export function guideRays(n: NodeDef): Array<{ from: Vec3; to: Vec3; dir: Vec3 }> {
  if (!n.guides) return [];
  const g = tuning.wake.guides;
  const seed = hashString(`guides:${n.id}`);
  const rays: Array<{ from: Vec3; to: Vec3; dir: Vec3 }> = [];
  for (let q = 0; q < n.guides.count; q++) {
    const h = hash4(seed, q, 0, 0, 3);
    const jitter = ((h & 0xffff) / 0xffff - 0.5) * 0.6;
    const yaw = ((q + 0.5 + jitter) / n.guides.count) * Math.PI * 2;
    const pitch = ((((h >>> 16) & 0xffff) / 0xffff) * 2 - 1) * (g.pitchDeg * Math.PI) / 180;
    const dir: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const at = (d: number): Vec3 => [n.position[0] + dir[0] * d, n.position[1] + tuning.wake.coreHeight + dir[1] * d, n.position[2] + dir[2] * d];
    rays.push({ from: at(g.start), to: at(n.guides.length), dir });
  }
  return rays;
}
