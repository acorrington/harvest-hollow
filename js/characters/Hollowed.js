/**
 * Hollowed.js — Milestone-4 archetype three: the safe-zone edge guardian.
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): no Hollowed exists in
 * `Source Code/`; the stats, the drop table, the immunity gate and the behavior data below are
 * the M4 spec's, and the class follows {@link GreenSlime}'s shape — demo stats via ctor options,
 * a nominal duck-type tag instead of an `instanceof` check, everything headless.
 *
 * Spec (M4): **90 HP, 22 damage, 0.65x walk speed**. It stops on the **outer edge** of a Hard
 * Safe Zone (Ward Post, Streetlamp, Farmhouse porch) and faces the player — the standoff with
 * its hysteresis is AI behavior (Chunk 2); the safe-zone question is the LightRegistry seam
 * (`getSafetyStateExcluding`).
 *
 * **Immunity** (the M4 consult's decision (d)): death from a non-warded sword is impossible.
 * The gate lives here — {@link Hollowed#takeDamage} takes an optional seventh argument, the hit
 * context `{ isWarded }` the combat resolver builds from the swung weapon's `isWarded` flag —
 * and **not** in an `instanceof` branch inside `MeleeWeapon.doDamage`. A non-warded hit deals
 * **zero damage** (the spec's "immune to death … knockback + 2s stun only" reads as no HP loss
 * at all, not a clamp to 1), applies the knockback trajectory exactly like the base's `/3`
 * division, and stuns for 2 seconds. Only the Warded Sword's 30 damage kills it — three hits
 * for the 90 HP.
 *
 * Drop: **2 Shadow Dust @ 100% + 1 Moon-Bloom @ 30%**.
 *
 * @module characters/Hollowed
 */

import { Monster } from './Monster.js';
import { applyWalkMultiplier } from '../monsters/monsterData.js';
import { ITEM_SHADOW_DUST, ITEM_MOON_BLOOM } from '../npcs/townsfolkData.js';

/**
 * The drop table, frozen: 2 Shadow Dust (a two-piece single-kind roll) @ 100%, and the rare
 * Moon-Bloom @ 30% — one of the two M4 moon-bloom sources (the Deep-Dweller's 25% is the other;
 * the user locked drop-only supply, no pity timer, no vendor).
 * @type {ReadonlyArray<object>}
 */
const HOLLOWED_DROPS = Object.freeze([
  Object.freeze({ itemId: ITEM_SHADOW_DUST, min: 2, max: 2, chance: 1.0 }),
  Object.freeze({ itemId: ITEM_MOON_BLOOM, min: 1, max: 1, chance: 0.3 }),
]);

/** The non-warded stun length, ms (M4 spec: 2s). @type {number} */
const HOLLOWED_STUN_MS = 2000;

/**
 * The Hollowed: the slowest and toughest monster in the demo, and the only one whose damage
 * path is gated — everything else about it is stats the resolver and the AI read.
 */
export class Hollowed extends Monster { // audit-ignore-citation: M4 demo archetype — original design, no C# counterpart
  /**
   * @param {object} [options] - every {@link Monster} option forwards; the pinned stats come
   *   first so a caller (a test rig, the mine's `populateLevel`, the F15 guardian) can override.
   */
  constructor(options = {}) {
    super({ health: 90, damageToFarmer: 22, ...options }); // M4 spec: 90 HP, 22 dmg

    /** The nominal archetype tag (the painter/AI seam, not `instanceof`). @type {string} */
    this.archetype = 'hollowed';

    // 0.65x walk: speed 1 + addedSpeed 0.3 = 1.3 effective (applyWalkMultiplier, monsterData.js).
    applyWalkMultiplier(this, 0.65);

    /** The frozen drop table (2 Shadow Dust @ 100%, 1 Moon-Bloom @ 30%). @type {ReadonlyArray<object>} */
    this.dropTable = HOLLOWED_DROPS;

    /**
     * The immunity tag the combat resolver reads to know this monster needs a warded context.
     * @type {boolean}
     */
    this.requiresWardedWeapon = true;
  }

  /**
   * The six-arg {@link Monster#takeDamage} shape plus the optional hit context — the immunity
   * gate (M4 consult decision (d)). The location's legacy sweep (`GameLocation.damageMonster`,
   * six args, no context) hits the non-warded arm: a Hollowed walked up to with anything short
   * of the Warded Sword takes knockback and stun, never damage.
   *
   * @param {number} damage - pre-reduction damage (unread on the non-warded arm).
   * @param {number} xTrajectory - knockback x, px/frame@60 (the base's `/3` division applies).
   * @param {number} yTrajectory - knockback y, same units.
   * @param {boolean} isBomb - forwarded to the base on the warded arm only.
   * @param {number} addedPrecision - forwarded to the base on the warded arm only.
   * @param {object|null} who - the attacker; unread (the base's shape, kept for the call shape).
   * @param {{ isWarded?: boolean }|null} [hitContext=null] - the combat resolver's hit context; the
   *   gate answers warded only on `hitContext.isWarded === true`.
   * @returns {number} the damage dealt (0 on the non-warded arm — it landed as stun + knockback,
   *   not a miss; -1 would mean a miss roll, which the Hollowed never makes).
   */
  takeDamage(damage, xTrajectory, yTrajectory, isBomb, addedPrecision, who, hitContext = null) { // audit-ignore-citation: demo-only extension of the base's 6-arg signature — no C# counterpart
    if (hitContext && hitContext.isWarded === true) {
      // The warded arm is the base's whole path: resilience, the miss roll, HP, trajectory.
      return super.takeDamage(damage, xTrajectory, yTrajectory, isBomb, addedPrecision, who);
    }
    // The non-warded arm: immune to death — knockback + 2s stun only, no HP loss, no miss roll.
    this.stunTime = HOLLOWED_STUN_MS;
    this.setTrajectory(Math.trunc(xTrajectory / 3), Math.trunc(yTrajectory / 3)); // the base's L608 division
    return 0;
  }
}