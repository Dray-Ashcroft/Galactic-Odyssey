/**
 * scenes/epochs/SolarNebulaScene.js
 * ------------------------------------------------------------------
 * Solar Nebula Formation: a lumpy, floating cloud of glowing gas and
 * dark swirling dust in a Milky Way spiral arm collapses under its own
 * gravity. It spins faster as it shrinks, flattens into a disk, and
 * the centre ignites as the young Sun (protosun).
 *
 * Visuals live in StellarNursery.js, shared with the Protoplanetary
 * Disk epoch so the two read as one continuous event. Everything is
 * driven by epochProgress; the camera glides from a wide view of the
 * cloud to a closer, tilted view of the forming disk.
 */
import * as THREE from 'three';
import { BaseScene } from '../BaseScene.js';
import { StellarNursery } from './StellarNursery.js';
import { createSeededRandom } from '../../utils/seededRandom.js';
import { clamp } from '../../utils/mathUtils.js';

const SEED = 46000001; // same cloud every visit, and the same one the disk epoch continues
const CAMERA_WIDE = new THREE.Vector3(2.5, 3.5, 17);
const CAMERA_CLOSE = new THREE.Vector3(0, 7.5, 9.5); // ~40 degrees above the disk
const CAMERA_FOLLOW_SEC = 1.1;

export class SolarNebulaScene extends BaseScene {
  enter() {
    const narrow = window.innerWidth < 640 || window.innerHeight > window.innerWidth;
    this._narrow = narrow;
    this._nursery = new StellarNursery({ narrow, rand: createSeededRandom(SEED) });
    this.root.add(this._nursery.group);
    this._target = new THREE.Vector3();
  }

  update(deltaTime, context) {
    const progress = context.state.epochProgress;
    const collapse = clamp((progress - 0.08) / 0.9, 0, 1);
    this._nursery.update({
      collapse,
      mature: 0,
      dt: deltaTime,
      viewportHeight: window.innerHeight * Math.min(window.devicePixelRatio, 2),
    });
    const camera = context.camera;
    this._target.lerpVectors(CAMERA_WIDE, CAMERA_CLOSE, collapse * collapse * (3 - 2 * collapse));
    if (this._narrow) this._target.multiplyScalar(1.3);
    camera.position.lerp(this._target, 1 - Math.exp(-deltaTime / CAMERA_FOLLOW_SEC));
    camera.lookAt(0, 0, 0);
  }

  exit() {
    this._nursery.dispose();
  }
}
