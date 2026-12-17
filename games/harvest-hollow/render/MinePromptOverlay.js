/**
 * MinePromptOverlay.js — the modal prompt the mine side of the loop opens over the scene: the
 * `MineElevatorMenu` stand-in (the three permanent checkpoints — floors 5, 10, 15 — Milestone 4
 * Chunk 4) and the shaft-jump question. It is the shell's answer to the two menus the source drives inline from
 * `MineShaft.checkAction` (the `MineElevatorMenu` at L3084 and the "Jump / Do nothing" dialogue at
 * L3104-3109), neither of which is ported (menus live in `StardewValley.Menus`, out of scope).
 *
 * The ruleset's `CHECK_ACTION` decides *whether* a prompt is warranted and *which* one: it returns
 * `{ kind: 'elevator' }` once the `deepestMineLevel >= 5` gate (GameLocation.cs L9806-9815) passes,
 * `{ kind: 'elevatorLocked' }` below it (the shell toasts that instead of opening this), and drains
 * the ported `checkAction`'s `{ kind: 'shaft' }` record straight through. The shell opens the overlay
 * on those kinds; this module only renders the choice and dispatches the confirmation — every action
 * goes through `session.dispatch` (demo-shell skill, Rule 4), never a ported internal.
 *
 * Modes:
 *   - **elevator** — the floor list {@link getUnlockedElevatorFloors}: the permanent checkpoints
 *     5, 10 and 15 (js/locations/mineElevator.js), each unlocked once `deepestMineLevel` reaches it
 *     and empty below floor 5. Arrow keys move the highlight, a digit jumps to that row, Enter (or a
 *     click on a row) takes the highlighted floor as `ENTER_MINE_LEVEL` with `via: 'elevator'` (the
 *     flag the menu click sets before the warp, MineElevatorMenu.cs L94-95); Esc cancels. Rows are
 *     ≥ 44 px tall — the M4 spec's touch target.
 *   - **shaft** — the fall question. `Y`/Enter jumps (`FALL_DOWN_SHAFT`, the dialogue's confirmation,
 *     MineShaft.cs L3104-3109); `N`/Esc declines. Milestone 6 (Gate-1 blocker 3): the question
 *     also carries >= 44 px Jump / Stay buttons — the touch player's answer to both — and the
 *     title row carries the >= 44 px X close button both modes share (elevator: the Esc cancel;
 *     shaft: the "Do nothing" decline — neither dispatches).
 *
 * While open the overlay holds the engine paused under the `'prompt'` reason and swallows every key,
 * so a stray `T` cannot sleep the day out from under the menu and Escape cancels here rather than
 * toggling the pause card. It is registered as a raw key listener *before* the hotkey listener for the
 * same reason the title card is (InputManager folds listeners in registration order and breaks at the
 * first `true`, InputManager.js L664-672).
 *
 * Host-side module (the audit's host detection covers `src/games/`). DOM-safe like the Debug Inspector:
 * with no `document` — or a partial stub without a `body`, as the headless engine test installs — the
 * factory returns `null`, so importing and booting it headlessly is harmless.
 */

// Milestone-4 Chunk 4: the elevator's floor list is the headless checkpoint module's — three
// permanent checkpoints (5, 10, 15), unlocked by `deepestMineLevel`, never reset by the fail
// state or the day rollover (js/locations/mineElevator.js). The overlay only renders the list.
import { getUnlockedElevatorFloors } from '../../../js/locations/mineElevator.js';

/**
 * Builds the prompt overlay. Call {@link open} (the shell, on a `CHECK_ACTION` result of
 * `'elevator'`/`'shaft'`) to show it; {@link isOpen} and {@link destroy} round out the surface.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'prompt'`, and the
 *   raw key listener the modes read
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the command bus — every
 *   confirmation is a `dispatch`, and the elevator reads `state.deepestMineLevel` for the floor list
 * @returns {{ root: HTMLElement, open: (mode: string) => void, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createMinePromptOverlay({ engine, session }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub document
  // without one, and the overlay must not throw there (the Debug Inspector's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {'elevator'|'shaft'|null} */
  let mode = null;
  /** @type {number[]} the elevator's floor list, ascending (shaft mode leaves it empty) */
  let floors = [];
  /** @type {number} the highlighted row index into `floors` */
  let highlight = 0;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(8,10,8,0.55)',
    zIndex: '55',
    userSelect: 'none',
  });

  const card = document.createElement('div');
  Object.assign(card.style, {
    // Milestone 6 (Gate-1 blocker 3): narrow-portrait width — `min(max, 100vw - 32px)`
    // keeps the card inside a 320px phone; the old hard minWidth overflowed it.
    width: 'min(360px, calc(100vw - 32px))',
    minWidth: '0',
    maxWidth: '360px',
    padding: '16px 18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  // Milestone 6 (Gate-1 blocker 3): the title row carries the >= 44 px X close button —
  // the touch player's way out of the card in both modes. The row takes over the title's
  // old bottom margin.
  const titleRow = document.createElement('div');
  Object.assign(titleRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '10px',
  });
  const title = document.createElement('div');
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '1px',
    color: '#f0e6d6',
  });
  const closeX = document.createElement('button');
  Object.assign(closeX.style, {
    minWidth: '44px',
    minHeight: '44px',
    flexShrink: '0',
    background: 'rgba(240,230,214,0.08)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '6px',
    color: '#e8dcc4',
    font: 'bold 16px ui-monospace, "Cascadia Mono", Consolas, monospace',
    cursor: 'pointer',
  });
  closeX.textContent = 'X';
  closeX.setAttribute('aria-label', 'Close');
  closeX.addEventListener('click', close);
  titleRow.appendChild(title);
  titleRow.appendChild(closeX);
  card.appendChild(titleRow);

  const body = document.createElement('div');
  Object.assign(body.style, {
    marginBottom: '10px',
    // The floor-120 list is 24 rows: the card must stay inside a 720p viewport, so the list
    // scrolls instead of overflowing the screen.
    maxHeight: '50vh',
    overflowY: 'auto',
  });
  card.appendChild(body);

  const hint = document.createElement('div');
  Object.assign(hint.style, {
    color: '#9c8f7d',
    borderTop: '1px solid rgba(240,230,214,0.15)',
    paddingTop: '8px',
    fontSize: '11px',
  });
  card.appendChild(hint);

  document.body.appendChild(root);

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later: while
  // the prompt is open this listener takes every key (returns true), and the hotkeys never see them.
  // Hidden, it returns false and the fold falls through — the prompt costs nothing when closed.
  // The unsubscribe is kept for `destroy()`, so a re-created overlay never stacks a second listener.
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (mode === null) return false;
    const code = event.code;
    if (mode === 'elevator') {
      if (code === 'Escape') {
        close();
        return true;
      }
      if (code === 'ArrowUp' || code === 'ArrowLeft') {
        if (floors.length > 0) highlight = (highlight - 1 + floors.length) % floors.length;
        render();
        return true;
      }
      if (code === 'ArrowDown' || code === 'ArrowRight') {
        if (floors.length > 0) highlight = (highlight + 1) % floors.length;
        render();
        return true;
      }
      if (code === 'Enter' || code === 'NumpadEnter') {
        // Checked BEFORE the digit branch: `NumpadEnter` starts with `Numpad`, and a bare
        // `startsWith('Numpad')` digit branch would swallow it (`Number('r')` is NaN, the jump is
        // skipped) before this line ever sees it.
        takeFloor();
        return true;
      }
      if (/^(Digit|Numpad)[0-9]$/.test(code)) {
        // A digit jumps to that row (1-based); rows past the list end are ignored.
        const digit = Number(code.slice(-1));
        if (Number.isInteger(digit) && digit >= 1 && digit <= floors.length) {
          highlight = digit - 1;
          render();
        }
        return true;
      }
      return true; // swallow everything else while the menu is up
    }
    // Shaft mode
    if (code === 'KeyY' || code === 'Enter' || code === 'NumpadEnter') {
      // Close FIRST: `close()` releases the `'prompt'` pause and hides the card, and the dispatch's
      // synchronous `onEvent` listeners (the camera snap) then observe the closed prompt. A throwing
      // dispatch cannot strand the engine paused under `'prompt'` either.
      close();
      session.dispatch({ type: 'FALL_DOWN_SHAFT' }); // L3104-3109: the "Jump" answer
      return true;
    }
    if (code === 'KeyN' || code === 'Escape') {
      close(); // L3109: "Do nothing"
      return true;
    }
    return true; // swallow everything else while the question is up
  });

  // --- Actions ---------------------------------------------------------------------
  /** Takes the highlighted floor: the menu click's `ENTER_MINE_LEVEL` with `via: 'elevator'`. */
  function takeFloor() {
    const floor = floors[highlight];
    if (floor === undefined) return;
    // Close first, same order as the shaft answer above: the dispatch's synchronous listeners see the
    // closed prompt, and a throwing dispatch cannot leave the engine paused under `'prompt'`.
    close();
    session.dispatch({ type: 'ENTER_MINE_LEVEL', level: floor, via: 'elevator' }); // MineElevatorMenu.cs L94-95
  }

  /**
   * Shows the overlay in `mode`. Elevator reads the session's state for the unlocked checkpoints;
   * shaft ignores it. Holds the engine paused under `'prompt'` and renders the rows.
   *
   * @param {string} mode `'elevator'` or `'shaft'`
   */
  function open(nextMode) {
    mode = nextMode === 'shaft' ? 'shaft' : 'elevator';
    floors = mode === 'elevator' ? getUnlockedElevatorFloors(session.state) : [];
    highlight = 0;
    root.style.display = 'flex';
    engine.pause('prompt'); // the menu holds the world still, like the source's clickable menu
    render();
  }

  /** Hides the overlay and releases the `'prompt'` pause. Idempotent. */
  function close() {
    if (mode === null) return;
    mode = null;
    floors = [];
    highlight = 0;
    root.style.display = 'none';
    engine.resume('prompt');
  }

  // --- Render -------------------------------------------------------------------------
  function render() {
    if (mode === 'elevator') {
      title.textContent = 'MINE ELEVATOR';
      body.textContent = '';
      if (floors.length === 0) {
        // Unreachable through the shell — CHECK_ACTION toasts `elevatorLocked` below floor 5 instead of
        // opening — but the empty list is the honest state, so the card says so rather than lying.
        const empty = document.createElement('div');
        empty.textContent = 'No floors yet.';
        Object.assign(empty.style, { color: '#9c8f7d' });
        body.appendChild(empty);
      } else {
        floors.forEach((floor, index) => {
          const row = document.createElement('div');
          row.textContent = `Floor ${floor}`;
          Object.assign(row.style, {
            // M4 spec: tap targets >= 44 px tall. The min-height plus flex centering keeps the
            // text vertically centered regardless of padding.
            minHeight: '44px',
            display: 'flex',
            alignItems: 'center',
            padding: '3px 8px',
            borderRadius: '4px',
            cursor: 'pointer',
            background: index === highlight ? 'rgba(240,230,214,0.16)' : 'transparent',
            color: index === highlight ? '#f0e6d6' : '#b7ab9a',
          });
          row.addEventListener('click', () => {
            highlight = index;
            takeFloor();
          });
          body.appendChild(row);
        });
      }
      hint.textContent = 'Arrows / digits select · Enter or click takes the floor · Esc cancels';
      return;
    }
    // Shaft mode
    title.textContent = 'SHAFT';
    body.textContent = '';
    const question = document.createElement('div');
    question.textContent = 'Jump down the shaft?';
    Object.assign(question.style, { color: '#f0e6d6' });
    body.appendChild(question);
    // Milestone 6 (Gate-1 blocker 3): the >= 44 px answer buttons — the touch player's
    // path to both answers. Jump mirrors the KeyY/Enter arm exactly (close FIRST, then the
    // dispatch's synchronous listeners — the camera snap — observe the closed prompt);
    // Stay mirrors N/Esc ("Do nothing", no dispatch).
    const answerRow = document.createElement('div');
    Object.assign(answerRow.style, {
      display: 'flex',
      gap: '8px',
      marginTop: '10px',
    });
    const jumpBtn = document.createElement('button');
    Object.assign(jumpBtn.style, {
      flex: '1',
      minHeight: '44px',
      background: 'rgba(232,197,106,0.12)',
      border: '1px solid rgba(232,197,106,0.45)',
      borderRadius: '6px',
      color: '#e8c56a',
      font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace',
      letterSpacing: '1px',
      cursor: 'pointer',
    });
    jumpBtn.textContent = 'Jump';
    jumpBtn.addEventListener('click', () => {
      close(); // close FIRST, exactly like the key arm above
      session.dispatch({ type: 'FALL_DOWN_SHAFT' });
    });
    const stayBtn = document.createElement('button');
    Object.assign(stayBtn.style, {
      flex: '1',
      minHeight: '44px',
      background: 'rgba(240,230,214,0.08)',
      border: '1px solid rgba(240,230,214,0.25)',
      borderRadius: '6px',
      color: '#e8dcc4',
      font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace',
      letterSpacing: '1px',
      cursor: 'pointer',
    });
    stayBtn.textContent = 'Stay';
    stayBtn.addEventListener('click', close); // "Do nothing" — no dispatch
    answerRow.appendChild(jumpBtn);
    answerRow.appendChild(stayBtn);
    body.appendChild(answerRow);
    hint.textContent = 'Tap Jump / Stay · keys: Y jumps · N stays · X closes';
  }

  // --- Public interface ----------------------------------------------------------------
  return {
    root,
    open,
    close,
    isOpen() {
      return mode !== null;
    },
    destroy() {
      close();
      removeKeyListener(); // InputManager.addKeyListener returns the unsubscribe
      root.remove();
    },
  };
}