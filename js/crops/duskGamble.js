/**
 * duskGamble.js — M19 (Q-197): the Dusk Gamble crop rules, pure and headless.
 *
 * **Duskbell** (seed `(O)970`, CROP_DATA key `970`) is a two-day, all-season, high-risk night-bloom
 * crop. It grows like any other `Grab` crop and can be harvested the moment it matures for the
 * safe, modest **Duskbell** (`(O)971`, 70g). The gamble is in WAITING one more night:
 *
 *   - at the day rollover, every mature, still-undecided Duskbell resolves once:
 *     - its tile is covered by a STATIONARY repel light that is actually shining at the rollover
 *       (any registry light, plus a mature night crop's glow, an ember-line or a reflector beam —
 *       the same `coveredByRepelLight` answer the lit-field bonus uses) -> it **blooms** into a
 *       **Duskbell Bloom** (`(O)972`, 220g);
 *     - otherwise -> it **withers** into a **Hollow Husk** (`(O)973`, 6g).
 *   - On a Storm Night the streetlamps and UNLINKED Ember Braziers sputter: the rollover samples
 *     the same `stormLampRadiusScale` wave the night light pass renders, at a deterministic drift
 *     derived from the night that just ended (`rolloverDriftFor`). A sputtered light does not
 *     count, so a Duskbell leaning on a lone streetlamp can lose the gamble on a Storm Night;
 *     paired Ember Braziers (`emberLinked`) and every non-sputtering light hold.
 *   - A resolved crop keeps its verdict (`crop.gamble = 'bloomed' | 'withered'`; the serializer
 *     writes the field conditionally, so ordinary crops and older saves keep their shape). A
 *     harvested-then-replanted crop is a fresh `Crop` with no verdict and gambles again.
 *
 * The carried lantern never counts — it walks off to bed with the farmer (the same rule as the
 * lit-field bonus). `CROP_DATA`, `Crop` and `HoeDirt` are never modified; the shell stamps the
 * verdict and reads it at harvest through {@link duskHarvestFor}.
 *
 * @module js/crops/duskGamble
 */
import { coveredByRepelLight } from './litGrowth.js';
import { brazierLinkIds } from '../lighting/lightNetwork.js';
import { stormLampRadiusScale } from '../monsters/signatureNights.js';

/** Frozen tuning for the Duskbell gamble. */
export const DUSK_GAMBLE = Object.freeze({
  /** The CROP_DATA key / seed item id. */
  seedIndex: '970',
  /** Days to maturity (two watered days). */
  daysToMature: 2,
  /** Payouts by verdict: base before any overnight gamble, bloomed under light, withered in the dark. */
  base: Object.freeze({ itemId: '(O)971', name: 'Duskbell', price: 70 }),
  bloomed: Object.freeze({ itemId: '(O)972', name: 'Duskbell Bloom', price: 220 }),
  withered: Object.freeze({ itemId: '(O)973', name: 'Hollow Husk', price: 6 }),
  /** The two verdicts an overnight gamble can stamp on `crop.gamble`. */
  outcomes: Object.freeze(['bloomed', 'withered']),
});

/**
 * Is this seed index a Duskbell? (Crop.seedIndex may be a string or a number.)
 * @param {string|number|null|undefined} seedIndex
 * @returns {boolean}
 */
export function isDuskbell(seedIndex) {
  return String(seedIndex ?? '') === DUSK_GAMBLE.seedIndex;
}

/**
 * Deterministic storm drift for the rollover sample — a pure function of the night that just ended
 * (the day counter AFTER ADVANCE_DAY incremented it is that night's `daysPlayed + 1`; callers pass
 * the night number). Only its role in `stormLampRadiusScale`'s sine wave matters.
 * @param {number} nightNumber the 1-based night that just ended
 * @returns {number}
 */
export function rolloverDriftFor(nightNumber) {
  const n = Number.isFinite(Number(nightNumber)) ? Number(nightNumber) : 1;
  return (n - 1) * 1.137 + 0.41;
}

/**
 * The stationary lights actually shining at the day rollover. On a Storm Night a streetlamp or an
 * UNLINKED Ember Brazier can be mid-sputter at the sampled rollover beat; those drop out of the
 * coverage check, while paired braziers (`emberLinked`) and every other kind pass untouched.
 *
 * @param {ReadonlyArray<object>|null|undefined} lights stationary lights (torch/ward/brazier/... rows)
 * @param {object} [options]
 * @param {boolean} [options.stormNight=false] was the night that just ended a Storm Night?
 * @param {number} [options.daysPlayed=1] the night number used to pick the deterministic drift
 * @returns {Array<object>} the lights that hold through the rollover
 */
export function effectiveRolloverLights(lights, { stormNight = false, daysPlayed = 1 } = {}) {
  if (!Array.isArray(lights)) return [];
  if (stormNight !== true) return lights.slice();
  const linked = new Set(brazierLinkIds(lights));
  const drift = rolloverDriftFor(daysPlayed);
  const out = [];
  for (const light of lights) {
    if (light == null) continue;
    if (light.kind === 'streetlamp' || light.kind === 'brazier') {
      const scale = stormLampRadiusScale({
        kind: light.kind,
        x: light.x,
        y: light.y,
        drift,
        emberLinked: light.kind === 'brazier' && linked.has(light.id),
      });
      if (scale < 1) continue; // mid-sputter at the rollover beat — not shining
    }
    out.push(light);
  }
  return out;
}

/**
 * Resolve tonight's gamble for every mature, still-undecided Duskbell in a terrain-feature table.
 * Pure — returns verdicts, never mutates; apply them with {@link applyDuskGamble}.
 *
 * @param {object} [input]
 * @param {Map<string, object>|Iterable<object>|null} [input.terrainFeatures] the location's HoeDirts
 * @param {ReadonlyArray<object>} [input.lights=[]] stationary lights (incl. night crop lights)
 * @param {boolean} [input.stormNight=false] was the night that just ended a Storm Night?
 * @param {number} [input.daysPlayed=1] the night number (for the storm drift)
 * @returns {Array<{ key: string, x: number, y: number, outcome: 'bloomed'|'withered' }>} sorted by y, x
 */
export function resolveDuskGamble({ terrainFeatures, lights = [], stormNight = false, daysPlayed = 1 } = {}) {
  const verdicts = [];
  if (terrainFeatures == null || typeof terrainFeatures.entries !== 'function') return verdicts;
  const shining = effectiveRolloverLights(lights, { stormNight, daysPlayed });
  for (const [key, feature] of terrainFeatures) {
    if (feature == null || feature.isHoeDirt !== true) continue;
    const crop = feature.crop;
    if (crop == null || crop.dead === true || crop.isMature !== true) continue;
    if (!isDuskbell(crop.seedIndex)) continue;
    if (crop.gamble === 'bloomed' || crop.gamble === 'withered') continue; // already resolved
    const tile = feature.tile;
    if (tile == null) continue;
    const outcome = coveredByRepelLight(shining, tile.x, tile.y) ? 'bloomed' : 'withered';
    verdicts.push({ key, x: tile.x, y: tile.y, outcome });
  }
  verdicts.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return verdicts;
}

/**
 * Apply verdicts from {@link resolveDuskGamble} onto the live crops (`crop.gamble = outcome`).
 * @param {Map<string, object>|null} terrainFeatures
 * @param {ReadonlyArray<{ key: string, outcome: string }>} verdicts
 * @returns {number} how many crops were stamped
 */
export function applyDuskGamble(terrainFeatures, verdicts) {
  if (terrainFeatures == null || typeof terrainFeatures.get !== 'function' || !Array.isArray(verdicts)) return 0;
  let stamped = 0;
  for (const verdict of verdicts) {
    const crop = terrainFeatures.get(verdict?.key)?.crop;
    if (crop == null || crop.dead === true || !isDuskbell(crop.seedIndex)) continue;
    if (verdict.outcome !== 'bloomed' && verdict.outcome !== 'withered') continue;
    crop.gamble = verdict.outcome;
    stamped += 1;
  }
  return stamped;
}

/**
 * The harvest a crop yields, honouring a resolved Duskbell gamble. Returns null for every
 * non-Duskbell seed so the shell's ordinary harvest path stays untouched.
 * @param {string|number|null|undefined} seedIndex
 * @param {'bloomed'|'withered'|string|null|undefined} [gamble]
 * @returns {{ itemId: string, name: string, price: number }|null}
 */
export function duskHarvestFor(seedIndex, gamble) {
  if (!isDuskbell(seedIndex)) return null;
  if (gamble === 'bloomed') return DUSK_GAMBLE.bloomed;
  if (gamble === 'withered') return DUSK_GAMBLE.withered;
  return DUSK_GAMBLE.base;
}
