/**
 * pinch.js — Milestone 7: the pure half of the pinch-to-zoom gesture.
 *
 * The gesture lives in `TouchControls.js` (DOM pointers) and the view lives in `game.js` (engine),
 * so the arithmetic that both must agree on is exported here: how far two fingers are apart, when
 * a touch pair is a real pinch rather than a two-finger fidget, the ratio to report, and whether
 * the gesture changed anything worth persisting.
 *
 * The last one is the point of the slop rule (Gate-2 blocker 2): a pair of touches that never
 * travels `PINCH_SLOP_PX` apart is capacitive jitter, and persisting it would silently replace the
 * player's `'auto'` field of view with a fixed scale they have no touch control to undo.
 *
 * Pure: no DOM, no engine.
 *
 * @module games/harvest-hollow/touch/pinch
 */

/** Movement (px) either finger must travel before the pair counts as a pinch. */
export const PINCH_SLOP_PX = 10;

/** A persisted zoom must differ from the gesture's starting scale by more than this. */
export const PINCH_PERSIST_EPSILON = 0.005;

/**
 * Distance between two pointer positions.
 * @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b
 * @returns {number}
 */
export function fingerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Whether a two-finger pair has moved far enough to BE a pinch: the fingers were far enough apart
 * to read a ratio from, and the distance changed by at least the slop.
 * @param {number} startDistance @param {number} distance
 * @param {number} [slop=PINCH_SLOP_PX]
 * @returns {boolean}
 */
export function isPinchMotion(startDistance, distance, slop = PINCH_SLOP_PX) {
  return (
    Number.isFinite(startDistance) &&
    Number.isFinite(distance) &&
    startDistance >= slop &&
    Math.abs(distance - startDistance) >= slop
  );
}

/**
 * The scale ratio to report against the gesture's start distance. Degenerate starts answer 1 so a
 * caller can never divide by (nearly) zero.
 * @param {number} startDistance @param {number} distance
 * @param {number} [slop=PINCH_SLOP_PX]
 * @returns {number}
 */
export function pinchRatio(startDistance, distance, slop = PINCH_SLOP_PX) {
  if (!Number.isFinite(startDistance) || !Number.isFinite(distance) || startDistance < slop) return 1;
  return distance / startDistance;
}

/**
 * Whether the gesture's final scale is worth writing to settings. A no-op pinch keeps the
 * player's `'auto'` field of view intact.
 * @param {number} startK @param {number} finalK
 * @param {number} [epsilon=PINCH_PERSIST_EPSILON]
 * @returns {boolean}
 */
export function shouldPersistPinch(startK, finalK, epsilon = PINCH_PERSIST_EPSILON) {
  return Number.isFinite(startK) && Number.isFinite(finalK) && Math.abs(finalK - startK) > epsilon;
}
