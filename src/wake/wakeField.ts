import { Vector3 } from 'three';
import { tuning } from '../tuning';
import type { DistrictDef, NodeDef } from '../world/district';

/**
 * The wake (GDD 7), with no rendering: which nodes are awake, the color waves and echoes they sent,
 * which waves the shader sees, and the per-prop awake flags. The game and the tests share it; the
 * shader in `wakeMaterial.ts` mirrors `coverage` and `edgeBand` below.
 *
 * Every wave is a "wake volume": a center, a target radius and a start time. Its radius grows at
 * `activation.waveSpeed` until it reaches the target, and it then stays, fully grown, so its region
 * stays awake. Each prop (merged box) whose bounds lie wholly inside one wave carries that wave's
 * group, and the group's flag is set once the wave has passed it, so it stays awake even when its
 * wave is not among the nearest `wake.maxVolumes` volumes uploaded to the shader (GDD 7).
 */

export type WakeVolumeKind = 'wave' | 'echo';

export interface WakeVolume {
  /** Node id, or `${nodeId}:echo:${index}`. */
  id: string;
  kind: WakeVolumeKind;
  nodeId: string;
  /** Absolute center. */
  center: Vector3;
  /** Full radius. */
  radius: number;
  /** Time the wave leaves its center (s, game time). -Infinity for a restored, already-awake wave. */
  start: number;
  /** Per-prop awake flag slot (D60), 1-based; 0 is "no group". */
  group: number;
  /** Set once the wave has reached its full radius. */
  complete: boolean;
  /** Set once the wave has started (echo arrived). */
  started: boolean;
  /**
   * D81: a node's wave wakes only its own district's surfaces (1-based district; 0 = any). Echoes
   * are deliberate long-range answers and light whatever they reach.
   */
  district: number;
}

/** Current radius of a wave at `time`, or -1 before it starts. Grows at waveSpeed, then holds. */
export function waveRadius(v: Pick<WakeVolume, 'radius' | 'start'>, time: number): number {
  if (time < v.start) return -1;
  if (v.start === -Infinity) return v.radius;
  return Math.min(v.radius, (time - v.start) * tuning.activation.waveSpeed);
}

/** Strength of the glow riding the front: 1 while the wave grows, fading out after it completes. */
export function edgeStrength(v: Pick<WakeVolume, 'radius' | 'start'>, time: number): number {
  if (time < v.start || v.start === -Infinity) return 0;
  const done = v.start + v.radius / tuning.activation.waveSpeed;
  if (time <= done) return 1;
  const k = 1 - (time - done) / tuning.wake.edgeFadeTime;
  return k <= 0 ? 0 : k * k * (3 - 2 * k);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** How awake a point at distance `d` from a wave of current radius `r` is (shader mirror). */
export function coverage(d: number, r: number): number {
  if (r < 0) return 0;
  const f = tuning.wake.frontWidth;
  return 1 - smoothstep(r - f, r, d);
}

/** The soft bright band riding inside the front (shader mirror), before edge strength. Fades in as the wave leaves its center. */
export function edgeBand(d: number, r: number): number {
  if (r < 0) return 0;
  const f = tuning.wake.frontWidth;
  const mid = r - f * 0.5;
  return smoothstep(0, 2 * f, r) * smoothstep(r - f, mid, d) * (1 - smoothstep(mid, r, d));
}

export interface WakeEvents {
  /** A node woke (by the player, not on restore). */
  onActivate?(node: NodeDef, time: number): void;
  /** An echo arrived at its distant prop. */
  onEcho?(volume: WakeVolume, time: number): void;
}

export class WakeField {
  readonly nodes: readonly NodeDef[];
  readonly activated = new Set<string>();
  readonly volumes: WakeVolume[] = [];
  /** Per-group awake flags (0 or 1), indexed by group; slot 0 is unused. */
  readonly flags: Float32Array;
  /** The volumes the shader sees, nearest the camera first (re-sorted every `wake.sortInterval`). */
  uploaded: WakeVolume[] = [];
  events: WakeEvents = {};
  private readonly nodeGroups = new Map<string, number>();
  private readonly echoGroups = new Map<string, number>();
  private sortTimer = Infinity;
  /** CPU time of the last `update` (ms), for the debug overlay. */
  lastUpdateMs = 0;

  /**
   * `def`: a district, or every node of a world's districts (M3). `districtOf` gives a node's
   * 1-based district (D81: its wave lights only that district); without it waves light everything.
   */
  constructor(
    def: Pick<DistrictDef, 'nodes'>,
    private readonly districtOf: (nodeId: string) => number = () => 0,
  ) {
    this.nodes = def.nodes ?? [];
    this.flags = new Float32Array(tuning.wake.maxGroups);
    let group = 1;
    for (const n of this.nodes) this.nodeGroups.set(n.id, group++);
    for (const n of this.nodes) n.echoes.forEach((_, i) => this.echoGroups.set(echoId(n.id, i), group++));
    if (group > tuning.wake.maxGroups) throw new Error(`wake: ${group - 1} groups exceed wake.maxGroups (${tuning.wake.maxGroups})`);
  }

  /** Share of this district's nodes that are awake (D12: the district's wake state). */
  get districtWake(): number {
    return this.nodes.length === 0 ? 0 : this.activated.size / this.nodes.length;
  }

  /**
   * How fully a node's own wave covers an absolute point right now (0..1), whether or not it is
   * among the uploaded volumes. Furnace updrafts start as their valve's wave reaches them (M4).
   */
  nodeCoverage(id: string, point: Vector3, time: number): number {
    const v = this.volumes.find((w) => w.kind === 'wave' && w.nodeId === id);
    if (!v) return 0;
    const r = waveRadius(v, time);
    return r < 0 ? 0 : coverage(point.distanceTo(v.center), r);
  }

  /** How far a node's own wave has grown (0..1): 0 while dormant, 1 once it has crossed its radius. */
  nodeProgress(id: string, time: number): number {
    const v = this.volumes.find((w) => w.kind === 'wave' && w.nodeId === id);
    if (!v) return 0;
    return Math.max(0, waveRadius(v, time)) / v.radius;
  }

  node(id: string): NodeDef | undefined {
    return this.nodes.find((n) => n.id === id);
  }

  nodeGroup(id: string): number {
    return this.nodeGroups.get(id) ?? 0;
  }

  echoGroup(nodeId: string, index: number): number {
    return this.echoGroups.get(echoId(nodeId, index)) ?? 0;
  }

  /**
   * The awake-flag group for a prop with this center and bounding radius: the nearest node whose
   * wave covers the whole prop fully (inside its radius less the soft front), else 0. Props that no
   * single wave covers (floors, walls) wake through the live wave volumes only.
   */
  groupForProp(center: Vector3, boundRadius: number, nodeIds?: ReadonlySet<string>): number {
    let best = 0;
    let bestDistance = Infinity;
    for (const n of this.nodes) {
      if (nodeIds && !nodeIds.has(n.id)) continue;
      const d = center.distanceTo(tmp.set(...n.position));
      if (d + boundRadius <= n.wakeRadius - tuning.wake.frontWidth && d < bestDistance) {
        best = this.nodeGroup(n.id);
        bestDistance = d;
      }
    }
    return best;
  }

  /**
   * Wakes a node at `time`: its wave starts now and its echoes start after distance / echoSpeed (D13).
   * `instant` (restoring a save, or the debug panel) wakes everything at once with no wave (GDD 7).
   * Returns false if the node is unknown or already awake.
   */
  activate(id: string, time: number, instant = false): boolean {
    const node = this.node(id);
    if (!node || this.activated.has(id)) return false;
    this.activated.add(id);
    const center = new Vector3(...node.position);
    const start = instant ? -Infinity : time;
    this.volumes.push({ id, kind: 'wave', nodeId: id, center, radius: node.wakeRadius, start, group: this.nodeGroup(id), complete: false, started: false, district: this.districtOf(id) });
    node.echoes.forEach((e, i) => {
      const at = new Vector3(...e.position);
      const delay = at.distanceTo(center) / tuning.activation.echoSpeed;
      this.volumes.push({
        id: echoId(id, i),
        kind: 'echo',
        nodeId: id,
        center: at,
        radius: e.radius,
        start: instant ? -Infinity : time + delay,
        group: this.echoGroup(id, i),
        complete: false,
        started: false,
        district: 0,
      });
    });
    this.sortTimer = Infinity;
    if (!instant) this.events.onActivate?.(node, time);
    this.update(time, null, 0);
    return true;
  }

  /** Restores saved activations: awake at once, no wave, no events (GDD 7). Unknown ids are ignored. */
  restore(ids: readonly string[], time: number): void {
    for (const id of ids) this.activate(id, time, true);
  }

  /** Puts every node back to sleep (debug, and "set wake" below a level). */
  reset(): void {
    this.activated.clear();
    this.volumes.length = 0;
    this.uploaded = [];
    this.flags.fill(0);
  }

  /**
   * Per frame: completes waves (setting their groups' flags), fires echo arrivals, and every
   * `wake.sortInterval` picks the nearest volumes to `camera` (absolute) for the shader.
   */
  update(time: number, camera: Vector3 | null, dt: number): void {
    const t0 = performance.now();
    for (const v of this.volumes) {
      if (!v.started && time >= v.start) {
        v.started = true;
        if (v.kind === 'echo' && v.start !== -Infinity) this.events.onEcho?.(v, time);
      }
      if (!v.complete && waveRadius(v, time) >= v.radius) {
        v.complete = true;
        if (v.group > 0) this.flags[v.group] = 1;
      }
    }
    this.sortTimer += dt;
    if (this.sortTimer >= tuning.wake.sortInterval) {
      this.sortTimer = 0;
      const from = camera ?? this.volumes[0]?.center ?? tmp.set(0, 0, 0);
      const started = this.volumes.filter((v) => v.started);
      started.sort((a, b) => Math.max(0, a.center.distanceTo(from) - a.radius) - Math.max(0, b.center.distanceTo(from) - b.radius));
      this.uploaded = started.slice(0, tuning.wake.maxVolumes);
    }
    this.lastUpdateMs = performance.now() - t0;
  }

  /**
   * How awake an absolute point is right now, as the shader computes it for a prop in `group`
   * (0: none): the prop's flag, or the strongest coverage of any uploaded wave. Also returns the
   * front glow. Used by tests and by CPU-side props (node cores, echo lamps).
   */
  wakeAt(point: Vector3, time: number, group = 0, out = { wake: 0, edge: 0 }, district = 0): { wake: number; edge: number } {
    let wake = group > 0 ? (this.flags[group] ?? 0) : 0;
    let edge = 0;
    for (const v of this.uploaded) {
      if (district > 0 && v.district > 0 && v.district !== district) continue;
      const r = waveRadius(v, time);
      if (r < 0) continue;
      const d = point.distanceTo(v.center);
      wake = Math.max(wake, coverage(d, r));
      edge = Math.max(edge, edgeStrength(v, time) * edgeBand(d, r));
    }
    out.wake = wake;
    out.edge = edge;
    return out;
  }
}

const tmp = new Vector3();

export function echoId(nodeId: string, index: number): string {
  return `${nodeId}:echo:${index}`;
}

/**
 * Holding Interact beside a dormant node (GDD 7): the hold fills over `activation.holdTime` while the
 * wanderer stands within reach on the ground; letting go drains it. Full: the node wakes.
 */
export class NodeInteraction {
  /** The node in reach (dormant ones only), or null. */
  target: NodeDef | null = null;
  /** 0..1 hold progress on `target`. */
  charge = 0;
  private chargedId: string | null = null;

  constructor(private readonly field: WakeField) {}

  /** The nearest dormant node within reach of an absolute position. */
  nodeInReach(position: Vector3): NodeDef | null {
    const a = tuning.activation;
    let best: NodeDef | null = null;
    let bestD = Infinity;
    for (const n of this.field.nodes) {
      if (this.field.activated.has(n.id)) continue;
      const dx = position.x - n.position[0];
      const dz = position.z - n.position[2];
      const d = Math.hypot(dx, dz);
      const dy = Math.abs(position.y - n.position[1]);
      if (d <= a.interactRadius && dy <= a.interactHeight && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * Per fixed step. `grounded`: the wanderer stands on something. `held`: Interact is down.
   * Returns the id of a node woken this step, or null.
   */
  update(dt: number, time: number, position: Vector3, grounded: boolean, held: boolean): string | null {
    const a = tuning.activation;
    this.target = grounded ? this.nodeInReach(position) : null;
    if (this.target?.id !== this.chargedId) {
      this.charge = 0;
      this.chargedId = this.target?.id ?? null;
    }
    if (!this.target) return null;
    if (held) this.charge = Math.min(1, this.charge + dt / a.holdTime);
    else this.charge = Math.max(0, this.charge - (dt * a.chargeDrainRate) / a.holdTime);
    if (this.charge >= 1 - 1e-6) {
      const id = this.target.id;
      this.field.activate(id, time);
      this.charge = 0;
      this.target = null;
      this.chargedId = null;
      return id;
    }
    return null;
  }
}
