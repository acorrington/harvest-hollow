/**
 * valleyRemembers.js — M16 (Q-194): the pure New Game+ / echo rules for "The Valley Remembers".
 *
 * A finished run (the Highway Exit's `gameWon` / endless mode) can be begun again as an **Echo
 * Cycle**: the save carries one optional integer, `progression.cycle` (absent/0 on an ordinary
 * run), and EVERYTHING the valley remembers is derived from that one number — no extra persisted
 * echo bag, no new save version:
 *
 *   - **A Beacon already lit** — Beacon #1 at the Homestead starts the cycle burning
 *     (`echoBeaconPreset(cycle) === 'homestead'`); its world topology and static light land on the
 *     fresh-run rollback. Beacon #3 is never pre-lit (it would lift the fog and silence the night).
 *   - **An extra Wailer** — `echoWailerCount(cycle)` = 1 + min(2, cycle) Wailers rise at midnight
 *     (2 on Echo Cycle 1, 3 from Cycle 2 on).
 *   - **A townsperson who remembers your name** — Marge's first conversation of the cycle uses her
 *     `remembers` dialogue pool (`echoesFor(cycle).remembersNpc === 'marge'`).
 *   - **Harder fog nights** — echo fog nights fall on odd nights from Night 3 (3, 5, 7, … every
 *     second night — Storm Nights 4, 10, 16 stay even and keep their precedence), carry
 *     `echoFogWaveBonus(cycle)` extra Homestead crop-wave Crawlers (2 base cap + 0/1/2) and thicken
 *     the fog-wall banks by `echoFogDensityScale(cycle)` (1 / 1.15 / 1.30).
 *
 * Pure and headless: no imports, no DOM, no engine, no session. See `docs/quirks.md` Q-194.
 *
 * @module progression/valleyRemembers
 */

/** Frozen tuning for the echo cycles. */
export const ECHO_RULES = Object.freeze({
  /** Highest cycle the sanitizer accepts (a corrupt save can never loop forever). */
  maxCycle: 99,
  /** At most two extra Wailers on top of the base one (3 total). */
  maxExtraWailers: 2,
  /** At most two extra Homestead fog-wave Crawlers on top of the base wave cap (4 total). */
  maxFogWaveBonus: 2,
  /** Extra fog-wave Crawlers per cycle (capped by maxFogWaveBonus). */
  fogWaveBonusPerCycle: 1,
  /** Fog-wall density added per cycle (1.00 -> 1.15 -> 1.30, flat after cycle 2). */
  fogDensityStep: 0.15,
  /** Cap on the fog density bonus (1.30). */
  maxFogDensityBonus: 0.30,
  /** Echo fog nights fall every second night ... */
  echoFogEvery: 2,
  /** ... odd nights from Night 3 (3, 5, 7, ... — never Storm Nights 4, 10, 16). */
  echoFogFirstNight: 3,
  /** The Beacon that starts an echo cycle already lit. */
  beaconPreset: 'homestead',
  /** The townsperson whose first conversation remembers the farmer. */
  remembersNpc: 'marge',
});

/**
 * Sanitize an echo cycle value: non-negative integer, capped at `maxCycle`; anything corrupt
 * (negative, fractional, NaN, string) degrades to 0 (an ordinary run).
 * @param {unknown} value
 * @returns {number}
 */
export function normalizeEchoCycle(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) return 0;
  if (!(value > 0)) return 0;
  return Math.min(ECHO_RULES.maxCycle, value);
}

/**
 * The echo cycle carried by a progression bag (0 for an ordinary first run).
 * @param {{ cycle?: number }|null|undefined} progression
 * @returns {number}
 */
export function echoCycle(progression) {
  return normalizeEchoCycle(progression?.cycle);
}

/**
 * The cycle a New Game+ begun from this progression lands on (1 after a first win, +1 per echo
 * run; capped at `ECHO_RULES.maxCycle`).
 * @param {{ cycle?: number }|null|undefined} progression
 * @returns {number}
 */
export function nextEchoCycle(progression) {
  const current = echoCycle(progression);
  return Math.min(ECHO_RULES.maxCycle, current + 1);
}

/**
 * How many Wailers rise at midnight on this cycle: 1 (ordinary) + up to two echo Wailers.
 * @param {number} [cycle=0]
 * @returns {number}
 */
export function echoWailerCount(cycle = 0) {
  return 1 + Math.min(ECHO_RULES.maxExtraWailers, normalizeEchoCycle(cycle));
}

/**
 * The Beacon that starts this cycle already lit, or null on an ordinary run.
 * @param {number} [cycle=0]
 * @returns {'homestead'|null}
 */
export function echoBeaconPreset(cycle = 0) {
  return normalizeEchoCycle(cycle) > 0 ? ECHO_RULES.beaconPreset : null;
}

/**
 * Extra Homestead fog-wave Crawlers for this cycle (added on top of `FOG_NIGHT_WAVE_CAP`).
 * @param {number} [cycle=0]
 * @returns {number}
 */
export function echoFogWaveBonus(cycle = 0) {
  return Math.min(ECHO_RULES.maxFogWaveBonus, normalizeEchoCycle(cycle) * ECHO_RULES.fogWaveBonusPerCycle);
}

/**
 * Multiplier on the fog-wall bank/veil strength for echo fog nights (1 on an ordinary run).
 * @param {number} [cycle=0]
 * @returns {number}
 */
export function echoFogDensityScale(cycle = 0) {
  return 1 + Math.min(ECHO_RULES.maxFogDensityBonus, normalizeEchoCycle(cycle) * ECHO_RULES.fogDensityStep);
}

/**
 * Is this day an echo fog night? Only on echo cycles (cycle >= 1), on odd nights from Night 3
 * (3, 5, 7, ...) — so the M13 Storm Nights (4, 10, 16, ...) stay even and keep their precedence.
 * The fog-night gate's other conditions (Beacon #3, Day-1 onboarding) live in `fogNightAt`.
 * @param {number} daysPlayed
 * @param {number} [cycle=0]
 * @returns {boolean}
 */
export function echoFogNightDue(daysPlayed, cycle = 0) {
  if (!(normalizeEchoCycle(cycle) > 0)) return false;
  if (!Number.isInteger(daysPlayed)) return false;
  return daysPlayed >= ECHO_RULES.echoFogFirstNight
    && daysPlayed % ECHO_RULES.echoFogEvery === ECHO_RULES.echoFogFirstNight % ECHO_RULES.echoFogEvery;
}

/**
 * The full derived descriptor for one cycle — everything the shell needs to apply the echoes,
 * derived from the single `cycle` number (nothing else is stored).
 * @param {number|object} [cycleOrProgression=0] a cycle number, or a progression bag (reads `.cycle`)
 * @returns {{
 *   cycle: number, active: boolean, label: string, beaconPreset: 'homestead'|null,
 *   wailersPerNight: number, extraWailers: number, fogWaveBonus: number, fogDensityScale: number,
 *   remembersNpc: string|null
 * }}
 */
export function echoesFor(cycleOrProgression = 0) {
  const raw = typeof cycleOrProgression === 'object' && cycleOrProgression !== null
    ? cycleOrProgression.cycle
    : cycleOrProgression;
  const cycle = normalizeEchoCycle(raw);
  const active = cycle > 0;
  const wailersPerNight = echoWailerCount(cycle);
  return {
    cycle,
    active,
    label: active ? `Echo Cycle ${cycle}` : 'First Run',
    beaconPreset: echoBeaconPreset(cycle),
    wailersPerNight,
    extraWailers: wailersPerNight - 1,
    fogWaveBonus: echoFogWaveBonus(cycle),
    fogDensityScale: echoFogDensityScale(cycle),
    remembersNpc: active ? ECHO_RULES.remembersNpc : null,
  };
}

/**
 * The fresh-run rollback toast line: the KeyR line on an ordinary run, or the echo-cycle welcome
 * naming what the valley remembers.
 * @param {number} [cycle=0]
 * @returns {string}
 */
export function echoStartToast(cycle = 0) {
  const e = echoesFor(cycle);
  if (!e.active) return 'Fresh farm, same seed.';
  const wailers = `${e.wailersPerNight} Wailers`;
  return `Echo Cycle ${e.cycle}: the valley remembers. Beacon #1 already burns, Marge remembers your name, `
    + `${wailers} rise at midnight, and fog nights run thicker.`;
}
