import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { BufferGeometry, Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { LeftThingDef, LeftThingKind } from '../world/district';

/**
 * Things the child left behind (GDD 10), built from primitives at the scale of a child's hand.
 * Warm, worn, human-made colors against the cold machine; each glows faintly, so a mitten on a
 * dark floor reads as something that matters. Not collectible: they stay where they were left.
 */

interface Part {
  geometry: BufferGeometry;
  color: number;
  at: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

const C = {
  wool: 0xc8483e,
  woolDark: 0x8e2f2a,
  ball: 0x3d86c6,
  ballBand: 0xf2d24a,
  leather: 0x6b4428,
  sole: 0x2a1c14,
  tin: 0x9aa4ae,
  wood: 0xb07a48,
  woodDark: 0x7a5030,
  brass: 0xc09040,
  glass: 0xffd890,
  blanket: 0x6f8f5a,
  blanketStripe: 0xd8c08a,
  chalk: 0xf2ede2,
  ribbon: 0xe0405a,
};

function parts(kind: LeftThingKind): Part[] {
  switch (kind) {
    case 'mitten':
      return [
        { geometry: new BoxGeometry(0.11, 0.035, 0.15), color: C.wool, at: [0, 0.018, 0] },
        { geometry: new BoxGeometry(0.04, 0.03, 0.06), color: C.wool, at: [0.07, 0.016, 0.02], rot: [0, 0.5, 0] },
        { geometry: new BoxGeometry(0.12, 0.04, 0.03), color: C.woolDark, at: [0, 0.02, -0.08] },
      ];
    case 'ball':
      return [
        { geometry: new SphereGeometry(0.1, 16, 12), color: C.ball, at: [0, 0.1, 0] },
        { geometry: new TorusGeometry(0.1, 0.012, 6, 24), color: C.ballBand, at: [0, 0.1, 0], rot: [0.4, 0, 0] },
      ];
    case 'boot':
      return [
        { geometry: new BoxGeometry(0.09, 0.03, 0.2), color: C.sole, at: [0, 0.015, 0] },
        { geometry: new BoxGeometry(0.085, 0.07, 0.18), color: C.leather, at: [0, 0.065, 0.005] },
        { geometry: new BoxGeometry(0.08, 0.13, 0.08), color: C.leather, at: [0, 0.14, 0.055] },
      ];
    case 'cup':
      return [
        { geometry: new CylinderGeometry(0.045, 0.04, 0.09, 14, 1, true), color: C.tin, at: [0, 0.045, 0] },
        { geometry: new CylinderGeometry(0.04, 0.04, 0.005, 14), color: C.tin, at: [0, 0.003, 0] },
        { geometry: new TorusGeometry(0.025, 0.006, 6, 12, Math.PI), color: C.tin, at: [0.05, 0.05, 0], rot: [0, 0, -Math.PI / 2] },
      ];
    case 'bird':
      // D16: the carved wooden bird. The adult still carries it at the end.
      return [
        { geometry: new SphereGeometry(0.05, 14, 10), color: C.wood, at: [0, 0.045, 0], scale: [1.5, 0.95, 1] },
        { geometry: new SphereGeometry(0.03, 12, 8), color: C.wood, at: [0.07, 0.085, 0] },
        { geometry: new ConeGeometry(0.012, 0.035, 8), color: C.woodDark, at: [0.105, 0.085, 0], rot: [0, 0, -Math.PI / 2] },
        { geometry: new BoxGeometry(0.06, 0.01, 0.045), color: C.woodDark, at: [-0.085, 0.06, 0], rot: [0, 0, 0.35] },
        { geometry: new SphereGeometry(0.006, 6, 4), color: C.sole, at: [0.088, 0.095, 0.022] },
        { geometry: new SphereGeometry(0.006, 6, 4), color: C.sole, at: [0.088, 0.095, -0.022] },
      ];
    case 'lantern':
      return [
        { geometry: new CylinderGeometry(0.07, 0.08, 0.025, 12), color: C.brass, at: [0, 0.0125, 0] },
        { geometry: new CylinderGeometry(0.055, 0.055, 0.14, 12, 1, true), color: C.glass, at: [0, 0.095, 0] },
        { geometry: new ConeGeometry(0.075, 0.06, 12), color: C.brass, at: [0, 0.195, 0] },
        { geometry: new TorusGeometry(0.035, 0.006, 6, 16), color: C.brass, at: [0, 0.245, 0] },
      ];
    case 'blanket':
      return [
        { geometry: new BoxGeometry(1.2, 0.03, 0.8), color: C.blanket, at: [0, 0.015, 0] },
        { geometry: new BoxGeometry(1.2, 0.032, 0.08), color: C.blanketStripe, at: [0, 0.016, 0.25] },
        { geometry: new BoxGeometry(1.2, 0.032, 0.08), color: C.blanketStripe, at: [0, 0.016, -0.25] },
        // A rumple where someone sat.
        { geometry: new CylinderGeometry(0.12, 0.12, 0.8, 10), color: C.blanket, at: [0.45, 0.05, 0], rot: [Math.PI / 2, 0, 0] },
      ];
    case 'chalkStub':
      return [{ geometry: new CylinderGeometry(0.012, 0.012, 0.045, 8), color: C.chalk, at: [0, 0.012, 0], rot: [0, 0, Math.PI / 2] }];
    case 'ribbon':
      return [
        { geometry: new BoxGeometry(0.4, 0.004, 0.025), color: C.ribbon, at: [0, 0.003, 0], rot: [0, 0.2, 0] },
        { geometry: new BoxGeometry(0.25, 0.004, 0.025), color: C.ribbon, at: [0.24, 0.003, 0.06], rot: [0, -0.5, 0] },
      ];
  }
}

export function buildLeftThings(scene: Scene, things: readonly LeftThingDef[], origin: FloatingOrigin): Group {
  const group = new Group();
  group.name = 'left-things';
  group.position.copy(origin.toLocal(new Vector3()));
  const materials = new Map<number, MeshStandardMaterial>();
  const material = (color: number) => {
    let m = materials.get(color);
    if (!m) {
      const c = new Color(color);
      m = new MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: tuning.leftThings.glow, roughness: 0.85, metalness: color === C.tin || color === C.brass ? 0.5 : 0 });
      materials.set(color, m);
    }
    return m;
  };
  for (const t of things) {
    const thing = new Group();
    thing.name = `left:${t.kind}${t.keepsake ? ':keepsake' : ''}`;
    thing.position.set(...t.position);
    thing.rotation.y = MathUtils.degToRad(t.yawDeg);
    for (const p of parts(t.kind)) {
      const mesh = new Mesh(p.geometry, material(p.color));
      mesh.position.set(...p.at);
      if (p.rot) mesh.rotation.set(...p.rot);
      if (p.scale) mesh.scale.set(...p.scale);
      thing.add(mesh);
    }
    // The camp's lantern still burns low: the one warm light in the Hull.
    if (t.kind === 'lantern' && t.camp) {
      const l = tuning.leftThings.campLight;
      const light = new PointLight(new Color(...l.color), l.intensity, l.distance, l.decay);
      light.position.set(0, 0.12, 0);
      thing.add(light);
      // The glass glows.
      const glass = thing.children[1] as Mesh;
      glass.material = new MeshStandardMaterial({ color: C.glass, emissive: new Color(...l.color), emissiveIntensity: l.glassGlow, transparent: true, opacity: 0.85 });
    }
    group.add(thing);
  }
  scene.add(group);
  return group;
}
