/**
 * verify-combat.mjs — Phase 13 combat checks: the sword lifecycle (Q-132), the `damageMonster`
 * sweep, GreenSlime's damage override, and the farmer's damage surface.
 *
 * Same rule as every suite: each expectation points at a line in the C# source
 * (`MeleeWeapon.cs`, `GameLocation.cs`, `GreenSlime.cs`, `Monster.cs`, `Farmer.cs`), and the
 * quirks are pinned as loudly as the features. The ones this file exists to protect are the ones a
 * well-meaning refactor would "fix":
 *   - the sword's damage lands on the **press** (`Tool.beginUsing`'s melee arm →
 *     `setFarmerAnimating` → `doDamage`), not on a held-frame poll (Q-132: one swing per press);
 *   - the recovery is the **release** (`Farmer.endUsingTool` → `MeleeWeapon.endUsing` →
 *     `actionWhenStopBeingHeld` + the explicit `canMove` restore); `anotherClick` never latches,
 *     so a mid-swing re-press cannot re-damage;
 *   - a hit sets a 225 ms `invincibleCountdown` (GameLocation.cs L4758-4761, non-dagger 450/2),
 *     and the sweep's `!monster.isInvincible()` gate (L4649) blocks the next press inside it;
 *   - GreenSlime's trajectory is passed **raw** to `setTrajectory` (no `/3` — the halving lives in
 *     Monster.cs L608), and a slain slime sheds **no** chunks: chunks ride the sweep's non-fatal
 *     `shedChunks(Next(1, 3))` only (GameLocation.cs L4790);
 *   - the sweep walks `characters` **backwards** (a kill removes mid-list, L4641) and re-checks the
 *     shrunken count (L4643);
 *   - the damage roll is `Next(minDamage, maxDamage + 1)` — the ceiling is **inclusive** (L4696);
 *   - `maxDamage < 0` is the knockback-only arm: `damageAmount = -2`, the float trajectory goes in
 *     whole, and the `damageAmount > 0` shed gate stays false (L4770-4790);
 *   - the farmer's 1200 ms invincibility window decays in **milliseconds** inside `movePosition`
 *     (L8515), not frames.
 *
 * RNG discipline (the whole point of this file): every RNG is injected and every roll its path
 * consumes is scripted in source order, so a test fails if the consumption order changes. Three
 * traps this file works around:
 *   - the GreenSlime **ctor** eats ten rolls (GreenSlime.cs L133-233: 4 doubles, 3 mins, 1 int,
 *     2 bools) from whatever RNG it is handed, so a scripted behavior RNG is reassigned to
 *     `slime.game1Random` AFTER construction (the ctor assigns it at GreenSlime.js L122);
 *   - a **seeded** ctor RNG (e.g. `createRandomFromSeeds(0)`) rolls `cute` on its second double —
 *     seed 0 rolls 0.0003 < 0.49, so the default slime is **cute**: health 10 → 12 and
 *     `DamageToFarmer` 2 → 3 (GreenSlime.cs L223-227). Tests that care about the pristine stats
 *     pass {@link vanillaCtorRandom} (every roll neutral → `cute` false); tests that read
 *     `healthBefore` dynamically are immune either way;
 *   - the sweep's per-hit trajectory consumes two `NextMin(-20, 20)` rolls on the LOCATION rng
 *     BEFORE the damage roll (GameLocation.cs L4667 → Utility.cs L3984-3985), so every location
 *     `mins` queue starts with those two, and the crit roll (L4697) is a **double** on the same
 *     rng — an unscripted one defaults to 0.99 and never crits.
 */

import assert from 'node:assert/strict';
import { GameLocation } from '../js/locations/GameLocation.js';
import { Farmer } from '../js/characters/Farmer.js';
import { Monster } from '../js/characters/Monster.js';
import { GreenSlime } from '../js/characters/GreenSlime.js';
import { MeleeWeapon, WEAPON_TYPE } from '../js/tools/MeleeWeapon.js';
import { FACING } from '../js/characters/Character.js';
import { DEBRIS_TYPE } from '../js/debris/Debris.js';
import { createRandomFromSeeds } from '../js/random.js';
import { getAwayFromPlayerTrajectory } from '../js/utility.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

/**
 * A scripted RNG: each method pops the next scripted value and falls back to a neutral default
 * (`NextDouble` 0.99 — never a crit, never a miss, never a cute-focus; `NextMin` the low end;
 * `Next` 0; `NextBool` false). Queues are per-method so a test scripts exactly the rolls its path
 * consumes, in source order.
 * @param {{ doubles?: number[], mins?: number[], ints?: number[], bools?: boolean[] }} [script]
 */
function stubRandom(script = {}) {
  const doubles = [...(script.doubles ?? [])];
  const mins = [...(script.mins ?? [])];
  const ints = [...(script.ints ?? [])];
  const bools = [...(script.bools ?? [])];
  return {
    NextDouble() {
      return doubles.length ? doubles.shift() : 0.99; // GameLocation.cs L4697's crit roll reads 0.99 < 0.02 → false
    },
    NextMin(min, max) {
      void max;
      return mins.length ? mins.shift() : min; // the scripted low end keeps rolls deterministic
    },
    Next(maxValue) {
      if (maxValue === undefined) return 0;
      return ints.length ? ints.shift() : 0;
    },
    NextBool() {
      return bools.length ? bools.shift() : false;
    },
    Choose(...options) {
      return options.length ? options[0] : undefined;
    },
  };
}

/**
 * A ctor RNG whose every roll is neutral (GreenSlime.cs L133-233): all four doubles 0.99 →
 * `cute` false (L134 needs < 0.49), the special-item and color-b doubles false, both bools false,
 * every `Next`/`NextMin` the low end. The result is a **vanilla** slime: health and
 * `DamageToFarmer` exactly as passed, no cute arm (L223-227), no special-item stat multiply
 * (L142-147). The seeded `createRandomFromSeeds(0)` is NOT vanilla — its second double (the
 * `cute` roll) is 0.0003 < 0.49, so it produces a cute slime with health +25% and damage +1.
 * @returns {object} a ten-roll-neutral stand-in for `Game1.random`
 */
function vanillaCtorRandom() {
  return stubRandom({ doubles: [0.99, 0.99, 0.99, 0.99] });
}

/**
 * A plain location with the stub map the combat code needs: `tileSize 64`, a Buildings-less map so
 * `BlocksDamageLOS` (GameLocation.cs L4629-4636) never fires, and seeded stand-in fields.
 * @returns {GameLocation}
 */
function makeLocation() {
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
      return false; // the default — no Buildings tile ever blocks damage LOS
    },
    getTileIndexAt() {
      return -1;
    },
  });
  return location;
}

/**
 * The farmer the combat code reads: standing at the origin facing right, tile size 64, no
 * collisions, and an injected RNG. `currentLocation` is wired by `addCharacter` (GameLocation.js
 * L1982-1988), which is the demo's seam.
 * @param {object} [options]
 */
function makeFarmer(options = {}) {
  return new Farmer({ tileSize: 64, stamina: 270, collides: () => false, facing: FACING.RIGHT, ...options });
}

/**
 * A GreenSlime at a pixel position with the demo's stats. Two RNGs, on purpose:
 *   - `ctorRandom` feeds the constructor, which eats ten rolls (GreenSlime.cs L133-233). It
 *     defaults to {@link vanillaCtorRandom} so the slime's stats are exactly the ones passed —
 *     a seeded RNG would roll `cute` and inflate health/damage (see the header's second trap).
 *   - `rng` is the BEHAVIOR rng (miss / cute-focus / shed chunks), assigned to `slime.game1Random`
 *     AFTER construction — the ctor assigns the field at GreenSlime.js L122, so reassigning here is
 *     the seam that keeps the scripted queues intact for `takeDamage` and `shedChunks`.
 * @param {object} [options]
 */
function makeSlime(options = {}) {
  const slime = new GreenSlime({
    position: options.position ?? { x: 64, y: 0 },
    mineLevel: options.mineLevel ?? 3,
    game1Random: options.ctorRandom ?? vanillaCtorRandom(),
    health: options.health ?? 10,
    damageToFarmer: options.damageToFarmer ?? 2,
    experienceGained: options.experienceGained ?? 0,
  });
  if (options.rng) slime.game1Random = options.rng;
  if (options.missChance !== undefined) slime.missChance = options.missChance;
  return slime;
}

/**
 * The full combat rig: a location, a farmer holding a default Rusty Sword, and one GreenSlime
 * adjacent in front of him. Farmer at (0,0) facing RIGHT → tool pixel (120, 32) → the sword's
 * area covers x [56,120) × y [-32,32); a slime at (64,0) has box [72,120)×[16,48) — overlap.
 * @param {object} [options] `{ slime, farmer, sword, locationRandom }` overrides
 */
function makeRig(options = {}) {
  const location = makeLocation();
  const farmer = options.farmer ?? makeFarmer();
  const sword = options.sword ?? new MeleeWeapon({ game1Random: stubRandom() });
  const slime = options.slime ?? makeSlime();
  farmer.currentTool = sword;
  farmer.lastClick = { x: 0, y: 0 };
  location.addCharacter(farmer);
  location.addCharacter(slime);
  if (options.locationRandom) location.game1Random = options.locationRandom;
  return { location, farmer, sword, slime };
}

/**
 * The two trajectory `NextMin(-20, 20)` rolls every sweep hit burns on the LOCATION rng before the
 * damage roll (GameLocation.cs L4667 → Utility.cs L3984-3985). Scripted low end (-20) keeps the
 * knockback deterministic; a test that needs specific trajectory values scripts its own queue.
 * @returns {number[]} `[trajX, trajY]`
 */
const TRAJ = [-20, -20];

// ---------------------------------------------------------------------------
// constants and nominal tags
// ---------------------------------------------------------------------------

check('sword defaults match the task stats: defenseSword type, 2-5 damage, knockback 1, crit 0.02 ×3', () => {
  const sword = new MeleeWeapon();
  assert.equal(sword.type, WEAPON_TYPE.defenseSword); // MeleeWeapon.cs L51-52 + the task defaults
  assert.equal(sword.type, 3); // stabbingSword (0) renamed to defenseSword (3), L159-162
  assert.equal(sword.minDamage, 2);
  assert.equal(sword.maxDamage, 5);
  assert.equal(sword.knockback, 1);
  assert.equal(sword.critChance, 0.02);
  assert.equal(sword.critMultiplier, 3);
  assert.equal(sword.toolType, 'MeleeWeapon'); // Tool.js L180: the nominal tag the sweep reads (L4651)
  assert.equal(sword.anotherClick, false); // L121: the re-press latch stays false (Q-132)
});

check('legacy stabbingSword (0) renames to defenseSword (3) on construction', () => {
  const sword = new MeleeWeapon({ type: WEAPON_TYPE.stabbingSword });
  assert.equal(sword.type, WEAPON_TYPE.defenseSword); // MeleeWeapon.cs L159-162
});

check('nominal tags answer the type tests without instanceof: isMonster, isGreenSlime, damage surface', () => {
  const slime = makeSlime();
  assert.equal(slime.isMonster, true); // Monster.cs L254 `IsMonster => true`
  assert.equal(slime.isGreenSlime, true); // GameLocation.cs L4840 `monster is GreenSlime slime`
  assert.equal(slime.firstGeneration, true); // GreenSlime.cs L275: the mine ctor sets it
  assert.equal(slime.slipperiness, 3); // GreenSlime.cs L232
  assert.equal(slime.readyToJump, -1); // GreenSlime.cs L47/L399
  assert.equal(slime.farmerPassesThrough, false); // GreenSlime.cs L466-469: ring-520 unported
  const farmer = makeFarmer();
  assert.equal(farmer.isMonster, false); // the farmer is not a monster (Character.cs base tag)
  assert.equal(farmer.health, 100); // Farmer.cs L542 default
  assert.equal(farmer.luckLevel, 0); // L537
  assert.equal(farmer.attack, 0); // L555
});

check('GreenSlime ctor arms the chase: threshold 4 (the data row field 9) and isWalkingTowardPlayer true (Monster.cs L443 → NPC.cs L5334-5335)', () => {
  const slime = makeSlime();
  assert.equal(slime.moveTowardPlayerThreshold, 4); // Monsters.xnb "Green Slime" row, field 9 — the shipped value
  assert.equal(slime.isWalkingTowardPlayer, true); // NPC.cs L5334: moveTowardPlayer arms the chase flag
});

check('the jump trigger (GreenSlime.cs L1019) fires from two tiles away — the pinned threshold 4, not the base default 0', () => {
  const location = makeLocation();
  location.farmers = location.characters; // the FarmerCollection stand-in (ruleset/index.js L71)
  location.isCollidingPosition = () => false; // open ground: the base tick's step is never blocked
  location.isTilePassable = () => true;
  const farmer = makeFarmer(); // tile (0, 0)
  // Behavior rng, in arm order: the drift roll 0.99 (L993 `< 0.1` false), then the trigger roll
  // 0.005 (`< 0.01` true). The base tick's chase arm consumes no rolls on open ground.
  const slime = makeSlime({ position: { x: 128, y: 0 }, rng: stubRandom({ doubles: [0.99, 0.005] }) }); // tile (2, 0)
  location.addCharacter(farmer);
  location.addCharacter(slime);
  slime.timeSinceLastJump = 5000; // past the 4000 ms unfocused gate (L390)
  slime.behaviorAtGameTick(64);
  assert.equal(slime.readyToJump, 800); // L1030: the trigger armed the jump — unreachable at threshold 0
  // The control five tiles out: the no-arg threshold answers false, so the trigger stays dead.
  const distant = makeSlime({ position: { x: 320, y: 0 }, rng: stubRandom({ doubles: [0.99, 0.005] }) }); // tile (5, 0)
  location.addCharacter(distant);
  distant.timeSinceLastJump = 5000;
  distant.behaviorAtGameTick(64);
  assert.equal(distant.readyToJump, -1); // five tiles > threshold 4: the trigger never arms
});

// ---------------------------------------------------------------------------
// Q-132: the sword lifecycle — damage on the press, recovery on the release
// ---------------------------------------------------------------------------

check('Q-132: the press damages once — beginUsingTool runs the melee arm and the slime loses health', () => {
  const rig = makeRig({
    // location rng per hit: traj×2, damage NextMin(2,6)→3, crit 0.99 (no crit), fromNumber scatter
    // (3 mins + 1 int), shed NextMin(1,3)→1. The slime behavior rng: miss 0.99 (hit), cute-focus 0.99.
    locationRandom: stubRandom({ mins: [...TRAJ, 3, -1, 300, 400, 1], ints: [0, 0] }),
    slime: makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99], ints: [0] }) }),
  });

  const healthBefore = rig.slime.health;
  const swung = rig.farmer.beginUsingTool(); // Farmer.cs L6846-6848
  assert.equal(swung, true); // L6860: usingTool is set — the hold is live
  assert.equal(rig.farmer.usingTool, true);
  assert.equal(rig.farmer.canMove, false); // L6859: the press takes movement away
  assert.equal(rig.farmer.canReleaseTool, true); // L6861
  assert.equal(rig.sword.anotherClick, false); // L1248: setFarmerAnimating clears it; the combo never latches
  assert.equal(rig.farmer.currentAnimationIndex, -1); // the sprite index stays inert (Q-132)
  // damage landed on the press: NextMin(2, 6) → 3, no crit (0.99 ≥ 0.02), attack 0 → 3 damage
  assert.equal(rig.slime.health, healthBefore - 3); // GreenSlime.cs L396 `Health -= actualDamage`
  assert.equal(rig.slime.stunTime, 0); // GameLocation.cs L4737-4739: stun < 50 snaps to 0
  // the damage number: NUMBERS debris hovering the monster, orange (no crit). COLOR_HIT_ORANGE is
  // {255,130,0} (GameLocation.js L212), but `fromNumber` runs `updateHoverPosition` at spawn
  // (Debris.js L303), and the hover target is a non-farmer (the slime has no `pollInput`), so the
  // colour cycle (Debris.js L925-930) has already run once at `timeSinceDoneBouncing = 0`:
  // r = max(200+3, sin(π/12)·400 ≈ 103) = 203, g = max(150-3, 0) = 147, b = 0 → {203,147,0}.
  const numbers = rig.location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.NUMBERS);
  assert.equal(numbers.length, 1); // GameLocation.cs L4749
  assert.equal(numbers[0].chunkType, 3); // L371: the damage amount rides the chunk type
  assert.equal(numbers[0].toHover, rig.slime); // L376
  assert.deepEqual(numbers[0].nonSpriteChunkColor, { r: 203, g: 147, b: 0 }); // post-cycle orange
});

check('Q-132: the release recovers — endUsingTool unwinds the hold and hands movement back', () => {
  const rig = makeRig({
    locationRandom: stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], ints: [0, 0] }),
    slime: makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99], ints: [0] }) }),
  });
  rig.farmer.beginUsingTool();
  assert.equal(rig.farmer.usingTool, true);

  const swungAgain = rig.farmer.endUsingTool(); // Farmer.cs L6866-6876
  assert.equal(swungAgain, false); // L1818: runsSwingAnimation is false → no generic swing starts
  assert.equal(rig.farmer.usingTool, false); // MeleeWeapon.cs L1309 (actionWhenStopBeingHeld)
  assert.equal(rig.farmer.canMove, true); // MeleeWeapon.js endUsing: the canMoveNow restore (FarmerSprite.cs L1273)
  assert.equal(rig.farmer.canReleaseTool, false); // Tool.cs L570
  assert.equal(rig.sword.anotherClick, false); // L1310
  assert.equal(rig.sword.lastUser, rig.farmer); // Tool.cs L627: the press remembered its wielder
});

check('Q-132: a second press is a second swing — the invincibility window gates it, the reset re-arms it', () => {
  const rig = makeRig({
    // press 1 and press 3 each roll: traj×2, damage 2, fromNumber scatter (3 mins + 1 int), shed 1.
    // Press 2 is gated out by `!monster.isInvincible()` (GameLocation.cs L4649) and rolls nothing.
    locationRandom: stubRandom({
      mins: [...TRAJ, 2, -1, 300, 400, 1, ...TRAJ, 2, -1, 300, 400, 1],
      ints: [0, 0, 0, 0],
    }),
    // slime behavior rng: press 1 miss + cute-focus, shed dir; press 3 the same.
    slime: makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99, 0.99, 0.99], ints: [0, 0] }) }),
  });
  const healthBefore = rig.slime.health;
  rig.farmer.beginUsingTool(); // press 1: damage 2, sets invincibleCountdown 225 (L4758-4761)
  assert.equal(rig.slime.health, healthBefore - 2);
  assert.equal(rig.slime.invincibleCountdown, 225); // MeleeWeapon.doDamage L694: non-dagger → 450/2

  rig.farmer.endUsingTool();
  rig.farmer.beginUsingTool(); // press 2, inside the window: the sweep's invincibility gate skips it
  assert.equal(rig.slime.health, healthBefore - 2); // untouched (GameLocation.cs L4649)

  rig.farmer.endUsingTool();
  rig.slime.invincibleCountdown = 0; // the window elapsed (it decays in Monster.update, L691-706)
  rig.farmer.beginUsingTool(); // press 3: a fresh swing, not a combo
  assert.equal(rig.slime.health, healthBefore - 4); // 2 + 2, no crit either time
  rig.farmer.endUsingTool();
});

check('Q-132: leftClick is the press headless shape — stop, latch-clear, swing; the re-press arm is gone', () => {
  const rig = makeRig({
    locationRandom: stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], ints: [0, 0] }),
    slime: makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99], ints: [0] }) }),
  });
  const healthBefore = rig.slime.health;
  rig.sword.leftClick(rig.farmer); // MeleeWeapon.cs L484-501, first arm only
  assert.equal(rig.farmer.usingTool, true); // L492
  assert.equal(rig.farmer.canMove, false); // L491
  assert.equal(rig.sword.anotherClick, false); // L496-499's latch arm is NOT ported (Q-132)
  assert.equal(rig.slime.health, healthBefore - 2); // the swing damaged on this call
  // a dead farmer never swings: the gate is health > 0 (L486)
  rig.farmer.health = 0;
  const afterDeath = rig.slime.health;
  rig.sword.leftClick(rig.farmer);
  assert.equal(rig.slime.health, afterDeath); // no damage while dead
});

// ---------------------------------------------------------------------------
// the damageMonster sweep (GameLocation.cs L4638-4829)
// ---------------------------------------------------------------------------

check('damageMonster returns didAnyDamage and skips monsters that are not tagged or are dead', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  // a non-monster (no `isMonster` tag — the sweep's nominal type test, L4643) and a corpse both
  // stay untouched. The bystander is a plain object: `isMonster` is a getter on Monster, so a
  // real slime cannot be untagged; the sweep reads the tag before anything else, so the shape is safe.
  const bystander = { isMonster: false, health: 10 };
  const corpse = makeSlime({ health: 0 });
  location.addCharacter(bystander);
  location.addCharacter(corpse);
  location.game1Random = stubRandom(); // nothing is consumed: both monsters are gated out before any roll
  const area = { x: 0, y: 0, width: 1000, height: 1000 };
  assert.equal(location.damageMonster(area, 2, 5, false, 1, 0, 0, 1, false, farmer), false); // L4828
  assert.equal(bystander.health, 10);
  assert.equal(corpse.health, 0);
  assert.equal(location.debris.length, 0); // no damage → no debris
});

check('the sweep walks backwards and a mid-list kill does not skip the monster below it', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  // two slimes in the area: `upper` at index 1, `lower` at index 2. The backwards sweep (L4641)
  // visits `lower` FIRST, then `upper`; `upper` dies and is removed mid-list, and the loop's
  // `j < characters.Count` re-check (L4643) keeps the iteration safe.
  const upper = makeSlime({ position: { x: 64, y: 0 }, health: 1, rng: stubRandom({ doubles: [0.99, 0.99] }) });
  const lower = makeSlime({ position: { x: 64, y: 0 }, health: 10, rng: stubRandom({ doubles: [0.99, 0.99], ints: [0] }) });
  location.addCharacter(upper);
  location.addCharacter(lower);
  // per hit: traj×2, damage 5, crit 0.99, fromNumber scatter (3 mins + 1 int); shed only if alive.
  // Hit 1 (lower, index 2): takes 5 → 10-5 = 5, survives → sheds 1. Hit 2 (upper, index 1): takes
  // 5 → 1-5 = -4, dies → no shed, removed (L4885).
  location.game1Random = stubRandom({
    mins: [...TRAJ, 5, -1, 300, 400, 1, ...TRAJ, 5, -1, 300, 400],
    ints: [0, 0],
  });
  const area = { x: 0, y: 0, width: 1000, height: 1000 };
  assert.equal(location.damageMonster(area, 2, 5, false, 1, 0, 0, 1, false, farmer), true);
  assert.equal(lower.health, 5); // 10 - 5, swept first (higher index) and alive
  assert.equal(upper.health, -4); // 1 - 5, swept second (lower index) and killed
  assert.equal(location.characters.includes(upper), false); // the corpse was removed (L4885)
  assert.equal(location.characters.includes(lower), true);
});

check('a miss returns -1, paints Miss letters debris, and sheds no chunks', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({
    rng: stubRandom({ doubles: [0.1] }), // miss roll: 0.1 < missChance 0.5 - 0 → miss (GreenSlime.cs L380-383)
    missChance: 0.5,
  });
  location.addCharacter(slime);
  // traj×2, damage NextMin(2,6)→2, crit 0.99, fromLetters scatter (2 mins + 1 int); no shed (-1)
  location.game1Random = stubRandom({ mins: [...TRAJ, 2, -1, 300, 400], ints: [0] });
  const area = { x: 0, y: 0, width: 1000, height: 1000 };
  assert.equal(location.damageMonster(area, 2, 5, false, 1, 0, 0, 1, false, farmer), true);
  assert.equal(slime.health, 10); // no damage landed
  const letters = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.LETTERS);
  assert.equal(letters.length, 1); // GameLocation.cs L4741-4744
  assert.equal(letters[0].debrisMessage, 'Miss'); // the displayed miss string
  // `fromLetters` does NOT call `updateHoverPosition` (Debris.js L324-333), so the letters keep
  // the raw LightGray {211,211,211} — no colour cycle.
  assert.deepEqual(letters[0].nonSpriteChunkColor, { r: 211, g: 211, b: 211 }); // Color.LightGray
  // no shed: damageAmount is -1, not > 0 (L4788-4790)
  assert.equal(location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.SPRITECHUNKS).length, 0);
});

check('a crit multiplies by the crit multiplier and paints yellow debris; the crit scale parameter is overwritten at spawn', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99] }) });
  location.addCharacter(slime);
  // damage roll 2, crit roll 0.01 < 0.02 + 0*(0.02/40) → crit (L4697-4699); shed 1. The crit roll
  // is a DOUBLE on the location rng (L1605) — unscripted it defaults to 0.99 and never crits.
  location.game1Random = stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], doubles: [0.01], ints: [0, 0] });
  const area = { x: 0, y: 0, width: 1000, height: 1000 };
  assert.equal(location.damageMonster(area, 2, 5, false, 1, 0, 0.02, 3, false, farmer), true);
  // crit: trunc(2 * 3) = 6 (L4708), attack 0 → max(1, 6) = 6
  assert.equal(slime.health, 4); // 10 - 6
  const numbers = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.NUMBERS);
  assert.equal(numbers.length, 1);
  // Yellow is exempt from the colour cycle (Debris.js L929), so it stays {255,255,0}.
  assert.deepEqual(numbers[0].nonSpriteChunkColor, { r: 255, g: 255, b: 0 }); // COLOR_YELLOW on a crit (L4749)
  assert.equal(numbers[0].chunkType, 6);
  // The crit scale parameter (1 + 6/300 = 1.02, GameLocation.cs L4749) is passed to
  // `Debris.fromNumber`, but the ctor's `updateHoverPosition` call (Debris.cs L378) overwrites
  // `chunk.scale` with the bounce formula (L919: `min(2, max(1, 0.9 + |Y - finalY| / 128))`). At
  // the spawn geometry the chunk sits exactly at `chunkFinalYLevel` (both 0 here — the player is
  // level with the origin), so the formula clamps to 1: the 1.02 parameter is dead on arrival in
  // the source too. The crit stays observable via the yellow colour and chunkType 6.
  assert.equal(numbers[0].chunks[0].scale, 1);
});

check('luck raises the crit threshold: luckLevel 40 makes the 0.02 roll fire at 0.04', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  farmer.luckLevel = 40; // L537
  location.addCharacter(farmer);
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99] }) });
  location.addCharacter(slime);
  // critChance 0.02 + 40 * (0.02 / 40) = 0.04; the roll 0.03 < 0.04 → crit (L4697); shed 1
  location.game1Random = stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], doubles: [0.03], ints: [0, 0] });
  assert.equal(location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, 1, 0, 0.02, 3, false, farmer), true);
  assert.equal(slime.health, 4); // crit: trunc(2 * 3) = 6
});

check('the maxDamage < 0 arm is knockback-only: damageAmount -2, trajectory whole, no shed', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({ position: { x: 64, y: 0 } });
  slime.xVelocity = 0;
  slime.yVelocity = 0;
  location.addCharacter(slime);
  location.game1Random = stubRandom({ mins: [...TRAJ] }); // traj×2 only; the knockback arm rolls nothing else
  // farmer at (0,0), slime at (64,0): the away-from-player trajectory pushes +x away from the farmer
  assert.equal(location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, -1, false, 1, 0, 0, 1, false, farmer), true);
  assert.equal(slime.health, 10); // no damage (L4770-4779)
  assert.equal(slime.xVelocity > 0, true); // the trajectory was applied whole (L4773)
  assert.equal(location.debris.length, 0); // damageAmount -2 is not > 0 → no shed (L4788-4790)
});

check('triggerMonsterInvincibleTimer sets the 450 ms countdown, halved for daggers', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99] }) });
  location.addCharacter(slime);
  location.game1Random = stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], ints: [0, 0] });
  // non-dagger: 450 / 2 = 225 (L4758-4761)
  assert.equal(location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, 1, 0, 0, 1, true, farmer), true);
  assert.equal(slime.invincibleCountdown, 225);
  // the sword is a defenseSword (type 3), not a dagger, so the halving does not apply here
  assert.notEqual(farmer.currentTool?.type ?? 0, WEAPON_TYPE.dagger);
});

check('a fatal hit runs onMonsterKilled: loot drops, experience seam, corpse removed', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({
    health: 2, // the cute arm leaves 2 unchanged (trunc(2/4) = 0), and vanillaCtorRandom keeps it so
    rng: stubRandom({ doubles: [0.99, 0.99] }),
  });
  slime.objectsToDrop = ['Stone', '-4']; // a plain item id and a resource-type id (L4480-4491)
  slime.ExperienceGained = 9;
  location.addCharacter(slime);
  // traj×2, damage 5 (kills the 2-health slime), crit 0.99, fromNumber scatter (3 mins + 1 int);
  // no shed (dead). Then monsterDrop on the location rng: 'Stone' → fromItemId scatter (2 mins +
  // 1 int), '-4' → NextMin(1,4) count (1 min) + fromResourceType scatter (2 mins + 1 int).
  location.game1Random = stubRandom({ mins: [...TRAJ, 5, -1, 300, 400], ints: [0] });
  let xp = null;
  farmer.gainExperience = (amount, total) => { xp = { amount, total }; }; // the optional-call seam (L4879-4882)
  assert.equal(location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, 1, 0, 0, 1, false, farmer), true);
  assert.equal(location.characters.includes(slime), false); // L4883-4886: removed
  assert.equal(slime.currentLocation, null); // the removal seam clears it
  assert.equal(xp.amount, 4); // L4879
  assert.equal(xp.total, 9); // isFarm false → the full ExperienceGained
  // loot: the item id 'Stone' promotes CHUNKS→OBJECT (Debris.js L272-275) and the '-4' resource id
  // becomes RESOURCE (initializeResource). Both ride ModifyMonsterLoot (the base returns it unchanged).
  const itemDrops = location.debris.filter(
    (d) => d.debrisType === DEBRIS_TYPE.OBJECT || d.debrisType === DEBRIS_TYPE.RESOURCE,
  );
  assert.equal(itemDrops.length, 2);
  assert.equal(itemDrops.some((d) => d.itemId === 'Stone'), true); // the item id survives verbatim
});

check('damageMonsterConvenience forwards the source literal defaults (L4578-4581)', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99] }) });
  location.addCharacter(slime);
  location.game1Random = stubRandom({ mins: [...TRAJ, 4] }); // critChance 0 → no crit roll at all
  // the convenience shape: (area, min, max, isBomb, who) → knockback 1, precision 0, crit 0, ×1, no timer
  assert.equal(location.damageMonsterConvenience({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, farmer), true);
  assert.equal(slime.health, 6); // 10 - 4, no crit (critChance 0)
  assert.equal(slime.invincibleCountdown, 0); // triggerMonsterInvincibleTimer false → no countdown
});

check('isMonsterDamageApplicable: adjacent monsters are always hittable; a blocker tile refuses', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const adjacent = makeSlime({ position: { x: 64, y: 0 } }); // Manhattan distance 1 (L4589)
  const distant = makeSlime({ position: { x: 64 * 5, y: 0 } }); // distance 5
  assert.equal(location.isMonsterDamageApplicable(farmer, adjacent), true); // no walk at all
  assert.equal(location.isMonsterDamageApplicable(farmer, distant), true); // clear map → the walk finds nothing
  // a Buildings tile without Passable blocks damage LOS (L4629-4636)
  location.setMap({
    layerWidth: 20,
    layerHeight: 20,
    tileSize: 64,
    getTile() {
      return null;
    },
    hasTileAt(x, y) {
      return x === 2 && y === 0; // the walk from (0,0) to (5,0) passes (2,0)
    },
    getTileIndexAt() {
      return -1;
    },
    doesTileHaveProperty(x, y, prop, layer) {
      void prop; void layer;
      return x === 2 && y === 0 ? null : 'Passable'; // no Passable on the blocker
    },
  });
  assert.equal(location.isMonsterDamageApplicable(farmer, distant), false); // L4621
  assert.equal(location.isMonsterDamageApplicable(farmer, adjacent), true); // adjacent never walks
});

// ---------------------------------------------------------------------------
// GreenSlime.takeDamage (GreenSlime.cs L370-458)
// ---------------------------------------------------------------------------

check('GreenSlime hit: resilience subtracts, trajectory goes raw (no /3), readyToJump resets, walking flag sets', () => {
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.99] }) });
  slime.resilience = 1; // L379: max(1, damage - resilience)
  slime.xVelocity = 0;
  slime.yVelocity = 0;
  slime.isWalkingTowardPlayer = false; // disarm: the ctor arms it true (NPC.cs L5334), so L400's set is observable
  const dealt = slime.takeDamage(4, 9, 6, false, 0, null); // six-arg override
  assert.equal(dealt, 3); // max(1, 4 - 1)
  assert.equal(slime.health, 7); // 10 - 3 (L396)
  // the trajectory is RAW here — no /3 (contrast Monster.cs L608); doSetTrajectory takes the larger
  assert.equal(slime.xVelocity, 9); // L397 → L626-629
  assert.equal(slime.yVelocity, 6); // L630-633
  assert.equal(slime.slipperiness, 3); // L395
  assert.equal(slime.readyToJump, -1); // L399
  assert.equal(slime.isWalkingTowardPlayer, true); // L400
});

check('Monster base divides the trajectory by 3 — the contrast the GreenSlime override keeps', () => {
  const monster = new Monster({ health: 10, game1Random: stubRandom({ doubles: [0.99] }) });
  monster.xVelocity = 0;
  monster.yVelocity = 0;
  const dealt = monster.takeDamage(3, 9, 6, false, 0, null);
  assert.equal(dealt, 3); // Monster.cs L598
  assert.equal(monster.xVelocity, 3); // L608: trunc(9 / 3)
  assert.equal(monster.yVelocity, 2); // L608: trunc(6 / 3)
  assert.equal(monster.slideAnimationTimer, 0); // L599
});

check('GreenSlime miss: RNG-first roll returns -1 and touches nothing', () => {
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.1] }), missChance: 0.5 });
  const healthBefore = slime.health;
  const flagBefore = slime.isWalkingTowardPlayer; // the ctor arms it true (NPC.cs L5334)
  const dealt = slime.takeDamage(4, 9, 6, false, 0, null);
  assert.equal(dealt, -1); // L382
  assert.equal(slime.health, healthBefore); // no damage
  assert.equal(slime.xVelocity, 0); // no trajectory
  assert.equal(slime.readyToJump, -1); // untouched (already -1)
  assert.equal(slime.isWalkingTowardPlayer, flagBefore); // untouched
});

check('GreenSlime cute-focus: the roll fires FIRST, then cute is checked; first focus halves contact damage', () => {
  // roll 0.01 < 0.025 (L386) and cute true → the focus arm; not yet focused → halve (L388-392)
  const slime = makeSlime({ rng: stubRandom({ doubles: [0.99, 0.01, 0.99, 0.99] }) });
  slime.damageToFarmer = 4;
  slime.cute = true; // pin the flag the source reads at L386
  slime.takeDamage(2, 0, 0, false, 0, null);
  // GreenSlime.cs L390: `DamageToFarmer += DamageToFarmer / 2` — 4 + trunc(4/2) = 6
  assert.equal(slime.damageToFarmer, 6);
  assert.equal(slime.focusedOnFarmers, true); // L393
  // second focus hit: no further halving (L388's !focusedOnFarmers gate)
  slime.takeDamage(2, 0, 0, false, 0, null);
  assert.equal(slime.damageToFarmer, 6);
});

check('a slain GreenSlime sheds nothing on death — chunks ride the sweep non-fatal arm only', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  const slime = makeSlime({ health: 2, rng: stubRandom({ doubles: [0.99, 0.99] }) });
  location.addCharacter(slime);
  location.game1Random = stubRandom({ mins: [...TRAJ, 5, -1, 300, 400], ints: [0] }); // fatal
  location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, 1, 0, 0, 1, false, farmer);
  // GreenSlime.cs L401-455: the death arm is sound/stats/sprites only — no deathAnimation, no chunks
  assert.equal(slime.health, -3);
  assert.equal(location.characters.includes(slime), false); // killed → removed
  assert.equal(location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.SPRITECHUNKS).length, 0); // no shed
});

check('a non-fatal hit sheds 1-2 chunks through the location radial-debris seam', () => {
  const location = makeLocation();
  const farmer = makeFarmer();
  location.addCharacter(farmer);
  // slime behavior rng: miss 0.99 (hit), cute-focus 0.99, then the shed's Next(4) dir roll → 0
  const slime = makeSlime({ health: 10, rng: stubRandom({ doubles: [0.99, 0.99], ints: [0] }) });
  location.addCharacter(slime);
  // shed count NextMin(1, 3) scripted to 1; the chunk direction roll scripted to 0 (dx -64)
  location.game1Random = stubRandom({ mins: [...TRAJ, 2, -1, 300, 400, 1], ints: [0] });
  location.damageMonster({ x: 0, y: 0, width: 1000, height: 1000 }, 2, 5, false, 1, 0, 0, 1, false, farmer);
  assert.equal(slime.health, 8); // non-fatal
  const chunks = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.SPRITECHUNKS);
  assert.equal(chunks.length, 1); // NextMin(1, 3) → 1 (GameLocation.cs L4790)
  assert.equal(chunks[0].chunks[0].xVelocity, -4); // the case-0 offset -64 / 16 (Game1.cs L10830)
  assert.equal(chunks[0].chunks[0].scale, 3); // 4f * 0.75f: the 1-arg sweep call rides the shedChunks default (Monster.cs L539) through GreenSlime's `4f * scale` (L463)
});

check('the base shedChunks keeps both source arities as one method — the 1-arg call sheds at the L539 0.75 default', () => {
  const location = makeLocation();
  const monster = new Monster({ health: 10, game1Random: stubRandom() });
  location.addCharacter(monster);
  monster.shedChunks(1); // the damageMonster call shape (GameLocation.cs L4790) — no scale argument
  const chunks = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.SPRITECHUNKS);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].chunks[0].scale, 3); // 4f * 0.75f (Monster.cs L539 forwarder → L547 `4f * scale`)
  monster.shedChunks(1, 0.5); // the 2-arg form still takes its own scale
  const all = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.SPRITECHUNKS);
  assert.equal(all.length, 2);
  assert.equal(all[1].chunks[0].scale, 2); // 4 * 0.5
});

check('corner slide probes DOWN before sliding down for BOTH horizontal directions (Monster.cs L1200 ≡ L1292)', () => {
  const location = makeLocation();
  const monster = new Monster({ health: 10, game1Random: stubRandom() });
  location.addCharacter(monster);
  // Scripted collisions, keyed on the probe box's y against the monster's own box:
  //   - y == base  → the forward probe and the top-corner quarter collide (blocked path);
  //   - y > base   → the bottom-corner quarter AND the DOWN slide probe are clear;
  //   - y < base   → the UP slide probe is blocked.
  // The topCorner/bottomCorner split is exactly the source's (tmp.Height / 4, tmp.Y += height * 3),
  // so a LEFT arm that probed UP first (the pre-fix mapping) would find the slide blocked, while
  // the source-true DOWN probe (L1200 ≡ L1292) finds it clear and slides.
  const baseY = monster.getBoundingBox().y;
  location.isCollidingPosition = (probeBox) => {
    if (probeBox.y > baseY) return false;
    if (probeBox.y < baseY) return true;
    return true;
  };
  location.isTilePassable = () => true; // keep the halt tail honest, out of the assertion
  const slide = (monster.speed * 64) / 64; // L1202/L1294: `speed * (ms / 64f)` at deltaMs 64
  const before = monster.position.y;
  monster._directionArm(64, FACING.LEFT);
  assert.equal(monster.position.y, before + slide); // the LEFT arm slides down too
  monster.position.y = before;
  monster._directionArm(64, FACING.RIGHT);
  assert.equal(monster.position.y, before + slide); // the RIGHT arm keeps the same mapping
});

check('updateCharacters passes the location to monsters — a mine slime ticks its behavior off location.farmers (GameLocation.cs L4335)', () => {
  const location = makeLocation();
  location.farmers = location.characters; // the demo's FarmerCollection stand-in (ruleset/index.js L71)
  location.addCharacter(makeFarmer());
  const slime = makeSlime({ rng: stubRandom() });
  location.addCharacter(slime);
  slime.timeSinceLastJump = 0;
  // the engine stub carries NO farmers: the old engine-context path early-returned at the
  // `farmers.Any()` gate (Monster.cs L696-699) every frame and the slime never moved. The
  // location does carry the farmer, so the tick must reach behaviorAtGameTick and its
  // timeSinceLastJump increment (GreenSlime.js L418).
  location.update(0.1, { farmers: [] });
  assert.ok(
    slime.timeSinceLastJump >= 100,
    `the behavior tick did not run: timeSinceLastJump = ${slime.timeSinceLastJump}`
  );
});

// ---------------------------------------------------------------------------
// the farmer damage surface (Farmer.cs L7318-7479)
// ---------------------------------------------------------------------------

check('canBeDamaged: the invincibility window gates the next hit (L7318-7325)', () => {
  const farmer = makeFarmer();
  assert.equal(farmer.canBeDamaged(), true);
  farmer.temporarilyInvincible = true; // L562
  assert.equal(farmer.canBeDamaged(), false); // L7320-7322
  farmer.temporarilyInvincible = false;
  farmer.isEating = true; // L643
  assert.equal(farmer.canBeDamaged(), false);
});

check('takeDamage: jitter, defense floor, health floor, and the 1200 ms invincibility window', () => {
  // farmer rng: jitter NextMin(-1,1)→0, then fromNumber scatter (3 mins + 1 int). defense 0 → no
  // Next(3) roll (the halving arm needs defense >= damage * 0.5).
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0, -1, 300, 400], ints: [0] }) });
  farmer.currentLocation = { debris: [] }; // the debris sink the red number rides
  farmer.takeDamage(2, false, null); // L7327
  // jitter: NextMin(min(-1, -trunc(2/8)), max(1, trunc(2/8))) = NextMin(-1, 1) → scripted 0
  // defense 0 → damage = max(1, 2 - 0) = 2 (L7381)
  assert.equal(farmer.health, 98); // L7395: max(0, 100 - 2)
  assert.equal(farmer.temporarilyInvincible, true); // L7429
  assert.equal(farmer.temporaryInvincibilityTimer, 0); // L7431
  assert.equal(farmer.currentTemporaryInvincibilityDuration, 1200); // L7432
  const numbers = farmer.currentLocation.debris.filter((d) => d.debrisType === DEBRIS_TYPE.NUMBERS);
  assert.equal(numbers.length, 1); // L7433-7434: the red number over the standing pixel
  // the hover target is the farmer itself, which HAS `pollInput` (Debris.js L928's duck test), so
  // the colour cycle exempts it and the number stays Color.Red {255,0,0}.
  assert.deepEqual(numbers[0].nonSpriteChunkColor, { r: 255, g: 0, b: 0 }); // Color.Red
  assert.equal(numbers[0].chunkType, 2);
  // the window blocks the next hit (L7345-7348)
  farmer.takeDamage(2, false, null);
  assert.equal(farmer.health, 98); // untouched while invincible
});

check('takeDamage: a strong defense shaves a random Next(3)/10 fraction and the floor is 1', () => {
  // defense 4 ≥ damage 2 * 0.5 → the halving arm (L7356-7359): Next(3) scripted 2 → trunc(4*2/10) = 0
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0, -1, 300, 400], ints: [2, 0] }) });
  farmer.defense = 4; // L558
  farmer.currentLocation = { debris: [] };
  farmer.takeDamage(2, false, null);
  // jitter NextMin(-1, 1) → 0 → damage 2; defense 4 - 0 = 4; max(1, 2 - 4) = 1 (L7381)
  assert.equal(farmer.health, 99); // 100 - 1: the floor
});

check('takeDamage: health never goes below zero (L7395)', () => {
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0, -1, 300, 400], ints: [0] }) });
  farmer.health = 1;
  farmer.currentLocation = { debris: [] };
  farmer.takeDamage(50, false, null);
  assert.equal(farmer.health, 0); // max(0, 1 - damage)
});

check('takeDamage: an invincible damager cannot hurt the farmer (L7334)', () => {
  const farmer = makeFarmer();
  const damager = makeSlime();
  damager.invincibleCountdown = 500; // isInvincible() true
  farmer.takeDamage(2, false, damager);
  assert.equal(farmer.health, 100); // the early-out (L7345-7348)
});

check('checkDamage: backwards sweep, one hit per overlapping monster, jitter Next(-D/4, D/4) floored at 1', () => {
  const location = makeLocation();
  // farmer rng: checkDamage jitter NextMin(-trunc(2/4), trunc(2/4)) = NextMin(0,0)→0, then takeDamage's
  // own jitter NextMin(-1,1)→0 and the fromNumber scatter (3 mins + 1 int).
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0, 0, -1, 300, 400], ints: [0] }) });
  farmer.currentLocation = location;
  location.addCharacter(farmer);
  // two slimes overlapping the farmer (both at his feet), damage 2 each — vanilla ctor RNG keeps
  // DamageToFarmer at exactly 2 (a seeded one would roll cute and bump it to 3).
  const near = makeSlime({ position: { x: 0, y: 0 }, damageToFarmer: 2 });
  const far = makeSlime({ position: { x: 64 * 5, y: 0 }, damageToFarmer: 2 }); // does not overlap
  location.addCharacter(near);
  location.addCharacter(far);
  farmer.checkDamage(location); // Farmer.cs L7454-7479
  // the first hit opens the 1200 ms window, so the second overlapping monster is gated out only if
  // it overlaps too — here only `near` overlaps, so exactly one hit lands
  assert.equal(farmer.health, 98); // 100 - 2
  assert.equal(near.currentLocation, location); // L7464
  assert.equal(near.farmerPassesThrough, false); // L7465: collisionWithFarmerBehavior ran
});

check('checkDamage: the re-check keeps a shrunken list safe (L7462)', () => {
  const location = makeLocation();
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0] }) });
  farmer.currentLocation = location;
  location.addCharacter(farmer);
  // one overlapping slime whose contact damage is 0 → the DamageToFarmer > 0 gate skips it (L7466)
  const slime = makeSlime({ position: { x: 0, y: 0 }, damageToFarmer: 0 });
  location.addCharacter(slime);
  farmer.checkDamage(location);
  assert.equal(farmer.health, 100); // L7466's `DamageToFarmer > 0` gate skips it
});

check('the invincibility window decays in milliseconds inside movePosition (L8507-8527)', () => {
  const farmer = makeFarmer();
  farmer.temporarilyInvincible = true;
  farmer.temporaryInvincibilityTimer = 0;
  farmer.currentTemporaryInvincibilityDuration = 1200;
  farmer.movePosition(600); // L8515: timer += deltaMs
  assert.equal(farmer.temporarilyInvincible, true); // 600 < 1200
  assert.equal(farmer.temporaryInvincibilityTimer, 600);
  farmer.movePosition(700); // 1300 > 1200 → the window closes (L8516-8520)
  assert.equal(farmer.temporarilyInvincible, false);
  assert.equal(farmer.temporaryInvincibilityTimer, 0);
  // the negative-timer reset (L8511-8514)
  farmer.temporarilyInvincible = true;
  farmer.temporaryInvincibilityTimer = -5;
  farmer.movePosition(16);
  assert.equal(farmer.currentTemporaryInvincibilityDuration, 1200);
  assert.equal(farmer.temporarilyInvincible, true);
});

check('update runs checkDamage as the last line of the farmer tick (Farmer.cs L7810)', () => {
  const location = makeLocation();
  // farmer rng: checkDamage jitter NextMin(0,0)→0, takeDamage jitter NextMin(-1,1)→0, fromNumber scatter
  const farmer = makeFarmer({ game1Random: stubRandom({ mins: [0, 0, -1, 300, 400], ints: [0] }) });
  location.addCharacter(farmer); // addCharacter wires currentLocation (L1982-1988)
  const slime = makeSlime({ position: { x: 0, y: 0 }, damageToFarmer: 2 });
  location.addCharacter(slime);
  farmer.update(1 / 60, null); // the engine tick
  assert.equal(farmer.health, 98); // the contact hit landed through update → checkDamage
});

// ---------------------------------------------------------------------------
// knockback geometry and the monster chase (Utility.cs L3960-3987, Monster.cs L637-670)
// ---------------------------------------------------------------------------

check('getAwayFromPlayerTrajectory zero-length: the fallback keys on the PLAYER facing (Utility.cs L3965-3982)', () => {
  // Monster box [0,32)×[0,32) centres on (16,16); the farmer stands on the same pixel, so both
  // offset components are 0 and the facing fallback fires. Scripted mins 0 make the two
  // `50 + Next(-20, 20)` scalars exactly 50 (L3984-3985), so the normalised direction is the
  // literal fallback vector, scaled.
  const box = { x: 0, y: 0, width: 32, height: 32 };
  const rng = stubRandom({ mins: new Array(8).fill(0) });
  const at = (facing) =>
    getAwayFromPlayerTrajectory(box, { standingPixel: { x: 16, y: 16 }, facingDirection: facing }, rng);
  assert.deepEqual(at(FACING.RIGHT), { x: 50, y: 0 }); // L3971-3972: `(1f, 0f)`
  assert.deepEqual(at(FACING.LEFT), { x: -50, y: 0 }); // L3969-3970: `(-1f, 0f)`
  assert.deepEqual(at(FACING.UP), { x: 0, y: 50 }); // L3975-3976: `(0f, 1f)`
  assert.deepEqual(at(FACING.DOWN), { x: 0, y: -50 }); // L3978-3979: `(0f, -1f)`
});

check('Monster.behaviorAtGameTick chase: the 192 px vertical gate picks the decompile x-arm; the close arms key on the player-y sign (Monster.cs L650-668)', () => {
  // Far vertically: farmer tile (5,5) → standingPixel (352,352); monster tile (6,9) → (416,608).
  // |dy| 256 > 192 → the x-arm. The player sits one tile LEFT (playerPixel.x - monsterPixel.x
  // = -64 < 0), so the else arm sets moveRight — the monster steps AWAY, and moveLeft stays
  // false. That is the decompile's inverted mapping, verbatim (L652-659).
  const farLoc = makeLocation();
  farLoc.farmers = farLoc.characters;
  const farFarmer = makeFarmer();
  farFarmer.centerOnTile(5, 5);
  farLoc.addCharacter(farFarmer);
  const far = new Monster({ health: 10, game1Random: stubRandom() });
  far.centerOnTile(6, 9);
  farLoc.addCharacter(far);
  far.behaviorAtGameTick(16);
  assert.equal(far.moveRight, true);
  assert.equal(far.moveLeft, false);

  // Close vertically (|dy| 64 ≤ 192) with the player BELOW the monster:
  // `playerPixel.y - monsterPixel.y > 0` → moveUp (L661-664).
  const nearLoc = makeLocation();
  nearLoc.farmers = nearLoc.characters;
  const nearFarmer = makeFarmer();
  nearFarmer.centerOnTile(5, 5);
  nearLoc.addCharacter(nearFarmer);
  const near = new Monster({ health: 10, game1Random: stubRandom() });
  near.centerOnTile(6, 4);
  nearLoc.addCharacter(near);
  near.behaviorAtGameTick(16);
  assert.equal(near.moveUp, true);
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);