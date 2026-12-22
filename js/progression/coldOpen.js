/**
 * coldOpen.js — M17 (Q-195): the pure state machine for the 60-second playable cold open.
 *
 * A fresh run in the browser no longer opens on a text slideshow: it opens on the highway at
 * dusk. Three short hold-to-play beats teach the whole thesis by doing —
 *
 *   1. `road`    — the engine dies at the treeline; hold to walk down the foggy asphalt.
 *   2. `watcher` — a tall pale silhouette watches from the pines; hold to raise your lantern
 *                  until it steps back into the dark.
 *   3. `lamp`    — the Homestead porch lamp is cold; hold to light it. The lamp flares, the title
 *                  drops over the scene, and the day begins at 6:00 AM.
 *
 * The machine is a single mutable-free object stepped with `{ dt, holding }`; the shell drives it
 * from the ColdOpenLayer's draw clock while the engine is paused under `'intro'`, and tests step it
 * directly. Skipping (Esc / Skip button) finishes immediately. Pure and headless — no DOM, no
 * engine, no audio.
 *
 * @module progression/coldOpen
 */

/** The three hold-to-play beats between the title card and Day 1. */
export const COLD_OPEN_STAGES = Object.freeze([
  Object.freeze({
    id: 'road',
    kicker: 'THE ROAD IN',
    title: 'The engine dies at the treeline',
    caption: 'Fog rolls across the asphalt. No signs. No other cars. The valley is not on any map.',
    prompt: 'Hold to walk',
    hint: 'Hold SPACE / E / →  ·  or touch and hold',
    holdSeconds: 2.4,
    accent: '#e8b45a',
  }),
  Object.freeze({
    id: 'watcher',
    kicker: 'THE TREELINE',
    title: 'Something is watching',
    caption: 'Too tall. Too still. Lift your lantern toward it — light is the one rule it obeys.',
    prompt: 'Raise the lantern',
    hint: 'Keep holding — it flinches from the beam',
    holdSeconds: 1.5,
    accent: '#d8d0b0',
  }),
  Object.freeze({
    id: 'lamp',
    kicker: 'THE HOMESTEAD',
    title: 'Wake the porch lamp',
    caption: 'A dark farmhouse. A cold lamp. One small flame to hold the night back.',
    prompt: 'Light the lamp',
    hint: 'Keep holding — then the valley is yours',
    holdSeconds: 1.2,
    accent: '#f7d24f',
  }),
]);

/** Seconds the title stays over the lit porch before the game begins. */
export const COLD_OPEN_OUTRO_SECONDS = 2.6;

/** Wordmark dropped over the scene when the porch lamp catches. */
export const COLD_OPEN_TITLE = 'HARVEST HOLLOW';
/** Subtitle under the dropped wordmark. */
export const COLD_OPEN_SUBTITLE = 'tend the valley by day · survive it by night';

/**
 * @typedef {{
 *   stageIndex: number, progress: number, elapsedMs: number, totalMs: number,
 *   phase: 'stage'|'outro'|'done', outroMs: number, finished: boolean, skipped: boolean
 * }} ColdOpenState
 */

/** @returns {ColdOpenState} a fresh state at stage 0 */
export function createColdOpenState() {
  return {
    stageIndex: 0,
    progress: 0,
    elapsedMs: 0,
    totalMs: 0,
    phase: 'stage',
    outroMs: 0,
    finished: false,
    skipped: false,
  };
}

/**
 * Advance the cold open by `dt` seconds. Progress only grows while `holding` is true (until the
 * final lamp beat, after which the outro plays on its own for `COLD_OPEN_OUTRO_SECONDS`).
 *
 * Events: `stage:watcher`, `stage:lamp`, `lampLit`, `finished`. `finished` flips exactly once, so
 * the shell can never double-start the run from a stray frame.
 *
 * @param {ColdOpenState} state
 * @param {{ dt?: number, holding?: boolean }} [input]
 * @returns {{ state: ColdOpenState, events: string[], finished: boolean }}
 */
export function coldOpenStep(state, { dt = 0, holding = false } = {}) {
  if (state == null || state.finished === true) {
    return { state: state ?? createColdOpenState(), events: [], finished: state?.finished === true };
  }
  const events = [];
  const step = Math.max(0, Number.isFinite(dt) ? Math.min(dt, 0.25) : 0);
  const next = { ...state, totalMs: state.totalMs + step * 1000 };

  if (next.phase === 'outro') {
    next.outroMs = state.outroMs + step * 1000;
    if (next.outroMs >= COLD_OPEN_OUTRO_SECONDS * 1000) {
      next.phase = 'done';
      next.finished = true;
      events.push('finished');
    }
    return { state: next, events, finished: next.finished };
  }

  const stage = COLD_OPEN_STAGES[next.stageIndex] ?? COLD_OPEN_STAGES[COLD_OPEN_STAGES.length - 1];
  if (holding === true && step > 0) {
    next.elapsedMs = state.elapsedMs + step * 1000;
    next.progress = Math.min(1, state.progress + step / stage.holdSeconds);
  }
  // Float-safe completion: 12 x 0.1 s frames land on 0.9999999999999999, so treat 1 - 1e-9 as full
  // and clamp the displayed value to exactly 1.
  if (next.progress >= 1 - 1e-9 && state.progress < 1 - 1e-9) {
    if (next.progress > 1) next.progress = 1;
    if (next.stageIndex < COLD_OPEN_STAGES.length - 1) {
      // Finishing a beat holds briefly on the completed image before the next prompt appears.
      next.stageIndex += 1;
      next.progress = 0;
      next.elapsedMs = 0;
      events.push(`stage:${COLD_OPEN_STAGES[next.stageIndex].id}`);
    } else {
      next.phase = 'outro';
      next.outroMs = 0;
      next.progress = 1;
      events.push('lampLit');
    }
  }
  return { state: next, events, finished: false };
}

/**
 * Skip the remaining cold open (Esc / Skip button). Idempotent; resolves to a finished state with
 * `skipped: true` and the `skipped` + `finished` events the first time.
 * @param {ColdOpenState} state
 * @returns {{ state: ColdOpenState, events: string[], finished: boolean }}
 */
export function coldOpenSkip(state) {
  if (state == null || state.finished === true) {
    return { state: state ?? createColdOpenState(), events: [], finished: true };
  }
  return {
    state: { ...state, phase: 'done', finished: true, skipped: true },
    events: ['skipped', 'finished'],
    finished: true,
  };
}

/**
 * Read-only view used by the ColdOpenLayer: the current stage (or the outro banner), the progress
 * bars, and the total hold time expected (for a friendly progress readout).
 * @param {ColdOpenState|null|undefined} state
 * @returns {{
 *   active: boolean, phase: string, stageIndex: number, stage: object|null,
 *   progress: number, outroProgress: number, totalHoldSeconds: number
 * }}
 */
export function coldOpenView(state) {
  if (state == null) {
    return { active: false, phase: 'none', stageIndex: 0, stage: null, progress: 0, outroProgress: 0, totalHoldSeconds: COLD_OPEN_STAGES.reduce((n, s) => n + s.holdSeconds, 0) };
  }
  const totalHoldSeconds = COLD_OPEN_STAGES.reduce((n, s) => n + s.holdSeconds, 0);
  if (state.phase === 'outro' || state.finished === true) {
    return {
      active: !state.finished,
      phase: state.phase,
      stageIndex: COLD_OPEN_STAGES.length - 1,
      stage: null,
      progress: 1,
      outroProgress: state.phase === 'done' ? 1 : Math.min(1, state.outroMs / (COLD_OPEN_OUTRO_SECONDS * 1000)),
      totalHoldSeconds,
    };
  }
  return {
    active: true,
    phase: state.phase,
    stageIndex: state.stageIndex,
    stage: COLD_OPEN_STAGES[state.stageIndex] ?? COLD_OPEN_STAGES[0],
    progress: state.progress,
    outroProgress: 0,
    totalHoldSeconds,
  };
}
