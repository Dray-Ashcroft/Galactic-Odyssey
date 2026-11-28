/**
 * scenes/epochs/BigBangBurst.js
 * ------------------------------------------------------------------
 * Opening overlay for the Early Universe epoch (and a fading echo at
 * the start of Expansion and Cooling), combining two GLBs:
 *
 *   1. A 100,000-point radial cloud ("Particles Tests - 2" by Loïc
 *      Norgeot, CC BY 4.0; subsampled from 300k offline) - the hot,
 *      dense Universe we can observe today, packed small. It grows with
 *      the scene's own expansion scale while its temperature - the SAME
 *      everywhere, there is no centre - falls from white-hot toward
 *      orange (blackbody colours, utils/blackbody.js).
 *   2. The looping particle cloud already used for dark matter
 *      ("Looping Particles (Dust or Bubbles)" by Elin, CC BY 4.0),
 *      reused here tinted hot, as churning plasma swirling through the
 *      burst.
 *
 * SCIENCE NOTE: the Big Bang was not an explosion from a point into
 * empty space; space itself expanded everywhere at once. The "burst"
 * here is the visible volume growing as space expands, not debris
 * flying outward into a void. The epoch summary says the same.
 *
 * The caller passes in already-computed values (visual expansion
 * scale, energy 0..1, epoch progress) - nothing here reads the clock
 * or simulation state directly. Everything it creates is freed in
 * dispose(); model geometry/textures stay with the model cache.
 */
import * as THREE from 'three';
import { NOISE_GLSL } from '../../utils/surreal.js';
import { getSoftPointTexture } from '../../utils/softPoint.js';
import { clamp } from '../../utils/mathUtils.js';
import { loadModel } from '../../utils/modelLoader.js';
import { blackbody, BLACKBODY_GLSL } from '../../utils/blackbody.js';

const CLOUD_MODEL_URL = 'assets/models/big-bang-particles.glb';
const PLASMA_MODEL_URL = 'assets/models/dark-matter.glb';

const BURST_END = 0.3; // epoch progress by which the initial burst has finished
const START_RADIUS_FRACTION = 0.12; // the burst starts as a small, dense, white-hot core
const CLOUD_RADIUS_FACTOR = 0.8; // vs. the scene's field radius at the same moment
const POINT_SIZE = 0.016; // small, crisp points: structure stays sharp instead of a soft blur
const POINT_SIZE_NARROW = 0.02;
const CLOUD_OPACITY = 0.9; // normal (not additive) blending: overlap can't sum to a white glare // brightness is carried by temperature in the heat shader // additive over 100k points: kept low so the core glows instead of saturating
const PLASMA_OPACITY = 0.35;
const PLASMA_TIME_SCALE = 0.8;
const ECHO_FADE_END = 0.06; // in Expansion and Cooling, gone almost at once so the quark soup reads clearly

const WHITE_HOT = new THREE.Color('#ffffff');
const PLASMA_HOT = new THREE.Color('#fff1d6');

function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export class BigBangBurst {
  /**
   * @param {boolean} narrow
   * @param {boolean} echo true for the Expansion and Cooling instance (fading continuation)
   */
  constructor(narrow, echo) {
    this.group = new THREE.Group();
    this._narrow = narrow;
    this._echo = echo;
    this._alive = true;
    this._materials = [];
    this._color = new THREE.Color();

    // Flash at the very start (Early Universe only).
    this._glowTexture = createGlowTexture();
    this._flashMaterial = new THREE.SpriteMaterial({
      map: this._glowTexture,
      color: WHITE_HOT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    });
    this._flash = new THREE.Sprite(this._flashMaterial);
    this.group.add(this._flash);

    this._load();
  }

  async _load() {
    const [cloud, plasma] = await Promise.all([loadModel(CLOUD_MODEL_URL), loadModel(PLASMA_MODEL_URL)]);
    if (!this._alive) return;
    if (cloud) this._setupCloud(cloud);
    if (plasma) this._setupPlasma(plasma);
  }

  _setupCloud(model) {
    model.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    this._cloudUnit = 1 / (Math.max(size.x, size.y, size.z) / 2 || 1);

    // Radial temperature is measured in the points' own (mesh-local)
    // space, where the cloud's centre is not at the origin.
    const local = new THREE.Box3();
    model.scene.traverse((o) => {
      if (o.isPoints) {
        o.geometry.computeBoundingBox();
        local.union(o.geometry.boundingBox);
      }
    });
    const localCenter = local.getCenter(new THREE.Vector3());
    const localSize = local.getSize(new THREE.Vector3());

    // HEAT SHADER: each point's colour comes from a blackbody ramp of
    // its own temperature - hottest at the centre, cooler toward the
    // edge - and the whole cloud cools as the epoch goes on (uHeat).
    // Points shimmer and flicker with heat. Brightness rises with
    // temperature, so only the white-hot core is bright enough to
    // bloom; the cooler shell stays a deep orange-red glow.
    this._cloudMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uHeat: { value: 1 },
        uTime: { value: 0 },
        uMaxR: { value: Math.max(localSize.x, localSize.y, localSize.z) / 2 || 1 },
        uCenter: { value: localCenter },
        uSize: { value: this._narrow ? POINT_SIZE_NARROW : POINT_SIZE },
        uScale: { value: 400 },
        uOpacity: { value: 0 },
        uMap: { value: getSoftPointTexture() },
      },
      vertexShader: `
        uniform float uHeat, uTime, uMaxR, uSize, uScale;
        uniform vec3 uCenter;
        varying float vTemp;
        varying float vEdge;
        varying float vEmber;
        ${NOISE_GLSL}
        void main() {
          vec3 p = position;
          vec3 d = p - uCenter;
          float rRaw = length(d) / uMaxR;
          float r = clamp(rRaw, 0.0, 1.0);
          vEdge = 1.0 - smoothstep(0.75, 1.0, rRaw); // round fireball: drop the cloud's boxy corners
          float n = sin(dot(p, vec3(12.9898, 78.233, 37.719)) * 43.0);
          // Fill the empty bands in the source point cloud: nudge every
          // point by a small fixed random offset .
          vec3 j = fract(vec3(n * 91.7, n * 47.3, n * 13.1) * 43.0) - 0.5;
          p += j * 0.16 * uMaxR;
          // Heat shimmer: hot points jitter outward/inward.
          p += normalize(d + 1e-5) * sin(uTime * 4.0 + n * 6.2831) * 0.012 * uMaxR * uHeat;
          // The Big Bang had NO centre: the temperature was almost the
          // same everywhere (tiny ~1-in-100,000 variations, exaggerated
          // here as a gentle mottling so the heat has texture). So every
          // point shares one temperature that falls as space expands,
          // plus small random variation and flicker - no hot middle.
          float mottle = sin(dot(p, vec3(3.1, 2.7, 1.9)) * 0.9 + n * 3.0) * 0.12;
          // Boiling heat: slow convective cells drift through the fireball,
          // so the whole cloud churns instead of sitting as static dots.
          float boil = sFbm(d / uMaxR * 3.2 + vec3(uTime * 0.35, -uTime * 0.25, uTime * 0.3));
          vTemp = uHeat * (1.0 + mottle) * (0.72 + 0.6 * boil) + 0.05 * sin(uTime * 7.0 + n * 40.0) * uHeat;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // ~1 in 12 points is a brighter, larger "ember" for sparkle.
          vEmber = step(0.83, fract(n * 17.31));
          gl_PointSize = max(1.5, uSize * (0.8 + 0.5 * clamp(vTemp, 0.0, 1.0)) * (1.0 + 1.2 * vEmber) * (uScale / -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        uniform sampler2D uMap;
        varying float vTemp;
        varying float vEdge;
        varying float vEmber;
        ${BLACKBODY_GLSL}
        void main() {
          // Crisp round dot (sharp edge), not a soft blur.
          float d = length(gl_PointCoord - 0.5);
          float a = 1.0 - smoothstep(0.32, 0.5, d);
          if (a <= 0.0) discard;
          float t = clamp(vTemp, 0.0, 1.0);
          // Only the white-hot core is bright enough to bloom.
          vec3 c = blackbody(t) * (0.32 + 0.52 * t * t) * (1.0 + 0.35 * vEmber); // stays mostly under the bloom threshold: crisp, not a blown-out blob
          gl_FragColor = vec4(c, a * uOpacity * vEdge * (0.35 + 0.65 * t));
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this._materials.push(this._cloudMaterial);
    model.scene.traverse((o) => {
      if (o.isPoints) {
        o.material = this._cloudMaterial;
        o.frustumCulled = false;
      }
    });
    model.scene.position.copy(center).negate();
    this._cloud = new THREE.Group();
    this._cloud.add(model.scene);
    this.group.add(this._cloud);
  }

  _setupPlasma(model) {
    // Same skinned-bounds problem as CosmicWebScene: size it from where
    // the animated particles travel, sampled across the loop.
    const mixer = new THREE.AnimationMixer(model.scene);
    const clip = model.animations[0];
    const skinned = [];
    model.scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    const action = clip ? mixer.clipAction(clip) : null;
    if (action) action.play();
    for (let k = 0; k < (clip ? 8 : 1); k++) {
      if (clip) mixer.setTime((clip.duration * k) / 8);
      model.scene.updateMatrixWorld(true);
      for (const m of skinned) {
        m.computeBoundingBox();
        box.union(tmp.copy(m.boundingBox).applyMatrix4(m.matrixWorld));
      }
    }
    if (box.isEmpty()) box.setFromObject(model.scene);
    if (action) {
      mixer.setTime(0);
      action.timeScale = PLASMA_TIME_SCALE;
    }
    const size = box.getSize(new THREE.Vector3());
    this._plasmaUnit = 1 / (Math.max(size.x, size.y, size.z) / 2 || 1);

    this._plasmaMaterials = [];
    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const m = new THREE.MeshBasicMaterial({
        map: obj.material.map || null,
        color: PLASMA_HOT.clone(),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      obj.material = m;
      obj.frustumCulled = false;
      this._plasmaMaterials.push(m);
      this._materials.push(m);
    });
    model.scene.position.copy(box.getCenter(new THREE.Vector3())).negate();
    this._plasma = new THREE.Group();
    this._plasma.add(model.scene);
    this._plasmaMixer = mixer;
    this.group.add(this._plasma);
  }

  /**
   * @param {object} p
   * @param {number} p.progress  epoch progress 0..1
   * @param {number} p.fieldRadius  the scene's current field radius (HALF_EXTENT * visualScale)
   * @param {number} p.energyT  1 = hottest, 0 = coolest
   * @param {number} p.dt  seconds, scaled by playback speed
   */
  update({ progress, fieldRadius, energyT, dt }) {
    const burstT = this._echo ? 1 : easeOutCubic(clamp(progress / BURST_END, 0, 1));
    const fade = this._echo ? 1 - clamp(progress / ECHO_FADE_END, 0, 1) : 1;
    const radius = fieldRadius * CLOUD_RADIUS_FACTOR * (START_RADIUS_FRACTION + (1 - START_RADIUS_FRACTION) * burstT);

    // Fireball core: a small blackbody glow at the centre - white-hot
    // at first, yellowing and reddening as the Universe cools. Not a
    // white screen: it stays a compact core.
    const heat = clamp(energyT, 0, 1);
    this._flash.visible = false; // the hot core now comes from the heat shader itself

    if (this._cloud) {
      this._cloud.scale.setScalar(radius * this._cloudUnit);
      this._cloud.rotation.y += dt * 0.05;
      const u = this._cloudMaterial.uniforms;
      // Symbolic colour temperature: every real value here is billions of
      // degrees or more, so the ramp shows RELATIVE cooling - white-hot
      // at the start, yellowing through epoch 01, orange in epoch 02.
      u.uHeat.value = this._echo ? 0.62 : 0.97 - 0.3 * clamp(progress, 0, 1);
      u.uTime.value += dt;
      u.uScale.value = (window.innerHeight * Math.min(window.devicePixelRatio, 2)) / 2;
      // Density compensation: 100k points packed into a tiny core would
      // sum to a white glare, so the cloud is fainter while compact and
      // reaches full strength as it spreads.
      const spread = START_RADIUS_FRACTION + (1 - START_RADIUS_FRACTION) * burstT;
      u.uOpacity.value = CLOUD_OPACITY * fade * Math.min(1, 0.35 + spread * 0.8);
    }
    if (this._plasma) {
      this._plasmaMixer.update(dt);
      this._plasma.scale.setScalar(radius * 0.95 * this._plasmaUnit);
      blackbody(0.45 + 0.45 * heat, this._color);
      const opacity = PLASMA_OPACITY * fade * burstT;
      for (const m of this._plasmaMaterials) {
        m.color.copy(this._color);
        m.opacity = opacity;
      }
    }
    this.group.visible = fade > 0.001;
  }

  dispose() {
    this._alive = false;
    if (this._plasmaMixer) this._plasmaMixer.stopAllAction();
    for (const m of this._materials) m.dispose();
    this._flashMaterial.dispose();
    this._glowTexture.dispose();
  }
}
