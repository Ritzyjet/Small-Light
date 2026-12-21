import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three';
import { FloatingOrigin } from '../src/core/floatingOrigin';
import { Rng } from '../src/core/rng';
import { movementRange } from '../src/data/districts/movementRange';
import { expandDistrict } from '../src/world/districtGeometry';
import { emptyRayHit } from '../src/world/collision';
import { buildDistrictPhysics } from '../src/world/districtPhysics';
import { RailLoop } from '../src/world/train';
import { tuning } from '../src/tuning';

/** Playtest note 3: the obstacle field is seeded, and its lines, updrafts and rail stay usable. */
describe('obstacle field', () => {
  it('is the same for the same seed and different for another', () => {
    const a = expandDistrict(movementRange, rng('small-light')).solids;
    const b = expandDistrict(movementRange, rng('small-light')).solids;
    const c = expandDistrict(movementRange, rng('other-seed')).solids;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    // Plenty of things to fly around: well beyond the authored solids, ribs, scatter and pylons.
    const rings = a.filter((s) => s.material === 'beacon').length / tuning.chamber.ringSegments;
    expect(rings).toBeGreaterThanOrEqual(30);
    expect(a.length).toBeGreaterThan(900);
  });

  for (const seed of ['small-light', 'other-seed', 'third']) {
    it(`keeps every flight line, updraft column and the train's path clear (seed ${seed})`, () => {
      const collision = buildCollision(seed);
      const hit = emptyRayHit();
      const dir = new Vector3();
      const from = new Vector3();
      const blocked: string[] = [];

      for (const line of movementRange.obstacles!.lines) {
        // Along the path, and offset sideways and vertically by 60% of the ring radius.
        const o = line.ringRadius * 0.6;
        const offsets = [[0, 0], [o, 0], [-o, 0], [0, o], [0, -o]] as const;
        for (let i = 0; i + 1 < line.path.length; i++) {
          const a = new Vector3(...line.path[i]!);
          const b = new Vector3(...line.path[i + 1]!);
          dir.subVectors(b, a);
          const len = dir.length();
          dir.normalize();
          const side = new Vector3(-dir.z, 0, dir.x).normalize();
          for (const [sx, sy] of offsets) {
            from.copy(a).addScaledVector(side, sx).y += sy;
            if (collision.raycast(from, dir, len, hit)) blocked.push(`${line.label} segment ${i} offset ${sx},${sy} at ${hit.point.toArray().map(Math.round)}`);
          }
        }
      }

      for (const u of movementRange.updrafts) {
        for (const [dx, dz] of [[0, 0], [u.radius * 0.6, 0], [-u.radius * 0.6, 0], [0, u.radius * 0.6], [0, -u.radius * 0.6]] as const) {
          from.set(u.base[0] + dx, u.base[1] + u.height, u.base[2] + dz);
          if (collision.raycast(from, dir.set(0, -1, 0), u.height - 1, hit)) blocked.push(`updraft ${u.base} at ${hit.point.toArray().map(Math.round)}`);
        }
      }

      // The train's swept path: a ray along the loop at car height, and above it where a towed player flies.
      const p0 = new Vector3();
      const p1 = new Vector3();
      const tan = new Vector3();
      const step = 20;
      for (const def of movementRange.rails) for (const lift of [tuning.train.carHeight / 2, 25]) {
        const rail = new RailLoop(def);
        for (let s = 0; s < rail.length; s += step) {
          rail.sample(s, p0, tan);
          rail.sample(s + step, p1, tan);
          p0.y += lift;
          p1.y += lift;
          dir.subVectors(p1, p0);
          const len = dir.length();
          if (collision.raycast(p0, dir.normalize(), len, hit)) blocked.push(`${def.id} +${lift} at ${hit.point.toArray().map(Math.round)}`);
        }
      }

      expect(blocked).toEqual([]);
    });
  }
});

/** The chamber's real collision for a seed. The origin never moves, so local equals absolute. */
function buildCollision(seed: string) {
  const scene = new Scene();
  const origin = new FloatingOrigin(scene, tuning.origin.rebaseDistance, tuning.origin.snap);
  const physics = buildDistrictPhysics(movementRange, origin, rng(seed));
  scene.add(physics.colliderAnchor);
  return physics.collision;
}

function rng(seed: string): Rng {
  return new Rng(seed).fork('district:test-chamber');
}
