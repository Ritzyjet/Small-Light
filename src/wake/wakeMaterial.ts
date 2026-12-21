import { Color, Vector4 } from 'three';
import type { Material, MeshBasicMaterial, MeshStandardMaterial, Vector3, WebGLProgramParametersWithUniforms } from 'three';
import { tuning } from '../tuning';
import type { WakeField } from './wakeField';
import { edgeStrength, waveRadius } from './wakeField';

/**
 * Wake rendering (GDD 7): a shader patch shared by every district material. Dormant surfaces show
 * their dormant color (the visibility floor, D36); the wave mixes in the awake color, adds a little
 * self-glow, and a soft warm band rides its front. The math mirrors `coverage` and `edgeBand` in
 * wakeField.ts.
 *
 * Per-prop persistence: geometry may carry an `aWakeGroup` attribute (1-based group, 0 = none). A
 * prop is awake when its group's flag is set, or when an uploaded wave covers it.
 */

const MAX_VOLUMES = tuning.wake.maxVolumes;
const MAX_GROUPS = tuning.wake.maxGroups;

/** Shared by every patched material: written once per frame by `WakeUniforms.update`. */
const shared = {
  /** xyz: center (local); w: current radius (-1: not started). */
  wakeVolumes: { value: Array.from({ length: MAX_VOLUMES }, () => new Vector4(0, 0, 0, -1)) },
  /** Precomputed per volume (D61): x = radius², y = (radius − front)² (fully awake inside), z = edge strength. */
  wakeShells: { value: Array.from({ length: MAX_VOLUMES }, () => new Vector4()) },
  wakeCount: { value: 0 },
  /** D81: each volume's 1-based district (0: lights any). */
  wakeVolumeDistrict: { value: new Array<number>(MAX_VOLUMES).fill(0) },
  wakeFlags: { value: new Array<number>(MAX_GROUPS).fill(0) },
  wakeFront: { value: tuning.wake.frontWidth },
  wakeEdgeColor: { value: new Color() },
};

export interface WakeLook {
  /** Multiplies the material's base color while dormant... */
  dormant: Color;
  /** ...and once awake. */
  awake: Color;
  /** Self-glow added once awake (HDR allowed). Defaults to awake × wake.awakeEmissive. */
  awakeEmissive?: Color;
  /** D81: the material's 1-based district; only its own district's waves (and any echo) reach it. 0: all. */
  district?: number;
}

const VERTEX_HEAD = /* glsl */ `
attribute float aWakeGroup;
varying vec3 vWakePos;
varying float vWakeGroup;
`;

const VERTEX_BODY = /* glsl */ `
{
  vec4 wakeWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    wakeWorld = instanceMatrix * wakeWorld;
  #endif
  vWakePos = ( modelMatrix * wakeWorld ).xyz;
  vWakeGroup = aWakeGroup;
}
`;

const FRAGMENT_HEAD = /* glsl */ `
#define SMALL_LIGHT_WAKE
#define WAKE_MAX_VOLUMES ${MAX_VOLUMES}
#define WAKE_MAX_GROUPS ${MAX_GROUPS}
uniform vec4 wakeVolumes[ WAKE_MAX_VOLUMES ];
uniform vec4 wakeShells[ WAKE_MAX_VOLUMES ];
uniform int wakeCount;
uniform float wakeVolumeDistrict[ WAKE_MAX_VOLUMES ];
uniform float wakeDistrict;
uniform float wakeFlags[ WAKE_MAX_GROUPS ];
uniform float wakeFront;
uniform vec3 wakeEdgeColor;
uniform vec3 wakeDormant;
uniform vec3 wakeAwake;
uniform vec3 wakeAwakeEmissive;
varying vec3 vWakePos;
varying float vWakeGroup;

float smallLightWake( out float edge ) {
  float wake = 0.0;
  edge = 0.0;
  int g = int( vWakeGroup + 0.5 );
  if ( g > 0 && g < WAKE_MAX_GROUPS ) wake = wakeFlags[ g ];
  // D61: most fragments are outside a wave or well inside it; only the thin front pays for the
  // square root and smoothsteps. (Log depth turns off early-z, so every layer runs this loop.)
  for ( int i = 0; i < WAKE_MAX_VOLUMES; i ++ ) {
    if ( i >= wakeCount ) break;
    float vd = wakeVolumeDistrict[ i ];
    if ( vd > 0.5 && wakeDistrict > 0.5 && abs( vd - wakeDistrict ) > 0.5 ) continue;
    vec4 v = wakeVolumes[ i ];
    vec4 s = wakeShells[ i ];
    vec3 dv = vWakePos - v.xyz;
    float d2 = dot( dv, dv );
    if ( d2 >= s.x ) continue;
    if ( d2 <= s.y ) {
      wake = 1.0;
      continue;
    }
    float d = sqrt( d2 );
    wake = max( wake, 1.0 - smoothstep( v.w - wakeFront, v.w, d ) );
    if ( s.z > 0.0 ) {
      float mid = v.w - wakeFront * 0.5;
      edge = max( edge, s.z * smoothstep( v.w - wakeFront, mid, d ) * ( 1.0 - smoothstep( mid, v.w, d ) ) );
    }
  }
  return wake;
}
`;

/**
 * Patches a standard or basic material for the wake. Composes with an existing `onBeforeCompile`
 * (the fresnel rim). The material's own color should be white (or the instance color): the look's
 * colors do the tinting.
 */
export function applyWake<T extends MeshStandardMaterial | MeshBasicMaterial>(material: T, look: WakeLook): T {
  const uniforms = {
    wakeDormant: { value: look.dormant },
    wakeAwake: { value: look.awake },
    wakeAwakeEmissive: { value: look.awakeEmissive ?? look.awake.clone().multiplyScalar(tuning.wake.awakeEmissive) },
    wakeDistrict: { value: look.district ?? 0 },
  };
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    previous(shader, renderer);
    Object.assign(shader.uniforms, shared, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wakeEdgeAmount;
        float wakeAmount = smallLightWake( wakeEdgeAmount );
        diffuseColor.rgb *= mix( wakeDormant, wakeAwake, wakeAmount );`,
      )
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight += wakeAwakeEmissive * wakeAmount + wakeEdgeColor * wakeEdgeAmount;
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|small-light-wake`;
  material.userData.wake = uniforms;
  return material;
}

/** Whether a material has the wake patch (tests and debug). */
export function hasWake(material: Material): boolean {
  return material.userData.wake !== undefined;
}

/** Writes the field's uploaded volumes and flags into the shared uniforms, in local (rebased) space. */
export function updateWakeUniforms(field: WakeField, time: number, originOffset: Vector3): void {
  const vols = shared.wakeVolumes.value;
  let n = 0;
  for (const v of field.uploaded) {
    if (n >= MAX_VOLUMES) break;
    const r = waveRadius(v, time);
    if (r <= 0) continue;
    vols[n]!.set(v.center.x - originOffset.x, v.center.y - originOffset.y, v.center.z - originOffset.z, r);
    shared.wakeVolumeDistrict.value[n] = v.district;
    setShell(n, r, edgeStrength(v, time));
    n++;
  }
  shared.wakeCount.value = n;
  const flags = shared.wakeFlags.value;
  for (let i = 0; i < MAX_GROUPS; i++) flags[i] = field.flags[i] ?? 0;
  shared.wakeFront.value = tuning.wake.frontWidth;
  const e = tuning.wake.edgeColor;
  shared.wakeEdgeColor.value.setRGB(e[0], e[1], e[2]).multiplyScalar(tuning.wake.edgeStrength);
}

/** The shell terms for slot `i` (D61): squared outer and fully-awake radii, and the front glow. */
function setShell(i: number, r: number, edge: number): void {
  const f = tuning.wake.frontWidth;
  const inner = Math.max(0, r - f);
  // The front glow fades in as the wave leaves its center (mirrors edgeBand).
  const t = Math.min(1, Math.max(0, r / (2 * f)));
  shared.wakeShells.value[i]!.set(r * r, r > f ? inner * inner : -1, edge * t * t * (3 - 2 * t), 0);
}

/** Debug: fills all volume slots with fixed waves around a point, to measure the shader cost. */
export function fillTestVolumes(center: Vector3, count: number): void {
  const vols = shared.wakeVolumes.value;
  for (let i = 0; i < MAX_VOLUMES; i++) {
    const a = (i / MAX_VOLUMES) * Math.PI * 2;
    const r = 200 + i * 10;
    vols[i]!.set(center.x + Math.cos(a) * 300, center.y, center.z + Math.sin(a) * 300, r);
    setShell(i, r, 1);
  }
  shared.wakeCount.value = Math.min(count, MAX_VOLUMES);
}

/** Debug: the shared uniforms. */
export const wakeShared = shared;
