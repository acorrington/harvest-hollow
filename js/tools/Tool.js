/**
 * Tool.js — the port of `Source Code/StardewValley/Tool.cs` (1,463 lines) together with the two tool
 * subclasses the farm actually runs on: `StardewValley.Tools/Hoe.cs` (122) and
 * `StardewValley.Tools/WateringCan.cs` (252).
 *
 * Three jobs, and that is all of them:
 *
 *   1. `tilesAffected(tileLocation, power, who)` (Tool.cs L913-1074) — the area-of-effect maths. Every
 *      tool that swings asks this for the tiles it is about to hit, so the six power levels and the four
 *      facings are the geometry of the whole phase.
 *   2. `Hoe.doFunction` (Hoe.cs L48-120) — spend stamina, ask which tiles are diggable and passable, and
 *      put a `HoeDirt` into `location.terrainFeatures`. Worked ground is a terrain feature, never a tile
 *      value, which is the same rule `HoeDirt.js` and `GameLocation.js` already hold.
 *   3. `WateringCan.doFunction` (WateringCan.cs L149-230) — refill on a water tile, otherwise spend water
 *      and let each `HoeDirt` water itself through `performToolAction`.
 *
 * What is deliberately NOT here, and why: enchantments, forging, attachment slots, `getDescription` and
 * tooltips, `draw` / `drawInMenu` / `drawTooltip` and every other `SpriteBatch` call, `Rumble`, the
 * `FarmerSprite` animation tables in `beginUsing` / `endUsing` / `toolPowerIncrease`, the `playSound` and
 * `broadcastSprites` calls, `Game1.recentMultiplayerRandom` (Tool.cs L547) and the mine branches
 * (`MineShaft`, L52-55 and L90-105). Each of those sits on a line that is cited where it would have been,
 * so the call order of the ported methods still matches the source line for line — the same way
 * `GameLocation.js` keeps `testEntityCollisions` for the entity types this project does not have.
 *
 * Two rules of the source are preserved exactly because a "tidier" version would be wrong:
 *
 *   - `Hoe.doFunction` pays stamina **before** it knows whether anything was tilled (Hoe.cs L56-59), and
 *     the cost is computed from the `power` argument, which is then overwritten by `who.toolPower`
 *     (L60) for the area maths. A whiff at full charge costs the cheap amount and hits a big area.
 *   - A `HoeDirt` is watered by its own `performToolAction` (`HoeDirt.cs` L683-689), not by the can. The
 *     can only decides whether it has water left to spend (`WateringCan.cs` L165) and how much (`L191`).
 *
 * @module Tool
 */

import { HoeDirt, DIRT_STATE } from '../terrain/HoeDirt.js';

/**
 * `Tool.standardStaminaReduction` (L34). The decompile writes this as the literal `2` inside the two
 * stamina formulas (`Hoe.cs` L58, `WateringCan.cs` L169) and names it here; both formulas below use the
 * constant so the relationship stays visible.
 */
export const STANDARD_STAMINA_REDUCTION = 2;

/**
 * M4's flat swing cost (Q-150): every basic tool swing — Hoe, Watering Can, Axe, Pickaxe — pays a flat
 * 2 stamina in the demo, regardless of charge power, tool tier, or skill level. The source formulas
 * (`2 * power` ± a tenth-per-level shave, `+1` for the can/pickaxe) are what this replaces; the value
 * happens to match `STANDARD_STAMINA_REDUCTION`, but the demo cost is flat by design and does not
 * scale with either. Sword swings pay 0 — {@link MeleeWeapon} carries no stamina code at all.
 */
export const M4_TOOL_STAMINA_COST = 2;

/**
 * The upgrade tiers, `Tool.stone` through `Tool.iridium` (L36-44). A tier is both the tool's rank and,
 * through `Game1`'s charge gate (Game1.cs L13014: `upgradeLevel + reachingBonus > toolPower`), the highest
 * power level it can be charged to — so tier 0 is forever a one-tile swing.
 */
export const UPGRADE_TIER = Object.freeze({
  stone: 0,
  copper: 1,
  steel: 2,
  gold: 3,
  iridium: 4,
});

/**
 * `Tool.upgradeLevel` is a `NetInt`; this is the plain-number form of the same thing. Keyed by level, so
 * `TIER_NAMES[2] === 'steel'` — the reverse of {@link UPGRADE_TIER}, built with `fromEntries` rather than
 * `map`, which would leave an array of `[level, name]` pairs where a name was expected.
 */
const TIER_NAMES = Object.freeze(
  Object.fromEntries(Object.entries(UPGRADE_TIER).map(([name, level]) => [level, name])),
);

/**
 * A `Vector2` tile position in the shape the source's maths expect. `GameLocation.js` keys its
 * dictionaries by the same pair, so a tile here is directly usable as a lookup.
 * @typedef {{ x: number, y: number }} TileVector
 */

/**
 * Pixel → tile, the way `x / 64` does it in C#: integer division truncates toward zero, so `-1 / 64` is
 * `0`, not `-1`. The source divides by its literal 64 (`Hoe.cs` L50, `WateringCan.cs` L155); this port
 * divides by `location.tileSize`, which is 64 whenever a location runs at source scale.
 * @param {number} pixel @param {number} tileSize
 */
function toTile(pixel, tileSize) {
  return Math.trunc(pixel / tileSize);
}

/**
 * `StardewValley.Tool` (L32). The base tool owns the swing's bookkeeping, the area maths, and the two
 * fields every subclass reads: `upgradeLevel` and `isEfficient`.
 */
export class Tool {
  /** `Tool.standardStaminaReduction` (L34), as the source spells it on the type. */
  static standardStaminaReduction = STANDARD_STAMINA_REDUCTION;

  // `Tool.stone` … `Tool.iridium` (L36-44).
  static stone = UPGRADE_TIER.stone;
  static copper = UPGRADE_TIER.copper;
  static steel = UPGRADE_TIER.steel;
  static gold = UPGRADE_TIER.gold;
  static iridium = UPGRADE_TIER.iridium;

  /**
   * Mirrors `Tool(string name, int upgradeLevel, int initialParentTileIndex, int indexOfMenuItemView,
   * bool stackable, int numAttachmentSlots = 0)` (L244-260). `numAttachmentSlots` is the forging/attach
   * surface and is not ported; `stackable` is kept only because the source's tool constructors pass it.
   *
   * @param {string} name
   * @param {number} [upgradeLevel] one of {@link UPGRADE_TIER}
   * @param {number} [initialParentTileIndex] the tool's sprite in its sheet; data here, never drawn
   * @param {number} [indexOfMenuItemView] the hotbar slot art index; data here, never drawn
   * @param {{ stackable?: boolean, instantUse?: boolean, isEfficient?: boolean, animationSpeedModifier?: number }} [options]
   */
  constructor(name = '', upgradeLevel = UPGRADE_TIER.stone, initialParentTileIndex = 0, indexOfMenuItemView = 0, options = {}) {
    const { stackable = false, instantUse = false, isEfficient = false, animationSpeedModifier = 1 } = options;

    /** `Item.Name` (via the base `Item`). */
    this.name = name;
    /** `Tool.initialParentTileIndex` / `currentParentTileIndex` (L58-62). Sprite data, not drawn. */
    this.initialParentTileIndex = initialParentTileIndex;
    this.currentParentTileIndex = initialParentTileIndex;
    /** `Tool.indexOfMenuItemView` (L64). */
    this.indexOfMenuItemView = indexOfMenuItemView;
    /** `Item.stackable`, kept for the constructor contract; tools pass `false`. */
    this.stackable = stackable;
    /** `Tool.instantUse` (L67): a tool that resolves in one frame, with no charge window. */
    this.instantUse = Boolean(instantUse);
    /** `Tool.isEfficient` (L70): the upgrade's free-swing flag, checked before every stamina deduction. */
    this.isEfficient = Boolean(isEfficient);
    /** `Tool.animationSpeedModifier` (L73-74). Animation only; kept because `toolHold` is timed by it. */
    this.animationSpeedModifier = animationSpeedModifier;

    /**
     * `Tool.upgradeLevel` (L85) behind the `UpgradeLevel` property (L177-185). The source hangs
     * `WateringCan.OnUpgradeLevelChanged` off the `NetInt`'s change event (WateringCan.cs L62-65), so the
     * setter has to run that hook here too: assigning a tier is what resizes the can's tank.
     */
    this._upgradeLevel = upgradeLevel | 0;

    /**
     * `Tool.swingTicker` (L79): "increments every swing. Not accurate for how many times the tool has
     * been swung." The source seeds it with `Game1.random.Next(999999)`; a deterministic 0 here keeps a
     * fresh tool reproducible, which matters more than the seed it would have drawn.
     */
    this.swingTicker = 0;

    /** `Tool.lastUser` (L93): the last farmer to hold it. `getLastFarmerToUse()` reads it (L186-189). */
    this.lastUser = null;
  }

  /** `Tool.UpgradeLevel` getter (L177-180). @returns {number} */
  get upgradeLevel() {
    return this._upgradeLevel;
  }

  /** `Tool.UpgradeLevel` setter (L182-185), including the change event it fires. */
  set upgradeLevel(value) {
    const next = value | 0;
    if (next === this._upgradeLevel) return;
    this._upgradeLevel = next;
    this.onUpgradeLevelChanged();
  }

  /** The tier as the game names it, for a HUD or a save file. */
  get upgradeTierName() { // audit-ignore-citation: demo HUD helper, no C# counterpart (tier names come from localization)
    return TIER_NAMES[this._upgradeLevel] ?? 'stone';
  }

  /**
   * `Tool.Update(int direction, int farmerMotionFrame, Farmer who)` (L442-...) is the swing's sprite
   * state machine and is not ported. Every call site that used it is commented out below, which keeps the
   * rest of `beginUsing` / `endUsing` in the source's order.
   */

  /**
   * The name the source's `is X` type tests would use for this class. `HoeDirt.performToolAction`
   * (HoeDirt.cs L683-695) branches on `t is Hoe`, `t is Pickaxe` and `t is WateringCan`, and this port
   * answers with a nominal tag rather than `instanceof`: `Tool.js` already resolves `makeHoeDirt` out of
   * `HoeDirt.js`, so importing the other way would be a cycle. The constructor's name is the tag, which is
   * how the source's own `is` test reads anyway, and a subclass declared in a host — like the sowing tool
   * in `main.js` — identifies itself for free.
   *
   * @returns {string}
   */
  get toolType() {
    return this.constructor.name;
  }

  /**
   * `Tool.isHeavyHitter()` (L427-434), in the source's nested form:
   * `!(this is MeleeWeapon) && !(this is Hoe) && !(this is Axe) ? this is Pickaxe : true` — i.e.
   * weapon, hoe, axe and pickaxe all swing hard, everything else does not. The three `is` tests are
   * answered nominally through {@link Tool#toolType} (the `HoeDirt.js` L121-125 pattern): the
    * ported `Axe` (Phase 12) and `MeleeWeapon` (Phase 13) answer by constructor name; a few
    * suites still pass nominal stand-ins. Readers:
   * `HoeDirt.performToolAction` (HoeDirt.cs L738-741, a heavy hitter destroying a crop) and
   * `Object.performToolAction`'s Boulder gate (Object.cs L1142-1149).
   * @returns {boolean}
   */
  isHeavyHitter() {
    if (this.toolType !== 'MeleeWeapon' && this.toolType !== 'Hoe' && this.toolType !== 'Axe') {
      return this.toolType === 'Pickaxe'; // L429-431
    }
    return true; // L433
  }

  /** `Tool.isScythe()` (L437-440): false on the base, true on `MeleeWeapon`'s scythe item 66. */
  isScythe() {
    return false;
  }

  /**
   * Which swing animation {@link Farmer#endUsingTool} should run for this tool, a key of `Farmer`'s
   * `TOOL_SWINGS`. It is `Tool.endUsing`'s if-chain read as a question (L576-622): a watering can takes the
   * three-frame `pour` (its `animateOnce(164|172|180|188, 125f, 3)` at L585-595), everything that is not a
   * weapon, pan, shears, milk pail or slingshot takes the five-frame tool swing (L605-621), and the fishing rod
   * does its own thing in between (L598-604) — the rod is why the chain is not just two arms.
   *
   * @returns {'hoe'|'pour'} the animation name; `'hoe'` is the generic row
   */
  swingAnimation() {
    return 'hoe';
  }

  /**
   * Whether releasing this tool starts a swing at all — `Tool.endUsing` L605's negated type list
   * (`!(this is MeleeWeapon) && !(this is Pan) && !(this is Shears) && !(this is MilkPail) && !(this is
   * Slingshot)`). Those five handle their release themselves: a weapon keeps swinging while the button is held,
   * a pan has its own minigame, shears and a milk pail end the moment they are used. None of them exist in this
   * port, so the base answers true and the list is here for when they do.
   *
   * @returns {boolean}
   */
  runsSwingAnimation() {
    return true;
  }

  /** `Tool.CanUseOnStandingTile()` (L1280): may this tool be used on the tile you are standing on? */
  canUseOnStandingTile() {
    return false;
  }

  /** `Tool.doesShowTileLocationMarker()` (L1076-1079): the hover square the source draws over a target. */
  doesShowTileLocationMarker() {
    return true;
  }

  /**
   * `WateringCan.OnUpgradeLevelChanged`'s hook (WateringCan.cs L111-132). Empty here — the base tool has
   * nothing that follows its tier — and overridden by the can to resize and refill its tank.
   */
  onUpgradeLevelChanged() {}

  /**
   * `Tool.DoFunction(GameLocation, int x, int y, int power, Farmer)` (L544-564).
   *
   * The base does one real thing: remember who swung. Everything else on those lines is the combat path —
   * `Game1.recentMultiplayerRandom` (L547), `Rumble.rumble` (L550) and `location.damageMonster` (L551) —
   * plus the melee-weapon combo timing block (L553-563). None of it exists in Harvest Hollow yet, and
   * `isHeavyHitter()` on a non-weapon is the only gate they all sat behind.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x pixel X of the swing's target
   * @param {number} y pixel Y of the swing's target
   * @param {number} power the charge level the swing started with
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  doFunction(location, x, y, power, who) {
    this.lastUser = who; // L546
    void location;
    void x;
    void y;
    void power;
  }

  /**
   * `Tool.beginUsing(GameLocation, int x, int y, Farmer)` (L625-747) — the press half of a swing.
   *
   * `true` is the source's way of saying "this hold is over": L632-636 calls `who.EndUsingTool()` and
   * returns true, and `endUsing` is the call that *starts* the swing animation for a tool that cannot
   * charge. So `true` does **not** mean "nothing happened" — it means "there is no charge window, and the
   * swing that follows is the one `endUsing` started". An empty watering can takes a third route (L668-673):
   * `Game1.toolAnimationDone` runs the action right here — which for an empty can is the shrug emote in
   * `WateringCan.DoFunction` — and then the hold is unwound by hand, with no `endUsing` and no swing at all.
   *
   * The other three returns are false: the can's refill pose (L645-667, where `canReleaseTool = false` is
   * what makes releasing the key do nothing, because the dip animation already finished the job — so the port
   * starts that animation itself, or nobody would hand the farmer their movement back), the can's
   * charge pose (L674-696, `jitterStrength = 0.25` while the hold builds), and the generic tool's swing
   * frames (L697-745) — all of them the source holding a frame on the sprite sheet until the release comes.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x @param {number} y pixel position of the target
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {boolean} true when the hold ended here, i.e. the caller must not wait for a release
   */
  beginUsing(location, x, y, who) {
    this.lastUser = who; // L627

    if (!this.instantUse) {
      who.halt(); // L630
      // this.Update(who.facingDirection, 0, who); // L631 — animation
      // L632-636: `(!(this is FishingRod) && upgradeLevel <= 0 && !(this is MeleeWeapon)) || this is
      // Pickaxe`. Two clauses, kept as two tests. The tier half is what stops a stone hoe or can charging
      // at all: the source ends the hold before it starts, `endUsingTool()` is the same call it makes, and
      // that runs `endUsing` — which is why a stone tool's single swing costs nothing extra. The pickaxe
      // half is dead code, in the source and here alike: `Pickaxe` overrides `beginUsing` outright
      // (Pickaxe.cs L75-80), so virtual dispatch never reaches this line for a real pickaxe — the
      // clause is kept because the source carries it, nominally on `toolType`. `FishingRod` does not
      // exist here; the sword's `!(this is MeleeWeapon)` exemption is the live half of the source's
      // first clause: the rusty sword is tier 0, and without it the gate would end the hold before
      // the swing could ever start.
      if ((this._upgradeLevel <= UPGRADE_TIER.stone && this.toolType !== 'MeleeWeapon') || this.toolType === 'Pickaxe') {
        who.endUsingTool?.();
        return true;
      }
    }

    if (this.instantUse) {
      // L638-643. `Game1.toolAnimationDone(who)` at L640 is not a reset — it is the swing. An instant tool
      // has no animation to wait for, so the whole action runs on the press line, `DoFunction` included,
      // and then the three flags unwind the hold the caller had just started.
      who.toolAnimationDone?.(); // L640 → Game1.cs L11056-11127
      who.canMove = true; // L641
      who.canReleaseTool = false; // L642
      who.usingTool = false; // L643
      return false;
    }

    if (this instanceof WateringCan) { // audit-ignore-instanceof: WateringCan is declared in this same module — a same-file check, not a cross-port one
      const tileSize = location.tileSize ?? 64;
      const toolPixel = who.getToolLocation(); // L645: `who.GetToolLocation()`, in pixels
      const toolTile = { x: toTile(toolPixel.x, tileSize), y: toTile(toolPixel.y, tileSize) };
      if (location.canRefillWateringCanOnTile(toolTile.x, toolTile.y)) {
        // L647-666: the dip-the-can-in pose, facing by facing — `animateOnce(166|174|182|190, ...)`. Those
        // four rows are *paired* with the four the release uses: `FarmerSprite.animationSet` gives `case 164:`
        // and `case 166:` one shared body (L1451-1458), as it does 172/174, 180/182 and 188/190. So the dip is
        // the same animation as the pour, down to `Farmer.useTool` on its third frame and `canMoveNow` at the
        // end of its fourth — which is where the water actually comes from, because the fill is `DoFunction`
        // L158, not these lines. Starting the swing here is therefore the ported behaviour, not a convenience:
        // with no animation and `canReleaseTool` cleared below, nothing would ever give the farmer movement back.
        who.beginToolSwing?.();
        who.canReleaseTool = false; // L666
      } else if (this.waterLeft <= 0) {
        who.toolAnimationDone?.(); // L670: the empty can's whole swing is the shrug it runs right here
        who.canMove = true; // L671: and it never starts an animation, so let the farmer walk again
        who.canReleaseTool = false; // L672
      } else {
        who.jitterStrength = 0.25; // L676: the can trembles while the hold builds
      }
    }
    if (this.toolType === 'MeleeWeapon') {
      // L720-723: `else if (this is MeleeWeapon) { ((MeleeWeapon)this).setFarmerAnimating(who); }` —
      // the sword's whole press is this one line: the swipe geometry and the damage dispatch happen
      // here, on the press. `MeleeWeapon` and `WateringCan` are disjoint classes, so the source's
      // else-if chain and this standalone test take the same branch.
      this.setFarmerAnimating(who);
    }
    // L697-719 and L724-744: the fishing rod's pose and the generic `setCurrentFrame(160|168|176|184)`
    // swing poses. All animation; the fishing rod does not exist here.
    return false; // L746
  }

  /**
   * `Tool.endUsing(GameLocation, Farmer)` (L566-623) — the release half, run by `Farmer.EndUsingTool`.
   *
   * Of the 58 lines, three are state: the swing counter, the jitter stop, and the flag that says this
   * swing is over so the next press can begin. `addedAnimationMultiplayer` (L571) exists only to double
   * the animation speed of an exhausted farmer, `lastClick` (L572-575) only serves gamepads and remote
   * players, and L576-622 is the `animateOnce` table — the can's water sound and the 160/168/176/184
   * swing rows. None of them survive the move off `SpriteBatch`.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {void}
   */
  endUsing(location, who) {
    this.swingTicker++; // L568
    who.stopJittering?.(); // L569 → Farmer.cs L8180-8183
    who.canReleaseTool = false; // L570
    void location;
  }

  /**
   * `Tool.tilesAffected(Vector2 tileLocation, int power, Farmer who)` (L913-1074).
   *
   * The area a swing covers, as a list of tiles in the order the source builds them. `power` is the
   * charge level 0-5; the first thing the source does is `power++` (L915), so the six branches below are
   * levels 1-6 of a 0-5 charge — every caller in the game passes `Farmer.toolPower`, and the charge gate
   * (Game1.cs L13014) can only lift it as high as the tool's upgrade tier, so a stone tool reaches exactly
   * one tile and an iridium tool charged to 5 reaches the whole pattern.
   *
   * The shape, per facing (`who.facingDirection`: 0 up · 1 right · 2 down · 3 left):
   *
   * | level | 1 | 2 | 3 | 4 | 5 |
   * | --- | --- | --- | --- | --- | --- |
   * | tiles | the target | +2 straight ahead | +2 more ahead | drops the two far tiles, adds 6 as two side wings | copies all 9 three tiles further ahead → 18 |
   *
   * Three quirks are load-bearing, and all three are pinned in `tests/verify-tools.mjs`:
   *
   *   - level 4 does not add to level 3, it **replaces** the far pair (`RemoveAt(Count-1)` twice, L939-940
   *     and the same in the other three facings). So a level-4 swing covers 9 tiles, not 11, and the two
   *     tiles a level-3 swing reached furthest ahead are not in it.
   *   - the level-5 copy loop walks the list **backwards** while appending (L950, L985, L1020, L1055), so
   *     each original tile is offset exactly once. Reading it forwards would double the area every step.
   *   - level 6 ignores everything built so far: it sets one `extremePowerPosition` two tiles ahead, and
   *     the tail block (L1062-1072) clears the list and fills a 5x5 around it. There is **no `default:`
   *     case** on the facing switch, so a farmer facing any direction outside 0-3 leaves
   *     `extremePowerPosition` at (0,0) and the swing lands a 5x5 block on the top-left corner of the map.
   *
   * @param {TileVector} tileLocation the tile the swing was aimed at
   * @param {number} power charge level, 0-5 in game (0-4 from the upgrade tiers)
   * @param {{ facingDirection: number }} who the swinging farmer; only facing is read
   * @returns {TileVector[]} tiles in source order, first entry always the target below level 6
   */
  tilesAffected(tileLocation, power, who) {
    power++; // L915 — the switch below works in levels, the callers work in charge
    /** @type {TileVector[]} */
    const tileLocations = [{ x: tileLocation.x, y: tileLocation.y }]; // L916-917
    let extremePowerPosition = { x: 0, y: 0 }; // L918

    const ahead = (dx, dy) => ({ x: tileLocation.x + dx, y: tileLocation.y + dy });
    const dropLast = () => tileLocations.pop(); // `RemoveAt(tileLocations.Count - 1)`, called twice in a row

    switch (who.facingDirection) {
      case 0: // facing up
        if (power >= 6) {
          extremePowerPosition = ahead(0, -2); // L924
          break;
        }
        if (power >= 2) {
          tileLocations.push(ahead(0, -1), ahead(0, -2)); // L929-930
        }
        if (power >= 3) {
          tileLocations.push(ahead(0, -3), ahead(0, -4)); // L934-935
        }
        if (power >= 4) {
          dropLast();
          dropLast(); // L939-940
          tileLocations.push(
            ahead(1, -2),
            ahead(1, -1),
            ahead(1, 0), // L941-943  the right wing
            ahead(-1, -2),
            ahead(-1, -1),
            ahead(-1, 0), // L944-946  the left wing
          );
        }
        if (power >= 5) {
          for (let i = tileLocations.length - 1; i >= 0; i--) {
            const base = tileLocations[i];
            tileLocations.push({ x: base.x, y: base.y - 3 }); // L950-953
          }
        }
        break;

      case 1: // facing right
        if (power >= 6) {
          extremePowerPosition = ahead(2, 0); // L959
          break;
        }
        if (power >= 2) {
          tileLocations.push(ahead(1, 0), ahead(2, 0)); // L964-965
        }
        if (power >= 3) {
          tileLocations.push(ahead(3, 0), ahead(4, 0)); // L969-970
        }
        if (power >= 4) {
          dropLast();
          dropLast(); // L974-975
          tileLocations.push(
            ahead(0, -1),
            ahead(1, -1),
            ahead(2, -1), // L976-978  the upper row
            ahead(0, 1),
            ahead(1, 1),
            ahead(2, 1), // L979-981  the lower row
          );
        }
        if (power >= 5) {
          for (let i = tileLocations.length - 1; i >= 0; i--) {
            const base = tileLocations[i];
            tileLocations.push({ x: base.x + 3, y: base.y }); // L985-988
          }
        }
        break;

      case 2: // facing down
        if (power >= 6) {
          extremePowerPosition = ahead(0, 2); // L994
          break;
        }
        if (power >= 2) {
          tileLocations.push(ahead(0, 1), ahead(0, 2)); // L999-1000
        }
        if (power >= 3) {
          tileLocations.push(ahead(0, 3), ahead(0, 4)); // L1004-1005
        }
        if (power >= 4) {
          dropLast();
          dropLast(); // L1009-1010
          tileLocations.push(
            ahead(1, 2),
            ahead(1, 1),
            ahead(1, 0), // L1011-1013
            ahead(-1, 2),
            ahead(-1, 1),
            ahead(-1, 0), // L1014-1016
          );
        }
        if (power >= 5) {
          for (let i = tileLocations.length - 1; i >= 0; i--) {
            const base = tileLocations[i];
            tileLocations.push({ x: base.x, y: base.y + 3 }); // L1020-1023
          }
        }
        break;

      case 3: // facing left
        if (power >= 6) {
          extremePowerPosition = ahead(-2, 0); // L1029
          break;
        }
        if (power >= 2) {
          tileLocations.push(ahead(-1, 0), ahead(-2, 0)); // L1034-1035
        }
        if (power >= 3) {
          tileLocations.push(ahead(-3, 0), ahead(-4, 0)); // L1039-1040
        }
        if (power >= 4) {
          dropLast();
          dropLast(); // L1044-1045
          tileLocations.push(
            ahead(0, -1),
            ahead(-1, -1),
            ahead(-2, -1), // L1046-1048
            ahead(0, 1),
            ahead(-1, 1),
            ahead(-2, 1), // L1049-1051
          );
        }
        if (power >= 5) {
          for (let i = tileLocations.length - 1; i >= 0; i--) {
            const base = tileLocations[i];
            tileLocations.push({ x: base.x - 3, y: base.y }); // L1055-1058
          }
        }
        break;
      // L1061: the switch has no `default:`. An out-of-range facing leaves `extremePowerPosition` at (0,0),
      // and the block below happily builds its 5x5 there.
    }

    if (power >= 6) {
      tileLocations.length = 0; // L1064
      for (let x = Math.trunc(extremePowerPosition.x) - 2; x <= extremePowerPosition.x + 2; x++) {
        for (let y = Math.trunc(extremePowerPosition.y) - 2; y <= extremePowerPosition.y + 2; y++) {
          tileLocations.push({ x, y }); // L1065-1071
        }
      }
    }
    return tileLocations; // L1073
  }
}

/**

/**
 * `StardewValley.Tools.Hoe` (Hoe.cs L9). Constructor is `base("Hoe", 0, 21, 47, stackable: false)`
 * (L11-13): starts at stone tier, sprite 21 in `Tools`, hotbar art 47. `MigrateLegacyItemId` (L17-40) and
 * `GetOneNew` (L43-46) are save migration and item cloning — both are inventory work, not tile work.
 */
export class Hoe extends Tool {
  constructor(upgradeLevel = UPGRADE_TIER.stone, options = {}) {
    super('Hoe', upgradeLevel, 21, 47, { ...options, stackable: false });
  }

  /**
   * `Hoe.DoFunction(GameLocation location, int x, int y, int power, Farmer who)` (Hoe.cs L48-120).
   *
   * Order, exactly as the source runs it: remember the swing, pay stamina from the **passed** power, read
   * the farmer's charge, then walk the affected tiles asking one question at a time — is there terrain
   * here (L69-76), is there an object here (L77-85), is the ground flagged `Diggable` on the Back layer
   * (L86-89), can anything stand on it (L106), and only then: till.
   *
   * The part players argue about is in those lines. Tilling **adds** a `HoeDirt` and nothing else: an
   * existing dirt is answered at L69-76, where `performToolAction` decides, and for a hoe `HoeDirt` keeps
   * its crop (`hitWithHoe`, Crop.cs L468-480, is only true for forage crop "2") and returns `false`, so
   * the dirt survives. The one branch that returns `true` — and so removes the tile — is the pickaxe on a
   * dirt with no crop (HoeDirt.cs L692-695). Un-tilled soil also decays on its own overnight
   * (GameLocation.cs L5180), which is the shipped game's actual way back to grass.
   *
   * Not ported, in order: `MineShaft.IsGeneratedLevel` forcing power 1 (L52-55), the `woodyHit` sound
   * (L62-65), the mine-floor branch (L90-105) which exists because a mine shaft has no `Diggable` tiles,
   * every `broadcastSprites` dust puff (L99, L102, L112, L115), `checkForBuriedItem` (L98, L117) and the
   * `Game1.stats.DirtHoed` counter (L119) — the last of those is reported in `result.dirtHoed` instead, so
   * a host that keeps stats has the number.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x pixel X of the swing's target
   * @param {number} y pixel Y of the swing's target
   * @param {number} power the charge level the swing started with — pays the stamina
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {{ aimedAt: TileVector, tilled: TileVector[], cleared: TileVector[], dirtHoed: number,
   *   staminaUsed: number, exhaustedNow: boolean, lowWarning: boolean }}
   *   what the swing did, so a host can paint it. The source returns `void` and draws instead.
   */
  doFunction(location, x, y, power, who) {
    const tileSize = location.tileSize ?? 64;
    const initialTile = { x: toTile(x, tileSize), y: toTile(y, tileSize) }; // L50
    super.doFunction(location, x, y, power, who); // L51

    // L52-55: `if (MineShaft.IsGeneratedLevel(location)) power = 1;` — no generated mines in this port.

    // The two messages `checkForExhaustion` exists to raise. In the source they are shown from inside it
    // (`Game1.showGlobalMessage`, Farmer.cs L6891-6901) and the method is `void`; here it answers them and the
    // summary carries them out, because a `void` method is easy to ignore and an answer is not.
    const exhaustion = { exhaustedNow: false, lowWarning: false }; // Farmer.cs L6887-6906
    let staminaUsed = 0;
    if (!this.isEfficient) {
      // M4 Q-150: flat 2 per swing — the source's `2 * power - farmingLevel/10` formula is replaced by
      // the demo's flat cost at every tool site. The `isEfficient` (golden-tool) free swing stays.
      staminaUsed = M4_TOOL_STAMINA_COST;
      who.stamina -= staminaUsed;
      Object.assign(exhaustion, who.checkForExhaustion?.(who.stamina + staminaUsed) ?? exhaustion); // L6887
    }

    power = who.toolPower ?? 0; // L60 — the maths below use the farmer's charge, not the argument
    who.stopJittering?.(); // L61
    // L62-65: `location.playSound("woodyHit", initialTile)` — audio.

    const tileLocations = this.tilesAffected(initialTile, power, who); // L66
    // `aimedAt` is not in the source's `void` return because the source has no reason to hand it out: its
    // dust sprites are spawned from `initialTile` inside the loop. A host painting the swing from outside does
    // need it, and `tilled` is empty on precisely the swings where the aim is the only tile worth reporting.
    const result = { aimedAt: initialTile, tilled: [], cleared: [], dirtHoed: 0, staminaUsed, ...exhaustion };

    for (const tileLocation of tileLocations) {
      const existing = location.getTerrainFeatureAt(tileLocation.x, tileLocation.y);
      if (existing) {
        // L69-76. `performToolAction` is asked, and only a `true` answer means "take the feature off the
        // map". For a hoe on a `HoeDirt` the answer is false (HoeDirt.cs L743-751 → Crop.cs L468-480), so
        // tilling ground that is already tilled leaves it exactly where it was.
        const removed = existing.performToolAction?.(this, 0, tileLocation) ?? false;
        if (removed) {
          location.removeTerrainFeature(tileLocation.x, tileLocation.y); // L73
          result.cleared.push(tileLocation);
        }
        continue; // L75 — a tile with terrain on it is done, whatever happened above
      }

      const target = location.getObjectAt(tileLocation.x, tileLocation.y);
      if (target && (target.performToolAction?.(this) ?? false)) {
        // L77-85: the object broke. `obj.Type == "Crafting"` debris and `performRemoveAction` are inventory
        // and item work, so what is left is the removal itself.
        target.performRemoveAction?.();
        location.removeObjectAt(tileLocation.x, tileLocation.y);
        result.cleared.push(tileLocation);
      }

      if (location.doesTileHaveProperty(tileLocation.x, tileLocation.y, 'Diggable', 'Back') == null) {
        continue; // L86-89 — the ground was never farmable here
      }

      // L90-105: the MineShaft branch (`IsTileOccupiedBy` instead of `isTilePassable`), which exists only
      // because a mine shaft has no `Diggable` tiles to ask about.
      if (location.isTilePassable(tileLocation.x, tileLocation.y) && makeHoeDirt(location, tileLocation)) {
        // L106-118: till, then the `hoeHit` sound, the dust sprites and `checkForBuriedItem`. None ported.
        result.tilled.push(tileLocation);
      }

      result.dirtHoed++; // L119: `Game1.stats.DirtHoed++` — reached by every diggable tile with no terrain
    }

    return result;
  }
}

/**
 * The till itself: `GameLocation.makeHoeDirt(Vector2 tileLocation, bool ignoreChecks)` (L13560-13571),
 * ported here rather than onto the location because its only job is
 * `terrainFeatures.TryAdd(tile, new HoeDirt(...))` and importing `HoeDirt.js` into `GameLocation.js` would
 * invert the layering both files already hold — `Crop.js` and `HoeDirt.js` import the location, never the
 * other way round.
 *
 * The two gates are the source's own, so they run a second time: `Hoe.DoFunction` asks the same `Diggable`
 * question out in the open at L86 before it ever gets here, and `L106` answers the blocked question with
 * `isTilePassable`. Duplicated checks are what the decompiled code does, and both are cheap.
 * `ignoreChecks` is the source's escape hatch for scripted tilling (the `makeHoeDirt` calls in
 * `GameLocation.cs` L13512/L13517 that seed the wizard's cleared circle); `Hoe.DoFunction` never passes it.
 *
 * Not ported: the `MineShaft.getMineArea() == 77377` veto at L13564-13565, which exists so the diggable
 * mud on floor 120 of the Mines does not turn into farmland. There are no mines in Harvest Hollow yet.
 *
 * @param {import('../locations/GameLocation.js').GameLocation} location @param {TileVector} tileLocation
 * @param {boolean} [ignoreChecks] till even occupied or un-farmable ground, as L13562 offers
 * @returns {boolean} true when a `HoeDirt` was added — `TryAdd` fails if the tile already has one
 */
function makeHoeDirt(location, tileLocation, ignoreChecks = false) {
  // `TryAdd`, not the indexer: `setTerrainFeature` here overwrites where the source's dictionary would
  // refuse and answer false. `Hoe.DoFunction` never reaches this with a feature on the tile — it takes the
  // terrain branch at L69-76 first — but `ignoreChecks` can be called on anything.
  if (location.getTerrainFeatureAt(tileLocation.x, tileLocation.y)) return false;
  if (!ignoreChecks) {
    const diggable = location.doesTileHaveProperty(tileLocation.x, tileLocation.y, 'Diggable', 'Back') != null;
    // L13562's `~(CollisionMask.Characters | CollisionMask.Farmers)`: standing farmers and NPCs do not stop
    // the hoe, which is why this is not the same question as `isTilePassable`.
    const blocked = location.isTileBlockedBy(tileLocation.x, tileLocation.y);
    if (!diggable || blocked) return false;
  }
  // L13567: a tile tilled out in the rain starts watered — `(IsRainingHere() && isOutdoors) ? 1 : 0`.
  const startingState =
    location.isRainingHere() && location.isOutdoors ? DIRT_STATE.WATERED : DIRT_STATE.DRY;
  return location.setTerrainFeature(new HoeDirt(startingState, location), tileLocation.x, tileLocation.y);
}

/**
 * `StardewValley.Tools.WateringCan` (WateringCan.cs L12). Constructor is
 * `base("Watering Can", 0, 273, 296, stackable: false)` (L53-55); 273 and 296 are the source's
 * `wateringCanSpriteIndex` / `wateringCanMenuIndex` constants (Tool.cs L48, L52).
 */
export class WateringCan extends Tool {
  /**
   * @param {number} [upgradeLevel] one of {@link UPGRADE_TIER}
   * @param {{ isBottomless?: boolean, isEfficient?: boolean, stackable?: boolean }} [options]
   */
  constructor(upgradeLevel = UPGRADE_TIER.stone, options = {}) {
    const { isBottomless = false, ...rest } = options;
    super('Watering Can', upgradeLevel, 273, 296, { ...rest, stackable: false });

    /** `WateringCan.isBottomless` (L14-15): the quest reward that never needs refilling. */
    this.isBottomless = Boolean(isBottomless);
    /** `WateringCan._emptyCanPlayed` (L18): latches the empty-can emote to once per hold. */
    this.emptyCanPlayed = false;

    /** `WateringCan.waterCanMax` (L21), resized by {@link WateringCan#onUpgradeLevelChanged}. */
    this.waterCanMax = 40;
    /** `WateringCan.waterLeft` (L23), the `NetInt(40)` behind the `WaterLeft` property. */
    this._waterLeft = 40;

    // In C# the base constructor's `UpgradeLevel = upgradeLevel` (Tool.cs L252) fires the change event
    // *after* this class's field initializers have already run, so a tier-2 can is built at 70/70 and a
    // stone one at 40/40. JavaScript runs derived fields in the opposite order — after `super()` — so the
    // hook has to be called last here instead of from the base constructor. Same outcome, one line later.
    this.onUpgradeLevelChanged();
  }

  /**
   * `WateringCan.WaterLeft` getter (L25-34): a bottomless can reports a full tank and nothing else — which
   * is also what makes the `WaterLeft > 0` test at L165 always pass for one.
   * @returns {number}
   */
  get waterLeft() {
    return this.isBottomless ? this.waterCanMax : this._waterLeft;
  }

  /** `WateringCan.WaterLeft` setter (L35-39). The bottomless override is read-side only. */
  set waterLeft(value) {
    this._waterLeft = value;
  }

  /**
   * `WateringCan.OnUpgradeLevelChanged()` (L111-132), the hook `initNetFields` hangs on the upgrade
   * `NetInt` (L62-65). Tank size steps 40 → 55 → 70 → 85 → 100, and the can is **refilled** by the upgrade
   * (L131) — the smithing bench hands it back full.
   * @returns {void}
   */
  onUpgradeLevelChanged() {
    switch (this._upgradeLevel) {
      case UPGRADE_TIER.stone:
        this.waterCanMax = 40; // L115-117: the stone arm is its own case; `default` is iridium, not "everything else"
        break;
      case UPGRADE_TIER.copper:
        this.waterCanMax = 55; // L119
        break;
      case UPGRADE_TIER.steel:
        this.waterCanMax = 70; // L122
        break;
      case UPGRADE_TIER.gold:
        this.waterCanMax = 85; // L125
        break;
      case UPGRADE_TIER.iridium:
      default:
        this.waterCanMax = 100; // L127-128: the `default` arm is the iridium tier, and anything above it
        break;
    }
    this._waterLeft = this.waterCanMax; // L131
  }

  /** `WateringCan.CanUseOnStandingTile()` (L232-235): you can water the ground under your own feet. */
  canUseOnStandingTile() {
    return true;
  }

  /**
   * `Tool.endUsing`'s first arm (L576-596): a can swings with the watering animation, `animateOnce(164|172|
   * 180|188, 125f, 3)` — and the refill dip in `beginUsing` L647-665 uses the same four rows (166 / 174 / 182 /
   * 190), which is why the two feel identical: `FarmerSprite` builds both from one table, where the pour frame
   * is 100 ms of water and then 500 ms of follow-through. See `Farmer`'s `TOOL_SWINGS.pour`.
   *
   * @returns {'pour'}
   */
  swingAnimation() {
    return 'pour';
  }

  /**
   * `WateringCan.DoFunction(GameLocation location, int x, int y, int power, Farmer who)` (L149-230).
   *
   * The refill is decided by the tile the *target* is on (L155), not by what the area covers: standing at
   * the shore and splashing into the pond fills the can, whatever else is in front of you. Otherwise, and
   * only with water to spend (L165), each tile in the area is asked to water itself — `HoeDirt` does that
   * through its own `performToolAction` (HoeDirt.cs L683-689) — and the can pays `power + 1` units for the
   * swing (L191). So a steel can (70) watered at power 2 covers 5 tiles and costs 3.
   *
   * Not ported: `who.hasWateringCanEnchantment` (L165, which lets an enchanted can water while empty), the
   * `jitterStrength` / `slosh` + `glug` audio (L157-163), the water sprites (L183-186 and the 30-particle
   * splash at L193-219), and `doEmote(4)` plus the red "out of water" message (L224-227) — the emote is
   * called through `who.doEmote?.(4)` when a host has one, and `result.empty` reports the rest.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x pixel X of the target @param {number} y pixel Y of the target
   * @param {number} power the charge level the swing started with — pays the stamina
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {{ aimedAt: TileVector, refilled: boolean, watered: TileVector[], waterUsed: number,
   *   empty: boolean, staminaUsed: number, exhaustedNow: boolean, lowWarning: boolean, waterLeft: number }}
   */
  doFunction(location, x, y, power, who) {
    const tileSize = location.tileSize ?? 64;
    super.doFunction(location, x, y, power, who); // L151
    power = who.toolPower ?? 0; // L152 — like the hoe, the maths use the farmer's charge
    who.stopJittering?.(); // L153

    const targetTile = { x: toTile(x, tileSize), y: toTile(y, tileSize) }; // L154's `x / 64`
    const tileLocations = this.tilesAffected(targetTile, power, who); // L154
    // See `Hoe.doFunction`: `aimedAt` is where a refill happened, and the two exhaustion flags are what
    // `checkForExhaustion` answered, so the host can show the messages the source shows from inside it.
    const result = {
      aimedAt: targetTile,
      refilled: false,
      watered: [],
      waterUsed: 0,
      empty: false,
      staminaUsed: 0,
      exhaustedNow: false,
      lowWarning: false,
    };

    if (location.canRefillWateringCanOnTile(targetTile.x, targetTile.y)) {
      who.jitterStrength = 0.5; // L157
      this.waterLeft = this.waterCanMax; // L158
      result.refilled = true;
      // L159-163: `slosh` then a delayed `glug`. Audio.
    } else if (this.waterLeft > 0) {
      // L165, minus `|| who.hasWateringCanEnchantment` — an enchanted can waters while empty, and
      // enchantments are out of scope for this port.
      if (!this.isEfficient) {
        // M4 Q-150: flat 2 per swing — the source's `2 * (power + 1) - farmingLevel/10` formula (the
        // can's `+1` counted the tile it stood on) is replaced by the demo's flat cost.
        result.staminaUsed = M4_TOOL_STAMINA_COST;
        who.stamina -= result.staminaUsed;
        Object.assign(result, who.checkForExhaustion?.(who.stamina + result.staminaUsed) ?? {}); // L6887
      }

      for (const tileLocation of tileLocations) {
        // L174-182. Terrain first: a `HoeDirt` with a `WateringCan` in front of it sets its own `state` to
        // 1 (HoeDirt.cs L687) and answers false, so the dirt stays. Then the object, then the location's
        // own tile-level hook — buildings, clumps and large terrain, none of which exist here yet.
        const feature = location.getTerrainFeatureAt(tileLocation.x, tileLocation.y);
        if (feature) {
          const wasWatered = typeof feature.isWatered === 'function' ? feature.isWatered() : false;
          feature.performToolAction?.(this, 0, tileLocation);
          if (!wasWatered && typeof feature.isWatered === 'function' && feature.isWatered()) {
            result.watered.push(tileLocation);
          }
        }
        const target = location.getObjectAt(tileLocation.x, tileLocation.y);
        if (target) target.performToolAction?.(this);
        location.performToolAction?.(this, tileLocation.x, tileLocation.y);
        // L183-186: the `broadcastSprites` water splash, delayed by 200ms + 10ms per tile. Not ported.
      }

      if (!this.isBottomless) {
        this.waterLeft -= power + 1; // L189-192
        result.waterUsed = power + 1;
      }
      // L193-219: the 30-particle splash off the spout, positioned by facing. Not ported.
    } else if (!this.emptyCanPlayed) {
      // L221-229: the latch makes sure a held use key complains once, not every frame.
      this.emptyCanPlayed = true;
      who.doEmote?.(4); // L224: emote 4 is the "nothing in here" shrug
      result.empty = true;
    }

    result.waterLeft = this.waterLeft;
    return result;
  }

  /**
   * `WateringCan.tickUpdate(GameTime, Farmer)` (L237-251). All the update does is clear the empty-can latch
   * the moment the use key is let go (L242-245) — a remote farmer clears it unconditionally (L249).
   *
   * @param {import('../characters/Farmer.js').Farmer} who
   * @param {{ isLocalPlayer?: boolean, useToolHeld?: boolean }} [state] `useToolHeld` is
   *   `Game1.areAllOfTheseKeysUp(useToolButton) && mouse.LeftButton == Released`, inverted: true while the
   *   player is still holding the swing key down.
   * @returns {void}
   */
  tickUpdate(who, state = {}) {
    const { isLocalPlayer = true, useToolHeld = false } = state;
    void who;
    if (!isLocalPlayer || !useToolHeld) this.emptyCanPlayed = false; // L242-250
  }
}
