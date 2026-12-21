/**
 * combatFeel.js — Milestone 14 (Q-190): the pure combat-feel rules.
 *
 * Headless, stateless decision helpers behind the shell's combat game-feel layer. Nothing here
 * touches the DOM, the engine, the session or a renderer: the shell feeds plain reads and paints
 * the answer (hitstop, screen punch / flash, swing arcs, impact particles, haptics, threat edge
 * markers, bell ripples, dodge plans and the touch swing buffer).
 *
 * What lives here:
 *
 *   - **Dodge-step** ({@link DODGE}, {@link dodgeReadiness}, {@link dodgePlan}): a short 2.25-tile
 *     burst costing 12 stamina on a 420 ms cooldown, with a 200 ms invulnerability window. No
 *     direction key falls back to the facing direction; diagonals are normalized.
 *   - **Weapon rhythm** ({@link WEAPON_RHYTHMS}, {@link weaponRhythmFor}, {@link reachScaledArea}):
 *     distinct arcs/reach/tempo per sword tier. `default` (an untiered `MeleeWeapon`) keeps the
 *     source's exact 1.0 reach so every pre-M14 combat pin is unchanged; Rusty is a slow wide arc,
 *     Steel a longer sweep (1.15 tiles), Warded the longest crescent (1.3 tiles) and fastest.
 *   - **Swing feedback** ({@link swingFeedbackFor}, {@link HITSTOP_MS}): turns a combat resolver
 *     report into hitstop ms, screen shake, flash, haptic kind and impact burst counts.
 *   - **Lantern bash** ({@link LANTERN_BASH}, {@link lanternBashTargets}): a front-arc repulsion
 *     that knocks monsters back and stuns them WITHOUT dealing HP damage; it costs one lantern oil
 *     and has its own cooldown.
 *   - **Readability** ({@link edgeIndicatorFor}, {@link bellRippleState}, {@link facingAngle}):
 *     off-screen threat edge math, bell-ripple ring expansion, and facing-to-radians for the arc
 *     and Wailer wind-up arrow overlays.
 *   - **Touch buffer** ({@link TOUCH_SWING_BUFFER_MS}, {@link swingBufferAfterPress},
 *     {@link swingBufferStep}): a sword tap that lands during a swing is remembered for 260 ms and
 *     fires the next swing as soon as the hand is free.
 *   - **Haptics** ({@link HAPTIC_PATTERNS}, {@link hapticPattern}): vibration patterns for hits,
 *     kills, misses / near-misses, hurt, repel and blocked wails.
 *
 * Pinned as Q-190 in `docs/quirks.md`; tests in `tests/verify-milestone14.mjs`.
 *
 * @module combat/combatFeel
 */

/** Dodge-step tuning (M14, Q-190). */
export const DODGE = Object.freeze({
  staminaCost: 12,
  distanceTiles: 2.25,
  durationMs: 180,
  cooldownMs: 420,
  invulnerableMs: 200,
});

/**
 * Is the farmer allowed to dodge right now? Pure gate order: busy swing -> cooldown -> exhausted
 * -> not enough stamina. Answers `{ ok, reason }` (`reason` is null when ok).
 * @param {{ stamina?: number, exhausted?: boolean, usingTool?: boolean, cooldownMs?: number }} [ctx]
 * @returns {{ ok: boolean, reason: 'busy'|'cooldown'|'exhausted'|'tired'|null }}
 */
export function dodgeReadiness({
  stamina = 0, exhausted = false, usingTool = false, cooldownMs = 0,
} = {}) {
  if (usingTool) return { ok: false, reason: 'busy' };
  if (cooldownMs > 0) return { ok: false, reason: 'cooldown' };
  if (exhausted) return { ok: false, reason: 'exhausted' };
  if (!(Number(stamina) >= DODGE.staminaCost)) return { ok: false, reason: 'tired' };
  return { ok: true, reason: null };
}

/**
 * Plans one dodge step from the held direction keys (falling back to facing) and the farmer's
 * stamina/state. Returns null-ish `{ ok: false, reason }` when the dodge is refused.
 *
 * @param {object} [ctx]
 * @param {boolean} [ctx.up=false] @param {boolean} [ctx.down=false]
 * @param {boolean} [ctx.left=false] @param {boolean} [ctx.right=false]
 * @param {number} [ctx.facingDirection=2] 0 up · 1 right · 2 down · 3 left
 * @param {number} [ctx.stamina=0] @param {boolean} [ctx.exhausted=false]
 * @param {boolean} [ctx.usingTool=false] @param {number} [ctx.cooldownMs=0]
 * @param {number} [ctx.tileSize=64] pixels per tile (distance -> speed)
 * @returns {object} on success `{ ok: true, reason: null, dx, dy, vx, vy, distancePx, durationMs,
 *   staminaCost, invulnerableMs, cooldownMs, facingDirection }`; on refusal `{ ok: false, reason }`
 */
export function dodgePlan({
  up = false, down = false, left = false, right = false,
  facingDirection = 2, stamina = 0, exhausted = false, usingTool = false, cooldownMs = 0,
  tileSize = 64,
} = {}) {
  const ready = dodgeReadiness({ stamina, exhausted, usingTool, cooldownMs });
  if (!ready.ok) return { ok: false, reason: ready.reason };
  let dx = (right ? 1 : 0) - (left ? 1 : 0);
  let dy = (down ? 1 : 0) - (up ? 1 : 0);
  if (dx === 0 && dy === 0) {
    if (facingDirection === 0) dy = -1;
    else if (facingDirection === 1) dx = 1;
    else if (facingDirection === 3) dx = -1;
    else dy = 1;
  }
  const length = Math.hypot(dx, dy) || 1;
  dx /= length;
  dy /= length;
  const size = Number(tileSize) > 0 ? Number(tileSize) : 64;
  const distancePx = DODGE.distanceTiles * size;
  const durationMs = DODGE.durationMs;
  const speed = distancePx / (durationMs / 1000); // sim px per second
  const facing = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
  return {
    ok: true,
    reason: null,
    dx,
    dy,
    vx: dx * speed,
    vy: dy * speed,
    distancePx,
    durationMs,
    staminaCost: DODGE.staminaCost,
    invulnerableMs: DODGE.invulnerableMs,
    cooldownMs: DODGE.cooldownMs,
    facingDirection: facing,
  };
}

/**
 * The post-dodge invincibility transition: never shortens a longer running i-frame window (a
 * post-hit 1,200 ms window must survive a dodge); only sets/extending when the remaining duration
 * is below the dodge's `invulnerableMs`.
 *
 * @param {{ temporarilyInvincible?: boolean, timerMs?: number, durationMs?: number,
 *   invulnerableMs?: number }} [ctx]
 * @returns {{ temporarilyInvincible: boolean, timerMs: number, durationMs: number }}
 */
export function dodgeInvincibilityState({
  temporarilyInvincible = false, timerMs = 0, durationMs = 0,
  invulnerableMs = DODGE.invulnerableMs,
} = {}) {
  const timer = Math.max(0, Number.isFinite(timerMs) ? timerMs : 0);
  const duration = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
  const wanted = Math.max(0, Number(invulnerableMs) || 0);
  const remaining = temporarilyInvincible ? Math.max(0, duration - timer) : 0;
  if (remaining >= wanted && temporarilyInvincible) {
    return { temporarilyInvincible: true, timerMs: timer, durationMs: duration };
  }
  return { temporarilyInvincible: wanted > 0, timerMs: 0, durationMs: wanted };
}

/**
 * Per-sword rhythm table. `reach` scales the swing's hitbox and drawn arc; `swingMs` is the
 * drawn arc animation; `arcSpan` is the arc angle in degrees; `color` is the arc colour.
 * @type {Readonly<Record<string, { id: string, label: string, arc: string, reach: number,
 *   swingMs: number, arcSpan: number, color: string }>>}
 */
export const WEAPON_RHYTHMS = Object.freeze({
  default: Object.freeze({
    id: 'default', label: 'Slash', arc: 'slash', reach: 1.0, swingMs: 220, arcSpan: 120, color: '#efe6cf',
  }),
  rusty: Object.freeze({
    id: 'rusty', label: 'Rusty wide arc', arc: 'wide', reach: 1.0, swingMs: 300, arcSpan: 170, color: '#d6a46e',
  }),
  steel: Object.freeze({
    id: 'steel', label: 'Steel sweep', arc: 'sweep', reach: 1.15, swingMs: 250, arcSpan: 135, color: '#bfe2f4',
  }),
  warded: Object.freeze({
    id: 'warded', label: 'Warded crescent', arc: 'crescent', reach: 1.3, swingMs: 210, arcSpan: 150, color: '#ffe89a',
  }),
});

/**
 * The rhythm for a sword instance: its forge tier (`tierId`) when known, else `default` (an
 * untiered M4 `MeleeWeapon`, which keeps the source's exact reach and remains unchanged).
 * @param {object|null|undefined} weapon
 * @returns {Readonly<{ id: string, label: string, arc: string, reach: number, swingMs: number, arcSpan: number, color: string }>}
 */
export function weaponRhythmFor(weapon) {
  const tier = typeof weapon?.tierId === 'string' ? weapon.tierId : null;
  if (tier != null && Object.prototype.hasOwnProperty.call(WEAPON_RHYTHMS, tier)) return WEAPON_RHYTHMS[tier];
  return WEAPON_RHYTHMS.default;
}

/**
 * Expands a swing rectangle by a rhythm's reach beyond 1.0: the extra reach is split evenly on
 * both axes in whole pixels (a 1.15 reach on a 64 px tile grows by round(0.15 * 64 / 2) = 5 px per
 * side; 1.3 grows by 10 px per side). Reach <= 1 returns the original rectangle object unchanged.
 * @param {{ x: number, y: number, width: number, height: number }} area
 * @param {number} [tileSize=64] @param {number} [reachScale=1]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function reachScaledArea(area, tileSize = 64, reachScale = 1) {
  if (area == null) return area;
  const reach = Number(reachScale);
  if (!(reach > 1)) return area;
  const grow = Math.round((reach - 1) * (Number(tileSize) || 64) / 2);
  if (grow <= 0) return area;
  return { x: area.x - grow, y: area.y - grow, width: area.width + grow * 2, height: area.height + grow * 2 };
}

/** Hitstop durations, milliseconds, by swing outcome (M14, Q-190). */
export const HITSTOP_MS = Object.freeze({ miss: 0, resisted: 26, hit: 42, kill: 78 });

/**
 * Turns a {@link import('./combatResolver.js').resolveMonsterSwing} report into shell feedback.
 * Pure: only reads the report's `hits` / `killed` / `dealt` / `resisted` arrays and the rhythm.
 *
 * @param {object|null} report the resolver result
 * @param {object} [rhythm] a {@link WEAPON_RHYTHMS} entry
 * @returns {{ kind: 'kill'|'hit'|'resist'|'miss', hitCount: number, landed: number, kills: number,
 *   dealt: number, resisted: number, knockedBack: boolean, hitstopMs: number, shake: number,
 *   flash: number, haptic: string, impactCount: number, impactSpeed: number, rhythmId: string,
 *   arc: string, reach: number, swingMs: number }}
 */
export function swingFeedbackFor(report, rhythm = WEAPON_RHYTHMS.default) {
  const hits = Array.isArray(report?.hits) ? report.hits : [];
  const landed = hits.filter((h) => (h?.dealt ?? 0) > 0).length;
  const kills = report?.killed?.length ?? 0;
  const resisted = report?.resisted?.length ?? 0;
  const dealt = report?.dealt ?? 0;
  const knockedBack = hits.some((h) => h?.knockedBack === true);
  const kind = kills > 0 ? 'kill' : landed > 0 ? 'hit' : resisted > 0 ? 'resist' : 'miss';
  const hitstopMs = kind === 'kill' ? HITSTOP_MS.kill : kind === 'hit' ? HITSTOP_MS.hit
    : kind === 'resist' ? HITSTOP_MS.resisted : HITSTOP_MS.miss;
  const shake = kind === 'kill' ? 1.9 : kind === 'hit' ? 1.1 + Math.min(0.5, landed * 0.1)
    : kind === 'resist' ? 0.55 : 0.12;
  const flash = kind === 'kill' ? 0.75 : kind === 'hit' ? 0.45 : kind === 'resist' ? 0.25 : 0;
  const haptic = kind === 'kill' ? 'kill' : kind === 'hit' ? 'hit' : kind === 'resist' ? 'resist' : 'miss';
  const impactCount = kind === 'kill' ? 12 : landed > 0 ? 6 : 0;
  const impactSpeed = kind === 'kill' ? 58 : 42;
  const r = rhythm ?? WEAPON_RHYTHMS.default;
  return {
    kind,
    hitCount: hits.length,
    landed,
    kills,
    dealt,
    resisted,
    knockedBack,
    hitstopMs,
    shake,
    flash,
    haptic,
    impactCount,
    impactSpeed,
    rhythmId: r.id,
    arc: r.arc,
    reach: r.reach,
    swingMs: r.swingMs,
  };
}

/** Lantern-bash tuning (M14, Q-190): repels without killing, costs one oil, 650 ms cooldown. */
export const LANTERN_BASH = Object.freeze({
  rangeTiles: 2.2,
  halfAngleDeg: 80,
  knockback: 11, // px/frame@60 knockback magnitude before the monster's knockbackMultiplier
  slideMs: 180, // shell-driven slide duration: 11 * 60 * 0.18 = ~119 px (about 1.85 tiles)
  stunMs: 900,
  cooldownMs: 650,
  fuelCost: 1,
  hitstopMs: 22,
  shake: 0.75,
});

/**
 * The monsters caught in a lantern bash's front arc. Pure: reads only tile positions and the
 * facing direction; never mutates anything and never deals damage. The cone is half-angle 80°
 * (160° total) and 2.2 tiles long.
 *
 * @param {object} [ctx]
 * @param {{ tilePoint?: {x:number,y:number}, position?: {x:number,y:number} }} [ctx.player]
 * @param {Array<object>} [ctx.monsters] monster-like objects (nominal `isMonster`, `health > 0`)
 * @param {number} [ctx.facingDirection=2] 0 up · 1 right · 2 down · 3 left
 * @param {number} [ctx.rangeTiles=2.2] @param {number} [ctx.halfAngleDeg=80]
 * @param {number} [ctx.tileSize=64]
 * @returns {Array<{ monster: object, dx: number, dy: number, distance: number }>} impacted
 *   monsters in distance order (ties keep input order); `dx`/`dy` are the unit vector from the
 *   farmer toward the monster in world tile coordinates (y grows downward)
 */
export function lanternBashTargets({
  player, monsters = [], facingDirection = 2, rangeTiles = LANTERN_BASH.rangeTiles,
  halfAngleDeg = LANTERN_BASH.halfAngleDeg, tileSize = 64,
} = {}) {
  if (player == null || !Array.isArray(monsters)) return [];
  const origin = tileOf(player, tileSize);
  const fx = facingDirection === 0 ? 0 : facingDirection === 1 ? 1 : facingDirection === 2 ? 0 : -1;
  const fy = facingDirection === 0 ? -1 : facingDirection === 1 ? 0 : facingDirection === 2 ? 1 : 0;
  const cosLimit = Math.cos((Math.max(0, Math.min(180, halfAngleDeg)) * Math.PI) / 180);
  const hits = [];
  for (let index = 0; index < monsters.length; index++) {
    const monster = monsters[index];
    if (monster == null || monster.isMonster !== true) continue;
    if (!(monster.health > 0)) continue;
    const point = tileOf(monster, tileSize);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const distance = Math.hypot(dx, dy);
    if (distance > rangeTiles) continue;
    if (distance > 1e-9) {
      const dot = (dx * fx + dy * fy) / distance;
      if (dot < cosLimit) continue;
    }
    hits.push({
      monster,
      dx: distance > 1e-9 ? dx / distance : fx,
      dy: distance > 1e-9 ? dy / distance : fy,
      distance,
      index,
    });
  }
  hits.sort((a, b) => a.distance - b.distance || a.index - b.index);
  return hits.map(({ monster, dx, dy, distance }) => ({ monster, dx, dy, distance }));
}

/** Tile position of an entity, preferring its cached `tilePoint` and falling back to pixels/64. */
function tileOf(entity, tileSize = 64) {
  const size = Number(tileSize) > 0 ? Number(tileSize) : 64;
  const tp = entity?.tilePoint;
  if (tp != null && Number.isFinite(tp.x) && Number.isFinite(tp.y)) return { x: tp.x, y: tp.y };
  const pos = entity?.position ?? { x: 0, y: 0 };
  return { x: (Number(pos.x) || 0) / size, y: (Number(pos.y) || 0) / size };
}

/**
 * Off-screen threat edge marker math: whether a logical-space target is inside the safe margin
 * of a `viewWidth x viewHeight` logical viewport, and when it is outside, the clamped point on
 * the inset rectangle plus the unit direction from the view centre toward the target.
 *
 * @param {{ x: number, y: number, viewWidth: number, viewHeight: number, margin?: number }} ctx
 * @returns {{ inside: boolean, x: number, y: number, dirX: number, dirY: number,
 *   edge: 'top'|'right'|'bottom'|'left'|null }}
 */
export function edgeIndicatorFor({ x, y, viewWidth, viewHeight, margin = 20 } = {}) {
  const w = Math.max(1, Number(viewWidth) || 1);
  const h = Math.max(1, Number(viewHeight) || 1);
  const m = Math.max(0, Math.min(Number(margin) || 0, Math.floor(Math.min(w, h) / 2) - 1));
  const tx = Number(x) || 0;
  const ty = Number(y) || 0;
  if (tx >= m && tx <= w - m && ty >= m && ty <= h - m) {
    return { inside: true, x: tx, y: ty, dirX: 0, dirY: 0, edge: null };
  }
  const cx = w / 2;
  const cy = h / 2;
  let dx = tx - cx;
  let dy = ty - cy;
  if (dx === 0 && dy === 0) return { inside: false, x: cx, y: cy, dirX: 0, dirY: 1, edge: 'bottom' };
  const halfW = Math.max(1, cx - m);
  const halfH = Math.max(1, cy - m);
  const scale = 1 / Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);
  const px = cx + dx * scale;
  const py = cy + dy * scale;
  const len = Math.hypot(dx, dy) || 1;
  const edge = Math.abs(dy) * halfW >= Math.abs(dx) * halfH
    ? (dy > 0 ? 'bottom' : 'top')
    : (dx > 0 ? 'right' : 'left');
  return { inside: false, x: px, y: py, dirX: dx / len, dirY: dy / len, edge };
}

/** Default curfew/eve bell ripple lifetime (ms). */
export const BELL_RIPPLE_MS = 950;

/**
 * Expanding-ring math for the bell ripple. `remainingMs` counts down from `totalMs`.
 * Returns `{ active, progress, rings: [{ radius, alpha, width }] }`; inactive when remaining <= 0.
 * @param {number} remainingMs @param {number} [totalMs=950]
 */
export function bellRippleState(remainingMs, totalMs = BELL_RIPPLE_MS) {
  if (!(remainingMs > 0) || !(totalMs > 0)) return { active: false, progress: 0, rings: [] };
  const progress = Math.max(0, Math.min(1, 1 - remainingMs / totalMs));
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const local = Math.max(0, Math.min(1, progress * 1.25 - i * 0.16));
    if (local <= 0) continue;
    rings.push({
      radius: 14 + local * 68,
      alpha: (1 - local) * 0.55,
      width: i === 0 ? 2.5 : 1.5,
    });
  }
  return { active: true, progress, rings };
}

/** Radians for a facing direction (0 up · 1 right · 2 down · 3 left), for arcs/arrows. */
export function facingAngle(facingDirection) {
  if (facingDirection === 0) return -Math.PI / 2;
  if (facingDirection === 1) return 0;
  if (facingDirection === 3) return Math.PI;
  return Math.PI / 2;
}

/** Touch sword swing buffer window (ms). */
export const TOUCH_SWING_BUFFER_MS = 260;

/**
 * Records a touch sword tap that arrives while a swing is busy. `pressedNow && busy` arms (or
 * refreshes) the buffer to `windowMs`; otherwise the existing buffer is kept (clamped >= 0).
 * @param {{ bufferMs?: number, pressedNow?: boolean, busy?: boolean, windowMs?: number }} [ctx]
 * @returns {number}
 */
export function swingBufferAfterPress({
  bufferMs = 0, pressedNow = false, busy = false, windowMs = TOUCH_SWING_BUFFER_MS,
} = {}) {
  if (pressedNow && busy) return Math.max(0, Number(windowMs) || 0);
  return Math.max(0, Number(bufferMs) || 0);
}

/**
 * Advances the touch swing buffer one frame. When the hand is free and a buffered tap is still
 * armed, fires it and clears the buffer; while busy it burns down by `dtMs` (clamped at 0).
 * @param {{ bufferMs?: number, busy?: boolean, dtMs?: number }} [ctx]
 * @returns {{ fire: boolean, bufferMs: number }}
 */
export function swingBufferStep({ bufferMs = 0, busy = false, dtMs = 0 } = {}) {
  const remain = Math.max(0, Number(bufferMs) || 0);
  if (remain <= 0) return { fire: false, bufferMs: 0 };
  if (!busy) return { fire: true, bufferMs: 0 };
  return { fire: false, bufferMs: Math.max(0, remain - Math.max(0, Number(dtMs) || 0)) };
}

/**
 * Vibration patterns, ms on/off arrays (navigator.vibrate shape). `nearMiss` is the short double
 * pulse for a Wailer burst that misses; `hurt` / `blocked` / `repelled` round out the vocabulary.
 * @type {Readonly<Record<string, ReadonlyArray<number>>>}
 */
export const HAPTIC_PATTERNS = Object.freeze({
  hit: Object.freeze([18]),
  kill: Object.freeze([26, 18, 40]),
  resist: Object.freeze([10]),
  miss: Object.freeze([6]),
  nearMiss: Object.freeze([14, 40, 12]),
  hurt: Object.freeze([32]),
  repelled: Object.freeze([14]),
  blocked: Object.freeze([8]),
  dodge: Object.freeze([8]),
});

/**
 * The vibration pattern for a haptic event, or null for an unknown kind.
 * @param {string} kind
 * @returns {ReadonlyArray<number>|null}
 */
export function hapticPattern(kind) {
  return Object.prototype.hasOwnProperty.call(HAPTIC_PATTERNS, kind) ? HAPTIC_PATTERNS[kind] : null;
}
