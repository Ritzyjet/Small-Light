import { Vector3 } from 'three';
import { tuning } from '../tuning';

/**
 * M1.5 (D101): each dormant node hums: a low tone and its fifth, louder as the wanderer nears and
 * panned toward where the node is, breathing with its shaft. It falls silent once the node wakes.
 * A world sound, not a UI sound (GDD 11).
 */
export class NodeHums {
  private readonly voices: Array<{ id: string; position: Vector3; gain: GainNode; pan: StereoPannerNode }> = [];
  private readonly toNode = new Vector3();

  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
    nodes: ReadonlyArray<{ id: string; position: readonly [number, number, number] }>,
  ) {
    const h = tuning.wake.hum;
    nodes.forEach((n, q) => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      // Each node a little detuned from the next, so two in earshot beat slowly.
      const f = h.freq * (1 + q * 0.012);
      for (const [freq, level, type] of [
        [f, 1, 'sine'],
        [f * h.fifth, 0.35, 'triangle'],
        [f * 2, 0.12, 'sine'],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g).connect(gain);
        osc.start();
      }
      gain.connect(pan).connect(out);
      this.voices.push({ id: n.id, position: new Vector3(n.position[0], n.position[1] + tuning.wake.coreHeight, n.position[2]), gain, pan });
    });
  }

  /** Per frame: the listener (camera) absolute position and yaw, which nodes are awake, the breath (0..1). */
  update(listener: Vector3, yaw: number, awake: ReadonlySet<string>, breath: number): void {
    const h = tuning.wake.hum;
    const t = this.ctx.currentTime;
    for (const v of this.voices) {
      const d = this.toNode.subVectors(v.position, listener).length();
      const near = Math.min(1, Math.max(0, 1 - (d - h.near) / (h.range - h.near)));
      const level = awake.has(v.id) ? 0 : h.gain * near * near * (0.75 + 0.25 * breath);
      v.gain.gain.setTargetAtTime(level, t, 0.25);
      // Right of the view is +x of the camera: forward (-sin yaw, -cos yaw), right (cos yaw, -sin yaw).
      const len = Math.hypot(this.toNode.x, this.toNode.z) || 1;
      const side = (this.toNode.x * Math.cos(yaw) - this.toNode.z * Math.sin(yaw)) / len;
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side * 0.85)), t, 0.1);
    }
  }
}
