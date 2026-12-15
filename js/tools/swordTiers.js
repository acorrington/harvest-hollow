/**
 * swordTiers.js — the Milestone-4 sword ladder: the demo's three sword tiers and the factory
 * that builds a {@link MeleeWeapon} for each.
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): the source carries no sword
 * ladder — `Game1.weaponData` is unported, and the Rusty Sword's own stats are the task's
 * documented defaults (Q-134: 2-5 damage). The M4 spec overrides the *demo's* starting sword to
 * a fixed 8 damage and adds two forging tiers above it; the {@link MeleeWeapon} ctor defaults
 * stay 2-5 so every pre-M4 rig (verify-combat's sword, the `doDamage` pins) is untouched.
 *
 * The tiers are the forging ladder's vocabulary: Chunk 5's forge table
 * (`canForgeUpgrade` / `executeForgeUpgrade`) reads `SWORD_TIERS` to swap a held sword in place —
 * Rusty Sword → Steel Sword (5 Iron Bars + 400g), Steel Sword → Warded Sword (Steel Sword +
 * 3 Gold Bars + 3 Shadow Dust + 2 Moon-Blooms + 500g). Swords are **not** catalog items: they
 * live in hotbar slot 5 as `MeleeWeapon` instances (Player.js `restockStartGear`), so the only
 * M4 ids the catalog needed were the drop ingredients (Moon-Bloom `(O)959`).
 *
 * Damage is a **fixed** number per tier (`minDamage === maxDamage`): the spec pins 8 / 18 / 30,
 * not ranges, and the roll `Next(minDamage, maxDamage + 1)` (MeleeWeapon.js, GameLocation.cs
 * L4696's inclusive ceiling) answers exactly the tier's number. The Warded Sword's 30 is what
 * makes The Hollowed killable in 3 hits (90 HP); the immunity gate lives on the monster
 * (`js/characters/Hollowed.js`), never in `doDamage` — the sword only carries the `isWarded`
 * flag the combat resolver copies into the hit context.
 *
 * @module tools/swordTiers
 */

import { MeleeWeapon } from './MeleeWeapon.js';

/**
 * The ladder, keyed by tier id. `damage` is the fixed hit; `isWarded` is the flag
 * {@link MeleeWeapon} carries into the Hollowed's damage gate. Frozen — the forge table reads
 * these as pure data and must not see a mutation.
 * @type {Readonly<Record<string, { id: string, name: string, damage: number, isWarded: boolean }>>}
 */
export const SWORD_TIERS = Object.freeze({
  rusty: Object.freeze({ id: 'rusty', name: 'Rusty Sword', damage: 8, isWarded: false }),
  steel: Object.freeze({ id: 'steel', name: 'Steel Sword', damage: 18, isWarded: false }),
  warded: Object.freeze({ id: 'warded', name: 'Warded Sword', damage: 30, isWarded: true }),
});

/** The ladder in forging order — the forge's upgrade path walks this list. */
export const SWORD_TIER_ORDER = Object.freeze(['rusty', 'steel', 'warded']);

/**
 * Builds the `MeleeWeapon` for a tier — the one seam that turns a tier id into the hotbar's
 * sword. Crit/knockback/speed stay at the {@link MeleeWeapon} defaults (0.02 ×3, knockback 1):
 * the spec moves damage only.
 *
 * @param {string} tierId one of {@link SWORD_TIER_ORDER}
 * @returns {MeleeWeapon} the sword, `minDamage === maxDamage === tier.damage`, `isWarded` set,
 *   `tierId` stamped so the forge and the serializer can name the rung back
 */
export function createSword(tierId) {
  const tier = SWORD_TIERS[tierId];
  if (!tier) throw new Error(`createSword: unknown sword tier "${tierId}"`);
  return new MeleeWeapon({
    name: tier.name,
    minDamage: tier.damage,
    maxDamage: tier.damage,
    isWarded: tier.isWarded,
    tierId, // the forge ladder's key — `swordForge.js` reads it to answer "what is the next rung"
  });
}