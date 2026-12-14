/**
 * constants.js — a neutral home for ported constants.
 *
 * The porting skill's Rule 5 reserves imports of `GameLocation.js` for true `extends GameLocation`
 * subclasses, but a few constants belong to the ported surface and are needed by modules that must
 * not depend on the location module (`Crop`, `HoeDirt`). This file imports nothing and may be
 * imported by anyone, so it can never participate in a cycle.
 *
 * The mine tilesheet constants (`MINE_TILE_SHEET_ID`, `MINE_TILES`) live here for the same reason:
 * the demo shell (renderer, theme registry, debug grid, layout templates) needs them, and importing
 * them from `MineShaft.js` would make a shell module depend on a simulation module — the one
 * boundary the demo-shell skill forbids.
 *
 * @module constants
 */

/**
 * The source's tile edge in pixels: `GameLocation.cs` divides by a literal 64 everywhere.
 *
 * `GameLocation.js` re-exports this, so `import { SOURCE_TILE_SIZE } from '../locations/GameLocation.js'`
 * keeps working for existing consumers; new non-location modules should import it from here instead.
 */
export const SOURCE_TILE_SIZE = 64;

/**
 * Layer names as xTile spells them. The source requires `Back` and `Buildings` on every map
 * (`GameLocation.cs` L2727-2728); the port also names `Front`, which the tile-index queries read.
 *
 * `GameLocation.js` re-exports this, so `import { LAYER } from '../locations/GameLocation.js'`
 * keeps working for existing consumers; host-side modules (`src/games/`) and anything else that
 * must not depend on the location module (porting Rule 5) should import it from here instead.
 */
export const LAYER = Object.freeze({
  BACK: 'Back',
  BUILDINGS: 'Buildings',
  FRONT: 'Front',
});

/**
 * `StardewValley.Season` (L?), as the lowercase strings the game uses in `Data/Crops`, map properties
 * and the save file. `GetSeason()` answers with one of these, and a crop's `seasons` list is matched
 * against it by name, so the spelling is load-bearing.
 *
 * Lives here rather than in `GameLocation.js` so the terrain features (`Tree`, `Grass`) can read it
 * without importing the location module (porting Rule 5); `GameLocation.js` re-exports it, so
 * `import { SEASON } from '../locations/GameLocation.js'` keeps working for existing consumers.
 */
export const SEASON = Object.freeze({
  SPRING: 'spring',
  SUMMER: 'summer',
  FALL: 'fall',
  WINTER: 'winter',
});

/**
 * Key for the tile-keyed dictionaries. The source keys `objects` and `terrainFeatures` by
 * `Vector2` tile position (`NetVector2Dictionary`, GameLocation.cs L296); the saved form of that
 * key is `"x_y"`, which is what this returns.
 * @param {number} tx @param {number} ty
 */
export function tileKey(tx, ty) {
  return `${tx | 0}_${ty | 0}`;
}

/** @returns {number} `Microsoft.Xna.Framework.Rectangle.Right` */
export function rightOf(rect) {
  return rect.x + rect.width;
}

/** @returns {number} `Microsoft.Xna.Framework.Rectangle.Bottom` */
export function bottomOf(rect) {
  return rect.y + rect.height;
}

/**
 * `Microsoft.Xna.Framework.Rectangle.Intersects`, which is `<=` on one pair of edges and `<` on the
 * other: two boxes that only touch along an edge do NOT intersect, but `Contains` accepts a point that
 * sits on the inclusive edge. The source relies on both (GameLocation.cs L2661, L2681).
 * @param {Object} a @param {Object} b
 */
export function rectIntersects(a, b) {
  return a.x < rightOf(b) && rightOf(a) > b.x && a.y < bottomOf(b) && bottomOf(a) > b.y;
}

// ---------------------------------------------------------------------------
// Mine tilesheet indices
// ---------------------------------------------------------------------------

/**
 * The tilesheet every mine tile index refers to: `MineTileSheetId` (`MineShaft.cs` L71, the
 * `"mine"` string every `getTileIndexAt`/`setMapTile` call in the shaft passes). The shell's
 * renderer, theme registry, debug grid and layout templates all need it too, so it lives here
 * rather than in a simulation module the shell would have to import.
 */
export const MINE_TILE_SHEET_ID = 'mine'; // MineShaft.cs L71

/**
 * The tile indices the mine simulation branches on. Every value is a `MineShaft.cs` tile
 * constant, cited exactly:
 *
 * - `LADDER_UP_EXIT` = 115 — the ladder the farmer climbs UP to leave the level: `findLadder`
 *   scans for it (`MineShaft.cs` L848) and interacting with it opens the `ExitMine` dialogue
 *   (`MineShaft.cs` L3088-3096).
 * - `ELEVATOR_UP` = 112 — the elevator platform: `findLadder` scans for it (`MineShaft.cs`
 *   L859) and interacting with it opens the `MineElevatorMenu` (`MineShaft.cs` L3081-3086).
 * - `LADDER_DOWN` = 173 — the ladder DOWN to the next level: written by `doCreateLadderAt`
 *   (`MineShaft.cs` L1995) and `doCreateLadderDown` (`MineShaft.cs` L3644); interacting with it
 *   calls `Game1.enterMine(mineLevel + 1)` (`MineShaft.cs` L3098-3101).
 * - `SHAFT` = 174 — the shaft tile written by `doCreateLadderDown` (`MineShaft.cs` L3639);
 *   interacting with it offers the shaft jump (`MineShaft.cs` L3102-3110).
 * - `COAL_CART` = 194 — the closed coal cart (`checkForMapAlterations` `MineShaft.cs` L825,
 *   `checkAction` `MineShaft.cs` L3112-3118).
 * - `COAL_CART_OPEN` = 195 — the opened cart, `TileIndex++` from 194 (`MineShaft.cs` L827, L3115).
 * - `ELEVATOR_LIT` = 48 — the lit elevator variant written by `setElevatorLit`
 *   (`MineShaft.cs` L540).
 * - `ELEVATOR_LIGHT_SPOT` = 80 — the floor tile `prepareElevator` finds the elevator spot on
 *   (`MineShaft.cs` L3007).
 *
 * The demo shell renders and warps by these numbers; the sim compares tile indexes against
 * them. Frozen so a test can never mutate the table by accident.
 * @see {@link MineShaft}
 */
export const MINE_TILES = Object.freeze({
  LADDER_UP_EXIT: 115, // findLadder L848, ExitMine dialogue L3088
  ELEVATOR_UP: 112, // findLadder L859, MineElevatorMenu L3081
  LADDER_DOWN: 173, // doCreateLadderAt L1995, doCreateLadderDown L3644, enterMine L3098
  SHAFT: 174, // doCreateLadderDown L3639, shaft jump L3102
  COAL_CART: 194, // checkForMapAlterations L825, checkAction L3112
  COAL_CART_OPEN: 195, // checkForMapAlterations L827, checkAction L3115
  ELEVATOR_LIT: 48, // setElevatorLit L540
  ELEVATOR_LIGHT_SPOT: 80, // prepareElevator L3007
});