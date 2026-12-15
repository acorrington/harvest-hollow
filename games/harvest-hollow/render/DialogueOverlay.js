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
 * Builds the dialogue overlay. Call {@link open} (the shell, on talking to a townsfolk) to show it.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'dialogue'`, and
 *   the raw key listener the card reads
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the session — carries
 *   the `npcs` state bag (`met`/`rotation`) and the clock the selector reads
 * @returns {{ root: HTMLElement, open: (npcId: string, context?: object) => boolean,
 *            close: () => void, isOpen: () => boolean, destroy: () => void }|null}
 */
export function createDialogueOverlay({ engine, session }) {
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
    minWidth: '380px',
    maxWidth: '560px',
    padding: '14px 18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  const name = document.createElement('div');
  Object.assign(name.style, {
    fontWeight: 'bold',
    letterSpacing: '1px',
    marginBottom: '6px',
    color: '#f0e6d6',
  });
  card.appendChild(name);

  const text = document.createElement('div');
  Object.assign(text.style, {
    minHeight: '3em',
    whiteSpace: 'pre-wrap',
    lineHeight: '1.5',
  });
  card.appendChild(text);

  const hint = document.createElement('div');
  Object.assign(hint.style, {
    marginTop: '8px',
    color: '#9c8f7d',
    fontSize: '11px',
  });
  hint.textContent = 'Space reveals · Space again closes · Esc closes';
  card.appendChild(hint);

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
   * @param {boolean} [context.nearBeacon] the player is standing near a beacon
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
      nearBeacon: context.nearBeacon === true,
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
    open_ = true;
    root.style.display = 'flex';
    engine.pause('dialogue');
    startTypewriter();
    return true;
  }

  function close() {
    if (!open_) return;
    open_ = false;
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