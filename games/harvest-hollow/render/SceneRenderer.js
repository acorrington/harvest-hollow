/**
 * SceneRenderer.js — the one host-side Canvas 2D renderer for every location in the demo shell.
 *
 * Host-side module (the audit treats `src/games/` as host-side): the ported simulation classes are
 * now pure
 * state and queries (porting Rule 6 — "state, never pixels"), so the whole back-to-front scene order
 * lives here instead of in the locations. The passes, in paint order:
 *
 *   1. ground    — the farm slice-blits its cached ART-resolution terrain canvas (the old
 *                  `FarmWorld.drawBackground`, nearest-neighbour at `pixelZoom`); a location without
 *                  a terrain cache (the mine) delegates to `drawMineTiles`, which walks Back /
 *                  Buildings / Front through the theme registry.
 *   2. features  — `HoeDirt` soil at ground depth and its crop at actor depth (the source draws one
 *                  `HoeDirt` at two depths — HoeDirt.cs L1015 soil, L1023 crop), with the watered
 *                  phase-0 seedling tint (HoeDirt.cs L1028).
 *   3. objects   — `FarmProp`s via the host's `paintProp`, breakable stones / boulders via
 *                  `paintStoneObject`, the chest and shipping bin via their own fields, resource
 *                  clumps via `paintResourceClump`, and anything else as its theme badge.
 *   4. actors    — `characters` depth-sorted by `feetPoint().y`; the farmer's art comes from
 *                  `options.paintPlayerArt`, and `options.debugBoxes` overlays the collision box.
 *
 * The viewport translate is applied once here, unrounded, in save/restore — the canvas stand-in for
 * the source's `SpriteBatch(viewport)` (the camera lerps, so snapping would step the scene 1px at a
 * time while scrolling). Everything queued is depth-sorted at flush, the canvas version of
 * `SpriteBatch`'s `layerDepth` order, so a crop passes behind the farmer and the farmer behind a tree.
 *
 * Culling mirrors the source's viewport tests: an entity is kept when its render bounds — falling
 * back to the collision box — intersect the viewport grown by two tiles (GameLocation.cs
 * L16051, L16064, L16138), and box-less entities are kept, because a large feature rooted outside
 * the view can still lean into it.
 */

import { drawEntity, drawMineTiles } from './renderer.js';
import { SOURCE_TILE_SIZE } from '../../../js/constants.js';
import { DIRT_STATE } from '../../../js/terrain/HoeDirt.js';
import { CROP_LIGHT_SPECS } from '../../../js/crops/cropLights.js';
import { isDuskbell } from '../../../js/crops/duskGamble.js';

/** Tiles of slack kept around the viewport when deciding whether an entity is visible. */
const CULL_MARGIN_TILES = 2;

/**
 * The soil depth: strictly below every crop (`tile.y * size + size / 2`), object (`ty * size + size`)
 * and actor (`feetPoint().y` ≥ 0), so soil always paints first in the sorted flush — the canvas form
 * of the source's `1E-08` constant (HoeDirt.cs L1015, soil "in front of the tile layer, behind every
 * actor"). Soil tiles never overlap one another, so one constant below the whole tile band is enough.
 */
const SOIL_DEPTH = -1;

/**
 * Inline clamp — the engine modules must not import `main.js`'s `clamp`, and this is the only
 * bound the renderer needs (the terrain slice against the cache's own width/height).
 * @param {number} value @param {number} min @param {number} max @returns {number}
 */
function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * Inline copy of the collision code's `rectIntersects` (GameLocation.js L167-169, the port of
 * `Microsoft.Xna.Framework.Rectangle.Intersects`): strict `<` on every edge, so boxes that only
 * touch along an edge do NOT intersect. Same self-contained-copy pattern as `clamp` above —
 * porting Rule 5 keeps this host module off the `GameLocation.js` import graph (only true subclasses
 * may import it), and the collision code's own copy stays the pinned, single source of truth
 * (verify-gamelocation.mjs pins the edge rule); this one only feeds viewport culling.
 * @param {{ x: number, y: number, width: number, height: number }} a
 * @param {{ x: number, y: number, width: number, height: number }} b
 * @returns {boolean}
 */
function rectIntersects(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * The tile range the viewport covers, one tile of margin on each side — the shape of the source's
 * `Math.Max(0, viewport.X / 64 - 1) .. Math.Min(LayerWidth, ...)` loops (GameLocation.cs
 * L15813-15815, L16090). The viewport arrives as an argument rather than location state: the sim
 * stays headless (porting Rule 6), so the window flows through the render call.
 * @param {object} location a `GameLocation` (only `tileSize` and `map` are read)
 * @param {{ x: number, y: number, width: number, height: number }} viewport world-pixel window
 * @param {number} [margin=1] extra tiles around the viewport
 * @returns {{ x0: number, y0: number, x1: number, y1: number }} inclusive tile bounds
 */
export function visibleTileBounds(location, viewport, margin = 1) {
  const size = location.tileSize ?? SOURCE_TILE_SIZE;
  const columns = location.map?.layerWidth ?? 0;
  const rows = location.map?.layerHeight ?? 0;
  return {
    x0: Math.max(0, Math.floor(viewport.x / size) - margin),
    y0: Math.max(0, Math.floor(viewport.y / size) - margin),
    x1: Math.min(columns - 1, Math.floor((viewport.x + viewport.width) / size) + margin),
    y1: Math.min(rows - 1, Math.floor((viewport.y + viewport.height) / size) + margin),
  };
}

/**
 * True when a sim-pixel rect intersects the viewport grown by `tiles` tiles of margin on every side —
 * the canvas form of `getRenderBounds().Intersects(Game1.viewport)` with the two-tile inflation the
 * source applies at GameLocation.cs L16050. Runs the module-private `rectIntersects` copy above:
 * boxes that only touch along an edge do not intersect, exactly as the collision code's test does.
 * @param {{ x: number, y: number, width: number, height: number }} rect
 * @param {{ x: number, y: number, width: number, height: number }} viewport
 * @param {number} [tiles=CULL_MARGIN_TILES] margin in tiles
 * @returns {boolean}
 */
export function rectIntersectsViewport(rect, viewport, tiles = CULL_MARGIN_TILES) {
  const m = tiles * SOURCE_TILE_SIZE;
  return rectIntersects(rect, {
    x: viewport.x - m,
    y: viewport.y - m,
    width: viewport.width + m * 2,
    height: viewport.height + m * 2,
  });
}

/**
 * The canvas equivalent of `layerDepth`: whatever is furthest down the screen is nearest the camera.
 * `sortDepth` wins when an entity says otherwise (a tree's canopy sorts from its trunk — read as a
 * number, since it is a getter on the host's `FarmProp`), then the feet, then the box's bottom edge,
 * then `y`. The old `entity.sortDepthFor(location)` hook is gone: the sim no longer knows how it is
 * drawn, so the renderer owns the whole chain.
 * @param {object} entity @returns {number}
 */
export function sortDepthFor(entity) {
  if (typeof entity.sortDepth === 'number') return entity.sortDepth;
  const feet = entity.feetPoint?.();
  if (feet) return feet.y;
  const box = entity.getBoundingBox?.();
  if (box) return box.y + box.height;
  return entity.position?.y ?? entity.y ?? 0;
}

/**
 * The unified scene renderer. Construct once with the shell's fixed scale and ruleset theme;
 * `renderLocation` is then called per frame with the active location, the camera's viewport and the
 * host's painters.
 */
export class SceneRenderer {
  /**
   * @param {object} [options]
   * @param {number} [options.pixelZoom=1] sim pixels per art pixel (`main.js`'s `PIXEL_ZOOM`, 4):
   *   the terrain cache is kept at ART resolution while the viewport is sim pixels, so the ground blit
   *   divides the view by this to sample the cache and multiplies back to place it (Game1.cs L101).
   * @param {object|null} [options.theme=null] the ruleset's theme registry (`describeTile` /
   *   `describeObject` / `dirt` palette); per-frame `options.theme` overrides it.
   * @param {Record<string, HTMLImageElement | null> | null} [options.atlases=null] Milestone 6
   *   Stage B: the loaded sprite-sheet bundle. Threaded to every `drawEntity` call and the object /
   *   character painters; null keeps the whole render procedural (every headless test).
   */
  constructor(options = {}) {
    this.pixelZoom = options.pixelZoom ?? 1;
    this.theme = options.theme ?? null;
    this.atlases = options.atlases ?? null;
    /** Depth-sorted queue rebuilt every frame: `{ depth, paint(ctx) }`. */
    this._paintQueue = [];
  }

  /**
   * Depth of a soil tile: the ground band, under every crop, object and actor — the source's `1E-08`
   * constant (HoeDirt.cs L1015), here {@link SOIL_DEPTH}. The tile arguments are kept for symmetry
   * with {@link SceneRenderer.cropDepth}; the depth does not depend on them, which is exactly what
   * lets a crop's shadow — it reaches a few pixels into the row below — stay visible over the next
   * row's soil instead of being painted over by it.
   * @param {{ x: number, y: number }} tile @param {number} tileSize @returns {number}
   */
  static soilDepth(_tile, _tileSize) {
    return SOIL_DEPTH;
  }

  /**
   * Depth of a crop standing in soil: actor depth, so the farmer can walk behind a tall crop — the
   * source's `(Y * 64 + 32 + jitter) / 10000` (HoeDirt.cs L1023), here `tile.y * size + size / 2`
   * without the `/ 10000` (a canvas queue compares depths directly).
   * @param {{ x: number, y: number }} tile @param {number} tileSize @returns {number}
   */
  static cropDepth(tile, tileSize) {
    return tile.y * tileSize + tileSize / 2;
  }

  /**
   * Queues arbitrary work into the sorted flush. The canvas stand-in for pushing onto a
   * `SpriteBatch` at a chosen `layerDepth`.
   * @param {number} depth @param {(ctx: CanvasRenderingContext2D) => void} paint
   */
  queuePaint(depth, paint) {
    this._paintQueue.push({ depth, paint });
  }

  /**
   * Sorts and paints, deeper (further south) last so it covers whatever stands behind it. Fewer than
   * two entries paint in insertion order without sorting — the same fast path the old location flush
   * used, kept so a one-item frame costs no sort.
   * @param {CanvasRenderingContext2D} ctx
   */
  flushPaintQueue(ctx) {
    if (this._paintQueue.length < 2) {
      for (const entry of this._paintQueue) entry.paint(ctx);
      this._paintQueue.length = 0;
      return;
    }
    this._paintQueue.sort((a, b) => a.depth - b.depth);
    for (const entry of this._paintQueue) entry.paint(ctx);
    this._paintQueue.length = 0;
  }

  /**
   * Renders one location, back-to-front, inside the viewport transform.
   *
   * `viewport` is never undefined at render time: the shell's `syncViewport` seeds it before the
   * first frame and rewrites it every tick from the camera system (which runs after the warp system,
   * so a freshly warped location always has a viewport before its first draw).
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {object} location a `GameLocation` (farm or mine)
   * @param {{ x: number, y: number, width: number, height: number }} viewport world-pixel window
   * @param {object} [options] per-frame host state:
   *   `theme` (overrides the constructor's), `terrain` ({ canvas } — the farm's cached ground; when
   *   present the ground is a slice-blit instead of a tile walk), `farmer` (the character whose art
   *   comes from `paintPlayerArt`), `paintPlayerArt` / `paintProp` / `paintStoneObject` /
   *   `paintChest` / `paintShippingBin` / `paintResourceClump` / `paintTree` / `paintGrass`
   *   (self-anchoring `(ctx, entity)` painters), and `debugBoxes` (bool — overlay each character's collision box).
   */
  renderLocation(ctx, location, viewport, options = {}) {
    const theme = options.theme ?? this.theme;
    this._paintQueue.length = 0;

    // Deliberately not snapped to whole pixels: the camera lerps, and the ground blit samples a
    // floored tile range into this fractional destination. Rounding here would step the whole scene
    // 1px at a time while scrolling.
    ctx.save();
    try {
      ctx.translate(-viewport.x, -viewport.y);

      this._drawGround(ctx, location, viewport, theme, options);
      this._queueFeatures(ctx, location, viewport, theme, options);
      this._queueObjects(ctx, location, viewport, theme, options);
      this._queueCharacters(ctx, location, viewport, options);

      this.flushPaintQueue(ctx);
    } finally {
      // A throwing painter must not leak the viewport transform into the layers that follow (hover,
      // particles, light, ui), nor leave a stale queue for the next frame.
      this._paintQueue.length = 0;
      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // Pass 1: ground
  // -------------------------------------------------------------------------

  /**
   * The ground, painted first and never depth sorted. When `options.terrain` carries a canvas (the
   * farm's pre-rendered ART-resolution cache) the visible slice is blitted nearest-neighbour — source
   * rect is the viewport divided by `pixelZoom`, dest is the same slice at full sim size, anchored to
   * the clamped source so map-edge sampling never drifts a texel off the grid (the old
   * `FarmWorld.drawBackground`). Otherwise the location is a mine: delegate to `drawMineTiles`, which
   * walks Back / Buildings / Front through the theme registry.
   */
  _drawGround(ctx, location, viewport, theme, options) {
    const terrain = options.terrain;
    const canvas = terrain?.canvas ?? null;
    if (canvas) {
      const zoom = this.pixelZoom;
      const cw = canvas.width;
      const ch = canvas.height;
      // Floor the origin and ceil the far edge: the slice then always covers the whole viewport,
      // with at most one tile of overdraw per edge instead of the sub-pixel gap `round` can leave
      // when the lerped camera sits past the half-texel mark. Dest stays anchored to the clamped
      // source (`sx * zoom`) so map-edge sampling never drifts a texel off the grid.
      const sx = clamp(Math.floor(viewport.x / zoom), 0, cw);
      const sy = clamp(Math.floor(viewport.y / zoom), 0, ch);
      const sw = Math.min(Math.ceil((viewport.x + viewport.width) / zoom) - sx, cw - sx);
      const sh = Math.min(Math.ceil((viewport.y + viewport.height) / zoom) - sy, ch - sy);
      if (sw <= 0 || sh <= 0) return;
      const smoothing = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, sx, sy, sw, sh, sx * zoom, sy * zoom, sw * zoom, sh * zoom);
      ctx.imageSmoothingEnabled = smoothing;
      return;
    }
    drawMineTiles(ctx, location, theme, viewport, this.atlases);
  }

  // -------------------------------------------------------------------------
  // Visibility
  // -------------------------------------------------------------------------

  /**
   * Viewport culling for one queued entity, mirroring the source's `getRenderBounds().Intersects`
   * test against the viewport inflated by two tiles (GameLocation.cs L16051 `Inflate(128, 128)`,
   * the tests at L16064 resource clumps and L16138 large terrain features). The sprite footprint
   * wins over the collision box — a full tree's canopy leans five tiles north of its trunk tile
   * (`Tree.getRenderBounds`, StardewValley.TerrainFeatures/Tree.cs L383-391), so culling on the
   * trunk box alone would pop the canopy out mid-scroll. Entities without render bounds fall back
   * to the collision box; entities without either are always kept.
   * @param {object} entity @param {object} viewport @returns {boolean}
   */
  _isVisible(entity, viewport) {
    const box = entity.getRenderBounds?.() ?? entity.getBoundingBox?.();
    if (!box) return true;
    return rectIntersectsViewport(box, viewport, CULL_MARGIN_TILES);
  }

  // -------------------------------------------------------------------------
  // Pass 2: terrain features (soil + crops)
  // -------------------------------------------------------------------------

  /**
   * Queues the terrain features: worked soil and its crop, plus the Phase 12 forestry features —
   * trees and grass — which the host paints through `options.paintTree` / `options.paintGrass`.
   * The source draws one `HoeDirt` in two queue slots — soil at ground depth, crop at actor depth —
   * so a single feature pushes both (HoeDirt.cs L1015, L1023). `HIDDEN` dirt paints nothing but its
   * crop still draws (HoeDirt.cs L1002), and a watered phase-0 seedling gets the darker tint the
   * source applies (HoeDirt.cs L1028). A theme without a `dirt` palette paints no soil, but the crop
   * still draws — its colours are the renderer's own and the seedling tint is optional.
   *
   * Trees and grass are identified by their nominal tags (`isTree` / `isGrass`, the `isHoeDirt`
   * precedent — porting Rule 4: no `instanceof` across ported modules). Depths mirror the source's
   * own layer math: a tree sorts from `getBoundingBox().Bottom` — the tile's bottom edge — with the
   * stage-0 seed behind everything (StardewValley.TerrainFeatures/Tree.cs L1649, L1665, L1692), and a grass tuft from its own
   * base (Grass.cs L534), here the tile's bottom edge too, so the farmer walks over the blades.
   */
  _queueFeatures(ctx, location, viewport, theme, options = {}) {
    const features = location.terrainFeatures;
    if (!features) return;
    const tileSize = location.tileSize ?? SOURCE_TILE_SIZE;
    const palette = theme?.dirt ?? null;

    for (const feature of features.values()) {
      if (!feature) continue;
      if (!this._isVisible(feature, viewport)) continue;
      const tile = feature.tile;
      if (!tile) continue;

      if (feature.isTree === true) {
        // L1649: `baseSortPosition = getBoundingBox().Bottom` — the tile's bottom edge; L1665 puts
        // the stage-0 seed at 0.0001 (behind every actor), the rest of the stages at the bottom
        // edge, and L1692 adds the canopy's +2 epsilon over it (irrelevant to a direct canvas
        // compare, so the bottom edge stands alone here).
        const paint = options.paintTree;
        if (paint) {
          const depth = feature.growthStage === 0 ? SOIL_DEPTH : tile.y * tileSize + tileSize;
          this.queuePaint(depth, (c) => paint(c, feature));
        }
        continue;
      }

      if (feature.isGrass === true) {
        // L534: each tuft sorts from its own base, `(pos.Y + 16 - 20) / 10000` — ground level, under
        // every actor. The demo queues the whole feature once at the tile's bottom edge, the same
        // band the objects use, so a farmer standing on the tile walks over the blades.
        const paint = options.paintGrass;
        if (paint) {
          this.queuePaint(tile.y * tileSize + tileSize, (c) => paint(c, feature));
        }
        continue;
      }

      if (feature.isHoeDirt !== true) continue; // nominal tag, porting Rule 4

      if (palette) {
        this.queuePaint(SceneRenderer.soilDepth(tile, tileSize), (c) => this._paintSoil(c, feature, palette, tileSize));
      }

      const crop = feature.crop;
      if (!crop) continue;
      let tint = null;
      if (
        palette &&
        feature.state === DIRT_STATE.WATERED &&
        crop.currentPhase === 0 &&
        typeof crop.shouldDrawDarkWhenWatered === 'function' &&
        crop.shouldDrawDarkWhenWatered()
      ) {
        tint = palette.seedlingTint ?? null;
      }
      this.queuePaint(SceneRenderer.cropDepth(tile, tileSize), (c) => this._paintCrop(c, crop, tile, tint, tileSize));
    }
  }

  /**
   * The dirt and its fertilizer mark — HoeDirt.cs L1002-1024. `state === HIDDEN` returns before
   * painting anything (L1002), which is what makes hidden dirt invisible while its crop still draws.
   * Colours come from the theme's `dirt` palette (the sim holds no pixels); the geometry is the old
   * `HoeDirt.drawSoil` body, in sim pixels with no wrapper.
   */
  _paintSoil(ctx, dirt, palette, tileSize) {
    const state = dirt.state;
    if (state === DIRT_STATE.HIDDEN) return; // L1002

    const size = tileSize;
    const x = dirt.tile.x * size;
    const y = dirt.tile.y * size;

    // L1015: one sprite from `tilesoil`; the furrow lines are this project's stand-in for that atlas
    // tile, and they are what makes a worked tile read as worked.
    ctx.fillStyle = palette.dry;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = palette.furrow;
    for (let row = 0; row < 3; row++) {
      ctx.fillRect(x, y + Math.round(size * (0.18 + row * 0.28)), size, 1);
    }
    ctx.fillStyle = palette.highlight;
    ctx.fillRect(x, y, size, 1);

    // L1016-1019: watered dirt is a second sprite drawn over the first, not a different tile.
    if (state === DIRT_STATE.WATERED) {
      ctx.fillStyle = palette.watered;
      ctx.fillRect(x, y, size, size);
    }

    // L1021-1024: the fertilizer mark, from `GetFertilizerSourceRect` (L1128+). A corner mark here.
    if (dirt.hasFertilizer()) {
      ctx.fillStyle = palette.fertilizer;
      const mark = Math.max(2, Math.round(size * 0.2));
      ctx.fillRect(x + Math.round(size * 0.12), y + Math.round(size * 0.12), mark, mark);
    }
  }

  /**
   * The crop, painted in sim pixels with no wrapper — the old `Crop.draw` body. The visual step drives
   * the stem height, clamped to the atlas's 0..6 rows so a mature one-shot crop does not draw a taller
   * plant than a regrow one; `readyToPick` (a getter, read without calling) decides whether the head
   * draws. `tint` is the darker seed stage the dirt owns (HoeDirt.cs L1026-1029).
   */
  _paintCrop(ctx, crop, tile, tint, tileSize) {
    const size = tileSize;
    const x = tile.x * size;
    const y = tile.y * size;
    const ready = crop.readyToPick; // getter (HoeDirt.cs L453), not a call

    const steps = Math.min(crop.visualPhase, 6);
    const height = Math.max(1, Math.round(size * (0.16 + 0.11 * steps)));
    const width = Math.max(1, Math.round(size / 8));
    const stemX = x + Math.round(size / 2 - width / 2);
    const baseY = y + size - 1;

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + Math.round(size * 0.25), baseY, Math.round(size * 0.5), Math.max(1, Math.round(size / 8)));

    // stem
    ctx.fillStyle = tint ?? (ready ? '#3f8f34' : '#69c94b');
    ctx.fillRect(stemX, baseY - height, width, height);

    // two leaves, one per side, offset as the atlas's staggered rows read on screen
    if (steps > 1) {
      const leaf = Math.max(1, Math.round(size / 5));
      ctx.fillRect(x + Math.round(size * 0.25), baseY - height + leaf, leaf, Math.max(1, Math.round(width)));
      ctx.fillRect(
        x + size - Math.round(size * 0.25) - leaf,
        baseY - height + leaf * 2,
        leaf,
        Math.max(1, Math.round(width)),
      );
    }

    // head + its top pixel, only once ready. M10: the two light crops wear their own head colour
    // (Moon-Bloom moon-blue, Wick-Reed ember-amber) so they read apart from food crops by day.
    if (ready) {
      const seedId = String(crop.seedIndex ?? '');
      // M19 (Q-197): the Duskbell gamble reads at a glance — a closed dusk-violet bud before the
      // gamble, an open gold bloom (with halo) after a lit night, an ash-grey drooped husk after a
      // dark one.
      if (isDuskbell(seedId)) {
        this._paintDuskbellHead(ctx, crop, x, baseY, size, height);
        return;
      }
      const isMoonBloom = seedId === CROP_LIGHT_SPECS.moonBloom.seedIndex;
      const isWickReed = seedId === CROP_LIGHT_SPECS.wickReed.seedIndex;
      const head = Math.max(2, Math.round(size * 0.38));
      const headColor = isMoonBloom
        ? '#bfe0ff'
        : isWickReed
          ? '#ffb347'
          : '#f2e2a8';
      const headHi = isMoonBloom
        ? 'rgba(244,251,255,0.85)'
        : isWickReed
          ? 'rgba(255,230,160,0.9)'
          : 'rgba(255,255,255,0.35)';
      ctx.fillStyle = headColor;
      ctx.fillRect(x + Math.round((size - head) / 2), baseY - height - head, head, head);
      ctx.fillStyle = headHi;
      ctx.fillRect(x + Math.round((size - head) / 2), baseY - height - head, head, 1);
    }
  }

  /**
   * M19 (Q-197): the Duskbell's head in its three states — ripe bud (closed dusk-violet bell with a
   * gold lip), bloomed (open gold petals, pale core and a soft halo after a lit night), withered
   * (bent stalk, ash-grey drooped husk and one fallen petal after the dark took it).
   */
  _paintDuskbellHead(ctx, crop, x, baseY, size, height) {
    const cx = x + Math.round(size * 0.5);
    const topY = baseY - height;
    const verdict = crop.gamble;
    if (verdict === 'withered') {
      ctx.fillStyle = '#6f6357';
      ctx.fillRect(cx - 1, topY - 4, 2, 6);
      ctx.fillRect(cx + 1, topY, 5, 2);
      const husk = Math.max(2, Math.round(size * 0.18));
      ctx.fillStyle = '#8a7c6c';
      ctx.fillRect(cx + 5, topY + 1, husk, Math.max(2, Math.round(size * 0.2)));
      ctx.fillStyle = '#4a4038';
      ctx.fillRect(cx + 5, topY + 1 + husk, 1, Math.max(2, Math.round(size * 0.13)));
      ctx.fillStyle = '#a89a86';
      ctx.fillRect(x + Math.round(size * 0.28), baseY - 2, Math.max(2, Math.round(size * 0.16)), 1);
      return;
    }
    const head = Math.max(3, Math.round(size * 0.34));
    const hx = x + Math.round((size - head) / 2);
    const hy = topY - head;
    if (verdict === 'bloomed') {
      const halo = Math.round(size * 0.85);
      ctx.fillStyle = 'rgba(255,222,140,0.20)';
      ctx.fillRect(x + Math.round((size - halo) / 2), hy - Math.round(head * 0.5), halo, halo);
      const petal = Math.max(2, Math.round(head * 0.45));
      ctx.fillStyle = '#c9a6e8';
      ctx.fillRect(hx - petal, hy + Math.round(head * 0.35), 1, petal);
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(hx - petal, hy + Math.round(head * 0.35), petal, petal);
      ctx.fillRect(hx + head, hy + Math.round(head * 0.35), petal, petal);
      ctx.fillRect(hx, hy - Math.round(head * 0.3), head, head);
      ctx.fillStyle = '#fff6d6';
      ctx.fillRect(hx + Math.round(head * 0.25), hy + Math.round(head * 0.05), Math.max(1, Math.round(head * 0.5)), Math.max(1, Math.round(head * 0.5)));
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(hx + 1, hy - Math.round(head * 0.3), Math.max(1, head - 2), 1);
      return;
    }
    // Ripe, still un-gambled: a closed dusk-violet bell with a pale gold lip.
    ctx.fillStyle = '#b892e0';
    ctx.fillRect(hx, hy, head, head);
    ctx.fillStyle = '#e7d2ff';
    ctx.fillRect(hx + 1, hy, Math.max(1, head - 2), 1);
    ctx.fillStyle = '#ffe08a';
    ctx.fillRect(hx, hy + head - 1, head, 1);
    ctx.fillStyle = '#7f5fae';
    ctx.fillRect(hx + Math.round(head / 2) - 1, hy + head, 2, 2);
  }

  // -------------------------------------------------------------------------
  // Pass 3: objects, chest, bin, clumps
  // -------------------------------------------------------------------------

  /**
   * Queues everything that belongs to a tile rather than to a character. The chest and the shipping bin
   * are drawn from their own location fields — the chest only when the tile still holds it (an empty
   * chest removes itself on interact, Chest.cs L829-842, and a stale `location.chest` must not paint a
   * ghost), the bin never otherwise (it is a `Building`, not in `objects`). Resource clumps carry no
   * `draw` and are queued straight from `resourceClumps`. The `objects` loop dispatches each entry: a
   * `FarmProp` to `paintProp`, a breakable stone or boulder to `paintStoneObject`, anything else to its
   * theme badge — the chest is skipped here because the field above already owns it.
   */
  _queueObjects(ctx, location, viewport, theme, options) {
    const tileSize = location.tileSize ?? SOURCE_TILE_SIZE;

    // The chest: only via `location.chest`, with the identity guard that re-reads the tile. The
    // Stage B bundle rides along as the painters' third argument (null = procedural, the tests).
    const chest = location.chest ?? null;
    if (chest && location.getObjectAt?.(chest.tx, chest.ty) === chest && this._isVisible(chest, viewport)) {
      this.queuePaint(chest.ty * tileSize + tileSize, (c) => options.paintChest?.(c, chest, this.atlases));
    }

    // The shipping bin: only via `location.shippingBin`, sorted at the bottom edge of its footprint
    // tile — the same depth a chest or a tree sorts at.
    const bin = location.shippingBin ?? null;
    if (bin && this._isVisible(bin, viewport)) {
      this.queuePaint(bin.tileY * tileSize + tileSize, (c) => options.paintShippingBin?.(c, bin, this.atlases));
    }

    // Resource clumps, depth-sorted by the bottom of their box (the source's clump loop).
    for (const clump of location.resourceClumps ?? []) {
      if (!clump || !clump.tile) continue;
      if (!this._isVisible(clump, viewport)) continue;
      const depth = clump.tile.y * tileSize + clump.height * tileSize;
      this.queuePaint(depth, (c) => options.paintResourceClump?.(c, clump));
    }

    // The location's objects, re-read every frame so a broken stone stops painting the moment the
    // pickaxe removes it.
    for (const object of location.objects?.values() ?? []) {
      if (!object || object === chest) continue; // the chest is drawn from the field above
      if (!this._isVisible(object, viewport)) continue;

      // FarmProp (host demo class): a string `kind` plus numeric `tx`/`ty`, sorted by its own
      // `sortDepth` getter so a tree's canopy sorts from its trunk.
      if (typeof object.kind === 'string' && typeof object.tx === 'number' && typeof object.ty === 'number') {
        this.queuePaint(sortDepthFor(object), (c) => options.paintProp?.(c, object, this.atlases));
        continue;
      }

      // Breakable stone or the host-placed boulder: rock art, sorted at the bottom of its tile.
      // Guarded on the painter so a caller that passes none falls through to the theme badge below
      // instead of queueing a no-op that paints nothing.
      if (
        (object.isBreakableStone?.() === true || object._name === 'Boulder') &&
        typeof options.paintStoneObject === 'function'
      ) {
        this.queuePaint(object.ty * tileSize + tileSize, (c) => options.paintStoneObject(c, object, this.atlases));
        continue;
      }

      // Anything else: its theme badge (the mine stones' fallback look, routed through the one funnel).
      const descriptor = theme?.describeObject?.(object) ?? theme?.fallbackObject;
      if (!descriptor) continue;
      const rect = { x: object.tx * tileSize, y: object.ty * tileSize, width: tileSize, height: tileSize };
      this.queuePaint(object.ty * tileSize + tileSize, (c) => drawEntity(c, descriptor, rect, this.atlases));
    }
  }

  // -------------------------------------------------------------------------
  // Pass 4: actors
  // -------------------------------------------------------------------------

  /**
   * Queues the characters, depth-sorted by `feetPoint().y` — the demo's stand-in for the source's
   * actor depth sort (`drawCharacters` / `drawFarmers`, GameLocation.cs L16072+). The farmer's art comes
   * from `options.paintPlayerArt` when `options.farmer` names this character; every other character
   * (Phase 13: the mine's GreenSlimes) goes through `options.paintMonsterArt` when a painter is given.
   * The painters are self-anchoring (they translate to the feet and scale by `pixelZoom` themselves),
   * so they are called in sim space with no pre-translate. `options.debugBoxes` overlays the collision
   * box on top.
   */
  _queueCharacters(ctx, location, viewport, options) {
    const characters = location.characters;
    if (!characters) return;
    const debugBoxes = options.debugBoxes === true;

    for (const character of characters) {
      if (!character) continue;
      if (!this._isVisible(character, viewport)) continue;
      this.queuePaint(sortDepthFor(character), (c) => {
        if (character === options.farmer && typeof options.paintPlayerArt === 'function') {
          options.paintPlayerArt(c, character, this.atlases);
        } else if (character.isNpc === true && typeof options.paintNpcArt === 'function') {
          // Milestone 3: the townsfolk — a nominal tag branch BEFORE the monster painter, which gates
          // on `isMonster` and would answer nothing for them. Self-anchoring, same contract.
          options.paintNpcArt(c, character, this.atlases);
        } else if (typeof options.paintMonsterArt === 'function') {
          // The monster painter gates on the nominal tag itself (Rule 4 — no cross-port `instanceof`);
          // a character with no monster art simply paints nothing here.
          options.paintMonsterArt(c, character, this.atlases);
        }
        if (debugBoxes) this._paintDebugBox(c, character);
      });
    }
  }

  /**
   * The debug overlay: the collision box the collision code actually sees. The fill is the exact box
   * (the old `Character.draw` painted `debugColor` here), then the box rim, the tile square and — for
   * the player only — the faced tile, matching the old `Player.draw` strokes.
   */
  _paintDebugBox(ctx, character) {
    const box = character.getBoundingBox?.();
    if (!box) return;

    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(box.x, box.y, box.width, box.height);

    const size = character.tileSize ?? SOURCE_TILE_SIZE;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.width - 1, box.height - 1);

    const tile = character.tilePoint;
    if (tile) {
      ctx.strokeStyle = 'rgba(120,220,255,0.5)';
      ctx.strokeRect(tile.x * size + 0.5, tile.y * size + 0.5, size - 1, size - 1);
    }

    // `facingTile` is the player's; a plain character has none, so the square is skipped.
    if (typeof character.facingTile === 'function') {
      const facing = character.facingTile();
      ctx.strokeStyle = 'rgba(255,220,120,0.8)';
      ctx.strokeRect(facing.tx * size + 0.5, facing.ty * size + 0.5, size - 1, size - 1);
    }
  }
}