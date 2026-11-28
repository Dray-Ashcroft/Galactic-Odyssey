/**
 * scenes/epochs/CosmicWebScene.js
 * ------------------------------------------------------------------
 * The Cosmic Web epoch's dedicated scene, replacing PlaceholderScene
 * for 'cosmic-web' in sceneRegistry.js. Follows the standard
 * enter()/update()/exit() contract from BaseScene exactly — `this.root`
 * is the THREE.Group BaseScene's constructor already creates; nothing
 * here creates a second THREE.Scene or THREE.Camera, and SceneManager
 * remains solely responsible for adding/removing `this.root`.
 *
 * SCIENTIFIC PURPOSE (stylized, not a simulation):
 * Communicates how small early-universe density fluctuations are
 * believed to be gravitationally amplified into the large-scale
 * "cosmic web" — filaments threading between dense nodes, with large
 * voids in between and galaxies concentrating in and around the
 * densest regions. This is an educational visualization, NOT a
 * cosmological N-body simulation — no gravity solver, no particle
 * physics, no attempt to match real large-scale-structure statistics.
 * See CosmicWebData.js for the deterministic procedural generator.
 *
 * DARK MATTER VISUAL REDESIGN (this pass): the previous version
 * rendered "nodes" as solid, opaque, epoch-colored icosahedra — which
 * read as ordinary glowing matter, not as an inferred, invisible
 * gravitational structure. The concept this epoch needs to
 * communicate is specifically: invisible dark matter -> gravitational
 * potential wells -> gas follows gravity -> filaments and nodes
 * emerge. That's now THREE visually and conceptually distinct layers:
 *   1. A GRAVITATIONAL FIELD (`_fieldPoints`) — a large, very dim,
 *      deep violet-indigo (`FIELD_COLOR`, deliberately darker/more
 *      saturated than the epoch's own lighter periwinkle accent used
 *      for gas) point cloud filling the whole volume. Each point's
 *      brightness is driven by a precomputed, normalized
 *      "gravitational potential" (`_fieldPotential`) — a simple
 *      inverse-square-ish sum over every node's mass and distance,
 *      NOT a real physics solve, just enough to make points near
 *      massive nodes read as denser/deeper than points in the voids.
 *      This NEVER becomes brighter than the gas layers (see the
 *      brightness ceiling in `_updateGravitationalField()`) and stays
 *      present-but-nearly-uniform at low progress, only visibly
 *      "resolving" into contrast as the epoch advances — "inferred
 *      from its gravitational effect, not glowing matter."
 *   2. (Removed) Wire "equipotential" rings around each node were
 *      replaced by the GLB dark-matter halos below, which show the
 *      same idea (matter gathering into potential wells) without the
 *      overlapping line clutter.
 *   3. GAS (`_filamentPoints`, now with added swirl motion — see
 *      "CURVED GAS TRAJECTORIES" below — plus `_nodePoints`, replacing
 *      the old solid icosahedra with a glow-sprite `THREE.Points`
 *      layer using the SAME technique every luminous object in this
 *      project uses since FirstStarsScene.js's "cartoonish polygon"
 *      fix) — the only genuinely BRIGHT, visible layer, tinted the
 *      epoch's own lighter accent color, never the field's violet.
 *      Nodes read as "gas piling up where the well is deepest," not
 *      as dark matter itself.
 *
 * CURVED GAS TRAJECTORIES: filament points now precompute a
 * perpendicular swirl basis/phase/amplitude at build time (the same
 * technique DarkAgesData.js/FirstStarsData.js use for gas falling
 * under gravity, replicated here — not imported, since it can only be
 * derived from filament origin/target positions this SCENE already
 * owns, and CosmicWebData.js must NOT change — see "SHARED DATA,
 * NEVER MODIFIED" below) so gas visibly curves toward each developing
 * structure instead of moving in a dead-straight line — "gravity
 * visibly understandable," not just movement toward a marker.
 *
 * SEQUENCING: field contrast and potential shells are driven by
 * `structuralEased`; gas (filament) motion uses `gasEased`, a copy of
 * the same curve delayed by a small fixed offset (4% of progress) —
 * so the field is always the first thing to (barely) develop, with
 * gas visibly responding just after, matching the requested
 * "invisible structure first -> gas traces it" causal order without
 * a heavier new phase-timing system.
 *
 * SHARED DATA, NEVER MODIFIED: `generateCosmicWebData()` (from
 * CosmicWebData.js) is reused verbatim by DarkAgesData.js,
 * FirstStarsData.js, and GalaxyGenerator.js with this SAME seed, for
 * genuine structural continuity (Dark Ages' wells = First Stars'
 * sites = Galaxy Formation's chosen sites). This file reads
 * `this._data.nodes`/`filamentPoints` but never adds to or changes
 * what CosmicWebData.js itself generates — every new visual layer
 * above (field points, potential shells, swirl parameters) is derived
 * ENTIRELY within this scene file, using its own locally-scoped seeded
 * RNG (`FIELD_LOCAL_SEED`, distinct from `COSMIC_WEB_SEED`), so the
 * shared generator's output for every other consumer is guaranteed
 * byte-for-byte unaffected by anything in this file.
 *
 * COSMIC-TIME BEHAVIOR:
 * All scientific/structural progression is driven by the epoch's own
 * `context.state.epochProgress` (0..1) — there is no second timeline.
 * The one thing NOT driven by epochProgress is the camera ease-in on
 * enter() — a local UI transition, unrelated to the scientific
 * timeline, using its own small elapsed-time counter.
 *
 * PERFORMANCE:
 * Gravitational field (~1,600 points desktop / 800 mobile) is one
 * shared THREE.Points/BufferGeometry (no glow texture/additive blend
 * on this specific layer — see _buildGravitationalField() — a
 * deliberately cheaper material given how dim this layer always is).
 * Filament gas (~1,400 points), nodes (~26), and galaxy sites (~80)
 * are each one shared Points/BufferGeometry or InstancedMesh, same as
 * before. All typed arrays allocated once in enter(), mutated in
 * place in update() — no per-frame allocation anywhere, including the
 * new swirl-curve math
 * (inlined directly in `_updateFilaments()`, consistent with every
 * other scene's own high-particle-count per-frame formulas).
 *
 * GLB DARK MATTER (assets/models/dark-matter.glb):
 * One wide drifting particle cloud fills the volume early on and fades
 * as structure develops, while one small cloud per massive node (a
 * dark-matter halo) contracts from diffuse to compact - gravity
 * gathering dark matter into the wells the gas then follows. Tinted
 * FIELD_COLOR, additive, never brighter than the gas.
 * Model: "Looping Particles (Dust or Bubbles)" by Elin, CC-BY-4.0.
 *
 * GLB GALAXIES (assets/models/galaxy.glb, the Milky Way epoch's model):
 * a small textured spiral disc at every galaxy site, one InstancedMesh,
 * each growing in with its site's existing staggered reveal and slowly
 * turning, so the web's nodes visibly fill with galaxies.
 * Model: "Galaxy" by 991519166, CC-BY-4.0.
 *
 * ARCHITECTURAL BOUNDARIES:
 * This scene never calls simulationState.set(...), never reaches into
 * another scene, and keeps no module-level/global state — everything
 * it owns lives on `this`, created in enter() and disposed in exit().
 */
import * as THREE from 'three';
import { getSoftPointTexture, SOFT_POINT_SIZE_BOOST } from '../../utils/softPoint.js';
import { PALETTE } from '../../data/palette.js';
import { BaseScene } from '../BaseScene.js';
import { generateCosmicWebData } from './CosmicWebData.js';
import { createSeededRandom } from '../../utils/seededRandom.js';
import { clamp, easeInOutCubic } from '../../utils/mathUtils.js';
import { loadModel } from '../../utils/modelLoader.js';
import { CosmicWebStrands } from './CosmicWebStrands.js';

const COSMIC_WEB_SEED = 20260809; // fixed -> same structure every load; UNCHANGED, still matches every other consumer of generateCosmicWebData()
const HALF_EXTENT = 9;
const GALAXY_REVEAL_WINDOW = 0.18; // progress-units over which one galaxy site fades in
const CAMERA_TARGET_POSITION = new THREE.Vector3(7, 5.5, 17); // pulled back + angled to read the 3D depth
const CAMERA_LOOKAT = new THREE.Vector3(0, 0, 0);
const CAMERA_EASE_TIME_CONSTANT = 1.4; // seconds; local UI transition, not scientific time

// Dark matter's own visual language - see "DARK MATTER VISUAL
// REDESIGN" above. Deliberately a deeper, more saturated violet-
// indigo than the epoch's own lighter periwinkle accent (#7a8cff,
// used for gas/nodes below), so the two concepts read as visually
// distinct even though both sit in the blue-violet family.
const FIELD_COLOR = PALETTE.darkMatter; // shared across epochs (data/palette.js)
const FIELD_LOCAL_SEED = COSMIC_WEB_SEED + 8801; // LOCAL to this scene only - see "SHARED DATA, NEVER MODIFIED" above
const FIELD_POINT_COUNT_DESKTOP = 1600;
const FIELD_POINT_COUNT_MOBILE = 800;
const POTENTIAL_SOFTENING = 1.2; // avoids the 1/distSq potential blowing up right at a node's own center
const DARK_MATTER_MODEL_URL = 'assets/models/dark-matter.glb'; // only its particle sprite is used (strands)
const GALAXY_MODEL_URL = 'assets/models/galaxy.glb';
const GALAXY_DISC_SIZE = 0.3; // world radius of one small galaxy disc at a site
const GALAXY_DISC_OPACITY = 0.75;

// Swirl-curve tuning for gas trajectories - see "CURVED GAS
// TRAJECTORIES" above. Same formula shape as DarkAgesData.js/
// FirstStarsData.js's own spiral-infall constants, independently
// tuned here.
const SWIRL_AMPLITUDE_FRACTION = 0.14;
const SWIRL_TURNS = 0.65;

/** Cheap, one-time mobile heuristic — matches the project's own 640px CSS breakpoint. */
function isNarrowViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

/**
 * A small (64x64), soft, white-to-transparent radial gradient — same
 * technique every luminous object in this project uses since
 * FirstStarsScene.js's visual redesign, deliberately duplicated here
 * rather than shared (see that file's header — established precedent
 * for not coupling independent epoch scenes together). Generated once
 * per scene instance in enter(), disposed in exit().
 */
function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function normalize(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/** Any two vectors perpendicular to `axis` and to each other, for placing the swirl around a gas point's own infall direction. */
function orthonormalBasis(axis) {
  const ref = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const u = normalize(cross(axis, ref));
  const v = normalize(cross(axis, u));
  return { u, v };
}

export class CosmicWebScene extends BaseScene {
  enter(context) {
    const { epoch, camera } = context;
    const narrow = isNarrowViewport();
    this._narrow = narrow;

    this._data = generateCosmicWebData({
      seed: COSMIC_WEB_SEED,
      halfExtent: HALF_EXTENT,
      nodeCount: narrow ? 16 : 26,
      filamentPointsPerUnit: narrow ? 3.5 : 6,
      galaxySitesPerNode: narrow ? 2 : 3,
    });

    this._epochColor = new THREE.Color(epoch.color);
    this._galaxyColor = new THREE.Color(epoch.color).lerp(new THREE.Color('#ffffff'), 0.55);
    this._reusableColor = new THREE.Color(); // scratch, reused every frame — never reallocated
    this._glowTexture = createGlowTexture();

    this._buildGravitationalField(narrow);
    this._buildFilaments();
    this._buildNodes();
    this._buildGalaxySites();
    // The old dot layers are replaced by the GPU strands below; they're
    // still built (cheap) so their update code stays untouched.
    this._fieldPoints.visible = false;
    this._filamentPoints.visible = false;
    this._nodePoints.visible = false;
    this._galaxyPoints.material.opacity *= 0.6; // galaxy cores: let the discs and strands carry the look
    this._buildStrands(narrow);

    // Local UI camera ease — see file header. Not part of the scientific timeline.
    this._cameraStartPosition = camera.position.clone();
    this._cameraEaseElapsed = 0;

    this._elapsed = 0;

    this._alive = true;
    this._loadDarkMatterModel();
    this._loadGalaxyDiscs();
  }

  /**
   * Small textured spiral discs (the Milky Way epoch's galaxy GLB,
   * reused) at every galaxy site, one InstancedMesh. Each grows in with
   * its site's existing staggered reveal; the bright site points stay
   * as their cores.
   */
  async _loadGalaxyDiscs() {
    const model = await loadModel(GALAXY_MODEL_URL);
    if (!model || !this._alive) return;
    let disc = null;
    model.scene.updateMatrixWorld(true);
    model.scene.traverse((o) => { if (o.isMesh && o.material?.name === 'Material_65') disc = o; });
    if (!disc) return;

    // Bake the disc into a flat, centred, unit-radius geometry.
    const geometry = disc.geometry.clone().applyMatrix4(disc.matrixWorld);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    geometry.translate(-c.x, -c.y, -c.z);
    const thin = size.x < size.y && size.x < size.z ? 'x' : size.y < size.z ? 'y' : 'z';
    if (thin === 'x') geometry.rotateZ(Math.PI / 2);
    else if (thin === 'z') geometry.rotateX(Math.PI / 2);
    geometry.computeBoundingBox();
    const s2 = geometry.boundingBox.getSize(new THREE.Vector3());
    const k = 1 / (Math.max(s2.x, s2.z) / 2 || 1);
    geometry.scale(k, k, k);

    const material = new THREE.MeshBasicMaterial({
      map: disc.material.emissiveMap || disc.material.map || null,
      color: this._galaxyColor.clone().lerp(new THREE.Color('#ffffff'), 0.5),
      transparent: true,
      opacity: GALAXY_DISC_OPACITY,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sites = this._data.galaxySites;
    const mesh = new THREE.InstancedMesh(geometry, material, sites.length);
    mesh.frustumCulled = false;

    // Fixed per-site orientation and size (deterministic).
    let seed = 99173;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this._discOrient = sites.map(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI)));
    this._discSize = sites.map(() => GALAXY_DISC_SIZE * (0.65 + rand() * 0.7));
    this._discSpin = sites.map(() => (rand() < 0.5 ? -1 : 1) * (0.15 + rand() * 0.25));
    this._discPos = new THREE.Vector3();
    this._discScale = new THREE.Vector3();
    this._discQ = new THREE.Quaternion();
    this._discSpinQ = new THREE.Quaternion();
    this._discMatrix = new THREE.Matrix4();
    this._discUp = new THREE.Vector3(0, 1, 0);

    this._discs = { mesh, geometry, material };
    this.root.add(mesh);
  }

  /**
   * Dark matter as STRINGS: the dark-matter GLB's own particle sprite is
   * reused for every dark-matter particle, but the particles are laid
   * out along the web's filaments instead of as spinning clouds.
   */
  async _loadDarkMatterModel() {
    const model = await loadModel(DARK_MATTER_MODEL_URL);
    if (!model || !this._alive) return;
    let map = null;
    model.scene.traverse((o) => { if (!map && o.isMesh && o.material?.map) map = o.material.map; });
    if (map && this._dmStrands) this._dmStrands.setMap(map); // shared with the model cache: not disposed here
  }

  _buildStrands(narrow) {
    const rand = createSeededRandom(COSMIC_WEB_SEED + 4242);
    const soft = getSoftPointTexture();
    this._dmStrands = new CosmicWebStrands({
      data: this._data, rand, map: soft,
      count: narrow ? 9000 : 18000,
      knotShare: 0.2,
      width: 0.34,
      halfExtent: HALF_EXTENT,
      color: new THREE.Color(PALETTE.darkMatter).multiplyScalar(2.2),
      core: new THREE.Color('#c9a8ff'),
      size: narrow ? 0.11 : 0.09,
      opacity: 0.42,
      flow: 0.025,
    });
    this._gasStrands = new CosmicWebStrands({
      data: this._data, rand, map: soft,
      count: narrow ? 5000 : 10000,
      knotShare: 0.22,
      width: 0.14,
      halfExtent: HALF_EXTENT,
      color: new THREE.Color('#6fa8ff'),
      core: new THREE.Color('#fff1dc'),
      size: narrow ? 0.07 : 0.055,
      opacity: 0.7,
      flow: 0.04,
    });
    this.root.add(this._dmStrands.points);
    this.root.add(this._gasStrands.points);
  }

  _buildGravitationalField(narrow) {
    const count = narrow ? FIELD_POINT_COUNT_MOBILE : FIELD_POINT_COUNT_DESKTOP;
    const rand = createSeededRandom(FIELD_LOCAL_SEED);
    const nodes = this._data.nodes;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this._fieldPotential = new Float32Array(count); // normalized 0..1, precomputed once — never changes per frame

    let maxPotential = 0;
    const rawPotential = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const x = (rand() * 2 - 1) * HALF_EXTENT;
      const y = (rand() * 2 - 1) * HALF_EXTENT;
      const z = (rand() * 2 - 1) * HALF_EXTENT;
      const i3 = i * 3;
      positions[i3] = x;
      positions[i3 + 1] = y;
      positions[i3 + 2] = z;

      // A simple stand-in "gravitational potential" - NOT a real
      // physics solve, just a smooth inverse-square-ish sum over every
      // node's mass/distance, enough to make points near massive
      // nodes read as denser than points sitting in a void.
      let potential = 0;
      for (const node of nodes) {
        const dx = x - node.x;
        const dy = y - node.y;
        const dz = z - node.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        potential += node.mass / (distSq + POTENTIAL_SOFTENING);
      }
      rawPotential[i] = potential;
      if (potential > maxPotential) maxPotential = potential;
    }

    const normalizer = maxPotential > 0 ? 1 / maxPotential : 0;
    for (let i = 0; i < count; i++) {
      this._fieldPotential[i] = rawPotential[i] * normalizer;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      map: getSoftPointTexture(), // round soft dots, not squares (utils/softPoint.js)
      // No texture/additive blending here on purpose - this layer is
      // ALWAYS extremely dim (see the tiny brightness ceiling in
      // _updateGravitationalField()), so a glow-sprite texture adds
      // real GPU cost (sampling + overdraw from additive blending)
      // for a visual difference that's imperceptible at these
      // brightness values. Simple alpha-blended flat points look
      // effectively identical here while being cheaper to render -
      // part of fixing the confirmed frame-time regression above.
      size: (0.07) * SOFT_POINT_SIZE_BOOST,
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this._fieldPoints = new THREE.Points(geometry, material);
    this.root.add(this._fieldPoints);
  }

  _buildFilaments() {
    const points = this._data.filamentPoints;
    const count = points.length;
    const rand = createSeededRandom(FIELD_LOCAL_SEED + 1); // separate stream from the field's own RNG use, still local to this scene

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    // Parallel typed arrays kept around for update() to lerp from,
    // without re-deriving anything from this._data every frame.
    this._filamentOrigins = new Float32Array(count * 3);
    this._filamentTargets = new Float32Array(count * 3);
    this._filamentBrightness = new Float32Array(count);
    // Swirl-curve parameters - see "CURVED GAS TRAJECTORIES" above.
    this._filamentBasisU = new Float32Array(count * 3);
    this._filamentBasisV = new Float32Array(count * 3);
    this._filamentSwirlPhase = new Float32Array(count);
    this._filamentSwirlDirection = new Float32Array(count);
    this._filamentSwirlAmplitude = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const p = points[i];
      const i3 = i * 3;
      this._filamentOrigins[i3] = p.originX;
      this._filamentOrigins[i3 + 1] = p.originY;
      this._filamentOrigins[i3 + 2] = p.originZ;
      this._filamentTargets[i3] = p.targetX;
      this._filamentTargets[i3 + 1] = p.targetY;
      this._filamentTargets[i3 + 2] = p.targetZ;
      this._filamentBrightness[i] = p.brightness;

      const travelDistance = Math.hypot(p.targetX - p.originX, p.targetY - p.originY, p.targetZ - p.originZ);
      const axis = normalize({ x: p.targetX - p.originX, y: p.targetY - p.originY, z: p.targetZ - p.originZ });
      const { u, v } = orthonormalBasis(axis);
      this._filamentBasisU[i3] = u.x;
      this._filamentBasisU[i3 + 1] = u.y;
      this._filamentBasisU[i3 + 2] = u.z;
      this._filamentBasisV[i3] = v.x;
      this._filamentBasisV[i3 + 1] = v.y;
      this._filamentBasisV[i3 + 2] = v.z;
      this._filamentSwirlPhase[i] = rand() * Math.PI * 2;
      this._filamentSwirlDirection[i] = rand() < 0.5 ? 1 : -1;
      this._filamentSwirlAmplitude[i] = travelDistance * SWIRL_AMPLITUDE_FRACTION;

      // Start at the scattered origin position, dim — see update().
      positions[i3] = p.originX;
      positions[i3 + 1] = p.originY;
      positions[i3 + 2] = p.originZ;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      map: getSoftPointTexture(), // round soft dots, not squares (utils/softPoint.js)
      // Reverted to the original flat-color material (no texture/
      // additive blend) - part of fixing the confirmed frame-time
      // regression above; at ~1,400 points, texture-sampled additive
      // blending added a meaningful, measured GPU cost for a visual
      // difference that's subtle at this point size and count.
      size: (0.05) * SOFT_POINT_SIZE_BOOST,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      sizeAttenuation: true,
      depthWrite: false, // diffuse haze, not solid tubes — avoid points occluding each other harshly
    });

    this._filamentPoints = new THREE.Points(geometry, material);
    this.root.add(this._filamentPoints);
  }

  _buildNodes() {
    // Replaces the old solid IcosahedronGeometry InstancedMesh - a
    // faceted polyhedron read as ordinary glowing matter, not an
    // inferred structure. Nodes are GAS concentrating where the well
    // is deepest, so they use the same glow-sprite Points technique
    // as every other luminous object in this project, tinted the
    // epoch's own (not the field's) color.
    const nodes = this._data.nodes;
    const positions = new Float32Array(nodes.length * 3);
    const colors = new Float32Array(nodes.length * 3);

    nodes.forEach((node, i) => {
      positions[i * 3] = node.x;
      positions[i * 3 + 1] = node.y;
      positions[i * 3 + 2] = node.z;
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.55,
      map: this._glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this._nodePoints = new THREE.Points(geometry, material);
    this.root.add(this._nodePoints);
  }

  _buildGalaxySites() {
    const sites = this._data.galaxySites;
    const count = sites.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3); // starts at 0 -> invisible against the dark background

    for (let i = 0; i < count; i++) {
      const s = sites[i];
      positions[i * 3] = s.x;
      positions[i * 3 + 1] = s.y;
      positions[i * 3 + 2] = s.z;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      map: getSoftPointTexture(), // round soft dots, not squares (utils/softPoint.js)
      size: (0.09) * SOFT_POINT_SIZE_BOOST,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this._galaxyPoints = new THREE.Points(geometry, material);
    this.root.add(this._galaxyPoints);
  }

  update(deltaTime, context) {
    this._elapsed += deltaTime;
    const progress = context.state.epochProgress; // the ONE scientific timeline — never a second clock
    // Field/shells develop first; gas visibly responds just after -
    // see "SEQUENCING" in the file header.

    // (The old field/filament/node dot layers are hidden - replaced by the
    // GPU strands - so their CPU updates are skipped.)
    this._updateGalaxySites(progress);
    // Dark matter condenses first; gas follows into its strings.
    const h = window.innerHeight * Math.min(window.devicePixelRatio, 2);
    // Already part-formed: the web began growing long before the first stars.
    this._dmStrands.update(clamp(0.3 + progress / 0.6, 0, 1), 1, h);
    this._gasStrands.update(clamp((progress - 0.18) / 0.6, 0, 1), clamp((progress - 0.12) / 0.25, 0, 1), h);
    this._updateCamera(deltaTime, context.camera);

    // Slow ambient rotation for depth cues — subtle, not game-like.
    this.root.rotation.y = this._elapsed * 0.02;
  }

  _updateGravitationalField(structuralEased) {
    const colAttr = this._fieldPoints.geometry.attributes.color;
    const col = colAttr.array;
    const potential = this._fieldPotential;
    const count = potential.length;

    for (let i = 0; i < count; i++) {
      // Early on, potential contrast is barely perceptible - a nearly
      // uniform field; as structuralEased grows, high-potential points
      // pull ahead of low-potential ones, i.e. the field visibly
      // "resolves" into wells. The absolute brightness ceiling here is
      // deliberately tiny — "mostly invisible... never brighter than
      // the gas" — see the much larger brightness values in
      // _updateNodes()/_updateFilaments() for the contrast.
      const contrast = 0.15 + potential[i] * structuralEased * 0.85;
      const b = 0.05 + contrast * 0.1;
      const i3 = i * 3;
      col[i3] = FIELD_COLOR.r * b;
      col[i3 + 1] = FIELD_COLOR.g * b;
      col[i3 + 2] = FIELD_COLOR.b * b;
    }
    colAttr.needsUpdate = true;
  }

  _updateFilaments(gasEased) {
    const posAttr = this._filamentPoints.geometry.attributes.position;
    const colAttr = this._filamentPoints.geometry.attributes.color;
    const pos = posAttr.array;
    const col = colAttr.array;
    const origins = this._filamentOrigins;
    const targets = this._filamentTargets;
    const brightness = this._filamentBrightness;
    const basisU = this._filamentBasisU;
    const basisV = this._filamentBasisV;
    const swirlPhase = this._filamentSwirlPhase;
    const swirlDirection = this._filamentSwirlDirection;
    const swirlAmplitude = this._filamentSwirlAmplitude;
    const epochColor = this._epochColor;
    const t = gasEased;

    // Same spiral-collapse formula as DarkAgesScene.js/
    // FirstStarsScene.js's own particle updates (see those files for
    // why this is inlined rather than calling a per-point function
    // that returns an object - same reasoning at ~1,400 points/frame).
    const count = brightness.length;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const baseX = origins[i3] + (targets[i3] - origins[i3]) * t;
      const baseY = origins[i3 + 1] + (targets[i3 + 1] - origins[i3 + 1]) * t;
      const baseZ = origins[i3 + 2] + (targets[i3 + 2] - origins[i3 + 2]) * t;

      const bump = 4 * t * (1 - t); // 0 at t=0 and t=1, peaks mid-journey — "trajectories visibly bend"
      const windAngle = swirlPhase[i] + swirlDirection[i] * t * SWIRL_TURNS * Math.PI * 2;
      const swirlR = swirlAmplitude[i] * bump;
      const cosA = Math.cos(windAngle);
      const sinA = Math.sin(windAngle);

      pos[i3] = baseX + (cosA * basisU[i3] + sinA * basisV[i3]) * swirlR;
      pos[i3 + 1] = baseY + (cosA * basisU[i3 + 1] + sinA * basisV[i3 + 1]) * swirlR;
      pos[i3 + 2] = baseZ + (cosA * basisU[i3 + 2] + sinA * basisV[i3 + 2]) * swirlR;

      // Faint at the start, clearer as structure develops.
      const b = 0.1 + brightness[i] * t * 0.85;
      col[i3] = epochColor.r * b;
      col[i3 + 1] = epochColor.g * b;
      col[i3 + 2] = epochColor.b * b;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  _updateNodes(structuralEased) {
    const nodes = this._data.nodes;
    const colAttr = this._nodePoints.geometry.attributes.color;
    const col = colAttr.array;
    const epochColor = this._epochColor;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      // Density contrast increasing: nodes grow and brighten together,
      // modulated slightly by each node's own "mass" for variety -
      // apparent size comes from brightness (see FirstStarsScene.js's
      // established reasoning — PointsMaterial.size is material-wide,
      // not per-point), not a literal scale change.
      const brightness = 0.15 + structuralEased * (0.55 + node.mass * 0.45);
      const i3 = i * 3;
      col[i3] = epochColor.r * brightness;
      col[i3 + 1] = epochColor.g * brightness;
      col[i3 + 2] = epochColor.b * brightness;
    }
    colAttr.needsUpdate = true;
  }

  _updateGalaxySites(progress) {
    const sites = this._data.galaxySites;
    const colAttr = this._galaxyPoints.geometry.attributes.color;
    const col = colAttr.array;
    const galaxyColor = this._galaxyColor;

    for (let i = 0; i < sites.length; i++) {
      // Each site fades in over its own small window once `progress`
      // reaches its individually staggered revealProgress threshold —
      // continuous per-site, and staggered across sites, so nothing
      // "spawns" all at once.
      const localT = clamp((progress - sites[i].revealProgress) / GALAXY_REVEAL_WINDOW, 0, 1);
      const brightness = easeInOutCubic(localT);
      const i3 = i * 3;
      col[i3] = galaxyColor.r * brightness;
      col[i3 + 1] = galaxyColor.g * brightness;
      col[i3 + 2] = galaxyColor.b * brightness;

      if (this._discs) {
        const s = sites[i];
        this._discPos.set(s.x, s.y, s.z);
        this._discSpinQ.setFromAxisAngle(this._discUp, this._elapsed * this._discSpin[i]);
        this._discQ.copy(this._discOrient[i]).multiply(this._discSpinQ);
        this._discScale.setScalar(Math.max(1e-4, this._discSize[i] * brightness));
        this._discMatrix.compose(this._discPos, this._discQ, this._discScale);
        this._discs.mesh.setMatrixAt(i, this._discMatrix);
      }
    }
    colAttr.needsUpdate = true;
    if (this._discs) this._discs.mesh.instanceMatrix.needsUpdate = true;
  }

  _updateCamera(deltaTime, camera) {
    // Local UI transition only — deliberately NOT driven by epochProgress
    // (see file header). Exponential ease toward a vantage point that
    // shows the structure's genuine 3D depth.
    this._cameraEaseElapsed += deltaTime;
    const t = 1 - Math.exp(-this._cameraEaseElapsed / CAMERA_EASE_TIME_CONSTANT);
    camera.position.lerpVectors(this._cameraStartPosition, CAMERA_TARGET_POSITION, t);
    camera.lookAt(CAMERA_LOOKAT);
  }

  exit() {
    this._alive = false;
    this._dmStrands.dispose();
    this._gasStrands.dispose();
    this._fieldPoints.geometry.dispose();
    this._fieldPoints.material.dispose();
    this._filamentPoints.geometry.dispose();
    this._filamentPoints.material.dispose();
    this._nodePoints.geometry.dispose();
    this._nodePoints.material.dispose();
    if (this._discs) {
      this._discs.geometry.dispose(); // baked clone
      this._discs.material.dispose();
      this._discs = null;
    }
    this._galaxyPoints.geometry.dispose();
    this._galaxyPoints.material.dispose();
    this._glowTexture.dispose();
    // No eventBus listeners were registered by this scene, so there is
    // nothing to unsubscribe.
  }
}
