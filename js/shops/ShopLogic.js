/**
 * ShopLogic.js — the headless buy / sell / craft logic behind Milestone 3's NPC shops (Clara's
 * Apothecary, Gideon's Forge, Vance's Watchtower, Marge's Diner). Pure over the farmer's `money` and
 * ported `items` plus the shop table in {@link import('../npcs/townsfolkData.js').TOWNSFOLK}[id].shop,
 * so the headless suites pin every price and recipe without a DOM. The shell owns only the overlay
 * that presents it.
 *
 * Three operations, each all-or-nothing — a failed trade never leaves money or items half-spent:
 *
 *   buy    the player pays gold for one stack of an item the NPC sells. Checks the wallet and the
 *          backpack's free space first; the item lands via the farmer's own `addItemToInventory`
 *          (the merge form, which stacks onto matching stacks before taking a free slot).
 *   sell   the NPC pays gold for what the player carries. Consumes `amount` stacks (the player may
 *          sell part of a stack) and raises `farmer.money`.
 *   craft  the NPC's special — Gideon's smelting, Clara's brewing/pressing, Marge's cooking. Consumes
 *          the recipe's inputs and grants its outputs. Vance's "teach" entries consume and grant
 *          nothing; they only answer what was learned, and the shell persists the knowledge flag.
 *
 * The `makeItem` factory is injected so this module never builds items itself: the shell passes the
 * catalog's `createDebrisItem`, the tests pass a stand-in. That keeps the qualified-id space the
 * shell's concern and this module's arithmetic honest.
 *
 * Nothing here touches the DOM, the engine or the session; it mutates only the farmer it is handed.
 *
 * @module js/shops/ShopLogic
 */
import { countStacks, consumeStacks, hasItems, consumeAll, hasRoomForOutputs } from '../items/InventoryOps.js';

/**
 * Buy one stack of an item the NPC sells.
 * @param {object} farmer the buyer (mutated: `money`, `items`)
 * @param {object} shop the NPC's `shop` table (reads `shop.buy`)
 * @param {string} itemId the qualified id to buy
 * @param {Function} makeItem `(itemId, stack) => item` — the shell's item factory
 * @returns {{ ok: boolean, reason?: string, itemId?: string, price?: number }}
 */
export function buyItem(farmer, shop, itemId, makeItem) {
  const price = shop?.buy?.[itemId];
  if (price == null) return { ok: false, reason: 'That shop does not sell that.' };
  if (farmer.money < price) return { ok: false, reason: 'Not enough gold.' };
  // Room for one new stack under `addItemToInventory`' merge-then-slot posture: a full pack is fine
  // while the bought item merges into a partial stack of its own id — the flat `isFull` gate used to
  // refuse those buys (round-2 nit).
  if (!hasRoomForOutputs(farmer.items, farmer.maxItems, { [itemId]: 1 })) {
    return { ok: false, reason: 'Your backpack is full.' };
  }
  farmer.money -= price;
  farmer.addItemToInventory(makeItem(itemId, 1));
  return { ok: true, itemId, price };
}

/**
 * Sell `amount` stacks of an item the NPC buys. Consumes first (so a short inventory sells nothing),
 * then pays.
 * @param {object} farmer the seller (mutated: `money`, `items`)
 * @param {object} shop the NPC's `shop` table (reads `shop.sell`)
 * @param {string} itemId the qualified id to sell
 * @param {number} [amount=1] how many stacks to sell
 * @param {Function} [_makeItem] unused, kept for the call-shape parity with {@link buyItem}
 * @returns {{ ok: boolean, reason?: string, itemId?: string, amount?: number, gold?: number }}
 */
export function sellItem(farmer, shop, itemId, amount = 1) {
  const price = shop?.sell?.[itemId];
  if (price == null) return { ok: false, reason: 'That shop does not buy that.' };
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, reason: 'Nothing to sell.' };
  const have = countStacks(farmer.items, itemId);
  if (have < amount) return { ok: false, reason: 'You do not have that much.' };
  consumeStacks(farmer.items, itemId, amount);
  const gold = price * amount;
  farmer.money += gold;
  return { ok: true, itemId, amount, gold };
}

/**
 * Run the NPC's special recipe — smelt, brew, press, cook, or teach. Consumes the inputs and grants
 * the outputs (a "teach" entry has empty inputs/outputs and only answers `teaches`). All-or-nothing:
 * a short input consumes nothing.
 * @param {object} farmer the crafter (mutated: `items`)
 * @param {object} shop the NPC's `shop` table (reads `shop.special`)
 * @param {string} recipeId the recipe's id
 * @param {Function} makeItem `(itemId, stack) => item` — the shell's item factory
 * @returns {{ ok: boolean, reason?: string, recipeId?: string, teaches?: string, granted?: Array<{ itemId: string, stack: number }> }}
 */
export function craftSpecial(farmer, shop, recipeId, makeItem) {
  const special = shop?.special;
  if (special == null) return { ok: false, reason: 'That shop has no craft.' };
  const recipe = special.recipes.find((r) => r.id === recipeId);
  if (recipe == null) return { ok: false, reason: 'No such recipe.' };
  // A "teach" lesson consumes and grants nothing — it only unlocks knowledge.
  if (recipe.teaches != null) return { ok: true, recipeId, teaches: recipe.teaches };
  if (!Object.entries(recipe.inputs).every(([itemId, amount]) => hasItems(farmer.items, itemId, amount))) {
    return { ok: false, reason: 'Not enough materials.' };
  }
  // Round-2 gate, before any mutation: `consumeAll` frees slots only when a stack empties and
  // `addItemToInventory` answers a remainder item when there is no room — spending inputs first
  // and granting blind would silently eat materials on a full pack. This checks the whole
  // consume-then-grant posture up front and refuses without touching anything.
  if (!hasRoomForOutputs(farmer.items, farmer.maxItems, recipe.output, recipe.inputs)) {
    return { ok: false, reason: 'Your backpack is full.' };
  }
  if (!consumeAll(farmer.items, recipe.inputs)) return { ok: false, reason: 'Not enough materials.' };
  const granted = [];
  for (const [itemId, stack] of Object.entries(recipe.output)) {
    farmer.addItemToInventory(makeItem(itemId, stack));
    granted.push({ itemId, stack });
  }
  return { ok: true, recipeId, granted };
}

/**
 * The full buy list as rows for the overlay: `{ itemId, price }` per entry, in table order.
 * @param {object} shop the NPC's `shop` table
 * @returns {Array<{ itemId: string, price: number }>}
 */
export function buyRows(shop) {
  return Object.entries(shop?.buy ?? {}).map(([itemId, price]) => ({ itemId, price }));
}

/**
 * The full sell list as rows for the overlay: `{ itemId, price }` per entry, in table order.
 * @param {object} shop the NPC's `shop` table
 * @returns {Array<{ itemId: string, price: number }>}
 */
export function sellRows(shop) {
  return Object.entries(shop?.sell ?? {}).map(([itemId, price]) => ({ itemId, price }));
}

/**
 * Can the player afford every input of a recipe right now? The overlay greys out uncraftable recipes
 * with this, so the button state and the craft gate never disagree.
 * @param {object} farmer the crafter (reads `items`)
 * @param {object} shop the NPC's `shop` table
 * @param {string} recipeId
 * @returns {boolean}
 */
export function canCraft(farmer, shop, recipeId) {
  const recipe = shop?.special?.recipes?.find((r) => r.id === recipeId);
  if (recipe == null || recipe.teaches != null) return recipe != null;
  return Object.entries(recipe.inputs).every(([itemId, amount]) => hasItems(farmer.items, itemId, amount));
}