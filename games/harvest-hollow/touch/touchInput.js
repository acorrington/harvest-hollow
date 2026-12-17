/**
 * touchInput.js — the pure touch state machine behind Milestone 6's virtual controls
 * (Gate-1 consult, thread a5402760, Q1).
 *
 * Why this module exists separate from the DOM overlay: the consult requires touch buttons to
 * fold async `pointerdown`/`pointermove`/`pointerup`/`pointercancel` events into EXACT
 * one-tick edges through ONE stable merged input view (`Object.create(engine, { input })`
 * OR-ing `isKeyDown`/`wasKeyPressed`/`wasKeyReleased`), driven by a `step()` system at order
 * -10 — before `world@10` and `work@15`. The edge arithmetic is the part that must not throw,
 * so it lives here with zero DOM: the overlay is a thin adapter that translates pointer events
 * into the calls below.
 *
 * The edge model mirrors `engine/InputManager.js` exactly, because the farmer and work systems
 * poll both sources through the same merged view:
 *   - events queue in ARRIVAL ORDER and drain once per `step()` (InputManager.updateStates),
 *   - a tap (down+up inside one tick) yields BOTH edges and ends unheld,
 *   - a release-then-repress inside one tick ends held with both edges fired,
 *   - `clearAll()` drops held/edges/queue/sticks without queuing release edges — the same
 *     answer `InputManager.clearAllStates` gives on blur: `Farmer.pollInput` halts on an empty
 *     held set, so nothing keeps walking. Wired to pointercancel, window blur, visibilitychange
 *     and engine pause (consult Q1, guard 3).
 *
 * The virtual joystick (consult Q1, guard 1):
 *   - 8-way angle sectors (45 degrees each) map onto the physical direction codes KeyW/KeyD/
 *     KeyS/KeyA, which `codesFor('Up'|'Right'|'Down'|'Left')` resolve to under the shell's
 *     CODE_TO_ACTION — so a rebind moves touch and keyboard together,
 *   - RUN engages at radius >= 0.78 and releases at radius <= 0.65 (the consult's hysteresis
 *     around the ~75% spec radius): `Farmer.pollRunButton` is edge-triggered and calls
 *     `this.halt()` on every toggle, so the band between the two thresholds is what keeps
 *     thumb tremor from stutter-halting the farmer,
 *   - `isKeyDown('Run')` (read at Farmer.js L2155) sees the held Shift code through the same
 *     codesFor resolution.
 *
 * Node-safety: no DOM anywhere. The shell injects `codesFor` (the engine InputManager's, so
 * rebinds apply); Node tests run the default single-letter expansion.
 */

/** Normalized radius below which the stick answers no direction at all. */
const TOUCH_STICK_DEADZONE = 0.15;

/** Run engages at this normalized stick radius (consult Q1: >= 0.78). */
const TOUCH_RUN_ENGAGE_RADIUS = 0.78;

/** Run releases at this normalized stick radius (consult Q1: <= 0.65). */
const TOUCH_RUN_RELEASE_RADIUS = 0.65;

/**
 * The virtual physical codes the overlay reports. They are real `KeyboardEvent.code` shapes so
 * `codesFor` resolution, rebinds and the engine's action names all work unchanged: the joystick
 * holds direction codes, Run rides ShiftLeft, and the Primary Tool button rides Space (the
 * `UseTool` binding). The Secondary Interact button is NOT here — the consult rules it a direct
 * shell helper call (`tryInteract(null) || (loc === world && tryHarvest(null))`), not a polled code.
 */
const TOUCH_VIRTUAL_CODES = Object.freeze({
  up: 'KeyW',
  right: 'KeyD',
  down: 'KeyS',
  left: 'KeyA',
  run: 'ShiftLeft',
  tool: 'Space',
});

/**
 * The 8-way sector table: `Math.round(atan2(dy, dx) / (PI/4))` normalized into 0..7, where
 * 0 is east, 2 south, 4 west, 6 north (screen y grows downward). Diagonal sectors hold TWO
 * codes — Farmer's `movementDirections` accepts exactly two held directions, so every one of
 * the eight sectors is a legal hold.
 */
const TOUCH_SECTOR_CODES = Object.freeze([
  Object.freeze(['KeyD']), // 0: east  -> Right
  Object.freeze(['KeyD', 'KeyS']), // 1: south-east
  Object.freeze(['KeyS']), // 2: south -> Down
  Object.freeze(['KeyS', 'KeyA']), // 3: south-west
  Object.freeze(['KeyA']), // 4: west  -> Left
  Object.freeze(['KeyA', 'KeyW']), // 5: north-west
  Object.freeze(['KeyW']), // 6: north -> Up
  Object.freeze(['KeyW', 'KeyD']), // 7: north-east
]);

/** `'w'` / `'W'` -> `'KeyW'`; anything already code-shaped passes through (InputManager._expandCode). */
function expandCode(code) {
  return typeof code === 'string' && code.length === 1 ? `Key${code.toUpperCase()}` : code;
}

/** The default resolver: identity with single-letter expansion, for Node tests. */
function defaultCodesFor(nameOrCode) {
  return [expandCode(nameOrCode)];
}

/**
 * Creates the touch input state machine.
 *
 * @param {object} [options]
 * @param {((nameOrCode: string) => string[])|null} [options.codesFor] Action/code resolver —
 *   the shell passes the engine InputManager's own `codesFor` so action names ('Up', 'Run',
 *   'UseTool') resolve through CODE_TO_ACTION and rebinds move touch and keyboard together.
 *   Omitted, the default single-letter expansion answers raw codes only.
 * @returns {{
 *   press: (code: string) => void,
 *   release: (code: string) => void,
 *   step: () => void,
 *   moveStick: (pointerId: number, dx: number, dy: number) => void,
 *   endStick: (pointerId: number) => void,
 *   clearAll: () => void,
 *   isKeyDown: (nameOrCode: string) => boolean,
 *   isKeyUp: (nameOrCode: string) => boolean,
 *   wasKeyPressed: (nameOrCode: string) => boolean,
 *   wasKeyReleased: (nameOrCode: string) => boolean,
 *   activeStickCount: number,
 * }}
 */
export function createTouchInputState({ codesFor = null } = {}) {
  const resolve = typeof codesFor === 'function' ? codesFor : defaultCodesFor;

  /** @type {Set<string>} Codes held as of the last drain. */
  const held = new Set();
  /** @type {Set<string>} Rising edges since the last drain. */
  const justPressed = new Set();
  /** @type {Set<string>} Falling edges since the last drain. */
  const justReleased = new Set();
  /** @type {Array<{ code: string, down: boolean }>} Arrival-ordered event queue. */
  const queue = [];
  /**
   * Live joystick pointers: pointerId -> { running: boolean, dirs: Set<string> }. The dirs set
   * is what the NEXT move diffs against, so direction changes queue only the delta.
   * @type {Map<number|any, { running: boolean, dirs: Set<string> }>}}
   */
  const sticks = new Map();

  function press(code) {
    queue.push({ code, down: true });
  }

  function release(code) {
    queue.push({ code, down: false });
  }

  /**
   * Drains the queue into held/edges — called exactly once per tick by the shell's
   * `touchControls.step()` system at order -10, mirroring `InputManager.updateStates`.
   */
  function step() {
    justPressed.clear();
    justReleased.clear();
    for (const event of queue) {
      if (event.down) {
        if (!held.has(event.code)) justPressed.add(event.code);
        held.add(event.code);
      } else if (held.delete(event.code)) {
        justReleased.add(event.code);
      }
    }
    queue.length = 0;
  }

  /**
   * Folds one joystick move. `dx`/`dy` are normalized to the stick's radius by the DOM layer
   * (the magnitude may exceed 1 when the thumb drags past the base — the run thresholds are
   * what cap the meaning). Angle sectors pick the direction codes; the radius band picks the
   * Run hysteresis state; only the DELTA against the previous hold queues events.
   *
   * @param {number} pointerId The capturing pointer's id (per-thumb tracking, consult Q1).
   * @param {number} dx Normalized x offset from the stick base.
   * @param {number} dy Normalized y offset from the stick base.
   */
  function moveStick(pointerId, dx, dy) {
    let stick = sticks.get(pointerId);
    if (!stick) {
      stick = { running: false, dirs: new Set() };
      sticks.set(pointerId, stick);
    }
    const radius = Math.hypot(dx, dy);

    const next = new Set();
    if (radius >= TOUCH_STICK_DEADZONE) {
      const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
      for (const code of TOUCH_SECTOR_CODES[sector]) next.add(code);
    }

    // Run hysteresis (consult Q1, guard 1 / nit): engage past 0.78, release back at 0.65, and
    // HOLD the state inside the band — Farmer.pollRunButton halts on every toggle edge, so the
    // band is what stops thumb tremor from stuttering the stride.
    if (!stick.running && radius >= TOUCH_RUN_ENGAGE_RADIUS) {
      stick.running = true;
      press(TOUCH_VIRTUAL_CODES.run);
    } else if (stick.running && radius <= TOUCH_RUN_RELEASE_RADIUS) {
      stick.running = false;
      release(TOUCH_VIRTUAL_CODES.run);
    }

    for (const code of stick.dirs) {
      if (!next.has(code)) release(code);
    }
    for (const code of next) {
      if (!stick.dirs.has(code)) press(code);
    }
    stick.dirs = next;
  }

  /** Ends a joystick pointer: releases its directions and its run latch, then forgets it. */
  function endStick(pointerId) {
    const stick = sticks.get(pointerId);
    if (!stick) return;
    for (const code of stick.dirs) release(code);
    if (stick.running) {
      stick.running = false;
      release(TOUCH_VIRTUAL_CODES.run);
    }
    sticks.delete(pointerId);
  }

  /**
   * Drops ALL state without queuing release edges (consult Q1, guard 3): pointercancel, window
   * blur, visibilitychange and engine pause call this. Mirrors `InputManager.clearAllStates` —
   * an empty held set is what halts the farmer, and a stale edge must never survive a focus loss.
   */
  function clearAll() {
    queue.length = 0;
    held.clear();
    justPressed.clear();
    justReleased.clear();
    sticks.clear();
  }

  function isKeyDown(nameOrCode) {
    for (const code of resolve(nameOrCode)) {
      if (held.has(code)) return true;
    }
    return false;
  }

  function isKeyUp(nameOrCode) {
    return !isKeyDown(nameOrCode);
  }

  function wasKeyPressed(nameOrCode) {
    for (const code of resolve(nameOrCode)) {
      if (justPressed.has(code)) return true;
    }
    return false;
  }

  function wasKeyReleased(nameOrCode) {
    for (const code of resolve(nameOrCode)) {
      if (justReleased.has(code)) return true;
    }
    return false;
  }

  return {
    press,
    release,
    step,
    moveStick,
    endStick,
    clearAll,
    isKeyDown,
    isKeyUp,
    wasKeyPressed,
    wasKeyReleased,
    get activeStickCount() {
      return sticks.size;
    },
  };
}

export {
  TOUCH_STICK_DEADZONE,
  TOUCH_RUN_ENGAGE_RADIUS,
  TOUCH_RUN_RELEASE_RADIUS,
  TOUCH_VIRTUAL_CODES,
  TOUCH_SECTOR_CODES,
};