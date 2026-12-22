/**
 * cueRules.js — Milestone 6's audio rules: the curfew-bell schedule, the dusk-cricket ambient and
 * its Hollowed silence rule, and the one-shot cue vocabulary the shell's `AudioManager` dispatches.
 *
 * The M6 layering split this module exists to keep (Gate-1 consult, thread a5402760):
 *
 *   - THIS side (`js/audio/`) is pure state arithmetic and tuning — the clock marks, the silence
 *     radius, the fade band, the bell latch. No `AudioContext`, no `window`, no DOM: the audit's
 *     sim-boundary check enforces it mechanically, and `tests/verify-milestone6.mjs` exercises the
 *     whole evening minute by minute. It is the audio cousin of `js/lighting/Lantern.js` (fuel
 *     arithmetic) and `js/lighting/HollowClock.js` (the day's thresholds).
 *   - THAT side (`games/harvest-hollow/audio/AudioManager.js`) owns the Web Audio graph — the
 *     synthesis, the first-gesture unlock, the master-gain mute ramps — and asks this module what
 *     may play. The manager never decides a rule; it renders one.
 *
 * The clock marks come straight from `js/lighting/HollowClock.js` — the cricket window IS the
 * night window (nightfall 19:30 to the 2:00 AM pass-out), and the bell IS the curfew minute
 * (18:00) — so the audio system can never drift from the world's own idea of dusk. Every other
 * tuning constant lives HERE, because `js/` may not import the shell's `constants.js`.
 *
 * The silence rule is a distance ramp, not a switch: crickets hold full gain from
 * {@link CRICKET_FADE_START_TILES} (12) tiles inward, fade linearly, and reach DEAD silence
 * (gain exactly 0) at {@link HOLLOWED_SILENCE_RADIUS_TILES} (8) tiles and closer. The boundary is
 * deliberately inclusive — a Hollowed standing at EXACTLY 8.0 tiles silences the night — because
 * the Night-1 rail watcher parks at exactly that standoff from the Homestead porch
 * (`NIGHT1_RAIL.dormantStare.standoffTiles`), and the approach-to-the-treeline hush is the
 * point of the effect.
 *
 * @module js/audio/cueRules
 */
import { CURFEW_MINUTE, NIGHTFALL_MINUTE, DAY_END_MINUTE } from '../lighting/HollowClock.js';
// (Q-174 note: DAY_END_MINUTE bounds the night soundtrack mood; the mine mood ignores the clock.)

// ---------------------------------------------------------------------------
// Tuning constants (the shell's constants.js stays out of reach — js/ boundary)
// ---------------------------------------------------------------------------

/**
 * The distance, in tiles, at which the crickets go DEAD SILENCE and stay silent. Inclusive:
 * `nearestHollowedTiles <= 8` answers gain 0 (the boundary the rail watcher's 8-tile standoff
 * lands exactly on).
 * @type {number}
 */
export const HOLLOWED_SILENCE_RADIUS_TILES = 8;

/**
 * The distance, in tiles, at which the crickets still hold FULL gain. Between this and
 * {@link HOLLOWED_SILENCE_RADIUS_TILES} the gain ramps linearly down to zero, so the hush reads
 * as an approach, not a cut.
 * @type {number}
 */
export const CRICKET_FADE_START_TILES = 12;

/**
 * How many slow tolls the 6:00 PM curfew bell sounds in one ringing — the AudioManager spaces
 * them; this module only names the count.
 * @type {number}
 */
export const CURFEW_BELL_TOLLS = 3;

/**
 * The one-shot cue vocabulary the shell dispatches to the AudioManager. The ambient cricket loop
 * is NOT here — it is a sustained state ({@link cricketAmbient}), not an event. The names are the
 * AudioManager's dispatch keys; an unknown name is a shell bug the manager toasts, never a crash.
 * @type {readonly string[]}
 */
export const AUDIO_CUES = Object.freeze([
  'curfewBell', // 6:00 PM — CURFEW_BELL_TOLLS slow synthesized tolls, outdoors only
  'torchSnuff', // a live torch/ward light snuffed — muffled hiss + low thud
  'torchBurnout', // a torch died on the dawn tick (the DAY_ADVANCED burn count) — same family
  'till', // hoe on soil
  'chop', // axe on wood
  'clink', // pickaxe on stone/ore
  'slash', // sword swing
  'pickup', // debris/forage into the pack
  'doorCreak', // entering a door / building
  'warpWhoosh', // the Highway Loop Warp's soft wind
  'wailerScream', // Q-172: The Wailer's distant ambient night scream
  'wailerWindup', // Q-172: the 1.3 s rising wail wind-up (the fair warning)
  'wailerBurst', // Q-172: the scream burst release
  'watcherWhisper', // Q-192: Night-1 rail watcher whisper/flinch
  'thunder', // Q-192: Storm Night lightning roll
  'bellEcho', // Q-193: distant echo of the curfew / eve bell
  'beaconChime', // Q-193: music-box arpeggio when a Beacon relights
  'porchKnock', // M19 (Q-197): three slow knocks at the farmhouse door on a Storm Night
]);

// ---------------------------------------------------------------------------
// Q-174: the adaptive soundtrack rules (mood + monster threat)
// ---------------------------------------------------------------------------

/** Tiles at which a nearby monster starts raising the threat layer. */
export const MUSIC_THREAT_START_TILES = 12;
/** Tiles at which the threat layer reaches full strength. */
export const MUSIC_THREAT_FULL_TILES = 3;
/** How much the active mood bus ducks at full threat (1 - factor * threat). */
export const MUSIC_DUCK_FACTOR = 0.4;
/** Step length of the AudioManager's procedural note sequencer, seconds. */
export const MUSIC_STEP_SECONDS = 0.42;

/** Per-archetype threat weight: the Wailer is felt earliest/strongest, then the heavier Hollowed/Dweller. */
export const MUSIC_ARCHETYPE_THREAT_WEIGHT = Object.freeze({
  wailer: 1.0,
  hollowed: 0.9,
  deepDweller: 0.85,
  blightCrawler: 0.75,
  wispLure: 0.75,
  slime: 0.75,
});

/** The three mood buses (day outdoors/interiors, night outdoors, mine/shafts). */
export const MUSIC_MOODS = Object.freeze(['day', 'night', 'mine']);

/**
 * Q-174: the sparse procedural melody per mood (one note per {@link MUSIC_STEP_SECONDS} step;
 * `null` is a rest). Day is a warm C-major pentatonic phrase; night is a colder minor/diminished
 * line; the mine is a hollow low drone line with long silences.
 * @type {Readonly<Record<string, ReadonlyArray<number|null>>>}
 */
export const MUSIC_MELODIES = Object.freeze({
  // Q-177: the day track is a 12-step gentle phrase followed by 20 steps of silence (a real break
  // between tunes, with soft bird chirps filling the rests in the AudioManager) — never a
  // continuous drone note underneath.
  day: Object.freeze([
    261.63, null, 329.63, 392.0, 440.0, null, 392.0, 329.63, 293.66, 349.23, 392.0, null,
    null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  ]),
  // Q-193: the dusk variation of the day track — a lower, softer 12-step phrase in the same
  // 32-step shape (the day track runs 16:00–19:30 amber/dusk and swaps to this melody).
  dusk: Object.freeze([
    196.0, null, 261.63, 293.66, 329.63, null, 293.66, 261.63, 233.08, 261.63, 293.66, null,
    null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  ]),
  night: Object.freeze([
    220.0, null, null, 207.65, null, null, 261.63, null,
    233.08, null, null, 196.0, null, null, 174.61, null,
  ]),
  mine: Object.freeze([
    110.0, null, null, null, 146.83, null, null, 155.56,
    null, null, null, 98.0, null, null, 116.54, null,
  ]),
});

/**
 * Q-174: what the adaptive soundtrack should be doing right now. Pure over its inputs.
 *
 *   - `mood`: `'mine'` for the Mine lobby and every shaft (whatever the clock); otherwise `'night'`
 *     when outdoors from nightfall to the 2:00 AM pass-out; otherwise `'day'` (day outdoors and
 *     all cozy interiors).
 *   - `threat`: 0 with no live monster, ramping linearly from 0 at 12 tiles to 1 at 3 tiles,
 *     scaled by the nearest archetype's weight (the Wailer 1.0, Hollowed 0.9, Deep-Dweller 0.85,
 *     the lighter monsters 0.75).
 *   - `moodDuck`: the active mood bus multiplier — `1 - 0.4 * threat`, so music pulls back as the
 *     threat layer comes up.
 *   - `birds` (Q-177): true only on the outdoor daytime surface, where the AudioManager sprinkles
 *     occasional bird chirps into the day track's silent breaks; false in interiors, at night and
 *     in the Mine.
 *
 * @param {object} [state]
 * @param {number} [state.minute=0] absolute minute-of-day
 * @param {boolean} [state.isOutdoors=false] active location is an outdoor surface
 * @param {boolean} [state.isMine=false] active location is the Mine or a shaft
 * @param {number|null} [state.nearestMonsterTiles=null] tiles to nearest live monster
 * @param {string|null} [state.nearestMonsterArchetype=null] its archetype tag
 * @returns {{ mood: 'day'|'night'|'mine', threat: number, moodDuck: number, birds: boolean }}
 */
export function soundtrackAt({
  minute = 0,
  isOutdoors = false,
  isMine = false,
  nearestMonsterTiles = null,
  nearestMonsterArchetype = null,
} = {}) {
  const night = isOutdoors === true && minute >= NIGHTFALL_MINUTE && minute < DAY_END_MINUTE;
  const mood = isMine === true ? 'mine' : (night ? 'night' : 'day');
  let threat = 0;
  if (nearestMonsterTiles != null && Number.isFinite(nearestMonsterTiles)) {
    const d = Math.max(0, nearestMonsterTiles);
    if (d <= MUSIC_THREAT_FULL_TILES) threat = 1;
    else if (d < MUSIC_THREAT_START_TILES) {
      threat = (MUSIC_THREAT_START_TILES - d) / (MUSIC_THREAT_START_TILES - MUSIC_THREAT_FULL_TILES);
    }
    const weight = MUSIC_ARCHETYPE_THREAT_WEIGHT[nearestMonsterArchetype] ?? 0.75;
    threat = Math.max(0, Math.min(1, threat * weight));
  }
  const moodDuck = 1 - MUSIC_DUCK_FACTOR * threat;
  const birds = mood === 'day' && isOutdoors === true && isMine !== true;
  return { mood, threat, moodDuck, birds };
}

// ---------------------------------------------------------------------------
// The dusk cricket ambient and the Hollowed silence rule
// ---------------------------------------------------------------------------

/**
 * The cricket ambient's state for one frame: is the loop playing, and at what gain. The rules,
 * in order:
 *
 *   - INDOORS never carries crickets (the Mine, the barn, any interior) — gain 0, inactive.
 *   - The window is the night itself: nightfall (19:30, {@link NIGHTFALL_MINUTE}) to the 2:00 AM
 *     pass-out ({@link DAY_END_MINUTE}), both ends exclusive of the pass-out instant. Daytime and
 *     the pre-nightfall dusk are silent by definition.
 *   - With no Hollowed in play (`nearestHollowedTiles == null`) the loop holds FULL gain.
 *   - With one: gain is 1 at {@link CRICKET_FADE_START_TILES} (12) tiles and beyond, ramps
 *     linearly to EXACTLY 0 at {@link HOLLOWED_SILENCE_RADIUS_TILES} (8) tiles and closer
 *     (inclusive — a Hollowed at exactly 8.0 tiles silences the night).
 *
 * The caller (the shell) computes `nearestHollowedTiles` — the Euclidean tile distance to the
 * nearest LIVE Hollowed in the active location — and passes `null` when none is alive there. The
 * smooth tile distance (sim pixels / tile size) keeps the fade frame-smooth; the shell applies
 * its own short ramp on top of the returned gain so a spawned Hollowed does not snap the loop.
 *
 * @param {object} state
 * @param {number} state.minute the absolute minute-of-day (the world clock's stored value)
 * @param {boolean} state.isOutdoors true only for the open-air locations (guards BOTH the mine
 *   and any dark interior — the shell ANDs this with its own dark-location check)
 * @param {number|null} state.nearestHollowedTiles tiles to the nearest live Hollowed, or null
 * @returns {{ active: boolean, gain: number }} `active` when the loop should run at all; `gain`
 *   0..1 — the AudioManager's target, 0 meaning dead silence
 */
export function cricketAmbient({ minute, isOutdoors, nearestHollowedTiles }) {
  if (isOutdoors !== true) return { active: false, gain: 0 };
  if (minute < NIGHTFALL_MINUTE || minute >= DAY_END_MINUTE) return { active: false, gain: 0 };
  if (nearestHollowedTiles == null) return { active: true, gain: 1 };
  const d = nearestHollowedTiles;
  if (d <= HOLLOWED_SILENCE_RADIUS_TILES) return { active: true, gain: 0 };
  if (d >= CRICKET_FADE_START_TILES) return { active: true, gain: 1 };
  const t = (d - HOLLOWED_SILENCE_RADIUS_TILES) / (CRICKET_FADE_START_TILES - HOLLOWED_SILENCE_RADIUS_TILES);
  return { active: true, gain: t };
}

// ---------------------------------------------------------------------------
// The 6:00 PM curfew bell — a once-a-day crossing edge with a re-syncable latch
// ---------------------------------------------------------------------------

/**
 * The curfew bell's crossing edge for one tick. The bell rings ONCE per day, on the tick that
 * crosses {@link CURFEW_MINUTE} (18:00), and only when the farmer is OUTDOORS at the crossing —
 * a farmer in the Mine at 6:00 PM simply misses the bell, and the day's latch closes anyway (the
 * moment passed; it does not re-ring on the way out).
 *
 * The latch is the shell's `bellRungToday` flag. It is re-synced — not accumulated — on
 * {@link syncBellLatch}'s events (ADVANCE_DAY, KeyR, SNAPSHOT_IMPORTED), so an evening save load
 * never phantom-tolls: the load lands with the latch already closed and `prevMinute` already past
 * the curfew, so this edge never fires for a day whose bell the player heard before saving.
 *
 * @param {object} state
 * @param {number} state.prevMinute the minute before this tick's clock advance
 * @param {number} state.minute the minute after this tick's clock advance
 * @param {boolean} state.isOutdoors whether the farmer stands outdoors at the crossing
 * @param {boolean} state.bellRungToday the shell's persisted-per-day latch
 * @returns {{ rung: boolean, bellRungToday: boolean }} `rung` true only on the ringing tick;
 *   the latch to store back (a crossing closes it even when indoors)
 */
export function curfewBellEdge({ prevMinute, minute, isOutdoors, bellRungToday }) {
  const crossed = prevMinute < CURFEW_MINUTE && minute >= CURFEW_MINUTE;
  const rung = crossed && isOutdoors === true && bellRungToday !== true;
  return { rung, bellRungToday: bellRungToday === true || crossed };
}

/**
 * The latch's re-synced value for a fresh clock state: the bell has "already rung" exactly when
 * the clock is already at or past the curfew. The shell stores this on ADVANCE_DAY (the clock
 * resets to dawn — false), on KeyR (a fresh run — false), and on SNAPSHOT_IMPORTED (whatever the
 * loaded minute says — an 8 PM load answers true, closing the day's bell for good).
 * @param {number} minute the absolute minute-of-day
 * @returns {boolean}
 */
export function syncBellLatch(minute) {
  return minute >= CURFEW_MINUTE;
}