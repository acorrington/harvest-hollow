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

/** The night-1 rail's scripted pieces: crawler count range, the dormant-stare geometry. */
export const NIGHT1_RAIL = Object.freeze({
  crawlerCountRange: Object.freeze([1, 2]),
  dormantStare: Object.freeze({
    archetype: 'hollowed',
    /** Tiles beyond the porch light's edge the Hollowed stands at when the night begins. */
    standoffTiles: 8,
    /** Approach distance (tiles) at which the watcher melts back into the pines (Q-6). */
    meltDistance: 2.5,
  }),
});

const MINE_KEY = /^UndergroundMine\d+$/;

/**
 * Tonight's spawn plan for the shell's raid spawner. Pure over its inputs; see the module doc for
 * the precedence.
 * @param {object} [plan]
 * @param {number} [plan.daysPlayed=1] the 1-based day counter
 * @param {string} [plan.locationKey=''] the location the raid would spawn in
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
  beacons = null,
  day1IntroDone = false,
  isMidnightSurge = false,
} = {}) {
  const quiet = { allowRaid: false, roster: [], rail: null, surgeSuppressed: false, surgeActive: false };

  // 1. The mine keeps its band plan — never railed, never raid-planned, whatever the beacons say.
  if (locationKey === 'Mine' || MINE_KEY.test(locationKey)) {
    return { ...quiet, reason: 'mine-bands' };
  }

  // 2. Beacon #3 lifts the fog: the outdoor night spawns stop. (Endless keeps the mine's bands.)
  if (beacons?.mine === true) {
    return { ...quiet, reason: 'beacon-3-highway-open' };
  }

  // 3. Night 1 — the safety rail. Only the Homestead carries the scripted scare; the midnight
  //    surge is suppressed so the first night cannot escalate past it.
  if (daysPlayed === 1 && day1IntroDone !== true) {
    if (locationKey === 'Homestead') {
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
  if (locationKey === 'Homestead' && beacons?.homestead === true) {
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