/**
 * touchMode.js — the shell's pointer-coarse detection for Milestone 6's mobile touch layer
 * (Gate-1 consult, thread a5402760, Q7).
 *
 * The decision order, verbatim from the consult:
 *
 *   1. Boot from `matchMedia('(pointer: coarse)').matches` — NOT `(any-pointer: coarse)` and
 *      NOT `maxTouchPoints > 0`, both of which false-positive on Windows touchscreen laptops.
 *   2. Flip to touch on the first window-CAPTURE `pointerdown` whose `pointerType === 'touch'`
 *      (a hybrid laptop reports a fine primary pointer yet still has a real touchscreen).
 *   3. Listen for the MediaQueryList `change` event so Chrome DevTools device-emulation
 *      switches update the mode without a reload.
 *   4. Hybrid-laptop escape hatch: on devices where `(pointer: coarse)` is FALSE, a stray tap
 *      may flip the UI into touch mode — but gameplay keyboard input (WASD/arrows/Space) or a
 *      real mouse event landing MORE THAN 1000 ms after the last touch flips it back. The
 *      cooldown filters out the synthetic compatibility mouse events mobile browsers emit
 *      after `touchend`. True coarse-pointer phones/tablets stay locked in touch mode.
 *
 * Node-safety: every DOM probe is feature-tested (`matchMedia`, `window`, `addEventListener`),
 * so the module constructs and runs under Node — the headless suite drives the state machine
 * with an injected clock and synthetic events, and `attach()` is a no-op without a window.
 *
 * Wired by the shell: constructed once at boot; `onModeChange` shows/hides the touch overlay,
 * sets `<html data-input="touch">` (whose CSS hides the `.chrome` footer) and calls
 * `engine.resize()` immediately — the grid reclaims the footer's row the instant it hides.
 */

/** The pointer query that decides boot mode and drives the emulation listener. */
const COARSE_POINTER_QUERY = '(pointer: coarse)';

/**
 * The hybrid escape-hatch cooldown, in ms. A gameplay key or mouse event landing within this
 * window of the last touch is treated as a compatibility mouse event (or continued touch
 * play), not as a flip back to desktop.
 */
const TOUCH_REVERT_COOLDOWN_MS = 1000;

/** Gameplay keyboard codes that may flip a hybrid device back to desktop mode. */
const GAMEPLAY_ESCAPE_CODES = Object.freeze([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space',
]);

/**
 * Creates the touch-mode state machine.
 *
 * The constructor performs the boot decision (rule 1): on a Node host there is no `matchMedia`
 * and the mode stays `'fine'`; in the browser a matching coarse query locks touch mode from the
 * first frame. No `onModeChange` fires during construction — the shell reads `.mode` once
 * right after constructing and applies the initial UI state itself.
 *
 * @param {object} [options]
 * @param {((mode: 'fine'|'touch', info: { coarse: boolean }) => void)|null} [options.onModeChange]
 *   Called on every mode TRANSITION after construction (never at boot).
 * @param {(() => number)|null} [options.now] Clock injection for the cooldown (tests); defaults
 *   to `Date.now`.
 * @returns {{
 *   mode: 'fine'|'touch',
 *   isTouch: boolean,
 *   coarseLocked: boolean,
 *   lastTouchAt: number,
 *   attach: () => void,
 *   detach: () => void,
 *   handlePointerDown: (event: { pointerType?: string }) => void,
 *   handleKeyDown: (event: { code?: string }) => void,
 * }}
 */
export function createTouchMode({ onModeChange = null, now = null } = {}) {
  const clock = typeof now === 'function' ? now : () => Date.now();

  /** @type {'fine'|'touch'} */
  let mode = 'fine';
  /** A true coarse-pointer device never flips back (rule 4's lock). */
  let coarseLocked = false;
  /** Timestamp of the last touch pointerdown; -Infinity until the first touch. */
  let lastTouchAt = -Infinity;
  let attached = false;
  /** @type {MediaQueryList|null} */
  let mql = null;
  /** @type {Record<string, Function>} */
  const handlers = {};

  // ---- Boot decision (rule 1) -------------------------------------------------------------
  if (typeof matchMedia === 'function') {
    mql = matchMedia(COARSE_POINTER_QUERY);
    if (mql.matches === true) {
      mode = 'touch';
      coarseLocked = true;
    }
  }

  function emitChange() {
    if (typeof onModeChange === 'function') onModeChange(mode, { coarse: coarseLocked });
  }

  function engageTouch() {
    if (mode === 'touch') return;
    mode = 'touch';
    emitChange();
  }

  function flipToFine() {
    if (mode === 'fine') return;
    mode = 'fine';
    emitChange();
  }

  /**
   * The escape hatch (rule 4): gameplay input on a NON-coarse device flips back to desktop,
   * but only once the last touch is older than the cooldown — the synthetic compatibility
   * mouse events a mobile browser fires after `touchend` land inside the window and are
   * ignored, while a genuine keyboard/mouse user reclaiming the device flips immediately.
   */
  function noteGameplayInput() {
    if (coarseLocked || mode !== 'touch') return;
    if (clock() - lastTouchAt <= TOUCH_REVERT_COOLDOWN_MS) return;
    flipToFine();
  }

  function handlePointerDown(event) {
    const type = event && typeof event.pointerType === 'string' ? event.pointerType : '';
    if (type === 'touch') {
      lastTouchAt = clock();
      engageTouch();
      return;
    }
    // A real mouse/pen press is gameplay input: it may flip a hybrid device back (or be
    // swallowed by the cooldown if it is a post-touchend compatibility event).
    if (type === 'mouse' || type === 'pen') noteGameplayInput();
  }

  function handleKeyDown(event) {
    const code = event && typeof event.code === 'string' ? event.code : '';
    if (GAMEPLAY_ESCAPE_CODES.includes(code)) noteGameplayInput();
  }

  function attach() {
    if (attached) return;
    if (typeof window !== 'undefined') {
      handlers.pointerdown = (event) => handlePointerDown(event);
      handlers.keydown = (event) => handleKeyDown(event);
      // Capture phase: the first touch wins the flip before any overlay handler can eat it.
      window.addEventListener('pointerdown', handlers.pointerdown, true);
      window.addEventListener('keydown', handlers.keydown);
    }
    if (mql && typeof mql.addEventListener === 'function') {
      handlers.mqlChange = () => {
        // Emulation toggles (rule 3): coarse ON engages and locks; coarse OFF unlocks, and the
        // mode itself stays until gameplay input past the cooldown decides the flip back.
        coarseLocked = Boolean(mql && mql.matches === true);
        if (coarseLocked) engageTouch();
      };
      mql.addEventListener('change', handlers.mqlChange);
    }
    attached = true;
  }

  function detach() {
    if (!attached) return;
    if (typeof window !== 'undefined' && handlers.pointerdown) {
      window.removeEventListener('pointerdown', handlers.pointerdown, true);
      window.removeEventListener('keydown', handlers.keydown);
    }
    if (mql && typeof mql.removeEventListener === 'function' && handlers.mqlChange) {
      mql.removeEventListener('change', handlers.mqlChange);
    }
    handlers.pointerdown = null;
    handlers.keydown = null;
    handlers.mqlChange = null;
    attached = false;
  }

  return {
    get mode() {
      return mode;
    },
    get isTouch() {
      return mode === 'touch';
    },
    get coarseLocked() {
      return coarseLocked;
    },
    get lastTouchAt() {
      return lastTouchAt;
    },
    attach,
    detach,
    handlePointerDown,
    handleKeyDown,
  };
}

export { COARSE_POINTER_QUERY, TOUCH_REVERT_COOLDOWN_MS, GAMEPLAY_ESCAPE_CODES };