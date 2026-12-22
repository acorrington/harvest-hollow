/**
 * valleysWeek.js — M20 (Q-198): The Valley's Week — the pure 7-day cadence.
 *
 * The Hollow's calendar is a 28-day season (four weeks, days 1-28), and `WorldDate.dayOfWeek` is
 * `dayOfMonth % 7` (Sunday = 0), so every **Sunday** is day 7, 14, 21 or 28 of a season — and, since
 * 28 is a multiple of 7, `daysPlayed % 7 === 0` (Night 7, 14, 21, 28, …) is always a Sunday night.
 * Sunday carries the week's two beats:
 *
 *   1. **Sunday Harvest Table** (daytime, 06:00-17:30, on the town green next to the Diner):
 *      the valley sets a communal trestle table. Share a held stack of produce (the same crops and
 *      forage the harvest-reaction pool reads — see `VALLEYS_WEEK.harvestTable.produce`) and the
 *      valley pays **half again** its counter worth (`premium 1.5`, rounded) on the spot. There is
 *      no vote, no menu and no roll: `harvestTablePayout({ itemId, unitPrice, stack })` is one
 *      deterministic multiplication. Between `gatherStart` (09:00) and `gatherEnd` (15:00) the four
 *      townsfolk stand at the table's seats (`gatherSeatFor`).
 *   2. **Hollow Tide** (Sunday night): the dark surges. Layered on top of whatever signature night
 *      the calendar already gives (Storm / Fog-Wall nights keep their identity), a Hollow Tide adds
 *      `hollowTidePlanAt`: one **Hollowed** rises at the treeline 10-14 tiles from the farmer, a
 *      **tide wave** of crop-hunting Blight-Crawlers (`waveCrawlers` 2, +1 per echo cycle up to 4)
 *      crawls for the Homestead field, and the night fog thickens by `fogDensityScale` (1.18).
 *      It follows the same gates as the other night escalations: after the Day-1 onboarding and
 *      while Beacon #3 is unlit. The Hollowed honours hard/absolute light only, so a Ward Post,
 *      a streetlamp, the porch or an ember-line between the paired Ember Braziers is the answer.
 *
 * Pure and headless: frozen data, no DOM, no engine, no session. The shell reads `harvestTable`
 * for the actual table prop/payout and `hollowTidePlanAt` for the night's spawns.
 *
 * @module progression/valleysWeek
 */
import { WorldDate } from '../calendar/WorldDate.js';
import { normalizeEchoCycle } from './valleyRemembers.js';

/** Frozen tuning + copy for The Valley's Week. */
export const VALLEYS_WEEK = Object.freeze({
  daysPerWeek: 7,
  /** `WorldDate.dayOfWeek` value for Sunday (day 7, 14, 21, 28). */
  sunday: 0,
  harvestTable: Object.freeze({
    /** Opens at 6:00 AM. */
    openMinute: 6 * 60,
    /** Cleared at the 5:30 PM eve bell. */
    closeMinute: 17 * 60 + 30,
    /** The valley pays half again the produce's counter worth (`1.5x`, rounded). */
    premium: 1.5,
    /** The four townsfolk stand at the table's seats between 9:00 and 15:00. */
    gatherStart: 9 * 60,
    gatherEnd: 15 * 60,
    /**
     * The produce ids the table accepts: every crop harvest / forage the game grows or picks
     * (parsnip, turnip, golden squash, sun-flax, raw amber, moon-bloom, ghost-cap, wick-reed,
     * ember-beet and the Duskbell gamble's three harvests). Seeds, tools, stone/wood, dishes and
     * drops are refused.
     */
    produce: Object.freeze([
      '(O)18', '(O)950', '(O)952', '(O)960', '(O)962', '(O)959', '(O)965', '(O)967', '(O)969',
      '(O)971', '(O)972', '(O)973',
    ]),
    /**
     * Where each townsperson stands around the table tile during the gathering: offsets from the
     * table tile + the facing constant (0 up / 1 right / 2 down / 3 left) toward the table.
     */
    seats: Object.freeze({
      clara: Object.freeze({ dx: -1, dy: 1, facing: 0 }),
      marge: Object.freeze({ dx: 1, dy: 1, facing: 0 }),
      gideon: Object.freeze({ dx: -1, dy: 0, facing: 1 }),
      vance: Object.freeze({ dx: 1, dy: 0, facing: 3 }),
    }),
  }),
  hollowTide: Object.freeze({
    /** Crop-hunting Crawlers in the tide wave (echo cycles add 1 each, capped at maxWaveCrawlers). */
    waveCrawlers: 2,
    maxWaveCrawlers: 4,
    /** How many Hollowed rise with the tide. */
    hollowed: 1,
    /** Night-fog strength multiplier on a tide night. */
    fogDensityScale: 1.18,
    /** The Hollowed spawns `spread` .. `spread + spreadJitter` tiles from the farmer, in the dark. */
    spread: 10,
    spreadJitter: 4,
  }),
});

/** Hollow Tide forecast copy (appended to the night's base Dusk Forecast lines). */
export const HOLLOW_TIDE_LINES = Object.freeze({
  label: 'Hollow Tide',
  hud: 'Hollow Tide: a Hollowed walks with the dark and tide Crawlers take the field.',
  eve: 'The Hollow Tide is rising with the dark — a Hollowed walks tonight. Keep a hard light or an ember-line between you and the treeline.',
  nightfall: 'The Hollow Tide rises — a Hollowed steps out of the treeline and Crawlers swarm the dark field.',
  hint: 'Hollow Tide (Sunday night): one Hollowed plus tide Crawlers — hard light (Ward Post, streetlamp, porch, paired braziers) holds the Hollowed.',
});

/** Harvest Table copy (the shell toasts these). */
export const HARVEST_TABLE_LINES = Object.freeze({
  open: 'Sunday — the Harvest Table is set on the town green until the 5:30 bell. Share produce there and the valley pays half again.',
  closed: 'The Harvest Table is cleared for the evening — it opens again at 6:00 on Sunday.',
  nothingHeld: 'The Harvest Table wants the harvest itself — hold a crop or forage, then press E to share it.',
});

/**
 * Day-of-week index for a calendar day of the month, using the calendar's own rule
 * (`WorldDate.getDayOfWeekFor`: `dayOfMonth % 7`, Sunday = 0 -> days 7 / 14 / 21 / 28).
 * @param {number} dayOfMonth 1..28
 * @returns {number} 0..6 (0 = Sunday)
 */
export function dayOfWeekFor(dayOfMonth) {
  // Only finite day numbers >= 1 (or non-empty numeric strings) are real days: null, '', 0 and
  // negatives coerce to 0/-0 (which would falsely read as Sunday), so they fall back to day 1.
  const numeric = typeof dayOfMonth === 'number'
    ? dayOfMonth
    : (typeof dayOfMonth === 'string' && dayOfMonth.trim() !== '' ? Number(dayOfMonth) : NaN);
  if (!Number.isFinite(numeric) || numeric < 1) return WorldDate.getDayOfWeekFor(1); // Monday
  return WorldDate.getDayOfWeekFor(Math.trunc(numeric));
}

/**
 * Is this calendar day a Sunday (the Harvest Table day)?
 * @param {{ dayOfMonth?: number }} [input]
 * @returns {boolean}
 */
export function isSundayAt({ dayOfMonth = 1 } = {}) {
  return dayOfWeekFor(dayOfMonth) === VALLEYS_WEEK.sunday;
}

/**
 * Is the Sunday Harvest Table open right now? Sundays only, from 6:00 AM to the 5:30 PM eve bell
 * (half-open `[openMinute, closeMinute)`).
 * @param {{ dayOfMonth?: number, minute?: number }} [input]
 * @returns {boolean}
 */
export function harvestTableOpenAt({ dayOfMonth = 1, minute = 0 } = {}) {
  if (!isSundayAt({ dayOfMonth })) return false;
  const m = Number.isFinite(Number(minute)) ? Number(minute) : 0;
  return m >= VALLEYS_WEEK.harvestTable.openMinute && m < VALLEYS_WEEK.harvestTable.closeMinute;
}

/**
 * Does the Harvest Table accept this qualified item id? Produce only (crops + forage).
 * @param {string|null|undefined} itemId
 * @returns {boolean}
 */
export function isHarvestTableProduce(itemId) {
  return typeof itemId === 'string' && VALLEYS_WEEK.harvestTable.produce.includes(itemId);
}

/**
 * The Harvest Table's deterministic payout for one shared stack: half again the produce's counter
 * worth (`round(unitPrice * stack * 1.5)`), no vote, no roll. Non-produce answers `accepted: false`.
 * @param {{ itemId?: string|null, unitPrice?: number, stack?: number }} [input]
 * @returns {{ accepted: boolean, stacks: number, baseValue: number, payout: number }}
 */
export function harvestTablePayout({ itemId = null, unitPrice = 0, stack = 1 } = {}) {
  if (!isHarvestTableProduce(itemId)) return { accepted: false, stacks: 0, baseValue: 0, payout: 0 };
  const stacks = Math.max(1, Math.trunc(Number(stack) || 1));
  const unit = Math.max(0, Number(unitPrice) || 0);
  const baseValue = Math.round(unit * stacks);
  const payout = Math.round(baseValue * VALLEYS_WEEK.harvestTable.premium);
  return { accepted: true, stacks, baseValue, payout };
}

/**
 * Where a townsperson stands for the Sunday Harvest Table gathering (09:00-15:00), or null when
 * they are not gathered (not Sunday, outside the window, no seat for that id, or no table tile).
 * The table tile comes from the caller so `js/` never imports the shell's world builder.
 * @param {string} npcId
 * @param {{ table?: { x: number, y: number }|null, minute?: number, dayOfMonth?: number }} [input]
 * @returns {{ tile: { x: number, y: number }, facing: number }|null}
 */
export function gatherSeatFor(npcId, { table = null, minute = 0, dayOfMonth = 1 } = {}) {
  if (table == null || !Number.isFinite(table.x) || !Number.isFinite(table.y)) return null;
  if (!isSundayAt({ dayOfMonth })) return null;
  const m = Number.isFinite(Number(minute)) ? Number(minute) : 0;
  if (!(m >= VALLEYS_WEEK.harvestTable.gatherStart && m < VALLEYS_WEEK.harvestTable.gatherEnd)) return null;
  const seat = VALLEYS_WEEK.harvestTable.seats[npcId] ?? null;
  if (seat == null) return null;
  return { tile: { x: table.x + seat.dx, y: table.y + seat.dy }, facing: seat.facing };
}

/**
 * Is tonight a Hollow Tide? Sunday nights (Night 7, 14, 21, 28, … — `daysPlayed % 7 === 0`),
 * once the Day-1 onboarding is closed and while Beacon #3 is still unlit. It LAYERS on the night's
 * signature identity (a Storm or Fog-Wall Sunday keeps that name and adds the tide).
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null }} [state]
 * @returns {{ active: boolean, reason: string }}
 */
export function hollowTideAt({ daysPlayed = 1, day1IntroDone = false, beacons = null } = {}) {
  if (beacons?.mine === true) return { active: false, reason: 'beacon-3-highway-open' };
  if (day1IntroDone !== true) return { active: false, reason: 'day-1-onboarding' };
  const day = daysPlayed;
  if (!(Number.isInteger(day) && day >= VALLEYS_WEEK.daysPerWeek && day % VALLEYS_WEEK.daysPerWeek === 0)) {
    return { active: false, reason: 'clear-night' };
  }
  return { active: true, reason: 'hollow-tide' };
}

/**
 * The Hollow Tide's numbers for tonight: the tide Crawler wave size, how many Hollowed rise, and
 * the night-fog density multiplier. Inactive nights answer zeros and `fogDensityScale: 1`.
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null, cycle?: number }} [state]
 * @returns {{ active: boolean, waveCrawlers: number, hollowed: number, fogDensityScale: number, reason: string }}
 */
export function hollowTidePlanAt({ daysPlayed = 1, day1IntroDone = false, beacons = null, cycle = 0 } = {}) {
  const rule = hollowTideAt({ daysPlayed, day1IntroDone, beacons });
  if (!rule.active) {
    return { active: false, waveCrawlers: 0, hollowed: 0, fogDensityScale: 1, reason: rule.reason };
  }
  const c = normalizeEchoCycle(cycle);
  const waveCrawlers = Math.min(VALLEYS_WEEK.hollowTide.maxWaveCrawlers, VALLEYS_WEEK.hollowTide.waveCrawlers + c);
  return {
    active: true,
    waveCrawlers,
    hollowed: VALLEYS_WEEK.hollowTide.hollowed,
    fogDensityScale: VALLEYS_WEEK.hollowTide.fogDensityScale,
    reason: rule.reason,
  };
}
