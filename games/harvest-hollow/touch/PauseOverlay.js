/**
 * PauseOverlay.js — the Milestone 6 pause menu (Gate-1 consult, thread a5402760, Q3). A small
 * DOM card over the frozen world holding the engine paused under `'menu'`:
 *
 *   - **Resume** — `close()`, resuming the `'menu'` pause.
 *   - **Save & Load** — the shell opens its SaveOverlay (this menu stays up behind it; the
 *     save overlay holds its own `'prompt'` pause underneath).
 *   - **Craft Torch** — the shell's torch-craft helper (the same action the keyboard hotkey
 *     drives), with its own toast feedback.
 *   - **Mute** — session-only audio mute; the label flips MUTE/SOUND through `setMuted`.
 *   - **Return to Title** — the shell's `showTitle()` path (which also closes this overlay).
 *
 * Touch contract: every row is a >= 44 CSS px tappable target (the consult's minimum), laid out
 * like the other overlays' cards. DOM-safe: answers `null` without a `document.body` and every
 * call site optional-chains, exactly like SaveOverlay.
 *
 * Pause-card contract: while this overlay is open the canvas must NOT draw its own PAUSED card —
 * the shell feeds `isOpen()` into the OverlayLayers suppression predicate (consult Q3).
 *
 * Key listener: registered once at creation, so the shell creates it AFTER every sub-modal's
 * listener (mine prompt, shop, save, dialogue, npc shop, notice board, epilogue) and BEFORE the
 * general hotkey listener — while open it takes Escape and swallows the rest, the hotkeys never
 * see them.
 *
 * @module touch/PauseOverlay
 */

/**
 * Builds the pause overlay.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'menu'`, and
 *   the raw key listener the rows read (Resume closes the overlay directly — no callback needed)
 * @param {() => void} options.onSaveLoad opens the shell's SaveOverlay
 * @param {() => void} options.onCraftTorch the torch-craft hotkey's helper
 * @param {() => void} options.onMuteToggle the session-only mute toggle (the shell calls
 *   `setMuted` afterwards to flip the label)
 * @param {() => void} options.onTitle the shell's `showTitle()` — which closes this overlay
 * @param {(() => void)|null} [options.onReplayIntro] Q-179: replays the story intro over the live
 *   run (the shell closes this menu and opens IntroOverlay); omitted -> no row is rendered
 * @param {(() => void)|null} [options.onPhotoMode] Q-193: opens Photo Mode / postcard card
 *   (the shell opens PhotoOverlay first, then closes this menu); omitted -> no row
 * @param {(() => void)|null} [options.onLanternSight] M18 (Q-196): toggles the Lantern Sight
 *   planning overlay (the shell closes this menu and flips the overlay); omitted -> no row
 * @param {(() => string)|null} [options.lanternSightLabel] live label for that row (e.g.
 *   "Lantern Sight: on"); refreshed on open like the settings rows
 * @param {(() => void)|null} [options.onFieldGuide] Q-191: opens the Field Guide monster codex
 *   (the shell opens FieldGuideOverlay first, then closes this menu); omitted -> no row
 * @param {(() => void)|null} [options.onFieldNotes] M11 (Q-188): opens the Field Notes journal
 *   (the shell opens FieldNotesOverlay first, then closes this menu); omitted -> no row
 * @param {(() => void)|null} [options.onNewGamePlus] M16 (Q-194): begins the next echo cycle
 *   from a won run; omitted -> no row is created. The row is shown only while
 *   `canNewGamePlus()` answers true (refreshed on every open, like the settings labels).
 * @param {(() => boolean)|null} [options.canNewGamePlus] visibility predicate for the NG+ row
 * @param {(() => string)|null} [options.newGamePlusLabel] live label (e.g. "New Game+ · Echo Cycle 2")
 * @param {(text: string) => void} [options.toast] the shell's toast, for action feedback
 * @param {object|undefined} options.settings the shell's settings store (reads for the labels,
 *   writes for the rows); omitted under a headless caller, which never reaches this module
 * @returns {{ root: HTMLElement, open: () => void, close: () => void,
 *            isOpen: () => boolean, setMuted: (muted: boolean) => void,
 *            destroy: () => void }|null}
 */
export function createPauseOverlay({ engine, onSaveLoad, onCraftTorch, onMuteToggle, onTitle, onReplayIntro = null, onPhotoMode = null, onLanternSight = null, lanternSightLabel = null, onFieldGuide = null, onFieldNotes = null, onNewGamePlus = null, canNewGamePlus = null, newGamePlusLabel = null, settings = null }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {boolean} */
  let open_ = false;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(8,10,8,0.65)',
    // Gate-2 blocker 1: BELOW the 'prompt' overlays (55) and the dialogue card (54) — the
    // "Save & Load" row keeps this menu up while the SaveOverlay opens ON TOP of it (its own
    // 'prompt' pause underneath), so a higher z hid the save card behind this backdrop. The
    // strip (40) stays covered; the epilogue (57) still owns the top.
    zIndex: '53',
    userSelect: 'none',
  });

  // `maxWidth` instead of the family's hardcoded `minWidth: 340-380px`: on a narrow portrait
  // phone a 360px floor overflows the viewport, so the card takes the width it can get.
  const card = document.createElement('div');
  Object.assign(card.style, {
    width: 'min(320px, calc(100vw - 32px))',
    padding: '18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  const title = document.createElement('div');
  title.textContent = 'PAUSED';
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '2px',
    marginBottom: '14px',
    textAlign: 'center',
    color: '#f0e6d6',
  });
  card.appendChild(title);

  const body = document.createElement('div');
  Object.assign(body.style, {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    // Milestone 7 grew the menu to ten rows (volume, motion, text size, reset zoom joined it),
    // which does not fit an 844x390 landscape phone upright. The list scrolls; the card stays
    // inside the viewport. `dvh` follows mobile browser chrome as it collapses.
    maxHeight: 'calc(100dvh - 120px)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
  });
  card.appendChild(body);

  /** One tappable row — >= 44 CSS px tall, the consult's touch minimum. */
  function makeRow(label, run) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    Object.assign(button.style, {
      minHeight: '44px',
      padding: '10px 14px',
      borderRadius: '6px',
      border: '1px solid rgba(240,230,214,0.25)',
      background: 'rgba(240,230,214,0.08)',
      color: '#e8dcc4',
      font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
      cursor: 'pointer',
      textAlign: 'left',
    });
    button.addEventListener('click', () => run());
    body.appendChild(button);
    return button;
  }

  makeRow('Resume', () => close());
  makeRow('Save & Load', () => onSaveLoad?.());
  makeRow('Craft Torch', () => onCraftTorch?.());
  const muteRow = makeRow('Mute', () => onMuteToggle?.());

  // Milestone 7 settings rows. Each one writes through the injected store — the shell's change
  // handler in game.js is the only place that touches audio, the HUD scale or the view, so these
  // rows never need to know about any of it.
  const readSettings = () => (typeof settings?.get === 'function' ? settings.get() : { volume: 0.8, muted: false, reduceMotion: 'auto', textScale: 1 });
  const volumeRow = makeRow('Volume −', () => {
    const s = readSettings();
    const next = Math.max(0, Math.round((s.volume - 0.1) * 10) / 10);
    settings?.set?.({ volume: next, muted: false });
    refreshLabels();
  });
  const volumeUpRow = makeRow('Volume +', () => {
    const s = readSettings();
    const next = Math.min(1, Math.round((s.volume + 0.1) * 10) / 10);
    settings?.set?.({ volume: next, muted: false });
    refreshLabels();
  });
  const motionRow = makeRow('Reduce motion: auto', () => {
    const s = readSettings();
    // auto -> on -> off -> auto: the first press opts IN to reduced motion, the second opts out,
    // the third hands the decision back to the OS (Gate-1 blocker 4's precedence rule).
    const next = s.reduceMotion === 'auto' ? true : s.reduceMotion === true ? false : 'auto';
    settings?.set?.({ reduceMotion: next });
    refreshLabels();
  });
  const textRow = makeRow('Text size: 100%', () => {
    const s = readSettings();
    const next = (s.textScale ?? 1) === 1 ? 1.25 : 1;
    settings?.set?.({ textScale: next });
    refreshLabels();
  });
  // A touch player who pinched into a fixed zoom needs a way back to the device's own field of
  // view: the canvas has no keyboard on a phone, so `0` (reset) lives here (Gate-2 nit).
  makeRow('Reset zoom', () => {
    settings?.set?.({ zoom: 'auto' });
    refreshLabels();
  });

  // Q-193: Photo Mode / postcard frame (also on the K hotkey), rendered only when wired.
  if (typeof onPhotoMode === 'function') makeRow('Photo Mode', () => onPhotoMode());
  // M18 (Q-196): Lantern Sight planning overlay (also on the I hotkey), rendered only when wired;
  // the label refreshes on every open through `lanternSightLabel` when supplied.
  let lanternSightRow = null;
  if (typeof onLanternSight === 'function') lanternSightRow = makeRow('Lantern Sight', () => onLanternSight());
  // Q-191: Field Guide - the monster codex (also on the L hotkey), rendered only when wired.
  if (typeof onFieldGuide === 'function') makeRow('Field Guide', () => onFieldGuide());
  // M11 (Q-188): Field Notes - the player's "what now?" journal (also on the N hotkey), rendered
  // only when the shell wires the callback.
  if (typeof onFieldNotes === 'function') makeRow('Field Notes', () => onFieldNotes());

  // Q-179: returning players (existing saves, or anyone who skipped) can replay the Q-176 story
  // intro from the live run. Rendered only when the shell wires the callback so a caller that
  // omits it never gets an inert row.
  if (typeof onReplayIntro === 'function') makeRow('Replay intro', () => onReplayIntro());

  // M16 (Q-194): New Game+ / echo cycle — only meaningful after a win, so the row exists whenever
  // the shell wires `onNewGamePlus` but is shown/hidden and relabelled in refreshLabels().
  let newGamePlusRow = null;
  if (typeof onNewGamePlus === 'function') newGamePlusRow = makeRow('New Game+', () => onNewGamePlus());

  makeRow('Return to Title', () => onTitle?.());

  document.body.appendChild(root);

  // --- Key listener -------------------------------------------------------------------
  // Created after the sub-modal overlays and before the general hotkey listener, so while this
  // menu is up it takes Escape (resume) and swallows everything else — the hotkey fold never
  // sees these keys and a stray hotkey cannot fire behind the menu.
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    if (!event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) event.preventDefault?.();
    if (event.code === 'Escape') {
      close();
      return true;
    }
    // Gate-2 nit 2: F8 folds HERE while the menu is up — the general hotkey listener sits after
    // this one and would never see it, so without this arm the mute hotkey died behind the menu.
    if (event.code === 'F8') {
      onMuteToggle?.();
      return true;
    }
    return true; // swallow everything else while the menu is up
  });

  // --- Lifecycle ------------------------------------------------------------------------

  function open() {
    if (open_) return;
    open_ = true;
    refreshLabels();
    root.style.display = 'flex';
    engine.pause('menu'); // the menu holds the world still, like the shop counter's 'prompt'
  }

  function close() {
    if (!open_) return;
    open_ = false;
    root.style.display = 'none';
    engine.resume('menu');
  }

  function setMuted(muted) {
    muteRow.textContent = muted === true ? 'Sound: off' : 'Sound: on';
  }

  /** Re-read every settings-derived label — called on open, and after each settings row runs. */
  function refreshLabels() {
    const s = readSettings();
    muteRow.textContent = s.muted === true ? 'Sound: off' : 'Sound: on';
    motionRow.textContent = `Reduce motion: ${s.reduceMotion === 'auto' ? 'auto' : s.reduceMotion === true ? 'on' : 'off'}`;
    textRow.textContent = `Text size: ${Math.round((s.textScale ?? 1) * 100)}%`;
    volumeRow.textContent = `Volume − (${Math.round((s.volume ?? 0.8) * 100)}%)`;
    volumeUpRow.textContent = 'Volume +';
    if (lanternSightRow != null) {
      const label = typeof lanternSightLabel === 'function' ? lanternSightLabel() : 'Lantern Sight';
      lanternSightRow.textContent = typeof label === 'string' && label.length > 0 ? label : 'Lantern Sight';
    }
    // M16 (Q-194): the New Game+ row shows only on a won run and names the next echo cycle.
    if (newGamePlusRow != null) {
      const shown = typeof canNewGamePlus !== 'function' || canNewGamePlus() === true;
      newGamePlusRow.style.display = shown ? '' : 'none';
      const label = typeof newGamePlusLabel === 'function' ? newGamePlusLabel() : 'New Game+';
      newGamePlusRow.textContent = typeof label === 'string' && label.length > 0 ? label : 'New Game+';
    }
  }

  function destroy() {
    close();
    removeKeyListener(); // InputManager.addKeyListener returns the unsubscribe
    root.remove();
  }

  return {
    root,
    open,
    close,
    isOpen() {
      return open_;
    },
    setMuted,
    destroy,
  };
}