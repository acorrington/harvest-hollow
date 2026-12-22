// Headless verification harness for js/ - NOT part of the game build.
// Run: npm test   (i.e. `node tests/verify-engine.mjs`, which imports js/*)
//
// Installs just enough of `window` / `document` / canvas / requestAnimationFrame for the engine to
// run unchanged, then drives the loop by hand: the rAF callbacks the engine queues are invoked with
// a synthetic clock, so every check exercises the real _frame() path, update and render both.
import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';

// ---------------- minimal DOM stubs ----------------
/** @type {Array<{ cb: Function, owner: object }>} */
const rafQueue = [];
let now = 0;

/** Engines created so far; each check stops the previous ones so queues never interleave. */
const engines = [];

globalThis.requestAnimationFrame = (cb) => {
  const id = ++rafId;
  rafQueue.push({ id, cb, owner: currentOwner });
  return id;
};
globalThis.cancelAnimationFrame = (id) => {
  const index = rafQueue.findIndex((entry) => entry.id === id);
  if (index !== -1) rafQueue.splice(index, 1);
};
let rafId = 0;
globalThis.devicePixelRatio = 2;

/** Set by makeEngine() so queued frames remember which engine queued them. */
let currentOwner = null;

function makeCtx(canvas) {
  const calls = { clearRect: [], fillRect: [], drawImage: [], fillText: [], setTransform: [], strokeRect: [], radialGradients: [] };
  const gradient = { addColorStop() {} };
  return {
    canvas,
    calls,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: '',
    lineWidth: 1,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    quadraticCurveTo() {},
    roundRect() {},
    fill() {},
    stroke() {},
    strokeRect(...a) { calls.strokeRect.push(a); },
    createRadialGradient(...a) {
      const radial = { stops: [], addColorStop(offset, color) { this.stops.push([offset, color]); } };
      calls.radialGradients.push({ args: a, stops: radial.stops });
      return radial;
    },
    createLinearGradient() { return gradient; },
    measureText(text) { return { width: String(text).length * 7 }; },
    setTransform(a, b, c, d, e, f) { calls.setTransform.push([a, b, c, d, e, f]); },
    clearRect(...a) { calls.clearRect.push(a); },
    fillRect(...a) { calls.fillRect.push(a); },
    drawImage(...a) { calls.drawImage.push(a); },
    fillText(...a) { calls.fillText.push(a); },
  };
}

function makeCanvas({ parentWidth = 1600, parentHeight = 900 } = {}) {
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    parentElement: {
      getBoundingClientRect: () => ({ width: parentWidth, height: parentHeight, left: 0, top: 0 }),
    },
    getBoundingClientRect: () => canvas._rect,
    _rect: { left: 0, top: 0, width: 1600, height: 900 },
    _listeners: new Map(),
    addEventListener(name, cb) {
      if (!this._listeners.has(name)) this._listeners.set(name, new Set());
      this._listeners.get(name).add(cb);
    },
    removeEventListener(name, cb) { this._listeners.get(name)?.delete(cb); },
    dispatch(name, event) {
      for (const cb of this._listeners.get(name) ?? []) cb(event);
    },
    _ctx: null,
    getContext() {
      if (!this._ctx) this._ctx = makeCtx(this);
      return this._ctx;
    },
  };
  return canvas;
}

class StubTarget extends EventTarget {}
const win = new StubTarget();
setMaxListeners(320, win);
win.innerWidth = 1600;
win.innerHeight = 900;
win.matchMedia = undefined;
globalThis.window = win;
globalThis.ResizeObserver = undefined;

const doc = new StubTarget();
setMaxListeners(320, doc);
doc.hidden = false;
doc.createElement = (tag) => (tag === 'canvas' ? makeCanvas() : {});
globalThis.document = doc;

// `event.target` is getter-only on real Events, so key events report `win` as their target,
// which InputManager._isTextEntry() rejects (no tagName) - the desired "not a text field" case.
const keys = {
  down(code) {
    const event = new Event('keydown');
    event.code = code;
    win.dispatchEvent(event);
  },
  up(code) {
    const event = new Event('keyup');
    event.code = code;
    win.dispatchEvent(event);
  },
};

const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;

// Run with:  node tests/verify-engine.mjs
const engineModule = await import('../engine/GameEngine.js');
const inputModule = await import('../engine/InputManager.js');
const viewModule = await import('../engine/GameView.js');
const { GameEngine } = engineModule;
const { InputManager } = inputModule;
const { GameView } = viewModule;
// The demo game last: importing it proves the whole graph parses and touches no DOM at module
// scope. Its auto-boot guard needs `document.getElementById`, which the stub deliberately omits
// until the integration check below installs it.
const mainModule = await import('../games/harvest-hollow/main.js');
const viewPolicyModule = await import('../games/harvest-hollow/render/viewPolicy.js');
// M14 (Q-190): the forge ladder's sword factory, a live monster archetype for the shell combat
// checks, and the pure combat-feel constants the check reads.
const { createSword } = await import('../js/tools/swordTiers.js');
const { BlightCrawler } = await import('../js/characters/BlightCrawler.js');
const combatFeelModule = await import('../js/combat/combatFeel.js');
// Milestone 2: the day-end minute the shell's `time` system rolls the day over at (the 2:00 AM
// pass-out, 1560 absolute minutes). The rollover check below collapses the clock onto it rather
// than the demo's old 20:00 end-of-day.
const { DAY_END_MINUTE } = await import('../games/harvest-hollow/constants.js');
// Milestone 4: the Cozy Fail rescue wake stamina. The 2:00 AM pass-out now routes through the fail
// entry point (`triggerCozyFail('passOut')`), so the rollover check below pins the 50/100 wake the
// resolver hands `beginSleep` — not the full refill the bed and the KeyT debug rollover still give.
const { FAIL_WAKE_STAMINA } = await import('../js/monsters/cozyFail.js');
// M16 (Q-194): the pure echo rules and the overworld beacon landmarks the New Game+ check reads.
const { echoCycle } = await import('../js/progression/valleyRemembers.js');
const { OVERWORLD_KEY, OVERWORLD_LANDMARKS, OVERWORLD_START } = await import('../js/world/overworld.js');
// M19 (Q-197): the pure paranoia-tell rules the shell's Storm knock / Scarecrow Night checks read.
const paranoiaModule = await import('../js/monsters/paranoiaTells.js');
const { titleMenuLayout: titleMenuLayoutForTest } = await import('../games/harvest-hollow/render/OverlayLayers.js');
const { MineShaft } = await import('../js/locations/MineShaft.js');
const { COLD_OPEN_STAGES } = await import('../js/progression/coldOpen.js');
const { Object: StObject } = await import('../js/objects/Object.js');
// Milestone 2: the three lighting modules — the day clock's arithmetic, the lantern bag and the
// per-location light registry. main.js already pulled them in (same specifier resolution, so the
// very instances the shell runs with); importing them directly lets the checks below pin the pure
// math without booting a game.
const hollowClockModule = await import('../js/lighting/HollowClock.js');
const lanternModule = await import('../js/lighting/Lantern.js');
const lightRegistryModule = await import('../js/lighting/LightRegistry.js');
// Step 5's MineShaft render pass imports the host draw functions and the demo ruleset directly:
// both are pure over a location + a recording context, so the check below needs no running engine.
// (main.js already pulled the same modules in, so these resolve to the identical instances.)
const rendererModule = await import('../games/harvest-hollow/render/renderer.js');
const rulesetModule = await import('../games/harvest-hollow/ruleset/index.js');
// Phase 1 Step 6: the extracted engine modules, imported directly so the checks below prove they
// load and run headlessly. Same specifier resolution as main.js's imports, so these are the very
// instances the shell runs with.
const cameraModule = await import('../engine/Camera.js');
const particlesModule = await import('../engine/Particles.js');
const mathModule = await import('../engine/math.js');
const hudHelpersModule = await import('../engine/ui/hudHelpers.js');

const results = [];
function check(name, fn) {
  for (const engine of engines) engine.stop();
  rafQueue.length = 0;
  const warnings = [];
  const errors = [];
  console.warn = (message) => warnings.push(String(message));
  console.error = (message) => errors.push(String(message));
  try {
    fn({ warnings, errors });
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n        ${error.message.split('\n').join('\n        ')}`);
  } finally {
    console.warn = originalConsoleWarn;
    console.error = originalConsoleError;
  }
}

let tokenCounter = 0;

/**
 * Tags an engine so the frames it queues belong to it, and registers it for the next check's
 * cleanup. Every engine must pass through here, including ones a module creates internally.
 */
function own(engine) {
  const token = { token: ++tokenCounter };
  engine._ownerToken = token;
  const inner = engine._frame;
  engine._frame = (timestamp) => {
    currentOwner = token;
    try {
      return inner(timestamp);
    } finally {
      currentOwner = null;
    }
  };
  engines.push(engine);
  // start() schedules from outside the wrapper, so keep this engine as the active owner until the
  // next engine is created; the wrapper re-asserts it on every subsequent frame.
  currentOwner = token;
  return engine;
}

function makeEngine(options = {}) {
  const canvas = options.canvas ?? makeCanvas();
  return own(new GameEngine(canvas, { logicalWidth: 1280, logicalHeight: 720, ...options, canvas }));
}

/** Drives exactly `frames` rAF callbacks belonging to `engine`. */
function drive(engine, frames, stepMs = 1000 / 60) {
  for (let driven = 0; driven < frames; driven++) {
    const index = rafQueue.findIndex((entry) => entry.owner === engine._ownerToken);
    if (index === -1) throw new Error(`engine queued no further frames after ${driven} of ${frames}`);
    const [entry] = rafQueue.splice(index, 1);
    // +1ns per frame. `now` is a synthetic clock that only ever grows, and at the ~64000ms this
    // suite reaches, a plain `+= 1000/60` can land a delta ~2.4e-12ms under one fixed step —
    // enough for the engine's `accumulator >= fixedTimestepMs` test to miss by a hair and tick
    // zero times (the mine check drives exactly two frames after a fresh `start()`, whose first
    // frame is always delta-0, so one short delta freezes the whole assertion). The epsilon is
    // ~1000x the worst rounding error at any clock magnitude this suite reaches; the backlog it
    // leaves (~1e-6ms over 100k frames) is far below one step's resolution, and the step's own
    // dt comes from `fixedTimestepMs`, not the delta, so simulated time is unaffected.
    now += stepMs + 1e-9;
    entry.cb(now);
  }
}

// ---------------------------------------------------------------------------
// GameView
// ---------------------------------------------------------------------------

check('GameView picks an integer scale and folds dpr into k', () => {
  const view = new GameView({ logicalWidth: 1280, logicalHeight: 720 });
  view.resize(1600, 900, 2);
  assert.equal(view.scale, 1, 'fit of 1600x900 into 1280x720 is 1.25 -> floor to 1');
  assert.equal(view.bufferWidth, 2560);
  assert.equal(view.bufferHeight, 1440);
  assert.equal(view.k, 2, 'k === scale * dpr');
  view.resize(3200, 1800, 1);
  assert.equal(view.scale, 2);
  assert.equal(view.bufferWidth, 2560);
  assert.deepEqual(view.toLogical(512, 256), { x: 256, y: 128 });
  assert.equal(view.flipY(10), 710);
});

check('setZoom marks the view dirty, resize clears the flag', () => {
  const view = new GameView();
  view.resize(1600, 900, 1);
  const before = view.scale;
  view.setZoom(2);
  assert.equal(view.dirty, true);
  view.resize(3200, 1800, 1);
  assert.equal(view.dirty, false);
  assert.ok(view.scale > before, `scale grew (${before} -> ${view.scale})`);
});

check('uiScale < 0 follows zoom like Game1.desiredUIScale', () => {
  const view = new GameView({ uiScale: -1, zoom: 3 });
  assert.equal(view.uiScale, 3);
  view.setUiScale(2);
  assert.equal(view.uiScale, 2);
  view.setUiScale(-1);
  assert.equal(view.uiScale, view.zoom);
});

// ---------------------------------------------------------------------------
// GameEngine: setup
// ---------------------------------------------------------------------------

check('engine sizes the backing store from its parent and dpr', () => {
  const engine = makeEngine();
  assert.equal(engine.canvas.width, 2560);
  assert.equal(engine.canvas.height, 1440);
  assert.equal(engine.canvas.style.width, '1280px');
  assert.equal(engine.canvas.style.height, '720px');
  assert.equal(engine.view.k, 2);
});

check('clear() covers the whole canvas, not the logical area', () => {
  const engine = makeEngine();
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  const first = engine.ctx.calls.clearRect[0];
  assert.deepEqual(first, [0, 0, 2560, 1440]);
  assert.ok(engine.ctx.calls.fillRect.length >= 1, 'background fill performed');
});

check('buffer clear uses Color.Transparent (no fill)', () => {
  const engine = makeEngine();
  engine.addDrawLayer({ id: 'ground', target: 'world', draw: () => {} });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  const surface = engine._bufferSurfaces.get('world');
  assert.ok(surface, 'world buffer allocated');
  assert.deepEqual(surface.ctx.calls.clearRect[0], [0, 0, 1280, 720], 'buffer cleared at logical size');
  assert.equal(surface.ctx.calls.fillRect.length, 0, 'buffers stay transparent');
});

// ---------------------------------------------------------------------------
// GameEngine: the loop
// ---------------------------------------------------------------------------

check('fixed timestep yields ~60 ticks per simulated second', () => {
  const engine = makeEngine({ fixedTimestepMs: 1000 / 60 });
  engine.ticks = 0;
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 60);
  // Frame 1 has no predecessor, so it contributes no time; the rest fill the accumulator.
  assert.ok(engine.ticks >= 58 && engine.ticks <= 60, `ticks=${engine.ticks}`);
  assert.ok(engine.interpolationAlpha >= 0 && engine.interpolationAlpha < 1, 'residual stays sub-step');
});

check('variable timestep yields one tick per frame', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  let updates = 0;
  engine.addSystem({ id: 's', update: () => updates++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 30, 33);
  assert.equal(updates, 30);
  assert.ok(Math.abs(engine.deltaTime - 0.033) < 1e-6, `deltaTime=${engine.deltaTime}`);
});

check('systems update and draw layers render, both by order', () => {
  const engine = makeEngine();
  const log = [];
  engine.addSystem({ id: 'b', update: () => log.push('U:b') }, 2);
  engine.addSystem({ id: 'a', update: () => log.push('U:a') }, 1);
  engine.addDrawLayer({ id: 'terrain', order: 1, target: 'world', draw: () => log.push('D:terrain') });
  engine.addDrawLayer({ id: 'hud', order: 2, target: 'ui', draw: () => log.push('D:hud') });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  assert.deepEqual(log, ['U:a', 'U:b', 'D:terrain', 'D:hud']);
  assert.equal(engine.ctx.calls.drawImage.length, 2, 'both buffers composited onto the canvas');
});

check('light buffer composites with multiply', () => {
  const engine = makeEngine();
  engine.addBuffer('light');
  engine.addDrawLayer({ id: 'lamps', target: 'light', draw: () => {} });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  assert.equal(engine.buffers.get('light').composite, 'multiply');
  const ops = engine.ctx.calls;
  assert.equal(ops.drawImage.length, 3);
});

check('setRenderTarget returns a per-buffer context with a logical transform', () => {
  const engine = makeEngine();
  const uiCtx = engine.setRenderTarget('ui');
  assert.notEqual(uiCtx, engine.ctx, 'ui buffer has its own context');
  assert.deepEqual(uiCtx.calls.setTransform.at(-1), [1, 0, 0, 1, 0, 0], 'buffer k = 1 at logical size');
  const screenCtx = engine.setRenderTarget('screen');
  assert.equal(screenCtx, engine.ctx);
  assert.deepEqual(screenCtx.calls.setTransform.at(-1), [2, 0, 0, 2, 0, 0], 'screen k = 2 at dpr 2');
});

check('shouldDrawOnBuffer follows which buffers layers actually write to', () => {
  const engine = makeEngine({ bufferLayers: [] });
  assert.equal(engine.shouldDrawOnBuffer(), false, 'nothing registered yet');
  engine.addDrawLayer({ id: 'bg', target: 'screen', draw: () => {} });
  assert.equal(engine.shouldDrawOnBuffer(), false, 'layers that draw direct need no compositing');
  engine.addDrawLayer({ id: 'hud', target: 'ui', draw: () => {} });
  assert.equal(engine.shouldDrawOnBuffer(), true, 'a layer writing into a buffer must be blitted back');
  engine.removeDrawLayer('hud');
  assert.equal(engine.shouldDrawOnBuffer(), false, 'unused buffers cost nothing');
});

check('zoom enlarges the backing store instead of forcing a buffer pass', () => {
  const canvas = makeCanvas({ parentWidth: 3200, parentHeight: 1800 });
  const engine = makeEngine({ canvas });
  engine.view.setZoom(2);
  engine.resize();
  assert.equal(engine.view.scale, 2);
  assert.equal(engine.view.cssWidth, 2560, 'logical 1280 x scale 2');
  assert.equal(engine.canvas.width, 5120, '...then x dpr 2 for the backing store');
  assert.equal(engine.view.k, engine.view.scale * engine.view.dpr, 'the transform carries the upscale');
  assert.equal(engine.shouldDrawOnBuffer(), false, 'upscaling needs no render target in this engine');
});

check('zoom never exceeds what the container can hold', () => {
  const engine = makeEngine(); // parent 1600x900 -> fit is 1.25
  engine.view.setZoom(4);
  engine.resize();
  assert.equal(engine.view.scale, 1, 'clamped to the largest integer that fits');
  assert.ok(engine.view.cssWidth <= 1600, 'canvas cannot overflow its parent');
  assert.ok(engine.view.cssHeight <= 900);
});

check('a container smaller than the logical view downscales instead of clipping the world', () => {
  const canvas = makeCanvas({ parentWidth: 640, parentHeight: 360 });
  const engine = makeEngine({ canvas });
  engine.resize();
  assert.equal(engine.view.scale, 0.5, 'no integer scale fits, so the fit is used as-is');
  assert.ok(engine.view.cssWidth <= 640, 'a fractional scale must still not overflow the parent');
  assert.ok(engine.view.cssHeight <= 360);
  assert.equal(engine.canvas.width, 1280, 'the backing store tracks the fractional css size');

  engine.view.setZoom(1); // asking for 1:1 in a container that cannot hold it
  engine.resize();
  assert.equal(engine.view.scale, 0.5, 'a manual zoom-in is clamped back to what fits');

  const point = engine.view.toLogicalFromCss(320, 180, { left: 0, top: 0, width: 640, height: 360 });
  assert.ok(Math.abs(point.x - 640) < 0.001 && Math.abs(point.y - 360) < 0.001, `got ${JSON.stringify(point)}`);
});

check('fill mode pins the canvas to the container and moves the visible world instead', () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 1000 }); // 8:5, deliberately not 16:9
  const engine = makeEngine({ canvas, letterbox: false, integerZoom: false });
  const view = engine.view;
  engine.resize();

  assert.equal(view.fitScale, 1.25, 'the width is the binding axis, not 1000/720');
  assert.equal(view.scale, 1.25, 'auto-fit still resolves to the fit');
  assert.deepEqual({ w: view.cssWidth, h: view.cssHeight }, { w: 1600, h: 1000 }, 'the canvas covers its parent');
  assert.deepEqual(
    { w: view.logicalWidth, h: view.logicalHeight },
    { w: 1280, h: 800 },
    'the spare window height becomes extra world rather than a black bar',
  );

  view.setZoom(2.5); // zoom in: same canvas, less of the world
  engine.resize();
  assert.deepEqual({ w: view.cssWidth, h: view.cssHeight }, { w: 1600, h: 1000 }, 'zooming in must not resize the canvas');
  assert.deepEqual({ w: view.logicalWidth, h: view.logicalHeight }, { w: 640, h: 400 }, 'art pixels got bigger, so fewer fit');

  view.setZoom(0.5); // zoom out: the far-out view, and no fit clamp in fill mode
  engine.resize();
  assert.deepEqual({ w: view.cssWidth, h: view.cssHeight }, { w: 1600, h: 1000 }, 'the stage is still covered');
  assert.deepEqual(
    { w: view.logicalWidth, h: view.logicalHeight },
    { w: 3200, h: 2000 },
    'a fill-mode zoom is not clamped back to the container',
  );

  // Pointer mapping has to track the new area: the CSS midpoint of the canvas is the logical midpoint.
  const middle = view.toLogicalFromCss(800, 500, { left: 0, top: 0, width: 1600, height: 1000 });
  assert.ok(
    Math.abs(middle.x - view.logicalWidth / 2) < 0.001 && Math.abs(middle.y - view.logicalHeight / 2) < 0.001,
    `the canvas centre no longer maps to the world centre: ${JSON.stringify(middle)}`,
  );
});

check('letterboxing stays the default, so fill mode cannot change the engine silently', () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 1000 });
  const engine = makeEngine({ canvas, integerZoom: false });
  engine.resize();
  assert.equal(engine.view.fitScale, 1.25);
  assert.equal(engine.view.cssHeight, 900, 'the spare 100 px is a letterbox bar by design');
  assert.equal(engine.view.logicalHeight, 720, 'a letterboxed logical area is the authored resolution, always');
});

check('fill mode reports a container resize and resizes the buffers with the view', () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 1000 });
  const engine = makeEngine({ canvas, letterbox: false, integerZoom: false });
  engine.view.setZoom(1.5); // an absolute zoom, so the fit cannot move underneath the assertions
  engine.resize();
  assert.deepEqual({ w: engine.view.logicalWidth, h: engine.view.logicalHeight }, { w: 1067, h: 667 });

  // Declared buffers default to `resolution: 'logical'`, and the composite blits them onto the canvas,
  // so they have to follow the visible area — a stale surface would crop the farm after a resize.
  const surface = engine._ensureBuffer('ui');
  assert.equal(surface.canvas.width, 1067, 'a buffer is created at the current logical width');

  canvas.parentElement.getBoundingClientRect = () => ({ width: 1200, height: 800, left: 0, top: 0 });
  assert.equal(engine.resize(), true, 'a window resize changes the visible world, so systems must hear about it');
  assert.deepEqual({ w: engine.view.logicalWidth, h: engine.view.logicalHeight }, { w: 800, h: 533 });
  assert.deepEqual({ w: engine.view.cssWidth, h: engine.view.cssHeight }, { w: 1200, h: 800 });
  assert.equal(surface.canvas.width, 800, 'the existing buffer was not resized to the new view');
});

check("resolution: 'native' keeps a buffer at the canvas's pixels while the world zooms away", () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 1000 }); // dpr is stubbed at 2
  const engine = makeEngine({
    canvas,
    letterbox: false,
    integerZoom: false,
    bufferLayers: [{ id: 'world' }, { id: 'ui', resolution: 'native' }],
  });
  assert.equal(engine.buffers.get('world').resolution, 'logical', "'logical' is the default");
  assert.equal(engine.buffers.get('ui').resolution, 'native');
  assert.throws(
    () => engine.addBuffer({ id: 'menu', resolution: 'physical' }),
    /'logical' or 'native'/,
    'a typo in a resolution would silently size the surface wrong',
  );

  engine.view.setZoom(5); // absolute: the world shrinks to a fifth of the window, the canvas does not
  engine.resize();
  const view = engine.view;
  assert.deepEqual({ w: view.logicalWidth, h: view.logicalHeight }, { w: 320, h: 200 });
  assert.deepEqual({ w: view.cssWidth, h: view.cssHeight }, { w: 1600, h: 1000 });
  assert.deepEqual({ w: view.bufferWidth, h: view.bufferHeight }, { w: 3200, h: 2000 });

  const world = engine._ensureBuffer('world');
  const ui = engine._ensureBuffer('ui');
  assert.deepEqual(
    { w: world.canvas.width, h: world.canvas.height },
    { w: 320, h: 200 },
    'a logical surface is the visible world area, so the farm is magnified 10x on the way out',
  );
  assert.deepEqual(
    { w: ui.canvas.width, h: ui.canvas.height },
    { w: 3200, h: 2000 },
    'a native surface must not follow the zoom, or the HUD is rasterised into a thumbnail',
  );

  // The transforms are the actual fix: one world pixel per surface pixel on `world` (the composite does
  // the 10x magnification), and `dpr` on `ui`, so a 13 px label is 13 CSS px tall at any zoom and is
  // blitted to the canvas 1:1 instead of upscaled by k.
  engine.setRenderTarget('world');
  assert.deepEqual(world.ctx.calls.setTransform.at(-1), [1, 0, 0, 1, 0, 0]);
  engine.setRenderTarget('ui');
  assert.deepEqual(ui.ctx.calls.setTransform.at(-1), [2, 0, 0, 2, 0, 0], 'native drawing units are CSS px');
  assert.equal(view.k, 10, 'the world transform the composite replaces, for comparison');

  // `pushUIMode()` layers `uiScale` on top of the surface's own multiplier rather than the logical one,
  // which is the scaled-menu space of `Game1` — now sharp, because the surface is native. (`ui` is still
  // the active target from the assertion above, so the push lands on it either way.)
  engine.pushUIMode();
  const pushed = ui.ctx.calls.setTransform.at(-1);
  assert.deepEqual(pushed, [2 * view.uiScale, 0, 0, 2 * view.uiScale, 0, 0]);
  engine.popUIMode();
});

check('a window resize keeps every buffer at its own resolution', () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 1000 });
  const engine = makeEngine({
    canvas,
    letterbox: false,
    integerZoom: false,
    bufferLayers: [{ id: 'world' }, { id: 'light' }, { id: 'ui', resolution: 'native' }],
  });
  engine.view.setZoom(2);
  engine.resize();
  const surfaces = ['world', 'light', 'ui'].map((id) => engine._ensureBuffer(id));
  canvas.parentElement.getBoundingClientRect = () => ({ width: 1000, height: 600, left: 0, top: 0 });
  engine.resize();
  assert.deepEqual({ w: engine.view.logicalWidth, h: engine.view.logicalHeight }, { w: 500, h: 300 });
  assert.deepEqual({ w: engine.view.bufferWidth, h: engine.view.bufferHeight }, { w: 2000, h: 1200 });
  assert.deepEqual(
    surfaces.map((surface) => `${surface.canvas.width}x${surface.canvas.height}`),
    ['500x300', '500x300', '2000x1200'],
    'the light buffer follows the world and the ui buffer follows the canvas',
  );
});

// ---------------------------------------------------------------------------
// Timing edge cases
// ---------------------------------------------------------------------------

check('a tab-switch delta is clamped', () => {
  const engine = makeEngine({ fixedTimestepMs: 0, maxDeltaTimeMs: 250 });
  let steps = 0;
  engine.addSystem({ id: 's', update: () => steps++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1, 16);
  drive(engine, 1, 60_000);
  assert.equal(steps, 2, 'one step per frame regardless of the gap');
  assert.ok(engine.deltaTime <= 0.2501, `deltaTime clamped, was ${engine.deltaTime}`);
  assert.ok(engine.rawDeltaMs > 59_000, 'raw delta still exposed for stats');
});

check('fixed step caps catch-up and reports dropped steps', () => {
  const engine = makeEngine({ fixedTimestepMs: 16.6667, maxSteps: 2 });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2, 16.7);
  const before = engine.ticks;
  drive(engine, 1, 250);
  assert.ok(engine.droppedSteps > 0, `droppedSteps=${engine.droppedSteps}`);
  assert.ok(engine.ticks - before <= 2, `ticks advanced by ${engine.ticks - before}`);
});

check('paused keeps rendering but stops ticks and drains the accumulator', () => {
  const engine = makeEngine({ fixedTimestepMs: 1000 / 60 });
  let draws = 0;
  engine.addDrawLayer({ id: 'x', draw: () => draws++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 10);
  const ticksBefore = engine.ticks;
  assert.ok(engine.pause('menu'));
  drive(engine, 10);
  assert.equal(engine.ticks, ticksBefore, 'no ticks while paused');
  assert.equal(draws, 20, 'still drawing every frame');
  assert.ok(engine.resume('menu'));
  drive(engine, 5);
  assert.ok(engine.ticks > ticksBefore, 'ticks resume without a catch-up burst');
  assert.ok(engine.ticks - ticksBefore <= 5, `burst of ${engine.ticks - ticksBefore}`);
});

check('pause reasons stack like nested menus', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  engine.start(GameEngine.GameMode.Playing);
  engine.pause('menu');
  engine.pause('dialogue');
  engine.resume('dialogue');
  assert.equal(engine.paused, true, 'still paused by the menu');
  engine.resume('menu');
  assert.equal(engine.paused, false);
});

check('out-of-focus clamps simulation when pauseWhenOutOfFocus is set', () => {
  const engine = makeEngine({ fixedTimestepMs: 0, pauseWhenOutOfFocus: true });
  let updates = 0;
  engine.addSystem({ id: 's', update: () => updates++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 3, 16);
  const visible = updates;
  win.dispatchEvent(new Event('blur'));
  drive(engine, 3, 16);
  assert.equal(updates, visible, 'no gameplay while the window is blurred');
  win.dispatchEvent(new Event('focus'));
  drive(engine, 3, 16);
  assert.equal(updates, visible + 3, 'gameplay resumes on focus');
});

check('schedule freezes controls then fires, like pauseThenDoFunctionTimer', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  let fired = false;
  let duringDelay = 0;
  engine.addSystem({ id: 'player', update: () => { duringDelay++; } });
  engine.start(GameEngine.GameMode.Playing);
  engine.schedule(100, () => { fired = true; }, { name: 'fade' });
  assert.equal(engine.freezeControls, true, 'freezeControls while counting');
  drive(engine, 2, 40);
  assert.equal(duringDelay, 0, 'gameplay systems skipped while frozen');
  // Frame 1 carries no delta (no predecessor), so 100ms elapses on frame 4, not frame 3.
  drive(engine, 2, 40);
  assert.equal(fired, true, 'callback ran');
  assert.equal(engine.freezeControls, false, 'controls released');
  assert.equal(duringDelay, 1, 'gameplay systems run again on the releasing frame');
  drive(engine, 1, 40);
  assert.equal(duringDelay, 2, 'and keep running afterwards');
});

check('scheduled timers do not count down while paused', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  let fired = false;
  engine.start(GameEngine.GameMode.Playing);
  engine.schedule(80, () => { fired = true; });
  engine.pause('menu');
  drive(engine, 4, 40);
  assert.equal(fired, false, 'held while paused');
  engine.resume('menu');
  drive(engine, 4, 40);
  assert.equal(fired, true);
});

check('nextTick defers to the start of the following tick', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  const order = [];
  let armed = false;
  engine.addSystem({
    id: 's',
    update: () => {
      order.push('update');
      if (!armed) {
        armed = true;
        engine.nextTick(() => order.push('hook'));
      }
    },
  });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2, 16);
  assert.deepEqual(order, ['update', 'hook', 'update']);
});

// ---------------------------------------------------------------------------
// Fault tolerance
// ---------------------------------------------------------------------------

check('a throwing system is isolated and reported every tick', ({ errors }) => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  const reported = [];
  engine.on('error', (payload) => reported.push(payload.where));
  let goodRuns = 0;
  engine.addSystem({ id: 'Bomb', update: () => { throw new Error('boom'); } });
  engine.addSystem({ id: 'Good', update: () => { goodRuns++; } }, 1);
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 3, 16);
  assert.equal(goodRuns, 3, 'sibling system keeps running');
  assert.equal(reported.length, 3, 'error event fired each tick');
  assert.equal(engine.running, true, 'loop survives');
});

check('a throwing draw layer still composites and keeps the next frame alive', () => {
  const engine = makeEngine();
  let secondRan = 0;
  engine.addDrawLayer({ id: 'bad', order: 1, draw: () => { throw new Error('bad layer'); } });
  engine.addDrawLayer({ id: 'good', order: 2, draw: () => secondRan++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2);
  assert.equal(secondRan, 2, 'layer after the throwing one still drew');
  assert.equal(engine.uiModeCount, 0, 'batch depth reset next frame');
  assert.equal(engine.running, true);
});

check('stopOnError switches to the error screen and halts', () => {
  const engine = makeEngine({ fixedTimestepMs: 0, stopOnError: true });
  engine.addSystem({ id: 'Bomb', update: () => { throw new Error('fatal'); } });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1, 16);
  assert.equal(engine.running, false, 'loop halted');
  assert.equal(engine.gameMode, GameEngine.GameMode.Error);
  assert.match(engine.errorMessage, /fatal/);
});

check('the game phases are the source bytes, not this engine numbering them', () => {
  // Game1.cs L298-306 declares these as `public const byte`, and L2021 adds `errorLogMode`. The values are
  // part of the API a future `ExitToTitle` port will assume, so they are pinned to the numbers.
  assert.deepEqual(
    { ...GameEngine.GameMode },
    { Logo: 4, Title: 0, Loading: 1, NewGame: 2, Playing: 3, Error: 11 },
    'GameMode no longer matches Game1.titleScreenGameMode / loadScreenGameMode / newGameMode / playingGameMode',
  );
  // `_gameMode` (L952) is an uninitialized byte, so a fresh `Game1` is in mode 0 before anything calls
  // `setGameMode` — which is the same thing `ExitToTitle` does at L2132. The port's constructor agrees.
  assert.equal(new GameEngine(makeCanvas()).gameMode, GameEngine.GameMode.Title);
});

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

function makeInput(options = {}) {
  const canvas = options.canvas ?? makeCanvas();
  return new InputManager({ canvas, target: win, ...options });
}

check('input tracks held keys and single-tick edges', () => {
  const input = makeInput();
  input.updateStates(1);
  assert.equal(input.isKeyDown('KeyW'), false);
  keys.down('KeyW');
  input.updateStates(2);
  assert.equal(input.isKeyDown('KeyW'), true, 'held after press');
  assert.equal(input.wasKeyPressed('KeyW'), true, 'rising edge');
  input.updateStates(3);
  assert.equal(input.wasKeyPressed('KeyW'), false, 'edge cleared after one tick');
  assert.equal(input.isKeyDown('KeyW'), true, 'still held');
  keys.up('KeyW');
  input.updateStates(4);
  assert.equal(input.isKeyDown('KeyW'), false, 'released');
  assert.equal(input.wasKeyReleased('KeyW'), true);
  input.detach();
});

check('a sub-frame tap is not swallowed and leaves nothing held', () => {
  const input = makeInput();
  input.updateStates(1);
  keys.down('Space');
  keys.up('Space');
  input.updateStates(2);
  // Queues drain in arrival order, so a tap yields BOTH edges on the same tick: systems see a
  // press to act on and a release so a "hold to charge" behaviour does not stick.
  assert.equal(input.wasKeyPressed('Space'), true, 'press edge preserved');
  assert.equal(input.wasKeyReleased('Space'), true, 'release edge on the same tick');
  assert.equal(input.isKeyDown('Space'), false, 'not stuck held');
  input.updateStates(3);
  assert.equal(input.wasKeyPressed('Space'), false, 'edges do not repeat');
  input.detach();
});

check('action names resolve through codeToAction', () => {
  const input = makeInput();
  input.updateStates(1);
  keys.down('Space');
  input.updateStates(2);
  assert.equal(input.wasKeyPressed('UseTool'), true);
  keys.down('Escape');
  input.updateStates(3);
  assert.equal(input.isKeyDown('Menus'), true);
  assert.equal(input.isKeyDown('W'), false);
  input.detach();
});

check('rebinding swaps which physical key drives an action', () => {
  const input = makeInput();
  input.rebind('UseTool', ['KeyE']);
  input.updateStates(1);
  keys.down('Space');
  input.updateStates(2);
  assert.equal(input.isKeyDown('UseTool'), false, 'old binding no longer drives the action');
  keys.up('Space');
  keys.down('KeyE');
  input.updateStates(3);
  assert.equal(input.isKeyDown('UseTool'), true);
  input.detach();
});

check('held keys are released on blur and stay released on refocus', () => {
  const input = makeInput();
  input.updateStates(1);
  keys.down('KeyA');
  input.updateStates(2);
  assert.equal(input.isKeyDown('KeyA'), true);
  input.clearAllStates('blur');
  input.updateStates(3);
  assert.equal(input.isKeyDown('KeyA'), false, 'released on blur');
  assert.equal(input.isKeyUp('KeyA'), true, 'no ghost hold after refocus');
  keys.up('KeyA');
  keys.down('KeyA');
  input.updateStates(4);
  assert.equal(input.isKeyDown('KeyA'), true, 'usable again after a physical release');
  input.detach();
});

check('a key held across a focus loss latches until physically released', () => {
  const input = makeInput();
  input.updateStates(1);
  keys.down('ShiftLeft');
  input.updateStates(2);
  input.ignoreCurrentlyHeldKeys();
  input.updateStates(3);
  assert.equal(input.isKeyDown('ShiftLeft'), false, 'ignored while latched');
  keys.up('ShiftLeft');
  input.updateStates(4);
  assert.equal(input.wasKeyReleased('ShiftLeft'), false, 'the stale release is not reported');
  keys.down('ShiftLeft');
  input.updateStates(5);
  assert.equal(input.isKeyDown('ShiftLeft'), true, 'usable again');
  input.detach();
});

check('mouse buttons follow the same edge model', () => {
  const canvas = makeCanvas();
  const input = makeInput({ canvas });
  canvas.dispatch('pointerdown', { clientX: 100, clientY: 200, button: 0, pointerType: 'mouse' });
  input.updateStates(1);
  assert.equal(input.mouse.left, true, 'held');
  assert.equal(input.mouseLeftPressed, true, 'rising edge');
  input.updateStates(2);
  assert.equal(input.mouseLeftPressed, false, 'edge cleared after one tick');
  assert.equal(input.isKeyDown('UseTool'), true, 'UseTool resolves to Space OR LeftMouse');
  win.dispatchEvent(
    Object.assign(new Event('pointerup'), { clientX: 100, clientY: 200, button: 0, pointerType: 'mouse' }),
  );
  input.updateStates(3);
  assert.equal(input.mouse.left, false, 'released even when the pointer left the canvas');
  assert.equal(input.mouseLeftReleased, true, 'falling edge');
  input.detach();
});

check('wheel delta is accumulated then reset, exactly once per tick', () => {
  const canvas = makeCanvas();
  const input = makeInput({ canvas });
  canvas.dispatch('wheel', { deltaY: 120, preventDefault() {} });
  canvas.dispatch('wheel', { deltaY: 30, preventDefault() {} });
  input.updateStates(1);
  assert.equal(input.mouse.wheelDelta, 150);
  input.updateStates(2);
  assert.equal(input.mouse.wheelDelta, 0, 'consumed');
  assert.equal(input.isKeyDown('Scroll'), false);
  assert.equal(input.wasKeyPressed('Scroll'), false);
  input.detach();
});

check('pointer position converts to logical game pixels', () => {
  const engine = makeEngine();
  const canvas = engine.canvas;
  canvas._rect = { left: 0, top: 0, width: 1600, height: 900 };
  engine.input.invalidateCanvasRect();
  canvas.dispatch('pointermove', { clientX: 800, clientY: 450, pointerType: 'mouse', button: 0 });
  engine.input.updateStates(1);
  // The CSS midpoint of a 1600x900 canvas backed by 2560x1440 must land on the logical midpoint of
  // 1280x720: DPR and integer scale both have to cancel out.
  assert.ok(Math.abs(engine.input.mouse.x - 640) < 1, `x=${engine.input.mouse.x}`);
  assert.ok(Math.abs(engine.input.mouse.y - 360) < 1, `y=${engine.input.mouse.y}`);
  assert.deepEqual(engine.view.toLogicalFromCss(800, 450, canvas._rect), { x: 640, y: 360 });
});

check('a text field can own a key without leaving it stuck held', () => {
  const input = makeInput();
  const unsub = input.addKeyListener((event) => event.code === 'KeyR');
  input.updateStates(1);
  const event = new Event('keydown');
  event.code = 'KeyR';
  const inputElement = { tagName: 'INPUT', isContentEditable: false };
  Object.defineProperty(event, 'target', { value: inputElement });
  win.dispatchEvent(event);
  input.updateStates(2);
  assert.equal(input.isKeyDown('KeyR'), false, 'polling state untouched');
  assert.equal(input.wasKeyPressed('KeyR'), false, 'no gameplay edge from typing');
  unsub();
  input.detach();
});

// ---------------------------------------------------------------------------
// UI modes / lifecycle
// ---------------------------------------------------------------------------

check('pushUIMode routes draws to the ui buffer and restores afterwards', () => {
  const engine = makeEngine();
  // A layer that really writes into a buffer is what turns the buffer pass on.
  engine.addDrawLayer({ id: 'world', order: 0, target: 'world', draw: () => {} });
  const seen = {};
  engine.addDrawLayer({
    id: 'probe',
    order: 1,
    draw: (worldCtx, eng) => {
      eng.pushUIMode();
      const uiCtx = eng._activeCtx(); // pushUIMode returns the depth, like Game1.PushUIMode
      seen.onUi = eng.activeTarget === 'ui' && uiCtx !== worldCtx;
      seen.uiTransform = uiCtx.calls.setTransform.at(-1);
      seen.depth = eng.uiModeCount;
      seen.followsStack = eng._activeCtx() === uiCtx;
      eng.popUIMode();
      seen.restored = eng.activeTarget !== 'ui' && eng._activeCtx() === worldCtx;
      seen.depthAfter = eng.uiModeCount;
    },
  });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  assert.equal(seen.onUi, true);
  assert.deepEqual(seen.uiTransform, [1, 0, 0, 1, 0, 0], 'uiScale 1 -> identity on a logical buffer');
  assert.equal(seen.depth, 1);
  assert.equal(seen.followsStack, true, 'an unqualified beginBatch() follows the active target');
  assert.equal(seen.restored, true, 'popUIMode restores the pre-push render target');
  assert.equal(seen.depthAfter, 0);
  assert.equal(engine.uiModeCount, 0);
});

check('pushUIMode degrades to scaling the live target when no buffer pass is running', () => {
  const engine = makeEngine({ bufferLayers: [] });
  engine.view.setUiScale(2);
  engine.resize();
  const seen = {};
  engine.addDrawLayer({
    id: 'hud',
    draw: (ctx, eng) => {
      eng.pushUIMode();
      seen.target = eng.activeTarget;
      seen.transform = ctx.calls.setTransform.at(-1);
      eng.popUIMode();
      seen.restored = ctx.calls.setTransform.at(-1);
    },
  });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  assert.equal(seen.target, 'screen', 'no ui surface exists to switch to');
  assert.deepEqual(seen.transform, [4, 0, 0, 4, 0, 0], 'k(2) x uiScale(2) so menus still scale');
  assert.deepEqual(seen.restored, [2, 0, 0, 2, 0, 0], 'pop restores the unscaled transform');
});

check('mismatched push/pop is force-corrected and warned', ({ warnings }) => {
  const engine = makeEngine();
  engine.addDrawLayer({ id: 'leaky', draw: (ctx, eng) => eng.pushUIMode() });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2);
  assert.equal(engine.uiModeCount, 0, 'depth forced back to zero each frame');
  assert.equal(warnings.filter((w) => /mismatched UI mode/i.test(w)).length, 2, 'warned once per frame');
});

check('removeSystem and removeDrawLayer take references or ids', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  const system = { id: 's', update: () => {} };
  engine.addSystem(system);
  engine.addDrawLayer({ id: 'l', draw: () => {} });
  assert.equal(engine.removeSystem('s'), true);
  assert.equal(engine.removeSystem('s'), false);
  assert.equal(engine.removeDrawLayer('l'), true);
  assert.equal(engine.systems.length, 0);
  assert.equal(engine.drawLayers.length, 0);
});

check('destroy stops the loop, detaches input and clears registrations', () => {
  const engine = makeEngine();
  const canvas = engine.canvas;
  engine.addSystem({ id: 's', update: () => {} });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  engine.destroy();
  const pendingCanvasListeners = [...canvas._listeners.values()].reduce((sum, set) => sum + set.size, 0);
  assert.equal(engine.running, false);
  assert.equal(engine.systems.length, 0);
  assert.equal(pendingCanvasListeners, 0, 'canvas listeners removed');
  assert.equal(rafQueue.filter((entry) => entry.owner === engine._ownerToken).length, 0, 'no frames pending');
});

// ---------------------------------------------------------------------------
// Profiling, diagnostics, API contracts
// ---------------------------------------------------------------------------

check('profileSystems times systems and layers for systemTimings / slowestSystems', () => {
  const engine = makeEngine({ fixedTimestepMs: 0, profileSystems: true });
  engine.addSystem({ id: 'slow', update: () => { for (let i = 0; i < 2000; i++) Math.sqrt(i); } });
  engine.addDrawLayer({ id: 'hud', draw: () => {} });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 3, 16);

  // Timings are published on the real `performance.now()` clock, so flush the window by hand
  // instead of sleeping 250 ms.
  engine._sampleSystemTimings(engine._timingsWindowStartMs + 1000);

  const slow = engine.systemTimings.get('slow');
  const hud = engine.systemTimings.get('hud');
  assert.ok(slow, 'system sampled');
  assert.ok(hud, 'draw layer sampled');
  assert.equal(slow.kind, 'system');
  assert.equal(hud.kind, 'layer');
  assert.equal(slow.calls, 3, `system calls=${slow.calls}`);
  assert.equal(hud.calls, 3, `layer calls=${hud.calls}`);
  assert.ok(slow.msPerSecond > 0, 'normalised to ms per second');

  const ranked = engine.slowestSystems;
  assert.equal(ranked.length, 2);
  assert.ok(ranked[0].msPerSecond >= ranked[1].msPerSecond, 'sorted worst-first');

  const timing = engine.frameTiming;
  for (const key of ['totalMs', 'updateMs', 'drawMs']) {
    assert.equal(typeof timing[key], 'number', `${key} present`);
    assert.ok(timing[key] >= 0 && Number.isFinite(timing[key]), `${key}=${timing[key]}`);
  }
  assert.equal(timing.ticks, engine.ticks);
});

check('profiling is opt-in and costs nothing when off', () => {
  const engine = makeEngine({ fixedTimestepMs: 0 });
  engine.addSystem({ id: 's', update: () => {} });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2, 16);
  assert.equal(engine._profileSystems, false);
  assert.equal(engine.systemTimings.size, 0, 'no timing map built');
});

check('gameMode Error renders the halt screen', () => {
  const engine = makeEngine();
  engine.start(GameEngine.GameMode.Playing);
  engine.gameMode = GameEngine.GameMode.Error;
  engine.errorMessage = 'Tilemap index 42 out of range\nsecond line';
  drive(engine, 1);
  const text = engine.ctx.calls.fillText.map((call) => call[0]);
  assert.ok(text.some((line) => /fatal error/i.test(line)), 'header drawn');
  assert.ok(text.some((line) => /Tilemap index 42/.test(line)), 'message drawn');
  assert.ok(engine.ctx.calls.clearRect.length > 0, 'frame still cleared and composited');
});

check('the FPS overlay is opt-in and reports ticks or PAUSED', () => {
  const quiet = makeEngine();
  quiet.start(GameEngine.GameMode.Playing);
  drive(quiet, 1);
  assert.equal(quiet.ctx.calls.fillText.length, 0, 'nothing drawn by default');

  const loud = makeEngine({ showFps: true });
  loud.start(GameEngine.GameMode.Playing);
  drive(loud, 1);
  const line = loud.ctx.calls.fillText.map((call) => call[0]).find((text) => /fps/.test(text));
  assert.ok(line, `overlay text drawn: ${JSON.stringify(loud.ctx.calls.fillText)}`);
  assert.match(line, /t=\d+/);
  loud.pause('menu');
  drive(loud, 1);
  const pausedLine = loud.ctx.calls.fillText.map((call) => call[0]).at(-1);
  assert.match(pausedLine, /PAUSED/);
});

check('registration APIs validate their arguments', () => {
  const engine = makeEngine();
  assert.throws(() => engine.addSystem({ id: 'no-update' }), TypeError);
  assert.throws(() => engine.addDrawLayer({ id: 'no-draw' }), TypeError);
  assert.throws(() => engine.addBuffer('screen'), TypeError, 'screen is reserved');
  assert.throws(() => engine.addBuffer({ id: '' }), TypeError);
  // A bare function is a legal draw layer, for one-off debug overlays.
  let drew = false;
  engine.addDrawLayer((ctx) => { drew = true; assert.equal(typeof ctx.fillText, 'function'); });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1);
  assert.equal(drew, true);
});

check('setRenderTarget auto-declares unknown buffer names and removeBuffer drops them', () => {
  const engine = makeEngine();
  const ctx = engine.setRenderTarget('sprites');
  assert.ok(engine.buffers.has('sprites'), 'buffer declared on first use');
  assert.equal(engine.buffers.get('sprites').order >= 100, true, 'late buffers composite last');
  ctx.fillRect(0, 0, 8, 8);
  engine.removeBuffer('sprites');
  assert.equal(engine.buffers.has('sprites'), false);
  assert.equal(engine._bufferSurfaces.has('sprites'), false, 'surface released too');
});

check('the per-tick context mirrors engine timing state', () => {
  const engine = makeEngine({ fixedTimestepMs: 1000 / 60 });
  const seen = [];
  engine.addSystem({
    id: 'probe',
    update: (dt, eng) => {
      const c = eng.context;
      assert.equal(c.engine, eng);
      assert.equal(c.view, eng.view);
      assert.equal(c.input, eng.input);
      assert.equal(c.canvas, eng.canvas);
      seen.push([c.deltaTime, c.deltaMs, c.ticks, c.gameModeTicks, c.elapsedTime]);
    },
  });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 3, 16.7);
  // 3 rendered frames, but the first carries no delta, so the accumulator only fills twice.
  assert.equal(seen.length, 2, `steps=${seen.length}`);
  const [dt, dtMs, ticks, gameModeTicks, elapsedTime] = seen[1];
  assert.ok(Math.abs(dt * 1000 - dtMs) < 1e-9, 'deltaTime is deltaMs / 1000');
  assert.ok(Math.abs(dtMs - 1000 / 60) < 1e-6, `fixed dtMs=${dtMs}`);
  assert.equal(ticks, engine.ticks);
  assert.equal(gameModeTicks, engine.gameModeTicks);
  assert.ok(Math.abs(elapsedTime - engine.elapsedTime) < 1e-9, 'elapsedTime advances with ticks');
  assert.ok(elapsedTime > 0.03 && elapsedTime < 0.04, `simulated seconds=${elapsedTime}`);
  assert.equal(engine.view.logicalWidth, 1280);

  engine.pause('menu');
  const frozen = engine.elapsedTime;
  drive(engine, 4, 16.7);
  assert.equal(engine.elapsedTime, frozen, 'paused time is not simulated');
});

check('resume only accepts a reason that was actually paused', () => {
  const engine = makeEngine();
  assert.equal(engine.resume('never-paused'), false);
  engine.pause('menu');
  assert.equal(engine.resume('dialogue'), false, 'wrong reason leaves it paused');
  assert.equal(engine.paused, true);
  assert.equal(engine.resume('menu'), true);
});

check('view.toCss round-trips a logical point through the pointer path', () => {
  const engine = makeEngine();
  const rect = { left: 40, top: 20, width: engine.view.cssWidth, height: engine.view.cssHeight };
  const css = engine.view.toCss(640, 360, rect);
  assert.ok(Math.abs(css.x - (40 + 640)) < 1e-6, `css.x=${css.x}`);
  assert.ok(Math.abs(css.y - (20 + 360)) < 1e-6, `css.y=${css.y}`);
  const back = engine.view.toLogicalFromCss(css.x, css.y, rect);
  assert.ok(Math.abs(back.x - 640) < 1e-6 && Math.abs(back.y - 360) < 1e-6, 'round trip');
  assert.equal(engine.view.contains(1279, 719), true);
  assert.equal(engine.view.contains(1280, 719), false);
  assert.deepEqual(engine.view.logicalRect(), { x: 0, y: 0, width: 1280, height: 720 });
});

// ---------------------------------------------------------------------------
// Integration: the demo game itself
// ---------------------------------------------------------------------------

check('the demo farm boots, renders and plays a whole day headlessly', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };

  try {
    const game = mainModule.startGame({ canvas });
    assert.ok(game && game.world && game.player && game.camera, 'startGame() must hand back the farm handle');
    const engine = game.engine;
    const { world, player, session } = game;
    assert.ok(world.terrainCanvas, 'terrain was never pre-rendered');
    // Worked ground is no longer a tile value, so "the farm is not empty" is now a statement about the
    // entity dictionaries: `terrainFeatures` holds the `HoeDirt`, the crops stand in it, and the
    // Phase 12 scatter plants `Tree`/`Grass` features on the grass tiles around the plot.
    assert.ok(world.terrainFeatures.size > 0, 'the farm has no tilled ground');
    assert.ok(world.objects.size > 0, 'the farm has no props');
    assert.ok(
      [...world.terrainFeatures.values()].every(
        (f) => f instanceof mainModule.HoeDirt || f instanceof mainModule.Tree || f instanceof mainModule.Grass,
      ),
      'a terrain feature is not HoeDirt, Tree or Grass',
    );
    assert.ok(
      [...world.terrainFeatures.values()].some((f) => f instanceof mainModule.Tree),
      'the Phase 12 scatter planted no trees',
    );
    assert.ok(
      [...world.terrainFeatures.values()].some((f) => f instanceof mainModule.Grass),
      'the Phase 12 scatter planted no grass',
    );
    assert.ok(
      [...world.terrainFeatures.values()].some((d) => d.crop != null),
      'the starting plot has nothing planted in it',
    );
    assert.equal(world.isSolid(62, 40), false, 'the spawn tile must stay walkable');

    // The chest beside the spawn is host wiring (the demo's own seed contents), so this is the engine
    // suite's kind of check: it pins that `generate()` places the chest on a real tile with its
    // contents. The spec must say `y`, not `ty` — `Chest` reads `TileLocation` as a Point (Chest.cs
    // L233), and a `ty` key silently lands the chest on tile (64, undefined), where nothing can ever
    // reach it.
    const chest = world.chest;
    assert.ok(chest instanceof mainModule.Chest, 'the farm must place a Chest beside the spawn');
    assert.equal(chest.tx, 64, 'the chest should sit two tiles east of the spawn');
    assert.equal(chest.ty, 40, 'the chest must share the spawn row — the tile spec needs `y`, not `ty`');
    assert.equal(world.getObjectAt(64, 40), chest, 'the chest must live in the objects dictionary at its tile');
    assert.equal(chest.items.count, 1, 'the chest should start with one stack');
    assert.equal(chest.items.items[0].stack, 3, 'that stack should hold 3 parsnips');

    // The farmer is a ported `Farmer` living inside a ported `GameLocation`. That changes who registers
    // with the engine: `Game1.Update` ticks `currentLocation`, which ticks `updateCharacters`, so the
    // engine owns the location and the location owns the farmer — and the farmer is drawn by
    // `GameLocation.draw`, which depth-sorts it against the trees, rather than by its own layer.
    assert.ok(player instanceof mainModule.Farmer, 'the farmer should extend Farmer');
    assert.ok(player instanceof mainModule.Character, 'the farmer should extend Character');
    assert.ok(world instanceof mainModule.GameLocation, 'the farm should extend GameLocation');
    assert.equal(engine.systems.includes(world), true, 'the location is not registered as an Updatable');
    assert.equal(
      engine.systems.includes(player),
      false,
      'the farmer must be driven through the location, not registered directly',
    );
    // Milestone 5/8 boot: the session opens at the unified Overworld's SE Crash Site beside the
    // Fallen Tree (`OVERWORLD_START`, 80,87) — 6:00 AM, where Vance finds the farmer (beat 1) —
    // not the porch. The boot `WARP_LOCATION` moved the farmer into the Overworld's character map
    // and spliced the stale farm membership out, so he belongs to exactly one location. The farm
    // stays registered for the serializer's persistence contract but no longer holds him.
    const overworld = session.locations.get('Overworld');
    assert.ok(overworld, 'the session must register the unified Overworld under key "Overworld"');
    assert.equal(session.activeLocationKey, 'Overworld', 'the game must boot on the Overworld');
    assert.equal(overworld.characters.includes(player), true, 'the boot warp never moved the farmer onto the Overworld');
    assert.equal(world.characters.includes(player), false, 'the farm must drop the farmer on the boot warp');
    assert.equal(
      engine.drawLayers.includes(player),
      false,
      'the farmer must not have its own draw layer any more',
    );
    // `OVERWORLD_START` faces the farmer down (`FACING.DOWN`) toward the Fallen Tree roadblock.
    assert.equal(player.facingDirection, mainModule.FACING.DOWN);
    // Phase 11.0: the sim runs at the source's own 64 px tiles, so the landing numbers are the
    // source's: `centerOnTile(80, 87)` — `OVERWORLD_START` — puts the 48x32 box (Character.cs
    // L1355) centred on the tile: `position` is the tile origin, the bounding box sits at its (8, 16).
    assert.deepEqual(player.position, { x: 5120, y: 5568 }, 'the boot should centre the box on tile 80,87');
    assert.deepEqual(player.getBoundingBox(), { x: 5128, y: 5584, width: 48, height: 32 });
    assert.deepEqual(player.tile, { x: 80, y: 87 });
    assert.deepEqual(player.feetTile(), { tx: 80, ty: 87 });
    assert.equal(player.isMoving(), false, 'a spawned farmer should not be mid-step');

    // Milestone 5: a fresh run boots EMPTY-HANDED — the five starter tools are the porch chest's
    // beat-2 loot, not the farmer's birthright. The farm mechanics below need them, so claim the
    // chest here (the shell's own `claimStarterChest` -> `grantStarterChestGear` path) rather than
    // walk the farmer to the Homestead for it. The HUD's water bar is null-guarded either way.
    player.grantStarterChestGear();

    const engineErrors = [];
    engine.on('error', ({ where, error }) => engineErrors.push(`${where}: ${error && error.message}`));

    // ---- the title card -----------------------------------------------------------------------
    //
    // Not a port — `Game1.NewTitleScreen` is a menu, and menus are out of scope — but it is the host's one
    // screen, and every rule it has is an assertion: the farm renders and does not tick, the card owns the
    // keyboard, and the press that lifts it does not also swing the tool.
    assert.equal(game.state.screen, 'title', 'a fresh game should open on the title card');
    assert.equal(engine.paused, true, 'the title card must hold the engine paused');
    assert.equal(
      engine.gameMode,
      GameEngine.GameMode.Title,
      'the boot phase is titleScreenGameMode until the card lifts (Game1.cs L300)',
    );

    // startGame() started the loop before this check could claim it, so restart under this token.
    engine.stop();
    own(engine);
    engine.start();

    drive(engine, 3);
    assert.equal(engine.ticks, 0, 'the farm ticked behind the title card');
    const card = engine._bufferSurfaces.get('ui').ctx.calls.fillText.map((call) => call[0]);
    assert.ok(card.some((text) => /HARVEST HOLLOW/.test(text)), 'the card never drew its own name');
    assert.ok(card.some((text) => /to begin/.test(text)), 'the card never said how to start');
    // Q-183: the title subtitle is the game's own hook, never a reference to another title or a port.
    assert.ok(
      card.some((text) => /tend the valley by day/.test(String(text)) && /survive it by night/.test(String(text))),
      'the title card must draw its own tagline',
    );
    assert.equal(
      card.some((text) => /stardew|monogame|\bport\b/i.test(String(text))),
      false,
      'player-facing title text must not mention Stardew Valley, MonoGame or a port',
    );
    assert.equal(
      card.includes('PAUSED'),
      false,
      'the pause card showed behind the title card — `paused` is not the same as the player pausing',
    );
    assert.equal(
      card.some((text) => /^Day \d+$/.test(text)),
      false,
      'the day/time HUD painted itself over a title screen',
    );

    keys.down('F3');
    assert.equal(engine.showFps, false, 'a hotkey reached the game through the title card');
    keys.up('F3');

    keys.down('Enter');
    keys.up('Enter');
    assert.equal(game.state.screen, 'playing', 'Enter on the card should start the game');
    assert.equal(engine.paused, false, 'dismissing the card did not resume the farm');
    assert.equal(
      engine.gameMode,
      GameEngine.GameMode.Playing,
      'dismissing the card did not reach playingGameMode (Game1.cs L306)',
    );
    assert.equal(
      engine.input.wasKeyPressed('Enter'),
      false,
      'the dismissal key also reached the polling edge, so the farmer would take it a second time',
    );

    drive(engine, 2);
    assert.ok(engine.ticks > 0, 'the farm stayed frozen after the card lifted');
    assert.equal(player.usingTool, false, 'the key that lifted the card also swung the tool');

    // The same dismissal by mouse. A key is consumed by the raw listener and never appears as a press, but a
    // click is recorded by the engine's own pointer listener before the card lifts, so the first playing
    // frame has to drop it — otherwise the click that starts the game also tills the tile under the cursor.
    game.showTitle();
    drive(engine, 1);
    assert.equal(engine.paused, true, 'the card went back up without pausing the engine');
    const poke = {
      clientX: 12,
      clientY: 12,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      pointerId: 1,
      isPrimary: true,
      preventDefault() {},
    };
    // A right-click is a cancel in every other screen this project will have, so it must not mean
    // "new game". Released on the window for the same reason the poke's release is: a stuck right
    // button would take the edge off every later click.
    canvas.dispatch('pointerdown', { ...poke, button: 2, buttons: 2 });
    assert.equal(game.state.screen, 'title', 'a right-click started a new game');
    const cancel = new Event('pointerup');
    Object.assign(cancel, poke, { button: 2, buttons: 0 });
    win.dispatchEvent(cancel);
    drive(engine, 1);

    canvas.dispatch('pointerdown', poke);
    assert.equal(game.state.screen, 'playing', 'a click on the card should start the game');
    drive(engine, 1);
    assert.equal(player.usingTool, false, 'the click that lifted the card also opened a tool hold');
    // Up goes on the window, not the canvas: `InputManager` listens for `pointerdown` on the canvas so a press
    // outside the farm is ignored, and for `pointerup` on the target so a release over the browser chrome still
    // counts (L218-221). Leaving the button held here would poison every later click check, because the edge
    // model needs the button to have actually come up.
    const lift = new Event('pointerup');
    Object.assign(lift, poke, { buttons: 0 });
    win.dispatchEvent(lift);
    drive(engine, 1);
    assert.equal(engine.input.mouseLeftDown, false, 'the poke never released the left button');

    // From here on the harness runs the farm as a playing game. `start()` is idempotent, and this call only
    // states the phase the card left the engine in.
    engine.start(GameEngine.GameMode.Playing);

    // Milestone 5: the game boots at the Crossroads, but everything below exercises the farm
    // mechanics (tilling, walking, the shoreline, click-to-work) on the farm's own tiles. Warp the
    // farmer back to the farm spawn in one atomic WARP_LOCATION — the same tile `player.reset()`
    // re-centres on — so each farm assertion runs against the location it was written for.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Farm', x: 62, y: 40, facing: mainModule.FACING.DOWN });

    drive(engine, 90);
    assert.ok(engine.ticks > 80, `engine.ticks=${engine.ticks}`);
    assert.ok(world.clock > 6 * 60, `clock=${world.clock}`);
    assert.ok(canvas._ctx.calls.drawImage.length > 0, 'nothing was ever blitted to the visible canvas');
    // The HUD paints into the 'ui' buffer, not the visible canvas, so check that surface directly.
    const ui = engine._bufferSurfaces.get('ui');
    assert.ok(ui && ui.ctx.calls.fillText.length > 0, "the 'ui' buffer never got any HUD text");
    assert.ok(engine._bufferSurfaces.get('world').ctx.calls.drawImage.length > 0, 'the terrain blit never ran');
    assert.deepEqual(engineErrors, [], `engine errors: ${engineErrors.join('; ')}`);

    // Work the tile the farmer faces: a hotkey-free, polling-driven action through the real system.
    //
    // A swing is no longer instantaneous, so *when* the frames are spent is part of the assertion. `Tool
    // .beginUsing` (Tool.cs L632-636) looks at a stone tool — `upgradeLevel` 0, i.e. everything the demo
    // starts with — ends the hold on the spot via `EndUsingTool`, and `Tool.endUsing`'s `animateOnce` is what
    // *starts* the animation, whose third frame runs `Farmer.useTool` 190 ms later (`FarmerSprite.cs`
    // L1267-1274). So for a stone hoe it is the **press** that puts the tool in motion, the release is a no-op
    // (`endUsing` cleared `canReleaseTool` at L570), and the tile does not change until the swing clock passes
    // `fireAt`.
    player.reset();
    const facing = player.facingTile();
    keys.down('Space');
    drive(engine, 1);
    assert.equal(player.usingTool, true, 'Space did not open a tool hold');
    assert.ok(player.toolSwing, 'a stone tool should start its swing on the press, not the release');
    assert.equal(
      world.getTerrainFeatureAt(facing.tx, facing.ty),
      null,
      'the hoe tilled before its animation reached the use frame',
    );
    keys.up('Space');
    drive(engine, 6); // ~100 ms in: wind-up and swipe frames, still nothing on the ground
    assert.equal(
      world.getTerrainFeatureAt(facing.tx, facing.ty),
      null,
      'the swing landed more than 90 ms early',
    );
    drive(engine, 9); // past the 190 ms use frame
    // Tilling adds a `HoeDirt` to the location rather than rewriting the map tile, which is how the
    // shipped game does it: `GameLocation.terrainFeatures` owns worked ground (HoeDirt.cs), so the map
    // under the hoe is untouched.
    const tilled = world.getTerrainFeatureAt(facing.tx, facing.ty);
    assert.ok(
      tilled instanceof mainModule.HoeDirt,
      `Space did not till the facing tile ${JSON.stringify(facing)}: ${player.message}`,
    );
    assert.equal(tilled.state, mainModule.DIRT_STATE.DRY, 'freshly tilled ground must start dry');
    assert.equal(tilled.tile.x, facing.tx, 'the dirt does not know which tile it is on');
    // Energy is `Farmer.stamina` (L532) now, spent inside `Hoe.DoFunction` at L56-59 — `2 * power` with the
    // power the swing *started* with, so a stone hoe costs 2 whether or not the key was held.
    assert.ok(player.stamina < player.maxStamina, 'tilling cost no energy');
    assert.ok(Math.abs(player.maxStamina - player.stamina - 2) < 1e-9, 'a hoe swing did not cost 2 stamina');
    assert.equal(player.usingTool, true, 'the swing is still animating after the tool hits');
    drive(engine, 22); // the 475 ms animation ends, and frame 70's behavior gives movement back
    assert.equal(player.usingTool, false, 'the swing never released the farmer');
    assert.equal(player.canMove, true, 'Farmer.canMoveNow (L6789) did not run at the end of the swing');
    assert.deepEqual(facing, { tx: 62, ty: 41 }, 'the spawn should face the tile directly south of it');

    // Walking (Phase 3): the polled key goes through `setMoving(4)` into `movementDirections`, the
    // chain in `MovePosition` turns it into a step measured from the `speed` stat, and the bounding
    // box is what collides. Walking is stat 2 (`Farmer.cs` L9134) => `2 * 0.066` source px per ms,
    // and since Phase 11.0 the sim *is* the source's 64 px-tile scale: 0.132 sim px/ms ~ 132 px/s.
    player.reset();
    const start = { ...player.position };
    const walkStep = player.getMovementSpeed(1000 / 60);
    keys.down('ArrowDown');
    drive(engine, 1);
    assert.deepEqual(
      player.movementDirections,
      [mainModule.FACING.DOWN],
      'the held key never reached movementDirections',
    );
    drive(engine, 59);
    keys.up('ArrowDown');
    drive(engine, 1);
    const walked = player.position.y - start.y;
    // Tolerance: the polling order gives one frame past the release (61 steps, not 60), which at
    // 64 px tiles is a whole 2.2 px — the 16 px era's `1.2` absorbed its 0.55 px overshoot the
    // same way, so the tolerance scales with the tile.
    assert.ok(Math.abs(walked - 60 * walkStep) < 1.2 * mainModule.PIXEL_ZOOM, `walked ${walked}, expected ${60 * walkStep}`);
    // Sanity range, scaled with the tiles: ~132 sim px (a touch over two tiles) in one second.
    assert.ok(walked > 120 && walked < 144, `walking south moved ${walked.toFixed(2)} px in one second`);
    assert.equal(player.position.x, start.x, 'walking south drifted sideways');
    assert.equal(player.facingDirection, mainModule.FACING.DOWN, 'walking south should face south');
    assert.equal(player.isMoving(), false, 'releasing the key must clear the direction flags');
    assert.deepEqual(player.movementDirections, [], 'releasing the key must empty movementDirections');
    // Collision is the location's question now, and `GameLocation.isCollidingPosition` only tests corners
    // the character has not stood on yet — so probing the farmer's *current* box would answer `false` no
    // matter what it overlapped. Ask about the ground it just walked over plus one more step: still clear.
    const standing = player.getBoundingBox();
    assert.equal(
      // 2.25 tiles below the box top — the same tile probe the 16 px era's `+ 36` made, at 64 px tiles.
      world.isCollidingPosition({ ...standing, y: standing.y + 2.25 * mainModule.SIM_TILE }, player),
      false,
      'a step left solid tiles under the path it just took',
    );
    // And a box sitting on a tile the farm itself calls solid must always collide: none of its corners are
    // ones the farmer already stands on, so the current-corner skip cannot save it.
    let solidTile = null;
    scan: for (let ty = 0; ty < world.height; ty++) {
      for (let tx = 0; tx < world.width; tx++) {
        if (world.isSolid(tx, ty)) {
          solidTile = { tx, ty };
          break scan;
        }
      }
    }
    assert.ok(solidTile, 'this farm has nothing solid on it at all');
    assert.equal(
      // The farmer's own box (48x32 at 64 px tiles), planted a few px inside the solid tile —
      // every corner lands on it, so the current-corner skip cannot save the farm.
      world.isCollidingPosition(
        {
          x: solidTile.tx * mainModule.SIM_TILE + 8,
          y: solidTile.ty * mainModule.SIM_TILE + 8,
          width: 48,
          height: 32,
        },
        player,
      ),
      true,
      `the ported collision ignored the solid tile at ${solidTile.tx},${solidTile.ty}`,
    );
    assert.equal(
      player.facingTile().ty,
      player.feetTile().ty + 1,
      'the faced tile should stay exactly one tile south of the tile underfoot',
    );

    // Running is a stat swap, not a multiplier: Shift sets `speed = 5` (L9130) through
    // `checkForRunButton`, so the same key hold covers 2.5x the ground.
    player.reset();
    const runStart = { ...player.position };
    keys.down('ShiftLeft');
    drive(engine, 1);
    assert.equal(player.running, true, 'Shift did not set Farmer.running');
    assert.equal(player.speed, 5, 'running should set speed = 5 (Farmer.cs L9130)');
    const runStep = player.getMovementSpeed(1000 / 60);
    keys.down('ArrowDown');
    drive(engine, 60);
    keys.up('ArrowDown');
    keys.up('ShiftLeft');
    drive(engine, 2);
    const ran = player.position.y - runStart.y;
    assert.ok(Math.abs(ran - 60 * runStep) < 2.2 * mainModule.PIXEL_ZOOM, `ran ${ran}, expected ${60 * runStep}`);
    // 60 frames at stat 5 = `5 * 0.066` px/ms over ~1000 ms = ~330 sim px at the source's 64 px tiles.
    assert.ok(ran > 312 && ran < 352, `running south moved ${ran.toFixed(2)} px, expected ~330`);
    assert.ok(ran > walked * 2.4, `run ${ran.toFixed(2)}px should be 2.5x walk ${walked.toFixed(2)}px`);
    assert.equal(player.running, false, 'releasing Shift should stop running');
    assert.equal(player.speed, 2, 'stopping running should restore the walk stat');

    // Diagonals: `MovePositionImpl` steps every held direction in the same frame (it returns false
    // after moving, L8643), and `getMovementSpeed` has already applied the source's 0.707 factor
    // (L8114), so each axis covers 70.7% of the straight rate rather than half of it.
    player.reset();
    const diagStart = { ...player.position };
    keys.down('ArrowDown');
    keys.down('ArrowRight');
    drive(engine, 1);
    assert.deepEqual(
      player.movementDirections,
      [mainModule.FACING.DOWN, mainModule.FACING.RIGHT],
      'both keys are held, so both are in the list, newest first (L6915)',
    );
    assert.equal(player.isDiagonal(), true, 'two directions is the source diagonal test (L8112)');
    const diagStep = player.getMovementSpeed(1000 / 60);
    assert.ok(Math.abs(diagStep - walkStep * 0.707) < 1e-12, `${diagStep} vs ${walkStep * 0.707}`);
    drive(engine, 59);
    keys.up('ArrowDown');
    keys.up('ArrowRight');
    drive(engine, 1);
    const diagX = player.position.x - diagStart.x;
    const diagY = player.position.y - diagStart.y;
    assert.ok(Math.abs(diagX - 60 * diagStep) < 1.2 * mainModule.PIXEL_ZOOM, `east moved ${diagX}, expected ${60 * diagStep}`);
    assert.ok(Math.abs(diagX - diagY) < 1e-9, `axes disagree: ${diagX} vs ${diagY}`);
    assert.ok(diagX < walked, 'a diagonal must be slower per axis than a straight walk');
    assert.ok(diagX > walked * 0.68, '...but by the 0.707 factor, not by a half');
    assert.equal(player.facingDirection, mainModule.FACING.RIGHT, 'a horizontal key wins a diagonal');
    assert.deepEqual(player.movementDirections, [], 'releasing both keys empties the list');

    // The shoreline has to hold, which is a real question in this port and not an obvious one:
    // `GameLocation.isCollidingPosition` answers "not colliding" for a box that has left the map
    // (L2502-2513), and its tile corners truncate toward zero like C# integer division, so a box a pixel
    // off the top is still tested against row 0. The only thing between the farmer and the void is an
    // edge tile marked impassable, exactly as the shipped farm maps are built. Sprint north-west for two
    // seconds and stay on the farm.
    player.centerOnTile(6, 6);
    keys.down('ShiftLeft');
    keys.down('ArrowUp');
    keys.down('ArrowLeft');
    drive(engine, 120);
    keys.up('ArrowUp');
    keys.up('ArrowLeft');
    keys.up('ShiftLeft');
    drive(engine, 2);
    const edgeBox = player.getBoundingBox();
    assert.equal(world.isSolid(0, 0), true, 'the farm edge must be impassable ground');
    assert.equal(world.isSolid(1, 1), false, 'and it must be one tile of edge, not a dead border zone');
    assert.ok(edgeBox.x > 0 && edgeBox.y > 0, `the farmer walked off the map at ${JSON.stringify(edgeBox)}`);
    assert.ok(
      player.tile.x >= 1 && player.tile.y >= 1,
      `the shoreline did not hold: ended up on tile ${player.tile.x},${player.tile.y}`,
    );

    // `F4` flips the `Character.draw` overlay (Phase 14 moved it off `B`, which is the blacksmith's
    // now), so the world buffer must contain the box fill in sim pixels — the base class's own
    // Drawable path, not the placeholder art.
    keys.down('F4');
    drive(engine, 1);
    keys.up('F4');
    drive(engine, 2);
    const box = player.getBoundingBox();
    const fills = engine._bufferSurfaces.get('world').ctx.calls.fillRect;
    assert.ok(
      fills.some((c) => c[0] === box.x && c[1] === box.y && c[2] === box.width && c[3] === box.height),
      `the bounding box ${JSON.stringify(box)} was never filled on the world buffer`,
    );
    keys.down('F4');
    drive(engine, 1);
    keys.up('F4');
    assert.equal(player.debugBoxes, false, 'F4 should toggle the overlay back off');

    // Click-to-work must target the HOVERED tile, not the faced one. The pointer arrives through the
    // real event path: world point -> logical screen point (camera) -> CSS px (view) -> client px.
    //
    // The tool here is the watering can rather than the hoe, because a click and a face are now hard to tell
    // apart with a hoe: `Hoe.DoFunction` leaves an existing `HoeDirt` alone (HoeDirt.cs L743-751 answers false,
    // which is the shipped game's rule that a hoe will not smooth its own dirt back over), so swinging at
    // either tile would change nothing. Water is visible on exactly the tile the swing reached.
    player.reset();
    drive(engine, 45); // let the camera smooth back onto the farmer before aiming at it
    const click = { tx: 63, ty: 41 }; // diagonally adjacent: reachable, and never the faced tile
    world.setTerrainFeature(new mainModule.HoeDirt(mainModule.DIRT_STATE.DRY, world), click.tx, click.ty);
    world.setTerrainFeature(new mainModule.HoeDirt(mainModule.DIRT_STATE.DRY, world), 62, 41);
    player.selectTool('can');
    canvas._rect = { left: 0, top: 0, width: engine.view.cssWidth, height: engine.view.cssHeight };
    engine.input.invalidateCanvasRect();
    // Phase 11.0: the tile centre is sim px; the pointer path works in logical px, so subtract the
    // camera (sim) and scale the view down by VIEW_SCALE — the exact inverse of `logicalToWorld`.
    const screen = {
      x: (click.tx * mainModule.SIM_TILE + mainModule.SIM_TILE / 2 - game.camera.x) * mainModule.VIEW_SCALE,
      y: (click.ty * mainModule.SIM_TILE + mainModule.SIM_TILE / 2 - game.camera.y) * mainModule.VIEW_SCALE,
    };
    const css = engine.view.toCss(screen.x, screen.y, canvas._rect);
    const pointer = {
      clientX: css.x,
      clientY: css.y,
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      isPrimary: true,
      preventDefault() {},
    };
    canvas.dispatch('pointerenter', pointer); // `mouse.inside` only turns on when the pointer enters
    canvas.dispatch('pointermove', pointer);
    drive(engine, 1);
    canvas.dispatch('pointerdown', { ...pointer, buttons: 1 });
    drive(engine, 1); // the press: `beginUsing` runs, the can goes into its charge pose
    assert.equal(player.usingTool, true, 'a click did not open a tool hold');
    assert.equal(
      world.getTerrainFeatureAt(click.tx, click.ty).state,
      mainModule.DIRT_STATE.DRY,
      'the click watered before the pour animation ran',
    );
    canvas.dispatch('pointerup', { ...pointer, buttons: 0 });
    drive(engine, 14); // the release starts `animateOnce(164..188)`; its use frame is 175 ms in
    const watered = world.getTerrainFeatureAt(click.tx, click.ty);
    assert.equal(
      watered.state,
      mainModule.DIRT_STATE.WATERED,
      `clicking the tilled tile at ${click.tx},${click.ty} did not water it: ${player.message}`,
    );
    assert.equal(
      watered.tile.x,
      click.tx,
      'the dirt that got watered is not the dirt that was clicked',
    );
    assert.equal(
      world.getTerrainFeatureAt(62, 41).state,
      mainModule.DIRT_STATE.DRY,
      'the click fell back to the faced tile instead of the hovered one',
    );
    assert.equal(
      player.wateringCan.waterLeft,
      player.wateringCan.waterCanMax - 1,
      'the can did not spend exactly the power it swung with (WateringCan.cs L189-192)',
    );
    assert.deepEqual(player.facingTile(), { tx: 62, ty: 41 }, 'the faced tile should still be straight south at the spawn');

    // Escape is a raw hotkey: it must work while every system is skipped.
    keys.down('Escape');
    drive(engine, 1);
    keys.up('Escape');
    assert.equal(engine.paused, true, 'Escape did not pause');
    const frozen = world.clock;
    drive(engine, 30);
    assert.equal(world.clock, frozen, 'the clock advanced while paused');
    keys.down('Escape');
    drive(engine, 1);
    keys.up('Escape');
    assert.equal(engine.paused, false, 'Escape did not resume');

    // P pauses too, and the suite pins it because the bug it fixes is invisible from the game: the raw
    // listener drops any code missing from `HOTKEY_CODES` before the switch, so a case without an entry
    // there is dead code — which is exactly how `KeyP` shipped for a phase without ever pausing.
    keys.down('KeyP');
    drive(engine, 1);
    keys.up('KeyP');
    assert.equal(engine.paused, true, 'P did not pause');
    keys.down('KeyP');
    drive(engine, 1);
    keys.up('KeyP');
    assert.equal(engine.paused, false, 'P did not resume');

    // Zoom keys must actually move the view. This shipped broken twice: first because integer zoom
    // floored every request to `min(floor(n), floor(fit))`, pinning the scale in windows that fit between
    // one and two whole art pixels; then because resizing the *canvas* was mistaken for zooming, which
    // letterboxed the stage instead of changing the view. Zoom is field of view now: the canvas keeps
    // covering the parent and the visible world — `world.viewport`, the culling window the location draws
    // against — is what grows and shrinks.
    //
    // Milestone 7 replaced "zoom = fit" with a tiles-across policy; Milestone 8 retuned it to the
    // closer camera: 16 across / 8 tall, k clamped to [2, 8] (32-128 CSS px per 16 px tile) with a
    // viewport-relative zoom-out floor (auto * 0.65). Stub parent is 2560x1440: the tile budget asks
    // for k 10 (2560/(16*16)), the ceiling stops it at k 8, so the default view is 20 tiles across
    // (1280 sim px wide, 720 tall) — the authored 1280x720 shape, at 8x art scale.
    const view = engine.view;
    // Enough of a context for `beginHud`, which saves, pins an absolute transform and hands back the area.
    const hudTransforms = [];
    const hudCtx = {
      save() {},
      setTransform(a, b, c, d, e, f) { hudTransforms.push([a, b, c, d, e, f]); },
      restore() {},
    };
    const K_MIN = viewPolicyModule.K_MIN;
    const K_MAX = viewPolicyModule.K_MAX;
    const viewShape = { cssWidth: 2560, cssHeight: 1440, deviceClass: 'fine' };
    const floorK = viewPolicyModule.zoomFloorFor(viewShape);
    assert.ok(Math.abs(view.scale - K_MAX) < 1e-6, `a 2560x1440 window is capped at the 128px ceiling (k 8), got ${view.scale}`);
    assert.ok(
      Math.abs(view.cssWidth - 2560) < 1 && Math.abs(view.cssHeight - 1440) < 1,
      `the canvas must cover its parent before zooming (${view.cssWidth}x${view.cssHeight})`,
    );
    const defaultView = { width: world.viewport.width, height: world.viewport.height };
    // The viewport is handed over in sim px: 20 tiles at 64 sim px each is 1280 x 720 sim px.
    assert.deepEqual(
      defaultView,
      { width: 1280, height: 720 },
      'unexpected default visible world',
    );

    keys.down('Minus');
    keys.up('Minus');
    drive(engine, 1);
    assert.ok(
      world.viewport.width > defaultView.width * 1.15 && world.viewport.height > defaultView.height * 1.15,
      `Minus did not widen the view (${world.viewport.width}x${world.viewport.height})`,
    );
    assert.ok(
      Math.abs(view.cssWidth - 2560) < 1 && Math.abs(view.cssHeight - 1440) < 1,
      'zooming out must not shrink the canvas — the stage has to stay covered',
    );
    const zoomedOut = { width: world.viewport.width, height: world.viewport.height, scale: view.scale };

    keys.down('Equal');
    keys.up('Equal');
    drive(engine, 1);
    assert.ok(
      world.viewport.width < zoomedOut.width - 1e-6 && view.scale > zoomedOut.scale + 1e-6,
      `Equal did not bring the world closer (${world.viewport.width}x${world.viewport.height})`,
    );

    // The whole range has to travel, not just one step: the ceiling and the floor are where the first
    // bug lived, so press until both ends stop moving and check the extremes are where they belong.
    for (let i = 0; i < 12; i++) {
      keys.down('Equal');
      keys.up('Equal');
      drive(engine, 1);
    }
    // `K_MIN`/`K_MAX` come from the view policy module above: the range IS the contract now.
    const maxZoom = view.scale;
    assert.ok(Math.abs(maxZoom - K_MAX) < 1e-6, `zoom-in ceiling is k ${maxZoom.toFixed(2)}, expected k ${K_MAX}`);
    assert.ok(
      Math.abs(world.viewport.width - (2560 / K_MAX) * mainModule.PIXEL_ZOOM) < 1,
      `at the ceiling the view should be ${2560 / K_MAX} logical px wide, got ${world.viewport.width}`,
    );
    assert.ok(
      Math.abs(view.cssWidth - 2560) < 1,
      'the canvas still fills the parent at the ceiling, so zooming in is not a resize',
    );

    // The bug this pins: at `x4` the visible world is 320x180 logical px, and every buffer used to be
    // sized with it, so the HUD was rasterised inside that strip and then magnified by `k` on the way to
    // the screen. The demo declares `ui` as `resolution: 'native'`, so only the world surfaces follow the
    // zoom now.
    const surface = (id) => engine._ensureBuffer(id).canvas;
    assert.deepEqual(
      { w: surface('world').width, h: surface('world').height },
      { w: view.logicalWidth, h: view.logicalHeight },
      'the world surface is the zoomed view, which is what magnifies the farm',
    );
    assert.deepEqual(
      { w: surface('ui').width, h: surface('ui').height },
      { w: view.bufferWidth, h: view.bufferHeight },
      `the ui surface must stay at the canvas resolution at x4, got ${surface('ui').width}x${surface('ui').height}`,
    );
    assert.ok(
      Math.abs(surface('ui').width / surface('world').width - view.k) < 1e-9,
      `the two surfaces differ by the composite upscale (${view.k}) that used to blur the HUD`,
    );

    for (let i = 0; i < 24; i++) {
      keys.down('Minus');
      keys.up('Minus');
      drive(engine, 1);
    }
    const minZoom = view.scale;
    // `zoomFloorFor` in the view policy: the viewport-relative floor (auto * 0.65 = 5.2 here) —
    // k can never fall below it (nor below the absolute K_MIN = 2 legibility floor).
    assert.ok(Math.abs(minZoom - floorK) < 1e-6, `zoom-out floor is k ${minZoom.toFixed(2)}, expected k ${floorK}`);
    assert.ok(floorK > K_MIN, 'on a big window the viewport-relative floor is the binding one');
    assert.ok(
      Math.abs(view.cssWidth - 2560) < 1 && Math.abs(view.cssHeight - 1440) < 1,
      'and it still fills the parent at the floor',
    );

    // `0` walks it back to the device's own default field of view.
    keys.down('Digit0');
    keys.up('Digit0');
    drive(engine, 1);
    assert.ok(Math.abs(view.scale - K_MAX) < 1e-6, `Digit0 did not reset the zoom (scale ${view.scale})`);
    assert.deepEqual(
      { width: world.viewport.width, height: world.viewport.height },
      defaultView,
      'Digit0 did not restore the default visible world',
    );

    // A zoom pressed while paused must still hand the location its new window: the camera *system* is
    // what normally calls `syncViewport`, and the engine skips systems while paused, so without the
    // explicit sync in the hotkey the viewport would stay stale and the ground culled to the old,
    // narrower rectangle.
    keys.down('KeyP');
    drive(engine, 1);
    keys.up('KeyP');
    for (let i = 0; i < 4; i++) {
      keys.down('Minus');
      keys.up('Minus');
      drive(engine, 1);
    }
    assert.ok(
      world.viewport.width > defaultView.width * 1.5,
      `zooming while paused left the culling window at ${world.viewport.width} px`,
    );
    keys.down('KeyP');
    drive(engine, 1);
    keys.up('KeyP');
    keys.down('Digit0');
    keys.up('Digit0');
    drive(engine, 1);
    assert.deepEqual(
      { width: world.viewport.width, height: world.viewport.height },
      defaultView,
      'the paused zoom round trip did not land back on the default view',
    );

    // The HUD is a CSS-pixel space on the native surface, so neither its extent nor the size of its
    // glyphs can depend on the zoom. The multiplier `beginHud` pins is what matters: at the ceiling the
    // world transform is `k`, and a HUD sharing it would be painted many times too big — sharing the
    // logical buffer instead, as it used to, baked it too small and upscaled the result.
    const hudAtDefault = mainModule.beginHud(hudCtx, engine);
    assert.deepEqual(hudTransforms.at(-1), [view.dpr, 0, 0, view.dpr, 0, 0], 'the HUD draws in CSS px at dpr');
    assert.deepEqual(
      { w: hudAtDefault.w, h: hudAtDefault.h },
      { w: view.cssWidth, h: view.cssHeight },
      'the HUD area is the window, not the visible world',
    );
    for (let i = 0; i < 4; i++) {
      keys.down('Equal');
      keys.up('Equal');
      drive(engine, 1);
    }
    const hudZoomed = mainModule.beginHud(hudCtx, engine);
    assert.ok(
      view.k > view.dpr * 1.5,
      `the framing has to be deep enough that the world transform (${view.k}) differs from the HUD's (${view.dpr})`,
    );
    assert.deepEqual(
      hudTransforms.at(-1),
      [view.dpr, 0, 0, view.dpr, 0, 0],
      `the HUD transform drifted with the zoom (${JSON.stringify(hudTransforms.at(-1))})`,
    );
    assert.deepEqual(
      { w: hudZoomed.w, h: hudZoomed.h },
      { w: hudAtDefault.w, h: hudAtDefault.h },
      'the HUD space moved with the zoom, so the panel could not keep its corner',
    );
    keys.down('Digit0');
    keys.up('Digit0');
    drive(engine, 1);

    // Collapse: the clock hits the 2:00 AM pass-out (`DAY_END_MINUTE`). Milestone 4 routes that minute
    // through the Cozy Fail entry point (`triggerCozyFail('passOut')`), so the scheduler runs the day
    // rollover behind freezeControls and `beginSleep` wakes the farmer on the porch at 6:00 AM the next
    // morning at the rescue stamina (50/100) — not a peaceful, fully refilled sleep.
    // Snapshot every planted tile's phase first, so the check can prove the *night* did the growing —
    // `GameLocation.dayUpdate` → `HoeDirt.dayUpdate` → `Crop.newDay`, with watered soil advancing and
    // dry soil not. `world.advanceDay` no longer grows anything itself.
    const phasesBefore = new Map();
    for (const dirt of world.terrainFeatures.values()) {
      if (dirt.crop) phasesBefore.set(dirt, dirt.crop.currentPhase);
    }
    const wateredBefore = [...world.terrainFeatures.values()].filter((d) => d instanceof mainModule.HoeDirt && d.isWatered()).length;
    assert.ok(wateredBefore > 0, 'the starting plot has no watered soil to grow anything');

    const staminaBefore = player.stamina;
    const tankBefore = player.wateringCan.waterLeft;
    assert.ok(staminaBefore < player.maxStamina, 'no swing spent energy, so a full bar would prove nothing');

    world.clock = DAY_END_MINUTE - 0.05;
    drive(engine, 120);
    assert.equal(world.day, 2, 'the day never rolled over');
    // Waking is the only thing in the demo that restores `Farmer.stamina` (Farmer.cs L532) or clears the day's
    // `exhausted` latch (L6902-6905), so both are asserted here. Milestone 4: this is the pass-out wake, so the
    // bar lands on the rescue stamina (`FAIL_WAKE_STAMINA`, 50/100) — the shell hands the resolver's
    // `wakeStamina` to `beginSleep` — NOT a full refill; only the bed and the KeyT debug rollover top the bar up.
    // The watering can is deliberately *not* topped up: a partly full tank survives the night in the shipped game
    // unless it rains, and rain is a location property Harvest Hollow does not have yet.
    assert.equal(player.stamina, FAIL_WAKE_STAMINA, 'the pass-out wake did not land on the rescue stamina');
    assert.equal(player.exhausted, false, 'sleeping left the daily exhausted latch set');
    assert.equal(
      player.wateringCan.waterLeft,
      tankBefore,
      'the can refilled overnight, which only rain is allowed to do',
    );
    assert.equal(engine.freezeControls, false, 'freezeControls stayed latched after the rollover');
    assert.deepEqual(engineErrors, [], `engine errors: ${engineErrors.join('; ')}`);

    let advanced = 0;
    for (const [dirt, phase] of phasesBefore) {
      if (dirt.crop && dirt.crop.currentPhase > phase) advanced += 1;
    }
    assert.ok(advanced > 0, 'no crop advanced a phase through the real day rollover');
    assert.ok(advanced < phasesBefore.size, 'every crop grew, so the watered check is not being applied');
    assert.equal(
      [...world.terrainFeatures.values()].filter((d) => d instanceof mainModule.HoeDirt && d.isWatered()).length,
      0,
      'soil stayed watered through the night without fertilizer',
    );

    engine.destroy();
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

// ---------------------------------------------------------------------------
// Step 5: the mine entrance — the Farm <-> Mine warps and the host's full-viewport draw pass.
//
// Three things are pinned here, in the order the player meets them:
//   1. `generate()` places the 3x2 PATH warp pad at rows 2-3 of the farm's path column, and walking
//      down off row 1 onto it dispatches the Farm -> Mine warp (host warp system, order 12 — the
//      source checks the warp against `nextPosition` before collision, Farmer.cs L8577-8586, and
//      the pad-overlap branch replicates the observable result one tick later).
//   2. The mine's full-viewport draw pass: `renderer.js`'s parameterized `drawMineTiles`/`drawMineObjects`
//      (viewport as an argument, theme from the ruleset) paint every entrance cell — once directly into
//      a fresh recording context with exact call counts, and once through the engine's live draw seam
//      (`SceneRenderer.renderLocation`) into the `world` buffer surface.
//   3. The Mine -> Farm return: the directional probe against the Buildings-layer exit tile
//      (`TILE_LADDER_UP_EXIT`, MineShaft.cs L848) fires while the farmer is pressed against the
//      impassable ladder tile, and `WARP_LOCATION` moves him back to the farm spawn facing down
//      (Game1.warpFarmer's explicit int-facing overload, Game1.cs L9748-9751).
//
// Tick math, all at the sim's 64 px tiles and the engine's 1000/60 ms step: walk is 2 * 0.066 *
// 16.67 ~= 2.2 px/tick, run is 5 * 0.066 * 16.67 ~= 5.5 px/tick (`nextPosition` probes at the
// `Math.ceil` of that, 3 and 6 — Farmer.js L1159-1161). The farmer's box is the source's 48x32
// (Character.cs L1355) at offset (8, 16) inside the 64 px tile, so `centerOnTile(tx, ty)` puts the
// box centre exactly on the tile centre: arrival (23, 8) is position {1472, 512}, and the farm
// spawn (62, 40) is {3968, 2560} — the same numbers the farm check pins at its spawn assert.
// ---------------------------------------------------------------------------

check('the mine entrance warps both ways and renders its full viewport headlessly', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };

  try {
    const game = mainModule.startGame({ canvas });
    assert.ok(
      game && game.world && game.player && game.session,
      'startGame() must hand back the farm handle with its session',
    );
    const engine = game.engine;
    const { world, player, session } = game;
    const mine = session.locations.get('Mine');
    assert.ok(mine, 'the session must register the mine entrance under key "Mine"');
    const overworld = session.locations.get('Overworld');

    const engineErrors = [];
    engine.on('error', ({ where, error }) => engineErrors.push(`${where}: ${error && error.message}`));

    // startGame() started the loop before this check could claim it, so restart under this token.
    engine.stop();
    own(engine);
    engine.start();

    keys.down('Enter');
    keys.up('Enter');
    assert.equal(game.state.screen, 'playing', 'Enter on the card should start the game');
    drive(engine, 2);
    assert.ok(engine.ticks > 0, 'the farm stayed frozen after the card lifted');

    // ---- Overworld -> Mine: the M toggle walks in -------------------------------
    //
    // Milestone 5/8: the game boots on the Overworld, and the M toggle is one atomic WARP_LOCATION
    // from any non-mine location into the Mine entrance's open tile (14, 3) facing DOWN —
    // `MINE_LOBBY_LANDING`. The toggle is a raw hotkey listener, so it fires on the keydown with no
    // frame to drive.
    keys.down('KeyM');
    keys.up('KeyM');
    assert.equal(session.activeLocationKey, 'Mine', 'the M toggle never warped onto the mine');
    assert.equal(mine.characters.includes(player), true, 'the warp must move the farmer into the mine');
    assert.equal(overworld.characters.includes(player), false, 'the Overworld must drop the farmer on the warp');
    assert.deepEqual(player.position, { x: 896, y: 192 }, 'arrival centres the box on tile (14, 3)');
    assert.deepEqual(player.tile, { x: 14, y: 3 }, 'the farmer must stand on the arrival tile');
    assert.equal(player.facingDirection, mainModule.FACING.DOWN, 'the arrival faces the farmer down (explicit int facing)');

    // ---- the full-viewport draw pass, painted directly --------------------------
    //
    // Phase 3: the mine draws through `renderer.js`'s parameterized passes — `drawMineTiles` /
    // `drawMineObjects` take the viewport as an argument (the location stays headless), and the
    // ruleset supplies the theme. The entrance is 30x12 = 360 cells and every one is floor or wall —
    // no voids: the perimeter and columns are `block()` walls (sheet-less Back tiles -> the theme's
    // wallTile), the interior is `paintStoneGround` (Back index 0 on the mine sheet -> the theme's
    // fallbackTile). Both shapes are 'box': one fillRect + one strokeRect per cell. The `U` at
    // (14, 2) and the pre-placed `D` at (14, 9) each add their Buildings-layer ladder badge
    // (index 115 / 173 -> 'ladder': 5 fillRects + 2 strokeRects), so the tile pass is exactly
    // 370 fillRects and 364 strokeRects.
    const theme = rulesetModule.stardewDemoRuleset.theme;
    const vp = { x: 0, y: 0, width: mine.map.layerWidth * mine.tileSize, height: mine.map.layerHeight * mine.tileSize };
    const rctx = makeCtx();
    rendererModule.drawMineTiles(rctx, mine, theme, vp);
    assert.equal(rctx.calls.fillRect.length, 370, 'the mine tile pass must paint 360 boxes plus the two ladder badges');
    assert.equal(rctx.calls.strokeRect.length, 364, '...and outline all 360 cells plus the four ladder rails');

    // The objects half: the five template stones fall through to the magenta fallback badge
    // ('box': 1 + 1 each); the entrance boulder (item "78", Mine.cs L15) is a 'rock' polygon —
    // path calls only, which the recording context no-ops. So +5 fillRects and +5 strokeRects.
    rendererModule.drawMineObjects(rctx, mine, theme, vp);
    assert.equal(rctx.calls.fillRect.length, 375, 'the stone badges must paint through drawMineObjects');
    assert.equal(rctx.calls.strokeRect.length, 369, '...outlined like every other box badge');

    // ---- the same pass through the engine's live draw seam ----------------------
    //
    // Phase 3: the 'world' layer paints `session.activeLocation` through
    // `SceneRenderer.renderLocation` every frame, scaled by VIEW_SCALE; the camera clamp centres the
    // mine inside the window because the entrance (1920x768 sim px) is smaller than the view, so the
    // cull covers all 360 cells and the buffer must receive at least the tile pass's 370 fillRects
    // per frame.
    const worldBuf = engine._bufferSurfaces.get('world').ctx;
    const before = worldBuf.calls.fillRect.length;
    drive(engine, 3);
    assert.ok(
      worldBuf.calls.fillRect.length - before >= 370,
      'the engine draw seam never routed the mine tiles into the world buffer',
    );

    // ---- Mine -> Overworld: the M toggle climbs out ----------------------------
    //
    // From the entrance hall, KeyM climbs out to the Overworld's Mine Entrance Arch landing — the
    // walkable tile directly north of the arch (28, 93), never the arch's own step-on warp tile —
    // facing back down the trail (game.js KeyM). The toggle is a raw hotkey listener, so it fires
    // on the keydown with no frame to drive; the leg is one atomic WARP_LOCATION (Game1.cs
    // L9694-9721 warpCharacter): character-map move, key switch, tile, facing.
    keys.down('KeyM');
    keys.up('KeyM');
    assert.equal(session.activeLocationKey, 'Overworld', 'the M toggle never climbed back out of the mine');
    assert.equal(overworld.characters.includes(player), true, 'the return warp must move the farmer back to the Overworld');
    assert.equal(mine.characters.includes(player), false, 'the mine must drop the farmer on the return');
    assert.deepEqual(player.position, { x: 28 * 64, y: 93 * 64 }, 'the return lands north of the Mine Entrance Arch');
    assert.deepEqual(player.tile, { x: 28, y: 93 }, 'the farmer stands one tile north of the arch');
    assert.equal(player.facingDirection, mainModule.FACING.UP, 'the return warp faces the farmer up the trail, away from the arch');
    assert.equal(overworld.warpAt(player.tilePoint.x, player.tilePoint.y), null, 'the mine landing is never the arch warp tile');

    assert.deepEqual(engineErrors, [], `engine errors: ${engineErrors.join('; ')}`);

    engine.destroy();
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

// ---------------------------------------------------------------------------
// Step 5 (plan L111/L244): the headless render pass covers MineShaft too. The generated levels
// share the entrance's draw path — `drawMineTiles`/`drawMineObjects` are generic over any location
// carrying a compiled mine map — so every template family (standard, %5 elevator, %10 rest, L120
// bottom, >120 standard) must paint every cell with no thrown calls. `GameLocation` gives every
// location the 64-px sim tile (L238), so the viewport below covers each whole map and the cull
// cannot silently drop cells.
// ---------------------------------------------------------------------------

check('every MineShaft template family renders through the host draw pass', () => {
  const { factories, theme } = rulesetModule.stardewDemoRuleset;
  for (const level of [1, 5, 10, 120, 121]) {
    const shaft = factories.createMineShaft(level);
    assert.ok(shaft.map, `createMineShaft(${level}) must compile a template map`);
    const vp = { x: 0, y: 0, width: shaft.map.layerWidth * shaft.tileSize, height: shaft.map.layerHeight * shaft.tileSize };
    const rctx = makeCtx();
    rendererModule.drawMineTiles(rctx, shaft, theme, vp);
    rendererModule.drawMineObjects(rctx, shaft, theme, vp);
    const cells = shaft.map.layerWidth * shaft.map.layerHeight;
    // Every cell is floor or wall — both 'box' shapes: one fillRect + one strokeRect. The exit
    // ladder (115) and elevator (112) cells paint through their own descriptors (at least one
    // fillRect each), and every stone adds its fallback badge (1 + 1), so the totals are bounded
    // below by cells + stones. A void cell or a thrown descriptor would drop below the bound.
    // (The %10 rest floor and L120 bottom carry zero stones by design — verdict 2 — so the bound
    // uses the actual object count, never a hardcoded one.)
    assert.ok(
      rctx.calls.fillRect.length >= cells + shaft.objects.size,
      `level ${level}: ${rctx.calls.fillRect.length} fillRects for ${cells} cells + ${shaft.objects.size} stones`,
    );
    assert.ok(
      rctx.calls.strokeRect.length >= cells + shaft.objects.size,
      `level ${level}: every painted cell and stone must be outlined too`,
    );
  }
});

// ---------------------------------------------------------------------------
// Phase 1 Step 6: engine-extraction regression tests.
//
// Each check pins one behaviour the Phase 1 extraction introduced or fixed, so a future refactor
// of `engine/` cannot silently undo it:
//   1. `resize(width, height)` honours explicit sizes instead of dropping them for a measured rect.
//   2. `destroy()` takes every window listener back down (the anonymous-resize leak).
//   3. `rebind()` keeps track-all polling intact and registers expanded codes in tracked mode.
//   4. Single-letter codes expand to `KeyboardEvent.code` form — the demo's Examine `KeyC` path.
//   5. Camera / Particles / math / hudHelpers import and run headlessly, with the shake asymmetry
//      and the fixed-capacity pool contract intact.
//   6. `errorTitle` defaults from `title`, an explicit override wins, and both hooks
//      (`onDrawError` / `onDrawFps`) replace the built-in screens while the engine still halts.
// ---------------------------------------------------------------------------

check('resize(width, height) honours explicit sizes over the measured parent', () => {
  const canvas = makeCanvas({ parentWidth: 1600, parentHeight: 900 });
  const engine = makeEngine({ canvas, letterbox: false, integerZoom: false });
  // The constructor already resized from the measured 1600x900 parent.
  assert.equal(engine.view.cssWidth, 1600);
  engine.resize(800, 600);
  assert.equal(engine.view.cssWidth, 800, 'the explicit width won over the measured parent');
  assert.equal(engine.view.cssHeight, 600, 'the explicit height won over the measured parent');
  assert.equal(engine.view.bufferWidth, 1600, '800 CSS px at dpr 2');
  assert.equal(engine.view.bufferHeight, 1200);
  engine.resize();
  assert.equal(engine.view.cssWidth, 1600, 'no arguments fall back to the measured rect');
});

check('destroy() takes every window listener back down', () => {
  // `EventTarget` exposes no listener count, so shadow add/remove on the stub window and tally
  // by name. Earlier checks only `stop()` their engines (listeners stay), so absolute counts are
  // meaningless — the deltas around one engine's create/destroy are the observable.
  const counts = { resize: 0, keydown: 0, focus: 0, blur: 0 };
  const originalAdd = win.addEventListener;
  const originalRemove = win.removeEventListener;
  win.addEventListener = function (name, cb, opts) {
    if (name in counts) counts[name]++;
    return originalAdd.call(this, name, cb, opts);
  };
  win.removeEventListener = function (name, cb, opts) {
    if (name in counts) counts[name]--;
    return originalRemove.call(this, name, cb, opts);
  };
  try {
    const engine = makeEngine();
    // GameEngine's autoResize fallback listener + InputManager's rect-invalidation listener.
    assert.equal(counts.resize, 2, 'the engine registered both resize listeners');
    assert.equal(counts.keydown, 1, 'InputManager registered keydown');
    assert.equal(counts.focus, 2, 'engine and input each listen for focus');
    assert.equal(counts.blur, 2, 'engine and input each listen for blur');
    engine.destroy();
    assert.equal(counts.resize, 0, 'destroy() removed both resize listeners');
    assert.equal(counts.keydown, 0, 'destroy() detached the input listeners');
    assert.equal(counts.focus, 0);
    assert.equal(counts.blur, 0);
  } finally {
    win.addEventListener = originalAdd;
    win.removeEventListener = originalRemove;
  }
});

check('rebinding in track-all mode keeps every key polled', () => {
  const input = makeInput();
  assert.equal(input.trackAllKeys, true, 'no trackedKeys => track-all');
  input.rebind('Examine', ['KeyC']);
  assert.equal(input.trackAllKeys, true, 'rebind must not flip track-all off');
  input.updateStates(1);
  keys.down('KeyZ');
  input.updateStates(2);
  assert.equal(input.isKeyDown('KeyZ'), true, 'an unmapped key still polls in track-all mode');
  keys.down('KeyC');
  input.updateStates(3);
  assert.equal(input.isKeyDown('Examine'), true, 'the rebinding drives the action');
  input.detach();
});

check('rebinding in tracked mode registers the expanded codes', () => {
  const input = makeInput({ trackedKeys: ['KeyW'] });
  assert.equal(input.trackAllKeys, false);
  // A legacy single-letter binding must join the poll set in its expanded form, or the real
  // `KeyboardEvent.code` ('KeyC') would fail the `trackedKeys.has(code)` gate and never fire.
  input.rebind('Examine', ['C']);
  assert.ok(input.trackedKeys.has('KeyC'), 'the expanded code joined the poll set');
  input.updateStates(1);
  keys.down('KeyC');
  input.updateStates(2);
  assert.equal(input.isKeyDown('Examine'), true, 'the legacy binding fires through the gate');
  input.detach();
});

check('replaceDefaultActions starts a clean action table with zero inherited defaults', () => {
  const input = makeInput({ replaceDefaultActions: true, codeToAction: { Fire: ['KeyF'] } });
  assert.deepEqual(Object.keys(input.codeToAction), ['Fire'], 'only the supplied entries survive');
  assert.equal(input.codeToAction.Up, undefined, 'no inherited movement defaults');
  assert.equal(input.codeToAction.Menus, undefined, 'no inherited menu defaults');
  input.updateStates(1);
  keys.down('KeyF');
  input.updateStates(2);
  assert.equal(input.isKeyDown('Fire'), true, 'the supplied binding still polls');
  keys.down('KeyW');
  input.updateStates(3);
  assert.equal(input.isKeyDown('Up'), false, 'the dropped default no longer fires');
  input.detach();
  // Default behavior is unchanged: without the flag the map merges UNDER the defaults.
  const merged = makeInput({ codeToAction: { Fire: ['KeyF'] } });
  assert.ok(Array.isArray(merged.codeToAction.Up), 'defaults survive without the flag');
  assert.ok(Array.isArray(merged.codeToAction.Fire), 'and the supplied map still lands');
  merged.detach();
});

check('matchesAction tests a raw event code against an action and follows rebinds', () => {
  const input = makeInput({ codeToAction: { Pause: ['Escape'], Confirm: ['KeyP'] } });
  assert.equal(input.matchesAction('Escape', 'Pause'), true, 'a bound code matches');
  assert.equal(input.matchesAction('KeyP', 'Pause'), false, 'another binding is not a match');
  assert.equal(input.matchesAction('KeyQ', 'Pause'), false, 'an unbound code is not a match');
  assert.equal(input.matchesAction('KeyP', 'Confirm'), true);
  assert.equal(input.matchesAction('p', 'Confirm'), true, 'bare letters expand like codesFor');
  // Rebinding moves the match: the raw listener stays correct without any edits to it.
  input.rebind('Pause', ['Backquote']);
  assert.equal(input.matchesAction('Backquote', 'Pause'), true, 'the new binding matches');
  assert.equal(input.matchesAction('Escape', 'Pause'), false, 'the old binding is gone');
  input.detach();
});

check('codesFor expands single letters and passes synthetic codes through', () => {
  const input = makeInput({ codeToAction: { Examine: ['C'] } });
  assert.deepEqual(input.codesFor('Examine'), ['KeyC'], 'a mapped single letter expands');
  assert.deepEqual(input.codesFor('c'), ['KeyC'], 'a bare lowercase letter expands');
  assert.deepEqual(input.codesFor('LeftMouse'), ['LeftMouse'], 'synthetic mouse codes pass through');
  assert.deepEqual(input.codesFor('Up'), ['KeyW', 'ArrowUp', 'GamepadDpadUp'], 'defaults stay generic');
  // The engine defaults carry no game-specific action: Examine is the shell's to define.
  assert.equal(InputManager.DEFAULT_CODE_TO_ACTION.Examine, undefined);
  // End to end: the demo's Examine wiring (`['KeyC']`) presses through the real event code.
  input.updateStates(1);
  keys.down('KeyC');
  input.updateStates(2);
  assert.equal(input.wasKeyPressed('Examine'), true, 'the rising edge reaches the action');
  input.detach();
});

check('the engine Camera clamps, centres, and converts with the shake asymmetry', () => {
  const { Camera } = cameraModule;
  const view = { logicalWidth: 1280, logicalHeight: 720 };
  const cam = new Camera({ pixelZoom: 4, defaultBounds: { width: 6144, height: 4608 } });
  // Window in world px: 1280*4 x 720*4 = 5120 x 2880; the farm map is larger, so clamp to edges.
  cam.x = 5000;
  cam.y = 5000;
  cam.clamp(view);
  assert.equal(cam.x, 6144 - 5120);
  assert.equal(cam.y, 4608 - 2880);
  // A map smaller than the window is centred (Game1's small-location viewport behaviour).
  cam.clampTo(800, 600, view);
  assert.equal(cam.x, (800 - 5120) / 2);
  assert.equal(cam.y, (600 - 2880) / 2);
  // A live bounds provider wins over defaultBounds while it is set.
  cam.bounds = () => ({ width: 5120, height: 2880 });
  cam.x = 999;
  cam.clamp(view);
  assert.equal(cam.x, 0, 'the provider clamped instead of the default bounds');
  cam.bounds = null;
  // Conversions: worldToLogical ADDS the shake offset (the shaken world moves with it) ...
  cam.x = 100;
  cam.y = 50;
  cam.offsetX = 8;
  cam.offsetY = 4;
  assert.deepEqual(cam.worldToLogical(108, 54), { x: (108 - 100 + 8) / 4, y: (54 - 50 + 4) / 4 });
  // ... while logicalToWorld does NOT subtract it, so mouse aiming stays steady.
  assert.deepEqual(cam.logicalToWorld(4, 2), { x: 4 * 4 + 100, y: 2 * 4 + 50 });
  // Round-trip with no shake. `worldToLogical` hands back {x, y}; `logicalToWorld` takes two
  // numbers, so destructure rather than nest.
  cam.offsetX = 0;
  cam.offsetY = 0;
  const logical = cam.worldToLogical(321, 654);
  const back = cam.logicalToWorld(logical.x, logical.y);
  assert.ok(Math.abs(back.x - 321) < 1e-9 && Math.abs(back.y - 654) < 1e-9, 'round-trip is exact');
  // snapTo frames the player centre on the window.
  cam.snapTo({ center: () => ({ x: 2560, y: 2304 }) }, view);
  assert.equal(cam.x, 2560 - 5120 / 2);
  assert.equal(cam.y, 2304 - 2880 / 2);
});

check('Camera.snapTo accepts a plain {x, y} target as well as a .center() entity', () => {
  const { Camera } = cameraModule;
  const view = { logicalWidth: 1280, logicalHeight: 720 };
  const cam = new Camera(); // no bounds => clamp is a no-op, so framing is exact
  cam.snapTo({ x: 1000, y: 800 }, view);
  assert.equal(cam.x, 1000 - 640);
  assert.equal(cam.y, 800 - 360);
  // The same call with an entity keeps working: `.center()` wins when present.
  cam.snapTo({ center: () => ({ x: 1000, y: 800 }) }, view);
  assert.equal(cam.x, 360);
  assert.equal(cam.y, 440);
});

check('Camera.follow eases toward the target, clamps, and refreshes shake offsets', () => {
  const { Camera } = cameraModule;
  const view = { logicalWidth: 1280, logicalHeight: 720 };
  const cam = new Camera({ defaultBounds: { width: 4000, height: 4000 } });
  // Four seconds of follow from the corner settles on the target top-left (2000 - 640/360).
  for (let i = 0; i < 240; i += 1) cam.follow({ x: 2000, y: 2000 }, view, 1 / 60);
  assert.ok(Math.abs(cam.x - 1360) < 1, `x settled near 1360 (got ${cam.x})`);
  assert.ok(Math.abs(cam.y - 1640) < 1, `y settled near 1640 (got ${cam.y})`);
  // One step from rest moves partway — never past — the target.
  const slow = new Camera();
  slow.follow({ x: 1000, y: 1000 }, view, 1 / 60, 6.5);
  assert.ok(slow.x > 0 && slow.x < 1000 - 640, 'one eased step stays between start and target');
  // Bounds still bite mid-flight: a target beyond the edge clamps the camera.
  const edge = new Camera({ defaultBounds: { width: 2000, height: 2000 } });
  edge.follow({ x: 1990, y: 1990 }, view, 1, 1000); // huge rate*dt => effectively this step
  assert.equal(edge.x, 2000 - 1280);
  assert.equal(edge.y, 2000 - 720);
  // Shake: follow refreshes the offsets, so the renderer picks the jitter up. Stubbed random
  // keeps the assertion deterministic (round(0.4 * 100) = 40 on both axes).
  const shaken = new Camera();
  shaken.shake = 100;
  const origRandom = Math.random;
  Math.random = () => 0.9;
  try {
    shaken.follow({ x: 0, y: 0 }, view, 1 / 60);
  } finally {
    Math.random = origRandom;
  }
  assert.equal(shaken.offsetX, 40);
  assert.equal(shaken.offsetY, 40);
  // A drained shake zeroes the offsets again.
  shaken.shake = 0;
  shaken.follow({ x: 0, y: 0 }, view, 1 / 60);
  assert.equal(shaken.offsetX, 0);
  assert.equal(shaken.offsetY, 0);
});

check('the engine Particles pool is fixed-capacity, retires on ttl, and clears', () => {
  const { Particles } = particlesModule;
  const pool = new Particles(4);
  assert.equal(pool.items.length, 4);
  pool.spawn({ x: 1, color: '#ff0000' });
  pool.spawn({ x: 2, color: '#00ff00' });
  pool.spawn({ x: 3, color: '#0000ff' });
  pool.spawn({ x: 4, color: '#ffffff' });
  assert.equal(pool.cursor, 0, 'a full pool wrapped the cursor');
  pool.spawn({ x: 5, color: '#123456' });
  assert.equal(pool.items.length, 4, 'the pool never grows past capacity');
  assert.ok(pool.items.every((p) => p.alive), 'every slot stays alive');
  assert.equal(pool.items[0].x, 5, 'the wrap-around cursor overwrote the oldest slot');
  // Default ttl is 0.5 s: one 0.5 s step retires everything.
  pool.update(0.5);
  assert.ok(pool.items.every((p) => !p.alive), 'ttl retirement works');
  const cursorBefore = pool.cursor;
  pool.burst(10, 10, '#fff', 3);
  assert.equal(pool.cursor, (cursorBefore + 3) % 4, 'burst advanced the wrap-around cursor');
  assert.ok(
    pool.items.slice(cursorBefore, cursorBefore + 3).every((p) => p.alive && p.gravity === 120),
    'burst spawns carry the demo gravity',
  );
  pool.clear();
  assert.ok(pool.items.every((p) => !p.alive), 'clear() retires every particle');
});

check('the engine math helpers are pure and deterministic', () => {
  const { clamp, clamp01, smoothing, makeRandom } = mathModule;
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(clamp01(1.5), 1);
  assert.equal(clamp01(-0.5), 0);
  assert.equal(smoothing(10, 0), 0, 'zero dt is zero progress');
  const sequence = (seed) => {
    const next = makeRandom(seed);
    return [next(), next(), next()];
  };
  assert.deepEqual(sequence(42), sequence(42), 'the same seed reproduces the sequence');
  assert.notDeepEqual(sequence(42), sequence(43), 'different seeds diverge');
});

check('beginHud pins the transform to dpr; panel and drawBar draw plain rects', () => {
  const { beginHud, panel, drawBar } = hudHelpersModule;
  const ctx = makeCtx(makeCanvas());
  const hud = beginHud(ctx, { view: { dpr: 2, cssWidth: 800, cssHeight: 600 } });
  assert.deepEqual(
    { w: hud.w, h: hud.h, scale: hud.scale, dpr: hud.dpr },
    { w: 800, h: 600, scale: 2, dpr: 2 },
  );
  assert.deepEqual(ctx.calls.setTransform.at(-1), [2, 0, 0, 2, 0, 0], 'pinned to dpr, not the zoom');
  hud.restore();
  panel(ctx, 10, 10, 100, 50);
  assert.equal(ctx.strokeStyle, 'rgba(160, 140, 110, 0.35)', 'panel keeps the demo palette');
  drawBar(ctx, 0, 0, 100, 10, 0.5, '#fff');
  assert.deepEqual(ctx.calls.fillRect.at(-2), [0, 0, 100, 10], 'track behind the fill');
  assert.deepEqual(ctx.calls.fillRect.at(-1), [0, 0, 50, 10], 'half-full fill');
  assert.deepEqual(ctx.calls.strokeRect.at(-1), [0.5, 0.5, 99, 9]);
});

check('errorTitle defaults from the title, and an explicit override wins', () => {
  const plain = new GameEngine(makeCanvas());
  assert.equal(plain.errorTitle, 'FATAL ERROR', 'no title => the generic line');
  const titled = new GameEngine(makeCanvas(), { title: 'Demo Farm' });
  assert.equal(titled.errorTitle, 'Demo Farm: fatal error', 'the title feeds the default line');
  const custom = new GameEngine(makeCanvas(), { title: 'Demo Farm', errorTitle: 'Custom halt line' });
  assert.equal(custom.errorTitle, 'Custom halt line', 'an explicit errorTitle wins');
  for (const engine of [plain, titled, custom]) engine.destroy();
});

check('the built-in error screen prints the errorTitle', () => {
  const engine = makeEngine({ fixedTimestepMs: 0, stopOnError: true });
  engine.addSystem({ id: 'Bomb', update: () => { throw new Error('fatal'); } });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1, 16);
  assert.equal(engine.gameMode, GameEngine.GameMode.Error);
  const texts = engine.canvas.getContext('2d').calls.fillText.map((call) => call[0]);
  assert.ok(texts.includes('FATAL ERROR'), `error screen text: ${texts.join(' | ')}`);
});

check('onDrawError replaces the built-in screen and the engine still halts', () => {
  let drawn = 0;
  const engine = makeEngine({
    fixedTimestepMs: 0,
    stopOnError: true,
    onDrawError: (eng, ctx) => {
      drawn++;
      ctx.fillText('custom halt', 0, 0);
    },
  });
  engine.addSystem({ id: 'Bomb', update: () => { throw new Error('fatal'); } });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 1, 16);
  assert.equal(engine.gameMode, GameEngine.GameMode.Error);
  assert.equal(engine.running, false, 'the engine still halts on error');
  assert.ok(drawn >= 1, 'the game-supplied screen ran instead of the built-in one');
  const texts = engine.canvas.getContext('2d').calls.fillText.map((call) => call[0]);
  assert.ok(texts.includes('custom halt'), 'the hook drew its own text');
  assert.ok(!texts.includes('FATAL ERROR'), 'the built-in title was skipped');
});

check('onDrawFps replaces the built-in overlay when showFps is on', () => {
  let drawn = 0;
  const engine = makeEngine({ showFps: true, onDrawFps: () => drawn++ });
  engine.start(GameEngine.GameMode.Playing);
  drive(engine, 2);
  assert.ok(drawn >= 2, `the hook ran every frame (${drawn} draws)`);
  assert.equal(engine.running, true, 'a showFps engine keeps running');
});

// ---------------------------------------------------------------------------
// Milestone 2: the lighting modules — clock math, lantern bag, light registry, safety query
// ---------------------------------------------------------------------------

check('the HollowClock arithmetic pins the day: phases, darkness, midnight and the 2:00 AM wrap', () => {
  const {
    DAY_START_MINUTE, DAY_END_MINUTE, AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, MIDNIGHT_MINUTE,
    SECONDS_PER_DAY, DAY_MINUTES, minutesPerSecond, NIGHT_BURN_MINUTES, NIGHT_DARKNESS,
    phaseAt, isCurfew, isNight, isMidnightSurge, darknessAt, realSecondsAt, formatMinute,
  } = hollowClockModule;

  // The day's frame: 6:00 AM to 2:00 AM — 1200 in-game minutes over 600 real seconds, two minutes
  // per second. The thresholds are absolute minutes; each one opens ON the minute, not before it.
  assert.deepEqual([DAY_START_MINUTE, DAY_END_MINUTE], [360, 1560]);
  assert.deepEqual([AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, MIDNIGHT_MINUTE], [960, 1080, 1170, 1440]);
  assert.equal(DAY_MINUTES, 1200);
  assert.equal(SECONDS_PER_DAY, 600);
  assert.equal(minutesPerSecond, 2);
  assert.equal(NIGHT_BURN_MINUTES, 390, '19:30 -> 2:00 is the lantern\'s one-night budget');

  // Phase boundaries: day -> amber at 16:00, amber -> dusk (curfew) at 18:00, dusk -> night at 19:30.
  assert.equal(phaseAt(360), 'day');
  assert.equal(phaseAt(959), 'day');
  assert.equal(phaseAt(960), 'amber');
  assert.equal(phaseAt(1079), 'amber');
  assert.equal(phaseAt(1080), 'dusk');
  assert.equal(phaseAt(1169), 'dusk');
  assert.equal(phaseAt(1170), 'night');
  assert.equal(phaseAt(1560), 'night');

  // Curfew and night are the same edges the door lock and the lantern read; the surge is derived.
  assert.deepEqual([isCurfew(1079), isCurfew(1080)], [false, true]);
  assert.deepEqual([isNight(1169), isNight(1170)], [false, true]);
  assert.deepEqual([isMidnightSurge(1439), isMidnightSurge(1440)], [false, true]);

  // Darkness: flat zero until the bell, ramping to NIGHT_DARKNESS across curfew -> nightfall.
  assert.equal(darknessAt(959), 0);
  assert.equal(darknessAt(1080), 0);
  assert.ok(Math.abs(darknessAt(1125) - 0.41) < 1e-9, 'halfway between bell and nightfall is half the dark');
  assert.equal(NIGHT_DARKNESS, 0.82);
  assert.equal(darknessAt(1170), NIGHT_DARKNESS);
  assert.equal(darknessAt(1560), NIGHT_DARKNESS);

  // Real-second marks: dawn is 0, nightfall 405s, pass-out the full 600s day.
  assert.equal(realSecondsAt(360), 0);
  assert.equal(realSecondsAt(1170), 405);
  assert.equal(realSecondsAt(1560), 600);

  // The format wraps past midnight: 1560 (26:00) renders as "2:00 AM", midnight as "12:00 AM".
  assert.equal(formatMinute(360), '6:00 AM');
  assert.equal(formatMinute(1080), '6:00 PM');
  assert.equal(formatMinute(1350), '10:30 PM');
  assert.equal(formatMinute(1440), '12:00 AM');
  assert.equal(formatMinute(1560), '2:00 AM');
});

check('the lantern bag: burn, toggle, the nightfall auto-light latch, refill and tiers', () => {
  const {
    LANTERN_MAX_FUEL, LANTERN_NIGHT_BURN, FUEL_PER_MINUTE, OIL_REFILL,
    createLantern, tickLantern, toggleLantern, maybeAutoOn, refillLantern,
    lanternTier, lanternRadius, lanternRepels,
  } = lanternModule;
  const { NIGHTFALL_MINUTE, DAY_END_MINUTE } = hollowClockModule;

  assert.equal(LANTERN_MAX_FUEL, 100);
  assert.equal(LANTERN_NIGHT_BURN, 390);
  assert.equal(FUEL_PER_MINUTE, 100 / 390);
  assert.equal(OIL_REFILL, 50);

  // The fresh bag: full, dark, latch not fired.
  assert.deepEqual(createLantern(), { fuel: 100, isOn: false, autoOnFiredToday: false });

  // Burn: only while lit and fueled. A dark lantern never burns; a lit one burns every minute.
  const dark = createLantern();
  assert.equal(tickLantern(dark, 390), 100, 'a dark lantern burns nothing');
  const lit = createLantern();
  lit.isOn = true;
  assert.equal(tickLantern(lit, 39), 90, '39 minutes burn exactly 10 fuel'); // 39 * 100/390 = 10
  assert.equal(tickLantern(lit, -5), 90, 'a negative delta burns nothing');
  assert.equal(tickLantern(lit, 0), 90, 'a zero delta burns nothing');

  // One full night: 390 minutes drains the tank to (essentially) zero, never below. The float
  // residual is ~1.4e-14, not exact 0 — the clamp keeps it honest from there.
  const night = createLantern();
  night.isOn = true;
  const left = tickLantern(night, DAY_END_MINUTE - NIGHTFALL_MINUTE);
  assert.ok(left >= 0 && left < 1e-9, `a full night must empty the tank (left ${left})`);
  assert.equal(tickLantern(night, 60), 0, 'an empty lantern stays at zero');

  // Toggle: flips and reports the new state; an empty lantern may still be toggled on.
  const toggle = createLantern();
  assert.equal(toggleLantern(toggle), true);
  assert.equal(toggleLantern(toggle), false);
  const empty = createLantern();
  empty.fuel = 0;
  assert.equal(toggleLantern(empty), true, 'an empty lantern still toggles (the dim aura)');

  // The auto-light latch: once per day, at nightfall, only with fuel.
  const auto = createLantern();
  assert.equal(maybeAutoOn(auto, NIGHTFALL_MINUTE - 1), false, 'no auto-light before nightfall');
  assert.equal(maybeAutoOn(auto, NIGHTFALL_MINUTE), true, 'nightfall lights it once');
  assert.deepEqual({ on: auto.isOn, fired: auto.autoOnFiredToday }, { on: true, fired: true });
  assert.equal(maybeAutoOn(auto, NIGHTFALL_MINUTE + 60), false, 'the latch fires once per day');
  // ADVANCE_DAY snuffs the flame AND clears the latch (a lantern still lit at 2:00 AM must not
  // burn through the new day), so the next night re-fires from a dark bag.
  auto.isOn = false;
  auto.autoOnFiredToday = false;
  assert.equal(maybeAutoOn(auto, NIGHTFALL_MINUTE), true, 'the next night re-fires it');

  // A lantern the player lit by hand before nightfall consumes the latch silently: it is spent
  // (no re-fire tonight), but the call answers false — nothing went from dark to lit on this tick,
  // so the shell's "lights itself" toast must not name it.
  const hand = createLantern();
  hand.isOn = true;
  assert.equal(maybeAutoOn(hand, NIGHTFALL_MINUTE), false, 'a hand-lit lantern is not lit "itself"');
  assert.equal(hand.autoOnFiredToday, true, 'the latch is still consumed');
  assert.equal(maybeAutoOn(hand, NIGHTFALL_MINUTE + 60), false, 'and it does not re-fire');

  const dry = createLantern();
  dry.fuel = 0;
  assert.equal(maybeAutoOn(dry, NIGHTFALL_MINUTE), false, 'an empty lantern never auto-lights');
  assert.equal(dry.isOn, false);

  // Refill: oil adds 50 up to the cap; a full tank refuses with the toast the shell shows.
  const half = createLantern();
  half.fuel = 40;
  assert.deepEqual(refillLantern(half), { ok: true, added: 50 });
  assert.equal(half.fuel, 90);
  assert.deepEqual(refillLantern(half), { ok: true, added: 10 }, 'the top-up clamps at the cap');
  assert.equal(half.fuel, 100);
  assert.deepEqual(refillLantern(half), { ok: false, added: 0, reason: 'The lantern is already full.' });

  // Tiers: steady >= 25, flicker 1..24, dim 0 — and only the dim aura fails to repel.
  assert.equal(lanternTier({ fuel: 100 }), 'steady');
  assert.equal(lanternTier({ fuel: 25 }), 'steady');
  assert.equal(lanternTier({ fuel: 24 }), 'flicker');
  assert.equal(lanternTier({ fuel: 1 }), 'flicker');
  assert.equal(lanternTier({ fuel: 0 }), 'dim');
  assert.deepEqual([lanternRadius({ fuel: 25 }), lanternRadius({ fuel: 24 }), lanternRadius({ fuel: 0 })], [3.5, 2.0, 1.0]);
  assert.deepEqual([lanternRepels({ fuel: 25 }), lanternRepels({ fuel: 24 }), lanternRepels({ fuel: 0 })], [true, true, false]);
});

check('placeLight: a ward post is hard, permanent and repels', () => {
  const { createLightRegistry, placeLight, tickPlacedLights } = lightRegistryModule;
  const registry = createLightRegistry();

  const ward = placeLight(registry, { locationKey: 'Homestead', x: 24, y: 11, kind: 'ward' });
  assert.ok(ward != null, 'the ward must place');
  assert.equal(ward.tier, 'hard');
  assert.equal(ward.radius, 5.5);
  assert.equal(ward.repels, true);
  assert.equal(ward.placed, true);
  assert.equal(ward.nightsLeft, undefined, 'a ward has no nights — it is permanent');
  assert.equal(ward.id, 'Homestead|ward|24|11|placed');

  // Permanent: the ADVANCE_DAY tick never decrements or drops it, however many nights pass.
  for (let night = 0; night < 5; night++) {
    assert.equal(tickPlacedLights(registry), 0, `night ${night + 1} must not burn the ward`);
  }
  assert.equal(registry.lights.length, 1, 'the ward outlives every night');
  assert.equal(registry.lights[0].nightsLeft, undefined);

  // An unknown kind is refused outright — nothing lands in the registry.
  assert.equal(placeLight(registry, { locationKey: 'Homestead', x: 1, y: 1, kind: 'bonfire' }), null);
  assert.equal(registry.lights.length, 1);

  // A repeat placement on an occupied tile returns the existing light — the KeyH/KeyG hotkeys
  // read this, so a second press can never stack a duplicate ward or waste a torch on a tile
  // that is already lit.
  const twice = placeLight(registry, { locationKey: 'Homestead', x: 24, y: 11, kind: 'ward' });
  assert.equal(twice, ward, 'the duplicate placement returns the existing ward');
  assert.equal(registry.lights.length, 1, 'no duplicate ward stacks');

  // Only the two player-placeable kinds land: statics are world furniture (seedStaticLight) and
  // the lantern rides the bag — neither is a placeable kind, whatever the registry knows.
  assert.equal(placeLight(registry, { locationKey: 'Homestead', x: 2, y: 2, kind: 'beacon' }), null, 'a static kind is not placeable');
  assert.equal(placeLight(registry, { locationKey: 'Homestead', x: 2, y: 2, kind: 'lantern' }), null, 'the lantern is not placeable');
  assert.equal(registry.lights.length, 1);
});

check('the registry: torches burn two nights, statics re-seed idempotently, shaft lights prune', () => {
  const {
    TORCH_NIGHTS, createLightRegistry, placeLight, tickPlacedLights,
    seedStaticLight, pruneMineShaftLights, serializePlacedLights, importPlacedLights,
  } = lightRegistryModule;

  assert.equal(TORCH_NIGHTS, 2);
  const registry = createLightRegistry();

  // A torch: small tier, 3.0 tiles, two nights on placement — then one night per ADVANCE_DAY.
  const torch = placeLight(registry, { locationKey: 'Crossroads', x: 22, y: 15, kind: 'torch' });
  assert.equal(torch.tier, 'small');
  assert.equal(torch.radius, 3.0);
  assert.equal(torch.repels, true);
  assert.equal(torch.nightsLeft, 2);
  assert.equal(tickPlacedLights(registry), 0, 'the first night leaves one');
  assert.equal(torch.nightsLeft, 1);
  assert.equal(tickPlacedLights(registry), 1, 'the second night burns it out');
  assert.equal(registry.lights.length, 0, 'a burned torch leaves the registry');

  // Statics are world furniture: re-seeding the same light twice is one light, never a duplicate.
  const beacon = seedStaticLight(registry, 'Homestead', 12, 31, 'beacon', 7.5);
  const again = seedStaticLight(registry, 'Homestead', 12, 31, 'beacon', 7.5);
  assert.equal(beacon, again, 'the re-seed returns the existing light');
  assert.equal(registry.lights.length, 1, 'a double seed cannot duplicate');
  assert.equal(beacon.tier, 'absolute');
  assert.equal(beacon.radius, 7.5);
  assert.equal(beacon.placed, false);
  assert.equal(seedStaticLight(registry, 'Homestead', 0, 0, 'bonfire'), null, 'an unknown kind seeds nothing');
  assert.equal(tickPlacedLights(registry), 0, 'the nightly tick never touches statics');
  assert.equal(registry.lights.length, 1);

  // Shaft lights are cache-only: the prune drops every UndergroundMine row and counts them.
  placeLight(registry, { locationKey: 'UndergroundMine7', x: 5, y: 9, kind: 'torch' });
  placeLight(registry, { locationKey: 'UndergroundMine12', x: 3, y: 4, kind: 'ward' });
  placeLight(registry, { locationKey: 'DeepWoods', x: 41, y: 33, kind: 'torch' });
  assert.equal(pruneMineShaftLights(registry), 2, 'both shaft lights prune');
  assert.ok(registry.lights.every((l) => !/^UndergroundMine\d+$/.test(l.locationKey)));
  assert.equal(registry.lights.length, 2, 'the static and the outdoor torch stay');

  // Serialize keeps placed rows only (the statics are re-seeded, never stored); the torch row
  // carries nightsLeft, the ward row does not. Import rebuilds and skips junk rows.
  const rows = serializePlacedLights(registry);
  assert.equal(rows.length, 1, 'only the placed DeepWoods torch serializes');
  assert.deepEqual(rows[0], { locationKey: 'DeepWoods', x: 41, y: 33, kind: 'torch', nightsLeft: 2 });
  const fresh = createLightRegistry();
  assert.equal(importPlacedLights(fresh, rows), 1);
  assert.equal(fresh.lights[0].nightsLeft, 2, 'the imported torch keeps its nights');
  assert.equal(
    importPlacedLights(fresh, [
      null,
      { locationKey: 42, x: 1, y: 1, kind: 'torch' },      // non-string key
      { locationKey: 'Farm', x: NaN, y: 1, kind: 'torch' }, // non-finite coords
      { locationKey: 'Farm', x: 1, y: 1, kind: 'bonfire' }, // unknown kind
      { locationKey: 'Farm', x: 2, y: 1, kind: 'torch', nightsLeft: 'two' }, // corrupt nights
      { locationKey: 'Farm', x: 3, y: 1, kind: 'torch', nightsLeft: 0 },     // spent torch
      { locationKey: 'Farm', x: 4, y: 1, kind: 'torch', nightsLeft: NaN },   // NaN nights never expire — refused
    ]),
    0,
    'malformed rows are skipped',
  );
  assert.equal(fresh.lights.length, 1, 'the junk rows never landed');
});

check('getSafetyState: one safety answer for the badge and the monsters — day needs none, dark and night need cover', () => {
  const { createLightRegistry, placeLight, seedStaticLight, getSafetyState } = lightRegistryModule;
  const registry = createLightRegistry();
  const DAY = 900;   // 15:00 — the golden hour, still day
  const NIGHT = 1200; // 20:00 — past nightfall

  // Outdoors in daylight: safe with no light at all.
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: DAY }), { safe: true, tier: 'none' });

  // Nightfall outdoors with nothing: Exposed.
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: NIGHT }), { safe: false, tier: 'none' });

  // The Mine is dark at every hour — noon included — so it needs cover like the night.
  assert.deepEqual(getSafetyState(registry, 'Mine', 14, 3, { minute: DAY, dark: true }), { safe: false, tier: 'none' });

  // A non-dark interior is shelter at any hour: safe without a light. The shell passes the
  // location's `isOutdoors === false` answer as `indoor`; the same query without it reads as
  // outdoors and would be Exposed.
  assert.deepEqual(getSafetyState(registry, 'Farmhouse', 5, 5, { minute: NIGHT, indoor: true }), { safe: true, tier: 'none' });

  // The lit lantern is cover: soft tier, safe at night and in the Mine alike. The dynamic light
  // carries its tier like any registry light ('soft' — the lantern's safety tier).
  const lantern = { x: 23, y: 14, radius: 3.5, repels: true, tier: 'soft' };
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: NIGHT, lantern }), { safe: true, tier: 'soft' });
  assert.deepEqual(getSafetyState(registry, 'Mine', 23, 14, { minute: DAY, dark: true, lantern }), { safe: true, tier: 'soft' });

  // The dim empty aura is NOT cover — `repels: false` excludes it from the query entirely.
  const dim = { x: 23, y: 14, radius: 1.0, repels: false, tier: 'soft' };
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: NIGHT, lantern: dim }), { safe: false, tier: 'none' });

  // Coverage is a distance test: a light 3 tiles away with radius 3.5 covers; 4 tiles does not.
  assert.equal(getSafetyState(registry, 'Homestead', 26, 14, { minute: NIGHT, lantern }).tier, 'soft');
  assert.equal(getSafetyState(registry, 'Homestead', 27, 14, { minute: NIGHT, lantern }).tier, 'none');

  // Strongest covering light wins: ward (hard) over lantern (soft), beacon (absolute) over ward.
  placeLight(registry, { locationKey: 'Homestead', x: 23, y: 14, kind: 'ward' });
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: NIGHT, lantern }), { safe: true, tier: 'hard' });
  seedStaticLight(registry, 'Homestead', 23, 14, 'beacon', 7.5);
  assert.deepEqual(getSafetyState(registry, 'Homestead', 23, 14, { minute: NIGHT, lantern }), { safe: true, tier: 'absolute' });
});

check('the night session: the 18:00 curfew locks the town doors, bypassCurfew re-dispatches, ADVANCE_DAY ages the lights', () => {
  const { placeLight } = lightRegistryModule;
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };

  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { world, player, session } = game;
    // startGame() started the loop before this check could claim it, so restart under this token.
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);

    // The clock lives on the FarmWorld; the curfew gate reads it off the farmer (`farmer.world.clock`).
    assert.equal(typeof player.world.clock, 'number', 'the farmer must carry the world clock');
    assert.ok(session.state.night != null, 'the session must carry the night bag');

    const refused = [];
    // `onEvent` is the subscribe API (it hands back an unsubscribe); this session is the check's
    // own and is discarded with it, so the listener needs no teardown.
    session.onEvent((event) => {
      if (event.type === 'WARP_REFUSED') refused.push(event);
    });

    // Before the bell (17:59): the Forge door is open.
    world.clock = 1079;
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Forge', x: 5, y: 5 }), true, '17:59 must not lock the door');
    assert.equal(refused.length, 0);
    assert.equal(session.activeLocationKey, 'Forge');

    // The bell rings (18:00): the four town interiors lock — no move, no switch, a WARP_REFUSED each.
    world.clock = 1080;
    for (const key of ['Forge', 'Apothecary', 'Diner', 'Watchtower']) {
      const before = session.activeLocationKey;
      assert.equal(session.dispatch({ type: 'WARP_LOCATION', key, x: 5, y: 5 }), false, `18:00 must lock the ${key} door`);
      assert.equal(session.activeLocationKey, before, `the refused ${key} warp must not switch locations`);
    }
    assert.equal(refused.length, 4);
    assert.ok(refused.every((e) => e.reason === 'curfew' && e.minute === 1080));
    assert.deepEqual(refused.map((e) => e.key), ['Forge', 'Apothecary', 'Diner', 'Watchtower']);

    // The farmhouse is never locked, and neither are the outdoor zones or the Mine.
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Farmhouse', x: 5, y: 5 }), true, 'the farmhouse door stays open past curfew');
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 34, y: 19 }), true, 'the outdoors never lock');
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Mine', x: 14, y: 3 }), true, 'the Mine never locks');

    // bypassCurfew: the serializer's load-time re-dispatch walks through a locked door.
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Forge', x: 5, y: 5, bypassCurfew: true }), true, 'bypassCurfew must skip the gate');
    assert.equal(session.activeLocationKey, 'Forge');
    assert.equal(refused.length, 4, 'the bypass warp emits no refusal');

    // Dawn unlocks everything again — the clock's own answer, no stored flag to clear.
    world.clock = 360;
    assert.equal(session.dispatch({ type: 'WARP_LOCATION', key: 'Apothecary', x: 5, y: 5 }), true, 'dawn reopens the town');

    // ---- ADVANCE_DAY ages the night state ------------------------------------
    const night = session.state.night;
    night.lantern.isOn = true;
    night.lantern.autoOnFiredToday = true;
    const fuelAtRollover = night.lantern.fuel;
    placeLight(night.lightRegistry, { locationKey: 'Overworld', x: 34, y: 19, kind: 'torch' });
    placeLight(night.lightRegistry, { locationKey: 'Overworld', x: 30, y: 26, kind: 'ward' });
    placeLight(night.lightRegistry, { locationKey: 'UndergroundMine3', x: 2, y: 2, kind: 'torch' });

    session.dispatch({ type: 'ADVANCE_DAY' });

    // The Overworld torch aged exactly one night; the ward is untouched; the shaft torch went with
    // the shaft; the auto-light latch cleared for tomorrow. The fuel is NOT consumed by the rollover
    // — it burns with elapsed minutes, not with the day.
    const overworldTorches = night.lightRegistry.lights.filter((l) => l.locationKey === 'Overworld' && l.kind === 'torch');
    assert.equal(overworldTorches.length, 1, 'the aged torch stays');
    assert.equal(overworldTorches[0].nightsLeft, 1, 'the torch aged exactly one night');
    assert.ok(night.lightRegistry.lights.some((l) => l.kind === 'ward'), 'the ward survives the night');
    assert.ok(!night.lightRegistry.lights.some((l) => /^UndergroundMine\d+$/.test(l.locationKey)), 'shaft lights prune on the day roll');
    assert.equal(night.lantern.autoOnFiredToday, false, 'the auto-light latch cleared for tomorrow');
    // The flame dies at the rollover: a lantern still lit at 2:00 AM (or slept on after nightfall)
    // must not burn through the new day — `tickLantern` spends fuel every tick it is lit.
    assert.equal(night.lantern.isOn, false, 'the rollover snuffs a still-lit lantern');
    assert.equal(night.lantern.fuel, fuelAtRollover, 'the rollover does not burn fuel');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Milestone 8: Night 2+ raids spawn in a 10-24 tile ring around the farmer on the unified Overworld', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { world, player, session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(session.activeLocationKey, 'Overworld');
    const loc = session.activeLocation;
    // Day 4 (a clear night — Day 3 is an M10 Fog Night), intro closed, no beacon lit: the standard
    // outdoor raid is allowed on the Overworld with its three-monster cap.
    session.state.daysPlayed = 4;
    session.state.progression.day1IntroDone = true;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    // Force the dusk -> night phase edge: one tick at dusk, then the tick that crosses nightfall.
    world.clock = hollowClockModule.NIGHTFALL_MINUTE - 1;
    drive(engine, 1);
    world.clock = hollowClockModule.NIGHTFALL_MINUTE;
    drive(engine, 1);

    const raid = loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true);
    assert.ok(raid.length >= 1, `expected the Night 2+ raid to spawn, got ${raid.length} monsters`);
    assert.ok(raid.length <= 3, 'the raid is capped at three');
    const px = player.tilePoint.x;
    const py = player.tilePoint.y;
    for (const monster of raid) {
      const tx = monster.tilePoint.x;
      const ty = monster.tilePoint.y;
      const dist = Math.hypot(tx - px, ty - py);
      assert.ok(dist >= 9.4, `raid monster at (${tx},${ty}) is ${dist.toFixed(1)} tiles away — inside the 10-tile ring`);
      assert.ok(dist <= 24.6, `raid monster at (${tx},${ty}) is ${dist.toFixed(1)} tiles away — beyond the 24-tile ring`);
      assert.ok(tx >= 0 && ty >= 0 && tx < loc.width && ty < loc.height, 'raid monster stays on the map');
    }
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('entering the Diner keeps the farmer inside even when Down is held — no enter/exit loop', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { player, session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    // Stand on the Diner's landing tile (61,58) facing DOWN, one step north of its door (61,59):
    // the Diner's door is on the building's NORTH face, so walking into it holds Down.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 61, y: 58, facing: 2 });
    drive(engine, 1);
    assert.equal(session.activeLocationKey, 'Overworld');
    // Walk down into the Diner with the key held: the held Down is swallowed on arrival, so the
    // farmer stops at the arrival tile (7,7) instead of walking back out through the bottom door.
    keys.down('KeyS');
    let entered = -1;
    const trace = [];
    for (let i = 0; i < 90; i++) {
      drive(engine, 1);
      trace.push(session.activeLocationKey);
      if (entered < 0 && session.activeLocationKey === 'Diner') entered = i;
    }
    assert.ok(entered >= 0, 'holding Down from the Diner landing must walk in through the door');
    assert.deepEqual({ x: player.tilePoint.x, y: player.tilePoint.y }, { x: 7, y: 7 }, 'the farmer stops two tiles inside the Diner door');
    for (let i = entered; i < trace.length; i++) {
      assert.equal(trace[i], 'Diner', `tick ${i}: the farmer must stay inside the Diner while Down is held (got ${trace[i]})`);
    }
    // Releasing and pressing Down again walks back out to the landing (61,58) and stops there —
    // held Down does not bounce straight back into the door.
    keys.up('KeyS');
    drive(engine, 3);
    keys.down('KeyS');
    let exited = -1;
    const exitTrace = [];
    for (let i = 0; i < 140; i++) {
      drive(engine, 1);
      exitTrace.push(session.activeLocationKey);
      if (exited < 0 && session.activeLocationKey === 'Overworld') exited = i;
    }
    assert.ok(exited >= 0, 'a fresh Down press inside must walk out through the Diner door');
    assert.deepEqual({ x: player.tilePoint.x, y: player.tilePoint.y }, { x: 61, y: 58 }, 'the exit lands on the landing tile north of the Diner door');
    for (let i = exited; i < exitTrace.length; i++) {
      assert.equal(exitTrace[i], 'Overworld', `tick ${i}: the farmer must stay outside while Down is held (got ${exitTrace[i]})`);
    }
    keys.up('KeyS');
    drive(engine, 2);
  } finally {
    keys.up('KeyS');
    keys.up('KeyW');
    keys.up('KeyA');
    keys.up('KeyD');
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('HUD: an empty hand reads Empty hand, the objective and toast wrap in full, and the porch chest fills the chip', () => {
  // 430 CSS px wide — a large phone: the full (non-compact, narrow) panel branch, which is the one
  // whose carried/mine row used to overprint and whose toast used to ellipsize.
  const canvas = makeCanvas({ parentWidth: 430, parentHeight: 900 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { player, session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 3);
    const uiCtx = engine._bufferSurfaces.get('ui').ctx;
    const frameTexts = () => {
      uiCtx.calls.fillText.length = 0;
      drive(engine, 1);
      return uiCtx.calls.fillText.map((c) => String(c[0]));
    };
    // A fresh run is empty-handed: the hand chip must say so instead of repeating the stale 'Hoe'.
    let texts = frameTexts();
    assert.ok(
      texts.includes('Empty hand'),
      `a fresh run must read Empty hand, got chip ${texts.filter((t) => /Hoe|Empty/.test(t)).join(' / ')}`,
    );
    assert.equal(texts.includes('Hoe'), false, 'an empty hand must not print Hoe');
    // The phone-width objective wraps onto a second line instead of ellipsizing: the two drawn
    // lines add up to the full beat-1 instruction.
    const objIdx = texts.findIndex((t) => t.startsWith('objective: '));
    assert.ok(objIdx >= 0, 'the HUD must draw the objective line');
    const firstLine = texts[objIdx];
    assert.ok(!firstLine.includes('…'), 'the objective must wrap, not ellipsize');
    const fullObjective = 'objective: The highway is down. Find Vance at the Crash Site - past the fallen tree.';
    assert.equal(
      `${firstLine} ${texts[objIdx + 1]}`.replace(/\s+/g, ' ').trim(),
      fullObjective,
      'the wrapped lines must spell out the whole objective',
    );
    assert.ok(firstLine.length < fullObjective.length, 'the objective really wrapped onto a second line');
    // Open the porch chest (stand on the apron west of it, facing left): the gear lands and the
    // chip flips from Empty hand to the held Hoe.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 27, y: 14, facing: 3 });
    drive(engine, 1);
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 2);
    assert.equal(session.state.progression.starterChestClaimed, true, 'the porch chest must grant the starter gear');
    assert.equal(player.items.items[0]?.name, 'Hoe');
    texts = frameTexts();
    assert.ok(texts.includes('Hoe'), 'after the chest the hand chip names the held Hoe');
    assert.equal(texts.includes('Empty hand'), false, 'the empty-hand chip is gone once the chest is open');
    // The carried / mine row must never overprint on the 232px panel (the fake ctx measures 7px per
    // character): with a held item the " · Nx Name" parenthetical is dropped first, and the two
    // cells plus a 10px gap fit inside the panel's 212px inner width.
    const carriedText = texts.find((t) => t.startsWith('carrying '));
    const rightText = texts.find((t) => t.startsWith('mine · deepest ') || t.startsWith('bin '));
    assert.ok(carriedText && rightText, 'the panel must draw both the carried and the mine/bin cells');
    assert.ok(
      carriedText.length * 7 + 10 + rightText.length * 7 <= 212,
      `the carried row overprints: "${carriedText}" + "${rightText}" needs ${carriedText.length * 7 + 10 + rightText.length * 7}px of 212`,
    );
    // A long toast wraps onto extra lines in full instead of ending in an ellipsis.
    game.state.toast = 'The Ghost-Caps are pale and dormant - they only fruit after dark.';
    game.state.toastLife = 2;
    texts = frameTexts();
    const toastIdx = texts.findIndex((t) => t.startsWith('The Ghost-Caps'));
    assert.ok(toastIdx >= 0, 'the toast must be drawn');
    const toastFirst = texts[toastIdx];
    assert.ok(!toastFirst.includes('…'), 'the toast must wrap, not ellipsize');
    const toastSecond = texts[toastIdx + 1];
    assert.equal(
      `${toastFirst} ${toastSecond}`.replace(/\s+/g, ' ').trim(),
      game.state.toast,
      'the wrapped toast lines must spell out the whole sentence',
    );
    assert.ok(toastFirst.length < game.state.toast.length, 'the toast really wrapped onto a second line');
  } finally {
    keys.up('KeyX');
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Day-1 beat 1: Vance waits at the Crash Site beside the spawn, then returns to his routine', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    const vancePark = () => {
      for (const [key, loc] of session.locations) {
        for (const c of loc.characters ?? []) {
          if (c?.isNpc === true && c.npcId === 'vance') {
            return { key, tx: Math.floor(c.position.x / 64), ty: Math.floor(c.position.y / 64), nearby: c.nearby === true };
          }
        }
      }
      return null;
    };
    // 6:00 AM, Day 1, beat 1 on deck: Vance stands on the road beside the Fallen Tree, right next
    // to the spawn (80,87) — NOT at his Watchtower routine anchor across the map, where the beat-1
    // objective ("Find Vance at the Crash Site") could never be followed.
    assert.equal(session.state.progression.beatIndex, 0);
    assert.deepEqual(
      vancePark(),
      { key: 'Overworld', tx: 81, ty: 88, nearby: true },
      'Vance must wait beside the Fallen Tree at the start of Day 1',
    );
    // The spawn-facing prompt offers the talk immediately (facing DOWN at (80,87) → grab tile (80,88)).
    drive(engine, 1);
    assert.ok(
      game.state.promptText.includes('Talk to Vance'),
      `the spawn prompt must offer Vance, got "${game.state.promptText}"`,
    );
    // Talk (met) + inspect the Fallen Tree (stand at (80,88), face LEFT at the tree (79,88), press X):
    // beat 1 completes, the Personal Lantern is topped up, and on the next tick Vance returns to
    // his 6:00 AM routine anchor — inside the Watchtower at (7,5).
    session.state.npcs.vance = { met: true, rotation: 1 };
    session.state.night.lantern.fuel = 20;
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 80, y: 88, facing: 3 });
    drive(engine, 1);
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 2);
    assert.equal(game.state.fallenTreeInspected, true, 'facing the Fallen Tree and pressing X must inspect it');
    assert.equal(session.state.progression.beatIndex, 1, 'Vance met + tree inspected must advance beat 1');
    assert.equal(session.state.night.lantern.fuel, 100, 'beat 1 hands over the full Personal Lantern');
    assert.deepEqual(
      vancePark(),
      { key: 'Watchtower', tx: 7, ty: 5, nearby: false },
      'once beat 1 is done Vance returns to his Watchtower routine',
    );
  } finally {
    keys.up('KeyX');
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Q-181: the touch smart primary reads the porch chest/door as interact (OPEN/ENTER), not a held-tool swing', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    // Spawn, facing Vance: the primary is an interact press labelled TALK.
    assert.deepEqual(game.readTouchAction(), { kind: 'interact', label: 'TALK' });
    // Empty-handed at the porch chest apron (27,14 facing LEFT at the chest 26,14): OPEN — the exact
    // state from the phone bug report where the old smart button read USE and used the held Torch.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 27, y: 14, facing: 3 });
    drive(engine, 1);
    assert.deepEqual(game.readTouchAction(), { kind: 'interact', label: 'OPEN' }, 'facing the porch chest reads OPEN');
    // With starter gear in hand (hoe selected) the chest still reads OPEN, not TILL.
    game.player.grantStarterChestGear();
    game.player.selectTool('hoe');
    drive(engine, 1);
    assert.deepEqual(game.readTouchAction(), { kind: 'interact', label: 'OPEN' }, 'a held hoe does not shadow the chest');
    // Facing open ground back at the Crash Site with the hoe: TILL (tool, press/hold Space).
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 80, y: 87, facing: 3 });
    drive(engine, 1);
    const ground = game.readTouchAction();
    assert.equal(ground.kind, 'tool', 'plain ground with a hoe is a tool press');
    assert.equal(ground.label, 'TILL');
    // Facing the Diner door (overworld 61,59) from the path south of it: ENTER (not a tool swing).
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 61, y: 60, facing: 0 });
    drive(engine, 1);
    assert.deepEqual(game.readTouchAction(), { kind: 'interact', label: 'ENTER' }, 'facing the Diner door reads ENTER');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Milestone 9: Clinic cot and Greenhouse bed work through tryInteract, the outpost bunk wakes at the cabin, and low stamina warns once', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { player, session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    // 1. The Clinic cot (10,2), faced from (9,2) (Q-169: the 2x2 cot covers 10..11 x 2..3): clears
    //    exhaustion and refills stamina, once.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Clinic', x: 9, y: 2, facing: 1 });
    drive(engine, 1);
    player.stamina = 12;
    player.exhausted = true;
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 1);
    assert.equal(player.stamina, player.maxStamina, 'the Clinic cot refills stamina');
    assert.equal(player.exhausted, false, 'the Clinic cot clears exhaustion');
    assert.equal(session.state.stations.clinicDay, session.state.daysPlayed, 'the cot latches for the day');
    const healthCap = player.health;
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 1);
    assert.equal(player.health, healthCap, 'a second use on the same day is refused');
    // 2. Greenhouse bed 0 (3,4), faced from (3,5): plant the held turnip seeds, grow 2 growth-days a
    //    day (two ADVANCE_DAY rolls mature the 4-day turnip), then harvest the Turnip.
    player.grantStarterChestGear();
    player.selectSlot(2);
    const seedsBefore = player.items.items[2].stack;
    session.dispatch({ type: 'WARP_LOCATION', key: 'Greenhouse', x: 3, y: 5, facing: 0 });
    drive(engine, 1);
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 2);
    assert.deepEqual(session.state.stations.greenhouse[0], { seed: '951', growth: 0 }, 'the held turnip seeds go into the bed');
    assert.equal(player.items.items[2].stack, seedsBefore - 1, 'one seed packet was consumed');
    session.dispatch({ type: 'ADVANCE_DAY' });
    assert.equal(session.state.stations.greenhouse[0].growth, 2, 'the bed banks 2 growth-days per day');
    session.dispatch({ type: 'ADVANCE_DAY' });
    assert.equal(session.state.stations.greenhouse[0].growth, 4, 'the turnip matures in two greenhouse days');
    session.dispatch({ type: 'WARP_LOCATION', key: 'Greenhouse', x: 3, y: 5, facing: 0 });
    drive(engine, 1);
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 2);
    assert.equal(session.state.stations.greenhouse[0], null, 'the mature bed is harvested and cleared');
    assert.ok(player.items.items.some((s) => s?.qualifiedItemId === '(O)950'), 'the Greenhouse harvest lands a Turnip');
    // 3. The outpost bunk (8,2), faced from (7,2) (Q-169: the 2x2 bunk covers 8..9 x 2..3): sleeps to the
    //    cabin landing (79,13), not the porch.
    assert.equal(session.state.daysPlayed, 3);
    session.dispatch({ type: 'WARP_LOCATION', key: 'CabinTwo', x: 7, y: 2, facing: 1 });
    drive(engine, 2);
    keys.down('KeyX');
    drive(engine, 1);
    keys.up('KeyX');
    drive(engine, 2);
    assert.equal(game.state.sleeping, true, 'the outpost bunk starts a sleep');
    drive(engine, 120);
    assert.equal(session.activeLocationKey, 'Overworld', 'the outpost sleep wakes on the Overworld');
    assert.equal(session.state.daysPlayed, 4);
    assert.deepEqual({ x: player.tilePoint.x, y: player.tilePoint.y }, { x: 79, y: 13 }, 'waking at the second cabin landing (cabinTwoLanding)');
    // 4. Low-stamina warning: under 20% fires once; re-arms only after stamina recovers to 40%.
    game.state.lowStaminaTold = false;
    game.state.toast = '';
    game.state.toastLife = 0;
    player.stamina = 15;
    drive(engine, 1);
    assert.ok(game.state.toast.includes('running on empty'), `low-stamina toast expected, got "${game.state.toast}"`);
    game.state.toast = '';
    game.state.toastLife = 0;
    drive(engine, 1);
    assert.equal(game.state.toast, '', 'the warning does not repeat every tick');
    player.stamina = 60;
    drive(engine, 1);
    assert.equal(game.state.lowStaminaTold, false, 'stamina >= 40% re-arms the warning');
    player.stamina = 10;
    drive(engine, 1);
    assert.ok(game.state.toast.includes('running on empty'), 'the re-armed warning fires again');
  } finally {
    keys.up('KeyX');
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Milestone 9: townsfolk walk their commute routes on the Overworld at noon and between the 17:30 and 18:00 bells', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    const actorOf = (id) => {
      for (const [key, loc] of session.locations) {
        for (const c of loc.characters ?? []) {
          if (c?.isNpc === true && c.npcId === id) {
            return { key, x: c.position.x, y: c.position.y, tilePoint: c.tilePoint };
          }
        }
      }
      return null;
    };
    game.world.clock = 725; // 12:05 — Clara is walking the loop lane from the Apothecary to her post
    drive(engine, 1);
    const noon = actorOf('clara');
    assert.equal(noon.key, 'Overworld', 'Clara walks the Overworld at noon');
    assert.ok(noon.x > 77 * 64 && noon.x < 85 * 64, `Clara is mid-route, x=${noon.x}`);
    assert.equal(noon.y, 50 * 64, 'on the loop lane row (50)');
    assert.deepEqual(noon.tilePoint, { x: Math.round(noon.x / 64), y: 50 }, 'tilePoint stays integer-aligned');
    assert.equal(actorOf('gideon').key, 'Overworld', 'Gideon walks at noon too');
    game.world.clock = 740; // 12:20 — at the errand anchor (arrived; the Q-186 afternoon stroll starts at 12:30)
    drive(engine, 1);
    const post = actorOf('clara');
    assert.equal(post.key, 'Overworld');
    assert.deepEqual({ x: post.x / 64, y: post.y / 64 }, { x: 77, y: 50 }, 'Clara reaches her errand tile');
    game.world.clock = 1070; // 17:50 — walking home before the curfew
    drive(engine, 1);
    const home = actorOf('clara');
    assert.equal(home.key, 'Overworld', 'Clara is on the road home at 17:50');
    assert.ok(home.x > 77 * 64 && home.x < 85 * 64, `Clara is between the errand tile and the landing, x=${home.x}`);
    assert.equal(home.y, 50 * 64);
    game.world.clock = 1080; // 18:00 — indoors, nobody on the street
    drive(engine, 1);
    const indoors = actorOf('clara');
    assert.equal(indoors.key, 'Apothecary', 'Clara is indoors at the curfew');
    assert.deepEqual(indoors.tilePoint, { x: 7, y: 5 });
    assert.equal(actorOf('gideon').key, 'Forge', 'Gideon is indoors at the curfew too');
    assert.equal(actorOf('marge').key, 'Diner');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M10 Nightfield: Fog Nights raise the raid to five crawlers with a Homestead crop wave, and light crops feed cropLightsAt', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Night 3, onboarding closed, no Beacon lit: a Fog Night.
    session.state.progression.beatIndex = 1;
    session.state.daysPlayed = 3;
    session.state.progression.day1IntroDone = true;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    assert.equal(game.isFogNightNow(), true, 'Night 3 is a fog night');
    // 17:30 eve-bell warning: crossing the 1050 edge warns early (phase already amber so the
    // golden-hour toast does not overwrite it).
    game.state.phase = 'amber';
    game.state.audioPrevMinute = 1049.8;
    game.world.clock = 1050.01;
    drive(engine, 1);
    assert.ok(String(game.state.toast).includes('fog is gathering'), `the 17:30 bell warns of the fog night, got "${game.state.toast}"`);
    // Force the dusk -> night phase edge: one tick at dusk, then the tick that crosses nightfall.
    game.state.phase = 'dusk';
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE - 0.5;
    drive(engine, 1);
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE + 0.1;
    drive(engine, 1);
    const loc = session.activeLocation;
    const isRaid = (c) => c.isMonster === true && c.outdoorRaid === true;
    const raid = () => loc.characters.filter(isRaid);
    const normal = () => loc.characters.filter((c) => isRaid(c) && c.fogNightCrawler !== true);
    const fogWave = () => loc.characters.filter((c) => isRaid(c) && c.fogNightCrawler === true);
    assert.equal(normal().length, 3, 'the normal raid party stays capped at three');
    assert.ok(fogWave().length >= 1 && fogWave().length <= 2, `the fog wave adds 1-2 Homestead crawlers, got ${fogWave().length}`);
    assert.ok(raid().length <= 5, 'fog night total stays within 5');
    assert.ok(String(game.state.toast).includes('Blight-Crawlers'), `nightfall warns of the fog-night crop wave, got "${game.state.toast}"`);
    for (const c of fogWave()) {
      assert.equal(c.archetype, 'blightCrawler', 'the fog wave is Blight-Crawlers');
      const tx = c.tilePoint.x;
      const ty = c.tilePoint.y;
      assert.ok(tx >= 9 && tx <= 24 && ty >= 19 && ty <= 32, `fog crawler at (${tx},${ty}) sits in the Homestead field rect expanded by 3`);
    }
    // Re-entering the night edge (phase re-toggled) never duplicates the normal roster or the fog pair.
    const countBefore = raid().length;
    const wispsBefore = raid().filter((c) => c.archetype === 'wispLure').length;
    game.state.phase = 'dusk';
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE - 0.5;
    drive(engine, 1);
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE + 0.1;
    drive(engine, 1);
    assert.equal(raid().length, countBefore, 'a second night edge spawns no extra monsters');
    assert.equal(raid().filter((c) => c.archetype === 'wispLure').length, wispsBefore, 'no duplicate Wisp-Lures');
    // Light the whole Homestead field (and clear the fog pair): the next edge adds no fog wave AND no
    // extra normal-roster monsters (the separate-pool cap fix).
    for (const c of [...fogWave()]) loc.removeCharacter(c);
    session.state.night.lightRegistry.lights.push({
      id: 'test|ward|field', locationKey: 'Overworld', kind: 'ward', x: 16, y: 25, radius: 12, tier: 'hard', repels: true,
    });
    game.state.phase = 'dusk';
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE - 0.5;
    drive(engine, 1);
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE + 0.1;
    drive(engine, 1);
    assert.equal(fogWave().length, 0, 'a lit field suppresses the fog wave');
    assert.equal(normal().length, 3, 'a lit field never lets a re-entry top the normal roster past 3');
    // Crop lights: a mature Wick-Reed wards day and night, a mature Moon-Bloom joins only at night.
    loc.terrainFeatures.set('90,80', {
      isHoeDirt: true, tile: { x: 90, y: 80 }, state: 1,
      crop: { seedIndex: '966', isMature: true, dead: false },
    });
    loc.terrainFeatures.set('91,80', {
      isHoeDirt: true, tile: { x: 91, y: 80 }, state: 1,
      crop: { seedIndex: '964', isMature: true, dead: false },
    });
    assert.deepEqual(game.cropLightsAt(loc).map((l) => l.kind).sort(), ['moonBloom', 'wickReed'], 'night: both light crops glow');
    game.world.clock = 720;
    assert.deepEqual(game.cropLightsAt(loc).map((l) => l.kind), ['wickReed'], 'day: only the Wick-Reed ward');
    session.state.daysPlayed = 4;
    assert.equal(game.isFogNightNow(), false, 'Night 4 is a clear night');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M11 Beacon Story: vision and Field Notes overlays are headless-safe null; beaconAfterglowActive covers the 2-day window and clears on title', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // No document.body in this stub -> both DOM overlays are null and never pause a run.
    assert.equal(game.beaconVisionOverlay, null, 'vision overlay is null headless');
    assert.equal(game.fieldNotesOverlay, null, 'field notes overlay is null headless');
    assert.equal(game.openFieldNotes(), false, 'openFieldNotes is a safe no-op headless');
    // Two-day afterglow window: elapsed -1/0/1/2/3 days.
    game.state.beaconAfterglow = { day: 5, beaconId: 'homestead' };
    for (const [days, expected] of [[4, false], [5, true], [6, true], [7, true], [8, false]]) {
      session.state.daysPlayed = days;
      assert.equal(game.beaconAfterglowActive(), expected, `afterglow at daysPlayed ${days} (elapsed ${days - 5})`);
    }
    game.showTitle();
    assert.equal(game.state.beaconAfterglow, null, 'returning to title clears the runtime afterglow');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M12 Living Town: ritual toasts fire on their windows, door-to-door walks park on the Overworld, and a Wailer night carries to dawn', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Past the Day-1 Vance-at-the-Crash-Site beat so his Watchtower -> Clinic walk owns his routine.
    session.state.progression.beatIndex = 1;
    const findNpc = (id) => {
      for (const loc of session.locations.values()) {
        const actor = loc.characters.find((c) => c.isNpc === true && c.npcId === id);
        if (actor != null) return actor;
      }
      return null;
    };
    // Morning Market window opens at 7:30 (minute 450): one ritual toast, key latches, 8:30 clears.
    // The daylight warm halo must actually reach the WORLD draw layer (the night 'light' pass
    // returns early before curfew, so it can never be the ritual lamp's home).
    const worldCtx = engine._bufferSurfaces.get('world').ctx;
    worldCtx.calls.radialGradients.length = 0;
    game.state.phase = 'day';
    game.state.audioPrevMinute = 449.95;
    game.world.clock = 449.95;
    drive(engine, 3);
    assert.ok(String(game.state.toast).includes('morning market'), `market toast, got "${game.state.toast}"`);
    assert.equal(game.state.townRitualKey, 'morningMarket');
    const ritualHalo = worldCtx.calls.radialGradients.find((g) => g.stops.some(([, color]) => color === 'rgba(255,196,110,0.34)'));
    assert.ok(ritualHalo != null, 'the ritual warm halo is painted on the world layer during the market window');
    // Closing the window stops the halo (new frames paint no ritual gradient).
    worldCtx.calls.radialGradients.length = 0;
    game.world.clock = 510.05;
    drive(engine, 1);
    assert.equal(game.state.townRitualKey, null, 'the market window closes at 8:30');
    assert.equal(
      worldCtx.calls.radialGradients.some((g) => g.stops.some(([, color]) => color === 'rgba(255,196,110,0.34)')),
      false,
      'no ritual halo outside a ritual window',
    );
    // Clara's door-to-door walk to the Greenhouse: 8:00-9:00 out, 9:00-10:30 at the stop, 10:30-
    // 11:30 back. At 8:50 she is mid-walk on the Overworld (moving, not at either anchor).
    game.world.clock = 530.02;
    drive(engine, 1);
    let clara = findNpc('clara');
    assert.equal(clara.currentLocation?.key ?? session.activeLocationKey, 'Overworld', 'Clara walks the town map');
    assert.equal(clara.isMoving, true, 'Clara is in a walk cycle');
    assert.ok(clara.position.x > 79 * 64 && clara.position.x <= 85 * 64, `Clara mid-route x=${clara.position.x}`);
    // At 9:05 she is inside the Greenhouse stop, stationary.
    game.world.clock = 545.02;
    drive(engine, 1);
    clara = findNpc('clara');
    assert.equal(clara.isMoving, false, 'Clara idles at the stop');
    assert.deepEqual({ x: clara.tilePoint.x, y: clara.tilePoint.y }, { x: 7, y: 5 }, 'Clara tends the Greenhouse beds');
    // Vance's Clinic walk starts at 8:55 (535): at 9:20 he is out on the Overworld too.
    game.world.clock = 560.02;
    drive(engine, 1);
    const vance = findNpc('vance');
    assert.equal(vance.isMoving, true, 'Vance walks to the Clinic');
    assert.equal(vance.currentLocation?.key ?? session.activeLocationKey, 'Overworld');
    // Two-person chat: 12:33 (minute 753, inside the [8,16) window of the 24-minute cycle) Gideon
    // and Marge pass within hailing distance on their afternoon strolls — they turn to face each
    // other for the passing exchange while their walk-cycle positions keep advancing (no held
    // position, so no snap at window end and no stale spot after a load / clock jump).
    game.world.clock = 753.02;
    drive(engine, 1);
    const gideon = findNpc('gideon');
    const marge = findNpc('marge');
    assert.equal(gideon.isMoving, true, 'Gideon keeps his stroll going');
    assert.equal(marge.isMoving, true, 'Marge keeps her stroll going');
    assert.equal(gideon.facingDirection, 3, 'Gideon turns west toward Marge');
    assert.equal(marge.facingDirection, 1, 'Marge turns east toward Gideon');
    const gx = gideon.position.x;
    const gy = gideon.position.y;
    drive(engine, 2);
    const gideonLater = findNpc('gideon');
    assert.ok(gideonLater.position.x !== gx || gideonLater.position.y !== gy, 'Gideon keeps moving after the passing chat');
    // A Wailer night carries to the next morning via `wailerLastNight` (captured before despawn).
    game.state.wailerSpawnedTonight = true;
    keys.down('KeyT');
    keys.up('KeyT');
    drive(engine, 70);
    assert.equal(game.state.wailerLastNight, true, 'a Wailer night is remembered at dawn');
    // Returning to the title drops the runtime town markers.
    game.showTitle();
    assert.equal(game.state.wailerLastNight, false, 'showTitle clears wailerLastNight');
    assert.equal(game.state.townRitualKey, null, 'showTitle clears the ritual latch');
    // The KeyR fresh-run reset clears them too.
    game.startPlaying();
    game.state.wailerLastNight = true;
    game.state.townRitualKey = 'morningMarket';
    game.state.townChatKey = 'gideon+marge|1|1';
    keys.down('KeyR');
    keys.up('KeyR');
    drive(engine, 2);
    assert.equal(game.state.wailerLastNight, false, 'KeyR clears wailerLastNight');
    assert.equal(game.state.townRitualKey, null, 'KeyR clears the ritual latch');
    assert.equal(game.state.townChatKey, null, 'KeyR clears the chat latch');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M14 Combat Feel: dodge-step costs stamina and moves, lantern bash repels without damage, sword hits trigger hitstop/haptic/swing FX and the bell ripples', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    const player = game.player;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Work on the open farm field, facing right down a clear row.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Farm', x: 62, y: 40, facing: mainModule.FACING.RIGHT });
    drive(engine, 2);
    const loc = session.activeLocation;
    assert.equal(session.activeLocationKey, 'Farm');
    // ---- Dodge-step ----
    player.stamina = 100;
    player.exhausted = false;
    player.usingTool = false;
    player.toolSwing = null;
    const startX = player.position.x;
    assert.equal(game.tryDodge(), true, 'dodge starts');
    assert.equal(player.stamina, 100 - combatFeelModule.DODGE.staminaCost, 'dodge costs 12 stamina');
    assert.ok(game.state.dodgeMs > 0, 'dodge burst is active');
    assert.equal(player.temporarilyInvincible, true, 'dodge grants the short i-frame window');
    drive(engine, 16); // 266 ms > 180 ms dodge
    assert.ok(player.position.x > startX + 60, `dodge moved right (${player.position.x - startX}px)`);
    assert.equal(game.state.dodgeMs, 0, 'dodge burst ends');
    assert.equal(game.tryDodge(), false, 'cooldown refuses an immediate second dodge');
    assert.equal(game.state.lastHaptic, 'dodge');
    // ---- Lantern bash: knockback + stun, NO damage ----
    const lantern = session.state.night.lantern;
    lantern.isOn = true;
    lantern.fuel = 50;
    player.facingDirection = mainModule.FACING.RIGHT;
    player.position.x = 62 * 64;
    player.position.y = 40 * 64;
    player._refreshCache();
    const bashTarget = new BlightCrawler();
    bashTarget.setTilePosition(63, 40);
    bashTarget.health = 20;
    bashTarget.invincibleCountdown = 0;
    loc.addCharacter(bashTarget);
    bashTarget._refreshCache();
    const bashStartX = bashTarget.position.x;
    assert.equal(game.tryLanternBash(), true, 'lantern bash fires');
    assert.equal(bashTarget.health, 20, 'lantern bash deals NO HP damage');
    assert.ok(bashTarget.stunTime >= combatFeelModule.LANTERN_BASH.stunMs, 'bash stuns the target');
    // M14 review fix: knockback is a shell-driven slide (not a stun-gated trajectory impulse),
    // queued independently of the target's frozen AI movement.
    assert.equal(bashTarget.xVelocity, 0, 'no stun-gated velocity impulse left behind');
    assert.equal(bashTarget.yVelocity, 0);
    assert.equal(game.state.bashSlides.length, 1, 'a bash slide is queued');
    assert.equal(lantern.fuel, 49, 'bash spends 1 lantern oil');
    assert.equal(game.state.lastHaptic, 'repelled');
    assert.ok(game.state.lanternBashFx != null, 'bash shockwave FX armed');
    assert.equal(game.state.hitstopMs, combatFeelModule.LANTERN_BASH.hitstopMs, 'bash hitstop');
    assert.equal(engine.paused, true, 'hitstop pauses the engine under its own reason');
    // Paused/hitstop guards: neither dodge nor bash can spend stamina/oil behind a hold.
    assert.equal(game.tryDodge(), false, 'dodge refuses while hitstop pauses the engine');
    assert.equal(game.tryLanternBash(), false, 'bash refuses while hitstop pauses the engine');
    // Release the synthetic hitstop hold and drive the slide out: the stunned monster must
    // visibly displace (~119 px = 1.85 tiles) while its HP stays 20 and no launch is deferred.
    engine.resume('hitstop');
    drive(engine, 14); // 233 ms > 180 ms slideMs
    assert.ok(bashTarget.position.x > bashStartX + 80, `bash slide moved the target (${bashTarget.position.x - bashStartX}px)`);
    assert.equal(bashTarget.health, 20, 'still no damage after the slide');
    assert.ok(bashTarget.stunTime > 0, 'target is still stunned after the slide');
    assert.equal(game.state.bashSlides.length, 0, 'slide finishes cleanly');
    // Reset through the title (clears hitstop + combat-feel transients), then resume live play.
    game.showTitle();
    assert.equal(game.state.lanternBashFx, null, 'title return clears combat-feel FX');
    assert.equal(game.state.hitstopMs, 0, 'title return clears hitstop');
    game.startPlaying();
    drive(engine, 1);
    // A modal pause blocks both combat-feel actions (M14 review blocker 4).
    engine.pause('menu');
    assert.equal(game.tryDodge(), false, 'dodge refuses while a modal pauses the engine');
    assert.equal(game.tryLanternBash(), false, 'bash refuses while a modal pauses the engine');
    engine.resume('menu');
    drive(engine, 1);
    loc.removeCharacter(bashTarget);
    // ---- Sword kill: steel rhythm, hitstop, flash, swing arc FX, haptic ----
    const sword = createSword('steel');
    player.items.items[0] = sword;
    player.currentToolIndex = 0;
    player.currentTool = sword;
    player.usingTool = false;
    player.toolSwing = null;
    player.canMove = true;
    player.facingDirection = mainModule.FACING.RIGHT;
    player.position.x = 62 * 64;
    player.position.y = 40 * 64;
    player._refreshCache();
    const swordTarget = new BlightCrawler();
    swordTarget.setTilePosition(63, 40);
    swordTarget.health = 8; // one Steel hit (18) kills
    swordTarget.invincibleCountdown = 0;
    loc.addCharacter(swordTarget);
    swordTarget._refreshCache();
    keys.down('Space');
    drive(engine, 1);
    keys.up('Space');
    assert.equal(swordTarget.health <= 0, true, 'steel sword kills the 8 HP crawler');
    assert.equal(game.state.lastHaptic, 'kill');
    assert.equal(game.state.hitstopMs, combatFeelModule.HITSTOP_MS.kill, 'kill hitstop');
    assert.equal(engine.paused, true, 'sword kill paused the engine for hitstop');
    assert.ok(game.state.hitFlash > 0.5, 'screen punch flash armed');
    assert.ok(game.state.swingFx != null, 'sword swing arc FX armed');
    assert.equal(game.state.swingFx.rhythmId, 'steel');
    assert.equal(game.state.swingFx.arc, 'sweep');
    assert.equal(game.state.swingFx.reach, 1.15);
    assert.equal(game.state.swingFx.totalMs, combatFeelModule.WEAPON_RHYTHMS.steel.swingMs);
    assert.ok(game.camera.shake >= 1.5, `kill screen shake, got ${game.camera.shake}`);
    // Title return resets every combat-feel transient and releases the hitstop pause.
    game.showTitle();
    assert.equal(game.state.swingFx, null);
    assert.equal(game.state.hitFlash, 0);
    assert.equal(game.state.hitstopMs, 0);
    assert.equal(game.state.lastHaptic, null);
    game.startPlaying();
    drive(engine, 1);
    // ---- Bell ripple on the 18:00 curfew crossing ----
    game.state.phase = 'amber';
    game.state.audioPrevMinute = 1079.8;
    game.world.clock = 1080.05;
    drive(engine, 1);
    assert.ok(game.state.bellRippleMs > 900 && game.state.bellRippleMs <= combatFeelModule.BELL_RIPPLE_MS,
      `curfew bell ripple armed, got ${game.state.bellRippleMs}`);
    assert.equal(game.state.bellRippleTotalMs, combatFeelModule.BELL_RIPPLE_MS);
    // The combat-feel UI layer is registered and draws designed overlays without throwing.
    const feelLayer = engine.drawLayers?.find?.((l) => l.id === 'combat-feel');
    assert.ok(feelLayer != null, 'combat-feel draw layer registered');
    assert.equal(feelLayer.target, 'ui');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Q-191/Q-192 Field Guide headless null + Signature Nights shell beats: Storm Night lightning/toast, Fog-Wall flag, Night-2 first cry torch flicker', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Q-191: headless has no document.body -> the Field Guide overlay is null and safe.
    assert.equal(game.fieldGuideOverlay, null, 'Field Guide overlay is null headless');
    assert.equal(game.openFieldGuide(), false, 'openFieldGuide is a safe no-op headless');
    assert.equal(game.toggleFieldGuide(), false, 'toggleFieldGuide is a safe no-op headless');
    // Q-192: Storm Night (Day 4) — identity, nightfall toast, lightning pulse + storm flag.
    session.state.progression.beatIndex = 1;
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 4;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    assert.equal(game.signatureNightNow().id, 'storm');
    assert.equal(game.isStormNightNow(), true);
    assert.equal(game.isStormEffectNow(), false, 'storm effects are night-gated (not during the day)');
    assert.equal(game.state.stormActive, false, 'daytime day-4 run has no storm visuals/audio');
    game.state.phase = 'dusk';
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE - 0.5;
    drive(engine, 1);
    game.world.clock = hollowClockModule.NIGHTFALL_MINUTE + 0.1;
    drive(engine, 1);
    assert.ok(String(game.state.toast).includes('storm'), `storm nightfall toast, got "${game.state.toast}"`);
    assert.equal(game.state.stormActive, true, 'signature system marks stormActive at night');
    assert.equal(game.isStormEffectNow(), true, 'storm effects active once night falls');
    game.state.lightningTimerMs = 0;
    drive(engine, 1);
    assert.ok(game.state.lightningFlash > 0.5, `storm lightning flashes (${game.state.lightningFlash})`);
    // Fog-Wall (Day 3 = Fog Night) and First Cry (Day 2) identities via the shell helper.
    session.state.daysPlayed = 3;
    assert.equal(game.signatureNightNow().id, 'fogWall');
    assert.equal(game.isFogWallNightNow(), true);
    session.state.daysPlayed = 2;
    assert.equal(game.signatureNightNow().id, 'firstCry');
    assert.equal(game.isFirstCryNow(), true);
    // Night-2 first cry fires once at night and starts the torch flicker beat.
    game.world.clock = 1200;
    game.state.phase = 'dusk';
    drive(engine, 1);
    assert.equal(game.state.firstCryDoneDay, 2, 'first cry latched for Night 2');
    assert.ok(game.state.torchFlickerMs > 0, 'torch flicker beat armed');
    const flicker = game.state.torchFlickerMs;
    drive(engine, 1);
    assert.ok(game.state.torchFlickerMs <= flicker, 'torch flicker decays over time');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M15 Atmosphere & Showcase: Photo Mode overlay is headless-safe null, postcard caption reads the live save, atmosphere layer + first-time tip system are wired', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Photo Mode needs document.body -> null overlay + safe no-ops headless.
    assert.equal(game.photoOverlay, null, 'PhotoOverlay is DOM-safe null headless');
    assert.equal(game.openPhotoMode(), false, 'openPhotoMode is a safe no-op headless');
    assert.equal(game.togglePhotoMode(), false, 'togglePhotoMode is a safe no-op headless');
    const postcard = game.readPostcard();
    assert.equal(postcard.title, 'HARVEST HOLLOW');
    assert.ok(postcard.line.includes('Autumn 1') && /(AM|PM)/.test(postcard.line), `postcard caption from live save: ${postcard.line}`);
    assert.ok(postcard.filename.startsWith('harvest-hollow-postcard-') && postcard.filename.endsWith('.png'));
    // The atmosphere UI layer (order 22) is registered alongside the signature layer.
    const layers = engine.drawLayers ?? [];
    const atmosphereLayer = layers.find((l) => l.id === 'atmosphere');
    assert.ok(atmosphereLayer != null, 'atmosphere draw layer registered');
    assert.equal(atmosphereLayer.order, 22);
    assert.equal(atmosphereLayer.target, 'ui');
    // Contextual first-time tip: Night 2 outdoor nightfall shows the nightfall tip once.
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 2;
    game.world.clock = 1200;
    game.state.audioPrevMinute = 1200;
    game.state.phase = 'night';
    game.state.tipsSeen = {};
    game.state.tipTimerMs = 1000;
    game.state.tipCooldownMs = 0;
    game.state.toastLife = 0;
    game.state.firstCryDoneDay = 2; // don't let the Night-2 first-cry toast mask the tip check
    drive(engine, 1);
    assert.equal(game.state.tipsSeen.nightfall, true,
      `nightfall first-time tip fired once (screen=${game.state.screen}, outdoors=${session.activeLocation?.isOutdoors}, key=${session.activeLocationKey}, clock=${game.world.clock}, phase=${game.state.phase}, sleeping=${game.state.sleeping}, toastLife=${game.state.toastLife}, toast=${game.state.toast})`);
    // M15 review fix: first-time tip memory persists across a day rollover (once per session,
    // not daily spam) — KeyT runs the debug sleep rollover through its fade callback.
    keys.down('KeyT');
    keys.up('KeyT');
    drive(engine, 90);
    assert.equal(game.state.screen, 'playing', 'KeyT rollover lands back in play');
    assert.equal(game.state.tipsSeen.nightfall, true, 'tipsSeen survives dawn / day rollover');
    // Clear on title (runtime-only memory).
    game.showTitle();
    assert.deepEqual(game.state.tipsSeen, {}, 'showTitle clears the first-time tip memory');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M16 The Valley Remembers: New Game+ rolls a fresh echo cycle (pre-lit Beacon #1, extra Wailers, Marge remembers, odd-night fog) and KeyR returns to a plain run', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    const p = session.state.progression;
    // Fresh run: not won, no echo cycle, nobody remembers you, New Game+ refused.
    assert.equal(game.beginNewGamePlus(), false, 'New Game+ is refused before the run is won');
    assert.equal(game.echoesNow().active, false, 'a fresh run carries no echoes');
    assert.equal(echoCycle(p), 0);
    assert.equal(game.socialContext(false, 'marge').remembers, false, 'Marge does not remember a first run');
    // A won run (all three Beacons, highway open, epilogue done).
    p.gameWon = true;
    p.endlessMode = true;
    p.day1IntroDone = true;
    p.beatIndex = 4;
    p.starterChestClaimed = true;
    session.state.daysPlayed = 6;
    session.state.beacons.homestead = true;
    session.state.beacons.woods = true;
    session.state.beacons.mine = true;
    assert.equal(game.socialContext(false, 'marge').remembers, false, 'the first run itself is not an echo cycle');
    // M16 review fix: beginNewGamePlus refuses mid-sleep and mid-fade (like KeyR).
    game.state.sleeping = true;
    assert.equal(game.beginNewGamePlus(), false, 'New Game+ refuses while sleeping');
    game.state.sleeping = false;
    game.state.fadeTarget = 1;
    assert.equal(game.beginNewGamePlus(), false, 'New Game+ refuses mid-fade');
    game.state.fadeTarget = 0;
    assert.equal(session.state.progression.cycle, undefined, 'refused New Game+ never touches the progression');
    // M16 review fix: dirty the overworld scenery and mine statics like a finished run would, so
    // the New Game+ rollback (and its immediate auto-save) can prove they are reset.
    const owDirty = session.locations.get(OVERWORLD_KEY);
    const baseScenery = owDirty.sceneryBaseline?.[0];
    assert.ok(baseScenery != null, 'the overworld exposes its scenery baseline');
    owDirty.applySceneryChanges([{ kind: baseScenery.kind, tx: baseScenery.tx, ty: baseScenery.ty, removed: true }]);
    assert.ok(owDirty.serializeSceneryChanges().length > 0, 'scenery damaged before New Game+');
    assert.equal(owDirty.getObjectAt(baseScenery.tx, baseScenery.ty), null, 'baseline scenery prop removed');
    MineShaft.permanentMineChanges.set(3, { platformContainersLeft: 2, chestsLeft: 0, coalCartsLeft: 0, elevator: 5 });
    MineShaft.numberOfCraftedStairsUsedThisRun = 4;
    MineShaft.mushroomLevelsGeneratedToday.add(4);
    // Begin New Game+ (Echo Cycle 1).
    assert.equal(game.beginNewGamePlus(), true, 'New Game+ begins from a won run');
    assert.equal(session.state.progression.cycle, 1, 'progression carries the echo cycle');
    assert.equal(session.state.progression.gameWon, false);
    assert.equal(session.state.progression.endlessMode, false);
    assert.equal(session.state.progression.beatIndex, 0);
    assert.equal(session.state.progression.day1IntroDone, false);
    assert.equal(session.state.progression.starterChestClaimed, false);
    assert.deepEqual({ ...session.state.beacons }, { homestead: true, woods: false, mine: false }, 'Beacon #1 already lit');
    const ow = session.locations.get(OVERWORLD_KEY);
    const b1 = OVERWORLD_LANDMARKS.beacon1;
    const b2 = OVERWORLD_LANDMARKS.beacon2;
    assert.equal(ow.getObjectAt(b1.x, b1.y)?.lit, true, 'Beacon #1 crown burns');
    assert.match(String(ow.interactableAt(b1.x, b1.y)?.message ?? ''), /burns steady/);
    assert.notEqual(ow.getObjectAt(b2.x, b2.y)?.lit, true, 'Beacon #2 stays cold');
    const lights = session.state.night.lightRegistry.lights;
    assert.ok(lights.some((l) => l.locationKey === OVERWORLD_KEY && l.kind === 'beacon' && l.x === b1.x && l.y === b1.y),
      'Beacon #1 static light seeded in the registry');
    assert.equal(lights.some((l) => l.locationKey === OVERWORLD_KEY && l.kind === 'beacon' && l.x === b2.x && l.y === b2.y), false,
      'Beacon #2 has no static light');
    // M16 review fix: the rollback restored the pristine forest and reset the mine statics, and
    // the auto-save snapshot carries the clean shapes (not the finished run's cleared world).
    assert.equal(ow.serializeSceneryChanges().length, 0, 'NG+ restores pristine overworld scenery');
    assert.ok(ow.getObjectAt(baseScenery.tx, baseScenery.ty) != null, 'the baseline scenery prop is restored');
    assert.equal(MineShaft.permanentMineChanges.size, 0, 'NG+ resets permanentMineChanges');
    assert.equal(MineShaft.numberOfCraftedStairsUsedThisRun, 0, 'NG+ resets crafted stairs');
    assert.equal(MineShaft.mushroomLevelsGeneratedToday.size, 0, 'NG+ resets mushroom-level marks');
    const echoSnap = session.exportSnapshot();
    assert.equal(echoSnap.state.progression.cycle, 1, 'cycle is serialized');
    assert.equal((echoSnap.mine?.permanentMineChanges ?? []).length, 0, 'auto-save snapshot carries clean mine statics');
    assert.equal((echoSnap.locations?.Overworld?.scenery ?? []).length, 0, 'auto-save snapshot carries pristine scenery');
    assert.equal(session.state.daysPlayed, 1);
    assert.equal(game.world.day, 1);
    assert.equal(game.world.clock, 360);
    assert.equal(game.state.screen, 'playing');
    assert.equal(game.state.introSeen, true, 'echo cycles skip the fresh-run storybook');
    assert.match(game.state.toast, /Echo Cycle 1/);
    // Marge remembers your name on the cycle; the others do not.
    assert.equal(game.socialContext(false, 'marge').remembers, true, 'Marge remembers on an echo cycle');
    assert.equal(game.socialContext(false, 'gideon').remembers, false);
    assert.equal(game.socialContext(true, 'marge').remembers, true, 'the knock context carries it too');
    // Fog nights on Echo Cycle 1: Day 5 (odd) is a fog/wall night; Day 6 is quiet.
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 5;
    game.world.clock = 1320; // 22:00, night
    game.state.phase = 'night';
    assert.equal(game.isFogNightNow(), true, 'odd Night 5 is an echo fog night');
    assert.equal(game.signatureNightNow().id, 'fogWall');
    session.state.daysPlayed = 6;
    assert.equal(game.isFogNightNow(), false, 'even Night 6 is quiet on cycle 1');
    // Extra Wailer: on Night 2 at midnight Echo Cycle 1 raises 2 Wailers; a plain run raises 1.
    session.state.daysPlayed = 2;
    session.state.beacons.mine = false;
    game.world.clock = 1439;
    game.state.audioPrevMinute = 1439;
    game.state.phase = 'night';
    const countWailers = () => (session.activeLocation?.characters ?? [])
      .filter((c) => c.isMonster === true && c.archetype === 'wailer' && c.outdoorRaid === true).length;
    assert.equal(countWailers(), 0);
    game.world.clock = 1440;
    drive(engine, 4);
    assert.equal(game.state.wailersSpawnedTonight, 2, `Echo Cycle 1 raises 2 Wailers (got ${game.state.wailersSpawnedTonight})`);
    assert.equal(countWailers(), 2);
    drive(engine, 4);
    assert.equal(countWailers(), 2, 'the quota caps at 2 on cycle 1');
    // KeyR is always a plain fresh run again: cycle gone, beacons dark again, echo hooks off.
    keys.down('KeyR');
    keys.up('KeyR');
    drive(engine, 2);
    assert.equal('cycle' in session.state.progression, false, 'KeyR clears the echo cycle');
    assert.deepEqual({ ...session.state.beacons }, { homestead: false, woods: false, mine: false });
    assert.equal(ow.getObjectAt(b1.x, b1.y)?.lit, false, 'KeyR un-lights Beacon #1 again');
    assert.equal(game.echoesNow().active, false);
    assert.equal(game.state.wailersSpawnedTonight, 0);
    assert.match(game.state.toast, /Fresh farm, same seed/);
    // M16 review fix: a legacy `wailerSpawnedTonight = true` with no count blocks on cycle 0 too.
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 2;
    session.state.beacons.mine = false;
    game.world.clock = 1439;
    game.state.audioPrevMinute = 1439;
    game.state.phase = 'night';
    game.state.wailerSpawnedTonight = true;
    game.state.wailersSpawnedTonight = 0;
    game.world.clock = 1440;
    drive(engine, 4);
    assert.equal(countWailers(), 0, 'legacy wailerSpawnedTonight=true with count 0 blocks on a plain run');
    game.state.wailerSpawnedTonight = false;
    // ...and a plain night raises exactly 1 Wailer.
    game.world.clock = 1439;
    game.state.audioPrevMinute = 1439;
    game.world.clock = 1440;
    drive(engine, 4);
    assert.equal(game.state.wailersSpawnedTonight, 1, 'a plain run still raises 1 Wailer');
    assert.equal(countWailers(), 1);
    // M16 review fix: reloading the Echo Cycle auto-save via SNAPSHOT_IMPORTED restores cycle 1 with
    // Beacon #1 lit (world flip + static light) and Marge remembering.
    session.importSnapshot(echoSnap);
    drive(engine, 2);
    assert.equal(session.state.progression.cycle, 1, 'reloaded echo save keeps cycle 1');
    assert.deepEqual({ ...session.state.beacons }, { homestead: true, woods: false, mine: false });
    assert.equal(ow.getObjectAt(b1.x, b1.y)?.lit, true, 'Beacon #1 relit from the restored bag');
    const lightsAfterLoad = session.state.night.lightRegistry.lights;
    assert.ok(lightsAfterLoad.some((l) => l.locationKey === OVERWORLD_KEY && l.kind === 'beacon' && l.x === b1.x && l.y === b1.y),
      'Beacon #1 static light re-seeded on reload');
    assert.equal(game.socialContext(false, 'marge').remembers, true, 'Marge still remembers after reload');
    // M16 review fix: echo fog nights raise the Homestead crop-wave cap — 3 Crawlers on Cycle 1,
    // 4 on Cycle 2 (with Beacon #1 already lit).
    const runFogWave = (cycle) => {
      game.resetToFreshRun(cycle);
      session.state.progression.day1IntroDone = true;
      session.state.daysPlayed = 5;
      session.state.beacons.mine = false;
      game.world.clock = 1169;
      game.state.audioPrevMinute = 1169;
      game.state.phase = 'dusk';
      drive(engine, 1);
      game.world.clock = 1170; // nightfall edge -> spawnNightThreats
      drive(engine, 2);
      return (session.activeLocation?.characters ?? [])
        .filter((c) => c.isMonster === true && c.outdoorRaid === true && c.fogNightCrawler === true).length;
    };
    assert.equal(runFogWave(1), 3, 'Echo Cycle 1 fog wave cap is 3 (2 + 1)');
    assert.equal(runFogWave(2), 4, 'Echo Cycle 2 fog wave cap is 4 (2 + 2)');
    // Cycle 2 from an echo winner: 3 Wailers, and the title card's N begins Echo Cycle 3.
    game.resetToFreshRun(1);
    session.state.progression.gameWon = true;
    session.state.progression.endlessMode = true;
    session.state.progression.cycle = 1;
    assert.equal(game.beginNewGamePlus(), true);
    assert.equal(session.state.progression.cycle, 2);
    assert.equal(game.echoesNow().wailersPerNight, 3, 'cycle 2 raises 3 Wailers');
    assert.match(game.state.toast, /Echo Cycle 2/);
    // Title path: a won live run -> showTitle -> KeyN begins the next cycle and lifts the card.
    game.showTitle();
    session.state.progression.gameWon = true;
    session.state.progression.endlessMode = true;
    keys.down('KeyN');
    keys.up('KeyN');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing', 'N on the title lifts into the echo cycle');
    assert.equal(session.state.progression.cycle, 3);
    assert.equal(game.state.introSeen, true);
    assert.match(game.state.toast, /Echo Cycle 3/);
    game.showTitle();
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M17 First 60 Seconds & One-More-Night Loop: live title layers/menu, playable cold open, Dusk Forecast HUD, Night Strip captures and Morning Report rollover', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session, player } = game;
    engine.stop();
    own(engine);
    engine.start();

    // 1. Boot: the live title backdrop (46) and cold-open layer (48) are registered; the DOM-only
    // overlays stay null headless; the canvas title menu draws PLAY / CONTINUE + "to begin".
    const uiLayers = engine.drawLayers.filter((l) => l.target === 'ui');
    const backdrop = uiLayers.find((l) => l.id === 'titleBackdrop');
    const coldLayer = uiLayers.find((l) => l.id === 'coldOpen');
    assert.ok(backdrop != null && backdrop.order === 46, 'titleBackdrop layer registered at order 46');
    assert.ok(coldLayer != null && coldLayer.order === 48, 'coldOpen layer registered at order 48');
    assert.equal(game.coldOpenOverlay, null, 'cold-open Skip overlay is DOM-safe null headless');
    assert.equal(game.morningReportOverlay, null, 'Morning Report overlay is DOM-safe null headless');
    assert.equal(game.state.coldOpenActive, false);
    drive(engine, 2);
    const titleTexts = engine._bufferSurfaces.get('ui').ctx.calls.fillText.map((c) => String(c[0]));
    assert.ok(titleTexts.includes('PLAY'), 'title menu draws PLAY');
    assert.ok(titleTexts.includes('CONTINUE'), 'title menu draws CONTINUE');
    assert.ok(titleTexts.some((t) => /to begin/.test(t)), 'title card keeps its start hint');
    assert.ok(titleTexts.some((t) => /tend the valley by day/.test(t)), 'title tagline intact');
    // Title menu pointer hit-testing shares the pure layout with the title layer.
    const titleLayout = titleMenuLayoutForTest({
      width: game.engine.view.cssWidth, height: game.engine.view.cssHeight,
      touch: false, won: false, hasSave: game.hasAutoSave(),
    });
    const titleRect = canvas.getBoundingClientRect?.() ?? { left: 0, top: 0, width: engine.view.cssWidth, height: engine.view.cssHeight };
    const eventAt = (b) => ({
      clientX: (b.x + b.w / 2) * (titleRect.width / titleLayout.W),
      clientY: (b.y + b.h / 2) * (titleRect.height / titleLayout.H),
      button: 0, pointerType: 'mouse', buttons: 1, pointerId: 1, isPrimary: true, preventDefault() {},
    });
    const playRect = titleLayout.buttons.find((b) => b.id === 'play');
    const continueRect = titleLayout.buttons.find((b) => b.id === 'continue');
    assert.equal(game.titleButtonAtPointer(eventAt(playRect)), 'play');
    assert.equal(game.titleButtonAtPointer(eventAt(continueRect)), 'continue');
    assert.equal(game.titleButtonAtPointer({ clientX: 2, clientY: 2 }), null);

    // 2. Headless fresh Enter skips the DOM cold open and starts play immediately (no document.body).
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 1);
    assert.equal(game.state.screen, 'playing', 'headless fresh run lands in play');
    assert.equal(game.state.coldOpenActive, false, 'headless never engages the cold open');

    // 3. Dusk Forecast: fresh run is the watcher night; the HUD draws the forecast line; every
    // variant derives through the live seam.
    assert.equal(game.forecastNow().id, 'watcher');
    const hudTexts = engine._bufferSurfaces.get('ui').ctx.calls.fillText.map((c) => String(c[0]));
    assert.ok(hudTexts.some((t) => /forecast: Tonight — the first night/.test(t)),
      `HUD forecast line drawn: ${JSON.stringify(hudTexts.filter((t) => /forecast/.test(t)))}`);
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 4;
    assert.equal(game.forecastNow().id, 'storm');
    assert.match(game.forecastNow().eve, /wind is rising/);
    session.state.daysPlayed = 3;
    assert.equal(game.forecastNow().id, 'fogWall');
    session.state.daysPlayed = 5;
    assert.equal(game.forecastNow().id, 'quiet');
    session.state.progression.cycle = 1;
    assert.equal(game.forecastNow().id, 'fogWall', 'echo cycle turns odd Night 5 into a Fog-Wall night');
    assert.match(game.forecastNow().hud, /1 extra field crawler/);
    session.state.daysPlayed = 6;
    assert.equal(game.forecastNow().id, 'quiet');
    session.state.beacons.mine = true;
    assert.equal(game.forecastNow().id, 'lifted');
    delete session.state.progression.cycle;
    session.state.beacons.mine = false;

    // 4. A clean Night 5: clock edges capture the Night Strip (dusk / 22:00 / 00:30), the eve/nightfall
    // toasts come from the forecast, the nightfall records the forecast id, and midnight raises the
    // Wailer (which records wailerSeen).
    game.resetToFreshRun(0);
    // M17 review fix: a daytime Mine hit must not count as a night close call (or trigger a
    // phantom Morning Report on a daytime nap).
    session.dispatch({ type: 'WARP_LOCATION', key: 'Mine', x: 14, y: 3, facing: 2 });
    drive(engine, 1);
    game.state.lastHealth = player.health;
    player.health = Math.max(1, player.health - 10);
    drive(engine, 1);
    assert.equal(game.state.nightStats.hitsTaken, 0, 'daytime Mine damage is not a night close call');
    player.health = player.maxHealth ?? 100;
    game.state.lastHealth = player.health;
    session.dispatch({ type: 'WARP_LOCATION', ...OVERWORLD_START });
    drive(engine, 1);
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 5;
    session.state.date.dayOfMonth = 5; // keep the calendar in sync with the day counter
    session.state.day = 5;
    game.world.day = 5;
    game.world.clock = 1049.9;
    game.state.audioPrevMinute = 1049.9;
    game.state.phase = 'amber';
    drive(engine, 4);
    assert.equal(game.state.toast, game.forecastNow().eve, 'the 5:30 eve bell toast is the forecast eve line');
    game.world.clock = 1079.9;
    game.state.audioPrevMinute = 1079.9;
    game.state.phase = 'amber';
    drive(engine, 4);
    assert.equal(game.state.phase, 'dusk', 'crossed the 18:00 curfew');
    assert.equal(game.state.nightStrip.captured.dusk, true, 'dusk shot captured at 18:00');
    assert.equal(game.state.nightStrip.captured.threat, undefined, 'no later shot yet');
    assert.match(game.state.toast, /curfew bell rings/);
    game.world.clock = 1169.9;
    game.state.audioPrevMinute = 1169.9;
    game.state.phase = 'dusk';
    drive(engine, 4);
    assert.equal(game.state.phase, 'night', 'crossed nightfall');
    assert.equal(game.state.nightStats.forecastId, 'quiet', 'nightfall records the forecast for the Morning Report');
    assert.equal(game.state.toast, game.forecastNow().nightfall, 'nightfall toast is the forecast nightfall line');
    game.world.clock = 1319.9;
    game.state.audioPrevMinute = 1319.9;
    game.state.phase = 'night';
    drive(engine, 4);
    assert.equal(game.state.nightStrip.captured.threat, true, '22:00 shot captured');
    game.world.clock = 1469.9;
    game.state.audioPrevMinute = 1469.9;
    game.state.phase = 'night';
    drive(engine, 4);
    assert.equal(game.state.nightStrip.captured.midnight, true, '00:30 shot captured');
    assert.equal(game.state.wailerSpawnedTonight, true, 'midnight raised the Wailer');
    assert.equal(game.state.nightStats.wailerSeen, true, 'the Wailer walk is logged for the report');
    const wailerCountBefore = game.state.wailersSpawnedTonight;
    assert.equal(game.state.nightStats.wailerSeen, true);
    // M17 review fix: the real shell hooks feed the night counters (monster events, Wailer wail
    // torch snuffs, outdoor-raid kill credit, outdoor-night health-drop close calls).
    game.state.nightStats.blightedCrops = 0;
    game.state.nightStats.destroyedCrops = 0;
    game.state.nightStats.torchesSnuffed = 0;
    game.state.nightStats.monstersKilled = 0;
    game.state.nightStats.hitsTaken = 0;
    game.handleMonsterEvent({ type: 'torchSnuffed', tile: { x: 1, y: 1 } }, session.activeLocation);
    game.handleMonsterEvent({ type: 'cropBlighted', tile: { x: 1, y: 1 } }, session.activeLocation);
    game.handleMonsterEvent({ type: 'cropDestroyed', tile: { x: 1, y: 1 } }, session.activeLocation);
    assert.deepEqual(
      { torches: game.state.nightStats.torchesSnuffed, blighted: game.state.nightStats.blightedCrops, destroyed: game.state.nightStats.destroyedCrops },
      { torches: 1, blighted: 1, destroyed: 1 }, 'monster-event hooks feed torches/blighted/destroyed');
    const reg = session.state.night.lightRegistry;
    reg.lights.push({ id: 'qa|Overworld|torch|50|50|placed', locationKey: session.activeLocationKey, x: 50, y: 50, kind: 'torch', tier: 'soft', radius: 4, repels: false, placed: true });
    game.handleMonsterEvent(
      { type: 'wailerWailed', tile: { x: 50, y: 50 }, radiusTiles: 5, damage: 14, staminaDrain: 0, monster: { tilePoint: { x: 50, y: 50 } } },
      session.activeLocation,
    );
    assert.equal(game.state.nightStats.torchesSnuffed, 2, 'Wailer-scream torch snuff counted');
    assert.equal(reg.lights.some((l) => l.id === 'qa|Overworld|torch|50|50|placed'), false, 'Wailer snuffed the placed torch');
    assert.equal(game.noteKilledMonsters([{ outdoorRaid: true }, { outdoorRaid: true }, { mineMonster: true }]), 2, 'only outdoorRaid kills count');
    assert.equal(game.state.nightStats.monstersKilled, 2);
    game.state.lastHealth = player.health;
    player.health = Math.max(1, player.health - 5);
    drive(engine, 1);
    assert.equal(game.state.nightStats.hitsTaken, 1, 'outdoor night damage counts as a close call');
    player.health = player.maxHealth ?? 100;
    game.state.lastHealth = player.health;
    // Final report counters (same shape the hooks produced; overwritten so the grade is pinned).
    game.state.nightStats.blightedCrops = 2;
    game.state.nightStats.destroyedCrops = 1;
    game.state.nightStats.torchesSnuffed = 1;
    game.state.nightStats.monstersKilled = 2;
    game.state.nightStats.hitsTaken = 1;

    // 5. Sleep -> dawn builds the Morning Report (headless: stored, not popped) and clears the log.
    keys.down('KeyT');
    keys.up('KeyT');
    drive(engine, 90);
    assert.equal(game.state.sleeping, false, 'woke from the rollover');
    const report = game.state.lastMorningReport;
    assert.ok(report != null, 'dawn built the Morning Report');
    assert.equal(report.nightNumber, 5, 'Night 5 report');
    assert.equal(report.nightLabel, 'Quiet Night');
    assert.equal(report.day, 6, 'Day 6 report');
    // trouble = destroyed 2 + blighted 2 + torches 1 + hits 2 + wailer 2 = 9 -> A Hard Night.
    assert.equal(report.trouble, 9);
    assert.equal(report.grade, 'A Hard Night');
    assert.equal(report.tone, 'warning');
    assert.equal(report.rows.find((r) => r.key === 'crops').value, 2);
    assert.equal(report.rows.find((r) => r.key === 'destroyed').value, 1);
    assert.equal(report.rows.find((r) => r.key === 'monsters').value, 2);
    assert.equal(report.rows.find((r) => r.key === 'hits').value, 1);
    assert.ok(report.notes.some((n) => /Wailer walked at midnight/.test(n)));
    assert.equal(report.strip.length, 4, 'four Night Strip panels (dawn placeholder headless)');
    assert.deepEqual(report.strip.map((p) => p.id), ['dusk', 'threat', 'midnight', 'dawn']);
    assert.equal(typeof report.strip[0].label, 'string');
    assert.equal(game.state.nightStats.forecastId, null, 'night counters reset for the new day');
    assert.equal(game.state.nightStats.blightedCrops, 0);
    assert.deepEqual(game.state.nightStrip.captured, {}, 'Night Strip captures reset for the new day');
    assert.ok(wailerCountBefore >= 1);
    assert.equal(typeof game.hasAutoSave(), 'boolean', 'title Continue probe is headless-safe');

    // 5b. M17 review fix: reloading a mid-night save restores tonight's forecast id (the nightfall
    // edge never re-fires) so a Storm / Fog-Wall report keeps its label.
    session.state.progression.day1IntroDone = true;
    session.state.daysPlayed = 3;
    session.state.date.dayOfMonth = 3;
    session.state.day = 3;
    game.world.day = 3;
    game.world.clock = 1320;
    game.state.phase = 'night';
    const midNightSnap = session.exportSnapshot();
    game.resetToFreshRun(0);
    session.importSnapshot(midNightSnap);
    drive(engine, 1);
    assert.equal(game.state.phase, 'night');
    assert.equal(game.state.nightStats.forecastId, 'fogWall', 'mid-night reload restores tonight’s forecast id');

    // 6. Playable cold open (called directly headless through the QA seam): holds walk the three
    // beats, the outro auto-plays, and finishing lifts into Day 1 with the intro latch spent.
    game.showTitle();
    game.state.introSeen = false;
    assert.equal(game.startColdOpen(), true, 'cold open starts from the title card');
    assert.equal(game.state.screen, 'intro');
    assert.equal(game.state.coldOpenActive, true);
    assert.equal(engine.paused, true, 'the world stays paused under the cold open');
    assert.equal(game.coldOpenState().stageIndex, 0);
    // M17 review fix: only gameplay/action keys count as hold input; non-hold keys (Tab) are
    // ignored; keyup / pointerup release the hold; a touch hold on the scene counts.
    assert.equal(game.coldOpenHolding(), false);
    keys.down('Space');
    assert.equal(game.coldOpenHolding(), true, 'Space holds the prologue');
    keys.up('Space');
    assert.equal(game.coldOpenHolding(), false, 'keyup releases the hold');
    keys.down('Tab');
    assert.equal(game.coldOpenHolding(), false, 'Tab/modifier keys never count as hold input');
    keys.up('Tab');
    canvas.dispatch('pointerdown', { button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 100, clientY: 200, buttons: 1, preventDefault() {} });
    assert.equal(game.coldOpenHolding(), true, 'pointer hold on the scene counts');
    canvas.dispatch('pointerup', { button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 100, clientY: 200, buttons: 0 });
    assert.equal(game.coldOpenHolding(), false, 'pointerup releases the hold');
    game.advanceColdOpen(0.1, false);
    assert.equal(game.coldOpenState().progress, 0, 'not holding does not walk');
    const hold = (seconds, holding = true) => {
      let left = seconds;
      while (left > 1e-9 && game.state.coldOpenActive) {
        const dt = Math.min(0.1, left);
        game.advanceColdOpen(dt, holding);
        left -= dt;
      }
    };
    hold(COLD_OPEN_STAGES[0].holdSeconds);
    assert.equal(game.state.coldOpenActive, true);
    assert.equal(game.coldOpenState().stageIndex, 1, 'road beat -> watcher beat');
    hold(COLD_OPEN_STAGES[1].holdSeconds);
    assert.equal(game.coldOpenState().stageIndex, 2, 'watcher beat -> lamp beat');
    hold(COLD_OPEN_STAGES[2].holdSeconds);
    assert.equal(game.coldOpenState().phase, 'outro', 'lamp lit -> title outro');
    hold(3, false); // outro plays on its own
    assert.equal(game.state.coldOpenActive, false, 'cold open finished');
    assert.equal(game.state.screen, 'playing', 'cold open hands off to Day 1');
    assert.equal(engine.paused, false, 'the engine resumed for play');
    assert.equal(game.state.introSeen, true, 'intro latch spent');
    assert.match(game.state.toast, /Day 1|The farm is yours/);

    // Skip path: starts, Esc/button skip completes immediately.
    game.showTitle();
    game.startColdOpen();
    assert.equal(game.skipColdOpen(), true);
    assert.equal(game.state.coldOpenActive, false);
    assert.equal(game.state.screen, 'playing');
    // Cancel path: showTitle abandons an in-flight cold open without starting play.
    game.showTitle();
    game.startColdOpen();
    game.showTitle();
    assert.equal(game.state.coldOpenActive, false);
    assert.equal(game.state.screen, 'title');
    assert.equal(engine.paused, true);
    // M17 review fix: a load landing while the cold open is up cancels it and lifts to play.
    game.state.introSeen = false;
    game.startColdOpen();
    assert.equal(game.state.screen, 'intro');
    const introSnap = session.exportSnapshot();
    session.importSnapshot(introSnap);
    drive(engine, 1);
    assert.equal(game.state.coldOpenActive, false, 'load cancels the cold open');
    assert.equal(game.state.screen, 'playing', 'load under intro lands in live play');
    game.showTitle();
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M18 Light Network & Lantern Sight: layers registered, KeyI toggles sight, KeyJ/KeyU place and rotate with material costs, ember-line + beam safety, resets', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session, player } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');

    // 1. Layers: persistent world-space network art (11) + planning overlay (26, CSS-pixel UI).
    const worldLayer = engine.drawLayers.find((l) => l.id === 'lightNetwork');
    const sightLayer = engine.drawLayers.find((l) => l.id === 'lanternSight');
    assert.ok(worldLayer != null && worldLayer.target === 'world' && worldLayer.order === 11, 'lightNetwork world layer registered');
    assert.ok(sightLayer != null && sightLayer.target === 'ui' && sightLayer.order === 26, 'lanternSight UI layer registered');
    assert.equal(game.state.lanternSight, false, 'sight starts off');

    // 2. KeyI toggles Lantern Sight (and the toast names the state).
    keys.down('KeyI');
    keys.up('KeyI');
    drive(engine, 1);
    assert.equal(game.state.lanternSight, true, 'I turns Lantern Sight on');
    assert.match(game.state.toast, /Lantern Sight on/);
    keys.down('KeyI');
    keys.up('KeyI');
    drive(engine, 1);
    assert.equal(game.state.lanternSight, false, 'I turns Lantern Sight off');
    assert.match(game.state.toast, /Lantern Sight off/);

    // 3. Materials: grant 20 Stone + 5 Wood (real StObject stacks in the farmer's pack).
    player.addItemToInventoryBool(new StObject({ name: 'Stone', qualifiedItemId: '(O)390', stack: 20 }));
    player.addItemToInventoryBool(new StObject({ name: 'Wood', qualifiedItemId: '(O)388', stack: 5 }));
    const countItem = (id) => (player.items?.asArray?.() ?? []).reduce((n, it) => n + (it?.qualifiedItemId === id ? (it.stack ?? 0) : 0), 0);
    assert.equal(countItem('(O)390'), 20);
    assert.equal(countItem('(O)388'), 5);
    const reg = session.state.night.lightRegistry;
    const key = session.activeLocationKey;

    // 4. KeyJ plants an Ember Brazier on the facing tile for 6 Stone + 1 Wood.
    player.centerOnTile(80, 87);
    player.facingDirection = mainModule.FACING.RIGHT;
    keys.down('KeyJ');
    keys.up('KeyJ');
    drive(engine, 1);
    const b1 = reg.lights.find((l) => l.kind === 'brazier' && l.x === 81 && l.y === 87);
    assert.ok(b1 != null, 'KeyJ placed a brazier on the facing tile');
    assert.equal(b1.tier, 'small');
    assert.equal(b1.radius, 3);
    assert.equal(countItem('(O)390'), 14, 'brazier cost 6 Stone');
    assert.equal(countItem('(O)388'), 4, 'brazier cost 1 Wood');
    assert.match(game.state.toast, /Ember brazier set/);
    // A second brazier within 8 tiles links (ember-line raised).
    player.centerOnTile(83, 87);
    player.facingDirection = mainModule.FACING.LEFT;
    keys.down('KeyJ');
    keys.up('KeyJ');
    drive(engine, 1);
    const b2 = reg.lights.find((l) => l.kind === 'brazier' && l.x === 82 && l.y === 87);
    assert.ok(b2 != null, 'second brazier placed at 82,87');
    assert.equal(countItem('(O)390'), 8);
    assert.equal(countItem('(O)388'), 3);
    assert.match(game.state.toast, /linked/);
    // Repeat press on the occupied tile: free no-op.
    keys.down('KeyJ');
    keys.up('KeyJ');
    drive(engine, 1);
    assert.equal(countItem('(O)390'), 8, 'occupied brazier tile never charges again');
    assert.match(game.state.toast, /already burns/);
    // Safety: the brazier tile on the linked ember-line reads HARD at night.
    assert.equal(
      lightRegistryModule.getSafetyState(reg, key, 81, 87, { minute: 1320, dark: false, indoor: false }).tier,
      'hard', 'ember-line brazier tile is hard tier',
    );

    // 5. KeyU plants a Reflector Post facing the player's facing, for 4 Stone + 1 Wood.
    player.centerOnTile(90, 87);
    player.facingDirection = mainModule.FACING.RIGHT;
    keys.down('KeyU');
    keys.up('KeyU');
    drive(engine, 1);
    const r1 = reg.lights.find((l) => l.kind === 'reflector' && l.x === 91 && l.y === 87);
    assert.ok(r1 != null, 'KeyU placed a reflector post on the facing tile');
    assert.equal(r1.facing, mainModule.FACING.RIGHT, 'facing stored from the player');
    assert.equal(countItem('(O)390'), 4, 'reflector cost 4 Stone');
    assert.equal(countItem('(O)388'), 2, 'reflector cost 1 Wood');
    assert.match(game.state.toast, /Reflector post planted/);
    // Beam safety: 5 tiles in front is SMALL, 11 tiles is NONE, behind is NONE.
    const coverAt = (x, y) => lightRegistryModule.getSafetyState(reg, key, x, y, { minute: 1320, dark: false, indoor: false }).tier;
    assert.equal(coverAt(96, 87), 'small', 'reflector beam covers 5 tiles ahead');
    assert.equal(coverAt(101, 87), 'small', 'reflector beam covers all 10 tiles');
    assert.equal(coverAt(102, 87), 'none', 'beam stops before tile 11');
    assert.equal(coverAt(88, 87), 'none', 'behind the reflector post is dark');
    assert.equal(coverAt(96, 88), 'none', 'off the narrow beam line is dark');
    // Repeat KeyU on the same tile rotates 90° for free (no material charge).
    keys.down('KeyU');
    keys.up('KeyU');
    drive(engine, 1);
    assert.equal(r1.facing, (mainModule.FACING.RIGHT + 1) % 4, 'KeyU on an existing post rotates its facing');
    assert.equal(countItem('(O)390'), 4, 'rotation is free');
    assert.equal(countItem('(O)388'), 2);
    assert.match(game.state.toast, /turned to face/);

    // 6. Missing materials: brazier needs 6 Stone but only 4 remain -> refusal toast, no placement.
    player.centerOnTile(100, 87);
    player.facingDirection = mainModule.FACING.RIGHT;
    keys.down('KeyJ');
    keys.up('KeyJ');
    drive(engine, 1);
    assert.equal(reg.lights.some((l) => l.kind === 'brazier' && l.x === 101 && l.y === 87), false, 'no brazier without materials');
    assert.match(game.state.toast, /ember brazier still wants 2x Stone/);
    assert.equal(countItem('(O)390'), 4, 'failed placement consumes nothing');

    // 7. Resets: KeyR clears the overlay and strips the placed network lights; showTitle clears the toggle.
    assert.equal(game.toggleLanternSight(), true, 'toggle seam turns sight on');
    keys.down('KeyR');
    keys.up('KeyR');
    drive(engine, 1);
    assert.equal(game.state.lanternSight, false, 'KeyR fresh run clears Lantern Sight');
    assert.equal(session.state.night.lightRegistry.lights.filter((l) => l.placed === true).length, 0, 'KeyR removes placed network lights');
    assert.equal(game.toggleLanternSight(), true);
    game.showTitle();
    assert.equal(game.state.lanternSight, false, 'showTitle clears Lantern Sight');
    assert.equal(game.toggleLanternSight(), false, 'toggle refuses off the playing screen');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Q-186 living town: townsfolk stroll their afternoon errand loops instead of standing frozen at their posts', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    // Beat 1 is done in this scenario (Vance has joined his routine) and it is 2:00 PM.
    session.state.progression.beatIndex = 1;
    game.world.clock = 840;
    drive(engine, 1);
    const actorOf = (id) => {
      for (const [key, loc] of session.locations) {
        for (const c of loc.characters ?? []) {
          if (c?.isNpc === true && c.npcId === id) {
            return { key, x: c.position.x, y: c.position.y, tilePoint: c.tilePoint, isMoving: c.isMoving, facing: c.facingDirection, walkPhase: c.walkPhase };
          }
        }
      }
      return null;
    };
    const errandOf = (id) => {
      const tile = id === 'gideon' ? { x: 67, y: 53 } : id === 'clara' ? { x: 77, y: 50 } : id === 'vance' ? { x: 72, y: 48 } : { x: 64, y: 56 };
      return tile;
    };
    const before = {};
    for (const id of ['gideon', 'clara', 'vance', 'marge']) {
      const a = actorOf(id);
      const e = errandOf(id);
      assert.ok(a != null, `${id} actor exists`);
      assert.equal(a.key, 'Overworld', `${id} is in town at 2:00 PM`);
      assert.equal(a.isMoving, true, `${id} is walking the afternoon loop at 2:00 PM`);
      assert.ok(a.walkPhase > 0, `${id} walk cycle is animating`);
      assert.ok(Math.abs(a.x - e.x * 64) + Math.abs(a.y - e.y * 64) > 1, `${id} has left the errand post at 2:00 PM`);
      before[id] = a;
    }
    // A minute later everyone has moved along their loop (no stationary poses).
    game.world.clock = 841;
    drive(engine, 1);
    for (const id of ['gideon', 'clara', 'vance', 'marge']) {
      const a = actorOf(id);
      assert.ok(Math.abs(a.x - before[id].x) + Math.abs(a.y - before[id].y) > 0.5, `${id} advances along the stroll loop`);
    }
    // 17:15 — the last loop's pause has everyone back at their errand post before the 17:30 walk home.
    game.world.clock = 1035;
    drive(engine, 1);
    for (const id of ['gideon', 'clara', 'vance', 'marge']) {
      const a = actorOf(id);
      const e = errandOf(id);
      assert.equal(a.isMoving, false, `${id} rests at the post at 17:15`);
      assert.deepEqual({ x: a.x / 64, y: a.y / 64 }, { x: e.x, y: e.y }, `${id} is back on the errand tile at 17:15`);
    }
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('Overworld tool verbs: the axe fells a scenery tree to a stump, the pickaxe breaks a scenery rock, and the fog-bound Fallen Tree refuses', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { player, session } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    const overworld = session.locations.get('Overworld');
    player.grantStarterChestGear();
    const countItem = (qid) => player.items.items.reduce((n, s) => n + (s?.qualifiedItemId === qid ? (s.stack ?? 0) : 0), 0);
    /** Presses Space once and lets the swing run out (190 ms use frame + 475 ms animation). */
    const swing = (after = 42) => {
      keys.down('Space');
      drive(engine, 1);
      keys.up('Space');
      drive(engine, after);
    };

    // 1. Scenery tree at (8,14), chopped from (8,15) facing up. The pickaxe must not touch it; ten
    //    stone-axe hits fell it into a 5-health stump that scatters collectible wood; five more
    //    hits remove the stump.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 8, y: 15, facing: 0 });
    drive(engine, 1);
    const tree = overworld.getObjectAt(8, 14);
    assert.equal(tree?.kind, 'tree', 'a scenery tree prop stands at (8,14)');
    assert.equal(tree.health, 10, 'a scenery tree starts with a mature Tree\'s 10 health');
    player.selectTool('pickaxe');
    swing();
    assert.equal(tree.health, 10, 'the pickaxe must not chop a scenery tree');
    player.selectTool('axe');
    swing();
    assert.equal(tree.health, 9, 'one stone-axe hit takes one health off the tree');
    assert.equal(player.message, 'The axe bites — 9 health left in the tree.');
    for (let i = 0; i < 8; i++) swing();
    assert.equal(tree.health, 1, 'nine hits leave the tree at 1 health');
    // The tenth hit fells it: inspect right after the use frame, before the debris magnet runs.
    keys.down('Space');
    drive(engine, 1);
    keys.up('Space');
    drive(engine, 15);
    assert.equal(tree.stump, true, 'the tenth hit fells the tree into a stump');
    assert.equal(tree.health, 5, 'the stump starts with 5 health');
    assert.equal(player.message, 'The tree crashes down — timber scatters, a stump remains.');
    assert.ok(
      overworld.debris.some((d) => d.itemId === '(O)388' && (d.chunks?.length ?? 0) >= 12),
      `the felled tree scatters a collectible wood debris burst of at least 12 chunks: ${JSON.stringify(overworld.debris.map((d) => ({ itemId: d.itemId, chunks: d.chunks?.length, type: d.debrisType })))}`,
    );
    drive(engine, 30); // finish the swing animation
    assert.equal(overworld.getObjectAt(8, 14), tree, 'the stump prop stays after the felling');
    for (let i = 0; i < 4; i++) swing();
    assert.equal(tree.health, 1, 'four stump hits leave the stump at 1 health');
    swing(); // removes the prop through Axe's object arm
    assert.equal(overworld.getObjectAt(8, 14), null, 'the stump\'s last hit removes the prop');
    assert.equal(player.message, 'The stump gives way — the tree is gone.');
    drive(engine, 150); // let the wood and sap debris magnet in and collect
    assert.ok(countItem('(O)388') >= 17, `the chop should collect at least 17 Wood, got ${countItem('(O)388')}`);
    assert.ok(countItem('(O)92') >= 7, `the chop should collect 7 Tree Sap, got ${countItem('(O)92')}`);

    // 2. Scenery rock at (27,2), broken from (27,3) facing up. The axe must not break it; four
    //    stone-pickaxe hits break it into collectible stone debris.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 27, y: 3, facing: 0 });
    drive(engine, 1);
    const rock = overworld.getObjectAt(27, 2);
    assert.equal(rock?.kind, 'rock', 'a scenery rock prop stands at (27,2)');
    assert.equal(rock.minutesUntilReady, 4, 'a scenery rock starts with 4 health');
    player.selectTool('axe');
    swing();
    assert.equal(rock.minutesUntilReady, 4, 'the axe must not break a scenery rock');
    player.selectTool('pickaxe');
    swing();
    assert.equal(rock.minutesUntilReady, 3, 'one stone-pickaxe hit takes one health off the rock');
    assert.equal(player.message, 'The stone chips — 3 left in it.');
    for (let i = 0; i < 2; i++) swing();
    assert.equal(overworld.getObjectAt(27, 2), rock, 'the rock stays until its last hit');
    swing();
    assert.equal(overworld.getObjectAt(27, 2), null, 'the fourth hit breaks the rock off the map');
    drive(engine, 150); // collect the stone chunks
    assert.ok(countItem('(O)390') >= 1, `the broken rock should drop Stone, got ${countItem('(O)390')}`);

    // 3. The fog-bound Fallen Tree at (79,88), swung at from (80,88) facing left: no damage, and
    //    the shell explains why.
    session.dispatch({ type: 'WARP_LOCATION', key: 'Overworld', x: 80, y: 88, facing: 3 });
    drive(engine, 1);
    const fallen = overworld.getObjectAt(79, 88);
    assert.equal(fallen?.kind, 'tree', 'the Fallen Tree is a scenery tree prop');
    assert.equal(fallen.locked, true, 'the Fallen Tree is fog-bound');
    assert.equal(fallen.fallen, true, 'Q-175: the Fallen Tree carries the fallen-painter flag');
    player.selectTool('axe');
    swing();
    assert.equal(fallen.health, 10, 'the fog-bound Fallen Tree takes no axe damage');
    assert.equal(fallen.stump, false, 'the fog-bound Fallen Tree never falls');
    assert.ok(player.message.includes('fog binds'), `expected the fog message, got "${player.message}"`);
    assert.equal(overworld.getObjectAt(79, 88), fallen, 'the Fallen Tree stays on the roadblock');
  } finally {
    keys.up('Space');
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M19 Dusk Gamble & Paranoia Tells: Overworld harvest + shipping, Duskbell gamble + harvest verdicts, Storm porch knock, Scarecrow Night, resets', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session, player, world } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    const overworld = session.locations.get(OVERWORLD_KEY);
    const F = OVERWORLD_LANDMARKS.field;
    const countItem = (id) => (player.items?.asArray?.() ?? []).reduce((n, it) => n + (it?.qualifiedItemId === id ? (it.stack ?? 0) : 0), 0);
    const pressSpace = () => {
      keys.down('Space');
      drive(engine, 1);
      keys.up('Space');
      drive(engine, 2);
    };
    player.grantStarterChestGear();

    // 1. Overworld harvest: the unified field's mature crop is picked by Space and the smart
    //    primary reads HARVEST (the M8+ farm loop used to read the legacy FarmWorld only).
    const tx = F.x0 + 2;
    const ty = F.y0 + 2;
    overworld.season = 'fall';
    const dirt = overworld.setTerrainFeature(new mainModule.HoeDirt(mainModule.DIRT_STATE.WATERED, overworld), tx, ty);
    assert.equal(dirt.plant('951'), true, 'turnip planted on the Overworld field');
    dirt.crop.currentPhase = dirt.crop.phaseDays.length - 1;
    dirt.crop.dayOfCurrentPhase = 0;
    assert.equal(dirt.readyForHarvest(), true);
    player.centerOnTile(tx, ty + 1);
    player.facingDirection = mainModule.FACING.UP;
    player.selectSlot(0);
    drive(engine, 1);
    assert.equal(game.readTouchAction().label, 'HARVEST', 'the smart primary reads HARVEST on the Overworld');
    const harvestedBefore = world.harvested;
    pressSpace();
    assert.equal(dirt.crop ?? null, null, 'the mature turnip left the dirt');
    assert.equal(countItem('(O)950'), 1, 'the turnip landed in the pack');
    assert.equal(world.harvested, harvestedBefore + 1, 'the harvest counter moved');
    assert.match(player.message, /Picked a Turnip/);

    // 2. Overworld shipping: hold the turnip at the bin's front tile and press Space -> it goes
    //    into the shared bin (the overnight sale path) and leaves the hand.
    const turnipSlot = player.items.items.findIndex((s) => s?.qualifiedItemId === '(O)950');
    assert.ok(turnipSlot >= 0);
    player.selectSlot(turnipSlot);
    player.centerOnTile(OVERWORLD_LANDMARKS.shippingBin.x, OVERWORLD_LANDMARKS.shippingBin.y + 1);
    player.facingDirection = mainModule.FACING.UP;
    drive(engine, 1);
    pressSpace();
    assert.equal(world.lastItemShipped?.qualifiedItemId, '(O)950', 'the held turnip shipped into the shared bin');
    assert.equal(world.sharedShippingBin.items.some((i) => i?.qualifiedItemId === '(O)950'), true);
    assert.equal(countItem('(O)950'), 0, 'shipped turnip left the pack');
    assert.match(game.state.toast, /Shipped Turnip/);

    // 3. Duskbell gamble + harvest verdicts through KeyT (a clear Night 3 rollover):
    //    a torch-lit mature Duskbell blooms (O)972; a dark one withers to (O)973.
    session.state.daysPlayed = 3;
    session.state.progression.day1IntroDone = true;
    session.state.progression.beatIndex = 4;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    const litX = F.x0 + 3;
    const litY = F.y0 + 3;
    const darkX = F.x1 - 2;
    const darkY = F.y1 - 1;
    const plantDuskbell = (x, y) => {
      const d = overworld.setTerrainFeature(new mainModule.HoeDirt(mainModule.DIRT_STATE.WATERED, overworld), x, y);
      assert.equal(d.plant('970'), true, `Duskbell planted at ${x},${y}`);
      d.crop.currentPhase = d.crop.phaseDays.length - 1;
      d.crop.dayOfCurrentPhase = 0;
      return d;
    };
    const litDirt = plantDuskbell(litX, litY);
    const darkDirt = plantDuskbell(darkX, darkY);
    lightRegistryModule.placeLight(session.state.night.lightRegistry, {
      locationKey: OVERWORLD_KEY, x: litX, y: litY - 1, kind: 'torch', nightsLeft: 2,
    });
    game.world.clock = 720;
    keys.down('KeyT');
    keys.up('KeyT');
    drive(engine, 90);
    assert.equal(game.state.sleeping, false, 'woke from the rollover');
    assert.equal(litDirt.crop.gamble, 'bloomed', 'torch-lit Duskbell bloomed overnight');
    assert.equal(darkDirt.crop.gamble, 'withered', 'dark Duskbell withered overnight');
    assert.equal(game.state.lastDuskGamble.bloomed, 1);
    assert.equal(game.state.lastDuskGamble.withered, 1);
    assert.match(game.state.toast, /Duskbells overnight: 1 Duskbell bloomed, 1 withered to husk/);
    // Harvest the bloomed one and the husk: the verdict picks the item.
    player.centerOnTile(litX, litY + 1);
    player.facingDirection = mainModule.FACING.UP;
    player.selectSlot(0);
    drive(engine, 1);
    pressSpace();
    assert.equal(countItem('(O)972'), 1, 'the bloomed Duskbell yields a Duskbell Bloom');
    assert.match(player.message, /Duskbell Bloom/);
    player.centerOnTile(darkX, darkY + 1);
    player.facingDirection = mainModule.FACING.UP;
    drive(engine, 1);
    pressSpace();
    assert.equal(countItem('(O)973'), 1, 'the withered Duskbell yields a Hollow Husk');
    assert.match(player.message, /Hollow Husk/);
    // A Duskbell harvested before the gamble yields the safe (O)971.
    const safeDirt = plantDuskbell(F.x0 + 5, F.y0 + 3);
    player.centerOnTile(F.x0 + 5, F.y0 + 4);
    player.facingDirection = mainModule.FACING.UP;
    drive(engine, 1);
    pressSpace();
    assert.equal(countItem('(O)971'), 1, 'an un-gambled Duskbell yields the safe Duskbell');
    assert.equal(safeDirt.crop ?? null, null);

    // 4. Storm porch knock: Storm Night 4 at 22:31 starts the knock on the Overworld; the tell line
    //    matches the deterministic outcome; answering the farmhouse door resolves it (both arms).
    session.state.daysPlayed = 4;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    game.state.scarecrowTonight = null;
    game.state.scarecrowAttemptedDay = 4; // not a scarecrow night anyway; keep the field clear
    player.centerOnTile(OVERWORLD_LANDMARKS.farmhouseDoor.x, OVERWORLD_LANDMARKS.farmhouseDoor.y + 1);
    player.facingDirection = mainModule.FACING.UP;
    game.world.clock = paranoiaModule.PORCH_KNOCK.startMinute + 1;
    game.state.audioPrevMinute = game.world.clock;
    game.state.phase = 'night';
    drive(engine, 1);
    const expectedMimic = paranoiaModule.porchKnockOutcomeAt({ daysPlayed: 4, seed: world.seed ?? 0 }).mimic;
    assert.ok(game.state.porchKnock != null, 'the Storm porch knock started inside the window');
    assert.equal(game.state.porchKnock.outcome, expectedMimic ? 'mimic' : 'traveller', 'outcome matches the pure rule');
    assert.match(game.state.toast, /knocks at the farmhouse door/);
    // The start toast survives the next ticks (the tell pulse is seeded to 0 at start); the first
    // tell line arrives on the next 3.6 s cycle.
    drive(engine, 3);
    assert.match(game.state.toast, /knocks at the farmhouse door/, 'start toast is not clobbered by an instant tell');
    assert.equal(game.state.porchKnockTellPulse, 0, 'tell pulse seeded so the first tell waits for cycle 1');
    game.state.porchKnock.elapsedMs = paranoiaModule.PORCH_KNOCK.tellEveryMs + 50;
    drive(engine, 1);
    assert.equal(game.state.porchKnockTellPulse, 1, 'the tell lands on cycle 1');
    assert.match(game.state.toast, expectedMimic ? /No voice/ : /voice under the rain/, 'the tell line names the truth');
    assert.match(game.state.promptText, /Answer the door/, 'the facing door prompts Answer the door');
    const bloomsBefore = countItem('(O)972');
    const seedsBefore = countItem('(O)970');
    keys.down('KeyE');
    drive(engine, 1);
    keys.up('KeyE');
    drive(engine, 1);
    assert.equal(game.state.porchKnock, null, 'answering resolved the knock');
    if (expectedMimic) {
      const ambush = overworld.characters.filter((c) => c.isMonster === true && c.porchAmbush === true);
      assert.equal(ambush.length, 2, 'a mimic door spills out two Blight-Crawlers');
      assert.match(game.state.toast, /Blight-Crawlers spill out/);
      for (const c of ambush) overworld.removeCharacter(c);
    } else {
      assert.equal(countItem('(O)972'), bloomsBefore + 1, 'the traveller gifts a Duskbell Bloom');
      assert.equal(countItem('(O)970'), seedsBefore + 2, 'the traveller gifts two Duskbell Seeds');
      assert.match(game.state.toast, /soaked traveller/);
    }
    // The other arm, forced for coverage (the deterministic seed only picks one on Night 4).
    game.state.porchKnock = { outcome: expectedMimic ? 'traveller' : 'mimic', startedMinute: 1351, elapsedMs: 0 };
    game.state.porchKnockDoneDay = 0;
    const b2 = countItem('(O)972');
    const s2 = countItem('(O)970');
    keys.down('KeyE');
    drive(engine, 1);
    keys.up('KeyE');
    drive(engine, 1);
    if (expectedMimic) {
      assert.equal(countItem('(O)972'), b2 + 1);
      assert.equal(countItem('(O)970'), s2 + 2);
    } else {
      const ambush = overworld.characters.filter((c) => c.isMonster === true && c.porchAmbush === true);
      assert.equal(ambush.length, 2);
      for (const c of ambush) overworld.removeCharacter(c);
    }
    // Unanswered: the window closes at 23:15 and the knock fades.
    game.state.porchKnock = { outcome: 'mimic', startedMinute: 1351, elapsedMs: 0 };
    game.state.porchKnockDoneDay = 0;
    game.world.clock = paranoiaModule.PORCH_KNOCK.endMinute;
    game.state.audioPrevMinute = game.world.clock;
    drive(engine, 1);
    assert.equal(game.state.porchKnock, null, 'the knock stops at 23:15');
    assert.match(game.state.toast, /knocking stops/);
    assert.equal(game.state.porchKnockDoneDay, 4, 'the per-night latch closes');
    // Same night again: no second knock.
    game.world.clock = paranoiaModule.PORCH_KNOCK.startMinute + 5;
    game.state.audioPrevMinute = game.world.clock;
    drive(engine, 2);
    assert.equal(game.state.porchKnock, null, 'the knock fires once per Storm Night');

    // 5. Scarecrow Night (Night 7): the figure stands on a field-edge socket. Try seeds until both
    //    the real-guardian and the disguised-mimic arms have been exercised through the shell.
    session.state.daysPlayed = 7;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    const sockets = paranoiaModule.scarecrowSockets(F);
    const cleanupScarecrow = () => {
      const s = game.state.scarecrowTonight;
      if (s == null) return;
      if (s.mimic === true && s.monster != null) overworld.removeCharacter(s.monster);
      else if (s.tile != null) overworld.removeObjectAt(s.tile.x, s.tile.y);
      game.state.scarecrowTonight = null;
      game.state.scarecrowAttemptedDay = 0;
    };
    let sawReal = false;
    let sawMimic = false;
    const savedSeed = world.seed;
    for (let seed = 1; seed <= 4 && !(sawReal && sawMimic); seed++) {
      cleanupScarecrow();
      world.seed = seed;
      game.world.clock = 1200;
      game.state.audioPrevMinute = game.world.clock;
      game.state.phase = 'night';
      drive(engine, 1);
      const s = game.state.scarecrowTonight;
      assert.ok(s != null, `seed ${seed}: a scarecrow stood on Night 7`);
      assert.ok(sockets.some((t) => t.x === s.tile.x && t.y === s.tile.y), 'the figure stands on a field-edge socket');
      if (s.mimic === true) {
        sawMimic = true;
        assert.equal(s.monster?.archetype, 'scarecrowMimic');
        assert.equal(s.monster.disguised, true);
        assert.equal(s.monster.outdoorRaid === true, false, 'the mimic never joins the raid cap pool');
        assert.equal(s.monster.threatTelegraph, 0, 'no danger telegraph while disguised');
        // A valid kill counts as a night thing turned back.
        game.noteKilledMonsters([s.monster]);
        assert.ok(game.state.nightStats.monstersKilled >= 1);
      } else {
        sawReal = true;
        assert.equal(overworld.getObjectAt(s.tile.x, s.tile.y)?.kind, 'scarecrow', 'a real scarecrow is a solid prop');
        // The real one wards crops: a Crawler AI ctx from the shell would carry its tile as cropWards.
        assert.equal(paranoiaModule.cropWardCovers([{ x: s.tile.x, y: s.tile.y, radius: paranoiaModule.SCARECROW_NIGHT.wardRadius }], s.tile.x, s.tile.y), true);
      }
    }
    assert.equal(sawReal && sawMimic, true, 'both the real scarecrow and the mimic spawned across seeds');
    world.seed = savedSeed;
    cleanupScarecrow();
    // 6. Resets: KeyR clears the paranoia hints / knock latches and the last gamble readout.
    game.state.tellHints.wisp = true;
    game.state.duskbellHinted = true;
    keys.down('KeyR');
    keys.up('KeyR');
    drive(engine, 1);
    assert.equal(game.state.tellHints.wisp, false, 'KeyR resets the tell hints');
    assert.equal(game.state.duskbellHinted, false, 'KeyR resets the Duskbell hint latch');
    assert.equal(game.state.lastDuskGamble, null, 'KeyR clears the last gamble readout');
    assert.equal(game.state.scarecrowTonight, null, 'KeyR leaves no scarecrow behind');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

check('M20 The Valley\'s Week: Sunday Harvest Table (prop sync, 1.5x payout, refusals, 09:00-15:00 gathering), Sunday-night Hollow Tide spawns + forecast/report flag, KeyR cleanup', () => {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {}, dataset: {} };
  try {
    const game = mainModule.startGame({ canvas });
    const engine = game.engine;
    const { session, player, world } = game;
    engine.stop();
    own(engine);
    engine.start();
    keys.down('Enter');
    keys.up('Enter');
    drive(engine, 2);
    assert.equal(game.state.screen, 'playing');
    const overworld = session.locations.get(OVERWORLD_KEY);
    const table = OVERWORLD_LANDMARKS.harvestTable;
    const countItem = (id) => (player.items?.asArray?.() ?? []).reduce((n, it) => n + (it?.qualifiedItemId === id ? (it.stack ?? 0) : 0), 0);
    const actorOf = (id) => overworld.characters.find((c) => c?.isNpc === true && c.npcId === id) ?? null;
    const pressE = () => {
      keys.down('KeyE');
      drive(engine, 1);
      keys.up('KeyE');
      drive(engine, 1);
    };

    // 1. Monday (Fall 1, the boot date): no Harvest Table on the town green.
    assert.equal(overworld.getObjectAt(table.x, table.y), null, 'no table on a Monday');
    assert.equal(overworld.interactableAt(table.x, table.y), null, 'no table interactable on a Monday');

    // 2. Fall 7 (Sunday): syncHarvestTable sets the prop + interactable (idempotent).
    session.state.date.dayOfMonth = 7;
    session.state.daysPlayed = 7;
    session.state.progression.day1IntroDone = true;
    session.state.progression.beatIndex = 4;
    session.state.beacons = { homestead: false, woods: false, mine: false };
    game.syncHarvestTable();
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind, 'harvestTable', 'the table prop stands on Sunday');
    assert.equal(overworld.interactableAt(table.x, table.y)?.kind, 'harvestTable');
    game.syncHarvestTable();
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind, 'harvestTable', 'sync is idempotent');

    // 3. Sunday 10:00: the four townsfolk stand at their seats, the prompt reads Share, the touch
    //    primary reads SHARE.
    world.clock = 600;
    game.state.phase = 'day';
    game.state.audioPrevMinute = 600;
    player.centerOnTile(table.x, table.y + 1);
    player.facingDirection = mainModule.FACING.UP;
    drive(engine, 2);
    const at = (c) => `${c.tilePoint.x},${c.tilePoint.y}`;
    assert.equal(at(actorOf('clara')), `${table.x - 1},${table.y + 1}`, 'Clara stands at her table seat');
    assert.equal(at(actorOf('marge')), `${table.x + 1},${table.y + 1}`, 'Marge stands at her table seat');
    assert.equal(at(actorOf('gideon')), `${table.x - 1},${table.y}`, 'Gideon stands at his table seat');
    assert.equal(at(actorOf('vance')), `${table.x + 1},${table.y}`, 'Vance stands at his table seat');
    // Every gathered townsperson FACES the table (up for Clara/Marge below it, right for Gideon on
    // its left, left for Vance on its right) — the stationary branch honours the seat facing.
    assert.equal(actorOf('clara').facingDirection, mainModule.FACING.UP, 'Clara faces up at the table');
    assert.equal(actorOf('marge').facingDirection, mainModule.FACING.UP, 'Marge faces up at the table');
    assert.equal(actorOf('gideon').facingDirection, mainModule.FACING.RIGHT, 'Gideon faces right at the table');
    assert.equal(actorOf('vance').facingDirection, mainModule.FACING.LEFT, 'Vance faces left at the table');
    assert.equal(game.readTouchAction().label, 'SHARE', 'the smart primary reads SHARE at the table');
    assert.match(game.state.promptText, /Share at the Harvest Table/);

    // 4. Payout: 3 turnips in one stack pay 3 * 50 * 1.5 = 225g on the spot, and the stack leaves.
    player.addItemToInventoryBool(new StObject({ name: 'Turnip', qualifiedItemId: '(O)950', stack: 3, price: 50, type: 'Vegetable' }));
    player.selectSlot(player.items.items.findIndex((s) => s?.qualifiedItemId === '(O)950'));
    const goldBefore = world.coins;
    pressE();
    assert.equal(world.coins - goldBefore, 225, 'the Harvest Table pays half again (225g for 3 turnips)');
    assert.equal(countItem('(O)950'), 0, 'the shared stack left the pack');
    assert.match(game.state.toast, /pays 225g \(half again its 150g worth\)/);

    // 5. Refusals: seeds are not produce; after the 5:30 bell the table is closed.
    player.addItemToInventoryBool(new StObject({ name: 'Turnip Seeds', qualifiedItemId: '(O)951', stack: 4, price: 30, type: 'Resource' }));
    player.selectSlot(player.items.items.findIndex((s) => s?.qualifiedItemId === '(O)951'));
    pressE();
    assert.match(game.state.toast, /wants the harvest itself/, 'seeds are refused');
    assert.equal(countItem('(O)951'), 4, 'a refused stack stays in the pack');
    player.addItemToInventoryBool(new StObject({ name: 'Turnip', qualifiedItemId: '(O)950', stack: 1, price: 50, type: 'Vegetable' }));
    player.selectSlot(player.items.items.findIndex((s) => s?.qualifiedItemId === '(O)950'));
    world.clock = 1065; // 17:45 — past the 17:30 close
    game.state.audioPrevMinute = 1065;
    drive(engine, 1);
    const goldBeforeClosed = world.coins;
    pressE();
    assert.match(game.state.toast, /cleared for the evening/, 'closed after 17:30');
    assert.equal(countItem('(O)950'), 1, 'a closed-table press consumes nothing');
    assert.equal(world.coins, goldBeforeClosed, 'no gold after closing');

    // 6. The gathering ends at 15:00: Clara leaves her seat for her routine.
    world.clock = 960;
    game.state.audioPrevMinute = 960;
    drive(engine, 2);
    assert.notEqual(at(actorOf('clara')), `${table.x - 1},${table.y + 1}`, 'Clara leaves the table after 15:00');

    // 7. Sunday night (Night 7) Hollow Tide: at the nightfall edge the forecast carries the tide
    //    (quiet base), nightStats.hollowTide flips, the tide wave + one Hollowed spawn alongside the
    //    normal raid (their own pools: the raid cap is untouched).
    player.centerOnTile(table.x, table.y + 1);
    world.clock = hollowClockModule.NIGHTFALL_MINUTE - 0.5;
    game.state.phase = 'dusk';
    game.state.audioPrevMinute = world.clock;
    drive(engine, 1);
    world.clock = hollowClockModule.NIGHTFALL_MINUTE + 0.1;
    drive(engine, 1);
    assert.equal(game.isHollowTideNow(), true, 'Night 7 is a Hollow Tide night');
    assert.equal(game.state.nightStats.hollowTide, true, 'nightStats flags the Hollow Tide');
    assert.equal(game.state.nightStats.forecastId, 'quiet', 'Night 7 cycle 0 keeps its base Quiet identity');
    assert.match(game.state.toast, /Hollow Tide rises/);
    const monsters = overworld.characters.filter((c) => c?.isMonster === true);
    const tideHollowed = monsters.filter((c) => c.hollowTideHollowed === true);
    const tideCrawlers = monsters.filter((c) => c.hollowTideCrawler === true);
    const raidParty = monsters.filter((c) => c.outdoorRaid === true && c.hollowTideHollowed !== true && c.hollowTideCrawler !== true);
    assert.equal(tideHollowed.length, 1, 'one Hollowed rises with the tide');
    assert.equal(tideHollowed[0].archetype, 'hollowed');
    assert.equal(tideHollowed[0].outdoorRaid, true, 'the tide Hollowed clears with the raid at dawn');
    assert.ok(tideCrawlers.length >= 1 && tideCrawlers.length <= 2, `the tide wave Crawlers spawned (${tideCrawlers.length})`);
    assert.equal(tideCrawlers.every((c) => c.outdoorRaid === true), true);
    assert.ok(raidParty.length >= 1 && raidParty.length <= 3, `the normal raid stays in its own pool (${raidParty.length})`);
    // The forecast/hud reads the tide; a repeat call never double-spawns the tide.
    assert.equal(game.forecastNow().hollowTide, true);
    assert.match(game.forecastNow().hud, /Hollow Tide/);
    assert.equal(game.spawnHollowTide().hollowed, 0, 'the night already has its Hollowed');

    // 8. KeyT -> dawn of Monday (Day 8): the Morning Report carries the · Hollow Tide tag + note,
    //    the table prop/interactable are cleaned away at dawn and the tide monsters leave.
    keys.down('KeyT');
    keys.up('KeyT');
    drive(engine, 90);
    assert.equal(game.state.sleeping, false, 'woke from the Sunday-night rollover');
    const report = game.state.lastMorningReport;
    assert.ok(report != null, 'dawn built the Morning Report');
    assert.equal(report.subtitle, 'Night 7 · Quiet Night · Hollow Tide', 'Morning Report subtitle tags the tide');
    assert.ok(report.notes.some((n) => /The Hollow Tide rose — a Hollowed walked with it\./.test(n)), 'Morning Report notes the tide');
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind === 'harvestTable', false, 'the Monday dawn removes the table prop');
    assert.equal(overworld.interactableAt(table.x, table.y)?.kind === 'harvestTable', false, 'the Monday dawn removes the table interactable');
    assert.equal(overworld.characters.some((c) => c?.isMonster === true && (c.hollowTideCrawler === true || c.hollowTideHollowed === true)), false, 'dawn clears the tide spawns');

    // 9. Re-arm a Sunday night and let the QA seam spawn the tide; KeyR (fresh run, Fall 1 Monday)
    //    cleans the table away, clears the tide monsters and turns the tide off; spawnHollowTide
    //    off a tide night is a no-op.
    session.state.date.dayOfMonth = 7;
    session.state.daysPlayed = 7;
    game.syncHarvestTable();
    world.clock = 1200;
    game.state.audioPrevMinute = 1200;
    game.state.phase = 'night';
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind, 'harvestTable', 'the re-armed Sunday has its table');
    const rearmed = game.spawnHollowTide();
    assert.equal(rearmed.hollowed, 1, 'the QA seam spawns the tide Hollowed on a Sunday night');
    assert.equal(overworld.characters.some((c) => c?.isMonster === true && c.hollowTideHollowed === true), true);
    keys.down('KeyR');
    keys.up('KeyR');
    drive(engine, 1);
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind === 'harvestTable', false, 'KeyR removes the Sunday table');
    assert.equal(overworld.interactableAt(table.x, table.y)?.kind === 'harvestTable', false, 'KeyR removes the table interactable');
    assert.equal(game.isHollowTideNow(), false, 'a fresh Monday run is no tide night');
    assert.equal(overworld.characters.some((c) => c?.isMonster === true && (c.hollowTideCrawler === true || c.hollowTideHollowed === true)), false, 'KeyR clears the tide spawns');
    assert.equal(game.spawnHollowTide().hollowed, 0, 'spawnHollowTide is a no-op off a tide night');

    // 10. A Saturday-night pass-out wakes on Sunday with Vance's rescue line as the last word — the
    //     Sunday Harvest Table toast must not overwrite it (fromFail guard), while the table prop
    //     still appears and the forecast still carries the Hollow Tide.
    session.state.date.dayOfMonth = 6;
    session.state.daysPlayed = 6;
    game.syncHarvestTable(); // Saturday: no table
    world.clock = DAY_END_MINUTE - 0.05;
    game.state.audioPrevMinute = world.clock;
    game.state.phase = 'night';
    drive(engine, 2);
    drive(engine, 90);
    assert.equal(game.state.sleeping, false, 'woke from the Saturday pass-out');
    assert.equal(session.state.date.dayOfMonth, 7, 'the pass-out rolled into Sunday');
    assert.match(game.state.toast, /Vance found you passed out/, 'the rescue line keeps the last word on a Sunday fail wake');
    assert.equal(/^Sunday —/.test(game.state.toast), false, 'the Sunday table toast did not clobber the rescue line');
    assert.equal(overworld.getObjectAt(table.x, table.y)?.kind, 'harvestTable', 'the Sunday table appears even after a fail wake');
    assert.equal(game.forecastNow().hollowTide, true, 'Sunday still forecasts the Hollow Tide');
  } finally {
    doc.getElementById = savedGetElementById;
    doc.documentElement = savedDocumentElement;
  }
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

console.log(results.join('\n'));
const failed = results.filter((line) => line.startsWith('FAIL')).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
