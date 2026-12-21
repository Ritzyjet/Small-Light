import { AdditiveBlending, DoubleSide, MeshBasicMaterial } from 'three';
import { cityGlyphs } from './glyphs';

/**
 * Lantern City's sign faces (T2, trials doc, The living city: Signs; D134). One instanced plane per
 * sign, its color from the instance color (bright, for bloom). The face is drawn in the shader from
 * the sign's seed: an invented glyph script (a fixed set of stroke patterns on a 3 by 5 grid, kept away
 * from every letter and numeral; D145),
 * numerals' rhythm and simple pictograms, inside a bright frame. Static in T2 (animation is T3).
 *
 * `aSign`: style (0 blade, 1 billboard, 2 pictogram), seed, width / height, and 1 on the glyph sheet
 * (`?glyphs`), where the seed is the glyph's or pictogram's number.
 */
export function signMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, toneMapped: false });
  const glyphs = cityGlyphs();
  m.onBeforeCompile = (shader) => {
    shader.defines = { ...shader.defines, GLYPH_COUNT: glyphs.length };
    shader.uniforms.uGlyphs = { value: glyphs };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSign;\nvarying vec4 vSign;\nvarying vec2 vSignUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSign = aSign;\nvSignUv = position.xy + 0.5;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vSign;
        varying vec2 vSignUv;
        uniform float uGlyphs[ GLYPH_COUNT ];
        float signHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        // Glyph number n of the invented script (cityGlyphs, D145): strokes on a 3x5 grid of cells.
        float glyphAt( vec2 uv, int n ) {
          vec2 g = floor( uv * vec2( 3.0, 5.0 ) );
          vec2 f = fract( uv * vec2( 3.0, 5.0 ) );
          // Bit row * 3 + column, row 0 at the top.
          float bit = ( 4.0 - g.y ) * 3.0 + g.x;
          float on = mod( floor( uGlyphs[ n ] / exp2( bit ) ), 2.0 );
          // Strokes: each cell's bars run to its edges, so neighbouring cells join.
          float bar = step( 0.3, f.x ) * step( f.x, 0.7 ) + step( 0.3, f.y ) * step( f.y, 0.7 );
          return clamp( on * bar, 0.0, 1.0 );
        }
        // A sign's glyph, picked from the script by the glyph's hash.
        float glyph( vec2 uv, float id ) {
          return glyphAt( uv, int( min( floor( signHash( vec2( id * 7.13, 1.7 ) ) * float( GLYPH_COUNT ) ), float( GLYPH_COUNT - 1 ) ) ) );
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 uv = vSignUv;
          float style = vSign.x;
          float seed = vSign.y;
          float aspect = vSign.z;
          // The frame.
          vec2 edge = min( uv, 1.0 - uv ) * vec2( aspect, 1.0 );
          float frame = 1.0 - step( 0.06, min( edge.x, edge.y ) );
          float face = 0.0;
          if ( vSign.w > 0.5 ) {
            // The glyph sheet (?glyphs): one glyph, or one pictogram, by number.
            vec2 g = ( uv - vec2( 0.2, 0.12 ) ) / vec2( 0.6, 0.76 );
            vec2 p = uv - 0.5;
            if ( style < 1.5 ) face = ( g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0 ) ? glyphAt( g, int( seed ) ) : 0.0;
            else if ( seed < 0.5 ) face = step( abs( abs( p.x ) * 1.2 + p.y - 0.05 ), 0.08 );
            else if ( seed < 1.5 ) face = step( abs( abs( p.x ) + abs( p.y ) - 0.3 ), 0.06 );
            else face = step( 0.5, fract( uv.y * 4.0 ) ) * step( abs( p.x ), 0.3 );
          } else if ( style < 0.5 ) {
            // Blade: one column of glyphs down the sign.
            float rows = max( 2.0, floor( 1.0 / aspect * 0.8 ) );
            vec2 cell = vec2( uv.x, uv.y * rows );
            float row = floor( cell.y );
            vec2 g = vec2( ( cell.x - 0.18 ) / 0.64, ( fract( cell.y ) - 0.12 ) / 0.76 );
            face = ( g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0 ) ? glyph( g, seed + row ) : 0.0;
          } else if ( style < 1.5 ) {
            // Billboard: two lines of glyphs, a band of numerals' rhythm under them.
            float cols = max( 3.0, floor( aspect * 1.6 ) );
            vec2 cell = vec2( uv.x * cols, uv.y * 2.0 );
            vec2 g = vec2( ( fract( cell.x ) - 0.12 ) / 0.76, ( fract( cell.y ) - 0.14 ) / 0.72 );
            face = ( g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0 && uv.y > 0.08 ) ? glyph( g, seed + floor( cell.x ) + floor( cell.y ) * 31.0 ) : 0.0;
          } else {
            // Pictogram: a chevron, a diamond or bars (never a ring: that glyph is kept for T4).
            vec2 p = uv - 0.5;
            float kind = floor( signHash( vec2( seed, 3.0 ) ) * 3.0 );
            if ( kind < 0.5 ) face = step( abs( abs( p.x ) * 1.2 + p.y - 0.05 ), 0.08 );
            else if ( kind < 1.5 ) face = step( abs( abs( p.x ) + abs( p.y ) - 0.3 ), 0.06 );
            else face = step( 0.5, fract( uv.y * 4.0 ) ) * step( abs( p.x ), 0.3 );
          }
          float lit = max( frame, face );
          diffuseColor.rgb *= mix( 0.06, 1.0, lit );
        }`,
      );
  };
  m.customProgramCacheKey = () => 'small-light-city-sign';
  return m;
}

/** The light spill around a sign: a soft additive glow on the wall behind it. */
export function spillMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSpillUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpillUv = position.xy * 2.0;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSpillUv;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat spill = 1.0 - smoothstep( 0.0, 1.0, length( vSpillUv ) );\ndiffuseColor.rgb *= spill * spill;');
  };
  m.customProgramCacheKey = () => 'small-light-city-spill';
  return m;
}
