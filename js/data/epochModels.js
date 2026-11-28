/**
 * data/epochModels.js
 * ------------------------------------------------------------------
 * Which GLB models each epoch's scene loads. main.js uses this to warm
 * the model cache for the current and the NEXT epoch only, instead of
 * decoding every model at startup (faster first load, less memory on
 * phones). Scenes still call loadModel() themselves and fall back to
 * their procedural visuals if a model is missing.
 */
export const EPOCH_MODELS = {
  'early-universe': ['assets/models/big-bang-particles.glb', 'assets/models/dark-matter.glb'],
  'expansion-cooling': ['assets/models/big-bang-particles.glb', 'assets/models/dark-matter.glb'],
  'atom-formation': ['assets/models/hydrogen.glb', 'assets/models/atom.glb'],
  'dark-ages': [],
  'first-stars': ['assets/models/star-cluster.glb', 'assets/models/explosion.glb', 'assets/models/rocks.glb'],
  'cosmic-web': ['assets/models/dark-matter.glb', 'assets/models/galaxy.glb'],
  'galaxy-formation': [],
  'milky-way': ['assets/models/galaxy.glb'],
  'solar-nebula': [],
  'protoplanetary-disk': [],
  'planetesimal-formation': ['assets/models/ultima-thule.glb'],
  'present-day': ['assets/models/ultima-thule.glb', 'assets/models/solar-system.glb', 'assets/models/explosion.glb'],
};
