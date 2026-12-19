/**
 * saveMigration.js — Milestone 9: the pure v6 -> v7 save migration.
 *
 * v7 adds ONE new state bag, `state.stations` — the Hollow's station state (discovered map markers,
 * the Greenhouse's four beds, the per-day Clinic / Colony House latches, the Church ledger cursor
 * and the first cabin's one-time cache). Everything else in a v6 payload is already valid v7, so
 * the migration only deep-clones the payload, stamps `version: 7`, and fills a fresh stations bag
 * when the payload carries none.
 *
 * Pure and non-mutating: the input payload is never touched. Idempotent: a payload already at v7
 * (or newer) is returned as-is. The v5 -> v6 origin translation stays in `overworldMigration.js`;
 * the serializer chains `if (version < 6) migrateV5ToV6` then `if (version < 7) migrateV6ToV7`.
 *
 * @module js/world/saveMigration
 */
import { createStationsState, sanitizeStations } from './hollowStations.js';

/** The save format version this migration produces. */
export const HOLLOW_STATIONS_SAVE_VERSION = 7;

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
