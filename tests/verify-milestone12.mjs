/**
 * verify-milestone12.mjs — M12 "Living Town" checks (Q-189): townsfolk want things.
 *
 *   - Door-to-door stop walks (js/npcs/NpcRoutine.js `visitAt`): Clara walks to the Greenhouse and
 *     back, Vance to the Clinic and back; windows align with their `stops`, endpoints/pacing are
 *     deterministic, and every route tile is walkable on the built Overworld.
 *   - Town rituals (js/npcs/townLife.js): Morning Market / Diner Lunch Rush / Evening Rush windows,
 *     half-open edges, the temporary non-repelling ritual lamp (never a safety light).
 *   - Two-person street chats: all six pairs carry 2-line conversations, the middle 8 minutes
 *     [8, 16) of each 24-minute cycle rotate lines, facing/distance/location gating, day-folded
 *     window keys, and a normal afternoon schedule actually produces passing chats.
 *   - Visible errand outcomes: every errand carries `perkLights`, `perkLights(errands)` returns the
 *     earned lamps in completion order (3 streetlamps + 3 ward lanterns), rebuilt idempotently in
 *     the LightRegistry, and unknown/empty bags answer safely.
 *   - State-reactive dialogue pools: the 10-pool priority order, every townsfolk's new
 *     beaconLit/wailerNight/weather/harvest pools, count indexing, curfew-warning precedence,
 *     conversation-parity alternation and active-state-pool rotation (no permanent shadowing).
 *   - Notice board shell wiring: errandTexts names every new lamp reward; a DOM-stub First Light
 *     completion calls onPerk(null, 'firstLight') AFTER the generic done line.
 *
 * Headless and pure: no real DOM, no engine, no session (a tiny fake DOM stub exercises the
 * NoticeBoardOverlay shell wiring in the final check).
 */

import assert from 'node:assert/strict';
import {
  TOWNSFOLK, TOWNSFOLK_IDS, ITEM_WOOD,
  ITEM_PARSNIP, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_SUN_FLAX, ITEM_AMBER,
  ITEM_MOON_BLOOM, ITEM_GHOST_CAP, ITEM_WICK_REED, ITEM_EMBER_BEET,
} from '../js/npcs/townsfolkData.js';
import {
  routineAt, commuteAt, strollAt, visitAt, STROLL_WINDOW,
} from '../js/npcs/NpcRoutine.js';
import {
  TOWN_RITUALS, townRitualAt, ritualLightAt,
  TOWN_CHATS, chatPairAt, CHAT_WINDOW_START, CHAT_WINDOW_MINUTES, CHAT_CYCLE_MINUTES,
  CHAT_RANGE_TILES, TOWN_CHAT_HEAR_RANGE,
} from '../js/npcs/townLife.js';
import { ERRANDS, ERRAND_IDS } from '../js/errands/errandDefs.js';
import { createErrandState, perkLights, hasPerk } from '../js/errands/ErrandManager.js';
import {
  OVERWORLD_KEY, OVERWORLD_ERRAND_LIGHTS, OVERWORLD_PERK_LIGHTS, OVERWORLD_LANDMARKS,
} from '../js/world/overworld.js';
import { createLightRegistry, seedStaticLight } from '../js/lighting/LightRegistry.js';
import { POOL_PRIORITY, selectDialoguePool } from '../js/npcs/selectDialoguePool.js';
import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { createNoticeBoardOverlay, errandTexts } from '../games/harvest-hollow/render/NoticeBoardOverlay.js';
import { Farmer } from '../js/characters/Farmer.js';
import { createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M12 door-to-door stop walks: visitAt walks Clara and Vance to their stops and back on walkable Overworld tiles', () => {
  // ---- Window alignment with the NPCs' own stop tables ----
  for (const id of ['clara', 'vance']) {
    const npc = TOWNSFOLK[id];
    assert.ok(Array.isArray(npc.stopWalks) && npc.stopWalks.length === 1, `${id} has one stopWalk`);
    const walk = npc.stopWalks[0];
    const stop = npc.stops.find((s) => s.id === walk.id);
    assert.ok(stop != null, `${id}'s stopWalk names a real stop`);
    assert.equal(walk.to.end, stop.start, `${id} arrives exactly when the stop starts`);
    assert.equal(walk.back.start, stop.end, `${id} leaves exactly when the stop ends`);
    assert.ok(walk.to.start < walk.to.end && walk.back.start < walk.back.end, `${id} half-open windows`);
    const landing = id === 'clara' ? OVERWORLD_LANDMARKS.greenhouseLanding : OVERWORLD_LANDMARKS.clinicLanding;
    assert.deepEqual(walk.route[walk.route.length - 1], [landing.x, landing.y], `${id} route ends on the stop landing`);
    assert.deepEqual(walk.route[0], npc.commuteRoute[0], `${id} route starts on the work landing`);
  }
  // Defensive: an interior stop owns its whole window even if a future stopWalk were authored to
  // overlap it (visitAt refuses, so routineAt keeps the interior stop).
  const synthetic = {
    ...TOWNSFOLK.clara,
    stops: [{ id: 'greenhouse', start: 480, end: 500, location: 'Greenhouse', tile: { x: 7, y: 5 } }],
  };
  assert.equal(visitAt(synthetic, 490), null, 'a stop window beats an overlapping stopWalk');
  assert.equal(visitAt(synthetic, 500)?.state, 'visit', 'the walk resumes once the stop window closes');
  // Exit boundaries fall back to routineAt / commute / stroll cleanly.
  for (const [id, outStart, stopStart, stopEnd, backEnd] of [
    ['clara', 480, 540, 630, 690],
    ['vance', 535, 570, 630, 670],
  ]) {
    const npc = TOWNSFOLK[id];
    const walk = npc.stopWalks[0];
    const route = walk.route;
    assert.equal(visitAt(npc, outStart - 0.001), null, `${id} not walking out before the window`);
    assert.equal(visitAt(npc, backEnd), null, `${id} not walking back at the half-open end`);
    // Out leg: starts at the work landing, ends on the stop landing.
    let a = visitAt(npc, outStart);
    assert.equal(a.state, 'visit');
    assert.equal(a.location, OVERWORLD_KEY);
    assert.equal(a.stopId, walk.id);
    assert.equal(a.to, 'stop');
    assert.deepEqual(a.tile, { x: route[0][0], y: route[0][1] });
    assert.equal(a.fx, route[0][0]);
    assert.equal(a.fy, route[0][1]);
    assert.ok(Number.isInteger(a.facing) && a.facing >= 0 && a.facing <= 3);
    a = visitAt(npc, stopStart - 0.001);
    assert.deepEqual(a.tile, { x: route[route.length - 1][0], y: route[route.length - 1][1] }, `${id} reaches the stop landing`);
    // Between the legs, routineAt owns the stop itself.
    assert.equal(visitAt(npc, stopStart), null);
    const stopSpot = routineAt(npc, stopStart);
    assert.equal(stopSpot.state, 'stop');
    assert.equal(stopSpot.location, npc.stops[0].location);
    // Back leg: starts at the stop landing, ends on the work landing.
    let b = visitAt(npc, stopEnd);
    assert.equal(b.to, 'work');
    assert.deepEqual(b.tile, { x: route[route.length - 1][0], y: route[route.length - 1][1] });
    b = visitAt(npc, backEnd - 0.001);
    assert.deepEqual(b.tile, { x: route[0][0], y: route[0][1] }, `${id} reaches the work landing`);
    assert.equal(visitAt(npc, stopStart - 0.001).to, 'stop');
    assert.equal(visitAt(npc, backEnd - 0.001).to, 'work');
    assert.notDeepEqual(
      [visitAt(npc, stopStart - 0.001).fx, visitAt(npc, stopStart - 0.001).fy],
      [visitAt(npc, outStart).fx, visitAt(npc, outStart).fy],
      `${id}'s out leg walks between landing tiles`,
    );
    assert.notDeepEqual(
      [visitAt(npc, backEnd - 0.001).fx, visitAt(npc, backEnd - 0.001).fy],
      [visitAt(npc, stopEnd).fx, visitAt(npc, stopEnd).fy],
      `${id}'s back leg walks between landing tiles`,
    );
  }
  // Visit windows never collide with commute/stroll windows.
  for (const minute of [480, 510, 535, 560, 640, 660, 680]) {
    for (const id of ['clara', 'vance']) {
      if (visitAt(TOWNSFOLK[id], minute) == null) continue;
      assert.equal(commuteAt(TOWNSFOLK[id], minute), null, `${id} no commute overlap at ${minute}`);
      assert.equal(strollAt(TOWNSFOLK[id], minute), null, `${id} no stroll overlap at ${minute}`);
    }
  }
  // Every tile on both routes is walkable on the built Overworld.
  const { locations } = buildHollowWorld();
  const loc = locations.get(OVERWORLD_KEY);
  const park = -4096;
  const parker = {
    isFarmer: true, pollInput() {}, speed: 2, addedSpeed: 0,
    position: { x: park, y: park }, getBoundingBox() { return { x: park, y: park, width: 12, height: 8 }; },
    update() {},
  };
  const probe = (tx, ty) => ({ x: tx * 64 + 32 - 6, y: ty * 64 + 32 - 4, width: 12, height: 8 });
  const walkable = (tx, ty) => tx >= 0 && ty >= 0 && tx < loc.width && ty < loc.height
    && !loc.isCollidingPosition(probe(tx, ty), parker);
  for (const id of ['clara', 'vance']) {
    const route = TOWNSFOLK[id].stopWalks[0].route;
    const bad = [];
    for (let i = 0; i + 1 < route.length; i++) {
      const [ax, ay] = route[i];
      const [bx, by] = route[i + 1];
      const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
      const len = Math.abs(bx - ax) + Math.abs(by - ay);
      for (let s = 0; s <= len; s++) {
        const tx = ax + dx * s, ty = ay + dy * s;
        if (!walkable(tx, ty)) bad.push(`${tx},${ty}`);
      }
    }
    assert.deepEqual(bad, [], `${id}'s stop-walk route is fully walkable`);
  }
  // Deterministic: the same minute always yields the same fractional position and facing.
  assert.deepEqual(visitAt(TOWNSFOLK.clara, 505), visitAt(TOWNSFOLK.clara, 505));
});

check('M12 town rituals: three half-open daily windows, distinct toasts, and a non-repelling warm lamp at the gate or Diner', () => {
  assert.deepEqual(Object.keys(TOWN_RITUALS), ['morningMarket', 'lunchRush', 'eveningRush']);
  assert.deepEqual(
    Object.values(TOWN_RITUALS).map((r) => [r.id, r.start, r.end]),
    [['morningMarket', 450, 510], ['lunchRush', 720, 780], ['eveningRush', 1020, 1080]],
  );
  // Half-open edges.
  assert.equal(townRitualAt(449.999), null);
  assert.equal(townRitualAt(450).id, 'morningMarket');
  assert.equal(townRitualAt(509.999).id, 'morningMarket');
  assert.equal(townRitualAt(510), null);
  assert.equal(townRitualAt(719.999), null);
  assert.equal(townRitualAt(720).id, 'lunchRush');
  assert.equal(townRitualAt(779.999).id, 'lunchRush');
  assert.equal(townRitualAt(780), null);
  assert.equal(townRitualAt(1019.999), null);
  assert.equal(townRitualAt(1020).id, 'eveningRush');
  assert.equal(townRitualAt(1079.999).id, 'eveningRush');
  assert.equal(townRitualAt(1080), null);
  assert.equal(townRitualAt(NaN), null);
  assert.equal(townRitualAt(undefined), null);
  // Distinct labels and toasts.
  const rituals = Object.values(TOWN_RITUALS);
  assert.equal(new Set(rituals.map((r) => r.label)).size, 3);
  assert.equal(new Set(rituals.map((r) => r.toast)).size, 3);
  for (const r of rituals) assert.ok(r.toast.length > 20 && r.label.length > 3);
  // Lamp: null outside a ritual, non-repelling soft ritual light inside; market at the west gate,
  // both Diner windows at the Diner landing.
  assert.equal(ritualLightAt(400), null);
  assert.equal(ritualLightAt(1080), null);
  for (const [minute, id, x, y] of [
    [450, 'morningMarket', OVERWORLD_LANDMARKS.crossroadsWestGate.x, OVERWORLD_LANDMARKS.crossroadsWestGate.y],
    [720, 'lunchRush', OVERWORLD_LANDMARKS.dinerLanding.x, OVERWORLD_LANDMARKS.dinerLanding.y],
    [1020, 'eveningRush', OVERWORLD_LANDMARKS.dinerLanding.x, OVERWORLD_LANDMARKS.dinerLanding.y],
  ]) {
    const lamp = ritualLightAt(minute);
    assert.equal(lamp.id, `ritual|${id}`);
    assert.equal(lamp.kind, 'ritual');
    assert.equal(lamp.tier, 'soft');
    assert.equal(lamp.repels, false, 'ritual lamp is visual-only — never repels');
    assert.equal(lamp.radius, 3.5);
    assert.equal(lamp.x, x);
    assert.equal(lamp.y, y);
  }
  assert.deepEqual(ritualLightAt(450), ritualLightAt(450));
});

check('M12 two-person chats: six pair-specific pools, middle 8-of-24-minute windows, facing + range/location gating, day-folded keys and real passing chats', () => {
  // Every unordered pair of the four townsfolk has a 2-line pool.
  const sortedIds = [...TOWNSFOLK_IDS].sort();
  const expectedPairs = [];
  for (let i = 0; i < sortedIds.length; i++) {
    for (let j = i + 1; j < sortedIds.length; j++) expectedPairs.push(`${sortedIds[i]}+${sortedIds[j]}`);
  }
  assert.deepEqual(Object.keys(TOWN_CHATS).sort(), expectedPairs.sort(), 'all six pairs covered');
  for (const [pair, lines] of Object.entries(TOWN_CHATS)) {
    assert.equal(lines.length, 2, `${pair} has two lines`);
    for (const line of lines) {
      assert.ok(line.includes(':') && line.includes('"'), `${pair} line is spoken dialogue`);
    }
    assert.notEqual(lines[0], lines[1]);
  }
  assert.equal(CHAT_WINDOW_START, 8);
  assert.equal(CHAT_WINDOW_MINUTES, 8);
  assert.equal(CHAT_CYCLE_MINUTES, 24);
  assert.equal(CHAT_RANGE_TILES, 4.1);
  assert.equal(TOWN_CHAT_HEAR_RANGE, 8);
  // Two townsfolk side by side in the middle window (minute 8..16 of each 24-minute cycle).
  const beside = [
    { id: 'gideon', x: 10, y: 10, locationKey: OVERWORLD_KEY },
    { id: 'marge', x: 12, y: 10, locationKey: OVERWORLD_KEY },
  ];
  assert.equal(chatPairAt({ positions: beside, minute: 0, day: 1 }), null, 'cycle start is outside the window');
  assert.equal(chatPairAt({ positions: beside, minute: 7.999, day: 1 }), null);
  let chat = chatPairAt({ positions: beside, minute: 8, day: 1 });
  assert.equal(chat.pair, 'gideon+marge', 'pair key is sorted by id');
  assert.deepEqual(chat.ids, ['gideon', 'marge']);
  assert.equal(chat.line, TOWN_CHATS['gideon+marge'][0]);
  assert.deepEqual(chat.facing, { gideon: 1, marge: 3 }, 'they turn to face each other');
  assert.equal(chat.x, 11);
  assert.equal(chat.y, 10);
  assert.equal(chat.locationKey, OVERWORLD_KEY);
  assert.equal(chat.windowKey, 'gideon+marge|0|1');
  // Window is the middle 8 minutes [8, 16) of every 24-minute cycle (half-open).
  assert.equal(chatPairAt({ positions: beside, minute: 15.999, day: 1 }).line, TOWN_CHATS['gideon+marge'][0]);
  assert.equal(chatPairAt({ positions: beside, minute: 16, day: 1 }), null);
  assert.equal(chatPairAt({ positions: beside, minute: 23.5, day: 1 }), null);
  const nextCycle = chatPairAt({ positions: beside, minute: 32, day: 1 });
  assert.equal(nextCycle.line, TOWN_CHATS['gideon+marge'][1], 'line rotates by cycle');
  assert.equal(nextCycle.windowKey, 'gideon+marge|1|1');
  // Different day re-arms the same cycle key.
  const nextDay = chatPairAt({ positions: beside, minute: 8, day: 2 });
  assert.equal(nextDay.line, TOWN_CHATS['gideon+marge'][0]);
  assert.equal(nextDay.windowKey, 'gideon+marge|0|2');
  assert.notEqual(nextDay.windowKey, chat.windowKey);
  // Range gate (4.1 tiles) and location gate.
  const tooFar = [
    { id: 'gideon', x: 10, y: 10, locationKey: OVERWORLD_KEY },
    { id: 'marge', x: 14.11, y: 10, locationKey: OVERWORLD_KEY },
  ];
  assert.equal(chatPairAt({ positions: tooFar, minute: 8, day: 1 }), null, 'beyond 4.1 tiles no chat');
  assert.ok(chatPairAt({
    positions: [{ id: 'gideon', x: 10, y: 10 }, { id: 'marge', x: 14.05, y: 10 }],
    minute: 8, day: 1,
  }) != null, 'within range chats');
  const splitLoc = [
    { id: 'gideon', x: 10, y: 10, locationKey: 'Forge' },
    { id: 'marge', x: 10.5, y: 10, locationKey: 'Diner' },
  ];
  assert.equal(chatPairAt({ positions: splitLoc, minute: 8, day: 1 }), null, 'different maps never chat');
  assert.equal(chatPairAt({
    positions: [{ id: 'clara', x: 1, y: 1, locationKey: OVERWORLD_KEY }, { id: 'marge', x: 1.5, y: 1 }],
    minute: 8, day: 1,
  }), null, 'a known location never matches an unknown/null one');
  // Vertical facing values (0 up, 1 right, 2 down, 3 left).
  const vertical = chatPairAt({
    positions: [{ id: 'clara', x: 5, y: 5 }, { id: 'vance', x: 5, y: 6 }],
    minute: 8, day: 1,
  });
  assert.deepEqual(vertical.facing, { clara: 2, vance: 0 });
  // Unknown pairs fall back to the neutral line; too few / invalid positions answer null.
  const unknown = chatPairAt({
    positions: [{ id: 'clara', x: 1, y: 1 }, { id: 'marge', x: 1.5, y: 1 }],
    minute: 8, day: 1,
  });
  assert.ok(typeof unknown.line === 'string' && unknown.line.length > 0);
  assert.equal(chatPairAt({ positions: [beside[0]], minute: 8, day: 1 }), null);
  assert.equal(chatPairAt({ positions: [beside[0], { id: 'marge', x: NaN, y: 10 }], minute: 8, day: 1 }), null);
  // Deterministic.
  assert.deepEqual(chatPairAt({ positions: beside, minute: 11, day: 4 }), chatPairAt({ positions: beside, minute: 11, day: 4 }));
  // Live schedule: a normal afternoon's routine/stroll positions produce real passing chats
  // (Gideon & Marge on their plaza stroll, Clara & Vance once on the east lane), so the feature
  // is not dead code waiting for a meeting that never happens.
  const posAt = (id, minute) => {
    const npc = TOWNSFOLK[id];
    const w = commuteAt(npc, minute) ?? strollAt(npc, minute) ?? visitAt(npc, minute);
    if (w != null) return { id, x: w.fx, y: w.fy, locationKey: w.location };
    const spot = routineAt(npc, minute);
    return { id, x: spot.tile.x, y: spot.tile.y, locationKey: spot.location };
  };
  const windows = new Map();
  for (let m = 720; m < 1080; m += 0.25) {
    const positions = TOWNSFOLK_IDS.map((id) => posAt(id, m));
    const found = chatPairAt({ positions, minute: m, day: 1 });
    if (found != null && !windows.has(found.windowKey)) windows.set(found.windowKey, { pair: found.pair, minute: m });
  }
  const pairsSeen = new Set([...windows.values()].map((w) => w.pair));
  assert.ok(windows.size >= 3, `the afternoon holds at least 3 chat windows, got ${windows.size}`);
  assert.ok(pairsSeen.has('gideon+marge'), 'Gideon and Marge chat on their strolls');
  assert.ok(pairsSeen.has('clara+vance'), 'Clara and Vance cross paths at least once');
});

check('M12 visible errand outcomes: every errand earns visible lamps; perkLights composes all earned lamps and seeds idempotently', () => {
  assert.deepEqual([...ERRAND_IDS], ['firstLight', 'roadsideLamps', 'lateNightKitchen', 'reinforcedWatch']);
  // Every errand carries a non-empty frozen mapping of lamps.
  for (const id of ERRAND_IDS) {
    assert.equal(ERRANDS[id].perkLights, OVERWORLD_ERRAND_LIGHTS[id], `${id} lamps come from the table`);
    assert.ok(Array.isArray(ERRANDS[id].perkLights) && ERRANDS[id].perkLights.length >= 1, `${id} has visible lamps`);
    for (const lamp of ERRANDS[id].perkLights) {
      assert.equal(lamp.key, OVERWORLD_KEY);
      assert.ok(lamp.radius > 0);
      assert.ok(typeof lamp.kind === 'string' && lamp.kind.length > 0);
    }
  }
  assert.equal(OVERWORLD_ERRAND_LIGHTS.roadsideLamps, OVERWORLD_PERK_LIGHTS, 'roadside lamps keep their 3 streetlamps');
  // A fresh bag earns no lamps; bad bags answer [].
  assert.deepEqual(perkLights(createErrandState()), []);
  assert.deepEqual(perkLights(null), []);
  assert.deepEqual(perkLights({ completed: 'firstLight' }), []);
  assert.deepEqual(perkLights({ completed: ['no-such-errand'] }), []);
  // Malformed duplicate completion ids never duplicate lamps.
  assert.deepEqual(perkLights({ completed: ['firstLight', 'firstLight'] }), [...OVERWORLD_ERRAND_LIGHTS.firstLight]);
  // Each errand alone yields exactly its own lamp(s).
  for (const id of ERRAND_IDS) {
    const bag = createErrandState();
    bag.completed.push(id);
    assert.deepEqual(perkLights(bag), [...ERRANDS[id].perkLights], `${id} alone yields its lamps`);
  }
  // Completion order is preserved across multiple errands.
  const two = createErrandState();
  two.completed.push('reinforcedWatch', 'firstLight');
  assert.deepEqual(perkLights(two), [...OVERWORLD_ERRAND_LIGHTS.reinforcedWatch, ...OVERWORLD_ERRAND_LIGHTS.firstLight]);
  // All four: 3 streetlamps + First Light gate lantern + Diner doorway lamp + Watchtower lamp = 6.
  const all = createErrandState();
  all.completed.push(...ERRAND_IDS);
  const lamps = perkLights(all);
  assert.equal(lamps.length, 6);
  // Lamp coordinates pinned to the landmarks they visibly mark.
  assert.deepEqual(lamps[0], { key: OVERWORLD_KEY, kind: 'ward', x: 52, y: 54, radius: 3.5 });
  assert.equal(lamps[0].x, OVERWORLD_LANDMARKS.crossroadsWestGate.x);
  assert.equal(lamps[0].y, OVERWORLD_LANDMARKS.crossroadsWestGate.y);
  assert.deepEqual(lamps.slice(1, 4), OVERWORLD_PERK_LIGHTS, 'the three streetlamps sit in the middle');
  assert.equal(lamps[1], OVERWORLD_PERK_LIGHTS[0], 'table lamp objects are reused, not copied');
  assert.equal(lamps[4].x, OVERWORLD_LANDMARKS.dinerLanding.x);
  assert.equal(lamps[4].y, OVERWORLD_LANDMARKS.dinerLanding.y);
  assert.equal(lamps[5].x, OVERWORLD_LANDMARKS.watchtowerLanding.x);
  assert.equal(lamps[5].y, OVERWORLD_LANDMARKS.watchtowerLanding.y);
  // Seeding into the registry adds six distinct lights and is idempotent on a rebuild.
  const registry = createLightRegistry();
  for (const lamp of lamps) seedStaticLight(registry, lamp.key, lamp.x, lamp.y, lamp.kind, lamp.radius);
  assert.equal(registry.lights.length, 6);
  for (const lamp of lamps) seedStaticLight(registry, lamp.key, lamp.x, lamp.y, lamp.kind, lamp.radius);
  assert.equal(registry.lights.length, 6, 'rebuilding the bag never duplicates lamps');
  // The non-streetlamp errands remain real perks in their own right (firstLight is reward-only).
  assert.equal(hasPerk(all, 'roadsideLamps'), true);
  assert.equal(hasPerk(all, 'lateNightKitchen'), true);
  assert.equal(hasPerk(all, 'reinforcedWatch'), true);
  // The harvest-produce id set is the full crop-produce family (9 items) and the ids are distinct.
  const produce = [ITEM_PARSNIP, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_SUN_FLAX, ITEM_AMBER,
    ITEM_MOON_BLOOM, ITEM_GHOST_CAP, ITEM_WICK_REED, ITEM_EMBER_BEET];
  assert.equal(new Set(produce).size, 9);
});

check('M12 state-reactive dialogue: 10-pool order, pools rotate with daytime chatter, and the curfew warning beats state commentary', () => {
  assert.deepEqual([...POOL_PRIORITY], [
    'lockedDoorKnock', 'remembers', 'firstMeeting', 'beaconReactions', 'afterBeacon', 'preCurfewWarning',
    'wailerNight', 'weather', 'harvest', 'beaconLit', 'daytimeChatter',
  ]);
  // Every townsfolk has all four new pools with real lines.
  const seenLines = new Map();
  for (const id of TOWNSFOLK_IDS) {
    const d = TOWNSFOLK[id].dialogue;
    assert.ok(Array.isArray(d.beaconLit) && d.beaconLit.length === 3, `${id} beaconLit has 1/2/3-flame lines`);
    for (const poolName of ['wailerNight', 'weather', 'harvest']) {
      assert.ok(Array.isArray(d[poolName]) && d[poolName].length >= 1, `${id} ${poolName} pool is non-empty`);
    }
    const all = [...d.beaconLit, ...d.wailerNight, ...d.weather, ...d.harvest];
    for (const line of all) {
      assert.ok(typeof line === 'string' && line.length > 15, `${id} line has substance`);
      assert.ok(!seenLines.has(line), `${id} line is unique (duplicate: ${line})`);
      seenLines.set(line, id);
    }
    assert.match(d.beaconLit[0], /one/i);
    assert.match(d.beaconLit[1], /two/i);
    assert.match(d.beaconLit[2], /three|all three/i);
  }
  const gideon = TOWNSFOLK.gideon;
  const daytime = gideon.dialogue.daytime;
  const base = { minute: 400, met: true };
  // Even conversation rotations speak a state line; odd rotations stay on rotating daytime
  // chatter, so no permanent condition can ever shadow the daytime pool.
  for (const [ctx, pool] of [
    [{ wailerNight: true }, 'wailerNight'],
    [{ raining: true }, 'weather'],
    [{ carryingHarvest: true }, 'harvest'],
    [{ beaconsLit: 1 }, 'beaconLit'],
  ]) {
    assert.equal(selectDialoguePool(gideon, { ...base, ...ctx, rotation: 0 }).pool, pool, `${pool} on rotation 0`);
    assert.equal(selectDialoguePool(gideon, { ...base, ...ctx, rotation: 1 }).pool, 'daytimeChatter', `${pool} yields to daytime on rotation 1`);
  }
  // With state active, daytime chatter rotates by the alternation turn (floor(rotation / 2)), so
  // odd turns walk the daytime lines in order even if a future pool had an even line count.
  const oddTalk = selectDialoguePool(gideon, { ...base, beaconsLit: 3, rotation: 1 });
  assert.equal(oddTalk.pool, 'daytimeChatter');
  assert.equal(oddTalk.line, daytime[0]);
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 3, rotation: 3 }).line, daytime[1]);
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 3, rotation: 5 }).line, daytime[2 % daytime.length]);
  // beaconLit indexes by lit count, NOT by conversation rotation.
  const lit1 = selectDialoguePool(gideon, { ...base, beaconsLit: 1, rotation: 0 });
  assert.equal(lit1.line, gideon.dialogue.beaconLit[0]);
  assert.equal(lit1.index, 0);
  const lit2 = selectDialoguePool(gideon, { ...base, beaconsLit: 2, rotation: 0 });
  assert.equal(lit2.line, gideon.dialogue.beaconLit[1]);
  assert.equal(lit2.index, 1);
  const lit3 = selectDialoguePool(gideon, { ...base, beaconsLit: 3, rotation: 2 });
  assert.equal(lit3.line, gideon.dialogue.beaconLit[2]);
  assert.equal(lit3.index, 2);
  // 0 / non-integer beaconsLit falls through to daytimeChatter.
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 0, rotation: 0 }).pool, 'daytimeChatter');
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 1.5, rotation: 0 }).pool, 'daytimeChatter');
  // Multiple active state pools rotate among themselves on even turns (priority order at turn 0):
  // wailerNight, weather, harvest, beaconLit, then back to wailerNight.
  const allState = { ...base, wailerNight: true, raining: true, carryingHarvest: true, beaconsLit: 3 };
  assert.equal(selectDialoguePool(gideon, { ...allState, rotation: 0 }).pool, 'wailerNight');
  assert.equal(selectDialoguePool(gideon, { ...allState, rotation: 2 }).pool, 'weather');
  assert.equal(selectDialoguePool(gideon, { ...allState, rotation: 4 }).pool, 'harvest');
  const stateLit = selectDialoguePool(gideon, { ...allState, rotation: 6 });
  assert.equal(stateLit.pool, 'beaconLit');
  assert.equal(stateLit.line, gideon.dialogue.beaconLit[2], 'three-flame line by lit count');
  assert.equal(selectDialoguePool(gideon, { ...allState, rotation: 8 }).pool, 'wailerNight');
  // Odd turns between state turns keep daytime chatter reachable even with every state active.
  for (const rot of [1, 3, 5, 7]) {
    const odd = selectDialoguePool(gideon, { ...allState, rotation: rot });
    assert.equal(odd.pool, 'daytimeChatter', `all-state rotation ${rot} is daytime`);
    assert.equal(odd.line, daytime[Math.floor(rot / 2) % daytime.length]);
  }
  // Harvest + a lit Beacon alternate instead of harvest shadowing the Beacon line forever.
  const harvestAndLit = { ...base, carryingHarvest: true, beaconsLit: 2 };
  assert.equal(selectDialoguePool(gideon, { ...harvestAndLit, rotation: 0 }).pool, 'harvest');
  const evenLit = selectDialoguePool(gideon, { ...harvestAndLit, rotation: 2 });
  assert.equal(evenLit.pool, 'beaconLit');
  assert.equal(evenLit.line, gideon.dialogue.beaconLit[1]);
  assert.equal(selectDialoguePool(gideon, { ...harvestAndLit, rotation: 4 }).pool, 'harvest');
  // The amber-hour pre-curfew warning beats EVERY state pool (it is the actionable line at 4-6 PM).
  assert.equal(selectDialoguePool(gideon, { ...base, minute: 1000, wailerNight: true, rotation: 0 }).pool, 'preCurfewWarning');
  assert.equal(selectDialoguePool(gideon, { ...allState, minute: 1000, rotation: 0 }).pool, 'preCurfewWarning');
  assert.equal(selectDialoguePool(gideon, { ...allState, minute: 1000, rotation: 1 }).pool, 'preCurfewWarning');
  // The older pools still sit above every state/daytime pool on any rotation.
  assert.equal(selectDialoguePool(gideon, { ...base, lockedDoor: true, wailerNight: true, rotation: 1 }).pool, 'lockedDoorKnock');
  assert.equal(selectDialoguePool(gideon, { ...base, met: false, wailerNight: true, rotation: 1 }).pool, 'firstMeeting');
  assert.equal(selectDialoguePool(gideon, { ...base, nearBeacon: true, wailerNight: true, rotation: 1 }).pool, 'beaconReactions');
  const after = selectDialoguePool(gideon, { ...base, afterBeacon: true, wailerNight: true, rotation: 1 });
  assert.equal(after.pool, 'afterBeacon');
  assert.equal(after.line, gideon.dialogue.afterBeacon[1]);
  // Defaults stay on daytimeChatter; negative rotations are safe (odd -> daytime, even -> state).
  assert.equal(selectDialoguePool(gideon, base).pool, 'daytimeChatter');
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 2, rotation: -1 }).pool, 'daytimeChatter');
  assert.equal(selectDialoguePool(gideon, { ...base, beaconsLit: 2, rotation: -2 }).pool, 'beaconLit');
  assert.equal(selectDialoguePool(gideon, { ...base, minute: 1000 }).pool, 'preCurfewWarning');
});

// Tiny DOM stub for driving NoticeBoardOverlay's open/Enter/close under Node.
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.style = {};
    this.children = [];
    this.attrs = {};
    this._listeners = {};
    this._text = '';
    this.parent = null;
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
}

check('M12 notice-board wiring: errand rows name every new lamp, and First Light calls onPerk(null, id) after the done line', () => {
  // Reward text names the visible lamp each errand leaves behind.
  assert.equal(errandTexts(ERRANDS.firstLight).reward, '50g + 2x Torch + gate lantern');
  assert.equal(errandTexts(ERRANDS.roadsideLamps).reward, '3 streetlamps');
  assert.equal(errandTexts(ERRANDS.lateNightKitchen).reward, 'Diner open till 7 PM + doorway lantern');
  assert.equal(errandTexts(ERRANDS.reinforcedWatch).reward, 'softer pass-out + watch-lantern');
  assert.equal(errandTexts(ERRANDS.firstLight).requirement, '10x Wood');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement: (tag) => new FakeEl(tag) };
  try {
    const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
    farmer.addItemToInventory(createDebrisItem(ITEM_WOOD, 10));
    const errands = createErrandState();
    const toasts = [];
    const perkCalls = [];
    let keyListener = null;
    const engine = {
      pause() {},
      resume() {},
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    const overlay = createNoticeBoardOverlay({
      engine,
      session: { state: { farmer, errands } },
      toast: (text) => toasts.push(text),
      onPerk: (perkId, errandId) => {
        perkCalls.push({ perkId, errandId, toastAtCall: toasts[toasts.length - 1] });
        // Stand-in for game.onPerk's outcome toast (the shell overwrites the generic done line).
        toasts.push('A lantern is hung at the crossroads gate — travellers can see the way in.');
      },
    });
    assert.ok(overlay != null, 'overlay builds under the DOM stub');
    overlay.open();
    assert.equal(overlay.isOpen(), true);
    assert.equal(typeof keyListener, 'function', 'key listener registered');
    keyListener({ code: 'Enter', preventDefault() {} });
    assert.deepEqual(errands.completed, ['firstLight'], 'First Light completed from the board');
    assert.equal(toasts[0], 'First Light done.', 'generic done line spoken first');
    assert.deepEqual(perkCalls, [{ perkId: null, errandId: 'firstLight', toastAtCall: 'First Light done.' }],
      'onPerk receives (null, errandId) AFTER the generic done line');
    assert.ok(toasts[toasts.length - 1].includes('lantern is hung'), 'the outcome toast is the last word');
    assert.equal(farmer.money, 50);
    assert.equal(farmer.items.items.filter((i) => i && i.qualifiedItemId === '(O)93').reduce((n, i) => n + i.stack, 0), 2, '2 torches granted');
    assert.equal(farmer.items.items.filter((i) => i && i.qualifiedItemId === ITEM_WOOD).length, 0, 'wood consumed');
    // A second Enter on the now-done First Light row does nothing.
    keyListener({ code: 'Enter', preventDefault() {} });
    assert.equal(perkCalls.length, 1, 'completed errand cannot fire onPerk twice');
    overlay.close();
    assert.equal(overlay.isOpen(), false);
    assert.equal(toasts.length, 2);
    overlay.destroy();
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
