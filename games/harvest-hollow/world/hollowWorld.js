/**
 * hollowWorld.js — Milestone 8's unified overworld and interiors: the ONE continuous 120 x 96
 * `Overworld` location (built from the three legacy zone layouts by origin translation, plus the
 * NW -> SE highway, trails, ponds, landmarks, Mine Entrance Arch and SE Crash Site) and the twelve
 * warp-connected interiors — every building with a door is enterable: Farmhouse, Forge,
 * Apothecary, Diner, Watchtower, Clinic, Church, Colony House, Greenhouse, the two log cabins
 * (CabinOne, CabinTwo) and the Old Mill.
 *
 * Host-side module (the audit treats `src/games/` as host-side) and deliberately Node-safe: nothing
 * at module level touches the DOM, and the terrain bake ({@link HollowLocation#bakeTerrain}) is
 * guarded on `document` — the same contract `ruleset/stubMap.js` keeps, which is what lets
 * `tests/verify-hollow-world.mjs` and `verify-milestone8.mjs` build the whole world headless.
 *
 * The shapes mirror the farm exactly, so the ported collision code reads them the way it reads
 * everything else:
 *
 *   - {@link HollowProp} is {@link FarmProp}'s sibling — `kind`/`tx`/`ty`/`variant`/`solid`,
 *     `isPassable()` (StardewValley.Object.cs L2656), a tile-sized `getBoundingBox()` (L2660) and a
 *     `sortDepth` getter for the renderer's depth sort. Props live in `GameLocation.objects`
 *     (`placeObject`, GameLocation.js L2021), which is what `isCollidingPosition` queries at
 *     L2652-2674.
 *   - {@link HollowMap} is {@link FarmMap}'s sibling — `layerWidth`/`layerHeight`/`tileSize` feed
 *     `displayWidth`/`displayHeight` (GameLocation.js L449-460), which is where `isOutOfBounds` and
 *     the camera clamp get the map size. `getTile` answers the one question the collision code asks:
 *     WALL and WATER are impassable — on the Back layer the mere *presence* of a `Passable` key
 *     blocks, its value is never read (L2778-2803) — and everything else walks. The two are
 *     deliberately *different tiles*: `WALL_TILE` carries the `Passable` marker and no `Water` key,
 *     `WATER_TILE` carries both, so a wall never becomes a watering-can refill source
 *     ({@link GameLocation#canRefillWateringCanOnTile} L2299-2303 reads the property directly).
 *     Out of bounds gets the impassable tile on purpose — `isCollidingPosition` does NOT stop a
 *     character leaving the map (L2502-2513 returns false), so the overworld frames itself with a
 *     solid ring of WALL tiles around the whole 120x96 boundary.
 *   - {@link HollowLocation} is a `GameLocation` with a `Uint8Array` tile grid, an interactable
 *     table (doors, beacons, the fallen tree, interior props) and a step-on warp table. It inherits
 *     `update` (L2752), so the engine's rebound farm tick drives the farmer here exactly like the
 *     farm and the mine.
 *
 * The coordinate vocabulary lives in `js/world/overworld.js`: `OVERWORLD_KEY`, the origin constants
 * (`OVERWORLD_ORIGINS`), `OVERWORLD_LANDMARKS`, the static/beacon light coordinates, the Loop Warp
 * table and `isHighwayExitTile`. The shell re-exports the names the rest of the shell/tests speak
 * (`HOLLOW_STATIC_LIGHTS`, `HOLLOW_BEACON_LIGHTS`, `PORCH_LANDING`, `HOLLOW_LOOP_LANDING`, ...).
 *
 * The warp vocabulary: a warp is a tile the farmer steps onto (or interacts with from beside).
 * `buildHollowWorld()` returns the registered locations plus the landing constants the shell
 * needs — {@link OVERWORLD_START} (the fresh-run spawn at the SE Crash Site, beside the Fallen
 * Tree), {@link OVERWORLD_LOOP_LANDING} (the Loop Warp's NW highway entrance arrival),
 * {@link OVERWORLD_PORCH_LANDING} (every sleep/pass-out wake), and the twelve interiors' exit
 * landings. Milestone 5/8 derive the topology from the beacons bag: `buildHollowWorld({
 * highwayOpen, woodsLit })` clears the SE roadblock and lifts the Deep Woods glade fog;
 * {@link applyBeaconRelight} and {@link applyHighwayState} apply the same changes in place the
 * moment a relight (or a reset / load) lands.
 *
 * Persistence note: the Farm world, the Mine, the unified overworld's dynamic terrain features
 * (`locations.Overworld.terrainFeatures`, v6), its breakable tree/rock scenery
 * (`locations.Overworld.scenery`, Q-166 / v8 - only the non-default state, reconciled against
 * the builder's `sceneryBaseline` by `HollowLocation#applySceneryChanges`) and the placed lights
 * are restored from a save (serializer.js); the overworld's static layout is deterministic and
 * rebuilt at boot, and a v5 save's legacy zone coordinates are migrated onto the overworld by
 * origin offsets (`js/world/overworldMigration.js`).
 */
import { GameLocation, LAYER } from '../../../js/locations/GameLocation.js';
import { FACING } from '../../../js/characters/Character.js';
import { makeRandom } from '../../../engine/math.js';
import {
  SIM_TILE, ART_TILE, TILE_TYPE, COLORS, WATER_TILE, WALL_TILE, DIGGABLE_TILE,
} from '../constants.js';
import {
  OVERWORLD_KEY, OVERWORLD_WIDTH, OVERWORLD_HEIGHT, OVERWORLD_ORIGINS, OVERWORLD_LANDMARKS,
  OVERWORLD_START, OVERWORLD_PORCH_LANDING, OVERWORLD_LOOP_WARP, OVERWORLD_LOOP_LANDING,
  OVERWORLD_STATIC_LIGHTS, OVERWORLD_BEACON_LIGHTS, OVERWORLD_HIGHWAY_EXIT,
  OVERWORLD_MOON_BLOOM_FORAGE_SPOTS, OVERWORLD_GHOST_CAP_FORAGE_SPOTS, OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS,
  isHighwayExitTile, overworldRegionAt, gladeBorderTiles, legacyToOverworldTile,
} from '../../../js/world/overworld.js';
// Milestone 9: the five carved signposts at the valley's forks (tile + direction line, one table).
import { SIGNPOSTS } from '../../../js/world/hollowMap.js';
import { DEBRIS_RESOURCE } from '../../../js/debris/Debris.js';
// Stage C (Q-167): the Stage B/C sprite layout + nearest-neighbour frame blitter, used by the
// overworld ground bake. Both are Node-safe; without a DOM (or with no atlas bundle) the bake
// falls back to the procedural fills cell by cell.
import { spriteFrame } from '../ruleset/spriteLayout.js';
import { drawSpriteFrame } from '../render/spriteArt.js';
// Q-170: the exterior facade painter — per-style roofs, facades, doors, signs and windows baked
// into the Overworld terrain canvas (pure fillRect, Node-safe, no atlas required).
import { hasBuildingStyle, paintBuildingExterior } from '../render/buildingArt.js';

/** Hit points a scenery tree prop needs before it falls (mature `Tree.STARTING_HEALTH`, Tree.js L81). */
export const TREE_PROP_HEALTH = 10;
/** Health a felled prop tree's stump keeps before its last swing removes it (Tree.js L1496). */
export const TREE_PROP_STUMP_HEALTH = 5;
/** Hit points a scenery rock prop needs before the pickaxe breaks it (the stone-tier table row). */
export const ROCK_PROP_HEALTH = 4;
/** The `breakStone` table id a rock prop breaks as (plain stone 1-3 + an 8% coal side-roll). */
export const ROCK_PROP_STONE_ID = '846';

/**
 * @typedef {Object} HollowPropSpec
 * @property {string} kind        painter dispatch key ('tree', 'rock', 'beacon', 'bed', …)
 * @property {number} tx @property {number} ty
 * @property {number} [variant]   0..2, picks colours so a grove is not a clone army
 * @property {boolean} [solid]    true blocks the tile through `objects` collision (L2652-2674)
 * @property {boolean} [lit]      Milestone 5: beacon props carry their flame state — the painter
 *   reads it, `applyBeaconRelight` flips it in place, nothing serializes it
 * @property {boolean} [locked]   fog-bound scenery (the Fallen Tree, the Crash Site firebreak while
 *   the highway is closed): solid, painted, but no axe swing moves it
 * @property {number} [health]    rock only: pre-damaged `minutesUntilReady` (tests)
 * @property {number} [w=1]       Q-168 footprint width in tiles (multi-tile furniture: bed 2, table 2, ...)
 * @property {number} [h=1]       Q-168 footprint height in tiles
 * @property {boolean} [decal]    Q-168 floor decal (rug): non-colliding and depth-sorted below every
 *   actor/object so the farmer walks over it
 * @property {boolean} [fallen]   Q-175 Crash Site Fallen Tree: a locked tree prop whose painter
 *   draws the horizontal uprooted `foliage/fallenTree` cell instead of an upright tree
 */

/**
 * A hollow-zone prop: the {@link FarmProp} shape, re-declared so the zone module imports nothing
 * from the farm. It is an entry in `GameLocation.objects`, which is what the ported collision code
 * queries: `isPassable()` decides whether it blocks at all, and `getBoundingBox()` says how much of
 * its tile it actually occupies. The box is the tile, which is what the demo's placeholder art
 * draws (same convention as the farm's rocks and bushes).
 *
 * Scenery trees and rocks also carry the two tool seams the ported tools already duck-type (Q-166):
 *   - a tree answers `Axe`'s object arm (Axe.js L86-95): non-null `type` other than `'Crafting'`,
 *     and `performToolAction(tool)` takes the mature-tree damage table (Tree.js L1177-1185) until
 *     the tree falls into a 5-health stump, then the stump's last hit returns true so Axe removes it;
 *   - a rock answers `Pickaxe`'s stone arm (Pickaxe.js L131-179): `isBreakableStone()`,
 *     `minutesUntilReady`, `itemId` (a `breakStone` row) and `performRemoveAction()`.
 * Both shed debris through the location's `spawnChunksDebris` / `spawnResourceDebris` /
 * `spawnObjectDebris` seams; the shell wires `createDebrisItem` + `onDebrisCollected` on every
 * hollow location so the chunks are collectible.
 */
class HollowProp {
  /** @param {HollowPropSpec} spec */
  constructor(spec) {
    this.kind = spec.kind;
    this.tx = spec.tx;
    this.ty = spec.ty;
    this.variant = spec.variant ?? 0;
    this.solid = spec.solid === true;
    this.lit = spec.lit === true; // Milestone 5: beacon flame state, read by the painter
    /** @type {HollowLocation|null} set by {@link HollowLocation#addProp}; the debris/remove target. */
    this.location = null;
    /** Fog-bound scenery: solid and painted like its breakable kin, but no tool touches it. */
    this.locked = spec.locked === true;
    // Q-168: multi-tile footprints (the Farmhouse's 2x2 bed/table, 2x1 counter/window, 3x2 rug).
    this.w = Math.max(1, Math.trunc(spec.w ?? 1));
    this.h = Math.max(1, Math.trunc(spec.h ?? 1));
    /** A floor decal (rug): non-colliding and depth-sorted under every actor/object. */
    this.decal = spec.decal === true;
    /** Q-175: the Crash Site's Fallen Tree (locked tree drawn as an uprooted horizontal trunk). */
    this.fallen = spec.fallen === true;
    this.shakeTimer = 0; // ms, ticked down by update(); the painter reads it as a hit wobble
    if (this.kind === 'tree') {
      this.type = 'Tree'; // Axe's object arm gate: non-null and not 'Crafting'
      this.maxHealth = TREE_PROP_HEALTH;
      this.health = TREE_PROP_HEALTH;
      this.stump = false;
      this.felled = false; // one-shot: the shell's paintSwing reports the fall on the next read
    } else if (this.kind === 'rock') {
      this.name = 'Stone'; // NOT 'Boulder': the pickaxe's boulder arm must not catch a plain rock
      this.category = -999; // the breakable-stone category (Object.cs L6113-6120)
      this.itemId = ROCK_PROP_STONE_ID;
      this.qualifiedItemId = `(O)${ROCK_PROP_STONE_ID}`;
      this.minutesUntilReady = typeof spec.health === 'number' ? spec.health : ROCK_PROP_HEALTH;
    }
  }

  /** `StardewValley.Object.isPassable()` (L2656): scenery blocks, flowers and rope do not. */
  isPassable() {
    return this.solid !== true;
  }

  /** `Object.IsBreakableStone()` duck-type (Pickaxe.js L235): every scenery rock is a stone. */
  isBreakableStone() {
    return this.kind === 'rock';
  }

  /** `Object.performRemoveAction()` duck-type (Pickaxe.js L274, Axe.js L93): scenery has no inventory. */
  performRemoveAction() {}

  /**
   * `Axe`'s object arm (Axe.js L86-95 -> `Object.performToolAction`). A breakable scenery tree takes
   * the mature-tree axe damage table (Tree.js L1177-1185) and a 1-2 chip chunk burst per swing; the
   * hit that empties its health fells it into a 5-health stump and scatters its timber; the stump's
   * last hit returns true so Axe's arm removes the prop. Any other tool, and every locked tree,
   * leaves it untouched.
   * @param {object} tool the swinging tool (`toolType`, `upgradeLevel`, `lastUser`)
   * @returns {boolean} true when the prop must come off the map
   */
  performToolAction(tool) {
    if (this.kind !== 'tree' || this.locked) return false;
    if (tool?.toolType !== 'Axe') return false;
    const level = tool.upgradeLevel ?? 0; // Axe.cs L79 bumps it by additionalPower for the swing
    const damage =
      level === 0 ? 1 : level === 1 ? 1.25 : level === 2 ? 1.67 : level === 3 ? 2.5 : level === 4 ? 5 : level + 1;
    this.health -= damage;
    this.shakeTimer = 200;
    const who = tool.lastUser ?? null; // Tool.doFunction records the farmer (Tool.js L275)
    const loc = this.location;
    // Tree.js L1124: the cosmetic wood-chip burst, Next(1, 3) chips. Deterministic per tile here.
    loc?.spawnChunksDebris?.(12, this.tx, this.ty, 1 + ((this.tx * 7 + this.ty * 13) & 1), who);
    const pineBonus = this.variant === 2 ? 1 : 0; // Tree.extraWoodCalculator L431-434: pines carry +1
    if (this.health > 0) return false;
    if (!this.stump) {
      // First fall: the tree becomes a 5-health stump and scatters its timber (Tree.js L1495-1496,
      // L526-539). The wood + sap debris chunks steer and collect on their own.
      this.stump = true;
      this.health = TREE_PROP_STUMP_HEALTH;
      this.felled = true;
      loc?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, this.tx, this.ty, who, 12 + pineBonus);
      loc?.spawnObjectDebris?.('(O)92', this.tx, this.ty, who, 5);
      return false; // the stump stays until its own health is chopped away
    }
    // Stump chop (Tree.js L1518-1577): the stump's timber, then the prop leaves the map.
    loc?.spawnResourceDebris?.(DEBRIS_RESOURCE.WOOD, this.tx, this.ty, who, 5 + pineBonus);
    loc?.spawnObjectDebris?.('(O)92', this.tx, this.ty, who, 2);
    return true;
  }

  /** Tick hook: `GameLocation.updateObjects` calls `object.update(deltaTime)` on every entry. */
  update(deltaTime) {
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - deltaTime * 1000);
  }

  /** `StardewValley.Object.GetBoundingBox()` (L2660), in sim pixels (the full Q-168 footprint). */
  getBoundingBox() {
    return { x: this.tx * SIM_TILE, y: this.ty * SIM_TILE, width: this.w * SIM_TILE, height: this.h * SIM_TILE };
  }

  /**
   * Depth for the renderer's object pass: a prop sorts from just above its base, like the farm's.
   * Q-168: a floor decal (rug) sorts far below every actor/object so the farmer always walks over it.
   */
  get sortDepth() {
    if (this.decal === true) return -1e6 + this.ty * SIM_TILE;
    return (this.ty + this.h - 1) * SIM_TILE + SIM_TILE * 0.8;
  }
}

/**
 * The `LocationMap` view of a {@link HollowLocation}: layer size plus the tile question. Keeping it
 * separate is what lets `GameLocation` stay independent of how the zones store ground.
 */
class HollowMap {
  /** @param {HollowLocation} world */
  constructor(world) {
    this.world = world;
  }

  get layerWidth() {
    return this.world.width;
  }

  get layerHeight() {
    return this.world.height;
  }

  get tileSize() {
    return SIM_TILE;
  }

  /**
   * `map.RequireLayer(layer).Tiles[x, y]`. Only the wall ring, the water and the space outside the
   * map are impassable; the Buildings layer answers `null` everywhere — a Buildings tile that exists
   * and does not say `Passable` would block (L2827), which is exactly what the layer means in
   * Stardew, and the zones bake their walls into the Back grid instead.
   *
   * The two solid answers are deliberately distinct tiles: WALL gets {@link WALL_TILE} (blocking
   * marker, no `Water` key — {@link GameLocation#canRefillWateringCanOnTile} L2299-2303 reads the
   * property off whatever this answers, so a wall must not be a refill source), WATER and the space
   * outside the map keep {@link WATER_TILE}.
   *
   * `Diggable` is the hoe's gate (`Hoe.DoFunction`, Hoe.cs L86-89): only the Homestead's tilled
   * field carries it, so the zones stay terrain-editors' proof and not a second farm.
   *
   * @param {string} layer @param {number} tx @param {number} ty
   */
  getTile(layer, tx, ty) {
    if (layer !== LAYER.BACK) return null;
    // Out of bounds gets the same tile as water on purpose: `isCollidingPosition` does NOT stop a
    // character leaving the map (`GameLocation.cs` L2502-2513 returns false), so borders have to be
    // made of impassable tiles, which is how the real farm maps are built.
    if (!this.world.inBounds(tx, ty)) return WATER_TILE;
    switch (this.world.tiles[this.world.index(tx, ty)]) {
      case TILE_TYPE.WATER:
        return WATER_TILE;
      case TILE_TYPE.WALL:
        return WALL_TILE;
      case TILE_TYPE.SOIL:
        return DIGGABLE_TILE; // the tilled field takes a hoe
      default:
        return null; // grass, path, floor and door walk; nothing else is farmable
    }
  }
}

/**
 * A hollow-zone location: tile grid + props + interactables + step-on warps, on the ported
 * `GameLocation` collision and tick core.
 */
class HollowLocation extends GameLocation {
  /**
   * @param {Object} options
   * @param {string} options.key      registry key ('Homestead', 'Farmhouse', …)
   * @param {string} options.name     display name
   * @param {number} options.width @param {number} options.height in tiles
   * @param {boolean} [options.isOutdoors] true for the zones, false for the interiors
   * @param {number} [options.fill]   base TILE_TYPE every cell starts as
   * @param {number} [options.seed]   scenery scatter seed — deterministic rebuild at boot
   * @param {boolean} [options.curfewLocked=false] Milestone 2: `WARP_LOCATION` refuses entry from
   *   18:00 to dawn — the six town interiors (Forge, Apothecary, Diner, Watchtower, Clinic, Church)
   *   set it; the farmhouse, the Colony House, the Greenhouse, the log cabins and the Old Mill stay
   *   open, and the outdoor zones are never locked.
   * @param {Array<{x:number,y:number,w:number,h:number}>} [options.litWindows=[]] Milestone 2:
   *   decorative window rectangles the shell paints amber behind the darkness (tile units)
   */
  constructor({ key, name, width, height, isOutdoors = true, fill = TILE_TYPE.GRASS, seed = 0x4c0000, curfewLocked = false, litWindows = [] }) {
    super(`Maps\\${key}`, name);

    // Phase 11.0: the sim runs at the source's 64 px/tile (`Game1.cs` L97); the renderer scales the
    // view down by `VIEW_SCALE`. Nothing here knows about paint size.
    this.tileSize = SIM_TILE;
    this.key = key;
    this.width = width;
    this.height = height;
    this.pixelWidth = width * SIM_TILE;
    this.pixelHeight = height * SIM_TILE;
    this.seed = seed;
    this.isOutdoors = isOutdoors;

    /** Milestone 2: the curfew door lock — see {@link #curfewLocked} above. @type {boolean} */
    this.curfewLocked = curfewLocked;

    /** Milestone 2: lit-window rects for the night renderer — see {@link #litWindows} above. @type {Array} */
    this.litWindows = litWindows;

    /** @type {Uint8Array} TILE_TYPE per cell */
    this.tiles = new Uint8Array(this.width * this.height).fill(fill);

    /**
     * `GameLocation.map` (L239), adapted to this grid. `displayWidth`/`displayHeight` on the base
     * class read through it, which is where `isOutOfBounds` gets the map size (L2486) and where the
     * camera clamp gets the bounds (game.js `camera.bounds`).
     */
    this.map = new HollowMap(this);

    /**
     * Interactables, keyed `tx,ty`: `{ kind, message, … }`. The shell's `tryInteract` reads this
     * table after its reachability gate — doors warp, beacons and props toast one line each.
     * @type {Map<string, Object>}
     */
    this.interactables = new Map();

    /**
     * Step-on warps, keyed `tx,ty`: `{ key, x, y, facing, fade? }`. Stepping onto the tile runs one
     * atomic `WARP_LOCATION` (commands.js `warpFarmer`, Game1.cs L9694-9756); `fade: true` marks the
     * highway loop, which the shell wraps in its fade-out schedule.
     * @type {Map<string, Object>}
     */
    this.warps = new Map();

    /**
     * Building exteriors registered through {@link HollowLocation#building}: `{ x0, y0, x1, y1,
     * doorX, doorY }`. The milestone-2 renderer reads it to paint exteriors; the topology suite reads
     * it to pin footprint purity — no path may run through a footprint and bisect the building.
     * @type {Array<{ x0: number, y0: number, x1: number, y1: number, doorX: number, doorY: number }>}
     */
    this.footprints = [];

    /**
     * `GameLocation.farmers` (L1519: a `FarmerCollection`), degenerated for the demo the same way
     * FarmWorld does it (FarmWorld.js L243) and the mine factories do it (`wireDebrisSeams`,
     * ruleset/index.js L73): the location keeps every character in `characters` and has exactly one
     * farmer, so the collection aliases that list. M4: the night raid's Wisp-Lure lunge and the
     * Hollowed's safe-zone standoff read `Monster.findPlayer()`, which answers off
     * `currentLocation.farmers` (Monster.js L353-367) — the base `[]` left every surface monster
     * player-blind. Safe to alias because nothing reassigns `characters` (the FarmWorld note);
     * every consumer filters the alias's monster/NPC leaks with the farmer duck type
     * (`Monster.findPlayer` L358, `Debris.findBestPlayer` L549).
     * @type {Array<object>}
     */
    this.farmers = this.characters;

    /**
     * Q-166 (save v8): breakable scenery props the PLAYER removed this session, keyed `tx,ty`, as
     * `{ kind, tx, ty, variant, solid }` (the baseline spec needed to re-add one when a later load
     * reverts the removal). The fog-bound Fallen Tree and closed firebreak are never tracked - the
     * highway state, not the player, owns them.
     * @type {Map<string, { kind: string, tx: number, ty: number, variant: number, solid: boolean }>}
     */
    this.removedScenery = new Map();
    /**
     * Q-168: footprint index for multi-tile props — tile key -> the solid HollowProp covering that
     * tile. The objects map still holds the prop once, under its anchor; this lets collision and
     * the save-arrival walkability check cover the whole 2x2/2x1 footprint.
     * @type {Map<string, HollowProp>}
     */
    this.footprintObjects = new Map();
    /**
     * Q-166 (save v8): the pristine tree/rock layout the overworld builder planted, set once at
     * the end of `buildOverworld`. {@link HollowLocation#applySceneryChanges} reconciles a loaded
     * save against this baseline: reset to pristine, then lay the save's damage/removal over it.
     * @type {Array<{ kind: string, tx: number, ty: number, variant: number, solid: boolean, locked: boolean }>}
     */
    this.sceneryBaseline = [];
    /** Guard so the load-time reconciliation's own removals are not re-tracked as player edits. */
    this._applyingScenery = false;
    /**
     * Q-167 (Stage C): the sprite-atlas bundle the terrain bake draws its ground tiles from. Stored
     * on the location so the arg-less `bakeTerrain()` rebakes (highway / beacon flips) keep the
     * painted ground; null (Node, tests, a failed load) leaves the procedural fills in charge.
     * @type {Record<string, HTMLImageElement | null> | null}
     */
    this._atlases = null;
    /**
     * Q-167: the water tiles the last bake drew from sprites — `{ x, y, frame, offset }` in art px
     * (`frame` is the baked base/shoreline cell redrawn under each ripple overlay, `offset` the
     * per-tile animation phase 0..3). Empty without atlases or water.
     * @type {Array<{ x: number, y: number, frame: object, offset: number }>}
     */
    this._waterTiles = [];
    /** The last animation tick `updateWaterAnimation` painted (null after a bake). */
    this._waterAnimTick = null;
  }

  /** @param {number} tx @param {number} ty @returns {number} grid index */
  index(tx, ty) {
    return ty * this.width + tx;
  }

  /** @param {number} tx @param {number} ty @returns {boolean} */
  inBounds(tx, ty) {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  /**
   * Q-167: the building footprint containing a tile (the `building()` registrar's rect), or null.
   * Used by the terrain bake to tell a building's roof row / facade walls from the perimeter ring.
   * @param {number} tx @param {number} ty
   * @returns {{ x0: number, y0: number, x1: number, y1: number, doorX: number, doorY: number } | null}
   */
  footprintAt(tx, ty) {
    for (const fp of this.footprints) {
      if (tx >= fp.x0 && tx <= fp.x1 && ty >= fp.y0 && ty <= fp.y1) return fp;
    }
    return null;
  }

  /**
   * Q-168: is a tile inside the map, walkable ground and free of solid props? The serializer's
   * load-time arrival guard reads this when an interior layout shrank (Farmhouse 14x10 -> 11x8):
   * an old save standing on a tile that is now a wall / out of bounds lands on `entryTile` instead.
   * @param {number} tx @param {number} ty @returns {boolean}
   */
  isWalkableTile(tx, ty) {
    if (!this.inBounds(tx, ty)) return false;
    const type = this.tiles[this.index(tx, ty)];
    if (type === TILE_TYPE.WATER || type === TILE_TYPE.WALL) return false;
    const obj = this.getObjectAt(tx, ty);
    if (obj != null && obj.isPassable?.() !== true) return false;
    const footprint = this.footprintObjects?.get(`${tx},${ty}`) ?? null;
    if (footprint != null && footprint.isPassable?.() !== true) return false;
    return true;
  }

  /** @param {number} tx @param {number} ty @returns {number} the TILE_TYPE at the cell */
  tileAt(tx, ty) {
    return this.inBounds(tx, ty) ? this.tiles[this.index(tx, ty)] : TILE_TYPE.WALL;
  }

  /**
   * @param {number} type TILE_TYPE @param {number} tx @param {number} ty
   * @returns {HollowLocation} this, for chaining
   */
  setTile(type, tx, ty) {
    if (this.inBounds(tx, ty)) this.tiles[this.index(tx, ty)] = type;
    return this;
  }

  /**
   * Fills an inclusive rectangle.
   * @param {number} type @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
   * @returns {HollowLocation} this
   */
  fillRect(type, x0, y0, x1, y1) {
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) this.setTile(type, tx, ty);
    }
    return this;
  }

  /**
   * The solid ring: every perimeter tile becomes WALL (impassable through {@link HollowMap}), then
   * each opening is carved back to DOOR (walkable — the warp trigger lives in {@link #addWarp}).
   * This is the zone's whole boundary rule: `isCollidingPosition` treats out-of-bounds as legal
   * (L2502-2513), so the border has to be made of impassable tiles, the way the shipped maps do it.
   * @param {Array<[number, number]>} [openings] DOOR tiles carved into the ring
   * @returns {HollowLocation} this
   */
  wallRing(openings = []) {
    for (let tx = 0; tx < this.width; tx++) {
      this.setTile(TILE_TYPE.WALL, tx, 0);
      this.setTile(TILE_TYPE.WALL, tx, this.height - 1);
    }
    for (let ty = 0; ty < this.height; ty++) {
      this.setTile(TILE_TYPE.WALL, 0, ty);
      this.setTile(TILE_TYPE.WALL, this.width - 1, ty);
    }
    for (const [tx, ty] of openings) this.setTile(TILE_TYPE.DOOR, tx, ty);
    return this;
  }

  /**
   * A building exterior: the whole footprint is WALL (solid stub), with one DOOR carved on whichever
   * face fronts the street. The door tile is walkable and carries the warp to the interior — step on
   * it, or interact with it from beside it. The footprint is recorded for the renderer and the
   * topology suite. The path stub leading to the door must stop at the footprint edge: a path drawn
   * through the footprint bisects the building — the milestone-1 review caught exactly that.
   * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 inclusive footprint
   * @param {number} doorX @param {number} doorY the door tile — on the footprint's street-facing edge
   * @param {string|null} [style=null] Q-170 exterior facade style (see `render/buildingArt.js`):
   *   a styled footprint is painted by `paintBuildingExterior` instead of the flat terrain tiles
   * @returns {HollowLocation} this
   */
  building(x0, y0, x1, y1, doorX, doorY, style = null) {
    this.fillRect(TILE_TYPE.WALL, x0, y0, x1, y1);
    this.setTile(TILE_TYPE.DOOR, doorX, doorY);
    this.footprints.push({ x0, y0, x1, y1, doorX, doorY, ...(style != null ? { style } : {}) });
    return this;
  }

  /**
   * Adds a prop to `GameLocation.objects` (`placeObject`, L2021) so the collision code and the
   * renderer's object pass both find it. Inline specs are wrapped so they gain `isPassable()` /
   * `getBoundingBox()`.
   * @param {HollowPropSpec|HollowProp} spec
   * @returns {HollowProp}
   */
  addProp(spec) {
    const prop = spec instanceof HollowProp ? spec : new HollowProp(spec); // audit-ignore-instanceof: HollowProp is declared in this same module — a same-file check, not a cross-port one
    prop.location = this; // the tool seams read the location here for debris / removal (Q-166)
    this.placeObject(prop);
    // Q-168: index a multi-tile footprint so collision / arrival checks cover every covered tile.
    if ((prop.w > 1 || prop.h > 1) && prop.decal !== true && this.footprintObjects != null) {
      for (let dy = 0; dy < prop.h; dy++) {
        for (let dx = 0; dx < prop.w; dx++) {
          this.footprintObjects.set(`${prop.tx + dx},${prop.ty + dy}`, prop);
        }
      }
    }
    return prop;
  }

  /**
   * Q-168: multi-tile props live in the objects map under their anchor tile only, so the base
   * corner probe would only collide with the top-left tile. Overriding the per-tile gate to also
   * consult `footprintObjects` makes every covered tile run the same passability + bounding-box +
   * `collideWith` + passable-tiles checks (the same order as `GameLocation._testObjectAt`).
   * @param {{ x: number, y: number }} tile @param {{ x: number, y: number, width: number, height: number }} position
   * @param {{ character?: object, passableTiles?: object }} [context]
   * @returns {boolean} true when this tile blocks the probe
   */
  _testObjectAt(tile, position, context = {}) {
    if (super._testObjectAt(tile, position, context)) return true;
    const prop = this.footprintObjects?.get(`${tile.x},${tile.y}`) ?? null;
    if (prop == null || prop.isPassable?.() === true) return false;
    const box = prop.getBoundingBox?.() ?? null;
    if (!box) return false;
    const intersects =
      position.x < box.x + box.width && box.x < position.x + position.width &&
      position.y < box.y + box.height && box.y < position.y + position.height;
    if (!intersects) return false;
    if (context.character?.collideWith && context.character.collideWith(prop) === false) return false;
    if (context.passableTiles?.intersects?.(box)) return false;
    return true;
  }

  /**
   * Q-166 (save v8): override of `GameLocation.removeObjectAt` that remembers a breakable scenery
   * prop removed by the player (Axe on a stump / Pickaxe on a rock both call this) so the save can
   * keep it gone. Locked (fog-bound) props and the load-time reconciliation's own removals are not
   * tracked; everything else delegates to the base map delete.
   * @param {number} tx @param {number} ty
   * @returns {object|null} the object that was there
   */
  removeObjectAt(tx, ty) {
    const removed = super.removeObjectAt(tx, ty);
    if (removed != null && this.footprintObjects != null && (removed.w > 1 || removed.h > 1)) {
      for (let dy = 0; dy < removed.h; dy++) {
        for (let dx = 0; dx < removed.w; dx++) this.footprintObjects.delete(`${removed.tx + dx},${removed.ty + dy}`);
      }
    }
    if (
      removed != null && !this._applyingScenery &&
      (removed.kind === 'tree' || removed.kind === 'rock') && removed.locked !== true
    ) {
      this.removedScenery.set(`${tx},${ty}`, {
        kind: removed.kind, tx, ty, variant: removed.variant ?? 0, solid: removed.solid === true,
      });
    }
    return removed;
  }

  /**
   * Q-166 (save v8): the save's `locations.Overworld.scenery` block - only the NON-default scenery
   * state: every present breakable tree/rock that is a stump or damaged (`removed: false`, with
   * `health` and, for trees, `stump`), plus every breakable prop this session removed
   * (`removed: true`, with the baseline spec so a later load can re-add it). Locked props and
   * pristine ones are omitted, so an untouched world saves an empty list.
   * @returns {Array<{ kind: string, tx: number, ty: number, variant: number, solid: boolean, removed: boolean, health?: number, stump?: boolean }>}
   */
  serializeSceneryChanges() {
    const list = [];
    for (const prop of this.objects.values()) {
      if (prop == null || prop.locked === true) continue;
      if (prop.kind === 'tree' && (prop.stump === true || !(prop.health >= prop.maxHealth))) {
        list.push({
          kind: 'tree', tx: prop.tx, ty: prop.ty, variant: prop.variant ?? 0, solid: prop.solid === true,
          removed: false, health: prop.health, stump: prop.stump === true,
        });
      } else if (prop.kind === 'rock' && prop.minutesUntilReady < ROCK_PROP_HEALTH) {
        list.push({
          kind: 'rock', tx: prop.tx, ty: prop.ty, variant: prop.variant ?? 0, solid: prop.solid === true,
          removed: false, health: prop.minutesUntilReady,
        });
      }
    }
    for (const rec of this.removedScenery.values()) {
      list.push({
        kind: rec.kind, tx: rec.tx, ty: rec.ty, variant: rec.variant ?? 0, solid: rec.solid === true, removed: true,
      });
    }
    return list;
  }

  /**
   * Q-166 (save v8): reconcile the live overworld's breakable scenery with a saved `scenery` list
   * (called by the serializer's `deserialize`, and safe to call directly). Walks the builder's
   * pristine {@link HollowLocation#sceneryBaseline}: every tile the save does not name is reset to
   * pristine (full-health tree, no stump; full rock) and re-added when a live session had removed
   * it; a saved stump/damage is laid back over the reset; a saved removal comes off the map and is
   * recorded in `removedScenery` so the next save keeps it gone. An empty/missing list is a
   * pristine overworld. Idempotent.
   * @param {Array<object>} [specs=[]] the saved `locations.Overworld.scenery` list
   */
  applySceneryChanges(specs = []) {
    const saved = new Map();
    for (const spec of Array.isArray(specs) ? specs : []) {
      if (spec == null || typeof spec !== 'object') continue;
      if (spec.kind !== 'tree' && spec.kind !== 'rock') continue;
      const tx = spec.tx | 0;
      const ty = spec.ty | 0;
      if (!this.inBounds(tx, ty)) continue;
      saved.set(`${tx},${ty}`, spec);
    }
    this._applyingScenery = true;
    try {
      for (const base of this.sceneryBaseline) {
        const key = `${base.tx},${base.ty}`;
        const spec = saved.get(key);
        if (spec != null && spec.removed === true) {
          const cur = this.getObjectAt(base.tx, base.ty);
          if (cur != null && (cur.kind === 'tree' || cur.kind === 'rock')) this.removeObjectAt(base.tx, base.ty);
          this.removedScenery.set(key, {
            kind: base.kind, tx: base.tx, ty: base.ty, variant: base.variant ?? 0, solid: base.solid === true,
          });
          continue;
        }
        let prop = this.getObjectAt(base.tx, base.ty);
        if (prop == null || (prop.kind !== 'tree' && prop.kind !== 'rock')) {
          prop = this.addProp({
            kind: base.kind, tx: base.tx, ty: base.ty, variant: base.variant ?? 0,
            solid: base.solid === true, locked: base.locked === true, fallen: base.fallen === true,
          });
        }
        // Q-175: keep the Fallen Tree's fallen-painter flag in sync with the builder baseline.
        if (prop.kind === 'tree' && base.kind === 'tree') prop.fallen = base.fallen === true;
        // Reset to the builder's pristine state first, then lay the saved state over it. (The
        // saved state is applied even when the baseline prop is fog-bound at boot: an open-highway
        // world unlocks the firebreak flanks before the player can chop them, and the saved
        // highway flip runs after this reconciliation.)
        if (prop.kind === 'tree') {
          prop.health = prop.maxHealth;
          prop.stump = false;
          prop.felled = false;
          prop.shakeTimer = 0;
          if (spec != null && spec.removed !== true) {
            const health = Number(spec.health);
            if (Number.isFinite(health) && health > 0) prop.health = Math.min(health, prop.maxHealth);
            prop.stump = spec.stump === true;
          }
        } else if (prop.kind === 'rock') {
          prop.minutesUntilReady = ROCK_PROP_HEALTH;
          prop.shakeTimer = 0;
          if (spec != null && spec.removed !== true) {
            const health = Number(spec.health);
            if (Number.isFinite(health) && health > 0) prop.minutesUntilReady = Math.min(health, ROCK_PROP_HEALTH);
          }
        }
        this.removedScenery.delete(key);
      }
    } finally {
      this._applyingScenery = false;
    }
  }

  /**
   * @param {number} tx @param {number} ty
   * @param {Object} info `{ kind, message, … }` — the shell's `tryInteract` reads `kind` and `message`
   * @returns {HollowLocation} this
   */
  addInteractable(tx, ty, info) {
    this.interactables.set(`${tx},${ty}`, { tx, ty, ...info });
    return this;
  }

  /** @param {number} tx @param {number} ty @returns {Object|null} */
  interactableAt(tx, ty) {
    return this.interactables.get(`${tx},${ty}`) ?? null;
  }

  /**
   * @param {number} tx @param {number} ty
   * @param {{ key: string, x: number, y: number, facing?: number, fade?: boolean }} warp
   * @returns {HollowLocation} this
   */
  addWarp(tx, ty, warp) {
    this.warps.set(`${tx},${ty}`, { tx, ty, ...warp });
    return this;
  }

  /** @param {number} tx @param {number} ty @returns {Object|null} the step-on warp, if any */
  warpAt(tx, ty) {
    return this.warps.get(`${tx},${ty}`) ?? null;
  }

  /**
   * Milestone 5: the inverse of {@link HollowLocation#addWarp} — unwires a step-on warp (the
   * Highway Exit's fog loop, in {@link applyHighwayState}).
   * @param {number} tx @param {number} ty
   * @returns {boolean} whether a warp was there to remove
   */
  removeWarp(tx, ty) {
    return this.warps.delete(`${tx},${ty}`);
  }

  /**
   * Milestone 5: the inverse of {@link HollowLocation#addInteractable} — the KeyR un-light flip
   * removes the deeper Ghost-Cap patches {@link seedDeepForaging} planted (the prop leaves via the
   * base `removeObjectAt`, the line leaves here).
   * @param {number} tx @param {number} ty
   * @returns {boolean} whether an interactable was there to remove
   */
  removeInteractable(tx, ty) {
    return this.interactables.delete(`${tx},${ty}`);
  }

  /**
   * Bakes the ART-resolution terrain cache the `SceneRenderer` slice-blits as the ground pass — the
   * farm's `renderTerrain` (FarmWorld.js L759) with the zone vocabulary. Guarded on `document`:
   * under Node (the headless suites, the module graph proof) this is a no-op and the location stays
   * paint-free, exactly like `stubMap.js`. The shell calls it once per zone after boot.
   *
   * Stage C (Q-167): with a sprite-atlas bundle (passed here, or remembered from an earlier call —
   * `this._atlases`), the open-air ground cells — GRASS (3 seeded variants), PATH (2), WATER, SOIL
   * (2), and the grass under MIST — draw the seamless `terrain.png` row-2 tiles 1:1 in art px with
   * nearest-neighbour sampling; any missing sheet/cell falls back to the procedural fill for that
   * tile, so the no-atlas Node/tests path is pixel-identical to Stage B. Interiors (FLOOR / WALL /
   * DOOR) stay on the painted `floorA/B`, `wallInt`, `doorIn` cells.
   *
   * Q-170: an outdoor footprint with a `style` is painted by `paintBuildingExterior` (roof, facade,
   * door, framed windows, signs) after the tile pass instead of the flat `wallExt`/`roofExt` /
   * `doorExt` tiles; unstyled footprints keep those tiles and the legacy `windowPane` stamp.
   * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the sprite bundle
   * @returns {HollowLocation} this
   */
  bakeTerrain(atlases = null) {
    // Remember the bundle so arg-less rebakes (applyHighwayState, beacon relight) keep the ground art.
    if (atlases != null) this._atlases = atlases;
    if (typeof document === 'undefined') return this;
    const canvas = document.createElement('canvas');
    canvas.width = this.width * ART_TILE;
    canvas.height = this.height * ART_TILE;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.imageSmoothingEnabled = false; // crisp nearest-neighbour ground cells (1 art px = 1 canvas px)
    const random = makeRandom(this.seed ^ 0x9e3779b9);
    const groundAtlases = this._atlases;
    /** Tries one layout frame at (x, y); false keeps the procedural fill for that tile. */
    const drawFrame = (frame, x, y) => frame != null && drawSpriteFrame(ctx, frame, groundAtlases, x, y);
    /** Tries one terrain-sheet ground cell at (x, y). */
    const drawGround = (cellName, x, y) => drawFrame(spriteFrame('terrain', cellName), x, y);
    // Q-167 autotile helpers: neighbour type + the 4-bit edge mask (1 N, 2 E, 4 S, 8 W) for a side
    // whose neighbour satisfies `test`, and the ground_edges cell for that material + mask.
    const neighborType = (tx, ty) => (this.inBounds(tx, ty) ? this.tiles[this.index(tx, ty)] : -1);
    const edgeBits = (tx, ty, test) => {
      let mask = 0;
      if (test(neighborType(tx, ty - 1))) mask |= 1;
      if (test(neighborType(tx + 1, ty))) mask |= 2;
      if (test(neighborType(tx, ty + 1))) mask |= 4;
      if (test(neighborType(tx - 1, ty))) mask |= 8;
      return mask;
    };
    const isGrassGround = (t) => t === TILE_TYPE.GRASS || t === TILE_TYPE.MIST;
    const isWaterBank = (t) =>
      t === TILE_TYPE.GRASS || t === TILE_TYPE.MIST || t === TILE_TYPE.PATH || t === TILE_TYPE.SOIL || t === TILE_TYPE.SAND;
    const edgeFrame = (material, mask) => spriteFrame('ground_edges', `${material}${mask}`);
    const waterTiles = [];

    ctx.fillStyle = COLORS.grass[0];
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let ty = 0; ty < this.height; ty++) {
      for (let tx = 0; tx < this.width; tx++) {
        const type = this.tiles[this.index(tx, ty)];
        const x = tx * ART_TILE;
        const y = ty * ART_TILE;

        // Q-170: a styled building footprint is painted as one coherent facade by
        // paintBuildingExterior after the tile pass, so its WALL/DOOR cells skip the flat
        // roofExt/wallExt/doorExt terrain tiles here. Unstyled footprints keep the old tiles.
        if (this.isOutdoors && (type === TILE_TYPE.WALL || type === TILE_TYPE.DOOR)) {
          const fp = this.footprintAt(tx, ty);
          if (fp != null && hasBuildingStyle(fp.style)) continue;
        }

        switch (type) {
          case TILE_TYPE.PATH: {
            // Q-167: seamless Stage C path tiles, autotiled: a grass lip on every side that borders
            // grass/mist (ground_edges/path<mask>), else a seeded pathA/B variant; procedural fallback.
            const pathMask = edgeBits(tx, ty, isGrassGround);
            const pathFrame = pathMask !== 0
              ? edgeFrame('path', pathMask)
              : spriteFrame('terrain', random() < 0.5 ? 'pathA' : 'pathB');
            if (drawFrame(pathFrame, x, y)) break;
            ctx.fillStyle = COLORS.path;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.pathSpeck;
            for (let i = 0; i < 3; i++) {
              ctx.fillRect(x + Math.floor(random() * (ART_TILE - 2)), y + Math.floor(random() * (ART_TILE - 2)), 2, 2);
            }
            break;
          }
          case TILE_TYPE.WATER: {
            // Q-167: seamless water cells, autotiled: a shallow shoreline on every side that borders
            // land (ground_edges/water<mask>), else one of three seeded ripple phases. A drawn tile
            // is recorded for `updateWaterAnimation`, which redraws this exact base frame under the
            // moving ripple overlay so the shoreline is never erased.
            const waterMask = edgeBits(tx, ty, isWaterBank);
            let waterFrame;
            if (waterMask !== 0) {
              waterFrame = edgeFrame('water', waterMask);
            } else {
              const waterRoll = random();
              waterFrame = spriteFrame('terrain', waterRoll < 0.34 ? 'waterA' : waterRoll < 0.67 ? 'waterB' : 'waterC');
            }
            if (drawFrame(waterFrame, x, y)) {
              waterTiles.push({ x, y, frame: waterFrame, offset: (tx * 7 + ty * 13) & 3 });
              break;
            }
            ctx.fillStyle = COLORS.water;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.waterShallow;
            const row = (tx + ty) % 3;
            ctx.fillRect(x + 2, y + 4 + row * 3, 5, 1);
            ctx.fillRect(x + 9, y + 10 - row * 2, 4, 1);
            break;
          }
          case TILE_TYPE.SOIL: {
            // The tilled field: soil with furrow rows, so the field reads as worked ground at a glance.
            // Q-167: autotiled — a grass lip where the field borders grass/mist.
            const soilMask = edgeBits(tx, ty, isGrassGround);
            const soilFrame = soilMask !== 0
              ? edgeFrame('soil', soilMask)
              : spriteFrame('terrain', random() < 0.5 ? 'soilB' : 'soilA');
            if (drawFrame(soilFrame, x, y)) break;
            ctx.fillStyle = COLORS.soil;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.watered;
            for (let row = 2; row < ART_TILE; row += 4) {
              ctx.fillRect(x + 1, y + row, ART_TILE - 2, 1);
            }
            break;
          }
          case TILE_TYPE.FLOOR: {
            // Q-167: painted interior floorboards (two staggered phases); procedural fallback.
            if (drawGround((tx + ty) & 1 ? 'floorB' : 'floorA', x, y)) break;
            // Interior boards: two tones in alternating rows, with a seam line per board.
            ctx.fillStyle = (tx + ty) % 2 === 0 ? COLORS.floor : COLORS.floorHi;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.floorLine;
            ctx.fillRect(x, y + ART_TILE - 1, ART_TILE, 1);
            break;
          }
          case TILE_TYPE.WALL: {
            // Q-167: painted walls — outdoors a building's top footprint row is roof shingles and
            // the rest is clapboard facade (`wallExt`; the perimeter ring reads as the same timber);
            // indoors it is the panelled `wallInt`. Procedural plank fallback below.
            let wallCell;
            if (this.isOutdoors) {
              const fp = this.footprintAt(tx, ty);
              wallCell = fp != null && ty === fp.y0 ? 'roofExt' : 'wallExt';
            } else {
              wallCell = 'wallInt';
            }
            if (drawGround(wallCell, x, y)) break;
            // The solid stub: plank wall with a lit top edge, so the ring reads as built, not void.
            ctx.fillStyle = COLORS.wall;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.wallHi;
            ctx.fillRect(x, y, ART_TILE, 2);
            ctx.fillRect(x, y + Math.floor(ART_TILE / 2), ART_TILE, 1);
            break;
          }
          case TILE_TYPE.DOOR: {
            // Q-167: painted door cell — weathered `doorExt` outdoors, panelled `doorIn` indoors.
            if (drawGround(this.isOutdoors ? 'doorExt' : 'doorIn', x, y)) break;
            // A walkable opening in the wall: dark doorway inside a lit frame.
            ctx.fillStyle = COLORS.doorFrame;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.door;
            ctx.fillRect(x + 2, y + 2, ART_TILE - 4, ART_TILE - 2);
            break;
          }
          case TILE_TYPE.MIST: {
            // Fog over whatever ground is beneath: the highway roadblock and the glade read as
            // weather, not stone — walkable (the warp table owns the exit), but you cannot see through.
            const tone = random();
            const mistGrass = tone < 0.34 ? 'grassA' : tone < 0.72 ? 'grassB' : 'grassC';
            if (drawGround(mistGrass, x, y)) {
              // Painted grass under the fog wash (the overlay stays procedural).
              ctx.globalAlpha = 0.55;
              ctx.fillStyle = COLORS.mist;
              ctx.fillRect(x, y, ART_TILE, ART_TILE);
              ctx.globalAlpha = 1;
              break;
            }
            ctx.fillStyle = COLORS.grass[tone < 0.34 ? 0 : tone < 0.72 ? 1 : 2];
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = COLORS.mist;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.globalAlpha = 1;
            break;
          }
          default: {
            // Grass: three seeded tones plus flecks, so a big zone does not look like one flat quad.
            // Q-167: the painted grassA/B/C cells replace the flat fills when the terrain sheet loads.
            const tone = random();
            const grassCell = tone < 0.34 ? 'grassA' : tone < 0.72 ? 'grassB' : 'grassC';
            if (drawGround(grassCell, x, y)) break;
            ctx.fillStyle = COLORS.grass[tone < 0.34 ? 0 : tone < 0.72 ? 1 : 2];
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            if (tone > 0.86) {
              ctx.fillStyle = COLORS.grassFleck;
              ctx.fillRect(x + Math.floor(random() * 12), y + Math.floor(random() * 12), 2, 3);
            }
            break;
          }
        }
      }
    }

    // Q-170: styled building exteriors — one coherent pixel-art facade per footprint (roof,
    // facade cladding, custom door, framed windows and sign) drawn after the tile pass. It uses
    // only fillRect, so it also works while the atlas bundle is still null/loading.
    if (this.isOutdoors) {
      for (const fp of this.footprints) {
        if (hasBuildingStyle(fp.style)) paintBuildingExterior(ctx, fp, this.litWindows ?? []);
      }
    }

    // Q-167 Stage C: daytime window panes over the outdoor building walls — one `windowPane` cell
    // per `litWindows` tile rect (the same rects the night light layer washes amber), drawn after
    // the tile loop so they sit on the baked facade. Q-170: styled footprints paint their own
    // framed windows, so the legacy pane stamp skips them.
    if (this.isOutdoors && Array.isArray(this.litWindows) && groundAtlases != null) {
      const paneFrame = spriteFrame('terrain', 'windowPane');
      for (const w of this.litWindows) {
        for (let wy = w.y; wy < w.y + w.h; wy++) {
          for (let wx = w.x; wx < w.x + w.w; wx++) {
            if (!this.inBounds(wx, wy)) continue;
            if (this.tiles[this.index(wx, wy)] !== TILE_TYPE.WALL) continue;
            const fp = this.footprintAt(wx, wy);
            if (fp != null && hasBuildingStyle(fp.style)) continue;
            drawFrame(paneFrame, wx * ART_TILE, wy * ART_TILE);
          }
        }
      }
    }

    this.terrainCanvas = canvas;
    // Q-167: remember the sprite water tiles for the ripple animation (empty without atlases/water).
    this._waterTiles = waterTiles;
    this._waterAnimTick = null;
    return this;
  }

  /**
   * Q-167: one animation step for the sprite-drawn water. Every water tile's baked base/shoreline
   * frame is redrawn, then a transparent `water_anim` ripple frame laid over it; the frame advances
   * at 4 fps with a per-tile phase `offset`, so a pond shimmers without repeating in lockstep. Cheap
   * enough for the whole pond at 4 Hz; a no-op (false) without a terrain canvas, atlases, a loaded
   * water_anim sheet, water tiles, or when the tick has not changed. Returns true when it painted.
   * @param {number} elapsedSeconds the engine clock (frozen while paused)
   * @returns {boolean}
   */
  updateWaterAnimation(elapsedSeconds) {
    const canvas = this.terrainCanvas;
    const atlases = this._atlases;
    const tiles = this._waterTiles;
    if (
      canvas == null || atlases == null || atlases.water_anim == null ||
      !Array.isArray(tiles) || tiles.length === 0
    ) {
      return false;
    }
    const time = typeof elapsedSeconds === 'number' && Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
    const tick = Math.floor(time * 4); // 4 fps ripple cycle
    if (tick === this._waterAnimTick) return false;
    const ctx = canvas.getContext('2d');
    if (ctx == null) return false;
    this._waterAnimTick = tick;
    ctx.imageSmoothingEnabled = false;
    for (const tile of tiles) {
      drawSpriteFrame(ctx, tile.frame, atlases, tile.x, tile.y);
      const frame = spriteFrame('water_anim', `water${((tick + tile.offset) % 4 + 4) % 4}`);
      if (frame != null) drawSpriteFrame(ctx, frame, atlases, tile.x, tile.y);
    }
    return true;
  }
}

// ---------------------------------------------------------------------------
// Milestone 8: the unified overworld (120 x 96) + the twelve interiors (every door enterable)
//
// The three legacy zone LAYOUTS (Homestead 48x36, Crossroads 44x32, DeepWoods 52x40) are still
// authored in their own legacy coordinates below — their builders are the Milestone 1-5 geometry
// unchanged — and `stampZone` translates them onto the unified overworld by the origin constants
// in `js/world/overworld.js` (pure offset: overworld = legacy + origin). The connecting highway,
// trails, ponds, lake, landmark props, forest scatter, the SE Crash Site roadblock, the NW loop
// landing and the Mine Entrance Arch are authored directly in overworld coordinates.
//
// What was the legacy zone ring: each layout's outer WALL ring is NOT stamped — only its interior
// is. The overworld's own outer boundary is a single unbroken WALL ring around 120x96: the highway
// meets the ring at the NW edge and the SE exit road ends inside it (the bottom ring row stays
// WALL even when the highway is open), so nothing can walk off the map. The old ring tiles become
// the zone's edge grass/forest and the gateways the highway and trails pass through.
// ---------------------------------------------------------------------------

/** The mine lobby landing — the same constant the shell's `MINE_LOBBY_LANDING` carries. */
const MINE_LOBBY = Object.freeze({ key: 'Mine', x: 14, y: 3, facing: FACING.DOWN });

/**
 * The Homestead layout (legacy 48x36, origin (4,2)): farmhouse exterior north-center with its
 * door warp, the tilled field, the pond, the shipping bin and porch chest, the broken perimeter
 * fence, and Beacon #1 south of the field. No cross-zone warps: the overworld's gates and the
 * Mine Entrance Arch carry the exits now (legacy coords).
 * @returns {HollowLocation}
 */
function buildHomesteadLayout() {
  const loc = new HollowLocation({
    key: 'HomesteadLayout', name: 'The Homestead', width: 48, height: 36,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x1f0e00,
  });
  loc.wallRing([[23, 0], [47, 18], [23, 35]]);

  // The farmhouse: a solid stub north-center, one door on its south face, two warm windows.
  loc.building(20, 4, 28, 10, 24, 10, 'farmhouse');
  loc.litWindows.push({ x: 22, y: 6, w: 2, h: 2 }, { x: 26, y: 6, w: 2, h: 2 });
  loc.addInteractable(24, 10, { kind: 'door', message: 'The farmhouse door.' });
  // Interiors land two tiles north of their bottom-wall exit door (height - 3, facing UP): the
  // cushion keeps a stray step from chaining straight back out through the door tile. The Farmhouse
  // is 11x8 with its door at column 5 (Q-168), so the landing is (5, 5).
  loc.addWarp(24, 10, { key: 'Farmhouse', x: 5, y: 5, facing: FACING.UP });

  // Paths: the door apron south to the south trail, and the east road to the old Crossroads gate.
  loc.fillRect(TILE_TYPE.PATH, 23, 11, 23, 34);
  loc.setTile(TILE_TYPE.PATH, 24, 11);
  loc.fillRect(TILE_TYPE.PATH, 24, 18, 46, 18);

  // The tilled field: worked ground, the one diggable soil in the overworld.
  loc.fillRect(TILE_TYPE.SOIL, 8, 20, 17, 27);

  // The pond (north-east of the farmhouse), corners carved back to grass so the water reads rounded.
  loc.fillRect(TILE_TYPE.WATER, 34, 24, 41, 29);
  for (const [cx, cy] of [[34, 24], [41, 24], [34, 29], [41, 29]]) loc.setTile(TILE_TYPE.GRASS, cx, cy);

  // The broken perimeter fence: a run of posts along y=16 with a gap where the latch gave out.
  for (let tx = 4; tx <= 19; tx++) {
    if (tx === 11 || tx === 12) continue; // the broken gap
    loc.addProp({ kind: 'fence', tx, ty: 16, solid: true });
  }

  // Scenery trees, clear of the paths, field, pond and buildings.
  for (const [tx, ty, variant] of [[4, 12, 0], [44, 8, 1], [6, 32, 2], [42, 33, 0], [16, 4, 1]]) {
    loc.addProp({ kind: 'tree', tx, ty, variant, solid: true });
  }

  // Beacon #1: DARK at boot — south of the field, its crown cold until relit in person.
  loc.addProp({ kind: 'beacon', tx: 12, ty: 31, solid: true });
  loc.addInteractable(12, 31, {
    kind: 'beacon',
    beaconId: 'homestead',
    message: 'Beacon #1. Its crown is cold — oil-soaked wood and copper, the old way. It could be relit.',
  });

  // The porch chest and the shipping bin flank the door apron.
  loc.addProp({ kind: 'chest', tx: 22, ty: 12, solid: true });
  loc.addInteractable(22, 12, { kind: 'chest', message: 'The porch chest. A few things worth keeping.' });
  loc.addProp({ kind: 'bin', tx: 27, ty: 12, solid: true });
  loc.addInteractable(27, 12, { kind: 'bin', message: 'The shipping bin. Overnight goods will sell here.' });

  return loc;
}

/**
 * The Hollow Crossroads layout (legacy 44x32, origin (52,38)): the four town building exteriors
 * with door warps (The Forge, The Apothecary, Roadside Diner, The Watchtower) and the central
 * streetlamp. The highway's main street is two tiles wide (legacy rows 16-17) and runs straight
 * through; the Fallen Tree / mist roadblock moved to the overworld's SE Crash Site.
 * @returns {HollowLocation}
 */
function buildCrossroadsLayout() {
  const loc = new HollowLocation({
    key: 'CrossroadsLayout', name: 'Hollow Crossroads', width: 44, height: 32,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x2c0de0,
  });
  loc.wallRing([[0, 16]]);

  // The main street: two tiles wide, west gate to east gate (the highway runs through town).
  loc.fillRect(TILE_TYPE.PATH, 1, 16, 42, 17);

  // The town loop (the From map's oval): a second lane two rows north of the main street, joined
  // to it by two-tile connectors at the west and east ends, so the highway splits around the
  // town's central block. The streetlamp (legacy 22,15) stands on the median between the lane and
  // the street, and the Forge / Apothecary door stubs (legacy rows 11-15) cross the lane.
  loc.fillRect(TILE_TYPE.PATH, 1, 12, 42, 13);
  loc.fillRect(TILE_TYPE.PATH, 1, 14, 2, 15);
  loc.fillRect(TILE_TYPE.PATH, 41, 14, 42, 15);

  // The central streetlamp: the town's one light, barely holding.
  loc.addProp({ kind: 'lamp', tx: 22, ty: 15, solid: true });
  loc.addInteractable(22, 15, { kind: 'lamp', message: 'The streetlamp sputters. Its light barely holds the dark.' });

  // The four town buildings, each with one door facing the street and a path stub down to it. The
  // stubs stop at the footprint edge — a path through a footprint bisects the building. The Forge
  // and the Apothecary stand north of the street (south-face doors); the Diner and the Watchtower
  // stand south of it, so their doors face north instead.
  loc.building(5, 4, 12, 10, 8, 10, 'forge'); // The Forge
  loc.litWindows.push({ x: 6, y: 6, w: 2, h: 2 }, { x: 10, y: 6, w: 2, h: 2 });
  loc.addInteractable(8, 10, { kind: 'door', message: 'The Forge door.' });
  loc.addWarp(8, 10, { key: 'Forge', x: 6, y: 6, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 8, 11, 8, 15);

  loc.building(30, 4, 37, 10, 33, 10, 'apothecary'); // The Apothecary
  loc.litWindows.push({ x: 31, y: 6, w: 2, h: 2 }, { x: 35, y: 6, w: 2, h: 2 });
  loc.addInteractable(33, 10, { kind: 'door', message: 'The Apothecary door.' });
  loc.addWarp(33, 10, { key: 'Apothecary', x: 6, y: 6, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 33, 11, 33, 15);

  loc.building(5, 21, 14, 27, 9, 21, 'diner'); // Roadside Diner
  loc.litWindows.push({ x: 6, y: 23, w: 2, h: 2 }, { x: 11, y: 23, w: 2, h: 2 });
  loc.addInteractable(9, 21, { kind: 'door', message: 'The Diner door.' });
  loc.addWarp(9, 21, { key: 'Diner', x: 7, y: 7, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 9, 17, 9, 20);

  loc.building(30, 21, 36, 27, 33, 21, 'watchtower'); // The Watchtower
  loc.litWindows.push({ x: 31, y: 23, w: 2, h: 2 }, { x: 34, y: 23, w: 2, h: 2 });
  loc.addInteractable(33, 21, { kind: 'door', message: 'The Watchtower door.' });
  loc.addWarp(33, 21, { key: 'Watchtower', x: 5, y: 6, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 33, 17, 33, 20);

  // The north-south avenue (the From map's road through the town): legacy columns 19-20 from the
  // top ring row 1 down to the bottom ring row 31 — crossing the loop lane, the median and the
  // main street. In the overworld it is x 71-72 (rows 38-69): the highway's way through town.
  loc.fillRect(TILE_TYPE.PATH, 19, 1, 20, 31);

  // The Clinic and the Church in the top-middle block (the From map's named buildings): both are
  // real `building()` exteriors — WALL footprint, one DOOR, lit windows, a door warp to their own
  // interior — with their path stubs running down to the loop lane.
  loc.building(13, 3, 18, 8, 15, 8, 'clinic'); // The Clinic
  loc.litWindows.push({ x: 14, y: 5, w: 2, h: 2 }, { x: 16, y: 5, w: 2, h: 2 });
  loc.addInteractable(15, 8, { kind: 'door', message: 'The Clinic door.' });
  loc.addWarp(15, 8, { key: 'Clinic', x: 6, y: 6, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 15, 9, 15, 11);

  loc.building(22, 3, 27, 8, 24, 8, 'church'); // The Church
  loc.litWindows.push({ x: 23, y: 5, w: 2, h: 2 }, { x: 25, y: 5, w: 2, h: 2 });
  loc.addInteractable(24, 8, { kind: 'door', message: 'The Church door.' });
  loc.addWarp(24, 8, { key: 'Church', x: 7, y: 7, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 24, 9, 24, 11);

  return loc;
}

/**
 * The Deep Woods layout (legacy 52x40, origin (0,56)): dense pine groves, the winding dirt trail,
 * fallen logs, two Moon-Bloom clearings, and Beacon #2 in its misty glade. `{ woodsLit }` derives
 * Beacon #2's state: lit, the glade's fog ring lifts back to grass and the deeper forage patches
 * seed. The trail's north mouth is the overworld's `woodsNorthGate`; its south end sits above the
 * Mine Entrance Arch.
 * @param {{ woodsLit?: boolean }} [options]
 * @returns {HollowLocation}
 */
function buildDeepWoodsLayout({ woodsLit = false } = {}) {
  const loc = new HollowLocation({
    key: 'WoodsLayout', name: 'The Deep Woods', width: 52, height: 40,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x7e0d99,
  });
  loc.wallRing([[26, 0]]);

  // The winding trail: straight from the north opening for four tiles, then a sine meander south.
  for (let ty = 1; ty <= 38; ty++) {
    const tx = ty <= 4 ? 26 : 26 + Math.round(4 * Math.sin((ty - 4) * 0.45));
    loc.setTile(TILE_TYPE.PATH, tx, ty);
  }

  // The two Moon-Bloom clearings: open grass with blooms that only open after dark. The harvestable
  // Moon-Bloom (one per clearing) is its own prop kind so it draws the pale silver bloom sprite,
  // distinct from the two golden wildflower tufts that frame it (decoration, Q-167 follow-up).
  const clearings = [[9, 11, 14, 15], [33, 25, 38, 29]];
  for (const [x0, y0, x1, y1] of clearings) {
    loc.addProp({ kind: 'moonBloom', tx: x0 + 1, ty: y0 + 1, solid: false });
    loc.addProp({ kind: 'flower', tx: x1 - 1, ty: y1 - 1, solid: false });
    loc.addProp({ kind: 'flower', tx: x0 + 2, ty: y1 - 2, solid: false });
    loc.addInteractable(x0 + 1, y0 + 1, {
      kind: 'moonBloom',
      message: 'Moon-Bloom. It only opens after dark.',
    });
  }

  // The Ghost-Cap forage — one patch per clearing, night-fruiting. Planted before the scatter
  // below so the grove never stacks a pine on a patch (legacy coordinates).
  for (const legacy of [[13, 12], [36, 26]]) {
    loc.addProp({ kind: 'ghostCap', tx: legacy[0], ty: legacy[1], solid: false });
    loc.addInteractable(legacy[0], legacy[1], {
      kind: 'ghostCap',
      message: 'Ghost-Caps. Pale and cold to the touch — they only fruit after dark.',
    });
  }
  // Beacon #2's unlock: the deeper patches south, seeded only once the beacon is lit.
  if (woodsLit) {
    for (const legacy of [[20, 33], [34, 37]]) {
      if (loc.getObjectAt(legacy[0], legacy[1]) != null) continue;
      loc.addProp({ kind: 'ghostCap', tx: legacy[0], ty: legacy[1], solid: false });
      loc.addInteractable(legacy[0], legacy[1], {
        kind: 'ghostCap',
        message: 'Ghost-Caps. Pale and cold to the touch — they only fruit after dark.',
      });
    }
  }

  // The fallen logs: the woods' own roadblocks, half-swallowed by needles.
  for (const [tx, ty] of [[20, 20], [30, 12], [16, 30], [40, 8]]) {
    loc.addProp({ kind: 'log', tx, ty, solid: true });
  }

  // Beacon #2 in its misty glade: a fog-rimmed clearing with the second beacon at its heart.
  const glade = { x0: 38, y0: 30, x1: 44, y1: 36 };
  if (!woodsLit) {
    for (let tx = glade.x0; tx <= glade.x1; tx++) {
      loc.setTile(TILE_TYPE.MIST, tx, glade.y0);
      loc.setTile(TILE_TYPE.MIST, tx, glade.y1);
    }
    for (let ty = glade.y0; ty <= glade.y1; ty++) {
      loc.setTile(TILE_TYPE.MIST, glade.x0, ty);
      loc.setTile(TILE_TYPE.MIST, glade.x1, ty);
    }
  }
  loc.addProp({ kind: 'beacon', tx: 41, ty: 33, solid: true, lit: woodsLit });
  loc.addInteractable(41, 33, {
    kind: 'beacon',
    beaconId: 'woods',
    message: woodsLit
      ? 'Beacon #2 — lit, its glow pushing back the glade mist. It refills your lantern.'
      : 'Beacon #2. Its crown is cold under the glade mist — iron, moon-bloom and shadow dust would wake it.',
  });

  // The pine groves: a deterministic scatter (seeded, so a rebuild is the same woods), kept off the
  // trail, the clearings, the glade, the ring and the north opening.
  const random = makeRandom(loc.seed);
  const onTrail = new Set();
  for (let ty = 1; ty <= 38; ty++) {
    const tx = ty <= 4 ? 26 : 26 + Math.round(4 * Math.sin((ty - 4) * 0.45));
    onTrail.add(`${tx},${ty}`);
  }
  const inRect = (tx, ty, r) => tx >= r.x0 - 1 && tx <= r.x1 + 1 && ty >= r.y0 - 1 && ty <= r.y1 + 1;
  let planted = 0;
  let guard = 0;
  while (planted < 70 && guard < 2000) {
    guard++;
    const tx = 2 + Math.floor(random() * (loc.width - 4));
    const ty = 2 + Math.floor(random() * (loc.height - 4));
    if (onTrail.has(`${tx},${ty}`)) continue;
    if (ty <= 4 && tx >= 24 && tx <= 28) continue; // keep the north opening approachable
    if (clearings.some(([x0, y0, x1, y1]) => tx >= x0 - 1 && tx <= x1 + 1 && ty >= y0 - 1 && ty <= y1 + 1)) continue;
    if (inRect(tx, ty, glade)) continue;
    if (loc.getObjectAt(tx, ty)) continue; // no prop stacking
    loc.addProp({ kind: 'tree', tx, ty, variant: Math.floor(random() * 3), solid: true });
    planted++;
  }

  return loc;
}

/**
 * Stamp one legacy zone layout onto the overworld at its origin: the interior tiles, the props,
 * the interactables, the footprints, the lit windows and the door warps, all translated by the
 * pure origin offset. The layout's outer ring is deliberately skipped (the overworld's own ring
 * and the gateways replace it).
 * @param {HollowLocation} overworld @param {'homestead'|'crossroads'|'woods'} zone @param {HollowLocation} sub
 * @returns {HollowLocation} overworld
 */
function stampZone(overworld, zone, sub) {
  const origin = OVERWORLD_ORIGINS[zone];
  for (let ty = 1; ty < sub.height - 1; ty++) {
    for (let tx = 1; tx < sub.width - 1; tx++) {
      overworld.setTile(sub.tiles[sub.index(tx, ty)], tx + origin.x, ty + origin.y);
    }
  }
  for (const prop of sub.objects.values()) {
    prop.tx += origin.x;
    prop.ty += origin.y;
    // Q-166: a stamped prop's tool seams (performToolAction -> spawnResourceDebris/removeObjectAt)
    // must target the overworld, not the throwaway legacy layout it was built on.
    prop.location = overworld;
    overworld.placeObject(prop);
  }
  for (const info of sub.interactables.values()) {
    const { tx, ty, ...rest } = info; // strip the legacy tx/ty so addInteractable's own win
    overworld.addInteractable(tx + origin.x, ty + origin.y, rest);
  }
  for (const fp of sub.footprints) {
    overworld.footprints.push({
      x0: fp.x0 + origin.x, y0: fp.y0 + origin.y, x1: fp.x1 + origin.x, y1: fp.y1 + origin.y,
      doorX: fp.doorX + origin.x, doorY: fp.doorY + origin.y,
      ...(fp.style != null ? { style: fp.style } : {}),
    });
  }
  for (const w of sub.litWindows) overworld.litWindows.push({ x: w.x + origin.x, y: w.y + origin.y, w: w.w, h: w.h });
  for (const warp of sub.warps.values()) {
    overworld.addWarp(warp.tx + origin.x, warp.ty + origin.y, {
      key: warp.key, x: warp.x, y: warp.y, facing: warp.facing, ...(warp.fade ? { fade: true } : {}),
    });
  }
  return overworld;
}

/** One 2x2 PATH block — the highway's brush. The outer boundary ring is never painted here, so
 * the map's solid ring stays unbroken all the way round.
 * @param {HollowLocation} loc @param {number} x @param {number} y */
function stampRoadBlock(loc, x, y) {
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = 0; dx <= 1; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!loc.inBounds(tx, ty)) continue;
      if (tx === 0 || ty === 0 || tx === loc.width - 1 || ty === loc.height - 1) continue;
      loc.setTile(TILE_TYPE.PATH, tx, ty);
    }
  }
}

/**
 * Carve a 2-tile-wide highway segment between two overworld tiles (stepping along the longer
 * axis and stamping a 2x2 PATH block at each step — a clean diagonal band on the 16 px grid).
 * @param {HollowLocation} loc @param {{x:number,y:number}} a @param {{x:number,y:number}} b
 */
function carveRoad(loc, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps === 0) {
    stampRoadBlock(loc, a.x, a.y);
    return;
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stampRoadBlock(loc, Math.round(a.x + dx * t), Math.round(a.y + dy * t));
  }
}

/**
 * Carve a 1-tile dirt trail between two overworld tiles; only paints bare grass (never over a
 * road, a building or water), so a trail can never bisect a landmark.
 * @param {HollowLocation} loc @param {{x:number,y:number}} a @param {{x:number,y:number}} b
 */
function carveTrail(loc, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const x = Math.round(a.x + dx * t);
    const y = Math.round(a.y + dy * t);
    if (loc.inBounds(x, y) && loc.tileAt(x, y) === TILE_TYPE.GRASS) loc.setTile(TILE_TYPE.PATH, x, y);
  }
}

/**
 * Round a rectangular pond's corners back to grass (the legacy ponds' shape): the four corners
 * plus the two tiles beside each corner on the long edges.
 * @param {HollowLocation} loc @param {{x0:number,y0:number,x1:number,y1:number}} r
 */
function roundPond(loc, r) {
  const cuts = [
    [r.x0, r.y0], [r.x0 + 1, r.y0], [r.x0, r.y0 + 1],
    [r.x1, r.y0], [r.x1 - 1, r.y0], [r.x1, r.y0 + 1],
    [r.x0, r.y1], [r.x0 + 1, r.y1], [r.x0, r.y1 - 1],
    [r.x1, r.y1], [r.x1 - 1, r.y1], [r.x1, r.y1 - 1],
  ];
  for (const [tx, ty] of cuts) loc.setTile(TILE_TYPE.GRASS, tx, ty);
}

/**
 * The Fromville-inspired landmarks around the valley: the Stone Circle (middle corridor), the
 * Car Graveyard (south of town), the Talisman Tome, the Bottle Tree and Farway Tree, the two
 * enterable log cabins in the north-east, the Colony House and Greenhouse north of town, and the
 * Old Mill in the east woods. Buildings are real `building()` exteriors with door warps to their
 * own interiors; the rest are props + one-line interact stubs — no gameplay state.
 * @param {HollowLocation} loc
 */
function addLandmarks(loc) {
  const L = OVERWORLD_LANDMARKS;

  // Stone Circle: a ring of mossy standing stones around an empty heart.
  const sc = L.stoneCircle;
  const stones = [[-3, -2], [0, -3], [3, -2], [4, 0], [3, 2], [0, 3], [-3, 2], [-4, 0]];
  stones.forEach(([dx, dy], i) => {
    if (loc.tileAt(sc.x + dx, sc.y + dy) === TILE_TYPE.GRASS) {
      loc.addProp({ kind: 'standingStone', tx: sc.x + dx, ty: sc.y + dy, variant: i % 3, solid: true });
    }
  });
  loc.addInteractable(sc.x, sc.y, {
    kind: 'stoneCircle',
    message: 'A ring of standing stones. The moss grows inward; nobody remembers why.',
  });

  // Car Graveyard: rusted wrecks in a clearing south of town.
  const cg = L.carGraveyard;
  const wrecks = [[-4, -1, 0], [0, 1, 1], [3, -2, 2], [-1, 4, 0], [5, 3, 1]];
  for (const [dx, dy, variant] of wrecks) {
    if (loc.tileAt(cg.x + dx, cg.y + dy) === TILE_TYPE.GRASS) {
      loc.addProp({ kind: 'carWreck', tx: cg.x + dx, ty: cg.y + dy, variant, solid: true });
    }
  }
  loc.addInteractable(cg.x, cg.y + 1, {
    kind: 'carWreck',
    message: 'A rusted car, its doors open to the fog. Nobody remembers driving it here.',
  });

  // Talisman Tome (north-centre, the From map's Talisman Tome): a small ring of standing stones
  // around a flat slab in a clearing.
  const tt = L.talismanTome;
  for (const [dx, dy] of [[0, -2], [2, -1], [2, 1], [0, 2], [-2, 1], [-2, -1]]) {
    if (loc.tileAt(tt.x + dx, tt.y + dy) === TILE_TYPE.GRASS) {
      loc.addProp({ kind: 'standingStone', tx: tt.x + dx, ty: tt.y + dy, variant: (dx + dy + 6) % 3, solid: true });
    }
  }
  loc.addInteractable(tt.x, tt.y, {
    kind: 'talismanTome',
    message: 'A ring of small standing stones around a flat slab. The marks on it were not carved by anyone in the valley.',
  });

  // Farway Tree (south-centre, the From map's Farway/Bottle Tree): the second bottle tree at the
  // valley's south edge.
  const ft = L.farwayTree;
  loc.addProp({ kind: 'bottleTree', tx: ft.x, ty: ft.y, variant: 1, solid: true });
  loc.addInteractable(ft.x, ft.y, {
    kind: 'farwayTree',
    message: 'A second bottle tree at the valley\'s south edge. Its bottles face the other way.',
  });

  // Bottle Tree: a dead tree hung with bottles that hum when the fog leans in.
  const bt = L.bottleTree;
  loc.addProp({ kind: 'bottleTree', tx: bt.x, ty: bt.y, solid: true });
  loc.addInteractable(bt.x, bt.y, {
    kind: 'bottleTree',
    message: 'A dead tree hung with bottles. They hum when the fog leans in.',
  });

  // Log Cabin clearing on the lake's west shore: two enterable cabins, each a real `building()`
  // exterior whose door warps to its own one-room interior (CabinOne / CabinTwo).
  const cabin = (x0, y0, x1, y1, door, windows, warp, message, style) => {
    loc.building(x0, y0, x1, y1, door.x, door.y, style);
    loc.litWindows.push(...windows);
    loc.addInteractable(door.x, door.y, { kind: 'door', message });
    loc.addWarp(door.x, door.y, warp);
  };
  cabin(69, 5, 74, 10, L.cabinOne, [{ x: 70, y: 7, w: 2, h: 2 }, { x: 73, y: 7, w: 2, h: 2 }],
    { key: 'CabinOne', x: 6, y: 6, facing: FACING.UP }, 'The first cabin door.', 'cabin1');
  cabin(77, 7, 82, 12, L.cabinTwo, [{ x: 78, y: 9, w: 2, h: 2 }, { x: 81, y: 9, w: 2, h: 2 }],
    { key: 'CabinTwo', x: 6, y: 6, facing: FACING.UP }, 'The second cabin door.', 'cabin2');

  // The Colony House (the From map's big house on the upper hill) and its Greenhouse, north of
  // town: enterable `building()` exteriors with their own interiors. The Colony House's trail
  // runs south from its door down to the highway's diagonal at (70, 37).
  loc.building(66, 18, 74, 25, L.colonyHouse.x, L.colonyHouse.y, 'colony');
  loc.litWindows.push({ x: 68, y: 20, w: 2, h: 2 }, { x: 72, y: 20, w: 2, h: 2 });
  loc.addInteractable(L.colonyHouse.x, L.colonyHouse.y, { kind: 'door', message: 'The Colony House door.' });
  loc.addWarp(L.colonyHouse.x, L.colonyHouse.y, { key: 'ColonyHouse', x: 7, y: 7, facing: FACING.UP });
  carveTrail(loc, { x: L.colonyHouse.x, y: L.colonyHouse.y + 1 }, { x: L.colonyHouse.x, y: 37 });
  loc.building(77, 19, 82, 24, L.greenhouse.x, L.greenhouse.y, 'greenhouse');
  loc.litWindows.push({ x: 78, y: 21, w: 2, h: 2 }, { x: 80, y: 21, w: 2, h: 2 });
  loc.addInteractable(L.greenhouse.x, L.greenhouse.y, { kind: 'door', message: 'The Greenhouse door.' });
  loc.addWarp(L.greenhouse.x, L.greenhouse.y, { key: 'Greenhouse', x: 7, y: 7, facing: FACING.UP });

  // The Old Mill (the east woods' destination, reached by the dirt trail from the town's east
  // gate): an enterable `building()` mill house on the yard's north side with its own interior
  // (OldMill), a timber waterwheel against its east wall, the yard lamp (the third static light,
  // seeded from OVERWORLD_STATIC_LIGHTS) and the lake-shore inspect at the spill trail's west end.
  loc.building(105, 41, 111, 47, L.oldMill.x, L.oldMill.y, 'mill');
  loc.litWindows.push({ x: 106, y: 43, w: 2, h: 2 }, { x: 109, y: 43, w: 2, h: 2 });
  loc.addInteractable(L.oldMill.x, L.oldMill.y, { kind: 'door', message: 'The Old Mill door.' });
  loc.addWarp(L.oldMill.x, L.oldMill.y, { key: 'OldMill', x: 7, y: 7, facing: FACING.UP });
  loc.addProp({ kind: 'waterwheel', tx: L.millWheel.x, ty: L.millWheel.y, solid: true });
  loc.addInteractable(L.millWheel.x, L.millWheel.y, {
    kind: 'waterwheel',
    message: 'The mill wheel. A skin of green water sits in its buckets; it turns a finger\'s width when you lean on it.',
  });
  loc.addProp({ kind: 'lamp', tx: L.millLamp.x, ty: L.millLamp.y, solid: true });
  loc.addInteractable(L.millLamp.x, L.millLamp.y, {
    kind: 'lamp',
    message: 'The mill yard lamp. Its light holds the dark back to the pond\'s edge.',
  });
  loc.addInteractable(L.lakeEastShore.x, L.lakeEastShore.y, {
    kind: 'lakeShore',
    message: 'The lake\'s east shore. The water is very still, and the far bank is only pines.',
  });

  // Milestone 9: the five carved signposts at the valley's forks (hollowMap.SIGNPOSTS): a solid
  // post prop plus the direction line the farmer reads with USE / X.
  for (const post of SIGNPOSTS) {
    loc.addProp({ kind: 'signpost', tx: post.x, ty: post.y, solid: true });
    loc.addInteractable(post.x, post.y, { kind: 'signpost', message: post.text });
  }
}

/**
 * The overworld's water: the lake in the north-east, the small pond in the middle corridor, the
 * town tarn north-west of town and the Old Mill's millpond in the east woods.
 * @param {HollowLocation} loc
 */
function paintWater(loc) {
  const lake = OVERWORLD_LANDMARKS.lake;
  loc.fillRect(TILE_TYPE.WATER, lake.x0, lake.y0, lake.x1, lake.y1);
  roundPond(loc, lake);
  const pond = OVERWORLD_LANDMARKS.middlePond;
  loc.fillRect(TILE_TYPE.WATER, pond.x0, pond.y0, pond.x1, pond.y1);
  roundPond(loc, pond);
  // The small tarn just north of town (the From map's "Bundles" pond), near the highway's bend.
  const townPond = OVERWORLD_LANDMARKS.townPond;
  loc.fillRect(TILE_TYPE.WATER, townPond.x0, townPond.y0, townPond.x1, townPond.y1);
  roundPond(loc, townPond);
  // The Old Mill's millpond, filling the hollow south-east of the mill yard.
  const millpond = OVERWORLD_LANDMARKS.millpond;
  loc.fillRect(TILE_TYPE.WATER, millpond.x0, millpond.y0, millpond.x1, millpond.y1);
  roundPond(loc, millpond);
}

/**
 * The surrounding forest: a deterministic scatter of pines and boulders over the open ground
 * outside the three legacy regions. Seeded, so a rebuild is the same woods. A tile is skipped
 * when it or a neighbour is not plain grass (roads, water, walls, doors, mist, soil), or when the
 * tile / a neighbour carries a prop or an interactable — so landmarks and the highway always stay
 * clear and the road network is never walled off.
 * @param {HollowLocation} loc
 */
function scatterForest(loc) {
  const random = makeRandom(loc.seed ^ 0x5f0e57);

  const blocked = (tx, ty) => {
    if (overworldRegionAt(tx, ty) != null) return true; // the legacy regions keep their own planting
    if (loc.tileAt(tx, ty) !== TILE_TYPE.GRASS) return true;
    if (loc.getObjectAt(tx, ty) != null || loc.interactableAt(tx, ty) != null) return true;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (!loc.inBounds(x, y)) return true;
        if (loc.tileAt(x, y) !== TILE_TYPE.GRASS) return true;
        if (loc.interactableAt(x, y) != null) return true;
      }
    }
    return false;
  };

  let planted = 0;
  let guard = 0;
  while (planted < 520 && guard < 30000) {
    guard++;
    const tx = 2 + Math.floor(random() * (loc.width - 4));
    const ty = 2 + Math.floor(random() * (loc.height - 4));
    if (blocked(tx, ty)) continue;
    loc.addProp({ kind: 'tree', tx, ty, variant: Math.floor(random() * 3), solid: true });
    planted++;
  }
  let rocks = 0;
  guard = 0;
  while (rocks < 70 && guard < 6000) {
    guard++;
    const tx = 2 + Math.floor(random() * (loc.width - 4));
    const ty = 2 + Math.floor(random() * (loc.height - 4));
    if (blocked(tx, ty)) continue;
    loc.addProp({ kind: 'rock', tx, ty, solid: true });
    rocks++;
  }
}

/**
 * The SE Crash Site roadblock's state — the shared body of {@link buildOverworld} and
 * {@link applyHighwayState}. `false`: the Fallen Tree prop on the west shoulder and the four mist
 * tiles with their fade loop warps back to the NW entrance. `true` (Beacon #3 lit): the tree is
 * gone, the mist is PATH, the loop warps are unwired and the epilogue's exit tiles
 * ({@link isHighwayExitTile}, rows 91-94) are open. The outer boundary ring is never touched: the
 * bottom ring tile at y = 95 stays WALL both ways, so the exit road can never walk off the map.
 * Idempotent and reversible both ways.
 * @param {HollowLocation} loc the overworld
 * @param {boolean} highwayOpen
 * @returns {HollowLocation} loc
 */
function configureHighway(loc, highwayOpen) {
  const tree = OVERWORLD_LANDMARKS.fallenTree;
  const trigger = OVERWORLD_LOOP_WARP.triggerTiles;
  if (highwayOpen) {
    if (typeof loc.getObjectAt === 'function') {
      const existing = loc.getObjectAt(tree.x, tree.y);
      if (existing != null && existing.kind === 'tree') loc.removeObjectAt(tree.x, tree.y);
    }
    loc.addInteractable(tree.x, tree.y, {
      kind: 'highwayOpen',
      message: 'The highway runs open to the world beyond. Vance waits at the cleared edge.',
    });
    for (const t of trigger) {
      loc.setTile(TILE_TYPE.PATH, t.x, t.y);
      loc.removeWarp(t.x, t.y);
    }
    // Q-166: with the highway open the fog lifts off the firebreak too, so its trees can be chopped.
    setCrashSiteFlanksLocked(loc, false);
    return loc;
  }
  const hasTree = typeof loc.getObjectAt === 'function' && loc.getObjectAt(tree.x, tree.y) != null;
  // Q-166: the Fallen Tree is fog-bound scenery - the axe reports the fog, never a felled tree.
  if (!hasTree) loc.addProp({ kind: 'tree', tx: tree.x, ty: tree.y, variant: 1, solid: true, locked: true, fallen: true });
  loc.addInteractable(tree.x, tree.y, {
    kind: 'fallenTree',
    message: 'The highway tree is down. The fog will not let you pass — not yet.',
  });
  for (const t of trigger) {
    loc.setTile(TILE_TYPE.MIST, t.x, t.y);
    loc.addWarp(t.x, t.y, { ...OVERWORLD_LOOP_LANDING, fade: true });
  }
  // Q-166: while the highway is closed the firebreak stays fog-bound, so the roadblock holds.
  setCrashSiteFlanksLocked(loc, true);
  return loc;
}

/**
 * The Crash Site firebreak (Gate-2 blocker 3): the SE road's shoulders get a dense line of solid
 * trees on both sides (columns 79 and 82, rows 83-94), so the road columns 80-81 are the only
 * way down to the mist and the exit road. Before Beacon #3 the only way past the roadblock is the
 * Loop Warp; without the firebreak the shoulders would form a walkable grass bypass — the forest
 * scatter keeps every tile next to the road clear, so nothing else seals them. The Fallen Tree's
 * own tile (79,88) already holds its prop and is never stacked.
 * @param {HollowLocation} loc the overworld
 * @returns {HollowLocation} loc
 */
function sealCrashSiteFlanks(loc, highwayOpen = false) {
  const fallen = OVERWORLD_LANDMARKS.fallenTree;
  for (let ty = 83; ty <= 94; ty++) {
    for (const tx of [fallen.x, fallen.x + 3]) {
      // (79,88) is the Fallen Tree's own tile: the tree prop IS the seal while the highway is
      // closed, and the flip's removal leaves the gap the fresh open build has (snapshot parity).
      if (tx === fallen.x && ty === fallen.y) continue;
      if (loc.getObjectAt(tx, ty) != null) continue; // never stack
      // Q-166: closed-world flanks are fog-bound (locked) so they cannot be chopped to slip past
      // the roadblock; an open build plants them choppable, matching the highway flip's unlock.
      loc.addProp({ kind: 'tree', tx, ty, variant: (tx + ty) % 3, solid: true, locked: !highwayOpen });
    }
  }
  return loc;
}

/**
 * Q-166: sets the fog-bound lock on the Crash Site firebreak trees (both shoulders, rows 83-94,
 * the Fallen Tree's own tile excepted). While the highway is closed the trees cannot be chopped,
 * so the only way down to the mist stays the road; once Beacon #3 opens the highway they unlock.
 * Idempotent; called by {@link configureHighway} on every build/flip (the props may not exist yet
 * when the fresh build runs, which is why {@link sealCrashSiteFlanks} also takes the flag).
 * @param {HollowLocation} loc the overworld
 * @param {boolean} locked
 */
function setCrashSiteFlanksLocked(loc, locked) {
  if (typeof loc.getObjectAt !== 'function') return;
  const fallen = OVERWORLD_LANDMARKS.fallenTree;
  for (let ty = 83; ty <= 94; ty++) {
    for (const tx of [fallen.x, fallen.x + 3]) {
      if (tx === fallen.x && ty === fallen.y) continue;
      const prop = loc.getObjectAt(tx, ty);
      if (prop != null && prop.kind === 'tree') prop.locked = locked;
    }
  }
}

/**
 * Builds the unified overworld (120x96): the three legacy zone layouts composed by origin, the
 * winding NW -> SE highway, the connecting trails (Homestead -> woods, east gate -> Old Mill ->
 * lake east shore), the lake and ponds, the Fromville-inspired landmarks, the forest scatter, the
 * Mine Entrance Arch (south / south-west) and the SE Crash Site roadblock. `{ highwayOpen }`
 * derives the Beacon #3 state (tree cleared, mist lifted, exit
 * open); `{ woodsLit }` derives Beacon #2's state (glade fog lifted, deeper forage seeded).
 * @param {{ highwayOpen?: boolean, woodsLit?: boolean }} [options]
 * @returns {HollowLocation}
 */
export function buildOverworld({ highwayOpen = false, woodsLit = false } = {}) {
  const loc = new HollowLocation({
    key: OVERWORLD_KEY, name: 'The Hollow', width: OVERWORLD_WIDTH, height: OVERWORLD_HEIGHT,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x0e0a11,
  });
  // The outer ring: solid all the way round, NO openings. The collision core lets a character walk
  // out of bounds, so the ring is the only border guard — the NW highway meets the ring at the
  // west edge (the road tiles stop at x = 1) and the SE exit road ends at y = 94 inside the ring.
  loc.wallRing();

  // 1. The three legacy regions, translated by their origins (interior + props + doors).
  stampZone(loc, 'homestead', buildHomesteadLayout());
  stampZone(loc, 'crossroads', buildCrossroadsLayout());
  stampZone(loc, 'woods', buildDeepWoodsLayout({ woodsLit }));

  // 2. The winding NW -> SE highway (layout pass — a longer continuous diagonal): it enters at
  //    the NW edge (west boundary, around row 6), cuts diagonally through the Homestead's west
  //    gate, runs one tile tall along the hill's row 20 (the legacy east road's shape; keeps the
  //    Night-1 rail watcher's pinned tile (28,21) = legacy (24,19) on grass), exits the east gate
  //    (51,20), runs diagonally down to the town's north avenue (x 71-72, top row 38), passes
  //    through the town loop / main street and the south avenue, then runs SE to the Crash Site
  //    roadblock on the vertical road x 80-81 (rows 82-94).
  const G = OVERWORLD_LANDMARKS;
  carveRoad(loc, { x: G.highwayEntry.x, y: G.highwayEntry.y }, { x: G.homesteadWestGate.x, y: G.homesteadWestGate.y });
  loc.fillRect(TILE_TYPE.PATH, G.homesteadWestGate.x, G.homesteadWestGate.y, G.homesteadEastGate.x, G.homesteadEastGate.y);
  carveRoad(loc, { x: G.homesteadEastGate.x, y: G.homesteadEastGate.y }, { x: G.townAvenue.x0, y: G.townAvenue.y0 });
  // The town's main street (legacy rows 16-17 -> overworld rows 54-55) from west gate to east gate.
  loc.fillRect(TILE_TYPE.PATH, G.crossroadsWestGate.x, G.crossroadsWestGate.y, G.crossroadsEastGate.x, G.crossroadsEastGate.y + 1);
  carveRoad(loc, { x: G.townAvenue.x0, y: G.townAvenue.y1 }, { x: 80, y: 82 });
  carveRoad(loc, { x: 80, y: 82 }, { x: 80, y: 93 });

  // 3. The trail between the Homestead's south gate and the Deep Woods' north gate, and the stub
  //    from the woods' south trail end to the Mine Entrance Arch (the arch sits on the trail end
  //    tile itself; the landing tile north of it is forced walkable and cleared of any pine).
  carveTrail(loc, { x: G.homesteadSouthGate.x, y: G.homesteadSouthGate.y }, { x: G.woodsNorthGate.x, y: G.woodsNorthGate.y });
  for (const p of [G.mineLanding, G.mineArch]) {
    if (typeof loc.getObjectAt === 'function' && loc.getObjectAt(p.x, p.y) != null) loc.removeObjectAt(p.x, p.y);
    loc.setTile(TILE_TYPE.PATH, p.x, p.y);
  }

  // 3b. The east trail to the Old Mill: it leaves the town's east gate (96,54), runs east to
  //     (100,54), climbs north-east to the mill yard, follows the frontage at row 48 (the door
  //     landing (108,48) below `oldMill`, the lamp at (112,47) and the pond south of it), then
  //     turns north up column 115 and west along row 16 to the lake's east shore.
  carveTrail(loc, { x: G.eastTrail.x, y: G.eastTrail.y }, { x: 100, y: 54 });
  carveTrail(loc, { x: 100, y: 54 }, { x: 105, y: 49 });
  carveTrail(loc, { x: 105, y: 49 }, { x: 105, y: 48 });
  carveTrail(loc, { x: 105, y: 48 }, { x: 114, y: 48 });
  carveTrail(loc, { x: 114, y: 48 }, { x: 115, y: 47 });
  carveTrail(loc, { x: 115, y: 47 }, { x: 115, y: 16 });
  carveTrail(loc, { x: 115, y: 16 }, { x: G.lakeEastShore.x, y: G.lakeEastShore.y });

  // 4. The legacy Homestead north mine opening is sealed: its old ring tile (legacy 23,0 ->
  //    overworld (27,2)) holds a boulder, while (27,3) — legacy (23,1), where a migrated v5 save
  //    might stand — stays walkable grass beside it.
  loc.addProp({ kind: 'rock', tx: 27, ty: 2, solid: true });

  // 5. The Mine Entrance Arch (south / south-west): the step-on warp to the Mine lobby. The
  //    lobby's exit ladder and the KeyM lift land on `mineLanding` (28,93), never on the warp.
  loc.addProp({ kind: 'mineArch', tx: G.mineArch.x, ty: G.mineArch.y, solid: false });
  loc.addInteractable(G.mineArch.x, G.mineArch.y, {
    kind: 'mineArch',
    message: 'The mine entrance arch. Cold air breathes out of the dark.',
  });
  loc.addWarp(G.mineArch.x, G.mineArch.y, { ...MINE_LOBBY });

  // 6. Ponds, the lake, and the Fromville-inspired landmarks.
  paintWater(loc);
  addLandmarks(loc);

  // 7. The SE Crash Site roadblock (Fallen Tree + mist loop warps, or the open exit).
  configureHighway(loc, highwayOpen);

  // 8. The forest scatter last, so every road, pond, landmark and the Crash Site are already on
  //    the grid and stay clear; then the Crash Site's tree firebreak along the road shoulders
  //    (the scatter never plants next to a road, so these flanks are placed here).
  scatterForest(loc);
  sealCrashSiteFlanks(loc, highwayOpen);

  // Q-166 (save v8): the pristine tree/rock layout is the baseline `applySceneryChanges`
  // reconciles loaded saves against. Taken last, so it includes the Fallen Tree (closed builds)
  // and the firebreak flanks.
  loc.sceneryBaseline = [...loc.objects.values()]
    .filter((p) => p != null && (p.kind === 'tree' || p.kind === 'rock'))
    .map((p) => ({
      kind: p.kind, tx: p.tx, ty: p.ty, variant: p.variant ?? 0, solid: p.solid === true, locked: p.locked === true,
      fallen: p.fallen === true,
    }));

  return loc;
}

/**
 * Seeds Beacon #2's deeper forage patches into the overworld — idempotent (an occupied tile is
 * skipped, never stacked) so a relight and a fresh `woodsLit` build land the same woods.
 * @param {HollowLocation} loc the overworld
 * @returns {HollowLocation} loc, for chaining
 */
export function seedDeepForaging(loc) {
  for (const spot of OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS) {
    if (typeof loc.getObjectAt === 'function' && loc.getObjectAt(spot.tx, spot.ty) != null) continue;
    loc.addProp({ kind: 'ghostCap', tx: spot.tx, ty: spot.ty, solid: false });
    loc.addInteractable(spot.tx, spot.ty, {
      kind: 'ghostCap',
      message: 'Ghost-Caps. Pale and cold to the touch — they only fruit after dark.',
    });
  }
  return loc;
}

/**
 * Milestone 5's in-place relight application, Milestone 8's overworld coordinates. The shell calls
 * this right after `relightBeacon` flips the flag, so a relit world and a world rebuilt from a lit
 * save are identical without a teardown (Q-7):
 *
 *   homestead  Beacon #1's crown lights — the prop's `lit` and the interactable's line.
 *   woods      the same on Beacon #2, plus the glade's fog ring lifts back to grass and the
 *              deeper forage patches seed.
 *
 * Idempotent. The Mine beacon has no world entry here (its brazier seed light is gated in
 * commands.js `enterMineLevel` off the same flag).
 * @param {HollowLocation} loc the overworld location
 * @param {'homestead'|'woods'} id the beacon id
 * @returns {HollowLocation} loc, for chaining
 */
export function applyBeaconRelight(loc, id) {
  if (id === 'homestead') {
    const b = OVERWORLD_LANDMARKS.beacon1;
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(b.x, b.y) : null;
    if (prop != null) prop.lit = true;
    const info = loc.interactableAt(b.x, b.y);
    if (info != null) {
      info.message = 'Beacon #1 — its flame burns steady in the dark. Its warmth refills your lantern.';
    }
    return loc;
  }
  if (id === 'woods') {
    const b = OVERWORLD_LANDMARKS.beacon2;
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(b.x, b.y) : null;
    if (prop != null) prop.lit = true;
    // The glade fog lifts: the ring's MIST tiles go back to grass; the baked terrain redraws from
    // the grid (`bakeTerrain` is a no-op under Node — the headless suites stay paint-free).
    for (const t of gladeBorderTiles()) {
      if (loc.tileAt(t.x, t.y) === TILE_TYPE.MIST) loc.setTile(TILE_TYPE.GRASS, t.x, t.y);
    }
    loc.bakeTerrain();
    seedDeepForaging(loc);
    const info = loc.interactableAt(b.x, b.y);
    if (info != null) {
      info.message = 'Beacon #2 — lit, its glow pushing back the glade mist. It refills your lantern.';
    }
    return loc;
  }
  return loc;
}

/**
 * Milestone 5's inverse of {@link applyBeaconRelight} — the KeyR fresh-run flip that puts a lit
 * world back to its dark build state (homestead: crown cold; woods: glade fog returns, the deeper
 * Ghost-Cap patches leave, the terrain redraws). Idempotent.
 * @param {HollowLocation} loc the overworld location
 * @param {'homestead'|'woods'} id the beacon id
 * @returns {HollowLocation} loc, for chaining
 */
export function applyBeaconUnlight(loc, id) {
  if (id === 'homestead') {
    const b = OVERWORLD_LANDMARKS.beacon1;
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(b.x, b.y) : null;
    if (prop != null) prop.lit = false;
    const info = loc.interactableAt(b.x, b.y);
    if (info != null) {
      info.message = 'Beacon #1. Its crown is cold — oil-soaked wood and copper, the old way. It could be relit.';
    }
    return loc;
  }
  if (id === 'woods') {
    const b = OVERWORLD_LANDMARKS.beacon2;
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(b.x, b.y) : null;
    if (prop != null) prop.lit = false;
    // The glade fog returns: the ring tiles go back under MIST whatever they grew into.
    for (const t of gladeBorderTiles()) loc.setTile(TILE_TYPE.MIST, t.x, t.y);
    // The deeper patches leave — the clearings' own Ghost-Caps (built unconditionally) stay.
    for (const spot of OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS) {
      loc.removeInteractable(spot.tx, spot.ty);
      if (typeof loc.getObjectAt === 'function' && loc.getObjectAt(spot.tx, spot.ty)?.kind === 'ghostCap') {
        loc.removeObjectAt(spot.tx, spot.ty);
      }
    }
    loc.bakeTerrain();
    const info = loc.interactableAt(b.x, b.y);
    if (info != null) {
      info.message = 'Beacon #2. Its crown is cold under the glade mist — iron, moon-bloom and shadow dust would wake it.';
    }
    return loc;
  }
  return loc;
}

/**
 * Milestone 5's in-place Highway Exit flip, Milestone 8's SE Crash Site coordinates on the
 * unified overworld. Idempotent and reversible both ways: a Beacon #3 relight, a KeyR reset and
 * a loaded save's rebuild all land the identical overworld, and the town characters' live
 * locations never need rebuilding.
 * @param {HollowLocation} loc the overworld location
 * @param {boolean} highwayOpen true once Beacon #3 is lit (`state.beacons.mine`)
 * @returns {HollowLocation} loc, for chaining
 */
export function applyHighwayState(loc, highwayOpen) {
  configureHighway(loc, highwayOpen);
  loc.bakeTerrain();
  return loc;
}

/**
 * One interior builder: floor, solid wall ring, a south-face door that warps back out to the
 * exterior landing (in the unified overworld at the door's landmark tile), and the room's props
 * with their one-line stub interactions. The room's exit is the step-on door tile (doorX,
 * height - 1); door warps land two tiles north of it (doorX, height - 3, facing UP), and a held
 * direction is dropped on arrival (game.js WARPED) so the approach step can never chain back out.
 * @param {Object} options
 * @param {string} options.key @param {string} options.name
 * @param {number} options.width @param {number} options.height
 * @param {number} options.doorX the south-wall door tile
 * @param {{ key: string, x: number, y: number, facing?: number }} options.exit the overworld landing
 * @param {Array<HollowPropSpec & { message?: string, interactKind?: string }>} options.props
 * @param {number} [options.seed]
 * @param {boolean} [options.curfewLocked=false] the town interiors lock at 18:00
 * @returns {HollowLocation}
 */
function buildInterior({ key, name, width, height, doorX, exit, props, seed, curfewLocked = false }) {
  const loc = new HollowLocation({
    key, name, width, height,
    isOutdoors: false, fill: TILE_TYPE.FLOOR, seed: seed ?? 0x1e5a00,
    curfewLocked,
  });
  loc.wallRing([[doorX, height - 1]]);

  // The door: walkable, warps back out to the porch landing facing away from the building.
  loc.addInteractable(doorX, height - 1, { kind: 'door', message: 'The door.' });
  loc.addWarp(doorX, height - 1, { ...exit, facing: exit.facing ?? FACING.DOWN });
  // Q-168: the arrival tile (two north of the exit door) — the serializer's fallback landing for an
  // old save whose tile no longer exists after a room shrinks.
  loc.entryTile = { x: doorX, y: height - 3 };

  for (const spec of props) {
    const { message, interactKind, ...propSpec } = spec;
    const prop = loc.addProp(propSpec);
    if (message) {
      // Q-168: a multi-tile prop registers its interactable on every footprint tile, so the bed,
      // table, window or counter can be used from whichever side the farmer approaches.
      const kind = interactKind ?? 'prop';
      for (let dy = 0; dy < prop.h; dy++) {
        for (let dx = 0; dx < prop.w; dx++) {
          loc.addInteractable(propSpec.tx + dx, propSpec.ty + dy, { kind, message });
        }
      }
    }
  }
  return loc;
}

/**
 * Builds the hollow world: the ONE unified outdoor `Overworld` location (120x96) plus the twelve
 * warp-connected interiors — one for every building with a door. The shell registers the returned
 * map beside `'Farm'` and `'Mine'`.
 *
 * `highwayOpen` clears the SE Crash Site roadblock and opens the Highway Exit; `woodsLit` lifts
 * the Deep Woods glade fog and seeds the deeper forage. A fresh run passes neither; a loaded save
 * passes the serializer's beacons bag.
 * @param {{ highwayOpen?: boolean, woodsLit?: boolean }} [options]
 * @returns {{ locations: Map<string, HollowLocation> }}
 */
export function buildHollowWorld({ highwayOpen = false, woodsLit = false } = {}) {
  const overworld = buildOverworld({ highwayOpen, woodsLit });
  const L = OVERWORLD_LANDMARKS;

  // Q-168 Farmhouse Cozy Pass: the room shrinks from 14x10 to 11x8 (9x6 walkable, 54 tiles) and is
  // zoned with multi-tile furniture — a 2x2 bed + nightstand + chest + 3x2 rug in the bedroom
  // corner, a curtained 2x1 window and wall pictures on the north wall, and a kitchen nook with a
  // 2x1 counter, stove, cupboard and 2x2 table + two chairs. A clear lane runs from the door up
  // the centre column; every footprint touches walkable floor.
  const farmhouse = buildInterior({
    key: 'Farmhouse', name: 'Farmhouse', width: 11, height: 8, doorX: 5, seed: 0x3a9b00,
    exit: { key: OVERWORLD_KEY, x: L.porch.x, y: L.porch.y },
    props: [
      { kind: 'bed', tx: 1, ty: 1, w: 2, h: 2, solid: true, interactKind: 'bed', message: 'The bed. Sleep until morning.' },
      { kind: 'nightstand', tx: 3, ty: 1, solid: true, message: 'The nightstand. A candle stub and a folded note.' },
      { kind: 'chest', tx: 1, ty: 3, solid: true, message: 'The storage chest. Home is where the clutter is.' },
      { kind: 'rug', tx: 2, ty: 3, w: 3, h: 2, solid: false, decal: true },
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'The north window. Fog presses against the glass.' },
      { kind: 'picture', tx: 2, ty: 0, solid: false },
      { kind: 'picture', tx: 7, ty: 0, solid: false, variant: 1 },
      { kind: 'counter', tx: 6, ty: 1, w: 2, h: 1, solid: true, message: 'The kitchen counter. A kettle and two clay bowls.' },
      { kind: 'stove', tx: 8, ty: 1, solid: true, message: 'The wood stove ticks as it cools.' },
      { kind: 'cabinet', tx: 9, ty: 1, solid: true, message: 'The kitchen cupboard. Plates, jars and a chipped mug.' },
      { kind: 'table', tx: 6, ty: 3, w: 2, h: 2, solid: true, message: 'The kitchen table. A candle and yesterday\'s mug.' },
      { kind: 'chair', tx: 8, ty: 3, solid: true },
      { kind: 'chair', tx: 6, ty: 5, solid: true },
      { kind: 'coatRack', tx: 2, ty: 6, solid: true, message: 'The coat rack. A waxed coat and a scarf that smells of woodsmoke.' },
      { kind: 'plantPot', tx: 9, ty: 5, solid: true },
    ],
  });

  // Q-169 Interior Cozy Pass: every interior is compact and furnished with the Farmhouse kit
  // (multi-tile furniture + decal rugs), while the M9 station prop anchors and their approach tiles
  // stay exactly where the station rules expect them.
  const forge = buildInterior({
    key: 'Forge', name: 'The Forge', width: 12, height: 9, doorX: 6, seed: 0x4f0a33,
    curfewLocked: true,
    exit: { key: OVERWORLD_KEY, x: L.forgeLanding.x, y: L.forgeLanding.y },
    props: [
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'The forge window. The glow of the forge never reaches past the glass.' },
      { kind: 'furnace', tx: 8, ty: 1, w: 2, h: 2, solid: true, message: 'The smelting furnace. Cold, but not unused.' },
      { kind: 'anvil', tx: 2, ty: 2, w: 2, h: 1, solid: true, message: 'The anvil. It has heard better days.' },
      { kind: 'counter', tx: 2, ty: 4, w: 2, h: 1, solid: true, message: 'The forge counter. Tools to be mended, someday.' },
      { kind: 'rack', tx: 8, ty: 4, w: 2, h: 1, solid: true, message: 'The weapon rack. Empty, for now.' },
      { kind: 'cabinet', tx: 10, ty: 1, solid: true, message: 'The tool cupboard. Tongs and a whetstone worn to a crescent.' },
      { kind: 'rug', tx: 3, ty: 5, w: 3, h: 2, solid: false, decal: true },
      { kind: 'plantPot', tx: 10, ty: 6, solid: true },
    ],
  });

  const apothecary = buildInterior({
    key: 'Apothecary', name: 'The Apothecary', width: 12, height: 9, doorX: 6, seed: 0x5a9c00,
    curfewLocked: true,
    exit: { key: OVERWORLD_KEY, x: L.apothecaryLanding.x, y: L.apothecaryLanding.y },
    props: [
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'The shop window. Dust and dried lavender press against the glass.' },
      { kind: 'press', tx: 8, ty: 1, w: 2, h: 2, solid: true, message: 'The oil press. It smells of pine and rain.' },
      { kind: 'counter', tx: 2, ty: 2, w: 2, h: 1, solid: true, message: 'The herbalist counter. Jars of things half-named.' },
      { kind: 'cabinet', tx: 10, ty: 1, solid: true, message: 'The herb cupboard. Bundles drying on every shelf.' },
      { kind: 'plantPot', tx: 1, ty: 4, solid: true },
      { kind: 'planter', tx: 2, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'planter', tx: 4, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'planter', tx: 8, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'planter', tx: 10, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'rug', tx: 4, ty: 5, w: 3, h: 2, solid: false, decal: true },
    ],
  });

  const diner = buildInterior({
    key: 'Diner', name: 'Roadside Diner', width: 14, height: 10, doorX: 7, seed: 0x6d1e57,
    curfewLocked: true,
    // The exterior door faces north (the building sits south of the street), so the porch landing
    // is the stub tile just north of it, facing back up the stub toward the street.
    exit: { key: OVERWORLD_KEY, x: L.dinerLanding.x, y: L.dinerLanding.y, facing: FACING.UP },
    props: [
      { kind: 'window', tx: 6, ty: 1, w: 2, h: 1, solid: false, message: 'The diner window. The fog sits in the booths outside.' },
      { kind: 'counter', tx: 2, ty: 2, w: 3, h: 1, solid: true, message: 'The diner counter. Coffee, once there is a diner.' },
      { kind: 'board', tx: 12, ty: 1, solid: true, interactKind: 'board', message: 'The town notice board. Most of the notices are older than the fog.' },
      { kind: 'jukebox', tx: 11, ty: 1, solid: true, message: 'The jukebox. One song left in it, and it skips.' },
      { kind: 'table', tx: 8, ty: 3, w: 2, h: 2, solid: true, message: 'A middle table. A sugar jar and a ketchup bottle.' },
      { kind: 'chair', tx: 7, ty: 3, solid: true },
      { kind: 'chair', tx: 10, ty: 4, solid: true },
      { kind: 'booth', tx: 1, ty: 5, w: 2, h: 2, solid: true, message: 'A booth. The seat still holds the warmth of nobody.' },
      { kind: 'booth', tx: 11, ty: 5, w: 2, h: 2, solid: true, message: 'A booth. The seat still holds the warmth of nobody.' },
      { kind: 'rug', tx: 6, ty: 6, w: 3, h: 2, solid: false, decal: true },
      { kind: 'plantPot', tx: 12, ty: 7, solid: true },
    ],
  });

  const watchtower = buildInterior({
    key: 'Watchtower', name: 'The Watchtower', width: 11, height: 9, doorX: 5, seed: 0x7a2b00,
    curfewLocked: true,
    exit: { key: OVERWORLD_KEY, x: L.watchtowerLanding.x, y: L.watchtowerLanding.y, facing: FACING.UP },
    props: [
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'A slit window over the town. The fog is thick below.' },
      { kind: 'bench', tx: 7, ty: 1, w: 2, h: 1, solid: true, message: 'The ward workbench. Chalk wards, half-erased.' },
      { kind: 'rope', tx: 2, ty: 1, solid: false, message: 'The bell rope. It would carry a long way — if there were a bell.' },
      { kind: 'table', tx: 4, ty: 3, w: 2, h: 2, solid: true, message: 'The valley map table. The hollow is smaller than it used to be.' },
      { kind: 'chair', tx: 6, ty: 3, solid: true },
      { kind: 'rack', tx: 1, ty: 5, w: 2, h: 1, solid: true, message: 'A rack of pikes and a dented lantern.' },
      { kind: 'rug', tx: 3, ty: 5, w: 3, h: 2, solid: false, decal: true },
      { kind: 'plantPot', tx: 9, ty: 6, solid: true },
    ],
  });

  // ---- The rest of the valley: every other building with a door is enterable too ---------------

  const clinic = buildInterior({
    key: 'Clinic', name: 'The Clinic', width: 13, height: 9, doorX: 6, seed: 0x6c1100,
    curfewLocked: true,
    exit: { key: OVERWORLD_KEY, x: L.clinicLanding.x, y: L.clinicLanding.y },
    props: [
      { kind: 'window', tx: 5, ty: 1, w: 2, h: 1, solid: false, message: 'The back window. The fog sits close against the glass.' },
      { kind: 'counter', tx: 2, ty: 2, w: 2, h: 1, solid: true, message: 'The clinic desk. An appointment ledger lies open; every name is crossed out but one.' },
      { kind: 'bedClinic', tx: 10, ty: 2, w: 2, h: 2, solid: true, message: 'An examination cot. The sheet is crisp, and a folded blanket waits at the foot.' },
      { kind: 'cabinet', tx: 11, ty: 5, solid: true, message: 'A medicine cabinet. Gauze, iodine, and a brown bottle labelled DO NOT.' },
      { kind: 'bench', tx: 2, ty: 5, w: 2, h: 1, solid: true, message: 'The waiting bench. Three seats, none of them comfortable.' },
      { kind: 'planter', tx: 11, ty: 7, solid: true, message: 'A window box of feverfew and mint. Someone still waters it.' },
      { kind: 'rug', tx: 4, ty: 4, w: 3, h: 2, solid: false, decal: true },
    ],
  });

  const churchPews = [
    [2, 5], [3, 5], [4, 5], [5, 5], [9, 5], [10, 5], [11, 5], [12, 5],
    [2, 7], [3, 7], [4, 7], [5, 7], [9, 7], [10, 7], [11, 7], [12, 7],
  ].map(([tx, ty]) => ({ kind: 'pew', tx, ty, solid: true, message: 'A pew. The varnish is worn where hands rest.' }));
  const church = buildInterior({
    key: 'Church', name: 'The Church', width: 14, height: 10, doorX: 7, seed: 0xc40000,
    curfewLocked: true,
    exit: { key: OVERWORLD_KEY, x: L.churchLanding.x, y: L.churchLanding.y },
    props: [
      { kind: 'window', tx: 6, ty: 1, w: 2, h: 1, solid: false, variant: 1, message: 'The tall window behind the altar. Coloured glass, and the grey fog beyond it.' },
      { kind: 'altar', tx: 5, ty: 2, w: 3, h: 1, solid: true, message: 'The altar. A white cloth, a cold candle, and an offering plate with nothing in it.' },
      { kind: 'table', tx: 11, ty: 3, solid: true, message: 'A side table. A stack of hymnals and a box of tall candles.' },
      ...churchPews,
      { kind: 'rug', tx: 6, ty: 4, w: 3, h: 2, solid: false, decal: true },
      { kind: 'plantPot', tx: 1, ty: 1, solid: true },
      { kind: 'plantPot', tx: 12, ty: 1, solid: true },
    ],
  });

  const colonyHouse = buildInterior({
    key: 'ColonyHouse', name: 'The Colony House', width: 15, height: 10, doorX: 7, seed: 0xc01000,
    exit: { key: OVERWORLD_KEY, x: L.colonyHouseLanding.x, y: L.colonyHouseLanding.y },
    props: [
      { kind: 'window', tx: 7, ty: 1, w: 2, h: 1, solid: false, message: 'The big window. The valley falls away past the glass, grey under the fog.' },
      { kind: 'bed', tx: 10, ty: 1, w: 2, h: 2, solid: true, variant: 1, message: 'A bunk. Blankets folded square, a pillow plumped for someone who has not come back.' },
      { kind: 'bed', tx: 12, ty: 1, w: 2, h: 2, solid: true, variant: 2, message: 'Another bunk. A child\'s drawing is pinned to the frame.' },
      { kind: 'cabinet', tx: 1, ty: 1, solid: true, message: 'A tall cupboard. Mismatched mugs, chipped plates, and a jar of buttons.' },
      { kind: 'counter', tx: 1, ty: 3, w: 2, h: 1, solid: true, message: 'The kitchen counter. A bread board and a row of mismatched mugs.' },
      { kind: 'table', tx: 5, ty: 4, w: 2, h: 2, solid: true, message: 'The long table. Enough chairs for a dozen people, and only one plate set out.' },
      { kind: 'chair', tx: 4, ty: 4, solid: true },
      { kind: 'chair', tx: 7, ty: 4, solid: true },
      { kind: 'stove', tx: 12, ty: 5, w: 2, h: 2, solid: true, message: 'The hearth. Cold ash, and a kettle still on its hook.' },
      { kind: 'plantPot', tx: 13, ty: 4, solid: true, message: 'A pot of geraniums on the sill. Red, and stubbornly alive.' },
      { kind: 'bench', tx: 4, ty: 7, w: 2, h: 1, solid: true, message: 'A bench by the wall. Someone has scratched tally marks into the arm.' },
      { kind: 'rug', tx: 6, ty: 6, w: 3, h: 2, solid: false, decal: true },
      { kind: 'coatRack', tx: 1, ty: 8, solid: true },
    ],
  });

  const greenhouse = buildInterior({
    key: 'Greenhouse', name: 'The Greenhouse', width: 14, height: 10, doorX: 7, seed: 0x9ee000,
    exit: { key: OVERWORLD_KEY, x: L.greenhouseLanding.x, y: L.greenhouseLanding.y },
    props: [
      { kind: 'window', tx: 6, ty: 1, w: 2, h: 1, solid: false, message: 'The glass roof. Fog beads on the panes and does not fall.' },
      { kind: 'planter', tx: 3, ty: 2, solid: true, message: 'A raised planter. Tomato vines climb their stakes, heavy with fruit nobody picks.' },
      { kind: 'planter', tx: 5, ty: 2, solid: true, message: 'A raised planter. Something broad-leaved and glossy crowds every inch of soil.' },
      { kind: 'planter', tx: 9, ty: 2, solid: true, message: 'A raised planter. Cucumbers hang like green bells among the leaves.' },
      { kind: 'planter', tx: 11, ty: 2, solid: true, message: 'A raised planter. Chili plants, small and fierce, in tidy rows.' },
      { kind: 'planter', tx: 3, ty: 4, solid: true, message: 'A raised planter. Herbs: basil, dill, and a mint that will not be contained.' },
      { kind: 'planter', tx: 5, ty: 4, solid: true, message: 'A raised planter. Melons swell under their leaves, almost ripe.' },
      { kind: 'planter', tx: 9, ty: 4, solid: true, message: 'A raised planter. Runner beans climb a frame of tied canes.' },
      { kind: 'planter', tx: 11, ty: 4, solid: true, message: 'A raised planter. Strawberries, flowering and fruiting at once.' },
      { kind: 'table', tx: 2, ty: 7, w: 2, h: 2, solid: true, message: 'The potting bench. Seed packets sorted in a system only one person understood.' },
      { kind: 'cabinet', tx: 12, ty: 7, solid: true, message: 'A tool cupboard. Trowels, twine, and a watering can gone green with moss.' },
      { kind: 'plantPot', tx: 12, ty: 4, solid: true },
      { kind: 'rug', tx: 6, ty: 5, w: 3, h: 2, solid: false, decal: true },
    ],
  });

  const cabinOne = buildInterior({
    key: 'CabinOne', name: 'The First Cabin', width: 12, height: 9, doorX: 6, seed: 0xca6101,
    exit: { key: OVERWORLD_KEY, x: L.cabinOneLanding.x, y: L.cabinOneLanding.y },
    props: [
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'A small window. The shutters are latched from the inside.' },
      { kind: 'bed', tx: 1, ty: 1, w: 2, h: 2, solid: true, message: 'A narrow cot. The blanket is rough grey wool, folded tight.' },
      { kind: 'stove', tx: 1, ty: 4, solid: true, message: 'A pot-bellied stove. Long cold.' },
      { kind: 'table', tx: 7, ty: 1, w: 2, h: 2, solid: true, message: 'A little table. An oil lamp and a tin plate, wiped clean.' },
      { kind: 'chair', tx: 6, ty: 2, solid: true },
      { kind: 'cabinet', tx: 9, ty: 6, solid: true, message: 'A cupboard. Empty jars, a coil of twine, and a hand axe gone to rust.' },
      { kind: 'chest', tx: 10, ty: 1, solid: true, message: 'A footlocker. A folded oilskin and a tin cup.' },
      { kind: 'rug', tx: 3, ty: 4, w: 3, h: 2, solid: false, decal: true },
      { kind: 'coatRack', tx: 2, ty: 6, solid: true },
    ],
  });

  const cabinTwo = buildInterior({
    key: 'CabinTwo', name: 'The Second Cabin', width: 12, height: 9, doorX: 6, seed: 0xca6102,
    exit: { key: OVERWORLD_KEY, x: L.cabinTwoLanding.x, y: L.cabinTwoLanding.y },
    props: [
      { kind: 'window', tx: 4, ty: 1, w: 2, h: 1, solid: false, message: 'A small window. The glass is warm to the touch.' },
      { kind: 'bed', tx: 8, ty: 2, w: 2, h: 2, solid: true, variant: 2, message: 'A low bunk. The blanket is new wool, the colour of rust.' },
      { kind: 'stove', tx: 2, ty: 2, solid: true, message: 'The stove is warm. Somebody was here, and meant to come back.' },
      { kind: 'table', tx: 2, ty: 4, w: 2, h: 2, solid: true, message: 'A table set for two. One cup is still half full.' },
      { kind: 'cabinet', tx: 1, ty: 7, solid: true, message: 'A cabinet. A stack of paperbacks and a tin of cocoa.' },
      { kind: 'chest', tx: 10, ty: 1, solid: true, message: 'A footlocker. Spare blankets, smelling of cedar.' },
      { kind: 'rug', tx: 5, ty: 4, w: 3, h: 2, solid: false, decal: true },
      { kind: 'coatRack', tx: 10, ty: 6, solid: true },
    ],
  });

  const oldMill = buildInterior({
    key: 'OldMill', name: 'The Old Mill', width: 14, height: 10, doorX: 7, seed: 0x01d111,
    exit: { key: OVERWORLD_KEY, x: L.oldMillLanding.x, y: L.oldMillLanding.y },
    props: [
      { kind: 'window', tx: 6, ty: 1, w: 2, h: 1, solid: false, message: 'The back window. The millpond glints somewhere below, flat and grey.' },
      { kind: 'ladder', tx: 12, ty: 1, solid: true, message: 'A loft ladder. The rungs are worn smooth, and the hatch above is shut.' },
      { kind: 'millstone', tx: 8, ty: 3, w: 2, h: 2, solid: true, message: 'The millstone. Its grooves are worn smooth; a dusting of old flour still clings to the rim.' },
      { kind: 'table', tx: 3, ty: 3, w: 2, h: 2, solid: true, message: 'A flour-dusted workbench. A scoop, a scale with a brass pan, and a ledger of sacks.' },
      { kind: 'cabinet', tx: 12, ty: 3, solid: true, message: 'A grain cupboard. Empty, save for a mouse-nibbled corner of sacking.' },
      { kind: 'sacks', tx: 2, ty: 6, w: 2, h: 1, solid: true, message: 'Sacks of flour, stacked. The top one is still tied.' },
      { kind: 'sacks', tx: 4, ty: 7, solid: true, message: 'Sacks of grain, slumped against the wall. Heavy.' },
      { kind: 'table', tx: 10, ty: 7, w: 2, h: 2, solid: true, message: 'A bench of finished sacks, stencilled with a name that has faded.' },
      { kind: 'rug', tx: 6, ty: 5, w: 3, h: 2, solid: false, decal: true },
    ],
  });

  // Milestone 9: the seven interior stations — one verb per new building, each replacing the
  // inspect stub on its prop tile with a 'station' interactable the shell's tryInteract runs.
  const station = (loc, tx, ty, info) => loc.addInteractable(tx, ty, { kind: 'station', message: '', ...info });
  // Greenhouse: the four lower-row planters are the working beds (plant a held seed; season-proof,
  // double-speed; harvest at the night gate).
  station(greenhouse, 3, 4, { station: 'greenhousePlot', plot: 0 });
  station(greenhouse, 5, 4, { station: 'greenhousePlot', plot: 1 });
  station(greenhouse, 9, 4, { station: 'greenhousePlot', plot: 2 });
  station(greenhouse, 11, 4, { station: 'greenhousePlot', plot: 3 });
  // Old Mill: the millstone, workbench, grain cupboard and sacks each press one recipe.
  station(oldMill, 8, 3, { station: 'mill', recipe: 'turnipOil' });
  station(oldMill, 3, 3, { station: 'mill', recipe: 'squashStew' });
  station(oldMill, 12, 3, { station: 'mill', recipe: 'wickOil' });
  station(oldMill, 2, 6, { station: 'mill', recipe: 'amberOil' });
  // Colony House hearth (once-a-day meal), Clinic cot (once-a-day recovery), Church ledger
  // (lore leaves), first cabin's cupboard (one-time cache), second cabin's bunk (outpost sleep).
  station(colonyHouse, 12, 5, { station: 'colonyHearth' });
  station(clinic, 10, 2, { station: 'clinicCot' });
  station(church, 11, 3, { station: 'churchLedger' });
  station(cabinOne, 9, 6, { station: 'cabinCache' });
  station(cabinTwo, 8, 2, { station: 'cabinOutpost' });

  const locations = new Map([
    [OVERWORLD_KEY, overworld],
    ['Farmhouse', farmhouse],
    ['Forge', forge],
    ['Apothecary', apothecary],
    ['Diner', diner],
    ['Watchtower', watchtower],
    ['Clinic', clinic],
    ['Church', church],
    ['ColonyHouse', colonyHouse],
    ['Greenhouse', greenhouse],
    ['CabinOne', cabinOne],
    ['CabinTwo', cabinTwo],
    ['OldMill', oldMill],
  ]);

  return { locations };
}

export { HollowProp, HollowMap, HollowLocation };

// ---------------------------------------------------------------------------
// Re-exports: the canonical overworld coordinate table (js/world/overworld.js) plus the familiar
// shell/test names, kept as thin aliases so every consumer reads one source of truth.
// ---------------------------------------------------------------------------
export {
  OVERWORLD_KEY, OVERWORLD_WIDTH, OVERWORLD_HEIGHT, OVERWORLD_ORIGINS, OVERWORLD_LANDMARKS,
  OVERWORLD_START, OVERWORLD_PORCH_LANDING, OVERWORLD_LOOP_WARP, OVERWORLD_LOOP_LANDING,
  OVERWORLD_HIGHWAY_EXIT, isHighwayExitTile, overworldRegionAt, legacyToOverworldTile,
} from '../../../js/world/overworld.js';

/** Legacy alias for the Loop Warp's NW landing (`OVERWORLD_LOOP_LANDING`). */
export const HOLLOW_LOOP_LANDING = OVERWORLD_LOOP_LANDING;
export const PORCH_LANDING = OVERWORLD_PORCH_LANDING;
export const HOLLOW_STATIC_LIGHTS = OVERWORLD_STATIC_LIGHTS;
export const HOLLOW_BEACON_LIGHTS = OVERWORLD_BEACON_LIGHTS;
export const MOON_BLOOM_FORAGE_SPOTS = OVERWORLD_MOON_BLOOM_FORAGE_SPOTS;
export const GHOST_CAP_FORAGE_SPOTS = OVERWORLD_GHOST_CAP_FORAGE_SPOTS;
export const DEEP_GHOST_CAP_FORAGE_SPOTS = OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS;
