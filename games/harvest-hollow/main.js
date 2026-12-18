/**
 * main.js — Harvest Hollow bootstrap: the composition root, thin by design.
 *
 * Phase 5 decomposed the old 3600-line `src/js/main.js` into this game folder: the orchestrator
 * (`game.js` — systems, draw layers, hotkeys, the sleep/warp seams), the shell modules (`render/`,
 * `ruleset/`, `world/`), and this entry, which owns exactly three things:
 *
 *   1. `startGame` — the `GameEngine` options (the authored reference view, the fixed timestep, the
 *      buffer layers, the key tracking), the boot tail (status footer, title card, `data-booted`),
 *      and the browser auto-boot guard.
 *   2. The public surface re-export below — the symbols the headless suites and `window.harvestHollow`
 *      read. Nothing here re-implements game logic; it re-exports what the decomposed modules own.
 *   3. Nothing else. The engine knows nothing about farming, and this file knows nothing about
 *      either — it only wires them.
 *
 * `index.html` loads this module (`./games/harvest-hollow/main.js`); the auto-boot guard below
 * keeps it a no-op under Node, where the suites import `startGame` and pass their own canvas.
 *
 * @module games/harvest-hollow/main
 */

import { GameEngine } from '../../engine/GameEngine.js';
import { Camera } from '../../engine/Camera.js';
import { Particles } from '../../engine/Particles.js';
import { beginHud } from '../../engine/ui/hudHelpers.js';
import { registerGame } from './game.js';
import { loadSpriteAtlases } from './render/spriteArt.js';
import { createSettings, createBrowserSettingsStorage } from './settings.js';
import {
  SIM_TILE,
  ART_TILE,
  PIXEL_ZOOM,
  VIEW_SCALE,
  TOOL_ORDER,
  SEED_FOR_TOOL,
  TOOLS,
  TILE_TYPE,
  HOTKEY_CODES,
  POLLED_CODES,
  CODE_TO_ACTION,
  WATER_TILE,
  DIGGABLE_TILE,
} from './constants.js';
import { GameLocation, SEASON } from '../../js/locations/GameLocation.js';
import { Crop } from '../../js/crops/Crop.js';
import { HoeDirt, DIRT_STATE } from '../../js/terrain/HoeDirt.js';
import { Tree } from '../../js/terrain/Tree.js';
import { Grass } from '../../js/terrain/Grass.js';
import { Tool, Hoe, WateringCan, UPGRADE_TIER } from '../../js/tools/Tool.js';
import { Axe } from '../../js/tools/Axe.js';
import { SeedTool } from './world/SeedTool.js';
import { FarmWorld, FarmProp } from './world/FarmWorld.js';
import { Player } from './world/Player.js';
import { Chest } from '../../js/objects/Chest.js';
import { Item } from '../../js/objects/Item.js';
import { Farmer } from '../../js/characters/Farmer.js';
import { Character, FACING } from '../../js/characters/Character.js';

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

/**
 * Creates the engine, registers the game, and starts the loop. Verbatim from the old `main.js`
 * (L3452-3556) — the options block, the diagnostics footer, and the title-card boot are unchanged;
 * only `registerGame` moved (`./game.js`).
 *
 * @param {Object} [options]
 * @param {HTMLCanvasElement|null} [options.canvas] Defaults to `#game`.
 * @param {Partial<import('../../engine/GameEngine.js').GameEngineOptions>} [options.engineOptions]
 * @param {Record<string, HTMLImageElement | null>} [options.atlases] Milestone 6 Stage B: the
 *   preloaded sprite-sheet bundle (the browser auto-boot below awaits it before calling this);
 *   omitted or empty keeps every painter on its procedural Stage A art.
 * @returns {object} the game handle from `registerGame` (carries `engine`, `world`, `player`,
 *   `camera`, `particles`, `session`, `debugPanel`, `minePrompt`, `showTitle`, `startPlaying`)
 */
export function startGame(options = {}) {
  const canvas =
    options.canvas ?? (typeof document !== 'undefined' ? document.getElementById('game') : null);
  if (!canvas) throw new Error('startGame: no canvas found (expected #game).');

  const engine = new GameEngine(canvas, {
    // The authored reference view: what `-`/`=`/`0` treat as zoom x1 and what the fit is measured
    // against. In fill mode below the *actual* visible area grows from this to cover the window.
    logicalWidth: 1280,
    logicalHeight: 720,
    // Deterministic simulation: farming maths stay frame-rate independent, and a 144 Hz monitor
    // cannot desync growth timers from movement. Rendering still runs at display rate.
    fixedTimestepMs: 1000 / 60,
    // world -> light (multiply) -> fog (source-over) -> ui. Order here is the composite order.
    //
    // `world`, `light` and `fog` are `'logical'` (the default): they cover the visible world area, so the
    // camera transform and the light pass are in the same units and the multiply lands on the right
    // tiles. Milestone 2's `fog` is source-over (not a LIGHT_TARGETS name), so its night bands veil the
    // lit world instead of multiplying it, and it sits between the light and the ui. `ui` is `'native'` —
    // the canvas's own pixel size, drawn in CSS pixels at `dpr` — because a HUD baked into a zoomed
    // logical surface is illegible: at `=`'s ceiling the farm is 320 logical px wide, and a 13 px label
    // would be rasterised inside that strip and then upscaled by k.
    bufferLayers: [{ id: 'world' }, { id: 'light' }, { id: 'fog' }, { id: 'ui', resolution: 'native' }],
    // The canvas always covers its parent, which is how `Game1` sizes its backbuffer in windowed and
    // full-screen mode: a bigger window shows more of the map rather than growing the picture, so the
    // stage never shows letterbox bars and `-` / `=` become a real field-of-view control.
    letterbox: false,
    // Fractional scaling for the demo. With integer zoom on, the engine floors every scale to
    // `min(floor(request), floor(fit))`, so a window that fits between one and two whole art pixels
    // (i.e. most 1080p/1440p windows, where 2x = 1440 tall does not fit) drops to 1x art pixels: a very
    // far-out view, and only whole-pixel steps for the zoom keys. Fractional scale + PointClamp below
    // keeps the default framing at the window fit, matching the shipped game, whose zoom is fractional.
    integerZoom: false,
    imageSmoothing: false, // SamplerState.PointClamp
    pauseWhenOutOfFocus: true, // options.pauseWhenOutOfFocus
    showFps: false, // toggle live with F3
    stopOnError: false, // one bad system must not take the farm down with it
    profileSystems: false, // flip to true to fill engine.systemTimings / engine.slowestSystems
    // Polling is restricted to game keys so the browser keeps its own shortcuts.
    trackAllKeys: false,
    trackedKeys: [...POLLED_CODES, ...HOTKEY_CODES],
    // The game's full action map (Phase 1 Step 3): the engine ships generic defaults only.
    codeToAction: CODE_TO_ACTION,
    preventDefaultForTrackedKeys: false, // body is overflow:hidden, so nothing scrolls anyway
    ...options.engineOptions,
  });

  const game = registerGame(engine, { atlases: options.atlases ?? null, settings: options.settings ?? null });

  // Engine diagnostics -> the footer, instead of a debugger.
  const status = typeof document !== 'undefined' ? document.getElementById('status') : null;
  const paintStatus = () => {
    if (!status) return;
    const view = engine.view;
    status.textContent =
      `canvas ${view.bufferWidth}x${view.bufferHeight}` +
      `  css ${Math.round(view.cssWidth)}x${Math.round(view.cssHeight)}` +
      // Milestone 7: the status line reports the field of view the policy actually resolved — the
      // art scale in CSS pixels per tile, which is the number the policy clamps (24-64).
      `  tile ${(view.scale * ART_TILE).toFixed(0)}px` +
      `  view ${view.logicalWidth}x${view.logicalHeight}` +
      `  k ${view.k.toFixed(2)}  dpr ${view.dpr.toFixed(2)}` +
      `  ${engine.fps.toFixed(0)} fps`;
  };
  engine.on('resize', paintStatus);
  engine.on('visibility', ({ hidden }) => {
    if (hidden) toastHidden(true);
    else toastHidden(false);
  });
  engine.on('error', ({ error, where }) => {
    if (status) status.textContent = `error in ${where}: ${error?.message ?? error}`;
  });
  engine.on('drop-steps', ({ dropped }) => {
    if (status) status.textContent = `dropped ${dropped} fixed steps — simulation is too slow`;
  });

  // The engine has no per-frame event, and the footer is diagnostics, not gameplay: refresh it once
  // a second instead of writing DOM text inside a draw layer every frame.
  const statusTimer =
    typeof setInterval === 'function' && status ? setInterval(paintStatus, 1000) : null;
  engine.on('stop', () => {
    if (statusTimer !== null) clearInterval(statusTimer);
  });

  // Boot on the title card, not on the farm. The rAF loop has to run — the card is drawn by a draw layer,
  // and `GameEngine` renders every frame whatever the pause state — but nothing may tick until the player
  // dismisses it, so the engine starts paused under `'title'`. `GameEngine.GameMode.Title` is
  // `Game1.titleScreenGameMode` (Game1.cs L300), which is also the value a fresh `Game1` has by default
  // because `_gameMode` (L952) is an uninitialized byte, and what `ExitToTitle` sets (L2132).
  game.showTitle();
  engine.start(GameEngine.GameMode.Title);
  paintStatus();
  canvas.focus?.();

  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-booted', '');
  if (typeof window !== 'undefined') window.harvestHollow = { engine, ...game };

  return game;

  /** Focus nudges keep the reason for a pause visible without a toast system. */
  function toastHidden(hidden) {
    if (!status) return;
    status.textContent = hidden
      ? 'window hidden — simulation clamped, held keys released'
      : 'back — press any movement key to continue';
  }
}

// ---------------------------------------------------------------------------
// The public surface
// ---------------------------------------------------------------------------

/**
 * The symbols the headless suites and `window.harvestHollow` read. Unchanged from the old `main.js`
 * (L3559-3593) — same names, now re-exported from the decomposed modules instead of declared here.
 * The Phase 11.0 coordinate-space contract lives in `./constants.js`; the ported classes live under
 * `../../js/`; the shell classes (Player, SeedTool, FarmWorld) live in `./world/`.
 */
export {
  TOOLS,
  TILE_TYPE,
  SEED_FOR_TOOL,
  TOOL_ORDER,
  WATER_TILE,
  DIGGABLE_TILE,
  // The Phase 11.0 coordinate-space contract: SIM (64 px tiles, everything the port measures),
  // ART (16 px placeholder art), PIXEL_ZOOM (SIM -> ART), VIEW_SCALE (SIM -> logical view).
  SIM_TILE,
  ART_TILE,
  PIXEL_ZOOM,
  VIEW_SCALE,
  GameLocation,
  SEASON,
  Crop,
  HoeDirt,
  DIRT_STATE,
  Tree,
  Grass,
  Tool,
  Hoe,
  WateringCan,
  Axe,
  SeedTool,
  UPGRADE_TIER,
  FarmWorld,
  FarmProp,
  Chest,
  Item,
  Player,
  Camera,
  Particles,
  Farmer,
  Character,
  FACING,
  beginHud,
};

// ---------------------------------------------------------------------------
// Auto-boot
// ---------------------------------------------------------------------------

// Auto-boot in a browser. Tests import `startGame` and pass their own canvas, so the guard below
// must stay a no-op outside a real page. Milestone 6 Stage B changed the one word: the boot is now
// async — the sprite sheets are preloaded BEFORE `startGame`, so the first painted frame already
// carries the painted art. A sheet that fails to load resolves `null` for itself alone (its cells
// fall back to the procedural stubs), so a missing PNG can never fail the boot.
if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
  const boot = async () => {
    try {
      const atlases = await loadSpriteAtlases();
      // Milestone 7: the persistent settings store (volume, mute, motion, text size, zoom). A
      // hostile or unavailable localStorage degrades to in-memory defaults, never a failed boot.
      const settings = createSettings({ storage: createBrowserSettingsStorage() });
      startGame({ atlases, settings });
    } catch (error) {
      console.error('[Harvest Hollow] boot failed:', error);
      const note = document.getElementById('booting');
      if (note) note.textContent = `Boot failed: ${error?.message ?? error}`;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
