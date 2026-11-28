/**
 * scenes/epochs/StellarNursery.js
 * ------------------------------------------------------------------
 * The Sun's birth cloud, shared by the Solar Nebula and Protoplanetary
 * Disk epochs so the two read as one continuous event:
 *
 *   collapse 0 -> 1 (Solar Nebula)
 *     A lumpy, floating molecular cloud: glowing gas (warm red hydrogen
 *     glow, blue light scattered by dust) laced with dark dust lanes,
 *     slowly churning. Gravity pulls it in from the inside out; it
 *     spins faster as it shrinks (angular momentum) and flattens into
 *     a disk, while the centre ignites as the protosun.
 *   mature 0 -> 1 (Protoplanetary Disk)
 *     The disk thins and settles; dust swirls round with inner parts
 *     orbiting faster than outer parts (Kepler), and dark gaps open
 *     where young planets sweep their paths clear, like ALMA's image
 *     of HL Tauri. Thin jets shoot from the young Sun's poles.
 *
 * Two draw calls: glowing gas/specks (additive) and dark dust (normal
 * blending, drawn after the gas so it blocks the glow behind it). All
 * motion is in the vertex shader; the CPU only integrates one orbit
 * angle per frame.
 * A stylised illustration, not a hydrodynamic simulation.
 */
import * as THREE from 'three';
import { SURREAL_TIME, NOISE_GLSL } from '../../utils/surreal.js';
import { surrealPoints } from '../../utils/surreal.js';

const CLOUD_RADIUS = 5.2;
const DISK_INNER = 0.45;
const DISK_OUTER = 5.0;
const GAPS = [1.35, 2.25, 3.3]; // where young planets clear lanes (mature phase)
const GAP_HALF_WIDTH = 0.16;

const VERTEX = /* glsl */ `
  attribute vec3 aCloud;
  attribute float aR;
  attribute float aPhi;
  attribute float aH;
  attribute float aSeed;
  attribute float aKind; // 0 gas, 1 dark dust, 2 rock grain, 3 jet
  uniform float uTime;
  uniform float uCollapse;
  uniform float uMature;
  uniform float uOrbit;
  uniform float uJets;
  uniform float uSize;
  uniform float uScale;
  uniform float uGaps[3];
  varying float vAlpha;
  varying float vHeat;
  varying float vKind;
  varying float vSeed;
  varying float vRegion;
  varying vec2 vLight;
  varying float vSunDist;
  void main() {
    // Smooth colour regions (red glowing gas vs blue dust-scattered
    // light) that follow the matter, instead of random confetti.
    vRegion = 0.5 + 0.5 * sin(aCloud.x * 0.7 + aCloud.z * 0.5) * cos(aCloud.y * 0.9 - aCloud.x * 0.3);
    vec3 p;
    float alpha = 1.0;
    float heat = 0.0;
    if (aKind > 2.5) {
      // Bipolar jet: material shot out along the poles.
      float u = fract(aSeed * 3.7 + uTime * (0.18 + 0.1 * aSeed));
      float side = aH > 0.0 ? 1.0 : -1.0;
      float spread = 0.04 + 0.18 * u;
      p = vec3(cos(aPhi) * spread, side * (0.3 + u * 4.0), sin(aPhi) * spread);
      alpha = smoothstep(0.0, 0.1, u) * (1.0 - u) * smoothstep(0.75, 0.95, uCollapse) * uJets;
      heat = 0.6 * (1.0 - u);
    } else {
      // --- cloud: drifting, churning lumps -----------------------------
      vec3 c = aCloud;
      float tt = uTime * 0.12;
      c += 0.22 * vec3(sin(tt + c.y * 0.9 + aSeed * 6.0), sin(tt * 0.8 + c.z * 0.8 + aSeed * 4.0), sin(tt * 1.1 + c.x * 0.7 + aSeed * 5.0));
      float cr = length(c.xz);
      float cphi = atan(c.z, c.x);

      // --- disk: Keplerian orbit, flared, gaps opening -----------------
      float r = aR;
      for (int i = 0; i < 3; i++) {
        float d = r - uGaps[i];
        float w = ${GAP_HALF_WIDTH.toFixed(3)};
        if (abs(d) < w) r = uGaps[i] + sign(d + 1e-4) * mix(abs(d), w * 1.15, uMature);
      }
      float omega = pow(max(r, 0.3), -1.5);
      float phi = aPhi + uOrbit * omega;
      // Two loose spiral arms while the young disk is still massive.
      float arm = cos(2.0 * (phi - 1.6 * log(r)));
      float thick = 0.07 * pow(r, 1.2) * (1.0 - 0.7 * uMature);
      vec3 disk = vec3(cos(phi) * r, aH * thick, sin(phi) * r);

      // --- collapse: inside-out, spiralling in --------------------------
      float delay = 0.55 * clamp(length(aCloud) / ${CLOUD_RADIUS.toFixed(1)}, 0.0, 1.0);
      float k = clamp((uCollapse - delay) / 0.45, 0.0, 1.0);
      float e = k * k * (3.0 - 2.0 * k);
      float rad = mix(cr, r, e);
      float dphi = phi - cphi;
      dphi = dphi - 6.28318 * floor((dphi + 3.14159) / 6.28318);
      float ang = cphi + dphi * e + 2.2 * e * (1.0 - e); // extra wind-up on the way in
      float y = mix(c.y, disk.y, e);
      p = vec3(cos(ang) * rad, y, sin(ang) * rad);

      heat = e * (1.0 - smoothstep(0.3, 3.5, r)) + 0.15 * e * (0.5 + 0.5 * arm) * (1.0 - uMature);
      alpha = 1.0 + 0.35 * e * arm * (1.0 - uMature);
      // Gap lanes look emptier as they open.
      for (int i = 0; i < 3; i++) alpha *= 1.0 - 0.6 * uMature * (1.0 - smoothstep(0.0, ${(GAP_HALF_WIDTH * 1.3).toFixed(3)}, abs(r - uGaps[i])));
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    // Gas: big, faint sprites that merge into a smooth glow. Rocks: small,
    // solid grains. Dark dust: soft smoky patches.
    float sz = aKind < 0.5 ? 2.6 : (aKind < 1.5 ? 0.8 : (aKind < 2.5 ? 0.3 * (0.5 + pow(fract(aSeed * 31.7), 3.0) * 1.6) : 0.5));
    float cap = aKind < 0.5 ? 0.12 : (aKind > 1.5 && aKind < 2.5 ? 0.028 : 0.035);
    gl_PointSize = min(uSize * sz * (0.6 + 0.8 * fract(aSeed * 17.3)) * uScale / -mv.z, uScale * cap);
    // Screen-space direction to the young Sun (at the origin), for rock lighting.
    vec4 sunV = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 toSun = sunV.xy - mv.xy;
    vLight = length(toSun) > 1e-4 ? normalize(toSun) : vec2(0.0, 1.0);
    vSunDist = length(p);
    vAlpha = alpha;
    vHeat = heat;
    vKind = aKind;
    vSeed = aSeed;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  uniform float uDust;
  varying float vAlpha;
  varying float vHeat;
  varying float vKind;
  varying float vSeed;
  varying float vRegion;
  varying vec2 vLight;
  varying float vSunDist;
  ${NOISE_GLSL}
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float r = length(q) * 2.0;
    if (r > 1.0) discard;
    if (uDust > 0.5 && vKind > 1.5) {
      // Rock grain: irregular outline, cratered surface, lit from the Sun's side.
      vec2 pq = vec2(q.x, -q.y) * 2.0;
      float ang = atan(pq.y, pq.x);
      float s = vSeed * 61.0;
      float edge = 0.78 + 0.1 * sin(3.0 * ang + s) + 0.06 * sin(5.0 * ang + s * 1.7) + 0.04 * sin(9.0 * ang + s * 2.3);
      float rr = length(pq) / edge;
      if (rr > 1.0) discard;
      vec3 n = vec3(pq / edge, sqrt(max(0.0, 1.0 - rr * rr)));
      // Bumps and pits from noise.
      vec3 np = vec3(pq * 3.5, s);
      float bump = sNoise(np);
      n.xy += 0.55 * (vec2(sNoise(np + vec3(0.07, 0.0, 0.0)), sNoise(np + vec3(0.0, 0.07, 0.0))) - bump) / 0.07 * 0.08;
      n = normalize(n);
      vec3 L = normalize(vec3(vLight, 0.55));
      float lit = max(dot(n, L), 0.0);
      float grain = sNoise(np * 2.3 + 5.0);
      float pits = smoothstep(0.62, 0.8, sNoise(np * 1.4 + 9.0));
      // Rock colours: grey basalt, rusty iron-rich, pale icy (further out).
      vec3 rock = mix(vec3(0.42, 0.38, 0.35), vec3(0.55, 0.32, 0.22), step(0.55, fract(vSeed * 7.3)));
      rock = mix(rock, vec3(0.7, 0.74, 0.8), smoothstep(2.6, 4.2, vSunDist) * step(0.5, fract(vSeed * 3.1)));
      rock *= 0.75 + 0.5 * grain;
      rock *= 1.0 - 0.45 * pits;
      vec3 col = rock * (0.12 + 1.1 * lit) + vec3(1.0, 0.6, 0.3) * vHeat * 0.18; // inner rocks glow faintly warm
      float a = (1.0 - smoothstep(0.88, 1.0, rr)) * vAlpha * uOpacity;
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
      return;
    }
    float soft = exp(-r * r * 3.0) * (1.0 - smoothstep(0.7, 1.0, r));
    vec3 col;
    float a;
    if (uDust > 0.5) {
      // Dark dust: blocks light behind it; faintly lit warm brown.
      col = mix(vec3(0.05, 0.035, 0.03), vec3(0.22, 0.13, 0.08), vHeat);
      a = soft * 0.75;
    } else if (vKind > 1.5 && vKind < 2.5) {
      // Sunlit dust grain: a tiny sparkle.
      col = mix(vec3(0.85, 0.75, 0.6), vec3(1.0, 0.85, 0.6), vHeat);
      a = exp(-r * r * 9.0) * (0.6 + 0.4 * sin(uTime * 3.0 + vSeed * 50.0));
    } else {
      // Glowing gas: red hydrogen glow / blue scattered light when cool,
      // orange-white near the young Sun.
      vec3 cool = mix(vec3(0.85, 0.28, 0.38), vec3(0.35, 0.5, 0.95), smoothstep(0.55, 0.8, vRegion));
      vec3 hot = vec3(1.0, 0.72, 0.42);
      col = mix(cool, hot, clamp(vHeat * 1.1, 0.0, 1.0));
      a = soft * 0.11;
    }
    a *= vAlpha * uOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

// Small 3D value noise for the cloud's lumpy shape (CPU, build time only).
function makeNoise(rand) {
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = (x, y, z) => perm[(perm[(perm[x & 255] + y) & 255] + z) & 255] / 255;
  const lerp = (a, b, t) => a + (b - a) * t;
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (x, y, z) => {
    const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
    const xf = fade(x - xi); const yf = fade(y - yi); const zf = fade(z - zi);
    return lerp(
      lerp(lerp(val(xi, yi, zi), val(xi + 1, yi, zi), xf), lerp(val(xi, yi + 1, zi), val(xi + 1, yi + 1, zi), xf), yf),
      lerp(lerp(val(xi, yi, zi + 1), val(xi + 1, yi, zi + 1), xf), lerp(val(xi, yi + 1, zi + 1), val(xi + 1, yi + 1, zi + 1), xf), yf),
      zf,
    );
  };
  return (x, y, z) => 0.55 * noise(x, y, z) + 0.3 * noise(x * 2.1 + 7, y * 2.1, z * 2.1) + 0.15 * noise(x * 4.3, y * 4.3 + 3, z * 4.3);
}

export class StellarNursery {
  /**
   * @param {{ narrow: boolean, rand: () => number, withSun?: boolean, scale?: number }} opts
   */
  constructor({ narrow, rand, withSun = true, scale = 1 }) {
    this.group = new THREE.Group();
    this.group.scale.setScalar(scale);
    this._orbit = 0;
    const noise = makeNoise(rand);
    const gasCount = narrow ? 7000 : 12000;
    const dustCount = narrow ? 2600 : 4500;
    const speckCount = narrow ? 1500 : 3000;
    const jetCount = narrow ? 260 : 420;

    const sampleCloud = () => {
      // Rejection-sample a lumpy, elongated cloud from noise density.
      for (let tries = 0; tries < 60; tries++) {
        const x = (rand() * 2 - 1) * CLOUD_RADIUS * 1.25;
        const y = (rand() * 2 - 1) * CLOUD_RADIUS * 0.75;
        const z = (rand() * 2 - 1) * CLOUD_RADIUS;
        const d = Math.hypot(x / 1.25, y / 0.75, z) / CLOUD_RADIUS;
        if (d > 1) continue;
        const n = noise(x * 0.45 + 10, y * 0.45, z * 0.45);
        if (n * (1.25 - d * 0.9) > 0.45 + 0.15 * rand()) return [x, y, z];
      }
      return [(rand() - 0.5) * 2, (rand() - 0.5) * 2, (rand() - 0.5) * 2];
    };
    const sampleDiskR = () => DISK_INNER + (DISK_OUTER - DISK_INNER) * Math.pow(rand(), 1.35);

    const build = (spec) => {
      const n = spec.reduce((s, [count]) => s + count, 0);
      const cloud = new Float32Array(n * 3);
      const R = new Float32Array(n);
      const phi = new Float32Array(n);
      const H = new Float32Array(n);
      const seed = new Float32Array(n);
      const kind = new Float32Array(n);
      let i = 0;
      for (const [count, k] of spec) {
        for (let j = 0; j < count; j++, i++) {
          const c = sampleCloud();
          cloud[i * 3] = c[0];
          cloud[i * 3 + 1] = c[1];
          cloud[i * 3 + 2] = c[2];
          R[i] = sampleDiskR();
          phi[i] = rand() * Math.PI * 2;
          H[i] = (rand() + rand() + rand() - 1.5) / 1.5;
          seed[i] = rand();
          kind[i] = k;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(cloud, 3)); // bounds only
      g.setAttribute('aCloud', new THREE.BufferAttribute(cloud, 3));
      g.setAttribute('aR', new THREE.BufferAttribute(R, 1));
      g.setAttribute('aPhi', new THREE.BufferAttribute(phi, 1));
      g.setAttribute('aH', new THREE.BufferAttribute(H, 1));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
      return g;
    };

    this._shared = {
      uTime: SURREAL_TIME,
      uCollapse: { value: 0 },
      uMature: { value: 0 },
      uOrbit: { value: 0 },
      uJets: { value: 1 },
      uScale: { value: 500 },
      uGaps: { value: GAPS.slice() },
    };
    const material = (dust, size, opacity) => new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...this._shared, uSize: { value: size }, uOpacity: { value: opacity }, uDust: { value: dust ? 1 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: dust ? THREE.NormalBlending : THREE.AdditiveBlending,
    });

    this._glow = new THREE.Points(build([[gasCount, 0], [jetCount, 3]]), material(false, narrow ? 0.21 : 0.17, 0.62));
    // Dark dust and rock grains: normal blending, drawn after the glow so they block it.
    this._dust = new THREE.Points(build([[dustCount, 1], [speckCount, 2]]), material(true, narrow ? 0.36 : 0.3, 1));
    this._glow.frustumCulled = false;
    this._dust.frustumCulled = false;
    this._dust.renderOrder = 2; // after the glow, so dust lanes block it
    this.group.add(this._glow, this._dust);

    // Distant stars of the Milky Way behind the cloud.
    {
      const n = narrow ? 700 : 1400;
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const u = rand() * 2 - 1;
        const a = rand() * Math.PI * 2;
        const r = 40 + rand() * 20;
        const sr = Math.sqrt(1 - u * u);
        pos[i * 3] = sr * Math.cos(a) * r;
        pos[i * 3 + 1] = u * r;
        pos[i * 3 + 2] = sr * Math.sin(a) * r;
        const b = 0.25 + 0.6 * rand() ** 3;
        const warm = rand();
        col[i * 3] = b * (0.85 + 0.15 * warm);
        col[i * 3 + 1] = b * 0.9;
        col[i * 3 + 2] = b * (1.0 - 0.15 * warm);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      surrealPoints(m, 'mote', { pulse: 0.05 });
      this._stars = new THREE.Points(g, m);
      this._stars.frustumCulled = false;
      this.group.add(this._stars);
    }

    // Protosun: flare core + churning corona.
    const sun = (size, style, color) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
      const m = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      surrealPoints(m, style, { pulse: 0.05 });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      p.renderOrder = 3;
      this.group.add(p);
      return { p, color: new THREE.Color(color) };
    };
    this._sunCore = sun(1.3, 'spark', '#fff1d6');
    this._sunCorona = sun(3.4, 'plasma', '#ff9a4a');
    this._sunCore.p.visible = withSun;
    this._sunCorona.p.visible = withSun;
    this._baseOpacity = [this._glow.material.uniforms.uOpacity.value, this._dust.material.uniforms.uOpacity.value];
  }

  /**
   * @param {object} s
   * @param {number} s.collapse 0..1 cloud -> disk
   * @param {number} s.mature   0..1 young disk -> settled disk with gaps
   * @param {number} s.dt       real seconds
   * @param {number} s.viewportHeight drawing-buffer height
   * @param {number} [s.fade]   0..1 overall gas/dust visibility (cleared by the young Sun)
   * @param {number} [s.jets]   0..1 polar jet strength
   */
  update({ collapse, mature, dt, viewportHeight, fade = 1, jets = 1 }) {
    this._glow.material.uniforms.uOpacity.value = this._baseOpacity[0] * fade;
    this._dust.material.uniforms.uOpacity.value = this._baseOpacity[1] * fade;
    this._shared.uJets.value = jets;
    // Spin speeds up as the cloud shrinks (angular momentum).
    const spin = 0.15 + 1.1 * collapse * collapse + 0.4 * mature;
    this._orbit += dt * spin;
    const u = this._shared;
    u.uCollapse.value = collapse;
    u.uMature.value = mature;
    u.uOrbit.value = this._orbit;
    u.uScale.value = viewportHeight * 0.5 * this.group.scale.x;

    const ignite = THREE.MathUtils.smoothstep(collapse, 0.45, 0.9);
    for (const [s, k] of [[this._sunCore, 0.9], [this._sunCorona, 0.45]]) {
      const c = s.p.geometry.attributes.color;
      c.setXYZ(0, s.color.r * k * ignite, s.color.g * k * ignite, s.color.b * k * ignite);
      c.needsUpdate = true;
    }
  }

  dispose() {
    for (const o of [this._glow, this._dust, this._stars, this._sunCore.p, this._sunCorona.p]) {
      o.geometry.dispose();
      o.material.dispose();
    }
  }
}
