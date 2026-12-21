import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import type { Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import { applyRim } from '../render/lighting';
import type { applyWake as wakePatch } from '../wake/wakeMaterial';
import type { BomberLine } from './bomberLine';
import type { DistrictPhysics } from './districtPhysics';
import { tagWakeGroup } from './districtGeometry';

/**
 * The Foundry's machinery (GDD 6 D2): bomber hulls riding their line, the rail they hang from,
 * the vast doors that part for each one, moving platforms, and the hangar's rows of identical
 * bombers. Every part takes the district's wake look (D81).
 */

interface FoundryLooks {
  district: number;
  applyWake: typeof wakePatch;
  /** Wake group of a node of this district (0 for another district's). */
  groupOf(nodeId: string): number;
}

/**
 * One bomber shape, nose toward +z, centered on the fuselage. `full` adds a round fuselage, nose
 * and tail cones, engines and the hanger strut (`hang` m up to the rail); the hangar's thousands
 * use a few boxes.
 */
export function bomberGeometry(full: boolean, hang = 0): BufferGeometry {
  const b = tuning.foundry.bomber;
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(new BoxGeometry(w, h, d).translate(x, y, z));
  const r = b.fuselage / 2;
  if (full) {
    const body = b.length - b.nose - b.tail;
    parts.push(new CylinderGeometry(r, r, body, 10).rotateX(Math.PI / 2).translate(0, 0, (b.tail - b.nose) / 2));
    parts.push(new ConeGeometry(r, b.nose, 10).rotateX(Math.PI / 2).translate(0, 0, b.length / 2 - b.nose / 2));
    parts.push(new ConeGeometry(r, b.tail, 10).rotateX(-Math.PI / 2).translate(0, r * 0.3, -b.length / 2 + b.tail / 2));
    for (const x of b.engines) {
      for (const side of [-1, 1]) {
        parts.push(new CylinderGeometry(b.nacelle / 2, b.nacelle / 2, b.wingChord * 0.9, 8).rotateX(Math.PI / 2).translate(side * x, -b.nacelle * 0.4, b.wingZ + 1));
      }
    }
    if (hang > r) box(b.strut, hang - r, b.strut * 2, 0, r + (hang - r) / 2, 0);
  } else {
    box(b.fuselage, b.fuselage, b.length, 0, 0, 0);
  }
  box(b.span, b.wingThickness, b.wingChord, 0, -r * 0.2, b.wingZ);
  box(b.tailSpan, b.wingThickness * 0.8, b.wingChord * 0.6, 0, r * 0.4, -b.length / 2 + b.wingChord * 0.4);
  box(b.wingThickness * 0.8, b.finHeight, b.wingChord * 0.7, 0, r + b.finHeight / 2, -b.length / 2 + b.wingChord * 0.4);
  const geometry = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  parts.forEach((p) => p.dispose());
  return geometry;
}

export function buildFoundryVisuals(scene: Scene, physics: DistrictPhysics, origin: FloatingOrigin, looks: FoundryLooks) {
  const def = physics.def;
  const f = tuning.foundry;
  const pal = def.palette;
  const updates: Array<(time: number, highlight: string | null) => void> = [];
  const zero = origin.toLocal(new Vector3());
  const machine = () =>
    looks.applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, emissive: f.hullGlowColor, roughness: 0.55, metalness: 0.5 })), {
      dormant: new Color(f.hullColor),
      awake: new Color(pal.awake.machine),
    });
  const ownGroup = (def.nodes ?? []).map((n) => looks.groupOf(n.id)).find((g) => g > 0) ?? 0;

  for (const line of physics.bomberLines) updates.push(buildLine(scene, line, origin, machine(), looks));

  // Moving platforms: boxes the wanderer can ride, with a faint warm self-glow so they read in the dark.
  if (physics.platforms.length > 0) {
    const material = looks.applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, emissive: f.platformGlowColor, roughness: 0.7, metalness: 0.4 })), {
      dormant: new Color(pal.metal),
      awake: new Color(pal.awake.metal),
    });
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, physics.platforms.length);
    mesh.frustumCulled = false;
    mesh.userData.noRebase = true;
    mesh.name = `${def.id}:platforms`;
    scene.add(mesh);
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    updates.push(() => {
      physics.platforms.forEach((pl, i) => mesh.setMatrixAt(i, m.compose(p.copy(pl.center).sub(origin.offset), q, pl.size)));
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // The hangar (GDD 6 D2): thousands of identical bombers parked in rows, in racks, tier on tier.
  const rows = def.bomberRows ?? [];
  const total = rows.reduce((n, r) => n + r.count[0] * r.count[1] * r.count[2], 0);
  if (total > 0) {
    const geometry = tagWakeGroup(bomberGeometry(false), ownGroup);
    const mesh = new InstancedMesh(geometry, machine(), total);
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const one = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0);
    let i = 0;
    for (const r of rows) {
      for (let z = 0; z < r.count[2]; z++) {
        // Racks face their aisles: alternate racks point the other way.
        q.setFromAxisAngle(up, ((r.yawDeg + (z % 2) * 180) * Math.PI) / 180);
        for (let y = 0; y < r.count[1]; y++) {
          for (let x = 0; x < r.count[0]; x++) {
            p.set(r.origin[0] + x * r.step[0], r.origin[1] + y * r.step[1], r.origin[2] + z * r.step[2]);
            mesh.setMatrixAt(i++, m.compose(p, q, one));
          }
        }
      }
    }
    mesh.computeBoundingSphere();
    mesh.position.copy(zero);
    mesh.name = `${def.id}:hangar-bombers`;
    scene.add(mesh);
  }

  return {
    update(time: number, highlight: string | null) {
      for (const u of updates) u(time, highlight);
    },
  };
}

/** A bomber line: hulls (instanced), the rail beam they hang from, and the vast doors. */
function buildLine(scene: Scene, line: BomberLine, origin: FloatingOrigin, material: MeshStandardMaterial, looks: FoundryLooks) {
  const f = tuning.foundry;
  const def = line.def;
  const mesh = new InstancedMesh(bomberGeometry(true, def.hang), material, line.hulls.length);
  mesh.frustumCulled = false;
  mesh.userData.noRebase = true;
  mesh.name = `${def.id}:hulls`;
  scene.add(mesh);

  // The rail: one straight beam per run (visual only, like the chamber's rails: D23).
  const beams: BufferGeometry[] = [];
  for (let i = 1; i < def.rail.length; i++) {
    const a = new Vector3(...def.rail[i - 1]!);
    const b = new Vector3(...def.rail[i]!);
    const len = a.distanceTo(b);
    const beam = new BoxGeometry(f.railWidth, f.railHeight, len + f.railWidth);
    beam.applyMatrix4(new Matrix4().lookAt(b, a, new Vector3(0, 1, 0)));
    beam.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + f.railHeight / 2, (a.z + b.z) / 2);
    beams.push(beam);
  }
  const railMaterial = looks.applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.5 })), {
    dormant: new Color(f.railColor),
    awake: new Color(f.railAwakeColor),
  });
  const rail = new Mesh(mergeGeometries(beams, false)!, railMaterial);
  rail.position.copy(origin.toLocal(new Vector3()));
  rail.name = `${def.id}:rail`;
  scene.add(rail);

  // The vast doors: two leaves that slide apart along z, into the wall.
  const d = def.doors;
  const leaves: Mesh[] = [];
  if (d) {
    const leafMaterial = looks.applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.4 })), {
      dormant: new Color(f.doorColor),
      awake: new Color(f.doorAwakeColor),
    });
    for (let i = 0; i < 2; i++) {
      const leaf = new Mesh(new BoxGeometry(d.thickness, d.height, d.width / 2), leafMaterial);
      leaf.userData.noRebase = true;
      leaf.name = `${def.id}:door-leaf-${i}`;
      scene.add(leaf);
      leaves.push(leaf);
    }
  }

  const m = new Matrix4();
  const q = new Quaternion();
  const basis = new Matrix4();
  const p = new Vector3();
  const fwd = new Vector3();
  const vel = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  const world = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  const none = new Vector3(0, 0, 0);
  const base = new Color(1, 1, 1);
  const lit = new Color(...tuning.movers.litColor);
  const c = new Color();
  return (time: number, highlight: string | null) => {
    line.hulls.forEach((h, i) => {
      const phase = h.state(line.time, p, fwd, vel);
      p.sub(origin.offset);
      side.crossVectors(world, fwd);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      up.crossVectors(fwd, side).normalize();
      q.setFromRotationMatrix(basis.makeBasis(side, up, fwd));
      mesh.setMatrixAt(i, m.compose(p, q, phase === 'hidden' ? none : one));
      const shimmer = h.id === highlight ? 0.35 + 0.35 * Math.sin(time * Math.PI * 2 * tuning.grapple.shimmerRate) : 0;
      mesh.setColorAt(i, c.copy(base).lerp(lit, Math.max(0, shimmer)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (d) {
      const open = line.doorOpenness();
      leaves.forEach((leaf, i) => {
        const s = i === 0 ? -1 : 1;
        leaf.position.set(d.center[0], d.center[1], d.center[2] + s * (d.width / 4 + open * (d.width / 2))).sub(origin.offset);
      });
    }
  };
}
