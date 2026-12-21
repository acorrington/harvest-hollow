/**
 * NoticeBoardOverlay.js — the Diner's notice board: the shell's presentation of the four town
 * errands. The completion logic is headless ({@link import('../../../js/errands/ErrandManager.js')}
 * over {@link import('../../../js/errands/errandDefs.js').ERRANDS}); this file only renders the
 * board, folds its keys, and calls the one shell-side hook a completion needs — seeding the
 * Roadside Lamps streetlamps into the light registry via the injected `onPerk` callback.
 *
 * The board's rows:
 *
 *   - one row per errand in {@link ERRAND_IDS} board order: the name, the requirement and reward
 *     spelled out, enabled exactly when {@link canComplete} says the inputs are there and the job
 *     is undone. Completion runs {@link completeErrand} - inputs consumed, gold and item rewards
 *     granted, the bag marked done, all-or-nothing - and then hands `(perkId, errandId)` to
 *     `onPerk` AFTER the board's generic done line so the shell can seed the lamps and leave its
 *     errand-specific outcome toast up (M12/Q-189: every completion calls `onPerk`, even when
 *     `perkId` is null, as for First Light; the bag itself already records the completion, so a
 *     repeat load re-reads `hasPerk` and re-seeds idempotently).
 *   - a pin row per errand: pins the objective the HUD's pinned line shows ({@link pinObjective};
 *     one at a time, re-pinning replaces). Completed errands stay pin-able — the player may pin a
 *     finished job as a trophy line, though the HUD reads the pinned name only.
 *
 * Completed rows read "Done" and disable; a pinned row shows "Pinned".
 *
 * While open the overlay holds the engine paused under the `'prompt'` reason and swallows every
 * key, exactly like the shop overlays. Its raw listener is registered at creation (folding
 * BEFORE the hotkey listener) and returns false while hidden.
 *
 * DOM-safe like the rest of the shell's overlays: with no `document` — or a partial stub without
 * a `body` — it answers `null`.
 *
 * @module render/NoticeBoardOverlay
 */

import { ERRANDS, ERRAND_IDS } from '../../../js/errands/errandDefs.js';
import { canComplete, completeErrand, isComplete, pinObjective, pinnedObjective } from '../../../js/errands/ErrandManager.js';
import { createDebrisItem } from '../ruleset/itemCatalog.js';
import { itemName } from './ShopOverlay.js';

/**
 * Requirement and reward text for one errand, straight from the frozen table.
 * @param {object} errand an {@link ERRANDS} entry
 * @returns {{ requirement: string, reward: string }}
 */
export function errandTexts(errand) {
  const requirement = Object.entries(errand.inputs)
    .map(([itemId, amount]) => `${amount}x ${itemName(itemId)}`)
    .join(' + ');
  const parts = [];
  if ((errand.rewards.gold ?? 0) > 0) parts.push(`${errand.rewards.gold}g`);
  for (const [itemId, stack] of Object.entries(errand.rewards.items)) parts.push(`${stack}x ${itemName(itemId)}`);
  // M12 (Q-189): every errand now leaves a visible lamp in the world, so the board row names it
  // alongside the mechanical reward (First Light's `perk` stays null — its lantern hangs by id).
  if (errand.id === 'firstLight') parts.push('gate lantern');
  else if (errand.perk === 'roadsideLamps') parts.push('3 streetlamps');
  else if (errand.perk === 'lateNightKitchen') parts.push('Diner open till 7 PM + doorway lantern');
  else if (errand.perk === 'reinforcedWatch') parts.push('softer pass-out + watch-lantern');
  return { requirement: requirement || 'nothing', reward: parts.join(' + ') || 'nothing' };
}

/**
 * Builds the notice-board overlay. Call {@link open} (the shell, on the Diner board's `KeyX`) to
 * show it; {@link isOpen} and {@link destroy} round out the surface.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'prompt'`, and
 *   the raw key listener the rows read
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the session — the
 *   farmer it carries is the jobber; `state.errands` is the persisted bag
 * @param {(text: string) => void} [options.toast] the shell's toast, for action feedback
 * @param {(perkId: string, errandId: string) => void} [options.onPerk] the shell's perk hook —
 *   called after a completion that unlocks a perk (`'roadsideLamps'` seeds the streetlamps)
 * @returns {{ root: HTMLElement, open: () => void, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createNoticeBoardOverlay({ engine, session, toast, onPerk }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub
  // document without one, and the overlay must not throw there (the shop overlay's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {boolean} */
  let open_ = false;
  /** @type {Array<{ label: string, detail: string, enabled: boolean, doneText: string, run: () => object }|{ header: string }>} */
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
    width: 'min(520px, calc(100vw - 32px))',
    minWidth: '0',
    maxWidth: '520px',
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
  title.textContent = 'THE NOTICE BOARD';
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

  const purse = document.createElement('div');
  Object.assign(purse.style, {
    color: '#e8c56a',
    marginBottom: '10px',
    fontSize: '12px',
  });
  card.appendChild(purse);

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
  const farmer = () => session.state.farmer;
  const bag = () => session.state.errands;

  function say(text) {
    if (typeof toast === 'function') toast(text);
  }

  /** Run a row's action, then re-read the board so the card shows the new state. */
  function take(row) {
    if (!row || row.header != null || !row.enabled) return;
    const result = row.run();
    if (result && result.ok === false) {
      say(result.reason ?? 'The board refused.');
    } else if (result && result.ok) {
      say(row.doneText ?? 'Done.');
      // M12 (Q-189): notify the shell AFTER the generic "done" line so the errand-specific
      // outcome toast (the lamp that just lit / the world that changed) is the one that stays up.
      if (row.errandId != null && typeof onPerk === 'function') onPerk(result.perk ?? null, row.errandId);
    }
    buildRows();
    render();
  }

  /** The index of the first selectable (non-header) row at or after `from`, or -1. */
  function nextSelectable(from) {
    for (let i = from; i < rows.length; i++) {
      // Selectable rows are the non-header ones (`take` rejects headers); the shop overlay's
      // twin of this helper reads `header == null`. The inverted `!=` here landed the initial
      // highlight (and ArrowDown) on the "Errands" header, where Enter is a no-op — the browser
      // verification caught it: the board opened with Enter dead until a digit was pressed.
      if (rows[i].header == null) return i;
    }
    return -1;
  }

  function buildRows() {
    const f = farmer();
    const errands = bag();
    rows = [];
    if (f == null || errands == null) {
      highlight = 0;
      return;
    }

    rows.push({ header: 'Errands' });
    for (const id of ERRAND_IDS) {
      const errand = ERRANDS[id];
      const done = isComplete(errands, id);
      const { requirement, reward } = errandTexts(errand);
      const pinned = pinnedObjective(errands) === id;
      if (done) {
        rows.push({
          label: errand.name,
          detail: pinned ? 'Done · Pinned' : 'Done',
          enabled: false,
          doneText: '',
          run: () => ({}),
        });
        continue;
      }
      const ok = canComplete(errands, id, f);
      rows.push({
        label: errand.name,
        detail: `${requirement} → ${reward}${ok ? '' : ' (short)'}${pinned ? ' · Pinned' : ''}`,
        enabled: ok,
        errandId: id,
        doneText: `${errand.name} done.`,
        run: () => completeErrand(errands, id, f, createDebrisItem),
      });
    }

    rows.push({ header: 'Pin an objective' });
    for (const id of ERRAND_IDS) {
      const errand = ERRANDS[id];
      const pinned = pinnedObjective(errands) === id;
      rows.push({
        label: pinned ? `Unpin ${errand.name}` : `Pin ${errand.name}`,
        detail: pinned ? 'pinned' : 'HUD line',
        enabled: true,
        doneText: pinned ? 'Objective unpinned.' : `${errand.name} pinned to the HUD.`,
        run: () => ({ ok: pinObjective(errands, pinned ? null : id) }),
      });
    }

    if (highlight >= rows.length) highlight = Math.max(0, rows.length - 1);
    const first = nextSelectable(highlight);
    if (first >= 0) highlight = first;
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the board is open this listener takes every key (returns true); hidden, it returns
  // false and the fold falls through (InputManager.js L664-672's first-true break).
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    const code = event.code;
    if (code === 'Escape' || code === 'KeyX') {
      close();
      return true;
    }
    if (code === 'ArrowUp' || code === 'ArrowLeft') {
      if (rows.length > 0) {
        let i = highlight - 1;
        while (i >= 0 && rows[i].header != null) i--;
        if (i >= 0) highlight = i;
      }
      render();
      return true;
    }
    if (code === 'ArrowDown' || code === 'ArrowRight') {
      const i = nextSelectable(highlight + 1);
      if (i >= 0) highlight = i;
      render();
      return true;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      take(rows[highlight]);
      return true;
    }
    if (/^(Digit|Numpad)[0-9]$/.test(code)) {
      const digit = Number(code.slice(-1));
      if (Number.isInteger(digit) && digit >= 1) {
        // Digits address the *numbered* rows (the render labels count selectable rows only).
        let seen = 0;
        for (let i = 0; i < rows.length; i++) {
          if (rows[i].header != null) continue;
          seen++;
          if (seen === digit) {
            highlight = i;
            take(rows[i]);
            break;
          }
        }
      }
      return true;
    }
    return true; // swallow everything else while the board is up
  });

  // --- Render -------------------------------------------------------------------------
  function render() {
    const f = farmer();
    purse.textContent = f ? `${f.money}g` : '';
    body.textContent = '';
    let selectable = 0;
    rows.forEach((row, index) => {
      if (row.header != null) {
        const head = document.createElement('div');
        head.textContent = row.header;
        Object.assign(head.style, {
          color: '#e8c56a',
          padding: '6px 8px 2px',
          fontSize: '11px',
          letterSpacing: '1px',
        });
        body.appendChild(head);
        return;
      }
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
      label.textContent = `${selectable + 1}. ${row.label}`;
      const detail = document.createElement('span');
      detail.textContent = row.detail;
      line.appendChild(label);
      line.appendChild(detail);
      selectable++;
      if (row.enabled) {
        line.addEventListener('click', () => {
          highlight = index;
          take(row);
        });
      }
      body.appendChild(line);
    });
    hint.textContent = 'Digits / arrows select · Enter takes the row · Esc closes';
  }

  function open() {
    open_ = true;
    highlight = 0;
    buildRows();
    root.style.display = 'flex';
    engine.pause('prompt'); // the board holds the world still, like the shop menus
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