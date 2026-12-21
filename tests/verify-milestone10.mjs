/**
 * verify-milestone10.mjs — M10 "Nightfield" checks: the farm matters after dark.
 *
 *   - Light crops (js/crops/cropLights.js): mature Moon-Bloom emits a soft night-only glow, mature
 *     Wick-Reed a hard daylight-and-night ward; ids/tiers/radii pinned, dead/immature/other crops
 *     answer null, deterministic sorted output.
 *   - LightRegistry: optional `lightCtx.extraLights` joins `getSafetyState` / `...Excluding`
 *     alongside the lantern; soft vs hard tiers, coverage radius, exclusion and persistence purity.
 *   - Lit-field growth: a mature Wick-Reed counts as a stationary repel light for `litGrowthKeys`
 *     (growing neighbour gets the bonus day), while the Moon-Bloom's night-only glow does not.
 *   - Fog Nights (nightSpawnPlan.js): `fogNightAt` fires every third night from Night 3, only once
 *     the Day-1 onboarding closed and while Beacon #3 is unlit.
 *   - NightFogLayer: the optional `fogBoost` read thickens the fog banks on Fog Nights.
 *
 * Headless and pure: no DOM, no engine, no session.
 */

import assert from 'node:assert/strict';
import {
  CROP_LIGHT_SPECS, cropLightFor, cropLightsFor,
} from '../js/crops/cropLights.js';
import { getSafetyState, getSafetyStateExcluding, createLightRegistry } from '../js/lighting/LightRegistry.js';
import { litGrowthKeys, applyLitGrowth } from '../js/crops/litGrowth.js';
import { DIRT_STATE, HoeDirt } from '../js/terrain/HoeDirt.js';
import { FOG_NIGHT_EVERY, fogNightAt } from '../js/monsters/nightSpawnPlan.js';
import { createNightFogLayer } from '../games/harvest-hollow/render/NightFogLayer.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { tileKey } from '../js/constants.js';
import { SEED_FOR_TOOL } from '../games/harvest-hollow/constants.js';
import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../js/world/overworld.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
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

/** A HoeDirt-shaped probe with one crop (the nominal tag is all cropLights/litGrowth read). */
function dirt(seedIndex, x, y, { mature = true, dead = false, watered = true } = {}) {
  return {
    isHoeDirt: true,
    tile: { x, y },
    state: watered ? DIRT_STATE.WATERED : 0,
    crop: { seedIndex, isMature: mature, dead },
  };
}

check('M10 cropLights: mature Moon-Bloom glows only at night (soft, r2.5); mature Wick-Reed wards day and night (hard, r2.5)', () => {
  const moon = dirt('964', 10, 8);
  const wick = dirt('966', 12, 8);
  assert.deepEqual(CROP_LIGHT_SPECS.moonBloom, { seedIndex: '964', kind: 'moonBloom', radius: 2.5, tier: 'soft', nightOnly: true });
  assert.deepEqual(CROP_LIGHT_SPECS.wickReed, { seedIndex: '966', kind: 'wickReed', radius: 2.5, tier: 'hard', nightOnly: false });
  // Moon-Bloom is closed by day and only lights the night.
  assert.equal(cropLightFor(moon, { isNight: false }), null, 'Moon-Bloom emits no light before nightfall');
  assert.deepEqual(cropLightFor(moon, { isNight: true }), {
    id: 'crop|moonBloom|10,8', kind: 'moonBloom', x: 10, y: 8, radius: 2.5, tier: 'soft', repels: true, cropLight: true,
  });
  // Wick-Reed burns all day and night.
  for (const isNight of [false, true]) {
    assert.deepEqual(cropLightFor(wick, { isNight }), {
      id: 'crop|wickReed|12,8', kind: 'wickReed', x: 12, y: 8, radius: 2.5, tier: 'hard', repels: true, cropLight: true,
    }, `Wick-Reed burns at isNight=${isNight}`);
  }
  // Non-light crops, immature plants, dead plants and non-dirt features emit nothing.
  assert.equal(cropLightFor(dirt('951', 1, 1), { isNight: true }), null, 'turnip is not a light crop');
  assert.equal(cropLightFor(dirt('964', 1, 1, { mature: false }), { isNight: true }), null, 'immature Moon-Bloom does not glow');
  assert.equal(cropLightFor(dirt('966', 1, 1, { mature: false }), { isNight: true }), null, 'immature Wick-Reed does not ward');
  assert.equal(cropLightFor(dirt('966', 1, 1, { dead: true }), { isNight: true }), null, 'dead Wick-Reed does not ward');
  assert.equal(cropLightFor({ tile: { x: 0, y: 0 }, crop: { seedIndex: '966', isMature: true } }, { isNight: true }), null, 'non-HoeDirt is ignored');
  assert.equal(cropLightFor(null, { isNight: true }), null);
  assert.equal(cropLightFor({ isHoeDirt: true, crop: null, tile: { x: 0, y: 0 } }, { isNight: true }), null);
});

check('M10 cropLightsFor: deterministic sorted lights for a terrain-feature map (and empty/null-safe)', () => {
  const terrain = new Map([
    ['5,9', dirt('966', 5, 9)],
    ['2,3', dirt('964', 2, 3)],
    ['4,3', dirt('964', 4, 3, { mature: false })],
    ['7,1', dirt('951', 7, 1)],
    ['1,3', dirt('966', 1, 3, { dead: true })],
  ]);
  assert.deepEqual(
    cropLightsFor(terrain, { isNight: true }).map((l) => l.id),
    ['crop|moonBloom|2,3', 'crop|wickReed|5,9'],
    'sorted by y then x; immature Moon-Bloom, food crop and dead Wick-Reed excluded',
  );
  assert.deepEqual(
    cropLightsFor(terrain, { isNight: false }).map((l) => l.id),
    ['crop|wickReed|5,9'],
    'daytime: only the Wick-Reed ward',
  );
  assert.deepEqual(cropLightsFor(null, { isNight: true }), []);
  assert.deepEqual(cropLightsFor(new Map(), { isNight: true }), []);
});

check('M10 LightRegistry extraLights: crop lights join safety coverage, overlapping tier precedence is strongest-first, exclude falls back', () => {
  const registry = createLightRegistry();
  const moonLight = cropLightFor(dirt('964', 10, 10), { isNight: true });
  const wickLight = cropLightFor(dirt('966', 4, 4), { isNight: false });
  const nightCtx = { minute: 1300, extraLights: [moonLight, wickLight] };
  // Moon-Bloom: soft cover makes the tile SAFE at night, and covers only within radius 2.5.
  assert.deepEqual(getSafetyState(registry, 'Overworld', 10, 10, nightCtx), { safe: true, tier: 'soft' });
  assert.deepEqual(getSafetyState(registry, 'Overworld', 12, 11, nightCtx), { safe: true, tier: 'soft' }, 'distance 2.24 <= 2.5');
  assert.deepEqual(getSafetyState(registry, 'Overworld', 13, 10, nightCtx), { safe: false, tier: 'none' }, 'distance 3 > 2.5');
  // Wick-Reed: hard cover.
  assert.deepEqual(getSafetyState(registry, 'Overworld', 4, 4, nightCtx), { safe: true, tier: 'hard' });
  // Overlapping lights: soft Moon-Bloom + small torch + null entries -> small wins, exclude falls back to soft.
  const torch = { id: 'test|torch|10,10', kind: 'torch', x: 10, y: 10, radius: 3, tier: 'small', repels: true };
  const overlapCtx = { minute: 1300, extraLights: [moonLight, torch, null, undefined] };
  assert.deepEqual(getSafetyState(registry, 'Overworld', 10, 10, overlapCtx), { safe: true, tier: 'small' }, 'small outranks soft; null entries skipped');
  assert.deepEqual(
    getSafetyStateExcluding(registry, 'Overworld', 10, 10, overlapCtx, torch.id),
    { safe: true, tier: 'soft' },
    'excluding the torch falls back to the next-strongest covering light (Moon-Bloom soft)',
  );
  assert.deepEqual(
    getSafetyStateExcluding(registry, 'Overworld', 10, 10, overlapCtx, moonLight.id),
    { safe: true, tier: 'small' },
    'excluding the Moon-Bloom leaves the torch small cover',
  );
  // Hard Wick-Reed outranks a small torch overlapping the same tile; excluding the reed falls to small.
  const wickTorch = { ...torch, id: 'test|torch|4,4', x: 4, y: 4 };
  const wickCtx = { minute: 1300, extraLights: [wickLight, wickTorch] };
  assert.deepEqual(getSafetyState(registry, 'Overworld', 4, 4, wickCtx), { safe: true, tier: 'hard' });
  assert.deepEqual(
    getSafetyStateExcluding(registry, 'Overworld', 4, 4, wickCtx, wickLight.id),
    { safe: true, tier: 'small' },
  );
  // Excluding the only covering light removes cover entirely.
  assert.deepEqual(
    getSafetyStateExcluding(registry, 'Overworld', 10, 10, nightCtx, moonLight.id),
    { safe: false, tier: 'none' },
  );
  assert.equal(getSafetyState(registry, 'Overworld', 10, 10, { minute: 1300 }).tier, 'none', 'no extraLights = no crop cover');
  // Extra lights are query-only: nothing was added to the persisted registry.
  assert.equal(registry.lights.length, 0, 'extraLights never mutate the registry');
});

check('M10 lit-field growth: a mature Wick-Reed is a stationary repel light for the bonus day; Moon-Bloom night glow is not', () => {
  const terrain = new Map([
    ['3,3', dirt('966', 3, 3)],
    ['4,3', dirt('951', 4, 3, { mature: false, watered: true })],
    ['8,8', dirt('964', 8, 8)],
    ['9,8', dirt('951', 9, 8, { mature: false, watered: true })],
  ]);
  let bonusDays = 0;
  terrain.get('4,3').crop.newDay = () => { bonusDays += 1; };
  terrain.get('9,8').crop.newDay = () => { bonusDays += 100; };
  const dayLights = cropLightsFor(terrain, { isNight: false });
  const keys = litGrowthKeys(terrain, dayLights);
  assert.deepEqual(keys, ['4,3'], 'only the crop beside the Wick-Reed is lit in the daytime snapshot');
  assert.equal(applyLitGrowth(terrain, keys), 1);
  assert.equal(bonusDays, 1, 'the Wick-Reed neighbour received exactly one bonus growth day');
  // At night the Moon-Bloom glows too, so its neighbour would be covered — but the shell's
  // ADVANCE_DAY snapshot uses isNight:false (dawn), so Moon-Bloom never grants the rollover bonus.
  const nightKeys = litGrowthKeys(terrain, cropLightsFor(terrain, { isNight: true }));
  assert.deepEqual(nightKeys, ['4,3', '9,8'], 'sanity: both glows cover neighbours at night');
});

check('M10 monster AI reads worldCtx.extraLights: a Moon-Bloom-lit crop is untargetable and cannot be blighted; unlit is blighted', () => {
  const crop = {
    seedIndex: '951', isMature: false, dead: false, dayOfCurrentPhase: 2, blightCount: 0,
    kill() { this.dead = true; },
  };
  const moon = dirt('964', 5, 5, { mature: true });
  const growing = { ...dirt('951', 6, 5, { mature: false }), crop };
  const features = new Map([[tileKey(5, 5), moon], [tileKey(6, 5), growing]]);
  const location = {
    isCollidingPosition: () => false,
    isTilePassable: () => true,
    getTerrainFeatureAt: (x, y) => features.get(tileKey(x, y)) ?? null,
    terrainFeatures: features,
    farmers: [],
    player: null,
  };
  const registry = createLightRegistry();
  const extraLights = cropLightsFor(features, { isNight: true });
  assert.equal(extraLights.length, 1);
  const crawler = new BlightCrawler();
  crawler.setTilePosition(6, 5);
  const litCtx = {
    registry, locationKey: 'Overworld', minute: 1300, lantern: null, extraLights, dark: false, indoor: false, location,
  };
  const litEvents = tickMonsters([crawler], litCtx, 0.016);
  assert.equal(litEvents.some((e) => e.type === 'cropBlighted'), false, 'crop within the Moon-Bloom glow is lit and not blighted');
  assert.equal(crop.blightCount, 0);
  // Same crawler standing on the same crop without the crop light starts the blight episode.
  const darkCtx = { ...litCtx, extraLights: [] };
  const darkEvents = tickMonsters([crawler], darkCtx, 0.016);
  assert.equal(darkEvents.some((e) => e.type === 'cropBlighted'), true, 'unlit crop is blighted');
  assert.equal(crop.blightCount, 1);
});

check('M10 lit-field growth end to end: ADVANCE_DAY gives a turnip beside a real mature Wick-Reed one extra growth day', () => {
  const built = buildHollowWorld();
  const grid = built.locations;
  const field = grid.get(OVERWORLD_KEY);
  for (const [, loc] of grid) loc.season = 'fall';
  const ty = OVERWORLD_LANDMARKS.field.y0 + 2;
  const wickX = OVERWORLD_LANDMARKS.field.x0 + 2;
  const turnipX = wickX + 1; // adjacent to the Wick-Reed (distance 1 <= 2.5)
  const farX = OVERWORLD_LANDMARKS.field.x0 + 9; // far from any light
  const dirtWick = field.setTerrainFeature(new HoeDirt(0, field), wickX, ty);
  const dirtNear = field.setTerrainFeature(new HoeDirt(0, field), turnipX, ty);
  const dirtFar = field.setTerrainFeature(new HoeDirt(0, field), farX, ty);
  field.season = 'fall';
  assert.equal(dirtWick.plant('966'), true);
  dirtWick.crop.currentPhase = dirtWick.crop.phaseDays.length - 1;
  assert.equal(dirtWick.crop.isMature, true, 'real Wick-Reed crop is mature');
  assert.equal(dirtNear.plant(SEED_FOR_TOOL.seeds), true);
  assert.equal(dirtFar.plant(SEED_FOR_TOOL.seeds), true);
  dirtNear.state = DIRT_STATE.WATERED;
  dirtFar.state = DIRT_STATE.WATERED;
  const farmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const session = new GameSession({
    ruleset: stardewDemoRuleset,
    locations: grid,
    activeLocationKey: OVERWORLD_KEY,
    farmer,
    rng: null,
  });
  session.state.date = new WorldDate(1, 2, 1);
  session.dispatch({ type: 'ADVANCE_DAY' });
  assert.equal(dirtNear.crop.currentPhase, 2, 'turnip beside the Wick-Reed: normal day + lit-field bonus = 2 phases');
  assert.equal(dirtFar.crop.currentPhase, 1, 'turnip in the dark: normal watered day only');
});

check('M10 fogNightAt: Fog Nights fall every third night from Night 3, after onboarding, while Beacon #3 is unlit', () => {
  assert.equal(FOG_NIGHT_EVERY, 3);
  const beacons = { homestead: false, woods: false, mine: false };
  assert.deepEqual(fogNightAt({ daysPlayed: 3, day1IntroDone: true, beacons }), { active: true, reason: 'fog-night' });
  assert.equal(fogNightAt({ daysPlayed: 6, day1IntroDone: true, beacons }).active, true);
  assert.equal(fogNightAt({ daysPlayed: 9, day1IntroDone: true, beacons }).active, true);
  for (const day of [1, 2, 4, 5, 7, 8]) {
    assert.deepEqual(fogNightAt({ daysPlayed: day, day1IntroDone: true, beacons }), { active: false, reason: 'clear-night' }, `Night ${day} is clear`);
  }
  assert.deepEqual(fogNightAt({ daysPlayed: 3, day1IntroDone: false, beacons }), { active: false, reason: 'day-1-onboarding' });
  assert.deepEqual(
    fogNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: { homestead: false, woods: false, mine: true } }),
    { active: false, reason: 'beacon-3-highway-open' },
  );
  assert.equal(fogNightAt().active, false, 'default call is not a fog night');
  assert.equal(fogNightAt({ daysPlayed: 3.5, day1IntroDone: true, beacons }).active, false, 'fractional day is not a fog night');
});

check('M10 NightFogLayer fogBoost: Fog Nights thicken the drifting banks without changing ordinary nights', () => {
  const makeCtx = () => {
    const ops = [];
    const ctx = {
      globalCompositeOperation: 'source-over', globalAlpha: 1, fillStyle: '',
      save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, arc() {},
      fill() {},
      fillRect() {},
      createLinearGradient() { const g = { kind: 'linear', stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; return g; },
      createRadialGradient() { const g = { kind: 'radial', stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; return g; },
    };
    const track = (fn) => (...args) => { const g = fn(...args); ops.push(g); return g; };
    ctx.createLinearGradient = track(ctx.createLinearGradient);
    ctx.createRadialGradient = track(ctx.createRadialGradient);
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
  const draw = (fogBoost) => {
    const { ctx, ops } = makeCtx();
    const layer = createNightFogLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc },
      world: { clock: 1320 }, state: { drift: 0 }, camera, isDarkLocation: () => false, fogBoost,
    });
    layer.draw(ctx, eng);
    return maxAlpha(ops);
  };
  const ordinary = draw(() => false);
  const boosted = draw(() => true);
  assert.ok(ordinary > 0.1, 'ordinary night fog paints');
  assert.ok(boosted > ordinary * 1.3, `fog night banks are visibly thicker (${boosted.toFixed(3)} vs ${ordinary.toFixed(3)})`);
  assert.equal(draw(undefined), ordinary, 'omitted fogBoost keeps the pre-M10 look');
});

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
