/**
 * Pickaxe.js — the port of `Source Code/StardewValley.Tools/Pickaxe.cs` (261 lines), the mining phase's
 * tool. One file, one class: the swing's press half (`beginUsing`, L75-80) and the strike itself
 * (`DoFunction`, L82-260) — stone objects, boulders, the eight-pixel margin scan, and the generic
 * object arm that hands the swing to whatever stands on the tile.
 *
 * What is ported, and nothing else:
 *   1. The state the strike accumulates: `boulderTileX`/`boulderTileY`/`hitsToBoulder` (L14-18) and
 *      `additionalPower` (L20), plus the two constants `hitMargin = 8` (L10) and
 *      `BoulderStrength = 4` (L12 — declared but **unused**: L202 runs the literal 4, a quirk
 *      pinned in `references/quirks.md`).
 *   2. `beginUsing` (L75-80): no charge window at all — the pickaxe ends the hold on the press line
 *      and returns true, which is why the base `Tool.beginUsing`'s pickaxe clause (Tool.cs L632-636)
 *      is dead once this override exists.
 *   3. `DoFunction` (L82-260) in source order: stamina, the discarded `clampToTile` call (L90, a
 *      quirk), the tile maths, `location.performToolAction`'s early return (L94-97), the margin scan
 *      (L99-127 — which also asks the *original* tile's terrain feature, a quirk), the stone arm
 *      (L131-179), the boulder arm (L180-235), the generic object arm (L236-244), and the empty-tile
 *      arm (L246-259).
 *
 * Not ported, in order: `MigrateLegacyItemId` (L34-57), `GetOneNew` (L60-63) and `GetOneCopyFrom`
 * (L66-73) — save migration and item cloning, inventory work; `initNetFields` (L27-31) — netcode;
 * `Update` (L77) — the sprite state machine, commented at its call site like every other `Update`
 * call in this port; `Utility.clampToTile` (L90) — unported, and its result is discarded by the
 * source anyway (the quirk below); every `playSound` (L135, L175, L184, L232, L250), every
 * `broadcastSprites`/`TemporaryAnimatedSprite` (L148-159, L205-229, L254-257), the radial debris
 * (L144, L153), `Game1.stats.RocksCrushed` (L177), the diamond-book/profession chance (L161-168) and
 * `Game1.drawObjectDialogue` (L188). The stone-break hook `location.OnStoneDestroyed` (L160) **is**
 * wired: duck-typed onto `GameLocation.onStoneDestroyed` (GameLocation.cs L14836-14887), which routes
 * generated mine levels to `checkStoneForItems` and every other location to `breakStone`.
 *
 * Two rules of the source are preserved exactly because a "tidier" version would be wrong:
 *
 *   - **Two damage formulas for the same stone.** `Pickaxe.DoFunction` L139 deals
 *     `max(1, upgradeLevel + 1) + additionalPower`, while `Object.performToolAction`'s own stone arm
 *     (Object.cs L1121-1137, reached through the generic arm at L236) deals `upgradeLevel + 1` with
 *     a zero-damage table. The pickaxe's stone arm (L131) intercepts breakable stone **before** the
 *     generic arm can, so in practice the L139 formula is the one that runs — both are ported as
 *     written and the divergence is pinned in `references/quirks.md`.
 *   - **The margin scan asks the terrain feature of the *original* tile.** L123-126 sits inside the
 *     `o == null` block, and `tile` there is still the vector L93 built from the pre-scan
 *     `tileX`/`tileY` — the scan mutates the scalars (L103-118), not the vector. A swing at an empty
 *     tile beside a `HoeDirt` can therefore clear that dirt even though the object scan moved on.
 *     Pinned in `references/quirks.md` and `tests/verify-mining.mjs`.
 *
 * @module Pickaxe
 */

import { Tool, UPGRADE_TIER, STANDARD_STAMINA_REDUCTION } from './Tool.js';

/**
 * Pixel → tile, the way `x / 64` does it in C#: integer division truncates toward zero, so `-1 / 64`
 * is `0`, not `-1`. Same helper and citation as Tool.js L74-81; the source divides by its literal
 * 64 here (Pickaxe.cs L91-92, L103, L107, L113, L117), and this port divides by `location.tileSize`.
 * @param {number} pixel @param {number} tileSize
 */
function toTile(pixel, tileSize) {
  return Math.trunc(pixel / tileSize);
}

/**
 * `StardewValley.Tools.Pickaxe` (Pickaxe.cs L8). The constructor is
 * `base("Pickaxe", 0, 105, 131, stackable: false)` (L22-25): stone tier, sprite 105 in `Tools`,
 * hotbar art 131.
 */
export class Pickaxe extends Tool {
  /** `Pickaxe.hitMargin` (L10): the eight pixels the object scan slides by on each side of the aim. */
  static hitMargin = 8;

  /**
   * `Pickaxe.BoulderStrength` (L12): declared as 4 — and **never referenced**: L202 tests
   * `hitsToBoulder >= 4` with the literal. Kept because the source declares it; the strike uses the
   * literal, as the source does.
   */
  static boulderStrength = 4;

  constructor(upgradeLevel = UPGRADE_TIER.stone, options = {}) {
    super('Pickaxe', upgradeLevel, 105, 131, { ...options, stackable: false }); // L22-25
    /**
     * `Pickaxe.boulderTileX` (L14) and `boulderTileY` (L15) — private in the source; the port keeps
     * them plain fields so the tests can read the accumulation state. The tile the boulder counter
     * is charged against. @type {number}
     */
    this.boulderTileX = 0;
    this.boulderTileY = 0;
    /** `Pickaxe.hitsToBoulder` (L16, private in the source): charge accumulated on one boulder. @type {number} */
    this.hitsToBoulder = 0;
    /** `Pickaxe.additionalPower` (L20, the `NetInt`): flat damage bonus on top of the tier. @type {number} */
    this.additionalPower = 0;
  }

  /**
   * `Pickaxe.beginUsing(GameLocation, int x, int y, Farmer)` (L75-80): the pickaxe has **no charge
   * window** — unlike the base tool's swing poses (Tool.cs L697-745), the press line ends the hold
   * right here. `Update(who.FacingDirection, 0, who)` (L77) is the sprite state machine and is not
   * ported; `EndUsingTool` (L78) is the call that runs `endUsing` and starts the swing, and the
   * `true` return (L79) tells the caller there is nothing left to wait for. This override is also
   * why the base `beginUsing`'s `toolType === 'Pickaxe'` clause (Tool.cs L632-636) is dead code
   * once the class exists — virtual dispatch never reaches it for a real pickaxe.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x @param {number} y pixel position of the target
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {boolean} true — the hold ended here
   */
  beginUsing(location, x, y, who) {
    // this.Update(who.facingDirection, 0, who); // L77 — animation, not ported
    who.endUsingTool?.(); // L78
    void location;
    void x;
    void y;
    return true; // L79
  }

  /**
   * `Pickaxe.DoFunction(GameLocation, int x, int y, int power, Farmer)` (L82-260).
   *
   * Order, exactly as the source runs it: base call (L84), read the farmer's charge (L85), pay
   * stamina `2 * (power + 1) - MiningLevel * 0.1` unless the tool is efficient (L86-89 — note the
   * `+ 1`: the pickaxe's cost floor is one unit above the hoe's at the same charge), the discarded
   * `clampToTile` (L90), the tile maths (L91-93), `location.performToolAction`'s early return
   * (L94-97), the object lookup (L98), the margin scan (L99-127), and then one of four arms:
   * breakable stone (L131-179), boulder (L180-235), generic object (L236-244), or empty tile
   * (L246-259).
   *
   * The stone arm's `MinutesUntilReady > 0` gate (L137) is a quirk with teeth: a stone that is
   * already at or below zero — pre-damaged by anything else, or by an earlier swing through
   * `Object.performToolAction`'s own arm — **skips the damage block entirely** and falls through to
   * the removal check at L169, so it breaks on the next hit regardless of tier. Pinned in
   * `references/quirks.md`.
   *
   * The source returns `void` and draws instead; the port answers a summary so a host can paint the
   * swing from outside, the same shape `Hoe.doFunction` and `WateringCan.doFunction` return.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x pixel X of the swing's target
   * @param {number} y pixel Y of the swing's target
   * @param {number} power the charge level the swing started with — overwritten by `who.toolPower` (L85)
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {{ aimedAt: {x:number,y:number}, swingBlocked: boolean, hitStone: boolean,
   *   stoneBroken: boolean, stoneRemaining: number, hitBoulder: boolean, boulderRefused: boolean,
   *   boulderBroken: boolean, boulderHits: number, hitObject: boolean, removedTerrain: boolean,
   *   staminaUsed: number, exhaustedNow: boolean, lowWarning: boolean }}
   */
  doFunction(location, x, y, power, who) {
    const tileSize = location.tileSize ?? 64;
    super.doFunction(location, x, y, power, who); // L84
    power = who.toolPower ?? 0; // L85 — like every tool, the maths use the farmer's charge

    // The two messages `checkForExhaustion` exists to raise, answered the way `Hoe.doFunction`
    // answers them (Tool.js L592-595): the source shows them from inside the method and returns
    // `void`; here the summary carries them out.
    const exhaustion = { exhaustedNow: false, lowWarning: false }; // Farmer.cs L6887-6906
    let staminaUsed = 0;
    if (!this.isEfficient) {
      // L86-89. `2` is `standardStaminaReduction` (Tool.cs L34), the `+ 1` is the pickaxe's own, and
      // the mining level shaves a tenth per level — `who.miningLevel` is the ported field
      // (Farmer.js L465-466), zero until a phase grants experience.
      staminaUsed = STANDARD_STAMINA_REDUCTION * (power + 1) - (who.miningLevel ?? 0) * 0.1;
      who.stamina -= staminaUsed;
      Object.assign(exhaustion, who.checkForExhaustion?.(who.stamina + staminaUsed) ?? exhaustion); // L6887
    }

    // L90: `Utility.clampToTile(new Vector2(x, y));` — unported, and the source discards the result
    // anyway: `clampToTile` mutates the temporary `Vector2` (Utility.cs L1851-1856), while `x` and
    // `y` are value-type parameters. The quirk is pinned in `references/quirks.md`; there is no
    // code to port.
    let tileX = toTile(x, tileSize); // L91: `x / 64`
    let tileY = toTile(y, tileSize); // L92: `y / 64`
    const initialTile = { x: tileX, y: tileY }; // L93: `Vector2 tile = new Vector2(tileX, tileY)`

    const result = {
      aimedAt: initialTile,
      swingBlocked: false,
      hitStone: false,
      stoneBroken: false,
      stoneRemaining: 0,
      hitBoulder: false,
      boulderRefused: false,
      boulderBroken: false,
      boulderHits: 0,
      hitObject: false,
      removedTerrain: false,
      staminaUsed,
      ...exhaustion,
    };

    if (location.performToolAction?.(this, tileX, tileY)) {
      // L94-97: the location vetoes the swing (a resource clump on the tile, in this port) — the
      // strike ends here, before any object is looked at.
      result.swingBlocked = true;
      return result;
    }

    let o = location.getObjectAt?.(tileX, tileY) ?? null; // L98: `location.Objects.TryGetValue(tile, out var o)`
    if (o == null) {
      // L99-127: the margin scan. The aim pixel may sit a few pixels into a neighbouring tile; the
      // source slides the *coordinate* by the eight-pixel margin and re-asks, first in the facing
      // direction's negative, then positive (up/down) or positive then negative (left/right).
      if (who.facingDirection === 0 || who.facingDirection === 2) {
        // L101-110: facing 0 (up) or 2 (down) — slide X. The source writes the literals `(x - 8)`
        // and `(x + 8)` (L103, L107); `hitMargin` is the same 8 (L10).
        tileX = toTile(x - Pickaxe.hitMargin, tileSize); // L103
        o = location.getObjectAt?.(tileX, tileY) ?? null; // L104
        if (o == null) {
          tileX = toTile(x + Pickaxe.hitMargin, tileSize); // L107
          o = location.getObjectAt?.(tileX, tileY) ?? null; // L108
        }
      } else {
        // L111-120: facing 1 (right) or 3 (left) — slide Y, positive first.
        tileY = toTile(y + Pickaxe.hitMargin, tileSize); // L113
        o = location.getObjectAt?.(tileX, tileY) ?? null; // L114
        if (o == null) {
          tileY = toTile(y - Pickaxe.hitMargin, tileSize); // L117
          o = location.getObjectAt?.(tileX, tileY) ?? null; // L118
        }
      }
      x = tileX * tileSize; // L121: snap the pixel to the tile the scan landed on
      y = tileY * tileSize; // L122
      // L123-126: the terrain-feature question — and the quirk: `tile` here is still the vector L93
      // built from the *pre-scan* coordinates (the scan mutated the scalars, not the vector), and
      // the whole block only runs when no object was found at the aimed tile. `performToolAction`
      // is asked with power 0 and the original tile; a `true` answer removes the feature.
      const terrainFeature = location.getTerrainFeatureAt?.(initialTile.x, initialTile.y) ?? null;
      if (terrainFeature && (terrainFeature.performToolAction?.(this, 0, initialTile) ?? false)) {
        location.removeTerrainFeature?.(initialTile.x, initialTile.y); // L125
        result.removedTerrain = true;
      }
    }
    // L128: `tile = new Vector2(tileX, tileY);` — from here on, "the tile" is the post-scan one.
    const tile = { x: tileX, y: tileY };
    result.aimedAt = tile;

    if (o != null) {
      // L129-245: the four arms, in the source's order.
      if (o.isBreakableStone?.()) {
        // L131-179: the stone arm. `IsBreakableStone` is the ported `Object` method
        // (Object.cs L6113-6120), duck-typed here so the tool never imports the object classes.
        result.hitStone = true;
        // L133-136: `PlayUseSounds` → `location.playSound("hammer", tile)` — audio, not ported.
        if ((o.minutesUntilReady ?? 0) > 0) {
          // L137: the `MinutesUntilReady > 0` gate. A stone already at or below zero skips the
          // damage block and falls through to the removal check at L169 — it breaks on this hit
          // whatever the tier says. Quirk, pinned in `references/quirks.md`.
          const damage = Math.max(1, this.upgradeLevel + 1) + this.additionalPower; // L139
          o.minutesUntilReady -= damage; // L140: the raw field, as the source writes it
          o.shakeTimer = 200; // L141
          if (o.minutesUntilReady > 0) {
            // L142-146: still standing — the radial debris (L144) is unported and the arm **returns
            // early**: no break sprite, no removal check. The stone survives this swing.
            result.stoneRemaining = o.minutesUntilReady;
            return result;
          }
        }
        // L148-159: the break sprites (the spring-objects variant and the grey burst) — not ported.
        // L153: `Game1.createRadialDebris(location, 14, tileX, tileY, Next(2, 5), resource: false)`
        // — the cosmetic "chunks" constructor (Debris.cs L247-254: `DebrisType.CHUNKS`, no item,
        // never magnetised or collected), so it is scatter only, not a drop: the stone's real drops
        // come from the `OnStoneDestroyed` call below, which is ported debris. The demo omits the
        // cosmetic scatter along with the sprites.
        // L160: `location.OnStoneDestroyed(o.ItemId, tileX, tileY, getLastFarmerToUse())` — fires
        // before the removal check below, on every stone that reaches this point. Duck-typed so the
        // tool imports no location class: the ported hook is `GameLocation.onStoneDestroyed`
        // (GameLocation.cs L14836-14887) — generated mine levels route to `checkStoneForItems`,
        // every other location to `breakStone`. The source passes `getLastFarmerToUse()` (Tool.cs
        // L535-538), which reads `lastUser` — the farmer `super.doFunction` recorded at L546 (Tool.js
        // L264) — so `who` is the same farmer.
        location.onStoneDestroyed?.(o.itemId, tileX, tileY, who);
        // L161-168: the diamond-book / mining-profession diomancy chance — stats and professions
        // are unported.
        if (o.minutesUntilReady <= 0) {
          // L169-178: the stone is spent. `performRemoveAction` (L171) is inventory work and stays
          // a duck-typed hook; the removal itself is L172, and the `stoneCrack` sound (L175) and
          // `Game1.stats.RocksCrushed++` (L177) are unported.
          o.performRemoveAction?.(); // L171
          location.removeObjectAt?.(tileX, tileY); // L172: `location.Objects.Remove(new Vector2(tileX, tileY))`
          result.stoneBroken = true;
          result.stoneRemaining = o.minutesUntilReady;
        }
      } else if (typeof o.name === 'string' && o.name.includes('Boulder')) {
        // L180-235: the boulder arm. `o.Name.Contains("Boulder")` (L180) reads the **display**
        // name — the ported `name` getter, which appends " Recipe" for recipes, as the source's
        // `Name` property does (Object.cs L620-634).
        result.hitBoulder = true;
        // L182-185: `PlayUseSounds` → hammer — audio, not ported.
        if (this.upgradeLevel < 2) {
          // L186-190: a steel pickaxe or better is required; below it the source draws the
          // "needs a better pickaxe" dialogue (L188, unported string) and returns. The port refuses
          // the same way — the strike ends, the boulder is untouched.
          result.boulderRefused = true;
          return result;
        }
        if (tileX === this.boulderTileX && tileY === this.boulderTileY) {
          // L191-195: the same boulder as the last swing — charge it. `power + 1` is the farmer's
          // charge plus one, and the shake is 190 (not the stone's 200).
          this.hitsToBoulder += power + 1; // L193
          o.shakeTimer = 190; // L194
        } else {
          // L196-201: a different tile — the counter starts over on the new boulder.
          this.hitsToBoulder = 0; // L198
          this.boulderTileX = tileX; // L199
          this.boulderTileY = tileY; // L200
        }
        result.boulderHits = this.hitsToBoulder;
        if (this.hitsToBoulder >= 4) {
          // L202-234: spent. The test is the **literal** 4 — `BoulderStrength` (L12) is declared
          // but never referenced, a quirk pinned in `references/quirks.md`. The removal is L204
          // (`location.removeObject(tile, showDestroyedObject: false)` — the flag only feeds the
          // destroyed-object sprite); the six break sprites (L205-229) and the `boulderBreak`
          // sound (L232) are unported. Note the source removes by the post-scan `tile` vector.
          location.removeObjectAt?.(tile.x, tile.y); // L204
          result.boulderBroken = true;
        }
      } else if (o.performToolAction?.(this)) {
        // L236-244: the generic arm — hand the swing to the object itself. For a ported `Object`
        // this is the stone path of `Object.performToolAction` (Object.cs L1092-1149), which a
        // breakable stone never reaches (L131 caught it first) — it is what breaks crates, barrels
        // and the like. `performRemoveAction` (L238) is inventory work, duck-typed; the
        // `Crafting` debris drop (L239-242) needs `fragility` and the debris system, both
        // unported; the removal is L243.
        o.performRemoveAction?.(); // L238
        // L239-242: `o.Type == "Crafting" && o.fragility.Value != 2` → debris — unported.
        location.removeObjectAt?.(tile.x, tile.y); // L243: `Game1.currentLocation.Objects.Remove(tile)`
        result.hitObject = true;
      }
      // L244-245: an object that answered false (or none of the arms matched) survives untouched.
    } else {
      // L246-259: the empty tile. The `woodyHit` sound (L250) is unported, and the `Diggable`
      // property check (L252) only feeds a dust sprite (L254-257), also unported — so the arm has
      // no ported effect and stays a comment. `location.doesTileHaveProperty` exists (the hoe asks
      // the same question, Tool.js L638) for when a host wants the answer.
    }

    return result;
  }
}