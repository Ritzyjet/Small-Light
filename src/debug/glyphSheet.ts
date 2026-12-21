import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, OrthographicCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { cityGlyphs, letterDistance } from '../city/glyphs';
import { signMaterial } from '../city/signMaterial';
import { CITY_LIGHTS } from '../data/city/tiers';

/**
 * `?glyphs` (D145): every glyph of Lantern City's sign script, and the three pictograms, drawn large
 * by the signs' own shader, numbered, with each glyph's distance (in grid cells) from the nearest
 * letter or numeral form. For checking by eye that none reads as a letter.
 */
export function showGlyphSheet(container: HTMLElement): void {
  const glyphs = cityGlyphs();
  const items = [...glyphs.map((_, i) => ({ style: 0, n: i })), ...[0, 1, 2].map((n) => ({ style: 2, n }))];
  const cols = 10;
  const rows = Math.ceil(items.length / cols);
  // Cells 3 : 4 (glyphs are 3 × 5 with a margin), a gap between.
  const cw = 3;
  const ch = 4;
  const gap = 1.2;
  const width = cols * (cw + gap) + gap;
  const height = rows * (ch + gap) + gap;

  document.body.style.background = '#0a0614';
  container.innerHTML = '';
  const title = document.createElement('div');
  title.style.cssText = 'color:#e8e6f0;font:14px ui-monospace,Menlo,monospace;padding:14px 18px';
  title.textContent = `Lantern City sign script: ${glyphs.length} glyphs (0-${glyphs.length - 1}) and 3 pictograms (P0-P2). None should read as a letter or numeral. Under each: its number, and how many cells differ from the nearest letter or numeral form (mirrored or shifted ones included).`;
  container.appendChild(title);
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;margin:0 18px';
  container.appendChild(wrap);
  const px = Math.min(window.innerWidth - 36, ((window.innerHeight - 70) * width) / height);
  const pxH = (px * height) / width;
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(px, pxH);
  wrap.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new OrthographicCamera(0, width, 0, -height, -10, 10);
  const geometry = new PlaneGeometry(1, 1);
  const sign = new Float32Array(items.length * 4);
  geometry.setAttribute('aSign', new InstancedBufferAttribute(sign, 4));
  const mesh = new InstancedMesh(geometry, signMaterial(), items.length);
  const m = new Matrix4();
  const c = new Color();
  const unit = px / width;
  items.forEach((it, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gap + col * (cw + gap) + cw / 2;
    const y = -(gap + row * (ch + gap) + ch / 2);
    m.makeScale(cw, ch, 1).setPosition(x, y, 0);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(CITY_LIGHTS[i % CITY_LIGHTS.length]!));
    sign.set([it.style, it.n, cw / ch, 1], i * 4);
    const label = document.createElement('div');
    label.style.cssText = `position:absolute;left:${(x - cw / 2) * unit}px;top:${(-y + ch / 2 + 0.1) * unit}px;width:${cw * unit}px;text-align:center;color:#b8b0cc;font:12px ui-monospace,Menlo,monospace`;
    label.textContent = it.style === 0 ? `${it.n}  ·  ${letterDistance(glyphs[it.n]!)}` : `P${it.n}`;
    wrap.appendChild(label);
  });
  scene.add(mesh);
  renderer.render(scene, camera);
}
