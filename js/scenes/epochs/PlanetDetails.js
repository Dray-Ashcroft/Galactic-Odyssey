/**
 * scenes/epochs/PlanetDetails.js
 * ------------------------------------------------------------------
 * Finishing touches for the final epoch's planets:
 *
 *   createSaturnRings  - Saturn's broad ring system: C, B and A rings
 *                        with the dark Cassini Division and Encke Gap,
 *                        lit by the Sun, tilted ~27 degrees.
 *   RockRing           - rings made of tumbling rock-and-ice chunks
 *                        orbiting the planet (inner ones faster). Used
 *                        for Saturn's ring particles near the eye, and
 *                        the faint rings of Jupiter, Uranus (tilted ~98
 *                        degrees) and Neptune (with its clumpy arcs).
 *   createAtmosphere   - a thin glow at the edge of planets with air,
 *                        brighter on the day side.
 *   OrbitRibbon        - an orbit drawn as a soft, flat band in the
 *                        planet's own orbital plane (so it is centred
 *                        and inclined exactly like the planet's path).
 *                        Being a real band, it is wider close to the
 *                        camera and thinner far away (depth), and it
 *                        fades along the trail behind the planet.
 */
import * as THREE from 'three';
import { SURREAL_TIME, NOISE_GLSL } from '../../utils/surreal.js';

// --- Saturn's rings --------------------------------------------------

function saturnRingTexture() {
  // Radial profile across the rings, inner (left) to outer (right):
  // C ring (faint, grey) | B ring (bright, dense) | Cassini Division (dark) |
  // A ring (medium) with the Encke Gap | thin outer edge.
  const w = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = 4;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, 1);
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    let a;
    let tint;
    if (t < 0.2) { a = 0.18 + 0.1 * Math.sin(t * 90); tint = [150, 140, 128]; }             // C ring
    else if (t < 0.56) { a = 0.78 + 0.12 * Math.sin(t * 140) + 0.06 * Math.sin(t * 410); tint = [222, 205, 175]; } // B ring
    else if (t < 0.62) { a = 0.06; tint = [90, 85, 80]; }                                   // Cassini Division
    else if (t < 0.93) { a = 0.55 + 0.08 * Math.sin(t * 230); tint = [205, 190, 165]; }     // A ring
    else { a = 0.25; tint = [180, 170, 150]; }
    if (Math.abs(t - 0.88) < 0.006) a = 0.05;                                                // Encke Gap
    if (t < 0.01 || t > 0.99) a *= 0.4;
    const i = x * 4;
    img.data[i] = tint[0];
    img.data[i + 1] = tint[1];
    img.data[i + 2] = tint[2];
    img.data[i + 3] = Math.max(0, Math.min(255, a * 255));
  }
  for (let y = 0; y < 4; y++) ctx.putImageData(img, 0, y);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * @param {number} inner ring inner radius (planet radii)
 * @param {number} outer ring outer radius (planet radii)
 * @returns {{ mesh: THREE.Mesh, dispose: () => void }}
 */
export function createSaturnRings(inner = 1.24, outer = 2.27) {
  const g = new THREE.RingGeometry(inner, outer, 160, 1);
  // Map U along the radius so the texture becomes concentric bands.
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    uv.setXY(i, (r - inner) / (outer - inner), 0.5);
  }
  const map = saturnRingTexture();
  // Unshaded: the Sun sits almost in the ring plane, so a lit material would
  // show the rings nearly black from most views.
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xe8dcc8 });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 2;
  return { mesh, dispose: () => { g.dispose(); m.dispose(); map.dispose(); } };
}

// --- rock rings ------------------------------------------------------

const ROCK_VERTEX = /* glsl */ `
  attribute float aR;
  attribute float aAng;
  attribute float aH;
  attribute float aSize;
  attribute float aSeed;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uScale;
  uniform float uGrow;
  uniform vec3 uSunView;
  varying vec2 vLight;
  varying float vSeed;
  void main() {
    // Kepler: inner particles go round faster.
    float a = aAng + uTime * uSpeed * pow(aR, -1.5);
    vec3 p = vec3(cos(a) * aR, sin(a) * aR, aH);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = min(aSize * uGrow * uScale / -mv.z, 26.0);
    vec2 toSun = uSunView.xy - mv.xy;
    vLight = length(toSun) > 1e-4 ? normalize(toSun) : vec2(0.0, 1.0);
    vSeed = aSeed;
    gl_Position = projectionMatrix * mv;
  }
`;

const ROCK_FRAGMENT = /* glsl */ `
  uniform vec3 uTint;
  uniform float uOpacity;
  varying vec2 vLight;
  varying float vSeed;
  ${NOISE_GLSL}
  void main() {
    vec2 pq = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
    float ang = atan(pq.y, pq.x);
    float s = vSeed * 61.0;
    float edge = 0.78 + 0.1 * sin(3.0 * ang + s) + 0.07 * sin(5.0 * ang + s * 1.7) + 0.04 * sin(9.0 * ang + s * 2.3);
    float rr = length(pq) / edge;
    if (rr > 1.0) discard;
    vec3 n = normalize(vec3(pq / edge, sqrt(max(0.0, 1.0 - rr * rr))));
    vec3 np = vec3(pq * 3.5, s);
    float grain = sNoise(np * 2.3 + 5.0);
    float pits = smoothstep(0.62, 0.8, sNoise(np * 1.4 + 9.0));
    float lit = max(dot(n, normalize(vec3(vLight, 0.5))), 0.0);
    vec3 rock = uTint * (0.75 + 0.5 * grain) * (1.0 - 0.4 * pits);
    vec3 col = rock * (0.1 + 1.15 * lit);
    gl_FragColor = vec4(col, uOpacity * (1.0 - smoothstep(0.88, 1.0, rr)));
    #include <colorspace_fragment>
  }
`;

export class RockRing {
  /**
   * Ring in its local XY plane (normal +Z), radii in planet radii.
   * @param {object} o
   * @param {() => number} o.rand
   * @param {number} o.count
   * @param {number} o.inner
   * @param {number} o.outer
   * @param {number} o.thickness
   * @param {number} o.size     sprite size (local units)
   * @param {THREE.Color} o.tint
   * @param {number} [o.arcs]   Neptune-style clumps: 0 = even ring
   * @param {number} [o.narrow] fraction of particles packed in thin ringlets (Uranus)
   */
  constructor(o) {
    const { rand, count } = o;
    const R = new Float32Array(count);
    const A = new Float32Array(count);
    const H = new Float32Array(count);
    const S = new Float32Array(count);
    const seed = new Float32Array(count);
    const ringlets = [0.25, 0.5, 0.72, 0.95];
    for (let i = 0; i < count; i++) {
      let f = rand();
      if (o.narrow && rand() < o.narrow) f = ringlets[Math.floor(rand() * ringlets.length)] + (rand() - 0.5) * 0.03;
      R[i] = o.inner + (o.outer - o.inner) * f;
      let ang = rand() * Math.PI * 2;
      if (o.arcs && rand() < 0.6) ang = (Math.floor(rand() * o.arcs) / o.arcs) * 1.4 + (rand() - 0.5) * 0.35; // clumped arcs
      A[i] = ang;
      H[i] = (rand() - 0.5) * o.thickness;
      S[i] = o.size * (0.4 + Math.pow(rand(), 4) * 1.8); // many small, few big
      seed[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aR', new THREE.BufferAttribute(R, 1));
    g.setAttribute('aAng', new THREE.BufferAttribute(A, 1));
    g.setAttribute('aH', new THREE.BufferAttribute(H, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(S, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: ROCK_VERTEX,
      fragmentShader: ROCK_FRAGMENT,
      uniforms: {
        uTime: SURREAL_TIME,
        uSpeed: { value: 0.35 },
        uScale: { value: 500 },
        uGrow: { value: 0 },
        uSunView: { value: new THREE.Vector3() },
        uTint: { value: o.tint.clone() },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  /**
   * @param {number} grow 0..1 (rings form with the planet)
   * @param {number} viewportHeight
   * @param {THREE.Vector3} sunView Sun position in view space
   * @param {number} worldScale world size of one local unit (sprite sizing)
   */
  update(grow, viewportHeight, sunView, worldScale) {
    const u = this.material.uniforms;
    u.uGrow.value = grow;
    u.uScale.value = viewportHeight * 0.5 * worldScale;
    u.uSunView.value.copy(sunView);
    this.points.visible = grow > 0.01;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

// --- atmospheres -----------------------------------------------------

/**
 * Thin limb glow; add as a child of a unit-radius planet sphere.
 * @param {THREE.Color} color
 * @param {number} strength
 */
export function createAtmosphere(color, strength) {
  const g = new THREE.SphereGeometry(1.06, 48, 32);
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uStrength: { value: strength }, uSunWorld: { value: new THREE.Vector3() }, uGrow: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vWN;
      varying vec3 vWP;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vWN = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform vec3 uSunWorld;
      uniform float uGrow;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vWN;
      varying vec3 vWP;
      void main() {
        float rim = pow(1.0 - max(dot(vN, vV), 0.0), 3.0);
        float day = 0.25 + 0.75 * smoothstep(-0.3, 0.6, dot(vWN, normalize(uSunWorld - vWP)));
        float a = rim * day * uStrength * uGrow;
        gl_FragColor = vec4(uColor * a, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 1;
  return { mesh, material: m, dispose: () => { g.dispose(); m.dispose(); } };
}

// --- orbit ribbons ---------------------------------------------------

export class OrbitRibbon {
  /**
   * Flat band in local XY (orbit plane), radius r, width w (both local units).
   * Vertex attribute aFrac runs 0 at the start angle to 1 a full turn later.
   */
  constructor(radius, width, color, segments = 220) {
    const n = segments + 1;
    const pos = new Float32Array(n * 2 * 3);
    const frac = new Float32Array(n * 2);
    const side = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      const f = k / segments;
      const a = -f * Math.PI * 2; // trailing behind the start angle
      for (let s = 0; s < 2; s++) {
        const r = radius + (s ? 0.5 : -0.5) * width;
        const i = k * 2 + s;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = Math.sin(a) * r;
        frac[i] = f;
        side[i] = s ? 1 : -1;
      }
    }
    const idx = [];
    for (let k = 0; k < segments; k++) {
      const a = k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFrac', new THREE.BufferAttribute(frac, 1));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this._segments = segments;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color.clone() }, uOpacity: { value: 0 }, uDrawn: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aFrac;
        attribute float aSide;
        varying float vFrac;
        varying float vSide;
        varying float vDepth;
        void main() {
          vFrac = aFrac;
          vSide = aSide;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uDrawn;
        varying float vFrac;
        varying float vSide;
        varying float vDepth;
        void main() {
          if (vFrac > uDrawn) discard;
          float across = 1.0 - smoothstep(0.0, 1.0, abs(vSide)); // soft edges, bright centre line
          float core = exp(-vSide * vSide * 18.0);
          // Brightest just behind the planet, fading round the orbit.
          float trail = 0.22 + 0.78 * pow(1.0 - vFrac, 1.6);
          // Atmospheric-perspective style depth cue: far parts dimmer.
          float depth = clamp(1.6 - vDepth / 18.0, 0.35, 1.0);
          float a = (0.35 * across + core) * trail * depth * uOpacity;
          gl_FragColor = vec4(uColor * (0.8 + 0.6 * core), a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
  }

  /** @param {number} drawn 0..1 of the circle traced; @param {number} opacity */
  update(drawn, opacity) {
    this.material.uniforms.uDrawn.value = drawn;
    this.material.uniforms.uOpacity.value = opacity;
    this.mesh.visible = drawn > 0 && opacity > 0.001;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
