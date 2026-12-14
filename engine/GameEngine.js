/**
 * GameEngine.js — main loop, render-target setup and system dispatch.
 *
 * Source mapping (StardewValley/Game1.cs):
 *  - `Update(GameTime)` L3663-3705
 *      `input.UpdateStates()` L3667                      -> `input.updateStates(ticks)` (first thing each tick)
 *      `gameModeTicks++` L3740 / `ticks++` L3914         -> `gameModeTicks` / `ticks` (counted per update step)
 *      `zoom_dirty` -> `refreshWindowSettings()` L3739-3762 -> `_syncView()`
 *      out-of-focus pause early return L3902-3906         -> `_canUpdate()` -> `return` (input keeps sampling)
 *      `pauseThenDoFunctionTimer -= ElapsedGameTime.Milliseconds` L3925-3934 -> `_runScheduled()` + `freezeControls`
 *      `delayedActions` drain (L1041, L6428-6435)          -> `nextTick()` / `schedule()`
 *  - `Draw(GameTime)` L13618-13652 and `_draw(GameTime, RenderTarget2D)` L13697+
 *      `SetRenderTarget(uiScreen)` + `Clear(Color.Transparent)` L13628-13630 -> `_beginFrame()` per-buffer clears
 *      `SetRenderTarget(target_screen)` + `Clear(bgColor)` L13706-13724      -> `_beginFrame()` (bgColor = new Color(5,3,4), L2293)
 *      `ShouldDrawOnBuffer()` L13654-13665                                    -> `shouldDrawOnBuffer()`
 *      `renderScreenBuffer(target_screen)` L13636                             -> `_composite()`
 *      ui-mode push/pop mismatch warning + repair loop L13638-13649            -> `_repairUIMode()`
 *      `isDrawing` / `isRenderingScreenBuffer` L13620, L13635                  -> `isDrawing` / `isCompositing`
 *  - `SpriteBatch.Begin(SpriteSortMode.Deferred, BlendState.AlphaBlend, SamplerState.PointClamp)` L13717, L13729
 *      -> `beginBatch()`: `imageSmoothingEnabled = false` (PointClamp),
 *         `globalCompositeOperation = 'source-over'` + `globalAlpha = 1` (AlphaBlend), `save()` (Deferred batch).
 *
 * Not ported on purpose: multiplayer/master-campaign time pausing (L3674-3694), `Rumble`/gamepad
 * axes, `hooks.OnRendering` mod callbacks, lighting (`drawLayers` covers layering), festivals and
 * every mini-game switch statement.
 *
 * Timing model
 * ------------
 * One `requestAnimationFrame` callback == one rendered frame. `performance.now()` gives the raw
 * delta; `MAX_DELTA_TIME_MS` clamps tab-switch spikes so a backgrounded second cannot fast-forward
 * the farm (MonoGame cannot hit this because it drops frames instead of accumulating them).
 * `fixedTimestepMs > 0` selects a Gaffer-style accumulator so farming/collision maths stay
 * deterministic; `interpolationAlpha` is exposed for the renderer.
 *
 * @module GameEngine
 */

import { GameView, AUTO } from './GameView.js';
import { InputManager } from './InputManager.js';

/**
 * Anything with state that wants a per-tick step. Mirrors `Game1.update(GameTime)`.
 * @typedef {Object} Updatable
 * @property {string} [id]
 * @property {number} [order]       Lower runs first. Default 0.
 * @property {boolean} [enabled]    false skips the system without unregistering it.
 * @property {(deltaTime: number, engine: GameEngine) => void} [update] deltaTime in SECONDS.
 * @property {(engine: GameEngine) => void} [onResize]
 * @property {(engine: GameEngine) => void} [onPause]
 * @property {(engine: GameEngine) => void} [onResume]
 * @property {(engine: GameEngine) => void} [onDestroy]
 */

/**
 * Anything that renders. Mirrors `Game1.draw(SpriteBatch, GameTime)`.
 * @typedef {Object} Drawable
 * @property {string} [id]
 * @property {number} [order]       Lower runs first within the draw pass.
 * @property {boolean} [visible]    false skips the draw without unregistering it.
 * @property {'screen'|string} [target] Which buffer to draw into; a name not in `bufferLayers`
 *                                      gets a buffer created lazily.
 * @property {(ctx: CanvasRenderingContext2D, engine: GameEngine) => void} draw
 */

/**
 * Per-tick hand-out object. Systems should store only what they need: every field is rebuilt
 * in place each tick, so keep the reference, not the snapshot.
 * @typedef {Object} GameContext
 * @property {GameEngine} engine
 * @property {GameView} view
 * @property {InputManager} input
 * @property {HTMLCanvasElement} canvas
 * @property {CanvasRenderingContext2D} ctx
 * @property {number} deltaTime         Seconds this update step.
 * @property {number} deltaMs           Milliseconds this update step (C# `ElapsedGameTime.Milliseconds`).
 * @property {number} elapsedTime       Seconds since `start()`, clamped-stream only.
 * @property {number} ticks             Update-step counter (`Game1.ticks`).
 * @property {number} gameModeTicks     Update-step counter, reset on `resetGameModeTicks()` (`Game1.gameModeTicks`).
 * @property {number} interpolationAlpha 0..1 residual for fixed-timestep interpolation.
 */

/**
 * @typedef {Object} BufferSpec
 * @property {string} id                     Buffer name; `'screen'` is reserved for the visible canvas.
 * @property {number} [order]                Composite order, ascending. Defaults to declaration index.
 * @property {GlobalCompositeOperation} [composite] `'source-over'` (AlphaBlend) or `'multiply'` (lightmap).
 * @property {number} [opacity]              0..1 applied while compositing.
 * @property {'logical'|'native'} [resolution='logical'] What sizes the surface and its transform:
 *   - `'logical'` — the visible world area, `view.logicalWidth x view.logicalHeight`, transform
 *     `surface.width / view.logicalWidth`. Camera and layer code is then identical whether it draws to
 *     the screen or to this buffer, which is what a world or lightmap surface wants.
 *   - `'native'` — the visible canvas's own backing store, `view.bufferWidth x view.bufferHeight`,
 *     transform `view.dpr`, so drawing is in CSS pixels at the display's real resolution. Independent of
 *     the world zoom by design: a HUD drawn into a logical surface at 4x zoom is rasterised into a
 *     ~320 px wide strip and then upscaled, which turns 13 px labels into illegible smudges.
 */

/** Engine default: `bgColor = new Color(5, 3, 4)` from Game1.cs L2293. */
const BACKGROUND_COLOR = '#050304';

/** Upper bound on a single frame delta, in ms. Tab switches clamp to this. */
const MAX_DELTA_TIME_MS = 250;

/** Matches MonoGame's default `TargetElapsedTime` of 60 Hz. */
const FIXED_STEP_MS = 1000 / 60;

/** Safety cap on catch-up steps per frame; prevents the classic spiral of death. */
const MAX_STEPS_PER_FRAME = 5;

/** Composite mode used by Stardew's lightmap pass (`drawLayers` reuse this target). */
const LIGHT_TARGETS = new Set(['light', 'lightmap', 'shadow']);

export class GameEngine {
  /**
   * @param {HTMLCanvasElement} canvas The visible canvas element.
   * @param {Object} [options]
   * @param {number} [options.logicalWidth=1280] Base resolution width in game pixels.
   * @param {number} [options.logicalHeight=720] Base resolution height in game pixels.
   * @param {number} [options.zoom=AUTO] Art-pixel multiple; negative (the default) auto-fits the parent.
   *   In fill mode this is the field of view: it trades visible world for art-pixel size, not canvas size.
   * @param {number} [options.uiScale=AUTO] UI/HUD scale; negative follows zoom, like `desiredUIScale`.
   * @param {boolean} [options.integerZoom=true] Never pick a fractional scale (keeps pixel art crisp).
   * @param {boolean} [options.letterbox=true] False => the logical area follows the container and the
   *   canvas always covers its parent instead of letterboxing inside it (`GameView` module header).
   * @param {string} [options.backgroundColor='#050304'] `bgColor` from Game1.cs L2293.
   * @param {number} [options.fixedTimestepMs=0] 0 => variable timestep (delta-time updates).
   * @param {number} [options.maxDeltaTimeMs=250] Clamps one frame's delta after a tab switch.
   * @param {number} [options.maxSteps=5] Cap on fixed-step catch-up iterations.
   * @param {string[]|BufferSpec[]} [options.bufferLayers=['world','ui']] Empty => draw direct to canvas.
   * @param {boolean} [options.imageSmoothing=false] false == SamplerState.PointClamp for pixel art.
   * @param {boolean} [options.pauseWhenOutOfFocus=true] Mirrors `options.pauseWhenOutOfFocus`.
   * @param {boolean} [options.trackAllKeys=true] false => only poll `options.trackedKeys`.
   * @param {string[]} [options.trackedKeys] Key codes to poll when `trackAllKeys` is false.
   * @param {Record<string, string[]>} [options.codeToAction] Extra/replacement action bindings.
   * @param {boolean} [options.replaceDefaultActions=false] True => the input table starts clean
   *   with only `codeToAction` (no inherited defaults); false => merge under the defaults.
   * @param {boolean} [options.preventDefaultForTrackedKeys=false]
   * @param {boolean} [options.captureWheel=false] `preventDefault()` on wheel over the canvas.
   * @param {boolean} [options.autoResize=true] Follow the canvas' parent element size.
   * @param {boolean} [options.showFps=false]
   * @param {boolean} [options.profileSystems=false] Time each system/layer for `systemTimings`.
   * @param {boolean} [options.stopOnError=false] Halt and show the error screen on a system throw.
   * @param {string} [options.title=''] Display title; feeds the default error-screen title.
   * @param {string} [options.errorTitle] Fatal-error title line; defaults to
   *   `` `${options.title}: fatal error` `` when a title is set, else `'FATAL ERROR'`.
   * @param {(engine: GameEngine, ctx: CanvasRenderingContext2D) => void} [options.onDrawError]
   *   Replaces the built-in fatal-error screen; the engine still halts and logs.
   * @param {(engine: GameEngine, ctx: CanvasRenderingContext2D) => void} [options.onDrawFps]
   *   Replaces the built-in FPS overlay when `showFps` is on.
   * @param {typeof InputManager} [options.inputClass]
   * @param {typeof GameView} [options.viewClass]
   */
  constructor(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new TypeError('GameEngine requires an HTMLCanvasElement.');
    }

    /** @type {HTMLCanvasElement} */
    this.canvas = canvas;
    /** @type {CanvasRenderingContext2D|null} */
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('2D canvas context unavailable.');

    /** @type {Object} */
    this.options = { ...options };

    const ViewClass = options.viewClass ?? GameView;
    const InputClass = options.inputClass ?? InputManager;

    /** @type {GameView} */
    this.view = new ViewClass({
      logicalWidth: options.logicalWidth ?? 1280,
      logicalHeight: options.logicalHeight ?? 720,
      zoom: options.zoom ?? AUTO,
      integerZoom: options.integerZoom ?? true,
      // False => the logical area follows the container and the canvas always covers it, which is the
      // mode that turns `zoom` into a field-of-view control. `Game1` runs that way; letterboxing is this
      // engine's own default, so the option is opt-in. See the `GameView` module header.
      letterbox: options.letterbox ?? true,
      uiScale: options.uiScale ?? AUTO,
    });
    this.view.onChange = () => this._handleViewChanged();

    /** @type {InputManager} */
    this.input = new InputClass({
      canvas,
      trackedKeys: options.trackAllKeys === false ? options.trackedKeys : undefined,
      codeToAction: options.codeToAction,
      replaceDefaultActions: options.replaceDefaultActions ?? false,
      preventDefaultForTrackedKeys: options.preventDefaultForTrackedKeys ?? false,
      captureWheel: options.captureWheel ?? false,
    });
    this.input.view = this.view;

    /** @type {string} */
    this.backgroundColor = options.backgroundColor ?? BACKGROUND_COLOR;
    /** @type {number} */
    this.fixedTimestepMs = options.fixedTimestepMs ?? 0;
    /** @type {number} */
    this.maxDeltaTimeMs = options.maxDeltaTimeMs ?? MAX_DELTA_TIME_MS;
    /** @type {number} */
    this.maxSteps = options.maxSteps ?? MAX_STEPS_PER_FRAME;
    /** @type {boolean} */
    this.imageSmoothing = options.imageSmoothing ?? false;
    /** @type {boolean} */
    this.pauseWhenOutOfFocus = options.pauseWhenOutOfFocus ?? true;
    /** @type {boolean} */
    this.showFps = options.showFps ?? false;
    /** @type {boolean} */
    this.stopOnError = options.stopOnError ?? false;
    /** @type {boolean} */
    this.autoResize = options.autoResize ?? true;

    // ---- game identity (Phase 1: the engine carries no branding of its own) ----
    /** @type {string} Display title; feeds the default fatal-error title line. */
    this.title = options.title ?? '';
    /** @type {string} First line of the fatal-error screen. */
    this.errorTitle =
      options.errorTitle ?? (this.title !== '' ? `${this.title}: fatal error` : 'FATAL ERROR');
    /** @type {((engine: GameEngine, ctx: CanvasRenderingContext2D) => void)|null} Replaces the built-in error screen. */
    this.onDrawError = options.onDrawError ?? null;
    /** @type {((engine: GameEngine, ctx: CanvasRenderingContext2D) => void)|null} Replaces the built-in FPS overlay. */
    this.onDrawFps = options.onDrawFps ?? null;

    // ---- timing (GameTime) ----
    /** @type {boolean} */
    this.running = false;
    /** @type {number} Seconds of clamped simulation since `start()`. */
    this.elapsedTime = 0;
    /** @type {number} Seconds used by the current update step. */
    this.deltaTime = 0;
    /** @type {number} Milliseconds used by the current update step. */
    this.deltaMs = 0;
    /** @type {number} Raw, unclamped ms between the last two rAF callbacks. */
    this.rawDeltaMs = 0;
    /** @type {number} 0..1 fixed-step residual for render interpolation. */
    this.interpolationAlpha = 1;
    /** @type {number} `Game1.ticks`. Counts update steps, not frames. */
    this.ticks = 0;
    /** @type {number} `Game1.gameModeTicks`; reset by `resetGameModeTicks()`. */
    this.gameModeTicks = 0;
    /** @type {number} Frames rendered. */
    this.frameCount = 0;
    /** @type {number} `Game1._activatedTick` equivalent: first tick accepted after regaining focus. */
    this.activatedTick = 0;
    /** @type {number} */
    this.fps = 0;
    /** @type {number} */
    this.msPerFrame = 0;
    /** @type {number} 0 = normal, 1 = a step was dropped because `maxSteps` was hit. */
    this.droppedSteps = 0;

    // ---- lifecycle flags (Game1.isDrawing / isRenderingScreenBuffer) ----
    /** @type {boolean} */
    this.isDrawing = false;
    /** @type {boolean} */
    this.isCompositing = false;
    /** @type {boolean} True while `freezeControls` blocks input-driven gameplay. */
    this.freezeControls = false;

    /**
     * Game phase (`Game1.gameMode`, Game1.cs L298-306). The value is a plain byte in the source and the
     * field has no initializer, so a fresh `Game1` is in `titleScreenGameMode` — `Title` here, until a
     * host calls `start()` with a phase of its own.
     * @type {number}
     */
    this.gameMode = GameEngine.GameMode.Title;
    /** @type {string|null} */
    this.errorMessage = null;

    // ---- registration ----
    /** @type {Updatable[]} */
    this.systems = [];
    /** @type {Drawable[]} */
    this.drawLayers = [];
    /** @type {Map<string, BufferSpec>} */
    this.buffers = new Map();
    /** @type {Map<string, { canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D }>} */
    this._bufferSurfaces = new Map();
    /** @type {string} Buffer that `'screen'`-targeted layers are routed to while buffering. */
    this.baseBufferId = 'world';

    /** @type {Set<string>} Pause reasons; the engine is paused when non-empty (`Game1.paused`). */
    this._pauseReasons = new Set();
    /**
     * `pauseThenDoFunctionTimer` entries: countdown in ms, then one callback.
     * @type {Array<{ delayMs: number, remainingMs: number, callback: Function, name: string|null, freeze: boolean, ignorePause: boolean }>}
     */
    this._scheduled = [];
    /** @type {Array<Function>} */
    this._nextTickHooks = [];
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();

    /** @type {GameContext} */
    this.context = {
      engine: this,
      view: this.view,
      input: this.input,
      canvas: this.canvas,
      ctx: this.ctx,
      deltaTime: 0,
      deltaMs: 0,
      elapsedTime: 0,
      ticks: 0,
      gameModeTicks: 0,
      interpolationAlpha: 1,
    };

    /** @type {boolean} `Game1.IsActiveNoOverlay`: window focused and visible. */
    this.active = true;
    /** @type {'screen'|string} Name of the render target the next draw call writes to. */
    this.activeTarget = 'screen';
    /** @type {number} Nesting depth of unbalanced `beginBatch` calls in the current frame. */
    this._batchDepth = 0;
    /** @type {string[]} Buffer ids that were cleared during the current frame. */
    this._activeBufferIds = [];
    /** @type {BufferSpec[]|null} Memoised `_orderedBuffers()`; nulled whenever buffers change. */
    this._orderedBufferCache = null;

    /** @type {number} */
    this._rafId = 0;
    /** @type {number} */
    this._lastNowMs = 0;
    /** @type {number} */
    this._accumulatorMs = 0;
    /** @type {number} */
    this._fpsWindowStartMs = 0;
    /** @type {number} */
    this._fpsFrames = 0;
    /** @type {number} */
    this._uiModeCount = 0;
    /** @type {Array<'screen'|string>} Render targets to restore, innermost last (`pushUIMode`). */
    this._uiModeStack = [];
    /** @type {boolean} */
    this._ownsDocumentLifecycle = false;

    /** @type {boolean} Reads `performance.now()` around every system; off unless profiling. */
    this._profileSystems = options.profileSystems ?? false;
    /** @type {Map<string, { ms: number, calls: number }>} Raw accumulators since the last snapshot. */
    this._timings = new Map();
    /** @type {Map<string, { msPerSecond: number, calls: number, kind: 'system'|'layer' }>} */
    this.systemTimings = new Map();
    /** @type {number} */
    this._timingsWindowStartMs = 0;
    /** @type {number} ms spent in `_simulate()` during the last frame. */
    this._lastFrameUpdateMs = 0;
    /** @type {number} ms spent in `_render()` during the last frame. */
    this._lastFrameDrawMs = 0;
    /** @type {number} ms spent inside the last rAF callback. */
    this._lastFrameMs = 0;

    this._frame = this._frame.bind(this);

    for (const spec of options.bufferLayers ?? ['world', 'ui']) {
      this.addBuffer(spec);
    }

    this._installLifecycleHandlers();
    this.resize();
  }

  /**
   * Game phases, one-for-one with `Game1`'s own byte constants (Game1.cs L298-306) and the `errorLogMode`
   * arm of `GameModeToString` (L2021). The numbers are the source's, not this engine's: `_gameMode` is a
   * `byte` field with no initializer, so `Game1` boots in `titleScreenGameMode` (0) before anything else
   * decides, which is why `Title` is the constructor's default here too.
   */
  static GameMode = Object.freeze({
    /** `Game1.titleScreenGameMode` (L300). Boot, and where `ExitToTitle` lands (L2132). */
    Title: 0,
    /** `Game1.loadScreenGameMode` (L302). */
    Loading: 1,
    /** `Game1.newGameMode` (L304). */
    NewGame: 2,
    /** `Game1.playingGameMode` (L306). */
    Playing: 3,
    /** `Game1.logoScreenGameMode` (L298) — the studio logo that plays before the title. */
    Logo: 4,
    /** `Game1.errorLogMode` (L2021): halt, draw the log, stop simulating. */
    Error: 11,
  });

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Starts (or resumes) the rAF loop. Idempotent.
   * @param {number} [desiredGameMode] Optional phase to enter, e.g. `GameEngine.GameMode.Playing`.
   * @returns {GameEngine} this
   */
  start(desiredGameMode) {
    if (desiredGameMode !== undefined) this.gameMode = desiredGameMode;
    if (this.running) return this;
    this.running = true;
    this._lastNowMs = 0;
    this._accumulatorMs = 0;
    this._fpsWindowStartMs = this._now();
    this._fpsFrames = 0;
    this._timingsWindowStartMs = this._now();
    this._timings.clear();
    this.activatedTick = this.ticks + 1; // Game1.OnActivated L3715: `_activatedTick = ticks + 1`
    this._rafId = requestAnimationFrame(this._frame);
    this._emit('start', { ticks: this.ticks });
    return this;
  }

  /**
   * Stops the loop but keeps listeners, systems and buffers registered.
   * @returns {GameEngine} this
   */
  stop() {
    if (!this.running) return this;
    this.running = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    this._emit('stop', { ticks: this.ticks });
    return this;
  }

  /**
   * Halts simulation and input consumption but keeps rendering (menus, pause screen, day end).
   * @param {string} [reason='manual']
   * @returns {boolean} true when this call actually paused the engine.
   */
  pause(reason = 'manual') {
    const wasPaused = this.paused;
    this._pauseReasons.add(reason);
    if (!wasPaused) {
      this._notifySystems('onPause');
      this._emit('pause', { reason });
    }
    return !wasPaused;
  }

  /**
   * @param {string} [reason='manual'] Only removes the matching reason.
   * @returns {boolean} true when the engine actually resumed.
   */
  resume(reason = 'manual') {
    if (!this._pauseReasons.has(reason)) return false;
    this._pauseReasons.delete(reason);
    if (!this.paused) {
      this._accumulatorMs = 0; // never replay the paused interval as catch-up steps
      this._notifySystems('onResume');
      this._emit('resume', { reason });
    }
    return !this.paused;
  }

  /** @returns {boolean} `Game1.paused`: true while any reason is active. */
  get paused() {
    return this._pauseReasons.size > 0;
  }

  /**
   * Tears everything down: loop, listeners, systems, buffers. Use on page navigation.
   */
  destroy() {
    this.stop();
    this.input.detach();
    this._removeLifecycleHandlers();
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    for (const system of this.systems) this._safeInvoke(system, 'onDestroy', this);
    this.systems.length = 0;
    this.drawLayers.length = 0;
    this._bufferSurfaces.clear();
    this._listeners.clear();
    this._scheduled.length = 0;
    this._nextTickHooks.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Registration
  // ---------------------------------------------------------------------------

  /**
   * Registers a system with state. Kept sorted by ascending `order`.
   * @param {Updatable} system
   * @param {number} [order] Overrides `system.order`.
   * @returns {Updatable} the same object, so you can keep the reference for `removeSystem`.
   */
  addSystem(system, order) {
    if (!system || typeof system.update !== 'function') {
      throw new TypeError('addSystem requires an object with update(deltaTime, engine).');
    }
    if (typeof order === 'number') system.order = order;
    if (typeof system.order !== 'number') system.order = 0;
    this.systems.push(system);
    this._sortRegistered(this.systems);
    this._emit('system-added', system);
    return system;
  }

  /**
   * @param {Updatable|string} systemOrId object reference or `system.id`
   * @returns {boolean} true when something was removed
   */
  removeSystem(systemOrId) {
    return this._removeBy(this.systems, systemOrId, 'onDestroy');
  }

  /**
   * @param {Updatable} system
   * @param {number} [order]
   * @returns {Updatable} system
   */
  setSystemOrder(system, order) {
    system.order = order ?? 0;
    this._sortRegistered(this.systems);
    return system;
  }

  /**
   * Registers a renderer. Kept sorted by ascending `order`.
   * @param {Drawable} layer
   * @param {number} [order]
   * @returns {Drawable} layer
   */
  addDrawLayer(layer, order) {
    let spec = layer;
    if (typeof layer === 'function') spec = { draw: layer };
    if (!spec || typeof spec.draw !== 'function') {
      throw new TypeError('addDrawLayer requires an object with draw(ctx, engine) or a function.');
    }
    if (typeof order === 'number') spec.order = order;
    if (typeof spec.order !== 'number') spec.order = 0;
    if (typeof spec.target !== 'string') spec.target = 'screen';
    this.drawLayers.push(spec);
    this._sortRegistered(this.drawLayers);
    return spec;
  }

  /**
   * @param {Drawable|string} layerOrId object reference or `layer.id`
   * @returns {boolean} true when something was removed
   */
  removeDrawLayer(layerOrId) {
    return this._removeBy(this.drawLayers, layerOrId);
  }

  /**
   * @param {string} action A registered action name, e.g. `'UseTool'`.
   * @returns {Updatable|null}
   */
  getSystem(id) {
    return this.systems.find((system) => system.id === id) ?? null;
  }

  /**
   * Declares an offscreen render target, mirroring `Game1.SetRenderTarget`'s named surfaces.
   * @param {string|BufferSpec} specOrId
   * @returns {BufferSpec}
   */
  addBuffer(specOrId) {
    const spec = typeof specOrId === 'string' ? { id: specOrId } : { ...specOrId };
    if (!spec.id || spec.id === 'screen') {
      throw new TypeError(`Invalid buffer id "${spec.id}". "screen" is reserved for the visible canvas.`);
    }
    spec.order = typeof spec.order === 'number' ? spec.order : this.buffers.size;
    spec.composite = LIGHT_TARGETS.has(spec.id) ? (spec.composite ?? 'multiply') : (spec.composite ?? 'source-over');
    spec.opacity = spec.opacity ?? 1;
    if (spec.resolution == null) spec.resolution = 'logical';
    if (spec.resolution !== 'logical' && spec.resolution !== 'native') {
      throw new TypeError(
        `Buffer "${spec.id}" resolution must be 'logical' or 'native', got ${JSON.stringify(spec.resolution)}.`,
      );
    }
    this.buffers.set(spec.id, spec);
    this._orderedBufferCache = null;
    if (this.baseBufferId === 'world' && this.buffers.size === 1) this.baseBufferId = spec.id;
    return spec;
  }

  /**
   * @param {string} id
   */
  removeBuffer(id) {
    this.buffers.delete(id);
    this._bufferSurfaces.delete(id);
    this._orderedBufferCache = null;
  }

  // ---------------------------------------------------------------------------
  // Deferred work (Game1.delayedActions / pauseThenDoFunctionTimer)
  // ---------------------------------------------------------------------------

  /**
   * Runs `callback` at the start of the NEXT update tick — the lightweight stand-in for
   * `Game1.delayedActions` (`Game1.cs` L1041, drained every tick at L6428-6435). Use this when a
   * system must not be added, or a menu opened, in the middle of an iteration over the systems.
   *
   * @param {(engine: GameEngine) => void} callback
   * @returns {() => void} cancel
   */
  nextTick(callback) {
    this._nextTickHooks.push(callback);
    return () => {
      const index = this._nextTickHooks.indexOf(callback);
      if (index !== -1) this._nextTickHooks.splice(index, 1);
    };
  }

  /**
   * `pauseThenDoFunctionTimer` + `freezeControls` + `afterPause` (Game1.cs L3925-3934).
   * @param {number} delayMs
   * @param {Function} callback
   * @param {Object} [options]
   * @param {string} [options.name] Cancels any earlier schedule with the same name.
   * @param {boolean} [options.freeze=true] Block input-driven gameplay while counting.
   * @param {boolean} [options.ignorePause=false] Keep counting while the engine is paused.
   * @returns {() => void} cancel
   */
  schedule(delayMs, callback, options = {}) {
    const entry = {
      delayMs,
      remainingMs: delayMs,
      callback,
      name: options.name ?? null,
      freeze: options.freeze ?? true,
      ignorePause: options.ignorePause ?? false,
    };
    if (entry.name) this.cancelSchedule(entry.name);
    this._scheduled.push(entry);
    if (entry.freeze) this.freezeControls = true;
    return () => this._removeScheduled(entry);
  }

  /**
   * @param {string} name
   * @returns {boolean} true when a matching schedule existed
   */
  cancelSchedule(name) {
    const before = this._scheduled.length;
    this._scheduled = this._scheduled.filter((entry) => entry.name !== name);
    this._refreshFreezeState();
    return this._scheduled.length !== before;
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------

  /**
   * Subscribes to `'start' | 'stop' | 'pause' | 'resume' | 'resize' | 'visibility' | 'error' |
   * 'system-added' | 'drop-steps'`.
   * @param {string} name
   * @param {Function} callback
   * @returns {() => void} unsubscribe
   */
  on(name, callback) {
    if (!this._listeners.has(name)) this._listeners.set(name, new Set());
    /** @type {Set<Function>} */ (this._listeners.get(name)).add(callback);
    return () => this.off(name, callback);
  }

  /**
   * @param {string} name
   * @param {Function} callback
   */
  off(name, callback) {
    this._listeners.get(name)?.delete(callback);
  }

  // ---------------------------------------------------------------------------
  // Viewport / render targets
  // ---------------------------------------------------------------------------

  /**
   * `refreshWindowSettings()` (Game1.cs L3761): resizes the backing store to the canvas' parent
   * and re-derives the integer scale. Safe to call from a ResizeObserver or a zoom change.
   * @param {number} [width] Overrides the measured CSS width.
   * @param {number} [height] Overrides the measured CSS height.
   * @returns {boolean} true when the viewport changed
   */
  resize(width, height) {
    const rect = this._measureSurface();
    const dpr = typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1;
    // Explicit sizes win over the measured parent: a caller that already knows the intended size
    // (a ResizeObserver callback, a test harness) should not pay for another layout read, and the
    // documented overrides were previously dropped on the floor.
    const changed = this.view.resize(
      typeof width === 'number' ? width : rect.width,
      typeof height === 'number' ? height : rect.height,
      dpr,
    );

    this.canvas.width = this.view.bufferWidth;
    this.canvas.height = this.view.bufferHeight;
    this.canvas.style.width = `${this.view.cssWidth}px`;
    this.canvas.style.height = `${this.view.cssHeight}px`;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (this.canvas.getContext('2d', { alpha: false }));
    this.context.ctx = this.ctx;
    this.input.invalidateCanvasRect();

    // Buffers are sized by their spec's `resolution`, and their transform comes from `_bufferScale`.
    // A `'logical'` surface spans the visible world area so camera and layer code is identical whether a
    // system draws to the screen or to a buffer; a `'native'` surface matches the visible canvas exactly
    // so menus and the HUD rasterise at the display's real resolution whatever the zoom is.
    for (const [id, surface] of this._bufferSurfaces) {
      this._sizeBuffer(id, surface.canvas);
    }

    if (changed) {
      this._notifySystems('onResize');
      this._emit('resize', this.view);
    }
    return changed;
  }

  /**
   * True when this frame has to be flattened through offscreen buffers.
   *
   * `Game1.ShouldDrawOnBuffer()` (L13654-13665) returned true for `options.zoomLevel != 1` because
   * MonoGame drew into a full-screen backbuffer and then blitted it into `scaled_render_target`.
   * Here, zoom and devicePixelRatio are realised by sizing the visible canvas and folding `scale *
   * dpr` into the transform, so an upscale needs no buffer at all. Compositing is therefore needed
   * exactly when some draw layer writes to a named buffer: a layer whose output nobody blits would
   * otherwise silently disappear.
   *
   * @returns {boolean}
   */
  shouldDrawOnBuffer() {
    if (this.drawLayers.length === 0) return false;
    for (const layer of this.drawLayers) {
      if (layer.visible === false) continue;
      if (layer.target !== 'screen') return true;
    }
    return false;
  }

  /**
   * `Game1.SetRenderTarget(RenderTarget2D)` (L11833-11838). `'screen'` returns the visible context.
   * @param {'screen'|string} [target='screen']
   * @returns {CanvasRenderingContext2D}
   */
  setRenderTarget(target = 'screen') {
    if (target === 'screen') {
      this.activeTarget = 'screen';
      this.view.applyTransform(this.ctx);
      return this.ctx;
    }
    const surface = this._ensureBuffer(target);
    this.activeTarget = target;
    const kb = this._bufferScale(target, surface.canvas.width);
    surface.ctx.setTransform(kb, 0, 0, kb, 0, 0);
    return surface.ctx;
  }

  /**
   * Clears a context the way `GraphicsDevice.Clear` does. Transform is reset first, because
   * `clearRect` is affected by the active transform and would otherwise leave uncleared edges.
   * @param {string|null} [color] null => fully transparent clear (Color.Transparent, L13629).
   * @param {CanvasRenderingContext2D} [ctx] Defaults to the active render target.
   * @param {number} [alpha] Fill alpha, for fade passes.
   */
  clear(color = this.backgroundColor, ctx = this._activeCtx(), alpha = 1) {
    const surface = ctx.canvas;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, surface.width, surface.height);
    if (color) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, surface.width, surface.height);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // `save`/`restore` does not restore the transform on every engine, so re-apply it explicitly.
    if (this.activeTarget === 'screen') this.view.applyTransform(ctx);
    else {
      const kb = this._bufferScale(this.activeTarget, surface.width);
      ctx.setTransform(kb, 0, 0, kb, 0, 0);
    }
  }

  /**
   * `SpriteBatch.Begin(SpriteSortMode.Deferred, BlendState.AlphaBlend, SamplerState.PointClamp)`.
   * Called automatically around every draw layer; call it yourself for manual sub-batches.
   * @param {CanvasRenderingContext2D} [ctx]
   * @param {Object} [state]
   * @param {boolean} [state.smoothing] Default: `engine.imageSmoothing` (false == PointClamp).
   * @param {number} [state.alpha] Default 1.
   * @param {GlobalCompositeOperation} [state.composite] Default 'source-over' (AlphaBlend).
   * @param {number} [state.lineWidth]
   * @param {{ x: number, y: number }} [state.pivot] Translates by -pivot, for centered sprites.
   * @returns {CanvasRenderingContext2D}
   */
  beginBatch(ctx = this._activeCtx(), state = {}) {
    const smoothing = state.smoothing ?? this.imageSmoothing;
    ctx.save();
    ctx.imageSmoothingEnabled = smoothing;
    if ('webkitImageSmoothingEnabled' in ctx) {
      /** @type {any} */ (ctx).webkitImageSmoothingEnabled = smoothing;
    }
    if ('mozImageSmoothingEnabled' in ctx) {
      /** @type {any} */ (ctx).mozImageSmoothingEnabled = smoothing;
    }
    ctx.globalAlpha = state.alpha ?? 1;
    ctx.globalCompositeOperation = state.composite ?? 'source-over';
    if (typeof state.lineWidth === 'number') ctx.lineWidth = state.lineWidth;
    if (state.pivot) ctx.translate(-state.pivot.x, -state.pivot.y);
    this._batchDepth++;
    return ctx;
  }

  /**
   * `SpriteBatch.End()`.
   * @param {CanvasRenderingContext2D} [ctx]
   */
  endBatch(ctx = this._activeCtx()) {
    this._batchDepth = Math.max(0, this._batchDepth - 1);
    ctx.restore();
  }

  /**
   * `Game1.PushUIMode()` (L11787): subsequent draws go to the UI buffer at `view.uiScale`, and the
   * previous render target is remembered so `popUIMode()` can restore it.
   *
   * If this frame is not being blitted through buffers there is no UI surface to switch to, so the
   * scale is applied to the current target instead of silently drawing into a buffer nobody reads.
   *
   * @returns {number} the new depth
   */
  pushUIMode() {
    this._uiModeStack.push(this.activeTarget);
    this._uiModeCount++;
    const onUi = this._activeBufferIds.includes('ui');
    const target = onUi ? 'ui' : this.activeTarget;
    const ctx = this.setRenderTarget(target);
    // The multiplier the target's transform already carries (`dpr` on a native surface, the logical kb
    // otherwise) times `uiScale`: a menu space of `view.uiWidth / uiScale` units rasterised at the
    // surface's real resolution, so a scaled menu stays sharp instead of being upscaled afterwards.
    const scale = this.view.uiScale;
    const kb = this._bufferScale(target, ctx.canvas.width);
    ctx.setTransform(kb * scale, 0, 0, kb * scale, 0, 0);
    return this._uiModeCount;
  }

  /**
   * `Game1.PopUIMode()` (L11826): restores the render target that was active before the push, which
   * is the part `Game1` gets wrong by hand when a menu forgets to pop.
   * @returns {number} the new depth
   */
  popUIMode() {
    this._uiModeCount = Math.max(0, this._uiModeCount - 1);
    const restored = this._uiModeStack.pop() ?? 'screen';
    this.setRenderTarget(restored);
    return this._uiModeCount;
  }

  /** @returns {number} `Game1.uiModeCount`. */
  get uiModeCount() {
    return this._uiModeCount;
  }

  // ---------------------------------------------------------------------------
  // Frame: update
  // ---------------------------------------------------------------------------

  /**
   * The rAF callback: one frame == clamped delta -> fixed accumulator -> update steps -> render.
   * @param {number} nowHighRes `performance.now()` handed over by the browser.
   */
  _frame(nowHighRes) {
    if (!this.running) return;
    this._rafId = requestAnimationFrame(this._frame);

    // Profiling uses `performance.now()` exclusively; the rAF timestamp is only used for the
    // simulation delta, so a caller that drives `_frame()` by hand can't poison the timings.
    const profileStartedAt = this._profileSystems ? this._now() : 0;

    const now = typeof nowHighRes === 'number' ? nowHighRes : this._now();
    let rawDeltaMs = this._lastNowMs === 0 ? 0 : now - this._lastNowMs;
    this._lastNowMs = now;
    if (!(rawDeltaMs > 0)) rawDeltaMs = 0;
    this.rawDeltaMs = rawDeltaMs;

    // rAF keeps ticking at ~1Hz in a hidden tab, so an unclamped delta would jump the clock
    // forward by whole minutes of in-game time. MonoGame drops frames instead of accruing them.
    const deltaMs = rawDeltaMs > this.maxDeltaTimeMs ? this.maxDeltaTimeMs : rawDeltaMs;

    this._sampleFrameRate(now, rawDeltaMs);

    const updateStartedAt = profileStartedAt;
    this._simulate(deltaMs);
    // Publish the post-step residual so systems and renderers agree on the interpolation weight.
    this.context.interpolationAlpha = this.interpolationAlpha;
    const drawStartedAt = this._profileSystems ? this._now() : 0;
    this._render();

    if (this._profileSystems) {
      const finishedAt = this._now();
      this._lastFrameUpdateMs = drawStartedAt - updateStartedAt;
      this._lastFrameDrawMs = finishedAt - drawStartedAt;
      this._lastFrameMs = finishedAt - profileStartedAt;
      this._sampleSystemTimings(finishedAt);
    }
  }

  /**
   * Fixed/variable stepping. Mirrors `Game.IsFixedTimeStep` + `TargetElapsedTime`.
   * @param {number} deltaMs
   */
  _simulate(deltaMs) {
    const stepMs = this.fixedTimestepMs > 0 ? this.fixedTimestepMs : deltaMs;
    this.deltaMs = stepMs;
    this.deltaTime = stepMs / 1000;

    if (this.fixedTimestepMs > 0) {
      if (!this.paused) this._accumulatorMs += deltaMs;
      let steps = 0;
      while (this._accumulatorMs >= this.fixedTimestepMs) {
        if (steps >= this.maxSteps) {
          // Spiral-of-death guard: discard the backlog rather than trying to replay it.
          const dropped = Math.floor(this._accumulatorMs / this.fixedTimestepMs);
          this._accumulatorMs -= dropped * this.fixedTimestepMs;
          this.droppedSteps += dropped;
          this._emit('drop-steps', { dropped, accumulatorMs: this._accumulatorMs });
          break;
        }
        this._stepOneFrame(this.fixedTimestepMs / 1000, this.fixedTimestepMs);
        this._accumulatorMs -= this.fixedTimestepMs;
        steps++;
      }
      this.interpolationAlpha = this._accumulatorMs / this.fixedTimestepMs;
    } else {
      this.interpolationAlpha = 1;
      if (!this.paused) this._stepOneFrame(this.deltaTime, deltaMs);
    }
  }

  /**
   * One simulation step == one `Update(GameTime)` call.
   * @param {number} dt seconds
   * @param {number} dtMs milliseconds
   */
  _stepOneFrame(dt, dtMs) {
    // `input.UpdateStates()` is the first line of Update() (L3667), so it runs even while the
    // rest of the tick early-returns. In fixed-step mode the queue drains on the first sub-step
    // and later sub-steps see held keys with no repeated edges — same as re-polling in XNA.
    this.input.updateStates(this.ticks + 1);

    if (!this._canUpdate()) return;

    this.gameModeTicks++; // L3740
    this.ticks++; // L3914
    // No Game1 equivalent: an always-advancing simulated clock, so animation phases and day
    // transitions can use one number instead of accumulating dt themselves.
    this.elapsedTime += dt;

    if (this.view.dirty) this._syncView(); // L3739-3762

    this._syncContext(dt, dtMs);

    this._runNextTickHooks();
    this._runScheduled(dtMs);

    if (this.gameMode === GameEngine.GameMode.Error) return;

    for (const system of this.systems) {
      if (system.enabled === false) continue;
      if (this.freezeControls && system.ignoreFreeze !== true) continue;
      const started = this._profileSystems ? this._now() : 0;
      try {
        system.update(dt, this);
      } catch (error) {
        this._handleError(error, `system "${this._label(system)}".update`);
      }
      if (this._profileSystems) {
        this._recordSystemTime(system, this._now() - started, 'system');
      }
    }
  }

  /**
   * The out-of-focus / menu pause early return (Game1.cs L3902-3906).
   * @returns {boolean} true when gameplay logic may run this tick.
   */
  _canUpdate() {
    if (this.paused) return false;
    if (!this.active) return !this.pauseWhenOutOfFocus;
    return true;
  }

  /** @param {number} dt @param {number} dtMs */
  _syncContext(dt, dtMs) {
    const c = this.context;
    c.deltaTime = dt;
    c.deltaMs = dtMs;
    c.elapsedTime = this.elapsedTime;
    c.ticks = this.ticks;
    c.gameModeTicks = this.gameModeTicks;
    c.interpolationAlpha = this.interpolationAlpha;
  }

  _runNextTickHooks() {
    if (this._nextTickHooks.length === 0) return;
    const hooks = this._nextTickHooks.splice(0, this._nextTickHooks.length);
    for (const hook of hooks) {
      try {
        hook(this);
      } catch (error) {
        this._handleError(error, 'nextTick hook');
      }
    }
  }

  /**
   * `pauseThenDoFunctionTimer -= gameTime.ElapsedGameTime.Milliseconds` (L3928) in ms, driven by
   * the engine's clamped delta.
   * @param {number} dtMs
   */
  _runScheduled(dtMs) {
    if (this._scheduled.length === 0) return;
    const fired = [];
    for (const entry of this._scheduled) {
      if (this.paused && !entry.ignorePause) continue;
      entry.remainingMs -= dtMs;
      if (entry.remainingMs <= 0) fired.push(entry);
    }
    if (fired.length === 0) return;
    this._scheduled = this._scheduled.filter((entry) => !fired.includes(entry));
    for (const entry of fired) {
      try {
        entry.callback(this);
      } catch (error) {
        this._handleError(error, `scheduled "${entry.name ?? entry.callback.name}"`);
      }
    }
    this._refreshFreezeState();
  }

  /** @param {Object} entry */
  _removeScheduled(entry) {
    const index = this._scheduled.indexOf(entry);
    if (index !== -1) this._scheduled.splice(index, 1);
    this._refreshFreezeState();
  }

  _refreshFreezeState() {
    this.freezeControls = this._scheduled.some((entry) => entry.freeze);
  }

  // ---------------------------------------------------------------------------
  // Frame: draw
  // ---------------------------------------------------------------------------

  /**
   * `Draw(GameTime)` (L13618) + `_draw(GameTime, target_screen)` (L13697).
   *
   * Frames are drawn in the same order as `Draw` + `_draw`: clear, layers (each into its own
   * render target), the UI-mode guard, the screen blit, then the debug overlays. Overlays go last
   * because they write straight to the canvas — drawn any earlier a composited buffer would cover
   * them, which is exactly how a hidden FPS counter gets "diagnosed" for an hour.
   */
  _render() {
    this.isDrawing = true; // L13620

    try {
      this._beginFrame();

      // Game1 gameMode 11 replaces every game layer with the halt screen (L13727-13735).
      if (this.gameMode !== GameEngine.GameMode.Error) this._drawRegisteredLayers();

      this._repairUIMode(); // L13638-13649
      this._composite(); // L13636 renderScreenBuffer

      if (this.gameMode === GameEngine.GameMode.Error) this._drawErrorScreen();
      if (this.showFps) this._drawFpsOverlay();
    } catch (error) {
      this._handleError(error, 'draw');
    }

    this.isDrawing = false; // L13651
    this.frameCount++;
  }

  /**
   * Clear pass, mirroring L13626-13631 (UI buffer cleared to transparent first) then L13706-13724
   * (`SetRenderTarget(target_screen)` + `GraphicsDevice.Clear(bgColor)`).
   */
  _beginFrame() {
    this._batchDepth = 0;
    this._uiModeCount = 0;
    this._uiModeStack.length = 0;
    this.activeTarget = 'screen';
    this.clear(this.backgroundColor, this.ctx); // GraphicsDevice.Clear(bgColor), L13724
    this._activeBufferIds.length = 0;

    // Allocate and clear a surface only for a frame that will actually be blitted: a declared
    // buffer nobody draws into costs nothing.
    if (!this.shouldDrawOnBuffer()) return;
    for (const spec of this._orderedBuffers()) {
      const surface = this._ensureBuffer(spec.id);
      this.clear(null, surface.ctx); // Color.Transparent, L13629
      this._activeBufferIds.push(spec.id);
    }
  }

  _drawRegisteredLayers() {
    const useBuffer = this.shouldDrawOnBuffer();
    for (const layer of this.drawLayers) {
      if (layer.visible === false) continue;
      const targetId = useBuffer && layer.target === 'screen' ? this.baseBufferId : layer.target;
      const ctx = this.setRenderTarget(targetId ?? 'screen');
      const enabled = layer.beginBatch === false ? null : this.beginBatch(ctx, layer.batch);
      const started = this._profileSystems ? this._now() : 0;
      try {
        layer.draw(ctx, this);
      } catch (error) {
        this._handleError(error, `draw layer "${layer.id ?? 'anonymous'}"`);
      } finally {
        if (this._profileSystems) {
          this._recordSystemTime(layer, this._now() - started, 'layer');
        }
        if (enabled) this.endBatch(ctx);
      }
    }
  }

  /**
   * `renderScreenBuffer` (L13636): flattens the declared buffers onto the visible canvas in
   * `order`, honouring each spec's composite mode (lightmap buffers use 'multiply').
   */
  _composite() {
    this.isCompositing = true; // L13635/L13637
    try {
      if (!this.shouldDrawOnBuffer()) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false; // PointClamp upscale
      for (const spec of this._orderedBuffers()) {
        if (!this._activeBufferIds.includes(spec.id)) continue;
        const surface = this._bufferSurfaces.get(spec.id);
        if (!surface) continue;
        ctx.globalAlpha = spec.opacity ?? 1;
        ctx.globalCompositeOperation = spec.composite ?? 'source-over';
        ctx.drawImage(surface.canvas, 0, 0, this.canvas.width, this.canvas.height);
      }
      ctx.restore();
    } finally {
      this.isCompositing = false;
    }
  }

  /**
   * The mismatch guard from L13638-13649: a draw layer that forgot to `popUIMode()` used to corrupt
   * every later frame, so the depth is force-corrected and reported.
   */
  _repairUIMode() {
    if (this._uiModeCount === 0) return;
    console.warn(
      `GameEngine: mismatched UI mode push/pop count (${this._uiModeCount}); correcting.`,
    );
    while (this._uiModeCount < 0) this.pushUIMode();
    while (this._uiModeCount > 0) this.popUIMode();
  }

  _drawErrorScreen() {
    // Game1 gameMode 11 (L13727-13735): status lines over the cleared background.
    const ctx = this.setRenderTarget('screen');
    // The game supplies its own halt screen when it wants one; the engine still halts and logs.
    if (this.onDrawError) {
      this.onDrawError(this, ctx);
      return;
    }
    this.beginBatch(ctx);
    ctx.fillStyle = '#ff2f92';
    ctx.font = '16px monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(this.errorTitle, 16, 16);
    ctx.fillStyle = '#00ff00';
    ctx.fillText('Engine halted — see console for the stack trace.', 16, 36);
    if (this.errorMessage) {
      ctx.fillStyle = '#ffffff';
      const lines = String(this.errorMessage).split('\n').slice(0, 8);
      lines.forEach((line, index) => ctx.fillText(line, 16, 56 + index * 18));
    }
    this.endBatch(ctx);
  }

  /** Debug HUD. Mirrors `Game1.framePerSecondShow`; the second line only appears with `profileSystems`. */
  _drawFpsOverlay() {
    // This runs after `_composite()`, so the ui buffer has already been blitted and it cannot use it —
    // and drawing in world units would make the readout grow with the field of view and collide with
    // the HUD that assumes it is a fixed size. Pin it to the backing store: CSS pixels at `dpr`.
    const ctx = this.setRenderTarget('screen');
    if (this.onDrawFps) {
      this.onDrawFps(this, ctx);
      return;
    }
    this.beginBatch(ctx);
    const dpr = this.view.dpr > 0 ? this.view.dpr : 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#00ff00';
    ctx.font = '14px monospace';
    ctx.textBaseline = 'top';
    const status = this.paused ? 'PAUSED' : `t=${this.ticks}`;
    ctx.fillText(
      `${this.fps.toFixed(1)} fps | ${this.msPerFrame.toFixed(2)} ms | ${status}` +
        (this.droppedSteps ? ` | dropped ${this.droppedSteps}` : ''),
      8,
      8,
    );
    if (this._profileSystems) {
      const timing = this.frameTiming;
      const worst = this.slowestSystems[0];
      ctx.fillText(
        `update ${timing.updateMs.toFixed(2)} ms | draw ${timing.drawMs.toFixed(2)} ms` +
          (worst ? ` | top ${worst.id} ${worst.msPerSecond.toFixed(1)} ms/s` : ''),
        8,
        24,
      );
    }
    ctx.restore();
    this.endBatch(ctx);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  _syncView() {
    this.resize();
  }

  _handleViewChanged() {
    this.input.invalidateCanvasRect();
  }

  /** @returns {{ width: number, height: number }} CSS pixel size available to the canvas. */
  _measureSurface() {
    const parent = this.canvas.parentElement;
    if (parent && typeof parent.getBoundingClientRect === 'function') {
      const rect = parent.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return { width: rect.width, height: rect.height };
    }
    const win = /** @type {any} */ (globalThis.window);
    return { width: win?.innerWidth ?? 1280, height: win?.innerHeight ?? 720 };
  }

  /**
   * @param {string} id
   * @returns {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D }}
   */
  _ensureBuffer(id) {
    let surface = this._bufferSurfaces.get(id);
    if (!surface) {
      if (!this.buffers.has(id)) {
        this.addBuffer({ id, order: 100 + this._bufferSurfaces.size });
      }
      const canvas = document.createElement('canvas');
      this._sizeBuffer(id, canvas);
      const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
      surface = { canvas, ctx };
      this._bufferSurfaces.set(id, surface);
    }
    return surface;
  }

  /**
   * Sizes an offscreen surface for its spec's `resolution`. Kept next to {@link GameEngine#_bufferScale}
   * so the size and the transform that maps drawing units into it cannot drift apart.
   * @param {string} id
   * @param {HTMLCanvasElement} canvas
   */
  _sizeBuffer(id, canvas) {
    const native = this.buffers.get(id)?.resolution === 'native';
    const view = this.view;
    // A native surface is the same rectangle as the visible canvas, so `_composite()` blits it 1:1 and
    // never resamples the HUD.
    canvas.width = native ? Math.max(1, view.bufferWidth) : view.logicalWidth;
    canvas.height = native ? Math.max(1, view.bufferHeight) : view.logicalHeight;
  }

  /**
   * Transform multiplier for a buffer: `setTransform(kb, 0, 0, kb, 0, 0)`, mirroring the `k` that
   * {@link GameView#applyTransform} puts on the screen context.
   *
   * `'logical'` buffers map logical (world) pixels onto the surface, which is the identity while the
   * surface is logical-sized but still correct if a buffer is ever allocated at another size. `'native'`
   * buffers map CSS pixels onto the backing store — `dpr`, and deliberately nothing to do with the world
   * zoom, since a HUD scaled by `k` would be drawn at the zoom's fraction of its real size.
   * @param {string} id
   * @param {number} surfaceWidth The surface's own width, so the caller's canvas is the one measured.
   * @returns {number}
   */
  _bufferScale(id, surfaceWidth) {
    if (this.buffers.get(id)?.resolution === 'native') return this.view.dpr;
    return surfaceWidth / this.view.logicalWidth;
  }

  /**
   * Declared buffers in composite order. Cached because it is read once per frame; the cache is
   * dropped whenever buffers are added or removed.
   * @returns {BufferSpec[]}
   */
  _orderedBuffers() {
    if (!this._orderedBufferCache) {
      this._orderedBufferCache = [...this.buffers.values()].sort((a, b) => a.order - b.order);
    }
    return this._orderedBufferCache;
  }

  /** @returns {CanvasRenderingContext2D} context of the active render target */
  _activeCtx() {
    if (this.activeTarget === 'screen' || !this.activeTarget) return this.ctx;
    return this._ensureBuffer(this.activeTarget).ctx;
  }

  /** @param {Array<{order: number}>} list */
  _sortRegistered(list) {
    list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
  }

  /**
   * @param {Array<{id?: string}>} list
   * @param {Object|string} refOrId
   * @param {string} [hook] lifecycle hook to invoke on the removed entry
   * @returns {boolean}
   */
  _removeBy(list, refOrId, hook) {
    const index = list.findIndex(
      (entry) => entry === refOrId || (typeof refOrId === 'string' && entry.id === refOrId),
    );
    if (index === -1) return false;
    const [removed] = list.splice(index, 1);
    if (hook) this._safeInvoke(removed, hook, this);
    return true;
  }

  /**
   * @param {Object} target
   * @param {string} method
   * @param {...any} args
   * @returns {boolean} false when the hook was missing or threw
   */
  _safeInvoke(target, method, ...args) {
    const fn = target?.[method];
    if (typeof fn !== 'function') return false;
    try {
      fn.apply(target, args);
      return true;
    } catch (error) {
      this._handleError(error, `${target?.constructor?.name ?? 'system'}.${method}`);
      return false;
    }
  }

  /** @param {Function} hookName */
  _notifySystems(hookName) {
    for (const system of this.systems) this._safeInvoke(system, hookName, this);
  }

  /**
   * @param {unknown} error
   * @param {string} [where]
   */
  _handleError(error, where = 'engine') {
    console.error(`[GameEngine] ${where} threw:`, error);
    this._emit('error', { error, where });
    if (this.stopOnError) {
      this.errorMessage = error instanceof Error ? error.stack ?? error.message : String(error);
      this.gameMode = GameEngine.GameMode.Error;
      this.stop();
    }
  }

  /**
   * @param {string} name
   * @param {any} [payload]
   */
  _emit(name, payload) {
    const set = this._listeners.get(name);
    if (!set || set.size === 0) return;
    for (const callback of [...set]) {
      try {
        callback(payload, this);
      } catch (error) {
        console.error(`[GameEngine] listener "${name}" threw:`, error);
      }
    }
  }

  /**
   * @param {number} now
   * @param {number} rawDeltaMs
   */
  _sampleFrameRate(now, rawDeltaMs) {
    this.msPerFrame = this.msPerFrame ? this.msPerFrame * 0.9 + rawDeltaMs * 0.1 : rawDeltaMs;
    this._fpsFrames++;
    const windowMs = now - this._fpsWindowStartMs;
    if (windowMs >= 500) {
      this.fps = (this._fpsFrames * 1000) / windowMs;
      this._fpsWindowStartMs = now;
      this._fpsFrames = 0;
    }
  }

  /**
   * Human-readable name for profiling labels and error messages: `id` when present, otherwise the
   * class name, otherwise `'anonymous'` (a bare object literal would otherwise report as "Object").
   * @param {Object} target
   * @returns {string}
   */
  _label(target) {
    if (typeof target?.id === 'string' && target.id) return target.id;
    const name = target?.constructor?.name;
    return name && name !== 'Object' ? name : 'anonymous';
  }

  /**
   * Adds one sample to the raw accumulator. Only called when `profileSystems` is on.
   * @param {Object} target system or draw layer
   * @param {number} elapsedMs
   * @param {'system'|'layer'} kind
   */
  _recordSystemTime(target, elapsedMs, kind) {
    const id = this._label(target);
    let entry = this._timings.get(id);
    if (!entry) {
      entry = { ms: 0, calls: 0, kind };
      this._timings.set(id, entry);
    }
    entry.ms += elapsedMs;
    entry.calls++;
  }

  /**
   * Converts raw accumulators into `systemTimings`, expressed as ms consumed per second of wall
   * clock so numbers stay readable at any frame rate. Refreshed ~4x/second.
   * @param {number} now
   */
  _sampleSystemTimings(now) {
    const windowMs = now - this._timingsWindowStartMs;
    if (windowMs < 250) return;
    const scale = 1000 / windowMs;
    /** @type {Map<string, { msPerSecond: number, calls: number, kind: 'system'|'layer' }>} */
    const snapshot = new Map();
    for (const [id, entry] of this._timings) {
      snapshot.set(id, { msPerSecond: entry.ms * scale, calls: entry.calls, kind: entry.kind });
      entry.ms = 0;
      entry.calls = 0;
    }
    this._timingsWindowStartMs = now;
    this.systemTimings = snapshot;
  }

  /**
   * The worst offenders first: `engine.systemTimings` holds the same data as a Map.
   * @returns {Array<{ id: string, msPerSecond: number, calls: number, kind: string }>}
   */
  get slowestSystems() {
    return [...this.systemTimings.entries()]
      .map(([id, entry]) => ({ id, ...entry }))
      .sort((a, b) => b.msPerSecond - a.msPerSecond);
  }

  /**
   * Last frame's breakdown, for a debug HUD.
   * @returns {{ totalMs: number, updateMs: number, drawMs: number, fps: number, ticks: number }}
   */
  get frameTiming() {
    return {
      totalMs: this._lastFrameMs,
      updateMs: this._lastFrameUpdateMs,
      drawMs: this._lastFrameDrawMs,
      fps: this.fps,
      ticks: this.ticks,
    };
  }

  _installLifecycleHandlers() {
    const doc = /** @type {any} */ (globalThis.document);
    const win = /** @type {any} */ (globalThis.window);
    if (!win || !doc) return;

    this._lifecycle = {
      visibility: () => this._handleVisibilityChange(doc.hidden === true),
      blur: () => this._setActive(false, 'blur'),
      focus: () => this._setActive(true, 'focus'),
      dprChange: () => {
        // The window moved to a display with a different devicePixelRatio; `resize()` re-reads it.
        this.resize();
      },
      // Named (not an inline arrow at the addEventListener site) so `_removeLifecycleHandlers`
      // can take it back down — an anonymous listener survived `destroy()` and kept resizing
      // a dead engine on every window resize.
      resize: () => this.resize(),
      contextLost: (event) => {
        event.preventDefault?.();
        this.stop();
        console.warn('[GameEngine] canvas context lost; loop halted until contextrestored.');
      },
      contextRestored: () => {
        this.ctx = /** @type {CanvasRenderingContext2D} */ (this.canvas.getContext('2d', { alpha: false }));
        this.context.ctx = this.ctx;
        this._bufferSurfaces.clear();
        this.start(this.gameMode);
      },
    };

    doc.addEventListener('visibilitychange', this._lifecycle.visibility);
    win.addEventListener('blur', this._lifecycle.blur);
    win.addEventListener('focus', this._lifecycle.focus);
    this.canvas.addEventListener('contextlost', this._lifecycle.contextLost);
    this.canvas.addEventListener('contextrestored', this._lifecycle.contextRestored);
    this._ownsDocumentLifecycle = true;

    if (this.autoResize) {
      if (typeof globalThis.ResizeObserver === 'function' && this.canvas.parentElement) {
        this._resizeObserver = new globalThis.ResizeObserver(() => this.resize());
        this._resizeObserver.observe(this.canvas.parentElement);
      } else {
        win.addEventListener('resize', this._lifecycle.resize);
      }
      // devicePixelRatio changes are observable on modern browsers only; guard defensively.
      if (typeof win.matchMedia === 'function') {
        const query = win.matchMedia(`(resolution: ${globalThis.devicePixelRatio}dppx)`);
        this._dprQuery = query;
        query.addEventListener?.('change', this._lifecycle.dprChange);
      }
    }

    this._handleVisibilityChange(doc.hidden === true);
  }

  _removeLifecycleHandlers() {
    const doc = /** @type {any} */ (globalThis.document);
    const win = /** @type {any} */ (globalThis.window);
    if (!this._lifecycle) return;
    doc?.removeEventListener?.('visibilitychange', this._lifecycle.visibility);
    win?.removeEventListener?.('blur', this._lifecycle.blur);
    win?.removeEventListener?.('focus', this._lifecycle.focus);
    // No-op when the ResizeObserver branch ran instead; the handler is only ever registered here.
    win?.removeEventListener?.('resize', this._lifecycle.resize);
    this.canvas.removeEventListener('contextlost', this._lifecycle.contextLost);
    this.canvas.removeEventListener('contextrestored', this._lifecycle.contextRestored);
    this._dprQuery?.removeEventListener?.('change', this._lifecycle.dprChange);
    this._lifecycle = null;
    this._dprQuery = null;
  }

  /**
   * Tab hidden == focus lost for gameplay purposes.
   * @param {boolean} hidden
   */
  _handleVisibilityChange(hidden) {
    this._setActive(!hidden, hidden ? 'pagehide' : 'visibilitychange');
    this._emit('visibility', { hidden });
  }

  /**
   * `Game1.IsActiveNoOverlay` + `options.pauseWhenOutOfFocus` (L3902). Losing focus latches held
   * keys so the player does not run into a fence while the tab is backgrounded.
   * @param {boolean} active
   * @param {string} reason
   */
  _setActive(active, reason) {
    const previous = this.active ?? true;
    if (previous === active) return;
    this.active = active;
    if (!active) {
      this.input.clearAllStates(reason);
    } else {
      // OnActivated (L3712-3717): latch whatever is physically down and skip one tick.
      this.activatedTick = this.ticks + 1;
      this._accumulatorMs = 0;
      this.input.invalidateCanvasRect();
    }
  }

  /** @returns {number} */
  _now() {
    return typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now();
  }
}
