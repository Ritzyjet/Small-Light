import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Scene } from 'three';
import type { Rng } from '../core/rng';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';

/**
 * M0 reference field: an otherwise empty space for checking frame rate, fog, bloom,
 * far-plane depth and floating-origin rebasing. Not part of the game; replaced by the
 * M1 test chamber. Everything is instanced: about six draw calls in total.
 *
 * All placements are given in absolute coordinates and converted to local on build.
 */

export interface TeleportPoint {
  label: string;
  /** Absolute position. */
  position: Vector3;
}

export const TELEPORTS: TeleportPoint[] = [
  { label: 'Origin', position: new Vector3(0, 40, 60) },
  { label: 'Rebase edge (2.95 km east)', position: new Vector3(2950, 60, 0) },
  { label: 'Far east (10 km)', position: new Vector3(9500, 120, 0) },
  { label: 'Far corner (13 km)', position: new Vector3(9300, 400, 9300) },
  { label: 'High above (2 km up)', position: new Vector3(0, 2000, 3000) },
];

export interface TestScene {
  update(dt: number): void;
}

export function buildTestScene(scene: Scene, origin: FloatingOrigin, rng: Rng): TestScene {
  const local = (x: number, y: number, z: number) => origin.toLocal(new Vector3(x, y, z));
  const half = tuning.testScene.halfExtent;

  // Few lights, no shadows (GDD 9). Direction-only lights must not be rebased.
  const hemi = new HemisphereLight(0x4a5888, 0x0c0d14, 0.9);
  hemi.userData.noRebase = true;
  const rim = new DirectionalLight(0x5fe3ff, 0.6);
  rim.position.set(-0.4, 0.6, -1);
  rim.userData.noRebase = true;
  rim.target.userData.noRebase = true;
  scene.add(hemi, rim, rim.target);

  // Ground.
  const ground = new Mesh(
    new PlaneGeometry(half * 2.4, half * 2.4),
    new MeshStandardMaterial({ color: 0x15161d, roughness: 0.95, metalness: 0.1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.copy(local(0, 0, 0));
  scene.add(ground);

  // Pillars: huge repeated forms make distance readable (GDD 5, technique 5).
  const spacing = tuning.testScene.pillarSpacing;
  const cells: Array<{ x: number; z: number; w: number; d: number; h: number }> = [];
  for (let x = -half; x <= half; x += spacing) {
    for (let z = -half; z <= half; z += spacing) {
      if (Math.abs(x) < spacing && Math.abs(z) < spacing) continue; // keep the origin clear
      cells.push({
        x: x + rng.range(-spacing * 0.3, spacing * 0.3),
        z: z + rng.range(-spacing * 0.3, spacing * 0.3),
        w: rng.range(18, 60),
        d: rng.range(18, 60),
        h: rng.chance(0.08) ? rng.range(900, 2200) : rng.range(80, 600),
      });
    }
  }

  const unitBox = new BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);
  const pillars = new InstancedMesh(
    unitBox,
    new MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.25 }),
    cells.length,
  );
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const c = new Color();
  cells.forEach((cell, i) => {
    pillars.setMatrixAt(i, m.compose(p.set(cell.x, 0, cell.z), q, s.set(cell.w, cell.h, cell.d)));
    pillars.setColorAt(i, c.setHSL(0.63, 0.08, rng.range(0.09, 0.16)));
  });
  pillars.position.copy(local(0, 0, 0));
  pillars.computeBoundingSphere();
  scene.add(pillars);

  // Emissive bands on some pillars: HDR colors above 1 feed the bloom.
  const banded = cells.filter(() => rng.chance(tuning.testScene.stripChance));
  const strips = new InstancedMesh(
    unitBox,
    new MeshBasicMaterial({ color: new Color(0.25, 1.6, 2.0) }),
    banded.length,
  );
  banded.forEach((cell, i) => {
    const y = rng.range(0.15, 0.85) * cell.h;
    strips.setMatrixAt(i, m.compose(p.set(cell.x, y, cell.z), q, s.set(cell.w * 1.04, 1.5, cell.d * 1.04)));
  });
  strips.position.copy(local(0, 0, 0));
  strips.computeBoundingSphere();
  scene.add(strips);

  // A pale marker at the absolute origin, to see the rebase is invisible from far away.
  const marker = new Mesh(
    new RingGeometry(6, 8, 48),
    new MeshBasicMaterial({ color: new Color(1.3, 1.25, 1.15) }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.position.copy(local(0, 0.05, 0));
  scene.add(marker);

  // A far, slowly turning ring: stands in for a landmark and tests far-plane depth.
  const ring = new Mesh(
    new TorusGeometry(1500, 45, 12, 180),
    new MeshBasicMaterial({ color: new Color(0.55, 0.62, 0.8) }),
  );
  ring.position.copy(local(0, 1700, -12000));
  scene.add(ring);

  // Precision probe: tiny objects 1 m apart near the rebase edge, to spot jitter by eye.
  const probe = new InstancedMesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshBasicMaterial({ color: 0xf2efe6 }), 21);
  for (let i = 0; i < 21; i++) probe.setMatrixAt(i, m.makeTranslation(i - 10, 0, 0));
  probe.position.copy(local(2950, 58, -6));
  probe.computeBoundingSphere();
  scene.add(probe);

  return {
    update(dt: number) {
      ring.rotation.z += dt * 0.01;
    },
  };
}
