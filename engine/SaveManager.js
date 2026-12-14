/**
 * SaveManager.js — the game-agnostic, versioned save/load persistence layer.
 *
 * The manager owns nothing about what a save *contains*: a game hands it a plain-JSON `payload`
 * (built by the ruleset's `serializer` seam on `GameSession`) and gets back an envelope
 * `{ format, version, namespace, savedAt, summary, payload }` that survives a JSON round-trip.
 * Versioning is forward-only — a save written by an older manager is walked up through the
 * `migrations` chain on load, and anything newer, older than 1, or with a broken chain is
 * rejected with `UNSUPPORTED_VERSION` before a single byte of live state is touched.
 *
 * Storage is an adapter — `{ getItem(key), setItem(key, value), removeItem(key), keys() }` —
 * so the same manager runs against `localStorage` (`createBrowserStorage`, which probes it and
 * falls back to an in-memory map when storage is unavailable or hostile) or against
 * {@link MemoryStorage} in headless tests. Failure is typed, never thrown raw: every rejection
 * is a {@link SaveError} carrying a frozen {@link SAVE_ERROR_CODES} entry, and callers check
 * `err?.code` / `err?.name` — never `instanceof`.
 *
 * Nothing here imports anything and no browser global is touched unguarded: the file is pure
 * engine runtime, liftable into another project untouched.
 *
 * @module engine/SaveManager
 */

/**
 * The envelope's `format` tag. Every save this manager writes carries it, and every envelope it
 * reads must match — a JSON blob with a different format tag in the same slot is corrupt, not a
 * save. Game-agnostic on purpose: the string names the envelope, never the game.
 */
export const SAVE_FORMAT = 'session-save';

/** Namespace and slot identifiers: 1..64 chars of `[A-Za-z0-9_-]`, nothing else. */
const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * The typed error codes every rejection carries. Frozen so a caller can trust the set; check
 * membership with `SAVE_ERROR_CODES[code]` or compare `err.code` directly.
 */
export const SAVE_ERROR_CODES = Object.freeze({
  /** The manager's `namespace` option failed the id rule. */
  INVALID_NAMESPACE: 'INVALID_NAMESPACE',
  /** A `slot` argument failed the id rule. */
  INVALID_SLOT: 'INVALID_SLOT',
  /** The storage adapter refused the write (quota, private mode, a throwing adapter). */
  STORAGE_WRITE_FAILED: 'STORAGE_WRITE_FAILED',
  /** No save exists in the slot. */
  NOT_FOUND: 'NOT_FOUND',
  /** The slot holds something that is not a readable, well-formed envelope. */
  CORRUPT_SAVE: 'CORRUPT_SAVE',
  /** The envelope belongs to a different namespace than this manager. */
  NAMESPACE_MISMATCH: 'NAMESPACE_MISMATCH',
  /** The envelope's version is newer than the manager, older than 1, or its migration chain breaks. */
  UNSUPPORTED_VERSION: 'UNSUPPORTED_VERSION',
  /** The ruleset's `validate` hook answered false for the payload. */
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  /** The ruleset carries no `serializer` seam (export or import asked for one that does not exist). */
  NO_SERIALIZER: 'NO_SERIALIZER',
});

/**
 * The one error type every rejection is. `name` is `'SaveError'` and `code` is a
 * {@link SAVE_ERROR_CODES} entry; callers test `err?.code` / `err?.name`, never `instanceof`
 * (the porting audit forbids cross-module `instanceof` across the whole tree).
 */
export class SaveError extends Error {
  /**
   * @param {string} code a {@link SAVE_ERROR_CODES} entry
   * @param {string} message human-readable detail
   */
  constructor(code, message) {
    super(message);
    this.name = 'SaveError';
    this.code = code;
  }
}

/**
 * An in-memory storage adapter — the headless-test stand-in and the fallback when
 * {@link createBrowserStorage} finds no usable `localStorage`. Same four-method surface as the
 * browser adapter, keyed by the logical key the manager composes (`namespace:slot`).
 */
export class MemoryStorage {
  constructor() {
    /** @type {Map<string, string>} */
    this._map = new Map();
  }

  /** @param {string} key @returns {string|null} */
  getItem(key) {
    return this._map.has(key) ? this._map.get(key) : null;
  }

  /** @param {string} key @param {string} value */
  setItem(key, value) {
    this._map.set(key, String(value));
  }

  /** @param {string} key */
  removeItem(key) {
    this._map.delete(key);
  }

  /** @returns {string[]} every key currently stored */
  keys() {
    return [...this._map.keys()];
  }
}

/**
 * Wraps a browser storage object into the adapter surface, prefixing every logical key so two
 * games on one origin cannot collide, and stripping the prefix back off `keys()`.
 * @param {Storage} store the probed `localStorage`-shaped object
 * @param {string} keyPrefix prepended to every logical key
 */
function wrapBrowserStorage(store, keyPrefix) {
  return {
    /** @param {string} key @returns {string|null} */
    getItem: (key) => store.getItem(keyPrefix + key),
    /** @param {string} key @param {string} value */
    setItem: (key, value) => { store.setItem(keyPrefix + key, String(value)); },
    /** @param {string} key */
    removeItem: (key) => { store.removeItem(keyPrefix + key); },
    /** @returns {string[]} the prefixed keys, un-prefixed back to logical keys */
    keys: () => {
      const out = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (typeof key === 'string' && key.startsWith(keyPrefix)) out.push(key.slice(keyPrefix.length));
      }
      return out;
    },
  };
}

/**
 * The browser storage adapter: probes the real `localStorage` with a write / read / remove of a
 * `__probe__` key inside a try/catch (private mode and locked-down contexts throw on *write*, not
 * on read, so the write is the probe) and falls back to a fresh {@link MemoryStorage} when the
 * probe fails or no storage object exists at all. The lookup goes through `globalThis`, so the
 * module never references a bare browser global and stays importable in Node.
 *
 * @param {string} [keyPrefix='save:'] prepended to every logical key inside the browser store
 * @returns {{ getItem: Function, setItem: Function, removeItem: Function, keys: Function }}
 */
export function createBrowserStorage(keyPrefix = 'save:') {
  let store = null;
  try {
    const candidate = globalThis.localStorage;
    if (candidate && typeof candidate.setItem === 'function') {
      const probeKey = `${keyPrefix}__probe__`;
      candidate.setItem(probeKey, '1');
      const readable = candidate.getItem(probeKey) === '1';
      candidate.removeItem(probeKey);
      if (readable) store = candidate;
    }
  } catch {
    store = null; // private mode / security error: the fallback takes over silently
  }
  return store ? wrapBrowserStorage(store, keyPrefix) : new MemoryStorage();
}

/**
 * The versioned save manager. One manager serves one namespace (a game's saves) at one current
 * `version`; older envelopes are walked up through `migrations` on load and never rewritten in
 * place — {@link SaveManager#load} is read-only, and only `save` / `importJson` / `delete` write.
 *
 * Typical wiring (host-side, outside `src/engine/`):
 *
 * ```js
 * const saves = new SaveManager({
 *   storage: createBrowserStorage('my-game:'),
 *   namespace: 'my-game',
 *   version: 2,
 *   migrations: { 1: (payload) => ({ ...payload, newField: defaultValue }) },
 * });
 * const session = new GameSession({ ruleset, saveManager: saves });
 * session.exportSnapshot();            // ruleset serializer -> payload
 * saves.save('slot1', payload, summary);
 * ```
 */
export class SaveManager {
  /**
   * @param {Object} [options]
   * @param {{ getItem: Function, setItem: Function, removeItem: Function, keys: Function }} [options.storage]
   *   the adapter; defaults to a fresh {@link MemoryStorage}
   * @param {string} [options.namespace='default'] the save namespace — one manager per namespace
   * @param {number} [options.version=1] the manager's current save version (integer >= 1)
   * @param {Object<number, (payload: any) => any>} [options.migrations] forward-only upgrade chain:
   *   `migrations[n]` upgrades a payload written at version `n` to version `n + 1`
   */
  constructor({ storage = new MemoryStorage(), namespace = 'default', version = 1, migrations = {} } = {}) {
    if (typeof namespace !== 'string' || !ID_RE.test(namespace)) {
      throw new SaveError(SAVE_ERROR_CODES.INVALID_NAMESPACE, `Invalid save namespace: ${String(namespace)}`);
    }
    if (!Number.isInteger(version) || version < 1) {
      throw new SaveError(SAVE_ERROR_CODES.UNSUPPORTED_VERSION, `Invalid save version: ${String(version)}`);
    }
    this.storage = storage;
    this.namespace = namespace;
    this.version = version;
    /** @type {Object<number, (payload: any) => any>} */
    this.migrations = migrations;
  }

  /**
   * Validates a slot id and composes the storage key (`namespace:slot`).
   * @param {string} slot
   * @returns {string} the storage key
   */
  keyFor(slot) {
    if (typeof slot !== 'string' || !ID_RE.test(slot)) {
      throw new SaveError(SAVE_ERROR_CODES.INVALID_SLOT, `Invalid save slot: ${String(slot)}`);
    }
    return `${this.namespace}:${slot}`;
  }

  /**
   * Writes a save: wraps `payload` in the current envelope, serialises, and stores. A throwing
   * adapter (quota, private mode) surfaces as `STORAGE_WRITE_FAILED`, never a raw exception.
   * @param {string} slot
   * @param {any} payload plain-JSON game state
   * @param {object|null} [summary] a small display summary for {@link SaveManager#listSlots}
   * @returns {{ slot: string, savedAt: string, summary: object|null }} the write receipt
   */
  save(slot, payload, summary = null) {
    const key = this.keyFor(slot);
    const envelope = {
      format: SAVE_FORMAT,
      version: this.version,
      namespace: this.namespace,
      savedAt: new Date().toISOString(),
      summary: summary ?? null,
      payload,
    };
    let text;
    try {
      text = JSON.stringify(envelope);
    } catch {
      throw new SaveError(SAVE_ERROR_CODES.STORAGE_WRITE_FAILED, `Save payload for slot '${slot}' is not JSON-serialisable.`);
    }
    try {
      this.storage.setItem(key, text);
    } catch {
      throw new SaveError(SAVE_ERROR_CODES.STORAGE_WRITE_FAILED, `Storage refused the write for slot '${slot}'.`);
    }
    return { slot, savedAt: envelope.savedAt, summary: envelope.summary };
  }

  /**
   * Reads a slot — read-only. Returns the envelope with its payload migrated up to the manager's
   * current version; nothing is rewritten and no live state is touched. Rejections: `NOT_FOUND`
   * (empty slot), `CORRUPT_SAVE` (unparseable or malformed), `NAMESPACE_MISMATCH` (another
   * namespace's envelope), `UNSUPPORTED_VERSION` (newer, pre-1, or a broken migration chain).
   * @param {string} slot
   * @returns {{ format: string, version: number, namespace: string, savedAt: string, summary: object|null, payload: any }}
   */
  load(slot) {
    const key = this.keyFor(slot);
    let text = null;
    try {
      text = this.storage.getItem(key);
    } catch {
      text = null; // an adapter that throws on read reads as "no save" rather than crashing the load
    }
    if (text == null) {
      throw new SaveError(SAVE_ERROR_CODES.NOT_FOUND, `No save in slot '${slot}'.`);
    }
    return this._parseEnvelope(slot, text);
  }

  /**
   * Parses and validates stored text into an envelope, migrating the payload up to the current
   * version. Shared by {@link SaveManager#load} and {@link SaveManager#importJson}.
   * @param {string} slot the slot being read (error detail only)
   * @param {string} text the raw stored JSON
   * @returns {object} the validated envelope, payload migrated
   */
  _parseEnvelope(slot, text) {
    let envelope;
    try {
      envelope = JSON.parse(text);
    } catch {
      throw new SaveError(SAVE_ERROR_CODES.CORRUPT_SAVE, `Slot '${slot}' does not hold valid JSON.`);
    }
    if (envelope == null || typeof envelope !== 'object' || Array.isArray(envelope)) {
      throw new SaveError(SAVE_ERROR_CODES.CORRUPT_SAVE, `Slot '${slot}' does not hold a save envelope.`);
    }
    if (envelope.format !== SAVE_FORMAT) {
      throw new SaveError(SAVE_ERROR_CODES.CORRUPT_SAVE, `Slot '${slot}' holds a foreign format '${String(envelope.format)}'.`);
    }
    if (envelope.namespace !== this.namespace) {
      throw new SaveError(SAVE_ERROR_CODES.NAMESPACE_MISMATCH, `Slot '${slot}' belongs to namespace '${String(envelope.namespace)}'.`);
    }
    const version = envelope.version;
    if (!Number.isInteger(version) || version < 1) {
      throw new SaveError(SAVE_ERROR_CODES.UNSUPPORTED_VERSION, `Slot '${slot}' has an unusable version ${String(version)}.`);
    }
    if (version > this.version) {
      throw new SaveError(SAVE_ERROR_CODES.UNSUPPORTED_VERSION, `Slot '${slot}' was written by a newer save format (v${version} > v${this.version}).`);
    }
    let payload = envelope.payload;
    for (let v = version; v < this.version; v += 1) {
      const step = this.migrations[v];
      if (typeof step !== 'function') {
        throw new SaveError(SAVE_ERROR_CODES.UNSUPPORTED_VERSION, `No migration from v${v} to v${v + 1} for slot '${slot}'.`);
      }
      let migrated;
      try {
        migrated = step(payload); // forward-only: each step lands exactly one version higher
      } catch (err) {
        // A migration that throws makes the payload unreadable at this version — typed
        // CORRUPT_SAVE, never the migration's raw error (callers branch on `err?.code`).
        throw new SaveError(
          SAVE_ERROR_CODES.CORRUPT_SAVE,
          `Migration v${v} to v${v + 1} failed for slot '${slot}': ${err?.message ?? 'unknown error'}.`,
        );
      }
      payload = migrated;
    }
    return { ...envelope, version: this.version, payload };
  }

  /**
   * Lists every slot in this namespace. A slot that cannot be parsed or validated is reported as
   * a corrupt entry — `{ slot, corrupt: true, error, savedAt: null, summary: null }` — instead of
   * failing the whole listing, so one bad slot never hides the good ones.
   * @returns {Array<{ slot: string, corrupt: boolean, savedAt: string|null, summary: object|null, version?: number, error?: string }>}
   */
  listSlots() {
    const prefix = `${this.namespace}:`;
    let keys = [];
    try {
      keys = this.storage.keys();
    } catch {
      keys = [];
    }
    const out = [];
    for (const key of keys) {
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const slot = key.slice(prefix.length);
      if (!ID_RE.test(slot)) continue; // a key this manager would never have written: skip
      let text = null;
      try {
        text = this.storage.getItem(key);
      } catch {
        text = null;
      }
      if (text == null) continue; // a key with no value: not a save
      try {
        const envelope = this._parseEnvelope(slot, text);
        out.push({ slot, corrupt: false, savedAt: envelope.savedAt ?? null, summary: envelope.summary ?? null, version: envelope.version });
      } catch (err) {
        out.push({
          slot,
          corrupt: true,
          error: err?.message ?? 'Unreadable save.',
          savedAt: null,
          summary: null,
        });
      }
    }
    return out;
  }

  /**
   * Deletes a slot. Deleting an empty slot is not an error — removal is idempotent.
   * @param {string} slot
   * @returns {boolean} true when the slot existed and was removed
   */
  delete(slot) {
    const key = this.keyFor(slot);
    let existed = false;
    try {
      existed = this.storage.getItem(key) != null;
      this.storage.removeItem(key);
    } catch {
      return false; // an adapter that throws on remove did not remove anything
    }
    return existed;
  }

  /**
   * Imports externally-produced JSON into a slot: the text is parsed and validated as an envelope
   * for THIS namespace (format, namespace, version, migration chain) BEFORE anything is written,
   * and the migrated payload is stored at the manager's current version. A rejected import leaves
   * the slot exactly as it was.
   * @param {string} slot the destination slot
   * @param {string} text the raw save JSON
   * @returns {{ slot: string, savedAt: string, summary: object|null }} the write receipt
   */
  importJson(slot, text) {
    if (typeof text !== 'string') {
      throw new SaveError(SAVE_ERROR_CODES.CORRUPT_SAVE, 'importJson expects a JSON string.');
    }
    // Slot first: an invalid slot is rejected with INVALID_SLOT before any parsing happens, so the
    // failure names the actual problem instead of a misleading "slot does not hold valid JSON".
    this.keyFor(slot);
    const envelope = this._parseEnvelope(slot, text); // validate before writing — nothing mutates on rejection
    return this.save(slot, envelope.payload, envelope.summary ?? null);
  }
}
