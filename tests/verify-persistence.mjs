/**
 * verify-persistence.mjs - Phase 15: the versioned save/load persistence layer.
 *
 * Three layers, checked in dependency order:
 *
 *  1. `engine/SaveManager.js` - the game-agnostic manager: envelope shape, the id rule,
 *     the typed rejection codes (never raw throws), the forward-only migration chain, the
 *     read-only load contract, and the storage adapter (`MemoryStorage`, the throwing-adapter
 *     fallbacks, and `createBrowserStorage`'s localStorage probe with its prefix stripping).
 *  2. The `GameSession` seams - `exportSnapshot` / `importSnapshot` with the `NO_SERIALIZER`
 *     rejection, the validate-before-mutate gate (`VALIDATION_FAILED`), and the canonical
 *     `SNAPSHOT_IMPORTED` event ordering (validate -> deserialize -> emit).
 *  3. The serializers - the Stardew demo's lossless snapshot driven through the REAL game under
 *     the DOM stubs (SAVE_GAME -> mutate -> LOAD_GAME, the mine-shaft lobby landing, the clock
 *     persistence, the validate gate, the sleep auto-save on KeyT, the F6 quick-load and the title
 *     Continue), and a minimal second-game ruleset defined inline as the proof that the engine
 *     layer is game-agnostic: its ruleset carries NO save commands at all - the host drives the
 *     engine seams directly.
 *
 * Headless notes: the stub document has no `body`, so `createSaveOverlay` answers `null` and
 * every overlay call site optional-chains - the F5 case is pinned as a safe no-op here, and
 * the overlay itself is browser-smoke territory. `createBrowserStorage` probes
 * `globalThis.localStorage`, which this suite installs only inside the probe check and removes
 * again, so the games' managers fall back to `MemoryStorage` everywhere else.
 */

import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';

// ---------------- minimal DOM stubs (verify-engine's pattern, trimmed) ----------------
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

/** Set by own() so queued frames remember which engine queued them. */
let currentOwner = null;

function makeCtx(canvas) {
  const calls = { clearRect: [], fillRect: [], drawImage: [], fillText: [], setTransform: [], strokeRect: [] };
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
    createRadialGradient() { return gradient; },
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
setMaxListeners(100, win);
win.innerWidth = 1600;
win.innerHeight = 900;
win.matchMedia = undefined;
globalThis.window = win;
globalThis.ResizeObserver = undefined;

const doc = new StubTarget();
setMaxListeners(100, doc);
doc.hidden = false;
doc.createElement = (tag) => (tag === 'canvas' ? makeCanvas() : {});
globalThis.document = doc;

// The raw key events carry the real `preventDefault`, so the F5/F6 cases' swallow of the
// browser's reload key is assertable via `defaultPrevented`. `cancelable: true` matches the
// browser: a non-cancelable Event's `preventDefault()` is a silent no-op.
const keys = {
  down(code) {
    const event = new Event('keydown', { cancelable: true });
    event.code = code;
    win.dispatchEvent(event);
    return event;
  },
  up(code) {
    const event = new Event('keyup', { cancelable: true });
    event.code = code;
    win.dispatchEvent(event);
    return event;
  },
};

const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;

// The engine first, then the games' modules - importing the demo game proves the whole graph
// parses headlessly (its auto-boot guard needs `document.getElementById`, which the stub
// deliberately omits until the game checks install it).
const { GameSession } = await import('../engine/GameSession.js');
const {
  SaveManager,
  MemoryStorage,
  createBrowserStorage,
  SaveError,
  SAVE_ERROR_CODES,
  SAVE_FORMAT,
} = await import('../engine/SaveManager.js');
const { stardewDemoRuleset } = await import('../games/harvest-hollow/ruleset/index.js');
const {
  SAVE_GAME_TAG,
  SAVE_GAME_VERSION,
  stardewSerializer,
} = await import('../games/harvest-hollow/ruleset/serializer.js');
const { DAY_START_MINUTE } = await import('../games/harvest-hollow/constants.js');
const mainModule = await import('../games/harvest-hollow/main.js');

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
  currentOwner = token;
  return engine;
}

/** Drives exactly `frames` rAF callbacks belonging to `engine`. */
function drive(engine, frames, stepMs = 1000 / 60) {
  for (let driven = 0; driven < frames; driven++) {
    const index = rafQueue.findIndex((entry) => entry.owner === engine._ownerToken);
    if (index === -1) throw new Error(`engine queued no further frames after ${driven} of ${frames}`);
    const [entry] = rafQueue.splice(index, 1);
    // +1ns per frame keeps the synthetic clock strictly above the fixed-step boundary (the
    // verify-engine note: a plain += can land a delta ~2.4e-12ms under one step and freeze the
    // accumulator test by a hair).
    now += stepMs + 1e-6;
    entry.cb(now);
  }
}

/**
 * Runs `fn` and asserts the throw is a SaveError-shaped rejection carrying `code`: the project
 * checks `err?.code` / `err?.name`, never `instanceof` (the porting audit's cross-module rule),
 * so this is the same test the call sites make.
 */
function expectSaveCode(fn, code) {
  let threw = null;
  try {
    fn();
  } catch (err) {
    threw = err;
  }
  assert.ok(threw != null, `expected a rejection with code ${code}, but nothing threw`);
  assert.equal(threw.name, 'SaveError', `expected name 'SaveError', got '${String(threw.name)}'`);
  assert.equal(threw.code, code, `expected code ${code}, got ${String(threw.code)}`);
  return threw;
}

// ---------------------------------------------------------------------------
// Layer 1: the engine's SaveManager
// ---------------------------------------------------------------------------

check('the error code set is frozen and every code is its own name', () => {
  assert.ok(Object.isFrozen(SAVE_ERROR_CODES), 'SAVE_ERROR_CODES must be frozen');
  for (const [key, value] of Object.entries(SAVE_ERROR_CODES)) {
    assert.equal(key, value, `code ${key} must equal its value`);
  }
  const err = new SaveError(SAVE_ERROR_CODES.NOT_FOUND, 'probe');
  assert.equal(err.name, 'SaveError');
  assert.equal(err.code, 'NOT_FOUND');
  assert.ok(err instanceof Error, 'SaveError extends Error');
});

check('keyFor composes namespace:slot and enforces the id rule', () => {
  const mgr = new SaveManager({ namespace: 'demo' });
  assert.equal(mgr.keyFor('auto'), 'demo:auto');
  assert.equal(mgr.keyFor('manual-1_x'), 'demo:manual-1_x');
  expectSaveCode(() => mgr.keyFor('slot 1'), 'INVALID_SLOT');
  expectSaveCode(() => mgr.keyFor(''), 'INVALID_SLOT');
  expectSaveCode(() => mgr.keyFor('a'.repeat(65)), 'INVALID_SLOT');
  expectSaveCode(() => mgr.keyFor(42), 'INVALID_SLOT');
  expectSaveCode(() => mgr.keyFor(null), 'INVALID_SLOT');
});

check('the constructor rejects a bad namespace or version with typed codes', () => {
  expectSaveCode(() => new SaveManager({ namespace: 'bad namespace' }), 'INVALID_NAMESPACE');
  expectSaveCode(() => new SaveManager({ namespace: '' }), 'INVALID_NAMESPACE');
  expectSaveCode(() => new SaveManager({ version: 0 }), 'UNSUPPORTED_VERSION');
  expectSaveCode(() => new SaveManager({ version: 1.5 }), 'UNSUPPORTED_VERSION');
  expectSaveCode(() => new SaveManager({ version: -1 }), 'UNSUPPORTED_VERSION');
});

check('save/load round-trips the envelope through JSON', () => {
  const storage = new MemoryStorage();
  const mgr = new SaveManager({ storage, namespace: 'demo', version: 1 });
  const receipt = mgr.save('slot1', { n: 5, items: [1, 2], nested: { deep: true } }, { date: 'Y1 S0 D1' });
  assert.equal(receipt.slot, 'slot1');
  assert.deepEqual(receipt.summary, { date: 'Y1 S0 D1' });
  assert.ok(!Number.isNaN(Date.parse(receipt.savedAt)), 'savedAt must be an ISO timestamp');

  const env = mgr.load('slot1');
  assert.equal(env.format, SAVE_FORMAT);
  assert.equal(env.version, 1);
  assert.equal(env.namespace, 'demo');
  assert.equal(env.savedAt, receipt.savedAt);
  assert.deepEqual(env.summary, { date: 'Y1 S0 D1' });
  assert.deepEqual(env.payload, { n: 5, items: [1, 2], nested: { deep: true } });
  // The envelope survives a full JSON round-trip byte-for-byte (no classes, no undefined).
  assert.deepEqual(JSON.parse(JSON.stringify(env)), env);
});

check('listSlots reports corrupt slots without hiding the good ones', () => {
  const storage = new MemoryStorage();
  const mgr = new SaveManager({ storage, namespace: 'demo' });
  mgr.save('good', { n: 1 }, { date: 'Y1 S0 D1' });
  storage.setItem('demo:bad', 'not json at all');
  storage.setItem('other:foreign', 'ignored');
  storage.setItem('demo:has space', 'a key this manager would never write');

  const slots = mgr.listSlots();
  assert.equal(slots.length, 2, `expected exactly 2 visible slots, got ${slots.length}`);
  const good = slots.find((entry) => entry.slot === 'good');
  const bad = slots.find((entry) => entry.slot === 'bad');
  assert.ok(good && bad, 'both the good and the corrupt slot must be listed');
  assert.equal(good.corrupt, false);
  assert.deepEqual(good.summary, { date: 'Y1 S0 D1' });
  assert.ok(good.savedAt != null);
  assert.equal(bad.corrupt, true);
  assert.equal(typeof bad.error, 'string');
  assert.equal(bad.savedAt, null);
});

check('corrupt, foreign-format and foreign-namespace slots are rejected with typed codes', () => {
  const storage = new MemoryStorage();
  const mgr = new SaveManager({ storage, namespace: 'demo' });
  storage.setItem('demo:junk', 'not json');
  storage.setItem('demo:array', '[1,2,3]');
  storage.setItem('demo:null', 'null');
  storage.setItem(
    'demo:foreign',
    JSON.stringify({ format: 'some-other-format', version: 1, namespace: 'demo', payload: {} }),
  );
  expectSaveCode(() => mgr.load('junk'), 'CORRUPT_SAVE');
  expectSaveCode(() => mgr.load('array'), 'CORRUPT_SAVE');
  expectSaveCode(() => mgr.load('null'), 'CORRUPT_SAVE');
  expectSaveCode(() => mgr.load('foreign'), 'CORRUPT_SAVE');
  expectSaveCode(() => mgr.load('missing'), 'NOT_FOUND');

  // Another namespace's envelope sitting in THIS namespace's key: NAMESPACE_MISMATCH, not
  // CORRUPT_SAVE. (Managers compose their own keys, so the foreign envelope is planted by hand.)
  storage.setItem(
    'demo:shared',
    JSON.stringify({ format: SAVE_FORMAT, version: 1, namespace: 'other', savedAt: new Date(0).toISOString(), summary: null, payload: { n: 1 } }),
  );
  expectSaveCode(() => mgr.load('shared'), 'NAMESPACE_MISMATCH');
});

check('the version gate rejects newer, pre-1 and broken chains; migrations run forward-only and load stays read-only', () => {
  const storage = new MemoryStorage();
  const write = (slot, envelope) => storage.setItem(`demo:${slot}`, JSON.stringify(envelope));
  const base = (version, payload) => ({
    format: SAVE_FORMAT,
    version,
    namespace: 'demo',
    savedAt: new Date(0).toISOString(),
    summary: null,
    payload,
  });

  write('newer', base(2, { n: 1 }));
  write('zero', base(0, { n: 1 }));
  write('old', base(1, { n: 1 }));

  const v1 = new SaveManager({ storage, namespace: 'demo', version: 1 });
  expectSaveCode(() => v1.load('newer'), 'UNSUPPORTED_VERSION');
  expectSaveCode(() => v1.load('zero'), 'UNSUPPORTED_VERSION');

  // A v3 manager with the full chain walks v1 -> v2 -> v3, one step per version.
  const v3 = new SaveManager({
    storage,
    namespace: 'demo',
    version: 3,
    migrations: {
      1: (payload) => ({ ...payload, n: payload.n + 10 }),
      2: (payload) => ({ ...payload, migrated: true }),
    },
  });
  const env = v3.load('old');
  assert.equal(env.version, 3, 'the envelope reports the manager\'s current version after migration');
  assert.equal(env.payload.n, 11);
  assert.equal(env.payload.migrated, true);
  // Read-only: the stored bytes still say version 1 - only save/importJson write.
  assert.equal(JSON.parse(storage.getItem('demo:old')).version, 1);

  // The same v1 slot against a manager whose chain breaks at v2: refused, never half-migrated.
  const broken = new SaveManager({ storage, namespace: 'demo', version: 3, migrations: { 1: (p) => p } });
  expectSaveCode(() => broken.load('old'), 'UNSUPPORTED_VERSION');
});

check('a migration that throws surfaces as typed CORRUPT_SAVE, and importJson rejects an invalid slot before parsing', () => {
  const storage = new MemoryStorage();
  storage.setItem(
    'demo:old',
    JSON.stringify({
      format: SAVE_FORMAT,
      version: 1,
      namespace: 'demo',
      savedAt: new Date(0).toISOString(),
      summary: null,
      payload: { n: 1 },
    }),
  );
  const mgr = new SaveManager({
    storage,
    namespace: 'demo',
    version: 2,
    migrations: { 1: () => { throw new Error('migration boom'); } },
  });
  // The migration's raw error must never leak: callers branch on `err?.code`, so the throw is
  // re-typed as CORRUPT_SAVE (the payload is unreadable at this version).
  expectSaveCode(() => mgr.load('old'), 'CORRUPT_SAVE');

  // importJson validates the slot BEFORE parsing the text: an invalid slot is INVALID_SLOT,
  // never a misleading "slot does not hold valid JSON".
  expectSaveCode(() => mgr.importJson('bad slot', '{"not": json'), 'INVALID_SLOT');
  expectSaveCode(() => mgr.importJson('', '{"not": json'), 'INVALID_SLOT');
  expectSaveCode(() => mgr.importJson(42, '{"not": json'), 'INVALID_SLOT');
});

check('importJson validates before writing and migrates on the way in', () => {
  const storage = new MemoryStorage();
  const mgr = new SaveManager({
    storage,
    namespace: 'demo',
    version: 2,
    migrations: { 1: (payload) => ({ ...payload, migrated: true }) },
  });
  mgr.save('slot', { n: 1 }, { date: 'Y1 S0 D1' });
  const before = storage.getItem('demo:slot');

  // Wrong namespace: rejected, and the existing slot survives byte-for-byte.
  const foreign = JSON.stringify({
    format: SAVE_FORMAT,
    version: 1,
    namespace: 'other',
    savedAt: new Date(0).toISOString(),
    summary: null,
    payload: { n: 9 },
  });
  expectSaveCode(() => mgr.importJson('slot', foreign), 'NAMESPACE_MISMATCH');
  assert.equal(storage.getItem('demo:slot'), before, 'a rejected import must not touch the slot');

  // Right namespace, old version: stored at the manager's current version, payload migrated.
  const old = JSON.stringify({
    format: SAVE_FORMAT,
    version: 1,
    namespace: 'demo',
    savedAt: new Date(0).toISOString(),
    summary: { date: 'Y1 S0 D1' },
    payload: { n: 1 },
  });
  const receipt = mgr.importJson('slot', old);
  assert.equal(receipt.slot, 'slot');
  const env = mgr.load('slot');
  assert.equal(env.version, 2);
  assert.deepEqual(env.payload, { n: 1, migrated: true });
  assert.deepEqual(env.summary, { date: 'Y1 S0 D1' });

  expectSaveCode(() => mgr.importJson('slot', 42), 'CORRUPT_SAVE');
});

check('storage failures surface as typed SaveErrors, never raw throws', () => {
  // A hostile writer (quota / private mode): the write is refused with the typed code.
  const hostile = new SaveManager({
    storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {}, keys: () => [] },
    namespace: 'demo',
  });
  expectSaveCode(() => hostile.save('slot', { n: 1 }, null), 'STORAGE_WRITE_FAILED');
  // A payload JSON cannot serialise (a cycle) is refused the same way, before the adapter.
  const circular = { n: 1 };
  circular.self = circular;
  expectSaveCode(() => hostile.save('slot', circular, null), 'STORAGE_WRITE_FAILED');
  // A reader that throws reads as "no save" rather than crashing the load.
  const brokenReader = new SaveManager({
    storage: { getItem: () => { throw new Error('SecurityError'); }, setItem: () => {}, removeItem: () => {}, keys: () => { throw new Error('SecurityError'); } },
    namespace: 'demo',
  });
  expectSaveCode(() => brokenReader.load('slot'), 'NOT_FOUND');
  assert.deepEqual(brokenReader.listSlots(), [], 'a hostile keys() lists nothing, it does not throw');

  // delete is idempotent: true when the slot existed, false when it did not.
  const mgr = new SaveManager({ namespace: 'demo' });
  mgr.save('slot', { n: 1 }, null);
  assert.equal(mgr.delete('slot'), true);
  assert.equal(mgr.delete('slot'), false);
  expectSaveCode(() => mgr.delete('slot 1'), 'INVALID_SLOT');
});

check('createBrowserStorage probes localStorage and falls back to memory when it is hostile', () => {
  // No localStorage at all (Node): the fallback is a working MemoryStorage adapter.
  assert.equal(globalThis.localStorage, undefined, 'the suite must not leave a localStorage behind');
  const fallback = createBrowserStorage('probe:');
  fallback.setItem('demo:slot', 'x');
  assert.equal(fallback.getItem('demo:slot'), 'x');
  assert.deepEqual(fallback.keys(), ['demo:slot']);

  // A working store: the adapter prefixes every key and strips the prefix back off keys().
  const store = new Map();
  globalThis.localStorage = {
    get length() {
      return store.size;
    },
    key(i) {
      return [...store.keys()][i] ?? null;
    },
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
  try {
    const adapter = createBrowserStorage('probe:');
    adapter.setItem('demo:slot', 'x');
    assert.ok(store.has('probe:demo:slot'), 'the logical key must be stored prefixed');
    assert.deepEqual(adapter.keys(), ['demo:slot'], 'keys() un-prefixes back to logical keys');
    assert.equal(store.has('probe:__probe__'), false, 'the write probe must clean up after itself');
    adapter.removeItem('demo:slot');
    assert.equal(store.has('probe:demo:slot'), false);
  } finally {
    delete globalThis.localStorage;
  }

  // A store that throws on WRITE (private mode): the probe fails and the memory fallback takes over.
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('SecurityError');
    },
    removeItem: () => {},
    get length() {
      return 0;
    },
    key: () => null,
  };
  try {
    const fallback = createBrowserStorage('probe:');
    fallback.setItem('demo:slot', 'x');
    assert.equal(fallback.getItem('demo:slot'), 'x', 'the fallback still works under a hostile store');
  } finally {
    delete globalThis.localStorage;
  }
});

// ---------------------------------------------------------------------------
// Layer 2: the GameSession seams
// ---------------------------------------------------------------------------

check('exportSnapshot/importSnapshot reject a ruleset with no serializer, typed NO_SERIALIZER', () => {
  const session = new GameSession({ ruleset: { id: 'bare' } });
  expectSaveCode(() => session.exportSnapshot(), 'NO_SERIALIZER');
  expectSaveCode(() => session.importSnapshot({}), 'NO_SERIALIZER');
  // The saveManager seam is constructor-only infrastructure: it never lands in session.state.
  const withManager = new GameSession({ ruleset: { id: 'bare' }, saveManager: new SaveManager({ namespace: 'x' }) });
  assert.equal(withManager.saveManager.namespace, 'x');
  assert.equal('saveManager' in withManager.state, false, 'the manager must stay out of the state bag');
});

check('importSnapshot runs validate -> deserialize -> SNAPSHOT_IMPORTED, in that order', () => {
  const order = [];
  const session = new GameSession({
    ruleset: {
      id: 'stub',
      createState: () => ({ n: 0 }),
      serializer: {
        serialize: () => {
          order.push('serialize');
          return { game: 'stub', version: 1, n: 7 };
        },
        validate: (s, payload) => {
          order.push('validate');
          return payload?.game === 'stub';
        },
        deserialize: (s, payload) => {
          order.push('deserialize');
          s.state.n = payload.n;
        },
      },
    },
  });
  const seen = [];
  session.onEvent((event) => {
    if (event.type === 'SNAPSHOT_IMPORTED') seen.push(order.slice());
  });

  const payload = session.exportSnapshot();
  assert.deepEqual(payload, { game: 'stub', version: 1, n: 7 });
  const result = session.importSnapshot(payload);
  assert.equal(result, undefined, 'deserialize\'s return value passes through');
  assert.equal(session.state.n, 7, 'deserialize mutated the state');
  assert.deepEqual(order, ['serialize', 'validate', 'deserialize']);
  assert.equal(seen.length, 1, 'SNAPSHOT_IMPORTED fires exactly once');
  assert.deepEqual(seen[0], ['serialize', 'validate', 'deserialize'], 'the event fires after deserialize');
});

check('a validate answer that is not exactly true rejects the payload before any mutation', () => {
  // The gate is `validate(...) !== true` - truthy-but-not-true (1, 'yes') must reject too.
  for (const answer of [false, 1, 'yes', null, undefined]) {
    let deserialized = false;
    const session = new GameSession({
      ruleset: {
        id: 'stub',
        createState: () => ({ n: 0 }),
        serializer: {
          serialize: () => ({ game: 'stub' }),
          validate: () => answer,
          deserialize: (s) => {
            deserialized = true;
            s.state.n = 99;
          },
        },
      },
    });
    expectSaveCode(() => session.importSnapshot({ game: 'stub' }), 'VALIDATION_FAILED');
    assert.equal(deserialized, false, 'deserialize must never run on a rejected payload');
    assert.equal(session.state.n, 0, 'the state must be untouched on a rejected load');
  }
});

check('the Stardew serializer\'s validate answers exactly true for its own payload, false otherwise', () => {
  const valid = { game: SAVE_GAME_TAG, version: SAVE_GAME_VERSION };
  assert.strictEqual(stardewSerializer.validate(null, valid), true, 'a valid payload must be exactly true');
  assert.strictEqual(stardewSerializer.validate(null, null), false);
  assert.strictEqual(stardewSerializer.validate(null, { ...valid, game: 'beacon-dash' }), false, 'another game\'s tag');
  assert.strictEqual(stardewSerializer.validate(null, { ...valid, version: 0 }), false, 'pre-1 version');
  assert.strictEqual(
    stardewSerializer.validate(null, { ...valid, version: SAVE_GAME_VERSION + 1 }),
    false,
    'a future schema this build cannot read',
  );
  assert.strictEqual(stardewSerializer.validate(null, { game: SAVE_GAME_TAG }), false, 'missing version');
});

check('the save commands reject a session with no save manager, typed NO_SAVE_MANAGER', () => {
  const session = new GameSession({ ruleset: stardewDemoRuleset });
  expectSaveCode(() => session.dispatch({ type: 'SAVE_GAME', slot: 'slot1' }), 'NO_SAVE_MANAGER');
  expectSaveCode(() => session.dispatch({ type: 'LOAD_GAME', slot: 'slot1' }), 'NO_SAVE_MANAGER');
  expectSaveCode(() => session.dispatch({ type: 'DELETE_SAVE', slot: 'slot1' }), 'NO_SAVE_MANAGER');
});

// ---------------------------------------------------------------------------
// Layer 3a: a second, minimal ruleset - the engine layer proven game-agnostic
// ---------------------------------------------------------------------------

/** Deterministic test rng, the shape the ported games' streams have. */
function makeTestRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEST_SAVE_TAG = 'second-game';
const TEST_SAVE_VERSION = 1;

/**
 * A minimal non-farming game, defined inline so the proof travels with the test: the
 * engine-reuse proof lives in the test itself. Its ruleset carries NO save commands - the host
 * below drives the engine seams directly (exportSnapshot / saves.save / saves.load /
 * importSnapshot), exactly like a real shell would - and its serializer is the full
 * four-function contract, shaped like the Stardew demo's.
 */
const secondGameRuleset = {
  id: 'second-game',
  commands: {},
  createState: ({ seed = 0 } = {}) => ({
    seed,
    rng: makeTestRng(seed),
    score: 0,
    combo: 0,
    wave: 1,
    pickups: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
    player: { x: 0, y: 0, hp: 3 },
    gameOver: false,
  }),
  serializer: {
    serialize: (session) => ({
      game: TEST_SAVE_TAG,
      version: TEST_SAVE_VERSION,
      seed: session.state.seed,
      score: session.state.score,
      combo: session.state.combo,
      wave: session.state.wave,
      pickups: session.state.pickups.map((p) => ({ ...p })),
      player: { ...session.state.player },
      gameOver: session.state.gameOver,
    }),
    validate: (_session, payload) =>
      payload != null && typeof payload === 'object' && !Array.isArray(payload) &&
      payload.game === TEST_SAVE_TAG &&
      Number.isInteger(payload.version) && payload.version === TEST_SAVE_VERSION &&
      Number.isFinite(payload.seed) && Number.isFinite(payload.score) &&
      Number.isFinite(payload.combo) && Number.isFinite(payload.wave) &&
      Array.isArray(payload.pickups) && payload.pickups.length > 0 &&
      payload.pickups.every((p) => p != null && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)) &&
      payload.player != null && typeof payload.player === 'object' && !Array.isArray(payload.player) &&
      Number.isFinite(payload.player.x) && Number.isFinite(payload.player.y) && Number.isFinite(payload.player.hp),
    deserialize: (session, payload) => {
      const state = session.state;
      state.seed = payload.seed;
      // The rng is a closure the payload cannot carry: rebuild it from the seed, so the stream
      // restarts from its head (the documented trade).
      state.rng = makeTestRng(payload.seed);
      state.score = payload.score;
      state.combo = payload.combo;
      state.wave = payload.wave;
      state.pickups = payload.pickups.map((p) => ({ ...p }));
      state.player = { ...payload.player };
      state.gameOver = payload.gameOver === true;
    },
    summary: (payload) => ({ wave: payload.wave, score: payload.score }),
  },
};

check('the second game carries NO save commands - its host drives the engine seams directly', () => {
  // The reuse proof: this ruleset's command map knows nothing about saving. A host calls
  // session.exportSnapshot()/saves.save()/saves.load()/session.importSnapshot() straight from
  // the engine seams - the same seams the Stardew demo's commands wrap. If a SAVE_GAME command
  // ever appeared here, the proof would be void.
  const commandTypes = Object.keys(secondGameRuleset.commands);
  assert.equal(commandTypes.includes('SAVE_GAME'), false, 'the second game must not own save commands');
  assert.equal(commandTypes.includes('LOAD_GAME'), false);
  assert.equal(commandTypes.includes('DELETE_SAVE'), false);
  // The seam itself is the full four-function contract, shaped exactly like the demo's.
  const seam = secondGameRuleset.serializer;
  for (const fn of ['serialize', 'validate', 'deserialize', 'summary']) {
    assert.equal(typeof seam[fn], 'function', `the second game's serializer must implement ${fn}`);
  }
});

check('the second game round-trips a live run through the engine seams, rng restarted from the seed', () => {
  const saves = new SaveManager({ namespace: TEST_SAVE_TAG, version: TEST_SAVE_VERSION });
  const session = new GameSession({ ruleset: secondGameRuleset, seed: 0xbeef, saveManager: saves });

  // Play a little: the score and combo move, a pickup is taken, the wave rolls.
  session.state.score += 3;
  session.state.combo += 1;
  session.state.wave = 2;
  session.state.pickups.shift();
  const savedAt = {
    score: session.state.score,
    combo: session.state.combo,
    wave: session.state.wave,
    seed: session.state.seed,
    pickups: session.state.pickups.map((p) => ({ ...p })),
    player: { ...session.state.player },
  };

  // Save through the seam the host drives, then mutate the live state hard.
  const payload = session.exportSnapshot();
  const receipt = saves.save('manual', payload, secondGameRuleset.serializer.summary(payload));
  assert.equal(receipt.slot, 'manual');
  assert.deepEqual(receipt.summary, { wave: savedAt.wave, score: savedAt.score });

  session.state.score += 999;
  session.state.player.x = 5;
  session.state.player.hp = 1;
  session.state.pickups.splice(0, session.state.pickups.length);

  // Load: the envelope validates, the payload rebuilds the run verbatim.
  const envelope = saves.load('manual');
  assert.equal(envelope.namespace, TEST_SAVE_TAG);
  assert.equal(envelope.version, TEST_SAVE_VERSION);
  session.importSnapshot(envelope.payload);
  assert.equal(session.state.score, savedAt.score, 'the score must roll back');
  assert.equal(session.state.combo, savedAt.combo);
  assert.equal(session.state.wave, savedAt.wave);
  assert.equal(session.state.gameOver, false);
  assert.deepEqual(session.state.pickups, savedAt.pickups, 'the saved layout must round-trip verbatim');
  assert.deepEqual(session.state.player, savedAt.player, 'the kinematic state must round-trip verbatim');

  // The rng is a closure the payload cannot carry: it is rebuilt from the seed, so the stream
  // restarts from its head (the documented trade). The seed and a callable stream are the pin.
  assert.equal(session.state.seed, savedAt.seed);
  assert.equal(typeof session.state.rng, 'function', 'the rng must be rebuilt as a callable stream');
});

check('the second game validate rejects the demo\'s payload before any mutation', () => {
  const session = new GameSession({ ruleset: secondGameRuleset, seed: 0xbeef });
  const payload = session.exportSnapshot();
  // The farm demo's tag: a foreign game's payload is refused before a byte of state is touched.
  expectSaveCode(() => session.importSnapshot({ ...payload, game: SAVE_GAME_TAG }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, version: TEST_SAVE_VERSION + 1 }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot(null), 'VALIDATION_FAILED');
  assert.equal(session.state.gameOver, false, 'a rejected load must leave the run alone');
});

check('the second game validate rejects NaN, non-integer and truncated payloads before any mutation', () => {
  const session = new GameSession({ ruleset: secondGameRuleset, seed: 0xbeef });
  const payload = session.exportSnapshot();
  const scoreBefore = session.state.score;
  const waveBefore = session.state.wave;
  const pickupsBefore = session.state.pickups.length;

  // NaN and non-integer versions slip past a naive `<`/`>` range check (both comparisons are
  // false for NaN) — the integer gate is what catches them.
  expectSaveCode(() => session.importSnapshot({ ...payload, version: NaN }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, version: 1.5 }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, version: String(TEST_SAVE_VERSION) }), 'VALIDATION_FAILED');
  // Non-finite counters would poison the run and the rng rebuilt from the seed.
  expectSaveCode(() => session.importSnapshot({ ...payload, score: NaN }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, wave: Infinity }), 'VALIDATION_FAILED');
  // Truncated or corrupt structure: missing arrays, null entries, non-object player — all refused
  // before `deserialize` mutates, so nothing can be left half-imported.
  expectSaveCode(() => session.importSnapshot({ ...payload, pickups: undefined }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, pickups: null }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, pickups: [null] }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, pickups: [42] }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, player: null }), 'VALIDATION_FAILED');
  expectSaveCode(() => session.importSnapshot({ ...payload, player: [1, 2] }), 'VALIDATION_FAILED');

  assert.equal(session.state.score, scoreBefore, 'a rejected load must not touch the score');
  assert.equal(session.state.wave, waveBefore, 'a rejected load must not touch the wave');
  assert.equal(session.state.pickups.length, pickupsBefore, 'a rejected load must not touch the layout');
  assert.equal(session.state.gameOver, false);
});

// ---------------------------------------------------------------------------
// Layer 3b: the Stardew demo - the real game under the DOM stubs
// ---------------------------------------------------------------------------

/**
 * Boots the real game headlessly and lifts the title card. Returns the game handle plus the
 * stub restores the caller must run in its finally block.
 */
function bootGame() {
  const canvas = makeCanvas({ parentWidth: 2560, parentHeight: 1440 });
  const savedGetElementById = doc.getElementById;
  const savedDocumentElement = doc.documentElement;
  doc.getElementById = (id) => (id === 'game' ? canvas : null);
  doc.documentElement = { setAttribute() {} };
  const game = mainModule.startGame({ canvas });
  const engine = game.engine;
  // startGame() started the loop before this check could claim it, so restart under this token.
  engine.stop();
  own(engine);
  engine.start();
  keys.down('Enter');
  keys.up('Enter');
  drive(engine, 2);
  return {
    game,
    engine,
    restore: () => {
      doc.getElementById = savedGetElementById;
      doc.documentElement = savedDocumentElement;
    },
  };
}

check('SAVE_GAME -> mutate -> LOAD_GAME restores money, position, tool and stamina losslessly', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    const { player, world } = game;
    assert.equal(game.state.screen, 'playing', 'the card must be lifted');
    assert.ok(engine.ticks > 0, 'the farm stayed frozen after the card lifted');

    // The headless overlay guard: no document.body in the stub, so F5 builds nothing and the
    // hotkey case is a safe no-op (the overlay itself is browser-smoke territory).
    assert.equal(game.saveOverlay, null, 'createSaveOverlay must answer null without a document.body');
    keys.down('F5');
    keys.up('F5');
    assert.equal(game.state.screen, 'playing', 'F5 with no overlay must not disturb the game');

    // ---- save a known state ---------------------------------------------------------
    player.addUnearnedMoney(500);
    player.centerOnTile(50, 30);
    player.selectTool('pickaxe');
    const moneyAtSave = player.money;
    const staminaAtSave = player.stamina;

    const receipt = session.dispatch({ type: 'SAVE_GAME', slot: 'slot1' });
    assert.equal(receipt.slot, 'slot1');
    assert.deepEqual(receipt.summary, {
      date: `Y${session.state.date.year} S${session.state.date.season} D${session.state.date.dayOfMonth}`,
      money: moneyAtSave,
      location: 'Farm',
    });

    const envelope = saves.load('slot1');
    assert.equal(envelope.format, SAVE_FORMAT);
    assert.equal(envelope.namespace, 'harvest-hollow');
    assert.equal(envelope.version, SAVE_GAME_VERSION);
    assert.equal(envelope.payload.game, SAVE_GAME_TAG);
    assert.deepEqual(envelope.summary, receipt.summary);

    // ---- mutate everything the save pinned -------------------------------------------
    player.addUnearnedMoney(300);
    player.centerOnTile(20, 10);
    player.selectTool('hoe');
    player.stamina = 12;

    assert.notEqual(player.money, moneyAtSave, 'the mutation must actually move the state');
    assert.equal(player.tool, 'hoe');

    // ---- load it back ------------------------------------------------------------------
    session.dispatch({ type: 'LOAD_GAME', slot: 'slot1' });
    assert.equal(player.money, moneyAtSave, 'money must roll back through the wallet order');
    assert.equal(player.tool, 'pickaxe', 'the selected tool must roll back');
    assert.equal(player.currentTool, player.hotbar.pickaxe, 'the hand cache must follow the slot');
    assert.deepEqual(player.tile, { x: 50, y: 30 }, 'the tile must roll back');
    assert.equal(player.stamina, staminaAtSave, 'stamina must roll back');
    assert.equal(game.state.screen, 'playing', 'a load mid-game must not touch the screen');

    // DELETE_SAVE is idempotent and typed.
    assert.equal(session.dispatch({ type: 'DELETE_SAVE', slot: 'slot1' }), true);
    assert.equal(session.dispatch({ type: 'DELETE_SAVE', slot: 'slot1' }), false);
    expectSaveCode(() => session.dispatch({ type: 'LOAD_GAME', slot: 'slot1' }), 'NOT_FOUND');

    engine.destroy();
  } finally {
    restore();
  }
});

check('the clock rides the save: a mid-day save resumes at its minute, not the morning reset', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    game.world.clock = 900; // 15:00
    session.dispatch({ type: 'SAVE_GAME', slot: 'midday' });
    game.world.clock = 400; // the live clock moves on without the save

    session.dispatch({ type: 'LOAD_GAME', slot: 'midday' });
    assert.equal(game.world.clock, 900, 'the saved minute-of-day must survive the load');

    // A payload with no clock (a world that never ticked) falls back to the morning reset the
    // shell guards with — never a non-number on the HUD.
    const envelope = saves.load('midday');
    const noClock = { ...envelope.payload, world: { ...envelope.payload.world, clock: undefined } };
    game.world.clock = undefined; // simulate the never-ticked world the guard exists for
    session.importSnapshot(noClock);
    assert.equal(game.world.clock, DAY_START_MINUTE, 'the clockless load must reset to the morning minute');
    engine.destroy();
  } finally {
    restore();
  }
});

check('a save taken inside a mine shaft lands the farmer in the Mine lobby on load', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    const { player } = game;

    // Enter a generated shaft: ENTER_MINE_LEVEL builds it through the ruleset factory, caches it
    // in state.mineLevels and warps the farmer in (the MINE_ENTERED listener snaps the camera).
    session.dispatch({ type: 'ENTER_MINE_LEVEL', level: 5 });
    assert.equal(session.activeLocationKey, 'UndergroundMine5');
    assert.equal(session.state.mineLevels.size, 1, 'the shaft cache must hold the entered level');
    assert.equal(session.state.deepestMineLevel, 5);

    session.dispatch({ type: 'SAVE_GAME', slot: 'shaft' });
    // The shaft INSTANCE is a cache, never serialized - but the payload must record that the
    // farmer was inside one, so the load lands him in the lobby the way ADVANCE_DAY does.
    const envelope = saves.load('shaft');
    assert.equal(envelope.payload.state.location.key, 'Mine', 'a shaft save must pin the Mine lobby landing');
    assert.deepEqual(
      { tx: envelope.payload.state.location.tx, ty: envelope.payload.state.location.ty },
      { tx: 14, ty: 3 },
    );

    // Mutate inside the shaft, then load: the cache clears, the farmer lands at (14, 3) facing down.
    player.centerOnTile(10, 8);
    session.state.deepestMineLevel = 99;
    session.dispatch({ type: 'LOAD_GAME', slot: 'shaft' });
    assert.equal(session.activeLocationKey, 'Mine', 'the load must drop the farmer in the Mine lobby');
    assert.equal(session.state.mineLevels.size, 0, 'the shaft cache must be cleared on load');
    assert.deepEqual(player.tile, { x: 14, y: 3 }, 'the lobby landing is tile (14, 3)');
    assert.equal(player.facingDirection, 2, 'the lobby landing faces down (FACING.DOWN)');
    assert.equal(session.state.deepestMineLevel, 5, 'deepestMineLevel must roll back with the save');

    engine.destroy();
  } finally {
    restore();
  }
});

check('the validate gate through the game: a foreign payload is refused before any mutation', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    const { player } = game;
    player.addUnearnedMoney(500);
    session.dispatch({ type: 'SAVE_GAME', slot: 'slot1' });
    const envelope = saves.load('slot1');
    const moneyBefore = player.money;

    // Another game's stamp, and a future schema: both VALIDATION_FAILED, money untouched.
    expectSaveCode(
      () => session.importSnapshot({ ...envelope.payload, game: 'beacon-dash' }),
      'VALIDATION_FAILED',
    );
    expectSaveCode(
      () => session.importSnapshot({ ...envelope.payload, version: SAVE_GAME_VERSION + 1 }),
      'VALIDATION_FAILED',
    );
    // NaN and fractional versions slip past a naive range check — the integer gate catches them.
    expectSaveCode(() => session.importSnapshot({ ...envelope.payload, version: NaN }), 'VALIDATION_FAILED');
    expectSaveCode(() => session.importSnapshot({ ...envelope.payload, version: 1.5 }), 'VALIDATION_FAILED');
    assert.equal(player.money, moneyBefore, 'a rejected load must not touch the wallet');
    assert.equal(session.activeLocationKey, 'Farm', 'a rejected load must not warp anyone');

    engine.destroy();
  } finally {
    restore();
  }
});

check('a payload with corrupt internals degrades without throwing: recipes, hotbar slots, chest, season, grass offsets', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    const { player, world } = game;

    // Baseline save: every corrupt variant below is a mutation of this payload. The game-level
    // validate only stamps tag/version, so these reach `deserialize` — the walk guards are the
    // second line of defense Gemini's review pinned.
    session.dispatch({ type: 'SAVE_GAME', slot: 'base' });
    const payload = saves.load('base').payload;

    // 1. Corrupt recipe entries: `[null]` and a bare number are skipped, not destructured —
    //    the valid entry survives and the map is never left half-filled after its clear().
    session.importSnapshot({
      ...payload,
      farmer: { ...payload.farmer, craftingRecipes: [null, 5, ['Torch', 3]] },
    });
    assert.equal(player.craftingRecipes.size, 1, 'corrupt recipe entries must be skipped');
    assert.equal(player.craftingRecipes.get('Torch'), 3, 'the valid recipe entry must survive');

    // 2. A slot name that indexes Object.prototype ('toString'): the tool falls back to the hoe
    //    and the forge queue never constructs a Function from the hotbar's inherited members.
    session.importSnapshot({
      ...payload,
      farmer: {
        ...payload.farmer,
        tool: 'toString',
        toolBeingUpgraded: { hotbarSlot: 'toString', upgradeLevel: 1 },
      },
    });
    assert.equal(player.tool, 'hoe', 'a bogus tool slot must fall back to the hoe');
    assert.equal(player.currentTool, player.hotbar.hoe, 'the hand cache must follow the fallback');
    assert.equal(player.toolBeingUpgraded, null, 'a bogus forge slot must queue nothing');

    // 2b. An OWN hotbar key the forge cannot upgrade ('sword'): the queue stays empty — only
    //     hoe/can/pickaxe/axe are upgradeable (ShopOverlay.js L48 UPGRADE_SLOTS), so a corrupt
    //     queue can never `new MeleeWeapon(1)` or queue a seed slot.
    session.importSnapshot({
      ...payload,
      farmer: { ...payload.farmer, toolBeingUpgraded: { hotbarSlot: 'sword', upgradeLevel: 1 } },
    });
    assert.equal(player.toolBeingUpgraded, null, 'a non-upgradeable slot must queue nothing');

    // 3. A missing chest spec: the chest degrades to defaults but is STILL re-placed into the
    //    cleared objects map — never left dangling outside it.
    const chest = world.chest;
    session.importSnapshot({ ...payload, world: { ...payload.world, chest: undefined } });
    assert.equal(world.chest, chest, 'the chest object must survive a spec-less load');
    assert.ok(
      [...world.objects.values()].includes(chest),
      'the chest must be back in the objects map after a spec-less load',
    );

    // 4. A corrupt season string: WorldDate's seasonKey setter would throw mid-deserialize, so
    //    the date degrades to the calendar's default instead.
    session.importSnapshot({
      ...payload,
      state: { ...payload.state, date: { year: 'one', season: 'NotASeason', dayOfMonth: NaN } },
    });
    assert.equal(session.state.date.year, 1);
    assert.equal(session.state.date.season, 0, 'an unparseable season must degrade to Spring');
    assert.equal(session.state.date.dayOfMonth, 1, 'a non-finite day must degrade to day 1');

    // 4b. Fractional calendar fields are corrupt the same way strings are: integer-only checks
    //     degrade them to the defaults instead of leaking a half-number into the calendar.
    session.importSnapshot({
      ...payload,
      state: { ...payload.state, date: { year: 1.5, season: 1.5, dayOfMonth: 2.7 } },
    });
    assert.equal(session.state.date.year, 1, 'a fractional year must degrade to year 1');
    assert.equal(session.state.date.season, 0, 'a fractional season must degrade to Spring');
    assert.equal(session.state.date.dayOfMonth, 1, 'a fractional day must degrade to day 1');

    // 5. Grass offsets: `_offset1..4` are 4-arrays; scalar fallbacks would make Grass's per-weed
    //    writes throw in strict mode, so corrupt offsets degrade to fresh zero arrays.
    const grassSpec = {
      __type: 'grass',
      tx: 5,
      ty: 5,
      grassType: 0,
      numberOfWeeds: 0,
      grassBladeHealth: 1,
      whichWeed: [],
      flip: [],
      shakeRandom: [],
      offsets: [{ a: 5, b: 6 }, { a: 7, b: 8 }], // corrupt: scalars where arrays belong
    };
    session.importSnapshot({
      ...payload,
      world: { ...payload.world, terrainFeatures: [...(payload.world.terrainFeatures ?? []), grassSpec] },
    });
    const grass = [...world.terrainFeatures.values()].find(
      (f) => f.isGrass === true && f.tile?.x === 5 && f.tile?.y === 5,
    );
    assert.ok(grass, 'the injected grass feature must be placed');
    assert.ok(
      Array.isArray(grass._offset1) && grass._offset1.length === 4,
      'corrupt offsets must degrade to 4-arrays',
    );
    assert.ok(grass._offset1.every((v) => v === 0), 'the degraded offsets must be zeros');

    engine.destroy();
  } finally {
    restore();
  }
});

check('sleeping auto-saves the fresh morning to the auto slot, and F6 quick-loads it back', () => {
  const { game, engine, restore } = bootGame();
  try {
    const { session, saves } = game;
    const { player } = game;

    // F6 before any save exists: the rejection toasts and the farm stays untouched.
    const moneyBefore = player.money;
    const f6 = keys.down('F6');
    keys.up('F6');
    assert.equal(f6.defaultPrevented, true, 'F6 must swallow the browser\'s find-again default');
    assert.equal(player.money, moneyBefore, 'a failed quick-load must not touch the wallet');
    expectSaveCode(() => saves.load('auto'), 'NOT_FOUND');

    // KeyT runs the real beginSleep path: fade, the 650 ms schedule, ADVANCE_DAY, warp-home,
    // refill - and the auto-save lands AFTER all of it, so the slot is the fresh morning.
    player.addUnearnedMoney(500);
    const moneyAtSleep = player.money;
    keys.down('KeyT');
    keys.up('KeyT');
    assert.equal(game.state.sleeping, true, 'KeyT must begin the sleep');
    drive(engine, 50); // 650 ms of schedule + the wake nextTick

    assert.equal(game.state.sleeping, false, 'the scheduled callback must wake the farm');
    assert.equal(session.state.date.dayOfMonth, 2, 'the day must have rolled');
    const auto = saves.load('auto');
    assert.equal(auto.payload.state.date.dayOfMonth, 2, 'the auto-save must be the fresh morning');
    assert.equal(auto.payload.farmer.money, moneyAtSleep, 'the auto-save must capture the morning wallet');
    assert.equal(auto.payload.farmer.stamina, player.maxStamina, 'the auto-save must capture the refilled stamina');

    // Mutate, then F6: the quick-load restores the morning.
    player.addUnearnedMoney(777);
    player.centerOnTile(30, 20);
    const f6b = keys.down('F6');
    keys.up('F6');
    assert.equal(f6b.defaultPrevented, true, 'F6 must swallow the default on the success path too');
    assert.equal(player.money, moneyAtSleep, 'the quick-load must restore the morning wallet');
    assert.deepEqual(player.tile, { x: auto.payload.state.location.tx, y: auto.payload.state.location.ty });

    // The title Continue rides the same slot: back to the card, then continueFromTitle lifts it.
    game.showTitle();
    assert.equal(game.state.screen, 'title');
    player.addUnearnedMoney(123);
    assert.equal(game.continueFromTitle(), true, 'Continue must find the auto slot');
    assert.equal(game.state.screen, 'playing', 'a successful Continue must lift the card');
    assert.equal(player.money, moneyAtSleep, 'Continue must restore the morning wallet');

    engine.destroy();
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\nverify-persistence: ${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);