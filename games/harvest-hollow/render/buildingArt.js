/**
 * buildingArt.js — Q-170 exterior building facades for the unified Overworld.
 *
 * Before this pass every outdoor footprint baked as the same flat rectangle of `wallExt` planks
 * with one row of `roofExt` shingles along its top edge — square and plain, and identical whether
 * it was a farmhouse, a forge, a church or a glass greenhouse. This module paints one coherent
 * pixel-art building per footprint style directly into the baked terrain canvas at ART_TILE
 * resolution (16 px per tile), using only `ctx.fillRect` so it is Node-safe and needs no new atlas
 * sheet: the existing `terrain` cells stay as the unstyled fallback (and for the perimeter ring and
 * any footprint without a `style`).
 *
 * Every style shares the same geometry rules the tiles already follow:
 *   - the footprint rectangle (x0..x1, y0..y1) stays solid WALL with one DOOR tile;
 *   - a south-face building (door on the bottom row) puts a 2-tile roof across the top rows and the
 *     facade below it, with the door on the bottom row and the 2x2 windows in the rows under the
 *     roof eave;
 *   - a north-face building (the Diner and the Watchtower, whose doors open onto the loop lane)
 *     puts the facade at the top with the door on the top row and a 2-tile roof strip behind it at
 *     the bottom;
 *   - every lit window from the location's `litWindows` list is painted as a coherent window unit
 *     inside its rect, so the night layer's amber punch-out still lands on real panes.
 *
 * The 5x7 sign lettering is a hand-drawn bitmap font (no canvas text) so signs are pixel-crisp,
 * deterministic and identical in the headless tests.
 */
import { ART_TILE } from '../constants.js';

const T = ART_TILE;
const OUTLINE = '#2a211c';

// ---------------------------------------------------------------------------
// 5x7 pixel font for the facade sign boards (Q-170)
// ---------------------------------------------------------------------------
const FONT = Object.freeze({
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
});

const FONT_ROWS = 7;

function textWidth(text) {
  return text.length * 6 - 1;
}

// ---------------------------------------------------------------------------
// Style table: one entry per overworld building (Q-170)
// ---------------------------------------------------------------------------
const STYLES = Object.freeze({
  farmhouse: {
    roof: {
      kind: 'shingle', base: '#8f4a36', hi: '#b6654a', lo: '#5e2f24', seam: '#4a241b',
      ridge: '#c98a66', ridgeHi: '#e3b088', eave: '#5a2d22', eaveHi: '#7a402f', trim: '#5a3f28', trimHi: '#7d5a38',
    },
    wall: {
      kind: 'clapboard', base: '#e6d6b8', hi: '#f2e6cc', lo: '#d2c09e', seam: '#bda986',
      trim: '#6b4a2c', trimHi: '#8a643c', foundation: '#8a8780', fHi: '#a9a59c', fLo: '#5f5c56',
    },
    door: 'farmhouse',
    window: {
      type: 'paned', frame: '#5a3f28', frameHi: '#8a643c', mullion: '#5a3f28',
      glassLo: '#2f4658', glass: '#446378', glassHi: '#6f96ab', glint: '#b9d8e4',
      sill: '#d8c8a8', sillLo: '#a89068',
      shutters: { color: '#5f7a52', hi: '#7d9a6c', lo: '#3f5638' },
      flowers: { box: '#6b4a2c', boxHi: '#8a643c', leaves: '#4f8a3c', blossoms: ['#d9534f', '#f0e0d0', '#e8c56a'] },
    },
  },
  forge: {
    roof: {
      kind: 'slate', base: '#403b3b', hi: '#5a5352', lo: '#2a2626', seam: '#201c1c',
      ridge: '#6e6662', ridgeHi: '#8c837c', eave: '#2c2828', eaveHi: '#4a4442', trim: '#2f2b29', trimHi: '#57504b',
    },
    wall: {
      kind: 'stone', base: '#7d746a', hi: '#958a7e', lo: '#5b534b', seam: '#4a433d',
      trim: '#3a332d', trimHi: '#5a5046', foundation: '#57514b', fHi: '#7d756c', fLo: '#3a3632',
    },
    door: 'forge',
    window: {
      type: 'forge', frame: '#33353a', frameHi: '#55595c', mullion: '#33353a',
      glassLo: '#3a1f12', glass: '#c96f24', glassHi: '#f0a03c', glint: '#f7d24f',
      sill: '#6e6a63', sillLo: '#4a4641',
    },
  },
  apothecary: {
    roof: {
      kind: 'shingle', base: '#4f6b4a', hi: '#6f8f63', lo: '#354c35', seam: '#273a27',
      ridge: '#8aa878', ridgeHi: '#aec898', eave: '#2f442f', eaveHi: '#4a6645', trim: '#4a3320', trimHi: '#6f5234',
    },
    wall: {
      kind: 'plaster', base: '#e6e0c6', hi: '#f2eed9', lo: '#cbc4a4', seam: '#b3aa87',
      trim: '#3f5a3f', trimHi: '#5f7f5c', foundation: '#7d7568', fHi: '#9a9384', fLo: '#57514a',
    },
    door: 'apothecary',
    window: {
      type: 'paned', frame: '#3f5a3f', frameHi: '#5f7f5c', mullion: '#3f5a3f',
      glassLo: '#2e4a44', glass: '#3f6a5c', glassHi: '#6fa38a', glint: '#c4e8d0',
      sill: '#d8d0b0', sillLo: '#a89f7c',
      shutters: { color: '#3f5a3f', hi: '#5f7f5c', lo: '#283c28' },
      flowers: { box: '#6b4a2c', boxHi: '#8a643c', leaves: '#4f8a3c', blossoms: ['#9a6ac4', '#e8c56a', '#f0e0d0'] },
    },
  },
  diner: {
    roof: {
      kind: 'metal', base: '#2f7f7a', hi: '#4aa39c', lo: '#1f5a57', seam: '#184845',
      ridge: '#d8d0b8', ridgeHi: '#f2ead2', eave: '#1f5a57', eaveHi: '#3f8f8a', trim: '#c9c1aa', trimHi: '#e8e0c8',
    },
    wall: {
      kind: 'diner', base: '#efe4ca', hi: '#f8efd9', lo: '#d8c9a8', seam: '#c2b28e',
      trim: '#c23a2e', trimHi: '#e8dcc0', foundation: '#b8b2a0', fHi: '#e0dac8', fLo: '#7d786a',
    },
    door: 'diner',
    window: {
      type: 'shop', frame: '#e8dcc0', frameHi: '#3f8f8a', mullion: '#e8dcc0',
      glassLo: '#2f6a72', glass: '#4f8f98', glassHi: '#8fc4c8', glint: '#d8f0ee',
      sill: '#d8d0b8', sillLo: '#8f8876',
    },
  },
  watchtower: {
    roof: {
      kind: 'slate', base: '#3f4b5e', hi: '#5d6c84', lo: '#29323f', seam: '#1f2630',
      ridge: '#7d8ca4', ridgeHi: '#a6b4c8', eave: '#252d39', eaveHi: '#46546a', trim: '#2e2721', trimHi: '#55483a',
    },
    wall: {
      kind: 'stone', base: '#80858a', hi: '#9aa0a4', lo: '#5f6469', seam: '#4c5054',
      trim: '#3f3227', trimHi: '#63503f', foundation: '#5f5c58', fHi: '#85817a', fLo: '#3d3a36',
    },
    door: 'watch',
    window: {
      type: 'watch', frame: '#3a2e22', frameHi: '#5f4c39', mullion: '#3a2e22',
      glassLo: '#26323f', glass: '#3a4c5c', glassHi: '#5f7a92', glint: '#a8c4d8',
      sill: '#6e6960', sillLo: '#47433d',
    },
  },
  clinic: {
    roof: {
      kind: 'metal', base: '#4f8f86', hi: '#6fb0a6', lo: '#356b64', seam: '#285651',
      ridge: '#d6e4dc', ridgeHi: '#f2f8f4', eave: '#2a5650', eaveHi: '#4f8278', trim: '#d6e4dc', trimHi: '#f2f8f4',
    },
    wall: {
      kind: 'clapboard', base: '#e9ece4', hi: '#f6f8f2', lo: '#d4d9cf', seam: '#bcc4b8',
      trim: '#3f7f78', trimHi: '#6aa8a0', foundation: '#9aa4a4', fHi: '#bcc6c6', fLo: '#6e7878',
    },
    door: 'clinic',
    window: {
      type: 'clinic', frame: '#f2f4ee', frameHi: '#3f7f78', mullion: '#f2f4ee',
      glassLo: '#8fc4d4', glass: '#bfe0e8', glassHi: '#d8f0f4', glint: '#ffffff',
      sill: '#3f7f78', sillLo: '#285651',
      flowers: { box: '#7f9a8a', boxHi: '#a8c4b4', leaves: '#5a8a5a', blossoms: ['#f0ece0', '#e8d070', '#f0ece0'] },
    },
  },
  church: {
    roof: {
      kind: 'slate', base: '#47566b', hi: '#667a96', lo: '#2f3a4a', seam: '#232b38',
      ridge: '#8ea2bc', ridgeHi: '#b5c6da', eave: '#2b3442', eaveHi: '#4f6078', trim: '#4a3320', trimHi: '#6f5234',
    },
    wall: {
      kind: 'stone', base: '#e8e2d2', hi: '#f4efe0', lo: '#cfc7b2', seam: '#b3aa93',
      trim: '#8f8a7c', trimHi: '#b0ab9c', foundation: '#8a857a', fHi: '#aaa498', fLo: '#5f5b53',
    },
    door: 'church',
    window: {
      type: 'chapel', frame: '#8f8a7c', frameHi: '#b0ab9c', mullion: '#2a241c',
      glassLo: '#1f2740', glass: '#3a6ab0', glassHi: '#d89a2c', glint: '#fff0b0',
      sill: '#8f8a7c', sillLo: '#5f5b53',
    },
  },
  colony: {
    roof: {
      kind: 'slate', base: '#4a5c53', hi: '#6a8074', lo: '#33423b', seam: '#26322d',
      ridge: '#8fa397', ridgeHi: '#b7c9bd', eave: '#2c3933', eaveHi: '#4c5f56', trim: '#3d2f23', trimHi: '#5f4a36',
    },
    wall: {
      kind: 'colony', base: '#e2d4b6', hi: '#f0e4c8', lo: '#cdbd9a', seam: '#b3a17c',
      trim: '#4a3320', trimHi: '#6f5234', foundation: '#8a8072', fHi: '#a69a88', fLo: '#5f564c',
    },
    door: 'colony',
    window: {
      type: 'paned', frame: '#5a3f28', frameHi: '#8a643c', mullion: '#5a3f28',
      glassLo: '#2f4658', glass: '#446378', glassHi: '#6f96ab', glint: '#b9d8e4',
      sill: '#d8c8a8', sillLo: '#a89068',
      shutters: { color: '#5f7a52', hi: '#7d9a6c', lo: '#3f5638' },
      flowers: { box: '#6b4a2c', boxHi: '#8a643c', leaves: '#4f8a3c', blossoms: ['#d9534f', '#e88aa0', '#f0e0d0'] },
    },
  },
  greenhouse: {
    roof: {
      kind: 'glass', base: '#9fcac6', hi: '#c8e6e0', lo: '#7fb0b0', seam: '#e4e0cc',
      ridge: '#f0ecd8', ridgeHi: '#ffffff', eave: '#a6b39c', eaveHi: '#d8d4c0', trim: '#c9c2a8', trimHi: '#e8e2ca',
    },
    wall: {
      kind: 'glass', base: '#a9d0cc', hi: '#cfe9e4', lo: '#7fa8a8', seam: '#e4e0cc',
      trim: '#e4e0cc', trimHi: '#f6f2e2', foundation: '#a86a4a', fHi: '#c48a66', fLo: '#7a4a34',
    },
    door: 'greenhouse',
    window: {
      type: 'glasshouse', frame: '#e8e4d0', frameHi: '#f8f4e4', mullion: '#a6b39c',
      glassLo: '#7fb0b0', glass: '#a9d0cc', glassHi: '#d8f0ec', glint: '#ffffff',
      sill: '#d8d4c0', sillLo: '#8f9a86',
    },
  },
  cabin1: {
    roof: {
      kind: 'shingle', base: '#7d4a36', hi: '#9c644a', lo: '#563122', seam: '#42251a',
      ridge: '#b8825e', ridgeHi: '#d6a078', eave: '#4e2d20', eaveHi: '#704232', trim: '#3f2e20', trimHi: '#5f4832',
    },
    wall: {
      kind: 'logs', base: '#8a5f3a', hi: '#ad7d4e', lo: '#5f3f24', seam: '#3f2816',
      trim: '#4a3320', trimHi: '#6e5236', foundation: '#7d766c', fHi: '#9a9388', fLo: '#4f4a44',
    },
    door: 'cabin1',
    window: {
      type: 'paned', frame: '#5a3f28', frameHi: '#7d5a38', mullion: '#5a3f28',
      glassLo: '#3a4c5c', glass: '#4f6270', glassHi: '#7f9aa8', glint: '#d8e8ee', lamp: '#e8c56a',
      sill: '#c9b090', sillLo: '#8f7454',
      shutters: { color: '#5f7a52', hi: '#7d9a6c', lo: '#3f5638' },
      flowers: { box: '#6b4a2c', boxHi: '#8a643c', leaves: '#4f8a3c', blossoms: ['#e88aa0', '#f0e0d0'] },
    },
  },
  cabin2: {
    roof: {
      kind: 'slate', base: '#4f5a62', hi: '#6d7a84', lo: '#343d44', seam: '#242b30',
      ridge: '#8c98a2', ridgeHi: '#b7c2ca', eave: '#2c343a', eaveHi: '#48545e', trim: '#3a2c22', trimHi: '#5a4636',
    },
    wall: {
      kind: 'logs', base: '#85603f', hi: '#a67e55', lo: '#5a3f28', seam: '#3c2818',
      trim: '#4a3320', trimHi: '#6e5236', foundation: '#77726c', fHi: '#948f88', fLo: '#4c4843',
    },
    door: 'cabin2',
    window: {
      type: 'paned', frame: '#5a3f28', frameHi: '#7d5a38', mullion: '#5a3f28',
      glassLo: '#3a4c5c', glass: '#4f6270', glassHi: '#7f9aa8', glint: '#d8e8ee', lamp: '#e8c56a',
      sill: '#c9b090', sillLo: '#8f7454',
      shutters: { color: '#9a4a3a', hi: '#c0604a', lo: '#6f3026' },
    },
  },
  mill: {
    roof: {
      kind: 'shingle', base: '#5f5448', hi: '#7d7060', lo: '#40372f', seam: '#2f2822',
      ridge: '#948570', ridgeHi: '#b5a58c', eave: '#352e28', eaveHi: '#574c40', trim: '#3f2f22', trimHi: '#5f4934',
    },
    wall: {
      kind: 'planks', base: '#806e56', hi: '#a08a6e', lo: '#5e4f3c', seam: '#40342a',
      trim: '#3f2f22', trimHi: '#5f4934', foundation: '#77706a', fHi: '#948d85', fLo: '#504b46',
    },
    door: 'mill',
    window: {
      type: 'mill', frame: '#5a4a36', frameHi: '#7d6a50', mullion: '#5a4a36',
      glassLo: '#3f4f58', glass: '#5a6f7a', glassHi: '#8fa8b0', glint: '#d8e4e4',
      sill: '#8a7a62', sillLo: '#5a4d3b',
    },
  },
});

/** The style names the exterior painter understands (Q-170). */
export const BUILDING_STYLE_NAMES = Object.freeze(Object.keys(STYLES));

/** @param {string|null|undefined} style @returns {boolean} true when the facade painter owns it */
export function hasBuildingStyle(style) {
  return typeof style === 'string' && Object.prototype.hasOwnProperty.call(STYLES, style);
}

// ---------------------------------------------------------------------------
// Painter helpers: footprint-relative art-px drawing (Q-170)
// ---------------------------------------------------------------------------

function makePainter(ctx, bx, by) {
  const api = {
    ctx, bx, by, calls: 0,
    rect(x, y, w, h, color) {
      if (!(w > 0) || !(h > 0)) return;
      ctx.fillStyle = color;
      ctx.fillRect(bx + Math.round(x), by + Math.round(y), Math.round(w), Math.round(h));
      api.calls++;
    },
    px(x, y, color) { api.rect(x, y, 1, 1, color); },
  };
  api.text = (text, x, y, color) => {
    let cx = x;
    for (const ch of text) {
      const rows = FONT[ch];
      if (rows) {
        for (let ry = 0; ry < FONT_ROWS; ry++) {
          for (let rx = 0; rx < 5; rx++) if (rows[ry][rx] === '1') api.px(cx + rx, y + ry, color);
        }
      }
      cx += 6;
    }
  };
  api.board = (x, y, w, h, fill, border, hi) => {
    api.rect(x + 1, y, w - 2, h, border);
    api.rect(x, y + 1, w, h - 2, border);
    api.rect(x + 1, y + 1, w - 2, h - 2, fill);
    if (hi) api.rect(x + 1, y + 1, w - 2, 1, hi);
  };
  return api;
}

/** A centered text sign board: returns { x, y, w, h }. */
function textSign(p, cx, y, text, colors) {
  const tw = textWidth(text);
  const w = tw + 8;
  const h = FONT_ROWS + 4;
  const x = Math.round(cx - w / 2);
  p.board(x, y, w, h, colors.bg, colors.border, colors.bgHi);
  p.text(text, x + 4, y + 2, colors.fg);
  return { x, y, w, h };
}

function signBoard(p, x, y, w, h, colors) {
  p.board(x, y, w, h, colors.bg, colors.border, colors.bgHi);
  return { x, y, w, h };
}

function crossIcon(p, x, y, color, hi) {
  p.rect(x + 2, y, 3, 7, color);
  p.rect(x, y + 2, 7, 3, color);
  if (hi) p.px(x + 2, y + 1, hi);
}

function heartIcon(p, x, y, color, hi) {
  p.rect(x + 1, y, 2, 2, color);
  p.rect(x + 4, y, 2, 2, color);
  p.rect(x, y + 1, 7, 3, color);
  p.rect(x + 1, y + 4, 5, 1, color);
  p.rect(x + 2, y + 5, 3, 1, color);
  p.px(x + 3, y + 6, color);
  if (hi) p.px(x + 1, y + 1, hi);
}

function leafSprig(p, x, y, color, hi) {
  p.rect(x + 3, y + 2, 1, 5, color);
  p.px(x + 1, y + 1, color); p.px(x + 2, y + 1, hi ?? color); p.px(x + 2, y + 2, color);
  p.px(x + 4, y + 3, color); p.px(x + 5, y + 3, color); p.px(x + 5, y + 2, hi ?? color);
  p.px(x + 1, y + 4, color); p.px(x + 2, y + 4, color);
}

function paintChimney(p, x, y, w, h, c) {
  p.rect(x, y, w, h, c.body);
  for (let ry = 3; ry < h - 2; ry += 4) {
    p.rect(x, y + ry, w, 1, c.mortar);
    for (let rx = 2 + ((ry / 4) & 1) * 2; rx < w - 1; rx += 4) p.rect(x + rx, y + ry + 1, 1, 3, c.mortar);
  }
  p.rect(x, y, 1, h, c.hi);
  p.rect(x + w - 1, y, 1, h, c.lo);
  // cap + pot
  p.rect(x - 1, y, w + 2, 3, c.cap);
  p.rect(x - 1, y, w + 2, 1, c.capHi);
  p.rect(x + 2, y - 2, w - 4, 2, c.body);
  p.rect(x + 2, y - 2, w - 4, 1, c.hi);
  p.rect(x + 3, y - 2, w - 6, 1, '#1c1614');
}

function paintStoneBase(p, x, y, w, h, c) {
  p.rect(x, y, w, h, c.fHi ?? c.hi ?? c.body);
  for (let ry = 0; ry < h; ry += 3) {
    p.rect(x, y + ry, w, 1, c.seam ?? c.mortar ?? c.lo);
    const off = ((ry / 3) & 1) ? 3 : 0;
    for (let rx = off; rx < w; rx += 6) p.rect(x + rx, y + ry + 1, 1, 2, c.seam ?? c.mortar ?? c.lo);
  }
  p.rect(x, y, w, 1, c.fHi ?? c.hi ?? c.body);
  p.rect(x, y + h - 1, w, 1, c.fLo ?? c.lo);
}

// ---------------------------------------------------------------------------
// Roofs (Q-170)
// ---------------------------------------------------------------------------
function paintRoof(p, r, roof, north) {
  const { x, y, w, h } = r;
  p.rect(x, y, w, h, roof.base);
  switch (roof.kind) {
    case 'metal': {
      // standing-seam metal roof: vertical ribs, soft sheen bands, rivet rows
      p.rect(x, y + Math.floor(h / 3), w, Math.floor(h / 3), roof.hi);
      p.rect(x, y + Math.floor((h * 2) / 3), w, h - Math.floor((h * 2) / 3), roof.lo);
      for (let rx = 4; rx < w - 2; rx += 8) {
        p.rect(x + rx, y, 1, h, roof.seam);
        p.rect(x + rx + 1, y, 1, h, roof.hi);
      }
      p.rect(x, y + 12, w, 1, roof.seam);
      for (let rx = 2; rx < w - 2; rx += 8) p.px(x + rx, y + 12, roof.ridge);
      break;
    }
    case 'glass': {
      // greenhouse glass roof: pane grid with glints + leaf silhouettes
      const cols = Math.max(2, Math.round(w / 8));
      const rows = Math.max(2, Math.round(h / 8));
      const cw = w / cols;
      const ch = h / rows;
      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const px = x + Math.round(cx * cw);
          const py = y + Math.round(ry * ch);
          const pw = Math.round((cx + 1) * cw) - Math.round(cx * cw);
          const ph = Math.round((ry + 1) * ch) - Math.round(ry * ch);
          const tone = (cx + ry) % 3 === 0 ? roof.hi : (cx * 2 + ry) % 5 === 0 ? roof.lo : roof.base;
          p.rect(px + 1, py + 1, pw - 1, ph - 1, tone);
          if ((cx + ry * 2) % 3 === 0) {
            p.rect(px + 2, py + 2, Math.max(1, pw - 5), 1, roof.glint ?? '#ffffff');
            p.px(px + pw - 2, py + ph - 2, roof.hi);
          }
          if ((cx + ry) % 4 === 1) {
            p.rect(px + 3, py + ph - 3, 2, 2, '#5f9a5a');
            p.px(px + 4, py + ph - 4, '#7fb86a');
          }
        }
      }
      for (let cx = 0; cx <= cols; cx++) {
        const px = x + Math.round(cx * cw) - (cx === 0 ? 0 : 1);
        p.rect(px, y, 2, h, roof.seam);
      }
      for (let ry = 0; ry <= rows; ry++) {
        const py = y + Math.round(ry * ch) - (ry === 0 ? 0 : 1);
        p.rect(x, py, w, 2, roof.seam);
      }
      p.rect(x, y, w, 1, roof.frameHi ?? roof.seam);
      break;
    }
    case 'slate': {
      // smaller overlapping slate tiles (3px courses, 6px tiles)
      for (let cy = 0; cy < h; cy += 3) {
        const yy = y + cy;
        p.rect(x, yy, w, 1, roof.hi);
        p.rect(x, yy + 2, w, 1, roof.lo);
        const off = ((cy / 3) & 1) ? 3 : 0;
        for (let sx = x + 2 + off; sx < x + w - 1; sx += 6) {
          p.rect(sx, yy + 1, 1, 2, roof.seam);
          if (((sx - x + cy * 3) % 18) === 4) p.px(sx + 2, yy + 1, roof.hi);
        }
      }
      break;
    }
    default: {
      // cedar shake / shingle courses (4px)
      for (let cy = 0; cy < h; cy += 4) {
        const yy = y + cy;
        p.rect(x, yy, w, 1, roof.hi);
        p.rect(x, yy + 3, w, 1, roof.lo);
        const off = ((cy / 4) & 1) ? 4 : 0;
        for (let sx = x + 2 + off; sx < x + w - 1; sx += 8) {
          p.rect(sx, yy + 1, 1, 2, roof.seam);
          if (((sx - x + cy) % 16) === 5) p.px(sx + 4, yy + 2, roof.hi);
        }
      }
      break;
    }
  }
  // Ridge + eave trims, oriented by the facing side.
  if (!north) {
    p.rect(x, y, w, 3, roof.ridge);
    p.rect(x, y, w, 1, roof.ridgeHi);
    p.rect(x, y + 3, w, 1, roof.seam);
    p.rect(x, y + h - 3, w, 3, roof.eave);
    p.rect(x, y + h - 3, w, 1, roof.eaveHi);
  } else {
    p.rect(x, y, w, 3, roof.eave);
    p.rect(x, y, w, 1, roof.eaveHi);
    p.rect(x, y, w, 1, roof.seam);
    p.rect(x, y + h - 4, w, 1, roof.seam);
    p.rect(x, y + h - 3, w, 3, roof.ridge);
    p.rect(x, y + h - 1, w, 1, roof.ridgeHi);
  }
  // Bargeboards + dark silhouette edge.
  p.rect(x, y, 2, h, roof.trim);
  p.rect(x + 2, y, 1, h, roof.trimHi);
  p.rect(x + w - 2, y, 2, h, roof.trim);
  p.rect(x + w - 3, y, 1, h, roof.trimHi);
  p.rect(x, y, 1, h, OUTLINE);
  p.rect(x + w - 1, y, 1, h, OUTLINE);
  p.rect(x, y, w, 1, OUTLINE);
}

// ---------------------------------------------------------------------------
// Walls / facade cladding (Q-170)
// ---------------------------------------------------------------------------
function paintWall(p, wl, wall, kind, north) {
  const { x, y, w, h } = wl;
  p.rect(x, y, w, h, wall.base);
  switch (kind) {
    case 'clapboard': {
      for (let ry = 0; ry < h; ry += 4) {
        p.rect(x, y + ry, w, 1, wall.hi);
        p.rect(x, y + ry + 3, w, 1, wall.seam);
        for (let rx = 2 + (((ry / 4) & 1) ? 6 : 0); rx < w - 2; rx += 12) p.px(x + rx, y + ry + 2, wall.lo);
      }
      break;
    }
    case 'plaster': {
      for (let ry = 4; ry < h - 4; ry += 11) {
        for (let rx = 5 + ((ry * 3) % 9); rx < w - 6; rx += 17) {
          p.rect(x + rx, y + ry, 4, 1, wall.hi);
          p.rect(x + rx + 1, y + ry + 1, 2, 1, wall.lo);
        }
      }
      break;
    }
    case 'logs': {
      for (let ry = 0; ry < h; ry += 5) {
        p.rect(x, y + ry, w, 1, wall.hi);
        p.rect(x, y + ry + 1, w, 1, wall.base);
        p.rect(x, y + ry + 3, w, 2, wall.lo);
        p.rect(x, y + ry + 4, w, 1, wall.seam);
        for (let rx = 6 + (((ry / 5) & 1) ? 9 : 0); rx < w - 8; rx += 19) {
          p.rect(x + rx, y + ry + 1, 2, 1, wall.lo);
          p.rect(x + rx, y + ry + 2, 2, 1, wall.seam);
        }
      }
      break;
    }
    case 'stone': {
      const course = 5;
      for (let ry = 0; ry < h; ry += course) {
        p.rect(x, y + ry, w, 1, wall.hi);
        p.rect(x, y + ry + course - 1, w, 1, wall.seam);
        const off = ((ry / course) & 1) ? 4 : 0;
        for (let rx = off; rx < w - 1; rx += 9) {
          p.rect(x + rx, y + ry + 1, 1, course - 2, wall.seam);
          if (((rx + ry * 5) % 27) === 7) p.rect(x + rx + 2, y + ry + 2, 3, 1, wall.hi);
        }
      }
      break;
    }
    case 'planks': {
      for (let rx = 0; rx < w; rx += 5) {
        p.rect(x + rx, y, 1, h, wall.lo);
        p.rect(x + rx + 1, y, 1, h, wall.hi);
        for (let ry = 6 + ((rx * 3) % 11); ry < h - 4; ry += 19) p.px(x + rx + 3, y + ry, wall.seam);
      }
      for (let ry = 14; ry < h - 8; ry += 26) p.rect(x, y + ry, w, 1, wall.seam);
      break;
    }
    case 'glass': {
      // glasshouse wall: pale frame grid with leaves + terracotta pots behind the panes
      const cols = Math.max(2, Math.round(w / 12));
      const rows = Math.max(2, Math.round((h - 8) / 12));
      const cw = w / cols;
      const ch = (h - 8) / rows;
      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const px = x + Math.round(cx * cw);
          const py = y + Math.round(ry * ch);
          const pw = Math.round((cx + 1) * cw) - Math.round(cx * cw);
          const ph = Math.round((ry + 1) * ch) - Math.round(ry * ch);
          const tone = (cx * 3 + ry) % 4 === 0 ? wall.hi : (cx + ry * 2) % 5 === 0 ? wall.lo : wall.base;
          p.rect(px + 1, py + 1, pw - 1, ph - 1, tone);
          if ((cx + ry) % 2 === 0) {
            p.rect(px + 2, py + 2, Math.max(1, pw - 5), 1, wall.hi);
            p.px(px + pw - 2, py + ph - 2, '#ffffff');
          }
          if ((cx * 2 + ry) % 3 === 0) {
            const lx = px + 4 + ((cx + ry) % 2) * 3;
            const ly = py + ph - 4;
            p.rect(lx, ly - 3, 1, 4, '#4f8a4a');
            p.px(lx - 1, ly - 2, '#6fae5c');
            p.px(lx + 1, ly - 1, '#6fae5c');
            p.rect(lx - 2, ly + 1, 5, 3, '#b0704a');
            p.rect(lx - 2, ly + 1, 5, 1, '#cc8a60');
          }
        }
      }
      for (let cx = 0; cx <= cols; cx++) {
        const px = x + Math.round(cx * cw) - (cx === 0 ? 0 : 1);
        p.rect(px, y, 2, h, wall.seam);
      }
      for (let ry = 0; ry <= rows; ry++) {
        const py = y + Math.round(ry * ch) - (ry === 0 ? 0 : 1);
        p.rect(x, py, w, ry === 0 ? 2 : 2, wall.seam);
      }
      break;
    }
    case 'diner': {
      // retro diner: cream base, teal header band, chrome trims, red/cream checker strip
      p.rect(x, y, w, 4, wall.trimHi);
      p.rect(x, y + 2, w, 2, wall.seam);
      p.rect(x, y + 28, w, 2, wall.lo);
      p.rect(x, y + 30, w, 1, wall.hi);
      for (let rx = 0; rx < w; rx += 2) {
        p.px(x + rx, y + 30, wall.trimHi);
      }
      // header stripe above the shop windows
      p.rect(x, y + 4, w, 3, '#3f9a94');
      p.rect(x, y + 4, w, 1, '#6fc0b8');
      // checker band below the windows
      for (let ry = 0; ry < 8; ry += 4) {
        for (let rx = (ry === 4 ? 4 : 0); rx < w; rx += 8) {
          p.rect(x + rx, y + 64 + ry, 4, 4, wall.trim);
        }
      }
      p.rect(x, y + 72, w, 2, wall.fHi);
      p.rect(x, y + 74, w, 2, wall.fLo);
      p.rect(x, y + 76, w, h - 76, wall.trim === '#c23a2e' ? '#3f7f7a' : wall.foundation);
      p.rect(x, y + 76, w, 1, '#6fb0a6');
      break;
    }
    case 'colony': {
      // upper storey: cream plaster with timber framing; lower storey: stone with timber string course
      const split = 42;
      p.rect(x, y, w, split, wall.base);
      for (let ry = 4; ry < split - 4; ry += 11) {
        for (let rx = 5 + ((ry * 3) % 9); rx < w - 6; rx += 17) {
          p.rect(x + rx, y + ry, 4, 1, wall.hi);
          p.rect(x + rx + 1, y + ry + 1, 2, 1, wall.lo);
        }
      }
      // timber framing on the upper storey
      p.rect(x + 4, y, 4, split, wall.trim);
      p.rect(x + 5, y, 1, split, wall.trimHi);
      p.rect(x + w - 8, y, 4, split, wall.trim);
      p.rect(x + w - 8, y, 1, split, wall.trimHi);
      p.rect(x, y + 12, w, 3, wall.trim);
      p.rect(x, y + 12, w, 1, wall.trimHi);
      // diagonal braces under the eave
      for (let i = 0; i < 7; i++) {
        p.rect(x + 8 + i * 2, y + 15 + i * 2, 3, 2, wall.trim);
        p.rect(x + w - 11 - i * 2, y + 15 + i * 2, 3, 2, wall.trim);
      }
      // lower storey: stone blocks
      const ly = y + split;
      const lh = h - split;
      p.rect(x, ly, w, lh, '#8a7f6e');
      for (let ry = 0; ry < lh; ry += 5) {
        p.rect(x, ly + ry, w, 1, '#a69a86');
        p.rect(x, ly + ry + 4, w, 1, '#5f564c');
        const off = ((ry / 5) & 1) ? 4 : 0;
        for (let rx = off; rx < w - 1; rx += 9) {
          p.rect(x + rx, ly + ry + 1, 1, 3, '#5f564c');
          if (((rx + ry * 5) % 27) === 7) p.rect(x + rx + 2, ly + ry + 2, 3, 1, '#a69a86');
        }
      }
      // timber string course between the storeys
      p.rect(x, y + split - 3, w, 6, wall.trim);
      p.rect(x, y + split - 3, w, 1, wall.trimHi);
      p.rect(x, y + split + 2, w, 1, wall.fLo);
      break;
    }
    default:
      break;
  }
  // Eave shadow beneath the roof, and the dark base outline.
  if (!north) {
    p.rect(x, y, w, 3, 'rgba(24,16,12,0.28)');
  } else {
    p.rect(x, y + h - 3, w, 3, 'rgba(24,16,12,0.28)');
  }
}

// ---------------------------------------------------------------------------
// Windows (Q-170)
// ---------------------------------------------------------------------------
function paintFlowerBox(p, win, flowers, maxX) {
  const fx = Math.max(1, win.x - 1);
  const fw = Math.min(maxX - fx - 1, win.w + 2);
  if (fw < 8) return;
  const fy = win.y + win.h + 4;
  p.rect(fx, fy, fw, 5, flowers.box);
  p.rect(fx, fy, fw, 1, flowers.boxHi);
  p.rect(fx + fw - 1, fy + 1, 1, 4, flowers.boxLo ?? '#4a3320');
  for (let i = 0, k = 0; i < fw - 5; i += 3, k++) {
    const px = fx + 2 + i;
    p.rect(px, fy - 2, 2, 2, flowers.leaves);
    p.px(px + (k & 1), fy - 3, flowers.blossoms[k % flowers.blossoms.length]);
    if (k % 2 === 0) p.px(px + 1, fy - 2, flowers.leaves);
  }
}

function paintChapelWindow(p, win, cfg, maxX) {
  const { x, y, w, h } = win;
  // stone surround inside the rect
  p.rect(x, y, w, h, cfg.frame);
  p.rect(x, y, w, 2, cfg.frameHi);
  p.rect(x, y, 2, h, cfg.frameHi);
  p.rect(x + w - 2, y, 2, h, cfg.sillLo);
  const gx = x + 3;
  const gy = y + 2;
  const gw = w - 6;
  const gh = h - 5;
  const jewels = ['#3a6ab0', '#a83a4a', '#d89a2c', '#3a8a5a', '#6b4aa8', '#d87a3a'];
  const archRows = Math.max(3, Math.round(gh * 0.24));
  for (let ry = 0; ry < gh; ry++) {
    const inset = ry < archRows ? Math.ceil(((archRows - ry) * (gw * 0.22)) / archRows) : 0;
    for (let rx = inset; rx < gw - inset; rx++) {
      const edge = rx === inset || rx === gw - inset - 1 || ry === 0 || ry === gh - 1;
      const lead = (rx % 4 === 0) || (ry % 4 === 0);
      if (edge) {
        p.px(gx + rx, gy + ry, '#2a241c');
      } else if (lead) {
        p.px(gx + rx, gy + ry, '#2a241c');
      } else {
        const cell = (Math.floor(rx / 4) * 3 + Math.floor(ry / 4) * 2) % jewels.length;
        let color = jewels[cell];
        if (((rx + ry * 2) % 9) === 0) color = '#ffe8a8';
        p.px(gx + rx, gy + ry, color);
      }
    }
  }
  // stone arch outline above the glass
  for (let i = 0; i < archRows; i++) {
    const inset = Math.ceil(((archRows - i) * (gw * 0.22)) / archRows);
    p.rect(gx + inset - 1, gy + i, 1, 1, cfg.sillLo);
    p.rect(gx + gw - inset, gy + i, 1, 1, cfg.sillLo);
  }
  // sill
  const sx = Math.max(0, x - 1);
  const sw = Math.min(maxX - sx, w + 2);
  p.rect(sx, y + h, sw, 2, cfg.frameHi);
  p.rect(sx, y + h + 2, sw, 2, cfg.sillLo);
}

function paintGlasshouseWindow(p, win, cfg, maxX) {
  const { x, y, w, h } = win;
  p.rect(x, y, w, h, cfg.frame);
  p.rect(x + 1, y + 1, w - 2, h - 2, cfg.frameHi ?? cfg.glassHi);
  const gx = x + 3;
  const gy = y + 3;
  const gw = w - 6;
  const gh = h - 6;
  p.rect(gx, gy, gw, gh, cfg.glass);
  p.rect(gx, gy, gw, Math.max(2, Math.floor(gh * 0.35)), cfg.glassHi);
  p.rect(gx, gy + gh - Math.max(2, Math.floor(gh * 0.3)), gw, Math.max(2, Math.floor(gh * 0.3)), cfg.glassLo);
  // diagonal glints
  for (let i = 0; i < 6; i++) p.rect(gx + 2 + i, gy + 2 + i * 2, 2, 1, cfg.glint);
  // leafy silhouettes + blossoms inside
  const leaf = '#4f8a4a';
  const leafHi = '#7fba64';
  for (const [lx, ly, s] of [[gx + 4, gy + gh - 4, 1], [gx + 12, gy + gh - 5, -1], [gx + gw - 6, gy + gh - 4, 1], [gx + Math.floor(gw / 2), gy + 8, 1]]) {
    p.rect(lx, ly - 7, 1, 8, '#3f7040');
    for (let i = 0; i < 5; i++) {
      const yy = ly - i;
      p.px(lx - 1 - (i & 1), yy, i % 2 ? leafHi : leaf);
      p.px(lx + 1 + (i & 1), yy - 1, i % 2 ? leaf : leafHi);
    }
    p.px(lx - 2, ly - 6, '#e88aa0');
    p.px(lx + 2, ly - 4, '#e8c56a');
  }
  // frame mullions
  p.rect(x + Math.floor(w / 2) - 1, y, 2, h, cfg.frame);
  p.rect(x, y + Math.floor(h / 2) - 1, w, 2, cfg.frame);
  const sx = Math.max(0, x - 1);
  const sw = Math.min(maxX - sx, w + 2);
  p.rect(sx, y + h, sw, 2, cfg.frame);
  p.rect(sx, y + h + 2, sw, 2, cfg.sillLo);
}

function paintWindow(p, win, cfg, maxX = Infinity, opts = {}) {
  const { x, y, w, h } = win;
  if (cfg.type === 'chapel') { paintChapelWindow(p, win, cfg, maxX); return; }
  if (cfg.type === 'glasshouse') { paintGlasshouseWindow(p, win, cfg, maxX); return; }
  const dim = opts.dim === true;
  // outer frame
  p.rect(x, y, w, h, cfg.frame);
  p.rect(x + 1, y + 1, w - 2, h - 2, cfg.frameHi ?? cfg.frame);
  const gx = x + 3;
  const gy = y + 3;
  const gw = w - 6;
  const gh = h - 6;
  const gl = dim ? cfg.glassLo : cfg.glassLo;
  const gm = dim ? cfg.glassLo : cfg.glass;
  const ghc = dim ? cfg.glass : cfg.glassHi;
  p.rect(gx, gy, gw, gh, gm);
  p.rect(gx, gy, gw, Math.max(2, Math.floor(gh * 0.3)), ghc);
  p.rect(gx, gy + gh - Math.max(2, Math.floor(gh * 0.28)), gw, Math.max(2, Math.floor(gh * 0.28)), gl);
  switch (cfg.type) {
    case 'shop': {
      // diner window: blinds on top, red booth back + pendant lamp + strong reflections
      for (let i = 0; i < 4; i++) p.rect(gx, gy + i * 2, gw, 1, cfg.frame);
      p.rect(gx + 3, gy + 10, 6, 8, '#9a3b32');
      p.rect(gx + 3, gy + 10, 6, 1, '#c25a4c');
      p.rect(gx + gw - 11, gy + 11, 6, 7, '#8a332b');
      p.rect(gx + 4, gy + 7, 2, 2, '#ffe8a0');
      p.px(gx + 5, gy + 9, '#f7d24f');
      p.rect(gx + gw - 12, gy + 8, 2, 2, '#ffe8a0');
      for (let i = 0; i < 5; i++) p.rect(gx + 4 + i, gy + gh - 7 - i, 2, 1, cfg.glint);
      break;
    }
    case 'forge': {
      // blacksmith window: dark iron panes lit by furnace glow from below
      p.rect(gx, gy, gw, Math.floor(gh * 0.35), '#2a1810');
      const warm = (dy, color) => p.rect(gx + 1, gy + Math.floor(gh * 0.45) + dy, gw - 2, 2, color);
      warm(0, cfg.glass);
      warm(3, cfg.glassHi);
      warm(6, cfg.glint);
      p.rect(gx + Math.floor(gw / 2) - 5, gy + gh - 6, 10, 4, cfg.glassHi);
      p.rect(gx + Math.floor(gw / 2) - 3, gy + gh - 4, 6, 2, '#fff0b0');
      p.px(gx + 5, gy + 8, cfg.glassHi);
      p.px(gx + gw - 7, gy + 6, cfg.glass);
      for (let i = 0; i < 4; i++) p.rect(gx + gw - 4 - i, gy + gh - 4 - i * 2, 2, 1, cfg.glint);
      break;
    }
    case 'clinic': {
      // clean aqua panes with a bright glint and a small cross decal in the top pane
      for (let i = 0; i < 6; i++) p.rect(gx + 3 + i, gy + 2 + i, 2, 1, cfg.glint);
      p.rect(gx + gw - 8, gy + 8, 1, 3, '#d9534f');
      p.rect(gx + gw - 9, gy + 9, 3, 1, '#d9534f');
      p.rect(gx, gy + Math.floor(gh / 2) - 1, gw, 2, cfg.frame);
      p.rect(gx + Math.floor(gw / 2) - 1, gy, 2, gh, cfg.frame);
      break;
    }
    case 'watch': {
      // heavy timber lattice with small iron studs
      p.rect(gx, gy + Math.floor(gh / 2) - 1, gw, 2, cfg.mullion);
      p.rect(gx + Math.floor(gw / 2) - 1, gy, 2, gh, cfg.mullion);
      for (let i = 0; i < 4; i++) {
        p.px(gx + 2 + i * 7, gy + 2, cfg.frameHi);
        p.px(gx + 2 + i * 7, gy + gh - 3, cfg.frameHi);
      }
      p.rect(gx + 3, gy + 3, 5, 1, cfg.glint);
      p.rect(gx + gw - 8, gy + gh - 7, 4, 1, cfg.glint);
      break;
    }
    case 'mill': {
      // dusty multi-pane mill window: 2x3 small panes + flour dust on the bottom rail
      for (let c = 1; c < 3; c++) p.rect(gx + Math.round((gw * c) / 3) - 1, gy, 2, gh, cfg.mullion);
      p.rect(gx, gy + Math.floor(gh / 2) - 1, gw, 2, cfg.mullion);
      p.rect(gx + 2, gy + 2, 4, 1, cfg.glint);
      p.rect(gx + gw - 7, gy + 8, 4, 1, cfg.glint);
      p.rect(gx + 2, gy + gh - 4, gw - 4, 2, '#cfc4a8');
      p.px(gx + 6, gy + gh - 4, '#e8e0d0');
      p.px(gx + gw - 9, gy + gh - 3, '#e8e0d0');
      break;
    }
    default: {
      // paned sash window
      for (let i = 0; i < 5; i++) p.rect(gx + 3 + i, gy + 2 + i, 2, 1, cfg.glint);
      p.rect(gx + Math.floor(gw / 2) - 1, gy, 2, gh, cfg.mullion);
      p.rect(gx, gy + Math.floor(gh / 2) - 1, gw, 2, cfg.mullion);
      if (cfg.lamp) {
        p.rect(gx + 3, gy + gh - 7, 3, 4, cfg.lamp);
        p.px(gx + 4, gy + gh - 8, '#fff0b0');
      }
      break;
    }
  }
  // shutters (outside the lit rect, so they stay dark at night)
  if (cfg.shutters) {
    const sh = cfg.shutters;
    const drawShutter = (sx, sy, sw, shh) => {
      p.rect(sx, sy, sw, shh, sh.color);
      p.rect(sx, sy, sw, 1, sh.hi);
      p.rect(sx + sw - 1, sy, 1, shh, sh.lo);
      for (let ry = 3; ry < shh - 2; ry += 4) p.rect(sx + 1, sy + ry, sw - 2, 1, sh.lo);
    };
    if (x - 5 >= 0 && !opts.noShutters) drawShutter(x - 5, y, 4, h);
    if (x + w + 5 <= maxX && !opts.noShutters) drawShutter(x + w + 1, y, 4, h);
  }
  // sill
  const sx = Math.max(0, x - 1);
  const sw = Math.min(maxX - sx, w + 2);
  p.rect(sx, y + h, sw, 2, cfg.sill);
  p.rect(sx, y + h + 2, sw, 2, cfg.sillLo);
  if (cfg.flowers) paintFlowerBox(p, win, cfg.flowers, Math.max(maxX, x + w + 2));
}

// ---------------------------------------------------------------------------
// Doors (Q-170)
// ---------------------------------------------------------------------------
function paintDoor(p, door, kind, ctxInfo) {
  const { x, y } = door;
  const { bw, north } = ctxInfo;
  const stone = '#9a978e';
  const stoneHi = '#b8b4ac';
  const stoneLo = '#6e6b64';
  switch (kind) {
    case 'farmhouse': {
      p.rect(x, y, 16, 16, '#5a3f28');
      p.rect(x + 1, y + 1, 14, 15, '#4a3420');
      p.rect(x + 2, y + 2, 12, 14, '#9a6438');
      p.rect(x + 2, y + 2, 12, 1, '#b8804e');
      p.rect(x + 4, y + 2, 1, 14, '#7d4f2a');
      p.rect(x + 11, y + 2, 1, 14, '#7d4f2a');
      p.rect(x + 5, y + 4, 6, 4, '#d8c8a8');
      p.rect(x + 5, y + 4, 6, 1, '#f0e4c8');
      p.rect(x + 5, y + 5, 2, 3, '#8fb4c8');
      p.rect(x + 9, y + 5, 2, 3, '#8fb4c8');
      p.rect(x + 5, y + 10, 6, 4, '#7d4f2a');
      p.rect(x + 6, y + 11, 4, 2, '#9a6438');
      p.rect(x + 11, y + 8, 2, 2, '#e8c56a');
      p.px(x + 11, y + 8, '#fff0b0');
      p.rect(x + 1, y + 15, 14, 1, '#3d2a1b');
      break;
    }
    case 'forge': {
      // stone surround + iron-strapped oak door
      p.rect(Math.max(0, x - 1), y - 1, 18, 17, stoneLo);
      p.rect(x, y, 16, 16, '#2f2a26');
      p.rect(x + 2, y + 2, 12, 14, '#5a3c22');
      p.rect(x + 2, y + 2, 12, 1, '#7d5a38');
      p.rect(x + 2, y + 5, 12, 2, '#3a3d40');
      p.rect(x + 2, y + 11, 12, 2, '#3a3d40');
      p.rect(x + 2, y + 5, 12, 1, '#777c80');
      p.rect(x + 3, y + 2, 2, 14, '#4a2f1a');
      p.rect(x + 11, y + 2, 2, 14, '#4a2f1a');
      p.rect(x + 5, y + 7, 6, 3, '#1c1614');
      p.rect(x + 6, y + 8, 1, 1, '#c96f24');
      p.rect(x + 9, y + 8, 1, 1, '#c96f24');
      p.rect(x + 10, y + 10, 2, 2, '#e8c56a');
      for (const [rx, ry] of [[3, 5], [12, 5], [3, 11], [12, 11]]) p.px(x + rx, y + ry, '#b8b4ac');
      break;
    }
    case 'apothecary': {
      p.rect(x, y, 16, 16, '#3f5a3f');
      p.rect(x + 1, y + 1, 14, 15, '#2c3f2c');
      p.rect(x + 2, y + 2, 12, 14, '#5f7d58');
      p.rect(x + 2, y + 2, 12, 1, '#7fa072');
      p.rect(x + 4, y + 4, 8, 4, '#446048');
      p.rect(x + 5, y + 5, 6, 2, '#8fb4a8');
      p.rect(x + 5, y + 5, 2, 1, '#c8e4d8');
      p.rect(x + 4, y + 10, 8, 4, '#446048');
      p.rect(x + 5, y + 11, 6, 2, '#5f7d58');
      p.rect(x + 11, y + 8, 2, 2, '#e8c56a');
      p.px(x + 11, y + 8, '#fff0b0');
      p.rect(x + 1, y + 15, 14, 1, '#1f2e1f');
      break;
    }
    case 'diner': {
      // glass front door: chrome frame, teal glass, red push bar
      p.rect(x, y, 16, 16, '#c9c1aa');
      p.rect(x + 1, y + 1, 14, 15, '#2f7f7a');
      p.rect(x + 2, y + 2, 12, 14, '#e8dcc0');
      p.rect(x + 3, y + 3, 10, 9, '#3f8f98');
      p.rect(x + 3, y + 3, 10, 3, '#8fc4c8');
      p.rect(x + 3, y + 3, 10, 1, '#d8f0ee');
      p.rect(x + 4, y + 5, 2, 1, '#ffffff');
      p.rect(x + 8, y + 7, 4, 1, '#d8f0ee');
      p.rect(x + 7, y + 3, 1, 9, '#e8dcc0');
      p.rect(x + 2, y + 12, 12, 2, '#c23a2e');
      p.rect(x + 2, y + 12, 12, 1, '#e0604f');
      p.rect(x + 3, y + 14, 10, 1, '#8f8876');
      break;
    }
    case 'watch': {
      // arched stone doorway + heavy ironbound door
      p.rect(x, y, 16, 16, stoneLo);
      p.rect(x + 1, y + 1, 14, 15, stone);
      p.rect(x + 1, y + 1, 14, 2, stoneHi);
      p.rect(x + 2, y + 2, 12, 14, '#3a2a1c');
      p.rect(x + 3, y + 4, 10, 12, '#5a3c22');
      p.rect(x + 3, y + 4, 10, 1, '#7d5a38');
      for (let ry = 5; ry < 15; ry += 1) p.rect(x + (ry % 3 === 0 ? 3 : 4), y + ry, 8, 1, ry === 5 ? '#6a4a2c' : '#4a2f1a');
      p.rect(x + 3, y + 6, 10, 2, '#3a3d40');
      p.rect(x + 3, y + 12, 10, 2, '#3a3d40');
      p.rect(x + 3, y + 6, 10, 1, '#777c80');
      p.rect(x + 5, y + 8, 6, 3, '#1c1614');
      p.rect(x + 6, y + 9, 1, 1, '#8fa8b0');
      p.rect(x + 8, y + 9, 1, 1, '#f2c14e');
      p.rect(x + 10, y + 9, 2, 2, '#e8c56a');
      p.rect(x + 1, y + 15, 14, 1, '#23272c');
      break;
    }
    case 'clinic': {
      p.rect(x, y, 16, 16, '#f2f4ee');
      p.rect(x + 1, y + 1, 14, 15, '#3f7f78');
      p.rect(x + 2, y + 2, 12, 14, '#e4ece6');
      p.rect(x + 3, y + 3, 10, 9, '#bfe0e8');
      p.rect(x + 3, y + 3, 10, 3, '#e4f6f8');
      p.rect(x + 4, y + 5, 2, 1, '#ffffff');
      p.rect(x + 8, y + 7, 4, 1, '#f6fefe');
      p.rect(x + 7, y + 3, 1, 9, '#f2f4ee');
      p.rect(x + 10, y + 10, 1, 3, '#c23a2e');
      p.rect(x + 9, y + 11, 3, 1, '#c23a2e');
      p.rect(x + 4, y + 13, 8, 2, '#c9d6d6');
      p.rect(x + 11, y + 9, 2, 1, '#e8c56a');
      break;
    }
    case 'church': {
      // stone arch + oak double doors
      const hoodY = Math.max(0, y - 4);
      p.rect(x - 1, hoodY, 18, 16 + (y - hoodY), stone);
      p.rect(x - 1, hoodY, 18, 2, stoneHi);
      p.rect(x - 1, hoodY, 1, 16 + (y - hoodY), stoneHi);
      p.rect(x + 16, hoodY, 1, 16 + (y - hoodY), stoneLo);
      p.rect(x + 1, y + 1, 14, 15, '#2f2116');
      // arched leaf: narrower at the top
      p.rect(x + 5, y + 1, 6, 2, '#6a4426');
      p.rect(x + 4, y + 3, 8, 2, '#6a4426');
      p.rect(x + 3, y + 5, 10, 11, '#6a4426');
      p.rect(x + 5, y + 1, 1, 15, '#8f6238');
      p.rect(x + 3, y + 5, 1, 11, '#8f6238');
      p.rect(x + 8, y + 3, 1, 13, '#2f2116');
      p.rect(x + 4, y + 7, 3, 3, '#4c2f18');
      p.rect(x + 9, y + 7, 3, 3, '#4c2f18');
      p.rect(x + 4, y + 11, 3, 4, '#4c2f18');
      p.rect(x + 9, y + 11, 3, 4, '#4c2f18');
      p.rect(x + 6, y + 9, 1, 2, '#e8c56a');
      p.rect(x + 9, y + 9, 1, 2, '#e8c56a');
      p.rect(x + 1, y + 15, 14, 1, OUTLINE);
      break;
    }
    case 'colony': {
      // tall green double doors with a glazed transom
      p.rect(x, y, 16, 16, '#4a3320');
      p.rect(x + 1, y + 1, 14, 15, '#2f2116');
      p.rect(x + 2, y + 2, 5, 7, '#3f5a4a');
      p.rect(x + 9, y + 2, 5, 7, '#3f5a4a');
      p.rect(x + 2, y + 2, 5, 1, '#5f7f68');
      p.rect(x + 9, y + 2, 5, 1, '#5f7f68');
      p.rect(x + 3, y + 4, 3, 4, '#8fb4a8');
      p.rect(x + 10, y + 4, 3, 4, '#8fb4a8');
      p.rect(x + 3, y + 4, 1, 1, '#d8f0e4');
      p.rect(x + 10, y + 4, 1, 1, '#d8f0e4');
      p.rect(x + 2, y + 10, 5, 4, '#365040');
      p.rect(x + 9, y + 10, 5, 4, '#365040');
      p.rect(x + 7, y + 8, 1, 2, '#e8c56a');
      p.rect(x + 8, y + 8, 1, 2, '#e8c56a');
      p.rect(x + 2, y + 2, 12, 1, '#e8dcc0');
      p.rect(x + 1, y + 15, 14, 1, OUTLINE);
      break;
    }
    case 'greenhouse': {
      // pale frame glass door with a leafy pane
      p.rect(x, y, 16, 16, '#e8e4d0');
      p.rect(x + 1, y + 1, 14, 15, '#a6b39c');
      p.rect(x + 2, y + 2, 12, 14, '#d8d4c0');
      p.rect(x + 3, y + 3, 10, 9, '#a9d0cc');
      p.rect(x + 3, y + 3, 10, 3, '#d8f0ec');
      p.rect(x + 4, y + 8, 1, 4, '#4f8a4a');
      p.px(x + 3, y + 8, '#7fba64');
      p.px(x + 5, y + 7, '#7fba64');
      p.px(x + 4, y + 6, '#e88aa0');
      p.rect(x + 8, y + 3, 1, 9, '#e8e4d0');
      p.rect(x + 3, y + 6, 10, 1, '#e8e4d0');
      p.rect(x + 4, y + 12, 8, 3, '#c9c2a8');
      p.rect(x + 11, y + 9, 2, 1, '#e8c56a');
      break;
    }
    case 'cabin1':
    case 'cabin2': {
      // rough plank door with a Z-brace, iron latch, and a tiny door charm
      p.rect(x, y, 16, 16, '#4e3520');
      p.rect(x + 1, y + 1, 14, 15, '#2f2116');
      p.rect(x + 2, y + 2, 12, 14, kind === 'cabin1' ? '#8a5f3a' : '#7d5a3a');
      p.rect(x + 2, y + 2, 12, 1, '#ad7d4e');
      p.rect(x + 5, y + 2, 1, 14, '#6e4828');
      p.rect(x + 10, y + 2, 1, 14, '#6e4828');
      p.rect(x + 3, y + 4, 10, 2, '#6e4828');
      p.rect(x + 3, y + 11, 10, 2, '#6e4828');
      p.rect(x + 4, y + 6, 1, 1, '#a67e55');
      p.rect(x + 10, y + 6, 2, 2, '#3a3d40');
      p.px(x + 10, y + 6, '#9aa0a8');
      if (kind === 'cabin1') {
        // small green wreath with a red berry
        p.rect(x + 7, y + 7, 3, 3, '#3f7040');
        p.px(x + 7, y + 7, '#6fae5c');
        p.px(x + 9, y + 9, '#6fae5c');
        p.px(x + 8, y + 7, '#d9534f');
        p.px(x + 8, y + 9, '#2f4a2f');
      } else {
        // little horseshoe
        p.rect(x + 7, y + 7, 1, 3, '#e8c56a');
        p.rect(x + 10, y + 7, 1, 3, '#e8c56a');
        p.rect(x + 8, y + 10, 2, 1, '#e8c56a');
      }
      break;
    }
    case 'mill': {
      // wide mill barn doors: two leaves, Z-braces, iron strap hinges, upper hatch
      p.rect(x - 1, y - 1, 18, 17, '#4a3626');
      p.rect(x, y, 16, 16, '#2f241b');
      p.rect(x + 1, y + 1, 14, 15, '#6b5238');
      p.rect(x + 1, y + 1, 14, 1, '#8f7252');
      p.rect(x + 8, y + 1, 1, 15, '#2f241b');
      p.rect(x + 3, y + 1, 1, 15, '#4a3626');
      p.rect(x + 12, y + 1, 1, 15, '#4a3626');
      p.rect(x + 1, y + 4, 14, 2, '#4a3626');
      p.rect(x + 1, y + 11, 14, 2, '#4a3626');
      p.rect(x + 2, y + 5, 1, 1, '#9a9a94');
      p.rect(x + 13, y + 5, 1, 1, '#9a9a94');
      p.rect(x + 2, y + 12, 1, 1, '#9a9a94');
      p.rect(x + 13, y + 12, 1, 1, '#9a9a94');
      p.rect(x + 5, y + 2, 2, 2, '#d8c8a8');
      p.px(x + 5, y + 2, '#f0e8d0');
      // flour handprint / dust on the lower leaf
      p.rect(x + 10, y + 9, 3, 2, '#c9bca0');
      p.px(x + 11, y + 8, '#e8e0d0');
      p.px(x + 3, y + 14, '#d8c8a8');
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Style-specific facade details / roof silhouettes (Q-170)
// ---------------------------------------------------------------------------
function paintRoofExtras(p, style, info) {
  const { roof, wall, bw, bh, north, door } = info;
  const cx = Math.floor(bw / 2);
  switch (style) {
    case 'farmhouse': {
      paintChimney(p, bw - 32, -6, 12, 36, {
        body: '#8a5a44', hi: '#a87058', lo: '#5f3a2a', mortar: '#6e4636',
        cap: '#6e6a63', capHi: '#9a958c',
      });
      // small attic vent / round gable window
      p.rect(cx - 5, 10, 10, 10, roof.trim);
      p.rect(cx - 4, 11, 8, 8, roof.trimHi);
      p.rect(cx - 3, 12, 6, 6, '#3f5868');
      p.rect(cx - 3, 12, 6, 1, '#6f96ab');
      p.rect(cx - 1, 12, 2, 6, roof.trim);
      p.rect(cx - 3, 14, 6, 2, roof.trim);
      break;
    }
    case 'forge': {
      paintChimney(p, 26, -10, 20, 40, {
        body: '#6e6a63', hi: '#8a857c', lo: '#4a4742', mortar: '#3f3c38',
        cap: '#57534d', capHi: '#8a857c',
      });
      // ember glow in the flue + soot streaks on the roof
      p.rect(31, -10, 10, 2, '#f0a03c');
      p.rect(33, -10, 6, 1, '#f7d24f');
      p.rect(30, 26, 12, 4, 'rgba(20,15,12,0.35)');
      p.rect(76, 8, 18, 2, 'rgba(20,15,12,0.22)');
      p.rect(92, 20, 12, 3, 'rgba(20,15,12,0.20)');
      break;
    }
    case 'apothecary': {
      paintChimney(p, bw - 28, -5, 11, 33, {
        body: '#8a5a44', hi: '#a87058', lo: '#5f3a2a', mortar: '#6e4636',
        cap: '#6e6a63', capHi: '#9a958c',
      });
      // little louvered roof vent / cupola
      p.rect(cx - 7, 6, 14, 18, roof.trim);
      p.rect(cx - 6, 7, 12, 16, '#3f5a3f');
      for (let ry = 0; ry < 10; ry += 3) p.rect(cx - 4, 10 + ry, 8, 2, '#1f2e1f');
      p.rect(cx - 7, 6, 14, 5, roof.trim);
      p.rect(cx - 5, 2, 10, 4, roof.ridge);
      p.rect(cx - 5, 2, 10, 1, roof.ridgeHi);
      break;
    }
    case 'diner': {
      // roof vent pipes + a cream rooftop menu board with a red coffee mug
      p.rect(20, roof.y + 6, 4, 14, '#8f8876');
      p.rect(20, roof.y + 6, 4, 2, '#c9c1aa');
      p.rect(bw - 28, roof.y + 8, 5, 12, '#8f8876');
      p.rect(bw - 29, roof.y + 8, 7, 2, '#c9c1aa');
      const sx = cx - 16;
      signBoard(p, sx, roof.y + 12, 32, 14, { bg: '#f8efd9', border: '#a8322a', bgHi: '#fff8e8' });
      // coffee mug icon
      p.rect(sx + 9, roof.y + 18, 9, 5, '#c23a2e');
      p.rect(sx + 9, roof.y + 18, 9, 1, '#e0604f');
      p.rect(sx + 18, roof.y + 19, 2, 3, '#c23a2e');
      p.rect(sx + 11, roof.y + 16, 1, 2, '#d8d0b8');
      p.rect(sx + 14, roof.y + 15, 1, 3, '#d8d0b8');
      p.rect(sx + 17, roof.y + 16, 1, 2, '#d8d0b8');
      p.rect(sx + 21, roof.y + 18, 2, 5, '#e88a7a');
      break;
    }
    case 'watchtower': {
      // watch lantern cupola rising from the roof strip
      const ty = roof.y + 2;
      p.rect(cx - 11, ty + 8, 22, 22, '#4a4f55');
      p.rect(cx - 11, ty + 8, 1, 22, '#6e747a');
      p.rect(cx - 11, ty + 8, 22, 2, '#6e747a');
      p.rect(cx - 9, ty + 12, 18, 14, '#2a2622');
      p.rect(cx - 6, ty + 14, 12, 10, '#f2c14e');
      p.rect(cx - 6, ty + 14, 12, 2, '#fff0b0');
      p.rect(cx - 1, ty + 14, 2, 10, '#2a2622');
      p.rect(cx - 6, ty + 18, 12, 2, '#2a2622');
      // peaked cap
      for (let i = 0; i < 10; i++) {
        const half = 2 + i;
        p.rect(cx - half, ty + 8 - i, half * 2, 1, i % 2 === 0 ? '#29323f' : '#3f4b5e');
      }
      p.rect(cx - 1, ty - 6, 2, 5, '#2e2721');
      p.px(cx - 2, ty - 5, '#e8c56a');
      p.px(cx + 1, ty - 3, '#e8c56a');
      break;
    }
    case 'clinic': {
      // tidy ridge vent + a tiny clean pennant/skylight
      p.rect(cx - 6, 10, 12, 12, '#e8ece4');
      p.rect(cx - 5, 11, 10, 10, '#bfe0e8');
      p.rect(cx - 5, 11, 10, 2, '#f2f8f4');
      p.rect(cx - 1, 11, 2, 10, '#e8ece4');
      p.rect(cx - 5, 15, 10, 2, '#e8ece4');
      p.rect(cx - 7, 8, 14, 3, '#f2f8f4');
      p.rect(cx - 7, 8, 14, 1, '#ffffff');
      p.rect(bw - 22, -3, 9, 14, '#3f7f78');
      p.rect(bw - 22, -3, 9, 2, '#6aa8a0');
      p.rect(bw - 21, -5, 7, 2, '#2f5f59');
      break;
    }
    case 'church': {
      // central steeple with pointed spire, louvered belfry and a gold cross
      const towerX = cx - 9;
      p.rect(towerX, 10, 18, 22, '#cfc7b2');
      p.rect(towerX, 10, 2, 22, '#f4efe0');
      p.rect(towerX + 16, 10, 2, 22, '#8f8a7c');
      p.rect(towerX, 14, 18, 1, '#8f8a7c');
      p.rect(towerX, 14, 18, 1, '#8f8a7c');
      p.rect(cx - 4, 15, 8, 11, '#2f3a4a');
      p.rect(cx - 3, 16, 6, 9, '#1c2430');
      for (let ry = 0; ry < 7; ry += 2) p.rect(cx - 3, 17 + ry, 6, 1, '#6f5a34');
      p.rect(cx - 1, 18, 2, 3, '#e8c56a');
      p.px(cx - 1, 20, '#fff0b0');
      // spire (stepped triangle) rising above the roof
      for (let i = 0; i < 22; i++) {
        const half = Math.floor((i * 11) / 21) + 1;
        const sy = 10 - i;
        const tone = i < 6 ? '#667a96' : i < 14 ? '#47566b' : '#3a485c';
        p.rect(cx - half, sy, half * 2, 1, tone);
        p.rect(cx - half, sy, 1, 1, '#232b38');
        p.rect(cx + half - 1, sy, 1, 1, '#232b38');
        if (i % 4 === 2) p.px(cx - Math.floor(half / 2), sy, '#8ea2bc');
      }
      // gold cross
      p.rect(cx - 1, -20, 2, 10, '#e8c56a');
      p.rect(cx - 4, -17, 8, 2, '#e8c56a');
      p.rect(cx - 1, -20, 1, 4, '#fff0b0');
      p.rect(cx - 4, -17, 3, 1, '#fff0b0');
      break;
    }
    case 'colony': {
      // two chimneys + a central cross-gable dormer with an arched attic window
      paintChimney(p, 14, -8, 15, 40, {
        body: '#8a8072', hi: '#a69a88', lo: '#5f564c', mortar: '#4c453d',
        cap: '#6e665c', capHi: '#9a9186',
      });
      paintChimney(p, bw - 30, -5, 11, 35, {
        body: '#8a5a44', hi: '#a87058', lo: '#5f3a2a', mortar: '#6e4636',
        cap: '#6e6a63', capHi: '#9a958c',
      });
      // gable dormer: cream triangle with dark timber edge + arched attic window
      for (let i = 0; i < 28; i++) {
        const half = 3 + Math.floor((i * 14) / 27);
        const gy = 28 - i;
        p.rect(cx - half, gy, half * 2, 1, '#e2d4b6');
        p.rect(cx - half, gy, 2, 1, '#4a3320');
        p.rect(cx + half - 2, gy, 2, 1, '#4a3320');
        if (i % 5 === 2) p.px(cx - Math.floor(half / 2), gy, '#8f7f62');
      }
      p.rect(cx - 5, 12, 10, 12, '#4a3320');
      p.rect(cx - 4, 13, 8, 10, '#3f5868');
      p.rect(cx - 3, 14, 6, 8, '#6f96ab');
      p.rect(cx - 4, 13, 8, 2, '#4a3320');
      p.rect(cx - 1, 13, 2, 10, '#4a3320');
      p.rect(cx - 4, 18, 8, 1, '#4a3320');
      break;
    }
    case 'greenhouse': {
      // vent cupola + brass mast with a little pennant flag
      p.rect(cx - 6, 6, 12, 14, '#e8e4d0');
      p.rect(cx - 5, 8, 10, 9, '#bfe0e8');
      p.rect(cx - 5, 8, 10, 2, '#f8f4e4');
      p.rect(cx - 1, 8, 2, 9, '#e8e4d0');
      p.rect(cx - 8, 4, 16, 3, '#f6f2e2');
      p.rect(cx - 8, 4, 16, 1, '#ffffff');
      // finial: brass mast with a little pennant flag (reads as a rooftop ornament, not a cross)
      p.rect(cx - 1, -9, 2, 15, '#c9a84a');
      p.rect(cx + 1, -9, 2, 1, '#e8c56a');
      p.rect(cx + 1, -8, 4, 2, '#e8c56a');
      p.rect(cx + 1, -6, 2, 1, '#e8c56a');
      p.px(cx + 2, -8, '#fff0b0');
      p.rect(cx - 2, -11, 4, 2, '#e8c56a');
      p.px(cx - 1, -11, '#fff0b0');
      break;
    }
    case 'cabin1': {
      paintChimney(p, bw - 28, -7, 13, 36, {
        body: '#7d766c', hi: '#9a9388', lo: '#4f4a44', mortar: '#3f3b36',
        cap: '#5f5a52', capHi: '#8a8478',
      });
      // ridge pole ends
      p.rect(2, 2, bw - 4, 2, roof.trim);
      p.rect(2, 2, bw - 4, 1, roof.trimHi);
      break;
    }
    case 'cabin2': {
      paintChimney(p, 13, -7, 13, 36, {
        body: '#8a5a44', hi: '#a87058', lo: '#5f3a2a', mortar: '#6e4636',
        cap: '#6e6a63', capHi: '#9a958c',
      });
      p.rect(2, 2, bw - 4, 2, roof.trim);
      p.rect(2, 2, bw - 4, 1, roof.trimHi);
      break;
    }
    case 'mill': {
      // lucam loft dormer with a hatched loading door + sack-hoist beam and pulley
      p.rect(cx - 12, 8, 24, 24, '#4a3c2e');
      p.rect(cx - 11, 9, 22, 22, '#6b5842');
      for (let rx = 2; rx < 22; rx += 5) p.rect(cx - 11 + rx, 9, 1, 22, '#4a3c2e');
      p.rect(cx - 12, 6, 24, 4, '#3f3024');
      for (let i = 0; i < 10; i++) {
        const half = 4 + i;
        p.rect(cx - half, 6 - i + 2, half * 2, 1, i % 2 ? '#7d7060' : '#5f5448');
      }
      // hatch
      p.rect(cx - 5, 12, 10, 14, '#2f2822');
      p.rect(cx - 4, 13, 8, 12, '#5a4a34');
      p.rect(cx - 4, 13, 8, 1, '#8a7452');
      p.rect(cx - 4, 19, 8, 1, '#3f3024');
      p.px(cx - 1, 14, '#d8c8a8');
      p.px(cx + 1, 22, '#c9bca0');
      // hoist beam out to the right with pulley + rope + hook
      p.rect(cx + 2, 2, 18, 3, '#6b5238');
      p.rect(cx + 2, 2, 18, 1, '#a08460');
      p.rect(cx + 4, 5, 2, 8, '#4a3626');
      p.rect(cx + 15, 5, 8, 7, '#3a3834');
      p.rect(cx + 16, 6, 6, 5, '#77746d');
      p.rect(cx + 18, 7, 2, 3, '#2a2622');
      p.rect(cx + 18, 12, 2, 12, '#c9b88a');
      p.rect(cx + 17, 24, 4, 2, '#3a3834');
      p.px(cx + 17, 26, '#3a3834');
      // moss streaks
      for (const [mx, my, mw] of [[4, 6, 8], [bw - 26, 14, 9], [bw - 40, 24, 7], [10, 22, 6]]) {
        p.rect(mx, my, mw, 2, 'rgba(95,125,72,0.55)');
        p.rect(mx + 2, my + 2, Math.max(2, mw - 4), 1, 'rgba(95,125,72,0.35)');
      }
      break;
    }
    default:
      break;
  }
}

function paintFacadeBaseExtras(p, style, info) {
  const { wall, roof, door, bw, bh, north, cx } = info;
  switch (style) {
    case 'apothecary': {
      // dark green timber frame over the plaster
      p.rect(4, wall.y, 4, wall.h, wall.trim);
      p.rect(5, wall.y, 1, wall.h, wall.trimHi);
      p.rect(bw - 8, wall.y, 4, wall.h, wall.trim);
      p.rect(bw - 8, wall.y, 1, wall.h, wall.trimHi);
      p.rect(0, wall.y + 14, bw, 3, wall.trim);
      p.rect(0, wall.y + 14, bw, 1, wall.trimHi);
      for (let i = 0; i < 6; i++) {
        p.rect(8 + i * 2, wall.y + 4 + i * 2, 3, 2, wall.trim);
        p.rect(bw - 11 - i * 2, wall.y + 4 + i * 2, 3, 2, wall.trim);
      }
      // ivy climbing the left corner
      for (let i = 0; i < 16; i++) {
        const ix = 6 + ((i * 5) % 7);
        const iy = wall.y + 18 + i * 3;
        p.px(ix, iy, i % 2 ? '#4f8a4a' : '#3f7040');
        p.px(ix + 1, iy - 1, '#6fae5c');
        if (i % 3 === 0) p.px(ix - 1, iy + 1, '#6fae5c');
      }
      break;
    }
    case 'colony': {
      // ivy on the right corner + foundation flower beds
      for (let i = 0; i < 18; i++) {
        const ix = bw - 16 + ((i * 3) % 8);
        const iy = wall.y + wall.h - 6 - i * 3;
        p.px(ix, iy, i % 2 ? '#4f8a4a' : '#3f7040');
        p.px(ix + 1, iy - 1, '#6fae5c');
        if (i % 4 === 0) p.px(ix + 2, iy, '#7fba64');
      }
      break;
    }
    case 'mill': {
      // timber belt beam + flour dust + moss at the left corner
      p.rect(0, wall.y + 34, bw, 4, wall.trim);
      p.rect(0, wall.y + 34, bw, 1, wall.trimHi);
      p.rect(0, wall.y + 37, bw, 1, wall.fLo);
      for (const [dx, dy, dw] of [[8, wall.h - 18, 7], [bw - 22, wall.y + 44, 9], [26, wall.h - 30, 5]]) {
        p.rect(dx, dy, dw, 2, 'rgba(232,224,204,0.30)');
        p.rect(dx + 2, dy + 2, Math.max(2, dw - 4), 1, 'rgba(232,224,204,0.22)');
      }
      for (let i = 0; i < 10; i++) {
        const ix = 4 + ((i * 4) % 6);
        const iy = wall.y + wall.h - 4 - i * 3;
        p.px(ix, iy, i % 2 ? '#5f7d4a' : '#4a6640');
        p.px(ix + 1, iy - 1, '#7a9a5c');
      }
      break;
    }
    default:
      break;
  }
}

function paintFacadeAfter(p, style, info) {
  const { wall, roof, door, bw, bh, north, cx, windows } = info;
  const doorCx = door.x + 8;
  switch (style) {
    case 'farmhouse': {
      // heart plaque + little shingled porch awning over the door
      const plaqueW = 13;
      const plaque = signBoard(p, doorCx - 7, 72, plaqueW, 11, { bg: '#f2e6cc', border: '#6b4a2c', bgHi: '#fff6e2' });
      heartIcon(p, plaque.x + 3, plaque.y + 2, '#c23a2e', '#f08a7a');
      // awning: sloped shingle canopy with brackets
      const ax = door.x - 5;
      const aw = 26;
      const ay = door.y - 11;
      p.rect(ax, ay, aw, 8, roof.eave);
      p.rect(ax, ay, aw, 2, roof.ridge);
      p.rect(ax, ay, aw, 1, roof.ridgeHi);
      for (let rx = 2; rx < aw - 1; rx += 4) p.rect(ax + rx, ay + 2, 2, 4, roof.base);
      for (let rx = 0; rx < aw; rx += 4) {
        p.rect(ax + rx, ay + 6, 2, 2, roof.ridge);
        p.rect(ax + rx + 2, ay + 6, 2, 1, roof.eave);
      }
      p.rect(ax - 1, ay + 8, 2, 3, '#5a3f28');
      p.rect(ax + aw - 1, ay + 8, 2, 3, '#5a3f28');
      // warm wall lantern right of the door
      const lx = door.x + 19;
      p.rect(lx, door.y + 2, 5, 2, '#3a2c1c');
      p.rect(lx + 1, door.y + 4, 3, 4, '#f2c14e');
      p.rect(lx + 1, door.y + 4, 3, 1, '#fff0b0');
      p.px(lx + 2, door.y + 8, '#3a2c1c');
      break;
    }
    case 'forge': {
      const sign = textSign(p, doorCx, 76, 'FORGE', { bg: '#3b3632', border: '#1f1c1a', bgHi: '#5a5352', fg: '#e8c56a' });
      p.px(sign.x + 2, sign.y + 2, '#8c837c');
      p.px(sign.x + sign.w - 3, sign.y + 2, '#8c837c');
      p.px(sign.x + 2, sign.y + sign.h - 3, '#8c837c');
      p.px(sign.x + sign.w - 3, sign.y + sign.h - 3, '#8c837c');
      // iron lantern beside the door
      const lx = door.x + 19;
      p.rect(lx, door.y + 2, 5, 2, '#2f2a26');
      p.rect(lx + 1, door.y + 4, 3, 4, '#f0a03c');
      p.rect(lx + 1, door.y + 4, 3, 1, '#f7d24f');
      p.px(lx + 2, door.y + 8, '#2f2a26');
      break;
    }
    case 'apothecary': {
      const sign = textSign(p, doorCx, 76, 'HERBS', { bg: '#f2ead2', border: '#3f5a3f', bgHi: '#fff8e4', fg: '#2f5a3a' });
      leafSprig(p, sign.x - 7, 78, '#3f7040', '#7fba64');
      leafSprig(p, sign.x + sign.w + 2, 78, '#3f7040', '#7fba64');
      // little painted herb pots at the base left of the door
      for (const [px, color] of [[6, '#9a6ac4'], [14, '#e8c56a'], [bw - 14, '#f0e0d0']]) {
        p.rect(px, wall.y + wall.h - 8, 6, 5, '#b0704a');
        p.rect(px, wall.y + wall.h - 8, 6, 1, '#cc8a60');
        p.rect(px + 1, wall.y + wall.h - 12, 4, 4, '#4f8a4a');
        p.px(px + 2, wall.y + wall.h - 13, color);
        p.px(px + 4, wall.y + wall.h - 11, '#7fba64');
      }
      break;
    }
    case 'diner': {
      const sign = textSign(p, doorCx, 17, 'DINER', { bg: '#f8efd9', border: '#a8322a', bgHi: '#fffaf0', fg: '#b22e25' });
      p.px(sign.x + 2, sign.y + 2, '#e8c56a');
      p.px(sign.x + sign.w - 3, sign.y + 2, '#e8c56a');
      // projecting striped marquee over the top-row door (draws on the lower edge of the path tile)
      const mx = door.x - 8;
      const mw = 32;
      p.rect(mx, -6, mw, 6, '#f8efd9');
      for (let rx = 0; rx < mw; rx += 8) p.rect(mx + rx, -6, 4, 5, '#c23a2e');
      p.rect(mx, -6, mw, 1, '#e0604f');
      for (let rx = 0; rx < mw; rx += 4) {
        p.rect(mx + rx, -1, 2, 2, '#a8322a');
        p.rect(mx + rx + 2, -1, 2, 1, '#f8efd9');
      }
      p.rect(mx, -6, 1, 6, '#4a3320');
      p.rect(mx + mw - 1, -6, 1, 6, '#4a3320');
      break;
    }
    case 'watchtower': {
      textSign(p, doorCx, 17, 'WATCH', { bg: '#232c38', border: '#141a22', bgHi: '#3f4b5e', fg: '#e8c56a' });
      // wall lanterns flanking the top-row door
      for (const lx of [door.x - 9, door.x + 20]) {
        p.rect(lx, 3, 5, 2, '#2e2721');
        p.rect(lx + 1, 5, 3, 4, '#f2c14e');
        p.rect(lx + 1, 5, 3, 1, '#fff0b0');
        p.px(lx + 2, 9, '#2e2721');
      }
      break;
    }
    case 'clinic': {
      // white sign with a red cross + CLINIC
      const text = 'CLINIC';
      const tw = textWidth(text);
      const w = 4 + 7 + 3 + tw + 4;
      const x = Math.round(doorCx - w / 2);
      signBoard(p, x, 66, w, 11, { bg: '#f6f4ec', border: '#3f7f78', bgHi: '#ffffff' });
      crossIcon(p, x + 4, 68, '#c23a2e', '#f08a7a');
      p.text(text, x + 14, 68, '#2f6f6a');
      // feverfew tufts along the base left of the door
      for (const [fx, blossom] of [[5, '#f0ece0'], [11, '#e8d070'], [bw - 15, '#f0ece0']]) {
        p.rect(fx, wall.y + wall.h - 7, 5, 4, '#5a8a5a');
        p.px(fx + 1, wall.y + wall.h - 8, blossom);
        p.px(fx + 3, wall.y + wall.h - 9, blossom);
        p.px(fx + 4, wall.y + wall.h - 7, '#7fba8a');
      }
      break;
    }
    case 'church': {
      // stone buttress pilasters beside the door + small stone cross plaque above
      const by = wall.y + wall.h - 22;
      for (const bx of [door.x - 7, door.x + 19]) {
        p.rect(bx, by, 4, 22, wall.hi ?? '#b0ab9c');
        p.rect(bx, by, 1, 22, wall.trimHi ?? '#b0ab9c');
        p.rect(bx + 3, by, 1, 22, wall.trim);
        p.rect(bx - 1, by, 6, 3, wall.trimHi);
        p.rect(bx - 1, by + 19, 6, 3, wall.trim);
      }
      // plaque + gold cross above the door
      const px = doorCx - 6;
      p.rect(px, 66, 12, 11, '#8f8a7c');
      p.rect(px + 1, 67, 10, 9, '#f4efe0');
      p.rect(px + 1, 67, 10, 1, '#ffffff');
      p.rect(doorCx - 1, 68, 2, 7, '#c9a23c');
      p.rect(doorCx - 3, 70, 6, 2, '#c9a23c');
      p.px(doorCx - 1, 68, '#fff0b0');
      break;
    }
    case 'colony': {
      // lower-storey decorative windows (dark at night, lit by the upper litWindows only)
      const dimCfg = {
        ...STYLES.colony.window,
        glassLo: '#2a3a48', glass: '#35495a', glassHi: '#456076', glint: '#7f9aa8',
      };
      paintWindow(p, { x: 12, y: 82, w: 32, h: 22 }, dimCfg, bw, { dim: true });
      paintWindow(p, { x: bw - 44, y: 82, w: 32, h: 22 }, dimCfg, bw, { dim: true });
      // portico: pediment + columns around the door
      const py0 = 90;
      const py1 = 104;
      for (let i = 0; i < py1 - py0; i++) {
        const half = 4 + Math.floor((i * 16) / (py1 - py0 - 1));
        const yy = py0 + i;
        p.rect(cx - half, yy, half * 2, 1, '#e8dcc0');
        p.rect(cx - half, yy, 2, 1, '#4a3320');
        p.rect(cx + half - 2, yy, 2, 1, '#4a3320');
      }
      p.rect(cx - 18, py1 - 2, 36, 3, '#4a3320');
      p.rect(cx - 18, py1 - 2, 36, 1, '#6f5234');
      // medallion
      p.rect(cx - 3, py0 + 6, 6, 6, '#c9a23c');
      p.rect(cx - 2, py0 + 7, 4, 4, '#e8c56a');
      p.rect(cx - 1, py0 + 8, 2, 2, '#8a5a24');
      // two fluted columns
      for (const colX of [cx - 19, cx + 15]) {
        p.rect(colX, py1 + 1, 4, bh - (py1 + 1) - 2, '#e8dcc0');
        p.rect(colX, py1 + 1, 1, bh - py1 - 3, '#f6eeda');
        p.rect(colX + 3, py1 + 1, 1, bh - py1 - 3, '#a69a82');
        p.rect(colX - 1, py1 + 1, 6, 2, '#f6eeda');
        p.rect(colX - 1, bh - 4, 6, 2, '#a69a82');
      }
      // warm lanterns on the columns
      for (const lx of [cx - 18, cx + 16]) {
        p.rect(lx, py1 + 4, 2, 3, '#f2c14e');
        p.px(lx, py1 + 3, '#fff0b0');
      }
      // foundation flower borders
      for (let i = 0; i < 6; i++) {
        const fx = 8 + i * 8;
        p.rect(fx, bh - 9, 4, 4, '#4f8a3c');
        p.px(fx + 1, bh - 10, i % 2 ? '#d9534f' : '#e88aa0');
        p.px(fx + 3, bh - 8, '#7fba64');
      }
      break;
    }
    case 'greenhouse': {
      // sprout sign board above the door
      const x = doorCx - 7;
      signBoard(p, x, 66, 14, 11, { bg: '#f6f2e2', border: '#4f7a5a', bgHi: '#ffffff' });
      leafSprig(p, x + 4, 68, '#3f7040', '#7fba64');
      // pots and blooms along the brick base
      for (const [px, blossom] of [[4, '#e88aa0'], [11, '#e8c56a'], [bw - 17, '#9a6ac4'], [bw - 11, '#f0e0d0']]) {
        p.rect(px, bh - 12, 7, 6, '#b0704a');
        p.rect(px, bh - 12, 7, 1, '#cc8a60');
        p.rect(px + 1, bh - 17, 5, 5, '#4f8a4a');
        p.px(px + 2, bh - 18, blossom);
        p.px(px + 4, bh - 16, blossom);
        p.px(px + 1, bh - 15, '#7fba64');
      }
      // climbing vines on both corners
      for (let i = 0; i < 11; i++) {
        const lx = 4 + ((i * 3) % 5);
        const rx = bw - 8 - ((i * 3) % 5);
        const y = wall.y + 20 + i * 4;
        p.px(lx, y, i % 2 ? '#4f8a4a' : '#6fae5c');
        p.px(lx + 1, y - 1, i % 3 === 0 ? '#e88aa0' : '#7fba64');
        p.px(rx, y, i % 2 ? '#6fae5c' : '#4f8a4a');
        p.px(rx + 1, y - 1, i % 3 === 0 ? '#e8c56a' : '#7fba64');
      }
      break;
    }
    case 'cabin1':
    case 'cabin2': {
      // stacked firewood against the wall beside the door (cabin1 left, cabin2 right)
      const stackX = style === 'cabin1' ? 5 : bw - 25;
      const baseY = bh - 14;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 5 - row; col++) {
          const lx = stackX + col * 5 + row * 2;
          const ly = baseY - row * 5;
          p.rect(lx, ly, 4, 4, row % 2 ? '#8a643c' : '#a07848');
          p.rect(lx, ly, 4, 1, '#c49a62');
          p.rect(lx + 2, ly + 2, 1, 1, '#5a3f28');
        }
      }
      p.rect(stackX - 2, baseY + 4, 29, 2, '#4a3320');
      // small wreath/horseshoe plaque beside the door
      const px = style === 'cabin1' ? bw - 18 : 8;
      p.rect(px, 70, 9, 9, '#4a3320');
      p.rect(px + 1, 71, 7, 7, '#c9b090');
      if (style === 'cabin1') heartIcon(p, px + 1, 72, '#9a4a3a', '#d0705c');
      else crossIcon(p, px + 1, 72, '#6b4a2c');
      break;
    }
    case 'mill': {
      const sign = textSign(p, doorCx, 76, 'MILL', { bg: '#3f2f22', border: '#221810', bgHi: '#5f4934', fg: '#f0e2c0' });
      p.px(sign.x + 2, sign.y + 2, '#c9a36a');
      p.px(sign.x + sign.w - 3, sign.y + 2, '#c9a36a');
      // painted millstone wheel leaning on the wall left of the door
      const wx = door.x - 11;
      const wy = bh - 10;
      for (let i = 0; i < 9; i++) {
        const ww = [4, 6, 8, 10, 10, 10, 8, 6, 4][i];
        p.rect(wx + Math.floor((10 - ww) / 2), wy - 5 + i, ww, 1, i < 3 ? '#a9a59c' : i > 6 ? '#5f5c56' : '#8a8780');
      }
      p.rect(wx + 2, wy - 2, 6, 2, '#6e6b64');
      p.rect(wx + 4, wy - 1, 2, 2, '#3a3834');
      p.px(wx + 2, wy - 4, '#e8e0d0');
      p.px(wx + 7, wy - 3, '#e8e0d0');
      // two flour sacks stacked right of the door
      const sx = door.x + 19;
      const sy = bh - 12;
      p.rect(sx, sy, 12, 10, '#c9b88a');
      p.rect(sx, sy, 12, 1, '#dcd0a8');
      p.rect(sx + 1, sy + 5, 10, 1, '#a8976c');
      p.rect(sx + 4, sy - 3, 4, 3, '#8a7a54');
      p.rect(sx + 2, sy + 8, 8, 1, '#8a7a54');
      p.rect(sx + 6, sy + 2, 4, 3, '#e8dcc0');
      p.rect(sx + 8, sy - 13, 12, 10, '#dcd0a8');
      p.rect(sx + 8, sy - 13, 12, 1, '#f0e6c8');
      p.rect(sx + 8, sy - 8, 12, 1, '#b3a278');
      p.rect(sx + 12, sy - 16, 4, 3, '#8a7a54');
      p.rect(sx + 11, sy - 11, 4, 3, '#f0e6c8');
      p.px(sx + 15, sy - 6, '#b3a278');
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Public entry point (Q-170)
// ---------------------------------------------------------------------------
/**
 * Paint one styled building footprint into a baked terrain canvas. Draws in absolute ART-px
 * coordinates (`fp.x0 * 16`, `fp.y0 * 16`), overwriting that footprint's flat `wallExt` /
 * `roofExt` / `doorExt` tiles with a per-style roof, facade, door and windows.
 *
 * @param {CanvasRenderingContext2D} ctx destination canvas context (art resolution)
 * @param {{ x0:number, y0:number, x1:number, y1:number, doorX:number, doorY:number, style?:string|null }} fp
 * @param {Array<{x:number,y:number,w:number,h:number}>} [litWindows=[]] the location's lit-window rects
 * @returns {{ style:string, north:boolean, roof:object, wall:object, door:object, windows:Array<object>, calls:number } | null}
 *   metadata for tests/diagnostics, or null when the footprint has no known style
 */
export function paintBuildingExterior(ctx, fp, litWindows = []) {
  if (!hasBuildingStyle(fp?.style)) return null;
  const style = fp.style;
  const spec = STYLES[style];
  const bx = fp.x0 * T;
  const by = fp.y0 * T;
  const bw = (fp.x1 - fp.x0 + 1) * T;
  const bh = (fp.y1 - fp.y0 + 1) * T;
  const north = fp.doorY === fp.y0;
  const p = makePainter(ctx, bx, by);

  const roofH = 2 * T;
  const roof = north
    ? { x: 0, y: bh - roofH, w: bw, h: roofH }
    : { x: 0, y: 0, w: bw, h: roofH };
  const wall = north
    ? { x: 0, y: 0, w: bw, h: bh - roofH }
    : { x: 0, y: roofH, w: bw, h: bh - roofH };
  const door = { x: (fp.doorX - fp.x0) * T, y: north ? 0 : bh - T };

  const windows = [];
  for (const w of litWindows) {
    if (w.x < fp.x0 || w.y < fp.y0 || w.x + w.w - 1 > fp.x1 || w.y + w.h - 1 > fp.y1) continue;
    windows.push({ x: (w.x - fp.x0) * T, y: (w.y - fp.y0) * T, w: w.w * T, h: w.h * T });
  }
  windows.sort((a, b) => a.x - b.x || a.y - b.y);

  const info = { style, north, roof, wall, door, windows, bw, bh, cx: Math.floor(bw / 2) };

  // Ground shadow on the tile strip just below the footprint (kept subtle; door steps overwrite it).
  p.rect(2, bh, bw - 4, 2, 'rgba(0,0,0,0.20)');
  p.rect(1, bh, bw - 2, 1, 'rgba(0,0,0,0.14)');

  // 1. Roof plane + silhouette extras.
  paintRoof(p, roof, spec.roof, north);
  paintRoofExtras(p, style, info);

  // 2. Facade wall + framing cladding.
  paintWall(p, wall, spec.wall, spec.wall.kind, north);
  // corner trim (skipped for logs / glass, which draw their own corners)
  if (spec.wall.kind !== 'logs' && spec.wall.kind !== 'glass' && spec.wall.kind !== 'diner') {
    p.rect(0, wall.y, 3, wall.h, spec.wall.trim);
    p.rect(1, wall.y, 1, wall.h, spec.wall.trimHi);
    p.rect(bw - 3, wall.y, 3, wall.h, spec.wall.trim);
    p.rect(bw - 3, wall.y, 1, wall.h, spec.wall.trimHi);
  }
  // foundation strip
  if (!north) {
    const fy = bh - 4;
    if (style === 'greenhouse' || style === 'diner') {
      // brick / chrome plinth built by the wall painter; add a highlight edge
      p.rect(0, fy, bw, 1, spec.wall.fHi);
      p.rect(0, bh - 1, bw, 1, OUTLINE);
    } else {
      paintStoneBase(p, 0, fy, bw, 4, spec.wall);
      p.rect(0, bh - 1, bw, 1, OUTLINE);
    }
  } else {
    // north-facing: stone plinth along the top (street) edge, behind the door
    paintStoneBase(p, 0, 0, bw, 3, spec.wall);
    p.rect(0, 0, bw, 1, OUTLINE);
  }
  // Outer wall silhouette
  p.rect(0, wall.y, 1, wall.h, OUTLINE);
  p.rect(bw - 1, wall.y, 1, wall.h, OUTLINE);
  if (!north) p.rect(0, bh - 1, bw, 1, OUTLINE);
  else p.rect(0, wall.y + wall.h - 1, bw, 1, OUTLINE);

  // 3. Facade base extras (timber framing, ivy, flour dust, moss).
  paintFacadeBaseExtras(p, style, info);

  // 4. Door first, then windows, then the details that sit over them (awnings, signs...).
  paintDoor(p, door, spec.door, info);

  for (const win of windows) paintWindow(p, win, spec.window, bw);
  // Chapel: the windows are tall stained-glass lancets; the Church also gets a rose plaque above them.
  if (style === 'church') {
    // small warm door lanterns beside the arch
    for (const lx of [door.x - 8, door.x + 20]) {
      p.rect(lx, door.y + 3, 4, 2, '#4a3320');
      p.rect(lx + 1, door.y + 5, 2, 3, '#f2c14e');
      p.px(lx + 2, door.y + 4, '#fff0b0');
    }
  }

  // 5. Style details layered over the facade (signs, awning, portico, weathervane...).
  paintFacadeAfter(p, style, info);

  // 6. Door step: a 2px stone stoop sticking into the ground tile on the street side.
  const stepColor = style === 'diner' ? '#d8d0b8' : style === 'greenhouse' ? '#c48a66' : '#b0ab9c';
  const stepLo = style === 'diner' ? '#8f8876' : style === 'greenhouse' ? '#7a4a34' : '#6e6b64';
  if (north) {
    p.rect(door.x - 2, -3, 20, 3, stepColor);
    p.rect(door.x - 2, -1, 20, 1, stepLo);
    p.rect(door.x - 3, -2, 1, 2, stepLo);
    p.rect(door.x + 18, -2, 1, 2, stepLo);
  } else {
    p.rect(door.x - 2, bh, 20, 3, stepColor);
    p.rect(door.x - 2, bh + 2, 20, 1, stepLo);
    p.rect(door.x - 3, bh + 1, 1, 2, stepLo);
    p.rect(door.x + 18, bh + 1, 1, 2, stepLo);
  }

  return { style, north, roof, wall, door, windows, calls: p.calls };
}
