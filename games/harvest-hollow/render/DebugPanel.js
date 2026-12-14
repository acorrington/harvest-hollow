/**
 * debugPanel.js — the interactive Debug Inspector for non-walkable phases (demo-shell skill, rendering
 * standard 2): `MineShaft` has no live walkable map in the demo yet, so the panel exposes it instead of
 * faking one. It supports exactly what the skill requires:
 *
 *   - instantiating levels through `session.dispatch({ type: 'GENERATE_MINE_LEVEL', level, map })` with
 *     a stub map built to the `stubMap` contract and attached via `setMap` (the factory does the attach),
 *   - clicking tiles on a live mini-grid canvas to dispatch commands (`CHECK_STONES` — the generated-
 *     level stone route, GameLocation.cs L14885),
 *   - viewing live simulation state (`objects.size`, `stonesLeftOnThisLevel`, `ladderHasSpawned`, the
 *     session day) and recent events, subscribed through `session.onEvent` — the panel keeps the last
 *     six entries whether or not it is visible, and never drains the session's queue (a renderer or
 *     test polling the queue keeps every event for itself).
 *
 * Host-side module (the audit treats `src/games/` as host-side). Every action goes through
 * `GameSession.dispatch` —
 * the panel never touches ported internals directly (skill Rule 4). There is no render loop: the panel
 * repaints when it is shown, when an event arrives while it is visible, and when the hovered tile
 * changes — idle frames cost nothing. The panel is DOM-safe: with no
 * `document` — or a partial stub without a `body`, as the headless engine test installs — it returns
 * `null`, so importing and booting it headlessly is harmless.
 */

import { drawMineGrid } from './renderer.js';
import { createStubMap, paintStoneGround } from '../ruleset/stubMap.js';
import { demoThemeRegistry } from '../ruleset/themeRegistry.js';
import { MineShaft } from '../../../js/locations/MineShaft.js';

/** The stone id a pickaxe break carries on generated levels (`OnStoneDestroyed`, GameLocation.cs L14862). */
const STONE_ID = '343'; // L14862-14880 names "343"/"450"; 343 is the common stone.

/**
 * Builds the inspector panel. Call {@link toggle} (the F2 hotkey) to show/hide it.
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` (used only for `engine.view`-free DOM work)
 * @param {import('../../../engine/GameSession.js').GameSession} options.session
 * @param {object} [options.theme] theme registry (default: the demo's)
 * @param {number} [options.defaultLevel] level the first Generate press builds
 * @param {number} [options.gridSize] mini-grid edge in tiles
 * @param {number} [options.stonesLeft] the level's stone count on generation (the session assigns it)
 * @returns {{ root: HTMLElement, toggle: () => boolean, show: () => void, hide: () => void,
 *            isVisible: () => boolean, destroy: () => void }|null}
 */
export function createDebugPanel({
  engine: _engine,
  session,
  theme = demoThemeRegistry,
  defaultLevel = 3,
  gridSize = 20,
  stonesLeft = 20,
}) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub document
  // without one, and the panel must not throw there.
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  const cell = 11; // 20 tiles x 11 px = 220 px canvas
  const canvasSize = gridSize * cell;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    right: '12px',
    bottom: '40px', // clear of the #status footer
    width: '244px',
    padding: '10px',
    background: 'rgba(14,18,13,0.94)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '6px',
    color: '#e8dcc4',
    font: '11px ui-monospace, "Cascadia Mono", Consolas, monospace',
    zIndex: '60',
    display: 'none',
    userSelect: 'none',
  });

  const title = document.createElement('div');
  title.textContent = 'MINE INSPECTOR';
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '1px',
    marginBottom: '6px',
    color: '#f0e6d6',
  });
  const hint = document.createElement('span');
  hint.textContent = 'F2 close';
  Object.assign(hint.style, { float: 'right', color: '#9c8f7d', fontWeight: 'normal', letterSpacing: '0' });
  title.appendChild(hint);
  root.appendChild(title);

  // Controls: level number + Generate, Day +1.
  const controls = document.createElement('div');
  Object.assign(controls.style, { display: 'flex', gap: '4px', marginBottom: '8px' });

  const levelInput = document.createElement('input');
  levelInput.type = 'number';
  levelInput.min = '0';
  levelInput.max = '120'; // BOTTOM_OF_MINE_LEVEL = 120 (MineShaft.cs L48)
  levelInput.value = String(defaultLevel);
  Object.assign(levelInput.style, {
    width: '44px',
    background: '#1c211a',
    color: '#e8dcc4',
    border: '1px solid rgba(240,230,214,0.25)',
    font: 'inherit',
    padding: '2px 4px',
  });

  const buttonStyle = {
    background: '#2a3327',
    color: '#e8dcc4',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '4px',
    font: 'inherit',
    padding: '2px 8px',
    cursor: 'pointer',
  };
  const generateButton = document.createElement('button');
  generateButton.textContent = 'Generate';
  Object.assign(generateButton.style, buttonStyle);
  const dayButton = document.createElement('button');
  dayButton.textContent = 'Day +1';
  Object.assign(dayButton.style, buttonStyle);
  controls.append(levelInput, generateButton, dayButton);
  root.appendChild(controls);

  // The mini-grid canvas.
  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  Object.assign(canvas.style, {
    display: 'block',
    width: `${canvasSize}px`,
    height: `${canvasSize}px`,
    background: '#232220',
    border: '1px solid rgba(240,230,214,0.2)',
    borderRadius: '4px',
    cursor: 'crosshair',
    marginBottom: '8px',
  });
  root.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  // State readout + event log.
  const stateLine = document.createElement('div');
  Object.assign(stateLine.style, { whiteSpace: 'pre', lineHeight: '1.5', marginBottom: '6px' });
  root.appendChild(stateLine);

  const log = document.createElement('div');
  Object.assign(log.style, {
    whiteSpace: 'pre',
    lineHeight: '1.4',
    color: '#9c8f7d',
    borderTop: '1px solid rgba(240,230,214,0.15)',
    paddingTop: '6px',
    maxHeight: '88px',
    overflow: 'hidden',
  });
  root.appendChild(log);

  document.body.appendChild(root);

  // --- State ------------------------------------------------------------------------
  /** @type {{ x: number, y: number }|null} */
  let hover = null;
  /** @type {string[]} */
  const eventLog = [];
  let visible = false;

  // Event subscription: keep the last six entries whether the panel is visible or not, and repaint
  // only while visible. The panel never drains the session's queue — polling consumers (a renderer,
  // a test) keep every queued event for themselves.
  const unsubscribeEvents = session.onEvent((event) => {
    eventLog.push(formatEvent(event));
    while (eventLog.length > 6) eventLog.shift();
    if (visible) render();
  });

  const shaftOf = () => session.locations.get('MineShaft') ?? null;

  /** Builds the stub map a generated level sits on: stone ground everywhere (the level surface), the
   *  shape `isTileOnClearAndSolidGround` (MineShaft.cs L2665-2672) accepts. */
  function buildLevelMap() {
    const map = createStubMap({ width: gridSize, height: gridSize });
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) paintStoneGround(map, x, y);
    }
    return map;
  }

  function generate() {
    const level = Number(levelInput.value);
    session.dispatch({
      type: 'GENERATE_MINE_LEVEL',
      level: Number.isFinite(level) ? level : defaultLevel,
      map: buildLevelMap(),
      stonesLeft,
    });
  }

  function tileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * gridSize);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * gridSize);
    if (x < 0 || y < 0 || x >= gridSize || y >= gridSize) return null;
    return { x, y };
  }

  canvas.addEventListener('mousemove', (event) => {
    const tile = tileFromEvent(event);
    const changed = tile?.x !== hover?.x || tile?.y !== hover?.y;
    hover = tile;
    if (changed && visible) render();
  });
  canvas.addEventListener('mouseleave', () => {
    if (hover === null) return;
    hover = null;
    if (visible) render();
  });
  canvas.addEventListener('click', (event) => {
    const tile = tileFromEvent(event);
    if (!tile) return;
    // The generated-level stone route (GameLocation.cs L14885 -> MineShaft.checkStoneForItems L3652).
    session.dispatch({ type: 'CHECK_STONES', stoneId: STONE_ID, tileX: tile.x, tileY: tile.y });
  });

  generateButton.addEventListener('click', generate);
  dayButton.addEventListener('click', () => session.dispatch({ type: 'ADVANCE_DAY' }));

  // --- Render -------------------------------------------------------------------------
  // Repaints on demand only: when the panel is shown, when an event arrives while visible (the
  // subscription above), and when the hovered tile changes. No frame loop — an idle panel costs
  // nothing.
  function render() {
    const shaft = shaftOf();

    ctx.clearRect(0, 0, canvasSize, canvasSize);
    if (shaft) {
      drawMineGrid(ctx, shaft, theme, { cell, hover });
      const beneath = shaft.tileBeneathLadder;
      stateLine.textContent =
        `level ${shaft.mineLevel}  "${shaft.name}"\n` +
        `area ${shaft.getMineArea()}  objects ${shaft.objects.size}\n` +
        `stonesLeft ${shaft.stonesLeftOnThisLevel}  ladder ${shaft.ladderHasSpawned ? 'yes' : 'no'}\n` +
        `ladderTile ${beneath.x},${beneath.y}  day ${session.state.day}\n` +
        `mushroomsToday ${MineShaft.mushroomLevelsGeneratedToday.size}`;
    } else {
      stateLine.textContent = 'no level generated — press Generate';
    }

    // The log shows what the subscription collected — the last six entries, kept while hidden too.
    log.textContent = eventLog.length ? eventLog.join('\n') : 'events…';
  }

  function formatEvent(event) {
    switch (event.type) {
      case 'MINE_LEVEL_GENERATED':
        return `gen  level ${event.level}`;
      case 'STONE_CHECKED':
        return `stone ${event.tileX},${event.tileY}  left ${event.stonesLeft}  ladder ${event.ladderHasSpawned ? 'yes' : 'no'}`;
      case 'STONE_CHECK_SKIPPED':
        return `stone ${event.tileX},${event.tileY}  (no level)`;
      case 'STONE_BROKEN':
        return `break ${event.tileX},${event.tileY}  dropped ${event.dropped}`;
      case 'DAY_ADVANCED':
        return `day  ${event.day}`;
      case 'LOCATION_SWITCHED':
        return `switch ${event.key}`;
      default:
        return event.type;
    }
  }

  // --- Public interface ----------------------------------------------------------------
  return {
    root,
    toggle() {
      if (visible) this.hide();
      else this.show();
      return visible;
    },
    show() {
      if (visible) return;
      visible = true;
      root.style.display = 'block';
      // First show with no level: build one, so the panel is never an empty box. Its event repaints
      // through the subscription; render() here covers the level-already-exists case.
      if (!shaftOf()) generate();
      render();
    },
    hide() {
      if (!visible) return;
      visible = false;
      root.style.display = 'none';
    },
    isVisible() {
      return visible;
    },
    destroy() {
      unsubscribeEvents();
      this.hide();
      root.remove();
    },
  };
}