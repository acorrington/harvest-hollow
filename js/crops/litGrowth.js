/**
 * litGrowth.js — Milestone 9: the lit-field growth bonus as pure predicates.
 *
 * Crops that spend the night under a stationary repel light on the Overworld (a porch lamp, the
 * town streetlamp, the Old Mill yard lamp, a Roadside Lamps perk lamp, a placed torch or ward, a
 * seeded beacon) get ONE extra growth day at the day rollover: light is good for the field as
 * well as for survival. The carried lantern does NOT count — it walks off to bed with the farmer
 * and its "tile" is wherever the farmer slept (possibly an interior), never the crop's.
 *
 * The shell's ADVANCE_DAY takes a snapshot before the location dayUpdate pass (which dries the
 * soil after calling `crop.newDay`) and applies the bonus afterwards through these helpers.
 * `js/locations/GameLocation.js`, `js/terrain/HoeDirt.js` and `js/crops/Crop.js` stay untouched.
 *
 * Strictly headless and pure: no DOM, no engine, no session.
 *
 * @module js/crops/litGrowth
 */
import { DIRT_STATE } from '../terrain/HoeDirt.js';
// M18 (Q-196): the lit-field bonus also honours ember-line and reflector-beam structure coverage
// (the same networkBonusTier LightRegistry folds into getSafetyState).
import { networkBonusTier } from '../lighting/lightNetwork.js';

/**
 * Does any of these lights cover the tile (Euclidean distance <= radius, the same coverage rule
 * `getSafetyState` uses) with a light that repels the dark (`repels !== false`)?
 * @param {ReadonlyArray<{ x: number, y: number, radius: number, repels?: boolean }>} lights
 * @param {number} tx @param {number} ty
 * @returns {boolean}
 */
export function coveredByRepelLight(lights, tx, ty) {
  if (!Array.isArray(lights)) return false;
  for (const light of lights) {
    if (light == null || light.repels === false) continue;
    if (typeof light.x !== 'number' || typeof light.y !== 'number' || typeof light.radius !== 'number') continue;
    if (Math.hypot(light.x - tx, light.y - ty) <= light.radius) return true;
  }
  // M18 (Q-196): ember-lines between linked braziers and reflector beam tiles count as stationary
  // repel light too, matching getSafetyState's networkBonusTier coverage.
  return networkBonusTier(lights, tx, ty) !== 'none';
}

/**
 * Was this HoeDirt eligible to grow overnight? Watered soil, or a crop whose data says it never
 * needs water — the same condition `Crop.newDay` uses to decide whether growth happens.
 * @param {object} dirt a HoeDirt (reads `state` and `crop`)
 * @returns {boolean}
 */
export function dirtGrowsTonight(dirt) {
  if (dirt == null) return false;
  const crop = dirt.crop;
  if (crop == null || crop.dead === true) return false;
  if (dirt.state === DIRT_STATE.WATERED) return true;
  return crop.data?.needsWatering === false;
}

/**
 * Is there still growth to give after the normal dayUpdate pass? A crop that just matured this
 * night (one-shot, or a regrow crop sitting ripe) is left alone; a growing crop — or a picked
 * regrow crop counting down (`fullyGrown`) — still benefits.
 * @param {object|null|undefined} dirt a HoeDirt after its location's dayUpdate pass ran
 * @returns {boolean}
 */
export function dirtStillGrows(dirt) {
  const crop = dirt?.crop;
  if (crop == null || crop.dead === true) return false;
  if (crop.fullyGrown === true) return true; // regrow countdown: newDay decrements it
  return crop.isMature !== true;
}

/**
 * The tiles of a location's HoeDirt features that should receive the lit-field bonus: lit by a
 * stationary repel light AND eligible to grow tonight. Call BEFORE the dayUpdate pass.
 * @param {Map<string, object>} terrainFeatures the location's terrainFeatures map
 * @param {ReadonlyArray<{ x: number, y: number, radius: number, repels?: boolean }>} lights stationary lights
 * @returns {string[]} the terrainFeatures keys (tile keys) to re-check after dayUpdate
 */
export function litGrowthKeys(terrainFeatures, lights) {
  const keys = [];
  if (terrainFeatures == null || typeof terrainFeatures.entries !== 'function') return keys;
  for (const [key, feature] of terrainFeatures) {
    if (feature == null || feature.isHoeDirt !== true) continue;
    if (!dirtGrowsTonight(feature)) continue;
    if (!dirtStillGrows(feature)) continue; // a mature one-shot crop has no growth left to bonus
    const tile = feature.tile;
    if (tile == null) continue;
    if (!coveredByRepelLight(lights, tile.x, tile.y)) continue;
    keys.push(key);
  }
  return keys;
}

/**
 * Apply the lit-field bonus after the dayUpdate pass: for every snapshotted key whose dirt still
 * holds a growing crop, call `crop.newDay(DIRT_STATE.WATERED)` once more (one extra growth day).
 * @param {Map<string, object>} terrainFeatures the location's terrainFeatures map
 * @param {ReadonlyArray<string>} keys the keys returned by {@link litGrowthKeys}
 * @returns {number} how many crops received the bonus day
 */
export function applyLitGrowth(terrainFeatures, keys) {
  if (terrainFeatures == null || typeof terrainFeatures.get !== 'function') return 0;
  let granted = 0;
  for (const key of keys) {
    const dirt = terrainFeatures.get(key);
    if (dirt == null || dirt.isHoeDirt !== true) continue;
    if (!dirtStillGrows(dirt)) continue;
    dirt.crop.newDay(DIRT_STATE.WATERED);
    granted++;
  }
  return granted;
}
