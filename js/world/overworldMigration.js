/**
 * overworldMigration.js — Milestone 8: the pure save-migration half of the unified overworld
 * (serializer v5 -> v6, and every older payload that still spoke the legacy zone keys).
 *
 * Before v6, three outdoor locations ('Homestead', 'Crossroads', 'DeepWoods') held the player's
 * outdoor state, so a save spoke per-zone coordinates:
 *   - `state.location`        `{ key: 'Homestead' | 'Crossroads' | 'DeepWoods', tx, ty, x, y, facing }`
 *   - `farmer.position`       `{ x, y }` in SIM pixels local to the saved location
 *   - `state.night.placedLights[]` `{ locationKey, x, y, kind, nightsLeft }` (tile units)
 *
 * v6 replaces those three keys with `'Overworld'` (120x96) by pure translation: each legacy zone
 * sits at `OVERWORLD_ORIGINS[zone]`, so every legacy tile moves by adding the origin and every
 * legacy pixel by the origin times the sim tile size (64 px). Nothing else in the payload changes:
 * the FarmWorld (`world`), the Mine and its elevator state, beacons (keyed by id), perks/errands,
 * npcs, crops and `state.location` for interior/Mine/Farm keys are untouched.
 *
 * The v5 payload has NO `locations.Overworld` block (the old zones never serialized their soil
 * features), so the migrated payload does not synthesize one — a v5 load leaves the boot-seeded
 * overworld terrain alone. See serializer.js's Overworld terrain-features block for v6+ saves.
 *
 * Non-mutating (deep clone via JSON — the payload is plain JSON by contract) and idempotent: a
 * payload already at v6 (or not an object) comes back unchanged.
 *
 * @module js/world/overworldMigration
 */

import {
  OVERWORLD_KEY,
  OVERWORLD_SIM_TILE,
  OVERWORLD_ORIGINS,
  legacyZoneOf,
} from './overworld.js';

/** The schema version that introduced the unified overworld. */
export const OVERWORLD_SAVE_VERSION = 6;

/**
 * Deep-clone a plain-JSON payload (the serializer contract: no Maps, no classes, no undefined).
 * @param {any} value
 * @returns {any}
 */
function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * Migrate a pre-v6 save payload onto the unified overworld. Returns the SAME payload object for a
 * payload that is not a legacy version (v6+, junk), and a fresh v6 payload otherwise.
 *
 * @param {object} payload a game payload (`{ game, version, state, farmer, world, locations, mine }`)
 * @returns {object} the v6-shaped payload (a clone for pre-v6 input; the same object otherwise)
 */
export function migrateV5ToV6(payload) {
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const version = payload.version;
  if (!Number.isInteger(version) || version >= OVERWORLD_SAVE_VERSION) return payload;

  const out = cloneJson(payload);
  out.version = OVERWORLD_SAVE_VERSION;
  const state = out.state && typeof out.state === 'object' ? out.state : null;

  // --- state.location: the saved location key + tile + pixel position --------------------------
  const location = state?.location;
  let savedZone = null;
  if (location != null && typeof location === 'object') {
    savedZone = legacyZoneOf(location.key);
    if (savedZone != null) {
      const origin = OVERWORLD_ORIGINS[savedZone];
      location.key = OVERWORLD_KEY;
      if (Number.isFinite(location.tx)) location.tx += origin.x;
      if (Number.isFinite(location.ty)) location.ty += origin.y;
      if (Number.isFinite(location.x)) location.x += origin.x * OVERWORLD_SIM_TILE;
      if (Number.isFinite(location.y)) location.y += origin.y * OVERWORLD_SIM_TILE;
    }
  }

  // --- farmer.position: only when the farmer stood in a legacy outdoor zone ---------------------
  // (A save inside an interior, the Mine or the Farm keeps its own location-local pixels.)
  if (savedZone != null && out.farmer != null && typeof out.farmer === 'object') {
    const pos = out.farmer.position;
    if (pos != null && typeof pos === 'object') {
      const origin = OVERWORLD_ORIGINS[savedZone];
      if (Number.isFinite(pos.x)) pos.x += origin.x * OVERWORLD_SIM_TILE;
      if (Number.isFinite(pos.y)) pos.y += origin.y * OVERWORLD_SIM_TILE;
    }
  }

  // --- placed lights: every row keyed to a legacy outdoor zone moves with it --------------------
  const placedLights = state?.night?.placedLights;
  if (Array.isArray(placedLights)) {
    for (const row of placedLights) {
      if (row == null || typeof row !== 'object') continue;
      const zone = legacyZoneOf(row.locationKey);
      if (zone == null) continue;
      const origin = OVERWORLD_ORIGINS[zone];
      row.locationKey = OVERWORLD_KEY;
      if (Number.isFinite(row.x)) row.x += origin.x;
      if (Number.isFinite(row.y)) row.y += origin.y;
    }
  }

  return out;
}
