/**
 * combatResolver.js — Milestone-4 Chunk 3: the headless melee-swing resolver.
 *
 * The resolver is the M4 combat seam the demo shell drives on a sword swing. It is deliberately
 * **thin**: it does not re-implement the damage sweep. {@link GameLocation#damageMonster} stays the
 * canonical hit path (area overlap, the `NextMin(min, max + 1)` damage roll, the crit / resilience /
 * miss arms, the knockback trajectory, the post-hit invincibility window, the kill →
 * `onMonsterKilled` → `monsterDrop` chain). What the resolver adds is the three things the source
 * sweep does not know about (M4 consult decisions (d) and (i), pinned as `Q-152` in
 * `docs/quirks.md`):
 *
 *   1. **The hit context.** {@link GameLocation#damageMonster} takes an optional twelfth argument,
 *      `hitContext = { isWarded, onHit }`. `isWarded` is copied from the swung weapon's `isWarded`
 *      flag and forwarded to `Monster.takeDamage` as its seventh argument — {@link Hollowed}'s
 *      immunity gate answers warded only on `ctx.isWarded === true`, so a non-warded sword deals it
 *      zero damage (stun + knockback only) and the Warded Sword's 30 is what kills it. The gate lives
 *      on the monster, never in an `instanceof` branch here.
 *   2. **The M4 loot.** The four archetypes carry a frozen `dropTable` and an EMPTY `objectsToDrop`,
 *      so the legacy `monsterDrop` sheds nothing for them. The resolver rolls
 *      {@link rollMonsterDrops} on every kill and hands each `{ itemId, stack }` record to the
 *      location's {@link GameLocation#spawnObjectDebris} hook (the `createDebrisItem` stand-in), the
 *      same seam the mining/foraging drops use.
 *   3. **The result shape.** `onHit` collects one record per landed hit, and the resolver aggregates
 *      them into `{ dealt, hits, killed, stunned, knockedBack, resisted, drops }` — the combat
 *      feedback the shell's visuals read. Knockback resistance is the monster's own
 *      `knockbackMultiplier` (the Deep-Dweller's 0.25), scaled inside `damageMonster`, so the
 *      resolver never touches the trajectory.
 *
 * Everything here is headless: no DOM, no shell overlay, no `Game1`. The swing's area is computed
 * exactly the way {@link MeleeWeapon#doDamage} computes it (MeleeWeapon.js L678-686), so the resolver
 * and the weapon's own press path agree on what a swing covers.
 *
 * @module combat/combatResolver
 */

import { rollMonsterDrops } from '../monsters/monsterData.js';
import { reachScaledArea } from './combatFeel.js';

/** The source's tile size (Utility.cs / GameLocation.cs), the fallback when a location has none. */
const SOURCE_TILE_SIZE = 64;

/**
 * Resolves one melee swing against every monster in the weapon's area.
 *
 * The flow, in order:
 *   1. compute the swing's area of effect from the weapon, the wielder and the aim (the same maths
 *      as {@link MeleeWeapon#doDamage});
 *   2. build the hit context — `isWarded` from the weapon, an `onHit` collector — and drive
 *      {@link GameLocation#damageMonster}, which applies the whole source sweep and reports each
 *      landed hit;
 *   3. roll {@link rollMonsterDrops} for every kill and shed each record through
 *      {@link GameLocation#spawnObjectDebris} (best-effort: a location without the hook still gets
 *      the records in the result);
 *   4. aggregate the per-hit records into the result.
 *
 * @param {object} location the location whose `characters` the sweep runs over — a real
 *   {@link GameLocation} (it needs `damageMonster`, `game1Random`, and ideally `spawnObjectDebris`).
 * @param {object} weapon the swung {@link MeleeWeapon} — read for `minDamage`/`maxDamage`,
 *   `knockback`, `addedPrecision`, `critChance`, `critMultiplier`, `type`, `isOnSpecial` and
 *   `isWarded`.
 * @param {object} who the wielder — read for `getBoundingBox`, `currentAnimationIndex`,
 *   `currentLocation`, `attack`, `luckLevel` and the knockback trajectory's player reference.
 * @param {object} [opts]
 * @param {number} [opts.x=0] the aim's pixel x (the swing's target).
 * @param {number} [opts.y=0] the aim's pixel y.
 * @param {number} [opts.facingDirection=0] the wielder's facing — the area is built in front of them.
 * @param {object|null} [opts.rng=null] the drop-rolling rng; defaults to the location's
 *   `game1Random` (seeded, so a whole swing is deterministic under the location's seed). With no rng
 *   at all the kills still resolve but shed no drops.
 * @param {number} [opts.reachScale=1] M14 (Q-190): the weapon rhythm's reach multiplier; >1 grows
 *   the swing rectangle via {@link reachScaledArea} (tiered swords only — the default is 1.0, so
 *   every pre-M14 swing covers exactly the source's rectangle).
 * @returns {{ didDamage: boolean, dealt: number, hits: Array<object>, killed: Array<object>,
 *   stunned: Array<object>, knockedBack: Array<object>, resisted: Array<object>,
 *   drops: Array<{ itemId: string, stack: number }>, area: { x: number, y: number, width: number, height: number } }}
 *   `dealt` is the total HP damage landed (misses and the Hollowed's resisted arm contribute 0);
 *   `killed`/`stunned`/`knockedBack`/`resisted` are the monster references each outcome touched;
 *   `hits` is the raw per-hit log; `area` is the (reach-scaled) rectangle the sweep actually used.
 */
export function resolveMonsterSwing(location, weapon, who, opts = {}) {
  const { x = 0, y = 0, facingDirection = 0, rng = null, reachScale = 1 } = opts;

  // 1. The swing's area — the same call MeleeWeapon.doDamage makes (L679-686), so the resolver and
  // the weapon's press path cover exactly the same tiles. `currentAnimationIndex` is inert at -1.
  const wielderBox = who.getBoundingBox();
  const tileSize = who.currentLocation?.tileSize ?? SOURCE_TILE_SIZE;
  const { area } = weapon.getAreaOfEffect(
    x,
    y,
    facingDirection,
    wielderBox,
    who.currentAnimationIndex ?? -1,
    tileSize,
  );
  // M14 (Q-190): tier swords carry a longer reach in their rhythm; the default rhythm asks for
  // reachScale 1 and reachScaledArea returns the original rectangle object untouched.
  const areaOfEffect = reachScaledArea(area, tileSize, reachScale);

  // 2. The hit context: the warded flag the Hollowed's gate reads, plus the per-hit collector.
  const hits = [];
  const hitContext = {
    isWarded: weapon.isWarded === true,
    onHit(record) {
      hits.push(record);
    },
  };

  // The sweep itself. The tenth argument's `type !== 1` is `type !== WEAPON_TYPE.dagger` (MeleeWeapon.js
  // L53) — a non-dagger (or a dagger that is not on its special) triggers the post-hit invincibility
  // window, exactly as doDamage's tenth argument does (MeleeWeapon.js L710).
  const didDamage = location.damageMonster(
    areaOfEffect,
    weapon.minDamage,
    weapon.maxDamage,
    false, // isBomb
    weapon.knockback,
    weapon.addedPrecision,
    weapon.critChance,
    weapon.critMultiplier,
    weapon.type !== 1 || !weapon.isOnSpecial, // triggerMonsterInvincibleTimer
    who,
    false, // isProjectile
    hitContext,
  );

  // 3. The M4 loot. `objectsToDrop` is empty for the archetypes, so the legacy `monsterDrop` shed
  // nothing — the resolver owns their tables. Each kill rolls its table once, in table order, under
  // the seeded rng; every record is one debris chunk through the `createDebrisItem` seam.
  const dice = rng ?? location.game1Random ?? null;
  const drops = [];
  if (dice) {
    for (const record of hits) {
      if (!record.killed) continue;
      for (const drop of rollMonsterDrops(record.monster, dice)) {
        drops.push(drop);
        if (typeof location.spawnObjectDebris === 'function') {
          // The drop bursts out of the monster's tile — the same tile-centre origin the mining and
          // foraging drops use (GameLocation.js L1319: `x * 64 + 32`).
          const tileX = Math.floor(record.monster.position.x / SOURCE_TILE_SIZE);
          const tileY = Math.floor(record.monster.position.y / SOURCE_TILE_SIZE);
          location.spawnObjectDebris(drop.itemId, tileX, tileY, who, drop.stack);
        }
      }
    }
  }

  // 4. Aggregate. `dealt` sums the positive damage only: a miss (-1), the Hollowed's resisted arm
  // (0) and the knockback-only arm (-2) all landed no HP loss.
  let dealt = 0;
  const killed = [];
  const stunned = [];
  const knockedBack = [];
  const resisted = [];
  for (const record of hits) {
    dealt += Math.max(0, record.dealt);
    if (record.killed) killed.push(record.monster);
    if (record.stunned) stunned.push(record.monster);
    if (record.knockedBack) knockedBack.push(record.monster);
    if (record.resisted) resisted.push(record.monster);
  }

  return { didDamage, dealt, hits, killed, stunned, knockedBack, resisted, drops, area: areaOfEffect };
}
