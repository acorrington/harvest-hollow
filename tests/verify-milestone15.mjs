/**
 * verify-milestone15.mjs — M15 "Atmosphere & Showcase" checks (Q-193).
 *
 *   - Pure ambience rules (js/atmosphere/atmosphere.js): dusk day mix, wind/fog/diner/beacon
 *     levels, Wailer pan, combined ambienceAt.
 *   - Weather/time transitions: fireflies, leaves, chimney smoke, rain puddles; porch-chest
 *     highlight; postcard caption / clock formatting.
 *   - Contextual first-time tips: priority, gating and once-per-session memory.
 *   - AudioManager: lazy ambience beds (wind/fog/diner/beacon) + music-box tick, dusk day melody
 *     swap, directional pan (StereoPanner), bellEcho/beaconChime cues.
 *   - PhotoOverlay DOM stub: snapshot data URL, save link, fallback, pause under 'photo', close
 *     paths and keyboard handling.
 *   - AtmosphereLayer: CSS-pixel contract (beginHud + view.scale) and porch-chest halo.
 *
 * Headless: no real DOM/engine/session; tiny fake DOM + recording canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  ATMOSPHERE, duskMixAt, isDuskDayAt, windLevelAt, fogBedLevelAt, dinerHumLevelAt,
  beaconChimeLevelAt, wailerScreamPan, ambienceAt, fireflyLevelAt, leafLevelAt,
  chimneySmokeAt, rainPuddlesAt, porchChestHighlightAt, formatClock12, postcardCaption,
  FIRST_TIME_TIPS, firstTimeTipFor,
} from '../js/atmosphere/atmosphere.js';
import { createAudioManager } from '../games/harvest-hollow/audio/AudioManager.js';
import { MUSIC_MELODIES, AUDIO_CUES } from '../js/audio/cueRules.js';
import { createPhotoOverlay } from '../games/harvest-hollow/render/PhotoOverlay.js';
import { createAtmosphereLayer } from '../games/harvest-hollow/render/AtmosphereLayer.js';
import { createPauseOverlay } from '../games/harvest-hollow/touch/PauseOverlay.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../js/world/overworld.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M15 pure ambience: dusk mix, wind/fog/diner/beacon levels, Wailer pan and combined ambienceAt', () => {
  // Dusk: 0 before 16:00, linear through amber to nightfall 19:30, then 0.
  assert.equal(duskMixAt(959.9), 0);
  assert.equal(duskMixAt(960), 0);
  assert.ok(Math.abs(duskMixAt(1065) - 0.5) < 1e-9);
  assert.ok(duskMixAt(1169.9) > 0.99);
  assert.equal(duskMixAt(1170), 0);
  assert.equal(duskMixAt(1200), 0);
  assert.equal(duskMixAt(NaN), 0);
  assert.equal(isDuskDayAt({ minute: 1065, isOutdoors: true }), true);
  assert.equal(isDuskDayAt({ minute: 1065, isOutdoors: false }), false);
  assert.equal(isDuskDayAt({ minute: 1065, isOutdoors: true, isMine: true }), false);
  assert.equal(isDuskDayAt({ minute: 600, isOutdoors: true }), false);
  // Wind: interiors 0, mine cave draught, outdoors breeze/dusk/night, rain bonus, storm clamp.
  assert.equal(windLevelAt({ isOutdoors: false, minute: 600 }), 0);
  assert.equal(windLevelAt({ isOutdoors: true, isMine: true, minute: 600 }), ATMOSPHERE.windMine);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 600 }), ATMOSPHERE.windDay);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 1000 }), ATMOSPHERE.windDusk);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 1200 }), ATMOSPHERE.windNight);
  assert.ok(Math.abs(windLevelAt({ isOutdoors: true, minute: 600, raining: true }) - (ATMOSPHERE.windDay + ATMOSPHERE.windRainBonus)) < 1e-9);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 600, storming: true }), ATMOSPHERE.windStorm);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 1200, storming: true }), ATMOSPHERE.windStorm);
  assert.equal(windLevelAt({ isOutdoors: true, minute: 600, raining: true, storming: true }), ATMOSPHERE.windStorm);
  // Fog bed: outdoors 18:00..2:00 only; ramps curfew->nightfall; foggy max; storm blows away.
  assert.equal(fogBedLevelAt({ isOutdoors: true, minute: 1079 }), 0);
  const normalFogMax = ATMOSPHERE.fogMax * 0.65;
  assert.ok(Math.abs(fogBedLevelAt({ isOutdoors: true, minute: 1080 }) - normalFogMax * 0.55) < 1e-9);
  assert.ok(Math.abs(fogBedLevelAt({ isOutdoors: true, minute: 1170 }) - normalFogMax) < 1e-9);
  assert.ok(normalFogMax < ATMOSPHERE.fogMax * 0.8, 'clear nights stay clearly below the fog-wall boost');
  assert.equal(fogBedLevelAt({ isOutdoors: true, minute: 1200, foggy: true }), ATMOSPHERE.fogMax);
  assert.equal(fogBedLevelAt({ isOutdoors: true, minute: 1200, storming: true }), 0);
  assert.equal(fogBedLevelAt({ isOutdoors: false, minute: 1200 }), 0);
  assert.equal(fogBedLevelAt({ isOutdoors: true, isMine: true, minute: 1200 }), 0);
  assert.equal(fogBedLevelAt({ isOutdoors: true, minute: 1560 }), 0);
  // Diner hum: full inside Diner, fade near its Overworld door, zero elsewhere.
  assert.equal(dinerHumLevelAt({ locationKey: 'Diner' }), 1);
  assert.equal(dinerHumLevelAt({ locationKey: OVERWORLD_KEY, distanceToDinerTiles: 0 }), ATMOSPHERE.dinerNearMax);
  assert.ok(Math.abs(dinerHumLevelAt({ locationKey: OVERWORLD_KEY, distanceToDinerTiles: 3.5 }) - ATMOSPHERE.dinerNearMax * 0.5) < 1e-9);
  assert.equal(dinerHumLevelAt({ locationKey: OVERWORLD_KEY, distanceToDinerTiles: 7 }), 0);
  assert.equal(dinerHumLevelAt({ locationKey: 'Forge', distanceToDinerTiles: 1 }), 0);
  assert.equal(dinerHumLevelAt({ locationKey: OVERWORLD_KEY, distanceToDinerTiles: Infinity }), 0);
  // Beacon chime: 1 in glow, 0.2 outdoor air with any lit Beacon, 0 indoors otherwise.
  assert.equal(beaconChimeLevelAt({ beaconNear: true, litBeacons: 0, isOutdoors: false }), 1);
  assert.equal(beaconChimeLevelAt({ beaconNear: false, litBeacons: 2, isOutdoors: true }), 0.2);
  assert.equal(beaconChimeLevelAt({ beaconNear: false, litBeacons: 2, isOutdoors: false }), 0);
  assert.equal(beaconChimeLevelAt({ beaconNear: false, litBeacons: 0, isOutdoors: true }), 0);
  // Wailer stereo pan: 8 tiles hard right/left, clamped.
  assert.equal(wailerScreamPan({ dxTiles: -16 }), -1);
  assert.equal(wailerScreamPan({ dxTiles: 16 }), 1);
  assert.equal(wailerScreamPan({ dxTiles: 0 }), 0);
  assert.equal(wailerScreamPan({ dxTiles: 4 }), 0.5);
  assert.equal(wailerScreamPan({ dxTiles: -4 }), -0.5);
  assert.equal(wailerScreamPan({}), 0);
  const amb = ambienceAt({
    locationKey: 'Diner', isOutdoors: false, minute: 1065, raining: false, storming: false,
    foggy: false, beaconNear: false, litBeacons: 0,
  });
  assert.equal(amb.wind, 0);
  assert.equal(amb.fog, 0);
  assert.equal(amb.diner, 1);
  assert.equal(amb.beacon, 0);
  assert.equal(amb.dusk, false);
  assert.ok(amb.duskMix > 0.49 && amb.duskMix < 0.51);
  const outside = ambienceAt({
    locationKey: OVERWORLD_KEY, isOutdoors: true, minute: 1200, raining: true, storming: false,
    foggy: true, distanceToDinerTiles: 3.5, beaconNear: false, litBeacons: 1,
  });
  assert.equal(outside.wind, Math.min(1, ATMOSPHERE.windNight + ATMOSPHERE.windRainBonus));
  assert.equal(outside.fog, ATMOSPHERE.fogMax);
  assert.ok(outside.diner > 0.15 && outside.diner < 0.2);
  assert.equal(outside.beacon, 0.2);
  assert.equal(outside.dusk, false);
});

check('M15 weather/time transitions: fireflies, leaves, chimney smoke, rain puddles, porch highlight, postcard caption', () => {
  // Fireflies 17:30–23:30, peak 19:30, fade from 22:00, off in rain/storm/mine/interior.
  assert.equal(fireflyLevelAt({ minute: 1049, isOutdoors: true }), 0);
  assert.equal(fireflyLevelAt({ minute: 1050, isOutdoors: true }), 0);
  assert.ok(Math.abs(fireflyLevelAt({ minute: 1110, isOutdoors: true }) - 0.5) < 1e-9);
  assert.equal(fireflyLevelAt({ minute: 1170, isOutdoors: true }), 1);
  assert.equal(fireflyLevelAt({ minute: 1320, isOutdoors: true }), 1);
  assert.ok(Math.abs(fireflyLevelAt({ minute: 1387.5, isOutdoors: true }) - 0.25) < 1e-9);
  assert.equal(fireflyLevelAt({ minute: 1410, isOutdoors: true }), 0);
  assert.equal(fireflyLevelAt({ minute: 1200, isOutdoors: false }), 0);
  assert.equal(fireflyLevelAt({ minute: 1200, isOutdoors: true, isMine: true }), 0);
  assert.equal(fireflyLevelAt({ minute: 1200, isOutdoors: true, raining: true }), 0);
  assert.equal(fireflyLevelAt({ minute: 1200, isOutdoors: true, storming: true }), 0);
  // Leaves: autumn outdoor flecks; none inside/mine; damped in rain, minimal in storm.
  assert.equal(leafLevelAt({ isOutdoors: false, minute: 600 }), 0);
  assert.equal(leafLevelAt({ isOutdoors: true, isMine: true, minute: 600 }), 0);
  assert.ok(Math.abs(leafLevelAt({ isOutdoors: true, minute: 600 }) - 0.42) < 1e-9);
  assert.ok(leafLevelAt({ isOutdoors: true, minute: 1065 }) > leafLevelAt({ isOutdoors: true, minute: 600 }));
  assert.equal(leafLevelAt({ isOutdoors: true, minute: 600, storming: true }), 0.15);
  assert.equal(leafLevelAt({ isOutdoors: true, minute: 600, raining: true }), 0.3);
  // Chimney smoke: morning 6–8, evening/night 16:00+, or rain; off in storms/interiors/mine.
  assert.equal(chimneySmokeAt({ minute: 360, isOutdoors: true }), true);
  assert.equal(chimneySmokeAt({ minute: 479, isOutdoors: true }), true);
  assert.equal(chimneySmokeAt({ minute: 480, isOutdoors: true }), false);
  assert.equal(chimneySmokeAt({ minute: 600, isOutdoors: true }), false);
  assert.equal(chimneySmokeAt({ minute: 960, isOutdoors: true }), true);
  assert.equal(chimneySmokeAt({ minute: 1200, isOutdoors: true }), true);
  assert.equal(chimneySmokeAt({ minute: 600, isOutdoors: true, raining: true }), true);
  assert.equal(chimneySmokeAt({ minute: 1200, isOutdoors: true, storming: true }), false);
  assert.equal(chimneySmokeAt({ minute: 1200, isOutdoors: false }), false);
  assert.equal(chimneySmokeAt({ minute: 1200, isOutdoors: true, isMine: true }), false);
  // Rain puddles: outdoors whenever raining or storming.
  assert.equal(rainPuddlesAt({ isOutdoors: true, raining: true }), true);
  assert.equal(rainPuddlesAt({ isOutdoors: true, storming: true }), true);
  assert.equal(rainPuddlesAt({ isOutdoors: true }), false);
  assert.equal(rainPuddlesAt({ isOutdoors: false, raining: true }), false);
  assert.equal(rainPuddlesAt({ isOutdoors: true, isMine: true, raining: true }), false);
  // Porch-chest highlight: Overworld beat 1, unclaimed.
  assert.equal(ATMOSPHERE.porchChestTiles, OVERWORLD_LANDMARKS.porchChest);
  assert.deepEqual(
    porchChestHighlightAt({ activeLocationKey: OVERWORLD_KEY, progression: { beatIndex: 1, starterChestClaimed: false } }),
    { active: true, tile: OVERWORLD_LANDMARKS.porchChest },
  );
  assert.equal(porchChestHighlightAt({ activeLocationKey: OVERWORLD_KEY, progression: { beatIndex: 1, starterChestClaimed: true } }).active, false);
  assert.equal(porchChestHighlightAt({ activeLocationKey: OVERWORLD_KEY, progression: { beatIndex: 0 } }).active, false);
  assert.equal(porchChestHighlightAt({ activeLocationKey: OVERWORLD_KEY, progression: { beatIndex: 2 } }).active, false);
  assert.equal(porchChestHighlightAt({ activeLocationKey: 'Forge', progression: { beatIndex: 1 } }).active, false);
  assert.equal(porchChestHighlightAt().active, false);
  // Clock formatting + postcard caption.
  assert.equal(formatClock12(360), '6:00 AM');
  assert.equal(formatClock12(720), '12:00 PM');
  assert.equal(formatClock12(780), '1:00 PM');
  assert.equal(formatClock12(1080), '6:00 PM');
  assert.equal(formatClock12(1440), '12:00 AM');
  assert.equal(formatClock12(65), '1:05 AM');
  const cap = postcardCaption({ season: 'Autumn', day: 1, minute: 360, location: 'The Valley' });
  assert.equal(cap.title, 'HARVEST HOLLOW');
  assert.equal(cap.line, 'Autumn 1 · 6:00 AM · The Valley');
  assert.equal(cap.filename, 'harvest-hollow-postcard-autumn-1-6-00-am.png');
  assert.match(postcardCaption({ season: 'Winter', day: 12, minute: 1079, location: 'Diner' }).filename, /\.png$/);
  assert.ok(postcardCaption().line.length > 8);
});

check('M15 contextual first-time tips: six tips, priority order, nightfall needs onboarding, seen-memory skips', () => {
  assert.deepEqual(FIRST_TIME_TIPS.map((t) => t.id), ['nightfall', 'combat', 'darkBeacon', 'lowLantern', 'rain', 'mine']);
  assert.equal(Object.isFrozen(FIRST_TIME_TIPS), true);
  for (const t of FIRST_TIME_TIPS) assert.ok(t.text.length > 20);
  // Nightfall requires outdoor night AND day1IntroDone.
  assert.equal(firstTimeTipFor({ nightOutdoors: true, day1IntroDone: false }), null);
  assert.equal(firstTimeTipFor({ nightOutdoors: true, day1IntroDone: true }).id, 'nightfall');
  // Threat overrides beacon/lantern/rain/mine (but not unseen nightfall).
  assert.equal(firstTimeTipFor({ threatNear: true, nearUnlitBeacon: true, lanternLow: true, raining: true, inMine: true }).id, 'combat');
  assert.equal(firstTimeTipFor({ nightOutdoors: true, day1IntroDone: true, threatNear: true }).id, 'nightfall');
  assert.equal(firstTimeTipFor({ nearUnlitBeacon: true, lanternLow: true }).id, 'darkBeacon');
  assert.equal(firstTimeTipFor({ lanternLow: true, raining: true }).id, 'lowLantern');
  assert.equal(firstTimeTipFor({ raining: true, inMine: true }).id, 'rain');
  assert.equal(firstTimeTipFor({ inMine: true }).id, 'mine');
  assert.equal(firstTimeTipFor({}), null);
  // Seen memory skips to the next eligible tip.
  const seen = { combat: true, darkBeacon: true };
  assert.equal(firstTimeTipFor({ seen, threatNear: true, nearUnlitBeacon: true, lanternLow: true }).id, 'lowLantern');
  assert.equal(firstTimeTipFor({ seen: { nightfall: true, combat: true }, nightOutdoors: true, day1IntroDone: true, threatNear: true }), null);
  // Defaults safe.
  assert.equal(firstTimeTipFor(), null);
  assert.equal(firstTimeTipFor({ seen: null, inMine: true }).id, 'mine');
});

// Minimal audio backend that logs frequencies, panners and gain ramps.
function makeAudioBackend() {
  const log = { gains: 0, oscs: 0, buffers: 0, sources: 0, filters: 0, starts: 0, stops: 0, panners: 0, ramps: [], freqs: [], connects: 0 };
  const param = (value = 0) => ({
    value,
    setValueAtTime(v) { this.value = v; if (this === undefined) return; },
    linearRampToValueAtTime(v) { log.ramps.push(v); },
    exponentialRampToValueAtTime(v) { log.ramps.push(v); },
    cancelScheduledValues() {},
  });
  const freqParam = (value = 0) => ({
    value,
    setValueAtTime(v) { this.value = v; log.freqs.push(v); },
    linearRampToValueAtTime(v) { log.freqs.push(v); },
  });
  const node = (extra = {}) => ({ connect() { log.connects++; }, disconnect() {}, ...extra });
  const ctx = {
    currentTime: 0, sampleRate: 44100, state: 'suspended', destination: node(),
    resume() { ctx.state = 'running'; }, close() { ctx.state = 'closed'; },
    createGain() { log.gains++; return node({ gain: param(1) }); },
    createOscillator() { log.oscs++; return node({ type: 'sine', frequency: freqParam(440), start() { log.starts++; }, stop() { log.stops++; } }); },
    createBuffer(_ch, len) { log.buffers++; return { length: len, getChannelData: () => new Float32Array(len) }; },
    createBufferSource() { log.sources++; return node({ buffer: null, loop: false, start() { log.starts++; }, stop() { log.stops++; } }); },
    createBiquadFilter() { log.filters++; return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); },
    createStereoPanner() { log.panners++; return node({ pan: param(0) }); },
  };
  return { ctx, log };
}

check('M15 AudioManager: lazy wind/fog/diner/beacon ambience beds, music-box tick, dusk melody swap, pan and new cues', () => {
  // Ambience graph is lazy and separate from the music graph (setMusic leaves it unbuilt).
  const { ctx, log } = makeAudioBackend();
  const m = createAudioManager({ backend: ctx });
  m.unlock();
  m.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: false });
  assert.equal(log.gains, 29, 'music graph unchanged (master + 4 buses + 24 pad gains)');
  m.setAmbience({ wind: 1, fog: 0.5, diner: 0, beacon: 1 });
  assert.ok(log.gains >= 33, 'ambience adds four bus gains');
  assert.equal(log.sources, 2, 'wind + fog looping noise sources');
  assert.equal(log.oscs, 24 + 3, 'diner adds three hum oscillators');
  const rampsAfterBuild = log.ramps.length;
  assert.ok(log.ramps.some((v) => Math.abs(v - 0.115) < 1e-9), 'wind bus scaled to 0.115');
  assert.ok(log.ramps.some((v) => Math.abs(v - 0.045) < 1e-9), 'fog 0.5 -> 0.045');
  assert.ok(log.ramps.some((v) => Math.abs(v - 0.16) < 1e-9), 'beacon bus 0.16');
  // Quantized dedupe: tiny drift doesn't add ramps.
  m.setAmbience({ wind: 0.999, fog: 0.5, diner: 0, beacon: 1 });
  assert.equal(log.ramps.length, rampsAfterBuild, 'unchanged quantized ambience is a no-op');
  // Beacon music-box tick: silent until 1.7 s, then one soft high chime.
  const oscsBefore = log.oscs;
  m.tickAmbience(0.5); m.tickAmbience(0.5); m.tickAmbience(0.5);
  assert.equal(log.oscs, oscsBefore, 'chime waits for the 1.7 s timer');
  m.tickAmbience(0.3);
  assert.ok(log.oscs > oscsBefore, 'beacon music-box chimes after 1.7 s');
  // No beacon level -> no chimes.
  m.setAmbience({ wind: 1, fog: 0, diner: 0, beacon: 0 });
  const oscsNoBeacon = log.oscs;
  m.tickAmbience(2.0);
  assert.equal(log.oscs, oscsNoBeacon, 'no chime without a lit Beacon in earshot');
  m.dispose();
  assert.equal(ctx.state, 'closed');
  // Dusk variation: MUSIC_MELODIES.dusk exists, and setMusic dusk swaps the day phrase notes.
  assert.ok(Array.isArray(MUSIC_MELODIES.dusk) && MUSIC_MELODIES.dusk.length === MUSIC_MELODIES.day.length);
  const day = makeAudioBackend();
  const md = createAudioManager({ backend: day.ctx });
  md.unlock();
  md.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: false, dusk: false });
  md.tickMusic(0.5);
  assert.ok(day.log.freqs.includes(261.63), 'ordinary day phrase starts on C4');
  md.dispose();
  const dusk = makeAudioBackend();
  const mk = createAudioManager({ backend: dusk.ctx });
  mk.unlock();
  mk.setMusic({ mood: 'day', threat: 0, moodDuck: 1, birds: false, dusk: true });
  mk.tickMusic(0.5);
  assert.ok(dusk.log.freqs.includes(196.0), 'dusk variation starts on G3');
  assert.equal(dusk.log.freqs.includes(261.63), false, 'dusk phrase differs from the day phrase');
  mk.dispose();
  // Directional Wailer scream: a non-zero pan creates StereoPanner nodes; zero pan does not.
  const panB = makeAudioBackend();
  const mp = createAudioManager({ backend: panB.ctx });
  mp.unlock();
  assert.equal(AUDIO_CUES.includes('bellEcho'), true);
  assert.equal(AUDIO_CUES.includes('beaconChime'), true);
  mp.cue('wailerScream', { volume: 0.8, pan: 0.6 });
  assert.ok(panB.log.panners >= 1, 'panned Wailer scream uses a StereoPanner');
  assert.ok(panB.log.oscs + panB.log.sources > 0);
  const panZero = makeAudioBackend();
  const mz = createAudioManager({ backend: panZero.ctx });
  mz.unlock();
  mz.cue('wailerScream', { volume: 0.8, pan: 0 });
  assert.equal(panZero.log.panners, 0, 'centre pan skips the panner');
  // New cues synthesize.
  const beforeEcho = panB.log.oscs + panB.log.sources;
  mp.cue('bellEcho');
  assert.ok(panB.log.oscs + panB.log.sources > beforeEcho, 'bellEcho synthesizes echoes');
  const beforeChime = panB.log.oscs + panB.log.sources;
  mp.cue('beaconChime');
  assert.ok(panB.log.oscs + panB.log.sources > beforeChime, 'beaconChime synthesizes arpeggio notes');
  mp.dispose(); mz.dispose();
});

// Tiny DOM stub for PhotoOverlay.
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.type = '';
    this.style = {};
    this.children = [];
    this.attrs = {};
    this._listeners = {};
    this._text = '';
    this.parent = null;
    this.disabled = false;
    this.href = '';
    this.download = '';
    this.clicked = 0;
  }
  get textContent() { return this._text; }
  set textContent(value) {
    this._text = String(value);
    if (this._text === '') this.children.length = 0;
  }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  remove() {
    if (this.parent == null) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
  }
  fire(type, event = {}) {
    const ev = { target: this, stopPropagation() {}, preventDefault() {}, ...event };
    for (const fn of this._listeners[type] ?? []) fn(ev);
  }
  click() { this.clicked += 1; }
  find(predicate) {
    if (predicate(this)) return this;
    for (const c of this.children) { const hit = c.find(predicate); if (hit) return hit; }
    return null;
  }
}

check('M15 PhotoOverlay DOM stub: snapshot card, Save PNG, fallback, pause under photo and close paths', () => {
  assert.equal(createPhotoOverlay({ engine: {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  const anchors = [];
  globalThis.document = {
    body,
    createElement(tag) {
      const el = new FakeEl(tag);
      if (tag === 'a') anchors.push(el);
      return el;
    },
  };
  try {
    let pausedReason = null;
    let resumedReason = null;
    let keyListener = null;
    const engine = {
      pause(r) { pausedReason = r; },
      resume(r) { resumedReason = r; },
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    let captureResult = 'data:image/png;base64,AAAA';
    const caption = { title: 'HARVEST HOLLOW', line: 'Autumn 1 · 6:00 AM · The Valley', filename: 'harvest-hollow-postcard-autumn-1-6-00-am.png' };
    const overlay = createPhotoOverlay({
      engine,
      readCaption: () => caption,
      capture: () => captureResult,
    });
    assert.ok(overlay != null);
    assert.equal(overlay.isOpen(), false);
    assert.equal(overlay.open(), true);
    assert.equal(overlay.isOpen(), true);
    assert.equal(pausedReason, 'photo', 'pauses under its own photo reason');
    assert.equal(overlay.dataUrl(), captureResult);
    assert.deepEqual(overlay.caption(), caption);
    const img = overlay.root.find((el) => el.tagName === 'IMG');
    assert.equal(img.src, captureResult);
    assert.equal(img.style.display, 'block');
    const buttons = [];
    overlay.root.find((el) => { if (el.tagName === 'BUTTON') buttons.push(el); return false; });
    const save = buttons.find((b) => b.textContent === 'Save PNG');
    const closeBtn = buttons.find((b) => b.textContent === 'Close');
    assert.ok(save != null && closeBtn != null);
    assert.equal(save.disabled, false);
    assert.equal(save.style.minHeight, '44px');
    save.fire('click');
    assert.equal(anchors.length, 1, 'Save PNG builds a download anchor');
    assert.equal(anchors[0].href, captureResult);
    assert.equal(anchors[0].download, caption.filename);
    assert.equal(anchors[0].clicked, 1, 'anchor click triggers the download');
    // Card tap doesn't close; Escape/K close with resume.
    overlay.root.fire('pointerdown', { target: overlay.root.children[0] });
    assert.equal(overlay.isOpen(), true);
    keyListener({ code: 'KeyK', preventDefault() {} });
    assert.equal(overlay.isOpen(), false);
    assert.equal(resumedReason, 'photo');
    // Reopen: Enter/Space on a focused button activates the button (stays open); Escape/K close.
    overlay.open();
    globalThis.document.activeElement = save;
    assert.equal(keyListener({ code: 'Enter', preventDefault() {} }), true);
    assert.equal(overlay.isOpen(), true, 'Enter on a focused Save PNG button does not close the card');
    globalThis.document.activeElement = null;
    assert.equal(keyListener({ code: 'Enter', preventDefault() {} }), true);
    assert.equal(overlay.isOpen(), false, 'Enter with no button focused closes the card');
    // Capture unavailable -> fallback note, Save disabled.
    captureResult = null;
    overlay.open();
    assert.equal(overlay.dataUrl(), null);
    assert.equal(img.style.display, 'none');
    assert.equal(save.disabled, true);
    save.fire('click');
    assert.equal(anchors.length, 1, 'disabled snapshot does not build a download anchor');
    closeBtn.fire('click');
    assert.equal(overlay.isOpen(), false);
    // Backdrop closes; closed listener falls through.
    overlay.open();
    overlay.root.fire('pointerdown', { target: overlay.root });
    assert.equal(overlay.isOpen(), false);
    assert.equal(keyListener({ code: 'Escape' }), false, 'closed key listener ignores keys');
    // capture throwing is swallowed into the fallback card.
    overlay.destroy();
    assert.equal(body.children.length, 0);
    const overlay2 = createPhotoOverlay({ engine, readCaption: () => caption, capture: () => { throw new Error('tainted'); } });
    assert.equal(overlay2.open(), true);
    assert.equal(overlay2.dataUrl(), null);
    overlay2.destroy();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

check('M15 AtmosphereLayer: CSS-pixel contract, porch-chest halo, puddles/smoke/fireflies/leaves draw safely', () => {
  const calls = { setTransform: [], arcs: [], fillRects: [], strokes: [], fills: [], ellipses: [] };
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() {}, restore() {}, setTransform(...a) { calls.setTransform.push(a); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    arc(...a) { calls.arcs.push(a); }, ellipse(...a) { calls.ellipses.push(a); },
    fill() { calls.fills.push(String(ctx.fillStyle)); }, stroke() { calls.strokes.push(1); },
    fillRect(...a) { calls.fillRects.push(a); },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const state = { screen: 'playing', drift: 2, stormActive: false };
  const session = {
    activeLocationKey: OVERWORLD_KEY,
    activeLocation: { isOutdoors: true, tileSize: 64, characters: [] },
    state: {
      isRaining: true, isGreenRain: false,
      progression: { beatIndex: 1, starterChestClaimed: false },
    },
  };
  const camera = { worldToLogical: (x, y) => ({ x: x / 40, y: y / 40 }) };
  const world = { clock: 1200 };
  const layer = createAtmosphereLayer({ session, world, state, camera, reducedMotion: () => false });
  assert.equal(layer.id, 'atmosphere');
  assert.equal(layer.target, 'ui');
  assert.equal(layer.order, 22);
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932, logicalWidth: 172, logicalHeight: 372.8 } });
  assert.deepEqual(calls.setTransform[0], [2, 0, 0, 2, 0, 0], 'native UI dpr transform');
  assert.ok(calls.ellipses.length >= 9, 'rain puddles drawn as CSS ellipses');
  assert.ok(calls.arcs.length > 10, 'smoke/fireflies/porch halo arcs drawn');
  // Porch chest CSS centre: tile (26.5, 14.25) * 64 / 40 * 2.5 = (106, 57); a pulsing gold halo arc sits there.
  const halo = calls.arcs.find(([x, y, r]) => Math.abs(x - 106) < 1e-6 && Math.abs(y - 57) < 1e-6 && r > 20);
  assert.ok(halo != null, `porch-chest halo at CSS (106,57), arcs=${JSON.stringify(calls.arcs.slice(-4))}`);
  // Title screen draws nothing.
  state.screen = 'title';
  const before = calls.setTransform.length;
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.equal(calls.setTransform.length, before, 'title skip before beginHud');
  // Storm Nights suppress chimney smoke (review fix): at 6:00 with rain off, a clear sky draws
  // smoke puffs, a storm draws none.
  state.screen = 'playing';
  session.state.isRaining = false;
  const smokeCount = () => calls.fills.filter((s) => s.startsWith('rgba(208,214,216,')).length;
  world.clock = 360;
  calls.fills.length = 0;
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.ok(smokeCount() > 0, 'morning clear sky draws chimney smoke');
  state.stormActive = true;
  calls.fills.length = 0;
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.equal(smokeCount(), 0, 'Storm Night suppresses chimney smoke');
  state.stormActive = false;
  session.state.isRaining = true;
  // Reduced motion: identical arcs/fills at two drift values — smoke, fireflies, ripples and the
  // porch halo all freeze while puddles/highlight still paint.
  world.clock = 1140; // 19:00: fireflies + porch highlight + smoke live
  const layerRM = createAtmosphereLayer({ session, world, state, camera, reducedMotion: () => true });
  calls.arcs.length = 0; calls.fills.length = 0;
  state.drift = 2;
  layerRM.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  const rmA = { arcs: JSON.stringify(calls.arcs), fills: JSON.stringify(calls.fills) };
  assert.ok(calls.arcs.length > 10 && calls.setTransform.length >= 1, 'reduced-motion still paints puddles/highlight');
  calls.arcs.length = 0; calls.fills.length = 0;
  state.drift = 9;
  layerRM.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.equal(JSON.stringify(calls.arcs), rmA.arcs, 'reduced motion freezes smoke/firefly/halo arcs');
  assert.equal(JSON.stringify(calls.fills), rmA.fills, 'reduced motion freezes glow alpha/firefly rects');
});

check('M15 PauseOverlay: optional Photo Mode row renders only when onPhotoMode is wired and runs it on click', () => {
  assert.equal(createPauseOverlay({ engine: {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = {
    body,
    createElement(tag) { return new FakeEl(tag); },
  };
  try {
    const engine = {
      pause() {}, resume() {},
      input: { addKeyListener() { return () => {}; } },
    };
    const labels = (overlay) => overlay.root.find((el) => { if (el.tagName === 'BUTTON') labelsOut.push(el.textContent); return false; });
    const labelsOut = [];
    let photoCalls = 0;
    const wired = createPauseOverlay({
      engine,
      onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {},
      onPhotoMode: () => { photoCalls += 1; },
    });
    labels(wired);
    assert.equal(labelsOut.includes('Photo Mode'), true, 'Photo Mode row rendered when wired');
    const photoBtn = wired.root.find((el) => el.tagName === 'BUTTON' && el.textContent === 'Photo Mode');
    assert.ok(photoBtn != null && photoBtn.style.minHeight === '44px', 'Photo Mode row is a 44px touch target');
    photoBtn.fire('click');
    assert.equal(photoCalls, 1, 'clicking Photo Mode runs onPhotoMode');
    wired.destroy();
    labelsOut.length = 0;
    const plain = createPauseOverlay({
      engine,
      onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {},
    });
    labels(plain);
    assert.equal(labelsOut.includes('Photo Mode'), false, 'no Photo Mode row when callback is omitted');
    assert.equal(labelsOut.includes('Resume'), true);
    plain.destroy();
    assert.equal(body.children.length, 0, 'destroy removes both pause roots');
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
