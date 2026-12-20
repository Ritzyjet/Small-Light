import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { BufferGeometry, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { PaletteDef } from '../world/district';
import { solidGeometry, tagWakeGroup } from '../world/districtGeometry';
import { applyWake } from './wakeMaterial';
import type { NodeInteraction, WakeField } from './wakeField';

/**
 * What the player sees of the wake system besides the wave itself (GDD 7):
 * - each node's core, floating over its pedestal: a faint slow pulse while dormant (the lit thing in
 *   the dark that draws you to it), brightening as Interact is held, steady and spinning once awake;
 * - echo lamps on distant structure, dark until their echo arrives (through the wake shader);
 * - the first-use key glyph (GDD 12, D5), shown beside a node in reach until the first node wakes.
 */
export class NodeVisuals {
  private readonly cores: Array<{ id: string; mesh: Mesh; material: MeshBasicMaterial; base: Vector3 }> = [];
  private readonly glyph: Sprite;
  private readonly coreColor: Color;
  /** Set once any node has ever been woken: the glyph has done its job. */
  taught: boolean;

  constructor(
    scene: Scene,
    private readonly field: WakeField,
    private readonly origin: FloatingOrigin,
    palette: PaletteDef,
  ) {
    const w = tuning.wake;
    this.coreColor = new Color(...palette.awake.lamp);
    const coreGeometry = new OctahedronGeometry(w.coreSize, 0);
    for (const n of field.nodes) {
      const material = new MeshBasicMaterial({ color: this.coreColor.clone(), transparent: true, blending: AdditiveBlending, depthWrite: false });
      const mesh = new Mesh(coreGeometry, material);
      const base = new Vector3(n.position[0], n.position[1] + w.coreHeight, n.position[2]);
      mesh.userData.noRebase = true;
      mesh.name = `node:${n.id}`;
      scene.add(mesh);
      this.cores.push({ id: n.id, mesh, material, base });
    }

    // Echo lamps: one merged mesh, each lamp tagged with its echo's group so it stays lit.
    const lampParts: BufferGeometry[] = [];
    for (const n of field.nodes) {
      n.echoes.forEach((e, i) => lampParts.push(tagWakeGroup(solidGeometry({ center: e.position, size: e.size }), field.echoGroup(n.id, i))));
    }
    if (lampParts.length) {
      const geometry = mergeGeometries(lampParts, false);
      lampParts.forEach((g) => g.dispose());
      if (geometry) {
        const lamps = new Mesh(
          geometry,
          applyWake(new MeshBasicMaterial({ color: 0xffffff }), {
            dormant: new Color(...w.lampDormant),
            awake: new Color(...palette.awake.lamp),
            awakeEmissive: new Color(0, 0, 0),
          }),
        );
        lamps.position.copy(origin.toLocal(new Vector3()));
        lamps.name = 'echo-lamps';
        scene.add(lamps);
      }
    }

    this.glyph = new Sprite(new SpriteMaterial({ map: keyGlyph('E'), transparent: true, depthWrite: false, opacity: 0 }));
    this.glyph.scale.setScalar(w.glyphSize);
    this.glyph.userData.noRebase = true;
    this.glyph.visible = false;
    scene.add(this.glyph);
    this.taught = field.activated.size > 0;
  }

  /** Per rendered frame. `interaction` gives the node in reach and the hold progress. */
  update(dt: number, time: number, interaction: NodeInteraction): void {
    const w = tuning.wake;
    const o = this.origin.offset;
    if (this.field.activated.size > 0) this.taught = true;
    for (const c of this.cores) {
      const awake = this.field.activated.has(c.id);
      const charging = interaction.target?.id === c.id ? interaction.charge : 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * Math.PI * 2 * w.corePulseHz);
      const dormant = w.coreDormantGlow[0] + (w.coreDormantGlow[1] - w.coreDormantGlow[0]) * pulse;
      const glow = awake ? w.coreAwakeGlow : dormant + (w.coreChargedGlow - dormant) * charging;
      c.material.color.copy(this.coreColor).multiplyScalar(glow);
      c.mesh.rotation.y += dt * (awake ? w.coreSpinAwake : w.coreSpinDormant + charging * w.coreSpinAwake);
      c.mesh.position.set(c.base.x - o.x, c.base.y - o.y + (awake ? 0 : 0.08 * Math.sin(time * 1.3)), c.base.z - o.z);
    }

    // The key glyph: only until the first wake, only while a node is in reach.
    const target = interaction.target;
    const show = !this.taught && target !== null;
    const m = this.glyph.material;
    m.opacity = Math.max(0, Math.min(1, m.opacity + (show ? dt : -dt) * 3));
    this.glyph.visible = m.opacity > 0.01;
    if (target) {
      this.glyph.position.set(target.position[0] - o.x, target.position[1] + w.glyphHeight - o.y, target.position[2] - o.z);
    }
  }
}

/** A key-cap shape with its caption (D5: the one exception to "no letters"). */
function keyGlyph(caption: string): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const r = 22;
    const pad = 14;
    ctx.fillStyle = 'rgba(20, 22, 30, 0.55)';
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.9)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, r);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 240, 220, 0.95)';
    ctx.font = 'bold 60px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(caption, size / 2, size / 2 + 3);
  }
  return new CanvasTexture(canvas);
}
