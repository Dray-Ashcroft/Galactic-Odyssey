/**
 * scenes/epochs/ImpactBursts.js
 * ------------------------------------------------------------------
 * Planetesimal collisions for the final epoch: each impact is a bright
 * flash plus a spray of hot debris that streaks outward, cools from
 * yellow-white to dull red, and is then pulled in by gravity onto the
 * growing planet - "explode, then move and form planets".
 *
 * Sprites come from the explosion GLB's effect atlas (its flare and
 * light-streak cells; the cartoon star cells are not used). If the GLB
 * is not loaded yet, a soft procedural glow is drawn instead.
 *
 * One instanced draw call. The CPU writes each sprite's position,
 * velocity, size, alpha and heat into instance buffers every frame
 * (a few hundred sprites); the vertex shader turns debris into streaks
 * pointing back along their motion.
 */
import * as THREE from 'three';

// Atlas cells (texture space, flipY = false as GLTFLoader sets it).
const FLARE_CELL = [130 / 512, 270 / 512, 112 / 512]; // centre u, centre v, half size
const STREAK_CELL = [0.0, 400 / 512, 250 / 512, 470 / 512]; // u0, v0, u1, v1 (bright end at u0)
const FRAGMENTS_PER_IMPACT = 12;

const VERTEX = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aVel;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aHeat;
  attribute float aKind; // 0 flash, 1 debris
  varying vec2 vUv;
  varying vec2 vLocal;
  varying float vAlpha;
  varying float vHeat;
  varying float vKind;
  void main() {
    vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
    vec2 local = (uv - 0.5) * 2.0;
    if (aKind < 0.5) {
      mv.xy += local * aSize;
    } else {
      vec2 v = (modelViewMatrix * vec4(aVel, 0.0)).xy;
      float sp = length(v);
      vec2 dir = sp > 1e-4 ? v / sp : vec2(1.0, 0.0);
      vec2 perp = vec2(-dir.y, dir.x);
      float tail = min(sp * 0.16, 1.2);
      float along = local.x > 0.0 ? aSize : -(aSize + tail);
      mv.xy += dir * along + perp * local.y * aSize * 0.45;
    }
    vUv = uv;
    vLocal = local;
    vAlpha = aAlpha;
    vHeat = aHeat;
    vKind = aKind;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uFlare;
  uniform vec4 uStreak;
  varying vec2 vUv;
  varying vec2 vLocal;
  varying float vAlpha;
  varying float vHeat;
  varying float vKind;
  void main() {
    vec3 c;
    float a;
    if (uHasMap > 0.5) {
      vec2 st;
      if (vKind < 0.5) st = uFlare.xy + vLocal * uFlare.z;
      else st = vec2(mix(uStreak.z, uStreak.x, vUv.x), mix(uStreak.y, uStreak.w, vUv.y)); // head (uv.x = 1) = bright end
      vec3 t = texture2D(uMap, st).rgb;
      a = max(t.r, max(t.g, t.b));
      c = t / max(a, 1e-3);
    } else {
      float r = length(vLocal);
      a = exp(-r * r * 4.0);
      c = vec3(1.0, 0.8, 0.5);
    }
    // Hot = white-gold, cooling debris = dull red.
    vec3 tint = mix(vec3(0.9, 0.3, 0.12), vec3(1.15, 1.0, 0.85), vHeat);
    a *= vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(c * tint, a);
    #include <colorspace_fragment>
  }
`;

const easeOut = (t) => 1 - (1 - t) ** 3;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class ImpactBursts {
  /**
   * @param {number} impacts number of planetesimals that can explode
   * @param {() => number} rand seeded random
   */
  constructor(impacts, rand) {
    const n = impacts * (1 + FRAGMENTS_PER_IMPACT);
    this._n = n;
    this._impacts = impacts;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this._a = { aPos: attr(3), aVel: attr(3), aSize: attr(1), aAlpha: attr(1), aHeat: attr(1), aKind: attr(1) };
    for (const [k, v] of Object.entries(this._a)) g.setAttribute(k, v);
    g.instanceCount = n;
    for (let i = 0; i < impacts; i++) this._a.aKind.array[i] = 0;
    for (let i = impacts; i < n; i++) this._a.aKind.array[i] = 1;

    // Fixed random spray per impact.
    this._dirs = [];
    for (let i = 0; i < impacts * FRAGMENTS_PER_IMPACT; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const speed = 0.35 + rand() * 0.55;
      this._dirs.push(new THREE.Vector3(s * Math.cos(phi) * speed, u * speed * 0.5, s * Math.sin(phi) * speed));
    }

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uFlare: { value: new THREE.Vector3(...FLARE_CELL) },
        uStreak: { value: new THREE.Vector4(...STREAK_CELL) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this._p = new THREE.Vector3();
    this._q = new THREE.Vector3();
  }

  setAtlas(map) {
    this.material.uniforms.uMap.value = map;
    this.material.uniforms.uHasMap.value = map ? 1 : 0;
  }

  /** Debris position at life fraction e: spray out, then fall onto the target. */
  _debris(out, origin, dir, target, e) {
    out.copy(dir).multiplyScalar(easeOut(Math.min(1, e / 0.45))).add(origin);
    const pull = smooth(0.3, 1, e);
    if (target) out.lerp(target, pull * pull);
    return out;
  }

  /**
   * @param {number} i impact index
   * @param {THREE.Vector3} origin where the planetesimal broke up
   * @param {THREE.Vector3|null} target where its matter ends up (growing planet)
   * @param {number} e 0..1 life of this impact (<= 0 or >= 1: hidden)
   */
  set(i, origin, target, e) {
    const A = this._a;
    const live = e > 0 && e < 1;
    // Flash: blooms fast, fades by mid-life.
    A.aPos.array.set([origin.x, origin.y, origin.z], i * 3);
    A.aSize.array[i] = 0.12 + 0.42 * easeOut(Math.min(1, e / 0.35));
    A.aAlpha.array[i] = live ? 0.8 * Math.min(1, e / 0.04) * (1 - smooth(0.05, 0.4, e)) : 0;
    A.aHeat.array[i] = 1;
    for (let j = 0; j < FRAGMENTS_PER_IMPACT; j++) {
      const k = this._impacts + i * FRAGMENTS_PER_IMPACT + j;
      const dir = this._dirs[i * FRAGMENTS_PER_IMPACT + j];
      this._debris(this._p, origin, dir, target, e);
      this._debris(this._q, origin, dir, target, Math.max(0, e - 0.02));
      A.aPos.array.set([this._p.x, this._p.y, this._p.z], k * 3);
      // Velocity per unit life, scaled to "world units per ~second".
      A.aVel.array.set([(this._p.x - this._q.x) * 20, (this._p.y - this._q.y) * 20, (this._p.z - this._q.z) * 20], k * 3);
      A.aSize.array[k] = 0.05 + 0.03 * (1 - e);
      A.aAlpha.array[k] = live ? Math.min(1, e / 0.03) * (1 - smooth(0.85, 1, e)) * 0.9 : 0;
      A.aHeat.array[k] = 1 - smooth(0, 0.6, e);
    }
  }

  commit() {
    for (const a of Object.values(this._a)) a.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
