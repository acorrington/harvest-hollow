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
    rows: 4,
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
   * Stage C (Q-167): the overworld's scenery trees and stumps. A 32x32 cell grid (the canopy
   * overhangs the tile upward; `paintProp` anchors the frame bottom at the tile bottom, dx = -8,
   * dy = -16 art px), with the stump a 16x16 frame in its own grid slot. `tree0..tree2` match
   * `HollowProp.variant` 0..2.
   */
  foliage: {
    file: 'foliage.png',
    cols: 4,
    rows: 1,
    cellW: 32,
    cellH: 32,
    generated: true,
    cells: Object.freeze({
      tree0: { col: 0, row: 0 },
      tree1: { col: 1, row: 0 },
      tree2: { col: 2, row: 0 },
      stump: { col: 3, row: 0, w: 16, h: 16 },
    }),
  },

  /**
   * Stage C (Q-167): the farmer's 4-direction walk cycle. Rows are directions in `FACING` order
   * (0 up, 1 right, 2 down, 3 left); columns are the 4 walk frames in `[stepL, idle, stepR, idle]`
   * order (so the idle/passing frames are columns 1 and 3). `farmerWalkFrame` is the one selector.
   */
  farmer_walk: {
    file: 'farmer_walk.png',
    cols: 4,
    rows: 4,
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

/** The farmer_walk row names in `FACING` order (0 up, 1 right, 2 down, 3 left — Character.js). */
export const FARMER_WALK_DIRS = Object.freeze(['up', 'right', 'down', 'left']);

/** The number of walk frames per direction in `farmer_walk.png` (`[stepL, idle, stepR, idle]`). */
export const FARMER_WALK_FRAME_COUNT = 4;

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