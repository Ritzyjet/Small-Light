import { BoxGeometry, Group, Mesh, ShaderMaterial, TorusGeometry, Vector3 } from 'three';
import type { BufferGeometry, Scene } from 'three';
import type { Rng } from '../core/rng';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import { HEIGHT_FOG_GLSL, heightFogUniforms } from './lighting';

/**
 * M1.5 (D98): the superstructure beyond the streamed cells, as silhouettes in layers of haze. Ring
 * arcs overhead, masses hanging out of the glow all round, the faces of vast cubes far below.
 * They are colored from the sky gradient itself (darker overhead, paler below, fading into the
 * haze with depth), so they always sit in the fog whatever the mood. They keep their direction and
 * move with the camera, all but a little parallax, so they are never reached.
 */
export class HazeLayers {
  private readonly group = new Group();
  private readonly home = new Vector3();

  constructor(
    scene: Scene,
    rng: Rng,
    private readonly origin: FloatingOrigin,
  ) {
    const h = tuning.haze;
    const material = (tint: number, keep: number) =>
      new ShaderMaterial({
        uniforms: { ...heightFogUniforms, uTint: { value: tint }, uKeep: { value: keep } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vec4 world = modelMatrix * vec4( position, 1.0 );
            vDir = world.xyz - cameraPosition;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTint;
          uniform float uKeep;
          ${HEIGHT_FOG_GLSL}
          varying vec3 vDir;
          void main() {
            vec3 sky = smallLightFogColor( heightFogBelow, normalize( vDir ) );
            gl_FragColor = vec4( mix( sky, sky * uTint, uKeep ), 1.0 );
          }`,
        depthWrite: false,
        fog: false,
      });
    /** Nearer layers keep more of their silhouette. */
    const keepFor = (distance: number, range: readonly [number, number]) => {
      const f = Math.min(1, Math.max(0, (distance - range[0]) / (range[1] - range[0])));
      return h.keep[0] + (h.keep[1] - h.keep[0]) * f;
    };
    const add = (geometry: BufferGeometry, tint: number, keep: number, at: Vector3, rotate?: (m: Mesh) => void) => {
      const mesh = new Mesh(geometry, material(tint, keep));
      mesh.position.copy(at);
      rotate?.(mesh);
      mesh.frustumCulled = false;
      // Nearer layers (more kept) draw over farther ones.
      mesh.renderOrder = -60 + Math.round(keep * 10);
      this.group.add(mesh);
    };

    // Ring arcs overhead.
    for (let q = 0; q < h.rings.count; q++) {
      const radius = rng.range(h.rings.radius[0], h.rings.radius[1]);
      const tube = rng.range(h.rings.tube[0], h.rings.tube[1]);
      const arc = rng.range(h.rings.arc[0], h.rings.arc[1]);
      const distance = rng.range(h.rings.distance[0], h.rings.distance[1]);
      const yaw = rng.range(0, Math.PI * 2);
      const at = new Vector3(Math.sin(yaw) * distance, rng.range(h.rings.height[0], h.rings.height[1]), Math.cos(yaw) * distance);
      add(new TorusGeometry(radius, tube, 6, 96, arc), h.tintAbove, keepFor(distance, h.rings.distance), at, (m) => {
        m.rotation.set(rng.range(-0.5, 0.5) + Math.PI / 2, rng.range(0, Math.PI * 2), rng.range(-0.4, 0.4));
      });
    }
    // Masses hanging out of the glow, all round the horizon.
    for (let q = 0; q < h.hanging.count; q++) {
      const w = rng.range(h.hanging.width[0], h.hanging.width[1]);
      const length = rng.range(h.hanging.length[0], h.hanging.length[1]);
      const bottom = rng.range(h.hanging.bottom[0], h.hanging.bottom[1]);
      const distance = rng.range(h.hanging.distance[0], h.hanging.distance[1]);
      const yaw = rng.range(0, Math.PI * 2);
      const at = new Vector3(Math.sin(yaw) * distance, bottom + length / 2, Math.cos(yaw) * distance);
      add(new BoxGeometry(w, length, w * rng.range(0.5, 1.5)), h.tintAround, keepFor(distance, h.hanging.distance), at, (m) => (m.rotation.y = rng.range(0, Math.PI)));
    }
    // The faces of vast cubes far below.
    for (let q = 0; q < h.cubes.count; q++) {
      const size = rng.range(h.cubes.size[0], h.cubes.size[1]);
      const depth = rng.range(h.cubes.depth[0], h.cubes.depth[1]);
      const distance = rng.range(h.cubes.distance[0], h.cubes.distance[1]);
      const yaw = rng.range(0, Math.PI * 2);
      const at = new Vector3(Math.sin(yaw) * distance, -depth - size / 2, Math.cos(yaw) * distance);
      add(new BoxGeometry(size, size, size), h.tintBelow, keepFor(depth + distance * 0.5, [h.cubes.depth[0], h.cubes.depth[1] + h.cubes.distance[1] * 0.5]), at, (m) => (m.rotation.y = rng.range(0, Math.PI)));
    }

    this.group.userData.noRebase = true;
    this.group.name = 'haze-layers';
    scene.add(this.group);
  }

  /** Per frame, with the camera's local position. */
  update(cameraLocal: Vector3): void {
    // Absolute camera position; the layers follow all but (1 - follow) of it.
    const abs = this.home.copy(cameraLocal).add(this.origin.offset);
    const f = tuning.haze.follow;
    this.group.position.set(abs.x * f - this.origin.offset.x, abs.y * f - this.origin.offset.y, abs.z * f - this.origin.offset.z);
  }
}
