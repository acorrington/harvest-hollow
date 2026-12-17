/**
 * hollowWorld.js — Milestone 1's walkable topology: four outdoor zones, five enterable interiors
 * and the highway loop warp, built as procedural tile/building stubs.
 *
 * Host-side module (the audit treats `src/games/` as host-side) and deliberately Node-safe: nothing
 * at module level touches the DOM, and the terrain bake ({@link HollowLocation#bakeTerrain}) is
 * guarded on `document` — the same contract `ruleset/stubMap.js` keeps, which is what lets
 * `tests/verify-hollow-world.mjs` build the whole world headless.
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
 *     character leaving the map (L2502-2513 returns false), so every zone frames itself with a solid
 *     ring of WALL tiles, carved only at its warp openings (DOOR tiles).
 *   - {@link HollowLocation} is a `GameLocation` with a `Uint8Array` tile grid, an interactable
 *     table (doors, beacons, the fallen tree, interior props) and a step-on warp table. It inherits
 *     `update` (L2752), so the engine's rebound farm tick drives the farmer here exactly like the
 *     farm and the mine.
 *
 * The warp vocabulary: a warp is a tile the farmer steps onto (or interacts with from beside).
 * `buildHollowWorld()` returns the registered locations plus the landing constants the shell
 * needs — {@link HOLLOW_START} (boot / warp-home), {@link CROSSROADS_START} (the Milestone-5
 * fresh-run spawn at the Crossroads east edge) and {@link HOLLOW_LOOP_LANDING} (the highway
 * loop's no-exit arrival on the Homestead's west side). Milestone 5 derives two zone topologies
 * from the beacons bag: `buildHollowWorld({ highwayOpen, woodsLit })` clears the Crossroads
 * roadblock and lifts the Deep Woods glade fog; {@link applyBeaconRelight} and {@link applyHighwayState} apply the same
 * changes in place the moment a relight (or a reset / load) lands.
 *
 * Persistence note: only the Farm world and the Mine are restored from a save (serializer.js);
 * the hollow zones are deterministic and rebuilt at boot, so a save taken inside one warps the
 * farmer back onto the rebuilt tile, which is always walkable.
 */
import { GameLocation, LAYER } from '../../../js/locations/GameLocation.js';
import { FACING } from '../../../js/characters/Character.js';
import { makeRandom } from '../../../engine/math.js';
import {
  SIM_TILE, ART_TILE, TILE_TYPE, COLORS, WATER_TILE, WALL_TILE, DIGGABLE_TILE,
} from '../constants.js';

/**
 * @typedef {Object} HollowPropSpec
 * @property {string} kind        painter dispatch key ('tree', 'rock', 'beacon', 'bed', …)
 * @property {number} tx @property {number} ty
 * @property {number} [variant]   0..2, picks colours so a grove is not a clone army
 * @property {boolean} [solid]    true blocks the tile through `objects` collision (L2652-2674)
 * @property {boolean} [lit]      Milestone 5: beacon props carry their flame state — the painter
 *   reads it, `applyBeaconRelight` flips it in place, nothing serializes it
 */

/**
 * A hollow-zone prop: the {@link FarmProp} shape, re-declared so the zone module imports nothing
 * from the farm. It is an entry in `GameLocation.objects`, which is what the ported collision code
 * queries: `isPassable()` decides whether it blocks at all, and `getBoundingBox()` says how much of
 * its tile it actually occupies. The box is the tile, which is what the demo's placeholder art
 * draws (same convention as the farm's rocks and bushes).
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
  }

  /** `StardewValley.Object.isPassable()` (L2656): scenery blocks, flowers and rope do not. */
  isPassable() {
    return this.solid !== true;
  }

  /** `StardewValley.Object.GetBoundingBox()` (L2660), in sim pixels. */
  getBoundingBox() {
    return { x: this.tx * SIM_TILE, y: this.ty * SIM_TILE, width: SIM_TILE, height: SIM_TILE };
  }

  /** Depth for the renderer's object pass: a prop sorts from just above its base, like the farm's. */
  get sortDepth() {
    return this.ty * SIM_TILE + SIM_TILE * 0.8;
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
   *   18:00 to dawn — the four town interiors (Forge, Apothecary, Diner, Watchtower) set it; the
   *   farmhouse stays open (the player sleeps there) and the outdoor zones are never locked.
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
  }

  /** @param {number} tx @param {number} ty @returns {number} grid index */
  index(tx, ty) {
    return ty * this.width + tx;
  }

  /** @param {number} tx @param {number} ty @returns {boolean} */
  inBounds(tx, ty) {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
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
   * @returns {HollowLocation} this
   */
  building(x0, y0, x1, y1, doorX, doorY) {
    this.fillRect(TILE_TYPE.WALL, x0, y0, x1, y1);
    this.setTile(TILE_TYPE.DOOR, doorX, doorY);
    this.footprints.push({ x0, y0, x1, y1, doorX, doorY });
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
    this.placeObject(prop);
    return prop;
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
   * @returns {HollowLocation} this
   */
  bakeTerrain() {
    if (typeof document === 'undefined') return this;
    const canvas = document.createElement('canvas');
    canvas.width = this.width * ART_TILE;
    canvas.height = this.height * ART_TILE;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const random = makeRandom(this.seed ^ 0x9e3779b9);

    ctx.fillStyle = COLORS.grass[0];
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let ty = 0; ty < this.height; ty++) {
      for (let tx = 0; tx < this.width; tx++) {
        const type = this.tiles[this.index(tx, ty)];
        const x = tx * ART_TILE;
        const y = ty * ART_TILE;

        switch (type) {
          case TILE_TYPE.PATH: {
            ctx.fillStyle = COLORS.path;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.pathSpeck;
            for (let i = 0; i < 3; i++) {
              ctx.fillRect(x + Math.floor(random() * (ART_TILE - 2)), y + Math.floor(random() * (ART_TILE - 2)), 2, 2);
            }
            break;
          }
          case TILE_TYPE.WATER: {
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
            ctx.fillStyle = COLORS.soil;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.watered;
            for (let row = 2; row < ART_TILE; row += 4) {
              ctx.fillRect(x + 1, y + row, ART_TILE - 2, 1);
            }
            break;
          }
          case TILE_TYPE.FLOOR: {
            // Interior boards: two tones in alternating rows, with a seam line per board.
            ctx.fillStyle = (tx + ty) % 2 === 0 ? COLORS.floor : COLORS.floorHi;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.floorLine;
            ctx.fillRect(x, y + ART_TILE - 1, ART_TILE, 1);
            break;
          }
          case TILE_TYPE.WALL: {
            // The solid stub: plank wall with a lit top edge, so the ring reads as built, not void.
            ctx.fillStyle = COLORS.wall;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.wallHi;
            ctx.fillRect(x, y, ART_TILE, 2);
            ctx.fillRect(x, y + Math.floor(ART_TILE / 2), ART_TILE, 1);
            break;
          }
          case TILE_TYPE.DOOR: {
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
            ctx.fillStyle = COLORS.grass[tone < 0.34 ? 0 : tone < 0.72 ? 1 : 2];
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = COLORS.mist;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.globalAlpha = 1;
            break;
          }
          default: {
            // Grass: three tones plus flecks, so a big zone does not look like one flat quad.
            const tone = random();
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

    this.terrainCanvas = canvas;
    return this;
  }
}

// ---------------------------------------------------------------------------
// The zone builders
// ---------------------------------------------------------------------------

/** The shell's boot / warp-home landing: the Homestead path south of the farmhouse door. */
export const HOLLOW_START = Object.freeze({ key: 'Homestead', x: 23, y: 14, facing: FACING.DOWN });

/** The highway loop's arrival: the Homestead's west side, facing back into the valley. */
export const HOLLOW_LOOP_LANDING = Object.freeze({ key: 'Homestead', x: 2, y: 18, facing: FACING.RIGHT });

/**
 * Milestone 2: the farmhouse porch landing — the tile just south of the farmhouse door, under the
 * porch light. Every pass-out warps here (the Farmhouse interior's exit lands on the same tile), so
 * waking at 2:00 AM always wakes the farmer at home's door, not wherever the day ended.
 */
export const PORCH_LANDING = Object.freeze({ key: 'Homestead', x: 24, y: 11, facing: FACING.DOWN });

/**
 * Milestone 2: the static lights the world builder owns — world furniture, not save data, so the
 * shell re-seeds this table into the light registry at every boot and the serializer never stores
 * it. Each entry is one {@link import('../../../js/lighting/LightRegistry.js').seedStaticLight}
 * argument: `{ key, kind, x, y, radius }`. Radii follow the kind tiers (HollowClock/Lantern/
 * LightRegistry): the Crossroads streetlamp 7.0, the farmhouse porch 7.0.
 *
 * Milestone 5: the two zone Beacons are NO LONGER in this table — a fresh run boots with them dark
 * (the M1–M4 "lit at boot" pin is retired). Their lights live in {@link HOLLOW_BEACON_LIGHTS} below
 * and the shell seeds an entry only while the matching `state.beacons` flag is lit: at boot for a
 * loaded save, and in place the moment a relight lands.
 * @type {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const HOLLOW_STATIC_LIGHTS = Object.freeze([
  Object.freeze({ key: 'Crossroads', kind: 'streetlamp', x: 22, y: 15, radius: 7.0 }), // the town's one light
  Object.freeze({ key: 'Homestead', kind: 'porch', x: 24, y: 11, radius: 7.0 }), // the farmhouse porch
]);

/**
 * Milestone 5: the two zone Beacons as seedable lights — the statics' shape plus the `beaconId`
 * the serializer's beacons bag keys on (`js/lighting/beacons.js`). Beacon #3 has no light entry:
 * it lives in the Mine's F15 chamber, and the shell gates that chamber's brazier seed light on
 * the same flag (commands.js `enterMineLevel`).
 * @type {ReadonlyArray<{ beaconId: string, key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const HOLLOW_BEACON_LIGHTS = Object.freeze([
  Object.freeze({ beaconId: 'homestead', key: 'Homestead', kind: 'beacon', x: 12, y: 31, radius: 7.5 }), // Beacon #1
  Object.freeze({ beaconId: 'woods', key: 'DeepWoods', kind: 'beacon', x: 41, y: 33, radius: 7.5 }), // Beacon #2, misty glade
]);

/**
 * Milestone 5: the fresh-run spawn — the Crossroads east edge, on the main street beside the
 * Fallen Tree, where Vance finds the farmer at 6:00 AM on Day 1 (beat 1). Only a NEW run and the
 * KeyR reset spawn here; a loaded save always lands where its own state says (Q-1 — never hijack
 * a load into the tutorial).
 */
export const CROSSROADS_START = Object.freeze({ key: 'Crossroads', x: 39, y: 16, facing: FACING.RIGHT });

/**
 * Milestone 5: the Highway Exit — the east end of the Crossroads main street, walkable only once
 * Beacon #3 is lit (`buildCrossroads({ highwayOpen })` clears the tree and unwires the loop
 * warps). {@link isHighwayExitTile} is the shell's step-on test for the epilogue.
 */
export const HIGHWAY_EXIT_ROW = 16;
export const HIGHWAY_EXIT_X0 = 41;

/**
 * @param {number} tx @param {number} ty
 * @returns {boolean} true for the open highway's step-on tiles (row 16, x ≥ 41)
 */
export function isHighwayExitTile(tx, ty) {
  return ty === HIGHWAY_EXIT_ROW && tx >= HIGHWAY_EXIT_X0;
}

/**
 * Milestone 5: the night forage spots, in tile units. The Moon-Blooms sit at the two clearings'
 * bloom props (the shell gates the pick on `isNight` and the daily `foragedToday` bag before the
 * engine harvest ever runs — Q-148 discipline); the Ghost-Caps are one patch per clearing,
 * night-fruiting forage. The Deep patches seed only once Beacon #2 is lit ("deeper foraging").
 * @type {ReadonlyArray<{ tx: number, ty: number }>}
 */
export const MOON_BLOOM_FORAGE_SPOTS = Object.freeze([
  Object.freeze({ tx: 10, ty: 12 }), // clearing one, west woods
  Object.freeze({ tx: 34, ty: 26 }), // clearing two, mid-woods
]);

/** @type {ReadonlyArray<{ tx: number, ty: number }>} */
export const GHOST_CAP_FORAGE_SPOTS = Object.freeze([
  Object.freeze({ tx: 13, ty: 12 }), // clearing one
  Object.freeze({ tx: 36, ty: 26 }), // clearing two
]);

/** @type {ReadonlyArray<{ tx: number, ty: number }>} Beacon #2's unlock — seeded on relight only. */
export const DEEP_GHOST_CAP_FORAGE_SPOTS = Object.freeze([
  Object.freeze({ tx: 20, ty: 33 }), // south trail bend
  Object.freeze({ tx: 34, ty: 37 }), // below the glade
]);

/** The mine lobby landing — the same constant the shell's `MINE_LOBBY_LANDING` carries. */
const MINE_LOBBY = Object.freeze({ key: 'Mine', x: 14, y: 3, facing: FACING.DOWN });

/**
 * The Homestead (48x36): farmhouse exterior north-center with its door warp, the tilled field, the
 * pond, the shipping bin and porch chest, the broken perimeter fence, and Beacon #1 south of the
 * field. Exits: North → Mine Lobby, East road → Hollow Crossroads, South trail → Deep Woods.
 * @returns {HollowLocation}
 */
function buildHomestead() {
  const loc = new HollowLocation({
    key: 'Homestead', name: 'The Homestead', width: 48, height: 36,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x1f0e00,
  });
  loc.wallRing([[23, 0], [47, 18], [23, 35]]);

  // The farmhouse: a solid stub north-center, one door on its south face. Milestone 2: two warm
  // windows on the facade — the shell paints them amber behind the darkness.
  loc.building(20, 4, 28, 10, 24, 10);
  loc.litWindows.push({ x: 22, y: 6, w: 2, h: 2 }, { x: 26, y: 6, w: 2, h: 2 });
  loc.addInteractable(24, 10, { kind: 'door', message: 'The farmhouse door.' });
  loc.addWarp(24, 10, { key: 'Farmhouse', x: 7, y: 8, facing: FACING.UP });

  // Paths: the door apron south to the south trail, and the east road to the Crossroads.
  loc.fillRect(TILE_TYPE.PATH, 23, 11, 23, 34);
  loc.setTile(TILE_TYPE.PATH, 24, 11);
  loc.fillRect(TILE_TYPE.PATH, 24, 18, 46, 18);

  // The tilled field: worked ground, the one diggable soil in the zones.
  loc.fillRect(TILE_TYPE.SOIL, 8, 20, 17, 27);

  // The pond, corners carved back to grass so the water reads rounded.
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

  // Beacon #1: DARK at boot (Milestone 5) — south of the field, its crown cold until the player
  // relights it in person (the shell's recipe check). A LIT beacon is the free lantern top-up;
  // `applyBeaconRelight` flips both of these in place.
  loc.addProp({ kind: 'beacon', tx: 12, ty: 31, solid: true });
  loc.addInteractable(12, 31, {
    kind: 'beacon',
    message: 'Beacon #1. Its crown is cold — oil-soaked wood and copper, the old way. It could be relit.',
  });

  // The porch chest and the shipping bin flank the door apron.
  loc.addProp({ kind: 'chest', tx: 22, ty: 12, solid: true });
  loc.addInteractable(22, 12, { kind: 'chest', message: 'The porch chest. A few things worth keeping.' });
  loc.addProp({ kind: 'bin', tx: 27, ty: 12, solid: true });
  loc.addInteractable(27, 12, { kind: 'bin', message: 'The shipping bin. Overnight goods will sell here.' });

  // Exits: North → the Mine Lobby, East road → Hollow Crossroads, South trail → Deep Woods.
  loc.addWarp(23, 0, MINE_LOBBY);
  loc.addWarp(47, 18, { key: 'Crossroads', x: 2, y: 16, facing: FACING.RIGHT });
  loc.addWarp(23, 35, { key: 'DeepWoods', x: 26, y: 2, facing: FACING.DOWN });
  return loc;
}

/**
 * Hollow Crossroads (44x32): four town building exteriors with door warps (The Forge, The
 * Apothecary, Roadside Diner, The Watchtower), the central streetlamp, and the Fallen Tree / Foggy
 * Highway Roadblock on the far east. Exits: West → Homestead, East highway mist → the loop warp.
 *
 * Milestone 5: `{ highwayOpen }` derives the Beacon #3 state — the tree is cleared, the mist loop
 * warps unwired and the road runs east to the epilogue's step-on tiles ({@link isHighwayExitTile}).
 * @param {{ highwayOpen?: boolean }} [options]
 * @returns {HollowLocation}
 */
function buildCrossroads({ highwayOpen = false } = {}) {
  const loc = new HollowLocation({
    key: 'Crossroads', name: 'Hollow Crossroads', width: 44, height: 32,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x2c0de0,
  });
  loc.wallRing([[0, 16]]);

  // The main street, east to the roadblock.
  loc.fillRect(TILE_TYPE.PATH, 1, 16, 42, 16);

  // The central streetlamp: the town's one light, barely holding.
  loc.addProp({ kind: 'lamp', tx: 22, ty: 15, solid: true });
  loc.addInteractable(22, 15, { kind: 'lamp', message: 'The streetlamp sputters. Its light barely holds the dark.' });

  // The four town buildings, each with one door facing the street and a path stub down to it. The
  // stubs stop at the footprint edge — a path through a footprint bisects the building. The Forge
  // and the Apothecary stand north of the street (south-face doors); the Diner and the Watchtower
  // stand south of it, so their doors face north instead.
  loc.building(5, 4, 12, 10, 8, 10); // The Forge
  loc.litWindows.push({ x: 6, y: 6, w: 2, h: 2 }, { x: 10, y: 6, w: 2, h: 2 });
  loc.addInteractable(8, 10, { kind: 'door', message: 'The Forge door.' });
  loc.addWarp(8, 10, { key: 'Forge', x: 7, y: 8, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 8, 11, 8, 15);

  loc.building(30, 4, 37, 10, 33, 10); // The Apothecary
  loc.litWindows.push({ x: 31, y: 6, w: 2, h: 2 }, { x: 35, y: 6, w: 2, h: 2 });
  loc.addInteractable(33, 10, { kind: 'door', message: 'The Apothecary door.' });
  loc.addWarp(33, 10, { key: 'Apothecary', x: 7, y: 8, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 33, 11, 33, 15);

  loc.building(5, 21, 14, 27, 9, 21); // Roadside Diner
  loc.litWindows.push({ x: 6, y: 23, w: 2, h: 2 }, { x: 11, y: 23, w: 2, h: 2 });
  loc.addInteractable(9, 21, { kind: 'door', message: 'The Diner door.' });
  loc.addWarp(9, 21, { key: 'Diner', x: 8, y: 10, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 9, 17, 9, 20);

  loc.building(30, 21, 36, 27, 33, 21); // The Watchtower
  loc.litWindows.push({ x: 31, y: 23, w: 2, h: 2 }, { x: 34, y: 23, w: 2, h: 2 });
  loc.addInteractable(33, 21, { kind: 'door', message: 'The Watchtower door.' });
  loc.addWarp(33, 21, { key: 'Watchtower', x: 6, y: 8, facing: FACING.UP });
  loc.fillRect(TILE_TYPE.PATH, 33, 17, 33, 20);

  // The Fallen Tree: the highway is down, and the fog will not let you pass — not yet. Milestone 5:
  // beat 1's roadblock; Beacon #3 clears it and opens the exit instead.
  if (!highwayOpen) {
    loc.addProp({ kind: 'tree', tx: 40, ty: 17, variant: 1, solid: true });
    loc.addInteractable(40, 17, {
      kind: 'fallenTree',
      message: 'The highway tree is down. The fog will not let you pass — not yet.',
    });

    // The Foggy Highway Roadblock: walkable mist on the far east — step in and the loop warp takes
    // you back to the Homestead's west side (the shell wraps this in its fade-out schedule).
    for (const ty of [15, 16, 17]) {
      loc.setTile(TILE_TYPE.MIST, 43, ty);
      loc.addWarp(43, ty, { ...HOLLOW_LOOP_LANDING, fade: true });
    }
  } else {
    // Beacon #3 is lit: the tree is gone, the fog lifts and the road runs east out of the valley.
    // The path reaches the map edge; the epilogue's step-on test reads {@link isHighwayExitTile}.
    loc.setTile(TILE_TYPE.PATH, 43, 16);
    loc.addInteractable(40, 17, {
      kind: 'highwayOpen',
      message: 'The highway runs open to the world beyond. Vance waits at the cleared edge.',
    });
  }

  // Exits: West → Homestead (the ring opening), East → the loop warp above.
  loc.addWarp(0, 16, { key: 'Homestead', x: 46, y: 18, facing: FACING.LEFT });
  return loc;
}

/**
 * The Deep Woods (52x40): dense pine groves, a winding dirt trail, fallen logs, two Moon-Bloom
 * clearings, and Beacon #2 in a misty glade. Exit: North → Homestead.
 *
 * Milestone 5: `{ woodsLit }` derives Beacon #2's state — lit, the glade's fog ring lifts back to
 * grass and the deeper forage patches seed ({@link seedDeepForaging}). The night forage (Moon-
 * Bloom picks and Ghost-Cap patches) is in the clearing tables either way; the shell gates the
 * picks on the clock and the daily `foragedToday` bag.
 * @param {{ woodsLit?: boolean }} [options]
 * @returns {HollowLocation}
 */
function buildDeepWoods({ woodsLit = false } = {}) {
  const loc = new HollowLocation({
    key: 'DeepWoods', name: 'The Deep Woods', width: 52, height: 40,
    isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 0x7e0d99,
  });
  loc.wallRing([[26, 0]]);

  // The winding trail: straight from the north opening for four tiles, then a sine meander south.
  // Straight head keeps the arrival tile ({@link HOLLOW_START}'s counterpart, 26,2) on the path.
  for (let ty = 1; ty <= 38; ty++) {
    const tx = ty <= 4 ? 26 : 26 + Math.round(4 * Math.sin((ty - 4) * 0.45));
    loc.setTile(TILE_TYPE.PATH, tx, ty);
  }

  // The two Moon-Bloom clearings: open grass with blooms that only open after dark.
  const clearings = [[9, 11, 14, 15], [33, 25, 38, 29]];
  for (const [x0, y0, x1, y1] of clearings) {
    for (const [tx, ty] of [[x0 + 1, y0 + 1], [x1 - 1, y1 - 1], [x0 + 2, y1 - 2]]) {
      loc.addProp({ kind: 'flower', tx, ty, solid: false });
    }
    loc.addInteractable(x0 + 1, y0 + 1, {
      kind: 'moonBloom',
      message: 'Moon-Bloom. It only opens after dark.',
    });
  }

  // Milestone 5: the Ghost-Cap forage — one patch per clearing, night-fruiting. Planted before the
  // scatter below so the grove never stacks a pine on a patch.
  for (const spot of GHOST_CAP_FORAGE_SPOTS) {
    loc.addProp({ kind: 'ghostCap', tx: spot.tx, ty: spot.ty, solid: false });
    loc.addInteractable(spot.tx, spot.ty, {
      kind: 'ghostCap',
      message: 'Ghost-Caps. Pale and cold to the touch — they only fruit after dark.',
    });
  }
  // Beacon #2's unlock: the deeper patches south, seeded only once the beacon is lit.
  if (woodsLit) seedDeepForaging(loc);

  // The fallen logs: the woods' own roadblocks, half-swallowed by needles.
  for (const [tx, ty] of [[20, 20], [30, 12], [16, 30], [40, 8]]) {
    loc.addProp({ kind: 'log', tx, ty, solid: true });
  }

  // Beacon #2 in its misty glade: a fog-rimmed clearing with the second beacon at its heart.
  // Milestone 5: the fog ring stands until the beacon is lit — `applyBeaconRelight` lifts it in
  // place on a relight, and a loaded save builds without it.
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

  // Exit: North → Homestead, landing on the trail just inside the south opening.
  loc.addWarp(26, 0, { key: 'Homestead', x: 23, y: 34, facing: FACING.UP });
  return loc;
}

/**
 * Milestone 5: seeds Beacon #2's deeper forage patches into a built Deep Woods — idempotent (an
 * occupied tile is skipped, never stacked) so a relight and a fresh `woodsLit` build land the same
 * woods. The scatter's own `getObjectAt` guard keeps pines off these tiles on a fresh build.
 * @param {HollowLocation} loc a Deep Woods location
 * @returns {HollowLocation} loc, for chaining
 */
export function seedDeepForaging(loc) {
  for (const spot of DEEP_GHOST_CAP_FORAGE_SPOTS) {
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
 * Milestone 5: the in-place relight application. The shell calls this right after
 * {@link import('../../../js/lighting/beacons.js').relightBeacon} flips the flag, so a relit world
 * and a world rebuilt from a lit save are identical without a teardown (Q-7):
 *
 *   homestead  the beacon's crown lights — the prop's `lit` and the interactable's line.
 *   woods      the same, plus the glade's fog ring lifts back to grass (the baked terrain redraws)
 *              and the deeper forage patches seed.
 *
 * Idempotent — a second call changes nothing. The Mine beacon has no world entry here: its brazier
 * seed light is gated in commands.js `enterMineLevel` off the same flag.
 * @param {HollowLocation} loc the zone location (Homestead or DeepWoods)
 * @param {'homestead'|'woods'} id the beacon id
 * @returns {HollowLocation} loc, for chaining
 */
export function applyBeaconRelight(loc, id) {
  if (id === 'homestead') {
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(12, 31) : null;
    if (prop != null) prop.lit = true;
    const info = loc.interactableAt(12, 31);
    if (info != null) {
      info.message = 'Beacon #1 — its flame burns steady in the dark. Its warmth refills your lantern.';
    }
    return loc;
  }
  if (id === 'woods') {
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(41, 33) : null;
    if (prop != null) prop.lit = true;
    // The glade fog lifts: every MIST tile on the ring goes back to grass, and the baked terrain
    // redraws from the grid (`bakeTerrain` is a no-op under Node — the headless suites stay paint-free).
    const glade = { x0: 38, y0: 30, x1: 44, y1: 36 };
    for (let tx = glade.x0; tx <= glade.x1; tx++) {
      if (loc.tileAt(tx, glade.y0) === TILE_TYPE.MIST) loc.setTile(TILE_TYPE.GRASS, tx, glade.y0);
      if (loc.tileAt(tx, glade.y1) === TILE_TYPE.MIST) loc.setTile(TILE_TYPE.GRASS, tx, glade.y1);
    }
    for (let ty = glade.y0; ty <= glade.y1; ty++) {
      if (loc.tileAt(glade.x0, ty) === TILE_TYPE.MIST) loc.setTile(TILE_TYPE.GRASS, glade.x0, ty);
      if (loc.tileAt(glade.x1, ty) === TILE_TYPE.MIST) loc.setTile(TILE_TYPE.GRASS, glade.x1, ty);
    }
    loc.bakeTerrain();
    seedDeepForaging(loc);
    const info = loc.interactableAt(41, 33);
    if (info != null) {
      info.message = 'Beacon #2 — lit, its glow pushing back the glade mist. It refills your lantern.';
    }
    return loc;
  }
  return loc;
}

/**
 * Milestone 5: the inverse of {@link applyBeaconRelight} — the KeyR fresh-run flip that puts a
 * lit world back to its dark build state, so a reset run's zones are identical to a fresh boot's
 * (the same Q-7 discipline the relight keeps for lit saves):
 *
 *   homestead  the crown goes cold again — the prop's `lit` and the interactable's line.
 *   woods      the same, plus the glade fog ring returns to MIST, the deeper Ghost-Cap patches
 *              `seedDeepForaging` planted leave (prop and line), and the baked terrain redraws.
 *
 * Idempotent — a second call changes nothing.
 * @param {HollowLocation} loc the zone location (Homestead or DeepWoods)
 * @param {'homestead'|'woods'} id the beacon id
 * @returns {HollowLocation} loc, for chaining
 */
export function applyBeaconUnlight(loc, id) {
  if (id === 'homestead') {
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(12, 31) : null;
    if (prop != null) prop.lit = false;
    const info = loc.interactableAt(12, 31);
    if (info != null) {
      info.message = 'Beacon #1. Its crown is cold — oil-soaked wood and copper, the old way. It could be relit.';
    }
    return loc;
  }
  if (id === 'woods') {
    const prop = typeof loc.getObjectAt === 'function' ? loc.getObjectAt(41, 33) : null;
    if (prop != null) prop.lit = false;
    // The glade fog returns: the ring tiles go back under MIST whatever they grew into.
    const glade = { x0: 38, y0: 30, x1: 44, y1: 36 };
    for (let tx = glade.x0; tx <= glade.x1; tx++) {
      loc.setTile(TILE_TYPE.MIST, tx, glade.y0);
      loc.setTile(TILE_TYPE.MIST, tx, glade.y1);
    }
    for (let ty = glade.y0; ty <= glade.y1; ty++) {
      loc.setTile(TILE_TYPE.MIST, glade.x0, ty);
      loc.setTile(TILE_TYPE.MIST, glade.x1, ty);
    }
    // The deeper patches leave — the base clearing's Ghost-Caps (built unconditionally) stay.
    for (const spot of DEEP_GHOST_CAP_FORAGE_SPOTS) {
      loc.removeInteractable(spot.tx, spot.ty);
      if (typeof loc.getObjectAt === 'function' && loc.getObjectAt(spot.tx, spot.ty)?.kind === 'ghostCap') {
        loc.removeObjectAt(spot.tx, spot.ty);
      }
    }
    loc.bakeTerrain();
    const info = loc.interactableAt(41, 33);
    if (info != null) {
      info.message = 'Beacon #2. Its crown is cold under the glade mist — iron, moon-bloom and shadow dust would wake it.';
    }
    return loc;
  }
  return loc;
}

/**
 * Milestone 5: the in-place Highway Exit flip for a built Crossroads — the same two states
 * {@link buildCrossroads}'s `{ highwayOpen }` option derives, applied without a teardown (Q-7): a
 * Beacon #3 relight, a KeyR reset and a loaded save's rebuild all land an identical Crossroads,
 * because the town characters live inside this location instance and are never rebuilt.
 *
 *   open    the fallen tree comes down (its prop leaves `objects`), the fog ring unwires, tile
 *           43,16 opens to PATH and the ring at 43,15/43,17 returns to WALL — the road runs east
 *           to the epilogue's step-on tiles ({@link isHighwayExitTile}).
 *   closed  the tree prop and its `fallenTree` line come back, the three MIST tiles and their fade
 *           loop warps are re-planted, and 43,16 goes back under the wall ring.
 *
 * Idempotent both ways — a second call changes nothing. The Mine beacon (#3) has no other world
 * entry: its brazier seed light is gated in commands.js `enterMineLevel` off the same flag.
 * @param {HollowLocation} loc the Crossroads location
 * @param {boolean} highwayOpen true once Beacon #3 is lit (`state.beacons.mine`)
 * @returns {HollowLocation} loc, for chaining
 */
export function applyHighwayState(loc, highwayOpen) {
  const hasTree = typeof loc.getObjectAt === 'function' && loc.getObjectAt(40, 17) != null;
  if (highwayOpen) {
    if (hasTree) loc.removeObjectAt(40, 17);
    loc.addInteractable(40, 17, {
      kind: 'highwayOpen',
      message: 'The highway runs open to the world beyond. Vance waits at the cleared edge.',
    });
    // The ring's two corners stay WALL (the closed build overpainted them with walkable MIST);
    // the middle opens to PATH, so the road reaches the map edge.
    loc.setTile(TILE_TYPE.WALL, 43, 15);
    loc.setTile(TILE_TYPE.PATH, 43, 16);
    loc.setTile(TILE_TYPE.WALL, 43, 17);
    loc.removeWarp(43, 15);
    loc.removeWarp(43, 16);
    loc.removeWarp(43, 17);
    loc.bakeTerrain();
    return loc;
  }
  if (!hasTree) {
    loc.addProp({ kind: 'tree', tx: 40, ty: 17, variant: 1, solid: true });
  }
  loc.addInteractable(40, 17, {
    kind: 'fallenTree',
    message: 'The highway tree is down. The fog will not let you pass — not yet.',
  });
  for (const ty of [15, 16, 17]) {
    loc.setTile(TILE_TYPE.MIST, 43, ty);
    loc.addWarp(43, ty, { ...HOLLOW_LOOP_LANDING, fade: true });
  }
  loc.bakeTerrain();
  return loc;
}

/**
 * One interior builder: floor, solid wall ring, a south-face door that warps back out to the
 * exterior porch, and the room's props with their one-line stub interactions.
 * @param {Object} options
 * @param {string} options.key @param {string} options.name
 * @param {number} options.width @param {number} options.height
 * @param {number} options.doorX the south-wall door tile
 * @param {{ key: string, x: number, y: number, facing?: number }} options.exit the porch landing
 * @param {Array<HollowPropSpec & { message?: string, interactKind?: string }>} options.props
 * @param {number} [options.seed]
 * @param {boolean} [options.curfewLocked=false] Milestone 2: the town interiors lock at 18:00
 * @returns {HollowLocation}
 */
function buildInterior({ key, name, width, height, doorX, exit, props, seed, curfewLocked = false }) {
  const loc = new HollowLocation({
    key, name, width, height,
    isOutdoors: false, fill: TILE_TYPE.FLOOR, seed: seed ?? 0x1e5a00,
    curfewLocked,
  });
  loc.wallRing([[doorX, height - 1]]);

  // The door: walkable, warps back out to the porch facing away from the building.
  loc.addInteractable(doorX, height - 1, { kind: 'door', message: 'The door.' });
  loc.addWarp(doorX, height - 1, { ...exit, facing: exit.facing ?? FACING.DOWN });

  for (const spec of props) {
    const { message, interactKind, ...propSpec } = spec;
    loc.addProp(propSpec);
    if (message) {
      loc.addInteractable(propSpec.tx, propSpec.ty, {
        kind: interactKind ?? 'prop',
        message,
      });
    }
  }
  return loc;
}

/**
 * Builds all eight hollow locations (four outdoor zones less the mine, and the five interiors) and
 * wires every warp between them. The shell registers the returned map beside `'Farm'` and `'Mine'`.
 *
 * Milestone 5: the options derive the Beacon-state topology — `highwayOpen` clears the Crossroads
 * roadblock and opens the Highway Exit, `woodsLit` lifts the Deep Woods glade fog and seeds the
 * deeper forage. A fresh run passes neither; a loaded save passes the serializer's beacons bag.
 * @param {{ highwayOpen?: boolean, woodsLit?: boolean }} [options]
 * @returns {{ locations: Map<string, HollowLocation> }}
 */
export function buildHollowWorld({ highwayOpen = false, woodsLit = false } = {}) {
  const homestead = buildHomestead();
  const crossroads = buildCrossroads({ highwayOpen });
  const deepWoods = buildDeepWoods({ woodsLit });

  const farmhouse = buildInterior({
    key: 'Farmhouse', name: 'Farmhouse', width: 14, height: 10, doorX: 7, seed: 0x3a9b00,
    exit: { key: 'Homestead', x: 24, y: 11 },
    props: [
      { kind: 'bed', tx: 2, ty: 2, solid: true, interactKind: 'bed', message: 'The bed. Sleep until morning.' },
      { kind: 'chest', tx: 11, ty: 2, solid: true, message: 'The storage chest. Home is where the clutter is.' },
      { kind: 'window', tx: 6, ty: 1, solid: false, message: 'The north window. Fog presses against the glass.' },
      { kind: 'stove', tx: 11, ty: 6, solid: true, message: 'The wood stove ticks as it cools.' },
    ],
  });

  const forge = buildInterior({
    key: 'Forge', name: 'The Forge', width: 14, height: 10, doorX: 7, seed: 0x4f0a33,
    curfewLocked: true,
    exit: { key: 'Crossroads', x: 8, y: 11 },
    props: [
      { kind: 'counter', tx: 3, ty: 3, solid: true, message: 'The forge counter. Tools to be mended, someday.' },
      { kind: 'furnace', tx: 11, ty: 2, solid: true, message: 'The smelting furnace. Cold, but not unused.' },
      { kind: 'anvil', tx: 5, ty: 6, solid: true, message: 'The anvil. It has heard better days.' },
      { kind: 'rack', tx: 10, ty: 6, solid: true, message: 'The weapon rack. Empty, for now.' },
    ],
  });

  const apothecary = buildInterior({
    key: 'Apothecary', name: 'The Apothecary', width: 14, height: 10, doorX: 7, seed: 0x5a9c00,
    curfewLocked: true,
    exit: { key: 'Crossroads', x: 33, y: 11 },
    props: [
      { kind: 'counter', tx: 4, ty: 3, solid: true, message: 'The herbalist counter. Jars of things half-named.' },
      { kind: 'press', tx: 11, ty: 3, solid: true, message: 'The oil press. It smells of pine and rain.' },
      { kind: 'planter', tx: 2, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'planter', tx: 5, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
      { kind: 'planter', tx: 8, ty: 7, solid: true, message: 'A greenhouse planter box. Soil, waiting.' },
    ],
  });

  const diner = buildInterior({
    key: 'Diner', name: 'Roadside Diner', width: 16, height: 12, doorX: 8, seed: 0x6d1e57,
    curfewLocked: true,
    // The exterior door faces north (the building sits south of the street), so the porch landing
    // is the stub tile just north of it, facing back up the stub toward the street.
    exit: { key: 'Crossroads', x: 9, y: 20, facing: FACING.UP },
    props: [
      { kind: 'counter', tx: 5, ty: 3, solid: true, message: 'The diner counter. Coffee, once there is a diner.' },
      // Milestone 3: the notice board is the town's errand queue — `interactKind: 'board'` is the tag
      // `tryInteract`'s branch reads to open the errand overlay (Marge's talk branch has no anchor here).
      { kind: 'board', tx: 10, ty: 10, solid: true, interactKind: 'board', message: 'The town notice board. Most of the notices are older than the fog.' },
      { kind: 'booth', tx: 3, ty: 7, solid: true, message: 'A booth. The seat still holds the warmth of nobody.' },
      { kind: 'booth', tx: 3, ty: 4, solid: true, message: 'A booth. The seat still holds the warmth of nobody.' },
      { kind: 'jukebox', tx: 13, ty: 2, solid: true, message: 'The jukebox. One song left in it, and it skips.' },
    ],
  });

  const watchtower = buildInterior({
    key: 'Watchtower', name: 'The Watchtower', width: 12, height: 10, doorX: 6, seed: 0x7a2b00,
    curfewLocked: true,
    exit: { key: 'Crossroads', x: 33, y: 20, facing: FACING.UP },
    props: [
      { kind: 'table', tx: 6, ty: 4, solid: true, message: 'The valley map table. The hollow is smaller than it used to be.' },
      { kind: 'rope', tx: 2, ty: 2, solid: false, message: 'The bell rope. It would carry a long way — if there were a bell.' },
      { kind: 'bench', tx: 9, ty: 2, solid: true, message: 'The ward workbench. Chalk wards, half-erased.' },
    ],
  });

  const locations = new Map([
    ['Homestead', homestead],
    ['Crossroads', crossroads],
    ['DeepWoods', deepWoods],
    ['Farmhouse', farmhouse],
    ['Forge', forge],
    ['Apothecary', apothecary],
    ['Diner', diner],
    ['Watchtower', watchtower],
  ]);

  return { locations };
}

export { HollowProp, HollowMap, HollowLocation };