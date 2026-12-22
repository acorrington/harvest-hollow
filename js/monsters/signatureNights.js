/**
 * signatureNights.js — M13 (Q-192): the pure rules and content for Signature Nights.
 *
 * One deterministic set piece per few nights, layered over the existing M4/M10 night systems:
 *
 *   - Night 1 — **The Watcher**: the Night-1 rail watcher whispers/flinches when the farmer is
 *     within `WATCHER_STAGE.whisperTiles` (pulses from `watcherWhisperPulse`) and vanishes with
 *     the dawn.
 *   - Night 2 — **The First Cry**: at nightfall a distant Wailer cry rings out for the first time
 *     and placed torches gutter for `FIRST_CRY.torchFlickerMs`.
 *   - Storm Night — every sixth night starting Night 4 (`daysPlayed % 6 === 4`): rain and wind
 *     lash the valley, lightning flashes, and streetlamps sputter via `stormLampRadiusScale`.
 *   - Fog-Wall Night — every M10 Fog Night (every third night from Night 3): dense fog-wall
 *     banks swallow Overworld landmarks and monsters chase the lantern (`worldCtx.fogWall`).
 *   - Deeper-mine pressure rooms — `pressureRoomAt(level)`: F7 Collapsing Bridge (quake warning +
 *     timed collapse damage inside the south span), F8 Pitch-Dark Chamber (heavier darkness and a
 *     0.6x lantern glow), F13 Relic Room (claim reward once the floor's monsters are cleared), and
 *     F14 Light-Reactive Guardian (a Deep-Dweller that takes 1.5x damage in light and 0.5x in
 *     shadow via `lightGuardianDamage`).
 *
 * Pure and headless; frozen data, no DOM/engine/session. See `docs/quirks.md` Q-192.
 *
 * @module monsters/signatureNights
 */
import { fogNightAt } from './nightSpawnPlan.js';
import { ITEM_SHADOW_DUST } from '../npcs/townsfolkData.js';

/** Storm Night cadence: every sixth night, first on Night 4 (4, 10, 16, ... — never divisible by 3). */
export const STORM_NIGHT_EVERY = 6;
export const STORM_NIGHT_FIRST = 4;

/** Night 1 watcher whisper / flinch stage directions. */
export const WATCHER_STAGE = Object.freeze({
  whisperTiles: 11,
  whisperFirstMs: 2200,
  whisperEveryMs: 4200,
  whisperPulseMs: 700,
  flinchMs: 550,
  dawnVanish: true,
});

/** Night 2 first-Wailer-cry directions. */
export const FIRST_CRY = Object.freeze({
  torchFlickerMs: 6000,
  volume: 0.28,
});

/**
 * Is tonight a Storm Night? Deterministic over daysPlayed / intro / Beacon #3 — no RNG.
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null }} [state]
 * @returns {{ active: boolean, reason: string }}
 */
export function stormNightAt({ daysPlayed = 1, day1IntroDone = false, beacons = null } = {}) {
  if (beacons?.mine === true) return { active: false, reason: 'beacon-3-highway-open' };
  if (day1IntroDone !== true) return { active: false, reason: 'day-1-onboarding' };
  const day = daysPlayed;
  if (!(Number.isInteger(day) && day >= STORM_NIGHT_FIRST && day % STORM_NIGHT_EVERY === 4)) {
    return { active: false, reason: 'clear-night' };
  }
  return { active: true, reason: 'storm-night' };
}

/**
 * Is tonight a Fog-Wall Night? Every M10 Fog Night is now a Fog-Wall Night (the same schedule:
 * every third night from Night 3, after onboarding, while Beacon #3 is unlit).
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null }} [state]
 * @returns {{ active: boolean, reason: string }}
 */
export function fogWallNightAt(state = {}) {
  // M16 (Q-194): the full state (including `cycle`) rides into `fogNightAt` so echo cycles tighten
  // the Fog-Wall cadence to odd nights 3, 5, 7, ... alongside the M10 schedule.
  const fog = fogNightAt(state);
  return { active: fog.active, reason: fog.active ? 'fog-wall-night' : fog.reason };
}

/**
 * Is tonight the Night-2 First Cry? True on Day/Night 2 once onboarding closed and Beacon #3 is
 * still unlit.
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null }} [state]
 * @returns {{ active: boolean, reason: string }}
 */
export function firstCryAt({ daysPlayed = 1, day1IntroDone = false, beacons = null } = {}) {
  if (beacons?.mine === true) return { active: false, reason: 'beacon-3-highway-open' };
  if (day1IntroDone !== true) return { active: false, reason: 'day-1-onboarding' };
  if (daysPlayed !== 2) return { active: false, reason: 'not-first-cry' };
  return { active: true, reason: 'night-2-first-cry' };
}

/**
 * Tonight's signature identity, in precedence order. Always answers a frozen-shaped object.
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null, cycle?: number }} [state]
 * @returns {{ id: string, label: string, reason: string, storm: boolean, fogWall: boolean,
 *   watcher: boolean, firstCry: boolean }}
 */
export function signatureNightAt({ daysPlayed = 1, day1IntroDone = false, beacons = null, cycle = 0 } = {}) {
  const base = { storm: false, fogWall: false, watcher: false, firstCry: false };
  if (beacons?.mine === true) {
    return { ...base, id: 'lifted', label: 'The Fog Lifts', reason: 'beacon-3-highway-open' };
  }
  if (day1IntroDone !== true) {
    if (daysPlayed === 1) {
      return { ...base, id: 'watcher', label: 'The Watcher', reason: 'night-1-rail', watcher: true };
    }
    return { ...base, id: 'onboarding', label: 'First Night', reason: 'day-1-onboarding' };
  }
  if (daysPlayed === 2) {
    return { ...base, id: 'firstCry', label: 'The First Cry', reason: 'night-2-first-cry', firstCry: true };
  }
  if (stormNightAt({ daysPlayed, day1IntroDone, beacons }).active) {
    return { ...base, id: 'storm', label: 'Storm Night', reason: 'storm-night', storm: true };
  }
  if (fogWallNightAt({ daysPlayed, day1IntroDone, beacons, cycle }).active) {
    return { ...base, id: 'fogWall', label: 'Fog-Wall Night', reason: 'fog-wall-night', fogWall: true };
  }
  return { ...base, id: 'quiet', label: 'Quiet Night', reason: 'clear-night' };
}

/**
 * The Night-1 watcher's whisper/flinch pulse at an elapsed real time and farmer distance.
 * Returns a pulse index while inside the short flinch window (null otherwise), so the shell can
 * emit one whisper per pulse and play the flinch animation for `flinchMs`.
 * @param {{ elapsedMs?: number, distanceTiles?: number, stage?: object }} [ctx]
 * @returns {{ pulse: number|null, flinch: boolean }}
 */
export function watcherWhisperPulse({ elapsedMs = 0, distanceTiles = Infinity, stage = WATCHER_STAGE } = {}) {
  if (!(distanceTiles <= stage.whisperTiles)) return { pulse: null, flinch: false };
  if (!(elapsedMs >= stage.whisperFirstMs)) return { pulse: null, flinch: false };
  const t = elapsedMs - stage.whisperFirstMs;
  const cycle = Math.floor(t / stage.whisperEveryMs);
  const within = t - cycle * stage.whisperEveryMs;
  if (within < stage.whisperPulseMs) return { pulse: cycle, flinch: true };
  return { pulse: null, flinch: false };
}

/**
 * Storm Night light sputter. Streetlamps sputter (and, M18/Q-196, UNLINKED Ember Braziers — a
 * paired brazier passes `emberLinked: true` and RESISTS the storm sputter, returning 1); every
 * other light is 1. Deterministic over drift + the lamp's tile x so each lamp blinks on its own
 * beat.
 * @param {{ kind?: string, x?: number, drift?: number, emberLinked?: boolean }} [light]
 * @returns {number} radius multiplier (1 normal, 0.42 during a sputter dip)
 */
export function stormLampRadiusScale(light = {}) {
  const kind = light?.kind;
  if (kind !== 'streetlamp' && kind !== 'brazier') return 1;
  if (kind === 'brazier' && light?.emberLinked === true) return 1;
  const x = Number(light.x) || 0;
  const drift = Number(light.drift) || 0;
  const wave = Math.sin(drift * 13 + x * 1.9);
  return wave > 0.25 ? 0.42 : 1;
}

/** F7 Collapsing Bridge room. Bridge span = the south rows of all three standard caverns. */
export const BRIDGE_ROOM = Object.freeze({
  id: 'collapsingBridge',
  floor: 7,
  label: 'Collapsing Bridge',
  span: Object.freeze({ x0: 4, x1: 21, y0: 10, y1: 12 }),
  cycleMs: 16000,
  quakeLeadMs: 4000,
  damage: 8,
  hint: 'The south span groans underfoot — cross before the stone gives way.',
});

/** F8 Pitch-Dark Chamber: heavier darkness, weaker lantern glow. */
export const PITCH_DARK_ROOM = Object.freeze({
  id: 'pitchDark',
  floor: 8,
  label: 'Pitch-Dark Chamber',
  darkness: 0.96,
  lightScale: 0.6,
  hint: 'The lantern gutters — this chamber drinks the light.',
});

/** F13 Relic Room: clear the floor, then claim the glimmering relic. */
export const RELIC_ROOM = Object.freeze({
  id: 'relicRoom',
  floor: 13,
  label: 'Relic Room',
  relicTile: Object.freeze({ x: 12, y: 11 }),
  claimRadius: 1,
  reward: Object.freeze({
    gold: 75,
    items: Object.freeze([Object.freeze({ itemId: ITEM_SHADOW_DUST, stack: 2 })]),
  }),
  hint: 'A sealed relic hums in the dark — clear the chamber to claim it.',
});

/** F14 Light-Reactive Guardian: a Deep-Dweller that is armoured in shadow and pierced by light. */
export const GUARDIAN_ROOM = Object.freeze({
  id: 'lightGuardian',
  floor: 14,
  label: 'Light-Reactive Guardian',
  guardianTile: Object.freeze({ x: 12, y: 11 }),
  darkScale: 0.5,
  litScale: 1.5,
  hint: 'The guardian sleeps in shadow — shine a light on it to pierce its shell.',
});

/**
 * The deeper-mine pressure room on a floor, or null. F7 Collapsing Bridge, F8 Pitch-Dark Chamber,
 * F13 Relic Room, F14 Light-Reactive Guardian.
 * @param {number} level
 * @returns {object|null}
 */
export function pressureRoomAt(level) {
  if (level === 7) return BRIDGE_ROOM;
  if (level === 8) return PITCH_DARK_ROOM;
  if (level === 13) return RELIC_ROOM;
  if (level === 14) return GUARDIAN_ROOM;
  return null;
}

/** Is a tile inside the F7 bridge span? @param {{x:number,y:number}} tile */
export function isOnBridgeSpan(tile, room = BRIDGE_ROOM) {
  if (tile == null) return false;
  const { x0, x1, y0, y1 } = room.span;
  return tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1;
}

/** Has the F7 bridge quake warning window opened? @param {number} elapsedMs */
export function bridgeQuakeAt(elapsedMs, room = BRIDGE_ROOM) {
  const t = Number(elapsedMs) || 0;
  return t >= room.cycleMs - room.quakeLeadMs && t < room.cycleMs;
}

/** Is the F7 collapse pulse due (elapsed >= cycleMs)? @param {number} elapsedMs */
export function bridgeCollapseDue(elapsedMs, room = BRIDGE_ROOM) {
  return (Number(elapsedMs) || 0) >= room.cycleMs;
}

/**
 * The F14 guardian's damage scaling: 1.5x when exposed to light (lantern or any hard/small light
 * covering its tile), 0.5x in shadow. Always at least 1.
 * @param {number} damage @param {boolean} exposed @returns {number}
 */
export function lightGuardianDamage(damage, exposed) {
  const d = Math.max(0, Number(damage) || 0);
  return Math.max(1, Math.round(d * (exposed === true ? GUARDIAN_ROOM.litScale : GUARDIAN_ROOM.darkScale)));
}

/** Can the F13 relic be claimed? Only once, and only with no live monsters left on the floor. */
export function relicClaimReady({ aliveMonsters = 0, claimed = false } = {}) {
  return claimed !== true && !(aliveMonsters > 0);
}
