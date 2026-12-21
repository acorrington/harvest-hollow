/**
 * fieldNotes.js — M11 (Beacon Story), Q-188: the pure builder behind the Field Notes journal.
 *
 * Field Notes is the player's "what now?" page, opened from the pause menu (Field Notes row) or
 * the N hotkey. Everything it shows is DERIVED from the live save/state bags — no new persisted
 * fields, no save-format change:
 *
 *   - **The Mystery** — one or two lines of the valley's current state, keyed on the lit Beacon
 *     count and the win/ending flags (`progression.ending` is the runtime-only Take-the-Watch
 *     marker; a reloaded watch save reads as Endless).
 *   - **Next Lead** — the headless `nextLead()` (Days 2–5 Beacon recipes) falling back to the
 *     shared `objective()` precedence (win -> epilogue -> Day-1 beat -> pinned errand -> hint).
 *   - **The Three Beacons** — each Beacon's status; an unlit Beacon shows its recipe lead from
 *     `BEACON_LEADS`, a lit one says what its flame holds back.
 *   - **People Met** — every townsfolk with their role and the persisted `met` flag.
 *   - **Recipes & Lessons** — the farmer's known crafting recipes plus the Watchman's persisted
 *     `taught` lessons (mapped to their display labels from TOWNSFOLK.vance.special.recipes).
 *
 * DOM-free and deterministic so the headless suites pin every branch.
 *
 * @module js/progression/fieldNotes
 */
import { TOWNSFOLK, TOWNSFOLK_IDS } from '../npcs/townsfolkData.js';
import { BEACON_LEADS, nextLead, objective as progressionObjective } from './hollowProgression.js';

/** Display names + lit descriptions for the three Beacons, in canonical priority order. */
export const FIELD_NOTE_BEACONS = Object.freeze([
  Object.freeze({
    id: 'homestead',
    name: 'Beacon #1 — Homestead',
    litDetail: 'Burning. Its light holds the yard and the porch dark at bay.',
  }),
  Object.freeze({
    id: 'woods',
    name: 'Beacon #2 — Deep Woods',
    litDetail: 'Burning. The glade mist has pulled back and the deep woods open.',
  }),
  Object.freeze({
    id: 'mine',
    name: 'Beacon #3 — Mine, floor 15',
    litDetail: 'Burning. The valley fog lifts and the Highway Exit stands open.',
  }),
]);

/**
 * Build the Field Notes model from the live bags.
 *
 * @param {object} [state]
 * @param {object|null} [state.progression] `session.state.progression`
 * @param {{ homestead?: boolean, woods?: boolean, mine?: boolean }|null} [state.beacons] `session.state.beacons`
 * @param {number} [state.daysPlayed=1] `session.state.daysPlayed`
 * @param {{ pinnedId?: string|null }|null} [state.errands] `session.state.errands`
 * @param {Record<string, { met?: boolean, taught?: string[] }>|null} [state.npcs] `session.state.npcs`
 * @param {ReadonlyArray<string>} [state.recipes] known crafting recipe names (e.g. `Torch`)
 * @param {string} [state.hint] resting hint passed to `objective()`
 * @returns {{
 *   subtitle: string,
 *   mystery: { heading: string, lines: string[] },
 *   lead: { heading: string, text: string },
 *   beacons: { heading: string, rows: Array<{ id: string, name: string, lit: boolean, detail: string }> },
 *   people: { heading: string, rows: Array<{ id: string, name: string, role: string, met: boolean }>, metCount: number },
 *   recipes: { heading: string, items: string[] },
 * }}
 */
export function buildFieldNotes({
  progression = null,
  beacons = null,
  daysPlayed = 1,
  errands = null,
  npcs = null,
  recipes = [],
  hint = 'Tend the hollow until the next bell.',
} = {}) {
  const p = progression ?? {};
  const bag = {
    homestead: beacons?.homestead === true,
    woods: beacons?.woods === true,
    mine: beacons?.mine === true,
  };
  const litCount = (bag.homestead ? 1 : 0) + (bag.woods ? 1 : 0) + (bag.mine ? 1 : 0);

  // --- The Mystery: one or two lines keyed on Beacon count / ending ---
  const mysteryLines = [];
  if (p.gameWon === true) {
    if (p.ending === 'watch') {
      mysteryLines.push('The road is open, and the watch is yours. Vance drove out at dawn; you kept the lantern lit.');
    } else if (p.endlessMode === true) {
      mysteryLines.push('The road is open, and you chose to stay. The hollow keeps its lights on.');
    } else {
      mysteryLines.push('The road is open. You drove out at dawn, and the valley kept its secrets.');
    }
  } else if (litCount === 3) {
    mysteryLines.push('All three Beacons burn. The highway is open — Vance is waiting at the exit.');
  } else if (litCount === 2) {
    mysteryLines.push('Two flames remember the valley’s shape. The road out is almost awake.');
  } else if (litCount === 1) {
    mysteryLines.push('One flame remembers. The fog pulls back a little — and something out there has noticed.');
  } else {
    mysteryLines.push('The highway is gone and the fog keeps its own hours. Three old Beacons hold the valley on the map.');
  }
  if (p.gameWon !== true && litCount > 0 && litCount < 3) {
    mysteryLines.push('Every flame that wakes thins the fog a little further.');
  }

  // --- Next Lead: the same precedence the HUD/Map objective reads — win/epilogue -> Day-1 beat
  // -> pinned errand -> resting hint (the Beacon recipe lead is that hint on Days 2–5) ---
  const leadHint = nextLead({ progression: p, beacons: bag, daysPlayed }) ?? hint;
  const lead = progressionObjective(p, { daysPlayed, beacons: bag, errands, hint: leadHint }).text;

  // --- The Three Beacons ---
  const beaconRows = FIELD_NOTE_BEACONS.map((spec) => {
    const lit = bag[spec.id] === true;
    return {
      id: spec.id,
      name: spec.name,
      lit,
      detail: lit ? spec.litDetail : BEACON_LEADS[spec.id],
    };
  });

  // --- People Met ---
  const people = TOWNSFOLK_IDS.map((id) => ({
    id,
    name: TOWNSFOLK[id].name,
    role: TOWNSFOLK[id].role,
    met: npcs?.[id]?.met === true,
  }));
  const metCount = people.filter((person) => person.met).length;

  // --- Recipes & Lessons: known crafting recipes + the Watchman's taught lessons ---
  const items = [];
  const add = (label) => {
    if (typeof label === 'string' && label !== '' && !items.includes(label)) items.push(label);
  };
  if (Array.isArray(recipes)) for (const recipe of recipes) add(recipe);
  const taught = Array.isArray(npcs?.vance?.taught) ? npcs.vance.taught : [];
  const lessonDefs = TOWNSFOLK.vance?.shop?.special?.recipes ?? TOWNSFOLK.vance?.special?.recipes ?? [];
  for (const lessonId of taught) {
    const def = lessonDefs.find((entry) => entry.id === lessonId);
    const label = def?.label ?? lessonId;
    // Skip a lesson that only restates a known crafting recipe (e.g. known "Torch" + taught
    // "Torch (5 stone -> 1 torch)"); keep distinct lessons.
    if (items.some((existing) => label === existing || label.startsWith(`${existing} (`))) continue;
    add(label);
  }

  return {
    subtitle: `Day ${Number.isFinite(daysPlayed) ? daysPlayed : 1} · ${litCount} of 3 Beacons lit · ${metCount} of ${people.length} people met`,
    mystery: { heading: 'The Mystery', lines: mysteryLines },
    lead: { heading: 'Next Lead', text: lead },
    beacons: { heading: 'The Three Beacons', rows: beaconRows },
    people: { heading: 'People Met', rows: people, metCount },
    recipes: { heading: 'Recipes & Lessons', items },
  };
}
