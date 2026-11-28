/**
 * scenes/epochs/ProtoplanetaryDiskScene.js
 * ------------------------------------------------------------------
 * Protoplanetary Disk: continues the Solar Nebula's cloud (same seed,
 * same particles, StellarNursery.js) after collapse. The disk thins
 * and settles; dust swirls with inner parts orbiting faster than outer
 * parts, dark gaps open where young planets clear their paths (as in
 * ALMA's image of HL Tauri), and jets shoot from the young Sun's poles.
 * The camera slowly circles a tilted view.
 */
import * as THREE from 'three';
import { BaseScene } from '../BaseScene.js';
import { StellarNursery } from './StellarNursery.js';
import { createSeededRandom } from '../../utils/seededRandom.js';

const SEED = 46000001; // must match SolarNebulaScene
const CAMERA_RADIUS = 9.5;
const CAMERA_HEIGHT = 7.5;
const CAMERA_ORBIT_SPEED = 0.05; // radians per second
const CAMERA_FOLLOW_SEC = 1.2;

export class ProtoplanetaryDiskScene extends BaseScene {
  enter() {
    const narrow = window.innerWidth < 640 || window.innerHeight > window.innerWidth;
    this._narrow = narrow;
    this._nursery = new StellarNursery({ narrow, rand: createSeededRandom(SEED) });
    this.root.add(this._nursery.group);
    this._angle = 0;
    this._target = new THREE.Vector3();
  }

  update(deltaTime, context) {
    const progress = context.state.epochProgress;
    const mature = progress * progress * (3 - 2 * progress);
    this._nursery.update({
      collapse: 1,
      mature,
      dt: deltaTime,
      viewportHeight: window.innerHeight * Math.min(window.devicePixelRatio, 2),
    });
    this._angle += deltaTime * CAMERA_ORBIT_SPEED;
    const k = this._narrow ? 1.3 : 1;
    // Starts from the nebula's final view and rises a little as the disk settles.
    const h = CAMERA_HEIGHT + 1.6 * mature;
    this._target.set(Math.sin(this._angle) * CAMERA_RADIUS * k, h * k, Math.cos(this._angle) * CAMERA_RADIUS * k);
    const camera = context.camera;
    camera.position.lerp(this._target, 1 - Math.exp(-deltaTime / CAMERA_FOLLOW_SEC));
    camera.lookAt(0, 0, 0);
  }

  exit() {
    this._nursery.dispose();
  }
}
