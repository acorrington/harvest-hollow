/**
 * nightStrip.js — M17 (Q-195): the pure schedule for the auto-captured 4-panel Night Strip.
 *
 * Every night the shell silently snapshots four moments from the live canvas into small offscreen
 * thumbnails — no Photo Mode key needed mid-panic:
 *
 *   1. `dusk`     — minute 1080 (18:00, the curfew bell): the valley closing up.
 *   2. `threat`   — minute 1320 (22:00): the dark comes close.
 *   3. `midnight` — minute 1470 (00:30): the Wailer's hour.
 *   4. `dawn`     — captured at the morning reveal (no clock minute; the shell takes it on wake).
 *
 * `dueNightStripShots` is edge-based over the clock (prev -> minute), so a normal tick, a burst of
 * frames, or a clock jump can never double-capture a shot, and a load / fresh run (which re-syncs
 * `prevMinute` to the restored clock) never phantom-captures. Pure and headless.
 *
 * @module progression/nightStrip
 */

/** The four Night Strip panels, in order. `minute: null` means the shell triggers it at dawn. */
export const NIGHT_STRIP_SHOTS = Object.freeze([
  Object.freeze({ id: 'dusk', label: 'DUSK', caption: 'The bell locks the doors', minute: 1080 }),
  Object.freeze({ id: 'threat', label: '22:00', caption: 'The dark comes close', minute: 1320 }),
  Object.freeze({ id: 'midnight', label: '00:30', caption: 'Something cries', minute: 1470 }),
  Object.freeze({ id: 'dawn', label: 'DAWN', caption: 'The sun comes up', minute: null }),
]);

/** Thumbnail capture size (the shell scales the live canvas into a small offscreen canvas). */
export const NIGHT_STRIP_THUMB = Object.freeze({ width: 320, height: 180 });

/** The available clock-driven shots (everything except the dawn wake shot). */
export const NIGHT_STRIP_CLOCK_SHOTS = Object.freeze(NIGHT_STRIP_SHOTS.filter((s) => s.minute != null));

/**
 * Which clock-driven shots are due on the edge `prevMinute -> minute`? Returns every due shot in
 * strip order (normally zero or one; a big clock jump can cross several at once). `captured` is a
 * bag of `{ [id]: true }` marks; a shot already in it is skipped.
 *
 * @param {object} input
 * @param {number} [input.prevMinute] the previous tick's absolute minute
 * @param {number} [input.minute] this tick's absolute minute
 * @param {Record<string, boolean>} [input.captured]
 * @returns {Array<{ id: string, label: string, caption: string, minute: number }>}
 */
export function dueNightStripShots({ prevMinute = 0, minute = 0, captured = {} } = {}) {
  if (!Number.isFinite(minute)) return [];
  const prev = Number.isFinite(prevMinute) ? prevMinute : minute;
  const seen = captured != null && typeof captured === 'object' ? captured : {};
  const due = [];
  for (const shot of NIGHT_STRIP_CLOCK_SHOTS) {
    if (seen[shot.id] === true) continue;
    if (prev < shot.minute && minute >= shot.minute) due.push(shot);
  }
  return due;
}

/**
 * The first due clock shot (convenience wrapper over {@link dueNightStripShots}).
 * @param {{ prevMinute?: number, minute?: number, captured?: Record<string, boolean> }} [input]
 * @returns {{ id: string, label: string, caption: string, minute: number }|null}
 */
export function nextNightStripShot(input = {}) {
  return dueNightStripShots(input)[0] ?? null;
}

/**
 * Fresh runtime Night Strip state: the captured marks, the raw thumbnail canvases (for composing)
 * and their small data-URL previews (for the Morning Report card). Never serialized; reset at dawn
 * and on every fresh run / load.
 * @returns {{ captured: Record<string, boolean>, thumbs: Record<string, object>, previews: Record<string, string> }}
 */
export function createNightStripState() {
  return { captured: {}, thumbs: {}, previews: {} };
}

/**
 * Turn the runtime Night Strip state into the four ordered panel descriptors the Morning Report
 * overlay and the strip composer consume (a missing shot becomes a labelled placeholder).
 * @param {{ thumbs?: Record<string, object>, previews?: Record<string, string> }|null} strip
 * @returns {Array<{ id: string, label: string, caption: string, image: object|null, preview: string|null }>}
 */
export function nightStripPanels(strip = null) {
  const thumbs = strip?.thumbs ?? {};
  const previews = strip?.previews ?? {};
  return NIGHT_STRIP_SHOTS.map((shot) => ({
    id: shot.id,
    label: shot.label,
    caption: shot.caption,
    // The captured thumbnail is an opaque shell-owned object (never touched here — js/ stays pixel-free).
    image: thumbs[shot.id] ?? null,
    preview: typeof previews[shot.id] === 'string' && previews[shot.id].length > 0 ? previews[shot.id] : null,
  }));
}
