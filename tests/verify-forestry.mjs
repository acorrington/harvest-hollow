/**
 * verify-forestry.mjs — Phase 12 checks for `js/tools/Axe.js` (the port of `Axe.cs`),
 * `js/terrain/Tree.js` (`StardewValley.TerrainFeatures/Tree.cs`) and `js/terrain/Grass.js` (`Grass.cs`), plus the debris
 * totals the felling cycle leaves behind.
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it does
 * not belong in this file. `Source Code/StardewValley.Tools/Axe.cs` is cited as `Axe.cs`,
 * `StardewValley.TerrainFeatures/Grass.cs` as `Grass.cs`, and `GameLocation.cs` / `Debris.cs` /
 * `Game1.cs` by name. `Tree.cs` is cited by its full relative path: an `Ionic.Zlib/Tree.cs` namesake
 * would otherwise leave the bare name ambiguous to the citation verifier.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - the axe's stamina floor is `2 * power` with **no `+ 1`** (Axe.cs L66-69), one unit below the
 *     pickaxe's at the same charge, and the foraging level shaves a tenth per level off it;
 *   - the axe has **no charge window** — `beginUsing` ends the hold right there (Axe.cs L56-61), so
 *     `true` means "the swing that follows is the one `endUsing` started", not "nothing happened";
 *   - `additionalPower` rides ONE swing and is subtracted back off (Axe.cs L79, L96) — the bump is
 *     observable only through the tree damage table (StardewValley.TerrainFeatures/Tree.cs L1177-1185), and never persists;
 *   - the `TreeStump` gate (Axe.cs L74-78) refuses the swing **after** stamina is paid, and the
 *     refusal is reported, not drawn — the dialogue string is unported;
 *   - a full tree takes ten stone-axe hits (1 damage each, StardewValley.TerrainFeatures/Tree.cs L1177-1185); the tenth hit does
 *     NOT remove the tree — it turns it into a falling stump (`stump = true`, `health = 5`,
 *     `falling = true`, StardewValley.TerrainFeatures/Tree.cs L1495-1497) and the loot drops from `tickUpdate`'s falling branch
 *     (StardewValley.TerrainFeatures/Tree.cs L491-591), not from the swing;
 *   - the stump's own chop pins `health = -100` (StardewValley.TerrainFeatures/Tree.cs L1518) and drops `Next(30, 40)` wood
 *     (StardewValley.TerrainFeatures/Tree.cs L1521); the two-tick removal (StardewValley.TerrainFeatures/Tree.cs L461-465) needs the shake past a right angle
 *     AND every leaf landed AND `health <= 0`, so a felling stump that still carries health 5 is
 *     removed by the next axe swing, not by the tick loop;
 *   - `lastPlayerToHit` holds the farmer **object**, not the source's `NetLong` id — the player
 *     registry is unported (quirks.md);
 *   - the six cosmetic chip bursts (StardewValley.TerrainFeatures/Tree.cs L1124 axe hit, L1215 bush hit, L1249 sprout hit,
 *     L1436/L1453 destroy helpers, L1521 stump arm) are the 6-arg `Debris` ctor — `debrisType = CHUNKS`,
 *     `chunkType = 12`, **no item** — so they are never collectible and are culled after the 600 ms
 *     magnet wait (Debris.cs L637-649); the only collectible wood is the fall's L533 `resource: true`
 *     drop and the stump's L1576 `resource: true` drop;
 *   - felling removal is two-tick: a mid-fall stump chop pins `health = -100` and `tickUpdate` removes
 *     the feature on the completion tick (StardewValley.TerrainFeatures/Tree.cs L583-586); a tree that lands with `health <= 0` is
 *     pinned to `-100` that tick (L587-590) and removed the NEXT tick once the shake is past a right
 *     angle and every leaf has landed (L461-465);
 *   - the grass speed debuff (`temporarySpeedBuff`) rides INTO `Character.getMovementSpeed`
 *     (Character.js L864-873, Farmer.cs L8111): `-1` from a plain grass collision, `-0.33` with the
 *     `Book_Grass` stat, `-3` from a cobweb — and the whole product is floored at `scale`, so a heavy
 *     debuff can never drive the step negative;
 *   - grass mowing is a collision, not a swing: the MeleeWeapon route runs through
 *     `doCollisionAction` (Grass.cs L208), four weeds take four cuts, and the farmer is slowed by
 *     −1 on EVERY collision regardless of the cut (Grass.cs L220) — cobwebs overwrite it with −3
 *     (Grass.cs L224);
 *   - grass regrows only in spring and on blue grass, only outside winter, and never past 4 weeds
 *     (Grass.cs L319-321), with `Utility.Clamp` inlined as the min/max pair;
 *   - the cut-drop tables are seed-folded per tile (`Utility.CreateRandom(uniqueID, X * 1000, Y * 11, …)`,
 *     Grass.cs L463/L480), so each drop branch is reachable by choosing the tile — the tests scan
 *     for them rather than re-rolling;
 *   - the Q-120 collapse: every radial debris loop in the source is ONE debris entry carrying the
 *     whole stack (`stack = N`), so the felling cycle's totals are counted in debris entries and
 *     chunk/stack sizes, not per-item loops.
 *
 * No DOM is needed, and none of these classes paints anything: porting Rule 6 keeps Axe/Tree/Grass
 * state-only, and the shell's `SceneRenderer` owns the pixels.
 */

import assert from 'node:assert/strict';
import { GameLocation, SEASON } from '../js/locations/GameLocation.js';
import { Axe } from '../js/tools/Axe.js';
import { UPGRADE_TIER, STANDARD_STAMINA_REDUCTION } from '../js/tools/Tool.js';
import {
  Tree,
  TREE_STAGE,
  BUSHY_TREE,
  LEAFY_TREE,
  PINE_TREE,
  STARTING_HEALTH,
} from '../js/terrain/Tree.js';
import {
  Grass,
  SPRING_GRASS,
  CAVE_GRASS,
  COBWEB,
  BLUE_GRASS,
} from '../js/terrain/Grass.js';
import { Item } from '../js/objects/Item.js';
import { DEBRIS_RESOURCE, DEBRIS_TYPE } from '../js/debris/Debris.js';
import { Character } from '../js/characters/Character.js';
import { createRandomFromSeeds } from '../js/random.js';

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
 * One full data row in the shape of `Data/WildTrees` — every field the port reads, with the demo's
 * defaults. Each tree below overrides only what makes it itself.
 */
function treeRow(overrides = {}) {
  return Object.freeze({
    DropWoodOnChop: true, // StardewValley.TerrainFeatures/Tree.cs L526-534: the wood debris arm
    DropHardwoodOnLumberChop: true, // StardewValley.TerrainFeatures/Tree.cs L541-547: the Forestry-profession rolls
    ChopItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L548-572: resolves through the unported ItemQueryResolver
    SeedOnChopChance: 0.75, // StardewValley.TerrainFeatures/Tree.cs L577-581: gated on Foraging >= 1
    SeedItemId: '(O)309', // Acorn — web-verified
    SeedDropItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L671-690: tryGetDrop stub table
    ShakeItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L720-730: tryGetDrop stub table
    SeedOnShakeChance: 0.05, // StardewValley.TerrainFeatures/Tree.cs L945
    IsLeafy: true,
    IsLeafyInWinter: false,
    IsLeafyInFall: true,
    GrowsInWinter: false, // StardewValley.TerrainFeatures/Tree.cs L789-792
    IsStumpDuringWinter: false,
    GrowsMoss: false, // StardewValley.TerrainFeatures/Tree.cs L991 — the moss arm stays test-only
    GrowthChance: 0.2,
    FertilizedGrowthChance: 1,
    SeedSpreadChance: 0.15,
    ...overrides,
  });
}

/**
 * A wild-tree table standing where the shell's `games/harvest-hollow/constants.js` L120-185
 * puts the real asset. Three rows cover every branch the port reads: oak (leafy, the demo's
 * default), maple (the other leafy twin) and pine (the evergreen — its `extraWoodCalculator` bump
 * is the one type-specific rule, StardewValley.TerrainFeatures/Tree.cs L431-434).
 */
const TEST_TREES = Object.freeze({
  [BUSHY_TREE]: treeRow(),
  [LEAFY_TREE]: treeRow({ SeedItemId: '(O)310' }), // Maple Seed — web-verified
  [PINE_TREE]: treeRow({ SeedItemId: '(O)311', IsLeafyInWinter: true }), // Pine Cone; the evergreen arm (StardewValley.TerrainFeatures/Tree.cs L1039-1044)
});
Tree.wildTreeData = TEST_TREES;

/**
 * A farm whose map carries nothing but the keys the tests ask about, at the source's own 64 px tile
 * so every pixel figure below can be read straight off the decompile (`x / 64` at Axe.cs L70-71,
 * `x * 64 + 32` at Game1.cs L10874). `stumpTiles` paints the Buildings-layer `"TreeStump"` key the
 * axe's gate reads (Axe.cs L74-78); every other layer answers `null`, the way a bare test map does.
 *
 * @param {{ season?: string, stumpTiles?: number[][] }} [options]
 */
function makeFarm({ season = SEASON.SPRING, stumpTiles = [] } = {}) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  location.tileSize = 64;
  location.isOutdoors = true;
  location.season = season;

  const stumps = new Set(stumpTiles.map(([x, y]) => `${x},${y}`));
  location.setMap({
    layerWidth: 40,
    layerHeight: 40,
    tileSize: 64,
    getTile(layer, tx, ty) {
      if (layer !== 'Buildings') return null; // only the axe's gate layer is ever asked about
      if (!stumps.has(`${tx},${ty}`)) return null;
      return { index: 0, properties: {}, indexProperties: { TreeStump: '' } }; // the key's presence is the gate (GameLocation.js L497-499)
    },
  });
  return location;
}

/**
 * The farmer the tools and features duck-type against: the marker `isFarmerCharacter` reads
 * (GameLocation.js L1710-1712), the stamina wallet, the two skill readings the forestry code folds
 * into its RNGs (`getUnmodifiedSkillLevel` case 2 → foraging, case 5 → luck, Farmer.js L2179-2196),
 * and the standing pixel `performTreeFall` reads to decide which side the tree falls
 * (StardewValley.TerrainFeatures/Tree.cs L1507). `checkForExhaustion` answers the summary the way `Farmer.js` L2065-2071 does.
 */
function makeFarmer({ tx = 0, ty = 0, stamina = 100, foragingLevel = 0, luckLevel = 0 } = {}) {
  const standing = { x: tx * 64 + 32, y: ty * 64 + 32 };
  return {
    isFarmer: true, // GameLocation.js L1711: the marker
    stamina,
    foragingLevel,
    luckLevel,
    isLocalPlayer: true, // Farmer.js L583 — the gate `performTreeFall`'s reward arms read (StardewValley.TerrainFeatures/Tree.cs L1498, L1513)
    standingPixel: standing, // Character.js L297-299
    getStandingPosition: () => ({ x: standing.x, y: standing.y }),
    checkForExhaustion: () => ({ exhaustedNow: false, lowWarning: false }), // Farmer.js L2065
    getUnmodifiedSkillLevel: (index) => {
      if (index === 2) return foragingLevel; // Farmer.js L2187-2188
      if (index === 5) return luckLevel; // Farmer.js L2189-2190
      return 0;
    },
    currentTool: null,
    _endUsingCalls: 0,
    endUsingTool() {
      this._endUsingCalls += 1; // Farmer.js L1733 — the call `Axe.beginUsing` makes (Axe.cs L59)
    },
  };
}

/**
 * The stand-in for the unported `MeleeWeapon` (Grass.cs L208/L368), the `verify-shipping.mjs` L85
 * pattern: a fake subclass whose constructor name carries the nominal tag, plus the three fields
 * the grass arms read — `type.value` (the mow arm's `weapon.type.Value == 0`, Grass.cs L208),
 * `isOnSpecial` (MeleeWeapon.cs L85 — a non-nullable `public bool`, so the mow gate reads `=== true`), and `itemId` (`'53'`/`'66'`, the
 * scythe and golden scythe, Grass.cs L381-388/L482-488).
 */
class MeleeWeapon extends Item {
  constructor({ itemId = null, typeValue = 0, isScythe = false } = {}) {
    super({ name: 'MeleeWeapon', itemId }); // the constructor name is the tag (Item.js L100-102)
    this.type = { value: typeValue }; // weapon.type.Value — NetInt-or-plain, duck-typed (Grass.cs L208)
    this.isOnSpecial = true; // MeleeWeapon.cs L85 `public bool` is non-nullable — the mow gate reads `=== true` (Grass.js L428), so the fake must carry the field
    this._isScythe = isScythe;
  }
  isScythe() {
    return this._isScythe; // Grass.cs L477: the hay arm's gate
  }
}

/** Count the location's debris by qualified item id. */
function debrisCounts(location) {
  const counts = {};
  for (const d of location.debris) counts[d.itemId] = (counts[d.itemId] ?? 0) + 1;
  return counts;
}

// ---------------------------------------------------------------------------
// Axe.cs — the press half, the stamina formula, the stump gate, the power bump
// ---------------------------------------------------------------------------

check('beginUsing ends the hold at once and pays nothing (Axe.cs L56-61)', () => {
  const farm = makeFarm();
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer();
  assert.equal(axe.beginUsing(farm, 0, 0, farmer), true, 'the press line ends the hold (Axe.cs L60)');
  assert.equal(farmer._endUsingCalls, 1, 'EndUsingTool ran (Axe.cs L59)');
  assert.equal(farmer.stamina, 100, 'no charge window, no stamina — the swing pays, not the press');
  assert.equal(axe.upgradeLevel, UPGRADE_TIER.stone, 'the bump only lives inside doFunction (Axe.cs L79)');
});

check('stamina is 2 * power minus a tenth per foraging level, and an efficient axe swings free (Axe.cs L66-69)', () => {
  const farm = makeFarm();
  const axe = new Axe(UPGRADE_TIER.stone);

  const plain = makeFarmer({ stamina: 100 });
  const r0 = axe.doFunction(farm, 0, 0, 0, plain);
  assert.equal(r0.staminaUsed, 0, 'charge 0 pays nothing: 2 * 0 - 0 * 0.1');
  assert.equal(plain.stamina, 100);

  const r2 = axe.doFunction(farm, 0, 0, 2, plain);
  assert.equal(r2.staminaUsed, STANDARD_STAMINA_REDUCTION * 2, '2 * 2 - 0 * 0.1 = 4 — no `+ 1`, unlike the pickaxe');
  assert.equal(plain.stamina, 96, 'the wallet paid it');

  const skilled = makeFarmer({ stamina: 100, foragingLevel: 5 });
  const r5 = axe.doFunction(farm, 0, 0, 2, skilled);
  assert.equal(r5.staminaUsed, 4 - 0.5, 'the foraging level shaves a tenth per level (Axe.cs L68)');
  assert.equal(skilled.stamina, 96.5, '100 - 3.5: the wallet paid the shaved cost');

  const efficient = new Axe(UPGRADE_TIER.stone, { isEfficient: true });
  const free = makeFarmer({ stamina: 100 });
  const rEff = efficient.doFunction(farm, 0, 0, 2, free);
  assert.equal(rEff.staminaUsed, 0, 'an efficient tool never pays (Axe.cs L66)');
  assert.equal(free.stamina, 100);
});

check('the TreeStump gate refuses the swing after stamina is paid, and the tree underneath is untouched (Axe.cs L74-78)', () => {
  const farm = makeFarm({ stumpTiles: [[3, 4]] });
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer({ stamina: 100 });

  const result = axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 1, farmer);
  assert.equal(result.stumpRefused, true, 'the Buildings-layer key refuses the strike (Axe.cs L74-78)');
  assert.equal(result.hitTree, false, 'the refusal comes before the terrainFeatures arm (Axe.cs L81)');
  assert.equal(result.staminaUsed, 2, 'stamina is paid before the gate reads the map (Axe.cs L66-69)');
  assert.equal(farmer.stamina, 98);
  assert.equal(tree.health, STARTING_HEALTH, 'the tree took no damage');
  assert.equal(tree.stump, false);
  assert.equal(farm.getTerrainFeatureAt(3, 4), tree, 'the feature stays on the map');
});

check('additionalPower rides exactly one swing through the tree damage table, then rolls back (Axe.cs L79/L96, StardewValley.TerrainFeatures/Tree.cs L1177-1185)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone); // upgradeLevel 0
  axe.additionalPower = 2; // the bump: 0 + 2 = 2 for this swing → the tier-2 row, 1.67 damage (StardewValley.TerrainFeatures/Tree.cs L1181-1182)
  const farmer = makeFarmer();

  const result = axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, farmer);
  assert.equal(result.hitTree, true);
  assert.equal(tree.health, 10 - 1.67, 'the damage table read the bumped level, not the tier');
  assert.equal(axe.upgradeLevel, UPGRADE_TIER.stone, 'the rollback put the tier back (Axe.cs L96)');
  assert.equal(axe.additionalPower, 2, 'the bump itself is not spent — the host re-applies it per swing');

  // `additionalPower` is a persistent NetInt: the PowerfulEnchantment adds it on apply and removes
  // it on unapply (PowerfulEnchantment.cs L30-33, L46-49), and nothing in `DoFunction` spends it.
  // So the bump re-applies on the next swing too. What does NOT drift is `upgradeLevel` — Axe.cs L96
  // rolls it back after every single swing, so the tier never climbs.
  axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, farmer);
  assert.equal(tree.health, 10 - 1.67 - 1.67, 'the persistent bump re-applies — still the tier-2 row');
  assert.equal(axe.upgradeLevel, UPGRADE_TIER.stone, 'the rollback runs again — upgradeLevel never drifts upward');

  // Unequip the enchantment (the host zeroes the field) and the bare tier reads again: 1 damage.
  axe.additionalPower = 0;
  axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, farmer);
  assert.equal(tree.health, 10 - 1.67 - 1.67 - 1, 'with the field cleared the damage table reads the bare tier');
});

// ---------------------------------------------------------------------------
// StardewValley.TerrainFeatures/Tree.cs — construction, the axe arm, the felling cycle, the loot
// ---------------------------------------------------------------------------

check('the ctor starts at health 10 and remaps the two winter ids (StardewValley.TerrainFeatures/Tree.cs L178-187, L203)', () => {
  const winterOak = new Tree('4', TREE_STAGE); // Tree.winterTree1 (StardewValley.TerrainFeatures/Tree.cs L53)
  assert.equal(winterOak.treeType, BUSHY_TREE, 'the winter oak is saved as its summer twin (StardewValley.TerrainFeatures/Tree.cs L178-181)');
  const winterMaple = new Tree('5', TREE_STAGE); // Tree.winterTree2 (StardewValley.TerrainFeatures/Tree.cs L55)
  assert.equal(winterMaple.treeType, LEAFY_TREE, 'the winter maple is saved as its summer twin (StardewValley.TerrainFeatures/Tree.cs L182-185)');

  const tree = new Tree(BUSHY_TREE, TREE_STAGE);
  assert.equal(tree.health, STARTING_HEALTH, 'both ctors start health at 10 (StardewValley.TerrainFeatures/Tree.cs L187, L203)');
  assert.equal(tree.growthStage, TREE_STAGE);
  assert.equal(tree.stump, false);
  assert.equal(tree.falling, false);
  assert.equal(tree.tapped, false);
  assert.equal(tree.hasSeed, false);
  assert.equal(tree.hasMoss, false);
  assert.equal(tree.destroy, false);
  assert.equal(tree.shakeRotation, 0);
  assert.equal(tree.maxShake, 0);
});

check('one axe swing chips one health off a full tree and scatters NON-collectible wood chips (StardewValley.TerrainFeatures/Tree.cs L1120-1131, L1177-1200)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer({ tx: 1, ty: 4 });

  const result = axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, farmer);
  assert.equal(result.hitTree, true);
  assert.equal(result.treeRemoved, false, 'a chipped tree stays on the map');
  assert.equal(tree.health, 9, 'the stone tier reads 1 damage (StardewValley.TerrainFeatures/Tree.cs L1177-1178)');
  assert.equal(tree.lastPlayerToHit, farmer, 'the axe arm records the chopper (StardewValley.TerrainFeatures/Tree.cs L1123) — the farmer object, not the NetLong id');

  // The L1124 chip burst is the cosmetic 6-arg `Debris` ctor (Debris.cs L247-254): `debrisType = CHUNKS`,
  // `chunkType = 12`, NO item — never collectible (the bare-itemId arm resolves the null itemId through
  // the unwired seam and rejects, Debris.js L534-543; Farmer.js L970-971). It is NOT the `(O)388` wood
  // resource debris — that is the fall's separate L533 `resource: true` drop. The port spawns it through
  // the chunks seam (`GameLocation.spawnChunksDebris`), one burst at the tile centre per the Q-120 collapse.
  const chips = farm.debris.filter((d) => d.debrisType === DEBRIS_TYPE.CHUNKS && d.itemId === null);
  assert.equal(chips.length, 1, 'the chip scatter is one debris entry (Q-120 collapse)');
  assert.equal(chips[0].chunkType, 12, 'the cosmetic chunk type is 12 = wood chips (StardewValley.TerrainFeatures/Tree.cs L1124)');
  assert.ok(chips[0].chunks.length >= 1 && chips[0].chunks.length <= 2, 'Next(1, 3) chips (StardewValley.TerrainFeatures/Tree.cs L1124)');
  assert.equal(chips[0].chunks[0].X, 3 * 64 + 32 - 32, 'the debris origin is the tile centre (GameLocation.js spawnChunksDebris L1313) and the chunks spawn 32 px off it (Debris.js L394)');
  assert.equal(farm.debris.filter((d) => d.itemId === '(O)388').length, 0, 'a swing drops NO collectible wood — only the fall (L533) and the stump chop (L1576) do');
});

check('the felling cycle: ten swings tip the tree, the ticks drop the loot, the stump chops remove it (StardewValley.TerrainFeatures/Tree.cs L1200-1204, L1489-1511, L491-591, L1518-1521)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  // The farmer stands left of the tree, so the fall leans away from him: shakeLeft false, debris
  // tile +4 (StardewValley.TerrainFeatures/Tree.cs L1507, L533-534).
  const farmer = makeFarmer({ tx: 1, ty: 4 });
  const px = 3 * 64 + 32;
  const py = 4 * 64 + 32;

  // Phase A: nine hits bring health to 1; the tenth tips the tree.
  for (let i = 0; i < 9; i++) axe.doFunction(farm, px, py, 0, farmer);
  assert.equal(tree.health, 1, 'nine stone-axe hits took nine health (StardewValley.TerrainFeatures/Tree.cs L1177-1178, L1200)');
  assert.equal(tree.falling, false);

  const tenth = axe.doFunction(farm, px, py, 0, farmer);
  assert.equal(tree.health, 5, 'the fall resets health to 5 (StardewValley.TerrainFeatures/Tree.cs L1496)');
  assert.equal(tree.stump, true, 'the tree became a stump (StardewValley.TerrainFeatures/Tree.cs L1495)');
  assert.equal(tree.falling, true, 'and is falling (StardewValley.TerrainFeatures/Tree.cs L1497)');
  assert.equal(tree.shakeLeft, false, 'the fall leans away from the farmer standing left (StardewValley.TerrainFeatures/Tree.cs L1507)');
  assert.equal(tenth.treeRemoved, false, 'the first fall hit does NOT remove the feature (StardewValley.TerrainFeatures/Tree.cs L1607)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), tree, 'the falling stump is still on the map');

  // Phase B: the location's terrain-feature loop, deltaTime in seconds (GameLocation.js L2236-2243).
  // The falling branch accelerates the tip (StardewValley.TerrainFeatures/Tree.cs L493-494); past a right angle the tree lands
  // (falling false, maxShake 0 — L502-503), the loot drops (L500-591) and the leafy oak bursts 90-120 leaves (L509). The
  // health arms only bite at <= 0 — the -100 sentinel removes THIS tick (L583-586), anything <= 0 pins for the next (L587-590) —
  // and health here is 5, so neither fires: the tick loop alone never removes this stump.
  let ticks = 0;
  let lootDropped = false;
  for (; ticks < 600; ticks++) {
    farm.updateTerrainFeatures(1 / 60);
    if (!lootDropped && farm.debris.some((d) => d.itemId === '(O)92')) lootDropped = true;
  }
  assert.ok(lootDropped, 'the fall dropped the sap debris (StardewValley.TerrainFeatures/Tree.cs L536-539)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), tree, 'health 5 keeps the stump on the map past the two-tick check');
  assert.equal(tree.falling, false, 'the tip landed (StardewValley.TerrainFeatures/Tree.cs L502)');

  const afterFall = debrisCounts(farm);
  assert.equal(afterFall['(O)92'], 1, 'the sap is one collapsed debris entry, stack 5 (StardewValley.TerrainFeatures/Tree.cs L538, Q-120)');
  const sap = farm.debris.find((d) => d.itemId === '(O)92');
  assert.equal(sap.chunks.length, 1, 'the collapse carries the stack in one chunk (Q-120)');

  // The wood the fall dropped: 12 + extraWoodCalculator, and the oak is not a pine, so the player's
  // zeroed skills leave extra at 0 → 12 (StardewValley.TerrainFeatures/Tree.cs L528, L438-435). The debris tile is +4 toward the
  // fall side (StardewValley.TerrainFeatures/Tree.cs L533-534).
  const fallWood = farm.debris.filter((d) => d.itemId === '(O)388' && d.chunks.length === 12);
  assert.equal(fallWood.length, 1, 'the fall dropped one 12-chunk wood debris (StardewValley.TerrainFeatures/Tree.cs L526-534)');

  // Phase C: chop the stump. Five more hits take health 5 → 0; the fifth's performTreeFall pins
  // health -100 (StardewValley.TerrainFeatures/Tree.cs L1518), drops Next(30, 40) wood (StardewValley.TerrainFeatures/Tree.cs L1521) plus the tool-user arm's
  // 5 + extraWood (StardewValley.TerrainFeatures/Tree.cs L1574-1577), and answers true — the feature comes off on that swing
  // (StardewValley.TerrainFeatures/Tree.cs L1602-1605, Axe.cs L81-84).
  let stumpSwings = 0;
  let removed = null;
  for (; stumpSwings < 8; stumpSwings++) {
    removed = axe.doFunction(farm, px, py, 0, farmer);
    if (removed.treeRemoved) break;
  }
  assert.equal(removed.treeRemoved, true, `the stump came off the map on swing ${stumpSwings + 1}`);
  assert.equal(tree.health, -100, 'the stump chop pinned health (StardewValley.TerrainFeatures/Tree.cs L1518)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), null, 'the tile is clear');

  // The totals, counted the way the shell's toast counts them: debris entries and their sizes.
  // Only TWO collectible wood drops survive the cycle: the fall's L533 `resource: true` wood (12 chunks —
  // the oak's zeroed skills leave extraWoodCalculator at 0, StardewValley.TerrainFeatures/Tree.cs L528,
  // L438-435) and the stump chop's L1576 `resource: true` wood (5 + extraWood = 5, L1574-1577). Every
  // other wood the cycle scatters is a NON-collectible CHUNKS burst carrying `itemId = null` — the ten
  // swing chips, the fall's L534 cosmetic companion, the five stump-swing chips, and the stump chop's
  // L1521 scatter — counted separately below (round-1 review blocker: the cosmetic bursts are not WOOD).
  const woodEntries = farm.debris.filter((d) => d.itemId === '(O)388');
  const woodChunks = woodEntries.reduce((sum, d) => sum + d.chunks.length, 0);
  assert.equal(woodEntries.length, 2, `collectible wood debris entries: ${woodEntries.length} (the fall + the stump chop)`);
  assert.equal(woodChunks, 12 + 5, `collectible wood chunks: ${woodChunks} (fall 12 + stump 5 + extraWood 0)`);
  assert.ok(
    woodEntries.every((d) => d.debrisType === DEBRIS_TYPE.RESOURCE),
    'both wood drops are RESOURCE debris — the collectible form (Debris.js L202-207)',
  );

  // The cosmetic bursts: 10 swing chips (Next(1,3) each) + the fall's L534 companion (12 chunks) +
  // 5 stump-swing chips + the stump chop's L1521 Next(30,40) scatter = 17 CHUNKS entries, all with a
  // null itemId. None is collectible; the shell culls them after the 600 ms magnet wait (next check).
  const cosmetic = farm.debris.filter((d) => d.debrisType === DEBRIS_TYPE.CHUNKS && d.itemId === null);
  assert.equal(cosmetic.length, 17, `cosmetic chip bursts: ${cosmetic.length} (10 swings + fall companion + 5 stump swings + stump scatter)`);
  assert.ok(
    cosmetic.every((d) => d.chunkType === 12),
    'every cosmetic burst is chunk type 12 (wood chips)',
  );

  assert.equal(debrisCounts(farm)['(O)92'], 1, "sap stayed at one entry — the stump's no-tool-user sap arm is dead behind lastUser (StardewValley.TerrainFeatures/Tree.cs L1498-1503)");
});

check('the cosmetic chip burst is non-collectible and culled after the 600 ms magnet wait (Debris.cs L247-254, L637-649)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, makeFarmer({ tx: 1, ty: 4 }));

  // One CHUNKS burst from the axe arm (StardewValley.TerrainFeatures/Tree.cs L1124) — the only debris.
  assert.equal(farm.debris.length, 1, 'the swing left exactly one debris entry');
  const burst = farm.debris[0];
  assert.equal(burst.debrisType, DEBRIS_TYPE.CHUNKS, 'the burst is CHUNKS debris (Debris.js L153)');
  assert.equal(burst.chunkType, 12, 'chunk type 12 = wood chips, not 8 (coins) — so the cull arm fires (Debris.js L590-593)');
  assert.equal(burst.itemId, null, 'no item rides the burst — the cosmetic ctor carries none (Debris.cs L247-254)');

  // Non-collectible: the bare-itemId arm (Debris.js L534-543) resolves the null itemId through the
  // unwired seam (createItemFromId → null) and `addItemToInventoryBool(null)` rejects (Farmer.js L970-971).
  const collector = { addItemToInventoryBool: () => false }; // the farmer the shell would hand the pickup
  assert.equal(burst.collect(collector), false, 'the pickup is refused — chips are never collectible');

  // Culled: `updateChunks` past the 600 ms wait removes CHUNKS whose chunkType is not 8 (Debris.js
  // L581-593, source Debris.cs L637-649). `updateDebris` converts seconds to ms (GameLocation.js L1329).
  farm.updateDebris(0.5); // 500 ms — inside the wait, the burst survives
  assert.equal(farm.debris.length, 1, 'the burst survives the 500 ms magnet wait');
  farm.updateDebris(0.2); // 700 ms total — past the wait, the cull arm fires
  assert.equal(farm.debris.length, 0, 'the burst is culled after the 600 ms wait (Debris.cs L646-649)');
});

check('felling removal is two-tick: a mid-fall stump chop pins -100 and the completion tick removes it (StardewValley.TerrainFeatures/Tree.cs L583-586, L1518)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer({ tx: 1, ty: 4 });
  const px = 3 * 64 + 32;
  const py = 4 * 64 + 32;

  // Ten swings tip the tree into a falling stump (health 5, falling true) — the feature STAYS (Q-125).
  for (let i = 0; i < 10; i++) axe.doFunction(farm, px, py, 0, farmer);
  assert.equal(tree.falling, true);
  assert.equal(tree.health, 5);

  // Chop the stump WHILE it is still falling: five more swings take health 5 → 0, and the fifth's
  // performTreeFall stump arm pins health -100 (StardewValley.TerrainFeatures/Tree.cs L1518) but answers false because the fall has
  // not landed (`!falling` is false, StardewValley.TerrainFeatures/Tree.cs L1602-1605) — the feature stays, pinned.
  let pinned = null;
  for (let i = 0; i < 5; i++) {
    pinned = axe.doFunction(farm, px, py, 0, farmer);
  }
  assert.equal(pinned.treeRemoved, false, 'the mid-fall stump chop does NOT remove the feature — the fall is still in the air');
  assert.equal(tree.health, -100, 'the stump arm pinned the health sentinel (StardewValley.TerrainFeatures/Tree.cs L1518)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), tree, 'the pinned stump is still on the map');

  // The tick loop: once the tip lands past a right angle the loot drops and the -100 sentinel removes the
  // feature THIS tick (StardewValley.TerrainFeatures/Tree.cs L583-586) — the two-tick window is the fall animation, not an extra frame.
  let removedOnTick = -1;
  for (let tick = 0; tick < 600; tick++) {
    farm.updateTerrainFeatures(1 / 60);
    if (farm.getTerrainFeatureAt(3, 4) === null) {
      removedOnTick = tick;
      break;
    }
  }
  assert.ok(removedOnTick >= 0, 'the pinned stump came off the map on a tickUpdate');
  assert.equal(tree.health, -100, 'the sentinel survived to the removal tick (StardewValley.TerrainFeatures/Tree.cs L583-586)');
  // The completion tick also dropped the fall's loot before removing — the wood and sap are on the ground.
  assert.ok(farm.debris.some((d) => d.itemId === '(O)388'), 'the completion tick dropped the collectible wood before removing the feature');
});

check('a tree tipped past a right angle with health <= 0 lands, pins -100, and is removed once its leaves land (StardewValley.TerrainFeatures/Tree.cs L461-465, L500-502, L587-590)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  // Drive the tree into the falling state ONE TICK BEFORE the tip crosses a right angle, so the
  // landing runs end-to-end through the real tick loop instead of being hand-set: the fall branch
  // accelerates the tip (StardewValley.TerrainFeatures/Tree.cs L493), and with shake wound to exactly
  // π/2 the very first tick's `+= maxShake²` pushes it past the angle and lands it (L500-502).
  tree.falling = true;
  tree.shakeRotation = Math.PI / 2; // one `maxShake²` step from landing (StardewValley.TerrainFeatures/Tree.cs L500)
  tree.maxShake = 0.2;
  tree.shakeLeft = false; // tips right, away from the origin (StardewValley.TerrainFeatures/Tree.cs L493)
  tree.health = 0; // <= 0 but NOT the -100 sentinel — the completion tick pins it (L587-590)

  // Tick 1 is the completion tick: the tip lands (falling false, maxShake 0 — L502-503), the leafy
  // oak bursts its 90-120 leaves (L509), the loot drops (L526-539), and health 0 pins to -100
  // (L587-590). The tree STAYS: the leaf burst is in the air, so the two-tick gate's
  // `leaves.Count <= 0` (L463) still holds the removal.
  farm.updateTerrainFeatures(1 / 60);
  assert.equal(tree.falling, false, 'the tip landed on tick 1 (StardewValley.TerrainFeatures/Tree.cs L502)');
  assert.equal(tree.maxShake, 0, 'the landing zeroes the shake (StardewValley.TerrainFeatures/Tree.cs L503)');
  assert.equal(tree.health, -100, 'health 0 pinned to the -100 sentinel on the completion tick (StardewValley.TerrainFeatures/Tree.cs L587-590)');
  assert.ok(tree._leaves.length >= 90 && tree._leaves.length <= 120, `the leafy oak burst ${tree._leaves.length} leaves (StardewValley.TerrainFeatures/Tree.cs L509: Next(90, 120))`);
  assert.ok(farm.debris.some((d) => d.itemId === '(O)388'), 'the landing dropped the collectible wood (StardewValley.TerrainFeatures/Tree.cs L533)');
  assert.ok(farm.debris.some((d) => d.itemId === '(O)92'), 'the landing dropped the sap (StardewValley.TerrainFeatures/Tree.cs L538)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), tree, 'leaves in the air hold the removal (StardewValley.TerrainFeatures/Tree.cs L463: leaves.Count <= 0)');

  // Tick 2+: the leaves fall (`position.y -= yVelocity - 3`, yVelocity 1.0-3.9 decaying 0.01/tick —
  // L596-597) and land at the tile's bottom edge (L599-602). Worst case a leaf starts at 3.9 and
  // drifts up ~40 px before the decay turns it south, so the 128 px drop budgets under 400 ticks;
  // the loop runs to 600. Once the last leaf lands, the standing arm sees shake > π/2, no leaves,
  // health <= 0 and removes the feature (L461-465).
  let removedOnTick = -1;
  for (let tick = 0; tick < 600; tick++) {
    farm.updateTerrainFeatures(1 / 60);
    if (farm.getTerrainFeatureAt(3, 4) === null) {
      removedOnTick = tick;
      break;
    }
  }
  assert.ok(removedOnTick >= 0, 'the spent tree came off the map once its leaves landed (StardewValley.TerrainFeatures/Tree.cs L461-465)');
  assert.equal(tree.health, -100, 'the sentinel survived to the removal tick (StardewValley.TerrainFeatures/Tree.cs L583-586)');
  assert.equal(tree._leaves.length, 0, 'every leaf landed before the removal (StardewValley.TerrainFeatures/Tree.cs L599-602)');
});

check('extraWoodCalculator is deterministic per tile and the pine carries one extra (StardewValley.TerrainFeatures/Tree.cs L411-436)', () => {
  const farm = makeFarm();
  const oak = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const pine = farm.setTerrainFeature(new Tree(PINE_TREE, TREE_STAGE), 5, 6);

  // Same tile, same answer — the day-save fold (GameLocation.js L1217-1219) is seeded by the tile.
  assert.equal(oak.extraWoodCalculator({ x: 3, y: 4 }), oak.extraWoodCalculator({ x: 3, y: 4 }));

  // A zeroed player folds no luck/foraging/luck-level wood, so the oak's extra is 0 and the pine's
  // is exactly the tree-type bump (StardewValley.TerrainFeatures/Tree.cs L431-434).
  farm.player = makeFarmer({ tx: 0, ty: 0 });
  assert.equal(oak.extraWoodCalculator({ x: 3, y: 4 }), 0, 'no daily luck, no foraging, no luck level');
  assert.equal(pine.extraWoodCalculator({ x: 5, y: 6 }), 1, 'the pine always carries one extra (StardewValley.TerrainFeatures/Tree.cs L431-434)');

  // The foraging level feeds the second and third rolls (StardewValley.TerrainFeatures/Tree.cs L419-426) and the luck level the
  // fourth (L427-430): at levels high enough that all three rolls pass, the calculator gains three
  // on top of the pine bump. Daily luck stays 0 — the field is unported (Farmer.js has no dailyLuck).
  const lucky = makeFarmer({ foragingLevel: 200, luckLevel: 200 });
  farm.player = lucky;
  assert.equal(pine.extraWoodCalculator({ x: 5, y: 6 }), 4, 'foraging x2 + luck level + the pine bump');
});

check('a felled tree with Foraging >= 1 drops its seed on the chop roll (StardewValley.TerrainFeatures/Tree.cs L577-581)', () => {
  const farm = makeFarm();
  const tree = farm.setTerrainFeature(new Tree(BUSHY_TREE, TREE_STAGE), 3, 4);
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer({ tx: 1, ty: 4, foragingLevel: 1 });
  const px = 3 * 64 + 32;
  const py = 4 * 64 + 32;

  for (let i = 0; i < 10; i++) axe.doFunction(farm, px, py, 0, farmer);
  assert.equal(tree.falling, true);

  for (let tick = 0; tick < 600; tick++) {
    farm.updateTerrainFeatures(1 / 60);
    if (farm.debris.some((d) => d.itemId === '(O)309')) break; // the acorn (StardewValley.TerrainFeatures/Tree.cs L580)
  }
  const acorns = farm.debris.filter((d) => d.itemId === '(O)309');
  assert.ok(acorns.length >= 1, 'the Foraging gate passed and the seed roll landed');
  assert.equal(acorns[0].chunks.length, 1, 'the seed is one collapsed debris entry carrying Next(1, 3) (StardewValley.TerrainFeatures/Tree.cs L580, Q-120)');
});

check('a bush takes axe damage on the bush table and comes off the map (StardewValley.TerrainFeatures/Tree.cs L1206-1238)', () => {
  const farm = makeFarm();
  const bush = farm.setTerrainFeature(new Tree(BUSHY_TREE, 3), 3, 4); // BUSH_STAGE
  const axe = new Axe(UPGRADE_TIER.stone);
  const farmer = makeFarmer({ tx: 1, ty: 4 });

  // The bush table reads 2 damage at the stone tier (StardewValley.TerrainFeatures/Tree.cs L1222-1231): health 10 → 8 → 6 → 4 → 2 → 0.
  let swings = 0;
  let result = null;
  for (; swings < 8; swings++) {
    result = axe.doFunction(farm, 3 * 64 + 32, 4 * 64 + 32, 0, farmer);
    if (result.treeRemoved) break;
  }
  assert.equal(result.treeRemoved, true, `the bush came off after ${swings + 1} swings`);
  assert.equal(bush.health <= 0, true, 'the bush was destroyed (StardewValley.TerrainFeatures/Tree.cs L1232-1236)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), null);
});

// ---------------------------------------------------------------------------
// Grass.cs — the collision mow, the speed debuff, the day rollover, the cut drops
// ---------------------------------------------------------------------------

check('four MeleeWeapon collisions cut four weeds and the tile comes off on the last cut (Grass.cs L208-211, L369-395)', () => {
  const farm = makeFarm();
  const grass = farm.setTerrainFeature(new Grass(SPRING_GRASS, 4), 3, 4);
  const farmer = makeFarmer({ tx: 3, ty: 4 });
  const weapon = new MeleeWeapon();
  farmer.currentTool = weapon; // Game1.player.CurrentTool (Grass.cs L208)

  const position = { x: 3 * 64, y: 4 * 64, width: 64, height: 64 };
  const tile = { x: 3, y: 4 };

  // The first contact shakes the grass (Grass.cs L206) — and the shake resets the rotation to
  // upright (Grass.cs L263), so the mow arm's `|shakeRotation| < 0.001` gate passes on the same
  // contact. Each cut takes one weed (Grass.cs L380) and answers whether the tile is empty.
  grass.doCollisionAction(position, 2, tile, farmer);
  assert.equal(grass.numberOfWeeds, 3, 'cut one weed (Grass.cs L380)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), grass, 'weeds remain, the tile stays');

  // The shake is still armed (maxShake > 0), so the impulse does not re-fire, and the rotation has
  // moved off upright — the mow gate would refuse. Settle it the way the tick loop does
  // (Grass.cs L306-310: halve until the snap).
  for (let i = 0; i < 200 && Math.abs(grass.shakeRotation) >= 0.001; i++) grass.tickUpdate(1 / 60);
  assert.ok(Math.abs(grass.shakeRotation) < 0.001, 'the shake settled');

  grass.doCollisionAction(position, 2, tile, farmer);
  assert.equal(grass.numberOfWeeds, 2);
  for (let i = 0; i < 200 && Math.abs(grass.shakeRotation) >= 0.001; i++) grass.tickUpdate(1 / 60);
  grass.doCollisionAction(position, 2, tile, farmer);
  assert.equal(grass.numberOfWeeds, 1);
  for (let i = 0; i < 200 && Math.abs(grass.shakeRotation) >= 0.001; i++) grass.tickUpdate(1 / 60);

  const last = grass.doCollisionAction(position, 2, tile, farmer);
  assert.equal(grass.numberOfWeeds, 0, 'the last cut emptied the tile');
  assert.equal(farm.getTerrainFeatureAt(3, 4), null, 'the feature came off the map (Grass.cs L210)');
  assert.equal(last, undefined, 'doCollisionAction answers void, like the source');
});

check('every farmer collision pays the speed debuff, and cobwebs overwrite it with -3 (Grass.cs L212-226)', () => {
  const farm = makeFarm();
  const grass = farm.setTerrainFeature(new Grass(SPRING_GRASS, 4), 3, 4);
  const farmer = makeFarmer({ tx: 3, ty: 4 });
  grass.doCollisionAction({ x: 3 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 3, y: 4 }, farmer);
  assert.equal(farmer.temporarySpeedBuff, -1, 'the debuff runs on every collision, cut or no cut (Grass.cs L220)');

  const web = farm.setTerrainFeature(new Grass(COBWEB, 1), 5, 4);
  const other = makeFarmer({ tx: 5, ty: 4 });
  web.doCollisionAction({ x: 5 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 5, y: 4 }, other);
  assert.equal(other.temporarySpeedBuff, -3, 'the cobweb arm overwrites the -1 (Grass.cs L224)');

  // A non-farmer collider pays nothing (Grass.cs L212: `who is Farmer`).
  const npc = { standingPixel: { x: 0, y: 0 } };
  grass.doCollisionAction({ x: 3 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 3, y: 4 }, npc);
  assert.equal(npc.temporarySpeedBuff, undefined, 'the debuff is a farmer-only rule');
});

check('the grass debuff rides inside getMovementSpeed\'s product, and the scale floor holds it (Character.js L864-873, Farmer.cs L8111)', () => {
  const FRAME_MS = 1000 / 60;
  // A real Character wearing the `isFarmer` marker `isFarmerCharacter` reads (Grass.js L135-137),
  // so the collision writes the debuff onto a character whose movement math is the ported one.
  const walker = new Character({ tileSize: 64, speed: 4 });
  walker.isFarmer = true;
  const base = walker.getMovementSpeed(FRAME_MS, false);
  assert.ok(Math.abs(base - 4 * 0.066 * FRAME_MS) < 1e-9, `unbuffed step is ${base}`);

  // Plain grass: the -1 lands INSIDE the product — `(speed + addedSpeed + temporarySpeedBuff) *
  // movementMultiplier * ms` (Farmer.cs L8111) — not added after the floor.
  const farm = makeFarm();
  const grass = farm.setTerrainFeature(new Grass(SPRING_GRASS, 4), 3, 4);
  grass.doCollisionAction({ x: 3 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 3, y: 4 }, walker);
  assert.equal(walker.temporarySpeedBuff, -1, 'the collision paid the -1 (Grass.cs L220)');
  assert.ok(
    Math.abs(walker.getMovementSpeed(FRAME_MS, false) - 3 * 0.066 * FRAME_MS) < 1e-9,
    'the -1 slows the whole product: (4 - 1) * 0.066 * ms',
  );

  // Book_Grass softens the debuff to -0.33 (Grass.cs L216) — the stats read duck-types to the book.
  walker.stats = { get: (key) => (key === 'Book_Grass' ? 1 : 0) }; // stats unported (Grass.js L437)
  grass.doCollisionAction({ x: 3 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 3, y: 4 }, walker);
  assert.equal(walker.temporarySpeedBuff, -0.33, 'the book arm overwrites with -0.33 (Grass.cs L216)');
  assert.ok(
    Math.abs(walker.getMovementSpeed(FRAME_MS, false) - 3.67 * 0.066 * FRAME_MS) < 1e-9,
    'the softened debuff still rides inside the product',
  );

  // Cobweb overwrites whatever the book paid with -3 (Grass.cs L224).
  const web = farm.setTerrainFeature(new Grass(COBWEB, 1), 5, 4);
  web.doCollisionAction({ x: 5 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 5, y: 4 }, walker);
  assert.equal(walker.temporarySpeedBuff, -3, 'the cobweb overwrites the book value (Grass.cs L224)');
  assert.ok(
    Math.abs(walker.getMovementSpeed(FRAME_MS, false) - 1 * 0.066 * FRAME_MS) < 1e-9,
    '(4 - 3) * 0.066 * ms — the heavy debuff still leaves a positive step here',
  );

  // The floor: a slow character under a cobweb would go negative — the product is floored at
  // `scale` (Character.js L868, the source's `Math.Max(1f, …)` at Farmer.cs L8111 scaled by tileSize/64).
  const slow = new Character({ tileSize: 64, speed: 2 });
  slow.isFarmer = true;
  web.doCollisionAction({ x: 5 * 64, y: 4 * 64, width: 64, height: 64 }, 2, { x: 5, y: 4 }, slow);
  assert.equal(slow.temporarySpeedBuff, -3);
  assert.equal(
    slow.getMovementSpeed(FRAME_MS, false),
    1,
    '(2 - 3) * 0.066 * ms is negative — the floor holds the step at one tile-space pixel',
  );
});

check('a scythe cuts two weeds per hit and the golden scythe cuts four (Grass.cs L381-388)', () => {
  const farm = makeFarm();
  const grass = farm.setTerrainFeature(new Grass(SPRING_GRASS, 4), 3, 4);
  const scythe = new MeleeWeapon({ itemId: '53' });
  assert.equal(grass.performToolAction(scythe, -1, { x: 3, y: 4 }), false, 'two of four weeds gone, tile not empty');
  assert.equal(grass.numberOfWeeds, 2, 'the scythe takes two (Grass.cs L381-384)');

  const golden = new MeleeWeapon({ itemId: '66' });
  assert.equal(grass.performToolAction(golden, -1, { x: 3, y: 4 }), true, 'the golden scythe empties the tile (Grass.cs L385-388)');
  assert.equal(grass.numberOfWeeds, -2, 'four took it past empty — the source subtracts unconditionally (Grass.cs L393)');
});

check('grass regrows in spring and on blue grass, never in winter, never past 4 weeds (Grass.cs L316-332)', () => {
  const farm = makeFarm({ season: SEASON.SPRING });

  const spring = farm.setTerrainFeature(new Grass(SPRING_GRASS, 1), 3, 4);
  const before = spring.numberOfWeeds;
  spring.dayUpdate();
  assert.ok(spring.numberOfWeeds > before && spring.numberOfWeeds <= 4, `spring grass regrew to ${spring.numberOfWeeds} (Grass.cs L321)`);

  const full = farm.setTerrainFeature(new Grass(SPRING_GRASS, 4), 4, 4);
  full.dayUpdate();
  assert.equal(full.numberOfWeeds, 4, 'the Clamp ceiling is 4 (Grass.cs L321)');

  const blue = farm.setTerrainFeature(new Grass(BLUE_GRASS, 0), 5, 4);
  blue.dayUpdate();
  assert.ok(blue.numberOfWeeds >= 1 && blue.numberOfWeeds <= 4, 'blue grass regrows too (Grass.cs L319)');
  assert.equal(blue._grassBladeHealth, 2, 'blue grass carries two blade health (Grass.cs L324-331)');

  // Winter: no regrowth for spring or blue grass — the map property duck-types neutral.
  const winterFarm = makeFarm({ season: SEASON.WINTER });
  const winterGrass = winterFarm.setTerrainFeature(new Grass(SPRING_GRASS, 1), 3, 4);
  winterGrass.dayUpdate();
  assert.equal(winterGrass.numberOfWeeds, 1, 'winter holds the weeds (Grass.cs L319)');

  const cave = farm.setTerrainFeature(new Grass(CAVE_GRASS, 1), 6, 4);
  cave.dayUpdate();
  assert.equal(cave.numberOfWeeds, 1, 'cave grass never regrows (Grass.cs L319)');
});

check('the cut-drop table is seed-folded per tile: coal and sap branches are reachable by tile choice (Grass.cs L461-476)', () => {
  // The non-spring drop table seeds on `CreateRandom(uniqueID, X * 1000, Y * 11, mineLevel,
  // timesReachedMineBottom)` (Grass.cs L463). Scanning tiles finds each branch without re-rolling:
  // the same fold the port runs, so a tile that answers the source's roll answers the port's.
  const findTile = (branch) => {
    for (let ty = 0; ty < 40; ty++) {
      for (let tx = 0; tx < 40; tx++) {
        const r = createRandomFromSeeds(0, tx * 1000.0, ty * 11.0, 0, 0);
        const first = r.NextDouble();
        if (branch === 'seed' && first < 0.005) return { tx, ty };
        const second = createRandomFromSeeds(0, tx * 1000.0, ty * 11.0, 0, 0);
        second.NextDouble();
        if (branch === 'coal' && second.NextDouble() < 0.01) return { tx, ty };
        const third = createRandomFromSeeds(0, tx * 1000.0, ty * 11.0, 0, 0);
        third.NextDouble();
        third.NextDouble();
        if (branch === 'sap' && third.NextDouble() < 0.02) return { tx, ty };
      }
    }
    return null;
  };

  const coalTile = findTile('coal');
  const sapTile = findTile('sap');
  assert.ok(coalTile, 'a coal tile exists in the scan');
  assert.ok(sapTile, 'a sap tile exists in the scan');

  const farm = makeFarm();
  farm.player = makeFarmer({ tx: 0, ty: 0 });

  const coalGrass = farm.setTerrainFeature(new Grass(CAVE_GRASS, 1), coalTile.tx, coalTile.ty);
  coalGrass.performToolAction(new MeleeWeapon(), -1, { x: coalTile.tx, y: coalTile.ty });
  const coal = farm.debris.find((d) => d.itemId === '(O)382'); // DEBRIS_RESOURCE.COAL (Debris.js L77) → the coal qualified id
  assert.ok(coal, 'the coal branch dropped (Grass.cs L470)');

  const sapGrass = farm.setTerrainFeature(new Grass(CAVE_GRASS, 1), sapTile.tx, sapTile.ty);
  sapGrass.performToolAction(new MeleeWeapon(), -1, { x: sapTile.tx, y: sapTile.ty });
  const sap = farm.debris.find((d) => d.itemId === '(O)92');
  assert.ok(sap, 'the sap branch dropped (Grass.cs L474)');
});

check('the scythe hay roll runs on spring grass and stores nothing without a silo (Grass.cs L477-512)', () => {
  const farm = makeFarm();
  farm.player = makeFarmer({ tx: 0, ty: 0 });

  // The hay arm seeds on `CreateRandom(uniqueID, X * 1000, Y * 11)` (Grass.cs L480) and rolls
  // `NextDouble() < 0.5` for the plain scythe. Scan for a tile that passes.
  let hayTile = null;
  for (let ty = 0; ty < 40 && !hayTile; ty++) {
    for (let tx = 0; tx < 40 && !hayTile; tx++) {
      const r = createRandomFromSeeds(0, tx * 1000.0, ty * 11.0);
      if (r.NextDouble() < 0.5) hayTile = { tx, ty };
    }
  }
  assert.ok(hayTile, 'a hay tile exists in the scan');

  // Two weeds so the scythe's two-per-hit cut (Grass.cs L381-384) lands the tile on exactly zero —
  // the source subtracts unconditionally (L393), so a one-weed tile would drop to -1 instead.
  const grass = farm.setTerrainFeature(new Grass(SPRING_GRASS, 2), hayTile.tx, hayTile.ty);
  const scythe = new MeleeWeapon({ itemId: '53', isScythe: true });
  grass.performToolAction(scythe, -1, { x: hayTile.tx, y: hayTile.ty });
  // The roll passed, so the arm ran; the location carries no `tryToAddHay`, so `stored` stays at
  // the count and nothing is stored — the source's "silo full" path (Grass.cs L497, GameLocation.cs
  // L16571-16576). No debris, no crash, tile empty.
  assert.equal(grass.numberOfWeeds, 0, 'the tile was cut empty');
  assert.equal(farm.debris.length, 0, 'the hay goes to a silo, not the ground — and there is no silo');
  assert.equal(farm.hayStored ?? 0, 0, 'a location without a silo stores nothing');
});

// ---------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
process.stdout.write(`${results.join('\n')}\n\n${results.length - failed.length}/${results.length} checks passed\n`);
if (failed.length) process.exitCode = 1;