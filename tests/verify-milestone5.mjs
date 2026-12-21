/**
 * verify-milestone5.mjs — Milestone 5 checks: the Day-1 onboarding spine, the three Beacons, the
 * night-harvest gate, the unified night-spawn plan (with the Night-1 safety rail), the win/endless
 * transitions, serializer v5, and the in-place world topology flips the relights drive.
 *
 * The contract this file exists to protect (the Q-163 band of `docs/quirks.md`):
 *   - `js/progression/hollowProgression.js` stays PURE: the beat table, the cursor math, the
 *     objective precedence (win -> epilogue -> beat -> errand -> hint), the epilogue choice and the
 *     run summary are deterministic over their inputs — and story beats never write
 *     `errands.pinnedId` (Q-4).
 *   - `js/lighting/beacons.js` stays ATOMIC: a failed recipe check consumes nothing and flips
 *     nothing; a successful relight hands the shell the consumption report and flips the flag in
 *     the same call. The recipe inputs are the exact qualified item ids shared with
 *     `js/npcs/townsfolkData.js`.
 *   - `js/monsters/nightSpawnPlan.js` keeps the consult's precedence: the mine's bands are never
 *     touched, Beacon #3 stops every outdoor raid, Night 1 replaces the raid with the scripted
 *     rail (surge suppressed), Beacon #1 excludes ONLY the Blight-Crawlers, and everything else
 *     runs the standard Milestone-4 roster.
 *   - `js/crops/harvestGates.js` blocks ONLY the moon-bloom harvest before nightfall (minute
 *     1170) — the blocked string is the shell's toast, and the CROP_DATA rows (all-year sowable
 *     M5 crops, the fall-only M3 regression pair, the spring-only parsnip) are pinned verbatim.
 *   - serializer v5 round-trips the beacon bag and the progression bag field-by-field, normalizes
 *     the win pair (`endlessMode` implies `gameWon`), migrates a legacy payload to the closed-tutorial
 *     shape (Q-5), guards a corrupt `beatIndex`/`foragedToday`, and rejects a wrong version or tag
 *     with `VALIDATION_FAILED` BEFORE any mutation.
 *   - the topology flips are IN-PLACE and idempotent both ways (Q-7): a relit/unlit Deep Woods and
 *     a flipped/unflipped Crossroads land byte-identical to the fresh builds, and the Night-1 rail
 *     geometry (watcher 8 tiles south of the porch light, crawlers on the far-field soil band) is
 *     walkable exactly where the plan says.
 *
 * No DOM is needed: every module under test is Node-safe by contract, the serializer seams run
 * through a bare `GameSession` (the state bags seed headlessly), and the walkability probes use the
 * same duck-typed farmer stand-in `verify-hollow-world.mjs` uses.
 */

import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// Headless modules under test
// ---------------------------------------------------------------------------
import {
  BEATS,
  BEATS_DONE,
  createProgressionState,
  legacyProgressionState,
  advanceBeat,
  day1Active,
  activeBeat,
  endDay1,
  claimStarterChest,
  objective,
  chooseEpilogue,
  buildRunSummary,
} from '../js/progression/hollowProgression.js';
import {
  BEACON_IDS,
  BEACON_RECIPES,
  createBeaconState,
  isBeaconLit,
  checkBeaconRecipe,
  relightBeacon,
  beaconEffects,
  canRefillLantern,
} from '../js/lighting/beacons.js';
import { NIGHT1_RAIL, getNightSpawnPlan } from '../js/monsters/nightSpawnPlan.js';
import { canHarvestCrop, harvestBlockReason } from '../js/crops/harvestGates.js';
import { FINALE_MONSTER_PLAN } from '../js/monsters/mineMonsterBands.js';
import {
  ITEM_WOOD,
  ITEM_COPPER_BAR,
  ITEM_IRON_BAR,
  ITEM_GOLD_BAR,
  ITEM_LANTERN_OIL,
  ITEM_AMBER_OIL,
  ITEM_SHADOW_DUST,
  ITEM_MOON_BLOOM,
  ITEM_SUN_FLAX_SEEDS,
} from '../js/npcs/townsfolkData.js';
// Gate-2: the starter-chest grant runs headless through the prototype seam (the constructor needs
// a world/camera pair the suite has no use for — the method only touches `items` and `selectTool`).
import { Player } from '../games/harvest-hollow/world/Player.js';
import { Hoe, WateringCan } from '../js/tools/Tool.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { Axe } from '../js/tools/Axe.js';
// Gate-2: the shell wiring (game.js) is a browser module, so its six blocker fixes and the
// accepted nits are pinned as source-text guards — the only headless way to hold them.
import { readFileSync } from 'node:fs';

const gameSrc = readFileSync(new URL('../games/harvest-hollow/game.js', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// Shell-side tables the suite pins (content lives in the shell, rules in js/)
// ---------------------------------------------------------------------------
import {
  CROP_DATA,
  TILE_TYPE,
  SIM_TILE,
  NIGHTFALL_MINUTE,
  CURFEW_MINUTE,
} from '../games/harvest-hollow/constants.js';
import { DROP_CATALOG } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import { SAVE_GAME_TAG, SAVE_GAME_VERSION } from '../games/harvest-hollow/ruleset/serializer.js';
import {
  buildHollowWorld,
  applyHighwayState,
  applyBeaconRelight,
  applyBeaconUnlight,
  isHighwayExitTile,
  DEEP_GHOST_CAP_FORAGE_SPOTS,
} from '../games/harvest-hollow/world/hollowWorld.js';
// Milestone 8: the unified overworld's coordinate table (landmarks, loop warp, exit tiles).
import {
  OVERWORLD_KEY,
  OVERWORLD_LANDMARKS,
  OVERWORLD_LOOP_WARP,
  OVERWORLD_HIGHWAY_EXIT,
} from '../js/world/overworld.js';

// ---------------------------------------------------------------------------
// The persistence seams (bare session — the state bags seed headlessly)
// ---------------------------------------------------------------------------
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/** A bare session — the ruleset factory seeds the full v5 state bags (beacons, progression). */
function makeSession() {
  return new GameSession({ ruleset: stardewDemoRuleset });
}

/**
 * A farmer-shaped probe parked far off the map (the `verify-hollow-world.mjs` stand-in): its
 * "already standing on" corner set can never overlap a probe tile, so `isCollidingPosition` asks
 * purely whether the target tile is passable.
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

/** A 12x8 box centred on tile (tx, ty) in the sim's 64 px space — one tile, no neighbour bleed. */
function probe(tx, ty) {
  return {
    x: tx * SIM_TILE + SIM_TILE / 2 - 6,
    y: ty * SIM_TILE + SIM_TILE / 2 - 4,
    width: 12,
    height: 8,
  };
}

/**
 * A deterministic, order-insensitive snapshot of a location's mutable topology. The object Map
 * keys are `tx_ty` strings and the builders' insertion order is NOT stable across a flip and a
 * fresh build (Map iteration noise) — so everything compares as sorted sets, never raw order.
 */
function snapshot(loc) {
  return {
    tiles: Array.from(loc.tiles),
    warps: Array.from(loc.warps.entries()).sort(),
    interactables: Array.from(loc.interactables.entries()).sort(([a, x], [b, y]) =>
      String(a).localeCompare(String(b)) || JSON.stringify(x).localeCompare(JSON.stringify(y))),
    objects: Array.from(loc.objects.entries())
      .map(([k, o]) => [k, `${o.kind}@${o.tx},${o.ty}`])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  };
}

// ===========================================================================
// 1. The Day-1 beat spine (js/progression/hollowProgression.js — pure)
// ===========================================================================

check('progression: the BEATS table pins the four Day-1 beats verbatim', () => {
  assert.equal(BEATS.length, 4);
  assert.deepEqual(
    BEATS.map((b) => b.id),
    ['beat1', 'beat2', 'beat3', 'beat4'],
  );
  assert.equal(BEATS[0].objective, 'The highway is down. Find Vance at the Crash Site - past the fallen tree.');
  assert.equal(BEATS[1].objective, 'The fog is rolling in. Head to the Homestead and open the porch chest for your tools.');
  assert.equal(BEATS[2].objective, 'Meet the Crossroads: Clara at the Apothecary, Gideon at the Forge, Marge at the Diner.');
  assert.equal(BEATS[3].objective, 'The 6:00 bell locks the doors. Be inside — or be ready — for your first night.');
  assert.equal(BEATS_DONE, 4);
  assert.ok(Object.isFrozen(BEATS));
  BEATS.forEach((beat) => assert.ok(Object.isFrozen(beat)));
});

check('progression: createProgressionState is a fresh, fully-specified bag', () => {
  const p = createProgressionState();
  assert.deepEqual(Object.keys(p).sort(), [
    'beatIndex',
    'day1IntroDone',
    'endlessMode',
    'foragedToday',
    'gameWon',
    'mineGuardiansCleared',
    'starterChestClaimed',
  ]);
  assert.equal(p.day1IntroDone, false);
  assert.equal(p.beatIndex, 0);
  assert.equal(p.starterChestClaimed, false);
  assert.equal(p.gameWon, false);
  assert.equal(p.endlessMode, false);
  assert.equal(p.mineGuardiansCleared, false);
  assert.deepEqual(p.foragedToday, []);
  // Fresh means fresh: two bags never share the forage array.
  const q = createProgressionState();
  assert.notEqual(p.foragedToday, q.foragedToday);
});

check('progression: legacyProgressionState closes the tutorial (Q-5 — no old save re-enters day 1)', () => {
  const p = legacyProgressionState();
  assert.equal(p.day1IntroDone, true);
  assert.equal(p.beatIndex, BEATS_DONE);
  assert.equal(p.starterChestClaimed, true);
  assert.equal(p.gameWon, false);
  assert.equal(p.endlessMode, false);
  assert.equal(p.mineGuardiansCleared, false);
  assert.deepEqual(p.foragedToday, []);
});

check('progression: advanceBeat walks 0..4 and clamps at BEATS_DONE', () => {
  const p = createProgressionState();
  assert.equal(advanceBeat(p), 1);
  assert.equal(advanceBeat(p), 2);
  assert.equal(advanceBeat(p), 3);
  assert.equal(advanceBeat(p), 4);
  assert.equal(advanceBeat(p), 4); // clamped — the cursor never runs past the table
  assert.equal(p.beatIndex, 4);
});

check('progression: day1Active is live only while the intro is open AND day <= 1', () => {
  const p = createProgressionState();
  assert.equal(day1Active(p), true);
  assert.equal(day1Active(p, 0), true); // edge: the counter is 1-based, but <= 1 keeps it live
  assert.equal(day1Active(p, 2), false);
  endDay1(p);
  assert.equal(day1Active(p), false); // closed by sleep or the 2:00 AM pass-out
});

check('progression: activeBeat answers the live beat, null once the intro is done', () => {
  const p = createProgressionState();
  assert.deepEqual(activeBeat(p), BEATS[0]);
  advanceBeat(p);
  advanceBeat(p);
  assert.deepEqual(activeBeat(p), BEATS[2]);
  assert.equal(activeBeat(p, 2), null); // day 2: the beat never outlives its day
  endDay1(p);
  assert.equal(activeBeat(p), null);
});

check('progression: endDay1 is idempotent and touches only its own flag', () => {
  const p = createProgressionState();
  endDay1(p);
  endDay1(p);
  assert.equal(p.day1IntroDone, true);
  assert.equal(p.beatIndex, 0); // the cursor is untouched — the intro can close mid-beat
  assert.equal(p.starterChestClaimed, false);
  assert.equal(p.gameWon, false);
});

check('progression: claimStarterChest is true-then-false (the shell skips a second loot grant)', () => {
  const p = createProgressionState();
  assert.equal(claimStarterChest(p), true);
  assert.equal(p.starterChestClaimed, true);
  assert.equal(claimStarterChest(p), false);
  assert.equal(p.starterChestClaimed, true);
});

// ===========================================================================
// 2. Objective precedence, the epilogue choice, the run summary
// ===========================================================================

check('objective: the win branch is keyed on beacons.mine && !gameWon — and outranks a live beat', () => {
  // Fresh progression (beat 1 live) but Beacon #3 lit: the win line wins.
  assert.deepEqual(objective(createProgressionState(), {
    beacons: { homestead: false, woods: false, mine: true },
  }), { source: 'win', id: 'win', text: 'Meet Vance at the Highway Exit.' });
  // …but once gameWon flips, the epilogue pair takes over.
  const won = { ...createProgressionState(), gameWon: true };
  const ans = objective(won, { beacons: { homestead: false, woods: false, mine: true } });
  assert.equal(ans.source, 'epilogue');
  assert.equal(ans.id, 'drive-out');
});

check('objective: the epilogue pair renders the endless / drive-out lines', () => {
  const stayed = { ...createProgressionState(), gameWon: true, endlessMode: true };
  assert.deepEqual(objective(stayed), {
    source: 'epilogue',
    id: 'endless',
    text: 'The hollow is yours. Stay as long as you like.',
  });
  const droveOut = { ...createProgressionState(), gameWon: true, endlessMode: false };
  assert.deepEqual(objective(droveOut), {
    source: 'epilogue',
    id: 'drive-out',
    text: 'Meet Vance at the Highway Exit.',
  });
});

check('objective: beat > errand > hint, and the errand line is `Errand: ${id}`', () => {
  const errands = { completed: [], pinnedId: 'first-light' };
  // A live beat outranks a pinned errand.
  assert.equal(objective(createProgressionState(), { errands }).source, 'beat');
  // Intro done + pinned errand: the errand line.
  const done = legacyProgressionState();
  assert.deepEqual(objective(done, { errands }), {
    source: 'errand',
    id: 'first-light',
    text: 'Errand: first-light',
  });
  // Intro done, nothing pinned: the resting hint.
  assert.deepEqual(objective(done, { hint: 'The valley is quiet.' }), {
    source: 'hint',
    id: 'hint',
    text: 'The valley is quiet.',
  });
});

check('objective: Q-4 — the answer never writes errands.pinnedId (story beats and errands stay separate)', () => {
  const errands = { completed: ['first-light'], pinnedId: null };
  objective(createProgressionState(), { errands }); // beat branch
  objective(legacyProgressionState(), { errands }); // hint branch
  objective({ ...createProgressionState(), gameWon: true }, { errands }); // epilogue branch
  assert.equal(errands.pinnedId, null); // untouched by every branch — only the board pins
  const pinned = { completed: [], pinnedId: 'first-light' };
  objective(createProgressionState(), { errands: pinned });
  assert.equal(pinned.pinnedId, 'first-light');
});

check('chooseEpilogue: driveOut wins only; stay wins AND flips endless; anything else is a no-op', () => {
  const a = createProgressionState();
  assert.equal(chooseEpilogue(a, 'driveOut'), true);
  assert.equal(a.gameWon, true);
  assert.equal(a.endlessMode, false); // non-destructive: the credits card still offers the stay
  assert.equal(chooseEpilogue(a, 'stay'), true); // …and staying stacks on the win
  assert.equal(a.gameWon, true);
  assert.equal(a.endlessMode, true);

  const b = createProgressionState();
  assert.equal(chooseEpilogue(b, 'leave'), false);
  assert.equal(b.gameWon, false);
  assert.equal(b.endlessMode, false);
  assert.equal(chooseEpilogue(b, ''), false);
});

check('buildRunSummary: titles, the four persisted lines, money floor/clamp, beacon count', () => {
  const won = { ...legacyProgressionState(), gameWon: true };
  const droveOut = buildRunSummary(won, {
    daysPlayed: 9,
    money: 1234.56,
    beacons: { homestead: true, woods: true, mine: true },
  });
  assert.equal(droveOut.title, 'Harvest Hollow — The Drive Out');
  assert.deepEqual(droveOut.lines, [
    'Days in the hollow: 9',
    'Gold earned: 1234', // floored
    'Beacons relit: 3 of 3',
    'The road is open. Vance drove you out at dawn.',
  ]);
  const stayed = buildRunSummary({ ...won, endlessMode: true }, {
    daysPlayed: 12,
    money: -5, // clamped at zero — a summary never shows debt
    beacons: null,
  });
  assert.equal(stayed.title, 'Harvest Hollow — Endless');
  assert.deepEqual(stayed.lines, [
    'Days in the hollow: 12',
    'Gold earned: 0',
    'Beacons relit: 0 of 3',
    'The road is open. You stayed anyway.',
  ]);
});

// ===========================================================================
// 3. The unified night-spawn plan (js/monsters/nightSpawnPlan.js — pure)
// ===========================================================================

check('night plan: NIGHT1_RAIL pins the rail geometry (count range, standoff 8, melt 2.5, frozen)', () => {
  assert.ok(Object.isFrozen(NIGHT1_RAIL));
  assert.deepEqual(NIGHT1_RAIL.crawlerCountRange, [1, 2]);
  assert.ok(Object.isFrozen(NIGHT1_RAIL.crawlerCountRange));
  assert.equal(NIGHT1_RAIL.dormantStare.archetype, 'hollowed');
  assert.equal(NIGHT1_RAIL.dormantStare.standoffTiles, 8);
  assert.equal(NIGHT1_RAIL.dormantStare.meltDistance, 2.5);
  assert.ok(Object.isFrozen(NIGHT1_RAIL.dormantStare));
});

check('night plan: precedence 1 — the mine keeps its bands, whatever the beacons or the clock say', () => {
  for (const key of ['Mine', 'UndergroundMine7', 'UndergroundMine15']) {
    const plan = getNightSpawnPlan({
      locationKey: key,
      beacons: { homestead: true, woods: true, mine: true },
      daysPlayed: 5,
      day1IntroDone: true,
      isMidnightSurge: true,
    });
    assert.equal(plan.reason, 'mine-bands');
    assert.equal(plan.allowRaid, false);
    assert.deepEqual(plan.roster, []);
    assert.equal(plan.rail, null);
  }
});

check('night plan: precedence 2 — Beacon #3 stops every outdoor raid (endless included)', () => {
  const plan = getNightSpawnPlan({
    locationKey: 'Homestead',
    beacons: { homestead: true, woods: true, mine: true },
    daysPlayed: 5,
    day1IntroDone: true,
  });
  assert.equal(plan.reason, 'beacon-3-highway-open');
  assert.equal(plan.allowRaid, false);
  assert.deepEqual(plan.roster, []);
  assert.equal(plan.rail, null);
  assert.equal(plan.surgeSuppressed, false);
  assert.equal(plan.surgeActive, false);
});

check('night plan: precedence 3 — Night 1 replaces the raid with the rail and suppresses the surge', () => {
  // Even past midnight the surge stays suppressed on Night 1: the first night cannot escalate.
  const plan = getNightSpawnPlan({
    daysPlayed: 1,
    locationKey: 'Homestead',
    day1IntroDone: false,
    isMidnightSurge: true,
  });
  assert.equal(plan.reason, 'night-1-rail');
  assert.equal(plan.rail, NIGHT1_RAIL);
  assert.equal(plan.allowRaid, false); // the rail REPLACES the raid — one scripted night
  assert.deepEqual(plan.roster, []);
  assert.equal(plan.surgeSuppressed, true);
  assert.equal(plan.surgeActive, false);
  // Every other outdoor location stays quiet the same night.
  const quiet = getNightSpawnPlan({ daysPlayed: 1, locationKey: 'Crossroads', day1IntroDone: false });
  assert.equal(quiet.reason, 'night-1-quiet');
  assert.equal(quiet.allowRaid, false);
  assert.equal(quiet.rail, null);
  // The intro closed (slept through) → Night 1 falls through to the standard raid.
  const closed = getNightSpawnPlan({ daysPlayed: 1, locationKey: 'Homestead', day1IntroDone: true });
  assert.equal(closed.reason, 'standard-raid');
});

check('night plan: precedence 4 — Beacon #1 excludes ONLY the crawlers (wisps still raid)', () => {
  const plan = getNightSpawnPlan({
    daysPlayed: 3,
    locationKey: 'Homestead',
    beacons: { homestead: true, woods: false, mine: false },
    day1IntroDone: true,
    isMidnightSurge: true,
  });
  assert.equal(plan.reason, 'beacon-1-crawlers-suppressed');
  assert.equal(plan.allowRaid, true);
  assert.deepEqual(plan.roster, ['wispLure']); // spec-literal: the wisps are NOT excluded
  assert.equal(plan.rail, null);
  assert.equal(plan.surgeSuppressed, false);
  assert.equal(plan.surgeActive, true); // the surge passes through on a raid branch
  // Beacon #1 lit but somewhere else in the valley: the standard roster.
  const elsewhere = getNightSpawnPlan({
    daysPlayed: 3,
    locationKey: 'Crossroads',
    beacons: { homestead: true, woods: false, mine: false },
    day1IntroDone: true,
  });
  assert.equal(elsewhere.reason, 'standard-raid');
});

check('night plan: precedence 5 — the standard Milestone-4 raid roster, surge passed through', () => {
  const plan = getNightSpawnPlan({ daysPlayed: 3, locationKey: 'Crossroads', day1IntroDone: true });
  assert.equal(plan.reason, 'standard-raid');
  assert.equal(plan.allowRaid, true);
  assert.deepEqual(plan.roster, ['blightCrawler', 'blightCrawler', 'wispLure']);
  assert.equal(plan.rail, null);
  assert.equal(plan.surgeSuppressed, false);
  assert.equal(plan.surgeActive, false);
  const surging = getNightSpawnPlan({
    daysPlayed: 3,
    locationKey: 'DeepWoods',
    day1IntroDone: true,
    isMidnightSurge: true,
  });
  assert.equal(surging.reason, 'standard-raid');
  assert.equal(surging.surgeActive, true);
});

// ===========================================================================
// 4. The Beacons (js/lighting/beacons.js — pure, atomic)
// ===========================================================================

check('beacons: BEACON_IDS and the three recipes pin the exact qualified item ids and counts', () => {
  assert.deepEqual(BEACON_IDS, ['homestead', 'woods', 'mine']);
  assert.ok(Object.isFrozen(BEACON_IDS));
  // The shared id constants — the recipes cannot drift from the townsfolk tables.
  assert.equal(ITEM_WOOD, '(O)388');
  assert.equal(ITEM_COPPER_BAR, '(O)334');
  assert.equal(ITEM_IRON_BAR, '(O)335');
  assert.equal(ITEM_GOLD_BAR, '(O)336');
  assert.equal(ITEM_LANTERN_OIL, '(O)441');
  assert.equal(ITEM_AMBER_OIL, '(O)957');
  assert.equal(ITEM_SHADOW_DUST, '(O)958');
  assert.equal(ITEM_MOON_BLOOM, '(O)959');
  assert.deepEqual(BEACON_RECIPES.homestead.inputs, {
    [ITEM_WOOD]: 20,
    [ITEM_COPPER_BAR]: 5,
    [ITEM_LANTERN_OIL]: 5,
  });
  assert.deepEqual(BEACON_RECIPES.woods.inputs, {
    [ITEM_WOOD]: 30,
    [ITEM_IRON_BAR]: 5,
    [ITEM_MOON_BLOOM]: 5,
    [ITEM_SHADOW_DUST]: 5,
  });
  assert.deepEqual(BEACON_RECIPES.mine.inputs, {
    [ITEM_GOLD_BAR]: 5,
    [ITEM_AMBER_OIL]: 5,
    [ITEM_MOON_BLOOM]: 5,
  });
  assert.equal(createBeaconState().homestead, false);
  assert.equal(createBeaconState().woods, false);
  assert.equal(createBeaconState().mine, false);
  assert.equal(isBeaconLit(createBeaconState(), 'homestead'), false);
  assert.equal(isBeaconLit(createBeaconState(), 'nope'), false); // a corrupt id never lights
});

check('beacons: checkBeaconRecipe answers unknown / already-lit / missing / ok with have-vs-need', () => {
  const dark = createBeaconState();
  assert.deepEqual(checkBeaconRecipe(dark, 'nope', () => 0), {
    ok: false,
    reason: 'unknown-beacon',
    have: {},
    need: {},
  });
  assert.equal(checkBeaconRecipe({ ...dark, homestead: true }, 'homestead', () => 0).reason, 'already-lit');
  // Wood full, copper full, oil short — and a negative count clamps to zero.
  const inv = { [ITEM_WOOD]: 20, [ITEM_COPPER_BAR]: 5, [ITEM_LANTERN_OIL]: -3 };
  const missing = checkBeaconRecipe(dark, 'homestead', (id) => inv[id] ?? 0);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'missing-materials');
  assert.equal(missing.have[ITEM_LANTERN_OIL], 0);
  assert.equal(missing.have[ITEM_WOOD], 20);
  assert.deepEqual(missing.need, { [ITEM_WOOD]: 20, [ITEM_COPPER_BAR]: 5, [ITEM_LANTERN_OIL]: 5 });
  // Everything present.
  const ok = checkBeaconRecipe(dark, 'homestead', () => 99);
  assert.equal(ok.ok, true);
  assert.equal(ok.reason, null);
});

check('beacons: relightBeacon is ATOMIC — a failed check consumes nothing and flips nothing', () => {
  const dark = createBeaconState();
  const calls = [];
  const take = (id, n) => calls.push([id, n]);
  // Check fails: no take calls, flag stays dark, empty consumed report.
  let r = relightBeacon(dark, 'homestead', () => 0, take);
  assert.deepEqual(r, { ok: false, reason: 'missing-materials', consumed: {} });
  assert.equal(calls.length, 0);
  assert.equal(dark.homestead, false);
  // Check passes but no take seam: the relight refuses rather than flipping for free.
  r = relightBeacon(dark, 'homestead', () => 99, undefined);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-inventory');
  assert.equal(dark.homestead, false);
  // Already lit: refused, nothing consumed.
  dark.homestead = true;
  r = relightBeacon(dark, 'homestead', () => 99, take);
  assert.equal(r.reason, 'already-lit');
  assert.equal(calls.length, 0);
});

check('beacons: a successful relight consumes exactly the inputs, flips the flag, reports a copy', () => {
  const dark = createBeaconState();
  const calls = [];
  const take = (id, n) => calls.push([id, n]);
  const r = relightBeacon(dark, 'homestead', () => 99, take);
  assert.equal(r.ok, true);
  assert.equal(r.reason, null);
  assert.equal(dark.homestead, true);
  assert.deepEqual(calls, [
    [ITEM_WOOD, 20],
    [ITEM_COPPER_BAR, 5],
    [ITEM_LANTERN_OIL, 5],
  ]);
  assert.deepEqual(r.consumed, { [ITEM_WOOD]: 20, [ITEM_COPPER_BAR]: 5, [ITEM_LANTERN_OIL]: 5 });
  // The report is a copy — mutating it can never reach the recipe table.
  r.consumed[ITEM_WOOD] = 0;
  assert.equal(BEACON_RECIPES.homestead.inputs[ITEM_WOOD], 20);
});

check('beacons: beaconEffects derives the four effects from the lit set (mine drives two)', () => {
  assert.deepEqual(beaconEffects(createBeaconState()), {
    crawlersSuppressedAtHomestead: false,
    woodsFogCleared: false,
    highwayOpen: false,
    outdoorRaidsSuppressed: false,
  });
  assert.deepEqual(beaconEffects({ homestead: true, woods: false, mine: false }), {
    crawlersSuppressedAtHomestead: true,
    woodsFogCleared: false,
    highwayOpen: false,
    outdoorRaidsSuppressed: false,
  });
  assert.deepEqual(beaconEffects({ homestead: false, woods: true, mine: false }), {
    crawlersSuppressedAtHomestead: false,
    woodsFogCleared: true,
    highwayOpen: false,
    outdoorRaidsSuppressed: false,
  });
  // Beacon #3 drives BOTH the highway and the outdoor-raid suppression.
  assert.deepEqual(beaconEffects({ homestead: false, woods: false, mine: true }), {
    crawlersSuppressedAtHomestead: false,
    woodsFogCleared: false,
    highwayOpen: true,
    outdoorRaidsSuppressed: true,
  });
});

check('beacons: the lantern refill is lit-only (Q-3 — a cold beacon is cold stone)', () => {
  assert.equal(canRefillLantern(createBeaconState(), 'homestead'), false);
  assert.equal(canRefillLantern({ homestead: true, woods: false, mine: false }, 'homestead'), true);
  assert.equal(canRefillLantern(createBeaconState(), 'nope'), false);
});

// ===========================================================================
// 5. The night-harvest gate, the crop table, the item band (Q-163)
// ===========================================================================

check('clock: the night window and the curfew pin (19:30 nightfall, 18:00 curfew)', () => {
  assert.equal(NIGHTFALL_MINUTE, 1170);
  assert.equal(CURFEW_MINUTE, 1080);
});

check('harvest gates: null answers false; unflagged crops answer true at any hour', () => {
  assert.equal(canHarvestCrop(null, 300), false);
  assert.equal(canHarvestCrop(undefined, 1300), false);
  const turnip = CROP_DATA[951];
  assert.equal(canHarvestCrop(turnip, 300), true); // 6:00 AM
  assert.equal(canHarvestCrop(turnip, 1300), true); // 9:40 PM
  // A hand-rolled flagged row behaves like the moon-bloom.
  assert.equal(canHarvestCrop({ nightHarvestOnly: true }, 100), false);
});

check('harvest gates: the moon-bloom opens exactly at nightfall (1169 blocked, 1170 open)', () => {
  const moon = CROP_DATA[964];
  assert.equal(moon.nightHarvestOnly, true);
  assert.equal(canHarvestCrop(moon, 1169), false); // 19:29 — closed
  assert.equal(canHarvestCrop(moon, 1170), true); // 19:30 — open
  assert.equal(canHarvestCrop(moon, 1439), true); // 11:59 PM — still night
  // The blocked string is the shell's toast, verbatim.
  assert.equal(harvestBlockReason(moon, 1169), 'The moon-bloom is closed. It only opens after dark.');
  assert.equal(harvestBlockReason(moon, 1170), null);
  assert.equal(harvestBlockReason(CROP_DATA[951], 300), null);
  assert.equal(harvestBlockReason(null, 300), null);
});

check('CROP_DATA: the M5 crops are all-year sowable with the pinned yields (961/963/964)', () => {
  const allSeasons = ['spring', 'summer', 'fall', 'winter'];
  assert.deepEqual(CROP_DATA[961], {
    name: 'Sun-Flax',
    daysInPhase: [1, 1, 1],
    seasons: allSeasons,
    harvestItemId: 960,
    harvestName: 'Sun-Flax',
    price: 60,
    experience: 8,
    harvestMethod: 'grab',
    isRaised: false,
  });
  assert.deepEqual(CROP_DATA[963], {
    name: 'Amber-Seed',
    daysInPhase: [1, 1, 1, 1],
    seasons: allSeasons,
    harvestItemId: 962,
    harvestName: 'Raw Amber',
    price: 100,
    experience: 12,
    harvestMethod: 'grab',
    isRaised: false,
  });
  assert.deepEqual(CROP_DATA[964], {
    name: 'Moon-Bloom',
    daysInPhase: [1, 1],
    seasons: allSeasons,
    harvestItemId: 959,
    harvestName: 'Moon-Bloom',
    price: 150,
    experience: 15,
    harvestMethod: 'grab',
    isRaised: false,
    nightHarvestOnly: true,
  });
});

check('CROP_DATA: the M3 regression pair stays fall-only; the parsnip stays spring-only', () => {
  assert.deepEqual(CROP_DATA[951], {
    name: 'Turnip',
    daysInPhase: [1, 1, 1, 1],
    seasons: ['fall'],
    harvestItemId: 950,
    harvestName: 'Turnip',
    price: 50,
    experience: 7,
    harvestMethod: 'grab',
    isRaised: false,
  });
  assert.deepEqual(CROP_DATA[953], {
    name: 'Golden Squash',
    daysInPhase: [1, 1, 1, 1, 1],
    seasons: ['fall'],
    harvestItemId: 952,
    harvestName: 'Golden Squash',
    price: 120,
    experience: 10,
    harvestMethod: 'grab',
    isRaised: false,
  });
  assert.equal(CROP_DATA[472].name, 'Parsnip'); // the M1 key is the seed id, not the crop id
  assert.deepEqual(CROP_DATA[472].seasons, ['spring']);
  assert.equal(CROP_DATA[472].price, 35);
  assert.equal(CROP_DATA[472].experience, 7);
});

check('CROP_DATA: the Ghost-Cap is NOT sowable (night forage only — no 965 row)', () => {
  assert.equal(CROP_DATA[965], undefined);
});

check('itemCatalog: the M5 band pins name/type/price verbatim (Q-163)', () => {
  assert.deepEqual(DROP_CATALOG['(O)957'], { name: 'Amber Oil', type: 'Resource', price: 120 });
  assert.deepEqual(DROP_CATALOG['(O)958'], { name: 'Shadow Dust', type: 'Resource', price: 25 });
  assert.deepEqual(DROP_CATALOG['(O)959'], { name: 'Moon-Bloom', type: 'Resource', price: 150 });
  assert.deepEqual(DROP_CATALOG['(O)960'], { name: 'Sun-Flax', type: 'Vegetable', price: 60 });
  assert.deepEqual(DROP_CATALOG['(O)961'], { name: 'Sun-Flax Seeds', type: 'Resource', price: 40 });
  assert.deepEqual(DROP_CATALOG['(O)962'], { name: 'Raw Amber', type: 'Mineral', price: 100 });
  assert.deepEqual(DROP_CATALOG['(O)963'], { name: 'Amber Seeds', type: 'Resource', price: 70 });
  assert.deepEqual(DROP_CATALOG['(O)964'], { name: 'Moon-Bloom Seeds', type: 'Resource', price: 200 });
  assert.deepEqual(DROP_CATALOG['(O)965'], { name: 'Ghost-Cap', type: 'Resource', price: 120 });
});

// ===========================================================================
// 6. The F15 finale plan (the guardian gate's data half)
// ===========================================================================

check('finale plan: exactly three frozen guardians at the pinned tiles — the gate threshold', () => {
  // The shell's gate: `state.f15GuardiansDown >= FINALE_MONSTER_PLAN.length` flips the persisted
  // `mineGuardiansCleared`. The plan is fixed (zero draws), so every F15 kill is a guardian kill.
  assert.equal(FINALE_MONSTER_PLAN.length, 3);
  assert.ok(Object.isFrozen(FINALE_MONSTER_PLAN));
  FINALE_MONSTER_PLAN.forEach((entry) => assert.ok(Object.isFrozen(entry)));
  assert.deepEqual(
    FINALE_MONSTER_PLAN.map((e) => [e.kind, e.x, e.y]),
    [
      ['deepDweller', 10, 6],
      ['deepDweller', 16, 6],
      ['hollowed', 5, 6],
    ],
  );
});

check('finale plan: the brazier r7.5 covers two guardians; all three stand >5 tiles from the ladder', () => {
  const dist = (e, p) => Math.hypot(e.x - p.x, e.y - p.y);
  const brazier = { x: 14, y: 6 };
  assert.deepEqual(FINALE_MONSTER_PLAN.map((e) => dist(e, brazier)), [4, 2, 9]);
  const landing = { x: 19, y: 11 };
  FINALE_MONSTER_PLAN.forEach((e) => {
    assert.ok(dist(e, landing) > 5, `guardian ${e.kind}@${e.x},${e.y} must stand clear of the landing`);
  });
});

// ===========================================================================
// 7. Serializer v5 (the GameSession seams — validate -> deserialize -> emit)
// ===========================================================================

check('serializer: SAVE_GAME_VERSION is 8 (Q-166) and a fresh export carries the v5 bags plus the v7 stations bag', () => {
  // M8 bumped the schema to 6; M9 bumped it to 7 with the stations bag (state.stations);
  // Q-166 bumped it to 8 with the overworld's scenery list (locations.Overworld.scenery).
  assert.equal(SAVE_GAME_VERSION, 8);
  assert.equal(SAVE_GAME_TAG, 'harvest-hollow');
  const snap = makeSession().exportSnapshot();
  assert.equal(snap.version, 8);
  assert.equal(snap.game, SAVE_GAME_TAG);
  assert.deepEqual(snap.state.beacons, { homestead: false, woods: false, mine: false });
  assert.deepEqual(snap.state.progression, createProgressionState());
  assert.deepEqual(snap.state.stations, {
    discovered: [], greenhouse: [null, null, null, null], clinicDay: -1, colonyDay: -1, churchReads: 0, cabinCacheClaimed: false,
  });
});

check('serializer: mutate -> export -> import round-trips the beacon and progression bags', () => {
  const a = makeSession();
  a.state.daysPlayed = 4;
  a.state.beacons = { homestead: true, woods: false, mine: true };
  a.state.progression = {
    day1IntroDone: true,
    beatIndex: 2,
    starterChestClaimed: true,
    gameWon: false,
    endlessMode: false,
    mineGuardiansCleared: true,
    foragedToday: ['moonBloom'],
  };
  const b = makeSession();
  b.importSnapshot(a.exportSnapshot());
  assert.equal(b.state.daysPlayed, 4);
  assert.deepEqual(b.state.beacons, { homestead: true, woods: false, mine: true });
  assert.deepEqual(b.state.progression, a.state.progression);
});

check('serializer: the win pair normalizes on load — gameWon implies endlessMode, both ways', () => {
  // A drive-out-only save loads as endless (the load invariant: you never replay the ending).
  const a = makeSession();
  const aSnap = a.exportSnapshot();
  aSnap.state.progression = { ...createProgressionState(), gameWon: true, endlessMode: false };
  a.importSnapshot(aSnap);
  assert.equal(a.state.progression.gameWon, true);
  assert.equal(a.state.progression.endlessMode, true);
  // The stay shape survives untouched.
  const b = makeSession();
  const bSnap = b.exportSnapshot();
  bSnap.state.progression = { ...createProgressionState(), gameWon: true, endlessMode: true };
  b.importSnapshot(bSnap);
  assert.equal(b.state.progression.gameWon, true);
  assert.equal(b.state.progression.endlessMode, true);
});

check('serializer: a legacy payload (no progression, no beacons, v3) migrates to the closed tutorial', () => {
  const s = makeSession();
  const snap = s.exportSnapshot();
  snap.version = 3;
  delete snap.state.progression;
  delete snap.state.beacons;
  s.importSnapshot(snap);
  assert.deepEqual(s.state.beacons, { homestead: false, woods: false, mine: false }); // all dark (Q-5)
  assert.deepEqual(s.state.progression, legacyProgressionState()); // intro closed, beats done
});

check('serializer: a corrupt beatIndex falls back to done; foragedToday keeps only strings', () => {
  const s = makeSession();
  const snap = s.exportSnapshot();
  snap.state.progression = {
    ...createProgressionState(),
    beatIndex: 99,
    foragedToday: ['moonBloom', 42, null],
  };
  s.importSnapshot(snap);
  assert.equal(s.state.progression.beatIndex, BEATS_DONE); // out-of-range -> the fresh default (4)
  assert.deepEqual(s.state.progression.foragedToday, ['moonBloom']);
});

check('serializer: validate rejects BEFORE mutation — a bad version or tag throws VALIDATION_FAILED', () => {
  const a = makeSession();
  a.state.daysPlayed = 7;
  a.state.beacons = { homestead: true, woods: false, mine: false };
  const aSnap = a.exportSnapshot();
  aSnap.version = 99;
  assert.throws(() => a.importSnapshot(aSnap), (err) => err.code === 'VALIDATION_FAILED');
  assert.equal(a.state.daysPlayed, 7); // untouched — the gate runs before any mutation
  assert.deepEqual(a.state.beacons, { homestead: true, woods: false, mine: false });

  const b = makeSession();
  const bSnap = b.exportSnapshot();
  bSnap.game = 'not-harvest-hollow';
  assert.throws(() => b.importSnapshot(bSnap), (err) => err.code === 'VALIDATION_FAILED');
});

// ===========================================================================
// 8. World topology — the in-place flips (Q-7) and the rail geometry
// ===========================================================================

check('highway: the closed Overworld pins the SE Fallen Tree, the MIST roadblock and the fade loop warps', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const tree = OVERWORLD_LANDMARKS.fallenTree;
  assert.equal(overworld.getObjectAt(tree.x, tree.y)?.kind, 'tree');
  assert.equal(overworld.interactableAt(tree.x, tree.y)?.kind, 'fallenTree');
  assert.equal(tree.x, 79);
  assert.equal(tree.y, 88);
  for (const t of OVERWORLD_LOOP_WARP.triggerTiles) {
    assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.MIST, `mist (${t.x},${t.y}) must be MIST`);
    const warp = overworld.warpAt(t.x, t.y);
    assert.equal(warp?.key, OVERWORLD_KEY);
    assert.equal(warp?.fade, true);
    assert.equal(warp?.x, OVERWORLD_LOOP_WARP.landing.x);
    assert.equal(warp?.y, OVERWORLD_LOOP_WARP.landing.y);
  }
  // The outer ring stays sealed at the exit edge (row 95) both ways; the exit tiles (rows 91-94)
  // are behind the mist while the roadblock stands.
  for (let tx = OVERWORLD_HIGHWAY_EXIT.x0; tx <= OVERWORLD_HIGHWAY_EXIT.x1; tx++) {
    assert.equal(overworld.tileAt(tx, 95), TILE_TYPE.WALL);
    assert.equal(overworld.tileAt(tx, OVERWORLD_HIGHWAY_EXIT.y1), TILE_TYPE.PATH);
  }
});

check('highway: closed -> open flips in place, idempotent, and lands the fresh open build exactly', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const freshOpen = buildHollowWorld({ highwayOpen: true }).locations.get(OVERWORLD_KEY);
  applyHighwayState(overworld, true);
  applyHighwayState(overworld, true); // idempotent — a second call changes nothing
  const tree = OVERWORLD_LANDMARKS.fallenTree;
  assert.ok(overworld.getObjectAt(tree.x, tree.y) == null, 'the tree prop leaves');
  assert.equal(overworld.interactableAt(tree.x, tree.y)?.kind, 'highwayOpen');
  for (const t of OVERWORLD_LOOP_WARP.triggerTiles) {
    assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.PATH, `mist (${t.x},${t.y}) lifts to PATH`);
    assert.ok(overworld.warpAt(t.x, t.y) == null, 'the loop warp is unwired');
  }
  // The exit road tiles are open (the bottom ring tile at y = 95 stays WALL: never a walk-off).
  for (let tx = OVERWORLD_HIGHWAY_EXIT.x0; tx <= OVERWORLD_HIGHWAY_EXIT.x1; tx++) {
    assert.equal(overworld.tileAt(tx, OVERWORLD_HIGHWAY_EXIT.y1), TILE_TYPE.PATH);
    assert.equal(overworld.tileAt(tx, 95), TILE_TYPE.WALL, 'the boundary ring stays sealed when the highway opens');
  }
  assert.deepEqual(snapshot(overworld), snapshot(freshOpen));
});

check('highway: open -> closed flips back exactly to the pristine build, idempotent both ways', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const pristine = buildHollowWorld().locations.get(OVERWORLD_KEY);
  applyHighwayState(overworld, true);
  applyHighwayState(overworld, false);
  applyHighwayState(overworld, false); // idempotent
  const tree = OVERWORLD_LANDMARKS.fallenTree;
  assert.equal(overworld.getObjectAt(tree.x, tree.y)?.kind, 'tree');
  assert.equal(overworld.interactableAt(tree.x, tree.y)?.kind, 'fallenTree');
  for (const t of OVERWORLD_LOOP_WARP.triggerTiles) {
    assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.MIST);
    assert.equal(overworld.warpAt(t.x, t.y)?.fade, true);
  }
  assert.deepEqual(snapshot(overworld), snapshot(pristine));
});

check('highway: the epilogue trigger tiles pin (the SE exit road, and only there)', () => {
  const { x0, x1, y0, y1 } = OVERWORLD_HIGHWAY_EXIT;
  assert.equal(x0, 80);
  assert.equal(x1, 81);
  assert.equal(y0, 91);
  assert.equal(y1, 94);
  assert.equal(isHighwayExitTile(x0, y0), true);
  assert.equal(isHighwayExitTile(x1, y1), true);
  assert.equal(isHighwayExitTile(x0, y1), true);
  assert.equal(isHighwayExitTile(x0 - 1, y0), false);
  assert.equal(isHighwayExitTile(x1 + 1, y0), false);
  assert.equal(isHighwayExitTile(x0, y0 - 1), false);
  assert.equal(isHighwayExitTile(x0, y1 + 1), false);
  assert.equal(isHighwayExitTile(41, 16), false, 'the old Crossroads row-16 exit is not the exit any more');
});

check('beacon topology: Beacon #1 flips its prop and message in place, unlight == pristine', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const pristine = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const b = OVERWORLD_LANDMARKS.beacon1;
  const prop = overworld.getObjectAt(b.x, b.y);
  assert.ok(prop != null);
  assert.equal(prop.kind, 'beacon');
  assert.notEqual(prop.lit, true); // dark at boot
  applyBeaconRelight(overworld, 'homestead');
  applyBeaconRelight(overworld, 'homestead'); // idempotent
  assert.equal(overworld.getObjectAt(b.x, b.y).lit, true);
  assert.match(overworld.interactableAt(b.x, b.y).message, /refills your lantern/);
  applyBeaconUnlight(overworld, 'homestead');
  applyBeaconUnlight(overworld, 'homestead'); // idempotent
  assert.equal(overworld.getObjectAt(b.x, b.y).lit, false);
  assert.deepEqual(snapshot(overworld), snapshot(pristine)); // Q-7: byte-identical rollback
});

check('beacon topology: relit Beacon #2 == the fresh woodsLit build; unlight == pristine (Q-7)', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const pristine = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const freshLit = buildHollowWorld({ woodsLit: true }).locations.get(OVERWORLD_KEY);
  const b2 = OVERWORLD_LANDMARKS.beacon2;
  // Dark pins: the beacon is cold and the deeper patches do not exist yet.
  assert.notEqual(overworld.getObjectAt(b2.x, b2.y)?.lit, true);
  for (const spot of DEEP_GHOST_CAP_FORAGE_SPOTS) {
    assert.ok(overworld.interactableAt(spot.tx, spot.ty) == null, `deep spot ${spot.tx},${spot.ty} must be dark`);
    assert.ok(overworld.getObjectAt(spot.tx, spot.ty) == null);
  }
  applyBeaconRelight(overworld, 'woods');
  applyBeaconRelight(overworld, 'woods'); // idempotent
  assert.equal(overworld.getObjectAt(b2.x, b2.y).lit, true);
  for (const spot of DEEP_GHOST_CAP_FORAGE_SPOTS) {
    assert.equal(overworld.interactableAt(spot.tx, spot.ty)?.kind, 'ghostCap');
    assert.equal(overworld.getObjectAt(spot.tx, spot.ty)?.kind, 'ghostCap');
  }
  assert.deepEqual(snapshot(overworld), snapshot(freshLit)); // the glade fog and the deep spots included
  applyBeaconUnlight(overworld, 'woods');
  applyBeaconUnlight(overworld, 'woods'); // idempotent
  assert.equal(overworld.getObjectAt(b2.x, b2.y).lit, false);
  for (const spot of DEEP_GHOST_CAP_FORAGE_SPOTS) {
    assert.ok(overworld.interactableAt(spot.tx, spot.ty) == null, 'the deep patches leave on unlight');
    assert.ok(overworld.getObjectAt(spot.tx, spot.ty) == null);
  }
  assert.deepEqual(snapshot(overworld), snapshot(pristine));
});

check('rail geometry: the watcher stands walkable exactly 8 tiles south of the porch light', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const porch = OVERWORLD_LANDMARKS.porch;
  assert.equal(porch.x, 28, 'the porch light tile is legacy Homestead (24,11) + origin (4,2)');
  assert.equal(porch.y, 13);
  assert.equal(overworld.tileAt(porch.x, porch.y), TILE_TYPE.PATH); // the porch light tile
  const watch = { x: porch.x, y: porch.y + 8 }; // (28, 21) - legacy Homestead (24, 19)
  assert.equal(watch.x, 28);
  assert.equal(watch.y, 21);
  assert.equal(overworld.tileAt(watch.x, watch.y), TILE_TYPE.GRASS); // the watcher's pinned tile
  assert.notEqual(overworld.isCollidingPosition(probe(watch.x, watch.y), parkedFarmer()), true, 'the watcher tile must be walkable');
  assert.equal(Math.hypot(watch.x - porch.x, watch.y - porch.y), 8);
});

check('rail geometry: the crawler band sits on the far-field soil tiles', () => {
  const overworld = buildHollowWorld().locations.get(OVERWORLD_KEY);
  // The field is soil from (12,22) to (21,29) on the Overworld (legacy (8,20)-(17,27) + origin);
  const f = OVERWORLD_LANDMARKS.field;
  assert.equal(f.x0, 12);
  assert.equal(f.x1, 21);
  assert.equal(f.y1 - 1, 28);
  assert.equal(f.y1, 29);
  for (const [tx, ty] of [[f.x0, f.y1 - 1], [f.x1, f.y1], [14, f.y1 - 1], [f.x0, f.y0], [f.x1, f.y0]]) {
    assert.equal(overworld.tileAt(tx, ty), TILE_TYPE.SOIL, `band tile ${tx},${ty} must be soil`);
  }
});

// ===========================================================================
// 9. Gate-2 regressions — the six review blockers plus the accepted nits
// ===========================================================================

check('starter chest: pre-chest purchases in the gear slots are relocated, never destroyed (B5)', () => {
  // A fresh run boots empty-handed right beside the shops, so a Day-1 purchase lands in a gear
  // slot before the chest is claimed. The grant must move it aside, not overwrite it.
  const slots = new Array(26).fill(null); // the unified pack: 8 hotbar + 18 backpack
  const purchaseA = { name: 'Bought before the chest' };
  const purchaseB = { name: 'Another early buy' };
  slots[0] = purchaseA;
  slots[3] = purchaseB;
  const ctx = { items: { items: slots }, selectTool: () => {} };
  Player.prototype.grantStarterChestGear.call(ctx);
  assert.ok(slots.includes(purchaseA), 'purchase A must survive the grant');
  assert.ok(slots.includes(purchaseB), 'purchase B must survive the grant');
  // The six gear slots hold the starter loot in TOOL_ORDER shape.
  assert.ok(slots[0] instanceof Hoe, 'slot 0 is the stone hoe');
  assert.ok(slots[1] instanceof WateringCan, 'slot 1 is the stone watering can');
  assert.equal(slots[2].stack, 6, 'the turnip-seed stack (6) lands in the sowing slot');
  assert.ok(slots[3] instanceof Pickaxe, 'slot 3 is the stone pickaxe');
  assert.ok(slots[4] instanceof Axe, 'slot 4 is the stone axe');
  assert.ok(slots[5] != null, 'slot 5 carries the rusty sword');
  // The Sun-Flax stack (4) lands in the first free slot at/after the hotbar — the relocated
  // purchases sit at the pack's far end, so slot 6 is still free.
  const flax = slots.slice(6).find((item) => item?.qualifiedItemId === ITEM_SUN_FLAX_SEEDS);
  assert.ok(flax != null && flax.stack === 4, 'the Sun-Flax stack (4) lands after the hotbar');
  // A full pack still destroys nothing: the relocations land past the hotbar and every
  // pre-existing item survives (2 purchases + 6 starter gear + the flax stack = 9 items).
  assert.ok(slots.slice(6).includes(purchaseA) && slots.slice(6).includes(purchaseB), 'relocations land past the hotbar');
  assert.equal(slots.filter((item) => item != null).length, 9);
});

check('serializer: a partial progression payload degrades per-field — a missing key keeps the legacy default', () => {
  // The Gate-2 nit: `starterChestClaimed` used the bare `=== true` coercion while `day1IntroDone`
  // rides its own boolean check. A hand-built payload missing the key must degrade to
  // `legacyProgressionState()`'s value (true — the chest is not re-grantable on a legacy run),
  // while every PRESENT field still rides through untouched.
  const s = makeSession();
  const snap = s.exportSnapshot();
  const partial = { ...createProgressionState() };
  delete partial.starterChestClaimed;
  snap.state.progression = partial;
  s.importSnapshot(snap);
  assert.equal(s.state.progression.starterChestClaimed, legacyProgressionState().starterChestClaimed);
  assert.equal(s.state.progression.day1IntroDone, partial.day1IntroDone, 'present fields ride through');
});

check('gate-2 (B1): the Highway Exit trigger is Overworld-only', () => {
  // The exit tile test must gate on the active location, not the tile alone (the unified map
  // still has other locations registered beside it).
  assert.match(gameSrc, /session\.activeLocationKey === OVERWORLD_KEY[\s\S]{0,400}isHighwayExitTile\(/);
});

check('gate-2 (B2): the watcher melt is gated on the watcher\'s own currentLocation', () => {
  // Tile coordinates overlap between maps; the melt check must verify the watcher lives in THIS
  // location (the seam `addCharacter` maintains) before any distance test runs.
  assert.match(gameSrc, /state\.railWatcher\.currentLocation === loc/);
  assert.match(gameSrc, /RAIL_MELT_DISTANCE_SQ/);
  assert.ok(!gameSrc.includes('< 6.25'), 'the melt radius must not be re-hardcoded');
});

check('gate-2 (B3): rebuildWorldLights re-seeds the F15 brazier off the live beacon bag', () => {
  // The shaft-borne brazier light lived only in commands.js's per-entry seed; the rebuild strips
  // it and nothing replanted it until the next entry. The rebuild now re-seeds it when
  // `beacons.mine` is lit and UndergroundMine15 is registered.
  assert.match(gameSrc, /isBeaconLit\(session\.state\.beacons, 'mine'\)[\s\S]{0,900}seedStaticLight\(registry, key, spot\.x, spot\.y, 'beacon', 7\.5\)/);
  assert.match(gameSrc, /FINALE_MINE_LEVEL/);
});

check('gate-2 (B4): resuming a won session normalizes endlessMode (the serializer invariant)', () => {
  // startPlaying lifts the LIVE session with no deserialize — the load invariant (`gameWon`
  // implies `endlessMode`) must be applied here too, or Drive Out -> T -> Space resumes a stuck
  // non-endless post-win state.
  assert.match(gameSrc, /resumed\?\.gameWon === true\) resumed\.endlessMode = true/);
});

check('gate-2 (B6): the F15 guardian counter resets on the morning rollover', () => {
  // Three reset sites: KeyR, SNAPSHOT_IMPORTED, and beginSleep's morning callback (ADVANCE_DAY
  // clears the shafts, so tomorrow's F15 brings all three guardians back).
  const resets = gameSrc.match(/state\.f15GuardiansDown = 0;/g) ?? [];
  assert.equal(resets.length, 3, 'KeyR, SNAPSHOT_IMPORTED and the morning callback all reset it');
  // The morning reset sits with the dawn despawn in the beginSleep callback.
  assert.match(gameSrc, /despawnNightThreats\(\);\s*\/\/[^\n]*\n(?:[^\n]*\n){0,12}[^\n]*state\.f15GuardiansDown = 0;/);
});

check('gate-2 nits: Q-163 single-source rail distances, swallowed refused harvest, no unused imports', () => {
  // Q-163: the watcher tile derives from the porch light + the plan's standoff, the melt radius
  // reads the plan's meltDistance — NIGHT1_RAIL stays the rail's only source.
  assert.match(gameSrc, /NIGHT1_RAIL\.dormantStare\.standoffTiles/);
  assert.match(gameSrc, /NIGHT1_RAIL\.dormantStare\.meltDistance \*\* 2/);
  // The refused night-harvest press is SWALLOWED — a fall-through tool swing would let the
  // heavy hitters destroy the mature Moon-Bloom the toast just promised is protected.
  assert.match(gameSrc, /return true; \/\/ the press was spent on the bloom/);
  // A full pack refuses the forage grant instead of spending the day's pick on a lost bloom.
  assert.match(gameSrc, /Your pack is full — the bloom stays where it grows/);
  // The unused-import list from the review is gone (source-text pin, not just the import line).
  for (const sym of [
    'day1Active', 'activeBeat', 'buildRunSummary', 'BEATS_DONE',
    'canRefillLantern', 'BEACON_RECIPES', 'seedDeepForaging',
    'MOON_BLOOM_FORAGE_SPOTS', 'GHOST_CAP_FORAGE_SPOTS', 'DEEP_GHOST_CAP_FORAGE_SPOTS',
  ]) {
    assert.ok(!gameSrc.includes(sym), `${sym} must not linger in game.js`);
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