/**
 * scenes/epochs/PresentDaySolarSystemScene.js
 * ------------------------------------------------------------------
 * The final epoch picks up exactly where Planetesimal Formation (11)
 * leaves off - the young Sun, a flat gas-and-dust disk and hot,
 * molten planetesimals revolving on Kepler orbits (inner ones faster)
 * - and turns them into today's Solar System. The nebula and disk
 * stages are NOT replayed here; epochs 09-11 already show them.
 *
 *   FORM PLANETS (button, or automatically at AUTO_FORM_AT of the
 *   epoch so the readout and the picture always agree by 13.8 Gyr):
 *   planetesimals spiral onto the planet nearest their orbit and shrink
 *   as they merge, planets grow from nothing on their orbits
 *   (solar-system GLB), leftover gas clears, orbit paths appear and the
 *   GLB Sun replaces the protosun. The sequence runs on its own short
 *   timer (FORMATION_SEC, scaled by playback speed) once triggered.
 *   After formation, tap a planet for its name and orbital period.
 *
 * An educational visual approximation, not an N-body simulation:
 * sizes and distances are illustrative (see the "not to scale" note).
 *
 * MODELS (loaded asynchronously, each with a fallback):
 *   assets/models/ultima-thule.glb  "Ultima Thule - concept vision" by
 *      SebastianSosnowski, CC BY 4.0 (Arrokoth, a real planetesimal)
 *     -> fallback: plain hot-rock spheres
 *   assets/models/solar-system.glb  "Solar System" by shooogp, CC BY 4.0
 *      (nodes renamed <planet>_pivot > <planet>, orbit tori/lights and
 *      the static animation removed, textures reduced to 1024 px)
 *     -> fallback: the scene stops at the planetesimal disk, and the
 *        button only clears the gas
 *
 * PERFORMANCE: one THREE.Points for all gas/dust (typed arrays updated
 * in place), one InstancedMesh per planetesimal sub-mesh, no per-frame
 * allocation.
 *
 * ARCHITECTURAL BOUNDARIES: standard BaseScene enter/update/exit; never
 * writes simulation state; EventBus subscriptions are released in
 * exit(); geometry/textures owned by the model cache are not disposed.
 */
import * as THREE from 'three';
import { PALETTE } from '../../data/palette.js';
import { BaseScene } from '../BaseScene.js';
import { createSeededRandom } from '../../utils/seededRandom.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';
import { loadModel } from '../../utils/modelLoader.js';
import { ImpactBursts } from './ImpactBursts.js';
import { StellarNursery } from './StellarNursery.js';
import { createSaturnRings, RockRing, createAtmosphere, OrbitRibbon } from './PlanetDetails.js';

const SEED = 71200001;
const PLANETESIMAL_MODEL_URL = 'assets/models/ultima-thule.glb'; // a real planetesimal: Arrokoth ("Ultima Thule")
const SOLAR_SYSTEM_MODEL_URL = 'assets/models/solar-system.glb';
const EXPLOSION_MODEL_URL = 'assets/models/explosion.glb'; // only its effect atlas (flare + streaks) is used

// --- Layout (world units) ----------------------------------------------
const DISK_INNER = 0.75;
const DISK_OUTER = 6.2; // outermost orbit of the fitted GLB lands here
const ORBIT_WIDTH = 0.05; // world units: orbit bands are real geometry, so nearer parts look wider (depth)
const PROTOSUN_RADIUS = 0.4;
const GLB_SUN_SHRINK = 0.62; // the model's Sun is shrunk to PROTOSUN_RADIUS so inner planets aren't lost in its glare

// --- Timeline (epochProgress, the shared timeline) -------------------------
const ARRIVE_END = 0.06; // planetesimals/gas settle in over the crossfade from epoch 11
const AUTO_FORM_AT = 0.1; // formation starts here if FORM PLANETS wasn't pressed
const FORMATION_SEC = 16; // accretion -> cooling -> clear disk -> orbits, at 1x playback; ends by ~75% of the epoch (~9.3 Gyr on the clock)
const SMASH_AFTER = 0.14; // formT a planetesimal travels before it smashes
const BURST_LIFE = 0.3; // formT span of one explosion: flash, spray, fall onto the planet

// --- Populations -------------------------------------------------------
const GAS_COUNT_WIDE = 6500;
const GAS_COUNT_NARROW = 4000;
const PLANETESIMAL_COUNT_WIDE = 34;
const PLANETESIMAL_COUNT_NARROW = 24;
const PLANETESIMAL_RADIUS = 0.16; // matches epoch 11

// --- Look --------------------------------------------------------------
const DISK_HOT_COLOR = new THREE.Color('#ffcf8a');
const DISK_COLD_COLOR = new THREE.Color('#6f8fd6');
const SUN_CORE_COLOR = PALETTE.sunCore; // shared across epochs (data/palette.js)
const SUN_GLOW_COLOR = PALETTE.sunCorona;
const ORBIT_COLOR = PALETTE.orbit;
const FALLBACK_ROCK_COLOR = new THREE.Color('#ff7a3d');
const HOT_PLANET_COLOR = new THREE.Color('#ff5a1a'); // molten glow right after the impacts
const SUN_LIGHT_INTENSITY = 3.0;
const KEPLER_SPEED = 0.9; // angular speed (rad/s) at r = 1, scaled by r^-1.5
// The model is static (named nodes: <planet>_pivot > <planet>); the scene
// turns each pivot itself. Real period ratios would leave the outer
// planets frozen on screen, so speed ~ 1 / period^0.5 (inner still fastest).
const ORBIT_BASE_SPEED = 0.55; // rad/s for a 1-year orbit at 1x playback
const MOON_PERIOD_YEARS = 0.075;

// --- Camera --------------------------------------------------------------
const CAMERA_DISK = new THREE.Vector3(0, 7.6, 10.2);
const CAMERA_FINAL = new THREE.Vector3(0, 6.2, 12.6);
const CAMERA_NARROW_FACTOR = 1.55; // portrait phones need more distance to fit the disk's width
const CAMERA_FOLLOW_SEC = 1.2;

// --- Planets (GLB node-name prefix -> display data) -----------------------
const PLANETS = [
  { key: 'mercury', name: 'Mercury', periodYears: 0.24 },
  { key: 'venus', name: 'Venus', periodYears: 0.62 },
  { key: 'earth', name: 'Earth', periodYears: 1.0 },
  { key: 'mars', name: 'Mars', periodYears: 1.88 },
  { key: 'jupiter', name: 'Jupiter', periodYears: 11.86 },
  { key: 'saturn', name: 'Saturn', periodYears: 29.46 },
  { key: 'uranus', name: 'Uranus', periodYears: 84.0 },
  { key: 'neptune', name: 'Neptune', periodYears: 164.8 },
  { key: 'pluto', name: 'Pluto (dwarf planet)', periodYears: 248.0 },
];
const TAP_RADIUS_NDC = 0.09;

function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

const span = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

export class PresentDaySolarSystemScene extends BaseScene {
  enter(context) {
    const { camera, eventBus } = context;
    this._camera = camera;
    this._eventBus = eventBus;
    this._narrow = isNarrowViewport();
    this._rand = createSeededRandom(SEED);
    this._glowTexture = createGlowTexture();
    this._alive = true;

    this._orbitTime = 0; // accumulated, spin-weighted time for gas/planetesimal orbits
    this._formRequested = false;
    this._formAnnounced = false;
    this._formElapsed = 0;
    this._selectedPlanet = null;

    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._tmpM = new THREE.Matrix4();
    this._tmpS = new THREE.Vector3();
    this._axisY = new THREE.Vector3(0, 1, 0);
    this._color = new THREE.Color();

    this._buildGas();
    this._gas.visible = false; // replaced by the same gas-and-dust disk as epochs 09-11 (below)
    this._nursery = new StellarNursery({ narrow: this._narrow, rand: createSeededRandom(46000001), withSun: false, scale: 1.24 });
    this.root.add(this._nursery.group);
    this._buildSun();
    this._buildPlanetesimalData();
    this._buildFallbackPlanetesimals();
    this._bursts = new ImpactBursts(this._bodies.length, this._rand);
    this.root.add(this._bursts.mesh);
    this._burstOrigins = this._bodies.map(() => new THREE.Vector3());
    this._burstTarget = new THREE.Vector3();

    this._sunLight = new THREE.PointLight(0xfff1dc, 0, 0, 0);
    this.root.add(this._sunLight);

    this._unsubscribers = [
      eventBus.on('ui:form-planets', () => this._handleFormPlanets()),
      eventBus.on('input:canvas-tap', (p) => this._handleCanvasTap(p)),
    ];

    this._loadPlanetesimalModel();
    this._loadSolarSystemModel();
    this._loadExplosionAtlas();
  }

  async _loadExplosionAtlas() {
    const model = await loadModel(EXPLOSION_MODEL_URL);
    if (!model || !this._alive) return;
    let map = null;
    model.scene.traverse((o) => { if (!map && o.isMesh) map = o.material?.emissiveMap || o.material?.map || null; });
    this._bursts.setAtlas(map); // owned by the model cache: not disposed here
  }

  // ---------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------

  _buildGas() {
    const count = this._narrow ? GAS_COUNT_NARROW : GAS_COUNT_WIDE;
    const r = this._rand;
    this._gasCount = count;
    this._gasRadius = new Float32Array(count); // disk orbit radius
    this._gasAngle0 = new Float32Array(count);
    this._gasHeight = new Float32Array(count);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      // Disk: denser toward the centre.
      const dr = DISK_INNER + (DISK_OUTER * 1.08 - DISK_INNER) * Math.pow(r(), 0.8);
      this._gasRadius[i] = dr;
      this._gasAngle0[i] = r() * Math.PI * 2;
      this._gasHeight[i] = (r() + r() + r() - 1.5) * 0.06 * dr; // flared disk
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this._gasMaterial = new THREE.PointsMaterial({
      size: this._narrow ? 0.16 : 0.13,
      map: this._glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._gas = new THREE.Points(geometry, this._gasMaterial);
    this._gas.frustumCulled = false;
    this.root.add(this._gas);
  }

  _buildSun() {
    this._sunGeometry = new THREE.SphereGeometry(PROTOSUN_RADIUS, 40, 24);
    this._sunMaterial = new THREE.MeshBasicMaterial({ color: SUN_CORE_COLOR, transparent: true });
    this._sunCore = new THREE.Mesh(this._sunGeometry, this._sunMaterial);
    this.root.add(this._sunCore);

    this._sunGlowMaterial = new THREE.SpriteMaterial({
      map: this._glowTexture,
      color: SUN_GLOW_COLOR,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._sunGlow = new THREE.Sprite(this._sunGlowMaterial);
    this.root.add(this._sunGlow);
  }

  _buildPlanetesimalData() {
    const count = this._narrow ? PLANETESIMAL_COUNT_NARROW : PLANETESIMAL_COUNT_WIDE;
    const r = this._rand;
    this._bodies = [];
    for (let i = 0; i < count; i++) {
      const radius = DISK_INNER + 0.4 + (DISK_OUTER - DISK_INNER - 0.3) * Math.pow((i + r()) / count, 1.25);
      this._bodies.push({
        radius,
        angle0: r() * Math.PI * 2,
        height: (r() - 0.5) * 0.08,
        size: 0.55 + r() * 0.7,
        spinAxis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
        spinRate: 0.4 + r() * 1.4,
        mergeDelay: r() * 0.3, // stagger within accretion
        target: -1, // planet index, assigned once the solar-system model is ready
        pos: new THREE.Vector3(),
      });
    }
  }

  _buildFallbackPlanetesimals() {
    this._fallbackGeometry = new THREE.IcosahedronGeometry(PLANETESIMAL_RADIUS, 1);
    this._fallbackMaterial = new THREE.MeshBasicMaterial({ color: FALLBACK_ROCK_COLOR });
    const mesh = new THREE.InstancedMesh(this._fallbackGeometry, this._fallbackMaterial, this._bodies.length);
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this._bodyMeshes = [mesh];
    this._fallbackMesh = mesh;
  }

  // ---------------------------------------------------------------------
  // Models
  // ---------------------------------------------------------------------

  async _loadPlanetesimalModel() {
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
    const k = PLANETESIMAL_RADIUS / (Math.max(size.x, size.y, size.z) / 2 || 1);
    const normalise = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));

    this._ownedModelParts = parts;
    this._bodyMeshes = parts.map(({ geometry, material }) => {
      geometry.applyMatrix4(normalise);
      geometry.computeBoundingSphere();
      material.side = THREE.FrontSide;
      const mesh = new THREE.InstancedMesh(geometry, material, this._bodies.length);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    });
    this.root.remove(this._fallbackMesh);
  }

  async _loadSolarSystemModel() {
    const model = await loadModel(SOLAR_SYSTEM_MODEL_URL);
    if (!model || !this._alive) return;

    const planets = PLANETS.map((p) => ({ ...p, node: null, meshes: [], orbitMeshes: [] }));
    const moonMeshes = [];
    const ownedMaterials = [];
    let sunMesh = null;

    const planetFor = (obj) => {
      for (let o = obj; o; o = o.parent) {
        const n = (o.name || '').toLowerCase();
        const p = planets.find((pl) => n.startsWith(pl.key));
        if (p) return { planet: p, node: o };
        if (n.startsWith('moon')) return { moon: true };
        if (n.startsWith('sun')) return { sun: true };
      }
      return {};
    };

    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;
      const owner = planetFor(obj);
      const isOrbitPath = /bezier.*001|beziercircle001/i.test(obj.parent?.name || '');
      if (isOrbitPath) {
        const m = new THREE.MeshBasicMaterial({ color: ORBIT_COLOR, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
        obj.material = m;
        ownedMaterials.push(m);
        if (owner.planet) owner.planet.orbitMeshes.push(obj);
        else obj.visible = false; // the moon's orbit path would only clutter at this scale
        return;
      }
      if (owner.sun) {
        sunMesh = obj;
        obj.visible = false;
        // Unlit: the Sun is the light source, so it must not be shaded.
        obj.material = new THREE.MeshBasicMaterial({ map: obj.material.map || null, color: obj.material.map ? 0xffffff : 0xffc46b, transparent: true, opacity: 0 });
        ownedMaterials.push(obj.material);
        return;
      }
      if (owner.moon) {
        moonMeshes.push({ mesh: obj, base: obj.scale.clone() });
        return;
      }
      if (owner.planet) {
        owner.planet.meshes.push({ mesh: obj, base: obj.scale.clone() });
        // The planet's own body node (moves along the orbit) is the mesh's parent.
        if (!owner.planet.node || obj.geometry.attributes.position.count > 1500) owner.planet.node = obj.parent;
      }
    });

    // Fit: the Sun to the centre, the outermost planet's orbit -> DISK_OUTER.
    const wrapper = new THREE.Group();
    wrapper.add(model.scene);
    wrapper.updateMatrixWorld(true);
    const sunPos = new THREE.Vector3();
    if (sunMesh) sunMesh.getWorldPosition(sunPos);
    let maxR = 0;
    for (const p of planets) {
      if (!p.node) continue;
      p.node.getWorldPosition(this._tmpV);
      maxR = Math.max(maxR, this._tmpV.distanceTo(sunPos));
    }
    model.scene.position.sub(sunPos);
    wrapper.scale.setScalar(DISK_OUTER / (maxR || 1));
    this.root.add(wrapper);
    wrapper.updateMatrixWorld(true);
    if (sunMesh) {
      // The model's Sun would swallow Mercury's orbit at this scale: size it to the protosun.
      const s = new THREE.Vector3();
      sunMesh.getWorldScale(s);
      sunMesh.scale.multiplyScalar((PROTOSUN_RADIUS * GLB_SUN_SHRINK * 1.6) / (s.x || 1));
    }

    // Orbit pivots: each planet's parent node, turned about its local Z.
    const pivots = [];
    for (const p of planets) {
      const pivot = p.node?.parent;
      if (!pivot || !/_pivot$/.test(pivot.name)) continue;
      p.pv = { pivot, base: pivot.quaternion.clone(), speed: ORBIT_BASE_SPEED / Math.sqrt(p.periodYears), phase: 0 };
      pivots.push(p.pv);
    }
    model.scene.traverse((o) => {
      if (o.name === 'moon_pivot') pivots.push({ pivot: o, base: o.quaternion.clone(), speed: ORBIT_BASE_SPEED / Math.sqrt(MOON_PERIOD_YEARS), phase: 0 });
    });
    const mixer = {
      _q: new THREE.Quaternion(),
      _z: new THREE.Vector3(0, 0, 1),
      update(dt) {
        for (const pv of pivots) {
          pv.phase += dt * pv.speed;
          pv.pivot.quaternion.copy(pv.base).multiply(this._q.setFromAxisAngle(this._z, pv.phase));
        }
      },
      stopAllAction() {},
    };
    mixer.update(0);
    wrapper.updateMatrixWorld(true);

    // Each planet's orbit radius (root space) -> assign planetesimals to the nearest one.
    const valid = planets.filter((p) => p.node && p.meshes.length);
    for (const p of valid) {
      p.node.getWorldPosition(this._tmpV);
      this.root.worldToLocal(this._tmpV);
      p.orbitRadius = Math.hypot(this._tmpV.x, this._tmpV.z);
      p.worldPos = new THREE.Vector3();
      p.ndc = new THREE.Vector3();
    }
    for (const b of this._bodies) {
      let best = -1;
      let bestD = Infinity;
      valid.forEach((p, j) => {
        const d = Math.abs(p.orbitRadius - b.radius);
        if (d < bestD) { bestD = d; best = j; }
      });
      b.target = best;
    }

    // Orbits "form" as soft bands traced behind each planet (inner ones
    // first). Each band lives in its planet's own orbital frame, so it is
    // centred and inclined exactly like the planet's real path.
    this._details = [];
    const rand = createSeededRandom(12000012);
    const wScale = new THREE.Vector3();
    valid.forEach((p, j) => {
      if (!p.pv) return;
      const pivot = p.pv.pivot;
      const holder = new THREE.Object3D();
      holder.position.copy(pivot.position);
      holder.quaternion.copy(p.pv.base);
      holder.scale.copy(pivot.scale);
      pivot.parent.add(holder);
      holder.updateMatrixWorld(true);
      holder.getWorldScale(wScale);
      const lp = p.node.position;
      const r = Math.hypot(lp.x, lp.y);
      const ribbon = new OrbitRibbon(r, ORBIT_WIDTH / (wScale.x || 1), ORBIT_COLOR.clone().multiplyScalar(1.5));
      ribbon.mesh.position.z = lp.z;
      holder.add(ribbon.mesh);
      p.ribbon = ribbon;
      p.angle0 = Math.atan2(lp.y, lp.x);
      p.orbitDelay = 0.04 * j;
      this._details.push(ribbon);
    });

    // Rings, atmospheres and spin (PlanetDetails.js).
    const ringSpecs = {
      saturn: { tilt: 26.7, rings: true, rock: { count: this._narrow ? 600 : 1100, inner: 1.25, outer: 2.3, thickness: 0.03, size: 0.035, tint: new THREE.Color(0.86, 0.8, 0.7) } },
      jupiter: { tilt: 3.1, rock: { count: 110, inner: 1.4, outer: 1.85, thickness: 0.02, size: 0.018, tint: new THREE.Color(0.5, 0.42, 0.34) } },
      uranus: { tilt: 97.8, rock: { count: 200, inner: 1.6, outer: 2.05, thickness: 0.01, size: 0.022, tint: new THREE.Color(0.42, 0.43, 0.46), narrow: 0.85 } },
      neptune: { tilt: 28.3, rock: { count: 220, inner: 1.7, outer: 2.5, thickness: 0.02, size: 0.022, tint: new THREE.Color(0.4, 0.4, 0.45), arcs: 5 } },
    };
    const air = {
      venus: ['#ffe2a8', 0.9], earth: ['#6fb4ff', 1.3], mars: ['#ff9a6a', 0.35], jupiter: ['#ffd9a8', 0.5],
      saturn: ['#ffe9c0', 0.45], uranus: ['#9fe8ff', 0.8], neptune: ['#6f9bff', 0.9],
    };
    const spin = { mercury: 0.05, venus: -0.02, earth: 0.6, mars: 0.58, jupiter: 1.4, saturn: 1.3, uranus: -0.85, neptune: 0.9 };
    for (const p of valid) {
      const body = p.meshes.reduce((a, b) => (a && a.mesh.geometry.attributes.position.count >= b.mesh.geometry.attributes.position.count ? a : b), null)?.mesh;
      p.body = body;
      p.spin = spin[p.key] ?? 0.3;
      if (body && air[p.key]) {
        const atm = createAtmosphere(new THREE.Color(air[p.key][0]), air[p.key][1]);
        body.add(atm.mesh);
        p.atmosphere = atm;
        this._details.push(atm);
      }
      const spec = ringSpecs[p.key];
      if (spec && p.pv) {
        const holder = new THREE.Group(); // counter-turns the orbit so the ring keeps its tilt in space
        const tilt = new THREE.Group();
        tilt.rotation.x = THREE.MathUtils.degToRad(spec.tilt);
        holder.add(tilt);
        p.node.add(holder);
        p.ringHolder = holder;
        if (spec.rings) {
          const rings = createSaturnRings();
          tilt.add(rings.mesh);
          this._details.push(rings);
        }
        const rock = new RockRing({ rand, ...spec.rock });
        tilt.add(rock.points);
        p.rockRing = rock;
        this._details.push(rock);
      }
    }
    this._sunWorld = new THREE.Vector3();
    this._sunView = new THREE.Vector3();
    this._nodeScale = new THREE.Vector3();

    this._solar = { wrapper, mixer, planets: valid, moonMeshes, sunMesh, ownedMaterials };
  }

  // ---------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------

  _handleFormPlanets() {
    this._formRequested = true; // idempotent: later clicks change nothing
  }

  _handleCanvasTap({ ndcX, ndcY }) {
    if (!this._solar || this._formT < 0.85) return;
    let best = null;
    let bestD = TAP_RADIUS_NDC;
    for (const p of this._solar.planets) {
      if (p.ndc.z > 1) continue; // behind the camera
      const d = Math.hypot(p.ndc.x - ndcX, p.ndc.y - ndcY);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) {
      if (this._selectedPlanet) {
        this._selectedPlanet = null;
        this._eventBus.emit('planet:deselected');
      }
      return;
    }
    this._selectedPlanet = best;
    this._eventBus.emit('planet:selected', {
      name: best.name,
      relativeOrbitalPeriodYears: best.periodYears,
      ndcX: best.ndc.x,
      ndcY: best.ndc.y,
    });
  }

  // ---------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------

  update(deltaTime, context) {
    const { state } = context;
    const speed = state.playbackSpeed;
    const progress = state.epochProgress;
    const arriveT = easeInOutCubic(span(progress, 0, ARRIVE_END));

    if (!this._formRequested && progress >= AUTO_FORM_AT) this._formRequested = true;
    if (this._formRequested && !this._formAnnounced) {
      this._formAnnounced = true;
      this._eventBus.emit('scene:planets-forming'); // UI retires the Form Planets chip
    }
    if (this._formRequested) this._formElapsed += deltaTime * speed;
    const formT = clamp(this._formElapsed / FORMATION_SEC, 0, 1);
    this._formT = formT;

    this._orbitTime += deltaTime * speed;
    this._dtScaled = deltaTime * speed;

    if (this._solar) {
      this._solar.mixer.update(formT > 0 ? deltaTime * speed : 0);
      this._solar.wrapper.updateMatrixWorld(true);
    }

    this._updateGas(arriveT, formT);
    // Gas and dust: carried over from epoch 11, cleared by the young Sun as planets form.
    // As it clears, the disk is blown outward by the young Sun's wind.
    this._nursery.group.scale.setScalar(1.24 * (1 + 0.18 * easeInOutCubic(span(formT, 0.15, 0.95))));
    this._nursery.update({
      collapse: 1,
      mature: 1,
      dt: deltaTime,
      viewportHeight: window.innerHeight * Math.min(window.devicePixelRatio, 2),
      fade: 0.65 * (1 - span(formT, 0.12, 0.95) ** 1.5), // the thick gas-and-dust disk clears completely
      jets: 0,
    });
    this._updateSun(formT);
    this._updatePlanets(formT);
    this._updateBodies(arriveT, formT);
    this._updateCamera(deltaTime, formT);
    this._updatePlanetScreenPositions();
  }

  _updateGas(arriveT, formT) {
    const pos = this._gas.geometry.attributes.position.array;
    const col = this._gas.geometry.attributes.color.array;
    for (let i = 0; i < this._gasCount; i++) {
      const i3 = i * 3;
      const r = this._gasRadius[i];
      const a = this._gasAngle0[i] + KEPLER_SPEED * Math.pow(r, -1.5) * this._orbitTime;
      pos[i3] = Math.cos(a) * r;
      pos[i3 + 1] = this._gasHeight[i];
      pos[i3 + 2] = Math.sin(a) * r;
      const heat = clamp(1 - (r - DISK_INNER) / (DISK_OUTER - DISK_INNER), 0, 1);
      this._color.copy(DISK_COLD_COLOR).lerp(DISK_HOT_COLOR, heat * heat);
      col[i3] = this._color.r;
      col[i3 + 1] = this._color.g;
      col[i3 + 2] = this._color.b;
    }
    this._gas.geometry.attributes.position.needsUpdate = true;
    this._gas.geometry.attributes.color.needsUpdate = true;
    // Gas clears as planets form (swept up, blown away by the young Sun).
    this._gasMaterial.opacity = 0.85 * arriveT * (1 - 0.9 * easeInOutCubic(span(formT, 0.15, 0.85)));
  }

  _updateSun(formT) {
    const swap = this._solar?.sunMesh ? easeInOutCubic(span(formT, 0.7, 1)) : 0;
    this._sunMaterial.color.copy(SUN_CORE_COLOR);
    this._sunMaterial.opacity = 1 - swap;
    this._sunCore.visible = swap < 1;
    this._sunGlow.scale.setScalar(PROTOSUN_RADIUS * 7.5);
    this._sunGlowMaterial.opacity = 0.6; // bloom adds the rest
    this._sunLight.intensity = SUN_LIGHT_INTENSITY;
    if (this._solar?.sunMesh) {
      const sun = this._solar.sunMesh;
      // Grow in rather than fade: a half-transparent dark texture over the
      // glow read as a black disc.
      if (!sun.userData.baseScale) sun.userData.baseScale = sun.scale.clone();
      sun.visible = swap > 0;
      sun.material.opacity = 1;
      sun.material.transparent = false;
      sun.scale.copy(sun.userData.baseScale).multiplyScalar(Math.max(1e-4, swap));
    }
  }

  _updatePlanets(formT) {
    if (!this._solar) return;
    this._viewportH = window.innerHeight * Math.min(window.devicePixelRatio, 2);
    if (this._solar.sunMesh) this._solar.sunMesh.getWorldPosition(this._sunWorld);
    else this.root.getWorldPosition(this._sunWorld);
    this._camera.updateMatrixWorld();
    this._sunView.copy(this._sunWorld).applyMatrix4(this._camera.matrixWorldInverse);
    const growT = easeInOutCubic(span(formT, 0.25, 0.9));
    const orbitT = easeInOutCubic(span(formT, 0.55, 1));
    for (const p of this._solar.planets) {
      for (const { mesh, base } of p.meshes) mesh.scale.copy(base).multiplyScalar(Math.max(1e-4, growT));
      // Newly assembled planets are molten from all the impacts, then cool.
      const heat = growT * (1 - easeInOutCubic(span(formT, 0.65, 1)));
      for (const { mesh } of p.meshes) {
        const m = mesh.material;
        if (m && m.emissive) {
          if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
          m.emissive.copy(m.userData.baseEmissive).lerp(HOT_PLANET_COLOR, heat * 0.85);
        }
      }
      p.node.getWorldPosition(p.worldPos);
      if (p.ribbon) {
        // Trace the orbit behind the planet: a band that grows to a full ring.
        const t = easeInOutCubic(span(formT, 0.5 + p.orbitDelay, 0.9 + p.orbitDelay * 0.5));
        p.ribbon.mesh.rotation.z = p.pv.phase + p.angle0;
        p.ribbon.update(t, 0.9 * Math.min(1, t * 3));
      }
      // Spin on its axis; rings keep their tilt fixed in space.
      if (p.body) p.body.rotation.z += this._dtScaled * p.spin;
      if (p.atmosphere) {
        p.atmosphere.material.uniforms.uSunWorld.value.copy(this._sunWorld);
        p.atmosphere.material.uniforms.uGrow.value = growT * (1 - heat);
      }
      if (p.ringHolder) {
        p.ringHolder.rotation.z = -p.pv.phase;
        p.ringHolder.scale.setScalar(Math.max(1e-4, growT));
        p.node.getWorldScale(this._nodeScale);
        p.rockRing.update(growT, this._viewportH, this._sunView, this._nodeScale.x);
      }
    }
    for (const { mesh, base } of this._solar.moonMeshes) mesh.scale.copy(base).multiplyScalar(Math.max(1e-4, easeInOutCubic(span(formT, 0.7, 1))));
  }

  _updateBodies(arriveT, formT) {
    const m = this._tmpM;
    let i = 0;
    for (const b of this._bodies) {
      // Form Planets speeds the planetesimals up (gravity of the growing
      // planets stirs them), so they hit harder and shatter.
      const smashAt = b.mergeDelay * 1.6 + SMASH_AFTER;
      const ramp = formT > 0 ? span(formT, smashAt - SMASH_AFTER * 1.8, smashAt) : 0;
      b.extraAngle = (b.extraAngle || 0) + this._dtScaled * KEPLER_SPEED * Math.pow(b.radius, -1.5) * 4 * ramp * ramp;
      const a = b.angle0 + KEPLER_SPEED * Math.pow(b.radius, -1.5) * this._orbitTime + b.extraAngle;
      b.pos.set(Math.cos(a) * b.radius, b.height, Math.sin(a) * b.radius);

      let scale = arriveT * b.size;
      // Accretion: each planetesimal speeds toward the planet forming on
      // its orbit, smashes in a collision (flash + hot debris), and the
      // debris then falls onto the growing planet.
      const life = (formT - smashAt) / BURST_LIFE;
      let target = null;
      if (this._solar && b.target >= 0) {
        target = this.root.worldToLocal(this._burstTarget.copy(this._solar.planets[b.target].worldPos));
      }
      if (formT > 0 && formT < smashAt) {
        const t = span(formT, smashAt - SMASH_AFTER, smashAt);
        if (target) b.pos.lerp(target, 0.35 * t * t);
        this._burstOrigins[i].copy(b.pos);
      } else if (formT >= smashAt) {
        scale = 0; // broken up
      }
      this._bursts.set(i, this._burstOrigins[i], target, formT > 0 ? life : 0);

      this._tmpQ.setFromAxisAngle(b.spinAxis, this._orbitTime * b.spinRate * 3);
      this._tmpS.setScalar(Math.max(1e-4, scale));
      m.compose(b.pos, this._tmpQ, this._tmpS);
      for (const mesh of this._bodyMeshes) mesh.setMatrixAt(i, m);
      i++;
    }
    for (const mesh of this._bodyMeshes) mesh.instanceMatrix.needsUpdate = true;
    this._bursts.commit();
  }

  _updateCamera(deltaTime, formT) {
    const target = this._tmpV.copy(CAMERA_DISK);
    if (formT > 0) {
      // Ease back and lower a little: the whole system fits, and the
      // oblique view gives the orbits real depth.
      const e = easeInOutCubic(formT);
      target.lerp(CAMERA_FINAL, e);
    }
    if (this._narrow) target.multiplyScalar(CAMERA_NARROW_FACTOR + 0.35 * easeInOutCubic(formT)); // portrait: room for Neptune's orbit
    const k = 1 - Math.exp(-deltaTime / CAMERA_FOLLOW_SEC);
    this._camera.position.lerp(target, k);
    this._camera.lookAt(0, 0, 0);
  }

  _updatePlanetScreenPositions() {
    if (!this._solar) return;
    this._camera.updateMatrixWorld();
    for (const p of this._solar.planets) p.ndc.copy(p.worldPos).project(this._camera);
    if (this._selectedPlanet) {
      this._eventBus.emit('planet:label-position', { ndcX: this._selectedPlanet.ndc.x, ndcY: this._selectedPlanet.ndc.y });
    }
  }

  // ---------------------------------------------------------------------
  // Exit
  // ---------------------------------------------------------------------

  exit() {
    this._alive = false;
    this._bursts.dispose();
    this._nursery.dispose();
    for (const unsubscribe of this._unsubscribers) unsubscribe();
    if (this._selectedPlanet) this._eventBus.emit('planet:deselected');

    this._gas.geometry.dispose();
    this._gasMaterial.dispose();
    this._glowTexture.dispose();
    this._sunGeometry.dispose();
    this._sunMaterial.dispose();
    this._sunGlowMaterial.dispose();
    this._fallbackGeometry.dispose();
    this._fallbackMaterial.dispose();
    this._sunLight.dispose();
    if (this._ownedModelParts) {
      for (const { geometry, material } of this._ownedModelParts) {
        geometry.dispose(); // baked clone
        material.dispose(); // clone; textures stay with the model cache
      }
    }
    if (this._solar) {
      this._solar.mixer.stopAllAction();
      for (const m of this._solar.ownedMaterials) m.dispose();
      for (const d of this._details ?? []) d.dispose();
      this._solar = null;
    }
  }
}
