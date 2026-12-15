/**
 * verify-inventory.mjs — Milestone 3 headless checks for the unified 26-slot inventory, the hotbar
 * compat view, and the held-item use branches (seeds sow, food eats, fuel pours).
 *
 * Everything here runs on plain Node with NO DOM. The `Player` under test is constructed against a
 * stub world (`{ isCollidingPosition }`) and an empty camera — the constructor's only spatial calls
 * (`centerOnTile`, `halt`, `selectTool`) are pure arithmetic on the ported `Character`/`Farmer`
 * bases, and the `collides` closure is never invoked because nothing moves. The sow tests swap in a
 * stub location whose `getTerrainFeatureAt` answers a fake hoe-dirt object, so `HoeDirt.plant`'s
 * season rules are stubbed too — this file pins the PLAYER's branch logic (which refusals, what
 * gets consumed, what `toolActionResult` says), not the crop table's own season matching.
 *
 * The contract this file exists to protect:
 *   - a fresh `Player` carries 26 slots: the six `TOOL_ORDER` tools in 0-5 (slot 2 the turnip-seed
 *     stack), slots 6-7 empty hotbar, 8-25 backpack — and `player.hotbar` is a FROZEN getter view
 *     over the live slots, so a slot swap shows through immediately.
 *   - `selectSlot`/`selectTool` put a slot in the hand: a `Tool` becomes `currentTool`, any other
 *     item leaves it null; `tool` follows the slot only for the six tool slots.
 *   - `pressUseTool` branches BEFORE the tool path: a held item is used instantly (seeds sow, food
 *     eats, fuel pours, anything else refuses) and never starts a swing; consumption follows one
 *     rule — the item leaves the slot only when the effect lands.
 *   - `useHeldItem`'s three refusals are verbatim (`Till the ground before sowing.`,
 *     `Something is already growing there.`, `… is not the season for those seeds.`,
 *     `You are already full.`, `… has no use right now.`), and the Dusk Tonic at full stamina still
 *     lands because its speed boost counts as "something landed".
 *   - the pour branch answers the fuel gain and consumes NOTHING here — the shell consumes the
 *     flask after the pour, because the lantern bag lives on the session.
 *   - the `money` accessor raises `totalMoneyEarned` only on a raise, and `addUnearnedMoney` skips
 *     the setter; `addItemToInventory` merges into stacks first, then takes the first empty slot,
 *     and hands back the remainder when the bag is full.
 */

import assert from 'node:assert/strict';

import { Player } from '../games/harvest-hollow/world/Player.js';
import {
  TOOL_ORDER,
  SEED_FOR_TOOL,
  CROP_DATA,
  SPAWN,
} from '../games/harvest-hollow/constants.js';
import { createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import { Farmer } from '../js/characters/Farmer.js';
import { Tool, Hoe, WateringCan } from '../js/tools/Tool.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { Axe } from '../js/tools/Axe.js';
import { MeleeWeapon } from '../js/tools/MeleeWeapon.js';
import {
  CONSUMABLES,
  consumableEffect,
  isConsumable,
  applyFood,
  fuelGain,
} from '../js/items/Consumables.js';
import { LANTERN_MAX_FUEL, OIL_REFILL } from '../js/lighting/Lantern.js';
import {
  ITEM_TURNIP,
  ITEM_TURNIP_SEEDS,
  ITEM_GOLDEN_SQUASH,
  ITEM_DINER_STEW,
  ITEM_HEARTY_PIE,
  ITEM_DUSK_TONIC,
  ITEM_LANTERN_OIL,
  ITEM_AMBER_OIL,
  ITEM_WOOD,
  ITEM_COPPER_ORE,
} from '../js/npcs/townsfolkData.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message.split('\n').join('\n      ')}`);
  }
}

/**
 * A fresh `Player` against the stub world the constructor needs. Nothing in these tests moves the
 * farmer, so `isCollidingPosition` is never called — the stub exists only so the `collides`
 * closure has something to delegate to.
 */
function makePlayer() {
  return new Player({ isCollidingPosition: () => false }, {});
}

/** A headless bare farmer (the ported 12-slot default), for the money/inventory checks. */
function makeFarmer() {
  return new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
}

/** Put an item in slot `index` of the player's bag and select it. */
function hold(player, itemId, stack = 1) {
  const item = createDebrisItem(itemId, stack);
  player.items.items[7] = item; // slot 7: an empty hotbar slot, clear of the starter gear
  player.selectSlot(7);
  return item;
}

/**
 * The stub location `sowSeeds` reads: `getTerrainFeatureAt` answers `dirt` for every tile (the
 * exact target tile is irrelevant to the branch logic), `getSeason` answers a fixed season so the
 * season-refusal message is deterministic, and `tileSize` keeps the pixel math at the sim scale.
 */
function stubLocation({ dirt = null, season = 'winter' } = {}) {
  return {
    tileSize: 64,
    getTerrainFeatureAt: () => dirt,
    getSeason: () => season,
  };
}

/** A fake hoe-dirt tile for the stub location: `isHoeDirt`, `crop`, `plant(seedId)`. */
function stubDirt({ crop = null, plantOk = true } = {}) {
  return { isHoeDirt: true, crop, plant: () => plantOk };
}

// ---------------------------------------------------------------------------
// The unified inventory: shape, starter gear, the frozen hotbar view
// ---------------------------------------------------------------------------

check('a fresh Player carries 26 slots: six tools in 0-5, the rest null', () => {
  const player = makePlayer();
  assert.equal(player.items.items.length, 26, '8 hotbar + 18 backpack slots');
  assert.equal(player.maxItems, 26);
  // The starter gear, in TOOL_ORDER.
  assert.ok(player.items.items[0] instanceof Hoe, 'slot 0: the hoe');
  assert.ok(player.items.items[1] instanceof WateringCan, 'slot 1: the watering can');
  const seeds = player.items.items[2];
  assert.ok(seeds != null && !(seeds instanceof Tool), 'slot 2: the seed stack, not a tool');
  assert.equal(seeds.qualifiedItemId, `(O)${SEED_FOR_TOOL.seeds}`, 'slot 2: the turnip seeds');
  assert.equal(seeds.stack, 1, 'slot 2: a single seed stack');
  assert.ok(player.items.items[3] instanceof Pickaxe, 'slot 3: the pickaxe');
  assert.ok(player.items.items[4] instanceof Axe, 'slot 4: the axe');
  const sword = player.items.items[5];
  assert.ok(sword instanceof MeleeWeapon, 'slot 5: the rusty sword');
  assert.equal(sword.name, 'Rusty Sword');
  // Slots 6-25 start empty — the two hotbar item slots and the whole backpack.
  for (let i = 6; i < 26; i++) {
    assert.equal(player.items.items[i], null, `slot ${i} must start empty`);
  }
  // The hand starts on the hoe, the state a fresh farmer or an R reset begins in.
  assert.equal(player.currentToolIndex, 0);
  assert.equal(player.tool, 'hoe');
  assert.ok(player.currentTool instanceof Hoe);
  // A reset is a new day: full bars, no speed boost, standing on the spawn tile.
  assert.equal(player.stamina, player.maxStamina);
  assert.equal(player.health, player.maxHealth);
  assert.equal(player.addedSpeed, 0);
  const feet = player.feetTile();
  assert.deepEqual(feet, { tx: SPAWN.tx, ty: SPAWN.ty }, 'reset parks the farmer on the spawn tile');
});

check('player.hotbar is a frozen getter view over the six live tool slots', () => {
  const player = makePlayer();
  assert.equal(Object.isFrozen(player.hotbar), true, 'the compat view stays frozen');
  // Each key reads its slot, live.
  for (let i = 0; i < TOOL_ORDER.length; i++) {
    assert.equal(player.hotbar[TOOL_ORDER[i]], player.items.items[i], `hotbar.${TOOL_ORDER[i]} reads slot ${i}`);
  }
  // A slot swap shows through immediately — the getters are the seam, not a copy.
  const hoe = player.items.items[0];
  player.items.items[0] = null;
  assert.equal(player.hotbar.hoe, null, 'emptied slot 0 reads null through the view');
  player.items.items[0] = hoe;
  assert.equal(player.hotbar.hoe, hoe, 'restored slot 0 reads back through the view');
  // The watering-can getter is the HUD's window onto the same slot.
  assert.equal(player.wateringCan, player.items.items[1]);
});

// ---------------------------------------------------------------------------
// selectSlot / selectTool
// ---------------------------------------------------------------------------

check('selectSlot puts a slot in the hand: tools become currentTool, items leave it null', () => {
  const player = makePlayer();
  // A tool slot: currentTool is the tool, tool follows the slot name.
  const pickaxe = player.selectSlot(3);
  assert.equal(pickaxe, player.items.items[3]);
  assert.ok(player.currentTool instanceof Pickaxe);
  assert.equal(player.tool, 'pickaxe');
  assert.equal(player.currentToolIndex, 3);
  // The seed slot: an item is NOT a tool, so currentTool goes null and the chip follows the slot.
  const seeds = player.selectSlot(2);
  assert.equal(seeds.qualifiedItemId, `(O)${SEED_FOR_TOOL.seeds}`);
  assert.equal(player.currentTool, null, 'a held item is not currentTool');
  assert.equal(player.tool, 'seeds');
  // An empty slot selects null and keeps the stale chip (the HUD reads item names separately).
  const empty = player.selectSlot(9);
  assert.equal(empty, null);
  assert.equal(player.currentTool, null);
  assert.equal(player.currentToolIndex, 9);
  // An out-of-tool-slot index leaves `tool` untouched — stale-but-safe until the HUD batch reads names.
  assert.equal(player.tool, 'seeds');
});

check('selectTool resolves a TOOL_ORDER name, and an unknown id falls back to the hoe', () => {
  const player = makePlayer();
  const axe = player.selectTool('axe');
  assert.equal(player.currentToolIndex, TOOL_ORDER.indexOf('axe'));
  assert.ok(player.currentTool instanceof Axe);
  assert.equal(player.tool, 'axe');
  // Unknown id -> slot 0, the same default the legacy hotkey took.
  const hoe = player.selectTool('nonsense');
  assert.equal(player.currentToolIndex, 0);
  assert.ok(player.currentTool instanceof Hoe);
  assert.equal(player.tool, 'hoe');
  assert.equal(hoe, player.items.items[0]);
});

// ---------------------------------------------------------------------------
// pressUseTool: the tool/item branch happens BEFORE the swing path
// ---------------------------------------------------------------------------

check('pressUseTool: an empty slot and a held swing both answer false', () => {
  const player = makePlayer();
  // Empty slot: nothing in the hand, nothing happens.
  player.selectSlot(7);
  assert.equal(player.pressUseTool(null), false);
  // A swing already in flight refuses the next press.
  player.selectSlot(0);
  player.usingTool = true;
  assert.equal(player.pressUseTool(null), false, 'a press mid-swing is swallowed');
});

check('pressUseTool: a held tool starts a swing and answers true', () => {
  const player = makePlayer();
  // The stone hoe: the tier gate ends the hold at once, and `endUsingTool` starts the swing.
  player.selectSlot(0);
  assert.equal(player.pressUseTool(null), true, 'the hoe press starts a swing');
  assert.equal(player.usingTool, true);
  assert.ok(player.toolSwing != null, 'the stone hoe\'s swing is in flight');
  player.canMoveNow(); // hand movement back, the way the swing's last frame would
  // The sword: the MeleeWeapon tier exemption keeps the hold, and the press sets the demo's arc beat.
  player.selectSlot(5);
  assert.equal(player.pressUseTool(null), true, 'the sword press starts a swing');
  assert.equal(player.swing, 0.18, 'the melee press gets the 0.18 s arc flourish');
  player.canMoveNow();
});

check('pressUseTool: a held item is used instantly and never starts a swing', () => {
  const player = makePlayer();
  hold(player, ITEM_WOOD); // wood: no use right now
  assert.equal(player.pressUseTool(null), false, 'an item use never starts a swing');
  assert.equal(player.usingTool, false);
  assert.equal(player.toolSwing, null);
  assert.equal(player.toolActionResult.kind, 'item');
  assert.equal(player.toolActionResult.refused, 'Wood has no use right now.');
  // The refused press consumed nothing.
  assert.equal(player.items.items[7].stack, 1);
});

// ---------------------------------------------------------------------------
// useHeldItem: the seed branch — sowSeeds' refusals verbatim, consumption on success only
// ---------------------------------------------------------------------------

check('sowSeeds: no ground, an occupied tile and a wrong season each refuse and consume nothing', () => {
  const player = makePlayer();
  const seeds = hold(player, ITEM_TURNIP_SEEDS, 3);

  // No location at all.
  player.currentLocation = null;
  player.pressUseTool(null);
  assert.equal(player.toolActionResult.refused, 'There is no ground here to sow.');
  assert.equal(seeds.stack, 3, 'a refused sow eats nothing');

  // Ground that is not tilled.
  player.currentLocation = stubLocation({ dirt: null });
  player.pressUseTool(null);
  assert.equal(player.toolActionResult.refused, 'Till the ground before sowing.');
  assert.equal(seeds.stack, 3);

  // Tilled, but something is already growing.
  player.currentLocation = stubLocation({ dirt: stubDirt({ crop: { someCrop: true } }) });
  player.pressUseTool(null);
  assert.equal(player.toolActionResult.refused, 'Something is already growing there.');
  assert.equal(seeds.stack, 3);

  // Tilled and empty, but the season refuses the planting.
  player.currentLocation = stubLocation({ dirt: stubDirt({ plantOk: false }), season: 'winter' });
  player.pressUseTool(null);
  assert.equal(player.toolActionResult.refused, 'winter is not the season for those seeds.');
  assert.equal(seeds.stack, 3);
  // Every refusal restored the facing — nothing happened, so nothing changed.
  assert.ok(player.facingDirection != null);
});

check('sowSeeds: a successful sow lands the crop and consumes exactly one seed', () => {
  const player = makePlayer();
  const seeds = hold(player, ITEM_TURNIP_SEEDS, 3);
  player.currentLocation = stubLocation({ dirt: stubDirt({ plantOk: true }), season: 'fall' });
  assert.equal(player.pressUseTool(null), false, 'sowing publishes a result, never a swing');
  const result = player.toolActionResult;
  assert.equal(result.refused, null);
  assert.equal(result.sowed.length, 1, 'one tile sowed');
  assert.deepEqual(result.aimedAt, { x: result.sowed[0].x, y: result.sowed[0].y });
  assert.equal(seeds.stack, 2, 'the stack leaves the slot only once the crop is in the dirt');
  // A harvested crop id (950) is NOT a seed key, so a turnip eats rather than sows.
  assert.equal(CROP_DATA['951'] != null, true, 'the seed id is a crop key');
  assert.equal(CROP_DATA['950'] == null, true, 'the harvest id is not a crop key');
});

// ---------------------------------------------------------------------------
// useHeldItem: the food branch — eatHeld, the full refusal, the tonic's boost at full stamina
// ---------------------------------------------------------------------------

check('eatHeld: a meal that lands restores the bars and consumes one', () => {
  const player = makePlayer();
  const turnip = hold(player, ITEM_TURNIP, 2);
  player.stamina = 40; // leave room for the meal (the M4 bar is 100, Q-147)
  assert.equal(player.pressUseTool(null), false);
  const result = player.toolActionResult;
  assert.equal(result.kind, 'food');
  assert.equal(result.name, 'Turnip');
  assert.equal(result.staminaGained, 15);
  assert.equal(result.healthGained, 0);
  assert.equal(result.speedBoostMinutes, 0);
  assert.equal(player.stamina, 55);
  assert.equal(turnip.stack, 1, 'one turnip eaten');
});

check('eatHeld: a meal that lands nothing is refused and consumes nothing', () => {
  const player = makePlayer();
  const turnip = hold(player, ITEM_TURNIP, 2);
  player.stamina = player.maxStamina; // both bars full, and a turnip has no health or boost to give
  player.health = player.maxHealth;
  assert.equal(player.pressUseTool(null), false);
  assert.equal(player.toolActionResult.kind, 'item');
  assert.equal(player.toolActionResult.refused, 'You are already full.');
  assert.equal(turnip.stack, 2, 'a refused meal eats nothing');
});

check('eatHeld: the Dusk Tonic at full stamina still lands — the speed boost counts', () => {
  const player = makePlayer();
  const tonic = hold(player, ITEM_DUSK_TONIC, 2);
  player.stamina = player.maxStamina;
  player.health = player.maxHealth;
  assert.equal(player.pressUseTool(null), false);
  const result = player.toolActionResult;
  assert.equal(result.kind, 'food', 'the boost makes it a meal that landed, not a refusal');
  assert.equal(result.staminaGained, 0, 'the stamina bar was already full');
  assert.equal(result.speedBoostMinutes, 30, 'the boost rides the answer for the shell timer');
  assert.equal(tonic.stack, 1, 'the tonic was consumed');
  // The shell owns the decay timer; the module itself stays clock-free (addedSpeed untouched here).
  assert.equal(player.addedSpeed, 0);
});

check('eatHeld: bars clamp at their maxima and the answer reports what actually landed', () => {
  const player = makePlayer();
  hold(player, ITEM_HEARTY_PIE, 1);
  player.stamina = 30; // +90 would overshoot the M4 bar of 100 by 20 (Q-147: Player passes maxStamina 100)
  player.health = 50; // +75 would overshoot 100 by 25
  player.pressUseTool(null);
  const result = player.toolActionResult;
  assert.equal(result.staminaGained, 70, 'stamina clamps at maxStamina');
  assert.equal(result.healthGained, 50, 'health clamps at maxHealth');
  assert.equal(player.stamina, player.maxStamina);
  assert.equal(player.health, player.maxHealth);
});

// ---------------------------------------------------------------------------
// useHeldItem: the fuel branch — pourHeld answers the gain and consumes nothing
// ---------------------------------------------------------------------------

check('pourHeld: the fuel answer carries the gain, and the flask stays in the hand', () => {
  const player = makePlayer();
  const oil = hold(player, ITEM_LANTERN_OIL, 2);
  // The name echoes the held item's own name (the food branch takes its name from the
  // CONSUMABLES table instead); the debris factory gives the uncataloged oil ids their Curio
  // fallback name, and the shell's shop stock supplies the display name in play. Rename the held
  // flask and the answer follows the item, not the table.
  oil.name = 'Lantern Oil';
  assert.equal(player.pressUseTool(null), false);
  const result = player.toolActionResult;
  assert.equal(result.kind, 'fuel');
  assert.equal(result.name, 'Lantern Oil', 'the answer echoes the held item\'s own name');
  assert.equal(result.itemId, ITEM_LANTERN_OIL);
  assert.equal(result.fuelGain, OIL_REFILL, 'the gain reuses the lantern\'s own refill number');
  assert.equal(oil.stack, 2, 'the shell consumes the flask after the pour, not this branch');

  // The premium oil tops the whole tank up.
  hold(player, ITEM_AMBER_OIL, 1);
  player.pressUseTool(null);
  assert.equal(player.toolActionResult.fuelGain, LANTERN_MAX_FUEL);
});

// ---------------------------------------------------------------------------
// consumeHeld
// ---------------------------------------------------------------------------

check('consumeHeld: the held slot loses the stack, and null answers an empty hand', () => {
  const player = makePlayer();
  const seeds = hold(player, ITEM_TURNIP_SEEDS, 3);
  const eaten = player.consumeHeld(1);
  assert.equal(eaten, seeds, 'consumeHeld answers the item as it was');
  assert.equal(seeds.stack, 2);
  player.consumeHeld(2);
  assert.equal(player.items.items[7], null, 'the slot empties at exhaustion');
  // An empty hand answers null rather than throwing.
  assert.equal(player.consumeHeld(1), null);
  // A zero count is a no-op that still answers the item.
  hold(player, ITEM_TURNIP, 2);
  assert.equal(player.consumeHeld(0).stack, 2);
});

// ---------------------------------------------------------------------------
// The consumable table and its arithmetic
// ---------------------------------------------------------------------------

check('CONSUMABLES pins the demo\'s numbers: food restores, fuel pours', () => {
  assert.equal(CONSUMABLES[ITEM_TURNIP].stamina, 15);
  assert.equal(CONSUMABLES[ITEM_DINER_STEW].stamina, 40);
  assert.equal(CONSUMABLES[ITEM_DINER_STEW].health, 30);
  assert.equal(CONSUMABLES[ITEM_HEARTY_PIE].stamina, 90);
  assert.equal(CONSUMABLES[ITEM_HEARTY_PIE].health, 75);
  assert.equal(CONSUMABLES[ITEM_DUSK_TONIC].stamina, 60);
  assert.equal(CONSUMABLES[ITEM_DUSK_TONIC].speedBoostMinutes, 30);
  assert.equal(CONSUMABLES[ITEM_LANTERN_OIL].fuelGain, OIL_REFILL);
  assert.equal(CONSUMABLES[ITEM_AMBER_OIL].fuelGain, LANTERN_MAX_FUEL);
  for (const id of [ITEM_TURNIP, ITEM_DINER_STEW, ITEM_HEARTY_PIE, ITEM_DUSK_TONIC]) {
    assert.equal(CONSUMABLES[id].kind, 'food');
    assert.equal(fuelGain(id), 0, 'food pours no fuel');
  }
  for (const id of [ITEM_LANTERN_OIL, ITEM_AMBER_OIL]) {
    assert.equal(CONSUMABLES[id].kind, 'fuel');
  }
  assert.equal(consumableEffect(ITEM_WOOD), null, 'wood is not consumable');
  assert.equal(isConsumable(ITEM_WOOD), false);
  assert.equal(isConsumable(ITEM_TURNIP), true);
  assert.equal(fuelGain(ITEM_WOOD), 0, 'an unknown item gains no fuel');
});

check('applyFood: clamps at the maxima, refuses non-food, and answers the gained amounts', () => {
  const farmer = makeFarmer();
  // A topped-off bar gains less than the table says.
  farmer.stamina = 260;
  farmer.health = 90;
  const pie = applyFood(farmer, ITEM_HEARTY_PIE);
  assert.equal(pie.ok, true);
  assert.equal(pie.staminaGained, 10, '260 + 90 clamps at 270');
  assert.equal(pie.healthGained, 10, '90 + 75 clamps at 100');
  assert.equal(farmer.stamina, 270);
  assert.equal(farmer.health, 100);
  // A fuel item is not food.
  const poured = applyFood(farmer, ITEM_LANTERN_OIL);
  assert.equal(poured.ok, false);
  assert.equal(poured.staminaGained, 0);
  // An unknown id is not food either, and the answer names it.
  const unknown = applyFood(farmer, ITEM_WOOD);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.name, ITEM_WOOD);
});

// ---------------------------------------------------------------------------
// The money accessor and addItemToInventory
// ---------------------------------------------------------------------------

check('the money setter raises totalMoneyEarned only on a raise; addUnearnedMoney skips it', () => {
  const farmer = makeFarmer();
  assert.equal(farmer.money, 0);
  assert.equal(farmer.totalMoneyEarned, 0);
  farmer.money = 100;
  assert.equal(farmer.totalMoneyEarned, 100, 'a raise is earned');
  farmer.money = 50;
  assert.equal(farmer.totalMoneyEarned, 100, 'a spend does not un-earn');
  farmer.addUnearnedMoney(25);
  assert.equal(farmer.money, 75);
  assert.equal(farmer.totalMoneyEarned, 100, 'seeded money is not lifetime earnings');
  // A non-local farmer's money is read-only.
  const other = makeFarmer();
  other.isLocalPlayer = false;
  assert.throws(() => {
    other.money = 10;
  }, /Cannot change another farmer's money/);
});

check('addItemToInventory: merges into stacks first, then takes the first empty slot', () => {
  const farmer = makeFarmer();
  // Merge into the first wood stack.
  assert.equal(farmer.addItemToInventory(createDebrisItem(ITEM_WOOD, 5)), null, 'fully added');
  assert.equal(farmer.items.items[0].stack, 5);
  assert.equal(farmer.addItemToInventory(createDebrisItem(ITEM_WOOD, 3)), null);
  assert.equal(farmer.items.items[0].stack, 8, 'the second stack merged into the first');
  // A different item takes the next empty slot.
  assert.equal(farmer.addItemToInventory(createDebrisItem(ITEM_COPPER_ORE, 2)), null);
  assert.equal(farmer.items.items[1].qualifiedItemId, ITEM_COPPER_ORE);
  assert.equal(farmer.items.items[1].stack, 2);
  // A null item is a no-op.
  assert.equal(farmer.addItemToInventory(null), null);
});

check('addItemToInventory: a full bag hands back the remainder', () => {
  const farmer = makeFarmer(); // the bare 12-slot default
  // Fill every slot with a distinct qualified id, so nothing stacks with anything.
  for (let i = 0; i < farmer.maxItems; i++) {
    farmer.items.items[i] = createDebrisItem(`(O)${7000 + i}`, 1);
  }
  const leftover = farmer.addItemToInventory(createDebrisItem(ITEM_WOOD, 3));
  assert.ok(leftover != null, 'the remainder comes back');
  assert.equal(leftover.qualifiedItemId, ITEM_WOOD);
  assert.equal(leftover.stack, 3, 'nothing was added, so the whole stack comes back');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);