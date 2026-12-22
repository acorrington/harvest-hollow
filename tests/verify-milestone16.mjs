/**
 * verify-milestone16.mjs — M16 "The Valley Remembers" checks (Q-194).
 *
 *   - Pure echo rules (js/progression/valleyRemembers.js): cycle sanitizing, next cycle, Wailer
 *     quota, pre-lit Beacon preset, fog wave bonus/density, echo fog-night cadence, descriptor and
 *     toast line.
 *   - Fog-night cadence & Signature Nights with `cycle`: echo cycles tighten Fog Nights to odd
 *     nights 3, 5, 7, ... (Storm Nights 4, 10, 16 stay even); signatureNightAt precedence; cycle 0
 *     reproduces the M10/M13 schedule exactly.
 *   - Marge's `remembers` dialogue pool + selector priority (lockedDoorKnock > remembers >
 *     firstMeeting, only while un-met, only when the pool exists).
 *   - Serializer v8 stays 8: `progression.cycle` is an optional additive key written only when
 *     positive; round-trip / corrupt values / legacy payloads.
 *   - buildRunSummary echo line (only on echo cycles).
 *   - NightFogLayer `fogEcho` density multiplier (only on fog walls, clamped 1..2).
 *   - PauseOverlay optional New Game+ row (visibility + label + click) and EpilogueOverlay credits
 *     "Begin Again: Echo Cycle N" button + N key.
 *   - Title layer: win legend names New Game+; echo cycles name themselves + the echoes.
 *
 * Headless: no real DOM/engine/session; tiny fake DOM + recording canvas contexts only.
 */
import assert from 'node:assert/strict';
import {
  ECHO_RULES, normalizeEchoCycle, echoCycle, nextEchoCycle, echoWailerCount, echoBeaconPreset,
  echoFogWaveBonus, echoFogDensityScale, echoFogNightDue, echoesFor, echoStartToast,
} from '../js/progression/valleyRemembers.js';
import { fogNightAt } from '../js/monsters/nightSpawnPlan.js';
import { fogWallNightAt, signatureNightAt } from '../js/monsters/signatureNights.js';
import { TOWNSFOLK, TOWNSFOLK_IDS } from '../js/npcs/townsfolkData.js';
import { POOL_PRIORITY, selectDialoguePool } from '../js/npcs/selectDialoguePool.js';
import {
  createProgressionState, legacyProgressionState, buildRunSummary,
} from '../js/progression/hollowProgression.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { SAVE_GAME_VERSION } from '../games/harvest-hollow/ruleset/serializer.js';
import { createNightFogLayer } from '../games/harvest-hollow/render/NightFogLayer.js';
import { createTitleLayer } from '../games/harvest-hollow/render/OverlayLayers.js';
import { createPauseOverlay } from '../games/harvest-hollow/touch/PauseOverlay.js';
import { createEpilogueOverlay } from '../games/harvest-hollow/render/EpilogueOverlay.js';
import { createDialogueOverlay } from '../games/harvest-hollow/render/DialogueOverlay.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M16 pure echo rules: cycle sanitizing, derived echoes, fog cadence and toast lines', () => {
  assert.equal(ECHO_RULES.maxCycle, 99);
  // normalizeEchoCycle: only positive integers survive; corrupt values degrade to 0.
  assert.equal(normalizeEchoCycle(0), 0);
  assert.equal(normalizeEchoCycle(1), 1);
  assert.equal(normalizeEchoCycle(3), 3);
  assert.equal(normalizeEchoCycle(99), 99);
  assert.equal(normalizeEchoCycle(1000), 99);
  assert.equal(normalizeEchoCycle(-2), 0);
  assert.equal(normalizeEchoCycle(1.5), 0);
  assert.equal(normalizeEchoCycle('2'), 0);
  assert.equal(normalizeEchoCycle(null), 0);
  assert.equal(normalizeEchoCycle(NaN), 0);
  // echoCycle reads the progression bag; nextEchoCycle increments and caps.
  assert.equal(echoCycle(null), 0);
  assert.equal(echoCycle({}), 0);
  assert.equal(echoCycle({ cycle: 2 }), 2);
  assert.equal(echoCycle({ cycle: 'x' }), 0);
  assert.equal(nextEchoCycle(createProgressionState()), 1);
  assert.equal(nextEchoCycle({ cycle: 1 }), 2);
  assert.equal(nextEchoCycle({ cycle: 4 }), 5);
  assert.equal(nextEchoCycle({ cycle: 99 }), 99);
  // Wailer quota: 1 base + up to two echo Wailers.
  assert.equal(echoWailerCount(0), 1);
  assert.equal(echoWailerCount(1), 2);
  assert.equal(echoWailerCount(2), 3);
  assert.equal(echoWailerCount(5), 3);
  assert.equal(echoWailerCount(-1), 1);
  // Beacon preset: Beacon #1 (Homestead) only on echo cycles; never Beacon #3.
  assert.equal(echoBeaconPreset(0), null);
  assert.equal(echoBeaconPreset(1), 'homestead');
  assert.equal(echoBeaconPreset(4), 'homestead');
  // Fog wave bonus & density scale.
  assert.equal(echoFogWaveBonus(0), 0);
  assert.equal(echoFogWaveBonus(1), 1);
  assert.equal(echoFogWaveBonus(2), 2);
  assert.equal(echoFogWaveBonus(6), 2);
  assert.equal(echoFogDensityScale(0), 1);
  assert.ok(Math.abs(echoFogDensityScale(1) - 1.15) < 1e-9);
  assert.ok(Math.abs(echoFogDensityScale(2) - 1.30) < 1e-9);
  assert.ok(Math.abs(echoFogDensityScale(9) - 1.30) < 1e-9);
  // Echo fog nights: odd nights from 3; never on cycle 0 / non-integers.
  assert.equal(echoFogNightDue(3, 0), false);
  assert.equal(echoFogNightDue(3, 1), true);
  assert.equal(echoFogNightDue(4, 1), false);
  assert.equal(echoFogNightDue(5, 1), true);
  assert.equal(echoFogNightDue(6, 1), false);
  assert.equal(echoFogNightDue(2, 1), false);
  assert.equal(echoFogNightDue(3, 2), true);
  assert.equal(echoFogNightDue(3.5, 1), false);
  assert.equal(echoFogNightDue(3, 'bad'), false);
  // echoFogNightDue mirrors the odd cadence: night 3, 5, 7 ... (not 2, not 4, not 6) — and 6 is
  // the second night of the pair.
  assert.equal(echoFogNightDue(3, 1), true);
  assert.equal(echoFogNightDue(5, 1), true);
  assert.equal(echoFogNightDue(7, 1), true);
  assert.equal(echoFogNightDue(6, 1), false);
  assert.equal(echoFogNightDue(8, 1), false);
  // echoesFor: derived descriptor (plain cycle number or a progression bag).
  assert.deepEqual(echoesFor(0), {
    cycle: 0, active: false, label: 'First Run', beaconPreset: null, wailersPerNight: 1,
    extraWailers: 0, fogWaveBonus: 0, fogDensityScale: 1, remembersNpc: null,
  });
  assert.deepEqual(echoesFor({ cycle: 1 }), {
    cycle: 1, active: true, label: 'Echo Cycle 1', beaconPreset: 'homestead', wailersPerNight: 2,
    extraWailers: 1, fogWaveBonus: 1, fogDensityScale: echoFogDensityScale(1), remembersNpc: 'marge',
  });
  const e2 = echoesFor(2);
  assert.equal(e2.label, 'Echo Cycle 2');
  assert.equal(e2.wailersPerNight, 3);
  assert.equal(e2.extraWailers, 2);
  assert.equal(e2.fogWaveBonus, 2);
  assert.equal(e2.remembersNpc, 'marge');
  assert.equal(echoesFor({ cycle: 1 }).cycle, 1);
  // Toast lines.
  assert.equal(echoStartToast(0), 'Fresh farm, same seed.');
  const t1 = echoStartToast(1);
  assert.match(t1, /Echo Cycle 1/);
  assert.match(t1, /Beacon #1 already burns/);
  assert.match(t1, /Marge remembers your name/);
  assert.match(t1, /2 Wailers/);
  assert.match(echoStartToast(2), /3 Wailers/);
});

check('M16 fog nights & signature nights: echo cycles add odd nights 3, 5, 7 ... while cycle 0 is unchanged', () => {
  const dark = { homestead: false, woods: false, mine: false };
  // Cycle 0: the M10/M13 schedule is byte-identical.
  assert.deepEqual(fogNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: dark }), { active: true, reason: 'fog-night' });
  assert.equal(fogNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark }).active, false);
  assert.equal(fogNightAt({ daysPlayed: 6, day1IntroDone: true, beacons: dark }).active, true);
  assert.equal(fogNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: dark, cycle: 0 }).active, true);
  assert.equal(fogNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark, cycle: 0 }).active, false);
  // Echo cycle 1: odd nights from Night 3 (3, 5, 7, 9, 11 ...); Storm Nights stay even (4, 10 ...).
  const echoBase = { day1IntroDone: true, beacons: dark, cycle: 1 };
  for (const day of [3, 5, 7, 9, 11, 13]) {
    assert.deepEqual(fogNightAt({ ...echoBase, daysPlayed: day }), { active: true, reason: 'fog-night' }, `echo Night ${day} is fog`);
  }
  for (const day of [1, 2, 4, 6, 8, 10, 12]) {
    assert.deepEqual(fogNightAt({ ...echoBase, daysPlayed: day }), { active: false, reason: 'clear-night' }, `echo Night ${day} is clear`);
  }
  assert.equal(fogNightAt({ ...echoBase, cycle: 2, daysPlayed: 5 }).active, true);
  assert.equal(fogNightAt({ ...echoBase, cycle: 2, daysPlayed: 6 }).active, false);
  // Gates still win: onboarding, Beacon #3, fractional/small days.
  assert.equal(fogNightAt({ daysPlayed: 5, day1IntroDone: false, beacons: dark, cycle: 1 }).active, false);
  assert.equal(fogNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: { ...dark, mine: true }, cycle: 1 }).active, false);
  assert.equal(fogNightAt({ daysPlayed: 3.5, day1IntroDone: true, beacons: dark, cycle: 1 }).active, false);
  assert.equal(fogNightAt({ daysPlayed: 1, day1IntroDone: true, beacons: dark, cycle: 1 }).active, false);
  // fogWallNightAt follows every echo fog night.
  assert.deepEqual(fogWallNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark, cycle: 1 }), { active: true, reason: 'fog-wall-night' });
  assert.deepEqual(fogWallNightAt({ daysPlayed: 6, day1IntroDone: true, beacons: dark, cycle: 1 }), { active: false, reason: 'clear-night' });
  assert.equal(fogWallNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark }).active, false);
  // signatureNightAt precedence: First Cry (2) > Storm (4, 10, 16) > Fog-Wall (odd echo nights) > quiet.
  assert.equal(signatureNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark }).id, 'quiet');
  assert.equal(signatureNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'fogWall');
  assert.equal(signatureNightAt({ daysPlayed: 6, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'quiet');
  assert.equal(signatureNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'storm');
  assert.equal(signatureNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: dark, cycle: 1 }).fogWall, false);
  assert.equal(signatureNightAt({ daysPlayed: 10, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'storm');
  assert.equal(signatureNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'fogWall');
  assert.equal(signatureNightAt({ daysPlayed: 2, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'firstCry');
  assert.equal(signatureNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: { ...dark, mine: true }, cycle: 1 }).id, 'lifted');
  // The echo fog nights never land on Storm Nights (4, 10, 16, 22 ...).
  for (const day of [4, 10, 16, 22, 28, 34]) {
    assert.equal(fogWallNightAt({ daysPlayed: day, day1IntroDone: true, beacons: dark, cycle: 1 }).active, false, `storm Night ${day} is not a fog night`);
    assert.equal(signatureNightAt({ daysPlayed: day, day1IntroDone: true, beacons: dark, cycle: 1 }).id, 'storm');
  }
});

check('M16 Marge remembers: echo-cycle remembers pool, priority below lockedDoorKnock and above firstMeeting', () => {
  assert.equal(POOL_PRIORITY[0], 'lockedDoorKnock');
  assert.equal(POOL_PRIORITY[1], 'remembers');
  assert.equal(POOL_PRIORITY[2], 'firstMeeting');
  const marge = TOWNSFOLK.marge;
  assert.ok(Array.isArray(marge.dialogue.remembers) && marge.dialogue.remembers.length === 2, 'Marge has a 2-line remembers pool');
  assert.equal(Object.isFrozen(marge.dialogue.remembers), true);
  for (const line of marge.dialogue.remembers) {
    assert.match(line, /remember/i);
    assert.match(line, /name/i);
  }
  // Only Marge carries the pool (one townsperson remembers the farmer).
  for (const id of TOWNSFOLK_IDS) {
    if (id === 'marge') continue;
    assert.equal(TOWNSFOLK[id].dialogue.remembers, undefined, `${id} has no remembers pool`);
  }
  // First echo conversation: remembers wins over firstMeeting and the beacon reaction.
  let answer = selectDialoguePool(marge, { minute: 400, met: false, remembers: true });
  assert.equal(answer.pool, 'remembers');
  assert.equal(answer.line, marge.dialogue.remembers[0]);
  assert.equal(answer.index, 0);
  assert.equal(selectDialoguePool(marge, { minute: 400, met: false, remembers: true, rotation: 1 }).line, marge.dialogue.remembers[1]);
  assert.equal(selectDialoguePool(marge, { minute: 400, met: false, remembers: true, rotation: 2 }).index, 0, 'negative-safe/wrapping rotation');
  assert.equal(selectDialoguePool(marge, { minute: 400, met: false, remembers: true, nearBeacon: true }).pool, 'remembers');
  // A locked-door knock still beats the memory.
  answer = selectDialoguePool(marge, { minute: 400, lockedDoor: true, met: false, remembers: true });
  assert.equal(answer.pool, 'lockedDoorKnock');
  // Once met, the memory is spent and the ordinary pools take over (not remembers again).
  assert.notEqual(selectDialoguePool(marge, { minute: 400, met: true, remembers: true, rotation: 0 }).pool, 'remembers');
  assert.equal(selectDialoguePool(marge, { minute: 400, met: true, remembers: true }).pool, 'daytimeChatter');
  assert.equal(selectDialoguePool(marge, { minute: 1000, met: true, remembers: true }).pool, 'preCurfewWarning');
  // Ordinary run (remembers false/omitted): firstMeeting as before.
  assert.equal(selectDialoguePool(marge, { minute: 400, met: false }).pool, 'firstMeeting');
  assert.equal(selectDialoguePool(marge, { minute: 400, met: false, remembers: false }).pool, 'firstMeeting');
  // Another townsperson has no remembers pool, so remembers:true falls through to firstMeeting.
  assert.equal(selectDialoguePool(TOWNSFOLK.gideon, { minute: 400, met: false, remembers: true }).pool, 'firstMeeting');
  // Purity: the context is not mutated.
  const ctx = { minute: 400, met: false, remembers: true };
  const before = JSON.stringify(ctx);
  selectDialoguePool(marge, ctx);
  assert.equal(JSON.stringify(ctx), before);
});

check('M16 serializer: v8 unchanged; progression.cycle is an optional additive key only when positive', () => {
  assert.equal(SAVE_GAME_VERSION, 8);
  const makeSession = () => new GameSession({ ruleset: stardewDemoRuleset });
  // A fresh run serializes the exact pinned progression bag with no cycle key anywhere.
  const fresh = makeSession();
  const freshSnap = fresh.exportSnapshot();
  assert.equal(freshSnap.version, 8);
  assert.deepEqual(freshSnap.state.progression, createProgressionState());
  assert.equal('cycle' in freshSnap.state.progression, false);
  assert.equal(JSON.stringify(freshSnap).includes('"cycle"'), false, 'no cycle key on an ordinary payload');
  // An echo cycle round-trips (won + endless + cycle 2).
  const a = makeSession();
  a.state.progression = {
    ...createProgressionState(), day1IntroDone: true, beatIndex: 4, starterChestClaimed: true,
    gameWon: true, endlessMode: true, cycle: 2,
  };
  const snap = a.exportSnapshot();
  assert.equal(snap.state.progression.cycle, 2);
  const b = makeSession();
  b.importSnapshot(snap);
  assert.equal(b.state.progression.cycle, 2);
  assert.equal(b.state.progression.gameWon, true);
  assert.equal(b.state.progression.endlessMode, true);
  // A cycle still serializes alongside a live (un-won) run — the two are independent.
  const c = makeSession();
  c.state.progression = { ...createProgressionState(), cycle: 1 };
  const cSnap = c.exportSnapshot();
  assert.equal(cSnap.state.progression.cycle, 1);
  assert.equal(cSnap.state.progression.gameWon, false);
  // Corrupt cycles are dropped on serialize and on load (absent, not a bogus key).
  for (const bad of [0, -3, 1.5, '3', null, NaN]) {
    const s = makeSession();
    s.state.progression = { ...createProgressionState(), cycle: bad };
    const sSnap = s.exportSnapshot();
    assert.equal('cycle' in sSnap.state.progression, false, `corrupt cycle ${String(bad)} is not serialized`);
  }
  const d = makeSession();
  const dSnap = d.exportSnapshot();
  dSnap.state.progression = { ...createProgressionState(), day1IntroDone: true, cycle: -4 };
  d.importSnapshot(dSnap);
  assert.equal('cycle' in d.state.progression, false);
  assert.equal(echoCycle(d.state.progression), 0);
  dSnap.state.progression = { ...createProgressionState(), day1IntroDone: true, cycle: 2.5 };
  d.importSnapshot(dSnap);
  assert.equal('cycle' in d.state.progression, false);
  // The cap applies on load too (a hand-edited 10000 lands at 99).
  const e = makeSession();
  const eSnap = e.exportSnapshot();
  eSnap.state.progression = { ...createProgressionState(), day1IntroDone: true, cycle: 10000 };
  e.importSnapshot(eSnap);
  assert.equal(e.state.progression.cycle, 99);
  // A legacy payload without progression still migrates to the exact closed bag (no cycle key).
  const f = makeSession();
  const fSnap = f.exportSnapshot();
  fSnap.version = 3;
  delete fSnap.state.progression;
  delete fSnap.state.beacons;
  f.importSnapshot(fSnap);
  assert.deepEqual(f.state.progression, legacyProgressionState());
  assert.equal('cycle' in f.state.progression, false);
  // A v8 payload without a cycle stays a first run (backward-compatible).
  const g = makeSession();
  const gSnap = g.exportSnapshot();
  gSnap.state.progression = { ...createProgressionState(), day1IntroDone: true, gameWon: true };
  g.importSnapshot(gSnap);
  assert.equal(echoCycle(g.state.progression), 0);
  assert.equal(g.state.progression.endlessMode, true, 'normal load invariant still applies');
});

check('M16 run summary: echo cycles name themselves; ordinary runs stay the pre-M16 four lines', () => {
  const drove = createProgressionState();
  drove.gameWon = true;
  const plain = buildRunSummary(drove, { daysPlayed: 3, money: 10, beacons: { homestead: true, woods: false, mine: false } });
  assert.deepEqual(plain.lines, [
    'Days in the hollow: 3',
    'Gold earned: 10',
    'Beacons relit: 1 of 3',
    'The road is open. Vance drove you out at dawn.',
  ]);
  const echo = { ...createProgressionState(), cycle: 2, gameWon: true, endlessMode: true };
  const summary = buildRunSummary(echo, { daysPlayed: 7, money: 512, beacons: { homestead: true, woods: true, mine: true } });
  assert.equal(summary.title, 'Harvest Hollow — Endless');
  assert.equal(summary.lines.length, 5);
  assert.equal(summary.lines[0], 'Days in the hollow: 7');
  assert.equal(summary.lines[3], 'The road is open. You stayed anyway.');
  assert.equal(summary.lines[4], 'Echoes carried: Echo Cycle 2');
  const lazy = { ...createProgressionState(), cycle: 1, gameWon: true };
  lazy.ending = 'watch';
  lazy.endlessMode = true;
  const watch = buildRunSummary(lazy, { daysPlayed: 4, money: 5, beacons: null });
  assert.equal(watch.title, 'Harvest Hollow — The Long Watch');
  assert.equal(watch.lines[4], 'Echoes carried: Echo Cycle 1');
});

check('M16 NightFogLayer: fogEcho thickens only fog-wall nights, clamped 1..2, default unchanged', () => {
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
  const drawFog = ({ fogBoost = () => false, fogWall = () => false, fogEcho = undefined } = {}) => {
    const { ctx, ops } = makeCtx();
    const layer = createNightFogLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc },
      world: { clock: 1320 }, state: { drift: 0 }, camera, isDarkLocation: () => false,
      fogBoost, fogWall, ...(fogEcho !== undefined ? { fogEcho } : {}),
    });
    layer.draw(ctx, eng);
    return maxAlpha(ops);
  };
  const walled = drawFog({ fogBoost: () => true, fogWall: () => true });
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 1 }), walled, 'fogEcho 1 equals default');
  const echo15 = drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 1.15 });
  assert.ok(echo15 > walled, `echo density thickens (${echo15} vs ${walled})`);
  assert.ok(Math.abs(echo15 / walled - 1.15) < 0.08, 'about +15% (alpha clamp may trim)');
  const echo30 = drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 1.30 });
  assert.ok(echo30 >= echo15, 'cycle 2 density is at least cycle 1');
  // Clamped: a corrupt multiplier cannot blow the alpha past 1 or below the base value.
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 99 }), drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 2 }));
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => 0.25 }), walled);
  // fogEcho only applies on a fog wall — not on an ordinary night (wall false).
  const noWall = drawFog({ fogBoost: () => true, fogWall: () => false });
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => false, fogEcho: () => 1.30 }), noWall);
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => true, fogEcho: () => NaN }), walled);
});

// Tiny DOM stub shared by the pause/epilogue checks.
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
  click() { this.clicked += 1; this.fire('click'); }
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

check('M16 PauseOverlay: optional New Game+ row is hidden until won, relabels per cycle and runs the callback', () => {
  assert.equal(createPauseOverlay({ engine: {} }), null, 'null without DOM');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  try {
    const engine = { pause() {}, resume() {}, input: { addKeyListener() { return () => {}; } } };
    let won = false;
    let ngCalls = 0;
    const overlay = createPauseOverlay({
      engine, onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {},
      onNewGamePlus: () => { ngCalls += 1; },
      canNewGamePlus: () => won,
      newGamePlusLabel: () => 'New Game+ · Echo Cycle 2',
    });
    const row = overlay.root.find((el) => el.tagName === 'BUTTON' && el.textContent === 'New Game+');
    assert.ok(row != null, 'NG+ row created');
    assert.equal(row.style.minHeight, '44px', 'NG+ row is a 44px touch target');
    // Opening refreshes visibility/label: hidden on an unwon run, shown + labelled once won.
    overlay.open();
    assert.equal(row.style.display, 'none', 'hidden on an unwon run');
    overlay.close();
    won = true;
    overlay.open();
    assert.equal(row.style.display, '', 'shown once won');
    assert.equal(row.textContent, 'New Game+ · Echo Cycle 2');
    row.click();
    assert.equal(ngCalls, 1, 'click runs onNewGamePlus');
    overlay.close();
    overlay.destroy();
    assert.equal(body.children.length, 0, 'destroy removes the pause root');
    // Omitting onNewGamePlus creates no row at all.
    const plain = createPauseOverlay({ engine, onSaveLoad() {}, onCraftTorch() {}, onMuteToggle() {}, onTitle() {} });
    const labels = plain.root.findAll((el) => el.tagName === 'BUTTON').map((b) => b.textContent);
    assert.equal(labels.some((l) => /New Game\+/.test(l)), false, 'no NG+ row when the callback is omitted');
    plain.destroy();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

check('M16 EpilogueOverlay credits: Begin Again button + N key fire onNewGamePlus; omitted leaves credits unchanged', () => {
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  try {
    let keyListener = null;
    let paused = null;
    const engine = {
      pause(r) { paused = r; },
      resume(r) { if (paused === r) paused = null; },
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    const makeDeps = (extra = {}, cycle = 0) => {
      const session = {
        state: {
          progression: { ...createProgressionState(), gameWon: true, endlessMode: true, day1IntroDone: true, beatIndex: 4, cycle },
          daysPlayed: 7,
          farmer: { money: 512 },
          beacons: { homestead: true, woods: true, mine: true },
        },
      };
      return {
        engine, session, state: {},
        onDriveOut() {}, onStay() {}, onTakeWatch() {}, onReturnToTitle() {},
        ...extra,
      };
    };
    let plusCalls = 0;
    const overlay = createEpilogueOverlay(makeDeps({ onNewGamePlus: () => { plusCalls += 1; } }));
    assert.ok(overlay != null);
    assert.equal(overlay.open(), true);
    assert.equal(paused, 'epilogue');
    keyListener({ code: 'KeyD', preventDefault() {} }); // epilogue -> credits
    const texts = (root) => root.findAll(() => true).map((el) => el.textContent);
    assert.ok(texts(overlay.root).some((t) => /Echoes carried: Echo Cycle/.test(t) === false && /Thank you for playing/.test(t)));
    assert.ok(texts(overlay.root).some((t) => /The valley remembers\. Begin again/.test(t)), 'credits invite the next cycle');
    assert.ok(texts(overlay.root).some((t) => /\[N\] New Game\+ \(Echo Cycle 1\)/.test(t)), 'prompt names the N key + next cycle');
    const beginBtn = overlay.root.find((el) => el.tagName === 'BUTTON' && /Begin Again: Echo Cycle 1 \[N\]/.test(el.textContent));
    assert.ok(beginBtn != null && beginBtn.style.minHeight === '44px', 'Begin Again button is a 44px touch target');
    // Button click fires the callback and closes the card (releasing the epilogue pause).
    beginBtn.fire('click', { stopPropagation() {} });
    assert.equal(plusCalls, 1);
    assert.equal(overlay.isOpen(), false);
    assert.equal(paused, null);
    // Reopen -> credits -> key N also fires it and closes.
    overlay.open();
    keyListener({ code: 'KeyD', preventDefault() {} });
    keyListener({ code: 'KeyN', preventDefault() {} });
    assert.equal(plusCalls, 2);
    assert.equal(overlay.isOpen(), false);
    overlay.destroy();
    // Omitted callback: no Begin Again button, no N prompt, N is inert.
    const plain = createEpilogueOverlay(makeDeps());
    plain.open();
    keyListener({ code: 'KeyD', preventDefault() {} });
    assert.equal(plain.root.find((el) => el.tagName === 'BUTTON' && /Begin Again/.test(el.textContent)), null);
    assert.equal(texts(plain.root).some((t) => /\[N\] New Game\+/.test(t)), false);
    keyListener({ code: 'KeyN', preventDefault() {} });
    assert.equal(plain.isOpen(), true, 'N does nothing without onNewGamePlus');
    plain.destroy();
    // At maxCycle the credits card caps like the pause row and beginNewGamePlus (no "Cycle 100").
    const capped = createEpilogueOverlay(makeDeps({ onNewGamePlus() {} }, 99));
    capped.open();
    keyListener({ code: 'KeyD', preventDefault() {} });
    assert.ok(capped.root.find((el) => el.tagName === 'BUTTON' && /Begin Again: Echo Cycle 99 \[N\]/.test(el.textContent)) != null);
    assert.equal(texts(capped.root).some((t) => /Cycle 100/.test(t)), false, 'never displays Cycle 100');
    assert.ok(texts(capped.root).some((t) => /\[N\] New Game\+ \(Echo Cycle 99\)/.test(t)));
    capped.destroy();
    assert.equal(body.children.length, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

check('M16 DialogueOverlay forwards context.remembers: Marge says the memory line on an echo first meeting, firstMeeting otherwise', () => {
  const originalDocument = globalThis.document;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement(tag) { return new FakeEl(tag); } };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    let keyListener = null;
    let paused = null;
    const engine = {
      pause(r) { paused = r; },
      resume(r) { if (paused === r) paused = null; },
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    const session = {
      state: {
        npcs: { marge: { met: false, rotation: 0 } },
        farmer: { world: { clock: 400 } },
      },
    };
    const overlay = createDialogueOverlay({ engine, session });
    assert.ok(overlay != null);
    const shownText = () => overlay.root.findAll((el) => el.tagName === 'DIV').map((d) => d.textContent).join(' | ');
    // Echo cycle: remembers:true selects Marge's remembers pool.
    assert.equal(overlay.open('marge', { remembers: true }), true);
    assert.equal(paused, 'dialogue');
    keyListener({ code: 'Space' }); // reveal the typewriter
    const echoLine = session.state.npcs.marge.met === true && shownText().includes('remember you');
    assert.equal(echoLine, true, `Marge's echo line shown: ${shownText().slice(-160)}`);
    assert.equal(session.state.npcs.marge.met, true, 'a remembers conversation still marks her met');
    assert.equal(session.state.npcs.marge.rotation, 1);
    keyListener({ code: 'Escape' });
    assert.equal(overlay.isOpen(), false);
    assert.equal(paused, null);
    // Ordinary run: remembers omitted -> firstMeeting.
    session.state.npcs.marge = { met: false, rotation: 0 };
    overlay.open('marge', {});
    keyListener({ code: 'Space' });
    assert.ok(shownText().includes('Fresh face'), 'firstMeeting on an ordinary run');
    assert.equal(shownText().includes('remember you'), false);
    keyListener({ code: 'Escape' });
    overlay.destroy();
    assert.equal(body.children.length, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRaf;
    if (originalCaf === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCaf;
  }
});

check('M16 title layer: a won run offers N New Game+, an echo cycle names itself and its echoes', () => {
  const drawTitle = (progression, { touch = false } = {}) => {
    const texts = [];
    const ctx = {
      font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '',
      save() {}, restore() {}, setTransform() {}, scale() {}, fillRect() {}, beginPath() {}, moveTo() {},
      lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      fillText(text) { texts.push(String(text)); },
      measureText(text) { return { width: String(text).length * 6.5 }; },
    };
    const world = { season: 'fall', day: 1, clock: 360, seed: 424242 };
    const session = { state: { date: { year: 1 }, progression } };
    const layer = createTitleLayer({
      world, session, state: { screen: 'title' }, uiScale: () => 1, isTouch: () => touch,
    });
    layer.draw(ctx, { view: { dpr: 1, cssWidth: 430, cssHeight: 932 } });
    return texts;
  };
  // Ordinary run: no New Game+ mention, no Echo Cycle mention.
  const plain = drawTitle({ ...createProgressionState() });
  assert.equal(plain.some((t) => /New Game\+/.test(t)), false);
  assert.equal(plain.some((t) => /Echo Cycle/.test(t)), false);
  // Won first run: the keyboard legend offers N New Game+.
  const won = drawTitle({ ...createProgressionState(), gameWon: true, endlessMode: true });
  assert.ok(won.some((t) => /N  New Game\+/.test(t)), `keyboard win legend: ${JSON.stringify(won.slice(-5))}`);
  assert.equal(won.some((t) => /Echo Cycle/.test(t)), false, 'a cycle-0 win has no echo line');
  // Won on touch: the touch legend points at the pause menu's New Game+ row instead of an N key.
  const wonTouch = drawTitle({ ...createProgressionState(), gameWon: true }, { touch: true });
  assert.ok(wonTouch.some((t) => /New Game\+: Pause → New Game\+ · Echo Cycle/.test(t)),
    `touch win legend: ${JSON.stringify(wonTouch.slice(-5))}`);
  assert.equal(wonTouch.some((t) => /N  New Game\+/.test(t)), false);
  // Echo cycle 2 (un-won live run): date line + legend name the cycle and its echoes.
  const echo = drawTitle({ ...createProgressionState(), cycle: 2 });
  assert.ok(echo.some((t) => /Echo Cycle 2/.test(t)), 'date line names the echo cycle');
  // The legend wraps to the card width (sometimes mid-word), so join the drawn text without
  // whitespace before matching the echo summary.
  const echoCompact = echo.join('').replace(/\s+/g, '');
  assert.ok(echoCompact.includes('EchoCycle2·Beacon#1burns·3Wailers·thickerfognights'),
    `echo legend summary: ${JSON.stringify(echo.slice(-4))}`);
  assert.equal(echo.some((t) => /New Game\+/.test(t)), false, 'no NG+ key while the echo run is live');
  // Echo cycle won: both the NG+ key line and the echo legend line appear.
  const echoWon = drawTitle({ ...createProgressionState(), cycle: 1, gameWon: true, endlessMode: true });
  assert.ok(echoWon.some((t) => /N  New Game\+/.test(t)));
  assert.ok(echoWon.some((t) => /Echo Cycle 1/.test(t)));
  assert.ok(echoWon.some((t) => /2 Wailers/.test(t)));
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
