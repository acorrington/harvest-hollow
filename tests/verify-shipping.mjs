/**
 * verify-shipping.mjs — the shipping-bin phase checks for `js/buildings/` (the port of
 * `StardewValley.Buildings/Building.cs` and `StardewValley.Buildings/ShippingBin.cs`), the
 * shipping surface added to `js/objects/Item.js` and `js/objects/Object.js`, the farmer
 * inventory surface in `js/characters/Farmer.js`, and the overnight sale in `main.js`
 * (`Game1.cs` L7963-8062, L8202-8203).
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it
 * does not belong in this file.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - the lid starts **paused** (ShippingBin.cs L38) and its `pingPongMotion` starts at **0** (L42),
 *     not 1 — motion is only ever set by `open`/`close` (L113, L127);
 *   - `closeShippingBinLid` refuses to move a lid already at frame 0 (L121: `> 0` gate);
 *   - a paused sprite returns **before** the timer accrues (TemporaryAnimatedSprite.cs L1685-1688
 *     precedes L1731), so a resume steps exactly the frames the unpaused time earns — no burst;
 *   - `timer > interval` is strict and the while-loop can step several frames in one tick
 *     (TemporaryAnimatedSprite.cs L1866, L1916);
 *   - the ping-pong reversal clamps **inside** the strip: top end sets motion -1 and the frame back
 *     to `animationLength - 1` (L1882-1891), bottom end sets motion 1 and the frame to 0
 *     (L1892-1896);
 *   - `holdLastFrame` (L34) is inert under ping-pong — the reversal clamps first, so the clamp at
 *     L1937-1952 never runs;
 *   - the click hit rect is the footprint shifted **up** one tile and extended (ShippingBin.cs
 *     L177-178: `Y -= 64`, `Height += 64`);
 *   - `leftClicked` gates on distance ≤ 2 from `(tileX + 0.5, tileY)` (L186) and consumes the click
 *     only on success (L193); the base building answers `false` (Building.cs L918-921);
 *   - `IsInCurrentLocation` degenerates to "has a location assigned" in the one-location demo
 *     (Building.cs L361-369);
 *   - the base `Item.sellToStorePrice` is `salePrice() / 2` = **-0.5** on the base's -1
 *     (Item.cs L532, L538) — a negative half, not a clamp;
 *   - `Object.sellToStorePrice` floors at 1 **only when the price is positive** (Object.cs
 *     L7219-7222), and `(O)493` halves **after** the multipliers (L7215-7218);
 *   - the tackle branch truncates toward zero and reads `maxTackleUses` off the constructor
 *     (Object.cs L7209-7212, `FishingRod` unported);
 *   - the QID table in `salePrice` runs its `Game1.year <= 1` arms because `GAME_YEAR = 1`
 *     (Object.cs L7237-7274, year unported);
 *   - `Farmer` pads its inventory with nulls up to `maxItems` = 12 in the constructor
 *     (Farmer.cs L2072-2075, L601-602) — without the padding every harvest grant would fail;
 *   - `addItemToInventory` merges into existing stacks **first** and takes an empty slot second
 *     (Farmer.cs L4304-4333), and answers the leftover item only when the stack did not fully land
 *     (L4341-4345);
 *   - `addItemToInventoryBool`'s success test is vacuous: `addItemToInventory` mutates the item and
 *     returns that same object as the remainder (Farmer.cs L4313, L4345), so `remainder?.Stack !=
 *     item.Stack` (L4418) compares the object with itself — a **partial landing answers false**, and
 *     only a full landing (null remainder) or a `SpecialItem` succeeds;
 *   - a bare `SpecialItem` **is** trashed: the class's ctors never set the `specialItem` flag
 *     (SpecialItem.cs L156-214) — callers set it on plain items (Event.cs L1642, Game1.cs L7532),
 *     and Item.cs L560-563 gates on the flag, not on the class;
 *   - the overnight sale counts only `Object`-nominal items (Game1.cs L8047), pays
 *     `sellToStorePrice(-1) * Stack` (L8049), and clears the bin and `lastItemShipped` after
 *     (L8202-8203);
 *   - a mini-shipping chest folds into the bin before the sale runs (Game1.cs L7970-8000).
 */

import assert from 'node:assert/strict';
import { Item } from '../js/objects/Item.js';
import { Object as StObject } from '../js/objects/Object.js';
import { Inventory } from '../js/objects/Inventory.js';
import { Building } from '../js/buildings/Building.js';
import { ShippingBin } from '../js/buildings/ShippingBin.js';
import { Farmer } from '../js/characters/Farmer.js';
import { FarmWorld } from '../games/harvest-hollow/main.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Stand-ins for the unported classes (nominal `itemType`-tag clauses, per the HoeDirt.js
// L121-125 pattern). Each fake exists only to carry the source's value on `itemType`, which the
// Item.js getter derives from the class name.
// ---------------------------------------------------------------------------------------------

class Furniture extends StObject {}
class Wallpaper extends StObject {}
class Fence extends StObject {}
class SpecialItem extends Item {}
class MeleeWeapon extends Item {}
class Pan extends Item {}
class Slingshot extends Item {}
class Tool extends Item {}
/** `FishingRod.maxTackleUses` (Object.cs L7211) is a static the tackle branch reads off the
 *  constructor — unported, so the fake supplies the constant the way the port documents. */
class FishingRod extends StObject {
  static maxTackleUses = 10;
}
/** A Furniture-kind under a different class name: proves the exclusion clauses read the
 *  `itemType` tag, not the class name (the Item.js getter). */
class Couch extends StObject {
  get itemType() {
    return 'Furniture';
  }
}

/** A location stand-in: `tileSize` for the scaled literals, `farmers` for the lid-open scan
 *  (ShippingBin.cs L79-86). */
function makeLocation(tileSize = 64, farmers = []) {
  return { tileSize, farmers };
}

/** A farm stand-in: `sharedShippingBin` / `lastItemShipped` / `getShippingBin`
 *  (Farm.cs L100-104, L1027-1034). */
function makeFarm() {
  return {
    sharedShippingBin: new Inventory(),
    lastItemShipped: null,
    getShippingBin() {
      return this.sharedShippingBin; // Farm.cs L1033
    },
  };
}

/** A farmer stand-in for the lid scan: the one method `update` calls (ShippingBin.cs L81). */
function makeFarmerBox(x, y, width = 40, height = 30) {
  return {
    getBoundingBox() {
      return { x, y, width, height };
    },
  };
}

/** A player stand-in for `leftClicked`: `ActiveItem` (ShippingBin.cs L184, L188) and `Tile` (L186). */
function makePlayer({ activeItem = null, tx = 0, ty = 0 } = {}) {
  return {
    activeItem,
    tile: { x: tx, y: ty },
  };
}

/** A building stand-in for the `leftClick` loop (GameLocation.cs L8112-8128). */
function makeBuildingStub({ canClick = false, clicked = false } = {}) {
  return {
    canLeftClick() {
      return canClick;
    },
    leftClicked() {
      return clicked;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Item shipping surface (Item.cs L529-627)
// ---------------------------------------------------------------------------------------------

check('Item.sellToStorePrice is salePrice / 2, so the base answers -0.5 (Item.cs L529-533, L538)', () => {
  const item = new Item();
  assert.equal(item.salePrice(), -1); // L538
  assert.equal(item.sellToStorePrice(-1), -0.5); // L532: -1 / 2 — no clamp on the base
});

check('Item.appliesProfitMargins is false on the base (Item.cs L541-545)', () => {
  assert.equal(new Item().appliesProfitMargins(), false); // L544
});

check('Item.canBeTrashed: the specialItem flag gate, not the class (Item.cs L560-563)', () => {
  assert.equal(new Item({ specialItem: true }).canBeTrashed(), false); // L560-563: the flag alone gates
  // Quirk: `SpecialItem`'s ctors never set the flag (SpecialItem.cs L156-214) — callers set it on
  // plain items (Event.cs L1642, Game1.cs L7532). A bare SpecialItem therefore falls through to
  // L570 and is trashed, exactly as the source's field gate answers.
  assert.equal(new SpecialItem().canBeTrashed(), true);
});

check('Item.canBeTrashed: rod / pan / slingshot always, tools never (Item.cs L566-570)', () => {
  assert.equal(new Pan().canBeTrashed(), true); // L566-569
  assert.equal(new Slingshot().canBeTrashed(), true); // L566-569
  assert.equal(new Tool().canBeTrashed(), false); // L570
  assert.equal(new Item().canBeTrashed(), true); // plain items fall through to L570's else
});

check('Item.canBeTrashed: a melee weapon is trashed unless it is a scythe (Item.cs L564-565, L572)', () => {
  const weapon = new MeleeWeapon();
  assert.equal(weapon.canBeTrashed(), true); // no isScythe → duck-typed undefined → trashed
  weapon.isScythe = () => true;
  assert.equal(weapon.canBeTrashed(), false); // L572: !weapon.isScythe()
});

check('Item.canBeShipped is false on the base (Item.cs L617-621)', () => {
  assert.equal(new Item().canBeShipped(), false); // L620
});

check('Item.onDetachedFromParent is the empty stub the overnight sale calls (Item.cs L623-627)', () => {
  // Game1.cs L7996 calls it on every folded chest item; with no Netcode it is the stub it reduces to.
  new Item().onDetachedFromParent(); // must not throw
});

// ---------------------------------------------------------------------------------------------
// Object pricing / shipping (Object.cs)
// ---------------------------------------------------------------------------------------------

check('Object.Name appends " Recipe" when isRecipe (Object.cs L620-634)', () => {
  assert.equal(new StObject({ name: 'Torch' }).name, 'Torch'); // L624-627
  assert.equal(new StObject({ name: 'Torch', isRecipe: true }).name, 'Torch Recipe'); // L628
});

check('Object.Type reads and writes the type field (Object.cs L639-650)', () => {
  const object = new StObject({ type: 'Vegetable' });
  assert.equal(object.type, 'Vegetable'); // L642-645
  object.type = 'Building';
  assert.equal(object.type, 'Building'); // L647-649
});

check('Object.maximumStackSize: three QIDs and tackle stack to 1, everything else to 999 (Object.cs L5708-5723)', () => {
  assert.equal(new StObject({ qualifiedItemId: '(O)79' }).maximumStackSize(), 1); // L5712-5715
  assert.equal(new StObject({ qualifiedItemId: '(O)842' }).maximumStackSize(), 1); // L5712-5715
  assert.equal(new StObject({ qualifiedItemId: '(O)911' }).maximumStackSize(), 1); // L5712-5715
  assert.equal(new StObject({ category: -22 }).maximumStackSize(), 1); // L5717-5720
  assert.equal(new StObject({ qualifiedItemId: '(O)18' }).maximumStackSize(), 999); // L5721
});

check('Object.canBeShipped: a typed, trashed, non-furniture object ships (Object.cs L1624-1632)', () => {
  assert.equal(new StObject({ type: 'Vegetable' }).canBeShipped(), true); // L1627-1629
  assert.equal(new StObject().canBeShipped(), false); // type null → L1627 fails
  assert.equal(new StObject({ type: 'Quest' }).canBeShipped(), false); // L1627: Type != "Quest"
  assert.equal(new StObject({ type: 'Vegetable', bigCraftable: true }).canBeShipped(), false); // L1627
  assert.equal(new StObject({ type: 'Vegetable', specialItem: true }).canBeShipped(), false); // via canBeTrashed (Item.cs L560-563)
});

check('Object.canBeShipped: Furniture and Wallpaper are excluded by nominal clause (Object.cs L1627, L1629)', () => {
  assert.equal(new Furniture({ type: 'Construction' }).canBeShipped(), false); // L1627: !(this is Furniture)
  assert.equal(new Wallpaper({ type: 'Flooring' }).canBeShipped(), false); // L1629: !(this is Wallpaper)
});

check('Object.canBeShipped: the clause reads the itemType tag, not the class name (Object.cs L1627)', () => {
  // Couch is not named Furniture, but it declares the Furniture tag — the exclusion applies
  // exactly as it does to the fake above. A declared tag is the identity contract.
  assert.equal(new Couch({ type: 'Construction' }).canBeShipped(), false);
});

check('Object.sellToStorePrice: quality scales by 0.25 and truncates (Object.cs L7213, L7223)', () => {
  assert.equal(new StObject({ price: 100 }).sellToStorePrice(-1), 100); // L7213: 100 * 1 * 1
  assert.equal(new StObject({ price: 100, quality: 2 }).sellToStorePrice(-1), 150); // L7213: 100 * 1.5
  assert.equal(new StObject({ price: 11, quality: 1 }).sellToStorePrice(-1), 13); // L7213: 11 * 1.25 = 13.75 → (int) truncates to 13
});

check('Object.sellToStorePrice: (O)493 halves after the multipliers (Object.cs L7215-7218)', () => {
  assert.equal(new StObject({ price: 100, qualifiedItemId: '(O)493' }).sellToStorePrice(-1), 50); // L7215-7218
});

check('Object.sellToStorePrice: the difficulty floor applies only to positive prices (Object.cs L7219-7222)', () => {
  assert.equal(new StObject({ price: 10, difficultyModifier: 0.5 }).sellToStorePrice(-1), 5); // L7221: max(1, 5)
  assert.equal(new StObject({ price: 2, difficultyModifier: 0.5 }).sellToStorePrice(-1), 1); // L7221: max(1, 1)
  assert.equal(new StObject({ price: 0, difficultyModifier: 0.5 }).sellToStorePrice(-1), 0); // L7219: not > 0 → no floor
});

check('Object.sellToStorePrice: Fence sells at full price by nominal clause (Object.cs L7205-7208)', () => {
  assert.equal(new Fence({ price: 25 }).sellToStorePrice(-1), 25); // L7205-7208
});

check('Object.sellToStorePrice: the tackle branch scales by remaining uses and truncates (Object.cs L7209-7212)', () => {
  // L7209 gates on `Category == -22`, not on the class — the fake supplies the category the way a
  // real tackle item (FishingRod, unported) carries it.
  const rod = new FishingRod({ price: 100, uses: 3, category: -22 });
  assert.equal(rod.sellToStorePrice(-1), 70); // L7211: 100 * 1 * ((10 - 3) / 10) = 70
  rod.uses = 10;
  assert.equal(rod.sellToStorePrice(-1), 0); // L7211: fully used → 0
});

check('Object.salePrice: the default doubles the price and scales by quality (Object.cs L7275-7283)', () => {
  assert.equal(new StObject({ price: 35 }).salePrice(), 70); // L7277: 35 * 2 * 1
  assert.equal(new StObject({ price: 35, quality: 1 }).salePrice(), 87); // L7277: 70 * 1.25 = 87.5 truncates
});

check('Object.salePrice: a recipe sells at price * 10 (Object.cs L7233-7236)', () => {
  assert.equal(new StObject({ price: 200, isRecipe: true }).salePrice(), 2000); // L7233-7236
});

check('Object.salePrice: the QID table runs its Game1.year <= 1 arms because GAME_YEAR = 1 (Object.cs L7237-7274)', () => {
  assert.equal(new StObject({ qualifiedItemId: '(O)388', price: 999 }).salePrice(), 10); // L7239-7243
  assert.equal(new StObject({ qualifiedItemId: '(O)390', price: 999 }).salePrice(), 20); // L7245-7249
  assert.equal(new StObject({ qualifiedItemId: '(O)382', price: 999 }).salePrice(), 120); // L7251-7255
  assert.equal(new StObject({ qualifiedItemId: '(O)378', price: 999 }).salePrice(), 80); // L7257-7261
  assert.equal(new StObject({ qualifiedItemId: '(O)380', price: 999 }).salePrice(), 150); // L7263-7268
  assert.equal(new StObject({ qualifiedItemId: '(O)384', price: 999 }).salePrice(), 350); // L7270-7274
});

check('Object.salePrice: Fence sells at full price by nominal clause (Object.cs L7229-7232)', () => {
  assert.equal(new Fence({ price: 25 }).salePrice(), 25); // L7229-7232
});

check('Object.appliesProfitMargins: category -74 applies, other categories defer to the base (Object.cs L7288-7295)', () => {
  assert.equal(new StObject({ category: -74 }).appliesProfitMargins(), true); // L7294
  assert.equal(new StObject().appliesProfitMargins(), false); // L7290-7293 → Item.cs L544
  const sapling = new StObject();
  sapling.isSapling = () => true; // unported isSapling, duck-typed per the port's comment
  assert.equal(sapling.appliesProfitMargins(), true); // L7294
});

check('Object.getPriceAfterMultipliers keeps the multiplier at 1 with professions unported (Object.cs L7297-7365)', () => {
  // Every arm (L7323-7362) keys off professions, events or stats — all unported — so the loop's
  // saleMultiplier stays 1 and the bookkeeping lines (L7363, L7365) answer startPrice * 1.
  assert.equal(new StObject({ name: 'Mayonnaise' }).getPriceAfterMultipliers(70), 70); // L7365
});

// ---------------------------------------------------------------------------------------------
// Farmer inventory (Farmer.cs)
// ---------------------------------------------------------------------------------------------

check('Farmer pads its inventory with nulls up to maxItems = 12 (Farmer.cs L601-602, L2072-2075)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.equal(farmer.maxItems, 12); // L601-602
  assert.equal(farmer.items.count, 12); // L2072-2075: padded
  assert.equal(farmer.items.countItemStacks(), 0); // every slot is null
});

check('Farmer.ActiveItem prefers TemporaryItem, then stowed, then the slot (Farmer.cs L1652-1670)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.equal(farmer.activeItem, null); // L1669: empty slot
  const held = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  farmer.temporaryItem = held;
  assert.equal(farmer.activeItem, held); // L1657-1660
  farmer.temporaryItem = null;
  farmer._itemStowed = true;
  assert.equal(farmer.activeItem, null); // L1661-1664
  farmer._itemStowed = false;
});

check('Farmer.ActiveItem setter: null removes, anything else adds at CurrentToolIndex (Farmer.cs L1671-1682)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  const held = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  farmer.activeItem = held; // L1680 → addItemToInventoryAtPosition(item, 0)
  assert.equal(farmer.activeItem, held); // L1665-1668
  assert.equal(farmer.items.items[0], held); // the slot holds it
  farmer.activeItem = null; // L1674-1677: remove the active item
  assert.equal(farmer.activeItem, null); // L1669
  assert.equal(farmer.items.items[0], null); // L5124: the slot is nulled, not shifted
});

check('Farmer.ActiveObject duck-types the `as Object` cast on price (Farmer.cs L1685-1696)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  farmer.activeItem = new StObject({ name: 'Parsnip', price: 35, type: 'Vegetable' });
  assert.equal(farmer.activeObject.name, 'Parsnip'); // L1690: price defined → the cast succeeds
  farmer.activeItem = new Item({ name: 'Nothing' });
  assert.equal(farmer.activeObject, null); // L1690: no price → `as Object` answers null
});

check('Farmer.CurrentItem answers the slot even when it holds a tool (Farmer.cs L1786-1805)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.equal(farmer.currentItem, null); // L1799-1802 is false here; L1803 answers the null slot
  const held = new StObject({ name: 'Parsnip', price: 35, type: 'Vegetable' });
  farmer.items.items[0] = held;
  assert.equal(farmer.currentItem, held); // L1803
});

check('Farmer.removeItemFromInventory nulls the exact slot and leaves the rest (Farmer.cs L5116-5127)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  const a = new StObject({ name: 'A', price: 1, type: 'Vegetable' });
  const b = new StObject({ name: 'B', price: 2, type: 'Vegetable' });
  farmer.items.items[0] = a;
  farmer.items.items[1] = b;
  farmer.removeItemFromInventory(a); // L5120-5124
  assert.equal(farmer.items.items[0], null); // L5124: nulled in place
  assert.equal(farmer.items.items[1], b); // the list keeps its shape
  farmer.removeItemFromInventory(null); // L5117-5118: null answers nothing
  const missing = new StObject({ name: 'C', price: 3, type: 'Vegetable' });
  farmer.removeItemFromInventory(missing); // L5120-5123: not found → no write
  assert.equal(farmer.items.items[2], null);
});

check('Farmer.freeSpotsInInventory counts used stacks against maxItems (Farmer.cs L4799-4807)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.equal(farmer.freeSpotsInInventory(), 12); // L4806: 12 - 0
  farmer.items.items[0] = new StObject({ name: 'A', price: 1, type: 'Vegetable' });
  assert.equal(farmer.freeSpotsInInventory(), 11); // L4806
  for (let i = 0; i < 12; i++) farmer.items.items[i] = new StObject({ name: `S${i}`, price: 1, type: 'Vegetable' });
  assert.equal(farmer.freeSpotsInInventory(), 0); // L4802-4805
});

check('Farmer.getItemReceiveBehavior: SpecialItem needs no space, recipes need none but notify (Farmer.cs L4813-4844)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.deepEqual(farmer.getItemReceiveBehavior(new SpecialItem()), { needsInventorySpace: false, showNotification: false }); // L4815-4820
  assert.deepEqual(farmer.getItemReceiveBehavior(new StObject({ qualifiedItemId: '(O)73' })), { needsInventorySpace: false, showNotification: true }); // L4823-4828
  assert.deepEqual(farmer.getItemReceiveBehavior(new StObject({ qualifiedItemId: '(O)GoldCoin' })), { needsInventorySpace: false, showNotification: false }); // L4829-833
  assert.deepEqual(farmer.getItemReceiveBehavior(new StObject()), { needsInventorySpace: true, showNotification: true }); // L4835-4836
  assert.deepEqual(farmer.getItemReceiveBehavior(new StObject({ isRecipe: true })), { needsInventorySpace: false, showNotification: true }); // L4839-4843
});

check('Farmer.addItemToInventory merges into an existing stack first (Farmer.cs L4304-4322)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  const held = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 3 });
  assert.equal(farmer.addItemToInventory(held), null); // L4341-4344: fully added
  assert.equal(farmer.items.items[0].stack, 3); // L4329: first empty slot took it
  const more = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 5 });
  assert.equal(farmer.addItemToInventory(more), null); // L4341-4344
  assert.equal(farmer.items.items[0].stack, 8); // L4309: merged into the existing stack
  assert.equal(farmer.items.countItemStacks(), 1); // no second slot was taken
});

check('Farmer.addItemToInventory answers the leftover when the inventory is full (Farmer.cs L4324-4345)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  for (let i = 0; i < 12; i++) {
    // Distinct QIDs: nothing stacks with anything, so every slot stays occupied.
    farmer.items.items[i] = new StObject({ name: `S${i}`, qualifiedItemId: `(O)${100 + i}`, price: 1, type: 'Vegetable' });
  }
  const overflow = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 4 });
  const leftover = farmer.addItemToInventory(overflow);
  assert.equal(leftover, overflow); // L4345: the item itself comes back
  assert.equal(leftover.stack, 4); // L4301/L4330: the stack never landed
});

check('Farmer.addItemToInventoryAtPosition: empty slot takes, occupant swaps, stacker absorbs (Farmer.cs L4352-4394)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  const a = new StObject({ name: 'A', qualifiedItemId: '(O)1', price: 1, type: 'Vegetable' });
  assert.equal(farmer.addItemToInventoryAtPosition(a, 3), null); // L4366-4370: empty slot
  assert.equal(farmer.items.items[3], a);
  const b = new StObject({ name: 'B', qualifiedItemId: '(O)2', price: 2, type: 'Vegetable' });
  assert.equal(farmer.addItemToInventoryAtPosition(b, 3), a); // L4372-4378: non-stacking occupant swaps out
  assert.equal(farmer.items.items[3], b);
  const c = new StObject({ name: 'B', qualifiedItemId: '(O)2', price: 2, type: 'Vegetable', stack: 3 });
  assert.equal(farmer.addItemToInventoryAtPosition(c, 3), null); // L4379-4389: stacker absorbs fully
  assert.equal(farmer.items.items[3].stack, 4); // L4380: 1 + 3
});

check('Farmer.addItemToInventoryBool: a partial landing answers false — the vacuous Stack compare (Farmer.cs L4400-4432)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 2 });
  assert.equal(farmer.addItemToInventoryBool(item), true); // L4418: remainder null → success
  assert.equal(farmer.items.items[0].stack, 2);
  // Fill the inventory with distinct items, then hand over a stack that cannot fully land.
  for (let i = 0; i < 12; i++) {
    farmer.items.items[i] = new StObject({ name: `S${i}`, qualifiedItemId: `(O)${200 + i}`, price: 1, type: 'Vegetable' });
  }
  const overflow = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 3 });
  // Quirk: addItemToInventory mutates `item` and returns that same object as the remainder
  // (Farmer.cs L4313, L4345), so L4418's `remainder?.Stack != item.Stack` compares the object
  // against itself → false. The doc comment's "at least partially added" (L4399) is not what the
  // code does: only a full landing (null remainder) or a SpecialItem answers true.
  assert.equal(farmer.addItemToInventoryBool(overflow), false); // L4418: remainder === item → vacuous compare
  assert.equal(overflow.stack, 3); // nothing landed, the stack is untouched
});

check('Farmer.addItemToInventoryBool: null answers false and a non-local farmer never lands (Farmer.cs L4400-4432)', () => {
  const farmer = new Farmer({ tileSize: 64 });
  assert.equal(farmer.addItemToInventoryBool(null), false); // L4402-4405
  farmer.isLocalPlayer = false;
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  assert.equal(farmer.addItemToInventoryBool(item), false); // L4431
  assert.equal(farmer.items.countItemStacks(), 0); // nothing landed
});

// ---------------------------------------------------------------------------------------------
// Building (Building.cs)
// ---------------------------------------------------------------------------------------------

check('Building stores its footprint and construction state (Building.cs L58-77, L221-224)', () => {
  const building = new Building({ tileX: 5, tileY: 6, tilesWide: 2, tilesHigh: 1, daysOfConstructionLeft: 3 });
  assert.equal(building.tileX, 5); // L58-61
  assert.equal(building.tileY, 6); // L62-65
  assert.equal(building.tilesWide, 2); // L66-68 (BuildingData.Size unported → constructor option)
  assert.equal(building.tilesHigh, 1); // L66-68
  assert.equal(building.daysOfConstructionLeft, 3); // L76-77, stored at L223-224
});

check('Building.isMoving flips through the empty move hooks (Building.cs L181-202, L2409-2412)', () => {
  const calls = [];
  class Tracked extends Building {
    onStartMove() {
      calls.push('start'); // L2409-2410: empty in the source; observed here
    }
    onEndMove() {
      calls.push('end'); // L2411-2412
    }
  }
  const building = new Tracked();
  building.setIsMoving(true);
  assert.deepEqual(calls, ['start']); // L187 → L2409-2410
  assert.equal(building.isMoving, true); // L198-201
  building.setIsMoving(true); // same value → no second call
  assert.deepEqual(calls, ['start']);
  building.setIsMoving(false);
  assert.deepEqual(calls, ['start', 'end']); // L196 → L2411-2412
  assert.equal(building.isMoving, false);
});

check('Building.occupiesTile covers the footprint only (Building.cs L2094-2106)', () => {
  const building = new Building({ tileX: 5, tileY: 6, tilesWide: 2, tilesHigh: 1 });
  assert.equal(building.occupiesTile({ tileX: 5, tileY: 6 }), true); // L2101-2103
  assert.equal(building.occupiesTile({ tileX: 6, tileY: 6 }), true); // L2101-2103
  assert.equal(building.occupiesTile({ tileX: 7, tileY: 6 }), false); // L2101: x < leftX + width
  assert.equal(building.occupiesTile({ tileX: 5, tileY: 7 }), false); // L2103: y < topY + height
});

check('Building.getBoundingBox scales the 64px literals by the location tileSize (Building.cs L2153-2156)', () => {
  const scaled = new Building({ tileX: 3, tileY: 4, tilesWide: 2, tilesHigh: 1 });
  scaled.location = makeLocation(16);
  assert.deepEqual(scaled.getBoundingBox(), { x: 48, y: 64, width: 32, height: 16 }); // L2155 literals * 16
  const literal = new Building({ tileX: 3, tileY: 4, tilesWide: 2, tilesHigh: 1 });
  assert.deepEqual(literal.getBoundingBox(), { x: 192, y: 256, width: 128, height: 64 }); // no location → the source's 64 stands
});

check('Building.intersects is a strict rectangle overlap — edge-touching does not count (Building.cs L2158-2182)', () => {
  const building = new Building({ tileX: 0, tileY: 0, tilesWide: 2, tilesHigh: 2 });
  building.location = makeLocation(64); // box (0, 0, 128, 128)
  assert.equal(building.intersects({ x: 64, y: 64, width: 64, height: 64 }), true); // overlap
  assert.equal(building.intersects({ x: 128, y: 0, width: 64, height: 64 }), false); // L2166: Intersects is strict — edges do not touch
});

check('Building.CanLeftClick tests the bounding box; base leftClicked answers false (Building.cs L912-921)', () => {
  const building = new Building({ tileX: 2, tileY: 3, tilesWide: 2, tilesHigh: 1 });
  building.location = makeLocation(64); // box (128, 192, 128, 64)
  assert.equal(building.canLeftClick({ x: 200, y: 200 }), true); // L914-915: inside
  assert.equal(building.canLeftClick({ x: 256, y: 200 }), false); // L914-915: outside (x < 256 fails)
  assert.equal(building.leftClicked(), false); // L918-921
});

check('Building.IsInCurrentLocation degenerates to "has a location" in the one-location demo (Building.cs L361-369)', () => {
  const building = new Building();
  assert.equal(building.isInCurrentLocation(), false); // L364-368: no parent → false
  building.location = makeLocation(64);
  assert.equal(building.isInCurrentLocation(), true); // the demo's single location stands in for the name compare
});

// ---------------------------------------------------------------------------------------------
// ShippingBin lid state (ShippingBin.cs L19-46, L105-156; TemporaryAnimatedSprite.cs)
// ---------------------------------------------------------------------------------------------

check('initLid builds the lid with the source sprite literals (ShippingBin.cs L30-46)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  assert.equal(bin.lid.timer, 0); // TemporaryAnimatedSprite timer, L1731 accrues from 0
  assert.equal(bin.lid.currentParentTileIndex, 0); // frame starts at 0
  assert.equal(bin.lid.pingPongMotion, 0); // L42: motion starts undefined (0), open/close set it
  assert.equal(bin.lid.paused, true); // L38: the lid starts closed and still
  assert.equal(bin.lid.pingPong, true); // L41
  assert.equal(bin.lid.interval, 20); // L36: ms between frame steps
  assert.equal(bin.lid.animationLength, 13); // L37: frames 0..12
  assert.equal(bin.lid.holdLastFrame, true); // L34: inert under ping-pong, kept as state
});

check('initLid scales the open area and records the generation position (ShippingBin.cs L44-45)', () => {
  const at64 = new ShippingBin({ tileX: 10, tileY: 12 });
  at64.location = makeLocation(64);
  at64.initLid();
  assert.deepEqual(at64.lidOpenArea, { x: 576, y: 704, width: 256, height: 192 }); // L44: (10-1)*64, (12-1)*64, 4*64, 3*64
  assert.deepEqual(at64.lidGenerationPosition, { x: 10, y: 12 }); // L45
  const at16 = new ShippingBin({ tileX: 10, tileY: 12 });
  at16.location = makeLocation(16);
  at16.initLid();
  assert.deepEqual(at16.lidOpenArea, { x: 144, y: 176, width: 64, height: 48 }); // the same literals at the demo's tile size
  // The constructor option is the port's answer to `GetParentLocation()` (Building.cs L356-358): a
  // location passed at construction is what `initLid()` reads, so the scaled area needs no re-init.
  const viaOption = new ShippingBin({ tileX: 10, tileY: 12, location: makeLocation(16) });
  assert.deepEqual(viaOption.lidOpenArea, { x: 144, y: 176, width: 64, height: 48 });
  const noLocation = new ShippingBin({ tileX: 10, tileY: 12 });
  assert.deepEqual(noLocation.lidOpenArea, { x: 576, y: 704, width: 256, height: 192 }); // no location → the source's 64px literal stands in
});

check('openShippingBinLid sets motion 1 and unpauses (ShippingBin.cs L105-116)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.openShippingBinLid();
  assert.equal(bin.lid.pingPongMotion, 1); // L113
  assert.equal(bin.lid.paused, false); // L114
});

check('closeShippingBinLid only moves a lid above frame 0 (ShippingBin.cs L118-130)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.closeShippingBinLid(); // frame 0 → the L121 gate refuses
  assert.equal(bin.lid.pingPongMotion, 0); // untouched
  assert.equal(bin.lid.paused, true); // untouched
  bin.lid.currentParentTileIndex = 5;
  bin.closeShippingBinLid();
  assert.equal(bin.lid.pingPongMotion, -1); // L127
  assert.equal(bin.lid.paused, false); // L128
});

check('isShippingBinLidOpen: frame >= 1 open, frame >= 12 fully open (ShippingBin.cs L149-156)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  assert.equal(bin.isShippingBinLidOpen(), false); // L151: 0 >= 1 fails
  bin.lid.currentParentTileIndex = 1;
  assert.equal(bin.isShippingBinLidOpen(), true); // L151: 1 >= 1
  assert.equal(bin.isShippingBinLidOpen(true), false); // L151: 1 >= 12 fails
  bin.lid.currentParentTileIndex = 12;
  assert.equal(bin.isShippingBinLidOpen(true), true); // L151: 12 >= 13 - 1
});

check('tickLid: a paused sprite accrues no timer and moves no frame (TemporaryAnimatedSprite.cs L1685-1688 before L1731)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.tickLid(100); // paused from initLid (L38)
  assert.equal(bin.lid.timer, 0); // the early return at L1685-1688 precedes L1731
  assert.equal(bin.lid.currentParentTileIndex, 0); // L1866 never runs
  // Resume: the frames the unpaused time earns are exactly the frames it steps.
  bin.lid.paused = false;
  bin.lid.pingPongMotion = 1;
  bin.tickLid(25); // timer 25 > 20 → one step, remainder 5 (L1866, L1916)
  assert.equal(bin.lid.currentParentTileIndex, 1);
  assert.equal(bin.lid.timer, 5);
});

check('tickLid: the timer is strict and one tick can step several frames (TemporaryAnimatedSprite.cs L1866, L1916)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.lid.paused = false;
  bin.lid.pingPongMotion = 1;
  bin.tickLid(65); // 65 > 20 → step; 45 > 20 → step; 25 > 20 → step; 5 stops (L1866 strict)
  assert.equal(bin.lid.currentParentTileIndex, 3);
  assert.equal(bin.lid.timer, 5); // L1916: timer -= interval per step
  bin.tickLid(20); // timer 25 → 25 > 20 → step; 5 stops — exactly 20 ms is not enough on its own
  assert.equal(bin.lid.currentParentTileIndex, 4);
});

check('tickLid: the top reversal clamps inside the strip (TemporaryAnimatedSprite.cs L1882-1891)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.lid.paused = false;
  bin.lid.pingPongMotion = 1;
  bin.lid.currentParentTileIndex = 11;
  bin.tickLid(25); // frame 12 — still inside, motion unchanged
  assert.equal(bin.lid.currentParentTileIndex, 12);
  assert.equal(bin.lid.pingPongMotion, 1);
  bin.tickLid(25); // frame would reach 13 → reverse down, clamp to animationLength - 1 (L1884-1886)
  assert.equal(bin.lid.pingPongMotion, -1); // L1884
  assert.equal(bin.lid.currentParentTileIndex, 12); // L1886 net: 13 → 12
});

check('tickLid: the bottom reversal clamps to frame 0 (TemporaryAnimatedSprite.cs L1892-1896)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.lid.paused = false;
  bin.lid.pingPongMotion = -1;
  bin.lid.currentParentTileIndex = 1;
  bin.tickLid(25); // frame 0 — still inside
  assert.equal(bin.lid.currentParentTileIndex, 0);
  assert.equal(bin.lid.pingPongMotion, -1);
  bin.tickLid(25); // frame would reach -1 → reverse up, clamp to 0 (L1894-1896)
  assert.equal(bin.lid.pingPongMotion, 1); // L1894
  assert.equal(bin.lid.currentParentTileIndex, 0); // L1896 net: -1 → 0
});

check('updateShippingBinLid parks the lid at the top and at the bottom (ShippingBin.cs L132-147)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  // Top: fully open and still moving up → pause (L134-137).
  bin.lid.currentParentTileIndex = 12;
  bin.lid.pingPongMotion = 1;
  bin.updateShippingBinLid(0);
  assert.equal(bin.lid.paused, true); // L136
  assert.equal(bin.lid.currentParentTileIndex, 12); // parked
  // Bottom: frame 0 and still moving down → pause (L138-145).
  bin.lid.currentParentTileIndex = 0;
  bin.lid.pingPongMotion = -1;
  bin.lid.paused = false;
  bin.updateShippingBinLid(0);
  assert.equal(bin.lid.paused, true); // L144
  assert.equal(bin.lid.currentParentTileIndex, 0); // parked
});

check('update() opens the lid for a farmer in the open area and closes it when none is (ShippingBin.cs L66-96)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  // Open area at ts 64: (576, 704, 256, 192) — a box at (600, 720) is inside it.
  bin.location = makeLocation(64, [makeFarmerBox(600, 720)]);
  bin.update(0.03); // 30 ms > interval 20 → one frame up
  assert.equal(bin.lid.pingPongMotion, 1); // L83 → L113
  assert.equal(bin.lid.paused, false); // L83 → L114
  assert.equal(bin.lid.currentParentTileIndex, 1); // L91 → the sprite tick
  // No farmer → close (L87-90): motion -1, unpause, descend from frame 1.
  bin.location.farmers = [];
  bin.update(0.03); // timer 10 + 30 = 40 → two steps? no: 40 > 20 → step to 0... see below
  assert.equal(bin.lid.pingPongMotion, -1); // L87-90 → L127
  assert.equal(bin.lid.paused, false); // L128
  assert.equal(bin.lid.currentParentTileIndex, 0); // 1 → 0 (the second step would hit the bottom pause)
});

check('update() re-inits the lid when the building moves (ShippingBin.cs L76, L95)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.location = makeLocation(64);
  bin.lid.currentParentTileIndex = 7; // mid-animation state
  bin.tileX = 20; // the tiles moved
  bin.update(0.016);
  assert.equal(bin.lid.currentParentTileIndex, 0); // L95 → initLid rebuilt the state
  assert.deepEqual(bin.lidGenerationPosition, { x: 20, y: 12 }); // L45 re-recorded
  assert.deepEqual(bin.lidOpenArea, { x: 19 * 64, y: 11 * 64, width: 256, height: 192 }); // L44 at the new tile
});

// ---------------------------------------------------------------------------------------------
// ShippingBin interaction (ShippingBin.cs L158-196, L259-285, L293-304)
// ---------------------------------------------------------------------------------------------

check('canLeftClick: the hit rect is the footprint shifted up one tile and extended (ShippingBin.cs L174-180)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12, tilesWide: 2, tilesHigh: 1 });
  bin.location = makeLocation(64);
  // Hit rect: x 640..768, y (12*64 - 64) = 704 .. 704 + 64 + 64 = 832.
  assert.equal(bin.canLeftClick({ x: 700, y: 750 }), true); // L179: inside
  assert.equal(bin.canLeftClick({ x: 700, y: 700 }), false); // L177: above the shifted rect
  assert.equal(bin.canLeftClick({ x: 700, y: 832 }), false); // L178: Contains is strict on the far edge
  assert.equal(bin.canLeftClick({ x: 639, y: 750 }), false); // L176: left of the footprint
  assert.equal(bin.canLeftClick({ x: 768, y: 750 }), false); // L176: right of the footprint (2 wide)
});

check('leftClicked ships a shippable active item within 2 tiles and consumes the click (ShippingBin.cs L182-196)', () => {
  const farm = makeFarm();
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.farm = farm;
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  // Distance from (10.5, 12): a farmer at (10, 12) is 0.5 away → ships.
  const player = makePlayer({ activeItem: item, tx: 10, ty: 12 });
  assert.equal(bin.leftClicked(player), true); // L193: consumed
  assert.equal(player.activeItem, null); // L188: the setter with null removed it
  assert.equal(farm.sharedShippingBin.items[0], item); // L190
  assert.equal(farm.lastItemShipped, item); // L191
});

check('leftClicked gates: distance > 2, unshippable item, or no farm all fall through (ShippingBin.cs L184-195)', () => {
  const farm = makeFarm();
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.farm = farm;
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  // (13, 12) is 2.5 from (10.5, 12) → the L186 distance gate fails.
  assert.equal(bin.leftClicked(makePlayer({ activeItem: item, tx: 13, ty: 12 })), false); // L195 → Building.cs L918-921
  assert.equal(farm.sharedShippingBin.countItemStacks(), 0);
  // An unshippable item fails L185-186 even in range.
  assert.equal(bin.leftClicked(makePlayer({ activeItem: new Item({ name: 'Rock' }), tx: 10, ty: 12 })), false);
  // No farm fails the L186 farm gate.
  const farmless = new ShippingBin({ tileX: 10, tileY: 12 });
  assert.equal(farmless.leftClicked(makePlayer({ activeItem: item, tx: 10, ty: 12 })), false);
  // A null active item fails the L185 null-conditional.
  assert.equal(bin.leftClicked(makePlayer({ activeItem: null, tx: 10, ty: 12 })), false);
});

check('shipItem pulls the item out of the farmer, into the bin, and halts empty hands (ShippingBin.cs L158-172)', () => {
  const farm = makeFarm();
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.farm = farm;
  const farmer = new Farmer({ tileSize: 64 });
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  farmer.addItemToInventory(item);
  let halted = 0;
  farmer.halt = () => {
    halted += 1; // L169: Halt keeps the farmer still
  };
  bin.shipItem(item, farmer);
  assert.equal(farmer.items.items[0], null); // L162: removed from the inventory
  assert.equal(farm.sharedShippingBin.items[0], item); // L163
  assert.equal(farm.lastItemShipped, item); // L165
  assert.equal(halted, 1); // L166-170: ActiveItem null → halt
  // A null item does nothing (L160-161).
  bin.shipItem(null, farmer);
  assert.equal(farm.sharedShippingBin.countItemStacks(), 1);
});

check('shipItem with no farm does nothing instead of throwing (ShippingBin.cs L163-165)', () => {
  // The source null-guards L163 (`farm?.GetShippingBin(who).Add(i)`) but not the very next line
  // (L165 `farm.lastItemShipped = i`), so a null farm is a NullReferenceException there. This port
  // guards the whole method instead: with no bin to ship into, the item stays in the farmer's
  // inventory — pulling it out first would silently lose it (see the shipItem docblock).
  const bin = new ShippingBin({ tileX: 10, tileY: 12 }); // farm defaults to null (ShippingBin.js L43)
  const farmer = new Farmer({ tileSize: 64 });
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  farmer.addItemToInventory(item);
  let halted = 0;
  farmer.halt = () => {
    halted += 1;
  };
  bin.shipItem(item, farmer); // must not throw
  assert.equal(farmer.items.items[0], item); // L162 never ran: the item stays put
  assert.equal(halted, 0); // L166-170 never ran
});

check('showShipment early-outs without a farm and is otherwise a cited stub (ShippingBin.cs L198-203)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.showShipment(new StObject({ name: 'Parsnip', price: 35 })); // farm null → L200-203 return
  bin.farm = makeFarm();
  bin.showShipment(new StObject({ name: 'Parsnip', price: 35 }), false); // L204-256 stripped
});

check('doAction keeps the front-row tile gate and the facing halt; the menu path is stripped (ShippingBin.cs L259-285)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12, tilesWide: 2 });
  const calls = [];
  const who = {
    facingDirection: 1, // L277: FacingDirection == 1
    halt() {
      calls.push('halt'); // L279: Halt kept as player state
    },
  };
  // Front row: tileX..tileX+1 at tileY (L261).
  assert.equal(bin.doAction({ x: 10, y: 12 }, who), false); // the menu is stripped → the port answers false
  assert.deepEqual(calls, ['halt']); // L277-280 still ran
  // Off the front row: no halt, still false.
  calls.length = 0;
  assert.equal(bin.doAction({ x: 12, y: 12 }, who), false); // L261: x > tileX + 1
  assert.deepEqual(calls, []);
  assert.equal(bin.doAction({ x: 10, y: 13 }, who), false); // L261: y != tileY
  // Under construction: the L261 gate refuses.
  bin.daysOfConstructionLeft = 2;
  assert.equal(bin.doAction({ x: 10, y: 12 }, who), false);
  assert.deepEqual(calls, []);
});

check('shouldDrawLid gates on isMoving, the lid and construction (ShippingBin.cs L293-304)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  assert.equal(bin.shouldDrawLid(), true); // L295, L298: not moving, lid exists, built
  bin.setIsMoving(true);
  assert.equal(bin.shouldDrawLid(), false); // L295: !isMoving
  bin.setIsMoving(false);
  bin.daysOfConstructionLeft = 1;
  assert.equal(bin.shouldDrawLid(), false); // L298: daysOfConstructionLeft <= 0
});

check('resetLocalState keeps an existing lid and re-inits only a missing one (ShippingBin.cs L53-64)', () => {
  const bin = new ShippingBin({ tileX: 10, tileY: 12 });
  bin.lid.currentParentTileIndex = 7;
  bin.resetLocalState();
  assert.equal(bin.lid.currentParentTileIndex, 7); // L56-59: kept
  bin.lid = null;
  bin.resetLocalState();
  assert.equal(bin.lid.currentParentTileIndex, 0); // L60-63: re-inited
  assert.ok(bin.lid != null);
});

// ---------------------------------------------------------------------------------------------
// Farm + overnight sale (Farm.cs L1027-1050; Game1.cs L7963-8062, L8202-8203)
// ---------------------------------------------------------------------------------------------

check('FarmWorld.getShippingBin answers the shared bin (Farm.cs L1027-1034)', () => {
  const world = new FarmWorld({ seed: 1 });
  assert.equal(world.getShippingBin(null), world.sharedShippingBin); // L1033: teams unported → shared
});

check('FarmWorld.shipItem pulls, adds, records and halts (Farm.cs L1036-1050)', () => {
  const world = new FarmWorld({ seed: 1 });
  const farmer = new Farmer({ tileSize: 64 });
  const item = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable' });
  farmer.addItemToInventory(item);
  let halted = 0;
  farmer.halt = () => {
    halted += 1; // L1047
  };
  world.shipItem(item, farmer);
  assert.equal(farmer.items.items[0], null); // L1040
  assert.equal(world.sharedShippingBin.items[0], item); // L1041
  assert.equal(world.lastItemShipped, item); // L1043
  assert.equal(halted, 1); // L1044-1048
  world.shipItem(null, farmer); // L1038-1039: null does nothing
  assert.equal(world.sharedShippingBin.countItemStacks(), 1);
});

check('the overnight sale pays Object-nominal items only and clears the bin after (Game1.cs L8035-8062, L8202-8203)', () => {
  const world = new FarmWorld({ seed: 1 });
  const coinsBefore = world.coins;
  // Two Object-nominal items and one plain Item: the plain one is skipped exactly where the
  // source's `item2 is Object obj` (L8047) skips it — duck-typed on `price` in the port.
  const parsnip = new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 3 });
  const fish = new StObject({ name: 'Smallmouth Bass', qualifiedItemId: '(O)147', price: 40, type: 'Fish', stack: 2 });
  const rock = new Item({ name: 'Stone' }); // no price → skipped
  world.sharedShippingBin.add(parsnip);
  world.sharedShippingBin.add(fish);
  world.sharedShippingBin.add(rock);
  world.lastItemShipped = parsnip;
  const summary = world.advanceDay();
  // L8049 pays `sellToStorePrice(-1) * Stack` — the raw price (Object.cs L7213), NOT the doubled
  // `salePrice` (L7277): parsnip 35 * 3 = 105, bass 40 * 2 = 80.
  assert.equal(summary.sold, 185); // L8049, L8061
  assert.equal(world.coins, coinsBefore + 185); // L8061: player.Money += total
  assert.equal(world.lastItemShipped, null); // L8202
  assert.equal(world.sharedShippingBin.count, 0); // L8203: the bin is cleared
  assert.equal(world.day, 2); // the day advanced after the sale
});

check('a mini-shipping chest folds into the bin before the sale runs (Game1.cs L7963-8005)', () => {
  const world = new FarmWorld({ seed: 1 });
  const coinsBefore = world.coins;
  // A fake chest with the MiniShippingBin marker (L7970), a null slot and two priced items.
  const chest = {
    specialChestType: 'MiniShippingBin', // L7970: the gate
    items: new Inventory([new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 2 }), null]),
    clearNulls() {
      this.items.removeEmptySlots(); // Chest.cs L1025-1028, called at L7972
    },
  };
  world.objects.set('71_14', chest); // the objects dictionary (GameLocation.cs L296, tileKey)
  const summary = world.advanceDay();
  // The fold (L7992-8000) moved the stack into the bin, then the sale paid 35 * 2 = 70 at the raw
  // price (Object.cs L7213 via Game1.cs L8049).
  assert.equal(summary.sold, 70); // L8049 via the folded item
  assert.equal(world.coins, coinsBefore + 70); // L8061
  assert.equal(chest.items.count, 0); // L8000: chest.Items.Clear()
  assert.equal(world.sharedShippingBin.count, 0); // L8203: cleared after the sale
});

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed += 1;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);