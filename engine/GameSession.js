/**
 * GameSession.js — the game-agnostic command bus: a session's single entry point for semantic
 * commands, ruleset middleware and pub/sub events.
 *
 * The session owns nothing game-specific. A **ruleset** supplies the game: an optional `createState`
 * factory that builds the state bag from the constructor's remaining options, and an optional
 * `commands` map of `[type, handler]` pairs registered on top of the built-in `SWITCH_LOCATION`.
 * Handlers have the shape `(command, session) => result` and talk to the session through its public
 * surface only — `session.state`, `session.locations`, `session.activeLocationKey`,
 * `session.emit(...)` — so a command can never reach into a host object it does not own.
 *
 * `dispatch()` runs the ruleset's middleware `before` hooks (a hook that sets `ctx.cancelled` blocks
 * execution), executes the registered handler, then runs the `after` hooks with the result. An
 * unregistered type throws, so a typo'd command fails loudly instead of silently doing nothing.
 *
 * Events go out two ways: `emit()` queues the event on `this.events` (the polling drain, kept for
 * renderers and tests that read the queue once per frame) AND synchronously notifies a snapshot of
 * the subscribed listeners, so subscribing/unsubscribing from inside a callback is safe. Nothing in
 * here imports anything: the file is pure engine runtime, liftable into another project untouched.
 *
 * @module engine/GameSession
 */

/**
 * @typedef {Object} SessionCommand
 * @property {string} type
 */

/**
 * @typedef {Object} SessionEvent
 * @property {string} type
 */

/**
 * The ruleset's optional persistence seam (Phase 15). `serialize` turns the live session into a
 * plain-JSON payload; `deserialize` rebuilds live state from a payload and must stay DOM-free —
 * the shell handles screen/pause side effects from the `SNAPSHOT_IMPORTED` event instead.
 * `validate` answers whether a payload is safe to import (checked BEFORE any mutation), and
 * `summary` produces the small display record a save slot list shows.
 * @typedef {Object} RulesetSerializer
 * @property {(session: GameSession) => any} serialize
 * @property {(session: GameSession, payload: any) => boolean} [validate]
 * @property {(session: GameSession, payload: any) => void} deserialize
 * @property {(payload: any) => object} [summary]
 */

/**
 * @typedef {Object} Ruleset
 * @property {string} [id]
 * @property {object} [content] data-driven tables injected into the game's ported classes
 * @property {object} [theme] presentation registry (tile/object descriptors)
 * @property {Array<{ before?: Function, after?: Function }>} [middleware] hooks around every dispatch
 * @property {object} [factories] game-specific instance builders commands may call
 * @property {(options: object) => object} [createState] builds `session.state` from the constructor's
 *   remaining options; without it the state is a shallow copy of those options
 * @property {Object<string, (command: SessionCommand, session: GameSession) => unknown>} [commands]
 *   `[type, handler]` pairs registered on top of the built-in `SWITCH_LOCATION`
 * @property {RulesetSerializer} [serializer] the optional save/load seam (see {@link RulesetSerializer})
 */

export class GameSession {
  /**
   * @param {Object} [options]
   * @param {Ruleset} [options.ruleset] the game's ruleset (state factory, commands, middleware, factories)
   * @param {Map<string, object>} [options.locations] key -> location instance the commands act on
   * @param {string|null} [options.activeLocationKey]
   * @param {...object} options anything else — handed verbatim to `ruleset.createState`, so the
   *   ruleset decides what the state bag keeps (a game's characters, randomness, host-owned keys…)
   */
  constructor({ ruleset = {}, locations = new Map(), activeLocationKey = null, saveManager = null, ...options } = {}) {
    this.ruleset = ruleset;
    this.locations = locations;
    this.activeLocationKey = activeLocationKey;
    /**
     * The optional persistence layer (Phase 15) — a {@link SaveManager}-shaped object supplied by
     * the host. Kept OUT of `session.state` (it is infrastructure, not game state), and only ever
     * touched by {@link GameSession#exportSnapshot} / {@link GameSession#importSnapshot} and the
     * host's own save commands.
     * @type {object|null}
     */
    this.saveManager = saveManager;
    /** @type {object} the ruleset's state bag (or a copy of the leftover options without one) */
    this.state = typeof ruleset.createState === 'function' ? ruleset.createState(options) : { ...options };
    /** Queued events; polling consumers take them via {@link drainEvents}. */
    /** @type {SessionEvent[]} */
    this.events = [];
    /** @type {Set<(event: SessionEvent) => void>} */
    this._eventListeners = new Set();
    /** @type {Map<string, (command: SessionCommand, session: GameSession) => unknown>} */
    this._commands = new Map();

    // The one built-in command: switching the active location is location-bus mechanics, not game
    // rules, so every ruleset gets it. A ruleset's own `commands` entry of the same type overrides it.
    this.registerCommand('SWITCH_LOCATION', (command, session) => {
      session.activeLocationKey = command.key;
      session.emit({ type: 'LOCATION_SWITCHED', key: command.key });
      return session.activeLocation;
    });
    for (const [type, handler] of Object.entries(ruleset.commands ?? {})) {
      this.registerCommand(type, handler);
    }
  }

  /**
   * The location commands act on.
   * @returns {object|null}
   */
  get activeLocation() {
    return this.locations.get(this.activeLocationKey) ?? null;
  }

  /**
   * Registers (or re-registers) a command handler. Handlers are plain functions of
   * `(command, session)`; anything they need lives on the session or in the ruleset.
   * @param {string} type
   * @param {(command: SessionCommand, session: GameSession) => unknown} handler
   * @returns {GameSession} this
   */
  registerCommand(type, handler) {
    this._commands.set(type, handler);
    return this;
  }

  /**
   * Runs middleware `before` hooks, the command, then `after` hooks. A `before` hook that sets
   * `ctx.cancelled` blocks execution (the seam a custom game gates actions on) and the command is
   * looked up only after cancellation, so a cancelled dispatch of an unknown type cannot throw.
   * @param {SessionCommand} command
   * @returns {unknown} the command's result, or `null` when cancelled
   */
  dispatch(command) {
    /** @type {{ session: GameSession, cancelled: boolean }} */
    const ctx = { session: this, cancelled: false };

    for (const mw of this.ruleset.middleware ?? []) {
      mw.before?.(command, ctx);
      if (ctx.cancelled) return null;
    }

    const handler = this._commands.get(command.type);
    if (!handler) throw new Error(`Unknown command: ${command.type}`);

    const result = handler(command, this);

    for (const mw of this.ruleset.middleware ?? []) {
      mw.after?.(command, ctx, result);
    }

    return result;
  }

  /**
   * Queues the event on {@link GameSession#events} AND notifies a snapshot of the listeners, so a
   * listener that unsubscribes during notification cannot corrupt the iteration.
   * @param {SessionEvent} event
   * @returns {SessionEvent} the event, for call-site chaining
   */
  emit(event) {
    this.events.push(event);
    for (const listener of [...this._eventListeners]) listener(event);
    return event;
  }

  /**
   * Subscribes to every subsequent {@link GameSession#emit}.
   * @param {(event: SessionEvent) => void} listener
   * @returns {() => void} the unsubscribe function
   */
  onEvent(listener) {
    this._eventListeners.add(listener);
    return () => this.offEvent(listener);
  }

  /**
   * @param {(event: SessionEvent) => void} listener
   */
  offEvent(listener) {
    this._eventListeners.delete(listener);
  }

  /**
   * Takes every queued event and empties the queue — the polling consumer's per-frame drain.
   * Pub/sub notification is independent: subscribers see events whether or not anything drains.
   * @returns {SessionEvent[]}
   */
  drainEvents() {
    return this.events.splice(0, this.events.length);
  }

  /**
   * Phase 15 seam: the ruleset's `serializer.serialize(session)` — a plain-JSON snapshot of the
   * live session. The session owns no knowledge of what the snapshot contains; the ruleset does.
   * Throws a `SaveError`-shaped rejection (`NO_SERIALIZER`) when the ruleset carries no serializer,
   * so a save attempt against a ruleset that cannot snapshot fails loudly instead of writing junk.
   * @returns {any} the serialised payload
   */
  exportSnapshot() {
    const serializer = this.ruleset.serializer;
    if (!serializer || typeof serializer.serialize !== 'function') {
      const err = new Error('This ruleset has no serializer seam; exportSnapshot is unavailable.');
      err.name = 'SaveError';
      err.code = 'NO_SERIALIZER';
      throw err;
    }
    return serializer.serialize(this);
  }

  /**
   * Phase 15 seam: rebuilds live state from a payload through the ruleset's `deserialize`.
   * The ruleset's optional `validate` hook runs FIRST and answers for the whole payload — a
   * payload it rejects (or a ruleset without `deserialize`) throws a `SaveError`-shaped
   * rejection (`VALIDATION_FAILED` / `NO_SERIALIZER`) before any mutation happens, so a bad
   * load never leaves live state half-imported. On success the session emits the canonical
   * `SNAPSHOT_IMPORTED` event; the shell listens for it and runs its own side effects
   * (camera snap, overlay close, pause resume) there — `deserialize` itself stays DOM-free.
   * @param {any} payload the snapshot, as produced by {@link GameSession#exportSnapshot}
   * @returns {any} whatever `deserialize` returns (the ruleset's choice)
   */
  importSnapshot(payload) {
    const serializer = this.ruleset.serializer;
    if (!serializer || typeof serializer.deserialize !== 'function') {
      const err = new Error('This ruleset has no serializer seam; importSnapshot is unavailable.');
      err.name = 'SaveError';
      err.code = 'NO_SERIALIZER';
      throw err;
    }
    if (typeof serializer.validate === 'function' && serializer.validate(this, payload) !== true) {
      const err = new Error('Snapshot rejected by the ruleset serializer validation.');
      err.name = 'SaveError';
      err.code = 'VALIDATION_FAILED';
      throw err;
    }
    const result = serializer.deserialize(this, payload);
    this.emit({ type: 'SNAPSHOT_IMPORTED' });
    return result;
  }
}