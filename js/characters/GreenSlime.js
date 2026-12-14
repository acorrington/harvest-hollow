/**
 * GreenSlime — the demo's mine monster, a 1:1 port of
 * `StardewValley.Monsters.GreenSlime` (`Source Code/StardewValley.Monsters/GreenSlime.cs`
 * L14-1042). Rule 7: `GreenSlime extends Monster` (GreenSlime.cs L14
 * `public class GreenSlime : Monster`), and `Monster` extends `Character` there.
 *
 * This is the slime the Mine shafts spawn (`MineShaft.getMonsterForThisLevel` → `new GreenSlime`
 * at the slime-area call sites) and the one `Farmer.checkDamage` and `GameLocation.damageMonster`
 * hit. It is the monster API contract the rest of Phase 13 builds on:
 *
 *   - {@link GreenSlime#takeDamage} is overridden here (GreenSlime.cs L370-458): it subtracts
 *     the damage, launches the raw (un-halved) knockback trajectory, and clears the jump timer.
 *     It sheds **nothing on death** — a source-wide grep confirms GreenSlime never calls
 *     `deathAnimation`; its death arm (L401-455) is sound/stats/sprites only. Chunks are shed
 *     only on non-fatal hits, via `damageMonster`'s `monster.shedChunks(Game1.random.Next(1, 3))`
 *     (GameLocation.cs L4790).
 *   - {@link GreenSlime#shedChunks} (GreenSlime.cs L460-464) delegates to
 *     `location.spawnRadialDebris`, the JS seam mirroring `Game1.createRadialDebris`
 *     (`Source Code/StardewValley/Game1.cs` L10821-10863).
 *   - {@link GreenSlime#collisionWithFarmerBehavior} (GreenSlime.cs L466-469) sets
 *     `farmerPassesThrough` from the ring-520 check — the ring is unported, so the field stays
 *     `false` here, but the ported `isCollidingPosition` reads it, so the assignment must happen.
 *   - {@link GreenSlime#behaviorAtGameTick} (GreenSlime.cs L836-1033) adds the face drift, the
 *     jump launch, the 10% sideways drift, and the jump trigger on top of the base Monster tick.
 *
 * ## Port deviations (all settled, all documented here)
 *
 *  1. **Stats arrive via ctor options.** `parseMonsterInfo` (Monster.cs L424-463) reads
 *     `DataLoader.Monsters(Game1.content)` and is unported; the demo pins the green slime's
 *     numbers (health 10, damage 2, per the Phase 13 decision). The one data-row field with
 *     observable behavior — `moveTowardPlayerThreshold` (field 9, shipped value 4) — arrives the
 *     same way (default 4) and is applied through {@link Monster#moveTowardPlayer}, the exact
 *     call `parseMonsterInfo` makes (Monster.cs L443 → NPC.cs L5332-5336, which also arms
 *     `isWalkingTowardPlayer`). The jump trigger (L1019) reads it via the no-arg
 *     `withinPlayerThreshold()`; leaving the base default 0 there would gate the slime to jump
 *     only on the farmer's own tile.
 *  2. **The non-green ctor arms are unported** (GreenSlime.cs L154-221 sludge, L234-244
 *     GoldCoin, L245-274 AQUA_SLIME): no hutch mail, no festival slimes, no gold coins in the
 *     demo. The green arm keeps its `mineLevel < 40` gate (L137); at `mineLevel >= 40` the
 *     source would build a Sludge, so the port leaves the base stats and default color there.
 *  3. **Mating is unported** (fields L30-61, arms L838-967): no slime hutch, no mate chasing.
 *     `readyToMate` and `matingCountdown` stay declared so the fields remain honest.
 *  4. **Sprite/sound arms are unported**: `HideShadow` (L276), `Sprite.currentFrame` (L978),
 *     `updateAnimation` (L790-827), `playSound` (L398, L403), the death sprites (L427-453),
 *     `shake` (NPC.cs L4725), and the glow arms (`isGlowing`/`startGlowing`/`stopGlowing`,
 *     L968-971/L1021-1029). `timeSinceLastJump` (incremented in `updateAnimation` at L807,
 *     gated on `stunTime <= 0`) is incremented in {@link GreenSlime#behaviorAtGameTick} so the
 *     jump trigger arm (L1019) can read it.
 *  5. **Netcode collapses to direct calls**: `jumpEvent.Fire` (L989) invokes {@link GreenSlime#doJump}
 *     (L1035-1042, sound + sprite only — a no-op port) directly, and `attackedEvent` (L38) is
 *     declared but never fires (the stacked-slime arm that fires it is unported).
 *  6. **`Game1.random` is the injected RNG** (`game1Random` ctor option), defaulting to a seeded
 *     copy like the base (Monster.js ctor precedent). RNG consumption order is kept verbatim —
 *     the special-item branch evaluates `NextDouble()` **before** the modulo checks (L142), and
 *     the color ctor evaluates `Next(2, 10)` **before** `NextDouble` (L141).
 *
 * @module
 */

import { Monster } from './Monster.js';
import { FACING } from './Character.js';
import { createRandomFromSeeds } from '../random.js';
import { getAwayFromPlayerTrajectory } from '../utility.js';

/** C# integer division truncates toward zero (`(a + b) / c` on ints); the port mirrors it. */
function divTrunc(a, b) {
  return Math.trunc(a / b);
}

/**
 * `Utility.RandomFloat(float min, float max, Random random = null)` (Utility.cs L2508-2515):
 * `Lerp(min, max, random.NextDouble())`, defaulting to `Game1.random` when none is passed.
 * The demo passes the injected RNG.
 * @param {number} min @param {number} max @param {Object} random — the injected `game1Random`
 */
function randomFloat(min, max, random) {
  return min + random.NextDouble() * (max - min);
}

/**
 * `StardewValley.Monsters.GreenSlime` (GreenSlime.cs L14-1042): the demo's mine monster, extended
 * from {@link Monster} per Rule 7 (GreenSlime.cs L14 `public class GreenSlime : Monster`). The
 * module header above carries the full deviation list; the nominal type tag is
 * {@link GreenSlime#isGreenSlime} (GameLocation.cs L4840: `monster is GreenSlime slime`).
 */
export class GreenSlime extends Monster {
  /**
   * The mine constructor, reduced from `GreenSlime(Vector2 position, int mineLevel)`
   * (GreenSlime.cs L130-277).
   *
   * Reductions (all documented in the header): the DataLoader stats arrive as ctor options;
   * the sludge/GoldCoin/AQUA_SLIME/hutch/mail arms (L154-274) are unported; `HideShadow`
   * (L276) is sprite state. The ctor does **not** seed the face drift — L275-276 are
   * `firstGeneration` / `HideShadow`; the drift lives in {@link GreenSlime#behaviorAtGameTick}.
   *
   * @param {Object} options - `{ position, mineLevel, facingDirection, game1Random, health, damageToFarmer, experienceGained, moveTowardPlayerThreshold }`
   *   — the last defaults to the data row's field 9 (shipped value 4), deviation 1.
   */
  constructor(options = {}) {
    const {
      position = { x: 0, y: 0 },
      mineLevel = 0,
      facingDirection = FACING.DOWN,
      game1Random,
      health = 10,
      damageToFarmer = 2,
      experienceGained = 0,
      moveTowardPlayerThreshold = 4, // Monsters.xnb "Green Slime" row field 9 — deviation 1
    } = options;
    const random = game1Random ?? createRandomFromSeeds(0);
    super({
      name: 'Green Slime',
      x: position.x,
      y: position.y,
      facing: facingDirection,
      health,
      damageToFarmer,
      experienceGained,
      mineMonster: true,
    });
    this.mineLevel = mineLevel;
    this.game1Random = random;

    // ---- GreenSlime fields (GreenSlime.cs L16-89) ----
    /** `stackedSlimes` (L30, `NetIntDelta`): how many slimes are stacked on this one. @type {number} */
    this.stackedSlimes = 0;
    /** `randomStackOffset` (L35, `NetFloat`): the stacked slime's visual offset. @type {number} */
    this.randomStackOffset = 0;
    /** `attackedEvent` (L38, private `NetEvent1Field`): the stacked-slime hit event; declared, never fired (deviation 5). @type {null} */
    this.attackedEvent = null;
    /** `leftDrift` (L41, `NetBool`): which way the 10% drift arm pushes. @type {boolean} */
    this.leftDrift = false;
    /** `cute` (L44, `NetBool`, default true): the 49% chance arm — +25% health, +1 damage, focus roll. @type {boolean} */
    this.cute = true;
    /** `readyToJump` (L47, `NetInt`, default -1): -1 idle; >= 0 counts down to the jump launch. @type {number} */
    this.readyToJump = -1;
    /** `matingCountdown` (L50, `NetInt`): the mating cycle (unported, deviation 3). @type {number} */
    this.matingCountdown = 0;
    /** `yOffset` (L53, `NetFloat`): the hop offset (sprite state, kept for the painter). @type {number} */
    this.yOffset = 0;
    /** `wagTimer` (L56, `NetFloat`): the squash-and-stretch timer (sprite state). @type {number} */
    this.wagTimer = 0;
    /** `readyToMate` (L58, `NetInt`, default 120000): when the slime can next mate (unported, deviation 3). @type {number} */
    this.readyToMate = 120000;
    /** `ageUntilFullGrown` (L61, `NetInt`): mating-only (unported, deviation 3). @type {number} */
    this.ageUntilFullGrown = 0;
    /** `animateTimer` (L63, `NetFloat`): the position-change animation timer (sprite state). @type {number} */
    this.animateTimer = 0;
    /** `timeSinceLastJump` (L65, `NetInt`): ms since the last jump; the trigger arm reads it. @type {number} */
    this.timeSinceLastJump = 0;
    /** `specialNumber` (L68, `NetInt`): the special-slime roll (GreenSlime.cs L136). @type {number} */
    this.specialNumber = 0;
    /** `firstGeneration` (L71, `NetBool`): set true by the mine ctor (GreenSlime.cs L275). @type {boolean} */
    this.firstGeneration = false;
    /** `color` (L74, `NetColor`): the slime's tint (the renderer reads it). @type {{r:number,g:number,b:number}} */
    this.color = { r: 255, g: 255, b: 255 };
    /** `facePosition` (L84, private `NetVector2`): the face drift target (GreenSlime.cs L843-893). @type {{x:number,y:number}} */
    this.facePosition = { x: 0, y: 0 };
    /**
     * `farmerPassesThrough` (`Character.cs` L200; set by `collisionWithFarmerBehavior`,
     * GreenSlime.cs L466-469): the ring-520 slime-armor arm. The ring is unported, so it stays
     * `false` — but the ported `isCollidingPosition` reads it, so it must exist.
     * @type {boolean}
     */
    this.farmerPassesThrough = false;

    // ---- the mine ctor body (GreenSlime.cs L130-277), reduced ----
    this.randomStackOffset = randomFloat(0, 100, random); // L133: `Utility.RandomFloat(0f, 100f)`
    this.cute = random.NextDouble() < 0.49; // L134: `Game1.random.NextDouble() < 0.49`
    this.flip = random.NextBool(); // L135: `Game1.random.NextBool()`
    this.specialNumber = random.Next(100); // L136: `Game1.random.Next(100)` — max-exclusive

    // L139's `parseMonsterInfo("Green Slime")` → Monster.cs L443 `moveTowardPlayer(...)` with the
    // data row's field 9 (shipped value 4, deviation 1). The call is the source's own: it arms
    // `isWalkingTowardPlayer` (NPC.cs L5334) and sets the threshold the no-arg
    // `withinPlayerThreshold()` — and with it the jump trigger below — reads.
    this.moveTowardPlayer(moveTowardPlayerThreshold);

    if (mineLevel < 40) {
      // L137: the green-slime gate. The source's `parseMonsterInfo("Green Slime")` (L139) is
      // unported (deviation 1); the stats arrive via ctor options instead.
      const green = random.NextMin(200, 256); // L140: `Game1.random.Next(200, 256)` — max-exclusive
      this.color = {
        // L141: `new Color(green / Game1.random.Next(2, 10), green, (NextDouble() < 0.01) ? 255 : (255 - green))`
        // RNG order kept verbatim: `Next(2, 10)` is evaluated before `NextDouble`.
        r: divTrunc(green, random.NextMin(2, 10)),
        g: green,
        b: random.NextDouble() < 0.01 ? 255 : 255 - green,
      };
      if (random.NextDouble() < 0.01 && mineLevel % 5 !== 0 && mineLevel % 5 !== 1) {
        // L142: the 1% special-item slime. RNG order kept verbatim: `NextDouble()` is evaluated
        // before the two modulo checks.
        this.color = { r: 143, g: 178, b: 0 }; // L144: `new Color(205, 255, 0) * 0.7f` — byte-truncated
        this.hasSpecialItem = true; // L145
        this.health *= 3; // L146: `this.Health *= 3`
        this.damageToFarmer *= 2; // L147: `this.DamageToFarmer *= 2`
      }
      // L149-152: the slime-hutch drop arm (`NextDouble() < 0.01 && mailReceived`) — unported (deviation 2).
    }
    // L154-221: the sludge arm (`mineLevel >= 40`) and L234-274: the GoldCoin / AQUA_SLIME arms —
    // all unported (deviation 2); at those levels the slime keeps its base stats and default color.

    if (this.cute) {
      // L223-227: the `cute` stat arm
      this.health += divTrunc(this.health, 4); // L225: `this.Health += this.Health / 4` — integer division
      this.damageToFarmer++; // L226: `this.DamageToFarmer++`
    }
    if (random.NextBool()) {
      // L228-231: the drift coin flip — sets `leftDrift` true on a heads roll only; never assigns false.
      this.leftDrift = true;
    }
    this.slipperiness = 3; // L232: `Slipperiness = 3`
    this.readyToMate = random.NextMin(1000, 120000); // L233: `Game1.random.Next(1000, 120000)`
    this.firstGeneration = true; // L275: `firstGeneration.Value = true`
    // L276: `HideShadow = true` — sprite state, unported (deviation 4).
  }

  /**
   * The nominal tag for the source's `monster is GreenSlime slime` type check
   * (GameLocation.cs L4840, `onMonsterKilled`): the shell's painter and tests read it in place of
   * `instanceof` (cross-port instanceof is forbidden). @type {boolean}
   */
  get isGreenSlime() {
    return true; // GameLocation.cs L4840
  }

  /**
   * `takeDamage(int damage, int xTrajectory, int yTrajectory, bool isBomb, double addedPrecision,
   * Farmer who)` (GreenSlime.cs L370-458), the six-arg override of {@link Monster#takeDamage}.
   *
   * Unlike the base, the trajectory is passed **raw** to `setTrajectory` (L397, no `/3`), and the
   * slime sheds **nothing on death** — the death arm (L401-455) is sound/stats/sprites only, and a
   * source-wide grep confirms GreenSlime never calls `deathAnimation`. Chunks are shed only on
   * non-fatal hits, via `damageMonster`'s `monster.shedChunks(Game1.random.Next(1, 3))`
   * (GameLocation.cs L4790).
   *
   * Reductions: the stacked-slime arm (L372-378: fires `attackedEvent`, zeroes trajectory,
   * damage=1) is unported — no stacked slimes in the demo; `shake(1000)` (L391, NPC.cs L4725)
   * and `playSound` (L398, L403) are unported; `Game1.stats.SlimesKilled` (L404), the mate
   * clear (L405-408), the hard-mode respawn (L409-424) and the death sprites (L427-453) are
   * unported. `Game1.random` is the monster's injected RNG.
   *
   * @param {number} damage - pre-reduction damage.
   * @param {number} xTrajectory - knockback x, passed raw (no `/3`, unlike Monster.cs L608).
   * @param {number} yTrajectory - knockback y, passed raw.
   * @param {boolean} isBomb - unread by this override; kept for the call shape.
   * @param {number} addedPrecision - shrinks the miss chance (L380).
   * @param {object|null} who - the attacker; unread here, kept for the call shape.
   * @returns {number} the damage dealt, or -1 on a miss (L382).
   */
  takeDamage(damage, xTrajectory, yTrajectory, isBomb, addedPrecision, who) {
    void isBomb; // L370: unread by this override; kept for the six-arg contract
    void who; // L370: same — the source reads `who` only in the unported arms
    // L372-378: the stacked-slime arm — unported (no stacked slimes in the demo).
    let actualDamage = Math.max(1, damage - this.resilience); // L379: `Math.Max(1, damage - resilience.Value)`
    if (this.game1Random.NextDouble() < this.missChance - this.missChance * addedPrecision) {
      // L380-383: the miss roll
      actualDamage = -1; // L382
    } else {
      if (this.game1Random.NextDouble() < 0.025 && this.cute) {
        // L386: the `cute` focus branch. RNG order kept verbatim: `NextDouble()` rolls first,
        // then `cute` is checked.
        if (!this.focusedOnFarmers) {
          // L388-392: the first-focus arm — halve the contact damage, then lock on
          this.damageToFarmer += divTrunc(this.damageToFarmer, 2); // L390: `DamageToFarmer += DamageToFarmer / 2`
          // L391: `shake(1000)` — NPC.cs L4725, unported (deviation 4).
        }
        this.focusedOnFarmers = true; // L393
      }
      this.slipperiness = 3; // L395: `Slipperiness = 3`
      this.health -= actualDamage; // L396: `Health -= actualDamage`
      this.setTrajectory(xTrajectory, yTrajectory); // L397: the raw trajectory (no `/3`, unlike Monster.cs L608)
      // L398: `currentLocation.playSound("slimeHit")` — sound unported (deviation 4).
      this.readyToJump = -1; // L399: `readyToJump.Value = -1`
      this.isWalkingTowardPlayer = true; // L400: `IsWalkingTowardPlayer = true`
      if (this.health <= 0) {
        // L401-455: the death arm. `playSound("slimedead")` (L403) and `Game1.stats.SlimesKilled++`
        // (L404) unported; the mate clear (L405-408), the hard-mode respawn (L409-424) and the
        // four death sprites (L427-453) unported. The slime sheds NO chunks here — a source-wide
        // grep confirms GreenSlime never calls `deathAnimation`; the chunk shed rides
        // `damageMonster`'s non-fatal `shedChunks(Next(1, 3))` call (GameLocation.cs L4790).
      }
    }
    return actualDamage; // L457
  }

  /**
   * `shedChunks(int number, float scale)` (GreenSlime.cs L460-464): delegate to the location's
   * radial-debris seam (`Game1.createRadialDebris`, Game1.cs L10821-10863). The origin is the
   * slime's standing pixel + 32 px, the ground level is `TilePoint.Y`, the color is this slime's
   * tint, and the velocity is `4 * scale`.
   * @param {number} number - the chunk count
   * @param {number} [scale=0.75] - the velocity scale; the override shadows the base's default,
   *   so it carries the same `0.75` (Monster.cs L539) or a 1-arg call would shed at NaN velocity
   */
  shedChunks(number, scale = 0.75) {
    if (!this.currentLocation || typeof this.currentLocation.spawnRadialDebris !== 'function') {
      return; // the seam is optional; a headless slime without a location sheds nothing
    }
    const origin = this.standingPixel; // L462: `StandingPixel`
    this.currentLocation.spawnRadialDebris(number, {
      x: origin.x + 32, // L463: `standingPixel.X + 32`
      y: origin.y, // L463: `standingPixel.Y`
    }, this.tilePoint.y, this.color, 4 * scale, this.game1Random); // L463: `TilePoint.Y`, color, `4f * scale`
  }

  /**
   * `collisionWithFarmerBehavior()` (GreenSlime.cs L466-469): set `farmerPassesThrough` from the
   * ring-520 check. The ring is unported, so the field stays `false` — but the ported
   * `isCollidingPosition` reads it, so the assignment must happen.
   */
  collisionWithFarmerBehavior() {
    this.farmerPassesThrough = false; // L468: `farmerPassesThrough = Player.isWearingRing("520")` — the ring is unported
  }

  /**
   * `behaviorAtGameTick(GameTime time)` (GreenSlime.cs L836-1033), reduced.
   *
   * Structure kept verbatim: the face-drift switch (L843-893), then the mating arms
   * (L838-967, unported — deviation 3) collapse to `addedSpeed = 0` (the `!isGlowing` arm,
   * L968-971, with glow unported), then `base.behaviorAtGameTick` (L972), then the **else-if
   * chain** — jump launch (L973-991), else the 10% drift (L993-1018), else the jump trigger
   * (L1019-1032). The Frost Jelly glow arm inside the trigger (L1021-1025) is unported, so the
   * trigger's else arm is `addedSpeed = 0; readyToJump = 800`.
   *
   * `timeSinceLastJump` increments here (the source does it in `updateAnimation` at L807, gated
   * on `stunTime <= 0`); the port increments it every tick so the trigger arm (L1019) can read it.
   *
   * @param {number} deltaMs - the tick length in ms.
   */
  behaviorAtGameTick(deltaMs) {
    // the face drift (GreenSlime.cs L843-893): nudge `facePosition` toward the facing direction.
    // The source's ±2 px steps and ±8 px clamps are verbatim; the switch cases map to FACING.
    switch (this.facingDirection) {
      case FACING.DOWN: // L845-858: case 2
        if (this.facePosition.x > 0) this.facePosition.x -= 2; // L846-849
        else if (this.facePosition.x < 0) this.facePosition.x += 2; // L850-853
        if (this.facePosition.y < 0) this.facePosition.y += 2; // L854-857
        break;
      case FACING.RIGHT: // L859-868: case 1
        if (this.facePosition.x < 8) this.facePosition.x += 2; // L860-863
        if (this.facePosition.y < 0) this.facePosition.y += 2; // L864-867
        break;
      case FACING.LEFT: // L869-878: case 3
        if (this.facePosition.x > -8) this.facePosition.x -= 2; // L870-873
        if (this.facePosition.y < 0) this.facePosition.y += 2; // L874-877
        break;
      case FACING.UP: // L879-892: case 0
        if (this.facePosition.x > 0) this.facePosition.x -= 2; // L880-883
        else if (this.facePosition.x < 0) this.facePosition.x += 2; // L884-887
        if (this.facePosition.y > -8) this.facePosition.y -= 2; // L888-891
        break;
      default:
        break;
    }

    // L838-967: the mating arms — unported (deviation 3). The `!isGlowing` arm (L968-971)
    // collapses to zero because glow is unported (deviation 4).
    this.addedSpeed = 0; // L968-971: `else if (!isGlowing) addedSpeed = 0f`
    super.behaviorAtGameTick(deltaMs); // L972: `base.behaviorAtGameTick(time)`

    if (this.readyToJump !== -1) {
      // L973-991: the jump launch — count `readyToJump` down, then hop away from the player.
      this.halt(); // L975: `Halt()`
      this.isWalkingTowardPlayer = false; // L976: `IsWalkingTowardPlayer = false`
      this.readyToJump -= deltaMs; // L977: `readyToJump -= time.ElapsedGameTime.Milliseconds`
      // L978: `Sprite.currentFrame = 16 + (800 - readyToJump) / 200` — sprite state, unported.
      if (this.readyToJump <= 0) {
        // L981: `timeSinceLastJump = timeSinceLastJump` — the decompile's self-assignment no-op.
        this.slipperiness = 10; // L982: `Slipperiness = 10`
        this.isWalkingTowardPlayer = true; // L983: `IsWalkingTowardPlayer = true`
        this.readyToJump = -1; // L984: `readyToJump.Value = -1`
        this.invincibleCountdown = 0; // L985: `invincibleCountdown.Value = 0`
        const player = this.findPlayer(); // L986: `Player`
        if (player) {
          const away = getAwayFromPlayerTrajectory(this.getBoundingBox(), player, this.game1Random); // L986
          // L987-988: `trajectory.X = (0f - trajectory.X) / 2f` — float divide, then the `(int)`
          // cast lands in `setTrajectory` at L990.
          this.setTrajectory(Math.trunc((0 - away.x) / 2), Math.trunc((0 - away.y) / 2)); // L990
        }
        this.doJump(); // L989: `jumpEvent.Fire(trajectory)` — the netcode event collapses to the direct call (deviation 5)
      }
    } else if (this.game1Random.NextDouble() < 0.1 && !this.focusedOnFarmers) {
      // L993-1018: the 10% sideways drift — rolls AND requires not-focused, then nudges the
      // position along the facing axis with a `nextPosition` collision probe.
      const speed = this.speed; // L999/L1003/L1008/L1012: `speed` — the character's speed stat
      if (this.facingDirection === FACING.UP || this.facingDirection === FACING.DOWN) {
        // L995-1005: facing 0/2 drifts on X
        if (this.leftDrift && !this._probeCollides(this.nextPosition(FACING.LEFT))) {
          this.position.x -= speed; // L997-999: `leftDrift` probes `nextPosition(3)`, moves left
        } else if (!this.leftDrift && !this._probeCollides(this.nextPosition(FACING.RIGHT))) {
          this.position.x += speed; // L1001-1003: else probes `nextPosition(1)`, moves right
        }
      } else if (this.leftDrift && !this._probeCollides(this.nextPosition(FACING.UP))) {
        this.position.y -= speed; // L1006-1008: facing 1/3, `leftDrift` probes `nextPosition(0)`, moves up
      } else if (!this.leftDrift && !this._probeCollides(this.nextPosition(FACING.DOWN))) {
        this.position.y += speed; // L1010-1012: else probes `nextPosition(2)`, moves down
      }
      if (this.game1Random.NextDouble() < 0.08) {
        this.leftDrift = !this.leftDrift; // L1014-1017: the 8% flip, AFTER the move
      }
    } else if (
      this.withinPlayerThreshold() &&
      this.timeSinceLastJump > (this.focusedOnFarmers ? 1000 : 4000) &&
      this.game1Random.NextDouble() < 0.01 &&
      this.stackedSlimes <= 0
    ) {
      // L1019-1032: the jump trigger
      // L1021-1025: the Frost Jelly glow arm — unported (deviation 4); the else arm runs.
      this.addedSpeed = 0; // L1028: `addedSpeed = 0f`
      // L1029: `stopGlowing()` — unported (deviation 4).
      this.readyToJump = 800; // L1030: `readyToJump.Value = 800`
    }

    // `timeSinceLastJump` increments here (the source does it in `updateAnimation` at L807, gated
    // on `stunTime <= 0`); the port increments it every tick so the trigger arm can read it.
    if (this.stunTime <= 0) {
      this.timeSinceLastJump += deltaMs; // L807: `timeSinceLastJump += time.ElapsedGameTime.Milliseconds`
    }
  }

  /**
   * `doJump()` (GreenSlime.cs L1035-1042): the source plays a sound and sets
   * `Sprite.currentFrame = 1`; both are unported (no sound, no sprite), so this is a no-op kept
   * so the jump launch has a call site (the `jumpEvent.Fire` collapse, deviation 5).
   */
  doJump() {
    // L1036-1041: `PlaySound(...)` + `Sprite.currentFrame = 1` — both unported
  }

  /**
   * `update(GameTime gameTime)` (GreenSlime.cs L829-834): the source calls
   * `base.Update` then `updateAnimation`. The base `Monster.update` (Monster.cs L677-741) is
   * ported and drives the movement; `updateAnimation` (L790-827) is sprite state, unported —
   * except `timeSinceLastJump` (L807), which {@link GreenSlime#behaviorAtGameTick} increments.
   * @param {number} deltaTime - the frame length in seconds (the engine's shape)
   * @param {Object|null} [location] - the location
   */
  update(deltaTime, location = null) {
    super.update(deltaTime, location); // L830: `base.Update(gameTime)`
    // L831: `updateAnimation(gameTime)` — sprite state, unported (its `timeSinceLastJump`
    // increment moved into `behaviorAtGameTick`, above)
  }
}

export default GreenSlime;