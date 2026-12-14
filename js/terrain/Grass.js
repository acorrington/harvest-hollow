/**
 * Grass.js — Phase 12: Forestry — the grass tile feature, ported from
 * `Source Code/StardewValley.TerrainFeatures/Grass.cs` (537 lines, read in full).
 *
 * Grass is the walk-through terrain feature: it shakes when a character crosses it
 * ({@link Grass#doCollisionAction}), slows the farmer down, regrows on the day rollover
 * ({@link Grass#dayUpdate}), and is cut down to zero weeds by a MeleeWeapon
 * ({@link Grass#performToolAction} → {@link Grass#tryDropItemsOnCut}), dropping an occasional
 * Ancient Seed / coal / sap (non-spring types) or hay (scythe on spring/blue grass). The cut
 * drops go through the location's duck-typed Phase 11.5 debris hooks
 * ({@link GameLocation#spawnObjectDebris} / {@link GameLocation#spawnResourceDebris}).
 *
 * What is ported, and what stands in for it:
 *   - `Grass : TerrainFeature` (Grass.cs L14) — grass lives in `terrainFeatures`; the standalone
 *     contract follows `HoeDirt.js`/`ResourceClump.js`/`Tree.js` (no base class, `location`
 *     accessor, `onAddedToLocation`). The base's `performPlayerEntryAction`
 *     (TerrainFeature.cs L154-157: `isTemporarilyInvisible = false`) is folded into
 *     {@link Grass#performPlayerEntryAction}; `isTemporarilyInvisible` (L22) is kept as a field,
 *     though {@link Grass#isPassable} overrides the only reader (L107-110) with `true`.
 *   - `Game1.random` (Game1.cs L2237) — a **module-level seeded stand-in** {@link grassRandom},
 *     `createRandomFromSeeds(0)`, following the `treeRandom`/`game1Random` precedent
 *     (MineShaft.js L347, quirks Q-112). It feeds the cut shake direction (L379) and the cobweb
 *     roll (L389). `Game1.recentMultiplayerRandom` (L380) is unported — the explosion arm it
 *     feeds is unreachable in the demo (`explosion` is always ≤ 0), and the stand-in is cited
 *     inline there.
 *   - `Utility.CreateRandom(uniqueID, DaysPlayed / 28.0, tx * 7.0, ty * 11.0)` (L337) — a plain
 *     `Utility.CreateRandom` (Utility.cs L1206-1209), **not** `CreateDaySaveRandom`, so it is
 *     bridged with {@link module:random#createRandomFromSeeds} over the location's
 *     `uniqueIdForThisGame` / `daysPlayed` stand-in fields (the same fold `daySaveRandom`
 *     performs, GameLocation.js L1258-1260, minus the `/ 2`). The cut-drop RNGs (L463, L480)
 *     are the same bridge over their own seed lists.
 *   - `Game1.IsMultiplayer` — always false here: both cut-drop RNG arms (L463, L480) collapse to
 *     their singleplayer twin, cited inline.
 *   - `Game1.CurrentMineLevel` (L463) and `Game1.player.timesReachedMineBottom` (L463) duck-type
 *     to `location.mineLevel ?? 0` (MineShaft.js L178) and `location.player?.timesReachedMineBottom
 *     ?? 0` (MineShaft.js L1161 precedent) — both feed the drop RNG's seed list only.
 *   - `GameLocation.StoreHayInAnySilo` (GameLocation.cs L16538-16566, static global-silo walk) is
 *     unported: the hay arm duck-types `location.tryToAddHay?.(count) ?? count` — a location
 *     without a silo stores nothing, exactly the source's "silo full" path (L16571-16576 returns
 *     the count it could not store). The HUD message (L509) and hay sprite (L499-508) are
 *     display-only and stripped per Rule 6; the port answers the drop summary instead.
 *   - `player.stats.Get("Book_Grass")` (L214) — `stats` is unported, so the reading duck-types to
 *     `who.stats?.get?.('Book_Grass') ?? 0`: the demo farmer has no book, so the −1 debuff arm
 *     runs (the −0.33 arm stays reachable for a host that carries the reading).
 *   - `HasMapPropertyWithValue` / `getMapProperty` (L319, L356) — unported map properties; both
 *     readings duck-type neutral (the demo's generated farm carries no map properties), so the
 *     winter-survival removal (L356-358) and the winter regrowth gate (L319) can never fire.
 *   - Everything drawn (`texture` Lazy L59, `textureName()` L105-108, `draw` L528-536,
 *     `drawInMenu` L518-526, `createDestroySprites` L400-450) and every sound
 *     (`PlayGrassSound` L95-103, the `grassyStep` roll L202-205, `daggerswipe`/`swordswipe`
 *     L373-377) is stripped per Rule 6 — including the `Game1.random.Next(2, 5)` draws (L251-253)
 *     and `createDestroySprites`'s rolls (L449), which exist only to feed the visual debris.
 *     `grassSourceOffset` (L54) stays: it is netted state, and {@link Grass#loadSprite} computes
 *     it as data (the shell's painter reads it to pick a tone).
 *   - `NeedsUpdate` (TerrainFeature.cs L60-74) — the netcode update subscription; stripped at its
 *     two call sites (L265, L309) with citations. `initNetFields` (L89-93) — netcode, stripped.
 *
 * @module
 */

import { createRandomFromSeeds } from '../random.js';
import { rectIntersects, SEASON } from '../constants.js';
import { DEBRIS_RESOURCE } from '../debris/Debris.js';

// ---------------------------------------------------------------------------
// Constants — Grass.cs L16-34, every one cited.
// ---------------------------------------------------------------------------

/** `Grass.defaultShakeRate` (Grass.cs L16): `Math.PI / 80`. */
export const DEFAULT_SHAKE_RATE = Math.PI / 80; // L16

/** `Grass.maximumShake` (L18): `Math.PI / 8`. */
export const MAXIMUM_SHAKE = Math.PI / 8; // L18

/** `Grass.shakeDecayRate` (L20): `Math.PI / 350`. */
export const SHAKE_DECAY_RATE = Math.PI / 350; // L20

/** `Grass.springGrass` (L22). */
export const SPRING_GRASS = 1; // L22

/** `Grass.caveGrass` (L24). */
export const CAVE_GRASS = 2; // L24

/** `Grass.frostGrass` (L26). */
export const FROST_GRASS = 3; // L26

/** `Grass.lavaGrass` (L28). */
export const LAVA_GRASS = 4; // L28

/** `Grass.caveGrass2` (L30). */
export const CAVE_GRASS_2 = 5; // L30

/** `Grass.cobweb` (L32). */
export const COBWEB = 6; // L32

/** `Grass.blueGrass` (L34). */
export const BLUE_GRASS = 7; // L34

/**
 * `Game1.random`'s stand-in: one module-level seeded generator, the way the source's single
 * global is shared. Seeded at 0 per the Q-112 precedent (MineShaft.js L347, Tree.js L131) —
 * deterministic mulberry32 behind the `System.Random` API. It feeds the cut shake direction
 * (L379) and the cobweb survival roll (L389); the ctor draws nothing, so unlike `treeRandom`
 * (Tree.js L131, ctor-time `flipped`) this stream only ever advances on interaction.
 * @type {object}
 */
export const grassRandom = createRandomFromSeeds(0);

/**
 * The source's `t as MeleeWeapon` test (Grass.cs L368) and the pattern match in the collision
 * arm (L208) answered nominally, the `ResourceClump.js` L100-104 / `Tree.js` L142-146 pattern:
 * a null tool is never a match, anything with a string `toolType` is compared by name (`Tool.js`
 * L180-182 reads the constructor's name), anything else falls back to its constructor's name.
 * Phase 13 ports `MeleeWeapon` (`tools/MeleeWeapon.js`), so the real sword matches here too.
 * Duplicated here rather than imported so this module keeps its own dependency set.
 * @param {Object|null} tool @param {string} typeName
 * @returns {boolean}
 */
function isKindOf(tool, typeName) {
  if (tool == null) return false;
  if (typeof tool.toolType === 'string') return tool.toolType === typeName;
  return tool.constructor?.name === typeName;
}

/**
 * `who is Farmer` (Grass.cs L208, L212) — the marker the ported `GameLocation.isFarmerCharacter`
 * (GameLocation.js L1710-1712) reads: the `isFarmer` flag or polled input. Duplicated here rather
 * than imported so this module keeps its own dependency set, the `isKindOf` precedent above —
 * Grass.js sits under locations, and importing the location back up would invert the port's
 * dependency direction.
 * @param {Object|null} who
 * @returns {boolean}
 */
function isFarmerCharacter(who) {
  return !!who && (who.isFarmer === true || typeof who.pollInput === 'function');
}

/**
 * `StardewValley.TerrainFeatures.Grass` (Grass.cs L14), standalone like `HoeDirt.js`/
 * `ResourceClump.js`/`Tree.js`: no base class, a `location` accessor, and an
 * `onAddedToLocation` hook the location calls when the feature is placed
 * ({@link GameLocation#setTerrainFeature}, GameLocation.js L1556-1567).
 *
 * The two source constructors — the parameterless one (L75-79), which exists for netcode
 * deserialization and leaves the net fields at their defaults, and `(which, numberOfWeeds)`
 * (L81-87), which every construction site in the source uses (MineShaft.cs L1631/L1635,
 * Utility.cs L7552, GameLocation.cs L2052/L2070/L4924/L5002/L17417, Object.cs L6554/L6562,
 * DebugCommands.cs L1966/L2021/L2028) — collapse into one, the `Tree.js` L173-178 precedent.
 * The demo defaults (`springGrass`, one weed) are pinned in quirks.md; the source's
 * parameterless form is never called outside deserialization.
 */
export class Grass {
  /**
   * `Grass(int which, int numberOfWeeds)` (Grass.cs L81-87): set the type, load the sprite
   * offset, set the weed count — in that order, verbatim.
   * @param {number} [which=SPRING_GRASS] the grass type (a {@link module:terrain/Grass} constant)
   * @param {number} [numberOfWeeds=1] the weeds on the tile (0-4 in normal play)
   */
  constructor(which = SPRING_GRASS, numberOfWeeds = 1) {
    /** `Grass.grassType` (L40, `NetByte`): set from the ctor argument (L84). @type {number} */
    this.grassType = which | 0; // L84: `grassType.Value = (byte)which`

    // The shake state, all plain floats/bools in the source (L42-48): the per-tick physics of
    // {@link Grass#tickUpdate} and the impulse {@link Grass#shake} writes.
    /** `Grass.shakeLeft` (L42, private `bool`): which side the shake leans to. */
    this._shakeLeft = false; // L42
    /** `Grass.shakeRotation` (L44, protected `float`): the current lean angle. */
    this.shakeRotation = 0; // L44
    /** `Grass.maxShake` (L46, protected `float`): the shake's amplitude budget. */
    this.maxShake = 0; // L46
    /** `Grass.shakeRate` (L48, protected `float`): radians per tick the shake advances. */
    this.shakeRate = 0; // L48

    /** `Grass.numberOfWeeds` (L51, `NetInt`): the weeds on the tile (L86). @type {number} */
    this.numberOfWeeds = numberOfWeeds | 0; // L86: `this.numberOfWeeds.Value = numberOfWeeds`

    /**
     * `Grass.grassSourceOffset` (L54, `NetInt`): the sprite sheet's row offset, computed by
     * {@link Grass#loadSprite} per type/season. Netted state, so it stays as data — the shell's
     * painter reads it to pick a grass tone. Sprite-only readers (`draw`, `reduceBy`'s radial
     * debris) are stripped.
     * @type {number}
     */
    this.grassSourceOffset = 0; // L54

    /**
     * `Grass.grassBladeHealth` (L56, private `int`, starts 1): the blue-grass hit budget —
     * blue grass (type 7) survives one full-health hit and regrows to 2 on the day rollover
     * ({@link Grass#reduceBy} L237-241, {@link Grass#dayUpdate} L324-331). Private in the source,
     * so it carries the underscore here (the `Tree._leaves` precedent, Tree.js L248-253).
     * @type {number}
     */
    this._grassBladeHealth = 1; // L56: `private int grassBladeHealth = 1`

    /**
     * The four per-blade draw arrays (L61-73), private in the source — underscored per the same
     * precedent. `setUpRandom` (L334-349) fills them; the shell's painter reads them to place the
     * blades (the source's `draw`, L528-536, is stripped, but the state it would draw stays).
     * @type {number[]}
     */
    this._whichWeed = [0, 0, 0, 0]; // L61: `private int[] whichWeed = new int[4]`
    /** @type {number[]} */
    this._offset1 = [0, 0, 0, 0]; // L63
    /** @type {number[]} */
    this._offset2 = [0, 0, 0, 0]; // L65
    /** @type {number[]} */
    this._offset3 = [0, 0, 0, 0]; // L67
    /** @type {number[]} */
    this._offset4 = [0, 0, 0, 0]; // L69
    /** @type {boolean[]} */
    this._flip = [false, false, false, false]; // L71: `private bool[] flip = new bool[4]`
    /** @type {number[]} */
    this._shakeRandom = [0, 0, 0, 0]; // L73: `private double[] shakeRandom = new double[4]`

    /**
     * `TerrainFeature.isTemporarilyInvisible` (TerrainFeature.cs L22): kept as a field because
     * {@link Grass#performPlayerEntryAction} sets it via the base (L156); {@link Grass#isPassable}
     * overrides the only reader (TerrainFeature.cs L107-110) with `true`, so it is inert here.
     * @type {boolean}
     */
    this.isTemporarilyInvisible = false; // TerrainFeature.cs L22

    /** `TerrainFeature.Tile` (TerrainFeature.cs L33), in tile coordinates. */
    this._tile = { x: 0, y: 0 };
    /** `TerrainFeature.Location` (TerrainFeature.cs L29): @type {Object|null} */
    this._location = null;

    // L85: `loadSprite()` — the source runs it from the `(which, numberOfWeeds)` ctor (the
    // parameterless deserialization ctor does not; this port always runs it, per the merge note
    // above). It sets `grassSourceOffset` as data.
    this.loadSprite();
  }

  // -------------------------------------------------------------------------
  // Ownership. The source keeps the links through the terrainFeatures dictionary's
  // add/remove handlers (GameLocation.cs L1297-1318); the ported location does the same
  // through {@link GameLocation#setTerrainFeature} (GameLocation.js L1556-1567).
  // -------------------------------------------------------------------------

  /** `TerrainFeature.Location` (L29). @returns {Object|null} */
  get location() {
    return this._location;
  }

  /**
   * Setting the location mirrors the source's `OnTerrainFeatureAdded` (GameLocation.cs
   * L1314-1316): tile stays as placed, and `OnAddedToLocation` runs.
   * @param {Object|null} value
   */
  set location(value) {
    this._location = value;
    this.onAddedToLocation(value, this._tile);
  }

  /** `TerrainFeature.Tile` (L33), behind the `tile` accessor. @returns {{ x: number, y: number }} */
  get tile() {
    return this._tile;
  }

  /**
   * The nominal type tag, porting Rule 4's cross-port identification — the same shape
   * {@link HoeDirt#isHoeDirt} (HoeDirt.js L324-326) and {@link Tree#isTree} carry: a host-side
   * reader (the demo shell's `SceneRenderer._queueFeatures`) must tell grass from dirt and trees
   * without `instanceof`, which cannot cross ported modules. The tag mirrors the source's own
   * type identity (`Grass.cs` L14 — the class the feature *is*), so it is identity, not a
   * rendering hook: no pixels, no Canvas, nothing the sim reads for itself.
   * @returns {boolean}
   */
  get isGrass() {
    return true;
  }

  /**
   * The placement hook the location calls ({@link GameLocation#setTerrainFeature},
   * GameLocation.js L1560-1561: `feature.onAddedToLocation(location, tile)`), mirroring
   * `Grass.OnAddedToLocation` (Grass.cs L175-179): the base's tile/location mirror
   * (TerrainFeature.cs L112-116) plus `loadSprite()`.
   * @param {Object|null} location @param {{ x: number, y: number }} tile
   */
  onAddedToLocation(location, tile) {
    this._location = location; // TerrainFeature.cs L114
    if (tile) this._tile = { x: tile.x, y: tile.y }; // TerrainFeature.cs L115
    this.loadSprite(); // Grass.cs L178
  }

  // -------------------------------------------------------------------------
  // Geometry — Grass.cs L181-191. Literal 64s throughout, as the source writes them; the demo
  // runs `SIM_TILE = SOURCE_TILE_SIZE = 64` (constants.js), so the math is exact.
  // -------------------------------------------------------------------------

  /**
   * `Grass.isPassable(Character)` (Grass.cs L110-114): grass never blocks — it overrides the
   * base's `isTemporarilyInvisible` reading (TerrainFeature.cs L107-110) with a flat `true`.
   * @returns {boolean} always `true` (L113)
   */
  isPassable() {
    return true; // L113
  }

  /**
   * `Grass.loadSprite()` (Grass.cs L116-173): the sprite sheet's row offset for this type and
   * season. Pure sprite state in the source, but `grassSourceOffset` is a netted field (L54), so
   * the computation is ported as data — the shell's painter reads the offset to pick a tone. The
   * source's `try`/`catch` (L118, L170-172) exists because `Game1.GetSeasonForLocation(Location)`
   * throws on a null `Location`; the duck-typed reading answers `undefined` there, and no season
   * arm matches, so the offset stays 0 — the same outcome the catch produces.
   */
  loadSprite() {
    try {
      const season = this._location?.getSeason?.(); // L123/L149: `Game1.GetSeasonForLocation(Location)`
      switch (this.grassType) {
        case SPRING_GRASS: // L122-138
          if (season === SEASON.SPRING) {
            this.grassSourceOffset = 0; // L126
          } else if (season === SEASON.SUMMER) {
            this.grassSourceOffset = 20; // L129
          } else if (season === SEASON.FALL) {
            this.grassSourceOffset = 40; // L132
          } else if (season === SEASON.WINTER) {
            this.grassSourceOffset = this._location?.isOutdoors === true ? 80 : 0; // L135: `(Location != null && Location.IsOutdoors) ? 80 : 0`
          }
          break;
        case CAVE_GRASS: // L139-141
          this.grassSourceOffset = 60; // L140
          break;
        case FROST_GRASS: // L142-144
          this.grassSourceOffset = 80; // L143
          break;
        case LAVA_GRASS: // L145-147
          this.grassSourceOffset = 100; // L146
          break;
        case BLUE_GRASS: // L148-164
          if (season === SEASON.SPRING) {
            this.grassSourceOffset = 160; // L152
          } else if (season === SEASON.SUMMER) {
            this.grassSourceOffset = 180; // L155
          } else if (season === SEASON.FALL) {
            this.grassSourceOffset = 200; // L158
          } else if (season === SEASON.WINTER) {
            this.grassSourceOffset = this._location?.isOutdoors === true ? 220 : 160; // L161
          }
          break;
        default: // L165-167
          this.grassSourceOffset = (this.grassType + 1) * 20; // L166: `(grassType.Value + 1) * 20`
          break;
      }
    } catch {
      // L170-172: the source swallows everything — a null `Location` throws out of
      // `GetSeasonForLocation` and the offset keeps its previous value. The duck-typed season
      // reading above cannot throw, so this arm is unreachable; kept for the source's shape.
    }
  }

  /**
   * `Grass.getBoundingBox()` (Grass.cs L181-185): the grass's own 64x64 tile box.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  getBoundingBox() {
    return {
      x: (this._tile.x | 0) * 64, // L184: `(int)(tileLocation.X * 64f)`
      y: (this._tile.y | 0) * 64, // L184
      width: 64, // L184
      height: 64, // L184
    };
  }

  /**
   * `Grass.getRenderBounds()` (Grass.cs L187-191): the sprite's footprint — a tile wide and a
   * little over one tall, shifted up-left by half a tile so the blades' overhang is included.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  getRenderBounds() {
    return {
      x: (this._tile.x | 0) * 64 - 32, // L190: `(int)(tileLocation.X * 64f) - 32`
      y: (this._tile.y | 0) * 64 - 32, // L190
      width: 128, // L190
      height: 112, // L190
    };
  }

  // -------------------------------------------------------------------------
  // Collision — Grass.cs L193-227.
  // -------------------------------------------------------------------------

  /**
   * `Grass.doCollisionAction(Rectangle, int, Vector2, Character)` (Grass.cs L193-227): the
   * walk-through bump. The ported collision dispatch (GameLocation.js L1956-1963) already gates
   * on `rectIntersects(feature.getBoundingBox(), position)` before calling, but the source's own
   * intersection test (L200) is kept — direct callers (tests) get the same answer.
   *
   * The `location != Game1.currentLocation` guard (L196-199) collapses: the demo has one
   * location, so the grass is always in it (the `Tree.js` currentLocation-collapse precedent).
   * The `FarmAnimal` / `Utility.isOnScreen` / `PlayGrassSound` sub-arm (L202-205) is sound-only
   * and stripped, rolls included. `Game1.player.CurrentTool` (L208) duck-types to `who.currentTool`
   * — the demo's only character is the player (Character.js L241 / Farmer.js L419).
   * @param {{ x: number, y: number, width: number, height: number }} position the collider's box
   * @param {number} power the collider's speed (`speed + addedSpeed`, GameLocation.js L1961)
   * @param {{ x: number, y: number }} tileLocation the tile being crossed
   * @param {Object|null} who the character crossing
   */
  doCollisionAction(position, power, tileLocation, who) {
    // L196-199: `if (location != Game1.currentLocation) return;` — collapses (one location).

    // L200-207: the shake impulse. `Utility.isOnScreen` + `PlayGrassSound` (L202-205) are
    // sound-only — stripped, including the `who is FarmAnimal` test (FarmAnimal unported).
    if (power > 0 && this.maxShake === 0 && rectIntersects(position, this.getBoundingBox())) {
      // L206: `shake(PI / 8 / Min(1, 5 / speed), PI / 80 / Min(1, 5 / speed), positionOfCollider.Center.X > tileLocation.X * 64 + 32)`
      const center = (position.x + position.width / 2) > tileLocation.x * 64 + 32; // L206: `positionOfCollider.Center.X`
      this.shake(
        Math.PI / 8.0 / Math.min(1, 5 / power), // L206: `(float)Math.PI / 8f / Math.Min(1f, 5f / (float)speedOfCollision)`
        Math.PI / 80.0 / Math.min(1, 5 / power), // L206: `(float)Math.PI / 80f / Math.Min(1f, 5f / (float)speedOfCollision)`
        center, // L206
      );
    }

    // L208-211: the mow arm (Q-126) — a farmer walking into grass *with a MeleeWeapon out* cuts it
    // when the shake has settled (`Math.Abs(shakeRotation) < 0.001`) and the cut finishes the tile.
    // `Game1.player.CurrentTool` duck-types to `who.currentTool`; `weapon.type.Value == 0`
    // duck-types through the NetInt-or-plain shape; `isOnSpecial: not false` collapses to `=== true`
    // because the field is a non-nullable `public bool` (MeleeWeapon.cs L85) — a tool without the
    // field is not `true`, unlike the `!== false` reading that would admit `undefined`. On a `true`
    // answer the feature comes off the map (L210).
    const currentTool = who?.currentTool ?? null; // L208: `Game1.player.CurrentTool`
    if (
      isFarmerCharacter(who) && // L208: `who is Farmer` — GameLocation.js L1710-1712
      isKindOf(currentTool, 'MeleeWeapon') && // L208: `is MeleeWeapon` — the fake class stands in (Tool.js L189)
      currentTool.isOnSpecial === true && // L208: `{ isOnSpecial: not false }` — MeleeWeapon.cs L85 `public bool` is non-nullable, so the pattern means `=== true`
      (currentTool.type?.value ?? currentTool.type ?? 0) === 0 && // L208: `weapon.type.Value == 0` (NetInt or plain)
      Math.abs(this.shakeRotation) < 0.001 && // L208: `Math.Abs(shakeRotation) < 0.001f`
      this.performToolAction(currentTool, -1, tileLocation) // L208: `performToolAction(Game1.player.CurrentTool, -1, tileLocation)`
    ) {
      this._location?.removeTerrainFeature?.(tileLocation.x | 0, tileLocation.y | 0); // L210: `Game1.currentLocation.terrainFeatures.Remove(tileLocation)`
    }

    // L212-226: the speed debuff (Q-127 — paid on every collision, cut or not). `player.stats.Get(
    // "Book_Grass")` duck-types to neutral 0
    // (stats unported), so the −1 arm runs; the cobweb arm overwrites it with −3 (L222-225).
    if (isFarmerCharacter(who)) {
      // L212: `who is Farmer player`
      if ((who.stats?.get?.('Book_Grass') ?? 0) !== 0) {
        who.temporarySpeedBuff = -0.33; // L216: `player.temporarySpeedBuff = -0.33f`
      } else {
        who.temporarySpeedBuff = -1; // L220: `player.temporarySpeedBuff = -1f`
      }
      if (this.grassType === COBWEB) {
        who.temporarySpeedBuff = -3; // L224: `player.temporarySpeedBuff = -3f`
      }
    }
  }

  /**
   * `Grass.reduceBy(int, bool)` (Grass.cs L229-257): take `number` weeds off the tile through
   * the blade-health budget. Blue grass (type 7) carries a 2-point health and depletes in
   * fractions (L237-241); every other type depletes all-or-nothing per hit (L242-246). The
   * `showDebris` arm (L248-255) is the visual radial debris — `Game1.createRadialDebris` and
   * `createDestroySprites` are both unported sprite work, so the arm is stripped **including its
   * three `Game1.random.Next(2, 5)` draws** (L251-253), which exist only to feed it. Only caller
   * in the source: `FarmAnimal` grazing (FarmAnimal.cs L1454) — unported, so this is a public
   * contract the tests drive directly.
   * @param {number} number the weeds requested
   * @param {boolean} showDebris whether to show the cut debris (visual; ignored here)
   * @returns {boolean} `true` when the tile is fully depleted (L256: `numberOfWeeds <= 0`)
   */
  reduceBy(number, showDebris) {
    let grassToDeplete = 0; // L231
    this._grassBladeHealth -= number; // L232: `grassBladeHealth -= number`
    if (this._grassBladeHealth > 0) {
      return true; // L233-236: the blade survives the hit
    }
    if (this.grassType === BLUE_GRASS) {
      // L237-241: blue grass depletes in fractions — `1 + health / -2` with C#'s truncating
      // division (hence `Math.trunc`), and the remainder keeps JS's `%` semantics (sign of the
      // dividend, as C#'s `%` does for ints), so the health resets to 2 or 3.
      grassToDeplete = 1 + Math.trunc(this._grassBladeHealth / -2); // L239: `1 + grassBladeHealth / -2`
      this._grassBladeHealth = 2 - (this._grassBladeHealth % 2); // L240: `2 - grassBladeHealth % 2`
    } else {
      this._grassBladeHealth = 1; // L244: the blade resets to full
      grassToDeplete = number; // L245: the whole request depletes
    }
    this.numberOfWeeds -= grassToDeplete; // L247: `numberOfWeeds.Value -= grassToDeplete`
    // L248-255: `showDebris` — the radial debris + `createDestroySprites` are visual (unported),
    // stripped including their `Game1.random.Next(2, 5)` draws (L251-253).
    return this.numberOfWeeds <= 0; // L256: `return numberOfWeeds.Value <= 0`
  }

  /**
   * `Grass.shake(float, float, bool)` (Grass.cs L259-266): arm a shake impulse — amplitude,
   * per-tick rate, direction. `NeedsUpdate = true` (L265) is the netcode dirty flag
   * (TerrainFeature.cs L60-74), unported — stripped.
   * @param {number} shake the amplitude budget (radians)
   * @param {number} rate the per-tick rotation step
   * @param {boolean} left which side the shake leans to first
   */
  shake(shake, rate, left) {
    this.maxShake = shake; // L261
    this.shakeRate = rate; // L262
    this.shakeRotation = 0; // L263: the shake restarts from upright
    this._shakeLeft = left; // L264
    // L265: `NeedsUpdate = true` — netcode subscription, unported, stripped
  }

  /**
   * `Grass.performPlayerEntryAction()` (Grass.cs L268-275): the base's
   * `isTemporarilyInvisible = false` (TerrainFeature.cs L154-157), then the per-blade arrays are
   * filled once (the `shakeRandom[0] == 0.0` sentinel — {@link Grass#setUpRandom} writes
   * `NextDouble()`, which can answer 0, but the source uses the same sentinel, kept verbatim).
   */
  performPlayerEntryAction() {
    this.isTemporarilyInvisible = false; // TerrainFeature.cs L156 (base L270)
    if (this._shakeRandom[0] === 0.0) {
      this.setUpRandom(); // L273
    }
  }

  /**
   * `Grass.tickUpdate(GameTime)` (Grass.cs L277-314): the per-tick shake physics. The engine hands
   * terrain features `deltaTime` in SECONDS (GameLocation.js L2277-2284), but every constant here
   * is a per-tick value the source applies once per frame at 60 Hz — and the engine's fixed step
   * IS `FIXED_STEP_MS = 1000 / 60` — so nothing scales (advisory Option A, the `Tree.js`
   * L451-458 precedent). Answers `false` always (L313): grass is never removed by the tick.
   * @param {number} deltaTime seconds (unused — per-tick constants, advisory Option A)
   * @returns {boolean} always `false` (L313)
   */
  tickUpdate(deltaTime) {
    if (this._shakeRandom[0] === 0.0) {
      this.setUpRandom(); // L279-282
    }
    if (this.maxShake > 0) {
      if (this._shakeLeft) {
        this.shakeRotation -= this.shakeRate; // L287: `shakeRotation -= shakeRate`
        if (Math.abs(this.shakeRotation) >= this.maxShake) {
          this._shakeLeft = false; // L290: swing to the other side
        }
      } else {
        this.shakeRotation += this.shakeRate; // L295
        if (this.shakeRotation >= this.maxShake) {
          this._shakeLeft = true; // L298
          this.shakeRotation -= this.shakeRate; // L299: settle back inside the amplitude
        }
      }
      this.maxShake = Math.max(0, this.maxShake - Math.PI / 350.0); // L302: `Math.Max(0f, maxShake - (float)Math.PI / 350f)`
    } else {
      this.shakeRotation /= 2; // L306: the settle — halve the lean every tick
      if (this.shakeRotation <= 0.01) {
        // L309: `NeedsUpdate = false` — netcode subscription, unported, stripped
        this.shakeRotation = 0; // L310: snap upright
      }
    }
    return false; // L313
  }

  /**
   * `Grass.dayUpdate()` (Grass.cs L316-332; Q-129): the day rollover. Spring and blue grass regrow
   * up to
   * 4 weeds outside winter (the `AllowGrassGrowInWinter` map property duck-types neutral — the
   * demo's farm carries no map properties), the per-blade arrays refill, and the blade health
   * resets (2 for blue grass, 1 for everything else). Called with NO arguments by the location's
   * day loop (GameLocation.js L2324-2343).
   */
  dayUpdate() {
    const environment = this._location; // L318: `GameLocation environment = Location`
    const season = environment?.getSeason?.(); // L319: `environment.GetSeason()`
    const canGrowInWinter = environment?.hasMapPropertyWithValue?.('AllowGrassGrowInWinter') === true; // L319: unported map property → neutral
    if (
      (this.grassType === SPRING_GRASS || this.grassType === BLUE_GRASS) && // L319
      (season !== SEASON.WINTER || canGrowInWinter) && // L319: `GetSeason() != Season.Winter || HasMapPropertyWithValue(...)`
      this.numberOfWeeds < 4 // L319: `numberOfWeeds.Value < 4`
    ) {
      // L321: `Utility.Clamp(numberOfWeeds + Game1.random.Next(1, 4), 0, 4)` — `Utility.Clamp`
      // (Utility.cs L2546-2552) inlined as the min/max pair; `Next(1, 4)` is max-exclusive (1-3),
      // which the port's one-argument `Next` cannot express — `NextMin(1, 4)` is that range.
      this.numberOfWeeds = Math.min(4, Math.max(0, this.numberOfWeeds + grassRandom.NextMin(1, 4))); // L321
    }
    this.setUpRandom(); // L323
    this._grassBladeHealth = this.grassType === BLUE_GRASS ? 2 : 1; // L324-331: blue grass carries 2
  }

  /**
   * `Grass.setUpRandom()` (Grass.cs L334-349): fill the four per-blade arrays from a
   * tile-seeded RNG — `Utility.CreateRandom(uniqueID, DaysPlayed / 28.0, X * 7.0, Y * 11.0)`
   * (L337), a plain `CreateRandom` (Utility.cs L1206-1209), bridged over the location's
   * `uniqueIdForThisGame` / `daysPlayed` stand-in fields (the `daySaveRandom` fold, GameLocation.js
   * L1258-1260, minus the `/ 2` — this is not `CreateDaySaveRandom`). The `front` layer check
   * (L338) duck-types to {@link GameLocation#hasTileAt} (GameLocation.js L840-841).
   */
  setUpRandom() {
    const tile = this._tile; // L336: `Vector2 tileLocation = Tile`
    const uniqueId = this._location?.uniqueIdForThisGame ?? 0; // L337: `Game1.uniqueIDForThisGame` (unported global)
    const daysPlayed = this._location?.daysPlayed ?? 0; // L337: `Game1.stats.DaysPlayed` (unported global)
    const r = createRandomFromSeeds(uniqueId, daysPlayed / 28.0, tile.x * 7.0, tile.y * 11.0); // L337
    const front = this._location?.hasTileAt?.(tile.x | 0, tile.y | 0, 'Front') ?? false; // L338: `Location?.hasTileAt(X, Y, "Front") ?? false`
    for (let i = 0; i < 4; i++) {
      this._whichWeed[i] = r.Next(3); // L341: `r.Next(3)`
      this._offset1[i] = r.NextMin(-2, 3); // L342: `r.Next(-2, 3)` — max-exclusive
      this._offset2[i] = r.NextMin(-2, 3) + (front ? -7 : 0); // L343
      this._offset3[i] = r.NextMin(-2, 3); // L344
      this._offset4[i] = r.NextMin(-2, 3) + (front ? -7 : 0); // L345
      this._flip[i] = r.NextBool(); // L346: `RandomExtensions.NextBool()`
      this._shakeRandom[i] = r.NextDouble(); // L347
    }
  }

  /**
   * `Grass.seasonUpdate(bool)` (Grass.cs L352-363), called by {@link GameLocation#seasonUpdate}
   * (GameLocation.js L2356-2363) with `onLoad`; answering `true` removes the feature. The
   * winter-survival arm (L356-358) removes spring/blue grass outdoors in winter when the map
   * property `AllowGrassSurviveInWinter` reads as a value starting with "f" (i.e. "false" — the
   * property's absence keeps the grass): every reading duck-types neutral on the demo's farm, so
   * the arm can never fire and the method answers `false` after the sprite-offset refresh.
   * @param {boolean} onLoad
   * @returns {boolean} `false` always on the demo (L362)
   */
  seasonUpdate(onLoad) {
    if (this.grassType === SPRING_GRASS || this.grassType === BLUE_GRASS) {
      // L356: `Location.IsOutdoors && Location.IsWinterHere() && Location.HasMapPropertyWithValue("AllowGrassSurviveInWinter")
      //   && Location.getMapProperty("AllowGrassSurviveInWinter").StartsWithIgnoreCase("f") && !onLoad`
      const outdoors = this._location?.isOutdoors === true;
      const winter = this._location?.getSeason?.() === SEASON.WINTER; // L356: `IsWinterHere()` duck-typed
      const allowed = this._location?.hasMapPropertyWithValue?.('AllowGrassSurviveInWinter') === true; // unported → neutral
      const startsWithF =
        typeof this._location?.getMapProperty?.('AllowGrassSurviveInWinter') === 'string' &&
        this._location.getMapProperty('AllowGrassSurviveInWinter').toLowerCase().startsWith('f'); // unported → neutral
      if (outdoors && winter && allowed && startsWithF && onLoad !== true) {
        return true; // L358: the feature is removed
      }
      this.loadSprite(); // L360: refresh the sprite offset for the new season
    }
    return false; // L362
  }

  // -------------------------------------------------------------------------
  // Tool actions — Grass.cs L365-398 (`performToolAction`) and L455-516
  // (`TryDropItemsOnCut`). Phase 13 ports `MeleeWeapon` (`tools/MeleeWeapon.js`), but the
  // demo sword is a `defenseSword` (type 3) that never raises `isOnSpecial`, so the cut paths stay test-only.
  // -------------------------------------------------------------------------

  /**
   * `Grass.performToolAction(Tool, int, Vector2)` (Grass.cs L365-398): the cut. A MeleeWeapon of
   * type ≠ 2 (or any explosion) cuts `numberOfWeedsToDestroy` weeds and answers whether the tile
   * is now empty (the return of {@link Grass#tryDropItemsOnCut}); anything else answers `false`
   * (L397). The two sound calls (L373-377, `daggerswipe`/`swordswipe`) are audio — stripped; the
   * `createDestroySprites` (L394) is visual — stripped.
   * @param {Object|null} tool @param {number} [explosion=0] @param {{ x: number, y: number }} tileLocation
   * @returns {boolean} `true` when the tile is fully cut (L395 → L513)
   */
  performToolAction(tool, explosion = 0, tileLocation) {
    const location = this._location; // L367: `Location ?? Game1.currentLocation` — `currentLocation` unported; grass under a tool always carries its location
    const weapon = isKindOf(tool, 'MeleeWeapon') ? tool : null; // L368: `MeleeWeapon weapon = t as MeleeWeapon`
    if ((weapon != null && (weapon.type?.value ?? weapon.type ?? 0) !== 2) || explosion > 0) {
      // L369: `(weapon != null && weapon.type.Value != 2) || explosion > 0`
      // L371-378: the `type != 1` sound choice (`daggerswipe` vs `swordswipe`) — audio, stripped.
      // L379: `shake(PI * 3 / 32, PI / 40, Game1.random.NextBool())`
      this.shake((Math.PI * 3) / 32, Math.PI / 40, grassRandom.NextBool()); // L379
      // L380: `numberOfWeedsToDestroy = explosion <= 0 ? 1 : Math.Max(1, explosion + 2 - Game1.recentMultiplayerRandom.Next(2))`
      // `recentMultiplayerRandom` is unported (Debris.js L106 keeps a private stand-in for its own
      // rolls); the explosion arm is unreachable in the demo (`explosion` is always ≤ 0), so the
      // stand-in is cited rather than imported.
      let numberOfWeedsToDestroy =
        explosion <= 0 ? 1 : Math.max(1, explosion + 2 - grassRandom.Next(2)); // L380
      if (weapon != null && tool.itemId === '53') {
        numberOfWeedsToDestroy = 2; // L381-384: `t.ItemId == "53"` — the scythe (Tool.js has no `itemId`; duck-typed)
      } else if (weapon != null && tool.itemId === '66') {
        numberOfWeedsToDestroy = 4; // L385-388: `t.ItemId == "66"` — the golden scythe
      }
      if (this.grassType === COBWEB && grassRandom.NextBool()) {
        numberOfWeedsToDestroy = 0; // L389-392: cobwebs survive the roll
      }
      this.numberOfWeeds -= numberOfWeedsToDestroy; // L393 — unconditional, can go negative (Q-128)
      // L394: `createDestroySprites(location, tileLocation)` — visual, stripped per Rule 6
      return this.tryDropItemsOnCut(tool); // L395
    }
    return false; // L397
  }

  /**
   * `Grass.TryDropItemsOnCut(Tool, bool)` (Grass.cs L455-516, ported lowerCamelCase per Rule 2):
   * the cut's drops, only when the
   * tile is now empty (L459). Non-spring/non-blue types roll an occasional Ancient Seed (0.5%),
   * coal (1%) or sap (2%) through the location's debris hooks (L461-476); spring and blue grass
   * with a scythe roll hay (L477-512). Both RNG arms are `Utility.CreateRandom` over the
   * location's stand-in fields, singleplayer-only (`Game1.IsMultiplayer` collapses, L463/L480).
   *
   * The sap arm's `Next(2, 4)` draw (L474) feeds `createObjectDebris`'s `whichPlayer` argument
   * (Game1.cs L10871: `GetPlayer(whichPlayer) ?? player`) — the player registry is unported and
   * the fallback is always the local player, so the draw is unobservable and skipped, like the
   * sound-only rolls; the scatter origin duck-types to the location's player. The hay arm's
   * silo/HUD/sprite outputs (L497-510) are duck-typed/stripped per the module header — a location
   * without a silo stores nothing, exactly the source's "silo full" path.
   * @param {Object|null} tool the cutting tool
   * @param {boolean} [addAnimation=true] whether to show the cut animations (visual; ignored)
   * @returns {boolean} `true` when the tile is empty (L513), `false` when weeds remain (L515)
   */
  tryDropItemsOnCut(tool, addAnimation = true) {
    const tile = this._tile; // L457: `Vector2 tileLocation = Tile`
    const location = this._location; // L458: `GameLocation location = Location`
    if (this.numberOfWeeds <= 0) {
      if (this.grassType !== SPRING_GRASS && this.grassType !== BLUE_GRASS) {
        // L461-476: the cave/frost/lava/cobweb drop table (Q-130 — seed-folded, three sequential draws).
        // L463: `Utility.CreateRandom(uniqueID, X * 1000.0, Y * 11.0, CurrentMineLevel, timesReachedMineBottom)`
        // — singleplayer twin (the `IsMultiplayer` arm collapses); the mine-level and mine-bottom
        // readings duck-type neutral (MineShaft.js L178 / L1161 precedents).
        const uniqueId = location?.uniqueIdForThisGame ?? 0;
        const mineLevel = location?.mineLevel ?? 0; // L463: `Game1.CurrentMineLevel` (unported global)
        const timesReachedMineBottom = location?.player?.timesReachedMineBottom ?? 0; // L463: `Game1.player.timesReachedMineBottom`
        const grassRandom2 = createRandomFromSeeds(uniqueId, tile.x * 1000.0, tile.y * 11.0, mineLevel, timesReachedMineBottom); // L463
        const who = location?.player ?? null; // L466/L474: the scatter origin — `GetPlayer(whichPlayer) ?? player` collapses to the local player
        if (grassRandom2.NextDouble() < 0.005) {
          location?.spawnObjectDebris?.('(O)114', tile.x | 0, tile.y | 0, who, 1); // L466: `createObjectDebris("(O)114", X, Y, -1, 0, 1f, location)` — Ancient Seed
        } else if (grassRandom2.NextDouble() < 0.01) {
          location?.spawnResourceDebris?.(DEBRIS_RESOURCE.COAL, tile.x | 0, tile.y | 0, who, grassRandom2.NextMin(1, 2)); // L470: `createDebris(4, X, Y, Next(1, 2), location)` — coal (`DEBRIS_RESOURCE.COAL`, Debris.js L77); `Next(1, 2)` is max-exclusive so it always yields 1 — `NextMin(1, 2)` is that range
        } else if (grassRandom2.NextDouble() < 0.02) {
          location?.spawnObjectDebris?.('(O)92', tile.x | 0, tile.y | 0, who, 1); // L474: `createObjectDebris("(O)92", X, Y, …, location)` — sap; the `Next(2, 4)` whichPlayer draw skipped (unobservable, see the method note)
        }
      } else if (tool != null && tool.isScythe?.() === true) {
        // L477-512: the scythe hay roll on spring/blue grass.
        const player = tool.getLastFarmerToUse?.() ?? tool?.lastUser ?? location?.player ?? null; // L479: `tool.getLastFarmerToUse() ?? Game1.player` — Tool.js L142-143 storage, Tree.js L1184 precedent
        // L480: `Utility.CreateRandom(uniqueID, X * 1000.0, Y * 11.0)` — singleplayer twin
        const uniqueId = location?.uniqueIdForThisGame ?? 0;
        const random = createRandomFromSeeds(uniqueId, tile.x * 1000.0, tile.y * 11.0); // L480
        let chance;
        if (tool.itemId === '66') {
          chance = 1.0; // L482-485: `tool.ItemId == "66"` — the golden scythe always yields
        } else {
          chance = tool.itemId === '53' ? 0.75 : 0.5; // L488: `(tool.ItemId == "53") ? 0.75 : 0.5`
        }
        if (player?.currentLocation?.getSeason?.() === SEASON.WINTER) {
          chance *= 0.33; // L490-493: `player.currentLocation.IsWinterHere()` → `chance *= 0.33`
        }
        if (random.NextDouble() < chance) {
          const num = this.grassType !== BLUE_GRASS ? 1 : 2; // L496: blue grass carries two
          // L497: `GameLocation.StoreHayInAnySilo(num, Location) == 0` — the static global-silo
          // walk (GameLocation.cs L16538-16566) is unported; duck-typed through the location's
          // `tryToAddHay` (GameLocation.cs L16571-16576: the count it could NOT store). A location
          // without a silo stores nothing — the source's "silo full" path — so `stored` stays at
          // `num` and the HUD-message arm (L499-510, display-only) does not run.
          const stored = location?.tryToAddHay?.(num) ?? num; // L497 bridge
          if (stored === 0) {
            // L499-508: the hay sprite — visual, stripped (its `Game1.random` rolls L502-506 feed
            // it only). L509: the HUD message — display-only, stripped per Rule 6.
          }
        }
      }
      return true; // L513: the tile is empty
    }
    return false; // L515: weeds remain
  }
}

// Stripped per Rule 6 (sprite/audio state, with the source lines):
//   - `PlayGrassSound()` (L95-103) + the static `grassSound` field (L37) — audio.
//   - `textureName()` (L105-108) + the `texture` Lazy (L59) — sprite loading.
//   - `initNetFields()` (L89-93) — netcode registration.
//   - `createDestroySprites()` (L400-450) — the cut's particle burst, including its
//     `Game1.random` rolls (L449).
//   - `drawInMenu()` (L518-526) and `draw()` (L528-536) — the blade rendering; the shell paints
//     the blades procedurally off `_whichWeed`/`_offset*`/`_flip`/`_shakeRandom`/`shakeRotation`.
