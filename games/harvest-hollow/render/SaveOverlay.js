/**
 * SaveOverlay.js — the Save/Load slot menu (Phase 15). The shell's answer to the source's
 * save screen: one card over the live farm listing every slot the session's `saveManager`
 * holds, with Save / Load / Delete rows. Like the shop counter it holds the engine paused
 * under `'prompt'`, and its raw key listener folds *before* the hotkey listener, so while it
 * is open it takes every key and the hotkeys never see them.
 *
 * What each row stands in for:
 *
 *   - **Save now** — `SAVE_GAME` on the `'manual'` slot: the ruleset's serializer builds the
 *     payload, the manager stores the versioned envelope. The sleep auto-save writes the
 *     `'auto'` slot through the same command, so both show up here side by side.
 *   - **Load <slot>** — `LOAD_GAME`: the manager reads and migrates (read-only), then
 *     `GameSession.importSnapshot` runs the serializer's validate gate before any mutation
 *     and emits `SNAPSHOT_IMPORTED` on success — the shell's listener snaps the camera,
 *     closes the overlays and resumes the pause there, so this row only has to dispatch.
 *     A rejected load (NOT_FOUND / CORRUPT_SAVE / VALIDATION_FAILED / …) toasts the error
 *     message and leaves live state untouched — nothing half-imports.
 *   - **Delete <slot>** — `DELETE_SAVE`: idempotent removal; a corrupt slot is deletable
 *     even though it is not loadable.
 *
 * Every rejection is checked by `err?.code` / `err?.name` (SaveError-shaped), never
 * `instanceof` — the porting audit's cross-module rule applies here like everywhere else.
 */

/** The slot the "Save now" row writes; the sleep auto-save owns `'auto'`. */
export const MANUAL_SAVE_SLOT = 'manual';

/**
 * Builds the save overlay. Call {@link open} (the shell, on `F5`) to show it; {@link isOpen}
 * and {@link destroy} round out the surface. DOM-safe: answers `null` without a `document.body`
 * (the headless engine test installs a stub document without one), and every call site
 * optional-chains.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'prompt'`, and the
 *   raw key listener the rows read
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the command bus —
 *   its `saveManager` and serializer seam are what the rows drive
 * @param {(text: string) => void} [options.toast] the shell's toast, for action feedback
 * @returns {{ root: HTMLElement, open: () => void, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createSaveOverlay({ engine, session, toast }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {boolean} */
  let open_ = false;
  /** @type {Array<{ label: string, detail: string, enabled: boolean, doneText?: string, run: () => unknown }>} */
  let rows = [];
  /** @type {number} */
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
    // Milestone 6 (blocker 3): narrow-portrait width — `min(max, 100vw - 32px)` keeps
    // the card inside a 320px phone; the old hard minWidth overflowed it.
    width: 'min(460px, calc(100vw - 32px))',
    minWidth: '0',
    maxWidth: '460px',
    padding: '16px 18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  // Milestone 6 (blocker 3): the title row carries the >= 44 px X close button — the
  // touch player's way out of the card (the keyboard paths below still work). The row
  // takes over the title's old bottom margin.
  const titleRow = document.createElement('div');
  Object.assign(titleRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '4px',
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

  const subtitle = document.createElement('div');
  Object.assign(subtitle.style, {
    color: '#9c8f7d',
    marginBottom: '10px',
    fontSize: '12px',
  });
  card.appendChild(subtitle);

  const body = document.createElement('div');
  Object.assign(body.style, {
    marginBottom: '10px',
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

  // --- Actions ---------------------------------------------------------------------

  function say(text) {
    if (typeof toast === 'function') toast(text);
  }

  /** One-line detail for a slot's stored summary (`{ date, money, location }`). */
  function slotDetail(entry) {
    if (entry.corrupt) return 'unreadable save';
    const s = entry.summary;
    const when = entry.savedAt ? entry.savedAt.slice(0, 16).replace('T', ' ') : '';
    const what = s ? `${s.date} · ${s.money}g · ${s.location}` : 'no summary';
    return when ? `${what}  (${when})` : what;
  }

  /** Run a row's action, then re-read the slots so the card shows the new state. */
  function take(row) {
    if (!row || !row.enabled) return;
    try {
      const result = row.run();
      // A successful Load closes this overlay from the shell's SNAPSHOT_IMPORTED listener (game.js)
      // and toasts its own confirmation — skip the row's doneText and the re-render so the
      // overlay's own message is the last word (no double toast, no render after close).
      if (!open_) return;
      if (result && result.ok === false) {
        say(result.reason ?? 'The save refused.');
      } else if (row.doneText) {
        say(row.doneText);
      }
    } catch (err) {
      // SaveError-shaped: the code says what went wrong, the message says where.
      say(err?.message ?? 'The save failed.');
    }
    buildRows();
    render();
  }

  function buildRows() {
    const next = [];
    const manager = session.saveManager;
    if (manager == null || typeof manager.listSlots !== 'function') {
      rows = [{ label: 'No save manager wired', detail: '', enabled: false, run: () => ({}) }];
      return;
    }
    next.push({
      label: 'Save now',
      detail: `slot '${MANUAL_SAVE_SLOT}'`,
      enabled: true,
      doneText: `Saved to slot '${MANUAL_SAVE_SLOT}'.`,
      run: () => session.dispatch({ type: 'SAVE_GAME', slot: MANUAL_SAVE_SLOT }),
    });
    const slots = manager.listSlots();
    for (const entry of slots) {
      next.push({
        label: `Load ${entry.slot}`,
        detail: slotDetail(entry),
        enabled: !entry.corrupt,
        doneText: `Loaded slot '${entry.slot}'.`,
        run: () => session.dispatch({ type: 'LOAD_GAME', slot: entry.slot }),
      });
      next.push({
        label: `Delete ${entry.slot}`,
        detail: entry.corrupt ? 'clears the corrupt slot' : '',
        enabled: true,
        doneText: `Deleted slot '${entry.slot}'.`,
        run: () => session.dispatch({ type: 'DELETE_SAVE', slot: entry.slot }),
      });
    }
    rows = next;
    if (highlight >= rows.length) highlight = Math.max(0, rows.length - 1);
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the overlay is open this listener takes every key (returns true), and the hotkeys
  // never see them. Hidden, it returns false and the fold falls through.
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    // Suppress the browser default for the keys this listener consumes: InputManager skips its
    // own `_maybePreventDefault` once a raw listener returns true (InputManager.js `_handleKey`),
    // so without this an F5 while the menu is up would reload the page in a real browser. Modified
    // presses keep their browser behavior (Ctrl+F5 reload, F12 dev tools) — same unmodified-key
    // guard as game.js's F5/F6 hotkeys.
    if (!event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) event.preventDefault?.();
    const code = event.code;
    if (code === 'Escape' || code === 'F5') {
      close();
      return true;
    }
    if (code === 'ArrowUp' || code === 'ArrowLeft') {
      if (rows.length > 0) highlight = (highlight - 1 + rows.length) % rows.length;
      render();
      return true;
    }
    if (code === 'ArrowDown' || code === 'ArrowRight') {
      if (rows.length > 0) highlight = (highlight + 1) % rows.length;
      render();
      return true;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      take(rows[highlight]);
      return true;
    }
    if (/^(Digit|Numpad)[0-9]$/.test(code)) {
      const digit = Number(code.slice(-1));
      if (Number.isInteger(digit) && digit >= 1 && digit <= rows.length) {
        highlight = digit - 1;
        take(rows[highlight]);
      }
      return true;
    }
    return true; // swallow everything else while the menu is up
  });

  // --- Render -------------------------------------------------------------------------
  function render() {
    title.textContent = 'SAVE & LOAD';
    const manager = session.saveManager;
    subtitle.textContent = manager != null ? `namespace '${manager.namespace}' · v${manager.version}` : '';
    body.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'No saves yet — save now to create one.';
      Object.assign(empty.style, { color: '#9c8f7d' });
      body.appendChild(empty);
    } else {
      rows.forEach((row, index) => {
        const line = document.createElement('div');
        Object.assign(line.style, {
          display: 'flex',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '4px 8px',
          borderRadius: '4px',
          cursor: row.enabled ? 'pointer' : 'default',
          background: index === highlight ? 'rgba(240,230,214,0.16)' : 'transparent',
          color: !row.enabled ? '#6f6659' : index === highlight ? '#f0e6d6' : '#b7ab9a',
        });
        const label = document.createElement('span');
        label.textContent = `${index + 1}. ${row.label}`;
        const detail = document.createElement('span');
        detail.textContent = row.detail;
        line.appendChild(label);
        line.appendChild(detail);
        if (row.enabled) {
          line.addEventListener('click', () => {
            highlight = index;
            take(row);
          });
        }
        body.appendChild(line);
      });
    }
    hint.textContent = 'Digits / arrows select · Enter takes the row · Esc or F5 closes';
  }

  function open() {
    open_ = true;
    highlight = 0;
    buildRows();
    root.style.display = 'flex';
    engine.pause('prompt'); // the menu holds the world still, like the shop counter
    render();
  }

  function close() {
    if (!open_) return;
    open_ = false;
    root.style.display = 'none';
    engine.resume('prompt');
  }

  // --- Public interface ----------------------------------------------------------------
  return {
    root,
    open,
    close,
    isOpen() {
      return open_;
    },
    destroy() {
      close();
      removeKeyListener(); // InputManager.addKeyListener returns the unsubscribe
      root.remove();
    },
  };
}