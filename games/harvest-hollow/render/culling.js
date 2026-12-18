/**
 * culling.js — Milestone 8's pure viewport-cull predicates for the shell's draw layers.
 *
 * `SceneRenderer` already culls terrain features, objects, clumps and characters against the
 * viewport grown by two tiles (`rectIntersectsViewport`), slice-blits only the visible part of the
 * terrain cache, and the mine tile walk is bounded by `tileBounds`. The light layer in `game.js`
 * was the remaining unbounded pass: it looped EVERY registry light for the location and EVERY lit
 * window, punching `destination-out` gradients and fills even when the light was hundreds of tiles
 * away. On the 120x96 overworld with hundreds of scattered props and a growing placed-light list,
 * that is exactly the kind of per-frame waste the brief asks to stop.
 *
 * A light is kept when its world-space AABB — the tile centre it is drawn at (`(x + 0.5) * tile`,
 * `(y + 0.5) * tile`) grown by its `radius` (tiles) and the cull margin — intersects the viewport.
 * Lit windows use their tile-rectangle AABB grown by the margin. Both are tile-AABB tests, not
 * distance heuristics, so a large radius or a wide window cannot be wrongly culled at a corner.
 *
 * Pure: no DOM, no engine import, no side effects (unit-tested headlessly).
 *
 * @module games/harvest-hollow/render/culling
 */

/** Tiles of slack kept around the viewport for light and window culling. */
export const LIGHT_CULL_MARGIN_TILES = 2;

/** @param {number} x @param {number} y @param {number} w @param {number} h @param {{x:number,y:number,width:number,height:number}} vp */
function aabbIntersects(x, y, w, h, vp) {
  return x < vp.x + vp.width && x + w > vp.x && y < vp.y + vp.height && y + h > vp.y;
}

/**
 * The viewport grown by `marginTiles` on every side (world/sim pixels).
 * @param {{ x: number, y: number, width: number, height: number }} viewport
 * @param {number} tileSize @param {number} [marginTiles=LIGHT_CULL_MARGIN_TILES]
 */
export function growViewport(viewport, tileSize, marginTiles = LIGHT_CULL_MARGIN_TILES) {
  const m = marginTiles * tileSize;
  return { x: viewport.x - m, y: viewport.y - m, width: viewport.width + m * 2, height: viewport.height + m * 2 };
}

/**
 * True when a registry light draws inside the (margin-grown) viewport.
 * Reads the light's tile position (`x`, `y`) and its `radius` in tiles — the exact inputs the
 * light layer turns into `(x + 0.5) * tile` centre and `radius * tile` gradient radius.
 * @param {{ x: number, y: number, radius: number }} light
 * @param {{ x: number, y: number, width: number, height: number }} viewport sim-px window
 * @param {number} [tileSize=64] @param {number} [marginTiles=LIGHT_CULL_MARGIN_TILES]
 * @returns {boolean}
 */
export function lightInViewport(light, viewport, tileSize = 64, marginTiles = LIGHT_CULL_MARGIN_TILES) {
  if (!light || !Number.isFinite(light.x) || !Number.isFinite(light.y)) return true; // malformed: keep, never crash a frame
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return true; // no viewport yet: keep (same rule as lightsInViewport)
  const cx = (light.x + 0.5) * tileSize;
  const cy = (light.y + 0.5) * tileSize;
  const r = (Number.isFinite(light.radius) ? Math.max(0, light.radius) : 0) * tileSize;
  const grown = growViewport(viewport, tileSize, marginTiles);
  return aabbIntersects(cx - r, cy - r, r * 2, r * 2, grown);
}

/**
 * Filter a list of lights down to those visible in the viewport. A missing/empty viewport keeps
 * every light (nothing to cull against yet — the first frame before `syncViewport`).
 * @param {Array<{ x: number, y: number, radius: number }>} lights
 * @param {{ x: number, y: number, width: number, height: number }} viewport
 * @param {number} [tileSize=64] @param {number} [marginTiles=LIGHT_CULL_MARGIN_TILES]
 * @returns {Array<{ x: number, y: number, radius: number }>}
 */
export function lightsInViewport(lights, viewport, tileSize = 64, marginTiles = LIGHT_CULL_MARGIN_TILES) {
  if (!Array.isArray(lights)) return [];
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return lights.slice();
  return lights.filter((light) => lightInViewport(light, viewport, tileSize, marginTiles));
}

/**
 * True when a tile-unit rectangle (a lit window `{ x, y, w, h }`) intersects the margin-grown
 * viewport. The rect is converted to sim pixels with the same `tileSize` the light layer uses.
 * @param {{ x: number, y: number, w: number, h: number }} rect
 * @param {{ x: number, y: number, width: number, height: number }} viewport
 * @param {number} [tileSize=64] @param {number} [marginTiles=LIGHT_CULL_MARGIN_TILES]
 * @returns {boolean}
 */
export function tileRectInViewport(rect, viewport, tileSize = 64, marginTiles = LIGHT_CULL_MARGIN_TILES) {
  if (!rect) return false;
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) return true;
  const grown = growViewport(viewport, tileSize, marginTiles);
  return aabbIntersects(rect.x * tileSize, rect.y * tileSize, rect.w * tileSize, rect.h * tileSize, grown);
}
