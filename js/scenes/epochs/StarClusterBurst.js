/**
 * scenes/epochs/StarClusterBurst.js
 * ------------------------------------------------------------------
 * Interactive star life-cycle for the First Stars epoch, built from a
 * GLB star cluster (~22,500 stars in red, yellow and blue groups).
 *
 * The stars are treated as matter that is either:
 *   cloud       - spread out gas/debris, gently drifting
 *   condensing  - gravity pulls it into a few clumps; it starts slow and
 *                 speeds up near the centre (ease-in), each particle
 *                 leaving a faint light trail behind it
 *   star        - a clump has ignited: one bright star (the members dim
 *                 to a faint halo so it never stacks into a white blob)
 *   exploding   - a supernova: a flash, then the star's matter flies
 *                 back out (ease-out), trails pointing back at the star
 *
 * Science in the story: the debris of a big first star does not fall
 * back into ONE star. It spreads, gets mixed with heavier elements and
 * later collapses into SEVERAL smaller second-generation stars. So:
 *   cloud --condense--> 3-4 stars, star --explode--> cloud.
 *
 * Every particle carries a from/to position and a group id. Each group
 * has one progress value on the GPU (uT[g]), so a whole clump moves in
 * one draw call per colour; buffers are only rewritten on a state change
 * (a tap or an autoplay step), never per frame.
 *
 * Trails: the sprite is stretched along its screen-space velocity and
 * the back part fades out, so motion reads as a streak of light.
 *
 * MODEL: "Star Cluster - 15k stars model" by SebastianSosnowski,
 * CC BY 4.0, reduced offline to one point (centre + size) per star.
 * A stylised illustration, not a dynamical simulation.
 */
import * as THREE from 'three';
import { clamp } from '../../utils/mathUtils.js';
import { surrealPoints, NOISE_GLSL } from '../../utils/surreal.js';
import { ImpactBursts } from './ImpactBursts.js';
import { BlastShards } from './BlastShards.js';

const MAX_GROUPS = 12;
const STAR_WORLD_SIZE = 0.05; // median star half-size in world units
const STAR_WORLD_SIZE_NARROW = 0.065;
const MAX_SIZE_RATIO = 2.5;
const CLOUD_SCALE = 0.85; // the starting gas cloud, relative to the fitted radius
const CONDENSE_SEC = 3.4; // real seconds: slow start, fast finish
const EXPLODE_SEC = 1.7;
const CLUMP_TIGHTNESS = 0.07; // a formed star keeps 7% of its cloud's spread (a faint halo)
const DEBRIS_SPREAD = 1.1;
const MAX_DEBRIS_RADIUS = 4.6;
const TRAIL_SEC = 0.32; // trail length = distance covered in this much time
const TAP_STAR_NDC = 0.16;
const TAP_CLOUD_NDC = 0.32;
const FIRST_STAR_TINT = new THREE.Color('#bcd2ff'); // huge, hot, blue-white
const DAUGHTER_TINT = new THREE.Color('#ffe2b8'); // smaller, cooler second generation

const VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aTo;
  attribute float aGroup;
  attribute float aSize;
  attribute float aRand;
  uniform float uT[${MAX_GROUPS}];
  uniform float uMode[${MAX_GROUPS}];
  uniform float uAlpha[${MAX_GROUPS}];
  uniform float uRate[${MAX_GROUPS}];
  uniform vec3 uCenter[${MAX_GROUPS}];
  uniform float uDebris[${MAX_GROUPS}];
  uniform float uHeat[${MAX_GROUPS}];
  uniform float uReveal;
  uniform float uSizeMul;
  uniform float uTime;
  uniform float uTrail;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vL;
  varying float vDebris;
  varying float vHeat;
  varying float vSeed;
  void main() {
    int g = int(aGroup + 0.5);
    float t = clamp(uT[g], 0.0, 1.0);
    float e;
    float de;
    if (uMode[g] < 0.5) { e = t * t * t; de = 3.0 * t * t; }          // gravity: accelerates inward
    else { float u = 1.0 - t; e = 1.0 - u * u * u; de = 3.0 * u * u; } // blast: fast, then slows
    vec3 travel = aTo - aFrom;
    vec3 p = aFrom + travel * e;
    p += 0.035 * vec3(sin(uTime * 0.7 + aRand * 40.0), sin(uTime * 0.6 + aRand * 57.0), sin(uTime * 0.8 + aRand * 23.0));

    float k = clamp((uReveal - aRand) / 0.05, 0.0, 1.0);
    float twinkle = 0.85 + 0.15 * sin(uTime * 3.0 + aRand * 80.0);
    float size = aSize * uSizeMul * k * twinkle;
    vDebris = uDebris[g];
    vHeat = uHeat[g];
    vSeed = aRand;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);

    // Motion streak: stretch the sprite backwards along its velocity.
    vec2 vel = (modelViewMatrix * vec4(travel, 0.0)).xy * de * uRate[g];
    float speed = length(vel);
    float tail = min(speed * uTrail, 2.2);
    vec2 dir = speed > 1e-4 ? vel / speed : vec2(1.0, 0.0);
    vec2 perp = vec2(-dir.y, dir.x);
    vec2 local = (uv - 0.5) * 2.0;
    float along = local.x < 0.0 ? -(size + tail) : size;
    mv.xy += dir * along + perp * local.y * size;

    vUv = uv;
    vL = tail / max(size, 1e-4);
    // Thin the dense middle of each cloud so it resolves into points
    // instead of stacking into a white blob under bloom.
    float core = smoothstep(0.0, 3.0, length(p - uCenter[g]));
    vAlpha = k * uAlpha[g] * mix(0.05, 1.0, core * core);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uAtlas;
  uniform float uHasAtlas;
  uniform vec4 uStreak;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying float vAlpha;
  varying float vL;
  varying float vDebris;
  varying float vHeat;
  varying float vSeed;
  ${NOISE_GLSL}
  void main() {
    float y = (vUv.y - 0.5) * 2.0;
    float along = mix(-(1.0 + vL), 1.0, vUv.x); // head-size units, head centre at 0
    float head = along > -1.0 ? texture2D(uMap, vec2(along, y) * 0.5 + 0.5).r : 0.0;
    vec3 col = uColor;
    if (vDebris > 0.5) {
      // Blast gas: crisp points, white-hot at first, cooling to dusky orange.
      col = mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 0.95, 0.88), clamp(vHeat * 1.3, 0.0, 1.0));
    }
    float tail = 0.0;
    if (vL > 0.05 && along < 0.0) {
      float f = clamp(-along / (1.0 + vL), 0.0, 1.0); // 0 at the head, 1 at the tail end
      if (uHasAtlas > 0.5 && vDebris > 0.5) {
        // Light streak cell from the explosion GLB's effect atlas.
        vec2 st = vec2(mix(uStreak.x, uStreak.z, f), mix(uStreak.y, uStreak.w, y * 0.5 + 0.5));
        vec3 s = texture2D(uAtlas, st).rgb;
        tail = max(s.r, max(s.g, s.b)) * 0.7;
      } else {
        tail = pow(1.0 - f, 1.6) * exp(-y * y * 10.0) * 0.45;
      }
    }
    float a = max(head, tail) * uOpacity * vAlpha;
    if (a < 0.002) discard;
    gl_FragColor = vec4(mix(col, vec3(1.0), head * head * 0.45 * (1.0 - vDebris)), a);
    #include <colorspace_fragment>
  }
`;

function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  // Crisp: a tight bright point with a short halo (a soft wide falloff
  // read as blur once thousands overlap).
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.1, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class StarClusterBurst {
  /**
   * @param {{scene: THREE.Object3D}} model  from loadModel()
   * @param {number} radius  world radius of the fitted cluster
   * @param {boolean} narrow
   */
  constructor(model, radius, narrow) {
    this.group = new THREE.Group();
    this._materials = [];
    this._geometries = [];
    this._meshes = []; // { from, to, grp, n, geometry }
    this._clock = 0;
    this._reveal = 0;
    let seed = 1234567;
    this._rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    // --- read the GLB: one point per star, in colour groups ---------------
    model.scene.updateMatrixWorld(true);
    const groups = [];
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    model.scene.traverse((obj) => {
      if (!obj.isPoints) return;
      const pos = obj.geometry.attributes.position;
      const size = obj.geometry.attributes._size;
      const s = obj.matrixWorld.getMaxScaleOnAxis();
      const centers = new Float32Array(pos.count * 3);
      const sizes = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        box.expandByPoint(v);
        centers[i * 3] = v.x;
        centers[i * 3 + 1] = v.y;
        centers[i * 3 + 2] = v.z;
        sizes[i] = (size ? size.getX(i) : 0.01) * s;
      }
      groups.push({ centers, sizes, color: obj.material.color.clone() });
    });

    const center = box.getCenter(new THREE.Vector3());
    const extent = box.getSize(new THREE.Vector3());
    const fit = radius / (Math.max(extent.x, extent.y, extent.z) / 2 || 1);
    const allSizes = [];
    for (const g of groups) {
      for (let i = 0; i < g.sizes.length; i++) {
        g.centers[i * 3] = (g.centers[i * 3] - center.x) * fit * CLOUD_SCALE;
        g.centers[i * 3 + 1] = (g.centers[i * 3 + 1] - center.y) * fit * CLOUD_SCALE;
        g.centers[i * 3 + 2] = (g.centers[i * 3 + 2] - center.z) * fit * CLOUD_SCALE;
        g.sizes[i] *= fit;
        if (i % 50 === 0) allSizes.push(g.sizes[i]);
      }
    }
    allSizes.sort((a, b) => a - b);
    const median = allSizes[Math.floor(allSizes.length / 2)] || 1;
    for (const g of groups) for (let i = 0; i < g.sizes.length; i++) g.sizes[i] = Math.min(g.sizes[i], median * MAX_SIZE_RATIO);
    this._glow = createGlowTexture();
    const sizeMul = (narrow ? STAR_WORLD_SIZE_NARROW : STAR_WORLD_SIZE) / median;

    // Shared per-group uniforms (same array objects in every material).
    this._uT = { value: new Array(MAX_GROUPS).fill(1) };
    this._uMode = { value: new Array(MAX_GROUPS).fill(0) };
    this._uAlpha = { value: new Array(MAX_GROUPS).fill(1) };
    this._uRate = { value: new Array(MAX_GROUPS).fill(0) };
    this._uCenter = { value: Array.from({ length: MAX_GROUPS }, () => new THREE.Vector3()) };
    this._uDebris = { value: new Array(MAX_GROUPS).fill(0) };
    this._uHeat = { value: new Array(MAX_GROUPS).fill(0) };
    this._uAtlas = { value: null };
    this._uHasAtlas = { value: 0 };
    this._uReveal = { value: 0 };
    this._uTime = { value: 0 };

    let cloudRadius = 0;
    for (const g of groups) {
      const n = g.sizes.length;
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const from = new THREE.InstancedBufferAttribute(new Float32Array(g.centers), 3);
      const to = new THREE.InstancedBufferAttribute(new Float32Array(g.centers), 3);
      const grp = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); // everything starts in group 0: one cloud
      from.setUsage(THREE.DynamicDrawUsage);
      to.setUsage(THREE.DynamicDrawUsage);
      grp.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aFrom', from);
      geometry.setAttribute('aTo', to);
      geometry.setAttribute('aGroup', grp);
      geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(g.sizes, 1));
      const r = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        // Stars near the centre (densest gas) tend to appear first.
        const d = Math.hypot(g.centers[i * 3], g.centers[i * 3 + 1], g.centers[i * 3 + 2]);
        cloudRadius = Math.max(cloudRadius, d);
        r[i] = clamp(0.65 * this._rand() + 0.35 * (d / radius), 0, 0.999);
      }
      geometry.setAttribute('aRand', new THREE.InstancedBufferAttribute(r, 1));
      geometry.instanceCount = n;

      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uMap: { value: this._glow },
          uColor: { value: g.color },
          uOpacity: { value: 0.17 }, // additive + bloom: low so dense parts stay resolved, not white
          uSizeMul: { value: sizeMul },
          uTrail: { value: TRAIL_SEC },
          uReveal: this._uReveal,
          uTime: this._uTime,
          uT: this._uT,
          uMode: this._uMode,
          uAlpha: this._uAlpha,
          uRate: this._uRate,
          uCenter: this._uCenter,
          uDebris: this._uDebris,
          uHeat: this._uHeat,
          uAtlas: this._uAtlas,
          uHasAtlas: this._uHasAtlas,
          uStreak: { value: new THREE.Vector4(0.0, 400 / 512, 250 / 512, 470 / 512) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this._materials.push(material);
      this._geometries.push(geometry);
      this._meshes.push({ from, to, grp, rand: r, n });
    }

    // Group bookkeeping. Group 0 = the initial gas cloud.
    this._groups = Array.from({ length: MAX_GROUPS }, () => ({
      state: 'free', center: new THREE.Vector3(), radius: 0, t: 1, gen: 0,
    }));
    Object.assign(this._groups[0], { state: 'cloud', radius: cloudRadius * 0.8, gen: 0 });

    this._buildStarGlows();

    // Supernova core: the explosion GLB's flare + light-streak sprites
    // (ImpactBursts), one slot per group, scaled up to stellar size.
    this._blasts = new ImpactBursts(MAX_GROUPS, this._rand);
    this._blasts.mesh.scale.setScalar(narrow ? 2.0 : 1.8);
    this._blastOrigin = new THREE.Vector3();
    this._blastSlots = [null, null, null]; // live rock-debris blasts (BlastShards)
    this.group.add(this._blasts.mesh);
  }

  /** Solid, textured rock debris from assets/models/rocks.glb ("40 Rocks"). */
  setShardModel(model) {
    this._shards = new BlastShards(model, 3, this._rand);
    this.group.add(this._shards.group);
  }

  /** Explosion atlas from assets/models/explosion.glb (flare + streak cells). */
  setAtlas(map) {
    this._uAtlas.value = map;
    this._uHasAtlas.value = map ? 1 : 0;
    this._blasts.setAtlas(map);
  }

  /** One bright sprite per formed star (core flare + churning corona). */
  _buildStarGlows() {
    const make = (size, style) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_GROUPS * 3), 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_GROUPS * 3), 3));
      const material = new THREE.PointsMaterial({
        size, map: this._glow, vertexColors: true, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
      });
      surrealPoints(material, style, { pulse: 0.06 });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      this.group.add(points);
      this._geometries.push(geometry);
      this._materials.push(material);
      return points;
    };
    this._starCores = make(0.9, 'spark');
    this._starCoronas = make(2.4, 'plasma');
    this._tint = new THREE.Color();
  }

  // -------------------------------------------------------------------
  // State changes
  // -------------------------------------------------------------------

  _freeSlots() {
    const out = [];
    this._groups.forEach((g, i) => { if (g.state === 'free') out.push(i); });
    return out;
  }

  _isRevealed(mesh, i) {
    return mesh.rand[i] < this._reveal;
  }

  /** Cloud `g` collapses under gravity into up to `count` new stars. */
  condense(g, count) {
    const cloud = this._groups[g];
    if (cloud.state !== 'cloud') return false;
    const ids = [g, ...this._freeSlots()].slice(0, Math.max(1, count));
    const k = ids.length;

    // Seeds: spread-out member positions (farthest-point sampling).
    const candidates = [];
    for (const m of this._meshes) {
      const to = m.to.array;
      const grp = m.grp.array;
      for (let i = 0; i < m.n; i += 37) {
        if (grp[i] === g && this._isRevealed(m, i)) candidates.push(new THREE.Vector3(to[i * 3], to[i * 3 + 1], to[i * 3 + 2]));
      }
    }
    if (!candidates.length) return false;
    // Seeds stay inside the cloud's denser part so the new stars sit in view.
    const inner = candidates.filter((c) => c.distanceTo(cloud.center) < cloud.radius * 0.6);
    const pool = inner.length >= k ? inner : candidates;
    const seeds = [pool[Math.floor(this._rand() * pool.length)]];
    while (seeds.length < k) {
      let best = null;
      let bestD = -1;
      for (let j = 0; j < 40; j++) {
        const c = pool[Math.floor(this._rand() * pool.length)];
        const d = Math.min(...seeds.map((s) => s.distanceTo(c)));
        if (d > bestD) { bestD = d; best = c; }
      }
      seeds.push(best);
    }

    const radii = new Array(k).fill(0);
    for (const m of this._meshes) {
      const from = m.from.array;
      const to = m.to.array;
      const grp = m.grp.array;
      for (let i = 0; i < m.n; i++) {
        if (grp[i] !== g) continue;
        const x = to[i * 3];
        const y = to[i * 3 + 1];
        const z = to[i * 3 + 2];
        let j = 0;
        let bd = Infinity;
        for (let s = 0; s < k; s++) {
          const d = (seeds[s].x - x) ** 2 + (seeds[s].y - y) ** 2 + (seeds[s].z - z) ** 2;
          if (d < bd) { bd = d; j = s; }
        }
        const sd = seeds[j];
        from[i * 3] = x;
        from[i * 3 + 1] = y;
        from[i * 3 + 2] = z;
        to[i * 3] = sd.x + (x - sd.x) * CLUMP_TIGHTNESS;
        to[i * 3 + 1] = sd.y + (y - sd.y) * CLUMP_TIGHTNESS;
        to[i * 3 + 2] = sd.z + (z - sd.z) * CLUMP_TIGHTNESS;
        grp[i] = ids[j];
        radii[j] = Math.max(radii[j], Math.sqrt(bd));
      }
      m.from.needsUpdate = true;
      m.to.needsUpdate = true;
      m.grp.needsUpdate = true;
    }
    // Rocks from this cloud's supernova fall onto the new stars (coalescence).
    for (const s of this._blastSlots) {
      if (s && s.group === g && !s.coalesce) s.coalesce = { seeds: seeds.map((v) => v.clone()), t: 0, duration: CONDENSE_SEC };
    }
    ids.forEach((id, j) => {
      Object.assign(this._groups[id], { state: 'condensing', t: 0, gen: cloud.gen + 1, radius: radii[j], debris: false });
      this._groups[id].center.copy(seeds[j]);
    });
    return true;
  }

  /** Star `g` goes supernova: its matter is thrown back out as a cloud. */
  explode(g) {
    const star = this._groups[g];
    if (star.state !== 'star') return false;
    const c = star.center;
    let radius = 0;
    for (const m of this._meshes) {
      const from = m.from.array;
      const to = m.to.array;
      const grp = m.grp.array;
      for (let i = 0; i < m.n; i++) {
        if (grp[i] !== g) continue;
        const x = to[i * 3];
        const y = to[i * 3 + 1];
        const z = to[i * 3 + 2];
        // Reverse the collapse (forward, then backward), a bit wider,
        // blended with a random direction so the blast is a round shell
        // rather than the lopsided shape of the region it formed from.
        let dx = ((x - c.x) / CLUMP_TIGHTNESS) * DEBRIS_SPREAD;
        let dy = ((y - c.y) / CLUMP_TIGHTNESS) * DEBRIS_SPREAD;
        let dz = ((z - c.z) / CLUMP_TIGHTNESS) * DEBRIS_SPREAD;
        const back = Math.hypot(dx, dy, dz);
        const u = this._rand() * 2 - 1;
        const phi = this._rand() * Math.PI * 2;
        const sr = Math.sqrt(1 - u * u) * back;
        dx = 0.4 * dx + 0.6 * sr * Math.cos(phi);
        dy = 0.4 * dy + 0.6 * u * back;
        dz = 0.4 * dz + 0.6 * sr * Math.sin(phi);
        const len = Math.hypot(dx, dy, dz);
        if (len > MAX_DEBRIS_RADIUS) {
          const s = MAX_DEBRIS_RADIUS / len;
          dx *= s; dy *= s; dz *= s;
        }
        from[i * 3] = x;
        from[i * 3 + 1] = y;
        from[i * 3 + 2] = z;
        to[i * 3] = c.x + dx;
        to[i * 3 + 1] = c.y + dy;
        to[i * 3 + 2] = c.z + dz;
        radius = Math.max(radius, Math.min(len, MAX_DEBRIS_RADIUS));
      }
      m.from.needsUpdate = true;
      m.to.needsUpdate = true;
    }
    Object.assign(star, { state: 'exploding', t: 0, radius, debris: true });
    // Rock debris: take a free slot (or the oldest).
    let slot = this._blastSlots.findIndex((s) => !s);
    if (slot < 0) slot = this._blastSlots.reduce((best, s, k, all) => (s.age > all[best].age ? k : best), 0);
    this._blastSlots[slot] = { group: g, center: star.center.clone(), age: 0, coalesce: null };
    return true;
  }

  /** Index of the first fully formed star (for the autoplay supernova). */
  firstStar() {
    return this._groups.findIndex((g) => g.state === 'star');
  }

  groupState(g) {
    return this._groups[g].state;
  }

  /**
   * Tap picking in screen space. A tap near a star explodes it; a tap on
   * a debris cloud collapses it into new stars.
   * @returns {boolean} whether the tap did something
   */
  handleTap(ndcX, ndcY, camera) {
    const p = new THREE.Vector3();
    let best = -1;
    let bestScore = Infinity;
    this._groups.forEach((g, i) => {
      if (g.state !== 'star' && g.state !== 'cloud') return;
      p.copy(g.center);
      this.group.localToWorld(p);
      p.project(camera);
      if (p.z > 1) return;
      const d = Math.hypot(p.x - ndcX, p.y - ndcY);
      const limit = g.state === 'star' ? TAP_STAR_NDC : TAP_CLOUD_NDC;
      const score = d / limit; // stars win over the cloud around them
      if (score < 1 && score < bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) return false;
    const g = this._groups[best];
    return g.state === 'star' ? this.explode(best) : this.condense(best, g.gen === 0 ? 4 : 3);
  }

  // -------------------------------------------------------------------
  // Per frame
  // -------------------------------------------------------------------

  /**
   * @param {number} reveal 0..1 fraction of stars that exist (from epoch progress)
   * @param {number} dt real seconds (interactions keep running while paused)
   */
  update(reveal, dt) {
    this._clock += dt;
    this._reveal = reveal;
    this._uReveal.value = reveal;
    this._uTime.value = this._clock;

    const corePos = this._starCores.geometry.attributes.position.array;
    const coreCol = this._starCores.geometry.attributes.color.array;
    const coronaPos = this._starCoronas.geometry.attributes.position.array;
    const coronaCol = this._starCoronas.geometry.attributes.color.array;

    this._groups.forEach((g, i) => {
      let alpha = 1;
      let rate = 0;
      let mode = 0;
      let bright = 0;
      if (g.state === 'condensing') {
        g.t = Math.min(1, g.t + dt / CONDENSE_SEC);
        rate = 1 / CONDENSE_SEC;
        alpha = 1 - 0.97 * smooth(0.75, 1, g.t);
        bright = smooth(0.8, 1, g.t); // ignition
        if (g.t >= 1) g.state = 'star';
      } else if (g.state === 'star') {
        alpha = 0.03; // members fade to a faint halo; the star sprite carries the light
        bright = 1;
      } else if (g.state === 'exploding') {
        g.t = Math.min(1, g.t + dt / EXPLODE_SEC);
        rate = 1 / EXPLODE_SEC;
        mode = 1;
        alpha = 0.03 + 0.97 * smooth(0.1, 0.5, g.t); // debris brightens as it spreads out
        // Supernova: a brief flash brighter than the star, then gone.
        bright = g.t < 0.06 ? 1 + 0.3 * (g.t / 0.06) : 1.3 * (1 - smooth(0.06, 0.35, g.t));
        if (g.t >= 1) g.state = 'cloud';
      }
      this._uT.value[i] = g.state === 'cloud' || g.state === 'free' ? 1 : g.t;
      this._uMode.value[i] = mode;
      this._uAlpha.value[i] = alpha;
      this._uRate.value[i] = rate;
      this._uCenter.value[i].copy(g.center);
      // Ejecta look while exploding and as a remnant cloud; it cools from
      // white-hot to element colours as it spreads.
      const isDebris = g.debris && (g.state === 'exploding' || g.state === 'cloud');
      this._uDebris.value[i] = isDebris ? 1 : 0;
      if (isDebris) this._uAlpha.value[i] *= 0.5; // gas stays secondary: the rocks carry the blast
      this._uHeat.value[i] = g.state === 'exploding' ? 1 - smooth(0.05, 0.8, g.t) : 0;
      // Core flash and streaks (scaled group space: divide by the mesh scale).
      const blastE = g.state === 'exploding' ? g.t * 1.6 : 0;
      this._blastOrigin.copy(g.center).divideScalar(this._blasts.mesh.scale.x);
      this._blasts.set(i, this._blastOrigin, null, blastE > 0 && blastE < 1 ? blastE : 0);

      // Star sprite: blue-white first stars, warmer daughters. Kept
      // moderate - bloom does the rest - so stars never wash out.
      this._tint.copy(g.gen <= 1 ? FIRST_STAR_TINT : DAUGHTER_TINT).multiplyScalar(0.55 * bright * (g.gen <= 1 ? 1 : 0.8));
      for (const [pos, col, k] of [[corePos, coreCol, 1], [coronaPos, coronaCol, 0.35]]) {
        pos[i * 3] = g.center.x;
        pos[i * 3 + 1] = g.center.y;
        pos[i * 3 + 2] = g.center.z;
        col[i * 3] = this._tint.r * k;
        col[i * 3 + 1] = this._tint.g * k;
        col[i * 3 + 2] = this._tint.b * k;
      }
    });
    for (const pts of [this._starCores, this._starCoronas]) {
      pts.geometry.attributes.position.needsUpdate = true;
      pts.geometry.attributes.color.needsUpdate = true;
    }
    this._blasts.commit();
    for (const s of this._blastSlots) if (s) s.age += dt;
    if (this._shards) {
      const done = this._shards.update(this._blastSlots, dt);
      done.forEach((d, k) => { if (d) this._blastSlots[k] = null; }); // absorbed into the new stars
    }
  }

  dispose() {
    for (const g of this._geometries) g.dispose();
    for (const m of this._materials) m.dispose();
    this._glow.dispose();
    this._blasts.dispose();
    this._shards?.dispose();
  }
}
