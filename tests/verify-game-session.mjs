/**
 * verify-game-session.mjs — shell-phase checks for the demo-shell architecture: the game-agnostic
 * `GameSession` command bus (`engine/GameSession.js`), the `stardewDemo` ruleset that supplies
 * the state and commands it runs (factories, theme, `commands.js`), the reusable `stubMap` builder,
 * and the Step-4 host seams — farm/mine registration, the `WARP_LOCATION` character-map move
 * (`Game1.cs` L9694-9721 `warpCharacter`), and the single-rollover day (`Game1.cs` L8411-8415:
 * each loaded location gets exactly one `DayUpdate` per day).
 *
 * The engine session knows nothing about mines or farmers — a minimal "pong" ruleset drives it with
 * zero Stardew knowledge (the independence check below), which is what lets the same bus power a
 * future game untouched. The pub/sub checks pin that subscribing never steals `drainEvents()` from
 * polling consumers, and the null-location checks pin that a day rolled over inside the mine leaves
 * the farmer detached (`currentLocation === null`) and a tool swing / stone break on no location
 * skips cleanly instead of crashing.
 *
 * These are host-layer checks, so the citations point at the ported surface the shell drives rather
 * than at host code: the stub map's defaults are the ported ones (`hasTileAt` -> `false`,
 * GameLocation.cs L14737; `getTileIndexAt` -> `-1`, L14786), the factories mirror the shipped
 * constructors (Mine.cs L11-16, MineShaft.cs L361-371), and the stone commands mirror the source's
 * two break routes (`OnStoneDestroyed`, GameLocation.cs L14881 vs L14885 ->
 * `MineShaft.checkStoneForItems`, MineShaft.cs L3652-3749).
 *
 * No DOM is needed: the session, the ruleset and the stub map are all headless by contract, which is
 * the point — the debug inspector dispatches the very same commands this file exercises. The phase-11
 * section drives the full mine traversal headless — entry, pickaxe swing, ladder, shaft fall, elevator,
 * exit, new day — on a real `Farmer`. The Step-4 section drives the host seams on a stand-in farm
 * (the real `FarmWorld` boots under verify-engine's DOM stubs, not here).
 */

import assert from 'node:assert/strict';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { MINE_TILES } from '../js/constants.js';
import { createStubMap, createMineTile, paintStoneGround } from '../games/harvest-hollow/ruleset/stubMap.js';
import { Mine } from '../js/locations/Mine.js';
import { MineShaft, MINE_TILE_SHEET_ID } from '../js/locations/MineShaft.js';
import { GameLocation, LAYER } from '../js/locations/GameLocation.js';
import { Farmer } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { UPGRADE_TIER } from '../js/tools/Tool.js';
import { ELEVATOR_CHECKPOINTS, getUnlockedElevatorFloors } from '../js/locations/mineElevator.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../js/world/overworld.js';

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
 * A farmer-shaped stand-in for the session's `who`: the ported `checkStoneForItems` duck-types the
 * farmer and every read falls back to 0 (MineShaft.cs L3655-3657: `who?.LuckLevel ?? 0` etc.), so a
 * plain object is exactly what the source accepts for a character that is not a Farmer.
 */
const farmerStandIn = { luckLevel: 0, dailyLuck: 0, miningLevel: 0 };

/**
 * The Step-4 registration seam, built the way the host builds it but DOM-free: a stand-in farm
 * (`GameLocation` + a stub map, with the `farmers === characters` alias FarmWorld carries at
 * FarmWorld.js L232) and the real entrance `Mine`, both registered under stable keys, the farmer
 * added to the farm. Phase 5's unified rollover: one `ADVANCE_DAY` dispatch rolls every registered
 * location exactly once — the farm's `FarmWorld.dayUpdate` override IS the overnight rollover, so
 * there is no host-owned key for the session to skip (Game1.cs L8411-8415: one `DayUpdate` per
 * location per day).
 * @param {object} farmer a real `Farmer` (or a stand-in) for the session's `who`
 */
function makeHostSession(farmer) {
  const farm = new GameLocation('', 'Farm');
  farm.setMap(createStubMap({ width: 100, height: 100 }));
  farm.farmers = farm.characters; // the FarmWorld alias (FarmWorld.js L232): one array, two names
  const mine = stardewDemoRuleset.factories.createMine();
  const session = new GameSession({
    ruleset: stardewDemoRuleset,
    farmer,
    locations: new Map([
      ['Farm', farm],
      ['Mine', mine],
    ]),
    activeLocationKey: 'Farm',
  });
  farm.addCharacter(farmer);
  return { session, farm, mine };
}

// ---------------------------------------------------------------------------
// stubMap — the LocationMap contract the shell and the tests share
// ---------------------------------------------------------------------------

check('stub map reads default to the ported misses: null tile, false hasTileAt, -1 index', () => {
  const map = createStubMap({ width: 10, height: 10 });
  assert.equal(map.getTile(LAYER.BACK, 3, 4), null); // GameLocation.cs L14737 shape: empty cell is null
  assert.equal(map.hasTileAt(3, 4, LAYER.BACK), false); // L14737 default
  assert.equal(map.getTileIndexAt(3, 4, LAYER.BACK), -1); // L14786 default
  assert.equal(map.layerWidth, 10);
  assert.equal(map.layerHeight, 10);
});

check('setTile round-trips through getTile / hasTileAt / getTileIndexAt', () => {
  const map = createStubMap();
  map.setTile(LAYER.BACK, 2, 3, createMineTile(17, { Type: 'Stone' }));
  assert.equal(map.getTile(LAYER.BACK, 2, 3).index, 17);
  assert.equal(map.hasTileAt(2, 3, LAYER.BACK), true);
  assert.equal(map.getTileIndexAt(2, 3, LAYER.BACK), 17);
  // Another layer at the same cell is still empty — layers are separate stores.
  assert.equal(map.hasTileAt(2, 3, LAYER.BUILDINGS), false);
});

check('tilesheetId narrowing: a wrong sheet is a miss (L14734, L14761)', () => {
  const map = createStubMap();
  map.setTile(LAYER.BACK, 1, 1, createMineTile(5)); // tilesheetId 'mine' (MineShaft.cs L71)
  assert.equal(map.hasTileAt(1, 1, LAYER.BACK, MINE_TILE_SHEET_ID), true); // the named sheet matches
  assert.equal(map.hasTileAt(1, 1, LAYER.BACK, 'other'), false); // L14734: a different sheet is not it
  assert.equal(map.getTileIndexAt(1, 1, LAYER.BACK, MINE_TILE_SHEET_ID), 5);
  assert.equal(map.getTileIndexAt(1, 1, LAYER.BACK, 'other'), -1); // L14761: wrong sheet is a miss
  assert.equal(map.hasTileAt(1, 1, LAYER.BACK, null), true); // null = any tilesheet
});

check('block() paints the impassable Back tile the quirk suites use', () => {
  const map = createStubMap();
  map.block(4, 4);
  const tile = map.getTile(LAYER.BACK, 4, 4);
  assert.equal(tile.properties.Passable, 'true'); // GameLocation.cs L2899-2912: Back `Passable` = impassable
});

check('createMineTile / paintStoneGround carry the mine sheet and the Stone type', () => {
  const tile = createMineTile(9, { Type: 'Stone' });
  assert.equal(tile.tilesheetId, MINE_TILE_SHEET_ID); // MineShaft.cs L71: every mine query names this sheet
  assert.equal(tile.index, 9);
  const map = createStubMap();
  paintStoneGround(map, 5, 6);
  const ground = map.getTile(LAYER.BACK, 5, 6);
  assert.equal(ground.properties.Type, 'Stone'); // L2636-2640: the `Type=Stone` Back property
  assert.equal(ground.tilesheetId, MINE_TILE_SHEET_ID);
});

// ---------------------------------------------------------------------------
// The stardewDemo ruleset — factories and theme
// ---------------------------------------------------------------------------

check('ruleset shape: id, empty content, empty middleware', () => {
  assert.equal(stardewDemoRuleset.id, 'harvest-hollow');
  assert.deepEqual(stardewDemoRuleset.content, {}); // the faithful demo injects no data tables
  assert.deepEqual(stardewDemoRuleset.middleware, []); // and overrides no rules
});

check('factories.createMine compiles the entrance hall and keeps the boulder at (27, 8)', () => {
  resetStatics();
  const mine = stardewDemoRuleset.factories.createMine();
  assert.ok(mine instanceof Mine);
  assert.ok(mine.map !== null); // the no-map path compiles MINE_ENTRANCE (mineLayouts.js)
  // Mine.cs L14-15 places the boulder; the entrance template adds five loose stones (mineLayouts.js legend).
  assert.equal(mine.objects.size, 6);
  const boulder = [...mine.objects.values()].find((o) => o.itemId === '78'); // Mine.cs L15: `new Object(tile, "78")`
  assert.ok(boulder);
  assert.equal(boulder.tileLocation.x, 27); // Mine.cs L27: `new Vector2(27f, 8f)`
  assert.equal(boulder.tileLocation.y, 8);
  assert.equal(boulder.location, mine); // GameLocation.cs L1274 via OnObjectAdded (L1272)
  const stones = [...mine.objects.values()].filter((o) => o.itemId !== '78');
  assert.equal(stones.length, 5); // the entrance template's five `o`/`O` stones
  assert.ok(stones.every((s) => s.isBreakableStone())); // Object.cs L6113-6120: category -999 + name 'Stone'
});

check('factories.createMineShaft compiles a template level and finishes it like a loaded one', () => {
  resetStatics();
  const bare = stardewDemoRuleset.factories.createMineShaft(3);
  assert.ok(bare instanceof MineShaft);
  assert.equal(bare.mineLevel, 3); // MineShaft.cs L363: `mineLevel = level`
  assert.equal(bare.name, MineShaft.GetLevelName(3)); // L364: the base name is the level name
  assert.ok(bare.map !== null); // the no-map path compiles selectMineTemplate(3) — a standard cavern
  // Level 3 is not %5/%10/120 and not past 120, so it loads a standard cavern (MineShaft.cs L2728-2730);
  // the caverns cycle by level % 3, and level 3 -> CAVERN_A, which carries 19 stones.
  assert.equal(bare.stonesLeftOnThisLevel, 19); // MineShaft.cs L219-229: the exact breakable count
  assert.equal(bare.objects.size, 19); // the template's stones are placed as objects
  // findLadder ran: CAVERN_A's ladder-up (115) sits at (12, 2), so the tile beneath is (12, 3) (L848-856).
  assert.equal(bare.tileBeneathLadder.x, 12);
  assert.equal(bare.tileBeneathLadder.y, 3);
  const map = createStubMap();
  const shaft = stardewDemoRuleset.factories.createMineShaft(5, map);
  assert.equal(shaft.map, map); // GameLocation.setMap attaches (L570 shape) — an explicit map skips the template
  assert.equal(shaft.mineLevel, 5);
});

check('theme describes the mine tiles and the boulder, with fallbacks', () => {
  const theme = stardewDemoRuleset.theme;
  assert.equal(theme.describeObject({ parentSheetIndex: 78 }).label, 'Boulder'); // Mine.cs L15
  assert.equal(theme.describeObject({ parentSheetIndex: 9999 }).label, 'Object'); // fallback
  assert.equal(theme.describeTile(MINE_TILES.LADDER_UP_EXIT).label, 'Ladder up (exit)'); // MineShaft.cs L848 / L3088: `findLadder` scans it, interacting exits
  assert.equal(theme.describeTile(MINE_TILES.ELEVATOR_UP).label, 'Elevator up'); // L859
  assert.equal(theme.describeTile(MINE_TILES.LADDER_DOWN).label, 'Ladder'); // L1995 / L3644
  assert.equal(theme.describeTile(MINE_TILES.SHAFT).label, 'Shaft'); // L3639
  assert.equal(theme.describeTile(MINE_TILES.COAL_CART).label, 'Coal cart'); // L825 / L3112
  assert.equal(theme.describeTile(MINE_TILES.COAL_CART_OPEN).label, 'Coal cart (open)'); // L827
  assert.equal(theme.describeTile(MINE_TILES.ELEVATOR_LIT).label, 'Elevator (lit)'); // L540
  assert.equal(theme.describeTile(9999), null); // plain floor: no descriptor
});

// ---------------------------------------------------------------------------
// GameSession — the command facade
// ---------------------------------------------------------------------------

function makeSession(options = {}) {
  return new GameSession({
    ruleset: stardewDemoRuleset,
    farmer: farmerStandIn,
    ...options,
  });
}

check('session starts on day 1 with no active location and an empty queue', () => {
  const session = makeSession();
  assert.equal(session.state.day, 1);
  assert.equal(session.activeLocation, null);
  assert.deepEqual(session.events, []);
  assert.deepEqual(session.drainEvents(), []); // draining an empty queue is empty
});

check('GENERATE_MINE_LEVEL builds the level, assigns stonesLeft, activates it, queues the event', () => {
  resetStatics();
  const session = makeSession();
  const map = createStubMap({ width: 12, height: 12 });
  const shaft = session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 7, map, stonesLeft: 20 });
  assert.ok(shaft instanceof MineShaft);
  assert.equal(shaft.mineLevel, 7);
  assert.equal(shaft.map, map); // the factory attached it
  assert.equal(shaft.stonesLeftOnThisLevel, 20); // the source assigns it at load; the session owns it
  assert.equal(session.activeLocationKey, 'MineShaft');
  assert.equal(session.activeLocation, shaft);
  const events = session.drainEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'MINE_LEVEL_GENERATED');
  assert.equal(events[0].level, 7);
  assert.deepEqual(session.drainEvents(), []); // the queue empties on drain
});

check('GENERATE_MINE_LEVEL honours a custom location key', () => {
  resetStatics();
  const session = makeSession();
  session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 2, map: createStubMap(), key: 'Deep' });
  assert.ok(session.locations.has('Deep'));
  assert.equal(session.activeLocationKey, 'Deep');
  session.drainEvents();
});

check('CHECK_STONES decrements the stone count and reports the ladder state (L3662-3675)', () => {
  resetStatics();
  const session = makeSession();
  session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 3, map: createStubMap(), stonesLeft: 20 });
  session.drainEvents();
  const broke = session.dispatch({ type: 'CHECK_STONES', stoneId: '343', tileX: 5, tileY: 5 });
  const shaft = session.activeLocation;
  assert.equal(shaft.stonesLeftOnThisLevel, 19); // L3662: `stonesLeftOnThisLevel--`
  assert.equal(typeof broke, 'boolean'); // the `breakStone` stub's answer (GameLocation.cs L15129)
  const events = session.drainEvents();
  assert.equal(events[0].type, 'STONE_CHECKED');
  assert.equal(events[0].stonesLeft, 19);
  assert.equal(events[0].tileX, 5);
  assert.equal(events[0].tileY, 5);
});

check('CHECK_STONES on the last stone forces the ladder down (L3672 gate, no RNG roll)', () => {
  resetStatics();
  const session = makeSession();
  // stonesLeft 1 -> the decrement lands on 0, and `stonesLeft === 0` short-circuits the chance roll
  // (L3672: `(this.stonesLeftOnThisLevel === 0 || r.NextDouble() < chance)`), so the ladder gate is
  // deterministic: level 3 is neither the bottom (120) nor the quarry (77377) (L1984-1988).
  session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 3, map: createStubMap(), stonesLeft: 1 });
  session.drainEvents();
  session.dispatch({ type: 'CHECK_STONES', stoneId: '343', tileX: 5, tileY: 5 });
  const shaft = session.activeLocation;
  assert.equal(shaft.stonesLeftOnThisLevel, 0);
  assert.equal(shaft.ladderHasSpawned, true); // L3643: `doCreateLadderDown` sets it
  assert.equal(shaft.getTileIndexAt(5, 5, LAYER.BUILDINGS, MINE_TILE_SHEET_ID), MINE_TILES.LADDER_DOWN); // L3644: tile 173
  const events = session.drainEvents();
  assert.equal(events[0].type, 'STONE_CHECKED');
  assert.equal(events[0].ladderHasSpawned, true);
});

check('CHECK_STONES on a location without the method skips and queues the skip event', () => {
  resetStatics();
  const session = makeSession();
  const plain = new GameLocation('', 'Plain'); // no `checkStoneForItems` — the non-generated route
  session.locations.set('Plain', plain);
  session.dispatch({ type: 'SWITCH_LOCATION', key: 'Plain' });
  session.drainEvents();
  const result = session.dispatch({ type: 'CHECK_STONES', stoneId: '343', tileX: 1, tileY: 1 });
  assert.equal(result, null);
  const events = session.drainEvents();
  assert.equal(events[0].type, 'STONE_CHECK_SKIPPED');
  assert.equal(events[0].tileX, 1);
});

check('BREAK_STONE answers the ported breakStone (false for an armless indoor stone) and queues the event', () => {
  resetStatics();
  const session = makeSession();
  // The Mine is a plain GameLocation subclass carrying the ported `breakStone` (GameLocation.cs
  // L14889-15130, Q-116). `'343'` matches no drop arm and the Mine is indoors, so `experience` stays 0
  // and the method answers `false` (L15129: `experience > 0`) — "the stone did not break".
  const mine = stardewDemoRuleset.factories.createMine();
  session.locations.set('Mine', mine);
  session.dispatch({ type: 'SWITCH_LOCATION', key: 'Mine' });
  session.drainEvents();
  const dropped = session.dispatch({ type: 'BREAK_STONE', stoneId: '343', tileX: 27, tileY: 8 });
  assert.equal(dropped, false);
  const events = session.drainEvents();
  assert.equal(events[0].type, 'STONE_BROKEN');
  assert.equal(events[0].dropped, false);
  assert.equal(events[0].tileX, 27);
});

check('ADVANCE_DAY bumps the session day and rolls over registered locations (Mine.cs L18-22)', () => {
  resetStatics();
  const session = makeSession();
  const mine = stardewDemoRuleset.factories.createMine();
  session.locations.set('Mine', mine);
  // Seed the static the Mine's DayUpdate clears (Mine.cs L21: `mushroomLevelsGeneratedToday.Clear()`;
  // the port keeps it a Set — MineShaft.cs L158).
  MineShaft.mushroomLevelsGeneratedToday.add(5);
  // Phase 5's unified return shape: `{ day, farmSummary }` — the summary rides the dispatch so the
  // host's sleep seam shows the overnight readout without a second call. No Farm is registered here,
  // so the summary stays null.
  const result = session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(result.day, 2);
  assert.equal(result.farmSummary, null);
  assert.equal(session.state.day, 2);
  assert.equal(MineShaft.mushroomLevelsGeneratedToday.size, 0); // cleared by Mine.dayUpdate
  const events = session.drainEvents();
  assert.equal(events[0].type, 'DAY_ADVANCED');
  assert.equal(events[0].day, 2);
});

check('SWITCH_LOCATION moves the active key and queues the event', () => {
  resetStatics();
  const session = makeSession();
  const mine = stardewDemoRuleset.factories.createMine();
  session.locations.set('Mine', mine);
  const result = session.dispatch({ type: 'SWITCH_LOCATION', key: 'Mine' });
  assert.equal(result, mine);
  assert.equal(session.activeLocationKey, 'Mine');
  const events = session.drainEvents();
  assert.equal(events[0].type, 'LOCATION_SWITCHED');
  assert.equal(events[0].key, 'Mine');
});

check('USE_TOOL calls tool.doFunction with the active location, pixels, power and the farmer', () => {
  resetStatics();
  // The command needs a location to swing at: register one so `session.activeLocation` is not null
  // (the null-location skip has its own check below).
  const session = makeSession();
  const loc = session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 1, map: createStubMap() });
  const calls = [];
  const fakeTool = {
    // The shipped shape: `Tool.doFunction(location, x, y, power, who)` (Tool.js L263).
    doFunction(location, x, y, power, who) {
      calls.push({ location, x, y, power, who });
      return 'used';
    },
  };
  const result = session.dispatch({ type: 'USE_TOOL', tool: fakeTool, pixelX: 100, pixelY: 200, power: 2 });
  assert.equal(result, 'used');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].location, loc); // the active location is the swing's target
  assert.equal(calls[0].x, 100);
  assert.equal(calls[0].y, 200);
  assert.equal(calls[0].power, 2);
  assert.equal(calls[0].who, farmerStandIn); // the session's farmer is the `who`
  const events = session.drainEvents();
  assert.equal(events[0].type, 'MINE_LEVEL_GENERATED'); // the generation event precedes the swing
  assert.equal(events[1].type, 'TOOL_USED');
});

check('middleware: a cancelling before hook blocks the command; after hooks see the result', () => {
  resetStatics();
  const seen = [];
  // The mock spreads the demo ruleset — so it carries the demo's `createState` and commands — and
  // overrides only `middleware`, which is the seam under test. (A mock that dispatched a Stardew
  // command without the spread would hit `Unknown command`.)
  const session = new GameSession({
    ruleset: {
      ...stardewDemoRuleset,
      id: 'test',
      middleware: [
        {
          before(command, ctx) {
            seen.push(['before', command.type]);
            if (command.type === 'BLOCKED') ctx.cancelled = true; // the seam a custom game gates on
          },
          after(command, ctx, result) {
            seen.push(['after', command.type, result]);
          },
        },
      ],
    },
  });
  assert.equal(session.dispatch({ type: 'BLOCKED' }), null); // cancelled: no execution, no event
  assert.equal(session.events.length, 0);
  assert.deepEqual(seen, [['before', 'BLOCKED']]); // an after hook does not run for a cancelled command
  const result = session.dispatch({ type: 'SWITCH_LOCATION', key: 'Nowhere' });
  assert.equal(result, null); // the key does not exist: activeLocation is null
  assert.deepEqual(seen[1], ['before', 'SWITCH_LOCATION']);
  assert.deepEqual(seen[2], ['after', 'SWITCH_LOCATION', null]);
});

check('an unknown command type throws', () => {
  const session = makeSession();
  assert.throws(() => session.dispatch({ type: 'TELEPORT' }), /Unknown command: TELEPORT/);
});

// ---------------------------------------------------------------------------
// Phase 11 — the mine traversal: WARP_LOCATION, ENTER_MINE_LEVEL, CHECK_ACTION,
// FALL_DOWN_SHAFT and the ADVANCE_DAY cache drop, end to end on a real Farmer
// ---------------------------------------------------------------------------

check('WARP_LOCATION centers the farmer and resolves facing: flip reverses, explicit facing wins', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  farmer.facingDirection = FACING.UP; // 0
  farmer.ridingMineElevator = true;
  session.dispatch({ type: 'WARP_LOCATION', x: 3, y: 4, flip: true });
  // centerOnTile (Character.js L527-531): (tile + 0.5) * ts - ts / 2 — exact at any tile size.
  assert.equal(farmer.position.x, 3 * 64);
  assert.equal(farmer.position.y, 4 * 64);
  assert.equal(farmer.facingDirection, FACING.DOWN); // Game1.cs L9745: (FacingDirection + 2) % 4
  assert.equal(farmer.ridingMineElevator, false); // LocationRequest.cs L32: every warp clears it
  session.dispatch({ type: 'WARP_LOCATION', x: 1, y: 1, facing: FACING.LEFT, flip: true });
  assert.equal(farmer.facingDirection, FACING.LEFT); // L9748-9751: the explicit facing wins over flip
  session.dispatch({ type: 'WARP_LOCATION', x: 2, y: 2 });
  assert.equal(farmer.facingDirection, FACING.LEFT); // L9745's keep branch: neither flip nor facing
  const events = session.drainEvents();
  assert.equal(events.length, 3);
  assert.equal(events[0].type, 'WARPED');
  assert.equal(events[0].x, 3);
  assert.equal(events[0].y, 4);
});

check('WARP_LOCATION with a key moves the farmer between character maps (Game1.cs L9694-9721)', () => {
  resetStatics();
  // warpCharacter: remove from the old location's `characters`, add to the target's, then set the
  // current location — the session mirrors all three, keyed by the command's `key`.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session, farm, mine } = makeHostSession(farmer);
  assert.equal(session.activeLocationKey, 'Farm');
  assert.ok(farm.characters.includes(farmer)); // registered on the farm
  assert.equal(farmer.currentLocation, farm); // addCharacter set it (GameLocation L1046)
  session.dispatch({ type: 'WARP_LOCATION', key: 'Mine', x: 23, y: 8 });
  assert.equal(session.activeLocationKey, 'Mine');
  assert.ok(!farm.characters.includes(farmer)); // removed from the old map (removeCharacter)
  assert.ok(mine.characters.includes(farmer)); // added to the target map (addCharacter)
  // removeCharacter nulls `currentLocation` (GameLocation L1057-1059) but the add that follows in the
  // same atomic move re-sets it on the target (L1046) — the warp never leaves it null in between,
  // exactly like `warpCharacter` (Game1.cs L9694-9721), so the observable result is the target.
  assert.equal(farmer.currentLocation, mine); // addCharacter re-sets it (GameLocation L1046)
  assert.equal(farmer.position.x, 23 * 64); // centerOnTile on the new tile
  assert.equal(farmer.position.y, 8 * 64);
  const events = session.drainEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'WARPED');
  assert.equal(events[0].key, 'Mine');
  // And back: the warp out of the mine returns the farmer to the farm map, and the `farmers`
  // alias stays live because it is the same array as `characters` (main.js L661).
  session.dispatch({ type: 'WARP_LOCATION', key: 'Farm', x: 5, y: 5 });
  assert.equal(session.activeLocationKey, 'Farm');
  assert.ok(farm.characters.includes(farmer));
  assert.ok(farm.farmers.includes(farmer)); // the alias invariant survives the move
  assert.ok(!mine.characters.includes(farmer));
  assert.equal(farmer.currentLocation, farm);
});

check('WARP_LOCATION to an unregistered key aborts: no move, no switch, no WARPED event', () => {
  resetStatics();
  // The character-map move and the warp stand or fall together: an unregistered key resolves to no
  // target, so the farmer is not centred on the old location and nothing is queued.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session, farm } = makeHostSession(farmer);
  const before = { ...farmer.position };
  assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Nowhere', x: 23, y: 8 }), false);
  assert.equal(session.activeLocationKey, 'Farm'); // the key did not switch
  assert.deepEqual(farmer.position, before); // not centred on the old location
  assert.ok(farm.characters.includes(farmer)); // membership untouched
  assert.equal(session.drainEvents().length, 0); // no WARPED queued
});

check('CHECK_ACTION with no active location skips and queues the skip event', () => {
  resetStatics();
  const session = makeSession();
  assert.equal(session.dispatch({ type: 'CHECK_ACTION', tileX: 1, tileY: 1 }), null);
  const events = session.drainEvents();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'ACTION_CHECK_SKIPPED');
  assert.equal(events[0].tileX, 1);
  assert.equal(events[0].tileY, 1);
});

check('headless E2E: the full mine traversal — entry, swing, ladder, shaft fall, elevator, exit, new day', () => {
  resetStatics();
  // A real farmer at the sim scale: health 100 (Farmer.js L486), stamina 270, no collision. The
  // session's `who` for every command below.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  // The mine entrance the exit warp lands on — ExitMine_Leave (GameLocation.cs L12405) hardcodes
  // the name "Mine", so the session resolves it against the registered locations.
  const mine = stardewDemoRuleset.factories.createMine();
  session.locations.set('Mine', mine);

  // 1. Enter level 1 — the GetMine miss builds it (MineShaft.cs L5040-5042) and resetLocalState
  //    warps the farmer in (L3456-3458). Level 1 → STANDARD_CAVERNS[1 % 3] = CAVERN_B, whose U sits
  //    at (18, 3), so the arrival tile is tileBeneathLadder (18, 4) (findLadder ← C# L848-856).
  const l1 = session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 1 });
  assert.equal(session.activeLocationKey, 'UndergroundMine1'); // GetLevelName ← C# L4933
  assert.equal(session.state.mineLevels.get(1), l1); // the cache holds the shaft (GetMine L5029-5038)
  assert.equal(farmer.position.x, 18 * 64); // centerOnTile(18, 4) — Character.js L527-531
  assert.equal(farmer.position.y, 4 * 64);
  assert.equal(farmer.facingDirection, 2); // enterMine L10554: facing 2 on every entry
  assert.equal(session.state.deepestMineLevel, 1); // resetLocalState L3429-3431
  assert.equal(l1.stonesLeftOnThisLevel, 19); // CAVERN_B's exact breakable count (the factory)
  // A re-entry hits the cache — the same instance, no rebuild (GetMine L5031-5037).
  assert.equal(session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 1 }), l1);

  // 2. Swing the real pickaxe at the template stones until the ladder spawns. The chain is the
  //    mineshaft suite's: a one-hit stone (Object.cs L939-941), the hook before removal (Pickaxe.cs
  //    L160), checkStoneForItems' decrement + roll (MineShaft.cs L3662-3675). The roll can fire
  //    early on a deterministic tile, so the loop stops at `ladderHasSpawned`, not at the last stone.
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone); // Pickaxe.cs L23: the default stone tier
  const stones = [...l1.objects.values()]; // the 19 stones — a snapshot; each swing removes its stone
  for (const stone of stones) {
    if (l1.ladderHasSpawned) break;
    const { x, y } = stone.tileLocation;
    farmer.centerOnTile(x, y + 1); // stand under the stone (the mineshaft suite's stance)
    farmer.facingDirection = FACING.UP;
    session.dispatch({ type: 'USE_TOOL', tool: pickaxe, pixelX: (x + 0.5) * 64, pixelY: (y + 0.5) * 64, power: 0 });
  }
  assert.equal(l1.ladderHasSpawned, true); // L3672 → L3674 → doCreateLadderDown L3643
  let ladderTile = null;
  for (const stone of stones) {
    if (l1.getTileIndexAt(stone.tileLocation.x, stone.tileLocation.y, 'Buildings', MINE_TILE_SHEET_ID) === MINE_TILES.LADDER_DOWN) {
      ladderTile = stone.tileLocation; // L3644: 173 on the triggering stone's tile
      break;
    }
  }
  assert.ok(ladderTile);

  // 3. CHECK_ACTION on the ladder descends to level 2 — the source enters inline (L3098-3101), the
  //    session drains `pendingAction.kind === 'ladderDown'` into _enterMineLevel.
  session.dispatch({ type: 'CHECK_ACTION', tileX: ladderTile.x, tileY: ladderTile.y });
  const l2 = session.activeLocation;
  assert.equal(l2.mineLevel, 2);
  assert.equal(session.activeLocationKey, 'UndergroundMine2');
  assert.equal(session.state.deepestMineLevel, 2);
  // Level 2 → CAVERN_C (2 % 3 = 2), U at (8, 4) → arrival (8, 5).
  assert.equal(farmer.position.x, 8 * 64);
  assert.equal(farmer.position.y, 5 * 64);
  // The drain took both seams: the cached source shaft carries no stale record into its next check.
  assert.equal(l1.pendingAction, null);
  assert.equal(l1.pendingLevelChange, null);

  // 4. FALL_DOWN_SHAFT from level 2. enterMineShaft (L3022-3050) rolls from the level's own seeds
  //    (mineLevel 2, uniqueIdForThisGame 0, totalDays 0 — the constructor defaults L411/L416):
  //    levelsDown 7, so afterFall (L3056) lands on level 9 and the damage is max(1, 100 - 7*3) = 79.
  const l9 = session.dispatch({ type: 'FALL_DOWN_SHAFT' });
  assert.equal(l2.lastLevelsDownFallen, 7); // L3036
  assert.equal(farmer.health, 79); // L3037: 100 - 21
  assert.equal(l9.mineLevel, 9); // L3056: 2 + 7
  assert.equal(session.activeLocationKey, 'UndergroundMine9');
  assert.equal(session.state.deepestMineLevel, 9);
  // The landing: level 9 → CAVERN_A (9 % 3 = 0), U at (12, 2) → arrival (12, 3). The fall flag never
  // propagates to the destination: `isFallingDownShaft` is an instance field (L98) and L3038 writes
  // the SOURCE shaft, while the destination generates with its own flag false. In the source the
  // random-landing branch (L900-911) is unreachable for the same reason — `findLadder` runs only on
  // freshly generated instances (`generateContents` L643-650 ← `GetMine` L5042) — so the landing is
  // the template's ladder-up marker, deterministic. The port keeps the branch verbatim.
  assert.equal(farmer.position.x, 12 * 64);
  assert.equal(farmer.position.y, 3 * 64);

  // 5. The elevator ride to level 5 — the menu click (MineElevatorMenu.cs L94-95) sets the flag
  //    before the warp, so mineEntrancePosition (L636-640) routes to tileBeneathElevator:
  //    ELEVATOR_FLOOR's E at (11, 3) → (11, 4) (findLadder ← C# L860). Arrival clears the flag
  //    (LocationRequest.cs L32), and resetLocalState L3425-3427 lights the elevator: 5 % 5 === 0,
  //    area UPPER (not 121) → setElevatorLit paints tile 48 at ElevatorLightSpot — the L marker,
  //    (11, 2) on Buildings.
  const l5 = session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 5, via: 'elevator' });
  assert.equal(farmer.position.x, 11 * 64);
  assert.equal(farmer.position.y, 4 * 64);
  assert.equal(farmer.ridingMineElevator, false); // LocationRequest.cs L32: cleared on arrival
  assert.equal(l5.getTileIndexAt(11, 2, 'Buildings', MINE_TILE_SHEET_ID), MINE_TILES.ELEVATOR_LIT); // L540: tile 48
  assert.equal(l5.elevatorShouldDing, false); // L542: setElevatorLit clears it
  assert.equal(session.state.deepestMineLevel, 9); // max(9, 5) — the ride does not lower it (L3431)

  // 6. The ladder-up exit: ELEVATOR_FLOOR's U sits at (18, 3); CHECK_ACTION consumes it (L3088-3097)
  //    and the session warps out — ExitMine_Leave's else arm (GameLocation.cs L12405): "Mine" (23, 8),
  //    flip: false keeps the facing (L9745). The quarry/skull-caves arms (L12397/L12401) are out of scope.
  session.dispatch({ type: 'CHECK_ACTION', tileX: 18, tileY: 3 });
  assert.equal(session.activeLocationKey, 'Mine');
  assert.equal(session.activeLocation, mine);
  assert.equal(farmer.position.x, 23 * 64); // L12405 + centerOnTile
  assert.equal(farmer.position.y, 8 * 64);
  assert.equal(farmer.facingDirection, 2); // flip: false → the facing is kept (L9745's else)

  // 7. The new day drops the level cache — clearActiveMines (MineShaft.cs L4758-4765, run on the new
  //    day at Game1.cs L7908): the four entered shafts go from the cache and the locations map; the
  //    entrance Mine stays.
  assert.equal(session.state.mineLevels.size, 4); // levels 1, 2, 9, 5
  // One dispatch is the whole rollover (Phase 5): the day counter, every location's DayUpdate, the
  // level-cache drop, and the overnight summary all happen inside it. No Farm is registered in this
  // traversal, so the summary is null.
  const result = session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(result.day, 2);
  assert.equal(result.farmSummary, null);
  assert.equal(session.state.mineLevels.size, 0);
  for (const key of session.locations.keys()) {
    assert.ok(!/^UndergroundMine\d+$/.test(key), `shaft location ${key} survived the new day`);
  }
  assert.ok(session.locations.has('Mine')); // non-mine locations stay
});

check('FALL_DOWN_SHAFT clamps the landing to the finale floor — floor 15 caps every shaft fall (M4 Chunk 4)', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  // Level 12's own seeded roll (`createRandomFromSeeds(12, 0, 0)` — the constructor defaults
  // L411/L416): levelsDown 7, so afterFall (L3056) answers 19 — past the demo's finale. The
  // ported clamp (L3032-3035) only caps at 220, so the HOST caps at FINALE_MINE_LEVEL (15)
  // before entering — the fall event and the entry both report the clamped destination.
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 12 });
  const l15 = session.dispatch({ type: 'FALL_DOWN_SHAFT' });
  assert.equal(l15.mineLevel, 15); // 12 + 7 = 19, clamped to 15
  assert.equal(session.activeLocationKey, 'UndergroundMine15');
  assert.equal(session.state.deepestMineLevel, 15); // max(12, 15) — L3431
  assert.equal(farmer.health, 79); // the damage is the RAW roll's: 100 - 7*3 (L3037), pre-clamp
  const fell = session.drainEvents().find((e) => e.type === 'SHAFT_FELL');
  assert.equal(fell.from, 12);
  assert.equal(fell.levelsDown, 7);
  assert.equal(fell.to, 15); // the event reports the clamped destination, not 19
});

check('F15 entry seeds Beacon #3 only when relit; re-entry idempotent, ADVANCE_DAY prunes and re-seeds (M4 Chunk 4 / M5 gate)', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  const beacons = () =>
    session.state.night.lightRegistry.lights.filter(
      (l) => l.locationKey === 'UndergroundMine15' && l.kind === 'beacon',
    );
  // Milestone 5: the brazier is cold stone until Beacon #3 is relit in person
  // (`js/lighting/beacons.js`) — an unlit F15 entry seeds NO light (the guardians fight in the
  // dark; the arena-fairness pin). The arrival shape is unchanged either way.
  const l15cold = session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 15 });
  // The finale chamber has no E tile: tileBeneathElevator stays {0,0} and the arrival warp
  // (not riding the elevator) lands under the ladder-up at (19, 11).
  assert.deepEqual(l15cold.tileBeneathElevator, { x: 0, y: 0 });
  assert.deepEqual(l15cold.tileBeneathLadder, { x: 19, y: 11 });
  assert.equal(farmer.position.x, 19 * 64);
  assert.equal(farmer.position.y, 11 * 64);
  assert.equal(beacons().length, 0, 'an unlit F15 entry must seed no beacon light');
  // The %5 arm still fires on 15 (it is a multiple of 5): setElevatorLit paints tile 48 at the
  // brazier tile — the sprite coexists with the beacon registry light once it is lit.
  assert.equal(l15cold.getTileIndexAt(14, 6, 'Buildings', MINE_TILE_SHEET_ID), MINE_TILES.ELEVATOR_LIT);
  // Relight Beacon #3 in the bag (the shell's in-person relight writes exactly this flag), then
  // re-enter: a static light on the compiled ElevatorLightSpot (14, 6) — the absolute tier,
  // radius 7.5 (the M4 pin), repels, keyed on the shaft location. World furniture, never saved.
  session.state.beacons.mine = true;
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 15 });
  assert.equal(beacons().length, 1);
  assert.equal(beacons()[0].x, 14);
  assert.equal(beacons()[0].y, 6);
  assert.equal(beacons()[0].radius, 7.5);
  assert.equal(beacons()[0].tier, 'absolute');
  assert.equal(beacons()[0].repels, true);
  // A cached re-entry hits the same shaft and re-runs the seed — idempotent per tile, no duplicate.
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 15 });
  assert.equal(beacons().length, 1);
  // ADVANCE_DAY prunes every shaft light (pruneMineShaftLights — shafts are cache-only) but
  // never touches deepestMineLevel or the beacons bag; the next entry re-seeds from scratch.
  session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(
    session.state.night.lightRegistry.lights.filter((l) => /^UndergroundMine\d+$/.test(l.locationKey)).length,
    0,
  );
  assert.equal(session.state.deepestMineLevel, 15); // the checkpoints survive the day
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 15 });
  assert.equal(beacons().length, 1);
});

check('the elevator checkpoints are the permanent 5/10/15 rungs, unlocked by deepestMineLevel (M4 Chunk 4)', () => {
  // M4 replaces the source's every-multiple-of-5 floor list (up to the 120 ceiling,
  // GameLocation.cs L9806-9815) with three PERMANENT checkpoints. The demo's mine tops out at
  // floor 15 (the Finale Chamber — the host's fall clamp caps shaft falls there), so the list is
  // exactly [5, 10, 15]. `deepestMineLevel` is monotone per run (`enterMineLevel` Math.max) and is
  // never reset by the Cozy Fail State or `ADVANCE_DAY` — the elevator is permanent progress.
  assert.deepEqual(ELEVATOR_CHECKPOINTS, [5, 10, 15]);
  const floors = (deepestMineLevel) => getUnlockedElevatorFloors({ deepestMineLevel });
  assert.deepEqual(floors(0), []);
  assert.deepEqual(floors(4), []); // below floor 5: nothing selectable — the old menu's refusal floor
  assert.deepEqual(floors(5), [5]);
  assert.deepEqual(floors(9), [5]); // deepest 9: only floor 5 is reachable
  assert.deepEqual(floors(12), [5, 10]);
  assert.deepEqual(floors(15), [5, 10, 15]); // the top rung — the whole list
  assert.deepEqual(floors(120), [5, 10, 15]); // no rungs past the demo's floor 15
  assert.deepEqual(getUnlockedElevatorFloors({}), []); // a missing deepest reads as 0
  assert.deepEqual(getUnlockedElevatorFloors(null), []);
  assert.deepEqual(getUnlockedElevatorFloors({ deepestMineLevel: NaN }), []); // non-finite reads as 0
});

check('CHECK_ACTION exit switches to the Mine even with no farmer (warp skipped, key switched)', () => {
  resetStatics();
  const session = makeSession({ farmer: null }); // the spread overrides the stand-in default
  const mine = stardewDemoRuleset.factories.createMine();
  session.locations.set('Mine', mine);
  // Level 5 is the elevator floor; its U sits at (18, 3). With no farmer the entry warps nothing
  // but still generates, registers and activates the level — the switch happens farmer-or-not.
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 5 });
  assert.equal(session.activeLocationKey, 'UndergroundMine5');
  const exited = session.dispatch({ type: 'CHECK_ACTION', tileX: 18, tileY: 3 });
  assert.equal(exited, mine); // the entrance resolved — the follow-up could run
  assert.equal(session.activeLocationKey, 'Mine'); // the key switches even without a farmer
  assert.equal(session.activeLocation, mine);
  const events = session.drainEvents();
  assert.ok(events.some((e) => e.type === 'LOCATION_SWITCHED' && e.key === 'Mine'));
});

check('CHECK_ACTION on the entrance ladder-up (115) climbs out to the Overworld mine landing, not the old farm', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session } = makeHostSession(farmer);
  // The hollow world's unified overworld is the mine's home: the entrance exit lands on the
  // walkable tile north of the Mine Entrance Arch (`OVERWORLD_LANDMARKS.mineLanding`, overworld
  // (28, 93) — never on the arch's own step-on warp tile), the same tile KeyM's mine-toggle lifts
  // to (game.js).
  const overworld = new GameLocation('', 'Overworld');
  overworld.setMap(createStubMap({ width: 64, height: 64 }));
  session.locations.set(OVERWORLD_KEY, overworld);
  // The entrance hall's U sits at (14, 2) (`MINE_ENTRANCE`), (14, 3) is the standard arrival tile.
  session.dispatch({ type: 'WARP_LOCATION', key: 'Mine', x: 14, y: 3 });
  session.dispatch({ type: 'CHECK_ACTION', tileX: 14, tileY: 2 });
  assert.equal(session.activeLocationKey, OVERWORLD_KEY);
  assert.equal(session.activeLocation, overworld);
  assert.equal(farmer.position.x, OVERWORLD_LANDMARKS.mineLanding.x * 64);
  assert.equal(farmer.position.y, OVERWORLD_LANDMARKS.mineLanding.y * 64);
  assert.equal(OVERWORLD_LANDMARKS.mineLanding.x, 28);
  assert.equal(OVERWORLD_LANDMARKS.mineLanding.y, 93);
  assert.equal(farmer.facingDirection, FACING.UP); // up the woods trail, away from the arch (the arch warp is south)
  const events = session.drainEvents();
  assert.ok(events.some((e) => e.type === 'WARPED' && e.key === OVERWORLD_KEY));
});

// ---------------------------------------------------------------------------
// Step 4 — the host seams: registration, the character-map move, single-rollover day
// ---------------------------------------------------------------------------

check('registration seam: farm and mine are both registered and route through activeLocation', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session, farm, mine } = makeHostSession(farmer);
  assert.equal(session.activeLocation, farm); // the farm is the default active location
  assert.ok(farm.map !== null); // the stand-in farm carries a map
  assert.ok(mine.map !== null); // the entrance compiled its template
  assert.ok(session.locations.has('Farm') && session.locations.has('Mine'));
  session.dispatch({ type: 'SWITCH_LOCATION', key: 'Mine' });
  assert.equal(session.activeLocation, mine); // the mine routes as the active location
});

check('ADVANCE_DAY rolls every registered location exactly once, the farm included (Game1.cs L8411-8415)', () => {
  resetStatics();
  // Phase 5 removed the host-owned skip: one DayUpdate per location per day, and the farm is no
  // exception. Its `FarmWorld.dayUpdate` override (overnight sale + summary) IS the rollover, so
  // there is no host `advanceDay` call around it and nothing to double-count. The Mine rolls too.
  const { session, farm } = makeHostSession(farmerStandIn);
  let farmDayUpdates = 0;
  let seenDay = null;
  farm.dayUpdate = (day) => { farmDayUpdates++; seenDay = day; }; // spy: reached exactly once
  MineShaft.mushroomLevelsGeneratedToday.add(5); // the static Mine.dayUpdate clears
  const result = session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(result.day, 2);
  assert.equal(session.state.day, 2); // the shell counter moved
  assert.equal(farmDayUpdates, 1); // the farm rolled exactly once — no second, host-owned roll
  assert.equal(seenDay, 2); // the counter moves first: every location receives the NEW day
  assert.equal(result.farmSummary, null); // the stand-in farm's dayUpdate returns nothing
  assert.equal(MineShaft.mushroomLevelsGeneratedToday.size, 0); // the Mine rolled
});

check('single-rollover: one dispatch rolls the farm once and returns its day summary', () => {
  resetStatics();
  // The host's sleep path (game.js beginSleep) now dispatches ADVANCE_DAY and nothing else — no
  // separate farm roll — so the session's single dispatch must roll the farm exactly once. The
  // stand-in mirrors the FarmWorld shape: `advanceDay()` is the thin wrapper
  // `return this.dayUpdate(this.day + 1)`, and the override owns the overnight readout, which the
  // dispatch result carries back to the host.
  const farm = new GameLocation('', 'Farm');
  farm.setMap(createStubMap({ width: 20, height: 20 }));
  let dayUpdateCalls = 0;
  farm.day = 1;
  const summary = { grown: 3, ready: 1, dried: 0, sold: 2 }; // FarmWorld.dayUpdate's readout shape
  farm.dayUpdate = (day) => { dayUpdateCalls++; farm.day = day; return summary; };
  farm.advanceDay = () => farm.dayUpdate(farm.day + 1); // the FarmWorld wrapper shape
  const session = makeSession({ locations: new Map([['Farm', farm]]) });
  const result = session.dispatch({ type: 'ADVANCE_DAY' }); // the host's single sleep dispatch
  assert.equal(result.day, 2);
  assert.equal(result.farmSummary, summary); // the overnight readout rides the dispatch result
  assert.equal(farm.day, 2); // rolled exactly once
  assert.equal(dayUpdateCalls, 1); // dayUpdate ran once — there is no second roll to guard against
  assert.equal(session.state.day, 2); // the shell clock moved alongside
});

check('warp-back seam: leaving the mine returns the farmer to the farm map and the active location', () => {
  resetStatics();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session, farm, mine } = makeHostSession(farmer);
  // The mine trip: warp in (the character-map move above), then the sleep warp back.
  session.dispatch({ type: 'WARP_LOCATION', key: 'Mine', x: 23, y: 8 });
  assert.ok(mine.characters.includes(farmer));
  assert.equal(farmer.currentLocation, mine);
  // The host's sleep seam: roll the session, then warp the farmer home.
  session.dispatch({ type: 'ADVANCE_DAY' });
  session.dispatch({ type: 'WARP_LOCATION', key: 'Farm', x: 5, y: 5 });
  assert.equal(session.activeLocationKey, 'Farm');
  assert.equal(session.activeLocation, farm);
  assert.ok(farm.characters.includes(farmer));
  assert.ok(farm.farmers.includes(farmer)); // the alias stays live (same array as characters)
  assert.ok(!mine.characters.includes(farmer));
  assert.equal(farmer.currentLocation, farm);
});

// ---------------------------------------------------------------------------
// Phase 2 — engine decoupling: a generic bus a non-Stardew ruleset can drive,
// pub/sub that never steals the polled queue, and the null-location /
// detached-farmer fixes
// ---------------------------------------------------------------------------

check('engine independence: a pong ruleset drives the session with zero Stardew knowledge', () => {
  // The point of `engine/GameSession.js`: it knows nothing about mines or farmers. A minimal
  // ruleset — its own state factory and one command — runs on the same bus, and the built-in
  // `SWITCH_LOCATION` is there for every ruleset. Nothing here imports from `js/`.
  const pongRuleset = {
    id: 'pong',
    createState: () => ({ score: 0, rallies: 0 }),
    commands: {
      SERVE(command, session) {
        session.state.score += command.points ?? 1;
        session.state.rallies += 1;
        session.emit({ type: 'POINT', score: session.state.score });
        return session.state.score;
      },
    },
  };
  const session = new GameSession({ ruleset: pongRuleset });
  assert.equal(session.state.score, 0); // createState built the state bag
  assert.equal(session.dispatch({ type: 'SERVE', points: 1 }), 1);
  assert.equal(session.state.score, 1);
  assert.equal(session.state.rallies, 1);
  const events = session.drainEvents();
  assert.equal(events[0].type, 'POINT');
  assert.equal(events[0].score, 1);
  // The built-in location mechanics exist for every ruleset, Stardew or not.
  session.dispatch({ type: 'SWITCH_LOCATION', key: 'arena' });
  assert.equal(session.activeLocationKey, 'arena');
  assert.equal(session.activeLocation, null); // 'arena' was never registered
});

check('pub/sub: two listeners see every event, the queue still drains, and unsubscribe stops delivery', () => {
  resetStatics();
  const session = makeSession();
  const a = [];
  const b = [];
  const unsubA = session.onEvent((e) => a.push(e.type));
  session.onEvent((e) => b.push(e.type));

  session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 1, map: createStubMap() });
  // Both subscribers saw it live, whether or not anything drains.
  assert.deepEqual(a, ['MINE_LEVEL_GENERATED']);
  assert.deepEqual(b, ['MINE_LEVEL_GENERATED']);

  // Draining empties the queue for polling consumers WITHOUT re-notifying subscribers: a listener
  // never loses an event to the drain, and the drain never double-delivers.
  const drained = session.drainEvents();
  assert.equal(drained.length, 1);
  assert.deepEqual(a, ['MINE_LEVEL_GENERATED']); // unchanged by the drain
  assert.deepEqual(session.drainEvents(), []); // the queue is empty

  // Unsubscribe stops delivery for one listener only; the other keeps receiving.
  unsubA();
  session.dispatch({ type: 'SWITCH_LOCATION', key: 'Nowhere' });
  assert.deepEqual(a, ['MINE_LEVEL_GENERATED']); // unsubscribed: no new entries
  assert.deepEqual(b, ['MINE_LEVEL_GENERATED', 'LOCATION_SWITCHED']);
});

check('ADVANCE_DAY inside the mine detaches the farmer: currentLocation nulls and the active key clears', () => {
  resetStatics();
  // A day rolled over inside a shaft (the F2 panel's "Day +1"): the shaft is deleted, so the farmer
  // standing on it must be detached BEFORE the location goes — `currentLocation` must not dangle on
  // a removed location, and the active key must not point at a deleted shaft.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 1 });
  assert.equal(farmer.currentLocation, session.activeLocation); // standing in the shaft
  assert.ok(session.activeLocationKey.startsWith('UndergroundMine'));
  session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(farmer.currentLocation, null); // detached by removeCharacter (GameLocation L1057-1059)
  assert.equal(session.activeLocationKey, null); // the deleted shaft's key cleared
  assert.equal(session.activeLocation, null);
});

check('ADVANCE_DAY drops the shafts BEFORE the DayUpdate pass — clearActiveMines runs first (Game1.cs L7908 vs L8411)', () => {
  resetStatics();
  // The source's order: `clearActiveMines` (MineShaft.cs L4758-4765) is called from Game1.cs L7908,
  // before the per-location `DayUpdate` pass at L8411-8415 — an ephemeral shaft never gets a
  // `dayUpdate` for the day it is deleted on. A spy location proves the ordering: it records whether
  // the shaft is still registered when its own `dayUpdate` runs.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 1 });
  let shaftAliveDuringDayUpdate = null;
  const spy = {
    dayUpdate() {
      shaftAliveDuringDayUpdate = [...session.locations.keys()].some((key) => /^UndergroundMine\d+$/.test(key));
    },
  };
  session.locations.set('Spy', spy);
  session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(shaftAliveDuringDayUpdate, false); // the shafts were already gone when the spy rolled
  assert.equal(session.state.mineLevels.size, 0); // the cache dropped with them
});

check('GENERATE_MINE_LEVEL moves the farmer with the key switch, like enterMineLevel (Game1.cs L9694-9721)', () => {
  resetStatics();
  // The Debug Inspector activates generated levels through the same command bus: the character-map
  // move must ride with the key switch, or the farmer stays a member of the old location's map with
  // a stale `currentLocation`. Built the host way (farm + mine registered, farmer on the farm).
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const { session, farm } = makeHostSession(farmer);
  session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 7, map: createStubMap() });
  const shaft = session.activeLocation;
  assert.equal(session.activeLocationKey, 'MineShaft');
  assert.ok(!farm.characters.includes(farmer)); // out of the farm's map
  assert.ok(shaft.characters.includes(farmer)); // into the generated level's map
  assert.equal(farmer.currentLocation, shaft); // `currentLocation` follows the move
});

check('null-location USE_TOOL and BREAK_STONE skip cleanly with a *_SKIPPED event', () => {
  resetStatics();
  // With no active location there is nothing to swing at or break: the commands must not crash on a
  // null location — they skip and record why.
  const session = makeSession();
  assert.equal(session.activeLocation, null);
  const toolResult = session.dispatch({
    type: 'USE_TOOL',
    tool: { doFunction: () => 'never-called' },
    pixelX: 10,
    pixelY: 20,
  });
  assert.equal(toolResult, null); // skipped, not run
  const stoneResult = session.dispatch({ type: 'BREAK_STONE', stoneId: '343', tileX: 1, tileY: 2 });
  assert.equal(stoneResult, null); // skipped, not run
  const events = session.drainEvents();
  assert.deepEqual(events.map((e) => e.type), ['TOOL_USE_SKIPPED', 'STONE_BREAK_SKIPPED']);
  assert.equal(events[1].tileX, 1); // the break skip carries the tile it could not break
  assert.equal(events[1].tileY, 2);
});

// ---------------------------------------------------------------------------
// Phase 11.5 debris regressions — the two blocker fixes from the review, pinned end to end
// ---------------------------------------------------------------------------

check('regression: a generated mine runs the debris physics through the factory farmers alias alone', () => {
  resetStatics();
  // Blocker-1 pin: `wireDebrisSeams` (ruleset/index.js) gives every factory-built Mine/MineShaft the
  // `farmers = characters` alias (the FarmWorld.js L232 pattern) plus the `createDebrisItem`
  // stand-in, and GENERATE_MINE_LEVEL's character move (Game1.cs L9710-9721) pushes the farmer into
  // `characters` via addCharacter — so the alias carries him into the collection the debris physics
  // reads (`findBestPlayer`, the L660-663 frame gate) with no manual assignment anywhere. Without
  // the alias, `updateChunks` ends the frame at the empty-farmers gate and every dropped chunk
  // freezes: no bounce, no magnetism, no pickup.
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = makeSession({ farmer });
  const shaft = session.dispatch({ type: 'GENERATE_MINE_LEVEL', level: 3 });
  assert.equal(shaft.farmers, shaft.characters); // the alias — one array, two names
  assert.ok(shaft.farmers.includes(farmer)); // the membership the physics gate reads
  assert.equal(typeof shaft.createDebrisItem, 'function'); // the ItemRegistry.Create stand-in
  // CAVERN_A (level 3) carries copper nodes ('c' -> '751'); break the first one through the bus.
  let copper = null;
  for (const obj of shaft.objects.values()) {
    if (String(obj.itemId) === '751') {
      copper = obj;
      break;
    }
  }
  assert.ok(copper != null); // the template's copper node
  const nx = copper.tileLocation.x;
  const ny = copper.tileLocation.y;
  farmer.centerOnTile(nx, ny + 1); // stand directly below it so the scatter stays close
  const dropped = session.dispatch({ type: 'BREAK_STONE', stoneId: '751', tileX: nx, tileY: ny });
  assert.equal(dropped, true); // the copper arm answered experience > 0 (GameLocation.cs L15129)
  assert.equal(shaft.debris.length, 1); // the copper arm — one chunk carrying the stack (Q-120)
  const debris = shaft.debris[0];
  assert.equal(debris.itemId, '(O)378'); // copper (Object.cs L103)
  assert.ok(debris.item != null); // the wired hook built the ready-made item
  // Run the physics with nothing but the location's own update line — the host frame loop's call
  // (GameLocation.cs L4153). The 600 ms magnetism wait (Debris.cs L637-658) eats 38 frames at
  // 16 ms; the steer + pickup lands well inside the budget. A frozen chunk (the missing alias)
  // would leave `debris.length` at 1 for the whole budget.
  let frames = 0;
  while (shaft.debris.length > 0 && frames < 200) {
    shaft.updateDebris(0.016);
    frames++;
  }
  assert.equal(shaft.debris.length, 0); // collected — the chunk flew to the farmer and vanished
  const copperSlot = farmer.items.items.find((it) => it != null && it.qualifiedItemId === '(O)378');
  assert.ok(copperSlot != null); // the ore landed in the inventory
  assert.ok(copperSlot.stack >= 1); // ...in a stack of at least the base drop
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);