/**
 * scenes/epochs/PlanetesimalFormationScene.js
 * ------------------------------------------------------------------
 * Planetesimal Formation: the same disk as the Protoplanetary Disk
 * epoch (StellarNursery.js, same seed, gaps open, jets fading) - now
 * its dust grains swirl together into clumps that grow into rocky
 * planetesimals (planetesimal GLB). Growth is fastest close to the
 * Sun, where the young bodies glow hot and molten.
 *
 * Layout and camera match the final epoch's opening view, so the
 * hand-off to "Form Planets" is seamless.
 * A stylised illustration, not a collisional simulation.
 *
 * MODEL: assets/models/ultima-thule.glb, "Ultima Thule - concept
 * vision" by SebastianSosnowski, CC BY 4.0 - Arrokoth, a real surviving
 * planetesimal (fallback: plain rock spheres).
 */
import * as THREE from 'three';
import { BaseScene } from '../BaseScene.js';
import { StellarNursery } from './StellarNursery.js';
import { PlanetesimalGrowth } from './PlanetesimalGrowth.js';
import { createSeededRandom } from '../../utils/seededRandom.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';
import { loadModel } from '../../utils/modelLoader.js';

const NURSERY_SEED = 46000001; // same cloud/disk as epochs 09-10
const SEED = 71100001;
const PLANETESIMAL_MODEL_URL = 'assets/models/ultima-thule.glb'; // a real planetesimal: Arrokoth ("Ultima Thule")
const DISK_SCALE = 1.24; // StellarNursery disk (r = 5) -> the final epoch's layout (r = 6.2)
const DISK_INNER = 0.75;
const DISK_OUTER = 6.2;
const BODY_COUNT_WIDE = 34;
const BODY_COUNT_NARROW = 24;
const GRAINS_PER_BODY_WIDE = 90;
const GRAINS_PER_BODY_NARROW = 60;
const BODY_RADIUS = 0.16; // same as the final epoch
const KEPLER_SPEED = 0.9; // rad/s at r = 1, scaled by r^-1.5 (same as the final epoch)
const CAMERA_DISK = new THREE.Vector3(0, 7.6, 10.2); // the final epoch's opening view
const CAMERA_START = new THREE.Vector3(0, 6.2, 9.2);
const CAMERA_NARROW_FACTOR = 1.55;
const CAMERA_FOLLOW_SEC = 1.2;

const span = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

export class PlanetesimalFormationScene extends BaseScene {
  enter(context) {
    this._camera = context.camera;
    const narrow = window.innerWidth < 640 || window.innerHeight > window.innerWidth;
    this._narrow = narrow;
    const rand = createSeededRandom(SEED);

    this._nursery = new StellarNursery({ narrow, rand: createSeededRandom(NURSERY_SEED), scale: DISK_SCALE });
    this.root.add(this._nursery.group);

    const count = narrow ? BODY_COUNT_NARROW : BODY_COUNT_WIDE;
    this._bodies = [];
    for (let i = 0; i < count; i++) {
      const radius = DISK_INNER + 0.4 + (DISK_OUTER - DISK_INNER - 0.3) * Math.pow((i + rand()) / count, 1.25);
      const f = (radius - DISK_INNER) / (DISK_OUTER - DISK_INNER);
      this._bodies.push({
        radius,
        angle0: rand() * Math.PI * 2,
        height: (rand() - 0.5) * 0.08,
        size: 0.55 + rand() * 0.7,
        spinAxis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        spinRate: 0.4 + rand() * 1.4,
        // Inner bodies gather first: grains meet more often close in.
        start: 0.06 + 0.42 * f + 0.08 * rand(),
        pos: new THREE.Vector3(),
      });
    }
    this._growth = new PlanetesimalGrowth({
      bodies: this._bodies,
      rand,
      grainsPerBody: narrow ? GRAINS_PER_BODY_NARROW : GRAINS_PER_BODY_WIDE,
      inner: DISK_INNER,
      outer: DISK_OUTER,
    });
    this.root.add(this._growth.points, this._growth.glow);

    // Rocky bodies (fallback until the GLB is ready).
    this._fallbackGeometry = new THREE.IcosahedronGeometry(BODY_RADIUS, 1);
    this._fallbackMaterial = new THREE.MeshStandardMaterial({ color: '#8a6a52', roughness: 0.9, emissive: '#3a1405' });
    this._fallback = new THREE.InstancedMesh(this._fallbackGeometry, this._fallbackMaterial, count);
    this._fallback.frustumCulled = false;
    this.root.add(this._fallback);
    this._bodyMeshes = [this._fallback];

    this._sunLight = new THREE.PointLight(0xfff1dc, 3, 0, 0);
    this._ambient = new THREE.AmbientLight(0x404858, 0.6);
    this.root.add(this._sunLight, this._ambient);

    this._time = 0;
    this._alive = true;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._camTarget = new THREE.Vector3();
    this._loadModel(count);
  }

  async _loadModel(count) {
    const model = await loadModel(PLANETESIMAL_MODEL_URL);
    if (!model || !this._alive) return;
    model.scene.updateMatrixWorld(true);
    const parts = [];
    const bounds = new THREE.Box3();
    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const geometry = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox);
      parts.push({ geometry, material: obj.material.clone() });
    });
    if (!parts.length) return;
    const c = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const k = BODY_RADIUS / (Math.max(size.x, size.y, size.z) / 2 || 1);
    const normalise = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    this._ownedParts = parts;
    this._bodyMeshes = parts.map(({ geometry, material }) => {
      geometry.applyMatrix4(normalise);
      geometry.computeBoundingSphere();
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    });
    this.root.remove(this._fallback);
  }

  update(deltaTime, context) {
    const progress = context.state.epochProgress;
    const speed = context.state.playbackSpeed;
    this._time += deltaTime * speed;
    const h = window.innerHeight * Math.min(window.devicePixelRatio, 2);

    this._nursery.update({ collapse: 1, mature: 1, dt: deltaTime, viewportHeight: h, fade: 1 - 0.35 * progress * (2 - progress) * 1.0, jets: 1 - span(progress, 0, 0.5) });

    let i = 0;
    for (const b of this._bodies) {
      const a = b.angle0 + KEPLER_SPEED * Math.pow(b.radius, -1.5) * this._time;
      b.pos.set(Math.cos(a) * b.radius, b.height, Math.sin(a) * b.radius);
      const gather = span(progress, b.start, b.start + 0.4);
      const solid = easeInOutCubic(span(gather, 0.35, 1));
      this._growth.setBody(i, b.pos, gather, solid);
      this._q.setFromAxisAngle(b.spinAxis, this._time * b.spinRate * 3);
      this._s.setScalar(Math.max(1e-4, solid * b.size));
      this._m.compose(b.pos, this._q, this._s);
      for (const mesh of this._bodyMeshes) mesh.setMatrixAt(i, this._m);
      i++;
    }
    for (const mesh of this._bodyMeshes) mesh.instanceMatrix.needsUpdate = true;
    this._growth.commit(h);

    // Ease from a closer look at the clumps to the final epoch's view.
    this._camTarget.lerpVectors(CAMERA_START, CAMERA_DISK, easeInOutCubic(span(progress, 0.2, 0.95)));
    if (this._narrow) this._camTarget.multiplyScalar(CAMERA_NARROW_FACTOR);
    this._camera.position.lerp(this._camTarget, 1 - Math.exp(-deltaTime / CAMERA_FOLLOW_SEC));
    this._camera.lookAt(0, 0, 0);
  }

  exit() {
    this._alive = false;
    this._nursery.dispose();
    this._growth.dispose();
    this._fallbackGeometry.dispose();
    this._fallbackMaterial.dispose();
    for (const { geometry, material } of this._ownedParts ?? []) {
      geometry.dispose();
      material.dispose();
    }
  }
}
