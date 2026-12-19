/**
 * hollowStations.js — Milestone 9: the headless state and rules for the Hollow's seven interior
 * stations (one verb per building) and the per-run stations bag the save format v7 persists.
 *
 *   - Greenhouse  — four season-proof, double-speed crop beds (plant a held seed, harvest at night
 *                   rules included via js/crops/harvestGates.js in the shell).
 *   - Old Mill    — four recipes that press crops into oil and stew (MILL_RECIPES).
 *   - Colony House — the hearth's hot meal: once a day, +40 stamina / +25 health.
 *   - Clinic      — the cot: once a day, cures exhaustion and refills stamina (+25 health).
 *   - Church      — the ledger: cycles CHURCH_LEAVES (lore + mechanic hints) per read.
 *   - CabinOne    — the scavenger's cache: a one-time grant of 2 Lantern Oil + 3 Torches.
 *   - CabinTwo    — the outpost bunk: sleep there and wake at the cabin instead of the porch
 *                   (the shell's beginSleep wake landing; no state lives here).
 *
 * Pure and strictly headless: imports only `js/` leaves (item ids, beacon recipes). Crop definitions
 * (CROP_DATA, a shell content table) are passed IN as a lookup argument by the shell so `js/` never
 * imports `games/`. Nothing here touches the DOM, the engine or a session.
 *
 * @module js/world/hollowStations
 */
import {
  ITEM_WOOD,
  ITEM_COPPER_BAR,
  ITEM_LANTERN_OIL,
  ITEM_IRON_BAR,
  ITEM_MOON_BLOOM,
  ITEM_SHADOW_DUST,
  ITEM_GOLD_BAR,
  ITEM_AMBER_OIL,
  ITEM_TURNIP,
  ITEM_GOLDEN_SQUASH,
  ITEM_DINER_STEW,
  ITEM_SUN_FLAX,
  ITEM_AMBER,
  ITEM_WICK_REED,
  ITEM_TORCH,
} from '../npcs/townsfolkData.js';
import { BEACON_RECIPES } from '../lighting/beacons.js';

/** The Greenhouse's four working beds (the lower planter row inside the interior). */
export const GREENHOUSE_PLOT_COUNT = 4;
/** Growth-days a greenhouse bed advances per in-game day (2x the watered field pace). */
export const GREENHOUSE_GROWTH_PER_DAY = 2;

/**
 * The Old Mill's four recipes. Each maps onto one prop in the mill: the millstone, the workbench
 * table, the grain cupboard and the flour sacks. `inputs`/`output` are item id -> count.
 * @type {Readonly<Record<string, { id: string, inputs: Readonly<Record<string, number>>, output: Readonly<Record<string, number>>, label: string }>>}
 */
export const MILL_RECIPES = Object.freeze({
  turnipOil: Object.freeze({
    id: 'turnipOil',
    inputs: Object.freeze({ [ITEM_TURNIP]: 2 }),
    output: Object.freeze({ [ITEM_LANTERN_OIL]: 1 }),
    label: '2 Turnips into 1 Lantern Oil',
  }),
  squashStew: Object.freeze({
    id: 'squashStew',
    inputs: Object.freeze({ [ITEM_GOLDEN_SQUASH]: 1, [ITEM_TURNIP]: 1 }),
    output: Object.freeze({ [ITEM_DINER_STEW]: 1 }),
    label: '1 Golden Squash + 1 Turnip into 1 Diner Stew',
  }),
  wickOil: Object.freeze({
    id: 'wickOil',
    inputs: Object.freeze({ [ITEM_WICK_REED]: 2 }),
    output: Object.freeze({ [ITEM_LANTERN_OIL]: 2 }),
    label: '2 Wick-Reed into 2 Lantern Oil',
  }),
  amberOil: Object.freeze({
    id: 'amberOil',
    inputs: Object.freeze({ [ITEM_AMBER]: 1, [ITEM_SUN_FLAX]: 1 }),
    output: Object.freeze({ [ITEM_AMBER_OIL]: 1 }),
    label: '1 Raw Amber + 1 Sun-Flax into 1 Amber Oil',
  }),
});

/** The mill recipe ids in station order (millstone, workbench, cupboard, sacks). */
export const MILL_RECIPE_IDS = Object.freeze(['turnipOil', 'squashStew', 'wickOil', 'amberOil']);

/** The Colony House hearth's once-a-day meal. */
export const COLONY_MEAL = Object.freeze({ stamina: 40, health: 25 });

/** The Clinic cot's once-a-day recovery (health on top of the full stamina + exhaustion cure). */
export const CLINIC_REST = Object.freeze({ health: 25 });

/** The first cabin's one-time scavenger cache. */
export const CABIN_CACHE_GRANTS = Object.freeze({ [ITEM_LANTERN_OIL]: 2, [ITEM_TORCH]: 3 });

/** Display names for the beacon-recipe items the Church ledger reads out (no shell catalog in js/). */
const ITEM_LABELS = Object.freeze({
  [ITEM_WOOD]: 'Wood',
  [ITEM_COPPER_BAR]: 'Copper Bars',
  [ITEM_LANTERN_OIL]: 'Lantern Oil',
  [ITEM_IRON_BAR]: 'Iron Bars',
  [ITEM_MOON_BLOOM]: 'Moon-Blooms',
  [ITEM_SHADOW_DUST]: 'Shadow Dust',
  [ITEM_GOLD_BAR]: 'Gold Bars',
  [ITEM_AMBER_OIL]: 'Amber Oil',
});

/** One beacon's recipe as a readable "20 Wood, 5 Copper Bars" clause — built from BEACON_RECIPES. */
function beaconNeed(id) {
  const recipe = BEACON_RECIPES[id];
  return Object.entries(recipe.inputs).map(([qid, n]) => `${n} ${ITEM_LABELS[qid] ?? qid}`).join(', ');
}

/**
 * The Church ledger's leaves, in reading order. Each read shows the next leaf and wraps around.
 * The recipe numbers are read off BEACON_RECIPES at module load so they can never drift.
 * @type {ReadonlyArray<string>}
 */
export const CHURCH_LEAVES = Object.freeze([
  `The first leaf: "Beacon #1 waits at the Homestead yard — ${beaconNeed('homestead')}."`,
  `The second leaf: "Beacon #2 sits in the Deep Woods glade — ${beaconNeed('woods')}. Its Moon-Blooms open only after dark."`,
  `The third leaf: "Beacon #3's brazier rests on the Mine's fifteenth floor — ${beaconNeed('mine')}."`,
  'The fourth leaf: "Shadow Dust falls from The Hollowed. Carry a warded blade into the dark, and strike while it kneels."',
  'The fifth leaf: "The Old Mill presses your harvest: turnips into oil, squash and turnip into stew, Wick-Reed into oil, amber and flax into Amber Oil."',
  'The sixth leaf: "The Greenhouse beds ignore the seasons and grow at twice the field pace. At 5:30 the bell warns every soul: doors lock at six."',
  'The last leaf: "The Fallen Tree does not stay fallen. The fog walks you back to the north road until all three beacons burn."',
]);

/**
 * A fresh stations bag: nothing discovered, empty beds, no station used today, no cache claimed.
 * @returns {{ discovered: string[], greenhouse: Array<{ seed: string, growth: number }|null>, clinicDay: number, colonyDay: number, churchReads: number, cabinCacheClaimed: boolean }}
 */
export function createStationsState() {
  return {
    discovered: [],
    greenhouse: [null, null, null, null],
    clinicDay: -1,
    colonyDay: -1,
    churchReads: 0,
    cabinCacheClaimed: false,
  };
}

/**
 * Coerce any saved or hand-built value into a clean stations bag (never throws; unknown junk
 * degrades to the fresh default field by field).
 * @param {any} raw
 * @returns {ReturnType<typeof createStationsState>}
 */
export function sanitizeStations(raw) {
  const fresh = createStationsState();
  if (raw == null || typeof raw !== 'object') return fresh;
  const out = fresh;
  if (Array.isArray(raw.discovered)) {
    const seen = new Set();
    for (const id of raw.discovered) {
      if (typeof id === 'string' && !seen.has(id)) {
        seen.add(id);
        out.discovered.push(id);
      }
    }
  }
  if (Array.isArray(raw.greenhouse)) {
    for (let i = 0; i < GREENHOUSE_PLOT_COUNT; i++) {
      const plot = raw.greenhouse[i];
      if (plot == null || typeof plot !== 'object') continue;
      if (typeof plot.seed !== 'string' || plot.seed === '') continue;
      const growth = typeof plot.growth === 'number' && Number.isFinite(plot.growth) && plot.growth >= 0
        ? Math.floor(plot.growth)
        : 0;
      out.greenhouse[i] = { seed: plot.seed, growth };
    }
  }
  out.clinicDay = Number.isInteger(raw.clinicDay) && raw.clinicDay >= -1 ? raw.clinicDay : -1;
  out.colonyDay = Number.isInteger(raw.colonyDay) && raw.colonyDay >= -1 ? raw.colonyDay : -1;
  out.churchReads = Number.isInteger(raw.churchReads) && raw.churchReads >= 0 ? raw.churchReads : 0;
  out.cabinCacheClaimed = raw.cabinCacheClaimed === true;
  return out;
}

// ---------------------------------------------------------------------------
// Greenhouse
// ---------------------------------------------------------------------------

/**
 * Sum of a crop's phase days — the growth-days a bed needs to reach maturity.
 * @param {{ daysInPhase?: number[] }|null|undefined} cropDef a CROP_DATA row
 * @returns {number} 0 when the definition is missing
 */
export function cropTotalDays(cropDef) {
  if (cropDef == null || !Array.isArray(cropDef.daysInPhase)) return 0;
  return cropDef.daysInPhase.reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

/**
 * Plant a seed in an empty greenhouse bed. Pure validation; mutates the stations bag on success.
 * @param {ReturnType<typeof createStationsState>} stations
 * @param {number} plot 0..GREENHOUSE_PLOT_COUNT-1
 * @param {string} seedId a CROP_DATA key (the seed item id's bare digits, e.g. '951')
 * @param {Record<string, object>} cropLookup CROP_DATA-style lookup passed by the shell
 * @returns {{ ok: boolean, reason?: string }}
 */
export function greenhousePlant(stations, plot, seedId, cropLookup) {
  if (!Number.isInteger(plot) || plot < 0 || plot >= GREENHOUSE_PLOT_COUNT) return { ok: false, reason: 'plot' };
  if (stations.greenhouse[plot] != null) return { ok: false, reason: 'occupied' };
  const cropDef = cropLookup?.[seedId];
  if (cropDef == null || !Array.isArray(cropDef.daysInPhase)) return { ok: false, reason: 'seed' };
  stations.greenhouse[plot] = { seed: String(seedId), growth: 0 };
  return { ok: true };
}

/**
 * The greenhouse bed's maturity answer: growth-days banked vs the crop's phase-day total (the
 * beds ignore season, water and weather — that is the station's whole point).
 * @param {{ seed: string, growth: number }|null} plot
 * @param {Record<string, object>} cropLookup
 * @returns {{ mature: boolean, cropDef: object|null, needed: number, growth: number }}
 */
export function greenhousePlotState(plot, cropLookup) {
  const cropDef = plot != null ? (cropLookup?.[plot.seed] ?? null) : null;
  if (plot == null || cropDef == null) return { mature: false, cropDef: null, needed: 0, growth: 0 };
  const needed = cropTotalDays(cropDef);
  const growth = plot.growth ?? 0;
  return { mature: needed > 0 && growth >= needed, cropDef, needed, growth };
}

/**
 * Advance every planted bed by GREENHOUSE_GROWTH_PER_DAY growth-days (called from ADVANCE_DAY).
 * Growth is capped at the crop's total so the bag stays tidy.
 * @param {ReturnType<typeof createStationsState>} stations
 * @param {Record<string, object>} cropLookup
 * @returns {number} how many beds advanced
 */
export function greenhouseAdvanceDay(stations, cropLookup) {
  let advanced = 0;
  for (let i = 0; i < GREENHOUSE_PLOT_COUNT; i++) {
    const plot = stations.greenhouse[i];
    if (plot == null) continue;
    const cropDef = cropLookup?.[plot.seed];
    if (cropDef == null) continue;
    const needed = cropTotalDays(cropDef);
    const next = (plot.growth ?? 0) + GREENHOUSE_GROWTH_PER_DAY;
    plot.growth = needed > 0 ? Math.min(needed, next) : next;
    advanced++;
  }
  return advanced;
}

/**
 * Harvest a mature greenhouse bed: clears it and answers the produce's harvest item id (a number
 * in CROP_DATA — the catalog's qualified id is `(O)<harvestItemId>`). The shell checks inventory
 * room and the night-harvest gate (js/crops/harvestGates.js) BEFORE calling this.
 * @param {ReturnType<typeof createStationsState>} stations
 * @param {number} plot
 * @param {Record<string, object>} cropLookup
 * @returns {{ ok: boolean, reason?: string, itemId?: string, seedId?: string }}
 */
export function greenhouseHarvest(stations, plot, cropLookup) {
  if (!Number.isInteger(plot) || plot < 0 || plot >= GREENHOUSE_PLOT_COUNT) return { ok: false, reason: 'plot' };
  const cell = stations.greenhouse[plot];
  const state = greenhousePlotState(cell, cropLookup);
  if (!state.mature) return { ok: false, reason: 'not-mature' };
  const produce = state.cropDef.harvestItemId;
  if (produce == null) return { ok: false, reason: 'no-produce' };
  stations.greenhouse[plot] = null;
  return { ok: true, itemId: `(O)${produce}`, seedId: cell.seed };
}

// ---------------------------------------------------------------------------
// Old Mill
// ---------------------------------------------------------------------------

/**
 * Quote one mill recipe against the carried counts. Pure: answers what is missing and whether the
 * inputs are all affordable.
 * @param {string} recipeId one of MILL_RECIPE_IDS
 * @param {(itemId: string) => number} countOf carried count of a qualified item id
 * @returns {{ ok: boolean, recipe: object|null, missing: Array<{ itemId: string, need: number, have: number }> }}
 */
export function millQuote(recipeId, countOf) {
  const recipe = MILL_RECIPES[recipeId] ?? null;
  if (recipe == null) return { ok: false, recipe: null, missing: [] };
  const missing = [];
  for (const [itemId, need] of Object.entries(recipe.inputs)) {
    const have = typeof countOf === 'function' ? countOf(itemId) : 0;
    if (have < need) missing.push({ itemId, need, have });
  }
  return { ok: missing.length === 0, recipe, missing };
}

// ---------------------------------------------------------------------------
// Colony House, Clinic, Church, CabinOne
// ---------------------------------------------------------------------------

/** Has the Colony House hearth already fed the farmer today? */
export function colonyAvailable(stations, daysPlayed) {
  return stations.colonyDay !== daysPlayed;
}

/** Mark today's Colony House meal as eaten. */
export function colonyEat(stations, daysPlayed) {
  if (!colonyAvailable(stations, daysPlayed)) return false;
  stations.colonyDay = daysPlayed;
  return true;
}

/** Has the Clinic cot already been used today? */
export function clinicAvailable(stations, daysPlayed) {
  return stations.clinicDay !== daysPlayed;
}

/** Mark today's Clinic recovery as used. */
export function clinicRest(stations, daysPlayed) {
  if (!clinicAvailable(stations, daysPlayed)) return false;
  stations.clinicDay = daysPlayed;
  return true;
}

/**
 * Read the next Church ledger leaf: answers the leaf at the current cursor and advances the
 * read count (wraps around forever). Mutates `churchReads`.
 * @param {ReturnType<typeof createStationsState>} stations
 * @returns {{ index: number, total: number, leaf: string }}
 */
export function churchNextLeaf(stations) {
  const total = CHURCH_LEAVES.length;
  const index = ((stations.churchReads % total) + total) % total;
  stations.churchReads += 1;
  return { index, total, leaf: CHURCH_LEAVES[index] };
}

/**
 * Claim the first cabin's one-time scavenger cache. The shell checks inventory room for
 * CABIN_CACHE_GRANTS BEFORE calling this, so a full pack never loses the cache.
 * @param {ReturnType<typeof createStationsState>} stations
 * @returns {boolean} true when this call claimed it (false when already claimed)
 */
export function claimCabinCache(stations) {
  if (stations.cabinCacheClaimed === true) return false;
  stations.cabinCacheClaimed = true;
  return true;
}
