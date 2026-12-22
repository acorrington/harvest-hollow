/**
 * verify-milestone9.mjs — Milestone 9 "The Hollow Wakes" verification suite.
 *
 * Covers the five workstreams and the shared foundation:
 *   1. the diegetic road map (js/world/hollowMap.js: markers, regions, water, roads, signposts,
 *      discovery, objective pins) and the world's signpost props;
 *   2. the seven interior stations (js/world/hollowStations.js pure rules + their interactables in
 *      the built interiors);
 *   3. the survival-coupled crops (Wick-Reed, Ember-Beet), the lit-field growth bonus
 *      (js/crops/litGrowth.js + ADVANCE_DAY end to end) and the Days 2-5 leads (nextLead);
 *   4. the balance pass (telegraphFor, mineTierOf, MINE_BANDS invariants, traversal/pacing BFS,
 *      the crop economy sheet's niches);
 *   5. the living town (NpcRoutine stops + commuteAt, the commute routes on the built overworld,
 *      the 17:30 eve bell edge and the half-open commute windows);
 *   6. the save v7 migration (migrateV6ToV7) and the stations bag round-trip.
 *
 * Run with:  node tests/verify-milestone9.mjs
 */
import assert from 'node:assert/strict';

import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { CROP_DATA, TILE_TYPE, SEED_FOR_TOOL, SIM_TILE } from '../games/harvest-hollow/constants.js';
import { DROP_CATALOG } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import { SAVE_GAME_VERSION, SAVE_GAME_TAG } from '../games/harvest-hollow/ruleset/serializer.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import {
  OVERWORLD_KEY, OVERWORLD_ORIGINS, OVERWORLD_LANDMARKS, OVERWORLD_START,
  OVERWORLD_ZONE_IDS, overworldZoneRect,
} from '../js/world/overworld.js';
import {
  HOLLOW_MAP_MARKERS, HOLLOW_MAP_REGIONS, HOLLOW_MAP_ROADS, HOLLOW_MAP_WATER,
  MAP_DISCOVERY_RADIUS, SIGNPOSTS, discoverAround, markerById, objectivePin,
} from '../js/world/hollowMap.js';
import {
  CABIN_CACHE_GRANTS, CHURCH_LEAVES, CLINIC_REST, COLONY_MEAL, GREENHOUSE_GROWTH_PER_DAY,
  GREENHOUSE_PLOT_COUNT, MILL_RECIPES, MILL_RECIPE_IDS, claimCabinCache, churchNextLeaf,
  clinicAvailable, clinicRest, colonyAvailable, colonyEat, createStationsState, cropTotalDays,
  greenhouseAdvanceDay, greenhouseHarvest, greenhousePlant, greenhousePlotState, millQuote,
  sanitizeStations,
} from '../js/world/hollowStations.js';
import {
  HOLLOW_SCENERY_SAVE_VERSION, HOLLOW_STATIONS_SAVE_VERSION, migrateV6ToV7, migrateV7ToV8,
} from '../js/world/saveMigration.js';
import { migrateV5ToV6 } from '../js/world/overworldMigration.js';
import { DIRT_STATE, HoeDirt } from '../js/terrain/HoeDirt.js';
import { applyLitGrowth, coveredByRepelLight, dirtGrowsTonight, dirtStillGrows, litGrowthKeys } from '../js/crops/litGrowth.js';
import { CONSUMABLES } from '../js/items/Consumables.js';
import {
  ITEM_AMBER, ITEM_AMBER_OIL, ITEM_COPPER_BAR, ITEM_DINER_STEW, ITEM_EMBER_BEET,
  ITEM_EMBER_BEET_SEEDS, ITEM_GOLD_BAR, ITEM_GOLDEN_SQUASH, ITEM_GOLDEN_SQUASH_SEEDS,
  ITEM_IRON_BAR, ITEM_LANTERN_OIL, ITEM_MOON_BLOOM, ITEM_MOON_BLOOM_SEEDS, ITEM_PARSNIP,
  ITEM_PARSNIP_SEEDS, ITEM_SHADOW_DUST, ITEM_SUN_FLAX, ITEM_SUN_FLAX_SEEDS, ITEM_TORCH, ITEM_TURNIP,
  ITEM_TURNIP_SEEDS, ITEM_WICK_REED, ITEM_WICK_REED_SEEDS, ITEM_WOOD, TOWNSFOLK, TOWNSFOLK_IDS,
} from '../js/npcs/townsfolkData.js';
import { BEACON_RECIPES } from '../js/lighting/beacons.js';
import { BEACON_LEADS, createProgressionState, endDay1, legacyProgressionState, nextLead } from '../js/progression/hollowProgression.js';
import { TELEGRAPH_RANGE_TILES, telegraphFor } from '../js/monsters/monsterData.js';
import { MINE_BANDS, MINE_FINAL_LEVEL, mineTierOf } from '../js/monsters/mineMonsterBands.js';
import { COMMUTE_WINDOWS, STROLL_WINDOW, commuteAt, routineAt, strollAt } from '../js/npcs/NpcRoutine.js';
import { CURFEW_EVE_MINUTE, DAY_START_MINUTE, NIGHTFALL_MINUTE, curfewEveEdge } from '../js/lighting/HollowClock.js';
import { placeLight, createLightRegistry } from '../js/lighting/LightRegistry.js';
import { GameSession } from '../engine/GameSession.js';
import { Farmer } from '../js/characters/Farmer.js';
import { WorldDate } from '../js/calendar/WorldDate.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

const { locations: hollow } = buildHollowWorld();
const overworld = hollow.get(OVERWORLD_KEY);
const L = OVERWORLD_LANDMARKS;
const PARK = -4096;
const park = {
  isFarmer: true,
  pollInput() {},
  speed: 2,
  addedSpeed: 0,
  position: { x: PARK, y: PARK },
  getBoundingBox() { return { x: PARK, y: PARK, width: 12, height: 8 }; },
  update() {},
};
/** A 12x8 box centred on one tile: asks the collision core about that tile only. */
function probe(tx, ty) {
  return { x: tx * SIM_TILE + SIM_TILE / 2 - 6, y: ty * SIM_TILE + SIM_TILE / 2 - 4, width: 12, height: 8 };
}
const walkable = (loc, tx, ty) => tx >= 0 && ty >= 0 && tx < loc.width && ty < loc.height
  && !loc.isCollidingPosition(probe(tx, ty), park);

// ---------------------------------------------------------------------------
// Section 1: the diegetic road map
// ---------------------------------------------------------------------------

check('map: markers are unique, in bounds, and every coordinate derives from the overworld landmarks', () => {
  const ids = new Set();
  for (const m of HOLLOW_MAP_MARKERS) {
    assert.ok(!ids.has(m.id), `duplicate marker id ${m.id}`);
    ids.add(m.id);
    assert.ok(['building', 'beacon', 'site', 'landmark', 'water'].includes(m.kind), `bad kind ${m.kind}`);
    assert.ok(m.x >= 1 && m.x <= 118 && m.y >= 1 && m.y <= 94, `${m.id} (${m.x},${m.y}) out of bounds`);
    assert.ok(typeof m.label === 'string' && m.label.length > 0, `${m.id} needs a label`);
    assert.equal(markerById(m.id), m);
  }
  const buildings = HOLLOW_MAP_MARKERS.filter((m) => m.kind === 'building');
  assert.equal(buildings.length, 12, 'twelve enterable buildings on the map');
  const doorOf = {
    farmhouse: L.farmhouseDoor, forge: L.forgeDoor, apothecary: L.apothecaryDoor, diner: L.dinerDoor,
    watchtower: L.watchtowerDoor, clinic: L.clinicDoor, church: L.churchDoor, colonyHouse: L.colonyHouse,
    greenhouse: L.greenhouse, cabinOne: L.cabinOne, cabinTwo: L.cabinTwo, oldMill: L.oldMill,
  };
  for (const b of buildings) {
    assert.deepEqual({ x: b.x, y: b.y }, { x: doorOf[b.id].x, y: doorOf[b.id].y }, `${b.id} sits on its door landmark`);
    assert.equal(overworld.tileAt(b.x, b.y), TILE_TYPE.DOOR, `${b.id} marker tile is the DOOR tile`);
  }
  assert.deepEqual({ x: markerById('beacon1').x, y: markerById('beacon1').y }, { x: L.beacon1.x, y: L.beacon1.y });
  assert.deepEqual({ x: markerById('beacon2').x, y: markerById('beacon2').y }, { x: L.beacon2.x, y: L.beacon2.y });
  assert.deepEqual({ x: markerById('town').x, y: markerById('town').y }, { x: L.streetlamp.x, y: L.streetlamp.y });
  assert.deepEqual({ x: markerById('crashSite').x, y: markerById('crashSite').y }, { x: L.fallenTree.x, y: L.fallenTree.y });
  assert.deepEqual({ x: markerById('mineArch').x, y: markerById('mineArch').y }, { x: L.mineArch.x, y: L.mineArch.y });
  assert.equal(markerById('nope'), null);
});

check('map: regions and water mirror overworldZoneRect and the landmark rects', () => {
  assert.deepEqual(HOLLOW_MAP_REGIONS.map((r) => r.id), [...OVERWORLD_ZONE_IDS]);
  for (const region of HOLLOW_MAP_REGIONS) assert.deepEqual(region.rect, overworldZoneRect(region.id));
  const rectOf = Object.fromEntries(HOLLOW_MAP_WATER.map((w) => [w.id, w.rect]));
  assert.deepEqual(rectOf.lake, L.lake);
  assert.deepEqual(rectOf.millpond, L.millpond);
  assert.deepEqual(rectOf.townTarn, L.townPond);
  assert.deepEqual(rectOf.homesteadPond, L.pond);
  assert.deepEqual(rectOf.middlePond, L.middlePond);
  const lakeMarker = markerById('lake');
  assert.deepEqual({ x: lakeMarker.x, y: lakeMarker.y }, { x: 89, y: 16 }, 'lake marker sits at the lake centre');
});

check('map: the roads start and end on landmarks and stay inside the grid', () => {
  const roads = Object.fromEntries(HOLLOW_MAP_ROADS.map((r) => [r.id, r.points]));
  for (const [id, pts] of Object.entries(roads)) {
    assert.ok(pts.length >= 2, `${id} needs at least two points`);
    for (const [x, y] of pts) assert.ok(x >= 0 && x <= 119 && y >= 0 && y <= 95, `${id} point (${x},${y}) off-grid`);
  }
  assert.deepEqual(roads.highway[0], [L.highwayEntry.x, L.highwayEntry.y]);
  assert.ok(roads.highway.some(([x, y]) => x === L.homesteadWestGate.x && y === L.homesteadWestGate.y), 'highway passes the west gate');
  assert.ok(roads.highway.some(([x, y]) => x === L.homesteadEastGate.x && y === L.homesteadEastGate.y), 'highway passes the east gate');
  assert.ok(roads.highway.some(([x, y]) => x === L.townAvenue.x0 && y === L.townAvenue.y0), 'highway reaches the town avenue top');
  assert.deepEqual(roads.townStreet[0], [L.crossroadsWestGate.x, L.crossroadsWestGate.y + 0.5]);
  assert.deepEqual(roads.townStreet[1], [L.crossroadsEastGate.x, L.crossroadsEastGate.y + 0.5]);
  assert.deepEqual(roads.woodsTrail[0], [L.homesteadSouthGate.x, L.homesteadSouthGate.y]);
  assert.deepEqual(roads.woodsTrail[1], [L.woodsNorthGate.x, L.woodsNorthGate.y]);
  assert.deepEqual(roads.woodsTrail[2], [L.mineLanding.x, L.mineLanding.y]);
  assert.deepEqual(roads.eastTrail[roads.eastTrail.length - 1], [L.lakeEastShore.x, L.lakeEastShore.y]);
  assert.deepEqual(roads.colonyTrail[0], [L.colonyHouseLanding.x, L.colonyHouseLanding.y]);
});

check('map: five signposts stand on free solid posts with a walkable neighbour and speak directions', () => {
  assert.equal(SIGNPOSTS.length, 5);
  const ids = new Set();
  for (const post of SIGNPOSTS) {
    assert.ok(!ids.has(post.id));
    ids.add(post.id);
    const prop = overworld.getObjectAt(post.x, post.y);
    assert.equal(prop?.kind, 'signpost', `${post.id} must plant a signpost prop at (${post.x},${post.y})`);
    assert.equal(prop.solid, true, `${post.id} post is solid`);
    assert.equal(overworld.tileAt(post.x, post.y), TILE_TYPE.GRASS, `${post.id} stands on grass, never on a road`);
    assert.equal(overworld.interactableAt(post.x, post.y)?.kind, 'signpost');
    assert.equal(overworld.interactableAt(post.x, post.y)?.message, post.text);
    assert.ok(post.text.length > 20 && /(Homestead|Crossroads|Deep Woods|Colony House|Old Mill|lake|Mine|Crash Site)/.test(post.text), `${post.id} names a destination`);
    const adjacent = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => walkable(overworld, post.x + dx, post.y + dy));
    assert.ok(adjacent.length >= 1, `${post.id} needs a walkable neighbour`);
    assert.equal(walkable(overworld, post.x, post.y), false, `${post.id} post blocks`);
  }
});

check('map: discoverAround reveals markers within the Chebyshev radius and never mutates its input', () => {
  assert.equal(MAP_DISCOVERY_RADIUS, 9);
  const none = [];
  const atSpawn = discoverAround(none, OVERWORLD_START.x, OVERWORLD_START.y);
  assert.deepEqual(none, [], 'input array untouched');
  assert.ok(atSpawn.added.includes('crashSite'), 'the Crash Site is visible from the spawn');
  assert.equal(atSpawn.added.includes('town'), false, 'the town is not visible from the Crash Site');
  const atTown = discoverAround(atSpawn.discovered, L.streetlamp.x, L.streetlamp.y);
  for (const id of ['town', 'clinic', 'church']) assert.ok(atTown.added.includes(id), `town reveals ${id}`);
  assert.equal(atTown.added.includes('oldMill'), false);
  const again = discoverAround(atTown.discovered, L.streetlamp.x, L.streetlamp.y);
  assert.deepEqual(again.added, [], 'already-known markers are not added twice');
  assert.deepEqual(again.discovered, atTown.discovered);
  const wide = discoverAround([], L.streetlamp.x, L.streetlamp.y, 60);
  assert.ok(wide.added.includes('oldMill') && wide.added.includes('beacon1'), 'a wider radius reaches further');
  const old = ['custom'];
  const res = discoverAround(old, 0, 0, 1);
  assert.deepEqual(res.added, []);
  assert.deepEqual(res.discovered, ['custom']);
});

check('map: objectivePin rings the right tile for each objective source', () => {
  assert.deepEqual(objectivePin({ source: 'beat', id: 'beat1' }), { x: L.vanceStart.x, y: L.vanceStart.y, label: 'Vance — Crash Site' });
  assert.deepEqual(objectivePin({ source: 'beat', id: 'beat2' }), { x: L.porchChest.x, y: L.porchChest.y, label: 'Porch chest — Homestead' });
  assert.deepEqual(objectivePin({ source: 'beat', id: 'beat3' }), { x: L.streetlamp.x, y: L.streetlamp.y, label: 'The Crossroads' });
  assert.deepEqual(objectivePin({ source: 'beat', id: 'beat4' }), { x: L.porch.x, y: L.porch.y, label: 'Home before the bell' });
  assert.equal(objectivePin({ source: 'win', id: 'win' }).x, L.vanceExit.x);
  assert.equal(objectivePin({ source: 'errand', id: 'firstLight' }).x, L.dinerDoor.x, 'errands pin the notice board in the Diner');
  assert.equal(objectivePin({ source: 'hint', id: 'hint' }), null);
  assert.equal(objectivePin({ source: 'epilogue', id: 'endless' }), null);
  assert.equal(objectivePin(null), null);
});

// ---------------------------------------------------------------------------
// Section 2: the seven interior stations
// ---------------------------------------------------------------------------

check('stations: fresh bag shape and sanitizeStations degrade junk safely', () => {
  const fresh = createStationsState();
  assert.deepEqual(fresh, {
    discovered: [], greenhouse: [null, null, null, null], clinicDay: -1, colonyDay: -1, churchReads: 0, cabinCacheClaimed: false,
  });
  assert.deepEqual(sanitizeStations(null), createStationsState());
  const cleaned = sanitizeStations({
    discovered: ['town', 'town', 42, 'clinic'],
    greenhouse: [{ seed: '951', growth: 3.9 }, { seed: '' }, { seed: '966', growth: -4 }, 'junk', { seed: '968', growth: 2 }],
    clinicDay: 'x', colonyDay: 4.5, churchReads: -2, cabinCacheClaimed: 1,
  });
  assert.deepEqual(cleaned.discovered, ['town', 'clinic']);
  assert.deepEqual(cleaned.greenhouse, [{ seed: '951', growth: 3 }, null, { seed: '966', growth: 0 }, null]);
  assert.equal(cleaned.clinicDay, -1);
  assert.equal(cleaned.colonyDay, -1);
  assert.equal(cleaned.churchReads, 0);
  assert.equal(cleaned.cabinCacheClaimed, false);
  assert.equal(sanitizeStations({ clinicDay: 3, colonyDay: 2, churchReads: 5, cabinCacheClaimed: true }).clinicDay, 3);
});

check('stations: greenhouse beds plant, grow two growth-days a day, are season-proof, and harvest once mature', () => {
  const s = createStationsState();
  assert.equal(GREENHOUSE_PLOT_COUNT, 4);
  assert.equal(GREENHOUSE_GROWTH_PER_DAY, 2);
  assert.equal(cropTotalDays(CROP_DATA['951']), 4, 'turnip: 4 phase-days');
  assert.equal(greenhousePlant(s, 4, '951', CROP_DATA).ok, false, 'plot index is 0..3');
  assert.equal(greenhousePlant(s, 0, '951', CROP_DATA).ok, true);
  assert.equal(greenhousePlant(s, 0, '968', CROP_DATA).ok, false, 'occupied bed refuses');
  assert.equal(greenhousePlant(s, 1, 'no-such-seed', CROP_DATA).ok, false, 'unknown seed refuses');
  assert.deepEqual(s.greenhouse[0], { seed: '951', growth: 0 });
  greenhouseAdvanceDay(s, CROP_DATA);
  assert.equal(s.greenhouse[0].growth, 2, 'turnip: 2 growth-days after one day');
  assert.equal(greenhousePlotState(s.greenhouse[0], CROP_DATA).mature, false);
  assert.equal(greenhouseHarvest(s, 0, CROP_DATA).ok, false, 'not harvestable yet');
  greenhouseAdvanceDay(s, CROP_DATA);
  assert.equal(s.greenhouse[0].growth, 4, 'turnip: capped at its 4-day total');
  assert.equal(greenhousePlotState(s.greenhouse[0], CROP_DATA).mature, true, '4 growth-days in 2 calendar days = twice the field pace');
  greenhouseAdvanceDay(s, CROP_DATA);
  assert.equal(s.greenhouse[0].growth, 4, 'growth caps at maturity');
  const picked = greenhouseHarvest(s, 0, CROP_DATA);
  assert.deepEqual(picked, { ok: true, itemId: '(O)950', seedId: '951' });
  assert.equal(s.greenhouse[0], null, 'harvest clears the bed');
  // Wick-Reed (2 days) and Ember-Beet (3 days) mature in one and two greenhouse days.
  greenhousePlant(s, 2, '966', CROP_DATA);
  greenhouseAdvanceDay(s, CROP_DATA);
  assert.equal(greenhousePlotState(s.greenhouse[2], CROP_DATA).mature, true, 'Wick-Reed matures after one greenhouse day');
  assert.equal(greenhouseAdvanceDay({ ...s, greenhouse: [null, null, null, null] }, CROP_DATA), 0);
  assert.equal(CROP_DATA['964'].nightHarvestOnly, true, 'Moon-Bloom keeps its night-harvest gate in the beds too');
});

check('stations: the Old Mill recipes quote, consume and output the documented wares', () => {
  assert.deepEqual(MILL_RECIPE_IDS, ['turnipOil', 'squashStew', 'wickOil', 'amberOil']);
  assert.deepEqual(MILL_RECIPES.turnipOil.inputs, { [ITEM_TURNIP]: 2 });
  assert.deepEqual(MILL_RECIPES.turnipOil.output, { [ITEM_LANTERN_OIL]: 1 });
  assert.deepEqual(MILL_RECIPES.squashStew.inputs, { [ITEM_GOLDEN_SQUASH]: 1, [ITEM_TURNIP]: 1 });
  assert.deepEqual(MILL_RECIPES.squashStew.output, { [ITEM_DINER_STEW]: 1 });
  assert.deepEqual(MILL_RECIPES.wickOil.inputs, { [ITEM_WICK_REED]: 2 });
  assert.deepEqual(MILL_RECIPES.wickOil.output, { [ITEM_LANTERN_OIL]: 2 });
  assert.deepEqual(MILL_RECIPES.amberOil.inputs, { [ITEM_AMBER]: 1, [ITEM_SUN_FLAX]: 1 });
  assert.deepEqual(MILL_RECIPES.amberOil.output, { [ITEM_AMBER_OIL]: 1 });
  const counts = { [ITEM_TURNIP]: 1, [ITEM_GOLDEN_SQUASH]: 1, [ITEM_WICK_REED]: 2 };
  const short = millQuote('turnipOil', (id) => counts[id] ?? 0);
  assert.equal(short.ok, false);
  assert.deepEqual(short.missing, [{ itemId: ITEM_TURNIP, need: 2, have: 1 }]);
  assert.equal(millQuote('squashStew', (id) => counts[id] ?? 0).ok, true);
  assert.equal(millQuote('wickOil', (id) => counts[id] ?? 0).ok, true);
  assert.equal(millQuote('amberOil', (id) => counts[id] ?? 0).ok, false);
  assert.equal(millQuote('nope', () => 99).recipe, null);
});

check('stations: Colony House meal, Clinic cot, Church ledger and the cabin cache are once-a-day / one-time as documented', () => {
  const s = createStationsState();
  assert.equal(colonyAvailable(s, 1), true);
  assert.equal(colonyEat(s, 1), true);
  assert.equal(colonyAvailable(s, 1), false);
  assert.equal(colonyEat(s, 1), false);
  assert.equal(colonyAvailable(s, 2), true, 'a new day re-opens the hearth');
  assert.equal(clinicAvailable(s, 1), true);
  assert.equal(clinicRest(s, 1), true);
  assert.equal(clinicRest(s, 1), false);
  assert.equal(clinicAvailable(s, 2), true);
  assert.equal(COLONY_MEAL.stamina, 40);
  assert.equal(COLONY_MEAL.health, 25);
  assert.equal(CLINIC_REST.health, 25);
  // The ledger cycles through every leaf and wraps.
  assert.equal(CHURCH_LEAVES.length, 7);
  const seen = [];
  for (let i = 0; i < CHURCH_LEAVES.length + 1; i++) seen.push(churchNextLeaf(s).index);
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 0]);
  assert.equal(s.churchReads, 8);
  // The first three leaves carry the beacon needs read off BEACON_RECIPES (no drift).
  const need = (id) => Object.values(BEACON_RECIPES[id].inputs);
  for (const [i, id] of [[0, 'homestead'], [1, 'woods'], [2, 'mine']]) {
    for (const n of need(id)) assert.ok(CHURCH_LEAVES[i].includes(String(n)), `leaf ${i + 1} names ${n}`);
  }
  assert.ok(CHURCH_LEAVES[0].includes('Homestead') && CHURCH_LEAVES[1].includes('Moon-Blooms') && CHURCH_LEAVES[1].includes('after dark'));
  // The cabin cache: one-time.
  assert.deepEqual(CABIN_CACHE_GRANTS, { [ITEM_LANTERN_OIL]: 2, [ITEM_TORCH]: 3 });
  assert.equal(claimCabinCache(s), true);
  assert.equal(claimCabinCache(s), false);
  assert.equal(s.cabinCacheClaimed, true);
});

check('stations: every station interactable is wired in its interior at the documented prop tile', () => {
  const at = (key, tx, ty) => {
    const loc = hollow.get(key);
    assert.ok(loc, `interior ${key} must exist`);
    const info = loc.interactableAt(tx, ty);
    assert.equal(info?.kind, 'station', `${key} (${tx},${ty}) must be a station`);
    assert.ok(loc.getObjectAt(tx, ty) != null, `${key} (${tx},${ty}) station must sit on a prop tile`);
    return info;
  };
  for (let i = 0; i < 4; i++) {
    const tiles = [[3, 4], [5, 4], [9, 4], [11, 4]];
    const info = at('Greenhouse', tiles[i][0], tiles[i][1]);
    assert.equal(info.station, 'greenhousePlot');
    assert.equal(info.plot, i);
  }
  const mill = [[8, 3, 'turnipOil'], [3, 3, 'squashStew'], [12, 3, 'wickOil'], [2, 6, 'amberOil']];
  for (const [tx, ty, recipe] of mill) {
    const info = at('OldMill', tx, ty);
    assert.equal(info.station, 'mill');
    assert.equal(info.recipe, recipe);
    assert.ok(MILL_RECIPES[recipe] != null, `${recipe} must be a real mill recipe`);
  }
  assert.equal(at('ColonyHouse', 12, 5).station, 'colonyHearth');
  assert.equal(at('Clinic', 10, 2).station, 'clinicCot');
  assert.equal(at('Church', 11, 3).station, 'churchLedger');
  assert.equal(at('CabinOne', 9, 6).station, 'cabinCache');
  assert.equal(at('CabinTwo', 8, 2).station, 'cabinOutpost');
  // The non-station props keep their inspect stubs (e.g. the Clinic bench).
  assert.notEqual(hollow.get('Clinic').interactableAt(2, 5)?.kind, 'station');
});

// ---------------------------------------------------------------------------
// Section 3: survival crops, lit-field bonus, leads
// ---------------------------------------------------------------------------

check('crops: Wick-Reed and Ember-Beet are fully wired (CROP_DATA, catalog, consumables, Clara stock)', () => {
  assert.equal(CROP_DATA[966].name, 'Wick-Reed');
  assert.equal(CROP_DATA[966].harvestItemId, 967);
  assert.deepEqual(CROP_DATA[966].daysInPhase, [1, 1]);
  assert.equal(CROP_DATA[966].seasons.length, 4, 'all seasons');
  assert.equal(CROP_DATA[968].name, 'Ember-Beet');
  assert.equal(CROP_DATA[968].harvestItemId, 969);
  assert.deepEqual(CROP_DATA[968].daysInPhase, [1, 1, 1]);
  assert.equal(CROP_DATA[968].seasons.length, 4, 'all seasons');
  assert.deepEqual(DROP_CATALOG[ITEM_WICK_REED_SEEDS], { name: 'Wick-Reed Seeds', type: 'Resource', price: 35 });
  assert.deepEqual(DROP_CATALOG[ITEM_WICK_REED], { name: 'Wick-Reed', type: 'Vegetable', price: 45 });
  assert.deepEqual(DROP_CATALOG[ITEM_EMBER_BEET_SEEDS], { name: 'Ember-Beet Seeds', type: 'Resource', price: 50 });
  assert.deepEqual(DROP_CATALOG[ITEM_EMBER_BEET], { name: 'Ember-Beet', type: 'Vegetable', price: 80 });
  assert.deepEqual(CONSUMABLES[ITEM_EMBER_BEET], { name: 'Ember-Beet', kind: 'food', stamina: 45, health: 10 });
  assert.equal(CONSUMABLES[ITEM_WICK_REED], undefined, 'Wick-Reed is not edible — it is fuel');
  const clara = TOWNSFOLK.clara.shop;
  assert.equal(clara.buy[ITEM_WICK_REED_SEEDS], 35, 'Clara sells Wick-Reed seeds at 35g');
  assert.equal(clara.buy[ITEM_EMBER_BEET_SEEDS], 50, 'Clara sells Ember-Beet seeds at 50g');
  assert.equal(clara.sell[ITEM_WICK_REED], 45);
  assert.equal(clara.sell[ITEM_EMBER_BEET], 80);
});

check('lit-field bonus: coveredByRepelLight, growth eligibility and the bonus application are pure and exact', () => {
  const lights = [{ x: 10, y: 10, radius: 7, repels: true }, { x: 30, y: 30, radius: 5, repels: false }];
  assert.equal(coveredByRepelLight(lights, 10, 10), true);
  assert.equal(coveredByRepelLight(lights, 16, 10), true, 'inside the radius');
  assert.equal(coveredByRepelLight(lights, 17, 10), true, 'exactly on the radius');
  assert.equal(coveredByRepelLight(lights, 18, 10), false, 'just outside the radius');
  assert.equal(coveredByRepelLight(lights, 30, 30), false, 'a non-repel light (the dim lantern aura) never counts');
  assert.equal(coveredByRepelLight(null, 0, 0), false);
  const fakeCrop = (over = {}) => ({
    dead: false, fullyGrown: false, isMature: false, data: { needsWatering: true }, calls: 0,
    newDay(state) { this.calls += 1; this.lastState = state; },
    ...over,
  });
  assert.equal(dirtGrowsTonight({ state: DIRT_STATE.WATERED, crop: fakeCrop() }), true);
  assert.equal(dirtGrowsTonight({ state: DIRT_STATE.DRY, crop: fakeCrop() }), false);
  assert.equal(dirtGrowsTonight({ state: DIRT_STATE.DRY, crop: fakeCrop({ data: { needsWatering: false } }) }), true);
  assert.equal(dirtGrowsTonight({ state: DIRT_STATE.WATERED, crop: fakeCrop({ dead: true }) }), false);
  assert.equal(dirtStillGrows({ crop: fakeCrop({ isMature: true }) }), false, 'a mature one-shot crop gets no redundant tick');
  assert.equal(dirtStillGrows({ crop: fakeCrop({ isMature: true, fullyGrown: true }) }), true, 'a picked regrow crop still counts down');
  assert.equal(dirtStillGrows({ crop: fakeCrop({ isMature: false }) }), true);
  // Keys + bonus through a Map-backed terrainFeatures fake.
  const lit = fakeCrop();
  const unlit = fakeCrop();
  const mature = fakeCrop({ isMature: true });
  const map = new Map([
    ['10,10', { isHoeDirt: true, tile: { x: 10, y: 10 }, state: DIRT_STATE.WATERED, crop: lit }],
    ['20,20', { isHoeDirt: true, tile: { x: 20, y: 20 }, state: DIRT_STATE.WATERED, crop: unlit }],
    ['11,11', { isHoeDirt: true, tile: { x: 11, y: 11 }, state: DIRT_STATE.WATERED, crop: mature }],
    ['12,12', { isHoeDirt: true, tile: { x: 12, y: 12 }, state: DIRT_STATE.DRY, crop: fakeCrop({ isMature: false }) }],
  ]);
  const keys = litGrowthKeys(map, lights);
  assert.deepEqual(keys, ['10,10'], 'only the lit, growing, watered tile is snapshotted');
  assert.equal(applyLitGrowth(map, keys), 1);
  assert.equal(lit.calls, 1);
  assert.equal(lit.lastState, DIRT_STATE.WATERED);
  assert.equal(unlit.calls, 0);
  assert.equal(mature.calls, 0);
  // A crop that matured between the snapshot and the bonus is skipped.
  const lateMature = fakeCrop({ isMature: true });
  assert.equal(applyLitGrowth(new Map([['k', { isHoeDirt: true, crop: lateMature }]]), ['k']), 0);
  assert.equal(lateMature.calls, 0);
});

check('lit-field bonus end to end: ADVANCE_DAY gives one extra growth day under a placed light and grows the Greenhouse beds', () => {
  const built = buildHollowWorld();
  const grid = built.locations;
  const field = grid.get(OVERWORLD_KEY);
  for (const [key, loc] of grid) loc.season = 'fall';
  // Two turnips on the Homestead field: the west one under a torch, the east one in the dark.
  const litX = L.field.x0 + 2;
  const unlitX = L.field.x0 + 8;
  const ty = L.field.y0 + 2;
  const dirtLit = field.setTerrainFeature(new HoeDirt(0, field), litX, ty);
  const dirtUnlit = field.setTerrainFeature(new HoeDirt(0, field), unlitX, ty);
  field.season = 'fall';
  assert.equal(dirtLit.plant(SEED_FOR_TOOL.seeds), true);
  assert.equal(dirtUnlit.plant(SEED_FOR_TOOL.seeds), true);
  dirtLit.state = DIRT_STATE.WATERED;
  dirtUnlit.state = DIRT_STATE.WATERED;
  const farmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const session = new GameSession({
    ruleset: stardewDemoRuleset,
    locations: grid,
    activeLocationKey: OVERWORLD_KEY,
    farmer,
    rng: null,
  });
  // Autumn (the Hollow's season): the turnip is a fall crop, so it must not be killed overnight.
  session.state.date = new WorldDate(1, 2, 1);
  // A torch placed beside the lit crop (small tier, radius 3) — and nothing near the other.
  placeLight(session.state.night.lightRegistry, { locationKey: OVERWORLD_KEY, x: litX, y: ty - 1, kind: 'torch' });
  // A Wick-Reed bed in the Greenhouse (matures with one advance of 2 growth-days).
  session.state.stations.greenhouse[0] = { seed: '966', growth: 0 };
  session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(dirtLit.crop.currentPhase, 2, 'lit turnip: normal day + bonus day = 2 phases');
  assert.equal(dirtUnlit.crop.currentPhase, 1, 'unlit turnip: just the normal watered day');
  assert.ok(dirtLit.crop.currentPhase === dirtUnlit.crop.currentPhase + 1, 'exactly one extra growth day');
  assert.equal(session.state.stations.greenhouse[0].growth, 2, 'the Greenhouse bed advanced by 2 growth-days overnight');
  assert.equal(cropTotalDays(CROP_DATA['966']), 2);
});

check('leads: nextLead names the first unlit beacon recipe from BEACON_RECIPES and stays quiet while beats or the win own the HUD', () => {
  const fresh = createProgressionState();
  const dark = { homestead: false, woods: false, mine: false };
  assert.equal(nextLead({ progression: fresh, beacons: dark, daysPlayed: 1 }), null, 'Day-1 beats own the HUD line');
  const done = createProgressionState();
  endDay1(done);
  const lead1 = nextLead({ progression: done, beacons: dark, daysPlayed: 2 });
  assert.equal(lead1, BEACON_LEADS.homestead);
  for (const n of Object.values(BEACON_RECIPES.homestead.inputs)) assert.ok(lead1.includes(String(n)), `lead names ${n}`);
  assert.ok(lead1.includes('Wood') && lead1.includes('Copper Bars') && lead1.includes('Lantern Oil'));
  assert.ok(lead1.length <= 80, 'short enough not to wrap excessively');
  const lead2 = nextLead({ progression: done, beacons: { homestead: true, woods: false, mine: false }, daysPlayed: 3 });
  assert.equal(lead2, BEACON_LEADS.woods);
  assert.ok(lead2.includes('Iron Bars') && lead2.includes('Moon-Blooms') && lead2.includes('Shadow Dust'));
  const lead3 = nextLead({ progression: done, beacons: { homestead: true, woods: true, mine: false }, daysPlayed: 4 });
  assert.equal(lead3, BEACON_LEADS.mine);
  assert.ok(lead3.includes('Gold Bars') && lead3.includes('Amber Oil'));
  assert.equal(nextLead({ progression: done, beacons: { homestead: true, woods: true, mine: true }, daysPlayed: 5 }), null);
  const won = { ...legacyProgressionState(), gameWon: true };
  assert.equal(nextLead({ progression: won, beacons: dark, daysPlayed: 6 }), null);
  assert.equal(nextLead({ progression: done, beacons: null, daysPlayed: 2 }), null);
  assert.equal(nextLead(), null);
});

// ---------------------------------------------------------------------------
// Section 4: balance pass
// ---------------------------------------------------------------------------

check('balance: telegraphFor maps distance to the danger band; every archetype has a band and fires at >= 0.5', () => {
  assert.deepEqual(Object.keys(TELEGRAPH_RANGE_TILES).sort(), ['blightCrawler', 'deepDweller', 'hollowed', 'scarecrowMimic', 'slime', 'wailer', 'wispLure']); // M19 (Q-197) added scarecrowMimic
  assert.equal(TELEGRAPH_RANGE_TILES.wailer, 4.0, 'Q-172: the Wailer telegraphs inside 4 tiles');
  for (const [archetype, range] of Object.entries(TELEGRAPH_RANGE_TILES)) {
    assert.equal(telegraphFor(archetype, 0), 1, `${archetype} at contact`);
    assert.equal(telegraphFor(archetype, range), 0.5, `${archetype} at the band edge is exactly the paint threshold`);
    assert.equal(telegraphFor(archetype, range + 0.01), 0, `${archetype} outside the band`);
    assert.ok(telegraphFor(archetype, range * 0.5) > 0.5);
  }
  assert.equal(telegraphFor('unknownKind', 0), 1, 'unknown archetypes fall back to the slime band');
  assert.equal(telegraphFor('slime', NaN), 0);
  assert.equal(TELEGRAPH_RANGE_TILES.wispLure, 2.9, 'the lure band is lungeRangeTiles 2.5 + 0.4');
});

check('balance: mineTierOf covers 1-5 / 6-10 / 11-14 and excludes the F15 finale', () => {
  assert.equal(MINE_FINAL_LEVEL, 15);
  for (let lv = 1; lv <= 5; lv++) assert.equal(mineTierOf(lv), 1);
  for (let lv = 6; lv <= 10; lv++) assert.equal(mineTierOf(lv), 2);
  for (let lv = 11; lv <= 14; lv++) assert.equal(mineTierOf(lv), 3);
  assert.equal(mineTierOf(15), null, 'F15 is the fixed finale chamber');
  assert.equal(mineTierOf(0), null);
  assert.equal(mineTierOf(16), null);
  assert.equal(mineTierOf(2.5), null);
  // Band table invariants: contiguous 1..15 coverage and non-decreasing monster count ranges.
  assert.equal(MINE_BANDS.length, 3);
  let expectedMin = 1;
  let prevMax = 0;
  for (const band of MINE_BANDS) {
    assert.equal(band.minLevel, expectedMin, 'bands tile floors 1..15 without gaps');
    assert.ok(band.maxLevel >= band.minLevel);
    assert.ok(Array.isArray(band.monsters.kinds) && band.monsters.kinds.length > 0);
    assert.ok(band.monsters.min >= 1 && band.monsters.max >= band.monsters.min, 'monster count range is sane');
    assert.ok(band.monsters.max >= prevMax, `band at floor ${band.minLevel}: max ${band.monsters.max} >= previous max ${prevMax}`);
    prevMax = band.monsters.max;
    expectedMin = band.maxLevel + 1;
  }
  assert.equal(expectedMin, MINE_FINAL_LEVEL + 1, 'the bands cover through the finale floor');
});

check('pacing: the key overworld walks fit comfortably inside the 360 s real daylight window', () => {
  const bfs = (sx, sy) => {
    const dist = new Map([[`${sx},${sy}`, 0]]);
    const q = [[sx, sy]];
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      const d = dist.get(`${x},${y}`);
      if (overworld.warpAt(x, y)) continue; // never walk through a warp tile
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const k = `${nx},${ny}`;
        if (dist.has(k) || !walkable(overworld, nx, ny)) continue;
        if (overworld.warpAt(nx, ny)) continue;
        dist.set(k, d + 1);
        q.push([nx, ny]);
      }
    }
    return dist;
  };
  // Solid props (the streetlamp) are reached from their walkable neighbours.
  const near = (dist, tx, ty) => Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => dist.get(`${tx + dx},${ty + dy}`) ?? Infinity));
  const fromSpawn = bfs(OVERWORLD_START.x, OVERWORLD_START.y);
  const dSpawnPorch = fromSpawn.get(`${L.porch.x},${L.porch.y}`);
  const dSpawnLamp = near(fromSpawn, L.streetlamp.x, L.streetlamp.y);
  const dSpawnMill = fromSpawn.get(`${L.oldMillLanding.x},${L.oldMillLanding.y}`);
  const dSpawnMine = fromSpawn.get(`${L.mineLanding.x},${L.mineLanding.y}`);
  assert.equal(dSpawnPorch, 126, 'spawn (80,87) -> porch (28,13): 126 tiles');
  assert.ok(dSpawnLamp > 30 && dSpawnLamp <= 70, `spawn -> town streetlamp is a short walk, got ${dSpawnLamp}`);
  assert.ok(dSpawnMill > 40 && dSpawnMill <= 90, `spawn -> Old Mill landing stays under 90 tiles, got ${dSpawnMill}`);
  assert.ok(dSpawnMine > 50 && dSpawnMine <= 90, `spawn -> mine landing stays under 90 tiles, got ${dSpawnMine}`);
  const lampStart = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [L.streetlamp.x + dx, L.streetlamp.y + dy])
    .find(([tx, ty]) => walkable(overworld, tx, ty));
  const fromLamp = bfs(lampStart[0], lampStart[1]);
  const dLampPorch = fromLamp.get(`${L.porch.x},${L.porch.y}`);
  assert.ok(dLampPorch > 70 && dLampPorch <= 120, `town -> porch is the daily commute, got ${dLampPorch}`);
  // Real-time budget: daylight 6:00-18:00 is 720 in-game minutes = 360 real seconds; walking is
  // 2.0625 tiles/s and running 5.156 tiles/s. The longest key trip (spawn -> porch) must leave
  // most of the day for play even at a walk, and the night rounds fit the lantern budget.
  const daylightSeconds = (1080 - 360) / 2;
  assert.equal(daylightSeconds, 360);
  const walkTilesPerSecond = 2.0625;
  const runTilesPerSecond = 5.156;
  assert.ok(dSpawnPorch / walkTilesPerSecond <= 70, 'spawn -> porch is under ~61 s even walking');
  assert.ok(dSpawnPorch / runTilesPerSecond <= 30, 'spawn -> porch is under 25 s running');
  assert.ok(dSpawnPorch / walkTilesPerSecond < daylightSeconds * 0.25, 'the Day-1 walk home costs under a quarter of daylight');
  assert.ok(dLampPorch / walkTilesPerSecond <= 60, 'town -> porch fits a one-minute walk');
});

check('economy: every crop has a niche and Golden Squash keeps the top cash-per-day spot', () => {
  const clara = TOWNSFOLK.clara.shop;
  // Moon-Bloom is a required Beacon recipe input — its niche is the beacon ladder, not the market.
  const beaconNeeds = new Set(Object.values(BEACON_RECIPES).flatMap((r) => Object.keys(r.inputs)));
  const rows = [];
  for (const [seedId, def] of Object.entries(CROP_DATA)) {
    const seedQid = `(O)${seedId}`;
    const produceQid = `(O)${def.harvestItemId}`;
    const seedPrice = clara.buy[seedQid] ?? DROP_CATALOG[seedQid]?.price ?? 0;
    const producePrice = DROP_CATALOG[produceQid]?.price ?? clara.sell[produceQid] ?? 0;
    const days = def.daysInPhase.reduce((a, b) => a + b, 0);
    const food = CONSUMABLES[produceQid];
    rows.push({
      seedId, name: def.name, seedPrice, producePrice, days,
      profitPerDay: (producePrice - seedPrice) / days,
      stamina: food?.stamina ?? 0,
      nightOnly: def.nightHarvestOnly === true,
      beaconInput: beaconNeeds.has(produceQid),
      seasons: def.seasons,
    });
  }
  assert.equal(rows.find((r) => r.name === 'Moon-Bloom').beaconInput, true, 'Moon-Bloom is a beacon ingredient');
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  // The legacy M1 parsnip is spring-only and not part of the Hollow's autumn band (Turnip is its
  // autumn replacement); the dominance check below compares the crops that can grow in the Hollow's
  // own season, and pins the parsnip's spring-only scope explicitly.
  assert.deepEqual(by.Parsnip.seasons, ['spring']);
  assert.equal(by['Parsnip'].profitPerDay, 3.75);
  assert.equal(by['Turnip'].profitPerDay, 5);
  assert.equal(by['Golden Squash'].profitPerDay, 12);
  assert.equal(by['Sun-Flax'].profitPerDay.toFixed(2), '6.67');
  assert.equal(by['Amber-Seed'].profitPerDay, 7.5);
  assert.equal(by['Wick-Reed'].profitPerDay, 5);
  assert.equal(by['Ember-Beet'].profitPerDay, 10);
  assert.equal(by['Ember-Beet'].stamina, 45);
  // Golden Squash is the unique top cash crop by profit/day.
  const top = rows.reduce((a, b) => (b.profitPerDay > a.profitPerDay ? b : a));
  assert.equal(top.name, 'Golden Squash', 'Golden Squash stays the top cash crop at 12 g/day');
  assert.equal(rows.filter((r) => r.profitPerDay === top.profitPerDay).length, 1, 'no tie for the top cash niche');
  // Ember-Beet is strictly below Golden Squash in cash and strictly above it on stamina.
  assert.ok(by['Ember-Beet'].profitPerDay < by['Golden Squash'].profitPerDay);
  assert.ok(by['Ember-Beet'].stamina > by['Golden Squash'].stamina);
  // Every autumn-season crop has at least one niche: top cash (Golden Squash), top stamina
  // (Ember-Beet — the only crop with >= 40 stamina), fastest to grow (Wick-Reed / Moon-Bloom at 2
  // days), or a recipe / beacon input (turnip, squash, sun-flax, amber, wick-reed, moon-bloom).
  const recipeInputs = new Set();
  for (const r of [...Object.values(MILL_RECIPES), ...Object.values(BEACON_RECIPES), ...clara.special.recipes]) {
    for (const qid of Object.keys(r.inputs)) recipeInputs.add(qid);
  }
  const minDays = Math.min(...rows.filter((r) => r.seasons.includes('fall')).map((r) => r.days));
  for (const r of rows) {
    if (!r.seasons.includes('fall')) continue; // the legacy spring-only parsnip
    const produceQid = `(O)${CROP_DATA[r.seedId].harvestItemId}`;
    const niches = [];
    if (r.name === 'Golden Squash') niches.push('top-cash');
    if (r.stamina >= 40) niches.push('top-stamina');
    if (r.days === minDays) niches.push('fastest');
    if (recipeInputs.has(produceQid)) niches.push('recipe-input');
    assert.ok(niches.length >= 1, `${r.name} needs a niche (cash, stamina, speed or recipe input)`);
  }
  assert.equal(by['Ember-Beet'].stamina, Math.max(...rows.map((r) => r.stamina)), 'Ember-Beet is the strongest stamina crop');
  assert.ok(rows.filter((r) => r.stamina >= 40).length === 1, 'Ember-Beet is the only crop at 40+ stamina');
  assert.equal(by['Wick-Reed'].days, minDays);
  assert.equal(by['Wick-Reed'].stamina, 0);
});

// ---------------------------------------------------------------------------
// Section 5: living town
// ---------------------------------------------------------------------------

check('living town: Clara and Vance keep their daytime stops inside the new interiors', () => {
  const clara = TOWNSFOLK.clara;
  const vance = TOWNSFOLK.vance;
  for (const m of [540, 560, 600, 629]) {
    assert.deepEqual(routineAt(clara, m), { state: 'stop', location: 'Greenhouse', tile: { x: 7, y: 5 } }, `Clara at ${m}`);
  }
  assert.equal(routineAt(clara, 539).state, 'work');
  assert.equal(routineAt(clara, 630).state, 'work');
  assert.equal(routineAt(clara, 400).location, 'Apothecary');
  assert.equal(routineAt(clara, 800).location, OVERWORLD_KEY);
  for (const m of [570, 590, 629]) {
    assert.deepEqual(routineAt(vance, m), { state: 'stop', location: 'Clinic', tile: { x: 7, y: 5 } }, `Vance at ${m}`);
  }
  assert.equal(routineAt(vance, 569).state, 'work');
  assert.equal(routineAt(vance, 630).state, 'work');
  // The stop tiles are free inside those interiors.
  assert.equal(hollow.get('Greenhouse').interactableAt(7, 5), null);
  assert.equal(hollow.get('Clinic').interactableAt(7, 5), null);
  // Gideon and Marge keep their plain routines.
  assert.deepEqual(routineAt(TOWNSFOLK.gideon, 600), { state: 'work', location: 'Forge', tile: { x: 6, y: 3 } });
  assert.deepEqual(routineAt(TOWNSFOLK.marge, 400), { state: 'work', location: 'Diner', tile: { x: 6, y: 4 } });
});

check('living town: commuteAt interpolates along each route in half-open noon [705,735) and evening [1050,1080) windows', () => {
  assert.equal(COMMUTE_WINDOWS.noon.start, 705);
  assert.equal(COMMUTE_WINDOWS.noon.end, 735);
  assert.equal(COMMUTE_WINDOWS.evening.start, 1050);
  assert.equal(COMMUTE_WINDOWS.evening.end, 1080);
  const clara = TOWNSFOLK.clara;
  assert.equal(commuteAt(clara, 704), null);
  assert.equal(commuteAt(clara, 735), null, 'noon window is half-open at the end');
  assert.equal(commuteAt(clara, 1049), null);
  assert.equal(commuteAt(clara, 1080), null, 'nobody walks after the 18:00 curfew');
  const noonStart = commuteAt(clara, 705);
  const noonMid = commuteAt(clara, 720);
  assert.equal(noonStart.state, 'commute');
  assert.equal(noonStart.to, 'errand');
  assert.equal(noonStart.location, OVERWORLD_KEY);
  assert.deepEqual([noonStart.fx, noonStart.fy], [85, 49], 'noon walk starts at the Apothecary landing');
  assert.deepEqual([noonMid.fx, noonMid.fy], [81.5, 50], 'halfway along the loop lane at 12:00 (route length 9)');
  assert.deepEqual(noonMid.tile, { x: 82, y: 50 });
  assert.equal(noonStart.tile.x, Math.round(noonStart.fx));
  const eveningStart = commuteAt(clara, 1050);
  assert.equal(eveningStart.to, 'indoor');
  assert.deepEqual([eveningStart.fx, eveningStart.fy], [77, 50], 'evening walk starts at the errand tile at 17:30');
  const eveningMid = commuteAt(clara, 1065);
  assert.deepEqual([eveningMid.fx, eveningMid.fy], [81.5, 50]);
  const eveningEnd = commuteAt(clara, 1079);
  assert.equal(eveningEnd.fx, 85, 'just before curfew Clara is back on the Apothecary landing column');
  assert.ok(eveningEnd.fy > 49 && eveningEnd.fy < 49.5, 'and nearly at the landing tile');
  // Every NPC has a route and commutes in both windows.
  for (const id of TOWNSFOLK_IDS) {
    assert.ok(Array.isArray(TOWNSFOLK[id].commuteRoute) && TOWNSFOLK[id].commuteRoute.length >= 2, `${id} needs a commute route`);
    assert.ok(commuteAt(TOWNSFOLK[id], 720) != null, `${id} walks at noon`);
    assert.ok(commuteAt(TOWNSFOLK[id], 1065) != null, `${id} walks home in the evening`);
  }
});

check('living town: every commute route starts on the work landing, ends on the errand tile, and stays walkable', () => {
  const landingOf = { Forge: L.forgeLanding, Apothecary: L.apothecaryLanding, Diner: L.dinerLanding, Watchtower: L.watchtowerLanding };
  for (const id of TOWNSFOLK_IDS) {
    const npc = TOWNSFOLK[id];
    const route = npc.commuteRoute;
    const landing = landingOf[npc.home];
    assert.ok(landing != null, `${id} home ${npc.home} needs a landing landmark`);
    assert.deepEqual(route[0], [landing.x, landing.y], `${id} route starts at the ${npc.home} landing`);
    const errand = npc.routine.errand.tile;
    assert.deepEqual(route[route.length - 1], [errand.x, errand.y], `${id} route ends on the errand tile`);
    for (let i = 0; i + 1 < route.length; i++) {
      const [ax, ay] = route[i];
      const [bx, by] = route[i + 1];
      assert.ok(ax === bx || ay === by, `${id} segment ${i} must be orthogonal`);
      const dx = Math.sign(bx - ax);
      const dy = Math.sign(by - ay);
      const len = Math.abs(bx - ax) + Math.abs(by - ay);
      for (let s = 0; s <= len; s++) {
        const tx = ax + dx * s;
        const ty = ay + dy * s;
        assert.equal(walkable(overworld, tx, ty), true, `${id} route tile (${tx},${ty}) must be walkable`);
      }
    }
  }
});

check('Q-186 living town: afternoon errands stroll a closed, walkable loop around each post and pause at the anchor', () => {
  assert.deepEqual({ ...STROLL_WINDOW }, { start: 750, end: 1040 });
  for (const id of TOWNSFOLK_IDS) {
    const npc = TOWNSFOLK[id];
    const route = npc.strollRoute;
    assert.ok(Array.isArray(route) && route.length >= 4, `${id} needs a stroll loop`);
    const errand = npc.routine.errand.tile;
    assert.deepEqual(route[0], [errand.x, errand.y], `${id} stroll starts at the errand post`);
    assert.deepEqual(route[route.length - 1], [errand.x, errand.y], `${id} stroll ends at the errand post`);
    assert.ok(npc.strollWalkMinutes > 0 && npc.strollWalkMinutes < npc.strollCycleMinutes, `${id} walks then rests`);
    assert.equal(npc.strollCycleMinutes, 58, `${id} cycle divides the 290-minute window (5 whole cycles)`);
    let len = 0;
    for (let i = 0; i + 1 < route.length; i++) {
      const [ax, ay] = route[i];
      const [bx, by] = route[i + 1];
      assert.ok(ax === bx || ay === by, `${id} stroll segment ${i} must be orthogonal`);
      const dx = Math.sign(bx - ax);
      const dy = Math.sign(by - ay);
      const seg = Math.abs(bx - ax) + Math.abs(by - ay);
      len += seg;
      for (let s = 0; s <= seg; s++) {
        const tx = ax + dx * s;
        const ty = ay + dy * s;
        assert.equal(walkable(overworld, tx, ty), true, `${id} stroll tile (${tx},${ty}) must be walkable`);
      }
    }
    assert.ok(len >= 8, `${id} stroll loop should be a visible walk (length ${len})`);
  }
  for (const id of TOWNSFOLK_IDS) {
    const npc = TOWNSFOLK[id];
    const errand = npc.routine.errand.tile;
    assert.equal(strollAt(npc, 749.9), null, `${id} still at the post before 12:30`);
    assert.equal(strollAt(npc, 1040), null, `${id} back at the post for the 17:20 rest`);
    assert.equal(strollAt(npc, 1049.9), null, `${id} resting before the evening commute`);
    assert.equal(strollAt(npc, 1065), null, `${id} the evening commute owns 17:45`);
    assert.equal(strollAt(npc, 720), null, `${id} the noon commute owns 12:00`);
    assert.equal(strollAt(npc, 1035), null, `${id} resting at the post at 17:15`);
    // 12:35: five minutes into the first loop — walking, on the route, not at the anchor.
    const moving = strollAt(npc, 755);
    assert.ok(moving != null && moving.state === 'stroll' && moving.location === OVERWORLD_KEY, `${id} walking at 12:35`);
    assert.ok(Math.abs(moving.fx - errand.x) + Math.abs(moving.fy - errand.y) > 0.05, `${id} has left the post at 12:35`);
    assert.deepEqual(moving.tile, { x: Math.round(moving.fx), y: Math.round(moving.fy) });
    assert.ok([0, 1, 2, 3].includes(moving.facing), `${id} facing is a FACING value`);
    // 14:00: everyone is mid-stroll (the "all standing still at 2 PM" report).
    assert.ok(strollAt(npc, 840) != null, `${id} strolling at 2:00 PM`);
    // A full 58-minute cycle repeats: 12:40 and 13:38 are the same spot.
    const a = strollAt(npc, 750 + 10);
    const b = strollAt(npc, 750 + 58 + 10);
    assert.ok(a != null && b != null);
    assert.ok(Math.abs(a.fx - b.fx) < 1e-9 && Math.abs(a.fy - b.fy) < 1e-9, `${id} 58-minute cycle repeats`);
  }
});

check('living town: the 17:30 eve bell edge fires once on the crossing and never on a day rollover', () => {
  assert.equal(CURFEW_EVE_MINUTE, 1050);
  assert.equal(curfewEveEdge({ prevMinute: 1049.9, minute: 1050.1 }), true);
  assert.equal(curfewEveEdge({ prevMinute: 1050, minute: 1050.5 }), false);
  assert.equal(curfewEveEdge({ prevMinute: 360, minute: 360.5 }), false, 'dawn never rings the eve bell');
  assert.equal(curfewEveEdge({ prevMinute: 1559.9, minute: 360 }), false, 'the day rollover is not a crossing');
  assert.equal(curfewEveEdge({ prevMinute: 1040, minute: 1051 }), true, 'a coarse tick still crosses once');
  assert.ok(NIGHTFALL_MINUTE > CURFEW_EVE_MINUTE && DAY_START_MINUTE < CURFEW_EVE_MINUTE);
});

// ---------------------------------------------------------------------------
// Section 6: save v7 migration and the stations bag round-trip
// ---------------------------------------------------------------------------

function hostSession(locations, farmer = null) {
  return new GameSession({
    ruleset: stardewDemoRuleset,
    locations,
    activeLocationKey: OVERWORLD_KEY,
    farmer,
    rng: null,
  });
}

check('save v7: migrateV6ToV7 is pure, idempotent, adds a fresh stations bag, and leaves the v5 -> v6 step at 6', () => {
  assert.equal(SAVE_GAME_VERSION, 8); // Q-166 bumped the schema to 8; this step still produces v7
  assert.equal(HOLLOW_STATIONS_SAVE_VERSION, 7);
  const v6 = {
    game: SAVE_GAME_TAG, version: 6,
    state: { daysPlayed: 4, progression: { beatIndex: 4, day1IntroDone: true }, beacons: { homestead: true, woods: false, mine: false } },
    farmer: { money: 80 },
  };
  const before = JSON.stringify(v6);
  const v7 = migrateV6ToV7(v6);
  assert.equal(JSON.stringify(v6), before, 'migrateV6ToV7 must not mutate its input');
  assert.notEqual(v7, v6);
  assert.equal(v7.version, 7);
  assert.deepEqual(v7.state.stations, createStationsState());
  assert.deepEqual(v7.state.beacons, { homestead: true, woods: false, mine: false }, 'other bags survive');
  assert.equal(v7.farmer.money, 80);
  const again = migrateV6ToV7(v7);
  assert.equal(again, v7, 'idempotent: a v7 payload comes back as the same object');
  assert.equal(migrateV6ToV7(null), null);
  assert.equal(migrateV6ToV7('x'), 'x');
  // A v6 payload that already carries a stations bag gets it sanitized, not wiped.
  const carried = migrateV6ToV7({ version: 6, state: { stations: { discovered: ['town'], churchReads: 3, junk: true } } });
  assert.deepEqual(carried.state.stations.discovered, ['town']);
  assert.equal(carried.state.stations.churchReads, 3);
  assert.equal(carried.state.stations.cabinCacheClaimed, false);
  // The v5 -> v6 step still stamps 6 (chained explicitly by the serializer: < 6 then < 7).
  const v5 = { game: SAVE_GAME_TAG, version: 5, state: { location: { key: 'Homestead', tx: 24, ty: 11, x: 24 * 64, y: 11 * 64 } }, farmer: { position: { x: 24 * 64, y: 11 * 64 } }, world: {}, locations: {} };
  const mid = migrateV5ToV6(v5);
  assert.equal(mid.version, 6);
  const end = migrateV6ToV7(mid);
  assert.equal(end.version, 7);
  assert.deepEqual(end.state.stations, createStationsState());
  assert.equal(end.state.location.key, OVERWORLD_KEY);
  assert.equal(end.state.location.tx, 24 + OVERWORLD_ORIGINS.homestead.x);
});

check('save v7: the stations bag round-trips through the serializer, and a v6 payload loads with a fresh bag', () => {
  const built = buildHollowWorld();
  const farmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const session = hostSession(built.locations, farmer);
  const stations = session.state.stations;
  stations.discovered = ['crashSite', 'town', 'clinic'];
  stations.greenhouse[1] = { seed: '968', growth: 4 };
  stations.clinicDay = 2;
  stations.colonyDay = 3;
  stations.churchReads = 4;
  stations.cabinCacheClaimed = true;
  const payload = session.exportSnapshot();
  assert.equal(payload.version, 8);
  assert.deepEqual(payload.state.stations, {
    discovered: ['crashSite', 'town', 'clinic'],
    greenhouse: [null, { seed: '968', growth: 4 }, null, null],
    clinicDay: 2, colonyDay: 3, churchReads: 4, cabinCacheClaimed: true,
  });
  const target = hostSession(buildHollowWorld().locations, new Farmer({ tileSize: 64, stamina: 100, collides: () => false }));
  target.importSnapshot(JSON.parse(JSON.stringify(payload)));
  assert.deepEqual(target.state.stations, payload.state.stations, 'the stations bag rides the save');
  // A v6 payload (the same save with `version: 6` and no stations) loads into a fresh stations bag.
  const v6 = JSON.parse(JSON.stringify(payload));
  v6.version = 6;
  delete v6.state.stations;
  target.state.stations.discovered = ['stale'];
  target.importSnapshot(v6);
  assert.deepEqual(target.state.stations, createStationsState(), 'a v6 load resets stations to a fresh bag');
});

check('save v8: migrateV7ToV8 is pure, idempotent, adds the scenery list to an Overworld block, and leaves the earlier steps at 6 and 7', () => {
  assert.equal(HOLLOW_SCENERY_SAVE_VERSION, 8);
  const v7 = {
    game: SAVE_GAME_TAG, version: 7,
    state: { daysPlayed: 5, stations: createStationsState() },
    locations: { Overworld: { terrainFeatures: [{ __type: 'dirt', tx: 14, ty: 24, state: 0 }] } },
  };
  const before = JSON.stringify(v7);
  const v8 = migrateV7ToV8(v7);
  assert.equal(JSON.stringify(v7), before, 'migrateV7ToV8 must not mutate its input');
  assert.notEqual(v8, v7);
  assert.equal(v8.version, 8);
  assert.deepEqual(v8.locations.Overworld.scenery, []);
  assert.deepEqual(v8.locations.Overworld.terrainFeatures, v7.locations.Overworld.terrainFeatures, 'existing terrain features survive');
  assert.deepEqual(v8.state.stations, createStationsState());
  assert.equal(migrateV7ToV8(v8), v8, 'idempotent: a v8 payload comes back as the same object');
  assert.equal(migrateV7ToV8(null), null);
  assert.equal(migrateV7ToV8('x'), 'x');
  // A carried scenery list is kept as-is, not wiped.
  const carried = migrateV7ToV8({ version: 7, locations: { Overworld: { scenery: [{ kind: 'tree', tx: 8, ty: 14, removed: true }] } } });
  assert.equal(carried.locations.Overworld.scenery.length, 1);
  assert.equal(carried.locations.Overworld.scenery[0].tx, 8);
  // A v7 payload with no Overworld block (a migrated v5 save) does not get one synthesized.
  const noOwn = migrateV7ToV8({ version: 7, state: {}, locations: {} });
  assert.equal('Overworld' in noOwn.locations, false);
  // The chain: v5 -> v6 (6) -> v7 (7) -> v8 (8).
  const v5 = {
    game: SAVE_GAME_TAG, version: 5,
    state: { location: { key: 'Homestead', tx: 24, ty: 11, x: 24 * 64, y: 11 * 64 } },
    farmer: { position: { x: 24 * 64, y: 11 * 64 } },
  };
  const s6 = migrateV5ToV6(v5);
  const s7 = migrateV6ToV7(s6);
  const s8 = migrateV7ToV8(s7);
  assert.equal(s6.version, 6);
  assert.equal(s7.version, 7);
  assert.equal(s8.version, 8);
  assert.deepEqual(s8.state.stations, createStationsState());
  assert.equal('Overworld' in (s8.locations ?? {}), false, 'a migrated v5 save still has no Overworld block at v8');
});

check('save v8: chopped trees, stumps and broken rocks round-trip through the serializer; a v7 payload loads pristine', () => {
  const built = buildHollowWorld();
  const overworld = built.locations.get(OVERWORLD_KEY);
  const axe = { toolType: 'Axe', upgradeLevel: 0, lastUser: null };
  const makeSession = () => hostSession(buildHollowWorld().locations, new Farmer({ tileSize: 64, stamina: 100, collides: () => false }));
  const session = hostSession(built.locations, new Farmer({ tileSize: 64, stamina: 100, collides: () => false }));
  // 1. Fell the Homestead tree at (8,14) into a 5-health stump (10 stone-axe hits); fell and chop
  //    the woods tree at (48,10) (15 hits) and remove it the way Axe's object arm does.
  const stumpTree = overworld.getObjectAt(8, 14);
  for (let i = 0; i < 10; i++) stumpTree.performToolAction(axe);
  assert.equal(stumpTree.stump, true);
  assert.equal(stumpTree.health, 5);
  const goneTree = overworld.getObjectAt(48, 10);
  for (let i = 0; i < 15; i++) goneTree.performToolAction(axe);
  overworld.removeObjectAt(48, 10);
  assert.equal(overworld.getObjectAt(48, 10), null);
  // 2. Damage the tree at (10,34) to 4 health and the rock at (27,2) to 2; break the rock at (81,14).
  const hurtTree = overworld.getObjectAt(10, 34);
  for (let i = 0; i < 6; i++) hurtTree.performToolAction(axe);
  assert.equal(hurtTree.health, 4);
  const hurtRock = overworld.getObjectAt(27, 2);
  hurtRock.minutesUntilReady = 2;
  const goneRock = overworld.getObjectAt(81, 14);
  overworld.removeObjectAt(81, 14);
  assert.equal(overworld.getObjectAt(81, 14), null);
  assert.equal(goneRock.kind, 'rock');

  const payload = session.exportSnapshot();
  assert.equal(payload.version, 8);
  const scenery = payload.locations.Overworld.scenery;
  assert.ok(Array.isArray(scenery), 'v8 payloads carry locations.Overworld.scenery');
  const at = (tx, ty) => scenery.find((s) => s.tx === tx && s.ty === ty);
  assert.deepEqual(at(8, 14), { kind: 'tree', tx: 8, ty: 14, variant: 0, solid: true, removed: false, health: 5, stump: true });
  assert.deepEqual(at(10, 34), { kind: 'tree', tx: 10, ty: 34, variant: 2, solid: true, removed: false, health: 4, stump: false });
  assert.deepEqual(at(27, 2), { kind: 'rock', tx: 27, ty: 2, variant: 0, solid: true, removed: false, health: 2 });
  assert.deepEqual(at(48, 10), { kind: 'tree', tx: 48, ty: 10, variant: 1, solid: true, removed: true });
  assert.deepEqual(at(81, 14), { kind: 'rock', tx: 81, ty: 14, variant: 0, solid: true, removed: true });
  assert.equal(at(46, 35), undefined, 'pristine trees are not saved');
  assert.equal(at(79, 88), undefined, 'the locked Fallen Tree is not saved');
  assert.equal(scenery.length, 5);

  // 3. Load into a fresh world that has its own live changes: (46,35) chopped and (8,14) stumped.
  const target = makeSession();
  const tow = target.locations.get(OVERWORLD_KEY);
  tow.removeObjectAt(46, 35);
  const liveStump = tow.getObjectAt(8, 14);
  for (let i = 0; i < 10; i++) liveStump.performToolAction(axe);
  target.importSnapshot(JSON.parse(JSON.stringify(payload)));
  assert.equal(tow.getObjectAt(48, 10), null, 'the saved chopped tree stays removed after load');
  assert.equal(tow.getObjectAt(81, 14), null, 'the saved broken rock stays removed after load');
  assert.equal(tow.getObjectAt(46, 35)?.kind, 'tree', 'a live-only removal is reverted (prop re-added) by the load');
  assert.equal(tow.getObjectAt(46, 35)?.health, 10, 'the reverted tree is pristine');
  assert.equal(tow.getObjectAt(8, 14)?.stump, true);
  assert.equal(tow.getObjectAt(8, 14)?.health, 5);
  assert.equal(tow.getObjectAt(10, 34)?.health, 4);
  assert.equal(tow.getObjectAt(10, 34)?.stump, false);
  assert.equal(tow.getObjectAt(27, 2)?.minutesUntilReady, 2);
  assert.equal(tow.getObjectAt(27, 2)?.isBreakableStone(), true);
  // Re-exporting keeps the same removals (the load records what it removed for the next save).
  const again = target.exportSnapshot();
  assert.equal(again.locations.Overworld.scenery.length, 5);
  assert.ok(again.locations.Overworld.scenery.some((s) => s.tx === 48 && s.ty === 10 && s.removed === true));
  assert.ok(again.locations.Overworld.scenery.some((s) => s.tx === 81 && s.ty === 14 && s.removed === true));

  // 4. A v7 payload has no scenery list: the load resets the live world to pristine.
  const v7 = JSON.parse(JSON.stringify(payload));
  v7.version = 7;
  delete v7.locations.Overworld.scenery;
  target.importSnapshot(v7);
  assert.ok(tow.getObjectAt(48, 10) != null, 'a v7 load restores the chopped tree');
  assert.equal(tow.getObjectAt(48, 10)?.stump, false);
  assert.equal(tow.getObjectAt(48, 10)?.health, 10);
  assert.equal(tow.getObjectAt(81, 14)?.kind, 'rock', 'a v7 load restores the broken rock');
  assert.equal(tow.getObjectAt(81, 14)?.minutesUntilReady, 4);
  assert.equal(tow.getObjectAt(8, 14)?.stump, false);
  assert.equal(tow.getObjectAt(8, 14)?.health, 10, 'a v7 load resets a live stump to a full tree');
  assert.equal(tow.getObjectAt(27, 2)?.minutesUntilReady, 4);
  assert.deepEqual(target.exportSnapshot().locations.Overworld.scenery, [], 'a pristine overworld saves an empty scenery list');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
