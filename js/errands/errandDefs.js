/**
 * errandDefs.js — Harvest Hollow's town errands as pure content data: the four jobs pinned to
 * Marge's notice board, their inputs, their rewards, and the perk each one unlocks. The headless half
 * of the notice board — `ErrandManager.js` runs the completion logic over this table, and the shell
 * owns only the board overlay that presents it.
 *
 * The four errands (the spec's own):
 *
 *   firstLight         10 wood                      -> 50g + 2 torches
 *   roadsideLamps      20 wood + 3 lantern oil      -> 3 permanent streetlamps, Homestead <-> Crossroads
 *   lateNightKitchen   4 turnips + 2 golden squash  -> the Diner stays open an hour past the bell (to 7 PM)
 *   reinforcedWatch    5 copper bars + 3 shadow dust-> the pass-out penalty halves (5% of gold, max 50g, 1 item)
 *
 * A reward is `{ gold, items }` (item id -> stack) plus an optional `perk` id the shell reads to seed
 * streetlamps, extend the Diner's lock-out, or soften the pass-out penalty. `roadsideLamps` carries
 * the lamp positions itself, so the shell seeds them straight from the table.
 *
 * Nothing here touches the DOM, the engine or the session.
 *
 * @module js/errands/errandDefs
 */
import {
  ITEM_WOOD,
  ITEM_TORCH,
  ITEM_LANTERN_OIL,
  ITEM_TURNIP,
  ITEM_GOLDEN_SQUASH,
  ITEM_COPPER_BAR,
  ITEM_SHADOW_DUST,
} from '../npcs/townsfolkData.js';
// Milestone 8: the Roadside Lamps perk's three streetlamps live on the unified overworld — their
// coordinates come from the overworld's own coordinate table (js/world/overworld.js).
import { OVERWORLD_ERRAND_LIGHTS, OVERWORLD_PERK_LIGHTS } from '../world/overworld.js';

/**
 * The four errands, keyed by id and listed in board order. Each is frozen:
 * `{ id, name, description, inputs, rewards: { gold, items }, perk, perkLights? }`.
 * @type {Readonly<Record<string, object>>}
 */
export const ERRANDS = Object.freeze({
  firstLight: Object.freeze({
    id: 'firstLight',
    name: 'First Light',
    description: 'Haul 10 wood to the crossroads. Marge will pay in gold and a pair of torches.',
    inputs: Object.freeze({ [ITEM_WOOD]: 10 }),
    rewards: Object.freeze({ gold: 50, items: Object.freeze({ [ITEM_TORCH]: 2 }) }),
    perk: null,
    // M12 (Q-189): a small permanent lantern on the Crossroads west gate — a visible thank-you.
    perkLights: OVERWORLD_ERRAND_LIGHTS.firstLight,
  }),
  roadsideLamps: Object.freeze({
    id: 'roadsideLamps',
    name: 'Roadside Lamps',
    description: '20 wood and 3 lantern oil. Three permanent lamps, lit from the farm gate to the crossroads.',
    inputs: Object.freeze({ [ITEM_WOOD]: 20, [ITEM_LANTERN_OIL]: 3 }),
    rewards: Object.freeze({ gold: 0, items: Object.freeze({}) }),
    perk: 'roadsideLamps',
    // The three permanent streetlamps the perk seeds into the light registry (absolute-tier safety,
    // the town lamp's 7.0 radius). Positions are the overworld table's own (Milestone 8: the old
    // Homestead/Crossroads pair on the highway, translated onto the unified Overworld).
    perkLights: OVERWORLD_PERK_LIGHTS,
  }),
  lateNightKitchen: Object.freeze({
    id: 'lateNightKitchen',
    name: 'Late-Night Kitchen',
    description: '4 turnips and 2 golden squash. Marge keeps the Diner\'s door open an hour past the bell.',
    inputs: Object.freeze({ [ITEM_TURNIP]: 4, [ITEM_GOLDEN_SQUASH]: 2 }),
    rewards: Object.freeze({ gold: 0, items: Object.freeze({}) }),
    perk: 'lateNightKitchen',
    // M12 (Q-189): the Diner's doorway lamp stays lit as the visible sign of the late kitchen.
    perkLights: OVERWORLD_ERRAND_LIGHTS.lateNightKitchen,
  }),
  reinforcedWatch: Object.freeze({
    id: 'reinforcedWatch',
    name: 'Reinforced Watch',
    description: '5 copper bars and 3 shadow dust. Vance reinforces the watch: a hard pass-out costs far less.',
    inputs: Object.freeze({ [ITEM_COPPER_BAR]: 5, [ITEM_SHADOW_DUST]: 3 }),
    rewards: Object.freeze({ gold: 0, items: Object.freeze({}) }),
    perk: 'reinforcedWatch',
    // M12 (Q-189): a watch-lantern on the Watchtower steps marks the reinforced watch.
    perkLights: OVERWORLD_ERRAND_LIGHTS.reinforcedWatch,
  }),
});

/** The errand ids, in board order. @type {ReadonlyArray<string>} */
export const ERRAND_IDS = Object.freeze(['firstLight', 'roadsideLamps', 'lateNightKitchen', 'reinforcedWatch']);

/**
 * The pass-out penalty with and without the Reinforced Watch perk. Milestone 4 finalizes the base
 * figures Milestone 2 deferred here as provisional: the Cozy Fail State spec loses 10% of gold
 * capped at 100g plus two items, and the Reinforced Watch perk halves every axis exactly — rate
 * 10% -> 5%, cap 100g -> 50g, items 2 -> 1. The cap is what keeps a faint from becoming a wealth
 * tax on a rich farmer (a 50,000g farmer loses 100g, not 5,000g); the exact halving is what makes
 * the perk a clean 2x below the cap on every axis at once. Pinned in `docs/quirks.md`.
 * @type {{ baseGoldFraction: number, baseGoldCap: number, baseItemLoss: number, reinforcedGoldFraction: number, reinforcedGoldCap: number, reinforcedItemLoss: number }}
 */
export const PASS_OUT_PENALTY = Object.freeze({
  baseGoldFraction: 0.10, // 10% of gold …
  baseGoldCap: 100, // …capped at 100g (M4 spec: "10% Gold (max 100g)")
  baseItemLoss: 2, // …plus two items
  reinforcedGoldFraction: 0.05, // the perk halves it: 5% of gold
  reinforcedGoldCap: 50, // …capped at 50g
  reinforcedItemLoss: 1, // …and one item
});