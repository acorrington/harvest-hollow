/**
 * atmosphere.js — M15 (Q-193): pure ambience, weather-transition, photo-caption and first-time-tip
 * rules.
 *
 * Everything here is data/arithmetic over the clock, location and live flags; the shell feeds it
 * and renders the answer. Sections:
 *
 *   - Audio ambience levels: `duskMixAt` / `isDuskDayAt`, `windLevelAt`, `fogBedLevelAt`,
 *     `dinerHumLevelAt`, `beaconChimeLevelAt`, `wailerScreamPan` and the combined `ambienceAt`.
 *   - Weather/time transitions: `fireflyLevelAt`, `leafLevelAt`, `chimneySmokeAt`,
 *     `rainPuddlesAt`.
 *   - Showcase: `porchChestHighlightAt`, `postcardCaption` (Photo Mode / postcard frame).
 *   - Contextual first-time tips: `FIRST_TIME_TIPS` + `firstTimeTipFor`.
 *
 * Pure and headless; frozen constants, no DOM/engine/session. Pinned as Q-193 in docs/quirks.md.
 *
 * @module atmosphere/atmosphere
 */
import {
  AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, DAY_END_MINUTE,
} from '../lighting/HollowClock.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../world/overworld.js';

/** Tunable levels (all 0..1 bus intensities). */
export const ATMOSPHERE = Object.freeze({
  windDay: 0.18,
  windDusk: 0.3,
  windNight: 0.36,
  windRainBonus: 0.16,
  windStorm: 0.88,
  windMine: 0.05,
  fogMax: 0.85,
  dinerInside: 1,
  dinerNearMax: 0.35,
  dinerNearTiles: 7,
  fireflyStart: 17 * 60 + 30, // 17:30
  fireflyPeak: NIGHTFALL_MINUTE, // 19:30
  fireflyFadeStart: 22 * 60, // 22:00
  fireflyEnd: 23 * 60 + 30, // 23:30
  porchChestTiles: OVERWORLD_LANDMARKS.porchChest,
});

/**
 * Dusk intensity for the day-track variation: 0 before 16:00 amber, ramps 0→1 across amber to
 * 19:30 nightfall, then 0 (night music takes over). Pure.
 * @param {number} minute absolute minute
 * @returns {number} 0..1
 */
export function duskMixAt(minute) {
  const m = Number(minute);
  if (!Number.isFinite(m) || m < AMBER_MINUTE || m >= NIGHTFALL_MINUTE) return 0;
  return (m - AMBER_MINUTE) / (NIGHTFALL_MINUTE - AMBER_MINUTE);
}

/** Is the outdoor day track in its dusk variation right now? */
export function isDuskDayAt({ minute = 0, isOutdoors = false, isMine = false } = {}) {
  return isOutdoors === true && isMine !== true && duskMixAt(minute) > 0;
}

/**
 * Wind-bed intensity: 0 indoors; a faint cave draught in the Mine; outdoors breeze rising through
 * the afternoon into night, heavier in rain, full in a storm.
 */
export function windLevelAt({
  minute = 0, isOutdoors = false, isMine = false, raining = false, storming = false,
} = {}) {
  if (isMine === true) return ATMOSPHERE.windMine;
  if (isOutdoors !== true) return 0;
  const m = Number(minute) || 0;
  let level = m >= NIGHTFALL_MINUTE ? ATMOSPHERE.windNight
    : m >= AMBER_MINUTE ? ATMOSPHERE.windDusk : ATMOSPHERE.windDay;
  if (raining === true) level += ATMOSPHERE.windRainBonus;
  if (storming === true) level = Math.max(level, ATMOSPHERE.windStorm);
  return Math.max(0, Math.min(1, level));
}

/**
 * Low fog-bed intensity: outdoors only (never indoors/Mine), from the 18:00 curfew ramping toward
 * nightfall, boosted to the maximum on Fog-Wall / foggy nights (storms blow it away).
 */
export function fogBedLevelAt({
  minute = 0, isOutdoors = false, isMine = false, foggy = false, storming = false,
} = {}) {
  if (isOutdoors !== true || isMine === true || storming === true) return 0;
  const m = Number(minute) || 0;
  if (m < CURFEW_MINUTE || m >= DAY_END_MINUTE) return 0;
  if (foggy === true) return ATMOSPHERE.fogMax;
  // M15 review fix: ordinary nights top out at 65% of the fog-wall bus level so the foggy boost
  // is audible/meaningful in live play (Fog-Wall Nights reach fogMax, clear nights do not).
  const normalMax = ATMOSPHERE.fogMax * 0.65;
  const t = m >= NIGHTFALL_MINUTE ? 1 : (m - CURFEW_MINUTE) / (NIGHTFALL_MINUTE - CURFEW_MINUTE);
  return Math.max(0, Math.min(normalMax, normalMax * Math.min(1, 0.55 + 0.45 * t)));
}

/**
 * Diner hum level: full inside the Diner, a soft bleed near its Overworld doorway (within
 * `ATMOSPHERE.dinerNearTiles`), zero elsewhere.
 */
export function dinerHumLevelAt({ locationKey = '', distanceToDinerTiles = Infinity } = {}) {
  if (locationKey === 'Diner') return ATMOSPHERE.dinerInside;
  if (locationKey !== OVERWORLD_KEY) return 0;
  const d = Number(distanceToDinerTiles);
  if (!Number.isFinite(d) || d >= ATMOSPHERE.dinerNearTiles) return 0;
  return ATMOSPHERE.dinerNearMax * (1 - Math.max(0, d) / ATMOSPHERE.dinerNearTiles);
}

/**
 * Beacon music-box level: strong when standing inside a lit Beacon's glow, a faint outdoor air
 * when any Beacon is lit, zero in the Mine/interiors unless near.
 */
export function beaconChimeLevelAt({ beaconNear = false, litBeacons = 0, isOutdoors = false } = {}) {
  if (beaconNear === true) return 1;
  if (litBeacons > 0 && isOutdoors === true) return 0.2;
  return 0;
}

/** Stereo pan for a Wailer scream from horizontal tile delta (positive = right); -1..1. */
export function wailerScreamPan({ dxTiles = 0 } = {}) {
  const dx = Number(dxTiles) || 0;
  return Math.max(-1, Math.min(1, dx / 8));
}

/**
 * The combined ambience reads for one frame.
 * @param {object} ctx
 * @returns {{ wind: number, fog: number, diner: number, beacon: number, dusk: boolean, duskMix: number }}
 */
export function ambienceAt({
  locationKey = '', isOutdoors = false, isMine = false, minute = 0,
  raining = false, storming = false, foggy = false,
  distanceToDinerTiles = Infinity, beaconNear = false, litBeacons = 0,
} = {}) {
  const mix = duskMixAt(minute);
  return {
    wind: windLevelAt({ minute, isOutdoors, isMine, raining, storming }),
    fog: fogBedLevelAt({ minute, isOutdoors, isMine, foggy, storming }),
    diner: dinerHumLevelAt({ locationKey, distanceToDinerTiles }),
    beacon: beaconChimeLevelAt({ beaconNear, litBeacons, isOutdoors }),
    dusk: isDuskDayAt({ minute, isOutdoors, isMine }),
    duskMix: mix,
  };
}

/**
 * Firefly intensity: outdoors evenings only, 17:30 → 23:30 with peak at 19:30 and a fade from
 * 22:00; zero in rain/storms, the Mine or interiors.
 */
export function fireflyLevelAt({
  minute = 0, isOutdoors = false, isMine = false, raining = false, storming = false,
} = {}) {
  if (isOutdoors !== true || isMine === true || raining === true || storming === true) return 0;
  const m = Number(minute) || 0;
  if (m < ATMOSPHERE.fireflyStart || m >= ATMOSPHERE.fireflyEnd) return 0;
  if (m < ATMOSPHERE.fireflyPeak) {
    return (m - ATMOSPHERE.fireflyStart) / (ATMOSPHERE.fireflyPeak - ATMOSPHERE.fireflyStart);
  }
  if (m <= ATMOSPHERE.fireflyFadeStart) return 1;
  return Math.max(0, 1 - (m - ATMOSPHERE.fireflyFadeStart) / (ATMOSPHERE.fireflyEnd - ATMOSPHERE.fireflyFadeStart));
}

/** Drifting-leaf intensity: autumn outdoors; lighter in rain, almost none in a storm. */
export function leafLevelAt({
  minute = 0, isOutdoors = false, isMine = false, raining = false, storming = false,
} = {}) {
  if (isOutdoors !== true || isMine === true) return 0;
  if (storming === true) return 0.15;
  if (raining === true) return 0.3;
  const mix = duskMixAt(minute);
  return 0.42 + 0.38 * mix;
}

/** Chimney smoke: morning (6:00–8:00) and evening/night (16:00–2:00) outdoors, or any rainy hour. */
export function chimneySmokeAt({
  minute = 0, isOutdoors = false, isMine = false, raining = false, storming = false,
} = {}) {
  if (isOutdoors !== true || isMine === true || storming === true) return false;
  if (raining === true) return true;
  const m = Number(minute) || 0;
  return (m >= 360 && m < 480) || m >= AMBER_MINUTE;
}

/** Are rain puddles/ripples shown? Outdoors whenever it is raining or a Storm Night. */
export function rainPuddlesAt({ isOutdoors = false, isMine = false, raining = false, storming = false } = {}) {
  return isOutdoors === true && isMine !== true && (raining === true || storming === true);
}

/**
 * The porch-chest highlight: active on the Overworld while the Day-1 beat 2 (claim the porch
 * chest) is the live beat.
 * @param {{ activeLocationKey?: string, progression?: object|null }} [ctx]
 */
export function porchChestHighlightAt({ activeLocationKey = '', progression = null } = {}) {
  if (activeLocationKey !== OVERWORLD_KEY) return { active: false, tile: ATMOSPHERE.porchChestTiles };
  const p = progression ?? {};
  const beat = p.beatIndex ?? 0;
  const active = beat === 1 && p.starterChestClaimed !== true;
  return { active, tile: ATMOSPHERE.porchChestTiles };
}

/** Format an absolute minute as a friendly 12-hour clock (`6:00 AM`, `12:30 PM`). */
export function formatClock12(minute) {
  const m = ((Math.floor(Number(minute) || 0) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

/**
 * Postcard caption lines for Photo Mode.
 * @param {{ season?: string, day?: number, minute?: number, location?: string }} [ctx]
 * @returns {{ title: string, line: string, filename: string }}
 */
export function postcardCaption({ season = 'Autumn', day = 1, minute = 360, location = 'The Valley' } = {}) {
  const clock = formatClock12(minute);
  const date = `${season} ${Math.max(1, Math.floor(Number(day) || 1))}`;
  const title = 'HARVEST HOLLOW';
  const line = `${date} · ${clock} · ${location}`;
  const slug = `${season}-${day}-${clock}`.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
  return { title, line, filename: `harvest-hollow-postcard-${slug}.png` };
}

/** Contextual first-time tips, in evaluation order. Each is shown once per session. */
export const FIRST_TIME_TIPS = Object.freeze([
  Object.freeze({
    id: 'nightfall',
    text: 'First night out — your lantern lights itself at 7:30 PM. Lit crops keep Crawlers away.',
  }),
  Object.freeze({
    id: 'combat',
    text: 'Threat close! Space/click swings, Q dodges, Z lantern-bashes. L opens the Field Guide.',
  }),
  Object.freeze({
    id: 'darkBeacon',
    text: 'A dark Beacon — press N (or Pause → Field Notes) to read its recipe.',
  }),
  Object.freeze({
    id: 'lowLantern',
    text: 'Lantern fuel is low — press F to save oil, or O to pour a refill.',
  }),
  Object.freeze({
    id: 'rain',
    text: 'Rain waters the crops for free — watch for puddles on the lanes.',
  }),
  Object.freeze({
    id: 'mine',
    text: 'Deeper mine floors hide pressure rooms: F7 bridge, F8 dark, F13 relic, F14 guardian.',
  }),
]);

/**
 * Pick the first applicable first-time tip not yet seen, or null.
 * @param {object} ctx
 * @param {Record<string, boolean>} [ctx.seen] ids already shown
 * @param {boolean} [ctx.nightOutdoors] night outdoors on the surface
 * @param {boolean} [ctx.threatNear] a live monster is within 6 tiles
 * @param {boolean} [ctx.nearUnlitBeacon] facing/standing near an unlit Beacon
 * @param {boolean} [ctx.lanternLow] lantern lit with <= 25 fuel
 * @param {boolean} [ctx.raining] raining/storming outdoors
 * @param {boolean} [ctx.inMine] in the Mine/a shaft
 * @param {boolean} [ctx.day1IntroDone] onboarding closed
 * @returns {{ id: string, text: string }|null}
 */
export function firstTimeTipFor({
  seen = {}, nightOutdoors = false, threatNear = false, nearUnlitBeacon = false,
  lanternLow = false, raining = false, inMine = false, day1IntroDone = false,
} = {}) {
  const has = (id) => seen != null && seen[id] === true;
  // Nightfall tip only after the Day-1 tutorial has closed (or from night 2) to avoid noise on Day 1.
  if (nightOutdoors && day1IntroDone && !has('nightfall')) return FIRST_TIME_TIPS[0];
  if (threatNear && !has('combat')) return FIRST_TIME_TIPS[1];
  if (nearUnlitBeacon && !has('darkBeacon')) return FIRST_TIME_TIPS[2];
  if (lanternLow && !has('lowLantern')) return FIRST_TIME_TIPS[3];
  if (raining && !has('rain')) return FIRST_TIME_TIPS[4];
  if (inMine && !has('mine')) return FIRST_TIME_TIPS[5];
  return null;
}
