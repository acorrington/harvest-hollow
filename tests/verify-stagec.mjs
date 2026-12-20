/**
 * verify-stagec.mjs — Stage C (Q-167) vertical-slice checks: the variable-cell sprite layout, the
 * foliage + farmer_walk sheets, the baked sprite ground, prop tree/stump sprites, and the
 * 4-direction farmer walk cycle.
 *
 * Stage B's clean-fallback contract still holds: with `atlases` null (or a sheet missing) every
 * painter keeps its procedural stub, and the ground bake keeps the procedural fills. These checks
 * exercise the NEW branches with stub atlases and a mock 2D context, so CI covers the draw code
 * that the M6 pins (atlases = null) can only reach in a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SPRITE_FRAME,
  SPRITE_SHEET_NAMES,
  SPRITE_SHEETS,
  FARMER_WALK_DIRS,
  FARMER_WALK_FRAME_COUNT,
  farmerWalkFrame,
  spriteFrame,
  spriteSheetSize,
} from '../games/harvest-hollow/ruleset/spriteLayout.js';
import { generatedSheetNames } from '../scripts/generate-stageb-assets.mjs';
import { paintPlayerArt, paintProp } from '../games/harvest-hollow/render/painters.js';
import { HollowLocation } from '../games/harvest-hollow/world/hollowWorld.js';
import { ART_TILE, TILE_TYPE } from '../games/harvest-hollow/constants.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

const here = dirname(fileURLToPath(import.meta.url));

/** Read one committed sheet just far enough for its PNG signature + IHDR dimensions. */
function readPngIhdr(sheet) {
  const bytes = readFileSync(join(here, '..', 'games', 'harvest-hollow', 'assets', `${sheet}.png`));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(bytes.subarray(0, 8).equals(signature), `${sheet}.png is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), length: bytes.length };
}

/** A recording 2D-context stand-in: enough for the painters and the terrain bake. */
function makeMockCtx() {
  return {
    imageSmoothingEnabled: true,
    fillStyle: '',
    globalAlpha: 1,
    draws: [],
    rects: [],
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    fillRect(x, y, w, h) {
      this.rects.push([x, y, w, h, this.fillStyle, this.globalAlpha]);
    },
    drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
      this.draws.push({ image, sx, sy, sw, sh, dx, dy, dw, dh });
    },
  };
}

// ---------------------------------------------------------------------------

check('Stage C layout: variable cells, the foliage + farmer_walk sheets, and committed PNG sizes', () => {
  for (const name of ['foliage', 'farmer_walk']) {
    assert.ok(SPRITE_SHEET_NAMES.includes(name), `${name} sheet present`);
  }
  assert.deepEqual(spriteSheetSize('foliage'), { width: 128, height: 32 }, '4 x 32px cells');
  assert.deepEqual(spriteSheetSize('farmer_walk'), { width: 64, height: 64 }, '4 x 4 16px cells');
  assert.deepEqual(spriteSheetSize('terrain'), { width: 128, height: 64 }, 'terrain grew rows 2-3 for the ground cells');

  for (const name of SPRITE_SHEET_NAMES) {
    const sheet = SPRITE_SHEETS[name];
    assert.equal(sheet.generated, true, `${name} is marked generated (the generator owns the PNG)`);
    const { width, height } = spriteSheetSize(name);
    const cellW = sheet.cellW ?? SPRITE_FRAME;
    const cellH = sheet.cellH ?? SPRITE_FRAME;
    const rects = [];
    for (const [cellName, cell] of Object.entries(sheet.cells)) {
      const frame = spriteFrame(name, cellName);
      assert.ok(frame, `${name}/${cellName} resolves`);
      assert.equal(frame.sx, cell.col * cellW, `${name}/${cellName} sx on the sheet grid`);
      assert.equal(frame.sy, cell.row * cellH, `${name}/${cellName} sy on the sheet grid`);
      assert.equal(frame.sw, cell.w ?? cellW, `${name}/${cellName} sw`);
      assert.equal(frame.sh, cell.h ?? cellH, `${name}/${cellName} sh`);
      assert.ok(
        frame.sx >= 0 && frame.sy >= 0 && frame.sx + frame.sw <= width && frame.sy + frame.sh <= height,
        `${name}/${cellName} sits inside the sheet`,
      );
      for (const other of rects) {
        const overlaps = frame.sx < other.sx + other.sw && other.sx < frame.sx + frame.sw &&
          frame.sy < other.sy + other.sh && other.sy < frame.sy + frame.sh;
        assert.equal(overlaps, false, `${name}/${cellName} overlaps ${other.name}`);
      }
      rects.push({ ...frame, name: `${name}/${cellName}` });
    }
  }

  // Stage C frame specifics: 32x32 trees, 16x16 stump in the 32x32 grid, terrain row 2, 4x4 walk grid.
  assert.deepEqual(spriteFrame('foliage', 'tree0'), { sheet: 'foliage', sx: 0, sy: 0, sw: 32, sh: 32 });
  assert.deepEqual(spriteFrame('foliage', 'tree1'), { sheet: 'foliage', sx: 32, sy: 0, sw: 32, sh: 32 });
  assert.deepEqual(spriteFrame('foliage', 'tree2'), { sheet: 'foliage', sx: 64, sy: 0, sw: 32, sh: 32 });
  assert.deepEqual(spriteFrame('foliage', 'stump'), { sheet: 'foliage', sx: 96, sy: 0, sw: 16, sh: 16 });
  for (const [cell, sx] of [
    ['grassA', 0], ['grassB', 16], ['grassC', 32], ['pathA', 48],
    ['pathB', 64], ['waterA', 80], ['soilA', 96], ['soilB', 112],
  ]) {
    assert.deepEqual(spriteFrame('terrain', cell), { sheet: 'terrain', sx, sy: 32, sw: 16, sh: 16 }, `terrain/${cell}`);
  }
  assert.deepEqual(spriteFrame('terrain', 'waterB'), { sheet: 'terrain', sx: 0, sy: 48, sw: 16, sh: 16 });
  assert.deepEqual(spriteFrame('terrain', 'waterC'), { sheet: 'terrain', sx: 16, sy: 48, sw: 16, sh: 16 });
  // Stage B cells keep their coordinates/sizes (row 0/1 untouched by the row-2 growth).
  assert.deepEqual(spriteFrame('terrain', 'grass'), { sheet: 'terrain', sx: 0, sy: 0, sw: 16, sh: 16 });
  assert.deepEqual(spriteFrame('terrain', 'elevatorLit'), { sheet: 'terrain', sx: 96, sy: 16, sw: 16, sh: 16 });
  for (let dir = 0; dir < 4; dir++) {
    for (let frame = 0; frame < 4; frame++) {
      assert.deepEqual(
        spriteFrame('farmer_walk', `${FARMER_WALK_DIRS[dir]}${frame}`),
        { sheet: 'farmer_walk', sx: frame * 16, sy: dir * 16, sw: 16, sh: 16 },
        `farmer_walk ${FARMER_WALK_DIRS[dir]}${frame}`,
      );
    }
  }

  // Every committed PNG matches its layout dimensions (the Stage B four + Stage C's two).
  for (const name of SPRITE_SHEET_NAMES) {
    const { width, height } = spriteSheetSize(name);
    const ihdr = readPngIhdr(name);
    assert.equal(ihdr.width, width, `${name}.png width`);
    assert.equal(ihdr.height, height, `${name}.png height`);
    assert.ok(ihdr.length > 100, `${name}.png has content`);
  }
  // The generator owns every current sheet (a future hand-authored sheet flips generated:false).
  assert.deepEqual(generatedSheetNames(), [...SPRITE_SHEET_NAMES]);
});

check('Stage C farmerWalkFrame: 4 dirs x 4 frames, idle/passing fallback, invalid input is safe', () => {
  assert.equal(FARMER_WALK_FRAME_COUNT, 4);
  assert.deepEqual([...FARMER_WALK_DIRS], ['up', 'right', 'down', 'left']);
  // Idle → each direction's standing frame (column 1 on its own row).
  for (let dir = 0; dir < 4; dir++) {
    const idle = farmerWalkFrame(dir, false, 0);
    assert.equal(idle.sheet, 'farmer_walk');
    assert.equal(idle.sy, dir * 16, `facing ${dir} idle row`);
    assert.equal(idle.sx, 16, `facing ${dir} idle column`);
  }
  // Moving maps walkPhase across [0, 2PI) into columns 0..3 = [stepL, idle, stepR, idle].
  const TAU = Math.PI * 2;
  const cols = [0.1, TAU * 0.25 + 0.05, TAU * 0.5 + 0.05, TAU * 0.75 + 0.05]
    .map((phase) => farmerWalkFrame(2, true, phase).sx / 16);
  assert.deepEqual(cols, [0, 1, 2, 3]);
  assert.equal(farmerWalkFrame(1, true, 0).sy, 16, 'right row');
  assert.equal(farmerWalkFrame(1, true, 0).sx, 0, 'phase 0 is the stepL column');
  // Negative phases wrap deterministically; 2*PI wraps back to column 0.
  assert.equal(farmerWalkFrame(2, true, -0.1).sx, 3 * 16, 'negative phase wraps to the last column');
  assert.equal(farmerWalkFrame(2, true, TAU).sx, 0, 'a full cycle wraps to stepL');
  // Invalid inputs fall back to down/idle — never throw, never index past the sheet.
  for (const badFacing of [NaN, -1, 4, 1.5, Infinity, null, undefined, '2']) {
    const frame = farmerWalkFrame(badFacing, false, 0);
    assert.equal(frame.sx, 16, `bad facing ${String(badFacing)} idle column`);
    assert.equal(frame.sy, 2 * 16, `bad facing ${String(badFacing)} falls back to down`);
  }
  assert.equal(farmerWalkFrame(2, true, NaN).sx, 16, 'NaN phase falls back to idle');
  assert.equal(farmerWalkFrame(2, true, Infinity).sx, 16, 'Infinity phase falls back to idle');
  assert.equal(farmerWalkFrame(3, true, NaN).sy, 3 * 16, 'an invalid phase still keeps a valid facing');
});

check('Stage C ground bake: open-air tiles draw terrain row-2 cells, rebake keeps them, fallback is procedural', () => {
  const created = [];
  const makeCanvas = () => {
    const ctx = makeMockCtx();
    const canvas = { width: 0, height: 0, _ctx: ctx, getContext: () => ctx };
    created.push(canvas);
    return canvas;
  };
  const savedDocument = globalThis.document;
  globalThis.document = {
    createElement: (tag) => {
      assert.equal(tag, 'canvas');
      return makeCanvas();
    },
  };
  try {
    const loc = new HollowLocation({
      key: 'StageCTest', name: 'Stage C test', width: 4, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    loc.setTile(TILE_TYPE.PATH, 1, 0);
    loc.setTile(TILE_TYPE.WATER, 2, 0);
    loc.setTile(TILE_TYPE.SOIL, 3, 0);
    const terrainImg = { tag: 'terrain' };
    loc.bakeTerrain({ terrain: terrainImg });
    const canvas = created[0];
    assert.equal(canvas.width, 4 * ART_TILE);
    assert.equal(canvas.height, ART_TILE);
    const ctx = canvas._ctx;
    assert.equal(ctx.imageSmoothingEnabled, false, 'the bake disables smoothing for crisp tiles');
    assert.equal(ctx.draws.length, 4, 'one sprite tile per open-air cell');
    for (const d of ctx.draws) {
      assert.equal(d.image, terrainImg, 'draws from the terrain sheet');
      assert.equal(d.sw, SPRITE_FRAME);
      assert.equal(d.sh, SPRITE_FRAME);
      assert.equal(d.dw, SPRITE_FRAME);
      assert.equal(d.dh, SPRITE_FRAME);
      assert.equal(d.dy, 0);
      assert.equal(d.dx % ART_TILE, 0);
    }
    assert.equal(ctx.draws[0].sy, 2 * SPRITE_FRAME, 'grass comes from terrain row 2');
    assert.ok([0, 16, 32].includes(ctx.draws[0].sx), 'grass draws grassA/B/C');
    assert.equal(ctx.draws[1].sy, 2 * SPRITE_FRAME, 'path comes from terrain row 2');
    assert.ok([48, 64].includes(ctx.draws[1].sx), 'path draws pathA/B');
    const water = ctx.draws[2];
    assert.ok(
      (water.sy === 2 * SPRITE_FRAME && water.sx === 80) || (water.sy === 3 * SPRITE_FRAME && [0, 16].includes(water.sx)),
      'water draws waterA (row 2) or waterB/waterC (row 3)',
    );
    assert.equal(ctx.draws[3].sy, 2 * SPRITE_FRAME, 'soil comes from terrain row 2');
    assert.ok([96, 112].includes(ctx.draws[3].sx), 'soil draws soilA/B');
    // Rebaking with no argument reuses the remembered bundle (highway / beacon flips call it bare).
    loc.bakeTerrain();
    assert.equal(created[1]._ctx.draws.length, 4, 'an arg-less rebake keeps the sprite ground');
    // A missing sheet falls back to the procedural fills (fillRect, no drawImage).
    const fallback = new HollowLocation({
      key: 'StageCFallback', name: 'Stage C fallback', width: 4, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    fallback.setTile(TILE_TYPE.PATH, 1, 0);
    fallback.setTile(TILE_TYPE.WATER, 2, 0);
    fallback.setTile(TILE_TYPE.SOIL, 3, 0);
    fallback.bakeTerrain({ terrain: null });
    assert.equal(created[2]._ctx.draws.length, 0, 'a null sheet → no sprite draws');
    assert.ok(created[2]._ctx.rects.length > 4, 'a null sheet → procedural fillRect ground');
    // A missing water cell only falls back for that tile (per-tile fallback, not all-or-nothing).
    const partial = new HollowLocation({
      key: 'StageCPartial', name: 'Stage C partial', width: 2, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    partial.setTile(TILE_TYPE.WATER, 1, 0);
    partial.bakeTerrain({ terrain: terrainImg });
    assert.equal(created[3]._ctx.draws.length, 2, 'stub sheet draws both cells (waterA exists in layout)');
    // Without a DOM the bake stays a Node-safe no-op that still remembers the bundle.
    delete globalThis.document;
    const nodeLoc = new HollowLocation({ key: 'StageCNode', name: 'Node', width: 2, height: 2, fill: TILE_TYPE.GRASS });
    assert.equal(nodeLoc.bakeTerrain({ terrain: terrainImg }), nodeLoc);
    assert.equal(nodeLoc.terrainCanvas, undefined, 'no DOM → no terrain canvas');
    assert.equal(nodeLoc._atlases?.terrain, terrainImg, 'the bundle is remembered even under Node');
  } finally {
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
  }
});

check('Stage C tree/stump sprites: paintProp draws the foliage cells anchored bottom-centre and keeps the fallback', () => {
  const foliage = { tag: 'foliage' };
  const atlases = { foliage };
  const ctx = makeMockCtx();
  paintProp(ctx, { kind: 'tree', tx: 2, ty: 3, variant: 1, solid: true, shakeTimer: 0 }, atlases);
  assert.equal(ctx.draws.length, 1, 'one tree sprite draw');
  assert.deepEqual(
    ctx.draws[0],
    { image: foliage, sx: 32, sy: 0, sw: 32, sh: 32, dx: -8, dy: -16, dw: 32, dh: 32 },
    'variant 1 is the 32x32 cell at sx 32, anchored dx -8 / dy -16',
  );
  assert.ok(
    ctx.rects.some(([x, y, w, h]) => x === -3 && y === 12 && w === 22 && h === 5),
    'the shadow stays procedural under the sprite',
  );
  // Variants 0 and 2 select their own columns; an out-of-range variant wraps into 0..2.
  for (const [variant, sx] of [[0, 0], [2, 64], [5, 64], [-1, 64], [4, 32]]) {
    const c = makeMockCtx();
    paintProp(c, { kind: 'tree', tx: 0, ty: 0, variant, solid: true }, atlases);
    assert.equal(c.draws[0].sx, sx, `variant ${variant} → sx ${sx}`);
  }
  // Stump: the 16x16 cell at sx 96, tile-anchored (dx 0, dy 0).
  const sc = makeMockCtx();
  paintProp(sc, { kind: 'tree', tx: 1, ty: 1, variant: 0, solid: true, stump: true }, atlases);
  assert.deepEqual(sc.draws[0], { image: foliage, sx: 96, sy: 0, sw: 16, sh: 16, dx: 0, dy: 0, dw: 16, dh: 16 });
  assert.ok(
    sc.rects.some(([x, y, w, h]) => x === -1 && y === 12 && w === 18 && h === 4),
    'the stump shadow stays procedural',
  );
  // Hit wobble shifts the sprite x by the 40 ms jitter (shakeTimer 200 → -1).
  const jc = makeMockCtx();
  paintProp(jc, { kind: 'tree', tx: 0, ty: 0, variant: 0, solid: true, shakeTimer: 200 }, atlases);
  assert.equal(jc.draws[0].dx, -9, 'the shake jitter offsets the tree sprite');
  // Missing foliage sheet / null bundle → the procedural tree body (fillRect canopy, no sprite draw).
  for (const bundle of [{}, null]) {
    const pc = makeMockCtx();
    paintProp(pc, { kind: 'tree', tx: 0, ty: 0, variant: 0, solid: true }, bundle);
    assert.equal(pc.draws.length, 0, 'no foliage sheet → no sprite draw');
    assert.ok(pc.rects.length >= 5, 'the procedural tree body still paints');
  }
});

check('Stage C farmer walk: paintPlayerArt picks facing/frame cells, drops the bob on sprites, and keeps both fallbacks', () => {
  const farmerWalk = { tag: 'farmer_walk' };
  const npcSheet = { tag: 'characters_npcs' };
  const atlases = { farmer_walk: farmerWalk, characters_npcs: npcSheet };
  const farmer = (facing, phase, moving) => ({
    feetPoint: () => ({ x: 100, y: 200 }),
    facingDirection: facing,
    walkPhase: phase,
    isMoving: () => moving,
    swing: 0,
    tool: 'hoe',
  });
  // Idle, facing down: the down/idle cell (col 1, row 2), dy = -16 (no bob).
  const c = makeMockCtx();
  paintPlayerArt(c, farmer(2, 0, false), atlases);
  assert.deepEqual(c.draws[0], { image: farmerWalk, sx: 16, sy: 32, sw: 16, sh: 16, dx: -8, dy: -16, dw: 16, dh: 16 });
  // Walking right across a full cycle: columns 0..3 on row 1, and dy stays -16 (no sine bob).
  for (const [phase, col] of [[0, 0], [Math.PI * 0.5 + 0.05, 1], [Math.PI + 0.05, 2], [Math.PI * 1.5 + 0.05, 3]]) {
    const wc = makeMockCtx();
    paintPlayerArt(wc, farmer(1, phase, true), atlases);
    assert.equal(wc.draws[0].sy, 16, 'right row');
    assert.equal(wc.draws[0].sx, col * 16, `phase ${phase.toFixed(2)} column`);
    assert.equal(wc.draws[0].dy, -16, 'no sine bob on sprite frames');
  }
  // Up and left rows.
  const uc = makeMockCtx();
  paintPlayerArt(uc, farmer(0, 0, false), atlases);
  assert.equal(uc.draws[0].sy, 0, 'up row');
  const lc = makeMockCtx();
  paintPlayerArt(lc, farmer(3, 0, true), atlases);
  assert.equal(lc.draws[0].sy, 48, 'left row');
  // The tool swing still paints over the sprite (shadow + two swing rects).
  const swc = makeMockCtx();
  paintPlayerArt(swc, { ...farmer(2, 0, false), swing: 0.09, tool: 'axe' }, atlases);
  assert.ok(swc.rects.length >= 3, 'shadow + tool-swing pixels painted');
  // Stage B fallback: farmer_walk missing → the single farmer cell with the old bob (round(1.5) = 2).
  const fc = makeMockCtx();
  paintPlayerArt(fc, farmer(2, Math.PI * 0.5, true), { characters_npcs: npcSheet });
  assert.equal(fc.draws[0].image, npcSheet);
  assert.deepEqual([fc.draws[0].sx, fc.draws[0].sy, fc.draws[0].dx, fc.draws[0].dy], [0, 0, -8, -14], 'old farmer cell keeps the bob');
  // No bundle at all → procedural body (fillRect only).
  const pc = makeMockCtx();
  paintPlayerArt(pc, farmer(2, 0, false), null);
  assert.equal(pc.draws.length, 0);
  assert.ok(pc.rects.length >= 5, 'procedural farmer body painted');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
