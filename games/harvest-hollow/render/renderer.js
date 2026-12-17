/**
 * renderer.js — the pure Canvas 2D procedural renderer for the shell (demo-shell skill, rendering
 * standard 1): every newly ported mechanic draws with geometric primitives, color-coded tiles and small
 * badges routed through a single {@link drawEntity} helper, so sprite sheets can replace the primitives
 * in one file later. Host-side module (the audit treats `src/games/` as host-side); no DOM access
 * here — the debug panel owns the canvas element, this module owns the pixels.
 */

import { MINE_TILE_SHEET_ID, LAYER } from '../../../js/constants.js';

/**
 * Draws one entity descriptor (a theme registry entry) into a rect, by shape. The single funnel the
 * skill requires: a sprite pass rewrites this function only — Milestone 6 Stage B added the optional
 * `atlases` branch, and nothing else about the call surface changed.
 *
 * The sprite branch is opt-in twice over: the descriptor must carry a `sprite:` frame AND the
 * caller must pass the loaded bundle. With `atlases` null (every headless test, and the browser
 * before the sheets settle) every descriptor draws its Stage A procedural shape — the draw-count
 * floors the template tests pin stay green. A frame whose sheet failed to load (`atlases[sheet]`
 * is null) also falls through to the procedural switch: per-sheet degradation, never a blank tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ label?: string, fill: string, stroke?: string, shape?: string, sprite?: object }} descriptor
 * @param {{ x: number, y: number, width: number, height: number }} rect
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the loaded sprite bundle
 */
export function drawEntity(ctx, descriptor, rect, atlases = null) {
  const { x, y, width: w, height: h } = rect;

  // Stage B: the painted frame wins when the bundle has its sheet. Nearest-neighbour either way
  // (the engine runs `imageSmoothing: false`, and the flag is restored here for direct callers).
  const sprite = descriptor?.sprite;
  if (sprite && atlases) {
    const image = atlases[sprite.sheet];
    if (image) {
      const smoothing = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, sprite.sx, sprite.sy, sprite.sw, sprite.sh, x, y, w, h);
      ctx.imageSmoothingEnabled = smoothing;
      return;
    }
  }

  const stroke = descriptor.stroke ?? '#000000';
  ctx.lineWidth = 1;

  switch (descriptor.shape) {
    case 'rock': {
      // A chunky polygon: the boulder badge (Mine.cs L15, item "78").
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y + h * 0.08);
      ctx.lineTo(x + w * 0.92, y + h * 0.42);
      ctx.lineTo(x + w * 0.78, y + h * 0.92);
      ctx.lineTo(x + w * 0.22, y + h * 0.92);
      ctx.lineTo(x + w * 0.08, y + h * 0.42);
      ctx.closePath();
      ctx.fillStyle = descriptor.fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.stroke();
      return;
    }
    case 'ladder': {
      // Two rails and three rungs — the ladder-down / elevator / placed-ladder badges.
      ctx.fillStyle = descriptor.fill;
      ctx.fillRect(x + w * 0.22, y + h * 0.06, w * 0.12, h * 0.88);
      ctx.fillRect(x + w * 0.66, y + h * 0.06, w * 0.12, h * 0.88);
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x + w * 0.22, y + h * 0.06, w * 0.12, h * 0.88);
      ctx.strokeRect(x + w * 0.66, y + h * 0.06, w * 0.12, h * 0.88);
      for (let i = 0; i < 3; i++) {
        const ry = y + h * (0.2 + i * 0.28);
        ctx.fillRect(x + w * 0.22, ry, w * 0.56, h * 0.09);
      }
      return;
    }
    case 'pit': {
      // The shaft tile (MineShaft.cs L3639): a dark hole with a rim.
      ctx.fillStyle = descriptor.fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      return;
    }
    case 'cart': {
      // The coal cart (L825): a box on two wheels, stroke marks the open state (L827).
      ctx.fillStyle = descriptor.fill;
      ctx.fillRect(x + w * 0.12, y + h * 0.2, w * 0.76, h * 0.5);
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x + w * 0.12, y + h * 0.2, w * 0.76, h * 0.5);
      ctx.beginPath();
      ctx.arc(x + w * 0.3, y + h * 0.82, w * 0.1, 0, Math.PI * 2);
      ctx.arc(x + w * 0.7, y + h * 0.82, w * 0.1, 0, Math.PI * 2);
      ctx.fillStyle = stroke;
      ctx.fill();
      return;
    }
    case 'glow': {
      // The lit-elevator tile (L540): bright fill, bright rim.
      ctx.fillStyle = descriptor.fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      return;
    }
    default: {
      // 'box' and anything unknown: the plain tile badge.
      ctx.fillStyle = descriptor.fill;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = stroke;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  }
}

/**
 * Draws a {@link MineShaft} level as a mini-grid: Back floor first, then Buildings, then Front — the
 * same layer order the source composites — plus the level's `Object`s as badges and markers for
 * `tileBeneathLadder` / `ElevatorLightSpot`. Reads only ported state (`getTileIndexAt`, `objects`,
 * `tileBeneathLadder`); never mutates.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} shaft a `MineShaft` with a map attached
 * @param {object} theme a theme registry (`describeTile` / `describeObject` / `fallbackTile`)
 * @param {Object} [options]
 * @param {number} [options.cell] pixel size of one tile (default 10)
 * @param {{ x: number, y: number }|null} [options.hover] the tile under the cursor, for the highlight
 */
export function drawMineGrid(ctx, shaft, theme, options = {}) {
  const cell = options.cell ?? 10;
  const hover = options.hover ?? null;
  const map = shaft.map;
  if (!map) return;

  const width = map.layerWidth;
  const height = map.layerHeight;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rect = { x: x * cell, y: y * cell, width: cell, height: cell };

      // Back layer: the floor. A missing Back tile still draws as rock floor — the generated level's
      // surface reads as floor everywhere, and the stub only paints what the mechanics need.
      const backIndex = shaft.getTileIndexAt(x, y, LAYER.BACK, MINE_TILE_SHEET_ID);
      const floor = (backIndex >= 0 && theme.describeTile(backIndex)) || theme.fallbackTile;
      drawEntity(ctx, floor, rect);

      // Buildings layer: ladders, carts, elevator — the interactive tiles.
      const buildIndex = shaft.getTileIndexAt(x, y, LAYER.BUILDINGS, MINE_TILE_SHEET_ID);
      if (buildIndex >= 0) {
        const descriptor = theme.describeTile(buildIndex);
        if (descriptor) drawEntity(ctx, descriptor, rect);
      }

      // Front layer: over everything (the cart's tile-above neighbour, L828, lives here).
      const frontIndex = shaft.getTileIndexAt(x, y, LAYER.FRONT, MINE_TILE_SHEET_ID);
      if (frontIndex >= 0) {
        const descriptor = theme.describeTile(frontIndex);
        if (descriptor) drawEntity(ctx, descriptor, rect);
      }
    }
  }

  // The level's objects (the mine entrance's boulder, any placed object) as badges.
  for (const object of shaft.objects.values()) {
    const tile = object.tileLocation;
    if (!tile) continue;
    const tx = tile.x | 0;
    const ty = tile.y | 0;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
    drawEntity(ctx, theme.describeObject(object), {
      x: tx * cell,
      y: ty * cell,
      width: cell,
      height: cell,
    });
  }

  // Marker: the tile a ladder-down stands on (`tileBeneathLadder`, MineShaft.cs L231-241), once set.
  const beneath = shaft.tileBeneathLadder;
  if (beneath && (beneath.x !== 0 || beneath.y !== 0)) {
    ctx.strokeStyle = '#f0e6d6';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(beneath.x * cell + 1, beneath.y * cell + 1, cell - 2, cell - 2);
  }

  // Marker: the lit-elevator spot (`ElevatorLightSpot`, L255-265), once a real spot is set.
  const spot = shaft.ElevatorLightSpot;
  if (spot && spot.x !== -1 && spot.y !== -1) {
    ctx.strokeStyle = '#d8b544';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(spot.x * cell + 1, spot.y * cell + 1, cell - 2, cell - 2);
  }

  // Hover highlight — what the next click would target.
  if (hover && hover.x >= 0 && hover.y >= 0 && hover.x < width && hover.y < height) {
    ctx.strokeStyle = 'rgba(240,230,214,0.85)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(hover.x * cell + 0.5, hover.y * cell + 0.5, cell - 1, cell - 1);
  }
}

// ---------------------------------------------------------------------------
// The mine draw passes — the live mine location at source scale, parameterized by viewport
// ---------------------------------------------------------------------------

/**
 * The tile range a viewport covers, one tile of margin on each side — the shape of the source's
 * `Math.Max(0, viewport.X / 64 - 1) .. Math.Min(LayerWidth - 1, ...)` loops (GameLocation.cs
 * L15813-15815). The viewport arrives as an argument rather than location state: the sim stays
 * headless (porting Rule 6 — "state, never pixels"), so the window flows through the draw call.
 * @param {object} map the location's map (`layerWidth` / `layerHeight` are read)
 * @param {{ x: number, y: number, width: number, height: number }} viewport world-pixel window
 * @param {number} size pixel size of one tile
 * @returns {{ x0: number, y0: number, x1: number, y1: number }} inclusive tile bounds
 */
function tileBounds(map, viewport, size) {
  return {
    x0: Math.max(0, Math.floor(viewport.x / size) - 1),
    y0: Math.max(0, Math.floor(viewport.y / size) - 1),
    x1: Math.min(map.layerWidth - 1, Math.floor((viewport.x + viewport.width) / size) + 1),
    y1: Math.min(map.layerHeight - 1, Math.floor((viewport.y + viewport.height) / size) + 1),
  };
}

/**
 * The whole visible slice of a mine location, in SIM pixels (`loc.tileSize`, 64 px/tile), every cell
 * routed through {@link drawEntity} like every other mechanic. Where {@link drawMineGrid} paints a
 * level at 10 px cells for the debug inspector, this paints the live location for the world buffer:
 * the ground pass of the shell's `SceneRenderer` for a location with no terrain cache.
 *
 * Culling follows the source's viewport loops (the `Game1.viewport`-shaped `Math.Max(0, viewport.X /
 * 64 - 1) ..` ranges, L15813-15815) through {@link tileBounds}, with the viewport as an argument.
 * The wall-vs-floor test mirrors the stub map's shape: a `block()` tile (stubMap.js L89-91) carries
 * no tilesheet and no index, so the sheet-narrowed `getTileIndexAt` answers -1 for it — the
 * unsheet-narrowed `hasTileAt` is what separates wall from void, and the wall's look comes from the
 * theme registry's `wallTile` entry.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} loc a `GameLocation` with a stub map attached (Mine / MineShaft)
 * @param {object} theme a theme registry (`describeTile` / `fallbackTile` / `wallTile`)
 * @param {{ x: number, y: number, width: number, height: number }} viewport world-pixel window
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle —
 *   threaded to every {@link drawEntity} call; null keeps the whole walk procedural (the tests)
 */
export function drawMineTiles(ctx, loc, theme, viewport, atlases = null) {
  const map = loc.map;
  if (!map) return;
  const cell = loc.tileSize;
  const b = tileBounds(map, viewport, cell);

  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const rect = { x: x * cell, y: y * cell, width: cell, height: cell };

      // Back layer: floor when the cell carries a mine-sheet sprite, the theme's `wallTile` when it
      // carries a sheet-less `block()` tile, void when it carries nothing at all.
      const backIndex = map.getTileIndexAt(x, y, LAYER.BACK, MINE_TILE_SHEET_ID);
      if (backIndex >= 0) {
        drawEntity(ctx, theme.describeTile(backIndex) ?? theme.fallbackTile, rect, atlases);
      } else if (map.hasTileAt(x, y, LAYER.BACK)) {
        drawEntity(ctx, theme.wallTile, rect, atlases);
      } else {
        continue; // void: nothing painted, not even floor
      }

      // Buildings layer: the interactive tiles (ladder up/down, elevator) — the same
      // sheet-narrowed read and skip-on-unknown as {@link drawMineGrid}.
      const buildIndex = map.getTileIndexAt(x, y, LAYER.BUILDINGS, MINE_TILE_SHEET_ID);
      if (buildIndex >= 0) {
        const descriptor = theme.describeTile(buildIndex);
        if (descriptor) drawEntity(ctx, descriptor, rect, atlases);
      }

      // Front layer: over everything (drawMineGrid's layer order, the source's cart-above
      // neighbour, L828).
      const frontIndex = map.getTileIndexAt(x, y, LAYER.FRONT, MINE_TILE_SHEET_ID);
      if (frontIndex >= 0) {
        const descriptor = theme.describeTile(frontIndex);
        if (descriptor) drawEntity(ctx, descriptor, rect, atlases);
      }
    }
  }
}

/**
 * The location's `Object`s as badges, culled to the same viewport slice as {@link drawMineTiles}: the
 * stone badges (itemIds 343/450/751/290/764 fall through to the theme's magenta fallback, the
 * drawMineGrid precedent) and the entrance boulder (item "78", 'Boulder' rock, Mine.cs L15). A bare
 * `Object` carries no `draw` method, so without this pass the base queue would skip them silently —
 * the shell's `SceneRenderer` routes its own object pass through the host's painters instead, and
 * this stays the direct, exactly-pinned surface the tests drive.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} loc a `GameLocation` with a stub map attached
 * @param {object} theme a theme registry (`describeObject`)
 * @param {{ x: number, y: number, width: number, height: number }} viewport world-pixel window
 */
export function drawMineObjects(ctx, loc, theme, viewport) {
  const map = loc.map;
  if (!map) return; // no map, no visible tiles, no badges
  const cell = loc.tileSize;
  const b = tileBounds(map, viewport, cell);
  for (const object of loc.objects.values()) {
    const tile = object.tileLocation;
    if (!tile) continue;
    const tx = tile.x | 0;
    const ty = tile.y | 0;
    if (tx < b.x0 || tx > b.x1 || ty < b.y0 || ty > b.y1) continue;
    drawEntity(ctx, theme.describeObject(object), {
      x: tx * cell,
      y: ty * cell,
      width: cell,
      height: cell,
    });
  }
}