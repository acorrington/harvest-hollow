/**
 * hollowProgression.js — Milestone 5's Day-1 beat spine and the win/endless transition, as one pure
 * headless module: the beat table, the beat cursor, the objective-precedence answer, the epilogue
 * choice, and the run summary. No DOM, no engine, no session — the shell owns every trigger (an
 * NPC talk, a chest claim, the curfew bell) and calls into these functions; nothing here reads a
 * clock, a location or an inventory.
 *
 * The four Day-1 beats (the spec's own):
 *
 *   beat1  6:00 AM   the SE Crash Site - the fallen tree, Vance's greeting, the Personal
 *                    Lantern + Homestead key hand-off. Completed by the shell when Vance is met
 *                    AND the fallen tree has been inspected.
 *   beat2  ~7:00 AM  the fog rolls in and sends the player to the Homestead west edge - the porch chest
 *                    (starter tools + seeds) and the rusted Beacon #1 recipe read. Completed by
 *                    the shell when the starter chest is claimed.
 *   beat3  ~11:00 AM the Crossroads midday — Clara (free oil + the pressing explainer), Gideon
 *                    (smelting + the Mine pointer), Marge (the First Light errand). Completed by
 *                    the shell when all three townsfolk have been met.
 *   beat4  6:00 PM   the curfew bell — doors lock, nightfall at 7:30; sleep or watch the first
 *                    night. Completed by the shell when the clock crosses CURFEW_MINUTE on Day 1.
 *
 * The cursor `beatIndex` runs 0..4: 0-3 name the active beat, 4 means "every beat is done".
 * `day1IntroDone` is set at the END of day 1 — sleep OR the 2:00 AM pass-out both close the
 * onboarding — and is the flag every later day checks to leave the tutorial behind. It is
 * deliberately independent of `starterChestClaimed`: passing out before the chest still closes
 * day 1, and the chest stays unclaimed for the morning after.
 *
 * The win/endless pair is the epilogue's two choices, and the load invariant is one-directional:
 * `endlessMode === true` implies `gameWon === true` (you cannot be in endless mode without having
 * driven out first). "Drive Out" is NON-destructive — it sets `gameWon`, auto-saves, and the
 * credits card offers Stay (which flips `endlessMode`) or Return to Title; loading a `gameWon`
 * save resumes in endless mode, never a replay of the ending.
 *
 * Q-4 discipline: story beats NEVER write `errands.pinnedId` — the objective answer below keeps
 * the two channels separate (the shell reads the objective for the HUD line, and only the notice
 * board pins an errand).
 *
 * The content choices (beat timings, the summary's wording, the melt/approach distances that the
 * night-1 rail shares with `js/monsters/nightSpawnPlan.js`) are demo content pinned in
 * `references/quirks.md` (Q-163 band).
 *
 * @module js/progression/hollowProgression
 */

import { BEACON_RECIPES } from '../lighting/beacons.js';
// M16 (Q-194): the echo-cycle counter rides the progression bag; the credits summary names it.
import { echoCycle } from './valleyRemembers.js';
import {
  ITEM_WOOD,
  ITEM_COPPER_BAR,
  ITEM_LANTERN_OIL,
  ITEM_IRON_BAR,
  ITEM_MOON_BLOOM,
  ITEM_SHADOW_DUST,
  ITEM_GOLD_BAR,
  ITEM_AMBER_OIL,
} from '../npcs/townsfolkData.js';

/** The beat table, in order. `beatIndex` 0-3 indexes this; 4 means the intro is over.
 * @type {ReadonlyArray<{ id: string, objective: string }>} */
export const BEATS = Object.freeze([
  Object.freeze({
    id: 'beat1',
    objective: 'The highway is down. Find Vance at the Crash Site - past the fallen tree.',
  }),
  Object.freeze({
    id: 'beat2',
    objective: 'The fog is rolling in. Head to the Homestead and open the porch chest for your tools.',
  }),
  Object.freeze({
    id: 'beat3',
    objective: 'Meet the Crossroads: Clara at the Apothecary, Gideon at the Forge, Marge at the Diner.',
  }),
  Object.freeze({
    id: 'beat4',
    objective: 'The 6:00 bell locks the doors. Be inside — or be ready — for your first night.',
  }),
]);

/** The cursor value meaning "every Day-1 beat is complete". */
export const BEATS_DONE = BEATS.length;

/**
 * A fresh progression bag for a new run: day 1's onboarding live at beat 0, nothing claimed,
 * nothing won. Every field is persisted by serializer v5 (see the shell's `ruleset/serializer.js`).
 * @returns {{
 *   day1IntroDone: boolean, beatIndex: number, starterChestClaimed: boolean,
 *   gameWon: boolean, endlessMode: boolean, mineGuardiansCleared: boolean, foragedToday: string[]
 * }}
 */
export function createProgressionState() {
  return {
    day1IntroDone: false,
    beatIndex: 0,
    starterChestClaimed: false,
    gameWon: false,
    endlessMode: false,
    mineGuardiansCleared: false,
    // The day's forage marks (`moonBloom` / `ghostCap`), the anti-exploit half of the night-
    // harvest gate (Q-2): a same-night warp-respawn in a rebuilt Deep Woods must not re-harvest.
    // Cleared by the shell on ADVANCE_DAY; serializer v5 round-trips it.
    foragedToday: [],
  };
}

/**
 * The migration answer for a save that predates Milestone 5 (a v4 payload, or any payload without
 * the `progression` key): the tutorial is CLOSED, every beat is done, the chest counts as claimed.
 * Q-5 discipline — an old save must never be hijacked back into the Day-1 onboarding: a legacy
 * load resumes mid-game with `beatIndex` at {@link BEATS_DONE} and `day1IntroDone` true.
 * @returns {object} a progression bag matching {@link createProgressionState}'s shape
 */
export function legacyProgressionState() {
  return {
    ...createProgressionState(),
    day1IntroDone: true,
    beatIndex: BEATS_DONE,
    starterChestClaimed: true,
  };
}

/**
 * Advance the beat cursor one step, clamped at {@link BEATS_DONE}. Pure cursor math — the shell
 * owns the trigger (the event/location checks) and calls this when a beat's completion fires.
 * @param {{ beatIndex: number }} progression the live bag (mutated)
 * @returns {number} the new cursor value
 */
export function advanceBeat(progression) {
  progression.beatIndex = Math.min((progression.beatIndex ?? 0) + 1, BEATS_DONE);
  return progression.beatIndex;
}

/**
 * Is day 1's onboarding still live? True only while the intro has not closed AND the run is on
 * its first day — the same pair the night-spawn plan reads for its night-1 rail, so the two can
 * never disagree about "which night is this".
 * @param {object} progression
 * @param {number} [daysPlayed=1] the 1-based day counter
 * @returns {boolean}
 */
export function day1Active(progression, daysPlayed = 1) {
  return progression.day1IntroDone !== true && daysPlayed <= 1;
}

/**
 * The beat currently on deck, or `null` when the intro is done. Beats complete in order — the
 * cursor never skips — so the active beat is exactly `BEATS[beatIndex]`.
 * @param {object} progression
 * @param {number} [daysPlayed=1]
 * @returns {{ id: string, objective: string }|null}
 */
export function activeBeat(progression, daysPlayed = 1) {
  if (!day1Active(progression, daysPlayed)) return null;
  return BEATS[Math.min(progression.beatIndex ?? 0, BEATS.length - 1)] ?? null;
}

/**
 * Close day 1: the shell calls this on BOTH exits — the sleep (`ADVANCE_DAY`) and the 2:00 AM
 * pass-out — so the tutorial ends the moment the first night ends. Idempotent.
 * @param {object} progression the live bag (mutated)
 */
export function endDay1(progression) {
  progression.day1IntroDone = true;
}

/**
 * Claim the porch starter chest (beat 2's completion). Idempotent — a second open is a no-op the
 * shell reads to skip the loot grant.
 * @param {object} progression the live bag (mutated)
 * @returns {boolean} true when this call was the claim (false when it was already claimed)
 */
export function claimStarterChest(progression) {
  if (progression.starterChestClaimed === true) return false;
  progression.starterChestClaimed = true;
  return true;
}

/**
 * The HUD's single objective line, by precedence (the consult's order, Q-4): the WIN objective
 * (`beacons.mine` lit but the game not yet won — "Meet Vance at the Highway Exit"), then the
 * epilogue pair (won and stayed / won and left), then the live day-1 beat, then the pinned errand,
 * then a resting hint. Story beats and errands stay SEPARATE — this answers what the HUD says;
 * only the notice board ever writes `errands.pinnedId`.
 *
 * The win branch is keyed on `beacons.mine && !gameWon`, NOT on `gameWon`: Beacon #3's relight is
 * what opens the highway, and the epilogue's Drive Out choice is the only writer of `gameWon` —
 * so between the brazier and the credits card the win line must already be on the HUD.
 * @param {object} progression
 * @param {object} [options]
 * @param {number} [options.daysPlayed=1]
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} [options.beacons] the live beacon bag
 * @param {{ completed: string[], pinnedId: string|null }} [options.errands] the live errand bag
 * @param {string} [options.hint] the resting-line fallback (the shell's default when nothing pins)
 * @returns {{ source: 'win'|'epilogue'|'beat'|'errand'|'hint', id: string, text: string }}
 */
export function objective(progression, { daysPlayed = 1, beacons = null, errands = null, hint = '' } = {}) {
  if (beacons?.mine === true && progression.gameWon !== true) {
    return { source: 'win', id: 'win', text: 'Meet Vance at the Highway Exit.' };
  }
  if (progression.gameWon === true) {
    return {
      source: 'epilogue',
      id: progression.endlessMode === true ? 'endless' : 'drive-out',
      text: progression.endlessMode === true
        ? 'The hollow is yours. Stay as long as you like.'
        : 'Meet Vance at the Highway Exit.',
    };
  }
  const beat = activeBeat(progression, daysPlayed);
  if (beat != null) return { source: 'beat', id: beat.id, text: beat.objective };
  if (errands != null && typeof errands.pinnedId === 'string') {
    return { source: 'errand', id: errands.pinnedId, text: `Errand: ${errands.pinnedId}` };
  }
  return { source: 'hint', id: 'hint', text: hint };
}

/** Display names for the beacon-recipe items the leads read out (no shell catalog in js/). */
const LEAD_ITEM_LABELS = Object.freeze({
  [ITEM_WOOD]: 'Wood',
  [ITEM_COPPER_BAR]: 'Copper Bars',
  [ITEM_LANTERN_OIL]: 'Lantern Oil',
  [ITEM_IRON_BAR]: 'Iron Bars',
  [ITEM_MOON_BLOOM]: 'Moon-Blooms',
  [ITEM_SHADOW_DUST]: 'Shadow Dust',
  [ITEM_GOLD_BAR]: 'Gold Bars',
  [ITEM_AMBER_OIL]: 'Amber Oil',
});

/** One beacon's recipe as "20 Wood, 5 Copper Bars" — built from BEACON_RECIPES, never duplicated. */
function leadNeed(id) {
  return Object.entries(BEACON_RECIPES[id].inputs).map(([qid, n]) => `${n} ${LEAD_ITEM_LABELS[qid] ?? qid}`).join(', ');
}

/** The three post-tutorial leads, one per unlit beacon, in beacon order. */
export const BEACON_LEADS = Object.freeze({
  homestead: `Beacon #1 at the Homestead: ${leadNeed('homestead')}.`,
  woods: `Beacon #2 in the Deep Woods glade: ${leadNeed('woods')}.`,
  mine: `Beacon #3 on Mine floor 15: ${leadNeed('mine')}.`,
});

/**
 * Milestone 9: the next concrete lead for Days 2-5, once Day 1's beat ladder is over. Returns the
 * first unlit beacon's recipe line (built from BEACON_RECIPES so the numbers can never drift), or
 * null while the Day-1 beats are still on deck, after the win, or when all three beacons are lit.
 * The shell feeds this as the HUD `hint` and as the morning wake toast, so the player always has a
 * clear next step after the tutorial ends.
 * @param {{ progression?: object, beacons?: { homestead?: boolean, woods?: boolean, mine?: boolean }|null, daysPlayed?: number }} [state]
 * @returns {string|null}
 */
export function nextLead({ progression, beacons, daysPlayed = 1 } = {}) {
  if (progression == null || beacons == null) return null;
  if (progression.gameWon === true) return null;
  if (activeBeat(progression, daysPlayed) != null) return null; // the beats own Days 1's HUD line
  if (beacons.homestead !== true) return BEACON_LEADS.homestead;
  if (beacons.woods !== true) return BEACON_LEADS.woods;
  if (beacons.mine !== true) return BEACON_LEADS.mine;
  return null;
}

/**
 * The epilogue's choice, applied: `'driveOut'` wins the game (non-destructive — `gameWon` only,
 * the credits card then offers the stay); `'stay'` flips into endless mode ON TOP of the win, so
 * the load invariant (`endlessMode` implies `gameWon`) holds by construction. Anything else is
 * a no-op.
 * @param {object} progression the live bag (mutated)
 * @param {string} choice `'driveOut'` or `'stay'`
 * @returns {boolean} true when the choice landed
 */
export function chooseEpilogue(progression, choice) {
  if (choice === 'driveOut') {
    progression.gameWon = true;
    // M11 review fix: Drive Out is the default ending — clear any runtime Long Watch marker so a
    // later summary never inherits it.
    delete progression.ending;
    return true;
  }
  if (choice === 'stay') {
    progression.gameWon = true;
    progression.endlessMode = true;
    return true;
  }
  // M11 (Q-188): the alternative ending — Vance drives out, the farmer takes the watch. Endless
  // play continues like Stay, with the runtime-only `ending: 'watch'` marker for the credits card
  // (not persisted: a reloaded watch save simply reads as Endless — no save-format change).
  if (choice === 'takeWatch') {
    progression.gameWon = true;
    progression.endlessMode = true;
    progression.ending = 'watch';
    return true;
  }
  return false;
}

/**
 * The credits/summary card's lines, built over PERSISTED metrics only — the shell passes what the
 * save already knows (days, gold, beacons) and this formats them. Deterministic: the same inputs
 * always render the same card, and nothing here reads a live runtime value that a reload would
 * lose.
 * @param {object} progression
 * @param {object} metrics
 * @param {number} [metrics.daysPlayed=1]
 * @param {number} [metrics.money=0]
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} [metrics.beacons]
 * @returns {{ title: string, lines: string[] }}
 */
export function buildRunSummary(progression, { daysPlayed = 1, money = 0, beacons = null } = {}) {
  const lit = beacons == null ? 0 : (beacons.homestead ? 1 : 0) + (beacons.woods ? 1 : 0) + (beacons.mine ? 1 : 0);
  const watch = progression.ending === 'watch';
  const cycle = echoCycle(progression);
  return {
    title: watch
      ? 'Harvest Hollow — The Long Watch'
      : progression.endlessMode === true ? 'Harvest Hollow — Endless' : 'Harvest Hollow — The Drive Out',
    lines: [
      `Days in the hollow: ${daysPlayed}`,
      `Gold earned: ${Math.max(0, Math.floor(money))}`,
      `Beacons relit: ${lit} of 3`,
      watch
        ? 'The road is open. Vance drove out at dawn; you kept the watch.'
        : progression.endlessMode === true
          ? 'The road is open. You stayed anyway.'
          : 'The road is open. Vance drove you out at dawn.',
      // M16 (Q-194): echo cycles name themselves on the credits card (omitted on an ordinary run
      // so the pre-M16 title/lines stay byte-identical).
      ...(cycle > 0 ? [`Echoes carried: Echo Cycle ${cycle}`] : []),
    ],
  };
}