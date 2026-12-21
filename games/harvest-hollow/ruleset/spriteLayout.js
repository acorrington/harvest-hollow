/**
 * spriteLayout.js — the Stage B/C sprite-sheet layout: the ONE table that names every sheet,
 * every cell on it, and where each cell sits. Pure data, Node-importable (the same discipline as
 * `themeRegistry.js`), and the single source of truth BOTH consumers read:
 *
 *   - `scripts/generate-stageb-assets.mjs` walks this table to paint each cell into the right rect of
 *     each committed PNG (`games/harvest-hollow/assets/`), so the generator can never drift from the
 *     layout the game reads. A sheet with `generated: false` is hand-authored and is skipped by the
 *     generator (never clobbered), so a sheet can be swapped for an Aseprite export 1-for-1.
 *   - `themeRegistry.js` resolves its `sprite:` fields through {@link spriteFrame}, so a descriptor's
 *     frame coordinates are derived here — never hand-copied numbers.
 *
 * The base grid is 16x16 (`SPRITE_FRAME`, matching `main.js`'s `ART_TILE`); sheets are `cols` x `rows`
 * of cells, row-major. A sheet may declare `cellW`/`cellH` (default 16: the Stage C foliage sheet is a
 * 32x32 grid) and a cell may override its own `w`/`h` (art px; the foliage stump is a 16x16 frame in
 * its sheet's 32x32 grid slot). Cell (col, row) sits at pixel `sx = col * cellW`, `sy = row * cellH`;
 * sheet pixel dimensions are derived from the grid, never stored.
 *
 * The Stage B sheets (Milestone 6): `terrain.png`, `props_buildings.png`, `characters_npcs.png`,
 * `monsters_items.png`. The Stage C vertical-slice sheets (Q-167): `foliage.png` (32x32 scenery tree
 * variants 0-2 + 16x16 stump) and `farmer_walk.png` (4 directions x 4 walk frames, 16x16 each); the
 * terrain sheet's rows 2-3 carry the open-air ground tiles (and two extra water ripple phases) the
 * overworld bake consumes.
 *
 * A cell nobody draws yet is simply absent from its sheet's `cells` — the registry falls back to the
 * Stage A procedural stub for exactly that case (and `drawEntity` falls back when the sheet itself
 * failed to load, per-sheet `onerror -> null` in `render/spriteArt.js`).
 *
 * @module games/harvest-hollow/ruleset/spriteLayout
 */

/** The base grid cell size, in art pixels (the spec's 16x16 base grid; `ART_TILE` in constants). */
export const SPRITE_FRAME = 16;

/** The Stage B outline colour, baked into every sprite's silhouette by the generator (`#1b1d29`). */
export const SPRITE_OUTLINE = '#1b1d29';

/**
 * Build the 16 mask cells of one `ground_edges.png` block: mask bit 1 = N, 2 = E, 4 = S, 8 = W;
 * the mask's four cells sit in a 4x4 block whose columns start at `colBase`.
 * @param {string} prefix @param {number} colBase @returns {Record<string, { col: number, row: number }>}
 */
function groundEdgeCells(prefix, colBase) {
  const cells = {};
  for (let mask = 0; mask < 16; mask++) {
    cells[`${prefix}${mask}`] = { col: colBase + (mask % 4), row: Math.floor(mask / 4) };
  }
  return cells;
}

/**
 * The nine sheets. `cells` maps a cell name to its column/row; {@link spriteFrame} turns that into the
 * `{ sheet, sx, sy, sw, sh }` frame the renderer consumes. Sheet pixel dimensions are derived, never
 * stored: `width = cols * SPRITE_FRAME`, `height = rows * SPRITE_FRAME` (the tests pin the committed
 * PNGs against exactly those numbers).
 * @type {Readonly<Record<string, { file: string, cols: number, rows: number, cells: Readonly<Record<string, { col: number, row: number }>> }>>}
 */
/** The farmer_walk row names in `FACING` order (0 up, 1 right, 2 down, 3 left — Character.js). */
export const FARMER_WALK_DIRS = Object.freeze(['up', 'right', 'down', 'left']);

/** The number of walk frames per direction in `farmer_walk.png` (`[stepL, idle, stepR, idle]`). */
export const FARMER_WALK_FRAME_COUNT = 4;

/** The number of ripple frames in `water_anim.png` (one full cycle = 1 s at 4 fps). */
export const WATER_ANIM_FRAME_COUNT = 4;

/** The six monster archetypes that own a row in `monster_anim.png` (same order as the sheet rows). */
export const MONSTER_ANIM_ARCHETYPES = Object.freeze(['slime', 'blightCrawler', 'wispLure', 'hollowed', 'deepDweller', 'wailer']);
/** The number of loop frames per monster archetype in `monster_anim.png`. */
export const MONSTER_ANIM_FRAME_COUNT = 4;
/** Playback speeds (frames/sec) per monster archetype - heavier things move slower. */
const MONSTER_ANIM_FPS = Object.freeze({ slime: 5, blightCrawler: 7, wispLure: 3, hollowed: 2.5, deepDweller: 2.5, wailer: 1.8 });

/** The four townsfolk portrait ids that own a 4-frame walk strip in `npc_walk.png`. */
export const NPC_WALK_IDS = Object.freeze(['gideon', 'clara', 'vance', 'marge']);
/** The number of walk frames per direction in `npc_walk.png` (`[stepL, idle, stepR, idle]`). */
export const NPC_WALK_FRAME_COUNT = 4;

/**
 * Build the 64 `npc_walk.png` cells: each NPC owns 4 columns (frames) x 4 rows (directions in
 * `FARMER_WALK_DIRS` order; column block = npcIndex * 4 + frame; row = direction). Cell names are
 * `${npcId}_${dir}${frame}`, e.g. `clara_right2`.
 */
function npcWalkCells() {
  const cells = {};
  NPC_WALK_IDS.forEach((npcId, npcIndex) => {
    FARMER_WALK_DIRS.forEach((dirName, row) => {
      for (let frame = 0; frame < NPC_WALK_FRAME_COUNT; frame++) {
        cells[`${npcId}_${dirName}${frame}`] = { col: npcIndex * NPC_WALK_FRAME_COUNT + frame, row };
      }
    });
  });
  return cells;
}

/** The ground-edge transition mask bits: bit 1 N, bit 2 E, bit 4 S, bit 8 W. */
export const GROUND_EDGE_BITS = Object.freeze({ N: 1, E: 2, S: 4, W: 8 });

export const SPRITE_SHEETS = Object.freeze({
  /**
   * Ground and mine tiles: the open-air terrain vocabulary plus every `MINE_TILES` sprite index the
   * registry describes (ladders, elevators, carts, shaft) and the two fallback tiles (`rockFloor` for
   * `fallbackTile`, `caveWall` for `wallTile`).
   *
   * Gate-2 nit 3 (documented deferral): Row 0's ground cells (grass, dirtDry, dirtWatered, water,
   * path, sand) are PAINTED in the sheet but no painter consumes them yet — the open-air ground
   * still renders from the Stage A procedural cache (`FarmWorld.renderTerrain`,
   * `HollowLocation.bakeTerrain`, `SceneRenderer._paintSoil`). Per-tile sprite baking for the large
   * outdoor zones is a deliberate later-milestone decision; today the sprite draws are Row 1's mine
   * tiles plus the two fallback tiles.
   */
  terrain: {
    file: 'terrain.png',
    cols: 8,
    rows: 5,
    generated: true,
    cells: Object.freeze({
      // Row 0 — the ground vocabulary.
      grass: { col: 0, row: 0 },
      dirtDry: { col: 1, row: 0 },
      dirtWatered: { col: 2, row: 0 },
      water: { col: 3, row: 0 },
      path: { col: 4, row: 0 },
      sand: { col: 5, row: 0 },
      rockFloor: { col: 6, row: 0 },
      caveWall: { col: 7, row: 0 },
      // Row 1 — the mine's interactive tiles, keyed 1:1 to `MINE_TILES` by the registry.
      ladderUpExit: { col: 0, row: 1 },
      elevatorUp: { col: 1, row: 1 },
      ladderDown: { col: 2, row: 1 },
      shaftPit: { col: 3, row: 1 },
      coalCart: { col: 4, row: 1 },
      coalCartOpen: { col: 5, row: 1 },
      elevatorLit: { col: 6, row: 1 },
      // Row 2 — Stage C (Q-167): seamless open-air ground tiles consumed by HollowLocation.bakeTerrain
      // (three seeded grass variants matching the procedural tone split, two path fills, water, two
      // soil fills). Seamless: no per-tile dark border, edge tones harmonised across the row.
      grassA: { col: 0, row: 2 },
      grassB: { col: 1, row: 2 },
      grassC: { col: 2, row: 2 },
      pathA: { col: 3, row: 2 },
      pathB: { col: 4, row: 2 },
      waterA: { col: 5, row: 2 },
      soilA: { col: 6, row: 2 },
      soilB: { col: 7, row: 2 },
      // Row 3 — two more water ripple phases, so a pond does not repeat one tile in a hard grid.
      waterB: { col: 0, row: 3 },
      waterC: { col: 1, row: 3 },
      // Row 4 — Stage C (Q-167) building & interior tiles: interior floor/wall/door, the exterior
      // facade / roof / door cells (`bakeTerrain` picks by `isOutdoors` + footprint) and the
      // daytime window cell stamped over outdoor walls at each `litWindows` rect.
      floorA: { col: 0, row: 4 },
      floorB: { col: 1, row: 4 },
      wallInt: { col: 2, row: 4 },
      doorIn: { col: 3, row: 4 },
      wallExt: { col: 4, row: 4 },
      roofExt: { col: 5, row: 4 },
      doorExt: { col: 6, row: 4 },
      windowPane: { col: 7, row: 4 },
    }),
  },

  /**
   * Props and buildings: the breakable stones / ores / mussel the registry's `objects` table holds,
   * the chest (closed + open) and shipping bin the painters mirror, and the Milestone 5 props (beacon
   * cairn unlit/lit, ghost cap forage).
   */
  props_buildings: {
    file: 'props_buildings.png',
    cols: 8,
    rows: 2,
    generated: true,
    cells: Object.freeze({
      boulder: { col: 0, row: 0 },
      stone: { col: 1, row: 0 },
      mussel: { col: 2, row: 0 },
      copperNode: { col: 3, row: 0 },
      ironNode: { col: 4, row: 0 },
      goldNode: { col: 5, row: 0 },
      pathStone: { col: 6, row: 0 },
      chest: { col: 7, row: 0 },
      chestOpen: { col: 0, row: 1 },
      bin: { col: 1, row: 1 },
      beacon: { col: 2, row: 1 },
      beaconLit: { col: 3, row: 1 },
      ghostCap: { col: 4, row: 1 },
      woodPile: { col: 5, row: 1 },
      fence: { col: 6, row: 1 },
      lampPost: { col: 7, row: 1 },
    }),
  },

  /**
   * Characters and townsfolk: the farmer and the four portrait ids `paintNpcArt`'s palettes are keyed
   * by (`gideon` / `clara` / `vance` / `marge` — `js/npcs/townsfolkData.js` `TOWNSFOLK_IDS`).
   */
  characters_npcs: {
    file: 'characters_npcs.png',
    cols: 8,
    rows: 1,
    generated: true,
    cells: Object.freeze({
      farmer: { col: 0, row: 0 },
      gideon: { col: 1, row: 0 },
      clara: { col: 2, row: 0 },
      vance: { col: 3, row: 0 },
      marge: { col: 4, row: 0 },
    }),
  },

  /**
   * Monsters and items: the four band archetypes plus the untagged slime (the `paintMonsterArt`
   * switch), then the dropped-item vocabulary — ores, coal, wood, stone, the eight gems, the three
   * geodes, lantern oil, torches, parsnip and turnip — matching the registry's `debris` keys and the
   * shop/forage item ids in `js/npcs/townsfolkData.js`.
   */
  monsters_items: {
    file: 'monsters_items.png',
    cols: 8,
    rows: 4,
    generated: true,
    cells: Object.freeze({
      // Row 0 — the monster silhouettes, keyed by `paintMonsterArt`'s archetype switch.
      slime: { col: 0, row: 0 },
      blightCrawler: { col: 1, row: 0 },
      wispLure: { col: 2, row: 0 },
      hollowed: { col: 3, row: 0 },
      deepDweller: { col: 4, row: 0 },
      wailer: { col: 5, row: 0 }, // Q-172/Q-173: The Wailer portrait (col 5 was free in row 0)
      // Row 1 — ores and resources (the debris drop vocabulary).
      copperOre: { col: 0, row: 1 },
      ironOre: { col: 1, row: 1 },
      goldOre: { col: 2, row: 1 },
      iridiumOre: { col: 3, row: 1 },
      coal: { col: 4, row: 1 },
      wood: { col: 5, row: 1 },
      stone: { col: 6, row: 1 },
      // Row 2 — the gems, in debris-table order.
      emerald: { col: 0, row: 2 },
      aquamarine: { col: 1, row: 2 },
      ruby: { col: 2, row: 2 },
      amethyst: { col: 3, row: 2 },
      topaz: { col: 4, row: 2 },
      sapphire: { col: 5, row: 2 },
      diamond: { col: 6, row: 2 },
      prismaticShard: { col: 7, row: 2 },
      // Row 3 — geodes and the consumables.
      geode: { col: 0, row: 3 },
      frozenGeode: { col: 1, row: 3 },
      magmaGeode: { col: 2, row: 3 },
      lanternOil: { col: 3, row: 3 },
      torch: { col: 4, row: 3 },
      parsnip: { col: 5, row: 3 },
      turnip: { col: 6, row: 3 },
    }),
  },

  /**
   * Stage C (Q-167): seamless ground-transition overlays, 16 masks per material (4 columns x 4
   * rows per block). `mask` bit 1 = north, 2 = east, 4 = south, 8 = west borders a different
   * ground type: `path0..15` and `soil0..15` paint a grass lip on those sides, `water0..15` paint
   * the shallow shoreline band. `HollowLocation.bakeTerrain` picks the cell from the neighbour mask.
   */
  ground_edges: {
    file: 'ground_edges.png',
    cols: 12,
    rows: 4,
    generated: true,
    cells: Object.freeze({
      ...groundEdgeCells('path', 0),
      ...groundEdgeCells('soil', 4),
      ...groundEdgeCells('water', 8),
    }),
  },

  /**
   * Stage C (Q-167): transparent animated-water ripple overlays (4 frames, 16x16, no outline;
   * `HollowLocation.updateWaterAnimation` redraws each water tile's baked base cell and lays one
   * frame over it at 4 fps with a per-tile phase offset).
   */
  water_anim: {
    file: 'water_anim.png',
    cols: 4,
    rows: 1,
    generated: true,
    cells: Object.freeze({
      water0: { col: 0, row: 0 },
      water1: { col: 1, row: 0 },
      water2: { col: 2, row: 0 },
      water3: { col: 3, row: 0 },
    }),
  },

  /**
   * Stage C (Q-167): interior furniture, station props and overworld landmark cells (outlined
   * 16x16 sprites keyed by `HollowProp.kind`). `paintProp` tries this sheet first for any prop
   * kind it carries, then keeps the procedural branch as the fallback.
   */
  interiors: {
    file: 'interiors.png',
    cols: 8,
    rows: 5,
    generated: true,
    cells: Object.freeze({
      bed: { col: 0, row: 0 }, table: { col: 1, row: 0 }, counter: { col: 2, row: 0 }, cabinet: { col: 3, row: 0 },
      bench: { col: 4, row: 0 }, pew: { col: 5, row: 0 }, altar: { col: 6, row: 0 }, stove: { col: 7, row: 0 },
      furnace: { col: 0, row: 1 }, anvil: { col: 1, row: 1 }, rack: { col: 2, row: 1 }, press: { col: 3, row: 1 },
      planter: { col: 4, row: 1 }, booth: { col: 5, row: 1 }, jukebox: { col: 6, row: 1 }, board: { col: 7, row: 1 },
      rope: { col: 0, row: 2 }, window: { col: 1, row: 2 }, millstone: { col: 2, row: 2 }, sacks: { col: 3, row: 2 },
      ladder: { col: 4, row: 2 }, waterwheel: { col: 5, row: 2 }, signpost: { col: 6, row: 2 }, lamp: { col: 7, row: 2 },
      flower: { col: 0, row: 3 }, moonBloom: { col: 1, row: 3 }, fence: { col: 2, row: 3 }, log: { col: 3, row: 3 },
      bin: { col: 4, row: 3 }, nightstand: { col: 5, row: 3 }, chair: { col: 6, row: 3 }, plantPot: { col: 7, row: 3 },
      coatRack: { col: 0, row: 4 }, picture: { col: 1, row: 4 },
    }),
  },

  /**
   * Q-168: the Farmhouse Cozy Pass's multi-tile furniture cells (48x32 grid, per-cell w/h). These
   * are the 2x2 beds/tables, the 2x1 counter/window and the 3x2 rug decal; `HollowProp` carries the
   * matching tile footprint (`w`/`h`) and `paintProp` draws the frame at the prop's anchor tile.
   */
  interior_big: {
    file: 'interior_big.png',
    cols: 3,
    rows: 6,
    cellW: 48,
    cellH: 32,
    generated: true,
    cells: Object.freeze({
      // Row 0: the Farmhouse set (Q-168).
      bedBig: { col: 0, row: 0, w: 32, h: 32 },
      tableBig: { col: 1, row: 0, w: 32, h: 32 },
      windowWide: { col: 2, row: 0, w: 32, h: 16 },
      // Row 1: rug + kitchen counter + Church stained-glass window.
      rug: { col: 0, row: 1, w: 48, h: 32 },
      counterWide: { col: 1, row: 1, w: 32, h: 16 },
      windowChapel: { col: 2, row: 1, w: 32, h: 16 },
      // Row 2: Q-169 signature pieces — Forge furnace, Apothecary press, Colony House hearth.
      furnaceBig: { col: 0, row: 2, w: 32, h: 32 },
      pressBig: { col: 1, row: 2, w: 32, h: 32 },
      hearthBig: { col: 2, row: 2, w: 32, h: 32 },
      // Row 3: Old Mill millstone, Diner booth, Clinic cot.
      millstoneBig: { col: 0, row: 3, w: 32, h: 32 },
      boothBig: { col: 1, row: 3, w: 32, h: 32 },
      bedClinic: { col: 2, row: 3, w: 32, h: 32 },
      // Row 4: Diner long counter, Church long altar, Old Mill wide sack stack.
      counterLong: { col: 0, row: 4, w: 48, h: 16 },
      altarBig: { col: 1, row: 4, w: 48, h: 16 },
      sacksWide: { col: 2, row: 4, w: 32, h: 16 },
      // Row 5: Forge / Watchtower anvil + rack, long bench (Watchtower / Clinic / Colony House).
      anvilWide: { col: 0, row: 5, w: 32, h: 16 },
      rackWide: { col: 1, row: 5, w: 32, h: 16 },
      benchWide: { col: 2, row: 5, w: 32, h: 16 },
    }),
  },

  /**
   * Stage C (Q-167): monster animation loops — 4 frames per archetype, one row per archetype in
   * `MONSTER_ANIM_ARCHETYPES` order (slime, blightCrawler, wispLure, hollowed, deepDweller).
   */
  monster_anim: {
    file: 'monster_anim.png',
    cols: 4,
    rows: 6,
    // Q-173: the monster loop frames grew from 16x16 to 32x32 for the detailed/scary repaint
    // (including the new Wailer row 5). Drawn bottom-centre in-world at ~2 tiles tall while the
    // collision box stays one tile, like the 32x32 foliage trees.
    cellW: 32,
    cellH: 32,
    generated: true,
    cells: Object.freeze(
      Object.fromEntries(MONSTER_ANIM_ARCHETYPES.flatMap((arch, row) =>
        Array.from({ length: MONSTER_ANIM_FRAME_COUNT }, (_, frame) => [`${arch}${frame}`, { col: frame, row }]))),
    ),
  },

  /**
   * Stage C (Q-167): the four townsfolk's 4-direction walk strips (16 columns = 4 NPCs x 4 frames,
   * 4 rows = directions in `FARMER_WALK_DIRS` order). `npcWalkFrame` is the selector.
   * Q-182: each cell is a 16x32 character (the classic 1-tile-wide, 2-tile-tall sprite) so the
   * townsfolk can carry proper proportions, shading and distinct outfits instead of 16x16 blobs.
   */
  npc_walk: {
    file: 'npc_walk.png',
    cols: 16,
    rows: 4,
    cellW: 16,
    cellH: 32,
    generated: true,
    cells: Object.freeze(npcWalkCells()),
  },

  /**
   * Stage C (Q-167): the overworld's scenery trees and stumps. A 32x32 cell grid (the canopy
   * overhangs the tile upward; `paintProp` anchors the frame bottom at the tile bottom, dx = -8,
   * dy = -16 art px), with the stump a 16x16 frame in its own grid slot. `tree0..tree2` match
   * `HollowProp.variant` 0..2.
   */
  foliage: {
    file: 'foliage.png',
    cols: 4,
    rows: 2,
    cellW: 32,
    cellH: 32,
    generated: true,
    cells: Object.freeze({
      tree0: { col: 0, row: 0 },
      tree1: { col: 1, row: 0 },
      tree2: { col: 2, row: 0 },
      stump: { col: 3, row: 0, w: 16, h: 16 },
      // Q-175: the Crash Site's uprooted Fallen Tree — a horizontal broken trunk with roots and
      // torn splinters, so it reads as fallen rather than blending into the upright firebreak.
      fallenTree: { col: 0, row: 1 },
    }),
  },

  /**
   * Stage C (Q-167): the farmer's 4-direction walk cycle. Rows are directions in `FACING` order
   * (0 up, 1 right, 2 down, 3 left); columns are the 4 walk frames in `[stepL, idle, stepR, idle]`
   * order (so the idle/passing frames are columns 1 and 3). `farmerWalkFrame` is the one selector.
   * Q-182: 16x32 cells (1 tile wide, 2 tiles tall) with the same walk-frame grid.
   */
  farmer_walk: {
    file: 'farmer_walk.png',
    cols: 4,
    rows: 4,
    cellW: 16,
    cellH: 32,
    generated: true,
    cells: Object.freeze({
      up0: { col: 0, row: 0 }, up1: { col: 1, row: 0 }, up2: { col: 2, row: 0 }, up3: { col: 3, row: 0 },
      right0: { col: 0, row: 1 }, right1: { col: 1, row: 1 }, right2: { col: 2, row: 1 }, right3: { col: 3, row: 1 },
      down0: { col: 0, row: 2 }, down1: { col: 1, row: 2 }, down2: { col: 2, row: 2 }, down3: { col: 3, row: 2 },
      left0: { col: 0, row: 3 }, left1: { col: 1, row: 3 }, left2: { col: 2, row: 3 }, left3: { col: 3, row: 3 },
    }),
  },
});

/**
 * The sheet names in declaration order — the loader's iteration order and the generator's write order.
 * @type {readonly string[]}
 */
export const SPRITE_SHEET_NAMES = Object.freeze(Object.keys(SPRITE_SHEETS));

/**
 * The pixel dimensions of one sheet, derived from its grid (never stored, so the committed PNGs and
 * this table can never disagree — `tests/verify-milestone6.mjs` and `tests/verify-stagec.mjs` pin the
 * files against these). A sheet's grid cell defaults to {@link SPRITE_FRAME}; `cellW`/`cellH` widen
 * it (the 32x32 foliage sheet).
 * @param {string} sheetName @returns {{ width: number, height: number }}
 */
export function spriteSheetSize(sheetName) {
  const sheet = SPRITE_SHEETS[sheetName];
  if (!sheet) return null;
  const cellW = sheet.cellW ?? SPRITE_FRAME;
  const cellH = sheet.cellH ?? SPRITE_FRAME;
  return { width: sheet.cols * cellW, height: sheet.rows * cellH };
}

/**
 * Resolve one cell into the frame object the renderer consumes. The frame is the cell's pixel rect on
 * its sheet — `{ sheet, sx, sy, sw, sh }`; `sw`/`sh` come from the cell's optional `w`/`h` (art px),
 * defaulting to the sheet's grid cell (`cellW`/`cellH`, default {@link SPRITE_FRAME}). Unknown sheet
 * or cell answers `null`, which is exactly the registry's "no sprite, draw the Stage A stub" signal.
 * @param {string} sheetName @param {string} cellName
 * @returns {{ sheet: string, sx: number, sy: number, sw: number, sh: number } | null}
 */
export function spriteFrame(sheetName, cellName) {
  const sheet = SPRITE_SHEETS[sheetName];
  if (!sheet) return null;
  const cell = sheet.cells[cellName];
  if (!cell) return null;
  const cellW = sheet.cellW ?? SPRITE_FRAME;
  const cellH = sheet.cellH ?? SPRITE_FRAME;
  return {
    sheet: sheetName,
    sx: cell.col * cellW,
    sy: cell.row * cellH,
    sw: cell.w ?? cellW,
    sh: cell.h ?? cellH,
  };
}


/** The FACING value the selector falls back to when handed something that is not 0..3. */
const FARMER_WALK_FALLBACK_DIR = 2; // FACING.DOWN

/**
 * Q-167: the pure farmer walk-cycle selector — `(facingDirection, moving, walkPhase)` -> the
 * `farmer_walk` frame to draw, or `null` if the layout has no such cell. The four frames are ordered
 * `[stepL, idle, stepR, idle]`: an idle farmer (or a non-finite `walkPhase`) draws the direction's
 * standing frame (column 1); a moving farmer maps the `Player.walkPhase` radians through one full
 * 2*PI step cycle across the four columns (`floor(((phase % 2PI) / 2PI) * 4)`), so a tap-move shows a
 * step immediately. Out-of-range / non-integer / non-finite facing values fall back to down, so a
 * corrupt save or a test rig can never index past the sheet. No gameplay state is read or mutated.
 * @param {number} facingDirection 0..3 (FACING: 0 up, 1 right, 2 down, 3 left)
 * @param {boolean} moving
 * @param {number} walkPhase radians (`Player.walkPhase`)
 * @returns {{ sheet: string, sx: number, sy: number, sw: number, sh: number } | null}
 */
export function farmerWalkFrame(facingDirection, moving, walkPhase) {
  const facing = Number.isInteger(facingDirection) && facingDirection >= 0 && facingDirection < FARMER_WALK_DIRS.length
    ? facingDirection
    : FARMER_WALK_FALLBACK_DIR;
  let frameIndex = 1; // idle / passing frame
  if (moving === true && typeof walkPhase === 'number' && Number.isFinite(walkPhase)) {
    const TAU = Math.PI * 2;
    const wrapped = ((walkPhase % TAU) + TAU) % TAU;
    frameIndex = Math.floor((wrapped / TAU) * FARMER_WALK_FRAME_COUNT) % FARMER_WALK_FRAME_COUNT;
  }
  return spriteFrame('farmer_walk', `${FARMER_WALK_DIRS[facing]}${frameIndex}`);
}

/**
 * Q-167: the pure townsfolk walk-cycle selector — `(npcId, facingDirection, moving, walkPhase)` ->
 * the `npc_walk` frame (same direction guard and `[stepL, idle, stepR, idle]` mapping as
 * `farmerWalkFrame`), or `null` for an unknown portrait (the painter then keeps the Stage B
 * portrait cell). No gameplay state is read or mutated.
 * @param {string} npcId one of {@link NPC_WALK_IDS}
 * @param {number} facingDirection 0..3 (FACING: 0 up, 1 right, 2 down, 3 left)
 * @param {boolean} moving
 * @param {number} walkPhase radians
 * @returns {{ sheet: string, sx: number, sy: number, sw: number, sh: number } | null}
 */
export function npcWalkFrame(npcId, facingDirection, moving, walkPhase) {
  const npcIndex = NPC_WALK_IDS.indexOf(npcId);
  if (npcIndex === -1) return null;
  const facing = Number.isInteger(facingDirection) && facingDirection >= 0 && facingDirection < FARMER_WALK_DIRS.length
    ? facingDirection
    : FARMER_WALK_FALLBACK_DIR;
  let frameIndex = 1;
  if (moving === true && typeof walkPhase === 'number' && Number.isFinite(walkPhase)) {
    const TAU = Math.PI * 2;
    const wrapped = ((walkPhase % TAU) + TAU) % TAU;
    frameIndex = Math.floor((wrapped / TAU) * NPC_WALK_FRAME_COUNT) % NPC_WALK_FRAME_COUNT;
  }
  return spriteFrame('npc_walk', `${npcId}_${FARMER_WALK_DIRS[facing]}${frameIndex}`);
}

/**
 * Q-167: the pure monster animation selector — `(archetype, timeSeconds)` -> a `monster_anim`
 * frame. Each archetype loops its 4 cells at its own fps (`MONSTER_ANIM_FPS`); an unknown or
 * missing archetype uses the slime row (matching the Stage B `monsters_items` fallback), and a
 * non-finite time reads as 0. Negative times wrap deterministically. The painter passes
 * `monster.animTime` (the shell's real-time drift) plus a per-monster offset so a pack of
 * identical monsters does not animate in lockstep.
 * @param {string|undefined} archetype
 * @param {number} timeSeconds
 * @returns {{ sheet: string, sx: number, sy: number, sw: number, sh: number } | null}
 */
export function monsterAnimFrame(archetype, timeSeconds) {
  const name = MONSTER_ANIM_ARCHETYPES.includes(archetype) ? archetype : 'slime';
  const fps = MONSTER_ANIM_FPS[name] ?? 4;
  const time = typeof timeSeconds === 'number' && Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const steps = Math.floor(time * fps);
  const frame = ((steps % MONSTER_ANIM_FRAME_COUNT) + MONSTER_ANIM_FRAME_COUNT) % MONSTER_ANIM_FRAME_COUNT;
  return spriteFrame('monster_anim', `${name}${frame}`);
}