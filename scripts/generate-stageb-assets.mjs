#!/usr/bin/env node
/**
 * generate-stageb-assets.mjs — Milestone 6's Stage B sprite-sheet generator: the zero-dependency
 * build step that paints the four committed 16x16 sheets into `games/harvest-hollow/assets/`.
 *
 *   node scripts/generate-stageb-assets.mjs     (or: npm run assets)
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
   * The cell proxy a frame painter receives: `px`/`rect` in local 0..15 cell coordinates, clipped to
   * the cell, plus `rand` (the seeded PRNG) for speckle.
   * @param {number} ox cell origin x @param {number} oy cell origin y
   */
  cell(ox, oy) {
    const canvas = this;
    return {
      rand: mulberry32(hashString(`${ox},${oy}`)),
      px(x, y, color) {
        if (x < 0 || y < 0 || x >= SPRITE_FRAME || y >= SPRITE_FRAME) return;
        canvas.px(ox + x, oy + y, color);
      },
      rect(x, y, w, h, color) {
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= SPRITE_FRAME || y + dy >= SPRITE_FRAME) continue;
            canvas.px(ox + x + dx, oy + y + dy, color);
          }
        }
      },
      /** Speckle `count` random pixels of `colors` across the cell (deterministic via `rand`). */
      speckle(count, colors) {
        for (let i = 0; i < count; i++) {
          const x = Math.floor(this.rand() * SPRITE_FRAME);
          const y = Math.floor(this.rand() * SPRITE_FRAME);
          this.px(x, y, colors[Math.floor(this.rand() * colors.length)]);
        }
      },
    };
  }

  /**
   * Bake the spec's outline into one sprite cell: every opaque pixel with a transparent 4-neighbour
   * becomes `#1b1d29`. Full-bleed tiles never call this — they paint their own edge shading.
   * @param {number} ox @param {number} oy
   */
  outlineSilhouette(ox, oy) {
    // Gate-2 nit 4: neighbour checks are clamped to THIS cell — anything outside the 16x16
    // counts as void, so a neighbouring sprite's opaque pixels can never "protect" this
    // sprite's edge pixels across a shared sheet border (two full-width sprites side by side
    // used to omit outline pixels on the shared edge).
    const opaque = (x, y) =>
      x >= ox &&
      y >= oy &&
      x < ox + SPRITE_FRAME &&
      y < oy + SPRITE_FRAME &&
      this.rgba[(y * this.width + x) * 4 + 3] > 0;
    const edges = [];
    for (let y = 0; y < SPRITE_FRAME; y++) {
      for (let x = 0; x < SPRITE_FRAME; x++) {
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
 * The frame painters. Each receives the cell proxy (`px`/`rect`/`speckle` in local 0..15) and paints
 * one 16x16 cell. Colours cite `COLORS` (`constants.js` L329+), the registry descriptors, and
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
  'characters_npcs/farmer': (g) => farmerFigure(g, {
    shirt: COLORS.playerShirt, pants: COLORS.playerPants, skin: COLORS.playerSkin, hat: COLORS.playerHat,
  }),
  'characters_npcs/gideon': (g) => villagerFigure(g, { shirt: '#7a3b2e', hat: '#3d2a20', skin: '#c9976b' }),
  'characters_npcs/clara': (g) => villagerFigure(g, { shirt: '#3e6b4f', hat: '#28402f', skin: '#d9ab7f' }),
  'characters_npcs/vance': (g) => villagerFigure(g, { shirt: '#33506e', hat: '#1f3247', skin: '#c4906a' }),
  'characters_npcs/marge': (g) => villagerFigure(g, { shirt: '#a06a2c', hat: '#6b4519', skin: '#d9ab7f' }),

  // --- monsters_items.png: the archetypes (row 0) --------------------------------------------
  'monsters_items/slime': (g) => {
    // The Phase 13 blob (paintMonsterArt's default arm).
    g.rect(2, 6, 12, 9, COLORS.slimeBody);
    g.rect(4, 4, 8, 2, COLORS.slimeBody);
    g.rect(4, 5, 4, 3, COLORS.slimeHi);
    g.rect(5, 9, 2, 2, '#1e3a14');
    g.rect(9, 9, 2, 2, '#1e3a14');
  },
  'monsters_items/blightCrawler': (g) => {
    // Low, wide, blighted: squat body under a ridge, red eyes, stubby legs.
    g.rect(1, 8, 14, 6, COLORS.crawlerBody);
    g.rect(3, 6, 10, 2, COLORS.crawlerBody);
    g.rect(0, 12, 2, 3, COLORS.crawlerBody);
    g.rect(14, 12, 2, 3, COLORS.crawlerBody);
    g.rect(4, 9, 2, 2, COLORS.crawlerEye);
    g.rect(10, 9, 2, 2, COLORS.crawlerEye);
    g.rect(4, 7, 8, 1, '#4a2f73');
  },
  'monsters_items/wispLure': (g) => {
    // A pale glowing orb with a dangling tail — it hovers over its shadow.
    g.rect(3, 4, 10, 7, COLORS.wispBody);
    g.rect(5, 2, 6, 2, COLORS.wispBody);
    g.rect(7, 11, 2, 3, COLORS.wispBody);
    g.rect(5, 5, 5, 4, COLORS.wispGlow);
    g.px(7, 6, '#ffffff');
  },
  'monsters_items/hollowed': (g) => {
    // Tall and hollow: a grey figure under a hood, empty white eyes, hairline cracks.
    g.rect(2, 4, 12, 11, COLORS.hollowedBody);
    g.rect(3, 1, 10, 3, COLORS.hollowedBody);
    g.rect(5, 6, 2, 2, COLORS.hollowedEye);
    g.rect(9, 6, 2, 2, COLORS.hollowedEye);
    g.rect(7, 9, 1, 4, '#2a2a32');
    g.rect(10, 11, 1, 3, '#2a2a32');
  },
  'monsters_items/deepDweller': (g) => {
    // Heavy and broad: a rust bulk under a low head, thick arms at the sides.
    g.rect(1, 6, 14, 8, COLORS.dwellerBody);
    g.rect(4, 3, 8, 3, COLORS.dwellerBody);
    g.rect(0, 8, 2, 5, COLORS.dwellerBody);
    g.rect(14, 8, 2, 5, COLORS.dwellerBody);
    g.rect(6, 4, 2, 2, COLORS.dwellerEye);
    g.rect(9, 4, 2, 2, COLORS.dwellerEye);
  },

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
};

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
 * The farmer figure at 16x16 (paintPlayerArt's palette): hat, head, shirt, pants, two eyes.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {{shirt: string, pants: string, skin: string, hat: string}} pal
 */
function farmerFigure(g, pal) {
  g.rect(4, 0, 8, 2, pal.hat); // hat crown
  g.rect(2, 2, 12, 2, pal.hat); // hat brim
  g.rect(4, 4, 8, 4, pal.skin); // head
  g.rect(5, 5, 2, 2, '#2b2018'); // eyes (facing the camera)
  g.rect(9, 5, 2, 2, '#2b2018');
  g.rect(3, 8, 10, 4, pal.shirt); // torso
  g.rect(4, 12, 8, 3, pal.pants); // legs
  g.rect(4, 15, 3, 1, '#22262e'); // boots
  g.rect(9, 15, 3, 1, '#22262e');
}

/**
 * A townsfolk figure (paintNpcArt's shape): hat, head, torso, legs — palettes are that table's.
 * @param {ReturnType<PixelCanvas['cell']>} g @param {{shirt: string, hat: string, skin: string}} pal
 */
function villagerFigure(g, pal) {
  g.rect(4, 1, 8, 3, pal.hat); // hat crown
  g.rect(2, 4, 12, 2, pal.hat); // hat brim
  g.rect(4, 6, 8, 4, pal.skin); // head
  g.rect(5, 7, 2, 2, '#2b2018'); // eyes
  g.rect(9, 7, 2, 2, '#2b2018');
  g.rect(3, 10, 10, 4, pal.shirt); // torso
  g.rect(4, 14, 3, 2, '#2f2a24'); // legs
  g.rect(9, 14, 3, 2, '#2f2a24');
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
// Main: paint every sheet, write the four committed PNGs
// ---------------------------------------------------------------------------

/** Cells that are full-bleed tiles (they paint their own edge; no silhouette outline). */
const FULL_BLEED = new Set(['terrain']);

/**
 * Paint one sheet into its RGBA buffer and encode it.
 * @param {string} sheetName @returns {{ bytes: Buffer, width: number, height: number, painted: number }}
 */
function paintSheet(sheetName) {
  const sheet = SPRITE_SHEETS[sheetName];
  const { width, height } = spriteSheetSize(sheetName);
  const canvas = new PixelCanvas(width, height);
  let painted = 0;

  for (const [cellName, cell] of Object.entries(sheet.cells)) {
    const painter = FRAME_PAINTERS[`${sheetName}/${cellName}`];
    if (!painter) {
      throw new Error(`generate-stageb-assets: no painter for ${sheetName}/${cellName} — add one to FRAME_PAINTERS.`);
    }
    const ox = cell.col * SPRITE_FRAME;
    const oy = cell.row * SPRITE_FRAME;
    painter(canvas.cell(ox, oy));
    if (!FULL_BLEED.has(sheetName)) canvas.outlineSilhouette(ox, oy);
    painted++;
  }

  return { bytes: encodePng(width, height, canvas.rgba), width, height, painted };
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  for (const sheetName of SPRITE_SHEET_NAMES) {
    const { bytes, width, height, painted } = paintSheet(sheetName);
    const file = join(OUT_DIR, SPRITE_SHEETS[sheetName].file);
    writeFileSync(file, bytes);
    console.log(`wrote ${SPRITE_SHEETS[sheetName].file}: ${width}x${height}, ${painted} cells, ${bytes.length} bytes`);
  }
  console.log(`Stage B sheets written to ${OUT_DIR}`);
}

// Run when invoked directly (the tests import `encodePng`/`crc32` without running main).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}