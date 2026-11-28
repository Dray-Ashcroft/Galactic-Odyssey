/**
 * utils/blackbody.js
 * ------------------------------------------------------------------
 * "Glowing-hot" colour ramp, like a heated metal or a star: the colour
 * of light given off by something at a given temperature. Used to show
 * HEAT in the Big Bang epoch - white-hot at the core, through yellow
 * and orange, to deep red and dark at the cooler edge - and to cool the
 * whole picture as the Universe expands.
 *
 * `t` is a normalised temperature, 0 (cold, almost black) .. 1 (white
 * hot). Stops are hand-tuned to the familiar blackbody sequence, not a
 * physical Planck calculation. Exposed as JS (CPU colours) and GLSL
 * (shaders) with identical stops.
 */
import * as THREE from 'three';

const STOPS = [
  [0.0, new THREE.Color('#120200')],
  [0.22, new THREE.Color('#6e0f00')],
  [0.42, new THREE.Color('#d83a00')],
  [0.62, new THREE.Color('#ff8a1c')],
  [0.8, new THREE.Color('#ffcf6e')],
  [1.0, new THREE.Color('#fff4e2')],
];

/** Write the ramp colour for temperature t (0..1) into `out`. */
export function blackbody(t, out) {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < STOPS.length; i++) {
    if (x <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1];
      const [b, cb] = STOPS[i];
      return out.copy(ca).lerp(cb, (x - a) / (b - a));
    }
  }
  return out.copy(STOPS[STOPS.length - 1][1]);
}

const glslColor = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;

/** GLSL: `vec3 blackbody(float t)`, same stops as the JS version (linear colour). */
export const BLACKBODY_GLSL = `
vec3 blackbody(float t) {
  t = clamp(t, 0.0, 1.0);
  ${STOPS.slice(1)
    .map(([b, cb], i) => {
      const [a, ca] = STOPS[i];
      return `if (t <= ${b.toFixed(3)}) return mix(${glslColor(ca)}, ${glslColor(cb)}, (t - ${a.toFixed(3)}) / ${(b - a).toFixed(3)});`;
    })
    .join('\n  ')}
  return ${glslColor(STOPS[STOPS.length - 1][1])};
}
`;
