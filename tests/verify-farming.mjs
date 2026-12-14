/**
 * verify-farming.mjs — Phase 5 checks for `js/crops/Crop.js` and `js/terrain/HoeDirt.js`, and for the day
 * rollover that runs them through `GameLocation.dayUpdate`.
 *
 * Same rule as the other suites: every expectation cites a line in `Source Code/StardewValley/Crop.cs`
 * or `Source Code/StardewValley.TerrainFeatures/HoeDirt.cs`, and the quirks are pinned as loudly as the
 * features. The ones this file exists to protect are the ones a reader would "correct" into a bug:
 *   - a dry night advances nothing, and the check is against the literal `1` (Crop.cs L840), so `state`
 *     2 ("hidden") counts as dry;
 *   - the reason a mature crop stops growing is the `99999` sentinel appended to `phaseDays`
 *     (`finalPhaseLength`, L29/L263), not any "is finished" flag;
 *   - `fullyGrown` is NEVER set for a one-shot crop, so "ready to pick" is `currentPhase >=
 *     phaseDays.Count - 1` (HoeDirt.cs L453) and `fullyGrown` means only "a picked regrow crop is
 *     counting down" (L461-464, L743);
 *   - an unknown seed has empty `phaseDays`, so `0 >= -1` makes it harvestable the instant it is planted
 *     (L288-292 + HoeDirt.cs L453);
 *   - `applySpeedIncreases` rebuilds `phaseDays` before measuring it (L615), which is what stops
 *     fertilizer from compounding, and it can never take the first phase below one day (L636);
 *   - `dayUpdate` assigns `state = 0` unconditionally (L933), so a HIDDEN dirt is visible again the next
 *     morning;
 *   - `DayUpdate` snapshots `terrainFeatures` before iterating (GameLocation.cs L5076), and drops a
 *     feature that is off the map instead of updating it (L5081-5084).
 *
 * No DOM is needed, and none of these classes paints anything: porting Rule 6 keeps `HoeDirt` and
 * `Crop` state-only, and the shell's `SceneRenderer` owns the pixels (`tests/verify-renderer.mjs`
 * covers the paint side).
 */

import assert from 'node:assert/strict';
import { GameLocation, SEASON, SOURCE_TILE_SIZE } from '../js/locations/GameLocation.js';
import { Crop, FINAL_PHASE_LENGTH, HARVEST_METHOD } from '../js/crops/Crop.js';
import { HoeDirt, DIRT_STATE, FERTILIZER_STATUS, SPROUT_LIMITED_FERTILIZERS } from '../js/terrain/HoeDirt.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/**
 * A crop table in the shape of `Data/Crops`, standing where `Crop.javaToDictionary` (L181-246) would put
 * the real asset. Six rows are enough to cover every branch the port reads: a one-shot `Grab` crop, a
 * regrowing `Scythe` crop, a paddy crop, a trellis crop, a crop that does not need water, and a wild-seed
 * row. All are spring so a spring location can sow them.
 */
const TEST_CROPS = Object.freeze({
  472: Object.freeze({
    name: 'Parsnip',
    daysInPhase: [1, 1, 1, 1],
    seasons: ['spring'],
    harvestItemId: 18,
    harvestName: 'Parsnip',
    price: 35,
    harvestMethod: 'grab',
  }),
  396: Object.freeze({
    name: 'Spaxel',
    daysInPhase: [2],
    seasons: ['spring'],
    harvestItemId: 410,
    regrowDays: 3,
    harvestMethod: 'scythe',
  }),
  246: Object.freeze({
    name: 'Paddy Rice',
    daysInPhase: [2, 2],
    seasons: ['spring'],
    harvestItemId: 247,
    isPaddyCrop: true,
  }),
  304: Object.freeze({
    name: 'Sunshade Trellis',
    daysInPhase: [1, 1],
    seasons: ['spring'],
    harvestItemId: 305,
    isRaised: true,
  }),
  285: Object.freeze({
    name: 'Thirstless',
    daysInPhase: [2],
    seasons: ['spring'],
    harvestItemId: 286,
    needsWatering: false,
  }),
  420: Object.freeze({
    name: 'Wild Seeds',
    daysInPhase: [2],
    seasons: ['spring'],
    harvestItemId: 420,
    spriteIndex: 23, // rowOfWildSeeds, Crop.cs L27
  }),
});
Crop.cropData = TEST_CROPS;

/**
 * A location on a sparse stub map, spring and outdoors unless a test says otherwise. The map exists
 * because `GameLocation.dayUpdate` drops features that are off it (L5081), so a location without one
 * cannot be used to test that rule — and would silently keep everything.
 */
function makeFarm({ season = SEASON.SPRING, outdoors = true, width = 20, height = 20, tileSize = 16 } = {}) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  location.tileSize = tileSize;
  location.isOutdoors = outdoors;
  location.season = season;
  location.setMap({
    layerWidth: width,
    layerHeight: height,
    tileSize,
    getTile: () => null,
  });
  return location;
}

/** Tilled ground at `tx,ty`, optionally sown. Returns the dirt. */
function plot(location, tx = 3, ty = 4, seed = null, state = DIRT_STATE.DRY) {
  const dirt = location.setTerrainFeature(new HoeDirt(state, location), tx, ty);
  if (seed) dirt.plant(seed);
  return dirt;
}

/** A fixed roll for the one place the farming port needs randomness (HoeDirt.cs L932). */
function rolls(...values) {
  let i = 0;
  return () => values[i++ % values.length];
}

// ---------------------------------------------------------------------------
// Placement: the location tells the feature where it is
// ---------------------------------------------------------------------------

check('setTerrainFeature assigns the tile the way OnTerrainFeatureAdded does (L1314-1316)', () => {
  const farm = makeFarm();
  const dirt = new HoeDirt(DIRT_STATE.DRY, farm);
  assert.equal(farm.terrainFeatures.size, 0, 'the feature must not appear before it is placed');
  farm.setTerrainFeature(dirt, 7, 9);
  assert.deepEqual(dirt.tile, { x: 7, y: 9 });
  assert.equal(dirt.location, farm);
  assert.equal(farm.getTerrainFeatureAt(7, 9), dirt);
  assert.equal(farm.terrainFeatures.has('7_9'), true, 'the map key must be tileKey form');
});

check('moving a dirt moves its crop with it (HoeDirt.cs L189-194)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  dirt.tile = { x: 11, y: 12 };
  assert.deepEqual(dirt.crop.tilePosition, { x: 11, y: 12 }, 'the crop was left pointing at the old tile');
  const other = makeFarm();
  dirt.location = other;
  assert.equal(dirt.crop.currentLocation, other, 'the crop was left in the old location');
});

check("the crop setter wires Dirt, location, tile and the paddy cache (L252-262)", () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  const crop = new Crop('472', 0, 0, farm);
  dirt.nearWaterForPaddy = 1;
  dirt.crop = crop;
  assert.equal(crop.dirt, dirt);
  assert.equal(crop.currentLocation, farm);
  assert.deepEqual(crop.tilePosition, { x: 3, y: 4 });
  assert.equal(dirt.nearWaterForPaddy, -1, 'the paddy cache must be invalidated (L254)');
  dirt.crop = null;
  assert.equal(dirt.crop, null);
});

// ---------------------------------------------------------------------------
// Crop construction
// ---------------------------------------------------------------------------

check('phaseDays is the data plus the 99999 sentinel (Crop.cs L262-263)', () => {
  const crop = new Crop('472', 0, 0, makeFarm());
  assert.deepEqual(crop.phaseDays, [1, 1, 1, 1, FINAL_PHASE_LENGTH]);
  assert.equal(FINAL_PHASE_LENGTH, 99999, 'the sentinel is the shipped constant `finalPhaseLength` (L29)');
});

check('an unknown seed still plants, and is instantly mature (L288-292 + HoeDirt.cs L453)', () => {
  const farm = makeFarm();
  const crop = new Crop('999999', 1, 1, farm);
  assert.deepEqual(crop.phaseDays, [], 'the source leaves the list empty when TryGetData fails');
  assert.equal(crop.seedIndex, '999999');
  assert.equal(crop.indexOfHarvest, '999999', 'the seed ID doubles as the harvest ID');
  assert.equal(crop.isErrorCrop, true);
  assert.equal(crop.isMature, true, '0 >= -1 is the shipped behaviour, so an error crop is ready at once');
  const dirt = plot(farm, 3, 4);
  dirt.crop = crop;
  assert.equal(dirt.readyForHarvest(), true);
});

check('the data row reaches raisedSeeds, the sprite row and the harvest ID', () => {
  const trellis = new Crop('304', 0, 0, makeFarm());
  assert.equal(trellis.raisedSeeds, true, 'IsRaised (L276) is what makes a trellis solid');
  assert.equal(trellis.indexOfHarvest, '305');
  assert.equal(new Crop('420', 0, 0, makeFarm()).rowInSpriteSheet, 23);
  assert.equal(new Crop('420', 0, 0, makeFarm()).isWildSeedCrop(), true, 'rowOfWildSeeds is the test (L995-1001)');
  assert.equal(new Crop('472', 0, 0, makeFarm()).isWildSeedCrop(), false);
});

// ---------------------------------------------------------------------------
// The night: Crop.newDay(int state)
// ---------------------------------------------------------------------------

check('a dry night grows nothing, and the test is the literal 1 (Crop.cs L840-847)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  for (const state of [DIRT_STATE.DRY, DIRT_STATE.HIDDEN]) {
    dirt.state = state;
    dirt.crop.newDay(state);
    assert.equal(dirt.crop.currentPhase, 0, `state ${state} must not advance the crop`);
    assert.equal(dirt.crop.dayOfCurrentPhase, 0);
  }
});

check('one watered night is exactly one phase, and the counter resets (L848-859)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  dirt.state = DIRT_STATE.WATERED;
  dirt.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(dirt.crop.currentPhase, 1);
  assert.equal(dirt.crop.dayOfCurrentPhase, 0, 'L859 resets the counter on the step');

  // A two-day phase needs two nights: the counter clamps to the phase's own length first (L850).
  const slow = plot(farm, 5, 5, '246');
  slow.state = DIRT_STATE.WATERED;
  slow.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(slow.crop.currentPhase, 0, 'a 2-day phase is not finished after one night');
  assert.equal(slow.crop.dayOfCurrentPhase, 1);
  slow.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(slow.crop.currentPhase, 1);
  assert.equal(slow.crop.dayOfCurrentPhase, 0);
});

check('the sentinel, not a flag, is what stops a mature crop (L850 + L856)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  for (let night = 0; night < 12; night++) {
    dirt.state = DIRT_STATE.WATERED;
    dirt.crop.newDay(DIRT_STATE.WATERED);
  }
  assert.equal(dirt.crop.currentPhase, dirt.crop.phaseDays.length - 1);
  // L850 clamps the counter to `phaseDays[currentPhase]`, which is the sentinel at the last phase — so
  // the counter just counts nights (12 total, of which 4 were spent stepping phases). It can never
  // *reach* 99999, which is exactly why the L856 advance can never fire again: the sentinel is the
  // wall, the counter is not.
  assert.equal(dirt.crop.dayOfCurrentPhase, 8, 'the counter keeps counting nights, just never hits the wall');
  assert.equal(dirt.crop.isMature, true);
  assert.notEqual(dirt.crop.fullyGrown, true, 'a one-shot crop is never fullyGrown (L461-464)');
});

check('needsWatering: false grows in dry soil (L842-846)', () => {
  const crop = new Crop('285', 0, 0, makeFarm()); // one 2-day phase
  crop.newDay(DIRT_STATE.DRY);
  assert.equal(crop.currentPhase, 0, 'a 2-day phase is not finished after one night');
  assert.equal(crop.dayOfCurrentPhase, 1, 'but the night counted, which a thirsty crop would have skipped');
  crop.newDay(DIRT_STATE.DRY);
  assert.equal(crop.currentPhase, 1, 'the second dry night takes the step');
  assert.equal(new Crop('472', 0, 0, makeFarm()).data.needsWatering, undefined, 'the default is "needs water"');
});

check('a zero-length phase is skipped in the same night (L861-864)', () => {
  const farm = makeFarm();
  const crop = new Crop('472', 0, 0, farm, {
    ...TEST_CROPS[472],
    daysInPhase: [0, 0, 1, 1],
  });
  crop.newDay(DIRT_STATE.WATERED);
  assert.equal(crop.currentPhase, 2, 'both empty phases are walked through, not just the first');
  assert.equal(crop.dayOfCurrentPhase, 0);
});

check('outdoors and out of season kills the crop; indoors does not (L835-839)', () => {
  // `newDay` checks the season the location is in *tonight*, and `plant` refuses an out-of-season sowing
  // (L577), so every case here plants in spring and then turns the calendar.
  const farm = makeFarm();
  const outside = plot(farm, 3, 4, '472');
  farm.season = SEASON.WINTER;
  outside.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(outside.crop.dead, true);
  assert.equal(outside.crop.currentPhase, 0, 'the night ends at L838, before any growth maths');

  const inside = makeFarm({ outdoors: false });
  const underCover = plot(inside, 3, 4, '472');
  inside.season = SEASON.WINTER;
  underCover.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(underCover.crop.dead, false, 'isOutdoors false skips L835 entirely');
  assert.equal(underCover.crop.currentPhase, 1);

  const greenhouse = makeFarm();
  const pots = plot(greenhouse, 3, 4, '472');
  greenhouse.season = SEASON.WINTER;
  greenhouse.isGreenhouse = true;
  pots.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(pots.crop.dead, false, 'SeedsIgnoreSeasonsHere (L658-661) makes IsInSeason always true');
  assert.equal(pots.crop.currentPhase, 1);
});

check('a dead crop outdoors is killed again and never grows (L835-837)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  dirt.crop.kill();
  dirt.state = DIRT_STATE.WATERED;
  dirt.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(dirt.crop.currentPhase, 0);
  assert.equal(dirt.crop.raisedSeeds, false, 'Kill clears raisedSeeds so a dead trellis stops blocking (L827)');
  assert.equal(dirt.readyForHarvest(), false, 'dead crops are not pickable (HoeDirt.cs L453)');
});

check('an out-of-season crop dies the first night after the season turns (L835)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472', DIRT_STATE.WATERED);
  farm.season = SEASON.SUMMER;
  dirt.dayUpdate(rolls(0.99));
  // The kill is any out-of-season night; the *destroy* that clears the tile is the winter-only one at
  // L927, so off-season outside of winter leaves the withered plant standing until a tool takes it.
  assert.equal(dirt.crop.dead, true);
  assert.notEqual(dirt.crop, null, 'only winter clears the tile (L927), summer just kills it');
  assert.equal(dirt.readyForHarvest(), false);
  assert.equal(dirt.crop.currentPhase, 0, 'the killed night contributes no growth');
});

check('the regrow countdown counts DOWN and gates readiness (L854 + HoeDirt.cs L453)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '396');
  dirt.crop.growCompletely();
  assert.equal(dirt.crop.fullyGrown, true, 'only a regrow crop is ever fullyGrown (L461-464)');
  assert.equal(dirt.readyForHarvest(), true);

  // What `harvest` (not ported) would do: hand the crop its regrow length.
  dirt.crop.dayOfCurrentPhase = 2;
  assert.equal(dirt.readyForHarvest(), false, 'still counting down to the next pick');
  dirt.state = DIRT_STATE.WATERED;
  dirt.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(dirt.crop.dayOfCurrentPhase, 1);
  dirt.crop.newDay(DIRT_STATE.WATERED);
  assert.equal(dirt.crop.dayOfCurrentPhase, 0);
  assert.equal(dirt.readyForHarvest(), true, 'the countdown reached zero, so it is pickable again');
  assert.equal(dirt.crop.currentPhase, 1, 'a regrow crop never leaves its final phase');
});

check('visualPhase is the atlas row, and rows 6/7 belong to regrow crops only (L812, L461-464)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  assert.equal(dirt.crop.visualPhase, 1, 'phase 0 draws row 1: row 0 of the atlas is the empty tile');
  dirt.crop.currentPhase = 3;
  assert.equal(dirt.crop.visualPhase, 4);
  dirt.crop.growCompletely();
  assert.equal(
    dirt.crop.visualPhase,
    5,
    'a mature one-shot is still phaseDays.length — fullyGrown is never set, so it never reaches row 6',
  );

  const regrow = plot(farm, 5, 5, '396');
  regrow.crop.growCompletely();
  assert.equal(regrow.crop.visualPhase, 6, 'fully grown with the countdown at zero is row 6');
  regrow.crop.dayOfCurrentPhase = 2;
  assert.equal(regrow.crop.visualPhase, 7, 'a picked regrow crop waiting to regrow is row 7');

  const shown = plot(farm, 6, 6, '472');
  shown.crop.phaseToShow = 2;
  assert.equal(shown.crop.visualPhase, 3, 'phaseToShow replaces currentPhase while not fully grown (L865-868)');
});

// ---------------------------------------------------------------------------
// The night: HoeDirt.dayUpdate, and GameLocation.dayUpdate above it
// ---------------------------------------------------------------------------

check('soil dries out after the night unless retention wins the roll (L932-935)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472', DIRT_STATE.WATERED);
  dirt.dayUpdate(rolls(0.99));
  assert.equal(dirt.state, DIRT_STATE.DRY, 'no fertilizer, so the water is gone by morning');

  const fed = plot(farm, 4, 4, '472', DIRT_STATE.WATERED);
  fed.fertilizer = '920'; // Deluxe Speed-Gro: 100% retention
  assert.equal(fed.getFertilizerWaterRetentionChance(), 1);
  fed.dayUpdate(rolls(0.99));
  assert.equal(fed.state, DIRT_STATE.WATERED, 'retention chance 1 cannot fail');
});

check('dayUpdate dries a HIDDEN dirt back to visible soil (L933 assigns 0 unconditionally)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, null, DIRT_STATE.HIDDEN);
  dirt.dayUpdate(rolls(0.99));
  assert.equal(
    dirt.state,
    DIRT_STATE.DRY,
    'the source assigns 0 whatever the state was, so HIDDEN does not survive the night',
  );
});

check('winter destroys an outdoor out-of-season crop, but leaves a wild seed as dead stalks (L835, L927-930)', () => {
  // Plant in spring first: `plant` refuses an out-of-season sowing, and `newDay` (L835) kills any
  // out-of-season outdoor crop — wild seed included. The exemption at L929 is about the *destroy* that
  // follows, not the kill: dead stubble is kept where a normal crop is cleared off the tile.
  const winter = makeFarm();
  const sown = plot(winter, 3, 4, '472', DIRT_STATE.WATERED);
  const wild = plot(winter, 4, 4, '420', DIRT_STATE.WATERED);
  winter.season = SEASON.WINTER;

  sown.dayUpdate(rolls(0.99));
  assert.equal(sown.crop, null, 'the crop is destroyed with the season');

  wild.dayUpdate(rolls(0.99));
  assert.equal(wild.crop.dead, true, 'newDay killed it before the destroy check was even reached');
  assert.notEqual(wild.crop, null, 'but isWildSeedCrop is exempted at L929, so the tile keeps its stubble');
});

check('a paddy crop waters itself from nearby water and stays wet (L875-906, L911-923)', () => {
  const farm = makeFarm();
  farm.isWaterTile = (tx, ty) => tx === 6 && ty === 4; // one pond tile, 3 tiles east of the plot
  const dirt = plot(farm, 3, 4, '246');
  assert.equal(dirt.hasPaddyCrop(), true);
  assert.equal(dirt.paddyWaterCheck(), true);
  assert.equal(dirt.nearWaterForPaddy, 1, 'the three-state cache is set, not a boolean');

  dirt.dayUpdate(rolls(0.99));
  assert.equal(dirt.state, DIRT_STATE.WATERED, 'paddy water holds it, so L932 is skipped entirely');

  const dry = makeFarm().setTerrainFeature(new HoeDirt(DIRT_STATE.DRY, makeFarm()), 3, 4);
  assert.equal(dry.paddyWaterCheck(), false, 'no crop, so there is nothing to check (L881-885)');
});

check('the paddy cache is trusted until asked to re-check (L877-885)', () => {
  const farm = makeFarm();
  farm.isWaterTile = () => true;
  const dirt = plot(farm, 3, 4, '246');
  dirt.nearWaterForPaddy = 0;
  assert.equal(dirt.paddyWaterCheck(), false, 'a cached 0 is the answer, whatever the map says now');
  assert.equal(dirt.paddyWaterCheck(true), true, 'forceUpdate re-scans (L877)');
});

check('GameLocation.dayUpdate updates every dirt and passes the night through (L5076-5089)', () => {
  const farm = makeFarm();
  const seen = [];
  for (let i = 0; i < 4; i++) plot(farm, i, i, '472');
  const probe = farm.getTerrainFeatureAt(0, 0);
  const real = probe.dayUpdate.bind(probe);
  probe.dayUpdate = (random) => {
    seen.push(probe);
    real(random);
  };
  farm.dayUpdate(2);
  assert.equal(seen.length, 1);
  assert.equal(farm.getTerrainFeatureAt(3, 3).crop.currentPhase, 0, 'dry soil, so nothing grew');

  const watered = [...farm.terrainFeatures.values()];
  for (const dirt of watered) dirt.state = DIRT_STATE.WATERED;
  farm.dayUpdate(3);
  assert.deepEqual(
    [...farm.terrainFeatures.values()].map((d) => d.crop.currentPhase),
    [1, 1, 1, 1],
    'every dirt grew exactly one phase through the location loop',
  );
});

check('dayUpdate snapshots the map first, so a removal cannot skip a feature (L5076)', () => {
  const farm = makeFarm();
  const first = plot(farm, 1, 1, '472');
  const second = plot(farm, 2, 2, '472');
  const third = plot(farm, 3, 3, '472');
  const nights = [];
  second.dayUpdate = () => nights.push('second');
  third.dayUpdate = () => nights.push('third');
  first.dayUpdate = () => {
    nights.push('first');
    farm.removeTerrainFeature(2, 2); // remove the entry that is next in iteration order
  };
  farm.dayUpdate(1);
  // Walking the live Map here would never yield the deleted entry, so `second` would silently lose its
  // night. That is why the source copies `terrainFeatures.Pairs.ToArray()` first.
  assert.deepEqual(nights, ['first', 'second', 'third']);
  assert.equal(farm.getTerrainFeatureAt(2, 2), null, 'the removal still takes effect for the next day');
});

check('dayUpdate drops a feature that is off the map instead of updating it (L5081-5084)', () => {
  const farm = makeFarm({ width: 10, height: 10 });
  const gone = plot(farm, 40, 40, '472');
  let removed = 0;
  farm.onTerrainFeatureRemoved = () => {
    removed += 1;
  };
  farm.dayUpdate(1);
  assert.equal(farm.getTerrainFeatureAt(40, 40), null);
  assert.equal(removed, 1, 'the removal must still be announced');
  assert.equal(gone.crop.currentPhase, 0, 'an off-map feature is never given the night');
});

check('seasonUpdate consumes fertilizer only when nothing in-season is growing (L943-960)', () => {
  const farm = makeFarm();

  const bare = plot(farm, 3, 4);
  bare.fertilizer = '(O)466';
  assert.equal(farm.seasonUpdate(), undefined);
  assert.equal(farm.getTerrainFeatureAt(3, 4), bare, 'HoeDirt.seasonUpdate never answers "remove me" (L959)');
  assert.equal(bare.fertilizer, null, 'no crop at all, so the fertilizer is gone (L946-948)');

  const growing = plot(farm, 4, 4, '472');
  growing.fertilizer = '(O)466';
  growing.seasonUpdate();
  assert.equal(growing.fertilizer, '(O)466', 'a living in-season crop keeps the fertilizer on the soil');

  growing.crop.kill();
  growing.seasonUpdate();
  assert.equal(growing.fertilizer, null, 'a dead crop does not count as growing (L946)');

  const restored = plot(farm, 5, 5, '472');
  restored.crop.kill();
  restored.fertilizer = '(O)466';
  restored.seasonUpdate(true);
  assert.equal(restored.fertilizer, '(O)466', 'onLoad is restoring a save, not turning the calendar (L946)');
});

check('tickUpdate cleans up a cropless HIDDEN dirt and nothing else (L856-860)', () => {
  const farm = makeFarm();
  const hidden = plot(farm, 3, 4, null, DIRT_STATE.HIDDEN);
  assert.equal(hidden.tickUpdate(0), true, 'hidden soil with no crop is litter');
  const visible = plot(farm, 4, 4, null, DIRT_STATE.DRY);
  assert.equal(visible.tickUpdate(0), false);
  const withCrop = plot(farm, 5, 5, '472', DIRT_STATE.HIDDEN);
  assert.equal(withCrop.tickUpdate(0), false, 'hidden soil is kept for as long as its crop is there');
  withCrop.crop = null;
  assert.equal(withCrop.tickUpdate(0), true);
});

// ---------------------------------------------------------------------------
// Planting and fertilizer
// ---------------------------------------------------------------------------

check('plant refuses an unknown seed, an empty season list, and the wrong season', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  assert.equal(dirt.plant('999999'), false, 'no data row (L539-542)');
  assert.equal(dirt.crop, null);
  assert.equal(new HoeDirt().plant('472'), true, 'a location with no calendar cannot name a season to reject');

  const winter = makeFarm({ season: SEASON.WINTER });
  const late = plot(winter, 3, 4);
  assert.equal(late.plant('472'), false, 'spring seed in winter (L577)');
  winter.isGreenhouse = true;
  assert.equal(late.plant('472'), true, 'SeedsIgnoreSeasonsHere lets it through');
});

check('the indoor-pot lookup goes through the location accessor, not a hand-built tile key (HoeDirt.cs L543-544)', () => {
  // The port of `objects.TryGetValue` (L543) calls the location's own `getObjectAt` — the same
  // accessor `paddyWaterCheck` uses (L887) — instead of reaching into `location.objects` with a
  // hand-built key. A duck-typed host that exposes only `getObjectAt` still answers the indoor-pot
  // question; the old key-building lookup would have missed it. Winter would refuse the spring
  // parsnip at L577 — the pot at the tile is what lets it through.
  const potLocation = {
    getSeason: () => SEASON.WINTER,
    getObjectAt: (tx, ty) => (tx === 3 && ty === 4 ? { isIndoorPot: true } : null),
  };
  const dirt = new HoeDirt(DIRT_STATE.DRY, potLocation);
  dirt.tile = { x: 3, y: 4 };
  assert.equal(dirt.plant('472'), true, 'the indoor pot bypasses the season gate (L577)');
  assert.equal(dirt.crop !== null, true);
});

check('planting applies the fertilizer boost as a proportional removal (L616-647)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  dirt.plant('472');
  assert.deepEqual(dirt.crop.phaseDays, [1, 1, 1, 1, FINAL_PHASE_LENGTH], 'sowing alone changes nothing');

  dirt.fertilizer = '466'; // 25% speed
  assert.equal(dirt.getFertilizerSpeedBoost(), 0.25);
  dirt.applySpeedIncreases(null);
  // totalDays counts every phase but the sentinel (L617): 4. ceil(4 * 0.25) = 1 day to remove. Phase 0 is
  // protected while it is only 1 day long (L636), so the day comes out of phase 1.
  assert.deepEqual(dirt.crop.phaseDays, [1, 0, 1, 1, FINAL_PHASE_LENGTH]);
});

check('the first phase can be shortened but never emptied (L636)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  dirt.crop = new Crop('472', 3, 4, farm, { ...TEST_CROPS[472], daysInPhase: [2, 1] });
  dirt.fertilizer = '466'; // 25% of 3 days = ceil(0.75) = 1
  dirt.applySpeedIncreases(null);
  assert.deepEqual(dirt.crop.phaseDays, [1, 1, FINAL_PHASE_LENGTH]);
  dirt.applySpeedIncreases(null);
  assert.deepEqual(dirt.crop.phaseDays, [1, 1, FINAL_PHASE_LENGTH], 'phase 0 stays at one day, never zero');
});

check('speed increases do not compound, because phaseDays is rebuilt first (L615)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  dirt.plant('472');
  dirt.fertilizer = '918'; // Deluxe Speed-Gro: 33%
  dirt.applySpeedIncreases(null);
  const once = [...dirt.crop.phaseDays];
  dirt.applySpeedIncreases(null);
  dirt.applySpeedIncreases(null);
  assert.deepEqual(dirt.crop.phaseDays, once, 'the second and third calls must measure the rebuilt list');
  assert.equal(dirt.crop.phaseDays.at(-1), FINAL_PHASE_LENGTH, 'the sentinel is untouchable (L636)');
});

check('the Farming level-10 profession is the +10% that needs a farmer (L611, L626-629)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  dirt.crop = new Crop('472', 3, 4, farm, { ...TEST_CROPS[472], daysInPhase: [5] });
  assert.equal(dirt.applySpeedIncreases(null), false, 'no boost, no profession: L611 returns early');
  assert.deepEqual(dirt.crop.phaseDays, [5, FINAL_PHASE_LENGTH]);
  assert.equal(dirt.applySpeedIncreases({ professions: [5] }), true, 'ceil(5 * 0.1) = 1 day removed');
  assert.deepEqual(dirt.crop.phaseDays, [4, FINAL_PHASE_LENGTH]);
});

check('fertilizer rules: one per tile, and the cheap ones go on before sprouting (L1051-1067)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  assert.equal(dirt.hasFertilizer(), false);
  assert.equal(dirt.checkApplyFertilizerRules('466'), FERTILIZER_STATUS.OKAY);

  assert.equal(dirt.plant('466', null, true), true);
  assert.equal(dirt.fertilizer, '(O)466', 'stored qualified, as the source stores it (L531)');
  assert.equal(dirt.hasFertilizer(), true);
  assert.equal(dirt.checkApplyFertilizerRules('466'), FERTILIZER_STATUS.HAS_THIS);
  assert.equal(dirt.checkApplyFertilizerRules('918'), FERTILIZER_STATUS.HAS_ANOTHER);
  assert.equal(dirt.plant('918', null, true), false, 'a second fertilizer never lands');

  const sprouted = plot(farm, 4, 4, '472');
  sprouted.crop.currentPhase = 1;
  assert.equal(sprouted.checkApplyFertilizerRules('368'), FERTILIZER_STATUS.CROP_SPROUTED);
  assert.equal(sprouted.checkApplyFertilizerRules('369'), FERTILIZER_STATUS.CROP_SPROUTED);
  assert.equal(sprouted.checkApplyFertilizerRules('919'), FERTILIZER_STATUS.OKAY, 'deluxe quality is exempt');
});

check('the sprout-limited list keeps its corrected export name (HoeDirt.cs L1062)', () => {
  // The port carried a typo'd copy of this list — `SPRROUT_LIMITED_FERTILIZERS`, an extra R — and
  // the fix renamed it. The export name is public surface: pin it so a rename regression fails here.
  assert.deepEqual(SPROUT_LIMITED_FERTILIZERS, ['(O)368', '(O)369'], 'Speed-Gro and Deluxe Speed-Gro');
});

check("the '0' fertilizer slot is no fertilizer (L1033-1040)", () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4);
  dirt.fertilizer = '0';
  assert.equal(dirt.hasFertilizer(), false);
  assert.equal(dirt.getFertilizerSpeedBoost(), 0);
  assert.equal(dirt.getFertilizerQualityBoostLevel(), 0);
  assert.equal(dirt.checkApplyFertilizerRules('466'), FERTILIZER_STATUS.OKAY);
  dirt.fertilizer = '(O)369';
  assert.equal(dirt.getFertilizerQualityBoostLevel(), 2, 'the three effect switches share one table');
  dirt.fertilizer = '369';
  assert.equal(dirt.getFertilizerQualityBoostLevel(), 2, 'the bare ID works too; the source lists both forms');
});

// ---------------------------------------------------------------------------
// Harvesting
// ---------------------------------------------------------------------------

check('readyForHarvest is the phase test for a one-shot crop (HoeDirt.cs L451-462)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  assert.equal(dirt.readyForHarvest(), false);
  dirt.crop.growCompletely();
  assert.equal(dirt.readyForHarvest(), true);
  dirt.crop.dead = true;
  assert.equal(dirt.readyForHarvest(), false, 'L453 ends with `!dead`');
  dirt.crop.dead = false;
  dirt.crop.currentPhase = 2;
  assert.equal(dirt.readyForHarvest(), false);
});

check('needsWatering answers for the crop that is actually thirsty (L366-373)', () => {
  const farm = makeFarm();
  const growing = plot(farm, 3, 4, '472');
  assert.equal(growing.needsWatering(), true);
  growing.crop.growCompletely();
  assert.equal(growing.needsWatering(), false, 'a ready one-shot crop is done needing water');

  const regrow = plot(farm, 4, 4, '396');
  regrow.crop.growCompletely();
  assert.equal(regrow.needsWatering(), true, 'a regrow crop is always thirsty');
  const thirstyless = plot(farm, 5, 5, '285');
  assert.equal(thirstyless.needsWatering(), false, 'the data says it never needed it');
});

check('performUseAction picks a ready Grab crop and leaves the soil (L464-520)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  assert.equal(dirt.performUseAction(), false, 'nothing to pick yet, and nothing is destroyed');
  assert.notEqual(dirt.crop, null);

  dirt.crop.growCompletely();
  assert.equal(dirt.performUseAction(), true);
  assert.equal(dirt.crop, null, 'a Grab crop is destroyed by the pick (L486)');
  assert.equal(farm.getTerrainFeatureAt(3, 4), dirt, 'the soil stays tilled and re-plantable');
  assert.equal(dirt.plant('472'), true, 'and it really does take a new seed');

  const scythe = plot(farm, 4, 4, '396');
  scythe.crop.growCompletely();
  assert.equal(scythe.crop.harvestMethod(), HARVEST_METHOD.SCYTHE);
  assert.equal(scythe.performUseAction(), true, 'the answer is still "it was harvestable" (L517)');
  assert.notEqual(scythe.crop, null, 'but the scythe branch belongs to Tool.cs, so the crop survives');
});

check('destroyCrop leaves the dirt usable and reports whether there was a crop (L650-672)', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  assert.equal(dirt.destroyCrop(false), true);
  assert.equal(dirt.crop, null);
  assert.equal(dirt.nearWaterForPaddy, -1, 'L667 clears the paddy cache');
  assert.equal(dirt.destroyCrop(false), false, 'no crop left to destroy');
  assert.equal(farm.getTerrainFeatureAt(3, 4), dirt);
});

// ---------------------------------------------------------------------------
// State-only: no draw (porting Rule 6 — rendering lives in the shell's SceneRenderer)
// ---------------------------------------------------------------------------

check('HoeDirt and Crop have no draw methods or queue plumbing', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472');
  assert.equal(typeof dirt.draw, 'undefined', 'HoeDirt must stay headless');
  assert.equal(typeof dirt.queueDraw, 'undefined');
  assert.equal(typeof dirt.sortDepthFor, 'undefined');
  assert.equal(typeof dirt._soilDepth, 'undefined');
  assert.equal(typeof farm.queueEntity, 'undefined', 'GameLocation must stay headless');
  assert.equal(typeof farm.queuePaint, 'undefined');
  assert.equal(typeof farm.flushPaintQueue, 'undefined');
  assert.equal('_paintQueue' in farm, false);
  assert.equal('viewport' in farm, false);
  assert.equal(typeof dirt.crop.draw, 'undefined', 'Crop must stay headless');
  // The state the renderer paints from is still here:
  assert.equal(dirt.state, DIRT_STATE.DRY);
  assert.equal(dirt.tileSize, 16);
  assert.deepEqual(dirt.tile, { x: 3, y: 4 });
  assert.equal(dirt.crop.visualPhase, 1, 'the renderer keys its plant art off this');
  assert.equal(dirt.crop.shouldDrawDarkWhenWatered(), true, 'the renderer keys the wet tint off this');
});

// ---------------------------------------------------------------------------
// Collision and the location's own contract
// ---------------------------------------------------------------------------

check('soil is walkable; a trellis crop is not, except for a junimo harvester (L442-449)', () => {
  const farm = makeFarm();
  const plain = plot(farm, 3, 4, '472');
  assert.equal(plain.isPassable(), true);
  assert.equal(plain.isPassable({ isJunimoHarvester: true }), true);

  const trellis = plot(farm, 4, 4, '304');
  assert.equal(trellis.crop.raisedSeeds, true, 'raisedSeeds lives on the crop, as the source reads it (L445)');
  assert.equal(trellis.isPassable(), false);
  assert.equal(trellis.isPassable({ isJunimoHarvester: true }), true, 'the harvester is the exemption at L447');

  trellis.crop.kill();
  // Kill (L827) clears raisedSeeds, so the dead trellis stops blocking the path on its own.
  assert.equal(trellis.crop.raisedSeeds, false);
  assert.equal(trellis.isPassable(), true);
  trellis.crop = null;
  assert.equal(trellis.isPassable(), true);
});

check('getBoundingBox is the whole tile, which is what collision and culling read', () => {
  const farm = makeFarm({ tileSize: SOURCE_TILE_SIZE });
  const dirt = plot(farm, 2, 3);
  assert.deepEqual(dirt.getBoundingBox(), { x: 128, y: 192, width: 64, height: 64 });
  assert.deepEqual(dirt.getRenderBounds(), dirt.getBoundingBox());
  const demo = makeFarm({ tileSize: 16 });
  assert.deepEqual(plot(demo, 2, 3).getBoundingBox(), { x: 32, y: 48, width: 16, height: 16 });
});

check('a location with no season and no water answers the farming queries as no', () => {
  const bare = new GameLocation();
  assert.equal(bare.isOutdoors, false);
  assert.equal(bare.seedsIgnoreSeasonsHere(), false);
  assert.equal(bare.isWaterTile(0, 0), false);
  assert.equal(bare.getSeason(), SEASON.SPRING, 'the port defaults to spring; Game1.season would answer');
  const nested = new GameLocation('Maps\\Cellar', 'Cellar');
  nested.seasonOverride = SEASON.WINTER;
  assert.equal(nested.getSeason(), SEASON.WINTER);
  nested.seasonOverride = null;
  nested.parentLocation = bare;
  bare.season = SEASON.FALL;
  assert.equal(nested.getSeason(), SEASON.FALL, 'GetParentLocation is the fallback (L1392)');
});

check('toString on both classes says what a save file would', () => {
  const farm = makeFarm();
  const dirt = plot(farm, 3, 4, '472', DIRT_STATE.WATERED);
  dirt.crop.currentPhase = 2;
  dirt.crop.dayOfCurrentPhase = 1;
  assert.equal(String(dirt.crop), '[Crop 472 phase 2/4 day 1]');
  assert.equal(String(dirt), '[HoeDirt 3_4 wet [Crop 472 phase 2/4 day 1]]');
  dirt.fertilizer = '(O)466';
  assert.match(String(dirt), /\+\(O\)466/);
});

// ---------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
process.stdout.write(`${results.join('\n')}\n\n${results.length - failed.length}/${results.length} checks passed\n`);
if (failed.length) process.exitCode = 1;
