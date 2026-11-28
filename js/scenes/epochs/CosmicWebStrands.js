/**
 * scenes/epochs/CosmicWebStrands.js
 * ------------------------------------------------------------------
 * The cosmic web as it looks in large cosmological simulations: matter
 * drains out of near-empty voids into thin, slightly curved strings
 * (filaments) that meet at dense knots (halos, where galaxy clusters
 * later form).
 *
 * One layer = one THREE.Points draw call, animated entirely on the GPU:
 *   - Collapse: every particle starts in a near-uniform early-universe
 *     field and moves to its place on a string as `uStruct` goes 0 -> 1
 *     (each particle with its own small delay, so the web "condenses"
 *     rather than snapping).
 *   - Flow: along each string, particles stream from the middle toward
 *     the two knots at its ends and fade in as they arrive - matter
 *     draining into halos. Knot particles slowly swirl.
 *
 * Used twice by CosmicWebScene: a wide violet dark-matter layer (with
 * the particle sprite taken from the dark-matter GLB) and, a little
 * later, a thinner pale-blue gas layer that follows it.
 * A stylised illustration, not an N-body simulation.
 */
import * as THREE from 'three';
import { SURREAL_TIME } from '../../utils/surreal.js';

const VERTEX = /* glsl */ `
  attribute vec3 aA;
  attribute vec3 aB;
  attribute vec3 aBend;
  attribute vec3 aOff;
  attribute vec3 aStart;
  attribute float aT;
  attribute float aSeed;
  attribute float aKind; // 0 = string, 1 = knot (halo)
  uniform float uTime;
  uniform float uStruct;
  uniform float uFlow;
  uniform float uWidth;
  uniform float uSize;
  uniform float uScale;
  varying float vAlpha;
  varying float vDense;
  varying float vSeed;
  void main() {
    vec3 target;
    float a = 1.0;
    float dense;
    if (aKind < 0.5) {
      // Stream from the middle of the string toward one of its ends.
      float u = fract(aT + uTime * uFlow * (0.6 + 0.8 * aSeed));
      float side = step(0.5, fract(aSeed * 7.31));
      float t = side > 0.5 ? 0.5 + 0.5 * u : 0.5 - 0.5 * u;
      float mid = sin(3.14159 * t);                  // 1 at the middle, 0 at the knots
      vec3 axis = mix(aA, aB, t) + aBend * mid;       // gently curved, not ruler-straight
      float width = uWidth * (0.55 + 0.6 * (1.0 - mid)); // flares out where it joins a knot
      target = axis + aOff * width;
      a = smoothstep(0.0, 0.12, u) * (1.0 - 0.6 * smoothstep(0.8, 1.0, u));
      dense = 1.0 - mid;
    } else {
      // Knot: a dense ball that slowly swirls (faster near its centre).
      float r = length(aOff);
      float ang = uTime * 0.25 / (r + 0.35);
      float c = cos(ang);
      float s = sin(ang);
      target = aA + vec3(c * aOff.x - s * aOff.z, aOff.y, s * aOff.x + c * aOff.z);
      dense = 1.0 - smoothstep(0.0, 1.4, r);
    }
    // Gravitational collapse out of the near-uniform early field.
    float k = clamp((uStruct - aSeed * 0.35) / 0.65, 0.0, 1.0);
    float e = k * k * (3.0 - 2.0 * k);
    vec3 p = mix(aStart, target, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (0.6 + 0.9 * fract(aSeed * 13.7)) * (1.0 + 0.5 * dense * e) * uScale / -mv.z;
    vAlpha = a * (0.4 + 0.6 * e); // the early near-uniform field is faint but visible
    vDense = dense * e;
    vSeed = aSeed;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform float uOpacity;
  uniform float uTime;
  varying float vAlpha;
  varying float vDense;
  varying float vSeed;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float shape = max(tex.r, max(tex.g, tex.b)) * tex.a;
    shape *= 1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5)); // always round, whatever the sprite's edges
    float twinkle = 0.8 + 0.2 * sin(uTime * 2.0 + vSeed * 60.0);
    // Denser regions glow hotter (toward uCore).
    vec3 c = mix(uColor, uCore, vDense * 0.7);
    float a = shape * vAlpha * uOpacity * twinkle * (0.6 + 0.45 * vDense);
    if (a < 0.003) discard;
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }
`;

function gauss(rand) {
  return (rand() + rand() + rand() - 1.5) / 1.5; // cheap ~normal in [-1, 1]
}

export class CosmicWebStrands {
  /**
   * @param {object} opts
   * @param {{nodes, filaments}} opts.data  from generateCosmicWebData()
   * @param {() => number} opts.rand        seeded random
   * @param {number} opts.count             total particles
   * @param {number} opts.knotShare         fraction of particles in knots
   * @param {number} opts.width             string thickness
   * @param {number} opts.halfExtent        size of the starting field
   * @param {THREE.Texture} opts.map        particle sprite
   * @param {THREE.Color} opts.color        base colour
   * @param {THREE.Color} opts.core         colour of the densest parts
   * @param {number} opts.size              point size
   * @param {number} opts.opacity
   * @param {number} opts.flow              stream speed along strings
   */
  constructor(opts) {
    const { data, rand, count, knotShare, width, halfExtent } = opts;
    const nodes = data.nodes;
    const filaments = data.filaments;
    const total = count;
    const A = new Float32Array(total * 3);
    const B = new Float32Array(total * 3);
    const bend = new Float32Array(total * 3);
    const off = new Float32Array(total * 3);
    const start = new Float32Array(total * 3);
    const T = new Float32Array(total);
    const seed = new Float32Array(total);
    const kind = new Float32Array(total);

    // A fixed, slight curve per string.
    const bends = filaments.map((f) => {
      const len = f.length || 1;
      return [gauss(rand) * 0.18 * len, gauss(rand) * 0.18 * len, gauss(rand) * 0.18 * len];
    });
    const totalLength = filaments.reduce((s, f) => s + (f.length || 1), 0) || 1;
    const totalMass = nodes.reduce((s, n) => s + n.mass, 0) || 1;
    const knotCount = Math.floor(total * knotShare);

    // Cumulative tables for proportional picking.
    const pick = (weights) => {
      const cum = [];
      let s = 0;
      for (const w of weights) cum.push((s += w));
      return () => {
        const r = rand() * s;
        let lo = 0;
        let hi = cum.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cum[mid] < r) lo = mid + 1;
          else hi = mid;
        }
        return lo;
      };
    };
    const pickFilament = pick(filaments.map((f) => (f.length || 1) / totalLength));
    const pickNode = pick(nodes.map((n) => n.mass / totalMass));

    for (let i = 0; i < total; i++) {
      const i3 = i * 3;
      seed[i] = rand();
      T[i] = rand();
      start[i3] = (rand() * 2 - 1) * halfExtent;
      start[i3 + 1] = (rand() * 2 - 1) * halfExtent;
      start[i3 + 2] = (rand() * 2 - 1) * halfExtent;
      if (i < knotCount && nodes.length) {
        const n = nodes[pickNode()];
        kind[i] = 1;
        A[i3] = B[i3] = n.x;
        A[i3 + 1] = B[i3 + 1] = n.y;
        A[i3 + 2] = B[i3 + 2] = n.z;
        // Dense centre, long faint outskirts (roughly halo-like).
        const r = Math.pow(rand(), 2.2) * (0.5 + 0.7 * n.mass) * width * 5;
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const sr = Math.sqrt(1 - u * u);
        off[i3] = sr * Math.cos(phi) * r;
        off[i3 + 1] = u * r * 0.8;
        off[i3 + 2] = sr * Math.sin(phi) * r;
      } else if (filaments.length) {
        const fi = pickFilament();
        const f = filaments[fi];
        const a = nodes[f.aId];
        const b = nodes[f.bId];
        A[i3] = a.x; A[i3 + 1] = a.y; A[i3 + 2] = a.z;
        B[i3] = b.x; B[i3 + 1] = b.y; B[i3 + 2] = b.z;
        bend[i3] = bends[fi][0]; bend[i3 + 1] = bends[fi][1]; bend[i3 + 2] = bends[fi][2];
        // Most particles hug the string's spine; a few stray wider.
        const g = gauss(rand);
        const r = Math.abs(g) * (rand() < 0.85 ? 1 : 2.2);
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const sr = Math.sqrt(1 - u * u);
        off[i3] = sr * Math.cos(phi) * r;
        off[i3 + 1] = u * r;
        off[i3 + 2] = sr * Math.sin(phi) * r;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(start, 3)); // bounds only; the shader places points
    geometry.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
    geometry.setAttribute('aA', new THREE.BufferAttribute(A, 3));
    geometry.setAttribute('aB', new THREE.BufferAttribute(B, 3));
    geometry.setAttribute('aBend', new THREE.BufferAttribute(bend, 3));
    geometry.setAttribute('aOff', new THREE.BufferAttribute(off, 3));
    geometry.setAttribute('aT', new THREE.BufferAttribute(T, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uTime: SURREAL_TIME,
        uStruct: { value: 0 },
        uFlow: { value: opts.flow ?? 0.03 },
        uWidth: { value: width },
        uSize: { value: opts.size ?? 0.08 },
        uScale: { value: 500 },
        uMap: { value: opts.map },
        uColor: { value: opts.color.clone() },
        uCore: { value: opts.core.clone() },
        uOpacity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._opacity = opts.opacity ?? 0.6;
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }

  setMap(map) {
    this.material.uniforms.uMap.value = map;
  }

  /**
   * @param {number} structure 0..1 how far the web has condensed
   * @param {number} visibility 0..1 overall fade
   * @param {number} viewportHeight drawing-buffer height, for point sizing
   */
  update(structure, visibility, viewportHeight) {
    const u = this.material.uniforms;
    u.uStruct.value = structure;
    u.uOpacity.value = this._opacity * visibility;
    u.uScale.value = viewportHeight * 0.5;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
