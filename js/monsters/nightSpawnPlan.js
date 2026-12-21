/**
 * nightSpawnPlan.js — Milestone 5's unified, pure night-spawn answer: ONE function the shell's raid
 * spawner calls to decide WHAT spawns tonight, WHERE the night-1 rail pieces stand, and whether the
 * midnight surge is allowed. Deterministic over its inputs — no RNG, no clock state, no session —
 * so the headless suite pins every branch and the shell keeps only the drawing (tile picks and the
 * crawler count roll come from the shell's seeded bag).
 *
 * The precedence, top to bottom (the consult's order):
 *
 *   1. The MINE never raids and never rails — `UndergroundMine*` keys (and the `Mine` lobby) keep
 *      Milestone 4's band plan, untouched. Beacon #3 lifting the fog does NOT touch the mine's
 *      bands (endless mode keeps them).
 *   2. Beacon #3 lit (`beacons.mine`) — the valley fog lifts: outdoor night raids STOP everywhere
 *      above ground. Endless mode runs with no outdoor raids by design.
 *   3. Night 1 (`daysPlayed === 1` and the Day-1 intro not yet closed) — the SAFETY RAIL: the
 *      Homestead gets the scripted scare (1-2 Blight-Crawlers at the far field edge + one dormant-
 *      stare Hollowed ~8-9 tiles outside the porch light, melting when the player approaches or
 *      swings), every other outdoor location stays quiet, and the midnight surge is suppressed so
 *      the first night cannot escalate.
 *   4. Beacon #1 lit (`beacons.homestead`) — the Homestead raid roster excludes Blight-Crawlers
 *      (spec-literal: ONLY the crawlers; Wisp-Lures may still raid).
 *   5. Otherwise — the standard Milestone-4 raid: two Blight-Crawlers and a Wisp-Lure.
 *
 * The plan answers DATA; the shell draws it. `rail.crawlerCountRange` is a range because the exact
 * count (1 or 2) is the shell's seeded roll; `rail.dormantStare` carries the tile distance and the
 * melt distance the shell positions and despawns against (Q-6: the stare despawns on approach —
 * under `meltDistance` tiles — or on attack — the swing sweep removes it — with the shell's own
 * "the watcher slips back into the pines" line).
 *
 * The distances are demo content pinned in `references/quirks.md` (Q-163 band); the porch/streetlamp
 * light geometry they are measured against lives in the shell's world builder.
 *
 * @module js/monsters/nightSpawnPlan
 */

import { OVERWORLD_KEY } from '../world/overworld.js';
import { MIDNIGHT_MINUTE, DAY_END_MINUTE } from '../lighting/HollowClock.js';
import { echoFogNightDue, normalizeEchoCycle } from '../progression/valleyRemembers.js';

/** The night-1 rail's scripted pieces: crawler count range, the dormant-stare geometry. */
export const NIGHT1_RAIL = Object.freeze({
  crawlerCountRange: Object.freeze([1, 2]),
  dormantStare: Object.freeze({
    archetype: 'hollowed',
    /** Tiles beyond the farmhouse porch light's tile the Hollowed stands at when the night begins
     * (due south — the shell derives the tile from the overworld's porch-light coordinate). */
    standoffTiles: 8,
    /** Approach distance (tiles) at which the watcher melts back into the pines (Q-6). */
    meltDistance: 2.5,
  }),
});

const MINE_KEY = /^UndergroundMine\d+$/;

/**
 * Tonight's spawn plan for the shell's raid spawner. Pure over its inputs; see the module doc for
 * the precedence.
 *
 * Milestone 8: the three outdoor zones are one `Overworld` location, so the Homestead-specific
 * branches (Night-1 rail, Beacon #1 crawler suppression) key on the REGION the farmer stands in,
 * passed by the shell (`region: 'homestead' | 'crossroads' | 'woods' | null`, derived from the
 * farmer's tile with `overworldRegionAt`). Legacy callers that still pass `locationKey:
 * 'Homestead'` keep their meaning through the same inference.
 *
 * @param {object} [plan]
 * @param {number} [plan.daysPlayed=1] the 1-based day counter
 * @param {string} [plan.locationKey=''] the location the raid would spawn in
 * @param {'homestead'|'crossroads'|'woods'|null} [plan.region=null] on 'Overworld': which legacy
 *   region of the unified map the farmer stands in
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} [plan.beacons=null] the live beacon bag
 * @param {boolean} [plan.day1IntroDone=false] the Day-1 onboarding's closed flag (sleep/pass-out)
 * @param {boolean} [plan.isMidnightSurge=false] whether the clock is past midnight
 * @returns {{
 *   allowRaid: boolean, roster: string[], rail: object|null,
 *   surgeSuppressed: boolean, surgeActive: boolean, reason: string
 * }}
 */
export function getNightSpawnPlan({
  daysPlayed = 1,
  locationKey = '',
  region = null,
  beacons = null,
  day1IntroDone = false,
  isMidnightSurge = false,
} = {}) {
  const quiet = { allowRaid: false, roster: [], rail: null, surgeSuppressed: false, surgeActive: false };

  // 1. The mine keeps its band plan — never railed, never raid-planned, whatever the beacons say.
  if (locationKey === 'Mine' || MINE_KEY.test(locationKey)) {
    return { ...quiet, reason: 'mine-bands' };
  }

  // The Homestead's own rules live on its region of the unified overworld (legacy key fallback
  // for callers that still speak zone keys directly).
  const inHomestead = locationKey === OVERWORLD_KEY ? region === 'homestead' : locationKey === 'Homestead';

  // 2. Beacon #3 lifts the fog: the outdoor night spawns stop. (Endless keeps the mine's bands.)
  if (beacons?.mine === true) {
    return { ...quiet, reason: 'beacon-3-highway-open' };
  }

  // 3. Night 1 — the safety rail. Only the Homestead region carries the scripted scare; the
  //    midnight surge is suppressed so the first night cannot escalate past it.
  if (daysPlayed === 1 && day1IntroDone !== true) {
    if (inHomestead) {
      return {
        allowRaid: false, // the rail REPLACES the raid — one scripted night, no accumulation
        roster: [],
        rail: NIGHT1_RAIL,
        surgeSuppressed: true,
        surgeActive: false,
        reason: 'night-1-rail',
      };
    }
    return { ...quiet, reason: 'night-1-quiet' };
  }

  // 4. Beacon #1 secures the yard: the crawlers are excluded, the wisps are not.
  if (inHomestead && beacons?.homestead === true) {
    return {
      allowRaid: true,
      roster: ['wispLure'],
      rail: null,
      surgeSuppressed: false,
      surgeActive: isMidnightSurge,
      reason: 'beacon-1-crawlers-suppressed',
    };
  }

  // 5. The standard Milestone-4 raid.
  return {
    allowRaid: true,
    roster: ['blightCrawler', 'blightCrawler', 'wispLure'],
    rail: null,
    surgeSuppressed: false,
    surgeActive: isMidnightSurge,
    reason: 'standard-raid',
  };
}

/**
 * Q-172: is The Wailer due right now? The midnight stalker (a slow, hard-to-kill outdoor night
 * monster) spawns once per night after midnight from Night 2 onward, outside the Mine, while
 * Beacon #3 has not opened the highway, only on the surface and only if it has not already risen
 * tonight. Night 1's safety rail (and its suppressed surge) is untouched; the shell owns the tile
 * pick and the once-per-night latch. Pure over its inputs.
 *
 * @param {object} [state]
 * @param {number} [state.minute=0] absolute minute-of-day (the world clock)
 * @param {number} [state.daysPlayed=1] 1-based day counter
 * @param {boolean} [state.day1IntroDone=false] the Day-1 onboarding's closed flag
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }|null} [state.beacons=null]
 * @param {boolean} [state.isOutdoors=false] the active location is an outdoor surface
 * @param {boolean} [state.isMine=false] the active location is the Mine or a shaft
 * @param {boolean} [state.alreadySpawnedTonight=false] runtime once-per-night latch
 * @returns {{ spawn: boolean, reason: string }}
 */
export function wailerSpawnAt({
  minute = 0,
  daysPlayed = 1,
  day1IntroDone = false,
  beacons = null,
  isOutdoors = false,
  isMine = false,
  alreadySpawnedTonight = false,
} = {}) {
  if (isMine === true) return { spawn: false, reason: 'mine-bands' };
  if (beacons?.mine === true) return { spawn: false, reason: 'beacon-3-highway-open' };
  if (daysPlayed < 2 || day1IntroDone !== true) return { spawn: false, reason: 'night-1-rail' };
  if (isOutdoors !== true) return { spawn: false, reason: 'indoors' };
  if (alreadySpawnedTonight === true) return { spawn: false, reason: 'already-spawned' };
  if (!(minute >= MIDNIGHT_MINUTE && minute < DAY_END_MINUTE)) return { spawn: false, reason: 'not-midnight' };
  return { spawn: true, reason: 'midnight-wailer' };
}

/** M10: Fog Nights fall every third night from Night 3 (daysPlayed 3, 6, 9, …). */
export const FOG_NIGHT_EVERY = 3;

/**
 * M10 (Nightfield): is tonight a Fog Night? Deterministic over the save's day counter and flags —
 * no RNG, no stored state. A Fog Night is every third night from Night 3 on (`daysPlayed >= 3 &&
 * daysPlayed % 3 === 0`), once the Day-1 onboarding has closed and while Beacon #3 has not lifted
 * the valley fog. On a Fog Night the shell warns at the 17:30 bell and nightfall, thickens the
 * night fog, and sends extra Blight-Crawlers onto the Homestead field to hunt unlit crops.
 *
 * @param {object} [state]
 * @param {number} [state.daysPlayed=1] 1-based day counter (Night N is played during Day N)
 * @param {boolean} [state.day1IntroDone=false] the Day-1 onboarding closed flag
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }|null} [state.beacons=null]
 * @param {number} [state.cycle=0] M16 (Q-194): the echo cycle — on NG+ (cycle >= 1) Fog Nights
 *   fall every second night on odd nights from Night 3 (3, 5, 7, ...; Storm Nights 4, 10, 16 stay
 *   even and keep their precedence). 0/omitted keeps the M10 cadence exactly.
 * @returns {{ active: boolean, reason: string }}
 */
export function fogNightAt({ daysPlayed = 1, day1IntroDone = false, beacons = null, cycle = 0 } = {}) {
  if (beacons?.mine === true) return { active: false, reason: 'beacon-3-highway-open' };
  if (day1IntroDone !== true) return { active: false, reason: 'day-1-onboarding' };
  if (!(Number.isInteger(daysPlayed) && daysPlayed >= FOG_NIGHT_EVERY)) {
    return { active: false, reason: 'clear-night' };
  }
  // M16 (Q-194): echo cycles tighten the cadence to every second night (odd nights 3, 5, 7, ...).
  const onCadence = normalizeEchoCycle(cycle) > 0
    ? echoFogNightDue(daysPlayed, cycle)
    : daysPlayed % FOG_NIGHT_EVERY === 0;
  if (!onCadence) return { active: false, reason: 'clear-night' };
  return { active: true, reason: 'fog-night' };
}