/**
 * scenes/epochs/AtomEffects.js
 * ------------------------------------------------------------------
 * Extra physics visuals for the Formation of Atoms epoch:
 *
 *   ElectronHaze  - each atom's electron as a shimmering probability
 *                   cloud: thousands of faint specks, densest near the
 *                   nucleus and thinning outward (the 1s orbital's
 *                   r^2 e^(-2r/a) shape; lithium adds a wider 2s shell).
 *   BurstField    - short-lived sparks, driven by epoch progress so they
 *                   scrub with the timeline:
 *                     fusion spark  - when protons and neutrons lock into
 *                                     a nucleus (~3 minutes)
 *                     capture photon - when an electron settles into an
 *                                     atom it gives off light: a flash
 *                                     plus a photon flying away
 *   FirstLight    - after the fog clears at ~380,000 yr, light streams
 *                   freely in straight lines (what we see today as the
 *                   cosmic microwave background).
 *
 * All animation is in the vertex shader or a light CPU pass over a few
 * hundred points.
 */
import * as THREE from 'three';
import { SURREAL_TIME, surrealPoints } from '../../utils/surreal.js';

const MAX_ATOMS = 8;

// --- electron haze ---------------------------------------------------

const HAZE_VERTEX = /* glsl */ `
  attribute vec3 aDir;
  attribute float aR;
  attribute float aAtom;
  attribute float aSeed;
  uniform vec3 uCenter[${MAX_ATOMS}];
  uniform float uAlpha[${MAX_ATOMS}];
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  varying float vAlpha;
  varying float vR;
  void main() {
    int i = int(aAtom + 0.5);
    // Each speck drifts on its own slow path; together they "boil",
    // like a probability cloud rather than a solid ball.
    float a = uTime * (0.25 + 0.6 * aSeed) + aSeed * 40.0;
    vec3 wob = vec3(sin(a), sin(a * 1.3 + 1.7), sin(a * 0.8 + 3.1)) * 0.22;
    vec3 d = normalize(aDir + wob);
    float r = aR * (1.0 + 0.1 * sin(uTime * 2.0 + aSeed * 30.0));
    vec3 p = uCenter[i] + d * r;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = min(uSize * uScale / -mv.z, uScale * 0.012); // fine grain even close up
    // Twinkle: a speck is "seen" only now and then.
    float tw = 0.5 + 0.5 * sin(uTime * (3.0 + 5.0 * aSeed) + aSeed * 90.0);
    vAlpha = uAlpha[i] * (0.35 + 0.65 * tw);
    vR = aR;
    gl_Position = projectionMatrix * mv;
  }
`;

const HAZE_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying float vR;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = exp(-r * r * 4.0) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(vec3(0.75, 0.9, 1.0), vec3(0.3, 0.6, 1.0), clamp(vR * 2.0, 0.0, 1.0)), a);
    #include <colorspace_fragment>
  }
`;

/** Radius sample for a hydrogen-like 1s orbital: Gamma(3) with scale a/2. */
function sample1s(rand, a) {
  return (-a / 2) * Math.log(Math.max(1e-6, rand() * rand() * rand()));
}

export class ElectronHaze {
  /**
   * @param {Array<{position:{x,y,z}, electrons:Array}>} atoms
   * @param {() => number} rand
   * @param {number} perElectron specks per electron
   * @param {number} bohr cloud scale (world units)
   */
  constructor(atoms, rand, perElectron, bohr) {
    const specs = [];
    atoms.forEach((atom, i) => {
      const n = atom.electrons.length;
      for (let e = 0; e < n; e++) {
        // Two electrons share the tight 1s shell; a third sits in the wider 2s.
        const shell2 = e >= 2;
        for (let k = 0; k < perElectron; k++) {
          let r = sample1s(rand, shell2 ? bohr * 2.2 : bohr * (atom.protons > 1 ? 0.75 : 1));
          r = Math.min(r, bohr * (shell2 ? 7 : 4));
          specs.push([i, r]);
        }
      }
    });
    const count = specs.length;
    const dir = new Float32Array(count * 3);
    const R = new Float32Array(count);
    const atom = new Float32Array(count);
    const seed = new Float32Array(count);
    specs.forEach(([i, r], k) => {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      dir[k * 3] = s * Math.cos(phi);
      dir[k * 3 + 1] = u;
      dir[k * 3 + 2] = s * Math.sin(phi);
      R[k] = r;
      atom[k] = i;
      seed[k] = rand();
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(dir, 3)); // bounds only
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aR', new THREE.BufferAttribute(R, 1));
    g.setAttribute('aAtom', new THREE.BufferAttribute(atom, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this._centers = Array.from({ length: MAX_ATOMS }, () => new THREE.Vector3());
    this._alpha = new Array(MAX_ATOMS).fill(0);
    atoms.forEach((a, i) => this._centers[i].set(a.position.x, a.position.y, a.position.z));
    this.material = new THREE.ShaderMaterial({
      vertexShader: HAZE_VERTEX,
      fragmentShader: HAZE_FRAGMENT,
      uniforms: {
        uCenter: { value: this._centers },
        uAlpha: { value: this._alpha },
        uTime: SURREAL_TIME,
        uScale: { value: 500 },
        uSize: { value: 0.011 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
  }

  set(i, alpha) {
    this._alpha[i] = alpha;
  }

  setCenter(i, v) {
    this._centers[i].copy(v);
  }

  commit(viewportHeight) {
    this.material.uniforms.uScale.value = viewportHeight * 0.5;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

// --- bursts (fusion sparks, capture photons) -------------------------

export class BurstField {
  /**
   * @param {number} maxSprites
   */
  constructor(maxSprites) {
    this._n = maxSprites;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxSprites * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxSprites * 3), 3));
    const m = new THREE.PointsMaterial({ size: 0.32, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }); // light flashes show through the nucleus
    surrealPoints(m, 'spark', { pulse: 0.15, maxSize: 90 });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this._k = 0;
  }

  begin() {
    this._k = 0;
  }

  /** Add one sprite this frame. Brightness is baked into the colour (additive). */
  add(x, y, z, color, brightness) {
    if (this._k >= this._n || brightness <= 0.002) return;
    const a = this.points.geometry.attributes;
    a.position.setXYZ(this._k, x, y, z);
    a.color.setXYZ(this._k, color.r * brightness, color.g * brightness, color.b * brightness);
    this._k++;
  }

  end() {
    const a = this.points.geometry.attributes;
    for (let k = this._k; k < this._n; k++) a.color.setXYZ(k, 0, 0, 0);
    a.position.needsUpdate = true;
    a.color.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

// --- first light -------------------------------------------------------

export class FirstLight {
  /**
   * @param {{minX,maxX,halfY,halfZ}} box region the photons cross
   * @param {() => number} rand
   * @param {number} count
   */
  constructor(box, rand, count) {
    this._box = box;
    this._count = count;
    this._start = new Float32Array(count * 3);
    this._dir = new Float32Array(count * 3);
    this._phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this._start[i * 3] = box.minX + rand() * (box.maxX - box.minX);
      this._start[i * 3 + 1] = (rand() * 2 - 1) * box.halfY;
      this._start[i * 3 + 2] = (rand() * 2 - 1) * box.halfZ;
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      this._dir[i * 3] = s * Math.cos(phi);
      this._dir[i * 3 + 1] = u * 0.6;
      this._dir[i * 3 + 2] = s * Math.sin(phi);
      this._phase[i] = rand();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const m = new THREE.PointsMaterial({ size: 0.13, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    surrealPoints(m, 'spark', { pulse: 0.2, maxSize: 48 });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this._color = new THREE.Color('#ffc48a');
  }

  /**
   * @param {number} strength 0..1 how free the light is (fog cleared)
   * @param {number} time seconds
   */
  update(strength, time) {
    const pos = this.points.geometry.attributes.position;
    const col = this.points.geometry.attributes.color;
    const span = 6; // distance a photon travels before it loops
    for (let i = 0; i < this._count; i++) {
      // Straight, unhindered paths: light no longer bounces off electrons.
      const f = (this._phase[i] + time * 0.12) % 1;
      const d = f * span;
      pos.setXYZ(i,
        this._start[i * 3] + this._dir[i * 3] * d,
        this._start[i * 3 + 1] + this._dir[i * 3 + 1] * d,
        this._start[i * 3 + 2] + this._dir[i * 3 + 2] * d);
      const b = strength * Math.sin(Math.PI * f) * 0.95;
      col.setXYZ(i, this._color.r * b, this._color.g * b, this._color.b * b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.points.visible = strength > 0.001;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
