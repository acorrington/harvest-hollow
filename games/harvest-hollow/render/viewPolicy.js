/**
 * viewPolicy.js — Milestone 7: the shell's field-of-view policy.
 *
 * The engine expresses zoom as an art-pixel multiple `k` (CSS px per art pixel) and, in fill
 * mode, applies it verbatim (`GameView.resize` only floors it at 0.05). The authored view is
 * 1280x720 logical, so "AUTO" — which the shipped game booted with — pins the logical width at
 * 1280 and shows 80 art tiles across regardless of screen: a desktop sees 15-24 px tiles and a
 * 390 px phone sees 4.9, where the farmer is five pixels tall.
 *
 * This module replaces "fit" with a FIELD OF VIEW measured in tiles:
 *
 *   - a desktop targets `TILES_ACROSS.fine` tiles across and at least `TILES_TALL_MIN.fine` tall;
 *   - a touch device targets the smaller touch budgets, which is what makes a phone readable;
 *   - `k` is clamped to [MIN_PX_PER_TILE, MAX_PX_PER_TILE] / ART_TILE, so the art never shrinks
 *     below legibility or grows past the point where a 16 px sprite reads as abstract shapes.
 *
 * `k` is chosen as `min(cssW / (tilesAcross * ART_TILE), cssH / (tilesTall * ART_TILE))` — the
 * tighter axis wins, so BOTH budgets are guaranteed (or the clamp floor wins on a window too
 * small for either). A landscape phone therefore gets its tiles from the short axis.
 *
 * Pure: no DOM, no engine import, no side effects. `main.js`/`game.js` own applying `k` through
 * the same seam the zoom keys use (`view.setZoom` -> `engine.resize()` -> `syncViewport`).
 *
 * @module games/harvest-hollow/render/viewPolicy
 */

import { ART_TILE } from '../constants.js';

/** @typedef {'fine' | 'touch'} DeviceClass */

/**
 * Target field of view per device class, in art tiles. `across` is the horizontal budget and
 * `tall` the minimum vertical one; `min()` of the two resulting scales guarantees both.
 */
export const FOV = Object.freeze({
  fine: Object.freeze({ across: 24, tall: 12 }),
  touch: Object.freeze({ across: 14, tall: 10 }),
});

/**
 * Legibility floor and ceiling for the art scale, in CSS pixels per art tile. Below ~24 px a
 * 16 px sprite's features collapse; above ~64 px the art reads as flat blocks and the field of
 * view is too narrow to farm in.
 */
export const PX_PER_TILE = Object.freeze({ min: 24, max: 64 });

/** The user-zoom step, matching the shell's existing `-`/`=` behaviour. */
export const ZOOM_STEP = 1.25;

/** `k` bounds derived from {@link PX_PER_TILE}: k = CSS px per art pixel. */
export const K_MIN = PX_PER_TILE.min / ART_TILE;
export const K_MAX = PX_PER_TILE.max / ART_TILE;

/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Which budgets a viewport gets. Touch is the explicit device-class input (the shell already
 * tracks `(pointer: coarse)` in `touchMode`), never inferred from size: a small desktop window
 * is still a desktop.
 * @param {DeviceClass} deviceClass
 */
export function fovFor(deviceClass) {
  return FOV[deviceClass === 'touch' ? 'touch' : 'fine'];
}

/**
 * The `k` that satisfies a tiles-across/-tall field of view, before the legibility clamp.
 * @param {{ cssWidth: number, cssHeight: number, deviceClass?: DeviceClass }} input
 * @returns {{ k: number, limitedBy: 'width' | 'height' }}
 */
export function fieldOfViewScale({ cssWidth, cssHeight, deviceClass = 'fine' }) {
  const fov = fovFor(deviceClass);
  // Non-finite dimensions cannot describe a window; one CSS pixel keeps the arithmetic defined
  // and lets the clamp floor answer (Gate-2 nit).
  const width = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 1;
  const height = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 1;
  const kWidth = width / (fov.across * ART_TILE);
  const kHeight = height / (fov.tall * ART_TILE);
  // The SMALLER scale shows MORE tiles, so min() is the only choice that honours both budgets.
  return kWidth <= kHeight ? { k: kWidth, limitedBy: 'width' } : { k: kHeight, limitedBy: 'height' };
}

/**
 * Resolve the scale the view should run at.
 *
 * `userK` is an absolute art-pixel multiple once the player has pressed `-`/`=` (persisted), or
 * `null`/`'auto'` to follow the device budget (`0` resets to auto). The legibility clamp applies
 * to BOTH paths: a stored zoom from a bigger window must not produce a 10 px tile on a phone,
 * and the policy floor is the floor for the keys too.
 *
 * @param {{
 *   cssWidth: number,
 *   cssHeight: number,
 *   deviceClass?: DeviceClass,
 *   userK?: number | 'auto' | null,
 * }} input
 * @returns {{ k: number, auto: boolean, limitedBy: 'width' | 'height' | 'user', clamped: boolean }}}
 */
export function computeZoomPlan({ cssWidth, cssHeight, deviceClass = 'fine', userK = 'auto' }) {
  const wantsUser = typeof userK === 'number' && Number.isFinite(userK) && userK > 0;
  const field = fieldOfViewScale({ cssWidth, cssHeight, deviceClass });
  const raw = wantsUser ? userK : field.k;
  const k = clamp(raw, K_MIN, K_MAX);
  return {
    k,
    auto: !wantsUser,
    limitedBy: wantsUser ? 'user' : field.limitedBy,
    clamped: k !== raw,
  };
}

/**
 * Step the user's zoom with `-`/`=`/`0`, starting from whatever the view is showing now.
 * `0` resets to auto (the caller resolves the auto scale for the current device); `-`/`=` step
 * multiplicatively from the CURRENT applied scale and clamp into the same range, so a press at
 * an end of the range still returns a legal value.
 * @param {number} currentK the applied scale right now
 * @param {1 | -1 | 0} direction 1 zooms in, -1 out, 0 resets to auto
 * @returns {{ userK: number | 'auto' }}
 */
export function stepZoom(currentK, direction) {
  if (direction === 0) return { userK: 'auto' };
  const base = Number.isFinite(currentK) && currentK > 0 ? currentK : K_MIN;
  return { userK: clamp(base * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), K_MIN, K_MAX) };
}

/**
 * The caption the zoom keys toast, in the vocabulary the existing keys use: 1.00 is this
 * device's own default field of view, which is what `0` restores.
 * @param {number} k @param {number} autoK
 * @returns {string}
 */
export function zoomLabel(k, autoK) {
  const base = Number.isFinite(autoK) && autoK > 0 ? autoK : K_MIN;
  return `x${(k / base).toFixed(2)} of the default view`;
}

/** Art tiles visible at a scale — the shell's status line and the tests both read this. */
export function tilesVisible(cssWidth, cssHeight, k) {
  const scale = k * ART_TILE;
  return {
    x: Math.max(0, cssWidth / scale),
    y: Math.max(0, cssHeight / scale),
  };
}
