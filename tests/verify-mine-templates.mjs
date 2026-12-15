/**
 * verify-mine-templates.mjs — Phase 11 Step 2: the ASCII mine-template invariants.
 *
 * The templates (`games/harvest-hollow/ruleset/mineLayouts.js`) stand in for the shipped
 * `.xnb` mine maps (`MineShaft.cs` L2709-2734 loads one by number). This suite pins the contract that
 * makes a compiled template behave like a loaded one, so the host-side artifact cannot drift away from
 * the ported surface that consumes it:
 *
 *   - the selector's rule table mirrors `MineShaft`'s map-choice arithmetic (L2722-2734, L2748-2751,
 *     L2954-2957), and the three standard caverns rotate by `level % 3` as a stub approximation;
 *   - every compiled map has a closed solid perimeter and stone ground (`Type: 'Stone'` Back on the
 *     `mine` sheet — `isTileClearForMineObjects`, L2636-2640) under every walkable tile;
 *   - the factory finishes each level the way a loaded one is finished: the stones become breakable
 *     `Stone` objects, `stonesLeftOnThisLevel` is the exact count (L219-229, decremented toward the
 *     ladder spawn at L3662-3664), `ElevatorLightSpot` records the tile-80 marker (L3005-3020), and
 *     `findLadder` (L848-862) records the tiles beneath the 115 exit and the 112 elevator;
 *   - the per-level template shapes hold: rest floors ship a pre-placed 173 and no stones, the bottom
 *     floor ships no ladder-down (L1982-1989), nothing past 120 carries an elevator (L2748-2751), and
 *     the entrance hall keeps the boulder alcove at (27, 8) open (Mine.cs L14-15, L25-28);
 *   - `isTileClearForMineObjects` (L2618-2653) classifies every tile of a compiled level exactly as the
 *     gates predict — plain floor passes; walls, markers, stones and the beneath-ladder tiles fail.
 *
 * Citations point at the ported surface the templates feed (C# line numbers, matching the other suites),
 * because the templates themselves are host-side (the audit's host detection covers `games/`), and
 * the point of these checks is that the host artifact stays faithful to the ported predicates it
 * must satisfy.
 */

import assert from 'node:assert/strict';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import {
  selectMineTemplate,
  compileMineTemplate,
  MINE_ENTRANCE,
} from '../games/harvest-hollow/ruleset/mineLayouts.js';
import { LAYER, SOURCE_TILE_SIZE } from '../js/constants.js';
import { Mine } from '../js/locations/Mine.js';
import { MineShaft, MINE_TILE_SHEET_ID, BOTTOM_OF_MINE_LEVEL } from '../js/locations/MineShaft.js';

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
  MineShaft.numberOfCraftedStairsUsedThisRun = 0;
  MineShaft.mushroomLevelsGeneratedToday.clear();
}

/** Levels covering every selector arm and all three rotation slots, plus past-120 and the bottom. */
const SWEEP = [1, 2, 3, 4, 5, 6, 10, 11, 15, 20, 21, 25, 120, 121, 125, 130];

/** Compile the template the selector picks for `level`. */
function compileFor(level) {
  return compileMineTemplate(selectMineTemplate(level).rows);
}

/** Build a generated level through the factory — the full no-map path (template, stones, findLadder). */
function shaftFor(level) {
  resetStatics();
  return stardewDemoRuleset.factories.createMineShaft(level);
}

/** Every Buildings-layer tile on the `mine` sheet with the given index, as `{ x, y }` positions. */
function scanBuildings(shaft, index) {
  const found = [];
  for (let y = 0; y < shaft.map.layerHeight; y++) {
    for (let x = 0; x < shaft.map.layerWidth; x++) {
      if (shaft.getTileIndexAt(x, y, 'Buildings', MINE_TILE_SHEET_ID) === index) found.push({ x, y });
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// The selector — MineShaft.cs L2722-2734 (map choice), L2748-2751 (desert re-roll), L2954-2957
// ---------------------------------------------------------------------------

check('selectMineTemplate: level 120 loads the bottom floor (MineShaft.cs L2731-2734)', () => {
  assert.equal(selectMineTemplate(BOTTOM_OF_MINE_LEVEL).name, 'bottomFloor');
  // 119 is neither %5/%10 nor past 120, so it takes the default map arm (L2728-2730).
  assert.equal(selectMineTemplate(119).name, 'standardCavern');
});

check('selectMineTemplate: %10 rest, %5 elevator, else a standard cavern (L2728, L2954-2957)', () => {
  for (const level of [10, 20, 30, 40]) {
    // L2728: `(level % 10 == 0) ? 10` — the rest floor wins over the elevator arm.
    assert.equal(selectMineTemplate(level).name, 'restFloor', `level ${level}`);
  }
  for (const level of [5, 25, 35]) {
    // L2954-2957: `prepareElevator` runs on every %5 level (area != 121).
    assert.equal(selectMineTemplate(level).name, 'elevatorFloor', `level ${level}`);
  }
  for (const level of [1, 2, 3, 4, 7, 11, 119]) {
    // L2728-2730: the default arm loads the standard map (`level % 40`).
    assert.equal(selectMineTemplate(level).name, 'standardCavern', `level ${level}`);
  }
  // M4 Chunk 4: floor 15 is the demo's finale — the fixed Finale Chamber wins over the %5 arm.
  assert.equal(selectMineTemplate(15).name, 'finaleChamberF15');
});

check('selectMineTemplate: levels past 120 rotate standard caverns, never elevator or rest (L2748-2751)', () => {
  // The desert arm re-draws while `mapNumber % 5 == 0` (L2748-2751), so nothing past 120 is an
  // elevator or rest map — which is why the caverns carry no 112 (a shaft fall can never land on one).
  for (const level of [121, 125, 130, 150]) {
    assert.equal(selectMineTemplate(level).name, 'standardCavern', `level ${level}`);
  }
});

check('selectMineTemplate: the three caverns rotate by level % 3 (stub of L2728-2730)', () => {
  // Same frozen template reference within a rotation slot, different templates across slots.
  assert.equal(selectMineTemplate(3).rows, selectMineTemplate(6).rows); // 3 % 3 === 0 === 6 % 3
  assert.notEqual(selectMineTemplate(3).rows, selectMineTemplate(4).rows);
  assert.notEqual(selectMineTemplate(3).rows, selectMineTemplate(2).rows);
  // Distinct exit positions prove three distinct rooms: A (12,2), B (18,3), C (8,4).
  assert.deepEqual(compileFor(3).ladderUp, { x: 12, y: 2 });
  assert.deepEqual(compileFor(4).ladderUp, { x: 18, y: 3 });
  assert.deepEqual(compileFor(2).ladderUp, { x: 8, y: 4 });
});

// ---------------------------------------------------------------------------
// The compiled map — perimeter, ground, markers
// ---------------------------------------------------------------------------

check('compiler: a closed solid perimeter on every template (GameLocation.cs L2899-2912)', () => {
  for (const level of SWEEP) {
    const shaft = shaftFor(level);
    for (let y = 0; y < shaft.map.layerHeight; y++) {
      for (let x = 0; x < shaft.map.layerWidth; x++) {
        const border = x === 0 || y === 0 || x === shaft.map.layerWidth - 1 || y === shaft.map.layerHeight - 1;
        if (!border) continue;
        // Walls are Back tiles flagged impassable — the shipped-map convention (stubMap.js `block`).
        assert.ok(shaft.hasTileAt(x, y, 'Back'), `level ${level}: (${x},${y}) has no Back tile`);
        assert.equal(shaft.doesTileHaveProperty(x, y, 'Passable', 'Back'), 'true', `level ${level} (${x},${y})`);
        // A wall carries no stone ground: this is why it fails `isTileClearForMineObjects` (L2637-2640).
        assert.equal(shaft.doesTileHaveProperty(x, y, 'Type', 'Back'), null, `level ${level} (${x},${y})`);
      }
    }
  }
});

check('compiler: stone ground under every walkable tile (MineShaft.cs L2636-2640)', () => {
  for (const level of SWEEP) {
    const shaft = shaftFor(level);
    // The template rows are the wall mask: F15's chamber is sealed by a DOUBLE wall (rows 0 AND 1
    // are `#`), so interior wall cells carry no stone ground by design. Every non-wall interior cell
    // — floor, markers, ore — must still compile to `Type: 'Stone'` Back on the `mine` sheet.
    const rows = selectMineTemplate(level).rows;
    for (let y = 1; y < shaft.map.layerHeight - 1; y++) {
      for (let x = 1; x < shaft.map.layerWidth - 1; x++) {
        if (rows[y][x] === '#') {
          // `paintStoneGround` never ran: the cell is an impassable Back wall (stubMap `block`).
          assert.equal(shaft.hasTileAt(x, y, 'Back'), true, `level ${level}: interior wall (${x},${y}) has no Back tile`);
          assert.equal(shaft.doesTileHaveProperty(x, y, 'Type', 'Back'), null, `level ${level} (${x},${y})`);
          continue;
        }
        // `paintStoneGround`: a Back tile typed `Stone` at mine-sheet index 0 — what
        // `isTileClearForMineObjects` reads (L2636-2640) and `isTileOnClearAndSolidGround` accepts (L2667-2669).
        assert.equal(shaft.getTileIndexAt(x, y, 'Back', MINE_TILE_SHEET_ID), 0, `level ${level} (${x},${y})`);
        assert.equal(shaft.doesTileHaveProperty(x, y, 'Type', 'Back'), 'Stone', `level ${level} (${x},${y})`);
        assert.equal(shaft.hasTileAt(x, y, 'Front'), false, `level ${level} (${x},${y})`);
      }
    }
  }
});

check('compiler: exactly one ladder-up exit (115) per template, standing on open floor (L848-856)', () => {
  for (const level of SWEEP) {
    const shaft = shaftFor(level);
    const compiled = compileFor(level);
    const exits = scanBuildings(shaft, 115); // findLadder scans 115 (MineShaft.cs L848)
    assert.equal(exits.length, 1, `level ${level}`);
    assert.deepEqual(exits[0], compiled.ladderUp);
    // The tile beneath the marker is where the player stands on the exit (L851); it must be floor,
    // not a wall and not another marker.
    assert.equal(shaft.doesTileHaveProperty(exits[0].x, exits[0].y + 1, 'Type', 'Back'), 'Stone');
    assert.equal(shaft.hasTileAt(exits[0].x, exits[0].y + 1, 'Buildings'), false);
  }
});

check('compiler: one 112 elevator on elevator/rest/bottom templates, none on caverns or past 120 (L859, L2748-2751)', () => {
  for (const level of [5, 10, 120]) {
    assert.equal(scanBuildings(shaftFor(level), 112).length, 1, `level ${level}`);
  }
  for (const level of [1, 2, 3, 4, 121, 125, 130]) {
    assert.equal(scanBuildings(shaftFor(level), 112).length, 0, `level ${level}`);
  }
});

check('compiler: the tile-80 light spot on elevator/rest/bottom templates (L3007, L3005-3020)', () => {
  for (const level of [5, 10, 120]) {
    const shaft = shaftFor(level);
    const spots = scanBuildings(shaft, 80); // `Utility.findTile(this, 80, "Buildings", "mine")` (L3007)
    assert.equal(spots.length, 1, `level ${level}`);
    // The factory records the marker as `ElevatorLightSpot` — the findTile substitute (L255-265).
    assert.deepEqual(shaft.ElevatorLightSpot, spots[0], `level ${level}`);
  }
  for (const level of [3, 121]) {
    assert.equal(scanBuildings(shaftFor(level), 80).length, 0, `level ${level}`);
    // No marker: the field keeps its constructor default (MineShaft.cs L255-265).
    assert.deepEqual(shaftFor(level).ElevatorLightSpot, { x: 0, y: 0 });
  }
});

check('compiler: rest floors ship one pre-placed 173; bottom and cavern floors ship none (L1995, L1982-1989)', () => {
  for (const level of [10, 20, 30]) {
    // `doCreateLadderAt` paints 173 (L1995); a rest floor ships the tile the stones would have earned.
    assert.equal(scanBuildings(shaftFor(level), 173).length, 1, `level ${level}`);
  }
  // Level 120: `shouldCreateLadderOnThisLevel` is false (L1982-1989), so no ladder-down ever spawns.
  assert.equal(scanBuildings(shaftFor(BOTTOM_OF_MINE_LEVEL), 173).length, 0);
  for (const level of [3, 5, 121]) {
    assert.equal(scanBuildings(shaftFor(level), 173).length, 0, `level ${level}`);
  }
});

check('compiler: compiled maps carry the sim tile size (64 px/tile, constants.js SOURCE_TILE_SIZE)', () => {
  for (const level of [3, 5, 10, 120]) {
    assert.equal(compileFor(level).map.tileSize, SOURCE_TILE_SIZE, `level ${level}`);
  }
});

check('compiler: rejects ragged rows, unknown characters, and open perimeters', () => {
  assert.throws(() => compileMineTemplate(['##', '#']), /row 1/); // ragged width
  assert.throws(() => compileMineTemplate(['###', '#X#', '###']), /unknown character/); // legend drift
  assert.throws(() => compileMineTemplate(['###', '#.#', '###'].map((r, i) => (i === 0 ? `.${r.slice(1)}` : r))), /open perimeter/);
  assert.throws(() => compileMineTemplate([]), /empty template/);
});

// ---------------------------------------------------------------------------
// The factory path — stones, stonesLeftOnThisLevel, findLadder, ElevatorLightSpot, populateLevel spawn
// ---------------------------------------------------------------------------

check('factory: stonesLeftOnThisLevel is the exact placed breakable-stone count (L219-229, L3662-3664)', () => {
  for (const level of SWEEP) {
    const shaft = shaftFor(level);
    const compiled = compileFor(level);
    assert.equal(shaft.objects.size, compiled.stoneCount, `level ${level}`);
    // `checkStoneForItems` decrements `stonesLeftOnThisLevel` toward the ladder spawn (L3662-3664),
    // so the level must ship with exactly its breakable count — not one more, not one fewer.
    assert.equal(shaft.stonesLeftOnThisLevel, compiled.stoneCount, `level ${level}`);
  }
});

check('factory: every template stone is a one-hit breakable Stone (Object.js L6113-6120, L939-941)', () => {
  for (const level of [3, 5, 10, 120]) {
    const shaft = shaftFor(level);
    for (const stone of shaft.objects.values()) {
      // `isBreakableStone`: category -999 plus the display name `Stone` (L6115-6118).
      assert.ok(stone.isBreakableStone(), `level ${level}`);
      assert.equal(stone.name, 'Stone');
      // The HP table (L920-943) keys off itemId: none of 343/450/751/290/764 is in it, so every
      // template stone lands in the default arm — one hit (L939-941). The ids are the Phase 11.5
      // sprite/drop hook, not a hit-point difference.
      assert.equal(stone.minutesUntilReady, 1, `level ${level} itemId ${stone.itemId}`);
    }
  }
});

check('factory: findLadder records the tiles beneath the 115 exit and the 112 elevator (L848-862)', () => {
  for (const level of SWEEP) {
    const shaft = shaftFor(level);
    const compiled = compileFor(level);
    // Every template carries the exit; `tileBeneathLadder` is the tile beneath it (L851).
    assert.deepEqual(shaft.tileBeneathLadder, { x: compiled.ladderUp.x, y: compiled.ladderUp.y + 1 }, `level ${level}`);
    if (compiled.elevatorUp) {
      // L860: `tileBeneathElevator = new Vector2(x, y + 1)`.
      assert.deepEqual(shaft.tileBeneathElevator, { x: compiled.elevatorUp.x, y: compiled.elevatorUp.y + 1 }, `level ${level}`);
    } else {
      // Caverns carry no elevator: findLadder resets the field to `Vector2.Zero` (L835) and never sets it.
      assert.deepEqual(shaft.tileBeneathElevator, { x: 0, y: 0 }, `level ${level}`);
    }
  }
});

check('populateLevel spawn table: M4 bands replace the GreenSlime seam — the seeded stream pins which tiles spawn which archetype (supersedes Q-133)', () => {
  // M4 Chunk 4: the factory overrides `getMonsterForThisLevel` to null (bands replace the ported
  // GreenSlime spawn) and runs `rollBandMonsterPlan` + `placeBandMonsters` on the same seeded
  // `mineRandom` (Q-112) AFTER `populateLevel` consumes its rolls — so the table stays deterministic,
  // just for a different reason than Q-133's. Any stream change (extra draws, a new template arm)
  // shifts the table; that is exactly what the pin catches.
  //   hp key: blightCrawler 24 / wispLure 20 / deepDweller 65 / hollowed 90 (monsterData.js).
  const bc = { hp: 24 }; // blightCrawler
  const dd = { hp: 65 }; // deepDweller
  const wl = { hp: 20 }; // wispLure
  const ho = { hp: 90 }; // hollowed (F15 finale guardian)
  const table = {
    // Band 1 (F1-5): copper/coal/stone floors — 2-3 Blight-Crawlers, all plain crawlers here.
    1: [{ x: 16, y: 9, ...bc }, { x: 4, y: 6, ...bc }],
    2: [{ x: 14, y: 9, ...bc }, { x: 18, y: 9, ...bc }],
    3: [{ x: 17, y: 12, ...bc }, { x: 2, y: 11, ...bc }],
    4: [{ x: 16, y: 9, ...bc }, { x: 4, y: 6, ...bc }],
    5: [{ x: 6, y: 2, ...bc }, { x: 3, y: 4, ...bc }, { x: 16, y: 10, ...bc }],
    // Band 2 (F6-10): iron/copper/coal — 2-4 mixed Blight-Crawlers & Deep-Dwellers. Note that
    // `adjustLevelChances` zeroes monsterChance on %10 floors and the band plan ignores it (Q-134-
    // superseding decision): the slime seam was the ONLY monsterChance-gated path, and it is gone.
    6: [{ x: 17, y: 12, ...dd }, { x: 2, y: 11, ...bc }],
    7: [{ x: 16, y: 9, ...bc }, { x: 4, y: 6, ...bc }],
    8: [{ x: 14, y: 9, ...bc }, { x: 18, y: 9, ...dd }],
    9: [{ x: 17, y: 12, ...dd }, { x: 2, y: 11, ...bc }],
    10: [{ x: 3, y: 8, ...bc }, { x: 4, y: 6, ...bc }],
    // Band 3 (F11-15): gold/iron — 3-5 Deep-Dwellers & Wisp-Lures. F15 is the FIXED finale plan
    // (zero draws): 2 Deep-Dwellers flanking the beacon + the Hollowed Guardian outside its radius.
    11: [{ x: 14, y: 9, ...dd }, { x: 18, y: 9, ...wl }, { x: 18, y: 4, ...wl }],
    12: [{ x: 17, y: 12, ...wl }, { x: 2, y: 11, ...dd }, { x: 19, y: 1, ...dd }],
    13: [{ x: 16, y: 9, ...dd }, { x: 4, y: 6, ...dd }, { x: 23, y: 11, ...dd }],
    14: [{ x: 14, y: 9, ...dd }, { x: 18, y: 9, ...wl }, { x: 18, y: 4, ...wl }],
    15: [{ x: 10, y: 6, ...dd }, { x: 16, y: 6, ...dd }, { x: 5, y: 6, ...ho }],
    // Floors past 15 clamp to band 3 (`bandForLevel`): a rest floor still gets its band plan.
    20: [{ x: 3, y: 8, ...dd }, { x: 4, y: 6, ...dd }, { x: 4, y: 3, ...dd }],
  };
  for (const [level, expected] of Object.entries(table)) {
    const shaft = shaftFor(Number(level));
    const actual = shaft.characters.map((m) => ({ x: m.tilePoint.x, y: m.tilePoint.y, hp: m.health }));
    assert.deepEqual(actual, expected, `level ${level}`);
    // Every spawn is an archetype-tagged mine monster (Rule 4 — no cross-port instanceof): nominal
    // type tag true, and the archetype tag is one of the four M4 kinds (never a ported GreenSlime).
    for (const monster of shaft.characters) {
      assert.equal(monster.isMonster, true, `level ${level}`);
      assert.notEqual(monster.isGreenSlime, true, `level ${level}`); // the slime seam is gone (undefined tag)
      assert.ok(['blightCrawler', 'wispLure', 'deepDweller', 'hollowed'].includes(monster.archetype), `level ${level}`);
    }
  }
});

check('assignBandOreIds: the band table pins every floor\'s stone ids — the seeded stream is deterministic (M4 Chunk 4)', () => {
  // `mineRandom` is the shaft's fixed `createRandom(0)` (Q-112), and `assignBandOreIds` is its
  // FIRST consumer — one weighted `Next(totalWeight)` per stone, in compiled order, before
  // `placeTemplateStones` and before any populateLevel roll. So the distribution depends only on
  // the band and the stone count: floors that share a band AND a stone count share the same
  // draw prefix and answer identically. A stream change (an extra draw, a retuned weight) shifts
  // every row below — that is what the pin catches.
  //   ids: 343/450 plain stone · 751 copper · 290 iron · 764 gold · BasicCoalNode0 coal.
  const stone = { '343': 8, '450': 2, '751': 6, BasicCoalNode0: 3 }; // band 1, 19 stones (F1-4)
  const stoneElevator = { '343': 4, '751': 6, BasicCoalNode0: 2 }; // band 1, 12 stones (F5 elevator)
  const iron = { '290': 5, '343': 3, '450': 1, '751': 4, BasicCoalNode0: 6 }; // band 2, 19 stones
  const gold = { '290': 5, '343': 7, '450': 2, '764': 5 }; // band 3, 19 stones (F11-14)
  const finale = { '290': 5, '343': 7, '450': 2, '764': 6 }; // band 3, 20 stones (F15 chamber)
  const table = {
    1: stone, 2: stone, 3: stone, 4: stone, 5: stoneElevator,
    6: iron, 7: iron, 8: iron, 9: iron,
    10: {}, // %10 rest floor — ships no stones at all (its pre-placed 173 lives outside objects)
    11: gold, 12: gold, 13: gold, 14: gold,
    15: finale,
  };
  for (const [level, expected] of Object.entries(table)) {
    const shaft = shaftFor(Number(level));
    const counts = {};
    for (const object of shaft.objects.values()) {
      counts[object.itemId] = (counts[object.itemId] ?? 0) + 1;
    }
    assert.deepEqual(counts, expected, `level ${level}`);
    // Every reassigned stone is still the one-hit template Stone — the band only swaps the
    // sprite/drop hook id, never the hit class (the L252 check above pins the class side).
    for (const object of shaft.objects.values()) {
      assert.ok(object.isBreakableStone(), `level ${level} itemId ${object.itemId}`);
      assert.equal(object.minutesUntilReady, 1, `level ${level} itemId ${object.itemId}`);
    }
  }
});

// ---------------------------------------------------------------------------
// The ported predicate — isTileClearForMineObjects over a compiled level
// ---------------------------------------------------------------------------

check('isTileClearForMineObjects: floor passes; wall, marker, stone, beneath tiles fail (L2618-2653)', () => {
  // Two levels: a cavern (no elevator) and an elevator floor (both markers, both beneath tiles).
  for (const level of [3, 5]) {
    const shaft = shaftFor(level);
    const compiled = compileFor(level);
    const stoneTiles = new Set(compiled.stones.map((s) => `${s.x},${s.y}`));
    const markerTiles = new Set(
      [...scanBuildings(shaft, 115), ...scanBuildings(shaft, 112), ...scanBuildings(shaft, 173), ...scanBuildings(shaft, 80)].map(
        (p) => `${p.x},${p.y}`,
      ),
    );
    const beneath = new Set([
      `${shaft.tileBeneathLadder.x},${shaft.tileBeneathLadder.y}`,
      `${shaft.tileBeneathElevator.x},${shaft.tileBeneathElevator.y}`,
    ]);
    // Phase 13: the factory's band pass puts M4 mine monsters on the level, and the occupancy gate
    // (L2628-2631, `IsTileOccupiedBy` with the CHARACTERS mask) makes their tiles not-clear too.
    const monsterTiles = new Set(shaft.characters.map((m) => `${m.tilePoint.x},${m.tilePoint.y}`));
    let clearCount = 0;
    for (let y = 0; y < shaft.map.layerHeight; y++) {
      for (let x = 0; x < shaft.map.layerWidth; x++) {
        const id = `${x},${y}`;
        const border = x === 0 || y === 0 || x === shaft.map.layerWidth - 1 || y === shaft.map.layerHeight - 1;
        // Expected classification from the gates (L2620-2653):
        //   border -> no `Type` on the Back tile (L2637-2640);
        //   marker -> a Buildings tile on top (isTileOnClearAndSolidGround, L2667);
        //   stone  -> an object already stands there (L2645-2648);
        //   beneath-> the ladder/elevator tile itself (L2620-2623);
        //   monster-> a spawned band monster stands there (L2628-2631);
        //   plain floor -> clear.
        const expected = !(border || markerTiles.has(id) || stoneTiles.has(id) || beneath.has(id) || monsterTiles.has(id));
        assert.equal(
          shaft.isTileClearForMineObjects({ x, y }),
          expected,
          `level ${level} (${x},${y}): expected ${expected}`,
        );
        if (expected) clearCount++;
      }
    }
    assert.ok(clearCount > 0, `level ${level}: no tile passes`);
  }
});

// ---------------------------------------------------------------------------
// The entrance hall — Mine.cs L11-16, L25-28
// ---------------------------------------------------------------------------

check('entrance: the boulder alcove at (27, 8) stays open floor (Mine.cs L14-15, L25-28)', () => {
  resetStatics();
  const mine = stardewDemoRuleset.factories.createMine();
  assert.ok(mine instanceof Mine);
  assert.ok(mine.map !== null); // the no-map path compiles MINE_ENTRANCE
  // The constructor places the dwarf-blocking boulder at (27, 8) (Mine.cs L14-15); the template must
  // leave that tile as open stone floor, not a wall, or the boulder would stand on rock.
  assert.equal(mine.doesTileHaveProperty(27, 8, 'Type', 'Back'), 'Stone');
  assert.equal(mine.doesTileHaveProperty(27, 8, 'Passable', 'Back'), null);
  const boulder = [...mine.objects.values()].find((o) => o.itemId === '78'); // Mine.cs L15: `new Object(tile, "78")`
  assert.ok(boulder);
  assert.deepEqual(boulder.tileLocation, { x: 27, y: 8 });
  // The five loose template stones join the boulder; every one is a breakable Stone.
  const stones = [...mine.objects.values()].filter((o) => o.itemId !== '78');
  assert.equal(stones.length, 5);
  for (const stone of stones) assert.ok(stone.isBreakableStone());
  // The entrance carries the ladder-up exit too, so the invariant "every template has a 115" holds
  // uniformly; findLadder's tile-beneath record is a MineShaft concern, so only the map is checked here.
  const compiled = compileMineTemplate(MINE_ENTRANCE);
  assert.deepEqual(compiled.ladderUp, { x: 14, y: 2 });
  assert.equal(compiled.elevatorUp, null); // the entrance has no elevator
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);