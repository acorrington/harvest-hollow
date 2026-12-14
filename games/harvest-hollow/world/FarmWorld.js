/**
 * FarmWorld.js — the ported farm location: the tile grid, its props, and the farming rules.
 *
 * `FarmWorld extends GameLocation`, so the ported collision core, entity collections and draw order
 * come from the port; this file adds the demo's own tile vocabulary, scatter, and the day rollover
 * the shipping bin runs at night.
 *
 * @module world/FarmWorld
 */
import { Character } from '../../../js/characters/Character.js';
import { GameLocation, LAYER } from '../../../js/locations/GameLocation.js';
import { ResourceClump, MINE_ROCK_INDICES, BOULDER_INDEX } from '../../../js/terrain/ResourceClump.js';
import { HoeDirt, DIRT_STATE } from '../../../js/terrain/HoeDirt.js';
import { Tree, BUSHY_TREE, LEAFY_TREE, PINE_TREE, TREE_STAGE } from '../../../js/terrain/Tree.js';
import { Grass, SPRING_GRASS } from '../../../js/terrain/Grass.js';
import { Chest } from '../../../js/objects/Chest.js';
import { Inventory } from '../../../js/objects/Inventory.js';
import { Object as StObject } from '../../../js/objects/Object.js';
import { ShippingBin } from '../../../js/buildings/ShippingBin.js';
import { clamp, makeRandom } from '../../../engine/math.js';
import { paintProp } from '../render/painters.js';
import {
  SIM_TILE, ART_TILE, MAP_TILES_X, MAP_TILES_Y, SPAWN, TILE_TYPE, COLORS,
  WATER_TILE, DIGGABLE_TILE, DAY_START_MINUTE, SEED_FOR_TOOL,
} from '../constants.js';

/**
 * @typedef {Object} FarmObject
 * @property {'rock'|'bush'} kind
 * @property {number} tx @property {number} ty
 * @property {number} variant 0..2, picks colours so a grove is not a clone army
 * @property {boolean} solid
 */

/**
 * A rock or bush. It is an entry in `GameLocation.objects`, which is what the ported collision
 * code queries at L2652-2674: `isPassable()` decides whether it blocks at all, and `getBoundingBox()`
 * says how much of its tile it actually occupies. In the source a tree's box is its trunk; here the box
 * is the tile, which is what the demo's placeholder art draws. Phase 12 moved the trees out of this
 * class and into real {@link Tree} terrain features — the props below are now the scatter's rocks
 * and bushes only.
 */
class FarmProp {
  /** @param {{ kind: string, tx: number, ty: number, variant: number, solid: boolean }} spec */
  constructor(spec) {
    this.kind = spec.kind;
    this.tx = spec.tx;
    this.ty = spec.ty;
    this.variant = spec.variant;
    this.solid = spec.solid;
  }

  /** `StardewValley.Object.isPassable()` (L2656): bushes are walkable, trunks and rocks are not. */
  isPassable() {
    return this.solid !== true;
  }

  /** `StardewValley.Object.GetBoundingBox()` (L2660), in sim pixels. */
  getBoundingBox() {
    return { x: this.tx * SIM_TILE, y: this.ty * SIM_TILE, width: SIM_TILE, height: SIM_TILE };
  }

  /**
   * Depth for `GameLocation.queuePaint`: a rock or bush sorts from just above its base. (Phase 12:
   * the `kind === 'tree'` arm is gone with the trees — they are {@link Tree} terrain features now,
   * sorted by the renderer's feature pass.)
   * @returns {number}
   */
  get sortDepth() {
    return this.ty * SIM_TILE + SIM_TILE * 0.8;
  }

  /** Painted by the location's sorted flush, so this is sim pixels — no camera maths here. */
  draw(ctx) {
    paintProp(ctx, this);
  }
}

/**
 * The `LocationMap` view of a `FarmWorld`: layer size plus the one question the collision code asks,
 * "what is on this tile in this layer?". Keeping it a separate object is what lets `GameLocation` stay
 * independent of how the demo stores ground.
 */
class FarmMap {
  /** @param {FarmWorld} world */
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
   * `map.RequireLayer(layer).Tiles[x, y]`. Only water is impassable, and the demo has no buildings, so the
   * Buildings layer answers `null` everywhere — a Buildings tile that exists and does not say `Passable`
   * would block (L2827), which is exactly what the layer means in Stardew.
   *
   * Two properties are worth adding once the tools can read the map. `Water` is what the shoreline is for:
   * {@link GameLocation#canRefillWateringCanOnTile} looks for it when `isWaterTile` does not answer, and the
   * farm overrides `isWaterTile` from its own tile ids, so the property is belt-and-braces consistency with
   * the shipped maps rather than a second source of truth. `Diggable` is what makes the hoe stop working
   * like a terrain editor: `Hoe.DoFunction` (Hoe.cs L86-89) asks for it on the Back layer, so a tile that
   * does not carry it cannot be tilled at all. Sand is the case that shows the rule working — walkable, and
   * still not farmable, which is what the beach is in the shipped game.
   *
   * @param {string} layer @param {number} tx @param {number} ty
   */
  getTile(layer, tx, ty) {
    if (layer !== LAYER.BACK) return null;
    // Out of bounds gets the same tile as water on purpose: `isCollidingPosition` does NOT stop a
    // character leaving the map (`GameLocation.cs` L2502-2513 returns false), so borders have to be made
    // of impassable tiles, which is how the real farm maps are built.
    if (!this.world.inBounds(tx, ty)) return WATER_TILE;
    switch (this.world.tiles[this.world.index(tx, ty)]) {
      case TILE_TYPE.WATER:
        return WATER_TILE;
      case TILE_TYPE.SAND:
        return null; // walkable, not diggable
      case TILE_TYPE.MINE_ENTRANCE:
        return null; // walkable, not farmable — the farmer stands at the cave mouth
      default:
        return DIGGABLE_TILE; // grass, path and soil all take a hoe
    }
  }
}

class FarmWorld extends GameLocation {
  /** @param {number} [seed] */
  constructor(seed = 0x5eed) {
    super('Maps\\Farm', 'Farm');

    // Phase 11.0: the sim runs at the source's 64 px/tile (`Game1.cs` L97), so every ported constant
    // — the box table, speeds, `hitMargin`, pickaxe reach — is used at its authored scale. The renderer
    // scales the view down by `VIEW_SCALE`; nothing here knows about paint size.
    this.tileSize = SIM_TILE;

    this.width = MAP_TILES_X;
    this.height = MAP_TILES_Y;
    this.pixelWidth = MAP_TILES_X * SIM_TILE;
    this.pixelHeight = MAP_TILES_Y * SIM_TILE;

    /**
     * `GameLocation.map` (L239), adapted to this grid. `displayWidth` / `displayHeight` on the base class
     * read through it, which is where `isOutOfBounds` gets the map size (L2486).
     */
    this.map = new FarmMap(this);

    /** @type {Uint8Array} TILE_TYPE per cell */
    this.tiles = new Uint8Array(this.width * this.height);
    // `objects` and `terrainFeatures` come from `GameLocation`: tile-keyed dictionaries, exactly like
    // `NetVector2Dictionary<Object, NetString>` (L296) and its object sibling. Worked soil is a `HoeDirt`
    // in `terrainFeatures`, which is where the source keeps it, so there is no separate crop table any
    // more — a crop is reached as `getTerrainFeatureAt(tx, ty).crop`.

    // The farm is one of the outdoor locations: `GameLocation.isOutdoors` comes from the map's `Outdoors`
    // property (L1959), and it is the switch that lets a season change kill a crop (`Crop.newDay` L835).
    this.isOutdoors = true;

    // Phase 12: the `this is Farm` identity the source's tree/grass day rules read —
    // `Tree.dayUpdate`'s seed-spread gate (StardewValley.TerrainFeatures/Tree.cs L929, ported as `environment?.isFarm === true`,
    // Tree.js L1032) and `GameLocation.HandleGrassGrowth`'s farm gates (GameLocation.cs L2022-2037).
    // The ported `GameLocation` has no such field (the class hierarchy below it is unported), so the
    // demo states it here as a plain flag — the same duck-typed seam the rest of the shell uses.
    this.isFarm = true;

    // Static ground (grass/path/water/sand) is pre-rendered once, then blitted. Redrawing
    // thousands of procedural tiles per frame is the classic "we lost 4 ms and nobody knows why".
    /** @type {HTMLCanvasElement|null} */
    this.terrainCanvas = null;

    this.day = 1;
    this.clock = DAY_START_MINUTE;
    // Phase 14: money lives on the farmer now (`Farmer.money`, Farmer.cs L1989-2013). `coins` is a
    // forwarding accessor below; `_coins` is the standalone fallback for a world with no farmer
    // attached (the tests build bare `FarmWorld`s). Seeded 120g, the source's fresh-farm wallet.
    this._farmer = null;
    this._coins = 120;
    this.harvested = 0;
    this.seed = seed;
    /** @type {Chest|null} the chest `generate()` places beside the spawn; rebuilt with the farm */
    this.chest = null;
    /**
     * Step 5: the Farm -> Mine entrance — the one tile `generate()` marks at the top of the path and
     * paints as a distinct cave mouth. `tryInteract` adjacent to it dispatches `WARP_LOCATION` into
     * the Mine. Re-derived on every `generate()` (the `R` hotkey rebuilds the farm), null until the
     * first generate.
     * @type {{ x: number, y: number }|null}
     */
    this.mineEntranceTile = null;
    /**
     * Where a chest's items go. The ported chest calls `onItemTaken(item, who)` exactly where the
     * source hands an item to `Game1.player` (`addItemByMenuIfNecessaryElseHoldUp`, Chest.cs L698,
     * L816) — menu-or-inventory territory, and neither is ported — so the host decides. `generate()`
     * wires every chest it places through this hook, which is why it lives on the world: the `R`
     * hotkey rebuilds the chest, and the hook survives the rebuild.
     * @type {((item: import('../../../js/objects/Item.js').Item, who: object|null) => void)|null}
     */
    this.onItemTaken = null;

    // ---- shipping bin (Phase 7): the farm's half of the sell loop -------------------------------
    /**
     * `Farm.sharedShippingBin` (Farm.cs L100-101, a `NetRef<Inventory>(new Inventory())`): where shipped
     * items accumulate. `Farm.getShippingBin` (L1027-1034) answers it, and the overnight sale (Game1.cs
     * L8035-8062) sells what is in it.
     * @type {Inventory}
     */
    this.sharedShippingBin = new Inventory();
    /**
     * `Farm.lastItemShipped` (L103-104): the item shipped most recently — set by the bin's click and
     * `shipItem`, cleared overnight (Game1.cs L8202).
     * @type {Item|null}
     */
    this.lastItemShipped = null;
    /**
     * `Farm.mapShippingBinPosition` (L135-136, a `Vector2?`): the tile the bin was built at. The source
     * records the map property here on first ask (`GetStarterShippingBinLocation`, L187-194); the demo
     * records its own placement choice the same way.
     * @type {{x:number,y:number}|null}
     */
    this.mapShippingBinPosition = null;
    /**
     * `GameLocation.buildings` (GameLocation.cs, iterated by `leftClick` at L8115-8121): the placed
     * buildings, clicked before objects. The demo places exactly one — the shipping bin.
     * @type {import('../../../js/buildings/Building.js').Building[]}
     */
    this.buildings = [];
    /**
     * The ported bin `generate()` places, or `null` before the first generate. The host reads its lid
     * state to draw and its `leftClicked` to ship.
     * @type {import('../../../js/buildings/ShippingBin.js').ShippingBin|null}
     */
    this.shippingBin = null;

    // `GameLocation.farmers` (L1519: a `FarmerCollection`), degenerated for the demo: the world keeps every
    // character in `characters` and has exactly one farmer, so the collection aliases that list. It must be
    // a plain field, not an accessor — the base constructor assigns `this.farmers = []`, which a getter-only
    // prototype property would reject. Safe to alias because nothing ever reassigns `characters`; the farmer
    // is pushed into the same array the alias points at (see the regenerate note below).
    this.farmers = this.characters; // L279/L1519
  }

  /**
   * `Game1.player.Money` — the wallet the overnight sale (Game1.cs L8061 `player.Money += total`) and
   * the HUD read. With the demo's farmer attached this forwards to {@link Farmer#money}
   * (Farmer.cs L1989-2013), the canonical wallet, so shipping income lands in `totalMoneyEarned`
   * exactly where the source's setter puts it. A bare `FarmWorld` (no farmer — the tests build them)
   * keeps the local `_coins` pot instead.
   * @type {number}
   */
  get coins() {
    return this._farmer ? this._farmer.money : this._coins; // L8061: player.Money
  }
  set coins(value) {
    if (this._farmer) this._farmer.money = value; // L8061: player.Money += total (ported setter L1995-2013)
    this._coins = value; // keep the standalone fallback in step
  }

  /**
   * The demo's one farmer, attached by the host (`world.farmer = player`). Attaching adopts the local
   * `_coins` pot into the farmer's wallet through `addUnearnedMoney` (Farmer.cs L2036-2039) — the
   * bypass that does not count the seed as earned — so the 120g survives the hand-off instead of being
   * stranded behind the getter. Detaching (null) leaves the wallet where it is.
   * @type {object|null}
   */
  get farmer() {
    return this._farmer;
  }
  set farmer(value) {
    this._farmer = value ?? null;
    if (this._farmer && this._coins !== 0) {
      this._farmer.addUnearnedMoney(this._coins); // seed the wallet without inflating totalMoneyEarned
      this._coins = 0;
    }
  }

  /**
   * `Farm.getShippingBin(Farmer who)` (Farm.cs L1027-1034): the bin's inventory. The source's first
   * branch (L1029-1032) reads `Game1.player.team.useSeparateWallets` and answers a per-farmer wallet;
   * teams are unported, so the shared answer is the only one and the branch stays a comment.
   * @param {object} [who] the farmer asking — unused by the shared branch
   * @returns {Inventory}
   */
  getShippingBin(who) {
    // L1029-1032: `useSeparateWallets` → `who.personalShippingBin` — teams unported; shared bin only.
    void who;
    return this.sharedShippingBin; // L1033
  }

  /**
   * `Farm.shipItem(Item i, Farmer who)` (Farm.cs L1036-1050): pull the item out of the farmer's
   * inventory, into the bin, record it as `lastItemShipped`, and halt the farmer when their hands are
   * now empty. `showShipment` (L1042) is the throw animation — pixels, stripped; the bookkeeping lines
   * around it are the port. `Game1.player` at L1044-1048 is the demo's single farmer, so `who` stands in.
   * @param {Item|null} i the item to ship
   * @param {object} who the farmer shipping it
   */
  shipItem(i, who) {
    if (i != null) {
      who.removeItemFromInventory(i); // L1040
      this.getShippingBin(who).add(i); // L1041 (L1042 showShipment stripped)
      this.lastItemShipped = i; // L1043
      if (who.activeItem == null) {
        // L1044-1048: showNotCarrying is HUD chrome (stripped); Halt keeps the farmer still.
        who.halt?.();
      }
    }
  }

  /** @param {number} tx @param {number} ty */
  index(tx, ty) {
    return ty * this.width + tx;
  }

  /** @param {number} tx @param {number} ty */
  inBounds(tx, ty) {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  /** @param {number} tx @param {number} ty @returns {number} TILE_TYPE, WATER outside the farm */
  tileAt(tx, ty) {
    if (!this.inBounds(tx, ty)) return TILE_TYPE.WATER;
    return this.tiles[this.index(tx, ty)];
  }

  /** @param {number} tx @param {number} ty @param {number} value */
  setTile(tx, ty, value) {
    if (!this.inBounds(tx, ty)) return;
    this.tiles[this.index(tx, ty)] = value;
  }

  /** @param {number} tx @param {number} ty @returns {FarmProp|null} */
  objectAtTile(tx, ty) {
    return this.getObjectAt(tx, ty);
  }

  /**
   * Whether a single tile stops movement, in the vocabulary the rest of this file uses. The authority is
   * the ported collision code: `isTilePassable` is `GameLocation.cs` L2899-2912 and the object lookup is
   * L2654-2659, so this is a convenience query, not a second set of rules.
   * @param {number} tx @param {number} ty
   */
  isSolid(tx, ty) {
    if (!this.isTilePassable(tx, ty)) return true;
    const object = this.objectAtTile(tx, ty);
    // The ported object rule (GameLocation.cs L2654-2660, `_testObjectAt`): an object stops movement
    // only when it is not passable **and** it has a bounding box to overlap. A `Chest` carries neither
    // — its collision and draw surfaces are host-side — so the farmer walks over it, and this query
    // has to answer the same question the collision code asks, without assuming the fields exist.
    if (object && object.isPassable?.() !== true && object.getBoundingBox) return true;
    // `terrainFeatures` are asked `isPassable(character)` in the source (L2687) and soil answers "yes" —
    // the exception is a `raisedSeeds` crop, a trellis you walk into (HoeDirt.cs L442-449).
    const feature = this.getTerrainFeatureAt(tx, ty);
    if (feature && feature.isPassable(null) !== true) return true;
    return false;
  }

  /**
   * A tile as a `{ x, y, width, height }` rect in sim pixels, so it can be tested against a
   * `Character.getBoundingBox()` with `Character.intersects`.
   * @param {number} tx @param {number} ty
   */
  tileRect(tx, ty) {
    return { x: tx * SIM_TILE, y: ty * SIM_TILE, width: SIM_TILE, height: SIM_TILE };
  }

  /**
   * Movement collision for one bounding box, kept for callers that have no character to name. The farmer
   * does not use this any more: it asks the location directly, because `isCollidingPosition` needs to
   * know who is asking (L2514 makes an anonymous box a collision, and L2546 needs the character's own
   * box to skip the tiles it already stands on).
   * @param {{ x: number, y: number, width: number, height: number }} box
   */
  collidesBox(box) {
    return this.isCollidingPosition(box, this.characters[0] ?? null);
  }

  /**
   * True when a character's bounding box overlaps this tile.
   * @param {import('../../../js/characters/Character.js').Character} character
   * @param {number} tx @param {number} ty
   */
  characterOccupies(character, tx, ty) {
    return Character.intersects(character.getBoundingBox(), this.tileRect(tx, ty));
  }

  // -------------------------------------------------------------------------
  // Phase 3: no draw hooks left here. `GameLocation` is headless (porting Rule 6 — state,
  // never pixels), and the shell's `SceneRenderer` (engine/SceneRenderer.js) paints the whole
  // scene: it slice-blits this farm's `terrainCanvas` ground and walks the features, objects
  // and characters itself, against the viewport `syncViewport` writes below.
  // -------------------------------------------------------------------------

  /**
   * `GameLocation.isWaterTile` (L13228-13235). The source reads the map's `Water` tile property; this
   * farm's water is a generated tile id, so that is what the answer comes from. `HoeDirt.paddyWaterCheck`
   * (L897) scans a 7x7 patch of this to decide whether a paddy crop waters itself, which is the only
   * thing in the farming port that cares.
   * @param {number} tx @param {number} ty
   */
  isWaterTile(tx, ty) {
    return this.tileAt(tx, ty) === TILE_TYPE.WATER;
  }

  /** Builds terrain, objects and a partly-planted starting plot. Idempotent. */
  generate() {
    const random = makeRandom(this.seed);
    this.tiles.fill(TILE_TYPE.GRASS);
    this.objects.clear(); // `GameLocation.objects`, keyed by tile
    // Worked soil and everything growing in it lives here, so a regenerate clears the plot with it.
    this.terrainFeatures.clear();
    // Resource clumps live in their own array (GameLocation.cs L293), not in `objects` — a regenerate
    // clears them here too, or the mining patch would stack on top of itself every time `R` runs.
    this.resourceClumps.length = 0;
    // `characters` deliberately survives a regenerate: the farmer is in that list (added by
    // `addCharacter` in registerGame), and a fresh field should not delete the person standing on it.

    // Pond in the south-west, with a sand shore so the water edge reads cleanly.
    const pond = { x: 12, y: 46, r: 9 };
    for (let ty = 0; ty < this.height; ty++) {
      for (let tx = 0; tx < this.width; tx++) {
        const dx = tx - pond.x;
        const dy = (ty - pond.y) * 1.25;
        const wobble = (random() - 0.5) * 1.6;
        const dist = Math.sqrt(dx * dx + dy * dy) + wobble;
        if (dist < pond.r - 1.5) this.setTile(tx, ty, TILE_TYPE.WATER);
        else if (dist < pond.r) this.setTile(tx, ty, TILE_TYPE.SAND);
      }
    }

    // Path from the farm entrance down to the pond, so the eye has somewhere to walk.
    let pathX = 46;
    /** The path's centre column per row — Step 5 anchors the mine entrance on row 2's entry. */
    const pathRowX = [];
    for (let ty = 0; ty < this.height; ty++) {
      pathX = Math.round(clamp(pathX + (random() - 0.5) * 2, 40, 52));
      pathRowX[ty] = pathX;
      for (let ox = -1; ox <= 1; ox++) {
        const tx = pathX + ox;
        if (this.tileAt(tx, ty) === TILE_TYPE.GRASS) this.setTile(tx, ty, TILE_TYPE.PATH);
      }
    }

    // Step 5: the Farm -> Mine entrance — one MINE_ENTRANCE tile at the top of the path, on row 2's
    // entry (the loop's final `pathX` sits down at the pond, ~40 rows away). Forced AFTER the path
    // loop so the entrance always sits on the path even where the random walk drifted, and BEFORE
    // the scatter below — which skips non-GRASS (the `continue` on `type !== TILE_TYPE.GRASS`) — so
    // the entrance stays object-free. `renderTerrain()` runs at the end of generate(), so the
    // marker bakes into the ground cache like any other tile.
    const entranceX = pathRowX[2];
    this.setTile(entranceX, 2, TILE_TYPE.MINE_ENTRANCE);
    this.mineEntranceTile = { x: entranceX, y: 2 };

    // The shoreline, and the reason it has to exist. `GameLocation.isCollidingPosition` deliberately does
    // NOT treat leaving the map as a collision (`GameLocation.cs` L2502-2513 answers "not colliding" for a
    // box that has left the building), and `divTile` truncates toward zero like C# integer division, so a
    // box one pixel above the top edge still tests tile row 0 (`-1 / 64 == 0`). The only way to keep the
    // farmer on the farm is the way the shipped farm maps do it: the edge tiles are themselves impassable.
    // One ring of water, with a sand beach just inside it so the boundary reads as a shore, not a wall.
    const edge = (tx, ty) =>
      tx === 0 || ty === 0 || tx === this.width - 1 || ty === this.height - 1;
    const beachRing = (tx, ty) =>
      tx === 1 || ty === 1 || tx === this.width - 2 || ty === this.height - 2;
    for (let ty = 0; ty < this.height; ty++) {
      for (let tx = 0; tx < this.width; tx++) {
        if (edge(tx, ty)) this.setTile(tx, ty, TILE_TYPE.WATER);
        else if (beachRing(tx, ty) && this.tileAt(tx, ty) !== TILE_TYPE.WATER) {
          this.setTile(tx, ty, TILE_TYPE.SAND);
        }
      }
    }

    // Scatter trees/rocks/bushes, but never on the path, water or the tillable plot. Phase 12: the
    // trees are real {@link Tree} terrain features now — the axe's felling arm
    // (Axe.js L189-196) reaches `location.terrainFeatures` directly, and `Tree.dayUpdate`/
    // `tickUpdate` run through {@link GameLocation#updateTerrainFeatures} like every other feature.
    // The type mix is a demo choice (the source's map placement decides it): mostly oak, some maple,
    // a few pines; every tree starts mature (`TREE_STAGE`, StardewValley.TerrainFeatures/Tree.cs L85) so the felling loop is
    // playable at boot, and `Tree.wildTreeData` (constants.js) answers `getData` for all three.
    for (let i = 0; i < 520; i++) {
      const tx = Math.floor(random() * this.width);
      const ty = Math.floor(random() * this.height);
      const type = this.tileAt(tx, ty);
      if (type !== TILE_TYPE.GRASS) continue;
      if (Math.abs(tx - pathX) < 4) continue;
      if (tx > 56 && tx < 78 && ty > 14 && ty < 34) continue; // keep the plot clear
      const roll = random();
      if (roll < 0.62) {
        const typeRoll = random();
        const treeType = typeRoll < 0.6 ? BUSHY_TREE : typeRoll < 0.85 ? LEAFY_TREE : PINE_TREE;
        this.setTerrainFeature(new Tree(treeType, TREE_STAGE), tx, ty); // `terrainFeatures.Add(location, new Tree(...))` — the source's own placement shape (cf. GameLocation.cs L2052's grass sibling)
      } else {
        const kind = roll < 0.88 ? 'rock' : 'bush';
        this.addObject({ kind, tx, ty, variant: Math.floor(random() * 3), solid: kind !== 'bush' });
      }
    }

    // Phase 12: the grass scatter — the demo's stand-in for `GameLocation.HandleGrassGrowth`
    // (GameLocation.cs L2018-2082). The source seeds 15 random tiles per spring new year on a farm
    // (`this is Farm` + `IsSpring` + `DaysPlayed > 1`, L2030-2037), each `new Grass(1, 4)` (L2052;
    // the type-7 roll at L2048-2051 is MeadowlandsFarm-only). The demo has no season loop yet, so
    // the initial batch stands in for the whole first year: a fixed count over GRASS tiles only —
    // the source's placement gate is `Diggable` Back tiles (L2045), and the Paths-layer arm
    // (L2057-2075) is map-property gated, which this farm does not carry. The unported placement
    // queries (`IsNoSpawnTile`, `isTileLocationOpen`, `IsTileOccupiedBy`) duck-type to the demo's
    // own occupancy checks below.
    const GRASS_SCATTER_TILES = 140;
    for (let i = 0; i < GRASS_SCATTER_TILES; i++) {
      const tx = Math.floor(random() * this.width);
      const ty = Math.floor(random() * this.height);
      if (this.tileAt(tx, ty) !== TILE_TYPE.GRASS) continue;
      if (tx > 56 && tx < 78 && ty > 14 && ty < 34) continue; // keep the plot clear (planted below)
      if (this.objectAtTile(tx, ty)) continue; // L2044-2045: `objects.TryGetValue` + occupancy gates
      if (this.getTerrainFeatureAt(tx, ty)) continue; // a tree or earlier blade already owns the tile
      this.setTerrainFeature(new Grass(SPRING_GRASS, 4), tx, ty); // L2052: `new Grass(1, 4)`
    }

    // Spawn safety: clear a clearing around the start tile. Without this, the scatter loop can put a
    // tree exactly where the farmer appears, and the player is stuck behind a solid tile at boot.
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = SPAWN.tx + dx;
        const ty = SPAWN.ty + dy;
        if (!this.inBounds(tx, ty)) continue;
        const blocker = this.objectAtTile(tx, ty);
        if (blocker) this.removeObject(blocker);
        // Phase 12: trees and grass are terrain features now, so the clearing has to pull them too.
        if (this.getTerrainFeatureAt(tx, ty)) this.removeTerrainFeature(tx, ty);
        this.setTile(tx, ty, TILE_TYPE.GRASS);
      }
    }

    // The mining patch, placed by hand around the clearing rather than scattered: the scatter loop
    // above only makes draw-only `FarmProp`s, and `resourceClumps` is a separate collection, so the
    // patch is placed explicitly here — deterministically, so the loop is always findable from the
    // spawn. Each thing stands for the source rule it demonstrates:
    //
    //   - **Mine rocks** (indices 752-758, `ResourceClump.getDefaultHealth` L96-113: 8 HP) are the
    //     main loop: any pickaxe breaks them (ResourceClump.cs L213-225, no tier gate), one point of
    //     damage per swing at stone tier (`power = max(1, (upgradeLevel + 1) * 0.75)` = 1), so eight
    //     swings each, and the break reports the stone drop table (L322-364: 10 stone).
    //   - **Stone objects** exercise the `Object` constructor's breakable-stone table
    //     (Object.cs L920-943, switched on the raw string `itemId`): `'8'` is 4 HP, `'10'`/`'25'` 8,
    //     `'14'` 12, `'12'` 16. The `MinutesUntilReady > 0` gate (Pickaxe.cs L137) means a stone
    //     pre-damaged to zero breaks on the next hit whatever the tier says.
    //   - **The boulders** — the 672 clump and the `Boulder` object — demonstrate the tier gates: a
    //     stone pickaxe refuses both (ResourceClump.cs L198-205; the object's own gate,
    //     Object.cs L1142-1149, wants iridium, but the pickaxe's boulder arm catches it first). The
    //     refusal the demo can *show* is the object's — the pickaxe's `boulderRefused` flag drives a
    //     toast (Pickaxe.cs L186-190, where the source draws a dialogue instead). The clump refusal
    //     is silent by construction: the clump gate answers false, the location loop answers false
    //     with it, and the swing falls through to the empty-tile arm — the source's own feedback
    //     there is a sound and a dialogue string, both stripped. The clump is 2x2 and the rocks
    //     1x1; the source takes width/height from the map placement, and the demo picks.
    //
    // `itemId`/`name`/`category` on the stone objects are this demo's content choice — the source
    // fills them from `ItemRegistry`/`Game1.objectData`, which is unported (catalogued in quirks).
    const mineSpot = (tx, ty, place) => {
      const blocker = this.objectAtTile(tx, ty); // a scattered FarmProp would share the tile
      if (blocker) this.removeObject(blocker);
      // Phase 12: a scattered tree or grass blade would share it too.
      if (this.getTerrainFeatureAt(tx, ty)) this.removeTerrainFeature(tx, ty);
      this.setTile(tx, ty, TILE_TYPE.GRASS);
      place();
    };
    const mineRock = (index, tx, ty) =>
      mineSpot(tx, ty, () =>
        this.placeResourceClump(new ResourceClump(index, 1, 1, { x: tx, y: ty })),
      );
    const stoneObject = (itemId, tx, ty) =>
      mineSpot(tx, ty, () => {
        const stone = new StObject({
          itemId,
          name: 'Stone',
          category: -999, // the breakable-stone category (Object.cs L6113-6120)
          tileLocation: { x: tx, y: ty },
        });
        stone.location = this; // `Object.Location` (L529), the host's half — the Chest.js pattern
        this.placeObject(stone);
      });

    // Mine rocks, one per source index, ringing the clearing.
    mineRock(MINE_ROCK_INDICES[0], SPAWN.tx - 6, SPAWN.ty - 2); // 752
    mineRock(MINE_ROCK_INDICES[1], SPAWN.tx - 4, SPAWN.ty + 5); // 754
    mineRock(MINE_ROCK_INDICES[2], SPAWN.tx + 5, SPAWN.ty + 5); // 756
    mineRock(MINE_ROCK_INDICES[3], SPAWN.tx + 4, SPAWN.ty - 5); // 758

    // The boulder clump, south of the clearing. A stone pickaxe refuses it silently — the clump
    // gate answers false (ResourceClump.cs L198-205) and the swing falls through; the toast lives
    // on the `Boulder` object below, where the pickaxe's own boulder arm reports the refusal.
    // Its 2x2 footprint is cleared whole, or a scattered tree could sit on a corner tile.
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = SPAWN.tx - 2 + dx;
        const ty = SPAWN.ty + 6 + dy;
        const blocker = this.objectAtTile(tx, ty);
        if (blocker) this.removeObject(blocker);
        // Phase 12: trees and grass are terrain features now, so the clearing has to pull them too.
        if (this.getTerrainFeatureAt(tx, ty)) this.removeTerrainFeature(tx, ty);
        this.setTile(tx, ty, TILE_TYPE.GRASS);
      }
    }
    this.placeResourceClump(new ResourceClump(BOULDER_INDEX, 2, 2, { x: SPAWN.tx - 2, y: SPAWN.ty + 6 }));

    // One stone object per arm of the constructor table (Object.cs L924-941).
    stoneObject('8', SPAWN.tx - 5, SPAWN.ty - 3); // 4 HP
    stoneObject('10', SPAWN.tx - 3, SPAWN.ty - 5); // 8 HP
    stoneObject('12', SPAWN.tx + 2, SPAWN.ty - 5); // 16 HP
    stoneObject('14', SPAWN.tx + 6, SPAWN.ty); // 12 HP
    stoneObject('25', SPAWN.tx + 6, SPAWN.ty + 2); // 8 HP

    // The `Boulder` object: not a breakable stone (its name is not `'Stone'`, so the constructor
    // table never fires and `minutesUntilReady` stays 0), caught by the pickaxe's boulder arm on
    // its display name — and refused below steel tier exactly like the clump.
    mineSpot(SPAWN.tx + 3, SPAWN.ty + 3, () => {
      const boulder = new StObject({ name: 'Boulder', category: -999, tileLocation: { x: SPAWN.tx + 3, y: SPAWN.ty + 3 } });
      boulder.location = this;
      this.placeObject(boulder);
    });

    // One chest beside the spawn, so the objects phase has something to stand next to. Placed with
    // `placeObject` directly rather than through `addObject`, which wraps every spec in a `FarmProp`
    // (the source's `objects.Add` takes any `Object`, and a chest is one). The tile sits inside the
    // clearing above, so it is guaranteed grass with nothing else on it. `location` is the host's half
    // of `Object.Location` (Chest.cs L397, L474, L637) — the chest reads it for every world call.
    // The contents are this demo's own seed: a placed chest starts empty in the source, but an empty
    // chest is removed on the first interact (Chest.cs L829-842), so the dump needs something to hand
    // over before the removal can be seen. The contents are an `Object` rather than a plain `Item`
    // because the overnight sale counts only `Object`-nominal items (Game1.cs L8047-8050): a taken
    // stack that reaches the bin must be sellable, and `canBeShipped` (Object.cs L1624-1632) needs a
    // `type` the content pack would have supplied (Object.cs L894). Demo choice, catalogued in quirks.
    const chest = new Chest({
      tileLocation: { x: SPAWN.tx + 2, y: SPAWN.ty },
      items: [new StObject({ name: 'Parsnip', qualifiedItemId: '(O)18', price: 35, type: 'Vegetable', stack: 3 })],
    });
    chest.location = this;
    chest.onItemTaken = (item, who) => this.onItemTaken?.(item, who);
    this.placeObject(chest);
    this.chest = chest;

    // The shipping bin, at the source's starter position. `Farm.AddDefaultBuildings` places it at
    // `GetStarterShippingBinLocation()` (Farm.cs L174), which answers the map's `ShippingBinLocation`
    // property or the default tile (71, 14) (L187-194) and records the choice in `mapShippingBinPosition`
    // (L193). The demo has no map properties, so the default stands; the footprint is cleared the way the
    // spawn clearing above is, because the scatter loop can drop a tree on it otherwise.
    // `tilesWide`/`tilesHigh` are constructor options because `BuildingData.Size` (Building.cs L508-509)
    // is an unported content table; the source's bin is two tiles wide — its `doAction` front-row gate
    // reads tileX..tileX+1 (ShippingBin.cs L261) — so the demo places 2x1 and documents that choice here.
    // `location` is the host's half of `GetParentLocation()` (Building.cs L356-358) and `farm` the half of
    // `Game1.getFarm()` (ShippingBin.cs L69-72); `location` goes through the constructor because
    // `initLid()` runs there and scales the lid-open area by `location.tileSize` (ShippingBin.cs L44) —
    // assigning it afterwards would leave the area built at the source's 64px literal. The bin goes in
    // `buildings` (GameLocation.cs L185), the list `leftClick` walks before objects (L8115-8121) — not in
    // `objects`.
    const bin = new ShippingBin({
      tileX: 71,
      tileY: 14,
      tilesWide: 2,
      tilesHigh: 1,
      farm: this,
      location: this,
    });
    this.mapShippingBinPosition = { x: bin.tileX, y: bin.tileY }; // Farm.cs L193
    for (let dx = 0; dx < bin.tilesWide; dx++) {
      const tx = bin.tileX + dx;
      const blocker = this.objectAtTile(tx, bin.tileY);
      if (blocker) this.removeObject(blocker);
      // Phase 12: a scattered tree or grass blade would share the footprint too.
      if (this.getTerrainFeatureAt(tx, bin.tileY)) this.removeTerrainFeature(tx, bin.tileY);
      this.setTile(tx, bin.tileY, TILE_TYPE.GRASS);
    }
    this.buildings = [bin]; // `GameLocation.buildings`, rebuilt with the farm like `objects`
    this.shippingBin = bin;

    // A head start: some ground already tilled, watered and planted, so the loop is visible at once. Each
    // cell is a `HoeDirt` in `terrainFeatures`, which is exactly where `HoeDirt.cs` says worked soil
    // belongs — the map tile underneath is never touched, and stays whatever terrain generated it.
    for (let ty = 16; ty < 30; ty++) {
      for (let tx = 58; tx < 74; tx++) {
        if (this.objectAtTile(tx, ty)) continue;
        // Phase 12: defensive — the scatters above keep the plot clear, but a feature that ever
        // landed here (a grass blade, a young tree) must not be silently overwritten by dirt.
        if (this.getTerrainFeatureAt(tx, ty)) continue;
        const state = (tx + ty) % 3 === 0 ? DIRT_STATE.WATERED : DIRT_STATE.DRY;
        const dirt = this.setTerrainFeature(new HoeDirt(state, this), tx, ty);
        if ((tx * 7 + ty * 3) % 5 !== 0) continue;
        dirt.plant(SEED_FOR_TOOL.seeds);
        // Spread the existing plants over the crop's own phases so the plot does not look like one
        // height of stalks. `phaseDays.length - 1` is the last phase, i.e. ready to pick.
        const crop = dirt.crop;
        if (crop) crop.currentPhase = (tx + ty) % crop.phaseDays.length;
      }
    }

    this.renderTerrain();
    return this;
  }

  /**
   * `GameLocation.objects` is the port of `NetVector2Dictionary<Object, NetString>` (L296): props live on
   * the tile they occupy, so `placeObject` indexes them and there is no second "for quick lookups" map to
   * keep in sync. Specs built inline are wrapped so they gain `isPassable()` / `getBoundingBox()`, which
   * is the interface the collision code at L2654-2660 calls.
   * @param {FarmObject|FarmProp} object
   */
  addObject(object) {
    this.placeObject(object instanceof FarmProp ? object : new FarmProp(object)); // audit-ignore-instanceof: FarmProp is declared in this same module (host glue, not a ported cross-module check)
  }

  /**
   * Removes a prop, and only clears the tile when it still points at that prop — the same guard the old
   * index map had, so a stale reference from a click queue can never delete a live object.
   * @param {FarmProp} object
   */
  removeObject(object) {
    if (this.getObjectAt(object.tx, object.ty) === object) this.removeObjectAt(object.tx, object.ty);
  }

  /**
   * The source's object loop, `GameLocation.UpdateWhenCurrentLocation` (GameLocation.cs L4193-4198):
   * every entry in `objects` gets `UpdateWhenCurrentLocation(time)` once per game tick. The base hook
   * here calls `object.update?.()` — the engine-system convention — but the ported `Chest` carries the
   * source's own name and unit instead, `updateWhenCurrentLocation(deltaTimeMs)` (Chest.cs L1030,
   * milliseconds at L1062/L1078), so this override ticks both shapes: the base hook first, then the
   * source-named one for anything that has it. `FarmProp` has neither, and the chest has no `update`,
   * so in practice exactly one of the two calls lands per object.
   * @param {number} deltaTime seconds — the engine's fixed step, `1000/60` ms
   * @param {import('../../../engine/GameEngine.js').GameEngine|null} [engine]
   */
  updateObjects(deltaTime, engine) {
    super.updateObjects(deltaTime, engine);
    const dtMs = deltaTime * 1000;
    for (const object of this.objects.values()) {
      object.updateWhenCurrentLocation?.(dtMs); // Chest.cs L1030
    }
    // GameLocation.cs L4283-4286: the same pass ticks every building. The ported `ShippingBin`
    // carries the source's own name and unit — `update(deltaSeconds)`, converted to ms inside for
    // the lid sprite (ShippingBin.cs L66 → TemporaryAnimatedSprite L1731).
    for (const building of this.buildings) {
      building.update?.(deltaTime);
    }
  }

  // -------------------------------------------------------------------------
  // Phase 3: the chest / shipping bin / resource clump / stone queuing moved to
  // `SceneRenderer._queueObjects` (engine/SceneRenderer.js) — same depths and the same
  // chest identity guard, now driven by the render call instead of a location hook.
  // -------------------------------------------------------------------------

  /**
   * Pre-renders the immutable ground into an offscreen canvas — pinned to ART resolution (96x72 tiles at
   * `ART_TILE` = 1536x1152 px), NOT `pixelWidth/Height`: at sim scale that canvas would be 6144x4608,
   * over 100 MB of buffer for zero visual gain. `SceneRenderer._drawGround` slice-blits this cache into
   * the sim viewport with smoothing off, which is exactly the source's nearest-neighbour `pixelZoom`
   * upscale. Tilled/watered soil and crops stay dynamic — they change under the hoe.
   */
  renderTerrain() {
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
          case TILE_TYPE.SAND: {
            ctx.fillStyle = COLORS.sand;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            break;
          }
          case TILE_TYPE.MINE_ENTRANCE: {
            // The one tile that says "go down": a stone frame around a dark mouth. Baked into the
            // ground cache like every other tile, so SceneRenderer's slice-blit shows it as-is.
            ctx.fillStyle = COLORS.rock;
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            ctx.fillStyle = COLORS.rockHi;
            ctx.fillRect(x, y, ART_TILE, 3); // lintel
            ctx.fillRect(x, y, 3, ART_TILE); // left jamb
            ctx.fillRect(x + ART_TILE - 3, y, 3, ART_TILE); // right jamb
            ctx.fillStyle = COLORS.entranceDark;
            ctx.fillRect(x + 3, y + 3, ART_TILE - 6, ART_TILE - 3); // the mouth
            break;
          }
          default: {
            // Grass: three tones plus flecks, so a big field does not look like one flat quad.
            const tone = random();
            ctx.fillStyle = COLORS.grass[tone < 0.34 ? 0 : tone < 0.72 ? 1 : 2];
            ctx.fillRect(x, y, ART_TILE, ART_TILE);
            if (tone > 0.86) {
              ctx.fillStyle = COLORS.grassFleck;
              ctx.fillRect(x + Math.floor(random() * 12), y + Math.floor(random() * 12), 2, 3);
            }
            if (type === TILE_TYPE.SOIL) {
              // Should not happen after generate(), but terrain is cheap to keep honest. Worked ground is
              // not listed here any more: it is a `HoeDirt`, drawn by the entity pass, not baked in.
              ctx.fillStyle = COLORS.soil;
              ctx.fillRect(x, y, ART_TILE, ART_TILE);
            }
            break;
          }
        }
      }
    }

    this.terrainCanvas = canvas;
  }

  /**
   * The night between two days. This is the demo's clock reaching the end of its schedule, so it owns the
   * parts of the rollover that are not the location's rules — the calendar, the clock, energy, the water
   * tank — and hands the farming rules to `GameLocation.dayUpdate` (L5043), which walks
   * `terrainFeatures` and gives the night to each `HoeDirt`, which in turn gives it to its `Crop`.
   *
   * The counts it returns used to be the whole point of the loop (`crop.stage++` when the soil was wet).
   * They are now a readout of what the ported rules did, collected by comparing each crop's phase before
   * and after the night.
   *
   * Phase 7 adds the overnight shipping sale (`Game1.newDay`, Game1.cs L7963-8062, cleared at
   * L8202-8203): mini-shipping chests fold their contents into the farm's bin, the bin's `Object`
   * items are sold for gold, and the bin empties. `sold` joins the returned readout so the morning
   * toast can report it.
   *
   * Step 3: this override owns the whole farm-side rollover — the sale, the calendar, the clock and
   * the summary — because the session's `ADVANCE_DAY` gives every registered location exactly one
   * `dayUpdate` per day (Game1.cs L8411-8415) and no longer skips a host-owned key. The session's
   * counter moves first and is passed in as `day`; the farm's `day` and `clock` follow it, and the
   * readout is returned so `ADVANCE_DAY` can hand it back as `farmSummary`.
   *
   * @param {number} day the new day number the session's counter moved to (`Game1.dayOfMonth`)
   * @returns {{ grown: number, ready: number, dried: number, sold: number }}
   */
  dayUpdate(day) {
    const before = new Map();
    for (const dirt of this.terrainFeatures.values()) {
      if (dirt.crop) before.set(dirt, dirt.crop.currentPhase);
    }

    // ---- the overnight sale, in the source's order ------------------------------------------
    // 1. Mini-shipping chests fold into the bin (Game1.cs L7963-8005). The demo's one chest is a
    //    plain placed chest (`specialChestType` stays `None`, Chest.cs L564: no case matches), so
    //    this loop is inert here — it is ported because the source runs it over every location's
    //    objects, and the tests exercise it with a fake chest. The separate-wallet branch
    //    (L7973-7989) reads `player.team.useSeparateWallets` — teams unported, shared fold only.
    for (const object of this.objects.values()) {
      if (object.specialChestType !== 'MiniShippingBin') continue; // L7970
      object.clearNulls(); // L7972: Chest.clearNulls (Chest.cs L1025-1028)
      // L7973-7989: separate-wallet split — teams unported; the shared fold below is the demo's answer.
      const bin = this.getShippingBin(null); // L7992: `getFarm().getShippingBin(player)`; `who` unused
      bin.removeEmptySlots(); // L7993
      for (const item of object.items.items) {
        item.onDetachedFromParent?.(); // L7996
        bin.add(item); // L7997
      }
      object.items.clear(); // L8000: chest.Items.Clear()
    }

    // 2. The sale itself (L8035-8062): compact the bin, then count only the `Object` items.
    //    `item2 is Object obj` (L8047) is answered by duck typing on `price` — the field `Object`
    //    declares (Object.cs L376-377) and `Item` does not — so a plain item in the bin is skipped
    //    exactly where the source's type test skips it. `displayedShippedItems` (L8037-8040) and
    //    `specialOrders` (L8052-8059) are presentation and multiplayer hooks; both stripped.
    const bin = this.getShippingBin(null); // L8035
    bin.removeEmptySlots(); // L8036
    let sold = 0;
    for (const item of bin.items) {
      if (item != null && item.price !== undefined) {
        sold += item.sellToStorePrice(-1) * item.stack; // L8049
      }
    }
    this.coins += sold; // L8061: player.Money += total
    this.lastItemShipped = null; // L8202
    bin.clear(); // L8203

    // The session's counter is the day of record; the farm follows it, and the clock resets to the
    // morning. `super.dayUpdate` (GameLocation.js L1916) hands the night to every `HoeDirt`, which
    // in turn gives it to its `Crop` — the farming rules this demo never grew crops itself.
    this.day = day; // `Game1.dayOfMonth`
    this.clock = DAY_START_MINUTE;
    super.dayUpdate(day);

    let grown = 0;
    let ready = 0;
    let dried = 0;
    for (const dirt of this.terrainFeatures.values()) {
      const crop = dirt.crop;
      if (!crop) continue;
      if (before.has(dirt) && crop.currentPhase > before.get(dirt)) grown += 1;
      if (dirt.readyForHarvest()) ready += 1;
      if (dirt.state !== DIRT_STATE.WATERED) dried += 1;
    }
    return { grown, ready, dried, sold };
  }

  /**
   * Convenience entry point for the tests and any caller that wants "the next night" without naming a
   * day number: it advances the farm's own counter by one and hands it to {@link dayUpdate}, which owns
   * the whole rollover. The session's `ADVANCE_DAY` does not go through here — it increments its own
   * counter and calls `dayUpdate(day)` directly — but the shape a bare `FarmWorld` rolls by is this.
   * @returns {{ grown: number, ready: number, dried: number, sold: number }}
   */
  advanceDay() {
    return this.dayUpdate(this.day + 1);
  }
}

export { FarmProp, FarmMap, FarmWorld };
