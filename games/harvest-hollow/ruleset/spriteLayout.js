/**
 * spriteLayout.js — Milestone 6's Stage B sprite-sheet layout: the ONE table that names every sheet,
 * every 16x16 cell on it, and where each cell sits. Pure data, Node-importable (the same discipline as
 * `themeRegistry.js`), and the single source of truth BOTH consumers read:
 *
 *   - `scripts/generate-stageb-assets.mjs` walks this table to paint each cell into the right rect of
 *     each committed PNG (`games/harvest-hollow/assets/`), so the generator can never drift from the
 *     layout the game reads.
 *   - `themeRegistry.js` resolves its `sprite:` fields through {@link spriteFrame}, so a descriptor's
 *     frame coordinates are derived here — never hand-copied numbers.
 *
 * The base grid is 16x16 (`SPRITE_FRAME`, matching `main.js`'s `ART_TILE`); sheets are `cols` x `rows`
 * of those cells, row-major: cell (col, row) sits at pixel `sx = col * 16`, `sy = row * 16`. The four
 * sheets the spec names, and nothing else: `terrain.png`, `props_buildings.png`, `characters_npcs.png`,
 * `monsters_items.png`.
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
 * The four sheets. `cells` maps a cell name to its column/row; {@link spriteFrame} turns that into the
 * `{ sheet, sx, sy, sw, sh }` frame the renderer consumes. Sheet pixel dimensions are derived, never
 * stored: `width = cols * SPRITE_FRAME`, `height = rows * SPRITE_FRAME` (the tests pin the committed
 * PNGs against exactly those numbers).
 * @type {Readonly<Record<string, { file: string, cols: number, rows: number, cells: Readonly<Record<string, { col: number, row: number }>> }>>}
 */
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
    rows: 2,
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
    cells: Object.freeze({
      // Row 0 — the monster silhouettes, keyed by `paintMonsterArt`'s archetype switch.
      slime: { col: 0, row: 0 },
      blightCrawler: { col: 1, row: 0 },
      wispLure: { col: 2, row: 0 },
      hollowed: { col: 3, row: 0 },
      deepDweller: { col: 4, row: 0 },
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
});

/**
 * The sheet names in declaration order — the loader's iteration order and the generator's write order.
 * @type {readonly string[]}
 */
export const SPRITE_SHEET_NAMES = Object.freeze(Object.keys(SPRITE_SHEETS));

/**
 * The pixel dimensions of one sheet, derived from its grid (never stored, so the committed PNGs and
 * this table can never disagree — `tests/verify-milestone6.mjs` pins the files against these).
 * @param {string} sheetName @returns {{ width: number, height: number }}
 */
export function spriteSheetSize(sheetName) {
  const sheet = SPRITE_SHEETS[sheetName];
  if (!sheet) return null;
  return { width: sheet.cols * SPRITE_FRAME, height: sheet.rows * SPRITE_FRAME };
}

/**
 * Resolve one cell into the frame object the renderer consumes. The frame is the cell's pixel rect on
 * its sheet — `{ sheet, sx, sy, sw, sh }` with `sw`/`sh` = {@link SPRITE_FRAME}. Unknown sheet or cell
 * answers `null`, which is exactly the registry's "no sprite, draw the Stage A stub" signal.
 * @param {string} sheetName @param {string} cellName
 * @returns {{ sheet: string, sx: number, sy: number, sw: number, sh: number } | null}
 */
export function spriteFrame(sheetName, cellName) {
  const sheet = SPRITE_SHEETS[sheetName];
  if (!sheet) return null;
  const cell = sheet.cells[cellName];
  if (!cell) return null;
  return {
    sheet: sheetName,
    sx: cell.col * SPRITE_FRAME,
    sy: cell.row * SPRITE_FRAME,
    sw: SPRITE_FRAME,
    sh: SPRITE_FRAME,
  };
}