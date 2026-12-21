/**
 * clickGuard.js — Q-184: swallow the trailing synthetic `click` of the touch that opened an overlay.
 *
 * The touch strip's buttons act on `pointerdown` (so a tap feels immediate): the smart primary's
 * `interact` kinds open DialogueOverlay / NoticeBoardOverlay / the epilogue / the mine prompt, and
 * the top-row MAP / II buttons open MapOverlay / PauseOverlay. A real phone tap then finishes with
 * a compatibility `click` event at the SAME screen position — but by then the newly opened DOM card
 * sits under the finger. When the tap lands where a card button appears (e.g. the top of the TALK
 * button overlaps the new card's "Browse shop" row), that ghost click activated the button and a
 * "Talk to Vance" tap jumped straight into his shop.
 *
 * `armOpeningClickGuard()` installs a one-shot capture-phase `click` listener on `window` that
 * swallows the first click arriving after arming (then removes itself). It also watches for the
 * opening pointer's `pointerup`/`pointercancel` so a long press does not outlive the guard: the
 * fallback re-arms for a short post-release window, and a safety timer releases everything if no
 * click ever arrives (keyboard/assistive paths). DOM-safe: without a window it answers null.
 *
 * @module touch/clickGuard
 */

/** @type {(() => void)|null} the currently armed guard's release function */
let activeRelease = null;

/**
 * Arm the one-shot opening-click guard (replacing any previous one).
 *
 * @param {object} [options]
 * @param {Window|object|null} [options.win] the event target to listen on; defaults to the global
 *   `window` (omitted/undefined). Pass `null` explicitly to test the no-window path.
 * @param {number} [options.timeoutMs=4000] safety release if no pointerup/click ever arrives
 * @param {number} [options.postReleaseMs=450] grace window after the opening pointer ends for the
 *   browser's synthetic click (mobile browsers can delay it)
 * @param {(fn: () => void, ms: number) => any} [options.setTimer] timer injection for tests
 * @param {(id: any) => void} [options.clearTimer] timer injection for tests
 * @returns {(() => void)|null} the release function, or null when no event target exists
 */
export function armOpeningClickGuard({
  win = undefined,
  timeoutMs = 4000,
  postReleaseMs = 450,
  setTimer = null,
  clearTimer = null,
} = {}) {
  const target = win === undefined
    ? (typeof globalThis !== 'undefined' ? globalThis.window : null)
    : win;
  if (!target || typeof target.addEventListener !== 'function' || typeof target.removeEventListener !== 'function') {
    return null;
  }
  const setT = typeof setTimer === 'function' ? setTimer : (fn, ms) => setTimeout(fn, ms);
  const clearT = typeof clearTimer === 'function' ? clearTimer : (id) => clearTimeout(id);

  // Only one guard at a time — a second arm replaces the first.
  if (activeRelease) activeRelease();

  let timer = null;
  let ended = false;

  function release() {
    if (activeRelease !== release) return;
    activeRelease = null;
    target.removeEventListener('click', swallow, true);
    target.removeEventListener('pointerup', onPointerEnd, true);
    target.removeEventListener('pointercancel', onPointerEnd, true);
    if (timer !== null) {
      clearT(timer);
      timer = null;
    }
  }

  function swallow(event) {
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    release();
  }

  function onPointerEnd() {
    if (ended) return;
    ended = true;
    target.removeEventListener('pointerup', onPointerEnd, true);
    target.removeEventListener('pointercancel', onPointerEnd, true);
    if (timer !== null) clearT(timer);
    // The synthetic click fires right after pointerup; keep the guard for a short grace window.
    timer = setT(release, postReleaseMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  activeRelease = release;
  target.addEventListener('click', swallow, true);
  target.addEventListener('pointerup', onPointerEnd, true);
  target.addEventListener('pointercancel', onPointerEnd, true);
  timer = setT(release, timeoutMs);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return release;
}
