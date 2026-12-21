/**
 * townLife.js — M12 (Living Town), Q-189: pure town-rhythm and street-life reads.
 *
 * Two deterministic layers on top of the routine/commute/stroll machine:
 *
 *   - **Town rituals** — three short daily windows give the town a heartbeat: the Morning Market
 *     (7:30–8:30), the Diner Lunch Rush (12:00–13:00) and the Evening Rush (17:00–18:00). The shell
 *     toasts the ritual when its window opens and lights a small temporary lamp (the market gate /
 *     the Diner doorway) for the duration.
 *   - **Two-person chats** — when two townsfolk on the same map come within 4.1 tiles (hail range)
 *     during the middle 8 minutes of each 24-minute cycle, they turn to face each other as they
 *     pass and trade a pair-specific line (their walk-cycle positions keep advancing; the shell
 *     shows the line as a one-shot toast when the farmer is close enough).
 *
 * Strictly pure and headless: reads only its arguments, no DOM, no engine, no session.
 *
 * @module js/npcs/townLife
 */

/** The daily town rituals, in day order. Half-open [start, end) absolute minutes. */
export const TOWN_RITUALS = Object.freeze({
  morningMarket: Object.freeze({
    id: 'morningMarket',
    label: 'Morning Market',
    start: 450,
    end: 510,
    toast: 'The morning market opens at the Crossroads — the town is out early.',
    // The Crossroads west gate (`OVERWORLD_LANDMARKS.crossroadsWestGate` = 52, 54).
    light: Object.freeze({ x: 52, y: 54, radius: 3.5 }),
  }),
  lunchRush: Object.freeze({
    id: 'lunchRush',
    label: 'Diner Lunch Rush',
    start: 720,
    end: 780,
    toast: 'The noon bell — the Diner fills up for the lunch rush.',
    light: Object.freeze({ x: 61, y: 58, radius: 3.5 }),
  }),
  eveningRush: Object.freeze({
    id: 'eveningRush',
    label: 'Evening Rush',
    start: 1020,
    end: 1080,
    toast: 'The Diner lights its lantern early — the evening rush before the bell.',
    light: Object.freeze({ x: 61, y: 58, radius: 3.5 }),
  }),
});

/** The active ritual id + definition at a minute, or null. */
export function townRitualAt(minute) {
  if (!Number.isFinite(minute)) return null;
  for (const ritual of Object.values(TOWN_RITUALS)) {
    if (minute >= ritual.start && minute < ritual.end) return ritual;
  }
  return null;
}

/**
 * The temporary ritual lamp at a minute (a non-repelling warm glow used only by the light pass), or
 * null outside a ritual window.
 */
export function ritualLightAt(minute) {
  const ritual = townRitualAt(minute);
  if (ritual == null) return null;
  return {
    id: `ritual|${ritual.id}`,
    kind: 'ritual',
    x: ritual.light.x,
    y: ritual.light.y,
    radius: ritual.light.radius,
    tier: 'soft',
    repels: false,
  };
}

/** Pair-specific two-person chat lines, keyed by sorted ids (`a+b`). */
export const TOWN_CHATS = Object.freeze({
  'gideon+marge': Object.freeze([
    'Gideon: "Stew smells honest today, Marge." Marge: "It\'s the same stew, Gideon. Eat."',
    'Marge: "You\'re not eating, Gideon." Gideon: "I\'m listening to the forge cool."',
  ]),
  'clara+vance': Object.freeze([
    'Vance: "Quiet roads today." Clara: "Rain keeps the noise down. Let\'s keep it that way."',
    'Clara: "You look tired, watchman." Vance: "I\'ll sleep when the fog does."',
  ]),
  'gideon+vance': Object.freeze([
    'Vance: "Any trouble at the Forge?" Gideon: "Cold iron and a warm fire. Same as always."',
    'Gideon: "Need a lamp for that tower?" Vance: "Keep your torch. I brought my own."',
  ]),
  'clara+marge': Object.freeze([
    'Marge: "Save me some of that tonic, Clara." Clara: "Only if you save me a slice of pie."',
    'Clara: "The herbs came in lovely this week." Marge: "Then I\'ll take two bunches."',
  ]),
  'clara+gideon': Object.freeze([
    'Clara: "Your apron\'s on fire." Gideon: "It\'s warm. Leave it."',
    'Gideon: "Need hinges for that greenhouse?" Clara: "Only if they hold in the fog."',
  ]),
  'marge+vance': Object.freeze([
    'Marge: "You\'re too thin, watchman. Sit." Vance: "No time. The road wants watching."',
    'Vance: "Lock up on time, Marge." Marge: "You just want the last slice of pie."',
  ]),
});

/** Facing value (0 up, 1 right, 2 down, 3 left) from a to b. */
function faceToward(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return 2;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
}

/** Chat window: the middle 8 minutes [8, 16) of every 24-minute cycle. */
export const CHAT_WINDOW_START = 8;
export const CHAT_WINDOW_MINUTES = 8;
export const CHAT_CYCLE_MINUTES = 24;
/**
 * Hail range: 4.1 tiles. That is the Overworld's Forge/Diner plaza gap (~4.24 at the anchors) and
 * the closest point of Gideon's and Marge's strolls (~3.75): wide enough for the afternoon walks
 * to actually pass within earshot, tight enough that they only chat when they genuinely meet.
 */
export const CHAT_RANGE_TILES = 4.1;
/** How close the farmer must stand to overhear a two-person chat line as a toast. */
export const TOWN_CHAT_HEAR_RANGE = 8;

/**
 * Is a two-person chat active right now, and between which townsfolk?
 *
 * @param {object} [state]
 * @param {Array<{ id: string, x: number, y: number, locationKey?: string }>} [state.positions]
 *   townsfolk positions (fractional tile coords); only same-location pairs are considered
 * @param {number} [state.minute=0] absolute minute-of-day
 * @param {number} [state.rangeTiles=4.1] conversation radius
 * @param {number} [state.day=0] day number folded into `windowKey` so each day re-arms the toast
 * @returns {{ pair: string, ids: [string, string], line: string, windowKey: string,
 *            facing: Record<string, number>, x: number, y: number, locationKey: string|null }|null}
 */
export function chatPairAt({ positions = [], minute = 0, rangeTiles = CHAT_RANGE_TILES, day = 0 } = {}) {
  if (!Number.isFinite(minute) || !Array.isArray(positions) || positions.length < 2) return null;
  const cyclePos = ((minute % CHAT_CYCLE_MINUTES) + CHAT_CYCLE_MINUTES) % CHAT_CYCLE_MINUTES;
  if (!(cyclePos >= CHAT_WINDOW_START && cyclePos < CHAT_WINDOW_START + CHAT_WINDOW_MINUTES)) return null;
  const valid = positions
    .filter((p) => p != null && typeof p.id === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const a = valid[i];
      const b = valid[j];
      // Strict location identity: two unknown/null locations may chat with each other (both
      // "here"), but a known location never matches an unknown one.
      if ((a.locationKey ?? null) !== (b.locationKey ?? null)) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > rangeTiles) continue;
      const pair = `${a.id}+${b.id}`;
      const lines = TOWN_CHATS[pair] ?? ['They trade a quiet word and a nod.'];
      const cycle = Math.floor(minute / CHAT_CYCLE_MINUTES);
      const index = ((cycle % lines.length) + lines.length) % lines.length;
      return {
        pair,
        ids: [a.id, b.id],
        line: lines[index],
        windowKey: `${pair}|${cycle}|${day}`,
        facing: { [a.id]: faceToward(a, b), [b.id]: faceToward(b, a) },
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        locationKey: a.locationKey ?? b.locationKey ?? null,
      };
    }
  }
  return null;
}
