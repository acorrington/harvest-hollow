/**
 * verify-milestone13.mjs — M13 "Signature Nights" checks (Q-192).
 *
 *   - Night rhythm (js/monsters/signatureNights.js): stormNightAt (every 6th night from Night 4,
 *     4/10/16…), fogWallNightAt (every M10 Fog Night), firstCryAt (Night 2), signatureNightAt
 *     precedence (watcher -> firstCry -> storm -> fogWall -> quiet / lifted).
 *   - Night-1 watcher whisper/flinch pulses, storm streetlamp sputter scale, F7 bridge span/quake/
 *     collapse helpers, F8/F13/F14 pressure-room data, relic claim gate, light-reactive guardian
 *     damage scaling.
 *   - Fog-Wall AI: Blight-Crawlers ignore a lone torch and chase the player when worldCtx.fogWall.
 *   - Layers: NightFogLayer fogWall extra thickness; SignatureNightLayer CSS-pixel scaling.
 *
 * Headless and pure: no real DOM/engine/session (GameLocation/Farmer/Monster rigs only).
 */
import assert from 'node:assert/strict';
import {
  STORM_NIGHT_EVERY, STORM_NIGHT_FIRST, WATCHER_STAGE, FIRST_CRY,
  stormNightAt, fogWallNightAt, firstCryAt, signatureNightAt, watcherWhisperPulse,
  stormLampRadiusScale, BRIDGE_ROOM, PITCH_DARK_ROOM, RELIC_ROOM, GUARDIAN_ROOM,
  pressureRoomAt, isOnBridgeSpan, bridgeQuakeAt, bridgeCollapseDue, lightGuardianDamage,
  relicClaimReady,
} from '../js/monsters/signatureNights.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { GameLocation } from '../js/locations/GameLocation.js';
import { createLightRegistry, placeLight } from '../js/lighting/LightRegistry.js';
import { createNightFogLayer } from '../games/harvest-hollow/render/NightFogLayer.js';
import { createSignatureNightLayer } from '../games/harvest-hollow/render/SignatureNightLayer.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

const darkBeacons = Object.freeze({ homestead: false, woods: false, mine: false });

check('M13 night rhythm: Storm Nights every 6th from Night 4, Fog-Wall = M10 Fog Nights, First Cry Night 2, signature precedence', () => {
  assert.equal(STORM_NIGHT_EVERY, 6);
  assert.equal(STORM_NIGHT_FIRST, 4);
  // Storm: 4, 10, 16 active; never multiples of 3 (fog nights) or nights 1/2.
  for (const day of [4, 10, 16, 22, 28]) {
    assert.deepEqual(stormNightAt({ daysPlayed: day, day1IntroDone: true, beacons: darkBeacons }), { active: true, reason: 'storm-night' }, `Day ${day} storm`);
  }
  for (const day of [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 15, 16.5]) {
    assert.equal(stormNightAt({ daysPlayed: day, day1IntroDone: true, beacons: darkBeacons }).active, false, `Day ${day} not storm`);
  }
  assert.equal(stormNightAt({ daysPlayed: 4, day1IntroDone: false, beacons: darkBeacons }).active, false);
  assert.equal(stormNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: { ...darkBeacons, mine: true } }).active, false);
  assert.equal(stormNightAt().active, false);
  // Fog-wall: every M10 Fog Night.
  for (const day of [3, 6, 9, 12]) {
    assert.deepEqual(fogWallNightAt({ daysPlayed: day, day1IntroDone: true, beacons: darkBeacons }), { active: true, reason: 'fog-wall-night' });
  }
  for (const day of [1, 2, 4, 5, 7, 8]) {
    assert.equal(fogWallNightAt({ daysPlayed: day, day1IntroDone: true, beacons: darkBeacons }).active, false);
  }
  assert.equal(fogWallNightAt({ daysPlayed: 3, day1IntroDone: false, beacons: darkBeacons }).active, false);
  assert.equal(fogWallNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: { ...darkBeacons, mine: true } }).active, false);
  // First cry: Night 2 only.
  assert.deepEqual(firstCryAt({ daysPlayed: 2, day1IntroDone: true, beacons: darkBeacons }), { active: true, reason: 'night-2-first-cry' });
  assert.equal(firstCryAt({ daysPlayed: 1, day1IntroDone: true, beacons: darkBeacons }).active, false);
  assert.equal(firstCryAt({ daysPlayed: 3, day1IntroDone: true, beacons: darkBeacons }).active, false);
  assert.equal(firstCryAt({ daysPlayed: 2, day1IntroDone: false, beacons: darkBeacons }).active, false);
  assert.equal(firstCryAt({ daysPlayed: 2, day1IntroDone: true, beacons: { ...darkBeacons, mine: true } }).active, false);
  // signatureNightAt precedence.
  assert.equal(signatureNightAt({ daysPlayed: 1, day1IntroDone: false, beacons: darkBeacons }).id, 'watcher');
  assert.equal(signatureNightAt({ daysPlayed: 1, day1IntroDone: false, beacons: darkBeacons }).watcher, true);
  assert.equal(signatureNightAt({ daysPlayed: 1, day1IntroDone: true, beacons: darkBeacons }).id, 'quiet');
  assert.equal(signatureNightAt({ daysPlayed: 2, day1IntroDone: false, beacons: darkBeacons }).id, 'onboarding');
  assert.equal(signatureNightAt({ daysPlayed: 2, day1IntroDone: true, beacons: darkBeacons }).id, 'firstCry');
  assert.equal(signatureNightAt({ daysPlayed: 2, day1IntroDone: true, beacons: darkBeacons }).firstCry, true);
  assert.equal(signatureNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: darkBeacons }).id, 'fogWall');
  assert.equal(signatureNightAt({ daysPlayed: 3, day1IntroDone: true, beacons: darkBeacons }).fogWall, true);
  assert.equal(signatureNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: darkBeacons }).id, 'storm');
  assert.equal(signatureNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: darkBeacons }).storm, true);
  assert.equal(signatureNightAt({ daysPlayed: 5, day1IntroDone: true, beacons: darkBeacons }).id, 'quiet');
  assert.equal(signatureNightAt({ daysPlayed: 6, day1IntroDone: true, beacons: darkBeacons }).id, 'fogWall');
  assert.equal(signatureNightAt({ daysPlayed: 10, day1IntroDone: true, beacons: darkBeacons }).id, 'storm');
  assert.equal(signatureNightAt({ daysPlayed: 2, day1IntroDone: true, beacons: { ...darkBeacons, mine: true } }).id, 'lifted');
  assert.equal(signatureNightAt({ daysPlayed: 4, day1IntroDone: true, beacons: { ...darkBeacons, mine: true } }).id, 'lifted');
  for (const s of Object.values({ ...stormNightAt(), ...fogWallNightAt() })) assert.notEqual(s, undefined);
});

check('M13 Night 1 watcher + Night 2 first cry + storm streetlamp sputter pure beats', () => {
  assert.deepEqual({ ...WATCHER_STAGE }, {
    whisperTiles: 11, whisperFirstMs: 2200, whisperEveryMs: 4200, whisperPulseMs: 700, flinchMs: 550, dawnVanish: true,
  });
  assert.equal(FIRST_CRY.torchFlickerMs, 6000);
  assert.ok(FIRST_CRY.volume > 0 && FIRST_CRY.volume < 1);
  // Watcher whisper pulses only inside 11 tiles and after 2.2 s, for 700 ms every 4.2 s.
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 1000, distanceTiles: 5 }), { pulse: null, flinch: false });
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 2200, distanceTiles: 5 }), { pulse: 0, flinch: true });
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 2899, distanceTiles: 11 }), { pulse: 0, flinch: true });
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 2900, distanceTiles: 5 }), { pulse: null, flinch: false });
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 6400, distanceTiles: 10.9 }), { pulse: 1, flinch: true });
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 5000, distanceTiles: 11.1 }), { pulse: null, flinch: false }, 'outside 11 tiles no whisper');
  assert.deepEqual(watcherWhisperPulse({ elapsedMs: 2200, distanceTiles: 0 }), { pulse: 0, flinch: true });
  // Storm streetlamp sputter: only streetlamps dip, deterministic by drift + x.
  assert.equal(stormLampRadiusScale({ kind: 'torch', x: 5, drift: 1 }), 1);
  assert.equal(stormLampRadiusScale({ kind: 'beacon', x: 5, drift: 1 }), 1);
  assert.equal(stormLampRadiusScale({}), 1);
  const scales = [];
  for (let d = 0; d < 40; d += 0.1) scales.push(stormLampRadiusScale({ kind: 'streetlamp', x: 50, drift: d }));
  assert.ok(scales.every((v) => v === 1 || v === 0.42), 'streetlamp scale is 1 or the 0.42 dip');
  assert.ok(scales.includes(0.42) && scales.includes(1), 'sputters on and off across a drift cycle');
  assert.equal(stormLampRadiusScale({ kind: 'streetlamp', x: 50, drift: 2.3 }), stormLampRadiusScale({ kind: 'streetlamp', x: 50, drift: 2.3 }));
  assert.notEqual(
    stormLampRadiusScale({ kind: 'streetlamp', x: 50, drift: 2.3 }),
    stormLampRadiusScale({ kind: 'streetlamp', x: 58, drift: 2.3 }),
    'different lamps sputter on their own x phase',
  );
});

check('M13 deeper-mine pressure rooms: F7 bridge, F8 pitch dark, F13 relic, F14 light-reactive guardian', () => {
  assert.equal(pressureRoomAt(1), null);
  assert.equal(pressureRoomAt(6), null);
  assert.equal(pressureRoomAt(9), null);
  assert.equal(pressureRoomAt(12), null);
  assert.equal(pressureRoomAt(15), null);
  assert.equal(pressureRoomAt(120), null);
  assert.equal(pressureRoomAt(7), BRIDGE_ROOM);
  assert.equal(pressureRoomAt(8), PITCH_DARK_ROOM);
  assert.equal(pressureRoomAt(13), RELIC_ROOM);
  assert.equal(pressureRoomAt(14), GUARDIAN_ROOM);
  assert.deepEqual({ ...PITCH_DARK_ROOM }, {
    id: 'pitchDark', floor: 8, label: 'Pitch-Dark Chamber', darkness: 0.96, lightScale: 0.6,
    hint: 'The lantern gutters — this chamber drinks the light.',
  });
  assert.equal(PITCH_DARK_ROOM.darkness > 0.82, true, 'darker than the usual NIGHT_DARKNESS');
  assert.equal(PITCH_DARK_ROOM.lightScale < 1, true);
  // F7 bridge span + warning/collapse timings.
  assert.equal(BRIDGE_ROOM.floor, 7);
  assert.equal(BRIDGE_ROOM.cycleMs, 16000);
  assert.equal(BRIDGE_ROOM.quakeLeadMs, 4000);
  assert.equal(BRIDGE_ROOM.damage, 8);
  assert.equal(isOnBridgeSpan({ x: 4, y: 10 }), true);
  assert.equal(isOnBridgeSpan({ x: 21, y: 12 }), true);
  assert.equal(isOnBridgeSpan({ x: 3, y: 11 }), false);
  assert.equal(isOnBridgeSpan({ x: 22, y: 11 }), false);
  assert.equal(isOnBridgeSpan({ x: 12, y: 9 }), false);
  assert.equal(isOnBridgeSpan({ x: 12, y: 13 }), false);
  assert.equal(isOnBridgeSpan(null), false);
  assert.equal(bridgeQuakeAt(0), false);
  assert.equal(bridgeQuakeAt(11999), false);
  assert.equal(bridgeQuakeAt(12000), true);
  assert.equal(bridgeQuakeAt(15999), true);
  assert.equal(bridgeQuakeAt(16000), false);
  assert.equal(bridgeCollapseDue(15999), false);
  assert.equal(bridgeCollapseDue(16000), true);
  // F13 relic: claim only once, only with the floor cleared.
  assert.equal(RELIC_ROOM.floor, 13);
  assert.deepEqual({ ...RELIC_ROOM.relicTile }, { x: 12, y: 11 });
  assert.equal(RELIC_ROOM.reward.gold, 75);
  assert.equal(RELIC_ROOM.reward.items[0].stack, 2);
  assert.equal(relicClaimReady({ aliveMonsters: 0, claimed: false }), true);
  assert.equal(relicClaimReady({ aliveMonsters: 1, claimed: false }), false);
  assert.equal(relicClaimReady({ aliveMonsters: 0, claimed: true }), false);
  assert.equal(relicClaimReady(), true);
  // F14 guardian damage scaling: 1.5x in light, 0.5x in shadow, min 1.
  assert.equal(GUARDIAN_ROOM.floor, 14);
  assert.equal(GUARDIAN_ROOM.darkScale, 0.5);
  assert.equal(GUARDIAN_ROOM.litScale, 1.5);
  assert.equal(lightGuardianDamage(8, true), 12);
  assert.equal(lightGuardianDamage(8, false), 4);
  assert.equal(lightGuardianDamage(18, true), 27);
  assert.equal(lightGuardianDamage(18, false), 9);
  assert.equal(lightGuardianDamage(30, true), 45);
  assert.equal(lightGuardianDamage(30, false), 15);
  assert.equal(lightGuardianDamage(4, false), 2);
  assert.equal(lightGuardianDamage(1, false), 1, 'never rounds to zero');
  assert.equal(lightGuardianDamage(0, false), 1);
  assert.equal(lightGuardianDamage(0, true), 1);
});

check('M13 Fog-Wall AI: Blight-Crawlers ignore lone torches and chase the lantern/farmer when worldCtx.fogWall', () => {
  const makeLoc = () => {
    const location = new GameLocation('Maps\\NightTest', 'NightTest');
    location.tileSize = 64;
    location.setMap({
      layerWidth: 30, layerHeight: 30, tileSize: 64,
      getTile() { return null; }, hasTileAt() { return false; }, getTileIndexAt() { return -1; },
    });
    return location;
  };
  const loc = makeLoc();
  const player = { isFarmer: true, tile: { x: 5, y: 5 }, tilePoint: { x: 5, y: 5 }, hidden: false };
  loc.player = player;
  const crawler = new BlightCrawler();
  crawler.setTilePosition(9, 5);
  loc.addCharacter(crawler);
  crawler._refreshCache();
  const registry = createLightRegistry();
  // A LONE torch to the RIGHT (12,5) — without fogWall the Crawler walks right to snuff it.
  placeLight(registry, { locationKey: 'Overworld', x: 12, y: 5, kind: 'torch', nightsLeft: 2 });
  const baseCtx = {
    registry, locationKey: 'Overworld', minute: 1320, lantern: null, dark: true, indoor: false,
    location: loc, fogWall: false,
  };
  const normal = new BlightCrawler();
  normal.setTilePosition(9, 5);
  loc.addCharacter(normal);
  normal._refreshCache();
  tickMonsters([normal], baseCtx, 1 / 60);
  assert.ok(normal.position.x > 9 * 64, `normal crawler chases the lone torch right (x=${normal.position.x})`);
  assert.equal(normal.ai.torchTarget != null, true, 'normal crawler locks the torch');
  // Fog-Wall + lit lantern: a normal Crawler ignores the torch and chases the lantern carrier LEFT.
  const litLantern = { x: 5, y: 5, radius: 3, tier: 'soft', repels: true };
  const fog = new BlightCrawler();
  fog.setTilePosition(9, 5);
  loc.addCharacter(fog);
  fog._refreshCache();
  tickMonsters([fog], { ...baseCtx, fogWall: true, lantern: litLantern }, 1 / 60);
  assert.ok(fog.position.x < 9 * 64, `fog-wall crawler with a lit lantern chases the farmer left (x=${fog.position.x})`);
  assert.equal(fog.ai.torchTarget ?? null, null, 'fog-wall lantern-chaser never scans torches');
  // Without a lit lantern the same fog-wall night leaves ordinary Crawler behaviour intact.
  const unlit = new BlightCrawler();
  unlit.setTilePosition(9, 5);
  loc.addCharacter(unlit);
  unlit._refreshCache();
  tickMonsters([unlit], { ...baseCtx, fogWall: true, lantern: null }, 1 / 60);
  assert.ok(unlit.position.x > 9 * 64, `fog-wall crawler with no lantern still targets the lone torch (x=${unlit.position.x})`);
  // M10 regression guard: fog-wave Crawlers (fogNightCrawler) keep crop/torch targeting even on Fog-Wall nights.
  const wave = new BlightCrawler();
  wave.fogNightCrawler = true;
  wave.setTilePosition(9, 5);
  loc.addCharacter(wave);
  wave._refreshCache();
  tickMonsters([wave], { ...baseCtx, fogWall: true, lantern: litLantern }, 1 / 60);
  assert.ok(wave.position.x > 9 * 64, `fog-wave crawler still hunts the lone torch (x=${wave.position.x})`);
  assert.equal(wave.ai.torchTarget != null, true, 'fog-wave crawler locks the torch');
});

check('M13 layers: NightFogLayer fogWall stacks extra thickness; SignatureNightLayer draws in CSS pixels', () => {
  // Fog-wall adds another 22% on top of the M10 boost; omitted fogWall keeps the pre-M13 look.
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
  const drawFog = ({ fogBoost = () => false, fogWall = undefined } = {}) => {
    const { ctx, ops } = makeCtx();
    const layer = createNightFogLayer({
      session: { activeLocationKey: 'Overworld', activeLocation: loc },
      world: { clock: 1320 }, state: { drift: 0 }, camera, isDarkLocation: () => false,
      fogBoost, ...(fogWall !== undefined ? { fogWall } : {}),
    });
    layer.draw(ctx, eng);
    return maxAlpha(ops);
  };
  const boosted = drawFog({ fogBoost: () => true });
  const walled = drawFog({ fogBoost: () => true, fogWall: () => true });
  assert.ok(walled > boosted * 1.15, `fog-wall beats fog night (${walled.toFixed(3)} vs ${boosted.toFixed(3)})`);
  assert.ok(Math.abs(walled / boosted - 1.22) < 0.08, 'about 22% thicker (alpha clamp may trim)');
  assert.equal(drawFog({ fogBoost: () => true, fogWall: undefined }), boosted, 'omitted fogWall unchanged');
  assert.equal(drawFog({ fogBoost: () => true, fogWall: () => false }), boosted);
  // SignatureNightLayer: CSS-pixel contract via beginHud + view.scale.
  const calls = { setTransform: [], arcs: [], fillRects: [], translates: [] };
  let tx = 0; let ty = 0; const stack = [];
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() { stack.push([tx, ty]); }, restore() { [tx, ty] = stack.pop() ?? [0, 0]; },
    setTransform(...a) { calls.setTransform.push(a); tx = 0; ty = 0; },
    translate(x, y) { tx += x; ty += y; calls.translates.push([x, y]); },
    scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    arc(x, y, r) { calls.arcs.push({ x: x + tx, y: y + ty, r }); },
    fill() {}, stroke() {}, fillRect(...a) { calls.fillRects.push(a); }, strokeRect() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const state = {
    screen: 'playing', drift: 1, railWatcher: null, lightningFlash: 0.9,
    watcherWhisperMs: 0, watcherFlinchMs: 0, relicClaimed: false,
  };
  const session = {
    activeLocationKey: 'UndergroundMine13',
    activeLocation: { tileSize: 64, mineLevel: 13, isOutdoors: false, characters: [] },
  };
  const layer = createSignatureNightLayer({
    session, world: session.activeLocation, state,
    camera: { worldToLogical: (x, y) => ({ x: x / 64, y: y / 64 }) },
    fogWall: () => false,
  });
  assert.equal(layer.id, 'signature-night');
  assert.equal(layer.target, 'ui');
  assert.equal(layer.order, 24);
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932, logicalWidth: 172, logicalHeight: 372.8 } });
  assert.deepEqual(calls.setTransform[0], [2, 0, 0, 2, 0, 0], 'native UI dpr transform');
  // Storm lightning flash fills the full CSS viewport.
  assert.ok(calls.fillRects.some(([x, y, w, h]) => x === 0 && y === 0 && w === 430 && h === 932));
  // Relic halo at tile (12.5, 11.5) -> logical*scale = (12.5*2.5=31.25, 11.5*2.5=28.75), radius > 20 CSS px.
  const halo = calls.arcs.find((a) => Math.abs(a.x - 31.25) < 1e-6 && Math.abs(a.y - 28.75) < 1e-6);
  assert.ok(halo != null && halo.r > 20, `relic halo centred/scaled in CSS px (${JSON.stringify(halo)})`);
  // Claimed relic hides the halo.
  state.relicClaimed = true;
  calls.arcs.length = 0;
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.equal(calls.arcs.length, 0, 'claimed relic draws no halo');
  // Title screen draws nothing.
  state.screen = 'title';
  const before = calls.setTransform.length;
  layer.draw(ctx, { view: { scale: 2.5, dpr: 2, cssWidth: 430, cssHeight: 932 } });
  assert.equal(calls.setTransform.length, before, 'title skip before beginHud');
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
