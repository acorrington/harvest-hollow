/**
 * selectDialoguePool.js — the five-bucket dialogue selector for Harvest Hollow's townsfolk: a pure
 * function that answers "which pool, and which line" from the interaction context. The priority
 * order is the one the architecture consult settled (Q2):
 *
 *   lockedDoorKnock > firstMeeting > beaconReactions > afterBeacon > preCurfewWarning > daytimeChatter
 *
 * so a knock on a locked door always wins over everything else, a first meeting always wins over
 * chatter, and the amber-hour warning always beats the daytime pool. The selector never mutates
 * anything — it reads the context and answers, and the shell persists the first-meeting flag after
 * the conversation runs.
 *
 * The pools are the five buckets in {@link import('./townsfolkData.js').TOWNSFOLK}[id].dialogue:
 *
 *   lockedDoorKnock  the NPC is indoors and the player is outside their locked door (6 PM — 2 AM)
 *   firstMeeting     the player has never spoken to this NPC (the shell flips `met` afterwards)
 *   beaconReactions  the player is standing near a beacon
 *   afterBeacon      M11: a Beacon was relit in the last two days (the `afterBeacon` pool)
 *   preCurfewWarning the amber hour, 4 PM — 6 PM (minute 960 — 1080)
 *   daytimeChatter   the default — 2–3 rotating lines, 6 AM – 4 PM and any fallback hour
 *
 * `daytimeChatter` rotates: the caller passes a `rotation` integer (the shell increments it per
 * conversation, or derives it from the day) and the selector picks `lines[rotation % lines.length]`,
 * so consecutive talks say different things without any stored state.
 *
 * Nothing here touches the DOM, the engine or the session.
 *
 * @module js/npcs/selectDialoguePool
 */
import { AMBER_MINUTE } from '../lighting/HollowClock.js';
import { INDOOR_START_MINUTE } from './townsfolkData.js';

/** The pool ids, in priority order — the first one whose gate passes wins. @type {ReadonlyArray<string>} */
export const POOL_PRIORITY = Object.freeze([
  'lockedDoorKnock',
  'firstMeeting',
  'beaconReactions',
  'afterBeacon',
  'preCurfewWarning',
  'daytimeChatter',
]);

/**
 * The amber hour's start — 4 PM, minute 960 — where the pre-curfew warning pool takes over from the
 * daytime chatter. Same threshold the HUD clock turns amber ({@link
 * import('../lighting/HollowClock.js').AMBER_MINUTE}).
 * @type {number}
 */
export const PRE_CURFEW_START_MINUTE = AMBER_MINUTE;
/** The pre-curfew window's end — the bell, minute 1080, where doors lock. @type {number} */
export const PRE_CURFEW_END_MINUTE = INDOOR_START_MINUTE;

/**
 * Is the minute inside the pre-curfew warning window — the amber hour, 4 PM – 6 PM? Half-open
 * `[960, 1080)`: minute 960 (4 PM) is already amber, minute 1080 (the bell) is already locked.
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isPreCurfewHour(minute) {
  return minute >= PRE_CURFEW_START_MINUTE && minute < PRE_CURFEW_END_MINUTE;
}

/**
 * Pick the dialogue pool and line for an interaction. Pure: reads the context, answers, mutates
 * nothing. The first gate that passes in {@link POOL_PRIORITY} order wins.
 *
 * @param {object} npc a {@link import('./townsfolkData.js').TOWNSFOLK} entry (reads `npc.dialogue`)
 * @param {object} context the interaction context:
 * @param {number} context.minute the absolute minute (360..1560)
 * @param {boolean} [context.lockedDoor=false] the NPC is indoors and the player is outside their locked door
 * @param {boolean} [context.met=false] the player has spoken to this NPC before (persisted flag)
 * @param {boolean} [context.nearBeacon=false] the player is standing near a beacon
 * @param {boolean} [context.afterBeacon=false] M11: a Beacon was relit in the last two days — the
 *   townsfolk's `afterBeacon` afterglow pool beats pre-curfew/daytime chatter (not a first meeting
 *   or a locked-door knock, and a lit-beacon proximity reaction still wins)
 * @param {number} [context.rotation=0] the daytime-chatter rotation index
 * @returns {{ pool: string, line: string, index: number, lines: ReadonlyArray<string> }}
 *   the winning pool's id, the chosen line, its index within the pool, and the pool's full lines
 */
export function selectDialoguePool(npc, context) {
  const { minute, lockedDoor = false, met = false, nearBeacon = false, afterBeacon = false, rotation = 0 } = context;
  const pools = npc.dialogue;

  // The gate order IS the priority: lockedDoorKnock first, daytimeChatter as the fall-through.
  if (lockedDoor) return pick(pools.lockedDoorKnock, 'lockedDoorKnock', rotation);
  if (!met) return pick(pools.firstMeeting, 'firstMeeting', rotation);
  if (nearBeacon) return pick(pools.beacon, 'beaconReactions', rotation);
  if (afterBeacon) return pick(pools.afterBeacon, 'afterBeacon', rotation);
  if (isPreCurfewHour(minute)) return pick(pools.preCurfew, 'preCurfewWarning', rotation);
  return pick(pools.daytime, 'daytimeChatter', rotation);
}

/**
 * Choose one line from a pool by rotation. A pool is never empty in {@link TOWNSFOLK}, but the
 * modulo keeps the selector honest if a future pool is — it answers the first line rather than
 * `undefined`.
 * @param {ReadonlyArray<string>} lines the pool's lines
 * @param {string} pool the pool id (for the answer)
 * @param {number} rotation the rotation index
 * @returns {{ pool: string, line: string, index: number, lines: ReadonlyArray<string> }}
 */
function pick(lines, pool, rotation) {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { pool, line: '', index: -1, lines: lines ?? [] };
  }
  const index = ((rotation % lines.length) + lines.length) % lines.length; // negative-safe modulo
  return { pool, line: lines[index], index, lines };
}