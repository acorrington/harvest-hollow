/**
 * swordForge.js — the Milestone-4 forging ladder, headless (Chunk 5 Part C).
 *
 * Gideon's counter (the shell's `ShopOverlay`, KeyB) offers two sword upgrades above the demo's
 * starting Rusty Sword. The whole table and both transactions live here so the headless suite pins
 * them without a DOM; the overlay only renders the read and calls the spend.
 *
 * The ladder (the task's pinned recipe, Q-147 in `docs/quirks.md`):
 *
 *   - **Rusty Sword → Steel Sword** — 400g + 5x Iron Bar (`(O)335`).
 *   - **Steel Sword → Warded Sword** — 500g + 3x Gold Bar (`(O)336`) + 3x Shadow Dust (`(O)958`)
 *     + 2x Moon-Bloom (`(O)959`). The "Steel Sword" the spec lists as an ingredient IS the held
 *     weapon: the `from: 'steel'` tier gate below is that requirement, and the in-place swap
 *     retires the old blade rather than consuming a catalog item (swords are not catalog items —
 *     they live in hotbar slot 5 as `MeleeWeapon` instances, `Player.restockStartGear`).
 *
 * What this layer does NOT do:
 *   - the two-day forge queue. The tool upgrades (`ShopOverlay.purchaseUpgrade`) park a tool at
 *     Clint's for two days; the spec gives the sword ladder **no** queue — the swap is immediate,
 *     so there is no `toolBeingUpgraded`-style gate here and the sword row is never blocked by a
 *     tool already at the forge.
 *   - naming. The headless module never reaches into the shell's `DROP_CATALOG`; shortfalls come
 *     back as `{ itemId, need, have }` and the overlay turns them into words via its `itemName`.
 *   - the wallet's `totalMoneyEarned`. The spend goes through the `money` setter, which only bumps
 *     that tally on a raise (Farmer.js), so a forge purchase never inflates the lifetime total.
 *
 * The transaction is all-or-nothing by construction: {@link canForgeUpgrade} answers `ok` only when
 * the gold AND every input are present, and {@link executeForgeUpgrade} re-reads that gate before
 * it touches anything — so once the spend starts it cannot fail halfway (gold is gated, and the
 * material consumption is `consumeAll`'s check-then-consume, which never leaves a half-spent pack).
 *
 * @module js/tools/swordForge
 */

import { createSword } from './swordTiers.js';
import { consumeAll, countStacks } from '../items/InventoryOps.js';

/**
 * The weapon slot in the unified inventory — `TOOL_ORDER.indexOf('sword')`. The shell's constants
 * are unreachable from `js/` (the same wall {@link ../monsters/cozyFail.js}'s `toolSlotCount`
 * parameter sidesteps), so the index is pinned here: the demo carries exactly one sword slot and it
 * is slot 5, so a parameter would add ceremony without a second shape to serve.
 * @type {number}
 */
export const SWORD_SLOT = 5;

/**
 * The ladder, keyed by the tier the farmer HOLDS. `inputs` are qualified catalog ids -> counts
 * consumed from the pack; `gold` leaves the wallet. Frozen — the overlay reads these as pure data.
 * @type {Readonly<Record<string, { from: string, to: string, gold: number, inputs: Readonly<Record<string, number>> }>>}
 */
export const SWORD_FORGE_RECIPES = Object.freeze({
  rusty: Object.freeze({ from: 'rusty', to: 'steel', gold: 400, inputs: Object.freeze({ '(O)335': 5 }) }),
  steel: Object.freeze({
    from: 'steel',
    to: 'warded',
    gold: 500,
    inputs: Object.freeze({ '(O)336': 3, '(O)958': 3, '(O)959': 2 }),
  }),
});

/**
 * The sword in the weapon slot, or `null`. Reads the unified inventory first (the demo's live
 * surface) and falls back to the frozen hotbar view — its `sword` getter shows the same slot 5 — so
 * both the real `Player` and the headless suites' `{ hotbar }` fakes answer the same way.
 *
 * @param {object} actor the farmer/player — in the demo `session.state.farmer === player`, the one
 *   object that carries the wallet, the pack and the weapon slot
 * @returns {object|null} the held `MeleeWeapon`, or `null` when the slot is empty
 */
export function heldSword(actor) {
  const items = actor?.items;
  if (items != null && Array.isArray(items.items)) {
    const sword = items.items[SWORD_SLOT];
    if (sword != null) return sword;
  }
  return actor?.hotbar?.sword ?? null;
}

/**
 * The pure read behind the counter's sword row: can the farmer forge the next rung right now, and
 * what is it short of? Mutates nothing. `ok` is exactly "executeForgeUpgrade would succeed", so the
 * row's `enabled` and the spend's gate are the same number.
 *
 * @param {object} actor the farmer/player (reads `money`, `items`, the weapon slot)
 * @returns {{
 *   ok: boolean,
 *   reason: string|null,
 *   held: object|null,
 *   recipe: { from: string, to: string, gold: number, inputs: Record<string, number> }|null,
 *   affordable: boolean,
 *   goldShort: boolean,
 *   itemShort: Array<{ itemId: string, need: number, have: number }>,
 * }} `recipe` is `null` when there is no sword or the held sword is already at the top of the
 *   ladder (or carries no tier — a pre-M4 blade is not a forge target); `itemShort` lists every
 *   input that is under-stacked, with the shortfall the overlay words up.
 */
export function canForgeUpgrade(actor) {
  const held = heldSword(actor);
  if (held == null) {
    return { ok: false, reason: 'No sword in the weapon slot.', held: null, recipe: null, affordable: false, goldShort: false, itemShort: [] };
  }
  const tierId = held.tierId ?? null;
  const recipe = tierId != null ? SWORD_FORGE_RECIPES[tierId] ?? null : null;
  if (recipe == null) {
    return { ok: false, reason: 'That sword is already at the top of the ladder.', held, recipe: null, affordable: false, goldShort: false, itemShort: [] };
  }
  const goldShort = actor.money < recipe.gold;
  const itemShort = [];
  for (const [itemId, need] of Object.entries(recipe.inputs)) {
    const have = countStacks(actor.items, itemId);
    if (have < need) itemShort.push({ itemId, need, have });
  }
  const affordable = !goldShort && itemShort.length === 0;
  const reason = affordable ? null : describeShortfalls(goldShort, recipe.gold, itemShort);
  return { ok: affordable, reason, held, recipe, affordable, goldShort, itemShort };
}

/**
 * Forge the next sword rung: pay the gold, consume the materials, swap the blade in place. The
 * transaction is all-or-nothing — {@link canForgeUpgrade} gates the spend, so once it runs every
 * input is present and nothing can fail halfway. The old sword is simply replaced (it is not a
 * catalog item, so it has no slot to be refunded to); the hand cache refreshes when the weapon slot
 * is what the farmer is holding, mirroring `ShopOverlay.receiveUpgradedTool`.
 *
 * @param {object} actor the farmer/player (mutated: `money`, `items`, the weapon slot, the hand cache)
 * @returns {{ ok: boolean, reason?: string, from?: string, to?: string, sword?: object, gold?: number }}
 *   `ok: false` carries the refusal `reason`; `ok: true` names the rungs crossed, the new sword and
 *   the gold spent.
 */
export function executeForgeUpgrade(actor) {
  const state = canForgeUpgrade(actor);
  if (!state.ok) return { ok: false, reason: state.reason };
  const { recipe, held } = state;

  // Fully funded — the spend cannot fail halfway. Gold first (the setter only raises
  // `totalMoneyEarned` on an increase, so a loss is clean), then the all-or-nothing material burn.
  actor.money -= recipe.gold;
  consumeAll(actor.items, recipe.inputs);

  // The in-place swap: the new blade takes the weapon slot, the old one is retired with it.
  const sword = createSword(recipe.to);
  actor.items.items[SWORD_SLOT] = sword;

  // Refresh the hand when the weapon slot is what is held (`Player.selectSlot` re-caches
  // `currentTool` from the live slot; a plain actor gets the direct write instead).
  if (actor.currentTool === held || actor.currentToolIndex === SWORD_SLOT) {
    if (typeof actor.selectSlot === 'function') actor.selectSlot(SWORD_SLOT);
    else actor.currentTool = sword;
  }

  return { ok: true, from: recipe.from, to: recipe.to, sword, gold: recipe.gold };
}

/**
 * Words up a refusal from the structured shortfalls — raw ids, because the headless module has no
 * `DROP_CATALOG` to name them with. The overlay builds a friendlier detail from `itemShort` itself;
 * this is the toast fallback for a spend that was refused out-of-band.
 *
 * @param {boolean} goldShort whether the wallet is under the price
 * @param {number} gold the price the wallet fell short of
 * @param {Array<{ itemId: string, need: number, have: number }>} itemShort the under-stacked inputs
 * @returns {string} the refusal reason
 */
function describeShortfalls(goldShort, gold, itemShort) {
  const parts = [];
  if (goldShort) parts.push(`${gold}g`);
  for (const { itemId, need, have } of itemShort) parts.push(`${need - have}x ${itemId}`);
  return `Not enough: ${parts.join(', ')}.`;
}