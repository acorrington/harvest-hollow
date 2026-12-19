/**
 * Consumables.js — the headless effects of Harvest Hollow's eatable and pourable items: what a
 * Turnip, a Diner Stew, a Hearty Pie, a Dusk Tonic, a Lantern Oil and an Amber Oil actually do when
 * the farmer uses one from the hotbar (`Space`/click) or from the backpack (`C`/`I`). Pure arithmetic
 * over the farmer's stamina/health and the lantern's fuel bag — no DOM, no engine, no session — so
 * the headless suites pin every number.
 *
 * Two kinds of consumable:
 *
 *   food  restores stamina and (some) health, and the Dusk Tonic adds a brief speed boost. Applied
 *         straight to the {@link import('../characters/Farmer.js').Farmer}'s `stamina`/`health`,
 *         clamped at their maxima — eating past full simply tops the bar off, the source's own rule.
 *   fuel  tops the lantern's fuel bag back up. The shell applies {@link fuelGain} to
 *         `session.state.night.lantern` (capped at {@link import('../lighting/Lantern.js').
 *         LANTERN_MAX_FUEL}); this module only answers the gain, because the lantern bag lives on the
 *         session, not the farmer.
 *
 * The item ids are the catalog's qualified ids; the Milestone-3 food ids (`(O)950`+) are demo choices
 * pinned in `references/quirks.md`. Lantern oil reuses the lantern's own {@link
 * import('../lighting/Lantern.js').OIL_REFILL} so the two can never drift.
 *
 * Nothing here consumes the item — the caller removes one stack after the effect lands, so a failed
 * use (nothing to consume) never eats the item for nothing.
 *
 * @module js/items/Consumables
 */
import { LANTERN_MAX_FUEL, OIL_REFILL } from '../lighting/Lantern.js';
import {
  ITEM_TURNIP,
  ITEM_DINER_STEW,
  ITEM_HEARTY_PIE,
  ITEM_DUSK_TONIC,
  ITEM_LANTERN_OIL,
  ITEM_AMBER_OIL,
  ITEM_GHOST_CAP,
  ITEM_EMBER_BEET,
} from '../npcs/townsfolkData.js';

/**
 * The consumable table: qualified item id -> its effect. `kind` is `'food'` or `'fuel'`; the numbers
 * are this demo's content choices (the spec's own figures), except lantern oil, which reuses the
 * lantern's {@link OIL_REFILL}.
 * @type {Readonly<Record<string, { name: string, kind: 'food'|'fuel', stamina?: number, health?: number, speedBoostMinutes?: number, fuelGain?: number }>>}
 */
export const CONSUMABLES = Object.freeze({
  [ITEM_TURNIP]: Object.freeze({ name: 'Turnip', kind: 'food', stamina: 15 }),
  [ITEM_DINER_STEW]: Object.freeze({ name: 'Diner Stew', kind: 'food', stamina: 40, health: 30 }),
  [ITEM_HEARTY_PIE]: Object.freeze({ name: 'Hearty Pie', kind: 'food', stamina: 90, health: 75 }),
  [ITEM_DUSK_TONIC]: Object.freeze({ name: 'Dusk Tonic', kind: 'food', stamina: 60, speedBoostMinutes: 30 }),
  // Milestone 5: the Ghost-cap's sink is its strong sell price plus this restoration — no recipe
  // wiring (the user's locked decision). Night forage from the Deep Woods clearings.
  [ITEM_GHOST_CAP]: Object.freeze({ name: 'Ghost-Cap', kind: 'food', stamina: 30, health: 20 }),
  [ITEM_LANTERN_OIL]: Object.freeze({ name: 'Lantern Oil', kind: 'fuel', fuelGain: OIL_REFILL }),
  [ITEM_AMBER_OIL]: Object.freeze({ name: 'Amber Oil', kind: 'fuel', fuelGain: LANTERN_MAX_FUEL }), // a full top-up — the premium oil
  // Milestone 9: the Ember-Beet harvest — the mine-dive ration (+45 stamina / +10 health; no other
  // crop comes close, which is its niche beside Golden Squash's cash price).
  [ITEM_EMBER_BEET]: Object.freeze({ name: 'Ember-Beet', kind: 'food', stamina: 45, health: 10 }),
});

/**
 * The consumable effect for an item id, or `null` if the item is not consumable.
 * @param {string} itemId a qualified item id
 * @returns {object|null} the {@link CONSUMABLES} entry, or null
 */
export function consumableEffect(itemId) {
  return CONSUMABLES[itemId] ?? null;
}

/**
 * Is this item a consumable (food or fuel)? The hotbar's use action and the backpack's Use button both
 * gate on this.
 * @param {string} itemId a qualified item id
 * @returns {boolean}
 */
export function isConsumable(itemId) {
  return CONSUMABLES[itemId] != null;
}

/**
 * The fuel a fuel-consumable pours into the lantern bag. The shell adds this to
 * `session.state.night.lantern.fuel` and caps it at {@link LANTERN_MAX_FUEL}. Answers 0 for a non-fuel
 * item, so a caller can add it unconditionally.
 * @param {string} itemId a qualified item id
 * @returns {number} the fuel gain (0 for food or unknown items)
 */
export function fuelGain(itemId) {
  return CONSUMABLES[itemId]?.fuelGain ?? 0;
}

/**
 * Apply a food consumable to the farmer: stamina and health restored, clamped at their maxima, and the
 * Dusk Tonic's speed boost noted. Mutates the farmer's `stamina`/`health`; answers what actually landed
 * so the shell can toast it. Eating a non-food item is a no-op (`ok: false`).
 *
 * The speed boost is recorded as `speedBoostMinutes` on the answer — the shell owns the timer that
 * decays it against the clock, so this module stays clock-free.
 *
 * @param {object} farmer the {@link import('../characters/Farmer.js').Farmer} (reads/writes `stamina`, `health`, `maxStamina`, `maxHealth`)
 * @param {string} itemId a qualified food item id
 * @returns {{ ok: boolean, staminaGained: number, healthGained: number, speedBoostMinutes: number, name: string }}
 *   what the meal actually restored (a topped-off bar gains less than the table says)
 */
export function applyFood(farmer, itemId) {
  const effect = CONSUMABLES[itemId];
  if (effect == null || effect.kind !== 'food') {
    return { ok: false, staminaGained: 0, healthGained: 0, speedBoostMinutes: 0, name: effect?.name ?? itemId };
  }
  const staminaBefore = farmer.stamina;
  const healthBefore = farmer.health;
  farmer.stamina = Math.min(farmer.maxStamina, farmer.stamina + (effect.stamina ?? 0));
  farmer.health = Math.min(farmer.maxHealth, farmer.health + (effect.health ?? 0));
  return {
    ok: true,
    staminaGained: farmer.stamina - staminaBefore,
    healthGained: farmer.health - healthBefore,
    speedBoostMinutes: effect.speedBoostMinutes ?? 0,
    name: effect.name,
  };
}