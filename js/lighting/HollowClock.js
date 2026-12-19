/**
 * HollowClock.js — Harvest Hollow's day clock: the 20-hour day, its phase thresholds, and the
 * darkness curve. Pure arithmetic over a stored minute value — no clock state lives here, the
 * world's `clock` minute is the single stored value and every function is a stateless
 * derivation from it (the clock-free cousin of `js/calendar/WorldDate.js`).
 *
 * The day is 6:00 AM to 2:00 AM — absolute minutes 360 through 1560, where 1560 (26:00) is the
 * pass-out instant and `formatClock`'s `% (24 * 60)` renders it as "2:00 AM". One day lasts
 * `SECONDS_PER_DAY` real seconds at a constant {@link minutesPerSecond}, so every threshold below
 * converts to a real-second mark with {@link realSecondsAt}:
 *
 *   6:00   dawn            (minute 360)  the day starts
 *   16:00  amber           (minute 960)  golden hour; the HUD clock turns amber
 *   18:00  curfew bell     (minute 1080) town doors lock; the HUD clock pulses red
 *   19:30  nightfall       (minute 1170) the dark lands; lanterns auto-light
 *   24:00  midnight surge  (minute 1440) Milestone 4's monster ramp starts
 *   2:00   pass-out        (minute 1560) the day ends
 *
 * Darkness is a curve, not a switch: flat 0 through the golden hour, ramps 0 → 0.82 across
 * curfew → nightfall, and holds 0.82 through the night. The renderer feeds
 * {@link darknessAt} to its `'light'` buffer and the shell composites the punch-outs over it.
 *
 * Nothing here touches the DOM or the engine — the headless suites exercise the whole day
 * minute by minute.
 *
 * @module js/lighting/HollowClock
 */

// ---------------------------------------------------------------------------
// Phase thresholds (absolute minutes — the day runs 360..1560)
// ---------------------------------------------------------------------------

/** The day starts at 6:00 AM — minute 360. */
export const DAY_START_MINUTE = 6 * 60;
/** The day ends at 2:00 AM — minute 1560 (26:00); pass-out. */
export const DAY_END_MINUTE = 26 * 60;
/** Golden amber hour — 16:00, minute 960. The HUD clock turns amber here. */
export const AMBER_MINUTE = 16 * 60;
/** The curfew bell — 18:00, minute 1080. Town doors lock; the HUD clock pulses red. */
export const CURFEW_MINUTE = 18 * 60;
/** The eve bell — 17:30, minute 1050. Milestone 9: the town closes up; the townsfolk walk home. */
export const CURFEW_EVE_MINUTE = 17 * 60 + 30;

/**
 * Did the clock just cross the 17:30 eve bell? The shell rings the bell cue and warns once. A
 * day-rollover jump (prev near midnight, minute back at dawn) never crosses upward from below 1050.
 * @param {{ prevMinute: number, minute: number }} edge
 * @returns {boolean}
 */
export function curfewEveEdge({ prevMinute, minute }) {
  return prevMinute < CURFEW_EVE_MINUTE && minute >= CURFEW_EVE_MINUTE;
}
/** Nightfall — 19:30, minute 1170. The dark lands; lanterns auto-light. */
export const NIGHTFALL_MINUTE = 19 * 60 + 30;
/** Midnight — minute 1440. Milestone 4's `midnightSurge` threshold. */
export const MIDNIGHT_MINUTE = 24 * 60;

/** The one real day, in real seconds (600 s = 10 minutes). */
export const SECONDS_PER_DAY = 600;

/**
 * The day's length in in-game minutes — 1560 − 360 = 1200 minutes over 600 real seconds.
 * @type {number}
 */
export const DAY_MINUTES = DAY_END_MINUTE - DAY_START_MINUTE;

/**
 * In-game minutes per real second — (1560 − 360) / 600 = 2. The shell's time system multiplies
 * this by the frame delta to advance `world.clock`; the lantern's burn rate derives from it too
 * (195 in-game minutes = 97.5 real seconds of lantern light... see Lantern.js — the fuel budget
 * is stated in in-game minutes so it survives frame-rate changes).
 * @type {number}
 */
export const minutesPerSecond = DAY_MINUTES / SECONDS_PER_DAY;

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

/**
 * The day's phase at a minute.
 *
 *   `day`    — dawn to golden hour (360 ≤ m < 960)
 *   `amber`  — golden hour (960 ≤ m < 1080); the amber light, the HUD's amber clock
 *   `dusk`   — curfew to nightfall (1080 ≤ m < 1170); doors locked, darkness ramping
 *   `night`  — nightfall onward (m ≥ 1170); the dark, the fog, the surge
 *
 * @param {number} minute the absolute minute (360..1560)
 * @returns {'day'|'amber'|'dusk'|'night'} the phase
 */
export function phaseAt(minute) {
  if (minute < AMBER_MINUTE) return 'day';
  if (minute < CURFEW_MINUTE) return 'amber';
  if (minute < NIGHTFALL_MINUTE) return 'dusk';
  return 'night';
}

/**
 * Is the curfew active — the bell rung (minute ≥ 1080) and the day not yet over? The town doors
 * lock at CURFEW_MINUTE and stay locked through pass-out; {@link isNight} is the darker window
 * (nightfall onward) that drives the lantern and the monsters.
 * @param {number} minute the absolute minute
 * @returns {boolean} true from 18:00 to 2:00 AM
 */
export function isCurfew(minute) {
  return minute >= CURFEW_MINUTE;
}

/**
 * Is it night — nightfall onward (minute ≥ 1170)? The dark is on, the lantern wants lighting,
 * the fog bands drift.
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isNight(minute) {
  return minute >= NIGHTFALL_MINUTE;
}

/**
 * Is the midnight surge active — midnight onward (minute ≥ 1440)? Milestone 4's monster ramp;
 * a derived flag, never stored (the serializer keeps no surge state).
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isMidnightSurge(minute) {
  return minute >= MIDNIGHT_MINUTE;
}

/**
 * The darkness at a minute, in the renderer's 0..1 alpha terms: flat 0 through the golden hour,
 * ramps 0 → {@link NIGHT_DARKNESS} across curfew → nightfall, holds through the night. The
 * shell feeds this to the `'light'` buffer's tint fill.
 * @param {number} minute the absolute minute
 * @returns {number} 0 .. 0.82
 */
export function darknessAt(minute) {
  if (minute < CURFEW_MINUTE) return 0;
  if (minute >= NIGHTFALL_MINUTE) return NIGHT_DARKNESS;
  const t = (minute - CURFEW_MINUTE) / (NIGHTFALL_MINUTE - CURFEW_MINUTE);
  return NIGHT_DARKNESS * t;
}

/** The dark's full-strength alpha — the night tint the `'light'` buffer fills with. */
export const NIGHT_DARKNESS = 0.82;

// ---------------------------------------------------------------------------
// Real-time conversions (the lantern's budget and the tests' marks)
// ---------------------------------------------------------------------------

/**
 * The real seconds elapsed at a given absolute minute, from the day's start.
 * @param {number} minute the absolute minute (360..1560)
 * @returns {number} (minute − 360) / 2 — e.g. 1170 (nightfall) → 405 s
 */
export function realSecondsAt(minute) {
  return (minute - DAY_START_MINUTE) / minutesPerSecond;
}

/**
 * The in-game minutes of lantern burn per real second at the day's burn rate — the fuel figure
 * the Lantern module ticks against. 100 fuel over the 390 in-game minutes of night (195 real
 * seconds) is the design budget; this is expressed in in-game minutes so tests can state it
 * without frames: {@link NIGHT_BURN_MINUTES}.
 * @type {number}
 */
export const NIGHT_BURN_MINUTES = DAY_END_MINUTE - NIGHTFALL_MINUTE; // 390 in-game minutes

/**
 * Formats a minute as a clock string ("6:00 AM", "11:45 PM") — the `% (24 * 60)` wrap renders
 * minute 1560 as "2:00 AM". The shell's `constants.js` keeps the display copy; this module owns
 * the math the headless tests pin.
 * @param {number} minute the absolute minute
 * @returns {string} e.g. '9:30 PM'
 */
export function formatMinute(minute) {
  const m = ((minute % (24 * 60)) + 24 * 60) % (24 * 60);
  const h24 = Math.floor(m / 60);
  const mins = Math.floor(m) % 60; // floor: the clock accrues fractional minutes, and "9:30.4 PM" reads wrong
  const suffix = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}