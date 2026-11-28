/**
 * utils/softPoint.js
 * ------------------------------------------------------------------
 * One shared soft, round point sprite for every THREE.PointsMaterial
 * that has no texture of its own. Without a map, three.js draws points
 * as hard squares, which reads as cheap pixels on high-DPI phones.
 * The texture is created once and shared, so scenes must NOT dispose it.
 *
 * SOFT_POINT_SIZE_BOOST compensates for the soft edge (a round falloff
 * covers less area than a square of the same size).
 */
import * as THREE from 'three';

export const SOFT_POINT_SIZE_BOOST = 1.6;

let texture = null;

export function getSoftPointTexture() {
  if (texture) return texture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.3)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  texture = new THREE.CanvasTexture(canvas);
  return texture;
}
