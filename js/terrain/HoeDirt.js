/**
 * HoeDirt.js — Phase 5: Farming Mechanics.
 *
 * A translation of `StardewValley.TerrainFeatures/HoeDirt.cs` into a `TerrainFeature` this project can
 * actually put in `GameLocation.terrainFeatures`. Tilled soil is the pivot of the whole farm loop: the
 * hoe makes it, the can wets it, seeds go into it, and every morning it decides whether the crop inside
 * it grew (`HoeDirt.dayUpdate`, L908-940) before telling the dirt to dry out.
 *
 * `TerrainFeature.cs` is 171 lines of virtuals. This class does not inherit from a JS base class because
 * there is nothing to share yet — `Tree.js` and `Grass.js` are the other subclasses and they do not exist
 * here — so it implements the base contract directly, the same way `FarmProp` in `main.js` implements
 * `GameLocation`'s `CollidableEntity` typedef: `getBoundingBox` (L90-94), `isPassable` (L107-110),
 * `doCollisionAction` (L118-120, omitted — see below), `tickUpdate` (L132-135), `dayUpdate` (L137-139),
 * `seasonUpdate` (L144-147) and `performUseAction` (L122-125). The base's `draw` (L159-161) is not
 * ported: porting Rule 6 ("state, never pixels") keeps rendering in the shell's `SceneRenderer`, which
 * reads `state`/`crop`/`tile`/`tileSize` and paints `DrawOptimized`'s two depths itself. When the other
 * features land, extracting that shared surface into `TerrainFeature.js` is a move, not a rewrite.
 *
 * What is ported:
 *   1. The three pieces of state that matter: `state` (L117) for watered vs dry, `fertilizer` (L122), and
 *      the `crop` reference (L197-207) — including the propagation the source does from its crop-change
 *      handler (L252-262), which is what keeps a `Crop` pointed at the dirt, location and tile that own it.
 *   2. `dayUpdate()` (L908-940): paddy water check, `crop.newDay(state)`, winter kill, and the moisture
 *      decay that a fertilizer's water-retention chance can override.
 *   3. The *rules* behind `DrawOptimized` (L998-1030) — the watered overlay, the fertilizer mark, the
 *      `HIDDEN` skip, and the crop's seed-stage tint — live on this class as state (`state`,
 *      `hasFertilizer()`, the `crop` link); the shell's `SceneRenderer` paints them at the two depths the
 *      source gave them (soil at the ground, crop at actor depth).
 *   4. The small queries everything else asks: `isWatered` (L377-380), `needsWatering` (L366-373),
 *      `readyForHarvest` (L451-462), `isPassable` (L442-449), `getBoundingBox` (L324-328), and the
 *      fertilizer rule/effect table (L1033-1125).
 *   5. `performToolAction(tool, damage, tileLocation)` (L674-770) — the answer a swing gets back from the
 *      soil. It is the reason a watering can never touches `state` itself, the reason the pickaxe is the
 *      only tool that removes a dirt, and the reason a hoe leaves both the dirt and its crop alone.
 *
 * Deliberately NOT ported (each is called out again where the source line would have been):
 *   - The scythe arm of `performToolAction` (L696-737): `crop.harvest` and the forage drop it wraps. The
 *     branch is marked where it would run; no scythe tool exists yet, and `Crop.harvest` needs an inventory.
 *   - The neighbor mask, `drawGuide` and `sourceRectPosition` (L114, L137-160, L382-440, L1380-1440): the
 *     fifteen-case atlas index that joins adjacent tilled tiles into one continuous field of furrows. Its
 *     job is cosmetic continuity, and `GameLocation` has no neighbor queries to feed it.
 *   - `lightTexture` / `darkTexture` / `snowTexture` and the location tests that pick between them
 *     (L106-110, L1006-1010), plus the fall/greenhouse `c` tint (L133, L936-957): seasonal sprite
 *     overrides. The dirt is two flat colours here.
 *   - `shake` and the `NeedsUpdate` shake decay (L124-130, L330-363, L820-860), so `doCollisionAction`
 *     (L330-351) has nothing to do and is left out entirely: the source's version is a rustle sound plus a
 *     crop wobble. Its `temporarySpeedBuff = -1` side effect is the one real rule in there, and it goes
 *     back in with the animation it was tied to.
 *   - The paddy *water* rule beyond the check: `paddyWaterCheck` is ported (L875-906), but it asks
 *     `location.isWaterTile` (L897), which the base `GameLocation.js` answers `false` for until water
 *     gets tile properties, so a paddy crop only waters itself in a location that overrides it.
 *   - Every `NetField`, `fieldChangeVisibleEvent`, `[XmlElement]`, `SpriteBatch`, `TemporaryAnimatedSprite`
 *     and `Game1.*` call, `queuedActions` (L135), `initialize` (L279-320) and `OnAdded` (L770-ish).
 *
 * Conventions (same as `GameLocation.js` / `Crop.js`): the source's literal 64 became `tileSize`, read
 * from the location; rectangles are `{ x, y, width, height }` in world pixels with exclusive right and
 * bottom edges; methods mutate state, and only the shell's renderer reads it.
 *
 * @module HoeDirt
 */

import { SOURCE_TILE_SIZE } from '../constants.js';
import { Crop, FINAL_PHASE_LENGTH } from '../crops/Crop.js';

/**
 * `HoeDirt.state` (L117). Two of these are real states; the third is a flag with a state's datatype.
 *
 * `HIDDEN` is the one to understand before touching this table. Nothing in the shipped code sets it (it
 * is set by `MuseumHutch`-style mods and by the `instantGrow` seed-stone path), and it means "this is not
 * visible dirt, only its crop is": `DrawOptimized` returns before drawing anything if the state is 2
 * (L1002), and `tickUpdate` answers "remove me" once such a dirt loses its crop (L856-860). Ported
 * because both of those branches are load-bearing and would otherwise read as bugs.
 */
export const DIRT_STATE = Object.freeze({
  DRY: 0,
  WATERED: 1,
  HIDDEN: 2,
});

/**
 * `HoeDirtFertilizerApplyStatus` (`StardewValley.TerrainFeatures/HoeDirtFertilizerApplyStatus.cs`), the
 * reason `checkApplyFertilizerRules` said no (L1051-1067).
 */
export const FERTILIZER_STATUS = Object.freeze({
  OKAY: 'okay',
  HAS_ANOTHER: 'hasAnotherFertilizer',
  HAS_THIS: 'hasThisFertilizer',
  CROP_SPROUTED: 'cropAlreadySprouted',
});

/**
 * The fertilizer item IDs, from L70-102 and the three effect switches at L1070-1125. The source lists
 * every ID twice in each switch (once bare, once `"(O)"` qualified); here the lookup normalises the
 * qualifier, so each ID appears once.
 */
export const FERTILIZER_EFFECTS = Object.freeze({
  368: Object.freeze({ quality: 1 }), // fertilizerLowQualityID (L70)
  369: Object.freeze({ quality: 2 }), // fertilizerHighQualityID (L72)
  919: Object.freeze({ quality: 3 }), // fertilizerDeluxeQualityID (L84)
  465: Object.freeze({ speed: 0.1 }), // basicFertilizer speed tier (L1074-1076)
  466: Object.freeze({ speed: 0.25 }),
  918: Object.freeze({ speed: 0.33 }),
  370: Object.freeze({ retention: 0.33 }), // water retention (L1093-1101)
  371: Object.freeze({ retention: 0.66 }),
  920: Object.freeze({ retention: 1 }),
});

/**
 * The fertilizer IDs that cannot be added after the crop has sprouted (L1062). These are the *qualified*
 * forms, which is what the source compares against.
 */
export const SPROUT_LIMITED_FERTILIZERS = Object.freeze(['(O)368', '(O)369']);

/**
 * The `t is Pickaxe` / `t is Hoe` / `t is WateringCan` type tests of {@link HoeDirt#performToolAction}.
 * A nominal check on `Tool.toolType` stands in for them instead of `instanceof`, because `Tool.js` resolves
 * `makeHoeDirt` out of this module and importing it back would be an import cycle. Anything that answers
 * with a `toolType` is a tool; a tool subclass that forgets to declare one is still recognised by the class
 * name it inherited.
 *
 * @param {Object|null} tool the tool swinging at this dirt, or `null` for an explosion
 * @param {string} typeName one of `'Tool'`, `'Hoe'`, `'Pickaxe'`, `'WateringCan'`
 * @returns {boolean}
 */
function isKindOf(tool, typeName) {
  if (tool == null) return false;
  if (typeof tool.toolType === 'string') return tool.toolType === typeName;
  return tool.constructor?.name === typeName;
}

/**
 * The dirt palette lives in the host's theme registry (`themeRegistry.js`), not here: porting Rule 6
 * keeps colours out of the simulation, and the renderer is the only reader. The source anchors the
 * values — `dry` / `watered` stand in for the two flat `tilesoil` sprites (L1015-1019), `furrow` and
 * `highlight` are the lines that make a 16 px square read as worked ground, `seedlingTint` is the
 * darker seed stage from L1028 (`new Color(180, 100, 200) * 1f`), and `fertilizer` stands in for
 * `GetFertilizerSourceRect`'s atlas patch (L1128+).
 */

/**
 * `ItemRegistry.QualifyItemId` for the one item class this file deals with. Object IDs are `"(O)465"`.
 * @param {string|null} itemId @returns {string|null}
 */
function qualifyObjectId(itemId) {
  if (itemId == null) return null;
  const id = String(itemId);
  if (id.startsWith('(')) return id;
  return /^\d+$/.test(id) ? `(O)${id}` : id;
}

/** Strips a `(O)`-style qualifier so one table can answer for both forms the source's switches list. */
function fertilizerKey(fertilizerId) {
  if (fertilizerId == null) return null;
  return String(fertilizerId).replace(/^\(\w+\)/, '');
}

/**
 * `Random.NextBool(double chance)` — the extension the source calls at L932.
 * @param {() => number} random @param {number} chance 0..1
 */
function nextBool(random, chance) {
  return chance > 0 && random() < chance;
}

/**
 * Tilled, plantable, waterable soil — and the only thing on the farm that owns a `Crop`.
 * `HoeDirt.cs L18` (`public class HoeDirt : TerrainFeature`).
 */
export class HoeDirt {
  /**
   * Both of the source's non-default constructors in one: `HoeDirt(int startingState, GameLocation
   * location = null)` (L224-233) and `HoeDirt(int startingState, Crop crop)` (L235-240). The second is
   * the `options.crop` of this one, because JavaScript has one constructor.
   *
   * `loadSprite()` (L216) and `populateDrawGuide()` (L217-220) have no counterpart: the dirt is two
   * rectangles, and the draw guide is the neighbor-joining atlas index that is not ported.
   *
   * @param {number} [startingState] `state.Value` (L117), usually `DIRT_STATE.DRY` or `WATERED`
   * @param {Object|null} [location] the location that will hold this dirt
   * @param {Object} [options]
   * @param {Crop|null} [options.crop] an already-built crop to plant straight away (L235-240)
   * @param {string|null} [options.fertilizer] `fertilizer.Value` (L122)
   */
  constructor(startingState = DIRT_STATE.DRY, location = null, options = {}) {
    /**
     * `HoeDirt.state` (L117): 0 dry, 1 watered, 2 hidden. The watering can sets 1
     * (`performToolAction` L687) and `dayUpdate` sets it back to 0 unless something keeps it wet.
     * @type {number}
     */
    this.state = startingState | 0;

    /**
     * `HoeDirt.fertilizer` (L122): the qualified or unqualified item ID of the fertilizer on this dirt, or
     * `null`/`'0'` for none. Read it through {@link HoeDirt#hasFertilizer} and the three effect getters,
     * never directly — the `'0'` case is why (L1033-1040).
     * @type {string|null}
     */
    this.fertilizer = options.fertilizer ?? null;

    /**
     * `HoeDirt.nearWaterForPaddy` (L142): the paddy check's cache. `-1` means "not checked", 0 "no", 1
     * "yes", so the three-state value is load-bearing, not a boolean.
     * @type {number}
     */
    this.nearWaterForPaddy = -1;

    /**
     * `TerrainFeature.NeedsUpdate` (L60-74), the flag that keeps a feature in `_activeTerrainFeatures`.
     * The source's setter subscribes/unsubscribes it through `UpdateTerrainFeatureUpdateSubscription`;
     * `GameLocation.updateTerrainFeatures` walks every feature instead, so this is a plain field and
     * nothing reads it. Kept because `shake()` (L353-363) is the only writer and it is not ported.
     * @type {boolean}
     */
    this.needsUpdate = true;

    /** `TerrainFeature.isTemporarilyInvisible` (L22), which `isPassable` answers with (L109). @type {boolean} */
    this.isTemporarilyInvisible = false;

    /** `TerrainFeature.Tile` (L33), in tile coordinates. @type {{ x: number, y: number }} */
    this._tile = { x: 0, y: 0 };

    /** @type {Object|null} `TerrainFeature.Location` (L29). */
    this._location = null;

    /** @type {Crop|null} `HoeDirt.netCrop` (L112), behind the `crop` accessor (L197-207). */
    this._crop = null;

    if (location) this.location = location; // L228-232
    if (options.crop) this.crop = options.crop; // L235-240
  }

  // -------------------------------------------------------------------------
  // Ownership. The source keeps a crop's location and tile mirrored from the dirt through NetField
  // handlers (L164-195, L252-262); here the same links are plain accessors.
  // -------------------------------------------------------------------------

  /** `TerrainFeature.Location` (L29). @returns {Object|null} */
  get location() {
    return this._location;
  }

  /**
   * Setting the location moves the crop with it (`HoeDirt.cs` L170-177).
   * @param {Object|null} value
   */
  set location(value) {
    this._location = value;
    if (this._crop) this._crop.currentLocation = value;
  }

  /** `TerrainFeature.Tile` (L33). @returns {{ x: number, y: number }} */
  get tile() {
    return this._tile;
  }

  /**
   * Setting the tile moves the crop with it — `netCrop.Value.tilePosition = value` (L189-194) — so a
   * `Crop` can never end up pointing at the tile its dirt no longer occupies.
   * @param {{ x: number, y: number }} value
   */
  set tile(value) {
    this._tile = { x: value.x | 0, y: value.y | 0 };
    if (this._crop) this._crop.tilePosition = this._tile;
  }

  /** `HoeDirt.crop` (L197-207): the crop planted here, or null. @returns {Crop|null} */
  get crop() {
    return this._crop;
  }

  /**
   * The dirt's crop-change handler (`HoeDirt.cs` L252-262) is a `NetRef.fieldChangeVisibleEvent` there
   * because the game needs multiplayer to tell it when the value changed. The work it does is not about
   * multiplayer at all, and it is the reason `dirt.crop = new Crop(...)` is enough to plant something:
   *   - `nearWaterForPaddy = -1` (L254), so the paddy cache is rebuilt for the new crop;
   *   - `crop.Dirt = this` (L258) and `crop.currentLocation = Location` (L259);
   *   - `crop.updateDrawMath(Tile)` (L260) — in this port the renderer reads the tile as it paints, so
   *     the tile mirror on the setter below replaces it.
   * `updateNeighbors()` (L255) is the un-ported neighbor mask.
   *
   * @param {Crop|null} value
   */
  set crop(value) {
    this._crop = value ?? null;
    this.nearWaterForPaddy = -1;
    if (this._crop) {
      this._crop.dirt = this;
      this._crop.currentLocation = this._location;
      this._crop.tilePosition = this._tile;
    }
  }

  /**
   * `TerrainFeature.OnAddedToLocation(GameLocation, Vector2)` (L112-116), called by
   * `GameLocation.OnTerrainFeatureAdded` (L1297-1318 of the source, and `setTerrainFeature` here). It is
   * the only supported way to place a feature: the setter side of `Location`/`Tile` is what makes the crop
   * follow.
   * @param {Object} location @param {{ x: number, y: number }} tile
   */
  onAddedToLocation(location, tile) {
    this.location = location;
    this.tile = tile;
  }

  /**
   * Pixels per tile: the source multiplies tiles by its literal 64 (HoeDirt.cs L327, the bounding
   * box), Harvest Hollow runs 16. Read from the location, because the dirt belongs to one and should
   * not get to disagree with it.
   * @returns {number}
   */
  get tileSize() { // audit-ignore-citation: host-space helper, no C# counterpart
    return this.location?.tileSize ?? SOURCE_TILE_SIZE;
  }

  /**
   * The nominal stand-in for `feature is HoeDirt`, which is what `GameLocation.isTileHoeDirt`
   * (GameLocation.cs L7478-7481) asks, and the same question `canItemBePlacedHere` poses at L13298 before it
   * lets an object down on soil. `GameLocation.js` cannot import this module to run `instanceof` — `Tool.js`
   * already resolves `makeHoeDirt` out of here, so the terrain layer would form a cycle — and a tag is also
   * what the source's own question sounds like.
   *
   * @returns {boolean}
   */
  get isHoeDirt() {
    return true;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  /** `HoeDirt.getBoundingBox()` (L324-328): the whole tile, in world pixels. */
  getBoundingBox() {
    const size = this.tileSize;
    return { x: this._tile.x * size, y: this._tile.y * size, width: size, height: size };
  }

  /** `TerrainFeature.getRenderBounds()` (L96-99): the dirt never leans outside its tile. */
  getRenderBounds() {
    return this.getBoundingBox();
  }

  /**
   * `HoeDirt.isPassable(Character)` (L442-449). Dirt you can walk on — except a trellis crop, which is a
   * physical object standing in the tile. The source's `c is JunimoHarvester` becomes the duck-typed
   * marker, because importing the character classes here would invert the dependency.
   * @param {Object|null} [character] @returns {boolean}
   */
  isPassable(character = null) {
    if (this._crop?.raisedSeeds === true) return character?.isJunimoHarvester === true;
    return true;
  }

  /** `HoeDirt.isWatered()` (L377-380). */
  isWatered() {
    return this.state === DIRT_STATE.WATERED;
  }

  /**
   * `HoeDirt.needsWatering()` (L366-373): whether the crop in here will fail to grow without water. Note
   * that a *ready* crop does not need watering — unless it is a regrow crop, which is always thirsty.
   * @returns {boolean}
   */
  needsWatering() {
    const crop = this._crop;
    if (crop && (!this.readyForHarvest() || crop.regrowsAfterHarvest())) {
      return crop.data?.needsWatering ?? true;
    }
    return false;
  }

  /**
   * `HoeDirt.readyForHarvest()` (L451-462), the canonical "can I pick this?" test. The three crop-side
   * conditions of L453 live on {@link Crop#readyToPick} so the plant's own art agrees with the dirt's
   * answer; what stays here is the forage-crop exception the source adds underneath them.
   * @returns {boolean}
   */
  readyForHarvest() {
    const crop = this._crop;
    if (!crop?.readyToPick) return false; // L453
    if (crop.forageCrop) return crop.whichForageCrop !== '2'; // L455-458: ginger stays on the ground
    return true;
  }

  /** `HoeDirt.hasPaddyCrop()` (L864-871). */
  hasPaddyCrop() {
    return this._crop ? this._crop.isPaddyCrop() : false;
  }

  // -------------------------------------------------------------------------
  // Fertilizer
  // -------------------------------------------------------------------------

  /** `HoeDirt.HasFertilizer()` (L1033-1040). Note the explicit `'0'`: an empty slot is stored as one. */
  hasFertilizer() {
    return this.fertilizer != null && this.fertilizer !== '0';
  }

  /** The effect row for whatever is on this dirt, or an empty object for none. */
  get _fertilizerEffects() {
    return FERTILIZER_EFFECTS[fertilizerKey(this.fertilizer)] ?? {};
  }

  /** `HoeDirt.GetFertilizerSpeedBoost()` (L1070-1086): fraction of the crop's total days to shave off. */
  getFertilizerSpeedBoost() {
    return this._fertilizerEffects.speed ?? 0;
  }

  /**
   * `HoeDirt.GetFertilizerWaterRetentionChance()` (L1089-1105): the chance this dirt stays watered
   * through a dry night. `dayUpdate` rolls it (L932) and it is the only reason that method needs a RNG.
   * @returns {number} 0..1
   */
  getFertilizerWaterRetentionChance() {
    return this._fertilizerEffects.retention ?? 0;
  }

  /** `HoeDirt.GetFertilizerQualityBoostLevel()` (L1109-1125): 0..3, spent at harvest time. */
  getFertilizerQualityBoostLevel() {
    return this._fertilizerEffects.quality ?? 0;
  }

  /** `HoeDirt.CanApplyFertilizer` (L1044-1047). */
  canApplyFertilizer(fertilizerId) {
    return this.checkApplyFertilizerRules(fertilizerId) === FERTILIZER_STATUS.OKAY;
  }

  /**
   * `HoeDirt.CheckApplyFertilizerRules` (L1051-1067). Both the "another fertilizer is already here" and
   * "this one already is" answers exist so the caller can show the right message instead of a generic no.
   * @param {string} fertilizerId @returns {string} one of {@link FERTILIZER_STATUS}
   */
  checkApplyFertilizerRules(fertilizerId) {
    if (this.hasFertilizer()) {
      const qualified = qualifyObjectId(fertilizerId);
      if (qualified !== qualifyObjectId(this.fertilizer)) return FERTILIZER_STATUS.HAS_ANOTHER;
      return FERTILIZER_STATUS.HAS_THIS;
    }
    // L1062: basic and quality fertilizer have to go on before the seed sprouts; deluxe does not.
    if (this._crop && this._crop.currentPhase !== 0 && SPROUT_LIMITED_FERTILIZERS.includes(qualifyObjectId(fertilizerId))) {
      return FERTILIZER_STATUS.CROP_SPROUTED;
    }
    return FERTILIZER_STATUS.OKAY;
  }

  // -------------------------------------------------------------------------
  // Planting
  // -------------------------------------------------------------------------

  /**
   * `HoeDirt.plant(string itemId, Farmer who, bool isFertilizer)` (L522-601).
   *
   * The source spends most of its length on things a click has to say: `CheckItemPlantRules` and
   * `CanPlantSeedsHere` read `Data/Objects` and location data to decide whether this seed may go in this
   * place, and each failure path loads a string and calls `Game1.showRedMessage`. None of that is here —
   * those are rule tables for content this project does not carry. What is kept is the part that decides
   * the crop itself: resolve the seed, check it has seasons, check the season, build the `Crop`, apply the
   * fertilizer's speed boost, and let a paddy crop auto-water from nearby water.
   *
   * @param {string} itemId the seed's item ID (or a fertilizer's, with `isFertilizer`)
   * @param {Object|null} [who] the farmer sowing; only `who.professions` is read (L611-629)
   * @param {boolean} [isFertilizer] false sows a seed, true applies fertilizer (L525-535)
   * @returns {boolean} true when the dirt changed
   */
  plant(itemId, who = null, isFertilizer = false) {
    const location = this._location;

    if (isFertilizer) {
      if (!this.canApplyFertilizer(itemId)) return false;
      this.fertilizer = qualifyObjectId(itemId) ?? itemId; // L531
      this.applySpeedIncreases(who); // L532
      return true; // L533 is `location.playSound("dirtyHit")`
    }

    const seedId = Crop.resolveSeedId(itemId, location); // L538
    const data = Crop.tryGetData(seedId); // L539
    const seasons = data?.seasons;
    if (!data || !seasons || seasons.length === 0) return false; // L539-542

    // L543-576: the location's own plant rules. Not ported (see the method header).
    // L577: indoor pot, or a location whose seeds ignore seasons, or a crop whose seasons name this
    // season. A location with no calendar cannot name a season, so it cannot refuse — same reasoning as
    // `Crop#inSeason`.
    const season = location?.getSeason?.();
    const indoorPot = location?.getObjectAt?.(this._tile.x, this._tile.y)?.isIndoorPot === true; // L543-544
    if (!(indoorPot || location?.seedsIgnoreSeasonsHere?.() === true || season == null || seasons.includes(season))) {
      return false;
    }

    const tile = this._tile;
    this.crop = new Crop(seedId, tile.x, tile.y, location, data); // L579
    // L580-585 are the trellis sound, `dirtyHit`, and `Game1.stats.SeedsSown++`.
    this.applySpeedIncreases(who); // L586
    this.nearWaterForPaddy = -1; // L587
    if (this.hasPaddyCrop() && this.paddyWaterCheck()) {
      // L588-592: a paddy crop planted next to water starts watered. `updateNeighbors()` is not ported.
      this.state = DIRT_STATE.WATERED;
    }
    return true;
  }

  /**
   * `HoeDirt.applySpeedIncreases(Farmer who)` (L603-648). Fertilizer and the Farming level-10 profession
   * and the paddy bonus all shorten the crop's `phaseDays`, and they do it *proportionally*: total up the
   * crop's days, take the boost as a percentage, then subtract that many days one at a time across the
   * phases, up to three passes, never touching the first phase down to 0 days or the 99999 sentinel.
   *
   * It rebuilds `phaseDays` from the data first (L615), which is what stops two calls from compounding —
   * so a crop that has already been shortened by one pass is reset before the next is measured.
   *
   * @param {Object|null} [who] the farmer; `who.professions` may include 5 (Farming level 10)
   * @returns {boolean} true when at least one day was removed
   */
  applySpeedIncreases(who = null) {
    if (!this._crop) return false; // L605-608
    const paddyBonus = this._location != null && this.paddyWaterCheck(); // L609
    const fertilizerSpeedBoost = this.getFertilizerSpeedBoost(); // L610
    const hasProfession = who?.professions?.includes?.(5) === true; // L611

    if (!(fertilizerSpeedBoost !== 0 || hasProfession || paddyBonus)) return false; // L611-614

    const crop = this._crop;
    crop.resetPhaseDays(); // L615

    let totalDays = 0; // L616-620: the sentinel is excluded — only real growing days count
    for (let i = 0; i < crop.phaseDays.length - 1; i++) {
      totalDays += crop.phaseDays[i];
    }

    let speedIncrease = fertilizerSpeedBoost; // L621-629
    if (paddyBonus) speedIncrease += 0.25;
    if (hasProfession) speedIncrease += 0.1;

    let daysToRemove = Math.ceil(totalDays * speedIncrease); // L630
    let tries = 0; // L631-647
    let removed = 0;
    while (daysToRemove > 0 && tries < 3) {
      for (let j = 0; j < crop.phaseDays.length; j++) {
        // L636: `j > 0 || phaseDays[j] > 1` keeps the first phase at least one day long, and the two
        // value guards leave the sentinel and any already-zero phase alone.
        if ((j > 0 || crop.phaseDays[j] > 1) && crop.phaseDays[j] !== FINAL_PHASE_LENGTH && crop.phaseDays[j] > 0) {
          crop.phaseDays[j] -= 1;
          daysToRemove -= 1;
          removed += 1;
        }
        if (daysToRemove <= 0) break;
      }
      tries += 1;
    }
    return removed > 0;
  }

  /**
   * `HoeDirt.destroyCrop(bool showAnimation)` (L650-672): take the crop out of the dirt, leaving the dirt
   * itself tillable and re-plantable. The `showAnimation` branch is a `TemporaryAnimatedSprite` plus a
   * sound — the dirt puff the brief told us to skip — so the parameter survives and does nothing.
   *
   * @param {boolean} [_showAnimation] L651
   * @returns {boolean} true when there was a crop to remove
   */
  destroyCrop(_showAnimation = false) {
    const hadCrop = this._crop != null;
    this.crop = null; // the accessor also clears the paddy cache, as L667 does
    // L653-665 are the sprite and sound; L668-671 call `updateNeighbors()`, which is not ported.
    return hadCrop;
  }

  // -------------------------------------------------------------------------
  // Water
  // -------------------------------------------------------------------------

  /**
   * `HoeDirt.paddyWaterCheck(bool forceUpdate)` (L875-906). Paddy crops (rice, taro) count as watered if
   * any water tile is within three tiles in any direction, and the answer is cached in
   * `nearWaterForPaddy` because it is asked every tick and once per day.
   *
   * The check bottomed out is `location.isWaterTile` (L897), which `GameLocation.js` does not implement —
   * water is a `WaterManager` question, deferred. So this returns false for now, exactly as it would for a
   * farm with no water in range, and the cache keeps the same three states.
   *
   * @param {boolean} [forceUpdate] L875: ignore the cache and re-scan the map.
   * @returns {boolean}
   */
  paddyWaterCheck(forceUpdate = false) {
    if (!forceUpdate && this.nearWaterForPaddy >= 0) return this.nearWaterForPaddy === 1; // L877-880
    if (!this.hasPaddyCrop()) {
      this.nearWaterForPaddy = 0; // L881-885
      return false;
    }
    if (this._location?.getObjectAt?.(this._tile.x, this._tile.y)?.isIndoorPot === true) {
      this.nearWaterForPaddy = 0; // L887-891: a garden pot has no surrounding ground to flood
      return false;
    }
    const range = 3; // L892-903
    for (let x = -range; x <= range; x++) {
      for (let y = -range; y <= range; y++) {
        if (this._location?.isWaterTile?.(this._tile.x + x, this._tile.y + y) === true) {
          this.nearWaterForPaddy = 1;
          return true;
        }
      }
    }
    this.nearWaterForPaddy = 0; // L904-905
    return false;
  }

  // -------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------

  /**
   * The day rollover: `HoeDirt.dayUpdate()` (L908-940), called by `GameLocation.dayUpdate` for every
   * feature in the location (GameLocation.cs L5076-5089). Four steps, in the source's order:
   *
   *   1. L912-923: a paddy crop gets its water from adjacent water instead of a can, so if that check
   *      passes the dirt waters itself before the crop is asked about growth.
   *   2. L924-931: `crop.newDay(state)` — the dirt's state is the crop's whole input — and then the
   *      winter rule: an outdoor, in-winter, out-of-season, non-wild crop is destroyed.
   *   3. L932-935: unless paddy water is holding it, the dirt dries out — *except* when the fertilizer's
   *      water-retention roll succeeds. This is the only reason a day rollover needs a random number.
   *   4. L936-939: the greenhouse clears its tint. Seasonal tinting is not ported, so there is nothing to
   *      clear.
   *
   * @param {() => number} [random] the day's RNG, standing in for `Game1.random` (L932). Taken from
   *   `location.random()` when omitted, so a deterministic location stays deterministic.
   * @returns {void}
   */
  dayUpdate(random = this._location?.random?.bind(this._location) ?? Math.random) {
    const environment = this._location;

    let paddyWatered; // L911-923
    if (this.hasPaddyCrop()) {
      paddyWatered = this.paddyWaterCheck(true) ? 1 : 0;
      if (paddyWatered !== 0 && this.state === DIRT_STATE.DRY) this.state = DIRT_STATE.WATERED;
    } else {
      paddyWatered = 0;
    }

    if (this._crop) {
      this._crop.newDay(this.state); // L926
      if (
        environment?.isOutdoors === true &&
        environment?.getSeason?.() === 'winter' &&
        this._crop &&
        !this._crop.isWildSeedCrop() &&
        !this._crop.inSeason(environment)
      ) {
        this.destroyCrop(false); // L927-930
      }
    }

    if (paddyWatered === 0 && !nextBool(random, this.getFertilizerWaterRetentionChance())) {
      this.state = DIRT_STATE.DRY; // L932-935
    }
  }

  /**
   * `HoeDirt.seasonUpdate(bool onLoad)` (L943-960): the only rule is that fertilizer is consumed (or
   * expires) when the season turns and nothing in-season is growing here. The fall colour tint and the
   * `texture = null` that forces the snow/season sprites to reload (L950-958) are the seasonal sprite
   * overrides, so they are not ported and the dirt's two colours do not change with the calendar.
   *
   * @param {boolean} [onLoad] true when the season is being restored from a save rather than turning over.
   * @returns {boolean} true would mean "remove me"; the source never returns true here.
   */
  seasonUpdate(onLoad = false) {
    const location = this._location;
    const ignoreSeasons = location?.seedsIgnoreSeasonsHere?.() === true; // L946
    if (!onLoad && !ignoreSeasons && (this._crop == null || this._crop.dead || !this._crop.inSeason(location))) {
      this.fertilizer = null; // L948
    }
    return false;
  }

  /**
   * `HoeDirt.tickUpdate(GameTime)` (L816-861), reduced to its last three lines (L856-860). Everything the
   * source does before them is the shake decay — the wobble a crop plays when the farmer walks into it —
   * which is animation, not a rule. What is left is the `HIDDEN` dirt's self-cleanup: dirt that exists
   * only to hold a crop is removed as soon as it has no crop, so it does not litter the map.
   *
   * @param {number} [_deltaTime] seconds since the last tick
   * @returns {boolean} true means "remove me", which is how `GameLocation.updateTerrainFeatures` reads it.
   */
  tickUpdate(_deltaTime) {
    if (this.state === DIRT_STATE.HIDDEN) return this._crop == null;
    return false;
  }

  /**
   * `HoeDirt.performUseAction(Vector2)` (L464-520): what a bare-handed click on this tile does. The source
   * branches on `GetHarvestMethod`, and the scythe branch hands off to the tool's `beginUsing`; both of
   * those belong to `Tool.cs`. What is kept is the answer the caller needs — "was there a crop here that
   * is ready?" — plus the grab-and-clear handshake `performUseAction` does at L477-486.
   *
   * @param {{ x: number, y: number }} [_tileLocation] L464
   * @returns {boolean} true when something was picked or the crop was at least harvestable (L517)
   */
  performUseAction(_tileLocation = this._tile) {
    const crop = this._crop;
    if (!crop) return false; // L519

    // L468: the source's own local copy of `readyForHarvest`, minus the `!dead` test that only the method
    // has. It returns this value at L517 whatever happens, so a picked crop still answers "yes".
    const harvestable =
      crop.currentPhase >= crop.phaseDays.length - 1 && (!crop.fullyGrown || crop.dayOfCurrentPhase <= 0);

    if (crop.harvestMethod() === 'grab' && this.readyForHarvest()) {
      // L477-486: `crop.harvest(...)` produces the item — which needs `harvest` (L482-752), i.e. the tool
      // phase — then `destroyCrop(showAnimation: false)`. The item is the caller's to award; the dirt's
      // job is to let go of the crop.
      this.destroyCrop(false);
    }
    return harvestable;
  }

  /**
   * `HoeDirt.performToolAction(Tool t, int damage, Vector2 tileLocation)` (L674-770).
   *
   * What the soil says back when something swings at it. Three answers matter, and each one is a rule the
   * shipped game is often described by in reverse:
   *
   *   - **A watering can waters, and that is all it does here** (L683-689): `state = 1`, unless the crop is
   *     forage "2". The can decides *whether* to swing (WateringCan.cs L165) and how much water to spend
   *     (L191); it never writes `state`. The branch ends in `goto IL_0379`, i.e. it skips the scythe and
   *     heavy-hitter tests below — a can cannot destroy anything.
   *   - **The pickaxe is the only tool that takes the dirt off the map** (L692-695): `t is Pickaxe` with
   *     `crop == null` returns `true`, and `Hoe.DoFunction` L71-73 removes the feature on a `true`. With a
   *     crop in it, the pickaxe falls through instead, is a heavy hitter (L738-741), and destroys the crop
   *     while the soil stays.
   *   - **The hoe leaves an existing dirt alone** (L743-750): its only branch is `crop.hitWithHoe`
   *     (Crop.cs L468-480), which answers true *only* for forage crop "2". So hoeing a beetroot does
   *     nothing, and hoeing bare soil does nothing. Empty soil goes back to grass on its own, overnight:
   *     `GameLocation.DayUpdate` sweeps `HoeDirt` with no crop at a decay chance (GameLocation.cs L5180).
   *
   * A `null` tool is the explosion path (L753-763): `damage == 50` kills the crop in place, anything else
   * destroys it outright — and the dirt still survives both, because the only `return true` in this method
   * is the pickaxe's.
   *
   * Not ported: the scythe block (L696-737 — `crop.harvest` L482-752 is item and inventory work), the
   * `HaymakerEnchantment` double hay drop (L701-707), the island nutrient drop (L710-713), the
   * `forageCrop == "2"` experience award (L745-748) and the `shake` at `IL_0379` (L766). The shake is the
   * one that changes what the player sees, and it is left out for the same reason `doCollisionAction` is:
   * this port has no sprite wobble to shake.
   *
   * @param {Object|null} tool the tool swinging at it, or `null` for an explosion
   * @param {number} [damage] `damage` from the caller: `0` from a tool swing, `50` from a big bomb
   * @param {{ x: number, y: number }} [tileLocation] the tile asked about; defaults to this dirt's own
   * @returns {boolean} true means "remove this terrain feature from the map" — pickaxe on bare dirt only
   */
  performToolAction(tool, damage = 0, tileLocation = this._tile) {
    const location = this._location;

    if (tool) {
      if (isKindOf(tool, 'Hoe')) {
        // L743-750: the hoe's only job here, and it is a narrow one.
        const x = tileLocation?.x ?? this._tile.x;
        const y = tileLocation?.y ?? this._tile.y;
        if (this._crop != null && this._crop.hitWithHoe(x, y, location, this)) {
          // L745-748: `gainExperience(2, 7)` for the farmer who swung, when the forage is type "2".
          this.destroyCrop(true); // L749
        }
        return false; // IL_0379 → L769
      }

      if (isKindOf(tool, 'Pickaxe') && this._crop == null) {
        return true; // L692-695: the one answer that clears the tile
      }

      if (isKindOf(tool, 'WateringCan')) {
        // L685-688: any crop is fine to water except forage "2", which is not growing in soil here.
        if (this._crop == null || !this._crop.forageCrop || this._crop.whichForageCrop !== '2') {
          this.state = DIRT_STATE.WATERED; // L687 — the line the whole watering can rests on
        }
        return false; // L689's `goto IL_0379`: the scythe and heavy-hitter tests below are skipped
      }

      if (typeof tool.isScythe === 'function' && tool.isScythe()) {
        // L696-737: scythe harvest of a `Scythe`-method crop (`crop.harvest` L708), a dead crop's cleanup
        // (L717-720) and the forage drop for item "66". Item and inventory work, not ported.
        if (this._crop != null && this._crop.dead) this.destroyCrop(true); // L717-720
        return false;
      }

      if (typeof tool.isHeavyHitter === 'function' && tool.isHeavyHitter() && this._crop != null) {
        this.destroyCrop(true); // L738-741
      }
      return false; // IL_0379 → L769
    }

    if (damage > 0 && this._crop != null) {
      // L753-763: an explosion. 50 is a big bomb's damage, and it kills the crop rather than lifting it.
      if (damage === 50) this._crop.kill(); // L757
      else this.destroyCrop(true); // L761
    }
    return false; // IL_03cd
  }

  /** @returns {string} A short description for logs and the HUD's tile readout. */
  toString() { // audit-ignore-citation: debug helper, no C# counterpart
    const where = `${this._tile.x}_${this._tile.y}`;
    const wet = this.state === DIRT_STATE.WATERED ? 'wet' : this.state === DIRT_STATE.HIDDEN ? 'hidden' : 'dry';
    return `[HoeDirt ${where} ${wet}${this._crop ? ` ${this._crop}` : ''}${
      this.hasFertilizer() ? ` +${this.fertilizer}` : ''
    }]`;
  }
}

export default HoeDirt;
