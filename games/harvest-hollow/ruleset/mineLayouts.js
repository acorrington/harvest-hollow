/**
 * mineLayouts.js — the host-side ASCII mine-level templates, their compiler, and the level -> template
 * selector for Phase 11's walkable mine. Host-side module (the audit treats `src/games/` as
 * host-side); no ported file imports it. The ruleset's factories (`./index.js`) consume `selectMineTemplate`/`compileMineTemplate`
 * to build a `MineShaft` (or the `Mine` entrance) when the caller passes no explicit map.
 *
 * Why templates and not procedural generation: the decompiled `MineShaft` loads one of a fixed set of
 * hand-authored `.xnb` map assets by number (`MineShaft.cs` L2709-2734). Phase 11 stubs that set with a
 * handful of ASCII rooms compiled into the same `stubMap` contract the headless suites already read
 * (`./stubMap.js`), so a generated level behaves like a loaded one. The layouts below are the
 * authored artifact; the compiler only parses them — nothing is generated at runtime.
 *
 * --------------------------------------------------------------------------- the legend
 * Each template is an array of equal-length rows. One character per tile:
 *
 *   `#`  wall        -> `map.block(x, y)` — a Back tile flagged impassable, the shipped-map convention
 *                      (stubMap.js L84-91; `Passable` on Back, GameLocation.cs L2899-2912).
 *   `.`  floor       -> `paintStoneGround` — a Back tile typed `Stone` on the `mine` sheet
 *                      (MineShaft.cs L2636-2640: `isTileClearForMineObjects` reads `Type`/`Back` == 'Stone').
 *   `U`  ladder up   -> Buildings tile **115** on a stone-floor cell. `findLadder` scans 115 and records
 *                      `tileBeneathLadder = (x, y + 1)` (MineShaft.cs L848-856); `checkAction` treats it as
 *                      the way out (`pendingAction { kind: 'exit' }`, L3088-3097). The constant is
 *                      `MINE_TILES.LADDER_UP_EXIT` (constants.js) — 115 is the ladder **up**, the exit.
 *   `E`  elevator    -> Buildings tile **112**. `findLadder` records `tileBeneathElevator` (L859-861);
 *                      `checkAction` opens the elevator menu (`pendingAction { kind: 'elevator' }`, L3081-3087).
 *   `D`  ladder down -> Buildings tile **173**, pre-placed. `checkAction` descends (`pendingLevelChange =
 *                      mineLevel + 1`, `pendingAction { kind: 'ladderDown' }`, L3098-3101). This is the tile
 *                      `doCreateLadderAt` would paint when the stones run out (L1995); a rest floor ships one.
 *   `L`  light spot  -> Buildings tile **80**, the elevator light position `prepareElevator` locates with
 *                      `Utility.findTile(this, 80, "Buildings", "mine")` (L3007). The compiler records its
 *                      position as the factory's `ElevatorLightSpot` — the `findTile` scan substitute.
 *   `o`  stone       -> a breakable `Stone` object, item id `343`.
 *   `O`  stone       -> a breakable `Stone` object, item id `450`.
 *   `c`  copper node -> a breakable `Stone` object, item id `751`.
 *   `i`  iron node   -> a breakable `Stone` object, item id `290`.
 *   `g`  gold node   -> a breakable `Stone` object, item id `764`.
 *
 * The five object characters all compile to the same shape — `name: 'Stone'`, `category: -999` — so every
 * one is a one-hit breakable stone (`Object.isBreakableStone`, Object.js L6113-6120). The distinct item ids
 * are the Phase 11.5 sprite/drop hook, **not** a hit-point difference: none of `343/450/751/290/764` appears
 * in `Object`'s breakable-stone HP table (Object.js L920-943), so all five land in the default arm
 * (`minutesUntilReady = 1`, L939-941). The ore ids are the real ones `getAppropriateOre` uses
 * (MineShaft.cs L1735 copper `751`, L1763 iron `290`, L1772/L1787 gold `764`); `343`/`450` are the two
 * plain-stone ids `GameLocation` places (GameLocation.cs L17241, L17247).
 *
 * --------------------------------------------------------------------------- the selector
 * `selectMineTemplate(level)` mirrors the source's map-choice arithmetic (`MineShaft.cs` L2722-2734):
 *   - level 120            -> the bottom floor (L2731-2734: `level == 120` loads map 120).
 *   - level > 120          -> a standard cavern, rotated. The desert arm re-rolls a layout and re-draws
 *                             while `mapNumber % 5 == 0` (L2748-2751), so no level past 120 ever gets an
 *                             elevator or rest map — which is why the caverns carry no `112` (shaft-fall safe).
 *   - level % 10 == 0      -> the rest floor (L2728: `(level % 10 == 0) ? 10`).
 *   - level % 5 == 0       -> the elevator floor (`prepareElevator` runs on every `% 5` level, L2954-2957).
 *   - otherwise            -> a standard cavern, rotated.
 * The three caverns stand in for the source's per-level map numbers; cycling them by `level % 3` is a stub
 * approximation of "load map `level % 40`" (L2728-2730), not a port of the re-roll.
 *
 * @module mineLayouts
 */

import { createStubMap, createMineTile, paintStoneGround } from './stubMap.js';
import { LAYER, MINE_TILES } from '../../../js/constants.js';
import { BOTTOM_OF_MINE_LEVEL } from '../../../js/locations/MineShaft.js';

/**
 * The Buildings-layer tile indices the templates paint live in `constants.js` (`MINE_TILES`), each
 * value cited to its `MineShaft.cs` use site there — one definition per number, shared with the
 * sim and the renderer. `TILE_LADDER_UP_EXIT` stays exported as a convenience alias for the host's
 * warp system (main.js), which discovers the entrance's exit tiles by scanning for it.
 */
export const TILE_LADDER_UP_EXIT = MINE_TILES.LADDER_UP_EXIT; // MineShaft.cs L848: the exit marker `findLadder` scans for (the ladder **up**).

/**
 * The object characters -> item id. See the module docblock for why every one is a one-hit stone and the
 * id is only the Phase 11.5 sprite/drop hook.
 * @type {Readonly<Record<string, string>>}
 */
const STONE_ITEM_IDS = Object.freeze({ o: '343', O: '450', c: '751', i: '290', g: '764' });

// ---------------------------------------------------------------------------
// The authored templates
// ---------------------------------------------------------------------------

/**
 * The mine entrance hall — the `Mine` location's map (Mine.cs L11-16). A plain hall with the ladder-up
 * exit (`U`), the pre-placed ladder-down (`D`) and a few loose stones; the constructor drops the
 * dwarf-blocking boulder at (27, 8) (Mine.cs L25-28), so that tile is left as open floor here.
 *
 * Step 5: the `D` at (14, 9) is the entrance's way into the generated levels — `checkAction` on a plain
 * `Mine` has no ladder-down arm of its own (the base `GameLocation.checkAction` consumes nothing), so the
 * shell's `CHECK_ACTION` entrance branch reads the Buildings tile and enters level 1 (ruleset/commands.js).
 * It sits on the arrival column (the farm warp lands at (14, 3), directly under the `U` at (14, 2)), so the
 * hall reads as one vertical shaft: exit above, entrance hall, ladder down below. The entrance carries no
 * `E` — `verify-mine-templates.mjs` pins `elevatorUp === null`, and the elevator belongs to the generated
 * `% 5` floors, not the entrance (the source's `MineElevator` action gate is mirrored host-side anyway).
 * @type {ReadonlyArray<string>}
 */
export const MINE_ENTRANCE = Object.freeze([
  '##############################',
  '#............................#',
  '#.............U..............#',
  '#............................#',
  '#............................#',
  '#....o..................o....#',
  '#............................#',
  '#..........O.................#',
  '#............................#',
  '#.......o.....D..o...........#',
  '#............................#',
  '##############################',
]);

/**
 * A standard cavern — the default layout for levels that are neither `% 5`, `% 10`, 120, nor past 120.
 * Carries the ladder-up exit and 19 breakable stones, and deliberately **no** `112`: a level past 120
 * re-draws until its layout avoids `% 5` (MineShaft.cs L2748-2751), so the caverns never hold an elevator
 * and a shaft fall can never land on one.
 * @type {ReadonlyArray<string>}
 */
const CAVERN_A = Object.freeze([
  '##########################',
  '#........................#',
  '#...........U............#',
  '#........................#',
  '#..o..o..o..o..o..o..o...#',
  '#........................#',
  '#...c........i........c..#',
  '#........................#',
  '#..o..o..o..o..o..o..o...#',
  '#........................#',
  '#..........g........O....#',
  '#........................#',
  '#........................#',
  '##########################',
]);

/** A second standard cavern, rotated in by `level % 3`. Same contract as {@link CAVERN_A}. @type {ReadonlyArray<string>} */
const CAVERN_B = Object.freeze([
  '##########################',
  '#........................#',
  '#........................#',
  '#.................U......#',
  '#........................#',
  '#..o..o..o..o..o..o..o...#',
  '#........................#',
  '#....i........c........i.#',
  '#........................#',
  '#..O..O..o..o..O..O..o...#',
  '#........................#',
  '#..........g.......O.....#',
  '#........................#',
  '##########################',
]);

/** A third standard cavern, rotated in by `level % 3`. Same contract as {@link CAVERN_A}. @type {ReadonlyArray<string>} */
const CAVERN_C = Object.freeze([
  '##########################',
  '#........................#',
  '#........................#',
  '#........................#',
  '#.......U................#',
  '#........................#',
  '#..c..i..c..i..c..i..c...#',
  '#........................#',
  '#..o..o..o..o..o..o..o...#',
  '#........................#',
  '#....O........O........O.#',
  '#........................#',
  '#.........g..........g...#',
  '##########################',
]);

/** The three standard caverns, cycled by `level % 3`. @type {ReadonlyArray<ReadonlyArray<string>>} */
const STANDARD_CAVERNS = Object.freeze([CAVERN_A, CAVERN_B, CAVERN_C]);

/**
 * The floor the demo's finale occupies — the top `ELEVATOR_CHECKPOINTS` rung. Exported so the host
 * shell (`commands.js` fall clamp, `mineMonsterBands.js` finale placement) pins the same number.
 * @type {number}
 */
export const FINALE_MINE_LEVEL = 15;

/**
 * Milestone 4 — the FIXED Finale Chamber on Floor 15, the top checkpoint. Deliberately NOT the
 * `% 5` elevator rest floor (15 % 5 === 0 would otherwise select it): a wide sealed chamber with
 * NO pre-placed ladder-down (`D`) and NO elevator platform (`E`) — the way out is the `U` ladder-up
 * (and the shaft-fall clamp, host-side in `commands.js`, which caps any fall at this floor). The
 * Beacon #3 brazier sits at the compiled `elevatorLightSpot` (`L`, the chamber's light anchor — the
 * demo seeds the beacon static light onto that exact tile in `enterMineLevel`), and a ring of
 * gold/iron guards the deep end. The perimeter stays closed — the compile's open-edge throw would
 * fire on any escape mouth.
 *
 * 27 wide × 13 tall. The `i`/`g` ore characters are decorative anchors only: the band table in
 * `mineMonsterBands.js` reassigns every stone's itemId at placement time (the F11-15 band draws
 * them as gold/iron), so the literal chars here can't leak a fixed ore mix.
 * @type {ReadonlyArray<string>}
 */
const FINALE_CHAMBER_F15 = Object.freeze([
  '###########################',
  '###########################',
  '#.........................#',
  '#..O...i...g...i...g...O..#',
  '#.........................#',
  '#......gg.......gg........#',
  '#.............L...........#',
  '#......gg.......gg........#',
  '#.........................#',
  '#..O...i...g...i...g...O..#',
  '#..................U......#',
  '#.........................#',
  '###########################',
]);

/**
 * An elevator floor — every `% 5` level that is not `% 10` (and not past 120). `prepareElevator` runs on
 * each (`MineShaft.cs` L2954-2957), so the floor carries the elevator (`E`), the light spot (`L`, tile 80),
 * the ladder-up exit (`U`) and 12 stones. It legitimately holds both `115` and `112`: `findLadder`'s
 * `found === 2` early return (L864-866) only skips the shaft-fall landing, and `isFallingDownShaft` is
 * false here, so the pair is harmless.
 * @type {ReadonlyArray<string>}
 */
const ELEVATOR_FLOOR = Object.freeze([
  '########################',
  '#......................#',
  '#..........L...........#',
  '#..........E......U....#',
  '#......................#',
  '#..o..o..o..o..........#',
  '#......................#',
  '#...c......i......c....#',
  '#..o..o..o..o..........#',
  '#.........O............#',
  '#......................#',
  '########################',
]);

/**
 * A rest floor — every `% 10` level (MineShaft.cs L2728). No stones to grind: the elevator (`E`), the light
 * spot (`L`), the ladder-up exit (`U`) and a pre-placed ladder-down (`D`, tile 173) that descends without
 * breaking anything.
 * @type {ReadonlyArray<string>}
 */
const REST_FLOOR = Object.freeze([
  '####################',
  '#..................#',
  '#........L.........#',
  '#........E....U....#',
  '#..................#',
  '#..................#',
  '#....D.............#',
  '#..................#',
  '#..................#',
  '####################',
]);

/**
 * The bottom floor — level 120 (MineShaft.cs L2731-2734). The elevator (`E`), the light spot (`L`) and the
 * ladder-up exit (`U`), and nothing else: `shouldCreateLadderOnThisLevel` is false at 120 (L1982-1989), so
 * no ladder-down ever spawns here and the template ships none.
 * @type {ReadonlyArray<string>}
 */
const BOTTOM_FLOOR = Object.freeze([
  '######################',
  '#....................#',
  '#.........L..........#',
  '#.........E....U.....#',
  '#....................#',
  '#....................#',
  '#....................#',
  '#....................#',
  '#....................#',
  '######################',
]);

// ---------------------------------------------------------------------------
// The compiler
// ---------------------------------------------------------------------------

/**
 * @typedef {object} CompiledMineTemplate
 * @property {object} map the compiled `stubMap` (Back floor + Buildings markers), tile size 64
 * @property {Array<{ x: number, y: number, itemId: string }>} stones the breakable-stone specs to place
 * @property {{ x: number, y: number }|null} ladderUp the `115` tile, or null
 * @property {{ x: number, y: number }|null} elevatorUp the `112` tile, or null
 * @property {{ x: number, y: number }|null} elevatorLightSpot the `L` (tile 80) tile, or null
 * @property {number} stoneCount the exact breakable-stone count — the factory's `stonesLeftOnThisLevel`
 * @property {number} width @property {number} height
 */

/**
 * Compiles one ASCII template into the `stubMap` contract. Every non-wall cell becomes stone ground; the
 * marker characters add their Buildings tile on top; the object characters are collected as stone specs
 * (the factory turns them into `Object`s). Throws on a ragged row, an unknown character, or an open
 * perimeter — an authoring error the invariant suite would otherwise have to catch downstream.
 * @param {ReadonlyArray<string>} rows the template
 * @returns {CompiledMineTemplate}
 */
export function compileMineTemplate(rows) {
  if (rows.length === 0) throw new Error('compileMineTemplate: empty template');
  const height = rows.length;
  const width = rows[0].length;
  for (let y = 0; y < height; y++) {
    if (rows[y].length !== width) {
      throw new Error(`compileMineTemplate: row ${y} is ${rows[y].length} wide, expected ${width}`);
    }
    // Closed perimeter: the top and bottom rows are all wall, and every row starts and ends on a wall.
    const border = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      if (border || x === 0 || x === width - 1) {
        if (rows[y][x] !== '#') {
          throw new Error(`compileMineTemplate: open perimeter at (${x}, ${y}) — expected '#'`);
        }
      }
    }
  }

  const map = createStubMap({ width, height }); // tile size defaults to SOURCE_TILE_SIZE (64), the sim scale
  /** @type {Array<{ x: number, y: number, itemId: string }>} */
  const stones = [];
  let ladderUp = null;
  let elevatorUp = null;
  let elevatorLightSpot = null;
  let stoneCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = rows[y][x];
      switch (ch) {
        case '#':
          map.block(x, y); // Back tile flagged impassable (stubMap.js L84-91)
          break;
        case '.':
          paintStoneGround(map, x, y); // Back `Type: 'Stone'` on the mine sheet (MineShaft.cs L2636-2640)
          break;
        case 'U':
          paintStoneGround(map, x, y);
          map.setTile(LAYER.BUILDINGS, x, y, createMineTile(MINE_TILES.LADDER_UP_EXIT)); // L848
          ladderUp = { x, y };
          break;
        case 'E':
          paintStoneGround(map, x, y);
          map.setTile(LAYER.BUILDINGS, x, y, createMineTile(MINE_TILES.ELEVATOR_UP)); // L859
          elevatorUp = { x, y };
          break;
        case 'D':
          paintStoneGround(map, x, y);
          map.setTile(LAYER.BUILDINGS, x, y, createMineTile(MINE_TILES.LADDER_DOWN)); // L1995
          break;
        case 'L':
          paintStoneGround(map, x, y);
          map.setTile(LAYER.BUILDINGS, x, y, createMineTile(MINE_TILES.ELEVATOR_LIGHT_SPOT)); // L3007
          elevatorLightSpot = { x, y };
          break;
        case 'o':
        case 'O':
        case 'c':
        case 'i':
        case 'g':
          paintStoneGround(map, x, y);
          stones.push({ x, y, itemId: STONE_ITEM_IDS[ch] });
          stoneCount++;
          break;
        default:
          throw new Error(`compileMineTemplate: unknown character '${ch}' at (${x}, ${y})`);
      }
    }
  }

  return { map, stones, ladderUp, elevatorUp, elevatorLightSpot, stoneCount, width, height };
}

/**
 * @typedef {object} MineTemplateChoice
 * @property {string} name the template's name, for test labels
 * @property {ReadonlyArray<string>} rows the template rows
 */

/**
 * Picks the template a level loads, mirroring `MineShaft`'s map-choice arithmetic. See the module
 * docblock for the rule table and its citations.
 * @param {number} level the mine level (>= 1)
 * @returns {MineTemplateChoice}
 */
export function selectMineTemplate(level) {
  if (level === BOTTOM_OF_MINE_LEVEL) {
    // L2731-2734: `level == 120` loads map 120 — the bottom, no ladder-down.
    return { name: 'bottomFloor', rows: BOTTOM_FLOOR };
  }
  if (level > BOTTOM_OF_MINE_LEVEL) {
    // L2748-2751: the desert arm re-draws while `mapNumber % 5 == 0`, so nothing past 120 is an elevator or
    // rest map. Cycle the standard caverns (which carry no `112`) by `level % 3`.
    const cavern = STANDARD_CAVERNS[level % STANDARD_CAVERNS.length];
    return { name: 'standardCavern', rows: cavern };
  }
  if (level === FINALE_MINE_LEVEL) {
    // Milestone 4: the fixed Finale Chamber. Must come BEFORE the `% 10`/`% 5` arms — 15 % 5 === 0
    // would otherwise select the elevator rest floor. The demo's mine tops out at this floor: the
    // fall clamp in `commands.js` caps shaft falls here, so nothing past 15 is reachable in M4.
    return { name: 'finaleChamberF15', rows: FINALE_CHAMBER_F15 };
  }
  if (level % 10 === 0) {
    // L2728: `(level % 10 == 0) ? 10` — the rest floor.
    return { name: 'restFloor', rows: REST_FLOOR };
  }
  if (level % 5 === 0) {
    // L2954-2957: `prepareElevator` runs on every `% 5` level.
    return { name: 'elevatorFloor', rows: ELEVATOR_FLOOR };
  }
  // L2728-2730: the default arm loads map `level % 40`; cycle the standard caverns by `level % 3`.
  const cavern = STANDARD_CAVERNS[level % STANDARD_CAVERNS.length];
  return { name: 'standardCavern', rows: cavern };
}