/**
 * Crop.js — Phase 5: Farming Mechanics.
 *
 * The growth model of `StardewValley/Crop.cs`, translated to ES6. `Crop` is **not** a `TerrainFeature`:
 * in the source it owns no tile of its own. It is held by the `HoeDirt` it was sown in
 * (`HoeDirt.cs` L197-207) and borrows that dirt's tile through `tilePosition` (L113), which is why this
 * module imports nothing from the terrain layer and is imported *by* it. `HoeDirt.js` is what lives in
 * `GameLocation.terrainFeatures`.
 *
 * What is ported:
 *   1. The growth state: `phaseDays` (L46), `currentPhase` (L56), `dayOfCurrentPhase` (L63),
 *      `indexOfHarvest` (L60), `fullyGrown` (L81), plus the smaller flags `newDay` reads.
 *   2. `newDay(int state)` (L830-914), which is the whole growth simulation: one call per day, handed
 *      the dirt's `state` so it can tell watered from dry, advancing `currentPhase` through `phaseDays`.
 *
 * Rendering is deliberately not here (porting Rule 6, "state, never pixels"): the source's `draw`
 * (L1031-1059) is replaced by the shell's `SceneRenderer`, which paints one rectangle per
 * {@link Crop#visualPhase} step — the same phase row the source derives its sprite row from
 * (L812, L1025) — and reads {@link Crop#readyToPick} for the harvest head.
 *
 * Deliberately NOT ported (each is called out again where the source line would have been):
 *   - The tail of `newDay` that turns a wild-seed or `replaceWithObjectOnFullGrown` crop into a picked-up
 *     object (L874-900), the fairy-rose flag (L909-912), the `cropMatured_*` dialogue hook (L901-907),
 *     and `TryGrowGiantCrop` (L919-978). Those are data-driven edge cases, not the growth maths.
 *   - `harvest` (L482-752): item drops, quality, forage, scythe behaviour. It needs the inventory, which
 *     Harvest Hollow does not have yet — {@link Crop#performUseAction}'s caller awards the item instead.
 *     `hitWithHoe` (L468-480) *is* ported, because the hoe's `doFunction` cannot answer "did that swing
 *     take the crop out?" without it.
 *   - `getSourceRect` / `updateDrawMath` (L780-813, L1004-1029): the `TileSheets/crops` atlas maths and
 *     the forage-crop jitter. The shell's renderer paints one rectangle per phase instead, and this class
 *     keeps the phase row the atlas maths is keyed off ({@link Crop#visualPhase}), so swapping the sprite
 *     sheet in later is a renderer-side change only.
 *   - Every `NetField`, `[XmlElement]`, `SpriteBatch` and `Game1.*` call. `Game1.cropData` becomes
 *     {@link Crop.cropData}; `Game1.random` is not needed, because the only randomness in this file's
 *     half of the source is the wild-seed phase roll, which is not ported.
 *
 * Conventions (same as `GameLocation.js`): the source's literal 64 became `tileSize`, read from the
 * location; `update()`-style methods mutate state and the getters only read it.
 *
 * @module Crop
 */

import { SOURCE_TILE_SIZE } from '../constants.js';

/**
 * `Crop.finalPhaseLength` (L29): the sentinel appended to `phaseDays` after the data's own phases
 * (L263 in the constructor, L417 in `ResetPhaseDays`). It is the reason a fully grown crop stops
 * advancing: the final phase is "99999 days long", so `dayOfCurrentPhase` can never reach its own
 * limit and `currentPhase` never increments past the last index.
 */
export const FINAL_PHASE_LENGTH = 99999;

/**
 * `StardewValley.HarvestMethod` (L381-384). Only the two values the source branches on.
 */
export const HARVEST_METHOD = Object.freeze({
  GRAB: 'grab',
  SCYTHE: 'scythe',
});

/**
 * The `HoeDirt.state` value that means watered. `HoeDirt.dayUpdate` passes `state.Value` straight in
 * (HoeDirt.cs L926) and `newDay` compares it against the literal `1` (L840); the constant is here so the
 * comparison does not read as a magic number twice.
 */
const DIRT_WATERED = 1;

/**
 * The stand-in for `StardewValley.GameData.Crops.CropData`, i.e. one row of `Data/Crops` as read by
 * `Crop.GetData()` (L340-351). The shipped game data is content, and content is not in this repository,
 * so the composition root supplies the numbers — see `CROP_DATA` in `main.js`. Only the members this
 * port actually consults are listed.
 *
 * @typedef {Object} CropData
 * @property {number[]} [daysInPhase]     `DaysInPhase`: how many watered days each visual step takes.
 * @property {string} [harvestItemId]     `HarvestItemId`: the unqualified object ID it produces.
 * @property {number} [spriteIndex]       `SpriteIndex`: its row in `TileSheets/crops`.
 * @property {string[]} [seasons]         `Seasons`: the season names it may be grown in.
 * @property {number} [regrowDays]        `RegrowDays`: > 0 means it regrows after being picked (L394).
 * @property {boolean} [isRaised]         `IsRaised`: a trellis crop that blocks walking (L276).
 * @property {boolean} [isPaddyCrop]      `IsPaddyCrop`: watered by adjacent water, not by a can (L982).
 * @property {boolean} [needsWatering]    `NeedsWatering`: false grows in dry soil (L843).
 */

/**
 * A growing crop: the phase counter, the day counter inside that phase, and the day rollover that
 * advances them.
 */
export class Crop {
  /**
   * `Game1.cropData`, the loaded `Data/Crops` dictionary, as a plain table keyed by unqualified seed ID.
   * Assigned by whatever boots the game; {@link Crop.tryGetData} reads it the way `TryGetData` does.
   * @type {Record<string, CropData>}
   */
  static cropData = {};

  /**
   * `Crop.TryGetData(string seedId, out CropData data)` (L340-351) — the dictionary lookup, `false`
   * for an unknown seed.
   * @param {string|null} seedId @returns {CropData|null}
   */
  static tryGetData(seedId) {
    if (seedId == null) return null;
    return Crop.cropData[seedId] ?? null;
  }

  /**
   * `Crop.ResolveSeedId(string itemId, GameLocation location)` (L301-330) in the only part that is not
   * data-driven randomness: mixed-seed bags roll a season-specific seed here, and no bag exists in this
   * demo, so the seed ID passes through unchanged. The hook stays so the bags have somewhere to land.
   * @param {string} itemId @param {Object|null} [_location] @returns {string}
   */
  static resolveSeedId(itemId, _location = null) {
    return itemId;
  }

  /**
   * `Crop.IsInSeason(GameLocation location, string seedId)` (L367-378), the static overload.
   * @param {Object} location @param {string} seedId @returns {boolean}
   */
  static isInSeason(location, seedId) {
    if (location?.seedsIgnoreSeasonsHere?.() === true) return true;
    const season = location?.getSeason?.();
    if (season == null) return true; // see the instance method for why "no calendar" cannot reject
    return (Crop.tryGetData(seedId)?.seasons ?? []).includes(season);
  }

  /**
   * `Crop(string seedId, int tileX, int tileY, GameLocation location)` (L250-295).
   *
   * `data` is an optional override for the {@link Crop.cropData} lookup, so a test can build a crop
   * without populating a table. Passing `null` runs the source's own `TryGetData` branch, and passing
   * `null` *and* having no table entry lands on the source's error-crop branch (L288-292), where the
   * seed ID doubles as the harvest ID.
   *
   * @param {string} seedId              unqualified seed item ID, e.g. `'472'` for parsnip seeds
   * @param {number} [tileX] @param {number} [tileY]   the dirt's tile (`tilePosition`, L113)
   * @param {Object|null} [location]     the owning location (`currentLocation`, L133)
   * @param {CropData|null} [data]       pre-resolved row, bypassing {@link Crop.tryGetData}
   */
  constructor(seedId, tileX = 0, tileY = 0, location = null, data = null) {
    /** @type {number[]} `Crop.phaseDays` (L46). Days of moisture per visual step, sentinel last. */
    this.phaseDays = [];

    /** @type {number} `Crop.rowInSpriteSheet` (L50). Kept because `isWildSeedCrop` is a row test. */
    this.rowInSpriteSheet = 0;

    /**
     * `Crop.phaseToShow` (L53): `-1` means "draw my real phase"; wild seeds set a random 1..6 so a patch
     * of forage does not look like five copies of one plant (L865-868). The roll is not ported, so this
     * stays `-1` and {@link Crop#visualPhase} keeps using `currentPhase`.
     * @type {number}
     */
    this.phaseToShow = -1;

    /** @type {number} `Crop.currentPhase` (L56): index into {@link Crop#phaseDays}. */
    this.currentPhase = 0;

    /** @type {string} `Crop.indexOfHarvest` (L60): unqualified object ID this crop produces. */
    this.indexOfHarvest = '';

    /** @type {number} `Crop.dayOfCurrentPhase` (L63). Counts up while growing, down while regrowing. */
    this.dayOfCurrentPhase = 0;

    /** @type {string} `Crop.whichForageCrop` (L67). Forage crops only; empty for a sown crop. */
    this.whichForageCrop = '';

    /**
     * `Crop.fullyGrown` (L81). Read the source carefully here: this is **not** "has reached its final
     * phase". It is set only from `growCompletely` on a regrow crop (L461-464) and from `harvest` after a
     * pick (L743), so for a one-shot crop like parsnip it stays `false` forever and "ready to pick" is
     * decided by `currentPhase >= phaseDays.length - 1` instead (HoeDirt.cs L453). Here it means only
     * what it means there: a regrow crop that has been picked and is counting down.
     * @type {boolean}
     */
    this.fullyGrown = false;

    /** @type {boolean} `Crop.raisedSeeds` (L85): a trellis crop, which blocks walking. */
    this.raisedSeeds = false;

    /** @type {boolean} `Crop.dead` (L92): killed by {@link Crop#kill}. */
    this.dead = false;

    /** @type {boolean} `Crop.forageCrop` (L95): picked up rather than harvested from dirt. */
    this.forageCrop = false;

    /** @type {string} `Crop.netSeedIndex` (L99): the seed ID a regular crop was sown from. */
    this.seedIndex = '';

    /**
     * `Crop.tilePosition` (L113). Mirrored from the owning dirt by `HoeDirt`'s `tile` setter
     * (`HoeDirt.cs` L181-195), so nothing here is ever the only copy of the truth.
     * @type {{ x: number, y: number }}
     */
    this.tilePosition = { x: tileX | 0, y: tileY | 0 };

    /** @type {Object|null} `Crop.currentLocation` (L133). */
    this.currentLocation = location;

    /**
     * `Crop.Dirt` (L151): the soil holding this crop. The source assigns it from the dirt's crop-change
     * handler (HoeDirt.cs L258), which is `HoeDirt`'s `crop` setter in this port.
     * @type {Object|null}
     */
    this.dirt = null;

    /** @type {CropData|null} The resolved data row, or null when the seed is unknown (`IsErrorCrop`). */
    this._data = null;

    const resolved = Crop.resolveSeedId(seedId, location);
    const cropData = data === null || data === undefined ? Crop.tryGetData(resolved) : data;
    if (cropData) {
      // L262-266, L274, L276 — the data-driven setup. The wild-seed branch at L267-271 is not ported,
      // so every sown crop takes the `else` at L273-275 and records its seed ID.
      this.phaseDays.push(...(cropData.daysInPhase ?? []));
      this.phaseDays.push(FINAL_PHASE_LENGTH);
      this.rowInSpriteSheet = cropData.spriteIndex ?? 0;
      this.indexOfHarvest = cropData.harvestItemId == null ? '' : String(cropData.harvestItemId);
      this.seedIndex = resolved ?? '0';
      this.raisedSeeds = cropData.isRaised === true;
    } else {
      // L288-292: an unknown seed still makes a crop, which is how a mod's bad data shows up in game as
      // a plant that is instantly mature and produces itself. Preserved rather than guarded away.
      this.seedIndex = resolved ?? '0';
      this.indexOfHarvest = this.seedIndex;
    }
    this._data = cropData ?? null;
    // `flip.Value = Game1.random.NextBool()` (L293) is a sprite mirror, and `updateDrawMath(new
    // Vector2(tileX, tileY))` (L294) is the atlas maths; both go with the sprite sheets.
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** `Crop.GetData()` (L340-351): the data row, `null` for a seed the table does not know. */
  get data() {
    return this._data ?? Crop.tryGetData(this.seedIndex);
  }

  /** `Crop.IsErrorCrop()` (L397-408) in the one branch a non-forage crop can reach. */
  get isErrorCrop() {
    return this.forageCrop ? false : this.data == null;
  }

  /**
   * Whether this crop has reached its final phase. The source spells this out at L872, L929 and
   * HoeDirt.cs L453 as `currentPhase.Value >= phaseDays.Count - 1` — and note what it does for an
   * error crop, whose `phaseDays` is empty: `0 >= -1` is true, so an unknown seed is harvestable the
   * instant it is planted. That is the shipped behaviour, so it is the ported behaviour.
   */
  get isMature() {
    return this.currentPhase >= this.phaseDays.length - 1;
  }

  /**
   * Whether this crop may be picked right now: the three crop-side conditions of
   * `HoeDirt.readyForHarvest()` (HoeDirt.cs L453) read on this object, so the dirt and the plant's own art
   * cannot disagree. `!fullyGrown || dayOfCurrentPhase <= 0` is the regrow countdown; `isMature` is the
   * final phase; `!dead` excludes a plant killed by the season, which still draws but cannot be picked.
   *
   * Note what "ready" is *not*: for a one-shot crop it is simply the final phase, because `fullyGrown` is
   * never set there. The atlas calls the same state row 5 for a four-phase crop (see {@link
   * Crop#visualPhase}) and row 6 for a picked regrow crop.
   * @returns {boolean}
   */
  get readyToPick() {
    return (!this.fullyGrown || this.dayOfCurrentPhase <= 0) && this.isMature && !this.dead;
  }

  /**
   * `Crop.RegrowsAfterHarvest()` (L387-395).
   * @returns {boolean}
   */
  regrowsAfterHarvest() {
    return (this.data?.regrowDays ?? 0) > 0;
  }

  /**
   * `Crop.GetHarvestMethod()` (L381-384). The data's `HarvestMethod` is a string here rather than an
   * enum; anything that is not `'scythe'` behaves as `Grab`, which is the source's default.
   * @returns {'grab'|'scythe'}
   */
  harvestMethod() {
    return this.data?.harvestMethod === 'scythe' ? HARVEST_METHOD.SCYTHE : HARVEST_METHOD.GRAB;
  }

  /**
   * `Crop.IsInSeason(GameLocation)` (L355-362). Two differences from the source are the port's, not
   * the game's: the season is a string because no calendar is ported yet, and a location that cannot
   * name a season cannot be out of season — the source's `?? false` would kill every crop on a
   * location with no season data, which is every location until the calendar lands.
   * @param {Object} [location] @returns {boolean}
   */
  inSeason(location = this.currentLocation) {
    if (location?.seedsIgnoreSeasonsHere?.() === true) return true; // L357-360
    const season = location?.getSeason?.();
    if (season == null) return true;
    return (this.data?.seasons ?? []).includes(season); // L361
  }

  /**
   * `Crop.isPaddyCrop()` (L980-983).
   * @returns {boolean}
   */
  isPaddyCrop() {
    return this.data?.isPaddyCrop === true;
  }

  /**
   * `Crop.isWildSeedCrop()` (L995-1001). The source first checks that the crop is drawn from the shared
   * sheets (`overrideTexturePath` is null or the default crop sheet) and then tests sprite row 23. This
   * port has no per-crop texture override, so the row test is the whole answer — see `HoeDirt.js` for
   * the two call sites that keep it from being dead code.
   * @returns {boolean}
   */
  isWildSeedCrop() {
    return this.rowInSpriteSheet === 23;
  }

  /**
   * `Crop.shouldDrawDarkWhenWatered()` (L985-992): whether the watered tint applies. Paddy crops and
   * trellis crops are already dark enough.
   * @returns {boolean}
   */
  shouldDrawDarkWhenWatered() {
    if (this.isPaddyCrop()) return false;
    return this.raisedSeeds !== true;
  }

  /**
   * `Crop.Kill()` (L824-828): out of season, or killed by the hoe. A dead crop is still a crop — it
   * keeps drawing, and only a scythe or a hoe takes it away.
   */
  kill() {
    this.dead = true;
    this.raisedSeeds = false;
  }

  /**
   * `Crop.hitWithHoe(int xTile, int yTile, GameLocation location, HoeDirt dirt)` (L468-480).
   *
   * The whole method is one branch, and that is the surprise: a hoe does **not** clear an ordinary crop.
   * Only forage crop "2" — the giant-crop-style forage that lives in soil rather than on a plant — is
   * taken out, and it is taken out by resetting the dirt to dry (or watered, if it is raining *here*: this
   * one does not ask `isOutdoors`, unlike `GameLocation.makeHoeDirt` L13567, which does).
   *
   * Every other crop answers `false`, which is what makes `HoeDirt.performToolAction` (L743-750) skip
   * `destroyCrop` and `Hoe.DoFunction` (L71-73) keep the tile. The tilled soil a crop is taken out of also
   * survives: `performToolAction` returns `false` on that path too, so only the plant goes.
   *
   * Not ported: the `(O)829` item drop (L473, L476) — there is no inventory here, the caller awards the
   * harvest — the dust sprite (L474) and the `dirtyHit` sound (L475).
   *
   * @param {number} xTile @param {number} yTile the tile being swung at
   * @param {import('../locations/GameLocation.js').GameLocation} location the dirt's location
   * @param {import('../terrain/HoeDirt.js').HoeDirt} dirt the soil this crop stands in
   * @returns {boolean} true only for forage crop "2", which the caller then destroys (L749)
   */
  hitWithHoe(xTile, yTile, location, dirt) {
    if (this.forageCrop && this.whichForageCrop === '2') {
      if (dirt) dirt.state = location.isRainingHere() ? 1 : 0; // L472
      // L473-476: `ItemRegistry.Create("(O)829")`, the dust sprite, `playSound("dirtyHit")`,
      // `createItemDebris`. Item and audio, not ported.
      return true; // L477
    }
    return false; // L479 — the answer for every sown crop, dead or alive
  }

  /**
   * `Crop.ResetPhaseDays()` (L410-419): rebuild `phaseDays` from the data, sentinel included. Called
   * before `HoeDirt.applySpeedIncreases` shaves days off it, so fertilizer never compounds.
   */
  resetPhaseDays() {
    const data = this.data;
    if (!data) return;
    this.phaseDays.length = 0;
    this.phaseDays.push(...(data.daysInPhase ?? []));
    this.phaseDays.push(FINAL_PHASE_LENGTH);
  }

  /**
   * `Crop.growCompletely()` (L457-466): jump to the last phase. Used by fertilizer-free instant growth
   * in the source (`instantGrow` on `HoeDirt`), and by this project's tests to set up a mature crop.
   */
  growCompletely() {
    this.currentPhase = this.phaseDays.length - 1;
    this.dayOfCurrentPhase = 0;
    if (this.regrowsAfterHarvest()) {
      this.fullyGrown = true; // L461-464: only a regrow crop is ever "fully grown"
    }
  }

  // -------------------------------------------------------------------------
  // The day rollover
  // -------------------------------------------------------------------------

  /**
   * `Crop.newDay(int state)` (L830-914) — one night of growth, called by `HoeDirt.dayUpdate` with the
   * dirt's `state` (HoeDirt.cs L926). Read it as the source reads it:
   *
   *   1. L835-839: outdoors, and either dead or out of season, kills the crop and the night is over.
   *   2. L840-847: the dirt is dry, and the crop needs water, so nothing grows. The source jumps to its
   *      `IL_01f4` label, which is the "still, decide whether it just matured" tail; the compiler put
   *      the label after the maths, so a dry day simply skips the counters.
   *   3. L848-855: count up the days spent in this phase, clamped to the phase's own length — or count
   *      *down* if this is a regrow crop waiting to be picked again.
   *   4. L856-860: once the counter reaches the phase's length, take the phase step and reset the
   *      counter. `Math.Min(count - 1, currentPhase)` is what stops an already-mature crop from being
   *      counted against an out-of-range phase.
   *   5. L861-864: a phase of zero days or less is not a phase, so skip straight through those.
   *
   * The `Math.Min` at L850 and the index at L856 are the same expression on the same, not-yet-advanced
   * `currentPhase`, which is why this port reads it into `limit` once.
   *
   * @param {number} state `HoeDirt.state` of the dirt this crop is in; 1 means watered (L840).
   * @returns {void}
   */
  newDay(state) {
    const environment = this.currentLocation;
    const outdoors = environment?.isOutdoors ?? true;
    if (outdoors && (this.dead || !this.inSeason(environment))) {
      this.kill(); // L837
      return;
    }

    if (state !== DIRT_WATERED) {
      // L842-846: no data, or data that says it needs water, and the dry dirt ends the night. A crop
      // whose data says `needsWatering: false` falls through and grows in dry soil.
      const data = this.data;
      if (!data || data.needsWatering !== false) return;
    }

    const lastIndex = Math.max(0, Math.min(this.phaseDays.length - 1, this.currentPhase));
    const limit = this.phaseDays.length > 0 ? this.phaseDays[lastIndex] : 0; // L850, L856

    if (!this.fullyGrown) {
      this.dayOfCurrentPhase = Math.min(this.dayOfCurrentPhase + 1, limit); // L850
    } else {
      this.dayOfCurrentPhase -= 1; // L854: the regrow countdown; <= 0 means it is pickable again
    }

    if (this.dayOfCurrentPhase >= limit && this.currentPhase < this.phaseDays.length - 1) {
      this.currentPhase += 1; // L858
      this.dayOfCurrentPhase = 0; // L859
    }

    while (
      this.currentPhase < this.phaseDays.length - 1 &&
      this.phaseDays.length > 0 &&
      this.phaseDays[this.currentPhase] <= 0
    ) {
      this.currentPhase += 1; // L861-864
    }

    // L865-869 is the wild-seed `phaseToShow` roll and `TryGrowGiantCrop`. L872-912 is the matured tail:
    // forage spawning, the `cropMatured_<id>` farmer dialogue, and the fairy-rose flag. All three are
    // data-driven edge cases around the growth maths, so they are not translated here.
  }

  // -------------------------------------------------------------------------
  // State the renderer reads (porting Rule 6: this class holds no pixels)
  // -------------------------------------------------------------------------

  /**
   * Pixels per tile, read from the location the same way `GameLocation.js` reads it: the source
   * multiplies tile coordinates by its literal 64 (Crop.cs L474), this project runs 16.
   * @returns {number}
   */
  get tileSize() { // audit-ignore-citation: host-space helper, no C# counterpart
    return this.currentLocation?.tileSize ?? SOURCE_TILE_SIZE;
  }

  /**
   * The visual step the spritesheet row is chosen from. The source inlines this twice — L812 for
   * `getSourceRect` and L1025 for `coloredSourceRect` — as
   * `!fullyGrown ? (effectivePhase + 1) : (dayOfCurrentPhase <= 0 ? 6 : 7)`, where the effective phase
   * is `phaseToShow` when a wild seed has rolled one. `+1` is the atlas's own offset: row 0 is the empty
   * tile, so a phase-0 crop draws at row 1.
   *
   * Note that 6 and 7 both require `fullyGrown`, which a one-shot crop never reaches — a mature parsnip
   * draws at `phaseDays.length` (row 5 for a four-phase crop), not row 6. Rows 6/7 are the regrow crop's
   * two states: ready to pick, and picked while the regrow countdown runs. "Ready" on any crop is
   * {@link Crop#readyToPick}, not a row number, which is why the shell's renderer asks for the flag.
   *
   * The source's `number % 2` term — two alternating seed appearances at phase 0 — is the per-tile sprite
   * variant `getSourceRect(int number)` receives from the tile hash, and is not ported.
   *
   * @returns {number} 0..7
   */
  get visualPhase() {
    if (!this.fullyGrown) {
      const phase = this.phaseToShow !== -1 ? this.phaseToShow : this.currentPhase;
      return phase + 1;
    }
    return this.dayOfCurrentPhase <= 0 ? 6 : 7;
  }

  /** @returns {string} A short description for logs and the HUD's tile readout. */
  toString() { // audit-ignore-citation: debug helper, no C# counterpart
    return `[Crop ${(this.seedIndex || this.indexOfHarvest) + ''} phase ${this.currentPhase}/${
      Math.max(0, this.phaseDays.length - 1)
    } day ${this.dayOfCurrentPhase}${this.isMature ? ' mature' : ''}${this.dead ? ' dead' : ''}]`;
  }
}

export default Crop;
