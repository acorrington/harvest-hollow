/**
 * EpilogueOverlay.js — Milestone 5's Highway Exit epilogue/credits card: the win's presentation
 * layer, modelled on DialogueOverlay (DOM-safe factory, own engine-pause reason, raw key listener
 * that folds before the hotkey listener). The headless half stays in game.js's callbacks —
 * `chooseEpilogue` (the `gameWon`/`endlessMode` flip) and the auto-save dispatch are wired there;
 * this card only presents and routes keys.
 *
 * The two phases:
 *
 *   - `epilogue` (the first card): the road is open and Vance waits at the cleared edge. The two
 *     choices are Drive Out (`D`) and Stay (`S`/Esc — the safe default, because the player is
 *     standing ON the exit tile and a plain dismissal would re-trigger the card every tick).
 *     Drive Out calls `onDriveOut` (game.js: `chooseEpilogue(progression, 'driveOut')` + the
 *     auto-save) and swaps straight into the credits phase WITHOUT resuming — the engine stays
 *     paused under `'epilogue'` for the whole card sequence.
 *   - `credits`: the run summary (`buildRunSummary` over the PERSISTED bag — days, gold, beacons),
 *     then Stay (`S`/Esc → `onStay`: `chooseEpilogue(progression, 'stay')`, endless mode, resume)
 *     or Return to Title (`T` → `onReturnToTitle`: game.js's `showTitle`, which closes every
 *     overlay — this one included — and pauses under `'title'`).
 *
 * `state.epilogueOpen` is mirrored here so the work system's step-on test can never double-fire
 * while the card is up. A load always lands post-choice (the `gameWon` save resumes endless), so
 * the flag never restores open.
 *
 * @module games/harvest-hollow/render/EpilogueOverlay
 */
import { buildRunSummary } from '../../../js/progression/hollowProgression.js';
import { nextEchoCycle } from '../../../js/progression/valleyRemembers.js';

/**
 * Builds the epilogue/credits card.
 *
 * @param {object} deps
 * @param {import('../../../engine/GameEngine.js').GameEngine} deps.engine the engine — the card holds
 *   it paused under its own reason (`'epilogue'`) while it is up, and reads raw keys through
 *   `engine.input.addKeyListener` (which works while paused)
 * @param {import('../../../engine/GameSession.js').GameSession} deps.session the session — carries
 *   the persisted bag the summary reads (`progression`, `daysPlayed`, `beacons`, `farmer.money`)
 * @param {object} deps.state the shell's runtime state bag — `epilogueOpen` is mirrored here
 * @param {() => void} [deps.onDriveOut] fired when Drive Out is chosen (game.js: win + auto-save)
 * @param {() => void} [deps.onStay] fired when Stay is chosen (game.js: endless mode)
 * @param {() => void} [deps.onTakeWatch] M11: fired when the alternative "Take the Watch" ending
 *   is chosen (game.js: chooseEpilogue('takeWatch') — endless mode with the Long Watch credits)
 * @param {() => void} [deps.onNewGamePlus] M16 (Q-194): fired from the credits card to begin the
 *   next echo cycle (New Game+); omitted -> no button/prompt/key is added
 * @param {() => void} [deps.onReturnToTitle] fired when Return to Title is chosen (game.js: showTitle)
 * @returns {{ root: HTMLElement, open: () => boolean, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createEpilogueOverlay({ engine, session, state, onDriveOut, onStay, onTakeWatch, onNewGamePlus, onReturnToTitle }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub
  // document without one, and the overlay must not throw there (the shop overlay's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {boolean} */
  let open_ = false;
  /** @type {'epilogue'|'credits'} which side of the card is showing */
  let phase = 'epilogue';
  /** @type {'driveOut'|'watch'|'stay'|null} which choice led into the credits phase (M11 review fix) */
  let lastChoice = null;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: '57', // above every other modal card (dialogue is 54)
    userSelect: 'none',
    // M11 review fix: the dimmed backdrop owns pointer input while the card is up (no click-through
    // to the canvas or DOM underneath).
    pointerEvents: 'auto',
    background: 'rgba(6,8,6,0.55)',
  });

  const card = document.createElement('div');
  Object.assign(card.style, {
    width: 'min(600px, calc(100vw - 24px))',
    boxSizing: 'border-box',
    padding: '20px 22px',
    background: 'rgba(14,18,13,0.97)',
    border: '1px solid rgba(240,230,214,0.28)',
    borderRadius: '10px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    pointerEvents: 'auto',
  });
  root.appendChild(card);

  const title = document.createElement('div');
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '1px',
    marginBottom: '10px',
    color: '#f0e6d6',
    fontSize: '15px',
  });
  card.appendChild(title);

  const lines = document.createElement('div');
  Object.assign(lines.style, {
    whiteSpace: 'pre-wrap',
    lineHeight: '1.6',
  });
  card.appendChild(lines);

  const prompt = document.createElement('div');
  Object.assign(prompt.style, {
    marginTop: '14px',
    color: '#9c8f7d',
    fontSize: '11px',
  });
  card.appendChild(prompt);

  // M11 (Q-188): real buttons (>= 44 CSS px tall) so touch players — who have no D/S/W/T keys —
  // can make the Highway Exit choice, plus the new alternative "Take the Watch" ending.
  const actions = document.createElement('div');
  Object.assign(actions.style, {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    marginTop: '12px',
  });
  card.appendChild(actions);

  function renderActions(rows) {
    actions.textContent = '';
    for (const row of rows) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = row.label;
      Object.assign(btn.style, {
        flex: '1 1 auto',
        minHeight: '44px',
        padding: '10px 14px',
        borderRadius: '8px',
        border: row.primary ? '1px solid #f0c878' : '1px solid rgba(240,230,214,0.28)',
        background: row.primary ? '#e8b45a' : 'rgba(240,230,214,0.08)',
        color: row.primary ? '#20180c' : '#e8dcc4',
        font: 'bold 12px ui-monospace, "Cascadia Mono", Consolas, monospace',
        cursor: 'pointer',
      });
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!open_) return;
        row.run();
      });
      actions.appendChild(btn);
    }
  }

  document.body.appendChild(root);

  // --- Choice handlers -------------------------------------------------------------
  function chooseDriveOut() {
    lastChoice = 'driveOut';
    onDriveOut?.();
    renderCredits(); // the engine stays paused; the credits replace the card in place
  }

  function chooseTakeWatch() {
    lastChoice = 'watch';
    onTakeWatch?.();
    renderCredits();
  }

  function chooseStay() {
    lastChoice = 'stay';
    onStay?.();
    close();
  }

  /**
   * Dismiss the credits to keep playing. After Take the Watch the progression is already
   * win+endless (and saved), so just close — calling onStay would overwrite the Long Watch toast
   * with the generic Stay line (M11 review fix).
   */
  function dismissCredits() {
    if (lastChoice === 'watch') {
      close();
      return;
    }
    onStay?.();
    close();
  }

  function returnToTitle() {
    onReturnToTitle?.();
    close();
  }

  // M16 (Q-194): begin the next echo cycle from the credits — the shell's callback rolls the
  // fresh run back with the valley's echoes and lifts the card; close() is the idempotent safety.
  function chooseNewGamePlus() {
    if (typeof onNewGamePlus !== 'function') return;
    onNewGamePlus();
    close();
  }

  // --- Phases ----------------------------------------------------------------------
  function renderEpilogue() {
    phase = 'epilogue';
    lastChoice = null;
    title.textContent = 'The Highway Exit';
    lines.textContent =
      'The valley fog is gone. The road runs east through the cleared trees,\n' +
      'and Vance is waiting by the engine, one hand on the door.\n\n' +
      'Drive out — the credits roll and the hollow stays behind.\n' +
      'Stay — the road stays open, and the hollow is yours as long as you like.\n' +
      'Take the watch — Vance drives out; you keep the lantern and the Beacons.';
    prompt.textContent = '[D] Drive Out   ·   [W] Take the Watch   ·   [S]/[Esc] Stay in the hollow';
    renderActions([
      { label: 'Drive Out [D]', primary: true, run: chooseDriveOut },
      { label: 'Take the Watch [W]', run: chooseTakeWatch },
      { label: 'Stay in the Hollow [S]', run: chooseStay },
    ]);
  }

  function renderCredits() {
    phase = 'credits';
    // The summary reads the PERSISTED bag only (buildRunSummary's contract): days, gold and the
    // beacon lights the save already knows. `chooseEpilogue('driveOut')` has already landed by the
    // time this renders, so the title/last line are the drive-out pair. M11: `progression.ending`
    // is the runtime-only Take-the-Watch marker that swaps in The Long Watch credit lines.
    const summary = buildRunSummary(session.state.progression ?? {}, {
      daysPlayed: Number(session.state.daysPlayed) || 1,
      money: session.state.farmer?.money ?? 0,
      beacons: session.state.beacons ?? null,
    });
    const hasNewGamePlus = typeof onNewGamePlus === 'function';
    // M16 review nit: capped like PauseOverlay/beginNewGamePlus (maxCycle 99, never "Cycle 100").
    const nextCycle = nextEchoCycle(session.state.progression);
    title.textContent = summary.title;
    lines.textContent = `${summary.lines.join('\n')}\n\nThank you for playing Harvest Hollow.`
      + (hasNewGamePlus ? '\nThe valley remembers. Begin again and it will remember you.' : '');
    prompt.textContent = '[S]/[Esc] Stay in the hollow   ·   [T] Return to Title'
      + (hasNewGamePlus ? `   ·   [N] New Game+ (Echo Cycle ${nextCycle})` : '');
    renderActions([
      { label: 'Stay in the Hollow [S]', primary: true, run: dismissCredits },
      ...(hasNewGamePlus ? [{ label: `Begin Again: Echo Cycle ${nextCycle} [N]`, run: chooseNewGamePlus }] : []),
      { label: 'Return to Title [T]', run: returnToTitle },
    ]);
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the card is up this listener takes every key (returns true); hidden, it returns false
  // and the fold falls through (InputManager.js's first-true break).
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    // M11 review fix: preventDefault stops a focused card button from ALSO receiving Enter/Space
    // as a click (which would double-run a choice).
    event.preventDefault?.();
    const code = event.code;
    if (phase === 'epilogue') {
      if (code === 'KeyD') {
        chooseDriveOut();
        return true;
      }
      if (code === 'KeyW') {
        chooseTakeWatch(); // M11 alternative ending: the Long Watch credits in place
        return true;
      }
      if (code === 'KeyS' || code === 'Escape' || code === 'Enter' || code === 'Space') {
        chooseStay();
        return true;
      }
      return true; // swallow everything else while the card is up
    }
    // credits phase
    if (code === 'KeyS' || code === 'Escape' || code === 'Enter' || code === 'Space') {
      dismissCredits();
      return true;
    }
    if (code === 'KeyT') {
      // showTitle closes every overlay (this one included) and pauses under 'title'; the close()
      // after it is the idempotent no-op that guarantees the 'epilogue' reason is released.
      returnToTitle();
      return true;
    }
    if (code === 'KeyN' && typeof onNewGamePlus === 'function') {
      chooseNewGamePlus();
      return true;
    }
    return true;
  });

  // --- Open / close -------------------------------------------------------------------
  /**
   * Show the epilogue card (the Drive Out / Stay choice) and hold the engine paused.
   * @returns {boolean} false when the card was already up
   */
  function open() {
    if (open_) return false;
    renderEpilogue();
    open_ = true;
    if (state) state.epilogueOpen = true;
    root.style.display = 'flex';
    engine.pause('epilogue');
    return true;
  }

  function close() {
    if (!open_) return;
    open_ = false;
    if (state) state.epilogueOpen = false;
    root.style.display = 'none';
    engine.resume('epilogue');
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