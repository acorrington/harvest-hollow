/**
 * Monster — the hostile combat entity (Phase 13).
 *
 * Source of truth: `Source Code/StardewValley.Monsters/Monster.cs` (Stardew Valley 1.6.15,
 * ILSpy-style decompile). Line anchors below point into that file unless another file is named.
 *
 * ## Port deviations (all settled, all documented here)
 *
 *  1. **`Monster : NPC` collapses to `Monster : Character`.** The C# base (Monster.cs L44) is
 *     `NPC`, which this port does not carry. Every NPC member Monster actually reads is declared
 *     here instead: `currentLocation` (Character.cs L500-509), `lastPosition` (NPC.cs L270),
 *     `blockedInterval` (Character.cs L103), `isCharging` (Character.cs L147),
 *     `ignoreMovementAnimations` (Character.cs L208), `willDestroyObjectsUnderfoot`
 *     (Character.cs L315-325), `isWalkingTowardPlayer` (NPC.cs L154) and
 *     `moveTowardPlayerThreshold` (NPC.cs L248-249). Rule 7's chain is therefore
 *     `Monster extends Character` in the port, `GreenSlime extends Monster` below.
 *  2. **`parseMonsterInfo` (L424-463) is not ported** — it reads `DataLoader.Monsters(Game1.content)`,
 *     and the content pipeline does not exist here. Stats arrive as constructor options instead;
 *     `GreenSlime` pins the demo's green-slime numbers (health 10, damage 2).
 *  3. **Netcode is unported**: every `NetInt`/`NetBool`/`NetDouble` is a plain field, the
 *     `trajectoryEvent`/`parryEvent`/`deathAnimEvent` network events collapse to direct calls
 *     (`setTrajectory` → {@link Monster#doSetTrajectory}, L617-635), and the `Game1.IsMasterGame`
 *     gates always take the master arm — single player.
 *  4. **The `isRafting` gate reduces to the threshold check.** L643 and L700 both read
 *     `if (!Player.isRafting || !withinPlayerThreshold(4))`; `isRafting` is unported (no water),
 *     so the reduced gate is the threshold alone: monsters chase when within it
 *     (settled this phase, see `references/quirks.md`).
 *  5. **`updateMovement` (L876-961) is not wired.** In the source, `base.update` (L702) reaches
 *     `Monster.updateMovement` through `Character.update`'s `updateMovement` call (Character.cs
 *     L1537 → NPC.cs L3143), and `behaviorAtGameTick` (L637) early-returns in single player
 *     because `!isRafting` is true at L643. The port merges the two into one path —
 *     {@link Monster#behaviorAtGameTick} — gated by the reduced threshold check above. The
 *     `updateMovement`-only fields (`jitteriness` L95, `skipHorizontal` L116,
 *     `timeBeforeAIMovementAgain` L74, decayed at L639-641) are still declared, and the timer
 *     still decays, so the fields stay honest; only the `checkHorizontalMovement`/
 *     `checkVerticalMovement`/`defaultMovementBehavior` machinery behind them is not ported.
 *  6. **Not ported at all**: sprites and animation (`Sprite.Animate*`, `deathAnimation` L551),
 *     sound (`playSound` L607, the ambient-idle arm L1344-1366), glow (`startGlowing`/`stopGlowing`
 *     L377-378, L693), the slide sprite (L1078-1081), `UpdateExtrapolation` (L687, netcode),
 *     emotes, the controller leash (L729-732), the glider reflect/broadcast arms (L1087-1101,
 *     L1130-1133) and `characterDestroyObjectWithinRectangle` (L1168, L1214, L1260, L1306 —
 *     `willDestroyObjectsUnderfoot` is false for every demo monster, set at L442, so those arms
 *     are unreachable anyway).
 *
 * ## Coordinate space
 * Same as {@link Character}: map pixels at the source's 64 px/tile. `MovePosition` uses the
 * **subtract** convention for vertical velocity — `position.Y -= yVelocity` (L1058), the
 * knockback sign — which is why {@link Monster#update} does not call the base integrator
 * (the {@link Farmer}'s L2504-2508 precedent says it best: running both adds the impulse twice).
 *
 * @module characters/Monster
 */

import { Character, FACING } from './Character.js';
import { createRandomFromSeeds } from '../random.js';
import { SOURCE_TILE_SIZE } from '../constants.js';

/**
 * Shift one box without mutating it — the `nextPosition.X += …` mutations at L1046-1047 and
 * L1150-1152 need a fresh box each probe, the way `GetBoundingBox()` returns a value type.
 * The same helper lives in Farmer.js L274-276; duplicated here the way Grass.js L126-137
 * duplicates `isFarmerCharacter`, to keep this module's dependency set self-contained.
 * @param {{ x: number, y: number, width: number, height: number }} box
 * @param {number} dx @param {number} dy
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function offsetRect(box, dx, dy) {
  return { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height };
}

/**
 * `Utility.Lerp(a, b, t)` (Utility.cs L2565-2568): `a + t * (b - a)`. The lerp collision walk
 * at L1046-1047 samples the straight line from the box's start to its end; `src/js` has no
 * Utility module, so the two-line formula lives here.
 * @param {number} a @param {number} b @param {number} t
 * @returns {number}
 */
function lerp(a, b, t) {
  return a + t * (b - a); // Utility.cs L2567
}

/**
 * `who is Farmer` — the demo's `farmers` collection is an alias of `characters`
 * (FarmWorld.js L239-244, ruleset/index.js L71), so once monsters spawn they leak into it.
 * Both readers of `location.farmers` inside this file (the `farmers.Any()` gate at L696 and
 * the `findPlayer` sweep at L307) filter with the same duck type
 * `GameLocation.isFarmerCharacter` uses (GameLocation.js L1741-1743): the `isFarmer` flag or
 * polled input. Duplicated locally per the Grass.js L126-137 precedent.
 * @param {Object|null} who
 * @returns {boolean}
 */
function isFarmerCharacter(who) {
  return !!who && (who.isFarmer === true || typeof who.pollInput === 'function');
}

/**
 * `StardewValley.Monsters.Monster` (Monster.cs L44-1367), extended from {@link Character} per
 * deviation 1 above. The nominal type tag is {@link Character#isMonster} (L254:
 * `public override bool IsMonster => true`), which is what `Farmer.checkDamage` and
 * `GameLocation.damageMonster` test instead of `instanceof`.
 */
export class Monster extends Character {
  /**
   * `defaultInvincibleCountdown` (Monster.cs L72): the post-hit invincibility window the
   * damage path sets via {@link Monster#setInvincibleCountdown}.
   * @type {number}
   */
  static defaultInvincibleCountdown = 450; // L72

  /**
   * @param {object} [options] - every {@link Character} option is forwarded; these are the
   *   monster's own, standing in for the `parseMonsterInfo` data load (deviation 2).
   * @param {number} [options.damageToFarmer=0] - L77/L163-173.
   * @param {number} [options.health=0] - L80; `maxHealth` defaults to this value (L428).
   * @param {number} [options.maxHealth] - L83.
   * @param {number} [options.resilience=0] - L86: flat damage reduction (L598).
   * @param {number} [options.slipperiness=2] - L89: knockback damping denominator.
   * @param {number} [options.experienceGained=0] - L92.
   * @param {number} [options.jitteriness=0] - L95 (deviation 5: declared, not wired).
   * @param {number} [options.missChance=0] - L98: hit-miss probability (L600).
   * @param {boolean} [options.isGlider=false] - L101 (the glider arms are not ported).
   * @param {boolean} [options.mineMonster=false] - L104.
   * @param {boolean} [options.hasSpecialItem=false] - L107.
   * @param {string[]} [options.objectsToDrop=[]] - L113.
   * @param {number} [options.moveTowardPlayerThreshold=0] - NPC.cs L248-249, what
   *   {@link Monster#moveTowardPlayer} would set from the data row (L443).
   * @param {boolean} [options.focusedOnFarmers=false] - L130/L228-238.
   * @param {boolean} [options.ignoreDamageLOS=false] - L149.
   * @param {boolean} [options.isHardModeMonster=false] - L155.
   * @param {object|null} [options.game1Random=null] - `Game1.random` (Game1.cs L2237); the
   *   Farmer.js L580-586 precedent injects it, and the seeded default keeps demo runs
   *   reproducible. The miss roll (L600) and the charge-idle arm (L1344) draw from it.
   * @param {(location: object) => void} [options.onCollision=null] - L152: the
   *   `collisionBehavior` delegate `MovePosition` invokes at L1178/L1224/L1270/L1316.
   * @param {number} [options.knockbackMultiplier=1] - M4 demo extension (Q-147, no source
   *   counterpart): the scale the combat resolver applies to every knockback impulse this
   *   monster takes. 1 = full knockback; below 1 = resistance (Deep-Dweller pins 0.25, its
   *   "heavy knockback resistance"). The field is data only — the ported slide integrator
   *   below still reads `slipperiness`.
   */
  constructor(options = {}) {
    const {
      damageToFarmer = 0,
      health = 0,
      maxHealth,
      resilience = 0,
      slipperiness = 2,
      experienceGained = 0,
      jitteriness = 0,
      missChance = 0,
      isGlider = false,
      mineMonster = false,
      hasSpecialItem = false,
      objectsToDrop = [],
      moveTowardPlayerThreshold = 0,
      focusedOnFarmers = false,
      ignoreDamageLOS = false,
      isHardModeMonster = false,
      game1Random = null,
      onCollision = null,
      knockbackMultiplier = 1,
    } = options;

    super(options);

    /** `timeBeforeAIMovementAgain` (L74): AI re-path cooldown, ms-decayed at L639-641 (deviation 5). @type {number} */
    this.timeBeforeAIMovementAgain = 0;
    /** `damageToFarmer` (L77, `NetInt`); read/written through {@link Monster#DamageToFarmer} (L163-173). @type {number} */
    this.damageToFarmer = damageToFarmer;
    /** `health` (L80, `NetIntDelta`); read/written through {@link Monster#Health} (L176-186). @type {number} */
    this.health = health;
    /** `maxHealth` (L83, `NetInt`); read/written through {@link Monster#MaxHealth} (L189-199). @type {number} */
    this.maxHealth = maxHealth ?? health; // L428: `MaxHealth = Health` after the data load
    /** `resilience` (L86, `NetInt`): subtracted from every hit (L598). @type {number} */
    this.resilience = resilience;
    /** `slipperiness` (L89, `NetInt`, default 2): knockback damping (L1059-1071). @type {number} */
    this.slipperiness = slipperiness;
    /**
     * M4 demo extension (Q-147): the knockback scale the combat resolver multiplies into every
     * impulse (1 = full; Deep-Dweller 0.25). Declared on the base so every monster answers the
     * question uniformly — the resolver never branches on archetype. @type {number}
     */
    this.knockbackMultiplier = knockbackMultiplier;
    /** `experienceGained` (L92, `NetInt`); read/written through {@link Monster#ExperienceGained} (L202-212). @type {number} */
    this.experienceGained = experienceGained;
    /** `jitteriness` (L95, `NetDouble`): the idle-jitter roll of the unported `updateMovement` (L971, deviation 5). @type {number} */
    this.jitteriness = jitteriness;
    /** `missChance` (L98, `NetDouble`): the miss roll at L600. @type {number} */
    this.missChance = missChance;
    /** `isGlider` (L101, `NetBool`): the glider collision arms are not ported (deviation 6). @type {boolean} */
    this.isGlider = isGlider;
    /** `mineMonster` (L104, `NetBool`). @type {boolean} */
    this.mineMonster = mineMonster;
    /** `hasSpecialItem` (L107, `NetBool`): the 1% special slime marker (GreenSlime.cs L145). @type {boolean} */
    this.hasSpecialItem = hasSpecialItem;
    /** `objectsToDrop` (L113, `NetStringList`): the drop table `GameLocation.monsterDrop` reads. @type {string[]} */
    this.objectsToDrop = [...objectsToDrop];
    /** `skipHorizontal` (L116): the unported `updateMovement`'s horizontal-skip timer (L887-948, deviation 5). @type {number} */
    this.skipHorizontal = 0;
    /** `invincibleCountdown` (L119): ms of post-hit invincibility, decayed at L688-695. @type {number} */
    this.invincibleCountdown = 0;
    /** `stunTime` (L124, `NetInt`, default 0): ms of stun; blocks {@link Monster#movePosition} (L1013-1016). @type {number} */
    this.stunTime = 0;
    /** `initializedForLocation` (L127): the one-shot init gate of {@link Monster#update} (L679-683). @type {boolean} */
    this.initializedForLocation = false;
    /** `netFocusedOnFarmers` (L130, `NetBool`) behind {@link Monster#focusedOnFarmers} (L228-238). @type {boolean} */
    this.focusedOnFarmers = focusedOnFarmers;
    /** `ignoreDamageLOS` (L149, `NetBool`): read by `GameLocation.isMonsterDamageApplicable`. @type {boolean} */
    this.ignoreDamageLOS = ignoreDamageLOS;
    /** `onCollision` (L152, `collisionBehavior` delegate): invoked when a blocked direction arm fires. @type {((location: object) => void)|null} */
    this.onCollision = onCollision;
    /** `isHardModeMonster` (L155, `NetBool`): the skull-cavern flag `parseMonsterInfo` would set (L421). @type {boolean} */
    this.isHardModeMonster = isHardModeMonster;
    /** `slideAnimationTimer` (L157, private): the slide-sprite timer (L1074-1082); the sprite is unported, the field resets at L599. @type {number} */
    this.slideAnimationTimer = 0;

    // ---- NPC/Character base members Monster reads (deviation 1) --------------------------
    /** `Character.currentLocation` (Character.cs L500-509): kept current by `addCharacter` (GameLocation.js L1457-1463). @type {object|null} */
    this.currentLocation = null;
    /** `NPC.lastPosition` (NPC.cs L270): written at L1017, read by the unported `updateMovement` (L870, L889, L957). @type {{ x: number, y: number }} */
    this.lastPosition = { x: 0, y: 0 };
    /** `Character.blockedInterval` (Character.cs L103): ms blocked against a direction; charges at 5000 (L1338-1343). @type {number} */
    this.blockedInterval = 0;
    /** `Character.isCharging` (Character.cs L147): set when the blocked interval expires (L1341); walks through walls. @type {boolean} */
    this.isCharging = false;
    /** `Character.ignoreMovementAnimations` (Character.cs L208): gates the (unported) walk animation arms. @type {boolean} */
    this.ignoreMovementAnimations = false;
    /** `Character.willDestroyObjectsUnderfoot` (Character.cs L315-325): `parseMonsterInfo` sets it false (L442), so the destroy arms stay unreachable. @type {boolean} */
    this.willDestroyObjectsUnderfoot = false;
    /** `NPC.isWalkingTowardPlayer` (NPC.cs L154): cleared at L647, read by the unported `updateMovement` (L878). @type {boolean} */
    this.isWalkingTowardPlayer = false;
    /** `NPC.moveTowardPlayerThreshold` (NPC.cs L248-249): set by {@link Monster#moveTowardPlayer} (L443). @type {number} */
    this.moveTowardPlayerThreshold = moveTowardPlayerThreshold;
    /** `NPC.IsInvisible` (NPC.cs L735): the draw/sight gate `GameLocation.damageMonster` reads (L4649); no demo monster is ever invisible. @type {boolean} */
    this.isInvisible = false;

    /**
     * `Game1.random` (Game1.cs L2237): the miss roll (L600) and the charge-idle arm (L1344)
     * draw from it. Injected like the Farmer's (Farmer.js L580-586); seeded default keeps the
     * demo reproducible.
     * @type {object}
     */
    this.game1Random = game1Random ?? createRandomFromSeeds(0);
  }

  // ------------------------------------------------------------------- properties

  /**
   * `IsMonster` (Monster.cs L254: `public override bool IsMonster => true`). The nominal tag
   * `Farmer.checkDamage` (Farmer.js L2342) and `GameLocation.damageMonster` test instead of
   * `instanceof`; the base {@link Character#isMonster} answers false.
   * @returns {boolean}
   */
  get isMonster() {
    return true; // L254
  }

  /** `DamageToFarmer` (Monster.cs L163-173). @returns {number} */
  get DamageToFarmer() {
    return this.damageToFarmer; // L167
  }

  /** Setter for `DamageToFarmer` (Monster.cs L169-172). @param {number} value */
  set DamageToFarmer(value) {
    this.damageToFarmer = value; // L171
  }

  /** `Health` (Monster.cs L176-186). @returns {number} */
  get Health() {
    return this.health; // L180
  }

  /** Setter for `Health` (Monster.cs L182-185). @param {number} value */
  set Health(value) {
    this.health = value; // L184
  }

  /** `MaxHealth` (Monster.cs L189-199). @returns {number} */
  get MaxHealth() {
    return this.maxHealth; // L193
  }

  /** Setter for `MaxHealth` (Monster.cs L195-198). @param {number} value */
  set MaxHealth(value) {
    this.maxHealth = value; // L197
  }

  /** `ExperienceGained` (Monster.cs L202-212). @returns {number} */
  get ExperienceGained() {
    return this.experienceGained; // L206
  }

  /** Setter for `ExperienceGained` (Monster.cs L208-211). @param {number} value */
  set ExperienceGained(value) {
    this.experienceGained = value; // L210
  }

  /** `Slipperiness` (Monster.cs L215-225). @returns {number} */
  get Slipperiness() {
    return this.slipperiness; // L219
  }

  /** Setter for `Slipperiness` (Monster.cs L221-224). @param {number} value */
  set Slipperiness(value) {
    this.slipperiness = value; // L223
  }

  // ------------------------------------------------- NPC/Character base members (methods)

  /**
   * `NPC.setTilePosition(Point p)` (NPC.cs L7158-7161) / `NPC.setTilePosition(int x, int y)`
   * (NPC.cs L7163-7166): place the sprite origin at the tile's **top-left** corner —
   * `Position = new Vector2(x * 64, y * 64)` — which is *not* the centered placement the
   * `Character` helpers use (`setTileLocation` centers the sprite origin, `centerOnTile` centers
   * the bounding box); the source's mine-spawn path calls this exact form, so the port keeps it
   * exact. The `Point` overload is folded into one method with a tile-coord default.
   *
   * @param {number|{x:number,y:number}} x - tile X, or a tile `Point`
   * @param {number} [y] - tile Y (ignored when `x` is a `Point`)
   */
  setTilePosition(x, y = 0) {
    if (typeof x === 'object' && x !== null) {
      this.setTilePosition(x.x, x.y); // L7160: `setTilePosition(p.X, p.Y)`
      return;
    }
    this.position = { x: x * SOURCE_TILE_SIZE, y: y * SOURCE_TILE_SIZE }; // L7165: `Position = new Vector2(x * 64, y * 64)`
  }

  // ------------------------------------------------------------------- targeting

  /**
   * `moveTowardPlayer(int threshold)` (NPC.cs L5332-5336): arm the chase. `parseMonsterInfo`
   * calls it with the data row's threshold (Monster.cs L443).
   * @param {number} threshold - tile radius {@link Monster#withinPlayerThreshold} uses.
   */
  moveTowardPlayer(threshold) {
    this.isWalkingTowardPlayer = true; // NPC.cs L5334
    this.moveTowardPlayerThreshold = threshold; // NPC.cs L5335
  }

  /**
   * `findPlayer()` (Monster.cs L299-320): the farmer this monster should chase. With no
   * location it would return `Game1.player` (L301-303); the demo's stand-in for that global
   * lives on the location (`GameLocation.player`, GameLocation.js L366 — the Tree.js
   * `this._location?.player` precedent), so a location-less monster answers null and its
   * callers' `Player` dereferences never run before `addCharacter` sets `currentLocation`.
   *
   * The sweep (L307-318) iterates `currentLocation.farmers`; because the demo aliases that
   * collection to `characters` (FarmWorld.js L239-244), the loop filters with the farmer duck
   * type above (deviation: the source's collection only ever holds farmers).
   * @returns {object|null} the best-priority non-hidden farmer, or the location's player stand-in.
   */
  findPlayer() {
    if (!this.currentLocation) return null; // L301-303: `Game1.player` — the demo stand-in lives on the location
    let bestFarmer = this.currentLocation.player ?? null; // L305: `Farmer bestFarmer = Game1.player`
    let bestPriority = Infinity; // L306: `double.MaxValue`
    for (const f of this.currentLocation.farmers ?? []) {
      if (!isFarmerCharacter(f)) continue; // demo adaptation: the `farmers` alias leaks monsters in (header)
      if (f.hidden) continue; // L309: `!f.hidden.Value`
      const priority = this.findPlayerPriority(f); // L311
      if (priority < bestPriority) {
        bestPriority = priority; // L313
        bestFarmer = f; // L315
      }
    }
    return bestFarmer; // L319
  }

  /**
   * `findPlayerPriority(Farmer f)` (Monster.cs L322-325): squared pixel distance — no sqrt,
   * because only comparisons consume it.
   * @param {object} f
   * @returns {number}
   */
  findPlayerPriority(f) {
    const dx = f.position.x - this.position.x; // L324: `(f.Position - Position)`
    const dy = f.position.y - this.position.y;
    return dx * dx + dy * dy; // L324: `.LengthSquared()`
  }

  /**
   * `withinPlayerThreshold(int threshold)` (NPC.cs L5348-5361), with Monster's no-arg override
   * (Monster.cs L336-343) folded in front of it: a focused monster (L338-342) always answers
   * true. The source splits the two across the class hierarchy; the port keeps one method
   * because every call site passes an explicit threshold (L643, L700, L729) and the default
   * reproduces the no-arg form.
   * @param {number} [threshold=this.moveTowardPlayerThreshold] - NPC.cs L5345's default.
   * @returns {boolean}
   */
  withinPlayerThreshold(threshold = this.moveTowardPlayerThreshold) {
    if (this.focusedOnFarmers) return true; // Monster.cs L338-342: the no-arg override's focused arm
    if (this.currentLocation && (this.currentLocation.farmers ?? []).length === 0) {
      return false; // NPC.cs L5350-5353: `!currentLocation.farmers.Any()`
    }
    const player = this.findPlayer(); // NPC.cs L5354
    if (!player) return false; // no player stand-in yet — nothing to be within threshold of
    const playerTile = player.tile; // NPC.cs L5354: `findPlayer().Tile`
    const myTile = this.tile; // NPC.cs L5355: `Tile`
    return (
      Math.abs(myTile.x - playerTile.x) <= threshold && // NPC.cs L5356
      Math.abs(myTile.y - playerTile.y) <= threshold
    );
  }

  // ------------------------------------------------------------------- damage surface

  /**
   * `ShouldMonsterBeRemoved()` (Monster.cs L352-355): the death gate `GameLocation.damageMonster`
   * tests after applying damage (GameLocation.cs L4877-4885).
   * @returns {boolean}
   */
  ShouldMonsterBeRemoved() {
    return this.health <= 0; // L354: `Health <= 0`
  }

  /**
   * `isInvincible()` (Monster.cs L369-372): true while the post-hit countdown runs. The
   * hitbox loop of `damageMonster` gates on it (GameLocation.cs L4643-4666).
   * @returns {boolean}
   */
  isInvincible() {
    return this.invincibleCountdown > 0; // L371
  }

  /**
   * `setInvincibleCountdown(int time)` (Monster.cs L374-379): the post-hit window. The glow
   * calls (L377-378) are unported (deviation 6); the countdown is what {@link Monster#isInvincible}
   * reads and {@link Monster#update} decays (L688-695).
   * @param {number} time - ms.
   */
  setInvincibleCountdown(time) {
    this.invincibleCountdown = time; // L376
    // L377-378: `startGlowing(new Color(255, 0, 0), border: false, 0.25f)` + glow transparency — unported.
  }

  /**
   * `takeDamage(int damage, int xTrajectory, int yTrajectory, bool isBomb, double addedPrecision,
   * Farmer who)` (Monster.cs L591-615). The `Farmer`-facing overload (L591-594) forwards to the
   * `hitSound` overload (L596-615) with `"hitEnemy"`; the port keeps the six-argument shape and
   * drops the sound (L607, deviation 6). `Game1.random` (L600) is the monster's injected RNG.
   *
   * C# integer division `xTrajectory / 3` (L608) is `Math.trunc(xTrajectory / 3)` here, per the
   * port's standing convention. `deathAnimation()` (L611) is unported — death is signalled by
   * `health <= 0`, which {@link Monster#ShouldMonsterBeRemoved} and the damage tail read.
   *
   * @param {number} damage - pre-reduction damage.
   * @param {number} xTrajectory - knockback x, px/frame@60 (divided by 3 at L608).
   * @param {number} yTrajectory - knockback y, same units.
   * @param {boolean} isBomb - the source reads it only in subclass overrides (GreenSlime.cs
   *   L370-458 branches on it); the base ignores it.
   * @param {number} addedPrecision - shrinks the miss chance (L600).
   * @param {object|null} who - the attacker; unread by the base, kept for the call shape.
   * @returns {number} the damage dealt, or -1 on a miss (L602).
   */
  takeDamage(damage, xTrajectory, yTrajectory, isBomb, addedPrecision, who) {
    void isBomb; // L591: the base overload never reads it; subclasses do
    void who; // L591: same — the sound it would pick (L607) is unported
    let actualDamage = Math.max(1, damage - this.resilience); // L598: `Math.Max(1, damage - resilience.Value)`
    this.slideAnimationTimer = 0; // L599
    if (this.game1Random.NextDouble() < this.missChance - this.missChance * addedPrecision) {
      // L600-603: the miss roll
      actualDamage = -1; // L602
    } else {
      this.health -= actualDamage; // L606: `Health -= actualDamage`
      // L607: `currentLocation.playSound(hitSound)` — sound unported (deviation 6).
      this.setTrajectory(Math.trunc(xTrajectory / 3), Math.trunc(yTrajectory / 3)); // L608: C# integer division → Math.trunc
      if (this.health <= 0) {
        // L609-612: `deathAnimation()` — unported (deviation 6); `ShouldMonsterBeRemoved` now answers true.
      }
    }
    return actualDamage; // L614
  }

  /**
   * `setTrajectory(Vector2 trajectory)` (Monster.cs L617-620) → `trajectoryEvent.Fire` →
   * `doSetTrajectory` (L622-635). The network event collapses to the direct call (deviation 3),
   * and the `Game1.IsMasterGame` gate (L624) always takes the master arm: a trajectory wins
   * per-axis only when its absolute value beats the current velocity.
   * @param {number} xTrajectory - px/frame@60.
   * @param {number} yTrajectory - px/frame@60.
   */
  setTrajectory(xTrajectory, yTrajectory) {
    this.doSetTrajectory(xTrajectory, yTrajectory); // L619: `trajectoryEvent.Fire(trajectory)`
  }

  /**
   * `doSetTrajectory(Vector2 trajectory)` (Monster.cs L622-635): the larger-absolute-value-wins
   * knockback merge.
   * @param {number} xTrajectory @param {number} yTrajectory
   */
  doSetTrajectory(xTrajectory, yTrajectory) {
    if (Math.abs(xTrajectory) > Math.abs(this.xVelocity)) {
      this.xVelocity = xTrajectory; // L626-629
    }
    if (Math.abs(yTrajectory) > Math.abs(this.yVelocity)) {
      this.yVelocity = yTrajectory; // L630-633
    }
  }

  /**
   * `TakesDamageFromHitbox(Rectangle area_of_effect)` (Monster.cs L994-997): the hitbox loop's
   * per-monster gate (`GameLocation.damageMonster`, GameLocation.cs L4643-4666).
   * @param {{ x: number, y: number, width: number, height: number }} areaOfEffect
   * @returns {boolean}
   */
  TakesDamageFromHitbox(areaOfEffect) {
    return Character.intersects(this.getBoundingBox(), areaOfEffect); // L996: `GetBoundingBox().Intersects(...)`
  }

  /**
   * `OverlapsFarmerForDamage(Farmer who)` (Monster.cs L999-1002): the contact-damage gate
   * `Farmer.checkDamage` reads (Farmer.js L2342).
   * @param {object} who - the farmer.
   * @returns {boolean}
   */
  OverlapsFarmerForDamage(who) {
    return Character.intersects(this.getBoundingBox(), who.getBoundingBox()); // L1001
  }

  /**
   * `hitWithTool(Tool t)` (NPC.cs L1385-1388): the base answers `false` — no tool "interacts"
   * with a monster instead of damaging it. {@link GameLocation#damageMonster} reads it (GameLocation.cs
   * L4681-4684: a `true` answer aborts the whole sweep with `return false`). RockCrab overrides it
   * (RockCrab.cs L96-122) to swallow pickaxe hits; no RockCrab exists in the demo, so the base
   * answer is the one every demo monster gives.
   * @param {object|null} _tool - the wielded tool; unread by the base.
   * @returns {boolean} `false` (NPC.cs L1387).
   */
  hitWithTool(_tool) {
    return false; // NPC.cs L1387
  }

  /**
   * `getExtraDropItems()` (Monster.cs L331-334): the base's empty loot list —
   * {@link GameLocation#monsterDrop} reads it (GameLocation.cs L4467) and turns each entry into
   * item debris (L4492-4495). GreenSlime overrides it (GreenSlime.cs L655-690) with colored-slime
   * item drops built through `ItemRegistry.Create` — unported (no item registry), so the demo's
   * slimes drop nothing through this path and the base's empty list is what ships.
   * @returns {object[]} `[]` (Monster.cs L333: `new List<Item>()`).
   */
  getExtraDropItems() {
    return []; // Monster.cs L333
  }

  /**
   * `ModifyMonsterLoot(Debris debris)` (Monster.cs L391-394): the base returns the debris
   * unchanged — {@link GameLocation#monsterDrop} wraps every drop it builds in this hook
   * (GameLocation.cs L4485, L4489, L4494). Bat (Bat.cs L199-207) and LavaLurk (LavaLurk.cs
   * L425+) override it to swap loot; neither monster exists in the demo.
   * @param {object} debris - the drop being built.
   * @returns {object} the same debris (Monster.cs L393).
   */
  ModifyMonsterLoot(debris) {
    return debris; // Monster.cs L393
  }

  /**
   * `collisionWithFarmerBehavior()` (Character.cs L1366-1368): the base's empty virtual —
   * `Farmer.checkDamage` invokes it on every tagged monster (Farmer.js L2344), and only the
   * subclasses with contact behavior override it (GreenSlime.cs L466-469).
   */
  collisionWithFarmerBehavior() {
    // Character.cs L1366-1368: empty in the base.
  }

  /**
   * `shedChunks(int number, float scale)` (Monster.cs L542-549), reduced. The source's 1-arg
   * forwarder (`shedChunks(int number)` at L537-540 forwards `0.75f` to this overload) collapses
   * into the `scale` default: a JS class body cannot carry two same-named overloads — a second
   * `shedChunks` declaration silently replaces the first — so the 0.75 default is the only way
   * the arity {@link GameLocation#damageMonster} calls (`monster.shedChunks(Game1.random.Next(1, 3))`,
   * GameLocation.cs L4790) lands here with a real scale instead of `undefined` → NaN velocity.
   *
   * The source gates the shed on `Sprite.Texture.Height > Sprite.getHeight() * 4` (L544) — pure
   * sprite state, unported, so the gate is dropped and the seam runs unconditionally (the demo's
   * only monster, GreenSlime, overrides this method anyway; GreenSlime.cs L460-464). The origin is
   * the standing pixel with **no `+32`** offset (L547, unlike GreenSlime's L463), the color is
   * `Color.White`, and the velocity is `4 * scale`.
   *
   * @param {number} number - the chunk count.
   * @param {number} [scale=0.75] - the velocity scale (L539's forwarder default).
   */
  shedChunks(number, scale = 0.75) {
    // L544: `if (Sprite.Texture.Height > Sprite.getHeight() * 4)` — sprite gate, unported.
    if (!this.currentLocation || typeof this.currentLocation.spawnRadialDebris !== 'function') {
      return; // the seam is optional; a headless monster without a location sheds nothing
    }
    const origin = this.standingPixel; // L546-547: `StandingPixel`, no `+32` offset
    this.currentLocation.spawnRadialDebris(number, origin, this.tilePoint.y, { r: 255, g: 255, b: 255 }, 4 * scale, this.game1Random); // L547: `TilePoint.Y`, `Color.White`, `4f * scale`
  }

  /**
   * `Halt()` (Monster.cs L1004-1009): the base halt (Character.cs L684-691, ported as
   * {@link Character#halt}) **plus** the speed save-restore — `base.Halt()` zeroes `speed` in
   * the source's NPC chain, and Monster's override keeps the stat. The ported base `halt()`
   * never touches speed, so the save-restore is a no-op here, kept verbatim so the override's
   * shape stays honest.
   */
  halt() {
    const oldSpeed = this.speed; // L1006
    super.halt(); // L1007
    this.speed = oldSpeed; // L1008
  }

  /**
   * `nextPosition(int direction)` (Character.cs L981-1000): the bounding box nudged by
   * `speed + addedSpeed` along `direction` — the probe the direction arms test. Note there is
   * **no `Math.Ceiling`** here (the Farmer's L8186-8205 override adds one; the base does not),
   * and the nudge is the raw stat, not a millisecond-scaled step.
   * @param {number} direction - 0 up, 1 right, 2 down, 3 left.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  nextPosition(direction) {
    const step = this.speed + Math.trunc(this.addedSpeed); // L987/L990/L993/L996: `speed + (int)addedSpeed`
    switch (direction) {
      case FACING.UP:
        return offsetRect(this.getBoundingBox(), 0, -step); // L987: `nextPosition.Y -= …`
      case FACING.RIGHT:
        return offsetRect(this.getBoundingBox(), step, 0); // L990
      case FACING.DOWN:
        return offsetRect(this.getBoundingBox(), 0, step); // L993
      case FACING.LEFT:
        return offsetRect(this.getBoundingBox(), -step, 0); // L996
      default:
        return this.getBoundingBox(); // the switch has no default arm — the box comes back unshifted
    }
  }

  // ------------------------------------------------------------------- behavior

  /**
   * `behaviorAtGameTick(GameTime time)` (Monster.cs L637-670), reduced per deviations 4-5:
   * the AI re-path timer decays (L639-641), the `isRafting` gate collapses to the threshold
   * check (L643), the chase sets exactly one direction flag from the standing-pixel compare
   * (L647-668), and {@link Monster#movePosition} runs the step (L669).
   *
   * The source's vertical compare is `Math.Abs(playerPixel.Y - monsterPixel.Y) > 192` (L650) —
   * three tiles at the source's scale; at other tile sizes it scales with `tileSize / 64`.
   * The direction arms at L652-668 read inverted in the decompile (`playerPixel.X - monsterPixel.X
   * > 0` → `SetMovingLeft`), and the port reproduces the decompile's mapping verbatim: the
   * monster moves **away** on the x axis and **toward** the player on y when the player is far
   * vertically. That is the shipped behavior this anchor records, quirk and all.
   *
   * @param {number} deltaMs - elapsed milliseconds for this tick.
   */
  behaviorAtGameTick(deltaMs) {
    if (this.timeBeforeAIMovementAgain > 0) {
      this.timeBeforeAIMovementAgain -= deltaMs; // L639-641
    }
    if (!this.withinPlayerThreshold(4)) {
      return; // L643, reduced: `!Player.isRafting || !withinPlayerThreshold(4)` (deviation 4)
    }
    this.isWalkingTowardPlayer = false; // L647
    const monsterPixel = this.standingPixel; // L648: `StandingPixel`
    const player = this.findPlayer(); // L649: `Player`
    if (!player) return; // the location-less case L649 would throw on; the demo answers null instead
    const playerPixel = player.standingPixel;
    if (Math.abs(playerPixel.y - monsterPixel.y) > 3 * this.tileSize) {
      // L650: `> 192` — three tiles, scaled
      if (playerPixel.x - monsterPixel.x > 0) {
        this.setMovingLeft(true); // L652-655: the decompile's mapping, verbatim
      } else {
        this.setMovingRight(true); // L656-659
      }
    } else if (playerPixel.y - monsterPixel.y > 0) {
      this.setMovingUp(true); // L661-664
    } else {
      this.setMovingDown(true); // L665-668
    }
    this.movePosition(deltaMs); // L669: `MovePosition(time, Game1.viewport, currentLocation)`
  }

  /**
   * `update(GameTime time, GameLocation location)` (Monster.cs L677-741), reduced:
   *
   *  - the init gate (L679-683): `InitializeForLocation` is unported, so the flag flips and
   *    nothing else happens — kept so the field stays honest;
   *  - the event polls and `UpdateExtrapolation` (L684-687): netcode, unported (deviation 3);
   *  - the invincibility decay (L688-695): ms countdown, glow skipped;
   *  - the `farmers.Any()` gate (L696-699): filtered through the farmer duck type, since the
   *    demo aliases `farmers` to `characters`;
   *  - **`super.update` is not called** (the L700-703 `base.update` arm): in the source that
   *    chain ends in `Monster.updateMovement` → `MovePosition` (Character.cs L1537 → NPC.cs
   *    L3143 → Monster.cs L956), the same integrator {@link Monster#movePosition} already is,
   *    and the ported {@link Character#update} would add `xVelocity`/`yVelocity` a second time
   *    with the opposite sign (the Farmer.js L2504-2508 precedent). One movement path per
   *    frame, owned by {@link Monster#movePosition};
   *  - the stun branch (L704-718): `IsMasterGame` always true (deviation 3);
   *  - `updateAnimation`, rotation sync (L719-727) and the controller leash (L728-732):
   *    unported (deviation 6);
   *  - the out-of-bounds removal (L733-736): a non-glider monster that leaves the map is
   *    removed; the glider arm (L737-740) is unported with the gliders.
   *
   * M4 seam (pinned as `Q-153` in `docs/quirks.md`): a monster carrying an `archetype` tag
   * (the four M4 classes in `js/characters/`) is driven **solely** by {@link tickMonsters}
   * (`js/monsters/monsterAI.js`) — the shell feeds them through `worldCtx` each frame. The
   * ported `update` therefore skips, for tagged monsters only: the invincibility decay, the
   * `farmers.Any()` gate, `behaviorAtGameTick` (the inverted-x chase that would double-drive
   * movement) and the stun decay — `tickMonsters` decays both timers and dispatches the
   * archetype's own behavior instead. What is kept for every monster: the init flag, the
   * out-of-bounds removal and the cache refresh. `GreenSlime` sets no `archetype` tag, so its
   * ported chase path is untouched.
   *
   * @param {number} deltaTime - seconds since the previous update.
   * @param {object|null} [location] - the location, per the source's `character.update(time, this)`
   *   (GameLocation.cs L4335): {@link GameLocation#updateCharacters} passes it for monsters via
   *   the nominal `isMonster` tag. The demo's seam keeps `currentLocation` current as well
   *   (GameLocation.js L1457-1463).
   */
  update(deltaTime, location = null) {
    const dt = Number.isFinite(deltaTime) ? Math.max(0, deltaTime) : 0;
    const deltaMs = dt * 1000;
    const loc = location ?? this.currentLocation;

    if (!this.initializedForLocation && loc != null) {
      // L679-683: `InitializeForLocation(location)` — unported; the flag still flips.
      this.initializedForLocation = true;
    }

    if (this.archetype) {
      // Q-153: `tickMonsters` is the sole driver for archetype monsters — no second timer
      // decay, no second movement path. Only the bounds removal and the cache refresh remain.
      if (loc && !this.isGlider) {
        if (
          this.position.x < 0 ||
          this.position.x > loc.displayWidth ||
          this.position.y < 0 ||
          this.position.y > loc.displayHeight
        ) {
          loc.removeCharacter(this); // L733-736
        }
      }
      this._refreshCache();
      return;
    }

    if (this.invincibleCountdown > 0) {
      this.invincibleCountdown -= deltaMs; // L688-690
      if (this.invincibleCountdown <= 0) {
        // L691-694: `stopGlowing()` — unported (deviation 6).
        this.invincibleCountdown = 0; // the source lets it go negative; the clamp keeps `isInvincible` honest
      }
    }
    const farmers = loc?.farmers ?? [];
    if (!farmers.some(isFarmerCharacter)) {
      return; // L696-699: `!location.farmers.Any()` — filtered per the header's alias note
    }

    if (this.stunTime <= 0) {
      this.behaviorAtGameTick(deltaMs); // L706-709
    } else {
      this.stunTime -= Math.trunc(deltaMs); // L712: `(int)time.ElapsedGameTime.TotalMilliseconds`
      if (this.stunTime < 0) this.stunTime = 0; // L713-716
    }

    if (loc && !this.isGlider) {
      // L733-736: out-of-bounds removal — the glider arm (L737-740) is unported.
      if (
        this.position.x < 0 ||
        this.position.x > loc.displayWidth ||
        this.position.y < 0 ||
        this.position.y > loc.displayHeight
      ) {
        loc.removeCharacter(this);
      }
    }
    this._refreshCache(); // the source recomputes `StandingPixel`/`Tile` on read; the port caches (Character.js L900-916)
  }

  // ------------------------------------------------------------------- movement

  /**
   * `MovePosition(GameTime time, Rectangle viewport, GameLocation currentLocation)`
   * (Monster.cs L1011-1367), reduced per the header:
   *
   *  - the stun gate (L1013-1016) and the NaN guard (L1020-1024) are verbatim;
   *  - the swept-box probe (L1025-1054): `end_y = Y - (int)yVelocity` (L1029, the subtract
   *    convention), the step ceiling (L1035-1042), and the lerp walk testing
   *    `isCollidingPosition` at each sample (L1046-1049). The `SquidKid` grounded-glider
   *    special case (L1032-1033) is unported with the gliders;
   *  - the no-collision arm (L1055-1071): move by the raw velocities, then damp by
   *    `slipperiness` with the 0.05 cutoffs. The slide sprite (L1072-1083) is unported;
   *  - the collision arms (L1085-1129): the glider reflect (L1087-1101) is unported; the
   *    `Slipperiness >= 8` decay divides by four (L1103-1115, note the 0.051 y cutoff), the
   *    plain decay (L1117-1129) does not;
   *  - the four direction arms (L1135-1318): the `(!Game1.eventUp || Game1.IsMultiplayer)`
   *    gate reduces to the collision test alone (no events in the demo), `isCharging` still
   *    forces the step, the corner-slide probes shrink the box by a quarter
   *    (`tmp.Width /= 4` / `tmp.Height /= 4`), and the `isTilePassable`/`Halt` arm adapts the
   *    box probe to the tile-only question — `GameLocation.isTilePassable(tx, ty)`
   *    (GameLocation.js L448-458) takes tile coordinates, so the box's centre tile is what
   *    gets tested (the source's L2899-2912 overload also reduces a box to one tile via
   *    `(int)tileLocation.X/Y`). The `characterDestroyObjectWithinRectangle` arms (L1166-1177
   *    and friends) are unreachable — `willDestroyObjectsUnderfoot` is false for every demo
   *    monster (L442) — and are documented at each site instead of ported;
   *  - the blocked-interval charge (L1338-1343): five seconds of blocking resets speed to 4
   *    and charges through walls;
   *  - the trailing idle-sound arm (L1344-1366) is unported (sound, deviation 6).
   *
   * @param {number} deltaMs - elapsed milliseconds for this tick.
   */
  movePosition(deltaMs) {
    if (this.stunTime > 0) return; // L1013-1016
    this.lastPosition = { x: this.position.x, y: this.position.y }; // L1017: `lastPosition = Position`
    const location = this.currentLocation;

    if (this.xVelocity !== 0 || this.yVelocity !== 0) {
      if (Number.isNaN(this.xVelocity) || Number.isNaN(this.yVelocity)) {
        this.xVelocity = 0; // L1020-1024
        this.yVelocity = 0;
      }
      const start = this.getBoundingBox(); // L1025: `GetBoundingBox()`
      const startX = start.x; // L1026
      const startY = start.y; // L1027
      const endX = start.x + Math.trunc(this.xVelocity); // L1028: `(int)xVelocity`
      const endY = start.y - Math.trunc(this.yVelocity); // L1029: `Y - (int)yVelocity` — the subtract convention
      let steps = 1; // L1030
      // L1035-1042: the step ceiling — the glider gate (L1033) is always open here (no gliders).
      if (start.width > 0 && Math.abs(Math.trunc(this.xVelocity)) > start.width) {
        steps = Math.max(steps, Math.ceil(Math.abs(Math.trunc(this.xVelocity)) / start.width)); // L1037
      }
      if (start.height > 0 && Math.abs(Math.trunc(this.yVelocity)) > start.height) {
        steps = Math.max(steps, Math.ceil(Math.abs(Math.trunc(this.yVelocity)) / start.height)); // L1041
      }
      let foundCollision = false; // L1031
      for (let i = 1; i <= steps; i++) {
        const t = i / steps; // L1046-1047: `(float)i / (float)steps`
        const sample = {
          x: Math.trunc(lerp(startX, endX, t)), // L1046: `(int)Utility.Lerp(start_x, end_x, t)`
          y: Math.trunc(lerp(startY, endY, t)), // L1047
          width: start.width,
          height: start.height,
        };
        if (
          location != null &&
          location.isCollidingPosition(sample, this, {
            isFarmer: false, // L1049
            damagesFarmer: this.damageToFarmer,
            glider: this.isGlider,
          })
        ) {
          foundCollision = true; // L1051
          break; // L1052
        }
      }
      if (!foundCollision) {
        this.position.x += this.xVelocity; // L1057
        this.position.y -= this.yVelocity; // L1058 — the subtract convention
        if (this.slipperiness < 1000) {
          // L1059-1071: the free-slide damping
          this.xVelocity -= this.xVelocity / this.slipperiness; // L1061
          this.yVelocity -= this.yVelocity / this.slipperiness; // L1062
          if (Math.abs(this.xVelocity) <= 0.05) this.xVelocity = 0; // L1063-1066
          if (Math.abs(this.yVelocity) <= 0.05) this.yVelocity = 0; // L1067-1070
        }
        // L1072-1083: the slide sprite while invincible — unported (deviation 6).
      } else if (this.isGlider || this.slipperiness >= 8) {
        // L1085: the glider arm (L1087-1101) is unported; only the slipperiness decay runs.
        if (this.slipperiness < 1000) {
          this.xVelocity -= this.xVelocity / this.slipperiness / 4; // L1105
          this.yVelocity -= this.yVelocity / this.slipperiness / 4; // L1106
          if (Math.abs(this.xVelocity) <= 0.05) this.xVelocity = 0; // L1107-1110
          if (Math.abs(this.yVelocity) <= 0.051) this.yVelocity = 0; // L1111-1114 — the y cutoff is 0.051 here
        }
      } else {
        // L1117-1129: the plain collision damping — no quarter divisor.
        this.xVelocity -= this.xVelocity / this.slipperiness; // L1119
        this.yVelocity -= this.yVelocity / this.slipperiness; // L1120
        if (Math.abs(this.xVelocity) <= 0.05) this.xVelocity = 0; // L1121-1124
        if (Math.abs(this.yVelocity) <= 0.05) this.yVelocity = 0; // L1125-1128
      }
      if (this.isGlider) return; // L1130-1133 — unreachable without gliders, kept for shape
    }

    if (this.moveUp) {
      this._directionArm(deltaMs, FACING.UP);
    } else if (this.moveRight) {
      this._directionArm(deltaMs, FACING.RIGHT);
    } else if (this.moveDown) {
      this._directionArm(deltaMs, FACING.DOWN);
    } else if (this.moveLeft) {
      this._directionArm(deltaMs, FACING.LEFT);
    }

    if (this.blockedInterval >= 5000) {
      // L1338-1343: five seconds of blocking resets the stat and charges through walls.
      this.speed = 4; // L1340
      this.isCharging = true; // L1341
      this.blockedInterval = 0; // L1342
    }
    // L1344-1366: the idle-sound arm — sound unported (deviation 6).
  }

  /**
   * One of the four direction arms (Monster.cs L1135-1318), which differ only in the direction
   * constant, the step sign and the corner-slide axes; the port keeps one method parameterized
   * by direction. The `(!Game1.eventUp || Game1.IsMultiplayer)` gate (L1137 et al.) reduces to
   * the collision test — the demo has no events (deviation 3) — and `isCharging` (L1137's
   * right-hand arm) still forces the step through anything.
   *
   * The blocked arm's `isTilePassable` test adapts the box probe to the tile-only question:
   * the source's `isTilePassable(Vector2)` overload (GameLocation.cs L2899-2912) truncates
   * whatever it is handed to tile coordinates, and the ported
   * {@link GameLocation#isTilePassable} (GameLocation.js L448-458) takes `(tx, ty)` directly —
   * so the box's centre tile is what gets tested. The `characterDestroyObjectWithinRectangle`
   * branch (L1166-1177 and the three sibling arms) is unreachable — `willDestroyObjectsUnderfoot`
   * is false for every demo monster (L442) — so only the `blockedInterval` accumulation of its
   * else arm (L1175) is kept, and the destroy path is documented as unported at each site.
   *
   * @param {number} deltaMs - elapsed milliseconds for this tick.
   * @param {number} direction - {@link FACING} constant.
   */
  _directionArm(deltaMs, direction) {
    const location = this.currentLocation;
    const probe = this.nextPosition(direction); // L1137: `this.nextPosition(0)` etc.
    const collides =
      location != null &&
      location.isCollidingPosition(probe, this, {
        isFarmer: false, // L1137
        damagesFarmer: this.damageToFarmer,
        glider: this.isGlider,
      });
    if ((!collides || this.isCharging) && direction !== undefined) {
      // L1137: `((!eventUp || IsMultiplayer) && !isColliding) || isCharging`
      const step = this.speed + this.addedSpeed; // L1139: `(float)speed + addedSpeed` — the source's step is a raw float add, no cast (contrast `nextPosition`'s `(int)addedSpeed`, Character.cs L987)
      switch (direction) {
        case FACING.UP:
          this.position.y -= step; // L1139: `position.Y -= …`
          break;
        case FACING.RIGHT:
          this.position.x += step; // L1185
          break;
        case FACING.DOWN:
          this.position.y += step; // L1231: the down arm adds — the sign flip is the source's own
          break;
        case FACING.LEFT:
          this.position.x -= step; // L1277
          break;
      }
      this.facingDirection = direction; // L1144/L1190/L1236/L1278: `FacingDirection = …`
      this.faceDirection(direction); // L1145/L1191/L1237/L1283
      // L1140-1143 et al.: `Sprite.Animate*` — unported (deviation 6).
      return;
    }

    // ---- the blocked arm (L1147-1179 and siblings): corner slide, then the passability halt ----
    const horizontal = direction === FACING.LEFT || direction === FACING.RIGHT;
    const tmp = { ...probe };
    if (horizontal) {
      tmp.height = Math.trunc(tmp.height / 4); // L1196/L1288: `tmp2.Height /= 4` (C# integer division)
      const topCorner = this._probeCollides(tmp); // L1197
      tmp.y += tmp.height * 3; // L1198: `tmp2.Y += tmp2.Height * 3`
      const bottomCorner = this._probeCollides(tmp); // L1199
      // C# moveRight (L1200/L1204) ≡ moveLeft (L1292/L1296): both horizontal arms slide the
      // same way — the topCorner slide probes `nextPosition(2)` (DOWN) ahead of `position.Y +=`,
      // and the bottomCorner slide probes `nextPosition(0)` (UP) ahead of `position.Y -=`.
      const topSlideProbe = FACING.DOWN; // L1200/L1292: `this.nextPosition(2)`
      const bottomSlideProbe = FACING.UP; // L1204/L1296: `this.nextPosition(0)`
      if (topCorner && !bottomCorner && !this._probeCollides(this.nextPosition(topSlideProbe))) {
        this.position.y += (this.speed * deltaMs) / 64; // L1202/L1294: `speed * (ms / 64f)`
      } else if (bottomCorner && !topCorner && !this._probeCollides(this.nextPosition(bottomSlideProbe))) {
        this.position.y -= (this.speed * deltaMs) / 64; // L1206/L1298
      }
    } else {
      tmp.width = Math.trunc(tmp.width / 4); // L1150/L1242: `tmp.Width /= 4`
      const leftCorner = this._probeCollides(tmp); // L1151/L1243
      tmp.x += tmp.width * 3; // L1152/L1244
      const rightCorner = this._probeCollides(tmp); // L1153/L1245
      if (leftCorner && !rightCorner && !this._probeCollides(this.nextPosition(FACING.RIGHT))) {
        this.position.x += (this.speed * deltaMs) / 64; // L1156/L1248
      } else if (rightCorner && !leftCorner && !this._probeCollides(this.nextPosition(FACING.LEFT))) {
        this.position.x -= (this.speed * deltaMs) / 64; // L1160/L1252
      }
    }
    if (location != null) {
      // L1162/L1208/L1254/L1300: `!isTilePassable(nextPosition(d)) || !willDestroyObjectsUnderfoot` → halt.
      // The box probe reduces to its centre tile (see the method doc).
      const centerX = Math.trunc((probe.x + probe.width / 2) / this.tileSize);
      const centerY = Math.trunc((probe.y + probe.height / 2) / this.tileSize);
      if (!location.isTilePassable(centerX, centerY) || !this.willDestroyObjectsUnderfoot) {
        this.halt(); // L1164/L1210/L1256/L1302
      } else if (this.willDestroyObjectsUnderfoot) {
        // L1166-1177 and siblings: `characterDestroyObjectWithinRectangle` — unported (the arm
        // is unreachable: `willDestroyObjectsUnderfoot` is false for every demo monster, L442).
        // The reachable else accumulates the blocked interval (L1175/L1221/L1267/L1313).
        this.blockedInterval += deltaMs; // L1175
      }
    }
    this.onCollision?.(location); // L1178/L1224/L1270/L1316: `onCollision?.Invoke(currentLocation)`
  }

  /**
   * The corner-slide collision probe: the same `isCollidingPosition` call the source makes at
   * L1151/L1153/L1197/L1199, factored out because all four arms spell it identically.
   * @param {{ x: number, y: number, width: number, height: number }} box
   * @returns {boolean}
   */
  _probeCollides(box) {
    const location = this.currentLocation;
    if (location == null) return false;
    return location.isCollidingPosition(box, this, {
      isFarmer: false, // L1151 et al.
      damagesFarmer: this.damageToFarmer,
      glider: this.isGlider,
    });
  }
}

export default Monster;