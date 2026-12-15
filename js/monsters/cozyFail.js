/**
 * cozyFail.js — the Cozy Fail State resolver (M4 Chunk 5).
 *
 * The consult's contract (Gate 1, item f): ONE headless `resolveCozyFail(state, { reason, rng })`
 * that BOTH fail triggers route through — the 0-HP collapse (`Farmer.isDowned`, set the moment
 * health floors at 0) and the 2:00 AM pass-out (the shell's clock). It is pure orchestration over
 * the passed state: it never touches the save, the screen, or the fade — the shell owns those. The
 * save is never wiped (the spec's whole point); the farmer simply wakes on the porch at 6:00 AM,
 * rescued by Vance, lighter of pocket but alive.
 *
 * What this layer does NOT do:
 *   - the wake itself. `beginSleep` owns the day rollover, the porch warp and the stamina refill;
 *     the fail wake must pass `wakeStamina: {@link FAIL_WAKE_STAMINA}` / `fromFail` past its
 *     `player.stamina = player.maxStamina` line or the 50/100 wake would be overwritten (the
 *     consult's flagged risk). This file only RETURNS the wake number — applying it is the shell's.
 *   - the gold/item math's source of truth. The counts come from `faintPenalty` (Reinforced Watch
 *     aware, both caps live there — see `errandDefs.js`), never re-derived here.
 *   - the `pendingFail` guard. The shell holds that flag (it is runtime-only state, like `drift`);
 *     this function assumes the caller has already checked it, so a double call would double the
 *     penalty. The guard is the shell's job (game.js `triggerCozyFail`).
 *
 * The item-loss rule (pinned as `Q-159` in `docs/quirks.md`): the loss takes up to `items` random
 * CARRIED items — never the starter gear. Slots `0 .. toolSlotCount-1` are the six `TOOL_ORDER`
 * slots (Hoe / WateringCan / seeds / Pickaxe / Axe / the sword), so they are skipped by index; and
 * a `toolType != null` item is never losable wherever it sits (belt-and-braces against a stray
 * tool). `toolSlotCount` is a parameter, not an import: this headless module must not reach into
 * `games/harvest-hollow/constants.js`, so the shell passes `TOOL_ORDER.length` and the tests pass
 * the same. The default (0) degrades to "every non-tool item is losable", which is the honest
 * headless floor.
 *
 * @module js/monsters/cozyFail.js
 */

import { faintPenalty } from '../errands/ErrandManager.js';

/**
 * The stamina the farmer wakes with after a fail — the spec's 50/100. A plain constant the shell
 * feeds into `beginSleep({ wakeStamina })`; health is NOT here because the rescue heal (full
 * `maxHealth`) is applied by {@link resolveCozyFail} itself, while stamina is the wake's to set.
 * @type {number}
 */
export const FAIL_WAKE_STAMINA = 50;

/**
 * Resolves the Cozy Fail State: applies the penalty, heals the farmer, and returns the wake
 * summary the shell feeds into its sleep transition. Mutates `state.farmer` in place (gold, items,
 * health, `isDowned`) — it is the single place both fail triggers land.
 *
 * Order of operations, and why:
 *   1. `faintPenalty(errands, farmer.money)` — the canonical counts (base 10%/100g/2 items, or the
 *      Reinforced Watch 5%/50g/1 item). Read BEFORE the wallet moves, so the fraction is taken on
 *      the gold the farmer actually had at the moment of passing out.
 *   2. Deduct the gold through the `money` setter. A loss never raises `totalMoneyEarned` (the
 *      setter only bumps it on a raise, Farmer.js L2615-2617), and the penalty is always <= the
 *      balance (a fraction <= 0.10 of a non-negative number, then capped), so the clamp at 0 is
 *      belt-and-braces, never a real floor-out.
 *   3. Remove up to `items` random carried items (the rule above), each through `Inventory.remove`
 *      so the backing list stays a clean slot array. Fewer are lost than asked when the pack holds
 *      fewer losable items — the loss never reaches into the tool slots to make up the difference.
 *   4. The rescue heal: `health = maxHealth` and `isDowned = false`. Stamina is deliberately NOT
 *      touched here — the wake owns it (step: the shell passes `wakeStamina` past the refill).
 *
 * @param {{ farmer: object, errands: { completed: string[] } }} state the farmer to penalise and
 *   the persisted errand bag (its `reinforcedWatch` perk softens the loss). A duck-typed farmer
 *   works as well as a real `Farmer` — only `money`, `items`, `health`, `maxHealth` and `isDowned`
 *   are read or written.
 * @param {object} opts
 * @param {'downed'|'passOut'} opts.reason which trigger fired — echoed back for the shell's toast.
 * @param {object} opts.rng the seeded RNG (`Farmer.game1Random`) the item picks ride; `Next(n)`
 *   answers `[0, n)`, so each pick is a uniform slot choice.
 * @param {number} [opts.toolSlotCount=0] how many leading slots are starter gear (the shell passes
 *   `TOOL_ORDER.length`, i.e. 6). Those slots are never losable.
 * @returns {{
 *   reason: 'downed'|'passOut',
 *   goldLost: number,
 *   itemsLost: object[],
 *   wakeStamina: number,
 *   fromFail: true,
 * }} the summary the shell feeds into `beginSleep({ wakeStamina, fromFail })`.
 */
export function resolveCozyFail(state, opts) {
  const { farmer, errands } = state;
  const { reason, rng, toolSlotCount = 0 } = opts;

  // 1. The canonical counts — Reinforced Watch aware, both caps live in faintPenalty.
  const penalty = faintPenalty(errands, farmer.money);

  // 2. Deduct the gold. The setter throws on a non-local farmer; the player is local, and a
  //    duck-typed test farmer has no guard, so this is safe on both shapes.
  farmer.money = Math.max(0, farmer.money - penalty.gold);

  // 3. Remove up to `penalty.items` random carried items (starter gear and tools never eligible).
  const itemsLost = removeRandomCarriedItems(farmer.items, penalty.items, rng, toolSlotCount);

  // 4. The rescue heal. Health is this function's; stamina is the wake's (see the module doc).
  farmer.health = farmer.maxHealth;
  farmer.isDowned = false;

  return {
    reason,
    goldLost: penalty.gold,
    itemsLost,
    wakeStamina: FAIL_WAKE_STAMINA,
    fromFail: true,
  };
}

/**
 * Removes up to `count` random CARRIED items from an {@link Inventory}, in place. A carried item is
 * one in a slot at or past `toolSlotCount` that is not a `Tool` (`toolType == null`) — the six
 * starter-gear slots are skipped by index and any tool is skipped by duck-type, so the Hoe, the
 * can, the seeds, the pickaxe, the axe and the sword all survive the fail. Candidates are
 * re-collected after every removal (a removal nulls the slot IN PLACE — the grid never splices or
 * shrinks, so slot indices stay stable), so the picks stay uniform and no index goes stale. Stops
 * early when the pack runs out of losable items — the loss never reaches into the tool slots to
 * make up the count.
 *
 * @param {object|null} inventory the farmer's `Inventory` (null-safe: a missing pack loses nothing).
 * @param {number} count how many items the penalty asks for.
 * @param {object} rng the seeded RNG; `Next(n)` answers `[0, n)`.
 * @param {number} toolSlotCount the leading starter-gear slots to skip (the shell passes 6).
 * @returns {object[]} the items actually removed (possibly fewer than `count`).
 */
function removeRandomCarriedItems(inventory, count, rng, toolSlotCount) {
  const removed = [];
  if (inventory == null || !(count > 0)) return removed;
  for (let k = 0; k < count; k++) {
    const candidates = [];
    const items = inventory.items;
    for (let i = toolSlotCount; i < items.length; i++) {
      const item = items[i];
      if (item != null && item.toolType == null) candidates.push(i);
    }
    if (candidates.length === 0) break; // the pack is gear-only — the loss stops, never eats tools
    const at = candidates[rng.Next(candidates.length)];
    const item = items[at];
    // Null the slot IN PLACE, never `inventory.remove(item)`: the Inventory's remove splices the
    // grid (Inventory.js L127), shrinking the 26-slot pack and shifting every later slot — the
    // re-collected candidate indices would go stale mid-loop. In-place nulling keeps the grid
    // length and slot indices stable; the scan above reads only non-null items, so the picks
    // stay uniform either way.
    items[at] = null;
    removed.push(item);
  }
  return removed;
}