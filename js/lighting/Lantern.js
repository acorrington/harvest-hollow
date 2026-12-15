/**
 * Lantern.js — the player's lantern: fuel budget, the on/off latch, the nightfall auto-light,
 * and the fuel tiers that decide the glow radius and whether it repels anything.
 *
 * Pure state arithmetic over the persisted lantern bag `{ fuel, isOn, autoOnFiredToday }` — no
 * DOM, no engine, no clock of its own; the caller feeds it the in-game minutes elapsed (derived
 * from the frame delta by the shell's time system, which is what keeps the burn rate honest at
 * any frame rate). The bag lives on `session.state.night.lantern` and rides the serializer.
 *
 * The design budget, in in-game minutes (see `HollowClock.js`):
 *
 *   - 100 fuel lasts exactly one night — nightfall (19:30) to pass-out (2:00), 390 in-game
 *     minutes, 195 real seconds at the day's 2-minutes-per-second rate.
 *   - `Lantern Oil` (+50, capped at 100) refills; lit Beacons top up free.
 *   - Tiers: fuel ≥ 25 → steady 3.5-tile `#ffb85c` glow (soft repel); 1..24 → flicker,
 *     2.0 tiles (soft repel); 0 → dim 1.0-tile aura that is NOT a repel light — an empty
 *     lantern is a candle stub, not a shield.
 *
 * The lantern burns whenever `isOn && fuel > 0` — it is NOT night-gated (the Mine is dark at
 * noon to a player holding a lit lantern); only the 19:30 auto-on latch is night-gated, and it
 * fires once per day (`autoOnFiredToday`, reset by ADVANCE_DAY).
 *
 * @module js/lighting/Lantern
 */
import { isNight, NIGHTFALL_MINUTE, DAY_END_MINUTE } from './HollowClock.js';

/** The lantern's full fuel. */
export const LANTERN_MAX_FUEL = 100;
/** One night's worth of burn: nightfall → pass-out, in in-game minutes. */
export const LANTERN_NIGHT_BURN = DAY_END_MINUTE - NIGHTFALL_MINUTE; // 390
/** Fuel burned per in-game minute while lit — 100 / 390. */
export const FUEL_PER_MINUTE = LANTERN_MAX_FUEL / LANTERN_NIGHT_BURN;
/** The `Lantern Oil` consumable's refill. */
export const OIL_REFILL = 50;
/** The flicker tier's threshold — below this the glow shrinks and flickers. */
export const FLICKER_AT = 25;

/**
 * Builds the persisted lantern bag — a fresh day, lantern dark, auto-light not yet fired.
 * @returns {{ fuel: number, isOn: boolean, autoOnFiredToday: boolean }}
 */
export function createLantern() {
  return { fuel: LANTERN_MAX_FUEL, isOn: false, autoOnFiredToday: false };
}

/**
 * Burns fuel for elapsed in-game minutes while the lantern is lit and has fuel. Mutates the bag;
 * the return is the fuel left (the shell ignores it, the tests pin it).
 * @param {{ fuel: number, isOn: boolean }} lantern the persisted bag
 * @param {number} deltaMinutes in-game minutes elapsed since the last tick
 * @returns {number} the fuel left, clamped at 0
 */
export function tickLantern(lantern, deltaMinutes) {
  if (lantern.isOn && lantern.fuel > 0 && deltaMinutes > 0) {
    lantern.fuel = Math.max(0, lantern.fuel - deltaMinutes * FUEL_PER_MINUTE);
  }
  return lantern.fuel;
}

/**
 * The `F` keybind: flips the lantern on/off. Toggling on with empty fuel is allowed — the dim
 * 1.0-tile aura is the empty-lantern state (it just doesn't repel).
 * @param {{ fuel: number, isOn: boolean }} lantern the persisted bag
 * @returns {boolean} the new `isOn`
 */
export function toggleLantern(lantern) {
  lantern.isOn = !lantern.isOn;
  return lantern.isOn;
}

/**
 * The 19:30 auto-light latch: once per day, at nightfall, a lantern with fuel lights itself. The
 * latch is consumed on the first night call either way — a lantern the player already lit by hand
 * before 19:30 counts as the night's light (the latch still clears so it never re-fires), but the
 * call answers `false` so the shell's "lights itself" toast only names a lantern that actually
 * went from dark to lit on this tick.
 * @param {{ fuel: number, isOn: boolean, autoOnFiredToday: boolean }} lantern the persisted bag
 * @param {number} minute the absolute minute (360..1560)
 * @returns {boolean} true only if this call lit a lantern that was dark (the shell toasts it)
 */
export function maybeAutoOn(lantern, minute) {
  if (lantern.autoOnFiredToday || !isNight(minute) || lantern.fuel <= 0) return false;
  lantern.autoOnFiredToday = true;
  if (lantern.isOn) return false; // already lit by hand — the latch fired, but nothing changed
  lantern.isOn = true;
  return true;
}

/**
 * Refills the lantern — the `Lantern Oil` consumable and the lit Beacons' free top-up.
 * Mutates the bag; the return tells the shell what happened (the shop row toasts the reason).
 * @param {{ fuel: number }} lantern the persisted bag
 * @param {number} [amount=50] the refill amount (oil = 50; beacons pass the same)
 * @returns {{ ok: boolean, added: number, reason?: string }}
 */
export function refillLantern(lantern, amount = OIL_REFILL) {
  if (lantern.fuel >= LANTERN_MAX_FUEL) {
    return { ok: false, added: 0, reason: 'The lantern is already full.' };
  }
  const added = Math.min(amount, LANTERN_MAX_FUEL - lantern.fuel);
  lantern.fuel += added;
  return { ok: true, added };
}

/**
 * The lantern's glow tier from its fuel:
 *   `steady`  — fuel ≥ 25: 3.5 tiles of steady `#ffb85c`, soft repel
 *   `flicker` — 1..24: 2.0 tiles, flickering, soft repel
 *   `dim`     — 0: 1.0-tile aura, NOT a repel light
 * @param {{ fuel: number }} lantern the persisted bag
 * @returns {'steady'|'flicker'|'dim'} the tier
 */
export function lanternTier(lantern) {
  if (lantern.fuel >= FLICKER_AT) return 'steady';
  if (lantern.fuel > 0) return 'flicker';
  return 'dim';
}

/**
 * The lantern's glow radius in tiles for its tier.
 * @param {{ fuel: number }} lantern the persisted bag
 * @returns {number} 3.5 / 2.0 / 1.0
 */
export function lanternRadius(lantern) {
  const tier = lanternTier(lantern);
  return tier === 'steady' ? 3.5 : tier === 'flicker' ? 2.0 : 1.0;
}

/**
 * Whether the lantern's glow repels (Milestone 4's monsters fear it): steady and flicker do,
 * the dim empty aura does not.
 * @param {{ fuel: number }} lantern the persisted bag
 * @returns {boolean}
 */
export function lanternRepels(lantern) {
  return lanternTier(lantern) !== 'dim';
}