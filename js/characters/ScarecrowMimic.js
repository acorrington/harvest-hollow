/**
 * ScarecrowMimic.js — M19 (Q-197): the scarecrow mimic, a disguised field ambusher.
 *
 * Demo content (pinned as `Q-197` in `docs/quirks.md`): the Scarecrow Mimic is the monster half of
 * Scarecrow Nights (`js/monsters/paranoiaTells.js`). It stands on a field-edge tile disguised as an
 * ordinary straw scarecrow — the painter draws it as one and hides its health bar while disguised —
 * until the farmer comes within `lungeRangeTiles` (2.0) or lands a hit on it. Then it drops the
 * disguise with a one-shot lunge and chases ungated (the Wisp-Lure's revealed behaviour).
 *
 * Stats are this demo's own: **28 HP, 14 damage, 1.05x walk speed, 2 Shadow Dust at 100%** — the
 * reliable reward for reading the tell before walking into it. The class follows the other
 * archetypes' shape: tags via nominal fields, everything headless.
 *
 * @module characters/ScarecrowMimic
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_SHADOW_DUST } from '../npcs/townsfolkData.js';

/**
 * The drop table, frozen: 2 Shadow Dust at 100% — a guaranteed payout for a fight that can be
 * avoided entirely by reading the tell.
 * @type {ReadonlyArray<{ itemId: string, min: number, max: number, chance: number }>}
 */
const SCARECROW_MIMIC_DROPS = Object.freeze([
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 2, max: 2, chance: 1.0 }),
]);

/** The Scarecrow Mimic: a stationary straw decoy that lunges once before chasing. */
export class ScarecrowMimic extends Monster { // audit-ignore-citation: M19 demo archetype — original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come first
   *   so a test rig can override any of them.
   */
  constructor(options = {}) {
    super({ health: 28, damageToFarmer: 14, ...options });

    /** The nominal archetype tag (the painter / AI seam, not `instanceof`). @type {string} */
    this.archetype = 'scarecrowMimic';

    // 1.05x walk: speed 2 + addedSpeed 0.1 = 2.1 effective (applyWalkMultiplier, monsterData.js).
    applyWalkMultiplier(this, 1.05);

    /** The frozen drop table (2 Shadow Dust @ 100%). @type {ReadonlyArray<object>} */
    this.dropTable = SCARECROW_MIMIC_DROPS;

    /** Whether the scarecrow disguise is currently up (true at spawn; the AI drops it). @type {boolean} */
    this.disguised = true;
    /** The lunge trigger radius in tiles — stationary while disguised, wakes inside this. @type {number} */
    this.lungeRangeTiles = 2.0;
    /** The one-shot lunge impulse multiplier (the AI scales it with `WISP_LUNGE_IMPULSE`). @type {number} */
    this.lungeImpulseScale = 1.2;
    /** Painter tell flags, tagged each tick by the shell from `scarecrowTellAt`. @type {boolean} */
    this.tellGlint = false;
    /** -1 / 0 / 1: which way the mimic's head turns toward the farmer while telling. @type {number} */
    this.tellHeadShift = 0;
  }
}
