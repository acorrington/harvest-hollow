/**
 * NpcRoutine.js — the three-state daily routine machine for Harvest Hollow's townsfolk: a pure
 * derivation of "where is this NPC and what state are they in" from the single stored clock minute,
 * with no state of its own. The headless suites walk the whole day minute by minute against it.
 *
 * The three states and their boundaries live in {@link ROUTINE_STATES} (`townsfolkData.js`):
 *
 *   work    6:00 AM – 12:00 PM   at the NPC's place of work
 *   errand  12:00 PM – 6:00 PM   out and about at the Crossroads
 *   indoor  6:00 PM – 2:00 AM    back inside, locked in at the curfew bell
 *
 * The boundaries are half-open `[start, end)` so a minute lands in exactly one state, and the last
 * state's `end` (minute 1560, pass-out) is exclusive — at pass-out the day rolls over and the clock
 * resets to dawn, so the machine never has to answer "what state is 26:00 in".
 *
 * The anchor is a fixed tile per state (Q5 — no pathfinding in Milestone 3): when the minute crosses
 * a boundary the NPC simply appears at the next state's anchor. The shell reads {@link routineAt} and
 * parks the {@link NpcActor} there; nothing walks.
 *
 * Nothing here touches the DOM, the engine or the session.
 *
 * @module js/npcs/NpcRoutine
 */
import { ROUTINE_STATES, INDOOR_START_MINUTE, DAY_END_MINUTE } from './townsfolkData.js';

/**
 * The routine state id at a minute — `'work'`, `'errand'` or `'indoor'`.
 *
 * The windows are half-open `[start, end)`: minute 720 (noon) is already `errand`, minute 1080 (the
 * bell) is already `indoor`. A minute before dawn or after pass-out (the clock only ever stores
 * 360..1560, but the machine stays honest if handed one) answers `'indoor'` — the safest default,
 * the state a townsfolk is in when the world is dark and doors are locked.
 *
 * @param {number} minute the absolute minute (360..1560)
 * @returns {'work'|'errand'|'indoor'} the state id
 */
export function routineStateAt(minute) {
  for (const state of ROUTINE_STATES) {
    if (minute >= state.start && minute < state.end) return state.id;
  }
  return 'indoor';
}

/**
 * The full routine answer at a minute: the state id plus the anchor (location + tile) the NPC holds
 * in that state. This is the one call the shell makes per frame per NPC.
 *
 * @param {object} npc a {@link import('./townsfolkData.js').TOWNSFOLK} entry (reads `npc.routine`)
 * @param {number} minute the absolute minute
 * @returns {{ state: 'work'|'errand'|'indoor', location: string, tile: { x: number, y: number } }}
 *   where the NPC is — `location` the location key, `tile` the fixed anchor tile in it
 */
export function routineAt(npc, minute) {
  const state = routineStateAt(minute);
  const anchor = npc.routine[state];
  return { state, location: anchor.location, tile: { x: anchor.tile.x, y: anchor.tile.y } };
}

/**
 * Is the NPC indoors (and therefore unreachable through their door) at a minute? True from the
 * curfew bell onward — the same instant the town doors lock — which is what the shell checks before
 * it offers a Talk action instead of a Locked-Door Knock.
 *
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isIndoor(minute) {
  return minute >= INDOOR_START_MINUTE;
}

/**
 * The minute the day's routine resets — pass-out, minute 1560. The shell's day-rollover handler reads
 * this to know when the clock wraps back to dawn (360) and every NPC returns to their work anchor.
 * @type {number}
 */
export const ROUTINE_RESET_MINUTE = DAY_END_MINUTE;