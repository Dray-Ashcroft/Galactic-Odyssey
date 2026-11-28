/**
 * data/palette.js
 * ------------------------------------------------------------------
 * The few colours that must mean the SAME thing in every epoch, so a
 * student can follow an object across scenes: a proton is always this
 * orange, an electron always this blue, dark matter always this violet,
 * the young Sun always this warm white. Scenes import these instead of
 * defining their own copies.
 *
 * Treat these as read-only: copy before modifying, e.g.
 *   material.color.copy(PALETTE.proton).lerp(...)
 * (Object.freeze stops reassignment, not THREE.Color's own setters.)
 *
 * Epoch accent colours (the HUD/timeline tint) stay in data/epochs.js.
 */
import * as THREE from 'three';

export const PALETTE = Object.freeze({
  proton: new THREE.Color('#ff9d5c'), // warm orange
  neutron: new THREE.Color('#c9ccd6'), // neutral grey-white
  electron: new THREE.Color('#5fb4ff'), // bright blue
  darkMatter: new THREE.Color('#4a2f8f'), // deep violet: present but invisible
  sunCore: new THREE.Color('#fff3d9'), // young Sun / protostar surface
  sunCorona: new THREE.Color('#ffb066'), // its glow
  orbit: new THREE.Color('#5a6a80'), // orbit guide lines
});
