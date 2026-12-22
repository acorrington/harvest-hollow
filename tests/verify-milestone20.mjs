/**
 * verify-milestone20.mjs — M20 "The Valley's Week" checks (Q-198).
 *
 *   - Pure week rules (js/progression/valleysWeek.js): the Sunday mapping (day 7/14/21/28), the
 *     Harvest Table open window (06:00-17:30), the produce list, the deterministic 1.5x payout,
 *     the four townsfolk seats around the table (09:00-15:00), the Sunday-night Hollow Tide
 *     (nights 7/14/21/28, onboarding + Beacon #3 gates, echo-cycle wave growth).
 *   - Forecast + report (js/progression/valleyRhythm.js): the Hollow Tide layers OVER the signature
 *     night (quiet -> warning tone + appended lines; storm/fog-wall keep id/label/tone + tide text),
 *     non-Sunday forecasts stay byte-identical with hollowTide false / tide null, the Morning Report
 *     gets its subtitle tag + note when nightStats.hollowTide is set.
 *   - World/layer/data: the OVERWORLD_LANDMARKS.harvestTable tile is free town green with four
 *     standable seat tiles around it on the built Overworld; NightFogLayer's fogTide multiplier
 *     thickens the night fog; the harvestTable prop paints; the touch primary labels the table SHARE.
 *
 * Headless: tiny fake canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  VALLEYS_WEEK, HOLLOW_TIDE_LINES, HARVEST_TABLE_LINES, dayOfWeekFor, isSundayAt, harvestTableOpenAt,
  isHarvestTableProduce, harvestTablePayout, gatherSeatFor, hollowTideAt, hollowTidePlanAt,
} from '../js/progression/valleysWeek.js';
import {
  duskForecastAt, createNightStats, morningReportFor,
} from '../js/progression/valleyRhythm.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../js/world/overworld.js';
import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { createNightFogLayer } from '../games/harvest-hollow/render/NightFogLayer.js';
import { paintProp } from '../games/harvest-hollow/render/painters.js';
import { contextAction, INTERACTABLE_ACTION_LABELS } from '../games/harvest-hollow/touch/contextAction.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { GameLocation } from '../js/locations/GameLocation.js';
import { createLightRegistry } from '../js/lighting/LightRegistry.js';
import { HoeDirt } from '../js/terrain/HoeDirt.js';
import {
  ITEM_TURNIP, ITEM_TURNIP_SEEDS, ITEM_GHOST_CAP, ITEM_MOON_BLOOM, ITEM_DUSKBELL_BLOOM,
  ITEM_HOLLOW_HUSK, ITEM_PARSNIP, ITEM_WOOD, ITEM_LANTERN_OIL, ITEM_DINER_STEW, TOWNSFOLK, TOWNSFOLK_IDS,
} from '../js/npcs/townsfolkData.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M20 pure week: Sunday mapping, Harvest Table window/produce/payout, gather seats, Hollow Tide cadence + plan', () => {
  // dayOfWeek: day 1 Monday ... day 7 Sunday; every 7th day is Sunday (14, 21, 28).
  assert.equal(dayOfWeekFor(1), 1);
  assert.equal(dayOfWeekFor(6), 6);
  assert.equal(dayOfWeekFor(7), 0);
  assert.equal(dayOfWeekFor(14), 0);
  assert.equal(dayOfWeekFor(21), 0);
  assert.equal(dayOfWeekFor(28), 0);
  assert.equal(dayOfWeekFor(8), 1);
  assert.equal(dayOfWeekFor(29), 1, 'Winter 1 is a Monday again');
  assert.equal(dayOfWeekFor(undefined), 1, 'malformed day falls back to day 1');
  // Null / empty / 0 / negative days must NOT coerce to 0 and read as Sunday.
  for (const bad of [null, '', '   ', 0, -7, -14, NaN, Infinity, true, 'nope']) {
    assert.equal(dayOfWeekFor(bad), 1, `dayOfWeekFor(${String(bad)}) falls back to Monday`);
    assert.equal(isSundayAt({ dayOfMonth: bad }), false, `isSundayAt(${String(bad)}) is false`);
  }
  assert.equal(dayOfWeekFor('7'), 0, 'a numeric Sunday string still reads as Sunday');
  assert.equal(isSundayAt({ dayOfMonth: 7 }), true);
  assert.equal(isSundayAt({ dayOfMonth: 6 }), false);
  assert.equal(isSundayAt({}), false);

  // Harvest Table window: Sundays only, [06:00, 17:30).
  assert.equal(VALLEYS_WEEK.harvestTable.openMinute, 360);
  assert.equal(VALLEYS_WEEK.harvestTable.closeMinute, 1050);
  assert.equal(VALLEYS_WEEK.harvestTable.premium, 1.5);
  assert.equal(harvestTableOpenAt({ dayOfMonth: 7, minute: 359 }), false);
  assert.equal(harvestTableOpenAt({ dayOfMonth: 7, minute: 360 }), true);
  assert.equal(harvestTableOpenAt({ dayOfMonth: 7, minute: 1049 }), true);
  assert.equal(harvestTableOpenAt({ dayOfMonth: 7, minute: 1050 }), false, 'closes at the 5:30 bell');
  assert.equal(harvestTableOpenAt({ dayOfMonth: 6, minute: 600 }), false, 'Saturdays are closed');
  assert.equal(harvestTableOpenAt({ dayOfMonth: 14, minute: 600 }), true);

  // Produce list: every crop/forage harvest accepted, everything else refused.
  for (const id of [ITEM_PARSNIP, ITEM_TURNIP, ITEM_GHOST_CAP, ITEM_MOON_BLOOM, ITEM_DUSKBELL_BLOOM, ITEM_HOLLOW_HUSK]) {
    assert.equal(isHarvestTableProduce(id), true, `produce accepts ${id}`);
  }
  for (const id of [ITEM_TURNIP_SEEDS, ITEM_WOOD, ITEM_LANTERN_OIL, ITEM_DINER_STEW, null, undefined, '']) {
    assert.equal(isHarvestTableProduce(id), false, `produce refuses ${String(id)}`);
  }

  // Deterministic payout: half again the counter worth, rounded; non-produce refused.
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_TURNIP, unitPrice: 50, stack: 3 }), { accepted: true, stacks: 3, baseValue: 150, payout: 225 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_TURNIP, unitPrice: 50, stack: 1 }), { accepted: true, stacks: 1, baseValue: 50, payout: 75 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_DUSKBELL_BLOOM, unitPrice: 220, stack: 2 }), { accepted: true, stacks: 2, baseValue: 440, payout: 660 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_HOLLOW_HUSK, unitPrice: 6, stack: 1 }), { accepted: true, stacks: 1, baseValue: 6, payout: 9 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_GHOST_CAP, unitPrice: 90, stack: 1 }), { accepted: true, stacks: 1, baseValue: 90, payout: 135 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_TURNIP_SEEDS, unitPrice: 30, stack: 5 }), { accepted: false, stacks: 0, baseValue: 0, payout: 0 });
  assert.deepEqual(harvestTablePayout(), { accepted: false, stacks: 0, baseValue: 0, payout: 0 });
  assert.deepEqual(harvestTablePayout({ itemId: ITEM_TURNIP, unitPrice: 51, stack: 3 }), { accepted: true, stacks: 3, baseValue: 153, payout: 230 }, 'rounding: 153*1.5=229.5 -> 230');
  assert.equal(harvestTablePayout({ itemId: ITEM_TURNIP, unitPrice: 50, stack: 0 }).stacks, 1, 'a zero/NaN stack clamps to 1');
  // Every produce id the table accepts has a counter price in Clara's sell table or a catalog price
  // (nothing accepted would silently pay 0g).
  for (const id of VALLEYS_WEEK.harvestTable.produce) {
    assert.ok(id in TOWNSFOLK.clara.shop.sell || id === ITEM_MOON_BLOOM, `produce ${id} has a price source`);
  }

  // Gather seats: Sunday 09:00-15:00, the four townsfolk around the table; null otherwise.
  const table = OVERWORLD_LANDMARKS.harvestTable;
  assert.deepEqual(gatherSeatFor('clara', { table, minute: 540, dayOfMonth: 7 }), { tile: { x: table.x - 1, y: table.y + 1 }, facing: 0 });
  assert.deepEqual(gatherSeatFor('marge', { table, minute: 899, dayOfMonth: 7 }), { tile: { x: table.x + 1, y: table.y + 1 }, facing: 0 });
  assert.deepEqual(gatherSeatFor('gideon', { table, minute: 600, dayOfMonth: 7 }), { tile: { x: table.x - 1, y: table.y }, facing: 1 });
  assert.deepEqual(gatherSeatFor('vance', { table, minute: 600, dayOfMonth: 7 }), { tile: { x: table.x + 1, y: table.y }, facing: 3 });
  assert.equal(gatherSeatFor('clara', { table, minute: 539, dayOfMonth: 7 }), null, 'before 09:00 nobody gathers');
  assert.equal(gatherSeatFor('clara', { table, minute: 900, dayOfMonth: 7 }), null, 'at 15:00 the gathering ends');
  assert.equal(gatherSeatFor('clara', { table, minute: 600, dayOfMonth: 6 }), null, 'Saturdays have no gathering');
  assert.equal(gatherSeatFor('nobody', { table, minute: 600, dayOfMonth: 7 }), null);
  assert.equal(gatherSeatFor('clara', { table: null, minute: 600, dayOfMonth: 7 }), null);
  const seatIds = Object.keys(VALLEYS_WEEK.harvestTable.seats).sort();
  assert.deepEqual(seatIds, [...TOWNSFOLK_IDS].sort(), 'every townsperson has a table seat');

  // Hollow Tide cadence: Sunday nights 7, 14, 21, 28... after onboarding, Beacon #3 unlit.
  const dark = { homestead: false, woods: false, mine: false };
  assert.equal(hollowTideAt({ daysPlayed: 6, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(hollowTideAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(hollowTideAt({ daysPlayed: 8, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(hollowTideAt({ daysPlayed: 14, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(hollowTideAt({ daysPlayed: 21, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(hollowTideAt({ daysPlayed: 28, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(hollowTideAt({ daysPlayed: 29, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(hollowTideAt({ daysPlayed: 35, day1IntroDone: true, beacons: dark }).active, true, 'every 7th day forever');
  assert.equal(hollowTideAt({ daysPlayed: 7, day1IntroDone: false, beacons: dark }).reason, 'day-1-onboarding');
  assert.equal(hollowTideAt({ daysPlayed: 7, day1IntroDone: true, beacons: { ...dark, mine: true } }).reason, 'beacon-3-highway-open');
  // Plan: wave size grows with echo cycles (2 / 3 / 4 capped), one Hollowed, fog 1.18x.
  assert.deepEqual(hollowTidePlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark }), { active: true, waveCrawlers: 2, hollowed: 1, fogDensityScale: 1.18, reason: 'hollow-tide' });
  assert.equal(hollowTidePlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, cycle: 1 }).waveCrawlers, 3);
  assert.equal(hollowTidePlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, cycle: 2 }).waveCrawlers, 4);
  assert.equal(hollowTidePlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, cycle: 5 }).waveCrawlers, 4, 'capped at 4');
  assert.deepEqual(hollowTidePlanAt({ daysPlayed: 8, day1IntroDone: true, beacons: dark }), { active: false, waveCrawlers: 0, hollowed: 0, fogDensityScale: 1, reason: 'clear-night' });
  assert.equal(VALLEYS_WEEK.hollowTide.spread, 10);
  assert.equal(VALLEYS_WEEK.hollowTide.spreadJitter, 4);
});

check('M20 forecast + report: Hollow Tide layers over the signature night, calm nights escalate to warning, non-Sunday nights unchanged', () => {
  const dark = { homestead: false, woods: false, mine: false };
  // Night 7 (cycle 0): quiet + Hollow Tide -> warning tone, base wording kept, tide appended.
  const tide = duskForecastAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark });
  assert.equal(tide.id, 'quiet');
  assert.equal(tide.label, 'Quiet Night');
  assert.equal(tide.hollowTide, true);
  assert.equal(tide.tone, 'warning', 'a calm Sunday is escalated to warning');
  assert.equal(tide.color, '#f0a24a');
  assert.match(tide.hud, /Tonight — Quiet\. 1 Wailer walks after midnight\./);
  assert.match(tide.hud, /Hollow Tide/);
  assert.match(tide.hud, /Hollowed/);
  assert.match(tide.eve, /5:30 bell/);
  assert.match(tide.eve, /Hollow Tide/);
  assert.match(tide.nightfall, /The Hollow Tide rises/);
  assert.match(tide.hint, /Hollow Tide \(Sunday night\)/);
  assert.equal(tide.tide.label, 'Hollow Tide');
  assert.equal(tide.tide.waveCrawlers, 2);
  assert.equal(tide.tide.hollowed, 1);
  assert.equal(tide.tide.fogDensityScale, 1.18);
  assert.equal(tide.tide.hud, HOLLOW_TIDE_LINES.hud);
  // Non-Sunday (Night 5): unchanged pre-M20 shape + strings, hollowTide false / tide null.
  const plain = duskForecastAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark });
  assert.equal(plain.hollowTide, false);
  assert.equal(plain.tide, null);
  assert.equal(plain.tone, 'calm');
  assert.equal(plain.hud, 'Tonight — Quiet. 1 Wailer walks after midnight.');
  assert.equal(plain.eve, 'The 5:30 bell - the town is closing up. Doors lock at six.');
  assert.equal(plain.nightfall, 'Nightfall — the dark rolls in, and the fog with it.');
  assert.equal(plain.hint, 'Quiet Night: no fog wall, no storm — just the midnight dark.');
  // Night 28: Storm Night + Hollow Tide -> keeps Storm identity/tone, appends tide wording.
  const stormTide = duskForecastAt({ daysPlayed: 28, day1IntroDone: true, beacons: dark });
  assert.equal(stormTide.id, 'storm');
  assert.equal(stormTide.label, 'Storm Night');
  assert.equal(stormTide.tone, 'warning');
  assert.equal(stormTide.hollowTide, true);
  assert.match(stormTide.hud, /Streetlamps sputter/);
  assert.match(stormTide.hud, /Hollow Tide/);
  assert.match(stormTide.nightfall, /storm breaks/);
  assert.match(stormTide.nightfall, /Hollow Tide rises/);
  // Night 21 cycle 0: Fog-Wall + Hollow Tide -> keeps danger tone + fog wording, appends tide.
  const fogTide = duskForecastAt({ daysPlayed: 21, day1IntroDone: true, beacons: dark });
  assert.equal(fogTide.id, 'fogWall');
  assert.equal(fogTide.tone, 'danger');
  assert.equal(fogTide.hollowTide, true);
  assert.match(fogTide.hud, /Fog-Wall Night/);
  assert.match(fogTide.hud, /Hollow Tide/);
  // Night 14 cycle 1 (echo): echo wave bonus + tide wave 3.
  const echoTide = duskForecastAt({ daysPlayed: 14, day1IntroDone: true, beacons: dark, cycle: 1 });
  assert.equal(echoTide.id, 'quiet');
  assert.equal(echoTide.hollowTide, true);
  assert.equal(echoTide.tide.waveCrawlers, 3);
  // Beacon #3 lifted / onboarding: no tide (and the lifted forecast stays calm).
  const lifted = duskForecastAt({ daysPlayed: 7, day1IntroDone: true, beacons: { ...dark, mine: true } });
  assert.equal(lifted.id, 'lifted');
  assert.equal(lifted.hollowTide, false);
  assert.equal(lifted.tone, 'calm');
  const onboarding = duskForecastAt({ daysPlayed: 7, day1IntroDone: false, beacons: dark });
  assert.equal(onboarding.hollowTide, false);

  // Morning Report: hollowTide true adds the subtitle tag + note; false/absent is unchanged.
  const fresh = createNightStats();
  assert.equal(fresh.hollowTide, false);
  const plainReport = morningReportFor({ nightStats: { ...fresh, forecastId: 'quiet' }, day: 8 });
  assert.equal(plainReport.subtitle, 'Night 7 · Quiet Night');
  assert.equal(plainReport.notes.some((n) => /Hollow Tide/.test(n)), false);
  const tideReport = morningReportFor({ nightStats: { ...fresh, forecastId: 'quiet', hollowTide: true }, day: 8 });
  assert.equal(tideReport.subtitle, 'Night 7 · Quiet Night · Hollow Tide');
  assert.equal(tideReport.notes.some((n) => /Hollow Tide rose — a Hollowed walked/.test(n)), true);
  assert.equal(tideReport.nightId, 'quiet', 'the base night id is unchanged');
  assert.equal(harvestTableOpenAt({ dayOfMonth: 7, minute: 600 }), true);
  assert.ok(HARVEST_TABLE_LINES.open.length > 0 && HARVEST_TABLE_LINES.closed.length > 0 && HARVEST_TABLE_LINES.nothingHeld.length > 0);
});

check('M20 world + layer + UI: table tile & seats are free town green on the built Overworld, fogTide thickens the night fog, table prop paints, touch primary says SHARE', () => {
  const ow = buildHollowWorld().locations.get(OVERWORLD_KEY);
  const table = OVERWORLD_LANDMARKS.harvestTable;
  assert.deepEqual(table, { x: 65, y: 57 });
  assert.equal(ow.getObjectAt(table.x, table.y), null, 'the table tile starts free');
  assert.equal(ow.interactableAt(table.x, table.y), null, 'no stray interactable on the table tile');
  assert.equal(ow.isTilePassable(table.x, table.y + 1), true, 'the tile in front of the table is standable');
  for (const npcId of TOWNSFOLK_IDS) {
    const seat = gatherSeatFor(npcId, { table, minute: 600, dayOfMonth: 7 });
    assert.ok(seat != null, `${npcId} has a seat`);
    assert.equal(ow.getObjectAt(seat.tile.x, seat.tile.y), null, `${npcId}'s seat tile is free of props`);
    assert.equal(ow.isTilePassable(seat.tile.x, seat.tile.y), true, `${npcId}'s seat tile is standable`);
    const touchDist = Math.max(Math.abs(seat.tile.x - table.x), Math.abs(seat.tile.y - table.y));
    assert.equal(touchDist, 1, `${npcId}'s seat touches the table (orthogonally or diagonally)`);
  }

  // NightFogLayer fogTide: 1.18x thicker than an ordinary night; omitted keeps the old look.
  const makeCtx = () => {
    const ops = [];
    const ctx = {
      save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, closePath() {}, arc() {}, fill() {}, stroke() {}, fillRect() {},
      createLinearGradient() { const g = { kind: 'linear', stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; ops.push(g); return g; },
      createRadialGradient() { const g = { kind: 'radial', stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; ops.push(g); return g; },
    };
    return { ctx, ops };
  };
  const pxW = 120 * 64, pxH = 96 * 64;
  const camera = { worldToLogical: (x, y) => ({ x: (x - pxW / 2) * 0.25 + 213, y: (y - pxH / 2) * 0.25 + 98 }) };
  const loc = { isOutdoors: true, width: 120, height: 96, pixelWidth: pxW, pixelHeight: pxH };
  const eng = { view: { logicalWidth: 426, logicalHeight: 197 } };
  const maxAlpha = (ops) => {
    let max = 0;
    for (const g of ops) for (const [, color] of g.stops) {
      const m = /,([0-9.]+)\)$/.exec(color);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  };
  const drawFog = (fogTide) => {
    const { ctx, ops } = makeCtx();
    const layer = createNightFogLayer({
      session: { activeLocationKey: OVERWORLD_KEY, activeLocation: loc },
      world: { clock: 1320 }, state: { drift: 0 }, camera, isDarkLocation: () => false, fogTide,
    });
    layer.draw(ctx, eng);
    return maxAlpha(ops);
  };
  const ordinary = drawFog(undefined);
  const tided = drawFog(() => VALLEYS_WEEK.hollowTide.fogDensityScale);
  assert.ok(ordinary > 0.1, 'ordinary night fog paints');
  assert.ok(tided > ordinary * 1.1, `Hollow Tide fog is visibly thicker (${tided.toFixed(3)} vs ${ordinary.toFixed(3)})`);
  assert.equal(drawFog(() => 1), ordinary, 'fogTide 1 keeps the ordinary look');

  // Painters: the harvestTable prop draws its trestle top / gingham cloth / produce basket.
  const rects = [];
  const paintCtx = {
    fillStyle: '', save() {}, restore() {}, translate() {}, scale() {}, fillText() {}, drawImage() {},
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, style: typeof paintCtx.fillStyle === 'string' ? paintCtx.fillStyle : 'gradient' }); },
  };
  paintProp(paintCtx, { kind: 'harvestTable', tx: 8, ty: 12, solid: true }, null);
  assert.ok(rects.some((r) => r.style === '#8a643c'), 'trestle top drew');
  assert.ok(rects.some((r) => r.style === '#c94f4f'), 'gingham cloth / produce drew');
  assert.ok(rects.some((r) => r.style === '#ffd27a'), 'the little lantern drew');

  // Touch smart primary: facing the table reads SHARE — via the prompt verb or the interactable
  // kind alone (and a held tool / armed sword never steals it).
  assert.equal(INTERACTABLE_ACTION_LABELS.harvestTable, 'SHARE');
  assert.deepEqual(contextAction({ interactable: 'harvestTable', toolId: 'hoe' }), { kind: 'interact', label: 'SHARE' });
  assert.deepEqual(contextAction({ promptText: 'USE: Share at the Harvest Table', interactable: 'harvestTable' }), { kind: 'interact', label: 'SHARE' });
  assert.deepEqual(contextAction({ promptText: '[E] Share at the Harvest Table', toolId: 'sword', combat: true }), { kind: 'interact', label: 'SHARE' });
});

check('M20 Hollow Tide AI: on a Fog-Wall + Hollow Tide night tide and fog-wave Crawlers keep hunting crops while a normal Crawler chases the lantern', () => {
  const makeLoc = () => {
    const loc = new GameLocation('Maps\\TideTest', 'TideTest');
    loc.tileSize = 64;
    loc.setMap({
      layerWidth: 30, layerHeight: 30, tileSize: 64,
      getTile() { return null; }, hasTileAt() { return false; }, getTileIndexAt() { return -1; },
    });
    const dirt = new HoeDirt(1, loc);
    dirt.crop = { seedIndex: '951', dead: false, isMature: false, blightCount: 0, currentPhase: 1, dayOfCurrentPhase: 1, newDay() {}, kill() { this.dead = true; } };
    loc.setTerrainFeature(dirt, 9, 6); // an unlit immature crop, straight up from the Crawlers
    loc.player = { isFarmer: true, tile: { x: 5, y: 9 }, tilePoint: { x: 5, y: 9 }, hidden: false };
    return loc;
  };
  const run = (tag) => {
    const loc = makeLoc();
    const crawler = new BlightCrawler();
    if (tag) crawler[tag] = true;
    crawler.setTilePosition(9, 9);
    loc.addCharacter(crawler);
    crawler._refreshCache();
    const ctx = {
      registry: createLightRegistry(), locationKey: 'Overworld', minute: 1320,
      lantern: { x: 5, y: 9, radius: 3.5, repels: true, tier: 'soft' },
      dark: true, indoor: false, location: loc, fogWall: true,
    };
    tickMonsters([crawler], ctx, 1 / 60);
    return { x: crawler.position.x, y: crawler.position.y, cropTiles: crawler.ai.cropTiles?.length ?? 0 };
  };
  // Normal Crawler on a Fog-Wall night: abandons crops to chase the lantern (west, same row).
  const normal = run(null);
  assert.ok(normal.x < 9 * 64, 'a normal Crawler chases the lantern westward on a Fog-Wall night');
  assert.equal(normal.y, 9 * 64, 'the lantern chase holds its row');
  // Fog-wave Crawler (M10 pool): keeps crop targeting (north toward the crop).
  const fogWave = run('fogNightCrawler');
  assert.equal(fogWave.x, 9 * 64, 'a fog-wave Crawler keeps its column');
  assert.ok(fogWave.y < 9 * 64, 'a fog-wave Crawler moves toward the crop, not the lantern');
  // Hollow Tide Crawler (M20 pool): exempt from the lantern-chase override too.
  const tide = run('hollowTideCrawler');
  assert.ok(tide.x === 9 * 64 && tide.y < 9 * 64, 'a tide Crawler hunts the crop, not the carried lantern');
  assert.equal(tide.cropTiles, 1, 'the tide Crawler still sees the unlit crop as its target');
});

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
