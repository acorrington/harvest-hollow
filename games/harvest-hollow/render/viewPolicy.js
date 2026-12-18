/**
 * viewPolicy.js — the shell's field-of-view policy (Milestone 7, retuned by Milestone 8).
 *
 * The engine expresses zoom as an art-pixel multiple `k` (CSS px per art pixel) and, in fill
 * mode, applies it verbatim (`GameView.resize` only floors it at 0.05). "AUTO" would pin the
 * logical width at 1280 and show 80 art tiles across regardless of screen.
 *
 * This module replaces "fit" with a FIELD OF VIEW measured in tiles:
 *
 *   - a desktop targets `FOV.fine.across` (16) tiles across — the intimate Stardew-style camera
 *     (the Milestone 8 brief's 14-18 tiles wide) — with a loose tall budget (8) that only guards
 *     narrow portrait-shaped desktop windows;
 *   - a touch device targets `FOV.touch` (10 across, 10 tall) so a phone portrait shows ~10 tiles
 *     wide with room for the thumb controls;
 *   - `k` is clamped to [K_MIN, K_MAX] = [PX_PER_TILE.min, PX_PER_TILE.max] / ART_TILE (32..128
 *     CSS px per 16 px art tile, k 2..8), so the art stays legible and the closer camera fits up
 *     to ~2048 px wide windows.
 *
 * Zooming OUT is further bounded by a viewport-relative floor (Milestone 8): the view can never
 * widen past `1 / ZOOM_OUT_FACTOR` (~1.54x) of the device's own default field of view. Without it
 * a player could pinch out to reveal most of the 120x96 overworld; with it, desktop 1222 px stops
 * at ~24.6 tiles across and a 390 px phone at ~12.2 tiles across (and never below 32 px/tile).
 *
 * `k` is chosen as `min(cssW / (across * ART_TILE), cssH / (tall * ART_TILE))` — the tighter axis
 * wins, so BOTH budgets are guaranteed (or a clamp wins on an extreme window). A landscape phone
 * therefore gets its tiles from the short axis.
 *
 * `clampShakeOffset` is the companion camera rule: the engine Camera clamps the view inside the
 * map, then adds a screen-shake offset AFTER the clamp — at a map border that offset could reveal
 * empty void. The shell clamps the offset itself (game-agnostic engine untouched) so the shaken
 * frame stays inside [0, map - view] without touching the camera's world-to-logical contract.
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
 * Milestone 8 tightened these from 24x12 / 14x10 to the closer camera: 16x8 desktop (16 across
 * on any 16:9 monitor — 1920x920 gives ~16.7 across, inside the 14-18 band), 10x10 touch.
 */
export const FOV = Object.freeze({
  fine: Object.freeze({ across: 16, tall: 8 }),
  touch: Object.freeze({ across: 10, tall: 10 }),
});

/**
 * Legibility floor and ceiling for the art scale, in CSS pixels per art tile. The Milestone 8
 * floor is 32 px/tile (was 24): pinch-out cannot reveal the whole overworld. The ceiling is
 * 128 px/tile (was 64) so the closer 16-tiles-across default still fits up to ~2048 px wide.
 */
export const PX_PER_TILE = Object.freeze({ min: 32, max: 128 });

/** The user-zoom step, matching the shell's existing `-`/`=` behaviour. */
export const ZOOM_STEP = 1.25;

/**
 * The viewport-relative zoom-out floor: `k` may never fall below `autoK * ZOOM_OUT_FACTOR`, so the
 * field of view can widen to at most 1/0.65 (~1.54x) the device's default tiles-across.
 */
export const ZOOM_OUT_FACTOR = 0.65;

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
  // and lets the clamp floor answer.
  const width = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 1;
  const height = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 1;
  const kWidth = width / (fov.across * ART_TILE);
  const kHeight = height / (fov.tall * ART_TILE);
  // The SMALLER scale shows MORE tiles, so min() is the only choice that honours both budgets.
  return kWidth <= kHeight ? { k: kWidth, limitedBy: 'width' } : { k: kHeight, limitedBy: 'height' };
}

/**
 * The device's own default scale for a window (the auto field of view, clamped): the "x1.00"
 * reference {@link zoomLabel} and the zoom-out floor are measured against.
 * @param {{ cssWidth: number, cssHeight: number, deviceClass?: DeviceClass }} input
 * @returns {number}
 */
export function autoScaleFor({ cssWidth, cssHeight, deviceClass = 'fine' }) {
  return clamp(fieldOfViewScale({ cssWidth, cssHeight, deviceClass }).k, K_MIN, K_MAX);
}

/**
 * The lowest scale a player may zoom out to on this window: the absolute legibility floor or
 * `auto * ZOOM_OUT_FACTOR`, whichever is higher (never above auto, never above K_MAX).
 * @param {{ cssWidth: number, cssHeight: number, deviceClass?: DeviceClass }} input
 * @returns {number}
 */
export function zoomFloorFor(input) {
  const auto = autoScaleFor(input);
  return Math.min(auto, Math.max(K_MIN, auto * ZOOM_OUT_FACTOR));
}

/**
 * Resolve the scale the view should run at.
 *
 * `userK` is an absolute art-pixel multiple once the player has pressed `-`/`=` (persisted), or
 * `null`/`'auto'` to follow the device budget (`0` resets to auto). The clamp applies to BOTH
 * paths: a stored zoom from a bigger window must not produce a sub-floor scale on a phone, and
 * the viewport-relative floor bounds zooming out on every window.
 *
 * @param {{
 *   cssWidth: number,
 *   cssHeight: number,
 *   deviceClass?: DeviceClass,
 *   userK?: number | 'auto' | null,
 * }} input
 * @returns {{
 *   k: number, auto: boolean, limitedBy: 'width' | 'height' | 'user', clamped: boolean,
 *   autoK: number, floorK: number, maxK: number,
 * }}
 */
export function computeZoomPlan({ cssWidth, cssHeight, deviceClass = 'fine', userK = 'auto' }) {
  const wantsUser = typeof userK === 'number' && Number.isFinite(userK) && userK > 0;
  const field = fieldOfViewScale({ cssWidth, cssHeight, deviceClass });
  const autoK = clamp(field.k, K_MIN, K_MAX);
  const floorK = Math.min(autoK, Math.max(K_MIN, autoK * ZOOM_OUT_FACTOR));
  // `raw` is the UNCLAMPED request (the field's own scale in auto mode), so `clamped` reports
  // both the ceiling biting a huge window and the floor saving a tiny one.
  const raw = wantsUser ? userK : field.k;
  const k = clamp(raw, floorK, K_MAX);
  return {
    k,
    auto: !wantsUser,
    limitedBy: wantsUser ? 'user' : field.limitedBy,
    clamped: k !== raw,
    autoK,
    floorK,
    maxK: K_MAX,
  };
}

/**
 * Step the user's zoom with `-`/`=`/`0`, starting from whatever the view is showing now.
 * `0` resets to auto (the caller resolves the auto scale for the current device); `-`/`=` step
 * multiplicatively from the CURRENT applied scale and clamp into `[floorK, K_MAX]` so a press at
 * an end of the range returns a legal value — and never accumulates dead-zone steps below the
 * floor (pass the floor in: `computeZoomPlan(...).floorK`).
 * @param {number} currentK the applied scale right now
 * @param {1 | -1 | 0} direction 1 zooms in, -1 out, 0 resets to auto
 * @param {number} [floorK=K_MIN] the viewport-relative zoom-out floor (never below K_MIN)
 * @returns {{ userK: number | 'auto' }}
 */
export function stepZoom(currentK, direction, floorK = K_MIN) {
  if (direction === 0) return { userK: 'auto' };
  const lo = clamp(Number.isFinite(floorK) ? floorK : K_MIN, K_MIN, K_MAX);
  const base = Number.isFinite(currentK) && currentK > 0 ? Math.max(currentK, lo) : lo;
  return { userK: clamp(base * (direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), lo, K_MAX) };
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

/**
 * Clamp the camera's screen-shake offset so the shaken frame never exposes void past a map
 * border (Milestone 8). `Camera.worldToLogical` renders the visible world as
 * `[camera.x - offsetX, camera.x - offsetX + viewW]`, and `syncViewport` uses the same
 * convention, so when the map is larger than the view the offset is bounded to
 * `[camera.x + viewW - mapWidth, camera.x]` (and the y axis alike). Smaller-than-view maps are
 * left alone: the engine camera centres them and the shake should still wobble in place.
 *
 * Mutates `camera.offsetX` / `camera.offsetY` in place (they are the engine's own public fields)
 * and keeps `engine/Camera.js` untouched.
 *
 * @param {{ x: number, y: number, offsetX: number, offsetY: number, pixelZoom: number }} camera
 * @param {{ width: number, height: number }} bounds the active location's bounds in world px
 * @param {{ logicalWidth: number, logicalHeight: number }} view
 */
export function clampShakeOffset(camera, bounds, view) {
  if (!camera || !bounds || !view) return;
  const w = view.logicalWidth * camera.pixelZoom;
  const h = view.logicalHeight * camera.pixelZoom;
  if (bounds.width > w) {
    const lo = camera.x + w - bounds.width;
    const hi = camera.x;
    camera.offsetX = clamp(camera.offsetX, lo, hi);
  }
  if (bounds.height > h) {
    const lo = camera.y + h - bounds.height;
    const hi = camera.y;
    camera.offsetY = clamp(camera.offsetY, lo, hi);
  }
}
