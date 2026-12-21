/**
 * selectDialoguePool.js — the five-bucket dialogue selector for Harvest Hollow's townsfolk: a pure
 * function that answers "which pool, and which line" from the interaction context. The priority
 * order is the one the architecture consult settled (Q2):
 *
 *   lockedDoorKnock > remembers > firstMeeting > beaconReactions > afterBeacon > preCurfewWarning >
 *   wailerNight > weather > harvest > beaconLit > daytimeChatter
 *
 * `remembers` (M16, Q-194) is the echo-cycle gate: a townsperson who remembers the farmer from a
 * previous run (Marge, on New Game+) answers the FIRST conversation of the cycle from their
 * `remembers` pool instead of `firstMeeting`; once `met` flips, the ordinary pools take over.
 *
 * so a knock on a locked door always wins over everything else, a first meeting always wins over
 * chatter, and the amber-hour warning always beats the daytime/state pools. The M12 state
 * commentary pools (`wailerNight`, `weather`, `harvest`, `beaconLit`) alternate with the rotating
 * daytime pool on conversation parity and rotate among themselves, so a permanent condition (a lit
 * Beacon, produce carried all day) can never permanently shadow daytime chatter or another state
 * line. The selector never mutates anything — it reads the context and answers, and the shell
 * persists the first-meeting flag after the conversation runs.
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
  'remembers', // M16 (Q-194): echo-cycle first conversation — beats firstMeeting, yields to a locked-door knock
  'firstMeeting',
  'beaconReactions',
  'afterBeacon',
  'preCurfewWarning',
  'wailerNight',
  'weather',
  'harvest',
  'beaconLit',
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
 * @param {boolean} [context.remembers=false] M16 (Q-194): on an echo (New Game+) cycle this NPC
 *   remembers the farmer from a previous run — used only while not yet met, when the NPC's
 *   `remembers` pool replaces `firstMeeting`
 * @param {boolean} [context.nearBeacon=false] the player is standing near a beacon
 * @param {boolean} [context.afterBeacon=false] M11: a Beacon was relit in the last two days — the
 *   townsfolk's `afterBeacon` afterglow pool beats pre-curfew/daytime chatter (not a first meeting
 *   or a locked-door knock, and a lit-beacon proximity reaction still wins)
 * @param {number} [context.beaconsLit=0] M12: how many of the three Beacons are lit (0..3); when
 *   above zero the `beaconLit` pool answers with line `beaconsLit - 1` (1/2/3 flame comments)
 * @param {boolean} [context.wailerNight=false] M12: a Wailer walked last night — the `wailerNight`
 *   pool
 * @param {boolean} [context.raining=false] M12: it is raining — the `weather` pool
 * @param {boolean} [context.carryingHarvest=false] M12: the farmer carries harvested produce — the
 *   `harvest` pool
 * @param {number} [context.rotation=0] the daytime-chatter rotation index
 * @returns {{ pool: string, line: string, index: number, lines: ReadonlyArray<string> }}
 *   the winning pool's id, the chosen line, its index within the pool, and the pool's full lines
 */
export function selectDialoguePool(npc, context) {
  const {
    minute, lockedDoor = false, met = false, remembers = false, nearBeacon = false, afterBeacon = false,
    beaconsLit = 0, wailerNight = false, raining = false, carryingHarvest = false, rotation = 0,
  } = context;
  const pools = npc.dialogue;

  // The gate order IS the priority: lockedDoorKnock first, daytimeChatter as the fall-through.
  if (lockedDoor) return pick(pools.lockedDoorKnock, 'lockedDoorKnock', rotation);
  // M16 (Q-194): an echo-cycle first conversation — only while not yet met, and only when the NPC
  // actually carries a `remembers` pool (Marge); everyone else falls through to firstMeeting.
  if (!met && remembers === true && Array.isArray(pools.remembers) && pools.remembers.length > 0) {
    return pick(pools.remembers, 'remembers', rotation);
  }
  if (!met) return pick(pools.firstMeeting, 'firstMeeting', rotation);
  if (nearBeacon) return pick(pools.beacon, 'beaconReactions', rotation);
  if (afterBeacon) return pick(pools.afterBeacon, 'afterBeacon', rotation);
  // The amber-hour warning is an hour reaction too, and the most actionable line in its window:
  // it beats the permanent M12 state pools so a lit Beacon / carried produce cannot bury it.
  if (isPreCurfewHour(minute)) return pick(pools.preCurfew, 'preCurfewWarning', rotation);

  // M12 state commentary: collect the active pools in priority order, then alternate with the
  // daytime pool on conversation parity (even rotation = state line, odd = rotating daytime
  // chatter). The active state pools rotate among themselves at conversation steps 0, 2, 4, … so
  // every applicable condition gets a turn; `beaconLit` still selects its 1/2/3-flame line by
  // the lit count (not by conversation rotation).
  const r = Number.isInteger(rotation) ? rotation : 0;
  const activeState = [];
  if (wailerNight) activeState.push('wailerNight');
  if (raining) activeState.push('weather');
  if (carryingHarvest) activeState.push('harvest');
  if (Number.isInteger(beaconsLit) && beaconsLit > 0) activeState.push('beaconLit');
  if (activeState.length > 0 && ((r % 2) + 2) % 2 === 0) {
    const stateTurn = Math.floor(r / 2);
    const chosen = activeState[((stateTurn % activeState.length) + activeState.length) % activeState.length];
    if (chosen === 'beaconLit') return pick(pools.beaconLit, 'beaconLit', beaconsLit - 1);
    if (chosen === 'wailerNight') return pick(pools.wailerNight, 'wailerNight', stateTurn);
    if (chosen === 'weather') return pick(pools.weather, 'weather', stateTurn);
    return pick(pools.harvest, 'harvest', stateTurn);
  }
  // With state active, the odd turns are the state/chat alternation's daytime half, so index them
  // by the alternation turn (stateTurn = floor(r / 2)) rather than raw r — that walks every
  // daytime line in order even if a future NPC has an even-length daytime pool. With no state
  // active, ordinary consecutive conversations keep using rotation directly.
  return pick(pools.daytime, 'daytimeChatter', activeState.length > 0 ? Math.floor(r / 2) : r);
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