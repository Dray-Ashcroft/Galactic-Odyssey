/**
 * scenes/epochs/AtomFormationScene.js
 * ------------------------------------------------------------------
 * The dedicated scene for 'atom-formation' (index 2), replacing
 * PlaceholderScene. Follows the standard enter()/update()/exit()
 * contract from BaseScene exactly — `this.root` is the THREE.Group
 * BaseScene's constructor already creates; nothing here creates a
 * second THREE.Scene or THREE.Camera, and SceneManager remains solely
 * responsible for adding/removing `this.root`.
 *
 * EDUCATIONAL PURPOSE (Class 12 level, explicitly simplified):
 * Shows nucleus + six electrons revolving across three mutually
 * perpendicular planes (horizontal/XY, vertical/XZ, transverse/YZ) as
 * the primary, camera-centered atom, plus three smaller illustrative
 * atoms of increasing complexity (1, 2, then 4 electrons) for the
 * "several atoms form" narrative. Nucleon counts are for visual
 * variety only, not specific elements — see AtomFormationData.js.
 *
 * WHY ELECTRONS ARE ON ROTATING PATHS HERE (unlike other scenes):
 * Earlier this scene used diffuse probability clouds specifically to
 * avoid the "planets on fixed orbits" look. That was deliberately
 * replaced, on explicit request, with this classic 3-plane revolving
 * model — closer to the simplified Bohr-style diagrams actually used
 * in NCERT Class 11/12 chemistry as a stepping stone before quantum
 * orbitals. This is a conscious, explicitly-requested exception to
 * the "no fixed circular paths" principle other scenes in this
 * project still follow (CosmicWebScene, EarlyUniverseScene, etc.) —
 * not an inconsistency. It's why the epoch summary (data/epochs.js)
 * carries an explicit caveat about quantum orbitals vs. fixed paths;
 * don't remove that caveat if this file changes again.
 *
 * COSMIC-TIME BEHAVIOR vs. REAL-TIME BEHAVIOR — two separate clocks,
 * on purpose:
 *   - `context.state.epochProgress` (the scientific timeline) drives
 *     `resolveAtomPhase()`: whether an atom's nucleus/electron-system
 *     has "formed" yet, and their overall opacity/scale.
 *   - A local `this._elapsed` (real seconds, accumulated every frame
 *     regardless of play/pause — the same technique every scene in
 *     this project already uses for camera easing and ambient
 *     rotation) drives each electron's ANGLE via
 *     `resolveElectronPosition()`. Electrons keep revolving smoothly
 *     once visible; nothing about their angle is tied to cosmic time.
 *
 * PERFORMANCE:
 * Nucleons (~19 total across 4 atoms) and electrons (13 total) each
 * use one shared THREE.InstancedMesh — no per-particle Mesh objects.
 * Static orbital guide rings are THREE.LineLoop geometry (built once,
 * never re-tessellated), at most 6 total across all 4 atoms, now kept
 * quite faint — the dynamic comet-tail trail (`_trailPoints`, ONE
 * shared THREE.Points buffer covering every electron's recent path,
 * ~130 points total) is what actually reads as motion; the ring is
 * just a faint guide to the full path. All typed arrays are allocated
 * once in enter() and mutated in place in update().
 *
 * PROFESSIONAL-POLISH ADDITIONS (see AtomFormationData.js for the math):
 *  - Comet-tail trails: each electron's last ~0.4s of motion, fading
 *    with age, computed fresh every frame from the SAME position
 *    formula the electron itself uses (`resolveElectronTrail()`) — no
 *    history buffer, so it can never drift out of sync with the
 *    electron's actual path.
 *  - Settle pulse: a brief, tasteful brightness rise as each atom's
 *    electron system finishes forming (`resolveSettlePulse()`) — a
 *    storytelling flourish, not a physical claim that anything
 *    actually flashes when an electron becomes bound.
 *  - Electron revolution speed was slowed for this pass (see
 *    BASE_ANGULAR_SPEED in AtomFormationData.js) — easier to visually
 *    track, less "fast toy spin," more documentary-paced.
 *
 * GLB HERO ATOM (assets/models/atom.glb):
 * The primary, camera-centred atom is replaced by an animated GLB
 * (3 protons, 3 neutrons, 3 electrons: lithium-6, one of the light
 * nuclei made in Big Bang nucleosynthesis). It loads asynchronously;
 * until it arrives, or if it fails, the procedural primary atom is
 * shown instead. Once ready, the procedural primary atom is hidden and
 * the GLB follows the SAME phase values: nucleon nodes scale with
 * `nucleusScale`, electron nodes with `electronSystemT` (+ settle
 * pulse), trails fade with `electronSystemT`. Its materials are
 * recoloured to this scene's proton/neutron/electron palette.
 * Model: "Particle Atom (Loop Animaton)" by ulilalkhaq4, CC-BY-4.0.
 *
 * GLB HYDROGEN + ELECTRON CAPTURE (assets/models/hydrogen.glb):
 * The 1-proton atom is replaced by a hydrogen GLB (proton + one
 * electron orbit; an electron bead is added on the orbit so its motion
 * reads). Its orbit starts wide and faint and tightens/brightens with
 * that atom's `electronSystemT` — a free electron being captured by a
 * proton. Model: "1 - Hydrogen" by giacomoalbani, CC-BY-4.0.
 *
 * STORY TIMING (AtomFormationData.js + CAMERA_KEYS):
 * free protons/neutrons in hot plasma -> ~3 min: they FUSE into
 * deuterium, helium-4 and lithium-6 nuclei (camera on helium) -> a long
 * foggy plasma era -> helium (and lithium) nuclei capture electrons first (camera on
 * lithium) -> ~380,000 yr: hydrogen captures its electron last (camera
 * ends on hydrogen, by far the most common atom).
 *
 * ARCHITECTURAL BOUNDARIES:
 * This scene never calls simulationState.set(...), never reaches into
 * another scene, and keeps no module-level/global state — everything
 * it owns lives on `this`, created in enter() and disposed in exit().
 */
import * as THREE from 'three';
import { surrealPoints } from '../../utils/surreal.js';
import { createParticleMaterial } from '../../utils/particleMaterial.js';
import { getSoftPointTexture, SOFT_POINT_SIZE_BOOST } from '../../utils/softPoint.js';
import { PALETTE } from '../../data/palette.js';
import { BaseScene } from '../BaseScene.js';
import { loadModel } from '../../utils/modelLoader.js';
import { createSeededRandom } from '../../utils/seededRandom.js';
import { ElectronHaze, BurstField, FirstLight } from './AtomEffects.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';
import { generateAtomPopulation, resolveAtomPhase, resolveElectronPosition, resolveElectronTrail, resolveSettlePulse, TRAIL_SEGMENT_COUNT } from './AtomFormationData.js';

const PROTON_COLOR = PALETTE.proton; // shared across epochs (data/palette.js)
const NEUTRON_COLOR = PALETTE.neutron;
const ELECTRON_COLOR = PALETTE.electron;
const FUSION_FLASH_COLOR = new THREE.Color('#fff0c8'); // energy released as nuclei lock together
const CAPTURE_FLASH_COLOR = new THREE.Color('#bfe2ff');
const PHOTON_COLOR = new THREE.Color('#ffd6a8'); // the light given off: today's CMB
const TRAIL_COLOR = new THREE.Color('#3d7aa8'); // dimmer than the electrons themselves - subtle, not thick/bright

const CAMERA_TARGET_POSITION = new THREE.Vector3(1.3, 0.95, 2.5); // close, framing the primary atom clearly on a phone screen
const PLASMA_ELECTRONS = 420;
const PLASMA_PHOTONS = 380;
const PLASMA_BOX = { minX: -6.5, maxX: 2.0, halfY: 2.2, halfZ: 1.6 };
const ELECTRON_CLOUD_RADIUS = 0.48; // soft glow around each atom: where its electron(s) are likely to be
const ELECTRON_CLOUD_OPACITY = 0.07; // now just a soft underglow: the speckled ElectronHaze carries the cloud
const PLASMA_LIGHT_COLOR = new THREE.Color('#ffcf9a'); // trapped light: warm, like the CMB's origin
const PLASMA_OPACITY = 0.75;
const PLASMA_CLEAR_START = 0.68; // hydrogen starts capturing electrons (~150,000 yr)...
const PLASMA_CLEAR_END = 0.95; // ...and the fog has cleared by ~380,000 yr
const FUSION_SPREAD = 0.75; // how far free nucleons roam from their nucleus before fusing
const FUSION_JITTER = 0.12; // thermal jiggle while free
const CAMERA_LOOKAT = new THREE.Vector3(0, 0, 0); // the primary atom sits at the origin
const CAMERA_EASE_TIME_CONSTANT = 1.3;

const ATOM_MODEL_URL = 'assets/models/atom.glb';
const HYDROGEN_MODEL_URL = 'assets/models/hydrogen.glb';
const HYDROGEN_ORBIT_RADIUS = 0.36; // just outside the procedural inner shell (0.32)
const HYDROGEN_CAPTURE_START_SCALE = 2.6; // orbit starts this much wider while the electron is still free
const HYDROGEN_CAMERA_OFFSET = new THREE.Vector3(0.75, 0.55, 1.45); // close framing on the hydrogen atom
const HELIUM_CAMERA_OFFSET = new THREE.Vector3(0.9, 0.7, 2.1); // a little wider: free nucleons roam before fusing
const WIDE_LOOK = new THREE.Vector3(-2.25, 0, 0); // centre of the four atoms
const WIDE_OFFSET = new THREE.Vector3(0.6, 1.4, 6.2);
// Camera story (epoch progress): plasma overview -> helium fusing ->
// overview while the Universe is still a glowing fog -> lithium
// capturing electrons -> hydrogen, the last and most common atom.
const CAMERA_KEYS = [
  { p: 0.0, shot: 'wide' },      // lone protons (hydrogen nuclei) + neutrons
  { p: 0.08, shot: 'wide' },
  { p: 0.12, shot: 'helium' },   // ~3 min: fusion into helium
  { p: 0.3, shot: 'helium' },
  { p: 0.36, shot: 'wide' },     // long foggy era
  { p: 0.44, shot: 'wide' },
  { p: 0.48, shot: 'hero' },     // helium/lithium capture electrons first
  { p: 0.62, shot: 'hero' },
  { p: 0.68, shot: 'hydrogen' }, // hydrogen last - and it gets the longest look
  { p: 1.0, shot: 'hydrogen' },
];
const ATOM_MODEL_RADIUS = 0.62; // outer extent of the GLB's electron paths, matched to the procedural outer shell (0.58)
const ATOM_MODEL_ELECTRON_SIZE = 0.65; // GLB electrons are oversized next to its nucleus; shrunk to read as lighter particles
const ATOM_MODEL_TIME_SCALE = 0.6; // slows the GLB's built-in loop to this scene's documentary pace

function buildTrailRing(plane, radius) {
  const segments = 64;
  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    let px, py, pz;
    if (plane === 'horizontal') {
      px = x; py = y; pz = 0;
    } else if (plane === 'vertical') {
      px = x; py = 0; pz = y;
    } else {
      px = 0; py = x; pz = y;
    }
    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Additive: a guide line must only ever brighten. With normal blending a
  // dim line over the bright electron cloud drew as a dark arc.
  const material = new THREE.LineBasicMaterial({ color: TRAIL_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  return new THREE.LineLoop(geometry, material);
}

export class AtomFormationScene extends BaseScene {
  enter(context) {
    const { camera } = context;

    this._population = generateAtomPopulation();

    this._buildNucleons();
    this._buildElectrons();
    this._buildTrails();
    this._buildTrailArcs();
    this._buildPlasma();
    this._buildElectronClouds();

    // Extra physics visuals (AtomEffects.js).
    const narrow = window.innerWidth < 640 || window.innerHeight > window.innerWidth;
    const fxRand = createSeededRandom(30300303);
    this._haze = new ElectronHaze(this._population.atoms, fxRand, narrow ? 700 : 1100, 0.15);
    this._bursts = new BurstField(96);
    this._firstLight = new FirstLight(PLASMA_BOX, fxRand, narrow ? 170 : 300);
    this.root.add(this._haze.points, this._bursts.points, this._firstLight.points);
    this._sparkDirs = this._population.atoms.map(() => Array.from({ length: 7 }, () => {
      const u = fxRand() * 2 - 1;
      const phi = fxRand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      return new THREE.Vector3(s * Math.cos(phi), u, s * Math.sin(phi));
    }));
    this._photonDirs = this._population.atoms.map(() => new THREE.Vector3(fxRand() - 0.5, (fxRand() - 0.5) * 0.6, fxRand() - 0.5).normalize());
    this._buildAbundanceCounter();

    this._cameraStartPosition = camera.position.clone();
    this._cameraEaseElapsed = 0;
    this._elapsed = 0;

    this._primaryIndex = this._population.atoms.findIndex((a) => a.isPrimary);
    this._hydrogenIndex = this._population.atoms.findIndex((a) => a.protons === 1);
    this._hiddenAtoms = new Set(); // procedural atoms currently replaced by a GLB
    this._modelActive = false;
    this._hydrogen = null;
    this._alive = true;
    this._camTarget = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camTmp = new THREE.Vector3();
    this._camTmp2 = new THREE.Vector3();
    this._heliumIndex = this._population.atoms.findIndex((a) => a.protons === 2);
    this._loadHeroModel();
    if (this._hydrogenIndex >= 0) this._loadHydrogenModel();
  }

  async _loadHydrogenModel() {
    const model = await loadModel(HYDROGEN_MODEL_URL);
    if (!model || !this._alive) return;

    const materials = [];
    let ringNode = null;
    let protonNode = null;
    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const isProton = obj.geometry.attributes.position.count < 1000; // small sphere vs. 3k-vertex orbit ring
      const material = isProton
        ? createParticleMaterial({ color: PROTON_COLOR, rim: 0.7 })
        : new THREE.MeshBasicMaterial({ color: ELECTRON_COLOR, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      obj.material = material;
      obj.frustumCulled = false;
      materials.push(material);
      if (isProton) protonNode = obj;
      else ringNode = obj;
    });
    if (!ringNode || !protonNode) return;

    // The ring mesh already contains a small electron sphere (vertices
    // that sit off the thin orbit tube). Find it, and overlay a bright
    // bead exactly there so the electron reads in ELECTRON_COLOR while
    // the orbit itself stays a faint guide.
    ringNode.geometry.computeBoundingBox();
    const ringBox = ringNode.geometry.boundingBox;
    const ringRadius = (ringBox.max.y - ringBox.min.y) / 2; // y span is symmetric; x includes the electron bulge
    const pos = ringNode.geometry.attributes.position;
    const beadCenter = new THREE.Vector3();
    let beadCount = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.hypot(Math.hypot(x, y) - ringRadius, z) > ringRadius * 0.012) {
        beadCenter.x += x; beadCenter.y += y; beadCenter.z += z;
        beadCount++;
      }
    }
    if (beadCount) beadCenter.divideScalar(beadCount);
    else beadCenter.set(ringRadius, 0, 0);
    const beadGeometry = new THREE.SphereGeometry(ringRadius * 0.038, 16, 12);
    const beadMaterial = createParticleMaterial({ color: ELECTRON_COLOR, rim: 1.2 });
    const bead = new THREE.Mesh(beadGeometry, beadMaterial);
    bead.position.copy(beadCenter);
    ringNode.add(bead);
    materials.push(beadMaterial);

    // Fit: orbit radius -> HYDROGEN_ORBIT_RADIUS, centred on the atom-0 slot.
    const wrapper = new THREE.Group();
    const inner = new THREE.Group(); // scaled for the capture effect
    inner.add(model.scene);
    wrapper.add(inner);
    wrapper.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(ringNode);
    const size = box.getSize(new THREE.Vector3());
    model.scene.position.sub(box.getCenter(new THREE.Vector3()));
    const fit = HYDROGEN_ORBIT_RADIUS / (Math.max(size.x, size.y, size.z) / 2 || 1);
    wrapper.scale.setScalar(fit);
    const p = this._population.atoms[this._hydrogenIndex].position;
    wrapper.position.set(p.x, p.y, p.z);

    const mixer = new THREE.AnimationMixer(model.scene);
    if (model.animations[0]) {
      const action = mixer.clipAction(model.animations[0]);
      action.timeScale = 0.5;
      action.play();
    }

    // Keep the electron bead (on the ring) and proton at readable sizes
    // even when the ring is drawn wide during capture.
    this._hydrogen = { wrapper, inner, ringNode, protonNode, bead, beadGeometry, materials, mixer, ringMaterial: ringNode.material };
    this.root.add(wrapper);
    this._hiddenAtoms.add(this._hydrogenIndex);
  }

  _updateHydrogen(deltaTime) {
    const h = this._hydrogen;
    if (!h) return;
    const phase = this._phasesCache[this._hydrogenIndex];
    h.mixer.update(deltaTime);

    const e = phase.electronSystemT;
    // Orbit tightens from wide (free electron) to bound.
    const orbitScale = HYDROGEN_CAPTURE_START_SCALE + (1 - HYDROGEN_CAPTURE_START_SCALE) * e;
    h.inner.scale.setScalar(orbitScale);
    // Counter-scale proton and bead so only the orbit changes size.
    h.protonNode.scale.setScalar(Math.max(0.0001, phase.nucleusScale) / orbitScale);
    const pulse = resolveSettlePulse(e);
    h.bead.scale.setScalar((1 + pulse * 0.6) / orbitScale);
    h.bead.visible = phase.nucleusScale > 0.5;
    h.ringMaterial.opacity = 0.1 + 0.22 * e; // a faint guide, not a drawn track
  }

  async _loadHeroModel() {
    const model = await loadModel(ATOM_MODEL_URL);
    if (!model || !this._alive) return; // failed (fallback stays) or epoch already left

    const nucleonNodes = []; // { node, baseScale }
    const electronNodes = [];
    const trailMaterials = [];
    const ownedMaterials = [];

    model.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const name = obj.material?.name || '';
      let material;
      if (name === 'Proton' || name === 'Neutron') {
        material = createParticleMaterial({ color: name === 'Proton' ? PROTON_COLOR : NEUTRON_COLOR, rim: 0.7 });
        nucleonNodes.push({ node: obj.parent, baseScale: obj.parent.scale.x });
      } else if (name === 'Electron') {
        material = createParticleMaterial({ color: ELECTRON_COLOR, rim: 1.2 });
        electronNodes.push({ node: obj.parent, baseScale: obj.parent.scale.x * ATOM_MODEL_ELECTRON_SIZE });
      } else {
        // Particle trail ribbon: keep its gradient texture, tint it, glow additively.
        material = new THREE.MeshBasicMaterial({
          map: obj.material.map || null,
          color: ELECTRON_COLOR,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        trailMaterials.push(material);
      }
      obj.material = material;
      obj.frustumCulled = false; // animated nodes move outside the static bounds
      ownedMaterials.push(material);
    });

    // Normalise size: fit the model's outer extent to ATOM_MODEL_RADIUS, centred on the primary atom.
    const wrapper = new THREE.Group();
    wrapper.add(model.scene);
    wrapper.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = ATOM_MODEL_RADIUS / (Math.max(size.x, size.y, size.z) / 2 || 1);
    model.scene.position.sub(center);
    wrapper.scale.setScalar(scale);
    const p = this._population.atoms[this._primaryIndex].position;
    wrapper.position.set(p.x, p.y, p.z);

    this._mixer = new THREE.AnimationMixer(model.scene);
    if (model.animations[0]) {
      const action = this._mixer.clipAction(model.animations[0]);
      action.timeScale = ATOM_MODEL_TIME_SCALE;
      action.play();
    }

    this._model = { wrapper, nucleonNodes, electronNodes, trailMaterials, ownedMaterials };
    this.root.add(wrapper);
    this._modelActive = true;
    this._hiddenAtoms.add(this._primaryIndex);
  }

  _buildNucleons() {
    const atoms = this._population.atoms;
    let totalNucleons = 0;
    for (const atom of atoms) totalNucleons += atom.nucleons.length;

    const geometry = new THREE.SphereGeometry(0.026, 20, 14); // smooth, not faceted
    const material = createParticleMaterial({ opacity: 0.97, rim: 0.7 }); // lit + rim glow, not a flat sticker
    this._nucleonMesh = new THREE.InstancedMesh(geometry, material, totalNucleons);
    this._nucleonMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(totalNucleons * 3), 3);
    this._nucleonDummy = new THREE.Object3D();

    this._nucleonAtomIndex = new Int32Array(totalNucleons);
    this._nucleonLocalPos = new Float32Array(totalNucleons * 3);
    this._nucleonIsProton = new Uint8Array(totalNucleons);

    let cursor = 0;
    atoms.forEach((atom, atomIndex) => {
      for (const nucleon of atom.nucleons) {
        this._nucleonAtomIndex[cursor] = atomIndex;
        this._nucleonLocalPos[cursor * 3] = nucleon.x;
        this._nucleonLocalPos[cursor * 3 + 1] = nucleon.y;
        this._nucleonLocalPos[cursor * 3 + 2] = nucleon.z;
        this._nucleonIsProton[cursor] = nucleon.isProton ? 1 : 0;
        cursor++;
      }
    });

    this.root.add(this._nucleonMesh);
  }

  _buildElectrons() {
    const atoms = this._population.atoms;
    let totalElectrons = 0;
    for (const atom of atoms) totalElectrons += atom.electrons.length;

    // Small bright glowing spheres, distinct from the (smaller, dimmer) nucleons.
    const geometry = new THREE.SphereGeometry(0.03, 16, 12); // smaller than before: electrons are far lighter than nucleons
    const material = createParticleMaterial({ color: ELECTRON_COLOR, opacity: 0.97, rim: 1.2 });
    this._electronMesh = new THREE.InstancedMesh(geometry, material, totalElectrons);
    this._electronDummy = new THREE.Object3D();

    this._electronAtomIndex = new Int32Array(totalElectrons);
    this._electronRefs = new Array(totalElectrons); // the electron data record itself, for angle resolution

    let cursor = 0;
    atoms.forEach((atom, atomIndex) => {
      for (const electron of atom.electrons) {
        this._electronAtomIndex[cursor] = atomIndex;
        this._electronRefs[cursor] = electron;
        cursor++;
      }
    });

    this.root.add(this._electronMesh);
  }

  _buildTrails() {
    // One ring per DISTINCT plane actually used by each atom (not per
    // electron - a plane's two electrons share one ring). Radius comes
    // from an actual electron on that plane, not a hardcoded constant,
    // so a ring is always correct for whichever shell uses that plane.
    // Kept faint - a "this is the full path" guide now that the
    // brighter comet-tail trail (_buildTrailArcs below) is the
    // prominent, moving element.
    this._trails = []; // { line, atomIndex }
    this._population.atoms.forEach((atom, atomIndex) => {
      const planesUsed = [...new Set(atom.electrons.map((e) => e.plane))];
      for (const plane of planesUsed) {
        const radius = atom.electrons.find((e) => e.plane === plane).radius;
        const ring = buildTrailRing(plane, radius);
        const atomPos = atom.position;
        ring.position.set(atomPos.x, atomPos.y, atomPos.z);
        this._trails.push({ line: ring, atomIndex });
        this.root.add(ring);
      }
    });
  }

  _buildTrailArcs() {
    // One shared Points buffer for every electron's comet-tail trail -
    // TRAIL_SEGMENT_COUNT points per electron, fading with age.
    // Positions/colors are fully recomputed each frame in
    // _updateTrailArcs() via resolveElectronTrail(), so only the
    // buffer sizing happens here.
    const atoms = this._population.atoms;
    let totalElectrons = 0;
    for (const atom of atoms) totalElectrons += atom.electrons.length;
    const totalPoints = totalElectrons * TRAIL_SEGMENT_COUNT;

    const positions = new Float32Array(totalPoints * 3);
    const colors = new Float32Array(totalPoints * 3);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      map: getSoftPointTexture(), // round soft dots, not squares (utils/softPoint.js)
      size: (0.032) * SOFT_POINT_SIZE_BOOST,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending, // reads as a glow trailing the electron, not a dim dot train
    });
    surrealPoints(material, 'mote', { pulse: 0.12 });

    this._trailPoints = new THREE.Points(geometry, material);
    this.root.add(this._trailPoints);
  }

  update(deltaTime, context) {
    this._elapsed += deltaTime;
    const progress = context.state.epochProgress;

    this._phasesCache = this._population.atoms.map((atom) => resolveAtomPhase(atom, progress));

    this._updateNucleons();
    this._updateElectrons();
    this._updateTrails();
    this._updateTrailArcs();
    this._updateHeroModel(deltaTime);
    this._updateHydrogen(deltaTime);
    this._updatePlasma(progress);
    this._updateElectronClouds();
    this._updateEffects(progress);
    this._updateCamera(deltaTime, context.camera, progress);

    this.root.rotation.y = this._elapsed * 0.01; // slow ambient rotation for depth cues, subtle
  }

  /**
   * The hot plasma before recombination: free electrons (blue) darting
   * around and trapped light (warm glow points) bouncing off them, so
   * the Universe reads as a glowing fog. Both fade as nuclei capture
   * their electrons (PLASMA_CLEAR_START..END), the moment light can
   * travel freely - the origin of the Cosmic Microwave Background.
   */
  _buildPlasma() {
    const n = PLASMA_ELECTRONS + PLASMA_PHOTONS;
    let seed = 4242;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this._plasmaBase = new Float32Array(n * 3);
    this._plasmaPhase = new Float32Array(n);
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      this._plasmaBase[i * 3] = PLASMA_BOX.minX + rand() * (PLASMA_BOX.maxX - PLASMA_BOX.minX);
      this._plasmaBase[i * 3 + 1] = (rand() * 2 - 1) * PLASMA_BOX.halfY;
      this._plasmaBase[i * 3 + 2] = (rand() * 2 - 1) * PLASMA_BOX.halfZ;
      this._plasmaPhase[i] = rand() * 100;
      const c = i < PLASMA_ELECTRONS ? ELECTRON_COLOR : PLASMA_LIGHT_COLOR;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this._plasmaBaseColors = colors.slice();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    this._plasmaTexture = new THREE.CanvasTexture(canvas);
    this._plasmaMaterial = new THREE.PointsMaterial({
      size: 0.07,
      map: this._plasmaTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    surrealPoints(this._plasmaMaterial, 'plasma', { pulse: 0.1 });
    this._plasma = new THREE.Points(geometry, this._plasmaMaterial);
    this._plasma.frustumCulled = false;
    this.root.add(this._plasma);
  }

  /**
   * Electron clouds: real electrons aren't little planets on tracks;
   * quantum mechanics only gives where they are LIKELY to be - a soft
   * cloud around the nucleus. Each atom gets one, fading in as its
   * electrons are captured; the orbit paths stay as a simplified
   * teaching guide on top.
   */
  _buildElectronClouds() {
    this._cloudMaterials = this._population.atoms.map(() => new THREE.SpriteMaterial({
      map: this._plasmaTexture,
      color: ELECTRON_COLOR,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this._clouds = this._population.atoms.map((atom, i) => {
      const sprite = new THREE.Sprite(this._cloudMaterials[i]);
      sprite.position.set(atom.position.x, atom.position.y, atom.position.z);
      const r = ELECTRON_CLOUD_RADIUS * (atom.electrons.length > 2 ? 1.25 : 1);
      sprite.scale.setScalar(r * 2);
      this.root.add(sprite);
      return sprite;
    });
  }

  _updateElectronClouds() {
    this._population.atoms.forEach((atom, i) => {
      const e = this._phasesCache[i].electronSystemT;
      const pulse = 1 + 0.06 * Math.sin(this._elapsed * 1.3 + i);
      this._cloudMaterials[i].opacity = ELECTRON_CLOUD_OPACITY * e * pulse;
    });
  }

  _updatePlasma(progress) {
    const clear = easeInOutCubic(clamp((progress - PLASMA_CLEAR_START) / (PLASMA_CLEAR_END - PLASMA_CLEAR_START), 0, 1));
    this._fogClear = clear;
    const fadeIn = clamp(progress / 0.03, 0, 1);
    this._plasmaMaterial.opacity = PLASMA_OPACITY * fadeIn;
    this._plasma.visible = clear < 0.999;
    if (!this._plasma.visible) return;
    const pos = this._plasma.geometry.attributes.position.array;
    const col = this._plasma.geometry.attributes.color.array;
    const base = this._plasmaBaseColors;
    // The fog lifts outward from the hydrogen atom: a clearing bubble
    // that grows until light runs free everywhere ("first light").
    const h = this._population.atoms[this._hydrogenIndex >= 0 ? this._hydrogenIndex : 0].position;
    const radius = clear * 11;
    const t = this._elapsed;
    for (let i = 0; i < pos.length / 3; i++) {
      const dx = pos[i * 3] - h.x;
      const dy = pos[i * 3 + 1] - h.y;
      const dz = pos[i * 3 + 2] - h.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const k = clear <= 0 ? 1 : clamp((d - radius + 1.2) / 1.2, 0, 1);
      col[i * 3] = base[i * 3] * k;
      col[i * 3 + 1] = base[i * 3 + 1] * k;
      col[i * 3 + 2] = base[i * 3 + 2] * k;
      const ph = this._plasmaPhase[i];
      // Electrons zig-zag fast; light jiggles as it keeps scattering.
      const fast = i < PLASMA_ELECTRONS ? 1.0 : 0.45;
      pos[i * 3] = this._plasmaBase[i * 3] + Math.sin(t * 1.7 * fast + ph) * 0.35 + Math.sin(t * 4.1 * fast + ph * 2) * 0.08;
      pos[i * 3 + 1] = this._plasmaBase[i * 3 + 1] + Math.cos(t * 1.3 * fast + ph * 1.3) * 0.3;
      pos[i * 3 + 2] = this._plasmaBase[i * 3 + 2] + Math.sin(t * 1.1 * fast + ph * 0.7) * 0.3;
    }
    this._plasma.geometry.attributes.position.needsUpdate = true;
    this._plasma.geometry.attributes.color.needsUpdate = true;
  }

  /** Electron haze, fusion sparks, capture photons, first light, H/He counter. */
  _updateEffects(progress) {
    const atoms = this._population.atoms;
    const bursts = this._bursts;
    bursts.begin();
    atoms.forEach((atom, i) => {
      const phase = this._phasesCache[i];
      const c = atom.position;
      this._haze.set(i, 0.42 * phase.electronSystemT * (this._hiddenAtoms.has(i) && i !== this._hydrogenIndex ? 0.6 : 1));
      // Fusion spark: the moment protons and neutrons lock into a nucleus.
      if (atom.fuseEnd > 0) {
        const t = (progress - (atom.fuseEnd - 0.006)) / 0.03;
        if (t > 0 && t < 1) {
          bursts.add(c.x, c.y, c.z, FUSION_FLASH_COLOR, 1.3 * (1 - t) * (1 - t));
          for (const d of this._sparkDirs[i]) {
            const r = 0.12 + 0.55 * t;
            bursts.add(c.x + d.x * r, c.y + d.y * r, c.z + d.z * r, FUSION_FLASH_COLOR, 0.7 * (1 - t));
          }
        }
      }
      // Capture: as the electron settles it gives off light - a flash,
      // then a photon flying away.
      // Window on the raw timeline (not the eased capture), so the flash and
      // photon stay on screen for ~2-3 s at 0.5x.
      const s = (progress - (atom.formationStart + 0.6 * (atom.matureAt - atom.formationStart))) / 0.045;
      if (s > 0 && s < 1) {
        bursts.add(c.x, c.y, c.z, CAPTURE_FLASH_COLOR, 1.6 * Math.pow(Math.sin(Math.PI * s), 0.6));
        const d = this._photonDirs[i];
        const r = 0.15 + 2.4 * s;
        bursts.add(c.x + d.x * r, c.y + d.y * r, c.z + d.z * r, PHOTON_COLOR, 1.3 * Math.sin(Math.PI * s));
        // a faint trail behind the photon
        for (let k = 1; k <= 4; k++) {
          const rk = Math.max(0.1, r - k * 0.12);
          bursts.add(c.x + d.x * rk, c.y + d.y * rk, c.z + d.z * rk, PHOTON_COLOR, 0.25 * (1 - k / 5) * Math.sin(Math.PI * s));
        }
      }
    });
    bursts.end();
    const h = window.innerHeight * Math.min(window.devicePixelRatio, 2);
    this._haze.commit(h);
    this._firstLight.update(clamp(((this._fogClear || 0) - 0.25) / 0.6, 0, 1), this._elapsed);
    this._updateAbundanceCounter(progress);
  }

  /** Small "H / He by mass" readout that fills in during fusion. */
  _buildAbundanceCounter() {
    const el = document.createElement('div');
    el.id = 'atom-abundance';
    el.setAttribute('aria-label', 'Mass of the ordinary matter: hydrogen and helium');
    el.innerHTML = `
      <div class="ab-row"><span class="ab-label">H</span><span class="ab-bar"><span class="ab-fill ab-h"></span></span><span class="ab-val" data-k="h">100%</span></div>
      <div class="ab-row"><span class="ab-label">He</span><span class="ab-bar"><span class="ab-fill ab-he"></span></span><span class="ab-val" data-k="he">0%</span></div>
      <div class="ab-note">Li: a trace</div>`;
    document.body.appendChild(el);
    this._abundance = {
      el,
      h: el.querySelector('.ab-h'),
      he: el.querySelector('.ab-he'),
      hv: el.querySelector('[data-k="h"]'),
      hev: el.querySelector('[data-k="he"]'),
      note: el.querySelector('.ab-note'),
      last: -1,
    };
  }

  _updateAbundanceCounter(progress) {
    const a = this._abundance;
    // Helium's share of the mass grows from 0 to ~25% during fusion (~3-20 min).
    const f = easeInOutCubic(clamp((progress - 0.1) / 0.2, 0, 1));
    const he = Math.round(25 * f);
    a.el.classList.toggle('is-visible', progress > 0.07);
    if (he === a.last) return;
    a.last = he;
    a.h.style.width = `${100 - he}%`;
    a.he.style.width = `${he}%`;
    a.hv.textContent = `${100 - he}%`;
    a.hev.textContent = `${he}%`;
    a.note.style.opacity = f > 0.9 ? '1' : '0';
  }

  _updateHeroModel(deltaTime) {
    if (!this._modelActive) return;
    const phase = this._phasesCache[this._primaryIndex];
    this._mixer.update(deltaTime);

    const breathe = phase.nucleusScale >= 0.999 ? 1 + Math.sin(this._elapsed * 1.6 + this._primaryIndex) * 0.035 : 1;
    // Procedural free nucleons stand in until the nucleus has fused.
    const nucleusS = phase.fuseT >= 0.999 ? Math.max(0.0001, phase.nucleusScale) * breathe : 0.0001;
    for (const { node, baseScale } of this._model.nucleonNodes) node.scale.setScalar(baseScale * nucleusS);

    const pulse = resolveSettlePulse(phase.electronSystemT);
    const electronS = Math.max(0.0001, phase.electronSystemT) * (1 + pulse * 0.4);
    for (const { node, baseScale } of this._model.electronNodes) node.scale.setScalar(baseScale * electronS);

    for (const m of this._model.trailMaterials) m.opacity = phase.electronSystemT * 0.5;
  }

  _updateNucleons() {
    const atoms = this._population.atoms;
    const dummy = this._nucleonDummy;
    const count = this._nucleonAtomIndex.length;

    for (let i = 0; i < count; i++) {
      const atomIndex = this._nucleonAtomIndex[i];
      const atom = atoms[atomIndex];
      const phase = this._phasesCache[atomIndex];
      const i3 = i * 3;

      // A very subtle breathing pulse once formed - purely a liveliness
      // cue (nuclei don't literally pulse), kept small so it never
      // reads as the nucleus "growing" after it's already settled.
      const breathe = phase.nucleusScale >= 0.999 ? 1 + Math.sin(this._elapsed * 1.6 + atomIndex) * 0.035 : 1;

      // Before fusion, each nucleon roams free (spread out + thermal
      // jitter); as fuseT -> 1 it converges onto its slot in the nucleus.
      const free = 1 - phase.fuseT;
      const lx = this._nucleonLocalPos[i3];
      const ly = this._nucleonLocalPos[i3 + 1];
      const lz = this._nucleonLocalPos[i3 + 2];
      const len = Math.hypot(lx, ly, lz) || 1;
      const spread = FUSION_SPREAD * free;
      const jitter = FUSION_JITTER * free;
      const w = this._elapsed * 2.3 + i * 1.7;
      dummy.position.set(
        atom.position.x + lx + (lx / len) * spread + Math.sin(w) * jitter,
        atom.position.y + ly + (ly / len) * spread + Math.cos(w * 1.3) * jitter,
        atom.position.z + lz + (lz / len) * spread + Math.sin(w * 0.7) * jitter
      );
      // The hero GLB takes over the nucleus only once it has fused; until
      // then its free nucleons are drawn here.
      const hidden = this._hiddenAtoms.has(atomIndex) && !(atomIndex === this._primaryIndex && phase.fuseT < 0.999);
      dummy.scale.setScalar(hidden ? 0.0001 : Math.max(0.0001, phase.nucleusScale) * breathe);
      dummy.updateMatrix();
      this._nucleonMesh.setMatrixAt(i, dummy.matrix);

      const isProton = this._nucleonIsProton[i] === 1;
      this._nucleonMesh.setColorAt(i, isProton ? PROTON_COLOR : NEUTRON_COLOR);
    }
    this._nucleonMesh.instanceMatrix.needsUpdate = true;
    if (this._nucleonMesh.instanceColor) this._nucleonMesh.instanceColor.needsUpdate = true;
  }

  _updateElectrons() {
    const atoms = this._population.atoms;
    const dummy = this._electronDummy;
    const count = this._electronAtomIndex.length;
    const elapsed = this._elapsed;

    for (let i = 0; i < count; i++) {
      const atomIndex = this._electronAtomIndex[i];
      const atom = atoms[atomIndex];
      const phase = this._phasesCache[atomIndex];
      const electron = this._electronRefs[i];

      // The continuous real-time revolution - see file header for why
      // this uses `elapsed` (real seconds) rather than epochProgress.
      const local = resolveElectronPosition(electron, elapsed);
      dummy.position.set(atom.position.x + local.x, atom.position.y + local.y, atom.position.z + local.z);
      // Reveal via SCALE, not material opacity - this InstancedMesh's
      // single material is shared across all 4 atoms, so a shared
      // opacity would incorrectly tie every atom's reveal timing to
      // whichever atom's phase was read last. Scale is per-instance,
      // so each electron correctly reveals on its OWN atom's timeline
      // (same technique the nucleon InstancedMesh already uses). A
      // brief settle-pulse adds a small scale bump as formation
      // finishes - see resolveSettlePulse()'s comment in the data file.
      const pulse = resolveSettlePulse(phase.electronSystemT);
      const hidden = this._hiddenAtoms.has(atomIndex);
      dummy.scale.setScalar(hidden ? 0.0001 : Math.max(0.0001, phase.electronSystemT) * (1 + pulse * 0.4));
      dummy.updateMatrix();
      this._electronMesh.setMatrixAt(i, dummy.matrix);
    }
    this._electronMesh.instanceMatrix.needsUpdate = true;
  }

  _updateTrails() {
    for (const { line, atomIndex } of this._trails) {
      const phase = this._phasesCache[atomIndex];
      // Kept faint - a path guide, not the prominent moving element
      // now that the comet-tail trail exists (see _updateTrailArcs).
      const hidden = this._hiddenAtoms.has(atomIndex);
      line.material.opacity = hidden ? 0 : phase.electronSystemT * 0.1; // faint guide only
    }
  }

  _updateTrailArcs() {
    const posAttr = this._trailPoints.geometry.attributes.position;
    const colAttr = this._trailPoints.geometry.attributes.color;
    const pos = posAttr.array;
    const col = colAttr.array;
    const electronRefs = this._electronRefs;
    const electronAtomIndex = this._electronAtomIndex;
    const atoms = this._population.atoms;
    const elapsed = this._elapsed;

    // One resolveElectronTrail() call per electron (13, not per point) -
    // reuses the exact same tested formula the electron itself moves
    // by, rather than duplicating that math here.
    let cursor = 0;
    for (let e = 0; e < electronRefs.length; e++) {
      const electron = electronRefs[e];
      const atom = atoms[electronAtomIndex[e]];
      const phase = this._phasesCache[electronAtomIndex[e]];
      const trail = resolveElectronTrail(electron, elapsed);

      for (let s = 0; s < trail.length; s++) {
        const point = trail[s];
        const i3 = cursor * 3;
        pos[i3] = atom.position.x + point.x;
        pos[i3 + 1] = atom.position.y + point.y;
        pos[i3 + 2] = atom.position.z + point.z;

        const hidden = this._hiddenAtoms.has(electronAtomIndex[e]);
        const b = hidden ? 0 : point.ageT * point.ageT * phase.electronSystemT * 0.38; // fades faster near the tail's oldest end, gated by this atom's own reveal
        col[i3] = ELECTRON_COLOR.r * b;
        col[i3 + 1] = ELECTRON_COLOR.g * b;
        col[i3 + 2] = ELECTRON_COLOR.b * b;
        cursor++;
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  _updateCamera(deltaTime, camera, progress) {
    this._cameraEaseElapsed += deltaTime;
    const t = 1 - Math.exp(-this._cameraEaseElapsed / CAMERA_EASE_TIME_CONSTANT);

    // Find the two camera keys around `progress` and blend their shots.
    let i = 0;
    while (i < CAMERA_KEYS.length - 2 && progress > CAMERA_KEYS[i + 1].p) i++;
    const a = CAMERA_KEYS[i];
    const b = CAMERA_KEYS[i + 1];
    const k = easeInOutCubic(clamp((progress - a.p) / Math.max(1e-6, b.p - a.p), 0, 1));
    this._resolveShot(a.shot, this._camTarget, this._camLook);
    this._resolveShot(b.shot, this._camTmp, this._camTmp2);
    this._camTarget.lerp(this._camTmp, k);
    this._camLook.lerp(this._camTmp2, k);

    camera.position.lerpVectors(this._cameraStartPosition, this._camTarget, t);
    camera.lookAt(this._camLook);
  }

  /** World-space camera position + look target for a named shot (atoms move with the root's slow spin). */
  _resolveShot(shot, outPos, outLook) {
    const atomWorld = (index, out) => {
      const p = this._population.atoms[Math.max(0, index)].position;
      return this.root.localToWorld(out.set(p.x, p.y, p.z));
    };
    if (shot === 'hero') {
      outLook.copy(CAMERA_LOOKAT);
      outPos.copy(CAMERA_TARGET_POSITION);
    } else if (shot === 'hydrogen' && this._hydrogenIndex >= 0) {
      atomWorld(this._hydrogenIndex, outLook);
      outPos.copy(outLook).add(HYDROGEN_CAMERA_OFFSET);
    } else if (shot === 'helium' && this._heliumIndex >= 0) {
      atomWorld(this._heliumIndex, outLook);
      outPos.copy(outLook).add(HELIUM_CAMERA_OFFSET);
    } else {
      this.root.localToWorld(outLook.copy(WIDE_LOOK));
      outPos.copy(outLook).add(WIDE_OFFSET);
    }
  }


  exit() {
    for (const m of this._cloudMaterials) m.dispose();
    this._haze.dispose();
    this._bursts.dispose();
    this._firstLight.dispose();
    this._abundance.el.remove();
    this._plasma.geometry.dispose();
    this._plasmaMaterial.dispose();
    this._plasmaTexture.dispose();
    this._alive = false; // stops a still-pending GLB load from attaching after exit
    if (this._model) {
      this._mixer.stopAllAction();
      for (const m of this._model.ownedMaterials) m.dispose(); // geometry/textures are owned by the model cache
      this._model = null;
      this._modelActive = false;
    }
    if (this._hydrogen) {
      this._hydrogen.mixer.stopAllAction();
      this._hydrogen.beadGeometry.dispose();
      for (const m of this._hydrogen.materials) m.dispose();
      this._hydrogen = null;
    }
    this._hiddenAtoms.clear();
    this._nucleonMesh.geometry.dispose();
    this._nucleonMesh.material.dispose();
    this._electronMesh.geometry.dispose();
    this._electronMesh.material.dispose();
    this._trailPoints.geometry.dispose();
    this._trailPoints.material.dispose();
    for (const { line } of this._trails) {
      line.geometry.dispose();
      line.material.dispose();
    }
    // No eventBus listeners were registered by this scene, so there is
    // nothing to unsubscribe.
  }
}
