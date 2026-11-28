/**
 * scenes/epochs/PlanetesimalGrowth.js
 * ------------------------------------------------------------------
 * Dust grains in the disk clumping into planetesimals (epoch 11).
 *
 * Each planetesimal-to-be is a point on a Kepler orbit (inner ones
 * orbit faster). Around it, a swarm of dust grains drifts, then
 * spirals in and sticks together - the grains fade into the solid
 * body (planetesimal GLB) that grows in their place. Growth is fastest
 * close to the Sun, and the inner bodies glow hot and molten.
 *
 * Grains: one THREE.Points draw call; each grain knows its body index
 * and offset, and the body positions / gather fractions are uniform
 * arrays, so only ~40 values change per frame on the CPU.
 * A stylised illustration of "dust -> clumps -> planetesimals".
 */
import * as THREE from 'three';
import { SURREAL_TIME, surrealPoints } from '../../utils/surreal.js';

export const MAX_BODIES = 40;

const VERTEX = /* glsl */ `
  attribute float aBody;
  attribute vec3 aOff;
  attribute float aSeed;
  uniform vec3 uBody[${MAX_BODIES}];
  uniform float uGather[${MAX_BODIES}];
  uniform float uTime;
  uniform float uSize;
  uniform float uScale;
  uniform float uInner;
  uniform float uOuter;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    int i = int(aBody + 0.5);
    float g = uGather[i];
    vec3 c = uBody[i];
    // Swirl round the clump, winding tighter as the grains pull in.
    float ang = uTime * (0.3 + 0.5 * aSeed) + g * 5.0;
    float cs = cos(ang);
    float sn = sin(ang);
    vec3 off = vec3(cs * aOff.x - sn * aOff.z, aOff.y * (1.0 - 0.7 * g), sn * aOff.x + cs * aOff.z);
    float pull = g * g * (3.0 - 2.0 * g);
    vec3 p = c + off * (1.0 - 0.96 * pull);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (0.6 + 0.8 * fract(aSeed * 7.7)) * uScale / -mv.z;
    vAlpha = (0.35 + 0.65 * smoothstep(0.0, 0.3, g)) * (1.0 - smoothstep(0.8, 1.0, g));
    vHeat = 1.0 - smoothstep(uInner, uOuter * 0.6, length(c.xz));
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = exp(-r * r * 4.0) * vAlpha * uOpacity;
    vec3 dust = vec3(0.95, 0.85, 0.7);    // sunlit rock and ice dust
    vec3 hot = vec3(1.0, 0.55, 0.25);     // close to the young Sun: glowing hot
    gl_FragColor = vec4(mix(dust, hot, vHeat * 0.8), a);
    #include <colorspace_fragment>
  }
`;

export class PlanetesimalGrowth {
  /**
   * @param {object} o
   * @param {Array<{radius:number}>} o.bodies body orbits (radius used for heat)
   * @param {() => number} o.rand
   * @param {number} o.grainsPerBody
   * @param {number} o.inner
   * @param {number} o.outer
   */
  constructor({ bodies, rand, grainsPerBody, inner, outer }) {
    const n = bodies.length * grainsPerBody;
    const body = new Float32Array(n);
    const off = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    let k = 0;
    bodies.forEach((b, i) => {
      const spread = 0.35 + 0.12 * b.radius; // swarms are wider further out
      for (let j = 0; j < grainsPerBody; j++, k++) {
        body[k] = i;
        const r = spread * Math.sqrt(rand());
        const phi = rand() * Math.PI * 2;
        off[k * 3] = Math.cos(phi) * r;
        off[k * 3 + 1] = (rand() - 0.5) * 0.12;
        off[k * 3 + 2] = Math.sin(phi) * r * 1.6; // stretched along the orbit
        seed[k] = rand();
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(off, 3)); // bounds only
    g.setAttribute('aBody', new THREE.BufferAttribute(body, 1));
    g.setAttribute('aOff', new THREE.BufferAttribute(off, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this._bodyPos = Array.from({ length: MAX_BODIES }, () => new THREE.Vector3());
    this._gather = new Array(MAX_BODIES).fill(0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uBody: { value: this._bodyPos },
        uGather: { value: this._gather },
        uTime: SURREAL_TIME,
        uSize: { value: 0.1 },
        uScale: { value: 500 },
        uOpacity: { value: 1.25 },
        uInner: { value: inner },
        uOuter: { value: outer },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;

    // Molten glow around the hot inner bodies.
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bodies.length * 3), 3));
    gg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bodies.length * 3), 3));
    const gm = new THREE.PointsMaterial({ size: 0.55, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    surrealPoints(gm, 'plasma', { pulse: 0.1 });
    this.glow = new THREE.Points(gg, gm);
    this.glow.frustumCulled = false;
    this._inner = inner;
    this._outer = outer;
  }

  /**
   * @param {number} i body index
   * @param {THREE.Vector3} pos body position (local)
   * @param {number} gather 0..1
   * @param {number} solid 0..1 how formed the solid body is (for the glow)
   */
  setBody(i, pos, gather, solid) {
    this._bodyPos[i].copy(pos);
    this._gather[i] = gather;
    const heat = Math.max(0, 1 - (Math.hypot(pos.x, pos.z) - this._inner) / ((this._outer - this._inner) * 0.55));
    const k = heat * heat * solid * 0.8;
    const a = this.glow.geometry.attributes;
    a.position.setXYZ(i, pos.x, pos.y, pos.z);
    a.color.setXYZ(i, 1.0 * k, 0.45 * k, 0.15 * k);
  }

  commit(viewportHeight) {
    this.material.uniforms.uScale.value = viewportHeight * 0.5;
    this.glow.geometry.attributes.position.needsUpdate = true;
    this.glow.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
    this.glow.geometry.dispose();
    this.glow.material.dispose();
  }
}
