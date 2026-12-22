/**
 * verify-milestone17.mjs — M17 "First 60 Seconds & The One-More-Night Loop" checks (Q-195).
 *
 *   - Pure cold-open state machine (js/progression/coldOpen.js): hold-to-progress stages, stage
 *     events, lamp/outro auto-run, single finish, skip idempotence, view helper.
 *   - Pure Dusk Forecast + Morning Report (js/progression/valleyRhythm.js): every signature-night
 *     forecast variant incl. echo cycles and lifted road; eve/nightfall strings; night stats;
 *     hasMorningReport; grading thresholds, rows, notes, labels.
 *   - Pure Night Strip schedule (js/progression/nightStrip.js): edge-based shot capture, jumps,
 *     captured dedupe, panels helper.
 *   - PostcardComposer: baked cream postcard PNG (frame, snapshot, title, caption, footer),
 *     portrait scaling, null-safe failures, downloadDataUrl anchor.
 *   - NightStripComposer: 2×2 contact sheet PNG, placeholders for missing shots, saveNightStrip
 *     filename/download.
 *   - TitleBackdropLayer: live animated dusk Homestead (draws on title, animated by injected clock,
 *     frozen by reduced motion, skipped off-title); titleMenuLayout / titleMenuHit geometry.
 *   - ColdOpenLayer: drives tick(dt, holding), draws each stage + outro text, CSS-pixel contract.
 *   - MorningReportOverlay + ColdOpenOverlay DOM stubs: pause under 'report', rows/notes/strip,
 *     Save Night Strip, Start the Day, keys/backdrop/close, Skip button 44px.
 *   - IntroOverlay storytelling fix: no other-IP reference in player-facing slide text (Q-183).
 *
 * Headless: no real DOM/engine/session; tiny fake DOM + recording canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  COLD_OPEN_STAGES, COLD_OPEN_OUTRO_SECONDS, COLD_OPEN_TITLE, COLD_OPEN_SUBTITLE,
  createColdOpenState, coldOpenStep, coldOpenSkip, coldOpenView,
} from '../js/progression/coldOpen.js';
import {
  NIGHT_LABELS, FORECAST_COLORS, duskForecastAt, createNightStats, hasMorningReport, morningReportFor,
  shouldOpenMorningReport,
} from '../js/progression/valleyRhythm.js';
import {
  NIGHT_STRIP_SHOTS, NIGHT_STRIP_CLOCK_SHOTS, NIGHT_STRIP_THUMB, dueNightStripShots, nextNightStripShot,
  createNightStripState, nightStripPanels,
} from '../js/progression/nightStrip.js';
import { composePostcard, downloadDataUrl, POSTCARD_LAYOUT } from '../games/harvest-hollow/render/PostcardComposer.js';
import { composeNightStrip, saveNightStrip, NIGHT_STRIP_LAYOUT } from '../games/harvest-hollow/render/NightStripComposer.js';
import { createTitleBackdropLayer } from '../games/harvest-hollow/render/TitleBackdropLayer.js';
import { createColdOpenLayer } from '../games/harvest-hollow/render/ColdOpenLayer.js';
import {
  createTitleLayer, titleMenuLayout, titleMenuHit,
} from '../games/harvest-hollow/render/OverlayLayers.js';
import { createMorningReportOverlay } from '../games/harvest-hollow/render/MorningReportOverlay.js';
import { createColdOpenOverlay } from '../games/harvest-hollow/render/ColdOpenOverlay.js';
import { INTRO_SLIDES } from '../games/harvest-hollow/render/IntroOverlay.js';
import { createProgressionState } from '../js/progression/hollowProgression.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/** Recording 2D context for layer/composer tests. */
function makeRecordingCtx({ withEllipse = false } = {}) {
  const calls = {
    fillText: [], fillRect: [], drawImage: [], arc: [], rects: [], lines: [], gradients: 0,
    setTransform: [], strokes: 0, fills: 0, texts: [],
  };
  const gradient = () => ({ stops: [], addColorStop(o, c) { this.stops.push([o, c]); } });
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic', imageSmoothingEnabled: true,
    save() {}, restore() {}, setTransform(...a) { calls.setTransform.push(a); }, scale() {},
    beginPath() {}, closePath() {}, moveTo(x, y) { calls.lines.push([x, y]); }, lineTo(x, y) { calls.lines.push([x, y]); },
    quadraticCurveTo() {},
    fillRect(...a) { calls.fillRect.push({ args: a, style: typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'gradient' }); },
    strokeRect() {}, clearRect() {},
    arc(...a) { calls.arc.push(a); },
    fill() { calls.fills += 1; }, stroke() { calls.strokes += 1; },
    fillText(...a) { calls.fillText.push(a); calls.texts.push(String(a[0])); },
    measureText(text) { return { width: String(text).length * 6.6 }; },
    createLinearGradient() { calls.gradients += 1; return gradient(); },
    createRadialGradient() { calls.gradients += 1; return gradient(); },
    drawImage(...a) { calls.drawImage.push(a); },
  };
  if (withEllipse) ctx.ellipse = () => {};
  return { ctx, calls };
}

const HALF_TURN = COLD_OPEN_STAGES.map((s) => s.holdSeconds / 2);

check('M17 pure cold open: hold-to-walk stages, lantern/lamp beats, auto outro, skip idempotence', () => {
  assert.deepEqual(COLD_OPEN_STAGES.map((s) => s.id), ['road', 'watcher', 'lamp']);
  for (const stage of COLD_OPEN_STAGES) {
    assert.ok(stage.holdSeconds > 0.5 && stage.holdSeconds <= 4);
    assert.ok(stage.title.length > 5 && stage.caption.length > 20 && stage.prompt.length > 3 && stage.hint.length > 8);
    assert.match(stage.accent, /^#[0-9a-f]{6}$/i);
  }
  let state = createColdOpenState();
  assert.deepEqual(state, { stageIndex: 0, progress: 0, elapsedMs: 0, totalMs: 0, phase: 'stage', outroMs: 0, finished: false, skipped: false });
  // The shell steps once per frame, so tests step in <= 0.1 s slices; `dt` is clamped per call so
  // a long tab-switch spike can never jump a whole stage.
  const advance = (input, seconds, holding) => {
    let cur = input;
    let events = [];
    let finished = false;
    let left = seconds;
    while (left > 1e-9) {
      const dt = Math.min(0.1, left);
      const res = coldOpenStep(cur, { dt, holding });
      cur = res.state;
      events = events.concat(res.events);
      finished = finished || res.finished;
      left -= dt;
    }
    return { state: cur, events, finished };
  };
  // First call: tiny clamp proof — dt 99 advances at most 0.25 s of the 2.4 s road.
  const spike = coldOpenStep(state, { dt: 99, holding: true });
  assert.ok(spike.state.progress < 0.2 && spike.state.stageIndex === 0, 'dt clamped per step');
  // Holding false does nothing; holding true fills the bar.
  let res = advance(state, 1, false);
  assert.equal(res.state.progress, 0);
  assert.equal(res.events.length, 0);
  res = advance(state, HALF_TURN[0], true);
  state = res.state;
  assert.ok(Math.abs(state.progress - 0.5) < 1e-6);
  assert.equal(state.stageIndex, 0);
  // Finishing the road advances to watcher with the stage event.
  res = advance(state, HALF_TURN[0], true);
  state = res.state;
  assert.equal(state.stageIndex, 1);
  assert.equal(state.progress, 0);
  assert.deepEqual(res.events, ['stage:watcher']);
  // Watcher beat -> lamp.
  res = advance(state, COLD_OPEN_STAGES[1].holdSeconds, true);
  state = res.state;
  assert.equal(state.stageIndex, 2);
  assert.deepEqual(res.events, ['stage:lamp']);
  // Lamp beat -> outro + lampLit, not finished yet.
  res = advance(state, COLD_OPEN_STAGES[2].holdSeconds, true);
  state = res.state;
  assert.equal(state.phase, 'outro');
  assert.equal(state.progress, 1);
  assert.deepEqual(res.events, ['lampLit']);
  assert.equal(res.finished, false);
  // Outro advances on its own (no holding) and finishes exactly once at COLD_OPEN_OUTRO_SECONDS.
  res = advance(state, COLD_OPEN_OUTRO_SECONDS / 2, false);
  assert.equal(res.state.finished, false);
  assert.equal(res.events.length, 0);
  res = advance(res.state, COLD_OPEN_OUTRO_SECONDS, false);
  assert.equal(res.state.finished, true);
  assert.equal(res.state.phase, 'done');
  assert.deepEqual(res.events, ['finished']);
  // Further steps are inert.
  res = coldOpenStep(res.state, { dt: 5, holding: true });
  assert.equal(res.finished, true);
  assert.equal(res.events.length, 0);
  // Skip is idempotent and resolves finished/skipped.
  const skipped = coldOpenSkip(createColdOpenState());
  assert.equal(skipped.finished, true);
  assert.equal(skipped.state.skipped, true);
  assert.deepEqual(skipped.events, ['skipped', 'finished']);
  const again = coldOpenSkip(skipped.state);
  assert.equal(again.finished, true);
  assert.equal(again.events.length, 0);
  assert.equal(coldOpenSkip(null).finished, true);
  // View helper.
  const view0 = coldOpenView(createColdOpenState());
  assert.equal(view0.active, true);
  assert.equal(view0.stage.id, 'road');
  assert.equal(view0.totalHoldSeconds, COLD_OPEN_STAGES.reduce((n, s) => n + s.holdSeconds, 0));
  const outroView = coldOpenView({ ...createColdOpenState(), phase: 'outro', outroMs: COLD_OPEN_OUTRO_SECONDS * 500, finished: false });
  assert.equal(outroView.active, true);
  assert.equal(outroView.stage, null);
  assert.ok(outroView.outroProgress > 0.49 && outroView.outroProgress < 0.51);
  assert.equal(coldOpenView(null).active, false);
});

check('M17 Dusk Forecast: every night variant, echo-cycle wording, eve/nightfall lines and lifted road', () => {
  const dark = { homestead: false, woods: false, mine: false };
  // Day 1 onboarding -> The First Night.
  const first = duskForecastAt({ daysPlayed: 1, day1IntroDone: false, beacons: dark });
  assert.equal(first.id, 'watcher');
  assert.equal(first.label, 'The First Night');
  assert.equal(first.tone, 'eerie');
  assert.equal(first.color, FORECAST_COLORS.eerie);
  assert.match(first.hud, /first night/i);
  assert.match(first.eve, /5:30 bell/);
  assert.match(first.hint, /watcher/i);
  // Night 2 -> The First Cry.
  const cry = duskForecastAt({ daysPlayed: 2, day1IntroDone: true, beacons: dark });
  assert.equal(cry.id, 'firstCry');
  assert.equal(cry.label, 'The First Cry');
  assert.match(cry.hud, /First Cry/);
  // Storm Night (Day 4) -> storm warnings.
  const storm = duskForecastAt({ daysPlayed: 4, day1IntroDone: true, beacons: dark });
  assert.equal(storm.id, 'storm');
  assert.equal(storm.label, 'Storm Night');
  assert.equal(storm.tone, 'warning');
  assert.match(storm.hud, /Streetlamps sputter/i);
  assert.match(storm.eve, /wind is rising/);
  assert.match(storm.nightfall, /storm breaks/);
  // Fog-Wall Night (Day 3 / 6) -> crawler warning; keeps the 'Blight-Crawlers' nightfall copy.
  const fog = duskForecastAt({ daysPlayed: 3, day1IntroDone: true, beacons: dark });
  assert.equal(fog.id, 'fogWall');
  assert.equal(fog.tone, 'danger');
  assert.match(fog.hud, /Fog-Wall Night/);
  assert.match(fog.hud, /Crawlers hunt unlit crops/);
  assert.ok(fog.nightfall.includes('Blight-Crawlers'));
  assert.equal(fog.waveBonus, 0);
  // Echo cycle odd Night 5: Fog-Wall again with the extra-crawler wording and echo hint.
  const echoFog = duskForecastAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark, cycle: 1 });
  assert.equal(echoFog.id, 'fogWall');
  assert.equal(echoFog.waveBonus, 1);
  assert.equal(echoFog.cycle, 1);
  assert.match(echoFog.hud, /thicker Fog-Wall Night; 1 extra field crawler/);
  assert.ok(echoFog.nightfall.includes('Blight-Crawlers'));
  assert.match(echoFog.hint, /Echo Cycle 1/);
  assert.match(duskForecastAt({ daysPlayed: 7, day1IntroDone: true, beacons: dark, cycle: 2 }).hud, /2 extra field crawlers/);
  // Quiet nights: cycle-0 odd night 5 mentions the one Wailer; echo cycle 2 quiet mentions 3.
  const quiet = duskForecastAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark });
  assert.equal(quiet.id, 'quiet');
  assert.equal(quiet.label, 'Quiet Night');
  assert.match(quiet.hud, /Quiet\. 1 Wailer walks after midnight/);
  const quiet3 = duskForecastAt({ daysPlayed: 8, day1IntroDone: true, beacons: dark, cycle: 2 });
  assert.equal(quiet3.id, 'quiet');
  assert.match(quiet3.hud, /3 Wailers walk after midnight/);
  // Beacon #3 lit -> lifted.
  const lifted = duskForecastAt({ daysPlayed: 5, day1IntroDone: true, beacons: { ...dark, mine: true }, cycle: 3 });
  assert.equal(lifted.id, 'lifted');
  assert.equal(lifted.tone, 'calm');
  assert.match(lifted.hud, /clear/);
  assert.match(lifted.eve, /open road/);
  // Labels cover all signature ids.
  for (const id of ['watcher', 'onboarding', 'firstCry', 'storm', 'fogWall', 'quiet', 'lifted']) {
    assert.equal(typeof NIGHT_LABELS[id], 'string');
  }
  // Every variant carries complete fields.
  for (const f of [first, cry, storm, fog, echoFog, quiet, quiet3, lifted]) {
    assert.ok(f.hud.length > 10 && f.eve.length > 10 && f.nightfall.length > 10 && f.hint.length > 10);
    assert.match(f.color, /^#[0-9a-f]{6}$/i);
    assert.ok(Number.isInteger(f.wailers) && f.wailers >= 1 && f.wailers <= 3);
  }
});

check('M17 Morning Report rules: night stats, report gate, grading thresholds, rows and notes', () => {
  const fresh = createNightStats();
  assert.deepEqual(Object.keys(fresh).sort(), [
    'blightedCrops', 'destroyedCrops', 'forecastId', 'hitsTaken', 'hollowTide', 'monstersKilled', 'torchesSnuffed', 'wailerSeen', // M20 (Q-198) added hollowTide
  ]);
  assert.equal(fresh.hollowTide, false, 'M20: the Hollow Tide flag starts false');
  assert.equal(hasMorningReport(fresh), false, 'a fresh daytime nap has no night to report');
  assert.equal(hasMorningReport(fresh, true), true, 'a Cozy Fail always reports');
  assert.equal(hasMorningReport({ ...fresh, forecastId: 'quiet' }), true, 'a night began');
  assert.equal(hasMorningReport({ ...fresh, blightedCrops: 1 }), true);
  assert.equal(hasMorningReport({ ...fresh, wailerSeen: true }), true);
  assert.equal(hasMorningReport(null), false);

  // All quiet night: calm grade, zero rows, grown note.
  const calm = morningReportFor({ nightStats: { ...fresh, forecastId: 'quiet' }, day: 3, farmSummary: { grown: 4, ready: 2, sold: 120 } });
  assert.equal(calm.title, 'Morning Report — Day 3');
  assert.equal(calm.subtitle, 'Night 2 · Quiet Night');
  assert.equal(calm.nightNumber, 2);
  assert.equal(calm.grade, 'All Quiet');
  assert.equal(calm.stamp, 'ALL QUIET');
  assert.equal(calm.tone, 'calm');
  assert.equal(calm.trouble, 0);
  assert.equal(calm.rows.length, 6);
  assert.deepEqual(calm.rows.map((r) => r.value), [0, 0, 0, 0, 0, '120g']);
  assert.equal(calm.notes.length, 1);
  assert.match(calm.notes[0], /4 crops grew overnight; 2 ready to harvest/);

  // One blighted crop -> Held the Line (good).
  const held = morningReportFor({ nightStats: { ...fresh, forecastId: 'fogWall', blightedCrops: 1 }, day: 4 });
  assert.equal(held.grade, 'Held the Line');
  assert.equal(held.stamp, 'HELD THE LINE');
  assert.equal(held.tone, 'good');
  assert.equal(held.trouble, 1);
  assert.equal(held.nightLabel, 'Fog-Wall Night');

  // Destroyed crops + hit -> A Hard Night (warning).
  const hard = morningReportFor({
    nightStats: { ...fresh, forecastId: 'storm', destroyedCrops: 2, hitsTaken: 1, torchesSnuffed: 1, monstersKilled: 3 },
    day: 5, watcherVanished: true,
  });
  assert.equal(hard.trouble, 2 * 2 + 1 + 2);
  assert.equal(hard.grade, 'A Hard Night');
  assert.equal(hard.tone, 'warning');
  assert.equal(hard.rows.find((r) => r.key === 'monsters').value, 3);
  assert.ok(hard.notes.some((n) => /watcher was gone/.test(n)));

  // Wailer walked adds 2 trouble + a note; fromFail forces Survived the Dark + note.
  const wailed = morningReportFor({ nightStats: { ...fresh, forecastId: 'quiet', wailerSeen: true, blightedCrops: 2, hitsTaken: 1 }, day: 6 });
  assert.equal(wailed.trouble, 2 + 2 + 2);
  assert.equal(wailed.tone, 'warning');
  assert.ok(wailed.notes.some((n) => /Wailer walked at midnight/.test(n)));
  const failed = morningReportFor({ nightStats: { ...fresh }, day: 2, fromFail: true, farmSummary: { sold: 30 } });
  assert.equal(failed.grade, 'Survived the Dark');
  assert.equal(failed.stamp, 'YOU MADE IT TO DAWN');
  assert.equal(failed.tone, 'danger');
  assert.ok(failed.trouble >= 4);
  assert.ok(failed.notes.some((n) => /Vance carried you home/.test(n)));
  assert.equal(failed.rows.find((r) => r.key === 'shipped').value, '30g');
  // Big trouble also lands on Survived the Dark.
  const rough = morningReportFor({ nightStats: { ...fresh, forecastId: 'fogWall', destroyedCrops: 4, blightedCrops: 3 }, day: 9 });
  assert.equal(rough.grade, 'Survived the Dark');
  // Safe defaults.
  const blank = morningReportFor();
  assert.equal(blank.day, 1);
  assert.equal(blank.nightNumber, 1);
  assert.equal(blank.nightLabel, 'Quiet Night');
  assert.equal(blank.grade, 'All Quiet');
  // Delayed-open guard: current token, live play screen, awake and no fade in flight.
  assert.equal(shouldOpenMorningReport({ currentSeq: 4, seq: 4, screen: 'playing', sleeping: false, fadeTarget: 0 }), true);
  assert.equal(shouldOpenMorningReport({ currentSeq: 5, seq: 4, screen: 'playing', sleeping: false, fadeTarget: 0 }), false, 'stale token');
  assert.equal(shouldOpenMorningReport({ currentSeq: 4, seq: 4, screen: 'title', sleeping: false, fadeTarget: 0 }), false, 'title return');
  assert.equal(shouldOpenMorningReport({ currentSeq: 4, seq: 4, screen: 'playing', sleeping: true, fadeTarget: 0 }), false, 'still sleeping');
  assert.equal(shouldOpenMorningReport({ currentSeq: 4, seq: 4, screen: 'playing', sleeping: false, fadeTarget: 1 }), false, 'warp fade in flight');
  assert.equal(shouldOpenMorningReport(), false, 'safe defaults refuse');
});

check('M17 Night Strip schedule: edge-based due shots, jumps, captured dedupe, panels helper', () => {
  assert.deepEqual(NIGHT_STRIP_SHOTS.map((s) => s.id), ['dusk', 'threat', 'midnight', 'dawn']);
  assert.deepEqual(NIGHT_STRIP_CLOCK_SHOTS.map((s) => s.id), ['dusk', 'threat', 'midnight']);
  assert.deepEqual(NIGHT_STRIP_SHOTS.map((s) => s.minute), [1080, 1320, 1470, null]);
  assert.deepEqual(NIGHT_STRIP_THUMB, { width: 320, height: 180 });
  // Crossing each threshold once.
  assert.deepEqual(dueNightStripShots({ prevMinute: 1079, minute: 1080 }).map((s) => s.id), ['dusk']);
  assert.deepEqual(dueNightStripShots({ prevMinute: 1080, minute: 1081 }).map((s) => s.id), []);
  assert.deepEqual(dueNightStripShots({ prevMinute: 1319, minute: 1320 }).map((s) => s.id), ['threat']);
  assert.deepEqual(dueNightStripShots({ prevMinute: 1469.5, minute: 1470.2 }).map((s) => s.id), ['midnight']);
  // A big jump catches every crossed shot in strip order (never the dawn wake shot).
  assert.deepEqual(dueNightStripShots({ prevMinute: 1000, minute: 1500 }).map((s) => s.id), ['dusk', 'threat', 'midnight']);
  // Captured marks dedupe; a later edge never repeats them.
  assert.deepEqual(dueNightStripShots({ prevMinute: 1000, minute: 1500, captured: { dusk: true } }).map((s) => s.id), ['threat', 'midnight']);
  assert.deepEqual(dueNightStripShots({ prevMinute: 1000, minute: 1090, captured: { dusk: true } }), []);
  // Non-finite / backwards clocks never fire.
  assert.deepEqual(dueNightStripShots({ prevMinute: 1100, minute: 1090 }), []);
  assert.deepEqual(dueNightStripShots({ prevMinute: 1000, minute: NaN }), []);
  assert.equal(nextNightStripShot({ prevMinute: 1300, minute: 1330 })?.id, 'threat');
  assert.equal(nextNightStripShot({ prevMinute: 1081, minute: 1090 }), null);
  // State + panels helper.
  const strip = createNightStripState();
  assert.deepEqual(strip, { captured: {}, thumbs: {}, previews: {} });
  const panels = nightStripPanels(null);
  assert.equal(panels.length, 4);
  assert.deepEqual(panels.map((p) => p.id), ['dusk', 'threat', 'midnight', 'dawn']);
  assert.ok(panels.every((p) => p.image === null && p.preview === null && p.label.length > 0 && p.caption.length > 0));
  const thumb = { width: 320, height: 180 };
  const withShots = nightStripPanels({ thumbs: { dusk: thumb }, previews: { dusk: 'data:image/jpeg;base64,AA' } });
  assert.equal(withShots[0].image, thumb);
  assert.equal(withShots[0].preview, 'data:image/jpeg;base64,AA');
  assert.equal(withShots[1].image, null);
});

check('M17 PostcardComposer: baked cream postcard PNG (frame + snapshot + caption + site/seed footer), null-safe', () => {
  const makeDoc = () => {
    const canvases = [];
    const anchors = [];
    const doc = {
      createElement(tag) {
        if (tag === 'canvas') {
          const { ctx, calls } = makeRecordingCtx();
          const canvas = {
            width: 0, height: 0, _ctx: ctx, _calls: calls,
            getContext() { return ctx; },
            toDataURL(type) { return `data:${type || 'image/png'};base64,POST`; },
          };
          canvases.push(canvas);
          return canvas;
        }
        const a = {
          tag, href: '', download: '', clicked: 0, parent: null,
          click() { this.clicked += 1; },
          remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; },
        };
        anchors.push(a);
        return a;
      },
      body: {
        children: [],
        appendChild(el) { el.parent = this.body; this.children.push(el); return el; },
      },
      _canvases: canvases,
      _anchors: anchors,
    };
    doc.body = {
      children: [],
      appendChild(el) { el.parent = doc.body; doc.body.children.push(el); return el; },
    };
    return doc;
  };
  const doc = makeDoc();
  const source = { width: 800, height: 450 };
  const caption = { title: 'HARVEST HOLLOW', line: 'Autumn 1 · 6:00 AM · The Valley', filename: 'x.png' };
  const url = composePostcard({ document: doc, source, caption, footerLeft: 'harvest-hollow.onrender.com', footerRight: 'seed 24301' });
  assert.equal(url, 'data:image/png;base64,POST');
  const canvas = doc._canvases[0];
  assert.equal(canvas.width, POSTCARD_LAYOUT.width);
  assert.ok(canvas.height > 450 && canvas.height < 900);
  const calls = canvas._calls;
  assert.ok(calls.fillRect.length >= 2, 'cream card + dark mat');
  assert.equal(calls.fillRect[0].style, POSTCARD_LAYOUT.cream);
  assert.equal(calls.fillRect[1].style, POSTCARD_LAYOUT.mat);
  assert.equal(calls.drawImage.length, 1);
  const [src, dx, dy, dw, dh] = calls.drawImage[0];
  assert.equal(src, source);
  // 16:9 canvas scaled to full inner width (720 - 2*(pad + matPad) = 668), centered, inside the mat.
  const innerW = 720 - 2 * (POSTCARD_LAYOUT.pad + POSTCARD_LAYOUT.matPad);
  assert.equal(innerW, 668);
  assert.equal(dw, innerW);
  assert.equal(dh, Math.round(450 * (innerW / 800)));
  assert.equal(dx, Math.round((720 - dw) / 2));
  assert.equal(dy, POSTCARD_LAYOUT.pad + POSTCARD_LAYOUT.matPad);
  for (const text of ['HARVEST HOLLOW', caption.line, 'harvest-hollow.onrender.com', 'seed 24301']) {
    assert.ok(calls.texts.includes(text), `postcard text ${text}`);
  }
  // Portrait phone snapshot is height-capped (maxShotHeight) and centered.
  const doc2 = makeDoc();
  composePostcard({ document: doc2, source: { width: 860, height: 1864 }, caption });
  const portrait = doc2._canvases[0]._calls.drawImage[0];
  assert.equal(portrait[4], POSTCARD_LAYOUT.maxShotHeight);
  assert.equal(portrait[1], Math.round((720 - portrait[3]) / 2));
  // Footer right omitted -> not drawn.
  const doc3 = makeDoc();
  composePostcard({ document: doc3, source, caption });
  assert.equal(doc3._canvases[0]._calls.texts.includes('seed 24301'), false);
  // Null-safe failures.
  assert.equal(composePostcard({ document: doc, source: null }), null);
  assert.equal(composePostcard({ document: null, source }), null);
  assert.equal(composePostcard({ document: doc, source: { width: 0, height: 0 } }), null);
  assert.equal(composePostcard({ document: { createElement: () => null }, source }), null);
  const throwingDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL() { throw new Error('tainted'); } }) };
  assert.equal(composePostcard({ document: throwingDoc, source }), null);
  // downloadDataUrl: anchor appended, clicked, removed.
  const ddoc = makeDoc();
  assert.equal(downloadDataUrl('data:image/png;base64,ABC', 'postcard.png', ddoc), true);
  assert.equal(ddoc._anchors.length, 1);
  assert.equal(ddoc._anchors[0].href, 'data:image/png;base64,ABC');
  assert.equal(ddoc._anchors[0].download, 'postcard.png');
  assert.equal(ddoc._anchors[0].clicked, 1);
  assert.equal(ddoc.body.children.length, 0, 'download anchor removed after click');
  assert.equal(downloadDataUrl(null, 'x.png', ddoc), false);
  assert.equal(downloadDataUrl('data:x', 'x.png', null), false);
});

check('M17 NightStripComposer: 2x2 cream contact sheet, placeholders, labels/captions, saveNightStrip PNG download', () => {
  const makeDoc = () => {
    const canvases = [];
    const anchors = [];
    const doc = {
      createElement(tag) {
        if (tag === 'canvas') {
          const { ctx, calls } = makeRecordingCtx();
          const canvas = {
            width: 0, height: 0, _calls: calls, getContext: () => ctx,
            toDataURL(type) { return `data:${type || 'image/png'};base64,STRIP`; },
          };
          canvases.push(canvas);
          return canvas;
        }
        const a = {
          tag, href: '', download: '', clicked: 0, parent: null,
          click() { this.clicked += 1; },
          remove() { this.parent = null; },
        };
        anchors.push(a);
        return a;
      },
      _canvases: canvases, _anchors: anchors,
    };
    doc.body = { children: [], appendChild(el) { el.parent = doc.body; doc.body.children.push(el); return el; } };
    return doc;
  };
  const doc = makeDoc();
  const thumbA = { width: 320, height: 180 };
  const thumbC = { width: 320, height: 180 };
  const panels = [
    { id: 'dusk', label: 'DUSK', caption: 'The bell locks the doors', image: thumbA },
    { id: 'threat', label: '22:00', caption: 'The dark comes close', image: null },
    { id: 'midnight', label: '00:30', caption: 'Something cries', image: thumbC },
    { id: 'dawn', label: 'DAWN', caption: 'The sun comes up', image: null },
  ];
  const url = composeNightStrip({
    document: doc, panels, title: 'HARVEST HOLLOW — NIGHT STRIP', subtitle: 'Night 1 · Fog-Wall Night · Day 2',
    stamp: 'HELD THE LINE', footerLeft: 'harvest-hollow.onrender.com', footerRight: 'seed 24301',
  });
  assert.equal(url, 'data:image/png;base64,STRIP');
  const canvas = doc._canvases[0];
  assert.equal(canvas.width, NIGHT_STRIP_LAYOUT.width);
  assert.ok(canvas.height > 480 && canvas.height < 760);
  const calls = canvas._calls;
  assert.equal(calls.drawImage.length, 2, 'one drawImage per captured thumbnail');
  assert.equal(calls.drawImage[0][0], thumbA);
  assert.equal(calls.drawImage[1][0], thumbC);
  for (const text of [
    'HARVEST HOLLOW — NIGHT STRIP', 'Night 1 · Fog-Wall Night · Day 2', 'HELD THE LINE',
    'DUSK', 'The bell locks the doors', '22:00', 'The dark comes close', '00:30', 'Something cries',
    'DAWN', 'The sun comes up', 'harvest-hollow.onrender.com', 'seed 24301',
  ]) {
    assert.ok(calls.texts.includes(text), `strip text ${text}`);
  }
  // saveNightStrip composes + triggers a download anchor with a stable filename.
  const doc2 = makeDoc();
  const report = {
    day: 2, nightNumber: 1, nightLabel: 'Fog-Wall Night', stamp: 'HELD THE LINE', tone: 'good', seed: 24301,
    strip: nightStripPanels({ thumbs: { dusk: thumbA }, previews: { dusk: 'data:image/jpeg;base64,AA' } }),
  };
  assert.equal(saveNightStrip(report, { document: doc2 }), true);
  assert.equal(doc2._anchors.length, 1);
  assert.equal(doc2._anchors[0].href, 'data:image/png;base64,STRIP');
  assert.equal(doc2._anchors[0].download, 'harvest-hollow-night-strip-day-2-night-1.png');
  assert.equal(doc2._anchors[0].clicked, 1);
  assert.equal(saveNightStrip(null, { document: doc2 }), false);
  assert.equal(saveNightStrip({ strip: [] }, { document: doc2 }), false);
  assert.equal(composeNightStrip({ document: null, panels }), null);
});

check('M17 title: titleMenuLayout/hit geometry (portrait + short landscape) and live animated TitleBackdropLayer', () => {
  // Portrait phone: stacked PLAY / CONTINUE [+ NEW GAME+].
  const portrait = titleMenuLayout({ width: 430, height: 932, touch: true, won: false, hasSave: false });
  assert.deepEqual(portrait.buttons.map((b) => b.id), ['play', 'continue']);
  assert.equal(portrait.buttons[0].primary, true);
  assert.equal(portrait.buttons[0].h, 46);
  assert.equal(portrait.buttons[0].w, 300);
  assert.equal(portrait.buttons[1].y, portrait.buttons[0].y + 46 + 10);
  assert.equal(portrait.buttons[0].x, Math.round((430 - 300) / 2));
  assert.equal(portrait.buttons[1].enabled, false, 'Continue dim when no auto-save exists');
  const wonSave = titleMenuLayout({ width: 430, height: 932, touch: true, won: true, hasSave: true });
  assert.deepEqual(wonSave.buttons.map((b) => b.id), ['play', 'continue', 'ngplus']);
  assert.equal(wonSave.buttons[1].enabled, true);
  assert.equal(wonSave.buttons[2].label, 'NEW GAME+');
  assert.ok(wonSave.buttons[2].y + wonSave.buttons[2].h < 932);
  // Short landscape phone: one horizontal row of 44px buttons, still inside the viewport.
  const landscape = titleMenuLayout({ width: 844, height: 390, touch: true, won: true, hasSave: true });
  assert.equal(landscape.short, true);
  assert.deepEqual(landscape.buttons.map((b) => b.id), ['play', 'continue', 'ngplus']);
  assert.ok(landscape.buttons.every((b) => b.h === 44 && b.y === landscape.buttons[0].y));
  assert.ok(landscape.buttons[1].x > landscape.buttons[0].x && landscape.buttons[2].x > landscape.buttons[1].x);
  assert.ok(landscape.buttons[2].x + landscape.buttons[2].w <= 844 - 20);
  // Hit-testing: centers hit, gaps/outside miss.
  for (const layout of [portrait, wonSave, landscape]) {
    for (const b of layout.buttons) {
      assert.equal(titleMenuHit(layout, b.x + b.w / 2, b.y + b.h / 2), b.id);
    }
    assert.equal(titleMenuHit(layout, 2, 2), null);
    assert.equal(titleMenuHit(layout, layout.W + 5, layout.H + 5), null);
  }
  assert.equal(titleMenuHit(null, 10, 10), null);
  // Title layer draws the wordmark, tagline, buttons and legend over the backdrop.
  {
    const { ctx, calls } = makeRecordingCtx();
    const world = { season: 'fall', day: 1, clock: 360, seed: 24301 };
    const session = { state: { date: { year: 1 }, progression: { ...createProgressionState() } } };
    const layer = createTitleLayer({
      world, session, state: { screen: 'title' }, uiScale: () => 1, isTouch: () => true, hasSave: () => false,
    });
    layer.draw(ctx, { view: { dpr: 2, cssWidth: 430, cssHeight: 932 } });
    assert.ok(calls.texts.includes('HARVEST HOLLOW'));
    assert.ok(calls.texts.includes('PLAY'));
    assert.ok(calls.texts.includes('CONTINUE'));
    assert.ok(calls.texts.some((t) => /tend the valley by day/.test(t) && /survive it by night/.test(t)));
    assert.ok(calls.texts.some((t) => /TAP TO BEGIN/.test(t)));
    assert.ok(calls.texts.some((t) => /left stick/.test(t)), 'touch legend drawn');
  }
  // A title notice (e.g. Continue with no save) replaces the CTA line in warning colour.
  {
    const { ctx, calls } = makeRecordingCtx();
    const world = { season: 'fall', day: 1, clock: 360, seed: 24301 };
    const session = { state: { date: { year: 1 }, progression: { ...createProgressionState() } } };
    const noticeState = { screen: 'title', titleNotice: 'No save to continue — Space starts a fresh farm.' };
    const layer = createTitleLayer({ world, session, state: noticeState, uiScale: () => 1, isTouch: () => false, hasSave: () => false });
    layer.draw(ctx, { view: { dpr: 2, cssWidth: 1600, cssHeight: 900 } });
    assert.ok(calls.texts.some((t) => /No save to continue/.test(t)), 'title notice drawn in place of CTA');
    assert.equal(calls.texts.includes('CONTINUE'), true);
  }
  // TitleBackdropLayer: draws the live dusk scene on title, animates on the injected clock,
  // freezes under reduced motion, skips every other screen.
  {
    let t = 10;
    const layer = createTitleBackdropLayer({
      state: { screen: 'title' }, clock: () => t, reducedMotion: () => false, beaconLit: () => true,
    });
    assert.equal(layer.id, 'titleBackdrop');
    assert.equal(layer.target, 'ui');
    assert.equal(layer.order, 46);
    const { ctx, calls } = makeRecordingCtx();
    const eng = { view: { dpr: 2, cssWidth: 430, cssHeight: 932 } };
    layer.draw(ctx, eng);
    assert.deepEqual(calls.setTransform, [[2, 0, 0, 2, 0, 0]]);
    assert.ok(calls.gradients > 6, 'sky, moon halo, porch lamp, fog, vignette gradients');
    assert.ok(calls.fillRect.length > 15, 'sky, stars, ground, house, windows, smoke, grass');
    assert.ok(calls.arc.length > 15, 'moon, lamp, smoke, fireflies, beacon glow');
    assert.equal(calls.fillText.length, 0, 'backdrop paints no text (the title layer owns typography)');
    const firstFill = calls.fillRect.map((r) => r.style).join('|');
    t = 12; // advance 2s -> clamped 0.1s per draw; drive several frames to accumulate
    for (let i = 0; i < 12; i++) { t += 0.1; layer.draw(ctx, eng); }
    // The fireflies/smoke/grass produced different fillRects at a later time.
    const laterStyles = calls.fillRect.slice(-40).map((r) => r.style).join('|');
    assert.notEqual(firstFill + laterStyles, firstFill + firstFill);
    // Reduced motion: identical output across advancing clock values.
    const rm = createTitleBackdropLayer({
      state: { screen: 'title' }, clock: () => t, reducedMotion: () => true, beaconLit: () => false,
    });
    const a = makeRecordingCtx();
    rm.draw(a.ctx, eng);
    t += 7;
    const b = makeRecordingCtx();
    rm.draw(b.ctx, eng);
    assert.deepEqual(a.calls.fillRect, b.calls.fillRect, 'reduced motion freezes the backdrop');
    assert.deepEqual(a.calls.arc, b.calls.arc);
    // Off-title draws nothing.
    const other = createTitleBackdropLayer({ state: { screen: 'playing' }, clock: () => t });
    const none = makeRecordingCtx();
    other.draw(none.ctx, eng);
    assert.equal(none.calls.setTransform.length, 0);
    assert.equal(none.calls.fillRect.length, 0);
  }
});

check('M17 ColdOpenLayer: drives tick(dt, holding), paints every stage + outro title, CSS-pixel contract', () => {
  const state = { coldOpenActive: true, coldOpen: createColdOpenState() };
  const ticks = [];
  let holding = false;
  let t = 100;
  const layer = createColdOpenLayer({
    state, tick: (dt, h) => ticks.push([dt, h]), readHolding: () => holding, clock: () => t, reducedMotion: () => true,
  });
  assert.equal(layer.id, 'coldOpen');
  assert.equal(layer.target, 'ui');
  assert.equal(layer.order, 48);
  const { ctx, calls } = makeRecordingCtx({ withEllipse: true });
  const eng = { view: { dpr: 2, cssWidth: 430, cssHeight: 932 } };
  layer.draw(ctx, eng);
  assert.deepEqual(ticks[0], [0, false], 'first draw has zero dt and passes holding');
  assert.deepEqual(calls.setTransform[0], [2, 0, 0, 2, 0, 0]);
  assert.ok(calls.texts.includes('THE ROAD IN'));
  assert.ok(calls.texts.includes(COLD_OPEN_STAGES[0].title));
  assert.ok(calls.texts.includes(COLD_OPEN_STAGES[0].prompt));
  assert.ok(calls.texts.includes('Esc — skip'));
  assert.ok(calls.texts.some((tx) => tx.includes('Fog rolls across the asphalt')));
  // dt is clamped to 0.1 and holding is forwarded.
  holding = true;
  t += 5;
  layer.draw(ctx, eng);
  assert.equal(ticks[ticks.length - 1][0], 0.1);
  assert.equal(ticks[ticks.length - 1][1], true);
  // Stage 2 (watcher): kicker/title/prompt + beam/polygons drawn.
  state.coldOpen = { ...createColdOpenState(), stageIndex: 1, progress: 0.6 };
  const watcher = makeRecordingCtx({ withEllipse: true });
  layer.draw(watcher.ctx, eng);
  assert.ok(watcher.calls.texts.includes('THE TREELINE'));
  assert.ok(watcher.calls.texts.includes('Something is watching'));
  assert.ok(watcher.calls.texts.includes('Raise the lantern'));
  // Stage 3 / outro: lamp scene + dropped title + subtitle + closing line.
  state.coldOpen = {
    ...createColdOpenState(), stageIndex: 2, progress: 1, phase: 'outro', outroMs: COLD_OPEN_OUTRO_SECONDS * 1000,
  };
  const outro = makeRecordingCtx({ withEllipse: true });
  layer.draw(outro.ctx, eng);
  assert.ok(outro.calls.texts.includes(COLD_OPEN_TITLE));
  assert.ok(outro.calls.texts.includes(COLD_OPEN_SUBTITLE));
  assert.ok(outro.calls.texts.includes('Autumn. The first morning.'));
  assert.equal(outro.calls.texts.includes('Esc — skip'), false, 'no hold prompt during the outro');
  // Drawing with the layer inactive does not tick.
  state.coldOpenActive = false;
  const before = ticks.length;
  layer.draw(ctx, eng);
  assert.equal(ticks.length, before);
  // If tick finishes the cold open mid-draw, the layer stops cleanly.
  const finishState = { coldOpenActive: true, coldOpen: createColdOpenState() };
  const finisher = createColdOpenLayer({
    state: finishState, clock: () => t, readHolding: () => true,
    tick: () => { finishState.coldOpenActive = false; finishState.coldOpen = null; },
  });
  const afterFinish = makeRecordingCtx({ withEllipse: true });
  finisher.draw(afterFinish.ctx, eng);
  assert.equal(afterFinish.calls.setTransform.length, 0, 'finished tick skips the paint');
});

// Tiny DOM stub for the two overlays.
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
    this.src = '';
    this.alt = '';
    this.className = '';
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
  find(predicate) {
    if (predicate(this)) return this;
    for (const c of this.children) { const hit = c.find(predicate); if (hit) return hit; }
    return null;
  }
  findAll(predicate, out = []) {
    if (predicate(this)) out.push(this);
    for (const c of this.children) c.findAll(predicate, out);
    return out;
  }
}

check('M17 MorningReportOverlay DOM stub: rows/notes/strip previews, Save Night Strip, Start the Day, keys/backdrop/pause', () => {
  assert.equal(createMorningReportOverlay({ engine: {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  try {
    let keyListener = null;
    const pauses = [];
    const engine = {
      pause(r) { pauses.push(`pause:${r}`); },
      resume(r) { pauses.push(`resume:${r}`); },
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    let savedReports = 0;
    let savedArg = null;
    const overlay = createMorningReportOverlay({
      engine,
      onSaveStrip: (report) => { savedReports += 1; savedArg = report; return true; },
    });
    assert.ok(overlay != null);
    const report = {
      title: 'Morning Report — Day 4', subtitle: 'Night 3 · Fog-Wall Night', grade: 'Held the Line', stamp: 'HELD THE LINE',
      tone: 'good', rows: [
        { key: 'crops', label: 'Crops blighted', value: 1 },
        { key: 'destroyed', label: 'Crops lost', value: 0 },
        { key: 'shipped', label: 'Goods shipped', value: '80g' },
      ],
      notes: ['The Wailer walked at midnight.', '5 crops grew overnight; 2 ready to harvest.'],
      strip: [
        { id: 'dusk', label: 'DUSK', caption: 'The bell locks the doors', preview: 'data:image/jpeg;base64,DUSK' },
        { id: 'threat', label: '22:00', caption: 'The dark comes close', preview: null },
        { id: 'midnight', label: '00:30', caption: 'Something cries', preview: 'data:image/jpeg;base64,MID' },
        { id: 'dawn', label: 'DAWN', caption: 'The sun comes up', preview: null },
      ],
    };
    assert.equal(overlay.open(null), false);
    assert.equal(overlay.open(report), true);
    assert.equal(overlay.isOpen(), true);
    assert.equal(overlay.report(), report);
    assert.deepEqual(pauses, ['pause:report']);
    assert.equal(overlay.root.style.display, 'flex');
    const allText = overlay.root.findAll(() => true).map((el) => el.textContent).join(' | ');
    for (const part of ['Morning Report — Day 4', 'Night 3 · Fog-Wall Night', 'HELD THE LINE', 'Crops blighted', 'Goods shipped', '80g', 'The Wailer walked at midnight.']) {
      assert.ok(allText.includes(part), `report card shows ${part}`);
    }
    const stamp = overlay.root.findAll((el) => el.textContent === 'HELD THE LINE')[0];
    assert.equal(stamp.style.color, '#8fc47a', 'good tone colours the stamp');
    const imgs = overlay.root.findAll((el) => el.tagName === 'IMG');
    assert.equal(imgs.length, 2, 'two previews rendered; missing shots become placeholders');
    assert.equal(imgs[0].src, 'data:image/jpeg;base64,DUSK');
    assert.equal(imgs[1].src, 'data:image/jpeg;base64,MID');
    const buttons = overlay.root.findAll((el) => el.tagName === 'BUTTON');
    const saveBtn = buttons.find((b) => b.textContent === 'Save Night Strip');
    const startBtn = buttons.find((b) => b.textContent === 'Start the Day');
    assert.ok(saveBtn != null && startBtn != null);
    assert.equal(saveBtn.style.minHeight, '44px');
    assert.equal(startBtn.style.minHeight, '44px');
    assert.equal(saveBtn.disabled, false, 'enabled because previews exist');
    saveBtn.fire('click', { stopPropagation() {} });
    assert.equal(savedReports, 1);
    assert.equal(savedArg, report);
    assert.equal(saveBtn.disabled, true);
    assert.equal(saveBtn.textContent, 'Saved ✓');
    // Tapping the card does not close; Start the Day closes + resumes.
    overlay.root.fire('pointerdown', { target: overlay.root.children[0] });
    assert.equal(overlay.isOpen(), true);
    startBtn.fire('click', { stopPropagation() {} });
    assert.equal(overlay.isOpen(), false);
    assert.equal(pauses[pauses.length - 1], 'resume:report');
    // Key close paths; other keys swallowed while open. Tab keeps native focus movement, and
    // Enter/Space on a focused button stay native (no preventDefault, no close).
    overlay.open(report);
    let prevented = 0;
    const keyEv = (code) => ({ code, preventDefault() { prevented += 1; } });
    assert.equal(keyListener(keyEv('Tab')), true);
    assert.equal(prevented, 0, 'Tab is not preventDefaulted so focus can reach the buttons');
    assert.equal(overlay.isOpen(), true);
    globalThis.document.activeElement = startBtn;
    assert.equal(keyListener(keyEv('Enter')), true);
    assert.equal(prevented, 0, 'focused button keeps native Enter activation');
    assert.equal(overlay.isOpen(), true, 'Enter on a focused button does not close the card');
    assert.equal(keyListener(keyEv('Space')), true);
    assert.equal(prevented, 0, 'focused button keeps native Space activation');
    assert.equal(overlay.isOpen(), true);
    globalThis.document.activeElement = null;
    assert.equal(keyListener(keyEv('KeyW')), true);
    assert.equal(prevented, 0, 'swallowed hotkey does not preventDefault');
    assert.equal(overlay.isOpen(), true);
    assert.equal(keyListener(keyEv('Space')), true);
    assert.equal(prevented, 1, 'unfocused Space closes and preventDefaults');
    assert.equal(overlay.isOpen(), false);
    overlay.open(report);
    assert.equal(keyListener({ code: 'Escape', preventDefault() {} }), true);
    assert.equal(overlay.isOpen(), false);
    // Backdrop closes; closed listener returns false.
    overlay.open(report);
    overlay.root.fire('pointerdown', { target: overlay.root });
    assert.equal(overlay.isOpen(), false);
    assert.equal(keyListener({ code: 'Escape' }), false);
    // No previews -> Save disabled; strip hidden when empty.
    const noStrip = { ...report, strip: [] };
    overlay.open(noStrip);
    const save2 = overlay.root.findAll((el) => el.tagName === 'BUTTON').find((b) => /Save Night Strip/.test(b.textContent));
    assert.equal(save2.style.display, 'none', 'Save hidden when no strip');
    overlay.close();
    const noPreviews = { ...report, strip: report.strip.map((p) => ({ ...p, preview: null })) };
    overlay.open(noPreviews);
    const save3 = overlay.root.findAll((el) => el.tagName === 'BUTTON').find((b) => /Save Night Strip/.test(b.textContent));
    assert.equal(save3.disabled, true, 'Save disabled with no previews');
    save3.fire('click', { stopPropagation() {} });
    assert.equal(savedReports, 1, 'disabled Save never fires');
    overlay.destroy();
    assert.equal(body.children.length, 0);
    assert.equal(keyListener, null);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

check('M17 ColdOpenOverlay DOM stub: 44px Skip button fires onSkip, open/close/destroy, null headless', () => {
  assert.equal(createColdOpenOverlay({ onSkip() {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  try {
    let skips = 0;
    const overlay = createColdOpenOverlay({ onSkip: () => { skips += 1; } });
    assert.ok(overlay != null);
    assert.equal(overlay.isOpen(), false);
    assert.equal(overlay.open(), true);
    assert.equal(overlay.isOpen(), true);
    assert.equal(overlay.root.style.display, 'block');
    const btn = overlay.root.find((el) => el.tagName === 'BUTTON');
    assert.ok(btn != null);
    assert.equal(btn.textContent, 'Skip ▸');
    assert.equal(btn.style.minHeight, '44px');
    assert.equal(btn.style.pointerEvents, 'auto');
    btn.fire('click', { stopPropagation() {}, preventDefault() {} });
    assert.equal(skips, 1);
    overlay.close();
    assert.equal(overlay.isOpen(), false);
    btn.fire('click', { stopPropagation() {}, preventDefault() {} });
    assert.equal(skips, 1, 'closed overlay ignores clicks');
    overlay.destroy();
    assert.equal(body.children.length, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

check('M17 IntroOverlay originality fix: the storybook slide names the hollow, never another title (Q-183)', () => {
  assert.equal(INTRO_SLIDES.length, 5);
  const all = INTRO_SLIDES.map((s) => `${s.kicker} ${s.title} ${s.body}`).join(' ');
  assert.equal(/fromville/i.test(all), false, 'no Fromville leak in player-facing intro text');
  assert.equal(/stardew|monogame/i.test(all), false);
  assert.ok(INTRO_SLIDES[0].title === 'The highway into the hollow');
  assert.ok(INTRO_SLIDES.some((s) => /Fallen Tree|tree came down/i.test(`${s.title} ${s.body}`)));
  assert.ok(INTRO_SLIDES.some((s) => /Beacon/i.test(`${s.title} ${s.body}`)));
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
