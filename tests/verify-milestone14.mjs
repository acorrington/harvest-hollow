/**
 * verify-milestone14.mjs — M14 "Combat Feel" checks (Q-190).
 *
 *   - Dodge-step: cost/cooldown/i-frame constants, readiness gates, direction/fallback/diagonal
 *     normalization and speed maths.
 *   - Weapon rhythm: default + three tier profiles (arcs/reach/tempo), tier-to-rhythm lookup,
 *     reach-scaled swing rectangles, and the resolver's reachScale pass-through/area report.
 *   - Swing feedback: miss / resist / hit / kill outcomes -> hitstop, shake, flash, haptic, impact
 *     burst counts and rhythm propagation.
 *   - Lantern bash: front-arc target selection (range + 80° half-angle cone, dead/non-monsters
 *     ignored, distance order), and the no-kill/no-damage contract constants.
 *   - Readability math: off-screen edge indicators, bell ripple expansion, facing angles.
 *   - Touch swing buffer: 260 ms arming, burn-down while busy, firing once free, expiry.
 *   - Haptics: every event kind has a positive pattern; unknown kinds answer null.
 *   - CombatFeelLayer CSS-pixel contract: recording-context test that the native `ui` buffer gets
 *     `beginHud` + `view.scale`-multiplied points/radii and CSS viewport edge clamping.
 *
 * Headless and DOM-free: no real DOM, no engine, no session.
 */

import assert from 'node:assert/strict';
import {
  DODGE, dodgeReadiness, dodgePlan, dodgeInvincibilityState,
  WEAPON_RHYTHMS, weaponRhythmFor, reachScaledArea,
  HITSTOP_MS, swingFeedbackFor,
  LANTERN_BASH, lanternBashTargets,
  edgeIndicatorFor, BELL_RIPPLE_MS, bellRippleState, facingAngle,
  TOUCH_SWING_BUFFER_MS, swingBufferAfterPress, swingBufferStep,
  HAPTIC_PATTERNS, hapticPattern,
} from '../js/combat/combatFeel.js';
import { createSword, SWORD_TIERS, SWORD_TIER_ORDER } from '../js/tools/swordTiers.js';
import { MeleeWeapon } from '../js/tools/MeleeWeapon.js';
import { resolveMonsterSwing } from '../js/combat/combatResolver.js';
import { createRandomFromSeeds } from '../js/random.js';
import { createCombatFeelLayer } from '../games/harvest-hollow/render/CombatFeelLayer.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('M14 dodge-step: constants, readiness gates and direction/normalization plan', () => {
  assert.deepEqual(DODGE, {
    staminaCost: 12,
    distanceTiles: 2.25,
    durationMs: 180,
    cooldownMs: 420,
    invulnerableMs: 200,
  });
  assert.equal(Object.isFrozen(DODGE), true);
  // Readiness gate order: busy -> cooldown -> exhausted -> tired -> ready.
  assert.deepEqual(dodgeReadiness({ stamina: 100, usingTool: true }), { ok: false, reason: 'busy' });
  assert.deepEqual(dodgeReadiness({ stamina: 100, cooldownMs: 10 }), { ok: false, reason: 'cooldown' });
  assert.deepEqual(dodgeReadiness({ stamina: 100, exhausted: true }), { ok: false, reason: 'exhausted' });
  assert.deepEqual(dodgeReadiness({ stamina: 11.99 }), { ok: false, reason: 'tired' });
  assert.deepEqual(dodgeReadiness({ stamina: 12 }), { ok: true, reason: null });
  // Busy wins over cooldown/exhausted/tired (first gate in the list).
  assert.equal(dodgeReadiness({ stamina: 0, exhausted: true, cooldownMs: 5, usingTool: true }).reason, 'busy');
  // Direction from keys: right, left, up, down.
  const right = dodgePlan({ right: true, facingDirection: 2, stamina: 50 });
  assert.equal(right.ok, true);
  assert.equal(right.dx, 1);
  assert.equal(right.dy, 0);
  assert.equal(right.vx, (2.25 * 64) / 0.18);
  assert.equal(right.vy, 0);
  assert.equal(right.distancePx, 144);
  assert.equal(right.durationMs, 180);
  assert.equal(right.staminaCost, 12);
  assert.equal(right.invulnerableMs, 200);
  assert.equal(right.cooldownMs, 420);
  assert.equal(right.facingDirection, 1);
  assert.equal(dodgePlan({ left: true, stamina: 50 }).dx, -1);
  assert.equal(dodgePlan({ left: true, stamina: 50 }).facingDirection, 3);
  assert.equal(dodgePlan({ up: true, stamina: 50 }).dy, -1);
  assert.equal(dodgePlan({ up: true, stamina: 50 }).facingDirection, 0);
  assert.equal(dodgePlan({ down: true, stamina: 50 }).facingDirection, 2);
  // Diagonal is normalized to a unit vector; dominant x faces right.
  const diag = dodgePlan({ up: true, right: true, stamina: 50 });
  assert.ok(Math.abs(diag.dx - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(diag.dy + Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(diag.vx - diag.vy * -1) < 0.001);
  assert.ok(Math.abs(Math.hypot(diag.dx, diag.dy) - 1) < 1e-9);
  assert.equal(diag.facingDirection, 1);
  // No keys: fall back to facing.
  for (const [facing, dx, dy] of [[0, 0, -1], [1, 1, 0], [2, 0, 1], [3, -1, 0]]) {
    const p = dodgePlan({ facingDirection: facing, stamina: 50 });
    assert.equal(p.dx, dx);
    assert.equal(p.dy, dy);
    assert.equal(p.facingDirection, facing);
  }
  // Custom tile size scales distance/speed proportionally.
  const small = dodgePlan({ right: true, stamina: 50, tileSize: 16 });
  assert.equal(small.distancePx, 36);
  assert.equal(small.vx, 200);
  // Refusals carry only ok/reason (no velocity/distance fields).
  const refused = dodgePlan({ right: true, stamina: 5 });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'tired');
  assert.equal(refused.vx, undefined);
  assert.equal(refused.durationMs, undefined);
  // Post-damage i-frames are never shortened by a dodge (M14 review blocker 3): a 1,200 ms
  // window with 1,000 ms left keeps 1,200/200 untouched; a nearly-expired window tops up to 200.
  assert.deepEqual(
    dodgeInvincibilityState({ temporarilyInvincible: true, timerMs: 200, durationMs: 1200, invulnerableMs: 200 }),
    { temporarilyInvincible: true, timerMs: 200, durationMs: 1200 },
  );
  assert.deepEqual(
    dodgeInvincibilityState({ temporarilyInvincible: true, timerMs: 1100, durationMs: 1200, invulnerableMs: 200 }),
    { temporarilyInvincible: true, timerMs: 0, durationMs: 200 },
  );
  assert.deepEqual(
    dodgeInvincibilityState({ temporarilyInvincible: false, timerMs: 0, durationMs: 0, invulnerableMs: 200 }),
    { temporarilyInvincible: true, timerMs: 0, durationMs: 200 },
  );
  assert.deepEqual(
    dodgeInvincibilityState({ temporarilyInvincible: true, timerMs: 0, durationMs: 200, invulnerableMs: 200 }),
    { temporarilyInvincible: true, timerMs: 0, durationMs: 200 },
  );
  assert.deepEqual(
    dodgeInvincibilityState({ temporarilyInvincible: true, timerMs: 50, durationMs: 1200, invulnerableMs: 0 }),
    { temporarilyInvincible: true, timerMs: 50, durationMs: 1200 },
  );
});

check('M14 weapon rhythm: four distinct arcs/reaches/tempos, tier lookup and reach-scaled swing areas', () => {
  assert.deepEqual(Object.keys(WEAPON_RHYTHMS), ['default', 'rusty', 'steel', 'warded']);
  assert.equal(Object.isFrozen(WEAPON_RHYTHMS), true);
  for (const r of Object.values(WEAPON_RHYTHMS)) {
    assert.equal(Object.isFrozen(r), true);
    assert.ok(r.label.length > 2);
    assert.ok(r.arc.length > 1);
    assert.ok(r.reach >= 1);
    assert.ok(r.swingMs > 0);
    assert.ok(r.arcSpan >= 90 && r.arcSpan <= 180);
    assert.match(r.color, /^#[0-9a-f]{6}$/i);
  }
  // Distinct arcs + reaches + tempos across the sword ladder.
  assert.equal(WEAPON_RHYTHMS.rusty.arc, 'wide');
  assert.equal(WEAPON_RHYTHMS.steel.arc, 'sweep');
  assert.equal(WEAPON_RHYTHMS.warded.arc, 'crescent');
  assert.equal(new Set(SWORD_TIER_ORDER.map((id) => WEAPON_RHYTHMS[id].arc)).size, 3);
  assert.equal(WEAPON_RHYTHMS.default.reach, 1.0, 'default keeps the source reach exactly');
  assert.equal(WEAPON_RHYTHMS.rusty.reach, 1.0);
  assert.equal(WEAPON_RHYTHMS.steel.reach, 1.15);
  assert.equal(WEAPON_RHYTHMS.warded.reach, 1.3);
  assert.ok(WEAPON_RHYTHMS.warded.swingMs < WEAPON_RHYTHMS.steel.swingMs);
  assert.ok(WEAPON_RHYTHMS.steel.swingMs < WEAPON_RHYTHMS.rusty.swingMs);
  assert.ok(WEAPON_RHYTHMS.rusty.arcSpan > WEAPON_RHYTHMS.steel.arcSpan);
  // Tier lookup: createSword tiers map to their rhythm; untiered/default weapons -> default.
  for (const tier of SWORD_TIER_ORDER) {
    const sword = createSword(tier);
    assert.equal(weaponRhythmFor(sword), WEAPON_RHYTHMS[tier], `${tier} tier sword`);
    assert.equal(sword.tierId, tier);
    assert.equal(SWORD_TIERS[tier].damage, sword.minDamage);
  }
  assert.equal(weaponRhythmFor(new MeleeWeapon()), WEAPON_RHYTHMS.default);
  assert.equal(weaponRhythmFor(null), WEAPON_RHYTHMS.default);
  assert.equal(weaponRhythmFor({ tierId: 'no-such-tier' }), WEAPON_RHYTHMS.default);
  // Reach scaling: 1.0 returns the same rectangle object; >1 grows by round((reach-1)*tile/2) per side.
  const rect = { x: 56, y: -32, width: 64, height: 64 };
  assert.equal(reachScaledArea(rect, 64, 1), rect);
  assert.equal(reachScaledArea(rect, 64, 0.5), rect);
  assert.deepEqual(reachScaledArea(rect, 64, 1.15), { x: 51, y: -37, width: 74, height: 74 });
  assert.deepEqual(reachScaledArea(rect, 64, 1.3), { x: 46, y: -42, width: 84, height: 84 });
  assert.deepEqual(reachScaledArea(rect, 16, 1.3), { x: 54, y: -34, width: 68, height: 68 });
  assert.equal(reachScaledArea(null, 64, 1.3), null);
  // The resolver passes reachScale into the recorded area + damageMonster's rectangle, and the
  // default (no option / reachScale 1) keeps the exact base rectangle.
  const makeWho = () => ({
    getBoundingBox: () => ({ x: 8, y: 16, width: 48, height: 32 }),
    currentAnimationIndex: -1,
    currentLocation: { tileSize: 64 },
    standingPixel: { x: 32, y: 32 },
    luckLevel: 0,
    attack: 0,
    facingDirection: 1,
  });
  const makeLoc = () => {
    const seen = [];
    return {
      tileSize: 64,
      game1Random: createRandomFromSeeds(0),
      spawnObjectDebris() {},
      damageMonster(area) { seen.push(area); return false; },
      seen,
    };
  };
  const who = makeWho();
  const baseWeapon = new MeleeWeapon({ game1Random: createRandomFromSeeds(0) });
  const baseArea = baseWeapon.getAreaOfEffect(120, 32, 1, who.getBoundingBox(), -1, 64).area;
  const locDefault = makeLoc();
  const reportDefault = resolveMonsterSwing(locDefault, baseWeapon, who, { x: 120, y: 32, facingDirection: 1 });
  assert.deepEqual(locDefault.seen[0], baseArea, 'default reach sends the source rectangle unchanged');
  assert.deepEqual(reportDefault.area, baseArea);
  const steelLoc = makeLoc();
  const steel = createSword('steel');
  const steelReport = resolveMonsterSwing(steelLoc, steel, who, {
    x: 120, y: 32, facingDirection: 1, reachScale: WEAPON_RHYTHMS.steel.reach,
  });
  const expectedSteel = reachScaledArea(baseArea, 64, 1.15);
  assert.deepEqual(steelLoc.seen[0], expectedSteel, 'steel reach expands the swept rectangle');
  assert.deepEqual(steelReport.area, expectedSteel, 'report.area carries the expanded rectangle');
  assert.equal(steelReport.area.width, baseArea.width + 10);
  assert.equal(steelReport.area.height, baseArea.height + 10);
  const wardedLoc = makeLoc();
  const wardedReport = resolveMonsterSwing(wardedLoc, createSword('warded'), who, {
    x: 120, y: 32, facingDirection: 1, reachScale: WEAPON_RHYTHMS.warded.reach,
  });
  assert.equal(wardedReport.area.width, baseArea.width + 20);
});

check('M14 swing feedback: miss / resist / hit / kill map to hitstop, screen punch, flash, haptics and impact bursts', () => {
  const miss = swingFeedbackFor({ hits: [], dealt: 0, killed: [], resisted: [] });
  assert.equal(miss.kind, 'miss');
  assert.equal(miss.hitstopMs, HITSTOP_MS.miss);
  assert.equal(miss.hitstopMs, 0);
  assert.equal(miss.shake, 0.12);
  assert.equal(miss.flash, 0);
  assert.equal(miss.haptic, 'miss');
  assert.equal(miss.impactCount, 0);
  assert.equal(miss.knockedBack, false);
  assert.equal(swingFeedbackFor(null).kind, 'miss');
  const resist = swingFeedbackFor({
    hits: [{ monster: {}, dealt: 0, resisted: true, knockedBack: true, missed: false }],
    dealt: 0, killed: [], resisted: [{}],
  });
  assert.equal(resist.kind, 'resist');
  assert.equal(resist.hitstopMs, 26);
  assert.equal(resist.shake, 0.55);
  assert.equal(resist.flash, 0.25);
  assert.equal(resist.haptic, 'resist');
  assert.equal(resist.impactCount, 0);
  assert.equal(resist.knockedBack, true);
  const hit = swingFeedbackFor({
    hits: [{ monster: {}, dealt: 15, resisted: false, knockedBack: true, missed: false }],
    dealt: 15, killed: [], resisted: [],
  }, WEAPON_RHYTHMS.steel);
  assert.equal(hit.kind, 'hit');
  assert.equal(hit.hitstopMs, 42);
  assert.ok(Math.abs(hit.shake - 1.2) < 1e-9);
  assert.equal(hit.flash, 0.45);
  assert.equal(hit.haptic, 'hit');
  assert.equal(hit.impactCount, 6);
  assert.equal(hit.impactSpeed, 42);
  assert.equal(hit.landed, 1);
  assert.equal(hit.knockedBack, true);
  assert.equal(hit.rhythmId, 'steel');
  assert.equal(hit.arc, 'sweep');
  assert.equal(hit.reach, 1.15);
  assert.equal(hit.swingMs, 250);
  // Two landed hits shake a little harder (cap +0.5) and still count both.
  const multi = swingFeedbackFor({
    hits: [
      { monster: {}, dealt: 10, knockedBack: true },
      { monster: {}, dealt: 10, knockedBack: true },
    ],
    dealt: 20, killed: [], resisted: [],
  });
  assert.equal(multi.landed, 2);
  assert.equal(multi.hitCount, 2);
  assert.ok(Math.abs(multi.shake - 1.3) < 1e-9);
  const kill = swingFeedbackFor({
    hits: [{ monster: {}, dealt: 30, killed: true, knockedBack: true }],
    dealt: 30, killed: [{}], resisted: [],
  }, WEAPON_RHYTHMS.warded);
  assert.equal(kill.kind, 'kill');
  assert.equal(kill.hitstopMs, 78);
  assert.equal(kill.shake, 1.9);
  assert.equal(kill.flash, 0.75);
  assert.equal(kill.haptic, 'kill');
  assert.equal(kill.impactCount, 12);
  assert.equal(kill.impactSpeed, 58);
  assert.equal(kill.kills, 1);
  assert.equal(kill.dealt, 30);
  assert.equal(kill.rhythmId, 'warded');
  assert.equal(HITSTOP_MS.kill > HITSTOP_MS.hit && HITSTOP_MS.hit > HITSTOP_MS.resisted, true);
});

check('M14 lantern bash: front-arc cone target selection, no damage, distance ordering and tuning', () => {
  assert.equal(Object.isFrozen(LANTERN_BASH), true);
  assert.deepEqual({ ...LANTERN_BASH }, {
    rangeTiles: 2.2, halfAngleDeg: 80, knockback: 11, slideMs: 180, stunMs: 900, cooldownMs: 650,
    fuelCost: 1, hitstopMs: 22, shake: 0.75,
  });
  const mk = (id, tx, ty, extra = {}) => ({
    id, isMonster: true, health: 50, tilePoint: { x: tx, y: ty }, ...extra,
  });
  const player = { tilePoint: { x: 10, y: 10 }, position: { x: 640, y: 640 } };
  const near = mk('near', 11, 10);
  const diag = mk('diag', 11, 11);
  const farIn = mk('farIn', 12, 10);
  const outOfRange = mk('outOfRange', 13, 10);
  const behind = mk('behind', 9, 10);
  const side = mk('side', 10, 12); // outside the 80° half-angle cone (dot 0 < cos 80°)
  const dead = mk('dead', 11, 10, { health: 0 });
  const npc = { id: 'npc', isMonster: false, health: 50, tilePoint: { x: 11, y: 10 } };
  const monsters = [farIn, side, near, behind, outOfRange, dead, npc, diag];
  const hits = lanternBashTargets({ player, monsters, facingDirection: 1 });
  assert.deepEqual(hits.map((h) => h.monster.id), ['near', 'diag', 'farIn'], 'distance order, cone + range + live-only');
  assert.ok(Math.abs(hits[0].distance - 1) < 1e-9);
  assert.ok(Math.abs(hits[1].distance - Math.SQRT2) < 1e-9);
  assert.ok(Math.abs(hits[2].distance - 2) < 1e-9);
  assert.deepEqual([hits[0].dx, hits[0].dy], [1, 0]);
  assert.ok(Math.abs(hits[1].dx - Math.SQRT1_2) < 1e-9);
  // Pure: live monsters' health and positions untouched (the dead one stays 0).
  for (const m of monsters) if (m.health !== undefined) assert.equal(m.health, m === dead ? 0 : 50);
  assert.deepEqual(near.tilePoint, { x: 11, y: 10 });
  // Cone depends on facing: facing down now catches `side` (10,12) and diag/farIn? dx=0,dy=2 -> in.
  const downHits = lanternBashTargets({ player, monsters: [side, near, diag], facingDirection: 2 });
  assert.deepEqual(downHits.map((h) => h.monster.id), ['diag', 'side']);
  // Facing left catches the behind monster.
  const leftHits = lanternBashTargets({ player, monsters: [behind, near], facingDirection: 3 });
  assert.deepEqual(leftHits.map((h) => h.monster.id), ['behind']);
  // A monster on the farmer's own tile is always caught (distance 0).
  const onTop = mk('onTop', 10, 10);
  assert.deepEqual(
    lanternBashTargets({ player, monsters: [onTop], facingDirection: 0 }).map((h) => h.monster.id),
    ['onTop'],
  );
  // Range boundary: exactly 2.2 tiles is in, 2.21 is out.
  assert.equal(lanternBashTargets({ player, monsters: [mk('edge', 12.2, 10)], facingDirection: 1 }).length, 1);
  assert.equal(lanternBashTargets({ player, monsters: [mk('over', 12.21, 10)], facingDirection: 1 }).length, 0);
  // Position fallback when tilePoint is absent (pixels / 64).
  const pixelMonster = { isMonster: true, health: 10, position: { x: 11 * 64, y: 10 * 64 } };
  assert.equal(lanternBashTargets({ player, monsters: [pixelMonster], facingDirection: 1 }).length, 1);
  // Empty / invalid input is safe.
  assert.deepEqual(lanternBashTargets({ player, monsters: [], facingDirection: 1 }), []);
  assert.deepEqual(lanternBashTargets({ player: null, monsters: [near], facingDirection: 1 }), []);
});

check('M14 readability math: edge indicators, bell ripples and facing angles', () => {
  // Inside the inset viewport: unchanged, edge null.
  const inside = edgeIndicatorFor({ x: 200, y: 300, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.deepEqual(inside, { inside: true, x: 200, y: 300, dirX: 0, dirY: 0, edge: null });
  // Far right -> clamped to right edge (x = 430 - 20), pointing east.
  const right = edgeIndicatorFor({ x: 1000, y: 466, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.equal(right.inside, false);
  assert.equal(right.edge, 'right');
  assert.ok(Math.abs(right.x - 410) < 1e-9);
  assert.ok(right.dirX > 0.99);
  assert.ok(Math.abs(Math.hypot(right.dirX, right.dirY) - 1) < 1e-9);
  assert.ok(right.y >= 20 && right.y <= 912);
  // Far left / top / bottom.
  const left = edgeIndicatorFor({ x: -500, y: 466, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.equal(left.edge, 'left');
  assert.ok(Math.abs(left.x - 20) < 1e-9);
  assert.ok(left.dirX < -0.99);
  const top = edgeIndicatorFor({ x: 215, y: -300, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.equal(top.edge, 'top');
  assert.ok(Math.abs(top.y - 20) < 1e-9);
  assert.ok(top.dirY < -0.99);
  const bottom = edgeIndicatorFor({ x: 215, y: 2000, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.equal(bottom.edge, 'bottom');
  assert.ok(Math.abs(bottom.y - 912) < 1e-9);
  assert.ok(bottom.dirY > 0.99);
  // Corner target: direction unit length and point on the inset rectangle boundary.
  const corner = edgeIndicatorFor({ x: 900, y: 1500, viewWidth: 430, viewHeight: 932, margin: 20 });
  assert.equal(corner.inside, false);
  assert.ok(['right', 'bottom'].includes(corner.edge));
  assert.ok(Math.abs(Math.hypot(corner.dirX, corner.dirY) - 1) < 1e-9);
  assert.ok(corner.x >= 20 && corner.x <= 410 && corner.y >= 20 && corner.y <= 912);
  // Zero-size / NaN safety.
  const tiny = edgeIndicatorFor({ x: 1, y: 1, viewWidth: 0, viewHeight: 0, margin: 20 });
  assert.equal(typeof tiny.inside, 'boolean');
  assert.equal(typeof tiny.x, 'number');
  // Bell ripple: inactive past the window; rings expand with progress and fade.
  assert.equal(BELL_RIPPLE_MS, 950);
  assert.deepEqual(bellRippleState(0), { active: false, progress: 0, rings: [] });
  assert.deepEqual(bellRippleState(-5), { active: false, progress: 0, rings: [] });
  assert.deepEqual(bellRippleState(NaN), { active: false, progress: 0, rings: [] });
  const early = bellRippleState(950, 950);
  assert.equal(early.active, true);
  assert.equal(early.progress, 0);
  assert.equal(early.rings.length, 0);
  const mid = bellRippleState(475, 950);
  assert.equal(mid.active, true);
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-9);
  assert.equal(mid.rings.length, 3);
  for (const ring of mid.rings) {
    assert.ok(ring.radius > 0 && ring.alpha > 0 && ring.alpha <= 0.55 && ring.width > 0);
  }
  assert.ok(mid.rings[0].radius > mid.rings[1].radius && mid.rings[1].radius > mid.rings[2].radius);
  assert.ok(mid.rings[0].alpha < mid.rings[2].alpha, 'outermost ring is the faintest');
  const later = bellRippleState(100, 950);
  assert.ok(later.progress > mid.progress);
  assert.ok(later.rings[0].radius > mid.rings[0].radius, 'rings expand outward as time passes');
  assert.ok(later.rings[0].alpha < mid.rings[0].alpha, 'rings fade as they expand');
  // Facing angles: up / right / down / left.
  assert.equal(facingAngle(0), -Math.PI / 2);
  assert.equal(facingAngle(1), 0);
  assert.equal(facingAngle(2), Math.PI / 2);
  assert.equal(facingAngle(3), Math.PI);
});

check('M14 touch swing buffer: 260 ms arming while busy, burn-down, fire-once when free and expiry', () => {
  assert.equal(TOUCH_SWING_BUFFER_MS, 260);
  // A tap while busy arms the buffer (260 ms); a tap while free leaves it unchanged.
  assert.equal(swingBufferAfterPress({ bufferMs: 0, pressedNow: true, busy: true }), 260);
  assert.equal(swingBufferAfterPress({ bufferMs: 40, pressedNow: true, busy: true }), 260);
  assert.equal(swingBufferAfterPress({ bufferMs: 40, pressedNow: true, busy: false }), 40);
  assert.equal(swingBufferAfterPress({ bufferMs: 40, pressedNow: false, busy: true }), 40);
  assert.equal(swingBufferAfterPress({ bufferMs: -5, pressedNow: false, busy: true }), 0);
  // While busy the buffer burns down by dtMs and never fires.
  let buf = swingBufferAfterPress({ pressedNow: true, busy: true });
  let step = swingBufferStep({ bufferMs: buf, busy: true, dtMs: 100 });
  assert.deepEqual(step, { fire: false, bufferMs: 160 });
  buf = step.bufferMs;
  step = swingBufferStep({ bufferMs: buf, busy: true, dtMs: 200 });
  assert.deepEqual(step, { fire: false, bufferMs: 0 }, 'expires while the hand is still busy');
  assert.deepEqual(swingBufferStep({ bufferMs: 0, busy: false, dtMs: 16 }), { fire: false, bufferMs: 0 });
  // Once free with time left, the buffered tap fires exactly once and clears.
  buf = 260;
  const fired = swingBufferStep({ bufferMs: buf, busy: false, dtMs: 16 });
  assert.deepEqual(fired, { fire: true, bufferMs: 0 });
  assert.deepEqual(swingBufferStep({ bufferMs: fired.bufferMs, busy: false, dtMs: 16 }), { fire: false, bufferMs: 0 });
  // Sequence: tap during a 3-frame swing -> ~210 ms left -> release -> fires.
  buf = 0;
  buf = swingBufferAfterPress({ bufferMs: buf, pressedNow: true, busy: true });
  for (let i = 0; i < 3; i++) {
    const s = swingBufferStep({ bufferMs: buf, busy: true, dtMs: 1000 / 60 });
    assert.equal(s.fire, false);
    buf = s.bufferMs;
  }
  assert.ok(buf > 200 && buf < 215);
  assert.deepEqual(swingBufferStep({ bufferMs: buf, busy: false, dtMs: 1000 / 60 }), { fire: true, bufferMs: 0 });
  // A second tap during the busy window refreshes the full 260 ms.
  assert.equal(swingBufferAfterPress({ bufferMs: 20, pressedNow: true, busy: true }), 260);
});

check('M14 haptics: hit / kill / resist / miss / nearMiss / hurt / blocked / repelled / dodge patterns', () => {
  assert.deepEqual([...HAPTIC_PATTERNS.hit], [18]);
  assert.deepEqual([...HAPTIC_PATTERNS.kill], [26, 18, 40]);
  assert.deepEqual([...HAPTIC_PATTERNS.resist], [10]);
  assert.deepEqual([...HAPTIC_PATTERNS.miss], [6]);
  assert.deepEqual([...HAPTIC_PATTERNS.nearMiss], [14, 40, 12]);
  assert.deepEqual([...HAPTIC_PATTERNS.hurt], [32]);
  assert.deepEqual([...HAPTIC_PATTERNS.repelled], [14]);
  assert.deepEqual([...HAPTIC_PATTERNS.blocked], [8]);
  assert.deepEqual([...HAPTIC_PATTERNS.dodge], [8]);
  for (const [kind, pattern] of Object.entries(HAPTIC_PATTERNS)) {
    assert.ok(Object.isFrozen(pattern), `${kind} pattern frozen`);
    assert.ok(pattern.length > 0, `${kind} non-empty`);
    for (const ms of pattern) assert.ok(Number.isInteger(ms) && ms > 0, `${kind} ms positive`);
    assert.equal(hapticPattern(kind), pattern);
  }
  assert.equal(hapticPattern('no-such-kind'), null);
  assert.equal(hapticPattern('toString'), null, 'prototype keys do not leak through');
  assert.equal(hapticPattern(null), null);
  assert.equal(hapticPattern(undefined), null);
});

check('M14 CombatFeelLayer: draws in CSS pixels on the native UI buffer (view.scale applied to logical points and ART_TILE)', () => {
  const calls = { setTransform: [], translate: [], arcs: [], fillRects: [], strokes: 0, fills: 0 };
  // Track the translation stack so arc centres are recorded in final CSS coordinates.
  let tx = 0;
  let ty = 0;
  const stack = [];
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() { stack.push([tx, ty]); },
    restore() { [tx, ty] = stack.pop() ?? [0, 0]; },
    setTransform(...a) { calls.setTransform.push(a); tx = 0; ty = 0; },
    translate(x, y) { tx += x; ty += y; calls.translate.push([x, y]); },
    rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    setLineDash() {},
    arc(x, y, r, s, e) { calls.arcs.push({ x: x + tx, y: y + ty, r, s, e }); },
    stroke() { calls.strokes += 1; }, fill() { calls.fills += 1; },
    fillRect(...a) { calls.fillRects.push(a); },
    strokeRect() {},
  };
  const scale = 2.5;
  const dpr = 2;
  const state = {
    screen: 'playing', drift: 1.2, railWatcher: null,
    swingFx: { ms: 100, totalMs: 250, dir: 1, rhythmId: 'steel', arc: 'sweep', span: 135, reach: 1.15, color: '#bfe2f4', kind: 'hit' },
    lanternBashFx: { ms: 100, totalMs: 260, dir: 1 },
    hitFlash: 0.5,
    bellRippleMs: 500, bellRippleTotalMs: 950,
    dodgeMs: 90, dodgeTotalMs: 180, dodgeVx: 800, dodgeVy: 0,
  };
  const player = { standingPixel: { x: 2000, y: 3000 } };
  const wailer = {
    isMonster: true, health: 100, archetype: 'wailer', wailing: true, wailPulse: 0.6,
    wailRadiusTiles: 5, position: { x: 2000, y: 3400 }, tilePoint: { x: 50, y: 85 },
  };
  const offscreen = {
    isMonster: true, health: 10, archetype: 'blightCrawler', wailing: false,
    position: { x: 10000, y: 3000 }, tilePoint: { x: 250, y: 75 },
  };
  const session = { activeLocation: { tileSize: 64, characters: [wailer, offscreen] } };
  const camera = { worldToLogical: (x, y) => ({ x: x / 40, y: y / 40 }) };
  const layer = createCombatFeelLayer({ state, player, session, camera, world: session.activeLocation });
  assert.equal(layer.id, 'combat-feel');
  assert.equal(layer.target, 'ui');
  assert.equal(layer.order, 28);
  layer.draw(ctx, { view: { scale, dpr, cssWidth: 430, cssHeight: 932, logicalWidth: 430 / scale, logicalHeight: 932 / scale } });
  // beginHud pins the native UI surface to dpr (CSS-pixel layout).
  assert.deepEqual(calls.setTransform[0], [dpr, 0, 0, dpr, 0, 0]);
  // Player CSS = logical (50, 75) * scale = (125, 187.5).
  const pcX = 125;
  const pcY = 187.5;
  // Swing arc radius = (0.55 + 0.55*1.15) * ART_TILE(16) * scale(2.5) = 47.3 CSS px (not 18.9).
  const swingArc = calls.arcs.find((a) => Math.abs(a.x - pcX) < 1e-6 && Math.abs(a.y - pcY) < 1e-6
    && a.r > 45 && a.r < 50);
  assert.ok(swingArc != null, 'swing arc uses the CSS-scaled radius around the farmer');
  // Lantern-bash ring radius = (0.7 + progress*1.7)*16*2.5 around the same CSS point.
  assert.ok(calls.arcs.some((a) => Math.abs(a.x - pcX) < 1e-6 && Math.abs(a.y - pcY) < 1e-6 && a.r > 25 && a.r < 100),
    'lantern-bash shockwave centred on the farmer in CSS px');
  // Wailer wail radius ring = 5 tiles * 16 * 2.5 = 200 CSS px around the Wailer's CSS centre
  // (2032/40*2.5 = 127, 3432/40*2.5 = 214.5) — not the unscaled logical 80 px / top-left corner.
  const wailRing = calls.arcs.find((a) => Math.abs(a.x - 127) < 1e-6 && Math.abs(a.y - 214.5) < 1e-6
    && Math.abs(a.r - 200) < 1e-6);
  assert.ok(wailRing != null, 'Wailer wail-radius ring is scaled to CSS pixels');
  // Bell ripple rings sit at top-centre CSS (215, 64) with CSS-scaled radii (> 14 logical).
  assert.ok(calls.arcs.some((a) => Math.abs(a.x - 215) < 1e-6 && Math.abs(a.y - 64) < 1e-6 && a.r > 15),
    'bell ripple anchored to CSS top-centre');
  // Off-screen threat chevron is translated to the CSS inset right edge (430 - 22 = 408), not the
  // logical viewport edge (160 - 22 = 138).
  assert.ok(calls.translate.some(([x, y]) => Math.abs(x - 408) < 1e-6 && y > 20 && y < 912),
    `edge chevron clamped to CSS right edge; translates=${JSON.stringify(calls.translate)}`);
  // Hit flash washes the full CSS viewport.
  assert.ok(calls.fillRects.some(([x, y, w, h]) => x === 0 && y === 0 && w === 430 && h === 932),
    'hit flash covers the full CSS viewport');
  // Title screen skips all overlay draws.
  const before = calls.arcs.length;
  state.screen = 'title';
  layer.draw(ctx, { view: { scale, dpr, cssWidth: 430, cssHeight: 932 } });
  assert.equal(calls.arcs.length, before, 'title screen draws nothing');
  assert.equal(calls.setTransform.length, 1, 'title skip happens before beginHud');
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
