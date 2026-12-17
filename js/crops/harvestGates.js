/**
 * harvestGates.js — Milestone 5's night-harvest gate for the Hollow's crops, as one pure predicate.
 * `Moon-Bloom` (the CROP_DATA row keyed by its seed id 964) carries `nightHarvestOnly: true`: it
 * only opens after dark, so the shell must NOT let the player harvest it before nightfall.
 *
 * The Q-148 discipline this module exists to keep: `js/crops/Crop.js` and `engine/GameLocation`
 * are NEVER touched for this. The gate is a READ — the shell asks `canHarvestCrop(cropDef, minute)`
 * right before it runs the engine's harvest arm, and skips the harvest (with its own toast) when
 * the answer is false. Uprooting is always allowed: the gate blocks HARVEST only, never the
 * removal of the plant (the spec's own split — pulling a moon-bloom out early destroys it, which
 * is the player's call, not the clock's).
 *
 * The night window is {@link isNight} from `js/lighting/HollowClock.js` — minute ≥ NIGHTFALL
 * (19:30, minute 1170) — and the clock never runs past the 2:00 AM pass-out, so `isNight` is the
 * whole window and the two systems can never disagree about when "after dark" begins.
 *
 * The same-night respawn exploit (Q-2) is NOT this module's job to close — it is the shell's
 * persisted `progression.foragedToday` marks (cleared on ADVANCE_DAY) checked ALONGSIDE this
 * predicate: relighting Beacon #2 rebuilds the Deep Woods in place, and without the mark a
 * warp-back-and-forth would re-harvest the same clearing within one night.
 *
 * @module js/crops/harvestGates
 */
import { isNight } from '../lighting/HollowClock.js';

/**
 * Can this crop be harvested at this minute? A crop definition without the `nightHarvestOnly`
 * flag answers true at any hour (parsnip, turnip, golden squash, sun-flax, amber-seed — the
 * everyday crops); a flagged crop answers true only inside the nightfall window. A null/undefined
 * crop definition (an empty tile) answers false — there is nothing to harvest.
 * @param {object|null|undefined} cropDef the CROP_DATA row (`Crop.tryGetData(seedId)`'s answer)
 * @param {number} minute the absolute minute-of-day (the world clock's stored value)
 * @returns {boolean}
 */
export function canHarvestCrop(cropDef, minute) {
  if (cropDef == null) return false;
  if (cropDef.nightHarvestOnly === true) return isNight(minute);
  return true;
}

/**
 * The reason string for a blocked harvest — the shell's toast half. `null` when the harvest is
 * allowed, so the caller can branch on one call.
 * @param {object|null|undefined} cropDef
 * @param {number} minute
 * @returns {string|null}
 */
export function harvestBlockReason(cropDef, minute) {
  if (cropDef == null) return null;
  if (cropDef.nightHarvestOnly === true && !isNight(minute)) {
    return 'The moon-bloom is closed. It only opens after dark.';
  }
  return null;
}