/**
 * mineElevator.js — Milestone-4 Chunk 4: the mine elevator's permanent checkpoints, headless.
 *
 * The M4 spec replaces the source's every-multiple-of-5 floor list with **three permanent
 * checkpoints** — floors 5, 10 and 15 — reachable from the Mine Lobby's elevator panel once the
 * farmer has reached the floor. The demo's mine tops out at floor 15 (the Finale Chamber; the
 * host's fall clamp caps shaft falls there), so the checkpoint list is exactly
 * `[5, 10, 15]` (consult item (g)).
 *
 * The unlock rule is one monotone read: a checkpoint is unlocked when
 * `state.deepestMineLevel >= checkpoint`. `deepestMineLevel` only ever grows within a run
 * (`commands.js` `enterMineLevel`, MineShaft.cs L3431's `Math.max`), and M4 pins that it is
 * **never reset** by the Cozy Fail State (Chunk 5) or by `ADVANCE_DAY` — the elevator is the
 * player's permanent progress, and a knocked-out farmer keeps every floor they reached.
 *
 * Everything here is headless: no DOM, no session. The host's Mine lobby overlay
 * (`games/harvest-hollow/render/MinePromptOverlay.js`) renders the list and dispatches the
 * confirmation; the list itself is this pure function, pinned by the headless suites.
 *
 * @module locations/mineElevator
 */

/**
 * The permanent checkpoints, ascending and frozen. Floor 15 is the Finale Chamber — its elevator
 * is the run's reward, and the chamber template carries no `E` tile, so the arrival warp lands
 * under the ladder there (commands.js `enterMineLevel`, M4 Chunk 4 decision (e)).
 * @type {ReadonlyArray<number>}
 */
export const ELEVATOR_CHECKPOINTS = Object.freeze([5, 10, 15]);

/**
 * The checkpoints the session has unlocked — every checkpoint at or below the deepest level
 * reached. Ascending, and a fresh list every call (the overlay may render it directly).
 *
 * `state` is the session's bag; only `deepestMineLevel` is read, and a missing/NaN value answers
 * the empty list (the same floor the pre-checkpoint menu answered below floor 5 —
 * GameLocation.cs L9806-9815's gate).
 *
 * @param {object|null|undefined} state the session state — read for `deepestMineLevel`
 * @returns {number[]} the unlocked checkpoints, ascending
 */
export function getUnlockedElevatorFloors(state) {
  const deepest = Number.isFinite(state?.deepestMineLevel) ? state.deepestMineLevel : 0;
  return ELEVATOR_CHECKPOINTS.filter((checkpoint) => checkpoint <= deepest);
}