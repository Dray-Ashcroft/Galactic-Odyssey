/**
 * utils/particleMaterial.js
 * ------------------------------------------------------------------
 * A "lit glowing particle" material for small spheres (protons,
 * neutrons, electrons). Flat MeshBasicMaterial spheres read as stickers
 * - the main source of the cartoon look. This gives each sphere:
 *   - soft shading from a fixed light in camera space (so it always
 *     reads as round, whatever the scene's own lights),
 *   - a rim glow at the edge (like light scattering around a hot,
 *     bright particle),
 *   - a small, soft highlight.
 *   - a slowly boiling surface (3D noise flowing over the sphere) and a
 *     flickering corona, so each particle looks alive, not painted.
 * Works on plain meshes (uColor) and InstancedMesh (instance colour x
 * uColor). Opacity via `material.uniforms.uOpacity`.
 */
import * as THREE from 'three';
import { SURREAL_TIME, NOISE_GLSL } from './surreal.js';

export function createParticleMaterial({ color = 0xffffff, opacity = 1, rim = 0.9, transparent = true } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uRim: { value: rim },
      uTime: SURREAL_TIME,
      uSeed: { value: Math.random() * 100 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vColor;
      varying vec3 vObj;
      varying float vSeed;
      uniform vec3 uColor;
      uniform float uSeed;
      void main() {
        vObj = normal;
        vSeed = uSeed;
        #ifdef USE_INSTANCING
          vSeed += float(gl_InstanceID) * 7.31;
        #endif
        vec4 local = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * local;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor * uColor;
        #else
          vColor = uColor;
        #endif
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uRim;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vColor;
      varying vec3 vObj;
      varying float vSeed;
      uniform float uTime;
      ${NOISE_GLSL}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(vV);
        vec3 L = normalize(vec3(-0.45, 0.6, 0.65));
        float diff = max(dot(N, L), 0.0);
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.4);
        float spec = pow(max(dot(reflect(-L, N), V), 0.0), 28.0);
        // Boiling surface: noise that drifts over the sphere like plasma.
        float t = uTime * 0.6 + vSeed;
        float surf = sFbm(vObj * 2.6 + vec3(t, -t * 0.7, t * 0.4));
        float cells = smoothstep(0.35, 0.75, surf);
        // Corona: the rim flickers and breaks up instead of a clean outline.
        float flick = 0.75 + 0.5 * sFbm(vObj * 4.0 + vec3(0.0, t * 1.6, 0.0));
        vec3 base = vColor * (0.55 + 0.75 * cells);
        vec3 c = base * (0.3 + 0.75 * diff) + vColor * rim * uRim * flick + vec3(spec * 0.18);
        c += vColor * 0.25 * pow(cells, 3.0); // hot spots
        gl_FragColor = vec4(c, uOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent,
  });
}
