/**
 * verify-milestone18.mjs — M18 "Light Network & Lantern Sight" checks (Q-196).
 *
 *   - Pure light-network geometry (js/lighting/lightNetwork.js): brazier pairing within 8 tiles,
 *     ember-line tiles / onEmberLine / emberLineBlocksStep, reflector beam tiles + coverage,
 *     facing helpers, networkBonusTier, material costs, raidApproachLanes.
 *   - LightRegistry: new placeable kinds (brazier, reflector + facing), ember-line hard tier in
 *     getSafetyState / getSafetyStateExcluding, reflector beam small tier, tickPlacedLights keeps
 *     network lights, serialize/import round-trip (torch/ward rows unchanged, reflector facing
 *     conditional), GameSession v8 save round-trip.
 *   - Monster AI + storms: Blight-Crawlers halt at an ember-line (normal + fog-wall chase), the
 *     Hollowed is blocked by the ember-line hard tier, the Wailer ignores it; stormLampRadiusScale
 *     sputters unlinked braziers and paired braziers resist.
 *   - Layers: LightNetworkLayer world-space brazier bowls / ember links / reflector wedges;
 *     LanternSightLayer night tile coverage, exact light rings, ember/beam lines, red raid lanes,
 *     CSS-pixel contract, inactive/sleeping/fade/title skips, reduced motion freeze.
 *   - PauseOverlay: optional Lantern Sight row (only when wired, fires the callback).
 *
 * Headless: no real DOM/engine/session; tiny fake DOM + recording canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  LIGHT_NETWORK, normalizeFacing, nextReflectorFacing, brazierLinks, brazierLinksDetailed,
  brazierLinkIds, onEmberLine, emberLineTiles, emberLineBlocksStep, reflectorBeamTiles,
  reflectorBeamSegment, reflectorCovers, networkBonusTier, missingNetworkMaterials,
  raidApproachLanes,
} from '../js/lighting/lightNetwork.js';
import {
  createLightRegistry, seedStaticLight, placeLight, removeLight, tickPlacedLights,
  serializePlacedLights, importPlacedLights, getSafetyState, getSafetyStateExcluding,
} from '../js/lighting/LightRegistry.js';
import { stormLampRadiusScale } from '../js/monsters/signatureNights.js';
import { coveredByRepelLight, litGrowthKeys } from '../js/crops/litGrowth.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { Hollowed } from '../js/characters/Hollowed.js';
import { Wailer } from '../js/characters/Wailer.js';
import { GameLocation } from '../js/locations/GameLocation.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { createLightNetworkLayer } from '../games/harvest-hollow/render/LightNetworkLayer.js';
import { createLanternSightLayer } from '../games/harvest-hollow/render/LanternSightLayer.js';
import { createPauseOverlay } from '../games/harvest-hollow/touch/PauseOverlay.js';
import { ART_TILE } from '../games/harvest-hollow/constants.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/** Recording 2D context for layer tests (tracks transform, arcs, fills/strokes with styles, rects, lines). */
function makeLayerCtx() {
  const calls = {
    setTransform: [], arcs: [], fillRects: [], fills: [], strokes: [], lines: [], gradients: 0, texts: [],
  };
  const gradient = () => ({ stops: [], addColorStop(o, c) { this.stops.push([o, c]); } });
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic',
    save() {}, restore() {}, setTransform(...a) { calls.setTransform.push(a); }, scale() {},
    beginPath() {}, closePath() {},
    moveTo(x, y) { calls.lines.push([x, y]); }, lineTo(x, y) { calls.lines.push([x, y]); },
    quadraticCurveTo() {}, arc(x, y, r) { calls.arcs.push([x, y, r]); },
    fill() { calls.fills.push(ctx.fillStyle); }, stroke() { calls.strokes.push(ctx.strokeStyle); },
    fillRect(x, y, w, h) {
      calls.fillRects.push({
        x, y, w, h,
        style: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'gradient',
        alpha: ctx.globalAlpha,
      });
    },
    strokeRect() {}, clearRect() {},
    fillText(text) { calls.texts.push(String(text)); },
    measureText(text) { return { width: String(text).length * 7 }; },
    createLinearGradient() { calls.gradients += 1; return gradient(); },
    createRadialGradient() { calls.gradients += 1; return gradient(); },
  };
  return { ctx, calls };
}

check('M18 pure light network: brazier pairing, ember-lines, reflector beams, facing, networkBonusTier, costs and raid lanes', () => {
  assert.equal(LIGHT_NETWORK.BRAZIER_RADIUS, 3.0);
  assert.equal(LIGHT_NETWORK.BRAZIER_TIER, 'small');
  assert.equal(LIGHT_NETWORK.BRAZIER_LINK_RANGE, 8);
  assert.equal(LIGHT_NETWORK.EMBER_LINE_TIER, 'hard');
  assert.equal(LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH, 10);
  assert.equal(LIGHT_NETWORK.REFLECTOR_BEAM_TIER, 'small');
  // Facing helpers.
  assert.equal(normalizeFacing(0), 0);
  assert.equal(normalizeFacing(3), 3);
  assert.equal(normalizeFacing(7), 2);
  assert.equal(normalizeFacing(-1), 2);
  assert.equal(normalizeFacing('1'), 2);
  assert.equal(nextReflectorFacing(0), 1);
  assert.equal(nextReflectorFacing(2), 3);
  assert.equal(nextReflectorFacing(3), 0);
  assert.equal(nextReflectorFacing(undefined), 3);

  // Brazier pairing: nearest within 8 tiles, ties by index, non-braziers ignored, >8 unlinked.
  const two = [{ id: 'a', kind: 'brazier', x: 5, y: 5 }, { id: 'b', kind: 'brazier', x: 13, y: 5 }];
  const links = brazierLinks(two);
  assert.deepEqual(links, [{ aIndex: 0, bIndex: 1, distance: 8 }], '8 tiles inclusive');
  assert.equal(brazierLinks([{ id: 'a', kind: 'brazier', x: 5, y: 5 }, { id: 'b', kind: 'brazier', x: 14, y: 5 }]).length, 0, '9 tiles unlinked');
  assert.equal(brazierLinks([{ id: 'a', kind: 'brazier', x: 5, y: 5 }, { id: 't', kind: 'torch', x: 6, y: 5 }]).length, 0, 'torches never link');
  assert.equal(brazierLinks([]).length, 0);
  // Three braziers: each pairs with its nearest (A-B and B-C chain → two links), no duplicates.
  const chain = [
    { id: 'a', kind: 'brazier', x: 0, y: 0 },
    { id: 'b', kind: 'brazier', x: 2, y: 0 },
    { id: 'c', kind: 'brazier', x: 4, y: 0 },
  ];
  assert.deepEqual(brazierLinks(chain).map((l) => [l.aIndex, l.bIndex]), [[0, 1], [1, 2]]);
  assert.deepEqual(brazierLinkIds(chain), ['a', 'b', 'c']);
  // Tie breaks to the lower index: two braziers at equal distance both pick index 0.
  const tie = [
    { id: 'a', kind: 'brazier', x: 0, y: 0 },
    { id: 'b', kind: 'brazier', x: 4, y: 0 },
    { id: 'c', kind: 'brazier', x: -4, y: 0 },
  ];
  assert.deepEqual(brazierLinks(tie).map((l) => [l.aIndex, l.bIndex]), [[0, 1], [0, 2]]);
  // Detailed links reference the actual light objects.
  const detailed = brazierLinksDetailed(two);
  assert.equal(detailed[0].a.id, 'a');
  assert.equal(detailed[0].b.id, 'b');

  // Ember-line tiles for a horizontal 8-tile span: every tile from 5..13 on y=5, nothing off-line.
  const lineTiles = emberLineTiles(two).map((t) => `${t.x},${t.y}`);
  for (let x = 5; x <= 13; x++) assert.ok(lineTiles.includes(`${x},5`), `tile ${x},5 on ember line`);
  assert.ok(lineTiles.includes('5,5') && lineTiles.includes('13,5'));
  assert.equal(lineTiles.includes('9,6'), false);
  assert.equal(lineTiles.includes('9,4'), false);
  assert.equal(onEmberLine(two, 9, 5), true);
  assert.equal(onEmberLine(two, 9, 6), false);
  assert.equal(onEmberLine([two[0]], 9, 5), false, 'one brazier alone has no line');
  assert.equal(onEmberLine(two, 14, 5), false, 'outside the segment');
  // Vertical + diagonal segments.
  const vert = [{ kind: 'brazier', x: 3, y: 2 }, { kind: 'brazier', x: 3, y: 9 }];
  assert.equal(onEmberLine(vert, 3, 5), true);
  assert.equal(onEmberLine(vert, 5, 5), false);
  const diag = [{ kind: 'brazier', x: 20, y: 20 }, { kind: 'brazier', x: 23, y: 22 }];
  assert.equal(onEmberLine(diag, 22, 21), true, 'diagonal tile centre within 0.75 of the segment');
  assert.equal(onEmberLine(diag, 22, 23), false);
  // Crawler step probe: dominant-axis next tile on the line blocks; ties go vertical.
  assert.equal(emberLineBlocksStep(two, 9, 4, 9, 8), true, 'vertical step onto (9,5)');
  assert.equal(emberLineBlocksStep(two, 8, 5, 12, 5), true, 'horizontal step onto (9,5)');
  assert.equal(emberLineBlocksStep(two, 8, 4, 12, 8), true, 'diagonal tie steps vertically first onto (8,5)');
  assert.equal(emberLineBlocksStep(two, 8, 4, 12, 4), false, 'horizontal step along y=4 stays off the line');
  assert.equal(emberLineBlocksStep(two, 9, 5, 9, 5), false, 'already on target does not block');

  // Reflector beams: 10 narrow tiles in front, never the post tile.
  const right = { id: 'r', kind: 'reflector', x: 10, y: 10, facing: 1 };
  const beamRight = reflectorBeamTiles(right);
  assert.equal(beamRight.length, 10);
  assert.deepEqual(beamRight[0], { x: 11, y: 10 });
  assert.deepEqual(beamRight[9], { x: 20, y: 10 });
  assert.equal(beamRight.some((t) => t.x === 10), false, 'post tile is not a beam tile');
  assert.deepEqual(reflectorBeamSegment(right), { x0: 10, y0: 10, x1: 20, y1: 10, dx: 1, dy: 0 });
  assert.equal(reflectorCovers(right, 15, 10), true);
  assert.equal(reflectorCovers(right, 20, 10), true);
  assert.equal(reflectorCovers(right, 21, 10), false, 'beyond 10 tiles');
  assert.equal(reflectorCovers(right, 9, 10), false, 'behind the post');
  assert.equal(reflectorCovers(right, 15, 11), false, 'off the narrow beam');
  assert.equal(reflectorCovers(right, 10, 10), false, 'post tile is core only');
  const up = reflectorBeamTiles({ x: 10, y: 10, facing: 0 });
  assert.deepEqual(up[0], { x: 10, y: 9 });
  assert.deepEqual(up[9], { x: 10, y: 0 });
  const left = reflectorBeamTiles({ x: 10, y: 10, facing: 3 });
  assert.deepEqual(left[9], { x: 0, y: 10 });
  const down = reflectorBeamTiles({ x: 10, y: 10, facing: 2 });
  assert.deepEqual(down[9], { x: 10, y: 20 });
  assert.deepEqual(reflectorBeamTiles(null), []);

  // networkBonusTier: ember lines (hard) beat beams (small); excluded lights drop out.
  assert.equal(networkBonusTier([...two, right], 9, 5), 'hard');
  assert.equal(networkBonusTier([...two, right], 15, 10), 'small');
  assert.equal(networkBonusTier([...two, right], 9, 6), 'none');
  assert.equal(networkBonusTier([two[0], right], 9, 5), 'none', 'single brazier no bonus');
  assert.equal(networkBonusTier([...two, right], 9, 5, 'a'), 'none', 'excluding one brazier drops the line');
  assert.equal(networkBonusTier(null, 9, 5), 'none');

  // Costs + missingNetworkMaterials.
  assert.deepEqual(LIGHT_NETWORK.COSTS.brazier, { '(O)390': 6, '(O)388': 1 });
  assert.deepEqual(LIGHT_NETWORK.COSTS.reflector, { '(O)390': 4, '(O)388': 1 });
  assert.deepEqual(missingNetworkMaterials('brazier', () => 99), []);
  assert.deepEqual(
    missingNetworkMaterials('brazier', (id) => (id === '(O)390' ? 2 : 0)),
    [{ itemId: '(O)390', need: 6, have: 2 }, { itemId: '(O)388', need: 1, have: 0 }],
  );
  assert.deepEqual(missingNetworkMaterials('reflector', (id) => (id === '(O)390' ? 4 : 1)), []);
  assert.equal(missingNetworkMaterials('torch', () => 99), null);

  // Raid approach lanes: 12 sectors from north clockwise, sampled at 10/15/20 tiles.
  const allOpen = raidApproachLanes({ origin: { x: 50, y: 50 }, isOpen: () => true, isOnMap: () => true });
  assert.equal(allOpen.length, 12);
  assert.equal(allOpen[0].sector, 0);
  assert.ok(Math.abs(allOpen[0].angle + Math.PI / 2) < 1e-9, 'sector 0 is north (-π/2)');
  assert.ok(Math.abs(allOpen[0].dirX) < 1e-9 && Math.abs(allOpen[0].dirY + 1) < 1e-9);
  assert.ok(allOpen[0].dirY < 0 && Math.abs(allOpen[3].dirX - 1) < 1e-9, 'sector 3 is east');
  assert.equal(allOpen[0].openCount, 3);
  assert.deepEqual(allOpen[0].samples.map((s) => s.r), [10, 15, 20]);
  assert.equal(allOpen[0].nearestRadius, 10);
  assert.equal(Math.round(allOpen[0].samples[0].x), 50, 'north sample x at 10 tiles');
  assert.equal(Math.round(allOpen[0].samples[0].y), 40);
  assert.equal(raidApproachLanes({ isOpen: () => false }).length, 0);
  // Lighting a sector's samples removes it; off-map samples don't open a lane.
  const onlyEast = raidApproachLanes({
    origin: { x: 50, y: 50 },
    isOnMap: (x, y) => x >= 50,
    isOpen: (x, y) => x > 55,
  });
  assert.ok(onlyEast.every((l) => l.dirX > 0));
  assert.ok(onlyEast.length >= 4);
  assert.equal(raidApproachLanes({ origin: { x: 50, y: 50 }, isOpen: () => true, isOnMap: () => false }).length, 0);
  // Custom sector count + radii.
  const four = raidApproachLanes({ sectorCount: 4, radii: [5], isOpen: () => true });
  assert.equal(four.length, 4);
  assert.equal(four[0].openCount, 1);
  assert.equal(four[0].nearestRadius, 5);

  // M18 review fix: the lit-field overnight growth check honours ember-lines + reflector beams
  // (coveredByRepelLight mirrors getSafetyState's networkBonusTier coverage).
  assert.equal(coveredByRepelLight(two, 9, 5), true, 'ember-line midpoint counts as lit for growth');
  assert.equal(coveredByRepelLight([right], 15, 10), true, 'reflector beam tile counts as lit for growth');
  assert.equal(coveredByRepelLight([right], 21, 10), false, 'past the beam is not lit');
  assert.equal(coveredByRepelLight([two[0]], 9, 5), false, 'one brazier has no line and midpoint is out of radius');
  const growingCrop = () => ({ dead: false, isMature: false, fullyGrown: false, data: { needsWatering: true }, newDay() {} });
  const features = new Map([
    ['9,5', { isHoeDirt: true, state: 1, tile: { x: 9, y: 5 }, crop: growingCrop() }], // ember line midpoint
    ['15,10', { isHoeDirt: true, state: 1, tile: { x: 15, y: 10 }, crop: growingCrop() }], // reflector beam step 5
    ['9,6', { isHoeDirt: true, state: 1, tile: { x: 9, y: 6 }, crop: growingCrop() }], // dark pocket
  ]);
  assert.deepEqual(litGrowthKeys(features, [...two, right]).sort(), ['15,10', '9,5'], 'beam + ember-line crops get the lit-field bonus day');
});

check('M18 LightRegistry + serializer: brazier/reflector kinds, ember-line hard tier, reflector beams, facing persistence, v8 unchanged', () => {
  const reg = createLightRegistry();
  // placeLight accepts the two new kinds and refuses unknown ones.
  const b1 = placeLight(reg, { locationKey: 'Overworld', x: 5, y: 5, kind: 'brazier' });
  const b2 = placeLight(reg, { locationKey: 'Overworld', x: 13, y: 5, kind: 'brazier' });
  const refl = placeLight(reg, { locationKey: 'Overworld', x: 10, y: 10, kind: 'reflector', facing: 1 });
  assert.equal(b1.kind, 'brazier');
  assert.equal(b1.tier, 'small');
  assert.equal(b1.radius, 3);
  assert.equal(b1.repels, true);
  assert.equal(b1.placed, true);
  assert.equal('facing' in b1, false);
  assert.equal(refl.kind, 'reflector');
  assert.equal(refl.radius, 1.75);
  assert.equal(refl.facing, 1);
  assert.equal(placeLight(reg, { locationKey: 'Overworld', x: 1, y: 1, kind: 'bonfire' }), null);
  assert.equal(placeLight(reg, { locationKey: 'Overworld', x: 10, y: 10, kind: 'reflector', facing: 3 }).facing, 1, 'idempotent by tile/kind; rotation mutates existing');
  // Invalid facing normalizes to down (2).
  const bad = placeLight(reg, { locationKey: 'Overworld', x: 30, y: 30, kind: 'reflector', facing: 9 });
  assert.equal(bad.facing, 2);

  // Safety: ember-line tiles are HARD between linked braziers (8 tiles inclusive).
  const night = { minute: 1320, dark: false, indoor: false };
  assert.equal(getSafetyState(reg, 'Overworld', 9, 5, night).tier, 'hard', 'ember-line midpoint is hard');
  assert.equal(getSafetyState(reg, 'Overworld', 6, 5, night).tier, 'hard', 'ember-line tile is hard');
  assert.equal(getSafetyState(reg, 'Overworld', 9, 6, night).tier, 'none', 'off the line is dark (4 tiles from each brazier)');
  assert.equal(getSafetyState(reg, 'Overworld', 5, 5, night).tier, 'hard', 'the brazier post tile is part of the ember-line (hard)');
  assert.equal(getSafetyState(reg, 'Overworld', 5, 2, night).tier, 'small', 'brazier core radius 3 just reaches (5,2)');
  assert.equal(getSafetyState(reg, 'Overworld', 5, 1, night).tier, 'none', 'outside brazier radius 3');
  assert.equal(getSafetyStateExcluding(reg, 'Overworld', 9, 5, night, b1.id).tier, 'none', 'excluding one brazier drops the ember line');
  assert.equal(getSafetyStateExcluding(reg, 'Overworld', 9, 5, night, b2.id).tier, 'none');
  assert.equal(getSafetyStateExcluding(reg, 'Overworld', 9, 5, night, refl.id).tier, 'hard', 'excluding the reflector keeps the line');
  // Unlinked braziers (>8 apart) have no line.
  const far = createLightRegistry();
  placeLight(far, { locationKey: 'Overworld', x: 40, y: 40, kind: 'brazier' });
  placeLight(far, { locationKey: 'Overworld', x: 49, y: 40, kind: 'brazier' });
  assert.equal(getSafetyState(far, 'Overworld', 44, 40, night).tier, 'none', '9-tile gap = no ember line');
  // Reflector beams: small tier along 1..10 tiles, nothing behind/off-axis/at 11.
  assert.equal(getSafetyState(reg, 'Overworld', 11, 10, night).tier, 'small', 'beam step 1');
  assert.equal(getSafetyState(reg, 'Overworld', 20, 10, night).tier, 'small', 'beam step 10');
  assert.equal(getSafetyState(reg, 'Overworld', 21, 10, night).tier, 'none', 'beam stops at 10');
  assert.equal(getSafetyState(reg, 'Overworld', 8, 10, night).tier, 'none', 'behind the post is dark (outside its core)');
  assert.equal(getSafetyState(reg, 'Overworld', 15, 11, night).tier, 'none', 'off the narrow beam');
  assert.equal(getSafetyState(reg, 'Overworld', 10, 10, night).tier, 'small', 'reflector post core');
  assert.equal(getSafetyState(reg, 'Overworld', 9, 10, night).tier, 'small', 'reflector core radius 1.75');
  assert.equal(getSafetyState(reg, 'Overworld', 12, 10, night).tier, 'small', 'beam step 2');
  // Safety at day is still safe with no lights.
  assert.equal(getSafetyState(createLightRegistry(), 'Overworld', 0, 0, { minute: 600 }).safe, true);
  assert.equal(getSafetyState(far, 'Overworld', 44, 40, { minute: 1320 }).safe, false);
  // tickPlacedLights burns only torches; brazier/reflector are permanent.
  const t = placeLight(reg, { locationKey: 'Overworld', x: 50, y: 50, kind: 'torch', nightsLeft: 1 });
  assert.ok(t != null);
  assert.equal(tickPlacedLights(reg), 1);
  assert.equal(reg.lights.includes(t), false, 'torch burned out');
  assert.ok(reg.lights.includes(b1) && reg.lights.includes(b2) && reg.lights.includes(refl), 'network lights survive the day tick');
  // Serialized rows: torch/ward rows unchanged; brazier no facing/nights; reflector carries facing.
  const rows = serializePlacedLights(reg);
  const rowB = rows.find((r) => r.kind === 'brazier');
  assert.deepEqual(Object.keys(rowB).sort(), ['kind', 'locationKey', 'x', 'y']);
  const rowR = rows.find((r) => r.kind === 'reflector' && r.x === 10);
  assert.deepEqual(rowR, { locationKey: 'Overworld', x: 10, y: 10, kind: 'reflector', facing: 1 });
  // Import round-trip into a fresh registry.
  const reg2 = createLightRegistry();
  assert.equal(importPlacedLights(reg2, rows), rows.length);
  const refl2 = reg2.lights.find((l) => l.kind === 'reflector' && l.x === 10);
  assert.equal(refl2.facing, 1);
  assert.equal(getSafetyState(reg2, 'Overworld', 9, 5, night).tier, 'hard');
  assert.equal(getSafetyState(reg2, 'Overworld', 15, 10, night).tier, 'small');
  // GameSession serializer v8 round-trip with a reflector + brazier placed.
  const a = new GameSession({ ruleset: stardewDemoRuleset });
  placeLight(a.state.night.lightRegistry, { locationKey: 'Overworld', x: 80, y: 87, kind: 'reflector', facing: 3 });
  placeLight(a.state.night.lightRegistry, { locationKey: 'Overworld', x: 81, y: 87, kind: 'brazier' });
  const snap = a.exportSnapshot();
  assert.equal(snap.version, 8, 'save schema stays v8');
  const placedRows = snap.state.night.placedLights;
  assert.equal(placedRows.find((r) => r.kind === 'reflector').facing, 3);
  assert.equal('facing' in placedRows.find((r) => r.kind === 'brazier'), false);
  const b = new GameSession({ ruleset: stardewDemoRuleset });
  b.importSnapshot(snap);
  const loadedRows = serializePlacedLights(b.state.night.lightRegistry);
  assert.equal(loadedRows.find((r) => r.kind === 'reflector').facing, 3);
  assert.equal(loadedRows.some((r) => r.kind === 'brazier'), true);
});

check('M18 AI + storms: ember-lines halt Blight-Crawlers (incl. fog-wall chase), block the Hollowed, not the Wailer; braziers sputter unless paired', () => {
  const makeLoc = () => {
    const location = new GameLocation('Maps\\NightTest', 'NightTest');
    location.tileSize = 64;
    location.setMap({
      layerWidth: 30, layerHeight: 30, tileSize: 64,
      getTile() { return null; }, hasTileAt() { return false; }, getTileIndexAt() { return -1; },
    });
    return location;
  };
  const baseCtx = (registry, loc) => ({
    registry, locationKey: 'Overworld', minute: 1320, lantern: null, dark: true, indoor: false,
    location: loc, fogWall: false,
  });
  // 1. Normal Crawler heading right for a lone torch is halted at the vertical ember-line x=10.
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 5, y: 5 }, tilePoint: { x: 5, y: 5 }, hidden: false };
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 13, y: 5, kind: 'torch', nightsLeft: 2 });
    placeLight(registry, { locationKey: 'Overworld', x: 10, y: 2, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 10, y: 8, kind: 'brazier' });
    const walled = new BlightCrawler();
    walled.setTilePosition(9, 5);
    loc.addCharacter(walled);
    walled._refreshCache();
    tickMonsters([walled], baseCtx(registry, loc), 1 / 60);
    assert.equal(walled.position.x, 9 * 64, 'Crawler halts before the ember-line');
    assert.equal(walled.ai.torchTarget != null, true, 'it still sees the lone torch beyond the line');
    // Control: without the braziers the same Crawler steps right.
    const openReg = createLightRegistry();
    placeLight(openReg, { locationKey: 'Overworld', x: 13, y: 5, kind: 'torch', nightsLeft: 2 });
    const crawler = new BlightCrawler();
    crawler.setTilePosition(9, 5);
    loc.addCharacter(crawler);
    crawler._refreshCache();
    tickMonsters([crawler], baseCtx(openReg, loc), 1 / 60);
    assert.ok(crawler.position.x > 9 * 64, 'without a line the Crawler advances');
    // Fallback player-chase path (no torch/crop target) is halted by the ember-line too.
    const fallbackLoc = makeLoc();
    fallbackLoc.player = { isFarmer: true, tile: { x: 7, y: 5 }, tilePoint: { x: 7, y: 5 }, hidden: false };
    const fallbackReg = createLightRegistry();
    placeLight(fallbackReg, { locationKey: 'Overworld', x: 8, y: 2, kind: 'brazier' });
    placeLight(fallbackReg, { locationKey: 'Overworld', x: 8, y: 8, kind: 'brazier' });
    const chaser = new BlightCrawler();
    chaser.setTilePosition(9, 5);
    fallbackLoc.addCharacter(chaser);
    chaser._refreshCache();
    tickMonsters([chaser], baseCtx(fallbackReg, fallbackLoc), 1 / 60);
    assert.equal(chaser.position.x, 9 * 64, 'fallback player-chase Crawler halts at the ember-line');
  }
  // 2. Fog-wall lantern chase is halted by a line at x=8 between crawler (9,5) and farmer (7,5).
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 7, y: 5 }, tilePoint: { x: 7, y: 5 }, hidden: false };
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 2, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 8, kind: 'brazier' });
    const fog = new BlightCrawler();
    fog.setTilePosition(9, 5);
    loc.addCharacter(fog);
    fog._refreshCache();
    const fogCtx = { ...baseCtx(registry, loc), fogWall: true, lantern: { x: 7, y: 5, radius: 3, tier: 'soft', repels: true } };
    tickMonsters([fog], fogCtx, 1 / 60);
    assert.equal(fog.position.x, 9 * 64, 'fog-wall lantern chaser halts at the ember-line');
  }
  // 3. Hollowed: hard tier on the ember-line blocks its step (standoff event, no movement).
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 5, y: 5 }, tilePoint: { x: 5, y: 5 }, hidden: false };
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 2, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 8, kind: 'brazier' });
    const hollowed = new Hollowed();
    hollowed.setTilePosition(9, 5);
    loc.addCharacter(hollowed);
    hollowed._refreshCache();
    const events = tickMonsters([hollowed], baseCtx(registry, loc), 1 / 60);
    assert.equal(hollowed.position.x, 9 * 64, 'Hollowed cannot step onto the ember-line');
    assert.equal(events.some((e) => e.type === 'standoff'), true, 'standoff fires at the barrier');
  }
  // 4. Wailer: ember-lines are only hard tier, and the Wailer respects absolute light only.
  {
    const loc = makeLoc();
    loc.player = { isFarmer: true, tile: { x: 20, y: 5 }, tilePoint: { x: 20, y: 5 }, hidden: false };
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 10, y: 2, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 10, y: 8, kind: 'brazier' });
    const wailer = new Wailer();
    wailer.setTilePosition(9, 5);
    loc.addCharacter(wailer);
    wailer._refreshCache();
    tickMonsters([wailer], baseCtx(registry, loc), 1 / 60);
    assert.ok(wailer.position.x > 9 * 64, 'the Wailer walks straight through the ember-line');
  }
  // 5. Storm sputter: unlinked brazier sputters like a streetlamp; a linked brazier resists (1).
  let sawDip = false;
  let sawFull = false;
  for (let d = 0; d < 20; d += 0.05) {
    const unlinked = stormLampRadiusScale({ kind: 'brazier', x: 50, drift: d, emberLinked: false });
    const street = stormLampRadiusScale({ kind: 'streetlamp', x: 50, drift: d });
    assert.equal(unlinked, street, 'unlinked brazier matches the streetlamp sputter curve');
    if (unlinked === 0.42) sawDip = true;
    if (unlinked === 1) sawFull = true;
    assert.equal(stormLampRadiusScale({ kind: 'brazier', x: 50, drift: d, emberLinked: true }), 1, 'paired brazier resists the storm sputter');
  }
  assert.equal(sawDip && sawFull, true, 'unlinked brazier both dips and holds across the drift cycle');
  assert.equal(stormLampRadiusScale({ kind: 'reflector', x: 50, drift: 1, emberLinked: false }), 1);
  assert.equal(stormLampRadiusScale({ kind: 'torch', x: 50, drift: 1 }), 1);
});

check('M18 layers: LightNetworkLayer world art (ember links, beams, bowls/posts) and LanternSightLayer planning overlay', () => {
  const loc = { isOutdoors: true, tileSize: 64, width: 120, height: 96, terrainFeatures: new Map() };
  const camera = { worldToLogical: (x, y) => ({ x: x / 4, y: y / 4 }) }; // 64px tile -> 16 logical (ART_TILE)
  // LightNetworkLayer: logical world layer, order 11.
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 10, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 14, y: 10, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 9, y: 13, kind: 'reflector', facing: 1 });
    const session = { activeLocationKey: 'Overworld', activeLocation: loc, state: { night: { lightRegistry: registry } } };
    const state = { screen: 'playing', drift: 2 };
    const layer = createLightNetworkLayer({ session, camera, state, reducedMotion: () => false });
    assert.equal(layer.id, 'lightNetwork');
    assert.equal(layer.target, 'world');
    assert.equal(layer.order, 11);
    const { ctx, calls } = makeLayerCtx();
    layer.draw(ctx);
    assert.ok(calls.fills.some((s) => typeof s === 'string' && s.startsWith('rgba(255,224,138')), 'reflector beam wedge fill');
    assert.ok(calls.strokes.some((s) => typeof s === 'string' && s.startsWith('rgba(255,150,70')), 'ember link glow stroke');
    assert.ok(calls.strokes.some((s) => typeof s === 'string' && s.startsWith('rgba(255,196,110')), 'ember link core stroke');
    assert.ok(calls.strokes.some((s) => typeof s === 'string' && s.startsWith('rgba(255,232,160')), 'beam core stroke');
    assert.ok(calls.arcs.some(([, , r]) => Math.abs(r - 0.16 * ART_TILE) < 1e-6), 'brazier ember core circle');
    // Beam segment endpoint: reflector at (9,13) facing right → end at (19,13) → logical (19.5*16, 13.5*16) = (312, 216).
    assert.ok(calls.lines.some(([x, y]) => Math.abs(x - (9.5 * ART_TILE + 10 * ART_TILE)) < 1e-6 && Math.abs(y - 13.5 * ART_TILE) < 1e-6), 'beam reaches the 10th tile centre');
    // Off the playing screen draws nothing.
    state.screen = 'title';
    const off = makeLayerCtx();
    layer.draw(off.ctx);
    assert.equal(off.calls.fills.length, 0);
  }
  // LanternSightLayer: CSS-pixel UI layer, order 26.
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'Overworld', x: 12, y: 10, kind: 'torch', nightsLeft: 2 });
    placeLight(registry, { locationKey: 'Overworld', x: 8, y: 10, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 14, y: 10, kind: 'brazier' });
    placeLight(registry, { locationKey: 'Overworld', x: 9, y: 13, kind: 'reflector', facing: 1 });
    const session = {
      activeLocationKey: 'Overworld', activeLocation: loc,
      state: { night: { lightRegistry: registry, lantern: { fuel: 80, isOn: true } } },
    };
    const player = { tilePoint: { x: 10, y: 10 } };
    const state = { lanternSight: true, screen: 'playing', sleeping: false, fade: 0, drift: 0 };
    const layer = createLanternSightLayer({
      session, world: loc, state, camera, player, isDarkLocation: () => false, reducedMotion: () => false,
    });
    assert.equal(layer.id, 'lanternSight');
    assert.equal(layer.target, 'ui');
    assert.equal(layer.order, 26);
    const view = { scale: 1.5, dpr: 2, cssWidth: 430, cssHeight: 932 };
    const { ctx, calls } = makeLayerCtx();
    layer.draw(ctx, { view });
    assert.deepEqual(calls.setTransform[0], [2, 0, 0, 2, 0, 0], 'native UI dpr transform');
    assert.ok(calls.fillRects.length > 60, `tile coverage + scrim painted (${calls.fillRects.length})`);
    assert.ok(calls.fillRects.some((r) => r.style === LIGHT_NETWORK.SIGHT_COLORS.dark), 'dark pocket tiles tinted red');
    assert.ok(calls.fillRects.some((r) => r.style === LIGHT_NETWORK.SIGHT_COLORS.hard), 'ember-line tiles tinted hard green');
    assert.ok(calls.arcs.some(([, , r]) => Math.abs(r - 3 * ART_TILE * 1.5) < 1e-6), 'torch radius ring = 3 tiles in CSS px');
    assert.ok(calls.arcs.some(([, , r]) => Math.abs(r - LIGHT_NETWORK.REFLECTOR_RADIUS * ART_TILE * 1.5) < 1e-6), 'reflector core ring');
    assert.ok(calls.strokes.some((s) => typeof s === 'string' && s.startsWith('rgba(255,224,138')), 'reflector beam line');
    assert.ok(calls.strokes.some((s) => typeof s === 'string' && s.startsWith('rgba(255,154,77')), 'ember link line');
    assert.ok(calls.fills.some((s) => typeof s === 'string' && s.startsWith('rgba(255,90,74')), 'red raid approach lane arrow');
    // Inactive states skip before beginHud.
    for (const patch of [{ lanternSight: false }, { screen: 'title' }, { sleeping: true }, { fade: 0.5 }]) {
      Object.assign(state, { lanternSight: true, screen: 'playing', sleeping: false, fade: 0, drift: 0 }, patch);
      const off = makeLayerCtx();
      layer.draw(off.ctx, { view });
      assert.equal(off.calls.setTransform.length, 0, `skips when ${JSON.stringify(patch)}`);
    }
    // Reduced motion freezes the pulse; normal mode reacts to drift.
    Object.assign(state, { lanternSight: true, screen: 'playing', sleeping: false, fade: 0 });
    const frozen = createLanternSightLayer({
      session, world: loc, state, camera, player, isDarkLocation: () => false, reducedMotion: () => true,
    });
    state.drift = 0;
    const f1 = makeLayerCtx(); frozen.draw(f1.ctx, { view });
    state.drift = 0.5;
    const f2 = makeLayerCtx(); frozen.draw(f2.ctx, { view });
    assert.deepEqual(f1.calls.fills, f2.calls.fills, 'reduced motion freezes lane/ember pulse fills');
    assert.deepEqual(f1.calls.strokes, f2.calls.strokes);
    const live = createLanternSightLayer({
      session, world: loc, state, camera, player, isDarkLocation: () => false, reducedMotion: () => false,
    });
    state.drift = 0;
    const l1 = makeLayerCtx(); live.draw(l1.ctx, { view });
    state.drift = 0.5;
    const l2 = makeLayerCtx(); live.draw(l2.ctx, { view });
    assert.notDeepEqual(l1.calls.fills, l2.calls.fills, 'normal mode pulses with drift');
    // No night registry: safe no-op.
    const bare = createLanternSightLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc, state: {} },
      world: loc, state, camera, player, isDarkLocation: () => false,
    });
    const none = makeLayerCtx();
    bare.draw(none.ctx, { view });
    assert.equal(none.calls.setTransform.length, 0);

    // M18 review fixes: a viewport camera with logicalToWorld uses viewport-derived tile bounds.
    const vpCamera = { worldToLogical: camera.worldToLogical, logicalToWorld: (lx, ly) => ({ x: lx * 4, y: ly * 4 }) };
    Object.assign(state, { lanternSight: true, screen: 'playing', sleeping: false, fade: 0, drift: 0 });
    const vpLayer = createLanternSightLayer({
      session, world: loc, state, camera: vpCamera, player, isDarkLocation: () => false,
    });
    const vp = makeLayerCtx();
    vpLayer.draw(vp.ctx, { view });
    assert.ok(vp.calls.fillRects.length > 60, `viewport-derived coverage painted (${vp.calls.fillRects.length})`);
    assert.ok(vp.calls.fillRects.some((r) => r.style === LIGHT_NETWORK.SIGHT_COLORS.dark));
    // Sheltered non-dark interior (isOutdoors:false, dark:false): safe tiles stay untinted (only scrim).
    const makeInterior = (key, dark) => {
      const room = { isOutdoors: false, tileSize: 64, width: 30, height: 30, terrainFeatures: new Map() };
      const roomSession = {
        activeLocationKey: key, activeLocation: room,
        state: { night: { lightRegistry: createLightRegistry(), lantern: null } },
      };
      const layer = createLanternSightLayer({
        session: roomSession, world: room, state, camera, player, isDarkLocation: () => dark,
      });
      const rec = makeLayerCtx();
      layer.draw(rec.ctx, { view });
      return rec.calls;
    };
    const indoor = makeInterior('Diner', false);
    assert.equal(indoor.fillRects.length, 1, 'sheltered interior paints only the scrim (no red dark pockets)');
    assert.equal(indoor.fillRects[0].style, 'rgba(4,8,14,0.26)');
    const mine = makeInterior('Mine', true);
    assert.ok(mine.fillRects.length > 20, 'dark Mine paints coverage tiles');
    assert.ok(mine.fillRects.some((r) => r.style === LIGHT_NETWORK.SIGHT_COLORS.dark), 'dark Mine unlit tiles are dark pockets');
    // Empty lit lantern (fuel 0 -> repels false): no protection ring/disc, tiles stay dark pockets.
    const emptyLanternSession = {
      activeLocationKey: 'Overworld', activeLocation: loc,
      state: { night: { lightRegistry: createLightRegistry(), lantern: { fuel: 0, isOn: true } } },
    };
    const emptyLayer = createLanternSightLayer({
      session: emptyLanternSession, world: loc, state, camera, player, isDarkLocation: () => false,
    });
    const emptyRec = makeLayerCtx();
    emptyLayer.draw(emptyRec.ctx, { view });
    assert.equal(emptyRec.calls.arcs.length, 0, 'empty non-repel lantern draws no radius ring');
    assert.ok(emptyRec.calls.fillRects.some((r) => r.style === LIGHT_NETWORK.SIGHT_COLORS.dark), 'empty lantern tiles read as dark pockets');
  }
});

// Minimal DOM stub for the PauseOverlay row test.
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.type = '';
    this.style = {};
    this.children = [];
    this.attrs = {};
    this._listeners = {};
    this._text = '';
    this.parent = null;
    this.disabled = false;
  }
  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); if (this._text === '') this.children.length = 0; }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  remove() {
    if (this.parent == null) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
  }
  fire(type, event = {}) {
    const ev = { target: this, stopPropagation() {}, preventDefault() {}, ...event };
    for (const fn of this._listeners[type] ?? []) fn(ev);
  }
  find(predicate) {
    if (predicate(this)) return this;
    for (const c of this.children) { const hit = c.find(predicate); if (hit) return hit; }
    return null;
  }
  findAll(predicate, out = []) {
    if (predicate(this)) out.push(this);
    for (const c of this.children) c.findAll(predicate, out);
    return out;
  }
}

check('M18 PauseOverlay: optional Lantern Sight row renders only when wired and runs the callback', () => {
  assert.equal(createPauseOverlay({ engine: {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  try {
    const engine = { pause() {}, resume() {}, input: { addKeyListener() { return () => {}; } } };
    let sightCalls = 0;
    const wired = createPauseOverlay({
      engine, onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {},
      onLanternSight: () => { sightCalls += 1; },
    });
    const row = wired.root.find((el) => el.tagName === 'BUTTON' && el.textContent === 'Lantern Sight');
    assert.ok(row != null, 'Lantern Sight row rendered when wired');
    assert.equal(row.style.minHeight, '44px', 'row is a 44px touch target');
    row.fire('click');
    assert.equal(sightCalls, 1, 'click runs onLanternSight');
    wired.destroy();
    // Dynamic label: refreshes on every open (Lantern Sight: off -> on).
    let sightOn = false;
    const labeled = createPauseOverlay({
      engine, onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {},
      onLanternSight() {},
      lanternSightLabel: () => (sightOn ? 'Lantern Sight: on' : 'Lantern Sight: off'),
    });
    labeled.open();
    const lrow = labeled.root.find((el) => el.tagName === 'BUTTON' && /^Lantern Sight:/.test(el.textContent));
    assert.ok(lrow != null && lrow.textContent === 'Lantern Sight: off', 'label shows off at first open');
    labeled.close();
    sightOn = true;
    labeled.open();
    assert.equal(lrow.textContent, 'Lantern Sight: on', 'label refreshes on the next open');
    labeled.close();
    labeled.destroy();
    const plain = createPauseOverlay({ engine, onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {} });
    const hasRow = plain.root.findAll((el) => el.tagName === 'BUTTON').some((b) => b.textContent === 'Lantern Sight');
    assert.equal(hasRow, false, 'no Lantern Sight row when callback omitted');
    plain.destroy();
    assert.equal(body.children.length, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
