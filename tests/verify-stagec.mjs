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
  GROUND_EDGE_BITS,
  WATER_ANIM_FRAME_COUNT,
  MONSTER_ANIM_ARCHETYPES,
  MONSTER_ANIM_FRAME_COUNT,
  NPC_WALK_IDS,
  NPC_WALK_FRAME_COUNT,
  farmerWalkFrame,
  monsterAnimFrame,
  npcWalkFrame,
  spriteFrame,
  spriteSheetSize,
} from '../games/harvest-hollow/ruleset/spriteLayout.js';
import { generatedSheetNames } from '../scripts/generate-stageb-assets.mjs';
import { paintMonsterArt, paintNpcArt, paintPlayerArt, paintProp } from '../games/harvest-hollow/render/painters.js';
import {
  BUILDING_STYLE_NAMES, hasBuildingStyle, paintBuildingExterior,
} from '../games/harvest-hollow/render/buildingArt.js';
import {
  createNightFogLayer, fogDensityAt, fogBankField, FOG_BANK_SPACING_TILES,
} from '../games/harvest-hollow/render/NightFogLayer.js';
import {
  HollowLocation, OVERWORLD_KEY, buildHollowWorld,
} from '../games/harvest-hollow/world/hollowWorld.js';
import { ART_TILE, SIM_TILE, TILE_TYPE } from '../games/harvest-hollow/constants.js';
import { TOWNSFOLK } from '../js/npcs/townsfolkData.js';
import { commuteAt } from '../js/npcs/NpcRoutine.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { Farmer } from '../js/characters/Farmer.js';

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
  for (const name of ['foliage', 'farmer_walk', 'ground_edges', 'water_anim', 'interiors', 'interior_big', 'monster_anim', 'npc_walk']) {
    assert.ok(SPRITE_SHEET_NAMES.includes(name), `${name} sheet present`);
  }
  assert.deepEqual(spriteSheetSize('interiors'), { width: 128, height: 80 }, '8 x 5 16px furniture cells');
  assert.deepEqual(spriteSheetSize('interior_big'), { width: 144, height: 192 }, '3 x 6 48x32 grid for multi-tile furniture (Q-168 + Q-169)');
  assert.deepEqual(spriteSheetSize('monster_anim'), { width: 128, height: 192 }, 'Q-173: 4 frames x 6 archetype rows of 32px cells');
  assert.deepEqual(spriteSheetSize('npc_walk'), { width: 256, height: 128 }, 'Q-182: 16 columns x 4 rows of 16x32 cells');
  assert.deepEqual(spriteSheetSize('foliage'), { width: 128, height: 64 }, 'Q-175: 4 x 2 32px cells (trees/stump + fallenTree)');
  assert.deepEqual(spriteSheetSize('farmer_walk'), { width: 64, height: 128 }, 'Q-182: 4 x 4 16x32 cells');
  assert.deepEqual(spriteSheetSize('ground_edges'), { width: 192, height: 64 }, '3 blocks x 4x4 mask cells');
  assert.deepEqual(spriteSheetSize('water_anim'), { width: 64, height: 16 }, '4 ripple frames');
  assert.deepEqual(spriteSheetSize('terrain'), { width: 128, height: 80 }, 'terrain grew rows 2-4 for ground + building tiles');
  assert.equal(WATER_ANIM_FRAME_COUNT, 4);
  assert.deepEqual({ ...GROUND_EDGE_BITS }, { N: 1, E: 2, S: 4, W: 8 });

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
  assert.deepEqual(spriteFrame('foliage', 'fallenTree'), { sheet: 'foliage', sx: 0, sy: 32, sw: 32, sh: 32 });
  for (const [cell, sx] of [
    ['grassA', 0], ['grassB', 16], ['grassC', 32], ['pathA', 48],
    ['pathB', 64], ['waterA', 80], ['soilA', 96], ['soilB', 112],
  ]) {
    assert.deepEqual(spriteFrame('terrain', cell), { sheet: 'terrain', sx, sy: 32, sw: 16, sh: 16 }, `terrain/${cell}`);
  }
  assert.deepEqual(spriteFrame('terrain', 'waterB'), { sheet: 'terrain', sx: 0, sy: 48, sw: 16, sh: 16 });
  assert.deepEqual(spriteFrame('terrain', 'waterC'), { sheet: 'terrain', sx: 16, sy: 48, sw: 16, sh: 16 });
  // Row 4: interior/exterior building tiles.
  for (const [cell, col] of [
    ['floorA', 0], ['floorB', 1], ['wallInt', 2], ['doorIn', 3],
    ['wallExt', 4], ['roofExt', 5], ['doorExt', 6], ['windowPane', 7],
  ]) {
    assert.deepEqual(
      spriteFrame('terrain', cell),
      { sheet: 'terrain', sx: col * 16, sy: 64, sw: 16, sh: 16 },
      `terrain/${cell}`,
    );
  }
  // interiors.png: the 24 furniture / station / landmark prop cells.
  const interiorCells = [
    ['bed', 0, 0], ['table', 1, 0], ['counter', 2, 0], ['cabinet', 3, 0],
    ['bench', 4, 0], ['pew', 5, 0], ['altar', 6, 0], ['stove', 7, 0],
    ['furnace', 0, 1], ['anvil', 1, 1], ['rack', 2, 1], ['press', 3, 1],
    ['planter', 4, 1], ['booth', 5, 1], ['jukebox', 6, 1], ['board', 7, 1],
    ['rope', 0, 2], ['window', 1, 2], ['millstone', 2, 2], ['sacks', 3, 2],
    ['ladder', 4, 2], ['waterwheel', 5, 2], ['signpost', 6, 2], ['lamp', 7, 2],
    ['flower', 0, 3], ['moonBloom', 1, 3], ['fence', 2, 3], ['log', 3, 3], ['bin', 4, 3],
    ['nightstand', 5, 3], ['chair', 6, 3], ['plantPot', 7, 3],
    ['coatRack', 0, 4], ['picture', 1, 4],
  ];
  assert.equal(Object.keys(SPRITE_SHEETS.interiors.cells).length, interiorCells.length);
  for (const [cell, col, row] of interiorCells) {
    assert.deepEqual(
      spriteFrame('interiors', cell),
      { sheet: 'interiors', sx: col * 16, sy: row * 16, sw: 16, sh: 16 },
      `interiors/${cell}`,
    );
  }
  // Q-168 multi-tile Farmhouse cells (48x32 grid, per-cell w/h overrides).
  assert.deepEqual(spriteFrame('interior_big', 'bedBig'), { sheet: 'interior_big', sx: 0, sy: 0, sw: 32, sh: 32 });
  assert.deepEqual(spriteFrame('interior_big', 'tableBig'), { sheet: 'interior_big', sx: 48, sy: 0, sw: 32, sh: 32 });
  assert.deepEqual(spriteFrame('interior_big', 'windowWide'), { sheet: 'interior_big', sx: 96, sy: 0, sw: 32, sh: 16 });
  assert.deepEqual(spriteFrame('interior_big', 'rug'), { sheet: 'interior_big', sx: 0, sy: 32, sw: 48, sh: 32 });
  assert.deepEqual(spriteFrame('interior_big', 'counterWide'), { sheet: 'interior_big', sx: 48, sy: 32, sw: 32, sh: 16 });
  // Q-169 Interior Cozy Pass cells (rows 1-5 of the same 48x32 grid).
  const bigCells = [
    ['windowChapel', 96, 32, 32, 16], ['furnaceBig', 0, 64, 32, 32], ['pressBig', 48, 64, 32, 32],
    ['hearthBig', 96, 64, 32, 32], ['millstoneBig', 0, 96, 32, 32], ['boothBig', 48, 96, 32, 32],
    ['bedClinic', 96, 96, 32, 32], ['counterLong', 0, 128, 48, 16], ['altarBig', 48, 128, 48, 16],
    ['sacksWide', 96, 128, 32, 16], ['anvilWide', 0, 160, 32, 16], ['rackWide', 48, 160, 32, 16],
    ['benchWide', 96, 160, 32, 16],
  ];
  for (const [cell, sx, sy, sw, sh] of bigCells) {
    assert.deepEqual(spriteFrame('interior_big', cell), { sheet: 'interior_big', sx, sy, sw, sh }, `interior_big/${cell}`);
  }
  // Ground-edge mask blocks: path cols 0-3, soil cols 4-7, water cols 8-11; 4x4 mask grid per block.
  for (let mask = 0; mask < 16; mask++) {
    const colInBlock = mask % 4;
    const row = Math.floor(mask / 4);
    for (const [material, colBase] of [['path', 0], ['soil', 4], ['water', 8]]) {
      assert.deepEqual(
        spriteFrame('ground_edges', `${material}${mask}`),
        { sheet: 'ground_edges', sx: (colBase + colInBlock) * 16, sy: row * 16, sw: 16, sh: 16 },
        `ground_edges/${material}${mask}`,
      );
    }
  }
  // Animated water ripple overlay frames.
  for (let frame = 0; frame < WATER_ANIM_FRAME_COUNT; frame++) {
    assert.deepEqual(
      spriteFrame('water_anim', `water${frame}`),
      { sheet: 'water_anim', sx: frame * 16, sy: 0, sw: 16, sh: 16 },
      `water_anim/water${frame}`,
    );
  }
  // Monster loop cells: 4 frames per archetype row.
  MONSTER_ANIM_ARCHETYPES.forEach((arch, row) => {
    for (let frame = 0; frame < MONSTER_ANIM_FRAME_COUNT; frame++) {
      assert.deepEqual(
        spriteFrame('monster_anim', `${arch}${frame}`),
        { sheet: 'monster_anim', sx: frame * 32, sy: row * 32, sw: 32, sh: 32 },
        `monster_anim/${arch}${frame}`,
      );
    }
  });
  // Townsfolk walk cells: 4 NPC column blocks x 4 direction rows x 4 frames.
  NPC_WALK_IDS.forEach((npcId, npcIndex) => {
    FARMER_WALK_DIRS.forEach((dirName, row) => {
      for (let frame = 0; frame < NPC_WALK_FRAME_COUNT; frame++) {
        assert.deepEqual(
          spriteFrame('npc_walk', `${npcId}_${dirName}${frame}`),
          { sheet: 'npc_walk', sx: (npcIndex * NPC_WALK_FRAME_COUNT + frame) * 16, sy: row * 32, sw: 16, sh: 32 },
          `npc_walk/${npcId}_${dirName}${frame}`,
        );
      }
    });
  });
  // Stage B cells keep their coordinates/sizes (row 0/1 untouched by the row-2 growth).
  assert.deepEqual(spriteFrame('terrain', 'grass'), { sheet: 'terrain', sx: 0, sy: 0, sw: 16, sh: 16 });
  assert.deepEqual(spriteFrame('terrain', 'elevatorLit'), { sheet: 'terrain', sx: 96, sy: 16, sw: 16, sh: 16 });
  for (let dir = 0; dir < 4; dir++) {
    for (let frame = 0; frame < 4; frame++) {
      assert.deepEqual(
        spriteFrame('farmer_walk', `${FARMER_WALK_DIRS[dir]}${frame}`),
        { sheet: 'farmer_walk', sx: frame * 16, sy: dir * 32, sw: 16, sh: 32 },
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
    assert.equal(idle.sy, dir * 32, `facing ${dir} idle row`);
    assert.equal(idle.sx, 16, `facing ${dir} idle column`);
  }
  // Moving maps walkPhase across [0, 2PI) into columns 0..3 = [stepL, idle, stepR, idle].
  const TAU = Math.PI * 2;
  const cols = [0.1, TAU * 0.25 + 0.05, TAU * 0.5 + 0.05, TAU * 0.75 + 0.05]
    .map((phase) => farmerWalkFrame(2, true, phase).sx / 16);
  assert.deepEqual(cols, [0, 1, 2, 3]);
  assert.equal(farmerWalkFrame(1, true, 0).sy, 32, 'right row');
  assert.equal(farmerWalkFrame(1, true, 0).sx, 0, 'phase 0 is the stepL column');
  // Negative phases wrap deterministically; 2*PI wraps back to column 0.
  assert.equal(farmerWalkFrame(2, true, -0.1).sx, 3 * 16, 'negative phase wraps to the last column');
  assert.equal(farmerWalkFrame(2, true, TAU).sx, 0, 'a full cycle wraps to stepL');
  // Invalid inputs fall back to down/idle — never throw, never index past the sheet.
  for (const badFacing of [NaN, -1, 4, 1.5, Infinity, null, undefined, '2']) {
    const frame = farmerWalkFrame(badFacing, false, 0);
    assert.equal(frame.sx, 16, `bad facing ${String(badFacing)} idle column`);
    assert.equal(frame.sy, 2 * 32, `bad facing ${String(badFacing)} falls back to down`);
  }
  assert.equal(farmerWalkFrame(2, true, NaN).sx, 16, 'NaN phase falls back to idle');
  assert.equal(farmerWalkFrame(2, true, Infinity).sx, 16, 'Infinity phase falls back to idle');
  assert.equal(farmerWalkFrame(3, true, NaN).sy, 3 * 32, 'an invalid phase still keeps a valid facing');
});

check('Stage C ground bake: autotile masks, rebake keeps atlases, fallback is procedural', () => {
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
    const terrainImg = { tag: 'terrain' };
    const edgesImg = { tag: 'ground_edges' };
    const animImg = { tag: 'water_anim' };
    const atlases = { terrain: terrainImg, ground_edges: edgesImg, water_anim: animImg };
    const loc = new HollowLocation({
      key: 'StageCTest', name: 'Stage C test', width: 4, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    loc.setTile(TILE_TYPE.PATH, 1, 0);
    loc.setTile(TILE_TYPE.WATER, 2, 0);
    loc.setTile(TILE_TYPE.SOIL, 3, 0);
    loc.bakeTerrain(atlases);
    const canvas = created[0];
    assert.equal(canvas.width, 4 * ART_TILE);
    assert.equal(canvas.height, ART_TILE);
    const ctx = canvas._ctx;
    assert.equal(ctx.imageSmoothingEnabled, false, 'the bake disables smoothing for crisp tiles');
    assert.equal(ctx.draws.length, 4, 'one sprite tile per open-air cell');
    for (const d of ctx.draws) {
      assert.equal(d.sw, SPRITE_FRAME);
      assert.equal(d.sh, SPRITE_FRAME);
      assert.equal(d.dw, SPRITE_FRAME);
      assert.equal(d.dh, SPRITE_FRAME);
      assert.equal(d.dy, 0);
      assert.equal(d.dx % ART_TILE, 0);
    }
    // Tile 0 (grass): a terrain row-2 grass variant.
    assert.equal(ctx.draws[0].image, terrainImg);
    assert.equal(ctx.draws[0].sy, 2 * SPRITE_FRAME);
    assert.ok([0, 16, 32].includes(ctx.draws[0].sx), 'grass draws grassA/B/C');
    // Tile 1 (path): its west neighbour is grass → mask 8 → ground_edges/path8 (col 0, row 2).
    assert.equal(ctx.draws[1].image, edgesImg, 'path bordering grass draws a ground_edges cell');
    assert.equal(ctx.draws[1].sx, 0);
    assert.equal(ctx.draws[1].sy, 2 * SPRITE_FRAME);
    // Tile 2 (water): west path + east soil are both banks → mask 2|8 = 10 → water10 (col 10, row 2).
    assert.equal(ctx.draws[2].image, edgesImg, 'water bordering land draws a shoreline cell');
    assert.equal(ctx.draws[2].sx, (8 + (10 % 4)) * SPRITE_FRAME);
    assert.equal(ctx.draws[2].sy, Math.floor(10 / 4) * SPRITE_FRAME);
    // Tile 3 (soil): only neighbour is water (not grass) → mask 0 → a terrain soilA/B variant.
    assert.equal(ctx.draws[3].image, terrainImg);
    assert.equal(ctx.draws[3].sy, 2 * SPRITE_FRAME);
    assert.ok([96, 112].includes(ctx.draws[3].sx), 'soil draws soilA/B');
    // The water tile is recorded for the ripple animation with its baked frame + phase offset.
    assert.equal(loc._waterTiles.length, 1);
    const wt = loc._waterTiles[0];
    assert.deepEqual(
      { x: wt.x, y: wt.y, frame: wt.frame, offset: wt.offset },
      {
        x: 2 * ART_TILE, y: 0, offset: (2 * 7 + 0 * 13) & 3,
        frame: { sheet: 'ground_edges', sx: 160, sy: 32, sw: 16, sh: 16 },
      },
    );
    // Rebaking with no argument reuses the remembered bundle (highway / beacon flips call it bare).
    loc.bakeTerrain();
    assert.equal(created[1]._ctx.draws.length, 4, 'an arg-less rebake keeps the sprite ground');
    assert.equal(loc._waterTiles.length, 1, 'and rebuilds the same water tile list');
    // A missing sheet falls back to the procedural fills (fillRect, no drawImage).
    const fallback = new HollowLocation({
      key: 'StageCFallback', name: 'Stage C fallback', width: 4, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    fallback.setTile(TILE_TYPE.PATH, 1, 0);
    fallback.setTile(TILE_TYPE.WATER, 2, 0);
    fallback.setTile(TILE_TYPE.SOIL, 3, 0);
    fallback.bakeTerrain({ terrain: null, ground_edges: null, water_anim: null });
    assert.equal(created[2]._ctx.draws.length, 0, 'a null sheet → no sprite draws');
    assert.ok(created[2]._ctx.rects.length > 4, 'a null sheet → procedural fillRect ground');
    assert.equal(fallback._waterTiles.length, 0, 'no sprite water tiles → nothing to animate');
    // Per-tile fallback: terrain loads but ground_edges does not → the water edge tile falls back
    // to procedural fill while the grass tile still draws.
    const partial = new HollowLocation({
      key: 'StageCPartial', name: 'Stage C partial', width: 2, height: 1, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 123,
    });
    partial.setTile(TILE_TYPE.WATER, 1, 0);
    partial.bakeTerrain({ terrain: terrainImg });
    assert.equal(created[3]._ctx.draws.length, 1, 'grass draws; the water edge falls back without ground_edges');
    assert.ok(created[3]._ctx.rects.length > 0, 'the water tile got its procedural fillRect');
    assert.equal(partial._waterTiles.length, 0, 'a procedurally-fallback water tile is not animated');
    // Without a DOM the bake stays a Node-safe no-op that still remembers the bundle.
    delete globalThis.document;
    const nodeLoc = new HollowLocation({ key: 'StageCNode', name: 'Node', width: 2, height: 2, fill: TILE_TYPE.GRASS });
    assert.equal(nodeLoc.bakeTerrain(atlases), nodeLoc);
    assert.equal(nodeLoc.terrainCanvas, undefined, 'no DOM → no terrain canvas');
    assert.equal(nodeLoc._atlases?.terrain, terrainImg, 'the bundle is remembered even under Node');
    assert.equal(nodeLoc.updateWaterAnimation(0), false, 'no canvas → no water animation');
  } finally {
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
  }
});

check('Stage C autotile + animated water: neighbour masks pick edges and updateWaterAnimation cycles ripple overlays', () => {
  const created = [];
  const makeCanvas = () => {
    const ctx = makeMockCtx();
    const canvas = { width: 0, height: 0, _ctx: ctx, getContext: () => ctx };
    created.push(canvas);
    return canvas;
  };
  const savedDocument = globalThis.document;
  globalThis.document = { createElement: () => makeCanvas() };
  try {
    const terrainImg = { tag: 'terrain' };
    const edgesImg = { tag: 'ground_edges' };
    const animImg = { tag: 'water_anim' };
    const atlases = { terrain: terrainImg, ground_edges: edgesImg, water_anim: animImg };

    // --- path masks: a 3-tile strip with grass above and below ---
    const pathLoc = new HollowLocation({
      key: 'StageCPath', name: 'Path masks', width: 5, height: 3, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 7,
    });
    pathLoc.setTile(TILE_TYPE.PATH, 1, 1);
    pathLoc.setTile(TILE_TYPE.PATH, 2, 1);
    pathLoc.setTile(TILE_TYPE.PATH, 3, 1);
    pathLoc.bakeTerrain(atlases);
    const pctx = created[0]._ctx;
    const pathDraw = (tx) => pctx.draws.find((d) => d.dx === tx * ART_TILE && d.dy === ART_TILE);
    // (1,1): N grass (1) + S grass (4) + W grass (8) = 13
    assert.deepEqual(
      { image: pathDraw(1).image, sx: pathDraw(1).sx, sy: pathDraw(1).sy },
      { image: edgesImg, sx: (13 % 4) * 16, sy: Math.floor(13 / 4) * 16 },
      'left end of the path gets N+S+W fringe (mask 13)',
    );
    // (2,1): N grass (1) + S grass (4) = 5 (both east/west are path)
    assert.deepEqual(
      { image: pathDraw(2).image, sx: pathDraw(2).sx, sy: pathDraw(2).sy },
      { image: edgesImg, sx: (5 % 4) * 16, sy: Math.floor(5 / 4) * 16 },
      'middle path tile gets N+S fringe (mask 5)',
    );
    // (3,1): N (1) + E grass (2) + S (4) = 7
    assert.deepEqual(
      { image: pathDraw(3).image, sx: pathDraw(3).sx, sy: pathDraw(3).sy },
      { image: edgesImg, sx: (7 % 4) * 16, sy: Math.floor(7 / 4) * 16 },
      'right end of the path gets N+E+S fringe (mask 7)',
    );

    // --- soil masks: a 3x3 field with grass around the centre ---
    const soilLoc = new HollowLocation({
      key: 'StageCSoil', name: 'Soil masks', width: 3, height: 3, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 11,
    });
    soilLoc.setTile(TILE_TYPE.SOIL, 1, 1);
    soilLoc.bakeTerrain(atlases);
    const soilDraw = created[1]._ctx.draws.find((d) => d.dx === ART_TILE && d.dy === ART_TILE);
    assert.deepEqual(
      { image: soilDraw.image, sx: soilDraw.sx, sy: soilDraw.sy },
      { image: edgesImg, sx: (4 + (15 % 4)) * 16, sy: Math.floor(15 / 4) * 16 },
      'a lone soil tile borders grass on all four sides (mask 15)',
    );

    // --- water masks + animation: a 2-tile pond row surrounded by grass ---
    const waterLoc = new HollowLocation({
      key: 'StageCWater', name: 'Water masks', width: 4, height: 3, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 3,
    });
    waterLoc.setTile(TILE_TYPE.WATER, 1, 1);
    waterLoc.setTile(TILE_TYPE.WATER, 2, 1);
    waterLoc.bakeTerrain(atlases);
    const wctx = created[2]._ctx;
    const waterDraw = (tx) => wctx.draws.find((d) => d.dx === tx * ART_TILE && d.dy === ART_TILE);
    // (1,1): N (1) + S (4) + W (8) = 13 (east is water)
    assert.deepEqual(
      { image: waterDraw(1).image, sx: waterDraw(1).sx, sy: waterDraw(1).sy },
      { image: edgesImg, sx: (8 + (13 % 4)) * 16, sy: Math.floor(13 / 4) * 16 },
      'west pond tile gets N+S+W shoreline (mask 13)',
    );
    // (2,1): N (1) + E (2) + S (4) = 7 (west is water)
    assert.deepEqual(
      { image: waterDraw(2).image, sx: waterDraw(2).sx, sy: waterDraw(2).sy },
      { image: edgesImg, sx: (8 + (7 % 4)) * 16, sy: Math.floor(7 / 4) * 16 },
      'east pond tile gets N+E+S shoreline (mask 7)',
    );
    assert.equal(waterLoc._waterTiles.length, 2, 'both water tiles are recorded for animation');
    const [w0, w1] = waterLoc._waterTiles;
    assert.deepEqual({ x: w0.x, y: w0.y, offset: w0.offset }, { x: 16, y: 16, offset: (1 * 7 + 1 * 13) & 3 });
    assert.deepEqual({ x: w1.x, y: w1.y, offset: w1.offset }, { x: 32, y: 16, offset: (2 * 7 + 1 * 13) & 3 });

    // Ripple animation: at tick 0 each tile redraws its base shoreline cell then a water_anim frame.
    wctx.draws.length = 0;
    assert.equal(waterLoc.updateWaterAnimation(0), true, 'first frame paints');
    assert.equal(wctx.draws.length, 4, 'two draws per water tile (base + ripple)');
    assert.deepEqual(
      wctx.draws.map((d) => ({ image: d.image, sx: d.sx, sy: d.sy, dx: d.dx, dy: d.dy })),
      [
        { image: edgesImg, sx: (8 + (13 % 4)) * 16, sy: Math.floor(13 / 4) * 16, dx: 16, dy: 16 },
        { image: animImg, sx: ((0 + w0.offset) % 4) * 16, sy: 0, dx: 16, dy: 16 },
        { image: edgesImg, sx: (8 + (7 % 4)) * 16, sy: Math.floor(7 / 4) * 16, dx: 32, dy: 16 },
        { image: animImg, sx: ((0 + w1.offset) % 4) * 16, sy: 0, dx: 32, dy: 16 },
      ],
    );
    assert.equal(wctx.imageSmoothingEnabled, false, 'animation keeps nearest-neighbour sampling');
    assert.equal(waterLoc.updateWaterAnimation(0.1), false, 'same 4 fps tick → no repaint');
    assert.equal(wctx.draws.length, 4);
    assert.equal(waterLoc.updateWaterAnimation(0.3), true, 'next tick repaints');
    assert.equal(wctx.draws.length, 8);
    assert.equal(wctx.draws[5].sx, ((1 + w0.offset) % 4) * 16, 'tile 0 ripple advances one frame');
    assert.equal(wctx.draws[7].sx, ((1 + w1.offset) % 4) * 16, 'tile 1 ripple advances one frame');
    // No water_anim sheet → no animation; no water → no-op.
    waterLoc._atlases = { terrain: terrainImg, ground_edges: edgesImg };
    assert.equal(waterLoc.updateWaterAnimation(0.7), false, 'no water_anim sheet → no ripple overlay');
    const dry = new HollowLocation({ key: 'StageCDry', name: 'Dry', width: 2, height: 2, fill: TILE_TYPE.GRASS });
    dry.bakeTerrain(atlases);
    assert.equal(dry._waterTiles.length, 0);
    assert.equal(dry.updateWaterAnimation(0), false, 'no water tiles → no-op');
  } finally {
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
  }
});

check('Stage C buildings & interiors: painted tiles, facade windows and furniture sprites with fallbacks', () => {
  const created = [];
  const makeCanvas = () => {
    const ctx = makeMockCtx();
    const canvas = { width: 0, height: 0, _ctx: ctx, getContext: () => ctx };
    created.push(canvas);
    return canvas;
  };
  const savedDocument = globalThis.document;
  globalThis.document = { createElement: () => makeCanvas() };
  try {
    const terrainImg = { tag: 'terrain' };
    const atlases = { terrain: terrainImg };

    // Interior: floorboards, panelled wall, interior door.
    const inside = new HollowLocation({
      key: 'StageCInside', name: 'Inside', width: 3, height: 2, isOutdoors: false, fill: TILE_TYPE.FLOOR, seed: 5,
    });
    inside.setTile(TILE_TYPE.WALL, 2, 0);
    inside.setTile(TILE_TYPE.DOOR, 2, 1);
    inside.bakeTerrain(atlases);
    const ictx = created[0]._ctx;
    const at = (ctx, tx, ty) => ctx.draws.find((d) => d.dx === tx * ART_TILE && d.dy === ty * ART_TILE);
    // (0,0) floorA (col 0), (1,0) floorB (col 1), (2,0) wallInt (col 2), (2,1) doorIn (col 3): row 4.
    assert.deepEqual([at(ictx, 0, 0).sx, at(ictx, 0, 0).sy], [0, 64], 'interior floor draws floorA');
    assert.deepEqual([at(ictx, 1, 0).sx, at(ictx, 1, 0).sy], [16, 64], 'interior floor alternates floorB');
    assert.deepEqual([at(ictx, 2, 0).sx, at(ictx, 2, 0).sy], [32, 64], 'interior wall draws wallInt');
    assert.deepEqual([at(ictx, 2, 1).sx, at(ictx, 2, 1).sy], [48, 64], 'interior door draws doorIn');
    assert.ok(ictx.draws.every((d) => d.image === terrainImg));

    // Outdoors: footprint roof row (y0), facade walls, exterior door, and a daytime window pane
    // stamped over the wall at a litWindows rect after the tile pass.
    const outside = new HollowLocation({
      key: 'StageCOutside', name: 'Outside', width: 4, height: 4, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 5,
    });
    outside.footprints.push({ x0: 1, y0: 1, x1: 2, y1: 2, doorX: 2, doorY: 2 });
    outside.setTile(TILE_TYPE.WALL, 1, 1);
    outside.setTile(TILE_TYPE.WALL, 2, 1);
    outside.setTile(TILE_TYPE.WALL, 1, 2);
    outside.setTile(TILE_TYPE.DOOR, 2, 2);
    outside.litWindows.push({ x: 1, y: 2, w: 1, h: 1 });
    outside.bakeTerrain(atlases);
    const octx = created[1]._ctx;
    assert.deepEqual([at(octx, 1, 1).sx, at(octx, 1, 1).sy], [80, 64], 'footprint top row draws roofExt');
    assert.deepEqual([at(octx, 2, 1).sx, at(octx, 2, 1).sy], [80, 64], 'whole roof row is roofExt');
    const wallDraws = octx.draws.filter((d) => d.dx === ART_TILE && d.dy === 32);
    assert.deepEqual(wallDraws.map((d) => [d.sx, d.sy]), [[64, 64], [112, 64]], 'wallExt then the windowPane overlay at the litWindow rect');
    assert.deepEqual([at(octx, 2, 2).sx, at(octx, 2, 2).sy], [96, 64], 'outdoor door draws doorExt');
    // No lit window over a non-wall tile: a rect on grass is ignored.
    const noWin = new HollowLocation({
      key: 'StageCNoWin', name: 'No win', width: 2, height: 2, isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 5,
    });
    noWin.litWindows.push({ x: 0, y: 0, w: 1, h: 1 });
    noWin.bakeTerrain(atlases);
    assert.equal(created[2]._ctx.draws.some((d) => d.sx === 112 && d.sy === 64), false, 'windowPane only stamps over WALL tiles');
    // Missing terrain sheet → procedural tiles still paint (fillRect, no sprites).
    const fallbackWall = new HollowLocation({
      key: 'StageCFallbackWall', name: 'Fallback', width: 2, height: 2, isOutdoors: false, fill: TILE_TYPE.FLOOR, seed: 5,
    });
    fallbackWall.setTile(TILE_TYPE.WALL, 1, 0);
    fallbackWall.bakeTerrain({ terrain: null });
    assert.equal(created[3]._ctx.draws.length, 0, 'null sheet → no tile sprites');
    assert.ok(created[3]._ctx.rects.length > 4, 'null sheet → procedural tiles');

    // Furniture sprites: paintProp draws the interiors cell for a carried kind; the kind's own
    // branch stays the fallback when the sheet is missing.
    const interiors = { tag: 'interiors' };
    const propAtlases = { interiors };
    for (const [kind, col, row] of [['bed', 0, 0], ['stove', 7, 0], ['planter', 4, 1], ['millstone', 2, 2], ['lamp', 7, 2]]) {
      const pc = makeMockCtx();
      paintProp(pc, { kind, tx: 1, ty: 1, variant: 0, solid: true }, propAtlases);
      assert.equal(pc.draws.length, 1, `${kind} draws one sprite`);
      assert.deepEqual(
        { image: pc.draws[0].image, sx: pc.draws[0].sx, sy: pc.draws[0].sy, sw: pc.draws[0].sw, sh: pc.draws[0].sh, dx: pc.draws[0].dx, dy: pc.draws[0].dy },
        { image: interiors, sx: col * 16, sy: row * 16, sw: 16, sh: 16, dx: 0, dy: 0 },
        `${kind} uses its interiors cell`,
      );
    }
    const fb = makeMockCtx();
    paintProp(fb, { kind: 'stove', tx: 0, ty: 0, variant: 0, solid: true }, null);
    assert.equal(fb.draws.length, 0, 'no bundle → no sprite');
    assert.ok(fb.rects.length >= 4, 'the procedural stove still paints');
    // Kinds not in the interiors sheet keep their dedicated paths (tree continues to foliage).
    const treeCtx = makeMockCtx();
    paintProp(treeCtx, { kind: 'tree', tx: 0, ty: 0, variant: 0, solid: true }, { foliage: { tag: 'foliage' }, interiors });
    assert.equal(treeCtx.draws[0].image.tag, 'foliage', 'tree stays on the foliage sheet');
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
  // Q-175: the Crash Site Fallen Tree draws the horizontal fallenTree cell + a wide ground shadow.
  const fallenCtx = makeMockCtx();
  paintProp(fallenCtx, { kind: 'tree', tx: 2, ty: 3, variant: 1, solid: true, locked: true, fallen: true }, atlases);
  assert.equal(fallenCtx.draws.length, 1, 'fallen tree uses the foliage sheet');
  assert.deepEqual(
    fallenCtx.draws[0],
    { image: foliage, sx: 0, sy: 32, sw: 32, sh: 32, dx: 0, dy: -14, dw: 32, dh: 32 },
    'Q-175: fallenTree cell anchored to span the shoulder onto the road edge',
  );
  assert.ok(fallenCtx.rects.some(([x, y, w, h]) => x === -4 && y === 11 && w === 36 && h === 6), 'wide fallen shadow');
  const fallenFallback = makeMockCtx();
  paintProp(fallenFallback, { kind: 'tree', tx: 0, ty: 0, variant: 1, solid: true, locked: true, fallen: true }, null);
  assert.equal(fallenFallback.draws.length, 0, 'no atlas → no sprite draw');
  assert.ok(fallenFallback.rects.length >= 10, 'procedural fallen trunk still paints');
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
  assert.deepEqual(c.draws[0], { image: farmerWalk, sx: 16, sy: 64, sw: 16, sh: 32, dx: -8, dy: -31, dw: 16, dh: 32 });
  // Walking right across a full cycle: columns 0..3 on row 1, and dy stays -16 (no sine bob).
  for (const [phase, col] of [[0, 0], [Math.PI * 0.5 + 0.05, 1], [Math.PI + 0.05, 2], [Math.PI * 1.5 + 0.05, 3]]) {
    const wc = makeMockCtx();
    paintPlayerArt(wc, farmer(1, phase, true), atlases);
    assert.equal(wc.draws[0].sy, 32, 'right row');
    assert.equal(wc.draws[0].sx, col * 16, `phase ${phase.toFixed(2)} column`);
    assert.equal(wc.draws[0].dy, -31, 'no sine bob on sprite frames');
  }
  // Up and left rows.
  const uc = makeMockCtx();
  paintPlayerArt(uc, farmer(0, 0, false), atlases);
  assert.equal(uc.draws[0].sy, 0, 'up row');
  const lc = makeMockCtx();
  paintPlayerArt(lc, farmer(3, 0, true), atlases);
  assert.equal(lc.draws[0].sy, 96, 'left row');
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

check('Stage C animated actors: monster loops and townsfolk walk frames draw with Stage B and procedural fallbacks', () => {
  // --- selector helpers ---
  MONSTER_ANIM_ARCHETYPES.forEach((arch, row) => {
    assert.deepEqual(monsterAnimFrame(arch, 0), { sheet: 'monster_anim', sx: 0, sy: row * 32, sw: 32, sh: 32 });
    assert.equal(monsterAnimFrame(arch, -1).sheet, 'monster_anim', 'negative time stays on the sheet');
  });
  // Q-173: six rows incl. wailer; slime 5 fps: 0.2s → frame 1, 0.4s → 2, 0.6s → 3, 0.8s → 0.
  assert.equal(MONSTER_ANIM_ARCHETYPES.length, 6, 'five prior archetypes + wailer');
  assert.equal(MONSTER_ANIM_ARCHETYPES[5], 'wailer', 'wailer owns row 5');
  assert.deepEqual([0.2, 0.4, 0.6, 0.8].map((t) => monsterAnimFrame('slime', t).sx / 32), [1, 2, 3, 0]);
  // hollowed 2.5 fps: 0.4s → frame 1 (row 3).
  assert.deepEqual(monsterAnimFrame('hollowed', 0.4), { sheet: 'monster_anim', sx: 32, sy: 96, sw: 32, sh: 32 });
  // wailer 1.8 fps: 0.6s → frame 1 (row 5).
  assert.deepEqual(monsterAnimFrame('wailer', 0.6), { sheet: 'monster_anim', sx: 32, sy: 160, sw: 32, sh: 32 });
  assert.equal(monsterAnimFrame('ghost', 0).sy, 0, 'unknown archetype → slime row');
  assert.equal(monsterAnimFrame('slime', NaN).sx, 0, 'NaN time → frame 0');
  assert.equal(monsterAnimFrame('slime', Infinity).sx, 0, 'Infinity time → frame 0');
  assert.equal(monsterAnimFrame('slime', -0.2).sx, 96, 'negative time wraps to the last frame');
  // Townsfolk walk: clara is NPC index 1 → columns 4..7; facing right row 1.
  assert.deepEqual(npcWalkFrame('clara', 1, true, 0), { sheet: 'npc_walk', sx: 64, sy: 32, sw: 16, sh: 32 });
  assert.deepEqual(
    npcWalkFrame('clara', 2, false, 0),
    { sheet: 'npc_walk', sx: 80, sy: 64, sw: 16, sh: 32 },
    'idle down is frame 1 of row 2',
  );
  assert.equal(npcWalkFrame('marge', 3, true, Math.PI + 0.05).sx, (3 * 4 + 2) * 16, 'marge left stepR');
  assert.equal(npcWalkFrame('gideon', 99, true, NaN).sy, 2 * 32, 'bad facing → down; NaN phase → idle');
  assert.equal(npcWalkFrame('stranger', 2, false, 0), null, 'unknown portrait → null fallback signal');

  // --- draw branches with stub atlases ---
  const animImg = { tag: 'monster_anim' };
  const itemsImg = { tag: 'monsters_items' };
  const walkImg = { tag: 'npc_walk' };
  const npcImg = { tag: 'characters_npcs' };
  const monster = {
    isMonster: true, archetype: 'hollowed', position: { x: 0, y: 0 }, tileSize: SIM_TILE,
    health: 8, maxHealth: 10, animTime: 0.4,
  };
  const mc = makeMockCtx();
  paintMonsterArt(mc, monster, { monster_anim: animImg, monsters_items: itemsImg });
  assert.equal(mc.draws.length, 1, 'monster draws one anim cell');
  assert.deepEqual(
    { image: mc.draws[0].image, sx: mc.draws[0].sx, sy: mc.draws[0].sy, sw: mc.draws[0].sw, sh: mc.draws[0].sh, dx: mc.draws[0].dx, dy: mc.draws[0].dy },
    { image: animImg, sx: 32, sy: 96, sw: 32, sh: 32, dx: -16, dy: -34 },
    'Q-173: 32px cell draws bottom-centre at -16/-34',
  );
  assert.ok(mc.rects.length >= 2, 'health bar + telegraph still paint');
  assert.equal(mc.rects.some((r) => r[0] === -10 && r[1] === -38 && r[2] === 20 && r[3] === 3), true, 'Q-173: health bar anchors above the 32px cell');
  // Wailer wind-up: pale scream rings paint around the maw plus the dynamic bar anchor.
  const wailCtx = makeMockCtx();
  paintMonsterArt(wailCtx, { ...monster, archetype: 'wailer', wailing: true, wailPulse: 0.5, animTime: 0 }, { monster_anim: animImg, monsters_items: itemsImg });
  assert.equal(wailCtx.draws[0].sy, 160, 'wailer frame uses row 5');
  assert.ok(wailCtx.rects.length > mc.rects.length, 'wailing adds the expanding scream rings');
  // Missing monster_anim sheet → the Stage B cell (hollowed = col 3, row 0), 16px anchor kept.
  const mb = makeMockCtx();
  paintMonsterArt(mb, monster, { monsters_items: itemsImg });
  assert.deepEqual(
    { image: mb.draws[0].image, sx: mb.draws[0].sx, sy: mb.draws[0].sy, dx: mb.draws[0].dx, dy: mb.draws[0].dy },
    { image: itemsImg, sx: 48, sy: 0, dx: -8, dy: -18 },
    'Q-173: 16px fallback keeps the old anchor',
  );
  assert.equal(mb.rects.some((r) => r[0] === -8 && r[1] === -22 && r[2] === 16 && r[3] === 3), true, 'fallback health bar anchors to the 16px cell');
  const mp = makeMockCtx();
  paintMonsterArt(mp, monster, null);
  assert.equal(mp.draws.length, 0);
  assert.ok(mp.rects.length >= 4, 'procedural monster body painted');
  const mpW = makeMockCtx();
  paintMonsterArt(mpW, { ...monster, archetype: 'wailer' }, null);
  assert.ok(mpW.rects.length >= 12, 'procedural Wailer fallback paints');
  const mpAll = MONSTER_ANIM_ARCHETYPES.map((arch) => {
    const c = makeMockCtx();
    paintMonsterArt(c, { ...monster, archetype: arch }, null);
    return c.rects.length;
  });
  assert.ok(mpAll.every((n) => n >= 8), `Q-173: every procedural fallback is detailed (${mpAll.join(',')})`);

  // NPC draw: clara walking right, then idle down, then Stage B fallback, then procedural.
  const npc = {
    isNpc: true, portrait: 'clara', name: 'Clara', position: { x: 0, y: 0 }, tileSize: SIM_TILE,
    facingDirection: 1, isMoving: true, walkPhase: 0, nearby: false,
  };
  const nc = makeMockCtx();
  paintNpcArt(nc, npc, { npc_walk: walkImg, characters_npcs: npcImg });
  assert.equal(nc.draws.length, 1);
  assert.deepEqual(
    { image: nc.draws[0].image, sx: nc.draws[0].sx, sy: nc.draws[0].sy, sw: nc.draws[0].sw, sh: nc.draws[0].sh, dx: nc.draws[0].dx, dy: nc.draws[0].dy },
    { image: walkImg, sx: 64, sy: 32, sw: 16, sh: 32, dx: -8, dy: -33 },
  );
  const ni = makeMockCtx();
  paintNpcArt(ni, { ...npc, facingDirection: 2, isMoving: false, walkPhase: 0 }, { npc_walk: walkImg, characters_npcs: npcImg });
  assert.deepEqual({ image: ni.draws[0].image, sx: ni.draws[0].sx, sy: ni.draws[0].sy }, { image: walkImg, sx: 80, sy: 64 });
  const nf = makeMockCtx();
  paintNpcArt(nf, npc, { characters_npcs: npcImg });
  assert.deepEqual(
    { image: nf.draws[0].image, sx: nf.draws[0].sx, sy: nf.draws[0].sy },
    { image: npcImg, sx: 32, sy: 0 },
    'no npc_walk → clara Stage B cell (col 2)',
  );
  const np = makeMockCtx();
  paintNpcArt(np, npc, null);
  assert.equal(np.draws.length, 0);
  assert.ok(np.rects.length >= 5, 'procedural villager painted');

  // Commute facing: noon and evening walkers face their direction of travel.
  assert.equal(commuteAt(TOWNSFOLK.clara, 706).facing, 2, 'leaving the Apothecary landing heading down');
  assert.equal(commuteAt(TOWNSFOLK.clara, 720).facing, 3, 'along the loop lane heading left');
  assert.equal(commuteAt(TOWNSFOLK.clara, 1051).facing, 1, 'evening walker heads right back along the lane');
  assert.equal(commuteAt(TOWNSFOLK.clara, 1079).facing, 0, 'climbing the last leg up to the landing');
  for (const id of NPC_WALK_IDS) {
    const walk = commuteAt(TOWNSFOLK[id], 720);
    assert.ok(
      walk && Number.isInteger(walk.facing) && walk.facing >= 0 && walk.facing <= 3,
      `${id} noon facing is a FACING value`,
    );
  }
});

check('Q-168 Farmhouse cozy pass: 11x8 room, multi-tile footprints, decal rug, furniture sprites and save arrival fallback', () => {
  const built = buildHollowWorld();
  const fh = built.locations.get('Farmhouse');
  const ow = built.locations.get(OVERWORLD_KEY);

  // --- room geometry + door ---
  assert.equal(fh.width, 11);
  assert.equal(fh.height, 8);
  assert.deepEqual(fh.entryTile, { x: 5, y: 5 }, 'entry tile is two north of the door (5,7)');
  const exitWarp = fh.warps.get('5,7');
  assert.ok(exitWarp && exitWarp.key === OVERWORLD_KEY, 'the bottom-wall door (5,7) exits to the Overworld');
  assert.equal(fh.interactableAt(5, 7)?.kind, 'door');
  const doorWarp = [...ow.warps.values()].find((w) => w.key === 'Farmhouse');
  assert.ok(doorWarp, 'the farmhouse door on the Overworld warps inside');
  assert.deepEqual(
    { tx: doorWarp.tx, ty: doorWarp.ty, x: doorWarp.x, y: doorWarp.y, facing: doorWarp.facing },
    { tx: 28, ty: 12, x: 5, y: 5, facing: 0 },
    'the Overworld farmhouse door lands two tiles north of the new door column',
  );
  const probe = (tx, ty) => ({ x: tx * SIM_TILE + 16, y: ty * SIM_TILE + 24, width: 32, height: 32 });
  const parked = { isFarmer: true, getBoundingBox: () => ({ x: -9999, y: -9999, width: 1, height: 1 }) };
  const walkable = (tx, ty) =>
    tx >= 0 && ty >= 0 && tx < fh.width && ty < fh.height && !fh.isCollidingPosition(probe(tx, ty), parked);

  // --- multi-tile props: footprints, boxes, collision, interactables ---
  const bed = fh.getObjectAt(1, 1);
  assert.equal(bed.kind, 'bed');
  assert.deepEqual([bed.w, bed.h], [2, 2]);
  assert.deepEqual(bed.getBoundingBox(), { x: 1 * SIM_TILE, y: 1 * SIM_TILE, width: 2 * SIM_TILE, height: 2 * SIM_TILE });
  for (const [tx, ty] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
    assert.equal(walkable(tx, ty), false, `bed footprint (${tx},${ty}) blocks`);
    assert.equal(fh.isWalkableTile(tx, ty), false, `isWalkableTile(${tx},${ty}) false on the bed`);
    assert.equal(fh.interactableAt(tx, ty)?.kind, 'bed', `bed interactable on (${tx},${ty})`);
  }
  assert.equal(walkable(3, 2), true, 'floor right of the bed is clear');
  const table = fh.getObjectAt(6, 3);
  assert.deepEqual([table.kind, table.w, table.h], ['table', 2, 2]);
  for (const [tx, ty] of [[6, 3], [7, 3], [6, 4], [7, 4]]) assert.equal(walkable(tx, ty), false, `table (${tx},${ty}) blocks`);
  const counter = fh.getObjectAt(6, 1);
  assert.deepEqual([counter.kind, counter.w, counter.h], ['counter', 2, 1]);
  assert.equal(walkable(6, 1), false);
  assert.equal(walkable(7, 1), false);
  const windowProp = fh.getObjectAt(4, 1);
  assert.deepEqual([windowProp.kind, windowProp.w, windowProp.h, windowProp.isPassable()], ['window', 2, 1, true]);
  assert.equal(walkable(4, 1), true, 'the window is non-solid');
  assert.equal(fh.interactableAt(4, 1)?.kind, 'prop');
  assert.equal(fh.interactableAt(5, 1)?.kind, 'prop', 'the wide window is interactable on both tiles');
  const rug = fh.getObjectAt(2, 3);
  assert.equal(rug.kind, 'rug');
  assert.deepEqual([rug.w, rug.h, rug.decal, rug.isPassable()], [3, 2, true, true]);
  assert.ok(rug.sortDepth < 0, 'the rug decal sorts under every actor');
  assert.equal(walkable(3, 4), true, 'the rug is walkable');
  assert.equal(fh.getObjectAt(1, 3).kind, 'chest');
  assert.equal(fh.getObjectAt(3, 1).kind, 'nightstand');
  assert.equal(fh.getObjectAt(8, 1).kind, 'stove');
  assert.equal(fh.getObjectAt(9, 1).kind, 'cabinet');
  assert.equal(fh.getObjectAt(2, 0).kind, 'picture', 'wall pictures hang on the wall row');
  assert.equal(fh.getObjectAt(2, 0).isPassable(), true);

  // --- every furnished prop sits next to reachable floor from the entry tile ---
  const reached = new Set(['5,5']);
  const queue = [[5, 5]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (reached.has(key) || !walkable(nx, ny)) continue;
      reached.add(key);
      queue.push([nx, ny]);
    }
  }
  assert.equal(reached.has('5,7'), true, 'the exit door is reachable from the entry tile');
  const furnished = [...fh.objects.values()].filter(
    (p) => p.w > 1 || p.h > 1 || ['chest', 'nightstand', 'stove', 'cabinet', 'coatRack'].includes(p.kind),
  );
  for (const prop of furnished) {
    let reachable = false;
    for (let dy = 0; dy < prop.h && !reachable; dy++) {
      for (let dx = 0; dx < prop.w && !reachable; dx++) {
        const px = prop.tx + dx;
        const py = prop.ty + dy;
        if (prop.isPassable() && reached.has(`${px},${py}`)) reachable = true;
        for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (reached.has(`${px + nx},${py + ny}`)) reachable = true;
        }
      }
    }
    assert.equal(reachable, true, `${prop.kind} at (${prop.tx},${prop.ty}) is reachable from the entry tile`);
  }

  // --- sprite selection: multi-tile frames from interior_big, small ones from interiors ---
  const bigImg = { tag: 'interior_big' };
  const smallImg = { tag: 'interiors' };
  const expectSprite = (prop, atlases, sheetImg, sx, sy, sw, sh, label) => {
    const ctx = makeMockCtx();
    paintProp(ctx, { solid: true, variant: 0, ...prop }, atlases);
    assert.equal(ctx.draws.length, 1, `${label}: one draw`);
    assert.deepEqual(
      { image: ctx.draws[0].image, sx: ctx.draws[0].sx, sy: ctx.draws[0].sy, sw: ctx.draws[0].sw, sh: ctx.draws[0].sh },
      { image: sheetImg, sx, sy, sw, sh },
      label,
    );
  };
  expectSprite({ kind: 'bed', tx: 1, ty: 1, w: 2, h: 2 }, { interior_big: bigImg }, bigImg, 0, 0, 32, 32, '2x2 bed → bedBig');
  expectSprite({ kind: 'table', tx: 6, ty: 3, w: 2, h: 2 }, { interior_big: bigImg }, bigImg, 48, 0, 32, 32, '2x2 table → tableBig');
  expectSprite({ kind: 'counter', tx: 6, ty: 1, w: 2, h: 1 }, { interior_big: bigImg }, bigImg, 48, 32, 32, 16, '2x1 counter → counterWide');
  expectSprite({ kind: 'window', tx: 4, ty: 1, w: 2, h: 1 }, { interior_big: bigImg }, bigImg, 96, 0, 32, 16, '2x1 window → windowWide');
  expectSprite({ kind: 'rug', tx: 2, ty: 3, w: 3, h: 2, decal: true }, { interior_big: bigImg }, bigImg, 0, 32, 48, 32, '3x2 rug → rug');
  expectSprite({ kind: 'nightstand', tx: 3, ty: 1 }, { interiors: smallImg }, smallImg, 80, 48, 16, 16, 'nightstand cell');
  expectSprite({ kind: 'chair', tx: 8, ty: 3 }, { interiors: smallImg }, smallImg, 96, 48, 16, 16, 'chair cell');
  expectSprite({ kind: 'plantPot', tx: 9, ty: 5 }, { interiors: smallImg }, smallImg, 112, 48, 16, 16, 'plantPot cell');
  expectSprite({ kind: 'coatRack', tx: 2, ty: 6 }, { interiors: smallImg }, smallImg, 0, 64, 16, 16, 'coatRack cell');
  expectSprite({ kind: 'picture', tx: 2, ty: 0 }, { interiors: smallImg }, smallImg, 16, 64, 16, 16, 'picture cell');
  // Null bundle → no sprite, the procedural single-tile fallback still paints.
  const fallbackCtx = makeMockCtx();
  paintProp(fallbackCtx, { kind: 'bed', tx: 1, ty: 1, w: 2, h: 2, solid: true, variant: 0 }, null);
  assert.equal(fallbackCtx.draws.length, 0);
  assert.ok(fallbackCtx.rects.length >= 4, 'procedural bed fallback painted');

  // --- save-arrival fallback: an old 14x10 save tile that no longer exists lands on entryTile ---
  const fresh = buildHollowWorld();
  const hostSession = (locations, farmer) => new GameSession({
    ruleset: stardewDemoRuleset, locations, activeLocationKey: OVERWORLD_KEY, farmer, rng: null,
  });
  const source = hostSession(fresh.locations, new Farmer({ tileSize: 64, stamina: 100, collides: () => false }));
  const payload = JSON.parse(JSON.stringify(source.exportSnapshot()));
  payload.state.location = { key: 'Farmhouse', tx: 12, ty: 8, x: 12 * 64, y: 8 * 64, facing: 2 };
  const targetFarmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const target = hostSession(buildHollowWorld().locations, targetFarmer);
  target.importSnapshot(payload);
  assert.equal(target.activeLocationKey, 'Farmhouse', 'the stale location still loads into the Farmhouse');
  assert.deepEqual({ x: targetFarmer.tile.x, y: targetFarmer.tile.y }, { x: 5, y: 5 }, 'out-of-bounds legacy tile snaps to the entry tile');
  assert.deepEqual(
    { x: targetFarmer.position.x, y: targetFarmer.position.y },
    { x: 5 * 64, y: 5 * 64 },
    'stale sub-tile pixels are dropped on the snap (centerOnTile position)',
  );
  // A tile that is still walkable keeps its saved coordinates (and sub-tile pixels).
  const payload2 = JSON.parse(JSON.stringify(source.exportSnapshot()));
  payload2.state.location = { key: 'Farmhouse', tx: 3, ty: 5, x: 3 * 64 + 10, y: 5 * 64 + 20, facing: 2 };
  const keepFarmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const keep = hostSession(buildHollowWorld().locations, keepFarmer);
  keep.importSnapshot(payload2);
  assert.equal(keep.activeLocationKey, 'Farmhouse');
  assert.deepEqual({ x: keepFarmer.tile.x, y: keepFarmer.tile.y }, { x: 3, y: 5 }, 'a still-walkable tile is preserved');
  assert.deepEqual({ x: keepFarmer.position.x, y: keepFarmer.position.y }, { x: 3 * 64 + 10, y: 5 * 64 + 20 }, 'sub-tile position preserved');
  // A tile under the new bed footprint counts as blocked too (footprint-aware walkability).
  const payload3 = JSON.parse(JSON.stringify(source.exportSnapshot()));
  payload3.state.location = { key: 'Farmhouse', tx: 2, ty: 2, x: 2 * 64 + 32, y: 2 * 64 + 32, facing: 2 };
  const bedFarmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const bedSnap = hostSession(buildHollowWorld().locations, bedFarmer);
  bedSnap.importSnapshot(payload3);
  assert.deepEqual({ x: bedFarmer.tile.x, y: bedFarmer.tile.y }, { x: 5, y: 5 }, 'a save tile now under the bed footprint snaps to entry');
});

check('Q-169 Interior Cozy Pass: the other eleven interiors use the kit, keep stations reachable and handle shrunk save tiles', () => {
  const built = buildHollowWorld();
  const ow = built.locations.get(OVERWORLD_KEY);
  const probe = (tx, ty) => ({ x: tx * SIM_TILE + 16, y: ty * SIM_TILE + 24, width: 32, height: 32 });
  const parked = { isFarmer: true, getBoundingBox: () => ({ x: -9999, y: -9999, width: 1, height: 1 }) };

  // [key, width, height, doorX, signature props [kind, tx, ty, w, h]]
  const rooms = [
    ['Forge', 12, 9, 6, [['furnace', 8, 1, 2, 2], ['anvil', 2, 2, 2, 1], ['rack', 8, 4, 2, 1], ['counter', 2, 4, 2, 1]]],
    ['Apothecary', 12, 9, 6, [['press', 8, 1, 2, 2], ['counter', 2, 2, 2, 1], ['window', 4, 1, 2, 1]]],
    ['Diner', 14, 10, 7, [['counter', 2, 2, 3, 1], ['booth', 1, 5, 2, 2], ['booth', 11, 5, 2, 2], ['table', 8, 3, 2, 2]]],
    ['Watchtower', 11, 9, 5, [['bench', 7, 1, 2, 1], ['table', 4, 3, 2, 2], ['rack', 1, 5, 2, 1]]],
    ['Clinic', 13, 9, 6, [['bedClinic', 10, 2, 2, 2], ['bench', 2, 5, 2, 1], ['counter', 2, 2, 2, 1]]],
    ['Church', 14, 10, 7, [['altar', 5, 2, 3, 1], ['window', 6, 1, 2, 1]]],
    ['ColonyHouse', 15, 10, 7, [['stove', 12, 5, 2, 2], ['bed', 10, 1, 2, 2], ['bed', 12, 1, 2, 2], ['table', 5, 4, 2, 2], ['bench', 4, 7, 2, 1]]],
    ['Greenhouse', 14, 10, 7, [['table', 2, 7, 2, 2], ['planter', 3, 4, 1, 1], ['planter', 11, 4, 1, 1]]],
    ['CabinOne', 12, 9, 6, [['bed', 1, 1, 2, 2], ['table', 7, 1, 2, 2]]],
    ['CabinTwo', 12, 9, 6, [['bed', 8, 2, 2, 2], ['table', 2, 4, 2, 2]]],
    ['OldMill', 14, 10, 7, [['millstone', 8, 3, 2, 2], ['table', 3, 3, 2, 2], ['sacks', 2, 6, 2, 1], ['table', 10, 7, 2, 2]]],
  ];
  const reachedByRoom = new Map();
  for (const [key, width, height, doorX, signatures] of rooms) {
    const loc = built.locations.get(key);
    assert.ok(loc, `${key} exists`);
    assert.equal(loc.width, width, `${key} width`);
    assert.equal(loc.height, height, `${key} height`);
    const entry = { x: doorX, y: height - 3 };
    assert.deepEqual(loc.entryTile, entry, `${key} entryTile is two north of the door`);
    assert.ok(loc.warps.get(`${doorX},${height - 1}`)?.key === OVERWORLD_KEY, `${key} south door exits`);
    assert.equal(loc.interactableAt(doorX, height - 1)?.kind, 'door', `${key} door interactable`);
    const doorWarp = [...ow.warps.values()].find((w) => w.key === key);
    assert.ok(doorWarp, `${key} overworld door warp exists`);
    assert.deepEqual(
      { x: doorWarp.x, y: doorWarp.y, facing: doorWarp.facing },
      { x: entry.x, y: entry.y, facing: 0 },
      `${key} overworld door lands on the entry tile facing up`,
    );

    const walkable = (tx, ty) =>
      tx >= 0 && ty >= 0 && tx < width && ty < height && !loc.isCollidingPosition(probe(tx, ty), parked);

    // Every prop sits inside the floor ring; solid multi-tile props block every footprint tile.
    for (const prop of loc.objects.values()) {
      assert.ok(prop.tx >= 1 && prop.ty >= 1 && prop.tx + prop.w <= width - 1 && prop.ty + prop.h <= height - 1,
        `${key} ${prop.kind} (${prop.tx},${prop.ty}) ${prop.w}x${prop.h} fits the room`);
      if (prop.decal || prop.isPassable()) continue;
      for (let dy = 0; dy < prop.h; dy++) {
        for (let dx = 0; dx < prop.w; dx++) {
          const px = prop.tx + dx;
          const py = prop.ty + dy;
          assert.equal(walkable(px, py), false, `${key} ${prop.kind} footprint (${px},${py}) blocks`);
          assert.equal(loc.isWalkableTile(px, py), false, `${key} ${prop.kind} footprint (${px},${py}) not walkable`);
        }
      }
    }
    for (const [kind, tx, ty, w, h] of signatures) {
      const prop = loc.getObjectAt(tx, ty);
      assert.ok(prop, `${key} signature ${kind} at (${tx},${ty}) exists`);
      assert.deepEqual([prop.kind, prop.w, prop.h], [kind, w, h], `${key} signature ${kind} (${tx},${ty}) footprint`);
    }
    assert.ok([...loc.objects.values()].some((p) => p.decal && p.kind === 'rug'), `${key} has a rug decal`);

    // BFS from the entry tile over walkable floor.
    const reached = new Set([`${entry.x},${entry.y}`]);
    const queue = [[entry.x, entry.y]];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const k = `${nx},${ny}`;
        if (reached.has(k) || !walkable(nx, ny)) continue;
        reached.add(k);
        queue.push([nx, ny]);
      }
    }
    reachedByRoom.set(key, reached);
    assert.equal(reached.has(`${doorX},${height - 1}`), true, `${key} exit door reachable from entry`);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (walkable(x, y)) assert.equal(reached.has(`${x},${y}`), true, `${key} floor (${x},${y}) reachable`);
      }
    }
    for (const prop of loc.objects.values()) {
      if (prop.decal) continue;
      let reachable = false;
      for (let dy = 0; dy < prop.h && !reachable; dy++) {
        for (let dx = 0; dx < prop.w && !reachable; dx++) {
          const px = prop.tx + dx;
          const py = prop.ty + dy;
          if (prop.isPassable() && reached.has(`${px},${py}`)) reachable = true;
          for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (reached.has(`${px + nx},${py + ny}`)) reachable = true;
          }
        }
      }
      assert.equal(reachable, true, `${key} ${prop.kind} at (${prop.tx},${prop.ty}) is reachable from the entry tile`);
    }
    // Every townsfolk work/indoor anchor in this interior stays on walkable floor.
    for (const npc of Object.values(TOWNSFOLK)) {
      for (const state of ['work', 'indoor']) {
        const anchor = npc.routine[state];
        if (anchor?.location !== key) continue;
        assert.equal(
          reached.has(`${anchor.tile.x},${anchor.tile.y}`),
          true,
          `${npc.id}.${state} anchor (${anchor.tile.x},${anchor.tile.y}) is walkable in ${key}`,
        );
      }
    }
  }

  // Station anchors keep their documented tiles and each is grabbable from a reachable neighbour.
  const stationApproaches = [
    ['Greenhouse', 3, 4, 3, 5], ['Greenhouse', 5, 4, 5, 5], ['Greenhouse', 9, 4, 9, 5], ['Greenhouse', 11, 4, 11, 5],
    ['OldMill', 8, 3, 7, 3], ['OldMill', 3, 3, 2, 3], ['OldMill', 12, 3, 11, 3], ['OldMill', 2, 6, 2, 7],
    ['ColonyHouse', 12, 5, 11, 5], ['Clinic', 10, 2, 9, 2], ['Church', 11, 3, 11, 4],
    ['CabinOne', 9, 6, 8, 6], ['CabinTwo', 8, 2, 7, 2],
  ];
  const seenStations = new Set();
  for (const [key, tx, ty, ax, ay] of stationApproaches) {
    const loc = built.locations.get(key);
    assert.equal(loc.interactableAt(tx, ty)?.kind, 'station', `${key} station (${tx},${ty})`);
    assert.ok(loc.getObjectAt(tx, ty) != null, `${key} station (${tx},${ty}) sits on its prop anchor`);
    assert.equal(reachedByRoom.get(key).has(`${ax},${ay}`), true, `${key} station approach (${ax},${ay}) is reachable`);
    assert.equal(Math.abs(ax - tx) + Math.abs(ay - ty), 1, `${key} approach (${ax},${ay}) is adjacent to (${tx},${ty})`);
    seenStations.add(`${key}:${tx},${ty}`);
  }
  for (const [key, loc] of built.locations) {
    for (const [k, info] of loc.interactables) {
      if (info.kind === 'station') {
        assert.ok(seenStations.has(`${key}:${k}`), `unpinned station ${key} (${k}) stays covered`);
      }
    }
  }

  // Signature pieces route to their Q-169 interior_big cells.
  const bigImg = { tag: 'interior_big' };
  const expectBig = (prop, sx, sy, sw, sh, label) => {
    const ctx = makeMockCtx();
    paintProp(ctx, { solid: true, variant: 0, ...prop }, { interior_big: bigImg });
    assert.equal(ctx.draws.length, 1, `${label}: one draw`);
    assert.deepEqual(
      { image: ctx.draws[0].image, sx: ctx.draws[0].sx, sy: ctx.draws[0].sy, sw: ctx.draws[0].sw, sh: ctx.draws[0].sh },
      { image: bigImg, sx, sy, sw, sh },
      label,
    );
  };
  expectBig({ kind: 'furnace', tx: 8, ty: 1, w: 2, h: 2 }, 0, 64, 32, 32, 'furnace 2x2 → furnaceBig');
  expectBig({ kind: 'press', tx: 8, ty: 1, w: 2, h: 2 }, 48, 64, 32, 32, 'press 2x2 → pressBig');
  expectBig({ kind: 'stove', tx: 12, ty: 5, w: 2, h: 2 }, 96, 64, 32, 32, 'hearth 2x2 → hearthBig');
  expectBig({ kind: 'millstone', tx: 8, ty: 3, w: 2, h: 2 }, 0, 96, 32, 32, 'millstone 2x2 → millstoneBig');
  expectBig({ kind: 'booth', tx: 1, ty: 5, w: 2, h: 2 }, 48, 96, 32, 32, 'booth 2x2 → boothBig');
  expectBig({ kind: 'bedClinic', tx: 10, ty: 2, w: 2, h: 2 }, 96, 96, 32, 32, 'bedClinic 2x2 → bedClinic');
  expectBig({ kind: 'counter', tx: 2, ty: 2, w: 3, h: 1 }, 0, 128, 48, 16, 'counter 3x1 → counterLong');
  expectBig({ kind: 'altar', tx: 5, ty: 2, w: 3, h: 1 }, 48, 128, 48, 16, 'altar 3x1 → altarBig');
  expectBig({ kind: 'sacks', tx: 2, ty: 6, w: 2, h: 1 }, 96, 128, 32, 16, 'sacks 2x1 → sacksWide');
  expectBig({ kind: 'anvil', tx: 2, ty: 2, w: 2, h: 1 }, 0, 160, 32, 16, 'anvil 2x1 → anvilWide');
  expectBig({ kind: 'rack', tx: 8, ty: 4, w: 2, h: 1 }, 48, 160, 32, 16, 'rack 2x1 → rackWide');
  expectBig({ kind: 'bench', tx: 7, ty: 1, w: 2, h: 1 }, 96, 160, 32, 16, 'bench 2x1 → benchWide');
  expectBig({ kind: 'window', tx: 6, ty: 1, w: 2, h: 1, variant: 1 }, 96, 32, 32, 16, 'chapel window 2x1 → windowChapel');
  for (const kind of ['furnace', 'press', 'stove', 'millstone', 'booth', 'counter', 'altar', 'sacks', 'anvil', 'rack', 'bench', 'window', 'bedClinic']) {
    const ctx = makeMockCtx();
    paintProp(ctx, { kind, tx: 1, ty: 1, w: 2, h: 2, solid: true, variant: kind === 'window' ? 1 : 0 }, null);
    assert.equal(ctx.draws.length, 0, `${kind}: null atlases draw no sprite`);
    assert.ok(ctx.rects.length >= 2, `${kind}: procedural fallback still paints`);
  }

  // Save-arrival fallback for the resized rooms: a legacy tile now outside the wall ring snaps to
  // entryTile, while a still-walkable tile keeps its saved position.
  const hostSession = (locations, farmer) => new GameSession({
    ruleset: stardewDemoRuleset, locations, activeLocationKey: OVERWORLD_KEY, farmer, rng: null,
  });
  const source = hostSession(buildHollowWorld().locations, new Farmer({ tileSize: 64, stamina: 100, collides: () => false }));
  for (const [key, tx, ty, ex, ey] of [['Forge', 12, 8, 6, 6], ['ColonyHouse', 15, 10, 7, 7], ['OldMill', 14, 9, 7, 7]]) {
    const payload = JSON.parse(JSON.stringify(source.exportSnapshot()));
    payload.state.location = { key, tx, ty, x: tx * 64, y: ty * 64, facing: 2 };
    const farmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
    const target = hostSession(buildHollowWorld().locations, farmer);
    target.importSnapshot(payload);
    assert.equal(target.activeLocationKey, key, `${key} stale location still loads`);
    assert.deepEqual({ x: farmer.tile.x, y: farmer.tile.y }, { x: ex, y: ey }, `${key} legacy (${tx},${ty}) snaps to the entry tile`);
  }
  const keepPayload = JSON.parse(JSON.stringify(source.exportSnapshot()));
  keepPayload.state.location = { key: 'Diner', tx: 6, ty: 4, x: 6 * 64 + 12, y: 4 * 64 + 8, facing: 2 };
  const keepFarmer = new Farmer({ tileSize: 64, stamina: 100, collides: () => false });
  const keep = hostSession(buildHollowWorld().locations, keepFarmer);
  keep.importSnapshot(keepPayload);
  assert.deepEqual({ x: keepFarmer.tile.x, y: keepFarmer.tile.y }, { x: 6, y: 4 }, 'a still-walkable Diner tile is preserved');
  assert.deepEqual({ x: keepFarmer.position.x, y: keepFarmer.position.y }, { x: 6 * 64 + 12, y: 4 * 64 + 8 }, 'sub-tile Diner position preserved');
});

check('Q-170 exterior facades: every overworld building has a styled facade, baked tiles hand off to buildingArt, and unstyled footprints keep the old tiles', () => {
  const built = buildHollowWorld();
  const ow = built.locations.get(OVERWORLD_KEY);
  const styleSet = [...BUILDING_STYLE_NAMES].sort();
  assert.equal(ow.footprints.length, 12, 'twelve overworld building footprints');
  assert.deepEqual(ow.footprints.map((fp) => fp.style).sort(), styleSet, 'each style is used once');
  for (const fp of ow.footprints) {
    assert.equal(hasBuildingStyle(fp.style), true, `${fp.style} is a known style`);
    const inFp = ow.litWindows.filter(
      (w) => w.x >= fp.x0 && w.y >= fp.y0 && w.x + w.w - 1 <= fp.x1 && w.y + w.h - 1 <= fp.y1,
    );
    assert.equal(inFp.length, 2, `${fp.style} has two lit windows inside its footprint`);
  }
  const recordCtx = () => {
    const rects = [];
    const ctx = {
      fillStyle: '',
      save() {},
      restore() {},
      fillRect(x, y, w, h) { rects.push([x, y, w, h, this.fillStyle]); },
    };
    return { ctx, rects };
  };
  const signatures = new Map();
  for (const fp of ow.footprints) {
    const bw = (fp.x1 - fp.x0 + 1) * 16;
    const bh = (fp.y1 - fp.y0 + 1) * 16;
    const bx = fp.x0 * 16;
    const by = fp.y0 * 16;
    const a = recordCtx();
    const meta = paintBuildingExterior(a.ctx, fp, ow.litWindows);
    assert.ok(meta, `${fp.style}: metadata returned`);
    assert.equal(meta.style, fp.style);
    const north = fp.doorY === fp.y0;
    assert.equal(meta.north, north, `${fp.style}: door side`);
    assert.equal(meta.windows.length, 2, `${fp.style}: two window units painted`);
    assert.equal(meta.roof.w, bw);
    assert.equal(meta.roof.h, 32, `${fp.style}: two-tile roof band`);
    if (north) {
      assert.equal(meta.roof.y + meta.roof.h, bh, `${fp.style}: north-facing roof strip sits at the bottom`);
      assert.equal(meta.wall.y, 0, `${fp.style}: north-facing facade starts at the top`);
      assert.equal(meta.door.y, 0, `${fp.style}: north-facing door is on the top row`);
    } else {
      assert.equal(meta.roof.y, 0, `${fp.style}: south-facing roof sits at the top`);
      assert.equal(meta.wall.y, 32, `${fp.style}: south-facing facade starts under the roof`);
      assert.equal(meta.door.y, bh - 16, `${fp.style}: south-facing door is on the bottom row`);
    }
    assert.equal(meta.calls, a.rects.length, `${fp.style}: call count matches rect count`);
    assert.ok(a.rects.length > 250, `${fp.style}: rich facade (${a.rects.length} rects)`);
    // Every rect stays in/near the footprint (chimneys, steeples, awnings and steps overhang a few px).
    for (const [x, y, w, h] of a.rects) {
      assert.ok(w > 0 && h > 0, `${fp.style}: positive rect`);
      assert.ok(x >= bx - 4 && x + w <= bx + bw + 4, `${fp.style}: rect x ${x} inside horizontal bounds`);
      assert.ok(y >= by - 24 && y + h <= by + bh + 6, `${fp.style}: rect y ${y} inside vertical bounds`);
    }
    // Deterministic: a second paint produces the identical rect list.
    const b = recordCtx();
    paintBuildingExterior(b.ctx, fp, ow.litWindows);
    assert.deepEqual(b.rects, a.rects, `${fp.style}: deterministic paint`);
    // Distinct styles paint distinct facades.
    const sig = a.rects.slice(0, 40).map((r) => r.join(',')).join('|');
    assert.equal(signatures.has(sig), false, `${fp.style}: unique facade signature`);
    signatures.set(sig, fp.style);
    // A styled footprint bakes through HollowLocation.bakeTerrain with zero legacy tile sprites.
    const created = [];
    const makeCanvas = () => {
      const ctx = makeMockCtx();
      const canvas = { width: 0, height: 0, _ctx: ctx, getContext: () => ctx };
      created.push(canvas);
      return canvas;
    };
    const savedDocument = globalThis.document;
    globalThis.document = { createElement: () => makeCanvas() };
    try {
      const loc = new HollowLocation({
        key: `Styled_${fp.style}`, name: 'Styled', width: 6, height: 4,
        isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 7,
      });
      loc.building(1, 0, 4, 2, 2, 2, fp.style);
      loc.litWindows.push({ x: 1, y: 1, w: 2, h: 1 });
      loc.bakeTerrain({ terrain: { tag: 'terrain' } });
      const ctx = created[0]._ctx;
      const legacyCells = new Set(['64,64', '80,64', '96,64', '112,64']);
      const inFootprint = ctx.draws.filter(
        (d) => d.dx >= 16 && d.dy >= 0 && d.dx < 80 && d.dy < 48,
      );
      assert.equal(inFootprint.length, 0, `${fp.style}: styled footprint draws no flat terrain tiles`);
      assert.equal(
        ctx.draws.some((d) => legacyCells.has(`${d.sx},${d.sy}`) && d.dx >= 16 && d.dy >= 0 && d.dx < 80 && d.dy < 48),
        false,
        `${fp.style}: no roofExt/wallExt/doorExt/windowPane sprite inside the styled footprint`,
      );
      // buildingArt's base fills cover the roof and facade bands exactly.
      const hasRect = (x, y, w, h) => ctx.rects.some((r) => r[0] === x && r[1] === y && r[2] === w && r[3] === h);
      assert.equal(hasRect(16, 0, 64, 32), true, `${fp.style}: roof base rect painted`);
      assert.equal(hasRect(16, 32, 64, 16), true, `${fp.style}: facade base rect painted`);
      // The lit window rect (tile 1..2,1..1 => art 16,16,32,16) gets a framed window unit.
      assert.equal(ctx.rects.some((r) => r[0] === 16 && r[1] === 16 && r[2] === 32 && r[3] === 16 && r[4] !== 'rgba(0,0,0,0)'), true,
        `${fp.style}: window frame painted over the lit window rect`);
      // Null atlas: styled facade still paints (fillRect only).
      const nullLoc = new HollowLocation({
        key: `StyledNull_${fp.style}`, name: 'StyledNull', width: 6, height: 4,
        isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 7,
      });
      nullLoc.building(1, 0, 4, 2, 2, 2, fp.style);
      nullLoc.litWindows.push({ x: 1, y: 1, w: 2, h: 1 });
      nullLoc.bakeTerrain(null);
      const nullCtx = created[1]._ctx;
      assert.equal(nullCtx.draws.length, 0, `${fp.style}: null atlas draws no sprites`);
      assert.equal(nullCtx.rects.some((r) => r[0] === 16 && r[1] === 0 && r[2] === 64 && r[3] === 32), true,
        `${fp.style}: styled facade paints procedurally with null atlas`);
      // Unstyled control: same footprint shape with no style keeps the legacy flat terrain tiles.
      const plain = new HollowLocation({
        key: 'PlainControl', name: 'Plain', width: 6, height: 4,
        isOutdoors: true, fill: TILE_TYPE.GRASS, seed: 7,
      });
      plain.building(1, 0, 4, 2, 2, 2);
      plain.litWindows.push({ x: 1, y: 1, w: 2, h: 1 });
      plain.bakeTerrain({ terrain: { tag: 'terrain' } });
      const plainCtx = created[2]._ctx;
      for (const [sx, sy] of [[80, 64], [64, 64], [96, 64], [112, 64]]) {
        assert.equal(
          plainCtx.draws.some((d) => d.sx === sx && d.sy === sy),
          true,
          `unstyled footprint still draws legacy terrain cell ${sx},${sy}`,
        );
      }
    } finally {
      if (savedDocument === undefined) delete globalThis.document;
      else globalThis.document = savedDocument;
    }
  }
});

check('Q-171 night fog: density ramps with darkness, banks drift in world space, and the layer draws outdoors only', () => {
  // Density curve: none through the day, ramp from the 18:00 curfew, full at the 19:30 nightfall.
  assert.equal(fogDensityAt(360), 0, 'dawn: no fog');
  assert.equal(fogDensityAt(960), 0, 'amber hour: no fog');
  assert.equal(fogDensityAt(1080), 0, 'curfew edge: fog has not started');
  const mid = fogDensityAt(1125);
  assert.ok(mid > 0.45 && mid < 0.55, `halfway to nightfall is ~0.5 density, got ${mid}`);
  assert.equal(fogDensityAt(1170), 1, 'nightfall: full fog');
  assert.equal(fogDensityAt(1320), 1, 'deep night: full fog');

  // The deterministic world-space bank field.
  const pxW = 120 * 64;
  const pxH = 96 * 64;
  const field0 = fogBankField({ pixelWidth: pxW, pixelHeight: pxH, drift: 0 });
  const field0b = fogBankField({ pixelWidth: pxW, pixelHeight: pxH, drift: 0 });
  assert.deepEqual(field0, field0b, 'fog field is deterministic');
  const cols = Math.ceil(120 / FOG_BANK_SPACING_TILES);
  const rows = Math.ceil(96 / (FOG_BANK_SPACING_TILES * 0.75));
  assert.equal(field0.length, cols * rows, 'one bank per fog grid cell');
  for (const b of field0) {
    assert.ok(b.x >= 0 && b.x < pxW && b.y >= 0 && b.y < pxH, 'bank centre wraps inside the map');
    assert.ok(b.radiusTiles >= 4 && b.radiusTiles <= 7.2, 'bank radius in tiles');
    assert.ok(b.alpha >= 0.55 && b.alpha <= 1, 'bank alpha multiplier in range');
  }
  const fieldLater = fogBankField({ pixelWidth: pxW, pixelHeight: pxH, drift: 12 });
  assert.notDeepEqual(
    fieldLater.map((b) => [Math.round(b.x), Math.round(b.y)]),
    field0.map((b) => [Math.round(b.x), Math.round(b.y)]),
    'banks drift with time',
  );
  assert.deepEqual(fogBankField({ pixelWidth: 0, pixelHeight: 10, drift: 0 }), [], 'empty bounds → no banks');

  // A recording mock context for gradients + arcs + rects.
  const makeFogCtx = () => {
    const ops = [];
    const ctx = {
      globalCompositeOperation: 'source-over', globalAlpha: 1, fillStyle: '',
      save() { ops.push(['save']); },
      restore() { ops.push(['restore']); },
      translate(x, y) { ops.push(['translate', x, y]); },
      scale(x, y) { ops.push(['scale', x, y]); },
      beginPath() { ops.push(['begin']); },
      arc(x, y, r) { ops.push(['arc', x, y, r]); },
      fill() { ops.push(['fill', this.fillStyle]); },
      fillRect(x, y, w, h) { ops.push(['rect', this.fillStyle, x, y, w, h]); },
      createLinearGradient(x0, y0, x1, y1) {
        const g = { kind: 'linear', x0, y0, x1, y1, stops: [], addColorStop(o, c) { g.stops.push([o, c]); } };
        return g;
      },
      createRadialGradient(x0, y0, r0, x1, y1, r1) {
        const g = { kind: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { g.stops.push([o, c]); } };
        return g;
      },
    };
    return { ctx, ops };
  };
  const locOverworld = { isOutdoors: true, width: 120, height: 96, pixelWidth: pxW, pixelHeight: pxH };
  const camera = {
    worldToLogical: (x, y) => ({ x: (x - pxW / 2) * 0.25 + 213, y: (y - pxH / 2) * 0.25 + 98 }),
  };
  const eng = { view: { logicalWidth: 426, logicalHeight: 197 } };
  const makeLayer = ({ loc = locOverworld, clock = 1320, drift = 0, dark = false } = {}) => {
    const layer = createNightFogLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc },
      world: { clock }, state: { drift }, camera, isDarkLocation: () => dark,
    });
    return layer;
  };
  const gradientOps = (ops) => ops.filter((op) => (op[0] === 'rect' || op[0] === 'fill') && op[1]?.stops);
  const countKind = (ops, kind) => gradientOps(ops).filter((op) => op[1].kind === kind).length;
  const radialAlpha = (ops) => {
    let max = 0;
    for (const op of gradientOps(ops)) {
      if (op[1].kind !== 'radial') continue;
      for (const [, color] of op[1].stops) {
        const m = /,([0-9.]+)\)$/.exec(color);
        if (m) max = Math.max(max, Number(m[1]));
      }
    }
    return max;
  };

  // Day: nothing. Dusk mid-ramp: fog begins. Night: denser fog.
  const day = makeFogCtx();
  makeLayer({ clock: 720 }).draw(day.ctx, eng);
  assert.equal(day.ops.length, 0, 'no fog during the day');
  const dusk = makeFogCtx();
  makeLayer({ clock: 1125 }).draw(dusk.ctx, eng);
  const night = makeFogCtx();
  makeLayer({ clock: 1320 }).draw(night.ctx, eng);
  assert.ok(dusk.ops.length > 0, 'fog starts as the dark comes on (curfew -> nightfall)');
  assert.ok(countKind(dusk.ops, 'radial') >= 2, 'dusk draws drifting fog-bank lobes');
  assert.ok(countKind(dusk.ops, 'linear') >= 8, 'dusk draws haze bands + edge veils');
  assert.ok(countKind(night.ops, 'radial') >= 2, 'night draws drifting fog-bank lobes');
  assert.ok(radialAlpha(night.ops) > radialAlpha(dusk.ops), 'night fog is denser than dusk fog');

  // Determinism and drifting: same drift → identical ops; changing drift moves the banks.
  const nightA = makeFogCtx();
  makeLayer({ clock: 1320, drift: 5 }).draw(nightA.ctx, eng);
  const nightB = makeFogCtx();
  makeLayer({ clock: 1320, drift: 5 }).draw(nightB.ctx, eng);
  const opsKey = (ops) => JSON.stringify(ops);
  assert.equal(opsKey(nightA.ops), opsKey(nightB.ops), 'fog is deterministic at a fixed drift');
  const nightC = makeFogCtx();
  makeLayer({ clock: 1320, drift: 9 }).draw(nightC.ctx, eng);
  assert.notEqual(opsKey(nightA.ops), opsKey(nightC.ops), 'fog banks drift with state.drift');

  // Outdoors only: interiors and the dark Mine stay clear; the farm is outdoors and gets fog.
  const indoor = makeFogCtx();
  makeLayer({ clock: 1320, loc: { ...locOverworld, isOutdoors: false } }).draw(indoor.ctx, eng);
  assert.equal(indoor.ops.length, 0, 'interiors never see the night fog');
  const mine = makeFogCtx();
  makeLayer({ clock: 1320, dark: true }).draw(mine.ctx, eng);
  assert.equal(mine.ops.length, 0, 'dark Mine locations never see the night fog');
  const farm = makeFogCtx();
  const farmLoc = { isOutdoors: true, width: 80, height: 60, pixelWidth: 80 * 64, pixelHeight: 60 * 64 };
  makeLayer({ clock: 1320, loc: farmLoc }).draw(farm.ctx, eng);
  assert.ok(farm.ops.length > 0, 'the outdoor farm gets the night fog');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
