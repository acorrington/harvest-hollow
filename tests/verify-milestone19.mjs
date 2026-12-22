/**
 * verify-milestone19.mjs — M19 "Dusk Gamble & Paranoia Tells" checks (Q-197).
 *
 *   - Pure paranoia-tell rules (js/monsters/paranoiaTells.js): Scarecrow Night cadence /
 *     precedence, field-edge sockets + socket fallback, deterministic real/mimic plan, the mimic
 *     head-turn tell, the Wisp-Lure gutter tell, the Storm porch knock window / outcome / tells
 *     and crop wards.
 *   - Pure Dusk Gamble rules (js/crops/duskGamble.js): Duskbell harvest mapping, the Storm Night
 *     rollover sputter sample (streetlamps + unlinked braziers drop, linked braziers hold),
 *     resolve / apply verdicts (lit blooms, dark withers, beam + ember-line count, immature /
 *     already-resolved / non-Duskbell skipped) and ADVANCE_DAY end-to-end on the Overworld field.
 *   - Serializer: crop.gamble rides conditionally (bloomed / withered round-trip, plain crops
 *     carry no key, version stays 8).
 *   - Scarecrow Mimic AI + real-scarecrow crop wards: disguised stays still outside 2.0 tiles,
 *     lunges inside it or when struck, reveals and chases; a real scarecrow's ward hides warded
 *     crop tiles from the Crawler's target scan and blight.
 *   - Painters: the disguised mimic draws the scarecrow figure with no health bar / telegraph,
 *     glints red on its tell, the revealed mimic draws its bar; a real scarecrow prop and the
 *     Wisp-Lure gutter overlay draw.
 *
 * Headless: tiny fake canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  SCARECROW_NIGHT, WISP_TELL, PORCH_KNOCK, scarecrowNightAt, scarecrowSockets, scarecrowPlanAt,
  scarecrowTellAt, wispTellAt, porchKnockWindowAt, porchKnockOutcomeAt, porchKnockTellsAt,
  cropWardCovers,
} from '../js/monsters/paranoiaTells.js';
import {
  DUSK_GAMBLE, isDuskbell, rolloverDriftFor, effectiveRolloverLights, resolveDuskGamble,
  applyDuskGamble, duskHarvestFor,
} from '../js/crops/duskGamble.js';
import { stormLampRadiusScale } from '../js/monsters/signatureNights.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { ScarecrowMimic } from '../js/characters/ScarecrowMimic.js';
import { WispLure } from '../js/characters/WispLure.js';
import { GameLocation } from '../js/locations/GameLocation.js';
import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../js/world/overworld.js';
import { Farmer } from '../js/characters/Farmer.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { createLightRegistry, placeLight, seedStaticLight } from '../js/lighting/LightRegistry.js';
import { WorldDate } from '../js/calendar/WorldDate.js';
import { CROP_DATA } from '../games/harvest-hollow/constants.js';
import { HoeDirt } from '../js/terrain/HoeDirt.js';
import { paintMonsterArt, paintProp } from '../games/harvest-hollow/render/painters.js';
import { createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import {
  ITEM_DUSKBELL_SEEDS, ITEM_DUSKBELL, ITEM_DUSKBELL_BLOOM, ITEM_HOLLOW_HUSK,
  TOWNSFOLK,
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

/** Recording ART-scale context for the painter checks (tracks fillRect styles + pixels). */
function makePaintCtx() {
  const rects = [];
  const ctx = {
    fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true,
    save() {}, restore() {}, translate() {}, scale() {},
    fillRect(x, y, w, h) {
      rects.push({ x, y, w, h, style: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'gradient' });
    },
    fillText() {}, drawImage() {},
  };
  return { ctx, rects };
}

const field = OVERWORLD_LANDMARKS.field;

check('M19 pure paranoia tells: Scarecrow Nights, sockets + fallback, real/mimic plan, head-turn + wisp gutter tells, crop wards', () => {
  const dark = { homestead: false, woods: false, mine: false };
  // Cadence: nights 3, 7, 11, 15… after onboarding, while Beacon #3 is unlit.
  assert.equal(scarecrowNightAt({ daysPlayed: 1, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(scarecrowNightAt({ daysPlayed: 2, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(scarecrowNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(scarecrowNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(scarecrowNightAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(scarecrowNightAt({ daysPlayed: 11, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(scarecrowNightAt({ daysPlayed: 3, day1IntroDone: false, beacons: dark }).reason, 'day-1-onboarding');
  assert.equal(scarecrowNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: { ...dark, mine: true } }).active, false);

  // Sockets sit one tile OUTSIDE the four field edges (never on the tilled soil; pure over the rect).
  const sockets = scarecrowSockets(field);
  assert.equal(sockets.length, 4);
  assert.deepEqual(sockets, [
    { x: field.x0 - 1, y: field.y0 + 3 }, // west edge
    { x: field.x0 + 4, y: field.y0 - 1 }, // north edge
    { x: field.x1 + 1, y: field.y0 + 5 }, // east edge (x1 + 1, NOT inside the field)
    { x: field.x1 - 3, y: field.y1 + 1 }, // south edge
  ]);
  for (const s of sockets) {
    const insideField = s.x >= field.x0 && s.x <= field.x1 && s.y >= field.y0 && s.y <= field.y1;
    assert.equal(insideField, false, `socket (${s.x},${s.y}) is outside the tilled field`);
  }
  assert.deepEqual(scarecrowSockets(null), []);

  // Plan: deterministic; both a real scarecrow and a mimic show up across seeds/days.
  const seen = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const plan = scarecrowPlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, seed, field });
    assert.equal(plan.active, true);
    assert.equal(plan.reason, 'scarecrow-night');
    assert.ok(sockets.some((s) => s.x === plan.tile.x && s.y === plan.tile.y), 'tile is a field-edge socket');
    assert.equal(plan.mimic, (((seed + 7 * 7) % 2) + 2) % 2 === 0);
    seen.add(plan.mimic);
    // Pure: same inputs answer the same plan.
    assert.deepEqual(scarecrowPlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, seed, field }), plan);
  }
  assert.deepEqual([...seen].sort(), [false, true], 'both a real and a mimic plan occur');
  // Socket fallback: a blocked first socket pushes the pick to the next open socket.
  const start = (5 + 7) % sockets.length;
  const blockedFirst = new Set([`${sockets[start].x},${sockets[start].y}`]);
  const fallback = scarecrowPlanAt({
    daysPlayed: 7, day1IntroDone: true, beacons: dark, seed: 5, field,
    isOpen: (x, y) => !blockedFirst.has(`${x},${y}`),
  });
  assert.equal(fallback.active, true);
  assert.equal(fallback.socketIndex, (start + 1) % sockets.length);
  assert.equal(scarecrowPlanAt({
    daysPlayed: 7, day1IntroDone: true, beacons: dark, seed: 5, field, isOpen: () => false,
  }).reason, 'no-socket');
  assert.equal(scarecrowPlanAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, seed: 5, field: null }).reason, 'no-field');
  assert.equal(scarecrowPlanAt({ daysPlayed: 8, day1IntroDone: true, beacons: dark, seed: 5, field }).active, false);

  // Scarecrow tell: only a disguised mimic inside 7 tiles watches; pulses every 2800 ms for 750 ms.
  assert.deepEqual(scarecrowTellAt({ elapsedMs: 100, distanceTiles: 4, mimic: false, disguised: true }), { pulse: null, watching: false, glint: false, headShift: 0 });
  assert.deepEqual(scarecrowTellAt({ elapsedMs: 100, distanceTiles: 8, mimic: true, disguised: true }), { pulse: null, watching: false, glint: false, headShift: 0 });
  assert.deepEqual(scarecrowTellAt({ elapsedMs: 100, distanceTiles: 4, dxTiles: 2, mimic: true, disguised: false }), { pulse: null, watching: false, glint: false, headShift: 0 });
  assert.deepEqual(scarecrowTellAt({ elapsedMs: 100, distanceTiles: 4, dxTiles: 2, mimic: true, disguised: true }), { pulse: 0, watching: true, glint: true, headShift: 1 });
  assert.deepEqual(scarecrowTellAt({ elapsedMs: 100, distanceTiles: 4, dxTiles: -3, mimic: true, disguised: true }), { pulse: 0, watching: true, glint: true, headShift: -1 });
  assert.equal(scarecrowTellAt({ elapsedMs: 1000, distanceTiles: 4, mimic: true, disguised: true }).watching, false);
  assert.equal(scarecrowTellAt({ elapsedMs: 2850, distanceTiles: 4, mimic: true, disguised: true }).pulse, 1);

  // Wisp gutter tell: disguised within 7 tiles, pulses every 3200 ms for 650 ms.
  assert.equal(WISP_TELL.rangeTiles, 7);
  assert.deepEqual(wispTellAt({ elapsedMs: 100, distanceTiles: 3, disguised: true }), { pulse: 0, tell: true });
  assert.deepEqual(wispTellAt({ elapsedMs: 900, distanceTiles: 3, disguised: true }), { pulse: null, tell: false });
  assert.deepEqual(wispTellAt({ elapsedMs: 100, distanceTiles: 8, disguised: true }), { pulse: null, tell: false });
  assert.deepEqual(wispTellAt({ elapsedMs: 100, distanceTiles: 3, disguised: false }), { pulse: null, tell: false });
  assert.deepEqual(wispTellAt({ elapsedMs: 3300, distanceTiles: 3, disguised: true }), { pulse: 1, tell: true });

  // Crop wards: within radius covers, outside does not, default radius applies.
  assert.equal(cropWardCovers([{ x: 10, y: 10 }], 12, 12), true); // 2.83 <= 4.5
  assert.equal(cropWardCovers([{ x: 10, y: 10 }], 15, 10), false); // 5 > 4.5
  assert.equal(cropWardCovers([{ x: 10, y: 10, radius: 2 }], 13, 10), false);
  assert.equal(cropWardCovers([{ x: 10, y: 10, radius: 2 }], 12, 10), true);
  assert.equal(cropWardCovers(null, 1, 1), false);
  assert.equal(cropWardCovers([null, { x: 'bad', y: 1 }], 1, 1), false);
});

check('M19 pure Storm porch knock: window 22:30-23:15 on Storm Nights only, deterministic outcome, tell lines by outcome', () => {
  assert.equal(PORCH_KNOCK.startMinute, 1350);
  assert.equal(PORCH_KNOCK.endMinute, 1395);
  assert.equal(porchKnockWindowAt({ minute: 1349, stormNight: true }), false);
  assert.equal(porchKnockWindowAt({ minute: 1350, stormNight: true }), true);
  assert.equal(porchKnockWindowAt({ minute: 1394, stormNight: true }), true);
  assert.equal(porchKnockWindowAt({ minute: 1395, stormNight: true }), false);
  assert.equal(porchKnockWindowAt({ minute: 1360, stormNight: false }), false, 'clear nights never knock');
  assert.equal(porchKnockWindowAt({ minute: 1360, stormNight: true, resolvedTonight: true }), false);

  // Outcome: deterministic over seed + night; both outcomes occur.
  const outcomes = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const a = porchKnockOutcomeAt({ daysPlayed: 4, seed });
    const b = porchKnockOutcomeAt({ daysPlayed: 4, seed });
    assert.deepEqual(a, b, 'same seed + night = same outcome');
    outcomes.add(a.mimic);
  }
  assert.deepEqual([...outcomes].sort(), [false, true]);
  assert.equal(PORCH_KNOCK.travellerReward.length, 2);
  assert.equal(PORCH_KNOCK.ambushCrawlers, 2);

  // Tells: only within 14 tiles, pulses every 3600 ms for 1600 ms; the line differs by outcome.
  assert.deepEqual(porchKnockTellsAt({ elapsedMs: 100, mimic: false, distanceTiles: 20 }), { pulse: null, tell: false, line: null });
  const voice = porchKnockTellsAt({ elapsedMs: 100, mimic: false, distanceTiles: 5 });
  assert.equal(voice.tell, true);
  assert.equal(voice.pulse, 0);
  assert.equal(voice.line, PORCH_KNOCK.lines.travellerTell);
  assert.match(voice.line, /voice under the rain/i);
  const beats = porchKnockTellsAt({ elapsedMs: 100, mimic: true, distanceTiles: 5 });
  assert.equal(beats.line, PORCH_KNOCK.lines.mimicTell);
  assert.match(beats.line, /No voice/i);
  assert.equal(porchKnockTellsAt({ elapsedMs: 1700, mimic: true, distanceTiles: 5 }).tell, false);
  assert.equal(porchKnockTellsAt({ elapsedMs: 3650, mimic: true, distanceTiles: 5 }).pulse, 1);
});

check('M19 pure Dusk Gamble: harvest mapping, storm rollover sputter sample, resolve/apply verdicts, ADVANCE_DAY end-to-end', () => {
  // Harvest mapping.
  assert.equal(isDuskbell('970'), true);
  assert.equal(isDuskbell(970), true);
  assert.equal(isDuskbell('966'), false);
  assert.deepEqual(duskHarvestFor('970', undefined), DUSK_GAMBLE.base);
  assert.deepEqual(duskHarvestFor('970', 'bloomed'), DUSK_GAMBLE.bloomed);
  assert.deepEqual(duskHarvestFor('970', 'withered'), DUSK_GAMBLE.withered);
  assert.equal(duskHarvestFor('964', 'bloomed'), null);
  assert.equal(CROP_DATA['970'].name, 'Duskbell');
  assert.deepEqual(CROP_DATA['970'].daysInPhase, [1, 1]);
  assert.equal(CROP_DATA['970'].harvestItemId, 971);
  assert.equal(TOWNSFOLK.clara.shop.buy[ITEM_DUSKBELL_SEEDS], 55);
  assert.equal(TOWNSFOLK.clara.shop.sell[ITEM_DUSKBELL], 70);
  assert.equal(TOWNSFOLK.clara.shop.sell[ITEM_DUSKBELL_BLOOM], 220);
  assert.equal(TOWNSFOLK.clara.shop.sell[ITEM_HOLLOW_HUSK], 6);
  assert.equal(createDebrisItem(ITEM_DUSKBELL_BLOOM, 1).price, 220);
  assert.equal(createDebrisItem(ITEM_HOLLOW_HUSK, 1).canBeShipped(), true);
  assert.equal(createDebrisItem(ITEM_DUSKBELL, 1).name, 'Duskbell');

  // Storm rollover sample: find a tile x that sputters at night 4's drift and one that holds.
  const drift = rolloverDriftFor(4);
  let sputterX = null;
  let holdX = null;
  for (let x = 0; x < 200 && (sputterX == null || holdX == null); x++) {
    const scale = stormLampRadiusScale({ kind: 'streetlamp', x, y: 0, drift });
    if (scale < 1 && sputterX == null) sputterX = x;
    if (scale === 1 && holdX == null) holdX = x;
  }
  assert.ok(sputterX != null && holdX != null);
  const streetlamp = (x) => ({ id: `lamp|${x}`, kind: 'streetlamp', x, y: 0, radius: 7, repels: true });
  const brazierPair = [
    { id: 'b1', kind: 'brazier', x: sputterX, y: 0, radius: 3, repels: true },
    { id: 'b2', kind: 'brazier', x: sputterX + 5, y: 0, radius: 3, repels: true },
  ];
  const unlinked = [{ id: 'b1', kind: 'brazier', x: sputterX, y: 0, radius: 3, repels: true }];
  // Clear night: every light kept.
  assert.equal(effectiveRolloverLights([streetlamp(sputterX)], { stormNight: false, daysPlayed: 4 }).length, 1);
  // Storm night: the sputtering streetlamp drops, the holding one stays.
  assert.equal(effectiveRolloverLights([streetlamp(sputterX)], { stormNight: true, daysPlayed: 4 }).length, 0);
  assert.equal(effectiveRolloverLights([streetlamp(holdX)], { stormNight: true, daysPlayed: 4 }).length, 1);
  // Unlinked brazier at the sputtering x drops; a linked pair holds.
  assert.equal(effectiveRolloverLights(unlinked, { stormNight: true, daysPlayed: 4 }).length, 0);
  assert.equal(effectiveRolloverLights(brazierPair, { stormNight: true, daysPlayed: 4 }).length, 2);
  // Other kinds (torch/ward/reflector) never sputter.
  assert.equal(effectiveRolloverLights([{ id: 't', kind: 'torch', x: sputterX, y: 0, radius: 3, repels: true }], { stormNight: true, daysPlayed: 4 }).length, 1);

  // resolveDuskGamble: lit blooms, dark withers, network tiles count, immature / resolved / other crops skipped.
  const makeDirt = (tx, ty, seed, mutate) => {
    const d = { isHoeDirt: true, tile: { x: tx, y: ty }, state: 1, readyForHarvest: () => true, crop: { seedIndex: seed, dead: false, isMature: true, currentPhase: 1, phaseDays: [1, 1, 99999], newDay() {} } };
    if (mutate) mutate(d.crop);
    return d;
  };
  const features = new Map([
    ['5,5', makeDirt(5, 5, '970')], // under the torch
    ['9,5', makeDirt(9, 5, '970')], // dark
    ['20,5', makeDirt(20, 5, '970')], // on the reflector beam
    ['30,5', makeDirt(30, 5, '970')], // dark but already bloomed
    ['31,5', makeDirt(31, 5, '970', (c) => { c.isMature = false; })], // immature
    ['32,5', makeDirt(32, 5, '951')], // turnip
  ]);
  features.get('30,5').crop.gamble = 'bloomed';
  const lights = [
    { id: 't1', kind: 'torch', x: 5, y: 4, radius: 3, repels: true },
    { id: 'r1', kind: 'reflector', x: 16, y: 5, radius: 1.75, tier: 'small', repels: true, facing: 1 },
  ];
  const verdicts = resolveDuskGamble({ terrainFeatures: features, lights, stormNight: false, daysPlayed: 2 });
  assert.deepEqual(verdicts.map((v) => [v.key, v.outcome]), [['5,5', 'bloomed'], ['9,5', 'withered'], ['20,5', 'bloomed']]);
  // Pure: resolve did not mutate.
  assert.equal(features.get('5,5').crop.gamble, undefined);
  assert.equal(applyDuskGamble(features, verdicts), 3);
  assert.equal(features.get('5,5').crop.gamble, 'bloomed');
  assert.equal(features.get('9,5').crop.gamble, 'withered');
  assert.equal(features.get('20,5').crop.gamble, 'bloomed');
  assert.equal(features.get('30,5').crop.gamble, 'bloomed', 'an already-resolved crop keeps its verdict');
  assert.equal(features.get('31,5').crop.gamble, undefined, 'immature Duskbells do not gamble');
  assert.equal(features.get('32,5').crop.gamble, undefined, 'ordinary crops never gamble');
  // Re-resolving finds nothing new.
  assert.equal(resolveDuskGamble({ terrainFeatures: features, lights }).length, 0);
  // Ember-line midpoint between two linked braziers counts as lit.
  const lineTile = { isHoeDirt: true, tile: { x: 9, y: 5 }, state: 1, crop: { seedIndex: '970', dead: false, isMature: true } };
  const lineVerdict = resolveDuskGamble({
    terrainFeatures: new Map([['9,5', lineTile]]),
    lights: [{ id: 'a', kind: 'brazier', x: 5, y: 5, radius: 3, repels: true }, { id: 'b', kind: 'brazier', x: 13, y: 5, radius: 3, repels: true }],
    stormNight: false, daysPlayed: 2,
  });
  assert.deepEqual(lineVerdict.map((v) => v.outcome), ['bloomed']);
  // Storm Night: a Duskbell leaning on a sputtering streetlamp withers.
  const stormTile = { isHoeDirt: true, tile: { x: sputterX, y: 2 }, state: 1, crop: { seedIndex: '970', dead: false, isMature: true } };
  const stormVerdicts = resolveDuskGamble({
    terrainFeatures: new Map([[`${sputterX},2`, stormTile]]),
    lights: [streetlamp(sputterX)], stormNight: true, daysPlayed: 4,
  });
  assert.deepEqual(stormVerdicts.map((v) => v.outcome), ['withered']);
  assert.deepEqual(resolveDuskGamble({ terrainFeatures: new Map([[`${sputterX},2`, stormTile]]), lights: [streetlamp(sputterX)], stormNight: false, daysPlayed: 4 }).map((v) => v.outcome), ['bloomed']);

  // ADVANCE_DAY end-to-end on a built Overworld (Storm Night 4): torch → bloomed, dark → withered,
  // reflector beam → bloomed, sputtering streetlamp → withered, linked braziers at a sputtering x →
  // bloomed (storm-proof), unlinked brazier at a sputtering x → withered.
  const built = buildHollowWorld();
  const grid = built.locations;
  const ow = grid.get(OVERWORLD_KEY);
  for (const loc of grid.values()) loc.season = 'fall';
  const farmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const session = new GameSession({
    ruleset: stardewDemoRuleset, locations: grid, activeLocationKey: OVERWORLD_KEY, farmer, rng: null,
  });
  session.state.date = new WorldDate(1, 2, 1);
  session.state.progression.day1IntroDone = true;
  session.state.progression.beatIndex = 4;
  session.state.daysPlayed = 4;
  session.state.beacons = { homestead: false, woods: false, mine: false };
  const reg = session.state.night.lightRegistry;
  const y = L0().y0 + 2;
  const put = (tx, ty = y) => {
    const d = ow.setTerrainFeature(new HoeDirt(1, ow), tx, ty);
    ow.season = 'fall';
    assert.equal(d.plant('970'), true, `Duskbell planted at ${tx},${ty}`);
    const c = d.crop;
    c.currentPhase = c.phaseDays.length - 1;
    c.dayOfCurrentPhase = 0;
    d.state = 1;
    return d;
  };
  const F = OVERWORLD_LANDMARKS.field;
  const torchRow = F.y0 + 2;
  const torchCrop = put(F.x0 + 1, torchRow);
  placeLight(reg, { locationKey: OVERWORLD_KEY, x: F.x0 + 1, y: torchRow - 1, kind: 'torch', nightsLeft: 2 });
  // 3 tiles east of the torch at 1 south: distance sqrt(10) > 3, so the torch does not cover it.
  const darkCrop = put(F.x0 + 4, torchRow);
  // Reflector beam on its own row: post at x0+8, crop 5 tiles east along the beam.
  const beamRow = F.y0 + 5;
  const beamCrop = put(F.x0 + 13, beamRow);
  placeLight(reg, { locationKey: OVERWORLD_KEY, x: F.x0 + 8, y: beamRow, kind: 'reflector', facing: 1 });
  // A free area south of the field (row 34..44): a sputtering streetlamp, a linked pair of braziers
  // at a sputtering column (paired → storm-proof), and an unlinked brazier at another sputtering
  // column (sputters out). Every crop sits 2 tiles south of its light so only that light covers it.
  const row = 34;
  let lx = 40;
  while (lx < 60 && !(stormLampRadiusScale({ kind: 'streetlamp', x: lx, y: row, drift }) < 1)) lx++;
  assert.ok(lx < 60, 'found a sputtering streetlamp column');
  const lampDirt = put(lx, row + 2);
  seedStaticLight(reg, OVERWORLD_KEY, lx, row, 'streetlamp', 7.0);
  const row2 = row + 8;
  let bx2 = 40;
  while (bx2 < 90 && !(stormLampRadiusScale({ kind: 'brazier', x: bx2, y: row2, drift }) < 1)) bx2++;
  assert.ok(bx2 < 90, 'found a sputtering brazier column on row2');
  const linkedCrop = put(bx2, row2 + 2);
  placeLight(reg, { locationKey: OVERWORLD_KEY, x: bx2, y: row2, kind: 'brazier' });
  placeLight(reg, { locationKey: OVERWORLD_KEY, x: bx2 + 5, y: row2, kind: 'brazier' });
  let ux = bx2 + 20;
  while (ux < 110 && !(stormLampRadiusScale({ kind: 'brazier', x: ux, y: row2, drift }) < 1)) ux++;
  assert.ok(ux < 110, 'found an unlinked sputtering brazier column');
  const loneCrop = put(ux, row2 + 2);
  placeLight(reg, { locationKey: OVERWORLD_KEY, x: ux, y: row2, kind: 'brazier' });
  const res = session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(res.duskGamble.bloomed + res.duskGamble.withered >= 5, true, 'the rollover reported its verdicts');
  assert.equal(torchCrop.crop.gamble, 'bloomed', 'torch-lit Duskbell bloomed');
  assert.equal(darkCrop.crop.gamble, 'withered', 'dark Duskbell withered');
  assert.equal(beamCrop.crop.gamble, 'bloomed', 'reflector-beam Duskbell bloomed');
  assert.equal(lampDirt.crop.gamble, 'withered', 'a streetlamp Duskbell sputtered out on Storm Night 4');
  assert.equal(linkedCrop.crop.gamble, 'bloomed', 'linked braziers resisted the storm and bloomed the crop');
  assert.equal(loneCrop.crop.gamble, 'withered', 'an unlinked sputtering brazier let its Duskbell wither');
  // The second rollover never re-gambles a resolved crop.
  const res2 = session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(res2.duskGamble.bloomed, 0);
  assert.equal(res2.duskGamble.withered, 0);
  assert.equal(torchCrop.crop.gamble, 'bloomed');
  // The Overworld summary replaces the legacy plot's counts and counts ready crops.
  assert.ok(res2.farmSummary != null && res2.farmSummary.ready >= 1, 'farmSummary carries the Overworld ready count');

  // Natural growth (no phase shortcuts): a Duskbell that MATURES in a rollover's dayUpdate gets
  // its ripe-bud day and does NOT gamble on the same rollover; it gambles on the NEXT night.
  // And a Moon-Bloom that only matures overnight cannot retroactively light that rollover.
  const grid2 = buildHollowWorld().locations;
  const ow2 = grid2.get(OVERWORLD_KEY);
  for (const loc of grid2.values()) loc.season = 'fall';
  const farmer2 = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const session2 = new GameSession({
    ruleset: stardewDemoRuleset, locations: grid2, activeLocationKey: OVERWORLD_KEY, farmer: farmer2, rng: null,
  });
  session2.state.date = new WorldDate(1, 2, 1);
  session2.state.progression.day1IntroDone = true;
  session2.state.progression.beatIndex = 4;
  session2.state.daysPlayed = 2;
  session2.state.beacons = { homestead: false, woods: false, mine: false };
  const reg2 = session2.state.night.lightRegistry;
  const grow = (tx, ty, seed, phase) => {
    const d = ow2.setTerrainFeature(new HoeDirt(1, ow2), tx, ty);
    assert.equal(d.plant(seed), true);
    d.crop.currentPhase = phase;
    d.crop.dayOfCurrentPhase = 0;
    d.state = 1;
    return d;
  };
  const y2 = 34;
  // phase 1 + one watered night -> phase 2 = mature (readyToPick) after dayUpdate.
  const natDark = grow(44, y2, '970', 1);
  const natLit = grow(47, y2, '970', 1);
  placeLight(reg2, { locationKey: OVERWORLD_KEY, x: 47, y: y2 - 1, kind: 'torch', nightsLeft: 3 });
  // A mature Duskbell beside a Moon-Bloom that only matures in THIS rollover: it must wither.
  const moonVictim = grow(52, y2, '970', 2);
  const moonBloom = grow(54, y2, '964', 1);
  const r1 = session2.dispatch({ type: 'ADVANCE_DAY' }); // night 2 -> Day 3 morning
  assert.equal(natDark.crop.isMature, true, 'dark Duskbell matured naturally overnight');
  assert.equal(natDark.crop.gamble, undefined, 'a Duskbell that just matured does not gamble the same rollover');
  assert.equal(natLit.crop.isMature, true, 'lit Duskbell matured naturally overnight');
  assert.equal(natLit.crop.gamble, undefined, 'a Duskbell that just matured does not gamble the same rollover (lit)');
  assert.equal(moonBloom.crop.isMature, true, 'Moon-Bloom matured in the same rollover');
  assert.equal(moonVictim.crop.gamble, 'withered', 'a Moon-Bloom that matured overnight does not retroactively count as night light');
  assert.deepEqual(r1.duskGamble, { bloomed: 0, withered: 1 }, 'only the already-mature bud gambled');
  const r2 = session2.dispatch({ type: 'ADVANCE_DAY' }); // night 3 -> Day 4 morning
  assert.equal(natLit.crop.gamble, 'bloomed', 'the lit bud gambled on the next night and bloomed');
  assert.equal(natDark.crop.gamble, 'withered', 'the dark bud gambled on the next night and withered');
  assert.deepEqual(r2.duskGamble, { bloomed: 1, withered: 1 });
});

// Small helper so the e2e block can name the field rect after the earlier `field` const.
function L0() { return OVERWORLD_LANDMARKS.field; }

check('M19 serializer: crop.gamble rides conditionally (v8 unchanged, plain crops carry no key)', () => {
  const built = buildHollowWorld().locations.get(OVERWORLD_KEY);
  built.season = 'fall';
  const dirtA = built.setTerrainFeature(new HoeDirt(1, built), field.x0 + 1, field.y0 + 1);
  built.season = 'fall';
  assert.equal(dirtA.plant('970'), true);
  dirtA.crop.gamble = 'bloomed';
  const dirtB = built.setTerrainFeature(new HoeDirt(1, built), field.x0 + 2, field.y0 + 1);
  built.season = 'fall';
  assert.equal(dirtB.plant('970'), true);
  dirtB.crop.gamble = 'withered';
  const dirtPlain = built.setTerrainFeature(new HoeDirt(1, built), field.x0 + 3, field.y0 + 1);
  built.season = 'fall';
  assert.equal(dirtPlain.plant('951'), true);
  const session = new GameSession({
    ruleset: stardewDemoRuleset, locations: new Map([[OVERWORLD_KEY, built]]), activeLocationKey: OVERWORLD_KEY, rng: null,
  });
  const payload = session.exportSnapshot();
  assert.equal(payload.version, 8, 'save version stays 8');
  const specs = payload.locations.Overworld.terrainFeatures.filter((s) => s?.__type === 'dirt');
  const specA = specs.find((s) => s.tx === field.x0 + 1 && s.ty === field.y0 + 1);
  const specB = specs.find((s) => s.tx === field.x0 + 2 && s.ty === field.y0 + 1);
  const specP = specs.find((s) => s.tx === field.x0 + 3 && s.ty === field.y0 + 1);
  assert.equal(specA.crop.gamble, 'bloomed');
  assert.equal(specB.crop.gamble, 'withered');
  assert.equal('gamble' in specP.crop, false, 'ordinary crops carry no gamble key');
  // Round-trip.
  built.terrainFeatures.clear();
  session.importSnapshot(payload);
  assert.equal(built.getTerrainFeatureAt(field.x0 + 1, field.y0 + 1).crop.gamble, 'bloomed');
  assert.equal(built.getTerrainFeatureAt(field.x0 + 2, field.y0 + 1).crop.gamble, 'withered');
  assert.equal(built.getTerrainFeatureAt(field.x0 + 3, field.y0 + 1).crop.gamble, undefined);
});

check('M19 Scarecrow Mimic + crop wards: disguised stillness, lunge on approach or strike, revealed chase, warded crops protected', () => {
  const makeLoc = () => {
    const location = new GameLocation('Maps\\NightTest', 'NightTest');
    location.tileSize = 64;
    location.setMap({
      layerWidth: 30, layerHeight: 30, tileSize: 64,
      getTile() { return null; }, hasTileAt() { return false; }, getTileIndexAt() { return -1; },
    });
    return location;
  };
  const baseCtx = (registry, loc, extra = {}) => ({
    registry, locationKey: 'Overworld', minute: 1320, lantern: null, dark: true, indoor: false,
    location: loc, fogWall: false, ...extra,
  });
  // 1. Disguised outside lunge range: stays put, stays disguised, no events.
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 5, y: 5 }, tilePoint: { x: 5, y: 5 }, hidden: false };
    const mimic = new ScarecrowMimic();
    mimic.setTilePosition(10, 5);
    loc.addCharacter(mimic);
    mimic._refreshCache();
    const ev = tickMonsters([mimic], baseCtx(createLightRegistry(), loc), 1 / 60);
    assert.equal(ev.length, 0);
    assert.equal(mimic.disguised, true);
    assert.equal(mimic.position.x, 10 * 64, 'disguised mimic does not move');
    assert.equal(mimic.archetype, 'scarecrowMimic');
    assert.equal(mimic.lungeRangeTiles, 2.0);
    assert.equal(mimic.maxHealth, 28);
    assert.equal(mimic.dropTable[0].itemId, '(O)958');
    assert.equal(mimic.dropTable[0].max, 2);
  }
  // 2. Inside 2.0 tiles: drops disguise, lunges (one-shot event + trajectory), then chases.
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 7, y: 5 }, tilePoint: { x: 7, y: 5 }, hidden: false };
    const mimic = new ScarecrowMimic();
    mimic.setTilePosition(9, 5);
    loc.addCharacter(mimic);
    mimic._refreshCache();
    const ev = tickMonsters([mimic], baseCtx(createLightRegistry(), loc), 1 / 60);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].type, 'scarecrowWoke');
    assert.equal(mimic.disguised, false);
    assert.ok(mimic.position.x > 9 * 64 - 40, 'the lunge impulse moved it toward the farmer');
    const xAfterLunge = mimic.position.x;
    tickMonsters([mimic], baseCtx(createLightRegistry(), loc), 1 / 60);
    assert.ok(mimic.position.x < xAfterLunge, 'revealed mimic chases the farmer');
  }
  // 3. A struck-but-alive disguised mimic wakes even at range (health < maxHealth).
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 2, y: 5 }, tilePoint: { x: 2, y: 5 }, hidden: false };
    const mimic = new ScarecrowMimic();
    mimic.setTilePosition(12, 5);
    loc.addCharacter(mimic);
    mimic._refreshCache();
    mimic.health = 20;
    const ev = tickMonsters([mimic], baseCtx(createLightRegistry(), loc), 1 / 60);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].type, 'scarecrowWoke');
    assert.equal(mimic.disguised, false);
    // The lunge impulse is capped at lungeRangeTiles (2.0 tiles * 3.2 * 1.2 = 7.68 px/frame before
    // slipperiness damping) rather than scaling with the 10-tile wake distance.
    assert.ok(Math.abs(mimic.xVelocity) < 10, `ranged-hit lunge is capped (|vx|=${Math.abs(mimic.xVelocity)})`);
  }
  // 4. Wisp-Lure still ticks and lunges unchanged (regression).
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 6, y: 5 }, tilePoint: { x: 6, y: 5 }, hidden: false };
    const wisp = new WispLure();
    wisp.setTilePosition(8, 5);
    loc.addCharacter(wisp);
    wisp._refreshCache();
    const ev = tickMonsters([wisp], baseCtx(createLightRegistry(), loc), 1 / 60);
    assert.equal(ev[0].type, 'wispLunged');
  }
  // 5. Crop wards: a real scarecrow's ward hides crop tiles from the Crawler target scan and stops
  //    on-tile blight; without the ward the same crop is targeted and blighted.
  {
    const makeCropLoc = () => {
      const loc = makeLoc();
      const dirt = new HoeDirt(1, loc);
      loc.setTerminalDirt?.(dirt);
      const crop = { seedIndex: '951', dead: false, isMature: false, blightCount: 0, currentPhase: 1, dayOfCurrentPhase: 1, newDay() {}, kill() { this.dead = true; } };
      dirt.crop = crop;
      loc.setTerrainFeature(dirt, 9, 7);
      loc.player = { isFarmer: true, tile: { x: 2, y: 2 }, tilePoint: { x: 2, y: 2 }, hidden: false };
      return { loc, dirt };
    };
    const warded = makeCropLoc();
    const crawlerA = new BlightCrawler();
    crawlerA.setTilePosition(9, 9);
    warded.loc.addCharacter(crawlerA);
    crawlerA._refreshCache();
    tickMonsters([crawlerA], baseCtx(createLightRegistry(), warded.loc, { cropWards: [{ x: 7, y: 7, radius: 4.5 }] }), 1 / 60);
    assert.equal(crawlerA.ai.cropTiles.length, 0, 'a warded crop is not a Crawler target');
    // Standing on a warded crop does not blight it.
    const onWard = new BlightCrawler();
    onWard.setTilePosition(9, 7);
    warded.loc.addCharacter(onWard);
    onWard._refreshCache();
    const evWard = tickMonsters([onWard], baseCtx(createLightRegistry(), warded.loc, { cropWards: [{ x: 7, y: 7, radius: 4.5 }] }), 1 / 60);
    assert.equal(evWard.some((e) => e.type === 'cropBlighted'), false, 'warded crop resists on-tile blight');
    assert.equal(warded.dirt.crop.blightCount, 0);
    // Control: no ward → target scan sees the crop, and stepping onto it blights it.
    const open = makeCropLoc();
    const crawlerB = new BlightCrawler();
    crawlerB.setTilePosition(9, 9);
    open.loc.addCharacter(crawlerB);
    crawlerB._refreshCache();
    tickMonsters([crawlerB], baseCtx(createLightRegistry(), open.loc), 1 / 60);
    assert.equal(crawlerB.ai.cropTiles.length, 1, 'without a ward the crop is targeted');
    const onOpen = new BlightCrawler();
    onOpen.setTilePosition(9, 7);
    open.loc.addCharacter(onOpen);
    onOpen._refreshCache();
    const evOpen = tickMonsters([onOpen], baseCtx(createLightRegistry(), open.loc), 1 / 60);
    assert.equal(evOpen.some((e) => e.type === 'cropBlighted'), true, 'unwarded crop gets blighted');
    assert.equal(open.dirt.crop.blightCount, 1);
  }
});

check('M19 painters: disguised mimic draws the scarecrow with no bar/telegraph (red glint on tell), revealed mimic draws its bar; real prop + wisp gutter draw', () => {
  // No atlases: procedural branches.
  const mimic = new ScarecrowMimic();
  mimic.setTilePosition(4, 4);
  mimic._refreshCache();
  // Disguised, no tell: scarecrow colours only, no health bar and no telegraph red.
  {
    const { ctx, rects } = makePaintCtx();
    paintMonsterArt(ctx, mimic, null);
    assert.ok(rects.some((r) => r.style === '#b89b6a'), 'burlap sack head drew');
    assert.ok(rects.some((r) => r.style === '#6b5a45'), 'patched coat drew');
    assert.equal(rects.some((r) => r.style === '#ff4d3a'), false, 'no red glint without the tell');
    const bar = rects.some((r) => r.style === 'rgba(0,0,0,0.55)' && r.h === 3 && r.w === 16);
    assert.equal(bar, false, 'no health bar while disguised');
  }
  // Disguised with the tell: red eye-lights glint, still no bar. (Set fields on the instance so the
  // prototype `isMonster` / `position` getters stay intact.)
  {
    const { ctx, rects } = makePaintCtx();
    mimic.tellGlint = true;
    mimic.tellHeadShift = 1;
    paintMonsterArt(ctx, mimic, null);
    assert.ok(rects.some((r) => r.style === '#ff4d3a'), 'the tell glint drew red eyes');
    const bar = rects.some((r) => r.style === 'rgba(0,0,0,0.55)' && r.h === 3 && r.w === 16);
    assert.equal(bar, false, 'still no health bar while disguised');
    mimic.tellGlint = false;
    mimic.tellHeadShift = 0;
  }
  // Revealed: the straw-beast body plus the health bar and telegraph.
  {
    const { ctx, rects } = makePaintCtx();
    mimic.disguised = false;
    mimic.health = 14;
    mimic.threatTelegraph = 1;
    mimic.threatPulse = 0.8;
    paintMonsterArt(ctx, mimic, null);
    assert.ok(rects.some((r) => r.style === '#ff4d3a'), 'burning eyes drew');
    const bar = rects.some((r) => r.style === 'rgba(0,0,0,0.55)' && r.h === 3 && r.w === 16);
    assert.equal(bar, true, 'revealed mimic draws its health bar');
    assert.ok(rects.some((r) => r.style === 'rgba(255,110,70,0.88)'), 'revealed mimic telegraph drew');
  }
  // Real scarecrow prop: straw + hat colours draw.
  {
    const { ctx, rects } = makePaintCtx();
    paintProp(ctx, { kind: 'scarecrow', tx: 6, ty: 8, solid: true }, null);
    assert.ok(rects.some((r) => r.style === '#b89b6a'), 'prop sack head drew');
    assert.ok(rects.some((r) => r.style === '#d9b552'), 'prop straw drew');
  }
  // Wisp-Lure: disguised + wispTell draws the gutter overlay; without it, not.
  {
    const wisp = { isMonster: true, archetype: 'wispLure', disguised: true, health: 20, maxHealth: 20, position: { x: 128, y: 128 }, tileSize: 64 };
    const withTell = makePaintCtx();
    paintMonsterArt(withTell.ctx, { ...wisp, wispTell: true }, null);
    assert.ok(withTell.rects.some((r) => r.style === 'rgba(111,196,216,0.78)'), 'gutter ring drew');
    const noTell = makePaintCtx();
    paintMonsterArt(noTell.ctx, { ...wisp, wispTell: false }, null);
    assert.equal(noTell.rects.some((r) => r.style === 'rgba(111,196,216,0.78)'), false, 'no gutter ring without the tell');
  }
});

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
