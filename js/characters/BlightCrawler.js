/**
 * BlightCrawler.js — Milestone-4 archetype one: the night raider.
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): no Blight-Crawler exists in
 * `Source Code/`; the stats, the drop table and the behavior data below are the M4 spec's, and
 * the class follows {@link GreenSlime}'s shape — demo stats via ctor options, a nominal duck-type
 * tag instead of an `instanceof` check, everything headless.
 *
 * Spec (M4): **24 HP, 8 damage to the farmer, 1.15x walk speed**. It rushes unlit crops and lone
 * torches; a 3-second channel snuffs a torch it reaches (a snuffed torch is destroyed — the AI
 * module, Chunk 2, must clear the `LightRegistry` entry and the placed-torch object atomically),
 * and reaching an unlit crop delays its growth by one day — a crop blighted twice is destroyed.
 * The behavior numbers are data on the instance (`torchSnuffSeconds`, `cropBlightDelayDays`,
 * `blightDestroysAfter`); the tick loop that acts on them is `js/monsters/monsterAI.js`.
 *
 * Drop: **1 Shadow Dust, 60%** (`rollMonsterDrops`, monsterData.js).
 *
 * @module characters/BlightCrawler
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_SHADOW_DUST } from '../npcs/townsfolkData.js';

/**
 * The drop table, frozen: Shadow Dust 60%. Mirrored into nothing else — `objectsToDrop` (the
 * legacy `GameLocation.monsterDrop` path) stays empty; M4 kills shed through
 * {@link rollMonsterDrops} in the combat resolver, so the two paths can never double-drop.
 * @type {ReadonlyArray<{ itemId: string, min: number, max: number, chance: number }>}
 */
const BLIGHT_CRAWLER_DROPS = Object.freeze([
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 1, max: 1, chance: 0.6 }),
]);

/**
 * The Blight-Crawler: fast (1.15x walk — the only archetype faster than the farmer's walk),
 * fragile (24 HP dies to two Rusty Sword hits at 8 fixed damage), and the only monster that
 * interacts with the lighting layer rather than only with the farmer.
 */
export class BlightCrawler extends Monster { // audit-ignore-citation: M4 demo archetype — original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come
   *   first so a caller (a test rig, the mine's `populateLevel`) can override any of them.
   */
  constructor(options = {}) {
    super({ health: 24, damageToFarmer: 8, ...options }); // M4 spec: 24 HP, 8 dmg

    /**
     * The nominal archetype tag — the painter and the AI switch on it in place of
     * `instanceof` (the repo's cross-port rule, the {@link Monster#isGreenSlime}-style tag the
     * source's type checks would read). @type {string}
     */
    this.archetype = 'blightCrawler';

    // 1.15x walk: speed 2 + addedSpeed 0.3 = 2.3 effective (applyWalkMultiplier, monsterData.js).
    applyWalkMultiplier(this, 1.15);

    /** The frozen drop table (1 Shadow Dust @ 60%). @type {ReadonlyArray<object>} */
    this.dropTable = BLIGHT_CRAWLER_DROPS;

    /** The torch-snuff channel length, seconds (M4 spec: 3s). @type {number} */
    this.torchSnuffSeconds = 3;
    /** Days of growth a blighted unlit crop loses (M4 spec: 1). @type {number} */
    this.cropBlightDelayDays = 1;
    /** Blight hits after which the crop is destroyed instead of delayed (M4 spec: twice). @type {number} */
    this.blightDestroysAfter = 2;
  }
}