/**
 * GameLocation.js — Phase 4: Environment & Collision.
 *
 * A surgical port of `StardewValley/GameLocation.cs` (17,343 lines in the decompiled source, of which
 * this file uses fewer than 400). `GameLocation` is the primary container for a scene: it owns the tile
 * map, the entity collections, and — most importantly — Stardew's own collision rules, which the farmer
 * asks about on every step (`Farmer.movePosition` calls `currentLocation.isCollidingPosition` seven
 * times: `Farmer.cs` L8548, L8638, L8645, L8658-8680).
 *
 * What is ported, and nothing else:
 *   1. The collision core. `isCollidingPosition` (L2494-2897) plus its two corner helpers
 *      `_TestCornersWorld` (L2368-2387) and `_TestCornersTiles` (L2389-2420), `IsOutOfBounds`
 *      (L2480-2492), `isTilePassable` (L2899-2912) and `isTileOnMap` (L2933-2954). Only the parts that
 *      test a rectangle against tile coordinates, map bounds and tile properties: the Back/Buildings
 *      layer property checks (L2727-2854) and the `objects` / `terrainFeatures` checks (L2652-2690).
 *   2. The container skeleton: `characters` (L247), `objects` and `terrainFeatures` (L296) as tile
 *      keyed dictionaries, `map` (L239), and the update cascade (`updateCharacters`, L4326-4350).
 *   3. Nothing of the draw order. `GameLocation.draw` (L16034+), `drawBackground` (L15802) and
 *      `drawAboveAlwaysFrontLayer` (L3473) are porting Rule 6 ("state, never pixels"): the shell's
 *      `SceneRenderer` walks `characters` / `objects` / `terrainFeatures` / `resourceClumps` and owns
 *      the pixels; this class only holds the state they read.
 *   4. The stone-drop surface (Phase 11.5): {@link GameLocation#onStoneDestroyed} (L14836-14887),
 *      {@link GameLocation#breakStone} (L14889-15130) and the debris stand-ins —
 *      {@link GameLocation#spawnObjectDebris} / {@link GameLocation#spawnResourceDebris} (Game1.cs
 *      L10871-10875 / L10679-10686) and {@link GameLocation#updateDebris} (GameLocation.cs L4153).
 *      The physics and collection live in `src/js/debris/`.
 *
 * Deliberately NOT ported (each is called out again where the source line would have been):
 *   - Multiplayer sync and every `NetField*`/`NetCollection` subscription; the collections here are
 *     plain arrays/Maps.
 *   - Lighting, weather, critters, projectiles, events, warps, doors, pathfinding nodes. (Debris is
 *     the exception — the stone-drop surface ports it; see item 4 above.)
 *   - `SpriteBatch` and every draw method that hangs off it (Rule 6, see above).
 *   - Water tiles and rafts. The source paints water from animated tilesets
 *     (`drawWater` L15806-15823, `drawWaterTile` L15825-15839) and gates a whole slice of
 *     `isCollidingPosition` behind `Game1.player.isRafting` (L2766, L2876-2895). That belongs in a
 *     `WaterManager` module, not here, so `waterTiles` does not exist yet.
 *   - Entity types that do not exist yet in Harvest Hollow: animals (L191), buildings (L185),
 *     furniture (L452), largeTerrainFeatures (L286). Their checks all sit in the same block
 *     (L2563-2648) and are replaced by the single overridable hook
 *     {@link GameLocation#testEntityCollisions}, so the call order still matches the source.
 *     Resource clumps (L284) are the exception — the mining phase ports them: they live in
 *     {@link GameLocation#resourceClumps}, tick in {@link GameLocation#update}, and are read by
 *     {@link GameLocation#performToolAction}, but their *collision* check (inside the same skipped
 *     block) does not exist yet.
 *
 * Conventions (same as `Character.js` / `Farmer.js`):
 *   - Rectangles are `{ x, y, width, height }` in world pixels, i.e. `Microsoft.Xna.Framework.Rectangle`
 *     with `Right = X + Width` and `Bottom = Y + Height` (both exclusive edges).
 *   - Tile coordinates are integers; `tileSize` is the source's literal 64, held on the instance because
 *     Harvest Hollow renders at a smaller tile (see {@link GameLocation#tileSize}).
 *   - `update(deltaTime, engine)` mutates state; nothing here reads a canvas.
 *
 * @module GameLocation
 */

// The source's tile edge in pixels, the layer names, the season names, the tile-key form and the
// rectangle math live in `constants.js` so `Crop`/`HoeDirt`/`Tree`/`Grass` and the host-side engine
// modules can read them without importing this module (porting Rule 5); they are re-exported here
// so existing consumers keep working.
import { SOURCE_TILE_SIZE, LAYER, SEASON, tileKey, rightOf, bottomOf, rectIntersects } from '../constants.js';
import { createDaySaveRandom, createRandomFromSeeds } from '../random.js';
import { Debris, DEBRIS_TYPE } from '../debris/Debris.js';
import { globalRandom, getAwayFromPlayerTrajectory } from '../utility.js';

export { SOURCE_TILE_SIZE, LAYER, SEASON, tileKey, rectIntersects };

/**
 * `StardewValley.CollisionMask` (CollisionMask.cs L5-18), a `[Flags] byte` enum: which entity lists a
 * tile query scans. The values are the source's, as plain integers combined with `|` and tested with `&` —
 * the C# `HasFlag` reads become bit tests, which is the bitmask alternative the porting rules ask for.
 * `ALL` is the enum's own combination of the eight flags (L17), and `~mask` in the source works here
 * because the flags are small positive integers.
 */
export const COLLISION_MASK = Object.freeze({
  NONE: 0, // L8
  BUILDINGS: 1, // L9
  CHARACTERS: 2, // L10
  FARMERS: 4, // L11
  FLOORING: 8, // L12
  FURNITURE: 0x10, // L13
  OBJECTS: 0x20, // L14
  TERRAIN_FEATURES: 0x40, // L15
  LOCATION_SPECIFIC: 0x80, // L16
  ALL: 1 | 2 | 4 | 8 | 0x10 | 0x20 | 0x40 | 0x80, // L17
});

/**
 * A tile's two property dictionaries, from `xTile`:
 *   - `properties`      — per-tile properties, the ones a map editor sets (`Tile.Properties`).
 *   - `indexProperties` — per-tile-index properties from the tilesheet (`Tile.TileIndexProperties`).
 * Both are checked in that order everywhere, and only key *presence* matters, never the value.
 *
 * @typedef {Object} TileLike
 * @property {Record<string, string>} [properties]
 * @property {Record<string, string>} [indexProperties]
 */

/**
 * The `xTile.Framework.Map` stand-in a location is built on. The demo's `FarmWorld` implements one over
 * its generated tile grid; a real `.tbin` loader would implement the same three members.
 *
 * @typedef {Object} LocationMap
 * @property {number} layerWidth           `map.Layers[0].LayerWidth` in tiles.
 * @property {number} layerHeight          `map.Layers[0].LayerHeight` in tiles.
 * @property {number} [tileSize]           Pixels per tile when it differs from the location's.
 * @property {(layer: string, tx: number, ty: number) => TileLike|null} getTile
 *   `map.RequireLayer(name).Tiles[x, y]`: `null` when the cell holds nothing.
 * @property {(x: number, y: number, layer: string, tilesheetId?: string|null) => boolean} [hasTileAt]
 *   `map.HasTileAt(x, y, layer, tilesheetId)` (GameLocation.cs L14737): a tile exists here on that sheet;
 *   `null`/absent `tilesheetId` asks for any sheet.
 * @property {(x: number, y: number, layer: string, tilesheetId?: string|null) => number} [getTileIndexAt]
 *   `map.GetTileIndexAt(x, y, layer, tilesheetId)` (GameLocation.cs L14786): the tile's sprite index on
 *   that sheet, or -1 when no tile matches.
 * @property {(layer: string, tx: number, ty: number, tile: TileLike) => void} [setTile]
 *   `mapLayer.Tiles[x, y] = tile` (GameLocation.cs L14600): store a freshly built tile. Only
 *   {@link GameLocation#setMapTile}'s recreate branch calls it.
 */

/**
 * An entity that can be collided with. `objects` entries are asked `isPassable()` with no argument
 * (L2656); `terrainFeatures` entries are asked `isPassable(character)` (L2687). Both answer with
 * `getBoundingBox()` (L2660, L2681). `doCollisionAction` is optional (L2683).
 *
 * @typedef {Object} CollidableEntity
 * @property {() => boolean} [isPassable]
 * @property {() => { x: number, y: number, width: number, height: number }} [getBoundingBox]
 * @property {(box: Object, power: number, tile: { x: number, y: number }, who: Object|null) => void} [doCollisionAction]
 */

/**
 * The farmer's own `TemporaryPassableTiles` (`Farmer.cs`, surfaced at L2532): boxes the player has
 * briefly made walkable, e.g. while swinging a scythe. Not ported — no tool swings have that state yet —
 * so every branch that consulted it is guarded by `null`, exactly as the source does for NPCs.
 *
 * @typedef {{ contains: (x: number, y: number) => boolean, intersects: (box: Object) => boolean }} PassableTiles
 */

/** @returns {number} `Microsoft.Xna.Framework.Rectangle.Center.X` (float, divided later). */
function centerXOf(rect) {
  return rect.x + rect.width / 2;
}

/** @returns {number} `Microsoft.Xna.Framework.Rectangle.Center.Y` */
function centerYOf(rect) {
  return rect.y + rect.height / 2;
}

/**
 * `Microsoft.Xna.Framework.Rectangle.Contains(Point)` — the low edges inclusive, the high edges
 * exclusive (the inverse pairing `rectIntersects` cites above). The reader is the resource-clump
 * loop of {@link GameLocation#performToolAction} (GameLocation.cs L16292), which tests the aimed
 * tile point against the clump's bounding box.
 * @param {Object} rect @param {number} px @param {number} py
 * @returns {boolean}
 */
function rectContains(rect, px, py) {
  return px >= rect.x && px < rightOf(rect) && py >= rect.y && py < bottomOf(rect);
}

/** Reads a tile property the way xTile does: presence only, never the value. */
function hasKey(properties, key) {
  return !!properties && Object.prototype.hasOwnProperty.call(properties, key);
}

/**
 * Integer tile coordinate, matching C# `int / int` (truncates toward zero) rather than `Math.floor`.
 * The distinction only shows up on negative coordinates, where it matters that it agrees with the
 * source: `-1 / 64` is `0` in C#, so a box one pixel off the left edge still tests tile column 0.
 */
function divTile(pixel, tileSize) {
  return Math.trunc(pixel / tileSize);
}

/** A tile coordinate pair, in the shape `_testCornersTiles` hands to its callback. */
function tilePoint(x, y) {
  return { x, y };
}

/** Two tile points are equal iff both components are, like `Vector2 !=`. */
function sameTile(a, b) {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y);
}

/**
 * `Microsoft.Xna.Framework.Rectangle.Center` — `X + Width / 2` with integer division, the truncated
 * form the combat debris origins read (GameLocation.cs L4744/L4749's `monsterBox.Center`). The
 * module's `centerXOf`/`centerYOf` are the float variants for the tile-division reads.
 * @param {{ x: number, y: number, width: number, height: number }} box
 * @returns {{ x: number, y: number }}
 */
function rectCenter(box) {
  return { x: box.x + ((box.width / 2) | 0), y: box.y + ((box.height / 2) | 0) };
}

/** `Color.Equals` on two `{ r, g, b }` port colours (Debris.js keeps its own copy private). */
function sameColor(a, b) {
  return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b;
}

/** Stand-in for `Game1.content.LoadString("Strings\\StringsFromCSFiles:Attack_Miss")` (L4743) —
 * the content system is unported; the string the game displays for a missed hit is `Miss`. */
const ATTACK_MISS_TEXT = 'Miss';

/** `Color.LightGray` (L4744's miss-popup colour). */
const COLOR_LIGHTGRAY = Object.freeze({ r: 211, g: 211, b: 211 });

/** `Color.Yellow` (L4749's crit damage-number colour; also `removeDamageDebris`'s keep test). */
const COLOR_YELLOW = Object.freeze({ r: 255, g: 255, b: 0 });

/** `new Color(255, 130, 0)` (L4749's non-crit damage-number colour). */
const COLOR_HIT_ORANGE = Object.freeze({ r: 255, g: 130, b: 0 });

/**
 * A scene: a tile map plus the entities standing on it, and the collision rules that decide whether
 * anything may move where it wants to. Ports `StardewValley.GameLocation` (GameLocation.cs L116).
 */
export class GameLocation {
  /**
   * Mirrors `GameLocation(string mapPath, string name)` (L1531). `mapPath` is kept for the save format;
   * the map itself arrives through {@link GameLocation#setMap}.
   * @param {string} [mapPath] @param {string} [name]
   */
  constructor(mapPath = '', name = '') {
    /** @type {string} `GameLocation.name` */
    this.name = name;
    /** @type {string} `GameLocation.mapPath` */
    this.mapPath = mapPath;

    /**
     * Pixels per tile. The source hardcodes 64 in every division and multiplication; Harvest Hollow runs
     * its demo at 16, so every one of those literals became `this.tileSize`.
     * @type {number}
     */
    this.tileSize = SOURCE_TILE_SIZE;

    /**
     * `GameLocation.map` (L239), the `xTile` map. `isCollidingPosition` reads `map.Layers[0]` for the
     * bounds and `RequireLayer("Back" | "Buildings")` for tile properties, so a location without a map
     * reports no collision at all (L2486 would have thrown).
     * @type {LocationMap|null}
     */
    this.map = null;

    /**
     * `GameLocation.characters` (L247), `NetCollection<NPC>`. Any `Character` may live here; the
     * location updates and draws whatever it holds.
     * @type {Object[]}
     */
    this.characters = [];

    /**
     * `GameLocation.farmers` (L1519: `farmers = new FarmerCollection(this)`), the other farmers present —
     * in the source, every player but the local one. The demo has a single farmer, so this stays empty and
     * the loops that read it ({@link GameLocation#IsTileOccupiedBy} L7354, `checkAction` L7668) never fire;
     * the collection exists because the source's own methods read it off `this`.
     * @type {Object[]}
     */
    this.farmers = [];

    /**
     * `GameLocation.objects` — `NetVector2Dictionary<Object, NetString>` keyed by tile position. Chests,
     * bushes, trees felled into debris, tappers: anything a tile holds that is not terrain.
     * @type {Map<string, CollidableEntity>}
     */
    this.objects = new Map();

    /**
     * `GameLocation.terrainFeatures` (L296), `NetVector2Dictionary<TerrainFeature, NetRef<...>>` keyed
     * by tile position. Standing trees, grass, and (once Phase 5 ports `HoeableDirt`) tilled soil.
     * @type {Map<string, CollidableEntity>}
     */
    this.terrainFeatures = new Map();

    /**
     * `GameLocation.resourceClumps` (L284), `NetCollection<ResourceClump>` — stumps, hollow logs,
     * boulders, meteorites and mine rocks (the mining phase's `ResourceClump`). An array here, the
     * same reduction `characters` (L247) takes: the source's own tool loop iterates backwards and
     * removes the entry it breaks (L16290-16297), so mutation during iteration is expected. The
     * owning location is assigned by {@link GameLocation#onResourceClumpAdded} (L1280-1284) when a
     * clump is placed; the clump's `performToolAction` reads it (ResourceClump.cs L148).
     * @type {Object[]} entries are `ResourceClump`s
     */
    this.resourceClumps = [];

    /**
     * `GameLocation.debris` (L299), `NetCollection<Debris>` — the physical drops this location owns:
     * stone chunks, ores, gems flying out of a broken rock and magnetising onto the farmer. Phase 11.5:
     * {@link GameLocation#spawnObjectDebris} / {@link GameLocation#spawnResourceDebris} add to it (the
     * stand-ins for `Game1.createObjectDebris` / `Game1.createDebris`, Game1.cs L10871-10875 /
     * L10679-10686), and {@link GameLocation#updateDebris} runs the source's
     * `debris.RemoveWhere((d) => d.updateChunks(time, this))` (GameLocation.cs L4153).
     * @type {Object[]} entries are `Debris`s
     */
    this.debris = [];

    /**
     * Stand-ins for the two `Utility.CreateDaySaveRandom` seeds (Utility.cs L1161-1164) that the base
     * location's drop rolls fold in — `Game1.stats.DaysPlayed` (the first seed) and
     * `Game1.uniqueIDForThisGame` (the second, halved). Neither global is ported; the fields carry the
     * zeros a fresh save has, and {@link GameLocation#daySaveRandom} is the bridge to the shared RNG
     * module. `MineShaft` carries the same pair for its own levels (MineShaft.js L324/L330).
     * @type {number}
     */
    this.daysPlayed = 0; // Utility.cs L1163: `Game1.stats.DaysPlayed`
    /**
     * The other `CreateDaySaveRandom` seed (Utility.cs L1163: `Game1.uniqueIDForThisGame`).
     * @type {number}
     */
    this.uniqueIdForThisGame = 0;

    /**
     * `GameLocation.buildings` (L185), `List<Building>` — placed buildings, iterated by `leftClick`
     * (L8115-8121), the collision core (L2580-2615) and `IsTileOccupiedBy` (L7426-7435). An array here,
     * the same reduction `characters` (L247) takes: the source's own click loop walks it forwards and the
     * collision loops test each building's bounding box against the box being probed. The demo places one
     * building — the shipping bin — through {@link GameLocation#placeBuilding}; the base carries the
     * collection so {@link GameLocation#testEntityCollisions} and {@link GameLocation#IsTileOccupiedBy}
     * can read it off `this` exactly as the source does.
     * @type {Object[]} entries are `Building`s
     */
    this.buildings = [];

    /**
     * Cutscenes. `isCollidingPosition` opens by folding `Game1.eventUp` into a local (L2496-2500) and
     * uses it to let NPCs walk through objects while a script runs (L2652). No events are ported, so
     * this is a plain flag, false for the whole demo, and the guards read exactly as the source does.
     * @type {boolean}
     */
    this.eventUp = false;

    /**
     * `GameLocation.isOutdoors` (L349), set from the map's `Outdoors` property (L1959). It decides
     * whether a crop dies at the season change (`Crop.newDay` L835) and whether winter kills an
     * out-of-season crop (`HoeDirt.dayUpdate` L927), so an indoor location is the only place a summer
     * crop survives December.
     * @type {boolean}
     */
    this.isOutdoors = false;

    /**
     * `GameLocation.treatAsOutdoors` (L367): the second outdoors flag {@link GameLocation#breakStone}'s
     * outdoor arm reads (L15091: `isOutdoors.Value || treatAsOutdoors.Value`). Nothing in this port sets
     * it true yet, so it stays false and the arm gates on {@link GameLocation#isOutdoors} alone.
     * @type {boolean}
     */
    this.treatAsOutdoors = false;

    /**
     * `GameLocation.isGreenhouse` (L352), and the whole answer to `SeedsIgnoreSeasonsHere` (L658-661).
     * @type {boolean}
     */
    this.isGreenhouse = false;

    /**
     * Weather, as {@link GameLocation#isRainingHere} reports it. The source keeps it in one place —
     * `GetWeather()` (L1392-ish) resolves `Game1.weather` against the location's indoors flag — and this
     * project has no `Game1` static, so whatever owns the calendar assigns this instead, exactly like
     * {@link GameLocation#season}. It is what makes rain water the farm for free: `HoeDirt.dayUpdate`
     * (HoeDirt.cs L930-934) skips drying the soil when it is raining, and the source also waters tiles
     * from `Game1.weather` at that point.
     * @type {boolean}
     */
    this.isRaining = false;

    /**
     * The season this location is in. `GameLocation.GetSeason()` (L1392-1395) reads
     * `seasonOverride ?? GetParentLocation()?.GetSeason() ?? Game1.season`; the first two are fields
     * below, and the third is this field, because this project has no `Game1` static to reach into.
     * Whatever owns the calendar assigns it — `FarmWorld.dayUpdate` in the demo.
     * @type {string}
     */
    this.season = SEASON.SPRING;

    /**
     * `GameLocation.seasonOverride` (L1392): a location whose season is forced, like the greenhouse's
     * per-year crop or the island. `null` means "not overridden".
     * @type {string|null}
     */
    this.seasonOverride = null;

    /**
     * `GameLocation.isFarm` (L346: `public readonly NetBool isFarm = new NetBool();`): the location is
     * the player's farm. The source's default is `false` — only the `Farm` instance sets it — and
     * {@link GameLocation#onMonsterKilled} reads it to divide the experience award (GameLocation.cs
     * L4879-4882). No location in the demo claims it, so every read sees the source's default.
     * @type {boolean}
     */
    this.isFarm = false; // L346: `new NetBool()` defaults to false

    /**
     * The `Game1.random` (Game1.cs L817) stand-in for the location's own combat rolls: the damage
     * range (GameLocation.cs L4696), the crit roll (L4697), the non-fatal shed count (L4790) and the
     * loot-count roll (L4485). Same seeded shape as `MineShaft`'s copy (MineShaft.js L347, pinned as
     * Q-112): `createRandomFromSeeds(0)` so combat is deterministic per fresh location; callers that
     * carry a monster's own RNG inject it at the roll site instead, matching the source's single
     * global. The `globalRandom` import stays for the debris seams.
     * @type {object}
     */
    this.game1Random = createRandomFromSeeds(0); // Game1.cs L817: `public static Randomizer random`

    /**
     * What `GetParentLocation()` (L1392) walks up to. `null` for a top-level location.
     * @type {GameLocation|null}
     */
    this.parentLocation = null;

    /**
     * Stand-in for the `Game1.player` global. The source reaches the local farmer through `Game1.player`
     * from inside location methods (`GameLocation.cs` L7670 `farmer != Game1.player`, and the mine's
     * fall at `MineShaft.cs` L3037); this project has no `Game1` static, so the farmer lives on the
     * location instead and whoever owns the session assigns it (`main.js` does). `null` until then, and
     * every read of it is a `?.`.
     * @type {Object|null}
     */
    this.player = null;

    /**
     * `_visitedCollisionTiles` (L2391): the scratch set `_TestCornersTiles` dedupes corners with, so a
     * box that spans one tile calls its callback once instead of four times.
     * @type {Set<string>}
     */
    this._visitedCollisionTiles = new Set();
  }

  // -------------------------------------------------------------------------
  // Map
  // -------------------------------------------------------------------------

  /**
   * `GameLocation.OnMapLoad` / the `Map` property setter (L570, L1937) in miniature: attach a map, then
   * let subclasses react.
   * @param {LocationMap} map
   */
  setMap(map) {
    this.map = map;
    this.onMapLoad(map);
    return this;
  }

  /** Hook for subclasses, the shape of `OnMapLoad(Map map)` (L1937). @param {LocationMap} _map */
  onMapLoad(_map) {}

  /**
   * `map.Layers[0].DisplayWidth` in pixels. The source reads `map.DisplayWidth` directly (L2041);
   * the xTile layer is not ported, so this computes it from the layer's dimensions.
   * @returns {number}
   */
  get displayWidth() {
    return (this.map?.layerWidth ?? 0) * (this.map?.tileSize ?? this.tileSize);
  }

  /**
   * `map.Layers[0].DisplayHeight` in pixels. The source reads `map.DisplayHeight` directly (L2042);
   * the xTile layer is not ported, so this computes it from the layer's dimensions.
   * @returns {number}
   */
  get displayHeight() {
    return (this.map?.layerHeight ?? 0) * (this.map?.tileSize ?? this.tileSize);
  }

  /**
   * `map.RequireLayer(layer).Tiles[tx, ty]` (L2754, L2771, L2782, L2809). Returns `null` for a cell that
   * holds nothing *and* for coordinates outside the map, where xTile would have thrown; a property lookup
   * on a missing tile is a miss, and every branch below already handles `null`.
   * @param {string} layer @param {number} tx @param {number} ty @returns {TileLike|null}
   */
  getTile(layer, tx, ty) {
    return this.map?.getTile?.(layer, tx, ty) ?? null;
  }

  /** `isTileOnMap(Vector2)` / `isTileOnMap(int, int)` (L2933-2954). @param {number} x @param {number} y */
  isTileOnMap(x, y) {
    if (!this.map) return false;
    return x >= 0 && y >= 0 && x < this.map.layerWidth && y < this.map.layerHeight;
  }

  /**
   * `IsOutOfBounds(Rectangle)` (L2480-2492). Preserves the source exactly, including the asymmetry: a
   * box is out of bounds when it is wholly left of or above the map, when its *left* edge is past the
   * right edge, or when its *top* edge is below the bottom. A box that merely hangs off the right or
   * bottom edge is NOT out of bounds — which is what makes the tile checks below responsible for the
   * south and east borders.
   * @param {{ x: number, y: number, width: number, height: number }} pixelPosition
   */
  isOutOfBounds(pixelPosition) {
    if (rightOf(pixelPosition) < 0 || bottomOf(pixelPosition) < 0) return true;
    if (pixelPosition.x <= this.displayWidth) return pixelPosition.y > this.displayHeight;
    return true;
  }

  /**
   * `isTilePassable(Vector2)` (L2899-2912) — the tile-only question, no bounding box. The asymmetry
   * between the two layers shows up here too: a `Passable` key on the Back layer makes a tile
   * impassable, while a Buildings-layer tile is impassable *unless* it says `Passable` or `Shadow`.
   * @param {number} tx @param {number} ty
   */
  isTilePassable(tx, ty) {
    const back = this.getTile(LAYER.BACK, tx, ty);
    if (back && (hasKey(back.indexProperties, 'Passable') || hasKey(back.properties, 'Passable'))) {
      return false;
    }
    const buildings = this.getTile(LAYER.BUILDINGS, tx, ty);
    if (buildings && !hasKey(buildings.indexProperties, 'Shadow') && !hasKey(buildings.indexProperties, 'Passable')) {
      return false;
    }
    return true;
  }

  /**
   * `updateMap()` (L4017-4028): reloads the map when `mapPath` changed underneath us. Map hot-reload is
   * out of scope, so this is the hook only — but `isCollidingPosition` and the update cascade both call
   * it first (L2501, L4053), and subclasses that build tiles lazily hang that work off here.
   */
  updateMap() {}

  // -------------------------------------------------------------------------
  // Tile properties (GameLocation.cs L13158-13201, L7478, L7335, L2293, L1439)
  // -------------------------------------------------------------------------

  /**
   * `doesTileHaveProperty(xTile, yTile, propertyName, layerName, ignoreTileSheetProperties)`
   * (L13158-13201) — the one accessor every rule in the game reads the map through.
   *
   * It returns the property's **value**, not a boolean, and the whole contract lives in that detail: a
   * caller writes `doesTileHaveProperty(...) != null` to ask "is the key there?" and reads the string when
   * it wants the data. So a property whose value is empty is still a hit, which is why the lookup is a
   * `hasOwnProperty` test and not a truthiness test — `Diggable` is written as an empty key on real maps,
   * and a truthy check would make the hoe refuse every field in the game.
   *
   * The two loops that come before the map lookup — `buildings` (L13162-13173) and `furniture`
   * (L13174-13184) — both let an entity override the tile under it, and the building loop additionally
   * sets `buildingOnTile` to *suppress* the map lookup entirely. Neither entity type exists in Harvest
   * Hollow yet, so `buildingOnTile` is permanently false and the guard at L13185 always passes. When
   * buildings land, this is the method they must hook.
   *
   * @param {number} tx @param {number} ty tile coordinates
   * @param {string} propertyName the key to look for, e.g. `'Diggable'`
   * @param {string} layerName which layer to read, e.g. `'Back'`; a bad name is a miss, like `RequireLayer`
   * @param {boolean} [ignoreTileSheetProperties] L13194: skip the tile-index (shared) properties and read
   *   only the ones painted on this individual tile
   * @returns {string|null} the value when the key is present, otherwise `null`
   */
  doesTileHaveProperty(tx, ty, propertyName, layerName, ignoreTileSheetProperties = false) {
    const tile = this.getTile(layerName, tx, ty); // L13187
    if (!tile) return null; // L13188
    if (hasKey(tile.properties, propertyName)) return tile.properties[propertyName]; // L13190-13193
    if (!ignoreTileSheetProperties && hasKey(tile.indexProperties, propertyName)) {
      return tile.indexProperties[propertyName]; // L13194-13197
    }
    return null; // L13200
  }

  /**
   * `GetHoeDirtAtTile(Vector2)` (L7464-7475): any tilled dirt at a tile, whether on the ground or in a
   * garden pot. The source checks `objects` for an {@link IndoorPot} first (L7466-7469) — no IndoorPot is
   * ported, so that arm is a cited stub — then `terrainFeatures` for a `HoeDirt` (L7470-7473). The type
   * test is nominal for the same reason {@link HoeDirt}'s tool checks are: every dirt reports `isHoeDirt`.
   *
   * @param {number} tx @param {number} ty
   * @returns {object|null} the dirt, or `null`
   */
  GetHoeDirtAtTile(tx, ty) {
    // L7466-7469: `objects.TryGetValue(tile, out var obj) && obj is IndoorPot pot` — stubbed, no IndoorPot.
    const feature = this.getTerrainFeatureAt(tx, ty); // L7470: `terrainFeatures.TryGetValue(tile, out var feature)`
    return feature && feature.isHoeDirt === true ? feature : null; // L7470-7474
  }

  /**
   * `isTileHoeDirt(Vector2)` (L7478-7481): `GetHoeDirtAtTile(tile) != null`. The reduced form this file
   * shipped before the mine phase read `terrainFeatures` directly (L7480 inline); the route through
   * {@link GameLocation#GetHoeDirtAtTile} is the source's own shape and answers the same for every tile
   * this port can hold.
   *
   * @param {number} tx @param {number} ty @returns {boolean}
   */
  isTileHoeDirt(tx, ty) {
    return this.GetHoeDirtAtTile(tx, ty) != null; // L7480
  }

  /**
   * `isTileBlockedBy(tile, collisionMask, ignorePassables, useFarmerTile)` (L7335-7342) — the reduced,
   * two-list test {@link Hoe}'s swing asked for before the collision masks existed: a prop or a terrain
   * feature standing on the tile stops the hoe from tilling it. The full source method below keeps the
   * source's own name and signature; this one stays because {@link Tool}'s swing calls it by this name.
   *
   * @param {number} tx @param {number} ty @returns {boolean}
   */
  isTileBlockedBy(tx, ty) {
    if (this.getObjectAt(tx, ty)) return true; // L7337
    return !!this.getTerrainFeatureAt(tx, ty); // L7339
  }

  /**
   * `IsTileBlockedBy(tile, collisionMask, ignorePassables, useFarmerTile)` (L7335-7342): the tile is
   * blocked when {@link GameLocation#IsTileOccupiedBy} finds something in the mask, or — when nothing does
   * — when the tile itself is not passable (L7337-7341).
   *
   * This is the full source method. The reduced `isTileBlockedBy(tx, ty)` above is the two-list test
   * {@link Hoe}'s swing asked for before the mask existed; both names stay because both call sites are
   * real (Tool.js L694 asks the reduced one, `makeHoeDirt` L13562 asks this one).
   *
   * @param {{ x: number, y: number }} tile
   * @param {number} [collisionMask] a `COLLISION_MASK` combination — default `ALL` (L7335)
   * @param {number} [ignorePassables=0] mask bits to skip even when passable (L7335)
   * @param {boolean} [useFarmerTile=false] compare farmers by tile, not bounding box (L7335)
   * @returns {boolean}
   */
  IsTileBlockedBy(tile, collisionMask = COLLISION_MASK.ALL, ignorePassables = COLLISION_MASK.NONE, useFarmerTile = false) {
    if (!this.IsTileOccupiedBy(tile, collisionMask, ignorePassables, useFarmerTile)) {
      return !this.isTilePassable(tile.x | 0, tile.y | 0); // L7339
    }
    return true; // L7341
  }

  /**
   * `IsTileOccupiedBy(tile, collisionMask, ignorePassables, useFarmerTile)` (L7349-7437): is the tile taken
   * by something in the mask? Eight arms in source order, each gated by its mask bit and each honouring
   * `ignorePassables` ("don't count things that don't block movement"):
   *
   *   1. **Farmers** (L7352-7361): `useFarmerTile ? f.Tile == tile : f.GetBoundingBox().Intersects(tileRect)`.
   *   2. **Objects** (L7362-7365): the `objects` dictionary hit, unless the object answers `isPassable()`.
   *   3. **Furniture** (L7366-7373): `GetFurnitureAt` — no furniture is ported, so this arm can never hit;
   *      cited stub.
   *   4. **Characters and animals** (L7374-7393): NPC bounding boxes (skipping invisible ones and, when the
   *      mask ignores passable characters, ones that answer `farmerPassesThrough`), then farm animals by tile.
   *      No monsters or farm animals are ported, so the NPC loop is the only live one.
   *   5. **Resource clumps** (L7394-7402): `occupiesTile(x, y)`, unless the clump answers `isPassable()`.
   *   6. **Large terrain features** (L7403-7412): none ported — cited stub.
   *   7. **Terrain features and flooring** (L7414-7421): the `terrainFeatures` dictionary hit whose bounding
   *      box intersects the tile rect; the relevant mask is `Flooring` for flooring and `TerrainFeatures`
   *      for everything else (L7416), and only that bit gates the answer (L7417).
   *   8. **Location-specific** (L7422-7425): {@link GameLocation#IsLocationSpecificOccupantOnTile}, which
   *      answers `false` here (L7439-7442).
   *   9. **Buildings** (L7426-7435): the location carries no `buildings` collection yet — cited stub.
   *
   * The tile rect is `(int)tile.X * 64, (int)tile.Y * 64, 64, 64` (L7351), the same literal the collision
   * core uses.
   *
   * @param {{ x: number, y: number }} tile
   * @param {number} [collisionMask=COLLISION_MASK.ALL]
   * @param {number} [ignorePassables=COLLISION_MASK.NONE]
   * @param {boolean} [useFarmerTile=false]
   * @returns {boolean}
   */
  IsTileOccupiedBy(tile, collisionMask = COLLISION_MASK.ALL, ignorePassables = COLLISION_MASK.NONE, useFarmerTile = false) {
    const tileRect = { x: (tile.x | 0) * 64, y: (tile.y | 0) * 64, width: 64, height: 64 }; // L7351
    if ((collisionMask & COLLISION_MASK.FARMERS) !== 0 && (ignorePassables & COLLISION_MASK.FARMERS) === 0) {
      // L7352-7361: the farmers loop.
      for (const f of this.farmers) {
        if (useFarmerTile ? f.tile?.x === (tile.x | 0) && f.tile?.y === (tile.y | 0) : rectIntersects(f.getBoundingBox(), tileRect)) {
          // L7356: `useFarmerTile ? (f.Tile == tile) : f.GetBoundingBox().Intersects(tileRect)`
          return true; // L7358
        }
      }
    }
    if ((collisionMask & COLLISION_MASK.OBJECTS) !== 0) {
      const o = this.getObjectAt(tile.x | 0, tile.y | 0); // L7362: `objects.TryGetValue(tile, out var o)`
      if (o && ((ignorePassables & COLLISION_MASK.OBJECTS) === 0 || typeof o.isPassable !== 'function' || !o.isPassable())) {
        // L7362: `(!ignorePassables.HasFlag(Objects) || !o.isPassable())`. `Object.js` has no `isPassable`
        // yet — only the demo's spec wrapper supplies one — so a missing answer counts as not passable,
        // which is what the source's `Furniture`/`Object` default does.
        return true; // L7364
      }
    }
    if ((collisionMask & COLLISION_MASK.FURNITURE) !== 0) {
      // L7366-7373: `GetFurnitureAt(tile)` — no furniture ported; cited stub, never hits.
    }
    if ((collisionMask & COLLISION_MASK.CHARACTERS) !== 0) {
      for (const character of this.characters) {
        // L7376-7382: the NPC loop — bounding box, not invisible, and counted unless the caller is
        // ignoring passables AND the NPC answers pass-through (`!HasFlag(Characters) || !farmerPassesThrough`).
        if (
          character &&
          typeof character.getBoundingBox === 'function' &&
          rectIntersects(character.getBoundingBox(), tileRect) &&
          character.isInvisible !== true &&
          ((ignorePassables & COLLISION_MASK.CHARACTERS) === 0 || character.farmerPassesThrough !== true)
        ) {
          return true; // L7380
        }
      }
      // L7383-7392: the farm-animals loop — no farm animals ported; cited stub.
    }
    if ((collisionMask & COLLISION_MASK.TERRAIN_FEATURES) !== 0) {
      for (const clump of this.resourceClumps) {
        // L7396-7402: `resourceClump.occupiesTile((int)tile.X, (int)tile.Y)`.
        if (
          typeof clump.occupiesTile === 'function' &&
          clump.occupiesTile(tile.x | 0, tile.y | 0) &&
          ((ignorePassables & COLLISION_MASK.TERRAIN_FEATURES) === 0 || typeof clump.isPassable !== 'function' || !clump.isPassable())
        ) {
          return true; // L7400
        }
      }
      // L7403-7412: `largeTerrainFeatures` — none ported; cited stub.
    }
    if ((collisionMask & (COLLISION_MASK.TERRAIN_FEATURES | COLLISION_MASK.FLOORING)) !== 0) {
      const feature = this.getTerrainFeatureAt(tile.x | 0, tile.y | 0); // L7414: `terrainFeatures.TryGetValue`
      if (feature && typeof feature.getBoundingBox === 'function' && rectIntersects(feature.getBoundingBox(), tileRect)) {
        // L7414: the bounding-box intersection the source tests before choosing the mask.
        const relevantMask = feature.isFlooring === true ? COLLISION_MASK.FLOORING : COLLISION_MASK.TERRAIN_FEATURES; // L7416
        if ((collisionMask & relevantMask) !== 0 && ((ignorePassables & relevantMask) === 0 || typeof feature.isPassable !== 'function' || !feature.isPassable())) {
          // L7417: `collisionMask.HasFlag(relevantMask) && (!ignorePassables.HasFlag(relevantMask) || !feature.isPassable())`
          return true; // L7419
        }
      }
    }
    if ((collisionMask & COLLISION_MASK.LOCATION_SPECIFIC) !== 0 && this.IsLocationSpecificOccupantOnTile(tile)) {
      return true; // L7422-7425
    }
    if ((collisionMask & COLLISION_MASK.BUILDINGS) !== 0) {
      // L7426-7435: the buildings loop. A moving building never counts; a still one blocks unless the
      // caller is ignoring passables, in which case the building's own `isTilePassable(tile)` decides.
      // `Building.occupiesTile` / `isTilePassable` read `{tileX, tileY}`, the shape the source's
      // `Vector2` carries through the `Tile` property, so the `{x, y}` tile is normalized here.
      const tilePos = { tileX: tile.x | 0, tileY: tile.y | 0 };
      for (const building of this.buildings) {
        if (building.isMoving === true) continue; // L7430: `!b.isMoving`
        const occupied =
          (ignorePassables & COLLISION_MASK.BUILDINGS) !== 0
            ? building.isTilePassable?.(tilePos) !== true // L7430: `!b.isTilePassable(tile)`
            : building.occupiesTile?.(tilePos) === true; // L7430: `b.occupiesTile(tile)`
        if (occupied) {
          return true; // L7432
        }
      }
    }
    return false; // L7436
  }

  /**
   * `IsLocationSpecificOccupantOnTile(Vector2)` (L7439-7442): the base answers `false`; the locations that
   * have anything to hide (the mines' treasure room, the skull shrines) override it.
   * @param {{ x: number, y: number }} _tileLocation
   * @returns {boolean}
   */
  IsLocationSpecificOccupantOnTile(_tileLocation) {
    return false; // L7441
  }

  /**
   * `CanSpawnCharacterHere(Vector2 tileLocation)` (L7281-7288): may a character spawn here? The tile
   * must be on the map and placeable, and not blocked. The mine spawn loop's else-arm reads it
   * (MineShaft.cs L1651); {@link GameLocation#CanItemBePlacedHere} (L7297-7328) is the item
   * placement analog, not this one.
   * @param {{ x: number, y: number }} tileLocation
   * @returns {boolean}
   */
  CanSpawnCharacterHere(tileLocation) {
    if (this.isTileOnMap(tileLocation.x, tileLocation.y) && this.isTilePlaceable(tileLocation)) {
      // L7283: `isTileOnMap(tileLocation) && isTilePlaceable(tileLocation)`
      return !this.IsTileBlockedBy(tileLocation); // L7285
    }
    return false; // L7287
  }

  /**
   * `IsLocationSpecificPlacementRestriction(Vector2)` (L7444-7447): the base answers `false`; the same
   * overriding locations restrict placement here.
   * @param {{ x: number, y: number }} _tileLocation
   * @returns {boolean}
   */
  IsLocationSpecificPlacementRestriction(_tileLocation) {
    return false; // L7446
  }

  /**
   * `CanItemBePlacedHere(tile, itemIsPassable, collisionMask, ignorePassables, useFarmerTile, ignorePassablesExactly)`
   * (L7297-7328): may an item stand here? Five gates in source order:
   *
   *   1. the mask adjustment (L7299-7306): unless `ignorePassablesExactly`, `ignorePassables` always drops
   *      the `Objects` bit (L7301), and — when the item is *not* passable — also the `Characters|Farmers`
   *      bits (L7302-7305). A passable item (a path, a floor) is therefore still blocked by a farmer
   *      standing there only when the caller asked for exactly that.
   *   2. `isTileOnMap` (L7307-7310).
   *   3. {@link GameLocation#isTilePlaceable} (L7311-7314) — the tile's own rules, not its occupancy.
   *   4. `GetHoeDirtAtTile(tile)?.crop != null` (L7315-7318): planted soil refuses new items. No crop is
   *      ported onto dirt yet, so this reads `null` and never fires — kept as the source wrote it.
   *   5. {@link GameLocation#IsTileBlockedBy} with the adjusted masks (L7319-7322).
   *
   * The sixth arm (L7323-7326, a passable item under a building that forbids flooring) is a cited stub —
   * the location carries no buildings collection.
   *
   * @param {{ x: number, y: number }} tile
   * @param {boolean} [itemIsPassable=false]
   * @param {number} [collisionMask=COLLISION_MASK.ALL]
   * @param {number} [ignorePassables] default `~CollisionMask.Objects` (L7297) — every bit but `Objects`
   * @param {boolean} [useFarmerTile=false]
   * @param {boolean} [ignorePassablesExactly=false]
   * @returns {boolean}
   */
  CanItemBePlacedHere(tile, itemIsPassable = false, collisionMask = COLLISION_MASK.ALL, ignorePassables = ~COLLISION_MASK.OBJECTS, useFarmerTile = false, ignorePassablesExactly = false) {
    if (!ignorePassablesExactly) {
      ignorePassables &= ~COLLISION_MASK.OBJECTS; // L7301
      if (!itemIsPassable) {
        ignorePassables &= ~(COLLISION_MASK.CHARACTERS | COLLISION_MASK.FARMERS); // L7304
      }
    }
    if (!this.isTileOnMap(tile.x | 0, tile.y | 0)) {
      return false; // L7307-7310
    }
    if (!this.isTilePlaceable(tile, itemIsPassable)) {
      return false; // L7311-7314
    }
    const dirt = this.GetHoeDirtAtTile(tile.x | 0, tile.y | 0); // L7315
    if (dirt && dirt.crop != null) {
      return false; // L7315-7318: planted soil — no crop ported yet, so this never fires
    }
    if (this.IsTileBlockedBy(tile, collisionMask, ignorePassables, useFarmerTile)) {
      return false; // L7319-7322
    }
    // L7323-7326: the passable-item-under-a-building arm — no buildings collection; cited stub.
    return true; // L7327
  }

  /**
   * `isTilePlaceable(Vector2 v, bool itemIsPassable = false)` (L7535-7562): the tile's own placement rules,
   * ignoring what currently stands on it. Four gates:
   *
   *   1. {@link GameLocation#IsLocationSpecificPlacementRestriction} (L7537-7540) — `false` at the base.
   *   2. a Back tile must exist (L7541-7544).
   *   3. not water, per {@link GameLocation#isWaterTile} (L7545-7548).
   *   4. the Back tile's `NoFurniture` property (L7549-7560): `"total"` refuses everything; any other value
   *      refuses unless the item is passable **and** the location is outdoors. The source reads
   *      `Game1.currentLocation.IsOutdoors` here (L7556) — the *global* location, not `this` — which is a
   *      real quirk of the source; this port reads `this.isOutdoors`, the same flag the source's global
   *      carries when the caller is placing into the location it is standing in. Pinned as `Q-114` in `references/quirks.md`.
   *
   * @param {{ x: number, y: number }} v
   * @param {boolean} [itemIsPassable=false]
   * @returns {boolean}
   */
  isTilePlaceable(v, itemIsPassable = false) {
    if (this.IsLocationSpecificPlacementRestriction(v)) {
      return false; // L7537-7540
    }
    if (!this.hasTileAt(v.x | 0, v.y | 0, 'Back')) {
      return false; // L7541-7544
    }
    if (this.isWaterTile(v.x | 0, v.y | 0)) {
      return false; // L7545-7548
    }
    const noFurniture = this.doesTileHaveProperty(v.x | 0, v.y | 0, 'NoFurniture', 'Back'); // L7549
    if (noFurniture != null) {
      if (noFurniture === 'total') {
        return false; // L7552-7555
      }
      if (!itemIsPassable || !this.isOutdoors) {
        // L7556: `!itemIsPassable || !Game1.currentLocation.IsOutdoors` — the global-location quirk, see above.
        return false; // L7556-7559
      }
    }
    return true; // L7561
  }

  /**
   * `hasTileAt(int x, int y, string layer, string tilesheetId = null)` (L14735-14738): does a tile exist at
   * the coordinate on that layer? The `tilesheetId` narrows the question — a tile on a *different* sheet is
   * a miss (the map's own `HasTileAt` semantics). Delegates to the map, defaulting `false` when the map or
   * the member is absent (L14737: `?? false`).
   *
   * @param {number} x @param {number} y @param {string} layer @param {string|null} [tilesheetId=null]
   * @returns {boolean}
   */
  hasTileAt(x, y, layer, tilesheetId = null) {
    return this.map?.hasTileAt?.(x, y, layer, tilesheetId) ?? false; // L14737
  }

  /**
   * `getTileIndexAt(int x, int y, string layer, string tilesheetId = null)` (L14784-14787): the tile's sprite
   * index on the named sheet, or -1 when no tile matches. Delegates to the map, defaulting `-1` (L14786:
   * `?? (-1)`).
   *
   * @param {number} x @param {number} y @param {string} layer @param {string|null} [tilesheetId=null]
   * @returns {number}
   */
  getTileIndexAt(x, y, layer, tilesheetId = null) {
    return this.map?.getTileIndexAt?.(x, y, layer, tilesheetId) ?? -1; // L14786
  }

  /**
   * `setMapTile(int tileX, int tileY, int index, string layer, string tileSheetId, string action = null, bool copyProperties = true)`
   * (L14589-14614): paint a tile.
   *
   * The source has two branches. When the old tile is a `StaticTile` **on the same sheet**, it mutates the
   * tile in place — only `TileIndex` changes, and every property stays (L14594-14597). Otherwise it builds a
   * fresh tile (L14600) and, when `copyProperties`, copies the old tile's properties onto it (L14601-14607).
   * Finally, an `action` is written as a tile property, but only on the `Buildings` layer (L14609-14612).
   *
   * The port's tiles are plain `{ properties, indexProperties, tilesheetId?, index? }` objects and the demo's
   * are `Object.freeze`d, so "mutable" here means "not frozen": a frozen tile on a matching sheet takes the
   * recreate branch instead of the in-place mutation, which is the only way the demo's map can accept a paint.
   * The recreated tile is a fresh mutable object carrying the old `properties` (when `copyProperties`), and
   * the map's `setTile(layer, x, y, tile)` stores it.
   *
   * @param {number} tileX @param {number} tileY @param {number} index
   * @param {string} layer @param {string} tileSheetId
   * @param {string|null} [action=null] written as the `Action` property, Buildings layer only (L14609-14612)
   * @param {boolean} [copyProperties=true]
   * @returns {object} the new or updated tile
   */
  setMapTile(tileX, tileY, index, layer, tileSheetId, action = null, copyProperties = true) {
    const oldTile = this.getTile(layer, tileX, tileY); // L14592
    let tile = null;
    if (oldTile && oldTile.tilesheetId === tileSheetId && !Object.isFrozen(oldTile)) {
      // L14594-14597: same sheet and mutable — mutate the index in place.
      oldTile.index = index;
      tile = oldTile;
    } else {
      // L14600: recreate. The frozen-tile case lands here too (see the docblock).
      tile = {
        properties: copyProperties && oldTile ? { ...oldTile.properties } : {}, // L14601-14607
        indexProperties: {},
        tilesheetId: tileSheetId,
        index,
      };
      this.map?.setTile?.(layer, tileX, tileY, tile); // L14600: `mapLayer.Tiles[tileX, tileY] = …`
    }
    if (action != null && layer === 'Buildings') {
      tile.properties.Action = action; // L14609-14612
    }
    return tile;
  }

  /**
   * `breakStone(string stoneId, int x, int y, Farmer who, Random r)` (L14889-15130, protected virtual):
   * the stone-break drop table. The gem id `"44"` is remapped to a random even ore id first
   * (L14897-14900: `r.Next(1, 8) * 2`), then the switch (L14905-15044) grants ores, gems and coal
   * through the debris spawners; the profession-19 arm (L15045-15079) adds gem drops for the gem
   * stones, the mystic-stone arm (L15080-15090) drops iridium/gold chunks plus a possible
   * prismatic shard, and the outdoor arm (L15091-15119) drops stone debris and rolls coal for any stone
   * that granted no experience. Answers `experience > 0` (L15129) — `true` meaning "the stone broke",
   * which is what stops {@link MineShaft#checkStoneForItems} from continuing (MineShaft.cs L3676-3679).
   *
   * The source's `Game1.createObjectDebris` / `createMultipleObjectDebris` / `createDebris` calls become
   * {@link GameLocation#spawnObjectDebris} / {@link GameLocation#spawnResourceDebris} — the headless
   * stand-ins (Game1.cs L10871-10875 / L10679-10686). Unported boundaries: the `sparkleWithinArea` /
   * `TemporaryAnimatedSprite` broadcasts (L15006, L15012, L15020, L15026, L15030, L15042, L15116),
   * the `MysticStonesCrushed` stat (L15089), the `IslandLocation` mussel roll (L15019-15022), the
   * secret-note roll (L15120-15127), and the `professions` / `hasBuff` / `stats` reads, which the
   * duck-typed checks answer as empty/false/zero on the demo farmer.
   *
   * @param {string} stoneId the unqualified item id of the stone object
   * @param {number} x @param {number} y the stone's tile position
   * @param {object|null} [who=null] the farmer who broke the stone — `Game1.player` in the source
   * @param {object} [r=null] the day-save RNG; `null` builds one from this location's seeds
   *   (`Utility.CreateDaySaveRandom(x * 4000, y)`, the L14881 call site)
   * @returns {boolean} `experience > 0` (L15129)
   */
  breakStone(stoneId, x, y, who = null, r = null) {
    // The source's only caller always supplies one (L14881: `Utility.CreateDaySaveRandom(x * 4000, y)`);
    // the null arm builds the same day-save RNG so a shell command passing no rng (the demo's
    // `BREAK_STONE`, whose `session.state.rng` is null) cannot draw from null.
    if (r == null) r = this.daySaveRandom(x * 4000, y); // L14881: the call-site construction
    let experience = 0; // L14891
    // L14892-14896: `addedOres` — profession 18 (Geologist) adds one, the dwarf-statue buff adds one.
    let addedOres = who != null && Array.isArray(who.professions) && who.professions.includes(18) ? 1 : 0; // L14892
    if (who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_0')) {
      addedOres++; // L14893-14896
    }
    if (stoneId === '44') {
      stoneId = String(r.NextMin(1, 8) * 2); // L14897-14900: the gem node remaps to a random even id
    }
    // L14901: `farmerId` — the multiplayer id; the spawner takes the farmer reference instead.
    const farmerLuckLevel = who?.luckLevel ?? who?.LuckLevel ?? 0; // L14902
    const farmerDailyLuck = who?.dailyLuck ?? who?.DailyLuck ?? 0; // L14903
    const farmerMiningLevel = who?.miningLevel ?? who?.MiningLevel ?? 0; // L14904
    // L14962 etc.: the gem count — mining mastery (`StatKeys.Mastery(3)`) doubles it. `stats` is
    // unported, so the mastery read answers 0 and the count stays 1 (boundary).
    const gemCount = (who?.stats?.get?.('Mastery3') ?? 0) === 0 ? 1 : 2;
    // L14908 etc.: the ore-count formula — `addedOres + r.Next(lo, hi) + a luck/100 roll + a
    // mining/<denom> roll`. The two bonus rolls are independent `NextDouble()` draws, in the source's
    // order; the denominator is 200 for the two `r.Next(1, 3)` arms and 100 for the rest.
    const oreCount = (lo, hi, miningDivisor) =>
      addedOres +
      r.NextMin(lo, hi) +
      (r.NextDouble() < farmerLuckLevel / 100.0 ? 1 : 0) +
      (r.NextDouble() < farmerMiningLevel / miningDivisor ? 1 : 0);
    switch (stoneId) {
      case '95':
        this.spawnObjectDebris('(O)909', x, y, who, oreCount(1, 3, 200)); // L14908
        experience = 18; // L14909
        break;
      case '843':
      case '844':
        this.spawnObjectDebris('(O)848', x, y, who, oreCount(1, 3, 200)); // L14913
        experience = 12; // L14914
        break;
      case '25':
        this.spawnObjectDebris('(O)719', x, y, who, r.NextMin(2, 5)); // L14917: `r.Next(2, 5)`
        experience = 5; // L14918
        // L14919-14922: the `IslandLocation` mussel roll — that location is unported (boundary).
        break;
      case '75':
        this.spawnObjectDebris('(O)535', x, y, who, 1); // L14925: a single geode
        experience = 8; // L14926
        break;
      case '76':
        this.spawnObjectDebris('(O)536', x, y, who, 1); // L14929
        experience = 16; // L14930
        break;
      case '77':
        this.spawnObjectDebris('(O)537', x, y, who, 1); // L14933
        experience = 32; // L14934
        break;
      case '816':
      case '817':
        if (r.NextDouble() < 0.1) {
          this.spawnObjectDebris('(O)823', x, y, who, 1); // L14938-14941
        } else if (r.NextDouble() < 0.015) {
          this.spawnObjectDebris('(O)824', x, y, who, 1); // L14942-14945
        } else if (r.NextDouble() < 0.1) {
          this.spawnObjectDebris('(O)' + (579 + r.NextMin(0, 11)), x, y, who, 1); // L14946-14949: `579 + r.Next(11)`
        }
        this.spawnObjectDebris('(O)881', x, y, who, oreCount(1, 3, 100)); // L14950
        experience = 6; // L14951
        break;
      case '818':
        this.spawnObjectDebris('(O)330', x, y, who, oreCount(1, 3, 100)); // L14954
        experience = 6; // L14955
        break;
      case '819':
        this.spawnObjectDebris('(O)749', x, y, who, 1); // L14958
        experience = 64; // L14959
        break;
      case '8':
        this.spawnObjectDebris('(O)66', x, y, who, gemCount); // L14962: amethyst
        experience = 16; // L14963
        break;
      case '10':
        this.spawnObjectDebris('(O)68', x, y, who, gemCount); // L14966: topaz
        experience = 16; // L14967
        break;
      case '12':
        this.spawnObjectDebris('(O)60', x, y, who, gemCount); // L14970: emerald
        experience = 80; // L14971
        break;
      case '14':
        this.spawnObjectDebris('(O)62', x, y, who, gemCount); // L14974: aquamarine (Object.cs L165 aquamarineQID)
        experience = 40; // L14975
        break;
      case '6':
        this.spawnObjectDebris('(O)70', x, y, who, gemCount); // L14978: sapphire (Object.cs L177 sapphireQID)
        experience = 40; // L14979
        break;
      case '4':
        this.spawnObjectDebris('(O)64', x, y, who, gemCount); // L14982: ruby (Object.cs L175 rubyQID)
        experience = 80; // L14983
        break;
      case '2':
        this.spawnObjectDebris('(O)72', x, y, who, gemCount); // L14986: diamond
        experience = 150; // L14987
        break;
      case '846':
      case '847':
      case '668':
      case '845':
      case '670':
        this.spawnObjectDebris('(O)390', x, y, who, oreCount(1, 3, 100)); // L14994: stone
        experience = 3; // L14995
        if (r.NextDouble() < 0.08) {
          this.spawnObjectDebris('(O)382', x, y, who, 1 + addedOres); // L14996-15000: a coal side-roll
          experience = 4; // L14999
        }
        break;
      case '849':
      case '751':
        this.spawnObjectDebris('(O)378', x, y, who, oreCount(1, 4, 100)); // L15004: copper
        experience = 5; // L15005
        // L15006: the orange sparkle broadcast — rendering, unported.
        break;
      case '850':
      case '290':
        this.spawnObjectDebris('(O)380', x, y, who, oreCount(1, 4, 100)); // L15010: iron
        experience = 12; // L15011
        // L15012: the white sparkle broadcast — rendering, unported.
        break;
      case 'BasicCoalNode0':
      case 'BasicCoalNode1':
      case 'VolcanoCoalNode0':
      case 'VolcanoCoalNode1':
        this.spawnObjectDebris('(O)382', x, y, who, oreCount(1, 4, 100)); // L15018: coal nodes
        experience = 10; // L15019
        // L15020: the black sparkle broadcast — rendering, unported.
        break;
      case '764':
      case 'VolcanoGoldNode':
        this.spawnObjectDebris('(O)384', x, y, who, oreCount(1, 4, 100)); // L15024: gold
        experience = 18; // L15025
        // L15026: the yellow sparkle broadcast — rendering, unported.
        break;
      case '765':
        this.spawnObjectDebris('(O)386', x, y, who, oreCount(1, 4, 100)); // L15029: iridium
        // L15030: the blue-violet sparkle broadcast — rendering, unported.
        if (r.NextDouble() < 0.035) {
          this.spawnObjectDebris('(O)74', x, y, who, 1); // L15031-15034: a prismatic shard side-roll
        }
        experience = 50; // L15035
        break;
      case 'CalicoEggStone_0':
      case 'CalicoEggStone_1':
      case 'CalicoEggStone_2':
        // L15040: `r.Next(1, 4) + r.NextBool(luckLevel/100) + r.NextBool(miningLevel/100)` — the
        // weighted `NextBool(chance)` form (RandomExtensions.cs L96-113) is `NextDouble() < chance`.
        this.spawnObjectDebris(
          'CalicoEgg',
          x,
          y,
          who,
          r.NextMin(1, 4) + (r.NextDouble() < farmerLuckLevel / 100.0 ? 1 : 0) + (r.NextDouble() < farmerMiningLevel / 100.0 ? 1 : 0),
        );
        experience = 50; // L15041
        // L15042: the orange sparkle broadcast — rendering, unported.
        break;
    }
    if (who != null && Array.isArray(who.professions) && who.professions.includes(19) && r.NextBool()) {
      // L15045-15079: the profession-19 (Gem Specialist) arm — a coin-flip extra drop of the gem the
      // stone would have given, at the arm's own (lower) experience values.
      const numToDrop = (who?.stats?.get?.('Mastery3') ?? 0) === 0 ? 1 : 2; // L15047
      switch (stoneId) {
        case '8':
          this.spawnObjectDebris('(O)66', x, y, who, numToDrop); // L15051
          experience = 8; // L15052
          break;
        case '10':
          this.spawnObjectDebris('(O)68', x, y, who, numToDrop); // L15055
          experience = 8; // L15056
          break;
        case '12':
          this.spawnObjectDebris('(O)60', x, y, who, numToDrop); // L15059
          experience = 50; // L15060
          break;
        case '14':
          this.spawnObjectDebris('(O)62', x, y, who, numToDrop); // L15063
          experience = 20; // L15064
          break;
        case '6':
          this.spawnObjectDebris('(O)70', x, y, who, numToDrop); // L15067
          experience = 20; // L15068
          break;
        case '4':
          this.spawnObjectDebris('(O)64', x, y, who, numToDrop); // L15071
          experience = 50; // L15072
          break;
        case '2':
          this.spawnObjectDebris('(O)72', x, y, who, numToDrop); // L15075
          experience = 100; // L15076
          break;
      }
    }
    if (stoneId === '46') {
      // L15080-15090: the mystic stone — iridium and gold chunks plus a 25% prismatic shard.
      this.spawnResourceDebris(10, x, y, who, r.NextMin(1, 4)); // L15082: `Game1.createDebris(10, …)`
      this.spawnResourceDebris(6, x, y, who, r.NextMin(1, 5)); // L15083: `Game1.createDebris(6, …)`
      if (r.NextDouble() < 0.25) {
        this.spawnObjectDebris('(O)74', x, y, who, 1); // L15084-15087
      }
      experience = 150; // L15088
      // L15089: `Game1.stats.MysticStonesCrushed++` — the stat is unported (boundary).
    }
    if ((this.isOutdoors || this.treatAsOutdoors) && experience === 0) {
      // L15091-15119: the outdoor arm — any stone that granted no experience drops stone debris and
      // rolls coal with the day's luck folded in.
      const chanceModifier = farmerDailyLuck / 2.0 + farmerMiningLevel * 0.005 + farmerLuckLevel * 0.001; // L15093
      const ran = this.daySaveRandom(x * 1000, y); // L15094: `Utility.CreateDaySaveRandom(x * 1000, y)`
      this.spawnResourceDebris(14, x, y, who, 1); // L15095: `Game1.createDebris(14, …)` — stone debris
      if (who != null) {
        who.gainExperience?.(3, 1); // L15098: `who.gainExperience(3, 1)` — mining xp, unported surface
        let coalChance = 0.0; // L15099
        if (Array.isArray(who.professions) && who.professions.includes(21)) {
          coalChance += 0.05 * (1.0 + chanceModifier); // L15100-15103: profession 21 (Miner)
        }
        if (typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_2')) {
          coalChance += 0.025; // L15104-15107
        }
        if (ran.NextDouble() < coalChance) {
          this.spawnObjectDebris('(O)382', x, y, who, 1); // L15108-15111
        }
      }
      if (ran.NextDouble() < 0.05 * (1.0 + chanceModifier)) {
        this.spawnObjectDebris('(O)382', x, y, who, 1); // L15113-15115
        // L15116: the white sparkle broadcast — rendering, unported.
        who?.gainExperience?.(3, 5); // L15117
      }
    }
    // L15120-15127: the secret-note roll — `HasUnlockedAreaSecretNotes`/`tryToCreateUnseenSecretNote`
    // are unported (no secret notes in this port).
    who?.gainExperience?.(3, experience); // L15128: `who?.gainExperience(3, experience)` — unported surface
    return experience > 0; // L15129
  }

  /**
   * The type test behind `MineShaft.IsGeneratedLevel(location)` (MineShaft.cs L4958-4969) — literally
   * `location is MineShaft` — which {@link GameLocation#onStoneDestroyed} gates its two routes on
   * (GameLocation.cs L14860: `!MineShaft.IsGeneratedLevel(this)`). Ported as a nominal virtual per
   * Rules 4/7 instead of the source's `is`: the base answers `false` because no location that is not a
   * `MineShaft` is a generated mine level, and {@link MineShaft#isGeneratedMineLevel} overrides it to
   * `true` the way the type test does.
   * @returns {boolean} `false` — every non-mine location
   */
  isGeneratedMineLevel() {
    return false; // MineShaft.cs L4960-4968: `location is MineShaft` — false for every other location
  }

  /**
   * `OnStoneDestroyed(string stoneId, int x, int y, Farmer who)` (GameLocation.cs L14836-14887): the
   * entry point for everything that happens when a breakable mine stone dies. Two routes, gated on
   * {@link GameLocation#isGeneratedMineLevel} (L14860):
   *
   *   1. a generated mine level routes to `checkStoneForItems` (L14885, written `(this as MineShaft)` —
   *      the port makes the cast implicit: a location that answers `true` to the nominal virtual is a
   *      `MineShaft` and carries the method);
   *   2. every other location drops geodes/coal/stone for stones `"343"`/`"450"` (L14862-14880) and
   *      then calls `breakStone` (L14881).
   *
   * The arms before the gate are out of this phase's scope and stay cited comments, like the drop
   * table inside `checkStoneForItems` (L3680-3748): the multiplayer `farmerId` (L14838), the Calico-egg
   * debris the desert festival rolls on skull-cave floors (L14839-14855) and the Qi-bean drop
   * (L14856-14859) all hang off `Game1` globals and multiplayer ids that are not ported.
   *
   * @param {string} stoneId the unqualified item id of the stone object (`o.ItemId`, L14831)
   * @param {number} x @param {number} y the stone's tile position
   * @param {object|null} [who=null] the farmer who broke the stone — `Game1.player` in the source
   */
  onStoneDestroyed(stoneId, x, y, who = null) {
    // L14838: `long farmerId = who?.UniqueMultiplayerID ?? 0` — multiplayer id, unported.
    // L14839-14855: the Calico-egg roll — gated on `who.currentLocation is MineShaft { mineLevel: > 120 }`
    // in a non-side-branch cave, then `Utility.GetDayOfPassiveFestival("DesertFestival")`,
    // `Game1.random.NextBool` and `Game1.createMultipleObjectDebris`. Skull-cavern debris is out of
    // scope (the Phase 11 cut list) and none of those globals is ported.
    // L14856-14859: the Qi-bean drop — `Game1.random.NextDouble() <= 0.02` plus
    // `Game1.player.team.SpecialOrderRuleActive("DROP_QI_BEANS")`, then `createMultipleObjectDebris`.
    // Team special orders are unported.
    if (!this.isGeneratedMineLevel()) {
      // L14862-14880: the geode/coal/clay-ball debris for stones `"343"`/`"450"` (the gem and coal
      // nodes in the source's mine entrance). `Game1.stats.DaysPlayed` is unported, so the two gates
      // read {@link GameLocation#daysPlayed}, the field {@link GameLocation#daySaveRandom} folds in.
      if (stoneId === '343' || stoneId === '450') {
        const r = this.daySaveRandom(x * 2000, y); // L14864: `Utility.CreateDaySaveRandom(x * 2000, y)`
        const geodeChanceMultiplier =
          who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_4') ? 1.25 : 1.0; // L14865
        // L14866-14869: a geode, plus a second/third one on late saves — `DaysPlayed > 60` adds one at
        // 20%, `> 120` two at 20% (the nested ternary's `? 2 : 0`).
        if (r.NextDouble() < 0.035 * geodeChanceMultiplier && this.daysPlayed > 1) {
          const extra =
            this.daysPlayed > 60 && r.NextDouble() < 0.2 ? 1 : this.daysPlayed > 120 && r.NextDouble() < 0.2 ? 2 : 0; // L14868
          this.spawnObjectDebris('(O)' + (535 + extra), x, y, who, 1); // L14868: `Game1.createObjectDebris`
        }
        // L14870-14875: coal — profession 21 (Miner) doubles the base 3.5%, the dwarf-statue buff adds 3%.
        const burrowerMultiplier = who == null || !(Array.isArray(who.professions) && who.professions.includes(21)) ? 1 : 2; // L14870
        const addedCoalChance = who != null && typeof who.hasBuff === 'function' && who.hasBuff('dwarfStatue_2') ? 0.03 : 0.0; // L14871
        if (r.NextDouble() < 0.035 * burrowerMultiplier + addedCoalChance && this.daysPlayed > 1) {
          this.spawnObjectDebris('(O)382', x, y, who, 1); // L14874
        }
        if (r.NextDouble() < 0.01 && this.daysPlayed > 1) {
          this.spawnObjectDebris('(O)390', x, y, who, 1); // L14878: stone (Object.cs L151 stoneQID)
        }
      }
      // L14881: `breakStone(stoneId, x, y, who, Utility.CreateDaySaveRandom(x * 4000, y))` — the
      // day-save RNG built from this location's seed fields (see {@link GameLocation#daySaveRandom}).
      this.breakStone(stoneId, x, y, who, this.daySaveRandom(x * 4000, y));
    } else {
      // L14885: `(this as MineShaft).checkStoneForItems(stoneId, x, y, who)` — the cast is implicit:
      // only a `MineShaft` answers `true` to the nominal virtual, and only a `MineShaft` carries the
      // method (MineShaft.cs L3652-3749).
      this.checkStoneForItems(stoneId, x, y, who);
    }
  }

  // -------------------------------------------------------------------------
  // Debris (Phase 11.5) — the `Game1.create*Debris` stand-ins and the update line
  // -------------------------------------------------------------------------

  /**
   * `Utility.CreateDaySaveRandom(seedA, seedB, seedC)` (Utility.cs L1161-1164) through the shared
   * {@link module:random} — folds {@link GameLocation#daysPlayed} and
   * {@link GameLocation#uniqueIdForThisGame} (the stand-ins for the unported `Game1.stats.DaysPlayed` /
   * `Game1.uniqueIDForThisGame`) ahead of the caller's seeds, exactly the way `MineShaft#daySaveRandom`
   * does for its levels (MineShaft.js L395).
   * @param {...number} seeds the caller's seeds (`x * 2000, y` etc.)
   * @returns {object} the seeded `System.Random` stand-in
   */
  daySaveRandom(...seeds) {
    return createDaySaveRandom(this.daysPlayed, this.uniqueIdForThisGame, ...seeds); // Utility.cs L1163
  }

  /**
   * Headless stand-in for `Game1.createObjectDebris(string id, int xTile, int yTile, long whichPlayer,
   * GameLocation location)` (Game1.cs L10871-10875): one `Debris` at the tile centre
   * (`x * 64 + 32, y * 64 + 32`, L10874) scattered from the breaker's standing position
   * (`forPlayer.getStandingPosition()`, L10874). The 3-arg `Debris` ctor the source calls is
   * `numberOfChunks = 1` (Debris.cs L257-260), so every call spawns exactly one chunk.
   *
   * DEMO SIMPLIFICATION (boundary, Q-120 — pinned in tests/verify-debris.mjs and quirks.md): the source's
   * `breakStone` ore/stone arms call `Game1.createMultipleObjectDebris` (Game1.cs L10666-10672),
   * which loops `createObjectDebris` `number` times — N separate 1-chunk, 1-stack `Debris` entries.
   * The port collapses that into ONE `Debris` whose single chunk carries `stack = N`: the same total
   * quantity from one scatter origin, collected in one pickup, and the shell's toast reads the whole
   * stack ("Picked up 3x Copper Ore."). Looping instead would fire N pickup hooks and N toasts for
   * one stone.
   *
   * The source builds the item inside `InitializeItem` via `ItemRegistry.Create` (Debris.cs L293),
   * which is unported. The shell supplies it through the duck-typed
   * {@link GameLocation#createDebrisItem} hook: a location that carries the method gets a ready-made
   * `Item` on its debris (and `Debris#fromItemId`'s `item` parameter is that stand-in — Debris.js
   * L182); a location without it spawns a bare `itemId`-only debris, which is what the headless tests
   * drive (`Debris#initializeItem`'s L278-281 early return keeps the null item untouched).
   *
   * @param {string} itemId qualified id, e.g. `"(O)390"`
   * @param {number} x @param {number} y the tile the debris bursts out of
   * @param {object|null} [who=null] the breaker — `Game1.player` in the source (Game1.cs L10873:
   *   `GetPlayer(whichPlayer) ?? player`; the port reads the passed farmer and falls back to the
   *   tile centre when there is none)
   * @param {number} [stack=1] the stack size the hook builds
   * @returns {object} the spawned `Debris`
   */
  spawnObjectDebris(itemId, x, y, who = null, stack = 1) {
    const origin = { x: x * 64 + 32, y: y * 64 + 32 }; // Game1.cs L10874: `xTile * 64 + 32, yTile * 64 + 32`
    const playerPosition = who?.getStandingPosition?.() ?? origin; // L10874: `forPlayer.getStandingPosition()`
    const item = typeof this.createDebrisItem === 'function' ? this.createDebrisItem(itemId, stack) : null; // the ItemRegistry.Create stand-in (boundary)
    const d = Debris.fromItemId(itemId, 1, origin, playerPosition, 1, item); // Debris.cs L257-268
    this.debris.push(d); // L10874: `location.debris.Add(...)`
    return d;
  }

  /**
   * Headless stand-in for `Game1.createDebris(int debrisType, int xTile, int yTile, int
   * numberOfChunks, GameLocation location)` (Game1.cs L10679-10686): a resource-type `Debris`
   * (`Debris(int resource_type, int numberOfChunks, ...)` ctor, Debris.cs L239-244) at the same tile
   * centre. Resource debris spawns bare — the source's `InitializeResource` only sets ids and leaves
   * `item` null (Debris.cs L297-345), and the item is built lazily at collect time by
   * `ItemRegistry.Create` (Debris.cs L491-494). That lazy build is the {@link
   * module:debris/Debris~Debris#createItemFromId} seam: a location that carries the
   * {@link GameLocation#createDebrisItem} hook wires it here, so a bare-`itemId` collect works exactly
   * like the source's; a location without the hook leaves the seam unset and the collect arm rejects
   * (Debris.js L504-512).
   * @param {number} resourceType a {@link module:debris/Debris~DEBRIS_RESOURCE} id (Debris.cs L27-45:
   *   6 = copper, 10 = iridium, 14 = stone …)
   * @param {number} x @param {number} y the tile the debris bursts out of
   * @param {object|null} [who=null] the breaker — `Game1.player` in the source (L10685)
   * @param {number} [numberOfChunks=1]
   * @returns {object} the spawned `Debris`
   */
  spawnResourceDebris(resourceType, x, y, who = null, numberOfChunks = 1) {
    const origin = { x: x * 64 + 32, y: y * 64 + 32 }; // Game1.cs L10685
    const playerPosition = who?.getStandingPosition?.() ?? origin; // L10685: `player.getStandingPosition()`
    const d = Debris.fromResourceType(resourceType, numberOfChunks, origin, playerPosition); // Debris.cs L239-244
    if (typeof this.createDebrisItem === 'function') {
      // Debris.cs L491-494: `ItemRegistry.Create(itemId, 1, itemQuality)` at collect time — the shell's
      // `createDebrisItem` hook is that stand-in, so the bare-itemId collect arm builds the item lazily.
      d.createItemFromId = (itemId, stack) => this.createDebrisItem(itemId, stack);
    }
    this.debris.push(d); // L10685: `location.debris.Add(...)`
    return d;
  }

  /**
   * Headless stand-in for the cosmetic chip bursts — `location.debris.Add(new Debris(chunkType,
   * numberOfChunks, origin, playerPosition, groundLevel, color))` (Debris.cs L247-254) — the sites
   * being StardewValley.TerrainFeatures/Tree.cs L1124 (axe hit), L1215 (bush hit) and the three
   * `createRadialDebris` calls (Game1.cs L10743-10786, `resource: false` arm L10776-10785) at
   * StardewValley.TerrainFeatures/Tree.cs L1249 / L1436 / L1453 /
   * L1521. Collapsed to one burst at the tile centre per the Q-120 precedent: the source's radial
   * helper spawns four bursts of `numberOfChunks / 4` each from `x * 64 + 64` (Game1.cs
   * L10770-10784), while the direct-ctor sites add one burst at the tool location.
   *
   * Chunks debris is never collectible, so unlike {@link GameLocation#spawnResourceDebris} this
   * wires no `createItemFromId` seam: the bare-itemId collect arm (Debris.js L532-540) resolves
   * the null `itemId` through the unwired seam and `addItemToInventoryBool(null)` rejects
   * (Farmer.js L970-971), and `updateChunks` removes the burst once the 600 ms magnet wait
   * expires (Debris.js L579-591, source Debris.cs L637-649).
   * @param {number} chunkType the cosmetic chunk id (12 = wood chips)
   * @param {number} x @param {number} y the tile the chips burst out of
   * @param {number} numberOfChunks
   * @param {object|null} [who=null] the hitter — its standing position is the scatter reference;
   *   falls back to the origin when absent
   * @returns {object} the spawned `Debris`
   */
  spawnChunksDebris(chunkType, x, y, numberOfChunks, who = null) {
    const origin = { x: x * 64 + 32, y: y * 64 + 32 }; // Q-120 collapse: tile centre, the same origin the resource/object seams use
    const playerPosition = who?.getStandingPosition?.() ?? origin;
    const d = Debris.fromChunks(chunkType, numberOfChunks, origin, playerPosition); // Debris.cs L247-254
    this.debris.push(d); // L1124 etc.: `location.debris.Add(...)`
    return d;
  }

  /**
   * Headless stand-in for `Game1.createRadialDebris` (Game1.cs L10821-10863) — the chunk burst
   * `Monster.shedChunks` rides when a monster takes a non-fatal hit (GameLocation.cs L4790:
   * `monster.shedChunks(Game1.random.Next(1, 3))`), and GreenSlime's shed (GreenSlime.cs
   * L460-464).
   *
   * The source loop is kept verbatim: `while (numberOfChunks > 0)`, one single-chunk `Debris`
   * per iteration, `switch (random.Next(4))` picking the scatter direction — case 0 `(-64, 0)`,
   * case 1 `(64, 0)`, case 2 `(Next(-64, 64), -64)`, case 3 `(Next(-64, 64), 64)` (L10826-10860)
   * — then `nonSpriteChunkColor = color`, `debris.Add(d)`, `Chunks[0].scale = scale`
   * (L10831-10833), `numberOfChunks--` (L10861). The two-int `Next(-64, 64)` form is `NextMin`
   * here (the RNG's settled shape, Q-113).
   *
   * Reductions (all documented at their sites):
   *   - the 7-arg sprite ctor (Debris.cs L426-443) scatters toward `Game1.player.Position` —
   *     an unported global — so the seam scatters from the origin instead, using the source's
   *     per-case offsets as the burst's direction: each offset is divided by 16, landing at
   *     ±4 px/frame — inside the source's effective velocity band (e.g. `250 * 0.6 * 1.2 / 40`
   *     ≈ 4.5, Debris.cs L528/L429/L439). The `0.6f` velocity multiplier (L429) still runs
   *     inside `initializeChunks` (it sets `chunkFinalYLevel`), but the seam then replaces the
   *     velocities with the direction-scaled offsets.
   *   - the sprite-sheet fields (`spriteChunkSheetName`, `xSpriteSheet`/`ySpriteSheet`,
   *     `sizeOfSourceRectSquares`, L430-437) and the per-chunk `rotationVelocity` roll (L438)
   *     are sprite state, unported — `nonSpriteChunkColor` + `Chunk.scale` carry the visual
   *     (the settled Phase 13 decision).
   *   - the `groundLevel` argument is dead in the source's 7-arg ctor (Debris.cs L426-443 never
   *     reads it — `InitializeChunks` sets `chunkFinalYLevel` itself), so the seam accepts it for
   *     the call shape and ignores it, like the source.
   *
   * @param {number} numberOfChunks the chunk count (the source's `numberOfChunks`)
   * @param {{ x: number, y: number }} origin the burst origin in sim pixels (`xPosition`/`yPosition`)
   * @param {number} _groundLevelTile the `groundLevelTile` argument — dead in the source's ctor, kept for the shape
   * @param {{ r: number, g: number, b: number }} color the `nonSpriteChunkColor` tint (L10831)
   * @param {number} scale the `Chunks[0].scale` value (L10833)
   * @param {object} [random=null] the `Game1.random` stand-in (L10826/L10846/L10854); the
   *   monster's injected RNG when the caller has one
   * @returns {object[]} the spawned `Debris` entries, in source order
   */
  spawnRadialDebris(numberOfChunks, origin, _groundLevelTile, color, scale, random = null) {
    const spawned = [];
    let remaining = numberOfChunks; // L10824: `while (numberOfChunks > 0)`
    while (remaining > 0) {
      const dir = (random ?? globalRandom).Next(4); // L10826: `switch (random.Next(4))`
      // the per-case scatter offsets, verbatim (L10828-10860); cases 2/3 draw `Next(-64, 64)`
      let dx;
      let dy;
      switch (dir) {
        case 0:
          dx = -64; // L10830: `debrisOrigin + new Vector2(-64f, 0f)`
          dy = 0;
          break;
        case 1:
          dx = 64; // L10838: `(64f, 0f)`
          dy = 0;
          break;
        case 2:
          dx = (random ?? globalRandom).NextMin(-64, 64); // L10846: `random.Next(-64, 64)`
          dy = -64; // L10846: `-64f`
          break;
        default:
          dx = (random ?? globalRandom).NextMin(-64, 64); // L10854: `random.Next(-64, 64)`
          dy = 64; // L10854: `64f`
          break;
      }
      // the source's `new Debris(texture, sourcerectangle, 1, debrisOrigin, offset, groundLevel * 64, size)`
      // (L10830 etc.) — the 7-arg sprite ctor (Debris.cs L426-443), reduced per the doc above:
      const d = new Debris(); // L427: `: this()`
      d.debrisType = DEBRIS_TYPE.SPRITECHUNKS; // L431: `debrisType.Value = DebrisType.SPRITECHUNKS`
      // L429: `InitializeChunks(1, debrisOrigin, Game1.player.Position, 0.6f)` — the player
      // position is an unported global, so the seam passes the origin as the scatter reference;
      // the velocities it computes are then replaced below by the case offset directions.
      d.initializeChunks(1, origin, origin, 0.6, random ?? globalRandom);
      const chunk = d.chunks[0];
      // the burst direction: the source's per-case offset divided by 16 → ±4 px/frame, inside the
      // source's effective band (L528-529 ranges × the ctor's `0.6f`/`×1.2`, /40 per px, Debris.cs
      // L429/L439-440). The offsets are position vectors in the source (dead in this ctor — the
      // real scatter rides the player position); here they are the only direction signal the call
      // site carries, so they drive the spread.
      chunk.xVelocity = dx / 16; // direction = the case offset, scaled to px/frame
      chunk.yVelocity = dy / 16;
      // L441: `chunk.scale = 4f` — the ctor's default, immediately overwritten below (L10833).
      d.nonSpriteChunkColor = { ...color }; // L10831: `d.nonSpriteChunkColor.Value = color` — C# `Color` is a struct, so the assignment value-copies (the Debris.js L298/L328 precedent); a spread keeps a caller-shared color object from aliasing into the debris
      this.debris.push(d); // L10832: `location?.debris.Add(d)`
      chunk.scale = scale; // L10833: `d.Chunks[0].scale = scale`
      spawned.push(d);
      remaining--; // L10861: `numberOfChunks--`
    }
    return spawned;
  }

  /**
   * `UpdateWhenCurrentLocation`'s debris line (GameLocation.cs L4153):
   * `debris.RemoveWhere((Debris d) => d.updateChunks(time, this))` — one step per debris, dropping the
   * ones whose chunks are gone (collected or culled; {@link module:debris/Debris~Debris#updateChunks}
   * answers `true` to remove). `deltaTime` is seconds; the source's `GameTime` carries elapsed
   * milliseconds, so the call converts (`deltaTime * 1000`).
   * @param {number} deltaTime seconds
   */
  updateDebris(deltaTime) {
    const deltaMs = deltaTime * 1000; // GameTime elapsed milliseconds (GameLocation.cs L4153)
    this.debris = this.debris.filter((d) => !d.updateChunks(deltaMs, this)); // L4153: `RemoveWhere(d => d.updateChunks(time, this))`
  }

  // -------------------------------------------------------------------------
  // Combat (Phase 13)
  // -------------------------------------------------------------------------

  /**
   * `damageMonster(Rectangle areaOfEffect, int minDamage, int maxDamage, bool isBomb, Farmer who,
   * bool isProjectile = false)` (L4578-4581): the six-argument convenience overload — forwards to
   * the full sweep with the source's literal defaults (`1f` knockback, `0` precision, `0f` crit
   * chance, `1f` crit multiplier, `triggerMonsterInvincibleTimer: false`). C# spells both
   * overloads `damageMonster`; the port gives this one a distinct name because the full sweep
   * (below) owns the plain name — the demo's only caller, {@link MeleeWeapon}, uses the full
   * shape (MeleeWeapon.js L690-701). Nothing in the demo calls this yet; it is the shape the
   * unported projectile code would use.
   *
   * @param {{ x: number, y: number, width: number, height: number }} areaOfEffect
   * @param {number} minDamage
   * @param {number} maxDamage
   * @param {boolean} isBomb
   * @param {Object|null} who
   * @param {boolean} [isProjectile=false]
   * @returns {boolean}
   */
  damageMonsterConvenience(areaOfEffect, minDamage, maxDamage, isBomb, who, isProjectile = false) {
    return this.damageMonster(areaOfEffect, minDamage, maxDamage, isBomb, 1, 0, 0, 1, false, who, isProjectile); // L4580
  }

  /**
   * `damageMonster(Rectangle areaOfEffect, int minDamage, int maxDamage, bool isBomb, float
   * knockBackModifier, int addedPrecision, float critChance, float critMultiplier, bool
   * triggerMonsterInvincibleTimer, Farmer who, bool isProjectile = false)` (L4638-4829): the sweep
   * every melee hit and every projectile lands through. Walks `characters` backwards, damages each
   * tagged monster whose hitbox overlaps the area, and returns whether anything was damaged.
   *
   * Reductions (all documented at their sites):
   *   - `MeleeWeapon.daggerHitsLeft` (L4652-4656) — the static combo counter stays 0 (Q-132: one
   *     swing per press), so `isDaggerSpecial` is always false and the L4657-4660 arm is dead.
   *   - `Game1.currentLocation == this` rumble (L4662-4665) — unported (no `Game1`, no Rumble).
   *   - `who.hasBuff` / `who.professions` / `who.enchantments` / `who.trinketItems` (L4685-4692,
   *     L4710-4728, L4750-4756, L4762-4768) — Farmer carries none of those surfaces.
   *   - `playSound` (L4700) and the IridiumSpur buff (L4701-4706) — unported.
   *   - the `(W)4` sprite arm (L4780-4783) and the crit `TemporaryAnimatedSprite` arms
   *     (L4791-4823) — sprite paint, unported (Rule 6).
   *
   * @param {{ x: number, y: number, width: number, height: number }} areaOfEffect the sweep's hitbox
   * @param {number} minDamage the damage floor (L4696's `Next(minDamage, maxDamage + 1)` low end)
   * @param {number} maxDamage the damage ceiling; `maxDamage < 0` takes the knockback-only arm (L4770-4779)
   * @param {boolean} isBomb
   * @param {number} knockBackModifier scales the knockback vector when > 0 (L4668-4671)
   * @param {number} addedPrecision divided by 10 at the `takeDamage` call (L4729)
   * @param {number} critChance the crit roll's base probability (L4697)
   * @param {number} critMultiplier scales a crit's damage (L4708)
   * @param {boolean} triggerMonsterInvincibleTimer the post-hit window arm (L4758-4761)
   * @param {Object|null} who the farmer — nullable in the source (`who?.` everywhere)
   * @param {boolean} [isProjectile=false]
   * @param {{ isWarded?: boolean, onHit?: Function }|null} [hitContext=null] M4 (Q-152): the
   *   combat resolver's hit context. Forwarded as `takeDamage`'s seventh argument (The Hollowed's
   *   immunity gate reads `isWarded`), and `onHit(record)` is called once per landed hit with
   *   `{ monster, dealt, killed, stunned, knockedBack, resisted, missed }` so the resolver can
   *   roll drops and shape its result. `null` keeps the source's exact behavior.
   * @returns {boolean} `didAnyDamage` (L4828)
   */
  damageMonster(areaOfEffect, minDamage, maxDamage, isBomb, knockBackModifier, addedPrecision, critChance, critMultiplier, triggerMonsterInvincibleTimer, who, isProjectile = false, hitContext = null) {
    let didAnyDamage = false; // L4640
    for (let j = this.characters.length - 1; j >= 0; j--) { // L4641: backwards — a kill removes mid-list
      const monster = this.characters[j];
      // L4643: `j < characters.Count && characters[j] is Monster { IsMonster: not false, Health: >0 }
      // monster && monster.TakesDamageFromHitbox(areaOfEffect)` — the re-check guards a list that
      // shrank mid-sweep (a kill above), the type check is the `isMonster` tag, `Health: >0` is the
      // health read, and the hitbox test is the monster's own method.
      if (j >= this.characters.length) continue;
      if (!monster || monster.isMonster !== true || !(monster.health > 0)) continue;
      if (!monster.TakesDamageFromHitbox(areaOfEffect)) continue;
      if (monster.currentLocation == null) {
        monster.currentLocation = this; // L4645-4648
      }
      // L4649: `!monster.IsInvisible && !monster.isInvincible() && (isBomb || isProjectile ||
      // isMonsterDamageApplicable(who, monster) || isMonsterDamageApplicable(who, monster,
      // horizontalBias: false))` — the two LOS rolls run in source order; the second re-rolls with
      // the y-biased walk, so a monster can pass one and fail the other.
      if (!monster.isInvisible && !monster.isInvincible() && (isBomb || isProjectile || this.isMonsterDamageApplicable(who, monster) || this.isMonsterDamageApplicable(who, monster, false))) {
        // L4651: `isDagger = !isBomb && who?.CurrentTool is MeleeWeapon weapon && weapon.type.Value == 1`
        // — the nominal `toolType` tag plus the source's literal `1` (WEAPON_TYPE.dagger,
        // MeleeWeapon.js L53). L4652-4656's `isDaggerSpecial` stays false: the static
        // `daggerHitsLeft` counter never moves in the demo (Q-132), so L4657-4660 is dead.
        const isDagger = !isBomb && who?.currentTool?.toolType === 'MeleeWeapon' && who.currentTool.type === 1;
        didAnyDamage = true; // L4661
        // L4662-4665: the `Rumble.rumble` arm — `Game1.currentLocation` and Rumble are unported.
        const monsterBox = monster.getBoundingBox(); // L4666: `GetBoundingBox()`
        const trajectory = getAwayFromPlayerTrajectory(monsterBox, who, this.game1Random); // L4667: `Utility.getAwayFromPlayerTrajectory(monsterBox, who)` — the location's seeded RNG stands in for `Game1.random`
        if (knockBackModifier > 0) {
          // M4 (Q-147): the impulse is scaled by the monster's `knockbackMultiplier` — the
          // Deep-Dweller's heavy resistance (0.25). The field defaults to 1 on {@link Monster},
          // so every pre-M4 monster keeps the source's exact impulse.
          const knockbackScale = knockBackModifier * (monster.knockbackMultiplier ?? 1);
          trajectory.x *= knockbackScale; // L4670: `trajectory *= knockBackModifier`
          trajectory.y *= knockbackScale;
        } else {
          trajectory.x = monster.xVelocity; // L4674: `new Vector2(monster.xVelocity, monster.yVelocity)`
          trajectory.y = monster.yVelocity;
        }
        if (monster.slipperiness === -1) {
          trajectory.x = 0; // L4676-4679: `Vector2.Zero`
          trajectory.y = 0;
        }
        let crit = false; // L4680
        // L4681-4684: `who?.CurrentTool != null && monster.hitWithTool(who.CurrentTool)` → `return false`
        // — the base `hitWithTool` answers false for every demo monster (Monster.js), so the sweep
        // is never aborted; the shape stays.
        if (who?.currentTool != null && monster.hitWithTool(who.currentTool)) {
          return false; // L4683
        }
        // L4685-4692: the statue buff / profession-25 crit boosts — `hasBuff` and `professions`
        // are unported (Farmer carries neither).
        // L4693: `int damageAmount;` — declared at the gate-block scope, read again at L4788's
        // `damageAmount > 0`, so the declaration sits outside the two arms below.
        let damageAmount;
        if (maxDamage >= 0) {
          // L4696: `damageAmount = Game1.random.Next(minDamage, maxDamage + 1)` — the two-int
          // `Next` form is `NextMin` (max-exclusive), so the ceiling is inclusive as written.
          damageAmount = this.game1Random.NextMin(minDamage, maxDamage + 1);
          // L4697: `Game1.random.NextDouble() < (double)(critChance + (float)who.LuckLevel *
          // (critChance / 40f))` — the luck term is a float multiply in the source; the port keeps
          // the same expression. The IridiumSpur buff arm (L4701-4706) is unported (no trinkets).
          if (who != null && this.game1Random.NextDouble() < critChance + who.luckLevel * (critChance / 40)) {
            crit = true; // L4699
            // L4700: `playSound("crit")` — unported (no sound surface).
          }
          // L4708: `(int)((float)damageAmount * critMultiplier)` — the C# float→int cast truncates.
          damageAmount = crit ? Math.trunc(damageAmount * critMultiplier) : damageAmount;
          // L4709: `Math.Max(1, damageAmount + ((who != null) ? (who.Attack * 3) : 0))`
          damageAmount = Math.max(1, damageAmount + (who != null ? who.attack * 3 : 0));
          // L4710-4728: the profession 24/26/29 boosts and the enchantment loop — unported.
          // L4729: `monster.takeDamage(damageAmount, (int)trajectory.X, (int)trajectory.Y, isBomb,
          // (double)addedPrecision / 10.0, who)` — the C# casts truncate; the precision halving is
          // the double divide written here. The call's return rebinds `damageAmount` (the miss
          // marker, L4741). M4 (Q-152): the seventh argument is the resolver's hit context
          // (`{ isWarded }`) — {@link Hollowed#takeDamage} gates its immunity arm on it; every
          // other monster's six-arg `takeDamage` simply ignores it.
          damageAmount = monster.takeDamage(damageAmount, Math.trunc(trajectory.x), Math.trunc(trajectory.y), isBomb, addedPrecision / 10, who, hitContext);
          // L4730-4740: the stun window — `isDaggerSpecial` is always false (Q-132), so the else
          // arm is the one that runs: stun under 50 ms snaps to 0.
          if (monster.stunTime < 50) {
            monster.stunTime = 0; // L4737-4739
          }
          if (damageAmount === -1) {
            // L4741-4744: the miss popup — `Attack_Miss` text over the monster's centre, one
            // chunk, LightGray, scale 1, rotation 0. The content string is unported; the game's
            // displayed value is `Miss`.
            const center = rectCenter(monsterBox);
            this.debris.push(
              Debris.fromLetters(ATTACK_MISS_TEXT, 1, { x: center.x, y: center.y }, COLOR_LIGHTGRAY, 1, 0, who ? { x: who.position.x, y: who.position.y } : { x: center.x, y: center.y }, this.game1Random), // L4744
            );
          } else {
            // L4748: `removeDamageDebris(monster)` — clears the monster's stale damage numbers.
            this.removeDamageDebris(monster);
            // L4749: the damage number — centre + 16 px on x, Yellow on a crit, orange otherwise,
            // scaled by `1 + damage / 300` on a crit. `Game1.player.Position` (the scatter
            // reference inside the ctor, Debris.cs L374/L388) becomes the farmer's raw position —
            // the same field the source reads, not `getStandingPosition()`.
            const center = rectCenter(monsterBox);
            this.debris.push(
              Debris.fromNumber(damageAmount, { x: center.x + 16, y: center.y }, crit ? COLOR_YELLOW : COLOR_HIT_ORANGE, crit ? 1 + damageAmount / 300 : 1, monster, who ? { x: who.position.x, y: who.position.y } : { x: center.x, y: center.y }, this.game1Random), // L4749
            );
            // L4750-4756: the enchantment loop — unported.
          }
          if (triggerMonsterInvincibleTimer) {
            // L4758-4761: `monster.setInvincibleCountdown(450 / (isDagger ? 3 : 2))` — both
            // quotients are exact integers (150 / 225), so the divide needs no cast.
            monster.setInvincibleCountdown(450 / (isDagger ? 3 : 2));
          }
          // L4762-4768: the trinket loop — unported (no trinkets).
        } else {
          // L4770-4779: the `maxDamage < 0` arm — knockback only, no damage: the trajectory is
          // applied whole (no /3 — that halving lives in `Monster.takeDamage`, L608), and a
          // slippery monster's velocity halves. The -2 keeps L4788's `damageAmount > 0` false.
          damageAmount = -2; // L4772
          monster.setTrajectory(trajectory.x, trajectory.y); // L4773: `setTrajectory(trajectory)` — the float vector whole, no cast
          if (monster.slipperiness > 10) {
            monster.xVelocity /= 2; // L4776-4777: `/= 2f`
            monster.yVelocity /= 2;
          }
        }
        // L4780-4783: the `(W)4` sprite arm — unported paint.
        if (monster.health <= 0) {
          this.onMonsterKilled(who, monster, monsterBox, isBomb); // L4784-4787
        } else if (damageAmount > 0) {
          // L4790: `monster.shedChunks(Game1.random.Next(1, 3))` — `NextMin` is max-exclusive, so
          // the count is 1 or 2 as the source intends. The crit sprite arms (L4791-4823) are
          // unported paint.
          monster.shedChunks(this.game1Random.NextMin(1, 3));
        }
        // M4 (Q-152): the resolver's per-hit report. `damageAmount` here is `takeDamage`'s return:
        // the damage landed (>= 1), 0 on The Hollowed's non-warded arm (resisted — stun +
        // knockback, no HP loss), -1 on a miss roll, -2 on the knockback-only arm. The monster
        // object stays valid after `onMonsterKilled` removed it from `characters`, so the resolver
        // can still read its health and drop table.
        if (hitContext && typeof hitContext.onHit === 'function') {
          hitContext.onHit({
            monster,
            dealt: damageAmount,
            killed: monster.health <= 0,
            stunned: monster.stunTime > 0,
            knockedBack: knockBackModifier > 0 && monster.slipperiness !== -1,
            resisted: damageAmount === 0,
            missed: damageAmount === -1,
          });
        }
      }
    }
    return didAnyDamage; // L4828
  }

  /**
   * `isMonsterDamageApplicable(Farmer who, Monster monster, bool horizontalBias = true)`
   * (L4583-4627, private in the source): may the damage reach this monster? Gates on the monster's
   * glider/LOS-ignore flags and the wielded tool (a Slingshot is unported, so that clause is dead),
   * then walks tile-by-tile from the farmer toward the monster — x-biased when `horizontalBias`,
   * y-biased otherwise — and refuses the hit the moment a step lands on an impassable object or a
   * building tile.
   *
   * @param {Object|null} who
   * @param {Object} monster
   * @param {boolean} [horizontalBias=true]
   * @returns {boolean}
   */
  isMonsterDamageApplicable(who, monster, horizontalBias = true) {
    // L4585: `!monster.isGlider.Value && !(who.CurrentTool is Slingshot) && !monster.ignoreDamageLOS.Value`
    // — the Slingshot clause is dead (the tool is unported; nothing equips it).
    if (!monster.isGlider && !(who?.currentTool?.toolType === 'Slingshot') && !monster.ignoreDamageLOS) {
      const farmerTile = who.tilePoint; // L4587: `who.TilePoint`
      const monsterTile = monster.tilePoint; // L4588: `monster.TilePoint`
      // L4589: Manhattan distance > 1 — adjacent monsters are always hittable.
      if (Math.abs(farmerTile.x - monsterTile.x) + Math.abs(farmerTile.y - monsterTile.y) > 1) {
        let xDif = monsterTile.x - farmerTile.x; // L4591
        let yDif = monsterTile.y - farmerTile.y; // L4592
        let px = farmerTile.x; // L4593: `pointInQuestion` — the walked tile, x
        let py = farmerTile.y; // L4593: y
        while (xDif !== 0 || yDif !== 0) {
          // L4596-4618: the bias switch — x-biased steps x while |xDif| >= |yDif|, else y;
          // y-biased (the `horizontalBias: false` roll at L4649) inverts the comparison.
          if (horizontalBias) {
            if (Math.abs(xDif) >= Math.abs(yDif)) {
              px += Math.sign(xDif); // L4600-4601
              xDif -= Math.sign(xDif);
            } else {
              py += Math.sign(yDif); // L4605-4606
              yDif -= Math.sign(yDif);
            }
          } else if (Math.abs(yDif) >= Math.abs(xDif)) {
            py += Math.sign(yDif); // L4611-4612
            yDif -= Math.sign(yDif);
          } else {
            px += Math.sign(xDif); // L4616-4617
            xDif -= Math.sign(xDif);
          }
          // L4619: `(objects.TryGetValue(pointInQuestion, out var obj) && !obj.isPassable()) ||
          // BlocksDamageLOS(x, y)` — the object check follows the L630/L2232 convention (a missing
          // `isPassable` counts as blocking).
          const obj = this.objects.get(tileKey(px, py));
          if ((obj && (typeof obj.isPassable !== 'function' || !obj.isPassable())) || this.BlocksDamageLOS(px, py)) {
            return false; // L4621
          }
        }
      }
    }
    return true; // L4626
  }

  /**
   * `BlocksDamageLOS(int x, int y)` (L4629-4636, public virtual): a Buildings-layer tile with no
   * `Passable` property blocks damage line-of-sight. The override point exists for locations that
   * carve LOS through buildings; the base is the only implementation the demo has.
   *
   * @param {number} x @param {number} y
   * @returns {boolean}
   */
  BlocksDamageLOS(x, y) {
    // L4631: `hasTileAt(x, y, "Buildings") && doesTileHaveProperty(x, y, "Passable", "Buildings") == null`
    return this.hasTileAt(x, y, LAYER.BUILDINGS) && this.doesTileHaveProperty(x, y, 'Passable', LAYER.BUILDINGS) == null;
  }

  /**
   * `onMonsterKilled(Farmer who, Monster monster, Rectangle monsterBox, bool killedByBomb)`
   * (L4836-4892, private in the source): the kill tail — drops the loot, awards experience, removes
   * the corpse.
   *
   * Reductions (all documented at their sites): the quest / special-order / enchantment / ring /
   * stats arms (L4845-4877) are unported surfaces, and the temporary-sprite / rainbow-star arms
   * (L4887-4891) are unported paint.
   *
   * @param {Object|null} who
   * @param {Object} monster
   * @param {{ x: number, y: number, width: number, height: number }} monsterBox
   * @param {boolean} killedByBomb
   */
  onMonsterKilled(who, monster, monsterBox, killedByBomb) {
    // L4838-4844: `monster is GreenSlime slime` → `isHutchSlime = this is SlimeHutch`,
    // `isBabySlime = !slime.firstGeneration.Value`. SlimeHutch is unported (no slime hutch in the
    // demo), so the hutch flag is the source's default `false` and the slime duck check has no
    // remaining consumer here: the source's `isBabySlime` (L4839/L4843) feeds only the
    // `Game1.stats.monsterKilled` arm at L4862, unported with the rest of L4845-4877.
    const isHutchSlime = false; // L4842: `this is SlimeHutch` — unported type, always false here
    // L4845-4877: the quest / special-order / enchantment / ring / stats arms — unported.
    const center = rectCenter(monsterBox);
    this.monsterDrop(monster, center.x, center.y, who); // L4878
    // L4879-4882: `if (!isHutchSlime) who?.gainExperience(4, isFarm.Value ? Math.Max(1,
    // monster.ExperienceGained / 3) : monster.ExperienceGained)` — the C# integer division is
    // `Math.trunc`; `gainExperience` is the established optional-call seam (the experience surface
    // is unported, so the call is a no-op until a host installs it).
    if (!isHutchSlime) {
      who?.gainExperience?.(4, this.isFarm ? Math.max(1, Math.trunc(monster.ExperienceGained / 3)) : monster.ExperienceGained);
    }
    // L4883-4886: `ShouldMonsterBeRemoved()` → `characters.Remove(monster)` — the port's
    // `removeCharacter` is the removal seam (it also clears `currentLocation`, the equivalent of
    // the collection's `OnValueRemoved` hook).
    if (monster.ShouldMonsterBeRemoved()) {
      this.removeCharacter(monster);
    }
    // L4887-4891: `removeTemporarySpritesWithID` and the `(W)65` rainbow-star arm — unported paint.
    void killedByBomb; // L4836: the parameter reaches only the unported quest/enchantment arms
  }

  /**
   * `monsterDrop(Monster monster, int x, int y, Farmer who)` (L4463-4511, public virtual): builds
   * the monster's loot debris — every entry of `objectsToDrop` becomes a chunk burst (a `-`-prefixed
   * entry is a resource-type id, a plain entry an item id) — wrapped in the monster's
   * {@link Monster#ModifyMonsterLoot} hook.
   *
   * Reductions: the ring-526 arms (L4468-4478, L4497-4507), `Trinket.TrySpawnTrinket` (L4496) and
   * the `Book_Void` arm (L4512+) are unported. The source reads `who.StandingPixel` unguarded at
   * L4466, so the port does too — a null `who` throws here exactly as it would in the source.
   *
   * @param {Object} monster
   * @param {number} x the drop origin x, sim pixels (`monsterBox.Center.X`)
   * @param {number} y the drop origin y, sim pixels
   * @param {Object|null} who
   */
  monsterDrop(monster, x, y, who) {
    const objectsToDrop = monster.objectsToDrop; // L4465: `monster.objectsToDrop`
    const standing = who.standingPixel; // L4466: `Utility.PointToVector2(who.StandingPixel)` — unguarded in the source
    const playerPosition = { x: standing.x, y: standing.y };
    const extraDrops = monster.getExtraDropItems(); // L4467: the base's empty list (Monster.cs L331-334)
    // L4468-4478: the ring-526 extra-drop arm — unported (no rings).
    const debrisToAdd = []; // L4479
    // L4480-4491: the drop table loop — a `-`-prefixed entry parses to a negative index whose
    // absolute value is a resource type with 1-3 chunks (`Next(1, 4)` → `NextMin`); a plain entry
    // is an item id. Both shapes wrap in `ModifyMonsterLoot`.
    for (let j = 0; j < objectsToDrop.length; j++) {
      const objectToAdd = objectsToDrop[j];
      if (objectToAdd != null && objectToAdd.startsWith('-') && /^-?\d+$/.test(objectToAdd)) {
        // L4483-4485: `int.TryParse` on the `-`-prefixed string, then `Math.Abs(parsedIndex)` —
        // the regex stands in for the parse (the source's `TryParse` accepts the optional sign).
        const parsedIndex = parseInt(objectToAdd, 10);
        debrisToAdd.push(
          monster.ModifyMonsterLoot(
            Debris.fromResourceType(Math.abs(parsedIndex), this.game1Random.NextMin(1, 4), { x, y }, playerPosition, 1, this.game1Random), // L4485
          ),
        );
      } else {
        debrisToAdd.push(
          // L4489: `new Debris(objectToAdd, new Vector2(x, y), playerPosition)` — the three-arg
          // string ctor forwards to the four-arg one with `numberOfChunks = 1` (Debris.cs
          // L257-260), which is `fromItemId` with the source's literal 1.
          monster.ModifyMonsterLoot(Debris.fromItemId(objectToAdd, 1, { x, y }, playerPosition, 1, null, this.game1Random)), // L4489
        );
      }
    }
    // L4492-4495: the extra-drops loop — the base's list is empty for every demo monster, so the
    // loop runs zero times; the shape stays for overrides. The entries are `Item` objects
    // (Monster.cs L331 `List<Item>`), so the seam is the source's Item ctor (Debris.cs L358-364).
    for (let k = 0; k < extraDrops.length; k++) {
      debrisToAdd.push(monster.ModifyMonsterLoot(Debris.fromItem(extraDrops[k], { x, y }, playerPosition))); // L4494
    }
    // L4496: `Trinket.TrySpawnTrinket` — unported. L4497-4507: the second ring-526 arm — unported.
    for (const d of debrisToAdd) {
      this.debris.push(d); // L4508-4511: `foreach (Debris d in debrisToAdd) debris.Add(d)`
    }
    // L4512+: the `Book_Void` arm — unported (no stats surface).
  }

  /**
   * `removeDamageDebris(Monster monster)` (L4943-4946): clears the monster's stale damage numbers —
   * debris hovering over it, not yellow, older than 900 ms. Called before every new damage number
   * (L4748) so a hit replaces the old popup instead of stacking on it.
   *
   * @param {Object} monster
   */
  removeDamageDebris(monster) {
    // L4945: `debris.RemoveWhere((d) => d.toHover != null && d.toHover.Equals(monster) &&
    // !d.nonSpriteChunkColor.Equals(Color.Yellow) && d.timeSinceDoneBouncing > 900f)` — the
    // reference equality is `===` here (the port's characters are plain objects), and the yellow
    // test is the local `sameColor` (Debris.js keeps its own copy private).
    this.debris = this.debris.filter(
      (d) => !(d.toHover != null && d.toHover === monster && !sameColor(d.nonSpriteChunkColor, COLOR_YELLOW) && d.timeSinceDoneBouncing > 900),
    );
  }

  /**
   * `checkAction(Location tileLocation, Rectangle viewport, Farmer who)` (L7648-7955, virtual): the location's
   * own interaction handler — petting animals, building doors, sitting farmers, the skull shrine, resource
   * clumps, and the object pickup/crafting arms (L7650-7955). **Stub.** None of those systems is ported, so
   * the base answers `false` ("nothing here consumed the interaction") and `MineShaft`'s override (L3068-3139)
   * falls through to it exactly as the source's `base.checkAction` (MineShaft.cs L3138) does. The
   * `viewport` argument is dropped: the source reads it only in the festival arm (L7677), which is unported.
   *
   * @param {{ x: number, y: number }} _tileLocation
   * @param {object|null} [_who=null] the farmer — `who` in the source
   * @returns {boolean} `false`
   */
  checkAction(_tileLocation, _who = null) {
    return false; // L7648-7955: every arm unported; the base consumes nothing
  }

  /**
   * `CanRefillWateringCanOnTile(tileX, tileY)` (L2293-2314): may the can drink here? The source asks three
   * things in order and returns on the first hit:
   *
   *   1. the tile is water per `isWaterTile` (L2295),
   *   2. the Back-layer tile carries `Water` (L2299-2303),
   *   3. the tile has a `TerrainFeature` that answers `isWaterSource(t)`, e.g. the trough in the barn.
   *
   * Harvest Hollow has no water manager, so 1 is a hook that the demo map overrides and 3 always misses —
   * no terrain feature implements `isWaterSource` yet.
   *
   * @param {number} tx @param {number} ty @returns {boolean}
   */
  canRefillWateringCanOnTile(tx, ty) {
    if (this.isWaterTile(tx, ty)) return true; // L2295
    if (this.doesTileHaveProperty(tx, ty, 'Water', LAYER.BACK) != null) return true; // L2299-2303
    const feature = this.getTerrainFeatureAt(tx, ty); // L2305-2311
    return !!feature && typeof feature.isWaterSource === 'function' && feature.isWaterSource(null);
  }

  /**
   * `IsRainingHere()` (L1439-1442): `GetWeather().IsRaining`. There is no weather system in this project
   * yet, so the location answers for itself and `Game1.weather`'s stand-in lives in the host. This is the
   * gate on the two rules that make watering optional on a wet morning — `HoeDirt.dayUpdate` dries soil
   * only when it is *not* raining (HoeDirt.cs L934), and `GameLocation.makeHoeDirt` opens fresh soil
   * already wet (L13567).
   *
   * @returns {boolean}
   */
  isRainingHere() {
    return this.isRaining === true;
  }

  /**
   * `GameLocation.performToolAction(Tool, tileX, tileY)` (L16271-16307) — the location's own veto on a
   * swing. Four arms in source order, and one of them is ported:
   *
   *   1. **Melee weapons** (L16273-16282): `t is MeleeWeapon weapon`, then every animal whose bounding
   *      box intersects `weapon.mostRecentArea` takes `hitWithWeapon`. No animals and no melee weapon
   *      exist here — skipped.
   *   2. **Buildings** (L16283-16289): `building.occupiesTile(new Vector2(tileX, tileY))` →
   *      `building.performToolAction(t, tileX, tileY)`. The port has a `Building` module (the shipping
   *      bin phase) but the location carries no `buildings` collection and `Building` has no
   *      `performToolAction` — stub.
   *   3. **Resource clumps** (L16290-16297), backwards: a clump whose bounding box contains the aimed
   *      tile point takes `performToolAction(t, 1, clump.Tile)`; a truthy answer — the clump broke, and
   *      the port's {@link ResourceClump} answers `{ tile, drops }` from `destroy` instead of dropping
   *      debris (the pinned deviation) — removes the clump at its own index, hands the report to
   *      {@link GameLocation#onResourceClumpDestroyed}, and the method returns `true`. A surviving hit
   *      answers `false` and the loop moves on. The `damage` argument is `1` because the clump computes
   *      its own power from the tool tier (ResourceClump.cs L147) and reads nothing else from the
   *      argument.
   *   4. **Large terrain features** (L16298-16305): a one-tile `toolArea` rectangle intersected against
   *      each feature's box → `performToolAction(t, 1, tile)`. None exist — stub.
   *
   * Returning `true` is how the source signals "the swing landed on something of mine", which is what
   * stops `Pickaxe.doFunction` (L94-97) from spending the same swing on an object behind the clump.
   *
   * The containment test deserves a note: the source builds the point as `(tileX * 64, tileY * 64)`
   * (L16292) and `ResourceClump.getBoundingBox()` scales by the same literal 64, so the two scales
   * cancel and the test reduces to `occupiesTile(tileX, tileY)` at any `tileSize` — the demo's 16px
   * world hits clumps identically to a 64px map. The point is therefore built with the 64 the box
   * uses, **not** with `this.tileSize`; mixing the two would miss every clump in the demo.
   *
   * @param {Object} tool the swinging tool
   * @param {number} tileX @param {number} tileY the aimed tile
   * @returns {boolean} `true` when a clump took the swing and broke
   */
  performToolAction(tool, tileX, tileY) {
    // L16273-16282: the melee-weapon arm — skipped, no animals and no melee weapon.
    // L16283-16289: the buildings arm — skipped, no `buildings` collection and no
    // `Building.performToolAction` in this port.
    for (let i = this.resourceClumps.length - 1; i >= 0; i--) {
      // L16290-16297: backwards, because the broken clump is removed at its own index.
      const clump = this.resourceClumps[i];
      if (clump == null) continue; // L16292: `resourceClumps[i] != null`
      const box = clump.getBoundingBox();
      // L16292: `getBoundingBox().Contains(tileX * 64, tileY * 64)` — the point shares the box's
      // 64 scale (docblock above), so this is the source's test and it is equivalent to the clump's
      // own `occupiesTile(tileX, tileY)` at any tile size.
      if (!rectContains(box, tileX * SOURCE_TILE_SIZE, tileY * SOURCE_TILE_SIZE)) continue;
      // L16292: `performToolAction(t, 1, resourceClumps[i].Tile)` — the clump's own anchor tile.
      // A truthy answer is the port's `destroy` report (`{ tile, drops }`), not the source's
      // `true`: the debris the source would have scattered is handed to the host instead.
      const broken = clump.performToolAction(tool, 1, clump.tile);
      if (broken) {
        this.resourceClumps.splice(i, 1); // L16294: `resourceClumps.RemoveAt(i)`
        this.onResourceClumpRemoved(clump); // L896: the collection's `OnValueRemoved` fires on RemoveAt
        this.onResourceClumpDestroyed(clump, broken); // port hook — the source's debris, reported
        return true; // L16295
      }
    }
    // L16298-16305: the large-terrain-feature arm — skipped, none exist.
    return false; // L16306
  }

  // -------------------------------------------------------------------------
  // Collections
  // -------------------------------------------------------------------------

  /**
   * Adds an NPC/character to the location. `characters` is an array here rather than a `NetCollection`
   * (L247); the source itself removes entries while iterating backwards, so mutation during
   * {@link GameLocation#updateCharacters} is expected.
   * @template {Object} T @param {T} character @returns {T}
   */
  addCharacter(character) {
    if (character && !this.characters.includes(character)) {
      if ('currentLocation' in character) character.currentLocation = this;
      this.characters.push(character);
    }
    return character;
  }

  /**
   * Removes a character by reference, like the source's `characters.Remove(monster)` (L4885); every
   * removal there fires the collection's `OnValueRemoved` hook, which runs `npc.Removed()` (L878-881).
   * This port clears the character's `currentLocation` as the equivalent the demo's characters need.
   * @param {Object} character @returns {boolean} true when it was in the location
   */
  removeCharacter(character) {
    const at = this.characters.indexOf(character);
    if (at === -1) return false;
    this.characters.splice(at, 1);
    if (character && 'currentLocation' in character && character.currentLocation === this) {
      character.currentLocation = null;
    }
    return true;
  }

  /**
   * `objects.TryGetValue(tile, out var value)` (L2654).
   * @param {number} tx @param {number} ty @returns {CollidableEntity|null}
   */
  getObjectAt(tx, ty) {
    return this.objects.get(tileKey(tx, ty)) ?? null;
  }

  /**
   * `objects[tile] = value` — the source's `objects.Add(tile, o)` (L4937, inside `tryPlaceObject`
   * L4932-4941). Uses the entity's own tile when the coordinates are omitted.
   * @param {CollidableEntity & { tx?: number, ty?: number }} object
   * @param {number} [tx] @param {number} [ty]
   */
  placeObject(object, tx = object.tx, ty = object.ty) {
    this.objects.set(tileKey(tx, ty), object);
    return object;
  }

  /**
   * Removes whatever is at a tile — the source's `objects.Remove(tileVector)` (L1643) on the
   * tile-keyed dictionary.
   * @param {number} tx @param {number} ty @returns {CollidableEntity|null} the object that was there
   */
  removeObjectAt(tx, ty) {
    const key = tileKey(tx, ty);
    const previous = this.objects.get(key) ?? null;
    this.objects.delete(key);
    return previous;
  }

  /**
   * `buildings.Add(building)` (L1572, L16761, L16938) plus the building's parent-location assignment.
   * The source's own add sites (`AddDefaultBuilding` L1558-1573, the construction path L16761) append to
   * the list and let the caller wire the rest; this port appends and assigns `building.location` the same
   * way {@link GameLocation#onResourceClumpAdded} (L1280-1284) assigns a clump's location, so a building
   * that reads `location.tileSize` during construction (ShippingBin.cs L44) still finds it. Idempotent on
   * the same building, matching the source's `foreach`-then-`Add` guard at L1560-1566.
   * @param {Object} building a `Building`
   * @returns {Object} the building
   */
  placeBuilding(building) {
    if (!building) return building;
    if (!this.buildings.includes(building)) this.buildings.push(building); // L1572
    if ('location' in building) building.location = this; // Building.cs L356-358, the port's `GetParentLocation()`
    return building;
  }

  /** `terrainFeatures.TryGetValue(tile, out var value)` (L2681, L2687). @param {number} tx @param {number} ty */
  getTerrainFeatureAt(tx, ty) {
    return this.terrainFeatures.get(tileKey(tx, ty)) ?? null;
  }

  /**
   * Puts a terrain feature on a tile. In the source the dictionary itself is what notices the add and
   * calls `OnTerrainFeatureAdded(feature, location)` (L1297-1318), which assigns `feature.Location` and
   * `feature.Tile` (L1314-1315) and runs `feature.OnAddedToLocation` (L1316). Same here, so a caller only
   * has to name the tile: a feature that owns a `tile` accessor (HoeDirt) keeps its crop's mirror current
   * through it, and a plain record just gets the fields set.
   *
   * @param {CollidableEntity & { tx?: number, ty?: number }} feature
   * @param {number} [tx] defaults to wherever the feature already thinks it is
   * @param {number} [ty]
   * @returns {Object} the feature
   */
  setTerrainFeature(feature, tx = feature?.tile?.x ?? feature?.tx, ty = feature?.tile?.y ?? feature?.ty) {
    if (!feature) return feature;
    const tile = { x: tx | 0, y: ty | 0 };
    this.terrainFeatures.set(tileKey(tile.x, tile.y), feature);
    if (typeof feature.onAddedToLocation === 'function') {
      feature.onAddedToLocation(this, tile); // L1316
    } else {
      if ('tile' in feature) feature.tile = tile;
      if ('location' in feature) feature.location = this;
      feature.tx = tile.x;
      feature.ty = tile.y;
    }
    this.onTerrainFeatureAdded(feature);
    return feature;
  }

  /**
   * Removes the feature at a tile — the source's `terrainFeatures.Remove(tileVector)` (L1659, and
   * L4163 in the tick loop); the dictionary's `OnValueRemoved` hook fires `OnTerrainFeatureRemoved`
   * (L886-889).
   * @param {number} tx @param {number} ty @returns {CollidableEntity|null} the feature that was there
   */
  removeTerrainFeature(tx, ty) {
    const key = tileKey(tx, ty);
    const previous = this.terrainFeatures.get(key) ?? null;
    this.terrainFeatures.delete(key);
    if (previous) this.onTerrainFeatureRemoved(previous);
    return previous;
  }

  /** `OnTerrainFeatureAdded` (L1297) minus the multiplayer subscription bookkeeping. */
  onTerrainFeatureAdded(_feature) {}

  /** `OnTerrainFeatureRemoved` (L1323), same reduction. */
  onTerrainFeatureRemoved(_feature) {}

  /**
   * `OnResourceClumpAdded` (L1280-1284): assigns the clump's `Location` and calls
   * `OnAddedToLocation(this, clump.Tile)` — a `TerrainFeature` hook this port's clumps do not carry,
   * so only the assignment remains. The source fires it from the collection's `OnValueAdded`
   * subscription (L895); the port calls it from {@link GameLocation#placeResourceClump} instead, the
   * same way `setTerrainFeature` (L579-593) mirrors `OnTerrainFeatureAdded` (L1297-1318).
   * @param {Object} clump a `ResourceClump`
   */
  onResourceClumpAdded(clump) {
    if (clump) clump.location = this; // L1282
    // L1283: `resourceClump.OnAddedToLocation(this, resourceClump.Tile)` — no such hook here, stripped.
  }

  /**
   * `OnResourceClumpRemoved` (L1289-1292): clears the clump's `Location`. Fired from the collection's
   * `OnValueRemoved` subscription (L896) in the source, so every removal path here calls it too —
   * including the break loop in {@link GameLocation#performToolAction} (L16294).
   * @param {Object} clump a `ResourceClump`
   */
  onResourceClumpRemoved(clump) {
    if (clump) clump.location = null; // L1291
  }

  /**
   * **Port hook, no source counterpart** — the debris substitution made necessary by the unported
   * debris system. In the source, `ResourceClump.destroy` scatters its loot into the world
   * (`Game1.createRadialDebris` / `createMultipleItemDebris`, ResourceClump.cs L243, L299-398) and
   * the player picks the debris up by walking over it; the location's break loop
   * (L16290-16297) never sees the loot. This port's `destroy` *reports* instead of scattering —
   * `{ tile, drops }` — so the loop hands the report here, and a location that wants the loot
   * overrides it (the demo grants it through `player.addItemToInventoryBool` plus a toast). The
   * default does nothing, so an uninterested location simply loses the clump's drops, exactly as
   * debris the player never walks over would be lost.
   * @param {Object} clump the clump that broke
   * @param {{ tile: { x: number, y: number },
   *   drops: Array<{ itemId: string, count: number, chance?: number }> }} answer the `destroy` report
   */
  onResourceClumpDestroyed(_clump, _answer) {}

  /**
   * Adds a resource clump to {@link GameLocation#resourceClumps} and runs
   * {@link GameLocation#onResourceClumpAdded}, so the clump knows where it lives — the source's
   * `resourceClumps.Add(clump)` (L2271) fires `OnValueAdded += OnResourceClumpAdded` (L895) to do
   * the same. `setTerrainFeature` takes the same shape for terrain features.
   * @param {Object} clump a `ResourceClump`
   * @returns {Object} the clump
   */
  placeResourceClump(clump) {
    if (!clump) return clump;
    this.resourceClumps.push(clump);
    this.onResourceClumpAdded(clump); // L895: `OnValueAdded += OnResourceClumpAdded`
    return clump;
  }

  /**
   * Removes a resource clump by reference and runs {@link GameLocation#onResourceClumpRemoved}. The
   * source removes by index in its break loop — `resourceClumps.RemoveAt(i)` (L16294) — and every
   * removal fires `OnValueRemoved += OnResourceClumpRemoved` (L896).
   * @param {Object} clump a `ResourceClump`
   * @returns {boolean} true when it was in the collection
   */
  removeResourceClump(clump) {
    const at = this.resourceClumps.indexOf(clump);
    if (at === -1) return false;
    this.resourceClumps.splice(at, 1);
    this.onResourceClumpRemoved(clump); // L896: `OnValueRemoved += OnResourceClumpRemoved`
    return true;
  }

  // -------------------------------------------------------------------------
  // Collision core
  // -------------------------------------------------------------------------

  /**
   * `_TestCornersWorld` (L2368-2387): hand a callback the four corners of a box in PIXEL space, first
   * come first served, and stop at the first `true`. Note the order this really tests — top-right,
   * bottom-right, top-left, bottom-left — and that the caller at L2557 passes `(Bottom, Top, Left,
   * Right)`, i.e. swaps the first two arguments, because the four corners are the same set either way.
   *
   * @param {number} top @param {number} bottom @param {number} left @param {number} right
   * @param {(x: number, y: number) => boolean} action
   * @returns {boolean} true when any corner's `action` returned true
   */
  _testCornersWorld(top, bottom, left, right, action) {
    if (action(right, top)) return true;
    if (action(right, bottom)) return true;
    if (action(left, top)) return true;
    if (action(left, bottom)) return true;
    return false;
  }

  /**
   * `_TestCornersTiles` (L2389-2420): the same idea in TILE space, with two extra behaviours that are
   * the whole reason collision feels smooth instead of sticky:
   *
   *   1. A corner is skipped when it is still on the same tile as the character's *current* box, so a
   *      character standing still inside a tile never re-tests tiles it already occupies — that is what
   *      lets a box sit inside a passable-but-empty tile and still step sideways.
   *   2. `_visitedCollisionTiles` dedupes: a 12x8 box inside one tile calls `action` once, not four.
   *
   * The test order is fixed and observable: top-right, top-left, bottom-left, bottom-right, then the
   * top/bottom mid-edges — and only when `biggerThanTile`, i.e. when the box is wider than one tile
   * (L2522), because only then can it straddle a tile it touches no corner of.
   *
   * Passing `null` for all six current-corner arguments (the source does exactly this at L2679) turns
   * the skipping off, which is what the side-effect pass over `terrainFeatures` wants.
   *
   * @param {{ x: number, y: number }} topRight @param {{ x: number, y: number }} topLeft
   * @param {{ x: number, y: number }} bottomRight @param {{ x: number, y: number }} bottomLeft
   * @param {{ x: number, y: number }} topMid @param {{ x: number, y: number }} bottomMid
   * @param {{ x: number, y: number }|null} currentTopRight @param {{ x: number, y: number }|null} currentTopLeft
   * @param {{ x: number, y: number }|null} currentBottomRight @param {{ x: number, y: number }|null} currentBottomLeft
   * @param {{ x: number, y: number }|null} currentTopMid @param {{ x: number, y: number }|null} currentBottomMid
   * @param {boolean} biggerThanTile
   * @param {(tile: { x: number, y: number }) => boolean} action
   * @returns {boolean} true when any visited tile's `action` returned true
   */
  _testCornersTiles(
    topRight,
    topLeft,
    bottomRight,
    bottomLeft,
    topMid,
    bottomMid,
    currentTopRight,
    currentTopLeft,
    currentBottomRight,
    currentBottomLeft,
    currentTopMid,
    currentBottomMid,
    biggerThanTile,
    action,
  ) {
    this._visitedCollisionTiles.clear();
    if (!sameTile(currentTopRight, topRight) && this._visit(topRight) && action(topRight)) return true;
    if (!sameTile(currentTopLeft, topLeft) && this._visit(topLeft) && action(topLeft)) return true;
    if (!sameTile(currentBottomLeft, bottomLeft) && this._visit(bottomLeft) && action(bottomLeft)) return true;
    if (!sameTile(currentBottomRight, bottomRight) && this._visit(bottomRight) && action(bottomRight)) return true;
    if (biggerThanTile) {
      if (!sameTile(currentTopMid, topMid) && this._visit(topMid) && action(topMid)) return true;
      if (!sameTile(currentBottomMid, bottomMid) && this._visit(bottomMid) && action(bottomMid)) return true;
    }
    return false;
  }

  /** Records a tile in the visit set; false when it was already visited (`HashSet.Add` semantics). */
  _visit(tile) {
    const key = tileKey(tile.x, tile.y);
    if (this._visitedCollisionTiles.has(key)) return false;
    this._visitedCollisionTiles.add(key);
    return true;
  }

  /**
   * Duck-typed `character is Farmer` (L2526). Importing `Farmer.js` here would invert the dependency
   * (the farmer asks the location questions, not the other way round), so the marker is the behaviour
   * only a farmer has: polled input.
   * @param {Object|null} character
   */
  static isFarmerCharacter(character) {
    return !!character && (character.isFarmer === true || typeof character.pollInput === 'function');
  }

  /**
   * The corner set `isCollidingPosition` derives from a box (L2518-2524), in tile coordinates.
   * Exported through the instance so subclasses can reuse it for their own probes.
   * @param {{ x: number, y: number, width: number, height: number }} box
   */
  tileCornersOf(box) {
    const size = this.tileSize;
    const right = rightOf(box);
    const bottom = bottomOf(box);
    const center = centerXOf(box);
    return {
      topRight: tilePoint(divTile(right, size), divTile(box.y, size)),
      topLeft: tilePoint(divTile(box.x, size), divTile(box.y, size)),
      bottomRight: tilePoint(divTile(right, size), divTile(bottom, size)),
      bottomLeft: tilePoint(divTile(box.x, size), divTile(bottom, size)),
      // L2522 tests the width only. A tall, narrow box does not get mid-edge probes, which is why a
      // farmer can stand with its head in the tile above without that tile ever being asked.
      biggerThanTile: box.width > size,
      bottomMid: tilePoint(divTile(center, size), divTile(bottom, size)),
      topMid: tilePoint(divTile(center, size), divTile(box.y, size)),
    };
  }

  /**
   * The same six corners for the character's *current* box, which is where the "don't re-test the tiles
   * I am already standing in" trick comes from (L2546-2554). Note the `- 1` on the right and bottom
   * edges here but not on the next-position corners above: the current box is measured inclusively, so
   * a box ending exactly on a tile boundary counts as still being in the tile to its left.
   * @param {Object|null} who @param {Object|null} bounds `who.getBoundingBox()`
   */
  currentTileCornersOf(who, bounds) {
    if (!who || !bounds) {
      return {
        currentTopRight: null,
        currentTopLeft: null,
        currentBottomRight: null,
        currentBottomLeft: null,
        currentTopMid: null,
        currentBottomMid: null,
      };
    }
    const size = this.tileSize;
    const right = rightOf(bounds) - 1;
    const bottom = bottomOf(bounds) - 1;
    const center = centerXOf(bounds);
    const top = bounds.y;
    return {
      currentTopRight: tilePoint(divTile(right, size), divTile(top, size)),
      currentTopLeft: tilePoint(divTile(bounds.x, size), divTile(top, size)),
      currentBottomRight: tilePoint(divTile(right, size), divTile(bottom, size)),
      currentBottomLeft: tilePoint(divTile(bounds.x, size), divTile(bottom, size)),
      currentBottomMid: tilePoint(divTile(center, size), divTile(bottom, size)),
      currentTopMid: tilePoint(divTile(center, size), divTile(top, size)),
    };
  }

  /**
   * The convenience overload `isCollidingPosition(Rectangle, Rectangle viewport, Character character)`
   * (L2358-2361): same signature, same defaulting. `viewport` is gone because the full overload never
   * reads it — the source threads it through its body untouched, using it only for drawing (L15813-15815,
   * L16050), which porting Rule 6 keeps in the shell's renderer.
   *
   * @param {{ x: number, y: number, width: number, height: number }} position the box to test
   * @param {Object|null} [character] who is asking; `null` means "a projectile or an abstract box"
   * @param {Object} [options] see {@link GameLocation#checkCollision}
   * @returns {boolean} true when the box may not be there
   */
  isCollidingPosition(position, character = null, options = {}) {
    return this.checkCollision(position, { ...options, character });
  }

  /**
   * `isCollidingPosition(position, viewport, isFarmer, damagesFarmer, glider, character, pathfinding,
   * projectile, ignoreCharacterRequirement, skipCollisionEffects)` (L2494-2897), reduced to the geometry.
   *
   * Reads like the source because it is the source, in order:
   *   - L2501 `updateMap()`.
   *   - L2502-2513 out of bounds is **not** a collision. This surprises everyone: a box off the map is
   *     legal, because borders are made of impassable tiles, and the caller that cares about leaving
   *     the map checks that separately.
   *   - L2514-2517 a `null` character **is** a collision unless the caller opts out. Collision is
   *     conservative: if we cannot ask anyone who is standing there, assume it blocks.
   *   - L2563-2648 animals, buildings, resource clumps, furniture, large terrain features: replaced by
   *     {@link GameLocation#testEntityCollisions}, called at the same point in the sequence.
   *   - L2652-2690 `objects`, then `terrainFeatures` twice (once for the bump sound/side effects, once
   *     for blocking).
   *   - L2696-2726 the `characters` bump check: {@link GameLocation#testCharacterCollisions}.
   *   - L2727-2854 the two map layers, which is where "solid tile" actually lives.
   *   - L2855-2873 NPC door logic, then `return false`. The raft tail at L2876-2895 is unreachable
   *     without water, which is why it is not here (see the module header).
   *
   * @param {{ x: number, y: number, width: number, height: number }} position
   * @param {Object} [options]
   * @param {Object|null} [options.character] the `character` argument
   * @param {boolean} [options.isFarmer] `isFarmer`; derived from `character` when omitted (L2528-2539)
   * @param {number} [options.damagesFarmer] L2494; only gates the NPC-vs-farmers check, which is not ported
   * @param {boolean} [options.glider] L2494; a gliding character skips every entity and tile check
   * @param {boolean} [options.pathfinding] L2494; path probes do not trigger collision side effects
   * @param {boolean} [options.projectile] L2494; projectiles ignore `ProjectilePassable` tiles
   * @param {boolean} [options.ignoreCharacterRequirement] L2494; allow `character == null`
   * @param {boolean} [options.skipCollisionEffects] L2494; do not bump, do not sound
   * @param {PassableTiles|null} [options.passableTiles] the farmer's `TemporaryPassableTiles` (L2532)
   * @returns {boolean}
   */
  checkCollision(position, options = {}) {
    const character = options.character ?? null;
    const isFarmer = options.isFarmer ?? GameLocation.isFarmerCharacter(character);
    const glider = options.glider === true;
    const pathfinding = options.pathfinding === true;
    const projectile = options.projectile === true;
    const ignoreCharacterRequirement = options.ignoreCharacterRequirement === true;
    const skipCollisionEffects = options.skipCollisionEffects === true;
    /** @type {PassableTiles|null} */
    const passableTiles = options.passableTiles ?? null;

    this.updateMap(); // L2501

    // L2502-2513. The festival branch that can turn this into `true` is event code, so out of bounds is
    // simply "not colliding".
    if (this.isOutOfBounds(position)) return false;

    // L2514-2517.
    if (!character && !ignoreCharacterRequirement) return true;

    if (!this.map) return false; // L2540-ish: every property lookup below needs `map.RequireLayer`.

    const {
      topRight,
      topLeft,
      bottomRight,
      bottomLeft,
      biggerThanTile,
      bottomMid,
      topMid,
    } = this.tileCornersOf(position); // L2518-2524

    // L2526-2554: only a farmer contributes "corners I am already standing on".
    const bounds = isFarmer ? (character.getBoundingBox?.() ?? null) : null;
    const {
      currentTopRight,
      currentTopLeft,
      currentBottomRight,
      currentBottomLeft,
      currentTopMid,
      currentBottomMid,
    } = this.currentTileCornersOf(isFarmer ? character : null, bounds);

    // The bridge shortcut (L2555-2562) is a whole 8-tile branch for a plank bridge; no bridges yet.

    // L2563-2648: animals, buildings, resource clumps, furniture, large terrain features — all skipped
    // while gliding, all still skipped until those entity types exist.
    if (!glider && this.testEntityCollisions(position, { character, bounds, isFarmer, pathfinding })) {
      return true;
    }

    if (!glider) {
      // L2652: with no cutscene running this guard is true for everyone, farmers included.
      const mayCheckObjects =
        !this.eventUp || (!!character && !isFarmer && (!pathfinding || character.willDestroyObjectsUnderfoot === true));

      if (
        mayCheckObjects &&
        this._testCornersTiles(
          topRight,
          topLeft,
          bottomRight,
          bottomLeft,
          topMid,
          bottomMid,
          currentTopRight,
          currentTopLeft,
          currentBottomRight,
          currentBottomLeft,
          currentTopMid,
          currentBottomMid,
          biggerThanTile,
          (tile) => this._testObjectAt(tile, position, { character, passableTiles }),
        )
      ) {
        return true;
      }

      // L2679-2686: a second pass over `terrainFeatures` that never blocks. It fires
      // `doCollisionAction` — the bump noise, the shake of a struck bush — with the character's own
      // speed as the impact strength, and it deliberately passes `null` current-corners so the bump
      // still happens when the character has not changed tile. Side effects only, so it ignores
      // pathfinding probes and `skipCollisionEffects` (both checked inside the callback in the source).
      this._testCornersTiles(
        topRight,
        topLeft,
        bottomRight,
        bottomLeft,
        topMid,
        bottomMid,
        null,
        null,
        null,
        null,
        null,
        null,
        biggerThanTile,
        (tile) => {
          const feature = this.getTerrainFeatureAt(tile.x, tile.y);
          if (feature?.doCollisionAction && !pathfinding && character && !skipCollisionEffects) {
            const box = feature.getBoundingBox?.() ?? null;
            if (box && rectIntersects(box, position)) {
              const power = (character.speed ?? 0) + (character.addedSpeed ?? 0);
              feature.doCollisionAction(position, power, tile, character);
            }
          }
          return false;
        },
      );

      // L2687-2690: now the same tiles decide whether the feature actually stops you.
      if (
        this._testCornersTiles(
          topRight,
          topLeft,
          bottomRight,
          bottomLeft,
          topMid,
          bottomMid,
          currentTopRight,
          currentTopLeft,
          currentBottomRight,
          currentBottomLeft,
          currentTopMid,
          currentBottomMid,
          biggerThanTile,
          (tile) => {
            const feature = this.getTerrainFeatureAt(tile.x, tile.y);
            if (!feature) return false;
            const box = feature.getBoundingBox?.() ?? null;
            if (!box || !rectIntersects(box, position)) return false;
            return feature.isPassable ? feature.isPassable(character) !== true : true;
          },
        )
      ) {
        return true;
      }
    }

    // `character.hasSpecialCollisionRules()` (L2692-2695) belongs to monster AI; not ported.

    // L2696-2726: the `characters` collection. Kept as a hook so the order in this method stays the
    // order in the source.
    if (
      !pathfinding &&
      this.testCharacterCollisions(position, {
        character,
        bounds,
        isFarmer,
        glider,
        skipCollisionEffects,
      })
    ) {
      return true;
    }

    // L2729-2736 is the event's own `checkForCollision`, and L2737-2760 is NPC-only (other farmers in
    // a multiplayer session, then the farm's `NPCBarrier` tiles). Gliders fall out here: L2761-2764.
    if (!isFarmer && glider && !projectile) return false;

    const backLayer = LAYER.BACK;

    // L2766-2777 `TemporaryBarrier`: event-scripted walls, and — once water exists — not while rafting.
    if (
      this._testCornersTiles(
        topRight,
        topLeft,
        bottomRight,
        bottomLeft,
        topMid,
        bottomMid,
        currentTopRight,
        currentTopLeft,
        currentBottomRight,
        currentBottomLeft,
        currentTopMid,
        currentBottomMid,
        biggerThanTile,
        (tile) => {
          const t = this.getTile(backLayer, tile.x, tile.y);
          return !!t && (hasKey(t.properties, 'TemporaryBarrier') || hasKey(t.indexProperties, 'TemporaryBarrier'));
        },
      )
    ) {
      return true;
    }

    // L2778-2803, the Back layer, and the quirk everyone trips over: on THIS layer a `Passable` key
    // means the tile BLOCKS. It is an "impassable marker" under a misleading name — that is how the
    // shipped maps mark water and cliffs — and `isTilePassable` (L2902-2905) agrees.
    if (
      this._testCornersTiles(
        topRight,
        topLeft,
        bottomRight,
        bottomLeft,
        topMid,
        bottomMid,
        currentTopRight,
        currentTopLeft,
        currentBottomRight,
        currentBottomLeft,
        currentTopMid,
        currentBottomMid,
        biggerThanTile,
        (tile) => {
          const t = this.getTile(backLayer, tile.x, tile.y);
          if (!t) return false;
          const marked =
            hasKey(t.indexProperties, 'Passable') || hasKey(t.properties, 'Passable');
          if (!marked) return false;
          if (passableTiles?.contains?.(tile.x, tile.y)) return false; // L2792
          return true;
        },
      )
    ) {
      return true;
    }

    // L2804-2854, the Buildings layer, where the same keys mean the opposite: a tile there blocks
    // *unless* it is tagged `Shadow` (a cast shadow is not furniture) or `Passable`.
    if ((!character || character.shouldCollideWithBuildingLayer?.(this) !== false) &&
      this._testCornersTiles(
        topRight,
        topLeft,
        bottomRight,
        bottomLeft,
        topMid,
        bottomMid,
        currentTopRight,
        currentTopLeft,
        currentBottomRight,
        currentBottomLeft,
        currentTopMid,
        currentBottomMid,
        biggerThanTile,
        (tile) => {
          const t = this.getTile(LAYER.BUILDINGS, tile.x, tile.y);
          if (!t) return false;
          const blocking =
            !hasKey(t.indexProperties, 'Shadow') &&
            !hasKey(t.indexProperties, 'Passable') &&
            !hasKey(t.properties, 'Passable') &&
            (!projectile ||
              (!hasKey(t.indexProperties, 'ProjectilePassable') && !hasKey(t.properties, 'ProjectilePassable')));
          if (!blocking) return false;
          if (isFarmer) return passableTiles ? passableTiles.contains?.(tile.x, tile.y) !== true : true; // L2829-2849
          // L2833-2840: NPCs have their own escape hatches.
          if (hasKey(t.indexProperties, 'NPCPassable') || hasKey(t.properties, 'NPCPassable')) return false;
          if (character?.canPassThroughActionTiles?.() === true && hasKey(t.properties, 'Action')) return false;
          return passableTiles ? passableTiles.contains?.(tile.x, tile.y) !== true : true;
        },
      )
    ) {
      return true;
    }

    // L2855-2873 opens doors for NPC pathfinding, then falls through to `return false` at L2873. The
    // raft check at L2876-2895 is only reachable for a farmer standing on `waterTiles`, so it is out of
    // scope with water itself.
    return false;
  }

  /**
   * The `objects` corner callback (L2654-2674). An object blocks when it is impassable, its bounding box
   * really does overlap the box being tested, and the character does not know better.
   * @param {{ x: number, y: number }} tile @param {Object} position
   * @param {{ character: Object|null, passableTiles: PassableTiles|null }} context
   */
  _testObjectAt(tile, position, { character, passableTiles }) {
    const value = this.getObjectAt(tile.x, tile.y);
    if (!value) return false;
    if (value.isPassable?.() === true) return false; // L2656
    const box = value.getBoundingBox?.() ?? null;
    if (!box || !rectIntersects(box, position)) return false;
    if (character && character.collideWith && character.collideWith(value) === false) return false; // L2661
    // L2663-2665: a farm animal is allowed to walk over its own produce. No animals yet; the hook stays
    // in place so the check reads like the source when they arrive.
    if (character?.isFarmAnimal === true && value.isAnimalProduct?.() === true) return false;
    if (passableTiles?.intersects?.(box)) return false; // L2667
    return true;
  }

  /**
   * The entity layer of the collision core (L2563-2648), walked in the source's order between the corner
   * maths and the map layers. Every entity here blocks only when the character was NOT already
   * overlapping it last frame (`currentBounds`), which is what stops a player from being trapped inside a
   * growing bush or a building that moved onto them. Returning `true` means "blocked".
   *
   * The source's arms, in order:
   *   1. **Farm animals** (L2565-2579) — no farm animals are ported, so the loop never runs. Cited stub.
   *   2. **Buildings** (L2580-2615) — a building blocks unless the character is already inside it. The
   *      source then splits on `FarmAnimal` / `JunimoHarvester` / `NPC` for door and home checks; none of
   *      those types exist here, so the `!(character is NPC)` arm is the only live one and it answers
   *      `true` (blocked) — the same answer a non-NPC character gets in the source.
   *   3. **Resource clumps** (L2616-2626) — a clump blocks on a bounding-box intersection, with the same
   *      "not already overlapping" escape.
   *   4. **Furniture** (L2627-2636) and **large terrain features** (L2637-2648) — neither is ported.
   *
   * @param {{ x: number, y: number, width: number, height: number }} position the box being tested
   * @param {Object} context
   * @param {Object|null} context.character who is asking
   * @param {{ x: number, y: number, width: number, height: number }|null} context.bounds the character's
   *   own box from last frame (`currentBounds`), or `null` for a non-farmer probe
   * @param {boolean} context.isFarmer @param {boolean} context.pathfinding
   * @returns {boolean} true when blocked
   */
  testEntityCollisions(position, { character = null, bounds = null, isFarmer = false, pathfinding = false } = {}) {
    void isFarmer;
    void pathfinding;

    // L2565-2579: the farm-animals loop. No farm animals are ported, so `animals` is empty and the loop
    // body never runs. Cited stub, kept so the order matches the source.

    // L2580-2615: the buildings loop. A building blocks when its box intersects the probe and the
    // character was not already inside it; the source's FarmAnimal / JunimoHarvester / NPC door-and-home
    // arms have no ported counterparts, so a non-NPC character is blocked outright (L2590-2593).
    if (this.buildings.length > 0) {
      for (const building of this.buildings) {
        if (!building.intersects?.(position) || (bounds && building.intersects?.(bounds))) continue; // L2584
        if (character?.isFarmAnimal !== true && character?.isJunimoHarvester !== true) {
          // L2588-2593: not a farm animal, not a Junimo — and no NPC is ported, so this is the
          // `!(character is NPC)` arm: blocked.
          return true; // L2592
        }
        // L2594-2613: the NPC door / farm-animal home checks — no NPCs or farm animals are ported, so
        // these branches are unreachable here. Cited stub.
      }
    }

    // L2616-2626: the resource-clumps loop. A clump blocks on a bounding-box intersection, with the same
    // "not already overlapping" escape as the buildings above.
    if (this.resourceClumps.length > 0) {
      for (const clump of this.resourceClumps) {
        const box = clump.getBoundingBox?.() ?? null;
        if (!box) continue;
        if (rectIntersects(box, position) && (!bounds || !rectIntersects(box, bounds))) {
          return true; // L2623
        }
      }
    }

    // L2627-2636: furniture — none ported. L2637-2648: large terrain features — none ported. Cited stubs.

    return false;
  }

  /**
   * Hook for the `characters` loop (L2696-2726). The source walks `characters` backwards, expands a
   * lying-down NPC's box by a tile, lets `behaviorOnFarmerPushing` fire, and blocks a farmer only when
   * the other character is neither invisible nor `farmerPassesThrough` nor already intersecting the
   * farmer's own box. Characters are ported, farm NPCs are not, so the default is `false`.
   * @param {Object} _position @param {Object} _context
   * @returns {boolean}
   */
  testCharacterCollisions(_position, _context) {
    return false;
  }

  // -------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------

  /**
   * Engine system entry point: one step of the whole scene. The source splits this across
   * `UpdateWhenCurrentLocation` (L4051) and `updateCharacters` (L4326); the cascade order below is the
   * one that file uses for the systems that exist here.
   *
   * `engine` is handed to the entities. The source passes the location instead
   * (`character.update(time, this)`, L4335); Harvest Hollow's `Character.update` takes the engine
   * because that is where the polled input lives — so monsters (the nominal
   * `isMonster === true` tag) get the location, exactly as the source does, and the
   * engine-context seam is a Farmer-input detail only.
   *
   * @param {number} deltaTime seconds
   * @param {import('../../engine/GameEngine.js').GameEngine|null} [engine]
   */
  update(deltaTime, engine = null) {
    this.updateMap(); // L4053
    this.updateCharacters(deltaTime, engine);
    this.updateObjects(deltaTime, engine);
    this.updateTerrainFeatures(deltaTime, engine);
    this.updateDebris(deltaTime); // L4153: `debris.RemoveWhere((Debris d) => d.updateChunks(time, this))`
    this.updateResourceClumps(deltaTime); // L4167-4170
  }

  /**
   * `updateCharacters(GameTime)` (L4326-4350). Iterates backwards because the loop body may remove the
   * element it is on (L4336-4339), and it updates in reverse for the same reason — order within a frame
   * does not matter, safety does.
   * @param {number} deltaTime @param {Object|null} engine
   */
  updateCharacters(deltaTime, engine = null) {
    for (let i = this.characters.length - 1; i >= 0; i--) {
      const character = this.characters[i];
      if (!character) continue;
      if ('currentLocation' in character) character.currentLocation = this; // L4334
      // L4335: `character.update(time, this)` — the source passes the LOCATION. The engine
      // context is a Farmer-input seam only (the Farmer reads `context.input`), so monsters —
      // the nominal `isMonster === true` tag — get `this` (Monster.update reads
      // `location.farmers` to resolve the player), and everything else keeps the engine seam.
      character.update?.(deltaTime, character.isMonster === true ? this : (engine ?? this));
      // L4336: the index may have moved under us if a nested removal happened.
      if (i >= this.characters.length) continue;
    }
  }

  /**
   * Objects have no per-frame logic in the source (they are updated by the tools that touch them), so
   * this only exists for subclasses whose props animate.
   * @param {number} deltaTime @param {Object|null} engine
   */
  updateObjects(deltaTime, engine = null) { // audit-ignore-citation: no source counterpart (objects have no per-frame logic, see above)
    for (const object of this.objects.values()) {
      object.update?.(deltaTime, this, engine);
    }
  }

  /**
   * The `_activeTerrainFeatures` loop (L4158-4165): features that tick (grass spreading, a crop
   * advancing) are asked to `tickUpdate`, and a `true` answer means it is gone, which is exactly how
   * `terrainFeatures.Remove(feature.Tile)` reads in the source.
   * @param {number} deltaTime @param {Object|null} engine
   */
  updateTerrainFeatures(deltaTime, engine = null) {
    for (const [key, feature] of this.terrainFeatures) {
      if (feature.tickUpdate?.(deltaTime, this, engine) === true) {
        this.terrainFeatures.delete(key);
        this.onTerrainFeatureRemoved(feature);
      }
    }
  }

  /**
   * The `resourceClumps` tick loop (L4167-4170): a plain `foreach` asking each clump to
   * `tickUpdate(time)` — unlike the terrain-feature loop above it (L4158-4165), nothing is ever
   * removed here, because `ResourceClump.tickUpdate` always answers `false` (ResourceClump.cs
   * L514), so the "wants ticking" flag it clears is pure state.
   *
   * The unit conversion is the port's own: the source hands the loop a `GameTime`, and the clump's
   * shake timer counts **milliseconds** (ResourceClump.cs L506-508 subtracts
   * `time.ElapsedGameTime.Milliseconds`), while the engine hands `update` **seconds**. The delta is
   * multiplied by 1000 here so the timers stay in the milliseconds the source writes.
   *
   * @param {number} deltaTime seconds
   */
  updateResourceClumps(deltaTime) {
    for (const clump of this.resourceClumps) {
      clump.tickUpdate?.(deltaTime * 1000); // L4169: `resourceClump.tickUpdate(time)` — ms, not s
    }
  }

  /**
   * The night between two days: `GameLocation.DayUpdate(int dayOfMonth)` (L5043-5167). This is the entry
   * point everything else hangs off — whatever owns the clock calls it once per in-game day, and it hands
   * the night to the features that have rules about nights.
   *
   * What the source does that this port does not: the jukebox track, critters, `JunimoHarvester`
   * removal, `FarmAnimal.dayUpdate`, essential-item `Debris` rescue, `updateMap`, `temporarySprites`,
   * `largeTerrainFeatures`, `Object.DayUpdate`, stump respawn, weed/forage spawning and the `Farm` and
   * `FarmHouse` overrides. None of those systems exist here yet, so this is the terrain-feature loop
   * (L5076-5089) and the `objects` loop shape, which is where `HoeDirt` lives.
   *
   * L5076 snapshots `terrainFeatures.Pairs.ToArray()` *before* iterating, and it matters: a `dayUpdate`
   * can destroy a crop and a `tickUpdate` can remove the dirt, so iterating the live map would skip the
   * entry after a removal. The snapshot is taken for the same reason.
   *
   * @param {number} [_dayOfMonth] `Game1.dayOfMonth`, which the source only passes to `respawnObjects`
   *   and the farm's own overrides. Read by `FarmWorld.dayUpdate` in the demo.
   * @returns {void}
   */
  dayUpdate(_dayOfMonth = 0) {
    const features = [...this.terrainFeatures.entries()]; // L5076
    for (const [key, feature] of features) {
      const tile = feature.tile ?? { x: feature.tx, y: feature.ty };
      // L5081-5084 drops a feature that has fallen off the map instead of updating it. There is no map
      // to be off of here until one is set, and `isTileOnMap` says "no" for a mapless location, so the
      // guard is what keeps that from emptying the dictionary of a location that never had a map.
      if (this.map && !this.isTileOnMap(tile.x, tile.y)) {
        this.terrainFeatures.delete(key);
        this.onTerrainFeatureRemoved(feature);
        continue;
      }
      feature.dayUpdate?.(); // L5087
    }
    // L5090-5097 is `HoeDirt.updateNeighbors`, the sprite-joining cache. The dirt draws one square, so
    // there is nothing to join.
    for (const object of this.objects.values()) {
      object.dayUpdate?.(this);
    }
  }

  /**
   * `GameLocation.seasonUpdate(bool onLoad)` (L16311-16380): the season turned over, so ask every feature
   * whether it still belongs here. L16314 is `terrainFeatures.RemoveWhere(kv => kv.Value.seasonUpdate(...))`,
   * and `HoeDirt.seasonUpdate` answers true never — it just consumes its fertilizer (L948).
   *
   * The spawned-object sweep (L16323-16341), monster dialogue, `waterColor` and the spring weed load are
   * not ported with them.
   *
   * @param {boolean} [onLoad] true when restoring a save rather than turning the calendar over.
   * @returns {void}
   */
  seasonUpdate(onLoad = false) {
    for (const [key, feature] of [...this.terrainFeatures]) {
      if (feature.seasonUpdate?.(onLoad) === true) {
        this.terrainFeatures.delete(key);
        this.onTerrainFeatureRemoved(feature);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Small queries used by callers that want to ask nicely
  // -------------------------------------------------------------------------

  /**
   * `GameLocation.GetSeason()` (L1392-1395): this location's season, unless it overrides the season or
   * sits inside a location that does. `Crop.IsInSeason` and `HoeDirt.plant` match a crop's `Seasons`
   * list against the answer, and `HoeDirt.dayUpdate` compares it to `'winter'`.
   * @returns {string} one of {@link SEASON}
   */
  getSeason() {
    return this.seasonOverride ?? this.parentLocation?.getSeason?.() ?? this.season;
  }

  /** `GameLocation.SeedsIgnoreSeasonsHere()` (L658-661) — the greenhouse rule, and nothing else. */
  seedsIgnoreSeasonsHere() {
    return this.isGreenhouse;
  }

  /**
   * `GameLocation.isWaterTile(int, int)` (L13228-13235): whether a tile is *water* in the farming sense,
   * which is what `HoeDirt.paddyWaterCheck` (L897) scans a 7x7 patch for. The source asks the map's
   * `Water` property and its `isWaterTile` tile index; this project has no tile properties on its
   * generated farm, so the base says no and a location that has water overrides it — as `FarmWorld` does.
   * @param {number} _tx @param {number} _ty @returns {boolean}
   */
  isWaterTile(_tx, _ty) {
    return false;
  }

  /**
   * The location's own randomness, standing in for `Game1.random` (L932 is the one call the farming port
   * makes through it). Assign a seeded generator to make a day reproducible; every rule that rolls uses
   * this instead of `Math.random` directly so that is still possible later.
   * @returns {number} 0..1
   */
  random() {
    return Math.random();
  }

  /** @returns {string} `GameLocation.toString()` (L17315-ish), shortened. */
  toString() {
    return `[GameLocation ${this.name || this.mapPath || 'unnamed'} ${this.map?.layerWidth ?? 0}x${
      this.map?.layerHeight ?? 0
    }]`;
  }
}

export default GameLocation;
