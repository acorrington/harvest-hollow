/**
 * verify-monsters.mjs — Milestone 4, Chunks 1-3: the foundation pins, the AI layer and the
 * combat resolver.
 *
 * Chunk 1 — the M4 spec's demo content, pinned as loudly as the ported features:
 *   - the sword ladder (Q-147): Rusty 8 / Steel 18 / Warded 30 fixed damage, the warded flag,
 *     and the fact that the `MeleeWeapon` ctor defaults (Q-134's 2-5) stay untouched for rigs;
 *   - the four archetypes' exact stats and walk multipliers (24/8 @1.15x, 20/12 @0.9x,
 *     90/22 @0.65x, 65/18 @0.75x), split across `speed` + `addedSpeed` because Character's
 *     speed field is an integer;
 *   - the drop tables, boundary-exact: the 60%/100%/30%/50%/25% chance rolls (the Deep-Dweller's
 *     25% moon-bloom is the user-locked deadlock fix — universal, no pity timer), the 2-3 iron/gold
 *     multi-kind roll, and the seeded frequency bands;
 *   - The Hollowed's immunity gate: a non-warded hit (with or without a context) deals ZERO
 *     damage and lands a 2s stun + knockback instead; the Warded Sword's 30 kills it in three;
 *   - the player's M4 bars (100 stamina / 100 health) and the rusty sword in slot 5;
 *   - Moon-Bloom `(O)959` in the catalog and the townsfolk id consts.
 *
 * Chunk 2 — `monsterAI.js` + the `LightRegistry` seam, driven through stub locations:
 *   - the Blight-Crawler's 3s torch-snuff channel (registry removal + `torchSnuffed`, channel
 *     reset off-torch) and its crop-blight episode (delay then destroy on the second visit,
 *     stay-on-tile no-op, mature and LIT crops exempt — light on the tile untargets it, the
 *     torch/crop pick is the nearest of the union with the torch winning an exact tie, and the
 *     phase-0 growth push is the documented no-op);
 *   - the Wisp-Lure's stationary disguise and the inclusive 2.5-tile one-shot lunge;
 *   - The Hollowed's Hard-Safe-Zone edge standoff: hard/absolute blocks, small does not, the
 *     one-shot event with hysteresis, the facing, and the tie probe (an |dx|==|dy| step probes
 *     vertically — the tile stepToward lands on);
 *   - the Deep-Dweller's exact-tile guard;
 *   - the stun/invincibility decay (clamped at 0) and the stun freeze (movement + channel);
 *   - the `currentLocation` null-sync and the player-less-location tolerance.
 *
 * Chunk 3 — `combatResolver.js` + the Farmer damage seams, driven through real GameLocation rigs:
 *   - The Hollowed's immunity: a non-warded sword deals 0 (a 2s stun + knockback /3 instead), the
 *     Warded Sword kills it in exactly three 30-damage swings;
 *   - the Deep-Dweller's 0.25 knockback multiplier (trunc(30 × 0.25 / 3) = 2, vs 10 at ×1);
 *   - the resolver's M4 loot: the drop-table roll on kills, one debris chunk per record, and the
 *     Moon-Bloom skip under a neutral rng;
 *   - the Wisp-Lure contact drain: it lands with the hit, gates on the 1200ms i-frames, and clamps
 *     at 0 without exhaustion or fail;
 *   - the 0-HP seam (`isDowned`) and the 0-stamina sword swing;
 *   - `cozyFail.js`: the gold/item penalty and the Reinforced Watch halving, the tool-slot shield,
 *     and the in-place slot nulling (the grid never splices — length and indices survive).
 *
 * Everything here is headless; nothing imports the shell's overlays or a DOM.
 */

import assert from 'node:assert/strict';

import { Monster } from '../js/characters/Monster.js';
import { FACING } from '../js/characters/Character.js';
import { BlightCrawler } from '../js/characters/BlightCrawler.js';
import { WispLure } from '../js/characters/WispLure.js';
import { Hollowed } from '../js/characters/Hollowed.js';
import { DeepDweller } from '../js/characters/DeepDweller.js';
import {
  Wailer, WAILER_SCREAM_COOLDOWN_MS, WAILER_FIRST_SCREAM_MS, WAILER_WAIL_RANGE_TILES,
  WAILER_WAIL_WINDUP_MS, WAILER_WAIL_RADIUS_TILES, WAILER_WAIL_DAMAGE, WAILER_WAIL_STAMINA_DRAIN,
} from '../js/characters/Wailer.js';
import { wailerSpawnAt } from '../js/monsters/nightSpawnPlan.js';
import { GreenSlime } from '../js/characters/GreenSlime.js';
import { Farmer } from '../js/characters/Farmer.js';
import { MeleeWeapon } from '../js/tools/MeleeWeapon.js';
import { SWORD_TIERS, SWORD_TIER_ORDER, createSword } from '../js/tools/swordTiers.js';
import { applyWalkMultiplier, rollMonsterDrops, WALK_SPEED_STAT } from '../js/monsters/monsterData.js';
import { tickMonsters } from '../js/monsters/monsterAI.js';
import { resolveCozyFail, FAIL_WAKE_STAMINA } from '../js/monsters/cozyFail.js';
import { resolveMonsterSwing } from '../js/combat/combatResolver.js';
import { GameLocation } from '../js/locations/GameLocation.js';
import {
  createLightRegistry,
  placeLight,
  seedStaticLight,
  removeLight,
  lightsFor,
  getSafetyStateExcluding,
} from '../js/lighting/LightRegistry.js';
import { tileKey } from '../js/constants.js';
import { createRandomFromSeeds } from '../js/random.js';
import {
  ITEM_SHADOW_DUST,
  ITEM_MOON_BLOOM,
  ITEM_IRON_ORE,
  ITEM_GOLD_ORE,
} from '../js/npcs/townsfolkData.js';
import { DROP_CATALOG, createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import { Player } from '../games/harvest-hollow/world/Player.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message.split('\n').join('\n      ')}`);
  }
}

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/**
 * A scripted RNG for the drop rolls, in {@link rollMonsterDrops}'s consumption order: one
 * `NextDouble` per table entry (the chance roll), then one `NextMin(min, max + 1)` (the count),
 * then one `Next(kindCount)` per piece for a multi-kind entry. Queues pop in order and fall back
 * to the neutral end (`NextDouble` 0.99 — drops nothing; `NextMin` the range's low end, `Next` 0,
 * `NextBool` false — e.g. GreenSlime's ctor `flip` roll, L170).
 * @param {{ doubles?: number[], ints?: number[], bools?: boolean[] }} [script]
 */
function scriptedRandom(script = {}) {
  const doubles = [...(script.doubles ?? [])];
  const ints = [...(script.ints ?? [])];
  const bools = [...(script.bools ?? [])];
  return {
    NextDouble() {
      return doubles.length ? doubles.shift() : 0.99;
    },
    Next(min, max) {
      if (ints.length) return ints.shift();
      return max === undefined ? 0 : min;
    },
    NextMin(min) {
      if (ints.length) return ints.shift();
      return min; // the neutral fallback: the range's low end
    },
    NextBool() {
      return bools.length ? bools.shift() : false;
    },
  };
}

/** The effective walk speed the spec pins: `speed` + `addedSpeed` (Monster.js L885 sums raw). */
const effectiveSpeed = (monster) => monster.speed + monster.addedSpeed;

/** A fresh Player against the stub world the constructor needs (verify-inventory's fixture). */
function makePlayer() {
  return new Player({ isCollidingPosition: () => false }, {});
}

// ---------------------------------------------------------------------------
// Chunk 2 fixtures: the headless AI rig (monsterAI.js + LightRegistry.js)
// ---------------------------------------------------------------------------

const SIM_TILE = 64;

/**
 * A player stub that passes Monster's `isFarmerCharacter` duck filter (Monster.js L92: the
 * `isFarmer === true` arm) and answers every read the AI makes of a player: `tile` (chase and
 * step targets), `position` (`findPlayerPriority`), `hidden` (the sweep's skip). The standing
 * pixel sits at the tile's centre so pixel-distance readers agree with the tile.
 * @param {number} tx @param {number} ty
 */
function makePlayerStub(tx, ty) {
  return {
    isFarmer: true,
    hidden: false,
    position: { x: tx * SIM_TILE, y: ty * SIM_TILE },
    tile: { x: tx, y: ty },
    standingPixel: { x: tx * SIM_TILE + 32, y: ty * SIM_TILE + 32 },
  };
}

/**
 * The minimal location `tickMonsters` and the archetypes read: passable everywhere, no
 * collisions, and terrain features from a tile-keyed map (`tileKey`). `farmers`/`player` mirror
 * GameLocation's fields — an empty `farmers` list makes `withinPlayerThreshold` answer false
 * (NPC.cs L5350-5353) before `findPlayer` is even consulted.
 * @param {object|null} player @param {Map<string, object>} [features] tileKey → feature
 */
function makeLocationStub(player, features = new Map()) {
  return {
    isCollidingPosition: () => false,
    isTilePassable: () => true,
    getTerrainFeatureAt: (x, y) => features.get(tileKey(x, y)) ?? null,
    // GameLocation.terrainFeatures (L273): the same tile-keyed map the Blight-Crawler's
    // unlit-crop scan reads. Without it the stub's scan answered empty and crop targets
    // never surfaced in tests.
    terrainFeatures: features,
    farmers: player ? [player] : [],
    player: player ?? null,
  };
}

/** The world context `tickMonsters` consumes — the HUD `getSafetyState` shape plus the location. */
function makeWorldCtx(registry, location, locationKey = 'farm') {
  return { registry, locationKey, minute: 0, lantern: null, dark: false, indoor: false, location };
}

/** A crop stub with the demo's blight counter (Q-148) and the reads the AI makes of it. */
function makeCropStub({ dayOfCurrentPhase = 2, mature = false } = {}) {
  return {
    dead: false,
    isMature: mature,
    dayOfCurrentPhase,
    blightCount: 0,
    kill() {
      this.dead = true;
    },
  };
}

/** Tick `n` frames of 1 ms each, concatenating every event the ticks produced. */
function tickMany(monsters, ctx, n) {
  const events = [];
  for (let i = 0; i < n; i++) events.push(...tickMonsters(monsters, ctx, 0.001));
  return events;
}

/**
 * Move a monster to a tile BETWEEN ticks. `tickMonsters` refreshes the tile cache at the end of
 * every iteration (monsterAI.js L416), so in the real flow — where a position only ever changes
 * inside `movePosition` during a tick — the cache is always fresh when the next tick reads it.
 * A test that relocates a monster directly between ticks bypasses that refresh, so it must do the
 * refresh here too: otherwise the next tick reads the STALE tile and the episode/channel logic
 * keys off the wrong tile. (No real-game flow teleports a monster between ticks — knockback is
 * velocity-based, mine transitions remove monsters outright — so this is a test-only concern.)
 * @param {object} monster @param {number} tx @param {number} ty
 */
function teleport(monster, tx, ty) {
  monster.position.x = tx * SIM_TILE;
  monster.position.y = ty * SIM_TILE;
  monster._refreshCache();
}

// ---------------------------------------------------------------------------
// the sword ladder (Q-147)
// ---------------------------------------------------------------------------

check('SWORD_TIERS pins the M4 ladder: 8 / 18 / 30 fixed, only the Warded tier warded', () => {
  assert.deepEqual(SWORD_TIER_ORDER, ['rusty', 'steel', 'warded'], 'the forging order');
  assert.equal(SWORD_TIERS.rusty.damage, 8);
  assert.equal(SWORD_TIERS.steel.damage, 18);
  assert.equal(SWORD_TIERS.warded.damage, 30);
  assert.equal(SWORD_TIERS.rusty.isWarded, false);
  assert.equal(SWORD_TIERS.steel.isWarded, false);
  assert.equal(SWORD_TIERS.warded.isWarded, true, 'only the Warded Sword kills The Hollowed');
  assert.ok(Object.isFrozen(SWORD_TIERS) && Object.isFrozen(SWORD_TIERS.warded), 'the table is pure data');
});

check('createSword builds a fixed-damage MeleeWeapon per tier; an unknown tier throws', () => {
  const rusty = createSword('rusty');
  assert.ok(rusty instanceof MeleeWeapon);
  assert.equal(rusty.name, 'Rusty Sword');
  assert.equal(rusty.minDamage, 8);
  assert.equal(rusty.maxDamage, 8, 'fixed damage — the roll answers exactly 8');
  assert.equal(rusty.isWarded, false);
  const warded = createSword('warded');
  assert.equal(warded.minDamage, 30);
  assert.equal(warded.maxDamage, 30);
  assert.equal(warded.isWarded, true, 'the flag the combat resolver copies into the hit context');
  assert.throws(() => createSword('mythic'), /unknown sword tier/, 'a typo must not silently build a default');
});

check('the MeleeWeapon ctor defaults stay Q-134\'s 2-5 — pre-M4 rigs are untouched', () => {
  const rig = new MeleeWeapon({ name: 'Rusty Sword' });
  assert.equal(rig.minDamage, 2);
  assert.equal(rig.maxDamage, 5);
  assert.equal(rig.isWarded, false, 'the warded flag defaults false — no weapon is warded by accident');
});

// ---------------------------------------------------------------------------
// the four archetypes: stats and walk multipliers
// ---------------------------------------------------------------------------

check('Blight-Crawler: 24 HP, 8 dmg, 1.15x walk (speed 2 + addedSpeed 0.3), torch/crop data', () => {
  const crawler = new BlightCrawler();
  assert.ok(crawler instanceof Monster);
  assert.equal(crawler.isMonster, true, 'the nominal tag the damage paths test');
  assert.equal(crawler.archetype, 'blightCrawler');
  assert.equal(crawler.health, 24);
  assert.equal(crawler.maxHealth, 24);
  assert.equal(crawler.damageToFarmer, 8);
  assert.ok(Math.abs(effectiveSpeed(crawler) - 2.3) < 1e-9, '1.15x the walk stat of 2');
  assert.equal(crawler.torchSnuffSeconds, 3, 'the 3s snuff channel');
  assert.equal(crawler.cropBlightDelayDays, 1, 'a blighted crop loses a day of growth');
  assert.equal(crawler.blightDestroysAfter, 2, 'destroyed on the second blight');
});

check('Wisp-Lure: 20 HP, 12 dmg + 10 stamina drain, 0.9x walk, 2.5-tile lunge range', () => {
  const wisp = new WispLure();
  assert.equal(wisp.health, 20);
  assert.equal(wisp.damageToFarmer, 12);
  assert.ok(Math.abs(effectiveSpeed(wisp) - 1.8) < 1e-9, '0.9x walk');
  assert.equal(wisp.staminaDrain, 10, 'the drain clamps at 0 and must never trigger the fail state');
  assert.equal(wisp.lungeRangeTiles, 2.5, 'stationary while disguised, lunges inside 2.5 tiles');
  assert.equal(wisp.disguised, true, 'spawn disguised — the AI flips it');
  assert.equal(wisp.archetype, 'wispLure');
});

check('The Hollowed: 90 HP, 22 dmg, 0.65x walk, the warded-weapon immunity tag', () => {
  const hollowed = new Hollowed();
  assert.equal(hollowed.health, 90);
  assert.equal(hollowed.damageToFarmer, 22);
  assert.ok(Math.abs(effectiveSpeed(hollowed) - 1.3) < 1e-9, '0.65x walk');
  assert.equal(hollowed.requiresWardedWeapon, true, 'the resolver reads this to build the hit context');
  assert.equal(hollowed.archetype, 'hollowed');
});

check('Deep-Dweller: 65 HP, 18 dmg, 0.75x walk, knockbackMultiplier 0.25 (heavy resistance)', () => {
  const dweller = new DeepDweller();
  assert.equal(dweller.health, 65);
  assert.equal(dweller.damageToFarmer, 18);
  assert.ok(Math.abs(effectiveSpeed(dweller) - 1.5) < 1e-9, '0.75x walk');
  assert.equal(dweller.knockbackMultiplier, 0.25, 'the resolver scales the impulse by this');
  assert.equal(dweller.archetype, 'deepDweller');
});

check('the base Monster carries knockbackMultiplier 1 — the resolver never branches on archetype', () => {
  assert.equal(new Monster({}).knockbackMultiplier, 1);
  assert.equal(new BlightCrawler().knockbackMultiplier, 1);
  assert.equal(new WispLure().knockbackMultiplier, 1);
  assert.equal(new Hollowed().knockbackMultiplier, 1);
});

check('applyWalkMultiplier splits the fractional speed across the integer fields', () => {
  const probe = new Monster({});
  const eff = applyWalkMultiplier(probe, 1.15);
  assert.equal(eff, 2.3);
  assert.equal(probe.speed, 2, 'Character._speed is `speed | 0` — the base takes the floor');
  assert.ok(Math.abs(probe.addedSpeed - 0.3) < 1e-9, 'the remainder rides addedSpeed (L885 sums raw)');
  assert.equal(WALK_SPEED_STAT, 2, 'the farmer\'s walk stat (Farmer.js L184)');
});

// ---------------------------------------------------------------------------
// the drop tables — boundary-exact
// ---------------------------------------------------------------------------

check('Blight-Crawler drops 1 Shadow Dust at 60% — the boundary rolls both ways', () => {
  assert.equal(rollMonsterDrops(new BlightCrawler(), scriptedRandom({ doubles: [0.59] })).length, 1, '0.59 < 0.6 drops');
  assert.deepEqual(rollMonsterDrops(new BlightCrawler(), scriptedRandom({ doubles: [0.6] })), [], '0.6 >= 0.6 does not');
  const drop = rollMonsterDrops(new BlightCrawler(), scriptedRandom({ doubles: [0.0] }))[0];
  assert.equal(drop.itemId, ITEM_SHADOW_DUST);
  assert.equal(drop.stack, 1, 'one debris chunk per piece');
});

check('Wisp-Lure drops 1 Shadow Dust at 100% — no roll can miss it', () => {
  const drops = rollMonsterDrops(new WispLure(), scriptedRandom({ doubles: [0.999999] }));
  assert.equal(drops.length, 1);
  assert.equal(drops[0].itemId, ITEM_SHADOW_DUST);
});

check('The Hollowed drops 2 Shadow Dust at 100% + 1 Moon-Bloom at 30%', () => {
  // The dust count roll Next(2, 3) answers 2 whatever the script (the range is a single value).
  const drops = rollMonsterDrops(new Hollowed(), scriptedRandom({ doubles: [0.5, 0.29] }));
  assert.equal(drops.length, 3, '2 dust pieces + 1 bloom');
  assert.equal(drops.filter((d) => d.itemId === ITEM_SHADOW_DUST).length, 2);
  assert.equal(drops.filter((d) => d.itemId === ITEM_MOON_BLOOM).length, 1);
  // The bloom boundary: 0.3 >= 0.3 misses.
  const noBloom = rollMonsterDrops(new Hollowed(), scriptedRandom({ doubles: [0.5, 0.3] }));
  assert.equal(noBloom.length, 2, 'dust only when the 30% roll misses');
  assert.ok(noBloom.every((d) => d.itemId === ITEM_SHADOW_DUST));
});

check('Deep-Dweller: 2-3 iron/gold at 100% + 1 dust at 50% + 1 moon-bloom at the locked 25%', () => {
  // Consumption order: ore chance, ore count, one kind roll per piece, dust chance, bloom chance.
  const drops = rollMonsterDrops(
    new DeepDweller(),
    scriptedRandom({ doubles: [0.99, 0.49, 0.24], ints: [3, 0, 1, 0] }),
  );
  assert.equal(drops.length, 5, '3 ore + 1 dust + 1 bloom');
  const ores = drops.slice(0, 3).map((d) => d.itemId);
  assert.deepEqual(ores, [ITEM_IRON_ORE, ITEM_GOLD_ORE, ITEM_IRON_ORE], 'the scripted kinds, per piece');
  assert.equal(drops[3].itemId, ITEM_SHADOW_DUST);
  assert.equal(drops[4].itemId, ITEM_MOON_BLOOM);
  // The locked boundaries: 0.24 < 0.25 drops the bloom, 0.25 does not; dust 0.5 both ways.
  const noBloom = rollMonsterDrops(
    new DeepDweller(),
    scriptedRandom({ doubles: [0.99, 0.49, 0.25], ints: [2, 0, 1] }),
  );
  assert.equal(noBloom.length, 3, '2 ore + 1 dust, no bloom at the boundary');
  assert.ok(noBloom.every((d) => d.itemId !== ITEM_MOON_BLOOM));
});

check('a bare Monster has no drop table — the roll answers empty, never throws', () => {
  assert.deepEqual(rollMonsterDrops(new Monster({}), scriptedRandom()), []);
});

check('the seeded bands hold over 4000 Deep-Dweller kills — and the seed is deterministic', () => {
  const dweller = new DeepDweller();
  let blooms = 0;
  let dust = 0;
  let oreTotal = 0;
  let rolls = 0;
  for (let i = 0; i < 4000; i++) {
    const rng = createRandomFromSeeds(7, i);
    const drops = rollMonsterDrops(dweller, rng);
    rolls++;
    const ores = drops.filter((d) => d.itemId === ITEM_IRON_ORE || d.itemId === ITEM_GOLD_ORE);
    assert.ok(ores.length >= 2 && ores.length <= 3, 'the ore count stays in [2, 3] — it rolls at 100%');
    oreTotal += ores.length;
    blooms += drops.some((d) => d.itemId === ITEM_MOON_BLOOM) ? 1 : 0;
    dust += drops.some((d) => d.itemId === ITEM_SHADOW_DUST) ? 1 : 0;
  }
  assert.ok(Math.abs(blooms / rolls - 0.25) < 0.05, `the bloom lands near 25% (got ${(blooms / rolls).toFixed(3)})`);
  assert.ok(Math.abs(dust / rolls - 0.5) < 0.05, `the dust lands near 50% (got ${(dust / rolls).toFixed(3)})`);
  assert.ok(Math.abs(oreTotal / rolls - 2.5) < 0.2, `the ore count averages ~2.5 (got ${(oreTotal / rolls).toFixed(2)})`);
  // Determinism: the same seed answers the same table.
  const a = rollMonsterDrops(dweller, createRandomFromSeeds(42));
  const b = rollMonsterDrops(dweller, createRandomFromSeeds(42));
  assert.deepEqual(a, b, 'a seeded roll is reproducible');
});

// ---------------------------------------------------------------------------
// The Hollowed's immunity gate
// ---------------------------------------------------------------------------

check('a non-warded hit deals ZERO damage: stun 2s + knockback, HP untouched', () => {
  const hollowed = new Hollowed();
  const dealt = hollowed.takeDamage(8, 30, 0, false, 0, null); // the legacy six-arg shape, no context
  assert.equal(dealt, 0, 'not -1 — it landed as stun + knockback, not a miss');
  assert.equal(hollowed.health, 90, 'immune to death from anything short of the Warded Sword');
  assert.equal(hollowed.stunTime, 2000, 'the 2s stun');
  assert.equal(hollowed.xVelocity, 10, 'the knockback rides the base\'s /3 division (30 -> 10)');
});

check('a context without isWarded still hits the immunity arm', () => {
  const hollowed = new Hollowed();
  assert.equal(hollowed.takeDamage(30, 0, 0, false, 0, null, { isWarded: false }), 0);
  assert.equal(hollowed.takeDamage(30, 0, 0, false, 0, null, {}), 0, 'an empty context is not warded');
  assert.equal(hollowed.health, 90);
});

check('the Warded Sword kills it: 30 per hit, three hits for 90 HP', () => {
  const hollowed = new Hollowed();
  const ctx = { isWarded: true };
  assert.equal(hollowed.takeDamage(30, 0, 0, false, 0, null, ctx), 30);
  assert.equal(hollowed.health, 60);
  hollowed.takeDamage(30, 0, 0, false, 0, null, ctx);
  assert.equal(hollowed.health, 30);
  hollowed.takeDamage(30, 0, 0, false, 0, null, ctx);
  assert.equal(hollowed.health, 0, 'dead — ShouldMonsterBeRemoved answers true');
  assert.equal(hollowed.ShouldMonsterBeRemoved?.() ?? hollowed.health <= 0, true);
});

// ---------------------------------------------------------------------------
// the player's M4 bars and the slot-5 sword
// ---------------------------------------------------------------------------

check('the demo Player runs M4\'s bars: 100 stamina / 100 health, full after reset', () => {
  const player = makePlayer();
  assert.equal(player.maxStamina, 100, 'Player passes maxStamina 100 (Q-147); the Farmer default stays 270');
  assert.equal(player.maxHealth, 100);
  assert.equal(player.stamina, 100, 'reset tops the bar');
  assert.equal(player.health, 100);
});

check('slot 5 carries the rusty sword: fixed 8 damage, not warded', () => {
  const player = makePlayer();
  const sword = player.items.items[5];
  assert.ok(sword instanceof MeleeWeapon);
  assert.equal(sword.name, 'Rusty Sword');
  assert.equal(sword.minDamage, 8);
  assert.equal(sword.maxDamage, 8);
  assert.equal(sword.isWarded, false);
});

// ---------------------------------------------------------------------------
// Moon-Bloom (O)959: the catalog and the id consts
// ---------------------------------------------------------------------------

check('Moon-Bloom sits in the catalog as a shippable Resource at the demo price', () => {
  const entry = DROP_CATALOG[ITEM_MOON_BLOOM];
  assert.ok(entry, '(O)959 exists');
  assert.equal(entry.name, 'Moon-Bloom');
  assert.equal(entry.type, 'Resource', 'non-null and not "Quest" — canBeShipped stays true');
  assert.equal(entry.price, 150, 'the demo price (Q-147)');
  const item = createDebrisItem(ITEM_MOON_BLOOM, 1);
  assert.equal(item.name, 'Moon-Bloom');
  assert.equal(item.qualifiedItemId, ITEM_MOON_BLOOM);
});

check('the townsfolk id consts pin the M4 drop vocabulary', () => {
  assert.equal(ITEM_MOON_BLOOM, '(O)959', 'the band extends 958 -> 959, never below 950');
  assert.equal(ITEM_SHADOW_DUST, '(O)958');
  assert.equal(ITEM_IRON_ORE, '(O)380');
  assert.equal(ITEM_GOLD_ORE, '(O)384', 'the source\'s own goldID (Object.cs L109)');
});

// ---------------------------------------------------------------------------
// Chunk 2: the AI layer (monsterAI.js) and the lighting seam (LightRegistry.js)
// ---------------------------------------------------------------------------

check('Blight-Crawler snuffs a lone torch: a 3s channel on the torch tile, then registry removal + event', () => {
  const registry = createLightRegistry();
  const torch = placeLight(registry, { locationKey: 'farm', x: 3, y: 3, kind: 'torch' });
  const player = makePlayerStub(20, 20); // far away — the torch is the only target
  const ctx = makeWorldCtx(registry, makeLocationStub(player));
  const crawler = new BlightCrawler({ x: 3 * SIM_TILE, y: 3 * SIM_TILE }); // standing on the torch tile

  // Tick 1 retargets (the scan is immediate); ticks 2..1500 channel 1499 ms.
  const early = tickMany([crawler], ctx, 1500);
  assert.deepEqual(early, [], 'no events mid-channel');
  assert.equal(crawler.ai.channelMs, 1499, 'the channel accrues 1 ms per tick');
  assert.equal(lightsFor(registry, 'farm').length, 1, 'the torch is still lit mid-channel');
  assert.equal(crawler.xVelocity, 0, 'the channel halts the crawler');
  assert.equal(crawler.position.x, 3 * SIM_TILE, 'a channeling crawler does not move');

  // Ticks 1501..3001: the channel reaches 3000 ms and the torch dies.
  const done = tickMany([crawler], ctx, 1501);
  const snuffs = done.filter((e) => e.type === 'torchSnuffed');
  assert.equal(snuffs.length, 1, 'exactly one torchSnuffed event');
  assert.equal(snuffs[0].lightId, torch.id);
  assert.equal(lightsFor(registry, 'farm').length, 0, 'the snuffed torch is gone from the registry (Q-149)');
  assert.equal(getSafetyStateExcluding(registry, 'farm', 3, 3, {}).tier, 'none', 'nothing covers the tile anymore');
});

check('the snuff channel resets when the crawler steps off the torch tile', () => {
  const registry = createLightRegistry();
  placeLight(registry, { locationKey: 'farm', x: 3, y: 3, kind: 'torch' });
  const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(20, 20)));
  const crawler = new BlightCrawler({ x: 3 * SIM_TILE, y: 3 * SIM_TILE });

  tickMany([crawler], ctx, 101); // tick 1 retargets; ticks 2..101 channel 100 ms
  assert.equal(crawler.ai.channelMs, 100);

  teleport(crawler, 4, 3); // step off the torch tile
  tickMany([crawler], ctx, 1);
  assert.equal(crawler.ai.channelMs, 0, 'off-torch: the channel resets');

  teleport(crawler, 3, 3); // back on the torch tile
  tickMany([crawler], ctx, 1);
  assert.equal(crawler.ai.channelMs, 1, 'a fresh channel starts on re-arrival');
  assert.equal(lightsFor(registry, 'farm').length, 1, 'the torch survives the aborted channel');
});

check('Blight-Crawler blights a crop on arrival: counter +1 and a one-day push-back; the second visit destroys it', () => {
  const ctx = makeWorldCtx(
    createLightRegistry(),
    makeLocationStub(
      makePlayerStub(20, 20),
      new Map([[tileKey(5, 5), { crop: makeCropStub({ dayOfCurrentPhase: 2 }), tile: { x: 5, y: 5 } }]]),
    ),
  );
  const crop = ctx.location.getTerrainFeatureAt(5, 5).crop;
  const crawler = new BlightCrawler({ x: 5 * SIM_TILE, y: 5 * SIM_TILE });

  const first = tickMany([crawler], ctx, 1); // the arrival tick
  assert.equal(first.filter((e) => e.type === 'cropBlighted').length, 1, 'arrival blights');
  assert.equal(crop.blightCount, 1);
  assert.equal(crop.dayOfCurrentPhase, 1, 'the blight pushes growth back one day');

  const stay = tickMany([crawler], ctx, 5); // staying on the episode tile is a no-op
  assert.deepEqual(
    stay.filter((e) => e.type === 'cropBlighted' || e.type === 'cropDestroyed'),
    [],
    'no repeat blight while standing',
  );
  assert.equal(crop.blightCount, 1);

  teleport(crawler, 6, 5); // leave the tile
  tickMany([crawler], ctx, 1);
  assert.equal(crawler.ai.cropEpisodeTile, null, 'off-crop: the episode re-arms');

  teleport(crawler, 5, 5); // re-arrive: the crop's SECOND visit
  const second = tickMany([crawler], ctx, 1);
  assert.equal(second.filter((e) => e.type === 'cropDestroyed').length, 1);
  assert.equal(crop.blightCount, 2);
  assert.equal(crop.dead, true, 'destroyed on the second blight');
});

check('a phase-0 crop stays at 0 — the one-day push is the documented no-op at the phase floor', () => {
  const ctx = makeWorldCtx(
    createLightRegistry(),
    makeLocationStub(
      makePlayerStub(20, 20),
      new Map([[tileKey(5, 5), { crop: makeCropStub({ dayOfCurrentPhase: 0 }), tile: { x: 5, y: 5 } }]]),
    ),
  );
  const crop = ctx.location.getTerrainFeatureAt(5, 5).crop;
  const crawler = new BlightCrawler({ x: 5 * SIM_TILE, y: 5 * SIM_TILE });

  const events = tickMany([crawler], ctx, 1);
  assert.equal(events.filter((e) => e.type === 'cropBlighted').length, 1, 'the blight still lands');
  assert.equal(crop.blightCount, 1, 'the counter still moves');
  assert.equal(crop.dayOfCurrentPhase, 0, 'the push clamps at the phase floor - the documented no-op (Q-148)');
});

check('a mature crop is past the blight rule — no episode arms, the counter never moves', () => {
  const ctx = makeWorldCtx(
    createLightRegistry(),
    makeLocationStub(
      makePlayerStub(20, 20),
      new Map([[tileKey(5, 5), { crop: makeCropStub({ mature: true }), tile: { x: 5, y: 5 } }]]),
    ),
  );
  const crop = ctx.location.getTerrainFeatureAt(5, 5).crop;
  const crawler = new BlightCrawler({ x: 5 * SIM_TILE, y: 5 * SIM_TILE });

  const events = tickMany([crawler], ctx, 3);
  assert.deepEqual(events, []);
  assert.equal(crop.blightCount, 0);
  assert.equal(crawler.ai.cropEpisodeTile, null, 'no episode arms on a mature crop');
});

check('a LIT crop is never rushed: light on the crop tile makes it untargetable and unblightable', () => {
  const registry = createLightRegistry();
  const torch = placeLight(registry, { locationKey: 'farm', x: 5, y: 5, kind: 'torch' }); // small, r3.0
  const ctx = makeWorldCtx(
    registry,
    makeLocationStub(
      makePlayerStub(20, 20),
      new Map([[tileKey(5, 5), { crop: makeCropStub({ dayOfCurrentPhase: 2 }), tile: { x: 5, y: 5 } }]]),
    ),
  );
  const crop = ctx.location.getTerrainFeatureAt(5, 5).crop;
  const crawler = new BlightCrawler({ x: 5 * SIM_TILE, y: 5 * SIM_TILE }); // standing right on it

  const events = tickMany([crawler], ctx, 1);
  assert.equal(crawler.ai.cropTiles.length, 0, 'the lit crop is not an unlit-crop target');
  assert.equal(crawler.ai.torchTarget, torch.id, 'the lone torch on the tile is still snuffable');
  assert.deepEqual(
    events.filter((e) => e.type === 'cropBlighted' || e.type === 'cropDestroyed'),
    [],
    'no blight on a lit crop',
  );
  assert.equal(crop.blightCount, 0);
  assert.equal(crop.dayOfCurrentPhase, 2, 'growth untouched');
  assert.equal(crawler.ai.cropEpisodeTile, null, 'the episode gate treats a lit crop like a gone one');

  // A hard-tier cover (the ward) untargets and unblights just the same.
  removeLight(registry, torch);
  placeLight(registry, { locationKey: 'farm', x: 5, y: 5, kind: 'ward' }); // hard, r5.5
  tickMany([crawler], ctx, 2);
  assert.equal(crop.blightCount, 0, 'no blight under the ward either');
  assert.equal(crawler.ai.cropEpisodeTile, null, 'no episode arms under the ward');
});

check('the crawler picks the NEAREST of torch and crop; an exact distance tie goes to the torch', () => {
  // Crop strictly closer (1 tile left) than the torch (4 tiles right): it steps LEFT, onto the crop.
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'farm', x: 12, y: 5, kind: 'torch' }); // r3.0, clear of the crop
    const ctx = makeWorldCtx(
      registry,
      makeLocationStub(
        makePlayerStub(20, 20),
        new Map([[tileKey(7, 5), { crop: makeCropStub({ dayOfCurrentPhase: 2 }), tile: { x: 7, y: 5 } }]]),
      ),
    );
    const crawler = new BlightCrawler({ x: 8 * SIM_TILE, y: 5 * SIM_TILE });
    tickMany([crawler], ctx, 1); // retarget + pick
    assert.equal(crawler.ai.cropTarget.x, 7, 'the scan sees the unlit crop');
    assert.ok(crawler.ai.torchTarget != null, 'the scan also sees the lone torch');
    assert.equal(crawler.moveLeft, true, 'nearest-of-union: the crop (1 tile) beats the torch (4)');
    assert.equal(crawler.moveRight, false);
  }
  // Torch strictly closer (1 tile right) than the crop (5 tiles right): it steps RIGHT, onto the torch.
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'farm', x: 9, y: 5, kind: 'torch' });
    const ctx = makeWorldCtx(
      registry,
      makeLocationStub(
        makePlayerStub(20, 20),
        new Map([[tileKey(13, 5), { crop: makeCropStub({ dayOfCurrentPhase: 2 }), tile: { x: 13, y: 5 } }]]),
      ),
    );
    const crawler = new BlightCrawler({ x: 8 * SIM_TILE, y: 5 * SIM_TILE });
    tickMany([crawler], ctx, 1);
    assert.equal(crawler.moveRight, true, 'nearest-of-union: the torch (1 tile) beats the crop (5)');
    assert.equal(crawler.moveLeft, false);
  }
  // Exact tie (2 tiles each way, the crop clear of the torch's r3.0): the torch wins the tie-break.
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'farm', x: 6, y: 5, kind: 'torch' });
    const ctx = makeWorldCtx(
      registry,
      makeLocationStub(
        makePlayerStub(20, 20),
        new Map([[tileKey(10, 5), { crop: makeCropStub({ dayOfCurrentPhase: 2 }), tile: { x: 10, y: 5 } }]]),
      ),
    );
    const crawler = new BlightCrawler({ x: 8 * SIM_TILE, y: 5 * SIM_TILE });
    tickMany([crawler], ctx, 1);
    assert.equal(crawler.moveLeft, true, 'exact tie: the torch wins - snuffing is the destructive goal');
    assert.equal(crawler.moveRight, false);
  }
});

check('Wisp-Lure holds still while disguised; the inclusive 2.5-tile boundary releases a one-shot lunge', () => {
  const registry = createLightRegistry();
  const player = makePlayerStub(14, 10); // 4 tiles away — outside the range
  const ctx = makeWorldCtx(registry, makeLocationStub(player));
  const wisp = new WispLure({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });

  const idle = tickMany([wisp], ctx, 10);
  assert.deepEqual(idle, [], 'no lunge while the player is outside 2.5 tiles');
  assert.equal(wisp.position.x, 10 * SIM_TILE, 'stationary while disguised');
  assert.equal(wisp.disguised, true);

  // Exactly 2.5 tiles: the no-lunge arm is `dist > range`, so the boundary itself fires.
  player.tile = { x: 12.5, y: 10 };
  player.position = { x: 12.5 * SIM_TILE, y: 10 * SIM_TILE };
  player.standingPixel = { x: 12.5 * SIM_TILE + 32, y: 10 * SIM_TILE + 32 };
  const lunge = tickMany([wisp], ctx, 1);
  assert.equal(lunge.filter((e) => e.type === 'wispLunged').length, 1, 'the lunge fires at exactly 2.5 tiles');
  assert.equal(wisp.disguised, false, 'the disguise drops on release');
  assert.equal(wisp.ai.lunged, true, 'the one-shot flag is set');
  assert.equal(wisp.xVelocity, 4, 'the 8 px impulse damps by slipperiness 2 on the lunge tick');
  assert.ok(wisp.position.x > 10 * SIM_TILE, 'the impulse integrates while the disguise drops');

  // Revealed: it chases — the lunge never fires twice.
  const beforeChase = wisp.position.x;
  const chase = tickMany([wisp], ctx, 5);
  assert.equal(chase.filter((e) => e.type === 'wispLunged').length, 0, 'the lunge is one-shot');
  assert.ok(wisp.position.x > beforeChase, 'the chase carries it toward the player');

  // Just outside the boundary: 2.6 tiles — no lunge.
  const wisp2 = new WispLure({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });
  const ctx2 = makeWorldCtx(createLightRegistry(), makeLocationStub(makePlayerStub(12.6, 10)));
  tickMany([wisp2], ctx2, 5);
  assert.equal(wisp2.disguised, true, '2.6 tiles is outside the 2.5-tile range');
});

check('The Hollowed halts at the outer edge of a Hard Safe Zone: one-shot standoff with hysteresis, faces the player', () => {
  const registry = createLightRegistry();
  const ward = placeLight(registry, { locationKey: 'farm', x: 5, y: 5, kind: 'ward' }); // hard, r5.5
  const player = makePlayerStub(5, 5); // standing inside the ward
  const ctx = makeWorldCtx(registry, makeLocationStub(player));
  const hollowed = new Hollowed({ x: 12 * SIM_TILE, y: 5 * SIM_TILE });

  // The walk-in: tile 11 sits outside the ward's 5.5-tile reach, tile 10 inside — the
  // next-step probe blocks on tile 11 and the standoff fires there.
  const events = tickMany([hollowed], ctx, 60);
  assert.equal(events.filter((e) => e.type === 'standoff').length, 1, 'the standoff event is one-shot');
  assert.equal(hollowed.tile.x, 11, 'it halts on the outer edge tile');
  assert.equal(hollowed.xVelocity, 0, 'halted');
  assert.equal(hollowed.yVelocity, 0);
  assert.equal(hollowed.facingDirection, FACING.LEFT, 'it faces the player');

  const blockedX = hollowed.position.x;
  const more = tickMany([hollowed], ctx, 10); // still blocked: no repeat
  assert.equal(more.filter((e) => e.type === 'standoff').length, 0, 'hysteresis: no repeat while blocked');
  assert.equal(hollowed.position.x, blockedX, 'the standoff holds position');

  // The block lifts: the hysteresis clears and the chase resumes.
  removeLight(registry, ward);
  tickMany([hollowed], ctx, 3);
  assert.equal(hollowed.ai.standoff, false, 'the hysteresis clears when unblocked');
  assert.ok(hollowed.position.x < blockedX, 'it steps past the edge once the zone is gone');
});

check('the Hollowed probes the tile its OWN step rule lands on: an |dx|==|dy| tie probes vertically', () => {
  const registry = createLightRegistry();
  const ward = placeLight(registry, { locationKey: 'farm', x: 5, y: 5, kind: 'ward' }); // hard, r5.5
  const player = makePlayerStub(4, 9);
  const ctx = makeWorldCtx(registry, makeLocationStub(player));
  // The tie geometry: Hollowed (6,11), player (4,9) - dx=dy=-2, an exact tie. The ward edge
  // (r5.5 from (5,5)) covers the VERTICAL step tile (6,10) [hypot(1,5) = 5.099] but NOT the
  // horizontal one (5,11) [6.0]. The probe must cover the tile stepToward lands on (its tie
  // rule is vertical-first), so the standoff fires on the tie.
  const hollowed = new Hollowed({ x: 6 * SIM_TILE, y: 11 * SIM_TILE });

  const events = tickMany([hollowed], ctx, 1);
  assert.equal(events.filter((e) => e.type === 'standoff').length, 1, 'the tie step is blocked by the ward edge');
  assert.equal(hollowed.tile.x, 6, 'it holds position');
  assert.equal(hollowed.tile.y, 11);
  assert.equal(hollowed.ai.standoff, true);

  // The block lifts: the tie step goes vertical, matching stepToward's own rule.
  removeLight(registry, ward);
  tickMany([hollowed], ctx, 1);
  assert.equal(hollowed.ai.standoff, false, 'the hysteresis clears');
  assert.equal(hollowed.moveUp, true, 'unblocked tie: the step goes vertical (dy < 0)');
});

check('a lone torch (small tier) does NOT block the Hollowed — only hard/absolute cover does', () => {
  const registry = createLightRegistry();
  placeLight(registry, { locationKey: 'farm', x: 5, y: 5, kind: 'torch' }); // small, r3.0
  const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(5, 5)));
  const hollowed = new Hollowed({ x: 9 * SIM_TILE, y: 5 * SIM_TILE });

  const startX = hollowed.position.x;
  const events = tickMany([hollowed], ctx, 20);
  assert.equal(events.filter((e) => e.type === 'standoff').length, 0, 'no standoff against a small-tier torch');
  assert.ok(hollowed.position.x < startX, 'it walks toward the player past the torch tier');
});

check('Deep-Dweller holds its ore tile at the default exact-tile threshold; a wider threshold engages the chase', () => {
  const ctx = makeWorldCtx(createLightRegistry(), makeLocationStub(makePlayerStub(10, 10))); // 2 tiles away

  const dweller = new DeepDweller({ x: 8 * SIM_TILE, y: 8 * SIM_TILE });
  const startX = dweller.position.x;
  tickMany([dweller], ctx, 20);
  assert.equal(dweller.position.x, startX, 'the guard holds its tile at threshold 0');

  const hunter = new DeepDweller({ x: 8 * SIM_TILE, y: 8 * SIM_TILE, moveTowardPlayerThreshold: 3 });
  tickMany([hunter], ctx, 1);
  assert.ok(hunter.position.y > 8 * SIM_TILE, 'within threshold 3 it steps toward the player (tie → vertical-first)');
});

check('stun and invincibility decay per tick (clamped at 0); a stun freezes movement AND the channel', () => {
  const registry = createLightRegistry();
  placeLight(registry, { locationKey: 'farm', x: 3, y: 3, kind: 'torch' });
  const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(20, 20)));

  // Movement arm: a crawler mid-walk toward the torch freezes while stunned.
  const crawler = new BlightCrawler({ x: 8 * SIM_TILE, y: 3 * SIM_TILE });
  tickMany([crawler], ctx, 1); // retarget + first step toward the torch (moveLeft)
  const walkingX = crawler.position.x;
  assert.ok(walkingX < 8 * SIM_TILE, 'unstopped, it steps toward the torch');
  crawler.stunTime = 50;
  crawler.invincibleCountdown = 30;
  tickMany([crawler], ctx, 50); // fully stunned
  assert.equal(crawler.position.x, walkingX, 'a stunned crawler does not move');
  assert.equal(crawler.stunTime, 0, 'the stun decays to exactly 0');
  assert.equal(crawler.invincibleCountdown, 0, 'the invincibility clamps at 0, never negative');
  assert.equal(crawler.isInvincible(), false);
  tickMany([crawler], ctx, 1);
  assert.ok(crawler.position.x < walkingX, 'the chase resumes once the stun lifts');

  // Channel arm: a stunned crawler on the torch tile freezes its channel.
  const chiller = new BlightCrawler({ x: 3 * SIM_TILE, y: 3 * SIM_TILE });
  tickMany([chiller], ctx, 6); // tick 1 retargets; ticks 2..6 channel 5 ms
  assert.equal(chiller.ai.channelMs, 5);
  chiller.stunTime = 100;
  tickMany([chiller], ctx, 100);
  assert.equal(chiller.ai.channelMs, 5, 'the channel is frozen under stun');
  assert.equal(lightsFor(registry, 'farm').length, 1, 'the torch is untouched');
});

check('tickMonsters syncs currentLocation from the world context and tolerates a player-less location', () => {
  const location = makeLocationStub(null); // no player, no farmers
  const ctx = makeWorldCtx(createLightRegistry(), location);
  const crawler = new BlightCrawler({ x: 3 * SIM_TILE, y: 3 * SIM_TILE });
  assert.equal(crawler.currentLocation, null, 'a fresh monster has no location yet');

  const events = tickMany([crawler], ctx, 5);
  assert.equal(crawler.currentLocation, location, 'the null-sync mirrors addCharacter');
  assert.deepEqual(events, [], 'a player-less, target-less location produces nothing');
  assert.equal(crawler.position.x, 3 * SIM_TILE, 'nothing moves without a target');
});

// ---------------------------------------------------------------------------
// Chunk 3 fixtures: the combat resolver rig (combatResolver.js + the Farmer damage seams)
// ---------------------------------------------------------------------------

/**
 * A real GameLocation with the stub map the combat code needs (verify-combat's rig): `tileSize 64`,
 * a Buildings-less map so damage LOS never blocks, and the neutral scripted rng as `Game1.random`
 * (defaults: `NextDouble` 0.99 — never a crit, never a miss; `NextMin` the low end; `Next` 0).
 * @returns {GameLocation}
 */
function makeCombatLocation() {
  const location = new GameLocation('Maps\\CombatTest', 'CombatTest');
  location.tileSize = 64;
  location.setMap({
    layerWidth: 20,
    layerHeight: 20,
    tileSize: 64,
    getTile() {
      return null; // no tiles at all: no LOS blockers, no ground properties
    },
    hasTileAt() {
      return false; // no Buildings tile ever blocks damage LOS
    },
    getTileIndexAt() {
      return -1;
    },
  });
  location.game1Random = scriptedRandom();
  return location;
}

/**
 * The M4 player the resolver and the damage seams read: standing at the origin facing right, tile
 * size 64, no collisions, the M4 bars (100 stamina — the ctor default stays 270; the demo passes
 * 100, Player.js). Health defaults to 100 (Farmer.js L608).
 * @param {object} [options] extra Farmer ctor options (e.g. `game1Random`)
 */
function makeCombatFarmer(options = {}) {
  return new Farmer({ tileSize: 64, stamina: 100, collides: () => false, facing: FACING.RIGHT, ...options });
}

/**
 * The full resolver rig: a location, a farmer holding one sword tier, and the monsters. The farmer
 * at (0,0) facing RIGHT — the sword area covers x [56,120) × y [-32,32) (getAreaOfEffect's
 * non-dagger right arm anchors to the wielder's box and the y band centers on the standing pixel;
 * the aim x is unread in horizontal facings); a monster at (64,0) has box [72,120)×[16,48) —
 * overlap. `currentLocation` is wired by `addCharacter` (the demo's seam).
 * @param {{ tier?: string, monsters?: object[], farmerOptions?: object }} [options]
 */
function makeCombatRig(options = {}) {
  const location = makeCombatLocation();
  const farmer = makeCombatFarmer(options.farmerOptions);
  const sword = createSword(options.tier ?? 'rusty');
  farmer.currentTool = sword;
  farmer.lastClick = { x: 0, y: 0 };
  location.addCharacter(farmer);
  for (const monster of options.monsters ?? []) location.addCharacter(monster);
  return { location, farmer, sword };
}

/**
 * One resolver swing at the rig's geometry — the press path's tool pixel (120, 32) facing right.
 * @param {object} rig from {@link makeCombatRig}
 * @param {object} [opts] resolver opts (e.g. an explicit drop `rng`)
 */
function swingAt(rig, opts = {}) {
  return resolveMonsterSwing(rig.location, rig.sword, rig.farmer, {
    x: 120,
    y: 32,
    facingDirection: FACING.RIGHT,
    ...opts,
  });
}

// ---------------------------------------------------------------------------
// Chunk 3: the combat resolver — Hollowed immunity, knockback resistance, M4 loot,
// the Wisp contact drain, and the Farmer 0-HP seam
// ---------------------------------------------------------------------------

check('The Hollowed resists non-warded swords: 0 damage, a 2s stun and a /3 knockback instead', () => {
  const hollowed = new Hollowed({ x: 64, y: 0 }); // box [72,120)×[16,48) — inside the swing area
  const rig = makeCombatRig({ tier: 'rusty', monsters: [hollowed] });

  const result = swingAt(rig);
  // Trajectory: farmer standingPixel (32,32) vs the monster box center (96,32) → offset (64,0) →
  // normalized (1,0) → ×(50 + NextMin(-20,20) → -20) = (30, 0). The Hollowed's knockback
  // multiplier is 1, and the non-warded arm applies the base's /3: xVelocity trunc(30/3) = 10.
  assert.equal(result.dealt, 0, 'the resisted arm landed no HP damage');
  assert.equal(result.didDamage, true, 'the sweep still ran — the source arms didAnyDamage before takeDamage');
  assert.equal(hollowed.health, 90, 'HP is untouched by the non-warded arm');
  assert.equal(hollowed.stunTime, 2000, 'the 2s stun landed (HOLLOWED_STUN_MS, above the 50ms snap)');
  assert.equal(hollowed.xVelocity, 10, 'knockback /3: trunc(30/3)');
  assert.equal(hollowed.yVelocity, 0);
  assert.deepEqual(result.resisted, [hollowed], 'the hit is reported as resisted');
  assert.deepEqual(result.stunned, [hollowed]);
  assert.deepEqual(result.knockedBack, [hollowed]);
  assert.deepEqual(result.killed, []);
  assert.equal(result.hits[0].dealt, 0, 'takeDamage returned 0 — resisted, not missed');
  assert.equal(result.hits[0].missed, false, 'the Hollowed never makes a miss roll (-1)');
});

check('The Warded Sword kills The Hollowed in exactly three swings (90 HP / 30 fixed)', () => {
  const hollowed = new Hollowed({ x: 64, y: 0 });
  const rig = makeCombatRig({ tier: 'warded', monsters: [hollowed] });

  // Swing 1: damage roll NextMin(30,31) → 30, crit 0.99 ≥ 0.02 (no crit), attack 0 → 30 landed.
  const first = swingAt(rig);
  assert.equal(hollowed.health, 60);
  assert.equal(first.dealt, 30);
  assert.deepEqual(first.resisted, [], 'a warded hit is never resisted');
  hollowed.invincibleCountdown = 0; // clear the 225ms post-hit window between swings

  const second = swingAt(rig);
  assert.equal(hollowed.health, 30);
  assert.equal(second.dealt, 30);
  hollowed.invincibleCountdown = 0;

  const third = swingAt(rig);
  assert.equal(hollowed.health, 0);
  assert.equal(third.dealt, 30);
  assert.deepEqual(third.killed, [hollowed], 'the kill is reported');
  assert.equal(rig.location.characters.includes(hollowed), false, 'onMonsterKilled removes the dead monster');
  assert.equal(rig.location.characters.includes(rig.farmer), true, 'the farmer stays');
});

check("The Deep-Dweller's 0.25 knockback multiplier truncates the impulse to a 2px/frame shove", () => {
  const dweller = new DeepDweller({ x: 64, y: 0 });
  const rig = makeCombatRig({ tier: 'rusty', monsters: [dweller] });

  const result = swingAt(rig);
  // Same geometry as the Hollowed test: trajectory (30, 0) before scaling. The Deep-Dweller's
  // 0.25 → 7.5 → the sweep's trunc cast → 7 → the base's /3 → trunc(7/3) = 2 — vs 10 at ×1
  // (verify-combat's precedent). The 8 fixed damage lands: 65 − 8 = 57.
  assert.equal(dweller.health, 57, '65 - 8 (rusty fixed damage, no crit under 0.99)');
  assert.equal(result.dealt, 8);
  assert.equal(dweller.xVelocity, 2, 'trunc(30 × 0.25 / 3) = 2 — the heavy resistance');
  assert.equal(dweller.yVelocity, 0);
  assert.deepEqual(result.knockedBack, [dweller], 'knockback 1 > 0 and slipperiness 2 ≠ -1');
  assert.deepEqual(result.resisted, []);
  assert.deepEqual(result.stunned, [], 'stunTime 0 snaps under the 50ms floor');
  assert.deepEqual(result.killed, []);
});

check('the resolver rolls the archetype drop table on kills: 2 Shadow Dust, Moon-Bloom skipped', () => {
  const hollowed = new Hollowed({ x: 64, y: 0 });
  const rig = makeCombatRig({ tier: 'warded', monsters: [hollowed] });

  // Explicit drop rng, independent of the location's: doubles default 0.99 → Shadow Dust (100%)
  // drops, Moon-Bloom (30%) skips; the count roll NextMin(2,3) falls to its low end 2.
  const dice = scriptedRandom();
  let result = null;
  for (let i = 0; i < 3; i++) {
    result = swingAt(rig, { rng: dice });
    hollowed.invincibleCountdown = 0;
  }
  assert.equal(hollowed.health, 0, 'three warded swings killed it');
  assert.deepEqual(result.drops, [
    { itemId: ITEM_SHADOW_DUST, stack: 1 },
    { itemId: ITEM_SHADOW_DUST, stack: 1 },
  ], '2 × Shadow Dust @ 100%, one record per piece');
  const dust = rig.location.debris.filter((d) => d.itemId === ITEM_SHADOW_DUST);
  assert.equal(dust.length, 2, 'each record became one debris chunk (spawnObjectDebris)');
  assert.equal(
    rig.location.debris.filter((d) => d.itemId === ITEM_MOON_BLOOM).length,
    0,
    'the 30% Moon-Bloom skipped under the neutral 0.99',
  );
});

check('the Wisp-Lure contact drain lands with the hit, gates on i-frames, and clamps without exhaustion', () => {
  const location = makeCombatLocation();
  // Farmer rng, in consumption order: checkDamage's pre-jitter NextMin(-3,3), then takeDamage's
  // jitter NextMin(-1,1). Both queue empty afterwards; every later roll falls to its neutral end.
  const farmer = makeCombatFarmer({ game1Random: scriptedRandom({ ints: [-3, -1] }) });
  // Contact geometry: the wisp at (32,0) has box [40,88)×[16,48) — it overlaps the farmer's
  // [8,56)×[16,48). (64,0) would NOT: box intersection is the gate, not sword reach.)
  const wisp = new WispLure({ x: 32, y: 0 });
  location.addCharacter(farmer);
  location.addCharacter(wisp);

  // First contact: 12 − 3 = 9, then 9 − 1 = 8 (defense 0 skips the halving roll) → 100 − 8 = 92 HP.
  // The drain lands with the hit: 100 − 10 = 90 stamina.
  farmer.checkDamage(location);
  assert.equal(farmer.health, 92, '12 dmg + NextMin(-3,3) → -3, + NextMin(-1,1) → -1 → 8');
  assert.equal(farmer.stamina, 90, 'the 10-point drain landed with the hit');
  assert.equal(farmer.isDowned, false);
  assert.equal(farmer.exhausted, false, 'the drain never arms exhaustion');

  // Second contact inside the 1200ms i-frame window: `hitLands` is false (canBeDamaged reads
  // false the moment the first hit armed the window), so neither damage nor drain lands again.
  farmer.checkDamage(location);
  assert.equal(farmer.health, 92, 'the i-frames gate the second hit');
  assert.equal(farmer.stamina, 90, 'and the drain is gated with it');

  // The clamp: a 10-point drain from 5 stamina loses exactly 5, floors at 0, raises no fail.
  const drained = makeCombatFarmer();
  drained.stamina = 5;
  assert.equal(drained.drainStamina(10), 5, 'only what the bar held is lost');
  assert.equal(drained.stamina, 0, 'clamped at 0, never negative');
  assert.equal(drained.exhausted, false);
  assert.equal(drained.isDowned, false, 'stamina alone never triggers the Cozy Fail State');
  assert.equal(drained.drainStamina(0), 0, 'zero drains nothing');
  assert.equal(drained.drainStamina(-5), 0, 'negative drains nothing');
});

check('the 0-HP seam: health floors at 0 and arms `isDowned` for the Cozy Fail State', () => {
  const farmer = makeCombatFarmer({ game1Random: scriptedRandom() });
  // Jitter NextMin(-25,25) falls to its low end -25 → 200 − 25 = 175 → health max(0, 100−175) = 0.
  farmer.takeDamage(200, false, null);
  assert.equal(farmer.health, 0, 'health floors at 0, never negative');
  assert.equal(farmer.isDowned, true, 'the fail-state trigger is armed (Chunk 5 reads and clears it)');
  assert.equal(farmer.temporarilyInvincible, true, 'the hit still arms the 1200ms i-frame window');
});

check('sword swings cost 0 stamina (the tools\' flat 2 is pinned in verify-tools/forestry/mining)', () => {
  const hollowed = new Hollowed({ x: 64, y: 0 });
  const rig = makeCombatRig({ tier: 'rusty', monsters: [hollowed] });
  assert.equal(rig.farmer.stamina, 100, 'the M4 bar starts full');
  swingAt(rig);
  assert.equal(
    rig.farmer.stamina,
    100,
    'MeleeWeapon carries no stamina code at all; the resolver never touches the bar',
  );
});

// ---------------------------------------------------------------------------
// Q-153: the archetype gate in Monster.update
// ---------------------------------------------------------------------------

/**
 * The location stub {@link Monster#update}'s bounds arm and farmer gate read: the display size,
 * the `farmers` alias and a `removeCharacter` spy. Everything else the ported update touches is
 * on the monster itself.
 * @param {object|null} player
 */
function makeUpdateStub(player) {
  return {
    displayWidth: 1000,
    displayHeight: 1000,
    farmers: player ? [player] : [],
    removed: [],
    removeCharacter(who) {
      this.removed.push(who);
    },
  };
}

check('Q-153: a tagged monster\'s update skips timer decay, the farmer gate and behaviorAtGameTick', () => {
  const crawler = new BlightCrawler({ x: 64, y: 64 });
  crawler.invincibleCountdown = 500;
  crawler.stunTime = 300;
  let behaviorCalls = 0;
  crawler.behaviorAtGameTick = () => {
    behaviorCalls++;
  };
  // A farmer standing right next to it: the untagged path would chase, but the tagged path
  // never reaches `behaviorAtGameTick` at all.
  const loc = makeUpdateStub(makePlayerStub(1, 1));
  crawler.update(0.5, loc);
  assert.equal(crawler.invincibleCountdown, 500, 'no invincibility decay — tickMonsters owns the timer');
  assert.equal(crawler.stunTime, 300, 'no stun decay — tickMonsters owns the timer');
  assert.equal(behaviorCalls, 0, 'behaviorAtGameTick never runs for a tagged monster');
  assert.equal(crawler.position.x, 64, 'no movement from the ported chase path');
  assert.equal(crawler.position.y, 64, 'no movement from the ported chase path');
  assert.equal(crawler.initializedForLocation, true, 'the init flag still flips (kept for every monster)');
  assert.deepEqual(loc.removed, [], 'in bounds, nothing is removed');
});

check('Q-153: the tagged bounds arm still removes an out-of-map monster', () => {
  const crawler = new BlightCrawler({ x: -10, y: 64 });
  const loc = makeUpdateStub(null);
  crawler.update(0.001, loc);
  assert.equal(loc.removed.length, 1, 'x < 0 → removeCharacter (L733-736)');
  assert.equal(loc.removed[0], crawler);
  assert.equal(crawler.initializedForLocation, true, 'the init flag still flips');
});

check('Q-153: an untagged monster (GreenSlime) keeps the full ported update path', () => {
  const slime = new GreenSlime({
    position: { x: 64, y: 64 },
    mineLevel: 1,
    game1Random: scriptedRandom(),
  });
  assert.equal(slime.archetype, undefined, 'the tag is what gates the ported path');
  slime.invincibleCountdown = 500;
  let behaviorCalls = 0;
  slime.behaviorAtGameTick = () => {
    behaviorCalls++;
  };
  const loc = makeUpdateStub(makePlayerStub(1, 1));
  slime.update(0.5, loc);
  assert.equal(slime.invincibleCountdown, 0, '500ms of invincibility decayed by 500ms of dt');
  assert.equal(behaviorCalls, 1, 'behaviorAtGameTick ran — the ported chase path is untouched');
  assert.equal(slime.stunTime, 0, 'stunTime was already 0; the behavior arm ran, not the stun arm');

  // The stun arm: stunTime decays (clamped at 0) and the behavior is skipped while stunned.
  const stunned = new GreenSlime({
    position: { x: 64, y: 64 },
    mineLevel: 1,
    game1Random: scriptedRandom(),
  });
  stunned.stunTime = 300;
  let stunnedCalls = 0;
  stunned.behaviorAtGameTick = () => {
    stunnedCalls++;
  };
  stunned.update(0.5, makeUpdateStub(makePlayerStub(1, 1)));
  assert.equal(stunned.stunTime, 0, '300 - 500 clamps to 0 (L713-716)');
  assert.equal(stunnedCalls, 0, 'stunned monsters skip behaviorAtGameTick (L706-716)');
});

// ---------------------------------------------------------------------------
// Chunk 5 — the Cozy Fail State (cozyFail.js): the penalty math both fail triggers share.
//
// The resolver is pure orchestration over a duck-typed farmer — the gold/item counts come from
// `faintPenalty` (both caps live there), the loss skips the six starter-gear slots and any
// tool-duck-typed item, and the rescue heal restores health (stamina is the wake's, returned as
// `wakeStamina`). The shell's `pendingFail` guard is game.js wiring, not tested here.
// ---------------------------------------------------------------------------

check('resolveCozyFail: base penalty is 10% capped at 100g + 2 items, heals to full, wakes at 50', () => {
  const player = makePlayer(); // restockStartGear fills slots 0-5 (Hoe/can/seeds/Pickaxe/Axe/sword)
  player.money = 1000;
  player.health = 0;
  player.isDowned = true;
  const itemA = createDebrisItem(ITEM_SHADOW_DUST, 1); // losable carried items, slots 6-7
  const itemB = createDebrisItem(ITEM_IRON_ORE, 1);
  player.items.add(itemA);
  player.items.add(itemB);

  const summary = resolveCozyFail(
    { farmer: player, errands: { completed: [] } },
    { reason: 'downed', rng: createRandomFromSeeds(11), toolSlotCount: 6 },
  );

  assert.equal(summary.reason, 'downed', 'the trigger reason is echoed back');
  assert.equal(summary.goldLost, 100, '10% of 1000 = 100, exactly at the base cap');
  assert.equal(summary.itemsLost.length, 2, 'two carried items are losable and both go');
  assert.equal(summary.wakeStamina, FAIL_WAKE_STAMINA, 'the wake stamina is the spec\'s 50');
  assert.equal(summary.fromFail, true);
  assert.equal(player.money, 900, 'the wallet drains by the penalty');
  assert.equal(player.health, player.maxHealth, 'the rescue heal restores full health');
  assert.equal(player.isDowned, false, 'the downed flag clears');
  assert.equal(player.items.indexOf(itemA), -1, 'carried item A is gone');
  assert.equal(player.items.indexOf(itemB), -1, 'carried item B is gone');
  assert.ok(player.items.items[0], 'slot 0 (the Hoe) survives');
  assert.ok(player.items.items[5], 'slot 5 (the sword) survives');
});

check('resolveCozyFail: the gold cap holds at any balance, and zero gold loses zero', () => {
  const rich = makePlayer();
  rich.money = 100000;
  resolveCozyFail({ farmer: rich, errands: { completed: [] } }, { reason: 'passOut', rng: createRandomFromSeeds(1), toolSlotCount: 6 });
  assert.equal(rich.money, 99900, 'the 100g cap holds far past 1000g');

  const poor = makePlayer();
  poor.money = 500;
  resolveCozyFail({ farmer: poor, errands: { completed: [] } }, { reason: 'passOut', rng: createRandomFromSeeds(2), toolSlotCount: 6 });
  assert.equal(poor.money, 450, '10% of 500 = 50, under the cap');

  const broke = makePlayer();
  broke.money = 0;
  resolveCozyFail({ farmer: broke, errands: { completed: [] } }, { reason: 'passOut', rng: createRandomFromSeeds(3), toolSlotCount: 6 });
  assert.equal(broke.money, 0, 'zero gold loses zero');
});

check('resolveCozyFail: Reinforced Watch halves every axis — 5% capped at 50g, one item', () => {
  const player = makePlayer();
  player.money = 1000;
  player.items.add(createDebrisItem(ITEM_SHADOW_DUST, 1));
  player.items.add(createDebrisItem(ITEM_IRON_ORE, 1));

  const summary = resolveCozyFail(
    { farmer: player, errands: { completed: ['reinforcedWatch'] } },
    { reason: 'downed', rng: createRandomFromSeeds(4), toolSlotCount: 6 },
  );
  assert.equal(summary.goldLost, 50, '5% of 1000 = 50, exactly at the reinforced cap');
  assert.equal(summary.itemsLost.length, 1, 'the perk trims the item loss to one');
  assert.equal(player.money, 950);
});

check('resolveCozyFail: the loss never reaches into the tool slots — a gear-only pack loses nothing', () => {
  const player = makePlayer(); // six tool slots, no carried items
  player.money = 1000;
  const summary = resolveCozyFail(
    { farmer: player, errands: { completed: [] } },
    { reason: 'downed', rng: createRandomFromSeeds(5), toolSlotCount: 6 },
  );
  assert.equal(summary.itemsLost.length, 0, 'no losable items — the loss stops at zero');
  assert.equal(
    player.items.items.slice(0, 6).filter(Boolean).length,
    6,
    'all six starter-gear slots survive',
  );
});

check('resolveCozyFail: a tool duck-typed out of a carry slot is never losable', () => {
  const player = makePlayer();
  player.money = 1000;
  const strayTool = { toolType: 'Pickaxe' }; // a tool past the tool slots — index alone would not protect it
  player.items.add(strayTool);
  const summary = resolveCozyFail(
    { farmer: player, errands: { completed: [] } },
    { reason: 'downed', rng: createRandomFromSeeds(6), toolSlotCount: 6 },
  );
  assert.equal(summary.itemsLost.length, 0, 'the only candidate is a tool — nothing is losable');
  assert.ok(player.items.indexOf(strayTool) >= 6, 'the stray tool survives past the tool slots');
});

check('resolveCozyFail: the loss nulls slots in place — grid length, slot indices and the tool hand survive', () => {
  const player = makePlayer();
  player.money = 1000;
  player.items.add(createDebrisItem(ITEM_SHADOW_DUST, 1));
  player.items.add(createDebrisItem(ITEM_IRON_ORE, 1));
  player.items.add(createDebrisItem(ITEM_GOLD_ORE, 1));
  const gridBefore = player.items.items.length; // the 26 starter slots + the 3 appended carries
  const slotsBefore = player.items.items.slice();
  const toolIndexBefore = player.currentToolIndex;

  const summary = resolveCozyFail(
    { farmer: player, errands: { completed: [] } },
    { reason: 'downed', rng: createRandomFromSeeds(7), toolSlotCount: 6 },
  );
  assert.equal(summary.itemsLost.length, 2, 'two of the three carried items go');
  // The old `inventory.remove` spliced the grid (Inventory.js L127): the pack shrank and every
  // later slot shifted. In-place nulling keeps the length and every index stable instead.
  assert.equal(player.items.items.length, gridBefore, 'the grid never splices or shrinks');
  assert.equal(player.currentToolIndex, toolIndexBefore, 'the tool hand never moves');
  const lostSlots = new Set(summary.itemsLost.map((it) => slotsBefore.indexOf(it)));
  for (let i = 0; i < slotsBefore.length; i++) {
    if (lostSlots.has(i)) {
      assert.equal(player.items.items[i], null, `slot ${i} is nulled in place`);
    } else {
      assert.equal(player.items.items[i], slotsBefore[i], `slot ${i} keeps its exact identity`);
    }
  }
  assert.equal(player.items.items.slice(0, 6).filter(Boolean).length, 6, 'the starter gear never moves');
});

// ---------------------------------------------------------------------------
// Q-172: The Wailer — the midnight outdoor stalker.
// ---------------------------------------------------------------------------

check('Q-172 The Wailer: 160 HP / 26 dmg / 0.78x walk / 0.6 knockback, wail numbers, drops and base fields', () => {
  const wailer = new Wailer();
  assert.equal(wailer.archetype, 'wailer');
  assert.equal(wailer.health, 160);
  assert.equal(wailer.maxHealth, 160);
  assert.equal(wailer.damageToFarmer, 26);
  assert.equal(wailer.knockbackMultiplier, 0.6);
  assert.ok(Math.abs(effectiveSpeed(wailer) - 1.56) < 1e-9, 'speed 1 + added 0.56 = 1.56');
  assert.equal(wailer.speed, 1);
  assert.ok(Math.abs(wailer.addedSpeed - 0.56) < 1e-9);
  assert.equal(wailer.screamCooldownMs, WAILER_SCREAM_COOLDOWN_MS);
  assert.equal(wailer.firstScreamMs, WAILER_FIRST_SCREAM_MS);
  assert.equal(wailer.wailRangeTiles, WAILER_WAIL_RANGE_TILES);
  assert.equal(wailer.wailWindupMs, WAILER_WAIL_WINDUP_MS);
  assert.equal(wailer.wailRadiusTiles, WAILER_WAIL_RADIUS_TILES);
  assert.equal(wailer.wailDamage, WAILER_WAIL_DAMAGE);
  assert.equal(wailer.wailStaminaDrain, WAILER_WAIL_STAMINA_DRAIN);
  assert.equal(wailer.wailing, false);
  assert.equal(wailer.wailPulse, 0);
  assert.equal(wailer.requiresWardedWeapon, undefined, 'not warded-immune — all swords hurt it');
  assert.equal(WAILER_SCREAM_COOLDOWN_MS, 12000);
  assert.equal(WAILER_FIRST_SCREAM_MS, 5000);
  assert.equal(WAILER_WAIL_RANGE_TILES, 7);
  assert.equal(WAILER_WAIL_WINDUP_MS, 1300);
  assert.equal(WAILER_WAIL_RADIUS_TILES, 5);
  assert.equal(WAILER_WAIL_DAMAGE, 14);
  assert.equal(WAILER_WAIL_STAMINA_DRAIN, 15);
  // Drops: 3 Shadow Dust @ 100% + 1 Moon-Bloom @ 50%.
  assert.equal(wailer.dropTable.length, 2);
  const all = rollMonsterDrops(wailer, scriptedRandom({ doubles: [0.0, 0.7], ints: [3, 1] }));
  assert.deepEqual(all, [
    { itemId: ITEM_SHADOW_DUST, stack: 1 },
    { itemId: ITEM_SHADOW_DUST, stack: 1 },
    { itemId: ITEM_SHADOW_DUST, stack: 1 },
  ]);
  const bonus = rollMonsterDrops(wailer, scriptedRandom({ doubles: [0.0, 0.4], ints: [3, 1] }));
  assert.equal(bonus.filter((d) => d.itemId === ITEM_MOON_BLOOM).length, 1, 'Moon-Bloom at 50%');
  // Kill math stays in the ordinary ladder: Rusty 20, Steel 9, Warded 6 hits.
  for (const [tier, hits] of [['rusty', 20], ['steel', 9], ['warded', 6]]) {
    assert.equal(Math.ceil(160 / SWORD_TIERS[tier].damage), hits, `${tier} hits to kill the Wailer`);
  }
});

check('Q-172 Wailer AI: stalks, halts only at absolute light, cries from afar, winds up and wails', () => {
  // Ambient scream beyond 7 tiles, then keeps stalking.
  {
    const registry = createLightRegistry();
    const player = makePlayerStub(30, 10);
    const ctx = makeWorldCtx(registry, makeLocationStub(player));
    const wailer = new Wailer({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });
    const events = tickMonsters([wailer], ctx, 5.1); // crosses the 5 s first-scream mark
    assert.equal(events.filter((e) => e.type === 'wailerScream').length, 1, 'ambient scream far away');
    assert.equal(events.filter((e) => e.type === 'wailerWindup').length, 0);
    assert.equal(wailer.wailing, false);
    assert.equal(wailer.ai.screamTimerMs, 12000, 'cooldown resets to 12 s');
    assert.equal(wailer.moveRight, true, 'keeps stalking toward the player');
    assert.ok(wailer.position.x > 10 * SIM_TILE, 'moved toward the farmer');
  }
  // Within 7 tiles: 1.3 s wind-up, then the wail burst event + cooldown; position held.
  {
    const registry = createLightRegistry();
    const player = makePlayerStub(14, 10); // 4 tiles away
    const ctx = makeWorldCtx(registry, makeLocationStub(player));
    const wailer = new Wailer({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });
    const startX = wailer.position.x;
    const windup = tickMonsters([wailer], ctx, 5.1);
    assert.equal(windup.filter((e) => e.type === 'wailerWindup').length, 1, 'wind-up starts');
    assert.equal(wailer.wailing, true, 'painter ring state on');
    assert.equal(wailer.wailPulse, 0);
    assert.equal(wailer.position.x, startX, 'halts during the wind-up');
    const mid = tickMonsters([wailer], ctx, 0.7);
    assert.equal(mid.filter((e) => e.type === 'wailerWailed').length, 0, 'still winding up');
    assert.ok(wailer.wailPulse > 0.5 && wailer.wailPulse < 0.6, 'wind-up pulses 0..1');
    const burst = tickMonsters([wailer], ctx, 0.7);
    const wailed = burst.find((e) => e.type === 'wailerWailed');
    assert.ok(wailed, 'wail burst fires after 1.3 s');
    assert.deepEqual(
      { radiusTiles: wailed.radiusTiles, damage: wailed.damage, staminaDrain: wailed.staminaDrain },
      { radiusTiles: 5, damage: 14, staminaDrain: 15 },
    );
    assert.equal(wailer.wailing, false, 'painter state clears on the burst');
    assert.equal(wailer.wailPulse, 0);
    assert.equal(wailer.ai.screamTimerMs, 12000, 'cooldown resets');
    // Cooldown: a 5.1 s tick leaves 6.9 s and no new scream yet.
    const quiet = tickMonsters([wailer], ctx, 5.1);
    assert.equal(quiet.filter((e) => e.type === 'wailerWindup' || e.type === 'wailerScream').length, 0);
    assert.ok(Math.abs(wailer.ai.screamTimerMs - 6900) < 1);
  }
  // Stun freezes the wind-up (existing timer gate): the burst waits for the stun to clear.
  {
    const ctx = makeWorldCtx(createLightRegistry(), makeLocationStub(makePlayerStub(14, 10)));
    const wailer = new Wailer({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });
    tickMonsters([wailer], ctx, 5.1);
    assert.equal(wailer.wailing, true);
    wailer.stunTime = 500;
    const frozen = tickMonsters([wailer], ctx, 0.6); // stun decays + skips dispatch
    assert.equal(frozen.filter((e) => e.type === 'wailerWailed').length, 0, 'stunned: no burst');
    assert.equal(wailer.wailing, true, 'wind-up remains armed');
    const finish = tickMonsters([wailer], ctx, 0.7);
    assert.equal(finish.filter((e) => e.type === 'wailerWailed').length, 0, 'only 0.7 s of the 1.3 s elapsed');
    const done = tickMonsters([wailer], ctx, 0.7);
    assert.equal(done.filter((e) => e.type === 'wailerWailed').length, 1, 'completes once unstunned');
  }
  // Absolute light blocks the stride; hard Ward and torch light do NOT.
  {
    const registry = createLightRegistry();
    seedStaticLight(registry, 'farm', 14, 10, 'porch'); // absolute, radius 7.0
    const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(14, 10)));
    const wailer = new Wailer({ x: 6 * SIM_TILE, y: 10 * SIM_TILE }); // next tile (7,10) is 7.0 from the porch
    const before = wailer.position.x;
    tickMany([wailer], ctx, 10);
    assert.equal(wailer.position.x, before, 'absolute porch light halts the Wailer');
    assert.equal(wailer.facingDirection, FACING.RIGHT, 'faces the farmer');
  }
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'farm', x: 14, y: 10, kind: 'ward' }); // hard, radius 5.5
    const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(14, 10)));
    const wailer = new Wailer({ x: 8 * SIM_TILE, y: 10 * SIM_TILE }); // next tile (9,10) is 5.0 from the ward (hard cover)
    const before = wailer.position.x;
    tickMany([wailer], ctx, 10);
    assert.ok(wailer.position.x > before, 'a Ward Post (hard) does not stop the Wailer');
  }
  {
    const registry = createLightRegistry();
    placeLight(registry, { locationKey: 'farm', x: 12, y: 10, kind: 'torch' });
    const ctx = makeWorldCtx(registry, makeLocationStub(makePlayerStub(14, 10)));
    const wailer = new Wailer({ x: 10 * SIM_TILE, y: 10 * SIM_TILE });
    const before = wailer.position.x;
    tickMany([wailer], ctx, 10);
    assert.ok(wailer.position.x > before, 'a torch (small) does not stop the Wailer');
  }
});

check('Q-172 wailerSpawnAt: midnight, Night 2+, outdoors, Beacon #3 unlit, once per night only', () => {
  const base = {
    minute: 1440, daysPlayed: 2, day1IntroDone: true, beacons: { homestead: false, woods: false, mine: false },
    isOutdoors: true, isMine: false, alreadySpawnedTonight: false,
  };
  assert.deepEqual(wailerSpawnAt(base), { spawn: true, reason: 'midnight-wailer' });
  assert.equal(wailerSpawnAt({ ...base, minute: 1439 }).spawn, false, 'before midnight');
  assert.equal(wailerSpawnAt({ ...base, minute: 1439 }).reason, 'not-midnight');
  assert.equal(wailerSpawnAt({ ...base, minute: 1559 }).spawn, true, 'still due before 2 AM');
  assert.equal(wailerSpawnAt({ ...base, minute: 1560 }).spawn, false, 'day end');
  assert.equal(wailerSpawnAt({ ...base, daysPlayed: 1 }).spawn, false, 'Night 1 safety rail untouched');
  assert.equal(wailerSpawnAt({ ...base, day1IntroDone: false }).spawn, false, 'Day-1 intro not closed');
  assert.equal(wailerSpawnAt({ ...base, beacons: { ...base.beacons, mine: true } }).reason, 'beacon-3-highway-open');
  assert.equal(wailerSpawnAt({ ...base, isOutdoors: false }).reason, 'indoors');
  assert.equal(wailerSpawnAt({ ...base, isMine: true }).reason, 'mine-bands');
  assert.equal(wailerSpawnAt({ ...base, alreadySpawnedTonight: true }).reason, 'already-spawned');
  assert.equal(wailerSpawnAt({ ...base, beacons: { ...base.beacons, homestead: true } }).spawn, true,
    'Beacon #1 does not suppress the Wailer');
  assert.deepEqual(wailerSpawnAt(), { spawn: false, reason: 'night-1-rail' }, 'defaults are safe');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);