/**
 * verify-milestone6.mjs — Milestone 6 checks: the Web Audio cue rules (headless half), the
 * Stage B sprite-registry lookups and fallbacks, and the touch-controls input mapping.
 *
 * The contract this file exists to protect so far (Gate-1 consult, thread a5402760):
 *   - `js/audio/cueRules.js` stays PURE and is the single owner of the audio tuning: the cricket
 *     window IS HollowClock's night window (nightfall -> pass-out), the silence radius is 8 tiles
 *     INCLUSIVE (the Night-1 rail watcher's exact standoff must land in dead silence), the fade
 *     band is 12 -> 8 tiles linear, the curfew bell rings once per day on the 18:00 crossing and
 *     only outdoors, and the latch re-syncs from the clock instead of accumulating.
 *   - Stage B is opt-in twice over: a descriptor must carry a `sprite:` frame AND the caller must
 *     pass the loaded bundle. `atlases` null keeps every painter on its Stage A procedural shape
 *     (the draw-count floors the template tests pin), a sheet that failed to load falls through to
 *     the procedural stub, and the registry's two fallback descriptors deliberately carry no
 *     sprite. The committed PNGs are pinned against the layout table's derived dimensions, and
 *     every registry frame must sit inside its sheet's bounds.
 *
 * No DOM is needed: every module under test is Node-safe by contract (the atlas loader resolves an
 * empty bundle when `Image` is not a function, and the painters take `atlases = null`).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Headless modules under test
// ---------------------------------------------------------------------------
import {
  HOLLOWED_SILENCE_RADIUS_TILES,
  CRICKET_FADE_START_TILES,
  CURFEW_BELL_TOLLS,
  AUDIO_CUES,
  cricketAmbient,
  curfewBellEdge,
  syncBellLatch,
  soundtrackAt,
  MUSIC_THREAT_START_TILES,
  MUSIC_THREAT_FULL_TILES,
  MUSIC_DUCK_FACTOR,
  MUSIC_STEP_SECONDS,
  MUSIC_MOODS,
  MUSIC_MELODIES,
  MUSIC_ARCHETYPE_THREAT_WEIGHT,
} from '../js/audio/cueRules.js';
import {
  CURFEW_MINUTE,
  NIGHTFALL_MINUTE,
  DAY_END_MINUTE,
} from '../js/lighting/HollowClock.js';
import { MINE_TILES } from '../js/constants.js';
import { FACING } from '../js/characters/Character.js';
import { HoeDirt, DIRT_STATE } from '../js/terrain/HoeDirt.js';
import { Grass, SPRING_GRASS } from '../js/terrain/Grass.js';
import { Tree } from '../js/terrain/Tree.js';
import { TILE_TYPE } from '../games/harvest-hollow/constants.js';
import {
  SPRITE_FRAME,
  SPRITE_SHEETS,
  SPRITE_SHEET_NAMES,
  spriteFrame,
  spriteSheetSize,
} from '../games/harvest-hollow/ruleset/spriteLayout.js';
import { demoThemeRegistry } from '../games/harvest-hollow/ruleset/themeRegistry.js';
import { drawEntity } from '../games/harvest-hollow/render/renderer.js';
import { loadSpriteAtlases, resolveSpriteSheet, drawSpriteFrame } from '../games/harvest-hollow/render/spriteArt.js';
import { createTouchMode, TOUCH_REVERT_COOLDOWN_MS, GAMEPLAY_ESCAPE_CODES } from '../games/harvest-hollow/touch/touchMode.js';
import { createTouchControls, TOUCH_STICK_RADIUS, TOUCH_LANTERN_HOLD_MS } from '../games/harvest-hollow/touch/TouchControls.js';
import { createPauseOverlay } from '../games/harvest-hollow/touch/PauseOverlay.js';
import { createDialogueOverlay } from '../games/harvest-hollow/render/DialogueOverlay.js';
import { contextAction, promptVerb, INTERACTABLE_ACTION_LABELS } from '../games/harvest-hollow/touch/contextAction.js';
import { armOpeningClickGuard } from '../games/harvest-hollow/touch/clickGuard.js';
import { shouldFlushAutoSave } from '../games/harvest-hollow/world/autosaveGuard.js';
import {
  createTouchInputState,
  TOUCH_STICK_DEADZONE,
  TOUCH_RUN_ENGAGE_RADIUS,
  TOUCH_RUN_RELEASE_RADIUS,
} from '../games/harvest-hollow/touch/touchInput.js';
import {
  paintPlayerArt,
  paintMonsterArt,
  paintNpcArt,
  paintProp,
  paintStoneObject,
  paintChest,
  paintShippingBin,
  tileName,
} from '../games/harvest-hollow/render/painters.js';
// The generator's CRC32, imported for its reference-vector check only — the module is argv-guarded,
// so importing it never writes the sheets.
import { crc32 } from '../scripts/generate-stageb-assets.mjs';

// ---------------------------------------------------------------------------
// Harness (same shape as verify-milestone5.mjs, plus async support for the
// atlas-loader check — pending promises are awaited before the summary prints)
// ---------------------------------------------------------------------------
const results = [];
const pending = [];
function check(name, fn) {
  try {
    const out = fn();
    if (out && typeof out.then === 'function') {
      pending.push(
        out.then(
          () => results.push(`PASS  ${name}`),
          (error) => results.push(`FAIL  ${name}\n      ${error.message}`),
        ),
      );
      return;
    }
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Section 1 — js/audio/cueRules.js: the cricket ambient, the silence rule, the bell
// ---------------------------------------------------------------------------

check('Section 1: tuning constants are the consult numbers (8 / 12 / 3)', () => {
  assert.equal(HOLLOWED_SILENCE_RADIUS_TILES, 8);
  assert.equal(CRICKET_FADE_START_TILES, 12);
  assert.equal(CURFEW_BELL_TOLLS, 3);
});

check('Section 1: the cricket window IS the HollowClock night window (marks agree)', () => {
  // The rules module imports these marks — pin that the shell can rely on the same agreement:
  // nightfall 19:30 (1170) to the 2:00 AM pass-out (1560), curfew 18:00 (1080).
  assert.equal(NIGHTFALL_MINUTE, 19 * 60 + 30);
  assert.equal(DAY_END_MINUTE, 26 * 60);
  assert.equal(CURFEW_MINUTE, 18 * 60);
  // One minute before nightfall is out; nightfall itself is in; the pass-out instant is out.
  assert.equal(cricketAmbient({ minute: NIGHTFALL_MINUTE - 1, isOutdoors: true, nearestHollowedTiles: null }).active, false);
  assert.equal(cricketAmbient({ minute: NIGHTFALL_MINUTE, isOutdoors: true, nearestHollowedTiles: null }).active, true);
  assert.equal(cricketAmbient({ minute: DAY_END_MINUTE, isOutdoors: true, nearestHollowedTiles: null }).active, false);
  assert.equal(cricketAmbient({ minute: DAY_END_MINUTE - 1, isOutdoors: true, nearestHollowedTiles: null }).active, true);
});

check('Section 1: indoors and daytime are dead — no cricket state at all', () => {
  // Indoors at night: inactive (the Mine never carries outdoor crickets, even dark at noon).
  const indoors = cricketAmbient({ minute: 1300, isOutdoors: false, nearestHollowedTiles: null });
  assert.deepEqual(indoors, { active: false, gain: 0 });
  // Outdoors in the day and in the pre-nightfall dusk: inactive.
  const day = cricketAmbient({ minute: 600, isOutdoors: true, nearestHollowedTiles: null });
  assert.deepEqual(day, { active: false, gain: 0 });
  const dusk = cricketAmbient({ minute: CURFEW_MINUTE + 60, isOutdoors: true, nearestHollowedTiles: null });
  assert.deepEqual(dusk, { active: false, gain: 0 });
  // A non-boolean isOutdoors degrades to indoor (feature-test, never throws).
  assert.deepEqual(cricketAmbient({ minute: 1300, isOutdoors: undefined, nearestHollowedTiles: null }), { active: false, gain: 0 });
});

check('Section 1: night with no Hollowed holds full gain', () => {
  assert.deepEqual(cricketAmbient({ minute: 1300, isOutdoors: true, nearestHollowedTiles: null }), { active: true, gain: 1 });
});

check('Section 1: the silence ramp is linear 12 -> 8 and DEAD at <= 8 (inclusive boundary)', () => {
  const g = (d) => cricketAmbient({ minute: 1300, isOutdoors: true, nearestHollowedTiles: d }).gain;
  assert.equal(g(12), 1); // fade starts
  assert.equal(g(13), 1); // beyond the band: full
  assert.equal(g(200), 1); // far away: full
  assert.equal(g(10), 0.5); // mid-band: linear midpoint
  assert.equal(g(8), 0); // the pinned boundary: EXACTLY 8.0 tiles is dead silence
  assert.equal(g(7.9), 0); // closer: dead
  assert.equal(g(0), 0); // on top of the player: dead
  // The Night-1 rail watcher parks at exactly the 8-tile standoff — its resting spot silences.
  assert.equal(g(8.0), 0);
});

check('Section 1: the curfew bell rings once, on the outdoor 18:00 crossing', () => {
  // The crossing tick outdoors: rung once, latch closes.
  const ring = curfewBellEdge({ prevMinute: CURFEW_MINUTE - 1, minute: CURFEW_MINUTE, isOutdoors: true, bellRungToday: false });
  assert.deepEqual(ring, { rung: true, bellRungToday: true });
  // The next tick (past the crossing): no re-ring even with the latch reset — the latch is what holds.
  const after = curfewBellEdge({ prevMinute: CURFEW_MINUTE, minute: CURFEW_MINUTE + 1, isOutdoors: true, bellRungToday: true });
  assert.deepEqual(after, { rung: false, bellRungToday: true });
  // A second crossing attempt with the latch already closed never re-rings (belt-and-braces).
  const stuck = curfewBellEdge({ prevMinute: CURFEW_MINUTE - 1, minute: CURFEW_MINUTE, isOutdoors: true, bellRungToday: true });
  assert.deepEqual(stuck, { rung: false, bellRungToday: true });
});

check('Section 1: an indoor crossing closes the latch WITHOUT ringing (the moment passed)', () => {
  // In the Mine at 18:00: no bell, but the day's latch closes — it must not re-ring on the way out.
  const missed = curfewBellEdge({ prevMinute: CURFEW_MINUTE - 1, minute: CURFEW_MINUTE, isOutdoors: false, bellRungToday: false });
  assert.deepEqual(missed, { rung: false, bellRungToday: true });
  // Stepping outside an hour later: the day is done — no ring.
  const later = curfewBellEdge({ prevMinute: CURFEW_MINUTE + 59, minute: CURFEW_MINUTE + 60, isOutdoors: true, bellRungToday: true });
  assert.deepEqual(later, { rung: false, bellRungToday: true });
});

check('Section 1: an evening resume never phantom-tolls (prev already past the curfew)', () => {
  // A load that lands at 8 PM: the first tick's prev == minute, both past the curfew — no edge.
  const resume = curfewBellEdge({ prevMinute: 1200, minute: 1200, isOutdoors: true, bellRungToday: true });
  assert.deepEqual(resume, { rung: false, bellRungToday: true });
});

check('Section 1: the latch re-syncs from the clock (dawn false, curfew-onward true)', () => {
  assert.equal(syncBellLatch(6 * 60), false); // ADVANCE_DAY / KeyR land at dawn — the day's bell is ahead
  assert.equal(syncBellLatch(CURFEW_MINUTE - 1), false);
  assert.equal(syncBellLatch(CURFEW_MINUTE), true); // an 18:00 load closes the bell for the day
  assert.equal(syncBellLatch(1200), true); // an 8 PM load never phantom-tolls
});

check('Section 1: the cue vocabulary is frozen, complete, and carries no ambient name', () => {
  assert.ok(Object.isFrozen(AUDIO_CUES));
  const expected = [
    'curfewBell', 'torchSnuff', 'torchBurnout',
    'till', 'chop', 'clink', 'slash', 'pickup', 'doorCreak', 'warpWhoosh',
    'wailerScream', 'wailerWindup', 'wailerBurst',
    'watcherWhisper', 'thunder', 'bellEcho', 'beaconChime',
    'porchKnock', // M19 (Q-197)
  ];
  assert.deepEqual([...AUDIO_CUES].sort(), [...expected].sort());
  // The cricket loop is a sustained STATE (cricketAmbient), never a one-shot cue name.
  assert.ok(!AUDIO_CUES.includes('cricket'));
});

// ---------------------------------------------------------------------------
// Section 2 — Stage B: the sprite atlas. Layout bounds, the committed PNGs, the
// registry lookups, and the opt-in draw branches. Every check here pins the
// clean-fallback contract: no bundle / missing sheet / unknown cell all answer
// null and keep the Stage A procedural art.
// ---------------------------------------------------------------------------

/** Read one committed sheet just far enough for its IHDR dimensions. */
function readPngIhdr(sheet) {
  const here = dirname(fileURLToPath(import.meta.url));
  const bytes = readFileSync(join(here, '..', 'games', 'harvest-hollow', 'assets', `${sheet}.png`));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(bytes.subarray(0, 8).equals(signature), `${sheet}.png is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

check('Section 2: every layout cell sits inside its sheet bounds', () => {
  // Q-167: Stage C adds sheets beside the four Stage B sheets, which stay put. The exact sheet
  // list is pinned by tests/verify-stagec.mjs; this Stage B check only guards the original four.
  for (const stageB of ['terrain', 'props_buildings', 'characters_npcs', 'monsters_items']) {
    assert.ok(SPRITE_SHEET_NAMES.includes(stageB), `Stage B sheet ${stageB} must stay in the layout`);
  }
  for (const name of SPRITE_SHEET_NAMES) {
    const sheet = SPRITE_SHEETS[name];
    const { width, height } = spriteSheetSize(name);
    const cellW = sheet.cellW ?? SPRITE_FRAME;
    const cellH = sheet.cellH ?? SPRITE_FRAME;
    const cells = Object.keys(sheet.cells);
    assert.ok(cells.length > 0, `${name} paints at least one cell`);
    for (const cellName of cells) {
      const cell = sheet.cells[cellName];
      const frame = spriteFrame(name, cellName);
      assert.ok(frame, `${name}/${cellName} resolves`);
      // Stage B cells are 16x16; a Stage C cell may be larger (32x32 foliage trees) or declare its
      // own w/h (the 16x16 stump in the 32x32 grid).
      assert.equal(frame.sw, cell.w ?? cellW, `${name}/${cellName} width`);
      assert.equal(frame.sh, cell.h ?? cellH, `${name}/${cellName} height`);
      assert.ok(frame.sx >= 0 && frame.sx + frame.sw <= width, `${name}/${cellName} x within the sheet`);
      assert.ok(frame.sy >= 0 && frame.sy + frame.sh <= height, `${name}/${cellName} y within the sheet`);
    }
  }
  // Unknown sheet or cell answers null — the fallback signal, never a throw.
  assert.equal(spriteFrame('not_a_sheet', 'farmer'), null);
  assert.equal(spriteFrame('terrain', 'not_a_cell'), null);
});

check('Section 2: every committed sheet PNG matches the layout table dimensions', () => {
  for (const name of SPRITE_SHEET_NAMES) {
    const { width, height } = spriteSheetSize(name);
    const ihdr = readPngIhdr(name);
    assert.equal(ihdr.width, width, `${name}.png width`);
    assert.equal(ihdr.height, height, `${name}.png height`);
  }
});

check('Section 2: the PNG encoder matches the reference CRC32 check value', () => {
  // The standard IEEE check value for "123456789".
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

check('Section 2: registry lookups carry frames; the two fallbacks carry none', () => {
  // Mine tiles: the indexed entries carry cells; plain floor (index 0) answers null.
  const exit = demoThemeRegistry.describeTile(MINE_TILES.LADDER_UP_EXIT);
  assert.ok(exit && exit.sprite, 'the exit ladder carries a cell');
  assert.equal(demoThemeRegistry.describeTile(0), null, 'plain floor has no tile entry');
  // Objects: the boulder keeps its shape and gains a cell.
  const boulder = demoThemeRegistry.describeObject({ _name: 'Boulder' });
  assert.ok(boulder && boulder.sprite, 'the boulder carries a cell');
  // Debris: every mapped pebble carries its item cell; unknown ids fall to the spriteless curio.
  assert.ok(demoThemeRegistry.describeDebris('(O)390').sprite, 'stone debris carries a cell');
  assert.equal(demoThemeRegistry.describeDebris('(O)99999').sprite, undefined, 'the curio pebble carries no sprite');
  // Actors and items: the four new maps.
  const farmer = demoThemeRegistry.describeFarmer();
  assert.ok(farmer && farmer.sprite, 'the farmer has a cell');
  assert.ok(demoThemeRegistry.describeNpc('gideon')?.sprite, 'gideon has a cell');
  assert.equal(demoThemeRegistry.describeNpc('stranger'), null, 'an unknown portrait answers null');
  assert.ok(demoThemeRegistry.describeMonster('hollowed')?.sprite, 'the hollowed has a cell');
  assert.ok(demoThemeRegistry.describeMonster(undefined)?.sprite, 'an untagged monster maps to the slime');
  assert.equal(demoThemeRegistry.describeMonster('ghost'), null, 'an unknown archetype answers null');
  assert.ok(demoThemeRegistry.describeItem('(O)93')?.sprite, 'the torch has an icon');
  assert.equal(demoThemeRegistry.describeItem('(O)99999'), null, 'an unpainted item answers null');
  // The deliberate fallbacks: a miss must read as a miss, so they carry no sprite.
  assert.equal(demoThemeRegistry.fallbackObject.sprite, undefined);
  assert.equal(demoThemeRegistry.fallbackDebris.sprite, undefined);
});

check('Section 2: resolveSpriteSheet answers null for a missing sheet and a null entry', () => {
  const frame = spriteFrame('terrain', 'grass');
  assert.equal(resolveSpriteSheet(frame, { terrain: null }), null);
  assert.equal(resolveSpriteSheet(frame, {}), null);
  assert.equal(resolveSpriteSheet(frame, null), null);
  assert.equal(resolveSpriteSheet(null, { terrain: {} }), null);
});

check('Section 2: drawSpriteFrame paints once with the sheet and restores smoothing', () => {
  const frame = spriteFrame('characters_npcs', 'farmer');
  let draws = 0;
  const ctx = { imageSmoothingEnabled: true, drawImage: () => { draws++; } };
  // No bundle -> false, nothing drawn (the caller keeps its procedural stub).
  assert.equal(drawSpriteFrame(ctx, frame, null, 0, 0), false);
  assert.equal(draws, 0);
  // The sheet present -> one drawImage, and the smoothing flag is restored.
  assert.equal(drawSpriteFrame(ctx, frame, { characters_npcs: {} }, 0, 0), true);
  assert.equal(draws, 1);
  assert.equal(ctx.imageSmoothingEnabled, true, 'the smoothing flag is restored');
  // A missing sheet key -> false (the cell falls through, never throws).
  assert.equal(drawSpriteFrame(ctx, frame, {}, 0, 0), false);
  assert.equal(draws, 1);
});

check('Section 2: drawEntity takes the sprite branch only with a frame AND a bundle', () => {
  const descriptor = demoThemeRegistry.describeTile(MINE_TILES.LADDER_UP_EXIT); // ladder badge + cell
  const rect = { x: 0, y: 0, width: 16, height: 16 };
  let boxes = 0;
  let images = 0;
  const ctx = {
    imageSmoothingEnabled: true,
    fillRect: () => { boxes++; },
    strokeRect: () => { boxes++; },
    beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, closePath: () => {},
    fill: () => {}, stroke: () => {}, arc: () => {},
    drawImage: () => { images++; },
  };
  // Null bundle: the Stage A ladder badge, no image calls.
  drawEntity(ctx, descriptor, rect, null);
  assert.ok(boxes > 0, 'the procedural ladder painted');
  assert.equal(images, 0);
  // Bundle loaded: the cell paints and the badge does not.
  boxes = 0;
  drawEntity(ctx, descriptor, rect, { terrain: { width: 128, height: 32 } });
  assert.equal(boxes, 0, 'the sprite branch skips the badge');
  assert.equal(images, 1);
  // A sheet that failed to load (null entry) falls through to the badge.
  boxes = 0;
  drawEntity(ctx, descriptor, rect, { terrain: null });
  assert.ok(boxes > 0, 'a null sheet falls through to the badge');
  assert.equal(images, 1);
  // A spriteless descriptor keeps the badge even with the bundle present.
  boxes = 0;
  drawEntity(ctx, { fill: '#888888', stroke: '#333333', shape: 'box' }, rect, { terrain: { width: 128, height: 32 } });
  assert.ok(boxes > 0, 'a spriteless descriptor still boxes');
  assert.equal(images, 1);
});

check('Section 2: loadSpriteAtlases resolves an empty bundle outside the browser', async () => {
  // Node has no `Image`, so the loader answers `{}` instead of throwing — the
  // contract that keeps every headless suite boot-safe.
  const atlases = await loadSpriteAtlases();
  assert.equal(typeof atlases, 'object');
  assert.deepEqual(Object.keys(atlases), []);
});

check('Section 2: the farmer cell anchors at the feet, bob lifting it', () => {
  // A recording stub ctx — enough to pin the anchor math without a canvas.
  let last = null;
  const ctx = {
    imageSmoothingEnabled: true,
    save() {}, restore() {}, translate() {}, scale() {},
    fillRect() {},
    drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) { last = { sx, sy, dx, dy, dw, dh }; },
  };
  const farmer = {
    isMonster: false,
    isNpc: false,
    position: { x: 160, y: 32 },
    tileSize: 16,
    facingDirection: FACING.DOWN,
    walkPhase: 0,
    swing: 0,
    tool: 'hoe',
    isMoving: () => false,
    feetPoint: () => ({ x: 168, y: 48 }),
  };
  const stubs = { characters_npcs: { width: 128, height: 16 } };
  paintPlayerArt(ctx, farmer, stubs);
  assert.ok(last, 'the farmer cell drew');
  // Inside the scaled wrapper the cell's bottom (dy + 16) sits on the feet (y = 0): dy = -16;
  // the 16-wide cell centres on x = 0: dx = -8.
  assert.equal(last.dx, -8);
  assert.equal(last.dy, -16);
  // A walking farmer lifts the sprite with the bob (sin(PI/2) = 1 -> round(1.5) = 2).
  last = null;
  paintPlayerArt(ctx, { ...farmer, isMoving: () => true, walkPhase: Math.PI / 2 }, stubs);
  assert.equal(last.dy, -14, 'the bob lifts the sprite two art px');
  // The swing badge shares the anchor: a swing paints the tool block over the cell.
  paintPlayerArt(ctx, { ...farmer, swing: 0.1 }, stubs);
  assert.ok(last, 'the swinging farmer still draws its cell');
  // No bundle -> the procedural body: no drawImage at all.
  last = null;
  paintPlayerArt(ctx, farmer, null);
  assert.equal(last, null);
});

check('Section 2: the monster, npc, prop, chest, bin and stone branches all opt in', () => {
  const stubs = {
    monsters_items: { width: 128, height: 64 },
    characters_npcs: { width: 128, height: 16 },
    props_buildings: { width: 128, height: 32 },
  };
  const makeCtx = () => {
    const c = {
      imageSmoothingEnabled: true,
      save() {}, restore() {}, translate() {}, scale() {},
      fillRect() {}, fillText() {},
      drew: 0,
    };
    c.drawImage = () => { c.drew++; };
    return c;
  };

  // A monster with health draws its archetype cell; the dead never draw.
  const monster = {
    isMonster: true, health: 3, maxHealth: 4, archetype: 'hollowed',
    position: { x: 32, y: 16 }, tileSize: 16,
  };
  const cm = makeCtx();
  paintMonsterArt(cm, monster, stubs);
  assert.equal(cm.drew, 1, 'the hollowed cell drew once');
  paintMonsterArt(cm, { ...monster, health: 0 }, stubs);
  assert.equal(cm.drew, 1, 'a dead monster never draws');
  // An untagged monster maps to the slime cell.
  const cs = makeCtx();
  paintMonsterArt(cs, { ...monster, archetype: undefined }, stubs);
  assert.equal(cs.drew, 1, 'the untagged monster drew the slime');

  // An NPC with a known portrait draws its cell; an unknown one stays procedural.
  const npc = { isNpc: true, portrait: 'gideon', name: 'Gideon', position: { x: 48, y: 16 }, tileSize: 16 };
  const cn = makeCtx();
  paintNpcArt(cn, npc, stubs);
  assert.equal(cn.drew, 1, 'gideon drew');
  const cu = makeCtx();
  paintNpcArt(cu, { ...npc, portrait: 'stranger' }, stubs);
  assert.equal(cu.drew, 0, 'an unknown portrait stays procedural');

  // Props: rock, lit and unlit beacon swap in their cells; the tree keeps its procedural art.
  const pr = makeCtx();
  paintProp(pr, { kind: 'rock', tx: 3, ty: 4, variant: 0 }, stubs);
  assert.equal(pr.drew, 1, 'the rock cell drew');
  const pb = makeCtx();
  paintProp(pb, { kind: 'beacon', tx: 3, ty: 4, variant: 0, lit: true }, stubs);
  assert.equal(pb.drew, 1, 'the lit beacon cell drew');
  const pu = makeCtx();
  paintProp(pu, { kind: 'beacon', tx: 3, ty: 4, variant: 0, lit: false }, stubs);
  assert.equal(pu.drew, 1, 'the unlit beacon cell drew');
  const pt = makeCtx();
  paintProp(pt, { kind: 'tree', tx: 3, ty: 4, variant: 0 }, stubs);
  assert.equal(pt.drew, 0, 'the tree keeps its procedural art (no cell)');

  // The chest: closed vs open pick the cell by the lid frames.
  const cc = makeCtx();
  paintChest(cc, { tx: 2, ty: 2, currentLidFrame: 0, startingLidFrame: 0 }, stubs);
  assert.equal(cc.drew, 1, 'the closed chest drew');
  const co = makeCtx();
  paintChest(co, { tx: 2, ty: 2, currentLidFrame: 1, startingLidFrame: 0 }, stubs);
  assert.equal(co.drew, 1, 'the open chest drew');

  // The bin stretches its single cell across the 2-tile footprint.
  const bin = { tileX: 5, tileY: 6, tilesWide: 2, lid: null, shouldDrawLid: () => false };
  const cb = makeCtx();
  paintShippingBin(cb, bin, { countItemStacks: () => 0 }, stubs);
  assert.equal(cb.drew, 1, 'the bin cell drew');

  // Stone objects keep the shake jitter but swap the body.
  const cso = makeCtx();
  paintStoneObject(cso, { tx: 1, ty: 1, shakeTimer: 120 }, stubs);
  assert.equal(cso.drew, 1, 'the mine stone cell drew');
});

// The tileName regression (reported after M6, fixed on top of defe4c2): the HUD hover readout calls
// this for the tile under the cursor EVERY frame, and a tile's terrain feature comes in three kinds —
// HoeDirt, Tree, Grass. The old implementation assumed every feature was HoeDirt and called
// isWatered() unconditionally, so resting the cursor on any grass or tree tile threw
// "isWatered is not a function" every frame. The nominal-tag discrimination (porting Rule 4 — the
// same check `_queueFeatures` uses) is the fix; these checks pin it with the real classes.
check('Section 2: tileName discriminates HoeDirt / Tree / Grass — the hover readout never throws', () => {
  const stubWorld = (feature, tile = TILE_TYPE.GRASS) => ({
    getTerrainFeatureAt: () => feature ?? null,
    objectAtTile: () => null,
    tileAt: () => tile,
  });
  // HoeDirt still answers its soil queries — the only feature type that carries them.
  assert.equal(tileName(stubWorld(new HoeDirt(DIRT_STATE.DRY)), 1, 1), 'tilled');
  assert.equal(tileName(stubWorld(new HoeDirt(DIRT_STATE.WATERED)), 1, 1), 'tilled, wet');
  // A tree gets its own word and never touches the dirt queries.
  assert.equal(tileName(stubWorld(new Tree()), 1, 1), 'tree');
  // A grass tuft falls through to the tile read — the OLD code threw "isWatered is not a function" here.
  assert.equal(tileName(stubWorld(new Grass(SPRING_GRASS, 4)), 1, 1), 'grass');
  // Bare ground keeps reading the tile table.
  assert.equal(tileName(stubWorld(null), 1, 1), 'grass');
  assert.equal(tileName(stubWorld(null, TILE_TYPE.PATH), 1, 1), 'path');
});

// ---------------------------------------------------------------------------
// Section 3 — games/harvest-hollow/audio/AudioManager.js: the injectable-backend dispatch surface.
// A recording fake stands in for the AudioContext, so every cue, the sustained cricket loop, the
// mute ramps and the silent-mode contract are exercised headless (Gate-1 Q2: rules render, never
// re-decide).
// ---------------------------------------------------------------------------
import { createAudioManager } from '../games/harvest-hollow/audio/AudioManager.js';
import { INTRO_SLIDES, createIntroOverlay } from '../games/harvest-hollow/render/IntroOverlay.js';

/** A recording stand-in for the AudioContext: counts node creation, records ramps and starts. */
function makeAudioBackend() {
  const log = { gains: 0, oscs: 0, buffers: 0, sources: 0, filters: 0, starts: 0, stops: 0, ramps: [], connects: 0 };
  const param = (value = 0) => ({
    value,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { log.ramps.push(v); },
    exponentialRampToValueAtTime(v) { log.ramps.push(v); },
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => ({ connect() { log.connects++; }, disconnect() {}, ...extra });
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'suspended',
    destination: node(),
    resume() { ctx.state = 'running'; },
    close() { ctx.state = 'closed'; },
    createGain() { log.gains++; return node({ gain: param(1) }); },
    createOscillator() { log.oscs++; return node({ type: 'sine', frequency: param(440), start() { log.starts++; }, stop() { log.stops++; } }); },
    createBuffer(_ch, len) { log.buffers++; return { length: len, getChannelData: () => new Float32Array(len) }; },
    createBufferSource() { log.sources++; return node({ buffer: null, loop: false, start() { log.starts++; }, stop() { log.stops++; } }); },
    createBiquadFilter() { log.filters++; return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); },
  };
  return { ctx, log };
}

check('Section 3: silent mode — no backend, no AudioContext, unlock flips flags without throwing', () => {
  const seen = [];
  const m = createAudioManager({ onUnknownCue: (n) => seen.push(n) });
  assert.equal(m.unlocked, false);
  m.unlock();
  assert.equal(m.unlocked, true, 'the gesture was honored');
  assert.equal(m.silent, true, 'Node has no AudioContext — the manager goes silent, not broken');
  // Every cue is a no-op in silent mode — none may throw.
  for (const name of AUDIO_CUES) m.cue(name);
  m.cue('notACue');
  assert.deepEqual(seen, ['notACue'], 'the unknown cue still reports, silently');
  m.setMuted(true);
  assert.equal(m.muted, true, 'the session-only flag is remembered even before a graph exists');
  m.setCricket({ active: true, gain: 1 });
  m.dispose();
  assert.equal(m.unlocked, false, 'dispose resets');
  assert.equal(m.silent, false);
});

check('Section 3: unlock builds the master bus and resumes a suspended context', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  assert.equal(ctx.state, 'running', 'a suspended context resumes inside the gesture');
  assert.ok(log.gains >= 1, 'the master gain exists');
  assert.ok(log.connects >= 1, 'the master bus reaches the destination');
  assert.ok(log.buffers === 1, 'exactly one shared noise buffer is built');
  m.dispose();
  assert.equal(ctx.state, 'closed');
});

check('Section 3: the curfew bell schedules CURFEW_BELL_TOLLS bronze tolls (2 oscillators each)', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  m.cue('curfewBell');
  assert.equal(log.oscs, CURFEW_BELL_TOLLS * 2, 'three tolls, fundamental + bronze partial each');
  assert.equal(log.ramps.filter((v) => v === 0.55).length, CURFEW_BELL_TOLLS, 'each toll peaks at 0.55');
  m.dispose();
});

check('Section 3: every cue in the vocabulary dispatches without throwing on the backend', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  for (const name of AUDIO_CUES) {
    if (name === 'curfewBell') continue; // counted exactly above
    const before = log.oscs + log.sources;
    m.cue(name);
    assert.ok(log.oscs + log.sources > before, `cue '${name}' synthesized at least one voice`);
  }
  // torchSnuff specifically is hiss + thud: one noise voice and one low tone.
  const snuff = makeAudioBackend();
  const ms = createAudioManager({ backend: snuff.ctx });
  ms.unlock();
  ms.cue('torchSnuff');
  assert.equal(snuff.log.sources, 1, 'the hiss is one noise voice');
  assert.equal(snuff.log.oscs, 1, 'the thud is one tone');
  ms.dispose();
  m.dispose();
});

check('Section 3: an unknown cue never throws and never touches the graph', () => {
  const { ctx, log } = makeAudioBackend();
  const seen = [];
  const m = createAudioManager({ backend: ctx, onUnknownCue: (n) => seen.push(n) });
  m.unlock();
  const before = log.oscs + log.sources + log.buffers;
  m.cue('bananaPhone');
  assert.deepEqual(seen, ['bananaPhone']);
  assert.equal(log.oscs + log.sources + log.buffers, before, 'the graph stayed untouched');
  m.dispose();
});

check('Section 3: mute ramps the master bus smoothly (session-only), unmute restores it', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  log.ramps.length = 0;
  m.setMuted(true);
  assert.equal(m.muted, true);
  assert.equal(log.ramps.at(-1), 0.0001, 'the master ramps to silence, never a hard cut');
  m.setMuted(false);
  assert.equal(m.muted, false);
  assert.equal(log.ramps.at(-1), 0.5, 'unmute restores the master level');
  m.dispose();
});

check('Section 3: the cricket loop is built on the first active tick and rides the rules gain', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  // An inactive tick must NOT build the loop (daytime indoors: nothing to steer).
  m.setCricket({ active: false, gain: 0 });
  assert.equal(log.filters, 0, 'no band, no loop before the first active tick');
  // First active tick at full gain: band + looped source + two LFOs, ramp to CRICKET_LEVEL.
  m.setCricket(cricketAmbient({ minute: NIGHTFALL_MINUTE + 30, isOutdoors: true, nearestHollowedTiles: null }));
  assert.ok(log.filters >= 1, 'the cricket band exists');
  assert.ok(log.sources >= 1, 'the noise loop runs');
  assert.equal(log.ramps.at(-1), 0.045, 'full gain rides at the cricket ceiling');
  // A Hollowed at the silence radius steers the SAME loop to ~0 — no rebuild, no click.
  const filtersBefore = log.filters;
  m.setCricket(cricketAmbient({ minute: NIGHTFALL_MINUTE + 30, isOutdoors: true, nearestHollowedTiles: HOLLOWED_SILENCE_RADIUS_TILES }));
  assert.equal(log.filters, filtersBefore, 'the loop was reused, not rebuilt');
  assert.ok(log.ramps.at(-1) < 0.001, 'the silence rule rides the gain to zero');
  m.dispose();
});

check('Q-174 soundtrackAt: day / night / mine mood plus the 12→3 tile monster-threat ramp and duck', () => {
  // Mood: day outdoors and all interiors, night outdoors from nightfall, mine at any hour.
  assert.deepEqual(soundtrackAt({ minute: 600, isOutdoors: true }), { mood: 'day', threat: 0, moodDuck: 1, birds: true });
  assert.equal(soundtrackAt({ minute: NIGHTFALL_MINUTE - 1, isOutdoors: true }).mood, 'day');
  assert.equal(soundtrackAt({ minute: NIGHTFALL_MINUTE, isOutdoors: true }).mood, 'night');
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true }).mood, 'night');
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: false }).mood, 'day', 'interiors stay cozy day');
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: true, isMine: true }).mood, 'mine', 'mine at noon');
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: false, isMine: true }).mood, 'mine', 'mine at night');
  // Q-177 birds rule: outdoor daytime only (not interiors/night/mine).
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: true }).birds, true, 'day outdoors: birds');
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: false }).birds, false, 'day interior: no birds');
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true }).birds, false, 'night: no birds');
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: true, isMine: true }).birds, false, 'mine: no birds');
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: true, nearestMonsterTiles: 1, nearestMonsterArchetype: 'wailer' }).birds, true,
    'birds rule is independent of the threat layer (AudioManager silences them near danger)');
  assert.deepEqual([...MUSIC_MOODS].sort(), ['day', 'mine', 'night']);
  assert.equal(MUSIC_THREAT_START_TILES, 12);
  assert.equal(MUSIC_THREAT_FULL_TILES, 3);
  assert.equal(MUSIC_DUCK_FACTOR, 0.4);
  assert.ok(MUSIC_STEP_SECONDS > 0 && MUSIC_STEP_SECONDS < 1);
  for (const mood of MUSIC_MOODS) assert.ok(Array.isArray(MUSIC_MELODIES[mood]) && MUSIC_MELODIES[mood].length >= 8);

  // Threat: 0 at null/12+ tiles, linear ramp 12 -> 3, full at <= 3, scaled by archetype weight.
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: null }).threat, 0);
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 12, nearestMonsterArchetype: 'wailer' }).threat, 0);
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 12.01, nearestMonsterArchetype: 'wailer' }).threat, 0);
  const midLure = soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 7.5, nearestMonsterArchetype: 'blightCrawler' });
  assert.ok(Math.abs(midLure.threat - (0.5 * MUSIC_ARCHETYPE_THREAT_WEIGHT.blightCrawler)) < 1e-9, 'halfway = half ramp * weight');
  const midWailer = soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 7.5, nearestMonsterArchetype: 'wailer' });
  assert.ok(Math.abs(midWailer.threat - 0.5) < 1e-9, 'wailer weight 1.0');
  assert.ok(midWailer.threat > midLure.threat, 'the Wailer raises more threat than a light monster');
  assert.ok(Math.abs(midWailer.moodDuck - (1 - 0.4 * midWailer.threat)) < 1e-9, 'duck formula');
  assert.ok(Math.abs(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 3, nearestMonsterArchetype: 'hollowed' }).threat - 0.9) < 1e-9);
  assert.ok(Math.abs(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 1, nearestMonsterArchetype: 'deepDweller' }).threat - 0.85) < 1e-9);
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 0, nearestMonsterArchetype: 'wailer' }).threat, 1);
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: 4, nearestMonsterArchetype: 'unknown' }).threat, (12 - 4) / 9 * 0.75);
  assert.equal(soundtrackAt({ minute: 1320, isOutdoors: true, nearestMonsterTiles: NaN }).threat, 0, 'NaN distance = no threat');
  assert.equal(soundtrackAt({ minute: 600, isOutdoors: true, isMine: true, nearestMonsterTiles: 1, nearestMonsterArchetype: 'wailer' }).moodDuck, 0.6, 'full threat ducks to 0.6');
});

check('Q-174 AudioManager: music buses build once, crossfade day→night→mine, dedupe ramps, tick notes + threat heartbeat', () => {
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  // First setMusic builds the four-bus graph. Q-177: the day bus has NO continuous pad oscillator —
  // the 24 oscillators are the night (5 pads) + mine (4) + threat (3) pads, 2 oscillators each.
  m.setMusic({ mood: 'day', threat: 0, moodDuck: 1 });
  const oscsAfterBuild = log.oscs;
  const gainsAfterBuild = log.gains;
  assert.equal(oscsAfterBuild, 24, `pads built once, none on the day bus (${oscsAfterBuild} oscillators)`);
  assert.equal(gainsAfterBuild, 29, 'master + 4 buses + 24 pad env/depth gains');
  assert.equal(log.starts, 24, '24 continuous pad/LFO oscillators started (day has none)');
  assert.deepEqual(log.ramps.slice(-4), [0.55, 0.0001, 0.0001, 0.0001], 'day bus up, night/mine/threat down');
  // Same quantized targets: no new ramps (per-tick dedupe), no rebuild.
  const rampsBefore = log.ramps.length;
  m.setMusic({ mood: 'day', threat: 0.02, moodDuck: 0.99 });
  assert.equal(log.ramps.length, rampsBefore, 'unchanged quantized state is a no-op');
  // Mood switches crossfade the existing buses without rebuilding.
  m.setMusic({ mood: 'night', threat: 0, moodDuck: 1 });
  assert.equal(log.oscs, oscsAfterBuild, 'mood switch reuses the graph');
  assert.equal(log.gains, gainsAfterBuild);
  assert.deepEqual(log.ramps.slice(-4), [0.0001, 0.55, 0.0001, 0.0001], 'night bus up');
  m.setMusic({ mood: 'mine', threat: 0, moodDuck: 1 });
  assert.equal(log.oscs, oscsAfterBuild);
  assert.deepEqual(log.ramps.slice(-4), [0.0001, 0.0001, 0.55, 0.0001], 'mine bus up');
  // Threat raises the threat bus (0.7 at full) and ducks the active mood bus (0.55 * 0.6 = 0.33).
  m.setMusic({ mood: 'mine', threat: 1, moodDuck: 0.6 });
  assert.deepEqual(log.ramps.slice(-2), [0.33, 0.7], 'mood bus ducks, threat bus rises');
  // step sequencer: dt clamps to at most one 0.42 s step; mine step 0 = 110 Hz + threat heartbeat (2 thumps).
  const oscsBeforeTick = log.oscs;
  m.tickMusic(0.2);
  assert.equal(log.oscs, oscsBeforeTick, 'no step before 0.42 s');
  m.tickMusic(0.2);
  assert.equal(log.oscs, oscsBeforeTick, 'still below the step threshold');
  m.tickMusic(5); // big dt clamps to one step
  assert.equal(log.oscs, oscsBeforeTick + 3, 'one melody note + two heartbeat thumps (never a multi-step burst)');
  m.tickMusic(5);
  // Step 1 is a rest in the mine melody and an odd step (no heartbeat): no new voices.
  assert.equal(log.oscs, oscsBeforeTick + 3, 'rest step + odd step = silence');
  // Without threat, the first day step plays the melody note + a soft short bass note (no pad).
  const day = makeAudioBackend();
  const md = createAudioManager({ backend: day.ctx });
  md.unlock();
  md.setMusic({ mood: 'day', threat: 0, moodDuck: 1 });
  const dayOscs = day.log.oscs;
  md.tickMusic(MUSIC_STEP_SECONDS);
  assert.equal(day.log.oscs, dayOscs + 2, 'day phrase note + soft bass note (no heartbeat, no pad)');
  // New Wailer cues synthesize voices and honour the optional volume multiplier.
  const full = makeAudioBackend();
  const mf = createAudioManager({ backend: full.ctx });
  mf.unlock();
  for (const name of ['wailerScream', 'wailerWindup', 'wailerBurst']) {
    const before = full.log.oscs + full.log.sources;
    mf.cue(name);
    assert.ok(full.log.oscs + full.log.sources > before, `${name} synthesizes at least one voice`);
  }
  const quiet = makeAudioBackend();
  const mq = createAudioManager({ backend: quiet.ctx });
  mq.unlock();
  mq.cue('wailerScream', { volume: 0.5 });
  const maxRamp = (logObj) => Math.max(...logObj.ramps.filter((v) => v > 0.001));
  assert.ok(maxRamp(quiet.log) < maxRamp(full.log), 'volume option scales the Wailer cue peaks');
  // dispose stops every music oscillator/LFO and drops the graph.
  const stopsBefore = log.stops;
  m.dispose();
  assert.ok(log.stops - stopsBefore >= 24, 'dispose stopped the music sources');
  m.setMusic({ mood: 'day', threat: 1, moodDuck: 0.6 });
  m.tickMusic(1);
});

check('Q-177 day music: phrases with real silent breaks (no drone) and occasional bird chirps outdoors', () => {
  // The day melody is a 32-step loop: 12-step phrase then 20 steps of rest.
  const dayPattern = MUSIC_MELODIES.day;
  assert.equal(dayPattern.length, 32, 'day loop is 32 steps');
  assert.equal(dayPattern.slice(0, 12).filter((n) => n != null).length, 9, '9-note phrase in the first 12 steps');
  assert.ok(dayPattern.slice(12).every((n) => n == null), 'last 20 steps are a true silent break');
  // No day pad oscillators exist after unlock/setMusic (Q-177 removed the continuous note).
  const day = makeAudioBackend();
  const md = createAudioManager({ backend: day.ctx });
  md.unlock();
  md.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: true });
  assert.equal(day.log.oscs, 24, 'only night/mine/threat pads exist — the day bus has no drone');
  // Walk to step 14 (the first rest step with a bird chirp): compare birds off vs on.
  const runSteps = (manager, backend, steps) => {
    for (let i = 0; i < steps; i++) manager.tickMusic(MUSIC_STEP_SECONDS);
    return backend.log.oscs + backend.log.sources;
  };
  const a = makeAudioBackend();
  const ma = createAudioManager({ backend: a.ctx });
  ma.unlock();
  ma.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: true });
  runSteps(ma, a, 14); // steps 0..13 (phrase + rests)
  const beforeChirp = a.log.oscs + a.log.sources;
  runSteps(ma, a, 1); // step 14: rest + bird chirp
  const afterChirp = a.log.oscs + a.log.sources;
  assert.ok(afterChirp > beforeChirp, 'birds chirp during the day track break');

  const b = makeAudioBackend();
  const mb = createAudioManager({ backend: b.ctx });
  mb.unlock();
  mb.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: false });
  runSteps(mb, b, 14);
  const beforeSilentRest = b.log.oscs + b.log.sources;
  runSteps(mb, b, 1); // step 14 without birds and without threat
  assert.equal(b.log.oscs + b.log.sources, beforeSilentRest, 'day break is genuinely silent when birds are off');

  // Birds quiet down when a monster is near (threat >= 0.35): threat=1 at step 14 only adds the two heartbeat thumps.
  const c = makeAudioBackend();
  const mc = createAudioManager({ backend: c.ctx });
  mc.unlock();
  mc.setMusic({ mood: 'day', threat: 1, moodDuck: 0.6, birds: true });
  runSteps(mc, c, 14);
  const beforeThreatRest = c.log.oscs + c.log.sources;
  runSteps(mc, c, 1); // step 14: even step -> heartbeat double-thump, no bird chirp
  assert.equal(c.log.oscs + c.log.sources, beforeThreatRest + 2, 'threat suppresses bird chirps (heartbeat only)');
});

check('Q-176 intro storybook: five story panels and a headless-safe DOM factory', () => {
  assert.equal(INTRO_SLIDES.length, 5, 'five intro panels');
  for (const [i, slide] of INTRO_SLIDES.entries()) {
    assert.ok(typeof slide.kicker === 'string' && slide.kicker.length > 0, `slide ${i + 1} kicker`);
    assert.ok(typeof slide.title === 'string' && slide.title.length > 0, `slide ${i + 1} title`);
    assert.ok(typeof slide.body === 'string' && slide.body.length > 40, `slide ${i + 1} body`);
    assert.ok(slide.art.includes('<svg') && slide.art.includes('</svg>'), `slide ${i + 1} inline pixel-art`);
  }
  assert.ok(INTRO_SLIDES.some((s) => /fallen tree|tree came down/i.test(`${s.title} ${s.body}`)), 'explains the fallen tree');
  assert.ok(INTRO_SLIDES.some((s) => /Beacon/i.test(`${s.title} ${s.body}`)), 'explains the three Beacons');
  // Headless (no document in verify-milestone6): the factory answers null and never throws.
  assert.equal(typeof document, 'undefined', 'this suite is headless here');
  assert.equal(createIntroOverlay({ engine: {} }), null, 'intro overlay is DOM-safe / null headless');
});

// ---------------------------------------------------------------------------
// Section 4 — touch controls: mode detection (touchMode) and the virtual-input state machine
// (touchInput), the headless halves of Milestone 6's mobile layer (Gate-1 Q1/Q7).
// ---------------------------------------------------------------------------

// A matchMedia stub so the boot decision and the emulation listener are testable under Node.
function fakeMatchMedia(initialMatches) {
  const state = { matches: initialMatches };
  const listeners = [];
  return {
    mql: {
      get matches() {
        return state.matches;
      },
      addEventListener: (_type, fn) => listeners.push(fn),
      removeEventListener: () => {},
    },
    setMatches(value) {
      state.matches = value;
      for (const fn of listeners) fn({ matches: value });
    },
  };
}

// The shell's action vocabulary, mirrored from constants.js CODE_TO_ACTION for the resolver
// injection — the real wiring passes the engine InputManager's own codesFor (rebind-safe).
const TOUCH_TEST_CODE_TO_ACTION = {
  Up: ['KeyW', 'ArrowUp'],
  Down: ['KeyS', 'ArrowDown'],
  Left: ['KeyA', 'ArrowLeft'],
  Right: ['KeyD', 'ArrowRight'],
  Run: ['ShiftLeft', 'ShiftRight'],
  UseTool: ['Space', 'KeyE', 'LeftMouse'],
};
const touchCodesFor = (name) => TOUCH_TEST_CODE_TO_ACTION[name] ?? [name];

check('Section 4: boot without matchMedia stays fine, and attach/detach never throw under Node', () => {
  const tm = createTouchMode();
  assert.equal(tm.mode, 'fine');
  assert.equal(tm.coarseLocked, false);
  tm.attach(); // no window: pointer/key listeners skip, only the (absent) MQL hook would register
  tm.detach();
});

check('Section 4: the first touch pointerdown flips to touch exactly once', () => {
  const changes = [];
  const tm = createTouchMode({ onModeChange: (mode, info) => changes.push({ mode, ...info }) });
  tm.handlePointerDown({ pointerType: 'mouse' }); // a fresh fine device: no flip, no callback
  assert.equal(tm.mode, 'fine');
  tm.handlePointerDown({ pointerType: 'touch' });
  assert.equal(tm.mode, 'touch');
  tm.handlePointerDown({ pointerType: 'touch' }); // a second tap: no re-fire
  assert.deepEqual(changes, [{ mode: 'touch', coarse: false }]);
});

check('Section 4: a coarse boot locks touch mode — gameplay input never flips back', () => {
  const fake = fakeMatchMedia(true);
  const real = globalThis.matchMedia;
  globalThis.matchMedia = () => fake.mql;
  try {
    const tm = createTouchMode();
    assert.equal(tm.mode, 'touch', 'boot reads (pointer: coarse) and engages immediately');
    assert.equal(tm.coarseLocked, true);
    tm.handleKeyDown({ code: 'KeyW' });
    tm.handlePointerDown({ pointerType: 'mouse' });
    assert.equal(tm.mode, 'touch', 'the lock holds against every gameplay input');
    assert.equal(tm.coarseLocked, true);
  } finally {
    if (real === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = real;
  }
});

check('Section 4: DevTools emulation — coarse ON engages and locks; coarse OFF unlocks but stays touch', () => {
  const fake = fakeMatchMedia(false);
  const real = globalThis.matchMedia;
  globalThis.matchMedia = () => fake.mql;
  let t = 0;
  let tm = null;
  try {
    tm = createTouchMode({ now: () => t });
    assert.equal(tm.mode, 'fine');
    tm.attach(); // under Node only the MQL hook registers — setMatches drives it
    fake.setMatches(true); // emulation turned ON
    assert.equal(tm.mode, 'touch');
    assert.equal(tm.coarseLocked, true);
    tm.handleKeyDown({ code: 'Space' }); // locked: no flip
    assert.equal(tm.mode, 'touch');
    fake.setMatches(false); // emulation off: unlocked, and the mode persists…
    assert.equal(tm.coarseLocked, false);
    assert.equal(tm.mode, 'touch');
    tm.handleKeyDown({ code: 'KeyW' }); // …until gameplay input past the cooldown flips back
    assert.equal(tm.mode, 'fine');
  } finally {
    if (tm) tm.detach();
    if (real === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = real;
  }
});

check('Section 4: the hybrid escape hatch honors the 1000 ms cooldown boundary', () => {
  let t = 0;
  const tm = createTouchMode({ now: () => t });
  tm.handlePointerDown({ pointerType: 'touch' }); // stamps t = 0
  assert.equal(tm.mode, 'touch');
  tm.handlePointerDown({ pointerType: 'mouse' }); // t = 0: a compatibility event — swallowed
  assert.equal(tm.mode, 'touch');
  t = TOUCH_REVERT_COOLDOWN_MS; // exactly 1000 ms: still inside (<=), no flip
  tm.handleKeyDown({ code: 'KeyW' });
  assert.equal(tm.mode, 'touch');
  t = TOUCH_REVERT_COOLDOWN_MS + 1; // 1001 ms: the flip
  tm.handleKeyDown({ code: 'KeyW' });
  assert.equal(tm.mode, 'fine');
});

check('Section 4: only gameplay keys drive the escape hatch', () => {
  let t = 0;
  const tm = createTouchMode({ now: () => t });
  tm.handlePointerDown({ pointerType: 'touch' });
  t = 5000;
  tm.handleKeyDown({ code: 'KeyQ' });
  tm.handleKeyDown({ code: 'Escape' });
  tm.handleKeyDown({ code: 'F8' });
  assert.equal(tm.mode, 'touch', 'non-gameplay codes never flip a hybrid device');
  for (const code of GAMEPLAY_ESCAPE_CODES) {
    tm.handleKeyDown({ code });
    assert.equal(tm.mode, 'fine', `${code} flips a hybrid device back`);
    tm.handlePointerDown({ pointerType: 'touch' }); // re-engage for the next code
    t += 5000;
  }
});

check('Section 4: a tap inside one tick yields both edges and ends unheld', () => {
  const t = createTouchInputState();
  t.press('Space');
  t.release('Space');
  t.step();
  assert.ok(t.wasKeyPressed('Space'));
  assert.ok(t.wasKeyReleased('Space'));
  assert.equal(t.isKeyDown('Space'), false);
  t.step(); // edges are one tick
  assert.equal(t.wasKeyPressed('Space'), false);
  assert.equal(t.wasKeyReleased('Space'), false);
});

check('Section 4: held state persists across ticks, edges fire exactly once', () => {
  const t = createTouchInputState();
  t.press('Space');
  t.step();
  assert.ok(t.isKeyDown('Space'));
  assert.ok(t.wasKeyPressed('Space'));
  t.step();
  assert.ok(t.isKeyDown('Space'), 'still held');
  assert.equal(t.wasKeyPressed('Space'), false, 'the press edge is one tick');
  t.release('Space');
  t.step();
  assert.ok(t.wasKeyReleased('Space'));
  assert.equal(t.isKeyDown('Space'), false);
});

check('Section 4: release-then-repress inside one tick ends held with both edges', () => {
  const t = createTouchInputState();
  t.press('Space');
  t.step(); // held
  t.release('Space');
  t.press('Space');
  t.step();
  assert.ok(t.isKeyDown('Space'));
  assert.ok(t.wasKeyReleased('Space'));
  assert.ok(t.wasKeyPressed('Space'));
});

check('Section 4: the joystick maps eight angle sectors onto direction codes', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  const s = Math.SQRT1_2;
  const sectors = [
    [[1, 0], ['Right']],
    [[s, s], ['Right', 'Down']],
    [[0, 1], ['Down']],
    [[-s, s], ['Down', 'Left']],
    [[-1, 0], ['Left']],
    [[-s, -s], ['Left', 'Up']],
    [[0, -1], ['Up']],
    [[s, -s], ['Up', 'Right']],
  ];
  let id = 0;
  for (const [[dx, dy], actions] of sectors) {
    id += 1;
    t.clearAll();
    t.moveStick(id, dx, dy);
    t.step();
    for (const action of ['Up', 'Right', 'Down', 'Left']) {
      assert.equal(
        t.isKeyDown(action),
        actions.includes(action),
        `sector (${dx}, ${dy}) holds exactly ${actions.join('+')}`,
      );
    }
    t.endStick(id);
    t.step();
    assert.equal(t.activeStickCount, 0);
  }
});

check('Section 4: the deadzone swallows a near-base thumb', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  t.moveStick(1, TOUCH_STICK_DEADZONE * 0.5, 0);
  t.step();
  assert.equal(t.isKeyDown('Right'), false);
  assert.equal(t.isKeyDown('Run'), false);
  t.moveStick(1, TOUCH_STICK_DEADZONE + 0.05, 0); // just past the deadzone: the sector engages
  t.step();
  assert.ok(t.isKeyDown('Right'));
});

check('Section 4: run engages at >= 0.78 and releases at <= 0.65 — the band holds the latch', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  t.moveStick(1, 0.7, 0); // past the deadzone, inside the band: NOT engaged
  t.step();
  assert.equal(t.isKeyDown('Run'), false);
  t.moveStick(1, TOUCH_RUN_ENGAGE_RADIUS, 0); // exactly 0.78: engage (>= boundary)
  t.step();
  assert.ok(t.isKeyDown('Run'));
  t.moveStick(1, 0.7, 0); // back inside the band: the latch HOLDS, no release edge
  t.step();
  assert.equal(t.wasKeyReleased('Run'), false);
  assert.ok(t.isKeyDown('Run'));
  t.moveStick(1, TOUCH_RUN_RELEASE_RADIUS, 0); // exactly 0.65: release (<= boundary)
  t.step();
  assert.equal(t.wasKeyReleased('Run'), true);
  assert.equal(t.isKeyDown('Run'), false);
  t.moveStick(1, 0.7, 0); // still inside the band below engage: stays disengaged
  t.step();
  assert.equal(t.isKeyDown('Run'), false);
  t.moveStick(1, 0.8, 0); // past engage again: re-engages
  t.step();
  assert.ok(t.isKeyDown('Run'));
  t.endStick(1);
  t.step();
  assert.equal(t.isKeyDown('Run'), false, 'lifting the thumb releases run');
});

check('Section 4: two thumbs track independently; endStick releases that stick only', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  t.moveStick(1, 1, 0); // thumb A: east
  t.moveStick(2, -1, 0); // thumb B: west
  t.step();
  assert.ok(t.isKeyDown('Right'));
  assert.ok(t.isKeyDown('Left'));
  t.endStick(1);
  t.step();
  assert.equal(t.isKeyDown('Right'), false);
  assert.ok(t.isKeyDown('Left'), 'the other thumb keeps holding');
  assert.equal(t.activeStickCount, 1);
  t.endStick(2);
  t.step();
  assert.equal(t.isKeyDown('Left'), false);
  assert.equal(t.activeStickCount, 0);
});

check('Section 4: the tool button rides Space through the injected codesFor (UseTool)', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  t.press('Space');
  t.step();
  assert.ok(t.wasKeyPressed('UseTool'), 'the work system polls UseTool and sees the touch press');
  assert.ok(t.isKeyDown('UseTool'));
  t.release('Space');
  t.step();
  assert.ok(t.wasKeyReleased('UseTool'));
});

check('Section 4: clearAll drops held state, edges and sticks without queueing release edges', () => {
  const t = createTouchInputState({ codesFor: touchCodesFor });
  t.moveStick(1, 0, 1); // holding Down
  t.press('Space');
  t.step();
  assert.ok(t.isKeyDown('Down'));
  t.clearAll();
  t.step();
  assert.equal(t.isKeyDown('Down'), false);
  assert.equal(t.isKeyDown('Space'), false);
  assert.equal(t.wasKeyReleased('Down'), false, 'no stale release edge survives the clear');
  assert.equal(t.activeStickCount, 0);
});

check('Section 4: without an injected resolver, only raw codes resolve (Node default)', () => {
  const t = createTouchInputState();
  t.press('KeyW');
  t.step();
  assert.ok(t.isKeyDown('KeyW'));
  assert.equal(t.isKeyDown('Up'), false, 'action names need the shell codesFor');
});

check('Section 4: the DOM overlay modules answer null under the headless document', () => {
  assert.equal(typeof document, 'undefined', 'the headless suite runs without a document');
  // Both constructors probe `document.body` and bail — the shell optional-chains every call.
  assert.equal(createTouchControls({ touchInput: createTouchInputState() }), null);
  assert.equal(createPauseOverlay({ engine: {} }), null);
  // The tuning constants are exported for the browser verification and the consult pins.
  assert.equal(TOUCH_STICK_RADIUS, 56);
  assert.equal(TOUCH_LANTERN_HOLD_MS, 450);
});

/**
 * A tiny fake DOM for driving TouchControls under Node: just enough shape for createElement,
 * appendChild/remove, classList (backed by className, like the browser), inline style, event
 * listeners, pointer capture and getBoundingClientRect. Installed as `globalThis.document` only
 * for the duration of one check and removed again, so the rest of the suite stays headless.
 */
function makeFakeElement(tag) {
  const listeners = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    parentNode: null,
    style: {},
    dataset: {},
    setAttribute() {},
    textContent: '',
    className: '',
    id: '',
    classList: {
      _list() { return el.className.split(/\s+/).filter(Boolean); },
      add(...names) {
        const set = new Set(this._list());
        for (const n of names) set.add(n);
        el.className = [...set].join(' ');
      },
      remove(...names) {
        const set = new Set(this._list());
        for (const n of names) set.delete(n);
        el.className = [...set].join(' ');
      },
      toggle(name, force) {
        const on = force === undefined ? !this._list().includes(name) : force === true;
        if (on) this.add(name); else this.remove(name);
        return on;
      },
      contains(name) { return this._list().includes(name); },
    },
    appendChild(child) {
      el.children.push(child);
      child.parentNode = el;
      return child;
    },
    remove() {
      if (el.parentNode == null) return;
      const i = el.parentNode.children.indexOf(el);
      if (i >= 0) el.parentNode.children.splice(i, 1);
      el.parentNode = null;
    },
    get firstElementChild() { return el.children[0] ?? null; },
    addEventListener(type, fn) {
      const arr = listeners.get(type) ?? [];
      arr.push(fn);
      listeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) ?? [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
    setPointerCapture() {},
    // A floating stick is centred on its inline left/top (the CSS margin is -56px 0 0 -56px);
    // the docked stick sits at the element's own box. This mirrors the browser geometry the
    // joystick's dx/dy normalisation reads.
    getBoundingClientRect() {
      const cx = (parseFloat(el.style.left) || 0) - 56;
      const cy = (parseFloat(el.style.top) || 0) - 56;
      if (el.classList.contains('hh-tc-floating')) {
        return { left: cx, top: cy, right: cx + 112, bottom: cy + 112, width: 112, height: 112 };
      }
      return { left: 24, top: 0, right: 136, bottom: 112, width: 112, height: 112 };
    },
  };
  return el;
}

check('Section 4: the joystick rests visibly docked, floats under the thumb, and docks again on release', () => {
  const fakeDocument = {
    body: makeFakeElement('body'),
    head: makeFakeElement('head'),
    hidden: false,
    createElement: (tag) => makeFakeElement(tag),
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const previousDocument = globalThis.document;
  globalThis.document = fakeDocument;
  try {
    const touchInput = createTouchInputState({ codesFor: touchCodesFor });
    const controls = createTouchControls({ touchInput });
    const root = fakeDocument.body.children[0];
    const zone = root.children[0];
    const stick = root.children[1];
    const knob = stick.children[0];
    // At rest the stick is plainly visible (no inline display:none) and carries its MOVE label —
    // the regression that left the left half of a phone screen looking empty.
    assert.equal(stick.className, 'hh-tc-stick');
    assert.equal(stick.style.display, undefined, 'the docked stick must not be hidden at rest');
    assert.equal(stick.classList.contains('hh-tc-floating'), false);
    assert.equal(stick.classList.contains('hh-tc-active'), false);
    assert.equal(stick.children[1].textContent, 'MOVE');
    controls.show();
    assert.equal(root.style.display, 'block');
    // The strip's top edge is reported to the shell's HUD so the canvas hint line can lift clear
    // of the DOM hotbar strip; hidden strips answer null.
    // Q-180: the top-right row shrank to MAP / II — SAVE and CRAFT duplicated the pause menu's own
    // 'Save & Load' and 'Craft Torch' rows, so the portrait top block is one 44px strip now.
    assert.deepEqual(
      root.children[2].children.map((b) => b.textContent),
      ['MAP', 'II'],
      'the top row is MAP / II',
    );
    // Q-180: the right cluster is the lantern ring + ONE smart primary button (no separate USE/TOOL).
    const cluster = root.children[3];
    assert.equal(cluster.children.length, 2, 'cluster = lantern ring + primary');
    assert.equal(cluster.children[1].textContent, 'USE', 'primary defaults to USE without readAction');
    assert.equal(cluster.children[1].dataset.kind, 'tool');
    const hotbar = root.children[4];
    hotbar.getBoundingClientRect = () => ({ left: 30, top: 700, right: 362, bottom: 744, width: 332, height: 44 });
    assert.equal(controls.stripTop(), 700, 'stripTop reports the hotbar strip top while visible');
    // A thumb down anywhere in the left zone: the base floats to the thumb and brightens.
    zone.dispatch('pointerdown', { pointerId: 7, clientX: 120, clientY: 300, preventDefault() {} });
    assert.equal(stick.classList.contains('hh-tc-floating'), true, 'touching the zone floats the stick');
    assert.equal(stick.classList.contains('hh-tc-active'), true);
    assert.equal(stick.style.left, '120px');
    assert.equal(stick.style.top, '300px');
    // Dragging up moves the knob and holds the Up direction.
    zone.dispatch('pointermove', { pointerId: 7, clientX: 120, clientY: 244, preventDefault() {} });
    assert.ok(knob.style.transform.startsWith('translate('));
    assert.notEqual(knob.style.transform, 'translate(0px, 0px)');
    touchInput.step();
    assert.ok(touchInput.isKeyDown('Up'));
    // Lifting the thumb: docked again, knob recentred, the held direction released.
    zone.dispatch('pointerup', { pointerId: 7 });
    assert.equal(stick.classList.contains('hh-tc-floating'), false, 'release docks the stick');
    assert.equal(stick.classList.contains('hh-tc-active'), false);
    assert.equal(stick.style.left, '');
    assert.equal(stick.style.top, '');
    assert.equal(knob.style.transform, 'translate(0px, 0px)');
    touchInput.step();
    assert.equal(touchInput.isKeyDown('Up'), false);
    // A held thumb dropped by suspend() (blur, pause) also snaps the stick back to its dock.
    zone.dispatch('pointerdown', { pointerId: 9, clientX: 90, clientY: 320, preventDefault() {} });
    assert.equal(stick.classList.contains('hh-tc-floating'), true);
    controls.suspend();
    assert.equal(stick.classList.contains('hh-tc-floating'), false);
    assert.equal(stick.classList.contains('hh-tc-active'), false);
    assert.equal(stick.style.left, '');
    controls.hide();
    assert.equal(controls.stripTop(), null, 'stripTop answers null once the strip is hidden');
    controls.destroy();
    assert.equal(fakeDocument.body.children.length, 0, 'destroy() removes the strip');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

check('Q-180 smart action: prompt verbs, harvest, tool verbs, and the sword-only combat rule', () => {
  // The shell's intro onDone branches on touchMode.isTouch — pin that it is a boolean property/getter
  // (never a method, which would be truthy on desktop too).
  assert.equal(typeof createTouchMode({}).isTouch, 'boolean', 'touchMode.isTouch is a boolean, not a method');
  assert.equal(createTouchMode({}).isTouch, false);
  assert.equal(promptVerb(''), null);
  assert.equal(promptVerb('USE: Talk to Vance'), 'talk');
  assert.equal(promptVerb('[E] Read the notice board'), 'read');
  assert.equal(promptVerb('USE: Inspect the fallen tree'), 'inspect');
  assert.equal(promptVerb('USE: Open the gate'), 'other');
  assert.deepEqual(contextAction(), { kind: 'tool', label: 'USE' });
  assert.deepEqual(contextAction({ promptText: 'USE: Talk to Vance', toolId: 'hoe' }), { kind: 'interact', label: 'TALK' });
  assert.deepEqual(contextAction({ promptText: 'USE: Read the notice board' }), { kind: 'interact', label: 'READ' });
  assert.deepEqual(contextAction({ promptText: 'USE: Inspect the fallen tree' }), { kind: 'interact', label: 'INSPECT' });
  assert.deepEqual(contextAction({ readyToHarvest: true, toolId: 'hoe' }), { kind: 'interact', label: 'HARVEST' });
  const labels = { hoe: 'TILL', can: 'WATER', seeds: 'SOW', pickaxe: 'MINE', axe: 'CHOP', sword: 'SWING' };
  for (const [toolId, label] of Object.entries(labels)) {
    assert.deepEqual(contextAction({ toolId }), { kind: 'tool', label }, `${toolId} -> ${label}`);
  }
  assert.deepEqual(contextAction({ toolId: 'unknown' }), { kind: 'tool', label: 'USE' });
  // Combat rule (review blocker 2): only the sword in hand steals a conversational prompt or the
  // harvest context; a tool/empty hand keeps its prompt, and an unknown/escape prompt is never
  // stolen so the player can always flee through it.
  assert.deepEqual(
    contextAction({ promptText: 'USE: Talk to Vance', toolId: 'hoe', combat: true }),
    { kind: 'interact', label: 'TALK' },
    'a hoe never overrides talk in combat',
  );
  assert.deepEqual(contextAction({ promptText: 'USE: Talk to Vance', toolId: 'sword', combat: true }), { kind: 'tool', label: 'SWING' });
  assert.deepEqual(
    contextAction({ promptText: 'USE: Open the gate', toolId: 'sword', combat: true }),
    { kind: 'interact', label: 'USE' },
    'an unknown/escape prompt is never stolen by the combat swing',
  );
  assert.deepEqual(contextAction({ readyToHarvest: true, toolId: 'sword', combat: true }), { kind: 'tool', label: 'SWING' });
  assert.deepEqual(contextAction({ readyToHarvest: true, toolId: 'hoe', combat: true }), { kind: 'interact', label: 'HARVEST' });
  // Q-181: a facing world interactable turns the primary into an interact press even with an item
  // or tool in hand and no prompt text — the porch-chest regression (Torch has no use right now).
  assert.deepEqual(contextAction({ interactable: 'chest', toolId: null }), { kind: 'interact', label: 'OPEN' });
  assert.deepEqual(contextAction({ interactable: 'chest', promptText: '' }), { kind: 'interact', label: 'OPEN' });
  assert.equal(contextAction({ interactable: 'door' }).label, 'ENTER');
  assert.equal(contextAction({ interactable: 'bed' }).label, 'SLEEP');
  assert.equal(contextAction({ interactable: 'board' }).label, 'READ');
  assert.equal(contextAction({ interactable: 'fallenTree' }).label, 'INSPECT');
  assert.equal(contextAction({ interactable: 'moonBloom' }).label, 'PICK');
  assert.equal(contextAction({ interactable: 'ghostCap' }).label, 'PICK');
  assert.equal(contextAction({ interactable: 'station' }).label, 'USE');
  assert.equal(contextAction({ interactable: 'beacon' }).label, 'USE');
  assert.equal(contextAction({ interactable: 'mine' }).label, 'USE');
  assert.equal(contextAction({ interactable: 'stoneCircle' }).label, 'USE');
  assert.equal(INTERACTABLE_ACTION_LABELS.chest, 'OPEN');
  // Interactables always beat a held tool and are never stolen by the combat swing (so the player
  // can open a chest, enter a door or take a station even with the sword out and a monster close).
  assert.deepEqual(
    contextAction({ interactable: 'chest', toolId: 'sword', combat: true }),
    { kind: 'interact', label: 'OPEN' },
    'sword-in-combat never steals a chest/door interactable',
  );
  assert.deepEqual(
    contextAction({ interactable: 'npc', toolId: 'sword', combat: true }),
    { kind: 'interact', label: 'TALK' },
    'an interactable npc with no prompt text still talks',
  );
  assert.deepEqual(
    contextAction({ promptText: 'USE: Talk to Vance', interactable: 'npc', toolId: 'sword', combat: true }),
    { kind: 'tool', label: 'SWING' },
    'a conversational prompt is still overridable by the sword-in-combat rule',
  );
});

check('Q-180 TouchControls primary: label syncs, interact is one-shot, tool holds Space and releases after a mid-hold flip', () => {
  const fakeDocument = {
    body: makeFakeElement('body'),
    head: makeFakeElement('head'),
    hidden: false,
    createElement: (tag) => makeFakeElement(tag),
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const previousDocument = globalThis.document;
  globalThis.document = fakeDocument;
  try {
    let action = { kind: 'interact', label: 'TALK' };
    let interacts = 0;
    const touchInput = createTouchInputState({ codesFor: touchCodesFor });
    const controls = createTouchControls({
      touchInput,
      readAction: () => action,
      actions: { interact: () => { interacts++; } },
    });
    const root = fakeDocument.body.children[0];
    const primary = root.children[3].children[1];
    controls.show();
    assert.equal(primary.textContent, 'TALK');
    assert.equal(primary.dataset.kind, 'interact');
    // Interact press: one shot on pointer-down, no virtual Space press, pointer-up is quiet.
    primary.dispatch('pointerdown', { pointerId: 3, preventDefault() {}, stopPropagation() {} });
    assert.equal(interacts, 1, 'interact fires exactly once on pointer-down');
    assert.equal(primary.classList.contains('hh-tc-pressed'), true);
    touchInput.step();
    assert.equal(touchInput.isKeyDown('UseTool'), false, 'interact press never presses Space');
    primary.dispatch('pointerup', { pointerId: 3 });
    assert.equal(primary.classList.contains('hh-tc-pressed'), false);
    // Tool press: Space lands, step syncs the new label, and a mid-hold flip to interact still
    // releases the Space this pointer pressed (review blocker 1).
    action = { kind: 'tool', label: 'SWING' };
    controls.step();
    assert.equal(primary.textContent, 'SWING');
    assert.equal(primary.dataset.kind, 'tool');
    primary.dispatch('pointerdown', { pointerId: 4, preventDefault() {}, stopPropagation() {} });
    touchInput.step();
    assert.equal(touchInput.isKeyDown('UseTool'), true, 'tool press holds virtual Space');
    action = { kind: 'interact', label: 'INSPECT' };
    controls.step();
    assert.equal(primary.textContent, 'INSPECT', 'label follows the facing read while held');
    primary.dispatch('pointerup', { pointerId: 4 });
    touchInput.step();
    assert.equal(touchInput.isKeyDown('UseTool'), false, 'Space is released even after a mid-hold flip');
    assert.equal(interacts, 1, 'a tool pointer-up never fires an interact');
    // suspend() while a tool pointer is held drops the held Space too.
    action = { kind: 'tool', label: 'TILL' };
    controls.step();
    primary.dispatch('pointerdown', { pointerId: 5, preventDefault() {}, stopPropagation() {} });
    touchInput.step();
    assert.equal(touchInput.isKeyDown('UseTool'), true);
    controls.suspend();
    touchInput.step();
    assert.equal(touchInput.isKeyDown('UseTool'), false, 'suspend drops the held Space');
    assert.equal(primary.classList.contains('hh-tc-pressed'), false);
    controls.destroy();
    assert.equal(fakeDocument.body.children.length, 0);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

check('Q-184 opening click guard: swallows the trailing synthetic click of an opening tap, re-arms after pointerup, releases on timeout', () => {
  assert.equal(armOpeningClickGuard({ win: null }), null, 'no event target -> null (DOM-safe)');
  const makeFakeWindow = () => {
    const listeners = new Map();
    return {
      addEventListener(type, fn, capture) {
        const arr = listeners.get(type) ?? [];
        arr.push({ fn, capture: capture === true });
        listeners.set(type, arr);
      },
      removeEventListener(type, fn, capture) {
        const arr = listeners.get(type) ?? [];
        const i = arr.findIndex((l) => l.fn === fn && l.capture === (capture === true));
        if (i >= 0) arr.splice(i, 1);
      },
      fire(type, event = {}) {
        for (const l of [...(listeners.get(type) ?? [])]) l.fn(event);
      },
      count(type) { return (listeners.get(type) ?? []).length; },
    };
  };
  // 1) The trailing click is swallowed in the capture phase and the guard releases itself.
  const w1 = makeFakeWindow();
  const timers1 = [];
  const release1 = armOpeningClickGuard({
    win: w1,
    setTimer: (fn, ms) => { const id = { fn, ms, cleared: false }; timers1.push(id); return id; },
    clearTimer: (id) => { id.cleared = true; },
  });
  assert.equal(typeof release1, 'function');
  assert.equal(w1.count('click'), 1);
  assert.equal(w1.count('pointerup'), 1);
  let stopped = 0;
  let prevented = 0;
  w1.fire('click', { stopPropagation: () => { stopped++; }, preventDefault: () => { prevented++; } });
  assert.equal(stopped, 1, 'click stopped before reaching the new overlay card');
  assert.equal(prevented, 1);
  assert.equal(w1.count('click'), 0, 'one-shot click listener removed');
  assert.equal(w1.count('pointerup'), 0);
  assert.equal(w1.count('pointercancel'), 0);
  assert.ok(timers1.every((t) => t.cleared), 'safety timer cleared on release');

  // 2) A held opening tap stays guarded until pointerup, then waits a short grace window for the click.
  const w2 = makeFakeWindow();
  const timers2 = [];
  armOpeningClickGuard({
    win: w2,
    timeoutMs: 4000,
    postReleaseMs: 450,
    setTimer: (fn, ms) => { const id = { fn, ms, cleared: false }; timers2.push(id); return id; },
    clearTimer: (id) => { id.cleared = true; },
  });
  assert.equal(timers2[0].ms, 4000, 'long safety timer while the finger is still down');
  w2.fire('pointerup');
  assert.equal(timers2[0].cleared, true, 'safety timer cleared at pointerup');
  assert.equal(timers2[1].ms, 450, 'post-release grace timer armed');
  assert.equal(w2.count('click'), 1, 'click listener stays armed for the synthetic click');
  let caught = 0;
  w2.fire('click', { stopPropagation: () => { caught++; }, preventDefault: () => {} });
  assert.equal(caught, 1);
  assert.equal(w2.count('click'), 0);

  // 3) No click ever arrives: the timeout releases every listener.
  const w3 = makeFakeWindow();
  let timeoutFn = null;
  armOpeningClickGuard({
    win: w3,
    setTimer: (fn) => { if (timeoutFn == null) timeoutFn = fn; return { unref() {} }; },
    clearTimer: () => {},
  });
  assert.equal(typeof timeoutFn, 'function');
  timeoutFn();
  assert.equal(w3.count('click'), 0);
  assert.equal(w3.count('pointerup'), 0);
  assert.equal(w3.count('pointercancel'), 0);

  // 4) TouchControls arms the guard when an interact primary press opens an overlay.
  const fakeWindow = makeFakeWindow();
  const fakeDocument = {
    body: makeFakeElement('body'),
    head: makeFakeElement('head'),
    hidden: false,
    createElement: (tag) => makeFakeElement(tag),
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  try {
    let interacts = 0;
    const touchInput = createTouchInputState({ codesFor: touchCodesFor });
    const controls = createTouchControls({
      touchInput,
      readAction: () => ({ kind: 'interact', label: 'TALK' }),
      actions: { interact: () => { interacts++; } },
    });
    const root = fakeDocument.body.children[0];
    const primary = root.children[3].children[1];
    controls.show();
    assert.equal(fakeWindow.count('click'), 0);
    primary.dispatch('pointerdown', { pointerId: 5, preventDefault() {}, stopPropagation() {} });
    assert.equal(interacts, 1);
    assert.equal(fakeWindow.count('click'), 1, 'interact press arms the opening click guard');
    let swallowed = 0;
    fakeWindow.fire('click', { stopPropagation() { swallowed++; }, preventDefault() {} });
    assert.equal(swallowed, 1, 'the trailing click is swallowed');
    assert.equal(fakeWindow.count('click'), 0);
    controls.destroy();
    assert.equal(fakeDocument.body.children.length, 0);
  } finally {
    if (hadWindow) globalThis.window = prevWindow; else delete globalThis.window;
    if (hadDocument) globalThis.document = prevDocument; else delete globalThis.document;
  }
});

check('Q-185 DialogueOverlay layout: touch centres the card clear of the thumb cluster; desktop keeps the bottom dialogue slot', () => {
  const fakeDocument = {
    body: makeFakeElement('body'),
    head: makeFakeElement('head'),
    createElement: (tag) => makeFakeElement(tag),
  };
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  globalThis.document = fakeDocument;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    let touchMode = true;
    const engine = {
      input: { addKeyListener: () => () => {} },
      pause() {},
      resume() {},
    };
    const session = { state: { npcs: {}, farmer: { world: { clock: 600 } } } };
    const overlay = createDialogueOverlay({ engine, session, isTouch: () => touchMode });
    assert.ok(overlay != null, 'dialogue overlay builds with the fake DOM');
    assert.equal(overlay.open('vance', {}), true);
    const root = fakeDocument.body.children[0];
    const card = root.children[0];
    assert.equal(root.style.alignItems, 'center', 'touch: the card centres vertically, clear of the thumb controls');
    assert.equal(card.style.marginBottom, '0', 'touch: no 12vh bottom-dialogue offset');
    overlay.close();
    assert.equal(overlay.isOpen(), false);
    touchMode = false;
    assert.equal(overlay.open('vance', {}), true);
    assert.equal(root.style.alignItems, 'flex-end', 'desktop: the bottom dialogue-box slot is kept');
    assert.equal(card.style.marginBottom, '12vh');
    overlay.close();
    overlay.destroy();
    assert.equal(fakeDocument.body.children.length, 0);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
    if (prevCaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prevCaf;
  }
});

check('Q-179 AudioManager.resume: background suspend/interrupted resume, promise rejections swallowed, listeners removed on dispose', async () => {
  const listeners = new Map();
  const addFor = (target) => (type, fn) => {
    const key = `${target}:${type}`;
    const arr = listeners.get(key) ?? [];
    arr.push(fn);
    listeners.set(key, arr);
  };
  const removeFor = (target) => (type, fn) => {
    const key = `${target}:${type}`;
    const arr = listeners.get(key) ?? [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };
  const fire = (key) => { for (const fn of [...(listeners.get(key) ?? [])]) fn(); };
  const fakeWindow = { addEventListener: addFor('win'), removeEventListener: removeFor('win') };
  const fakeDocument = { hidden: false, addEventListener: addFor('doc'), removeEventListener: removeFor('doc') };
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = fakeWindow;
  globalThis.document = fakeDocument;
  try {
    const { ctx } = makeAudioBackend();
    const m = createAudioManager({ backend: ctx });
    assert.equal(m.resume(), false, 'nothing to resume before unlock');
    fire('win:keydown'); // first gesture -> unlock (and the context starts running)
    assert.equal(m.unlocked, true);
    assert.equal(ctx.state, 'running');
    assert.ok((listeners.get('win:pointerdown') ?? []).length >= 1, 'lifetime gesture listener stays attached after unlock');
    // Mobile background suspend, then a gesture resumes.
    ctx.state = 'suspended';
    fire('win:pointerdown');
    assert.equal(ctx.state, 'running', 'next gesture resumes a suspended context');
    // iOS Safari parks the context in 'interrupted'.
    ctx.state = 'interrupted';
    assert.equal(m.resume(), true, 'interrupted counts as resumable');
    assert.equal(ctx.state, 'running');
    assert.equal(m.resume(), false, 'a running context needs no resume');
    // A hidden tab must not try; becoming visible again does.
    let resumeCalls = 0;
    const realResume = ctx.resume.bind(ctx);
    ctx.resume = () => { resumeCalls++; return realResume(); };
    ctx.state = 'suspended';
    fakeDocument.hidden = true;
    fire('doc:visibilitychange');
    assert.equal(resumeCalls, 0, 'hidden visibilitychange does not resume');
    fakeDocument.hidden = false;
    fire('doc:visibilitychange');
    assert.equal(resumeCalls, 1);
    assert.equal(ctx.state, 'running');
    // A rejected resume promise (called outside a gesture) must be swallowed, never unhandled.
    let rejected = 0;
    ctx.state = 'suspended';
    ctx.resume = () => { rejected++; return Promise.reject(new Error('needs gesture')); };
    assert.equal(m.resume(), true);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(rejected, 1);
    // dispose() removes every listener (both targets empty) and closes the context.
    m.dispose();
    let remaining = 0;
    for (const arr of listeners.values()) remaining += arr.length;
    assert.equal(remaining, 0, 'dispose removed all audio lifecycle listeners');
  } finally {
    if (hadWindow) globalThis.window = previousWindow; else delete globalThis.window;
    if (hadDocument) globalThis.document = previousDocument; else delete globalThis.document;
  }
});

check('Q-179 autosave guard: only an established live run off cooldown may flush', () => {
  const live = {
    screen: 'playing', sleeping: false, fadeTarget: 0, epilogueOpen: false,
    progression: { beatIndex: 2 }, daysPlayed: 1, health: 90, clock: 600, dayEndMinute: 1560,
  };
  assert.equal(shouldFlushAutoSave(live), true);
  assert.equal(shouldFlushAutoSave({ ...live, screen: 'title' }), false);
  assert.equal(shouldFlushAutoSave({ ...live, screen: 'intro' }), false);
  assert.equal(shouldFlushAutoSave({ ...live, sleeping: true }), false);
  assert.equal(shouldFlushAutoSave({ ...live, fadeTarget: 1 }), false);
  assert.equal(shouldFlushAutoSave({ ...live, epilogueOpen: true }), false);
  assert.equal(shouldFlushAutoSave({ ...live, health: 0 }), false, 'a downed farmer belongs to the Cozy Fail path');
  assert.equal(shouldFlushAutoSave({ ...live, clock: 1560 }), false, 'past pass-out belongs to the sleep path');
  assert.equal(shouldFlushAutoSave({ ...live, progression: {} }), false, 'a fresh un-started run must not clobber a multi-day auto save');
  assert.equal(shouldFlushAutoSave({ ...live, progression: null, daysPlayed: 1 }), false);
  assert.equal(shouldFlushAutoSave({ ...live, progression: { starterChestClaimed: true } }), true, 'chest claimed = established');
  assert.equal(shouldFlushAutoSave({ ...live, progression: { day1IntroDone: true } }), true);
  assert.equal(shouldFlushAutoSave({ ...live, progression: { beatIndex: 1 } }), true);
  assert.equal(shouldFlushAutoSave({ ...live, progression: {}, daysPlayed: 2 }), true, 'a rolled day = established');
});

check('Q-179 IntroOverlay: open pauses under intro, next/prev/keys drive slides, skip resumes and fires onDone once', () => {
  const fakeDocument = {
    body: makeFakeElement('body'),
    head: makeFakeElement('head'),
    createElement: (tag) => makeFakeElement(tag),
  };
  const previousDocument = globalThis.document;
  globalThis.document = fakeDocument;
  try {
    const calls = [];
    let keyListener = null;
    const engine = {
      input: { addKeyListener: (fn) => { keyListener = fn; return () => { keyListener = null; }; } },
      pause: (reason) => calls.push(`pause:${reason}`),
      resume: (reason) => calls.push(`resume:${reason}`),
    };
    const overlay = createIntroOverlay({ engine, onDone: () => calls.push('done') });
    assert.ok(overlay != null, 'overlay builds with the fake DOM');
    overlay.open();
    assert.equal(overlay.isOpen(), true);
    assert.equal(overlay.slideIndex(), 0);
    assert.deepEqual(calls, ['pause:intro']);
    overlay.next();
    assert.equal(overlay.slideIndex(), 1);
    overlay.prev();
    assert.equal(overlay.slideIndex(), 0);
    assert.equal(keyListener({ code: 'ArrowLeft' }), true, 'back at slide 0 is swallowed');
    assert.equal(overlay.slideIndex(), 0);
    keyListener({ code: 'ArrowRight' });
    assert.equal(overlay.slideIndex(), 1);
    keyListener({ code: 'Space' });
    keyListener({ code: 'Enter' });
    keyListener({ code: 'KeyE' });
    assert.equal(overlay.slideIndex(), 4, 'last slide reached');
    assert.equal(keyListener({ code: 'Escape' }), true);
    assert.equal(overlay.isOpen(), false);
    assert.deepEqual(calls, ['pause:intro', 'resume:intro', 'done'], 'skip closed once, resumed intro, ran onDone once');
    // A second skip is a no-op (no duplicate onDone).
    overlay.skip();
    assert.deepEqual(calls, ['pause:intro', 'resume:intro', 'done']);
    overlay.destroy();
    assert.equal(keyListener, null, 'destroy unsubscribes the key listener');
    assert.equal(fakeDocument.body.children.length, 0, 'destroy removes the card');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

// ---------------------------------------------------------------------------

await Promise.all(pending);

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);