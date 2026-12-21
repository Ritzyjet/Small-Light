import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import type { Rng } from '../core/rng';
import { tuning } from '../tuning';
import type { SolidMaterial } from './district';
import { boundRadius, renderGeometries, solidGeometry, spineCenter, tagWakeGroup } from './districtGeometry';
import type { DistrictPhysics } from './districtPhysics';
import { applyRim } from '../render/lighting';
import { applyWake as wakePatch } from '../wake/wakeMaterial';
import type { WakeField } from '../wake/wakeField';
import type { UpdraftField } from './updrafts';
import { buildFoundryVisuals } from './foundryVisuals';

/**
 * Renders a district: merged solids per material, glowing bands, rail beam, vents, updraft motes,
 * the train, far landmarks and lights. Few lights, no shadows, emissive strips for bloom (GDD 9).
 * About a dozen draw calls for the whole chamber.
 */
export interface DistrictVisuals {
  /** Per rendered frame. `highlight` is the tow-able the grapple would pick (shimmer). */
  update(dt: number, time: number, highlight: string | null): void;
}

/**
 * `district`: the district's 1-based index in its world (D81: only its own nodes' waves light it;
 * 0 lets every wave in). `updrafts`: the world's field, whose furnace columns may be still (M4).
 */
export function buildDistrictVisuals(
  scene: Scene,
  physics: DistrictPhysics,
  origin: FloatingOrigin,
  rng: Rng,
  wake: WakeField,
  district = 0,
  updrafts: UpdraftField = physics.updrafts,
): DistrictVisuals {
  const def = physics.def;
  const pal = def.palette;
  const zero = origin.toLocal(new Vector3());
  const awake = pal.awake;
  /** Wake group of a box: the node whose wave covers it whole (D60). */
  const ownNodes = new Set((def.nodes ?? []).map((n) => n.id));
  const groupOf = (b: { center: [number, number, number]; size: [number, number, number] }) => wake.groupForProp(new Vector3(...b.center), boundRadius(b), ownNodes);
  /** Wake look for a lit surface: dormant palette color, awake palette color (GDD 7, 9). */
  const look = (dormant: number, woke: number) => ({ dormant: new Color(dormant), awake: new Color(woke) });
  /** D1: a district that never wakes keeps its dormant color and skips the wake shader entirely. */
  const applyWake: typeof wakePatch = def.neverWakes ? (m, l) => (m.color.copy(l.dormant), m) : (m, l) => wakePatch(m, { ...l, district });

  // Solids, merged per material, with the fresnel rim so big forms read (lights: WorldLighting).
  // The material color is white: the wake patch tints it dormant or awake.
  const materials: Record<SolidMaterial, MeshStandardMaterial> = {
    rock: applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.05 })), look(pal.rock, awake.rock)),
    metal: applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.35 })), look(pal.metal, awake.metal)),
    dark: applyWake(applyRim(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.2 })), look(pal.dark, awake.dark)),
    // Flight rings glow faintly so a line reads from far away.
    beacon: applyWake(
      applyRim(
        new MeshStandardMaterial({ color: 0xffffff, emissive: pal.beacon, emissiveIntensity: tuning.chamber.beaconGlow, roughness: 0.6, metalness: 0.3 }),
      ),
      look(pal.beacon, awake.beacon),
    ),
  };
  for (const [material, geometry] of renderGeometries(physics.expanded.solids, groupOf)) {
    const mesh = new Mesh(geometry, materials[material]);
    mesh.position.copy(zero);
    mesh.name = `${def.id}:${material}`;
    scene.add(mesh);
  }

  // Rail beam (visual only).
  const beamGeometry = physics.expanded.beams.length ? mergeGeometries(physics.expanded.beams.map((b) => solidGeometry(b)), false) : null;
  if (beamGeometry) {
    const beam = new Mesh(beamGeometry, materials.metal);
    beam.position.copy(zero);
    scene.add(beam);
  }

  // Glowing bands on ribs: HDR color above 1 feeds the bloom. Edge strips get a dimmer copy:
  // they are seen up close, where full bloom would swamp the view.
  const glow = new Color(...pal.glow);
  const awakeGlow = new Color(...awake.glow);
  const none = new Color(0, 0, 0);
  const glowLook = (dormant: Color, woke: Color) => applyWake(new MeshBasicMaterial({ color: 0xffffff }), { dormant, awake: woke, awakeEmissive: none });
  if (def.glowEdges.length > 0) {
    const edgeGeometry = mergeGeometries(def.glowEdges.map((b) => tagWakeGroup(solidGeometry(b), groupOf(b))), false);
    if (edgeGeometry) {
      const edges = new Mesh(
        edgeGeometry,
        glowLook(glow.clone().multiplyScalar(tuning.chamber.edgeGlow), awakeGlow.clone().multiplyScalar(tuning.wake.awakeEdgeGlow)),
      );
      edges.position.copy(zero);
      scene.add(edges);
    }
  }
  const glowing = physics.expanded.bands;
  if (glowing.length > 0) {
    const bandGeometry = mergeGeometries(glowing.map((b) => tagWakeGroup(solidGeometry(b), groupOf(b))), false);
    if (bandGeometry) {
      const bands = new Mesh(bandGeometry, glowLook(glow, awakeGlow));
      bands.position.copy(zero);
      scene.add(bands);
    }
  }

  // GDD 6: exits shown as lit paths. Dark while dormant, the awake glow once the wave has passed.
  const paths = def.litPaths ?? [];
  if (paths.length > 0) {
    const pathGeometry = mergeGeometries(paths.map((b) => tagWakeGroup(solidGeometry(b), groupOf(b))), false);
    if (pathGeometry) {
      const lit = new Mesh(pathGeometry, glowLook(new Color(...tuning.litPaths.dormant), awakeGlow.clone().multiplyScalar(tuning.litPaths.awake)));
      lit.position.copy(zero);
      lit.name = `${def.id}:lit-paths`;
      scene.add(lit);
    }
  }

  // D1b's lamp-spine: rings of lamps up the column. The node's wave is a sphere, so they light
  // from the bottom up as it climbs.
  const ringParts: BufferGeometry[] = [];
  for (const n of def.nodes ?? []) {
    if (!n.spine) continue;
    const c = spineCenter(n);
    const sp = tuning.spine;
    for (let i = 0; i < n.spine.rings; i++) {
      const crown = i === n.spine.rings - 1;
      const y = c[1] + ((i + 1) / n.spine.rings) * n.spine.height - (crown ? 0 : sp.ringInset);
      const ring = new TorusGeometry(n.spine.width * (crown ? sp.crownScale : sp.ringScale), sp.ringTube * (crown ? 2 : 1), 8, 32);
      ring.rotateX(Math.PI / 2);
      ring.translate(c[0], y, c[2]);
      ring.deleteAttribute('uv');
      ringParts.push(tagWakeGroup(ring, wake.nodeGroup(n.id)));
    }
  }
  if (ringParts.length > 0) {
    const rings = new Mesh(mergeGeometries(ringParts, false)!, glowLook(glow.clone().multiplyScalar(tuning.spine.dormantGlow), new Color(...awake.lamp)));
    rings.position.copy(zero);
    rings.name = `${def.id}:spine-rings`;
    scene.add(rings);
  }

  // Vents: a glowing ring and a dark grate disc at each updraft base.
  const heat = new Color(...pal.heat);
  const ventParts: BufferGeometry[] = [];
  const grateParts: BufferGeometry[] = [];
  for (const u of def.updrafts) {
    const ring = new RingGeometry(u.radius * 0.82, u.radius, 48);
    ring.rotateX(-Math.PI / 2);
    ring.translate(u.base[0], u.base[1] + 0.08, u.base[2]);
    ventParts.push(ring);
    const grate = new CylinderGeometry(u.radius * 0.82, u.radius * 0.82, 0.3, 48);
    grate.translate(u.base[0], u.base[1] + 0.15, u.base[2]);
    grateParts.push(grate);
  }
  if (ventParts.length) {
    const rings = new Mesh(mergeGeometries(ventParts), glowLook(heat, heat.clone().multiplyScalar(tuning.wake.awakeVentBoost)));
    rings.position.copy(zero);
    const grates = new Mesh(mergeGeometries(grateParts), new MeshStandardMaterial({ color: 0x2a1a12, emissive: new Color(0.35, 0.12, 0.04), roughness: 1 }));
    grates.position.copy(zero);
    scene.add(rings, grates);
  }

  const motes = buildUpdraftMotes(physics, origin, rng.fork('motes'), heat, updrafts);
  scene.add(motes.points);

  const train = buildTrainVisual(physics, awake.machine);
  scene.add(train.mesh);
  const movers = buildMoverVisual(physics, origin, awake.machine);
  if (movers) scene.add(movers.mesh, movers.cables);

  // Far landmarks: impostor shells, pre-hazed, unaffected by scene fog so they read from far away.
  // The Foundry's landmarks (GDD 6 D2) never wake in v1: the pale spire is the Heart, and the vast
  // lamp stays unlit.
  const landmarks: Array<{ mesh: Mesh; spin: number }> = [];
  for (const l of def.landmarks) {
    const geometry =
      l.kind === 'ring'
        ? new TorusGeometry(l.radius, l.tube, 12, 160)
        : l.kind === 'spire'
          ? new CylinderGeometry(l.radius * tuning.landmarks.spireTip, l.radius, l.height, 24, 1).translate(0, l.height / 2, 0)
          : new SphereGeometry(l.radius, 32, 16);
    const material =
      l.kind === 'ring'
        ? applyWake(new MeshBasicMaterial({ color: 0xffffff, fog: false }), { dormant: new Color(...l.color), awake: new Color(...awake.landmark), awakeEmissive: none })
        : new MeshBasicMaterial({ color: new Color(...l.color), fog: false });
    const mesh = new Mesh(geometry, material);
    mesh.position.copy(origin.toLocal(new Vector3(...l.center)));
    if (l.kind === 'ring') mesh.rotation.x = MathUtils.degToRad(l.tiltDeg);
    mesh.name = `${def.id}:landmark:${l.kind}`;
    scene.add(mesh);
    landmarks.push({ mesh, spin: l.kind === 'ring' ? MathUtils.degToRad(l.spinRate) : 0 });
  }
  const foundry = buildFoundryVisuals(scene, physics, origin, { district, applyWake, groupOf: (id) => (ownNodes.has(id) ? wake.nodeGroup(id) : 0) });

  return {
    update(dt, time, highlight) {
      motes.update(dt);
      train.update(time, highlight);
      movers?.update(time, highlight);
      for (const l of landmarks) l.mesh.rotation.z += l.spin * dt;
      foundry.update(time, highlight);
    },
  };
}

/** Drifting motes that make updraft columns readable (GDD 4). Positions are recomputed per frame in local space. */
function buildUpdraftMotes(physics: DistrictPhysics, origin: FloatingOrigin, rng: Rng, heat: Color, field: UpdraftField) {
  const defs = physics.def.updrafts;
  const per = tuning.updraft.motesPerColumn;
  const count = per * defs.length;
  const column = new Uint16Array(count);
  const angle = new Float32Array(count);
  const radius = new Float32Array(count);
  const height = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    column[i] = Math.floor(i / per);
    angle[i] = rng.range(0, Math.PI * 2);
    radius[i] = Math.sqrt(rng.next()) * 0.9;
    height[i] = rng.next();
  }
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  const material = new PointsMaterial({
    map: softDot(),
    size: tuning.updraft.moteSize,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.userData.noRebase = true;

  return {
    points,
    update(dt: number) {
      const o = origin.offset;
      for (let i = 0; i < count; i++) {
        const d = defs[column[i]!]!;
        height[i] = (height[i]! + (dt * d.speed * tuning.updraft.moteRise) / d.height) % 1;
        angle[i] = angle[i]! + dt * 0.15;
        const h = height[i]!;
        const r = radius[i]! * d.radius * (1 + h * 0.3);
        positions[i * 3] = d.base[0] + Math.cos(angle[i]!) * r - o.x;
        positions[i * 3 + 1] = d.base[1] + h * d.height - o.y;
        positions[i * 3 + 2] = d.base[2] + Math.sin(angle[i]!) * r - o.z;
        // Fade in at the bottom and out at the top.
        // Furnace columns (M4) show no motes until their valve wakes them.
        const fade = Math.min(1, h * 8) * (1 - MathUtils.smoothstep(h, 0.6, 1)) * 0.6 * field.strengthOf(d);
        colors[i * 3] = heat.r * fade;
        colors[i * 3 + 1] = heat.g * fade;
        colors[i * 3 + 2] = heat.b * fade;
      }
      geometry.attributes.position!.needsUpdate = true;
      geometry.attributes.color!.needsUpdate = true;
    },
  };
}

/** A soft round dot (white center, black edge): with additive blending the black adds nothing. */
function softDot(): CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#a0a0a0');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

/** One instanced mesh for every car of every train; the grapple candidate shimmers. */
function buildTrainVisual(physics: DistrictPhysics, awakeMachine: number) {
  const t = tuning.train;
  const cars = physics.trains.flatMap((train) => train.cars);
  const geometry = new BoxGeometry(t.carWidth, t.carHeight, t.carLength);
  // A warm self-glow (lit windows, in spirit) so the train reads from anywhere in the chamber.
  const material = applyRim(new MeshStandardMaterial({ color: 0xffffff, emissive: tuning.train.emissive, roughness: 0.6, metalness: 0.4 }));
  const base = new Color(0x56607a);
  wakePatch(material, machineLook(base, awakeMachine));
  const mesh = new InstancedMesh(geometry, material, Math.max(1, cars.length));
  mesh.frustumCulled = false;
  mesh.userData.noRebase = true;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3(1, 1, 1);
  const p = new Vector3();
  const tan = new Vector3();
  const up = new Vector3(0, 1, 0);
  const side = new Vector3();
  const basis = new Matrix4();
  const lit = new Color(1.6, 1.25, 0.8);
  const c = new Color();

  return {
    mesh,
    update(time: number, highlight: string | null) {
      cars.forEach((car, i) => {
        // Cars pitch with the track and lean into banked turns.
        car.train.carTransform(car.index, p, tan, up);
        p.sub(car.train.origin.offset);
        side.crossVectors(up, tan).normalize();
        up.crossVectors(tan, side).normalize();
        q.setFromRotationMatrix(basis.makeBasis(side, up, tan));
        mesh.setMatrixAt(i, m.compose(p, q, s));
        const shimmer = car.id === highlight ? 0.35 + 0.35 * Math.sin(time * Math.PI * 2 * tuning.grapple.shimmerRate) : 0;
        mesh.setColorAt(i, c.copy(base).lerp(lit, Math.max(0, shimmer)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}

/** Pendulum weights and circling barges (D49): one instanced mesh, plus the pendulum cables. */
/**
 * Trains and movers carry their color per instance, so the wake look is a multiplier: white while
 * dormant, and the awake machine color over the instance's base color once awake.
 */
function machineLook(base: Color, awakeMachine: number) {
  const target = new Color(awakeMachine);
  const ratio = new Color(target.r / Math.max(1e-3, base.r), target.g / Math.max(1e-3, base.g), target.b / Math.max(1e-3, base.b));
  return { dormant: new Color(1, 1, 1), awake: ratio, awakeEmissive: target.clone().multiplyScalar(tuning.wake.awakeEmissive) };
}

function buildMoverVisual(physics: DistrictPhysics, origin: FloatingOrigin, awakeMachine: number) {
  const movers = physics.movers;
  if (movers.length === 0) return null;
  const mv = tuning.movers;
  const material = wakePatch(
    applyRim(new MeshStandardMaterial({ color: 0xffffff, emissive: mv.emissive, roughness: 0.7, metalness: 0.45 })),
    machineLook(new Color(mv.baseColor), awakeMachine),
  );
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, movers.length);
  mesh.frustumCulled = false;
  mesh.userData.noRebase = true;
  const pendulums = movers.filter((m) => m.def.kind === 'pendulum');
  const cablePositions = new Float32Array(Math.max(1, pendulums.length) * 6);
  const cableGeometry = new BufferGeometry();
  cableGeometry.setAttribute('position', new BufferAttribute(cablePositions, 3));
  const cables = new LineSegments(cableGeometry, new LineBasicMaterial({ color: mv.cableColor }));
  cables.frustumCulled = false;
  cables.userData.noRebase = true;

  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const axis = new Vector3();
  const scale = new Vector3();
  const up = new Vector3(0, 1, 0);
  const fwd = new Vector3(0, 0, 1);
  const base = new Color(mv.baseColor);
  const lit = new Color(...mv.litColor);
  const c = new Color();
  return {
    mesh,
    cables,
    update(time: number, highlight: string | null) {
      let k = 0;
      movers.forEach((mover, i) => {
        mover.center(p).sub(origin.offset);
        mover.heading(axis);
        // Weights stand along their cable (local y); barges lie along their path (local z).
        q.setFromUnitVectors(mover.def.kind === 'pendulum' ? up : fwd, axis);
        scale.set(...mover.def.size);
        mesh.setMatrixAt(i, m.compose(p, q, scale));
        const shimmer = mover.id === highlight ? 0.35 + 0.35 * Math.sin(time * Math.PI * 2 * tuning.grapple.shimmerRate) : 0;
        mesh.setColorAt(i, c.copy(base).lerp(lit, Math.max(0, shimmer)));
        if (mover.def.kind === 'pendulum') {
          const pivot = mover.def.pivot;
          cablePositions[k * 6] = pivot[0] - origin.offset.x;
          cablePositions[k * 6 + 1] = pivot[1] - origin.offset.y;
          cablePositions[k * 6 + 2] = pivot[2] - origin.offset.z;
          mover.getPoint(p);
          cablePositions[k * 6 + 3] = p.x;
          cablePositions[k * 6 + 4] = p.y;
          cablePositions[k * 6 + 5] = p.z;
          k++;
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      cableGeometry.attributes.position!.needsUpdate = true;
    },
  };
}
