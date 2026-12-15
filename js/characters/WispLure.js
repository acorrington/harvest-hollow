/**
 * WispLure.js — Milestone-4 archetype two: the disguised lure.
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): no Wisp-Lure exists in
 * `Source Code/`; the stats, the drop table and the behavior data below are the M4 spec's, and
 * the class follows {@link GreenSlime}'s shape — demo stats via ctor options, a nominal duck-type
 * tag instead of an `instanceof` check, everything headless.
 *
 * Spec (M4): **20 HP, 12 damage + a 10-point stamina drain, 0.9x walk speed**. It stays
 * stationary while disguised and lunges when the farmer is within 2.5 tiles — the disguise and
 * the lunge are AI behavior (Chunk 2, `monsterAI.js`); this file pins the numbers they act on.
 * The stamina drain lands with the contact hit through the combat resolver (Chunk 3) and **clamps
 * at 0 — it must never trigger the Cozy Fail State on its own** (the M4 consult's cross-cutting
 * risk list).
 *
 * Drop: **1 Shadow Dust, 100%**.
 *
 * @module characters/WispLure
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_SHADOW_DUST } from '../npcs/townsfolkData.js';

/**
 * The drop table, frozen: Shadow Dust 100% — the wisp is the reliable dust farm, which is the
 * bait that makes its lunge worth the stamina.
 * @type {ReadonlyArray<{ itemId: string, min: number, max: number, chance: number }>}
 */
const WISP_LURE_DROPS = Object.freeze([
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 1, max: 1, chance: 1.0 }),
]);

/**
 * The Wisp-Lure: the slowest-disguised, hardest-hitting of the two shallow monsters (12 dmg +
 * the drain), with the spec's lowest HP-to-damage trade after the Hollowed's immunity.
 */
export class WispLure extends Monster { // audit-ignore-citation: M4 demo archetype — original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come
   *   first so a caller (a test rig, the mine's `populateLevel`) can override any of them.
   */
  constructor(options = {}) {
    super({ health: 20, damageToFarmer: 12, ...options }); // M4 spec: 20 HP, 12 dmg

    /** The nominal archetype tag (the painter/AI seam, not `instanceof`). @type {string} */
    this.archetype = 'wispLure';

    // 0.9x walk: speed 1 + addedSpeed 0.8 = 1.8 effective (applyWalkMultiplier, monsterData.js).
    applyWalkMultiplier(this, 0.9);

    /** The frozen drop table (1 Shadow Dust @ 100%). @type {ReadonlyArray<object>} */
    this.dropTable = WISP_LURE_DROPS;

    /** Stamina points the contact hit drains on top of the health damage (M4 spec: 10). @type {number} */
    this.staminaDrain = 10;
    /** The lunge trigger radius in tiles — stationary while disguised, lunges inside this (M4 spec: 2.5). @type {number} */
    this.lungeRangeTiles = 2.5;
    /** Whether the disguise is currently up (true at spawn; the AI flips it, Chunk 2). @type {boolean} */
    this.disguised = true;
  }
}