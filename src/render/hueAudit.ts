import { BlendFunction, Effect } from 'postprocessing';
import { Uniform, Vector4 } from 'three';
import { tuning } from '../tuning';

/**
 * Debug hue audit (D144): every on-screen pixel whose final color is in the reserved ring band
 * (`tuning.trials.reserved`: hue, and enough saturation and value to read as a color) is painted
 * pure magenta; everything else turns a dim grey. Rings are hidden while it runs, so what is left is
 * lime made by the rest of the scene, blended light included. Last in the effect chain, after tone
 * mapping, so it sees what the screen shows.
 */
const FRAGMENT = /* glsl */ `
uniform vec4 uBand;
vec3 toSrgb( vec3 c ) {
  c = clamp( c, 0.0, 1.0 );
  return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
}
void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
  vec3 c = toSrgb( inputColor.rgb );
  float mx = max( c.r, max( c.g, c.b ) );
  float mn = min( c.r, min( c.g, c.b ) );
  float d = mx - mn;
  float hue = 0.0;
  if ( d > 0.0 ) {
    if ( mx == c.r ) hue = mod( ( c.g - c.b ) / d, 6.0 );
    else if ( mx == c.g ) hue = ( c.b - c.r ) / d + 2.0;
    else hue = ( c.r - c.g ) / d + 4.0;
  }
  hue *= 60.0;
  float sat = mx > 0.0 ? d / mx : 0.0;
  bool lime = hue >= uBand.x && hue <= uBand.y && sat >= uBand.z && mx >= uBand.w;
  float grey = dot( inputColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.35;
  outputColor = vec4( lime ? vec3( 1.0, 0.0, 1.0 ) : vec3( grey ), 1.0 );
}
`;

export class HueAuditEffect extends Effect {
  constructor() {
    const r = tuning.trials.reserved;
    super('HueAuditEffect', FRAGMENT, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map([['uBand', new Uniform(new Vector4(r.hue[0], r.hue[1], r.saturation, r.value))]]),
    });
  }
}

/** Share of the drawn frame painted by the audit (pure magenta), read back from the canvas now. */
export function auditShare(gl: WebGL2RenderingContext, buffer: { data: Uint8Array | null }): number {
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  if (!buffer.data || buffer.data.length !== w * h * 4) buffer.data = new Uint8Array(w * h * 4);
  const px = buffer.data;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i]! > 250 && px[i + 1]! < 5 && px[i + 2]! > 250) n++;
  return n / (w * h);
}
