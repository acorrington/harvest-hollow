#!/usr/bin/env node
/**
 * generate-stageb-assets.mjs — the Stage B/C sprite-sheet generator: the zero-dependency build step
 * that paints the committed sheets into `games/harvest-hollow/assets/`.
 *
 *   node scripts/generate-stageb-assets.mjs     (or: npm run assets)
 *
 * Stage B (Milestone 6): the four 16x16-cell sheets (terrain, props_buildings, characters_npcs,
 * monsters_items). Stage C (Q-167): terrain row 2's seamless ground tiles, the 32x32 foliage trees +
 * 16x16 stump, and the 4x4 farmer_walk strip. Sheets marked `generated: false` in the layout table
 * are hand-authored and skipped, so a re-run never clobbers them.
 *
 * Zero dependencies by contract (the repo's own rule): the PNG encoder below is hand-rolled over
 * `node:zlib`'s `deflateSync` — signature, IHDR, IDAT (filter-0 scanlines), IEND, CRC32 per chunk —
 * and every pixel is painted by the frame painters at the bottom of this file. No image library, no
 * canvas, no network.
 *
 * The layout is NOT duplicated here: this script imports `ruleset/spriteLayout.js`, the same table the
 * theme registry resolves its `sprite:` frames from, so a cell can never be painted into a rect the
 * game reads a different frame from. Sheet dimensions are derived from the grid (cols/rows x 16), and
 * `tests/verify-milestone6.mjs` pins the committed files against those numbers plus the PNG header.
 *
 * Deterministic: the speckle noise runs off a per-cell seeded PRNG (`mulberry32` over the cell name),
 * so re-running produces byte-identical sheets — the committed PNGs can be regenerated and diffed.
 *
 * Colours cite their sources: terrain tones match `themeRegistry.js`'s `dirt` palette and tile
 * descriptors, monster/body tones are `COLORS` from `constants.js` (imported below), NPC palettes are
 * `painters.js`'s `PALETTES` table, and every silhouette carries the spec's `#1b1d29` outline
 * (`SPRITE_OUTLINE`, baked by {@link PixelCanvas#outlineSilhouette}).
 */

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  SPRITE_SHEETS,
  SPRITE_SHEET_NAMES,
  SPRITE_FRAME,
  SPRITE_OUTLINE,
  spriteSheetSize,
} from '../games/harvest-hollow/ruleset/spriteLayout.js';
import { COLORS } from '../games/harvest-hollow/constants.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'games', 'harvest-hollow', 'assets');

// ---------------------------------------------------------------------------
// PNG encoding — hand-rolled, zero dependency (RGBA8, filter 0, zlib deflate)
// ---------------------------------------------------------------------------

/** The CRC32 table (Polynomial 0xEDB88320, the PNG/zlib CRC), built once. */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

/**
 * The CRC32 of a byte sequence, as an unsigned 32-bit number. Exported so the test suite can pin it
 * against the standard check value (`crc32("123456789") === 0xCBF43926`).
 * @param {Uint8Array|Buffer} bytes
 * @returns {number}
 */
export function crc32(bytes) {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/**
 * One PNG chunk: length + type + payload + CRC over (type + payload).
 * @param {string} type @param {Uint8Array} data @returns {Buffer}
 */
function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * Encode an RGBA8 pixel buffer as a PNG file's bytes. Every scanline carries filter byte 0 (None) —
 * the simplest valid filter, and for flat-colour pixel art the deflate size is effectively the same.
 * @param {number} width @param {number} height
 * @param {Uint8Array} rgba `width * height * 4` bytes, straight alpha
 * @returns {Buffer} the complete PNG file bytes
 */
export function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: truecolour with alpha
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  // Raw scanlines: one filter byte (0) then the row's RGBA bytes.
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

// ---------------------------------------------------------------------------
// The pixel canvas — a tiny paint API over an RGBA buffer, cell-addressed
// ---------------------------------------------------------------------------

/** Parse `#rrggbb` (or `#rgb`) into `[r, g, b, a]`. */
function hex(color) {
  if (Array.isArray(color)) return color;
  const s = color.replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
    255,
  ];
}

/** The outline colour as RGBA, from the layout's `#1b1d29`. */
const OUTLINE_RGBA = hex(SPRITE_OUTLINE);

/**
 * A deterministic 32-bit PRNG (mulberry32) — the speckle noise source, seeded per cell so the output
 * is byte-reproducible across runs.
 * @param {number} seed @returns {() => number} 0..1
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable 32-bit hash of a cell name (the PRNG seed source). */
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * The whole-sheet RGBA buffer with a per-cell paint proxy. Coordinates handed to a cell painter are
 * LOCAL to its 16x16 cell (0..15); the proxy clips to the cell so a painter can never bleed into its
 * neighbour.
 */
class PixelCanvas {
  /** @param {number} width @param {number} height */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8Array(width * height * 4); // all zero: transparent
  }

  /** @param {number} x @param {number} y @param {string|number[]} color */
  px(x, y, color) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const [r, g, b, a] = hex(color);
    const i = (y * this.width + x) * 4;
    this.rgba[i] = r;
    this.rgba[i + 1] = g;
    this.rgba[i + 2] = b;
    this.rgba[i + 3] = a;
  }

  /** @param {number} x @param {number} y @param {number} w @param {number} h @param {string|number[]} color */
  rect(x, y, w, h, color) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) this.px(x + dx, y + dy, color);
    }
  }

  /**
   * The cell proxy a frame painter receives: `px`/`rect` in local cell coordinates, clipped to the
   * cell's `w`x`h` (art px — 16x16 for the Stage B cells, 32x32 for the Stage C foliage trees),
   * plus `rand` (the seeded PRNG) for speckle.
   * @param {number} ox cell origin x @param {number} oy cell origin y
   * @param {number} [w=SPRITE_FRAME] cell width in art px @param {number} [h=SPRITE_FRAME] height
   */
  cell(ox, oy, w = SPRITE_FRAME, h = SPRITE_FRAME) {
    const canvas = this;
    return {
      rand: mulberry32(hashString(`${ox},${oy}`)),
      px(x, y, color) {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        canvas.px(ox + x, oy + y, color);
      },
      rect(x, y, rw, rh, color) {
        for (let dy = 0; dy < rh; dy++) {
          for (let dx = 0; dx < rw; dx++) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
            canvas.px(ox + x + dx, oy + y + dy, color);
          }
        }
      },
      /** Speckle `count` random pixels of `colors` across the cell (deterministic via `rand`). */
      speckle(count, colors) {
        for (let i = 0; i < count; i++) {
          const x = Math.floor(this.rand() * w);
          const y = Math.floor(this.rand() * h);
          this.px(x, y, colors[Math.floor(this.rand() * colors.length)]);
        }
      },
    };
  }

  /**
   * Bake the spec's outline into one sprite cell: every opaque pixel with a transparent 4-neighbour
   * becomes `#1b1d29`. Full-bleed tiles never call this — they paint their own edge shading.
   * Neighbour checks are clamped to THIS cell's `w`x`h` (anything outside counts as void), so a
   * neighbouring sprite's opaque pixels can never "protect" this sprite's edge pixels across a
   * shared sheet border.
   * @param {number} ox @param {number} oy
   * @param {number} [w=SPRITE_FRAME] @param {number} [h=SPRITE_FRAME]
   */
  outlineSilhouette(ox, oy, w = SPRITE_FRAME, h = SPRITE_FRAME) {
    const opaque = (x, y) =>
      x >= ox &&
      y >= oy &&
      x < ox + w &&
      y < oy + h &&
      this.rgba[(y * this.width + x) * 4 + 3] > 0;
    const edges = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!opaque(ox + x, oy + y)) continue;
        const touchesVoid =
          !opaque(ox + x - 1, oy + y) ||
          !opaque(ox + x + 1, oy + y) ||
          !opaque(ox + x, oy + y - 1) ||
          !opaque(ox + x, oy + y + 1);
        if (touchesVoid) edges.push([ox + x, oy + y]);
      }
    }
    for (const [x, y] of edges) this.px(x, y, OUTLINE_RGBA);
  }
}

// ---------------------------------------------------------------------------
// The frame painters — one per cell, keyed `sheet/cell`. Terrain cells are full-bleed tiles (they
// paint their own edge darkening so the grid reads); everything else is a transparent silhouette
// that {@link PixelCanvas#outlineSilhouette} rims afterwards.
// ---------------------------------------------------------------------------

/** Darkening tones shared by the full-bleed tiles (edge shade + speckle). */
const TILE_EDGE = '#1b1d29';

/** The mine's rock floor base — the registry's `fallbackTile` fill (`themeRegistry.js` L123). */
const ROCK_FLOOR = '#3b3a36';
const ROCK_FLOOR_DARK = '#2a2926';
const ROCK_FLOOR_HI = '#4a4844';

/** Lay a full-bleed tile: base fill, speckle, and a 1px darker edge so the grid reads. */
function tileBase(g, base, speckColors, edge = TILE_EDGE) {
  g.rect(0, 0, SPRITE_FRAME, SPRITE_FRAME, base);
  if (speckColors) g.speckle(24, speckColors);
  g.rect(0, 0, SPRITE_FRAME, 1, edge);
  g.rect(0, SPRITE_FRAME - 1, SPRITE_FRAME, 1, edge);
  g.rect(0, 0, 1, SPRITE_FRAME, edge);
  g.rect(SPRITE_FRAME - 1, 0, 1, SPRITE_FRAME, edge);
}

/** A ladder badge on the rock floor: two rails + three rungs (the registry's 'ladder' shape). */
function ladderTile(g, rail) {
  tileBase(g, ROCK_FLOOR, [ROCK_FLOOR_DARK, ROCK_FLOOR_HI]);
  g.rect(3, 1, 2, 14, rail);
  g.rect(11, 1, 2, 14, rail);
  for (let i = 0; i < 3; i++) g.rect(3, 3 + i * 5, 10, 1, rail);
}

/**
 * The frame painters. Each receives the cell proxy (`px`/`rect`/`speckle` in local cell coordinates
 * clipped to the cell's `w`x`h` — 16x16 by default, 32x32 for the Stage C foliage trees) and paints
 * one cell. Colours cite `COLORS` (`constants.js` L329+), the registry descriptors, and
 * `painters.js`'s palettes.
 * @type {Record<string, (g: ReturnType<PixelCanvas['cell']>) => void>}
 */
const FRAME_PAINTERS = {
  // --- terrain.png: the ground vocabulary (row 0) -------------------------------------------
  'terrain/grass': (g) => {
    tileBase(g, '#4c7a3d', ['#41693a', COLORS.grassFleck]);
    // A few blades standing up, so the tile reads as grass and not moss.
    g.rect(3, 4, 1, 3, '#5d8f4a');
    g.rect(9, 7, 1, 3, '#5d8f4a');
    g.rect(13, 3, 1, 2, '#41693a');
  },
  'terrain/dirtDry': (g) => {
    // The registry's `dirt.dry` (`#7d5735`) with the furrow lines that make it read as worked.
    tileBase(g, COLORS.tilled, ['#6b4a2c', '#8a6240']);
    for (let row = 0; row < 3; row++) g.rect(1, 3 + row * 4, 14, 1, '#5a3d24');
    g.rect(1, 1, 14, 1, '#8a6240');
  },
  'terrain/dirtWatered': (g) => {
    tileBase(g, COLORS.watered, ['#452e1c', '#634530']);
    for (let row = 0; row < 3; row++) g.rect(1, 3 + row * 4, 14, 1, '#3a2717');
    g.rect(1, 1, 14, 1, '#634530');
    // A wet sheen: two lighter pixels, the watered tile's tell.
    g.px(5, 6, '#6e5138');
    g.px(11, 10, '#6e5138');
  },
  'terrain/water': (g) => {
    tileBase(g, COLORS.water, [COLORS.waterShallow, '#27598a']);
    // Two ripple lines, offset, so the surface reads as moving water.
    g.rect(2, 5, 6, 1, COLORS.waterShallow);
    g.rect(8, 10, 6, 1, COLORS.waterShallow);
  },
  'terrain/path': (g) => {
    tileBase(g, COLORS.path, [COLORS.pathSpeck, '#77603f']);
    g.rect(3, 3, 4, 3, COLORS.pathSpeck);
    g.rect(9, 8, 4, 3, COLORS.pathSpeck);
  },
  'terrain/sand': (g) => {
    tileBase(g, COLORS.sand, ['#b39a68', '#d4bc8c']);
  },
  'terrain/rockFloor': (g) => {
    tileBase(g, ROCK_FLOOR, [ROCK_FLOOR_DARK, ROCK_FLOOR_HI]);
    // A crack, so the mine floor is not flat grey.
    g.rect(6, 3, 1, 4, ROCK_FLOOR_DARK);
    g.rect(7, 7, 1, 3, ROCK_FLOOR_DARK);
    g.rect(11, 9, 1, 4, ROCK_FLOOR_DARK);
  },
  'terrain/caveWall': (g) => {
    // The registry's `wallTile` (`#1b1a18`) with a lit top edge — the impassable Back tile.
    tileBase(g, '#1b1a18', ['#232120', '#141311']);
    g.rect(1, 1, 14, 1, '#2e2b28');
    g.rect(3, 6, 3, 1, '#2e2b28');
    g.rect(9, 10, 4, 1, '#2e2b28');
  },

  // --- terrain.png: the mine's interactive tiles (row 1), keyed 1:1 to `MINE_TILES` ----------
  'terrain/ladderUpExit': (g) => ladderTile(g, '#8a6a3b'),
  'terrain/elevatorUp': (g) => {
    tileBase(g, ROCK_FLOOR, [ROCK_FLOOR_DARK, ROCK_FLOOR_HI]);
    // The elevator car: a blue frame with a lit floor plate (registry fill `#3b6d8a`).
    g.rect(2, 2, 12, 12, '#3b6d8a');
    g.rect(4, 4, 8, 8, '#2c5470');
    g.rect(4, 4, 8, 1, '#5a93b5');
  },
  'terrain/ladderDown': (g) => ladderTile(g, '#a3803f'),
  'terrain/shaftPit': (g) => {
    tileBase(g, '#17161a', ['#100f12', '#1f1e24']);
    // The shaft (registry 'pit'): a black hole with a rim.
    g.rect(3, 3, 10, 10, '#08080a');
    g.rect(3, 3, 10, 1, '#26242c');
  },
  'terrain/coalCart': (g) => {
    tileBase(g, ROCK_FLOOR, [ROCK_FLOOR_DARK, ROCK_FLOOR_HI]);
    // The closed cart: body, wheels, a load of coal (registry `#3a3630` body).
    g.rect(2, 4, 12, 6, '#3a3630');
    g.rect(3, 3, 10, 2, '#2a2622');
    g.rect(3, 11, 3, 3, '#22201d');
    g.rect(10, 11, 3, 3, '#22201d');
    g.rect(5, 3, 6, 1, '#c9822f');
  },
  'terrain/coalCartOpen': (g) => {
    tileBase(g, ROCK_FLOOR, [ROCK_FLOOR_DARK, ROCK_FLOOR_HI]);
    // The opened cart: same body, the load tipped out, brighter trim (registry `#e8b45a`).
    g.rect(2, 5, 12, 5, '#3a3630');
    g.rect(3, 11, 3, 3, '#22201d');
    g.rect(10, 11, 3, 3, '#22201d');
    g.rect(4, 3, 8, 2, '#2a2622');
    g.px(6, 2, '#e8b45a');
    g.px(9, 2, '#e8b45a');
    g.rect(2, 5, 12, 1, '#e8b45a');
  },
  'terrain/elevatorLit': (g) => {
    // The lit elevator (registry fill `#d8b544`): a bright plate with a hot rim.
    tileBase(g, '#d8b544', ['#c4a23a', '#e8c85e']);
    g.rect(2, 2, 12, 12, '#f2d878');
    g.rect(4, 4, 8, 8, '#d8b544');
    g.rect(4, 4, 8, 1, '#fff0b0');
  },

  // --- terrain.png: Stage C ground tiles (row 2, Q-167) ----------------------------------------
  // Seamless full-bleed tiles for HollowLocation.bakeTerrain: no per-tile dark border, edge tones
  // harmonised with the procedural COLORS.grass / path / water / soil fills they replace.
  'terrain/grassA': (g) => groundGrass(g, 0),
  'terrain/grassB': (g) => groundGrass(g, 1),
  'terrain/grassC': (g) => groundGrass(g, 2),
  'terrain/pathA': (g) => groundPath(g, 0),
  'terrain/pathB': (g) => groundPath(g, 1),
  'terrain/waterA': (g) => groundWater(g, 0),
  'terrain/soilA': (g) => groundSoil(g, 0),
  'terrain/soilB': (g) => groundSoil(g, 1),
  'terrain/waterB': (g) => groundWater(g, 1),
  'terrain/waterC': (g) => groundWater(g, 2),

  // --- terrain.png: Stage C building & interior tiles (row 4, Q-167) ----------------------------
  'terrain/floorA': (g) => floorPlanks(g, 0),
  'terrain/floorB': (g) => floorPlanks(g, 1),
  'terrain/wallInt': (g) => wallInterior(g),
  'terrain/doorIn': (g) => doorCell(g, false),
  'terrain/wallExt': (g) => wallExterior(g),
  'terrain/roofExt': (g) => roofShingles(g),
  'terrain/doorExt': (g) => doorCell(g, true),
  'terrain/windowPane': (g) => windowPaneCell(g),

  // --- props_buildings.png (row 0) ----------------------------------------------------------
  'props_buildings/boulder': (g) => {
    // The boulder badge (registry `#8a8f98`): a chunky five-sided rock.
    g.rect(5, 2, 6, 2, '#8a8f98');
    g.rect(3, 4, 10, 8, '#8a8f98');
    g.rect(2, 6, 12, 6, '#8a8f98');
    g.rect(5, 3, 4, 2, '#9c9a95');
    g.rect(4, 10, 8, 2, '#6f747c');
  },
  'props_buildings/stone': (g) => {
    // A breakable stone (registry `#9a9a92`): the smaller sibling of the boulder.
    g.rect(4, 4, 8, 2, '#9a9a92');
    g.rect(3, 6, 10, 6, '#9a9a92');
    g.rect(5, 5, 4, 2, '#b0b0a8');
    g.rect(4, 10, 8, 2, '#7c7c74');
  },
  'props_buildings/mussel': (g) => {
    // The mussel node (registry `#7a8a9a`): a ridged blue-grey shell.
    g.rect(4, 5, 8, 7, '#7a8a9a');
    g.rect(5, 4, 6, 2, '#8a9aaa');
    g.rect(5, 6, 6, 1, '#5a6a7a');
    g.rect(5, 8, 6, 1, '#5a6a7a');
    g.rect(5, 10, 6, 1, '#5a6a7a');
  },
  'props_buildings/copperNode': (g) => oreNodePainter(g, '#c9822f'),
  'props_buildings/ironNode': (g) => oreNodePainter(g, '#9aa8a0'),
  'props_buildings/goldNode': (g) => oreNodePainter(g, '#d8b544'),
  'props_buildings/pathStone': (g) => {
    // The path stone (registry `#8a8f98` / `#848992`): a flat worn slab.
    g.rect(2, 5, 12, 7, '#8a8f98');
    g.rect(3, 6, 10, 5, '#9aa0a8');
    g.rect(4, 7, 4, 2, '#b0b6be');
    g.rect(9, 8, 3, 2, '#70757d');
  },
  'props_buildings/chest': (g) => chestBox(g, false),

  // --- props_buildings.png (row 1) ----------------------------------------------------------
  'props_buildings/chestOpen': (g) => chestBox(g, true),
  'props_buildings/bin': (g) => {
    // The shipping bin (painters' `COLORS.bin*`): a taller plank box with a flat lid.
    g.rect(2, 4, 12, 10, COLORS.binBody);
    g.rect(2, 2, 12, 3, COLORS.binLid);
    g.rect(2, 2, 12, 1, COLORS.binTrim);
    g.rect(2, 7, 12, 1, COLORS.binDark);
    g.rect(2, 10, 12, 1, COLORS.binDark);
    g.rect(3, 3, 10, 1, '#b07c42');
  },
  'props_buildings/beacon': (g) => {
    // The unlit beacon cairn (paintProp's beacon arm): a cold stone stack.
    g.rect(2, 9, 12, 5, '#5a5650');
    g.rect(4, 5, 8, 5, '#6e6a63');
    g.rect(6, 2, 4, 4, '#4a463f');
    g.rect(5, 6, 3, 2, '#7d7970');
  },
  'props_buildings/beaconLit': (g) => {
    // The lit beacon: the same stack with the warm crown (paintProp's `lit` arm).
    g.rect(2, 9, 12, 5, '#5a5650');
    g.rect(4, 5, 8, 5, '#6e6a63');
    g.rect(6, 2, 4, 4, '#4a463f');
    g.rect(5, 0, 6, 3, '#f2a33c');
    g.rect(6, 0, 4, 2, '#f7d24f');
    g.px(7, 1, '#fff0b0');
  },
  'props_buildings/ghostCap': (g) => {
    // The night forage (paintProp's ghostCap arm): pale caps with a cold sheen.
    g.rect(4, 8, 3, 6, '#c9ccd2');
    g.rect(10, 10, 3, 4, '#c9ccd2');
    g.rect(2, 5, 7, 4, '#e9edf2');
    g.rect(8, 7, 6, 4, '#e9edf2');
    g.rect(3, 5, 5, 1, '#9fccff');
    g.rect(9, 7, 4, 1, '#9fccff');
  },
  'props_buildings/woodPile': (g) => {
    // A pile of logs (the wood prop): two crossed trunks with ring ends.
    g.rect(2, 9, 12, 4, '#8a6a3b');
    g.rect(3, 5, 10, 4, '#7a5c30');
    g.rect(2, 9, 2, 4, '#5a421f');
    g.rect(12, 9, 2, 4, '#5a421f');
    g.px(3, 10, '#a3803f');
    g.px(13, 10, '#a3803f');
    g.rect(4, 6, 8, 1, '#8a6a3b');
  },
  'props_buildings/fence': (g) => {
    // A fence segment: two posts and a rail.
    g.rect(3, 4, 2, 10, '#5b3a22');
    g.rect(11, 4, 2, 10, '#5b3a22');
    g.rect(2, 7, 12, 2, '#6b4a2c');
    g.px(3, 4, '#7a5636');
    g.px(11, 4, '#7a5636');
  },
  'props_buildings/lampPost': (g) => {
    // A lamp post: the hollow's warm light against the dark iron.
    g.rect(7, 5, 2, 9, '#3a3630');
    g.rect(5, 14, 6, 1, '#2a2622');
    g.rect(5, 2, 6, 4, COLORS.lamp);
    g.rect(6, 3, 4, 2, '#ffd9a0');
  },

  // --- characters_npcs.png -------------------------------------------------------------------
  // Q-182: the 16x16 single-cell fallbacks now use the same character designs/palettes as the
  // 16x32 walk sheets (hat/hair, shaded face, outfit detail), so a missing walk sheet still shows
  // the right person.
  'characters_npcs/farmer': (g) => villagerFigure(g, CHARACTER_DESIGNS.farmer),
  'characters_npcs/gideon': (g) => villagerFigure(g, CHARACTER_DESIGNS.gideon),
  'characters_npcs/clara': (g) => villagerFigure(g, CHARACTER_DESIGNS.clara),
  'characters_npcs/vance': (g) => villagerFigure(g, CHARACTER_DESIGNS.vance),
  'characters_npcs/marge': (g) => villagerFigure(g, CHARACTER_DESIGNS.marge),

  // --- monsters_items.png: the archetypes (row 0) --------------------------------------------
  // Q-173: repainted 16x16 portraits (the 128x64 sheet/grid is unchanged so the item cells keep
  // their coordinates); the Wailer takes the free col 5 slot.
  'monsters_items/slime': (g) => monsterPortrait(g, 'slime'),
  'monsters_items/blightCrawler': (g) => monsterPortrait(g, 'blightCrawler'),
  'monsters_items/wispLure': (g) => monsterPortrait(g, 'wispLure'),
  'monsters_items/hollowed': (g) => monsterPortrait(g, 'hollowed'),
  'monsters_items/deepDweller': (g) => monsterPortrait(g, 'deepDweller'),
  'monsters_items/wailer': (g) => monsterPortrait(g, 'wailer'),

  // --- monsters_items.png: ores and resources (row 1) -----------------------------------------
  'monsters_items/copperOre': (g) => oreChunk(g, '#c9822f'),
  'monsters_items/ironOre': (g) => oreChunk(g, '#9aa8a0'),
  'monsters_items/goldOre': (g) => oreChunk(g, '#d8b544'),
  'monsters_items/iridiumOre': (g) => oreChunk(g, '#7a6a9a'),
  'monsters_items/coal': (g) => {
    // A coal lump (registry `#3a3630`): dark with one lit facet.
    g.rect(4, 5, 8, 8, '#3a3630');
    g.rect(5, 4, 6, 2, '#3a3630');
    g.rect(5, 6, 3, 2, '#55504a');
    g.px(6, 7, '#6e6862');
  },
  'monsters_items/wood': (g) => {
    // A log chunk (registry `#8a6a3b`): trunk section with a ring end.
    g.rect(3, 6, 10, 6, '#8a6a3b');
    g.rect(3, 6, 2, 6, '#5a421f');
    g.rect(5, 7, 6, 1, '#a3803f');
    g.rect(5, 9, 6, 1, '#a3803f');
  },
  'monsters_items/stone': (g) => {
    // A stone chunk (registry `#9a9a92`).
    g.rect(4, 6, 8, 6, '#9a9a92');
    g.rect(5, 5, 6, 2, '#9a9a92');
    g.rect(5, 6, 3, 2, '#b0b0a8');
  },

  // --- monsters_items.png: the gems (row 2) ----------------------------------------------------
  'monsters_items/emerald': (g) => gem(g, '#3a9a5a', '#5ec47e'),
  'monsters_items/aquamarine': (g) => gem(g, '#4a9aba', '#72c2de'),
  'monsters_items/ruby': (g) => gem(g, '#ba4a4a', '#e07070'),
  'monsters_items/amethyst': (g) => gem(g, '#9a6aba', '#c294e0'),
  'monsters_items/topaz': (g) => gem(g, '#c98a3a', '#e8b060'),
  'monsters_items/sapphire': (g) => gem(g, '#4a6aba', '#7094e0'),
  'monsters_items/diamond': (g) => gem(g, '#daeefa', '#ffffff'),
  'monsters_items/prismaticShard': (g) => {
    // The shard: a pale blade with prismatic flecks.
    g.rect(7, 2, 2, 12, '#eafaea');
    g.rect(5, 5, 6, 6, '#eafaea');
    g.px(6, 6, '#ff9a9a');
    g.px(9, 7, '#9aff9a');
    g.px(7, 10, '#9a9aff');
    g.px(8, 4, '#ffff9a');
  },

  // --- monsters_items.png: geodes and consumables (row 3) --------------------------------------
  'monsters_items/geode': (g) => geode(g, '#8a8478', '#b0a898', '#d8d2c4'),
  'monsters_items/frozenGeode': (g) => geode(g, '#7a9aba', '#a0c2de', '#d4e8f4'),
  'monsters_items/magmaGeode': (g) => geode(g, '#ba6a4a', '#de9470', '#f4c4a0'),
  'monsters_items/lanternOil': (g) => {
    // The oil flask (`(O)441`): glass with the amber pour inside.
    g.rect(6, 2, 4, 2, '#5a421f');
    g.rect(5, 4, 6, 9, '#3a5a6a');
    g.rect(6, 7, 4, 5, '#d8a53c');
    g.rect(6, 5, 1, 2, '#7a9aaa');
  },
  'monsters_items/torch': (g) => {
    // The torch (`(O)93`): a wrapped stick under a two-tone flame.
    g.rect(7, 7, 2, 8, '#8a6a3b');
    g.rect(6, 4, 4, 3, '#f2a33c');
    g.rect(7, 2, 2, 3, '#f7d24f');
    g.px(7, 3, '#fff0b0');
  },
  'monsters_items/parsnip': (g) => {
    // The parsnip root (`(O)18`): cream taper with green tops.
    g.rect(6, 6, 4, 8, '#e8d9a8');
    g.rect(7, 14, 2, 1, '#d4c48e');
    g.rect(5, 3, 2, 3, '#3f8f34');
    g.rect(8, 2, 2, 4, '#3f8f34');
    g.rect(10, 3, 1, 3, '#3f8f34');
  },
  'monsters_items/turnip': (g) => {
    // The turnip (`(O)950`): a purple-crowned white bulb.
    g.rect(5, 6, 6, 8, '#e8e4da');
    g.rect(5, 6, 6, 3, '#b48ad4');
    g.rect(6, 3, 1, 3, '#3f8f34');
    g.rect(9, 3, 1, 3, '#3f8f34');
  },

  // --- interiors.png (Stage C, Q-167): outlined 16x16 furniture / station / landmark props ---------
  'interiors/bed': (g) => interiorProp(g, 'bed'),
  'interiors/table': (g) => interiorProp(g, 'table'),
  'interiors/counter': (g) => interiorProp(g, 'counter'),
  'interiors/cabinet': (g) => interiorProp(g, 'cabinet'),
  'interiors/bench': (g) => interiorProp(g, 'bench'),
  'interiors/pew': (g) => interiorProp(g, 'pew'),
  'interiors/altar': (g) => interiorProp(g, 'altar'),
  'interiors/stove': (g) => interiorProp(g, 'stove'),
  'interiors/furnace': (g) => interiorProp(g, 'furnace'),
  'interiors/anvil': (g) => interiorProp(g, 'anvil'),
  'interiors/rack': (g) => interiorProp(g, 'rack'),
  'interiors/press': (g) => interiorProp(g, 'press'),
  'interiors/planter': (g) => interiorProp(g, 'planter'),
  'interiors/booth': (g) => interiorProp(g, 'booth'),
  'interiors/jukebox': (g) => interiorProp(g, 'jukebox'),
  'interiors/board': (g) => interiorProp(g, 'board'),
  'interiors/rope': (g) => interiorProp(g, 'rope'),
  'interiors/window': (g) => interiorProp(g, 'window'),
  'interiors/millstone': (g) => interiorProp(g, 'millstone'),
  'interiors/sacks': (g) => interiorProp(g, 'sacks'),
  'interiors/ladder': (g) => interiorProp(g, 'ladder'),
  'interiors/waterwheel': (g) => interiorProp(g, 'waterwheel'),
  'interiors/signpost': (g) => interiorProp(g, 'signpost'),
  'interiors/lamp': (g) => interiorProp(g, 'lamp'),
  'interiors/flower': (g) => interiorProp(g, 'flower'),
  'interiors/moonBloom': (g) => interiorProp(g, 'moonBloom'),
  'interiors/fence': (g) => interiorProp(g, 'fence'),
  'interiors/log': (g) => interiorProp(g, 'log'),
  'interiors/bin': (g) => interiorProp(g, 'bin'),
  'interiors/nightstand': (g) => interiorProp(g, 'nightstand'),
  'interiors/chair': (g) => interiorProp(g, 'chair'),
  'interiors/plantPot': (g) => interiorProp(g, 'plantPot'),
  'interiors/coatRack': (g) => interiorProp(g, 'coatRack'),
  'interiors/picture': (g) => interiorProp(g, 'picture'),

  // --- interior_big.png (Q-168 Farmhouse Cozy Pass): multi-tile furniture -------------------------
  'interior_big/bedBig': (g) => bigInteriorProp(g, 'bedBig'),
  'interior_big/tableBig': (g) => bigInteriorProp(g, 'tableBig'),
  'interior_big/windowWide': (g) => bigInteriorProp(g, 'windowWide'),
  'interior_big/rug': (g) => bigInteriorProp(g, 'rug'),
  'interior_big/counterWide': (g) => bigInteriorProp(g, 'counterWide'),
  'interior_big/windowChapel': (g) => bigInteriorProp(g, 'windowChapel'),
  'interior_big/furnaceBig': (g) => bigInteriorProp(g, 'furnaceBig'),
  'interior_big/pressBig': (g) => bigInteriorProp(g, 'pressBig'),
  'interior_big/hearthBig': (g) => bigInteriorProp(g, 'hearthBig'),
  'interior_big/millstoneBig': (g) => bigInteriorProp(g, 'millstoneBig'),
  'interior_big/boothBig': (g) => bigInteriorProp(g, 'boothBig'),
  'interior_big/bedClinic': (g) => bigInteriorProp(g, 'bedClinic'),
  'interior_big/counterLong': (g) => bigInteriorProp(g, 'counterLong'),
  'interior_big/altarBig': (g) => bigInteriorProp(g, 'altarBig'),
  'interior_big/sacksWide': (g) => bigInteriorProp(g, 'sacksWide'),
  'interior_big/anvilWide': (g) => bigInteriorProp(g, 'anvilWide'),
  'interior_big/rackWide': (g) => bigInteriorProp(g, 'rackWide'),
  'interior_big/benchWide': (g) => bigInteriorProp(g, 'benchWide'),

  // --- foliage.png (Stage C, Q-167): 32x32 scenery tree variants + a 16x16 stump ---------------
  // Variants match `HollowProp.variant` 0..2 (broad oak, leafy crown, conical pine); the palette
  // is COLORS.canopy / COLORS.trunk from constants.js. `paintProp` draws a tree at dx = -8,
  // dy = -16 art px so the trunk base sits on the tile bottom and the canopy overhangs upward.
  'foliage/tree0': (g) => foliageTree(g, 0),
  'foliage/tree1': (g) => foliageTree(g, 1),
  'foliage/tree2': (g) => foliageTree(g, 2),
  'foliage/stump': (g) => foliageStump(g),
  'foliage/fallenTree': (g) => foliageFallenTree(g),
};

// --- Q-182 character designs: farmer + four townsfolk, 16x32 walk cells ------------------------
// One design table feeds both the 16x32 walk sheets and the 16x16 `characters_npcs` fallback cells.
// Fields: style (overalls / apron / dress / coat), hatStyle (brim / cap / kerchief / none),
// hairStyle (short / long / bun), beard (null / moustache / full), rolledSleeves, plus a four-tone
// palette per material (base / shade / highlight / skin-shade) so every sprite carries clean rim
// shading and distinct clothing details instead of flat colour blocks.
const CHARACTER_DESIGNS = {
  farmer: {
    style: 'overalls', hatStyle: 'brim', hairStyle: 'short', beard: null, rolledSleeves: true,
    skin: COLORS.playerSkin, skinHi: '#f2c190', skinShade: '#c4885f', blush: '#d78b6a',
    hair: '#5c3a22', hairHi: '#7a5330', hairShade: '#3e2616',
    shirt: COLORS.playerShirt, shirtShade: '#2f5792', shirtHi: '#6c9be0',
    pants: COLORS.playerPants, pantsShade: '#222a40',
    apron: '#2e466b', apronShade: '#22334f', apronHi: '#456591',
    hat: COLORS.playerHat, hatShade: '#8f4224', hatHi: '#d27a45',
    boot: '#2a2622', bootHi: '#4f4740',
    accent: '#f2c95c', eye: '#2b2018', white: '#f6eddc',
  },
  gideon: {
    style: 'apron', hatStyle: 'none', hairStyle: 'short', beard: 'full', rolledSleeves: true,
    skin: '#c9976b', skinHi: '#e2b384', skinShade: '#a37452', blush: '#b56e55',
    hair: '#463224', hairHi: '#6a4d38', hairShade: '#2e2118',
    shirt: '#8a4736', shirtShade: '#683326', shirtHi: '#a9614b',
    pants: '#3a322b', pantsShade: '#2a241f',
    apron: '#6a4a2f', apronShade: '#4a3220', apronHi: '#8f6540',
    hat: '#3d2a20', hatShade: '#2a1c15', hatHi: '#5a4030',
    boot: '#1f2228', bootHi: '#3b414b',
    accent: '#d8b45a', eye: '#2b2018', white: '#f6eddc',
  },
  clara: {
    style: 'dress', hatStyle: 'brim', hairStyle: 'long', beard: null, rolledSleeves: true,
    skin: '#d9ab7f', skinHi: '#efc79c', skinShade: '#b88d64', blush: '#d68c74',
    hair: '#7a4a2a', hairHi: '#a06a3e', hairShade: '#57301a',
    shirt: '#447657', shirtShade: '#325a41', shirtHi: '#66a07c',
    pants: '#4a382c', pantsShade: '#382a20',
    apron: '#e8dec6', apronShade: '#c2b294', apronHi: '#f8f1e0',
    hat: '#39624a', hatShade: '#274735', hatHi: '#5a8f70',
    boot: '#3a2a20', bootHi: '#5c4433',
    accent: '#f2e6c8', eye: '#2b2018', white: '#f6eddc', flower: '#f7eeda',
  },
  vance: {
    style: 'coat', hatStyle: 'cap', hairStyle: 'short', beard: 'moustache', rolledSleeves: false,
    skin: '#c4906a', skinHi: '#dcae88', skinShade: '#9c7150', blush: '#b0725a',
    hair: '#4a3a2e', hairHi: '#6c5846', hairShade: '#2f241c',
    shirt: '#3a5c80', shirtShade: '#28425e', shirtHi: '#587ea8',
    pants: '#2a2e36', pantsShade: '#1e2128',
    apron: '#2c3f57', apronShade: '#1f2e40', apronHi: '#48648a',
    hat: '#22364c', hatShade: '#162536', hatHi: '#375676',
    boot: '#1c1f26', bootHi: '#363c47',
    accent: '#e8c56a', scarf: '#b4552f', scarfShade: '#8a3d20', eye: '#2b2018', white: '#f6eddc',
  },
  marge: {
    style: 'dress', hatStyle: 'kerchief', hairStyle: 'bun', beard: null, rolledSleeves: true,
    skin: '#d9ab7f', skinHi: '#efc79c', skinShade: '#b88d64', blush: '#cf8068',
    hair: '#6e4a2e', hairHi: '#966a44', hairShade: '#4a2f1c',
    shirt: '#c07a34', shirtShade: '#96591f', shirtHi: '#dc9a56',
    pants: '#4a382c', pantsShade: '#382a20',
    apron: '#efe2c4', apronShade: '#c9b691', apronHi: '#fbf4e4',
    hat: '#8a4a2c', hatShade: '#66321b', hatHi: '#b06844',
    boot: '#3a2a20', bootHi: '#5c4433',
    accent: '#f4ead8', eye: '#2b2018', white: '#f6eddc',
  },
};

// --- farmer_walk.png (Stage C, Q-167): 4 directions x 4 frames, [stepL, idle, stepR, idle] --------
for (let frame = 0; frame < 4; frame++) {
  for (const dir of ['up', 'right', 'down', 'left']) {
    FRAME_PAINTERS[`farmer_walk/${dir}${frame}`] = (g) => drawCharacter(g, CHARACTER_DESIGNS.farmer, dir, frame);
  }
}

// --- ground_edges.png + water_anim.png (Stage C, Q-167): autotile masks + ripple overlays ----------
for (const material of ['path', 'soil', 'water']) {
  for (let mask = 0; mask < 16; mask++) {
    FRAME_PAINTERS[`ground_edges/${material}${mask}`] = (g) => groundEdge(g, material, mask);
  }
}
for (let frame = 0; frame < 4; frame++) {
  FRAME_PAINTERS[`water_anim/water${frame}`] = (g) => waterRipple(g, frame);
}

// --- monster_anim.png + npc_walk.png (Stage C, Q-167): 4-frame monster loops + townsfolk walks ----
for (const arch of ['slime', 'blightCrawler', 'wispLure', 'hollowed', 'deepDweller', 'wailer']) {
  for (let frame = 0; frame < 4; frame++) {
    FRAME_PAINTERS[`monster_anim/${arch}${frame}`] = (g) => paintMonsterFrame(g, arch, frame);
  }
}
for (const npcId of ['gideon', 'clara', 'vance', 'marge']) {
  for (let frame = 0; frame < 4; frame++) {
    for (const dir of ['up', 'right', 'down', 'left']) {
      FRAME_PAINTERS[`npc_walk/${npcId}_${dir}${frame}`] = (g) => drawCharacter(g, CHARACTER_DESIGNS[npcId], dir, frame);
    }
  }
}

// ---------------------------------------------------------------------------
// Stage C (Q-167) frame helpers: seamless ground tiles, foliage trees/stump, farmer walk frames
// ---------------------------------------------------------------------------

/** A seamless full-bleed ground tile: base fill + deterministic speckle, no border. */
function groundTile(g, base, speckColors, speckCount = 16) {
  g.rect(0, 0, SPRITE_FRAME, SPRITE_FRAME, base);
  for (let i = 0; i < speckCount; i++) {
    const x = Math.floor(g.rand() * SPRITE_FRAME);
    const y = Math.floor(g.rand() * SPRITE_FRAME);
    g.px(x, y, speckColors[Math.floor(g.rand() * speckColors.length)]);
  }
}

/** Grass ground variants (0..2): the three `COLORS.grass` tones + low-contrast blades/flecks. */
function groundGrass(g, variant) {
  const bases = [COLORS.grass[0], COLORS.grass[1], COLORS.grass[2]];
  const speckSets = [
    ['#426f34', '#548f3f', '#41693a'],
    ['#457738', '#5d9648', '#4a7d3a'],
    ['#365e2c', '#4a7e3b', '#32602b'],
  ];
  groundTile(g, bases[variant], speckSets[variant], 14);
  // A few small blade clusters, kept clear of the edges so tiles blend without a visible grid.
  const blades = [
    [[3, 4], [10, 8], [13, 11]],
    [[5, 10], [11, 4], [7, 6]],
    [[4, 6], [12, 9], [8, 3]],
  ][variant];
  for (const [bx, by] of blades) {
    g.px(bx, by, COLORS.grassFleck);
    g.px(bx, by + 1, speckSets[variant][1]);
  }
}

/** Path ground variants (0..1): `COLORS.path` fill with pebbles and worn patches. */
function groundPath(g, variant) {
  groundTile(g, COLORS.path, [COLORS.pathSpeck, '#77603f', '#94795a'], 18);
  if (variant === 0) {
    g.rect(4, 4, 2, 1, COLORS.pathSpeck);
    g.rect(10, 10, 2, 1, '#77603f');
    g.rect(11, 5, 1, 2, COLORS.pathSpeck);
  } else {
    g.rect(6, 9, 2, 1, COLORS.pathSpeck);
    g.rect(3, 12, 2, 1, '#77603f');
    g.px(12, 4, COLORS.pathSpeck);
  }
}

/** Water ground tiles (variants 0..2): `COLORS.water` fill with ripple lines at different phases. */
function groundWater(g, variant = 0) {
  g.rect(0, 0, SPRITE_FRAME, SPRITE_FRAME, COLORS.water);
  for (let i = 0; i < 10; i++) {
    const x = Math.floor(g.rand() * SPRITE_FRAME);
    const y = Math.floor(g.rand() * SPRITE_FRAME);
    g.px(x, y, i % 2 === 0 ? '#2c659a' : '#3573ae');
  }
  if (variant === 0) {
    g.rect(2, 4, 5, 1, COLORS.waterShallow);
    g.rect(9, 9, 5, 1, COLORS.waterShallow);
    g.rect(4, 13, 4, 1, '#27598a');
    g.rect(11, 3, 3, 1, '#27598a');
  } else if (variant === 1) {
    g.rect(7, 2, 5, 1, COLORS.waterShallow);
    g.rect(2, 10, 6, 1, COLORS.waterShallow);
    g.rect(10, 12, 3, 1, '#27598a');
    g.rect(12, 6, 2, 1, '#27598a');
  } else {
    g.rect(4, 7, 6, 1, COLORS.waterShallow);
    g.rect(10, 4, 3, 1, '#27598a');
    g.rect(1, 13, 4, 1, '#27598a');
    g.px(12, 9, COLORS.waterShallow);
  }
}

/** Soil ground variants (0..1): `COLORS.soil` with two broad low-contrast furrows per tile + clods. */
function groundSoil(g, variant) {
  groundTile(g, COLORS.soil, ['#634427', '#73512f'], 10);
  // Two furrows per tile, 8 px apart, with staggered ridge highlights: reads as worked earth at a
  // field's scale without the dense corduroy of a line every 4 px.
  for (const row of [3, 11]) {
    g.rect(0, row, SPRITE_FRAME, 1, '#593b24');
    if (variant === 0) g.rect(2, row - 1, 5, 1, '#755230');
    else g.rect(9, row - 1, 5, 1, '#755230');
  }
  if (variant === 0) {
    g.rect(10, 7, 4, 1, '#7a5634');
    g.px(6, 5, '#7f5a36');
    g.px(13, 14, '#5c3f25');
  } else {
    g.rect(3, 7, 4, 1, '#7a5634');
    g.px(11, 6, '#7f5a36');
    g.px(4, 14, '#5c3f25');
  }
}

/** Grass lip colours used by the path/soil transition masks. */
const FRINGE_GRASS = Object.freeze({ base: COLORS.grass[0], dark: COLORS.grass[2], light: COLORS.grass[1] });

/**
 * One ground-edge transition cell: the material's base tile (path/soil/water) plus the rim on every
 * side whose mask bit is set (bit 1 N, 2 E, 4 S, 8 W). Path/soil get a jagged grass lip + rounded
 * corners; water gets a shallow shoreline band with foam pixels.
 */
function groundEdge(g, material, mask) {
  if (material === 'path') groundPath(g, mask % 2);
  else if (material === 'soil') groundSoil(g, mask % 2);
  else groundWater(g, mask % 3);
  if (material === 'water') waterShore(g, mask);
  else grassFringe(g, mask);
}

/** A grass lip along each marked side (jagged inner edge, rounded outer corners). */
function grassFringe(g, mask) {
  const N = (mask & 1) !== 0;
  const E = (mask & 2) !== 0;
  const S = (mask & 4) !== 0;
  const W = (mask & 8) !== 0;
  const G1 = FRINGE_GRASS.base;
  const G2 = FRINGE_GRASS.light;
  const G3 = FRINGE_GRASS.dark;
  for (let x = 0; x < 16; x++) {
    if (N) {
      const thick = 2 + ((x * 5 + 1) % 2);
      for (let y = 0; y < thick; y++) g.px(x, y, y === 0 ? G3 : ((x + y) % 5 === 0 ? G2 : G1));
      if (x % 4 === 1) g.px(x, thick, G3);
    }
    if (S) {
      const thick = 2 + ((x * 3 + 2) % 2);
      for (let y = 0; y < thick; y++) g.px(x, 15 - y, y === 0 ? G3 : ((x + y) % 5 === 1 ? G2 : G1));
      if (x % 4 === 2) g.px(x, 15 - thick, G3);
    }
  }
  for (let y = 0; y < 16; y++) {
    if (W) {
      const thick = 2 + ((y * 5 + 2) % 2);
      for (let x = 0; x < thick; x++) g.px(x, y, x === 0 ? G3 : ((x + y) % 5 === 2 ? G2 : G1));
      if (y % 4 === 1) g.px(thick, y, G3);
    }
    if (E) {
      const thick = 2 + ((y * 3 + 1) % 2);
      for (let x = 0; x < thick; x++) g.px(15 - x, y, x === 0 ? G3 : ((x + y) % 5 === 3 ? G2 : G1));
      if (y % 4 === 2) g.px(15 - thick, y, G3);
    }
  }
  // Rounded outer corners where two adjacent sides meet.
  if (N && E) { g.rect(13, 0, 3, 1, G1); g.rect(15, 0, 1, 3, G1); g.px(15, 0, G3); }
  if (E && S) { g.rect(13, 15, 3, 1, G1); g.rect(15, 13, 1, 3, G1); g.px(15, 15, G3); }
  if (S && W) { g.rect(0, 15, 3, 1, G1); g.rect(0, 13, 1, 3, G1); g.px(0, 15, G3); }
  if (W && N) { g.rect(0, 0, 3, 1, G1); g.rect(0, 0, 1, 3, G1); g.px(0, 0, G3); }
}

/** A shallow shoreline band (with foam + a deeper trough) along each marked water side. */
function waterShore(g, mask) {
  const N = (mask & 1) !== 0;
  const E = (mask & 2) !== 0;
  const S = (mask & 4) !== 0;
  const W = (mask & 8) !== 0;
  const shallow = COLORS.waterShallow;
  const foam = '#9fd0ea';
  const trough = '#27598a';
  for (let x = 0; x < 16; x++) {
    if (N) {
      g.px(x, 0, shallow);
      g.px(x, 1, x % 5 === 2 ? foam : shallow);
      if (x % 3 === 0) g.px(x, 2, '#3676ad');
    }
    if (S) {
      g.px(x, 15, shallow);
      g.px(x, 14, x % 5 === 1 ? foam : shallow);
      if (x % 3 === 1) g.px(x, 13, '#3676ad');
    }
  }
  for (let y = 0; y < 16; y++) {
    if (W) {
      g.px(0, y, shallow);
      g.px(1, y, y % 5 === 2 ? foam : shallow);
      if (y % 3 === 0) g.px(2, y, '#3676ad');
    }
    if (E) {
      g.px(15, y, shallow);
      g.px(14, y, y % 5 === 1 ? foam : shallow);
      if (y % 3 === 1) g.px(13, y, '#3676ad');
    }
  }
  // Soft inner corner arcs where two sides meet.
  if (N && E) { g.px(15, 0, COLORS.water); g.px(14, 0, foam); g.px(15, 1, foam); g.px(15, 2, trough); }
  if (E && S) { g.px(15, 15, COLORS.water); g.px(14, 15, foam); g.px(15, 14, foam); g.px(15, 13, trough); }
  if (S && W) { g.px(0, 15, COLORS.water); g.px(1, 15, foam); g.px(0, 14, foam); g.px(0, 13, trough); }
  if (W && N) { g.px(0, 0, COLORS.water); g.px(1, 0, foam); g.px(0, 1, foam); g.px(0, 2, trough); }
}

/** A transparent animated-water ripple overlay frame: three clusters drifting across the 4 frames. */
function waterRipple(g, frame) {
  const shallow = COLORS.waterShallow;
  const ripples = [[3, 3, 4], [9, 8, 4], [5, 13, 3]];
  for (let i = 0; i < ripples.length; i++) {
    const [bx, by, w] = ripples[i];
    const x = (bx + ((frame + i) % 2) * 2) % 15;
    const y = (by + frame + i * 3) % 16;
    g.rect(x, y, w, 1, shallow);
    if ((frame + i) % 2 === 0) g.px(x + 1, y, '#9fd0ea');
    g.px((x + 2) % 15, (y + 4) % 16, '#27598a');
  }
}

/** Interior wooden floorboard tile (two staggered joint phases: floorA / floorB). */
function floorPlanks(g, variant) {
  g.rect(0, 0, 16, 16, COLORS.floor);
  for (let row = 0; row < 16; row += 4) {
    g.rect(0, row, 16, 1, COLORS.floorHi);
    g.rect(0, row + 3, 16, 1, COLORS.floorLine);
    const jx = (5 + variant * 5 + ((row / 4) % 2) * 5) % 15;
    g.rect(jx, row, 1, 3, COLORS.floorLine);
    g.px((jx + 3) % 16, row + 1, COLORS.floorHi);
    g.px((jx + 10) % 16, row + 2, '#927653');
  }
  for (let i = 0; i < 6; i++) {
    g.px(Math.floor(g.rand() * 16), Math.floor(g.rand() * 16), '#957752');
  }
}

/** Interior wall panel tile: vertical panelling with bevels and a stud per panel, seamless. */
function wallInterior(g) {
  g.rect(0, 0, 16, 16, COLORS.wall);
  for (let x = 0; x < 16; x += 4) {
    g.rect(x, 0, 1, 16, '#584838');
    g.rect(x + 1, 0, 1, 16, COLORS.wallHi);
  }
  for (let y = 5; y < 16; y += 8) {
    for (let x = 2; x < 16; x += 4) {
      g.px(x, y, COLORS.wallHi);
      g.px(x, y + 1, '#584838');
    }
  }
}

/** Exterior building facade tile: warm painted clapboard siding, seamless. */
function wallExterior(g) {
  g.rect(0, 0, 16, 16, '#8a7056');
  for (let y = 0; y < 16; y += 4) {
    g.rect(0, y, 16, 1, '#9c8063');
    g.rect(0, y + 3, 16, 1, '#5f4b37');
    g.px((y * 5 + 3) % 16, y + 1, '#7e654c');
    g.px((y * 7 + 11) % 16, y + 2, '#7e654c');
  }
}

/** Roof shingle tile for the top wall row of an outdoor building footprint. */
function roofShingles(g) {
  g.rect(0, 0, 16, 16, '#5d4032');
  for (let row = 0; row < 16; row += 4) {
    const off = (row / 4) % 2 === 0 ? 0 : 4;
    g.rect(0, row, 16, 1, '#7a5542');
    for (let x = off; x < 16; x += 8) {
      g.rect(x, row + 1, 1, 3, '#433026');
      g.px((x + 4) % 16, row + 2, '#6b4a3a');
    }
    g.rect(0, row + 3, 16, 1, '#433026');
  }
}

/** Door tile in a wall: interior (warm panelled) or exterior (weathered plank). */
function doorCell(g, exterior) {
  const frame = exterior ? '#5a3f28' : COLORS.doorFrame;
  const slab = exterior ? '#6a4a2c' : '#7a5636';
  const panel = exterior ? '#573b22' : '#684828';
  const hi = exterior ? '#7d5a38' : '#8f6a44';
  g.rect(0, 0, 16, 16, frame);
  g.rect(1, 1, 14, 15, '#4a3420');
  g.rect(2, 2, 12, 14, slab);
  g.rect(2, 2, 12, 1, hi);
  g.rect(3, 4, 10, 4, panel);
  g.rect(3, 10, 10, 4, panel);
  g.rect(4, 5, 8, 2, slab);
  g.rect(4, 11, 8, 2, slab);
  g.rect(11, 8, 2, 2, '#e8c56a');
  g.px(11, 8, '#fff0b0');
  if (exterior) {
    g.rect(1, 14, 14, 1, '#433026');
    g.px(4, 3, '#8f6a44');
    g.px(7, 14, '#8f6a44');
  }
}

/** Daytime facade window tile: timber frame, two glass panes + mullion, pale sill. */
function windowPaneCell(g) {
  g.rect(0, 0, 16, 16, '#5a3f28');
  g.rect(1, 1, 14, 13, '#3a5468');
  g.rect(2, 2, 12, 11, '#446378');
  g.rect(2, 2, 12, 1, '#2c4152');
  g.rect(2, 6, 12, 1, '#2c4152');
  g.rect(2, 11, 12, 2, '#2c4152');
  g.rect(7, 2, 2, 11, '#5a3f28');
  g.rect(2, 7, 12, 1, '#5a3f28');
  g.rect(3, 3, 3, 3, '#6f96ab');
  g.rect(3, 3, 2, 1, '#9dc4d6');
  g.rect(9, 8, 3, 2, '#6f96ab');
  g.rect(8, 4, 2, 1, '#5a7d92');
  g.rect(0, 14, 16, 2, COLORS.doorFrame);
  g.rect(0, 14, 16, 1, '#9c8063');
  g.rect(0, 0, 16, 1, '#6b4a2c');
}

/** One interior / station / landmark prop cell (16x16, outlined by the sheet pass). */
function interiorProp(g, kind) {
  switch (kind) {
    case 'bed': {
      g.rect(2, 1, 12, 13, '#5a3f28');
      g.rect(2, 1, 12, 2, '#7a5a3a');
      g.rect(1, 3, 14, 2, '#6b4a2c');
      g.rect(3, 4, 4, 3, '#e8e0d0');
      g.rect(7, 4, 7, 9, '#8a4a3a');
      g.rect(7, 4, 7, 1, '#a45c4a');
      g.rect(8, 6, 5, 1, '#7a3f31');
      g.rect(3, 8, 4, 5, '#7a5a3a');
      g.rect(2, 12, 12, 2, '#5a3f28');
      break;
    }
    case 'table': {
      g.rect(1, 4, 14, 4, '#8a6a42');
      g.rect(1, 4, 14, 1, '#b08a5c');
      g.rect(1, 7, 14, 1, '#5f452a');
      g.rect(2, 8, 2, 6, '#5f452a');
      g.rect(12, 8, 2, 6, '#5f452a');
      g.rect(3, 8, 10, 1, '#6b4a2c');
      g.rect(4, 3, 4, 1, '#c9a36a');
      g.rect(9, 3, 3, 1, '#c9a36a');
      break;
    }
    case 'counter': {
      g.rect(1, 2, 14, 11, '#6b4a2c');
      g.rect(1, 2, 14, 3, '#a8845a');
      g.rect(1, 4, 14, 1, '#8a643c');
      g.rect(3, 6, 4, 6, '#5a3c22');
      g.rect(9, 6, 4, 6, '#5a3c22');
      g.rect(4, 7, 2, 4, '#6b4a2c');
      g.rect(10, 7, 2, 4, '#6b4a2c');
      g.rect(7, 8, 2, 2, '#e8c56a');
      break;
    }
    case 'cabinet': {
      g.rect(2, 1, 12, 13, '#6b4a2c');
      g.rect(3, 2, 10, 2, '#8a643c');
      g.rect(3, 4, 10, 9, '#5f4227');
      g.rect(4, 5, 3, 7, '#75522f');
      g.rect(9, 5, 3, 7, '#75522f');
      g.rect(7, 8, 1, 2, '#e8c56a');
      g.rect(8, 8, 1, 2, '#e8c56a');
      g.rect(2, 12, 12, 2, '#5a3c22');
      break;
    }
    case 'bench': {
      g.rect(1, 4, 14, 4, '#8a643c');
      g.rect(1, 4, 14, 1, '#a8845a');
      g.rect(1, 7, 14, 1, '#5f4227');
      g.rect(2, 8, 2, 5, '#6b4a2c');
      g.rect(12, 8, 2, 5, '#6b4a2c');
      g.rect(4, 8, 8, 2, '#75522f');
      g.rect(5, 11, 6, 1, '#5f4227');
      break;
    }
    case 'pew': {
      g.rect(2, 2, 12, 11, '#6b4a2c');
      g.rect(2, 2, 12, 2, '#8a643c');
      g.rect(3, 4, 10, 4, '#75522f');
      g.rect(3, 8, 10, 2, '#8a643c');
      g.rect(3, 10, 10, 2, '#4a3320');
      g.rect(1, 2, 2, 11, '#c9a36a');
      g.rect(13, 2, 2, 11, '#c9a36a');
      break;
    }
    case 'altar': {
      g.rect(2, 6, 12, 9, '#9a9790');
      g.rect(2, 6, 12, 1, '#b8b4ac');
      g.rect(2, 10, 12, 1, '#7d7a73');
      g.rect(1, 4, 14, 4, '#eae4d6');
      g.rect(1, 7, 14, 1, '#c9bfae');
      g.rect(3, 8, 4, 4, '#eae4d6');
      g.rect(3, 8, 1, 4, '#cfc5b2');
      g.rect(10, 3, 2, 3, '#f0e6d6');
      g.rect(10, 1, 2, 2, '#f7d24f');
      g.px(11, 1, '#fff0b0');
      break;
    }
    case 'stove': {
      g.rect(3, 5, 10, 9, '#3a3732');
      g.rect(5, 3, 6, 2, '#3a3732');
      g.rect(10, 0, 2, 4, '#2c2a26');
      g.rect(4, 6, 8, 1, '#55504a');
      g.rect(4, 9, 8, 4, '#2a2824');
      g.rect(6, 9, 4, 3, '#e8913a');
      g.rect(7, 10, 2, 1, '#f7d24f');
      g.rect(3, 13, 10, 1, '#2c2a26');
      g.rect(7, 5, 2, 2, '#55504a');
      break;
    }
    case 'furnace': {
      g.rect(1, 2, 14, 12, '#6e6a63');
      g.rect(1, 2, 14, 2, '#8a857c');
      g.rect(2, 5, 3, 2, '#77726a');
      g.rect(11, 5, 3, 2, '#77726a');
      g.rect(4, 6, 8, 7, '#2a1a12');
      g.rect(5, 9, 6, 3, '#e8913a');
      g.rect(6, 10, 4, 2, '#f7d24f');
      g.px(8, 8, '#f7d24f');
      g.rect(1, 12, 14, 2, '#57534d');
      break;
    }
    case 'anvil': {
      g.rect(4, 9, 8, 5, '#6b4a2c');
      g.rect(4, 9, 8, 1, '#8a643c');
      g.rect(2, 4, 12, 4, '#3a3d40');
      g.rect(1, 4, 2, 2, '#3a3d40');
      g.rect(6, 8, 4, 2, '#3a3d40');
      g.rect(3, 4, 9, 1, '#777c80');
      g.rect(10, 5, 2, 1, '#55595c');
      break;
    }
    case 'rack': {
      g.rect(3, 2, 2, 12, '#5a3f28');
      g.rect(11, 2, 2, 12, '#5a3f28');
      g.rect(3, 4, 10, 1, '#7a5a3a');
      g.rect(3, 11, 10, 1, '#7a5a3a');
      g.rect(7, 3, 1, 10, '#9a9a94');
      g.rect(6, 5, 3, 1, '#b07a4a');
      g.px(7, 2, '#c9cdd0');
      g.rect(3, 13, 2, 1, '#3f2c1c');
      g.rect(11, 13, 2, 1, '#3f2c1c');
      break;
    }
    case 'press': {
      g.rect(3, 2, 2, 12, '#6b4a2c');
      g.rect(11, 2, 2, 12, '#6b4a2c');
      g.rect(3, 2, 10, 2, '#8a643c');
      g.rect(4, 8, 8, 3, '#8a643c');
      g.rect(4, 8, 8, 1, '#a8845a');
      g.rect(7, 4, 2, 4, '#55504a');
      g.rect(7, 3, 2, 1, '#8a857c');
      g.rect(10, 11, 2, 2, '#7a9a5a');
      g.px(11, 13, '#9dc47a');
      g.rect(3, 13, 10, 1, '#4a3320');
      break;
    }
    case 'planter': {
      g.rect(1, 6, 14, 7, '#7a5634');
      g.rect(1, 6, 14, 1, '#a8845a');
      g.rect(2, 7, 12, 2, '#4a3a26');
      g.rect(3, 9, 10, 1, '#5f4327');
      g.rect(5, 12, 6, 1, '#4a3320');
      g.rect(3, 2, 3, 5, '#4f8a3c');
      g.rect(7, 1, 3, 6, '#4f8a3c');
      g.rect(11, 3, 3, 4, '#4f8a3c');
      g.rect(4, 2, 1, 3, '#7fc44f');
      g.rect(8, 1, 1, 3, '#7fc44f');
      g.rect(12, 3, 1, 2, '#7fc44f');
      break;
    }
    case 'booth': {
      g.rect(2, 2, 12, 7, '#9a3b32');
      g.rect(2, 2, 12, 1, '#c25a4c');
      g.rect(4, 4, 8, 3, '#b0473c');
      g.rect(2, 9, 12, 3, '#8a332b');
      g.rect(2, 9, 12, 1, '#b0473c');
      g.rect(2, 12, 12, 2, '#3a2c24');
      g.rect(3, 14, 2, 1, '#2a201b');
      g.rect(11, 14, 2, 1, '#2a201b');
      break;
    }
    case 'jukebox': {
      g.rect(2, 2, 12, 4, '#7a3b2e');
      g.rect(3, 1, 10, 2, '#a8553c');
      g.rect(2, 5, 12, 9, '#6b3328');
      g.rect(3, 3, 10, 2, '#f2c84b');
      g.rect(4, 6, 8, 3, '#e8913a');
      g.rect(5, 6, 6, 1, '#f7d24f');
      g.rect(4, 10, 8, 2, '#3a2a1c');
      g.rect(4, 10, 8, 1, '#c9a36a');
      g.rect(6, 12, 4, 1, '#a8553c');
      break;
    }
    case 'board': {
      g.rect(3, 10, 2, 5, '#5a3f28');
      g.rect(11, 10, 2, 5, '#5a3f28');
      g.rect(1, 1, 14, 10, '#6b4a2c');
      g.rect(2, 2, 12, 8, '#8a643c');
      g.rect(3, 3, 4, 5, '#e8e0d0');
      g.rect(8, 3, 5, 3, '#e8e0d0');
      g.rect(8, 7, 5, 2, '#d8c9a8');
      g.px(5, 3, '#c25a4c');
      g.px(10, 3, '#c25a4c');
      g.rect(4, 5, 2, 1, '#8a7a62');
      g.rect(9, 5, 3, 1, '#8a7a62');
      break;
    }
    case 'rope': {
      g.rect(3, 5, 10, 8, '#8a6a3b');
      g.rect(4, 4, 8, 2, '#8a6a3b');
      g.rect(5, 3, 6, 2, '#a3803f');
      g.rect(5, 6, 6, 4, '#6f5430');
      g.rect(6, 7, 4, 2, '#5a421f');
      g.rect(3, 9, 10, 1, '#6f5430');
      g.rect(6, 11, 4, 1, '#a3803f');
      g.rect(2, 8, 2, 2, '#5a421f');
      g.rect(12, 6, 2, 2, '#5a421f');
      break;
    }
    case 'window': {
      g.rect(1, 2, 14, 10, '#5a3f28');
      g.rect(2, 3, 12, 7, '#3a4a52');
      g.rect(3, 4, 4, 2, '#587a90');
      g.rect(3, 4, 3, 1, '#8fb4c8');
      g.rect(9, 6, 4, 2, '#4a6474');
      g.rect(7, 3, 2, 7, '#5a3f28');
      g.rect(2, 6, 12, 1, '#5a3f28');
      g.rect(0, 12, 16, 2, '#8a643c');
      g.rect(0, 12, 16, 1, '#a8845a');
      break;
    }
    case 'millstone': {
      g.rect(4, 1, 8, 13, '#8a8780');
      g.rect(2, 3, 12, 9, '#8a8780');
      g.rect(4, 2, 8, 1, '#a9a59c');
      g.rect(2, 4, 1, 7, '#a9a59c');
      g.rect(12, 4, 2, 7, '#6e6b64');
      g.rect(5, 11, 6, 1, '#6e6b64');
      g.rect(7, 7, 2, 2, '#3a3834');
      g.rect(5, 4, 2, 1, '#b8b4ab');
      g.rect(6, 6, 4, 1, '#7a7770');
      g.rect(6, 9, 4, 1, '#7a7770');
      break;
    }
    case 'sacks': {
      g.rect(2, 5, 12, 9, '#c9b88a');
      g.rect(3, 9, 10, 1, '#a8976c');
      g.rect(4, 2, 8, 4, '#dcd0a8');
      g.rect(6, 1, 4, 2, '#8a7a54');
      g.rect(5, 6, 3, 2, '#e8dcc0');
      g.rect(8, 11, 4, 2, '#b3a278');
      g.rect(4, 13, 8, 1, '#a8976c');
      break;
    }
    case 'ladder': {
      g.rect(4, 0, 2, 15, '#5a3f28');
      g.rect(10, 0, 2, 15, '#5a3f28');
      g.rect(4, 0, 1, 15, '#7a5a3a');
      g.rect(10, 0, 1, 15, '#7a5a3a');
      for (let r = 2; r < 14; r += 3) {
        g.rect(5, r, 6, 1, '#8a643c');
        g.px(6, r, '#a8845a');
      }
      break;
    }
    case 'waterwheel': {
      // Octagonal timber wheel with a hub and four spokes.
      g.rect(4, 1, 8, 14, '#6b4a2c');
      g.rect(2, 3, 12, 10, '#6b4a2c');
      g.rect(1, 5, 14, 6, '#6b4a2c');
      g.rect(5, 2, 6, 12, '#8a643c');
      g.rect(3, 4, 10, 8, '#8a643c');
      g.rect(2, 6, 12, 4, '#8a643c');
      g.rect(4, 4, 8, 8, '#3a2c1c');
      g.rect(5, 5, 6, 6, '#6b4a2c');
      g.rect(7, 7, 2, 2, '#c9a36a');
      g.rect(7, 3, 2, 10, '#5a3f28');
      g.rect(3, 7, 10, 2, '#5a3f28');
      g.px(4, 3, '#a8845a');
      g.px(11, 3, '#a8845a');
      g.px(4, 12, '#a8845a');
      g.px(11, 12, '#a8845a');
      break;
    }
    case 'signpost': {
      g.rect(7, 6, 2, 10, '#6b4a2c');
      g.rect(7, 6, 1, 10, '#8a643c');
      g.rect(2, 3, 12, 4, '#8a643c');
      g.rect(2, 3, 12, 1, '#a8845a');
      g.rect(13, 4, 2, 2, '#8a643c');
      g.rect(4, 4, 7, 1, '#5a3f28');
      g.rect(4, 6, 9, 1, '#5a3f28');
      g.rect(7, 12, 2, 2, '#4a3320');
      break;
    }
    case 'lamp': {
      g.rect(7, 6, 2, 9, '#3a3630');
      g.rect(5, 14, 6, 2, '#2a2622');
      g.rect(7, 6, 1, 8, '#55504a');
      g.rect(5, 2, 6, 4, '#3a3630');
      g.rect(6, 3, 4, 2, '#ffd9a0');
      g.rect(6, 2, 4, 1, '#f2a33c');
      g.px(7, 3, '#fff0b0');
      g.rect(4, 1, 8, 1, '#2a2622');
      break;
    }
    case 'flower': {
      // Wildflower tuft: leafy base + three small golden blossoms (the old procedural flower,
      // redrawn as a proper sprite so the Deep Woods clearings read as flowers, not tiles).
      g.rect(2, 11, 12, 3, '#3d7a34');
      g.rect(4, 9, 3, 2, '#4f9a42');
      g.rect(9, 9, 3, 2, '#4f9a42');
      g.rect(7, 10, 2, 3, '#356b2e');
      g.rect(4, 8, 1, 2, '#356b2e');
      g.rect(11, 8, 1, 2, '#356b2e');
      g.rect(3, 5, 4, 3, '#e8d24f');
      g.rect(4, 4, 2, 1, '#f7e58a');
      g.px(4, 6, '#f2a33c');
      g.rect(9, 6, 4, 3, '#e8d24f');
      g.rect(10, 5, 2, 1, '#f7e58a');
      g.px(10, 7, '#f2a33c');
      g.rect(6, 2, 3, 3, '#f2c84b');
      g.px(7, 2, '#fff0b0');
      g.px(6, 3, '#f7e58a');
      break;
    }
    case 'moonBloom': {
      // Moon-Bloom: pale silver-blue petals on a tall stem, distinct from the golden wildflowers.
      g.rect(7, 8, 2, 6, '#3f7a58');
      g.rect(4, 11, 3, 2, '#4f9a6a');
      g.rect(9, 12, 3, 2, '#4f9a6a');
      g.px(8, 9, '#8fe0c0');
      g.rect(6, 6, 4, 3, '#cfe8f4');
      g.rect(4, 7, 2, 2, '#a9cfe6');
      g.rect(10, 7, 2, 2, '#a9cfe6');
      g.rect(7, 4, 2, 2, '#e8f6ff');
      g.rect(5, 5, 2, 1, '#cfe8f4');
      g.rect(9, 5, 2, 1, '#cfe8f4');
      g.px(7, 5, '#ffffff');
      g.px(10, 8, '#7fb8d8');
      g.px(4, 9, '#7fb8d8');
      break;
    }
    case 'fence': {
      // A fence segment: two posts and a rail (the same shape as props_buildings/fence).
      g.rect(3, 4, 2, 10, '#5b3a22');
      g.rect(11, 4, 2, 10, '#5b3a22');
      g.rect(2, 7, 12, 2, '#6b4a2c');
      g.rect(2, 7, 12, 1, '#7a5636');
      g.px(3, 4, '#8a6440');
      g.px(11, 4, '#8a6440');
      g.px(4, 12, '#4a2e1b');
      g.px(12, 12, '#4a2e1b');
      break;
    }
    case 'log': {
      // A fallen log: horizontal trunk with a ring end and a tuft of moss.
      g.rect(2, 7, 12, 5, '#6b4a2c');
      g.rect(2, 7, 12, 1, '#8a643c');
      g.rect(2, 11, 12, 1, '#4a3320');
      g.rect(2, 7, 3, 5, '#8a6a42');
      g.rect(3, 8, 1, 3, '#5a3f28');
      g.rect(4, 9, 1, 2, '#a8845a');
      g.rect(7, 5, 4, 2, '#4f8a3c');
      g.rect(11, 6, 2, 1, '#5fa04a');
      g.rect(5, 12, 7, 1, '#3a2a1c');
      break;
    }
    case 'bin': {
      // The shipping bin prop (same art as props_buildings/bin): plank box with a flat lid.
      g.rect(2, 4, 12, 10, COLORS.binBody);
      g.rect(2, 2, 12, 3, COLORS.binLid);
      g.rect(2, 2, 12, 1, COLORS.binTrim);
      g.rect(2, 7, 12, 1, COLORS.binDark);
      g.rect(2, 10, 12, 1, COLORS.binDark);
      g.rect(3, 3, 10, 1, '#b07c42');
      break;
    }
    case 'nightstand': {
      // Little bedside cupboard with a drawer, knob and a warm oil lamp on top (Q-168).
      g.rect(3, 5, 10, 9, '#6b4a2c');
      g.rect(3, 5, 10, 2, '#8a643c');
      g.rect(4, 8, 8, 3, '#5a3c22');
      g.rect(4, 12, 8, 1, '#4a3320');
      g.rect(7, 9, 2, 1, '#e8c56a');
      g.rect(7, 4, 2, 1, '#3a3630');
      g.rect(7, 3, 2, 1, '#55504a');
      g.rect(5, 0, 6, 3, '#ffd9a0');
      g.rect(5, 0, 6, 1, '#f2a33c');
      g.px(7, 1, '#fff0b0');
      break;
    }
    case 'chair': {
      // A wooden dining chair: two back posts, a slat, the seat and two front legs.
      g.rect(4, 1, 2, 8, '#6b4a2c');
      g.rect(10, 1, 2, 8, '#6b4a2c');
      g.rect(4, 1, 8, 2, '#8a643c');
      g.rect(5, 4, 6, 1, '#8a643c');
      g.rect(3, 8, 10, 3, '#8a643c');
      g.rect(3, 8, 10, 1, '#a8845a');
      g.rect(3, 11, 2, 4, '#5a3f28');
      g.rect(11, 11, 2, 4, '#5a3f28');
      g.rect(5, 11, 6, 1, '#5a3f28');
      break;
    }
    case 'plantPot': {
      // A terracotta houseplant pot with a leafy green plant.
      g.rect(4, 9, 8, 5, '#9a5a3c');
      g.rect(3, 8, 10, 2, '#b06a48');
      g.rect(4, 9, 8, 1, '#7d4530');
      g.rect(5, 12, 6, 1, '#7d4530');
      g.rect(7, 5, 2, 4, '#3f7a34');
      g.rect(4, 3, 3, 4, '#4f8a3c');
      g.rect(9, 3, 3, 4, '#4f8a3c');
      g.rect(6, 1, 4, 3, '#4f8a3c');
      g.rect(5, 3, 1, 2, '#7fc44f');
      g.rect(10, 3, 1, 2, '#7fc44f');
      g.px(7, 1, '#7fc44f');
      g.px(8, 2, '#5fa04a');
      break;
    }
    case 'coatRack': {
      // A wooden coat stand: hat on top, waxed coat + mustard scarf on the pegs.
      g.rect(7, 3, 2, 12, '#5a3f28');
      g.rect(5, 14, 6, 2, '#3a2c1c');
      g.rect(6, 1, 4, 2, '#3d2a20');
      g.rect(5, 3, 6, 1, '#3d2a20');
      g.rect(3, 5, 5, 6, '#3e5a4a');
      g.rect(3, 5, 5, 1, '#527566');
      g.rect(4, 11, 4, 2, '#31483b');
      g.rect(9, 4, 5, 2, '#c9a23c');
      g.rect(10, 6, 2, 4, '#c9a23c');
      g.rect(9, 5, 1, 3, '#8a6a2a');
      break;
    }
    case 'picture': {
      // A framed landscape hung on the wall: timber frame, gold liner, sky, hills and a sun.
      g.rect(2, 2, 12, 10, '#6b4a2c');
      g.rect(3, 3, 10, 8, '#c9a36a');
      g.rect(4, 4, 8, 6, '#8fb4c8');
      g.rect(4, 7, 8, 3, '#4f8a3c');
      g.rect(4, 7, 3, 2, '#5fa04a');
      g.rect(9, 4, 2, 2, '#f7e58a');
      g.rect(8, 9, 3, 1, '#6b4a2c');
      g.px(7, 1, '#3a2c1c');
      break;
    }
    default:
      break;
  }
}

/** One multi-tile Farmhouse furniture cell (Q-168) in `interior_big.png` (32x32 / 32x16 / 48x32). */
function bigInteriorProp(g, kind) {
  switch (kind) {
    case 'bedBig': {
      g.rect(2, 2, 28, 28, '#5a3f28');
      g.rect(2, 2, 28, 4, '#7a5a3a');
      g.rect(2, 2, 28, 1, '#96704a');
      g.rect(4, 5, 24, 22, '#4a3320');
      g.rect(6, 6, 9, 6, '#e8e0d0');
      g.rect(17, 6, 9, 6, '#e8e0d0');
      g.rect(6, 6, 9, 1, '#f7f2e8');
      g.rect(17, 6, 9, 1, '#f7f2e8');
      g.rect(6, 12, 20, 15, '#8a4a3a');
      g.rect(6, 12, 20, 2, '#a45c4a');
      g.rect(6, 17, 20, 1, '#7a3f31');
      g.rect(6, 22, 20, 1, '#7a3f31');
      g.rect(15, 12, 2, 15, '#7a3f31');
      g.rect(8, 19, 3, 2, '#c98a6a');
      g.rect(21, 14, 3, 2, '#c98a6a');
      g.rect(2, 28, 28, 2, '#5a3f28');
      g.rect(1, 26, 2, 4, '#4a3320');
      g.rect(29, 26, 2, 4, '#4a3320');
      g.rect(1, 2, 2, 6, '#4a3320');
      g.rect(29, 2, 2, 6, '#4a3320');
      break;
    }
    case 'tableBig': {
      g.rect(2, 9, 28, 12, '#8a6a42');
      g.rect(2, 9, 28, 2, '#b08a5c');
      g.rect(2, 19, 28, 2, '#5f452a');
      g.rect(3, 12, 26, 1, '#7a5c38');
      g.rect(3, 21, 4, 9, '#5f452a');
      g.rect(25, 21, 4, 9, '#5f452a');
      g.rect(3, 21, 1, 8, '#7a5c38');
      g.rect(25, 21, 1, 8, '#7a5c38');
      g.rect(8, 23, 4, 1, '#6b4a2c');
      g.rect(20, 23, 4, 1, '#6b4a2c');
      // Bowl, mug + candle on the tabletop.
      g.rect(6, 6, 6, 2, '#c9b88a');
      g.rect(5, 8, 8, 2, '#b8a678');
      g.px(6, 6, '#e8dcc0');
      g.rect(19, 8, 4, 1, '#c9a36a');
      g.rect(20, 3, 2, 5, '#e8e0d0');
      g.rect(20, 1, 2, 2, '#f7d24f');
      g.px(21, 1, '#fff0b0');
      g.rect(24, 6, 3, 3, '#7a4a3a');
      g.px(27, 7, '#7a4a3a');
      g.rect(24, 6, 3, 1, '#a45c4a');
      break;
    }
    case 'counterWide': {
      g.rect(1, 4, 30, 10, '#6b4a2c');
      g.rect(1, 3, 30, 3, '#a8845a');
      g.rect(1, 3, 30, 1, '#c9a36a');
      g.rect(1, 5, 30, 1, '#8a643c');
      g.rect(3, 7, 8, 5, '#5a3c22');
      g.rect(11, 7, 8, 5, '#5a3c22');
      g.rect(21, 7, 8, 5, '#5a3c22');
      g.rect(4, 8, 6, 3, '#75522f');
      g.rect(12, 8, 6, 3, '#75522f');
      g.rect(22, 8, 6, 3, '#75522f');
      g.rect(10, 9, 1, 1, '#e8c56a');
      g.rect(20, 9, 1, 1, '#e8c56a');
      // Kettle + clay jars on top.
      g.rect(4, 0, 6, 3, '#3a3d40');
      g.rect(5, 0, 4, 1, '#55595c');
      g.px(2, 1, '#3a3d40');
      g.px(3, 2, '#3a3d40');
      g.px(10, 1, '#3a3d40');
      g.rect(13, 1, 4, 2, '#c9b88a');
      g.px(14, 0, '#e8dcc0');
      g.rect(19, 0, 5, 3, '#8a9ab0');
      g.rect(20, 0, 3, 1, '#a8b8cc');
      g.rect(26, 1, 4, 2, '#c9b88a');
      g.px(27, 0, '#e8dcc0');
      break;
    }
    case 'windowWide': {
      g.rect(1, 1, 30, 12, '#5a3f28');
      g.rect(2, 2, 28, 10, '#3a5468');
      g.rect(3, 3, 26, 8, '#446378');
      g.rect(3, 3, 26, 1, '#2c4152');
      g.rect(10, 2, 2, 10, '#5a3f28');
      g.rect(20, 2, 2, 10, '#5a3f28');
      g.rect(2, 6, 28, 1, '#5a3f28');
      g.rect(4, 3, 4, 3, '#6f96ab');
      g.rect(4, 3, 2, 1, '#9dc4d6');
      g.rect(13, 7, 4, 2, '#6f96ab');
      g.rect(23, 4, 3, 2, '#6f96ab');
      // Dusty-rose curtains tied with gold bands.
      g.rect(1, 1, 5, 10, '#a65a52');
      g.rect(1, 1, 2, 10, '#c47a6e');
      g.rect(5, 6, 2, 2, '#e8c56a');
      g.rect(26, 1, 5, 10, '#a65a52');
      g.rect(29, 1, 2, 10, '#c47a6e');
      g.rect(24, 6, 2, 2, '#e8c56a');
      g.rect(0, 12, 32, 2, '#8a643c');
      g.rect(0, 12, 32, 1, '#a8845a');
      break;
    }
    case 'windowChapel': {
      // Arched stained-glass window: timber frame, four jewel-tone lancets, lead bars, sill.
      g.rect(4, 1, 24, 11, '#5a3f28');
      g.rect(8, 0, 16, 1, '#5a3f28');
      g.rect(3, 3, 2, 9, '#5a3f28');
      g.rect(27, 3, 2, 9, '#5a3f28');
      g.rect(5, 2, 22, 9, '#1f2a4a');
      g.rect(7, 1, 18, 1, '#1f2a4a');
      const glass = ['#3a6ab0', '#a83a4a', '#d89a2c', '#3a8a5a'];
      for (let i = 0; i < 4; i++) {
        const x = 6 + i * 5;
        g.rect(x, 2, 4, 8, glass[i]);
        g.rect(x, 1, 4, 1, glass[i]);
        g.px(x + 1, 4, '#f0e0a0');
        g.px(x + 2, 6, '#ffffff');
        g.rect(x, 8, 4, 1, '#1f2a4a');
      }
      g.rect(10, 1, 1, 10, '#2a1c12');
      g.rect(15, 1, 2, 10, '#2a1c12');
      g.rect(21, 1, 1, 10, '#2a1c12');
      g.rect(6, 5, 20, 1, '#2a1c12');
      g.rect(1, 12, 30, 2, '#8a643c');
      g.rect(1, 12, 30, 1, '#a8845a');
      break;
    }
    case 'furnaceBig': {
      // Forge hearth: stone base, tapered hood + chimney, glowing arched mouth.
      g.rect(2, 14, 28, 16, '#6e6a63');
      g.rect(2, 14, 28, 2, '#8a857c');
      g.rect(4, 22, 24, 8, '#5f5b55');
      g.rect(8, 6, 16, 9, '#57534d');
      g.rect(11, 0, 10, 7, '#4a4742');
      g.rect(11, 0, 10, 1, '#6e6a63');
      g.rect(10, 8, 12, 1, '#6e6a63');
      g.rect(6, 18, 7, 1, '#4f4b46');
      g.rect(19, 18, 7, 1, '#4f4b46');
      g.rect(9, 25, 5, 1, '#4f4b46');
      g.rect(18, 25, 5, 1, '#4f4b46');
      g.rect(7, 19, 18, 11, '#1c120d');
      g.rect(9, 17, 14, 2, '#1c120d');
      g.rect(10, 23, 12, 6, '#e8913a');
      g.rect(12, 21, 8, 8, '#f7a53a');
      g.rect(13, 24, 6, 5, '#f7d24f');
      g.rect(15, 26, 2, 3, '#fff0b0');
      g.px(11, 21, '#f7d24f');
      g.px(20, 22, '#f7d24f');
      g.px(5, 28, '#e8913a');
      g.px(25, 28, '#e8913a');
      g.px(26, 29, '#c9722a');
      g.px(9, 7, '#8a857c');
      g.px(22, 7, '#8a857c');
      g.px(12, 2, '#6e6a63');
      g.px(19, 2, '#6e6a63');
      break;
    }
    case 'pressBig': {
      // Apothecary oil press: timber frame, screw, platen, stave basket with oil dripping into a bottle.
      g.rect(3, 4, 26, 4, '#6b4a2c');
      g.rect(3, 4, 26, 1, '#8a643c');
      g.rect(4, 1, 4, 29, '#6b4a2c');
      g.rect(24, 1, 4, 29, '#6b4a2c');
      g.rect(4, 1, 1, 29, '#8a643c');
      g.rect(24, 1, 1, 29, '#8a643c');
      g.rect(2, 28, 28, 3, '#5a3f28');
      g.rect(14, 8, 4, 10, '#8a857c');
      for (let y = 9; y < 17; y += 2) g.rect(13, y, 6, 1, '#5a5650');
      g.rect(13, 6, 6, 2, '#55504a');
      g.rect(10, 5, 12, 2, '#6b4a2c');
      g.rect(9, 18, 14, 3, '#8a643c');
      g.rect(9, 18, 14, 1, '#a8845a');
      g.rect(8, 21, 16, 7, '#7a5634');
      for (let x = 10; x < 23; x += 3) g.rect(x, 21, 1, 7, '#5a3f22');
      g.rect(9, 22, 14, 1, '#8a643c');
      g.rect(15, 28, 2, 2, '#d8a53c');
      g.rect(24, 22, 3, 6, '#3a5a6a');
      g.rect(24, 24, 3, 4, '#d8a53c');
      g.rect(25, 21, 1, 2, '#5a421f');
      g.px(23, 20, '#e8c56a');
      g.px(23, 21, '#e8c56a');
      break;
    }
    case 'hearthBig': {
      // Colony House hearth: stone chimney, wooden mantel with clock + candles, arched firebox.
      g.rect(6, 0, 20, 5, '#57534d');
      g.rect(2, 5, 28, 26, '#6e6a63');
      g.rect(2, 5, 28, 2, '#8a857c');
      g.rect(0, 10, 32, 3, '#6b4a2c');
      g.rect(0, 10, 32, 1, '#96704a');
      g.rect(2, 13, 28, 1, '#4a3320');
      g.rect(5, 17, 5, 1, '#4f4b46');
      g.rect(22, 17, 5, 1, '#4f4b46');
      g.rect(4, 26, 4, 1, '#4f4b46');
      g.rect(24, 27, 4, 1, '#4f4b46');
      g.rect(6, 15, 20, 16, '#1c120d');
      g.rect(8, 14, 16, 1, '#1c120d');
      g.rect(9, 26, 14, 2, '#5a3f28');
      g.rect(11, 24, 10, 2, '#4a3320');
      g.rect(11, 21, 10, 6, '#e8913a');
      g.rect(13, 19, 6, 8, '#f7a53a');
      g.rect(14, 22, 4, 5, '#f7d24f');
      g.rect(15, 24, 2, 3, '#fff0b0');
      g.px(10, 22, '#f7d24f');
      g.px(21, 23, '#f7d24f');
      g.rect(12, 6, 8, 4, '#3a2c1c');
      g.rect(14, 7, 4, 2, '#e8dcc0');
      g.rect(4, 7, 2, 3, '#c9a36a');
      g.px(5, 6, '#f7d24f');
      g.px(4, 6, '#f7d24f');
      g.rect(26, 7, 2, 3, '#c9a36a');
      g.px(27, 6, '#f7d24f');
      g.px(26, 6, '#f7d24f');
      break;
    }
    case 'millstoneBig': {
      // Old Mill stone: hopper, two stacked wheels with grooves, flour dusting.
      g.rect(10, 1, 12, 4, '#6b4a2c');
      g.rect(12, 4, 8, 4, '#7a5634');
      g.rect(10, 1, 12, 1, '#8a643c');
      g.rect(13, 2, 2, 2, '#e8e0d0');
      g.px(18, 2, '#dcd0a8');
      g.rect(6, 9, 20, 14, '#8a8780');
      g.rect(4, 11, 24, 10, '#8a8780');
      g.rect(7, 10, 18, 1, '#a9a59c');
      g.rect(5, 12, 1, 8, '#a9a59c');
      g.rect(22, 13, 5, 7, '#6e6b64');
      g.rect(3, 20, 26, 8, '#77746d');
      g.rect(4, 20, 24, 1, '#a9a59c');
      g.rect(5, 27, 22, 2, '#57544e');
      g.rect(15, 11, 2, 8, '#5f5c56');
      g.rect(8, 15, 7, 1, '#5f5c56');
      g.rect(18, 15, 7, 1, '#5f5c56');
      g.rect(14, 19, 4, 2, '#3a3834');
      g.rect(14, 23, 4, 2, '#3a3834');
      g.rect(9, 22, 4, 4, '#696660');
      g.rect(19, 22, 4, 4, '#696660');
      g.px(8, 11, '#e8e0d0');
      g.px(12, 9, '#e8e0d0');
      g.px(20, 10, '#e8e0d0');
      g.px(24, 21, '#e8e0d0');
      g.px(6, 24, '#dcd0a8');
      break;
    }
    case 'boothBig': {
      // Diner booth: two facing red vinyl benches, pale table + condiments.
      g.rect(2, 1, 28, 6, '#9a3b32');
      g.rect(2, 1, 28, 1, '#c25a4c');
      g.rect(5, 3, 4, 1, '#7a2f28');
      g.rect(12, 3, 4, 1, '#7a2f28');
      g.rect(19, 3, 4, 1, '#7a2f28');
      g.rect(3, 7, 26, 4, '#8a332b');
      g.rect(4, 8, 24, 2, '#b0473c');
      g.rect(3, 21, 26, 4, '#8a332b');
      g.rect(4, 22, 24, 2, '#b0473c');
      g.rect(2, 25, 28, 6, '#9a3b32');
      g.rect(2, 30, 28, 1, '#c25a4c');
      g.rect(5, 27, 4, 1, '#7a2f28');
      g.rect(12, 27, 4, 1, '#7a2f28');
      g.rect(19, 27, 4, 1, '#7a2f28');
      g.rect(2, 7, 2, 4, '#5a2420');
      g.rect(28, 7, 2, 4, '#5a2420');
      g.rect(2, 21, 2, 4, '#5a2420');
      g.rect(28, 21, 2, 4, '#5a2420');
      g.rect(6, 12, 20, 8, '#a8845a');
      g.rect(6, 12, 20, 2, '#c9a36a');
      g.rect(6, 19, 20, 1, '#6b4a2c');
      g.rect(8, 20, 2, 3, '#5a3f28');
      g.rect(22, 20, 2, 3, '#5a3f28');
      g.rect(9, 9, 3, 3, '#c23a2e');
      g.px(10, 8, '#e8e0d0');
      g.rect(14, 10, 3, 2, '#e8e0d0');
      g.px(17, 10, '#e8e0d0');
      g.rect(19, 9, 5, 2, '#dcd0a8');
      g.px(21, 10, '#f7f2e8');
      break;
    }
    case 'bedClinic': {
      // Clinic cot: pale metal frame, white mattress, blue blanket with a red cross.
      g.rect(2, 3, 28, 27, '#9aa6ad');
      g.rect(2, 3, 28, 3, '#c4d0d6');
      g.rect(3, 6, 26, 21, '#e8eef0');
      g.rect(3, 6, 26, 1, '#ffffff');
      g.rect(2, 27, 28, 3, '#8a969c');
      g.rect(1, 2, 2, 28, '#7f8c93');
      g.rect(29, 2, 2, 28, '#7f8c93');
      g.rect(5, 8, 10, 6, '#ffffff');
      g.rect(5, 8, 10, 1, '#d8e2e6');
      g.rect(7, 10, 6, 2, '#c9d6dc');
      g.rect(4, 14, 24, 3, '#ffffff');
      g.rect(4, 17, 24, 9, '#8fb4c8');
      g.rect(4, 17, 24, 1, '#b8d2de');
      g.rect(4, 21, 24, 1, '#6f96ab');
      g.rect(15, 17, 2, 9, '#6f96ab');
      g.rect(19, 18, 4, 1, '#c23a2e');
      g.rect(20, 17, 2, 4, '#c23a2e');
      g.rect(4, 30, 3, 1, '#5a666c');
      g.rect(25, 30, 3, 1, '#5a666c');
      break;
    }
    case 'counterLong': {
      // Diner counter: long cream top, timber panels, pie dome + coffee pot + plates + register.
      g.rect(1, 6, 46, 8, '#6b4a2c');
      g.rect(1, 5, 46, 3, '#c9b88a');
      g.rect(1, 5, 46, 1, '#e8d8b0');
      g.rect(1, 7, 46, 1, '#a8845a');
      for (let x = 3; x < 44; x += 7) {
        g.rect(x, 9, 5, 4, '#5a3c22');
        g.rect(x + 1, 10, 3, 2, '#75522f');
      }
      g.rect(4, 3, 9, 2, '#8a643c');
      g.rect(5, 1, 7, 2, '#bfe0ea');
      g.px(6, 1, '#ffffff');
      g.px(10, 1, '#ffffff');
      g.rect(6, 2, 5, 1, '#d8a53c');
      g.rect(16, 2, 5, 3, '#3a3d40');
      g.rect(17, 1, 3, 1, '#55595c');
      g.px(15, 3, '#3a3d40');
      g.rect(21, 3, 1, 1, '#3a3d40');
      g.rect(24, 4, 4, 1, '#e8e0d0');
      g.rect(29, 4, 4, 1, '#e8e0d0');
      g.rect(26, 2, 3, 2, '#c23a2e');
      g.rect(31, 2, 3, 2, '#e8e0d0');
      g.rect(36, 1, 8, 4, '#4a4038');
      g.rect(37, 2, 6, 1, '#c9b88a');
      g.rect(37, 3, 2, 1, '#e8c56a');
      g.rect(40, 3, 2, 1, '#e8c56a');
      g.rect(44, 3, 2, 2, '#e8e0d0');
      break;
    }
    case 'altarBig': {
      // Church altar: long stone table, white lace cloth, two candles, offering plate + chalice.
      g.rect(2, 7, 44, 7, '#9a9790');
      g.rect(2, 7, 44, 2, '#b8b4ac');
      g.rect(4, 10, 8, 3, '#7d7a73');
      g.rect(36, 10, 8, 3, '#7d7a73');
      g.rect(2, 13, 44, 2, '#7d7a73');
      g.rect(1, 5, 46, 4, '#eae4d6');
      g.rect(1, 8, 46, 1, '#c9bfae');
      for (let x = 2; x < 46; x += 4) g.px(x, 9, '#eae4d6');
      g.rect(4, 8, 5, 6, '#eae4d6');
      g.rect(4, 8, 1, 6, '#cfc5b2');
      g.rect(39, 8, 5, 6, '#eae4d6');
      g.rect(39, 8, 1, 6, '#cfc5b2');
      g.rect(14, 10, 3, 2, '#e8c56a');
      g.rect(15, 9, 1, 4, '#e8c56a');
      for (const cx of [9, 36]) {
        g.rect(cx, 3, 2, 4, '#f0e6d6');
        g.rect(cx, 1, 2, 2, '#f7d24f');
        g.px(cx, 1, '#fff0b0');
        g.rect(cx - 1, 6, 4, 1, '#c9a36a');
      }
      g.rect(20, 5, 7, 1, '#d8c070');
      g.rect(21, 4, 5, 1, '#e8d080');
      g.rect(28, 3, 3, 3, '#c9a36a');
      g.rect(29, 2, 1, 1, '#e8d080');
      g.rect(27, 5, 5, 1, '#8a6a2a');
      break;
    }
    case 'sacksWide': {
      // Two rows of stacked flour sacks, tied necks, stencilled patch.
      g.rect(2, 8, 13, 6, '#c9b88a');
      g.rect(17, 8, 13, 6, '#c9b88a');
      g.rect(2, 8, 13, 1, '#dcd0a8');
      g.rect(17, 8, 13, 1, '#dcd0a8');
      g.rect(3, 11, 11, 1, '#a8976c');
      g.rect(18, 11, 11, 1, '#a8976c');
      g.rect(2, 13, 13, 1, '#8a7a54');
      g.rect(17, 13, 13, 1, '#8a7a54');
      g.rect(7, 3, 16, 5, '#dcd0a8');
      g.rect(7, 3, 16, 1, '#f0e6c8');
      g.rect(12, 1, 6, 2, '#8a7a54');
      g.rect(13, 2, 4, 1, '#a8976c');
      g.rect(11, 5, 6, 2, '#c9b88a');
      g.rect(23, 9, 5, 3, '#b3a278');
      g.rect(4, 9, 4, 2, '#e8dcc0');
      g.px(6, 5, '#e8dcc0');
      g.px(20, 10, '#a8976c');
      break;
    }
    case 'anvilWide': {
      // Forge anvil on an oak stump beside a leaning hammer.
      g.rect(3, 10, 9, 5, '#6b4a2c');
      g.rect(3, 10, 9, 1, '#8a643c');
      g.rect(4, 14, 2, 1, '#4a3320');
      g.rect(9, 14, 2, 1, '#4a3320');
      g.rect(3, 4, 13, 4, '#3a3d40');
      g.rect(1, 4, 3, 2, '#3a3d40');
      g.rect(6, 8, 6, 2, '#3a3d40');
      g.rect(4, 4, 10, 1, '#777c80');
      g.rect(12, 5, 3, 1, '#55595c');
      g.rect(4, 7, 11, 1, '#2a2c2e');
      g.rect(24, 4, 2, 10, '#8a643c');
      g.rect(23, 3, 1, 9, '#a8825a');
      g.rect(21, 1, 6, 3, '#55595c');
      g.rect(22, 1, 4, 1, '#777c80');
      g.px(18, 3, '#f7d24f');
      g.px(19, 2, '#fff0b0');
      break;
    }
    case 'rackWide': {
      // Weapon rack: posts + rails, sword, axe and a round shield.
      g.rect(2, 2, 2, 13, '#5a3f28');
      g.rect(28, 2, 2, 13, '#5a3f28');
      g.rect(2, 4, 28, 2, '#7a5a3a');
      g.rect(2, 11, 28, 2, '#7a5a3a');
      g.rect(2, 4, 28, 1, '#96704a');
      g.rect(8, 2, 2, 11, '#9a9a94');
      g.rect(8, 2, 2, 1, '#d8dcdc');
      g.rect(6, 12, 6, 1, '#b07a4a');
      g.rect(8, 13, 2, 2, '#6b4a2c');
      g.rect(15, 3, 2, 11, '#8a643c');
      g.rect(13, 2, 5, 3, '#777c80');
      g.rect(17, 3, 1, 2, '#9aa0a8');
      g.rect(21, 6, 6, 5, '#7a5634');
      g.rect(22, 5, 4, 1, '#7a5634');
      g.rect(22, 11, 4, 1, '#7a5634');
      g.rect(23, 7, 2, 3, '#c9a36a');
      g.px(23, 8, '#5a3f28');
      g.px(24, 8, '#5a3f28');
      break;
    }
    case 'benchWide': {
      // Long wooden bench: backrest slats, seat, arms and legs.
      g.rect(3, 1, 26, 2, '#8a643c');
      g.rect(3, 1, 26, 1, '#a8845a');
      g.rect(3, 4, 26, 2, '#8a643c');
      g.rect(3, 4, 26, 1, '#a8845a');
      g.rect(2, 7, 28, 3, '#6b4a2c');
      g.rect(2, 7, 28, 1, '#96704a');
      g.rect(1, 5, 2, 5, '#5a3f28');
      g.rect(29, 5, 2, 5, '#5a3f28');
      g.rect(3, 10, 2, 5, '#5a3f28');
      g.rect(26, 10, 2, 5, '#5a3f28');
      g.rect(3, 1, 2, 13, '#6b4a2c');
      g.rect(27, 1, 2, 13, '#6b4a2c');
      g.rect(7, 11, 6, 1, '#4a3320');
      g.rect(18, 11, 6, 1, '#4a3320');
      break;
    }
    case 'rug': {
      // 48x32 woven rug: rounded brick-red border, gold band, amber field with diamonds + fringe.
      for (const [y0, y1, x0, x1] of [[3, 5, 6, 41], [6, 25, 2, 45], [26, 28, 6, 41]]) {
        g.rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1, '#8a3b2e');
      }
      g.rect(5, 5, 38, 1, '#e8c56a');
      g.rect(5, 26, 38, 1, '#e8c56a');
      g.rect(5, 5, 1, 22, '#e8c56a');
      g.rect(42, 5, 1, 22, '#e8c56a');
      g.rect(7, 8, 34, 16, '#c98a3c');
      g.rect(7, 8, 34, 1, '#e0a84a');
      g.rect(7, 23, 34, 1, '#a86e2c');
      for (const cx of [14, 24, 34]) {
        g.rect(cx - 2, 15, 4, 1, '#8a3b2e');
        g.rect(cx - 1, 14, 2, 3, '#8a3b2e');
        g.px(cx - 1, 16, '#e8c56a');
        g.px(cx, 17, '#e8c56a');
      }
      g.px(10, 10, '#f0d18a');
      g.px(38, 10, '#f0d18a');
      g.px(10, 21, '#f0d18a');
      g.px(38, 21, '#f0d18a');
      for (let y = 8; y <= 22; y += 3) {
        g.px(1, y, '#e8c56a');
        g.px(46, y, '#e8c56a');
      }
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Q-182: 16x32 character renderer (farmer + four townsfolk)
// ---------------------------------------------------------------------------
// Cell layout: 16 wide x 32 tall; the figure fills rows 1..30. The sheet pass bakes the #1b1d29
// silhouette outline over every boundary pixel, so shapes are drawn to the silhouette edge and
// the interior pixels carry the three-tone shading. Shared vertical map:
//   headwear 2..7 | head 7..13 (face 8..12) | neck 13..14 | torso 14..22 | arms 15..23 |
//   legs 23..28 | boots 28..30 (dress skirt 21..27, boots peek below).
// `step`: -1 = viewer-left leg leads (frame 0), 0 = idle (frames 1/3), +1 = viewer-right leads.

function drawCharacter(g, d, dir, frame) {
  if (dir === 'left') {
    drawCharacter(mirrorCellX(g), d, 'right', frame);
    return;
  }
  const step = frame === 0 ? -1 : frame === 2 ? 1 : 0;
  if (dir === 'right') drawCharacterProfile(g, d, step);
  else drawCharacterFront(g, d, step, dir === 'up');
}

function drawCharacterFront(g, d, step, back) {
  const { skin, skinHi, skinShade, hair, hairHi, hairShade, shirt, shirtShade, shirtHi,
    pants, pantsShade, apron, apronShade, apronHi, hat, hatShade, hatHi, boot, bootHi, accent, eye, white } = d;
  const dress = d.style === 'dress';
  const longHair = d.hairStyle === 'long';

  // --- lower body: legs + boots, then (for dresses) the skirt over the legs
  if (!dress) {
    if (step === 0) {
      g.rect(4, 23, 3, 5, pants);
      g.rect(9, 23, 3, 5, pants);
      g.rect(6, 25, 1, 3, pantsShade);
      g.rect(9, 25, 1, 3, pantsShade);
      g.rect(3, 28, 4, 3, boot);
      g.rect(9, 28, 4, 3, boot);
      g.rect(4, 28, 2, 1, bootHi);
      g.rect(10, 28, 2, 1, bootHi);
    } else if (step === -1) {
      // viewer-left leg planted, right leg lifted at the knee
      g.rect(4, 23, 3, 5, pants);
      g.rect(6, 25, 1, 3, pantsShade);
      g.rect(3, 28, 4, 3, boot);
      g.rect(4, 28, 2, 1, bootHi);
      g.rect(9, 23, 3, 3, pants);
      g.rect(9, 26, 3, 1, pantsShade);
      g.rect(9, 26, 4, 3, boot);
      g.rect(10, 26, 2, 1, bootHi);
    } else {
      // viewer-right leg planted, left leg lifted at the knee
      g.rect(9, 23, 3, 5, pants);
      g.rect(9, 25, 1, 3, pantsShade);
      g.rect(9, 28, 4, 3, boot);
      g.rect(10, 28, 2, 1, bootHi);
      g.rect(4, 23, 3, 3, pants);
      g.rect(4, 26, 3, 1, pantsShade);
      g.rect(3, 26, 4, 3, boot);
      g.rect(4, 26, 2, 1, bootHi);
    }
  } else {
    // Dress: boots peek under the hem, alternating a 1px lift with the stride.
    if (step === -1) {
      g.rect(5, 27, 3, 2, pantsShade);
      g.rect(3, 28, 4, 3, boot);
      g.rect(4, 28, 2, 1, bootHi);
      g.rect(8, 27, 3, 1, pantsShade);
      g.rect(9, 27, 4, 3, boot);
      g.rect(10, 27, 2, 1, bootHi);
    } else if (step === 1) {
      g.rect(8, 27, 3, 2, pantsShade);
      g.rect(9, 28, 4, 3, boot);
      g.rect(10, 28, 2, 1, bootHi);
      g.rect(5, 27, 3, 1, pantsShade);
      g.rect(4, 27, 4, 3, boot);
      g.rect(5, 27, 2, 1, bootHi);
    } else {
      g.rect(5, 27, 3, 2, pantsShade);
      g.rect(9, 27, 3, 2, pantsShade);
      g.rect(4, 28, 4, 3, boot);
      g.rect(9, 28, 4, 3, boot);
      g.rect(5, 28, 2, 1, bootHi);
      g.rect(10, 28, 2, 1, bootHi);
    }
    g.rect(4, 21, 8, 1, shirt);
    g.rect(3, 22, 10, 5, shirt);
    g.rect(4, 27, 8, 1, shirtShade);
    g.rect(6, 23, 1, 4, shirtShade);
    g.rect(9, 23, 1, 4, shirtShade);
    g.rect(5, 22, 3, 1, shirtHi);
    g.rect(4, 26, 8, 1, shirtShade);
    if (!back) {
      g.rect(5, 21, 6, 5, apron);
      g.rect(5, 25, 6, 1, apronShade);
      g.rect(6, 22, 4, 1, apronHi);
      g.rect(7, 23, 2, 2, apronShade);
    } else {
      g.rect(6, 20, 4, 1, apronShade);
      g.rect(5, 21, 2, 2, apronShade);
      g.rect(9, 21, 2, 2, apronShade);
      g.px(7, 21, apron);
      g.px(8, 21, apron);
    }
  }
  if (longHair && !back) {
    g.rect(2, 8, 2, 12, hairShade);
    g.rect(12, 8, 2, 12, hairShade);
  }

  // --- neck (behind the collar)
  g.rect(6, 12, 4, 3, skinShade);

  // --- torso: shirt base + per-style outfit details
  g.rect(4, 14, 8, 9, shirt);
  g.rect(4, 15, 1, 7, shirtShade);
  g.rect(11, 15, 1, 7, shirtShade);
  g.rect(6, 14, 3, 1, shirtHi);
  if (!back && d.style !== 'coat') g.rect(6, 14, 4, 1, skinShade);

  if (d.style === 'overalls') {
    if (!back) {
      g.rect(5, 14, 2, 3, apron);
      g.rect(9, 14, 2, 3, apron);
      g.rect(5, 16, 6, 7, apron);
      g.rect(5, 16, 6, 1, apronHi);
      g.rect(7, 18, 2, 2, apronShade);
      g.px(5, 17, accent);
      g.px(10, 17, accent);
      g.rect(4, 22, 8, 1, boot);
      g.rect(7, 22, 2, 1, accent);
    } else {
      g.rect(5, 14, 2, 8, apron);
      g.rect(9, 14, 2, 8, apron);
      g.rect(6, 18, 4, 2, apronShade);
      g.rect(4, 22, 8, 1, boot);
      g.rect(7, 22, 2, 1, accent);
    }
  } else if (d.style === 'apron') {
    if (!back) {
      g.rect(5, 14, 1, 2, apronShade);
      g.rect(10, 14, 1, 2, apronShade);
      g.rect(5, 15, 6, 7, apron);
      g.rect(6, 15, 4, 1, apronHi);
      g.rect(7, 18, 2, 2, apronShade);
      g.rect(4, 21, 8, 1, apronShade);
      g.rect(4, 22, 8, 4, apron);
      g.rect(4, 25, 8, 1, apronShade);
      g.rect(5, 22, 2, 2, apronHi);
      g.rect(7, 24, 2, 2, apronShade);
    } else {
      g.rect(5, 14, 1, 8, apronShade);
      g.rect(10, 14, 1, 8, apronShade);
      g.rect(5, 18, 6, 1, apronShade);
      g.rect(4, 21, 8, 1, apronShade);
      g.rect(4, 22, 8, 3, apron);
      g.rect(4, 25, 8, 1, apronShade);
      g.rect(7, 21, 2, 1, apronHi);
    }
  } else if (d.style === 'dress') {
    if (!back) {
      g.rect(6, 14, 1, 2, apron);
      g.rect(9, 14, 1, 2, apron);
      g.rect(6, 16, 4, 5, apron);
      g.rect(7, 17, 2, 1, apronHi);
      g.rect(4, 20, 8, 1, shirtShade);
      g.rect(7, 20, 2, 1, apronShade);
    } else {
      g.rect(6, 14, 1, 2, apronShade);
      g.rect(9, 14, 1, 2, apronShade);
      g.rect(4, 20, 8, 1, shirtShade);
      g.rect(7, 20, 2, 1, apronShade);
    }
  } else if (d.style === 'coat') {
    g.rect(3, 14, 10, 11, shirt);
    g.rect(3, 15, 1, 9, shirtShade);
    g.rect(12, 15, 1, 9, shirtShade);
    g.rect(8, 17, 1, 7, shirtShade);
    if (!back) {
      g.rect(5, 14, 1, 3, shirtHi);
      g.rect(10, 14, 1, 3, shirtHi);
      g.rect(5, 14, 6, 2, d.scarf ?? shirtHi);
      g.rect(5, 15, 6, 1, d.scarfShade ?? shirtShade);
      g.rect(10, 16, 2, 3, d.scarfShade ?? shirtShade);
      g.px(6, 17, accent); g.px(6, 19, accent); g.px(6, 21, accent);
      g.px(9, 17, accent); g.px(9, 19, accent); g.px(9, 21, accent);
    } else {
      g.rect(5, 14, 6, 1, shirtHi);
      g.rect(6, 16, 1, 7, shirtShade);
      g.rect(9, 16, 1, 7, shirtShade);
      g.px(7, 18, accent);
      g.px(8, 20, accent);
    }
    g.rect(3, 21, 10, 1, '#1b2028');
    g.rect(7, 21, 2, 1, accent);
    g.rect(7, 23, 2, 2, shirtShade);
  }

  // --- arms (swing opposite the legs)
  const drawArm = (side) => {
    const x = side < 0 ? 1 : 12;
    const dy = side < 0 ? (step === -1 ? -1 : step === 1 ? 1 : 0) : (step === 1 ? -1 : step === -1 ? 1 : 0);
    const top = 15 + dy;
    if (d.style === 'coat') {
      g.rect(x, top, 3, 7, shirt);
      g.rect(side < 0 ? x : x + 2, top + 1, 1, 5, shirtShade);
      g.rect(x + 1, top, 1, 1, shirtHi);
      g.rect(x, top + 6, 3, 1, shirtHi);
      g.rect(x + 1, top + 7, 2, 2, skin);
      g.px(x + 1, top + 8, skinShade);
    } else {
      g.rect(x, top, 3, 4, shirt);
      g.rect(side < 0 ? x : x + 2, top + 1, 1, 3, shirtShade);
      g.rect(x + 1, top, 1, 1, shirtHi);
      if (d.rolledSleeves) {
        g.rect(x, top + 4, 3, 2, skin);
        g.rect(side < 0 ? x : x + 2, top + 4, 1, 2, skinShade);
        g.rect(x + (side < 0 ? 1 : 0), top + 6, 2, 2, skin);
        g.px(x + (side < 0 ? 1 : 2), top + 7, skinShade);
      } else {
        g.rect(x, top + 4, 3, 3, shirt);
        g.rect(side < 0 ? x : x + 2, top + 5, 1, 2, shirtShade);
        g.rect(x + 1, top + 7, 2, 2, skin);
      }
    }
  };
  drawArm(-1);
  drawArm(1);

  // --- head, hair, headwear and face
  g.rect(3, 7, 10, 7, skin);
  if (back) {
    g.rect(4, 8, 8, 5, hair);
    g.rect(4, 8, 8, 1, hairHi);
    g.rect(5, 11, 6, 2, hairShade);
  } else {
    g.px(4, 9, skinHi);
    g.rect(11, 9, 1, 4, skinShade);
    g.rect(5, 12, 6, 1, skinShade);
    g.rect(5, 9, 2, 2, eye);
    g.rect(9, 9, 2, 2, eye);
    g.px(5, 9, white);
    g.px(9, 9, white);
    g.rect(5, 8, 2, 1, hairShade);
    g.rect(9, 8, 2, 1, hairShade);
    g.px(7, 10, skinShade);
    g.px(4, 11, d.blush ?? skinHi);
    g.px(11, 11, d.blush ?? skinHi);
    g.rect(7, 12, 2, 1, '#7a3b2e');
    g.px(6, 12, skinShade);
    g.px(9, 12, skinShade);
  }

  if (longHair) {
    g.rect(2, 8, 2, 12, hair);
    g.rect(3, 10, 1, 8, hairShade);
    g.rect(12, 8, 2, 12, hair);
    g.rect(12, 10, 1, 8, hairShade);
    if (back) {
      g.rect(4, 8, 8, 10, hair);
      g.rect(5, 9, 2, 6, hairHi);
      g.rect(9, 11, 2, 6, hairShade);
    }
  }
  if (d.hairStyle === 'short') {
    g.rect(4, 7, 8, 1, hair);
    g.rect(4, 8, 1, 2, hair);
    g.rect(11, 8, 1, 2, hair);
  } else if (d.hairStyle === 'bun') {
    g.rect(4, 7, 8, 1, hair);
    g.rect(4, 8, 1, 2, hair);
    g.rect(11, 8, 1, 2, hair);
    if (back) g.rect(6, 5, 4, 3, hairShade);
  } else if (longHair) {
    g.rect(4, 7, 8, 1, hair);
    g.rect(4, 8, 1, 1, hair);
    g.rect(11, 8, 1, 1, hair);
  }

  if (d.hatStyle === 'brim') {
    g.rect(5, 2, 6, 4, hat);
    g.rect(6, 2, 4, 1, hatHi);
    g.rect(5, 5, 6, 1, hatShade);
    g.rect(2, 6, 12, 2, hat);
    g.rect(3, 7, 10, 1, hatShade);
    g.rect(3, 6, 2, 1, hatHi);
    if (d.flower && !back) {
      g.px(10, 5, d.flower);
      g.px(11, 5, d.flower);
      g.px(11, 6, accent);
    }
  } else if (d.hatStyle === 'cap') {
    g.rect(4, 2, 8, 4, hat);
    g.rect(5, 2, 6, 1, hatHi);
    g.rect(4, 5, 8, 2, hatShade);
    g.rect(3, 7, 10, 1, hat);
    g.rect(4, 7, 8, 1, hatShade);
    if (!back) {
      g.rect(7, 3, 2, 2, accent);
      g.px(7, 3, '#fff2c0');
    }
  } else if (d.hatStyle === 'kerchief') {
    g.rect(4, 2, 8, 5, hat);
    g.rect(5, 2, 6, 1, hatHi);
    g.rect(4, 5, 8, 1, hatShade);
    g.rect(11, 6, 2, 3, hatShade);
    g.px(12, 7, hat);
    g.px(5, 4, accent);
    g.px(9, 3, accent);
    g.px(8, 5, accent);
  } else {
    g.rect(4, 4, 8, 3, hair);
    g.rect(5, 4, 4, 1, hairHi);
    g.rect(4, 7, 8, 1, hairShade);
  }

  if (d.beard === 'full' && !back) {
    g.rect(5, 11, 6, 1, hair); // moustache
    g.rect(4, 12, 8, 2, hair); // jaw beard
    g.px(5, 11, hairHi);
    g.px(6, 12, hairShade);
    g.px(9, 12, hairShade);
    g.rect(6, 14, 4, 1, hairShade);
  } else if (d.beard === 'moustache' && !back) {
    g.rect(5, 11, 6, 1, hair);
    g.rect(6, 12, 4, 1, hairShade);
  }
  if (d.hairStyle === 'short' && d.hatStyle === 'none' && !back) {
    g.rect(5, 4, 4, 1, hairHi);
  }
}

function drawCharacterProfile(g, d, step) {
  const { skin, skinHi, skinShade, hair, hairHi, hairShade, shirt, shirtShade, shirtHi,
    pants, pantsShade, apron, apronShade, apronHi, hat, hatShade, hatHi, boot, bootHi, accent, eye, white } = d;
  const dress = d.style === 'dress';
  const longHair = d.hairStyle === 'long';

  // Long hair down the back.
  if (longHair) {
    g.rect(2, 8, 3, 12, hairShade);
    g.rect(3, 10, 1, 8, hair);
  }

  // --- legs + boots (profile stride)
  if (!dress) {
    if (step === 0) {
      g.rect(5, 23, 3, 5, pants);
      g.rect(8, 23, 3, 5, pants);
      g.rect(8, 25, 1, 3, pantsShade);
      g.rect(4, 28, 4, 3, boot);
      g.rect(8, 28, 4, 3, boot);
      g.rect(5, 28, 1, 1, bootHi);
      g.rect(9, 28, 2, 1, bootHi);
    } else if (step === -1) {
      g.rect(6, 23, 3, 5, pants);
      g.rect(6, 25, 1, 3, pantsShade);
      g.rect(7, 28, 4, 3, boot);
      g.rect(8, 28, 2, 1, bootHi);
      g.rect(3, 23, 3, 3, pants);
      g.rect(3, 26, 3, 1, pantsShade);
      g.rect(2, 26, 4, 3, boot);
      g.rect(3, 26, 2, 1, bootHi);
    } else {
      g.rect(5, 23, 3, 5, pants);
      g.rect(5, 25, 1, 3, pantsShade);
      g.rect(5, 28, 4, 3, boot);
      g.rect(6, 28, 2, 1, bootHi);
      g.rect(8, 23, 3, 3, pants);
      g.rect(8, 26, 3, 1, pantsShade);
      g.rect(8, 26, 4, 3, boot);
      g.rect(9, 26, 2, 1, bootHi);
    }
  } else {
    if (step === 0) {
      g.rect(5, 27, 3, 2, pantsShade);
      g.rect(8, 27, 3, 2, pantsShade);
      g.rect(4, 28, 4, 3, boot);
      g.rect(8, 28, 4, 3, boot);
      g.rect(5, 28, 1, 1, bootHi);
      g.rect(9, 28, 2, 1, bootHi);
    } else if (step === -1) {
      g.rect(6, 27, 3, 2, pantsShade);
      g.rect(7, 28, 5, 3, boot);
      g.rect(8, 28, 2, 1, bootHi);
      g.rect(3, 26, 3, 1, pantsShade);
      g.rect(2, 26, 4, 3, boot);
      g.rect(3, 26, 2, 1, bootHi);
    } else {
      g.rect(5, 27, 3, 2, pantsShade);
      g.rect(5, 28, 4, 3, boot);
      g.rect(6, 28, 2, 1, bootHi);
      g.rect(8, 26, 3, 1, pantsShade);
      g.rect(8, 26, 4, 3, boot);
      g.rect(9, 26, 2, 1, bootHi);
    }
    g.rect(4, 21, 7, 1, shirt);
    g.rect(3, 22, 9, 5, shirt);
    g.rect(4, 27, 8, 1, shirtShade);
    g.rect(8, 23, 1, 4, shirtShade);
    g.rect(5, 22, 3, 1, shirtHi);
    g.rect(4, 26, 8, 1, shirtShade);
    g.rect(8, 21, 4, 5, apron);
    g.rect(8, 25, 4, 1, apronShade);
    g.rect(9, 22, 2, 1, apronHi);
  }

  // --- neck + torso
  g.rect(6, 12, 3, 3, skinShade);
  if (d.style === 'coat') {
    g.rect(3, 14, 9, 11, shirt);
    g.rect(3, 15, 1, 9, shirtShade);
    g.rect(11, 15, 1, 9, shirtShade);
    g.rect(9, 14, 2, 3, shirtHi);
    g.rect(6, 14, 5, 2, d.scarf ?? shirtHi);
    g.rect(6, 15, 5, 1, d.scarfShade ?? shirtShade);
    g.rect(10, 16, 1, 3, d.scarfShade ?? shirtShade);
    g.px(10, 17, accent); g.px(10, 19, accent); g.px(10, 21, accent);
    g.rect(3, 21, 9, 1, '#1b2028');
    g.rect(8, 21, 2, 1, accent);
    g.rect(6, 23, 2, 2, shirtShade);
  } else {
    g.rect(4, 14, 8, 9, shirt);
    g.rect(4, 15, 1, 7, shirtShade);
    g.rect(11, 15, 1, 7, shirtShade);
    g.rect(6, 14, 3, 1, shirtHi);
    if (d.style === 'overalls') {
      g.rect(7, 14, 2, 3, apron);
      g.rect(7, 16, 5, 7, apron);
      g.rect(7, 16, 5, 1, apronHi);
      g.rect(9, 18, 2, 2, apronShade);
      g.px(9, 17, accent);
      g.rect(4, 22, 8, 1, boot);
    } else if (d.style === 'apron') {
      g.rect(8, 14, 1, 2, apronShade);
      g.rect(7, 15, 5, 7, apron);
      g.rect(8, 15, 3, 1, apronHi);
      g.rect(9, 18, 2, 2, apronShade);
      g.rect(4, 21, 8, 1, apronShade);
      g.rect(4, 22, 8, 4, apron);
      g.rect(4, 25, 8, 1, apronShade);
      g.rect(5, 22, 2, 2, apronHi);
    } else if (d.style === 'dress') {
      g.rect(8, 14, 1, 2, apron);
      g.rect(7, 16, 4, 5, apron);
      g.rect(8, 17, 2, 1, apronHi);
      g.rect(4, 20, 8, 1, shirtShade);
      g.rect(8, 20, 3, 1, apronShade);
    }
  }

  // --- near arm (swings with the stride)
  const dx = step === 1 ? 1 : step === -1 ? -1 : 0;
  const sleeveX = 5 + dx;
  const top = 15;
  if (d.style === 'coat') {
    g.rect(sleeveX, top, 3, 7, shirt);
    g.rect(sleeveX, top + 1, 1, 5, shirtShade);
    g.rect(sleeveX + 1, top, 1, 1, shirtHi);
    g.rect(sleeveX, top + 6, 3, 1, shirtHi);
    g.rect(sleeveX + 1, top + 7, 2, 2, skin);
  } else {
    g.rect(sleeveX, top, 3, 4, shirt);
    g.rect(sleeveX, top + 1, 1, 3, shirtShade);
    g.rect(sleeveX + 1, top, 1, 1, shirtHi);
    if (d.rolledSleeves) {
      g.rect(sleeveX, top + 4, 3, 2, skin);
      g.rect(sleeveX, top + 4, 1, 2, skinShade);
      g.rect(sleeveX + 1, top + 6, 2, 2, skin);
    } else {
      g.rect(sleeveX, top + 4, 3, 3, shirt);
      g.rect(sleeveX, top + 5, 1, 2, shirtShade);
      g.rect(sleeveX + 1, top + 7, 2, 2, skin);
    }
  }

  // --- head: skull, face, hair/beard, headwear
  g.rect(4, 7, 9, 7, skin);
  g.rect(11, 9, 1, 4, skinShade);
  g.rect(5, 12, 6, 1, skinShade);
  if (d.hairStyle === 'long') {
    g.rect(2, 8, 3, 3, hair);
    g.rect(3, 8, 1, 2, hairHi);
  } else if (d.hairStyle === 'short') {
    g.rect(4, 7, 3, 3, hair);
    g.rect(4, 8, 1, 1, hairHi);
  } else if (d.hairStyle === 'bun') {
    g.rect(4, 7, 3, 3, hair);
    g.rect(3, 6, 2, 2, hairShade);
  }
  g.rect(9, 9, 2, 2, eye);
  g.px(9, 9, white);
  g.rect(9, 8, 2, 1, hairShade);
  g.px(13, 10, skin);
  g.px(13, 11, skinShade);
  g.px(10, 11, d.blush ?? skinHi);
  if (d.beard === 'full') {
    g.rect(5, 11, 8, 2, hair);
    g.rect(10, 11, 3, 1, hairShade);
    g.rect(6, 13, 5, 2, hairShade);
    g.px(6, 12, hairHi);
  } else if (d.beard === 'moustache') {
    g.rect(9, 11, 4, 1, hair);
    g.rect(10, 12, 2, 1, hairShade);
  } else {
    g.rect(11, 12, 2, 1, '#7a3b2e');
    g.px(10, 12, skinShade);
  }

  if (d.hatStyle === 'brim') {
    g.rect(5, 2, 6, 4, hat);
    g.rect(6, 2, 4, 1, hatHi);
    g.rect(5, 5, 6, 1, hatShade);
    g.rect(2, 6, 13, 2, hat);
    g.rect(3, 7, 11, 1, hatShade);
    g.rect(3, 6, 2, 1, hatHi);
    if (d.flower) {
      g.px(6, 5, d.flower);
      g.px(7, 5, d.flower);
      g.px(6, 6, d.flower);
      g.px(7, 6, accent);
    }
  } else if (d.hatStyle === 'cap') {
    g.rect(4, 2, 8, 4, hat);
    g.rect(5, 2, 5, 1, hatHi);
    g.rect(4, 5, 8, 2, hatShade);
    g.rect(9, 7, 6, 1, hat);
    g.rect(9, 8, 5, 1, hatShade);
    g.rect(9, 3, 2, 2, accent);
    g.px(9, 3, '#fff2c0');
  } else if (d.hatStyle === 'kerchief') {
    g.rect(4, 2, 8, 5, hat);
    g.rect(5, 2, 5, 1, hatHi);
    g.rect(4, 5, 8, 1, hatShade);
    g.rect(2, 5, 2, 4, hatShade);
    g.rect(2, 6, 1, 3, hat);
    g.px(6, 4, accent);
    g.px(9, 3, accent);
    g.px(8, 5, accent);
  } else {
    g.rect(4, 4, 8, 3, hair);
    g.rect(5, 4, 4, 1, hairHi);
    g.rect(4, 7, 4, 1, hairShade);
    g.rect(8, 7, 1, 1, hair);
  }
  if (longHair) {
    g.rect(2, 10, 2, 10, hair);
    g.rect(2, 12, 1, 7, hairShade);
  }
}

/** Mirror-x wrapper for the left-facing rows: every character sheet mirrors the right profile. */
function mirrorCellX(g) {
  return {
    px(x, y, c) { g.px(15 - x, y, c); },
    rect(x, y, w, h, c) { g.rect(16 - x - w, y, w, h, c); },
  };
}

/**
 * Q-182: the 16x16 single-cell figure in `characters_npcs.png` (the Stage B / missing-walk-sheet
 * fallback). Uses the same character design palette as the 16x32 walk sheets so a fallback still
 * reads as the right villager: hat/hair, shaded face with sparkle eyes, outfit bib/apron hint.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {object} d one of CHARACTER_DESIGNS
 */
function villagerFigure(g, d) {
  const { skin, skinShade, hair, hairShade, shirt, shirtShade, pants, apron, apronShade, hat, hatShade, boot, accent, eye, white } = d;
  // legs + boots
  g.rect(4, 13, 3, 2, pants);
  g.rect(9, 13, 3, 2, pants);
  g.rect(4, 15, 3, 1, boot);
  g.rect(9, 15, 3, 1, boot);
  // torso + outfit hint
  g.rect(3, 8, 10, 5, shirt);
  g.rect(3, 9, 1, 4, shirtShade);
  g.rect(12, 9, 1, 4, shirtShade);
  if (d.style === 'overalls') {
    g.rect(5, 9, 6, 4, apron);
    g.rect(5, 9, 6, 1, d.apronHi ?? apron);
    g.px(5, 10, accent);
    g.px(10, 10, accent);
  } else if (d.style === 'apron') {
    g.rect(5, 9, 6, 4, apron);
    g.rect(6, 9, 4, 1, d.apronHi ?? apron);
    g.rect(4, 12, 8, 1, apronShade);
  } else if (d.style === 'coat') {
    g.rect(5, 9, 2, 5, d.apron ?? shirtShade);
    g.px(7, 10, accent);
    g.px(7, 12, accent);
    g.rect(4, 12, 8, 1, '#1b2028');
  } else {
    g.rect(6, 10, 4, 3, apron);
    g.rect(7, 11, 2, 1, d.apronHi ?? apron);
  }
  // head + face
  g.rect(4, 4, 8, 4, skin);
  g.px(11, 6, skinShade);
  g.px(11, 7, skinShade);
  g.rect(5, 5, 2, 2, eye);
  g.rect(9, 5, 2, 2, eye);
  g.px(5, 5, white);
  g.px(9, 5, white);
  g.rect(7, 7, 2, 1, '#7a3b2e');
  // hat / hair
  if (d.hatStyle === 'brim') {
    g.rect(5, 0, 6, 2, hat);
    g.rect(6, 0, 4, 1, d.hatHi ?? hat);
    g.rect(2, 2, 12, 2, hat);
    g.rect(4, 3, 8, 1, hatShade);
  } else if (d.hatStyle === 'cap') {
    g.rect(4, 0, 8, 2, hat);
    g.rect(4, 2, 8, 2, hatShade);
    g.rect(3, 4, 10, 1, hat);
    g.rect(7, 1, 2, 2, accent);
  } else if (d.hatStyle === 'kerchief') {
    g.rect(4, 0, 8, 3, hat);
    g.rect(5, 0, 6, 1, d.hatHi ?? hat);
    g.rect(4, 3, 8, 1, hatShade);
    g.px(5, 2, accent);
    g.px(9, 1, accent);
  } else {
    g.rect(4, 2, 8, 3, hair);
    g.rect(5, 2, 4, 1, d.hairHi ?? hair);
  }
  if (d.hairStyle === 'long') {
    g.rect(2, 4, 2, 7, hair);
    g.rect(12, 4, 2, 7, hair);
  }
  if (d.beard === 'full') {
    g.rect(4, 7, 8, 2, hair);
    g.px(5, 8, hairShade);
    g.px(10, 8, hairShade);
  } else if (d.beard === 'moustache') {
    g.rect(6, 7, 4, 1, hair);
  }
}

/** The 16x16 farmer fallback cell (same 16x16 layout; the design palette carries the hat/overalls). */
function farmerFigure(g, d) {
  villagerFigure(g, d);
}

/**
 * Q-173: one 32x32 monster loop frame — the detailed, scarier repaint of the Hollow monsters
 * (plus the new Wailer row and the slime fallback). Painted in 32x32 cell coordinates; the sheet
 * pass still bakes the #1b1d29 silhouette outline around each cell. Four frames per archetype.
 */
function paintMonsterFrame(g, archetype, frame) {
  const f = ((frame % 4) + 4) % 4;
  switch (archetype) {
    case 'slime': {
      // A bigger, sickly slime: wobbling dome, three asymmetric eyes, jagged mouth, a
      // half-digested bone shard and blight bubbles.
      const squash = [0, 1, 0, -1][f];
      const top = 9 + squash;
      g.rect(4 - squash, top + 3, 24 + squash * 2, 31 - (top + 3), COLORS.slimeBody);
      g.rect(8 - squash, top, 16 + squash * 2, 4, COLORS.slimeBody);
      g.rect(11, top - 3, 9, 4, COLORS.slimeBody);
      g.rect(6, top + 4, 8, 4, COLORS.slimeHi);
      g.rect(4, 27, 24, 4, '#356626');
      g.rect(22, top + 8, 5, 2, '#356626');
      g.rect(20, top + 14, 5, 1, '#356626');
      g.rect(16, top - 2, 3, 2, COLORS.slimeHi);
      g.px(7, top + 6, '#b8e89a');
      g.px(9, top + 3, '#d8f6bc');
      // three asymmetric sunken eyes with sickly yellow pinpricks
      g.rect(9, top + 7, 4, 4, '#1e3a14');
      g.rect(17, top + 8, 4, 4, '#1e3a14');
      g.rect(23, top + 12, 2, 2, '#1e3a14');
      g.px(10, top + 8, '#f2e06a'); g.px(18, top + 9, '#f2e06a'); g.px(23, top + 12, '#f2e06a');
      // jagged dark mouth with a pale fang
      g.rect(12, top + 13, 9, 2, '#1e3a14');
      g.px(13, top + 13, '#d8f6bc'); g.px(16, top + 14, '#d8f6bc'); g.px(19, top + 13, '#d8f6bc');
      // a pale bone shard and a half-digested glint
      g.rect(14, top + 16, 5, 2, '#d8d2c0');
      g.px(15, top + 17, '#f4f0e4');
      // blight bubbles
      g.rect(25, top + 4, 2, 2, '#82c95e');
      g.rect(6, top + 12, 2, 2, '#82c95e');
      g.rect(23, top + 17, 2, 2, '#82c95e');
      if (f === 2) g.px(14, top + 11, '#f2e06a');
      break;
    }
    case 'blightCrawler': {
      // A wide, many-legged blight hound: violet-black carapace with a spiny ridge, four
      // splayed legs per side, blight pustules, four burning eyes and split fanged mandibles.
      const bob = [0, -1, 0, 1][f];
      const liftA = f % 2 === 0 ? 0 : 1;
      const liftB = 1 - liftA;
      // left legs splayed well outside the carapace
      g.rect(4, 15 + bob - liftA, 4, 2, '#2b1c44'); g.rect(1, 13 + bob - liftA, 3, 2, '#22153a'); g.px(0, 12 + bob - liftA, '#5a3c88');
      g.rect(2, 19 + bob + liftB, 5, 2, '#2b1c44'); g.rect(0, 21 + bob + liftB, 2, 3, '#22153a'); g.px(0, 24 + bob + liftB, '#5a3c88');
      g.rect(4, 23 + bob - liftA, 4, 2, '#2b1c44'); g.rect(1, 25 + bob - liftA, 3, 3, '#22153a'); g.px(1, 28 + bob - liftA, '#5a3c88');
      g.rect(8, 26 + bob + liftB, 3, 2, '#2b1c44'); g.rect(6, 28 + bob + liftB, 2, 2, '#22153a');
      // right legs
      g.rect(24, 15 + bob - liftB, 4, 2, '#2b1c44'); g.rect(28, 13 + bob - liftB, 3, 2, '#22153a'); g.px(31, 12 + bob - liftB, '#5a3c88');
      g.rect(25, 19 + bob + liftA, 5, 2, '#2b1c44'); g.rect(30, 21 + bob + liftA, 2, 3, '#22153a'); g.px(31, 24 + bob + liftA, '#5a3c88');
      g.rect(24, 23 + bob - liftB, 4, 2, '#2b1c44'); g.rect(28, 25 + bob - liftB, 3, 3, '#22153a'); g.px(30, 28 + bob - liftB, '#5a3c88');
      g.rect(21, 26 + bob + liftA, 3, 2, '#2b1c44'); g.rect(24, 28 + bob + liftA, 2, 2, '#22153a');
      // carapace layers
      g.rect(8, 13 + bob, 16, 12, '#3e2a63');
      g.rect(10, 11 + bob, 12, 3, '#4a3175');
      g.rect(12, 9 + bob, 8, 3, '#5a3c88');
      g.rect(6, 17 + bob, 20, 7, '#3e2a63');
      g.rect(8, 24 + bob, 16, 3, '#261740');
      g.rect(10, 12 + bob, 8, 2, '#6a4a98');
      // dorsal spines
      for (const [sx, sy] of [[11, 7], [15, 6], [19, 7], [23, 9]]) {
        g.rect(sx, sy + bob, 2, 3, '#7a5aa8');
        g.px(sx, sy + bob, '#b294d8');
      }
      // segment seams
      for (const sx of [10, 14, 18, 22]) g.rect(sx, 16 + bob, 1, 8, '#2a1a44');
      // blight pustules
      g.rect(9, 14 + bob, 3, 2, '#d86a2e'); g.px(10, 14 + bob, '#ffe08a');
      g.rect(20, 15 + bob, 3, 2, '#d86a2e'); g.px(21, 15 + bob, '#ffe08a');
      g.rect(24, 19 + bob, 2, 2, '#f0a03c'); g.px(8, 21 + bob, '#f0a03c');
      // face: split mandibles, fangs, mouth gap
      const jaw = [1, 2, 3, 2][f];
      g.rect(9, 20 + bob, 14, 7, '#342250');
      g.rect(10, 24 + bob, 4, 3, '#4a3175'); g.rect(18, 24 + bob, 4, 3, '#4a3175');
      g.rect(14, 22 + bob, 4, 2 + jaw, '#120a20');
      g.px(11, 27 + bob, '#f4f0e4'); g.px(12, 26 + bob, '#f4f0e4');
      g.px(19, 26 + bob, '#f4f0e4'); g.px(20, 27 + bob, '#f4f0e4');
      // four burning eyes
      g.rect(8, 20 + bob, 4, 3, COLORS.crawlerEye); g.px(9, 21 + bob, '#ffe0d8');
      g.rect(20, 20 + bob, 4, 3, COLORS.crawlerEye); g.px(22, 21 + bob, '#ffe0d8');
      g.px(13, 19 + bob, '#ff7a6a'); g.px(18, 19 + bob, '#ff7a6a');
      // blight drool
      g.rect(14, 27 + bob, 1, 3, '#9ad06a');
      g.rect(17, 26 + bob, 1, 4, '#7fba5c');
      g.px(16, 29 + bob, '#c8f09a');
      break;
    }
    case 'wispLure': {
      // A cold corpse-light: jagged cyan flame tongues around a long spectral skull-face with
      // sunken slanted sockets, a needle-toothed screaming maw, cold tears and warm luring motes.
      const fl = [0, -1, -2, -1][f];
      const sway = [0, 1, 0, -1][f];
      // outer flame body
      g.rect(12, 0 + fl, 5, 4, '#5fb8cc');
      g.rect(9, 3 + fl, 9, 3, '#6fc4d8');
      g.rect(6, 6 + fl, 18, 5, '#7fd0e0');
      g.rect(4, 11 + fl, 23, 11, '#8fe0ee');
      g.rect(6, 21 + fl, 19, 4, '#6fc4d8');
      g.rect(11, 25 + fl, 9, 3, '#5fb8cc');
      // licking tongues and side wisps
      g.rect(8, 1 + fl, 2, 4, '#6fc4d8'); g.rect(14, 0 + fl, 3, 1, '#a8ecff'); g.px(20, 2 + fl, '#6fc4d8');
      g.rect(2, 9 + fl + sway, 3, 5, '#6fc4d8'); g.rect(27, 8 + fl - sway, 3, 6, '#6fc4d8');
      g.rect(3, 13 + fl, 2, 3, '#a8ecff'); g.rect(27, 12 + fl, 2, 4, '#a8ecff');
      // inner bright aura
      g.rect(8, 8 + fl, 15, 13, COLORS.wispBody);
      g.rect(10, 7 + fl, 10, 2, '#e8fbff');
      g.rect(6, 13 + fl, 19, 5, '#bff4ff');
      // curling tail wisps
      g.rect(14 + sway, 27 + fl, 4, 3, '#6fc4d8');
      g.rect(12 + sway * 2, 30 + fl, 3, 1, '#4fa8bc');
      g.rect(20 - sway, 27 + fl, 2, 3, '#5fb8cc');
      // long pale spectral mask
      g.rect(11, 8 + fl, 10, 13, '#d8f4f8');
      g.rect(13, 7 + fl, 6, 2, '#eefcff');
      g.rect(10, 11 + fl, 12, 8, '#c8ecf0');
      g.rect(11, 20 + fl, 10, 2, '#9ad8e0');
      g.rect(9, 11 + fl, 1, 7, '#7fc4d0'); g.rect(22, 11 + fl, 1, 7, '#7fc4d0');
      // slanted sunken sockets
      g.rect(11, 11 + fl, 4, 2, '#122832'); g.rect(12, 13 + fl, 3, 2, '#122832'); g.rect(13, 15 + fl, 2, 1, '#122832');
      g.rect(17, 11 + fl, 4, 2, '#122832'); g.rect(17, 13 + fl, 3, 2, '#122832'); g.rect(17, 15 + fl, 2, 1, '#122832');
      // cold pinpricks
      g.px(13, 13 + fl, '#ffffff'); g.px(18, 13 + fl, '#ffffff');
      // long needle-toothed maw
      const open = [2, 3, 4, 3][f];
      g.rect(14, 17 + fl, 4, 1, '#122832');
      g.rect(14, 18 + fl, 4, open, '#0b1a20');
      g.rect(15, 19 + fl, 2, Math.max(1, open - 1), '#1c3b44');
      g.px(14, 17 + fl, '#f4f8f8'); g.px(17, 17 + fl, '#f4f8f8');
      g.px(15, 18 + fl + open, '#f4f8f8'); g.px(16, 18 + fl + open, '#f4f8f8');
      // cold tears and cracks
      g.rect(11, 16 + fl, 1, 3, '#3f7f8f'); g.rect(20, 17 + fl, 1, 4, '#3f7f8f');
      g.px(12, 20 + fl, '#3f7f8f');
      // luring warm motes + cold sparks
      g.px(2, 5 + fl, '#fff0b0'); g.px(3, 6 + fl, '#ffffff'); g.px(29, 18 - sway, '#fff0b0'); g.px(28, 24, '#bff4ff'); g.px(5, 23 + sway, '#e8fbff');
      break;
    }
    case 'hollowed': {
      // The Hollowed: tall branch-antlered guardian, blazing slit eyes in a black face void,
      // a gaping chest cavity with pale ribs, long clawed arms and a ragged hovering hem.
      const lean = [-1, 0, 1, 0][f];
      const reach = f === 0 ? -1 : f === 2 ? 1 : 0;
      // tall branching antlers
      g.rect(9 + lean, 0, 2, 8, '#3a3330');
      g.rect(5 + lean, 2, 5, 1, '#463d38'); g.rect(4 + lean, 0, 1, 4, '#463d38'); g.px(4 + lean, 0, '#5c5048');
      g.rect(7 + lean, 4, 1, 3, '#332c29');
      g.rect(21 + lean, 0, 2, 8, '#3a3330');
      g.rect(22 + lean, 2, 5, 1, '#463d38'); g.rect(27 + lean, 0, 1, 4, '#463d38'); g.px(27 + lean, 0, '#5c5048');
      g.rect(24 + lean, 4, 1, 3, '#332c29');
      // cowl/hood
      g.rect(10 + lean, 4, 12, 9, '#2f2f39');
      g.rect(11 + lean, 3, 10, 2, '#44444f');
      g.rect(9 + lean, 7, 2, 6, '#262630'); g.rect(21 + lean, 7, 2, 6, '#262630');
      // black face void
      g.rect(12 + lean, 6, 8, 6, '#101018');
      g.rect(11 + lean, 8, 1, 4, '#1a1a22'); g.rect(20 + lean, 8, 1, 4, '#1a1a22');
      // blazing pale slit eyes
      g.rect(13 + lean, 7, 2, 3, COLORS.hollowedEye);
      g.rect(17 + lean, 7, 2, 3, COLORS.hollowedEye);
      g.rect(13 + lean, 7, 1, 1, '#ffffff'); g.rect(17 + lean, 7, 1, 1, '#ffffff');
      // vertical mouth crack
      g.rect(15 + lean, 10, 2, 3, '#050508');
      g.px(15 + lean, 11, '#9a9aac');
      // shoulders and emaciated robe torso
      g.rect(9 + lean, 12, 14, 4, '#4a4a56');
      g.rect(10 + lean, 15, 12, 9, COLORS.hollowedBody);
      g.rect(9 + lean, 13, 2, 3, '#5a5a66'); g.rect(21 + lean, 13, 2, 3, '#3a3a46');
      g.rect(11 + lean, 16, 10, 8, '#3a3a46');
      // chest cavity: hollow black with ribs and a faint ember
      g.rect(12 + lean, 16, 8, 6, '#15151d');
      g.rect(13 + lean, 17, 6, 4, '#090910');
      g.rect(14 + lean, 17, 1, 4, '#555564'); g.rect(17 + lean, 17, 1, 4, '#555564');
      g.px(15 + lean, 19, '#b8b8c8');
      // cracks
      g.rect(15 + lean, 14, 1, 2, '#262630');
      g.rect(19 + lean, 23, 1, 5, '#22222c');
      g.rect(12 + lean, 24, 1, 4, '#22222c');
      // long arms outside the torso silhouette, reaching with thin claws
      g.rect(7 + lean + reach, 13, 4, 3, '#4a4a56');
      g.rect(4 + lean + reach, 15, 4, 9, COLORS.hollowedBody);
      g.rect(3 + lean + reach, 23, 4, 5, '#353540');
      g.rect(2 + lean + reach, 27, 1, 5, '#6a6a78');
      g.rect(4 + lean + reach, 28, 1, 4, '#5a5a66');
      g.rect(6 + lean + reach, 27, 1, 5, '#6a6a78');
      g.rect(21 + lean - reach, 13, 4, 3, '#4a4a56');
      g.rect(24 + lean - reach, 15, 4, 9, COLORS.hollowedBody);
      g.rect(25 + lean - reach, 23, 4, 5, '#353540');
      g.rect(25 + lean - reach, 27, 1, 5, '#6a6a78');
      g.rect(27 + lean - reach, 28, 1, 4, '#5a5a66');
      g.rect(29 + lean - reach, 27, 1, 5, '#6a6a78');
      // ragged hem strips
      for (const [hx, hh] of [[10, 4], [13, 6], [16, 4], [19, 7], [22, 4]]) {
        g.rect(hx + lean, 28, 2, hh - 3 + (f & 1), (hx % 2 === 0) ? '#25252f' : '#30303a');
      }
      g.px(11 + lean, 30, '#454552'); g.px(20 + lean, 31, '#454552');
      break;
    }
    case 'deepDweller': {
      // Heavy plated burrower: rust chitin, glowing amber eyes, ivory tusks, huge clawed
      // forelimbs and gold/moss growths on its back.
      const bob = [0, -1, 0, -1][f];
      const armShift = f === 0 ? -1 : f === 2 ? 1 : 0;
      g.rect(6, 13 + bob, 20, 15, COLORS.dwellerBody);
      g.rect(9, 10 + bob, 14, 4, '#8a552e');
      g.rect(12, 8 + bob, 8, 3, '#9a6236');
      g.rect(7, 15 + bob, 18, 3, '#9a6236');
      g.rect(6, 24 + bob, 20, 5, '#57321c');
      g.rect(11, 27 + bob, 10, 2, '#452616');
      g.rect(12, 14 + bob, 1, 7, '#57321c');
      g.rect(18, 13 + bob, 1, 8, '#57321c');
      g.rect(9, 19 + bob, 14, 1, '#57321c');
      g.rect(9, 10 + bob, 2, 2, '#d8b544');
      g.px(10, 10 + bob, '#fff0b0');
      g.rect(19, 11 + bob, 3, 2, '#9aa8a0');
      g.px(20, 11 + bob, '#e0eae4');
      g.rect(22, 16 + bob, 2, 2, '#5f7d4a');
      g.px(23, 17 + bob, '#7fa35e');
      g.rect(10, 16 + bob, 12, 8, '#8a542e');
      g.rect(12, 15 + bob, 8, 2, '#a86a3a');
      g.rect(12, 22 + bob, 8, 2, '#2a140c');
      g.rect(14, 22 + bob, 4, 1, '#7a3a18');
      g.px(15, 23 + bob, '#ffe0a0');
      g.rect(8, 21 + bob, 4, 2, '#e8d8b0');
      g.rect(6, 18 + bob, 2, 4, '#e8d8b0');
      g.px(7, 18 + bob, '#fff4d8');
      g.rect(20, 21 + bob, 4, 2, '#e8d8b0');
      g.rect(24, 18 + bob, 2, 4, '#e8d8b0');
      g.px(24, 18 + bob, '#fff4d8');
      g.rect(11, 17 + bob, 3, 2, COLORS.dwellerEye);
      g.rect(18, 17 + bob, 3, 2, COLORS.dwellerEye);
      g.px(12, 17 + bob, '#ffe08a');
      g.px(19, 17 + bob, '#ffe08a');
      g.px(14, 16 + bob, '#ffb03a');
      g.px(17, 16 + bob, '#ffb03a');
      const lx = 2 + armShift;
      const rx = 25 - armShift;
      g.rect(lx, 16 + bob, 5, 10, '#6f4226');
      g.rect(lx, 16 + bob, 5, 2, '#a86a3a');
      g.rect(lx + 4, 18 + bob, 1, 8, '#452616');
      g.rect(lx - 1, 25 + bob, 2, 5, '#e8d8b0');
      g.rect(lx + 2, 26 + bob, 2, 4, '#d0c098');
      g.rect(lx + 5, 25 + bob, 2, 5, '#e8d8b0');
      g.rect(rx, 16 + bob, 5, 10, '#6f4226');
      g.rect(rx, 16 + bob, 5, 2, '#a86a3a');
      g.rect(rx, 18 + bob, 1, 8, '#452616');
      g.rect(rx - 1, 25 + bob, 2, 5, '#e8d8b0');
      g.rect(rx + 2, 26 + bob, 2, 4, '#d0c098');
      g.rect(rx + 5, 25 + bob, 2, 5, '#e8d8b0');
      g.rect(8, 28 + bob, 6, 3, '#57321c');
      g.rect(18, 28 + bob, 6, 3, '#57321c');
      if (f === 1 || f === 3) g.px(16, 27 + bob, '#ffb03a');
      break;
    }
    case 'wailer': {
      // Q-172/173 The Wailer: tall, emaciated, bone-pale corpse in wet rags. Stringy black hair,
      // hollow eye pits weeping black trails, a huge unhinged screaming maw with jagged teeth,
      // exposed ribcage, trailing rags and long gangly clawed arms outside the silhouette.
      const lean = [-1, 0, 1, 0][f];
      const bob = [0, -1, 0, 1][f];
      const stride = f % 2 === 0 ? 1 : -1;
      const reach = [1, 0, -1, 0][f];
      // stringy black hair hanging behind and around the skull
      g.rect(10 + lean, 2, 12, 7, '#181b24');
      g.rect(8 + lean, 5, 3, 10, '#1c202b');
      g.rect(21 + lean, 5, 3, 11, '#1c202b');
      g.rect(7 + lean, 12, 2, 7, '#252b38'); g.rect(23 + lean, 12, 2, 8, '#252b38');
      g.px(9 + lean, 3, '#242936'); g.px(22 + lean, 3, '#242936');
      // elongated pale skull-head
      g.rect(11 + lean, 1, 10, 10, '#cfc9bc');
      g.rect(12 + lean, 0, 8, 2, '#ece8dc');
      g.rect(10 + lean, 4, 1, 6, '#8f8a80'); g.rect(21 + lean, 4, 1, 6, '#8f8a80');
      g.rect(13 + lean, 8, 1, 2, '#8f8a80'); g.rect(18 + lean, 8, 1, 2, '#8f8a80');
      // hollow black eye pits + cold pinpricks
      g.rect(11 + lean, 4, 4, 3, '#07070c');
      g.rect(17 + lean, 4, 4, 3, '#07070c');
      g.px(12 + lean, 5, COLORS.wailerEye); g.px(18 + lean, 5, COLORS.wailerEye);
      // black tear tracks
      g.rect(11 + lean, 7, 1, 4, '#14141c'); g.rect(20 + lean, 7, 1, 5, '#14141c');
      g.px(12 + lean, 9, '#14141c');
      // unhinged screaming maw (opens wider on frames 1/3)
      const jaw = [2, 4, 2, 4][f];
      g.rect(13 + lean, 7, 6, 1, '#2a1218');
      g.rect(12 + lean, 8, 8, jaw, '#12070b');
      g.rect(14 + lean, 9, 4, Math.max(1, jaw - 1), '#6a1f2a');
      g.rect(15 + lean, 9, 2, 1, COLORS.wailerMaw);
      for (const tx of [13, 15, 17, 18]) g.px(tx + lean, 8, '#f4f0e4');
      for (const tx of [13, 16, 18]) g.px(tx + lean, 8 + jaw - 1, '#e0d8c8');
      // thin neck and exposed ribcage
      g.rect(14 + lean, 11, 4, 3, '#8f8a80');
      g.rect(12 + lean, 13 + bob, 8, 8, '#cfc9bc');
      g.rect(13 + lean, 14 + bob, 2, 6, '#ece8dc');
      g.rect(16 + lean, 15 + bob, 4, 1, '#7f7a72');
      g.rect(16 + lean, 17 + bob, 4, 1, '#7f7a72');
      g.rect(16 + lean, 19 + bob, 3, 1, '#7f7a72');
      g.rect(12 + lean, 19 + bob, 2, 2, '#7f7a72');
      // wet rags around the waist + trailing strips
      g.rect(9 + lean, 20 + bob, 14, 5, COLORS.wailerRag);
      g.rect(9 + lean, 20 + bob, 14, 1, '#465066');
      g.rect(13 + lean, 21 + bob, 1, 4, '#1c202b');
      g.rect(20 + lean, 21 + bob, 1, 4, '#1c202b');
      g.rect(10 + lean, 24 + bob, 2, 5, '#262b36'); g.rect(14 + lean, 24 + bob, 2, 7, '#2f3542');
      g.rect(18 + lean, 24 + bob, 3, 6, '#262b36'); g.rect(22 + lean, 24 + bob, 1, 4, '#465066');
      g.px(15 + lean, 30, '#465066');
      // thin bare legs and pale clawed feet
      g.rect(12 + lean + stride, 26 + bob, 3, 3, '#8f8a80');
      g.rect(17 + lean - stride, 26 + bob, 3, 3, '#8f8a80');
      g.rect(11 + lean + stride, 28 + bob, 2, 2, '#cfc9bc');
      g.rect(10 + lean + stride, 29 + bob, 4, 2, '#ece8dc');
      g.rect(18 + lean - stride, 28 + bob, 2, 2, '#cfc9bc');
      g.rect(18 + lean - stride, 29 + bob, 4, 2, '#ece8dc');
      // long gangly arms outside the torso, three long claws each
      g.rect(8 + lean + reach, 13 + bob, 5, 3, '#cfc9bc');
      g.rect(4 + lean + reach, 15 + bob, 4, 10, '#cfc9bc');
      g.rect(4 + lean + reach, 15 + bob, 1, 9, '#ece8dc');
      g.rect(4 + lean + reach, 24 + bob, 4, 4, '#8f8a80');
      g.rect(2 + lean + reach, 27 + bob, 1, 5, '#ece8dc');
      g.rect(4 + lean + reach, 28 + bob, 1, 4, '#e0d8cc');
      g.rect(6 + lean + reach, 27 + bob, 1, 5, '#d0c8bc');
      g.rect(19 + lean - reach, 13 + bob, 5, 3, '#cfc9bc');
      g.rect(24 + lean - reach, 15 + bob, 4, 10, '#cfc9bc');
      g.rect(27 + lean - reach, 15 + bob, 1, 9, '#ece8dc');
      g.rect(25 + lean - reach, 24 + bob, 4, 4, '#8f8a80');
      g.rect(25 + lean - reach, 27 + bob, 1, 5, '#ece8dc');
      g.rect(27 + lean - reach, 28 + bob, 1, 4, '#e0d8cc');
      g.rect(29 + lean - reach, 27 + bob, 1, 5, '#d0c8bc');
      break;
    }
    default:
      break;
  }
}

/** Q-173: detailed 16x16 monsters_items portraits (the sheet grid is unchanged at 128x64). */
function monsterPortrait(g, archetype) {
  switch (archetype) {
    case 'slime':
      g.rect(2, 6, 12, 9, COLORS.slimeBody);
      g.rect(4, 3, 8, 3, COLORS.slimeBody);
      g.rect(6, 2, 4, 2, COLORS.slimeBody);
      g.rect(4, 5, 4, 3, COLORS.slimeHi);
      g.rect(2, 13, 12, 2, '#3c7028');
      g.rect(4, 9, 2, 2, '#1e3a14');
      g.rect(10, 9, 2, 2, '#1e3a14');
      g.px(5, 9, '#f2e06a');
      g.px(11, 9, '#f2e06a');
      g.rect(7, 12, 2, 2, '#d8d2c0');
      g.px(11, 6, '#82c95e');
      g.px(12, 11, '#82c95e');
      break;
    case 'blightCrawler':
      g.rect(2, 7, 12, 6, '#3e2a63');
      g.rect(4, 5, 8, 2, '#4a3175');
      g.rect(6, 4, 4, 1, '#7a5aa8');
      g.rect(0, 11, 2, 4, '#2b1c44');
      g.rect(14, 11, 2, 4, '#2b1c44');
      g.rect(4, 13, 2, 2, '#2b1c44');
      g.rect(10, 13, 2, 2, '#2b1c44');
      g.rect(4, 9, 2, 2, COLORS.crawlerEye);
      g.rect(10, 9, 2, 2, COLORS.crawlerEye);
      g.px(5, 9, '#ffd0c8');
      g.px(11, 9, '#ffd0c8');
      g.rect(6, 7, 4, 1, '#d86a2e');
      g.rect(7, 13, 2, 2, '#140c22');
      g.px(6, 14, '#f0ece0');
      g.px(9, 14, '#f0ece0');
      g.px(7, 11, '#9ad06a');
      break;
    case 'wispLure':
      g.rect(6, 0, 4, 3, '#6fc4d8');
      g.rect(3, 3, 10, 8, COLORS.wispBody);
      g.rect(4, 11, 8, 3, '#7fd0e0');
      g.rect(8, 14, 2, 2, '#5fb8cc');
      g.rect(2, 6, 2, 3, '#6fc4d8');
      g.rect(12, 8, 2, 3, '#6fc4d8');
      g.rect(5, 4, 6, 8, '#d8f4f8');
      g.rect(6, 3, 4, 1, '#eefcff');
      g.rect(5, 5, 2, 2, '#122832');
      g.rect(9, 5, 2, 2, '#122832');
      g.px(5, 6, '#ffffff');
      g.px(9, 6, '#ffffff');
      g.rect(7, 8, 2, 3, '#122832');
      g.px(7, 8, '#f4f8f8');
      g.px(2, 5, '#fff0b0');
      g.px(13, 11, '#bff4ff');
      break;
    case 'hollowed':
      g.rect(4, 0, 1, 4, '#3a3230');
      g.rect(11, 0, 1, 4, '#3a3230');
      g.rect(3, 2, 3, 1, '#3a3230');
      g.rect(10, 2, 3, 1, '#3a3230');
      g.rect(4, 3, 8, 3, '#2f2f39');
      g.rect(5, 3, 6, 3, '#1e1e26');
      g.rect(6, 4, 2, 2, COLORS.hollowedEye);
      g.rect(9, 4, 2, 2, COLORS.hollowedEye);
      g.rect(2, 7, 12, 7, COLORS.hollowedBody);
      g.rect(4, 7, 8, 2, '#55555f');
      g.rect(6, 9, 4, 3, '#101016');
      g.rect(7, 10, 2, 1, '#8a8a98');
      g.rect(0, 9, 2, 5, COLORS.hollowedBody);
      g.rect(14, 9, 2, 5, COLORS.hollowedBody);
      g.rect(5, 14, 2, 2, '#353540');
      g.rect(9, 14, 2, 2, '#353540');
      g.px(6, 8, '#2a2a32');
      break;
    case 'deepDweller':
      g.rect(2, 6, 12, 7, COLORS.dwellerBody);
      g.rect(5, 4, 6, 2, '#8a552e');
      g.rect(3, 7, 10, 2, '#9a6236');
      g.rect(6, 7, 4, 5, '#8a542e');
      g.rect(0, 8, 3, 5, '#6f4226');
      g.rect(13, 8, 3, 5, '#6f4226');
      g.rect(1, 13, 1, 2, '#e8d8b0');
      g.rect(15, 13, 1, 2, '#e8d8b0');
      g.rect(7, 9, 2, 2, COLORS.dwellerEye);
      g.rect(10, 9, 2, 2, COLORS.dwellerEye);
      g.px(7, 9, '#ffe08a');
      g.px(10, 9, '#ffe08a');
      g.rect(8, 12, 2, 1, '#2a140c');
      g.rect(4, 5, 1, 1, '#d8b544');
      g.px(11, 5, '#9aa8a0');
      break;
    case 'wailer':
      // 16x16 portrait: tall pale corpse, stringy hair, black eye pits, gaping red maw, rags, claws.
      g.rect(4, 0, 8, 5, '#181b24');
      g.rect(2, 3, 2, 6, '#1c202b');
      g.rect(12, 3, 2, 7, '#1c202b');
      g.rect(5, 0, 6, 6, '#cfc9bc');
      g.rect(6, 0, 4, 1, '#ece8dc');
      g.rect(5, 2, 2, 2, '#07070c');
      g.rect(9, 2, 2, 2, '#07070c');
      g.px(5, 2, COLORS.wailerEye);
      g.px(9, 2, COLORS.wailerEye);
      g.px(5, 4, '#14141c');
      g.rect(6, 4, 4, 3, '#12070b');
      g.rect(7, 5, 2, 2, '#6a1f2a');
      g.px(6, 4, '#f4f0e4'); g.px(9, 4, '#f4f0e4');
      g.rect(6, 7, 4, 2, '#8f8a80');
      g.rect(5, 8, 6, 4, '#cfc9bc');
      g.rect(7, 9, 2, 2, '#7f7a72');
      g.rect(3, 10, 10, 3, COLORS.wailerRag);
      g.rect(3, 10, 10, 1, '#465066');
      g.rect(4, 13, 2, 2, '#262b36');
      g.rect(7, 13, 2, 3, '#2f3542');
      g.rect(10, 13, 2, 2, '#262b36');
      g.rect(5, 14, 2, 1, '#8f8a80');
      g.rect(9, 14, 2, 1, '#8f8a80');
      g.rect(1, 7, 2, 4, '#cfc9bc');
      g.rect(0, 11, 2, 3, '#ece8dc');
      g.rect(13, 7, 2, 4, '#cfc9bc');
      g.rect(14, 11, 2, 3, '#ece8dc');
      g.px(0, 14, '#cfc9bc'); g.px(15, 14, '#cfc9bc');
      break;
    default:
      break;
  }
}

/** The three 32x32 foliage tree variants, anchored so the trunk base meets the frame bottom. */
function foliageTree(g, variant) {
  const trunk = COLORS.trunk;
  const trunkDark = '#452b18';
  const trunkLight = '#6f4a2c';
  // Trunk + root flare (shared by all three; the canopies cover the upper trunk).
  g.rect(13, 18, 6, 12, trunk);
  g.rect(11, 28, 10, 4, trunk);
  g.rect(13, 30, 6, 2, trunk);
  g.rect(18, 20, 1, 9, trunkDark);
  g.rect(14, 22, 1, 8, trunkLight);
  g.px(12, 30, trunkLight);
  if (variant === 2) {
    // Conical pine: stacked tiers + a low skirt in the darkest canopy tone.
    const base = COLORS.canopy[2];
    const light = '#33672f';
    const hi = '#407d39';
    const dark = '#1f411d';
    const tiers = [
      [1, 6, [[15, 16], [14, 17], [13, 18], [12, 19], [11, 20], [10, 21]]],
      [7, 12, [[12, 19], [11, 20], [10, 21], [9, 22], [8, 23], [7, 24]]],
      [13, 19, [[9, 22], [8, 23], [7, 24], [6, 25], [5, 26], [4, 27], [3, 28]]],
      [20, 23, [[6, 25], [5, 26], [4, 27], [5, 26]]],
    ];
    for (const [y0, y1, spans] of tiers) {
      for (let i = 0; i < spans.length; i++) {
        const y = y0 + i;
        if (y > y1) break;
        const [x0, x1] = spans[i];
        g.rect(x0, y, x1 - x0 + 1, 1, base);
      }
    }
    // Lit edges, dark underside lines on each tier's last row, sparse branch pixels.
    for (const [y0, y1, spans] of tiers) {
      const last = Math.min(spans.length - 1, y1 - y0);
      for (let i = 0; i <= last; i++) {
        const y = y0 + i;
        const [x0, x1] = spans[i];
        if (i === last) g.rect(x0 + 1, y, x1 - x0 - 1, 1, dark);
        if ((x0 + y) % 3 === 0) g.px(x0 + 1, y, light);
        if ((x1 + y) % 4 === 0) g.px(x1 - 1, y, light);
      }
    }
    g.rect(13, 3, 3, 1, hi);
    g.rect(11, 9, 3, 1, hi);
    g.rect(9, 15, 3, 1, hi);
    g.rect(7, 21, 3, 1, light);
    g.px(14, 2, hi);
    g.px(12, 8, hi);
    g.px(10, 14, hi);
    return;
  }
  // Broadleaf variants 0 (round oak) and 1 (taller leafy crown) share a layered-blob canopy.
  const pal = variant === 0
    ? { main: COLORS.canopy[0], light: '#3d7a35', hi: '#4c9242', dark: '#254b21' }
    : { main: COLORS.canopy[1], light: '#468539', hi: '#58a04a', dark: '#2b5424' };
  const tiers = variant === 0
    ? [
        [2, 3, 10, 21],
        [4, 4, 7, 24],
        [5, 5, 5, 26],
        [6, 9, 3, 28],
        [10, 12, 2, 29],
        [13, 14, 3, 28],
        [15, 16, 5, 26],
        [17, 17, 8, 23],
        [18, 19, 11, 20],
      ]
    : [
        [0, 1, 11, 20],
        [2, 3, 8, 23],
        [4, 4, 6, 25],
        [5, 8, 4, 27],
        [9, 12, 3, 28],
        [13, 15, 4, 27],
        [16, 17, 6, 25],
        [18, 18, 9, 22],
        [19, 20, 12, 19],
      ];
  for (const [y0, y1, x0, x1] of tiers) g.rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1, pal.main);
  // Dark underside (bottom tiers) + a few dark leaf gaps deterministic per cell.
  for (const [y0, y1, x0, x1] of tiers.slice(-3)) g.rect(x0 + 1, y1, x1 - x0 - 1, 1, pal.dark);
  for (let i = 0; i < 10; i++) {
    const t = tiers[2 + (i % 5)];
    const y = t[0] + Math.floor(g.rand() * (t[1] - t[0] + 1));
    const x = t[2] + 1 + Math.floor(g.rand() * (t[3] - t[2] - 2));
    g.px(x, y, i % 3 === 0 ? pal.light : pal.dark);
  }
  // Lit upper-left clusters + a few bright leaf pixels.
  g.rect(8, 5, 5, 2, pal.light);
  g.rect(6, 7, 4, 2, pal.light);
  g.rect(7, 4, 3, 1, pal.hi);
  g.rect(11, 10, 4, 2, pal.hi);
  g.rect(5, 9, 3, 1, pal.hi);
  g.rect(17, 8, 3, 1, pal.light);
  g.rect(15, 13, 3, 2, pal.light);
  g.rect(20, 11, 2, 2, pal.hi);
  g.rect(11, 15, 3, 1, pal.light);
  g.px(9, 4, '#6bb35a');
  g.px(12, 9, '#6bb35a');
  g.px(21, 9, pal.hi);
  if (variant === 1) {
    g.rect(6, 13, 3, 2, pal.light);
    g.rect(14, 5, 3, 1, pal.light);
    g.px(8, 12, '#6bb35a');
  }
}

/** The 16x16 stump (in a 32x32 grid slot): short trunk, flared roots, pale fresh-cut top. */
function foliageStump(g) {
  const trunk = COLORS.trunk;
  g.rect(4, 6, 8, 9, trunk);
  g.rect(3, 13, 10, 2, trunk);
  g.rect(9, 7, 2, 8, '#452b18');
  g.rect(4, 5, 8, 1, '#e0be86');
  g.rect(4, 6, 8, 2, '#c9a26a');
  g.rect(6, 6, 4, 1, '#a8824e');
  g.px(5, 10, '#6f4a2c');
  g.px(5, 13, '#6f4a2c');
  g.px(11, 14, '#3a2415');
}

/**
 * Q-175: the Crash Site's Fallen Tree (32x32) — an uprooted horizontal trunk with fanned roots on
 * the left, a hollow knot, snapped branches, moss and a pale ragged torn end on the right. A
 * totally different silhouette from the upright `foliage/tree0..2` cells so players can actually
 * spot it on the road shoulder beside Vance.
 */
function foliageFallenTree(g) {
  const bark = '#8a643c';
  const barkHi = '#b08a5c';
  const barkLo = '#5a3f28';
  const barkDark = '#3f2a1a';
  const torn = '#e0be86';
  const tornLo = '#b8925a';
  // fanned roots on the left
  g.rect(2, 12, 5, 4, bark);
  g.rect(0, 15, 4, 3, bark);
  g.rect(1, 20, 6, 3, bark);
  g.rect(3, 25, 4, 4, bark);
  g.rect(6, 9, 4, 4, bark);
  g.rect(4, 6, 2, 4, barkLo);
  g.rect(0, 15, 2, 1, barkHi);
  g.rect(2, 13, 3, 1, barkHi);
  g.rect(3, 25, 3, 1, barkHi);
  g.px(1, 22, barkDark);
  g.px(4, 28, torn);
  // horizontal trunk lying across the cell
  g.rect(6, 15, 24, 10, bark);
  g.rect(6, 14, 23, 2, barkHi);
  g.rect(6, 23, 24, 3, barkLo);
  g.rect(6, 25, 24, 1, barkDark);
  // bark grooves and a hollow knot
  for (const [gx, gy, gh] of [[10, 16, 3], [15, 18, 4], [20, 16, 3], [24, 19, 4]]) {
    g.rect(gx, gy, 1, gh, barkLo);
  }
  g.rect(18, 17, 3, 3, barkDark);
  g.px(19, 18, torn);
  // ragged snapped end on the right with pale splinters
  g.rect(29, 14, 2, 11, tornLo);
  g.rect(29, 16, 3, 2, torn);
  g.rect(29, 20, 2, 3, torn);
  g.rect(28, 24, 3, 2, tornLo);
  g.px(30, 15, torn);
  g.px(31, 18, tornLo);
  g.px(31, 23, torn);
  // snapped branches rising from the trunk
  g.rect(12, 8, 3, 8, bark);
  g.rect(11, 6, 2, 4, barkHi);
  g.rect(14, 10, 3, 2, barkLo);
  g.rect(12, 4, 2, 3, tornLo);
  g.rect(21, 5, 3, 11, bark);
  g.rect(23, 3, 2, 4, barkHi);
  g.rect(19, 8, 3, 2, barkLo);
  g.rect(25, 1, 2, 3, tornLo);
  g.rect(24, 2, 2, 1, torn);
  // wind-torn leaves and moss patches
  g.rect(9, 10, 2, 2, '#4f8a4a');
  g.px(8, 11, '#6fae5c');
  g.px(11, 13, '#4f8a4a');
  g.rect(26, 8, 2, 2, '#4f8a4a');
  g.px(27, 7, '#6fae5c');
  g.rect(8, 23, 5, 2, '#5f7d4a');
  g.px(10, 22, '#7fa35e');
  // scattered earth and leaves at the roots
  g.px(4, 30, '#8a6a3f');
  g.px(16, 29, '#6fae5c');
  g.px(22, 30, '#9a7a4a');
  g.px(26, 29, '#8a6a3f');
}

// ---------------------------------------------------------------------------
// Composite frame helpers (the painters above call these)
// ---------------------------------------------------------------------------

/**
 * The mine-ore node painter: a grey rock with veins of `ore` through it (the registry's mine-ore
 * badges — copper `#c9822f`, iron `#9aa8a0`, gold `#d8b544`).
 * @param {ReturnType<PixelCanvas['cell']>} g @param {string} ore
 */
function oreNodePainter(g, ore) {
  g.rect(4, 3, 8, 3, '#7c7a76');
  g.rect(3, 6, 10, 7, '#7c7a76');
  g.rect(5, 4, 4, 2, '#9c9a95');
  g.rect(5, 7, 2, 2, ore);
  g.rect(9, 9, 2, 2, ore);
  g.rect(7, 11, 2, 1, ore);
  g.rect(4, 11, 8, 2, '#5f5d5a');
}

/**
 * The chest, closed or open (paintChest's two arms): body, trim, and the lid flat or tipped back.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {boolean} open
 */
function chestBox(g, open) {
  g.rect(2, 6, 12, 8, COLORS.chestBody);
  g.rect(2, 6, 12, 1, COLORS.chestTrim);
  if (open) {
    g.rect(3, 7, 10, 4, COLORS.chestDark);
    g.rect(2, 1, 12, 5, COLORS.chestLid);
    g.rect(2, 5, 12, 1, COLORS.chestTrim);
    g.rect(3, 2, 10, 1, '#b8834a');
  } else {
    g.rect(2, 2, 12, 5, COLORS.chestLid);
    g.rect(2, 6, 12, 1, COLORS.chestTrim);
    g.rect(3, 3, 10, 1, '#b8834a');
  }
}

/**
 * An ore chunk: a grey rock with `ore` veins (the dropped-ore debris look).
 * @param {ReturnType<PixelCanvas['cell']>} g @param {string} ore
 */
function oreChunk(g, ore) {
  g.rect(4, 5, 8, 8, '#7c7a76');
  g.rect(5, 4, 6, 2, '#7c7a76');
  g.rect(5, 6, 3, 2, '#9c9a95');
  g.rect(8, 8, 3, 2, ore);
  g.rect(5, 10, 2, 2, ore);
  g.rect(7, 6, 2, 1, ore);
}

/**
 * A cut gem: the octagon body, a table highlight, and a deep facet.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {string} body @param {string} hi
 */
function gem(g, body, hi) {
  g.rect(5, 4, 6, 2, body);
  g.rect(4, 6, 8, 5, body);
  g.rect(5, 11, 6, 2, body);
  g.rect(6, 5, 4, 2, hi);
  g.rect(5, 9, 2, 2, hi);
  g.rect(9, 9, 2, 1, body);
}

/**
 * A geode: a rounded rock split to show the crystal inside.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {string} shell @param {string} band @param {string} crystal
 */
function geode(g, shell, band, crystal) {
  g.rect(4, 4, 8, 9, shell);
  g.rect(5, 3, 6, 2, shell);
  g.rect(5, 5, 6, 7, band);
  g.rect(6, 6, 4, 5, crystal);
  g.rect(7, 6, 2, 2, '#ffffff');
  g.rect(5, 11, 6, 2, shell);
}

// ---------------------------------------------------------------------------
// Main: paint every generated sheet, write the committed PNGs
// ---------------------------------------------------------------------------

/** Cells that are full-bleed tiles or transparent overlays (no silhouette outline). */
const FULL_BLEED = new Set(['terrain', 'ground_edges', 'water_anim']);

/**
 * Q-167: the sheets the generator writes — every layout sheet whose `generated` flag is not `false`.
 * A sheet marked `generated: false` is hand-authored (e.g. an Aseprite export dropped in as a
 * 1-for-1 replacement) and is never clobbered by a re-run.
 * @returns {string[]}
 */
export function generatedSheetNames() {
  return SPRITE_SHEET_NAMES.filter((name) => SPRITE_SHEETS[name].generated !== false);
}

/**
 * Paint one sheet into its RGBA buffer and encode it. Cells sit on the sheet's `cellW`x`cellH` grid
 * (default {@link SPRITE_FRAME}) and may override their own `w`/`h` (the 16x16 stump in the 32x32
 * foliage grid).
 * @param {string} sheetName @returns {{ bytes: Buffer, width: number, height: number, painted: number }}
 */
function paintSheet(sheetName) {
  const sheet = SPRITE_SHEETS[sheetName];
  const { width, height } = spriteSheetSize(sheetName);
  const cellW = sheet.cellW ?? SPRITE_FRAME;
  const cellH = sheet.cellH ?? SPRITE_FRAME;
  const canvas = new PixelCanvas(width, height);
  let painted = 0;

  for (const [cellName, cell] of Object.entries(sheet.cells)) {
    const painter = FRAME_PAINTERS[`${sheetName}/${cellName}`];
    if (!painter) {
      throw new Error(`generate-stageb-assets: no painter for ${sheetName}/${cellName} — add one to FRAME_PAINTERS.`);
    }
    const ox = cell.col * cellW;
    const oy = cell.row * cellH;
    const cw = cell.w ?? cellW;
    const ch = cell.h ?? cellH;
    painter(canvas.cell(ox, oy, cw, ch));
    if (!FULL_BLEED.has(sheetName)) canvas.outlineSilhouette(ox, oy, cw, ch);
    painted++;
  }

  return { bytes: encodePng(width, height, canvas.rgba), width, height, painted };
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  for (const sheetName of generatedSheetNames()) {
    const { bytes, width, height, painted } = paintSheet(sheetName);
    const file = join(OUT_DIR, SPRITE_SHEETS[sheetName].file);
    writeFileSync(file, bytes);
    console.log(`wrote ${SPRITE_SHEETS[sheetName].file}: ${width}x${height}, ${painted} cells, ${bytes.length} bytes`);
  }
  console.log(`Stage B/C sheets written to ${OUT_DIR}`);
}

// Run when invoked directly (the tests import `encodePng`/`crc32` without running main).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}