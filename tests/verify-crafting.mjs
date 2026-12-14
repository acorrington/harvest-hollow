/**
 * verify-crafting.mjs — Crafting-phase checks for `js/crafting/CraftingRecipe.js` (the port of
 * `StardewValley/CraftingRecipe.cs`, 634 lines, plus the `ArgUtility.cs` parsing helpers it reads
 * through), the recipe-data surface of `js/characters/Farmer.js` (`getItemCount`,
 * `getItemCountInList`, `knowsRecipe`, the skill helpers, and the three recipe dictionaries), and
 * the `Item.consumeStack` / `Inventory.removeEmptySlots` surfaces those methods rely on.
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it
 * does not belong in this file. `Source Code/StardewValley/CraftingRecipe.cs` is cited as
 * `CraftingRecipe.cs`, `Source Code/StardewValley/ArgUtility.cs` as `ArgUtility.cs`, and
 * `Item.cs` / `Farmer.cs` / `Inventory.cs` by name.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - the constructor's output loop writes `numberProducedPerCraft` **inside** the loop
 *     (CraftingRecipe.cs L131), so with several output pairs the **last** pair's count wins;
 *   - the single-argument constructor resolves `isCookingRecipe` from the static cooking
 *     dictionary (L81), and an unknown recipe name falls back to `"Torch"` — the name itself is
 *     re-read from the crafting table (L103-104);
 *   - the ingredient loop's `recipeList.Add` (L125) **throws** on a duplicate key in C#; the
 *     port's `Map.set` overwrites instead — a documented divergence (`references/quirks.md`),
 *     pinned here so the difference stays visible;
 *   - `consumeIngredients`'s backpack loop does **not** clamp `toRemove` to the stack (L284),
 *     unlike its own additional-materials loop (L310) and `ConsumeAdditionalIngredients` (L392,
 *     L417). For any stack of 1+ the two forms agree — `consumeStack` answers `null` for any
 *     `amount >= Stack` (Item.cs L658-670) — so the missing clamp is only observable when the
 *     matched stack reads as **0**: the unclamped form clears the slot without consuming anything,
 *     the clamped form's `Math.Min(..., 0)` hands `consumeStack(0)`, a no-op that keeps the slot;
 *   - a negative `required_count` (malformed data) hands `consumeStack` a negative amount, and
 *     `Stack -= amount` with a negative amount **inflates** the stack (Item.cs L668) — both forms
 *     do this identically;
 *   - the backpack is never swept in `consumeIngredients` (only the additional inventories are,
 *     L323-326), so an exhausted backpack slot stays `null` in the list;
 *   - `getCraftableCount` counts only `is Object` items (L470, L479) — the port answers the type
 *     test nominally (`Object` and `StackItem` count, the base `Item` does not), answers **-1**
 *     for an empty `recipeList` (L458), and divides with integer semantics (L485);
 *   - `getItemCountInList` walks **forward** (Farmer.cs L3259) while `consumeIngredients` and
 *     `getCraftableCount` walk **backwards** (L280, L468) — the direction is pinned per method
 *     because the source mixes them;
 *   - `getItemCountInList` has **no `is Object` gate** (Farmer.cs L3261 matches via
 *     `ItemMatchesForCrafting`, whose registry arm compares `QualifiedItemId` on any `Item`
 *     shape — Item.cs L187 defines it on the base class), so a base `Item` counts there while
 *     `getCraftableCount` (L470, L479) rejects it — the two counts disagree on purpose;
 *   - `knowsRecipe` strips a trailing `" Recipe"` (Farmer.cs L5617-5620), checks crafting keys
 *     first, and answers the cooking keys' result when the crafting keys lack the name (L5621-5624);
 *   - `ItemMatchesForCrafting`'s registry arm (L372-376) is answered without a registry by the
 *     bare-id `(O)` qualification rule — the same rule `getCraftableCount` applies at L464-467 —
 *     so a bare `'395'` matches `'(O)395'` but never a dash id, which keeps its form;
 *   - the `-777` wildcard (L264-271) accepts exactly the four seasonal wild seeds
 *     `(O)495`-`(O)498` and nothing else.
 */

import assert from 'node:assert/strict';
import { CraftingRecipe, WILD_SEED_SPECIAL_CATEGORY } from '../js/crafting/CraftingRecipe.js';
import { Farmer } from '../js/characters/Farmer.js';
import { Inventory } from '../js/objects/Inventory.js';
import { Item, StackItem } from '../js/objects/Item.js';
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

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** A farmer holding `items`, with the recipe dictionaries the constructor seed reads. */
function makeFarmer(items = [], options = {}) {
  const farmer = new Farmer({ items: new Inventory(items), ...options });
  return farmer;
}

/** An `Object`-shaped ingredient (counts for `getCraftableCount`'s `is Object` gate, L470). */
function objectItem(qualifiedItemId, stack = 1, category = 0, extra = {}) {
  return new StObject({ qualifiedItemId, itemId: qualifiedItemId.replace('(O)', ''), stack, category, name: 'Test', ...extra });
}

/** A `StackItem`-shaped ingredient — the demo's stackable stand-in, also `is Object` in the source. */
function stackItem(qualifiedItemId, stack = 1, category = 0, extra = {}) {
  return new StackItem({ qualifiedItemId, itemId: qualifiedItemId.replace('(O)', ''), stack, category, name: 'Test', ...extra });
}

/** A bare `Item` — must NOT count for `getCraftableCount` (L470, L479). */
function plainItem(qualifiedItemId, stack = 1, category = 0) {
  return new Item({ qualifiedItemId, itemId: qualifiedItemId.replace('(O)', ''), stack, category, name: 'Test' });
}

/** An `IInventory` stand-in for the additional-materials lists (a chest's contents, L300). */
function container(items = []) {
  return new Inventory(items);
}

/** Register a raw recipe entry and clear it after `fn` — the static dictionaries are shared. */
function withRecipes(raw, fn, { cooking = false, cookingRaw = null } = {}) {
  CraftingRecipe.craftingRecipes.set('TestRecipe', raw);
  if (cooking) CraftingRecipe.cookingRecipes.set('TestRecipe', cookingRaw ?? raw);
  try {
    return fn();
  } finally {
    CraftingRecipe.craftingRecipes.delete('TestRecipe');
    CraftingRecipe.cookingRecipes.delete('TestRecipe');
  }
}

// ---------------------------------------------------------------------------
// The constructor: parsing, the Torch fallback, the output-count quirk
// ---------------------------------------------------------------------------

check('the single-argument constructor resolves isCookingRecipe from the cooking dictionary (CraftingRecipe.cs L81)', () => {
  // L81: `: this(name, cookingRecipes.ContainsKey(name))`.
  withRecipes('Wood 1//495 1', () => {
    assert.equal(new CraftingRecipe('TestRecipe').isCookingRecipe, false, 'absent from the cooking table → false (L81)');
  });
  withRecipes('Wood 1//495 1', () => {
    assert.equal(new CraftingRecipe('TestRecipe').isCookingRecipe, true, 'present in the cooking table → true (L81)');
  }, { cooking: true });
});

check('the dictionary lookup prefers cooking when flagged, else crafting, else Torch (CraftingRecipe.cs L93-104)', () => {
  // L93-100: cooking first when flagged, then crafting. L101-104: the Torch fallback re-reads
  // the name from the crafting table.
  CraftingRecipe.craftingRecipes.set('Torch', 'Wood 1//495 1');
  try {
    const fallback = new CraftingRecipe('DoesNotExist');
    assert.equal(fallback.name, 'Torch', 'L103: the name becomes "Torch"');
    assert.equal(fallback.itemToProduce[0], '495', 'L104: info comes from the crafting table');

    // A cooking flag with no cooking entry falls through to the crafting table (L93 → L97).
    const flagged = new CraftingRecipe('Torch', true);
    assert.equal(flagged.isCookingRecipe, true, 'L90: the flag is kept as given');
    assert.equal(flagged.itemToProduce[0], '495', 'L97-100: the crafting entry is used when cooking lacks it');

    // When both tables hold the name and the flag is cooking, the cooking entry wins (L93-96).
    CraftingRecipe.cookingRecipes.set('Torch', 'Stone 1//80 1');
    try {
      const preferred = new CraftingRecipe('Torch', true);
      assert.equal(preferred.itemToProduce[0], '80', 'L93-96: the cooking entry is read first');
    } finally {
      CraftingRecipe.cookingRecipes.delete('Torch');
    }
  } finally {
    CraftingRecipe.craftingRecipes.delete('Torch');
  }
});

check('the ingredient and output fields parse as space-separated pairs (CraftingRecipe.cs L106-132)', () => {
  withRecipes('Wood 5 Stone 3//495 2', () => {
    const recipe = new CraftingRecipe('TestRecipe');
    // L122-126: fields[0] split on spaces, paired (id, count); fields[2] the same for outputs.
    assert.equal(recipe.recipeList.get('Wood'), 5);
    assert.equal(recipe.recipeList.get('Stone'), 3);
    assert.deepEqual(recipe.itemToProduce, ['495'], 'L130');
    assert.equal(recipe.numberProducedPerCraft, 2, 'L131');
  });
  withRecipes('Wood//495', () => {
    const recipe = new CraftingRecipe('TestRecipe');
    // L125: a lone trailing id takes `GetInt(..., 1)`'s default.
    assert.equal(recipe.recipeList.get('Wood'), 1, 'L125: the default count is 1');
    assert.equal(recipe.numberProducedPerCraft, 1, 'L131: the default count is 1');
  });
});

check('the output loop is last-count-wins (CraftingRecipe.cs L128-132)', () => {
  withRecipes('Wood 1//495 2 496 3', () => {
    const recipe = new CraftingRecipe('TestRecipe');
    assert.deepEqual(recipe.itemToProduce, ['495', '496'], 'L130: every pair pushes its id');
    // L131 runs inside the loop, so the last pair's count overwrites the earlier ones.
    assert.equal(recipe.numberProducedPerCraft, 3, 'L131: the LAST pair wins, not the first');
  });
});

check('bigCraftable reads field 3 only for crafting recipes (CraftingRecipe.cs L121)', () => {
  // L121: `bigCraftable = !isCookingRecipe && ArgUtility.GetBool(fields, 3)`.
  withRecipes('Wood 1//495 1/true', () => {
    assert.equal(new CraftingRecipe('TestRecipe', false).bigCraftable, true, 'L121: crafting reads field 3');
    assert.equal(new CraftingRecipe('TestRecipe', true).bigCraftable, false, 'L121: cooking never sets it');
  });
  withRecipes('Wood 1//495 1/notabool', () => {
    assert.equal(new CraftingRecipe('TestRecipe', false).bigCraftable, false, 'ArgUtility.cs L365-372: an unparseable bool is the default');
  });
});

check('the display name takes the tokenizable field, else the raw output string (CraftingRecipe.cs L117, L134)', () => {
  // L117: the display-name field sits at index 4 for cooking, 5 for crafting. L134: blank or
  // missing falls to `itemData?.DisplayName ?? rawOutputItems`, and the registry stub answers
  // null, so the raw output string is the fallback.
  withRecipes('Wood 1//495 1//My Lamp', () => {
    // fields: ['Wood 1', '', '495 1', '', 'My Lamp'] — index 5 is missing, so crafting falls back.
    assert.equal(new CraftingRecipe('TestRecipe', false).displayName, '495 1', 'L134: raw output fallback');
  });
  withRecipes('Wood 1//495 1///My Lamp', () => {
    // fields: ['Wood 1', '', '495 1', '', '', 'My Lamp'] — index 5 carries the name for crafting.
    assert.equal(new CraftingRecipe('TestRecipe', false).displayName, 'My Lamp', 'L134: the tokenizable text wins');
  });
  withRecipes('Wood 1//495 1//My Dish', () => {
    // fields: ['Wood 1', '', '495 1', '', 'My Dish'] — index 4 carries the name for cooking.
    assert.equal(new CraftingRecipe('TestRecipe', true).displayName, 'My Dish', 'L117 + L134: cooking reads index 4');
  });
  withRecipes('Wood 1//495 1', () => {
    assert.equal(new CraftingRecipe('TestRecipe').description, '', 'L135: the registry stub leaves the "" default');
  });
});

check('timesCrafted seeds from the farmer dictionary, defaulting to 0 (CraftingRecipe.cs L136-139)', () => {
  const farmer = makeFarmer();
  farmer.craftingRecipes.set('TestRecipe', 7);
  withRecipes('Wood 1//495 1', () => {
    assert.equal(new CraftingRecipe('TestRecipe', false, farmer).timesCrafted, 7, 'L136-139: the seeded count');
    assert.equal(new CraftingRecipe('TestRecipe', false).timesCrafted, 0, 'L138: no farmer → the not-found default');
  });
});

check('a duplicate ingredient key overwrites in the port where the source throws (CraftingRecipe.cs L125)', () => {
  // Documented divergence (`references/quirks.md`): `Dictionary.Add` throws on a duplicate key;
  // `Map.set` overwrites. Pinned so the difference stays visible.
  withRecipes('Wood 5 Wood 2//495 1', () => {
    const recipe = new CraftingRecipe('TestRecipe');
    assert.equal(recipe.recipeList.get('Wood'), 2, 'L125: the port keeps the LAST value (source throws)');
  });
});

check('getIndexOfMenuView answers the first produced id or "-1" (CraftingRecipe.cs L150-157)', () => {
  withRecipes('Wood 1//495 1 496 2', () => {
    assert.equal(new CraftingRecipe('TestRecipe').getIndexOfMenuView(), '495', 'L156');
  });
  withRecipes('Wood 1//', () => {
    // fields[2] is blank → `TryGet` fails (L112-116) → `rawOutputItems = ""` → no outputs.
    assert.equal(new CraftingRecipe('TestRecipe').getIndexOfMenuView(), '-1', 'L152-155: the empty sentinel');
  });
});

// ---------------------------------------------------------------------------
// Farmer: getItemCount / getItemCountInList / knowsRecipe / the skill helpers
// ---------------------------------------------------------------------------

check('getItemCount sums matching stacks over the backpack, null-safe (Farmer.cs L3250-3267)', () => {
  // No `is Object` gate here (contrast `getCraftableCount`, L470/L479): the match is
  // `ItemMatchesForCrafting` (L3261), whose registry arm compares `QualifiedItemId` on ANY `Item`
  // shape — the base `Item` counts too, via the bare-id `(O)` rule. So 3 + 4 + 9 = 16.
  const farmer = makeFarmer([objectItem('(O)395', 3), null, objectItem('(O)395', 4), plainItem('(O)395', 9)]);
  // L3259-3263: forward walk, null slots skipped, every match contributes its full Stack.
  assert.equal(farmer.getItemCount('395'), 16, 'L3263: 3 + 4 + 9 — the base Item counts (no class gate)');
  assert.equal(farmer.getItemCount('999'), 0, 'L3266: nothing matches');
  // L3261 + L364: a category number matches the category arm.
  const categorized = makeFarmer([objectItem('(O)1', 2, -79)]);
  assert.equal(categorized.getItemCount('-79'), 2, 'L364: the category arm');
});

check('getItemCountInList walks a supplied list forward and sums stacks (Farmer.cs L3256-3267)', () => {
  const farmer = makeFarmer();
  const list = [objectItem('(O)395', 2), null, objectItem('(O)395', 5)];
  assert.equal(farmer.getItemCountInList(list, '395'), 7, 'L3259-3263: forward walk, null-safe');
  assert.equal(farmer.getItemCountInList([], '395'), 0, 'L3266: an empty list');
});

check('knowsRecipe strips " Recipe", checks crafting first, then cooking (Farmer.cs L5615-5626)', () => {
  const farmer = makeFarmer();
  farmer.craftingRecipes.set('Torch', 0);
  farmer.cookingRecipes.set('Parsnip Soup', 0);
  assert.equal(farmer.knowsRecipe('Torch'), true, 'L5625: a crafting key is known');
  assert.equal(farmer.knowsRecipe('Torch Recipe'), true, 'L5617-5620: the suffix is stripped first');
  assert.equal(farmer.knowsRecipe('Parsnip Soup'), true, 'L5623: the cooking keys answer when crafting lacks the name');
  assert.equal(farmer.knowsRecipe('Parsnip Soup Recipe'), true, 'L5617-5620 + L5623');
  assert.equal(farmer.knowsRecipe('Nope'), false, 'L5623: neither table has it');
});

check('the skill helpers map index ↔ name exactly (Farmer.cs L7177-7217)', () => {
  const farmer = makeFarmer();
  farmer.farmingLevel = 6;
  farmer.miningLevel = 4;
  farmer.fishingLevel = 3;
  farmer.foragingLevel = 5;
  farmer.luckLevel = 2;
  farmer.combatLevel = 7;
  // L7179-7188: the switch arms.
  assert.equal(farmer.getUnmodifiedSkillLevel(0), 6, 'L7181');
  assert.equal(farmer.getUnmodifiedSkillLevel(3), 4, 'L7182');
  assert.equal(farmer.getUnmodifiedSkillLevel(1), 3, 'L7183');
  assert.equal(farmer.getUnmodifiedSkillLevel(2), 5, 'L7184');
  assert.equal(farmer.getUnmodifiedSkillLevel(5), 2, 'L7185');
  assert.equal(farmer.getUnmodifiedSkillLevel(4), 7, 'L7186');
  assert.equal(farmer.getUnmodifiedSkillLevel(9), 0, 'L7187: the `_ =>` arm');
  // L7193-7202: the name table.
  assert.equal(Farmer.getSkillNameFromIndex(0), 'Farming');
  assert.equal(Farmer.getSkillNameFromIndex(3), 'Mining');
  assert.equal(Farmer.getSkillNameFromIndex(1), 'Fishing');
  assert.equal(Farmer.getSkillNameFromIndex(2), 'Foraging');
  assert.equal(Farmer.getSkillNameFromIndex(5), 'Luck');
  assert.equal(Farmer.getSkillNameFromIndex(4), 'Combat');
  assert.equal(Farmer.getSkillNameFromIndex(9), '', 'L7201: the `_ =>` arm');
  // L7207-7216: the reverse table, case-insensitive.
  assert.equal(Farmer.getSkillNumberFromName('farming'), 0);
  assert.equal(Farmer.getSkillNumberFromName('MINING'), 3, 'L7207: `name.ToLower()`');
  assert.equal(Farmer.getSkillNumberFromName('fishing'), 1);
  assert.equal(Farmer.getSkillNumberFromName('foraging'), 2);
  assert.equal(Farmer.getSkillNumberFromName('luck'), 5);
  assert.equal(Farmer.getSkillNumberFromName('combat'), 4);
  assert.equal(Farmer.getSkillNumberFromName('alchemy'), -1, 'L7215: the `_ =>` arm');
});

// ---------------------------------------------------------------------------
// ItemMatchesForCrafting and the -777 wildcard
// ---------------------------------------------------------------------------

check('ItemMatchesForCrafting: null, category, wildcard, and the (O) qualification arm (CraftingRecipe.cs L358-378)', () => {
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(null, '395'), false, 'L360-363');
  // L364-367: the category arm — `Category.ToString() == item_id`.
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)1', 1, -79), '-79'), true, 'L364-367');
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)1', 1, -79), '-80'), false, 'L364: a different category');
  // L368-371: the wildcard arm.
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)495', 1), '-777'), true, 'L368-371');
  // L372-376, answered by the bare-id (O) rule: a bare id qualifies, a dash id keeps its form.
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)395', 1), '395'), true, 'L372-376: bare id → (O)395');
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)395', 1), '(O)395'), true, 'L373: already qualified');
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)395', 1), '396'), false, 'L377: a different id');
  // A dash id keeps its form (L372-376: no `(O)` is prepended), so the matching item carries the
  // dash-form qualifiedItemId itself — `(O)-5` is a different identity and does not match `-5`.
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('-5', 1), '-5'), true, 'L372-376: a dash id is not qualified');
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)-5', 1), '-5'), false, 'L372-376: the qualified form is a different identity');
  assert.equal(CraftingRecipe.ItemMatchesForCrafting(objectItem('(O)395', 1), '-5'), false, 'L372-376: the dash form never gains (O)');
});

check('isThereSpecialIngredientRule accepts exactly the four wild seeds for -777 (CraftingRecipe.cs L264-271)', () => {
  assert.equal(WILD_SEED_SPECIAL_CATEGORY, -777, 'L16');
  for (const id of ['(O)495', '(O)496', '(O)497', '(O)498']) {
    assert.equal(CraftingRecipe.isThereSpecialIngredientRule(objectItem(id, 1), '-777'), true, `L266: ${id}`);
  }
  assert.equal(CraftingRecipe.isThereSpecialIngredientRule(objectItem('(O)499', 1), '-777'), false, 'L266: not one of the four');
  assert.equal(CraftingRecipe.isThereSpecialIngredientRule(objectItem('(O)495', 1), '395'), false, 'L266: the rule only fires for -777');
  assert.equal(CraftingRecipe.isThereSpecialIngredientRule(null, '-777'), false, 'L266: a null item matches no id');
});

// ---------------------------------------------------------------------------
// doesFarmerHaveIngredientsInInventory / DoesFarmerHaveAdditionalIngredientsInInventory
// ---------------------------------------------------------------------------

check('doesFarmerHaveIngredientsInInventory checks the backpack, then the extra list (CraftingRecipe.cs L159-180)', () => {
  const recipe = withRecipes('395 5//495 1', () => new CraftingRecipe('TestRecipe'));
  const enough = makeFarmer([objectItem('(O)395', 5)]);
  assert.equal(recipe.doesFarmerHaveIngredientsInInventory(enough), true, 'L164-168: 5 >= 5');
  const short = makeFarmer([objectItem('(O)395', 3)]);
  assert.equal(recipe.doesFarmerHaveIngredientsInInventory(short), false, 'L177: 3 < 5');
  // L169-176: the extra list covers the shortfall.
  assert.equal(recipe.doesFarmerHaveIngredientsInInventory(short, [objectItem('(O)395', 2)]), true, 'L171-175');
  assert.equal(recipe.doesFarmerHaveIngredientsInInventory(makeFarmer(), [objectItem('(O)395', 5)]), true, 'L171: an empty backpack + a full list');
  assert.equal(recipe.doesFarmerHaveIngredientsInInventory(makeFarmer(), [objectItem('(O)395', 4)]), false, 'L177: still short');
});

check('DoesFarmerHaveAdditionalIngredientsInInventory runs the same check over a pair list (CraftingRecipe.cs L335-356)', () => {
  const farmer = makeFarmer([objectItem('(O)395', 3)]);
  const pairs = [
    ['395', 3], // satisfied by the backpack (L340-344)
    ['396', 1], // not held anywhere (L353)
  ];
  assert.equal(CraftingRecipe.DoesFarmerHaveAdditionalIngredientsInInventory(farmer, pairs), false, 'L353');
  assert.equal(
    CraftingRecipe.DoesFarmerHaveAdditionalIngredientsInInventory(farmer, [['395', 3], ['396', 1]], [objectItem('(O)396', 1)]),
    true,
    'L347-351: the extra list covers the second pair',
  );
  assert.equal(CraftingRecipe.DoesFarmerHaveAdditionalIngredientsInInventory(farmer, []), true, 'L355: no pairs');
});

// ---------------------------------------------------------------------------
// consumeIngredients: the unclamped backpack loop, the swept containers
// ---------------------------------------------------------------------------

check('consumeIngredients consumes exactly, and exhausts a short stack to a null slot (CraftingRecipe.cs L273-293)', () => {
  // Exact: stack 5, need 3 → 2 remain, slot kept (L284-286).
  const exact = makeFarmer([objectItem('(O)395', 5)]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(exact);
  });
  assert.equal(exact.items.items[0].stack, 2, 'L284-286: 5 - 3');

  // Short: stack 2, need 3 → the whole slot dies (consumeStack answers null, L286).
  const short = makeFarmer([objectItem('(O)395', 2)]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(short);
  });
  assert.equal(short.items.items[0], null, 'L286: consumeStack(3) on a stack of 2 answers null');
  // The backpack is never swept here (contrast L323-326): the dead slot stays in the list, so the
  // slot count is unchanged (the constructor's null padding, Farmer.js L408-410, keeps it at 12).
  assert.equal(short.items.count, 12, 'the null slot stays — no sweep (contrast L323-326)');
});

check('consumeIngredients walks the backpack backwards and stops at the requirement (CraftingRecipe.cs L280-291)', () => {
  // Two stacks of the same ingredient, need 3: the backwards walk (L280) hits the LAST slot
  // first, consumes 3 from it, and breaks — the earlier slot is untouched.
  const farmer = makeFarmer([objectItem('(O)395', 2), objectItem('(O)395', 5)]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(farmer);
  });
  assert.equal(farmer.items.items[0].stack, 2, 'L280: the first slot was never reached');
  assert.equal(farmer.items.items[1].stack, 2, 'L284-286: 5 - 3 from the last slot');
});

check('consumeIngredients pulls from the containers only when the backpack fell short (CraftingRecipe.cs L294-331)', () => {
  // Backpack satisfied → the container is untouched (L294-297).
  const full = makeFarmer([objectItem('(O)395', 5)]);
  const untouched = container([objectItem('(O)395', 5)]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(full, [untouched]);
  });
  assert.equal(untouched.items[0].stack, 5, 'L294-297: foundInBackpack skips the containers');

  // Backpack short → the container is clamped (L310) and swept when a slot dies (L323-326).
  const short = makeFarmer([objectItem('(O)395', 1)]);
  const chest = container([objectItem('(O)395', 2), null]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(short, [chest]);
  });
  assert.equal(short.items.items[0], null, 'L284-286: the backpack stack died first');
  // The chest stack (2) was exhausted by min(2, 2) = 2 (L310-312), so the slot went null — and
  // the sweep (L323-326) then removed BOTH nulls, leaving the list empty (hence `count === 0`,
  // and `items[0]` reads `undefined` rather than `null`).
  assert.equal(chest.items.length, 0, 'L310-312 + L323-326: the exhausted slot and the pre-existing null were both swept');
  assert.equal(chest.count, 0, 'L323-326: the sweep removed the dead slot and the pre-existing null');

  // A null container is skipped (L301-304).
  const empty = makeFarmer();
  const secondChest = container([objectItem('(O)395', 3)]);
  withRecipes('395 3//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(empty, [null, secondChest]);
  });
  assert.equal(secondChest.items.length, 0, 'L301-304: the null entry was skipped, the real chest ran and was swept');
  assert.equal(secondChest.count, 0, 'L323-326: the exhausted slot was swept');
});

check('the unclamped backpack loop clears a zero-stack slot the clamped loop would keep (CraftingRecipe.cs L284 vs L310)', () => {
  // The pinned divergence: a stack that reads 0 (the port's getter floors negatives, Item.js
  // L101-103) meets `toRemove = required_count` unclamped (L284) → `consumeStack(positive)`
  // answers null (Item.cs L664-667) → the slot is cleared without consuming anything.
  const zeroed = makeFarmer([objectItem('(O)395', 0)]);
  zeroed.items.items[0]._stack = -3; // reads as 0 through the getter (Item.cs Stack clamps)
  withRecipes('395 2//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(zeroed);
  });
  assert.equal(zeroed.items.items[0], null, 'L284-286: the unclamped form clears the zero-stack slot');

  // The clamped form (L310) hands `consumeStack(0)` — a no-op that keeps the slot (Item.cs
  // L660-663) — so the requirement survives and the walk moves on.
  const clampedFarmer = makeFarmer([]);
  const clampedChest = container([objectItem('(O)395', 0)]);
  clampedChest.items[0]._stack = -3;
  withRecipes('395 2//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(clampedFarmer, [clampedChest]);
  });
  assert.equal(clampedChest.items[0].stack, 0, 'L310: min(2, 0) = 0 → consumeStack(0) keeps the slot');
  assert.equal(clampedChest.count, 1, 'L323-326: nothing was removed, so no sweep ran');
});

check('a negative requirement inflates the stack in both consume forms (CraftingRecipe.cs L284, Item.cs L668)', () => {
  // Malformed data: a negative recipe count hands `consumeStack` a negative amount, and
  // `Stack -= amount` with a negative amount adds (Item.cs L668). Both forms do this
  // identically — `Math.Min(negative, stack)` is the negative itself.
  const farmer = makeFarmer([objectItem('(O)395', 2)]);
  withRecipes('395 -2//495 1', () => {
    new CraftingRecipe('TestRecipe').consumeIngredients(farmer);
  });
  assert.equal(farmer.items.items[0].stack, 4, 'L284-286 + Item.cs L668: 2 - (-2) = 4 — the stack grew');
});

// ---------------------------------------------------------------------------
// ConsumeAdditionalIngredients: the clamped static sibling
// ---------------------------------------------------------------------------

check('ConsumeAdditionalIngredients clamps both loops and walks the pair list backwards (CraftingRecipe.cs L380-441)', () => {
  // Clamped backpack loop (L392): stack 5, need 3 → 2 remain.
  const farmer = makeFarmer([objectItem('(O)395', 5)]);
  CraftingRecipe.ConsumeAdditionalIngredients(farmer, [['395', 3]], null);
  assert.equal(farmer.items.items[0].stack, 2, 'L392-394: min(3, 5) = 3');

  // Backwards pair walk (L382): with two pairs on the same ingredient, the LAST pair runs
  // first. Pairs (395→2) and (395→3) over one stack of 4: backwards takes 3 first (stack 1),
  // then the pair needing 2 exhausts the slot to null.
  const shared = makeFarmer([objectItem('(O)395', 4)]);
  CraftingRecipe.ConsumeAdditionalIngredients(shared, [['395', 2], ['395', 3]], null);
  assert.equal(shared.items.items[0], null, 'L382 + L392-394: the last pair (3) runs first, then (2) exhausts');

  // The container loop clamps too (L417) and sweeps only when a slot died (L430-433).
  const emptyFarmer = makeFarmer([]);
  const chest = container([objectItem('(O)395', 4), null]);
  CraftingRecipe.ConsumeAdditionalIngredients(emptyFarmer, [['395', 2]], [chest]);
  assert.equal(chest.items[0].stack, 2, 'L417-419');
  assert.equal(chest.count, 2, 'L430-433: no slot died, so no sweep');
});

// ---------------------------------------------------------------------------
// getCraftableCount: the is-Object gate, the -1 sentinel, integer division
// ---------------------------------------------------------------------------

check('getCraftableCount counts only Object-shaped items and divides per ingredient (CraftingRecipe.cs L456-492)', () => {
  // Wood 5 → 2 crafts from 11 wood; Stone 3 → 1 craft from 4 stone. The minimum wins (L486-489).
  const recipe = withRecipes('395 5 396 3//495 1', () => new CraftingRecipe('TestRecipe'));
  const farmer = makeFarmer([objectItem('(O)395', 11), objectItem('(O)396', 4), plainItem('(O)395', 100)]);
  // L470: the bare `Item` never contributes — the 100 plain items are invisible.
  assert.equal(recipe.getCraftableCount(farmer), 1, 'L485-489: min(11/5, 4/3) = min(2, 1) = 1');

  // StackItem counts too (the source's StackItem derives from Object). 11/5 = 2, 9/3 = 3 →
  // min(2, 3) = 2; if the gate rejected StackItem the answer would be 0.
  const stacked = makeFarmer([stackItem('(O)395', 11), stackItem('(O)396', 9)]);
  assert.equal(recipe.getCraftableCount(stacked), 2, 'L470: StackItem passes the gate; min(11/5, 9/3) = min(2, 3) = 2');

  // Integer division truncates (L485): 4/3 is 1, not 1.33.
  assert.equal(recipe.getCraftableCount(makeFarmer([objectItem('(O)395', 5), objectItem('(O)396', 4)])), 1, 'L485: 4/3 truncates');
});

check('getCraftableCount answers -1 for an empty recipe list and applies the (O) rule (CraftingRecipe.cs L458, L464-467)', () => {
  // An empty ingredient list (fields[0] blank → `TryGet` fails, L107-111 → `rawIngredients = ""`)
  // leaves `recipeList` empty, and the loop never runs — the -1 sentinel stands (L458).
  const empty = withRecipes('//495 1', () => new CraftingRecipe('TestRecipe'));
  assert.equal(empty.getNumberOfIngredients(), 0, 'L565: no ingredients parsed');
  assert.equal(empty.getCraftableCount(makeFarmer()), -1, 'L458: the sentinel');
  // The bare-id qualification (L464-467): a bare '395' counts '(O)395' items.
  const bare = withRecipes('395 5//495 1', () => new CraftingRecipe('TestRecipe'));
  assert.equal(bare.getCraftableCount(makeFarmer([objectItem('(O)395', 5)])), 1, 'L464-467: bare id → (O)395');
  // A dash id keeps its form and matches the category arm (L470).
  const dash = withRecipes('-79 2//495 1', () => new CraftingRecipe('TestRecipe'));
  assert.equal(dash.getCraftableCount(makeFarmer([objectItem('(O)1', 4, -79)])), 2, 'L464: dash ids are not qualified; L470: category arm');
});

check('getCraftableCount flattens a chest list through the L443-454 overload', () => {
  const recipe = withRecipes('395 5//495 1', () => new CraftingRecipe('TestRecipe'));
  // The chest overload: entries carrying an `items` inventory are flattened (L445-452). A chest's
  // `.items` is an Inventory (Chest.js L172), so the stand-in mirrors that shape — a bare
  // Inventory would not (its `.items` is the array itself).
  const chestOf = (items) => ({ items: new Inventory(items) });
  const chests = [chestOf([objectItem('(O)395', 3)]), chestOf([objectItem('(O)395', 4)])];
  assert.equal(recipe.getCraftableCount(makeFarmer(), chests), 1, 'L445-452 + L485: 7/5 = 1');
  // A null chest would throw in the source (L450 dereferences it); the port skips nulls.
  assert.equal(recipe.getCraftableCount(makeFarmer(), [null, chestOf([objectItem('(O)395', 5)])]), 1, 'the port skips null chests');
  // An item array is the item-list form, not chests.
  assert.equal(recipe.getCraftableCount(makeFarmer(), [objectItem('(O)395', 5)]), 1, 'L475-483: the item-list form');
});

// ---------------------------------------------------------------------------
// getCraftCountText / getSpriteIndexFromRawIndex / getNameFromIndex / tryParseLevelRequirement
// ---------------------------------------------------------------------------

check('getCraftCountText reads the farmer dictionaries and answers a content key or null (CraftingRecipe.cs L494-509)', () => {
  const recipe = withRecipes('Wood 1//495 1', () => new CraftingRecipe('TestRecipe', false));
  const farmer = makeFarmer();
  assert.equal(recipe.getCraftCountText(farmer), null, 'L504-508: no craft count yet');
  farmer.craftingRecipes.set('TestRecipe', 3);
  assert.equal(recipe.getCraftCountText(farmer), 'Strings\\UI:Crafting_NumberCrafted', 'L506: the LoadString key, text host-owned');

  const cooking = withRecipes('Wood 1//495 1', () => new CraftingRecipe('TestRecipe', true), { cooking: true });
  assert.equal(cooking.getCraftCountText(farmer), null, 'L499-502: no cooked count yet');
  farmer.recipesCooked.set('495', 2);
  assert.equal(cooking.getCraftCountText(farmer), 'Strings\\UI:Collections_Description_RecipesCooked', 'L501: the cooking key');
});

check('getSpriteIndexFromRawIndex maps the category ids to their stand-in sprites (CraftingRecipe.cs L568-591)', () => {
  CraftingRecipe.craftingRecipes.set('Torch', 'Wood 1//495 1');
  try {
    const recipe = new CraftingRecipe('Torch');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-1'), '(O)20', 'L572-573: wood');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-2'), '(O)80', 'L574-575: stone');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-3'), '(O)24', 'L576-577: coal');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-4'), '(O)145', 'L578-579: copper bar');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-5'), '(O)176', 'L580-581: iron bar');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-6'), '(O)184', 'L582-583: gold bar');
    assert.equal(recipe.getSpriteIndexFromRawIndex('-777'), '(O)495', 'L585-588: the first wild seed');
    assert.equal(recipe.getSpriteIndexFromRawIndex('395'), '395', 'L589: everything else passes through');
  } finally {
    CraftingRecipe.craftingRecipes.delete('Torch');
  }
});

check('getNameFromIndex answers content keys for dash ids, "???" for unknown ones, null for the registry arm (CraftingRecipe.cs L593-625)', () => {
  CraftingRecipe.craftingRecipes.set('Torch', 'Wood 1//495 1');
  try {
    const recipe = new CraftingRecipe('Torch');
    assert.equal(recipe.getNameFromIndex('-1'), 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.568', 'L599-600');
    assert.equal(recipe.getNameFromIndex('-777'), 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.574', 'L612-615');
    assert.equal(recipe.getNameFromIndex('-99'), '???', 'L616: the source literal');
    assert.equal(recipe.getNameFromIndex('395'), null, 'L619-624: the registry arm is unported');
    assert.equal(recipe.getNameFromIndex(null), null, 'L593: the dash test fails on null');
  } finally {
    CraftingRecipe.craftingRecipes.delete('Torch');
  }
});

check('getNumberOfIngredients answers the recipe list size (CraftingRecipe.cs L563-566)', () => {
  withRecipes('395 5 396 3//495 1', () => {
    assert.equal(new CraftingRecipe('TestRecipe').getNumberOfIngredients(), 2, 'L565');
  });
});

check('TryParseLevelRequirement parses the skill gate for both field indices (CraftingRecipe.cs L221-262)', () => {
  // The "s" verb (L229-238): "s <skill> <level>", skill looked up by name (L233).
  const sVerb = CraftingRecipe.tryParseLevelRequirement('X', 'a/b/c/d/s mining 5', false);
  assert.equal(sVerb.parsed, true, 'L234-237');
  assert.equal(sVerb.skillNumber, 3, 'L233 + Farmer.cs L7210: mining → 3');
  assert.equal(sVerb.minLevel, 5, 'L231');

  // The six skill-name verbs fall through to the same body with argIndex 0 (L246-253).
  const named = CraftingRecipe.tryParseLevelRequirement('X', 'a/b/c/d/fishing 2', false);
  assert.equal(named.parsed, true, 'L246-253: the named verb enters the same body');
  assert.equal(named.skillNumber, 1, 'Farmer.cs L7211');
  assert.equal(named.minLevel, 2);

  // Cooking reads index 3 instead of 4 (L223).
  const cooking = CraftingRecipe.tryParseLevelRequirement('X', 'a/b/c/s luck 1', true);
  assert.equal(cooking.parsed, true, 'L223: the cooking conditions field');
  assert.equal(cooking.skillNumber, 5, 'Farmer.cs L7213');

  // An unknown skill name is not parsed (L233-238: the `> -1` gate).
  const unknown = CraftingRecipe.tryParseLevelRequirement('X', 'a/b/c/d/s alchemy 5', false);
  assert.equal(unknown.parsed, false, 'L234-237: no skill matches');
  assert.equal(unknown.skillNumber, -1, 'L255');
  assert.equal(unknown.minLevel, -1, 'L256');

  // A missing conditions field (L224-227: no parts → no verb → not parsed).
  const missing = CraftingRecipe.tryParseLevelRequirement('X', 'a/b/c', false);
  assert.equal(missing.parsed, false, 'L224-227');
  assert.equal(missing.skillNumber, -1, 'L255');
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);