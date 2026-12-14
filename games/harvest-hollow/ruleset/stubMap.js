/**
 * stubMap.js — the reusable browser-safe `LocationMap` builder for the shell and the debug inspector.
 *
 * Host-side module (the audit treats `src/games/` as host-side): it mirrors the inline map stubs the headless suites
 * use — `tests/verify-gamelocation.mjs` L45-66 and `tests/verify-mineshaft.mjs` L69-95 — merged into one
 * shape, so a location built here reads tiles the same way it reads them under test:
 *
 *   - tiles are sparse, keyed `Layer|x_y`; anything not written reads back as `null` / `false` / `-1`,
 *     exactly what the ported defaults answer (`GameLocation.hasTileAt` -> `false`, L14737;
 *     `getTileIndexAt` -> `-1`, L14786),
 *   - `hasTileAt` / `getTileIndexAt` honour the optional `tilesheetId` narrowing the mine's tile reads
 *     pass (`MineShaft.cs` L71: every mine tile query names the `mine` sheet),
 *   - `setTile` stores and returns the tile, the way `Map.RequireLayer(...).Tiles[x, y] = ...` would.
 *
 * No DOM, no canvas: this file runs in Node too, which is what lets `tests/verify-game-session.mjs`
 * exercise the same map the debug inspector hands to `GENERATE_MINE_LEVEL`.
 */

// Layer names, the source tile size and the mine tilesheet id come from `constants.js`, not the
// location or simulation modules: the audit's Rule 5 flags a GameLocation.js import that does not
// extend it, and `constants.js` documents that host-side modules (`src/games/`) take shared
// constants from there.
import { MINE_TILE_SHEET_ID, LAYER, SOURCE_TILE_SIZE } from '../../../js/constants.js';

/**
 * Builds a sparse stub map.
 * @param {Object} [options]
 * @param {number} [options.width] layer width in tiles
 * @param {number} [options.height] layer height in tiles
 * @param {number} [options.tileSize] source tile size in pixels; defaults to `SOURCE_TILE_SIZE`
 *   (64), so stub locations collide and measure at source scale like the shell's own maps. The
 *   early mine suites pass 16 explicitly to keep their art-scale numbers.
 * @returns {import('../../../js/locations/GameLocation.js').LocationMap}
 */
export function createStubMap({ width = 20, height = 20, tileSize = SOURCE_TILE_SIZE } = {}) {
  /** @type {Map<string, object>} */
  const tiles = new Map();
  const key = (layer, x, y) => `${layer}|${x}_${y}`;
  return {
    layerWidth: width,
    layerHeight: height,
    tileSize,
    tiles,
    /**
     * `map.RequireLayer(layer).Tiles[x, y]` read (GameLocation.cs L2754 shape): `null` for an empty cell.
     * @param {string} layer @param {number} x @param {number} y
     */
    getTile(layer, x, y) {
      return tiles.get(key(layer, x, y)) ?? null;
    },
    /**
     * `hasTileAt(int x, int y, string layer, string tilesheetId = null)` (GameLocation.cs L14735-14738):
     * a tile exists at the cell, and when a sheet is named it must be that sheet (L14734: null = any).
     * @param {number} x @param {number} y @param {string} layer @param {string|null} [tilesheetId]
     * @returns {boolean}
     */
    hasTileAt(x, y, layer, tilesheetId = null) {
      const tile = tiles.get(key(layer, x, y));
      if (!tile) return false;
      return tilesheetId == null || tile.tilesheetId === tilesheetId;
    },
    /**
     * `getTileIndexAt(int x, int y, string layer, string tilesheetId = null)` (GameLocation.cs
     * L14784-14787): the tile's sprite index; `-1` when there is no tile, and `-1` when the tile sits on
     * a different sheet than the one named (L14761).
     * @param {number} x @param {number} y @param {string} layer @param {string|null} [tilesheetId]
     * @returns {number}
     */
    getTileIndexAt(x, y, layer, tilesheetId = null) {
      const tile = tiles.get(key(layer, x, y));
      if (!tile) return -1;
      if (tilesheetId != null && tile.tilesheetId !== tilesheetId) return -1;
      return tile.index ?? -1;
    },
    /**
     * `map.RequireLayer(layer).Tiles[x, y] = tile` write.
     * @param {string} layer @param {number} x @param {number} y @param {object} tile
     */
    setTile(layer, x, y, tile) {
      tiles.set(key(layer, x, y), tile);
      return tile;
    },
    /**
     * Convenience the quirk suites use: a Back tile flagged impassable, as the shipped maps do
     * (`Passable` on the Back layer makes a tile impassable — GameLocation.cs L2899-2912).
     * @param {number} x @param {number} y
     */
    block(x, y) {
      return this.setTile(LAYER.BACK, x, y, { properties: { Passable: 'true' }, indexProperties: {} });
    },
  };
}

/**
 * A tile on the mine sheet — the sheet every mine tile query names (`MineShaft.cs` L71). The shape the
 * ported tile readers expect: `properties`, `indexProperties`, `tilesheetId`, `index`.
 * @param {number} index sprite index on the `mine` sheet
 * @param {Object} [properties] tile properties (e.g. `{ Type: 'Stone' }`, MineShaft.cs L2636-2640)
 */
export function createMineTile(index, properties = {}) {
  return {
    properties,
    indexProperties: {},
    tilesheetId: MINE_TILE_SHEET_ID,
    index,
  };
}

/**
 * The "clear stone ground" shape the ladder tests paint: a Back tile typed `Stone` on the mine sheet,
 * with no Front and no Buildings tile on top — what `isTileOnClearAndSolidGround` (MineShaft.cs
 * L2665-2672) and `isTileClearForMineObjects` (L2618-2654) accept.
 * @param {ReturnType<typeof createStubMap>} map @param {number} x @param {number} y
 */
export function paintStoneGround(map, x, y) {
  return map.setTile(LAYER.BACK, x, y, createMineTile(0, { Type: 'Stone' })); // MineShaft.cs L2636-2640
}