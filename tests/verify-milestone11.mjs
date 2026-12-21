/**
 * verify-milestone11.mjs — M11 "Beacon Story" checks (Q-188): Beacons as story beats + Field Notes.
 *
 *   - Beacon visions (render/BeaconVisionOverlay.js): three lore cards (Hearth/Grove/Deep) with
 *     inline pixel-art SVG, exported frozen data, DOM-safe null factory headless.
 *   - Field Notes model (js/progression/fieldNotes.js): mystery lines across 0/1/2/3 flames and the
 *     drive-out / endless / long-watch endings, lead precedence (Beacon recipe -> objective), the
 *     three Beacon rows, people met flags/count, recipes + Watchman lessons (deduped), subtitle.
 *   - Dialogue afterglow (selectDialoguePool.js + townsfolkData.js): every townsfolk carries a
 *     non-empty afterBeacon pool; priority lockedDoorKnock > firstMeeting > beaconReactions >
 *     afterBeacon > preCurfewWarning > daytimeChatter.
 *   - Fog thinning (render/NightFogLayer.js): each lit Beacon thins the night fog (fogThin read).
 *   - Alternative ending: chooseEpilogue('takeWatch') -> gameWon + endlessMode + ending:'watch';
 *     buildRunSummary returns The Long Watch title/lines; drive-out/endless stay unchanged.
 *
 * Headless: no DOM, no engine, no session.
 */

import assert from 'node:assert/strict';
import { BEACON_VISIONS, createBeaconVisionOverlay } from '../games/harvest-hollow/render/BeaconVisionOverlay.js';
import { createFieldNotesOverlay } from '../games/harvest-hollow/render/FieldNotesOverlay.js';
import { buildFieldNotes, FIELD_NOTE_BEACONS } from '../js/progression/fieldNotes.js';
import {
  BEACON_LEADS, buildRunSummary, chooseEpilogue, createProgressionState, legacyProgressionState,
} from '../js/progression/hollowProgression.js';
import { TOWNSFOLK, TOWNSFOLK_IDS } from '../js/npcs/townsfolkData.js';
import { POOL_PRIORITY, selectDialoguePool } from '../js/npcs/selectDialoguePool.js';
import { createNightFogLayer } from '../games/harvest-hollow/render/NightFogLayer.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M11 Beacon visions: three lore cards (Hearth / Grove / Deep) with inline pixel-art SVG; DOM-safe null factory headless', () => {
  assert.deepEqual(Object.keys(BEACON_VISIONS), ['homestead', 'woods', 'mine']);
  const titles = [];
  for (const id of ['homestead', 'woods', 'mine']) {
    const vision = BEACON_VISIONS[id];
    assert.equal(vision.id, id);
    assert.ok(vision.kicker.length > 0 && vision.kicker.includes('BEACON'), `${id} kicker names the Beacon`);
    assert.ok(typeof vision.title === 'string' && vision.title.length > 4, `${id} title`);
    assert.ok(typeof vision.body === 'string' && vision.body.length > 80, `${id} body carries real lore`);
    assert.ok(vision.art.includes('<svg') && vision.art.includes('</svg>') && vision.art.includes('viewBox="0 0 480 200"'), `${id} inline SVG pixel art`);
    titles.push(vision.title);
  }
  assert.equal(new Set(titles).size, 3, 'three distinct vision titles');
  assert.ok(/Hearth/i.test(BEACON_VISIONS.homestead.title + BEACON_VISIONS.homestead.body));
  assert.ok(/Grove/i.test(BEACON_VISIONS.woods.title + BEACON_VISIONS.woods.body));
  assert.ok(/Deep/i.test(BEACON_VISIONS.mine.title + BEACON_VISIONS.mine.body));
  assert.ok(/three flames agree/i.test(BEACON_VISIONS.mine.body), 'Beacon #3 ties all three flames together');
  assert.equal(typeof document, 'undefined', 'this suite is headless');
  assert.equal(createBeaconVisionOverlay({ engine: {} }), null, 'vision overlay is DOM-safe null headless');
  assert.equal(createFieldNotesOverlay({ engine: {}, readNotes: () => ({}) }), null, 'field notes overlay is DOM-safe null headless');
});

check('M11 Field Notes model: mystery lines track flames/endings, lead precedence, Beacon rows, people met, recipes and lessons', () => {
  const dark = { homestead: false, woods: false, mine: false };
  const base = createProgressionState();
  // 0 flames: Day-1 beat owns the lead; all Beacons show their recipe leads.
  let notes = buildFieldNotes({
    progression: base, beacons: dark, daysPlayed: 1, npcs: {},
    recipes: ['Torch'],
  });
  assert.equal(notes.mystery.lines.length, 1);
  assert.ok(/Three old Beacons/.test(notes.mystery.lines[0]));
  assert.ok(notes.mystery.lines[0].includes('map'));
  assert.ok(notes.lead.text.includes('Find Vance'), `Day-1 lead stays the opening beat, got "${notes.lead.text}"`);
  assert.equal(notes.beacons.rows.length, 3);
  assert.equal(FIELD_NOTE_BEACONS.length, 3);
  for (const row of notes.beacons.rows) {
    assert.equal(row.lit, false);
    assert.ok(row.detail.includes(BEACON_LEADS[row.id]), `${row.id} unlit detail is the recipe lead`);
  }
  assert.equal(notes.people.rows.length, 4);
  assert.equal(notes.people.metCount, 0);
  assert.ok(notes.people.rows.every((p) => p.met === false));
  assert.deepEqual(notes.recipes.items, ['Torch']);
  assert.equal(notes.subtitle, 'Day 1 · 0 of 3 Beacons lit · 0 of 4 people met');

  // 1 flame + met people + taught lessons: mystery gains the thinning note; nextLead becomes Beacon #2.
  const legacy = legacyProgressionState(); // Day-1 closed -> Beacon leads take over
  notes = buildFieldNotes({
    progression: legacy,
    beacons: { homestead: true, woods: false, mine: false },
    daysPlayed: 2,
    npcs: { vance: { met: true, taught: ['torch', 'ward-post'] }, clara: { met: true } },
    recipes: ['Torch'],
  });
  assert.equal(notes.mystery.lines.length, 2);
  assert.ok(/One flame remembers/.test(notes.mystery.lines[0]));
  assert.ok(/thins the fog/.test(notes.mystery.lines[1]));
  assert.equal(notes.beacons.rows[0].lit, true);
  assert.ok(/Burning/.test(notes.beacons.rows[0].detail));
  assert.equal(notes.lead.text, BEACON_LEADS.woods, 'after Day 1 the next unlit Beacon recipe is the lead');
  assert.equal(notes.people.metCount, 2);
  assert.equal(notes.people.rows.find((p) => p.id === 'vance').met, true);
  assert.equal(notes.people.rows.find((p) => p.id === 'gideon').met, false);
  assert.deepEqual(notes.recipes.items, [
    'Torch',
    'Ward Post (chalk wards)',
  ], 'known Torch recipe absorbs the duplicate Torch lesson; distinct Ward Post lesson kept');
  // A pinned errand outranks the next Lead hint, matching the HUD/Map objective precedence.
  const pinned = buildFieldNotes({
    progression: legacy,
    beacons: { homestead: true, woods: false, mine: false },
    daysPlayed: 2,
    errands: { pinnedId: 'first-light' },
  });
  assert.equal(pinned.lead.text, 'Errand: first-light');
  // Taught ids with no label fall back to the raw id and never duplicate.
  notes = buildFieldNotes({
    progression: legacy, beacons: { homestead: true, woods: true, mine: false }, daysPlayed: 4,
    npcs: { vance: { met: true, taught: ['mystery-lesson', 'ward-post', 'ward-post'] } },
  });
  assert.deepEqual(notes.recipes.items, ['mystery-lesson', 'Ward Post (chalk wards)']);
  assert.ok(/Two flames remember/.test(notes.mystery.lines[0]));

  // 2 flames -> one step to the Mine; 3 flames -> the win line, no thinning note.
  notes = buildFieldNotes({ progression: legacy, beacons: { homestead: true, woods: true, mine: true }, daysPlayed: 6 });
  assert.equal(notes.mystery.lines.length, 1);
  assert.ok(/All three Beacons burn/.test(notes.mystery.lines[0]));
  assert.ok(/Vance is waiting at the exit/.test(notes.mystery.lines[0]));
  assert.equal(notes.lead.text, 'Meet Vance at the Highway Exit.');
  assert.equal(notes.beacons.rows.every((r) => r.lit), true);
  assert.equal(notes.recipes.items.length, 0);
  assert.equal(buildFieldNotes({ progression: legacy, beacons: { homestead: true, woods: false, mine: false }, daysPlayed: 2 }).lead.text, BEACON_LEADS.woods);

  // Endings in the Mystery section.
  const wonWatch = { ...legacy, gameWon: true, endlessMode: true, ending: 'watch' };
  assert.ok(/watch is yours/.test(buildFieldNotes({ progression: wonWatch, beacons: { homestead: true, woods: true, mine: true }, daysPlayed: 9 }).mystery.lines[0]));
  const wonStay = { ...legacy, gameWon: true, endlessMode: true };
  assert.ok(/chose to stay/.test(buildFieldNotes({ progression: wonStay, beacons: { homestead: true, woods: true, mine: true }, daysPlayed: 9 }).mystery.lines[0]));
  const wonDrive = { ...legacy, gameWon: true };
  assert.ok(/drove out at dawn/.test(buildFieldNotes({ progression: wonDrive, beacons: { homestead: true, woods: true, mine: true }, daysPlayed: 9 }).mystery.lines[0]));
  // Null/default call is safe.
  const empty = buildFieldNotes();
  assert.equal(empty.beacons.rows.every((r) => r.lit === false), true);
  assert.ok(empty.subtitle.startsWith('Day 1 · 0 of 3'));
});

check('M11 dialogue afterglow: every townsfolk has an afterBeacon pool; afterBeacon sits below near-beacon and first-meeting, above the M12 state pools and pre-curfew/daytime', () => {
  assert.deepEqual([...POOL_PRIORITY], [
    'lockedDoorKnock', 'remembers', 'firstMeeting', 'beaconReactions', 'afterBeacon',
    'preCurfewWarning', 'wailerNight', 'weather', 'harvest', 'beaconLit', 'daytimeChatter',
  ]);
  for (const id of TOWNSFOLK_IDS) {
    const pool = TOWNSFOLK[id].dialogue.afterBeacon;
    assert.ok(Array.isArray(pool) && pool.length >= 2, `${id} has a >= 2 line afterBeacon pool`);
  }
  const gideon = TOWNSFOLK.gideon;
  assert.equal(selectDialoguePool(gideon, { minute: 1000, met: true, afterBeacon: true }).pool, 'afterBeacon');
  assert.equal(selectDialoguePool(gideon, { minute: 1000, met: true, afterBeacon: true, rotation: 1 }).line, gideon.dialogue.afterBeacon[1]);
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, afterBeacon: true, nearBeacon: true }).pool, 'beaconReactions');
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: false, afterBeacon: true }).pool, 'firstMeeting');
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, afterBeacon: true, lockedDoor: true }).pool, 'lockedDoorKnock');
  assert.equal(selectDialoguePool(gideon, { minute: 400, met: true, afterBeacon: false }).pool, 'daytimeChatter');
});

check('M11 fog thinning: relit Beacons thin the night fog (0/1/3 flames) while ordinary nights and fogBoost stay intact', () => {
  const makeCtx = () => {
    const ops = [];
    const ctx = {
      globalCompositeOperation: 'source-over', globalAlpha: 1, fillStyle: '',
      save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, arc() {}, fill() {}, fillRect() {},
      createLinearGradient() { const g = { stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; return g; },
      createRadialGradient() { const g = { stops: [], addColorStop(o, c) { g.stops.push([o, c]); } }; return g; },
    };
    const track = (fn) => (...args) => { const g = fn(...args); ops.push(g); return g; };
    ctx.createLinearGradient = track(ctx.createLinearGradient);
    ctx.createRadialGradient = track(ctx.createRadialGradient);
    return { ctx, ops };
  };
  const pxW = 120 * 64, pxH = 96 * 64;
  const camera = { worldToLogical: (x, y) => ({ x: (x - pxW / 2) * 0.25 + 213, y: (y - pxH / 2) * 0.25 + 98 }) };
  const loc = { isOutdoors: true, width: 120, height: 96, pixelWidth: pxW, pixelHeight: pxH };
  const eng = { view: { logicalWidth: 426, logicalHeight: 197 } };
  const maxAlpha = (ops) => {
    let max = 0;
    for (const g of ops) for (const [, color] of g.stops) {
      const m = /,([0-9.]+)\)$/.exec(color);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max;
  };
  const draw = ({ fogThin = undefined, fogBoost = undefined } = {}) => {
    const { ctx, ops } = makeCtx();
    const layer = createNightFogLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc },
      world: { clock: 1320 }, state: { drift: 0 }, camera, isDarkLocation: () => false,
      ...(fogThin !== undefined ? { fogThin } : {}),
      ...(fogBoost !== undefined ? { fogBoost } : {}),
    });
    layer.draw(ctx, eng);
    return maxAlpha(ops);
  };
  const zero = draw();
  const one = draw({ fogThin: () => 1 / 3 });
  const three = draw({ fogThin: () => 1 });
  assert.ok(zero > 0.1);
  assert.ok(one < zero, `one Beacon thins the fog (${one} < ${zero})`);
  assert.ok(three < one, `three Beacons thin it further (${three} < ${one})`);
  assert.ok(Math.abs(three / zero - 0.70) < 0.02, `3/3 flames -> 70% fog strength (${three}/${zero})`);
  assert.equal(draw({ fogThin: () => 0 }), zero, 'zero flames matches the pre-M11 fog exactly');
  assert.equal(draw({ fogThin: () => 2 }), three, 'fogThin clamps above 1');
  assert.equal(draw({ fogThin: () => Number.NaN }), zero, 'non-finite fogThin is ignored');
  // Fog Night boost still applies on top of thinning: 1.55 * 0.70 composition.
  const boosted = draw({ fogBoost: () => true });
  assert.ok(boosted > zero, 'fogBoost still thickens the fog');
  const combo = draw({ fogBoost: () => true, fogThin: () => 1 });
  assert.ok(Math.abs(combo / zero - 1.55 * 0.70) < 0.01, `fogBoost + 3 flames compose (${combo}/${zero})`);
});

check('M11 alternative ending: chooseEpilogue takeWatch -> Long Watch summary; driveOut/stay/invalid unchanged', () => {
  const watch = createProgressionState();
  assert.equal(chooseEpilogue(watch, 'takeWatch'), true);
  assert.equal(watch.gameWon, true);
  assert.equal(watch.endlessMode, true);
  assert.equal(watch.ending, 'watch');
  const summary = buildRunSummary(watch, {
    daysPlayed: 7,
    money: 512,
    beacons: { homestead: true, woods: true, mine: true },
  });
  assert.equal(summary.title, 'Harvest Hollow — The Long Watch');
  assert.deepEqual(summary.lines, [
    'Days in the hollow: 7',
    'Gold earned: 512',
    'Beacons relit: 3 of 3',
    'The road is open. Vance drove out at dawn; you kept the watch.',
  ]);
  // Drive Out and Endless keep their existing titles/lines.
  const drove = createProgressionState();
  chooseEpilogue(drove, 'driveOut');
  assert.equal(buildRunSummary(drove, { daysPlayed: 3, money: 10 }).title, 'Harvest Hollow — The Drive Out');
  const stayed = createProgressionState();
  chooseEpilogue(stayed, 'stay');
  assert.equal(stayed.ending, undefined);
  assert.equal(buildRunSummary(stayed, { daysPlayed: 3, money: 10 }).title, 'Harvest Hollow — Endless');
  // Invalid still a no-op.
  const bad = createProgressionState();
  assert.equal(chooseEpilogue(bad, 'watch'), false);
  assert.equal(bad.gameWon, false);
  // The Long Watch is runtime-only: a fresh progression bag has no ending marker.
  assert.equal(createProgressionState().ending, undefined);
  // M11 review fix: Drive Out clears a stale runtime ending marker (no Long Watch leak).
  const leaked = { ...createProgressionState(), ending: 'watch' };
  chooseEpilogue(leaked, 'driveOut');
  assert.equal(leaked.ending, undefined, 'driveOut clears ending');
  assert.equal(buildRunSummary(leaked, { daysPlayed: 2, money: 0 }).title, 'Harvest Hollow — The Drive Out');
});

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
