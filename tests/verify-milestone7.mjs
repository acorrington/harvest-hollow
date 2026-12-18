/**
 * verify-milestone7.mjs — Milestone 7 checks: the field-of-view policy and the settings store.
 *
 * The contract this file protects (Gate-1 consult, thread bb08581c):
 *   - `render/viewPolicy.js` owns the default framing: a field of view measured in TILES
 *     (desktop 24 across / 12 tall, touch 14 / 10), with the art scale clamped to 24-64 CSS px
 *     per 16 px tile (k 1.5-4). The tighter axis wins, so both budgets hold; a window too small
 *     for either is saved by the clamp floor, and a huge window is stopped by the ceiling.
 *   - A stored user zoom is an ABSOLUTE art-pixel multiple, clamped by the same bounds, and
 *     `0` restores the device's own auto scale (never the raw window fit that made phones
 *     unusable).
 *   - `settings.js` is separate from the save format: its own versioned key, validated fields,
 *     forward-only migrations, and storage that can throw without breaking boot.
 *
 * Both modules are pure/headless by contract: no DOM, no engine import.
 */

import assert from 'node:assert/strict';

import {
  FOV,
  PX_PER_TILE,
  K_MIN,
  K_MAX,
  ZOOM_OUT_FACTOR,
  fovFor,
  fieldOfViewScale,
  autoScaleFor,
  zoomFloorFor,
  computeZoomPlan,
  stepZoom,
  zoomLabel,
  tilesVisible,
} from '../games/harvest-hollow/render/viewPolicy.js';

import {
  SETTINGS_VERSION,
  SETTINGS_KEY,
  TEXT_SCALES,
  DEFAULT_SETTINGS,
  validateSettings,
  mergeSettings,
  migrateSettings,
  createSettings,
  createBrowserSettingsStorage,
} from '../games/harvest-hollow/settings.js';

import {
  PINCH_SLOP_PX,
  PINCH_PERSIST_EPSILON,
  fingerDistance,
  isPinchMotion,
  pinchRatio,
  shouldPersistPinch,
} from '../games/harvest-hollow/touch/pinch.js';

import { createAudioManager } from '../games/harvest-hollow/audio/AudioManager.js';

// ---------------------------------------------------------------------------
// Harness (same shape as verify-milestone6.mjs)
// ---------------------------------------------------------------------------
const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (err) {
    results.push(`FAIL  ${name}\n      ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Section 1: the view policy
// ---------------------------------------------------------------------------

check('Section 1: FOV budgets and the legibility clamp are pinned (Milestone 8: the closer camera)', () => {
  assert.deepEqual(FOV.fine, { across: 16, tall: 8 });
  assert.deepEqual(FOV.touch, { across: 10, tall: 10 });
  assert.equal(PX_PER_TILE.min, 32);
  assert.equal(PX_PER_TILE.max, 128);
  assert.equal(K_MIN, 2);
  assert.equal(K_MAX, 8);
  assert.equal(ZOOM_OUT_FACTOR, 0.65);
  assert.equal(fovFor('touch').across, 10);
  assert.equal(fovFor('anything-else').across, 16, 'unknown classes get the desktop budget');
});

check('Section 1: desktop 1222x1186 gets 16 tiles across (~76 px/tile) — the intimate camera', () => {
  const field = fieldOfViewScale({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine' });
  assert.equal(field.limitedBy, 'width');
  assert.ok(Math.abs(field.k - 1222 / (16 * 16)) < 1e-9);
  const plan = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine' });
  assert.equal(plan.auto, true);
  assert.equal(plan.clamped, false);
  assert.ok(Math.abs(plan.k * 16 - 76.4) < 0.1, 'about 76 CSS px per tile');
  const view = tilesVisible(1222, 1186, plan.k);
  assert.ok(Math.abs(view.x - 16) < 1e-6);
  assert.ok(view.y > 15 && view.y < 16);
  assert.ok(plan.k >= K_MIN && plan.k <= K_MAX);
});

check('Section 1: 1920x920 desktop stays inside the 14-18 tiles-across band (height-limited)', () => {
  const field = fieldOfViewScale({ cssWidth: 1920, cssHeight: 920, deviceClass: 'fine' });
  assert.equal(field.limitedBy, 'height', 'the 8-tall budget binds on a 16:9 monitor');
  const plan = computeZoomPlan({ cssWidth: 1920, cssHeight: 920, deviceClass: 'fine' });
  const view = tilesVisible(1920, 920, plan.k);
  assert.ok(view.x >= 14 && view.x <= 18, `expected 14-18 across, got ${view.x.toFixed(2)}`);
  assert.ok(view.x > 16 && view.x < 17, 'about 16.7 across');
  assert.ok(Math.abs(view.y - 8) < 1e-6);
});

check('Section 1: phone 390x844 (touch) gets 10 tiles across (39 px/tile) with the thumb clearance', () => {
  const plan = computeZoomPlan({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch' });
  assert.equal(plan.clamped, false);
  const view = tilesVisible(390, 844, plan.k);
  assert.ok(view.x >= 9 && view.x <= 12, `expected 9-12 across, got ${view.x.toFixed(2)}`);
  assert.ok(Math.abs(view.x - 10) < 1e-6);
  assert.ok(Math.abs(plan.k * 16 - 39) < 0.01);
});

check('Section 1: landscape phone 844x390 (touch) is height-limited, still readable (10 tall)', () => {
  const field = fieldOfViewScale({ cssWidth: 844, cssHeight: 390, deviceClass: 'touch' });
  assert.equal(field.limitedBy, 'height');
  const plan = computeZoomPlan({ cssWidth: 844, cssHeight: 390, deviceClass: 'touch' });
  assert.ok(Math.abs(plan.k - 390 / (10 * 16)) < 1e-9, 'the short axis supplies the tiles');
  const view = tilesVisible(844, 390, plan.k);
  assert.ok(Math.abs(view.y - 10) < 1e-6);
  assert.ok(view.x > 21 && view.x < 22);
});

check('Section 1: a 2560px desktop is stopped by the ceiling (128 px/tile), not by the tile budget', () => {
  const plan = computeZoomPlan({ cssWidth: 2560, cssHeight: 1440, deviceClass: 'fine' });
  assert.equal(plan.clamped, true);
  assert.equal(plan.k, K_MAX);
  assert.equal(plan.k * 16, 128);
  const view = tilesVisible(2560, 1440, plan.k);
  assert.ok(Math.abs(view.x - 20) < 1e-6, '20 tiles across at the ceiling');
});

check('Section 1: a 280px phone is saved by the floor (32 px/tile minimum)', () => {
  const plan = computeZoomPlan({ cssWidth: 280, cssHeight: 800, deviceClass: 'touch' });
  assert.equal(plan.clamped, true, 'the tile budget asks for 1.75, below the floor');
  assert.equal(plan.k, K_MIN);
  assert.equal(plan.k * 16, 32);
});

check('Section 1: the viewport-relative zoom-out floor stops the player revealing the whole overworld', () => {
  // Desktop 1222: auto 4.77 -> floor = auto * 0.65 = 3.10 (never below K_MIN) => at most ~24.6 tiles across.
  const desktop = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 1 });
  assert.ok(Math.abs(desktop.k - desktop.autoK * 0.65) < 1e-9);
  assert.equal(desktop.clamped, true);
  const desktopView = tilesVisible(1222, 1186, desktop.k);
  assert.ok(desktopView.x < 26 && desktopView.x > 24, `desktop zoom-out stops at ~${desktopView.x.toFixed(1)} tiles`);
  assert.ok(desktopView.x < 120, 'nowhere near the whole 120-wide overworld');
  // Phone 390: auto 2.44 -> 2.44 * 0.65 = 1.58 < K_MIN, so the absolute 32 px/tile floor wins.
  const phone = computeZoomPlan({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch', userK: 0.5 });
  assert.equal(phone.floorK, K_MIN);
  assert.equal(phone.k, K_MIN);
  assert.ok(tilesVisible(390, 844, phone.k).x < 13, 'a phone can widen to only ~12.2 tiles across');
  // A stored user zoom above the floor is honoured as-is.
  const kept = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 4 });
  assert.equal(kept.k, 4);
  assert.equal(kept.clamped, false);
  assert.equal(zoomFloorFor({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch' }), K_MIN);
  assert.equal(autoScaleFor({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch' }), 390 / 160);
});

check('Section 1: a stored user zoom is absolute and clamped into [floorK, K_MAX]', () => {
  const inRange = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 4 });
  assert.equal(inRange.k, 4);
  assert.equal(inRange.auto, false);
  assert.equal(inRange.limitedBy, 'user');

  const low = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 0.4 });
  assert.equal(low.k, low.floorK);
  assert.equal(low.clamped, true);

  const high = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 9 });
  assert.equal(high.k, K_MAX);

  for (const junk of [null, undefined, 'auto', '', NaN, -1, Infinity]) {
    const plan = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: junk });
    assert.equal(plan.auto, true, `junk zoom ${String(junk)} falls back to auto`);
  }
});

check('Section 1: the zoom keys step 1.25x from the applied scale and stop at [floorK, K_MAX]', () => {
  assert.deepEqual(stepZoom(4, 1), { userK: 5 });
  assert.deepEqual(stepZoom(4, -1), { userK: 3.2 });
  assert.deepEqual(stepZoom(7, 1, 2), { userK: K_MAX }, 'a step past the ceiling returns the ceiling');
  assert.deepEqual(stepZoom(2.2, -1, 2), { userK: 2 }, 'a step past the floor returns the floor');
  assert.deepEqual(stepZoom(2, 0), { userK: 'auto' }, '0 resets to auto');
  assert.deepEqual(stepZoom(NaN, 1), { userK: K_MIN * 1.25 }, 'a broken current scale starts at the floor');
  // The dead-zone guard: at the viewport-relative floor, zooming in climbs immediately.
  assert.deepEqual(stepZoom(3.1, 1, 3.1), { userK: 3.1 * 1.25 });
  assert.deepEqual(stepZoom(3.1, -1, 3.1), { userK: 3.1 });
});

check('Section 1: the zoom caption is relative to the device default', () => {
  assert.equal(zoomLabel(4.77, 4.77), 'x1.00 of the default view');
  assert.equal(zoomLabel(4, 2), 'x2.00 of the default view');
  assert.equal(zoomLabel(2, NaN), 'x1.00 of the default view', 'a missing auto scale falls back to K_MIN');
});

// ---------------------------------------------------------------------------
// Section 2: the settings store
// ---------------------------------------------------------------------------

check('Section 2: defaults, key and schema version are pinned', () => {
  assert.equal(SETTINGS_VERSION, 1);
  assert.equal(SETTINGS_KEY, 'harvest-hollow:settings:v1');
  assert.deepEqual({ ...DEFAULT_SETTINGS }, {
    volume: 0.8,
    muted: false,
    reduceMotion: 'auto',
    textScale: 1,
    zoom: 'auto',
  });
  assert.deepEqual([...TEXT_SCALES], [1, 1.25]);
});

check('Section 2: validation clamps volume, drops junk and keeps representable values', () => {
  const clamped = validateSettings({ volume: 4, muted: 'yes', reduceMotion: 'sometimes', textScale: 2, zoom: -3 });
  assert.equal(clamped.volume, 1);
  assert.equal(clamped.muted, false, 'a non-boolean mute falls back');
  assert.equal(clamped.reduceMotion, 'auto');
  assert.equal(clamped.textScale, 1, 'an unlisted text scale is not representable');
  assert.equal(clamped.zoom, 'auto');

  const kept = validateSettings({ volume: 0.35, muted: true, reduceMotion: false, textScale: 1.25, zoom: 2.5 });
  assert.deepEqual(kept, { volume: 0.35, muted: true, reduceMotion: false, textScale: 1.25, zoom: 2.5 });

  assert.deepEqual(validateSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(validateSettings([1, 2]), { ...DEFAULT_SETTINGS }, 'arrays are not a payload');
});

check('Section 2: a partial patch merges without disturbing other fields', () => {
  const merged = mergeSettings({ ...DEFAULT_SETTINGS, volume: 0.2, muted: true }, { textScale: 1.25 });
  assert.equal(merged.textScale, 1.25);
  assert.equal(merged.volume, 0.2);
  assert.equal(merged.muted, true);
  const junk = mergeSettings({ ...DEFAULT_SETTINGS }, { volume: 'loud' });
  assert.equal(junk.volume, DEFAULT_SETTINGS.volume);
});

check('Section 2: migrations reject the future, survive a missing chain and accept v1', () => {
  const future = migrateSettings({ version: 99, payload: { volume: 0.1 } });
  assert.equal(future.rejected, 'future-version:99');
  assert.deepEqual(future.settings, { ...DEFAULT_SETTINGS });

  const legacy = migrateSettings({ volume: 0.5 });
  assert.equal(legacy.rejected, 'no-migration:0');
  assert.equal(legacy.settings.volume, 0.5, 'a bare legacy blob is still validated and used');

  const good = migrateSettings({ version: 1, payload: { volume: 0.4, textScale: 1.25 } });
  assert.equal(good.rejected, null);
  assert.equal(good.settings.volume, 0.4);
  assert.equal(good.settings.textScale, 1.25);
});

function fakeStorage(initial = null) {
  const map = new Map();
  if (initial != null) map.set(SETTINGS_KEY, initial);
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, v);
      return true;
    },
    removeItem: (k) => map.delete(k),
  };
}

check('Section 2: set() persists a versioned envelope that a fresh instance reads back', () => {
  const storage = fakeStorage();
  const store = createSettings({ storage });
  store.set({ volume: 0.25, muted: true, textScale: 1.25, zoom: 2.4 });

  const raw = storage.map.get(SETTINGS_KEY);
  assert.equal(typeof raw, 'string');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.version, SETTINGS_VERSION);
  assert.equal(envelope.payload.volume, 0.25);

  const reloaded = createSettings({ storage });
  assert.deepEqual(reloaded.get(), { volume: 0.25, muted: true, reduceMotion: 'auto', textScale: 1.25, zoom: 2.4 });
});

check('Section 2: a throwing storage degrades to defaults and never breaks boot', () => {
  const hostile = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
    removeItem() {
      throw new Error('nope');
    },
  };
  const store = createSettings({ storage: hostile });
  assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });
  assert.equal(store.rejected, 'unreadable');
  assert.doesNotThrow(() => store.set({ volume: 0.5, muted: true }));
  assert.equal(store.get().volume, 0.5, 'the value still applies for this session');
});

check('Section 2: onChange fires only when a field actually changes', () => {
  const storage = fakeStorage();
  const store = createSettings({ storage });
  const events = [];
  const off = store.onChange((s, changed) => events.push(changed));

  store.set({ volume: 0.8 }); // same as the default
  assert.equal(events.length, 0, 'an unchanged patch is silent');

  store.set({ muted: true });
  assert.deepEqual(events, [{ muted: true }]);

  store.set({ muted: true }); // repeat
  assert.equal(events.length, 1);

  off();
  store.set({ textScale: 1.25 });
  assert.equal(events.length, 1, 'unsubscribed listeners stop hearing');
});

check('Section 2: reset() restores defaults, persists them AND reports the change set', () => {
  const storage = fakeStorage();
  const store = createSettings({ storage });
  store.set({ muted: true, volume: 0.1 });
  const events = [];
  store.onChange((s, changed) => events.push(changed));
  store.reset();
  assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });
  assert.deepEqual(events, [{ muted: false, volume: DEFAULT_SETTINGS.volume }], 'a reset resyncs consumers');
  const envelope = JSON.parse(storage.map.get(SETTINGS_KEY));
  assert.equal(envelope.payload.muted, false);
  assert.equal(envelope.payload.volume, 0.8);
});

check('Section 2: the browser storage probe answers null under Node', () => {
  assert.equal(typeof localStorage, 'undefined');
  assert.equal(createBrowserSettingsStorage(), null, 'no localStorage => the session runs on defaults');
});

// ---------------------------------------------------------------------------
// Section 3: pinch arithmetic (Gate-2 blocker 2)
// ---------------------------------------------------------------------------

check('Section 3: the pinch slop is a TRAVEL threshold, not a first-contact test', () => {
  assert.equal(PINCH_SLOP_PX, 10);
  // Two fingers 40 px apart that jitter by 1 px are not a pinch.
  assert.equal(isPinchMotion(40, 41), false);
  assert.equal(isPinchMotion(40, 39), false);
  // Ten px of travel either way is.
  assert.equal(isPinchMotion(40, 50), true);
  assert.equal(isPinchMotion(40, 30), true);
  // Fingers starting on top of each other cannot report a meaningful ratio.
  assert.equal(isPinchMotion(6, 26), false);
  // Junk never activates the gesture.
  assert.equal(isPinchMotion(NaN, 50), false);
  assert.equal(isPinchMotion(40, Infinity), false);
});

check('Section 3: the ratio is anchored to the start distance and guarded', () => {
  assert.equal(fingerDistance({ x: 0, y: 0 }, { x: 30, y: 40 }), 50);
  assert.equal(pinchRatio(50, 100), 2);
  assert.equal(pinchRatio(50, 25), 0.5);
  assert.equal(pinchRatio(4, 40), 1, 'a degenerate start answers 1, never a divide by zero');
  assert.equal(pinchRatio(NaN, 40), 1);
});

check('Section 3: a jittery gesture never persists, a real one always does', () => {
  assert.equal(PINCH_PERSIST_EPSILON, 0.005);
  assert.equal(shouldPersistPinch(1.741, 1.742), false, 'capacitive jitter must keep auto framing');
  assert.equal(shouldPersistPinch(1.741, 1.75), true);
  assert.equal(shouldPersistPinch(1.741, 3.482), true);
  assert.equal(shouldPersistPinch(NaN, 2), false);
});

// ---------------------------------------------------------------------------
// Section 4: the audio volume seam (settings-driven, mute wins)
// ---------------------------------------------------------------------------

check('Section 4: setVolume clamps, survives pre-unlock and never unmutes', () => {
  const audio = createAudioManager();
  assert.equal(audio.unlocked, false);
  assert.equal(audio.volume, 1);
  audio.setVolume(0.5);
  assert.equal(audio.volume, 0.5, 'the level is remembered before the graph exists');
  audio.setVolume(4);
  assert.equal(audio.volume, 1, 'clamped high');
  audio.setVolume(-3);
  assert.equal(audio.volume, 0, 'clamped low');
  audio.setVolume('loud');
  assert.equal(audio.volume, 1, 'junk falls back to full');
  audio.setVolume(0.4);
  audio.setMuted(true);
  audio.setVolume(0.9);
  assert.equal(audio.muted, true, 'a volume change does not unmute');
  assert.equal(audio.volume, 0.9);
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
