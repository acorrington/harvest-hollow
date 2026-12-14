/**
 * Inventory.js — the minimal `StardewValley.Inventories.Inventory`, ported from
 * `Source Code/StardewValley.Inventories/Inventory.cs` (463 lines, read in full).
 *
 * Boundary: the chest owns an `Inventory` (Chest.cs L51, L191) and touches exactly these members —
 * `Count` (L29), the indexer (L35-45), `HasAny` (L68-71), `HasEmptySlots` (L74-77),
 * `CountItemStacks` (L80-89), `OverwriteWith` (L92-99), `RemoveEmptySlots` (L120-133), `Add`
 * (L328-331), `Clear` (L334-338), `Remove` (L361-368), `RemoveAt` (L383-386), `IndexOf`
 * (L371-374) and enumeration (L316-319). The id-index (`InventoryIndex`, L20, L420-424) and the
 * id-based queries (`ContainsId`, `CountId`, `GetById`, `Reduce`, `ReduceId`, L136-297) are a
 * caching layer over the same list and are not ported: every one of them can be answered by a
 * scan of `items`, and the chest never calls them. The Netcode events (L54-57, L426-456) and the
 * XML serialization (L388-418) are plumbing with no demo equivalent.
 *
 * The port keeps the source's names in lower camel case and its two quirks:
 *   - `Count` includes `null` slots (L28-29: "including <c>null</c> slots"), so `HasEmptySlots`
 *     (L74-77) is `Count > CountItemStacks()` — a list of [item, null, item] has 3 slots and 2
 *     stacks, and therefore empty slots.
 *   - `RemoveEmptySlots` (L120-133) walks **backwards** and only runs when there is something to
 *     remove; the early-out at L122-125 is why calling it on a full list is free.
 *   - `Remove(null)` answers `false` without touching the list (L363-366), and `Remove` removes the
 *     **first** identity match (L367 → `List.Remove`), leaving later duplicates in place.
 *
 * Index access: the C# indexer `this[int index]` (L35-45) delegates straight to `Items[index]`, so
 * the port exposes the backing array as `items` and callers index it directly — `inventory.items[i]`
 * **is** `inventory[i]`.
 */

import { Item } from './Item.js';

/**
 * `StardewValley.Inventories.Inventory` (Inventory.cs L14), minimal.
 *
 * A managed list of items where a slot may be `null` — the nulls are the point: they are what
 * `HasEmptySlots` counts and what `Chest.clearNulls` (Chest.cs L1025-1028) sweeps away.
 */
export class Inventory {
  /** @param {Item[]|null} [items] the starting list, copied slot for slot (nulls included) */
  constructor(items = null) {
    /** `Inventory.Items` (L17): the backing list. Slots may be `null`. */
    this.items = items ? items.slice() : [];
  }

  /**
   * `Inventory.Count` (L28-29): the number of slots, **including nulls**.
   * @returns {number}
   */
  get count() {
    return this.items.length;
  }

  /**
   * `Inventory.HasAny()` (L68-71). The source counts unique indexed keys (`CountKeys() > 0`);
   * without the index, the equivalent is "any non-null slot", because the index skips nulls
   * (InventoryIndex.cs L104-110) and every non-null item contributes its key.
   * @returns {boolean}
   */
  hasAny() {
    return this.items.some((item) => item != null);
  }

  /**
   * `Inventory.HasEmptySlots()` (L74-77): `Count > CountItemStacks()`.
   * @returns {boolean}
   */
  hasEmptySlots() {
    return this.count > this.countItemStacks();
  }

  /**
   * `Inventory.CountItemStacks()` (L80-89): the number of non-null items. The source caches the
   * count (`CachedItemStackCount`, L23) and invalidates it from the Netcode element-changed hook
   * (L446-456); with no Netcode here the count is computed on demand, which is observationally the
   * same number. `InventoryIndex.CountItems` (InventoryIndex.cs L52-60) sums the per-key lists,
   * which is every non-null item exactly once.
   * @returns {number}
   */
  countItemStacks() {
    let count = 0;
    for (const item of this.items) {
      if (item != null) count += 1;
    }
    return count;
  }

  /**
   * `Inventory.OverwriteWith(IList<Item> list)` (L92-99): replace the slots with a copy of `list`,
   * nulls included. The source guards against copying the list onto itself (L94); a JS array copy
   * is safe either way, but the guard is kept so the line reads like the original.
   * @param {Item[]} list
   */
  overwriteWith(list) {
    if (list !== this.items) {
      this.items = list.slice();
    }
  }

  /**
   * `Inventory.Add(Item item)` (L328-331): append, null slot and all.
   * @param {Item|null} item
   */
  add(item) {
    this.items.push(item);
  }

  /**
   * `Inventory.Clear()` (L334-338): empty the list (the source also clears the id index, L336).
   */
  clear() {
    this.items.length = 0;
  }

  /**
   * `Inventory.Remove(Item item)` (L361-368): remove the **first** slot holding this exact item
   * object; `null` answers `false` (L363-366) and a missing item answers `false` (L367).
   * @param {Item|null} item
   * @returns {boolean} whether a slot was removed
   */
  remove(item) {
    if (item == null) {
      return false; // L363-366
    }
    const at = this.items.indexOf(item);
    if (at === -1) {
      return false;
    }
    this.items.splice(at, 1);
    return true; // L367
  }

  /**
   * `Inventory.RemoveAt(int index)` (L383-386).
   * @param {number} index
   */
  removeAt(index) {
    this.items.splice(index, 1);
  }

  /**
   * `Inventory.IndexOf(Item item)` (L371-374): the first slot holding this exact item, or -1.
   * @param {Item} item
   * @returns {number}
   */
  indexOf(item) {
    return this.items.indexOf(item);
  }

  /**
   * `Inventory.RemoveEmptySlots()` (L120-133): sweep the nulls out, walking **backwards** so the
   * splice never skips a slot, and doing nothing at all when the list is already full (L122-125).
   * This is what `Chest.clearNulls` (Chest.cs L1025-1028) calls.
   */
  removeEmptySlots() {
    if (!this.hasEmptySlots()) {
      return; // L122-125
    }
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.items[i] == null) {
        this.removeAt(i); // L126-132
      }
    }
  }

  /**
   * `Inventory.GetEnumerator()` (L316-319): the list itself, so `for (const item of inventory.items)`
   * is the port's enumeration. Provided as a method so a caller can write `inventory[Symbol.iterator]`
   * habits only where the source did.
   * @returns {Item[]}
   */
  asArray() {
    return this.items;
  }
}

/** Re-exported so a caller can build a chest's contents without a second import. */
export { Item };
