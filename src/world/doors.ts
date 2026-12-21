import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three';
import type { Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { tuning } from '../tuning';
import type { DoorDef } from './district';
import { applyRim } from '../render/lighting';

/**
 * Small doors (GDD 6, D1): an old panel that grinds aside when the wanderer comes near, then stays
 * open (D69). Its collision is dropped once it is `doors.passableAt` open. The door is the
 * threshold: beyond it the next district is already there (GDD 5: no loading screens).
 */
export class Doors {
  /** Open amount per door, 0..1. */
  readonly open = new Map<string, number>();
  private readonly opening = new Set<string>();
  /** The door that began to open during the last step (for its sound), or null. */
  started: string | null = null;

  constructor(
    readonly defs: readonly DoorDef[],
    /** Called once a door's panel stops blocking. */
    private readonly onPassable: (id: string) => void,
    alreadyOpen: readonly string[] = [],
  ) {
    for (const d of defs) {
      const isOpen = alreadyOpen.includes(d.id);
      this.open.set(d.id, isOpen ? 1 : 0);
      if (isOpen) onPassable(d.id);
    }
  }

  /** Doors open enough to pass (saved). */
  get opened(): string[] {
    return this.defs.filter((d) => (this.open.get(d.id) ?? 0) >= tuning.doors.passableAt).map((d) => d.id);
  }

  /** Per fixed step. `player` is absolute. Returns the id of a door that just became passable. */
  fixedUpdate(dt: number, player: Vector3): string | null {
    let passable: string | null = null;
    this.started = null;
    for (const d of this.defs) {
      const before = this.open.get(d.id) ?? 0;
      if (before >= 1) continue;
      const near = Math.hypot(player.x - d.center[0], player.y - (d.center[1] - d.height / 2), player.z - d.center[2]) < tuning.doors.openDistance;
      if (near && !this.opening.has(d.id)) {
        this.opening.add(d.id);
        this.started = d.id;
      }
      if (!this.opening.has(d.id)) continue;
      const after = Math.min(1, before + dt / tuning.doors.openTime);
      this.open.set(d.id, after);
      const at = tuning.doors.passableAt;
      if (before < at && after >= at) {
        this.onPassable(d.id);
        passable = d.id;
      }
    }
    return passable;
  }
}

/** Eased slide: slow to start (stuck), then giving way. */
export function doorEase(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Door panels and their frames. The panel slides into the wall. */
export function buildDoorVisuals(
  scene: Scene,
  doors: Doors,
  defs: readonly DoorDef[],
  origin: FloatingOrigin,
  palette: { metal: number; glow: [number, number, number] },
) {
  const group = new Group();
  group.name = 'doors';
  group.position.copy(origin.toLocal(new Vector3()));
  const panelMaterial = applyRim(new MeshStandardMaterial({ color: new Color(palette.metal).multiplyScalar(1.4), roughness: 0.6, metalness: 0.5 }));
  const frameMaterial = new MeshBasicMaterial({ color: new Color(...palette.glow).multiplyScalar(tuning.doors.frameGlow) });
  const panels: Array<{ mesh: Mesh; def: DoorDef; closed: Vector3; slideDir: Vector3 }> = [];
  for (const d of defs) {
    const alongZ = d.axis === 'z';
    const panel = new Mesh(new BoxGeometry(alongZ ? d.width : d.thickness, d.height, alongZ ? d.thickness : d.width), panelMaterial);
    const closed = new Vector3(...d.center);
    panel.position.copy(closed);
    group.add(panel);
    // A thin glowing seam around the doorway, so the little door reads at the end of the passage.
    // It runs through the whole wall, just proud of both faces, hugging the opening's edges.
    const f = tuning.doors.frameWidth;
    const along = alongZ ? d.center[2] : d.center[0];
    const depth = d.wall[1] - d.wall[0] + 0.04;
    const mid = (d.wall[0] + d.wall[1]) / 2 - along;
    const sides: Array<[number, number, number, number, number, number]> = [
      [0, d.height / 2 - f / 2, mid, d.width, f, depth],
      [-(d.width / 2 - f / 2), 0, mid, f, d.height, depth],
      [d.width / 2 - f / 2, 0, mid, f, d.height, depth],
    ];
    for (const [x, y, z, w, h, t] of sides) {
      const seam = new Mesh(new BoxGeometry(alongZ ? w : t, h, alongZ ? t : w), frameMaterial);
      seam.position.set(d.center[0] + (alongZ ? x : z), d.center[1] + y, d.center[2] + (alongZ ? z : x));
      group.add(seam);
    }
    panels.push({ mesh: panel, def: d, closed, slideDir: alongZ ? new Vector3(d.slide, 0, 0) : new Vector3(0, 0, d.slide) });
  }
  scene.add(group);
  return {
    update() {
      for (const p of panels) {
        const t = doorEase(doors.open.get(p.def.id) ?? 0);
        p.mesh.position.copy(p.closed).addScaledVector(p.slideDir, t * (p.def.width + tuning.doors.frameWidth));
      }
    },
  };
}
