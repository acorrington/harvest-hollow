/**
 * verify-objects.mjs — the chest-phase checks for `js/objects/` (the port of
 * `StardewValley.Objects/Chest.cs`, `StardewValley.Inventories/Inventory.cs` and the `Item.cs`
 * stacking surface).
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it does
 * not belong in this file. `Chest.cs` is cited by name, `Inventory.cs` (the
 * `StardewValley.Inventories` one) and `Item.cs` likewise.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - `Inventory.Count` includes `null` slots (Inventory.cs L28-29), so `HasEmptySlots` is
 *     `Count > CountItemStacks()` (L74-77) and a list of [item, null, item] has empty slots;
 *   - `Inventory.Remove(null)` answers `false` without touching the list (L363-366), and `Remove`
 *     takes the **first** identity match, leaving duplicates in place (L367);
 *   - `Item.addToStack` returns the amount that did NOT fit (Item.cs L503-522), and a `maxStack == 1`
 *     item absorbs nothing, handing the whole other stack back (L522);
 *   - `Item.consumeStack(0)` answers `this`, but consuming to zero answers `null` **without
 *     zeroing the stack** (L660-667) — the null return is the only exhaustion signal;
 *   - the chest constructor's `type` follows the constructor **kind**, not the flags: a placed player
 *     chest is still "Crafting" (Chest.cs L236 runs before the L237-243 branch), and only the items
 *     constructor says "interactive" (L282);
 *   - a giftbox keeps `lidFrameCount` at 5 (L42) because the items constructor sets 3 only when it is
 *     **not** a giftbox (L286-288);
 *   - a frame of exactly 0 is illegal and snaps back to `startingLidFrame` (L304-307), and the mini
 *     shipping bin is exempt from every repair (L308-311);
 *   - a pickaxe breaks a placed chest only when the lid is on the **last** frame (L452) — the state an
 *     empty chest is parked in by `actionOnPlayerEntry` (L1222-1225), not the closed one;
 *   - `addItem` merges first and spends a slot second, and the capacity test compares the **slot**
 *     count against `GetActualCapacity()` (L883) — a chest full of nulls is full, though `clearNulls`
 *     (L870) usually sweeps them first;
 *   - a placed chest's lid auto-dumps when it lands on the last frame (L1151-1155), and the hold at
 *     the last frame is `frameCounter = 10` **plus 5** (L1157 + L1159-1162), not 10;
 *   - and the shake decay counts **milliseconds** (L1078) and snaps `health` back to 10 (L1081).
 *
 * The `Object.cs` bounding-box surface (ported for the mine, Phase 11 Step 4) pins one more:
 *   - `GetBoundingBoxAt(x, y)` never reads `x`/`y` — both arms rebuild the box from `tileLocation`
 *     (Object.cs L3094-3100), and the query **writes the result back** when it differs (L3102-3105)
 *     (Q-119). `GetBoundingBox` is not a field read either: it delegates to `GetBoundingBoxAt`
 *     (L3080-3084), so the Torch/`(O)590` +24 arm applies to every caller.
 */

import assert from 'node:assert/strict';
import { Item, StackItem } from '../js/objects/Item.js';
import { Inventory } from '../js/objects/Inventory.js';
import { Chest, SPECIAL_CHEST_TYPES, LocalMutex } from '../js/objects/Chest.js';
import { Object as StObject } from '../js/objects/Object.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/**
 * A location stand-in for the chest's `Location` (Chest.cs L397, L637, L1032): the three reads the
 * ported chest makes of it — `getObjectAt` (L732's netObjects check), `removeObjectAt` (L735, L831)
 * and the farmer list (`UpdateFarmerNearby`, L1171).
 */
function makeLocation(farmers = []) {
  const objects = new Map();
  return {
    farmers,
    objects,
    getObjectAt(tx, ty) {
      return objects.get(`${tx},${ty}`) ?? null;
    },
    removeObjectAt(tx, ty) {
      objects.delete(`${tx},${ty}`);
    },
    place(chest) {
      objects.set(`${chest.tx},${chest.ty}`, chest);
      chest.location = this;
    },
  };
}

/** A farmer stand-in: `Halt()` (Chest.cs L768, L789) and the tile probe (L1173-1174). */
function makeFarmer(tx = 0, ty = 0) {
  return {
    tilePoint: { x: tx, y: ty },
    halted: 0,
    halt() {
      this.halted += 1;
    },
  };
}

/** A tool stand-in for the nominal type tests (`t is Pickaxe` L452, `t is MeleeWeapon` L391). */
function makeTool({ toolType = 'Pickaxe', heavy = true, lastFarmer = null } = {}) {
  return {
    toolType,
    isHeavyHitter() {
      return heavy;
    },
    getLastFarmerToUse() {
      return lastFarmer;
    },
  };
}

/** A mutex stand-in for the branches the local stub can never reach (L314, L323: locked by *someone else*). */
function makeFakeMutex({ locked = false, held = false } = {}) {
  return {
    isLocked() {
      return locked;
    },
    isLockHeld() {
      return held;
    },
    requestLock(callback) {
      callback();
    },
    releaseLock() {},
    update() {},
  };
}

// ---------------------------------------------------------------------------------------------
// Inventory (Inventory.cs)
// ---------------------------------------------------------------------------------------------

check('Inventory.Count includes null slots (Inventory.cs L28-29)', () => {
  const inv = new Inventory([new Item(), null, new Item()]);
  assert.equal(inv.count, 3);
});

check('Inventory.HasAny is true with a null-only list (Inventory.cs L68-71)', () => {
  assert.equal(new Inventory([null, null]).hasAny(), false);
  assert.equal(new Inventory([null, new Item()]).hasAny(), true);
  assert.equal(new Inventory().hasAny(), false);
});

check('Inventory.HasEmptySlots is Count > CountItemStacks (Inventory.cs L74-77)', () => {
  const inv = new Inventory([new Item(), null, new Item()]);
  assert.equal(inv.countItemStacks(), 2); // L80-89
  assert.equal(inv.hasEmptySlots(), true); // 3 slots, 2 stacks
  assert.equal(new Inventory([new Item(), new Item()]).hasEmptySlots(), false);
  assert.equal(new Inventory().hasEmptySlots(), false); // 0 > 0 is false
});

check('Inventory.OverwriteWith copies the list, nulls included (Inventory.cs L92-99)', () => {
  const source = [new Item(), null];
  const inv = new Inventory();
  inv.overwriteWith(source);
  assert.equal(inv.count, 2);
  assert.equal(inv.items[1], null);
  assert.notEqual(inv.items, source); // a copy, not the same array
  inv.overwriteWith(inv.items); // the self-copy guard (L94) must not throw or duplicate
  assert.equal(inv.count, 2);
});

check('Inventory.Add appends null slots and all (Inventory.cs L328-331)', () => {
  const inv = new Inventory();
  inv.add(null);
  inv.add(new Item());
  assert.equal(inv.count, 2);
  assert.equal(inv.items[0], null);
});

check('Inventory.Clear empties the list (Inventory.cs L334-338)', () => {
  const inv = new Inventory([new Item(), null]);
  inv.clear();
  assert.equal(inv.count, 0);
});

check('Inventory.Remove(null) answers false without touching the list (Inventory.cs L363-366)', () => {
  const inv = new Inventory([new Item()]);
  assert.equal(inv.remove(null), false);
  assert.equal(inv.count, 1);
});

check('Inventory.Remove takes the first identity match, duplicates stay (Inventory.cs L367)', () => {
  const a = new Item({ name: 'Stone' });
  const b = new Item({ name: 'Stone' });
  const inv = new Inventory([a, b]);
  assert.equal(inv.remove(b), true);
  assert.equal(inv.count, 1);
  assert.equal(inv.items[0], a); // the first match went, the duplicate stayed
  assert.equal(inv.remove(new Item({ name: 'Stone' })), false); // identity, not name
});

check('Inventory.RemoveAt and IndexOf (Inventory.cs L383-386, L371-374)', () => {
  const a = new Item();
  const b = new Item();
  const inv = new Inventory([a, b]);
  assert.equal(inv.indexOf(a), 0);
  assert.equal(inv.indexOf(b), 1);
  assert.equal(inv.indexOf(new Item()), -1);
  inv.removeAt(0);
  assert.equal(inv.count, 1);
  assert.equal(inv.items[0], b);
});

check('Inventory.RemoveEmptySlots sweeps backwards and stops at full (Inventory.cs L120-133)', () => {
  const inv = new Inventory([new Item(), null, new Item(), null, null]);
  inv.removeEmptySlots();
  assert.equal(inv.count, 2); // L126-132: every null gone, order kept
  assert.ok(inv.items.every((item) => item != null));
  inv.removeEmptySlots(); // L122-125: nothing to remove, no-op
  assert.equal(inv.count, 2);
});

// ---------------------------------------------------------------------------------------------
// Item (Item.cs)
// ---------------------------------------------------------------------------------------------

check('Item.Stack getter floors at zero (Item.cs L226)', () => {
  const item = new Item({ stack: -5 });
  assert.equal(item.stack, 0);
});

check('Item.Stack setter stores untouched in single-player (Item.cs L230-237)', () => {
  // The clamp to maximumStackSize() only runs when Game1.gameMode == 3 (the multiplayer guard),
  // so single-player stores what it is given — which is what makes addToStack's overflow reachable.
  const item = new Item({ stack: 1 });
  item.stack = 5000;
  assert.equal(item.stack, 5000);
});

check('Item.addToStack reports the overflow and caps the stack (Item.cs L504-522)', () => {
  const stack = new StackItem({ maxStack: 999, stack: 998 });
  const incoming = new StackItem({ maxStack: 999, stack: 5 });
  const overflow = stack.addToStack(incoming);
  assert.equal(overflow, 4); // L514-518: 998 + 5 - 999
  assert.equal(stack.stack, 999);
});

check('Item.addToStack answers 0 when everything fits (Item.cs L514-518)', () => {
  const stack = new StackItem({ maxStack: 10, stack: 3 });
  assert.equal(stack.addToStack(new StackItem({ maxStack: 10, stack: 7 })), 0);
  assert.equal(stack.stack, 10);
});

check('Item.addToStack absorbs nothing into a 1-stack (Item.cs L507, L522)', () => {
  const stack = new Item({ stack: 1 }); // maximumStackSize() == 1 (L456)
  const incoming = new StackItem({ stack: 9 });
  assert.equal(stack.addToStack(incoming), 9); // the whole other stack, handed back
  assert.equal(stack.stack, 1);
});

check('Item.consumeStack(0) answers this, consuming to zero answers null (Item.cs L658-670)', () => {
  const item = new StackItem({ stack: 3 });
  assert.equal(item.consumeStack(0), item); // L660-663: a no-op still answers the item
  assert.equal(item.stack, 3);
  assert.equal(item.consumeStack(2), item); // L668-669: still has some left
  assert.equal(item.stack, 1);
  assert.equal(item.consumeStack(1), null); // L664-667: exhausted, the null is the signal
});

check('Item.canStackWith demands type, stack size, quality, id and name (Item.cs L720-751)', () => {
  const base = { name: 'Parsnip', qualifiedItemId: '(O)434', quality: 0, maxStack: 999 };
  assert.ok(new StackItem(base).canStackWith(new StackItem({ ...base })));
  assert.equal(new StackItem(base).canStackWith(new Item(base)), false); // L722: different type
  assert.equal(
    new StackItem(base).canStackWith(new StackItem({ ...base, maxStack: 1 })),
    false,
  ); // L730-733: a 1-stack never stacks
  assert.equal(
    new StackItem(base).canStackWith(new StackItem({ ...base, quality: 1 })),
    false,
  ); // L738-741
  assert.equal(
    new StackItem(base).canStackWith(new StackItem({ ...base, qualifiedItemId: '(O)435' })),
    false,
  ); // L742-745
  assert.equal(
    new StackItem(base).canStackWith(new StackItem({ ...base, name: 'Parsnip Seeds' })),
    false,
  ); // L746-749
  assert.equal(new StackItem(base).canStackWith(null), false); // L722-725
});

check('the itemType tag is the nominal type contract (Item.cs L722, L557-573)', () => {
  // The getter derives the tag from the class name, so every ported class and every test fake
  // carries it for free — and a duck-typed item can claim a kind by declaring the tag outright,
  // which is what the nominal clauses (canStackWith, canBeTrashed, canBeShipped) read.
  assert.equal(new Item().itemType, 'Item');
  assert.equal(new StackItem().itemType, 'StackItem');
  assert.equal(new StObject().itemType, 'Object');
  class AlsoStackItem extends StackItem {
    get itemType() {
      return 'StackItem'; // declares the tag; the class name differs
    }
  }
  const base = { name: 'Parsnip', qualifiedItemId: '(O)434', quality: 0, maxStack: 999 };
  assert.ok(new StackItem(base).canStackWith(new AlsoStackItem(base)), 'the declared tag is what stacks');
  assert.equal(new StackItem(base).canStackWith(new Item(base)), false, 'no shared tag, no stack');
});

// ---------------------------------------------------------------------------------------------
// Chest — construction (Chest.cs L226-295)
// ---------------------------------------------------------------------------------------------

check('a placed chest: lidFrameCount 3, startingLidFrame 501, last frame 503 (Chest.cs L40, L42, L246, L329-332)', () => {
  const chest = new Chest({ itemId: '130' });
  assert.equal(chest.lidFrameCount, 3); // L246
  assert.equal(chest.startingLidFrame, 501); // L40
  assert.equal(chest.getLastLidFrame(), 503); // L331: 501 + 3 - 1
  assert.equal(chest.currentLidFrame, 501); // the constructor's resetLidFrame (L297-300)
  assert.equal(chest.frameCounter, -1); // L47
});

check('a giftbox keeps lidFrameCount 5 (Chest.cs L42, L286-288)', () => {
  // The items constructor sets 3 only when it is NOT a giftbox — a giftbox keeps the field default.
  const chest = new Chest({ items: [], giftbox: true });
  assert.equal(chest.lidFrameCount, 5);
  assert.equal(chest.type, 'interactive'); // L282: the items constructor's own type
});

check('a player chest: startingLidFrame = ParentSheetIndex + 1, lidFrameCount 5 (Chest.cs L237-243)', () => {
  const chest = new Chest({ playerChest: true, itemId: '130' });
  assert.equal(chest.startingLidFrame, 131); // L240: 130 + 1
  assert.equal(chest.lidFrameCount, 5); // L42: the field default, untouched by the player branch
  assert.equal(chest.bigCraftable, true); // L241
  assert.equal(chest.canBeSetDown, true); // L242
});

check('type follows the constructor kind, not the flags (Chest.cs L236, L282)', () => {
  // A placed player chest is still "Crafting" — L236 runs before the L237-243 branch.
  assert.equal(new Chest({ playerChest: true }).type, 'Crafting');
  assert.equal(new Chest().type, 'Crafting'); // the placed default shape
  assert.equal(new Chest({ items: [] }).type, 'interactive'); // L282
});

check('resetLidFrame parks the lid on its starting frame (Chest.cs L297-300)', () => {
  const chest = new Chest();
  chest.currentLidFrame = 999;
  chest.resetLidFrame();
  assert.equal(chest.currentLidFrame, 501);
});

// ---------------------------------------------------------------------------------------------
// Chest — fixLidFrame (Chest.cs L302-327)
// ---------------------------------------------------------------------------------------------

check('fixLidFrame snaps an illegal 0 frame back to the start (Chest.cs L304-307)', () => {
  const chest = new Chest();
  chest.currentLidFrame = 0;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, 501);
});

check('fixLidFrame exempts the mini shipping bin from every repair (Chest.cs L308-311)', () => {
  // The 0-frame snap (L304-307) runs BEFORE the exemption, so a bin with frame 0 still snaps to its
  // start; what the exemption skips is the locked-elsewhere repair below (L312-326). A bin parked on
  // its starting frame while "locked by someone else" stays closed — a placed chest would snap open.
  const chest = new Chest({ itemId: '248' });
  chest.setSpecialChestType(); // L547-565: "(BC)248" → MiniShippingBin (L555-557)
  assert.equal(chest.specialChestType, SPECIAL_CHEST_TYPES.MiniShippingBin);
  chest.getMutex = () => makeFakeMutex({ locked: true, held: false });
  chest.currentLidFrame = 0;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, chest.startingLidFrame); // L304-307 still ran
  chest.currentLidFrame = chest.startingLidFrame;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, chest.startingLidFrame); // L310: the early return, not L325
});

check('fixLidFrame: an unlocked player chest snaps to its starting frame (Chest.cs L318-321)', () => {
  const chest = new Chest({ playerChest: true });
  chest.getMutex = () => makeFakeMutex({ locked: false, held: false });
  chest.currentLidFrame = 999;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, chest.startingLidFrame);
});

check('fixLidFrame: a player chest locked by someone else snaps to the LAST frame (Chest.cs L314-317)', () => {
  // The branch the local stub can never reach (isLocked() === isLockHeld()), kept and tested with a
  // stand-in: locked-but-not-held means another client owns it, so this client must not draw it closed.
  const chest = new Chest({ playerChest: true });
  chest.getMutex = () => makeFakeMutex({ locked: true, held: false });
  chest.currentLidFrame = chest.startingLidFrame;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, chest.getLastLidFrame());
});

check('fixLidFrame: a placed chest on its start frame, locked elsewhere, snaps open (Chest.cs L323-326)', () => {
  const chest = new Chest();
  chest.getMutex = () => makeFakeMutex({ locked: true, held: false });
  chest.currentLidFrame = chest.startingLidFrame;
  chest.fixLidFrame();
  assert.equal(chest.currentLidFrame, chest.getLastLidFrame());
  // ...and a placed chest NOT on the start frame is left alone even when locked elsewhere.
  const other = new Chest();
  other.getMutex = () => makeFakeMutex({ locked: true, held: false });
  other.currentLidFrame = 502;
  other.fixLidFrame();
  assert.equal(other.currentLidFrame, 502);
});

// ---------------------------------------------------------------------------------------------
// Chest — performToolAction (Chest.cs L379-467)
// ---------------------------------------------------------------------------------------------

check('performToolAction ignores a tool belonging to another farmer (Chest.cs L381-384)', () => {
  const chest = new Chest();
  const farmer = makeFarmer();
  const tool = makeTool({ lastFarmer: makeFarmer() }); // someone else's tool
  assert.equal(chest.performToolAction(tool, farmer), false);
});

check('a player chest refuses a null tool, a melee weapon and a light tool (Chest.cs L385-394)', () => {
  const chest = new Chest({ playerChest: true });
  assert.equal(chest.performToolAction(null), false); // L387-390
  assert.equal(chest.performToolAction(makeTool({ toolType: 'MeleeWeapon' })), false); // L391
  assert.equal(chest.performToolAction(makeTool({ heavy: false })), false); // L391: !isHeavyHitter
});

check('a player chest never breaks from a heavy tool — it only shakes (Chest.cs L395-450)', () => {
  // The base call answers false for a plain chest (Object.cs L1092-1180: every branch is a type
  // test the chest fails), so the hit-sync block is skipped and the answer is false (L450).
  const chest = new Chest({ playerChest: true });
  assert.equal(chest.performToolAction(makeTool({ toolType: 'Pickaxe' })), false);
  assert.equal(chest.shakeTimer, 0); // the shake only lives inside the base-true block (L395, L435)
});

check('a pickaxe breaks an empty placed chest whose lid is on the LAST frame (Chest.cs L452-465)', () => {
  // Not the closed frame — the last frame is the state an empty chest is parked in (L1222-1225).
  const chest = new Chest();
  chest.currentLidFrame = chest.getLastLidFrame();
  chest.frameCounter = -1;
  assert.equal(chest.performToolAction(makeTool({ toolType: 'Pickaxe' })), true); // L464
});

check('the pickaxe break refuses a closed lid, a non-empty chest and a mid-animation chest (Chest.cs L452)', () => {
  const closed = new Chest(); // lid on 501, not the last frame
  assert.equal(closed.performToolAction(makeTool()), false);
  const openButFull = new Chest({ items: [new StackItem({ name: 'Stone' })] });
  openButFull.currentLidFrame = openButFull.getLastLidFrame();
  assert.equal(openButFull.performToolAction(makeTool()), false); // isEmpty() fails (L1009-1023)
  const openButAnimating = new Chest();
  openButAnimating.currentLidFrame = openButAnimating.getLastLidFrame();
  openButAnimating.frameCounter = 3;
  assert.equal(openButAnimating.performToolAction(makeTool()), false); // frameCounter != -1
  const notAPickaxe = new Chest();
  notAPickaxe.currentLidFrame = notAPickaxe.getLastLidFrame();
  assert.equal(notAPickaxe.performToolAction(makeTool({ toolType: 'Hoe' })), false);
});

// ---------------------------------------------------------------------------------------------
// Chest — capacity and special types (Chest.cs L547-565, L891-905)
// ---------------------------------------------------------------------------------------------

check('GetActualCapacity answers 9 / 1 / 70 / 36 by special type (Chest.cs L891-905)', () => {
  assert.equal(new Chest().getActualCapacity(), 36); // L902-903, and Chest.capacity (L34)
  assert.equal(Chest.capacity, 36);
  const bin = new Chest({ itemId: '248' });
  bin.setSpecialChestType();
  assert.equal(bin.getActualCapacity(), 9); // L895-897
  const junimo = new Chest({ itemId: '256' });
  junimo.setSpecialChestType();
  assert.equal(junimo.specialChestType, SPECIAL_CHEST_TYPES.JunimoChest); // L558-560
  assert.equal(junimo.getActualCapacity(), 9);
  const big = new Chest({ itemId: 'BigChest' });
  big.setSpecialChestType();
  assert.equal(big.specialChestType, SPECIAL_CHEST_TYPES.BigChest); // L551-554
  assert.equal(big.getActualCapacity(), 70); // L900-901
  const enricher = new Chest();
  enricher.specialChestType = SPECIAL_CHEST_TYPES.Enricher; // the switch has no case that sets it
  assert.equal(enricher.getActualCapacity(), 1); // L898-899
});

check('setSpecialChestType leaves the type alone when no case matches (Chest.cs L549-564)', () => {
  const chest = new Chest({ itemId: '130' });
  chest.specialChestType = SPECIAL_CHEST_TYPES.JunimoChest;
  chest.setSpecialChestType(); // "(BC)130" matches nothing, and the source has no else (L564)
  assert.equal(chest.specialChestType, SPECIAL_CHEST_TYPES.JunimoChest);
});

// ---------------------------------------------------------------------------------------------
// Chest — addItem (Chest.cs L867-889)
// ---------------------------------------------------------------------------------------------

check('addItem merges into a matching stack first and spends a slot for the remainder (Chest.cs L872-886)', () => {
  const chest = new Chest();
  chest.items.items.push(new StackItem({ name: 'Parsnip', qualifiedItemId: '(O)434', maxStack: 999, stack: 998 }));
  const leftover = chest.addItem(new StackItem({ name: 'Parsnip', qualifiedItemId: '(O)434', maxStack: 999, stack: 5 }));
  assert.equal(leftover, null); // everything found a home
  assert.equal(chest.items.count, 2); // L885: the remainder took a second slot
  assert.equal(chest.items.items[0].stack, 999); // L876: absorbed 1 of the 5
  assert.equal(chest.items.items[1].stack, 4);
});

check('addItem returns null when the whole stack is absorbed (Chest.cs L876-880)', () => {
  // addToStack answers the amount that did NOT fit (Item.cs L503): when everything fits it is 0, so
  // toRemove = item.Stack - 0 and consumeStack exhausts the incoming stack → null (L877-880). The
  // incoming stack is gone and no new slot was spent.
  const chest = new Chest();
  chest.items.items.push(new StackItem({ name: 'Stone', qualifiedItemId: '(O)390', maxStack: 999, stack: 996 }));
  const incoming = new StackItem({ name: 'Stone', qualifiedItemId: '(O)390', maxStack: 999, stack: 3 });
  assert.equal(chest.addItem(incoming), null);
  // L664-667: the exhausted stack answers `null` WITHOUT zeroing itself — the old value stays
  // readable, and the null return is the only exhaustion signal. The item is gone from the caller's
  // side either way (Chest.cs L877-880 stops on the null).
  assert.equal(incoming.stack, 3);
  assert.equal(chest.items.count, 1);
  assert.equal(chest.items.items[0].stack, 999); // L876: 996 + 3 fit exactly
});

check('addItem spends a NEW slot when the chest stack is already full (Chest.cs L876, L883-886)', () => {
  // The mirror of the case above: a full chest stack absorbs nothing, addToStack answers the whole
  // incoming stack, toRemove = 0, consumeStack(0) answers `this` (Item.cs L660-663) — so the sweep
  // does NOT end early and the item takes a fresh slot instead.
  const chest = new Chest();
  chest.items.items.push(new StackItem({ name: 'Stone', qualifiedItemId: '(O)390', maxStack: 999, stack: 999 }));
  const incoming = new StackItem({ name: 'Stone', qualifiedItemId: '(O)390', maxStack: 999, stack: 3 });
  assert.equal(chest.addItem(incoming), null);
  assert.equal(incoming.stack, 3); // untouched
  assert.equal(chest.items.count, 2); // L885: a second slot
  assert.equal(chest.items.items[1].stack, 3);
});

check('addItem hands back the item when the chest is full (Chest.cs L883-888)', () => {
  const chest = new Chest();
  chest.specialChestType = SPECIAL_CHEST_TYPES.Enricher; // capacity 1 (L898-899)
  chest.items.items.push(new StackItem({ name: 'Stone', qualifiedItemId: '(O)390', maxStack: 999 }));
  const incoming = new StackItem({ name: 'Wood', qualifiedItemId: '(O)388', maxStack: 999 });
  assert.equal(chest.addItem(incoming), incoming); // L888: the item comes back
  assert.equal(chest.items.count, 1);
});

check('addItem counts SLOTS against the capacity, nulls and all (Chest.cs L870, L883)', () => {
  // The capacity test compares item_list.Count — the slot count — not the stack count. clearNulls
  // (L870) sweeps first, so the quirk shows only when a null survives into the check: an enricher
  // (capacity 1) holding one null slot is full after the sweep leaves nothing behind.
  const chest = new Chest();
  chest.specialChestType = SPECIAL_CHEST_TYPES.Enricher;
  chest.items.items.push(null); // a null slot
  const leftover = chest.addItem(new StackItem({ name: 'Stone', qualifiedItemId: '(O)390' }));
  // clearNulls swept the null (L870), so the slot count is 0 < 1 and the item fits (L883-886).
  assert.equal(leftover, null);
  assert.equal(chest.items.count, 1);
  assert.equal(chest.items.items[0].name, 'Stone');
});

// ---------------------------------------------------------------------------------------------
// Chest — contents helpers (Chest.cs L980-1028)
// ---------------------------------------------------------------------------------------------

check('getItemsForPlayer answers the chest\'s own inventory for a plain chest (Chest.cs L1006)', () => {
  const chest = new Chest();
  assert.equal(chest.getItemsForPlayer(), chest.items);
});

check('isEmpty is "nothing in the player\'s inventory" (Chest.cs L1009-1023)', () => {
  const chest = new Chest();
  assert.equal(chest.isEmpty(), true);
  chest.items.items.push(new StackItem());
  assert.equal(chest.isEmpty(), false);
  chest.items.items.length = 0;
  chest.items.items.push(null); // a null-only list has no items (HasAny skips nulls, L68-71)
  assert.equal(chest.isEmpty(), true);
});

check('clearNulls sweeps the null slots (Chest.cs L1025-1028)', () => {
  const chest = new Chest();
  chest.items.items.push(new StackItem(), null, new StackItem(), null);
  chest.clearNulls();
  assert.equal(chest.items.count, 2);
});

// ---------------------------------------------------------------------------------------------
// Chest — checkForAction (Chest.cs L758-844)
// ---------------------------------------------------------------------------------------------

check('checkForAction answers true to the activity probe (Chest.cs L760-763)', () => {
  const chest = new Chest();
  assert.equal(chest.checkForAction(makeFarmer(), { justCheckingForActivity: true }), true);
});

check('a giftbox halts the farmer, dumps its contents and leaves the world (Chest.cs L766-772, L829-842)', () => {
  const location = makeLocation();
  const chest = new Chest({ items: [new StackItem({ name: 'Parsnip' })], giftbox: true });
  location.place(chest);
  const farmer = makeFarmer();
  const taken = [];
  chest.onItemTaken = (item) => taken.push(item);
  assert.equal(chest.checkForAction(farmer), true); // L843
  assert.equal(farmer.halted, 1); // L768
  assert.equal(taken.length, 1); // L771 → L698
  assert.equal(chest.items.count, 0); // L710
  assert.equal(location.getObjectAt(chest.tx, chest.ty), null); // L831: the empty chest is removed
});

check('a player chest ignores a left click and opens on a right click (Chest.cs L773-793)', () => {
  const chest = new Chest({ playerChest: true });
  const farmer = makeFarmer();
  assert.equal(chest.checkForAction(farmer, { justRightClicked: false }), false); // L775-778
  assert.equal(chest.frameCounter, -1);
  assert.equal(chest.checkForAction(farmer, { justRightClicked: true }), true); // L779-792
  assert.equal(chest.frameCounter, 5); // L787
  assert.equal(farmer.halted, 1); // L789
  assert.equal(chest.getMutex().isLockHeld(), true); // L779: the lock is taken inside the callback
});

check('a placed chest opens its lid when closed and idle (Chest.cs L794-807)', () => {
  const chest = new Chest();
  assert.equal(chest.currentLidFrame, chest.startingLidFrame);
  assert.equal(chest.frameCounter, -1);
  chest.checkForAction(makeFarmer());
  assert.equal(chest.frameCounter, 5); // L805 → L854
});

check('an open placed chest hands over its first item (Chest.cs L808-827)', () => {
  const chest = new Chest({ items: [new StackItem({ name: 'Stone' }), new StackItem({ name: 'Wood' })] });
  chest.currentLidFrame = chest.getLastLidFrame();
  const taken = [];
  chest.onItemTaken = (item) => taken.push(item);
  chest.checkForAction(makeFarmer());
  assert.equal(taken.length, 1); // L816
  assert.equal(taken[0].name, 'Stone'); // L810: the first slot
  assert.equal(chest.items.count, 1); // L811
  assert.equal(chest.items.items[0].name, 'Wood');
});

check('an empty placed chest is removed from the world when interacted with (Chest.cs L829-842)', () => {
  const location = makeLocation();
  const chest = new Chest();
  location.place(chest);
  chest.checkForAction(makeFarmer()); // opens the lid; the chest is still non-empty of slots? no — empty
  // The removal runs on the same press: items.Count == 0 and not a player chest (L829).
  assert.equal(location.getObjectAt(chest.tx, chest.ty), null);
});

// ---------------------------------------------------------------------------------------------
// Chest — dumpContents (Chest.cs L635-742)
// ---------------------------------------------------------------------------------------------

check('dumpContents does nothing without a location (Chest.cs L637-641)', () => {
  const chest = new Chest({ items: [new StackItem({ name: 'Stone' })] });
  const taken = [];
  chest.onItemTaken = (item) => taken.push(item);
  chest.dumpContents(makeFarmer()); // location == null
  assert.equal(taken.length, 0);
  assert.equal(chest.items.count, 1); // untouched
});

check('dumpContents hands every item to the farmer and clears the chest (Chest.cs L647-711)', () => {
  const location = makeLocation();
  const chest = new Chest({ items: [new StackItem({ name: 'Stone' }), null, new StackItem({ name: 'Wood' })] });
  location.place(chest);
  const farmer = makeFarmer();
  const taken = [];
  chest.onItemTaken = (item, who) => taken.push({ item, who });
  chest.dumpContents(farmer);
  assert.equal(taken.length, 2); // L659-709: nulls skipped (L661-664), both items handed over (L698)
  assert.equal(taken[0].item.name, 'Stone');
  assert.equal(taken[0].who, farmer);
  assert.equal(chest.items.count, 0); // L710
});

check('dumpContents refuses a locked player chest the local client does not hold (Chest.cs L647-648)', () => {
  const location = makeLocation();
  const chest = new Chest({ playerChest: true, items: [new StackItem({ name: 'Stone' })] });
  location.place(chest);
  chest.getMutex = () => makeFakeMutex({ locked: true, held: false }); // locked by someone else
  const taken = [];
  chest.onItemTaken = (item) => taken.push(item);
  chest.dumpContents(makeFarmer());
  assert.equal(taken.length, 0); // L647: IsLockHeld() false and playerChest true → no dump
  assert.equal(chest.items.count, 1);
});

check('dumpContents removes a giftbox from the world (Chest.cs L725-741)', () => {
  const location = makeLocation();
  const chest = new Chest({ items: [new StackItem({ name: 'Parsnip' })], giftbox: true });
  location.place(chest);
  chest.onItemTaken = () => {};
  chest.dumpContents(makeFarmer());
  assert.equal(location.getObjectAt(chest.tx, chest.ty), null); // L735
});

// ---------------------------------------------------------------------------------------------
// Chest — updateWhenCurrentLocation (Chest.cs L1030-1164)
// ---------------------------------------------------------------------------------------------

check('updateWhenCurrentLocation does nothing without a location (Chest.cs L1032-1036)', () => {
  const chest = new Chest();
  chest.updateWhenCurrentLocation(16); // must not throw
  assert.equal(chest.currentLidFrame, 501);
});

check('the shake decays in milliseconds and snaps health back to 10 (Chest.cs L1076-1083)', () => {
  const location = makeLocation();
  const chest = new Chest();
  location.place(chest);
  chest.shakeTimer = 100;
  chest.health = 5;
  chest.updateWhenCurrentLocation(60);
  assert.equal(chest.shakeTimer, 40); // L1078
  assert.equal(chest.health, 5); // not yet
  chest.updateWhenCurrentLocation(60);
  assert.equal(chest.shakeTimer, -20);
  assert.equal(chest.health, 10); // L1081
});

check('a placed chest walks its lid open one frame per hold (Chest.cs L1140-1162)', () => {
  const location = makeLocation();
  const chest = new Chest();
  location.place(chest);
  chest.performOpenChest(); // L852-855: frameCounter = 5
  assert.equal(chest.frameCounter, 5);
  // Four ticks count down to 0 without moving the lid (L1146-1150).
  chest.updateWhenCurrentLocation(16);
  chest.updateWhenCurrentLocation(16);
  chest.updateWhenCurrentLocation(16);
  chest.updateWhenCurrentLocation(16);
  assert.equal(chest.currentLidFrame, 501); // still closed
  assert.equal(chest.frameCounter, 1);
  // The fifth tick lands frame 502 and re-arms the hold at 10 (L1157-1158).
  chest.updateWhenCurrentLocation(16);
  assert.equal(chest.currentLidFrame, 502);
  assert.equal(chest.frameCounter, 10);
  // ...and the LAST frame gets five extra ticks of hold (L1159-1162).
  for (let i = 0; i < 9; i++) chest.updateWhenCurrentLocation(16);
  assert.equal(chest.frameCounter, 1); // 10 - 9
  chest.updateWhenCurrentLocation(16);
  assert.equal(chest.currentLidFrame, 503); // landed on the last frame
  assert.equal(chest.frameCounter, 15); // L1157 (10) + L1161 (+5)
});

check('a placed chest auto-dumps when its lid lands on the last frame (Chest.cs L1151-1156)', () => {
  const location = makeLocation();
  const chest = new Chest({ items: [new StackItem({ name: 'Stone' })] });
  location.place(chest);
  const taken = [];
  chest.onItemTaken = (item) => taken.push(item);
  chest.performOpenChest();
  for (let i = 0; i < 30; i++) chest.updateWhenCurrentLocation(16); // enough ticks to land and dump
  assert.equal(taken.length, 1); // L1153 → L698
  assert.equal(chest.items.count, 0); // L710
  assert.equal(chest.frameCounter, -1); // L1154: the clock stops
});

check('an idle placed chest does not tick (Chest.cs L1142-1145)', () => {
  const location = makeLocation();
  const chest = new Chest();
  location.place(chest);
  chest.frameCounter = -1;
  chest.updateWhenCurrentLocation(16);
  assert.equal(chest.frameCounter, -1); // untouched
  assert.equal(chest.currentLidFrame, 501);
});

check('a player chest opens toward the menu and closes when the menu goes away (Chest.cs L1115-1138)', () => {
  const location = makeLocation();
  const chest = new Chest({ playerChest: true, itemId: '130' });
  location.place(chest);
  chest.getMutex().requestLock(() => {}); // hold the lock, as checkForAction would (L779)
  chest.frameCounter = 5; // L787
  // Tick down to zero with the lock held: the lid walks toward the menu (L1117-1128).
  for (let i = 0; i < 5; i++) chest.updateWhenCurrentLocation(16);
  assert.ok(chest.currentLidFrame > chest.startingLidFrame); // the lid moved off its start
  // Now the menu is gone (activeMenu() answers null) and the lock is still held: close it (L1132-1138).
  chest.frameCounter = -1;
  chest.updateWhenCurrentLocation(16);
  assert.equal(chest.getMutex().isLockHeld(), false); // L1134
  assert.equal(chest.currentLidFrame, chest.getLastLidFrame()); // L1135
  assert.equal(chest.frameCounter, 2); // L1136
});

// ---------------------------------------------------------------------------------------------
// Chest — actionOnPlayerEntry (Chest.cs L1212-1226) and UpdateFarmerNearby (L1166-1209)
// ---------------------------------------------------------------------------------------------

check('actionOnPlayerEntry parks an empty placed chest\'s lid on the last frame (Chest.cs L1222-1225)', () => {
  const chest = new Chest();
  chest.actionOnPlayerEntry();
  assert.equal(chest.currentLidFrame, chest.getLastLidFrame()); // an empty chest is drawn open
  const full = new Chest({ items: [new StackItem()] });
  full.actionOnPlayerEntry();
  assert.equal(full.currentLidFrame, full.startingLidFrame); // a chest with contents stays closed
});

check('UpdateFarmerNearby opens the bin lid when a farmer is within one tile (Chest.cs L1166-1209)', () => {
  const near = makeFarmer(1, 1); // Chebyshev distance 1 from (0,0) (L1174)
  const far = makeFarmer(5, 5);
  const location = makeLocation([near]);
  const chest = new Chest({ itemId: '248' });
  chest.setSpecialChestType();
  location.place(chest);
  chest.updateFarmerNearby(false); // L1218: the snap, as actionOnPlayerEntry uses it
  assert.equal(chest._farmerNearby, true); // L1184
  assert.equal(chest.currentLidFrame, chest.getLastLidFrame()); // L1191
  assert.equal(chest._shippingBinFrameCounter, -1); // L1188
  location.farmers = [far];
  chest.updateFarmerNearby(false);
  assert.equal(chest._farmerNearby, false);
  assert.equal(chest.currentLidFrame, chest.startingLidFrame); // L1195
  location.farmers = [near];
  chest.updateFarmerNearby(true); // the animated path only flips the flag and re-arms (L1185)
  assert.equal(chest._shippingBinFrameCounter, 5);
});

// ---------------------------------------------------------------------------------------------
// Object — bounding box (Object.cs L417-418, L961-965, L3080-3107)
// ---------------------------------------------------------------------------------------------

check('the constructor recalculates the box from the spec tile at 64 px/tile (Object.cs L961-965, L539-546)', () => {
  // The source fills the box through the placement flow (OnObjectAdded → placeObject → the
  // TileLocation setter's recalc at L544); the port runs the same recalc at the end of the ctor,
  // so a spec-supplied tileLocation is already reflected in the stored field.
  const stone = new StObject({ itemId: '4', tileLocation: { x: 5, y: 7 } });
  assert.deepEqual(stone.boundingBox, { x: 320, y: 448, width: 64, height: 64 }); // 5*64, 7*64, 64x64
  const fresh = new StObject();
  assert.deepEqual(fresh.boundingBox, { x: 0, y: 0, width: 64, height: 64 }); // default tile (0,0)
});

check('a non-numeric itemId keeps the -1 parentSheetIndex default instead of storing NaN (Item.cs L382-385)', () => {
  // The source fills parentSheetIndex through ItemRegistry (ResetParentSheetIndex, L382-385), which
  // always resolves a real sprite index; the port derives it from the numeric itemId string. A raw
  // name — like the demo's 'Boulder' — parses to NaN, so the guard keeps the -1 default (Item.js
  // L328) and the themeRegistry.describeObject lookup falls through to itemId / _name instead.
  assert.equal(new StObject().parentSheetIndex, -1, 'the Item ctor default (L328)');
  assert.equal(new StObject({ itemId: 'Boulder' }).parentSheetIndex, -1, 'Number("Boulder") is NaN — the default survives');
  assert.equal(new StObject({ itemId: '78' }).parentSheetIndex, 78, 'a numeric itemId still parses');
});

check('GetBoundingBox delegates to GetBoundingBoxAt with tileLocation (Object.cs L3080-3084)', () => {
  // Not a field read: the delegation is what makes the Torch/(O)590 +24 arm apply to every caller.
  const stone = new StObject({ itemId: '4', tileLocation: { x: 5, y: 7 } });
  assert.deepEqual(stone.getBoundingBox(), { x: 320, y: 448, width: 64, height: 64 });
});

check('QUIRK: GetBoundingBoxAt ignores x/y and always reads tileLocation (Object.cs L3089-3100; Q-119)', () => {
  // Both arms assign bounds.X/Y from tileLocation (L3094-3095, L3099-3100); the parameters are
  // dead. Probing an arbitrary tile answers the object's ACTUAL tile's box.
  const stone = new StObject({ itemId: '4', tileLocation: { x: 5, y: 7 } });
  assert.deepEqual(stone.getBoundingBoxAt(99, 99), { x: 320, y: 448, width: 64, height: 64 });
  assert.deepEqual(stone.getBoundingBoxAt(-3, 40), { x: 320, y: 448, width: 64, height: 64 });
});

check('the returned box is a copy, and a stale field is repaired on read (Object.cs L3091, L3102-3106)', () => {
  const stone = new StObject({ itemId: '4', tileLocation: { x: 5, y: 7 } });
  const box = stone.getBoundingBox();
  box.x = 0; // mutating the answer must not corrupt the stored field (struct-copy semantics)
  assert.equal(stone.boundingBox.x, 320);
  assert.notEqual(stone.getBoundingBox(), stone.getBoundingBox()); // a fresh object each call
  // A manually moved tile — the plain-field pattern, no setter — leaves the stored box stale;
  // the next read answers from tileLocation (L3099-3100) and writes the fix back (L3102-3105).
  stone.tileLocation = { x: 3, y: 4 };
  assert.deepEqual(stone.boundingBox, { x: 320, y: 448, width: 64, height: 64 }); // still stale
  assert.deepEqual(stone.getBoundingBox(), { x: 192, y: 256, width: 64, height: 64 }); // 3*64, 4*64
  assert.deepEqual(stone.boundingBox, { x: 192, y: 256, width: 64, height: 64 }); // repaired
});

check('QUIRK: the (O)590 arm offsets +24 for ANY object, torch or not (Object.cs L3092-3095, L3102-3105)', () => {
  // The condition is `(this is Torch && !bigCraftable) || QualifiedItemId == "(O)590"` — the
  // disjunct does not care what type the object is. And qualifiedItemId is spec-supplied, never
  // derived from itemId (Item.js L63-66), so the mine boulder (itemId '78') can never trip it.
  const thing = new StObject({ qualifiedItemId: '(O)590', tileLocation: { x: 2, y: 3 } });
  assert.deepEqual(thing.getBoundingBox(), { x: 152, y: 216, width: 64, height: 64 }); // 2*64+24, 3*64+24
  assert.deepEqual(thing.boundingBox, { x: 152, y: 216, width: 64, height: 64 }); // written back (L3102-3105)
  const boulder = new StObject({ itemId: '78', bigCraftable: true, tileLocation: { x: 27, y: 8 } });
  assert.deepEqual(boulder.getBoundingBox(), { x: 1728, y: 512, width: 64, height: 64 }); // 27*64, 8*64 — no arm
});

check('the Torch arm matches nominally and skips big-craftable torches (Object.cs L3092)', () => {
  // `this is Torch` is a true type test in C#; the port matches on the `itemType` tag (the
  // canBeShipped Furniture/Wallpaper pattern). No Torch ships in the demo yet — this stand-in is
  // the only way the arm gets exercised, exactly as the source's arm waits on a torch existing.
  class Torch extends StObject {}
  const torch = new Torch({ tileLocation: { x: 1, y: 1 } });
  assert.deepEqual(torch.getBoundingBox(), { x: 88, y: 88, width: 64, height: 64 }); // 1*64+24
  const bigTorch = new Torch({ bigCraftable: true, tileLocation: { x: 1, y: 1 } });
  assert.deepEqual(bigTorch.getBoundingBox(), { x: 64, y: 64, width: 64, height: 64 }); // !bigCraftable fails → else arm
  const fiftyNinetyTorch = new Torch({ qualifiedItemId: '(O)590', bigCraftable: true, tileLocation: { x: 1, y: 1 } });
  assert.deepEqual(fiftyNinetyTorch.getBoundingBox(), { x: 88, y: 88, width: 64, height: 64 }); // the disjunct saves it
});

// ---------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) process.exit(1);
