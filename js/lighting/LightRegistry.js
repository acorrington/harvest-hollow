/**
 * LightRegistry.js — the per-location light registry: static lights (beacons, streetlamps,
 * porches), placed lights (torches, ward posts), and the player's dynamic lantern, plus the
 * `getSafetyState` query Milestone 4's monster AI and the HUD's Safe/Exposed badge both read.
 *
 * Milestone 4 Chunk 2 adds two seams beside the query:
 *   - {@link getSafetyStateExcluding} — the same coverage answer minus ONE light id, which is
 *     how the Blight-Crawler asks "is this torch LONE?" (no other repel light covers its tile)
 *     and how the Hollowed probes its next step without counting the light it stands under;
 *   - {@link removeLight} — the single-light removal the snuffed torch needs (the AI's torch
 *     channel ends in a registry removal; see Q-149 for why that is atomic in the demo).
 *
 * The registry holds PLACED lights only — static lights are re-seeded by the world builder on
 * every load (they are world furniture, not save data), so the serializer persists only what
 * the player placed (torches with their `nightsLeft`, ward posts) and the lantern bag. The
 * player's lantern is NOT stored here either: the shell passes it in as a dynamic light on
 * every query (`lightsFor(locationKey, dynamicLights)` / `getSafetyState(locationKey, x, y,
 * lightCtx)`), because it moves with the player and its radius/repel state changes per tick.
 *
 * Light kinds and their tiers (the tier is what `getSafetyState` reports and what Milestone 4's
 * monsters fear, strongest first):
 *
 *   porch / streetlamp / beacon — tier `absolute`, radius 7.0..7.5, permanent, repel
 *   ward                        — tier `hard`,     radius 5.5, permanent, repel
 *   torch                       — tier `small`,    radius 3.0, `nightsLeft` (2 on placement),
 *                                 decremented by ADVANCE_DAY, burns out at `nightsLeft <= 0`
 *   lantern                     — tier `soft`,     radius 3.5/2.0/1.0 by fuel (Lantern.js);
 *                                 the dim empty aura has `repels: false` and is excluded
 *                                 from coverage entirely
 *
 * Safety rule (the badge and the AI share one answer):
 *
 *   - Outdoors before nightfall (19:30): safe, no light needed — the dark hasn't landed.
 *   - Interiors that aren't dark: safe — shelter.
 *   - Anything dark (the Mine, at any hour) or outdoors at/after nightfall: safe only when a
 *     REPEL light covers the tile; the tier reported is the strongest covering light's.
 *
 * Nothing here touches the DOM or the engine — the headless suites build a registry, place
 * lights, tick nights, and query safety minute by minute.
 *
 * @module js/lighting/LightRegistry
 */
import { isNight } from './HollowClock.js';
// M18 (Q-196): ember-line + reflector-beam coverage, facing normalization and brazier tuning.
import { LIGHT_NETWORK, networkBonusTier, normalizeFacing } from './lightNetwork.js';

/** The tier ladder, strongest first — `getSafetyState` reports the best covering light's tier. */
const TIER_RANK = { none: 0, soft: 1, small: 2, hard: 3, absolute: 4 };

/** Kind → { tier, radius, repels } defaults for every light the registry knows. */
const KIND_DEFAULTS = {
  porch: { tier: 'absolute', radius: 7.0, repels: true },
  streetlamp: { tier: 'absolute', radius: 7.0, repels: true },
  beacon: { tier: 'absolute', radius: 7.5, repels: true },
  ward: { tier: 'hard', radius: 5.5, repels: true },
  torch: { tier: 'small', radius: 3.0, repels: true },
  // M18 (Q-196): permanent network placeables (brazier links ember-lines within 8 tiles;
  // reflector casts a narrow 10-tile beam along its facing — both handled by lightNetwork.js).
  brazier: { tier: LIGHT_NETWORK.BRAZIER_TIER, radius: LIGHT_NETWORK.BRAZIER_RADIUS, repels: true },
  reflector: { tier: LIGHT_NETWORK.REFLECTOR_TIER, radius: LIGHT_NETWORK.REFLECTOR_RADIUS, repels: true },
  lantern: { tier: 'soft', radius: 3.5, repels: true },
};

/** A night is 2 torch-nights: placement sets `nightsLeft = 2`, ADVANCE_DAY decrements. */
export const TORCH_NIGHTS = 2;

/**
 * Builds an empty registry. `lights` is the placed-light list (static lights are re-seeded into
 * it by the world builder and never persisted); entries are plain objects so the serializer can
 * JSON them as-is.
 * @returns {{ lights: Array<object> }} the registry
 */
export function createLightRegistry() {
  return { lights: [] };
}

/**
 * Seeds a static light (beacon / streetlamp / porch) for a location. Idempotent — the world
 * builder re-seeds on every load and a re-seed must not duplicate; keyed on
 * `locationKey|kind|x|y`. Static lights are world furniture: the serializer never persists them.
 * @param {{ lights: Array<object> }} registry the registry
 * @param {string} locationKey the location the light belongs to
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {string} kind 'porch' | 'streetlamp' | 'beacon'
 * @param {number} [radius] overrides the kind default (the world builder pins exact radii)
 * @returns {object|null} the seeded light, or null for an unknown kind
 */
export function seedStaticLight(registry, locationKey, x, y, kind, radius) {
  const def = KIND_DEFAULTS[kind];
  if (!def) return null;
  const id = `${locationKey}|${kind}|${x}|${y}`;
  const existing = registry.lights.find((l) => l.id === id);
  if (existing) return existing;
  const light = {
    id,
    locationKey,
    x,
    y,
    kind,
    tier: def.tier,
    radius: radius ?? def.radius,
    repels: def.repels,
    placed: false,
  };
  registry.lights.push(light);
  return light;
}

/**
 * Places a player light (torch or ward post) at a tile. The placed light is persisted; the
 * lantern is not (it rides the lantern bag). Only the two player-placeable kinds are accepted —
 * statics (`porch`/`streetlamp`/`beacon`) are world furniture seeded by {@link seedStaticLight},
 * and the lantern is dynamic — anything else is refused. Idempotent per tile: a second placement
 * of the same kind on an occupied tile returns the existing light instead of stacking a duplicate
 * (the KeyG/KeyH hotkeys read this so a repeat press can never double-place or waste a torch).
 * @param {{ lights: Array<object> }} registry the registry
 * @param {{ locationKey: string, x: number, y: number,
 *   kind: 'torch'|'ward'|'brazier'|'reflector', nightsLeft?: number, facing?: number }} spec
 * @returns {object|null} the placed (or already-placed) light, or null for a non-placeable kind
 */
export function placeLight(registry, spec) {
  if (spec.kind !== 'torch' && spec.kind !== 'ward' && spec.kind !== 'brazier' && spec.kind !== 'reflector') return null;
  const id = `${spec.locationKey}|${spec.kind}|${spec.x}|${spec.y}|placed`;
  const existing = registry.lights.find((l) => l.id === id);
  if (existing) return existing;
  const def = KIND_DEFAULTS[spec.kind];
  const light = {
    id,
    locationKey: spec.locationKey,
    x: spec.x,
    y: spec.y,
    kind: spec.kind,
    tier: def.tier,
    radius: def.radius,
    repels: def.repels,
    placed: true,
    nightsLeft: spec.kind === 'torch' ? (spec.nightsLeft ?? TORCH_NIGHTS) : undefined,
    // M18 (Q-196): reflector posts are directional; everything else has no facing field.
    ...(spec.kind === 'reflector' ? { facing: normalizeFacing(spec.facing) } : {}),
  };
  registry.lights.push(light);
  return light;
}

/**
 * Removes ONE light from the registry — the snuffed-torch seam (M4 Chunk 2). The demo's torches
 * are registry-only: the shell places a torch through {@link placeLight} and nothing else tracks
 * a placed-torch object, so clearing the registry entry IS the atomic removal (Q-149). Accepts
 * the light object itself or its id string; answers whether anything was removed. Mutates the
 * registry. Statics, wards and torches are all removable by id — the AI only ever calls this on
 * the torch it just snuffed.
 * @param {{ lights: Array<object> }} registry the registry
 * @param {object|string} lightOrId the light (by reference) or its id
 * @returns {boolean} true when a light was removed, false for an unknown/already-gone id
 */
export function removeLight(registry, lightOrId) {
  const id = typeof lightOrId === 'string' ? lightOrId : lightOrId?.id;
  if (id == null) return false;
  const before = registry.lights.length;
  registry.lights = registry.lights.filter((l) => l.id !== id);
  return registry.lights.length < before;
}

/**
 * The lights covering a location: seeded statics + placed lights + the dynamic lights the
 * caller passes in (the player's lantern, when lit). Pure — the query never mutates.
 * @param {{ lights: Array<object> }} registry the registry
 * @param {string} locationKey the location to query
 * @param {Array<object>} [dynamicLights] extra lights (the lantern) merged into the result
 * @returns {Array<object>} the combined lights
 */
export function lightsFor(registry, locationKey, dynamicLights = []) {
  return [...registry.lights.filter((l) => l.locationKey === locationKey), ...dynamicLights];
}

/**
 * ADVANCE_DAY's placed-light tick: torches burn one night each (`nightsLeft--`) and burn out at
 * `nightsLeft <= 0`. Wards and statics are permanent and untouched. Mutates the registry.
 * @param {{ lights: Array<object> }} registry the registry
 * @returns {number} how many torches burned out this tick
 */
export function tickPlacedLights(registry) {
  let burned = 0;
  registry.lights = registry.lights.filter((l) => {
    if (l.kind !== 'torch' || l.nightsLeft === undefined) return true;
    l.nightsLeft -= 1;
    if (l.nightsLeft <= 0) {
      burned += 1;
      return false;
    }
    return true;
  });
  return burned;
}

/**
 * Drops every light on a mine-shaft key (`^UndergroundMine\d+$`). Shafts are cache-only — they
 * are never serialized and are regenerated per run — so a torch placed down a shaft must not
 * survive the day (ADVANCE_DAY) or a save import (the serializer's hook). Mutates the registry.
 * @param {{ lights: Array<object> }} registry the registry
 * @returns {number} how many shaft lights were pruned
 */
export function pruneMineShaftLights(registry) {
  const before = registry.lights.length;
  registry.lights = registry.lights.filter((l) => !/^UndergroundMine\d+$/.test(l.locationKey));
  return before - registry.lights.length;
}

/**
 * The placed lights as a JSON-safe array — the serializer's persist side. Statics (`placed:
 * false`) are excluded; they are re-seeded by the world builder on load.
 * @param {{ lights: Array<object> }} registry the registry
 * @returns {Array<object>} plain-object rows
 */
export function serializePlacedLights(registry) {
  return registry.lights
    .filter((l) => l.placed)
    .map((l) => ({
      locationKey: l.locationKey,
      x: l.x,
      y: l.y,
      kind: l.kind,
      ...(l.nightsLeft !== undefined ? { nightsLeft: l.nightsLeft } : {}),
      // M18 (Q-196): a reflector's facing rides its placed row (conditional key: torch/ward rows
      // are byte-identical to M5-M17; the save version stays v8).
      ...(l.kind === 'reflector' ? { facing: normalizeFacing(l.facing) } : {}),
    }));
}

/**
 * Imports placed-light rows (the serializer's load side) into a freshly seeded registry.
 * Unknown kinds are skipped; malformed rows (non-finite coords, or a torch whose `nightsLeft` is
 * not a finite positive number — a corrupt value would tick to `NaN` and never expire) are
 * skipped. Duplicate rows for one tile collapse through {@link placeLight}'s id dedupe.
 * @param {{ lights: Array<object> }} registry the registry
 * @param {Array<object>} rows the persisted rows
 * @returns {number} how many lights were imported
 */
export function importPlacedLights(registry, rows = []) {
  let imported = 0;
  for (const row of rows) {
    if (!row || typeof row.locationKey !== 'string') continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    if (row.kind === 'torch' && !(Number.isFinite(row.nightsLeft) && row.nightsLeft > 0)) continue;
    if (!placeLight(registry, row)) continue;
    imported += 1;
  }
  return imported;
}

/**
 * The safety query — one answer for the HUD badge and Milestone 4's monster AI.
 *
 * @param {{ lights: Array<object> }} registry the registry
 * @param {string} locationKey the location being queried
 * @param {number} x tile x
 * @param {number} y tile y
 * @param {object} [lightCtx] the query context:
 *   `{ minute, lantern, dark, indoor }` where `minute` is the absolute minute (360..1560),
 *   `lantern` is the player's dynamic light `{ x, y, radius, repels, tier }` when the lantern is lit
 *   (null when dark or empty-dim — the shell decides; a dim aura passes `repels: false` and is
 *   excluded from coverage either way — `tier` is the coverage rank, and omitting it ranks 0 and
 *   never shields, so callers pass `tier: 'soft'` explicitly), `extraLights` is an optional array
 *   of additional dynamic lights merged with the lantern (M10 crop lights — never persisted in the
 *   registry), `dark` marks a cave dark at every
 *   hour (the Mine), and `indoor` marks a non-dark interior — shelter, safe at any hour.
 * @returns {{ safe: boolean, tier: 'none'|'soft'|'small'|'hard'|'absolute' }}
 *   `tier` is the strongest REPEL light covering the tile ('none' when nothing covers it);
 *   `safe` follows the safety rule above — it is true without any light outdoors before
 *   nightfall, and in any non-dark interior, at any hour.
 */
/**
 * The shared coverage loop behind both safety queries: the strongest REPEL light whose radius
 * reaches `(x, y)`, optionally excluding one light id. `excludeId` is how {@link
 * getSafetyStateExcluding} answers "what covers this tile BESIDES light X" — the Blight-Crawler's
 * lone-torch rule and the Hollowed's next-step probe. A rank-0 light (`repels: false` dim aura,
 * unknown tier) is not a shield and never wins the tier, excluded or not.
 * @param {Array<object>} lights the combined lights for the location
 * @param {number} x tile x @param {number} y tile y
 * @param {string|null} [excludeId=null] the light id to skip
 * @returns {'none'|'soft'|'small'|'hard'|'absolute'} the best covering tier
 */
function bestCoverTier(lights, x, y, excludeId = null) {
  let tier = 'none';
  let bestRank = 0; // TIER_RANK.none — a rank-0 light is not a shield, so it never wins the tier
  for (const light of lights) {
    if (light.repels === false) continue; // the dim empty lantern aura is not a shield
    if (excludeId != null && light.id === excludeId) continue; // the one light the caller exempts
    const d = Math.hypot(light.x - x, light.y - y);
    if (d > light.radius) continue;
    const rank = TIER_RANK[light.tier] ?? 0;
    if (rank > bestRank) {
      bestRank = rank;
      tier = light.tier;
    }
  }
  // M18 (Q-196): ember-lines (hard) and reflector beams (small) add structure coverage on top of
  // the radius loop; identical result for every pre-M18 registry (no brazier/reflector lights).
  const bonus = networkBonusTier(lights, x, y, excludeId);
  const bonusRank = TIER_RANK[bonus] ?? 0;
  if (bonusRank > bestRank) {
    bestRank = bonusRank;
    tier = bonus;
  }
  return tier;
}

export function getSafetyState(registry, locationKey, x, y, lightCtx = {}) {
  const { minute = 0, lantern = null, dark = false, indoor = false, extraLights = null } = lightCtx;
  // M10: optional dynamic lights beyond the lantern (crop lights — Moon-Bloom glow / Wick-Reed
  // ward) ride the same coverage query as the lantern; omitted/empty keeps the old behaviour.
  const dynamic = [];
  if (Array.isArray(extraLights)) {
    for (const light of extraLights) if (light != null) dynamic.push(light);
  }
  if (lantern) dynamic.push(lantern);
  const lights = lightsFor(registry, locationKey, dynamic);
  const tier = bestCoverTier(lights, x, y);

  // A dark location (the Mine) is dark at every hour and always needs a repel light. Outdoors,
  // the dark landing (nightfall) does too. A non-dark interior is shelter — safe at any hour.
  const needsLight = dark || (isNight(minute) && !indoor);
  const safe = !needsLight || tier !== 'none';
  return { safe, tier };
}

/**
 * {@link getSafetyState} minus one light: the coverage answer with `excludeLightId` skipped
 * entirely (M4 consult item (c)). The `safe` half follows the same rule as the base query — the
 * exclusion changes only WHICH lights count as covering, never when light is needed.
 *
 * The Blight-Crawler reads `tier === 'none'` here to call a torch tile LONE (no other repel light
 * covers it); the Hollowed probes its next step tile the same way. `excludeLightId` may be null
 * (the answer is then identical to {@link getSafetyState}) or a light id — registry ids are the
 * `${locationKey}|${kind}|${x}|${y}[/placed]` strings {@link placeLight} and
 * {@link seedStaticLight} mint.
 *
 * @param {{ lights: Array<object> }} registry the registry
 * @param {string} locationKey the location being queried
 * @param {number} x tile x @param {number} y tile y
 * @param {object} [lightCtx] the same `{ minute, lantern, dark, indoor }` context as the base query
 * @param {string|null} [excludeLightId=null] the light id to exempt from coverage
 * @returns {{ safe: boolean, tier: 'none'|'soft'|'small'|'hard'|'absolute' }}
 */
export function getSafetyStateExcluding(registry, locationKey, x, y, lightCtx = {}, excludeLightId = null) {
  const { minute = 0, lantern = null, dark = false, indoor = false, extraLights = null } = lightCtx;
  const dynamic = [];
  if (Array.isArray(extraLights)) {
    for (const light of extraLights) if (light != null) dynamic.push(light);
  }
  if (lantern) dynamic.push(lantern);
  const lights = lightsFor(registry, locationKey, dynamic);
  const tier = bestCoverTier(lights, x, y, excludeLightId);
  const needsLight = dark || (isNight(minute) && !indoor);
  const safe = !needsLight || tier !== 'none';
  return { safe, tier };
}