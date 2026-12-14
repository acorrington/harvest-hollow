/**
 * Headless checks for `js/characters/Character.js`: the bounding-box math from the decompile, the
 * `getMovementSpeed` conversion from `Farmer.cs`, velocity integration, the facing/movement API,
 * and registration with `GameEngine` as both an Updatable and a Drawable.
 *
 * Run with `node tests/verify-character.mjs` (or `npm test`, which runs both harnesses).
 */
import assert from 'node:assert/strict';
import { Character, FACING } from '../js/characters/Character.js';
import { GameEngine } from '../engine/GameEngine.js';

let passed = 0;
let failed = 0;
const failures = [];

/** @param {string} name @param {() => void} fn */
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    failures.push(`${name}: ${error?.message ?? error}`);
  }
}

const FRAME_MS = 1000 / 60;
const FRAME_S = FRAME_MS / 1000;

/** @param {object} [options] @returns {Character} */
function make(options = {}) {
  return new Character(options);
}

/** @param {object} box @param {{ x: number, y: number, width: number, height: number }} want */
function assertBox(box, want) {
  assert.equal(box.x, want.x, `box.x ${box.x} !== ${want.x}`);
  assert.equal(box.y, want.y, `box.y ${box.y} !== ${want.y}`);
  assert.equal(box.width, want.width, `box.width ${box.width} !== ${want.width}`);
  assert.equal(box.height, want.height, `box.height ${box.height} !== ${want.height}`);
}

// ---------------------------------------------------------------------------
// Canvas + loop stubs. Enough of a browser for `GameEngine` to run one frame at a time.
// ---------------------------------------------------------------------------

function makeCtx(name) {
  const calls = [];
  return {
    name,
    calls,
    fillStyle: '#000000',
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    save() {
      calls.push('save');
    },
    restore() {
      calls.push('restore');
    },
    clearRect(...args) {
      calls.push('clearRect', ...args);
    },
    fillRect(...args) {
      calls.push('fillRect', ...args);
    },
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    fill() {},
    stroke() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    drawImage(image, ...args) {
      calls.push('drawImage', image?.name ?? image, ...args);
    },
    measureText(text) {
      return { width: String(text).length * 6 };
    },
    fillText() {},
    setTransform() {},
    translate() {},
    scale() {},
  };
}

function makeCanvas(width = 1280, height = 720, label = 'canvas') {
  const contexts = new Map();
  const canvas = {
    name: label,
    width,
    height,
    style: {},
    getContext(kind) {
      if (!contexts.has(kind)) {
        const ctx = makeCtx(`${label}:${kind}`);
        // `GameEngine.clear()` reads `ctx.canvas.width`, so a context must point back at its canvas.
        ctx.canvas = canvas;
        contexts.set(kind, ctx);
      }
      return contexts.get(kind);
    },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }),
    focus() {},
  };
  canvas._contexts = contexts;
  return canvas;
}

const saved = {
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  DateNow: Date.now,
  document: globalThis.document,
  window: globalThis.window,
};

let nextFrameId = 1;
/** @type {Map<number, Function>} */
const pending = new Map();
let now = 1_000_000;

globalThis.requestAnimationFrame = (callback) => {
  const id = nextFrameId++;
  pending.set(id, callback);
  return id;
};
globalThis.cancelAnimationFrame = (id) => pending.delete(id);
globalThis.Date.now = () => now;
globalThis.document = {
  visibilityState: 'visible',
  hidden: false,
  documentElement: { style: {}, setAttribute() {} },
  addEventListener() {},
  removeEventListener() {},
  // The engine allocates its render targets through this, so a stub without it makes every
  // buffer `undefined` and the frame dies in `clear()`.
  createElement: (tag) => (tag === 'canvas' ? makeCanvas(1280, 720, 'offscreen') : { style: {} }),
};
globalThis.window = {
  devicePixelRatio: 1,
  innerWidth: 1600,
  innerHeight: 900,
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
};

/** Deliver `count` rAF callbacks at `stepMs` spacing. */
function pump(count, stepMs = FRAME_MS) {
  for (let driven = 0; driven < count; driven++) {
    const next = pending.entries().next();
    if (next.done) throw new Error(`the engine queued no further frames after ${driven} of ${count}`);
    const [id, callback] = next.value;
    pending.delete(id);
    now += stepMs;
    callback(now);
  }
}

/** @param {object} [options] @returns {GameEngine} */
function makeEngine(options = {}) {
  return new GameEngine(makeCanvas(1280, 720, 'char-canvas'), {
    logicalWidth: 1280,
    logicalHeight: 720,
    ...options,
  });
}

// ---------------------------------------------------------------------------
// GetBoundingBox: Character.cs L1347-1356
// ---------------------------------------------------------------------------

// Phase 11.0 flipped the default to the source's 64 px tiles, so the 16 px row is opt-in.
check('the box at tileSize 16 is position + (2, 4), 12x8', () => {
  assertBox(make({ x: 100, y: 200, tileSize: 16 }).getBoundingBox(), { x: 102, y: 204, width: 12, height: 8 });
});

check('the box at tileSize 64 reproduces Character.cs L1355 verbatim', () => {
  const c = make({ x: 100, y: 200, tileSize: 64 });
  assertBox(c.getBoundingBox(), { x: 108, y: 216, width: 48, height: 32 });
});

check('the box width is three quarters of the positioned sprite width', () => {
  const c = make({ tileSize: 16, spriteWidth: 32 });
  assert.equal(c.getSpriteWidthForPositioning(), 32);
  assert.equal(c.getBoundingBox().width, 24);
});

check('forceOneTileWide clamps the width input to one tile (L1340-1343)', () => {
  const c = make({ tileSize: 16, spriteWidth: 32, forceOneTileWide: true });
  assert.equal(c.getSpriteWidthForPositioning(), 16);
  assert.equal(c.getBoundingBox().width, 12);
});

check('no sprite means an empty box (L1349-1352)', () => {
  const c = make({ sprite: null });
  assertBox(c.getBoundingBox(), { x: 0, y: 0, width: 0, height: 0 });
  assert.equal(Character.isEmpty(c.getBoundingBox()), true);
  // The renderer's "empty box paints nothing" rule lives in `tests/verify-renderer.mjs` now:
  // `Character` is state-only (porting Rule 6) and has no `draw`.
});

check('a fractional position floors like the (int) cast', () => {
  // No scale named, so this exercises the default: the source's 64 px tiles (Phase 11.0),
  // i.e. the L1355 offsets +8/+16 and the 48x32 box.
  assertBox(make({ x: 10.9, y: 20.7 }).getBoundingBox(), { x: 18, y: 36, width: 48, height: 32 });
});

check('getBoundingBox returns a fresh object every call', () => {
  const c = make({ x: 64, y: 64 });
  const first = c.getBoundingBox();
  first.x += 999;
  assert.notEqual(c.getBoundingBox(), first);
  assert.equal(c.getBoundingBox().x, 72); // default 64 px tiles: the box starts at position + 8 (L1355)
});

check('intersects distinguishes an overlap from an edge touch', () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };
  assert.equal(Character.intersects(a, { x: 9, y: 9, width: 10, height: 10 }), true);
  assert.equal(Character.intersects(a, { x: 10, y: 0, width: 10, height: 10 }), false);
});

// ---------------------------------------------------------------------------
// Derived state: StandingPixel / Tile / setTileLocation
// ---------------------------------------------------------------------------

check('setTileLocation centres the sprite origin on the tile (L1393-1402)', () => {
  const c = make({ tileSize: 16 });
  c.setTileLocation(3, 5);
  assert.deepEqual(c.position, { x: 56, y: 88 });
  assertBox(c.getBoundingBox(), { x: 58, y: 92, width: 12, height: 8 });
});

check('centerOnTile puts the box centre exactly on the tile centre', () => {
  for (const tileSize of [16, 64]) {
    const c = make({ tileSize });
    c.centerOnTile(3, 5);
    const box = c.getBoundingBox();
    assert.deepEqual(c.standingPixel, {
      x: Math.floor((3 + 0.5) * tileSize),
      y: Math.floor((5 + 0.5) * tileSize),
    }, `tileSize ${tileSize}`);
    assert.deepEqual(c.tile, { x: 3, y: 5 }, `tileSize ${tileSize}`);
    assert.ok(box.width < tileSize && box.height < tileSize, 'the box should sit inside one tile');
  }
});

check('Tile is measured from the box centre, not from Position', () => {
  // Position (15, 15) is still tile 0, but the box centre is at (23, 23) -> tile 1.
  const c = make({ tileSize: 16, x: 15, y: 15 });
  assert.deepEqual(c.tile, { x: 1, y: 1 });
});

check('standingPixel and getStandingPosition agree', () => {
  const c = make({ x: 200, y: 300 });
  assert.deepEqual(c.getStandingPosition(), c.standingPixel);
});

check('feetPoint is the box bottom centre', () => {
  const c = make({ x: 32, y: 32 });
  const box = c.getBoundingBox();
  assert.deepEqual(c.feetPoint(), { x: box.x + box.width / 2, y: box.y + box.height });
});

check('getLocalPosition subtracts the other character (L1378-1382)', () => {
  const a = make({ x: 100, y: 100 });
  const b = make({ x: 140, y: 90 });
  assert.deepEqual(a.getLocalPosition(b), { x: -40, y: 10 });
});

check('derived state follows a mutated position', () => {
  const c = make({ tileSize: 16 });
  c.centerOnTile(2, 2);
  c.position.x += 32;
  c.update(0);
  assert.deepEqual(c.tile, { x: 4, y: 2 });
});

// ---------------------------------------------------------------------------
// Velocity integration
// ---------------------------------------------------------------------------

check('update adds velocity once per 60 Hz frame', () => {
  const c = make();
  c.xVelocity = 0.5;
  c.yVelocity = -0.3;
  c.update(FRAME_S);
  assert.ok(Math.abs(c.position.x - 0.5) < 1e-9, `x was ${c.position.x}`);
  assert.ok(Math.abs(c.position.y + 0.3) < 1e-9, `y was ${c.position.y}`);
});

check('a longer step scales velocity instead of teleporting', () => {
  const c = make();
  c.xVelocity = 0.6;
  c.update(250 / 1000);
  assert.ok(Math.abs(c.position.x - 0.6 * 15) < 1e-6, `x was ${c.position.x}`);
});

check('a zero or non-finite step moves nothing', () => {
  const c = make({ x: 5, y: 5 });
  c.xVelocity = 3;
  c.update(0);
  c.update(Number.NaN);
  c.update(-1);
  assert.deepEqual(c.position, { x: 5, y: 5 });
});

check('the move flags alone do not move the entity (no walk integrator)', () => {
  const c = make({ speed: 4 });
  c.setMovingDown(true);
  c.update(FRAME_S);
  assert.equal(c.position.y, 0);
});

check('applyMoveFlags walks at the rate the stat implies', () => {
  const c = make({ speed: 4, applyMoveFlags: true });
  c.setMovingDown(true);
  for (let i = 0; i < 60; i++) c.update(FRAME_S);
  // 4 tiles/second in the source's units is 4.125, so one second is 264 px at the source's
  // 64 px tiles — the default since Phase 11.0, where the stat rate *is* the walked distance.
  assert.ok(c.position.y > 240 && c.position.y < 288, `moved ${c.position.y} px in one second`);
  assert.equal(c.position.x, 0);
});

check('velocity and flag movement add up in the same step', () => {
  const c = make({ speed: 4, applyMoveFlags: true, walkSpeed: 1 });
  c.setMovingRight(true);
  c.xVelocity = 0.5;
  c.update(FRAME_S);
  assert.ok(Math.abs(c.position.x - 1.5) < 1e-9, `x was ${c.position.x}`);
});

// ---------------------------------------------------------------------------
// Speed stat -> step size: Farmer.cs L8101-8128
// ---------------------------------------------------------------------------

check('getMovementSpeed matches (speed * 0.066 * ms) in the source space', () => {
  const c = make({ tileSize: 64, speed: 4 });
  const speed = c.getMovementSpeed(FRAME_MS);
  assert.ok(Math.abs(speed - 4 * 0.066 * FRAME_MS) < 1e-9, `got ${speed}`);
  assert.ok(Math.abs(speed - 4.4) < 0.01, `expected ~4.4 px per frame, got ${speed}`);
});

check('getMovementSpeed scales with tileSize and follows addedSpeed', () => {
  const c = make({ tileSize: 16, speed: 4 });
  const base = c.getMovementSpeed(FRAME_MS);
  assert.ok(Math.abs(base - 1.1) < 0.01, `expected ~1.1 px per frame, got ${base}`);
  c.addedSpeed = 4;
  assert.ok(Math.abs(c.getMovementSpeed(FRAME_MS) - base * 2) < 1e-9, 'doubling the stat should double the step');
});

check('the source floor of one pixel survives a zero stat', () => {
  assert.ok(Math.abs(make({ tileSize: 64, speed: 0 }).getMovementSpeed(FRAME_MS) - 1) < 1e-9);
  assert.ok(Math.abs(make({ tileSize: 16, speed: 0 }).getMovementSpeed(FRAME_MS) - 0.25) < 1e-9);
});

check('the diagonal factor is the source 0.707, so corners are not faster', () => {
  const c = make({ speed: 4 });
  const straight = c.getMovementSpeed(FRAME_MS, false);
  assert.ok(Math.abs(c.getMovementSpeed(FRAME_MS, true) - straight * 0.707) < 1e-9);

  const down = make({ speed: 4, applyMoveFlags: true });
  const corner = make({ speed: 4, applyMoveFlags: true });
  down.setMovingDown(true);
  corner.setMovingDown(true);
  corner.setMovingRight(true);
  for (let i = 0; i < 30; i++) {
    down.update(FRAME_S);
    corner.update(FRAME_S);
  }
  const straightRun = down.position.y;
  const cornerRun = Math.hypot(corner.position.x, corner.position.y);
  assert.ok(cornerRun < straightRun, `corner ${cornerRun.toFixed(2)} should trail ${straightRun.toFixed(2)}`);
});

check('isDiagonal matches movementDirections.Count > 1', () => {
  const c = make();
  c.setMovingDown(true);
  assert.equal(c.isDiagonal(), false);
  c.setMovingRight(true);
  assert.equal(c.isDiagonal(), true);
  c.setMovingLeft(true);
  assert.equal(c.isDiagonal(), false, 'left and right cancel out');
});

// ---------------------------------------------------------------------------
// Flags, facing, halting
// ---------------------------------------------------------------------------

check('halt zeroes velocity and every direction flag', () => {
  const c = make();
  c.setMovingUp(true);
  c.setMovingLeft(true);
  c.setTrajectory(1, 1, false);
  c.halt();
  assert.equal(c.xVelocity, 0);
  assert.equal(c.yVelocity, 0);
  assert.equal(c.isMoving(), false);
});

check('stopWithoutChangingFrame keeps velocity (L1358-1364)', () => {
  const c = make();
  c.setMovingDown(true);
  c.setTrajectory(0, 0.4, false);
  c.stopWithoutChangingFrame();
  assert.equal(c.moveDown, false);
  assert.equal(c.yVelocity, 0.4);
});

check('releasing a direction halts, the way SetMovingUp(false) does (L604-607)', () => {
  const c = make();
  c.setMovingUp(true);
  c.setTrajectory(0.3, -0.3, false);
  c.setMovingUp(false);
  assert.equal(c.xVelocity, 0);
  assert.equal(c.yVelocity, 0);
});

check('velocity alone is not isMoving, but setTrajectory can still face (L1384-1391)', () => {
  const c = make({ facing: FACING.DOWN });
  c.setTrajectory(2, 0, false);
  assert.equal(c.isMoving(), false, 'knockback is not walking');
  assert.equal(c.facingDirection, FACING.DOWN, 'face=false must not turn the character');
  assert.equal(c.setTrajectory(2, 0), FACING.RIGHT);
  assert.equal(c.facingDirection, FACING.RIGHT);
});

check('setMovingInFacingDirection sets exactly one flag per facing', () => {
  const flags = ['moveUp', 'moveRight', 'moveDown', 'moveLeft'];
  const byFacing = { [FACING.UP]: 'moveUp', [FACING.RIGHT]: 'moveRight', [FACING.DOWN]: 'moveDown', [FACING.LEFT]: 'moveLeft' };
  for (const facing of [FACING.UP, FACING.RIGHT, FACING.DOWN, FACING.LEFT]) {
    const c = make({ facing });
    c.setMovingInFacingDirection();
    for (const flag of flags) {
      assert.equal(c[flag], flag === byFacing[facing], `facing ${facing} should set only ${byFacing[facing]}`);
    }
  }
});

check('getDirection reads the velocity vector (L730-750)', () => {
  const cases = [
    [[0, -0.6], FACING.UP],
    [[0.6, 0], FACING.RIGHT],
    [[0, 0.6], FACING.DOWN],
    [[-0.6, 0], FACING.LEFT],
    [[-1, -2], FACING.UP],
    [[2, -1], FACING.RIGHT],
    [[1, 2], FACING.DOWN],
    [[-2, 1], FACING.LEFT],
  ];
  for (const [[x, y], want] of cases) {
    const c = make({ facing: FACING.DOWN });
    c.setTrajectory(x, y, false);
    assert.equal(c.getDirection(), want, `trajectory (${x}, ${y})`);
  }
});

check('a perfectly diagonal velocity falls through to FacingDirection', () => {
  // The source compares magnitudes with ==, so all eight tests fail and facing wins.
  const c = make({ facing: FACING.LEFT });
  c.setTrajectory(-2, -2, false);
  assert.equal(c.getDirection(), FACING.LEFT);
  assert.equal(c.setTrajectory(2, 2, false), FACING.LEFT);
});

check('faceDirection validates its range and its fallback', () => {
  const c = make({ facing: FACING.DOWN });
  assert.equal(c.faceDirection(FACING.UP), true);
  assert.equal(c.facingDirection, FACING.UP);
  assert.equal(c.faceDirection(FACING.UP), false, 'facing the same way is not a change');
  assert.equal(c.faceDirection(9), false, 'out of range with no fallback is rejected');
  assert.equal(c.facingDirection, FACING.UP);
  assert.equal(c.faceDirection(9, FACING.RIGHT), true);
  assert.equal(c.facingDirection, FACING.RIGHT);
});

check('the facingDirection setter rejects out-of-range writes', () => {
  const c = make({ facing: FACING.RIGHT });
  c.facingDirection = 7;
  c.facingDirection = -1;
  assert.equal(c.facingDirection, FACING.RIGHT);
  c.facingDirection = FACING.LEFT;
  assert.equal(c.facingDirection, FACING.LEFT);
});

check('getFacingDirection derives facing from the sprite row (L656-671)', () => {
  const c = make({ facing: FACING.LEFT });
  const rows = [[0, FACING.DOWN], [5, FACING.RIGHT], [9, FACING.UP], [13, FACING.LEFT]];
  for (const [frame, want] of rows) {
    c.sprite.currentFrame = frame;
    assert.equal(c.getFacingDirection(), want, `frame ${frame}`);
  }
});

check('the speed setter keeps the stat integral like the source int', () => {
  const c = make({ speed: 4 });
  c.speed = 6.9;
  assert.equal(c.speed, 6);
});

// ---------------------------------------------------------------------------
// State-only: no draw (porting Rule 6 — rendering lives in the shell's SceneRenderer)
// ---------------------------------------------------------------------------

check('a Character has no draw method and no render plumbing', () => {
  const c = make({ x: 80, y: 40 });
  assert.equal(typeof c.draw, 'undefined', 'Character must stay headless');
  assert.equal('target' in c, false, 'no GameView buffer field');
  assert.equal('order' in c, false, 'no draw-layer priority field');
  assert.equal('debugColor' in c, false, 'no debug fill colour');
  // The geometry the renderer paints from is still here:
  assertBox(c.getBoundingBox(), { x: 88, y: 56, width: 48, height: 32 }); // default 64 px tiles: L1355
  assert.deepEqual(c.feetPoint(), { x: 112, y: 88 }); // box bottom-centre, the renderer's depth key
});

// ---------------------------------------------------------------------------
// GameEngine integration
// ---------------------------------------------------------------------------

check('one instance registers as a system and refuses to be a draw layer', () => {
  const engine = makeEngine();
  const farmer = new Character({ id: 'Farmer', name: 'Aaron', x: 200, y: 200, speed: 4, applyMoveFlags: true });
  engine.addSystem(farmer, 10);
  // No draw layer: `Character` is state-only (porting Rule 6) — painting is the shell's job.
  assert.throws(() => engine.addDrawLayer(farmer, 20), /requires an object with draw/);
  try {
    assert.equal(engine.systems.includes(farmer), true, 'not registered as an Updatable');
    assert.equal(engine._label(farmer), 'Farmer', 'the debug label should prefer the name');

    engine.start();
    farmer.setMovingDown(true);
    const before = farmer.position.y;
    pump(30);
    assert.ok(farmer.position.y > before, `the engine never moved the entity (${farmer.position.y})`);
    assert.equal(engine.systems.includes(farmer), true, 'a system must survive a frame');

    assert.equal(engine.removeSystem(farmer), true);
    assert.equal(engine.systems.includes(farmer), false);
  } finally {
    engine.destroy();
    pending.clear();
  }
});

check('a paused engine skips the entity (no draw layer exists)', () => {
  const engine = makeEngine();
  const npc = new Character({ id: 'NPC', x: 10, y: 10 });
  engine.addSystem(npc, 0);
  try {
    engine.start();
    pump(5);
    npc.setTrajectory(0, 1.5, false);
    const y = npc.position.y;
    engine.pause();
    assert.equal(engine.paused, true);
    pump(5);
    assert.equal(npc.position.y, y, 'a frozen system must not move');
    engine.resume();
    pump(2);
    assert.notEqual(npc.position.y, y, 'the entity should move again once resumed');
  } finally {
    engine.destroy();
    pending.clear();
  }
});

check('an ignoreFreeze entity keeps moving through input freeze', () => {
  const engine = makeEngine();
  const frozenOne = new Character({ id: 'Frozen' });
  const skater = new Character({ id: 'Skater', ignoreFreeze: true });
  engine.addSystem(frozenOne, 0);
  engine.addSystem(skater, 1);
  try {
    engine.start();
    pump(2);
    engine.freezeControls = true;
    frozenOne.setTrajectory(0, 1, false);
    skater.setTrajectory(0, 1, false);
    pump(10);
    assert.equal(frozenOne.position.y, 0, 'a normal system should be skipped while frozen');
    assert.ok(skater.position.y > 0, 'ignoreFreeze should keep the entity integrating');
  } finally {
    engine.freezeControls = false;
    engine.destroy();
    pending.clear();
  }
});

check('velocity is frame-rate independent through the engine loop', () => {
  const engine = makeEngine({ fixedTimestepMs: FRAME_MS });
  const c = new Character({ id: 'Raft', x: 0, y: 0 });
  engine.addSystem(c, 0);
  try {
    engine.start();
    c.setTrajectory(0.5, 0, false);
    pump(31); // 30 fixed steps after the zero-delta first frame
    const slow = c.position.x;
    engine.destroy();

    pending.clear();
    now = 1_000_000;
    const engine2 = makeEngine({ fixedTimestepMs: FRAME_MS });
    const fast = new Character({ id: 'Raft', x: 0, y: 0 });
    engine2.addSystem(fast, 0);
    engine2.start();
    fast.setTrajectory(0.5, 0, false);
    pump(61, FRAME_MS / 2); // same wall clock at double the rate: the clamp caps steps per frame
    engine2.destroy();

    assert.ok(slow > 0, 'velocity never applied');
    // 30 fixed steps at 0.5 px each. Half-length frames deliver the same wall clock; the
    // accumulator may round one step differently, hence the one-step tolerance.
    assert.ok(Math.abs(slow - 15) < 1, `${slow} should sit within one step of 15`);
    assert.ok(Math.abs(fast.position.x - 15) < 1, `${fast.position.x} should sit within one step of 15`);
  } finally {
    pending.clear();
  }
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

if (saved.requestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
else globalThis.requestAnimationFrame = saved.requestAnimationFrame;
if (saved.cancelAnimationFrame === undefined) delete globalThis.cancelAnimationFrame;
else globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
globalThis.Date.now = saved.DateNow;
if (saved.document === undefined) delete globalThis.document;
else globalThis.document = saved.document;
if (saved.window === undefined) delete globalThis.window;
else globalThis.window = saved.window;

console.log(`verify-character: ${passed} passed, ${failed} failed, ${passed + failed} total`);
if (failed > 0) {
  for (const line of failures) console.log(`FAIL ${line}`);
  process.exitCode = 1;
}
