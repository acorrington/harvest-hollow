/**
 * Axe.js — the port of `Source Code/StardewValley.Tools/Axe.cs` (98 lines), the felling phase's
 * tool. One file, one class: the swing's press half (`beginUsing`, L56-61) and the strike itself
 * (`DoFunction`, L63-97) — stamina, the stump gate, the temporary power bump, the terrain-feature
 * (tree) arm, the large-terrain-feature arm, the object arm, and the power rollback.
 *
 * What is ported, and nothing else:
 *   1. The state the strike accumulates: `additionalPower` (L10, the `NetInt` — flat damage bonus
 *      on top of the tier, added to `upgradeLevel` for the duration of one swing and subtracted
 *      back off at L96).
 *   2. `beginUsing` (L56-61): no charge window — like the pickaxe, the press line ends the hold
 *      and returns true (`EndUsingTool` at L59 runs `endUsing` and starts the swing).
 *   3. `DoFunction` (L63-97) in source order: stamina (L66-69), the tile maths (L70-73), the
 *      `TreeStump` gate (L74-78), the power bump (L79), `location.performToolAction` (L80), the
 *      terrainFeatures arm (L81-84 — the tree felling path), the largeTerrainFeatures arm (L85),
 *      the object arm (L86-95), and the power rollback (L96).
 *
 * Not ported, in order: `initNetFields` (L18-22) — netcode; `MigrateLegacyItemId` (L25-48) and
 * `GetOneNew` (L51-54) — save migration and item cloning, inventory work; `Update` (L58) — the
 * sprite state machine, commented at its call site like every other `Update` call in this port;
 * `Rectangle tileRect` / `Vector2 tile` (L72-73) — the rectangle only feeds the unported
 * largeTerrainFeatures arm, and the vector reduces to the tile pair the port passes everywhere;
 * `Game1.drawObjectDialogue` (L76) — the `TreeStumpPlaced` string
 * (`Strings\StringsFromCSFiles:Axe.cs.14023`) is a content string, unported; the refusal itself
 * (the strike ending, the stump untouched) is reported in `result.stumpRefused`; the
 * `location.largeTerrainFeatures` arm (L85) — no such collection exists in the ported
 * `GameLocation` (cited stub, as in `GameLocation.js` L1453 and ResourceClump.js); and
 * `Utility.PointToVector2(who.StandingPixel)` (L91) — the debris scatter origin, which the
 * ported `spawnObjectDebris` seam derives from the farmer itself (GameLocation.js L1294).
 *
 * Two seams stand in for source lines that have no ported counterpart:
 *
 *   - **The `TreeStump` gate (L74-78).** The source reads the Buildings layer's tile-index
 *     properties for a `"TreeStump"` key. The ported `GameLocation.doesTileHaveProperty`
 *     (GameLocation.js L535, GameLocation.cs L13158-13201) is the one accessor every rule reads
 *     the map through, and it already checks tile-index properties — so the gate asks it for
 *     `'TreeStump'` on `'Buildings'`. No ported map carries that key, so the arm is inert until a
 *     host paints stumps; the query is the source's own shape.
 *   - **The object arm's debris (L89-92).** `obj.Type == "Crafting" && obj.fragility.Value != 2`
 *     spawns one `Debris` of the object's qualified item id. The ported `Object` carries `type`
 *     (Object.js L436, Object.cs L639-650) but not `fragility` (unported, Object.js L159-160), so
 *     the guard duck-types it — an object without the field reads as fragile, which is the source's
 *     own default for crafted objects that smash. The spawn is the ported
 *     `GameLocation.spawnObjectDebris` seam (GameLocation.js L1292, Game1.cs L10871-10875): one
 *     1-chunk, 1-stack debris at the tile centre, scattered from the breaker's standing position —
 *     the same `Debris` ctor the source calls (Debris.cs L257-260). The demo's only ported object
 *     in this arm is a chest, which answers false to `performToolAction` and never gets here.
 *
 * The source returns `void` and draws instead; the port answers a summary so a host can paint the
 * swing from outside, the same shape `Hoe.doFunction`, `WateringCan.doFunction` and
 * `Pickaxe.doFunction` return.
 *
 * @module tools/Axe
 */

import { Tool, UPGRADE_TIER, STANDARD_STAMINA_REDUCTION } from './Tool.js';

/**
 * Pixel → tile, the way `x / 64` does it in C#: integer division truncates toward zero, so `-1 / 64`
 * is `0`, not `-1`. Same helper and citation as Tool.js L74-81; the source divides by its literal
 * 64 here (Axe.cs L70-71), and this port divides by `location.tileSize`.
 * @param {number} pixel @param {number} tileSize
 */
function toTile(pixel, tileSize) {
  return Math.trunc(pixel / tileSize);
}

/**
 * `StardewValley.Tools.Axe` (Axe.cs L8). The constructor is
 * `base("Axe", 0, 189, 215, stackable: false)` (L13): stone tier, sprite 189 in `Tools`,
 * hotbar art 215. `MigrateLegacyItemId` (L25-48) and `GetOneNew` (L51-54) are save migration and
 * item cloning — both are inventory work, not tile work.
 */
export class Axe extends Tool {
  constructor(upgradeLevel = UPGRADE_TIER.stone, options = {}) {
    super('Axe', upgradeLevel, 189, 215, { ...options, stackable: false }); // L13
    /**
     * `Axe.additionalPower` (L10, the `NetInt`; Q-124): flat damage bonus on top of the tier. Added to
     * `upgradeLevel` for the duration of one swing (L79) and subtracted back off at L96 — the
     * source's own way of letting the tier's power ride one `DoFunction` without persisting it.
     * @type {number}
     */
    this.additionalPower = 0;
  }

  /**
   * `Axe.beginUsing(GameLocation, int x, int y, Farmer)` (L56-61): the axe has **no charge
   * window** — the press line ends the hold right here. `Update(who.FacingDirection, 0, who)`
   * (L58) is the sprite state machine and is not ported; `EndUsingTool` (L59) is the call that
   * runs `endUsing` and starts the swing, and the `true` return (L60) tells the caller there is
   * nothing left to wait for — pinned as `Q-121` in `references/quirks.md`.
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x @param {number} y pixel position of the target
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {boolean} true — the hold ended here
   */
  beginUsing(location, x, y, who) {
    // this.Update(who.facingDirection, 0, who); // L58 — animation, not ported
    who.endUsingTool?.(); // L59
    void location;
    void x;
    void y;
    return true; // L60
  }

  /**
   * `Axe.DoFunction(GameLocation, int x, int y, int power, Farmer)` (L63-97).
   *
   * Order, exactly as the source runs it: base call (L65), pay stamina `2 * power - ForagingLevel
   * * 0.1` unless the tool is efficient (L66-69), the tile maths (L70-73), the `TreeStump` gate
   * (L74-78 — early return, the strike ends), the power bump (L79), `location.performToolAction`
   * (L80 — called, its answer not consulted: unlike the pickaxe's L94-97 there is no early return
   * here), the terrainFeatures arm (L81-84 — the tree felling path), the largeTerrainFeatures arm
   * (L85 — stub), the object arm (L86-95), and the power rollback (L96).
   *
   * Note the stamina formula's shape: `2 * power` with **no `+ 1`** — the axe's cost floor is one
   * unit below the pickaxe's at the same charge (compare Pickaxe.cs L86-89), and the foraging
   * level shaves a tenth per level off it (L68).
   *
   * @param {import('../locations/GameLocation.js').GameLocation} location
   * @param {number} x pixel X of the swing's target
   * @param {number} y pixel Y of the swing's target
   * @param {number} power the charge level the swing started with — pays the stamina
   * @param {import('../characters/Farmer.js').Farmer} who
   * @returns {{ aimedAt: {x:number,y:number}, stumpRefused: boolean, hitTree: boolean,
   *   treeRemoved: boolean, hitObject: boolean, objectBroken: boolean,
   *   staminaUsed: number, exhaustedNow: boolean, lowWarning: boolean }}
   */
  doFunction(location, x, y, power, who) {
    const tileSize = location.tileSize ?? 64;
    super.doFunction(location, x, y, power, who); // L65

    // The two messages `checkForExhaustion` exists to raise, answered the way `Hoe.doFunction`
    // answers them (Tool.js L601-612): the source shows them from inside the method and returns
    // `void`; here the summary carries them out.
    const exhaustion = { exhaustedNow: false, lowWarning: false }; // Farmer.cs L6887-6906
    let staminaUsed = 0;
    if (!this.isEfficient) {
      // L66-69. `2` is `standardStaminaReduction` (Tool.cs L34), and the foraging level shaves a
      // tenth per level — `who.foragingLevel` is the ported field (Farmer.js L517), zero until a
      // phase grants experience. Note there is no `+ 1` here, unlike the pickaxe's formula — Q-122.
      staminaUsed = STANDARD_STAMINA_REDUCTION * power - (who.foragingLevel ?? 0) * 0.1;
      who.stamina -= staminaUsed;
      Object.assign(exhaustion, who.checkForExhaustion?.(who.stamina + staminaUsed) ?? exhaustion); // L6887
    }

    let tileX = toTile(x, tileSize); // L70: `x / 64`
    let tileY = toTile(y, tileSize); // L71: `y / 64`
    // L72: `Rectangle tileRect = new Rectangle(tileX * 64, tileY * 64, 64, 64);` — only feeds the
    // largeTerrainFeatures arm at L85, which is a stub; no ported code reads it.
    // L73: `Vector2 tile = new Vector2(tileX, tileY);` — the tile pair, passed as `{ x, y }`.

    const result = {
      aimedAt: { x: tileX, y: tileY },
      stumpRefused: false,
      hitTree: false,
      treeRemoved: false,
      hitObject: false,
      objectBroken: false,
      staminaUsed,
      ...exhaustion,
    };

    if (location.doesTileHaveProperty?.(tileX, tileY, 'TreeStump', 'Buildings') != null) {
      // L74-78: the `TreeStump` gate (Q-123 — it fires AFTER the stamina bill). The source reads
      // the Buildings layer's tile-index properties
      // (`location.Map.RequireLayer("Buildings").Tiles[tileX, tileY].TileIndexProperties`) and, on a
      // hit, draws the `TreeStumpPlaced` dialogue (`Strings\StringsFromCSFiles:Axe.cs.14023`, L76 —
      // unported) and returns (L77). The ported `doesTileHaveProperty` (GameLocation.js L535) is
      // that accessor — it checks tile properties and tile-index properties alike — so the gate is
      // the source's own query. No ported map carries the key, so the arm is inert until a host
      // paints stumps; the refusal is reported in `stumpRefused`.
      result.stumpRefused = true;
      return result;
    }

    this.upgradeLevel += this.additionalPower; // L79: the temporary power bump for this swing

    location.performToolAction?.(this, tileX, tileY); // L80: called, answer not consulted (no early return, unlike Pickaxe.cs L94-97)

    // L81-84: the terrainFeatures arm —
    //   `if (location.terrainFeatures.TryGetValue(tile, out var terrainFeature) && terrainFeature.performToolAction(this, 0, tile)) location.terrainFeatures.Remove(tile);`
    // The ported seams are `getTerrainFeatureAt` / `removeTerrainFeature` (GameLocation.js
    // L1540, L1578), the same pair the pickaxe's margin scan uses (Pickaxe.js L224-228). Note the
    // source asks `performToolAction(this, 0, tile)` — power 0 and the tile vector — and a `true`
    // answer removes the feature: that is the tree felling path, answered by `Tree.performToolAction`
    // (StardewValley.TerrainFeatures/Tree.cs L1074-1273) once the tree exists.
    const terrainFeature = location.getTerrainFeatureAt?.(tileX, tileY) ?? null;
    if (terrainFeature) {
      result.hitTree = true;
      if (terrainFeature.performToolAction?.(this, 0, { x: tileX, y: tileY }) ?? false) {
        location.removeTerrainFeature?.(tileX, tileY); // L83
        result.treeRemoved = true;
      }
    }

    // L85: `location.largeTerrainFeatures?.RemoveWhere(...)` — no `largeTerrainFeatures` collection
    // exists in the ported GameLocation (cited stub, as in GameLocation.js L1453).

    const o = location.getObjectAt?.(tileX, tileY) ?? null; // L86-87: `location.Objects.TryGetValue(toolTilePosition, out var obj)`
    if (o != null && o.type != null && (o.performToolAction?.(this) ?? false)) {
      // L87-95: the object arm — the object answered `performToolAction` true and comes off the map.
      if (o.type === 'Crafting' && (o.fragility ?? 0) !== 2) {
        // L89-92: `obj.Type == "Crafting" && obj.fragility.Value != 2` →
        //   `location.debris.Add(new Debris(obj.QualifiedItemId, who.GetToolLocation(), Utility.PointToVector2(who.StandingPixel)))`.
        // `fragility` is unported on the Object (Object.js L159-160), so the guard duck-types it —
        // an object without the field reads as fragile, the source's own default for crafted
        // objects that smash. The spawn is the ported `spawnObjectDebris` seam (GameLocation.js
        // L1292, Game1.cs L10871-10875): one 1-chunk, 1-stack debris of the qualified item id,
        // scattered from the breaker's standing position — the `Debris` ctor the source calls is
        // `numberOfChunks = 1` (Debris.cs L257-260).
        location.spawnObjectDebris?.(o.qualifiedItemId, tileX, tileY, who); // L91
      }
      o.performRemoveAction?.(); // L93: inventory work, duck-typed
      location.removeObjectAt?.(tileX, tileY); // L94: `location.Objects.Remove(toolTilePosition)`
      result.hitObject = true;
      result.objectBroken = true;
    }

    this.upgradeLevel -= this.additionalPower; // L96: the power rollback — the bump only lives for this swing

    return result;
  }
}