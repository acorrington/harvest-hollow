/**
 * Camera.js — the engine runtime's viewport camera (Phase 1 extraction).
 *
 * Game-agnostic: no world constants and no branding live here. A game supplies the scale
 * (`pixelZoom`) and the map bounds (a live `bounds` provider plus a static `defaultBounds`
 * fallback) through the constructor, and wires `bounds` to whatever owns the map — the demo
 * points it at the session's active location so the clamp follows the player between maps.
 *
 * Coordinate conventions
 * ----------------------
 * WORLD    the game's own pixel space (the demo's sim scale: 64 px tiles), where `x`/`y` live.
 * LOGICAL  view pixels. The engine has already applied its scale x devicePixelRatio transform,
 *          so a layer never multiplies by DPI; `worldToLogical`/`logicalToWorld` convert.
 *
 * The two conversions are deliberately asymmetric: `worldToLogical` ADDS the shake offset so
 * the shaken world — and everything anchored through it — moves with the shake, while
 * `logicalToWorld` does NOT subtract it, so mouse aiming stays steady while the camera shakes.
 */

import { clamp, smoothing } from './math.js';

export class Camera {
  /**
   * @param {Object} [options]
   * @param {number} [options.pixelZoom=1] World px per logical px — the demo's `PIXEL_ZOOM` (4).
   * @param {(() => { width: number, height: number })|null} [options.bounds=null]
   *   Live bounds provider in world px, re-read on every clamp. Null => {@link Camera#defaultBounds}.
   * @param {{ width: number, height: number }|null} [options.defaultBounds=null]
   *   Static fallback bounds in world px. Null and no provider => clamping is a no-op.
   */
  constructor(options = {}) {
    this.x = 0;
    this.y = 0;
    this.shake = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    /** @type {number} World px per logical px. */
    this.pixelZoom = options.pixelZoom ?? 1;
    /**
     * Optional `( ) => { width, height }` bounds provider in world px. The game wires it to
     * whichever object owns the active map, so the clamp follows the player between locations;
     * while it is null the clamp falls back to {@link Camera#defaultBounds}.
     * @type {(() => { width: number, height: number })|null}
     */
    this.bounds = options.bounds ?? null;
    /** @type {{ width: number, height: number }|null} */
    this.defaultBounds = options.defaultBounds ?? null;
  }

  /**
   * Resolves a follow/snap target: anything with a `.center()` (an entity) or a plain
   * `{ x, y }` point (headless state) both work, so a game's data shape never matters here.
   * @param {{ center?: () => { x: number, y: number }, x?: number, y?: number }} target
   * @returns {{ x: number, y: number }}
   * @private
   */
  _targetPoint(target) {
    const point = typeof target?.center === 'function' ? target.center() : target;
    return { x: point?.x ?? 0, y: point?.y ?? 0 };
  }

  /** Instantly frame a target — a plain `{ x, y }` or anything with `.center()`. Boot/reset use. */
  snapTo(target, view) {
    const center = this._targetPoint(target);
    // The visible window in world px: the logical view is scaled by `pixelZoom` (Phase 11.0).
    this.x = center.x - (view.logicalWidth * this.pixelZoom) / 2;
    this.y = center.y - (view.logicalHeight * this.pixelZoom) / 2;
    this.clamp(view);
    this.applyOffset();
  }

  /**
   * Frame-rate-independent smooth follow: eases `x`/`y` toward centering `target`, clamps against
   * the active bounds, and refreshes the shake offset. Call once per tick with the frame's `dt`.
   * @param {{ center?: () => { x: number, y: number }, x?: number, y?: number }} target
   * @param {import('./GameView.js').GameView} view
   * @param {number} dt Seconds since the last tick.
   * @param {number} [rate=6.5] Higher snaps faster (per-second rate; see `smoothing`).
   * @returns {Camera} this, for chaining.
   */
  follow(target, view, dt, rate = 6.5) {
    const point = this._targetPoint(target);
    const t = smoothing(rate, dt);
    const targetX = point.x - (view.logicalWidth * this.pixelZoom) / 2;
    const targetY = point.y - (view.logicalHeight * this.pixelZoom) / 2;
    this.x += (targetX - this.x) * t;
    this.y += (targetY - this.y) * t;
    this.clamp(view);
    this.applyOffset();
    return this;
  }

  /**
   * Keeps the view inside the active map. When the map is smaller than the window the map is
   * centred, which is exactly what `Game1` does for a small location (`viewport` clamping). The
   * bounds come from {@link Camera#bounds} when set — the game points it at the active location —
   * with {@link Camera#defaultBounds} as the fallback, and neither means no clamping.
   * @param {import('./GameView.js').GameView} view
   */
  clamp(view) {
    const bounds = this.bounds ? this.bounds() : this.defaultBounds;
    if (!bounds) return;
    this._clampTo(this, bounds.width, bounds.height, view);
  }

  /**
   * Clamps against an explicit map size instead of the configured bounds.
   * @param {number} mapWidth @param {number} mapHeight
   * @param {import('./GameView.js').GameView} view
   */
  clampTo(mapWidth, mapHeight, view) {
    this._clampTo(this, mapWidth, mapHeight, view);
  }

  /** @private */
  _clampTo(cam, mapWidth, mapHeight, view) {
    // Map bounds are world px, so the window has to be too (Phase 11.0).
    const w = view.logicalWidth * this.pixelZoom;
    const h = view.logicalHeight * this.pixelZoom;
    cam.x = mapWidth <= w ? (mapWidth - w) / 2 : clamp(cam.x, 0, mapWidth - w);
    cam.y = mapHeight <= h ? (mapHeight - h) / 2 : clamp(cam.y, 0, mapHeight - h);
  }

  /**
   * Applies the shake decay and writes the integer offset used by the renderer. `shake` stays in
   * logical-px semantics (the view-space wobble the setters tuned), so the offset is written in
   * world px — `* pixelZoom` — because `x`/`y` and everything that subtracts them
   * ({@link Camera#worldToLogical}) live at world scale.
   */
  applyOffset() {
    if (this.shake <= 0.01) {
      this.offsetX = 0;
      this.offsetY = 0;
      return;
    }
    this.offsetX = Math.round((Math.random() - 0.5) * this.shake * this.pixelZoom);
    this.offsetY = Math.round((Math.random() - 0.5) * this.shake * this.pixelZoom);
  }

  /**
   * World px -> logical px: subtract the camera, add the shake offset (so the shaken world — and
   * everything anchored through this — moves with the shake), then scale the view down by
   * `1 / pixelZoom`. The engine's transform already handles scale and DPI.
   * @param {number} x @param {number} y
   * @returns {{ x: number, y: number }}
   */
  worldToLogical(x, y) {
    return {
      x: (x - this.x + this.offsetX) / this.pixelZoom,
      y: (y - this.y + this.offsetY) / this.pixelZoom,
    };
  }

  /**
   * Logical px -> world px, for mouse targeting and hover highlighting. Deliberately does NOT
   * subtract the shake offset, so aiming stays steady while the camera shakes (the asymmetry
   * documented at the top of this module).
   * @param {number} x @param {number} y
   * @returns {{ x: number, y: number }}
   */
  logicalToWorld(x, y) {
    return { x: x * this.pixelZoom + this.x, y: y * this.pixelZoom + this.y };
  }
}