/**
 * verify-mineshaft.mjs — mine-phase checks for `js/locations/MineShaft.js`, `Mine.js` and the
 * tile-property suite they pulled into `GameLocation.js`.
 *
 * Same rule as the other suites: every expectation points at a line in
 * `Source Code/StardewValley.Locations/MineShaft.cs` (or `Mine.cs` / `GameLocation.cs`), and the quirks
 * are pinned as loudly as the features. The ones this file exists to protect are the ones a
 * well-meaning refactor would "fix":
 *   - `getMineArea`'s L3888 line reads `mineLevel`, not `level` (a real source bug, kept);
 *   - `isTileClearForMineObjects` passes the C#'s explicit masks — `None` for ignorePassables, not the
 *     `~Objects` base default (L2624);
 *   - `findLadder`'s shaft-fall landing is guarded by `if (this.map)` — the source reads
 *     `map.Layers[0]` directly and would throw on a tileless map (L905-906);
 *   - `setMapTile`'s frozen-tile branch: a frozen tile on a matching sheet takes the recreate branch,
 *     which is the only way the demo's frozen map accepts a paint (L14594-14600);
 *   - the shaft fall's `Next(3, 9)` is max-exclusive — 3…8 levels, not 3…9.
 *
 * No DOM is needed: the map is the tiny stub below, and the `Game1` globals the mine reads are the
 * level's own stand-in fields.
 */

import assert from 'node:assert/strict';
import {
  MineShaft,
  MINE_FROST_LEVEL,
  MINE_LAVA_LEVEL,
  UPPER_AREA,
  JUNGLE_AREA,
  FROST_AREA,
  LAVA_AREA,
  DESERT_AREA,
  BOTTOM_OF_MINE_LEVEL,
  QUARRY_MINE_SHAFT,
  MINE_FEATURE_BARRELS,
  MINE_FEATURE_CHESTS,
  MINE_FEATURE_COAL_CART,
  MINE_FEATURE_ELEVATOR,
  MINE_TILE_SHEET_ID,
  DIRECTIONS_TILE_VECTORS,
} from '../js/locations/MineShaft.js';
import { MineInfo } from '../js/locations/MineInfo.js';
import { Mine } from '../js/locations/Mine.js';
import { GameLocation, COLLISION_MASK } from '../js/locations/GameLocation.js';
import { Farmer } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { UPGRADE_TIER } from '../js/tools/Tool.js';
import { GreenSlime } from '../js/characters/GreenSlime.js';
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

/** Wipe the class-level state between checks so one test's bookkeeping cannot leak into the next. */
function resetStatics() {
  MineShaft.permanentMineChanges.clear();
  MineShaft.mushroomLevelsGeneratedToday.clear();
}

/**
 * The mine map stand-in: sparse tiles keyed `Layer|x_y`, each `{ properties, indexProperties,
 * tilesheetId, index }`. The three members the mine's tile reads delegate to match the C# contracts —
 * `hasTileAt` defaults `false` (GameLocation.cs L14737), `getTileIndexAt` defaults `-1` (L14786), and a
 * `tilesheetId` narrows the question to tiles on that sheet (L14734, L14761).
 * @param {number} [width] @param {number} [height]
 */
function stubMap(width = 20, height = 20) {
  const tiles = new Map();
  const key = (layer, x, y) => `${layer}|${x}_${y}`;
  return {
    layerWidth: width,
    layerHeight: height,
    tileSize: 16,
    getTile(layer, x, y) {
      return tiles.get(key(layer, x, y)) ?? null;
    },
    hasTileAt(x, y, layer, tilesheetId = null) {
      const tile = tiles.get(key(layer, x, y));
      if (!tile) return false;
      return tilesheetId == null || tile.tilesheetId === tilesheetId; // L14734: "or null for any tilesheet"
    },
    getTileIndexAt(x, y, layer, tilesheetId = null) {
      const tile = tiles.get(key(layer, x, y));
      if (!tile) return -1;
      if (tilesheetId != null && tile.tilesheetId !== tilesheetId) return -1; // L14761: wrong sheet is a miss
      return tile.index ?? -1;
    },
    setTile(layer, x, y, tile) {
      tiles.set(key(layer, x, y), tile);
      return tile;
    },
  };
}

/** A tile on the mine sheet — the sheet every mine tile query names (MineShaft.cs L71). */
const mineTile = (index, properties = {}) => ({
  properties,
  indexProperties: {},
  tilesheetId: MINE_TILE_SHEET_ID,
  index,
});

/**
 * A "clear stone ground" tile for the ladder tests: a Back tile typed `Stone` on the mine sheet, with no
 * Front and no Buildings tile on top — the shape `isTileOnClearAndSolidGround` (L2665-2672) and
 * `isTileClearForMineObjects` (L2618-2654) accept.
 */
function stoneGround(map, x, y) {
  map.setTile('Back', x, y, mineTile(0, { Type: 'Stone' })); // L2636-2640: the `Type=Stone` Back property
}

/** A level on a stub map, the way the session would hand it over. */
function makeShaft(level = 3, { width = 20, height = 20 } = {}) {
  const shaft = new MineShaft(level);
  const map = stubMap(width, height);
  shaft.setMap(map);
  return { shaft, map };
}

// ---------------------------------------------------------------------------
// Constants (MineShaft.cs L34-71)
// ---------------------------------------------------------------------------

check('area constants match the source: frost 40, lava 80, upper 0, jungle 10, frost 40, lava 80, desert 121', () => {
  assert.equal(MINE_FROST_LEVEL, 40); // L34
  assert.equal(MINE_LAVA_LEVEL, 80); // L36
  assert.equal(UPPER_AREA, 0); // L38
  assert.equal(JUNGLE_AREA, 10); // L40
  assert.equal(FROST_AREA, 40); // L42
  assert.equal(LAVA_AREA, 80); // L44
  assert.equal(DESERT_AREA, 121); // L46
});

check('bottom level 120 and quarry id 77377 match the source', () => {
  assert.equal(BOTTOM_OF_MINE_LEVEL, 120); // L48
  assert.equal(QUARRY_MINE_SHAFT, 77377); // L50
});

check('feature ids and the mine tile sheet match the source', () => {
  assert.equal(MINE_FEATURE_BARRELS, 0); // L54
  assert.equal(MINE_FEATURE_CHESTS, 1); // L56
  assert.equal(MINE_FEATURE_COAL_CART, 2); // L58
  assert.equal(MINE_FEATURE_ELEVATOR, 3); // L60
  assert.equal(MINE_TILE_SHEET_ID, 'mine'); // L71
});

check('DirectionsTileVectors keeps the source order: up, right, down, left', () => {
  // Utility.cs L80-86, read by the BFS at L2053-2054.
  assert.deepEqual(
    DIRECTIONS_TILE_VECTORS.map((v) => `${v.x},${v.y}`),
    ['0,-1', '1,0', '0,1', '-1,0'],
  );
});

// ---------------------------------------------------------------------------
// Constructor and level name (L361-371, L4927-4934)
// ---------------------------------------------------------------------------

check('a MineShaft is a GameLocation, named UndergroundMine<n> at its level', () => {
  // L32: `MineShaft : GameLocation`; L364: `name.Value = GetLevelName(level)`; L4933.
  const { shaft } = makeShaft(3);
  assert.ok(shaft instanceof GameLocation);
  assert.equal(shaft.name, 'UndergroundMine3');
  assert.equal(shaft.mineLevel, 3); // L363
});

check('GetLevelName appends the forced layout when one is given', () => {
  assert.equal(MineShaft.GetLevelName(5), 'UndergroundMine5'); // L4933
  assert.equal(MineShaft.GetLevelName(5, 2), 'UndergroundMine5:2'); // L4929-4932
});

check('the desert arm slows the clock: area 121 gets 200 extra ms per minute', () => {
  // L367-370: `!Game1.IsMultiplayer && getMineArea() == 121` → `ExtraMillisecondsPerInGameMinute = 200`.
  assert.equal(new MineShaft(121).extraMillisecondsPerInGameMinute, 200);
  assert.equal(new MineShaft(3).extraMillisecondsPerInGameMinute, 0); // L369 only writes in the desert arm
});

check('level state starts at the source defaults', () => {
  const { shaft } = makeShaft(3);
  assert.equal(shaft.stonesLeftOnThisLevel, 0); // L219-229
  assert.deepEqual(shaft.tileBeneathLadder, { x: 0, y: 0 }); // L231-241, L835: Vector2.Zero
  assert.deepEqual(shaft.tileBeneathElevator, { x: 0, y: 0 }); // L243-253, L835
  assert.deepEqual(shaft.ElevatorLightSpot, { x: 0, y: 0 }); // L255-265
  assert.equal(shaft.ladderHasSpawned, false); // L92
  assert.equal(shaft.isFallingDownShaft, false); // L98
  assert.equal(shaft.isQuarryArea, false); // L303-313
  assert.deepEqual(shaft.lighting, { r: 255, g: 255, b: 255 }); // L327-337: NetColor(Color.White)
  assert.equal(typeof shaft.mineRandom.NextDouble, 'function'); // L77: `Random mineRandom = new Random()`
});

check('EnemyCount counts the monsters on the level via the isMonster tag (L351)', () => {
  // L351: `Enumerable.Count(characters, (NPC p) => p is Monster)`.
  // A hand-built level runs no spawn pass, so it stays at zero; a pushed GreenSlime counts
  // through its nominal tag — the type test the count lives on.
  assert.equal(makeShaft(3).shaft.EnemyCount, 0);
  const { shaft } = makeShaft(3);
  shaft.characters.push(new GreenSlime({ position: { x: 256, y: 128 }, mineLevel: 3 }));
  assert.equal(shaft.EnemyCount, 1);
  shaft.characters.push(new GreenSlime({ position: { x: 320, y: 128 }, mineLevel: 3 }));
  assert.equal(shaft.EnemyCount, 2);
});

// ---------------------------------------------------------------------------
// getMineArea (L3825-3896)
// ---------------------------------------------------------------------------

check('getMineArea reads mineLevel when no level is given', () => {
  // L3827-3830: `if (level == -1) level = mineLevel;`
  assert.equal(makeShaft(5).shaft.getMineArea(), UPPER_AREA); // level 5 → upper
  assert.equal(makeShaft(45).shaft.getMineArea(), FROST_AREA); // level 45 → frost
});

check('levels 80-120 are the lava area', () => {
  // L3837-3878: `case 80 … case 120: return 80;`
  const { shaft } = makeShaft(3);
  assert.equal(shaft.getMineArea(80), LAVA_AREA);
  assert.equal(shaft.getMineArea(120), LAVA_AREA);
  assert.equal(shaft.getMineArea(79), FROST_AREA); // L3884-3887: 79 >= 40 → frost
});

check('levels above 120 are the desert', () => {
  // L3880-3883: `if (level > 120) return 121;`
  assert.equal(makeShaft(3).shaft.getMineArea(121), DESERT_AREA);
});

check('the quarry id falls out of the switch to 77377', () => {
  // L3835-3836: `case 77377: break;` then L3895: `return 77377;`
  assert.equal(makeShaft(3).shaft.getMineArea(QUARRY_MINE_SHAFT), QUARRY_MINE_SHAFT);
});

check('a quarry level answers 77377 from the flag, not the level', () => {
  // L3831: `if (!isQuarryArea)` guards the switch; L3895 answers 77377 outside it.
  const { shaft } = makeShaft(3);
  shaft.isQuarryArea = true; // L303-313
  assert.equal(shaft.getMineArea(), QUARRY_MINE_SHAFT);
  assert.equal(shaft.getMineArea(5), QUARRY_MINE_SHAFT);
});

check('QUIRK: the L3888 jungle test reads mineLevel, not the level argument', () => {
  // L3888: `if (level > 10 && mineLevel < 30) return 10;` — a real source bug, kept exactly as written.
  // A deep instance (past 30) answers 0 for a jungle-range level; a shallow instance answers 10 for a
  // level that is not jungle at all.
  assert.equal(makeShaft(35).shaft.getMineArea(15), UPPER_AREA); // would be JUNGLE_AREA if it read `level`
  assert.equal(makeShaft(5).shaft.getMineArea(35), JUNGLE_AREA); // would be UPPER_AREA if it read `level`
  // The honest reading: a jungle-range level on a shallow instance is jungle.
  assert.equal(makeShaft(5).shaft.getMineArea(15), JUNGLE_AREA); // L3888-3891: 15 > 10 && 5 < 30 → 10
});

// ---------------------------------------------------------------------------
// isSideBranch / isDarkArea / GetAdditionalDifficulty (L3898-3905, L2609-2616, L3381-3392)
// ---------------------------------------------------------------------------

check('isSideBranch is true only for the quarry id', () => {
  // L3898-3905: `level == -1 → mineLevel`, then `level == 77377`.
  const { shaft } = makeShaft(QUARRY_MINE_SHAFT);
  assert.equal(shaft.isSideBranch(), true);
  assert.equal(shaft.isSideBranch(77377), true);
  assert.equal(makeShaft(3).shaft.isSideBranch(), false);
  assert.equal(makeShaft(3).shaft.isSideBranch(77377), true); // the argument wins over the instance (L3900-3902)
});

check('isDarkArea: past level 30 of each 40, but never in the frost area', () => {
  // L2609-2616: `loadedDarkArea || mineLevel % 40 > 30`, then `getMineArea() != 40`.
  assert.equal(makeShaft(35).shaft.isDarkArea(), true); // 35 % 40 = 35 > 30, area 0 ≠ 40
  assert.equal(makeShaft(75).shaft.isDarkArea(), false); // 75 % 40 = 35 > 30, but area 40 → false (L2613)
  assert.equal(makeShaft(5).shaft.isDarkArea(), false); // 5 % 40 = 5, not > 30 (L2615)
  const { shaft } = makeShaft(5);
  shaft.loadedDarkArea = true; // L96
  assert.equal(shaft.isDarkArea(), true); // the loaded flag short-circuits the modulo test (L2611)
});

check('GetAdditionalDifficulty reads the world-state stand-ins by level range', () => {
  // L3381-3392: quarry → 0; above 120 → SkullCavesDifficulty; else MinesDifficulty.
  const quarry = makeShaft(QUARRY_MINE_SHAFT).shaft;
  quarry.skullCavesDifficulty = 7;
  quarry.minesDifficulty = 9;
  assert.equal(quarry.GetAdditionalDifficulty(), 0); // L3383-3386
  const skull = makeShaft(121).shaft;
  skull.skullCavesDifficulty = 7;
  skull.minesDifficulty = 9;
  assert.equal(skull.GetAdditionalDifficulty(), 7); // L3387-3390
  const normal = makeShaft(3).shaft;
  normal.skullCavesDifficulty = 7;
  normal.minesDifficulty = 9;
  assert.equal(normal.GetAdditionalDifficulty(), 9); // L3391
});

// ---------------------------------------------------------------------------
// Feature bookkeeping (L750-830)
// ---------------------------------------------------------------------------

check('canAdd: a level with no MineInfo entry can always offer everything', () => {
  // L769: TryGetValue misses → L783: `return true`.
  resetStatics();
  const { shaft } = makeShaft(3);
  assert.equal(shaft.canAdd(MINE_FEATURE_BARRELS, 99), true);
  assert.equal(shaft.canAdd(MINE_FEATURE_ELEVATOR, 99), true);
});

check('canAdd compares each feature against its counter', () => {
  // L773-780: barrels/chests/coal carts compare `left > numberSoFar`; the elevator is `elevator === 0`.
  resetStatics();
  const { shaft } = makeShaft(3);
  const info = new MineInfo();
  info.platformContainersLeft = 6;
  info.chestsLeft = 1;
  info.coalCartsLeft = 1;
  info.elevator = 0;
  MineShaft.permanentMineChanges.set(3, info);
  assert.equal(shaft.canAdd(MINE_FEATURE_BARRELS, 5), true); // 6 > 5 (L773-774)
  assert.equal(shaft.canAdd(MINE_FEATURE_BARRELS, 6), false); // 6 > 6 fails
  assert.equal(shaft.canAdd(MINE_FEATURE_CHESTS, 0), true); // 1 > 0 (L775-776)
  assert.equal(shaft.canAdd(MINE_FEATURE_CHESTS, 1), false);
  assert.equal(shaft.canAdd(MINE_FEATURE_COAL_CART, 0), true); // 1 > 0 (L777-778)
  assert.equal(shaft.canAdd(MINE_FEATURE_COAL_CART, 1), false);
  assert.equal(shaft.canAdd(MINE_FEATURE_ELEVATOR, 0), true); // elevator === 0 (L779-780)
  info.elevator = 1;
  assert.equal(shaft.canAdd(MINE_FEATURE_ELEVATOR, 0), false); // built elevators refuse another
});

check('updateMineLevelData creates the level entry and folds the amount in', () => {
  // L788-808: TryGetValue, else `new MineInfo()` (L790); then the per-feature add (L798-808).
  resetStatics();
  const { shaft } = makeShaft(3);
  shaft.updateMineLevelData(MINE_FEATURE_COAL_CART, -1); // L804-805
  const info = MineShaft.permanentMineChanges.get(3);
  assert.ok(info instanceof MineInfo);
  assert.equal(info.coalCartsLeft, 0); // started at 1 (MineInfo.cs L9), minus 1
});

check('QUIRK: only levels 5, 45 and 85 set forceFirstTime on first use', () => {
  // L791-794: the three special levels.
  resetStatics();
  for (const level of [5, 45, 85]) {
    const { shaft } = makeShaft(level);
    shaft.updateMineLevelData(MINE_FEATURE_BARRELS);
    assert.equal(shaft.forceFirstTime, true, `level ${level}`); // L793
  }
  const { shaft: plain } = makeShaft(6);
  plain.updateMineLevelData(MINE_FEATURE_BARRELS);
  assert.equal(plain.forceFirstTime, false); // level 6 is not special
});

check('yearUpdate drops levels above 120 and levels not divisible by 5, and restores the three specials', () => {
  // L750-765: `RemoveWhere(p => p.Key > 120 || p.Key % 5 != 0)` (L752); 5/45/85 → platformContainersLeft = 6
  // (L753-764).
  resetStatics();
  MineShaft.permanentMineChanges.set(3, new MineInfo()); // not divisible by 5 → dropped
  MineShaft.permanentMineChanges.set(125, new MineInfo()); // above 120 → dropped
  MineShaft.permanentMineChanges.set(5, new MineInfo());
  MineShaft.permanentMineChanges.get(5).platformContainersLeft = 2;
  MineShaft.permanentMineChanges.set(45, new MineInfo());
  MineShaft.permanentMineChanges.get(45).platformContainersLeft = 0;
  MineShaft.permanentMineChanges.set(85, new MineInfo());
  MineShaft.permanentMineChanges.get(85).platformContainersLeft = 4;
  MineShaft.yearUpdate();
  assert.deepEqual([...MineShaft.permanentMineChanges.keys()], [5, 45, 85]); // L752 pruned the rest
  assert.equal(MineShaft.permanentMineChanges.get(5).platformContainersLeft, 6); // L755
  assert.equal(MineShaft.permanentMineChanges.get(45).platformContainersLeft, 6); // L759
  assert.equal(MineShaft.permanentMineChanges.get(85).platformContainersLeft, 6); // L763
});

check('chestConsumed marks the level on the farmer', () => {
  // L813-816: `Game1.player.chestConsumedMineLevels[mineLevel] = true`.
  resetStatics();
  const { shaft } = makeShaft(7);
  const farmer = { chestConsumedMineLevels: new Map() };
  shaft.chestConsumed(farmer);
  assert.equal(farmer.chestConsumedMineLevels.get(7), true); // L815
  shaft.chestConsumed(null); // L815: falls back to `Game1.player` — the inherited `player` stand-in
  assert.equal(shaft.player, null); // no player stand-in assigned, so the write is skipped (L814 gate)
});

check('checkForMapAlterations opens a spent coal cart: 194 → 195 and the Front tile above → 179', () => {
  // L823-830: a cart tile (194) with `!canAdd(2, 0)` becomes 195 (L827) and the Front tile above becomes
  // 179 (L828).
  resetStatics();
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 4, 6, mineTile(194)); // L825: the cart tile
  map.setTile('Front', 4, 5, mineTile(0)); // the tile above, on the Front layer
  MineShaft.permanentMineChanges.set(3, Object.assign(new MineInfo(), { coalCartsLeft: 0 })); // canAdd(2,0) false
  shaft.checkForMapAlterations(4, 6);
  assert.equal(shaft.getTileIndexAt(4, 6, 'Buildings', MINE_TILE_SHEET_ID), 195); // L827: `TileIndex++`
  assert.equal(shaft.getTileIndexAt(4, 5, 'Front', MINE_TILE_SHEET_ID), 179); // L828
  // A level that can still offer a cart leaves the tile alone.
  resetStatics();
  const second = makeShaft(3);
  second.map.setTile('Buildings', 4, 6, mineTile(194));
  second.shaft.checkForMapAlterations(4, 6); // no MineInfo → canAdd(2, 0) true (L783)
  assert.equal(second.shaft.getTileIndexAt(4, 6, 'Buildings', MINE_TILE_SHEET_ID), 194);
});

// ---------------------------------------------------------------------------
// Ladders (L1964-2063, L2618-2672, L3625-3650)
// ---------------------------------------------------------------------------

check('mustKillAllMonstersToAdvance: slime/monster areas always demand the kill, dino only when alone', () => {
  // L1964-1971: `!isSlimeArea && !isMonsterArea → return isDinoArea`, else true.
  const { shaft } = makeShaft(3);
  assert.equal(shaft.mustKillAllMonstersToAdvance(), false); // all area flags false (L267-301)
  shaft.isDinoArea = true;
  assert.equal(shaft.mustKillAllMonstersToAdvance(), true); // L1966-1969
  shaft.isSlimeArea = true;
  assert.equal(shaft.mustKillAllMonstersToAdvance(), true); // L1970
});

check('shouldCreateLadderOnThisLevel: never on the bottom level or the quarry branch', () => {
  // L1982-1989: `mineLevel != 77377` then `mineLevel != 120`; the quarry arm answers false (L1988).
  assert.equal(makeShaft(3).shaft.shouldCreateLadderOnThisLevel(), true);
  assert.equal(makeShaft(120).shaft.shouldCreateLadderOnThisLevel(), false); // L1984-1987
  assert.equal(makeShaft(QUARRY_MINE_SHAFT).shaft.shouldCreateLadderOnThisLevel(), false); // L1988
});

check('createLadderAt paints tile 173 on the Buildings layer, and the bottom level refuses', () => {
  // L1973-1980: the gate (L1976) then `doCreateLadderAt` (L1991-2032), whose tile write is L1995.
  const { shaft, map } = makeShaft(3);
  shaft.createLadderAt({ x: 5, y: 7 });
  assert.equal(shaft.getTileIndexAt(5, 7, 'Buildings', MINE_TILE_SHEET_ID), 173); // L1995
  const bottom = makeShaft(120);
  bottom.shaft.createLadderAt({ x: 5, y: 7 });
  assert.equal(bottom.shaft.getTileIndexAt(5, 7, 'Buildings', MINE_TILE_SHEET_ID), -1); // gate (L1976)
});

check('the BFS finds a Stone Back tile and places a ladder on it', () => {
  // L2034-2063: dequeue, test `!IsTileOccupiedBy && isTileOnClearAndSolidGround && Type=Stone` (L2048),
  // `createLadderAt` (L2050), return true (L2051).
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 6, 5); // one tile right of the centre — dequeued on iteration 1
  assert.equal(shaft.recursiveTryToCreateLadderDown({ x: 5, y: 5 }), true); // L2051
  assert.equal(shaft.getTileIndexAt(6, 5, 'Buildings', MINE_TILE_SHEET_ID), 173); // L2050 → L1995
});

check('the BFS skips an occupied stone tile and keeps searching', () => {
  // L2048: `!IsTileOccupiedBy(currentPoint)` — an object on the tile disqualifies it.
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 6, 5);
  shaft.placeObject({ tx: 6, ty: 5, isPassable: () => false }, 6, 5); // an immovable object on the stone
  assert.equal(shaft.recursiveTryToCreateLadderDown({ x: 5, y: 5 }), false); // the only candidate is blocked
  assert.equal(shaft.getTileIndexAt(6, 5, 'Buildings', MINE_TILE_SHEET_ID), -1); // no ladder placed
});

check('the BFS gives up when no tile qualifies, and honours maxIterations', () => {
  // L2062: `return false` after the loop; L2040: `iterations < maxIterations`.
  const empty = makeShaft(3);
  assert.equal(empty.shaft.recursiveTryToCreateLadderDown({ x: 5, y: 5 }), false); // no Stone tiles at all
  const capped = makeShaft(3);
  stoneGround(capped.map, 6, 5); // the stone is one dequeue away…
  assert.equal(capped.shaft.recursiveTryToCreateLadderDown({ x: 5, y: 5 }, 'hoeHit', 1), false); // …but the cap is 1
});

check('a Back tile that is not typed Stone is not a ladder candidate', () => {
  // L2048 + L2636-2640: the `Type=Stone` property is required.
  const { shaft, map } = makeShaft(3);
  map.setTile('Back', 6, 5, mineTile(0, { Type: 'Dirt' })); // a Back tile, but not Stone
  assert.equal(shaft.recursiveTryToCreateLadderDown({ x: 5, y: 5 }), false);
});

check('createLadderDown paints a shaft with forceShaft, and a ladder otherwise', () => {
  // L3625-3628: the request; L3630-3650: `doCreateLadderDown` — 174 for a shaft (L3637-3640), 173 plus
  // `ladderHasSpawned = true` for a ladder (L3641-3645).
  const { shaft, map } = makeShaft(3);
  shaft.createLadderDown(4, 4, true); // forceShaft (L3626)
  assert.equal(shaft.getTileIndexAt(4, 4, 'Buildings', MINE_TILE_SHEET_ID), 174); // L3639
  assert.equal(shaft.ladderHasSpawned, false); // the shaft arm does not set it (L3637-3640)
  shaft.createLadderDown(8, 8, false); // a normal level is never the desert arm (L3627)
  assert.equal(shaft.getTileIndexAt(8, 8, 'Buildings', MINE_TILE_SHEET_ID), 173); // L3644
  assert.equal(shaft.ladderHasSpawned, true); // L3643
});

check('isTileOnClearAndSolidGround: Back only, no Front, no Buildings, and not index 77', () => {
  // L2665-2672: the Vector2 overload `recursiveTryToCreateLadderDown` uses (L2048).
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 5, 5);
  assert.equal(shaft.isTileOnClearAndSolidGround({ x: 5, y: 5 }), true); // L2667-2669
  map.setTile('Front', 5, 5, mineTile(0));
  assert.equal(shaft.isTileOnClearAndSolidGround({ x: 5, y: 5 }), false); // a Front tile on top (L2667)
  const blocked = makeShaft(3);
  stoneGround(blocked.map, 5, 5);
  blocked.map.setTile('Buildings', 5, 5, mineTile(0));
  assert.equal(blocked.shaft.isTileOnClearAndSolidGround({ x: 5, y: 5 }), false); // a Buildings tile on top
  const special = makeShaft(3);
  special.map.setTile('Back', 5, 5, mineTile(77)); // index 77 is excluded (L2669)
  assert.equal(special.shaft.isTileOnClearAndSolidGround({ x: 5, y: 5 }), false);
});

check('isTileClearForMineObjects accepts a clear Stone tile and refuses the ladder/elevator spots', () => {
  // L2618-2654: the ladder/elevator comparison (L2620-2623), the explicit masks (L2624, L2628, L2632),
  // the Stone property (L2636-2640), clear ground (L2641-2644), the object check (L2645-2648).
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 5, 5);
  assert.equal(shaft.isTileClearForMineObjects({ x: 5, y: 5 }), true); // L2653
  shaft.tileBeneathLadder = { x: 5, y: 5 }; // L231-241
  assert.equal(shaft.isTileClearForMineObjects({ x: 5, y: 5 }), false); // L2620-2623
  shaft.tileBeneathLadder = { x: 0, y: 0 };
  shaft.tileBeneathElevator = { x: 5, y: 5 }; // L243-253
  assert.equal(shaft.isTileClearForMineObjects({ x: 5, y: 5 }), false); // L2622
  shaft.tileBeneathElevator = { x: 0, y: 0 };
  shaft.placeObject({ tx: 5, ty: 5 }, 5, 5); // L2645-2648: `objects.ContainsKey(v)`
  assert.equal(shaft.isTileClearForMineObjects({ x: 5, y: 5 }), false);
});

check('QUIRK: isTileClearForMineObjects passes the source explicit masks, not the base defaults', () => {
  // L2624: `CanItemBePlacedHere(v, false, CollisionMask.All, CollisionMask.None)` — `None`, not the
  // `~Objects` default (L7297). The difference is observable: with `None`, a passable object on the tile
  // still blocks, because the Objects bit is never ignored.
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 5, 5);
  // A character standing on the tile: the CHARACTERS mask is passed at L2628, so it refuses.
  shaft.characters.push({
    getBoundingBox: () => ({ x: 5 * 64, y: 5 * 64, width: 12, height: 8 }),
    isInvisible: false,
  });
  assert.equal(shaft.isTileClearForMineObjects({ x: 5, y: 5 }), false); // L2628-2631
});

// ---------------------------------------------------------------------------
// findLadder (L832-912)
// ---------------------------------------------------------------------------

check('findLadder records the tile beneath the ladder-down (115) and the elevator-up (112)', () => {
  // L848-858: case 115 → `tileBeneathLadder = (x, y + 1)` (L851); L859-862: case 112 →
  // `tileBeneathElevator = (x, y + 1)` (L860).
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 4, 3, mineTile(115)); // the ladder-down marker
  map.setTile('Buildings', 6, 5, mineTile(112)); // the elevator-up marker
  shaft.findLadder();
  assert.deepEqual(shaft.tileBeneathLadder, { x: 4, y: 4 }); // L851: y + 1
  assert.deepEqual(shaft.tileBeneathElevator, { x: 6, y: 6 }); // L860
});

check('findLadder resets the elevator spot to Zero before scanning', () => {
  // L835: `tileBeneathElevator = Vector2.Zero` — a stale spot from a previous visit is cleared first.
  const { shaft } = makeShaft(3);
  shaft.tileBeneathElevator = { x: 9, y: 9 };
  shaft.findLadder();
  assert.deepEqual(shaft.tileBeneathElevator, { x: 0, y: 0 }); // L835
});

check('the shaft fall lands on a random clear tile and clears the flag', () => {
  // L900-911: `isFallingDownShaft` → draw a clear tile (L903-906), `tileBeneathLadder = p` (L908),
  // `isFallingDownShaft = false` (L911). The draw is stubbed so the landing is deterministic: the first
  // draw is (10, 10), the level's only clear tile.
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 10, 10); // the only clear tile the draw can land on within the loop
  shaft.game1Random = { NextMin: (min) => 10 }; // L905-906: `Game1.random.Next(1, …)` — stubbed to (10, 10)
  shaft.isFallingDownShaft = true; // L98, set by enterMineShaft (L3038)
  shaft.findLadder();
  assert.equal(shaft.isFallingDownShaft, false); // L911
  assert.deepEqual(shaft.tileBeneathLadder, { x: 10, y: 10 }); // L908: the landed tile
  // The landing is clear by construction — the redraw loop only exits on a clear tile (L903) and the
  // assignment happens after it (L908) — so verify the tile's own gates. `isTileClearForMineObjects` would
  // be self-referential here: its first gate rejects the tile beneath the ladder (L2620-2623).
  assert.equal(shaft.isTileOnClearAndSolidGround(shaft.tileBeneathLadder), true); // L903: clear solid ground
  assert.equal(shaft.doesTileHaveProperty(10, 10, 'Type', 'Back'), 'Stone'); // L903: a Stone Back tile
});

check('QUIRK: the fall landing is guarded by `if (this.map)` — a tileless level skips it', () => {
  // L905-906 read `map.Layers[0]` directly and would throw on a missing map; the port skips the landing
  // rather than redraw forever. The flag still clears (L911).
  const shaft = new MineShaft(3); // no map assigned
  shaft.isFallingDownShaft = true;
  shaft.findLadder();
  assert.equal(shaft.isFallingDownShaft, false); // L911 runs regardless
  assert.deepEqual(shaft.tileBeneathLadder, { x: 0, y: 0 }); // the landing was skipped
});

check('QUIRK: the shaft-fall redraw loop is capped — a fully-blocked map terminates instead of hanging', () => {
  // L903-907: the source's `while (!isTileClearForMineObjects(p))` is uncapped and would spin forever on a
  // map with no clear tile. The port bounds the redraw at `LADDER_SEARCH_MAX_RETRIES` (MineShaft.js): the
  // loop stops after that many draws and lands on the last tile drawn, so the frame cannot hang.
  const { shaft } = makeShaft(3);
  shaft.isTileClearForMineObjects = () => false; // a fully-blocked map: no tile is ever clear
  let draws = 0;
  shaft.game1Random = {
    NextMin: () => {
      draws += 1;
      return 5;
    },
  };
  shaft.isFallingDownShaft = true;
  shaft.findLadder(); // must return, not hang
  assert.equal(draws, MineShaft.LADDER_SEARCH_MAX_RETRIES * 2); // two draws (x and y) per retry
  assert.deepEqual(shaft.tileBeneathLadder, { x: 5, y: 5 }); // the last tile drawn, after the cap
  assert.equal(shaft.isFallingDownShaft, false); // L911 still runs
});

check('createRandom\'s Next answers both overloads: no-arg is a large int, Next(max) is [0, max)', () => {
  // System.Random.Next() / Next(int) are two overloads; the port collapses them into one JS method (the
  // previous shape declared `Next` twice and the second definition shadowed the first). Both arities must
  // work: no-arg answers a large non-negative int, `Next(max)` answers [0, max) — max exclusive.
  const { shaft } = makeShaft(3);
  const rng = shaft.mineRandom; // L77: the level's own RNG, built by the same `createRandom`
  const noArg = rng.Next();
  assert.equal(Number.isInteger(noArg), true);
  assert.ok(noArg >= 0 && noArg <= 2147483647, `Next() is a large non-negative int, got ${noArg}`);
  for (let i = 0; i < 50; i++) {
    const bounded = rng.Next(10);
    assert.ok(bounded >= 0 && bounded < 10, `Next(10) is [0, 10), got ${bounded}`);
  }
  assert.equal(rng.Next(1), 0, 'Next(1) is always 0 — [0, 1) holds only 0');
  // NextMin stays max-exclusive too: Next(3, 9) yields 3…8, which is what makes the shaft fall's damage
  // range what it is (the quirk the file header pins).
  for (let i = 0; i < 50; i++) {
    const ranged = rng.NextMin(3, 9);
    assert.ok(ranged >= 3 && ranged < 9, `NextMin(3, 9) is [3, 9), got ${ranged}`);
  }
});

// ---------------------------------------------------------------------------
// setElevatorLit (L536-544)
// ---------------------------------------------------------------------------

check('setElevatorLit paints tile 48 at the spot and clears the ding', () => {
  // L536-544: the `!= -1` gate (L538), tile 48 (L540), `elevatorShouldDing = false` (L542).
  const { shaft, map } = makeShaft(3);
  shaft.ElevatorLightSpot = { x: 7, y: 2 }; // L255-265
  shaft.elevatorShouldDing = true; // L102
  shaft.setElevatorLit();
  assert.equal(shaft.getTileIndexAt(7, 2, 'Buildings', MINE_TILE_SHEET_ID), 48); // L540
  assert.equal(shaft.elevatorShouldDing, false); // L542
  const { shaft: unset } = makeShaft(3);
  unset.ElevatorLightSpot = { x: -1, y: -1 }; // the "no spot" gate value (L538)
  unset.elevatorShouldDing = true; // L102
  unset.setElevatorLit();
  assert.equal(unset.elevatorShouldDing, true); // the gate skipped the ding clear too (L538)
  assert.equal(unset.getTileIndexAt(-1, -1, 'Buildings', MINE_TILE_SHEET_ID), -1); // nothing painted
});

// ---------------------------------------------------------------------------
// The shaft fall (L3022-3060)
// ---------------------------------------------------------------------------

check('enterMineShaft falls 3-8 levels, spends 3 health per level, and flags the fall', () => {
  // L3026-3038: `random.Next(3, 9)` — max exclusive, so 3…8; `health - levelsDown * 3` floored at 1
  // (L3037); `isFallingDownShaft = true` (L3038); `lastLevelsDownFallen` (L3036).
  // The stand-in seeds are pinned: (mineLevel 3, uniqueIdForThisGame 1, totalDays 0) → Next(3, 9) = 8 and
  // NextDouble() = 0.333 ≥ 0.1 (no doubling), so health = max(1, 100 - 8 * 3) = 76.
  const { shaft } = makeShaft(3);
  shaft.uniqueIdForThisGame = 1; // L3026: `Game1.uniqueIDForThisGame` — pinned so the fall is deterministic
  const farmer = new Farmer();
  assert.equal(farmer.health, 100); // Farmer.cs L662
  shaft.enterMineShaft(farmer);
  const levels = shaft.lastLevelsDownFallen; // L3036
  assert.equal(levels, 8); // L3027: Next(3, 9) is max exclusive → 3…8; this seed rolls the top, 8
  assert.equal(farmer.health, 76); // L3037: max(1, 100 - 8 * 3)
  assert.equal(shaft.isFallingDownShaft, true); // L3038
});

check('QUIRK: the 10% deep fall doubles the level count minus one', () => {
  // L3028-3031: `if (random.NextDouble() < 0.1) levelsDown = levelsDown * 2 - 1;`.
  // The stand-in seeds (3, 0, 0) roll NextDouble() = 0.0387 < 0.1 over a base of 7, so 7 * 2 - 1 = 13.
  const { shaft } = makeShaft(3);
  shaft.uniqueIdForThisGame = 0; // L3026 — the seed that trips the doubling branch
  const farmer = { health: 100 };
  shaft.enterMineShaft(farmer);
  assert.equal(shaft.lastLevelsDownFallen, 13); // L3030: 7 * 2 - 1, past the base [3, 8] range
  assert.equal(farmer.health, 61); // L3037: max(1, 100 - 13 * 3)
});

check('the fall is seeded from the level and the Game1 stand-ins, so it is reproducible', () => {
  // L3026: `Utility.CreateRandom(mineLevel, Game1.uniqueIDForThisGame, Game1.Date.TotalDays)` — the port
  // reads the level's stand-in fields.
  const a = makeShaft(3).shaft;
  const b = makeShaft(3).shaft;
  a.enterMineShaft({ health: 100 });
  b.enterMineShaft({ health: 100 });
  assert.equal(a.lastLevelsDownFallen, b.lastLevelsDownFallen); // same seeds → same fall
  a.uniqueIdForThisGame = 1; // a different global seed changes the fall
  a.enterMineShaft({ health: 100 });
  assert.notEqual(a.lastLevelsDownFallen, b.lastLevelsDownFallen);
});

check('the fall clamps so it ends at level 220', () => {
  // L3032-3035: `if (mineLevel < 220 && mineLevel + levelsDown > 220) levelsDown = 220 - mineLevel;`
  const { shaft } = makeShaft(218);
  shaft.enterMineShaft({ health: 100 });
  assert.ok(shaft.lastLevelsDownFallen <= 2, `levelsDown ${shaft.lastLevelsDownFallen} overshoots 220`);
  assert.ok(218 + shaft.lastLevelsDownFallen <= 220); // L3032-3035: the clamp holds
});

check('afterFall returns the landing level: mineLevel + lastLevelsDownFallen', () => {
  // L3052-3060: the dialogue and fade are unported; L3056 is `Game1.enterMine(mineLevel + lastLevelsDownFallen)`.
  const { shaft } = makeShaft(10);
  shaft.lastLevelsDownFallen = 6; // L168, as enterMineShaft would have left it
  assert.equal(shaft.afterFall(), 16); // L3056
});

// ---------------------------------------------------------------------------
// checkAction (L3068-3139)
// ---------------------------------------------------------------------------

check('checkAction consumes the ladder-down tile and records the level change', () => {
  // L3098-3101: `Game1.enterMine(mineLevel + 1)` — the port records `pendingLevelChange` (L3099).
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 5, 5, mineTile(173)); // the placed ladder-down
  assert.equal(shaft.checkAction({ x: 5, y: 5 }), true); // L3101
  assert.equal(shaft.pendingLevelChange, 4); // L3099: mineLevel + 1
});

check('checkAction consumes the shaft, the ladder exit and the elevator', () => {
  // L3081-3087 (elevator, menu unported), L3088-3097 (exit dialogue), L3102-3111 (jump dialogue).
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 1, 1, mineTile(112)); // elevator up
  map.setTile('Buildings', 2, 1, mineTile(115)); // ladder-down exit
  map.setTile('Buildings', 3, 1, mineTile(174)); // shaft
  assert.equal(shaft.checkAction({ x: 1, y: 1 }), true); // L3085
  assert.equal(shaft.checkAction({ x: 2, y: 1 }), true); // L3096
  assert.equal(shaft.checkAction({ x: 3, y: 1 }), true); // L3110
});

check('checkAction opens the coal cart: 194 → 195, Front 179 → 180, and the cart count drops', () => {
  // L3112-3119: `TileIndex++` on both tiles (L3115-3116), `updateMineLevelData(2, -1)` (L3118).
  resetStatics();
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 4, 6, mineTile(194)); // the closed cart
  map.setTile('Front', 4, 5, mineTile(179)); // the tile above, already open-looking
  assert.equal(shaft.checkAction({ x: 4, y: 6 }), true); // L3119
  assert.equal(shaft.getTileIndexAt(4, 6, 'Buildings', MINE_TILE_SHEET_ID), 195); // L3115
  assert.equal(shaft.getTileIndexAt(4, 5, 'Front', MINE_TILE_SHEET_ID), 180); // L3116
  assert.equal(MineShaft.permanentMineChanges.get(3).coalCartsLeft, 0); // L3118: 1 → 0
});

check('checkAction falls through to the base for an untouched tile', () => {
  // L3138: `base.checkAction(...)` — the base stub answers false (GameLocation.cs L7648-7955, all unported).
  const { shaft } = makeShaft(3);
  assert.equal(shaft.checkAction({ x: 0, y: 0 }), false); // no tile there, no arm matches
});

// ---------------------------------------------------------------------------
// checkStoneForItems (L3652-3749) — the ladder branch
// ---------------------------------------------------------------------------

check('checkStoneForItems places a ladder when the last stone breaks', () => {
  // L3662: `stonesLeftOnThisLevel--`; L3672-3675: the gate — `stonesLeft === 0` short-circuits the roll,
  // `createLadderDown(x, y)` (L3674); L3676-3679: the real `breakStone` (GameLocation.cs L14889-15130)
  // answers `experience > 0` — a stone id in no drop arm and no outdoor arm (the mine is indoors)
  // grants nothing, so the method returns false. The gem-node answer (`"44"` → true) is pinned in
  // verify-debris.mjs; this check stays hermetic to the ladder gate.
  resetStatics();
  const { shaft, map } = makeShaft(3);
  shaft.stonesLeftOnThisLevel = 1; // L219-229
  const broke = shaft.checkStoneForItems('343', 5, 5, null);
  assert.equal(broke, false); // L3676-3679: no drop arm matches, no experience, nothing broke
  assert.equal(shaft.stonesLeftOnThisLevel, 0); // L3662
  assert.equal(shaft.ladderHasSpawned, true); // L3674 → L3643
  assert.equal(shaft.getTileIndexAt(5, 5, 'Buildings', MINE_TILE_SHEET_ID), 173); // L3674 → L3644
});

check('checkStoneForItems does not place a second ladder once one has spawned', () => {
  // L3672: `!ladderHasSpawned` — the gate refuses when a ladder is already on the level.
  resetStatics();
  const { shaft } = makeShaft(3);
  shaft.ladderHasSpawned = true; // L92
  shaft.stonesLeftOnThisLevel = 0; // even the last stone cannot force a second one
  shaft.checkStoneForItems('44', 5, 5, null);
  assert.equal(shaft.getTileIndexAt(5, 5, 'Buildings', MINE_TILE_SHEET_ID), -1); // no ladder placed
});

check('checkStoneForItems refuses on the bottom level', () => {
  // L3672: `shouldCreateLadderOnThisLevel()` — level 120 answers false (L1984-1987).
  resetStatics();
  const { shaft } = makeShaft(120);
  shaft.stonesLeftOnThisLevel = 0;
  shaft.checkStoneForItems('44', 5, 5, null);
  assert.equal(shaft.ladderHasSpawned, false); // L92 never set
  assert.equal(shaft.getTileIndexAt(5, 5, 'Buildings', MINE_TILE_SHEET_ID), -1);
});

// ---------------------------------------------------------------------------
// onStoneDestroyed (GameLocation.cs L14836-14887) — the stone-break routing
// ---------------------------------------------------------------------------

check('isGeneratedMineLevel: the nominal virtual answers what `location is MineShaft` would', () => {
  // MineShaft.cs L4958-4969: `IsGeneratedLevel(location)` is literally `location is MineShaft`.
  // The port replaces the type test with the nominal virtual (Rules 4/7): false on the base,
  // true on the subclass — the same answer, no `instanceof`.
  const farm = new GameLocation('Maps\\TestFarm', 'TestFarm');
  assert.equal(farm.isGeneratedMineLevel(), false); // L4960: not a MineShaft
  const { shaft } = makeShaft(3);
  assert.equal(shaft.isGeneratedMineLevel(), true); // L4960: is a MineShaft
});

check('onStoneDestroyed routes a non-mine stone to breakStone with a day-save RNG', () => {
  // L14860: `!MineShaft.IsGeneratedLevel(this)` → the geode/coal/clay arm for `"343"`/`"450"`
  // (L14862-14880 — every gate reads `DaysPlayed > 1`, and a fresh location's `daysPlayed` is 0, so no
  // debris spawns here; the arm itself is pinned in verify-debris.mjs) and then L14881:
  // `breakStone(stoneId, x, y, who, Utility.CreateDaySaveRandom(x * 4000, y))`. Phase 11.5: the RNG is
  // real — {@link GameLocation#daySaveRandom} folds the location's `daysPlayed` / `uniqueIdForThisGame`
  // stand-ins (Utility.cs L1161-1164) ahead of `x * 4000, y`.
  const farm = new GameLocation('Maps\\TestFarm', 'TestFarm');
  const calls = [];
  farm.breakStone = (stoneId, x, y, who, r) => {
    calls.push({ stoneId, x, y, who, r });
    return true;
  };
  const farmer = { health: 100 };
  farm.onStoneDestroyed('343', 5, 6, farmer); // L14836: the entry point's own signature
  assert.equal(calls.length, 1); // L14881: exactly one breakStone call
  assert.equal(calls[0].stoneId, '343'); // L14881: the stone id passes through untouched
  assert.equal(calls[0].x, 5); // L14881
  assert.equal(calls[0].y, 6); // L14881
  assert.equal(calls[0].who, farmer); // L14881: the breaker passes through
  assert.equal(typeof calls[0].r?.NextDouble, 'function'); // L14881: a real day-save RNG (Utility.cs L1161-1164)
  assert.equal(farm.debris.length, 0); // L14866/L14872/L14876: every gate reads `daysPlayed > 1`; fresh = 0
});

check('onStoneDestroyed routes a generated mine level to checkStoneForItems', () => {
  // L14885: `(this as MineShaft).checkStoneForItems(stoneId, x, y, who)` — the port makes the cast
  // implicit: the nominal virtual answers true, and only a MineShaft carries the method. The chain is
  // the same one the direct checkStoneForItems tests pin: L3662 decrement, L3672 gate short-circuit on
  // the last stone, L3674 createLadderDown → tile 173 + `ladderHasSpawned`.
  resetStatics();
  const { shaft } = makeShaft(3);
  shaft.stonesLeftOnThisLevel = 1; // L219-229
  shaft.onStoneDestroyed('44', 5, 5, null);
  assert.equal(shaft.stonesLeftOnThisLevel, 0); // L3662, reached through the L14885 route
  assert.equal(shaft.ladderHasSpawned, true); // L3674 → L3643
  assert.equal(shaft.getTileIndexAt(5, 5, 'Buildings', MINE_TILE_SHEET_ID), 173); // L3674 → L3644
});

// ---------------------------------------------------------------------------
// pendingAction (shell seam) — checkAction's recorded follow-up
// ---------------------------------------------------------------------------

check('pendingAction is cleared at the top of every checkAction call, even the fall-through', () => {
  // Shell-seam deviation (docblocked at the field, like `pendingLevelChange`): the C# arms perform
  // their effects inline and carry no pending field. A stale record from a previous call must never
  // survive into the next — including the L3138 fall-through, where no arm consumed anything.
  const { shaft } = makeShaft(3);
  shaft.pendingAction = { kind: 'exit' }; // stale state from a previous call
  assert.equal(shaft.checkAction({ x: 0, y: 0 }), false); // no tile there: L3138 falls through to the base stub
  assert.equal(shaft.pendingAction, null); // cleared at the top, and the fall-through leaves nothing
});

check('pendingAction records each consuming arm: elevator, exit, ladderDown, shaft, coalCart', () => {
  // The five kinds the shell drains (Step 6): 112 → 'elevator' (L3084-3085), 115 → 'exit'
  // (L3090-3096 — the ladder-up out of the mine), 173 → 'ladderDown' with targetLevel (L3098-3101,
  // alongside the existing `pendingLevelChange`), 174 → 'shaft' (L3102-3110), 194 → 'coalCart'
  // (L3112-3119).
  resetStatics();
  const { shaft, map } = makeShaft(3);
  map.setTile('Buildings', 1, 1, mineTile(112)); // elevator up
  map.setTile('Buildings', 2, 1, mineTile(115)); // ladder-up exit (the naming trap: 115 is UP)
  map.setTile('Buildings', 3, 1, mineTile(173)); // placed ladder-down
  map.setTile('Buildings', 4, 1, mineTile(174)); // shaft
  map.setTile('Buildings', 5, 1, mineTile(194)); // closed coal cart
  assert.equal(shaft.checkAction({ x: 1, y: 1 }), true); // L3085
  assert.deepEqual(shaft.pendingAction, { kind: 'elevator' });
  assert.equal(shaft.checkAction({ x: 2, y: 1 }), true); // L3096
  assert.deepEqual(shaft.pendingAction, { kind: 'exit' });
  assert.equal(shaft.checkAction({ x: 3, y: 1 }), true); // L3101
  assert.equal(shaft.pendingAction.kind, 'ladderDown');
  assert.equal(shaft.pendingAction.targetLevel, 4); // L3099: mineLevel + 1
  assert.equal(shaft.pendingLevelChange, 4); // the pre-existing seam still fires (L3099)
  assert.equal(shaft.checkAction({ x: 4, y: 1 }), true); // L3110
  assert.deepEqual(shaft.pendingAction, { kind: 'shaft' });
  assert.equal(shaft.checkAction({ x: 5, y: 1 }), true); // L3119
  assert.deepEqual(shaft.pendingAction, { kind: 'coalCart' });
});

check('the elevator arm refuses past level 120, and the Calico statue arm records no pendingAction', () => {
  // L3087: the elevator's `mineLevel <= 120` gate fails past the bottom → the arm breaks and falls
  // through to the base (false, no kind). The 284 statue arm (L3074-3080) sets
  // `recentlyActivatedCalicoStatue` and carries NO pendingAction kind — skull-cave content is out of
  // this phase's scope, and the shell has nothing to drain for it.
  resetStatics();
  const { shaft, map } = makeShaft(121); // desert level, above BOTTOM_OF_MINE_LEVEL
  map.setTile('Buildings', 1, 1, mineTile(112));
  assert.equal(shaft.checkAction({ x: 1, y: 1 }), false); // L3087 → L3138: refused, falls through
  assert.equal(shaft.pendingAction, null);
  map.setTile('Buildings', 2, 1, mineTile(284)); // the Calico statue — skull caves only
  assert.equal(shaft.checkAction({ x: 2, y: 1 }), true); // L3078: > 120 and not the quarry → consumed
  assert.deepEqual(shaft.recentlyActivatedCalicoStatue, { x: 2, y: 1 }); // L3077
  assert.equal(shaft.pendingAction, null); // no kind for the statue arm
});

// ---------------------------------------------------------------------------
// resetStaticState — the host isolation helper (no C# counterpart)
// ---------------------------------------------------------------------------

check('resetStaticState clears all three class statics, and is idempotent', () => {
  // Host helper, not a port (the method line carries the audit ignore marker): the source never
  // resets `permanentMineChanges` (L73), `numberOfCraftedStairsUsedThisRun` (L75) or
  // `mushroomLevelsGeneratedToday` (L158) inside a run — the demo's day rollover is the only reset
  // path (Mine.cs L21). A Node suite shares one process, so the helper exists to keep tests apart.
  MineShaft.permanentMineChanges.set(3, new MineInfo());
  MineShaft.numberOfCraftedStairsUsedThisRun = 2; // L75
  MineShaft.mushroomLevelsGeneratedToday.add(5); // L158
  MineShaft.resetStaticState();
  assert.equal(MineShaft.permanentMineChanges.size, 0); // L73
  assert.equal(MineShaft.numberOfCraftedStairsUsedThisRun, 0); // L75
  assert.equal(MineShaft.mushroomLevelsGeneratedToday.size, 0); // L158
  MineShaft.resetStaticState(); // a second call on empty state is harmless
  assert.equal(MineShaft.permanentMineChanges.size, 0);
});

// ---------------------------------------------------------------------------
// The Pickaxe stone hook (Pickaxe.cs L160) — the full chain, end to end
// ---------------------------------------------------------------------------

check('a real pickaxe on the last mine stone fires the hook: the ladder spawns and the stone is removed', () => {
  // The load-bearing chain, every link ported:
  //   Object.cs L939-941: a plain stone (`itemId` off the table) starts at `minutesUntilReady = 1`;
  //   Pickaxe.cs L139-140: a stone-tier swing deals `max(1, 0 + 1) + 0 = 1`, so the stone hits 0 and
  //     passes the L137 gate into the break path;
  //   Pickaxe.cs L160: `location.OnStoneDestroyed(...)` fires **before** the L169 removal check —
  //     the port wires it duck-typed at Pickaxe.js L264;
  //   GameLocation.cs L14860/L14885: the generated route → `checkStoneForItems`;
  //   MineShaft.cs L3662: the decrement lands the counter on 0, L3672's `stonesLeft === 0`
  //     short-circuits the RNG roll, and L3674 `createLadderDown` paints tile 173 + `ladderHasSpawned`;
  //   Pickaxe.cs L169-172: back in the tool, the spent stone is removed from the location.
  resetStatics();
  const { shaft } = makeShaft(3);
  shaft.stonesLeftOnThisLevel = 1; // L219-229
  const stone = shaft.placeObject(
    new StObject({ itemId: '44', name: 'Stone', category: -999, tileLocation: { x: 5, y: 5 } })
  );
  assert.equal(stone.minutesUntilReady, 1); // Object.cs L939-941: the default table arm
  const farmer = new Farmer({ tileSize: shaft.tileSize, stamina: 270, collides: () => false });
  shaft.addCharacter(farmer);
  farmer.centerOnTile(5, 6); // standing under the stone
  farmer.facingDirection = FACING.UP;
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone); // Pickaxe.cs L23: the default tier
  const size = shaft.tileSize; // the sim scale — the aim reads off the location, not a literal
  const result = pickaxe.doFunction(shaft, 5.5 * size, 5.5 * size, 0, farmer); // aimed at the stone's own tile
  assert.equal(result.hitStone, true); // L131: the stone arm ran
  assert.equal(stone.minutesUntilReady, 0); // L140: 1 - max(1, 0 + 1) - 0
  assert.equal(result.stoneBroken, true); // L169-173: the removal check passed
  assert.equal(shaft.getObjectAt(5, 5), null); // L172: `Objects.Remove(tile)`
  assert.equal(shaft.stonesLeftOnThisLevel, 0); // L160 → L14885 → L3662: the hook reached the shaft
  assert.equal(shaft.ladderHasSpawned, true); // L3672 → L3674 → L3643
  assert.equal(shaft.getTileIndexAt(5, 5, 'Buildings', MINE_TILE_SHEET_ID), 173); // L3674 → L3644
});

check('a pickaxe on a plain farm stone never reaches the mine route — breakStone, no ladder', () => {
  // The other side of the L14860 gate on a real swing: a farm location is not a generated level, so
  // the hook lands on the ported `breakStone` (L14881, Q-116 — for `'44'` it remaps to a gem and
  // answers true) and the stone is still removed by the tool itself (L172). No MineShaft state moves,
  // because none exists on the farm; the assertions below are about the tool and the gate, not the answer.
  resetStatics();
  const farm = new GameLocation('Maps\\TestFarm', 'TestFarm');
  farm.tileSize = 64; // the source scale, as verify-mining.mjs pins
  farm.placeObject(new StObject({ itemId: '44', name: 'Stone', category: -999, tileLocation: { x: 5, y: 5 } }));
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  farm.addCharacter(farmer);
  farmer.centerOnTile(5, 6);
  farmer.facingDirection = FACING.UP;
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  const result = pickaxe.doFunction(farm, 5.5 * 64, 5.5 * 64, 0, farmer);
  assert.equal(result.stoneBroken, true); // the tool still removes the spent stone (L172)
  assert.equal(farm.getObjectAt(5, 5), null); // L172
  assert.equal(farm.isGeneratedMineLevel(), false); // L14860: the gate answered non-generated
});

// ---------------------------------------------------------------------------
// Mine (Mine.cs)
// ---------------------------------------------------------------------------

check('Mine places the boulder at (27, 8) as a big-craftable object', () => {
  // Mine.cs L11-16: `base(map, name)`, then `objects.Add(tile, new Object(tile, "78"))` with
  // `GetBoulderPosition()` = `(27, 8)` (L25-28). Object.cs L861-862 sets `canBeSetDown`/`bigCraftable`.
  const mine = new Mine('Maps\\Mine', 'Mine');
  assert.ok(mine instanceof GameLocation); // Mine.cs L5: `Mine : GameLocation`
  assert.deepEqual(mine.getBoulderPosition(), { x: 27, y: 8 }); // L27: `new Vector2(27f, 8f)`
  const boulder = mine.getObjectAt(27, 8); // L15: `objects.Add(tile, ...)`
  assert.ok(boulder, 'no boulder at (27, 8)');
  assert.equal(boulder.itemId, '78'); // L15: `new Object(tile, "78")`
  assert.equal(boulder.bigCraftable, true); // Object.cs L862
  assert.equal(boulder.canBeSetDown, true); // Object.cs L861
  assert.equal(boulder.location, mine); // GameLocation.cs L1274, via OnObjectAdded (L1272-1276)
});

check('Mine.DayUpdate clears the mushroom-level tracker after the base rollover', () => {
  // Mine.cs L18-22: `base.DayUpdate(dayOfMonth)` (L20), then `MineShaft.mushroomLevelsGeneratedToday.Clear()`
  // (L21) — the MineShaft static (MineShaft.cs L158).
  resetStatics();
  MineShaft.mushroomLevelsGeneratedToday.add(5);
  MineShaft.mushroomLevelsGeneratedToday.add(45);
  const mine = new Mine('Maps\\Mine', 'Mine');
  mine.dayUpdate(1);
  assert.equal(MineShaft.mushroomLevelsGeneratedToday.size, 0); // L21
});

// ---------------------------------------------------------------------------
// The GameLocation tile suite the mine phase pulled in (GameLocation.cs)
// ---------------------------------------------------------------------------

check('hasTileAt and getTileIndexAt default to false / -1 without a map', () => {
  // GameLocation.cs L14737: `map?.HasTileAt(...) ?? false`; L14786: `?? (-1)`.
  const location = new GameLocation('', '');
  assert.equal(location.hasTileAt(0, 0, 'Back'), false); // L14737
  assert.equal(location.getTileIndexAt(0, 0, 'Back'), -1); // L14786
});

check('a tilesheetId narrows hasTileAt and getTileIndexAt to that sheet', () => {
  // GameLocation.cs L14734, L14761: "or null for any tilesheet. If the tile doesn't use this tilesheet,
  // it'll be ignored."
  const { shaft, map } = makeShaft(3);
  map.setTile('Back', 2, 2, { properties: {}, indexProperties: {}, tilesheetId: 'other', index: 9 });
  assert.equal(shaft.hasTileAt(2, 2, 'Back'), true); // any sheet (L14734)
  assert.equal(shaft.hasTileAt(2, 2, 'Back', MINE_TILE_SHEET_ID), false); // wrong sheet is ignored
  assert.equal(shaft.getTileIndexAt(2, 2, 'Back', 'other'), 9);
  assert.equal(shaft.getTileIndexAt(2, 2, 'Back', MINE_TILE_SHEET_ID), -1); // L14786
});

check('setMapTile mutates a mutable tile in place when the sheet matches', () => {
  // GameLocation.cs L14594-14597: same sheet and mutable → only `TileIndex` changes, properties stay.
  const { shaft, map } = makeShaft(3);
  const tile = mineTile(100, { Type: 'Stone' });
  map.setTile('Buildings', 3, 3, tile);
  const returned = shaft.setMapTile(3, 3, 173, 'Buildings', MINE_TILE_SHEET_ID);
  assert.equal(returned, tile); // the same object, mutated (L14594-14597)
  assert.equal(tile.index, 173); // only the index changed
  assert.deepEqual(tile.properties, { Type: 'Stone' }); // every property stays
});

check('setMapTile recreates on a sheet mismatch and copies the old properties', () => {
  // GameLocation.cs L14600-14607: a fresh tile, with the old properties copied when `copyProperties`.
  const { shaft, map } = makeShaft(3);
  const tile = { properties: { Type: 'Stone' }, indexProperties: {}, tilesheetId: 'other', index: 5 };
  map.setTile('Buildings', 3, 3, tile);
  const returned = shaft.setMapTile(3, 3, 173, 'Buildings', MINE_TILE_SHEET_ID);
  assert.notEqual(returned, tile); // a fresh tile (L14600)
  assert.equal(returned.tilesheetId, MINE_TILE_SHEET_ID);
  assert.equal(returned.index, 173);
  assert.deepEqual(returned.properties, { Type: 'Stone' }); // L14601-14607: the old properties carried over
  assert.equal(map.getTile('Buildings', 3, 3), returned); // the map holds the new tile
});

check('QUIRK: setMapTile takes the recreate branch for a frozen tile even on a matching sheet', () => {
  // The demo's map tiles are `Object.freeze`d; an in-place mutation of a frozen tile would throw, so the
  // port routes frozen tiles through the recreate branch (L14594-14600).
  const { shaft, map } = makeShaft(3);
  const frozen = Object.freeze(mineTile(100, { Type: 'Stone' }));
  map.setTile('Buildings', 3, 3, frozen);
  const returned = shaft.setMapTile(3, 3, 173, 'Buildings', MINE_TILE_SHEET_ID);
  assert.notEqual(returned, frozen); // recreated, not mutated
  assert.equal(returned.index, 173);
  assert.deepEqual(returned.properties, { Type: 'Stone' }); // the frozen tile's properties carried over
});

check('setMapTile writes the Action property only on the Buildings layer', () => {
  // GameLocation.cs L14609-14612: the action write is gated on `layer == "Buildings"`.
  const { shaft, map } = makeShaft(3);
  shaft.setMapTile(3, 3, 173, 'Buildings', MINE_TILE_SHEET_ID, 'Ladder');
  assert.equal(map.getTile('Buildings', 3, 3).properties.Action, 'Ladder'); // L14609-14612
  shaft.setMapTile(4, 3, 5, 'Back', MINE_TILE_SHEET_ID, 'Ignored');
  assert.equal(map.getTile('Back', 4, 3).properties.Action, undefined); // the Back layer drops it
});

check('CanItemBePlacedHere refuses a tile with no Back tile', () => {
  // GameLocation.cs L7307-7314: `isTileOnMap` then `isTilePlaceable` — and `isTilePlaceable` requires a
  // Back tile (L7541-7544).
  const { shaft } = makeShaft(3);
  assert.equal(shaft.CanItemBePlacedHere({ x: 5, y: 5 }, false, COLLISION_MASK.ALL, COLLISION_MASK.NONE), false);
});

check('CanItemBePlacedHere accepts a clear Stone tile with the mine explicit masks', () => {
  // GameLocation.cs L7297-7328, the masks MineShaft.cs L2624 passes.
  const { shaft, map } = makeShaft(3);
  stoneGround(map, 5, 5);
  assert.equal(shaft.CanItemBePlacedHere({ x: 5, y: 5 }, false, COLLISION_MASK.ALL, COLLISION_MASK.NONE), true); // L7327
});

check('isTilePlaceable refuses NoFurniture=total and, indoors, any other NoFurniture value', () => {
  // GameLocation.cs L7549-7560: `total` refuses everything (L7552-7555); any other value refuses unless
  // the item is passable AND the location is outdoors (L7556 — the source reads the *global* location's
  // IsOutdoors; the port reads `this.isOutdoors`, pinned as `Q-114` in quirks.md).
  const { shaft, map } = makeShaft(3);
  shaft.isOutdoors = true; // the source's global-location quirk, read as `this.isOutdoors` (L7556)
  map.setTile('Back', 5, 5, mineTile(0, { NoFurniture: 'total' }));
  assert.equal(shaft.isTilePlaceable({ x: 5, y: 5 }, true), false); // L7552-7555: total refuses everything
  map.setTile('Back', 6, 5, mineTile(0, { NoFurniture: 'true' }));
  assert.equal(shaft.isTilePlaceable({ x: 6, y: 5 }, false), false); // L7556-7559: not passable → refuse
  assert.equal(shaft.isTilePlaceable({ x: 6, y: 5 }, true), true); // passable + outdoors → allow (L7556)
  shaft.isOutdoors = false;
  assert.equal(shaft.isTilePlaceable({ x: 6, y: 5 }, true), false); // indoors → refuse even when passable
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);