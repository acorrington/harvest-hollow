/**
 * autosaveGuard.js — Q-179: the pure gate for the mobile session-resilience auto-save flush.
 *
 * The shell flushes the live run into the same `'auto'` slot the sleep write uses when the tab is
 * hidden or torn down (app switch, screen lock, swipe-away), so a phone player does not lose an
 * unsaved day. Writing that slot mid-day is only safe in a genuinely live, established run, so
 * every refusal lives here and is pinned by a headless test:
 *
 *   - never off the live play screen (title / intro / epilogue);
 *   - never during a sleep fade, a location warp fade, or the epilogue card;
 *   - never while the farmer is downed (`health <= 0`) or past the pass-out minute before the
 *     sleep path latches — those states belong to the Cozy Fail / sleep writers, not a hide flush;
 *   - never on an un-established fresh run: a mistaken New Game followed by an app switch must not
 *     clobber a multi-day `'auto'` save before the player has done anything (opened the porch
 *     chest, advanced a beat, or rolled a day).
 *
 * DOM-free and headless-testable.
 *
 * @module world/autosaveGuard
 */

/**
 * @param {object} [state]
 * @param {string} [state.screen='title'] the shell's `state.screen`
 * @param {boolean} [state.sleeping=false] the sleep rollover is in flight
 * @param {number} [state.fadeTarget=0] the warp/sleep fade target (0 = clear)
 * @param {boolean} [state.epilogueOpen=false] the Highway Exit epilogue card is up
 * @param {object|null} [state.progression=null] the live `session.state.progression` bag
 * @param {number} [state.daysPlayed=1] `session.state.daysPlayed` (1-based; > 1 = a day rolled)
 * @param {number} [state.health=1] the farmer's current health
 * @param {number} [state.clock=0] `world.clock` (absolute minute-of-day)
 * @param {number} [state.dayEndMinute=Infinity] the day's pass-out minute
 * @returns {boolean} true when a hide/pagehide flush may write the `'auto'` slot
 */
export function shouldFlushAutoSave({
  screen = 'title',
  sleeping = false,
  fadeTarget = 0,
  epilogueOpen = false,
  progression = null,
  daysPlayed = 1,
  health = 1,
  clock = 0,
  dayEndMinute = Infinity,
} = {}) {
  if (screen !== 'playing') return false;
  if (sleeping === true || fadeTarget !== 0 || epilogueOpen === true) return false;
  if (!(Number(health) > 0)) return false;
  if (Number(clock) >= Number(dayEndMinute)) return false;
  const p = progression ?? {};
  const established = (p.beatIndex ?? 0) > 0
    || p.day1IntroDone === true
    || p.starterChestClaimed === true
    || (Number.isFinite(daysPlayed) && daysPlayed > 1);
  return established;
}
