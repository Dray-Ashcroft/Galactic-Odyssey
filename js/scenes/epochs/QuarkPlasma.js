/**
 * scenes/epochs/QuarkPlasma.js
 * ------------------------------------------------------------------
 * Overlay for the 'expansion-cooling' epoch: the quark-gluon plasma
 * and quark confinement. Replaces the earlier single-triplet diagram.
 *
 * SCIENCE (Class 11/12 level, simplified):
 * - Before ~1 microsecond the Universe was too hot for quarks to stay
 *   bound: quarks and gluons formed a hot, churning "soup" (the
 *   quark-gluon plasma).
 * - As it cooled through ~10^12 K (~1e-6 s), quarks became confined in
 *   threes. Two up + one down = a PROTON; one up + two down = a
 *   NEUTRON. Both form here, about as many neutrons as protons at first.
 * - Quarks carry "colour charge"; textbooks draw the three as red,
 *   green and blue, and a proton or neutron as colour-neutral (white).
 *   Up quarks are drawn slightly larger than down quarks so the
 *   uud/udd make-up can be seen.
 * - Gluons, which carry the strong force, appear as brief white sparks
 *   in the soup, and as glowing "flux tubes" between quarks as they
 *   bind. An illustration, not a QCD simulation.
 *
 * TIMING reads `state.cosmicTimeSec` (log10 s), so confinement happens
 * at the real ~1 µs on the readout. Each hadron confines at a slightly
 * different moment (a cascade, not one click).
 *
 * PERFORMANCE: 4 THREE.Points (up quarks, down quarks, hadron glows,
 * gluon sparks) + 1 LineSegments (flux tubes), all typed arrays
 * allocated once and mutated in place.
 */
import * as THREE from 'three';
import { surrealPoints } from '../../utils/surreal.js';
import { PALETTE } from '../../data/palette.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';

const HADRONS_WIDE = 110;
const HADRONS_NARROW = 64;
const SPARKS_WIDE = 420;
const SPARKS_NARROW = 240;
const REGION_RADIUS = 4.4;
const FREE_SPREAD = 1.5; // free quarks roam this far from their future partners
const BOUND_RADIUS = 0.09; // quark spacing inside a proton/neutron
const LOG_T_APPROACH = -11; // quarks start to feel each other as it cools
const LOG_T_CONFINE = -6; // ~1 microsecond
const CONFINE_SPREAD_LOG = 0.6; // hadrons confine over ~0.6 decades (a cascade)
const LOG_T_SETTLE = 0.5; // decades after confinement to settle to steady glow
const PROTON_FRACTION = 0.55;

// Colour-charge labels, softened from pure primaries so the soup reads as
// hot glowing matter rather than a diagram.
const QUARK_COLORS = [new THREE.Color('#ef6f78'), new THREE.Color('#6fd197'), new THREE.Color('#729df0')];
const NEUTRON_GLOW = new THREE.Color('#d9dcf0');
const FLASH = new THREE.Color('#ffffff');
const TUBE = new THREE.Color('#fff1c9');

function makeGlow() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function points(count, size, map) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const material = new THREE.PointsMaterial({
    size,
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const p = new THREE.Points(geometry, material);
  p.frustumCulled = false;
  return p;
}

export class QuarkPlasma {
  constructor(narrow) {
    this.group = new THREE.Group();
    this._texture = makeGlow();
    let seed = 31337;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const randDir = (out) => {
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      return out.set(s * Math.cos(a), u, s * Math.sin(a));
    };

    const nH = narrow ? HADRONS_NARROW : HADRONS_WIDE;
    this._hadrons = [];
    let ups = 0;
    let downs = 0;
    for (let h = 0; h < nH; h++) {
      const center = randDir(new THREE.Vector3()).multiplyScalar(REGION_RADIUS * Math.cbrt(rand()));
      center.y *= 0.75;
      const isProton = rand() < PROTON_FRACTION;
      // Equilateral slot triangle in a random plane.
      const n = randDir(new THREE.Vector3());
      const a = new THREE.Vector3(1, 0, 0);
      if (Math.abs(n.x) > 0.9) a.set(0, 1, 0);
      const e1 = a.clone().cross(n).normalize();
      const e2 = n.clone().cross(e1);
      const quarks = [0, 1, 2].map((k) => {
        const ang = (k / 3) * Math.PI * 2 + rand();
        const slot = e1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e2, Math.sin(ang));
        const freeAnchor = center.clone().addScaledVector(randDir(new THREE.Vector3()), FREE_SPREAD * (0.6 + 0.8 * rand()));
        // proton: up, up, down; neutron: up, down, down
        const isUp = isProton ? k < 2 : k < 1;
        const index = isUp ? ups++ : downs++;
        return { slot, freeAnchor, isUp, index, color: QUARK_COLORS[k], phase: rand() * 100, glow: 0.6 + 0.6 * rand() };
      });
      this._hadrons.push({
        center,
        drift: randDir(new THREE.Vector3()).multiplyScalar(0.05),
        isProton,
        confineLog: LOG_T_CONFINE - CONFINE_SPREAD_LOG / 2 + rand() * CONFINE_SPREAD_LOG,
        quarks,
      });
    }

    this._up = points(ups, narrow ? 0.22 : 0.18, this._texture);
    this._down = points(downs, narrow ? 0.16 : 0.13, this._texture);
    this._glow = points(nH, narrow ? 0.6 : 0.5, this._texture);
    this._sparks = points(narrow ? SPARKS_NARROW : SPARKS_WIDE, narrow ? 0.13 : 0.1, this._texture);
    // Living particles: quarks boil, hadron glows churn, gluons flare.
    surrealPoints(this._up.material, 'plasma');
    surrealPoints(this._down.material, 'plasma');
    surrealPoints(this._glow.material, 'plasma', { pulse: 0.08 });
    surrealPoints(this._sparks.material, 'spark', { pulse: 0.3 });
    this._sparkBase = new Float32Array(this._sparks.geometry.attributes.position.count * 3);
    this._sparkPhase = new Float32Array(this._sparks.geometry.attributes.position.count);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < this._sparkPhase.length; i++) {
      randDir(tmp).multiplyScalar(REGION_RADIUS * Math.cbrt(rand()));
      this._sparkBase.set([tmp.x, tmp.y * 0.75, tmp.z], i * 3);
      this._sparkPhase[i] = rand() * 100;
    }

    const tubeGeometry = new THREE.BufferGeometry();
    tubeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nH * 6 * 3), 3));
    tubeGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nH * 6 * 3), 3));
    this._tubeMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._tubes = new THREE.LineSegments(tubeGeometry, this._tubeMaterial);
    this._tubes.frustumCulled = false;

    this.group.add(this._sparks, this._tubes, this._up, this._down, this._glow);
    this._pos = new THREE.Vector3();
    this._color = new THREE.Color();
  }

  /**
   * @param {number} cosmicTimeSec from state
   * @param {number} elapsed real seconds (motion only)
   * @param {number} fadeIn 0..1 (the epoch's opening)
   */
  update(cosmicTimeSec, elapsed, fadeIn) {
    const logT = Math.log10(Math.max(cosmicTimeSec, 1e-40));
    const upPos = this._up.geometry.attributes.position.array;
    const upCol = this._up.geometry.attributes.color.array;
    const dnPos = this._down.geometry.attributes.position.array;
    const dnCol = this._down.geometry.attributes.color.array;
    const gPos = this._glow.geometry.attributes.position.array;
    const gCol = this._glow.geometry.attributes.color.array;
    const tPos = this._tubes.geometry.attributes.position.array;
    const tCol = this._tubes.geometry.attributes.color.array;

    let confinedCount = 0;
    this._hadrons.forEach((h, hi) => {
      const approach = easeInOutCubic(clamp((logT - LOG_T_APPROACH) / (h.confineLog - LOG_T_APPROACH), 0, 1));
      const confined = logT >= h.confineLog;
      const settle = clamp((logT - h.confineLog) / LOG_T_SETTLE, 0, 1);
      if (confined) confinedCount++;

      // The whole hadron drifts gently.
      const cx = h.center.x + Math.sin(elapsed * 0.3 + hi) * h.drift.x * 10;
      const cy = h.center.y + Math.cos(elapsed * 0.27 + hi) * h.drift.y * 10;
      const cz = h.center.z + Math.sin(elapsed * 0.21 + hi * 2) * h.drift.z * 10;

      const qp = [];
      h.quarks.forEach((q) => {
        // Free: roam around its own anchor, fast and wide. Bound: jiggle in its slot.
        const wander = confined ? 0.025 : 0.55 * (1 - approach) + 0.05;
        const speed = confined ? 7 : 2.2;
        const w = elapsed * speed + q.phase;
        const fx = q.freeAnchor.x + Math.sin(w) * wander;
        const fy = q.freeAnchor.y + Math.cos(w * 1.31) * wander;
        const fz = q.freeAnchor.z + Math.sin(w * 0.77) * wander;
        const bx = cx + q.slot.x * BOUND_RADIUS + Math.sin(w) * wander;
        const by = cy + q.slot.y * BOUND_RADIUS + Math.cos(w * 1.31) * wander;
        const bz = cz + q.slot.z * BOUND_RADIUS + Math.sin(w * 0.77) * wander;
        const x = fx + (bx - fx) * approach;
        const y = fy + (by - fy) * approach;
        const z = fz + (bz - fz) * approach;
        qp.push(x, y, z);
        const pos = q.isUp ? upPos : dnPos;
        const col = q.isUp ? upCol : dnCol;
        const o = q.index * 3;
        pos[o] = x;
        pos[o + 1] = y;
        pos[o + 2] = z;
        // Each quark flickers with its own brightness (hot, random motion).
        const b = fadeIn * q.glow * (confined ? 0.7 : 0.85 + 0.15 * Math.sin(w * 3.1));
        col[o] = q.color.r * b;
        col[o + 1] = q.color.g * b;
        col[o + 2] = q.color.b * b;
      });

      // Flux tubes between partners: faint while far, bright as they bind.
      const tube = fadeIn * (confined ? 0.18 + 0.08 * Math.sin(elapsed * 9 + hi) : Math.pow(approach, 3) * 0.5);
      [[0, 1], [1, 2], [2, 0]].forEach(([a, b], k) => {
        const o = (hi * 6 + k * 2) * 3;
        tPos[o] = qp[a * 3]; tPos[o + 1] = qp[a * 3 + 1]; tPos[o + 2] = qp[a * 3 + 2];
        tPos[o + 3] = qp[b * 3]; tPos[o + 4] = qp[b * 3 + 1]; tPos[o + 5] = qp[b * 3 + 2];
        for (let v = 0; v < 2; v++) {
          tCol[o + v * 3] = TUBE.r * tube;
          tCol[o + v * 3 + 1] = TUBE.g * tube;
          tCol[o + v * 3 + 2] = TUBE.b * tube;
        }
      });

      // Hadron glow: flash at confinement, then a steady proton-orange /
      // neutron-white glow around its three quarks.
      const o = hi * 3;
      gPos[o] = cx;
      gPos[o + 1] = cy;
      gPos[o + 2] = cz;
      let gb = 0;
      if (confined) {
        const flash = Math.exp(-settle * 4);
        this._color.copy(h.isProton ? PALETTE.proton : NEUTRON_GLOW).lerp(FLASH, flash);
        gb = (0.55 + 0.9 * flash) * fadeIn;
      } else {
        this._color.copy(FLASH);
      }
      gCol[o] = this._color.r * gb;
      gCol[o + 1] = this._color.g * gb;
      gCol[o + 2] = this._color.b * gb;
    });

    // Gluon sparks: brief flickers in the soup, fading as quarks confine.
    const soup = fadeIn * (1 - confinedCount / this._hadrons.length);
    const sPos = this._sparks.geometry.attributes.position.array;
    const sCol = this._sparks.geometry.attributes.color.array;
    for (let i = 0; i < this._sparkPhase.length; i++) {
      const ph = this._sparkPhase[i];
      const f = Math.pow(Math.max(0, Math.sin(elapsed * 6 + ph)), 8) * soup;
      sPos[i * 3] = this._sparkBase[i * 3] + Math.sin(elapsed * 3 + ph) * 0.3;
      sPos[i * 3 + 1] = this._sparkBase[i * 3 + 1] + Math.cos(elapsed * 2.6 + ph) * 0.3;
      sPos[i * 3 + 2] = this._sparkBase[i * 3 + 2] + Math.sin(elapsed * 2.2 + ph * 1.7) * 0.3;
      sCol[i * 3] = f;
      sCol[i * 3 + 1] = f;
      sCol[i * 3 + 2] = f;
    }

    for (const p of [this._up, this._down, this._glow, this._sparks, this._tubes]) {
      p.geometry.attributes.position.needsUpdate = true;
      p.geometry.attributes.color.needsUpdate = true;
    }
  }

  dispose() {
    for (const p of [this._up, this._down, this._glow, this._sparks, this._tubes]) {
      p.geometry.dispose();
      p.material.dispose();
    }
    this._texture.dispose();
  }
}
