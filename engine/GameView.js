/**
 * GameView.js — viewport, zoom, DPI and coordinate conversion.
 *
 * Source mapping (StardewValley/Game1.cs):
 *  - the `zoom_dirty` block in `_update` (L3739-3762), driven by `options.desiredUIScale` /
 *    `options.baseUIScale` / `options.desiredBaseZoomLevel` / `options.baseZoomLevel`
 *    -> `GameView.desiredZoom` / `GameView.zoom` / `GameView.uiScale` / `GameView.dirty`.
 *  - `options.desiredUIScale < 0 -> desiredUIScale = desiredBaseZoomLevel` (L3745-3748)
 *    -> `GameView._resolveUiScale()`.
 *  - `forceSnapOnNextViewportUpdate = true` (L3755) -> `GameView.forceSnap`.
 *  - `refreshWindowSettings()` (L3761) -> `GameEngine._syncView()` -> `GameEngine.resize()`.
 *  - `Game1.ShouldDrawOnBuffer()` (L13654-13665) has no direct port here: MonoGame upscaled by
 *    blitting a full-screen backbuffer into `scaled_render_target`, whereas this engine folds the
 *    upscale into the canvas backing store and transform. See `GameEngine.shouldDrawOnBuffer()`.
 *
 * Coordinate conventions
 * ----------------------
 * LOGICAL  - fixed-resolution "game pixels" (default 1280x720), origin top-left, Y grows DOWN
 *            (native Canvas 2D orientation). Convert to a Y-up world with `view.flipY(y)`, which
 *            returns `logicalHeight - y` so no module hard-codes the resolution again.
 * BUFFER   - `canvas.width/height` device pixels. `buffer = logical * k`, with
 *            `k === scale * devicePixelRatio` (buffer pixels per logical pixel).
 * CSS      - `canvas.getBoundingClientRect()` pixels, used only for DOM hit-testing.
 *
 * Two sizing modes (`options.letterbox`), matching the two ways `Game1` has ever sized its backbuffer:
 *
 *  - `letterbox: true` (the default, and what the engine's own tests pin) - the logical area is the
 *    authored resolution and the canvas is the largest multiple of it that fits, so a window whose
 *    aspect differs from the game's gets black bars. Letterboxing is done in CSS (the parent centres
 *    the canvas) rather than in the canvas transform, so the world transform stays a pure
 *    `setTransform(k, 0, 0, k, 0, 0)` and hit-testing never has to subtract a centreing offset.
 *  - `letterbox: false` - the backbuffer follows the window, which is what `Game1` does in windowed
 *    and full-screen mode: `logicalWidth/Height` grow to cover the container at the current zoom, the
 *    canvas always fills the parent exactly, and a wider window simply shows more of the map. There is
 *    nothing to letterbox, and no upper clamp on zoom: a bigger zoom shrinks the logical area instead
 *    of growing the canvas, so the canvas still cannot overflow its parent. This is the mode that
 *    turns `zoom` into a field-of-view control - see {@link GameView#resize}.
 *
 * Zoom semantics
 * --------------
 * `zoom` is an absolute multiple of art pixels, matching `options.baseZoomLevel`: 2 means one art
 * pixel occupies two CSS pixels. A negative value means "auto-fit the container to the largest
 * integer scale", or a fractional downscale when even 1:1 does not fit; {@link GameView#fitScale}
 * reports what auto-fit resolves to. In letterbox mode the chosen scale is clamped so the canvas never
 * exceeds the container (a canvas larger than its parent would overflow the page and blur the pointer
 * mapping). In fill mode it is not clamped at all, because scale trades visible world for screen size
 * rather than canvas size.
 *
 * @module GameView
 */

/**
 * @typedef {Object} ViewRect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/** Auto-fit sentinel for {@link GameView#zoom} and {@link GameView#desiredUiScale}. */
export const AUTO = -1;

export class GameView {
  /**
   * @param {Object} [options]
   * @param {number} [options.logicalWidth=1280]  Base resolution width in game pixels.
   * @param {number} [options.logicalHeight=720]  Base resolution height in game pixels.
   * @param {number} [options.zoom=AUTO]          Art-pixel multiple, or negative to auto-fit.
   * @param {number|null} [options.uiScale=null]  null/negative => follows zoom (`AUTO`).
   * @param {boolean} [options.integerZoom=true]  Pixel art: never pick a fractional scale.
   * @param {boolean} [options.letterbox=true]    False => the logical area covers the container, so the
   *                                              canvas fills the window and extra window shows extra world.
   * @param {number|null} [options.dpr=null]      null => `window.devicePixelRatio`.
   */
  constructor(options = {}) {
    /** @type {number} Visible area width in game pixels. Constant in letterbox mode; follows the
     *  container divided by `scale` in fill mode. */
    this.logicalWidth = options.logicalWidth ?? 1280;
    /** @type {number} Visible area height in game pixels. See `logicalWidth`. */
    this.logicalHeight = options.logicalHeight ?? 720;

    /**
     * The authored reference resolution, which is what auto-fit measures the container against. In
     * letterbox mode `logicalWidth/Height` are always equal to these; in fill mode they move with the
     * window and this does not, so `0` (auto-fit) keeps meaning the same thing at every container size.
     */
    this.baseWidth = this.logicalWidth;
    /** @type {number} See `baseWidth`. */
    this.baseHeight = this.logicalHeight;

    /** @type {number} Requested zoom (`options.desiredBaseZoomLevel`). */
    this.desiredZoom = options.zoom ?? AUTO;
    /** @type {number} Applied zoom (`options.baseZoomLevel`). */
    this.zoom = this.desiredZoom;

    /** @type {number} Requested UI scale; AUTO means "follow zoom". */
    this.desiredUiScale = options.uiScale ?? AUTO;
    /** @type {number} Applied UI scale (`options.baseUIScale`); scales menus and the HUD only. */
    this.uiScale = this._resolveUiScale();

    /** @type {boolean} Pixel art: never pick a fractional scale. */
    this.integerZoom = options.integerZoom ?? true;
    /** @type {boolean} False => the canvas always covers its parent; see the module header. */
    this.letterbox = options.letterbox ?? true;
    /** @type {number} */
    this.dpr =
      options.dpr ?? (typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1);

    /** @type {boolean} Mirrors `forceSnapOnNextViewportUpdate`: recompute even if the size is unchanged. */
    this.forceSnap = true;
    /** @type {boolean} Mirrors `zoom_dirty`: the engine re-applies viewport settings once. */
    this.dirty = true;

    /** @type {number} Applied scale: art pixels (logical pixels) per CSS pixel. */
    this.scale = 1;
    /** @type {number} The scale auto-fit would pick for the last measured container. */
    this.fitScale = 1;
    /** @type {number} Buffer pixels per logical pixel (`scale * dpr`); the transform multiplier. */
    this.k = 1;

    /** @type {number} Visible canvas size in device pixels (`canvas.width`). */
    this.bufferWidth = 0;
    /** @type {number} Visible canvas size in device pixels (`canvas.height`). */
    this.bufferHeight = 0;
    /** @type {number} Visible canvas size in CSS pixels. */
    this.cssWidth = 0;
    /** @type {number} Visible canvas size in CSS pixels. */
    this.cssHeight = 0;

    /** @type {null | ((view: GameView) => void)} Called by the engine after a successful resize. */
    this.onChange = null;
  }

  /**
   * `options.desiredUIScale < 0` collapses onto the base zoom (Game1.cs L3743-3751). In auto-fit
   * mode there is no authored level, so the UI follows whichever scale is actually in use.
   * @returns {number}
   */
  _resolveUiScale() {
    if (this.desiredUiScale >= 0) return this.desiredUiScale;
    if (this.zoom > 0) return this.zoom;
    return Math.max(1, this.scale);
  }

  /**
   * `options.desiredBaseZoomLevel = value` (Game1.cs L3752-3757).
   * @param {number} value Art-pixel multiple, or a negative number for auto-fit.
   * @returns {boolean} true when the zoom actually changed (the caller should refresh settings).
   */
  setZoom(value) {
    const next = value < 0 ? AUTO : Math.max(0.1, value);
    if (this.desiredZoom === next) return false;
    this.desiredZoom = next;
    this.zoom = next;
    this.uiScale = this._resolveUiScale();
    this.dirty = true;
    this.forceSnap = true;
    return true;
  }

  /**
   * `options.desiredUIScale = value` (Game1.cs L3743-3751). Pass a negative number to follow zoom.
   * @param {number} value
   * @returns {boolean} true when the UI scale actually changed.
   */
  setUiScale(value) {
    const next = value < 0 ? AUTO : Math.max(0.1, value);
    if (this.desiredUiScale === next) return false;
    this.desiredUiScale = next;
    this.uiScale = this._resolveUiScale();
    this.dirty = true;
    return true;
  }

  /**
   * Chooses the scale and sizes both the logical area and the backing store. This is the numeric half
   * of `refreshWindowSettings()`; the DOM half lives in `GameEngine.resize()`.
   *
   * Letterbox mode keeps the authored logical area and scales the canvas to fit the container inside
   * it. Fill mode does the opposite, which is what turns `zoom` into a field-of-view control: the
   * canvas is pinned to the container and the logical area - the visible slice of the world - becomes
   * `container / zoom`. Zooming in therefore makes the farmer and the tiles bigger while showing less
   * farm, zooming out shows a wider view, and the window is covered either way.
   *
   * @param {number} cssContainerWidth  Available width of the canvas' parent, in CSS pixels.
   * @param {number} cssContainerHeight Available height of the canvas' parent, in CSS pixels.
   * @param {number} [dpr]              Updated devicePixelRatio (window moved between monitors).
   * @returns {boolean} true when something changed.
   */
  resize(cssContainerWidth, cssContainerHeight, dpr = undefined) {
    if (typeof dpr === 'number' && dpr > 0 && dpr !== this.dpr) {
      this.dpr = dpr;
      this.forceSnap = true;
    }

    const containerWidth = Math.max(0.0001, cssContainerWidth);
    const containerHeight = Math.max(0.0001, cssContainerHeight);

    // Auto-fit means "fit the authored resolution into the container", and it is measured against
    // `baseWidth/baseHeight` for that reason: in fill mode the logical area is the thing that changes,
    // so measuring the fit against it would be circular.
    const fit = Math.min(containerWidth / this.baseWidth, containerHeight / this.baseHeight);
    /** What `zoom = AUTO` resolves to right now, which the game uses as the reference for its steps. */
    this.fitScale = fit;

    const wanted = this.zoom < 0 ? fit : this.zoom;
    let target;
    if (!this.letterbox) {
      // Fill mode: a bigger zoom shrinks the visible world instead of growing the canvas, so the
      // canvas cannot overflow the parent and there is nothing to clamp it against.
      target = wanted;
    } else if (!this.integerZoom || fit < 1) {
      // Zoom is absolute, so it must still fit the container: a canvas wider than its parent would
      // spill past the viewport and skew pointer coordinates.
      //
      // Below 1:1 no integer scale fits at all, so the choice is clip the world or downscale by a
      // fraction. Downscaling wins: `image-rendering: pixelated` stays legible and the whole farm
      // view stays visible, which is what a narrow embedded pane needs.
      target = Math.min(wanted, fit);
    } else {
      // Whole art pixels whenever at least 1:1 fits — that is what keeps the upscale crisp.
      target = Math.min(Math.floor(wanted), Math.floor(fit));
    }
    target = Math.max(0.05, target);

    const nextLogicalWidth = this.letterbox
      ? this.logicalWidth
      : Math.max(1, Math.round(containerWidth / target));
    // Height is derived from the width rather than divided on its own, so the logical area keeps the
    // container's exact aspect and `k` stays isotropic instead of differing per axis by the rounding.
    const nextLogicalHeight = this.letterbox
      ? this.logicalHeight
      : Math.max(1, Math.round((nextLogicalWidth * containerHeight) / containerWidth));
    const nextCssWidth = this.letterbox ? nextLogicalWidth * target : containerWidth;
    const nextCssHeight = this.letterbox ? nextLogicalHeight * target : containerHeight;
    // Round the backing store, then derive `k` from the rounded value so the transform stays exact
    // and never accumulates sub-pixel drift at fractional device pixel ratios.
    const nextBufferWidth = Math.max(1, Math.round(nextCssWidth * this.dpr));
    const nextBufferHeight = Math.max(1, Math.round(nextCssHeight * this.dpr));

    // Fill mode changes the visible world whenever the container changes, even when the zoom never
    // moved, so the changed test has to watch the logical area and the canvas and not just the scale.
    // In letterbox mode every extra comparison is a pure function of the ones that were already here.
    const changed =
      this.forceSnap ||
      this.scale !== target ||
      this.bufferWidth === 0 ||
      this.cssWidth === 0 ||
      nextLogicalWidth !== this.logicalWidth ||
      nextLogicalHeight !== this.logicalHeight ||
      nextBufferWidth !== this.bufferWidth ||
      nextBufferHeight !== this.bufferHeight;

    this.scale = target;
    this.logicalWidth = nextLogicalWidth;
    this.logicalHeight = nextLogicalHeight;
    this.cssWidth = nextCssWidth;
    this.cssHeight = nextCssHeight;
    this.bufferWidth = nextBufferWidth;
    this.bufferHeight = nextBufferHeight;
    this.k = this.bufferWidth / this.logicalWidth;
    this.uiScale = this._resolveUiScale();

    this.forceSnap = false;
    this.dirty = false;

    if (changed && typeof this.onChange === 'function') this.onChange(this);
    return changed;
  }

  /**
   * Applies the world->buffer transform, replacing `GraphicsDevice.Viewport`. Everything downstream
   * (cameras, sprite sheets, tilemaps) works in logical units once this has been called.
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} [offsetX=0] Sub-viewport offset in logical pixels (local co-op split screen).
   * @param {number} [offsetY=0]
   * @returns {CanvasRenderingContext2D} the same ctx, for chaining
   */
  applyTransform(ctx, offsetX = 0, offsetY = 0) {
    ctx.setTransform(this.k, 0, 0, this.k, this.k * offsetX, this.k * offsetY);
    return ctx;
  }

  /**
   * Inverse of {@link GameView#applyTransform}. Note this expects BUFFER pixels, not logical ones;
   * mouse coordinates from `InputManager` are already logical.
   *
   * @param {number} bufferX
   * @param {number} bufferY
   * @returns {{ x: number, y: number }} logical coordinates
   */
  toLogical(bufferX, bufferY) {
    return { x: bufferX / this.k, y: bufferY / this.k };
  }

  /**
   * Converts a DOM pointer position (client CSS pixels) into logical game pixels.
   * @param {number} clientX
   * @param {number} clientY
   * @param {DOMRect} rect `canvas.getBoundingClientRect()`
   * @returns {{ x: number, y: number }} logical coordinates
   */
  toLogicalFromCss(clientX, clientY, rect) {
    // CSS px -> buffer px through the rect ratio (immune to CSS rounding), then buffer -> logical.
    const bx = ((clientX - rect.left) / rect.width) * this.bufferWidth;
    const by = ((clientY - rect.top) / rect.height) * this.bufferHeight;
    return this.toLogical(bx, by);
  }

  /**
   * Converts logical game pixels back to client CSS pixels, for positioning DOM overlays.
   * @param {number} logicalX
   * @param {number} logicalY
   * @param {DOMRect} rect
   * @returns {{ x: number, y: number }}
   */
  toCss(logicalX, logicalY, rect) {
    return {
      x: rect.left + (logicalX / this.logicalWidth) * rect.width,
      y: rect.top + (logicalY / this.logicalHeight) * rect.height,
    };
  }

  /**
   * Y-flip helper for a Y-up world convention: `worldY = logicalHeight - canvasY`.
   * @param {number} logicalY
   * @returns {number}
   */
  flipY(logicalY) {
    return this.logicalHeight - logicalY;
  }

  /**
   * @param {number} logicalX
   * @param {number} logicalY
   * @returns {boolean} true when the point lies inside the visible logical area
   */
  contains(logicalX, logicalY) {
    return (
      logicalX >= 0 && logicalY >= 0 &&
      logicalX < this.logicalWidth && logicalY < this.logicalHeight
    );
  }

  /**
   * @returns {ViewRect} the full logical area as a rect-like object
   */
  logicalRect() {
    return { x: 0, y: 0, width: this.logicalWidth, height: this.logicalHeight };
  }
}
