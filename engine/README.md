# `src/engine/` — game-agnostic runtime API reference

The engine is a small, dependency-free HTML5 Canvas 2D runtime: fixed-timestep loop, input
polling, camera, buffers/lighting, particles, a command bus, and HUD helpers. It carries **zero
game knowledge** — no world constants, no branding, no imports outside `src/engine/`. Games live
in `src/games/<name>/` and may import the engine (and only the engine, unless they own a ported
sim layer). `scripts/audit-port.mjs` enforces both boundaries; keep it that way.

Every module is plain ES modules with no build step: `import { X } from '../../engine/X.js'`.

---

## GameEngine (`GameEngine.js`)

`new GameEngine(canvas, options)` — `canvas` must be an `HTMLCanvasElement` (throws otherwise).

Key options:

| Option | Default | Meaning |
| --- | --- | --- |
| `fixedTimestepMs` | `0` | `0` = variable timestep; otherwise fixed-step updates (e.g. `1000/60`). |
| `bufferLayers` | `['world','ui']` | Off-screen compositing layers. `{ id, resolution? }` — `'native'` draws HUD-space at device resolution; ids matching `light`/`lightmap`/`shadow` auto-composite with `multiply`. |
| `letterbox` | `true` | `false` = fill mode: the logical area follows the container and `zoom` becomes a field-of-view control. |
| `integerZoom` | `true` | Never pick a fractional scale (pixel-art crispness). |
| `errorTitle` | from `title` | Fatal-error screen headline. |
| `codeToAction` | — | `{ Action: ['KeyW', ...] }` bindings for InputManager. |
| `replaceDefaultActions` | `false` | `true` = the action table starts **clean** with only `codeToAction` (no inherited `Up`/`Down`/`UseTool`/`Menus` defaults). |
| `showFps`, `backgroundColor`, `pauseWhenOutOfFocus`, `stopOnError`, `inputClass`, `viewClass` | — | Misc. |

Lifecycle & registration:

- `engine.start()`, `engine.stop()`, `engine.destroy()`.
- `engine.pause(reason)` / `engine.resume(reason)`; `engine.paused` getter.
- `engine.addSystem({ id, update(dt, engine), ignoreFreeze? }, order)` — lower `order` runs first.
- `engine.addDrawLayer({ id, target, order, draw(ctx, engine) }, order)` — `target` defaults to
  the base buffer (`'world'`); `'screen'` is reserved for direct canvas draws.
- `engine.schedule(delayMs, fn, { name, freeze = true, ignorePause = false })` — one-shot timer;
  `freeze: true` sets `freezeControls` meanwhile.
- `engine.nextTick(cb)`, `engine.on(name, cb)`, `engine.resize()`, `engine.showFps` toggle.

**Gotcha:** systems are skipped entirely while `engine.paused` or during `freezeControls` (unless
the system sets `ignoreFreeze: true`). Pause/debug/zoom hotkeys must therefore live in
`engine.input.addKeyListener(...)` and be matched with `input.matchesAction(event.code, 'Pause')`
— listeners keep firing in every state.

## GameView (`GameView.js`)

Viewport math; the engine owns one (`engine.view`).

- `AUTO` (`-1`) — "follow zoom/fit" sentinel accepted by `setZoom`/`setUiScale`.
- `setZoom(value)` — clamped to >= 0.1; negative snaps back to `AUTO`. In fill mode this is FOV.
- `setUiScale(value)`, `resize(w?, h?, dpr?)` — sizing; `fitScale` is the letterbox/fit baseline.
- Coordinate spaces: **logical** (game drawing units, what layers see after `applyTransform`),
  **buffer** (off-screen pixels), **CSS** (page pixels). Conversions: `toLogical`,
  `toLogicalFromCss`, `toCss`, `flipY`, `contains`, `logicalRect`.

## InputManager (`InputManager.js`)

XNA-style *polling* over DOM events. `engine.input` is already wired (canvas + view).

- Per-tick polling: `isKeyDown(nameOrAction)`, `isKeyUp`, `wasKeyPressed` / `wasKeyReleased`
  (true for exactly one tick), `isAnyKeyDown`, `firstKeyPressed`.
- Actions vs codes: `codesFor('Up')` expands an action to every bound code (and `'c'` expands to
  `'KeyC'`). Synthetic codes: `'LeftMouse'`, `'RightMouse'`, `'MiddleMouse'`, `'MouseWheel'`.
- `mouse` (`{ x, y, left, middle, right, wheelDelta, inside, ... }`, logical px) and
  `mousePosition`; `warpMouseTo(x, y)`.
- `rebind(action, codes)` — runtime rebinding; `matchesAction(eventCode, action)` — does a raw
  keydown code belong to an action? Use it in raw listeners instead of hardcoding `'Escape'`.
- `codeToAction` — defaults merge under `InputManager.DEFAULT_CODE_TO_ACTION` unless the
  constructor got `replaceDefaultActions: true` (then only your entries exist).
- `addKeyListener(fn)` — raw keydown listener (works while paused/frozen); return `true` to
  consume the event (it stays out of the polling sets). Returns an unsubscribe function.
- `updateStates()` is called by the engine once per tick — never call it yourself.

## Camera (`Camera.js`)

`new Camera({ pixelZoom = 1, bounds = null, defaultBounds = null })` — `pixelZoom` is world px per
logical px; `bounds` is a live `() => ({ width, height })` provider (world px), `defaultBounds` a
static fallback. No bounds => clamping is a no-op.

- `snapTo(target, view)` — instantly center `target`; accepts a plain `{ x, y }` **or** an entity
  with `.center()`. Use at boot and on reset.
- `follow(target, view, dt, rate = 6.5)` — frame-rate-independent ease toward the same target,
  then `clamp(view)` + `applyOffset()`. Call once per tick. Returns `this`.
- `clamp(view)` / `clampTo(width, height, view)` — maps smaller than the window are centered.
- `worldToLogical(x, y)` **adds** the shake offset (anchored things shake with the world);
  `logicalToWorld(x, y)` does **not** subtract it (mouse aiming stays steady).
- `shake` — set the magnitude (logical px); `applyOffset()` writes integer `offsetX/offsetY`
  (world px, `* pixelZoom`) and zeroes them below 0.01. Decay it yourself per tick.

## Particles (`Particles.js`)

Fixed-capacity pool (`new Particles(capacity = 420)`); a full pool overwrites the oldest — it
never grows and never allocates per frame.

- `spawn({ x, y, vx, vy, ttl, size, color, gravity, kind })` — **`ttl` (seconds) is the duration
  seed**; `life` is the internal elapsed-time counter. Defaults: `ttl 0.5`, `size 2`,
  `kind 'square' | 'spark'`.
- `burst(x, y, color, count = 8, speed = 40)` — radial puff.
- `update(dt)`, `draw(ctx)`, `clear()`.

## GameSession (`GameSession.js`)

The command bus: semantic commands in, events out, rules in middleware.

```js
const ruleset = {
  id: 'my-game',
  createState(options) { return { /* plain serializable state */ }; },
  commands: {
    MY_COMMAND(command, session) { /* mutate session.state; session.emit({...}) */ },
  },
  middleware: [
    { before(command, ctx) { if (blocked(command, ctx.session.state)) ctx.cancelled = true; } },
    { after(command, ctx, result) { /* observe */ } },
  ],
  // optional: factories (builders commands may call), theme, content (data tables),
  // and `serializer` — the save/load seam (see SaveManager below)
};
const session = new GameSession({ ruleset, ...options }); // extras go to createState
```

- `session.dispatch({ type, ... })` — runs `before` hooks, the handler, `after` hooks. Returns
  `null` when a `before` hook sets `ctx.cancelled`; **throws** on an unregistered type (nested
  dispatches from handlers are fine). Built-in: `SWITCH_LOCATION`.
- Events go out twice: `session.emit(e)` queues it for `drainEvents()` (poll once per frame) AND
  synchronously notifies `onEvent(fn)` subscribers (returns an unsubscribe; also `offEvent`).
  Use whichever fits — they don't steal from each other.

## SaveManager (`SaveManager.js`)

The game-agnostic, versioned save/load layer. The manager owns nothing about what a save
*contains*: the game hands it a plain-JSON `payload` and gets back an envelope
`{ format: 'session-save', version, namespace, savedAt, summary, payload }` that survives a
JSON round-trip. Versioning is forward-only — older envelopes walk up through the `migrations`
chain on load (`migrations[n]` upgrades a payload written at version n to version n + 1);
anything newer, older than 1, or with a broken chain is rejected before a byte of live state is
touched. `load` is strictly read-only.

```js
import { SaveManager, createBrowserStorage } from '../engine/SaveManager.js';

const saves = new SaveManager({
  storage: createBrowserStorage('my-game:'), // probes localStorage, falls back to MemoryStorage
  namespace: 'my-game',                      // 1..64 chars of [A-Za-z0-9_-]
  version: 2,                                // integer >= 1
  migrations: { 1: (payload) => ({ ...payload, newField: defaultValue }) },
});
saves.save('slot1', payload, summary); // write receipt { slot, savedAt, summary }
saves.load('slot1');                   // migrated envelope; read-only
saves.listSlots();                     // one corrupt slot never hides the good ones
saves.delete('slot1');                 // idempotent: false when the slot did not exist
saves.importJson('slot1', rawText);    // validate-before-write, migrates on the way in
```

- Every rejection is a `SaveError` (`name: 'SaveError'`) carrying a frozen `SAVE_ERROR_CODES`
  entry — check `err?.code` / `err?.name`, never `instanceof`: `INVALID_NAMESPACE`,
  `INVALID_SLOT`, `STORAGE_WRITE_FAILED`, `NOT_FOUND`, `CORRUPT_SAVE`, `NAMESPACE_MISMATCH`,
  `UNSUPPORTED_VERSION`, `VALIDATION_FAILED`, `NO_SERIALIZER`.
- Storage is an adapter (`{ getItem, setItem, removeItem, keys }`) — `MemoryStorage` is the
  headless-test stand-in and the fallback when `localStorage` is missing or hostile (private
  mode throws on *write*, which is why the probe writes).

### The session seam: `exportSnapshot` / `importSnapshot`

The ruleset's optional `serializer` seam `{ serialize, validate?, deserialize, summary? }` is
where game knowledge lives; the session owns none of it:

- `session.exportSnapshot()` — `serializer.serialize(session)` → plain-JSON payload. Throws
  `NO_SERIALIZER` when the ruleset carries no serializer.
- `session.importSnapshot(payload)` — runs `validate(session, payload)` **first** (anything but
  exactly `true` rejects with `VALIDATION_FAILED`, before any mutation), then `deserialize`,
  then emits the canonical `SNAPSHOT_IMPORTED` event. The shell listens for it and runs its own
  side effects (camera snap, overlay close, pause resume) there — `deserialize` stays DOM-free.
- Pass the manager as a constructor option — `new GameSession({ ruleset, saveManager: saves })`
  — never inside `session.state`; it is infrastructure, not game state. A ruleset that wants
  save *commands* wraps these seams in its own handlers (a `SAVE_GAME` / `LOAD_GAME` /
  `DELETE_SAVE` command bus does exactly that); a ruleset may equally drive them straight from
  hotkeys — the absence of save commands there is the reuse proof.

## math.js & ui/hudHelpers.js

- `clamp(v, min, max)`, `clamp01(v)`, `smoothing(rate, dt)` (`1 - e^(-rate*dt)`, for
  `x += (target - x) * smoothing(rate, dt)`), `makeRandom(seed)` (mulberry32, deterministic).
- `beginHud(ctx, engine)` — pins the transform to CSS px on a `'native'` buffer, returns
  `{ w, h, scale, dpr, restore }`; call `hud.restore()` when done.
- `panel(ctx, x, y, w, h, alpha = 0.72)` — themed backdrop rect;
  `drawBar(ctx, x, y, w, h, ratio, color)` — clamped fill bar.

---

## Minimal skeleton (~20 lines)

A brand-new game needs one canvas (`<canvas id="game">` in a sized `#stage` parent) and this:

```js
import { GameEngine } from '../engine/GameEngine.js';
import { GameSession } from '../engine/GameSession.js';
import { Camera } from '../engine/Camera.js';

const engine = new GameEngine(document.getElementById('game'), {
  fixedTimestepMs: 1000 / 60,
  codeToAction: { Move: ['KeyW', 'KeyA', 'KeyS', 'KeyD'] },
  replaceDefaultActions: true,
});
const session = new GameSession({ ruleset: myRuleset, seed: 1234 });
const camera = new Camera({ defaultBounds: { width: 1600, height: 1200 } });
const player = { x: 800, y: 600 };

camera.snapTo(player, engine.view);
engine.addSystem({
  id: 'sim',
  update(dt) {
    if (engine.input.isKeyDown('Move')) player.x += 100 * dt;
    camera.follow(player, engine.view, dt);
  },
}, 10);
engine.addDrawLayer({
  id: 'world',
  draw(ctx) {
    ctx.save();
    ctx.translate(camera.offsetX - camera.x, camera.offsetY - camera.y);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(player.x - 8, player.y - 8, 16, 16);
    ctx.restore();
  },
}, 10);
engine.start();
```

See `src/games/farm-demo/` for a complete game (ruleset + shell + page) built exactly this way, and
`tests/verify-game-session.mjs` for the headless session test pattern.