/**
 * saveMigration.js — the pure v6 -> v7 -> v8 save migrations.
 *
 * v7 (Milestone 9) adds ONE new state bag, `state.stations` — the Hollow's station state (discovered
 * map markers, the Greenhouse's four beds, the per-day Clinic / Colony House latches, the Church
 * ledger cursor and the first cabin's one-time cache). Everything else in a v6 payload is already
 * valid v7, so the migration only deep-clones the payload, stamps `version: 7`, and fills a fresh
 * stations bag when the payload carries none.
 *
 * v8 (Q-166) adds ONE new location block list, `locations.Overworld.scenery` — the tree/rock props
 * the player felled, chopped or broke (see `games/harvest-hollow/world/hollowWorld.js`). A v7
 * payload's overworld is pristine, so the migration deep-clones the payload, stamps `version: 8`,
 * and gives an existing `locations.Overworld` block an empty `scenery: []` (a migrated v5 payload
 * has no Overworld block and deliberately does not get one synthesized).
 *
 * Pure and non-mutating: the input payload is never touched. Idempotent: a payload already at the
 * produced version (or newer) is returned as-is. The v5 -> v6 origin translation stays in
 * `overworldMigration.js`; the serializer chains `< 6 migrateV5ToV6`, `< 7 migrateV6ToV7` then
 * `< 8 migrateV7ToV8`.
 *
 * @module js/world/saveMigration
 */
import { createStationsState, sanitizeStations } from './hollowStations.js';

/** The save format version the v6 -> v7 (stations) migration produces. */
export const HOLLOW_STATIONS_SAVE_VERSION = 7;
/** The save format version the v7 -> v8 (overworld scenery) migration produces. */
export const HOLLOW_SCENERY_SAVE_VERSION = 8;

/**
 * Migrate a v6 save payload to v7: add `state.stations` (fresh defaults when missing) and bump
 * `version` to 7. Non-mutating (deep-clones), idempotent on v7+.
 * @param {object} payload a save payload at version <= 7
 * @returns {object} a new payload at version 7 (the input itself when already v7+)
 */
export function migrateV6ToV7(payload) {
  if (payload == null || typeof payload !== 'object') return payload;
  if (Number.isInteger(payload.version) && payload.version >= HOLLOW_STATIONS_SAVE_VERSION) return payload;
  const next = JSON.parse(JSON.stringify(payload));
  next.version = HOLLOW_STATIONS_SAVE_VERSION;
  if (next.state == null || typeof next.state !== 'object') next.state = {};
  next.state.stations = next.state.stations != null && typeof next.state.stations === 'object'
    ? sanitizeStations(next.state.stations)
    : createStationsState();
  return next;
}

/**
 * Migrate a v7 save payload to v8 (Q-166): an existing `locations.Overworld` block gains an empty
 * `scenery: []` (a v7 save never recorded chopped scenery, so its overworld is pristine) and
 * `version` becomes 8. Non-mutating (deep-clones), idempotent on v8+.
 * @param {object} payload a save payload at version <= 8
 * @returns {object} a new payload at version 8 (the input itself when already v8+)
 */
export function migrateV7ToV8(payload) {
  if (payload == null || typeof payload !== 'object') return payload;
  if (Number.isInteger(payload.version) && payload.version >= HOLLOW_SCENERY_SAVE_VERSION) return payload;
  const next = JSON.parse(JSON.stringify(payload));
  next.version = HOLLOW_SCENERY_SAVE_VERSION;
  const overworld =
    next.locations != null && next.locations.Overworld != null &&
    typeof next.locations.Overworld === 'object' && !Array.isArray(next.locations.Overworld)
      ? next.locations.Overworld
      : null;
  if (overworld != null && !Array.isArray(overworld.scenery)) overworld.scenery = [];
  return next;
}
