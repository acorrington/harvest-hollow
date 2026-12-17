/**
 * NpcShopOverlay.js — one counter card for all four townsfolk shops (Gideon's Forge, Clara's
 * Apothecary, Vance's Watchtower, Marge's Diner). The shell's Milestone 3 counterpart to the
 * blacksmith's ShopOverlay.js: same factory shape, same key fold, same pause-under-`'prompt'`
 * discipline — but the rows come from the headless {@link import('../../../js/shops/ShopLogic.js')}
 * over {@link import('../../../js/npcs/townsfolkData.js').TOWNSFOLK}[id].shop, so every price and
 * recipe is pinned by the headless suites and this file only presents them.
 *
 * The three row families, in board order:
 *
 *   - **buy**    one row per {@link buyRows} entry: gold out, one stack in via the farmer's own
 *     `addItemToInventory` ({@link buyItem} gates wallet + backpack space).
 *   - **sell**   one row per {@link sellRows} entry: one stack out, gold in ({@link sellItem}).
 *     Vance's sell table is empty, so his card carries no sell rows.
 *   - **craft**  one row per `shop.special.recipes` entry ({@link craftSpecial}): Gideon's smelting
 *     (fuel either coal or wood — Q-145), Clara's brews and presses, Marge's cooking. Vance's
 *     "teach" entries consume and grant nothing; the shell persists the lesson in
 *     `session.state.npcs.vance.taught` (a list of recipe ids) and the row reads "Learned" once
 *     paid for.
 *
 * The `makeItem` factory is injected as the catalog's `createDebrisItem`, the same shape the
 * headless logic takes — this module never builds items itself beyond that factory call.
 *
 * While open the overlay holds the engine paused under the `'prompt'` reason and swallows every
 * key, exactly like the forge. Its raw listener is registered at creation (folding BEFORE the
 * hotkey listener) and returns false while hidden.
 *
 * DOM-safe like the rest of the shell's overlays: with no `document` — or a partial stub without
 * a `body` — it answers `null`.
 *
 * @module render/NpcShopOverlay
 */

import { TOWNSFOLK } from '../../../js/npcs/townsfolkData.js';
import { buyItem, sellItem, craftSpecial, buyRows, sellRows, canCraft } from '../../../js/shops/ShopLogic.js';
import { createDebrisItem } from '../ruleset/itemCatalog.js';
import { itemName, LANTERN_OIL } from './ShopOverlay.js';
import { Object as StObject } from '../../../js/objects/Object.js';
import { countStacks } from '../../../js/items/InventoryOps.js';

/**
 * The overlay's item factory for {@link buyItem}/{@link craftSpecial}. `(O)441` Lantern Oil has no
 * `DROP_CATALOG` entry (Q-143 — it is not debris), so the catalog fallback would hand back a
 * nameless `Curio` at price 0; build the pinned flask directly instead, exactly as the forge's own
 * supply row does (ShopOverlay.js `purchaseOil`).
 * @param {string} itemId the qualified id to build
 * @param {number} stack the stack size
 * @returns {StObject} the built item
 */
function makeShopItem(itemId, stack = 1) {
  if (itemId === LANTERN_OIL.qualifiedItemId) {
    return new StObject({ name: LANTERN_OIL.name, qualifiedItemId: itemId, stack });
  }
  return createDebrisItem(itemId, stack);
}

/**
 * Builds the NPC shop overlay. Call {@link open} (the shell, on talking to a shopkeeper) to show
 * it; {@link isOpen} and {@link destroy} round out the surface.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'prompt'`, and
 *   the raw key listener the rows read
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the session — the
 *   farmer it carries is the customer; `state.npcs.vance.taught` holds the learned lessons
 * @param {(text: string) => void} [options.toast] the shell's toast, for action feedback
 * @returns {{ root: HTMLElement, open: (npcId: string) => boolean, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createNpcShopOverlay({ engine, session, toast }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub
  // document without one, and the overlay must not throw there (the shop overlay's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {string|null} the NPC whose counter is showing */
  let npcId = null;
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
  // touch player's way out of the card. The strip's "Browse Shop" button opens this
  // counter, and the keyboard paths below still work, but a touch player who tapped
  // through the dialogue must not be trapped behind a keyboard-only exit.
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

  function say(text) {
    if (typeof toast === 'function') toast(text);
  }

  /** Vance's learned lessons — the persisted knowledge flag list (recipe ids). */
  function taughtList() {
    const bag = session.state.npcs ?? {};
    const vance = bag.vance;
    return vance != null && Array.isArray(vance.taught) ? vance.taught : [];
  }

  function markTaught(recipeId) {
    const bag = session.state.npcs ?? {};
    const vance = bag.vance != null && typeof bag.vance === 'object' ? bag.vance : { met: false, rotation: 0 };
    if (!Array.isArray(vance.taught)) vance.taught = [];
    if (!vance.taught.includes(recipeId)) vance.taught.push(recipeId);
    bag.vance = vance;
    session.state.npcs = bag;
  }

  /** Run a row's action, then re-read the counter so the card shows the new state. */
  function take(row) {
    if (!row || row.header != null || !row.enabled) return;
    const result = row.run();
    if (result && result.ok === false) {
      say(result.reason ?? 'The counter refused.');
    } else if (result && result.ok) {
      say(row.doneText ?? 'Done.');
    }
    buildRows();
    render();
  }

  /** The index of the first selectable (non-header) row at or after `from`, or -1. */
  function nextSelectable(from) {
    for (let i = from; i < rows.length; i++) {
      if (rows[i].header == null) return i;
    }
    return -1;
  }

  function buildRows() {
    const npc = TOWNSFOLK[npcId];
    const f = farmer();
    rows = [];
    if (npc == null || f == null) {
      if (highlight >= rows.length) highlight = 0;
      return;
    }
    const shop = npc.shop;

    // --- buy ---------------------------------------------------------------------
    const buys = buyRows(shop);
    if (buys.length > 0) {
      rows.push({ header: `Buy from ${npc.name}` });
      for (const row of buys) {
        const affordable = f.money >= row.price;
        rows.push({
          label: `Buy ${itemName(row.itemId)}`,
          detail: `${row.price}g${affordable ? '' : ' (short)'}`,
          enabled: affordable,
          doneText: `One ${itemName(row.itemId)} for the pack.`,
          run: () => buyItem(f, shop, row.itemId, makeShopItem),
        });
      }
    }

    // --- sell --------------------------------------------------------------------
    const sells = sellRows(shop);
    if (sells.length > 0) {
      rows.push({ header: `Sell to ${npc.name}` });
      for (const row of sells) {
        const have = countStacks(f.items, row.itemId);
        rows.push({
          label: `Sell ${itemName(row.itemId)}`,
          detail: have > 0 ? `${have} held · ${row.price}g` : `${row.price}g (none held)`,
          enabled: have > 0,
          doneText: `Sold for ${row.price}g.`,
          run: () => sellItem(f, shop, row.itemId, 1),
        });
      }
    }

    // --- craft / teach -------------------------------------------------------------
    const special = shop.special;
    if (special != null && Array.isArray(special.recipes) && special.recipes.length > 0) {
      rows.push({ header: npcId === 'vance' ? `Lessons from ${npc.name}` : `${special.label} at ${npc.name}'s counter` });
      for (const recipe of special.recipes) {
        if (recipe.teaches != null) {
          // A lesson: consumes and grants nothing — the shell persists the knowledge flag.
          const learned = taughtList().includes(recipe.id);
          rows.push({
            label: recipe.label,
            detail: learned ? 'Learned' : 'Free',
            enabled: !learned,
            doneText: `${npc.name} shows you the trick.`,
            run: () => {
              const result = craftSpecial(f, shop, recipe.id, makeShopItem);
              if (result.ok === true && result.teaches != null) markTaught(recipe.id);
              return result;
            },
          });
        } else {
          const ok = canCraft(f, shop, recipe.id);
          rows.push({
            label: recipe.label,
            detail: ok ? special.label : 'Materials short',
            enabled: ok,
            doneText: `${special.label} done.`,
            run: () => craftSpecial(f, shop, recipe.id, makeShopItem),
          });
        }
      }
    }

    if (highlight >= rows.length) highlight = Math.max(0, rows.length - 1);
    // Land the highlight on a selectable row so a fresh open never sits on a header.
    const first = nextSelectable(highlight);
    if (first >= 0) highlight = first;
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the counter is open this listener takes every key (returns true); hidden, it returns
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
        // Digits address the *numbered* rows (the render labels count selectable rows only), so
        // walk the selectable indices and take the digit-th one.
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
    return true; // swallow everything else while the counter is up
  });

  // --- Render -------------------------------------------------------------------------
  function render() {
    const npc = TOWNSFOLK[npcId];
    const f = farmer();
    title.textContent = npc != null ? `${npc.name.toUpperCase()} — ${npc.home.toUpperCase()}` : '';
    purse.textContent = f ? `${f.money}g` : '';
    body.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Nothing to trade here.';
      Object.assign(empty.style, { color: '#9c8f7d' });
      body.appendChild(empty);
    } else {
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
    }
    hint.textContent = 'Digits / arrows select · Enter takes the row · Esc closes';
  }

  /**
   * Show the counter for one townsfolk.
   * @param {string} id a key of {@link TOWNSFOLK}
   * @returns {boolean} false when the id names no townsfolk (nothing opens)
   */
  function open(id) {
    if (TOWNSFOLK[id] == null) return false;
    npcId = id;
    open_ = true;
    highlight = 0;
    buildRows();
    root.style.display = 'flex';
    engine.pause('prompt'); // the counter holds the world still, like the forge
    render();
    return true;
  }

  function close() {
    if (!open_) return;
    open_ = false;
    npcId = null;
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