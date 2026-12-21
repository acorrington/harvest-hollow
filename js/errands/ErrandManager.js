/**
 * ErrandManager.js — the headless completion logic for Harvest Hollow's town errands: it runs over
 * the persisted errand bag `{ completed: [], pinnedId: null }` (the serializer's `state.errands`) and
 * the farmer's `money`/`items`, against the table in {@link ./errandDefs.js}. The shell owns only the
 * notice-board overlay and the perks the completed errands unlock.
 *
 * An errand completes once, all-or-nothing: the inputs are consumed and the rewards granted together,
 * or nothing happens. The bag is the single source of truth — `completed` is the list of finished
 * errand ids, `pinnedId` the objective the HUD's pinned line shows (the player pins one at a time).
 *
 * The perks a completion unlocks are read back with {@link hasPerk}: `roadsideLamps` seeds three
 * streetlamps (positions in the errand's `perkLights`), `lateNightKitchen` extends the Diner's
 * lock-out an hour (see {@link import('../npcs/townsfolkData.js').doorLockMinute}), and
 * `reinforcedWatch` softens the pass-out penalty ({@link faintPenalty}).
 *
 * Nothing here touches the DOM, the engine or the session; it mutates only the bag and farmer handed
 * to it.
 *
 * @module js/errands/ErrandManager
 */
import { ERRANDS } from './errandDefs.js';
import { consumeAll, hasItems, hasRoomForOutputs } from '../items/InventoryOps.js';

/**
 * A fresh errand bag — nothing done, nothing pinned. The serializer builds this on a new game and
 * the shell seeds `state.errands` with it.
 * @returns {{ completed: string[], pinnedId: string|null }}
 */
export function createErrandState() {
  return { completed: [], pinnedId: null };
}

/**
 * Is this errand already done?
 * @param {{ completed: string[] }} errands the persisted bag
 * @param {string} errandId
 * @returns {boolean}
 */
export function isComplete(errands, errandId) {
  return errands.completed.includes(errandId);
}

/**
 * Can this errand be completed right now — not already done, and every input affordable? The board's
 * button-enable gate; {@link completeErrand} re-checks both so the gate and the spend never disagree.
 * @param {{ completed: string[] }} errands the persisted bag
 * @param {string} errandId
 * @param {object} farmer the player (reads `items`)
 * @returns {boolean}
 */
export function canComplete(errands, errandId, farmer) {
  const errand = ERRANDS[errandId];
  if (errand == null || isComplete(errands, errandId)) return false;
  // The shared scan helper — the same id-count `completeErrand` spends against, so the board's
  // enable gate and the spend never disagree (round-2 nit: this used to re-implement the loop).
  return Object.entries(errand.inputs).every(([itemId, amount]) => hasItems(farmer.items, itemId, amount));
}

/**
 * Complete an errand: consume its inputs, grant its gold and items, mark it done. All-or-nothing — a
 * short inventory or an already-done errand consumes and grants nothing.
 * @param {{ completed: string[], pinnedId: string|null }} errands the persisted bag (mutated)
 * @param {string} errandId
 * @param {object} farmer the player (mutated: `money`, `items`)
 * @param {Function} makeItem `(itemId, stack) => item` — the shell's item factory
 * @returns {{ ok: boolean, reason?: string, errandId?: string, gold?: number, granted?: Array<{ itemId: string, stack: number }>, perk?: string|null }}
 */
export function completeErrand(errands, errandId, farmer, makeItem) {
  const errand = ERRANDS[errandId];
  if (errand == null) return { ok: false, reason: 'No such errand.' };
  if (isComplete(errands, errandId)) return { ok: false, reason: 'That errand is already done.' };
  if (!Object.entries(errand.inputs).every(([itemId, amount]) => hasItems(farmer.items, itemId, amount))) {
    return { ok: false, reason: 'Not enough materials.' };
  }
  // Round-2 gate, before any mutation: outputs that cannot land after the inputs are consumed
  // refuse the whole errand instead of eating materials and dropping the rewards (the shop
  // craft's gate, {@link import('../items/InventoryOps.js').hasRoomForOutputs}).
  if (!hasRoomForOutputs(farmer.items, farmer.maxItems, errand.rewards.items, errand.inputs)) {
    return { ok: false, reason: 'Your backpack is full.' };
  }
  if (!consumeAll(farmer.items, errand.inputs)) return { ok: false, reason: 'Not enough materials.' };
  const gold = errand.rewards.gold ?? 0;
  if (gold > 0) farmer.money += gold;
  const granted = [];
  for (const [itemId, stack] of Object.entries(errand.rewards.items)) {
    farmer.addItemToInventory(makeItem(itemId, stack));
    granted.push({ itemId, stack });
  }
  errands.completed.push(errandId);
  return { ok: true, errandId, gold, granted, perk: errand.perk ?? null };
}

/**
 * Is a perk active — has some completed errand unlocked it? The shell reads this to seed streetlamps,
 * extend the Diner's hours and soften the pass-out penalty.
 * @param {{ completed: string[] }} errands the persisted bag
 * @param {string} perkId the perk's id (`'roadsideLamps'`, `'lateNightKitchen'`, `'reinforcedWatch'`)
 * @returns {boolean}
 */
export function hasPerk(errands, perkId) {
  if (perkId == null) return false;
  return errands.completed.some((id) => ERRANDS[id]?.perk === perkId);
}

/**
 * The streetlamp positions the Roadside Lamps perk seeds, or an empty list when the perk is not active.
 * @param {{ completed: string[] }} errands the persisted bag
 * @returns {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export function perkLights(errands) {
  // M12 (Q-189): every completed errand that carries `perkLights` leaves its visible lamp(s) in
  // the world — Roadside Lamps' three streetlamps plus the First Light gate lantern, the Diner
  // doorway lamp and the Watchtower watch-lantern.
  if (errands == null || !Array.isArray(errands.completed)) return [];
  const lamps = [];
  const seen = new Set();
  for (const errandId of errands.completed) {
    if (seen.has(errandId)) continue; // malformed duplicate entries never duplicate lamps
    seen.add(errandId);
    const lights = ERRANDS[errandId]?.perkLights;
    if (Array.isArray(lights)) lamps.push(...lights);
  }
  return lamps;
}

/**
 * Pin an objective — the one the HUD's pinned line shows. Pinning replaces the previous pin; the id
 * must be a real errand.
 * @param {{ completed: string[], pinnedId: string|null }} errands the persisted bag (mutated)
 * @param {string|null} errandId the errand to pin, or null to unpin
 * @returns {boolean} true when the pin landed
 */
export function pinObjective(errands, errandId) {
  if (errandId == null) {
    errands.pinnedId = null;
    return true;
  }
  if (ERRANDS[errandId] == null) return false;
  errands.pinnedId = errandId;
  return true;
}

/**
 * The currently pinned objective's id, or null. The HUD reads this for its pinned line.
 * @param {{ completed: string[], pinnedId: string|null }} errands the persisted bag
 * @returns {string|null}
 */
export function pinnedObjective(errands) {
  return errands.pinnedId;
}

/**
 * The pass-out penalty at a gold total, softened by the Reinforced Watch perk. The base loses 10%
 * of gold capped at 100g plus two items; the perk halves every axis — 5% capped at 50g, one item.
 * The shell applies this through `resolveCozyFail` on both Cozy Fail State triggers (0 HP and the
 * 2:00 AM pass-out). Gold is floored at 0 before the fraction, so a non-negative bar never yields
 * a negative loss, and both branches clamp at their cap — the single source of truth for the fail
 * math (the cap lives here, never in the caller).
 * @param {{ completed: string[] }} errands the persisted bag
 * @param {number} gold the farmer's gold at the moment of passing out
 * @returns {{ gold: number, items: number }} the gold and item counts lost
 */
export function faintPenalty(errands, gold) {
  // Imported lazily-shaped to keep the module's dependency list short; the constants are frozen.
  const P = PASS_OUT_PENALTY;
  if (hasPerk(errands, 'reinforcedWatch')) {
    return {
      gold: Math.min(Math.floor(Math.max(0, gold) * P.reinforcedGoldFraction), P.reinforcedGoldCap),
      items: P.reinforcedItemLoss,
    };
  }
  return {
    gold: Math.min(Math.floor(Math.max(0, gold) * P.baseGoldFraction), P.baseGoldCap),
    items: P.baseItemLoss,
  };
}

// Imported after use above so the constant table reads as the module's own vocabulary.
import { PASS_OUT_PENALTY } from './errandDefs.js';