/**
 * MineShaft.js — one generated mine level: its state, its area classification, its ladders, and the
 * shaft fall.
 *
 * A surgical port of `StardewValley.Locations/MineShaft.cs` (5,053 lines in the decompiled source).
 * `MineShaft` is the class behind every generated level under the mine (`UndergroundMine<n>`), and `Mine`
 * (the dwarf's entrance hall) and the desert/skull-caves levels are built on it. This file ports the
 * *level logic*; the map loading, most monster spawning, fog/lighting/music, the treasure room and the
 * quarry/dinosaur areas are outside the phase's boundary (see the boundary note below).
 *
 * ## Boundary
 *
 * Ported, with the source line of every method:
 *   - **Constants** (L34-71): the area levels, the feature ids and the mine tile sheet.
 *   - **Static state** (L73, L75, L158): `permanentMineChanges` (the per-level {@link MineInfo} bag),
 *     `numberOfCraftedStairsUsedThisRun`, `mushroomLevelsGeneratedToday` (cleared by {@link Mine} each
 *     day — Mine.cs L21).
 *   - **Level state** (fields L82-361): `mineLevel`, `stonesLeftOnThisLevel`, `tileBeneathLadder`,
 *     `tileBeneathElevator`, `ElevatorLightSpot`, the area flags, `ladderHasSpawned`, `isFallingDownShaft`,
 *     `lastLevelsDownFallen`, `forceFirstTime`, `EnemyCount` (L351 — a count that went live with Phase 13's spawning: it
 *     counts the spawned monsters' `isMonster` tag, and the two gates that read it are kept).
 *   - **Area classification**: {@link MineShaft#getMineArea} (L3825-3896, including the L3888 quirk),
 *     {@link MineShaft#isSideBranch} (L3898-3905), {@link MineShaft#isDarkArea} (L2609-2616),
 *     {@link MineShaft#GetAdditionalDifficulty} (L3381-3392), {@link MineShaft.GetLevelName} (L4927-4934).
 *   - **Ladders**: {@link MineShaft#findLadder} (L832-912), {@link MineShaft#createLadderAt} (L1973-1980),
 *     {@link MineShaft#shouldCreateLadderOnThisLevel} (L1982-1989), {@link MineShaft#doCreateLadderAt}
 *     (L1991-2032), {@link MineShaft#recursiveTryToCreateLadderDown} (L2034-2063),
 *     {@link MineShaft#createLadderDown} (L3625-3628), {@link MineShaft#doCreateLadderDown} (L3630-3650),
 *     {@link MineShaft#isTileClearForMineObjects} (L2618-2654), {@link MineShaft#isTileOnClearAndSolidGround}
 *     (L2665-2681), {@link MineShaft#mustKillAllMonstersToAdvance} (L1964-1971).
 *   - **The shaft fall**: {@link MineShaft#enterMineShaft} (L3022-3050) and {@link MineShaft#afterFall}
 *     (L3052-3060).
 *   - **The elevator flag**: {@link MineShaft#setElevatorLit} (L536-544), {@link MineShaft#mineEntrancePosition}
 *     (L634-641).
 *   - **Feature bookkeeping**: {@link MineShaft#canAdd} (L767-784), {@link MineShaft#updateMineLevelData}
 *     (L786-811), {@link MineShaft#chestConsumed} (L813-816), {@link MineShaft#yearUpdate} (L750-765),
 *     {@link MineShaft#checkForMapAlterations} (L823-830).
 *   - **The tile arms of `checkAction`** (L3068-3139): the 284 / 112 / 115 / 173 / 174 / 194 / 315-317
 *     switch, reduced to the state each arm sets (the menus and dialogue are unported).
 *   - **`checkStoneForItems`** (L3652-3749): the ladder-down chance and its gate (L3654-3675), the
 *     `breakStone` call that follows it (L3676-3679), and the mine's generic drops for every stone
 *     `breakStone` did not recognise — the gem node (L3680-3707), the geode and iridium rolls
 *     (L3708-3732) and the ore/coal roll (L3733-3748) — plus {@link MineShaft#getOreIdForLevel}
 *     (L3751-3806).
 *   - **Monster spawning** (Phase 13): {@link MineShaft#populateLevel} (L1321-1666, reduced to the
 *     monster-spawn arms), {@link MineShaft#adjustLevelChances} (L1231-1303),
 *     {@link MineShaft#isForcedChestLevel} (L2296-2303), {@link MineShaft#getDistanceFromStart}
 *     (L4064-4072), {@link MineShaft#getMonsterForThisLevel} (L4074+, GreenSlime arms only) and
 *     {@link MineShaft#tryToAddMonster} (L1948-1957); `EnemyCount` (L381-389) is live again.
 *
 * Not ported, and why:
 *   - **Monsters** — the stone/item/clump/terrain/barrel arms of `populateLevel` (L1341-1455, L1593-1648),
 *     the non-GreenSlime monster types of `getMonsterForThisLevel` (L4143-4330) and the drop methods are
 *     out; the demo ports one monster (Q-133).
 *   - **Fog / lighting / music** — `chooseLevelType` (L652-748), `UpdateWhenCurrentLocation`, the music and
 *     fog arms of `performTenMinuteUpdate` (L914-963) and `resetLocalState` (L3413-3612) are lighting and
 *     audio orchestration. `lighting` is kept as a field because `findLadder` reads it (L864, L868), but it
 *     is never assigned by a ported method, so it stays white.
 *   - **`getTreasureRoomItem`**, the quarry (`quarryMineShaft`) and dinosaur areas — out of scope.
 *   - **Calico statues / desert festival** — the `calicoStatueSpot` check inside `isTileClearForMineObjects`
 *     (L2649) and the festival arm of `enterMineShaft` (L3046-3049) are kept as cited no-ops.
 *   - **Menus and dialogue** — `checkAction`'s arms set state and return; the `MineElevatorMenu`, the
 *     question dialogues and the `createQuestionDialogue` calls are unported (the gate they set is kept).
 *
 * ## The base class
 *
 * In the source `MineShaft` *is* a `GameLocation` (`MineShaft : GameLocation`, MineShaft.cs L32), so every
 * tile and object query in its methods is a call on `this`. This port keeps that shape for real: the class
 * extends {@link GameLocation} (the skill's rule-7 `is-a` exception — a true C# subclass relationship, the
 * same precedent `ShippingBin` takes over `Building`). `getTileIndexAt`, `hasTileAt`, `setMapTile`,
 * `doesTileHaveProperty`, `objects`, `isWaterTile` and `breakStone` are the base class's own ports
 * (GameLocation.cs L14784-14787, L14735-14738, L14589-14614, L13158-13201, L265, L13228-13235,
 * L14889-15130); `IsTileOccupiedBy`/`CanItemBePlacedHere` arrive with their full collision-mask signatures
 * (L7349-7437, L7297-7328). A reader can put a ported method and its C# original side by side; the only
 * places the two differ are the `Game1` globals, which live as stand-in fields below.
 *
 * The RNG is the demo's seeded mulberry32 (the `main.js` L330-338 precedent) wearing the `System.Random`
 * API the source calls — `NextDouble`, `Next(min, max)` (max **exclusive**, per `System.Random`),
 * `NextBool` and `Choose` (`RandomExtensions.cs` L14-91). The seed combination mirrors
 * `Utility.CreateRandomSeed`'s legacy-sum branch (Utility.cs L1221); the exact seed values do not match
 * .NET's hash and the distribution is mulberry32's, both pinned as `Q-113` in `references/quirks.md`.
 *
 * @module MineShaft
 */

import { MineInfo } from './MineInfo.js';
import { GameLocation, COLLISION_MASK, tileKey } from './GameLocation.js';
import { MINE_TILE_SHEET_ID, MINE_TILES, SOURCE_TILE_SIZE } from '../constants.js';
import { createRandom, createRandomFromSeeds, createDaySaveRandom } from '../random.js';
import { GreenSlime } from '../characters/GreenSlime.js';
import { distance } from '../utility.js';

// ---------------------------------------------------------------------------
// Constants (MineShaft.cs L34-71)
// ---------------------------------------------------------------------------

/** `mineFrostLevel` (L34): the level the frost area begins. */
export const MINE_FROST_LEVEL = 40; // L34
/** `mineLavaLevel` (L36): the level the lava area begins. */
export const MINE_LAVA_LEVEL = 80; // L36
/** `upperArea` (L38): the `getMineArea` value for levels 0-9. */
export const UPPER_AREA = 0; // L38
/** `jungleArea` (L40): the `getMineArea` value for levels 11-39 (the "jungle"/gem area). */
export const JUNGLE_AREA = 10; // L40
/** `frostArea` (L42): the `getMineArea` value for levels 40-79. */
export const FROST_AREA = 40; // L42
/** `lavaArea` (L44): the `getMineArea` value for levels 80-120. */
export const LAVA_AREA = 80; // L44
/** `desertArea` (L46): the `getMineArea` value for the skull caves (> 120). */
export const DESERT_AREA = 121; // L46
/** `bottomOfMineLevel` (L48): the deepest generated level with a ladder out. */
export const BOTTOM_OF_MINE_LEVEL = 120; // L48
/** `quarryMineShaft` (L50): the side-branch level id. */
export const QUARRY_MINE_SHAFT = 77377; // L50
/** `numberOfLevelsPerArea` (L52). */
export const NUMBER_OF_LEVELS_PER_AREA = 40; // L52
/** `mineFeature_barrels` (L54): the `canAdd`/`updateMineLevelData` feature id for platform barrels. */
export const MINE_FEATURE_BARRELS = 0; // L54
/** `mineFeature_chests` (L56). */
export const MINE_FEATURE_CHESTS = 1; // L56
/** `mineFeature_coalCart` (L58). */
export const MINE_FEATURE_COAL_CART = 2; // L58
/** `mineFeature_elevator` (L60). */
export const MINE_FEATURE_ELEVATOR = 3; // L60
// `MineTileSheetId` (L71): the tile sheet every mine tile query names. The value lives in
// `constants.js` so the demo shell can import it without depending on this simulation module;
// re-exported here for the tests and any consumer that already imports it from MineShaft.js.
export { MINE_TILE_SHEET_ID };

// The gem chances (L62-66) and `monsterLimit` (L68) belong to the drop and monster tables, which are
// outside this phase's boundary, so they are not ported.

// The Buildings-layer tile indices the ladder and elevator logic reads and writes live in
// `constants.js` as `MINE_TILES`, each value cited to its `MineShaft.cs` use site there: 115/112 are
// the ladder-up (exit) and elevator *up* markers `findLadder` scans for (L848, L859), 173/174 are the
// ladder-down and shaft tiles `doCreateLadderDown` writes (L3639, L3644), 194/195 are the coal-cart
// tiles `checkAction`/`checkForMapAlterations` touch (L825, L827, L3112-3116), and 48 is the
// lit-elevator tile `setElevatorLit` writes (L540).

/**
 * `Utility.DirectionsTileVectors` (Utility.cs L80-86): the four orthogonal tile steps, in the source's
 * order — up, right, down, left. `recursiveTryToCreateLadderDown` floods with these (L2053-2054).
 * @type {ReadonlyArray<{ x: number, y: number }>}
 */
export const DIRECTIONS_TILE_VECTORS = Object.freeze([
  Object.freeze({ x: 0, y: -1 }), // L82
  Object.freeze({ x: 1, y: 0 }), // L83
  Object.freeze({ x: 0, y: 1 }), // L84
  Object.freeze({ x: -1, y: 0 }), // L85
]);

// ---------------------------------------------------------------------------
// The seeded RNG (Utility.cs L1206-1224, RandomExtensions.cs L14-91, main.js L330-338)
// ---------------------------------------------------------------------------

// Phase 11.5: the four helpers (`createRandomSeed`, `createRandom`, `createRandomFromSeeds`,
// `createDaySaveRandom`) moved to the shared `src/js/random.js` so `GameLocation.js` can build the
// same day-save RNG the drop tables call without a locations→locations import cycle. The imports at
// the top of this file are the only difference; the bodies and their Utility.cs citations are
// unchanged in the shared module.

// ---------------------------------------------------------------------------
// MineShaft
// ---------------------------------------------------------------------------

/**
 * `MineShaft : GameLocation` (MineShaft.cs L32). One generated mine level — a location, in every sense the
 * source means it: it owns the tile map, the object dictionary and the collision rules its ladder logic
 * reads. See the module header for the base-class note.
 */
export class MineShaft extends GameLocation {
  /**
   * `MineShaft(int level, int? forceLayout = null)` (L361-371). `forceLayout` and the map-content loading
   * (L365-366) are unported; the level keeps its number and its name.
   * @param {number} [level] `MineShaft.mineLevel` (L363)
   */
  constructor(level = 0) {
    // L361-371: `MineShaft(int level, int? forceLayout = null)`; the no-argument constructor (L353-356)
    // chains to `this(0)`, hence the default. `mapContent` (L365) and `forceLayout` (L366) are map loading,
    // unported; the base constructor takes the level's name (L364).
    super('', MineShaft.GetLevelName(level)); // L364: `name.Value = GetLevelName(level)`
    /**
     * `mineLevel` (L207-217, a `NetInt` behind a property): the level this instance represents. The netcode
     * wrapper is unported, so the field is plain.
     * @type {number}
     */
    this.mineLevel = level; // L363

    /**
     * `GameLocation.ExtraMillisecondsPerInGameMinute` (L369): the desert's slower clock. Unported (no
     * in-game-minute scaling in the demo), kept as the field the constructor writes — and the constructor's
     * desert arm is ported below.
     * @type {number}
     */
    this.extraMillisecondsPerInGameMinute = 0; // L369
    if (this.getMineArea() === DESERT_AREA) {
      // L367-370: `!Game1.IsMultiplayer && getMineArea() == 121` — no multiplayer here, so the gate is the area.
      this.extraMillisecondsPerInGameMinute = 200; // L369
    }

    /**
     * `mineRandom` (L77: `Random mineRandom = new Random()`): the level's own RNG, read by
     * `createLadderDown` (L3627). The source's `new Random()` is unseeded; the port seeds it deterministically
     * so the ladder chance is reproducible — pinned as `Q-112` in `references/quirks.md`.
     * @type {object}
     */
    this.mineRandom = createRandom(0); // L77

    /**
     * `stonesLeftOnThisLevel` (L219-229, a `NetIntDelta`): how many stones remain on the level, the
     * denominator of the ladder-down chance in `checkStoneForItems` (L3663). The session assigns it when
     * the level loads; it starts at 0.
     * @type {number}
     */
    this.stonesLeftOnThisLevel = 0; // L219-229

    /**
     * `tileBeneathLadder` (L231-241, a `NetVector2`): the tile a ladder-down stands on — `Vector2.Zero`
     * until `findLadder` (L851) or the shaft-fall branch (L908) sets it.
     * @type {{ x: number, y: number }}
     */
    this.tileBeneathLadder = { x: 0, y: 0 }; // L231-241, L835 (Vector2.Zero)

    /**
     * `tileBeneathElevator` (L243-253, a `NetVector2`): the tile the elevator up stands on, set by
     * `findLadder` (L860). `Vector2.Zero` until then (L835).
     * @type {{ x: number, y: number }}
     */
    this.tileBeneathElevator = { x: 0, y: 0 }; // L243-253, L835

    /**
     * `ElevatorLightSpot` (L255-265, a `NetPoint`): where the lit-elevator tile goes. `setElevatorLit`
     * (L538) only writes when both components are not -1; a `NetPoint` defaults to (0, 0).
     * @type {{ x: number, y: number }}
     */
    this.ElevatorLightSpot = { x: 0, y: 0 }; // L255-265

    /**
     * `isSlimeArea` (L267-277, a `NetBool`): the area flag `mustKillAllMonstersToAdvance` reads (L1966).
     * No monsters are ported, so nothing sets it true; the field and its readers are kept.
     * @type {boolean}
     */
    this.isSlimeArea = false; // L267-277

    /**
     * `isDinoArea` (L279-289, a `NetBool`): read by `mustKillAllMonstersToAdvance` (L1968). Out-of-scope
     * area, kept because the gate reads it.
     * @type {boolean}
     */
    this.isDinoArea = false; // L279-289

    /**
     * `isMonsterArea` (L291-301, a `NetBool`): read by `mustKillAllMonstersToAdvance` (L1966).
     * @type {boolean}
     */
    this.isMonsterArea = false; // L291-301

    /**
     * `isQuarryArea` (L303-313, a `NetBool`): `getMineArea` answers 77377 when this is true (L3831, L3895).
     * The quarry is out of scope, but the field and its reader are kept.
     * @type {boolean}
     */
    this.isQuarryArea = false; // L303-313

    /**
     * `ladderHasSpawned` (L92): whether a ladder-down has already been placed on this level — the gate the
     * `checkStoneForItems` ladder branch reads (L3672) and `doCreateLadderDown` sets (L3643).
     * @type {boolean}
     */
    this.ladderHasSpawned = false; // L92

    /**
     * `isFallingDownShaft` (L98): set by `enterMineShaft` (L3038), read by `findLadder`'s random-landing
     * branch (L900) and cleared at the end of it (L911).
     * @type {boolean}
     */
    this.isFallingDownShaft = false; // L98

    /**
     * `loadedDarkArea` (L96): a flag `isDarkArea` reads (L2611). Set by level loading, which is unported, so
     * it stays false and `isDarkArea` falls to the `mineLevel % 40 > 30` test.
     * @type {boolean}
     */
    this.loadedDarkArea = false; // L96

    /**
     * `lastLevelsDownFallen` (L168): how many levels the last shaft fall dropped — written by
     * `enterMineShaft` (L3036), read by `afterFall` (L3054, L3056).
     * @type {number}
     */
    this.lastLevelsDownFallen = 0; // L168

    /**
     * `forceFirstTime` (L164): set by `updateMineLevelData` when the level is 5, 45 or 85 (L793). A level-
     * loading hint; kept as the field the method writes.
     * @type {boolean}
     */
    this.forceFirstTime = false; // L164

    /**
     * `lighting` (L327-337, a `NetColor`): `findLadder` reads it (L864, L868). Lighting is unported and no
     * ported method assigns it, so it stays the source's default — white — and `findLadder`'s white-lighting
     * early-return (L864) is the arm that runs.
     * @type {{ r: number, g: number, b: number }}
     */
    this.lighting = { r: 255, g: 255, b: 255 }; // L327-337, NetColor(Color.White) default

    /**
     * `elevatorShouldDing` (L102, a `NetBool`): `setElevatorLit` clears it (L542); `resetLocalState` reads it
     * (L3421), which is unported. Kept as the field `setElevatorLit` writes.
     * @type {boolean}
     */
    this.elevatorShouldDing = false; // L102

    // The `Game1` globals the mine's methods read, as stand-in fields — this project has no `Game1` static,
    // so whoever owns the session assigns them (the same pattern `GameLocation.player` takes). Every read
    // below is plain because the fields always exist; the defaults are the source's own defaults' zeros.
    /**
     * `Game1.netWorldState.SkullCavesDifficulty`, read by `GetAdditionalDifficulty` above the mine's bottom
     * (MineShaft.cs L3387-3390). Netcode state, unported; the field is what the method reads.
     * @type {number}
     */
    this.skullCavesDifficulty = 0; // L3387-3390
    /**
     * `Game1.netWorldState.MinesDifficulty`, read by `GetAdditionalDifficulty` for the normal mine (L3391).
     * @type {number}
     */
    this.minesDifficulty = 0; // L3391
    /**
     * `Game1.stats.DaysPlayed`, one of the two seeds `Utility.CreateDaySaveRandom` folds in
     * (Utility.cs L1163), read through {@link MineShaft#daySaveRandom}.
     * @type {number}
     */
    this.daysPlayed = 0; // Utility.cs L1163
    /**
     * `Game1.uniqueIDForThisGame`, the other `CreateDaySaveRandom` seed (Utility.cs L1163) and one of the
     * three seeds `enterMineShaft`'s fall RNG folds in (L3026).
     * @type {number}
     */
    this.uniqueIdForThisGame = 0; // Utility.cs L1163, MineShaft.cs L3026
    /**
     * `Game1.Date.TotalDays`, the third seed of the fall RNG (MineShaft.cs L3026).
     * @type {number}
     */
    this.totalDays = 0; // L3026

    /**
     * `Game1.random` (Game1.cs L2237: `random = new Random()`) — the game's global RNG, read by
     * `findLadder`'s shaft-fall landing (MineShaft.cs L905-906). The source seeds it from the clock, so its
     * draws are not reproducible there; this stand-in is the module's seeded mulberry32 behind the same
     * `System.Random` API (seeded with 0), so a level's landing is deterministic — pinned as `Q-112` in
     * `references/quirks.md`. It is named `game1Random` rather than `random` because
     * {@link GameLocation#random} is a method on the base class, and a field of that name would shadow it.
     * @type {object}
     */
    this.game1Random = createRandomFromSeeds(0);

    /**
     * **Shell seam — a deviation, not a quirk.** The C# `checkAction` (L3068-3139) performs each arm's
     * effect inline — `Game1.enterMine` at L3099, the question dialogues at L3090-3095/L3104-3109, the
     * elevator menu at L3084 — and carries no pending-action field. This port has no `Game1` to call
     * into, so `checkAction` records what it consumed here and the shell drains it to drive the
     * follow-up (the same shape {@link MineShaft#pendingLevelChange} already uses for the ladder-down
     * arm). Cleared at the top of every `checkAction` call; `null` when nothing was consumed. Kinds:
     * `'elevator'` (112, L3084), `'exit'` (115, L3090-3096 — the ladder-up out of the mine),
     * `'ladderDown'` (173, L3098-3101, with `targetLevel`), `'shaft'` (174, L3102-3110) and
     * `'coalCart'` (194, L3112-3119).
     * @type {null | { kind: string, targetLevel?: number }}
     */
    this.pendingAction = null; // L3068-3139: the arms below record into this

    /**
     * `Game1.enterMine(mineLevel + 1)` (L3099) — the ladder-down arm's inline level entry. The source
     * carries no field for it: `checkAction` case 173 enters the next level inline, so this port records
     * the destination for the shell to drain — the same seam {@link MineShaft#pendingAction} takes. The
     * ladder-down arm assigns it (L1097); the shell drives the descent from `pendingAction`'s
     * `targetLevel` (the same value), so nothing reads this field yet.
     * @type {number|null}
     */
    this.pendingLevelChange = null; // L3099: the ladder-down arm's destination level
  }

  /**
   * `EnemyCount` (L351): `Enumerable.Count(characters, (NPC p) => p is Monster)` — the monsters
   * standing on this level. The type test is the nominal {@link Monster#isMonster} tag (Monster.js);
   * the two gates that read it — `checkStoneForItems`' clear-level bonus (L3664-3667, `+0.04`) and
   * `performTenMinuteUpdate` (L917, unported) — see the live count now that monsters spawn.
   * @returns {number}
   */
  get EnemyCount() {
    let count = 0; // L351: the `is Monster` count over `characters`
    for (const character of this.characters) {
      if (character.isMonster === true) {
        count++;
      }
    }
    return count;
  }

  // ---------------------------------------------------------------------
  // The Utility bridge — the one helper the source reaches through `Utility`
  // ---------------------------------------------------------------------

  /**
   * `Utility.CreateDaySaveRandom` for this level's day (Utility.cs L1161-1164): `CreateRandom(DaysPlayed,
   * uniqueIDForThisGame / 2, seedA, seedB, seedC)`. The two global seeds are this level's stand-in fields;
   * the caller's seeds follow.
   * @param {...number} seeds
   */
  daySaveRandom(...seeds) {
    return createDaySaveRandom(this.daysPlayed, this.uniqueIdForThisGame, ...seeds); // L1163
  }

  // ---------------------------------------------------------------------
  // Static state (MineShaft.cs L73, L75, L158)
  // ---------------------------------------------------------------------

  /**
   * `permanentMineChanges` (L73): `SerializableDictionary<int, MineInfo>` — the per-level feature bag, keyed
   * by mine level. `canAdd`/`updateMineLevelData`/`yearUpdate` read and write it. A plain `Map` here.
   * @type {Map<number, MineInfo>}
   */
  static permanentMineChanges = new Map(); // L73

  /**
   * `numberOfCraftedStairsUsedThisRun` (L75): how many craftable stairs the run has spent. Nothing ported
   * increments it yet; kept as the field the source carries.
   * @type {number}
   */
  static numberOfCraftedStairsUsedThisRun = 0; // L75

  /**
   * `mushroomLevelsGeneratedToday` (L158): `HashSet<int>` of the levels that rolled a mushroom level today.
   * `chooseLevelType` would add to it (L716, unported); {@link Mine}'s `DayUpdate` clears it (Mine.cs L21).
   * @type {Set<number>}
   */
  static mushroomLevelsGeneratedToday = new Set(); // L158

  /**
   * The retry ceiling for {@link MineShaft#findLadder}'s shaft-fall redraw loop (L903-907). The source's
   * `while (!isTileClearForMineObjects(p))` is uncapped and would spin forever on a map with no clear
   * tile; this ceiling bounds the redraw so a fully-blocked map gives up cleanly instead of hanging the
   * frame. Far above any real mine's tile count (the largest shaft layer is well under 100x100), so on any
   * map that has at least one clear tile — the realistic case — the loop finds one long before the cap.
   * @type {number}
   */
  static LADDER_SEARCH_MAX_RETRIES = 10000;

  /**
   * Headless-isolation helper for the three class statics — **not a port**, no C# counterpart
   * (the line carries the ignore marker): the source never resets them inside a run.
   * `permanentMineChanges` (L73) persists across levels by design, `numberOfCraftedStairsUsedThisRun`
   * (L75) across the run, and `mushroomLevelsGeneratedToday` (L158) is cleared only by `Mine`'s
   * `DayUpdate` (Mine.cs L21). A Node suite shares one process, so without this a shaft built in one
   * test leaks its feature bag into the next; the demo's day rollover is the source's only reset path.
   */
  static resetStaticState() { // audit-ignore-citation: test/host isolation helper, no C# counterpart
    MineShaft.permanentMineChanges.clear(); // L73
    MineShaft.numberOfCraftedStairsUsedThisRun = 0; // L75
    MineShaft.mushroomLevelsGeneratedToday.clear(); // L158
  }

  // ---------------------------------------------------------------------
  // Area classification
  // ---------------------------------------------------------------------

  /**
   * `getMineArea(int level = -1)` (L3825-3896): which area a level belongs to. The big `switch` is the
   * lava-area level list (80-120 → 80); the `default` arm carries the desert/frost/jungle/upper tests.
   *
   * The L3888 line is a real source bug, kept and pinned: it reads `mineLevel` (the instance's level), not
   * the `level` argument, so `getMineArea(15)` on a level-35 instance answers 0 (the instance is past 30) and
   * `getMineArea(35)` on a level-5 instance answers 10 (the instance is under 30). The test says why.
   *
   * @param {number} [level=-1] -1 means "this level" (L3827-3830)
   * @returns {number} one of the area constants above
   */
  getMineArea(level = -1) {
    if (level === -1) {
      level = this.mineLevel; // L3829
    }
    if (!this.isQuarryArea) {
      // L3833-3893: the switch. 77377 falls through to `return 77377` (L3835-3836, L3895); 80-120 → 80.
      if (level === QUARRY_MINE_SHAFT) {
        // L3835-3836: `case 77377: break;` — falls out of the switch to L3895.
      } else if (level >= 80 && level <= 120) {
        return LAVA_AREA; // L3837-3878: `case 80 … case 120: return 80;`
      } else {
        // L3879-3892: the default arm.
        if (level > 120) {
          return DESERT_AREA; // L3880-3883
        }
        if (level >= 40) {
          return FROST_AREA; // L3884-3887
        }
        if (level > 10 && this.mineLevel < 30) {
          // L3888-3891: the quirk — `mineLevel`, not `level`. Kept exactly as written.
          return JUNGLE_AREA; // L3890
        }
        return UPPER_AREA; // L3892
      }
    }
    return QUARRY_MINE_SHAFT; // L3895
  }

  /**
   * `isSideBranch(int level = -1)` (L3898-3905): is this the quarry side-branch level.
   * @param {number} [level=-1]
   * @returns {boolean}
   */
  isSideBranch(level = -1) {
    if (level === -1) {
      level = this.mineLevel; // L3902
    }
    return level === QUARRY_MINE_SHAFT; // L3904
  }

  /**
   * `isDarkArea()` (L2609-2616): is this level dark. `loadedDarkArea` (set by level loading, unported) or
   * the `mineLevel % 40 > 30` test, but never in the frost area.
   * @returns {boolean}
   */
  isDarkArea() {
    if (this.loadedDarkArea || this.mineLevel % 40 > 30) {
      return this.getMineArea() !== FROST_AREA; // L2613: `getMineArea() != 40`
    }
    return false; // L2615
  }

  /**
   * `GetAdditionalDifficulty()` (L3381-3392): the hard-mode difficulty the world state carries. The side
   * branch is always 0; above 120 it is the skull-caves difficulty, otherwise the mine difficulty. Both are
   * `Game1.netWorldState` fields — netcode state, unported — read here through this level's stand-in fields
   * (the constructor's `skullCavesDifficulty` / `minesDifficulty`).
   * @returns {number}
   */
  GetAdditionalDifficulty() {
    if (this.mineLevel === QUARRY_MINE_SHAFT) {
      return 0; // L3383-3386
    }
    if (this.mineLevel > BOTTOM_OF_MINE_LEVEL) {
      return this.skullCavesDifficulty; // L3387-3390: `netWorldState.SkullCavesDifficulty`
    }
    return this.minesDifficulty; // L3391: `netWorldState.MinesDifficulty`
  }

  /**
   * `GetLevelName(int level, int? forceLayout = null)` (L4927-4934, static): the generated level's name.
   * @param {number} level @param {number|null} [forceLayout]
   * @returns {string}
   */
  static GetLevelName(level, forceLayout = null) {
    if (forceLayout != null) {
      return `UndergroundMine${level}:${forceLayout}`; // L4929-4932
    }
    return `UndergroundMine${level}`; // L4933
  }

  // ---------------------------------------------------------------------
  // Feature bookkeeping (canAdd / updateMineLevelData / chestConsumed / yearUpdate / checkForMapAlterations)
  // ---------------------------------------------------------------------

  /**
   * `canAdd(int typeOfFeature, int numberSoFar)` (L767-784, private): may this level still offer one more of
   * a feature, given how many are already placed? Reads the level's {@link MineInfo} from
   * `permanentMineChanges`; a level with no entry can always offer everything (L783).
   * @param {number} typeOfFeature one of the `MINE_FEATURE_*` ids
   * @param {number} numberSoFar
   * @returns {boolean}
   */
  canAdd(typeOfFeature, numberSoFar) {
    const changes = MineShaft.permanentMineChanges.get(this.mineLevel); // L769: TryGetValue
    if (changes) {
      switch (typeOfFeature) {
        case MINE_FEATURE_BARRELS:
          return changes.platformContainersLeft > numberSoFar; // L773-774
        case MINE_FEATURE_CHESTS:
          return changes.chestsLeft > numberSoFar; // L775-776
        case MINE_FEATURE_COAL_CART:
          return changes.coalCartsLeft > numberSoFar; // L777-778
        case MINE_FEATURE_ELEVATOR:
          return changes.elevator === 0; // L779-780
      }
    }
    return true; // L783: no entry, or an unhandled feature id
  }

  /**
   * `updateMineLevelData(int feature, int amount = 1)` (L786-811): add (or, with a negative `amount`, take
   * away) one feature's count on this level, creating the level's {@link MineInfo} on first use. The first
   * use of levels 5, 45 or 85 also sets `forceFirstTime` (L791-794).
   * @param {number} feature one of the `MINE_FEATURE_*` ids
   * @param {number} [amount=1]
   */
  updateMineLevelData(feature, amount = 1) {
    let changes = MineShaft.permanentMineChanges.get(this.mineLevel); // L788: TryGetValue
    if (!changes) {
      changes = new MineInfo(); // L790: `permanentMineChanges[mineLevel] = new MineInfo()`
      MineShaft.permanentMineChanges.set(this.mineLevel, changes);
      if (this.mineLevel === 5 || this.mineLevel === 45 || this.mineLevel === 85) {
        this.forceFirstTime = true; // L791-794
      }
    }
    switch (feature) {
      case MINE_FEATURE_BARRELS:
        changes.platformContainersLeft += amount; // L798-799
        break;
      case MINE_FEATURE_CHESTS:
        changes.chestsLeft += amount; // L801-802
        break;
      case MINE_FEATURE_COAL_CART:
        changes.coalCartsLeft += amount; // L804-805
        break;
      case MINE_FEATURE_ELEVATOR:
        changes.elevator += amount; // L807-808
        break;
    }
  }

  /**
   * `chestConsumed()` (L813-816): mark this level's chest as taken on the farmer. `chestConsumedMineLevels`
   * is a farmer field the session supplies (unported here); the write is kept.
   * @param {object|null} [who] the farmer — `Game1.player` in the source
   */
  chestConsumed(who) {
    const farmer = who ?? this.player; // L815: `Game1.player`
    if (farmer) {
      farmer.chestConsumedMineLevels = farmer.chestConsumedMineLevels ?? new Map();
      farmer.chestConsumedMineLevels.set(this.mineLevel, true); // L815: `[mineLevel] = true`
    }
  }

  /**
   * `yearUpdate()` (L750-765, static): the new-year reset of `permanentMineChanges`. Levels above 120 and
   * levels not divisible by 5 are dropped (L752); levels 5, 45 and 85 get their platform containers back to
   * 6 (L753-764).
   */
  static yearUpdate() {
    for (const key of [...MineShaft.permanentMineChanges.keys()]) {
      // L752: `RemoveWhere(p => p.Key > 120 || p.Key % 5 != 0)`
      if (key > BOTTOM_OF_MINE_LEVEL || key % 5 !== 0) {
        MineShaft.permanentMineChanges.delete(key);
      }
    }
    // L753-764: the three platform-container restorations.
    for (const level of [5, 45, 85]) {
      const change = MineShaft.permanentMineChanges.get(level);
      if (change) {
        change.platformContainersLeft = 6; // L755, L759, L763
      }
    }
  }

  /**
   * `checkForMapAlterations(int x, int y)` (L823-830): when a coal cart (tile 194) sits here and the level
   * can no longer offer one (`!canAdd(2, 0)`), open it — the cart tile becomes 195 and the tile above on the
   * Front layer becomes 179.
   * @param {number} x @param {number} y
   */
  checkForMapAlterations(x, y) {
    if (this.getTileIndexAt(x, y, 'Buildings', MINE_TILE_SHEET_ID) === MINE_TILES.COAL_CART && !this.canAdd(MINE_FEATURE_COAL_CART, 0)) {
      // L825: `getTileIndexAt(...) == 194 && !canAdd(2, 0)`
      this.setMapTile(x, y, MINE_TILES.COAL_CART_OPEN, 'Buildings', MINE_TILE_SHEET_ID); // L827
      this.setMapTile(x, y - 1, 179, 'Front', MINE_TILE_SHEET_ID); // L828: the Front-layer tile above
    }
  }

  // ---------------------------------------------------------------------
  // Ladders
  // ---------------------------------------------------------------------

  /**
   * `mustKillAllMonstersToAdvance()` (L1964-1971): can the player leave without clearing the level? A slime
   * or monster area always demands the kill; otherwise only the dinosaur area does. With no monsters ported
   * the area flags stay false, so this answers false on a normal level — but the gate is kept.
   * @returns {boolean}
   */
  mustKillAllMonstersToAdvance() {
    if (!this.isSlimeArea && !this.isMonsterArea) {
      return this.isDinoArea; // L1966-1969
    }
    return true; // L1970
  }

  /**
   * `shouldCreateLadderOnThisLevel()` (L1982-1989): may a ladder-down be placed here? Never on the bottom
   * level (120) and never on the quarry side branch (77377).
   * @returns {boolean}
   */
  shouldCreateLadderOnThisLevel() {
    if (this.mineLevel !== QUARRY_MINE_SHAFT) {
      return this.mineLevel !== BOTTOM_OF_MINE_LEVEL; // L1984-1987
    }
    return false; // L1988
  }

  /**
   * `createLadderAt(Vector2 p, string sound = "hoeHit")` (L1973-1980): ask for a ladder at `p`. The source
   * records the request in `createLadderAtEvent`, whose `OnValueAdded` handler calls `doCreateLadderAt`
   * (L428-430) — so the effect is synchronous. The sound is unported; the gate and the call are kept.
   * @param {{ x: number, y: number }} p
   * @param {string} [_sound="hoeHit"] the cue name — unported, kept as the argument the source passes
   */
  createLadderAt(p, _sound = 'hoeHit') {
    if (this.shouldCreateLadderOnThisLevel()) {
      // L1977: `playSound(sound)` — unported.
      this.doCreateLadderAt(p); // L1978 → L428-430: the event handler calls doCreateLadderAt
    }
  }

  /**
   * `doCreateLadderAt(Vector2 p)` (L1991-2032, private): paint the ladder-down tile (173) at `p`. The
   * `temporarySprites` flourish (L1996-2027) and the `TemporaryPassableTiles` add (L2028-2031) are unported
   * animation/player state; the tile write is the ported effect. `updateMap()` (L1994) is a no-op hook here.
   * @param {{ x: number, y: number }} p
   */
  doCreateLadderAt(p) {
    // L1993: `startSound` — the cue only, unported.
    // L1994: `updateMap()` — the map-reload hook, a no-op in this port.
    this.setMapTile(p.x | 0, p.y | 0, MINE_TILES.LADDER_DOWN, 'Buildings', MINE_TILE_SHEET_ID); // L1995
    // L1996-2027: the five `TemporaryAnimatedSprite`s — animation, unported.
    // L2028-2031: `Game1.player.TemporaryPassableTiles.Add(...)` — player state, unported.
  }

  /**
   * `recursiveTryToCreateLadderDown(Vector2 centerTile, string sound = "hoeHit", int maxIterations = 16)`
   * (L2034-2063): flood-fill outward from `centerTile` for a tile a ladder can stand on — unoccupied, on
   * clear solid ground, and a `Stone`-typed Back tile — and place one there. A breadth-first search capped
   * at `maxIterations` dequeues. Returns whether a ladder was placed.
   * @param {{ x: number, y: number }} centerTile
   * @param {string} [_sound="hoeHit"] the cue — unported, forwarded to `createLadderAt`
   * @param {number} [maxIterations=16]
   * @returns {boolean}
   */
  recursiveTryToCreateLadderDown(centerTile, _sound = 'hoeHit', maxIterations = 16) {
    let iterations = 0; // L2036
    const positionsToCheck = [centerTile]; // L2037-2038: a Queue — an array with shift/enqueue
    const closedList = []; // L2039
    for (; iterations < maxIterations; iterations++) {
      // L2040
      if (positionsToCheck.length <= 0) {
        break; // L2042-2045
      }
      const currentPoint = positionsToCheck.shift(); // L2046: Dequeue
      closedList.push(currentPoint); // L2047
      // L2048: unoccupied + clear solid ground + a `Type=Stone` Back tile.
      if (
        !this.IsTileOccupiedBy(currentPoint) &&
        this.isTileOnClearAndSolidGround(currentPoint) &&
        this.doesTileHaveProperty(currentPoint.x | 0, currentPoint.y | 0, 'Type', 'Back') === 'Stone'
      ) {
        this.createLadderAt(currentPoint); // L2050 (the sound default "hoeHit")
        return true; // L2051
      }
      // L2053-2060: enqueue the four orthogonal neighbours not already closed.
      for (const v of DIRECTIONS_TILE_VECTORS) {
        // L2054
        const next = { x: currentPoint.x + v.x, y: currentPoint.y + v.y }; // L2056: `currentPoint + v`
        if (!closedList.some((c) => c.x === next.x && c.y === next.y)) {
          // L2056: `!closedList.Contains(currentPoint + v)`
          positionsToCheck.push(next); // L2058: Enqueue
        }
      }
    }
    return false; // L2062
  }

  /**
   * `createLadderDown(int x, int y, bool forceShaft = false)` (L3625-3628): ask for a ladder (or, in the
   * desert, sometimes a shaft) at `(x, y)`. The source records the request in `createLadderDownEvent`, whose
   * handler calls `doCreateLadderDown` (L432) — synchronous. The shaft flag is `forceShaft`, or a 20% draw in
   * the desert area when the level does not demand a monster kill.
   * @param {number} x @param {number} y @param {boolean} [forceShaft=false]
   */
  createLadderDown(x, y, forceShaft = false) {
    const shaft =
      forceShaft ||
      (this.getMineArea() === DESERT_AREA &&
        !this.mustKillAllMonstersToAdvance() &&
        this.mineRandom.NextDouble() < 0.2); // L3627
    this.doCreateLadderDown({ x, y }, shaft); // L3627 → L432: the event handler calls doCreateLadderDown
  }

  /**
   * `doCreateLadderDown(Point point, bool shaft)` (L3630-3650, private): paint the tile — 174 for a shaft,
   * 173 for a ladder (and set `ladderHasSpawned`, L3643). The `TemporaryPassableTiles` add (L3646-3649) is
   * player state, unported. `updateMap()` (L3632) is a no-op hook here.
   * @param {{ x: number, y: number }} point @param {boolean} shaft
   */
  doCreateLadderDown(point, shaft) {
    // L3632: `updateMap()` — no-op hook.
    const x = point.x; // L3633
    const y = point.y; // L3634
    if (shaft) {
      this.setMapTile(x, y, MINE_TILES.SHAFT, 'Buildings', MINE_TILE_SHEET_ID); // L3637-3640: tile 174
    } else {
      this.ladderHasSpawned = true; // L3643
      this.setMapTile(x, y, MINE_TILES.LADDER_DOWN, 'Buildings', MINE_TILE_SHEET_ID); // L3641-3645: tile 173
    }
    // L3646-3649: `Game1.player.TemporaryPassableTiles.Add(...)` — player state, unported.
  }

  /**
   * The two `isTileOnClearAndSolidGround` overloads, in one method the way the source carries two:
   *
   *   - `isTileOnClearAndSolidGround(Vector2 v)` (L2665-2672): a Back tile with no Front and no
   *     Buildings tile on top, and not the special index 77. The `recursiveTryToCreateLadderDown`
   *     (L2048) and `isTileClearForMineObjects` (L2641) call sites use this form.
   *   - `isTileOnClearAndSolidGround(int x, int y)` (L2674-2681): the same test **minus the Buildings
   *     check** (L2676) — the spawn loop's `(j, k)` sites call this one (L1598, L1651).
   *
   * @param {{ x: number, y: number }|number} v the tile (vector form), or the x when called as `(x, y)`
   * @param {number} [y] the y, when called as `(x, y)`; omitted selects the vector overload
   * @returns {boolean}
   */
  isTileOnClearAndSolidGround(v, y) {
    if (y !== undefined) {
      // L2674-2681: the `(int x, int y)` overload — no Buildings test (L2676).
      const x = v | 0;
      const tileY = y | 0;
      if (this.hasTileAt(x, tileY, 'Back') && !this.hasTileAt(x, tileY, 'Front')) {
        // L2676
        return this.getTileIndexAt(x, tileY, 'Back', MINE_TILE_SHEET_ID) !== 77; // L2678
      }
      return false; // L2680
    }
    // L2665-2672: the Vector2 overload — Buildings on top disqualifies (L2667).
    const x = v.x | 0;
    const tileY = v.y | 0;
    if (this.hasTileAt(x, tileY, 'Back') && !this.hasTileAt(x, tileY, 'Front') && !this.hasTileAt(x, tileY, 'Buildings')) {
      // L2667
      return this.getTileIndexAt(x, tileY, 'Back', MINE_TILE_SHEET_ID) !== 77; // L2669
    }
    return false; // L2671
  }

  /**
   * `isTileClearForMineObjects(Vector2 v)` (L2618-2654): may a mine object (a ladder, a chest, a coal cart)
   * stand here? Not on the ladder or elevator tile, placeable, unoccupied by characters or flooring/terrain
   * features, a `Stone` Back tile, clear solid ground, no object already there, and not the Calico statue
   * spot. The Calico check (L2649) is a cited no-op — no Calico is ported.
   *
   * The two source overloads live in one method: `(Vector2 v)` is the full test below; `(int x, int y)`
   * (L2683-2686) delegates to it — the spawn loop's `(j + 1, k)` sites (L1588, L1600, L1656) call the
   * int form.
   * @param {{ x: number, y: number }|number} v the tile (vector form), or the x when called as `(x, y)`
   * @param {number} [y] the y, when called as `(x, y)`; omitted selects the vector overload
   * @returns {boolean}
   */
  isTileClearForMineObjects(v, y) {
    if (y !== undefined) {
      return this.isTileClearForMineObjects({ x: v | 0, y: y | 0 }); // L2685: the int overload delegates
    }
    if (sameTile(v, this.tileBeneathLadder) || sameTile(v, this.tileBeneathElevator)) {
      return false; // L2620-2623
    }
    if (!this.CanItemBePlacedHere(v, false, COLLISION_MASK.ALL, COLLISION_MASK.NONE)) {
      // L2624: `CanItemBePlacedHere(v, itemIsPassable: false, CollisionMask.All, CollisionMask.None)` —
      // the masks are the source's own, not the base defaults.
      return false; // L2626
    }
    if (this.IsTileOccupiedBy(v, COLLISION_MASK.CHARACTERS)) {
      return false; // L2628-2631
    }
    if (this.IsTileOccupiedBy(v, COLLISION_MASK.FLOORING | COLLISION_MASK.TERRAIN_FEATURES)) {
      return false; // L2632-2635
    }
    const type = this.doesTileHaveProperty(v.x | 0, v.y | 0, 'Type', 'Back'); // L2636
    if (type == null || type !== 'Stone') {
      return false; // L2637-2640
    }
    if (!this.isTileOnClearAndSolidGround(v)) {
      return false; // L2641-2644
    }
    if (this.objects.has(tileKey(v.x, v.y))) {
      return false; // L2645-2648: `objects.ContainsKey(v)`
    }
    // L2649-2652: the Calico statue spot — no Calico ported, so this never matches; cited no-op.
    return true; // L2653
  }

  /**
   * `findLadder()` (L832-912): locate this level's ladder-down (tile 115) and elevator-up (tile 112) on the
   * Buildings layer, recording the tile beneath each. The light-source and light-glow arms (L850-855,
   * L864-892, L894-897) are lighting, unported; the white-lighting early return (L864-867) and the
   * shaft-fall random landing (L900-911) are kept.
   */
  findLadder() {
    let found = 0; // L834
    this.tileBeneathElevator = { x: 0, y: 0 }; // L835: `Vector2.Zero`
    const lookForWater = this.mineLevel % 20 === 0; // L836
    // L837: `lightGlows.Clear()` — lighting, unported.
    const layerWidth = this.map?.layerWidth ?? 0; // L838-841: `map.RequireLayer("Buildings")`'s extent
    const layerHeight = this.map?.layerHeight ?? 0;
    for (let y = 0; y < layerHeight; y++) {
      // L839
      for (let x = 0; x < layerWidth; x++) {
        // L841
        const tileIndex = this.getTileIndexAt(x, y, 'Buildings', MINE_TILE_SHEET_ID); // L843
        if (tileIndex !== -1) {
          // L844
          if (tileIndex === MINE_TILES.LADDER_UP_EXIT) {
            // L848-858: case 115 — the ladder-down.
            this.tileBeneathLadder = { x, y: y + 1 }; // L851: `new Vector2(x, y + 1)`
            // L850, L852-855: the four light sources — lighting, unported.
            found++; // L856
          } else if (tileIndex === MINE_TILES.ELEVATOR_UP) {
            // L859-862: case 112 — the elevator up.
            this.tileBeneathElevator = { x, y: y + 1 }; // L860
            found++; // L861
          }
          // L864-867: with white lighting, two found and no water search, stop early.
          if (isWhite(this.lighting) && found === 2 && !lookForWater) {
            return; // L866
          }
          // L868-892: the light-glow block for the non-white-lighting tiles — lighting, unported.
        }
        // L894-897: the lava light on water tiles — lighting, unported.
      }
    }
    if (this.isFallingDownShaft) {
      // L900-910: the shaft fall lands the player on a random clear tile. L905-906 read `map.Layers[0]`
      // directly, so a missing map would throw there in the source; the port skips the landing rather than
      // redraw onto a map with no tiles to land on (which would never terminate the loop).
      if (this.map) {
        let p = { x: 0, y: 0 }; // L902: `Vector2 p = default`
        // L903-907: the source's `while (!isTileClearForMineObjects(p))` redraw loop is **uncapped** — on a
        // map with no clear tile it would spin forever. This port keeps the redraw but bounds it: the loop
        // draws from a finite tile space, so a generous retry ceiling guarantees termination on any map
        // that has at least one clear tile (the realistic case) and gives up cleanly on a fully-blocked one
        // instead of hanging the frame. `LADDER_SEARCH_MAX_RETRIES` is far above any real mine's tile count.
        let retries = 0;
        while (!this.isTileClearForMineObjects(p) && retries < MineShaft.LADDER_SEARCH_MAX_RETRIES) {
          // L903
          p = {
            x: this.game1Random.NextMin(1, layerWidth), // L905: `Game1.random.Next(1, map.Layers[0].LayerWidth)`
            y: this.game1Random.NextMin(1, layerHeight), // L906: `Game1.random.Next(1, map.Layers[0].LayerHeight)`
          };
          retries++;
        }
        this.tileBeneathLadder = p; // L908
        // L909: `Game1.player.showFrame(5)` — the fall frame, unported.
      }
    }
    this.isFallingDownShaft = false; // L911
  }

  // ---------------------------------------------------------------------
  // The elevator flag
  // ---------------------------------------------------------------------

  /**
   * `setElevatorLit()` (L536-544, private): light the elevator tile when a spot is set. Paints tile 48 at
   * `ElevatorLightSpot` (L540) and clears `elevatorShouldDing` (L542). The `LightSource` add (L541) is
   * lighting, unported.
   */
  setElevatorLit() {
    if (this.ElevatorLightSpot.x !== -1 && this.ElevatorLightSpot.y !== -1) {
      // L538
      this.setMapTile(this.ElevatorLightSpot.x, this.ElevatorLightSpot.y, MINE_TILES.ELEVATOR_LIT, 'Buildings', MINE_TILE_SHEET_ID); // L540
      // L541: `Game1.currentLightSources.Add(...)` — lighting, unported.
      this.elevatorShouldDing = false; // L542
    }
  }

  /**
   * `mineEntrancePosition(Farmer who)` (L634-641): where the player is warped on arrival at this level — under
   * the ladder, unless they rode the elevator AND the elevator spot was set (L636), in which case under the
   * elevator (L640). `Vector2.Zero` (L636) is the sentinel `{x: 0, y: 0}` both tiles start at; `who` is
   * duck-typed — the caller's farmer supplies `ridingMineElevator`.
   * @param {object} who the farmer — `Game1.player` in the source
   * @returns {{x: number, y: number}} the warp tile
   */
  mineEntrancePosition(who) {
    if (!who.ridingMineElevator || (this.tileBeneathElevator.x === 0 && this.tileBeneathElevator.y === 0)) {
      // L636: `!who.ridingMineElevator || tileBeneathElevator.Equals(Vector2.Zero)`
      return this.tileBeneathLadder; // L638
    }
    return this.tileBeneathElevator; // L640
  }

  // ---------------------------------------------------------------------
  // The shaft fall
  // ---------------------------------------------------------------------

  /**
   * `enterMineShaft()` (L3022-3050): the player takes a shaft and falls. The fall is 3-8 levels
   * (`random.Next(3, 9)`, max exclusive), doubled-minus-one on a 10% roll (L3028-3031), clamped so the fall
   * ends at level 220 (L3032-3035). The player takes `levelsDown * 3` damage, floored at 1 health
   * (L3037). The sounds (L3024-3025), the fade (L3039), the player's jump/invincibility (L3040-3045) and
   * the desert-festival calico arm (L3046-3049) are unported; the fall maths, the damage and the
   * `isFallingDownShaft` flag are kept.
   * @param {object|null} [who] the farmer — `Game1.player` in the source; the inherited `player` stand-in
   */
  enterMineShaft(who) {
    const player = who ?? this.player; // L3037: `Game1.player`
    // L3024-3025: `DelayedAction.playSoundAfterDelay(...)` — sounds, unported.
    const random = createRandomFromSeeds(
      this.mineLevel,
      this.uniqueIdForThisGame, // L3026: `Game1.uniqueIDForThisGame`
      this.totalDays, // L3026: `Game1.Date.TotalDays`
    );
    let levelsDown = random.NextMin(3, 9); // L3027: `random.Next(3, 9)` — [3, 8]
    if (random.NextDouble() < 0.1) {
      levelsDown = levelsDown * 2 - 1; // L3028-3031: the 10% deep fall
    }
    if (this.mineLevel < 220 && this.mineLevel + levelsDown > 220) {
      levelsDown = 220 - this.mineLevel; // L3032-3035: clamp to level 220
    }
    this.lastLevelsDownFallen = levelsDown; // L3036
    if (player) {
      player.health = Math.max(1, player.health - levelsDown * 3); // L3037
    }
    this.isFallingDownShaft = true; // L3038
    // L3039: `Game1.globalFadeToBlack(afterFall, 0.045f)` — the fade, unported; `afterFall` is the callback.
    // L3040-3045: `CanMove`/`jump`/invincibility — player state, unported.
    // L3046-3049: the desert-festival calico rating — festival, unported; cited no-op.
  }

  /**
   * `afterFall()` (L3052-3060, private): the shaft fall's landing. The dialogue and message pause (L3054-
   * L3055) are unported menus; the level transition (`Game1.enterMine(mineLevel + lastLevelsDownFallen)`,
   * L3056) is the session's, so the port records the destination and lets the session move the player. The facing
   * and fall frame (L3058-3059) are player state, unported.
   * @returns {number} the level the player lands on — `mineLevel + lastLevelsDownFallen` (L3056)
   */
  afterFall() {
    // L3054: `Game1.drawObjectDialogue(...)` — dialogue, unported.
    // L3055: `Game1.messagePause = true` — menu pause, unported.
    const destination = this.mineLevel + this.lastLevelsDownFallen; // L3056: `Game1.enterMine(mineLevel + lastLevelsDownFallen)`
    // L3057: `Game1.fadeToBlackAlpha = 1f` — fade, unported.
    // L3058-3059: `faceDirection(2)` / `showFrame(5)` — player state, unported.
    return destination; // the level `Game1.enterMine` would have been called with
  }

  // ---------------------------------------------------------------------
  // The tile arms of checkAction
  // ---------------------------------------------------------------------

  /**
   * `checkAction(Location tileLocation, Rectangle viewport, Farmer who)` (L3068-3139): what happens when the
   * player interacts with a mine tile. The switch is reduced to the state each arm sets — the menus
   * (`MineElevatorMenu`, L3084), the question dialogues (L3095, L3109, L3133) and the object dialogue
   * (L3125, L3129) are unported, and the radial debris (L3117) is unported too. Each arm that returns `true`
   * consumed the interaction; the rest fall through to the base class's `checkAction` (L3138). The
   * shell seam {@link MineShaft#pendingAction} records what the consuming arm would have driven next —
   * cleared at the top of every call, so a consumed arm always leaves its kind behind.
   *
   * @param {{ x: number, y: number }} tileLocation the tile interacted with
   * @param {object|null} [who] the farmer — `Game1.player`/`who` in the source
   * @returns {boolean} true when an arm consumed the interaction
   */
  checkAction(tileLocation, who = null) {
    this.pendingAction = null; // shell seam: cleared at the top of every call (see the field's docblock)
    const player = who ?? this.player; // L3070: `who.IsLocalPlayer` — the local-player gate, always true here
    const index = this.getTileIndexAt(tileLocation.x, tileLocation.y, 'Buildings', MINE_TILE_SHEET_ID); // L3072
    switch (index) {
      case 284: {
        // L3074-3080: the Calico statue — skull caves only.
        if (this.mineLevel > BOTTOM_OF_MINE_LEVEL && this.mineLevel !== QUARRY_MINE_SHAFT) {
          this.recentlyActivatedCalicoStatue = { x: tileLocation.x, y: tileLocation.y }; // L3077
          return true; // L3078
        }
        break; // L3080
      }
      case MINE_TILES.ELEVATOR_UP: {
        // L3081-3087: the elevator — opens the elevator menu up to level 120.
        if (this.mineLevel <= BOTTOM_OF_MINE_LEVEL) {
          // L3084: `Game1.activeClickableMenu = new MineElevatorMenu()` — menu, unported; the arm consumed it.
          this.pendingAction = { kind: 'elevator' }; // shell seam: the shell would open the menu (Step 6)
          return true; // L3085
        }
        break; // L3087
      }
      case MINE_TILES.LADDER_UP_EXIT: {
        // L3088-3097: the ladder-up exit — the "Leave / Do nothing" dialogue.
        // L3090-3095: the question dialogue — unported; the arm consumed it (the shell would offer the exit).
        // Naming trap, cited at the constant (L126): 115 is the ladder **up** — the way out of the mine.
        this.pendingAction = { kind: 'exit' }; // shell seam: the shell would offer the exit confirmation
        return true; // L3096
      }
      case MINE_TILES.LADDER_DOWN: {
        // L3098-3101: the ladder-down — go down one level.
        this.pendingLevelChange = this.mineLevel + 1; // L3099: `Game1.enterMine(mineLevel + 1)` — the shell moves the player
        this.pendingAction = { kind: 'ladderDown', targetLevel: this.mineLevel + 1 }; // shell seam: the source enters the next level inline (L3099)
        // L3100: `playSound("stairsdown")` — sound, unported.
        return true; // L3101
      }
      case MINE_TILES.SHAFT: {
        // L3102-3111: the shaft — the "Jump / Do nothing" dialogue.
        // L3104-3109: the question dialogue — unported; the arm consumed it (the shell would offer the jump).
        this.pendingAction = { kind: 'shaft' }; // shell seam: the shell would offer the fall confirmation
        return true; // L3110
      }
      case MINE_TILES.COAL_CART: {
        // L3112-3119: the coal cart — open it.
        // L3113-3114: `playSound("openBox")` / `playSound("Ship")` — sounds, unported.
        this.setMapTile(tileLocation.x, tileLocation.y, MINE_TILES.COAL_CART + 1, 'Buildings', MINE_TILE_SHEET_ID); // L3115: `TileIndex++` (194 → 195)
        this.setMapTile(tileLocation.x, tileLocation.y - 1, 180, 'Front', MINE_TILE_SHEET_ID); // L3116: Front tile `TileIndex++` (179 → 180)
        // L3117: `Game1.createRadialDebris(...)` — debris, unported.
        this.updateMineLevelData(MINE_FEATURE_COAL_CART, -1); // L3118: `updateMineLevelData(2, -1)`
        this.pendingAction = { kind: 'coalCart' }; // shell seam: the cart opened — the shell may render the debris L3117 would have drawn
        return true; // L3119
      }
      case 315:
      case 316:
      case 317: {
        // L3120-3135: the shrine of challenge — the team special-order rules and dialogues, all unported.
        break; // L3135: the arm falls through to the base's checkAction
      }
    }
    return super.checkAction(tileLocation, who); // L3138: `base.checkAction(...)`
  }

  /**
   * The `location is MineShaft` arm of `MineShaft.IsGeneratedLevel(location)` (L4958-4969): `true` for
   * this class. {@link GameLocation#onStoneDestroyed} (GameLocation.cs L14860) gates its route to
   * {@link MineShaft#checkStoneForItems} on the nominal virtual, so the type test becomes an override
   * (Rules 4/7) — no `instanceof`, same answer.
   * @returns {boolean} `true` — every `MineShaft` is a generated mine level
   */
  isGeneratedMineLevel() {
    return true; // L4960: `location is MineShaft` → true for this class
  }

  // ---------------------------------------------------------------------
  // checkStoneForItems — the ladder branch and the mine's generic drops
  // ---------------------------------------------------------------------

  /**
   * `checkStoneForItems(string stoneId, int x, int y, Farmer who)` (L3652-3749): a stone was broken on
   * this level. The ladder branch (L3654-3675) and the `breakStone` gate (L3676-3679) come first —
   * when `breakStone` answers `true` (the stone's id matched its own drop table, GameLocation.cs
   * L14889-15130) the method stops and the mine's generic drops below never run. What follows is that
   * generic table, for every stone `breakStone` did not recognise:
   *
   *   - the gem node `"44"` (L3680-3707): a gem id drawn from `r.Next(59, 70)` and made even, then
   *     rerolled toward the area-appropriate gems while no farmer has reached the mine bottom, then a
   *     single gem debris and an early return;
   *   - the geode roll (L3708-3723): 2.2% × (1 + chance modifier) × the excavator and dwarf-statue
   *     multipliers — a geode stack whose id shifts with the area (535/536/537, or 749 in the desert),
   *     doubled on a coin flip for profession 19 (Gem Specialist);
   *   - the iridium roll (L3724-3732): never below level 20; 0.5% × the same modifiers above it,
   *     again doubled for profession 19;
   *   - the ore/coal roll (L3733-3748): 5% × (1 + chance modifier) × `oreModifier` — coal first
   *     (25% × burrower multiplier + statue bonus), then the ore from {@link MineShaft#getOreIdForLevel};
   *     on a miss, a coin flip drops plain stone debris (`Game1.createDebris(14, …)`, L3747).
   *
   * The ladder-down chance (L3663) grows as stones run out, with luck and mining level folded in; a level
   * with no monsters gets a flat bonus (L3664-3667), and the dwarf-statue buff multiplies it (L3668-3671).
   * The ladder is placed only when none has spawned, the level does not demand a monster kill, the chance
   * rolls (or the last stone broke), and the level allows a ladder (L3672).
   *
   * The source answers `void`; this port answers the `breakStone` gate's boolean (L3676-3679) so the
   * tests can pin "the stone broke" without spying. Unported boundaries: the `timesReachedMineBottom`
   * loop (L3684-3692) iterates `Game1.getAllFarmers()` — single-player, it reads the passed farmer's
   * duck-typed field; the `OtherPreciousGemsFound` stat (L3705) and the coal broadcast sprite
   * (L3740) are skipped; `who?.gainExperience` (L3722, L3731, L3743) is a duck-typed optional.
   *
   * @param {string} stoneId the broken stone's id
   * @param {number} x @param {number} y the tile
   * @param {object|null} [who=null] the farmer — `Game1.player` in the source
   * @returns {boolean} whether the stone broke (the `breakStone` answer, L3676-3679)
   */
  checkStoneForItems(stoneId, x, y, who = null) {
    // L3654-3657: the farmer reads — `who` is duck-typed; the caller's farmer supplies what it has.
    const farmerLuckLevel = who?.luckLevel ?? who?.LuckLevel ?? 0; // L3655: `who?.LuckLevel ?? 0`
    const dailyLuck = who?.dailyLuck ?? who?.DailyLuck ?? 0; // L3656: `who?.DailyLuck ?? 0.0`
    const farmerMiningLevel = who?.miningLevel ?? who?.MiningLevel ?? 0; // L3657: `who?.MiningLevel ?? 0`
    const chanceModifier = dailyLuck / 2.0 + farmerMiningLevel * 0.005 + farmerLuckLevel * 0.001; // L3658
    const r = this.daySaveRandom(x * 1000, y, this.mineLevel); // L3659: `Utility.CreateDaySaveRandom(x * 1000, y, mineLevel)`
    r.NextDouble(); // L3660: a discarded draw — the source advances the RNG before the ladder roll; kept.
    const oreModifier = stoneId === '40' || stoneId === '42' ? 1.2 : 0.8; // L3661: the copper/iron nodes ore richer
    this.stonesLeftOnThisLevel--; // L3662
    let chanceForLadderDown =
      0.02 + 1.0 / Math.max(1, this.stonesLeftOnThisLevel) + farmerLuckLevel / 100.0 + (this.player?.dailyLuck ?? this.player?.DailyLuck ?? 0) / 5.0; // L3663
    if (this.EnemyCount === 0) {
      chanceForLadderDown += 0.04; // L3664-3667: a clear level is more likely to drop a ladder
    }
    if (who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_1')) {
      chanceForLadderDown *= 1.25; // L3668-3671: the dwarf-statue buff
    }
    if (
      !this.ladderHasSpawned &&
      !this.mustKillAllMonstersToAdvance() &&
      (this.stonesLeftOnThisLevel === 0 || r.NextDouble() < chanceForLadderDown) &&
      this.shouldCreateLadderOnThisLevel()
    ) {
      // L3672-3675: the ladder gate.
      this.createLadderDown(x, y); // L3674
    }
    if (this.breakStone(stoneId, x, y, who, r)) {
      return true; // L3676-3679: the stone broke — stop.
    }
    if (stoneId === '44') {
      // L3680-3707: the gem node. `r.Next(59, 70)` is [59, 70) → 59…69; `whichGem += whichGem % 2`
      // makes it even (59→60 … 69→70), so the draw lands on {60, 62, 64, 66, 68, 70}.
      let whichGem = r.NextMin(59, 70); // L3682
      whichGem += whichGem % 2; // L3683
      // L3684-3692: `Game1.getAllFarmers()` — multiplayer; single-player, the passed farmer is the read.
      const reachedBottom = who != null && (who.timesReachedMineBottom ?? 0) > 0; // L3687: `allFarmer.timesReachedMineBottom > 0`
      if (!reachedBottom) {
        if (this.mineLevel < 40 && whichGem !== 66 && whichGem !== 68) {
          whichGem = r.Choose(66, 68); // L3697: the upper area only knows amethyst and topaz
        } else if (this.mineLevel < 80 && (whichGem === 64 || whichGem === 60)) {
          whichGem = r.Choose(66, 70, 68, 62); // L3701: ruby (64) and emerald (60) stay out below level 80 — reroll amethyst/sapphire/topaz/aquamarine
        }
      }
      this.spawnObjectDebris('(O)' + whichGem, x, y, who, 1); // L3704: `Game1.createObjectDebris`
      // L3705: `Game1.stats.OtherPreciousGemsFound++` — the stat is unported (boundary).
      return false; // L3706: the gem arm always ends the method (the source is `void`)
    }
    const excavatorMultiplier = who == null || !(Array.isArray(who.professions) && who.professions.includes(22)) ? 1 : 2; // L3708: profession 22 (Excavator)
    const dwarfStatueMultiplier = who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_4') ? 1.25 : 1.0; // L3709
    if (r.NextDouble() < 0.022 * (1.0 + chanceModifier) * excavatorMultiplier * dwarfStatueMultiplier) {
      // L3710-3723: the geode roll — the stack's id shifts with the area.
      let id = '(O)' + (535 + (this.getMineArea() === 40 ? 1 : this.getMineArea() === 80 ? 2 : 0)); // L3712: 535/536/537
      if (this.getMineArea() === 121) {
        id = '(O)749'; // L3713-3716: the desert area drops a single (O)749 instead of the area geode
      }
      if (who != null && Array.isArray(who.professions) && who.professions.includes(19) && r.NextBool()) {
        this.spawnObjectDebris(id, x, y, who, 1); // L3717-3720: profession 19 doubles the drop on a coin flip
      }
      this.spawnObjectDebris(id, x, y, who, 1); // L3721
      who?.gainExperience?.(5, 20 * this.getMineArea()); // L3722: `who?.gainExperience(5, 20 * getMineArea())`
    }
    if (this.mineLevel > 20 && r.NextDouble() < 0.005 * (1.0 + chanceModifier) * excavatorMultiplier * dwarfStatueMultiplier) {
      // L3724-3732: the rare `(O)749` roll — the same id the desert geode uses (L3713-3716), never
      // below level 20. The catalog's "Mixed Seeds" name is the demo's choice (itemCatalog.js L80).
      if (who != null && Array.isArray(who.professions) && who.professions.includes(19) && r.NextBool()) {
        this.spawnObjectDebris('(O)749', x, y, who, 1); // L3726-3729: profession 19 doubles it
      }
      this.spawnObjectDebris('(O)749', x, y, who, 1); // L3730
      who?.gainExperience?.(5, 40 * this.getMineArea()); // L3731
    }
    if (r.NextDouble() < 0.05 * (1.0 + chanceModifier) * oreModifier) {
      // L3733-3744: the ore/coal roll.
      const burrowerMultiplier = who == null || !(Array.isArray(who.professions) && who.professions.includes(21)) ? 1 : 2; // L3735: profession 21 (Miner)
      const addedCoalChance = who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_2') ? 0.1 : 0.0; // L3736
      if (r.NextDouble() < 0.25 * burrowerMultiplier + addedCoalChance) {
        this.spawnObjectDebris('(O)382', x, y, who, 1); // L3739: coal
        // L3740: the white broadcast sprite — rendering, unported.
      }
      this.spawnObjectDebris(this.getOreIdForLevel(this.mineLevel, r), x, y, who, 1); // L3742: the area's ore
      who?.gainExperience?.(3, 5); // L3743
    } else if (r.NextBool()) {
      this.spawnResourceDebris(14, x, y, who, 1); // L3747: `Game1.createDebris(14, x, y, 1, this)` — plain stone debris
    }
    return false; // the stone did not break (L3676 answered false); the generic drops ran above
  }

  /**
   * `getOreIdForLevel(int mineLevel, Random r)` (L3751-3806): which ore a level's ore roll yields.
   * The quarry branch (L3753-3756: area 77377) always answers iron; below 40 it is copper, with a 10%
   * iron twist from level 20; below 80 gold appears from level 60 at 10% and the 75/25 copper-iron
   * split takes the rest; below 120 the same 75/25 split nests inside the gold arm; at the bottom the
   * iridium roll (L3793-3796: 1% + (level − 120)/2000) sits above the same split. The
   * DesertFestival/`CalicoEgg` arm (L3789-3792) is unported — `Utility.GetDayOfPassiveFestival` and
   * `Game1.player.team.calicoEggSkullCavernRating` are not ported, and the festival is never active
   * here, so the source's own short-circuit would skip the arm's `NextDouble()` too (boundary).
   * @param {number} mineLevel the level the ore is drawn for
   * @param {object} r the day-save RNG (L3751: the same `r` `checkStoneForItems` built)
   * @returns {string} the qualified ore id
   */
  getOreIdForLevel(mineLevel, r) {
    if (this.getMineArea(mineLevel) === QUARRY_MINE_SHAFT) {
      return '(O)380'; // L3753-3756: the quarry is iron-only
    }
    if (mineLevel < 40) {
      if (mineLevel >= 20 && r.NextDouble() < 0.1) {
        return '(O)380'; // L3759-3762: a 10% iron twist from level 20
      }
      return '(O)378'; // L3763: copper
    }
    if (mineLevel < 80) {
      if (mineLevel >= 60 && r.NextDouble() < 0.1) {
        return '(O)384'; // L3767-3770: gold from level 60, 10%
      }
      if (!(r.NextDouble() < 0.75)) {
        return '(O)378'; // L3771-3774: the 25% copper arm
      }
      return '(O)380'; // L3775: iron
    }
    if (mineLevel < 120) {
      if (!(r.NextDouble() < 0.75)) {
        if (!(r.NextDouble() < 0.75)) {
          return '(O)378'; // L3781-3784: the nested 25% copper arm
        }
        return '(O)380'; // L3785: iron
      }
      return '(O)384'; // L3787: gold
    }
    // L3789-3792: the DesertFestival CalicoEgg arm — `GetDayOfPassiveFestival` and the team's
    // `calicoEggSkullCavernRating` are unported; the festival is never active here, so the source's
    // short-circuit skips the arm (and its `NextDouble()`) exactly as this skip does (boundary).
    if (r.NextDouble() < 0.01 + (mineLevel - 120) / 2000.0) {
      return '(O)386'; // L3793-3796: iridium, 1% + (level − 120)/2000
    }
    if (!(r.NextDouble() < 0.75)) {
      if (!(r.NextDouble() < 0.75)) {
        return '(O)378'; // L3799-3802: the nested 25% copper arm
      }
      return '(O)380'; // L3803: iron
    }
    return '(O)384'; // L3805: gold
  }

  // ---------------------------------------------------------------------
  // Monster spawning — the `populateLevel` family (Phase 13)
  // ---------------------------------------------------------------------

  /**
   * `adjustLevelChances(ref double stoneChance, ref double monsterChance, ref double itemChance,
   * ref double gemStoneChance)` (L1231-1303, private): the level's spawn chances, adjusted by the
   * level number, the area flags and the difficulty.
   *
   * **Seam — a deviation, not a quirk:** the C# carries four `ref double`s; JS has no by-ref scalars,
   * so the port takes one bag object and mutates it in place. The four keys are the source's own names.
   *
   * Ported arms, in source order: level 1 zeroes monster/item/gem (L1233-1238); a `% 5` non-desert
   * level zeroes item/gem, and `% 10` zeroes monster (L1239-1247); `mustKillAllMonstersToAdvance`
   * sets the clear-level chances, the dino `itemChance *= 4` included (L1248-1258); the difficulty
   * bump (L1259); the unconditional `gemStoneChance /= 2.0` (L1273); the frost difficulty damp
   * (L1281-1284).
   *
   * Unported: the buff-23/24 arms (L1260-1272 — no buffs ported; `AnyOnlineFarmerHasBuff`
   * (L1305-1319) is out), the quarry/77377 arm (L1274-1280 — the quarry is out of scope;
   * `isQuarryArea` stays false and level 77377 is never generated here), and the desert-festival
   * tail (L1285-1302 — the festival is never active, so the source's `return` at L1287 fires exactly
   * as this port's skip does).
   *
   * @param {{ stoneChance: number, monsterChance: number, itemChance: number, gemStoneChance: number }} chances
   * @returns {object} the same bag, mutated
   */
  adjustLevelChances(chances) {
    if (this.mineLevel === 1) {
      chances.monsterChance = 0.0; // L1235
      chances.itemChance = 0.0; // L1236
      chances.gemStoneChance = 0.0; // L1237
    } else if (this.mineLevel % 5 === 0 && this.getMineArea() !== 121) {
      // L1239-1247: the `% 5` rest/elevator floors carry no items or gems; `% 10` carries no monsters.
      chances.itemChance = 0.0; // L1241
      chances.gemStoneChance = 0.0; // L1242
      if (this.mineLevel % 10 === 0) {
        chances.monsterChance = 0.0; // L1245
      }
    }
    if (this.mustKillAllMonstersToAdvance()) {
      // L1248-1258: a kill-gated level spawns few monsters, no stones, and rare items.
      chances.monsterChance = 0.025; // L1250
      chances.itemChance = 0.001; // L1251
      chances.stoneChance = 0.0; // L1252
      chances.gemStoneChance = 0.0; // L1253
      if (this.isDinoArea) {
        chances.itemChance *= 4.0; // L1256
      }
    }
    chances.monsterChance += 0.02 * this.GetAdditionalDifficulty(); // L1259
    // L1260-1272: the buff-23/24 arms — no buffs ported (boundary).
    chances.gemStoneChance /= 2.0; // L1273
    // L1274-1280: the quarry/77377 arm — out of scope (boundary).
    if (this.GetAdditionalDifficulty() > 0 && this.getMineArea() === 40) {
      chances.monsterChance *= 0.6600000262260437; // L1283: the frost difficulty damp
    }
    // L1285-1302: the desert-festival tail — the festival is never active here (boundary).
    return chances;
  }

  /**
   * `isForcedChestLevel(int level)` (L2296-2303, private): the forced treasure-chest levels — 220,
   * 320 and 420. {@link MineShaft#populateLevel}'s tile-loop gate reads it (L1404).
   * @param {number} level
   * @returns {boolean}
   */
  isForcedChestLevel(level) {
    if (level !== 220 && level !== 320) {
      return level === 420; // L2300
    }
    return true; // L2302
  }

  /**
   * `getDistanceFromStart(int xTile, int yTile)` (L4064-4072): the tile's distance from the level's
   * start — the ladder-down tile, or the elevator tile when one exists (L4067: `!= Vector2.Zero`,
   * i.e. not `(0, 0)`). The spawn gates read it (`> 5f`, L1456/L1651) and the monster arms read it
   * (`>= 10f`/`> 10f`/`> 9f`, L4102/L4153/L4165).
   * @param {number} xTile @param {number} yTile
   * @returns {number}
   */
  getDistanceFromStart(xTile, yTile) {
    let dist = distance(xTile, this.tileBeneathLadder.x, yTile, this.tileBeneathLadder.y); // L4066: Utility.cs L1858-1861
    if (this.tileBeneathElevator.x !== 0 || this.tileBeneathElevator.y !== 0) {
      // L4067: `tileBeneathElevator != Vector2.Zero`
      dist = Math.min(dist, distance(xTile, this.tileBeneathElevator.x, yTile, this.tileBeneathElevator.y)); // L4069
    }
    return dist; // L4071
  }

  /**
   * `getMonsterForThisLevel(int level, int xTile, int yTile)` (L4074-4330), **reduced to the
   * GreenSlime arms** — the demo ports one monster type (Phase 13). The position is pixel coords
   * (L4076: `new Vector2(xTile, yTile) * 64f`), and the RNG order of the kept arms is verbatim:
   *
   *   - the slime-area head (L4078-4091): with no added difficulty, the BigSlime roll (L4082,
   *     `< 0.2`) is **kept for RNG order** — BigSlime is unported, so the roll lands and the arm
   *     returns a GreenSlime either way (GreenSlime.cs L88-96); with difficulty, `mineLevel < 20`
   *     still answers a GreenSlime (L4088-4091).
   *   - the area-0/10 arm (L4125-4187): the `level < 15` branch keeps the Diggable gate (L4133 —
   *     no RNG; the demo's templates paint no Diggable tiles, so it answers null exactly as the
   *     source's does) and returns the GreenSlime (L4141). The Bug roll (L4127), the RockCrab roll
   *     (L4137) and every later branch (L4143-4186: Duggy/RockCrab/Fly/Grub/BlueSquid/RockGolem/
   *     Bat/Ghost) stay unported — their rolls are not consumed, a documented RNG divergence (Q-133).
   *   - the area-40/80/121 arms (L4188-4330) are unported: every type they name is unported, so a
   *     level outside 1-14 (or a slime area) spawns nothing here.
   *
   * `BuffMonsterIfNecessary` (the spawn loop's wrapper, L1496/L1655) is unported — no buffs.
   * @param {number} level the mine level (the callers pass `mineLevel`, L1496/L1655)
   * @param {number} xTile @param {number} yTile
   * @returns {object|null} a GreenSlime, or null when no ported arm matches
   */
  getMonsterForThisLevel(level, xTile, yTile) {
    const position = { x: xTile * SOURCE_TILE_SIZE, y: yTile * SOURCE_TILE_SIZE }; // L4076: `* 64f`
    // L4077: `distanceFromLadder` — read by the unported arms only (L4102/L4153/L4165); the kept
    // GreenSlime arms ignore it, so the draw is not made here (Q-133).
    if (this.isSlimeArea) {
      if (this.GetAdditionalDifficulty() <= 0) {
        // L4080-4087: the BigSlime roll is kept for RNG order; BigSlime is unported, so the arm
        // answers a GreenSlime either way (GreenSlime.cs L88-96: `(position, mineLevel)`).
        this.mineRandom.NextDouble(); // L4082: `mineRandom.NextDouble() < 0.2`
        return new GreenSlime({ position, mineLevel: this.mineLevel, game1Random: this.mineRandom });
      }
      if (this.mineLevel < 20) {
        return new GreenSlime({ position, mineLevel: this.mineLevel, game1Random: this.mineRandom }); // L4090
      }
      // L4092-4112: BlueSquid/RockGolem/Fly/Grub/Leaper — unported.
    }
    // L4113-4124: the `isDinoArea` arm (Bat/Fly/DinoMonster) — unported; the flag stays false here.
    if (this.getMineArea() === 0 || this.getMineArea() === 10) {
      // L4125. The Bug roll (L4127) is unported and not drawn (Q-133).
      if (level < 15) {
        // L4131
        if (this.doesTileHaveProperty(xTile, yTile, 'Diggable', 'Back') != null) {
          // L4133-4136: the Duggy arm — no Duggy ported; the demo's templates paint no Diggable
          // tiles, so this gate answers null exactly as the source's does and falls through.
          return null;
        }
        // L4137-4140: the RockCrab roll — unported, not drawn (Q-133).
        return new GreenSlime({ position, mineLevel: level, game1Random: this.mineRandom }); // L4141
      }
      // L4143-4186: the `level <= 30` / `level <= 40` branches — unported (Q-133).
    }
    // L4188-4330: the area-40/80/121 arms — unported (Q-133).
    return null;
  }

  /**
   * `tryToAddMonster(Monster m, int tileX, int tileY)` (L1948-1957): place `m` on the tile when it
   * is clear for mine objects and unoccupied, and add it to `characters`. The partner-spawn helper
   * of the unported DustSpirit/Grub/Leaper arms (L1508-1561); kept because the source carries it
   * and the demo's tests reach for it.
   * @param {object} m the monster
   * @param {number} tileX @param {number} tileY
   * @returns {boolean}
   */
  tryToAddMonster(m, tileX, tileY) {
    if (this.isTileClearForMineObjects({ x: tileX, y: tileY }) && !this.IsTileOccupiedBy({ x: tileX, y: tileY })) {
      // L1950: `isTileClearForMineObjects(tileX, tileY) && !IsTileOccupiedBy(new Vector2(tileX, tileY))`
      m.setTilePosition(tileX, tileY); // L1952: NPC.cs L7158-7166 — the tile top-left, not centered
      this.characters.push(m); // L1953: `characters.Add(m)`; `currentLocation` arrives via updateCharacters (GameLocation.cs L4334)
      return true; // L1954
    }
    return false; // L1956
  }

  /**
   * `populateLevel()` (L1321-1666, private), **reduced to the monster-spawn path** — the demo's
   * levels are built from the shell's templates (stones placed by the factory), so the stone/item/
   * clump/terrain/barrel arms (L1341-1455, L1593-1648) are out; the source's `mineRandom` draws
   * inside those arms are not consumed, a documented RNG divergence (Q-133). What remains, verbatim:
   *
   *   - the base chances (L1335-1338) and {@link MineShaft#adjustLevelChances} (L1339);
   *   - the `% 10` tile-loop gate (L1404) — rest floors spawn no monsters outside the desert;
   *   - the Back-layer tile loop (L1407-1410) with {@link MineShaft#checkForMapAlterations} (L1411);
   *   - the clear-tile monster arm (L1456-1591): the `monsterChance` roll and the `> 5f` start
   *     distance, {@link MineShaft#getMonsterForThisLevel}, the GreenSlime sub-arms (the prismatic-
   *     jelly and stacked-slime rolls kept for RNG order, L1567-1582), the special-item roll
   *     (L1584-1587) and the box-width add gate (L1588-1591);
   *   - the else-arm monster spawn (L1649-1664): the same gates in one `continue` condition, the
   *     special-item roll and the add.
   *
   * The collection clears (L1323-1329) are **not** ported: the shell builds the level's objects
   * before spawning, and clearing `objects` there would wipe the template's stones — a seam, noted
   * as Q-133. `characters` starts empty on a freshly built shaft, so the clear's monster effect
   * (L1327) is moot here.
   *
   * Called by the shell's `createMineShaft` factory after the template is compiled (the source
   * calls it from `loadLevel`, L2688+, which is unported).
   */
  populateLevel() {
    // L1335-1338: the base chances, before the level adjustments.
    const chances = {
      stoneChance: this.mineRandom.NextMin(10, 30) / 100.0, // L1335: `mineRandom.Next(10, 30) / 100.0`
      monsterChance: 0.002 + this.mineRandom.Next(200) / 10000.0, // L1336
      itemChance: 0.0025, // L1337
      gemStoneChance: 0.003, // L1338
    };
    this.adjustLevelChances(chances); // L1339
    // L1404: rest floors (`% 10`) spawn no monsters, except the desert's forced-chest levels.
    // `netIsTreasureRoom` is netcode state, unported — treated as false here.
    if (this.mineLevel % 10 !== 0 || (this.getMineArea() === 121 && !this.isForcedChestLevel(this.mineLevel))) {
      const layerWidth = this.map?.layerWidth ?? 0; // L1406: `map.RequireLayer("Back")`'s extent
      const layerHeight = this.map?.layerHeight ?? 0;
      for (let j = 0; j < layerWidth; j++) {
        // L1407
        for (let k = 0; k < layerHeight; k++) {
          // L1409
          this.checkForMapAlterations(j, k); // L1411
          if (this.isTileClearForMineObjects(j, k)) {
            // L1412. L1414-1455: the stone arm — unported (the factory places the template's
            // stones); its `NextDouble()` draw is not consumed (Q-133).
            if (this.mineRandom.NextDouble() <= chances.monsterChance && this.getDistanceFromStart(j, k) > 5) {
              // L1456: the monster arm. L1459-1493: the Calico invasion — the festival is never
              // active, so the source's gate short-circuits exactly as this skip does.
              // L1494-1497: `monsterToAdd = BuffMonsterIfNecessary(getMonsterForThisLevel(mineLevel, j, k))`
              // — no buffs ported, so the wrapper drops out.
              const monsterToAdd = this.getMonsterForThisLevel(this.mineLevel, j, k);
              if (monsterToAdd) {
                if (monsterToAdd.isGreenSlime === true) {
                  // L1498: `!(monsterToAdd is GreenSlime slime)` — the GreenSlime arm is the `else`
                  // (L1565-1583); the DustSpirit/Grub/Leaper partner arms (L1499-1564) are unported.
                  // L1567-1571: the prismatic-jelly roll — `Game1.random` and the team luck are
                  // unported, but the roll itself is kept for RNG order (Q-133).
                  this.game1Random.NextDouble(); // L1567: `!spawned_prismatic_jelly && Game1.random.NextDouble() <= ...`
                  // L1572-1582: the stacked-slimes arm — `GetAdditionalDifficulty() > 0` gates it
                  // and the demo's difficulty is 0, so neither inner draw fires (kept verbatim).
                  if (this.GetAdditionalDifficulty() > 0 && this.mineRandom.NextDouble() < Math.min(this.GetAdditionalDifficulty() * 0.1, 0.5)) {
                    // L1572
                    if (this.mineRandom.NextDouble() < 0.009999999776482582) {
                      // L1574: `stackedSlimes.Value = 4` — unported (no stacking); the draw is kept.
                    } else {
                      // L1578-1581: `stackedSlimes.Value = 2` — unported; the draw is kept.
                    }
                  }
                }
                // L1499-1564: the non-GreenSlime partner arms — unported (no other monster types).
                if (this.mineRandom.NextDouble() < 0.00175) {
                  // L1584-1587: the special-item roll — outside the if/else (indent-7, like the
                  // `else` itself), so every monster rolls it. The flag is set (L1586); nothing reads
                  // it yet (no drop consults `hasSpecialItem`), but draw and state stay honest.
                  monsterToAdd.hasSpecialItem = true; // L1586: `hasSpecialItem.Value = true`
                }
                if (monsterToAdd.getBoundingBox().width <= 64 || this.isTileClearForMineObjects(j + 1, k)) {
                  // L1588: `GetBoundingBox().Width <= 64 || isTileClearForMineObjects(j + 1, k)`
                  this.characters.push(monsterToAdd); // L1590: `characters.Add(monsterToAdd)`
                }
              }
            }
            // L1593-1637: the item / resource-clump / terrain-feature arms — unported; their
            // `NextDouble()` draws are not consumed (Q-133).
          }
          // L1639-1648: the container-platform barrel arm — unported (no barrels; the template's
          // tiles are never index 257, so the source's short-circuit skips the arm's draw exactly
          // as this skip does).
          else {
            if (
              !(this.mineRandom.NextDouble() <= chances.monsterChance) ||
              !this.CanSpawnCharacterHere({ x: j, y: k }) ||
              !this.isTileOnClearAndSolidGround(j, k) ||
              !(this.getDistanceFromStart(j, k) > 5)
              // L1651's fifth term — `AnyOnlineFarmerHasBuff("23") && getMineArea() != 121` — is
              // always false here: no buffs ported, so the term drops out (Q-133).
            ) {
              continue; // L1653
            }
            // L1655: `monsterToAdd2 = BuffMonsterIfNecessary(getMonsterForThisLevel(mineLevel, j, k))`
            const monsterToAdd2 = this.getMonsterForThisLevel(this.mineLevel, j, k);
            if (monsterToAdd2) {
              if (monsterToAdd2.getBoundingBox().width <= 64 || this.isTileClearForMineObjects(j + 1, k)) {
                // L1656
                if (this.mineRandom.NextDouble() < 0.01) {
                  // L1658-1661: the special-item roll — the flag is set (L1660); nothing reads it yet.
                  monsterToAdd2.hasSpecialItem = true; // L1660: `hasSpecialItem.Value = true`
                }
                this.characters.push(monsterToAdd2); // L1662: `characters.Add(monsterToAdd2)`
              }
            }
          }
        }
      }
    }
    // L1667-1700+: the stone-refill tail — unported (the factory places the template's stones).
  }
}

/** `Vector2.Equals` for the tile pairs `isTileClearForMineObjects` and `findLadder` compare. */
function sameTile(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y;
}

/**
 * `Color.Equals(Color.White)` — the white-lighting test `findLadder` reads (L864, L868). The port's colour
 * is an `{ r, g, b }` object; white is 255/255/255.
 * @param {{ r: number, g: number, b: number }} color
 */
function isWhite(color) {
  return !!color && color.r === 255 && color.g === 255 && color.b === 255;
}
