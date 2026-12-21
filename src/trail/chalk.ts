import { CanvasTexture, Color, Group, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three';
import type { Scene } from 'three';
import type { FloatingOrigin } from '../core/floatingOrigin';
import { Rng } from '../core/rng';
import { tuning } from '../tuning';
import type { CollisionWorld } from '../world/collision';
import { emptyRayHit } from '../world/collision';
import type { ChalkKind, ChalkMarkDef, TrailDef, Vec3 } from '../world/district';

/**
 * The child's chalk (GDD 10). Each mark is drawn on its own canvas at load, from its kind and its
 * maturity: line jitter falls from `trail.lineJitterChild` to `trail.lineJitterAdult` px as the
 * trail matures (D15). Early marks are big, wobbly and uneven: suns, stick figures, scrawled
 * arrows. No letters, ever. Each mark is then laid flat on the surface behind it, like a decal.
 */

/** Distance along a polyline route to the point nearest `p`, and how far `p` is from the route. */
export function routeDistance(route: readonly Vec3[], p: Vec3): { along: number; off: number } {
  let best = { along: 0, off: Infinity };
  let walked = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dy * dy + dz * dz;
    const len = Math.sqrt(len2);
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / len2)) : 0;
    const off = Math.hypot(a[0] + dx * t - p[0], a[2] + dz * t - p[2]);
    if (off < best.off) best = { along: walked + len * t, off };
    walked += len;
  }
  return best;
}

export function routeLength(route: readonly Vec3[]): number {
  let total = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/** D15: maturity is distance along the whole-game trail, over its fixed total length. */
export function maturityAt(trail: TrailDef, p: Vec3): number {
  return Math.min(1, (trail.startDistance + routeDistance(trail.route, p).along) / tuning.trail.totalLength);
}

/** Line jitter (canvas px) at maturity m (GDD 10: 8 px for the child, 0.5 px for the adult). */
export function lineJitter(m: number): number {
  const t = tuning.trail;
  return t.lineJitterChild + (t.lineJitterAdult - t.lineJitterChild) * m;
}

export interface PlacedMark {
  def: ChalkMarkDef;
  /** Absolute point on the surface. */
  point: Vector3;
  /** Out of the surface. */
  normal: Vector3;
  /** The drawing's right and up directions on the surface. */
  right: Vector3;
  up: Vector3;
  maturity: number;
  /** Arrows: rotation of the drawing in its plane (radians, counterclockwise from right). */
  angle: number;
}

const FACING: Record<ChalkMarkDef['facing'], Vec3> = {
  'x+': [1, 0, 0],
  'x-': [-1, 0, 0],
  'z+': [0, 0, 1],
  'z-': [0, 0, -1],
  floor: [0, 1, 0],
};

/**
 * Snaps every mark onto the surface behind it (along its facing, reversed). `offset` is the
 * floating origin's offset (collision works in local coordinates). Marks with no surface within
 * `chalk.snapDistance` are left out; tests require none to be.
 */
export function placeMarks(trail: TrailDef, collision: CollisionWorld, offset: Vector3 = new Vector3()): PlacedMark[] {
  const out: PlacedMark[] = [];
  const hit = emptyRayHit();
  const worldUp = new Vector3(0, 1, 0);
  for (const def of trail.marks) {
    const n = new Vector3(...FACING[def.facing]);
    const from = new Vector3(...def.position).addScaledVector(n, tuning.chalk.snapLift).sub(offset);
    const r = collision.raycast(from, n.clone().negate(), tuning.chalk.snapDistance + tuning.chalk.snapLift, hit);
    if (!r) continue;
    const point = r.point.clone().add(offset);
    const up = def.facing === 'floor' ? new Vector3(0, 0, -1) : worldUp.clone();
    const right = new Vector3().crossVectors(up, n).normalize();
    let angle = 0;
    if (def.pointTo) {
      const dir = new Vector3(...def.pointTo).sub(point);
      angle = Math.atan2(dir.dot(up), dir.dot(right));
    }
    out.push({ def, point, normal: n, right, up, maturity: maturityAt(trail, def.position), angle });
  }
  return out;
}

// ── Drawing ──

type Pt = [number, number];

/** A hand-drawn stroke: the path is resampled, pushed around by smooth noise, and drawn in passes. */
class Chalk {
  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly rng: Rng,
    private readonly jitter: number,
    private readonly width: number,
  ) {}

  stroke(points: Pt[], closed = false): void {
    const pts = this.resample(closed ? [...points, points[0]!] : points);
    const passes = tuning.chalk.passes;
    for (let pass = 0; pass < passes; pass++) {
      const phase = this.rng.range(0, Math.PI * 2);
      const freq = this.rng.range(0.04, 0.09);
      const ox = this.rng.range(-1, 1) * this.jitter * 0.3;
      const oy = this.rng.range(-1, 1) * this.jitter * 0.3;
      this.ctx.globalAlpha = pass === 0 ? 0.85 : 0.45;
      this.ctx.lineWidth = this.width * (pass === 0 ? 1 : this.rng.range(0.5, 0.8));
      this.ctx.beginPath();
      pts.forEach(([x, y], i) => {
        // Wobble: a slow wave across the stroke plus a little scratch.
        const w = Math.sin(i * freq * 6 + phase) * this.jitter + this.rng.range(-0.25, 0.25) * this.jitter;
        const px = x + ox + w;
        const py = y + oy + Math.cos(i * freq * 5 + phase) * this.jitter;
        if (i === 0) this.ctx.moveTo(px, py);
        else this.ctx.lineTo(px, py);
      });
      this.ctx.stroke();
    }
    this.ctx.globalAlpha = 1;
  }

  circle(cx: number, cy: number, r: number, squash = 1): void {
    const n = 22;
    const pts: Pt[] = [];
    // Children's circles rarely close neatly: start and end overshoot a little.
    const overshoot = this.rng.range(0.05, 0.25);
    for (let i = 0; i <= n * (1 + overshoot); i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const rr = r * (1 + this.rng.range(-0.06, 0.06) * (this.jitter / 4));
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * squash]);
    }
    this.stroke(pts);
  }

  private resample(points: Pt[]): Pt[] {
    const out: Pt[] = [];
    const step = 6;
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
      for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
    }
    out.push(points[points.length - 1]!);
    return out;
  }
}

function stickFigure(c: Chalk, x: number, base: number, h: number, rng: Rng, armsUp = false): void {
  const head = h * 0.17;
  const neck = base - h + head * 2;
  c.circle(x, base - h + head, head);
  c.stroke([[x, neck], [x + rng.range(-3, 3), base - h * 0.38]]);
  const hip = base - h * 0.38;
  c.stroke([[x - h * 0.18, base], [x, hip], [x + h * 0.2, base]]);
  const sh = neck + h * 0.08;
  if (armsUp) c.stroke([[x - h * 0.28, sh - h * 0.2], [x, sh], [x + h * 0.28, sh - h * 0.22]]);
  else c.stroke([[x - h * 0.3, sh + h * 0.12], [x, sh], [x + h * 0.3, sh + h * 0.1]]);
}

/** Draws one mark into a square canvas `S` px wide. The drawing is roughly centered. */
function drawMark(ctx: CanvasRenderingContext2D, S: number, kind: ChalkKind, angle: number, rng: Rng, jitter: number, widthScale: number): void {
  const c = new Chalk(ctx, rng, jitter, S * tuning.chalk.lineWidth * widthScale);
  const m = S / 2;
  ctx.save();
  ctx.translate(m, m);
  // Canvas y runs down: a counterclockwise angle on the wall is a negative canvas rotation.
  ctx.rotate(-angle);
  ctx.translate(-m, -m);
  switch (kind) {
    case 'arrow': {
      // A scrawled arrow pointing right, the head a bit too big.
      const y = m + rng.range(-6, 6);
      c.stroke([[S * 0.12, y + rng.range(-8, 8)], [S * 0.86, y]]);
      c.stroke([[S * 0.62, y - S * 0.2], [S * 0.88, y], [S * 0.6, y + S * 0.22]]);
      break;
    }
    case 'gapArrow': {
      // A jump: an arc over a gap, the arrowhead landing on the far side.
      const pts: Pt[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        pts.push([S * (0.12 + 0.72 * t), S * (0.66 - Math.sin(t * Math.PI) * 0.38)]);
      }
      c.stroke(pts);
      c.stroke([[S * 0.7, S * 0.5], [S * 0.85, S * 0.67], [S * 0.92, S * 0.48]]);
      // The two ledges, and the hole between.
      c.stroke([[S * 0.02, S * 0.8], [S * 0.36, S * 0.8]]);
      c.stroke([[S * 0.64, S * 0.8], [S * 0.98, S * 0.8]]);
      c.stroke([[S * 0.4, S * 0.84], [S * 0.48, S * 0.96]]);
      c.stroke([[S * 0.6, S * 0.84], [S * 0.53, S * 0.96]]);
      break;
    }
    case 'sun': {
      const r = S * rng.range(0.15, 0.19);
      c.circle(m, m, r);
      const rays = rng.int(7, 11);
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + rng.range(-0.2, 0.2);
        const r0 = r * 1.35;
        const r1 = r * rng.range(1.9, 2.5);
        c.stroke([[m + Math.cos(a) * r0, m + Math.sin(a) * r0], [m + Math.cos(a) * r1, m + Math.sin(a) * r1]]);
      }
      // A smile, sometimes.
      if (rng.chance(0.6)) c.stroke([[m - r * 0.45, m + r * 0.2], [m, m + r * 0.5], [m + r * 0.45, m + r * 0.15]]);
      break;
    }
    case 'figure':
      stickFigure(c, m + rng.range(-8, 8), S * 0.9, S * 0.78, rng, rng.chance(0.5));
      break;
    case 'pair': {
      // A tall figure and a small one, holding hands.
      stickFigure(c, S * 0.36, S * 0.92, S * 0.8, rng);
      stickFigure(c, S * 0.68, S * 0.92, S * 0.48, rng);
      c.stroke([[S * 0.48, S * 0.56], [S * 0.58, S * 0.62]]);
      break;
    }
    case 'sail': {
      // The wanderer's glider, as a child sees it: a wide wing and a dot under it.
      c.stroke([[S * 0.1, S * 0.55], [S * 0.5, S * 0.3], [S * 0.9, S * 0.55], [S * 0.5, S * 0.45], [S * 0.1, S * 0.55]]);
      c.circle(m, S * 0.66, S * 0.06);
      break;
    }
    case 'bird': {
      // The carved bird (D16): a round body, a beak, a tail and a dot of an eye.
      c.circle(m, m + S * 0.05, S * 0.2, 0.7);
      c.circle(m + S * 0.22, m - S * 0.12, S * 0.09);
      c.stroke([[m + S * 0.3, m - S * 0.13], [m + S * 0.42, m - S * 0.1], [m + S * 0.3, m - S * 0.07]]);
      c.stroke([[m - S * 0.18, m], [m - S * 0.4, m - S * 0.12], [m - S * 0.36, m + S * 0.08], [m - S * 0.18, m + S * 0.08]]);
      c.stroke([[m - S * 0.02, m + S * 0.18], [m - S * 0.04, m + S * 0.32]]);
      c.stroke([[m + S * 0.08, m + S * 0.18], [m + S * 0.08, m + S * 0.32]]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(m + S * 0.24, m - S * 0.14, S * 0.018, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'flower': {
      const cy = S * 0.36;
      const petals = rng.int(5, 7);
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2;
        c.circle(m + Math.cos(a) * S * 0.12, cy + Math.sin(a) * S * 0.12, S * 0.07);
      }
      c.stroke([[m, cy + S * 0.18], [m + rng.range(-10, 10), S * 0.92]]);
      c.stroke([[m, S * 0.7], [m + S * 0.14, S * 0.6]]);
      break;
    }
    case 'house': {
      const l = S * 0.2;
      const r = S * 0.8;
      const top = S * 0.5;
      const base = S * 0.9;
      c.stroke([[l, top], [l, base], [r, base], [r, top]]);
      c.stroke([[l - 8, top + 4], [m, S * 0.18], [r + 8, top + 4]]);
      c.stroke([[m - S * 0.07, base], [m - S * 0.07, S * 0.68], [m + S * 0.07, S * 0.68], [m + S * 0.07, base]]);
      break;
    }
    case 'tally': {
      for (let i = 0; i < 4; i++) c.stroke([[S * (0.25 + i * 0.13), S * 0.25], [S * (0.25 + i * 0.13) + rng.range(-6, 6), S * 0.75]]);
      c.stroke([[S * 0.16, S * 0.68], [S * 0.8, S * 0.32]]);
      break;
    }
  }
  ctx.restore();
}

/** One mark's canvas. Chalky: drawn in passes, then speckled away in places. */
export function chalkCanvas(kind: ChalkKind, maturity: number, angle: number, seed: string, onFloor = false): HTMLCanvasElement {
  const S = tuning.chalk.canvasSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const rng = new Rng(seed);
  const colors = tuning.chalk.colors;
  const color = kind === 'sun' ? colors[1]! : kind === 'flower' ? colors[2]! : rng.chance(0.7) ? colors[0]! : colors[rng.int(0, colors.length - 1)]!;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Floor marks are seen at a low angle: drawn with the chalk's side, thicker.
  drawMark(ctx, S, kind, angle, rng, lineJitter(maturity), onFloor ? tuning.chalk.floorLineScale : 1);
  // Chalk grain: rub out a scatter of tiny specks.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < tuning.chalk.grain; i++) {
    ctx.globalAlpha = rng.range(0.2, 0.8);
    ctx.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 3), rng.range(1, 3));
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

/** The trail's marks, as flat chalk decals on their surfaces. */
export function buildChalkVisuals(scene: Scene, trail: TrailDef, collision: CollisionWorld, origin: FloatingOrigin, seed: string): { marks: PlacedMark[] } {
  const marks = placeMarks(trail, collision, origin.offset);
  const group = new Group();
  group.name = 'chalk';
  group.position.copy(origin.toLocal(new Vector3()));
  const basis = new Matrix4();
  marks.forEach((mk, i) => {
    const texture = new CanvasTexture(chalkCanvas(mk.def.kind, mk.maturity, mk.angle, `${seed}:chalk:${i}`, mk.def.facing === 'floor'));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    // Lit by the wanderer's light, with a faint glow of its own: chalk is the brightest thing on a
    // dark wall, and must read from across a room (M3 acceptance).
    const material = new MeshStandardMaterial({
      map: texture,
      emissive: new Color(1, 1, 1),
      emissiveMap: texture,
      emissiveIntensity: tuning.chalk.glow,
      transparent: true,
      depthWrite: false,
      roughness: 1,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    // The canvas holds a square; the drawing fills most of it, so the plane is a bit bigger than `size`.
    const side = mk.def.size * tuning.chalk.planeScale;
    const mesh = new Mesh(new PlaneGeometry(side, side), material);
    mesh.quaternion.setFromRotationMatrix(basis.makeBasis(mk.right, mk.up, mk.normal));
    mesh.position.copy(mk.point).addScaledVector(mk.normal, tuning.chalk.surfaceOffset);
    mesh.name = `chalk:${mk.def.kind}`;
    group.add(mesh);
  });
  scene.add(group);
  return { marks };
}
