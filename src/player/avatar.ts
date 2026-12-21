import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import type { Scene } from 'three';
import { tuning } from '../tuning';
import type { Collider } from '../world/platforms';
import { emptyRayHit } from '../world/collision';
import type { Player } from './player';

/**
 * The wanderer, built from primitives with procedural animation (GDD 3): hooded and faceless,
 * a long weathered coat, a trailing verlet scarf, and the hand-made glider (wood frame, canvas
 * sail with patches in other fabrics) stowed on the back until unfurled. Plus the hemp rope and
 * a soft blob contact shadow, the only shadow in the game (GDD 9).
 */

const COLORS = {
  coat: 0x4b4136,
  coatPatch: 0x5e5446,
  hood: 0x3f372e,
  face: 0x07070a,
  legs: 0x2b2722,
  scarf: 0x8a3b2e,
  wood: 0x7a5232,
  canvas: 0xd9ccae,
  patches: [0x6f7f8f, 0xa98a4a, 0x8a5a44, 0x6d7a55],
  rope: 0xb49464,
};

export class Avatar {
  private readonly root = new Group();
  private readonly body = new Group();
  private readonly legL: Mesh;
  private readonly legR: Mesh;
  private readonly glider = new Group();
  private readonly sail: Group;
  private readonly scarf: ScarfRibbon;
  private readonly rope: Line;
  private readonly ropePositions: Float32Array;
  private readonly ropeMaterial: LineBasicMaterial;
  private readonly ropeRest = new Color(COLORS.rope);
  private readonly ropeWarm = new Color();
  private ropeTime = 0;
  private readonly shadow: Mesh;
  private walkPhase = 0;
  private readonly hit = emptyRayHit();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  private readonly q = new Quaternion();
  private facing = 0;
  private lean = 0;

  constructor(
    scene: Scene,
    private readonly collision: Collider,
  ) {
    // A faint warm self-glow keeps the small figure readable against the dark machine (GDD 3, 9).
    const glow = tuning.avatar.selfGlow;
    const coat = new MeshStandardMaterial({ color: COLORS.coat, emissive: COLORS.coat, emissiveIntensity: glow * 0.6, roughness: 1, flatShading: true });
    const hoodMat = new MeshStandardMaterial({ color: COLORS.hood, roughness: 1, flatShading: true });

    // Body pivots at the hips (0.85 m), so lying prone in flight rotates about the middle.
    const coatMesh = new Mesh(new CylinderGeometry(0.17, 0.36, 1.05, 7), coat);
    coatMesh.position.y = 0.1;
    const patch = new Mesh(new CylinderGeometry(0.171, 0.25, 0.25, 7, 1, true, 0.4, 0.9), new MeshStandardMaterial({ color: COLORS.coatPatch, roughness: 1, flatShading: true, side: DoubleSide }));
    patch.position.y = -0.18;
    const shoulders = new Mesh(new SphereGeometry(0.2, 7, 5), coat);
    shoulders.position.y = 0.6;
    shoulders.scale.set(1.25, 0.6, 0.9);
    const hood = new Mesh(new SphereGeometry(0.16, 8, 6), hoodMat);
    hood.position.set(0, 0.78, 0.02);
    const hoodTip = new Mesh(new ConeGeometry(0.1, 0.22, 7), hoodMat);
    hoodTip.position.set(0, 0.9, 0.09);
    hoodTip.rotation.x = 0.7;
    // The face is a dark hollow: faceless from every normal angle.
    const face = new Mesh(new SphereGeometry(0.115, 8, 6), new MeshBasicMaterial({ color: COLORS.face }));
    face.position.set(0, 0.76, -0.07);
    face.scale.set(1, 1.1, 0.6);
    const legGeometry = new CylinderGeometry(0.055, 0.05, 0.55, 5);
    legGeometry.translate(0, -0.275, 0);
    const legMat = new MeshStandardMaterial({ color: COLORS.legs, roughness: 1 });
    this.legL = new Mesh(legGeometry, legMat);
    this.legR = new Mesh(legGeometry, legMat);
    this.legL.position.set(-0.1, -0.3, 0);
    this.legR.position.set(0.1, -0.3, 0);
    this.body.add(coatMesh, patch, shoulders, hood, hoodTip, face, this.legL, this.legR);
    this.body.position.y = 0.85;

    this.sail = buildSail();
    this.glider.add(this.sail);
    this.root.add(this.body, this.glider);
    this.root.userData.noRebase = true;
    scene.add(this.root);

    this.scarf = new ScarfRibbon(scene);

    const ropeGeometry = new BufferGeometry();
    this.ropePositions = new Float32Array(ROPE_POINTS * 3);
    ropeGeometry.setAttribute('position', new BufferAttribute(this.ropePositions, 3));
    this.ropeMaterial = new LineBasicMaterial({ color: COLORS.rope });
    this.rope = new Line(ropeGeometry, this.ropeMaterial);
    this.rope.frustumCulled = false;
    this.rope.userData.noRebase = true;
    this.rope.visible = false;
    scene.add(this.rope);

    this.shadow = new Mesh(
      new CircleGeometry(0.5, 20),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    this.shadow.userData.noRebase = true;
    this.shadow.renderOrder = 1;
    scene.add(this.shadow);
  }

  onRebase(shift: Readonly<Vector3>): void {
    this.scarf.shift(shift);
  }

  private glowBase: Array<[MeshStandardMaterial, number]> | null = null;

  /** Scales the wanderer's self-glow (1 = as built). Glide Trials fade it as the signal is lost (D127). */
  setGlow(level: number): void {
    if (!this.glowBase) {
      this.glowBase = [];
      const seen = new Set<MeshStandardMaterial>();
      this.root.traverse((o) => {
        const m = (o as Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
          if (mat instanceof MeshStandardMaterial && !seen.has(mat)) {
            seen.add(mat);
            this.glowBase!.push([mat, mat.emissiveIntensity]);
          }
        }
      });
    }
    for (const [mat, base] of this.glowBase) mat.emissiveIntensity = base * level;
  }

  update(dt: number, player: Player, interp: Vector3, ropeTarget: Vector3 | null): void {
    const flying = player.state === 'gliding' || player.state === 'towed';
    const open = player.sailOpen;
    const ease = open * open * (3 - 2 * open);

    // Orientation: heading on foot; flight direction, pitch and bank in the air.
    const v = this.tmp;
    if (player.state === 'gliding') player.glideVelocity(v);
    else v.copy(player.velocity);
    const hSpeed = Math.hypot(v.x, v.z);
    const onWall = player.state === 'wallrunning' || player.state === 'climbing';
    if (player.state === 'gliding' || onWall) this.facing = player.heading;
    else if (hSpeed > 0.3) this.facing = lerpAngle(this.facing, Math.atan2(-v.x, -v.z), 1 - Math.exp(-dt * 10));
    // D157: a tucked dive pitches the body nose-down along the velocity over `tuckPitchTime`.
    const tuck = player.tucked ? MathUtils.smoothstep(player.tuckTime, 0, Math.max(tuning.falling.tuckPitchTime, 1e-3)) : 0;
    const pitch = flying || tuck > 0 ? Math.atan2(v.y, Math.max(hSpeed, 1e-3)) : 0;
    const pose = Math.max(ease, tuck);
    // Wall runs lean away from the wall, feet on it.
    const wallLean = player.state === 'wallrunning' ? -player.wallSide * tuning.avatar.wallRunLean : 0;
    this.lean = MathUtils.lerp(this.lean, wallLean, 1 - Math.exp(-dt * 10));
    const bank = (flying ? player.bank : 0) + this.lean;
    this.root.position.copy(interp);
    this.root.rotation.set(0, 0, 0);
    this.root.rotateY(this.facing);
    this.root.rotateX(pitch * pose);
    this.root.rotateZ(-bank);

    // Body: upright on foot, prone under the wing in flight (and in a tucked dive).
    this.body.rotation.x = -Math.PI / 2 * pose * 0.92;
    this.body.position.y = MathUtils.lerp(0.85, 1.05, pose);

    // Walk cycle and skid tumble; a quick stride on walls, a slow reach-and-step climbing.
    if (onWall) {
      const climbing = player.state === 'climbing';
      const rate = climbing ? player.velocity.length() * tuning.avatar.climbCycleRate : hSpeed * tuning.avatar.walkCycleRate * 0.5;
      this.walkPhase += dt * rate;
      const swing = Math.sin(this.walkPhase) * (climbing ? 0.5 : 0.8);
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.body.rotation.x = climbing ? -tuning.avatar.climbLean : 0;
    } else if (player.state === 'grounded' && player.skidTimer <= 0) {
      this.walkPhase += dt * hSpeed * tuning.avatar.walkCycleRate;
      const swing = Math.sin(this.walkPhase) * Math.min(1, hSpeed / tuning.grounded.walkSpeed) * 0.55;
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.body.position.y += Math.abs(Math.cos(this.walkPhase)) * 0.03 * Math.min(1, hSpeed);
    } else {
      this.legL.rotation.x = MathUtils.lerp(this.legL.rotation.x, flying ? 0.15 : 0.3, 1 - Math.exp(-dt * 6));
      this.legR.rotation.x = MathUtils.lerp(this.legR.rotation.x, flying ? 0.05 : -0.2, 1 - Math.exp(-dt * 6));
    }
    this.body.rotation.z = player.skidTimer > 0 ? Math.sin(player.skidTimer * 12) * 0.35 : 0;

    // Glider: folded on the back when stowed, spread above the body when open.
    this.glider.position.set(0, MathUtils.lerp(1.15, 1.75, ease), MathUtils.lerp(0.28, 0.1, ease));
    this.glider.rotation.set(MathUtils.lerp(-1.35, 0, ease), 0, 0);
    this.sail.scale.set(MathUtils.lerp(0.12, 1, ease), 1, MathUtils.lerp(0.35, 1, ease));

    // Scarf anchored at the neck, streaming against the motion.
    const neck = this.tmp2.set(0, 0.62, 0.05);
    this.body.localToWorld(neck);
    this.scarf.update(dt, neck, player.state === 'gliding' ? player.glideVelocity(new Vector3()) : player.velocity);

    this.updateRope(dt, player, ropeTarget);
    this.updateShadow(interp);
  }

  private updateRope(dt: number, player: Player, target: Vector3 | null): void {
    if (!target) {
      this.rope.visible = false;
      return;
    }
    this.rope.visible = true;
    this.ropeTime += dt;
    const gr = tuning.grapple;
    const hand = this.tmp2.set(0, 0.5, -0.2);
    this.body.localToWorld(hand);
    // D159: slack, the rope sags; as it tenses it straightens, warms and vibrates.
    const dist = hand.distanceTo(target);
    const tension = player.ropeTension;
    const sag = player.tow ? (1 - tension) * Math.min(gr.sagMax, (player.tow.ropeLength || dist) * gr.sagShare) : Math.min(2, dist * 0.02);
    this.ropeWarm.setHex(tuning.avatar.ropeTautColor);
    this.ropeMaterial.color.copy(this.ropeRest).lerp(this.ropeWarm, tension);
    // Vibration across the rope, in the horizontal direction square to it.
    const dx = target.x - hand.x;
    const dz = target.z - hand.z;
    const across = Math.hypot(dx, dz);
    const sx = across > 1e-3 ? -dz / across : 1;
    const sz = across > 1e-3 ? dx / across : 0;
    const buzz = tension * tension * gr.vibrateAmplitude * Math.sin(this.ropeTime * Math.PI * 2 * gr.vibrateHz);
    for (let i = 0; i < ROPE_POINTS; i++) {
      const t = i / (ROPE_POINTS - 1);
      const hump = Math.sin(Math.PI * t);
      this.ropePositions[i * 3] = MathUtils.lerp(hand.x, target.x, t) + sx * buzz * hump;
      this.ropePositions[i * 3 + 1] = MathUtils.lerp(hand.y, target.y, t) - hump * sag;
      this.ropePositions[i * 3 + 2] = MathUtils.lerp(hand.z, target.z, t) + sz * buzz * hump;
    }
    this.rope.geometry.attributes.position!.needsUpdate = true;
  }

  private updateShadow(feet: Vector3): void {
    const origin = this.tmp.copy(feet);
    origin.y += 0.5;
    const max = tuning.avatar.shadowMaxHeight;
    const hit = this.collision.raycast(origin, DOWN, max, this.hit);
    if (!hit) {
      this.shadow.visible = false;
      return;
    }
    const height = Math.max(0, hit.distance - 0.5);
    this.shadow.visible = true;
    this.shadow.position.copy(hit.point).addScaledVector(hit.normal, 0.03);
    this.shadow.quaternion.setFromUnitVectors(Z_AXIS, hit.normal);
    this.shadow.scale.setScalar(1 + height * 0.04);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.5 * (1 - height / max);
  }
}

const ROPE_POINTS = 24;
const DOWN = new Vector3(0, -1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

/** Wood frame, canvas sail, patches in other fabrics. Spans 5.4 m; nose toward -z. */
function buildSail(): Group {
  const g = new Group();
  const canvas = new MeshStandardMaterial({
    color: COLORS.canvas,
    emissive: COLORS.canvas,
    emissiveIntensity: tuning.avatar.selfGlow,
    roughness: 1,
    side: DoubleSide,
    flatShading: true,
  });
  const shape = new BufferGeometry();
  // Nose, left tip, trailing center, right tip, with a little dihedral.
  const verts = new Float32Array([
    0, 0, -1.3, -2.7, 0.18, 0.9, 0, 0, 0.45,
    0, 0, -1.3, 0, 0, 0.45, 2.7, 0.18, 0.9,
  ]);
  shape.setAttribute('position', new BufferAttribute(verts, 3));
  shape.computeVertexNormals();
  g.add(new Mesh(shape, canvas));

  // Patches: small quads just above the canvas, in other fabrics.
  const patchSpots: Array<[number, number, number, number]> = [
    [-1.4, 0.35, 0.5, 0.4],
    [1.1, 0.25, 0.45, 0.35],
    [-0.5, -0.4, 0.35, 0.3],
    [1.9, 0.62, 0.3, 0.22],
  ];
  patchSpots.forEach(([x, z, w, d], i) => {
    const patchColor = COLORS.patches[i % COLORS.patches.length]!;
    const p = new Mesh(
      new CylinderGeometry(1, 1, 0.01, 4),
      new MeshStandardMaterial({ color: patchColor, emissive: patchColor, emissiveIntensity: tuning.avatar.selfGlow, roughness: 1 }),
    );
    p.scale.set(w, 1, d);
    const y = (Math.abs(x) / 2.7) * 0.18 * (z > 0 ? 1 : 0.6) + 0.012;
    p.position.set(x, y, z);
    p.rotation.y = Math.PI / 4;
    g.add(p);
  });

  // Frame: keel, two leading edges, a crossbar. Hand-made and slightly uneven.
  const wood = new MeshStandardMaterial({ color: COLORS.wood, emissive: COLORS.wood, emissiveIntensity: tuning.avatar.selfGlow, roughness: 0.9 });
  const spar = (a: Vector3, b: Vector3, r: number) => {
    const len = a.distanceTo(b);
    const m = new Mesh(new CylinderGeometry(r, r * 0.9, len, 5), wood);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(m);
  };
  spar(new Vector3(0, -0.02, -1.35), new Vector3(0, -0.02, 0.55), 0.03);
  spar(new Vector3(0, -0.01, -1.3), new Vector3(-2.72, 0.17, 0.92), 0.026);
  spar(new Vector3(0, -0.01, -1.3), new Vector3(2.72, 0.17, 0.92), 0.026);
  spar(new Vector3(-1.6, 0.08, 0.05), new Vector3(1.62, 0.09, 0.04), 0.022);
  return g;
}

/** A simple verlet ribbon (GDD 3: "scarf as a simple verlet ribbon"). World-space, local coordinates. */
class ScarfRibbon {
  private readonly points: Vector3[] = [];
  private readonly old: Vector3[] = [];
  private readonly positions: Float32Array;
  private readonly mesh: Mesh;
  private readonly side = new Vector3();
  private readonly dir = new Vector3();
  private initialized = false;

  constructor(scene: Scene) {
    const n = tuning.avatar.scarfSegments;
    for (let i = 0; i < n; i++) {
      this.points.push(new Vector3());
      this.old.push(new Vector3());
    }
    this.positions = new Float32Array(n * 2 * 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    this.mesh = new Mesh(
      geometry,
      new MeshStandardMaterial({ color: new Color(COLORS.scarf), emissive: COLORS.scarf, emissiveIntensity: tuning.avatar.selfGlow, roughness: 1, side: DoubleSide }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.userData.noRebase = true;
    scene.add(this.mesh);
  }

  shift(s: Readonly<Vector3>): void {
    for (const p of this.points) p.sub(s);
    for (const p of this.old) p.sub(s);
  }

  update(dt: number, anchor: Vector3, velocity: Vector3): void {
    const n = this.points.length;
    const seg = tuning.avatar.scarfSegmentLength;
    if (!this.initialized || this.points[0]!.distanceTo(anchor) > 5) {
      for (let i = 0; i < n; i++) {
        this.points[i]!.copy(anchor).add(new Vector3(0, -i * seg, i * seg * 0.3));
        this.old[i]!.copy(this.points[i]!);
      }
      this.initialized = true;
    }
    const step = Math.min(dt, 1 / 30);
    // Air drag pulls the cloth toward the air's velocity (still air: zero), so it streams behind.
    const drag = Math.min(1, step * 6);
    for (let i = 1; i < n; i++) {
      const p = this.points[i]!;
      const o = this.old[i]!;
      const vx = p.x - o.x;
      const vy = p.y - o.y;
      const vz = p.z - o.z;
      o.copy(p);
      p.x += vx * (1 - drag);
      p.y += vy * (1 - drag) - 9.8 * step * step * 0.4;
      p.z += vz * (1 - drag);
    }
    this.points[0]!.copy(anchor);
    this.old[0]!.copy(anchor).addScaledVector(velocity, -step);
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 1; i < n; i++) {
        const a = this.points[i - 1]!;
        const b = this.points[i]!;
        this.dir.subVectors(b, a);
        const d = this.dir.length() || 1e-6;
        const corr = (d - seg) / d;
        if (i === 1) b.addScaledVector(this.dir, -corr);
        else {
          a.addScaledVector(this.dir, corr * 0.5);
          b.addScaledVector(this.dir, -corr * 0.5);
        }
      }
    }
    const w = tuning.avatar.scarfWidth;
    for (let i = 0; i < n; i++) {
      const p = this.points[i]!;
      const next = this.points[Math.min(n - 1, i + 1)]!;
      const prev = this.points[Math.max(0, i - 1)]!;
      this.dir.subVectors(next, prev);
      this.side.set(this.dir.z, 0, -this.dir.x);
      if (this.side.lengthSq() < 1e-8) this.side.set(1, 0, 0);
      this.side.normalize().multiplyScalar(w * (1 - (i / n) * 0.3));
      this.positions[i * 6] = p.x + this.side.x;
      this.positions[i * 6 + 1] = p.y + this.side.y;
      this.positions[i * 6 + 2] = p.z + this.side.z;
      this.positions[i * 6 + 3] = p.x - this.side.x;
      this.positions[i * 6 + 4] = p.y - this.side.y;
      this.positions[i * 6 + 5] = p.z - this.side.z;
    }
    this.mesh.geometry.attributes.position!.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

