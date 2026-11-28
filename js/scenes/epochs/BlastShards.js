/**
 * scenes/epochs/BlastShards.js
 * ------------------------------------------------------------------
 * Solid, textured debris for the First Stars supernovae, built from the
 * "40 Rocks" GLB (FifthElement, CC BY 4.0): each of the 40 rock shapes
 * keeps its own photographed rock texture, tinted reddish, yellowish or
 * cream, tumbling and lit by the blast.
 *
 *   explode  - rocks burst out from the star, glowing hot, then cool
 *   coalesce - when the remnant cloud collapses into new stars, each rock
 *              falls (slow, then faster - gravity) onto the nearest new
 *              star and is absorbed, flaring as it hits
 *
 * (Science note: a real supernova throws out gas that later condenses
 * into dust grains; rocks this size are an artistic stand-in so the
 * "matter flies out, then gathers again" story reads on a classroom
 * screen.)
 *
 * One InstancedMesh per rock shape (40 small draw calls); the CPU writes
 * a few hundred matrices a frame only while a blast is live.
 */
import * as THREE from 'three';

export const SHARDS_PER_BLAST = 72;
const HOT = new THREE.Color('#ff7a2a');
const TINTS = ['#e89a7c', '#d9744f', '#f0cf86', '#e8b866', '#f3e6cc', '#e9dcc0'].map((c) => new THREE.Color(c));

export class BlastShards {
  /**
   * @param {{scene: THREE.Object3D}} model rocks.glb (40 meshes, unit-sized, centred)
   * @param {number} maxBlasts concurrent explosions
   * @param {() => number} rand
   */
  constructor(model, maxBlasts, rand) {
    this.group = new THREE.Group();
    this._n = maxBlasts * SHARDS_PER_BLAST;
    const shapes = [];
    model.scene.traverse((o) => { if (o.isMesh) shapes.push(o); });
    this._material = shapes[0].material.clone();
    this._material.emissive = new THREE.Color(0, 0, 0);
    const perShape = Math.ceil(this._n / shapes.length);
    this._meshes = shapes.map((s) => {
      const mesh = new THREE.InstancedMesh(s.geometry, this._material, perShape);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Hide every instance until a blast places it (unused instances would
      // otherwise sit at the origin as one big rock).
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let k = 0; k < perShape; k++) mesh.setMatrixAt(k, zero);
      this.group.add(mesh);
      return mesh;
    });

    // Fixed per-shard randomness; shard i is instance (i / shapes) of shape (i % shapes).
    this._shards = Array.from({ length: this._n }, (_, i) => {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const mesh = this._meshes[i % this._meshes.length];
      const slot = Math.floor(i / this._meshes.length);
      mesh.setColorAt(slot, TINTS[Math.floor(rand() * TINTS.length)]);
      return {
        mesh,
        slot,
        dir: new THREE.Vector3(s * Math.cos(phi), u, s * Math.sin(phi)),
        speed: 1.2 + rand() * 2.8, // final distance (world units)
        size: 0.06 + Math.pow(rand(), 2.5) * 0.2, // many small, few large
        axis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        spin: 1 + rand() * 4,
        q0: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6.3, rand() * 6.3, rand() * 6.3)),
        from: new THREE.Vector3(),
        to: null,
      };
    });
    for (const m of this._meshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;

    this._light = new THREE.PointLight(0xffd2a0, 0, 0, 0);
    this._ambient = new THREE.AmbientLight(0x9aa2b8, 0.45);
    this.group.add(this._light, this._ambient);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._qs = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._time = 0;
  }

  _disperse(out, sh, center, age) {
    const d = sh.speed * (1 - Math.exp(-age * 1.6)) + 0.05 * age;
    return out.copy(sh.dir).multiplyScalar(d).add(center);
  }

  /**
   * @param {Array<null | {center: THREE.Vector3, age: number,
   *   coalesce?: {seeds: THREE.Vector3[], t: number}}>} blasts per slot
   * @param {number} dt
   * @returns {boolean[]} per slot: true once its rocks have all been absorbed
   */
  update(blasts, dt) {
    this._time += dt;
    let glow = 0;
    let lightAt = null;
    const done = [];
    for (let b = 0; b < blasts.length; b++) {
      const blast = blasts[b];
      done[b] = false;
      for (let j = 0; j < SHARDS_PER_BLAST; j++) {
        const sh = this._shards[b * SHARDS_PER_BLAST + j];
        if (!blast) {
          sh.mesh.setMatrixAt(sh.slot, this._zero);
          sh.to = null;
          continue;
        }
        let scale = sh.size * Math.min(1, blast.age * 6);
        const c = blast.coalesce;
        if (c) {
          // Gravity: fall onto the nearest new star, accelerating, then absorbed.
          if (!sh.to) {
            this._disperse(sh.from, sh, blast.center, blast.age);
            let best = c.seeds[0];
            for (const s of c.seeds) if (s.distanceToSquared(sh.from) < best.distanceToSquared(sh.from)) best = s;
            sh.to = best;
          }
          const t = c.t;
          this._p.lerpVectors(sh.from, sh.to, t * t * t);
          scale *= 1 - THREE.MathUtils.smoothstep(t, 0.8, 1);
        } else {
          this._disperse(this._p, sh, blast.center, blast.age);
        }
        this._qs.setFromAxisAngle(sh.axis, this._time * sh.spin);
        this._q.copy(sh.q0).multiply(this._qs);
        this._s.setScalar(Math.max(1e-5, scale));
        this._m.compose(this._p, this._q, this._s);
        sh.mesh.setMatrixAt(sh.slot, this._m);
      }
      if (blast) {
        // Hot when thrown out, cooling; flaring again as they crash into the new stars.
        const heat = Math.exp(-blast.age * 0.9);
        const impact = blast.coalesce ? THREE.MathUtils.smoothstep(blast.coalesce.t, 0.6, 0.95) * 0.7 : 0;
        if (heat + impact > glow) { glow = heat + impact; lightAt = blast.center; }
        if (blast.coalesce) {
          blast.coalesce.t = Math.min(1, blast.coalesce.t + dt / blast.coalesce.duration);
          done[b] = blast.coalesce.t >= 1;
        }
      }
    }
    for (const mesh of this._meshes) mesh.instanceMatrix.needsUpdate = true;
    this._material.emissive.copy(HOT).multiplyScalar(0.85 * Math.min(1, glow) ** 2);
    if (lightAt) this._light.position.copy(lightAt);
    this._light.intensity = 10 * Math.min(1, glow) + 1.2;
    return done;
  }

  dispose() {
    this._material.dispose(); // geometries and texture belong to the model cache
  }
}
