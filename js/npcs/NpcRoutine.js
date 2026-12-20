/**
 * NpcRoutine.js — the three-state daily routine machine for Harvest Hollow's townsfolk: a pure
 * derivation of "where is this NPC and what state are they in" from the single stored clock minute,
 * with no state of its own. The headless suites walk the whole day minute by minute against it.
 *
 * The three states and their boundaries live in {@link ROUTINE_STATES} (`townsfolkData.js`):
 *
 *   work    6:00 AM – 12:00 PM   at the NPC's place of work
 *   errand  12:00 PM – 6:00 PM   out and about at the Crossroads
 *   indoor  6:00 PM – 2:00 AM    back inside, locked in at the curfew bell
 *
 * The boundaries are half-open `[start, end)` so a minute lands in exactly one state, and the last
 * state's `end` (minute 1560, pass-out) is exclusive — at pass-out the day rolls over and the clock
 * resets to dawn, so the machine never has to answer "what state is 26:00 in".
 *
 * The anchor is a fixed tile per state (Q5 — no pathfinding in Milestone 3): when the minute crosses
 * a boundary the NPC simply appears at the next state's anchor. The shell reads {@link routineAt} and
 * parks the {@link NpcActor} there; nothing walks.
 *
 * Nothing here touches the DOM, the engine or the session.
 *
 * @module js/npcs/NpcRoutine
 */
import { ROUTINE_STATES, INDOOR_START_MINUTE, DAY_END_MINUTE } from './townsfolkData.js';
import { OVERWORLD_KEY } from '../world/overworld.js';

/** Milestone 9: the commute windows — half-open [start, end) in absolute minutes. The noon walk
 * (work -> errand) spans [705, 735); the evening walk home (errand -> indoor) spans [1050, 1080),
 * starting at the 17:30 bell and ending exactly at the 18:00 curfew so nobody strolls after lock. */
export const COMMUTE_WINDOWS = Object.freeze({
  noon: Object.freeze({ start: 705, end: 735, to: 'errand' }),
  evening: Object.freeze({ start: 1050, end: 1080, to: 'indoor' }),
});

/**
 * The routine state id at a minute — `'work'`, `'errand'` or `'indoor'`.
 *
 * The windows are half-open `[start, end)`: minute 720 (noon) is already `errand`, minute 1080 (the
 * bell) is already `indoor`. A minute before dawn or after pass-out (the clock only ever stores
 * 360..1560, but the machine stays honest if handed one) answers `'indoor'` — the safest default,
 * the state a townsfolk is in when the world is dark and doors are locked.
 *
 * @param {number} minute the absolute minute (360..1560)
 * @returns {'work'|'errand'|'indoor'} the state id
 */
export function routineStateAt(minute) {
  for (const state of ROUTINE_STATES) {
    if (minute >= state.start && minute < state.end) return state.id;
  }
  return 'indoor';
}

/**
 * The full routine answer at a minute: the state id plus the anchor (location + tile) the NPC holds
 * in that state. This is the one call the shell makes per frame per NPC.
 *
 * @param {object} npc a {@link import('./townsfolkData.js').TOWNSFOLK} entry (reads `npc.routine`)
 * @param {number} minute the absolute minute
 * @returns {{ state: 'work'|'errand'|'indoor', location: string, tile: { x: number, y: number } }}
 *   where the NPC is — `location` the location key, `tile` the fixed anchor tile in it
 */
export function routineAt(npc, minute) {
  // Milestone 9: a daytime stop inside one of the new interiors (e.g. Clara tending the
  // Greenhouse beds, Vance looking in on the Clinic) wins over the state anchor inside its window.
  if (Array.isArray(npc.stops)) {
    for (const stop of npc.stops) {
      if (minute >= stop.start && minute < stop.end) {
        return { state: 'stop', location: stop.location, tile: { x: stop.tile.x, y: stop.tile.y } };
      }
    }
  }
  const state = routineStateAt(minute);
  const anchor = npc.routine[state];
  return { state, location: anchor.location, tile: { x: anchor.tile.x, y: anchor.tile.y } };
}

/**
 * Position along a polyline route at distance `d` tiles from its start (fractional tile coords).
 * @param {ReadonlyArray<ReadonlyArray<number>>} route [[x,y], ...] corners of orthogonal segments
 * @param {number} d @returns {{ x: number, y: number }}
 */
function pointAlongRoute(route, d) {
  let remaining = Math.max(0, d);
  for (let i = 0; i + 1 < route.length; i++) {
    const [ax, ay] = route[i];
    const [bx, by] = route[i + 1];
    const len = Math.abs(bx - ax) + Math.abs(by - ay);
    if (len <= 0) continue;
    if (remaining <= len) {
      const t = remaining / len;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
    }
    remaining -= len;
  }
  const last = route[route.length - 1];
  return { x: last[0], y: last[1] };
}

/** Total tile length of a route. */
function routeLength(route) {
  let total = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    total += Math.abs(route[i + 1][0] - route[i][0]) + Math.abs(route[i + 1][1] - route[i][1]);
  }
  return total;
}

/**
 * Milestone 9: is the NPC walking between anchors right now? The noon walk (work -> errand, half-open
 * [705, 735)) follows the NPC's `commuteRoute` (work landing -> errand tile) forward; the evening
 * walk home (errand -> indoor, half-open [1050, 1080)) follows it back to the landing and arrives
 * exactly at the 18:00 curfew. Returns null outside both windows.
 * @param {object} npc a TOWNSFOLK entry with `commuteRoute`
 * @param {number} minute @returns {{ location: string, state: 'commute', to: 'errand'|'indoor', tile: {x:number,y:number}, fx: number, fy: number }|null}
 */
export function commuteAt(npc, minute) {
  const route = npc?.commuteRoute;
  if (!Array.isArray(route) || route.length < 2) return null;
  let active = null;
  for (const w of Object.values(COMMUTE_WINDOWS)) {
    if (minute >= w.start && minute < w.end) {
      active = w;
      break;
    }
  }
  if (active == null) return null;
  const total = routeLength(route);
  const progress = (minute - active.start) / (active.end - active.start); // 0..1
  const d = active.to === 'errand' ? progress * total : (1 - progress) * total;
  const p = pointAlongRoute(route, d);
  // Q-167: the walk facing (FACING: 0 up, 1 right, 2 down, 3 left) from the route's local
  // direction — sampled a hair ahead/behind so corners face the new leg the moment the walker
  // turns. A zero-length route falls back to its last segment; a stationary point faces down.
  const ahead = pointAlongRoute(route, Math.min(total, d + 0.05));
  const behind = pointAlongRoute(route, Math.max(0, d - 0.05));
  // `d` grows along the route on the noon walk and shrinks on the evening walk home, so the
  // motion direction (what the walker faces) is the d-derivative times the travel sign.
  const travelSign = active.to === 'errand' ? 1 : -1;
  let dx = (ahead.x - behind.x) * travelSign;
  let dy = (ahead.y - behind.y) * travelSign;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
    const a = route[route.length - 2];
    const b = route[route.length - 1];
    dx = (b[0] - a[0]) * travelSign;
    dy = (b[1] - a[1]) * travelSign;
  }
  const facing = Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9
    ? 2
    : Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
  return {
    location: OVERWORLD_KEY,
    state: 'commute',
    to: active.to,
    tile: { x: Math.round(p.x), y: Math.round(p.y) },
    fx: p.x,
    fy: p.y,
    facing,
  };
}

/**
 * Is the NPC indoors (and therefore unreachable through their door) at a minute? True from the
 * curfew bell onward — the same instant the town doors lock — which is what the shell checks before
 * it offers a Talk action instead of a Locked-Door Knock.
 *
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isIndoor(minute) {
  return minute >= INDOOR_START_MINUTE;
}

/**
 * The minute the day's routine resets — pass-out, minute 1560. The shell's day-rollover handler reads
 * this to know when the clock wraps back to dawn (360) and every NPC returns to their work anchor.
 * @type {number}
 */
export const ROUTINE_RESET_MINUTE = DAY_END_MINUTE;