/**
 * verify-tools.mjs — Phase 5B checks for `js/tools/Tool.js` (the port of `Tool.cs`, `Hoe.cs` and
 * `WateringCan.cs`) and for the swing clock in `js/characters/Farmer.js`.
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it does not
 * belong in this file. `Source Code/StardewValley/Tool.cs` is cited as `Tool.cs`, `Farmer.cs` and
 * `Game1.cs` likewise, `StardewValley.Tools/Hoe.cs` as `Hoe.cs`, `StardewValley.Tools/WateringCan.cs` as
 * `WateringCan.cs`, `StardewValley.TerrainFeatures/HoeDirt.cs` as `HoeDirt.cs` and `FarmerSprite.cs` /
 * `GameLocation.cs` / `Utility.cs` by name.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - `tilesAffected` increments `power` before switching (Tool.cs L915), so charge 0-5 means levels 1-6;
 *   - level 4 **pops** the two farthest level-3 tiles (L939-940) instead of widening — a charged swing is a
 *     3x3 block one tile ahead, 9 tiles, not the 11 its level-3 shape would grow into;
 *   - level 5 copies the list it already built **backwards** (L950-953), so the appended tiles run the other
 *     way through the fan;
 *   - the facing switch has no `default:` (L1061), so a level-6 swing with an out-of-range facing builds its
 *     5x5 around the map origin instead of around the farmer;
 *   - `Hoe.DoFunction` pays stamina from the **power argument** (Hoe.cs L56-59) and only then reads
 *     `who.toolPower` for the area (L60) — a whiff at full charge is charged like a tap;
 *   - `result.dirtHoed` counts diggable tiles the hoe could not reach (L119 sits below the passability
 *     gate), so "dirt hoed" in the stats is not "soil turned";
 *   - the watering can's refill is decided by the **aimed** tile alone (WateringCan.cs L155), whatever the
 *     swing's area covers, and the tank spends `power + 1` (L191) while its stamina is `2 * (power + 1)`
 *     (L169) — the can, unlike the hoe, pays for the tile under its own spout;
 *   - an exhausted farmer's swing takes **twice** as long (`FarmerSprite.animateOnce` L690-696), because
 *     `usingTool` is still set when the frames are built;
 *   - and the one that reads like a bug in both directions: a **stone tool cannot charge but still swings**
 *     (Tool.cs L632-636 → `endUsing` → `animateOnce`), so "upgrade level 0" means "one tile", never "no
 *     action".
 */

import assert from 'node:assert/strict';
import { GameLocation, SEASON, LAYER } from '../js/locations/GameLocation.js';
import { HoeDirt, DIRT_STATE } from '../js/terrain/HoeDirt.js';
import { Farmer, TOOL_HOLD_PER_POWER_LEVEL } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';
import { Tool, Hoe, WateringCan, UPGRADE_TIER, STANDARD_STAMINA_REDUCTION } from '../js/tools/Tool.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

const KEY = (x, y) => `${x},${y}`;

/**
 * A farm whose map carries exactly the four keys the two tools ask about, at the source's own 64 px tile so
 * every pixel figure below can be read straight off the decompile (`x / 64` at Hoe.cs L50).
 *
 * The keys are written as **empty strings** on purpose. `doesTileHaveProperty` (GameLocation.cs L13190-13197)
 * answers the property's *value*, and the callers test it with `!= null`; `Diggable` is an empty key on real
 * maps, so a truthy check anywhere in that chain would make the hoe refuse every field in the game.
 *
 * @param {{ diggable?: number[][], impassable?: number[][], water?: number[][] }} [plan] tile lists
 */
function makeFarm({ tileSize = 64, size = 40, diggable = [], impassable = [], water = [] } = {}) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  location.tileSize = tileSize;
  location.isOutdoors = true;
  location.season = SEASON.SPRING;

  const sets = {
    Diggable: new Set(diggable.map(([x, y]) => KEY(x, y))),
    Passable: new Set(impassable.map(([x, y]) => KEY(x, y))),
    Water: new Set(water.map(([x, y]) => KEY(x, y))),
  };

  location.setMap({
    layerWidth: size,
    layerHeight: size,
    tileSize,
    getTile(layer, tx, ty) {
      if (layer !== LAYER.BACK) return null; // the tools only ever read the Back layer (Hoe.cs L86)
      const properties = {};
      for (const [name, set] of Object.entries(sets)) {
        if (set.has(KEY(tx, ty))) properties[name] = '';
      }
      return Object.keys(properties).length ? { index: 1, properties, indexProperties: {} } : null;
    },
  });

  /** Turn the water on through `isWaterTile` instead of the Back-layer key (L2295 vs L2299-2303). */
  location.waterTiles = new Set();
  const baseIsWaterTile = location.isWaterTile.bind(location);
  location.isWaterTile = (tx, ty) => location.waterTiles.has(KEY(tx, ty)) || baseIsWaterTile(tx, ty);
  return location;
}

/** All tiles of a rectangle, for the `diggable` plan lists. */
function rect(x0, y0, w, h) {
  const out = [];
  for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) out.push([x, y]);
  return out;
}

/** A farmer standing still in `location`, holding `tool`, facing `facing`, at source tile scale. */
function makeFarmer(location, options = {}) {
  const {
    tx = 10,
    ty = 10,
    facing = FACING.DOWN,
    stamina = 270,
    tool = null,
    tileSize = 64,
    farmingLevel = 0,
  } = options;
  const farmer = new Farmer({ tileSize, stamina, collides: () => false, currentTool: tool, farmingLevel });
  location.addCharacter(farmer); // sets `currentLocation` the way `setNewLocation` would
  farmer.centerOnTile(tx, ty);
  farmer.facingDirection = facing;
  return farmer;
}

/** A tile's centre in pixels, in the location's own tile scale. */
function px(location, tx, ty) {
  const size = location.tileSize;
  return { x: (tx + 0.5) * size, y: (ty + 0.5) * size };
}

/** An object the hoe can break, in the shape `Hoe.DoFunction` L77-85 expects. */
function debris(tx, ty, { breakable = true } = {}) {
  return {
    tx,
    ty,
    broke: 0,
    removed: 0,
    lastTool: null,
    performToolAction(tool) {
      this.broke += 1;
      this.lastTool = tool?.toolType ?? null;
      return breakable;
    },
    performRemoveAction() {
      this.removed += 1;
    },
  };
}

/** Run the swing in flight until its use frame fires, and hand back what the tool answered. */
function swingUntilItHits(farmer, stepMs = 25) {
  for (let guard = 0; guard < 400; guard++) {
    const out = farmer.tickToolSwing(stepMs);
    if (out.fired) return out.result;
    if (out.finished) break;
  }
  return null;
}

/** Run whatever swing is in flight to its last frame, i.e. through the recovery into `canMoveNow`. */
function swingUntilItEnds(farmer, stepMs = 25) {
  for (let guard = 0; guard < 400 && farmer.toolSwing; guard++) farmer.tickToolSwing(stepMs);
}

/** Run a full `Tool.tilesAffected` call for a facing, from a fixed target tile. */
function area(power, facing, at = { x: 10, y: 10 }) {
  return new Tool().tilesAffected(at, power, { facingDirection: facing });
}

const same = (a, b) => a.x === b.x && a.y === b.y;
const has = (list, x, y) => list.some((t) => t.x === x && t.y === y);

// ---------------------------------------------------------------------------
// Tiers, tanks and the type tags the subclasses branch on
// ---------------------------------------------------------------------------

check('the upgrade tiers are the source ranks 0-4 (Tool.cs L36-44)', () => {
  assert.deepEqual(
    UPGRADE_TIER,
    { stone: 0, copper: 1, steel: 2, gold: 3, iridium: 4 },
    'a tier must be both a rank and the charge ceiling Game1.cs L13014 compares against',
  );
  assert.equal(Tool.stone, 0, 'the source also hangs them on the type');
  assert.equal(Tool.iridium, 4);
  assert.equal(new Hoe(UPGRADE_TIER.gold).upgradeTierName, 'gold');
  assert.equal(STANDARD_STAMINA_REDUCTION, 2, 'Tool.standardStaminaReduction (L34) is what both formulas use');
});

check('a new hoe and can carry the source constructor data (Hoe.cs L11-13, WateringCan.cs L53-55)', () => {
  const hoe = new Hoe();
  assert.equal(hoe.name, 'Hoe');
  assert.equal(hoe.upgradeLevel, 0, 'the constructor defaults to stone (Hoe.cs L11)');
  assert.equal(hoe.initialParentTileIndex, 21, 'sprite 21 in Tools');
  assert.equal(hoe.indexOfMenuItemView, 47, 'hotbar art 47');
  assert.equal(hoe.stackable, false);

  const can = new WateringCan();
  assert.equal(can.name, 'Watering Can');
  assert.equal(can.initialParentTileIndex, 273, 'wateringCanSpriteIndex (Tool.cs L48)');
  assert.equal(can.indexOfMenuItemView, 296, 'wateringCanMenuIndex (Tool.cs L52)');
  assert.equal(can.instantUse, false, 'neither tool resolves on the press');
});

check('the can tank steps 40/55/70/85/100 and an upgrade refills it (WateringCan.cs L111-132)', () => {
  const tanks = [0, 1, 2, 3, 4].map((tier) => new WateringCan(tier).waterCanMax);
  assert.deepEqual(tanks, [40, 55, 70, 85, 100], 'the tier ladder is waterCanMax, not a swing size');
  assert.deepEqual(
    [0, 1, 2, 3, 4, 9].map((tier) => new WateringCan(tier).waterCanMax),
    [40, 55, 70, 85, 100, 100],
    'L127-128: the switch has no iridium arm — `default` is iridium, and so is anything above it',
  );

  const can = new WateringCan(UPGRADE_TIER.stone);
  can.waterLeft = 3; // L131 is the line the smithing bench leans on
  can.upgradeLevel = UPGRADE_TIER.gold;
  assert.equal(can.waterCanMax, 85);
  assert.equal(can.waterLeft, 85, 'the upgrade hands the can back full (L131), not proportionally topped up');
});

check('a bottomless can always reads full and never spends (WateringCan.cs L14-15, L25-34, L189-192)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.steel, { isBottomless: true });
  farm.setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, farm), 10, 11);
  const who = makeFarmer(farm, { tool: can });

  assert.equal(can.waterLeft, can.waterCanMax, 'the getter reports a full tank and nothing else');
  can.doFunction(farm, px(farm, 10, 11).x, px(farm, 10, 11).y, 0, who);
  assert.equal(can.waterLeft, can.waterCanMax, 'L189-192 is inside `!isBottomless`, so a bottomless can is exempt');
  assert.equal(can._waterLeft, 70, 'the stored tank is untouched — only the getter lies, and only upward');
});

check('a swing asks the tool which animation and whether it swings at all (Tool.cs L576-621, L427-434)', () => {
  const hoe = new Hoe();
  const can = new WateringCan(UPGRADE_TIER.copper);
  assert.equal(hoe.swingAnimation(), 'hoe', 'L605-621 is the generic tool row');
  assert.equal(can.swingAnimation(), 'pour', 'L585-595 gives the can its own three-frame pour');
  assert.equal(hoe.runsSwingAnimation(), true, 'none of the five self-handling types exist in this port yet');
  assert.equal(hoe.isHeavyHitter(), true, 'Tool.isHeavyHitter (L427-434): a hoe swings hard');
  assert.equal(can.isHeavyHitter(), false, 'a can is not a heavy hitter, so it can never destroy a crop');
  assert.equal(hoe.isScythe(), false, 'L437-440: only the scythe item overrides this');
  assert.equal(hoe.canUseOnStandingTile(), false, 'Tool.CanUseOnStandingTile (L1280): a hoe cannot till its own tile');
  assert.equal(can.canUseOnStandingTile(), true, 'WateringCan L232-235: you can water the ground under your feet');
});

check('toolType is the nominal tag HoeDirt branches on (HoeDirt.cs L683-695)', () => {
  assert.equal(new Hoe().toolType, 'Hoe');
  assert.equal(new WateringCan().toolType, 'WateringCan');
  // The tag is the constructor's name, so a tool defined by a host — the demo's sowing slot — identifies
  // itself without `Tool.js` importing anything back (which would be a cycle).
  class SowTool extends Tool {}
  assert.equal(new SowTool('Seeds').toolType, 'SowTool');
});

// ---------------------------------------------------------------------------
// tilesAffected (Tool.cs L913-1074)
// ---------------------------------------------------------------------------

check('charge 0-5 maps to levels 1-6, so a tap is one tile and a full charge is 25 (L915-917)', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((charge) => area(charge, FACING.DOWN).length),
    [1, 3, 5, 9, 18, 25],
    'power++ runs before the switch (L915), which is the whole reason "power 2" covers five tiles',
  );
  assert.deepEqual(area(0, FACING.DOWN), [{ x: 10, y: 10 }], 'level 1 is only the target (L916-917)');
});

check('a level-2 swing reaches two tiles ahead, in the direction faced (L929-930, L964-965, L999-1000, L1034-1035)', () => {
  assert.deepEqual(area(1, FACING.DOWN), [
    { x: 10, y: 10 },
    { x: 10, y: 11 },
    { x: 10, y: 12 },
  ]);
  assert.deepEqual(area(1, FACING.UP), [{ x: 10, y: 10 }, { x: 10, y: 9 }, { x: 10, y: 8 }]);
  assert.deepEqual(area(1, FACING.RIGHT), [{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }]);
  assert.deepEqual(area(1, FACING.LEFT), [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }]);
});

check('level 4 drops the two farthest tiles instead of widening (L939-940, L1009-1016)', () => {
  // The level-3 shape is a five-tile spear; the level-4 branch pops its last two entries (L1009-1010) before
  // it pushes the two wings (L1011-1016). The result is a 3x3 block anchored one tile ahead — 9 tiles, not the
  // 11 a "widen the spear" reading would give.
  const list = area(3, FACING.DOWN);
  assert.equal(list.length, 9, 'the two pop() calls are the reason a gold swing is not a bigger line');
  for (const [dx, dy] of [[0, 0], [0, 1], [0, 2], [1, 2], [1, 1], [1, 0], [-1, 2], [-1, 1], [-1, 0]]) {
    assert.ok(has(list, 10 + dx, 10 + dy), `the wing tile ${10 + dx},${10 + dy} is missing`);
  }
  assert.ok(!has(list, 10, 13) && !has(list, 10, 14), 'the spear tip was popped, not kept');
});

check('level 5 copies the list it already built, backwards (L950-953, L1020-1023)', () => {
  const base = area(3, FACING.DOWN); // the 9-tile level-4 shape
  const list = area(4, FACING.DOWN); // level 5: the same 9, shifted +3 in the facing direction, appended in reverse
  assert.equal(list.length, 18);
  assert.deepEqual(list.slice(0, 9), base, 'the level-4 shape is untouched before the copy loop starts');
  for (let i = 0; i < 9; i++) {
    // The loop walks the list from the end down to 0, so copy 0 is the *last* base tile, not the first.
    const source = base[8 - i];
    assert.deepEqual(list[9 + i], { x: source.x, y: source.y + 3 }, `copy ${i} is not the reverse-order source`);
  }
  assert.equal(new Set(list.map((t) => KEY(t.x, t.y))).size, 18, 'a charged swing never tills a tile twice');
});

check('level 6 abandons the fan for a 5x5 centred two tiles ahead (L924, L1064-1071)', () => {
  const list = area(5, FACING.DOWN, { x: 10, y: 10 });
  assert.equal(list.length, 25);
  assert.equal(list[0].x, 8, 'the loop runs x from the centre minus 2, outermost');
  assert.equal(list[0].y, 10, 'its centre is ahead(0, 2) = 10,12, so y starts at 10');
  assert.deepEqual(list.at(-1), { x: 12, y: 14 }, 'the last cell is the far corner of the block');
  assert.ok(has(list, 10, 10), 'the target tile is inside the block, which is why a full charge still hits underfoot');
  assert.ok(!has(list, 10, 15), 'and nothing reaches past the block');

  const right = area(5, FACING.RIGHT, { x: 10, y: 10 });
  assert.ok(has(right, 12, 10) && has(right, 10, 8) && has(right, 10, 12), 'the block follows the facing');
  assert.equal(right[0].x, 10, 'L959: ahead(2, 0) becomes the centre');
});

check('the facing switch has no default, so a bad facing builds its 5x5 at the map origin (L1061)', () => {
  // Not a bug to fix: this is what the decompile does. `extremePowerPosition` is initialised to (0,0) at L918
  // and only the four facing arms assign it, so an out-of-range facing with `power >= 6` gets a 5x5 around
  // tile 0,0 — the farmer's own tile is not even in the list.
  const list = area(5, 4, { x: 10, y: 10 });
  assert.equal(list.length, 25, 'the area is still 25, which is the part that surprises people');
  assert.deepEqual(list[0], { x: -2, y: -2 });
  assert.ok(!has(list, 10, 10), 'nothing the farmer aimed at is affected');

  // Below level 6 the same bad facing is harmless: the switch is skipped and only the target survives.
  assert.deepEqual(area(2, -1, { x: 10, y: 10 }), [{ x: 10, y: 10 }]);
});

// ---------------------------------------------------------------------------
// Hoe.doFunction (Hoe.cs L48-120)
// ---------------------------------------------------------------------------

check('a hoe swing tills the diggable tile it lands on, as a terrain feature (L106-118)', () => {
  const farm = makeFarm({ diggable: rect(8, 8, 6, 6) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  const target = { x: 10, y: 11 };
  const result = new Hoe().doFunction(farm, px(farm, target.x, target.y).x, px(farm, target.x, target.y).y, 1, who);

  assert.deepEqual(result.aimedAt, target, 'the summary names the tile the swing was aimed at');
  assert.deepEqual(result.tilled, [target]);
  assert.equal(result.dirtHoed, 1, 'Game1.stats.DirtHoed (L119) counts the tile it turned');
  const dirt = farm.getTerrainFeatureAt(target.x, target.y);
  assert.ok(dirt instanceof HoeDirt, 'worked ground is a terrain feature, never a tile value');
  assert.equal(dirt.state, DIRT_STATE.DRY, 'dry weather opens dry soil (GameLocation.cs L13567)');
  assert.equal(farm.getTile(LAYER.BACK, target.x, target.y)?.index, 1, 'the map tile itself is untouched');
});

check('fresh soil opens already watered when it is raining outdoors (GameLocation.cs L13567)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  farm.isRaining = true;
  const who = makeFarmer(farm, { tool: new Hoe() });
  const p = px(farm, 10, 11);
  new Hoe().doFunction(farm, p.x, p.y, 1, who);
  assert.equal(farm.getTerrainFeatureAt(10, 11).state, DIRT_STATE.WATERED, 'the source tills in the rain and the dirt is born wet');

  const dry = makeFarm({ diggable: rect(9, 10, 3, 3) });
  dry.isRaining = true;
  dry.isOutdoors = false;
  const inside = makeFarmer(dry, { tool: new Hoe() });
  const q = px(dry, 10, 11);
  new Hoe().doFunction(dry, q.x, q.y, 1, inside);
  assert.equal(dry.getTerrainFeatureAt(10, 11).state, DIRT_STATE.DRY, 'the gate is `IsRainingHere() && isOutdoors`, both halves');
});

check('ground that is already tilled survives a second hoe swing (Hoe.cs L69-76, HoeDirt.cs L743-750)', () => {
  const farm = makeFarm({ diggable: rect(8, 8, 6, 6) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  const target = { x: 10, y: 11 };
  const p = px(farm, target.x, target.y);
  new Hoe().doFunction(farm, p.x, p.y, 1, who);
  const before = farm.getTerrainFeatureAt(target.x, target.y);

  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who);
  assert.deepEqual(result.tilled, [], 'the tile is not re-tilled');
  assert.deepEqual(result.cleared, [], 'and it is not removed either — a hoe gets `false` back from a HoeDirt');
  assert.equal(result.dirtHoed, 0, 'the terrain branch `continue`s (L75) before the stat line at L119');
  assert.equal(farm.getTerrainFeatureAt(target.x, target.y), before, 'the dirt object survives identity and all');
  assert.equal(before.state, DIRT_STATE.DRY);
});

check('a charged swing reaches four tiles ahead in a spear (Hoe.cs L60, L66; Tool.cs L999-1005)', () => {
  const farm = makeFarm({ diggable: rect(7, 8, 8, 8) });
  const who = makeFarmer(farm, { tool: new Hoe(), facing: FACING.DOWN });
  who.toolPower = 2; // charge 2 → level 3 → the target plus four tiles south
  const p = px(farm, 10, 10);
  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who);
  assert.deepEqual(
    result.tilled,
    [{ x: 10, y: 10 }, { x: 10, y: 11 }, { x: 10, y: 12 }, { x: 10, y: 13 }, { x: 10, y: 14 }],
    'the area comes from who.toolPower, which the source overwrites the argument with at L60',
  );
});

check('stamina is paid from the passed power, before the charge is read (Hoe.cs L56-60)', () => {
  const farm = makeFarm({ diggable: rect(7, 8, 8, 8) });
  const who = makeFarmer(farm, { tool: new Hoe(), stamina: 270 });
  who.toolPower = 4; // fully charged by the accumulator's ceiling
  const p = px(farm, 10, 10);
  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who); // L6839: `DoFunction(..., 1, ...)` always

  assert.equal(result.staminaUsed, 2, 'the cost is `2 * power` from the argument (L58), i.e. 2 whatever the charge');
  assert.equal(who.stamina, 268);
  assert.ok(result.tilled.length > 1, 'but the area is the charged one, which is the quirk: a whiff at full charge is billed as a tap');

  const skilled = makeFarmer(farm, { tool: new Hoe(), stamina: 270, farmingLevel: 5 });
  skilled.toolPower = 0;
  const q = px(farm, 12, 10);
  const cheap = new Hoe().doFunction(farm, q.x, q.y, 2, skilled);
  assert.ok(Math.abs(cheap.staminaUsed - (2 * 2 - 5 * 0.1)) < 1e-9, 'the farming level shaves a tenth per level (L58)');
});

check('an efficient tool pays nothing at all (Hoe.cs L56)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(0, { isEfficient: true }), stamina: 50 });
  const p = px(farm, 10, 11);
  const result = new Hoe(0, { isEfficient: true }).doFunction(farm, p.x, p.y, 5, who);
  assert.equal(result.staminaUsed, 0, 'the whole deduction is inside `if (!isEfficient)`');
  assert.equal(who.stamina, 50, 'so a level-6 whiff on an efficient hoe is free');
  assert.deepEqual(result.tilled, [{ x: 10, y: 11 }]);
});

check('dirtHoed counts diggable ground the hoe could not reach (Hoe.cs L86-89 vs L106, L119)', () => {
  // Tile 10,12 is diggable but its Back layer says `Passable`, which `isTilePassable` (GameLocation.cs
  // L2899-2905) reads as *impassable*. L106 refuses to till it, and L119 still counts it.
  const farm = makeFarm({ diggable: [[10, 10], [10, 11], [10, 12]], impassable: [[10, 12]] });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.toolPower = 1; // charge 1 → level 2 → the three-tile spear that reaches the blocked tile
  const p = px(farm, 10, 10);
  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who);

  assert.deepEqual(result.tilled, [{ x: 10, y: 10 }, { x: 10, y: 11 }], 'the blocked tile stays grass');
  assert.equal(result.dirtHoed, 3, 'and the stat counter still sees it');
  assert.equal(farm.getTerrainFeatureAt(10, 12), null);
});

check('un-diggable ground is skipped before the counter runs (Hoe.cs L86-89)', () => {
  const farm = makeFarm({ diggable: [[10, 11]] }); // 11,11 has no Diggable key at all
  const who = makeFarmer(farm, { tool: new Hoe() });
  const p = px(farm, 11, 11);
  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who);
  assert.deepEqual(result.tilled, []);
  assert.equal(result.dirtHoed, 0, 'the `continue` at L89 sits above L119, so a lawn is not "dirt hoed"');
});

check('an object that refuses the hoe keeps the tile until the end of the day (Hoe.cs L77-89)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  const boulder = farm.placeObject(debris(10, 11, { breakable: false }), 10, 11);

  const p = px(farm, 10, 11);
  const result = new Hoe().doFunction(farm, p.x, p.y, 1, who);

  assert.equal(boulder.broke, 1, 'the aim tile was asked, with this hoe');
  assert.equal(boulder.lastTool, 'Hoe');
  assert.equal(boulder.removed, 0, 'performRemoveAction is inside the break branch (L79-84)');
  assert.deepEqual(result.tilled, [], 'and a boulder holds the tile: makeHoeDirt asks IsTileBlockedBy (L13562)');
  assert.deepEqual(result.cleared, []);
  assert.equal(result.dirtHoed, 1, 'the ground under it is still diggable, so the stat line runs');
});

check('a charged swing breaks debris and tills the same tile in one go (Hoe.cs L77-85, L106-118)', () => {
  // Worth pinning, because it surprises people who have not read the decompile: the break branch has no
  // `continue`, so once the object is off the tile the same foreach pass goes on to ask whether the ground
  // is diggable and till it. A charged hoe at a weed breaks the weed *and* opens soil under it.
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.copper), facing: FACING.DOWN });
  who.toolPower = 1; // charge 1 → level 2 → 10,10 + 10,11 + 10,12
  const rock = farm.placeObject(debris(10, 11), 10, 11);
  const p = px(farm, 10, 10);
  const result = new Hoe(UPGRADE_TIER.copper).doFunction(farm, p.x, p.y, 1, who);

  assert.deepEqual(result.cleared, [{ x: 10, y: 11 }]);
  assert.equal(rock.removed, 1, 'performRemoveAction runs before the object leaves the map (L83-84)');
  assert.equal(farm.getObjectAt(10, 11), null);
  assert.deepEqual(
    result.tilled,
    [{ x: 10, y: 10 }, { x: 10, y: 11 }, { x: 10, y: 12 }],
    'the tile the rock was on is tilled by this very swing',
  );
});

check('the hoe stops at the map edge without complaining (GameLocation.isTileOnMap L2933-2954)', () => {
  // `tilesAffected` happily returns negative tiles and tiles past the layer; every lookup answers `null` for
  // them, so the swing just shrinks. Pinning it keeps a bounds-check "improvement" from changing the area.
  const farm = makeFarm({ size: 40, diggable: rect(0, 0, 3, 3) });
  const who = makeFarmer(farm, { tx: 1, ty: 1, facing: FACING.UP, tool: new Hoe(UPGRADE_TIER.gold) });
  who.toolPower = 3; // level 4: a 3x3 fan two tiles north of the aim, which runs off the top of the map
  const p = px(farm, 1, 1);
  const result = new Hoe(UPGRADE_TIER.gold).doFunction(farm, p.x, p.y, 1, who);
  assert.ok(result.tilled.length >= 1, 'the in-bounds part of the fan still tills');
  for (const tile of result.tilled) {
    assert.ok(tile.x >= 0 && tile.y >= 0, `tiled outside the map at ${tile.x},${tile.y}`);
  }
});

// ---------------------------------------------------------------------------
// WateringCan.doFunction (WateringCan.cs L149-230)
// ---------------------------------------------------------------------------

check('the can waters the dirt under its aim and spends power + 1 (L165-192, HoeDirt.cs L683-689)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.steel);
  const dirt = farm.setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, farm), 10, 11);
  const who = makeFarmer(farm, { tool: can });

  const p = px(farm, 10, 11);
  const result = can.doFunction(farm, p.x, p.y, 0, who);
  assert.equal(result.refilled, false);
  assert.deepEqual(result.watered, [{ x: 10, y: 11 }]);
  assert.equal(dirt.state, DIRT_STATE.WATERED, 'the dirt writes its own state; the can never touches it');
  assert.equal(result.waterUsed, 1, 'power + 1 at charge 0 (L191)');
  assert.equal(can.waterLeft, 69, 'a steel can (70) spends one at power 0');
  assert.equal(result.waterLeft, 69, 'the summary carries the tank out for the HUD');
});

check('pouring on grass waters nothing and still spends the water (L165, L191)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) }); // diggable, but nothing was ever tilled
  const can = new WateringCan(UPGRADE_TIER.copper);
  const who = makeFarmer(farm, { tool: can });
  const p = px(farm, 10, 11);
  const result = can.doFunction(farm, p.x, p.y, 0, who);
  assert.deepEqual(result.watered, []);
  assert.equal(result.waterUsed, 1, 'the tank is paid for whether or not anything drank');
  assert.equal(can.waterLeft, 54);
});

check('already-wet soil is not counted as watered twice (L174-182 via isWatered)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.steel);
  const dirt = farm.setTerrainFeature(new HoeDirt(DIRT_STATE.WATERED, farm), 10, 11);
  const who = makeFarmer(farm, { tool: can });
  const p = px(farm, 10, 11);
  const result = can.doFunction(farm, p.x, p.y, 0, who);
  assert.deepEqual(result.watered, [], 'the summary counts changes, not contacts');
  assert.equal(result.waterUsed, 1, 'and the water is gone all the same, exactly as in the shipped game');
  assert.equal(dirt.state, DIRT_STATE.WATERED);
});

check('a charged can waters its fan and pays for the tile under the spout (L167-170, L191)', () => {
  const farm = makeFarm({ diggable: rect(9, 9, 5, 6) });
  const can = new WateringCan(UPGRADE_TIER.iridium);
  for (const dy of [0, 1, 2]) farm.setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, farm), 10, 10 + dy);
  const who = makeFarmer(farm, { tool: can, stamina: 270 });
  who.toolPower = 2; // level 3 = 5 tiles: 10,10 through 10,14
  const p = px(farm, 10, 10);
  const result = can.doFunction(farm, p.x, p.y, 1, who);

  assert.equal(result.watered.length, 3, 'only the three tiles that actually hold dirt drank');
  assert.equal(result.waterUsed, 3, 'power + 1 at charge 2 (L191)');
  assert.equal(can.waterLeft, 97);
  assert.ok(
    Math.abs(result.staminaUsed - (STANDARD_STAMINA_REDUCTION * (2 + 1) - 0)) < 1e-9,
    'the can costs 2 * (power + 1), where the hoe costs 2 * power (L169 vs Hoe.cs L58)',
  );
  assert.equal(who.stamina, 264);
});

check('the refill is decided by the aimed tile, whatever the area covers (L155-158)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 4, 3), water: [[12, 11]] });
  const can = new WateringCan(UPGRADE_TIER.steel);
  can.waterLeft = 4;
  const dirt = farm.setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, farm), 10, 11);
  const who = makeFarmer(farm, { tool: can, facing: FACING.RIGHT });
  who.toolPower = 2; // the fan reaches right past the pond

  const p = px(farm, 12, 11); // aimed straight at the water
  const result = can.doFunction(farm, p.x, p.y, 1, who);
  assert.equal(result.refilled, true, 'L155 tests only the target tile');
  assert.equal(result.watered.length, 0, 'the fan is never even consulted on a refill');
  assert.equal(can.waterLeft, can.waterCanMax, 'L158 fills to the brim from 4');
  assert.equal(dirt.state, DIRT_STATE.DRY, 'and the soil inside the fan stays dry');
  assert.equal(result.staminaUsed, 0, 'a refill costs no stamina — the deduction sits in the watering branch');
  assert.equal(who.jitterStrength, 0.5, 'L157 still asks for the tremble, which is all that survives of the audio');
});

check('water is drinkable through either source route (L2295 vs L2299-2303)', () => {
  const keyed = makeFarm({ diggable: [], water: [[12, 11]] });
  assert.equal(keyed.canRefillWateringCanOnTile(12, 11), true, 'the Back-layer `Water` key');

  const hooked = makeFarm({ diggable: [] });
  hooked.waterTiles.add(KEY(7, 4));
  assert.equal(hooked.canRefillWateringCanOnTile(7, 4), true, 'the water-manager hook, which the demo map overrides');
  assert.equal(hooked.canRefillWateringCanOnTile(7, 5), false, 'and it is not "anything near water"');
});

check('an empty can waters nothing, shrugs once, and latches (L221-229, HoeDirt.cs L683)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.steel);
  can.waterLeft = 0;
  const dirt = farm.setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, farm), 10, 11);
  const who = makeFarmer(farm, { tool: can });

  const p = px(farm, 10, 11);
  const first = can.doFunction(farm, p.x, p.y, 0, who);
  assert.equal(first.empty, true);
  assert.equal(who.currentEmote, 4, 'doEmote(4) is the "nothing in here" shrug (L224)');
  assert.equal(dirt.state, DIRT_STATE.DRY, 'L165 refuses the whole watering block when the tank reads empty');
  assert.equal(who.stamina, 270, 'and it costs no stamina either');

  const second = can.doFunction(farm, p.x, p.y, 0, who);
  assert.equal(second.empty, false, 'the latch makes a held use key complain once, not every frame');

  can.tickUpdate(who, { useToolHeld: true });
  assert.equal(can.emptyCanPlayed, true, 'L242-245: the latch only clears when the key comes up');
  can.tickUpdate(who, { useToolHeld: false });
  const third = can.doFunction(farm, p.x, p.y, 0, who);
  assert.equal(third.empty, true, 'the next press complains again');
});

// ---------------------------------------------------------------------------
// Tool.beginUsing / endUsing (Tool.cs L625-747, L566-623) through Farmer
// ---------------------------------------------------------------------------

check('a stone tool cannot charge, and still swings on the press (L632-636, L605-621)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.stone) });
  who.centerOnTile(10, 10);

  const running = who.beginUsingTool();
  assert.equal(running, true, 'the farmer is mid-swing, which is what Game1.cs L11704 reads back');
  assert.equal(who.usingTool, true);
  assert.equal(who.canMove, false, 'BeginUsingTool L6859, and only canMoveNow gives it back');
  assert.ok(who.toolSwing, 'the hold ended on the press, so `endUsing` is what started the swing');
  assert.equal(who.canReleaseTool, false, 'Tool.endUsing L570 cleared it, so the release half is a no-op');

  const result = swingUntilItHits(who);
  assert.ok(result, 'the swing never reached its use frame');
  assert.deepEqual(result.tilled, [{ x: 10, y: 11 }], 'facing down from 10,10, so the tile below');
  assert.equal(who.toolPower, 0, 'nothing was ever charged');
  assert.equal(who.toolHold, 0, 'and the accumulator never armed');
});

check('a pickaxe never charges at any tier, so the tier test is only half the branch (Tool.cs L632)', () => {
  // The early return is `(!(this is FishingRod) && upgradeLevel <= 0 && !(this is MeleeWeapon)) || this is
  // Pickaxe`: the `||` is outside the tier comparison, so an iridium pickaxe ends its hold on the press
  // exactly as a stone hoe does. No Pickaxe is ported yet, so the source's `is` test is kept nominally.
  class Pickaxe extends Tool {}
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const at = px(farm, 10, 11);

  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.gold) });
  who.centerOnTile(10, 10);
  assert.equal(
    who.currentTool.beginUsing(farm, at.x, at.y, who),
    false,
    'a gold hoe keeps the hold open, which is what lets the charge window arm',
  );

  const pick = new Pickaxe(UPGRADE_TIER.gold);
  assert.equal(pick.toolType, 'Pickaxe', 'the nominal tag is the class name, as the other tools show');
  const who2 = makeFarmer(farm, { tool: pick });
  who2.centerOnTile(10, 10);
  assert.equal(pick.beginUsing(farm, at.x, at.y, who2), true, 'the tier does not matter for a pickaxe');
  assert.equal(who2.toolHold, 0, 'so there is no window for the accumulator to arm');
});

check('a stone tool never charges, however long the key is held (Game1.cs L13014)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.stone) });
  who.canReleaseTool = true; // L6861's latch, set by hand so the accumulator's own gate is the variable
  for (let frame = 0; frame < 60; frame++) who.tickToolCharge(1000 / 60, { held: true });
  assert.equal(who.toolPower, 0, 'upgradeLevel 0 > toolPower 0 is false on the first frame and forever');
  assert.equal(who.toolHold, 0, 'so the window is never even armed — holding a stone hoe does nothing');

  who.currentTool = new Hoe(UPGRADE_TIER.copper);
  assert.equal(who.tickToolCharge(1000 / 60, { held: true }), false, 'the first frame only arms the hold');
  assert.equal(who.toolHold, TOOL_HOLD_PER_POWER_LEVEL, 'Game1.toolHoldPerPowerupLevel, 600 ms (Game1.cs L345)');
  assert.equal(who.toolHoldStartTime, 600, 'L13022 keeps the window for a progress ring');
  let charges = 0;
  for (let frame = 0; frame < 120; frame++) if (who.tickToolCharge(1000 / 60, { held: true })) charges += 1;
  assert.equal(charges, 1, 'one notch is all a copper tool is allowed (L13014 again once toolPower is 1)');
  assert.equal(who.toolPower, 1);
});

check('the charge window scales with the tool animation speed (Game1.cs L13016-13022)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const fast = new Hoe(UPGRADE_TIER.iridium, { animationSpeedModifier: 0.5 });
  const who = makeFarmer(farm, { tool: fast });
  who.canReleaseTool = true;
  who.tickToolCharge(1000 / 60, { held: true });
  assert.equal(who.toolHold, 300, '600 * AnimationSpeedModifier, so a quick tool charges twice as fast too');

  who.stamina = 0.5;
  who.toolPower = 0;
  who.toolHold = 0;
  assert.equal(who.tickToolCharge(100, { held: true }), false, 'L13011 gates the whole accumulator on Stamina >= 1');
  assert.equal(who.toolHold, 0, 'not even armed');

  who.stamina = 270;
  who.toolPower = 5;
  who.toolHold = 0;
  assert.equal(who.tickToolCharge(100, { held: true }), false, 'an iridium tool caps at charge 5 (L13014)');

  who.toolPower = 0;
  who.toolHold = 0;
  assert.equal(who.tickToolCharge(100, { held: false }), false, 'a released key stops the charge dead (flag2 at L13011)');
});

check('a hoe swing fires 190 ms in and releases the farmer at 475 ms (FarmerSprite.cs L1267-1274)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.beginUsingTool();
  const swing = who.toolSwing;
  assert.deepEqual(swing.frames, [150, 40, 40, 170, 75], 'animateOnce(160, 60, 8) builds the five tool frames');
  assert.equal(swing.fireAt, 190, 'frame 68 runs Farmer.useTool (L1271), after 150 + 40 ms of wind-up');
  assert.equal(swing.total, 475, 'and canMoveNow only fires at the end of frame 70 (L1273)');

  assert.equal(who.tickToolSwing(189).fired, false, 'the tool hit early');
  assert.equal(farm.terrainFeatures.size, 0);
  assert.equal(who.tickToolSwing(2).fired, true, 'the swing landed a frame late instead of 25 ms early');
  assert.equal(who.usingTool, true, 'still on the recovery frame: useTool does not clear UsingTool (Farmer.cs L6828-6844)');
  assert.equal(who.canMove, false, 'movement comes back later than the hit, which is what gives a swing its weight');
  assert.equal(who.tickToolSwing(284).finished, true, '475 - 191 = 284 ms of recovery');
  assert.equal(who.canMove, true, 'Farmer.canMoveNow (L6789-6797)');
  assert.equal(who.usingTool, false);
  assert.equal(who.toolSwing, null);
});

check('the recovery hold is what a charge actually buys (L1272)', () => {
  const farm = makeFarm({ diggable: rect(7, 8, 8, 8) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.iridium) });
  who.toolPower = 4;
  const swing = who.beginToolSwing();
  assert.deepEqual(swing.frames, [150, 40, 40, 290, 75], 'the hold frame is (170 + toolPower * 30)');
  assert.equal(swing.total, 475 + 30 * 4, 'the charge lengthens the swing; the wind-up does not move');
  assert.equal(swing.fireAt, 190, 'so a charged swing hits at exactly the same moment as a tap');
});

check('the pour ignores the tool speed modifier (FarmerSprite.cs L1435-1464)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.copper, { animationSpeedModifier: 0.25 });
  const who = makeFarmer(farm, { tool: can });
  who.centerOnTile(10, 10);
  who.canReleaseTool = true;
  who.toolHold = 0;
  const swing = who.beginToolSwing();
  assert.deepEqual(swing.frames, [0, 75, 100, 500], 'animateOnce(164|172|180|188, 125f, 3) is one table, four facings');
  assert.equal(swing.fireAt, 175, 'its use behavior is `behaviorAtEndOfFrame` (L1456), so it includes its own 100 ms');
  assert.equal(swing.total, 675, 'and the 500 ms follow-through is the can being slow, not a bug');

  const hoe = new Hoe(UPGRADE_TIER.copper, { animationSpeedModifier: 0.5 });
  who.currentTool = hoe;
  const fast = who.beginToolSwing();
  assert.deepEqual(fast.frames, [75, 20, 20, 85, 37], 'the hoe row does scale, and trunc is the source cast, not rounding');
  assert.equal(fast.total, 237);
});

check('an exhausted farmer swings at half speed (FarmerSprite.animateOnce L690-696)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(), stamina: 0 });
  who.usingTool = true; // the test is `Stamina <= 0 && usingTool`, and usingTool is still set here because
  // canMoveNow is the line that clears it (Farmer.cs L6792) and it has not run yet
  const swing = who.beginToolSwing();
  assert.deepEqual(swing.frames, [300, 80, 80, 340, 150], 'every built frame is doubled');
  assert.equal(swing.total, 950, 'so the swing that finishes you off is the slow one you can watch');

  // `Tool.endUsing`'s `addedAnimationMultiplayer` argument (L571) exists to do the same thing from the other
  // side, and it is dead code here for the same reason: the doubling already happened by the time it could run.
  who.stamina = 270;
  assert.equal(who.beginToolSwing().total, 475, 'and it is not a ratchet: a rested farmer swings at full speed');
});

check('useTool aims by facing and spends the aim (Farmer.cs L6839-6841)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.centerOnTile(10, 10);
  who.lastClick = { x: 0, y: 0 };
  who.beginUsingTool();
  const result = swingUntilItHits(who);
  assert.deepEqual(result.tilled, [{ x: 10, y: 11 }], 'a zeroed lastClick answers from FacingDirection');
  assert.deepEqual(who.lastClick, { x: 0, y: 0 }, 'L6841 zeroes the aim, which is what makes the next swing face-based');
  assert.equal(who.toolActionResult, result, 'the summary is left on the farmer for a host with no caller to return it to');
});

check('a click inside reach swings at the clicked tile instead of the facing one', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.centerOnTile(10, 10); // facing down; the click is on the tile to the right
  const target = px(farm, 11, 10);
  who.lastClick = target; // `aimIsReachable` (Utility.cs L4118) is one tile of Chebyshev distance
  assert.equal(who.aimIsReachable(target, 1), true);
  who.beginUsingTool();
  const result = swingUntilItHits(who);
  assert.deepEqual(result.tilled, [{ x: 11, y: 10 }], 'the aim moved the swing');
});

check('a click past arm’s length falls back to the facing tile (Utility.withinRadiusOfPlayer L4118-4126)', () => {
  const farm = makeFarm({ diggable: rect(8, 8, 12, 12) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.centerOnTile(10, 10);
  who.lastClick = px(farm, 15, 15); // five tiles away: unreachable by the source's own reach test
  who.beginUsingTool();
  const result = swingUntilItHits(who);
  assert.deepEqual(result.tilled, [{ x: 10, y: 11 }], 'an over-long click does not refuse, it swings at the facing tile');
});

check('a stone can refills by swinging at water, through doFunction (L155-158)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3), water: [[10, 11]] });
  const can = new WateringCan(UPGRADE_TIER.stone);
  can.waterLeft = 3;
  const who = makeFarmer(farm, { tool: can });
  who.centerOnTile(10, 10); // facing down at the pond
  who.beginUsingTool(); // L632-636: a stone can is not exempt from swinging
  assert.ok(who.toolSwing, 'so the refill rides on the pour animation');
  const result = swingUntilItHits(who);
  assert.equal(result.refilled, true);
  assert.equal(can.waterLeft, can.waterCanMax, 'from 3 straight to 40');
});

check('an upgradeable can dips on the press and fills on that animation (L645-666, FarmerSprite L1451-1458)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3), water: [[10, 11]] });
  const can = new WateringCan(UPGRADE_TIER.copper);
  can.waterLeft = 0;
  const who = makeFarmer(farm, { tool: can });
  who.centerOnTile(10, 10);

  who.beginUsingTool(); // not the stone early-return: upgradeLevel 1, so the refill pose branch runs
  assert.equal(who.canReleaseTool, false, 'L666: releasing the key must not start a second action behind the dip');
  assert.ok(who.toolSwing, 'and the port starts the dip animation, which is the same table as the pour');

  const result = swingUntilItHits(who);
  assert.equal(result.refilled, true, 'the water comes from DoFunction L158 on the animation’s use frame');
  assert.equal(can.waterLeft, can.waterCanMax);
  swingUntilItEnds(who); // the follow-through frame, which is where L1457's `canMoveNow` sits
  assert.equal(who.canMove, true, 'canMoveNow (L1457) is the only thing that unfreezes the farmer after a dip');
  assert.equal(who.usingTool, false);
});

check('an empty can’s press runs the shrug and never starts a swing (L668-673)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const can = new WateringCan(UPGRADE_TIER.copper);
  can.waterLeft = 0;
  const who = makeFarmer(farm, { tool: can });
  who.centerOnTile(10, 10);

  who.beginUsingTool();
  assert.equal(who.toolSwing, null, 'the empty can has no animation to wait for');
  assert.equal(who.usingTool, false, 'Game1.toolAnimationDone clears it (Game1.cs L11112)');
  assert.equal(who.canMove, true, 'L671');
  assert.equal(who.canReleaseTool, false, 'L672');
  assert.equal(who.currentEmote, 4, 'the shrug ran on the press line, inside doFunction');
  assert.equal(farm.terrainFeatures.size, 0, 'and nothing was watered, because there was nothing to water with');
});

check('a swing whose animation is dropped hands the farmer back (Farmer.forceCanMove L7128-7143)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe() });
  who.beginUsingTool();
  who.toolSwing = null; // a host that abandons the swing without calling canMoveNow is the dead state the
  // shipped game recovers from; assert the recovery line still works
  who.forceCanMove();
  assert.equal(who.canMove, true);
  assert.equal(who.usingTool, false);
  assert.equal(who.pauseForSingleAnimation, false);
  assert.equal(who.xVelocity, 0);
});

// ---------------------------------------------------------------------------
// Stamina accounting and the two exhaustion messages (Farmer.cs L6887-6906)
// ---------------------------------------------------------------------------

check('the low-energy warning fires once, in the 15-point window (Farmer.cs L6898-6901)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(), stamina: 16 });
  const p = px(farm, 10, 11);
  const first = new Hoe().doFunction(farm, p.x, p.y, 2, who); // 4 spent: 16 -> 12
  assert.equal(first.lowWarning, true, 'crossing 15 on the way down is the whole test');
  assert.equal(first.exhaustedNow, false);

  const again = new Hoe().doFunction(farm, px(farm, 11, 11).x, px(farm, 11, 11).y, 1, who); // 12 -> 10
  assert.equal(again.lowWarning, false, 'a second swing already below 15 says nothing');
  assert.equal(again.exhaustedNow, false);
});

check('the last swing of the day says so once and sets the day’s latch (Farmer.cs L6891-6905)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(), stamina: 1 });
  const p = px(farm, 10, 11);
  const result = new Hoe().doFunction(farm, p.x, p.y, 2, who); // 1 - 4 = -3
  assert.equal(result.exhaustedNow, true, 'the message is shown for the swing that crossed zero, not later');
  assert.equal(result.lowWarning, false, 'and not both at once (L6890 / L6897 are an if-else pair)');
  assert.ok(who.stamina < 0, 'the source lets stamina go negative: a swing is paid for after it is committed');
  assert.equal(who.exhausted, true, 'L6902-6905, one-way for the day');
  assert.equal(who.currentEmote, 36, 'doEmote(36) is the collapsed-and-exhausted emote (L6896)');
  assert.equal(who.running, false, 'L6895 takes the run key away');

  const next = new Hoe().doFunction(farm, px(farm, 11, 11).x, px(farm, 11, 11).y, 2, who);
  assert.equal(next.exhaustedNow, false, 'the latch means "too exhausted" is said once per day');
});

check('an exhausted swing is charged by the accumulator but not advanced (Game1.cs L13011)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.iridium), stamina: 0 });
  who.canReleaseTool = true;
  who.tickToolCharge(1000, { held: true });
  assert.equal(who.toolPower, 0, 'Stamina >= 1 is the first gate on L13011, so an exhausted farmer cannot charge');

  who.stamina = 1;
  who.tickToolCharge(1000 / 60, { held: true });
  assert.equal(who.toolHold, 600, 'one point of stamina is enough to start building a charge');
});

// ---------------------------------------------------------------------------
// The whole phase, end to end: press → charge → release → hit → walk again
// ---------------------------------------------------------------------------

check('a swing charged to a gold hoe’s ceiling tills a 3x3 fan, billed as a tap', () => {
  const farm = makeFarm({ diggable: rect(8, 8, 8, 8) });
  const hoe = new Hoe(UPGRADE_TIER.gold);
  const who = makeFarmer(farm, { tool: hoe, facing: FACING.DOWN });
  who.centerOnTile(10, 10);

  who.beginUsingTool(); // charged tools do NOT swing on the press: the hold stays open
  assert.equal(who.toolSwing, null, 'which is the whole difference from a stone tool');
  assert.equal(who.canReleaseTool, true, 'L6861, so the release half has something to run');

  who.toolPower = 3; // a gold hoe's ceiling — the accumulator stops at `upgradeLevel > toolPower` (L13014)
  assert.equal(who.endUsingTool(), true, 'Game1.cs L13003-13005 on the release');
  assert.equal(who.toolSwing.total, 475 + 30 * 3, 'the charge lengthens the hold frame (FarmerSprite.cs L1272)');

  const result = swingUntilItHits(who);
  assert.deepEqual(result.aimedAt, { x: 10, y: 11 }, 'a facing swing lands one tile ahead: GetToolLocation is 48 px past the box (Character.cs L1237)');
  assert.equal(result.tilled.length, 9, 'level 4 of the area maths (Tool.cs L1009-1016)');
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = 0; dy <= 2; dy++) {
      assert.ok(has(result.tilled, 10 + dx, 11 + dy), `the fan is missing ${10 + dx},${11 + dy}`);
    }
  }
  assert.equal(result.staminaUsed, 2, 'billed as the tap `Farmer.useTool` passed (Farmer.cs L6839, Hoe.cs L58)');
  assert.equal(who.canMove, false, 'the farmer is still in the recovery frames when the ninth tile turns');
});

check('sowing is the one tool that resolves on the press (Tool.cs L638-644)', () => {
  class SeedTool extends Tool {
    constructor() {
      super('Parsnip Seeds', UPGRADE_TIER.stone, 0, 0, { instantUse: true, stackable: true });
    }

    doFunction(location, x, y, _power, _who) {
      const size = location.tileSize;
      const tile = { x: Math.trunc(x / size), y: Math.trunc(y / size) };
      this.calls = (this.calls ?? 0) + 1;
      return { aimedAt: tile, sowed: [tile], refused: null };
    }
  }

  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const seeds = new SeedTool();
  const who = makeFarmer(farm, { tool: seeds, facing: FACING.DOWN });
  who.centerOnTile(10, 10);

  who.beginUsingTool();
  assert.equal(seeds.calls, 1, 'an instantUse tool runs toolAnimationDone on the press, DoFunction included (L640)');
  assert.equal(who.usingTool, false, 'L643 unwinds the hold on the spot');
  assert.equal(who.canMove, true, 'L641: sowing never stops the farmer walking');
  assert.equal(who.canReleaseTool, false, 'L642, so the release cannot swing a second time');
  assert.equal(who.toolSwing, null, 'and there is no animation to run at all');
  assert.equal(who.toolActionResult.sowed.length, 1);
});

check('toolPowerIncrease caps at five and drives the jitter ladder (Farmer.cs L6972-7009)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.iridium) });
  const strength = [];
  for (let notch = 0; notch < 6; notch++) {
    who.toolPowerIncrease();
    strength.push(who.jitterStrength);
  }
  assert.equal(who.toolPower, 6, 'the method itself does not clamp; only the accumulator’s gate does (Game1.cs L13014)');
  assert.deepEqual(strength, [0.25, 0.5, 1, 2, 3, 3], 'so the shake tops out at power 5 and the ladder is the source’s');

  who.stopJittering(); // Farmer.cs L8180-8184, both halves together
  assert.equal(who.jitterStrength, 0);
  assert.deepEqual(who.jitter, { x: 0, y: 0 });
});

check('a pickaxe-style tool skips charge 1 as the source does (Farmer.cs L6973-6976)', () => {
  const farm = makeFarm({ diggable: rect(9, 10, 3, 3) });
  const who = makeFarmer(farm, { tool: new Hoe(UPGRADE_TIER.iridium) });
  class Pickaxe extends Tool {}
  who.currentTool = new Pickaxe('Pickaxe', UPGRADE_TIER.copper);
  who.toolPowerIncrease();
  assert.equal(who.toolPower, 3, 'the first charge jumps 1 -> 3, because a pickaxe’s level-1 swing is a weak level-2 swing');
});

// ---------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;
