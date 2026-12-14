/**
 * Tree.js — Phase 12: Forestry — the wild tree, ported from
 * `Source Code/StardewValley.TerrainFeatures/Tree.cs` (1713 lines, read in full), with the
 * `Leaf` particle defined below (`Leaf.cs` L5-24, 24 lines).
 *
 * A tree is a `TerrainFeature`-derived tile obstacle with its own lifecycle: it grows through
 * stages 0→5+ on the day rollover ({@link Tree#dayUpdate}), gets shaken for seeds and leaves
 * ({@link Tree#shake}), takes axe damage down to a felling fall ({@link Tree#performToolAction}
 * → {@link Tree#performTreeFall} → the falling branch of {@link Tree#tickUpdate}), and only then
 * leaves the location. The fall's wood/sap/hardwood/seed debris is scattered through the
 * location's duck-typed Phase 11.5 hooks ({@link GameLocation#spawnObjectDebris} /
 * {@link GameLocation#spawnResourceDebris}), collapsed per the Q-120 precedent; the cosmetic
 * chip bursts (the 6-arg `Debris` ctor sites and the `resource: false` radials) go through
 * {@link GameLocation#spawnChunksDebris} — non-collectible, culled after 600 ms.
 *
 * What is ported, and what stands in for it:
 *   - `Tree : TerrainFeature` (StardewValley.TerrainFeatures/Tree.cs L20) — trees live in `terrainFeatures`; the standalone
 *     contract follows `HoeDirt.js`/`ResourceClump.js` (no base class, `location` accessor,
 *     `onAddedToLocation`). The felling path is self-contained in the tool: `Axe.doFunction`
 *     (Axe.cs L81-84) looks `terrainFeatures` up itself and removes the feature on a `true`
 *     answer — `GameLocation.performToolAction` (GameLocation.cs L16271-16307) never touches
 *     trees (its arms are animals, buildings, clumps, largeTerrainFeatures) — see
 *     `src/js/tools/Axe.js`.
 *   - `Game1.random` (Game1.cs L2237, clock-seeded `new Random()`) — a **module-level seeded
 *     stand-in** {@link treeRandom}, `createRandomFromSeeds(0)`, following the `game1Random`
 *     precedent (MineShaft.js L347, quirks Q-112). The ctor draws (`flipped`, L186/L202) run
 *     before any location exists, so a location-supplied RNG could not serve them.
 *   - `Utility.CreateRandom(uniqueID, DaysPlayed, tx * 7.0, ty * 11.0)` (L413, L523, L1471,
 *     L1530) — a plain `CreateRandom` (Utility.cs L1206-1209), bridged over the location's
 *     `uniqueIdForThisGame` / `daysPlayed` stand-ins straight off the globals, the Grass.js
 *     `setUpRandom` pattern (Grass.js L584-588) — not the {@link GameLocation#daySaveRandom}
 *     fold, which is `CreateDaySaveRandom` and would reorder the seeds.
 *   - `Game1.IsMultiplayer` — always false here: every multiplayer RNG/loot arm (L516-520,
 *     L1463-1472, L1522-1531, L1549-1571) collapses to its singleplayer twin, cited inline.
 *   - `Game1.GetPlayer(lastPlayerToHit) ?? Game1.MasterPlayer` (L525, L1328, L1409, L1452) —
 *     the player registry is unported, so `lastPlayerToHit` (L148, a `NetLong` in the source)
 *     holds the farmer object directly and resolves with a fallback to the location's player.
 *   - `professions`, `stats`, `mailReceived`, `gainExperience`, `DailyLuck`,
 *     `getEffectiveSkillLevel`, `team.SpecialOrderRuleActive`, `Utility.tryRollMysteryBox`,
 *     `Utility.trySpawnRareObject`, butterflies, tappers, mystery boxes, secret notes,
 *     enchantments, item queries (`TryGetDrop`/`ItemQueryResolver`), `DataLoader` — none are
 *     ported; their arms are duck-typed to a neutral answer or skipped with a cited stub note.
 *   - `Data/WildTrees` (`WildTreeData.cs` does not exist in `Source Code/`) — the source loads
 *     it through `DataLoader` (L252-279, unported). {@link Tree.wildTreeData} is the same
 *     static-table shape {@link Crop.cropData} uses (Crop.js L91-95, assigned by the shell in
 *     `src/games/harvest-hollow/constants.js`); the demo table covers oak/maple/pine only, and
 *     its values are demo choices pinned in quirks.md — the seed item ids are the only
 *     web-verified facts (Acorn `(O)309`, Maple Seed `(O)310`, Pine Cone `(O)311`).
 *   - Everything drawn (`texture`, `Lazy<Texture2D>`, `ChooseTexture`, `CheckForNewTexture`,
 *     `resetTexture`, `draw`, `drawInMenu`, `GetChopDebrisColor`, `treeTopSourceRect`,
 *     `stumpSourceRect`, `shadowSourceRect`, `TextureName`) is sprite state — stripped per
 *     porting Rule 6; the shell renders trees procedurally.
 *
 * @module
 */

import { createRandomFromSeeds } from '../random.js';
import { DEBRIS_RESOURCE } from '../debris/Debris.js';
import { rectIntersects, tileKey, SEASON } from '../constants.js';

// ---------------------------------------------------------------------------
// Constants — StardewValley.TerrainFeatures/Tree.cs L28-85, every one cited.
// ---------------------------------------------------------------------------

/** `Tree.chanceForDailySeed` (StardewValley.TerrainFeatures/Tree.cs L28). */
export const CHANCE_FOR_DAILY_SEED = 0.05; // L28

/** `Tree.shakeRate` (StardewValley.TerrainFeatures/Tree.cs L30): `Math.PI / 200`. */
export const SHAKE_RATE = Math.PI / 200; // L30

/** `Tree.shakeDecayRate` (StardewValley.TerrainFeatures/Tree.cs L32). */
export const SHAKE_DECAY_RATE = 0.0030679617; // L32

/** `Tree.minWoodDebrisForFallenTree` (StardewValley.TerrainFeatures/Tree.cs L34). */
export const MIN_WOOD_DEBRIS_FOR_FALLEN_TREE = 12; // L34

/** `Tree.minWoodDebrisForStump` (StardewValley.TerrainFeatures/Tree.cs L36). */
export const MIN_WOOD_DEBRIS_FOR_STUMP = 5; // L36

/** `Tree.startingHealth` (StardewValley.TerrainFeatures/Tree.cs L38). */
export const STARTING_HEALTH = 10; // L38

/** `Tree.leafFallRate` (StardewValley.TerrainFeatures/Tree.cs L40). */
export const LEAF_FALL_RATE = 3; // L40

/** `Tree.stageForMossGrowth` (StardewValley.TerrainFeatures/Tree.cs L42) — the moss-growth stage gate at L991. */
export const STAGE_FOR_MOSS_GROWTH = 14; // L42

/** `Tree.bushyTree` (StardewValley.TerrainFeatures/Tree.cs L45): the oak type id in `Data/WildTrees`. */
export const BUSHY_TREE = '1'; // L45

/** `Tree.leafyTree` (StardewValley.TerrainFeatures/Tree.cs L48): the maple type id. */
export const LEAFY_TREE = '2'; // L48

/** `Tree.pineTree` (StardewValley.TerrainFeatures/Tree.cs L51): the pine type id. */
export const PINE_TREE = '3'; // L51

/** `Tree.winterTree1` (StardewValley.TerrainFeatures/Tree.cs L53) — remapped to `"1"` by both ctors (L178-181, L194-197). */
export const WINTER_TREE_1 = '4'; // L53

/** `Tree.winterTree2` (StardewValley.TerrainFeatures/Tree.cs L55) — remapped to `"2"` by both ctors (L182-185, L198-201). */
export const WINTER_TREE_2 = '5'; // L55

/** `Tree.greenRainTreeBushy` (StardewValley.TerrainFeatures/Tree.cs L69). */
export const GREEN_RAIN_TREE_BUSHY = '10'; // L69

/** `Tree.greenRainTreeLeafy` (StardewValley.TerrainFeatures/Tree.cs L71). */
export const GREEN_RAIN_TREE_LEAFY = '11'; // L71

/** `Tree.greenRainTreeFern` (StardewValley.TerrainFeatures/Tree.cs L73) — the shaving-ench debris arm reads it (L1191). */
export const GREEN_RAIN_TREE_FERN = '12'; // L73

/** `Tree.seedStage` (StardewValley.TerrainFeatures/Tree.cs L77). */
export const SEED_STAGE = 0; // L77

/** `Tree.sproutStage` (StardewValley.TerrainFeatures/Tree.cs L79). */
export const SPROUT_STAGE = 1; // L79

/** `Tree.saplingStage` (StardewValley.TerrainFeatures/Tree.cs L81). */
export const SAPLING_STAGE = 2; // L81

/** `Tree.bushStage` (StardewValley.TerrainFeatures/Tree.cs L83). */
export const BUSH_STAGE = 3; // L83

/** `Tree.treeStage` (StardewValley.TerrainFeatures/Tree.cs L85). */
export const TREE_STAGE = 5; // L85

/**
 * `Game1.random`'s stand-in: one module-level seeded generator shared by every tree, the way
 * the source's single global is shared. Seeded at 0 per the Q-112 precedent (MineShaft.js L347
 * pins `createRandomFromSeeds(0)` for the same unseeded-in-source `Game1.random` field,
 * Game1.cs L2237) — deterministic mulberry32 behind the `System.Random` API, Q-113's fold and
 * generator. The ctor's `flipped` draw (L186/L202) and every `Game1.random` call site below
 * pull from this one stream.
 * @type {object}
 */
export const treeRandom = createRandomFromSeeds(0);

/**
 * The source's `is` tests (`t is Axe`, StardewValley.TerrainFeatures/Tree.cs L1120/L1187/L1251) answered nominally, the
 * `ResourceClump.js` L100-104 / `HoeDirt.js` L121-125 pattern: a null tool is never a match,
 * anything with a string `toolType` is compared by name (`Tool.js` L180-182 reads the
 * constructor's name), anything else falls back to its constructor's name. Duplicated here
 * rather than imported so this module keeps its own dependency set.
 * @param {Object|null} tool @param {string} typeName
 * @returns {boolean}
 */
function isKindOf(tool, typeName) {
  if (tool == null) return false;
  if (typeof tool.toolType === 'string') return tool.toolType === typeName;
  return tool.constructor?.name === typeName;
}

/**
 * `StardewValley.TerrainFeatures.Leaf` (Leaf.cs L5-24): the falling-leaf particle. `rotation`
 * (L9) is never set by the ctor (L17-23), so it stays 0 and only `tickUpdate`'s leaf loop
 * (StardewValley.TerrainFeatures/Tree.cs L593-603) advances it — ported verbatim, including that the ctor leaves it alone.
 */
export class Leaf {
  /**
   * `Leaf(Vector2 position, float rotationRate, int type, float yVelocity)` (Leaf.cs L17-23).
   * @param {{ x: number, y: number }} position @param {number} rotationRate
   * @param {number} type @param {number} yVelocity
   */
  constructor(position, rotationRate, type, yVelocity) {
    this.position = { x: position.x, y: position.y }; // L19
    this.rotation = 0; // L9: the field exists but the ctor never sets it — stays 0
    this.rotationRate = rotationRate; // L20
    this.type = type; // L21
    this.yVelocity = yVelocity; // L22
  }
}
/**
 * `StardewValley.TerrainFeatures.Tree` (StardewValley.TerrainFeatures/Tree.cs L20), standalone like `HoeDirt.js`/
 * `ResourceClump.js`: no base class, a `location` accessor, and an `onAddedToLocation` hook the
 * location calls when the feature is placed ({@link GameLocation#setTerrainFeature},
 * GameLocation.js L1544-1556).
 *
 * The two source constructors (L166-170 parameterless, L172-188 `(id, growthStage,
 * isGreenRainTemporaryTree)`, L190-204 `(id)`) collapse into one: the parameterless form is the
 * same state with `growthStage = 0` / `treeType = null` defaults, and `(id)` is `(id, 0)` with
 * the green-rain flag false. Both real ctors run the winter remap (L178-185, L194-201), the
 * `flipped` draw (L186, L202) and `health = 10` (L187, L203); this one runs them too, and the
 * parameterless callers in the source (the `DataLoader` paths) are unported.
 */
export class Tree {
  /**
   * `Game1.cropData`'s stand-in for `Data/WildTrees` (StardewValley.TerrainFeatures/Tree.cs L229-279: `_WildTreeData`, loaded
   * by the unported `DataLoader`; the demo table is pinned as `Q-131`). Same static-table shape as
   * {@link Crop.cropData} (Crop.js
   * L91-95): empty by default, assigned by the shell (`src/games/harvest-hollow/constants.js`
   * does `Crop.cropData = CROP_DATA`; the forestry phase assigns this the same way), and
   * overridable by tests exactly like `verify-farming.mjs` L97's `Crop.cropData = TEST_CROPS`.
   * @type {Object<string, object>}
   */
  static wildTreeData = {};

  /**
   * @param {string|null} [id=null] the tree type id (a key of {@link Tree.wildTreeData}),
   *   e.g. `"1"` oak / `"2"` maple / `"3"` pine
   * @param {number} [growthStage=0] the starting stage (L175)
   * @param {boolean} [isGreenRainTemporaryTree=false] (L176)
   */
  constructor(id = null, growthStage = 0, isGreenRainTemporaryTree = false) {
    /** `Tree.growthStage` (L95, `NetInt`). */
    this.growthStage = growthStage | 0; // L175
    /** `Tree.isTemporaryGreenRainTree` (L119, `NetBool`). */
    this.isTemporaryGreenRainTree = isGreenRainTemporaryTree === true; // L176
    /** `Tree.treeType` (L98, `NetString`). */
    this.treeType = id ?? null; // L177/L193

    // The winter remap, verbatim from both ctors (L178-185, L194-201): the two winter-only
    // type ids are saved as their summer twins.
    if (this.treeType === WINTER_TREE_1) this.treeType = BUSHY_TREE; // L178-181, L194-197
    if (this.treeType === WINTER_TREE_2) this.treeType = LEAFY_TREE; // L182-185, L198-201

    /**
     * `Tree.flipped` (L104, `NetBool`): the horizontal sprite flip. The source draws it from
     * `Game1.random` (L186, L202) — the module-level seeded stand-in here, Q-112 precedent.
     * Sprite state in the source, but the field is netted state, so it stays as data.
     */
    this.flipped = treeRandom.NextBool(); // L186, L202: `Game1.random.NextBool()`

    /** `Tree.health` (L101, `NetFloat`): both ctors start it at 10 (L187, L203). */
    this.health = STARTING_HEALTH; // L187, L203: `health.Value = 10f`

    /** `Tree.stump` (L107, `NetBool`). */
    this.stump = false;
    /**
     * `Tree.tapped` (L110, `NetBool`). Tappers are unported (`Object.js` has no `isTapper`/
     * `heldObject`), so this stays inert — the three arms that read it (L898-909,
     * L1013-1020, L1116-1119) are cited stubs below.
     */
    this.tapped = false;
    /** `Tree.hasSeed` (L113, `NetBool`): a seed is ready to shake loose (set at L945). */
    this.hasSeed = false;
    /** `Tree.hasMoss` (L116, `NetBool`). */
    this.hasMoss = false;
    /** `Tree.wasShakenToday` (L122, `NetBool`, `[XmlIgnore]`): reset every day at L889. */
    this.wasShakenToday = false;
    /** `Tree.fertilized` (L125, `NetBool`): set by {@link Tree#fertilize} (L1296). */
    this.fertilized = false;
    /** `Tree.shakeLeft` (L128, `NetBool`, interpolated): which side the shake leans to. */
    this.shakeLeft = false;
    /** `Tree.falling` (L131, `NetBool`, `[XmlIgnore]`): mid-fall, set at L1497. */
    this.falling = false;
    /** `Tree.destroy` (L134, `NetBool`, `[XmlIgnore]`): set only in `dayUpdate` (L894-896). */
    this.destroy = false;
    /** `Tree.shakeRotation` (L137, plain `float`). */
    this.shakeRotation = 0;
    /** `Tree.maxShake` (L140, plain `float`). */
    this.maxShake = 0;
    /** `Tree.alpha` (L143, plain `float`, `1f` default): the dimming fade, L455-459. */
    this.alpha = 1; // L143
    /**
     * `Tree.leaves` (L145, `private List<Leaf>`): the falling-leaf particles. Private in the
     * source, so it carries the underscore here; the tick loop (L593-603) and `shake`'s leaf
     * arms (L509-513, L651-657, L732-739) own it.
     */
    this._leaves = []; // L145
    /**
     * `Tree.lastPlayerToHit` (L148, `NetLong`): the id of the last farmer to swing. The
     * multiplayer player registry (`Game1.GetPlayer`, L525/L1328/L1409/L1452) is unported, so
     * this holds the farmer **object** directly and resolves with a location-player fallback —
     * pinned in quirks.md.
     * @type {Object|null}
     */
    this.lastPlayerToHit = null;
    /**
     * `Tree.shakeTimer` (L151, plain `float`): milliseconds left on the stump's wobble
     * (ResourceClump's `shakeTimer` is the same shape). Counted down by real milliseconds in
     * {@link Tree#tickUpdate} (L447-450); set to 100 for stumps at L743.
     */
    this.shakeTimer = 0;
    /** `Tree.stopGrowingMoss` (L154, `NetBool`): the early-out at L980-984. */
    this.stopGrowingMoss = false;
    /**
     * `Tree.localSeason` (L92, `Season?`): the location's season, refreshed by
     * {@link Tree#setSeason} (L1611-1615). The source's Desert/MineShaft → Spring arm (L1614)
     * collapses: no ported location is either, and `getSeason()` answers the location's own
     * season (GameLocation.js L2375-2377), Spring by default.
     * @type {string|null}
     */
    this.localSeason = null;

    /** `TerrainFeature.Tile` (TerrainFeature.cs L33), in tile coordinates. */
    this._tile = { x: 0, y: 0 };
    /** `TerrainFeature.Location` (L29): @type {Object|null} */
    this._location = null;
  }

  // -------------------------------------------------------------------------
  // Ownership. The source keeps the links through the terrainFeatures dictionary's
  // add/remove handlers (GameLocation.cs L1297-1318); the ported location does the same
  // through {@link GameLocation#setTerrainFeature} (GameLocation.js L1544-1556).
  // -------------------------------------------------------------------------

  /** `TerrainFeature.Location` (L29). @returns {Object|null} */
  get location() {
    return this._location;
  }

  /**
   * Setting the location mirrors the source's `OnTerrainFeatureAdded` (GameLocation.cs
   * L1314-1316): tile stays as placed, and `OnAddedToLocation` runs.
   * @param {Object|null} value
   */
  set location(value) {
    this._location = value;
    this.onAddedToLocation(value, this._tile);
  }

  /** `TerrainFeature.Tile` (L33), behind the `tile` accessor. @returns {{ x: number, y: number }} */
  get tile() {
    return this._tile;
  }

  /**
   * The nominal type tag, porting Rule 4's cross-port identification — the same shape
   * {@link HoeDirt#isHoeDirt} (HoeDirt.js L324-326) carries: a host-side reader (the demo shell's
   * `SceneRenderer._queueFeatures`) must tell a tree from dirt and grass without `instanceof`,
   * which cannot cross ported modules. The tag mirrors the source's own type identity
   * (`Tree.cs` L20 — the class the feature *is*), so it is identity, not a rendering hook: no
   * pixels, no Canvas, nothing the sim reads for itself.
   * @returns {boolean}
   */
  get isTree() {
    return true;
  }

  /**
   * The placement hook the location calls ({@link GameLocation#setTerrainFeature},
   * GameLocation.js L1556: `feature.onAddedToLocation(location, tile)`), mirroring
   * `TerrainFeature.OnAddedToLocation` (TerrainFeature.cs L112-116). `Tree` has no override in the source beyond the
   * base's, so this only mirrors the tile — the same shape `HoeDirt.onAddedToLocation`
   * (HoeDirt.js L300-303) uses.
   * @param {Object|null} location @param {{ x: number, y: number }} tile
   */
  onAddedToLocation(location, tile) {
    this._location = location;
    if (tile) this._tile = { x: tile.x, y: tile.y }; // mirrors GameLocation.cs L1314-1315
  }

  // -------------------------------------------------------------------------
  // Data access — StardewValley.TerrainFeatures/Tree.cs L229-350.
  // -------------------------------------------------------------------------

  /**
   * `Tree.GetData()` (L329-336): this tree's `WildTreeData`, or null.
   * @returns {object|null}
   */
  getData() {
    return Tree.tryGetData(this.treeType); // L331-335
  }

  /**
   * `Tree.TryGetData(string id, out WildTreeData data)` (L342-350): the port answers with the
   * data or `null` instead of a bool + out param — `data != null` is the gate every call site
   * reads (L495, L504, L848, L892, L912-913, L919, L923, L929, L945, L990, L1007 no, L1325,
   * L1447, L1486). The `DataLoader` load (L252-279) is unported; the table is
   * {@link Tree.wildTreeData}.
   * @param {string|null} id @returns {object|null}
   */
  static tryGetData(id) {
    if (id == null) return null; // L344-348
    return Tree.wildTreeData[id] ?? null; // L349: `GetWildTreeDataDictionary().TryGetValue(id, out data)`
  }

  // -------------------------------------------------------------------------
  // Geometry — StardewValley.TerrainFeatures/Tree.cs L377-391. Literal 64s throughout, as the source writes them; the demo
  // runs `SIM_TILE = SOURCE_TILE_SIZE = 64` (constants.js), so the math is exact.
  // -------------------------------------------------------------------------

  /**
   * `Tree.getBoundingBox()` (L377-381): the tree's own 64x64 tile box.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  getBoundingBox() {
    return {
      x: (this._tile.x | 0) * 64, // L380: `(int)tileLocation.X * 64`
      y: (this._tile.y | 0) * 64, // L380
      width: 64, // L380
      height: 64, // L380
    };
  }

  /**
   * `Tree.getRenderBounds()` (L383-391): the sprite's footprint — a stump or anything under
   * stage 5 is one tile wide and two tall; a full tree is 3 tiles wide and 7 tall, anchored a
   * tile left and 5 up. Render data the shell reads; the state is ported, the pixels are not.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  getRenderBounds() {
    if (this.stump || this.growthStage < TREE_STAGE) {
      // L386-388: `(x - 0) * 64, (y - 1) * 64, 64, 128`
      return {
        x: (this._tile.x | 0) * 64,
        y: ((this._tile.y | 0) - 1) * 64,
        width: 64,
        height: 128,
      };
    }
    // L390: `(x - 1) * 64, (y - 5) * 64, 192, 448`
    return {
      x: ((this._tile.x | 0) - 1) * 64,
      y: ((this._tile.y | 0) - 5) * 64,
      width: 192,
      height: 448,
    };
  }

  /**
   * `Tree.performUseAction(Vector2)` (L393-409): right-clicking a tree shakes it. The two
   * unported guards are cited: `localSound("leafrustle")` (L400) is audio, and the
   * `ActiveObject.canBePlacedHere` arm (L404-407) has no carried-object system in this port,
   * so it never fires and the method always answers `true` (L408).
   * @param {{ x: number, y: number }} tileLocation @param {Object|null} [who=null] the
   *   clicking farmer — `Game1.player` in the source (L645, L668 read it)
   * @returns {boolean} `true` (L408): the interaction is consumed
   */
  performUseAction(tileLocation, who = null) {
    const player = who ?? this._location?.player ?? null;
    if (!this.tapped) {
      // L396-403: the leafrustle sound is skipped (audio, unported); the shake runs.
      this.shake(tileLocation, false, player); // L402: `shake(tileLocation, doEvenIfStillShaking: false)`
    }
    // L404-407: the ActiveObject placement arm — unported, never fires.
    return true; // L408
  }

  /**
   * `Tree.extraWoodCalculator(Vector2)` (L411-436): the bonus wood a felled tree carries, from a
   * tile-day-seeded RNG — `Utility.CreateRandom(uniqueID, DaysPlayed, X * 7.0, Y * 11.0)` (L413), a
   * plain `CreateRandom` (Utility.cs L1206-1209), bridged over the location's `uniqueIdForThisGame` /
   * `daysPlayed` stand-ins straight off the globals, the Grass.js `setUpRandom` pattern (Grass.js
   * L584-588). **Not** {@link GameLocation#daySaveRandom}: that fold is `CreateDaySaveRandom`, which
   * halves the unique id and moves the caller's seeds behind the fold (GameLocation.js L1217-1219).
   *
   * The four player gates duck-type to neutral: `DailyLuck` (L415) and `LuckLevel` (L427) read
   * `farmer.dailyLuck` / `farmer.luckLevel` when the host carries them (Farmer.js L521 has
   * `luckLevel`; `dailyLuck` is unported), and `ForagingLevel` (L419, L423) reads
   * {@link Farmer#getUnmodifiedSkillLevel}(2) (Farmer.js L2179-2196) — `getEffectiveSkillLevel`
   * itself is unported, so the unmodified level stands in. The pine bump (L431-434) is verbatim.
   * @param {{ x: number, y: number }} tileLocation
   * @returns {number}
   */
  extraWoodCalculator(tileLocation) {
    const location = this._location;
    const uniqueId = location?.uniqueIdForThisGame ?? 0; // L413: `Game1.uniqueIDForThisGame` (unported global)
    const daysPlayed = location?.daysPlayed ?? 0; // L413: `Game1.stats.DaysPlayed` (unported global)
    const random = createRandomFromSeeds(uniqueId, daysPlayed, tileLocation.x * 7.0, tileLocation.y * 11.0); // L413
    const player = location?.player ?? null;
    let extraWood = 0;
    if (random.NextDouble() < (player?.dailyLuck ?? 0)) {
      extraWood++; // L415-418: `Game1.player.DailyLuck`
    }
    const foragingLevel = player?.getUnmodifiedSkillLevel?.(2) ?? 0; // L419/L423 stand-in (Farmer.js L2187-2188)
    if (random.NextDouble() < foragingLevel / 12.5) {
      extraWood++; // L419-422
    }
    if (random.NextDouble() < foragingLevel / 12.5) {
      extraWood++; // L423-426
    }
    if (random.NextDouble() < (player?.luckLevel ?? 0) / 25.0) {
      extraWood++; // L427-430: `Game1.player.LuckLevel / 25.0`
    }
    if (this.treeType === PINE_TREE) {
      extraWood++; // L431-434: pines always carry one extra
    }
    return extraWood; // L435
  }

  // -------------------------------------------------------------------------
  // Per-tick physics — StardewValley.TerrainFeatures/Tree.cs L438-605.
  //
  // The engine hands terrain features `deltaTime` in SECONDS (GameLocation.js L2277-2279); the
  // source counts `shakeTimer` in milliseconds off `GameTime.ElapsedGameTime` (L447-450), so only
  // that one timer converts (`deltaTime * 1000`). Everything else in the tick is a per-tick
  // constant the source applies once per frame at 60 Hz — and the engine's fixed step IS
  // `FIXED_STEP_MS = 1000 / 60` — so those constants stay unscaled, verbatim (advisory Option A).
  // -------------------------------------------------------------------------

  /**
   * `Tree.tickUpdate(GameTime)` (L438-605), called by the location's terrain-feature loop
   * ({@link GameLocation#updateTerrainFeatures}, GameLocation.js L2277-2284) with `deltaTime` in
   * seconds; answering `true` removes the feature (L2280). The `location`/`engine` arguments the
   * loop passes are ignored — the tree holds its own {@link Tree#location}.
   * @param {number} deltaTime seconds
   * @returns {boolean} `true` when the tree is gone
   */
  tickUpdate(deltaTime) {
    if (this.localSeason == null) {
      this.setSeason(); // L442-444: refresh the season if unset. L445 `CheckForNewTexture()` is sprite state — stripped per Rule 6.
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer -= deltaTime * 1000; // L447-450: `shakeTimer -= time.ElapsedGameTime.Milliseconds` — the one ms timer
    }
    if (this.destroy) {
      return true; // L451-454: the `destroy` flag (set only in `dayUpdate`, L894-896) removes the tree
    }
    this.alpha = Math.min(1, this.alpha + 0.05); // L455: brighten back toward full
    const tile = this._tile;
    // L457-459: a full, standing, non-stump tree dims while the player stands in its 192x288
    // canopy box. `Game1.player` duck-types to the location's player; with no player the box
    // test can't fire, matching a source where the player always exists but is elsewhere.
    const playerBox = this._location?.player?.getBoundingBox?.() ?? null;
    if (
      this.growthStage >= TREE_STAGE &&
      !this.falling &&
      !this.stump &&
      playerBox != null &&
      rectIntersects(playerBox, {
        x: 64 * ((tile.x | 0) - 1), // L457: `64 * ((int)tileLocation.X - 1)`
        y: 64 * ((tile.y | 0) - 5), // L457: `64 * ((int)tileLocation.Y - 5)`
        width: 192, // L457
        height: 288, // L457
      })
    ) {
      this.alpha = Math.max(0.4, this.alpha - 0.09); // L459
    }
    if (!this.falling) {
      // L461-466: the two-tick removal — the completion tick sets `health = -100` (L587-590);
      // the NEXT tick, once the shake has wound past a right angle and every leaf has landed,
      // the feature is removed. Kept verbatim (advisory).
      if (Math.abs(this.shakeRotation) > Math.PI / 2.0 && this._leaves.length <= 0 && this.health <= 0) {
        return true; // L463-465
      }
      if (this.maxShake > 0) {
        if (this.shakeLeft) {
          // L469-475: full trees shake at 0.005235988 rad/tick, bushes/sprouts at π/200 (L471/L479)
          this.shakeRotation -= this.growthStage >= TREE_STAGE ? 0.005235988 : SHAKE_RATE; // L471
          if (this.shakeRotation <= 0 - this.maxShake) {
            this.shakeLeft = false; // L472-475
          }
        } else {
          this.shakeRotation += this.growthStage >= TREE_STAGE ? 0.005235988 : SHAKE_RATE; // L479
          if (this.shakeRotation >= this.maxShake) {
            this.shakeLeft = true; // L480-483
          }
        }
      }
      if (this.maxShake > 0) {
        // L486-489: the shake winds down — faster on full trees (0.0010226539) than on bushes (0.0030679617)
        this.maxShake = Math.max(0, this.maxShake - (this.growthStage >= TREE_STAGE ? 0.0010226539 : SHAKE_DECAY_RATE)); // L488
      }
    } else {
      // L491-591: the falling branch — the tree tips over and, past a right angle, drops its loot.
      this.shakeRotation += this.shakeLeft ? 0 - this.maxShake * this.maxShake : this.maxShake * this.maxShake; // L493
      this.maxShake += 0.0015339808; // L494: the tip accelerates
      const data = this.getData(); // L495
      // L496-499: the 1%-per-tick leafrustle sound while falling — audio only (unported); the
      // roll exists solely to feed the sound, so the whole arm (roll included) is skipped.
      if (Math.abs(this.shakeRotation) > Math.PI / 2.0) {
        // L500-591: past a right angle the tree has landed
        this.falling = false; // L502
        this.maxShake = 0; // L503
        if (data != null) {
          // L506: `localSound("treethud")` — audio, stripped.
          if (this.isLeafy()) {
            // L507-513: a leafy tree bursts 90-120 leaves across a 192px-wide band, offset to
            // whichever side it fell toward.
            const leavesToAdd = treeRandom.NextMin(90, 120); // L509: `Game1.random.Next(90, 120)`
            for (let i = 0; i < leavesToAdd; i++) {
              this._leaves.push(
                new Leaf(
                  {
                    x: treeRandom.NextMin((tile.x | 0) * 64, (tile.x | 0) * 64 + 192) + (this.shakeLeft ? -320 : 256), // L512
                    y: tile.y * 64 - 64, // L512: `tileLocation.Y * 64f - 64f`
                  },
                  treeRandom.NextMin(-10, 10) / 100, // L512: rotation rate
                  treeRandom.Next(4), // L512: leaf type
                  treeRandom.NextMin(10, 40) / 10, // L512: y velocity
                ),
              );
            }
          }
          // L515-524: the drop RNG. The multiplayer branch (L516-520) collapses — `IsMultiplayer`
          // is always false here — and the singleplayer seed
          // `CreateRandom(uniqueID, DaysPlayed, X * 7.0, Y * 11.0)` (L523) bridges straight over
          // the location's stand-in globals, the Grass.js `setUpRandom` pattern (Grass.js
          // L584-588) — NOT `daySaveRandom`, whose fold is `CreateDaySaveRandom` (halves the
          // unique id, reorders the seeds).
          const dropUniqueId = this._location?.uniqueIdForThisGame ?? 0; // L523: `Game1.uniqueIDForThisGame` (unported global)
          const dropDaysPlayed = this._location?.daysPlayed ?? 0; // L523: `Game1.stats.DaysPlayed` (unported global)
          const r = createRandomFromSeeds(dropUniqueId, dropDaysPlayed, tile.x * 7.0, tile.y * 11.0); // L523
          // L525: `Game1.GetPlayer(lastPlayerToHit) ?? Game1.MasterPlayer` — the registry is
          // unported, so `lastPlayerToHit` holds the farmer object and resolves to the location
          // player when unset (pinned in quirks.md).
          const lastHitBy = this.lastPlayerToHit ?? this._location?.player ?? null;
          // L533-534, L538, L575, L580: the debris tile is the tree's tile shifted 4 toward the
          // fall side (`shakeLeft ? -4 : 4`).
          const debrisX = (tile.x | 0) + (this.shakeLeft ? -4 : 4);
          if (data.DropWoodOnChop) {
            // L526-534: the wood drop. `professions` is unported, so the Lumberjack (12) bump
            // duck-types to neutral; `stats` likewise, so the Book_Woodcutting doubling (L529-532)
            // never fires. The source spawns TWO bursts from the same tile: L533 `resource: true`
            // — the collectible wood debris — and L534 `resource: false`, a cosmetic chip
            // companion whose count is the SAME formula as L528 BEFORE the book doubling (the
            // second `extraWoodCalculator` call re-seeds identically, L413). Both are ported:
            // the collectible through `spawnResourceDebris`, the cosmetic through the chunks seam
            // `spawnChunksDebris` (non-collectible, culled — Debris.js L579-591, source L637-649).
            const lumberjack = lastHitBy?.professions?.includes?.(12) === true; // L528: `professions.Contains(12)`
            let numToDrop = Math.trunc((lumberjack ? 1.25 : 1.0) * (12 + this.extraWoodCalculator(tile))); // L528
            const bookWoodcutting = lastHitBy?.stats?.get?.('Book_Woodcutting') ?? 0; // L529: `stats.Get(...)` — unported → 0
            if (bookWoodcutting !== 0 && r.NextDouble() < 0.05) {
              numToDrop *= 2; // L529-532
            }
            this._location?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, debrisX, tile.y, lastHitBy, numToDrop); // L533: `resource: true` — debris type 12 = wood (Debris.js L81)
            this._location?.spawnChunksDebris?.(12, debrisX, tile.y, Math.trunc((lumberjack ? 1.25 : 1.0) * (12 + this.extraWoodCalculator(tile)))); // L534: `resource: false` — the cosmetic companion, pre-doubling count
          }
          if (data.DropWoodOnChop) {
            // L536-539: 5 tree sap, `(O)92` — object debris, one call per the Q-120 collapse
            this._location?.spawnObjectDebris?.('(O)92', debrisX, tile.y, lastHitBy, 5); // L538: `createMultipleObjectDebris("(O)92", …, 5, …)`
          }
          let numHardwood = 0; // L540
          if (data.DropHardwoodOnLumberChop) {
            // L541-547: the Forestry (14) profession rolls for bonus hardwood — unported, so the
            // while-loop never runs and `numHardwood` stays 0 unless ChopItems adds some.
            const forester = lastHitBy?.professions?.includes?.(14) === true; // L543: `professions.Contains(14)`
            while (forester && r.NextBool()) {
              numHardwood++; // L543-546
            }
          }
          const chopItems = data.ChopItems; // L548
          if (chopItems != null && chopItems.length > 0) {
            // L549-572: the per-entry chop table. `TryGetDrop` resolves through the unported
            // ItemQueryResolver, so every entry answers `null` (cited stub below) and only the
            // hardwood bookkeeping would ever run — it cannot, so `addedAdditionalHardwood` stays
            // false and the L568-571 Forestry bonus is dead in the demo. Ported shape, cited.
            let addedAdditionalHardwood = false; // L551
            for (const drop of chopItems) {
              const item = this.tryGetDrop(drop, r, lastHitBy, 'ChopItems', null, null); // L554
              if (item != null) {
                if (drop.ItemId === '709') {
                  numHardwood += item.stack; // L557-561: hardwood entries fold into the count instead of dropping
                  addedAdditionalHardwood = true; // L560
                } else {
                  // L562-565: other entries drop as item debris at the tree's fall-side tile
                  this._location?.spawnObjectDebris?.(item.qualifiedItemId ?? drop.ItemId, debrisX, tile.y, lastHitBy, item.stack ?? 1);
                }
              }
            }
            if (addedAdditionalHardwood && lastHitBy?.professions?.includes?.(14) === true) {
              numHardwood += Math.trunc(numHardwood * 0.25 + 0.9); // L568-571: `(int)(numHardwood * 0.25f + 0.9f)`
            }
          }
          if (numHardwood > 0) {
            // L573-576: the folded hardwood count drops as `(O)709` object debris
            this._location?.spawnObjectDebris?.('(O)709', debrisX, tile.y, lastHitBy, numHardwood); // L575
          }
          const seedOnChopChance = data.SeedOnChopChance; // L577
          // L578-581: a seed drops if the chopper has Foraging ≥ 1 and the roll succeeds.
          // `getEffectiveSkillLevel` is unported — the unmodified level stands in (Farmer.js
          // L2179-2196, case 2), same bridge as {@link Tree#extraWoodCalculator}.
          const foraging = (lastHitBy?.getUnmodifiedSkillLevel?.(2) ?? 0) >= 1; // L578: `getEffectiveSkillLevel(2) >= 1`
          if (foraging && data.SeedItemId != null && r.NextDouble() < seedOnChopChance) {
            this._location?.spawnObjectDebris?.(data.SeedItemId, debrisX, tile.y, lastHitBy, r.NextMin(1, 3)); // L580: `r.Next(1, 3)` seeds
          }
        }
        if (this.health === -100) {
          return true; // L583-586: a stump chop (health already pinned at -100 by `performTreeFall`) removes the tree THIS tick
        }
        if (this.health <= 0) {
          this.health = -100; // L587-590: the completion tick pins health; the L461-466 check removes it NEXT tick
        }
      }
    }
    // L593-603: the leaf particles — fall, slow, spin, and land at the tile's bottom edge
    for (let i = this._leaves.length - 1; i >= 0; i--) {
      const leaf = this._leaves[i]; // L595
      leaf.position.y -= leaf.yVelocity - 3; // L596: `position.Y -= yVelocity - 3f`
      leaf.yVelocity = Math.max(0, leaf.yVelocity - 0.01); // L597
      leaf.rotation += leaf.rotationRate; // L598
      if (leaf.position.y >= tile.y * 64 + 64) {
        this._leaves.splice(i, 1); // L599-602: landed at `tileLocation.Y * 64 + 64`
      }
    }
    return false; // L604
  }

  /**
   * `Tree.TryGetDrop(WildTreeItemData, Random, Farmer, string, Func, bool?)` (L615-637): the
   * per-entry drop roll. The first two gates are real — the chance roll (L617-620) and the season
   * gate (L621-624) — but resolution runs through `ItemQueryResolver.TryResolveRandomItem`
   * (L633-636), which is unported, so the method answers `null` after the chance roll. The roll
   * itself is kept so the RNG stream advances exactly as the source's would; the demo's
   * `ChopItems`/`ShakeItems`/`SeedDropItems` tables are empty, so no call site can observe the
   * difference. Condition/growth-stage gates (L625-632) are unreachable behind the resolver stub.
   * @param {object} drop the table entry @param {object} r the seeded generator
   * @param {Object|null} targetFarmer @param {string} fieldName @param {Function|null} formatItemId
   * @param {boolean|null} isStump
   * @returns {object|null} always `null` (stub)
   */
  tryGetDrop(drop, r, targetFarmer, fieldName, formatItemId = null, isStump = null) {
    if (!(r.NextDouble() < drop.Chance)) {
      return null; // L617-620: `RandomExtensions.NextBool(drop.Chance)` = `NextDouble() < Chance` (RandomExtensions.cs L80-86)
    }
    const season = this._location?.getSeason?.() ?? this.localSeason; // L621: `Location.GetSeason()`
    if (drop.Season != null && drop.Season !== season) {
      return null; // L621-624
    }
    // L625-632: the condition and growth-stage gates — `GameStateQuery`/`WildTreeChopItemData`
    // unported; unreachable in the demo (no entries carry them).
    // L633-636: `ItemQueryResolver.TryResolveRandomItem` — unported, so no item is ever produced.
    return null;
  }
  // -------------------------------------------------------------------------
  // Shaking — StardewValley.TerrainFeatures/Tree.cs L639-745. The source reads `Game1.player` directly inside `shake`; the
  // port duck-types the player host (`who`, falling back to the location's player), the same
  // bridge `performUseAction`/`performToolAction` use.
  // -------------------------------------------------------------------------

  /**
   * `Tree.shake(Vector2, bool)` (L639-745): the shake — leaf puffs, the daily seed drop, and the
   * stump wobble. `who` is the shaking farmer (`Game1.player` in the source at L645/L668/L675/
   * L698/L702/L704/L707).
   * @param {{ x: number, y: number }} tileLocation @param {boolean} doEvenIfStillShaking
   * @param {Object|null} [who=null]
   */
  shake(tileLocation, doEvenIfStillShaking, who = null) {
    const location = this._location; // L641
    const data = this.getData(); // L642
    const player = who ?? location?.player ?? null;
    if ((this.maxShake === 0 || doEvenIfStillShaking) && this.growthStage >= BUSH_STAGE && !this.stump) {
      // L643: `(maxShake == 0f) | doEvenIfStillShaking` — bitwise-or of two bools, `||` here;
      // stage gate is `>= 3` (bush), stumps never shake-leaf.
      // L645: the shake leans away from the player's side, or coin-tosses when they stand on the
      // tree's own tile. `StandingPixel`/`Tile` duck-type off the farmer (Character.js L297/L283).
      this.shakeLeft =
        (player?.standingPixel?.x ?? 0) > (tileLocation.x + 0.5) * 64 ||
        (player?.tile?.x === (tileLocation.x | 0) && treeRandom.NextBool()); // L645
      // L646: full trees sway π/128, bushes π/64
      this.maxShake = this.growthStage >= TREE_STAGE ? Math.PI / 128 : Math.PI / 64;
      if (this.growthStage >= TREE_STAGE) {
        if (this.isLeafy()) {
          // L649-658: a 66% leaf puff — 1-5 leaves across a 192x64 band above the trunk
          if (treeRandom.NextDouble() < 0.66) {
            const numberOfLeaves = treeRandom.NextMin(1, 6); // L653
            for (let i = 0; i < numberOfLeaves; i++) {
              this._leaves.push(
                new Leaf(
                  {
                    x: treeRandom.NextMin((tileLocation.x | 0) * 64 - 64, (tileLocation.x | 0) * 64 + 128), // L656
                    y: treeRandom.NextMin((tileLocation.y | 0) * 64 - 256, (tileLocation.y | 0) * 64 - 192), // L656
                  },
                  treeRandom.NextMin(-10, 10) / 100, // L656: rotation rate
                  treeRandom.Next(4), // L656: leaf type
                  treeRandom.Next(5) / 10, // L656: `Next(5) / 10f`
                ),
              );
            }
          }
          // L659-666: the 1% butterfly burst — the critter system (`location.addCritter`,
          // `Butterfly`) is unported, and the rolls exist solely to feed it, so the whole arm
          // (rolls included) is skipped, cited.
        }
        if (this.hasSeed && (player?.foragingLevel ?? 0) >= 1) {
          // L668: `Game1.IsMultiplayer || Game1.player.ForagingLevel >= 1` — multiplayer collapses
          // (always false); `foragingLevel` is the ported field (Farmer.js L517).
          let dropDefaultSeed = true; // L670
          if (data != null && data.SeedDropItems != null && data.SeedDropItems.length > 0) {
            // L671-690: the SeedDropItems table — every entry resolves through the `tryGetDrop`
            // stub (ItemQueryResolver unported), so nothing ever drops here and
            // `dropDefaultSeed` stays true. Loop shape ported, cited.
            for (const drop of data.SeedDropItems) {
              const seed = this.tryGetDrop(drop, treeRandom, player, 'SeedDropItems'); // L675
              if (seed != null) {
                // L676-688: unreachable via the stub — the quality-4 forage upgrade (L678-681,
                // professions unported), the item debris (L682) and the `ContinueOnDrop` break
                // (L683-687) never run.
                this._location?.spawnObjectDebris?.(seed.qualifiedItemId, tileLocation.x | 0, (tileLocation.y | 0) - 3, player, seed.stack ?? 1); // L682
                if (!drop.ContinueOnDrop) {
                  dropDefaultSeed = false; // L683-686
                  break; // L687
                }
              }
            }
          }
          if (dropDefaultSeed && data != null) {
            // L691-699: the default seed drops above the tree at `(tx, ty - 3)`. The source's
            // `createItemDebris(seed2, (tx * 64, (ty - 3) * 64), -1, location, …)` (L698) takes
            // pixel origin; {@link GameLocation#spawnObjectDebris} takes TILE coords and spawns at
            // the tile centre, so the offset is `ty - 3` tiles. The quality-4 forage upgrade
            // (L694-697) needs professions + context tags — unported, skipped.
            this._location?.spawnObjectDebris?.(data.SeedItemId, tileLocation.x | 0, (tileLocation.y | 0) - 3, player, 1); // L693-698
          }
          // L700-703: the 3% mystery-box roll — `Utility.tryRollMysteryBox` unported, skipped.
          // L704: `Utility.trySpawnRareObject` — unported, skipped.
          // L705-708: the Qi bean — `team.SpecialOrderRuleActive("DROP_QI_BEANS")` unported, skipped.
          this.hasSeed = false; // L709: the seed is spent whether or not anything dropped
        }
        if (this.wasShakenToday) {
          return; // L711-714: one ShakeItems roll per day
        }
        this.wasShakenToday = true; // L715
        if (data?.ShakeItems == null) {
          return; // L716-719
        }
        // L720-730: the ShakeItems table — again every entry resolves through the `tryGetDrop`
        // stub, so nothing drops; the loop shape and the unconditional `return` (L729) are ported.
        for (const entry of data.ShakeItems) {
          const item = this.tryGetDrop(entry, treeRandom, player, 'ShakeItems'); // L723
          if (item != null) {
            // L726: `createItemDebris(item, tileLocation * 64f, -2, Location)` — tile coords via the debris hook
            this._location?.spawnObjectDebris?.(item.qualifiedItemId, tileLocation.x | 0, tileLocation.y | 0, player, item.stack ?? 1);
          }
        }
        return; // L729: a full tree's shake always ends here — the L732 puff is bush-only
      }
      // L732-739: bushes/sprouts (stage 3-4) puff 1-2 leaves on a 66% roll
      if (treeRandom.NextDouble() < 0.66) {
        const numberOfLeaves = treeRandom.NextMin(1, 3); // L734
        for (let j = 0; j < numberOfLeaves; j++) {
          this._leaves.push(
            new Leaf(
              {
                x: treeRandom.NextMin((tileLocation.x | 0) * 64, (tileLocation.x | 0) * 64 + 48), // L737
                y: tileLocation.y * 64 - 32, // L737: `tileLocation.Y * 64f - 32f`
              },
              treeRandom.NextMin(-10, 10) / 100, // L737: rotation rate
              treeRandom.Next(4), // L737: leaf type
              treeRandom.Next(30) / 10, // L737: `Next(30) / 10f`
            ),
          );
        }
      }
    } else if (this.stump) {
      // L741-744: shaking a stump wobbles it for 100 ms
      this.shakeTimer = 100; // L743
    }
  }

  /**
   * `Tree.isPassable(Character)` (L748-755): a seed-stage tree is walkable; anything else with
   * health above -99 blocks. The `Character` argument is unused by the source.
   * @param {Object|null} [_c=null]
   * @returns {boolean}
   */
  isPassable(_c = null) {
    if (!(this.health <= -99)) {
      return this.growthStage === SEED_STAGE; // L750-752: `growthStage.Value == 0`
    }
    return true; // L754: a felled stump (health pinned ≤ -99… -100) is walkable
  }

  // -------------------------------------------------------------------------
  // Growth helpers — StardewValley.TerrainFeatures/Tree.cs L759-810.
  // -------------------------------------------------------------------------

  /**
   * `Tree.GetMaxSizeHere(bool)` (L759-784): the stage this tree can grow to where it stands —
   * 15 open, 4 with a full tree nearby, or frozen at the current stage when there is no data,
   * the tile is a no-spawn tile, the season is wrong, or a seed-stage tree sits on an object.
   * `IsNoSpawnTile`/`doesEitherTileOrTileIndexPropertyEqual` (L767) are unported tile-property
   * checks; they duck-type to neutral (spawnable), so the demo's open farm always answers 15
   * (or 4 near a tree).
   * @param {boolean} [ignoreSeason=false]
   * @returns {number}
   */
  getMaxSizeHere(ignoreSeason = false) {
    const location = this._location; // L761
    const tile = this._tile; // L762
    if (this.getData() == null) {
      return this.growthStage; // L763-766
    }
    if (
      (location?.isNoSpawnTile?.(tile, 'Tree') ?? false) && // L767: unported → neutral false
      !(location?.doesEitherTileOrTileIndexPropertyEqual?.((tile.x | 0), (tile.y | 0), 'CanPlantTrees', 'Back', 'T') ?? false) // L767: unported → neutral false
    ) {
      return this.growthStage; // L767-770
    }
    if (!ignoreSeason && !this.isInSeason()) {
      return this.growthStage; // L771-774
    }
    if (this.growthStage === SEED_STAGE && location?.objects?.has(tileKey(tile.x, tile.y))) {
      return 0; // L775-778: `objects.ContainsKey(tile)` — a seed under an object never grows
    }
    if (this.isGrowthBlockedByNearbyTree()) {
      return 4; // L779-782
    }
    return 15; // L783
  }

  /**
   * `Tree.IsInSeason()` (L787-794): winter trees only grow if their data says `GrowsInWinter`,
   * unless fertilized or the location ignores seasons (the greenhouse —
   * {@link GameLocation#seedsIgnoreSeasonsHere}, GameLocation.js L2380-2382).
   * @returns {boolean}
   */
  isInSeason() {
    if (this.localSeason === SEASON.WINTER && !this.fertilized && !(this._location?.seedsIgnoreSeasonsHere?.() ?? false)) {
      return this.getData()?.GrowsInWinter ?? false; // L789-792
    }
    return true; // L793
  }

  /**
   * `Tree.IsGrowthBlockedByNearbyTree()` (L797-810): a 192x192 growth box centred a tile up-left
   * of this one, intersecting any other full tree's bounding box, blocks growth at stage 4.
   * The source's `other.Value is Tree` (L804) is a same-module check — `instanceof` within this
   * file only, no cross-port nominal tag needed.
   * @returns {boolean}
   */
  isGrowthBlockedByNearbyTree() {
    const location = this._location; // L799
    const tile = this._tile; // L800
    if (!location?.terrainFeatures) {
      return false;
    }
    const growthRect = {
      x: ((tile.x | 0) - 1) * 64, // L801: `(int)((tile.X - 1f) * 64f)`
      y: ((tile.y | 0) - 1) * 64, // L801
      width: 192, // L801
      height: 192, // L801
    };
    for (const [key, other] of location.terrainFeatures) {
      // L802-807: `Pairs` iteration, skipping this tree's own tile
      if (key !== tileKey(tile.x, tile.y) && other instanceof Tree && other.growthStage >= TREE_STAGE && rectIntersects(other.getBoundingBox(), growthRect)) { // audit-ignore-instanceof: Tree is declared in this same module — a same-file check, not a cross-port one
        return true; // L804-806
      }
    }
    return false; // L809
  }

  /**
   * `Tree.IsLeafy()` (L1034-1050): whether this tree currently wears leaves. The season checks
   * read `Location.IsWinterHere()`/`IsFallHere()` (GameLocation.cs L1427-1430, L1420-1423), which
   * the ported location does not carry — they duck-type to the location's own season
   * ({@link GameLocation#getSeason}, GameLocation.js L2375-2377), Spring by default.
   * @returns {boolean}
   */
  isLeafy() {
    const data = this.getData(); // L1036
    if (data != null && data.IsLeafy) {
      const season = this._location?.getSeason?.() ?? this.localSeason; // L1039 stand-in for `Location.IsWinterHere()`
      if (data.IsLeafyInWinter || season !== SEASON.WINTER) {
        if (!data.IsLeafyInFall) {
          return season !== SEASON.FALL; // L1041-1043: leafy except in fall
        }
        return true; // L1045
      }
      return false; // L1047: winter tree that is not leafy-in-winter
    }
    return false; // L1049
  }
  // -------------------------------------------------------------------------
  // Green rain — StardewValley.TerrainFeatures/Tree.cs L812-867. The green-rain event itself is unported (no weather system
  // flips `isGreenRaining`), so `onGreenRainDay` has no caller in the demo; the method is ported
  // whole so a future weather pass can wire it, with the event's own reads duck-typed neutral.
  // -------------------------------------------------------------------------

  /**
   * `Tree.onGreenRainDay(bool)` (L812-867): the fall-to-green-rain type swap (and its undo).
   * `resetTexture()` (L827, L864) is sprite state — stripped per Rule 6.
   * @param {boolean} [undo=false]
   */
  onGreenRainDay(undo = false) {
    if (undo) {
      if (this.isTemporaryGreenRainTree) {
        this.isTemporaryGreenRainTree = false; // L816-818
        this.treeType = this.treeType === '10' ? BUSHY_TREE : LEAFY_TREE; // L819-826: "10"→"1", else "2"
        // L827: `resetTexture()` — sprite state, stripped
      }
    } else {
      if (this._location == null || this._location.isOutdoors !== true) {
        return; // L832-835: `!Location.IsOutdoors` — ported field (GameLocation.js L350)
      }
      if (this.growthStage < TREE_STAGE) {
        // L836-847: a young tree is fast-tracked to stage 4 and gets three free day-updates;
        // a seed on an object (or a coin toss) stays put.
        if (
          this.growthStage === SEED_STAGE &&
          (treeRandom.NextDouble() < 0.5 || this._location == null || this._location.objects?.has(tileKey(this._tile.x, this._tile.y))) // L838: `objects.ContainsKey(Tile)`
        ) {
          return; // L838-841
        }
        this.growthStage = 4; // L842
        for (let i = 0; i < 3; i++) {
          this.dayUpdate(); // L843-846
        }
      }
      if (this.getData()?.GrowsMoss === true && treeRandom.NextBool()) {
        this.hasMoss = true; // L848-852
      }
      if ((this.treeType === BUSHY_TREE || this.treeType === LEAFY_TREE) && this.growthStage >= TREE_STAGE && treeRandom.NextDouble() < 0.75) {
        // L853-865: `NextBool(0.75)` = `NextDouble() < 0.75` (RandomExtensions.cs L80-86)
        this.isTemporaryGreenRainTree = true; // L855
        this.treeType = this.treeType === BUSHY_TREE ? GREEN_RAIN_TREE_BUSHY : GREEN_RAIN_TREE_LEAFY; // L856-863
        // L864: `resetTexture()` — sprite state, stripped
      }
    }
  }

  // -------------------------------------------------------------------------
  // Day rollover — StardewValley.TerrainFeatures/Tree.cs L869-995. The location calls `dayUpdate()` with NO arguments
  // (GameLocation.js L2324-2343), matching the source's parameterless override; every roll pulls
  // from the module-level {@link treeRandom} stand-in, as the source pulls from `Game1.random`.
  // -------------------------------------------------------------------------

  /**
   * `Tree.dayUpdate()` (L869-995), called by {@link GameLocation#dayUpdate} for every feature.
   * @returns {void}
   */
  dayUpdate() {
    const environment = this._location; // L871
    // L872-888: outside fall/winter, a temporary green-rain tree reverts to its normal type.
    // `Game1.IsFall`/`Game1.IsWinter` are the WORLD season; the ported world is one location, so
    // the location's own season stands in (same bridge as {@link Tree#setSeason}).
    // `IsGreenRainingHere()` is unported → neutral false, so the revert runs whenever the flag is set.
    const worldSeason = environment?.getSeason?.() ?? this.localSeason;
    if (worldSeason !== SEASON.FALL && worldSeason !== SEASON.WINTER) {
      if ((environment == null || environment.isGreenRainingHere?.() !== true) && this.isTemporaryGreenRainTree) {
        this.isTemporaryGreenRainTree = false; // L875-877
        this.treeType = this.treeType === '10' ? BUSHY_TREE : LEAFY_TREE; // L878-885
        // L886: `resetTexture()` — sprite state, stripped
      }
    }
    this.wasShakenToday = false; // L889
    this.setSeason(); // L890
    // L891: `CheckForNewTexture()` — sprite state, stripped
    const data = this.getData(); // L892
    const tile = this._tile; // L893
    if (this.health <= -100) {
      this.destroy = true; // L894-896: a fully-chopped stump is marked for removal (tickUpdate L451-454 does it)
    }
    if (this.tapped) {
      // L898-909: the tapper arm. Tappers are unported (`Object.js` has no `isTapper`/
      // `heldObject`), and nothing in this port ever sets `tapped`, so the arm is dead — the
      // source's "no tapper on the tile → clear the flag" reads duck-typed, the product update
      // (L905-908, `UpdateTapperProduct`) is skipped with this note.
      const tileObject = environment?.getObjectAtTile?.((tile.x | 0), (tile.y | 0)) ?? null; // L900
      if (tileObject == null || tileObject.isTapper !== true) {
        this.tapped = false; // L901-904
      }
    }
    if (this.getMaxSizeHere() > this.growthStage) {
      // L910-918: the growth roll — `NextBool(chance)` is `NextDouble() < chance`
      // (RandomExtensions.cs L80-86); fertilized trees get a second roll at the fertilized chance.
      const chance = data?.GrowthChance ?? 0.2; // L912
      const fertilizedGrowthChance = data?.FertilizedGrowthChance ?? 1; // L913
      if (treeRandom.NextDouble() < chance || (this.fertilized && treeRandom.NextDouble() < fertilizedGrowthChance)) {
        this.growthStage++; // L914-917
      }
    }
    if (this.localSeason === SEASON.WINTER && data != null && data.IsStumpDuringWinter && !(environment?.seedsIgnoreSeasonsHere?.() ?? false)) {
      this.stump = true; // L919-922: winter stumps the species that stumps in winter
    } else if (data != null && data.IsStumpDuringWinter) {
      // L923-928: on day 1 of spring the stump re-sprouts. `Game1.dayOfMonth` duck-types to the
      // farm's `day` field (FarmWorld.js L168, L818); a location without one never fires the arm.
      const dayOfMonth = environment?.day;
      const isSpring = worldSeason === SEASON.SPRING; // L923: `Game1.IsSpring`
      if (dayOfMonth != null && dayOfMonth <= 1 && isSpring) {
        this.stump = false; // L925
        this.health = STARTING_HEALTH; // L926: `health.Value = 10f`
        this.shakeRotation = 0; // L927
      }
    }
    if (this.growthStage >= TREE_STAGE && !this.stump && environment?.isFarm === true && treeRandom.NextDouble() < (data?.SeedSpreadChance ?? 0.15)) {
      // L929-938: a full tree on the FARM spreads seeds to a nearby tile. `environment is Farm`
      // (L929) duck-types to the shell's nominal `isFarm` tag (FarmWorld.js sets it beside
      // `isOutdoors`). Of the L934 open-tile guards: `IsTileOccupiedBy` (L7349) IS ported
      // (GameLocation.js L596, default mask ALL), while `IsNoSpawnTile` (L13130) and
      // `isTileLocationOpen` (L7490-7497 — map-layer semantics) are absent, so they duck-type
      // neutral; `isWaterTile`/`isTileOnMap` are ported (GameLocation.js L2391, L464-467).
      const xCoord = treeRandom.NextMin(-3, 4) + (tile.x | 0); // L931: `Next(-3, 4)`
      const yCoord = treeRandom.NextMin(-3, 4) + (tile.y | 0); // L932
      if (
        !(environment.isNoSpawnTile?.({ x: xCoord, y: yCoord }, 'Tree') ?? false) && // L934: unported → neutral
        (environment.isTileLocationOpen?.({ x: xCoord, y: yCoord }) ?? true) && // L934: unported → neutral
        !(environment.IsTileOccupiedBy?.({ x: xCoord, y: yCoord }) ?? false) && // L934: ported (GameLocation.js L596) — a tile with anything in the ALL mask blocks the spread
        !environment.isWaterTile(xCoord, yCoord) && // L934: ported (GameLocation.js L2391)
        environment.isTileOnMap(xCoord, yCoord) // L934: ported (GameLocation.js L464-467)
      ) {
        environment.setTerrainFeature(new Tree(this.treeType, 0), xCoord, yCoord); // L936: `terrainFeatures.Add(location2, new Tree(treeType, 0))`
      }
    }
    if (this.isTemporaryGreenRainTree && environment?.isGreenhouse === true && (this.localSeason === SEASON.WINTER || this.localSeason === SEASON.FALL)) {
      this.hasSeed = false; // L939-942: a green-rain tree in a greenhouse over winter/fall holds no seed
    } else {
      // L945: `NextBool(SeedOnShakeChance)` — a full tree readies a seed to shake loose
      this.hasSeed = data != null && data.SeedItemId != null && this.growthStage >= TREE_STAGE && treeRandom.NextDouble() < data.SeedOnShakeChance; // L945
    }
    // L947: moss growth accelerates next to a mossy green-rain tree's neighbors
    let accelerateMoss =
      this.growthStage >= TREE_STAGE && worldSeason !== SEASON.WINTER && (this.treeType === '10' || this.treeType === '11') && !this.isTemporaryGreenRainTree; // L947
    if (this.growthStage >= TREE_STAGE && worldSeason !== SEASON.WINTER && !accelerateMoss) {
      // L948-966: the 5x5 scan — a mossy, non-temporary green-rain tree nearby accelerates this one
      for (let x = (tile.x | 0) - 2; x <= (tile.x | 0) + 2; x++) {
        for (let y = (tile.y | 0) - 2; y <= (tile.y | 0) + 2; y++) {
          const tree = environment?.terrainFeatures?.get(tileKey(x, y)) ?? null; // L955: `GetValueOrDefault(v)`
          if (tree instanceof Tree && tree.growthStage >= TREE_STAGE && (tree.treeType === '10' || tree.treeType === '11') && !tree.isTemporaryGreenRainTree && tree.hasMoss) { // audit-ignore-instanceof: Tree is declared in this same module — a same-file check, not a cross-port one
            accelerateMoss = true; // L955-958
            break;
          }
        }
        if (accelerateMoss) {
          break; // L961-964
        }
      }
    }
    // L967: rain doubles the base moss chance. `Game1.isRaining` duck-types to the location's
    // weather flag ({@link GameLocation#isRainingHere}, GameLocation.js L1390-1392), false in the demo.
    let mossChance = environment?.isRainingHere?.() === true ? 0.2 : 0.1; // L967
    if (accelerateMoss && treeRandom.NextDouble() < 0.5) {
      this.growthStage++; // L968-971: acceleration also ages the tree
    }
    if (worldSeason === SEASON.SUMMER && environment?.isGreenRaining !== true && environment?.isRainingHere?.() !== true) {
      // L972-975: a dry summer suppresses moss. `Game1.isGreenRain` unported → neutral false.
      mossChance = 0.033; // L974
    }
    if (accelerateMoss && treeRandom.NextDouble() < 0.5) {
      mossChance += 0.1; // L976-979
    }
    if (this.stopGrowingMoss) {
      this.hasMoss = false; // L980-984: the early-out (set by the unported fertilizer path)
      return;
    }
    if (environment?.isGreenhouse !== true && (this.localSeason === SEASON.WINTER || this.stump)) {
      this.hasMoss = false; // L985-989: winter or stump drops the moss
      return;
    }
    // L990-994: the moss roll — `NextBool(mossChance)`; stage gate is the L42 constant (14)
    if (data?.GrowsMoss === true && this.growthStage >= STAGE_FOR_MOSS_GROWTH && !this.stump && treeRandom.NextDouble() < mossChance) {
      this.hasMoss = true; // L991-994
    }
  }

  /**
   * `Tree.performPlayerEntryAction()` (L997-1002): the base's no-op plus a season/texture refresh.
   * `CheckForNewTexture()` is sprite state — stripped per Rule 6.
   */
  performPlayerEntryAction() {
    this.setSeason(); // L1000
    // L1001: `CheckForNewTexture()` — sprite state, stripped
  }

  /**
   * `Tree.seasonUpdate(bool)` (L1005-1023), called by {@link GameLocation#seasonUpdate}
   * (GameLocation.js L2356-2363) with `onLoad`; answering `true` removes the feature. The fall
   * green-rain swap (L1007-1012) is the source's own 5% roll — `Game1.IsFall` duck-types to the
   * location season, `Location is Town` is unported and never matches (the demo has no Town), and
   * `resetTexture()` is sprite state, stripped. The tapper arm (L1013-1020) is dead — tappers are
   * unported and `tapped` is never set. `loadSprite()` (L1021) is sprite state, stripped.
   * @param {boolean} onLoad
   * @returns {boolean} always `false` (L1022): the feature stays
   */
  seasonUpdate(onLoad) {
    const worldSeason = this._location?.getSeason?.() ?? this.localSeason;
    if (
      onLoad !== true &&
      worldSeason === SEASON.FALL && // L1007: `Game1.IsFall`
      treeRandom.NextDouble() < 0.05 && // L1007
      !this.tapped &&
      (this.treeType === BUSHY_TREE || this.treeType === LEAFY_TREE) &&
      this.growthStage >= TREE_STAGE &&
      this._location != null &&
      this._location.isTown !== true && // L1007: `!(Location is Town)` — Town unported → neutral
      this._location.isGreenhouse !== true // L1007: `!Location.IsGreenhouse` — ported field (GameLocation.js L364)
    ) {
      this.treeType = this.treeType === BUSHY_TREE ? GREEN_RAIN_TREE_BUSHY : GREEN_RAIN_TREE_LEAFY; // L1009
      this.isTemporaryGreenRainTree = true; // L1010
      // L1011: `resetTexture()` — sprite state, stripped
    }
    if (this.tapped && this._location != null) {
      // L1013-1020: the tapper removal sweep — tappers unported, `tapped` never set; dead arm, cited.
    }
    // L1021: `loadSprite()` — sprite state, stripped
    return false; // L1022
  }

  /**
   * `Tree.isActionable()` (L1025-1032): a tapped tree is never actionable; otherwise stage ≥ 3.
   * @returns {boolean}
   */
  isActionable() {
    if (!this.tapped) {
      return this.growthStage >= BUSH_STAGE; // L1027-1029
    }
    return false; // L1031
  }

  /**
   * `Tree.setSeason()` (L1611-1615): the location's season. The source's Desert/MineShaft →
   * Spring arm (L1614) collapses — the demo grows trees only outdoors, and no ported location
   * carries the Desert/MineShaft identity the check reads; {@link GameLocation#getSeason}
   * (GameLocation.js L2375-2377) answers the location's own season, Spring by default, which is
   * what `Game1.GetSeasonForLocation(location)` (Game1.cs L10563-10566) resolves to for a
   * non-overriding location.
   */
  setSeason() {
    this.localSeason = this._location?.getSeason?.() ?? SEASON.SPRING; // L1613-1614
  }
  // -------------------------------------------------------------------------
  // Tool actions — StardewValley.TerrainFeatures/Tree.cs L1074-1273 (`performToolAction`) and the destroy helpers
  // it calls (L1275-1338, L1433-1481, L1483-1608). The Axe arm is the felling path:
  // `Axe.doFunction` asks `performToolAction(this, 0, tile)` and removes the feature on a
  // `true` answer (Axe.cs L81-84, ported at Axe.js L189-196).
  // -------------------------------------------------------------------------

  /**
   * `Tree.performToolAction(Tool, int, Vector2)` (L1074-1273): answer `true` when the feature
   * comes off the map — a felled tree, a destroyed bush, sprout or seed. `toolUser` resolves
   * `t.getLastFarmerToUse()` the way the port answers it everywhere (`tool.lastUser`, Tool.js
   * L142-143; Chest.js L314 precedent).
   * @param {Object|null} tool @param {number} [explosion=0] @param {{ x: number, y: number }} tileLocation
   * @returns {boolean}
   */
  performToolAction(tool, explosion = 0, tileLocation) {
    const location = this._location; // L1076: `Location ?? Game1.currentLocation` — `currentLocation` unported; a tree under a tool always carries its location
    const toolUser = tool?.getLastFarmerToUse?.() ?? tool?.lastUser ?? null; // the `t.getLastFarmerToUse()` reads below
    if (explosion > 0) {
      this.tapped = false; // L1077-1080
    }
    if (this.health <= -99) {
      return false; // L1081-1084: a felled stump takes no more tool actions
    }
    if (this.growthStage >= TREE_STAGE) {
      if (this.hasMoss) {
        // L1087-1115: the moss harvest — item, XP, debris, shake, stage rollback.
        const moss = Tree.createMossItem(location); // L1089
        toolUser?.gainExperience?.(2, moss.stack); // L1090-1093: `gainExperience` unported → no-op, cited
        this.hasMoss = false; // L1094
        // L1095: `createMultipleItemDebris(moss, (tx, ty - 1) * 64, -1, location, …)` — the Q-120
        // collapse: one debris carrying the whole stack, spawned at tile `(tx, ty - 1)`.
        location?.spawnObjectDebris?.('(O)Moss', tileLocation.x | 0, (tileLocation.y | 0) - 1, toolUser, moss.stack);
        location?.stats?.increment?.('mossHarvested'); // L1096: `Game1.stats` unported → duck-typed no-op
        this.shake(tileLocation, true); // L1097
        this.growthStage = 12 - moss.stack; // L1098: harvesting moss rolls the tree back
        // L1099: `playSound("moss_cut")` — audio unported. L1100-1114: the six green
        // `TemporaryAnimatedSprite` puffs — visual, stripped per Rule 6 (rolls included).
      }
      if (this.tapped) {
        return false; // L1116-1119: tappers unported and `tapped` never set — dead arm, cited
      }
      if (isKindOf(tool, 'Axe')) {
        // L1120-1156: the Axe arm.
        // L1122: `playSound("axchop", tileLocation)` — audio unported.
        this.lastPlayerToHit = toolUser; // L1123: the port holds the farmer object, not the NetLong id (Chest.js L314 precedent)
        // L1124: `location.debris.Add(new Debris(12, Game1.random.Next(1, 3), toolUser.GetToolLocation() + {16, 0}, toolUser.Position, 0, GetChopDebrisColor()))`
        // — a cosmetic wood-chip burst: the 6-arg ctor (Debris.cs L247-254) sets `debrisType = CHUNKS`
        // and `chunkType = 12`, so it is NOT collectible (the bare-itemId collect arm rejects it,
        // Debris.js L532-540; `updateChunks` removes it after the 600 ms wait, Debris.js L579-591).
        // The port spawns it through the chunks seam ({@link GameLocation#spawnChunksDebris}); the
        // +16px tool offset, `toolUser.Position` scatter reference and the chip colour
        // (`GetChopDebrisColor`, L1053-1072 — paint, Rule 6) collapse into the seam, cited.
        location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(1, 3), toolUser);
        // L1125-1134: the Town path guard — Town unported, never matches; skipped, cited.
        // L1135-1142: the secret-note roll — `HasUnlockedAreaSecretNotes`/`tryToCreateUnseenSecretNote` unported; skipped, cited.
        // L1143-1146: the mystery-box roll — `Utility.tryRollMysteryBox` unported; skipped, cited.
        // L1147-1151: the `Book_Woodcutting` roll — `stats`/`mailReceived` unported; skipped, cited.
        // L1152-1155: the rare-object roll — `Utility.trySpawnRareObject` unported; skipped, cited.
      } else if (explosion <= 0) {
        return false; // L1157-1160: a non-Axe tool with no explosion does nothing to a full tree
      }
      this.shake(tileLocation, true); // L1161
      let damage; // L1162
      if (explosion > 0) {
        damage = explosion; // L1163-1165
        // L1166-1169: the Town guard — Town unported, never matches; skipped, cited.
      } else {
        if (tool == null) {
          return false; // L1171-1176
        }
        // L1177-1185: the axe-tier damage table
        damage =
          tool.upgradeLevel === 0 ? 1 :
          tool.upgradeLevel === 1 ? 1.25 :
          tool.upgradeLevel === 2 ? 1.67 :
          tool.upgradeLevel === 3 ? 2.5 :
          tool.upgradeLevel === 4 ? 5 :
          tool.upgradeLevel + 1;
      }
      // L1187-1199: the ShavingEnchantment chip drop — enchantments are unported
      // (`hasEnchantmentOfType` absent from the ported Tool), so the arm never fires; its
      // `(O)259`/`(O)420`/`(O)709`/`"388"` debris table is skipped with this note.
      this.health -= damage; // L1200
      if (this.health <= 0 && this.performTreeFall(tool, explosion, tileLocation)) {
        return true; // L1201-1204: the felled tree comes off the map
      }
    } else if (this.growthStage >= BUSH_STAGE) {
      // L1206-1238: the bush arm
      if (tool != null && tool.name.includes('Ax')) {
        // L1208: `t.Name.Contains("Ax")` — the nominal string check against the ported `name`
        // (Tool.js L113), the same bridge the source's own `Contains` reads. L1210/L1213:
        // `playSound("axchop")`/`playSound("leafrustle")` — audio unported.
        // L1215: `location.debris.Add(new Debris(12, Next(upgradeLevel * 2, upgradeLevel * 4), toolLocation + {16, 0}, StandingPixel, 0))`
        // — a cosmetic chip burst, the same non-collectible form as the L1124 arm above; the port
        // spawns it through the chunks seam ({@link GameLocation#spawnChunksDebris}), collapsing the
        // +16px tool offset and the `StandingPixel` scatter reference into the tile-centre origin.
        location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(tool.upgradeLevel * 2, tool.upgradeLevel * 4), toolUser);
      } else if (explosion <= 0) {
        return false; // L1217-1220
      }
      this.shake(tileLocation, true); // L1221
      // L1222-1231: the bush damage — an explosion passes through, else the bush tier table
      const damage2 =
        explosion > 0 ? explosion :
        tool.upgradeLevel === 0 ? 2 :
        tool.upgradeLevel === 1 ? 2.5 :
        tool.upgradeLevel === 2 ? 3.34 :
        tool.upgradeLevel === 3 ? 5 :
        tool.upgradeLevel === 4 ? 10 :
        10 + (tool.upgradeLevel - 4);
      this.health -= damage2; // L1232
      if (this.health <= 0) {
        this.performBushDestroy(tileLocation); // L1233-1236
        return true;
      }
    } else if (this.growthStage >= SPROUT_STAGE) {
      // L1239-1257: the sprout arm
      if (explosion > 0) {
        // L1241-1245: `playSound("cut")` — audio unported; the sprout comes off either way
        return true;
      }
      if (tool != null && tool.name.includes('Axe')) {
        // L1246-1250: `playSound("axchop")` — audio unported. L1249:
        // `createRadialDebris(location, 12, X, Y, Next(10, 20), resource: false)` — the cosmetic
        // chip scatter (Game1.cs L10776-10785: four `numberOfChunks / 4` bursts from the tile
        // corner +64, scatter refs ±64 px). Collapsed to ONE burst at the tile centre per the
        // Q-120 precedent, through the chunks seam ({@link GameLocation#spawnChunksDebris}) —
        // non-collectible, culled after 600 ms.
        location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(10, 20));
      }
      if (isKindOf(tool, 'Axe') || isKindOf(tool, 'Pickaxe') || isKindOf(tool, 'Hoe') || isKindOf(tool, 'MeleeWeapon')) {
        // L1251-1256: `playSound("cut")` — audio unported; the sprout is destroyed
        this.performSproutDestroy(tool, tileLocation);
        return true;
      }
    } else {
      // L1258-1271: the seed arm
      if (explosion > 0) {
        return true; // L1260-1263
      }
      if (tool != null && (tool.name.includes('Axe') || tool.name.includes('Pick') || tool.name.includes('Hoe'))) {
        // L1264-1270: `playSound("woodyHit")`/`playSound("axchop")` — audio unported
        this.performSeedDestroy(tool, tileLocation);
        return true;
      }
    }
    return false; // L1272
  }

  /**
   * `Tree.CreateMossItem()` (L1275-1279, static): 1-2 moss on a seeded roll. The source seeds
   * `Utility.CreateRandom(Game1.uniqueIDForThisGame, Game1.stats.Get("mossHarvested") * 50)` —
   * both globals are unported, so the port takes them from the location: `uniqueIdForThisGame`
   * is the ported field (GameLocation.js L280) and `stats` duck-types to 0 (the demo never
   * increments it).
   * @param {Object|null} [location=null]
   * @returns {{ qualifiedItemId: string, stack: number }}
   */
  static createMossItem(location = null) {
    const rand = createRandomFromSeeds(location?.uniqueIdForThisGame ?? 0, (location?.stats?.get?.('mossHarvested') ?? 0) * 50); // L1277
    return { qualifiedItemId: '(O)Moss', stack: rand.NextMin(1, 3) }; // L1278: `ItemRegistry.Create("(O)Moss", rand.Next(1, 3))`
  }

  /**
   * `Tree.fertilize()` (L1281-1299): tree fertiliser marks the tree fertilized. The two red
   * messages (L1286, L1292 — `showRedMessageUsingLoadString`, UI) and the three `playSound`
   * calls (L1287, L1293, L1297 — audio unported) are stripped, cited.
   * @returns {boolean}
   */
  fertilize() {
    if (this.growthStage >= TREE_STAGE) {
      return false; // L1284-1289: a full tree is already as big as it gets
    }
    if (this.fertilized) {
      return false; // L1290-1295: already fertilized
    }
    this.fertilized = true; // L1296
    return true;
  }

  /**
   * `Tree.instantDestroy(Vector2)` (L1301-1319): the debug/cheat removal — every stage answers
   * through its own destroy path.
   * @param {{ x: number, y: number }} tileLocation
   * @returns {boolean} always `true`
   */
  instantDestroy(tileLocation) {
    if (this.growthStage >= TREE_STAGE) {
      return this.performTreeFall(null, 0, tileLocation); // L1303-1306
    }
    if (this.growthStage >= BUSH_STAGE) {
      this.performBushDestroy(tileLocation); // L1307-1311
      return true;
    }
    if (this.growthStage >= SPROUT_STAGE) {
      this.performSproutDestroy(null, tileLocation); // L1312-1316
      return true;
    }
    this.performSeedDestroy(null, tileLocation); // L1317-1318
    return true;
  }

  /**
   * `Tree.performSeedDestroy(Tool, Vector2)` (L1321-1338): destroying a seed drops its seed
   * back, but only for a forager (skill 2 ≥ 1). L1324's `TemporaryAnimatedSprite` is visual —
   * stripped per Rule 6. The skill reads duck-type to `getUnmodifiedSkillLevel` (the ported
   * answer — Farmer.js L2179-2196, case 2 = foraging); `lastPlayerToHit` is the farmer object
   * the port stores, so the `!= 0L` id check becomes a null check.
   * @param {Object|null} tool @param {{ x: number, y: number }} tileLocation
   */
  performSeedDestroy(tool, tileLocation) {
    const data = this.getData(); // L1325
    if (data != null && data.SeedItemId != null) {
      // L1328-1336: the who-gets-the-seed resolution — the last hitter if they forage, else the
      // local player if they forage. `createMultipleObjectDebris(…, 1, …)` (N = 1) collapses to
      // the ported one-debris seam (Q-120).
      const lastHitBy = this.lastPlayerToHit ?? this._location?.player ?? null;
      if (lastHitBy != null && (lastHitBy.getUnmodifiedSkillLevel?.(2) ?? 0) >= 1) {
        // L1329-1332: `lastPlayerToHit != 0 && getEffectiveSkillLevel(2) >= 1`
        this._location?.spawnObjectDebris?.(data.SeedItemId, tileLocation.x | 0, tileLocation.y | 0, tool?.getLastFarmerToUse?.() ?? tool?.lastUser ?? null, 1);
      } else if ((this._location?.player?.getUnmodifiedSkillLevel?.(2) ?? 0) >= 1) {
        // L1333-1336: `Game1.player.getEffectiveSkillLevel(2) >= 1`
        this._location?.spawnObjectDebris?.(data.SeedItemId, tileLocation.x | 0, tileLocation.y | 0, this._location?.player ?? null, 1);
      }
    }
  }

  /**
   * `Tree.performSproutDestroy(Tool, Vector2)` (L1433-1442): the 10-20 chip scatter plus the
   * foraging-level wood drop. L1441's `TemporaryAnimatedSprite` is visual — stripped per Rule 6.
   * The L1436 radial (`resource: false`) is the cosmetic form → the chunks seam (Q-120 collapse);
   * the L1439 `createDebris(12, …, 1)` is a real collectible drop → the resource seam. The source's
   * `Game1.recentMultiplayerRandom` (L1437) collapses to `treeRandom` (multiplayer always false).
   * @param {Object|null} tool @param {{ x: number, y: number }} tileLocation
   */
  performSproutDestroy(tool, tileLocation) {
    // L1436: `createRadialDebris(location, 12, tx, ty, Next(10, 20), resource: false)` — cosmetic, culled
    this._location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(10, 20));
    const toolUser = tool?.getLastFarmerToUse?.() ?? tool?.lastUser ?? null;
    if (tool != null && tool.name.includes('Axe') && treeRandom.NextDouble() < (toolUser?.getUnmodifiedSkillLevel?.(2) ?? 0) / 10) {
      // L1437-1440: `t.Name.Contains("Axe") && NextDouble() < ForagingLevel / 10` → one wood chunk
      // — L1439 `Game1.createDebris(12, tx, ty, 1)`: a REAL collectible drop, resource seam.
      this._location?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, tileLocation.x | 0, tileLocation.y | 0, toolUser, 1);
    }
  }

  /**
   * `Tree.performBushDestroy(Vector2)` (L1444-1481): the 20-30 chip scatter, the wood drop and
   * the ChopItems table. The multiplayer `r` seed arm (L1464-1468) collapses — multiplayer is
   * always false — leaving the single-player
   * `Utility.CreateRandom(uniqueID, DaysPlayed, x * 7.0, y * 11.0)` seed (L1471), bridged over the
   * location's stand-in globals straight off them, the Grass.js `setUpRandom` pattern (Grass.js
   * L584-588) — NOT {@link GameLocation#daySaveRandom}, whose fold is `CreateDaySaveRandom`.
   * @param {{ x: number, y: number }} tileLocation
   */
  performBushDestroy(tileLocation) {
    const data = this.getData(); // L1447
    if (data == null) {
      return; // L1448-1451
    }
    const lastHitBy = this.lastPlayerToHit ?? this._location?.player ?? null; // L1452: `GetPlayer(lastPlayerToHit) ?? MasterPlayer`
    // L1453: `createRadialDebris(…, Next(20, 30), resource: false, …, GetChopDebrisColor(data))` —
    // the cosmetic form → the chunks seam (Q-120 collapse; the colour is paint, Rule 6)
    this._location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(20, 30));
    if (data.DropWoodOnChop || data.DropHardwoodOnLumberChop) {
      // L1454-1457: `createDebris(12, tx, ty, (professions.Contains(12) ? 1.25 : 1) * 4)` — the
      // Forestry profession (12) is unported, so the multiplier reads neutral 1. L1456 is a REAL
      // collectible drop (Game1.createDebris, resource form), so it stays on the resource seam.
      const woodcutting = lastHitBy?.professions?.includes?.(12) === true ? 1.25 : 1;
      this._location?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, tileLocation.x | 0, tileLocation.y | 0, lastHitBy, Math.trunc(woodcutting * 4));
    }
    if (data.ChopItems == null || data.ChopItems.length <= 0) {
      return; // L1458-1462
    }
    // L1463-1472: the single-player day-save seed (multiplayer arm collapses, as above)
    const bushUniqueId = this._location?.uniqueIdForThisGame ?? 0; // L1471: `Game1.uniqueIDForThisGame` (unported global)
    const bushDaysPlayed = this._location?.daysPlayed ?? 0; // L1471: `Game1.stats.DaysPlayed` (unported global)
    const r = createRandomFromSeeds(bushUniqueId, bushDaysPlayed, (tileLocation.x | 0) * 7.0, (tileLocation.y | 0) * 11.0); // L1471
    for (const drop of data.ChopItems) {
      // L1473-1480: every entry resolves through the `tryGetDrop` stub (ItemQueryResolver
      // unported), so nothing drops here; the loop shape is ported, cited.
      const item = this.tryGetDrop(drop, r, lastHitBy, 'ChopItems'); // L1475
      if (item != null) {
        this._location?.spawnObjectDebris?.(item.qualifiedItemId, tileLocation.x | 0, tileLocation.y | 0, lastHitBy, item.stack ?? 1); // L1478
      }
    }
  }

  /**
   * `Tree.performTreeFall(Tool, int, Vector2)` (L1483-1608): the felling. First hit on a
   * standing tree turns it into a falling stump (the tickUpdate falling branch then drops the
   * loot); a second hit on the stump pins `health = -100` and drops the stump's own wood.
   * `Location.objects.Remove(Tile)` (L1487) is ported against the tile-keyed dictionary. All
   * `playSound` calls (L1493, L1600 — audio unported) and the `gainExperience`/`stats` reads
   * (L1500, L1509, L1516 — unported, duck-typed no-ops) are cited at each site.
   * @param {Object|null} tool @param {number} explosion @param {{ x: number, y: number }} tileLocation
   * @returns {boolean} `true` when the feature comes off the map (L1602-1605)
   */
  performTreeFall(tool, explosion, tileLocation) {
    const location = this._location; // L1485
    const data = this.getData(); // L1486
    location?.objects?.delete(tileKey(this._tile.x, this._tile.y)); // L1487: `Location.objects.Remove(Tile)`
    this.tapped = false; // L1488
    const toolUser = tool?.getLastFarmerToUse?.() ?? tool?.lastUser ?? null;
    if (!this.stump) {
      // L1489-1511: the first hit — the tree becomes a falling stump
      if (tool != null || explosion > 0) {
        // L1491-1494: `playSound("treecrack")` — audio unported
      }
      this.stump = true; // L1495
      this.health = 5; // L1496
      this.falling = true; // L1497: the tickUpdate falling branch (ported above) does the loot drops
      if (tool != null && toolUser?.isLocalPlayer === true) {
        // L1498-1510: the local player's felling reward — `gainExperience(2, 14)` (L1500) and
        // `stats.Increment("TreesChopped", 1)` (L1509) are unported, duck-typed no-ops.
        toolUser.gainExperience?.(2, 14);
        if (toolUser == null) {
          this.shakeLeft = true; // L1501-1504: unreachable behind the L1498 guard (Q-125) — ported verbatim
        } else {
          this.shakeLeft = toolUser.standingPixel.x > (tileLocation.x + 0.5) * 64; // L1507: the fall leans away from the farmer
        }
        toolUser.stats?.increment?.('TreesChopped', 1); // L1509: unported → no-op
      }
    } else {
      // L1512-1606: the stump hit — pin the health, drop the stump's wood
      if (tool != null && this.health !== -100 && toolUser?.isLocalPlayer === true) {
        toolUser.gainExperience?.(2, 2); // L1514-1517: unported → no-op
      }
      this.health = -100; // L1518: the removal pin — dayUpdate (L894-896) marks `destroy`, tickUpdate removes
      if (data != null) {
        // L1521: `createRadialDebris(…, Next(30, 40), resource: false, …, GetChopDebrisColor(data))`
        // — the cosmetic form → the chunks seam (Q-120 collapse; the colour is paint, Rule 6)
        location?.spawnChunksDebris?.(12, tileLocation.x | 0, tileLocation.y | 0, treeRandom.NextMin(30, 40));
        // L1522-1531: the single-player day-save seed (multiplayer arm collapses, as above)
        const stumpUniqueId = location?.uniqueIdForThisGame ?? 0; // L1530: `Game1.uniqueIDForThisGame` (unported global)
        const stumpDaysPlayed = location?.daysPlayed ?? 0; // L1530: `Game1.stats.DaysPlayed` (unported global)
        const r = createRandomFromSeeds(stumpUniqueId, stumpDaysPlayed, (tileLocation.x | 0) * 7.0, (tileLocation.y | 0) * 11.0); // L1530
        if (toolUser == null) {
          // L1532-1545: no tool user (an explosion, say) — two sap. The source's
          // `location.Equals(Game1.currentLocation)` check collapses: the demo has one location,
          // so the `createMultipleObjectDebris("(O)92", tx, ty, 2, location)` arm always runs
          // (Q-120 collapse, N = 2); the L1538-1544 else is skipped, cited.
          location?.spawnObjectDebris?.('(O)92', tileLocation.x | 0, tileLocation.y | 0, null, 2);
        } else {
          // L1546-1601: the tool-user arm. The multiplayer sub-arm (L1549-1571) collapses —
          // multiplayer always false.
          const lastHitBy = this.lastPlayerToHit ?? location?.player ?? null; // L1548
          if (data.DropWoodOnChop) {
            // L1574-1577: `createRadialDebris(…, (prof12 ? 1.25 : 1) * (5 + extraWoodCalculator), resource: true)`
            // — ONE collectible radial drop, and unlike the tickUpdate wood drop (L533-534) there is
            // no cosmetic companion here; the Q-120 collapse folds the four-way scatter into this
            // single resource-debris call.
            const woodcutting = lastHitBy?.professions?.includes?.(12) === true ? 1.25 : 1;
            location?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, tileLocation.x | 0, tileLocation.y | 0, lastHitBy, Math.trunc(woodcutting * (5 + this.extraWoodCalculator(tileLocation))));
          }
          if (data.ChopItems != null && data.ChopItems.length > 0) {
            // L1578-1593: the ChopItems table — every entry resolves through the `tryGetDrop`
            // stub, so nothing drops; the `(O)420`→`(O)422` rewrite (L1586-1589) and the
            // `createMultipleItemDebris` spawn (L1590) are cited inside the stub's dead arm.
            for (const drop2 of data.ChopItems) {
              const item2 = this.tryGetDrop(drop2, r, lastHitBy, 'ChopItems'); // L1583
              if (item2 != null) {
                location?.spawnObjectDebris?.(item2.qualifiedItemId, tileLocation.x | 0, tileLocation.y | 0, lastHitBy, item2.stack ?? 1); // L1590
              }
            }
          }
        }
        // L1596-1599: the Qi bean roll — `SpecialOrderRuleActive` unported; skipped, cited.
        // L1600: `playSound("treethud")` — audio unported.
      }
      if (!this.falling) {
        return true; // L1602-1605: the stump is done — it comes off the map
      }
    }
    return false; // L1607
  }
}

// ---------------------------------------------------------------------------
// Stripped per Rule 6 (ports expose state, not pixels): the two draw methods —
// `Tree.drawInMenu` (StardewValley.TerrainFeatures/Tree.cs L1617-1641) and `Tree.draw` (L1642-1712) — and the
// sprite-state trio `CheckForNewTexture` (L301-312), `resetTexture` (L314-327)
// and the base `loadSprite` (TerrainFeature.cs L101-103) carry no simulation
// state beyond what the fields above already hold (`growthStage`, `treeType`,
// `stump`, `flipped`, `shakeRotation`, `alpha`); the shell's procedural painters
// draw a tree from that state (`src/games/harvest-hollow/render/`). Each call
// site is cited at the point where the source would have run it.
// ---------------------------------------------------------------------------