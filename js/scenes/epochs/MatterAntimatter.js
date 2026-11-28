/**
 * scenes/epochs/MatterAntimatter.js
 * ------------------------------------------------------------------
 * Overlay for the 'expansion-cooling' epoch, alongside
 * QuarkPlasma.js: matter-antimatter annihilation.
 *
 * SCIENCE (simplified): the hot early Universe made matter and
 * antimatter particles in almost equal numbers. When a particle meets
 * its antiparticle they annihilate into light. For roughly every
 * billion pairs there was one extra matter particle; those survivors
 * are what everything since is made of (here: the three quarks that
 * go on to form protons and neutrons). Annihilation ran through quark
 * confinement (~1 µs) - quarks with antiquarks, then protons and
 * neutrons with their antiparticles - and was essentially over by
 * ~10^-4 s. (Electron-positron annihilation, ~1-10 s, is not shown.)
 *
 * LOOK: matter = warm white-gold dots, antimatter = cyan dots (same
 * soft glow sprite the scene already uses). Each pair drifts together
 * and vanishes in a brief white flash. Pairs are scheduled in log
 * cosmic time and thin out toward the end of the window.
 *
 * Timing reads `state.cosmicTimeSec`, the same clock QuarkPlasma
 * uses. Two THREE.Points (particles, flashes), typed arrays mutated in
 * place, nothing allocated per frame. dispose() frees everything.
 */
import * as THREE from 'three';
import { surrealPoints } from '../../utils/surreal.js';
import { clamp } from '../../utils/mathUtils.js';

const LOG_T_START = -24; // pairs were made and destroyed continuously in the hot plasma
const LOG_T_END = -4; // quark-antiquark, then proton-antiproton annihilation, runs to ~1e-4 s
const PAIR_LIFE_LOG = 1.6; // each pair's lifetime, in decades of cosmic time
const APPROACH_SHARE = 0.65; // rest of the life is the flash
const PAIR_COUNT = 90;
const PAIR_COUNT_NARROW = 60;
const INNER_RADIUS = 0.9;
const OUTER_RADIUS = 4.2;
const START_SEPARATION = 0.9;

const MATTER_COLOR = new THREE.Color('#ffe2a8');
const ANTIMATTER_COLOR = new THREE.Color('#5fe0ff');
const FLASH_COLOR = new THREE.Color('#ffffff');

function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export class MatterAntimatter {
  constructor(narrow) {
    this.group = new THREE.Group();
    this._texture = createGlowTexture();

    const n = narrow ? PAIR_COUNT_NARROW : PAIR_COUNT;
    let seed = 7654321;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this._pairs = [];
    for (let i = 0; i < n; i++) {
      // Position: shell around the origin.
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = INNER_RADIUS + (OUTER_RADIUS - INNER_RADIUS) * Math.cbrt(rand());
      const center = new THREE.Vector3(s * Math.cos(phi) * r, u * r * 0.7, s * Math.sin(phi) * r);
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      // Start times: denser early, thinning out toward the end (fewer
      // pairs left as the Universe cools).
      const start = LOG_T_START + (LOG_T_END - PAIR_LIFE_LOG - LOG_T_START) * Math.pow(rand(), 1.6);
      this._pairs.push({ center, axis, start });
    }

    this._particleGeometry = new THREE.BufferGeometry();
    this._particleGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    this._particleGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    this._particleMaterial = new THREE.PointsMaterial({
      size: narrow ? 0.32 : 0.26,
      map: this._texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    surrealPoints(this._particleMaterial, 'plasma');
    this._particles = new THREE.Points(this._particleGeometry, this._particleMaterial);
    this._particles.frustumCulled = false;
    this.group.add(this._particles);

    this._flashGeometry = new THREE.BufferGeometry();
    this._flashGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this._flashGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this._flashMaterial = new THREE.PointsMaterial({
      size: narrow ? 1.1 : 0.9,
      map: this._texture,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    surrealPoints(this._flashMaterial, 'spark', { pulse: 0.25 });
    this._flashes = new THREE.Points(this._flashGeometry, this._flashMaterial);
    this._flashes.frustumCulled = false;
    this.group.add(this._flashes);
  }

  update(cosmicTimeSec) {
    const logT = Math.log10(Math.max(cosmicTimeSec, 1e-40));
    const pPos = this._particleGeometry.attributes.position.array;
    const pCol = this._particleGeometry.attributes.color.array;
    const fPos = this._flashGeometry.attributes.position.array;
    const fCol = this._flashGeometry.attributes.color.array;

    this._pairs.forEach((pair, i) => {
      const life = (logT - pair.start) / PAIR_LIFE_LOG;
      const c = pair.center;
      const a = pair.axis;
      let particleB = 0;
      let flashB = 0;
      let sep = 0;
      if (life > 0 && life < 1) {
        if (life < APPROACH_SHARE) {
          const t = life / APPROACH_SHARE;
          particleB = clamp(t * 4, 0, 1); // fade in as the pair appears
          sep = START_SEPARATION * (1 - t * t); // accelerate together
        } else {
          const t = (life - APPROACH_SHARE) / (1 - APPROACH_SHARE);
          flashB = Math.sin(Math.PI * Math.min(1, t * 1.4)) * (1 - t); // quick bright pop, then gone
        }
      }
      const half = sep / 2;
      const m = i * 6;
      pPos[m] = c.x + a.x * half; pPos[m + 1] = c.y + a.y * half; pPos[m + 2] = c.z + a.z * half;
      pPos[m + 3] = c.x - a.x * half; pPos[m + 4] = c.y - a.y * half; pPos[m + 5] = c.z - a.z * half;
      pCol[m] = MATTER_COLOR.r * particleB; pCol[m + 1] = MATTER_COLOR.g * particleB; pCol[m + 2] = MATTER_COLOR.b * particleB;
      pCol[m + 3] = ANTIMATTER_COLOR.r * particleB; pCol[m + 4] = ANTIMATTER_COLOR.g * particleB; pCol[m + 5] = ANTIMATTER_COLOR.b * particleB;
      const f = i * 3;
      fPos[f] = c.x; fPos[f + 1] = c.y; fPos[f + 2] = c.z;
      fCol[f] = FLASH_COLOR.r * flashB; fCol[f + 1] = FLASH_COLOR.g * flashB; fCol[f + 2] = FLASH_COLOR.b * flashB;
    });
    this._particleGeometry.attributes.position.needsUpdate = true;
    this._particleGeometry.attributes.color.needsUpdate = true;
    this._flashGeometry.attributes.position.needsUpdate = true;
    this._flashGeometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this._particleGeometry.dispose();
    this._particleMaterial.dispose();
    this._flashGeometry.dispose();
    this._flashMaterial.dispose();
    this._texture.dispose();
  }
}
