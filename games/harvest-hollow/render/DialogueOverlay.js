/**
 * DialogueOverlay.js — the townsfolk conversation card: the shell's answer to the source's
 * `talkedToNPC` / dialogue box (`StardewValley.Menus.dialogueBox` — unported). It is presentation
 * only: the line itself comes from the headless selector
 * {@link import('../../../js/npcs/selectDialoguePool.js').selectDialoguePool}, and the meeting
 * flags it flips (`met`, `rotation`) live in `session.state.npcs` — the serializer persists them.
 *
 * The conversation shape:
 *
 *   - `open(npcId, context)` selects one pool line from the priority order (lockedDoorKnock >
 *     firstMeeting > beaconReactions > preCurfewWarning > daytimeChatter — the selector owns the
 *     order, the shell only supplies `{ minute, lockedDoor, met, nearBeacon }`), types it out, and
 *     after the line is chosen the shell-side flags advance: `rotation += 1` (the next conversation
 *     shows the next line of whatever pool wins) and `met = true` (the first-meeting pool is spent).
 *   - The typewriter runs off render frames (`requestAnimationFrame`), never the simulation tick:
 *     the engine is paused under `'dialogue'` while the card is up, but rAF keeps firing — so the
 *     text reveals at the same rate whether the world is paused or not.
 *   - Space / Enter / E reveals the rest of the line instantly, then closes on the next press;
 *     Escape closes at any point. Every other key is swallowed while the card is up, exactly like
 *     the shop overlay: its raw listener is registered at creation (folding BEFORE the hotkey
 *     listener) and holds the engine paused under `'dialogue'`.
 *   - Milestone 6 (Gate-1 blockers 3 + 4) makes the card touch-playable: the card itself takes
 *     `pointerEvents: 'auto'` (the root stays `'none'`, so taps outside it still reach the world)
 *     and a tap on it mirrors the reveal/close key exactly; the title row carries the >= 44 px X
 *     close button, and a "Browse shop" button — shown only for a face-to-face conversation, never
 *     the locked-door knock — closes the card and hands the NPC id to `onBrowseShop`, the shell's
 *     path to the townsfolk counters (KeyV's twin). Lantern oil, tool upgrades and the Warded
 *     sword are therefore reachable without a keyboard.
 *
 * DOM-safe like the rest of the shell's overlays: with no `document` — or a partial stub without
 * a `body`, as the headless engine test installs — it answers `null`.
 *
 * @module render/DialogueOverlay
 */

import { TOWNSFOLK } from '../../../js/npcs/townsfolkData.js';
import { selectDialoguePool } from '../../../js/npcs/selectDialoguePool.js';

/** Typewriter speed: revealed characters per second. A 60-char line lands in about a second. */
const CHARS_PER_SECOND = 40;

/**
 * Gate-2 blocker 3: the one townsfolk whose conversation opens the blacksmith's counter —
 * Gideon, the Blacksmith, and the sole source of tool upgrades and the Warded Sword (the F15
 * Guardian's key). The gate lives HERE, not in `js/npcs`: the headless data layer carries no UI
 * metadata, and this module is already the shell's card.
 */
const FORGE_NPC_ID = 'gideon';

/**
 * Builds the dialogue overlay. Call {@link open} (the shell, on talking to a townsfolk) to show it.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'dialogue'`, and
 *   the raw key listener the card reads
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the session — carries
 *   the `npcs` state bag (`met`/`rotation`) and the clock the selector reads
 * @param {(npcId: string) => void} [options.onBrowseShop] the shell's browse handler — the
 *   "Browse shop" button closes the card and calls it with the townsfolk id (Gate-1 blocker 4:
 *   the touch player's path to the NPC counters). Omit it and the button never shows.
 * @param {() => void} [options.onOpenForge] the shell's forge handler — the "Open Forge" button
 *   closes the card and calls it (Gate-2 blocker 3: the blacksmith's counter is the ONLY place
 *   tool upgrades and the Warded Sword are forged, and KeyB is a keyboard-only door — this is
 *   the touch player's path to it). Shown for {@link FORGE_NPC_ID} only, never on a knock.
 *   Omit it and the button never shows.
 * @param {(() => boolean)|null} [options.isTouch=null] Q-185: the shell's touch-mode read. On
 *   touch layouts the card centres in the screen (the bottom-left joystick and bottom-right
 *   LAMP / primary cluster own the bottom strip, so a bottom dialogue card put its Browse shop /
 *   Forge buttons under the TALK button); desktop keeps the classic bottom dialogue-box slot.
 * @returns {{ root: HTMLElement, open: (npcId: string, context?: object) => boolean,
 *            close: () => void, isOpen: () => boolean, destroy: () => void }|null}
 */
export function createDialogueOverlay({ engine, session, onBrowseShop = null, onOpenForge = null, isTouch = null }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub
  // document without one, and the overlay must not throw there (the shop overlay's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {string} the line being typed out */
  let line = '';
  /** @type {number} how many characters are revealed so far (fractional between frames) */
  let revealed = 0;
  /** @type {number} the rAF handle of the pending typewriter frame, or 0 */
  let frame = 0;
  /** @type {number} the timestamp of the previous frame, ms */
  let lastStamp = 0;
  /** @type {boolean} */
  let open_ = false;
  /** @type {string|null} the NPC the Browse shop button would hand to the shell (null while hidden) */
  let browseNpcId = null;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: '54',
    userSelect: 'none',
    pointerEvents: 'none',
  });

  const card = document.createElement('div');
  Object.assign(card.style, {
    marginBottom: '12vh',
    // Milestone 6 (Gate-1 blocker 3): narrow-portrait width — `min(max, 100vw - 32px)`
    // keeps the card inside a 320px phone; the old hard minWidth overflowed it. The card
    // also takes pointer events (the root stays 'none' so taps outside it still reach the
    // world): its tap handler mirrors the reveal/close keys for touch players.
    width: 'min(560px, calc(100vw - 32px))',
    minWidth: '0',
    maxWidth: '560px',
    pointerEvents: 'auto',
    padding: '14px 18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  // Milestone 6 (Gate-1 blocker 3): the title row carries the name and the >= 44 px X
  // close button — the touch player's way out of the card (the key paths below still
  // work). The row takes over the name's old bottom margin.
  const titleRow = document.createElement('div');
  Object.assign(titleRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '6px',
  });
  const name = document.createElement('div');
  Object.assign(name.style, {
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
  closeX.addEventListener('click', (event) => {
    event.stopPropagation(); // the card's tap handler must not also fire behind it
    close();
  });
  titleRow.appendChild(name);
  titleRow.appendChild(closeX);
  card.appendChild(titleRow);

  const text = document.createElement('div');
  Object.assign(text.style, {
    minHeight: '3em',
    whiteSpace: 'pre-wrap',
    lineHeight: '1.5',
  });
  card.appendChild(text);

  // Milestone 6 (Gate-1 blocker 4): the "Browse shop" button — the touch player's path to
  // the townsfolk counters (KeyV's twin). It is only shown for a face-to-face conversation:
  // the locked-door knock (a shopkeeper indoors) must not offer trade through a closed
  // door, so `open()` leaves it hidden when the knock context wins. The click closes the
  // card FIRST (resuming `'dialogue'`) and then hands the id to the shell, which opens the
  // counter under `'prompt'` — the two pauses never overlap.
  const browseBtn = document.createElement('button');
  Object.assign(browseBtn.style, {
    display: 'none',
    width: '100%',
    minHeight: '44px',
    marginTop: '8px',
    background: 'rgba(232,197,106,0.12)',
    border: '1px solid rgba(232,197,106,0.45)',
    borderRadius: '6px',
    color: '#e8c56a',
    font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    letterSpacing: '1px',
    cursor: 'pointer',
  });
  browseBtn.textContent = 'Browse shop';
  browseBtn.addEventListener('click', (event) => {
    event.stopPropagation(); // the card's tap handler must not also fire behind it
    if (onBrowseShop == null || browseNpcId == null) return;
    const id = browseNpcId;
    close(); // resume 'dialogue' before the counter takes the 'prompt' pause
    onBrowseShop(id);
  });
  card.appendChild(browseBtn);

  // Gate-2 blocker 3: the "Open the Forge" button — the touch player's path to the
  // blacksmith's counter (KeyB's twin): the ONLY place tool upgrades and the Steel/Warded
  // Sword are forged, and the Warded Sword is the F15 Guardian's key. Shown for
  // {@link FORGE_NPC_ID} only, face-to-face only (never on a knock), and only when the
  // shell supplied a handler. Same seam as Browse: close FIRST (resuming 'dialogue'),
  // then let the shell open ShopOverlay under its own 'prompt' pause.
  const forgeBtn = document.createElement('button');
  Object.assign(forgeBtn.style, {
    display: 'none',
    width: '100%',
    minHeight: '44px',
    marginTop: '8px',
    background: 'rgba(214,122,74,0.14)',
    border: '1px solid rgba(214,122,74,0.5)',
    borderRadius: '6px',
    color: '#e08a5a',
    font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    letterSpacing: '1px',
    cursor: 'pointer',
  });
  forgeBtn.textContent = 'Open the Forge';
  forgeBtn.addEventListener('click', (event) => {
    event.stopPropagation(); // the card's tap handler must not also fire behind it
    if (onOpenForge == null) return;
    close(); // resume 'dialogue' before the counter takes the 'prompt' pause
    onOpenForge();
  });
  card.appendChild(forgeBtn);

  const hint = document.createElement('div');
  Object.assign(hint.style, {
    marginTop: '8px',
    color: '#9c8f7d',
    fontSize: '11px',
  });
  hint.textContent = 'Tap or Space reveals · again closes · Esc closes';
  card.appendChild(hint);

  // Milestone 6 (Gate-1 blocker 3): the card's tap handler — a tap mirrors the reveal/close
  // key exactly: while the line is still typing it reveals the rest, otherwise it closes.
  // The buttons stop their own clicks, so only taps on bare card area reach this handler.
  card.addEventListener('click', () => {
    if (!open_) return;
    if (isTyping()) revealAll();
    else close();
  });

  document.body.appendChild(root);

  // --- Typewriter --------------------------------------------------------------------
  // rAF, not the simulation tick: `engine.pause('dialogue')` freezes the world, but rAF keeps
  // firing, so the reveal rate is frame-time honest. Each frame adds `dt * CHARS_PER_SECOND`
  // characters; the card redraws the revealed prefix until the line is whole.
  function tickTypewriter(stamp) {
    frame = 0;
    if (!open_) return;
    const dt = lastStamp > 0 ? Math.min(0.1, (stamp - lastStamp) / 1000) : 0;
    lastStamp = stamp;
    revealed = Math.min(line.length, revealed + dt * CHARS_PER_SECOND);
    text.textContent = line.slice(0, Math.floor(revealed));
    if (revealed < line.length) {
      frame = requestAnimationFrame(tickTypewriter);
    }
  }

  function startTypewriter() {
    cancelAnimationFrame(frame);
    frame = 0;
    revealed = 0;
    lastStamp = 0;
    text.textContent = '';
    frame = requestAnimationFrame(tickTypewriter);
  }

  function stopTypewriter() {
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
  }

  /** True while the line is still revealing. */
  function isTyping() {
    return revealed < line.length;
  }

  /** Finish the line instantly — the Space/Enter/E "reveal" press. */
  function revealAll() {
    revealed = line.length;
    text.textContent = line;
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the card is up this listener takes every key (returns true); hidden, it returns false
  // and the fold falls through (InputManager.js L664-672's first-true break).
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    const code = event.code;
    if (code === 'Escape') {
      close();
      return true;
    }
    if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter' || code === 'KeyE') {
      if (isTyping()) revealAll();
      else close();
      return true;
    }
    return true; // swallow everything else while the card is up
  });

  // --- Open / close -------------------------------------------------------------------
  /**
   * Show the card for one townsfolk: select the pool line, advance the persisted flags, type it
   * out, hold the engine paused.
   * @param {string} id a key of {@link TOWNSFOLK}
   * @param {object} [context] the interaction context the shell supplies
   * @param {boolean} [context.lockedDoor] the NPC is indoors behind a locked door
   * @param {boolean} [context.remembers] M16 (Q-194): on an echo (New Game+) cycle this NPC
   *   remembers the farmer from a previous run — forwarded to the selector's `remembers` gate
   * @param {boolean} [context.nearBeacon] the player is standing near a beacon
   * @param {boolean} [context.afterBeacon] M11: a Beacon was relit in the last two days — the
   *   townsfolk's afterglow pool
   * @param {number} [context.beaconsLit] M12: how many Beacons are lit (1..3) — the `beaconLit` pool
   * @param {boolean} [context.wailerNight] M12: a Wailer walked last night
   * @param {boolean} [context.raining] M12: it is raining
   * @param {boolean} [context.carryingHarvest] M12: the farmer carries harvested produce
   * @returns {boolean} false when the id names no townsfolk (nothing opens)
   */
  function open(id, context = {}) {
    const npc = TOWNSFOLK[id];
    if (npc == null) return false;

    // The persisted conversation flags: `met` gates the first-meeting pool, `rotation` picks the
    // next line. Both live in `state.npcs` — a fresh bag seeds every townsfolk `{ met: false,
    // rotation: 0 }`, and a loaded save restores what was there.
    const bag = session.state.npcs ?? {};
    const entry = bag[id] != null && typeof bag[id] === 'object' ? bag[id] : { met: false, rotation: 0 };
    const minute = session.state.farmer?.world?.clock ?? 0;
    const picked = selectDialoguePool(npc, {
      minute,
      lockedDoor: context.lockedDoor === true,
      met: entry.met === true,
      // M16 (Q-194): echo-cycle memory — only the shell's `socialContext` sets this, and only for
      // Marge with `met` still false; the selector still gives a locked-door knock precedence.
      remembers: context.remembers === true,
      nearBeacon: context.nearBeacon === true,
      afterBeacon: context.afterBeacon === true,
      beaconsLit: Number.isInteger(context.beaconsLit) ? context.beaconsLit : 0,
      wailerNight: context.wailerNight === true,
      raining: context.raining === true,
      carryingHarvest: context.carryingHarvest === true,
      rotation: Number.isInteger(entry.rotation) ? entry.rotation : 0,
    });

    // The flags advance after the line is chosen: the next conversation rotates to the next line
    // of the winning pool, and the first-meeting pool is spent — but only by an actual conversation.
    // A `lockedDoorKnock` knock is not a meeting: marking `met` there would permanently burn the
    // first-meeting line without the player ever hearing it (round-2 blocker).
    entry.rotation = (Number.isInteger(entry.rotation) ? entry.rotation : 0) + 1;
    if (picked.pool !== 'lockedDoorKnock') entry.met = true;
    bag[id] = entry;
    session.state.npcs = bag;

    line = picked.line ?? '';
    name.textContent = `${npc.name} — ${npc.role}`;
    // The Browse shop button is the shell's touch path to the counter (Gate-1 blocker 4):
    // shown only for a face-to-face conversation — the locked-door knock must not offer
    // trade through a closed door — and only when the shell supplied a browse handler.
    browseNpcId = context.lockedDoor === true ? null : id;
    browseBtn.style.display = browseNpcId != null && onBrowseShop != null ? 'block' : 'none';
    // Gate-2 blocker 3: the Forge button rides the same rule — Gideon only, face-to-face
    // only, handler present only.
    forgeBtn.style.display =
      id === FORGE_NPC_ID && context.lockedDoor !== true && onOpenForge != null ? 'block' : 'none';
    // Q-185: touch layouts centre the card clear of the joystick + LAMP/primary thumb cluster
    // (the bottom-right TALK button used to sit exactly on top of the Browse shop row); desktop
    // keeps the bottom dialogue-box slot. Re-evaluated on every open so a mode flip applies.
    const touch = typeof isTouch === 'function' && isTouch() === true;
    root.style.alignItems = touch ? 'center' : 'flex-end';
    card.style.marginBottom = touch ? '0' : '12vh';
    open_ = true;
    root.style.display = 'flex';
    engine.pause('dialogue');
    startTypewriter();
    return true;
  }

  function close() {
    if (!open_) return;
    open_ = false;
    browseNpcId = null; // the button is hidden with the card — no stale id survives
    stopTypewriter();
    root.style.display = 'none';
    engine.resume('dialogue');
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