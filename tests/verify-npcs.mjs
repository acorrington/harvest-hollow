/**
 * verify-npcs.mjs — Milestone 3 headless checks for the townsfolk, their dialogue selector, the
 * daily routine machine, the errand bag and the serializer's Milestone-3 persistence arms.
 *
 * Everything here runs on plain Node with NO DOM: every module under test is headless by contract
 * (`js/npcs/`, `js/errands/` never touch the document), the world is the same procedural stub the
 * Milestone-1 suite builds (`buildHollowWorld()`), and the persistence round-trip drives a
 * farmer-less `GameSession` — the serializer's farmer arms are all null-guarded, so the state-only
 * `npcs`/`errands` payload round-trips cleanly (the same construction verify-persistence.mjs uses
 * for its NO_SAVE_MANAGER check).
 *
 * The contract this file exists to protect:
 *   - the four townsfolk carry the exact shape the shell reads: id/name/role/home/portrait, three
 *     routine anchors, FIVE non-empty dialogue pools, and a shop table (buy/sell/special) — Gideon's
 *     smelt furnace has the four ore+fuel recipes, Vance "teaches", Clara brews, Marge cooks.
 *   - `doorLockMinute` is the bell (1080) for every interior, and the Diner alone holds an hour past
 *     it (1140) when the Late-Night Kitchen errand is done.
 *   - `routineStateAt`/`routineAt`/`isIndoor` are half-open `[start, end)` windows with an
 *     out-of-range fall-through to `'indoor'`, and `routineAt` hands back the matching anchor.
 *   - `selectDialoguePool` is pure and its gate order IS the priority: lockedDoorKnock >
 *     firstMeeting > beaconReactions > preCurfewWarning > daytimeChatter; the daytime rotation is a
 *     negative-safe modulo; an empty pool answers `{ line: '', index: -1 }` rather than crashing.
 *   - `createStardewState` seeds `npcs` (four `{ met:false, rotation:0 }`) and `errands`
 *     (`{ completed:[], pinnedId:null }`), and the serializer round-trips both — including the
 *     deserializer's normalisation guards (met must be exactly `true`, rotation a non-negative
 *     integer, pinnedId a string or null), the conditional `taught` round-trip (the key rides only
 *     when the entry actually carries an array, and the payload carries a copy, never an alias),
 *     and the v1/v2 reset (a payload carrying neither key re-seeds both bags to the fresh seeds).
 *   - `ErrandManager` is all-or-nothing: a short inventory or an already-done errand consumes and
 *     grants nothing, with the exact reason strings; the rewards land on `farmer.money`/`items`; the
 *     perks read back through `hasPerk`/`perkLights`; `pinObjective`/`pinnedObjective` track the HUD
 *     objective; `faintPenalty` halves to 5% (cap 50g, 1 item) under the Reinforced Watch perk.
 *   - every one of the twelve routine anchor tiles (4 townsfolk x 3 states) is walkable in its
 *     location — the shell parks an `NpcActor` there, so a blocked anchor would strand a townsfolk.
 */

import assert from 'node:assert/strict';

import {
  buildHollowWorld,
} from '../games/harvest-hollow/world/hollowWorld.js';
import { SIM_TILE } from '../games/harvest-hollow/constants.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { GameSession } from '../engine/GameSession.js';
import {
  SAVE_GAME_TAG,
  SAVE_GAME_VERSION,
} from '../games/harvest-hollow/ruleset/serializer.js';
import { createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import { Farmer } from '../js/characters/Farmer.js';
import { Hoe } from '../js/tools/Tool.js';

import {
  TOWNSFOLK,
  TOWNSFOLK_IDS,
  doorLockMinute,
  isIndoorAt,
  ERRAND_START_MINUTE,
  INDOOR_START_MINUTE,
  DAY_END_MINUTE,
  DINER_PERK_LOCK_MINUTE,
  ITEM_TORCH,
  ITEM_WOOD,
  ITEM_COAL,
  ITEM_COPPER_ORE,
  ITEM_IRON_ORE,
  ITEM_COPPER_BAR,
  ITEM_IRON_BAR,
  ITEM_LANTERN_OIL,
  ITEM_TURNIP,
  ITEM_TURNIP_SEEDS,
  ITEM_GOLDEN_SQUASH,
  ITEM_DUSK_TONIC,
  ITEM_SHADOW_DUST,
  ITEM_STONE,
  ITEM_PARSNIP,
  ITEM_DINER_STEW,
  ITEM_SUN_FLAX,
} from '../js/npcs/townsfolkData.js';
import {
  routineAt,
  routineStateAt,
  isIndoor,
  ROUTINE_RESET_MINUTE,
} from '../js/npcs/NpcRoutine.js';
import {
  POOL_PRIORITY,
  isPreCurfewHour,
  selectDialoguePool,
} from '../js/npcs/selectDialoguePool.js';
import {
  createErrandState,
  isComplete,
  canComplete,
  completeErrand,
  hasPerk,
  perkLights,
  pinObjective,
  pinnedObjective,
  faintPenalty,
} from '../js/errands/ErrandManager.js';
import { OVERWORLD_KEY, OVERWORLD_ORIGINS, OVERWORLD_PERK_LIGHTS } from '../js/world/overworld.js';
import {
  ERRANDS,
  ERRAND_IDS,
  PASS_OUT_PENALTY,
} from '../js/errands/errandDefs.js';
import {
  buyItem,
  sellItem,
  craftSpecial,
  canCraft,
  buyRows,
  sellRows,
} from '../js/shops/ShopLogic.js';
import { hasRoomForOutputs } from '../js/items/InventoryOps.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message.split('\n').join('\n      ')}`);
  }
}

/** The five dialogue pool keys every townsfolk must carry. */
const DIALOGUE_POOLS = ['firstMeeting', 'daytime', 'preCurfew', 'lockedDoorKnock', 'beacon'];

// ---------------------------------------------------------------------------
// The townsfolk data shape
// ---------------------------------------------------------------------------

check('TOWNSFOLK carries exactly the four ids, in meeting order', () => {
  assert.deepEqual([...TOWNSFOLK_IDS], ['gideon', 'clara', 'vance', 'marge']);
  assert.deepEqual(Object.keys(TOWNSFOLK), [...TOWNSFOLK_IDS]);
  for (const id of TOWNSFOLK_IDS) {
    assert.ok(TOWNSFOLK[id], `TOWNSFOLK is missing '${id}'`);
    assert.equal(TOWNSFOLK[id].id, id);
    assert.equal(TOWNSFOLK[id].portrait, id, `${id}: portrait key must match the id`);
    assert.equal(typeof TOWNSFOLK[id].name, 'string');
    assert.equal(typeof TOWNSFOLK[id].role, 'string');
    assert.equal(typeof TOWNSFOLK[id].home, 'string');
  }
});

check('every townsfolk has five non-empty dialogue pools of non-empty lines', () => {
  for (const id of TOWNSFOLK_IDS) {
    const dialogue = TOWNSFOLK[id].dialogue;
    assert.ok(dialogue, `${id}: no dialogue table`);
    for (const pool of DIALOGUE_POOLS) {
      const lines = dialogue[pool];
      assert.ok(Array.isArray(lines) && lines.length > 0, `${id}.${pool}: must be a non-empty array`);
      for (const line of lines) {
        assert.equal(typeof line, 'string');
        assert.ok(line.length > 0, `${id}.${pool}: a line is empty`);
      }
    }
  }
});

check('every townsfolk has three routine anchors with a location and a tile', () => {
  for (const id of TOWNSFOLK_IDS) {
    const routine = TOWNSFOLK[id].routine;
    assert.ok(routine, `${id}: no routine table`);
    for (const state of ['work', 'errand', 'indoor']) {
      const anchor = routine[state];
      assert.ok(anchor, `${id}: no '${state}' anchor`);
      assert.equal(typeof anchor.location, 'string');
      assert.equal(Number.isInteger(anchor.tile.x), true, `${id}.${state}: tile.x must be an integer`);
      assert.equal(Number.isInteger(anchor.tile.y), true, `${id}.${state}: tile.y must be an integer`);
    }
    // The errand anchor is always out on the unified Overworld's town cluster (Milestone 8); the
    // work/indoor anchors are at the home building.
    assert.equal(routine.errand.location, OVERWORLD_KEY, `${id}: the midday anchor is the Overworld`);
    assert.equal(routine.work.location, TOWNSFOLK[id].home, `${id}: the work anchor is the home`);
    assert.equal(routine.indoor.location, TOWNSFOLK[id].home, `${id}: the indoor anchor is the home`);
  }
});

check('shop tables: Gideon smelts (4 recipes), Vance teaches, Clara brews, Marge cooks', () => {
  for (const id of TOWNSFOLK_IDS) {
    const shop = TOWNSFOLK[id].shop;
    assert.ok(shop, `${id}: no shop table`);
    assert.equal(typeof shop.buy, 'object');
    assert.equal(typeof shop.sell, 'object');
    assert.ok(shop.special, `${id}: no special (craft/teach) table`);
    assert.equal(typeof shop.special.id, 'string');
    assert.equal(typeof shop.special.label, 'string');
    assert.ok(Array.isArray(shop.special.recipes) && shop.special.recipes.length > 0, `${id}: no recipes`);
  }

  // Gideon — the smelting furnace: copper/iron x coal/wood, four recipes, one bar out.
  const gideon = TOWNSFOLK.gideon.shop;
  assert.equal(gideon.special.id, 'smelt');
  assert.equal(gideon.special.recipes.length, 4, 'Gideon smelts four ways');
  assert.equal(gideon.buy[ITEM_TORCH], 30, 'Gideon sells torches');
  assert.equal(gideon.sell[ITEM_COPPER_ORE], 40);
  assert.equal(gideon.sell[ITEM_IRON_ORE], 75);
  assert.equal(gideon.sell[ITEM_COAL], 60);
  assert.equal(gideon.sell[ITEM_COPPER_BAR], 90);
  assert.equal(gideon.sell[ITEM_IRON_BAR], 180);
  const copperCoal = gideon.special.recipes.find((r) => r.id === 'copper-coal');
  assert.ok(copperCoal, 'Gideon has the copper+coal recipe');
  assert.equal(copperCoal.inputs[ITEM_COPPER_ORE], 5);
  assert.equal(copperCoal.inputs[ITEM_COAL], 1);
  assert.equal(copperCoal.output[ITEM_COPPER_BAR], 1);

  // Vance — teaches rather than crafts, and buys nothing.
  assert.equal(TOWNSFOLK.vance.shop.special.id, 'teach');
  assert.deepEqual(Object.keys(TOWNSFOLK.vance.shop.sell), [], 'Vance buys nothing');

  // Clara — the three Milestone-3 brews plus the two Milestone-5 presses (sun-flax and raw amber
  // each feed the oil economy a second way; the golden-squash amber arm stays as M3 pinned it).
  assert.equal(TOWNSFOLK.clara.shop.special.id, 'brew');
  assert.equal(TOWNSFOLK.clara.shop.special.recipes.length, 5, 'Clara brews and presses five ways');
  const sunFlaxPress = TOWNSFOLK.clara.shop.special.recipes.find((r) => r.id === 'sun-flax-press');
  assert.ok(sunFlaxPress, 'Clara has the sun-flax pressing');
  assert.equal(sunFlaxPress.inputs[ITEM_SUN_FLAX], 2);
  assert.equal(sunFlaxPress.output[ITEM_LANTERN_OIL], 1);

  // Marge — two cooks.
  assert.equal(TOWNSFOLK.marge.shop.special.id, 'cook');
  assert.equal(TOWNSFOLK.marge.shop.special.recipes.length, 2);
});

check('doorLockMinute: the bell for every interior, the Diner an hour past it with the perk', () => {
  assert.equal(INDOOR_START_MINUTE, 1080);
  assert.equal(DINER_PERK_LOCK_MINUTE, 1140);
  assert.equal(doorLockMinute('Diner', false), 1080, 'the Diner locks at the bell by default');
  assert.equal(doorLockMinute('Diner', true), 1140, 'the perk holds the Diner an hour past the bell');
  for (const key of ['Forge', 'Apothecary', 'Watchtower', 'Farmhouse']) {
    assert.equal(doorLockMinute(key, false), 1080, `${key} locks at the bell`);
    assert.equal(doorLockMinute(key, true), 1080, `${key} is unaffected by the Diner perk`);
  }
});

check('isIndoorAt: from the bell onward, matching the routine door-lock instant', () => {
  const gideon = TOWNSFOLK.gideon;
  assert.equal(isIndoorAt(gideon, INDOOR_START_MINUTE - 1), false);
  assert.equal(isIndoorAt(gideon, INDOOR_START_MINUTE), true);
  assert.equal(isIndoorAt(gideon, DAY_END_MINUTE - 1), true);
});

// ---------------------------------------------------------------------------
// The routine machine — half-open windows and the out-of-range fall-through
// ---------------------------------------------------------------------------

check('routineStateAt: half-open [start, end) windows with an indoor fall-through', () => {
  assert.equal(ERRAND_START_MINUTE, 720);
  assert.equal(DAY_END_MINUTE, 1560);
  // work: 360..719
  assert.equal(routineStateAt(360), 'work');
  assert.equal(routineStateAt(719), 'work');
  // errand: 720..1079 (noon is already errand)
  assert.equal(routineStateAt(720), 'errand');
  assert.equal(routineStateAt(1079), 'errand');
  // indoor: 1080..1559 (the bell is already indoor)
  assert.equal(routineStateAt(1080), 'indoor');
  assert.equal(routineStateAt(1559), 'indoor');
  // out of range — before dawn and after pass-out both fall through to indoor
  assert.equal(routineStateAt(0), 'indoor');
  assert.equal(routineStateAt(359), 'indoor');
  assert.equal(routineStateAt(1560), 'indoor');
  assert.equal(routineStateAt(2000), 'indoor');
});

check('routineAt: hands back the matching anchor for the state at a minute', () => {
  const gideon = TOWNSFOLK.gideon;
  const morning = routineAt(gideon, 400);
  assert.equal(morning.state, 'work');
  assert.equal(morning.location, 'Forge');
  assert.deepEqual(morning.tile, { x: 6, y: 3 });

  const noon = routineAt(gideon, 800);
  assert.equal(noon.state, 'errand');
  assert.equal(noon.location, OVERWORLD_KEY);
  assert.deepEqual(noon.tile, {
    x: OVERWORLD_ORIGINS.crossroads.x + 15,
    y: OVERWORLD_ORIGINS.crossroads.y + 15,
  });

  const night = routineAt(gideon, 1200);
  assert.equal(night.state, 'indoor');
  assert.equal(night.location, 'Forge');
  assert.deepEqual(night.tile, { x: 7, y: 5 });

  // routineAt must not hand back a shared/mutable anchor object — the tile is a fresh copy.
  assert.notEqual(morning.tile, gideon.routine.work.tile);
});

check('isIndoor / ROUTINE_RESET_MINUTE: the bell is the indoor instant, pass-out resets the day', () => {
  assert.equal(isIndoor(1079), false);
  assert.equal(isIndoor(1080), true);
  assert.equal(isIndoor(1560), true);
  assert.equal(ROUTINE_RESET_MINUTE, DAY_END_MINUTE);
});

// ---------------------------------------------------------------------------
// The dialogue selector — priority, rotation, purity
// ---------------------------------------------------------------------------

check('POOL_PRIORITY is the settled gate order', () => {
  assert.deepEqual([...POOL_PRIORITY], [
    'lockedDoorKnock',
    'remembers', // M16 (Q-194): echo-cycle first conversation (Marge on New Game+), above firstMeeting
    'firstMeeting',
    'beaconReactions',
    'afterBeacon', // M11 (Q-188): two-day afterglow pool sits just below near-beacon reactions
    'preCurfewWarning', // M12 (Q-189): the amber-hour warning still beats the state pools
    'wailerNight', // M12 state commentary (Wailer > rain > harvest > Beacons lit) alternates with daytime
    'weather',
    'harvest',
    'beaconLit',
    'daytimeChatter',
  ]);
});

check('isPreCurfewHour: the amber hour [960, 1080) is half-open', () => {
  assert.equal(isPreCurfewHour(959), false);
  assert.equal(isPreCurfewHour(960), true);
  assert.equal(isPreCurfewHour(1079), true);
  assert.equal(isPreCurfewHour(1080), false);
});

check('selectDialoguePool: the first gate that passes in priority order wins', () => {
  const gideon = TOWNSFOLK.gideon;
  // lockedDoorKnock beats everything, even a first meeting.
  let answer = selectDialoguePool(gideon, { minute: 400, lockedDoor: true, met: false });
  assert.equal(answer.pool, 'lockedDoorKnock');
  assert.equal(answer.line, gideon.dialogue.lockedDoorKnock[0]);
  // firstMeeting beats beacon/preCurfew/daytime when not locked.
  answer = selectDialoguePool(gideon, { minute: 400, met: false, nearBeacon: true });
  assert.equal(answer.pool, 'firstMeeting');
  // beaconReactions beats preCurfew/daytime once met.
  answer = selectDialoguePool(gideon, { minute: 400, met: true, nearBeacon: true });
  assert.equal(answer.pool, 'beaconReactions');
  // M11: afterBeacon (two-day relight afterglow) beats preCurfew/daytime but yields to near-beacon.
  answer = selectDialoguePool(gideon, { minute: 1000, met: true, afterBeacon: true });
  assert.equal(answer.pool, 'afterBeacon');
  answer = selectDialoguePool(gideon, { minute: 400, met: true, nearBeacon: true, afterBeacon: true });
  assert.equal(answer.pool, 'beaconReactions');
  answer = selectDialoguePool(gideon, { minute: 400, met: false, afterBeacon: true });
  assert.equal(answer.pool, 'firstMeeting');
  // preCurfewWarning beats daytime chatter in the amber hour.
  answer = selectDialoguePool(gideon, { minute: 1000, met: true, nearBeacon: false });
  assert.equal(answer.pool, 'preCurfewWarning');
  // daytimeChatter is the fall-through.
  answer = selectDialoguePool(gideon, { minute: 400, met: true, nearBeacon: false });
  assert.equal(answer.pool, 'daytimeChatter');
});

check('selectDialoguePool: the daytime rotation is a negative-safe modulo', () => {
  const gideon = TOWNSFOLK.gideon;
  const lines = gideon.dialogue.daytime;
  const n = lines.length;
  for (let r = 0; r < n; r++) {
    const answer = selectDialoguePool(gideon, { minute: 400, met: true, rotation: r });
    assert.equal(answer.pool, 'daytimeChatter');
    assert.equal(answer.index, r);
    assert.equal(answer.line, lines[r]);
  }
  // Wraps and goes negative-safe.
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, rotation: n }).index, 0);
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, rotation: -1 }).index, n - 1);
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, rotation: -2 }).index, n - 2);
});

check('selectDialoguePool: pure — it mutates neither the npc nor the context', () => {
  const gideon = TOWNSFOLK.gideon;
  const context = { minute: 400, met: true, nearBeacon: false, rotation: 1 };
  const contextBefore = JSON.stringify(context);
  const npcBefore = JSON.stringify(gideon);
  selectDialoguePool(gideon, context);
  assert.equal(JSON.stringify(context), contextBefore, 'the context must be untouched');
  assert.equal(JSON.stringify(gideon), npcBefore, 'the npc must be untouched');
});

check('selectDialoguePool: an empty pool answers { line: "", index: -1 } rather than crashing', () => {
  const stubNpc = { dialogue: { daytime: [] } };
  const answer = selectDialoguePool(stubNpc, { minute: 400, met: true });
  assert.equal(answer.pool, 'daytimeChatter');
  assert.equal(answer.line, '');
  assert.equal(answer.index, -1);
  assert.deepEqual(answer.lines, []);
});

// ---------------------------------------------------------------------------
// State seeding + the serializer's Milestone-3 arms
// ---------------------------------------------------------------------------

check('createStardewState seeds four townsfolk flags and a fresh errand bag', () => {
  const session = new GameSession({ ruleset: stardewDemoRuleset });
  const { npcs, errands } = session.state;
  assert.deepEqual(Object.keys(npcs), [...TOWNSFOLK_IDS]);
  for (const id of TOWNSFOLK_IDS) {
    assert.deepEqual(npcs[id], { met: false, rotation: 0 }, `${id} must start unmet`);
  }
  assert.deepEqual(errands, { completed: [], pinnedId: null });
});

check('the serializer round-trips npcs and errands through a farmer-less session', () => {
  assert.equal(SAVE_GAME_VERSION, 8, 'the save schema must be at v8 (M9: stations bag; Q-166: overworld scenery)');
  assert.equal(SAVE_GAME_TAG, 'harvest-hollow');

  const source = new GameSession({ ruleset: stardewDemoRuleset });
  source.state.npcs.gideon = { met: true, rotation: 2 };
  source.state.npcs.vance = { met: true, rotation: 0 };
  source.state.errands.completed = ['firstLight'];
  source.state.errands.pinnedId = 'roadsideLamps';

  const payload = source.exportSnapshot();
  assert.equal(payload.game, SAVE_GAME_TAG);
  assert.equal(payload.version, SAVE_GAME_VERSION);

  const target = new GameSession({ ruleset: stardewDemoRuleset });
  target.importSnapshot(payload); // must not throw: validate passed and deserialize ran
  assert.ok(
    target.drainEvents().some((e) => e.type === 'SNAPSHOT_IMPORTED'),
    'a valid import must emit the canonical SNAPSHOT_IMPORTED event',
  );
  assert.deepEqual(target.state.npcs.gideon, { met: true, rotation: 2 });
  assert.deepEqual(target.state.npcs.vance, { met: true, rotation: 0 });
  // A townsfolk the payload never names keeps its fresh seed.
  assert.deepEqual(target.state.npcs.clara, { met: false, rotation: 0 });
  assert.deepEqual(target.state.errands, { completed: ['firstLight'], pinnedId: 'roadsideLamps' });
});

check('the deserializer normalises corrupt npcs/errands payloads (met===true, rotation>=0 int, pinnedId string|null)', () => {
  const source = new GameSession({ ruleset: stardewDemoRuleset });
  const payload = source.exportSnapshot();
  // Corrupt the payload's Milestone-3 arms, then import: the guards must normalise, not throw.
  payload.state.npcs.gideon = { met: 'yes', rotation: 2.7 };
  payload.state.npcs.clara = { met: true, rotation: -3, taught: 'not-an-array' };
  payload.state.errands = { completed: 'not-an-array', pinnedId: 42 };

  const target = new GameSession({ ruleset: stardewDemoRuleset });
  target.importSnapshot(payload); // the guards must normalise, not throw
  assert.equal(target.state.npcs.gideon.met, false, 'met must be exactly true, not a truthy string');
  assert.equal(target.state.npcs.gideon.rotation, 0, 'a non-integer rotation normalises to 0');
  assert.equal(target.state.npcs.clara.met, true);
  assert.equal(target.state.npcs.clara.rotation, 0, 'a negative rotation normalises to 0');
  assert.equal('taught' in target.state.npcs.clara, false, 'a non-array taught must not restore the key');
  assert.deepEqual(target.state.errands.completed, [], 'a non-array completed list leaves the fresh seed');
  assert.equal(target.state.errands.pinnedId, null, 'a non-string pinnedId unpins');
});

check('the serializer round-trips `taught` conditionally: the key rides only when an entry carries an array', () => {
  const source = new GameSession({ ruleset: stardewDemoRuleset });
  source.state.npcs.vance = { met: true, rotation: 1, taught: ['torch', 'ward-post'] };
  source.state.npcs.gideon = { met: true, rotation: 2 };

  const payload = source.exportSnapshot();
  assert.deepEqual(payload.state.npcs.vance.taught, ['torch', 'ward-post'], 'the learned list rides the payload');
  assert.equal('taught' in payload.state.npcs.gideon, false, 'a taught-less entry must not carry the key');
  // The payload carries a COPY: mutating the live list after the export cannot reach a saved save.
  source.state.npcs.vance.taught.push('late');
  assert.deepEqual(payload.state.npcs.vance.taught, ['torch', 'ward-post'], 'the payload must not alias the live list');

  const target = new GameSession({ ruleset: stardewDemoRuleset });
  target.importSnapshot(payload);
  assert.deepEqual(target.state.npcs.vance, { met: true, rotation: 1, taught: ['torch', 'ward-post'] });
  assert.equal('taught' in target.state.npcs.gideon, false, 'a taught-less payload entry must not grow the key');
});

check('a dirty v3 load never leaks taught or dirty errand fields: entries are rebuilt, never mutated in place', () => {
  // The target is DIRTY: Vance carries a taught list Gideon carries a stale taught-less entry that
  // a previous mid-run mutation made dirty, and the errand bag has a completed list. The payload is
  // a v3 export whose Vance entry carries NO taught key and whose errands carry a non-array completed.
  const source = new GameSession({ ruleset: stardewDemoRuleset });
  source.state.npcs.vance = { met: true, rotation: 1 }; // taught-less on purpose
  source.state.npcs.gideon = { met: true, rotation: 2, taught: ['ward-post'] };
  const payload = source.exportSnapshot();
  payload.state.errands = { completed: 'not-an-array', pinnedId: 'firstLight' };

  const target = new GameSession({ ruleset: stardewDemoRuleset });
  target.state.npcs.vance = { met: false, rotation: 0, taught: ['torch', 'ward-post'] }; // dirty live taught
  target.state.errands.completed = ['lateNightKitchen']; // dirty live list
  target.importSnapshot(payload);

  // Vance is named by the payload but carries no taught: the rebuilt entry must NOT keep the live
  // dirty taught list (the round-2 in-place mutation bug).
  assert.deepEqual(target.state.npcs.vance, { met: true, rotation: 1 });
  assert.equal('taught' in target.state.npcs.vance, false, 'an omitted taught must not survive a dirty load');
  // Gideon's taught rides normally.
  assert.deepEqual(target.state.npcs.gideon, { met: true, rotation: 2, taught: ['ward-post'] });
  // A townsfolk the payload never names keeps its FRESH seed, not the target's dirty state.
  assert.deepEqual(target.state.npcs.clara, { met: false, rotation: 0 });
  assert.equal('taught' in target.state.npcs.clara, false);
  // The errand bag restores both fields unconditionally: the non-array completed resets to [].
  assert.deepEqual(target.state.errands.completed, [], 'a non-array completed must not keep the dirty live list');
  assert.equal(target.state.errands.pinnedId, 'firstLight');
});

check('a v1/v2 payload resets npcs and errands: neither key rides the old schema, so both bags re-seed', () => {
  const source = new GameSession({ ruleset: stardewDemoRuleset });
  source.state.npcs.gideon = { met: true, rotation: 2, taught: ['torch'] };
  source.state.errands.completed = ['firstLight'];
  source.state.errands.pinnedId = 'roadsideLamps';

  const payload = source.exportSnapshot();
  const v1 = JSON.parse(JSON.stringify(payload)); // a deep copy: the spread would share nested state
  v1.version = 1;
  delete v1.state.npcs;
  delete v1.state.errands;

  // The target is DIRTY first, so the reset is proven: a mid-run load must not leak the current
  // run's meetings, lessons or errands into an old save's world.
  const target = new GameSession({ ruleset: stardewDemoRuleset });
  target.state.npcs.gideon = { met: true, rotation: 3, taught: ['ward-post'] };
  target.state.errands.completed = ['lateNightKitchen'];
  target.state.errands.pinnedId = 'reinforcedWatch';
  target.importSnapshot(v1);
  for (const id of TOWNSFOLK_IDS) {
    assert.deepEqual(target.state.npcs[id], { met: false, rotation: 0 }, `${id} must re-seed unmet`);
  }
  assert.equal('taught' in target.state.npcs.gideon, false, 'the reset must not carry a stale taught list');
  assert.deepEqual(target.state.errands, { completed: [], pinnedId: null }, 'the errand bag must re-seed');
});

// ---------------------------------------------------------------------------
// The errand manager — all-or-nothing completion, rewards, perks, pinning, penalty
// ---------------------------------------------------------------------------

/** A bare headless farmer with an empty inventory and no gold. */
function makeFarmer() {
  return new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
}

/** How many of an item id the farmer carries, summed across stacks. */
function countItem(farmer, itemId) {
  let have = 0;
  for (const item of farmer.items.items) {
    if (item != null && item.qualifiedItemId === itemId) have += item.stack;
  }
  return have;
}

/** Give the farmer a stack of an item. */
function give(farmer, itemId, stack) {
  farmer.addItemToInventory(createDebrisItem(itemId, stack));
}

check('ERRANDS carries the four jobs with inputs, rewards and perks', () => {
  assert.deepEqual([...ERRAND_IDS], ['firstLight', 'roadsideLamps', 'lateNightKitchen', 'reinforcedWatch']);
  assert.deepEqual(Object.keys(ERRANDS), [...ERRAND_IDS]);
  assert.equal(ERRANDS.firstLight.rewards.gold, 50);
  assert.equal(ERRANDS.firstLight.perk, null);
  assert.equal(ERRANDS.roadsideLamps.perk, 'roadsideLamps');
  assert.equal(ERRANDS.lateNightKitchen.perk, 'lateNightKitchen');
  assert.equal(ERRANDS.reinforcedWatch.perk, 'reinforcedWatch');
  assert.equal(PASS_OUT_PENALTY.baseGoldFraction, 0.10);
  assert.equal(PASS_OUT_PENALTY.baseGoldCap, 100);
  assert.equal(PASS_OUT_PENALTY.baseItemLoss, 2);
  assert.equal(PASS_OUT_PENALTY.reinforcedGoldFraction, 0.05);
  assert.equal(PASS_OUT_PENALTY.reinforcedGoldCap, 50);
  assert.equal(PASS_OUT_PENALTY.reinforcedItemLoss, 1);
});

check('createErrandState / isComplete: a fresh bag is empty, completion is membership', () => {
  const errands = createErrandState();
  assert.deepEqual(errands, { completed: [], pinnedId: null });
  assert.equal(isComplete(errands, 'firstLight'), false);
  errands.completed.push('firstLight');
  assert.equal(isComplete(errands, 'firstLight'), true);
});

check('canComplete: the board gate — unknown, already-done and short all answer false', () => {
  const errands = createErrandState();
  const farmer = makeFarmer();
  assert.equal(canComplete(errands, 'no-such-errand', farmer), false, 'an unknown errand never completes');
  assert.equal(canComplete(errands, 'firstLight', farmer), false, 'no wood yet');
  give(farmer, ITEM_WOOD, 10);
  assert.equal(canComplete(errands, 'firstLight', farmer), true, 'ten wood affords First Light');
  errands.completed.push('firstLight');
  assert.equal(canComplete(errands, 'firstLight', farmer), false, 'an already-done errand is gated');
});

check('completeErrand: a short inventory consumes and grants nothing', () => {
  const errands = createErrandState();
  const farmer = makeFarmer();
  give(farmer, ITEM_WOOD, 5); // one short of the ten
  const result = completeErrand(errands, 'firstLight', farmer, createDebrisItem);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'Not enough materials.');
  assert.equal(countItem(farmer, ITEM_WOOD), 5, 'the wood must be untouched');
  assert.equal(farmer.money, 0, 'no gold granted');
  assert.deepEqual(errands.completed, [], 'nothing marked done');
});

check('completeErrand: an unknown errand and an already-done errand are refused', () => {
  const errands = createErrandState();
  const farmer = makeFarmer();
  give(farmer, ITEM_WOOD, 10);
  assert.equal(completeErrand(errands, 'no-such-errand', farmer, createDebrisItem).reason, 'No such errand.');
  const first = completeErrand(errands, 'firstLight', farmer, createDebrisItem);
  assert.equal(first.ok, true);
  assert.equal(completeErrand(errands, 'firstLight', farmer, createDebrisItem).reason, 'That errand is already done.');
  // The refused re-run must not consume or grant again.
  assert.equal(farmer.money, 50, 'gold granted exactly once');
  assert.equal(countItem(farmer, ITEM_WOOD), 0, 'wood consumed exactly once');
});

check('completeErrand: First Light consumes 10 wood, pays 50g, grants 2 torches', () => {
  const errands = createErrandState();
  const farmer = makeFarmer();
  give(farmer, ITEM_WOOD, 10);
  const result = completeErrand(errands, 'firstLight', farmer, createDebrisItem);
  assert.equal(result.ok, true);
  assert.equal(result.errandId, 'firstLight');
  assert.equal(result.gold, 50);
  assert.equal(result.perk, null);
  assert.deepEqual(result.granted, [{ itemId: ITEM_TORCH, stack: 2 }]);
  assert.equal(farmer.money, 50);
  assert.equal(countItem(farmer, ITEM_WOOD), 0, 'the wood is spent');
  assert.equal(countItem(farmer, ITEM_TORCH), 2, 'two torches land');
  assert.equal(isComplete(errands, 'firstLight'), true);
});

check('hasPerk / perkLights: the Roadside Lamps perk seeds three lamps, and only with the perk', () => {
  const errands = createErrandState();
  assert.equal(hasPerk(errands, 'roadsideLamps'), false);
  assert.deepEqual([...perkLights(errands)], [], 'no lamps without the perk');
  errands.completed.push('roadsideLamps');
  assert.equal(hasPerk(errands, 'roadsideLamps'), true);
  const lamps = perkLights(errands);
  assert.equal(lamps.length, 3, 'three permanent streetlamps');
  assert.deepEqual(
    lamps.map((l) => [l.key, l.x, l.y, l.radius]),
    OVERWORLD_PERK_LIGHTS.map((l) => [l.key, l.x, l.y, l.radius]),
  );
  assert.deepEqual(
    lamps.map((l) => [l.key, l.x, l.y, l.radius]),
    [[OVERWORLD_KEY, 46, 20, 7.0], [OVERWORLD_KEY, 50, 18, 7.0], [OVERWORLD_KEY, 55, 55, 7.0]],
  );
  // A different perk does not light the lamps.
  assert.equal(hasPerk(createErrandState(), 'lateNightKitchen'), false);
});

check('pinObjective / pinnedObjective: one pin at a time, unknown ids refused, null unpins', () => {
  const errands = createErrandState();
  assert.equal(pinnedObjective(errands), null);
  assert.equal(pinObjective(errands, 'firstLight'), true);
  assert.equal(pinnedObjective(errands), 'firstLight');
  // Pinning replaces the previous pin.
  assert.equal(pinObjective(errands, 'roadsideLamps'), true);
  assert.equal(pinnedObjective(errands), 'roadsideLamps');
  // An unknown id is refused and leaves the pin alone.
  assert.equal(pinObjective(errands, 'no-such-errand'), false);
  assert.equal(pinnedObjective(errands), 'roadsideLamps');
  // Null unpins.
  assert.equal(pinObjective(errands, null), true);
  assert.equal(pinnedObjective(errands), null);
});

check('faintPenalty: 10% capped at 100g/2 items at base, 5% capped at 50g/1 item under the perk', () => {
  const fresh = createErrandState();
  assert.deepEqual(faintPenalty(fresh, 1000), { gold: 100, items: 2 }); // floor(100), at the cap
  assert.deepEqual(faintPenalty(fresh, 333), { gold: 33, items: 2 }); // floor(33.3), under the cap
  assert.deepEqual(faintPenalty(fresh, 2000), { gold: 100, items: 2 }, 'the base cap holds past 1000g');
  assert.deepEqual(faintPenalty(fresh, 100000), { gold: 100, items: 2 }, 'the base cap holds at any gold');
  assert.deepEqual(faintPenalty(fresh, 0), { gold: 0, items: 2 }, 'zero gold loses zero gold');

  const reinforced = createErrandState();
  reinforced.completed.push('reinforcedWatch');
  assert.deepEqual(faintPenalty(reinforced, 1000), { gold: 50, items: 1 }); // floor(50), at the cap
  assert.deepEqual(faintPenalty(reinforced, 300), { gold: 15, items: 1 }); // under the cap
  assert.deepEqual(faintPenalty(reinforced, 100000), { gold: 50, items: 1 }, 'the cap holds at any gold');
});

// ---------------------------------------------------------------------------
// ShopLogic — the buy / sell / craft arithmetic behind the NPC counters
// ---------------------------------------------------------------------------

check('ShopLogic rows: buyRows/sellRows mirror the table order, and every shop carries its table', () => {
  for (const id of TOWNSFOLK_IDS) {
    const shop = TOWNSFOLK[id].shop;
    assert.ok(shop != null, `${id} must carry a shop table`);
    assert.deepEqual(
      buyRows(shop).map((r) => [r.itemId, r.price]),
      Object.entries(shop.buy),
      `${id}: buy rows mirror the table in order`,
    );
    assert.deepEqual(
      sellRows(shop).map((r) => [r.itemId, r.price]),
      Object.entries(shop.sell),
      `${id}: sell rows mirror the table in order`,
    );
  }
  // The pinned counter prices: Gideon sells torches for 30g, Clara sells lantern oil for 75g.
  assert.equal(TOWNSFOLK.gideon.shop.buy[ITEM_TORCH], 30);
  assert.equal(TOWNSFOLK.clara.shop.buy[ITEM_LANTERN_OIL], 75);
});

check('buyItem: gold check, wallet drain, and the item landing through the factory', () => {
  const farmer = makeFarmer();
  const shop = TOWNSFOLK.gideon.shop;
  // Too poor (20 < the torch's 30): nothing moves.
  farmer.money = 20;
  assert.equal(buyItem(farmer, shop, ITEM_TORCH, createDebrisItem).reason, 'Not enough gold.');
  assert.equal(farmer.money, 20);
  // Affordable: gold drains, one torch lands.
  farmer.money = 30;
  const bought = buyItem(farmer, shop, ITEM_TORCH, createDebrisItem);
  assert.equal(bought.ok, true);
  assert.equal(bought.price, 30);
  assert.equal(farmer.money, 0);
  assert.equal(countItem(farmer, ITEM_TORCH), 1);
  // An id the shop does not sell is refused without touching the wallet.
  farmer.money = 100;
  assert.equal(buyItem(farmer, shop, ITEM_WOOD, createDebrisItem).ok, false);
  assert.equal(farmer.money, 100);
});

check('buyItem: a full pack refuses — but a mergeable partial stack still buys (round-2 nit)', () => {
  // maxItems defaults to 12; fill every slot with twelve DISTINCT debris stacks (two ids that name
  // the same item would merge into one stack and leave a slot free).
  const farmer = makeFarmer();
  farmer.money = 500;
  const shop = TOWNSFOLK.clara.shop;
  const fillers = [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_LANTERN_OIL, ITEM_TORCH, ITEM_SHADOW_DUST, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_PARSNIP, ITEM_DINER_STEW];
  for (const itemId of fillers) give(farmer, itemId, 1);
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems, 'the pack is stuffed');
  // A lantern-oil buy merges into the carried oil stack: the buy succeeds on a full pack.
  const merged = buyItem(farmer, shop, ITEM_LANTERN_OIL, createDebrisItem);
  assert.equal(merged.ok, true, 'a mergeable stack buys on a full pack');
  assert.equal(merged.price, 75);
  assert.equal(farmer.money, 425);
  assert.equal(countItem(farmer, ITEM_LANTERN_OIL), 2);
  // A turnip-seed buy has no matching stack and no free slot: refused, wallet untouched.
  farmer.money = 500;
  const refused = buyItem(farmer, shop, ITEM_TURNIP_SEEDS, createDebrisItem);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'Your backpack is full.');
  assert.equal(farmer.money, 500, 'a refused buy spends nothing');
});

check('sellItem: consumes the stacks and pays; non-positive amounts are refused', () => {
  const farmer = makeFarmer();
  give(farmer, ITEM_WOOD, 5);
  const clara = TOWNSFOLK.clara.shop;
  assert.equal(sellItem(farmer, clara, ITEM_WOOD, 2).gold, 16, '2 wood at 8g each');
  assert.equal(farmer.money, 16);
  assert.equal(countItem(farmer, ITEM_WOOD), 3);
  // Zero and negative amounts are refused before anything moves (round-2 nit).
  assert.equal(sellItem(farmer, clara, ITEM_WOOD, 0).ok, false);
  assert.equal(sellItem(farmer, clara, ITEM_WOOD, -1).ok, false);
  assert.equal(farmer.money, 16, 'refused sells pay nothing');
  // Selling more than carried is refused without consuming.
  assert.equal(sellItem(farmer, clara, ITEM_WOOD, 99).ok, false);
  assert.equal(countItem(farmer, ITEM_WOOD), 3);
});

check('craftSpecial: teach grants knowledge only; a smelt consumes inputs and lands the bar', () => {
  const farmer = makeFarmer();
  const vance = TOWNSFOLK.vance.shop;
  // A lesson consumes and grants nothing — it only answers `teaches`.
  const lesson = craftSpecial(farmer, vance, 'torch', createDebrisItem);
  assert.equal(lesson.ok, true);
  assert.equal(lesson.teaches, ITEM_TORCH);
  assert.equal(farmer.items.items.filter((s) => s != null).length, 0, 'a lesson touches the pack not at all');
  // Gideon's smelt: 5 copper ore + 1 coal -> 1 copper bar.
  give(farmer, ITEM_COPPER_ORE, 5);
  give(farmer, ITEM_COAL, 1);
  const gideon = TOWNSFOLK.gideon.shop;
  const smelt = craftSpecial(farmer, gideon, 'copper-coal', createDebrisItem);
  assert.equal(smelt.ok, true);
  assert.equal(countItem(farmer, ITEM_COPPER_ORE), 0, 'the ore is spent');
  assert.equal(countItem(farmer, ITEM_COAL), 0, 'the coal is spent');
  assert.equal(countItem(farmer, ITEM_COPPER_BAR), 1, 'the bar lands');
  // A short input consumes nothing.
  assert.equal(craftSpecial(farmer, gideon, 'iron-coal', createDebrisItem).reason, 'Not enough materials.');
  // An unknown recipe is refused.
  assert.equal(craftSpecial(farmer, gideon, 'no-such', createDebrisItem).ok, false);
});

check('craftSpecial: inputs gate first, then the room gate — a craft never eats inputs into a drop', () => {
  const gideon = TOWNSFOLK.gideon.shop;
  // A stuffed pack (12 slots, all full) with 5 ore + 1 coal: consuming both stacks EMPTIES them
  // and frees two slots, so the bar legitimately lands — and must not be dropped.
  const farmer = makeFarmer();
  give(farmer, ITEM_COPPER_ORE, 5);
  give(farmer, ITEM_COAL, 1);
  for (const itemId of [ITEM_WOOD, ITEM_IRON_ORE, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_TORCH, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST, ITEM_STONE]) {
    give(farmer, itemId, 1);
  }
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems, 'the pack is stuffed');
  const result = craftSpecial(farmer, gideon, 'copper-coal', createDebrisItem);
  assert.equal(result.ok, true, 'two freed slots absorb the bar — nothing is dropped');
  assert.equal(countItem(farmer, ITEM_COPPER_BAR), 2, 'the filler bar plus the smelted bar');
  assert.equal(countItem(farmer, ITEM_COPPER_ORE), 0, 'the ore is spent');
  assert.equal(countItem(farmer, ITEM_COAL), 0, 'the coal is spent');
  // Short on coal: the materials gate refuses first and nothing moves.
  const short = makeFarmer();
  give(short, ITEM_COPPER_ORE, 5);
  assert.equal(craftSpecial(short, gideon, 'copper-coal', createDebrisItem).reason, 'Not enough materials.');
  assert.equal(countItem(short, ITEM_COPPER_ORE), 5, 'a refused craft eats nothing');
  // The room gate's own refusal posture — the case a stack-1 output can never reach through a
  // recipe (a freed input slot always absorbs it) but the gate must still answer: a full pack,
  // no inputs to free anything, and an output with no survivor to merge into.
  const stuffed = makeFarmer();
  for (const itemId of ['(O)388', '(O)390', '(O)382', ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_TORCH, ITEM_COPPER_ORE, ITEM_COPPER_BAR, ITEM_IRON_ORE, ITEM_IRON_BAR, ITEM_SHADOW_DUST]) {
    give(stuffed, itemId, 1);
  }
  assert.equal(stuffed.items.items.filter((s) => s != null).length, stuffed.maxItems);
  assert.equal(hasRoomForOutputs(stuffed.items, stuffed.maxItems, { ITEM_DUSK_TONIC: 1 }, {}), false, 'no free slot, no tonic survivor: the gate refuses');
});

check('canCraft: the overlay gate answers per recipe inputs, and teach recipes are always craftable', () => {
  const farmer = makeFarmer();
  const gideon = TOWNSFOLK.gideon.shop;
  assert.equal(canCraft(farmer, gideon, 'copper-coal'), false, 'no ore yet');
  give(farmer, ITEM_COPPER_ORE, 5);
  assert.equal(canCraft(farmer, gideon, 'copper-coal'), false, 'ore alone is short — the smelt needs fuel');
  give(farmer, ITEM_COAL, 1);
  assert.equal(canCraft(farmer, gideon, 'copper-coal'), true, '5 ore + coal affords the smelt');
  assert.equal(canCraft(farmer, gideon, 'unknown-recipe'), false);
  assert.equal(canCraft(farmer, TOWNSFOLK.vance.shop, 'torch'), true, 'a teach recipe is always available');
});

check('completeErrand: the room gate sits between the materials gate and the consumption', () => {
  const errands = createErrandState();
  // Short on wood: refused on materials first, nothing moves, nothing marked done.
  const farmer = makeFarmer();
  give(farmer, ITEM_WOOD, 5); // one short of the ten
  const short = completeErrand(errands, 'firstLight', farmer, createDebrisItem);
  assert.equal(short.ok, false);
  assert.equal(short.reason, 'Not enough materials.');
  assert.equal(farmer.money, 0);
  assert.deepEqual(errands.completed, []);
  // Ten wood as one stack on a stuffed pack: consuming it EMPTIES the stack and frees its slot,
  // so the two torches land — the errand completes with nothing dropped.
  give(farmer, ITEM_WOOD, 5); // 10 wood total, still one stack
  for (const itemId of ['(O)390', '(O)382', ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_TORCH, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST]) {
    give(farmer, itemId, 1);
  }
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems, 'the pack is stuffed');
  const result = completeErrand(errands, 'firstLight', farmer, createDebrisItem);
  assert.equal(result.ok, true, 'the freed slot absorbs the torch reward');
  assert.equal(countItem(farmer, ITEM_TORCH), 3, 'the filler torch stack plus the two torches');
  assert.equal(farmer.money, 50);
  assert.equal(isComplete(errands, 'firstLight'), true);
  // The gate's refusal posture, straight: re-stuff the slot the errand just freed, then a full pack
  // with no survivor to merge into — the same call the errand makes must now refuse.
  give(farmer, ITEM_PARSNIP, 1);
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems, 're-stuffed');
  assert.equal(hasRoomForOutputs(farmer.items, farmer.maxItems, { ITEM_DUSK_TONIC: 1 }, {}), false);
});

check('hasRoomForOutputs: the simulation answers merge-into-survivor, freed slot, or refusal', () => {
  const farmer = makeFarmer();
  // Empty pack, one free slot: a 1-stack output lands.
  assert.equal(hasRoomForOutputs(farmer.items, farmer.maxItems, { [ITEM_TORCH]: 1 }, {}), true);
  // Full pack (twelve DISTINCT stacks — duplicate ids would merge and leave a slot free), no
  // survivor of the output's id: refusal.
  for (const itemId of [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST, ITEM_PARSNIP]) {
    give(farmer, itemId, 1);
  }
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems);
  assert.equal(hasRoomForOutputs(farmer.items, farmer.maxItems, { [ITEM_TORCH]: 1 }, {}), false);
  // Outputs that merge into a surviving partial stack of the SAME id need no new slot.
  assert.equal(hasRoomForOutputs(farmer.items, farmer.maxItems, { [ITEM_TURNIP]: 5 }, {}), true);
  // Consumption that frees a slot pays for the output: 10 wood as ONE stack, consumed whole.
  const farmer2 = makeFarmer();
  give(farmer2, ITEM_WOOD, 10);
  for (const itemId of [ITEM_STONE, ITEM_COAL, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST, ITEM_TORCH]) {
    give(farmer2, itemId, 1);
  }
  assert.equal(farmer2.items.items.filter((s) => s != null).length, farmer2.maxItems);
  // Consuming the 10-wood stack empties it and frees its slot for the torch output.
  assert.equal(hasRoomForOutputs(farmer2.items, farmer2.maxItems, { [ITEM_TORCH]: 2 }, { [ITEM_WOOD]: 10 }), true);
  // The same posture with only 1 of 10 consumed leaves the wood stack alive — no slot frees, and a
  // dusk tonic (not carried) has no survivor to merge into: refusal. (A torch output here would
  // merge into the carried torch stack instead and legitimately fit.)
  assert.equal(hasRoomForOutputs(farmer2.items, farmer2.maxItems, { [ITEM_DUSK_TONIC]: 2 }, { [ITEM_WOOD]: 1 }), false);
});

check('round-3: tool slots are inert occupancy — the room gate never counts a phantom free slot', () => {
  // The browser found the hole the item-only pins missed: a hotbar tool (`Hoe`) carries no `stack`
  // and no `qualifiedItemId`, and the gate's walk ran it through the item arithmetic —
  // `Math.min(undefined, 0)` is NaN and `NaN > 0` is false — so every tool slot answered a phantom
  // free slot and the gate passed on a genuinely full pack: the craft ate its materials and the
  // output was dropped on the floor (the silent loss this gate exists to prevent).
  const clara = TOWNSFOLK.clara.shop;

  // (1) The gate itself: a full 12-slot pack around one tool, output with no survivor — refusal.
  const farmer = makeFarmer();
  farmer.items.items[0] = new Hoe();
  for (const itemId of [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST]) {
    give(farmer, itemId, 1);
  }
  assert.equal(farmer.items.items.filter((s) => s != null).length, farmer.maxItems, 'the pack is stuffed around the tool');
  assert.equal(hasRoomForOutputs(farmer.items, farmer.maxItems, { [ITEM_DUSK_TONIC]: 1 }, {}), false, 'a tool slot is not a phantom free slot');

  // (2) craftSpecial end-to-end — the browser's exact shape: tool slot, partial material stacks the
  // consumption cannot empty, junk filling the rest. The brew refuses without eating anything.
  const brewer = makeFarmer();
  brewer.items.items[0] = new Hoe();
  give(brewer, ITEM_TURNIP, 5); // needs 2 → 3 remain, the slot stays
  give(brewer, ITEM_GOLDEN_SQUASH, 3); // needs 1 → 2 remain, the slot stays
  for (const itemId of [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST, ITEM_PARSNIP]) {
    give(brewer, itemId, 1);
  }
  assert.equal(brewer.items.items.filter((s) => s != null).length, brewer.maxItems, 'the pack is stuffed');
  const refused = craftSpecial(brewer, clara, 'dusk-tonic', createDebrisItem);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'Your backpack is full.');
  assert.equal(countItem(brewer, ITEM_TURNIP), 5, 'a refused brew eats nothing');
  assert.equal(countItem(brewer, ITEM_GOLDEN_SQUASH), 3);
  assert.equal(countItem(brewer, ITEM_DUSK_TONIC), 0, 'and drops nothing either');

  // (3) The legitimate path survives: input stacks the consumption EMPTIES free their slots for the
  // output even with a tool riding slot 0.
  const smoker = makeFarmer();
  smoker.items.items[0] = new Hoe();
  give(smoker, ITEM_TURNIP, 2); // consumed whole → the slot frees
  give(smoker, ITEM_GOLDEN_SQUASH, 1); // consumed whole → the slot frees
  for (const itemId of [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST, ITEM_PARSNIP]) {
    give(smoker, itemId, 1);
  }
  assert.equal(smoker.items.items.filter((s) => s != null).length, smoker.maxItems, 'the pack is stuffed');
  const brewed = craftSpecial(smoker, clara, 'dusk-tonic', createDebrisItem);
  assert.equal(brewed.ok, true, 'the emptied input slots absorb the tonic — nothing is dropped');
  assert.equal(countItem(smoker, ITEM_DUSK_TONIC), 1);
  assert.equal(countItem(smoker, ITEM_TURNIP), 0);
  assert.equal(countItem(smoker, ITEM_GOLDEN_SQUASH), 0);

  // (4) buyItem shares the simulation: a full pack around a tool, buying an id with no carried
  // stack to merge into — refusal with the wallet untouched.
  const buyer = makeFarmer();
  buyer.money = 500;
  buyer.items.items[0] = new Hoe();
  for (const itemId of [ITEM_WOOD, ITEM_STONE, ITEM_COAL, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_LANTERN_OIL, ITEM_COPPER_ORE, ITEM_IRON_ORE, ITEM_COPPER_BAR, ITEM_IRON_BAR, ITEM_SHADOW_DUST]) {
    give(buyer, itemId, 1);
  }
  assert.equal(buyer.items.items.filter((s) => s != null).length, buyer.maxItems, 'the pack is stuffed');
  const buy = buyItem(buyer, clara, ITEM_TURNIP_SEEDS, createDebrisItem);
  assert.equal(buy.ok, false);
  assert.equal(buy.reason, 'Your backpack is full.');
  assert.equal(buyer.money, 500, 'a refused buy spends no gold');
  assert.equal(countItem(buyer, ITEM_TURNIP_SEEDS), 0);
});

// ---------------------------------------------------------------------------
// Anchor walkability — every townsfolk can be parked on its twelve anchors
// ---------------------------------------------------------------------------

const { locations: hollow } = buildHollowWorld();

/**
 * A farmer-shaped probe parked far off the map, the same duck-typed stand-in the ported collision
 * core accepts (verify-hollow-world.mjs's pattern): its own corner set never overlaps a probe tile,
 * so `isCollidingPosition` answers purely whether that single tile is passable.
 */
const PARK = -4096;
function parkedFarmer() {
  return {
    isFarmer: true,
    pollInput() {},
    speed: 2,
    addedSpeed: 0,
    position: { x: PARK, y: PARK },
    getBoundingBox() {
      return { x: PARK, y: PARK, width: 12, height: 8 };
    },
    update() {},
  };
}

/** A 12x8 box centred on tile (tx, ty) in the sim's 64 px space, so the probe asks one tile only. */
function probe(tx, ty) {
  return {
    x: tx * SIM_TILE + SIM_TILE / 2 - 6,
    y: ty * SIM_TILE + SIM_TILE / 2 - 4,
    width: 12,
    height: 8,
  };
}

check('every routine anchor tile (4 townsfolk x 3 states) is walkable in its location', () => {
  const farmer = parkedFarmer();
  // One representative minute per state, inside each half-open window.
  const minutes = { work: 400, errand: 800, indoor: 1200 };
  for (const id of TOWNSFOLK_IDS) {
    const npc = TOWNSFOLK[id];
    for (const [state, minute] of Object.entries(minutes)) {
      const { location, tile } = routineAt(npc, minute);
      const loc = hollow.get(location);
      assert.ok(loc, `${id}.${state}: anchor location '${location}' is not a built hollow location`);
      assert.equal(
        loc.isCollidingPosition(probe(tile.x, tile.y), farmer),
        false,
        `${id}.${state}: anchor (${location} ${tile.x},${tile.y}) is not walkable`,
      );
    }
  }
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);