/**
 * DeepDweller.js — Milestone-4 archetype four: the deep-vein guard.
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): no Deep-Dweller exists in
 * `Source Code/`; the stats, the drop table and the behavior data below are the M4 spec's, and
 * the class follows {@link GreenSlime}'s shape — demo stats via ctor options, a nominal duck-type
 * tag instead of an `instanceof` check, everything headless.
 *
 * Spec (M4): **65 HP, 18 damage, 0.75x walk speed**, with **heavy knockback resistance** — the
 * `knockbackMultiplier` field the M4 consult added to {@link Monster} (data only; the resolver
 * scales the impulse by it, 0.25 here). It guards the deep ore veins and the Floor-15 chamber;
 * the placement is the mine's `populateLevel` (Chunk 4).
 *
 * Drop (the user-locked deadlock fix — universal across **every** Deep-Dweller, no pity timer):
 * **2-3 Iron/Gold Ore @ 100% + 1 Shadow Dust @ 50% + 1 Moon-Bloom @ 25%**. The 25% moon-bloom
 * on every deep-dweller — including the F6-10 guards, which is what makes the Warded Sword's
 * ingredient discoverable before F11 — is the settled answer to the moon-bloom supply question
 * (the M4 consult's Candidate A; season-gated forage and the vendor arm were rejected).
 *
 * @module characters/DeepDweller
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_IRON_ORE, ITEM_GOLD_ORE, ITEM_SHADOW_DUST, ITEM_MOON_BLOOM } from '../npcs/townsfolkData.js';

/**
 * The drop table, frozen. The ore entry is the multi-kind shape: 2-3 pieces, each independently
 * iron or gold (`rollMonsterDrops` picks the kind per piece) — the guard of the deep veins drops
 * what the veins hold.
 * @type {ReadonlyArray<object>}
 */
const DEEP_DWELLER_DROPS = Object.freeze([
  Object.freeze({ oreKinds: Object.freeze([ITEM_IRON_ORE, ITEM_GOLD_ORE]), min: 2, max: 3, chance: 1.0 }),
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 1, max: 1, chance: 0.5 }),
  Object.freeze({ itemId: ITEM_MOON_BLOOM, min: 1, max: 1, chance: 0.25 }), // the locked 25%, universal, no pity
]);

/** The knockback scale the resolver multiplies into every impulse (M4 spec: heavy resistance). @type {number} */
const DEEPDWELLER_KNOCKBACK_MULTIPLIER = 0.25;

/**
 * The Deep-Dweller: mid-tough (65 HP — three Steel Sword hits at 18), mid-slow (0.75x walk),
 * and nearly immovable once struck.
 */
export class DeepDweller extends Monster { // audit-ignore-citation: M4 demo archetype — original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come
   *   first so a caller (a test rig, the mine's `populateLevel`, the F15 chamber) can override.
   */
  constructor(options = {}) {
    super({
      health: 65,
      damageToFarmer: 18,
      knockbackMultiplier: DEEPDWELLER_KNOCKBACK_MULTIPLIER,
      ...options,
    }); // M4 spec: 65 HP, 18 dmg, heavy knockback resistance

    /** The nominal archetype tag (the painter/AI seam, not `instanceof`). @type {string} */
    this.archetype = 'deepDweller';

    // 0.75x walk: speed 1 + addedSpeed 0.5 = 1.5 effective (applyWalkMultiplier, monsterData.js).
    applyWalkMultiplier(this, 0.75);

    /** The frozen drop table (2-3 iron/gold @ 100%, 1 dust @ 50%, 1 moon-bloom @ 25%). @type {ReadonlyArray<object>} */
    this.dropTable = DEEP_DWELLER_DROPS;
  }
}