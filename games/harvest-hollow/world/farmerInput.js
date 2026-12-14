/**
 * farmerInput.js — the farmer-input contract: the harness seam between the engine's input surface
 * and the ported `Farmer`.
 *
 * Porting Rules 5 & 7 (duck-typed hosts, one-way imports) keep the ported `src/js/` classes from
 * importing the engine, so `Farmer.js` names no engine class: it polls a structural three-method
 * view — the `FarmerInput` typedef in `src/js/characters/Farmer.js` — and this module owns the
 * harness side of that contract:
 *
 *   - {@link FARMER_INPUT_ACTIONS} — the action names the farmer polls, the vocabulary the shell's
 *     key bindings resolve into (`CODE_TO_ACTION` in `main.js` binds WASD/arrows/Shift onto them),
 *   - {@link createFarmerInput} — the adapter that narrows any richer input source (the real
 *     `InputManager`, a recorded replay, a headless stub) down to exactly those three lookups.
 *
 * What the farmer polls, in the source:
 *
 *   - held directions — `Game1.isOneOfTheseKeysDown(Game1.oldKBState, Game1.options.moveUpButton)`
 *     and its three siblings (Game1.cs L13055-13073) become `isKeyDown('Up')` and the other three,
 *   - direction release edges — the `moveUpReleased` branch of the same pass (Game1.cs L13074-13105)
 *     becomes `wasKeyReleased('Up')` and the other three,
 *   - the run toggle — `Game1.checkForRunButton` (Game1.cs L13512-13542) reads the run button's
 *     press and release edges, `wasKeyPressed('Run')` / `wasKeyReleased('Run')`,
 *   - the raft — `Farmer.moveRaft` (Farmer.cs L5659-5741) is the one movement path that still polls
 *     keys itself instead of reading `movementDirections`, so the view must outlive one call.
 *
 * The state behind all of it is refreshed once per tick — the source's `InputState.UpdateStates()`
 * (InputState.cs L25-37) re-reads `Keyboard.GetState()` every frame, and the engine's
 * `updateStates(tick)` does the same — so the adapter never caches: every lookup passes straight
 * through to the source, per-tick edges included.
 *
 * Wired by the host: `main.js`'s `Player.update` narrows the engine's input through
 * {@link createFarmerInput} before handing the context to `Farmer.update`, and the headless suites
 * (`tests/verify-farmer.mjs`) exercise the adapter directly. Host-side module (the audit treats
 * `src/games/` as host-side); it imports nothing, so it runs under Node as-is.
 */

/**
 * The action names the farmer polls, in the order the source's input pass reads them. The source
 * reads the same five through `Game1.options` — `moveUpButton` and the
 * other direction buttons (Game1.cs L13055-13073) and the run button (L13512-13542); here they are
 * the shell's action vocabulary, which `CODE_TO_ACTION` in `main.js` binds physical keys onto.
 * @type {readonly string[]}
 */
export const FARMER_INPUT_ACTIONS = Object.freeze(['Up', 'Right', 'Down', 'Left', 'Run']);

/**
 * Narrows any input source down to the three-method `FarmerInput` view the ported farmer polls
 * (typedef: `src/js/characters/Farmer.js`).
 *
 * Pass-through by design: held state and per-tick edges are read straight off the source, never
 * cached, because the source refreshes its input state once per tick (`InputState.UpdateStates()`,
 * InputState.cs L25-37) and the farmer's release branches depend on seeing each edge exactly once.
 * A missing source or lookup degrades to `false` rather than throwing — the same answer the source
 * gives for a button nothing is bound to — so a partial source (a headless context without edges,
 * say) still polls safely, which is what {@link Farmer#pollInput} and {@link Farmer#pollRunButton}
 * feature-test at their call sites.
 *
 * @param {{isKeyDown?: (action: string) => boolean, wasKeyPressed?: (action: string) => boolean, wasKeyReleased?: (action: string) => boolean}|null|undefined} source
 * @returns {{isKeyDown: (action: string) => boolean, wasKeyPressed: (action: string) => boolean, wasKeyReleased: (action: string) => boolean}}
 */
export function createFarmerInput(source) {
  const lookup = (method, action) => {
    if (!source || typeof source[method] !== 'function') return false;
    return Boolean(source[method](action));
  };
  return Object.freeze({
    isKeyDown: (action) => lookup('isKeyDown', action),
    wasKeyPressed: (action) => lookup('wasKeyPressed', action),
    wasKeyReleased: (action) => lookup('wasKeyReleased', action),
  });
}