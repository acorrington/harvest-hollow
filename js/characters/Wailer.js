/**
 * Wailer.js — Q-172: the midnight stalker, a slow, hard-to-kill outdoor night monster that hunts
 * the farmer after midnight and screams.
 *
 * Milestone-4 demo content family (pinned as `Q-147` / `Q-172` in `docs/quirks.md`): no Wailer
 * exists in `Source Code/`; the stats, the wail numbers and the drop table are original demo
 * design, and the class follows the other archetypes' shape (stats via ctor options, nominal
 * `archetype` tag instead of `instanceof`, headless). Its behavior tick lives in
 * `js/monsters/monsterAI.js` (`tickWailer`); the shell resolves its scream through the monster
 * events list.
 *
 * Stats: **160 HP, 26 contact damage, 0.78x walk (1.56 effective), 0.6x knockback**. It does NOT
 * require the Warded Sword — every sword hurts it, it just takes a lot of hits (Rusty 20, Steel 9,
 * Warded 6). Drop: **3 Shadow Dust (100%) + 1 Moon-Bloom (50%)**.
 *
 * Behavior data: it screams every 12 s (first at 5 s) while a player exists. Inside 7 tiles the
 * scream becomes a 1.3 s wind-up wail then a 5-tile burst (14 damage + 15 stamina drain + snuffs
 * placed torches; hard/absolute cover blocks the damage); beyond 7 tiles it is an ambient scream.
 * It only stops at tier `absolute` light (porch / streetlamp / beacon) — Ward Posts, torches and
 * the lantern do not hold it back.
 *
 * @module characters/Wailer
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_SHADOW_DUST, ITEM_MOON_BLOOM } from '../npcs/townsfolkData.js';

/** The Wailer's scream cadence and wail geometry (Q-172). */
export const WAILER_SCREAM_COOLDOWN_MS = 12000;
export const WAILER_FIRST_SCREAM_MS = 5000;
export const WAILER_WAIL_RANGE_TILES = 7;
export const WAILER_WAIL_WINDUP_MS = 1300;
export const WAILER_WAIL_RADIUS_TILES = 5;
export const WAILER_WAIL_DAMAGE = 14;
export const WAILER_WAIL_STAMINA_DRAIN = 15;

/**
 * Drop table, frozen: 3 Shadow Dust at 100% + 1 Moon-Bloom at 50%.
 * @type {ReadonlyArray<{ itemId: string, min: number, max: number, chance: number }>}
 */
const WAILER_DROPS = Object.freeze([
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 3, max: 3, chance: 1.0 }),
  Object.freeze({ itemId: ITEM_MOON_BLOOM, min: 1, max: 1, chance: 0.5 }),
]);

/**
 * The Wailer: slow, relentless, hard to kill, and loud. The only archetype that moves through
 * every player-made light and only stops at the permanent absolute lights.
 */
export class Wailer extends Monster { // audit-ignore-citation: Q-172 demo archetype - original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come
   *   first so a test rig or the shell can override any of them.
   */
  constructor(options = {}) {
    super({ health: 160, damageToFarmer: 26, knockbackMultiplier: 0.6, ...options });

    /** The nominal archetype tag the painter/AI/shell switch on (never `instanceof`). @type {string} */
    this.archetype = 'wailer';

    // 0.78x walk: speed 1 + addedSpeed 0.56 = 1.56 effective (slower than the farmer's 2.0 walk).
    applyWalkMultiplier(this, 0.78);

    /** The frozen drop table (3 Shadow Dust @ 100%, 1 Moon-Bloom @ 50%). @type {ReadonlyArray<object>} */
    this.dropTable = WAILER_DROPS;

    /** Scream cooldown once a scream/wail has fired, ms (Q-172). @type {number} */
    this.screamCooldownMs = WAILER_SCREAM_COOLDOWN_MS;
    /** Delay before the first scream after spawn, ms. @type {number} */
    this.firstScreamMs = WAILER_FIRST_SCREAM_MS;
    /** Player distance (tiles) inside which the scream becomes the wind-up wail. @type {number} */
    this.wailRangeTiles = WAILER_WAIL_RANGE_TILES;
    /** The wail wind-up, ms (the fair warning before the burst). @type {number} */
    this.wailWindupMs = WAILER_WAIL_WINDUP_MS;
    /** The wail burst radius, tiles. @type {number} */
    this.wailRadiusTiles = WAILER_WAIL_RADIUS_TILES;
    /** The wail burst's damage to an uncovered farmer. @type {number} */
    this.wailDamage = WAILER_WAIL_DAMAGE;
    /** Stamina drained when the wail burst lands (clamped at 0, never triggers exhaustion). @type {number} */
    this.wailStaminaDrain = WAILER_WAIL_STAMINA_DRAIN;

    /** Painter state: true during the wind-up (the painter draws the scream rings). @type {boolean} */
    this.wailing = false;
    /** Painter state: 0..1 wind-up progress (grows the scream rings). @type {number} */
    this.wailPulse = 0;
  }
}

export { WAILER_DROPS };
