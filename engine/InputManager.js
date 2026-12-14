/**
 * InputManager.js — event-driven input that keeps XNA's *polling* semantics.
 *
 * Source mapping:
 *  - StardewValley/InputState.cs
 *      `UpdateStates()` L25-37 (polls `Keyboard.GetState()` / `Mouse.GetState()`)
 *        -> `InputManager.updateStates()`, called once per tick from GameEngine.
 *      `_ignoredKeys` + `IgnoreKeys()` L11, L43-49, and the ignore filter in
 *      `GetKeyboardState()` L57-72 -> `_ignoredKeys` / `ignoreKeys()` / `pressedKeys`.
 *      `_lastKeyStateTick != Game1.ticks` memoisation L57, L71 -> `_stateCache` / `_stateCacheTick`.
 *      `GetMouseState()` L85-92, `SetMousePosition()` L94-106 -> `mouse` + `warpMouseTo()`.
 *  - StardewValley/Game1.cs
 *      `Update()` L3667 `input.UpdateStates()` -> `GameEngine._stepOneFrame()`.
 *      `OnActivated()` L3712-3717, `input.IgnoreKeys(GetKeyboardState().GetPressedKeys())`
 *        -> `ignoreCurrentlyHeldKeys()` on window refocus.
 *      `GetKeyboardState().IsKeyDown(Keys.Escape) && oldKBState.IsKeyUp(Keys.Escape)` (L3777)
 *        -> `wasKeyPressed('Escape')`; `oldKBState` is `_previousPressedKeys`.
 *      `Game1.ticks` (L3914) is supplied by the engine as the `tick` argument so both counters agree.
 *
 * Why buffering instead of acting inside the listener
 * --------------------------------------------------
 * A keydown listener fires between frames, at an arbitrary point in the tick. If logic read the
 * Sets straight from the handler, the same press could be consumed twice, or missed entirely.
 * Handlers therefore only append to `_keyQueue` / `_pointerQueue`; `updateStates()` folds those
 * queues into polling state once per tick, in arrival order, and computes the rising/falling edges
 * there. That is exactly
 * what `Keyboard.GetState()` + `oldKBState` gave us every frame in MonoGame, with two upgrades:
 *  1. a tap that opens and closes inside one frame still registers (polling would miss it), and
 *  2. `preventDefault()` can be scoped per key.
 *
 * `event.code` is layout-independent ("KeyW is the physical key at WASD's W position on any
 * layout"); `event.key` is kept for text entry. Logical names (Action -> codes) are resolved by
 * `resolve()`, mirroring how `Game1.options` maps `keys` bindings to `Keys` values.
 *
 * @module InputManager
 */

const MOUSE_BUTTON_NAMES = ['left', 'middle', 'right'];

/**
 * @typedef {Object} InputKeyState
 * @property {number} size
 * @property {Iterable<string>} codes
 */

/**
 * @typedef {Object} MouseState
 * @property {number} x            Logical game pixels, canvas origin (top-left, Y down).
 * @property {number} y
 * @property {number} rawX         `event.clientX`, before any conversion.
 * @property {number} rawY         `event.clientY`.
 * @property {number} wheelDelta   Cumulative wheel delta accumulated since the last
 *                                 `updateStates()`, in `event.deltaY` units (reset every tick).
 * @property {boolean} left
 * @property {boolean} middle
 * @property {boolean} right
 * @property {boolean} inside      False while the pointer is outside the canvas or has never moved.
 */

export class InputManager {
  /**
   * @param {Object} [options]
   * @param {HTMLCanvasElement|null} [options.canvas=null]  Canvas used for pointer hit-testing.
   * @param {Window|EventTarget|null} [options.target=null] Listener target, defaults to `window`.
   * @param {string[]|Set<string>} [options.trackedKeys]    Codes to poll. Empty => poll every key.
   * @param {Record<string, string[]>} [options.codeToAction] `{ Action: ['KeyW', ...] }`.
   * @param {boolean} [options.replaceDefaultActions=false]
   *                  `false` (default) merges the map UNDER `DEFAULT_CODE_TO_ACTION`, so the
   *                  generic bindings stay available. `true` starts from a clean table with only
   *                  the supplied entries — for a game that wants zero inherited defaults.
   * @param {boolean} [options.preventDefaultForTrackedKeys=false]
   *                  Swallow the browser's default for polled keys only (Space scrolling, F5...).
   * @param {boolean} [options.captureWheel=false] `preventDefault()` on wheel over the canvas.
   */
  constructor(options = {}) {
    /** @type {HTMLCanvasElement|null} */
    this.canvas = options.canvas ?? null;
    /** @type {Window|EventTarget|null} */
    this.target =
      options.target !== undefined
        ? options.target
        : (typeof globalThis.window !== 'undefined' ? globalThis.window : null);

    /** @type {Set<string>} */
    this.trackedKeys = new Set(options.trackedKeys ?? []);
    /** @type {boolean} */
    this.trackAllKeys = this.trackedKeys.size === 0;
    /** @type {Record<string, string[]>} */
    this.codeToAction = options.replaceDefaultActions
      ? { ...(options.codeToAction ?? {}) }
      : { ...InputManager.DEFAULT_CODE_TO_ACTION, ...(options.codeToAction ?? {}) };
    /** @type {boolean} */
    this.preventDefaultForTrackedKeys = options.preventDefaultForTrackedKeys ?? false;
    /** @type {boolean} */
    this.captureWheel = options.captureWheel ?? false;
    /** @type {boolean} Set false to keep polling alive on window blur (title screens, etc). */
    this.clearOnBlur = true;
    /** @type {boolean} Master switch; listeners stay attached so state can be re-enabled. */
    this.enabled = true;

    // ---- polling state (InputState._currentKeyboardState / Game1.oldKBState) ----
    /** @type {Set<string>} Keys held at the start of this tick. */
    this._pressedKeys = new Set();
    /** @type {Set<string>} Keys held at the start of the previous tick. */
    this._previousPressedKeys = new Set();
    /** @type {Set<string>} Rising edges this tick. */
    this._justPressed = new Set();
    /** @type {Set<string>} Falling edges this tick. */
    this._justReleased = new Set();
    /** @type {Set<string>} InputState._ignoredKeys: held across a focus loss, inert until released. */
    this._ignoredKeys = new Set();
    /** @type {Set<string>} Physically held codes, ignore-aware (drives blur/warp resets). */
    this._heldCodes = new Set();

    // ---- raw event queue, drained in arrival order by updateStates() ----
    /** @type {Array<{ code: string, down: boolean }>} */
    this._keyQueue = [];
    /** @type {Array<{ button: 'left'|'middle'|'right', down: boolean }>} */
    this._pointerQueue = [];

    // ---- per-tick memoised snapshot (InputState._keyState / _lastKeyStateTick) ----
    /** @type {ReadonlySet<string>|null} */
    this._stateCache = null;
    /** @type {number} */
    this._stateCacheTick = -1;
    /** @type {number} Monotonic update-step counter, supplied by GameEngine (`Game1.ticks`). */
    this.tick = 0;
    /** @type {string|null} Reason for the most recent focus/visibility reset, for the debug HUD. */
    this.lastBlurReason = null;

    /** @type {MouseState} */
    this.mouse = {
      x: 0,
      y: 0,
      rawX: 0,
      rawY: 0,
      wheelDelta: 0,
      left: false,
      middle: false,
      right: false,
      inside: false,
    };
    /** @type {Set<'left'|'middle'|'right'>} */
    this._mouseButtons = new Set();
    /** @type {Set<'left'|'middle'|'right'>} */
    this._justPressedButtons = new Set();
    /** @type {Set<'left'|'middle'|'right'>} */
    this._justReleasedButtons = new Set();

    /** @type {number} */
    this._wheelAccumulator = 0;
    /** @type {DOMRect|null} Cached `canvas.getBoundingClientRect()`; invalidated on resize/scroll. */
    this._canvasRect = null;

    /**
     * Set by GameEngine so logical coordinates can be derived without duplicating viewport math.
     * @type {import('./GameView.js').GameView|null}
     */
    this.view = null;

    /** @type {Array<(event: KeyboardEvent) => (boolean|void)>} Raw listeners for text fields. */
    this._keyListeners = [];
    /** @type {Record<string, Function>} */
    this._handlers = {};
    /** @type {boolean} */
    this._attached = false;

    this.attach();
  }

  /**
   * Generic action bindings: movement, run, tool use, menus, scroll. Nothing here names a
   * game-specific concept — a game hands its own full map through the `codeToAction` option.
   * Rebindable at runtime with {@link InputManager#rebind}.
   */
  static DEFAULT_CODE_TO_ACTION = {
    Up: ['KeyW', 'ArrowUp', 'GamepadDpadUp'],
    Down: ['KeyS', 'ArrowDown', 'GamepadDpadDown'],
    Left: ['KeyA', 'ArrowLeft', 'GamepadDpadLeft'],
    Right: ['KeyD', 'ArrowRight', 'GamepadDpadRight'],
    UseTool: ['Space', 'LeftMouse'],
    Run: ['ShiftLeft', 'ShiftRight', 'LeftShift'],
    Menus: ['Escape'],
    Scroll: ['MouseWheel'],
  };

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /** Subscribes DOM listeners. Idempotent. */
  attach() {
    if (this._attached || !this.target) return;
    const h = this._handlers;
    const t = /** @type {EventTarget} */ (this.target);

    h.keydown = (event) => this._handleKey(event, true);
    h.keyup = (event) => this._handleKey(event, false);
    h.blur = () => this._handleFocusLost('blur');
    h.visibility = () => {
      if (typeof document !== 'undefined' && document.hidden) this._handleFocusLost('visibilitychange');
    };
    h.focus = () => this.invalidateCanvasRect();
    h.resize = () => this.invalidateCanvasRect();
    h.scroll = () => this.invalidateCanvasRect();

    t.addEventListener('keydown', h.keydown);
    t.addEventListener('keyup', h.keyup);
    t.addEventListener('blur', h.blur);
    t.addEventListener('pagehide', h.blur);
    t.addEventListener('focus', h.focus);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', h.visibility);
      t.addEventListener('resize', h.resize);
      t.addEventListener('scroll', h.scroll, true);
    }

    const pointerTarget = /** @type {EventTarget|null} */ (this.canvas ?? t);
    h.pointermove = (event) => this._handlePointerMove(event);
    h.pointerdown = (event) => this._handlePointerButton(event, true);
    h.pointerup = (event) => this._handlePointerButton(event, false);
    h.pointerenter = () => { this.mouse.inside = true; };
    h.pointerleave = () => { this.mouse.inside = false; };
    h.wheel = (event) => this._handleWheel(event);
    h.contextmenu = (event) => event.preventDefault();

    pointerTarget.addEventListener('pointermove', h.pointermove);
    pointerTarget.addEventListener('pointerdown', h.pointerdown);
    // Releases often happen outside the canvas (drag off the window), so watch the target too.
    t.addEventListener('pointerup', h.pointerup);
    if (this.canvas) {
      pointerTarget.addEventListener('pointerenter', h.pointerenter);
      pointerTarget.addEventListener('pointerleave', h.pointerleave);
      pointerTarget.addEventListener('wheel', h.wheel, { passive: !this.captureWheel });
      pointerTarget.addEventListener('contextmenu', h.contextmenu);
    }

    this._attached = true;
  }

  /** Removes every DOM listener. Call from `GameEngine.stop()`/page teardown. */
  detach() {
    if (!this._attached) return;
    const h = this._handlers;
    const t = /** @type {EventTarget} */ (this.target);
    t.removeEventListener('keydown', h.keydown);
    t.removeEventListener('keyup', h.keyup);
    t.removeEventListener('blur', h.blur);
    t.removeEventListener('pagehide', h.blur);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', h.visibility);
      t.removeEventListener('focus', h.focus);
      t.removeEventListener('resize', h.resize);
      t.removeEventListener('scroll', h.scroll, true);
    }
    const pointerTarget = /** @type {EventTarget|null} */ (this.canvas ?? t);
    pointerTarget.removeEventListener('pointermove', h.pointermove);
    pointerTarget.removeEventListener('pointerdown', h.pointerdown);
    t.removeEventListener('pointerup', h.pointerup);
    if (this.canvas) {
      pointerTarget.removeEventListener('pointerenter', h.pointerenter);
      pointerTarget.removeEventListener('pointerleave', h.pointerleave);
      pointerTarget.removeEventListener('wheel', h.wheel);
      pointerTarget.removeEventListener('contextmenu', h.contextmenu);
    }
    this._handlers = {};
    this._attached = false;
  }

  // ---------------------------------------------------------------------------
  // Frame step — the `Keyboard.GetState()` replacement
  // ---------------------------------------------------------------------------

  /**
   * `input.UpdateStates()` (InputState.cs L25-37) + the `oldKBState` swap that `Game1` does per
   * frame. Must be called exactly once per tick, before any system reads input.
   *
   * @param {number} [tick] Monotonic tick counter (Game1.ticks). Auto-increments when omitted.
   * @returns {InputManager} this, for chaining.
   */
  updateStates(tick = this.tick + 1) {
    this.tick = tick;

    // 1. Snapshot -> previous state (`oldKBState`).
    this._previousPressedKeys.clear();
    for (const code of this._pressedKeys) this._previousPressedKeys.add(code);
    this._justPressed.clear();
    this._justReleased.clear();

    // 2. Drain the queue IN ARRIVAL ORDER. Two orderings matter and no Set-based scheme gets both
    //    right: a tap (down+up inside one frame) must yield both edges and end unheld, while a
    //    release-then-repress (a key released while the tab was backgrounded, then hit again) must
    //    end held.
    for (const event of this._keyQueue) {
      if (event.down) {
        if (this._ignoredKeys.has(event.code)) continue; // InputState.cs L68: ignored until released
        if (!this._pressedKeys.has(event.code)) this._justPressed.add(event.code);
        this._pressedKeys.add(event.code);
      } else {
        this._ignoredKeys.delete(event.code); // the ignore lapses on physical release
        if (this._pressedKeys.delete(event.code)) this._justReleased.add(event.code);
      }
    }
    this._keyQueue.length = 0;

    // 3. Mouse buttons use the same queue/edge model.
    this._justPressedButtons.clear();
    this._justReleasedButtons.clear();
    for (const event of this._pointerQueue) {
      if (event.down) {
        if (!this._mouseButtons.has(event.button)) this._justPressedButtons.add(event.button);
        this._mouseButtons.add(event.button);
      } else if (this._mouseButtons.delete(event.button)) {
        this._justReleasedButtons.add(event.button);
      }
    }
    this._pointerQueue.length = 0;
    this.mouse.left = this._mouseButtons.has('left');
    this.mouse.middle = this._mouseButtons.has('middle');
    this.mouse.right = this._mouseButtons.has('right');

    // 4. Wheel is edge-free but must be consumed exactly once per tick.
    this.mouse.wheelDelta = this._wheelAccumulator;
    this._wheelAccumulator = 0;

    // 5. Invalidate the memoised snapshot so the first read rebuilds it (InputState.cs L57).
    this._stateCache = null;
    this._stateCacheTick = tick;
    this._refreshMousePosition();

    return this;
  }

  /** @returns {ReadonlySet<string>} Held keys for this tick, ignoring keys latched by focus loss. */
  get pressedKeys() {
    if (this._stateCache === null || this._stateCacheTick !== this.tick) {
      // InputState.GetKeyboardState() L59-70: rebuild at most once per tick, drop ignored keys.
      const keys = new Set(this._pressedKeys);
      if (this._ignoredKeys.size > 0) {
        for (const key of this._ignoredKeys) keys.delete(key);
      }
      this._stateCache = keys;
      this._stateCacheTick = this.tick;
    }
    return this._stateCache;
  }

  // ---------------------------------------------------------------------------
  // Polling API (KeyboardState.IsKeyDown / IsKeyUp)
  // ---------------------------------------------------------------------------

  /**
   * Expands an action name into every physical code bound to it, so `isKeyDown('Up')` covers WASD
   * *and* the arrow keys. Anything else is treated as a single code, upper-cased, so `'w'` and
   * `'KeyW'` both work.
   *
   * Synthetic codes are allowed too: `'LeftMouse'`, `'RightMouse'`, `'MiddleMouse'`, `'MouseWheel'`.
   * Those are checked against pointer state instead of the key Set.
   *
   * @param {string} nameOrCode Action name (`'Up'`) or `KeyboardEvent.code` (`'KeyW'`).
   * @returns {string[]}
   */
  codesFor(nameOrCode) {
    if (typeof nameOrCode !== 'string') return [String(nameOrCode)];
    const mapped = this.codeToAction[nameOrCode] ?? this.codeToAction[nameOrCode.toLowerCase()];
    // Mapped codes go through the same single-letter expansion as a bare code, so a legacy
    // binding like `['C']` still resolves to the real `KeyboardEvent.code` `'KeyC'`.
    if (mapped && mapped.length > 0) return mapped.map((code) => this._expandCode(code));
    return [this._expandCode(nameOrCode)];
  }

  /**
   * `'c'` / `'C'` -> `'KeyC'`: a bare letter is shorthand for its `KeyboardEvent.code`.
   * Anything already shaped like a code — including the synthetic mouse codes — passes through.
   * @param {string} code
   * @returns {string}
   */
  _expandCode(code) {
    return typeof code === 'string' && code.length === 1 ? `Key${code.toUpperCase()}` : code;
  }

  /**
   * @param {string} nameOrCode Action name or code.
   * @returns {string} The first bound code; use {@link InputManager#codesFor} for the full list.
   */
  resolve(nameOrCode) {
    return this.codesFor(nameOrCode)[0];
  }

  /**
   * @param {string} code
   * @returns {boolean|null} Pointer-backed answer for synthetic codes, null for real keys.
   */
  _mouseHeld(code) {
    if (code === 'LeftMouse') return this.mouse.left;
    if (code === 'RightMouse') return this.mouse.right;
    if (code === 'MiddleMouse') return this.mouse.middle;
    if (code === 'MouseWheel') return this.mouse.wheelDelta !== 0;
    return null;
  }

  /**
   * @param {string} code
   * @param {'pressed'|'released'} edge
   * @returns {boolean|null} Pointer-backed edge for synthetic codes, null for real keys.
   */
  _mouseEdge(code, edge) {
    const buttons = edge === 'pressed' ? this._justPressedButtons : this._justReleasedButtons;
    if (code === 'LeftMouse') return buttons.has('left');
    if (code === 'RightMouse') return buttons.has('right');
    if (code === 'MiddleMouse') return buttons.has('middle');
    if (code === 'MouseWheel') return edge === 'pressed' ? this.mouse.wheelDelta !== 0 : false;
    return null;
  }

  /**
   * True when ANY binding for the action is held. `KeyboardState.IsKeyDown`.
   * @param {string} nameOrCode
   * @returns {boolean}
   */
  isKeyDown(nameOrCode) {
    for (const code of this.codesFor(nameOrCode)) {
      const pointer = this._mouseHeld(code);
      if (pointer === true) return true;
      if (pointer === null && this.pressedKeys.has(code)) return true;
    }
    return false;
  }

  /**
   * @param {string} nameOrCode
   * @returns {boolean} `KeyboardState.IsKeyUp`
   */
  isKeyUp(nameOrCode) {
    return !this.isKeyDown(nameOrCode);
  }

  /**
   * Rising edge: `GetKeyboardState().IsKeyDown(k) && oldKBState.IsKeyUp(k)` (Game1.cs L3777).
   * True for exactly one tick.
   * @param {string} nameOrCode
   * @returns {boolean}
   */
  wasKeyPressed(nameOrCode) {
    for (const code of this.codesFor(nameOrCode)) {
      const pointer = this._mouseEdge(code, 'pressed');
      if (pointer === true) return true;
      if (pointer === null && this._justPressed.has(code)) return true;
    }
    return false;
  }

  /**
   * Falling edge. True for exactly one tick.
   * @param {string} nameOrCode
   * @returns {boolean}
   */
  wasKeyReleased(nameOrCode) {
    for (const code of this.codesFor(nameOrCode)) {
      const pointer = this._mouseEdge(code, 'released');
      if (pointer === true) return true;
      if (pointer === null && this._justReleased.has(code)) return true;
    }
    return false;
  }

  /**
   * @param {Iterable<string>} namesOrCodes
   * @returns {boolean} true when any listed key/action is held.
   */
  isAnyKeyDown(namesOrCodes) {
    for (const entry of namesOrCodes) {
      if (this.isKeyDown(entry)) return true;
    }
    return false;
  }

  /**
   * @param {Iterable<string>} namesOrCodes
   * @returns {string|null} the first listed key/action pressed this tick, else null.
   */
  firstKeyPressed(namesOrCodes) {
    for (const entry of namesOrCodes) {
      if (this.wasKeyPressed(entry)) return entry;
    }
    return null;
  }

  /**
   * All codes pressed this tick whose action is registered under `action`.
   * @param {string} action
   * @returns {string[]}
   */
  get actionCodes() {
    return Object.keys(this.codeToAction);
  }

  /**
   * @param {string} action
   * @param {string[]} codes
   */
  rebind(action, codes) {
    this.codeToAction[action] = [...codes];
    // Track-all mode already polls every key, so the rebinding codes need no registration;
    // adding them would flip `trackAllKeys` to false and silently stop polling every other
    // key. In tracked mode the expanded codes must join the poll set, or the binding could
    // never fire (`trackedKeys.has(code)` is the gate in `_handleKey`).
    if (!this.trackAllKeys) {
      this.trackedKeys = new Set([...this.trackedKeys, ...codes.map((code) => this._expandCode(code))]);
    }
  }

  /**
   * True when a raw `KeyboardEvent.code` (as delivered to an {@link addKeyListener} callback)
   * is bound to `action`. Keeps pause-immune raw hotkey listeners rebindable: bind `Pause` to
   * whatever you like, then test `matchesAction(event.code, 'Pause')` instead of hardcoding
   * `'Escape'`. Single-letter shorthands ('p') expand like everywhere else.
   * @param {string} code A raw `event.code`, or a bare letter.
   * @param {string} action
   * @returns {boolean}
   */
  matchesAction(code, action) {
    return this.codesFor(action).includes(this._expandCode(code));
  }

  // ---------------------------------------------------------------------------
  // Mouse API
  // ---------------------------------------------------------------------------

  /** @returns {boolean} `Mouse.GetState().LeftButton == ButtonState.Pressed` */
  get mouseLeftDown() {
    return this.mouse.left;
  }

  /** @returns {boolean} */
  get mouseRightDown() {
    return this.mouse.right;
  }

  /** @returns {boolean} Left button rising edge this tick. */
  get mouseLeftPressed() {
    return this._justPressedButtons.has('left');
  }

  /** @returns {boolean} Left button falling edge this tick. */
  get mouseLeftReleased() {
    return this._justReleasedButtons.has('left');
  }

  /**
   * Logical-space pointer position, the equivalent of `Game1.getMousePositionScaled()`.
   * @returns {{ x: number, y: number }}
   */
  get mousePosition() {
    return { x: this.mouse.x, y: this.mouse.y };
  }

  /**
   * `InputState.SetMousePosition()` (L94-106). There is no `Mouse.SetPosition` on the web, so this
   * only updates our own state; the hardware cursor keeps rendering normally.
   * @param {number} logicalX
   * @param {number} logicalY
   */
  warpMouseTo(logicalX, logicalY) {
    this.mouse.x = logicalX;
    this.mouse.y = logicalY;
  }

  /** Drops the cached bounding rect (call on layout changes and every `GameView.resize`). */
  invalidateCanvasRect() {
    this._canvasRect = null;
  }

  // ---------------------------------------------------------------------------
  // Focus / ignore handling
  // ---------------------------------------------------------------------------

  /**
   * @param {string} reason
   */
  _handleFocusLost(reason) {
    this.clearAllStates(reason);
  }

  /**
   * Suppresses the browser default (Space scrolling the page, F5, Ctrl+R) for polled keys, but
   * never inside an <input>, or text entry would break.
   * @param {KeyboardEvent} event
   * @param {string} code
   */
  _maybePreventDefault(event, code) {
    if (!this.preventDefaultForTrackedKeys) return;
    if (typeof event.preventDefault !== 'function') return;
    if (this._isTextEntry(event.target)) return;
    event.preventDefault();
  }

  /**
   * `input.IgnoreKeys(GetKeyboardState().GetPressedKeys())` from `OnActivated` (Game1.cs L3716):
   * keys already physically held when the window regains focus must not register as held, because
   * the matching keyup may never arrive. Each stays inert until physically released.
   * @param {Iterable<string>} [codes] Defaults to every physically held code.
   */
  ignoreCurrentlyHeldKeys(codes) {
    const list = codes ? [...codes] : [...this._heldCodes];
    for (const code of list) {
      this._ignoredKeys.add(code);
      this._pressedKeys.delete(code);
      this._keyQueue = this._keyQueue.filter((event) => event.code !== code);
    }
    this._stateCache = null;
  }

  /**
   * Drops all state without touching physical reality: held keys are treated as released so a
   * backgrounded tab never leaves the player running left.
   * @param {string} [reason]
   */
  clearAllStates(reason = 'blur') {
    if (this._heldCodes.size > 0 && this.clearOnBlur) {
      for (const code of this._heldCodes) this._ignoredKeys.add(code);
    }
    this._heldCodes.clear();
    this._pressedKeys.clear();
    this._previousPressedKeys.clear();
    this._justPressed.clear();
    this._justReleased.clear();
    this._keyQueue.length = 0;
    this._mouseButtons.clear();
    this._justPressedButtons.clear();
    this._justReleasedButtons.clear();
    this._pointerQueue.length = 0;
    this.mouse.left = false;
    this.mouse.middle = false;
    this.mouse.right = false;
    this._stateCache = null;
    /** @type {string|null} Last focus/visibility reason, assigned by clearAllStates(). */
    this.lastBlurReason = reason;
  }

  /**
   * After a blur, forget keys that were released while we were away so they do not come back
   * held on refocus. Cheap enough to run on every focus event.
   */
  reconcileAfterRefocus() {
    if (this._ignoredKeys.size === 0) return;
    // Nothing to poll in JS; ignore entries already lapse on the next keyup for that code.
    this._stateCache = null;
  }

  // ---------------------------------------------------------------------------
  // Raw listeners (TextBox / hotkey capture, does not bypass polling)
  // ---------------------------------------------------------------------------

  /**
   * Subscribes to raw keydown events. Return `true` from the callback to mark the event consumed,
   * which suppresses the polling edges for that code this tick (text fields owning a key).
   * @param {(event: KeyboardEvent) => (boolean|void)} callback
   * @returns {() => void} unsubscribe
   */
  addKeyListener(callback) {
    this._keyListeners.push(callback);
    return () => this.removeKeyListener(callback);
  }

  /**
   * @param {(event: KeyboardEvent) => (boolean|void)} callback
   */
  removeKeyListener(callback) {
    const index = this._keyListeners.indexOf(callback);
    if (index !== -1) this._keyListeners.splice(index, 1);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /** @param {KeyboardEvent} event */
  _handleKey(event, isDown) {
    if (!this.enabled) return;
    const code = event.code || event.key;

    let consumed = false;
    if (isDown) {
      for (const listener of this._keyListeners) {
        if (listener(event) === true) {
          consumed = true;
          break;
        }
      }
    }

    const tracked = this.trackAllKeys || this.trackedKeys.has(code);
    if (consumed) {
      // A text field owns this key: keep it out of the polling sets entirely.
      if (isDown) this._heldCodes.add(code);
      else this._heldCodes.delete(code);
      this._pressedKeys.delete(code);
      this._keyQueue = this._keyQueue.filter((event) => event.code !== code);
      this._stateCache = null;
      return;
    }
    if (!tracked) return;

    this._maybePreventDefault(event, code);

    if (isDown) this._heldCodes.add(code);
    else this._heldCodes.delete(code);
    this._keyQueue.push({ code, down: isDown });
    this._stateCache = null;
  }

  /**
   * @param {EventTarget|null} element
   * @returns {boolean} true when the browser will type into this element instead of us.
   */
  _isTextEntry(element) {
    if (!element || typeof element.tagName !== 'string') return false;
    const tag = element.tagName.toLowerCase();
    return (
      tag === 'input' || tag === 'textarea' || tag === 'select' || element.isContentEditable === true
    );
  }

  /** @param {PointerEvent} event */
  _handlePointerMove(event) {
    if (!this.enabled) return;
    this.mouse.rawX = event.clientX;
    this.mouse.rawY = event.clientY;
    if (event.pointerType !== 'mouse') this.mouse.inside = true;
    this._refreshMousePosition();
  }

  /** @param {PointerEvent} event */
  _handlePointerButton(event, isDown) {
    if (!this.enabled) return;
    const name = MOUSE_BUTTON_NAMES[event.button];
    if (!name) return;
    this.mouse.rawX = event.clientX;
    this.mouse.rawY = event.clientY;
    if (isDown) this._pointerQueue.push({ button: name, down: true });
    else this._pointerQueue.push({ button: name, down: false });
    this._refreshMousePosition();
  }

  /** @param {WheelEvent} event */
  _handleWheel(event) {
    if (!this.enabled) return;
    if (this.captureWheel && typeof event.preventDefault === 'function') event.preventDefault();
    this._wheelAccumulator += event.deltaY;
  }

  /** Recomputes `mouse.x/y` in logical units using the engine's view when available. */
  _refreshMousePosition() {
    const canvas = this.canvas;
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return;
    let rect = this._canvasRect;
    if (!rect) {
      rect = canvas.getBoundingClientRect();
      this._canvasRect = rect;
    }
    if (rect.width === 0 || rect.height === 0) return;

    const view = this.view;
    const logical = view
      ? view.toLogicalFromCss(this.mouse.rawX, this.mouse.rawY, rect)
      : {
          // No view wired yet: fall back to the canvas' own pixel density.
          x: ((this.mouse.rawX - rect.left) / rect.width) * canvas.width,
          y: ((this.mouse.rawY - rect.top) / rect.height) * canvas.height,
        };
    this.mouse.x = logical.x;
    this.mouse.y = logical.y;
  }
}
