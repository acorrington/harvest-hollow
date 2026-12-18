/**
 * settings.js — Milestone 7: the player's shell preferences.
 *
 * These are NOT save data. A save (SaveManager, namespace `harvest-hollow`, format v5) describes
 * a run; settings describe the player and outlive every run. They therefore live under their own
 * storage key with their own version, so the save format never moves for a volume slider.
 *
 * Design constraints:
 *
 *   - **Headless-testable.** Storage is an adapter — `{ getItem, setItem, removeItem }` — exactly
 *     the SaveManager shape. Node tests pass a `Map`-backed fake; the browser passes
 *     `createBrowserStorage()`-compatible localStorage.
 *   - **Storage can fail.** Browsers throw on read in some private modes and on write when the
 *     quota is full. Every read and write is guarded: a hostile storage degrades to in-memory
 *     values and boot never fails because of a settings write.
 *   - **Forward-only migration.** `migrations[n]` upgrades a stored object written at version `n`
 *     to version `n + 1`. A payload from the future (version > current) or a malformed one is
 *     discarded and replaced with the defaults rather than half-applied.
 *   - **Validated on the way in.** Values are clamped/coerced field by field; unknown fields are
 *     dropped. A value the UI cannot represent never reaches the engine.
 *
 * No DOM, no Web Audio, no engine import: this module is pure data.
 *
 * @module games/harvest-hollow/settings
 */

/** Current settings schema version. Bump together with a migration entry. */
export const SETTINGS_VERSION = 1;

/** Storage namespace; distinct from the save namespace on purpose. */
export const SETTINGS_NAMESPACE = 'harvest-hollow:settings';

/** The key a versioned payload is stored under.
 *
 * NOTE for the next schema bump: the version is baked into the key, so a `SETTINGS_VERSION = 2`
 * build must read `harvest-hollow:settings:v1` (or move to an unversioned key) for
 * `MIGRATIONS[1]` to run against existing profiles — bumping the constant alone would start
 * every stored player at the defaults.
 */
export const SETTINGS_KEY = `${SETTINGS_NAMESPACE}:v${SETTINGS_VERSION}`;

/** Text sizes the HUD can lay out for. 1.5 is deliberately absent until the narrow layout is
 * verified at 213 HUD units (M7 scope holds at two sizes). */
export const TEXT_SCALES = Object.freeze([1, 1.25]);

/** The shape every caller can rely on. */
export const DEFAULT_SETTINGS = Object.freeze({
  /** Master output gain, 0..1. */
  volume: 0.8,
  /** Persisted mute; the pause menu and the touch strip both flip it. */
  muted: false,
  /** 'auto' follows `prefers-reduced-motion`; true/false are explicit player overrides. */
  reduceMotion: /** @type {'auto' | true | false} */ ('auto'),
  /** HUD scale; one of {@link TEXT_SCALES}. */
  textScale: 1,
  /** Absolute art-pixel multiple, or 'auto' to follow the device's default field of view. */
  zoom: /** @type {number | 'auto'} */ ('auto'),
});

/**
 * Migrations from an older stored version. Version 1 is the first shipped schema, so this map is
 * empty; it exists so the seam (and its test) is in place before the first change.
 * @type {Record<number, (payload: object) => object>}
 */
export const MIGRATIONS = Object.freeze({});

/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Coerce one stored blob into a valid settings object. Unknown keys are dropped, invalid values
 * fall back to the default for that field, and a non-object payload becomes the defaults.
 * @param {unknown} raw
 * @returns {{ volume: number, muted: boolean, reduceMotion: 'auto' | boolean, textScale: number, zoom: number | 'auto' }}
 */
export function validateSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? /** @type {Record<string, unknown>} */ (raw) : {};

  const volume = typeof src.volume === 'number' && Number.isFinite(src.volume)
    ? clamp(src.volume, 0, 1)
    : DEFAULT_SETTINGS.volume;

  const muted = typeof src.muted === 'boolean' ? src.muted : DEFAULT_SETTINGS.muted;

  const reduceMotion =
    src.reduceMotion === 'auto' || src.reduceMotion === true || src.reduceMotion === false
      ? src.reduceMotion
      : DEFAULT_SETTINGS.reduceMotion;

  const textScale =
    typeof src.textScale === 'number' && TEXT_SCALES.includes(src.textScale)
      ? src.textScale
      : DEFAULT_SETTINGS.textScale;

  const zoom =
    typeof src.zoom === 'number' && Number.isFinite(src.zoom) && src.zoom > 0
      ? src.zoom
      : src.zoom === 'auto'
        ? 'auto'
        : DEFAULT_SETTINGS.zoom;

  return { volume, muted, reduceMotion, textScale, zoom };
}

/**
 * Apply a partial patch over a settings object (both validated). Used by `set()` and by tests;
 * keeping it here means the UI cannot invent a second merge rule.
 * @param {object} base @param {object} patch
 */
export function mergeSettings(base, patch) {
  return validateSettings({ ...validateSettings(base), ...(patch && typeof patch === 'object' ? patch : {}) });
}

/**
 * Walk a stored envelope up to {@link SETTINGS_VERSION}.
 * @param {unknown} stored
 * @returns {{ settings: ReturnType<typeof validateSettings>, migrated: boolean, rejected: string | null }}
 */
export function migrateSettings(stored) {
  if (!stored || typeof stored !== 'object') {
    return { settings: validateSettings({}), migrated: false, rejected: 'empty' };
  }
  const envelope = /** @type {Record<string, unknown>} */ (stored);
  let version = typeof envelope.version === 'number' && Number.isFinite(envelope.version) ? envelope.version : 0;
  let payload = envelope.payload && typeof envelope.payload === 'object' ? { ...envelope.payload } : { ...envelope };
  let migrated = false;

  if (version > SETTINGS_VERSION) {
    return { settings: validateSettings({}), migrated: false, rejected: `future-version:${version}` };
  }
  while (version < SETTINGS_VERSION) {
    const step = MIGRATIONS[version];
    if (typeof step !== 'function') {
      // No migration chain for this version: salvage what validates out of the stored shape rather
      // than guess at an unknown one (the switch then stops — this is not a "start over").
      return { settings: validateSettings(payload), migrated, rejected: `no-migration:${version}` };
    }
    payload = step(payload);
    version += 1;
    migrated = true;
  }
  return { settings: validateSettings(payload), migrated, rejected: null };
}

/**
 * A storage adapter over localStorage that never throws. Unavailable storage is reported as
 * `null` so the session runs on defaults.
 * @returns {{ getItem(k: string): string | null, setItem(k: string, v: string): boolean, removeItem(k: string): void } | null}
 */
export function createBrowserSettingsStorage() {
  try {
    const probe = `${SETTINGS_KEY}:probe`;
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return {
      getItem: (k) => {
        try {
          return localStorage.getItem(k);
        } catch {
          return null;
        }
      },
      setItem: (k, v) => {
        try {
          localStorage.setItem(k, v);
          return true;
        } catch {
          return false;
        }
      },
      removeItem: (k) => {
        try {
          localStorage.removeItem(k);
        } catch {
          // ignore
        }
      },
    };
  } catch {
    return null;
  }
}

/**
 * Create the settings store. Reads once at construction (guarded), then keeps the live object
 * in memory; `set()` writes best-effort and notifies subscribers.
 *
 * @param {{
 *   storage?: { getItem(k: string): string | null, setItem(k: string, v: string): boolean, removeItem(k: string): void } | null,
 *   key?: string,
 * }} [options]
 */
export function createSettings({ storage = null, key = SETTINGS_KEY } = {}) {
  let current = /** @type {ReturnType<typeof validateSettings>} */ ({ ...DEFAULT_SETTINGS });
  let lastRejected = /** @type {string | null} */ (null);
  /** @type {Set<(s: ReturnType<typeof validateSettings>, changed: Partial<ReturnType<typeof validateSettings>>) => void>} */
  const listeners = new Set();

  if (storage) {
    try {
      const raw = storage.getItem(key);
      if (raw != null) {
        const migrated = migrateSettings(JSON.parse(raw));
        current = migrated.settings;
        lastRejected = migrated.rejected;
        if (migrated.migrated || migrated.rejected) persist();
      }
    } catch {
      // Unreadable or unparsable: defaults stand and the next write replaces the blob.
      lastRejected = 'unreadable';
    }
  }

  function persist() {
    if (!storage) return false;
    try {
      return storage.setItem(key, JSON.stringify({ version: SETTINGS_VERSION, payload: current }));
    } catch {
      return false;
    }
  }

  function notify(changed) {
    for (const fn of listeners) {
      try {
        fn(current, changed);
      } catch {
        // A subscriber must never break the others or the setter.
      }
    }
  }

  return {
    /** The live values (a copy, so callers cannot mutate the store). */
    get: () => ({ ...current }),

    /**
     * Merge a validated patch, persist best-effort, notify only when something actually changed.
     * @param {Partial<ReturnType<typeof validateSettings>>} patch
     * @returns {ReturnType<typeof validateSettings>}
     */
    set(patch) {
      const next = mergeSettings(current, patch);
      /** @type {Record<string, unknown>} */
      const changed = {};
      for (const k of Object.keys(next)) {
        if (next[/** @type {keyof typeof next} */ (k)] !== current[/** @type {keyof typeof current} */ (k)]) {
          changed[k] = next[/** @type {keyof typeof next} */ (k)];
        }
      }
      if (Object.keys(changed).length === 0) return { ...current };
      current = next;
      persist();
      notify(/** @type {any} */ (changed));
      return { ...current };
    },

    /** Restore defaults (and persist them). The change set is diffed so a reset resyncs consumers. */
    reset() {
      const previous = current;
      current = { ...DEFAULT_SETTINGS };
      /** @type {Record<string, unknown>} */
      const changed = {};
      for (const k of Object.keys(current)) {
        if (current[/** @type {keyof typeof current} */ (k)] !== previous[/** @type {keyof typeof previous} */ (k)]) {
          changed[k] = current[/** @type {keyof typeof current} */ (k)];
        }
      }
      persist();
      notify(/** @type {any} */ (changed));
      return { ...current };
    },

    /** @param {(s: ReturnType<typeof validateSettings>, changed: object) => void} fn @returns {() => void} */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Why the last read was not accepted ('unreadable', 'future-version:N', ...), or null. */
    get rejected() {
      return lastRejected;
    },
  };
}
