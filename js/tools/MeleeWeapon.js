/**
 * MeleeWeapon.js — the port of `Source Code/StardewValley.Tools/MeleeWeapon.cs` (1,935 lines), the
 * headless combat half of the weapon: the swing geometry ({@link MeleeWeapon#getAreaOfEffect}), the
 * press-time damage dispatch (`setFarmerAnimating` → `doSwipe` → `doDamage`), and the release
 * recovery the source runs off the sprite's last frame.
 *
 * ## What the demo sword actually does (the settled lifecycle)
 * The source lets a held sword keep swinging while the button is down: `tickUpdate` re-fires
 * `leftClick` every frame the swing animation is mid-way through (L437-440), and the swipe
 * re-damages per animation frame (`showSwordSwipe`). **That is not ported.** The demo sword is
 * one swing per press:
 *
 *   1. press → `Farmer.beginUsingTool` → `Tool.beginUsing` → the melee arm (Tool.cs L720-723) →
 *      {@link MeleeWeapon#setFarmerAnimating} → `doSwipe` + `doDamage` — damage lands **on the
 *      press**, exactly as the source's `beginUsing` does.
 *   2. release → `Farmer.endUsingTool` → {@link MeleeWeapon#endUsing}, which mirrors
 *      `actionWhenStopBeingHeld` (L1307-1312: `UsingTool = false`, `anotherClick = false`) plus the
 *      explicit `canMove` restore the sprite's last frame would have made (`canMoveNow`,
 *      FarmerSprite.cs L1273). No mid-swing re-press (Game1.cs L12981-12985) and no per-frame
 *      re-damage; `currentAnimationIndex` stays `-1`, so `getAreaOfEffect`'s animation-index
 *      switches take only their base (no-offset) path. Pinned as Q-132 in `references/quirks.md`.
 *
 * ## What is deliberately NOT ported
 * `WeaponData` / `Game1.weaponData` (the item-registry stat tables — the stats here are the task's
 * documented defaults, not source data), enchantments and forges (L214-227, L1314-1353),
 * projectiles (`FireProjectile` L1199-1244, called at L1262), buffs (`who.buffs.*` multipliers at
 * L1252, L1377), the `NetEvent0`/`NetEvent1Field` special-move polling (L429-431, L1050-1124),
 * `quickStab`/`triggerClubFunction`/`triggerDaggerFunction` (the held-button special moves),
 * every `SpriteBatch`/`animateOnce`/`Update` animation line, `playSound`/`playNearbySoundLocal`,
 * `Rumble`, the terrain/object sweeps inside `DoDamage` (L1390-1404 — those are the hoe's job),
 * the projectile sweep (L1382-1389), the horse arm (L1410-1413), and the scythe/galaxy-sword
 * special cases beyond the id table itself. Each sits commented at the line it would have been.
 *
 * ## RNG
 * `Game1.random` is injected as the `game1Random` option with a seeded default
 * (`createRandomFromSeeds(0)`, the MineShaft.js L347 precedent). `Game1.random.Choose(a, b)` is a
 * 50/50 coin toss (`RandomExtensions.Choose(int, int)`, RandomExtensions.cs L14-21), which the
 * shared `Choose(...options)` answers identically — `rand.Choose(a, b)` ports as-is.
 *
 * @module MeleeWeapon
 */

import { Tool } from './Tool.js';
import { createRandomFromSeeds } from '../random.js';
import { SOURCE_TILE_SIZE } from '../constants.js';

/**
 * The four swing types, `MeleeWeapon.stabbingSword`/`dagger`/`club`/`defenseSword`
 * (L31-37). `type` 0 is legacy: `ReloadData` renames it to 3 (L159-162), which the constructor
 * below reproduces.
 */
export const WEAPON_TYPE = Object.freeze({
  stabbingSword: 0, // L31
  dagger: 1, // L33
  club: 2, // L35
  defenseSword: 3, // L37
});

/**
 * A minimal `Microsoft.Xna.Framework.Rectangle` stand-in: the source's area maths
 * (`getAreaOfEffect`, L694-867) is written entirely in `Offset`/`Inflate`/edge reads, so the port
 * keeps those shapes instead of flattening them into arithmetic. `Center` is the XNA property —
 * integer division of the edge — and `Inflate(hw, vh)` grows both axes by twice the given amount
 * (the XNA semantics `areaOfEffect.Inflate(addedAreaOfEffect.Value, addedAreaOfEffect.Value)`
 * at L865 relies on).
 * @param {number} x @param {number} y @param {number} width @param {number} height
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function makeRect(x, y, width, height) {
  return { x: x | 0, y: y | 0, width: width | 0, height: height | 0 };
}

/** `Rectangle.Offset(int, int)` (L723, L731, L738, L745, L761-860). */
function rectOffset(rect, dx, dy) {
  rect.x += dx; // L723's `Offset(20, -16)`
  rect.y += dy;
}

/** `Rectangle.Inflate(int horizontalAmount, int verticalAmount)` (L865). */
function rectInflate(rect, hw, vh) {
  rect.x -= hw;
  rect.y -= vh;
  rect.width += hw * 2;
  rect.height += vh * 2;
}

/** `Rectangle.Left` / `Rectangle.Right` / `Rectangle.Top` / `Rectangle.Bottom` / `Rectangle.Center`. */
const rectLeft = (rect) => rect.x;
const rectRight = (rect) => rect.x + rect.width;
const rectTop = (rect) => rect.y;
const rectBottom = (rect) => rect.y + rect.height;
const rectCenterX = (rect) => rect.x + ((rect.width / 2) | 0); // XNA `Center`: integer division
const rectCenterY = (rect) => rect.y + ((rect.height / 2) | 0);

/**
 * `StardewValley.Tools.MeleeWeapon` (L19). The stats the demo sword carries are the task's
 * documented defaults — the source reads them from `Game1.weaponData` (an unported item
 * registry, `ReloadData` L142-172), and the Rusty Sword's real values are not verifiable from
 * `Source Code/`. Pinned as Q-134 in `references/quirks.md` (a data deviation).
 */
export class MeleeWeapon extends Tool {
  // ---- constants (L21-49) --------------------------------------------------------------------
  static defenseCooldownTime = 1500; // L21
  static daggerCooldownTime = 3000; // L23
  static clubCooldownTime = 6000; // L25
  static millisecondsPerSpeedPoint = 40; // L27
  static defaultSpeed = 400; // L29
  static baseClubSpeed = -8; // L39
  static scytheId = '47'; // L41
  static goldenScytheId = '53'; // L43
  static iridiumScytheID = '66'; // L45
  static galaxySwordId = '4'; // L47
  static maxForges = 3; // L49 — forges are unported; the constant is kept so the range is complete

  /**
   * Mirrors `MeleeWeapon()` / `MeleeWeapon(string itemId)` (L128-140) plus the stat load
   * `ReloadData` would have done from `WeaponData` (L142-172) — with the task's defaults standing
   * in for the registry, and the `type == 0 → 3` rename kept (L159-162).
   *
   * @param {{ name?: string, itemId?: string, type?: number, minDamage?: number, maxDamage?: number,
   *   speed?: number, addedPrecision?: number, addedDefense?: number, addedAreaOfEffect?: number,
   *   knockback?: number, critChance?: number, critMultiplier?: number, isWarded?: boolean,
   *   tierId?: string | null,
   *   game1Random?: { Choose: Function, NextDouble: Function, Next: Function, NextMin: Function, NextBool: Function } | null }} [options]
   */
  constructor(options = {}) {
    const {
      name = 'MeleeWeapon',
      itemId = null,
      type = WEAPON_TYPE.defenseSword,
      minDamage = 2,
      maxDamage = 5,
      speed = 0,
      addedPrecision = 0,
      addedDefense = 0,
      addedAreaOfEffect = 0,
      knockback = 1,
      critChance = 0.02,
      critMultiplier = 3,
      isWarded = false,
      tierId = null,
      game1Random = null,
    } = options;

    super(name, 0, 0, 0, { stackable: false }); // L128-131: `Category = -98` is item-registry data, unported

    /** `MeleeWeapon.itemId` (L137), the unqualified id `IsScythe` reads. */
    this.itemId = itemId;

    // ---- data fields (L51-79), plain numbers in place of the `NetInt`/`NetFloat` wrappers ----
    /** `MeleeWeapon.type` (L51-52). */
    this.type = type | 0;
    /** `MeleeWeapon.minDamage` (L54-55). */
    this.minDamage = minDamage | 0;
    /** `MeleeWeapon.maxDamage` (L57-58). */
    this.maxDamage = maxDamage | 0;
    /** `MeleeWeapon.speed` (L60-61). */
    this.speed = speed | 0;
    /** `MeleeWeapon.addedPrecision` (L63-64). */
    this.addedPrecision = addedPrecision | 0;
    /** `MeleeWeapon.addedDefense` (L66-67). */
    this.addedDefense = addedDefense | 0;
    /** `MeleeWeapon.addedAreaOfEffect` (L69-70). */
    this.addedAreaOfEffect = addedAreaOfEffect | 0;
    /** `MeleeWeapon.knockback` (L72-73). */
    this.knockback = knockback;
    /** `MeleeWeapon.critChance` (L75-76). */
    this.critChance = critChance;
    /** `MeleeWeapon.critMultiplier` (L78-79). */
    this.critMultiplier = critMultiplier;

    /**
     * M4 demo extension (Q-147, no source counterpart): the warded-weapon flag. Only the Warded
     * Sword tier carries it (js/tools/swordTiers.js); {@link ../characters/Hollowed.js}'s
     * `takeDamage` gate reads it through the hit context the combat resolver builds, and no
     * `MeleeWeapon.doDamage` branch keys off it — the immunity lives on the monster, per the
     * Milestone-4 architecture consult.
     * @type {boolean}
     */
    this.isWarded = isWarded;

    /**
     * M4 demo extension (Q-147, no source counterpart): the forging-ladder tier this weapon is.
     * Only the three {@link ../tools/swordTiers.js} sword tiers carry it (`rusty` / `steel` /
     * `warded`); the forge table (`js/tools/swordForge.js`) reads it to answer "what is the next
     * rung", and the serializer persists it so a saved sword reloads as its own tier. Pre-M4 rigs
     * that build a bare `MeleeWeapon` leave it `null` — they are not forge targets.
     * @type {string|null}
     */
    this.tierId = tierId;

    // L159-162: `if (type.Value == 0) type.Value = 3;` — the legacy rename, kept.
    if (this.type === WEAPON_TYPE.stabbingSword) {
      this.type = WEAPON_TYPE.defenseSword;
    }

    /** `MeleeWeapon.isOnSpecial` (L85): the held-button special-move latch. The demo sword never
     * sets it (the special moves are unported), but `doDamage` clears it (L1361) and the
     * defense-sword parry reads it, so the field is honest. */
    this.isOnSpecial = false;

    /**
     * The four cooldowns and the dagger's hit budget, `MeleeWeapon.defenseCooldown` …
     * `timedHitTimer` (L87-97). The source declares them `static` — one shared timer per weapon
     * *class*, which only works because there is one of each weapon in the game; the port makes
     * them instance state so two swords cannot share a cooldown. The decrements live in the
     * (unported) sprite `Update` (L390-422), so nothing counts them down here yet.
     */
    this.defenseCooldown = 0; // L87
    this.attackSwordCooldown = 0; // L89
    this.daggerCooldown = 0; // L91
    this.clubCooldown = 0; // L93
    this.daggerHitsLeft = 0; // L95
    this.timedHitTimer = 0; // L97

    /** `MeleeWeapon.swipeSpeed` (L105): written by `setFarmerAnimating` (L1251), read by the
     * (unported) swipe animations. Kept so the formula's output has somewhere to live. */
    this.swipeSpeed = 0;

    /**
     * `MeleeWeapon.mostRecentArea` (L107-108): the last `getAreaOfEffect` rectangle, written at
     * L1370. `null` stands in for `Rectangle.Empty`'s "no swing yet".
     * @type {{ x: number, y: number, width: number, height: number }|null}
     */
    this.mostRecentArea = null;

    /** `MeleeWeapon.anotherClick` (L121): the mid-swing re-press latch. The demo sword drops the
     * re-press (Q-132), so this stays false; `leftClick`'s second arm and `tickUpdate`'s poll
     * that fed it are the unported halves. */
    this.anotherClick = false;

    /**
     * `Game1.random` (the global the area maths tosses with, L721, L729, L736, L743, L756, L766,
     * L786, L813, L839): injected with a seeded default, the MineShaft.js L347 precedent.
     */
    this.game1Random = game1Random ?? createRandomFromSeeds(0);
  }

  // ---- identity ------------------------------------------------------------------------------

  /**
   * `MeleeWeapon.IsScythe(string id)` (L511-525): the six scythe ids, qualified and bare. The
   * demo's sword is none of them, so this answers false — but the table is the source's.
   * @param {string} id
   * @returns {boolean}
   */
  static IsScythe(id) {
    switch (id) {
      case '(W)47': // L515
      case '(W)53': // L516
      case '(W)66': // L517
      case '47': // L518
      case '53': // L519
      case '66': // L520
        return true;
      default:
        return false; // L523
    }
  }

  /**
   * `MeleeWeapon.isScythe()` (L504-507): `IsScythe(QualifiedItemId)`. The demo sword carries no item
   * id, so the qualified and bare forms agree — both answer false against the table.
   * @returns {boolean}
   */
  isScythe() {
    return MeleeWeapon.IsScythe(this.itemId); // L506
  }

  /**
   * `MeleeWeapon.doesShowTileLocationMarker()` (L443-446): a sword never shows the hover square —
   * its area is the facing geometry, not the aimed tile.
   * @returns {boolean}
   */
  doesShowTileLocationMarker() {
    return false; // L445
  }

  /**
   * Port-side gate, **no C# counterpart**: the source has no `runsSwingAnimation` — a sword's
   * release animation is the `animateOnce(248|240|232|256, …)` inside `doSwipe` (L1146-1188), and
   * `Tool.endUsing`'s type list (Tool.cs L605) simply never reaches a weapon. This override is
   * the port's way of saying the same thing: releasing the sword must not start a
   * {@link Farmer}'s generic tool swing, because the sword's own recovery runs in
   * {@link MeleeWeapon#endUsing}. Pinned with the sword lifecycle as Q-132 in `references/quirks.md`.
   * @returns {boolean}
   */
  runsSwingAnimation() {
    return false; // port-side; see the note above — no source citation exists
  }

  // ---- stats ---------------------------------------------------------------------------------

  /**
   * `MeleeWeapon.defaultKnockBackForThisType(int type)` (L678-692): the per-type knockback the
   * item tooltip compares against. Virtual in the source; kept an instance method.
   * @param {number} type
   * @returns {number}
   */
  defaultKnockBackForThisType(type) {
    switch (type) {
      case WEAPON_TYPE.dagger:
        return 0.5; // L683
      case WEAPON_TYPE.stabbingSword:
      case WEAPON_TYPE.defenseSword:
        return 1; // L686
      case WEAPON_TYPE.club:
        return 1.5; // L688
      default:
        return -1; // L690
    }
  }

  // ---- the swing geometry (L694-867) ----------------------------------------------------------

  /**
   * `MeleeWeapon.getAreaOfEffect(int x, int y, int facingDirection, ref Vector2 tileLocation1,
   * ref Vector2 tileLocation2, Rectangle wielderBoundingBox, int indexInCurrentAnimation)`
   * (L694-867): the pixel rectangle a swing damages inside, plus the two tile positions the
   * damage-number debris is spawned from.
   *
   * The source's two `ref` outputs become one return object — `{ area, tileLocation1,
   * tileLocation2 }` — because JS has no by-reference scalars and the three values are only ever
   * read together. The `/ 64` tile divisions become `tileDiv(...)` — C# int/int
    * truncation kept (default
   * {@link SOURCE_TILE_SIZE}), the one scale constant the whole file shares.
   *
   * `indexInCurrentAnimation` stays `-1` in this port (the sword's animation index is unported),
   * so every per-index `switch` below takes its no-case base path — the offsets are kept because
   * they are the source's geometry, and a future sprite port would light them up.
   *
   * @param {number} x pixel X of the swing target
   * @param {number} y pixel Y of the swing target
   * @param {number} facingDirection 0 up · 1 right · 2 down · 3 left
   * @param {{ x: number, y: number, width: number, height: number }} wielderBoundingBox the farmer's box
   * @param {number} indexInCurrentAnimation the sprite's frame index; `-1` here
   * @param {number} [tileSize=64] the pixel edge the `/ 64` divisions use
   * @returns {{ area: { x: number, y: number, width: number, height: number },
   *   tileLocation1: { x: number, y: number }, tileLocation2: { x: number, y: number } }}
   */
  getAreaOfEffect(x, y, facingDirection, wielderBoundingBox, indexInCurrentAnimation, tileSize = SOURCE_TILE_SIZE) {
    let areaOfEffect = makeRect(0, 0, 0, 0); // L696: `Rectangle.Empty`
    let width;
    let height;
    let upHeightOffset;
    let horizontalYOffset;
    if (this.type === WEAPON_TYPE.dagger) {
      width = 74; // L703
      height = 48; // L704
      upHeightOffset = 42; // L705
      horizontalYOffset = -32; // L706
    } else {
      width = 64; // L710
      height = 64; // L711
      horizontalYOffset = -32; // L712
      upHeightOffset = 0; // L713
    }

    /** @type {{ x: number, y: number }} */
    let tileLocation1 = { x: 0, y: 0 }; // L1367's `Vector2.Zero` seed
    /** @type {{ x: number, y: number }} */
    let tileLocation2 = { x: 0, y: 0 }; // L1368

    // C#'s `/ 64` is int/int — the Rectangle edges are ints — so every division truncates
    // toward zero before widening to Vector2's float (MeleeWeapon.cs L721-840, eight pairs).
    const tileDiv = (px) => Math.trunc(px / tileSize);

    if (this.type === WEAPON_TYPE.dagger) {
      switch (facingDirection) {
        case 0: // L719-726: up
          areaOfEffect = makeRect(x - (width / 2), wielderBoundingBox.y - height - upHeightOffset, width / 2, height + upHeightOffset);
          tileLocation1 = { x: tileDiv(this.game1Random.Choose(rectLeft(areaOfEffect), rectRight(areaOfEffect))), y: tileDiv(rectTop(areaOfEffect)) }; // L721
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectTop(areaOfEffect)) }; // L722
          rectOffset(areaOfEffect, 20, -16); // L723
          areaOfEffect.height += 16; // L724
          areaOfEffect.width += 20; // L725
          break;
        case 1: // L727-733: right
          areaOfEffect = makeRect(wielderBoundingBox.x + wielderBoundingBox.width, y - (height / 2) + horizontalYOffset, Math.trunc(height * 1.15), width); // L728
          tileLocation1 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(this.game1Random.Choose(rectTop(areaOfEffect), rectBottom(areaOfEffect))) }; // L729
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L730
          rectOffset(areaOfEffect, -4, 0); // L731
          areaOfEffect.width += 16; // L732
          break;
        case 2: // L734-740: down
          areaOfEffect = makeRect(x - (width / 2), wielderBoundingBox.y + wielderBoundingBox.height, width, Math.trunc(height * 1.75)); // L735
          tileLocation1 = { x: tileDiv(this.game1Random.Choose(rectLeft(areaOfEffect), rectRight(areaOfEffect))), y: tileDiv(rectCenterY(areaOfEffect)) }; // L736
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L737
          rectOffset(areaOfEffect, 12, -8); // L738
          areaOfEffect.width -= 21; // L739
          break;
        case 3: // L741-747: left
          areaOfEffect = makeRect(wielderBoundingBox.x - Math.trunc(height * 1.15), y - (height / 2) + horizontalYOffset, Math.trunc(height * 1.15), width); // L742
          tileLocation1 = { x: tileDiv(rectLeft(areaOfEffect)), y: tileDiv(this.game1Random.Choose(rectTop(areaOfEffect), rectBottom(areaOfEffect))) }; // L743
          tileLocation2 = { x: tileDiv(rectLeft(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L744
          rectOffset(areaOfEffect, -12, 0); // L745
          areaOfEffect.width += 16; // L746
          break;
      }
    } else {
      switch (facingDirection) {
        case 0: // L754-783: up
          areaOfEffect = makeRect(x - (width / 2), wielderBoundingBox.y - height - upHeightOffset, width, height + upHeightOffset); // L755
          tileLocation1 = { x: tileDiv(this.game1Random.Choose(rectLeft(areaOfEffect), rectRight(areaOfEffect))), y: tileDiv(rectTop(areaOfEffect)) }; // L756
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectTop(areaOfEffect)) }; // L757
          switch (indexInCurrentAnimation) {
            case 5:
              rectOffset(areaOfEffect, 76, -32); // L761
              break;
            case 4:
              rectOffset(areaOfEffect, 56, -32); // L764
              areaOfEffect.height += 32; // L765
              break;
            case 3:
              rectOffset(areaOfEffect, 40, -60); // L768
              areaOfEffect.height += 48; // L769
              break;
            case 2:
              rectOffset(areaOfEffect, -12, -68); // L772
              areaOfEffect.height += 48; // L773
              break;
            case 1:
              rectOffset(areaOfEffect, -48, -56); // L776
              areaOfEffect.height += 32; // L777
              break;
            case 0:
              rectOffset(areaOfEffect, -60, -12); // L780
              break;
          }
          break;
        case 2: // L784-810: down
          areaOfEffect = makeRect(x - (width / 2), wielderBoundingBox.y + wielderBoundingBox.height, width, Math.trunc(height * 1.5)); // L785
          tileLocation1 = { x: tileDiv(this.game1Random.Choose(rectLeft(areaOfEffect), rectRight(areaOfEffect))), y: tileDiv(rectCenterY(areaOfEffect)) }; // L786
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L787
          switch (indexInCurrentAnimation) {
            case 0:
              rectOffset(areaOfEffect, 72, -92); // L791
              break;
            case 1:
              rectOffset(areaOfEffect, 56, -32); // L794
              break;
            case 2:
              rectOffset(areaOfEffect, 40, -28); // L797
              break;
            case 3:
              rectOffset(areaOfEffect, -12, -8); // L800
              break;
            case 4:
              rectOffset(areaOfEffect, -80, -24); // L803
              areaOfEffect.width += 32; // L804
              break;
            case 5:
              rectOffset(areaOfEffect, -68, -44); // L807
              break;
          }
          break;
        case 1: // L811-836: right
          areaOfEffect = makeRect(wielderBoundingBox.x + wielderBoundingBox.width, y - (height / 2) + horizontalYOffset, height, width); // L812
          tileLocation1 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(this.game1Random.Choose(rectTop(areaOfEffect), rectBottom(areaOfEffect))) }; // L813
          tileLocation2 = { x: tileDiv(rectCenterX(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L814
          switch (indexInCurrentAnimation) {
            case 0:
              rectOffset(areaOfEffect, -44, -84); // L818
              break;
            case 1:
              rectOffset(areaOfEffect, 4, -44); // L821
              break;
            case 2:
              rectOffset(areaOfEffect, 12, -4); // L824
              break;
            case 3:
              rectOffset(areaOfEffect, 12, 37); // L827
              break;
            case 4:
              rectOffset(areaOfEffect, -28, 60); // L830
              break;
            case 5:
              rectOffset(areaOfEffect, -60, 72); // L833
              break;
          }
          break;
        case 3: // L837-862: left
          areaOfEffect = makeRect(wielderBoundingBox.x - height, y - (height / 2) + horizontalYOffset, height, width); // L838
          tileLocation1 = { x: tileDiv(rectLeft(areaOfEffect)), y: tileDiv(this.game1Random.Choose(rectTop(areaOfEffect), rectBottom(areaOfEffect))) }; // L839
          tileLocation2 = { x: tileDiv(rectLeft(areaOfEffect)), y: tileDiv(rectCenterY(areaOfEffect)) }; // L840
          switch (indexInCurrentAnimation) {
            case 0:
              rectOffset(areaOfEffect, 56, -76); // L844
              break;
            case 1:
              rectOffset(areaOfEffect, -8, -56); // L847
              break;
            case 2:
              rectOffset(areaOfEffect, -16, -4); // L850
              break;
            case 3:
              rectOffset(areaOfEffect, 0, 37); // L853
              break;
            case 4:
              rectOffset(areaOfEffect, 24, 60); // L856
              break;
            case 5:
              rectOffset(areaOfEffect, 64, 64); // L859
              break;
          }
          break;
      }
    }
    rectInflate(areaOfEffect, this.addedAreaOfEffect, this.addedAreaOfEffect); // L865
    return { area: areaOfEffect, tileLocation1, tileLocation2 }; // L866
  }

  // ---- the swipe (L1126-1197) ------------------------------------------------------------------

  /**
   * `MeleeWeapon.doSwipe(int type, Vector2 position, int facingDirection, float swipeSpeed,
   * Farmer f)` (L1126-1197): the swipe *animation* — four `animateOnce` rows per type plus the
   * held-item `Update` frame. Headless, that is all of it: the guard and the `1.3` speed bump are
   * kept (they are state, and the bump is why the source's swipe reads faster than the press
   * speed), and the animation rows stay commented at their lines.
   *
   * @param {number} type the weapon type — only 2 and 3 have a swipe arm (L1138-1196)
   * @param {{ x: number, y: number }} position `who.Position`
   * @param {number} facingDirection
   * @param {number} swipeSpeed milliseconds per animation frame
   * @param {import('../characters/Farmer.js').Farmer} f
   * @returns {void}
   */
  doSwipe(type, position, facingDirection, swipeSpeed, f) {
    if (f === null || f.currentTool !== this) {
      return; // L1128-1131
    }
    // L1132-1136: `TemporaryPassableTiles.Clear()` + `lastTouchActionLocation = Zero` — the
    // local-player touch surface, unported.
    swipeSpeed *= 1.3; // L1137
    void position;
    void facingDirection;
    void swipeSpeed;
    // L1138-1196: the `animateOnce(248|240|232|256, swipeSpeed, 6|8)` rows and the paired
    // `Update(direction, 0, f)` calls — sprite animation, not ported. The sounds (L1163-1166,
    // L1191-1194) are not ported either.
  }

  // ---- the press dispatch (L1246-1305) ---------------------------------------------------------

  /**
   * `MeleeWeapon.setFarmerAnimating(Farmer who)` (L1246-1305): what `Tool.beginUsing`'s melee arm
   * (Tool.cs L720-723) runs on the press. The swipe speed is the source's formula
   * (`(400 - speed * 40) - addedSpeed * 40`, L1251), then the type dispatch:
   *
   *   - **non-dagger** (L1264-1270): `doSwipe` with the per-type divisor, `lastClick = Zero`,
   *     then `DoDamage` at the facing-offset tool location (`ignoreClick: true`, L1268).
   *   - **dagger** (L1271-1299): the swipe rows are animation (skipped), the quarter-speed bump
   *     (L1277) is kept, and `DoDamage` runs at the same facing-offset location (L1297-1298).
   *
   * The buff multiplier (L1252), the enchantment/projectile arm (L1253-1262) and the sounds are
   * unported; the tail (L1300-1304) — "if the tool already left the hand, stop everything" — is
   * kept because `completelyStopAnimatingOrDoingAction` is ported.
   *
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  setFarmerAnimating(who) {
    this.anotherClick = false; // L1248
    who.pauseForSingleAnimation = false; // L1249: `FarmerSprite.PauseForSingleAnimation`
    // L1250: `FarmerSprite.StopAnimation()` — animation, not ported.
    this.swipeSpeed = MeleeWeapon.defaultSpeed - this.speed * MeleeWeapon.millisecondsPerSpeedPoint - who.addedSpeed * MeleeWeapon.millisecondsPerSpeedPoint; // L1251
    // L1252: `swipeSpeed *= 1f - who.buffs.WeaponSpeedMultiplier` — buffs unported.
    // L1253-1262: the local-player enchantment `OnSwing` loop and `FireProjectile(who)` — unported.
    if (this.type !== WEAPON_TYPE.dagger) {
      this.doSwipe(this.type, who.position, who.facingDirection, this.swipeSpeed / (this.type === WEAPON_TYPE.club ? 5 : 8), who); // L1266
      who.lastClick = { x: 0, y: 0 }; // L1267: `Vector2.Zero`
      const actionTile = who.getToolLocation(undefined, true); // L1268: `GetToolLocation(ignoreClick: true)`
      this.doDamage(who.currentLocation, Math.trunc(actionTile.x), Math.trunc(actionTile.y), who.facingDirection, 1, who); // L1269
    } else {
      // L1273-1276: the `daggerswipe` sound — not ported.
      this.swipeSpeed /= 4; // L1277
      // L1278-1296: the `animateOnce(276|274|272|278, swipeSpeed, 2)` rows and `Update` calls —
      // animation, not ported.
      const actionTile = who.getToolLocation(undefined, true); // L1297
      this.doDamage(who.currentLocation, Math.trunc(actionTile.x), Math.trunc(actionTile.y), who.facingDirection, 1, who); // L1298
    }
    if (who.currentTool === null) {
      // L1300-1304: the tool already left the hand mid-swing — the source stops everything and
      // hands movement back. In the demo the sword is always still held here, but the arm is kept
      // because both callees are ported.
      who.completelyStopAnimatingOrDoingAction(); // L1302
      who.forceCanMove(); // L1303
    }
  }

  /**
   * `MeleeWeapon.actionWhenStopBeingHeld(Farmer who)` (L1307-1312): the hotbar-swap recovery —
   * the hold ends, the re-press latch clears. The base's own action (`Tool.actionWhenStopBeingHeld`)
   * is the item-stow surface, unported.
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  actionWhenStopBeingHeld(who) {
    who.usingTool = false; // L1309
    this.anotherClick = false; // L1310
    // L1311: `base.actionWhenStopBeingHeld(who)` — the stow surface, unported.
  }

  /**
   * The release half, and the demo sword's recovery point. The source runs this off the sprite's
   * last frame (`canMoveNow`, FarmerSprite.cs L1273); headless there is no last frame, so
   * {@link Farmer#endUsingTool}'s call into `endUsing` is where the hold is unwound: the base's
   * three state lines (Tool.cs L568-570), then `actionWhenStopBeingHeld`'s two (L1309-1310), then
   * the explicit `canMove` restore. `Farmer.endUsingTool` skips the generic swing for this tool
   * because {@link MeleeWeapon#runsSwingAnimation} answers false.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  endUsing(location, who) {
    super.endUsing(location, who); // Tool.cs L566-570: swingTicker, stopJittering, canReleaseTool
    this.actionWhenStopBeingHeld(who); // L1307-1312: UsingTool = false, anotherClick = false
    who.canMove = true; // the sprite's last frame (FarmerSprite.cs L1273 `canMoveNow`, L6791) — headless, here
  }

  /**
   * `MeleeWeapon.leftClick(Farmer who)` (L484-501): the per-frame poll `Game1` runs while the use
   * button is held. Reduced to the first arm — the guard plus the swing start — because the demo
   * sword's press rides `beginUsing` instead (Q-132), and the second arm (the `anotherClick`
   * re-press latch, L496-499) is the mid-swing combo this port does not have. The gates are the
   * source's: alive, no menu, no event, not swimming, not in bathing clothes, not on a bridge.
   *
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  leftClick(who) {
    if (who.health > 0 && who.menuUp === false && who.eventUp === false) {
      // L486: `Game1.activeClickableMenu == null && Game1.farmEvent == null && !Game1.eventUp &&
      // !who.swimming && !who.bathingClothes && !who.onBridge` — swimming/onBridge are unported
      // flags; `bathingClothes` exists on the farmer and is kept in the gate's spirit, but the
      // demo never sets it, so the ported gate is the three flags that exist.
      if (!this.isScythe()) {
        // L488-495: the first arm. `currentAnimationIndex > …` is the sprite's frame test — with
        // the index inert at -1 the source would not fire here either, but the demo press path is
        // `beginUsing`, so this arm is the press's headless shape: stop, latch, swing.
        who.completelyStopAnimatingOrDoingAction(); // L490
        who.canMove = false; // L491
        who.usingTool = true; // L492
        who.canReleaseTool = true; // L493
        this.setFarmerAnimating(who); // L494
      }
      // L496-499: the `anotherClick` re-press arm — the mid-swing combo, not ported (Q-132).
    }
  }

  // ---- the damage dispatch (L1355-1414) ---------------------------------------------------------

  /**
   * `MeleeWeapon.DoDamage(GameLocation location, int x, int y, int facingDirection, int power,
   * Farmer who)` (L1355-1414): the swing's damage half. The order is the source's:
   *
   *   1. clear the special latch (L1361);
   *   2. the base `DoFunction` for every type but the club (L1362-1365) — the base only remembers
   *      the swing (Tool.cs L546), so this is a bookkeeping call here;
   *   3. `lastUser = who` (L1366);
   *   4. the area geometry (L1369-1370), remembered in `mostRecentArea`;
   *   5. the dagger's crit bonus (L1371-1376: `+0.005`, then `× 1.12`);
   *   6. `location.damageMonster(...)` (L1377) with the buff multipliers dropped — buffs are
   *      unported, so every `× (1 + who.buffs.*)` factor is 1 and the arguments are the plain
   *      stats. The ninth argument, `triggerMonsterInvincibleTimer`, is `type != 1 || !isOnSpecial`
   *      as written (L1377); since `isOnSpecial` was just cleared at L1361 it is always true here,
   *      which is the source's own arithmetic, kept.
   *
   * The club-hit sound (L1378-1380), the projectile sweep (L1382-1389), the terrain/object sweeps
   * (L1390-1404 — `performToolAction` is the hoe's and axe's job, and a sword that tilled soil
   * would be wrong), the trailing sound (L1405-1408), the sprite-index write (L1409) and the
   * horse arm (L1410-1413) are not ported.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x @param {number} y pixel position of the swing's target
   * @param {number} facingDirection
   * @param {number} power the charge level (always 1 from `setFarmerAnimating`)
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  doDamage(location, x, y, facingDirection, power, who) {
    // L1357-1360: the `IsLocalPlayer` gate — single-player demo, always local.
    this.isOnSpecial = false; // L1361
    if (this.type !== WEAPON_TYPE.club) {
      this.doFunction(location, x, y, power, who); // L1362-1365: `base.DoFunction` — Tool.cs L544-564
    }
    this.lastUser = who; // L1366
    const wielderBox = who.getBoundingBox(); // L1369's `who.GetBoundingBox()`
    const { area: areaOfEffect, tileLocation1, tileLocation2 } = this.getAreaOfEffect(
      x,
      y,
      facingDirection,
      wielderBox,
      who.currentAnimationIndex, // L1369: inert at -1, so the base path only
      who.currentLocation?.tileSize ?? SOURCE_TILE_SIZE,
    );
    this.mostRecentArea = areaOfEffect; // L1370
    let effectiveCritChance = this.critChance; // L1371
    if (this.type === WEAPON_TYPE.dagger) {
      effectiveCritChance += 0.005; // L1374
      effectiveCritChance *= 1.12; // L1375
    }
    // L1377: `location.damageMonster(areaOfEffect, (int)(minDamage * (1 + buffs.AttackMultiplier)),
    // (int)(maxDamage * (1 + buffs.AttackMultiplier)), isBomb: false, knockback * (1 + buffs.KnockbackMultiplier),
    // (int)(addedPrecision * (1 + buffs.WeaponPrecisionMultiplier)), effectiveCritChance * (1 + buffs.CriticalChanceMultiplier),
    // critMultiplier * (1 + buffs.CriticalPowerMultiplier), type != 1 || !isOnSpecial, who)` — the four
    // `(1 + who.buffs.*)` multipliers are dropped (buffs unported, so each factor is 1). The ninth
    // argument is `triggerMonsterInvincibleTimer` (GameLocation.cs L4638); the return value's club-hit
    // sound arm (L1378-1380) is not ported. `tileLocation1`/`tileLocation2` (L1367-1368) are the ref
    // outputs of `getAreaOfEffect` — computed here, but `damageMonster` never receives them.
    const didDamage = location?.damageMonster(
      areaOfEffect,
      this.minDamage,
      this.maxDamage,
      false, // isBomb
      this.knockback,
      this.addedPrecision,
      effectiveCritChance,
      this.critMultiplier,
      this.type !== WEAPON_TYPE.dagger || !this.isOnSpecial, // triggerMonsterInvincibleTimer
      who,
      false, // isProjectile
      // M4 (Q-152): the hit context — the warded flag the Hollowed's immunity gate reads, forwarded
      // to `takeDamage`'s seventh argument. No `onHit` here: this press path keeps the source's
      // boolean return; the M4 loot and the per-hit report live in `js/combat/combatResolver.js`.
      { isWarded: this.isWarded },
    );
    void didDamage; // L1378-1380: `&& type == 2 && PlayUseSounds` → clubhit sound — not ported.
    // L1382-1389: the projectile sweep — projectiles unported.
    // L1390-1404: the terrain-feature / object / `performToolAction` sweeps — a sword does not
    // till, chop or harvest; those are the hoe's, axe's and scythe's DoFunctions.
    // L1405-1408: `soundToPlay` is always "" on these lines — nothing to play.
    // L1409: `CurrentParentTileIndex = IndexOfMenuItemView` — sprite data.
    // L1410-1413: the horse arm — `isRidingHorse` unported.
  }
}

export default MeleeWeapon;