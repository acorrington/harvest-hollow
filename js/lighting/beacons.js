/**
 * beacons.js — Milestone 5's three Beacons as headless content and rules: the relight recipes, the
 * atomic in-person relight, and the effect derivations the shell's spawn plan, fog rebuilds and
 * lantern refills read. No DOM, no engine, no session — the shell owns the interaction (standing
 * at the beacon, the have/need display, the inventory deduction) and calls in.
 *
 * The three beacons (the spec's own):
 *
 *   homestead  Beacon #1, south of the Homestead field — 20 wood + 5 copper bars + 5 lantern oil.
 *              Effect: the yard is SECURE — Blight-Crawlers are excluded from the Homestead raid
 *              (spec-literal: ONLY the crawlers; Wisp-Lures and the Hollowed may still raid).
 *   woods      Beacon #2, the Deep Woods glade — 30 wood + 5 iron bars + 5 moon-blooms + 5 shadow
 *              dust. Effect: the fog pushes back — the shell rebuilds the Deep Woods in place and
 *              unlocks the deeper foraging.
 *   mine       Beacon #3, the Mine F15 finale chamber — 5 gold bars + 5 amber oil + 5 moon-blooms
 *              (and the F15 guardians defeated). Effect: the valley fog lifts, the outdoor night
 *              monster spawns stop, and the Highway Exit opens.
 *
 * The relight is ATOMIC and in-person: {@link relightBeacon} checks the recipe against a count
 * function, and only when every input is present does it flip the flag AND hand the shell the
 * consumption report — a failed check consumes nothing and flips nothing. The shell's `take`
 * callback removes the stacks from the farmer's inventory; this module never touches an inventory
 * of its own.
 *
 * The lantern-refill rule (Q-3): a lit beacon refills the lantern for free; an UNLIT beacon never
 * does — {@link canRefillLantern} answers off the same flag. The radius rule (Q-3) is the spawn
 * plan's job (`js/monsters/nightSpawnPlan.js` excludes tiles by beacon flag, never by inflating a
 * light radius), so no radius lives here.
 *
 * The recipe numbers are demo content pinned in `references/quirks.md` (Q-163 band); the item ids
 * are the catalog's qualified ids, shared with `js/npcs/townsfolkData.js` so the tables cannot
 * drift.
 *
 * @module js/lighting/beacons
 */
import {
  ITEM_WOOD,
  ITEM_COPPER_BAR,
  ITEM_IRON_BAR,
  ITEM_GOLD_BAR,
  ITEM_LANTERN_OIL,
  ITEM_AMBER_OIL,
  ITEM_MOON_BLOOM,
  ITEM_SHADOW_DUST,
} from '../npcs/townsfolkData.js';

/** The three beacon ids, in story order. @type {ReadonlyArray<'homestead'|'woods'|'mine'>} */
export const BEACON_IDS = Object.freeze(['homestead', 'woods', 'mine']);

/**
 * The relight recipes, keyed by beacon id: `inputs` is item id -> count. The shell renders the
 * have/need lines off this table (its own name lookup), so no display strings live here.
 * @type {Readonly<Record<string, { id: string, label: string, inputs: Readonly<Record<string, number>> }>>}
 */
export const BEACON_RECIPES = Object.freeze({
  homestead: Object.freeze({
    id: 'homestead',
    label: 'Beacon #1 — The Homestead Yard',
    inputs: Object.freeze({ [ITEM_WOOD]: 20, [ITEM_COPPER_BAR]: 5, [ITEM_LANTERN_OIL]: 5 }),
  }),
  woods: Object.freeze({
    id: 'woods',
    label: 'Beacon #2 — The Deep Woods Glade',
    inputs: Object.freeze({ [ITEM_WOOD]: 30, [ITEM_IRON_BAR]: 5, [ITEM_MOON_BLOOM]: 5, [ITEM_SHADOW_DUST]: 5 }),
  }),
  mine: Object.freeze({
    id: 'mine',
    label: 'Beacon #3 — The Mine F15 Brazier',
    inputs: Object.freeze({ [ITEM_GOLD_BAR]: 5, [ITEM_AMBER_OIL]: 5, [ITEM_MOON_BLOOM]: 5 }),
  }),
});

/**
 * A fresh beacon bag for a new run: all three dark. Serializer v5 persists it; a v4 payload
 * migrates to exactly this shape (Q-5 — the old save's world simply had no beacon state).
 * @returns {{ homestead: boolean, woods: boolean, mine: boolean }}
 */
export function createBeaconState() {
  return { homestead: false, woods: false, mine: false };
}

/**
 * Is this beacon lit? Unknown ids answer false (a corrupt payload never relights anything).
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} beacons
 * @param {string} id a {@link BEACON_IDS} member
 * @returns {boolean}
 */
export function isBeaconLit(beacons, id) {
  return beacons?.[id] === true;
}

/**
 * The relight check: what the player has vs what the recipe needs. Pure — the shell renders the
 * have/need display and the "missing" list off this answer.
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} beacons
 * @param {string} id a {@link BEACON_IDS} member
 * @param {(itemId: string) => number} countOf an inventory count function (qualified item id -> stacks)
 * @returns {{
 *   ok: boolean, reason: 'unknown-beacon'|'already-lit'|'missing-materials'|null,
 *   have: Record<string, number>, need: Record<string, number>
 * }}
 */
export function checkBeaconRecipe(beacons, id, countOf) {
  const recipe = BEACON_RECIPES[id];
  if (recipe == null) return { ok: false, reason: 'unknown-beacon', have: {}, need: {} };
  if (isBeaconLit(beacons, id)) return { ok: false, reason: 'already-lit', have: {}, need: {} };
  const have = {};
  const missing = [];
  for (const [itemId, count] of Object.entries(recipe.inputs)) {
    have[itemId] = Math.max(0, countOf(itemId));
    if (have[itemId] < count) missing.push(itemId);
  }
  return { ok: missing.length === 0, reason: missing.length === 0 ? null : 'missing-materials', have, need: { ...recipe.inputs } };
}

/**
 * The atomic in-person relight. Checks the recipe through {@link checkBeaconRecipe}; when every
 * input is present, flips the beacon lit AND returns the consumption report the shell applies to
 * the farmer's inventory via `take`. When the check fails NOTHING changes — the flag stays dark
 * and no stacks are taken (a half-relit beacon is not a thing).
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} beacons the live bag (mutated on success)
 * @param {string} id a {@link BEACON_IDS} member
 * @param {(itemId: string) => number} countOf the inventory count function
 * @param {(itemId: string, count: number) => void} [take] removes `count` stacks of `itemId`; required for a successful relight
 * @returns {{ ok: boolean, reason: string|null, consumed: Record<string, number> }}
 */
export function relightBeacon(beacons, id, countOf, take) {
  const check = checkBeaconRecipe(beacons, id, countOf);
  if (!check.ok) return { ok: false, reason: check.reason, consumed: {} };
  if (typeof take !== 'function') return { ok: false, reason: 'no-inventory', consumed: {} };
  for (const [itemId, count] of Object.entries(BEACON_RECIPES[id].inputs)) take(itemId, count);
  beacons[id] = true;
  return { ok: true, reason: null, consumed: { ...BEACON_RECIPES[id].inputs } };
}

/**
 * The derived effects of the lit set — the shell's single read for the spawn plan, the fog
 * rebuilds and the Highway Exit. Derived, never stored: the bag's three booleans are the whole
 * save truth.
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} beacons
 * @returns {{
 *   crawlersSuppressedAtHomestead: boolean, woodsFogCleared: boolean,
 *   highwayOpen: boolean, outdoorRaidsSuppressed: boolean
 * }}
 */
export function beaconEffects(beacons) {
  return {
    crawlersSuppressedAtHomestead: isBeaconLit(beacons, 'homestead'),
    woodsFogCleared: isBeaconLit(beacons, 'woods'),
    highwayOpen: isBeaconLit(beacons, 'mine'),
    outdoorRaidsSuppressed: isBeaconLit(beacons, 'mine'),
  };
}

/**
 * The lantern-refill gate (Q-3): only a LIT beacon's warmth refills the lantern for free. An
 * unlit beacon is cold stone — the shell's interaction answers with its own "no flame here" line.
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }} beacons
 * @param {string} id a {@link BEACON_IDS} member
 * @returns {boolean}
 */
export function canRefillLantern(beacons, id) {
  return isBeaconLit(beacons, id);
}