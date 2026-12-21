/**
 * cropLights.js — M10 (Nightfield), Q-187: the light crops. Pure predicates that turn two mature crops
 * into dynamic light sources derived from live terrain features (never saved, never registered):
 *
 *   - **Moon-Bloom** (seed 964): only opens after dark (`isNight === true`). A mature bloom emits a
 *     cool moon-blue light — radius 2.5 tiles, tier `soft`, repels the dark. Soft cover marks the
 *     farmer SAFE and protects the tile and neighbouring immature crops from the Blight-Crawler's
 *     "unlit crop" target scan; it does NOT halt a Hollowed (which needs tier `hard`/`absolute`).
 *   - **Wick-Reed** (seed 966): a mature reed burns like a small lantern all day and night — radius
 *     2.5 tiles, tier `hard`, repels the dark. Hollowed halt at its edge, the farmer is SAFE inside
 *     it, immature crops beside it count as lit, and at the day rollover the shell includes it in
 *     the lit-field growth snapshot (so it grants the same bonus day as a stationary torch/ward).
 *
 * The lights are plain objects in the LightRegistry light shape (`{ id, kind, x, y, radius, tier,
 * repels }`) plus `cropLight: true`; the shell merges them through `getSafetyState`'s optional
 * `lightCtx.extraLights`, the light draw layer and `lightsFor`. Deterministic, DOM-free and
 * side-effect-free — no crop or terrain object is mutated.
 *
 * @module js/crops/cropLights
 */

/** The mature light-crop specs, keyed by seed item id (the string `crop.seedIndex` stores). */
export const CROP_LIGHT_SPECS = Object.freeze({
  moonBloom: Object.freeze({
    seedIndex: '964',
    kind: 'moonBloom',
    radius: 2.5,
    tier: 'soft',
    nightOnly: true,
  }),
  wickReed: Object.freeze({
    seedIndex: '966',
    kind: 'wickReed',
    radius: 2.5,
    tier: 'hard',
    nightOnly: false,
  }),
});

const SPEC_BY_SEED = Object.freeze(
  Object.fromEntries(Object.values(CROP_LIGHT_SPECS).map((spec) => [spec.seedIndex, spec])),
);

/**
 * The light a single HoeDirt's crop emits right now, or null. A light crop must be planted, alive
 * and mature (`crop.isMature === true`); Moon-Bloom additionally needs `isNight === true`.
 *
 * @param {object|null|undefined} dirt a HoeDirt feature (nominal `isHoeDirt === true`, `crop`, `tile`)
 * @param {object} [context]
 * @param {boolean} [context.isNight=false] whether the world clock is in the night window
 * @returns {{ id: string, kind: string, x: number, y: number, radius: number, tier: string, repels: boolean, cropLight: true }|null}
 */
export function cropLightFor(dirt, { isNight = false } = {}) {
  if (dirt == null || dirt.isHoeDirt !== true) return null;
  const crop = dirt.crop;
  if (crop == null || crop.dead === true || crop.isMature !== true) return null;
  const spec = SPEC_BY_SEED[String(crop.seedIndex ?? '')];
  if (spec == null) return null;
  if (spec.nightOnly === true && isNight !== true) return null;
  const tile = dirt.tile;
  if (tile == null || !Number.isFinite(tile.x) || !Number.isFinite(tile.y)) return null;
  return {
    id: `crop|${spec.kind}|${tile.x},${tile.y}`,
    kind: spec.kind,
    x: tile.x,
    y: tile.y,
    radius: spec.radius,
    tier: spec.tier,
    repels: true,
    cropLight: true,
  };
}

/**
 * Every crop light in a location's terrain-feature table, sorted by tile (y, x, kind) so callers
 * and tests see a stable order regardless of feature insertion order.
 *
 * @param {Map<string, object>|Iterable<object>|null|undefined} terrainFeatures
 * @param {object} [context] `{ isNight }` passed through to {@link cropLightFor}
 * @returns {Array<object>} lights (empty array when nothing emits)
 */
export function cropLightsFor(terrainFeatures, { isNight = false } = {}) {
  if (terrainFeatures == null) return [];
  let iterable = null;
  if (typeof terrainFeatures.values === 'function') iterable = terrainFeatures.values();
  else if (typeof terrainFeatures[Symbol.iterator] === 'function') iterable = terrainFeatures;
  if (iterable == null) return [];
  const out = [];
  for (const feature of iterable) {
    const light = cropLightFor(feature, { isNight });
    if (light != null) out.push(light);
  }
  out.sort((a, b) => (a.y - b.y) || (a.x - b.x) || a.kind.localeCompare(b.kind));
  return out;
}
