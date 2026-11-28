/**
 * utils/modelLoader.js
 * ------------------------------------------------------------------
 * Shared GLB loader with a per-URL cache. Each URL is fetched and
 * parsed once per page load; every caller receives its own cloned
 * scene graph, so a scene can mutate transforms and swap materials
 * freely without affecting the next visit to that epoch. Skinned
 * models are cloned with SkeletonUtils so animation drives the clone.
 *
 * Failure is never fatal: loadModel() resolves to null on any error
 * (missing file, offline, bad parse). Scenes keep their procedural
 * visual in that case, so the app always renders something.
 *
 * Geometry and textures stay owned by the cache (shared across clones)
 * and are intentionally NOT disposed by scenes on exit(). Scenes only
 * dispose materials they create themselves.
 */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const cache = new Map(); // url -> Promise<gltf | null>

function fetchOnce(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      // A single-file build can embed models as data URIs in
      // window.__EMBEDDED_MODELS (keyed by the same relative URL).
      loader.loadAsync(globalThis.__EMBEDDED_MODELS?.[url] ?? url).catch((err) => {
        console.warn(`[modelLoader] ${url} failed to load; using procedural fallback.`, err);
        return null;
      })
    );
  }
  return cache.get(url);
}

/**
 * @param {string} url
 * @returns {Promise<{ scene: import('three').Object3D, animations: import('three').AnimationClip[] } | null>}
 */
export async function loadModel(url) {
  const gltf = await fetchOnce(url);
  if (!gltf) return null;
  // SkeletonUtils.clone rebinds skinned meshes to the CLONED bones;
  // a plain Object3D.clone() would leave them driven by the cached originals.
  return { scene: cloneSkinned(gltf.scene), animations: gltf.animations };
}

/** Start fetching a model early (e.g. before its epoch is reached). */
export function preloadModel(url) {
  fetchOnce(url);
}
