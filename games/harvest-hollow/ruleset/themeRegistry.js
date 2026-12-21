/**
 * themeRegistry.js — the `stardewDemo` ruleset's visual registry: raw simulation ids -> procedural
 * Canvas descriptors. Host-side module (the audit treats `src/games/` as host-side); no ported file
 * imports it.
 *
 * The mine tile indices come from `constants.js` (`MINE_TILES`, each cited to its `MineShaft.cs`
 * use site there) so the registry never re-declares a number the sim also branches on. The object
 * entries cover the stones and ores the shell can place — each cited to the `Object` / `MineShaft` /
 * `GameLocation` / `IslandWest` line that gives it its id — plus the cave-wall descriptor the
 * renderer paints for impassable Back tiles.
 *
 * Milestone 6 Stage B: every descriptor that has a painted 16x16 cell also carries a `sprite:`
 * frame — `{ sheet, sx, sy, sw, sh }`, resolved through `spriteFrame()` from `spriteLayout.js`
 * (never hand-copied numbers). `drawEntity` takes the `drawImage` branch only when the bundle is
 * loaded AND the descriptor carries a frame; with `atlases` null every descriptor still draws its
 * Stage A procedural shape, so the draw-count floors the template tests pin stay green. The two
 * fallback descriptors (`fallbackObject` / `fallbackDebris`) deliberately carry NO sprite: the
 * magenta bug box and the neutral curio pebble ARE the "unrecognised" signal — a sprite there
 * would hide the miss.
 */

import { MINE_TILES } from '../../../js/constants.js';
import { spriteFrame } from './spriteLayout.js';

/**
 * The boulder badge, shared by its two lookup keys (see {@link demoThemeRegistry#objects}). A 'rock'
 * shape draws with path fill/stroke only — zero `fillRect`s — which is why the mine entrance test's
 * draw-count floors exclude it. The Stage B frame is the painted boulder cell on `props_buildings`.
 */
const BOULDER = {
  label: 'Boulder',
  fill: '#8a8f98',
  stroke: '#4a4e54',
  shape: 'rock',
  sprite: spriteFrame('props_buildings', 'boulder'),
};

/**
 * The faithful-demo theme. Every entry is a plain descriptor object the renderer draws with
 * primitives — swapping in sprite sheets later means replacing this registry's `draw` side only.
 */
export const demoThemeRegistry = {
  id: 'harvest-hollow',
  // The sim runs at the source's 64 px/tile (`main.js` SIM_TILE / `SOURCE_TILE_SIZE`); the art is 16 px
  // (`main.js` ART_TILE). The mini-grid scales cells independently of either, so the number only matters
  // for world-pixel conversions.
  tileSize: 64,

  /**
   * The tilled-soil palette, moved out of `HoeDirt.js` (porting Rule 6 keeps colours out of the sim).
   * `dry` / `watered` stand in for the two flat `tilesoil` sprites `DrawOptimized` layers
   * (HoeDirt.cs L1015-1019); `furrow` / `highlight` are the lines that make a 16 px square read as
   * worked ground; `seedlingTint` is the darker seed stage from L1028
   * (`new Color(180, 100, 200) * 1f`); `fertilizer` stands in for `GetFertilizerSourceRect`'s atlas
   * patch (L1128+).
   */
  dirt: {
    dry: '#7d5735',
    watered: '#553a24',
    furrow: 'rgba(0,0,0,0.22)',
    highlight: 'rgba(255,255,255,0.06)',
    seedlingTint: 'rgba(180, 100, 200, 0.85)',
    fertilizer: '#b78ec8',
  },

  /**
   * Object entries, keyed the three ways {@link demoThemeRegistry#describeObject} looks an object up:
   * by `Object.parentSheetIndex` (Object.js L146-147 derives it from `itemId`, so a numeric key
   * matches both), by the raw `itemId` string, and by `Object._name` for the host-placed boulder,
   * which carries no itemId (`main.js` builds it as `{ name: 'Boulder' }`). Anything unrecognised
   * falls through to {@link demoThemeRegistry#fallbackObject}.
   */
  objects: {
    // The mine entrance boulder (Mine.cs L15: `new Object(tile, "78")`) and the host-placed farm
    // boulder (`main.js`, `_name: 'Boulder'`, no itemId) — the same rock under two lookup keys.
    78: BOULDER, // Mine.cs L15: "78"
    Boulder: BOULDER, // `main.js` farm boulder: `_name === 'Boulder'`

    // Plain stones and ores. Every one is a 'box' badge (one fill + one stroke) so the draw-count
    // floors the template tests assert keep holding; the two boulder keys above stay 'rock'. Each
    // also carries its Stage B cell on `props_buildings` (Stage A shapes are untouched fallbacks).
    8: { label: 'Stone', fill: '#9a9a92', stroke: '#5a5a54', shape: 'box', sprite: spriteFrame('props_buildings', 'stone') }, // Object.cs L924-926: breakable stone, respawn 4
    10: { label: 'Stone', fill: '#909088', stroke: '#565650', shape: 'box', sprite: spriteFrame('props_buildings', 'stone') }, // Object.cs L927-929: respawn 8
    12: { label: 'Stone', fill: '#7d7d75', stroke: '#4a4a44', shape: 'box', sprite: spriteFrame('props_buildings', 'stone') }, // Object.cs L930-932: respawn 16; hard — a base pickaxe cannot break it (L1124)
    14: { label: 'Stone', fill: '#737369', stroke: '#44443e', shape: 'box', sprite: spriteFrame('props_buildings', 'stone') }, // Object.cs L933-935: respawn 12; hard — a base pickaxe cannot break it (L1124)
    25: { label: 'Mussel', fill: '#7a8a9a', stroke: '#4a5a6a', shape: 'box', sprite: spriteFrame('props_buildings', 'mussel') }, // IslandWest.cs L507-511: mussel node, drops (O)826 (L556)
    343: { label: 'Stone', fill: '#8a8f98', stroke: '#4a4e54', shape: 'box', sprite: spriteFrame('props_buildings', 'pathStone') }, // GameLocation.cs L17241: `(O)343` path stone
    450: { label: 'Stone', fill: '#848992', stroke: '#464a52', shape: 'box', sprite: spriteFrame('props_buildings', 'pathStone') }, // GameLocation.cs L17247: `(O)450` path stone
    751: { label: 'Copper ore', fill: '#c9822f', stroke: '#8a5a1f', shape: 'box', sprite: spriteFrame('props_buildings', 'copperNode') }, // MineShaft.cs L1735: `getAppropriateOre` copper node
    290: { label: 'Iron ore', fill: '#9aa8a0', stroke: '#5a6a62', shape: 'box', sprite: spriteFrame('props_buildings', 'ironNode') }, // MineShaft.cs L1754 / L1763: iron (mine area 40)
    764: { label: 'Gold ore', fill: '#d8b544', stroke: '#8a6f1f', shape: 'box', sprite: spriteFrame('props_buildings', 'goldNode') }, // MineShaft.cs L1772 / L1787: gold (mine area 80 / 121)
  },

  /** Mine-sheet tile entries keyed by sprite index. Each carries its Stage B cell on `terrain`. */
  tiles: {
    [MINE_TILES.LADDER_UP_EXIT]: { label: 'Ladder up (exit)', fill: '#8a6a3b', stroke: '#5a421f', shape: 'ladder', sprite: spriteFrame('terrain', 'ladderUpExit') }, // L848 / L3088: `findLadder` scans it, interacting exits the mine
    [MINE_TILES.ELEVATOR_UP]: { label: 'Elevator up', fill: '#3b6d8a', stroke: '#1f425a', shape: 'ladder', sprite: spriteFrame('terrain', 'elevatorUp') }, // L859 / L3081
    [MINE_TILES.LADDER_DOWN]: { label: 'Ladder', fill: '#a3803f', stroke: '#5a421f', shape: 'ladder', sprite: spriteFrame('terrain', 'ladderDown') }, // L1995 / L3644: `doCreateLadder*` writes it, interacting descends (L3098)
    [MINE_TILES.SHAFT]: { label: 'Shaft', fill: '#17161a', stroke: '#0a0a0c', shape: 'pit', sprite: spriteFrame('terrain', 'shaftPit') }, // L3639
    [MINE_TILES.COAL_CART]: { label: 'Coal cart', fill: '#3a3630', stroke: '#c9822f', shape: 'cart', sprite: spriteFrame('terrain', 'coalCart') }, // L825 / L3112
    [MINE_TILES.COAL_CART_OPEN]: { label: 'Coal cart (open)', fill: '#3a3630', stroke: '#e8b45a', shape: 'cart', sprite: spriteFrame('terrain', 'coalCartOpen') }, // L827
    [MINE_TILES.ELEVATOR_LIT]: { label: 'Elevator (lit)', fill: '#d8b544', stroke: '#8a6f1f', shape: 'glow', sprite: spriteFrame('terrain', 'elevatorLit') }, // L540
  },

  /** What an unrecognised object badge falls back to. */
  fallbackObject: { label: 'Object', fill: '#c84b9e', stroke: '#401030', shape: 'box' },

  /**
   * Debris badges, keyed by the qualified id the debris carries (`d.item?.qualifiedItemId ??
   * d.itemId` — resource debris has no `item`, so the shell resolves the raw id). Every entry
   * is a 'box' badge (one fill + one stroke) like {@link demoThemeRegistry#objects}: `drawEntity`
   * has no pebble shape, and the draw-count floors the template tests assert keep holding.
   * Colors are demo choices in the shell's existing palette — the stone/ore tones match the
   * matching `objects` entries above so a dropped chunk reads as the node it came from. Each
   * entry carries its Stage B cell on `monsters_items` (the drop vocabulary the sheet's rows 1-3
   * paint), so a loaded bundle turns every pebble into its item icon.
   */
  debris: {
    '(O)390': { label: 'Stone', fill: '#9a9a92', stroke: '#5a5a54', shape: 'box', sprite: spriteFrame('monsters_items', 'stone') },
    '(O)378': { label: 'Copper Ore', fill: '#c9822f', stroke: '#8a5a1f', shape: 'box', sprite: spriteFrame('monsters_items', 'copperOre') },
    '(O)380': { label: 'Iron Ore', fill: '#9aa8a0', stroke: '#5a6a62', shape: 'box', sprite: spriteFrame('monsters_items', 'ironOre') },
    '(O)384': { label: 'Gold Ore', fill: '#d8b544', stroke: '#8a6f1f', shape: 'box', sprite: spriteFrame('monsters_items', 'goldOre') },
    '(O)386': { label: 'Iridium Ore', fill: '#7a6a9a', stroke: '#4a3a6a', shape: 'box', sprite: spriteFrame('monsters_items', 'iridiumOre') },
    '(O)382': { label: 'Coal', fill: '#3a3630', stroke: '#1a1816', shape: 'box', sprite: spriteFrame('monsters_items', 'coal') },
    '(O)388': { label: 'Wood', fill: '#8a6a3b', stroke: '#5a421f', shape: 'box', sprite: spriteFrame('monsters_items', 'wood') },
    '(O)60': { label: 'Emerald', fill: '#3a9a5a', stroke: '#1f5a34', shape: 'box', sprite: spriteFrame('monsters_items', 'emerald') },
    '(O)62': { label: 'Aquamarine', fill: '#4a9aba', stroke: '#2a5a7a', shape: 'box', sprite: spriteFrame('monsters_items', 'aquamarine') },
    '(O)64': { label: 'Ruby', fill: '#ba4a4a', stroke: '#7a2a2a', shape: 'box', sprite: spriteFrame('monsters_items', 'ruby') },
    '(O)66': { label: 'Amethyst', fill: '#9a6aba', stroke: '#5a3a7a', shape: 'box', sprite: spriteFrame('monsters_items', 'amethyst') },
    '(O)68': { label: 'Topaz', fill: '#c98a3a', stroke: '#8a5a1f', shape: 'box', sprite: spriteFrame('monsters_items', 'topaz') },
    '(O)70': { label: 'Sapphire', fill: '#4a6aba', stroke: '#2a3a7a', shape: 'box', sprite: spriteFrame('monsters_items', 'sapphire') },
    '(O)72': { label: 'Diamond', fill: '#daeefa', stroke: '#8aaabb', shape: 'box', sprite: spriteFrame('monsters_items', 'diamond') },
    '(O)74': { label: 'Prismatic Shard', fill: '#eafaea', stroke: '#aabbaa', shape: 'box', sprite: spriteFrame('monsters_items', 'prismaticShard') },
    '(O)535': { label: 'Geode', fill: '#8a8478', stroke: '#4a4640', shape: 'box', sprite: spriteFrame('monsters_items', 'geode') },
    '(O)536': { label: 'Frozen Geode', fill: '#7a9aba', stroke: '#3a5a7a', shape: 'box', sprite: spriteFrame('monsters_items', 'frozenGeode') },
    '(O)537': { label: 'Magma Geode', fill: '#ba6a4a', stroke: '#7a3a2a', shape: 'box', sprite: spriteFrame('monsters_items', 'magmaGeode') },
  },

  /** What an unrecognised debris badge falls back to: the neutral curio pebble. */
  fallbackDebris: { label: 'Curio', fill: '#a89a7a', stroke: '#6a5f4a', shape: 'box' },
  /** What an empty mine cell draws as: the generated level's rock floor. */
  fallbackTile: { label: 'Rock floor', fill: '#3b3a36', stroke: '#2a2926', shape: 'box', sprite: spriteFrame('terrain', 'rockFloor') },
  /**
   * The cave wall — a Back tile flagged impassable with **no** tilesheet sprite (stubMap.js
   * `block()`, L84-91). The renderer detects it with the unsheet-narrowed
   * `doesTileHaveProperty(x, y, 'Passable', 'Back') != null` and paints this box; it moved here
   * from `renderer.js`'s module-private `WALL_TILE` so the theme owns every colour the shell draws
   * (porting rule 6 — state, never pixels). The shape stays 'box': the mine tests count its
   * fill and stroke (with `atlases` null, as the tests run it); the Stage B cell is the painted
   * cave wall on `terrain`.
   */
  wallTile: { label: 'Cave wall', fill: '#1b1a18', stroke: '#0a0908', shape: 'box', sprite: spriteFrame('terrain', 'caveWall') },

  // -------------------------------------------------------------------------
  // Milestone 6 Stage B: the actor and item sprite lookups. The character painters
  // (`render/painters.js`) resolve their frames through these methods — one source of
  // truth for the cell mapping — and the touch hotbar (M6 chunk 4) reads {@link
  // demoThemeRegistry#describeItem} for its icons. Unknown keys answer `null`, which
  // is exactly the painters' "draw the Stage A stub" signal; nothing here throws.
  // -------------------------------------------------------------------------

  /** The farmer — one cell, keyed by role rather than id. */
  characters: {
    farmer: { label: 'Farmer', sprite: spriteFrame('characters_npcs', 'farmer') },
  },

  /** The four townsfolk, keyed by `NpcActor.portrait` (`painters.js`'s `PALETTES` keys). */
  npcs: {
    gideon: { label: 'Gideon', sprite: spriteFrame('characters_npcs', 'gideon') },
    clara: { label: 'Clara', sprite: spriteFrame('characters_npcs', 'clara') },
    vance: { label: 'Vance', sprite: spriteFrame('characters_npcs', 'vance') },
    marge: { label: 'Marge', sprite: spriteFrame('characters_npcs', 'marge') },
  },

  /** The monster archetypes (`paintMonsterArt`'s switch); the untagged case maps to the slime. */
  monsters: {
    slime: { label: 'Slime', sprite: spriteFrame('monsters_items', 'slime') },
    blightCrawler: { label: 'Blight-Crawler', sprite: spriteFrame('monsters_items', 'blightCrawler') },
    wispLure: { label: 'Wisp-Lure', sprite: spriteFrame('monsters_items', 'wispLure') },
    hollowed: { label: 'The Hollowed', sprite: spriteFrame('monsters_items', 'hollowed') },
    deepDweller: { label: 'Deep-Dweller', sprite: spriteFrame('monsters_items', 'deepDweller') },
    wailer: { label: 'The Wailer', sprite: spriteFrame('monsters_items', 'wailer') },
  },

  /**
   * The carried/consumable items the sheet paints icons for — the hotbar and forage vocabulary.
   * Only ids with a painted cell live here: a descriptor without `sprite` would be dead weight,
   * and the painters never ask for them.
   */
  items: {
    '(O)18': { label: 'Parsnip', sprite: spriteFrame('monsters_items', 'parsnip') },
    '(O)950': { label: 'Turnip', sprite: spriteFrame('monsters_items', 'turnip') },
    '(O)93': { label: 'Torch', sprite: spriteFrame('monsters_items', 'torch') },
    '(O)957': { label: 'Amber Oil', sprite: spriteFrame('monsters_items', 'lanternOil') },
    // Gate-2 nit 3: `(O)441` — the shop's Lantern Oil flask (`ShopOverlay.LANTERN_OIL`, the
    // forge's 75g special) — shares the ONE painted lanternOil cell with Amber Oil: the sheet
    // paints a single flask, and both oil ids map to it.
    '(O)441': { label: 'Lantern Oil', sprite: spriteFrame('monsters_items', 'lanternOil') },
  },

  /** @returns {{ label: string, sprite: object } | null} the farmer descriptor (always has a cell) */
  describeFarmer() {
    return this.characters.farmer ?? null;
  },

  /**
   * @param {string} [portrait] the actor's portrait id
   * @returns {object|null} the townsfolk descriptor, or null for an unknown portrait
   */
  describeNpc(portrait) {
    return this.npcs[portrait] ?? null;
  },

  /**
   * @param {string} [archetype] the monster's nominal archetype tag
   * @returns {object|null} the archetype descriptor; an untagged monster (`undefined`) maps to
   *   the slime, an unknown tag answers null (the painter keeps its procedural default branch)
   */
  describeMonster(archetype) {
    return this.monsters[archetype ?? 'slime'] ?? null;
  },

  /**
   * @param {string} qualified a qualified item id, e.g. `"(O)93"`
   * @returns {object|null} the item descriptor, or null when the sheet paints no icon for it
   */
  describeItem(qualified) {
    return this.items[qualified] ?? null;
  },

  /**
   * Looks an object up by the three keys it can carry, in order: `parentSheetIndex` (the numeric id
   * Object.js derives from `itemId`), the raw `itemId` string, then `_name` — the host-placed boulder
   * (`main.js`) carries neither id but is named `'Boulder'`. Anything unrecognised falls through to
   * {@link demoThemeRegistry#fallbackObject}.
   * @param {{ parentSheetIndex?: number, itemId?: string, _name?: string }} obj a ported `Object`
   */
  describeObject(obj) {
    return (
      this.objects[obj.parentSheetIndex] ??
      this.objects[obj.itemId] ??
      this.objects[obj._name] ??
      this.fallbackObject
    );
  },

  /**
   * Looks a debris badge up by the qualified id the debris carries. The caller resolves the id
   * (`d.item?.qualifiedItemId ?? d.itemId`) because resource debris spawns bare — no `item`
   * until collect time (Debris.js L257-302). Anything unrecognised falls through to
   * {@link demoThemeRegistry#fallbackDebris}, never to {@link demoThemeRegistry#fallbackObject}:
   * a curio pebble reads as debris, the magenta box reads as a bug.
   * @param {string} qualified the debris' qualified id, e.g. `"(O)390"`
   */
  describeDebris(qualified) {
    return this.debris[qualified] ?? this.fallbackDebris;
  },

  /**
   * @param {number} index a `mine`-sheet sprite index
   * @returns {object|null} the descriptor, or null when the cell is plain floor
   */
  describeTile(index) {
    return this.tiles[index] ?? null;
  },
};