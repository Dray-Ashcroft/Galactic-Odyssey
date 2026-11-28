/**
 * scenes/epochs/MilkyWayScene.js
 * ------------------------------------------------------------------
 * The dedicated scene for 'milky-way' (index 7), replacing
 * PlaceholderScene. Follows the standard enter()/update()/exit()
 * contract from BaseScene exactly — `this.root` is the THREE.Group
 * BaseScene's constructor already creates; nothing here creates a
 * second THREE.Scene or THREE.Camera, and SceneManager remains solely
 * responsible for adding/removing `this.root`.
 *
 * EDUCATIONAL PURPOSE:
 * A single, richly-detailed spiral galaxy — our own — assembling into
 * its bulge+disk+arms shape, followed by the camera drifting from a
 * wide whole-galaxy view toward a marked "Solar System will form here"
 * site well out in one spiral arm. This is the narrative bridge the
 * epoch summary describes: the galaxy exists first, as a whole; our
 * own Solar System is a much later, local event within it, not
 * something that appears everywhere at once. See MilkyWayData.js's
 * file header for exactly how the star field and the site marker are
 * generated (both reuse `generateSpiralPositions()` from
 * `galaxies/SpiralGalaxy.js` rather than reinventing spiral-arm math).
 *
 * CAMERA: reuses the exact per-frame exponential-damping-toward-a-
 * live-target technique GalaxyFormationScene.js's close-up mode
 * already proved out (there: following a galaxy that drifts during a
 * merger; here: smoothly blending from a wide galaxy view toward the
 * Solar System site as `phase.zoomT` advances) — not the older fixed
 * start/end ease other scenes use, since the target here is
 * continuously changing as the epoch progresses, not a single
 * stationary destination.
 *
 * PERFORMANCE:
 * One shared THREE.Points/BufferGeometry for all ~5,000 stars (one
 * draw call). One small InstancedMesh (a single instance) for the
 * Solar System site marker. All typed arrays allocated once in
 * enter(), mutated in place in update() — no per-frame allocation.
 *
 * GLB HERO GALAXY (assets/models/galaxy.glb):
 * A textured, slowly rotating spiral disc is layered beneath the
 * procedural star field as the galaxy's glow. It loads asynchronously
 * and fades/grows in with `settleT`; if it fails, the procedural star
 * field alone is shown (the pre-GLB look). The GLB's own background
 * sphere is hidden, since the app draws its own space backdrop.
 * Model: "Galaxy" by 991519166, CC-BY-4.0.
 *
 * ARCHITECTURAL BOUNDARIES:
 * This scene never calls simulationState.set(...), never reaches into
 * another scene, and keeps no module-level/global state — everything
 * it owns lives on `this`, created in enter() and disposed in exit().
 * No eventBus listeners are registered by this scene, so there is
 * nothing to unsubscribe.
 */
import * as THREE from 'three';
import { surrealPoints } from '../../utils/surreal.js';
import { getSoftPointTexture, SOFT_POINT_SIZE_BOOST } from '../../utils/softPoint.js';
import { BaseScene } from '../BaseScene.js';
import { loadModel } from '../../utils/modelLoader.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';
import { generateMilkyWayField, resolveMilkyWayPhase } from './MilkyWayData.js';

const BULGE_COLOR = new THREE.Color('#ffe3b0'); // matches this epoch's own HUD accent
const DISK_COLOR = new THREE.Color('#bfe0ff'); // cooler, younger disk-population tint
const MARKER_COLOR = new THREE.Color('#ffd27a'); // warm - "our own Sun-to-be"

const CAMERA_FOLLOW_TIME_CONSTANT = 0.9; // per-frame damping speed while blending the camera target
const MARKER_MAX_SCALE = 0.16;

const GALAXY_MODEL_URL = 'assets/models/galaxy.glb';
const GALAXY_MODEL_RADIUS_FACTOR = 1.0; // disc radius relative to the procedural diskRadius
const GALAXY_MODEL_TIME_SCALE = 0.12; // the GLB's built-in spin is fast; slowed to a stately drift
const GALAXY_MODEL_MAX_OPACITY = 0.6; // additive: kept moderate so the bulge doesn't blow out
const FRAMEWORK_STARS = 11000;
const FRAMEWORK_STARS_NARROW = 6500;
const FRAMEWORK_GATHER_END = 0.4; // stars have gathered into the spiral framework by here
const DISC_FADE_START = 0.32; // ...the textured disc fades in over the finished framework
const DISC_FADE_END = 0.6;

function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

export class MilkyWayScene extends BaseScene {
  enter(context) {
    const narrow = isNarrowViewport();
    this._narrow = narrow;

    this._field = generateMilkyWayField({ starCount: narrow ? 2600 : 5000 });
    this._reusableVec = new THREE.Vector3(); // scratch, reused every frame — never reallocated
    this._reusableLookAt = new THREE.Vector3();

    this._buildStars();
    this._buildMarker();

    this._elapsed = 0;

    this._modelActive = false;
    this._alive = true;
    this._loadHeroModel();
  }

  async _loadHeroModel() {
    const model = await loadModel(GALAXY_MODEL_URL);
    if (!model || !this._alive) return;

    let disc = null;
    const ownedMaterials = [];
    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      if (obj.material?.name === 'Material_65') {
        disc = obj;
        const src = obj.material;
        const material = new THREE.MeshBasicMaterial({
          map: src.emissiveMap || src.map || null,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        obj.material = material;
        ownedMaterials.push(material);
      } else {
        obj.visible = false; // the bundled skybox sphere
      }
    });
    if (!disc) return;

    // The procedural star disc lies in the XY plane (see MilkyWayData.js:
    // solarSite.z = 0), so turn the GLB's thinnest axis onto world Z,
    // centre it, and fit its radius to diskRadius.
    const tilt = new THREE.Group();
    tilt.add(model.scene);
    tilt.updateMatrixWorld(true);
    let size = new THREE.Box3().setFromObject(disc).getSize(new THREE.Vector3());
    if (size.y < size.x && size.y < size.z) tilt.rotation.x = Math.PI / 2;
    else if (size.x < size.y && size.x < size.z) tilt.rotation.y = Math.PI / 2;
    const fit = new THREE.Group();
    fit.add(tilt);
    fit.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(disc);
    size = box.getSize(new THREE.Vector3());
    tilt.position.sub(box.getCenter(new THREE.Vector3()));
    this._modelBaseScale = (this._field.diskRadius * GALAXY_MODEL_RADIUS_FACTOR) / (Math.max(size.x, size.y) / 2 || 1);
    fit.scale.setScalar(this._modelBaseScale * 0.6);
    fit.renderOrder = -1; // draw beneath the additive star points

    this._mixer = new THREE.AnimationMixer(model.scene);
    if (model.animations[0]) {
      const action = this._mixer.clipAction(model.animations[0]);
      action.timeScale = GALAXY_MODEL_TIME_SCALE;
      action.play();
    }

    fit.scale.setScalar(this._modelBaseScale);
    this._model = { fit, ownedMaterials };
    this.root.add(fit);
    this._buildFramework(disc, disc.material.map);
    this._modelActive = true;
  }

  /**
   * FRAMEWORK: stars sampled from the galaxy model's OWN texture - more
   * where it is bright (arms, bulge), none in the dark gaps - placed on
   * the disc mesh itself and parented to it, so they share its
   * transform and spin. They gather from a loose cloud into exactly the
   * spiral the texture shows; the textured disc then fades in on top,
   * so the hand-over is seamless.
   */
  _buildFramework(disc, texture) {
    const image = texture?.image;
    if (!image) return;
    const W = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = W;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    try {
      ctx.drawImage(image, 0, 0, W, W);
    } catch (e) {
      return; // image not drawable: keep the plain fade-in
    }
    const pixels = ctx.getImageData(0, 0, W, W).data;

    const geo = disc.geometry;
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    if (!uv) return;
    const index = geo.index ? geo.index.array : null;
    const triCount = index ? index.length / 3 : pos.count / 3;
    const vi = (t, k) => (index ? index[t * 3 + k] : t * 3 + k);
    const A = new THREE.Vector3();
    const B = new THREE.Vector3();
    const C = new THREE.Vector3();
    const areas = new Float32Array(triCount);
    let total = 0;
    for (let t = 0; t < triCount; t++) {
      A.fromBufferAttribute(pos, vi(t, 0));
      B.fromBufferAttribute(pos, vi(t, 1));
      C.fromBufferAttribute(pos, vi(t, 2));
      total += B.sub(A).cross(C.sub(A)).length() / 2;
      areas[t] = total;
    }
    geo.computeBoundingSphere();
    const radius = geo.boundingSphere.radius;

    let seed = 8086;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = this._narrow ? FRAMEWORK_STARS_NARROW : FRAMEWORK_STARS;
    const targets = new Float32Array(n * 3);
    const starts = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const P = new THREE.Vector3();
    let made = 0;
    for (let tries = 0; made < n && tries < n * 60; tries++) {
      const r = rand() * total;
      let lo = 0;
      let hi = triCount - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (areas[mid] < r) lo = mid + 1;
        else hi = mid;
      }
      let a = rand();
      let b = rand();
      if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const i0 = vi(lo, 0), i1 = vi(lo, 1), i2 = vi(lo, 2);
      const u = uv.getX(i0) * (1 - a - b) + uv.getX(i1) * a + uv.getX(i2) * b;
      const v = uv.getY(i0) * (1 - a - b) + uv.getY(i1) * a + uv.getY(i2) * b;
      const px = Math.min(W - 1, Math.max(0, Math.floor(u * W)));
      const py = Math.min(W - 1, Math.max(0, Math.floor((texture.flipY ? 1 - v : v) * W)));
      const o = (py * W + px) * 4;
      const R = pixels[o] / 255, G = pixels[o + 1] / 255, Bc = pixels[o + 2] / 255;
      const lum = 0.3 * R + 0.59 * G + 0.11 * Bc;
      if (rand() > Math.pow(lum, 1.2) * 1.6) continue; // denser where the texture is brighter
      P.fromBufferAttribute(pos, i0).multiplyScalar(1 - a - b)
        .addScaledVector(A.fromBufferAttribute(pos, i1), a)
        .addScaledVector(B.fromBufferAttribute(pos, i2), b);
      targets.set([P.x, P.y, P.z], made * 3);
      // Start scattered in a loose, puffy cloud around the disc.
      const d = radius * (0.35 + 0.9 * rand());
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(rand() * 2 - 1);
      starts.set([P.x * 0.3 + d * Math.sin(ph) * Math.cos(th), P.y * 0.3 + d * Math.sin(ph) * Math.sin(th), P.z + d * Math.cos(ph) * 0.6], made * 3);
      const boost = 0.55 + 0.45 * lum;
      colors.set([Math.min(1, R * 1.25 + 0.08) * boost, Math.min(1, G * 1.25 + 0.08) * boost, Math.min(1, Bc * 1.25 + 0.1) * boost], made * 3);
      made++;
    }
    if (made < 100) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(starts.slice(0, made * 3), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors.slice(0, made * 3), 3));
    const material = new THREE.PointsMaterial({
      size: this._narrow ? 0.07 : 0.055,
      map: getSoftPointTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const framework = new THREE.Points(geometry, material);
    framework.frustumCulled = false;
    disc.add(framework);
    this._framework = { points: framework, starts: starts.slice(0, made * 3), targets: targets.slice(0, made * 3), geometry, material };
  }

  _updateHeroModel(deltaTime, phase, progress) {
    if (!this._modelActive) return;
    this._mixer.update(deltaTime);
    const discT = easeInOutCubic(clamp((progress - DISC_FADE_START) / (DISC_FADE_END - DISC_FADE_START), 0, 1));
    for (const m of this._model.ownedMaterials) m.opacity = discT * GALAXY_MODEL_MAX_OPACITY;

    const f = this._framework;
    if (!f) return;
    const gatherT = easeInOutCubic(clamp(progress / FRAMEWORK_GATHER_END, 0, 1));
    const pos = f.geometry.attributes.position.array;
    for (let i = 0; i < pos.length; i++) pos[i] = f.starts[i] + (f.targets[i] - f.starts[i]) * gatherT;
    f.geometry.attributes.position.needsUpdate = true;
    // Bright while it builds; a lighter sparkle over the textured disc after.
    f.material.opacity = clamp(progress / 0.05, 0, 1) * (1 - 0.55 * discT);
    // The procedural star field gives way to the framework.
    this._starPoints.material.opacity = 1 - clamp(progress / 0.1, 0, 1);
    this._starPoints.visible = this._starPoints.material.opacity > 0.01;
  }

  _buildStars() {
    const stars = this._field.stars;
    const count = stars.length;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this._starOrigins = new Float32Array(count * 3);
    this._starTargets = new Float32Array(count * 3);
    this._starBrightness = new Float32Array(count);
    this._starIsBulge = new Uint8Array(count);

    for (let i = 0; i < count; i++) {
      const s = stars[i];
      const i3 = i * 3;
      this._starOrigins[i3] = s.originX;
      this._starOrigins[i3 + 1] = s.originY;
      this._starOrigins[i3 + 2] = s.originZ;
      this._starTargets[i3] = s.targetX;
      this._starTargets[i3 + 1] = s.targetY;
      this._starTargets[i3 + 2] = s.targetZ;
      this._starBrightness[i] = s.brightness;
      this._starIsBulge[i] = s.region === 'bulge' ? 1 : 0;

      positions[i3] = s.originX;
      positions[i3 + 1] = s.originY;
      positions[i3 + 2] = s.originZ;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      map: getSoftPointTexture(), // round soft dots, not squares (utils/softPoint.js)
      size: (0.028) * SOFT_POINT_SIZE_BOOST,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this._starPoints = new THREE.Points(geometry, material);
    this.root.add(this._starPoints);
  }

  _buildMarker() {
    const geometry = new THREE.SphereGeometry(1, 12, 12);
    const material = new THREE.MeshBasicMaterial({ color: MARKER_COLOR, transparent: true, opacity: 0.95, depthWrite: false });
    this._markerMesh = new THREE.InstancedMesh(geometry, material, 1);
    this._markerMesh.visible = false; // replaced by the glowing spark below (a solid ball looked cartoonish)
    {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
      const mat = new THREE.PointsMaterial({ size: 1.4, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      surrealPoints(mat, 'spark', { pulse: 0.1 });
      this._markerSpark = new THREE.Points(g, mat);
      this._markerSpark.frustumCulled = false;
      this.root.add(this._markerSpark);
      this._markerColor = new THREE.Color(MARKER_COLOR);
    }
    this._markerDummy = new THREE.Object3D();
    this._markerDummy.position.set(this._field.solarSite.x, this._field.solarSite.y, this._field.solarSite.z);
    this._markerDummy.scale.setScalar(0.0001);
    this._markerDummy.updateMatrix();
    this._markerMesh.setMatrixAt(0, this._markerDummy.matrix);
    this.root.add(this._markerMesh);
  }

  update(deltaTime, context) {
    this._elapsed += deltaTime;
    const progress = context.state.epochProgress;
    const phase = resolveMilkyWayPhase(progress);

    this._updateStars(phase);
    this._updateMarker(phase);
    this._updateHeroModel(deltaTime, phase, progress);
    this._updateCamera(deltaTime, context.camera, phase);

    this.root.rotation.y = this._elapsed * 0.01; // slow ambient rotation for depth cues, subtle
  }

  _updateStars(phase) {
    const posAttr = this._starPoints.geometry.attributes.position;
    const colAttr = this._starPoints.geometry.attributes.color;
    const pos = posAttr.array;
    const col = colAttr.array;
    const origins = this._starOrigins;
    const targets = this._starTargets;
    const brightness = this._starBrightness;
    const isBulge = this._starIsBulge;
    const t = phase.settleT;

    const count = brightness.length;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      pos[i3] = origins[i3] + (targets[i3] - origins[i3]) * t;
      pos[i3 + 1] = origins[i3 + 1] + (targets[i3 + 1] - origins[i3 + 1]) * t;
      pos[i3 + 2] = origins[i3 + 2] + (targets[i3 + 2] - origins[i3 + 2]) * t;

      const baseColor = isBulge[i] === 1 ? BULGE_COLOR : DISK_COLOR;
      const b = brightness[i] * (0.3 + t * 0.7); // dim while still assembling, full brightness once settled
      col[i3] = baseColor.r * b;
      col[i3 + 1] = baseColor.g * b;
      col[i3 + 2] = baseColor.b * b;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  _updateMarker(phase) {
    const dummy = this._markerDummy;
    const site = this._field.solarSite;
    // A gentle pulse so it reads as "a highlighted site," not a static dot.
    const pulse = 0.85 + Math.sin(this._elapsed * 2.0) * 0.15;
    dummy.position.set(site.x, site.y, site.z);
    dummy.scale.setScalar(Math.max(0.0001, phase.markerGlowT * MARKER_MAX_SCALE * pulse));
    dummy.updateMatrix();
    this._markerMesh.setMatrixAt(0, dummy.matrix);
    this._markerMesh.instanceMatrix.needsUpdate = true;
    const sp = this._markerSpark.geometry.attributes;
    sp.position.setXYZ(0, site.x, site.y, site.z);
    const k = phase.markerGlowT * pulse;
    sp.color.setXYZ(0, this._markerColor.r * k, this._markerColor.g * k, this._markerColor.b * k);
    sp.position.needsUpdate = true;
    sp.color.needsUpdate = true;
  }

  _updateCamera(deltaTime, camera, phase) {
    const diskRadius = this._field.diskRadius;
    const site = this._field.solarSite;

    // Wide whole-galaxy view, blending toward a close view near the
    // Solar System site as phase.zoomT advances - both position and
    // look-at target are recomputed fresh every frame from zoomT, then
    // approached via per-frame damping (see file header for why, not
    // the fixed-start ease other scenes use).
    const wideX = 0;
    const wideY = diskRadius * 1.15;
    const wideZ = diskRadius * 2.1;
    const closeX = site.x * 1.15;
    const closeY = diskRadius * 0.18;
    const closeZ = site.z + diskRadius * 0.55;

    const targetX = wideX + (closeX - wideX) * phase.zoomT;
    const targetY = wideY + (closeY - wideY) * phase.zoomT;
    const targetZ = wideZ + (closeZ - wideZ) * phase.zoomT;
    this._reusableVec.set(targetX, targetY, targetZ);

    const followT = 1 - Math.exp(-deltaTime / CAMERA_FOLLOW_TIME_CONSTANT);
    camera.position.lerp(this._reusableVec, followT);

    const lookAtX = 0 + (site.x - 0) * phase.zoomT;
    const lookAtY = 0 + (site.y - 0) * phase.zoomT;
    const lookAtZ = 0 + (site.z - 0) * phase.zoomT;
    this._reusableLookAt.set(lookAtX, lookAtY, lookAtZ);
    camera.lookAt(this._reusableLookAt);
  }

  exit() {
    this._markerSpark.geometry.dispose();
    this._markerSpark.material.dispose();
    this._alive = false;
    if (this._framework) {
      this._framework.geometry.dispose();
      this._framework.material.dispose(); // shared soft-point map is not disposed
      this._framework = null;
    }
    if (this._model) {
      this._mixer.stopAllAction();
      for (const m of this._model.ownedMaterials) m.dispose(); // geometry/textures are owned by the model cache
      this._model = null;
      this._modelActive = false;
    }
    this._starPoints.geometry.dispose();
    this._starPoints.material.dispose();
    this._markerMesh.geometry.dispose();
    this._markerMesh.material.dispose();
    // No textures were created.
  }
}
