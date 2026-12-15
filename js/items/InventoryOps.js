/**
 * InventoryOps.js — the headless scan helpers the Milestone-3 shops, errands and hotbar use over the
 * ported {@link import('../objects/Inventory.js').Inventory}. Every id query is a scan of `items`
 * (the ported `Inventory`'s header documents that the unported id-index is answerable this way), so
 * these are the same idioms the shell's `ShopOverlay.js` uses — gathered here so the headless
 * `js/npcs/`, `js/shops/` and `js/errands/` modules can share one set instead of each re-deriving
 * the loop.
 *
 * The two exhaustion signals these rely on are the ported `Item`'s own: `consumeStack(n)` answers
 * `null` at exhaustion (Item.cs L658-670, the only slot-clearer), and `stack` is the live count. A
 * slot is "this item" when its `qualifiedItemId` matches — the same comparison `countStacks` makes.
 *
 * Nothing here touches the DOM, the engine or the session; it mutates only the inventory it is handed.
 *
 * @module js/items/InventoryOps
 */

/**
 * How many of an item id the inventory carries, summed across stacks — the scan form of the
 * unported `Inventory.CountId`.
 * @param {object} inventory a ported `Inventory` (reads `.items`)
 * @param {string} qualifiedItemId
 * @returns {number} the total stack count (0 when the inventory is missing or the id is absent)
 */
export function countStacks(inventory, qualifiedItemId) {
  if (!inventory || !Array.isArray(inventory.items)) return 0;
  let total = 0;
  for (const item of inventory.items) {
    if (item != null && item.qualifiedItemId === qualifiedItemId) total += item.stack;
  }
  return total;
}

/**
 * Does the inventory carry at least `amount` of an item id? The affordability gate every shop and
 * errand runs before it spends anything.
 * @param {object} inventory a ported `Inventory`
 * @param {string} qualifiedItemId
 * @param {number} amount
 * @returns {boolean}
 */
export function hasItems(inventory, qualifiedItemId, amount) {
  return countStacks(inventory, qualifiedItemId) >= amount;
}

/**
 * Consume up to `amount` of an item id, stack by stack, in the ported `consumeStack` idiom
 * (CraftingRecipe.js L540: `items[i] = items[i].consumeStack(toRemove)` — `null` at exhaustion).
 * @param {object} inventory a ported `Inventory`
 * @param {string} qualifiedItemId
 * @param {number} amount
 * @returns {number} the amount actually consumed (short when the inventory ran dry)
 */
export function consumeStacks(inventory, qualifiedItemId, amount) {
  if (!inventory || !Array.isArray(inventory.items)) return 0;
  let left = amount;
  for (let i = 0; i < inventory.items.length && left > 0; i++) {
    const item = inventory.items[i];
    if (item == null || item.qualifiedItemId !== qualifiedItemId) continue;
    const take = Math.min(item.stack, left);
    inventory.items[i] = item.consumeStack(take); // null clears the slot at exhaustion
    left -= take;
  }
  return amount - left;
}

/**
 * Consume every input of a recipe/errand, all-or-nothing: answers `false` and consumes nothing when
 * any single input is short, so a failed craft never leaves the inventory half-spent.
 * @param {object} inventory a ported `Inventory`
 * @param {Readonly<Record<string, number>>} inputs item id -> count required
 * @returns {boolean} true when every input was affordable (and has now been consumed)
 */
export function consumeAll(inventory, inputs) {
  for (const [itemId, amount] of Object.entries(inputs)) {
    if (!hasItems(inventory, itemId, amount)) return false;
  }
  for (const [itemId, amount] of Object.entries(inputs)) {
    consumeStacks(inventory, itemId, amount);
  }
  return true;
}

/**
 * The first `null` slot in the inventory, or -1 when it is full. The hotbar's "place a bought item"
 * and the backpack's fill both read this.
 * @param {object} inventory a ported `Inventory`
 * @param {number} [from=0] the slot to start scanning at
 * @returns {number} the first empty slot index, or -1
 */
export function firstFreeSlot(inventory, from = 0) {
  if (!inventory || !Array.isArray(inventory.items)) return -1;
  for (let i = from; i < inventory.items.length; i++) {
    if (inventory.items[i] == null) return i;
  }
  return -1;
}

/**
 * Is the inventory full — no `null` slot left within `maxItems`? The grant gate that answers
 * "your backpack is full" instead of silently dropping a reward.
 * @param {object} inventory a ported `Inventory`
 * @param {number} maxItems the slot count (`Farmer.maxItems`)
 * @returns {boolean}
 */
export function isFull(inventory, maxItems) {
  if (!inventory || !Array.isArray(inventory.items)) return true;
  for (let i = 0; i < maxItems && i < inventory.items.length; i++) {
    if (inventory.items[i] == null) return false;
  }
  return true;
}

/**
 * Will every output land AFTER `inputs` are consumed? The round-2 room gate behind the shop's
 * craft and the errand rewards: `consumeAll` frees slots only when a stack empties, and
 * `addItemToInventory` answers the remainder item when there is no room — so spending inputs
 * first and granting blind would silently eat materials on a full pack. This simulates both
 * sides instead:
 *
 *   1. the consumption — walking the slots front-to-back exactly as `consumeStacks` does, so a
 *      stack that empties frees its slot and the leftover of a partially-spent stack survives;
 *   2. the grant — the same merge-then-free-slot posture `addItemToInventory` takes: an output
 *      merges into a surviving stack of its own id with room for the whole stack (`maximumStackSize`
 *      is the cap; demo debris stacks cap at 999), else it takes a freed or free slot.
 *
 * Pure: reads the inventory, mutates nothing. Slots held by tools (no `stack`, no `qualifiedItemId`)
 * are inert occupancy — neither free nor consumable nor a merge survivor.
 * @param {object} inventory a ported `Inventory` (reads `.items`)
 * @param {number} maxItems the slot count (`Farmer.maxItems`)
 * @param {Readonly<Record<string, number>>} outputs item id -> stack count to land
 * @param {Readonly<Record<string, number>>} [inputs] item id -> count the grant will free room for
 * @returns {boolean} true when every output merges or finds a slot after the consumption
 */
export function hasRoomForOutputs(inventory, maxItems, outputs, inputs) {
  if (!inventory || !Array.isArray(inventory.items)) return false;
  // Step 1 — the consumption, in `consumeStacks`' own front-to-back order.
  const quota = new Map(Object.entries(inputs ?? {}));
  let freeSlots = 0;
  const survivors = []; // { itemId, room } — stacks that outlive the consumption, with merge room
  for (let i = 0; i < Math.min(maxItems, inventory.items.length); i++) {
    const item = inventory.items[i];
    if (item == null) {
      freeSlots++;
      continue;
    }
    // Round-3 fix: the hotbar's tool slots hold tools, not stackable items — a `Hoe` carries no
    // `stack` (undefined), no `qualifiedItemId` and no `maximumStackSize`. Running them through
    // the item arithmetic below made `Math.min(undefined, 0)` NaN, and `NaN > 0` is false, so
    // every tool slot answered a phantom free slot and the gate passed on a genuinely full pack —
    // the silent item loss this gate exists to prevent (browser-found: a full 26-slot pack with
    // six tools ate a brew's materials and dropped the tonic). A tool slot is inert occupancy:
    // neither free, nor consumable (no id to match), nor a merge survivor.
    if (typeof item.stack !== 'number' || item.qualifiedItemId == null) continue;
    const left = quota.get(item.qualifiedItemId) ?? 0;
    const take = Math.min(item.stack, left);
    quota.set(item.qualifiedItemId, left - take);
    if (item.stack - take > 0) {
      survivors.push({ itemId: item.qualifiedItemId, room: item.maximumStackSize() - (item.stack - take) });
    } else {
      freeSlots++; // the stack empties: `consumeStack` answered null and the slot clears
    }
  }
  // Step 2 — the grant, in `addItemToInventory`' merge-then-slot posture.
  for (const [itemId, stack] of Object.entries(outputs ?? {})) {
    const survivor = survivors.find((s) => s.itemId === itemId && s.room >= stack);
    if (survivor != null) {
      survivor.room -= stack;
      continue;
    }
    if (freeSlots > 0) {
      freeSlots--;
      continue;
    }
    return false;
  }
  return true;
}