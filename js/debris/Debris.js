/**
 * Debris.js — Phase 11.5: the physical debris system, from `Source Code/StardewValley/Debris.cs`
 * (1,000+ lines; this file ports the headless surface: the type enum, the item/resource initialisers,
 * the chunk scatter, the magnetic pickup radius, collection, and the full `updateChunks` physics).
 *
 * A `Debris` is one dropped *thing*: it owns the `itemId`/`item` it carries and the {@link Chunk} list
 * that flies, bounces, and hands the item to the farmer. `GameLocation.breakStone` (ported in
 * `GameLocation.js`) creates them through {@link GameLocation#spawnObjectDebris}, which stands in for
 * `Game1.createObjectDebris` (Game1.cs L10865-10902) — the origin contract is the source's:
 * `(xTile * 64 + 32, yTile * 64 + 32)` (L10868, L10874, L10888), with the player's standing position as
 * the scatter reference (L10868: `forPlayer.getStandingPosition()`).
 *
 * ## Boundary
 *
 * Ported, with the source line of every method:
 *   - **The enum** `DebrisType` (L14-25) — exported as {@link DEBRIS_TYPE};
 *   - **Constants** (L27-53, L114): the resource-debris ids, `timesToBounce`, `gravity`,
 *     `timeToWaitBeforeRemoval`, `marginForChunkPickup`, `timeBeforeReturnToDroppingPlayer`;
 *   - **State**: `chunks` (L73), `chunkType` (L75), `itemQuality` (L79, L128-138),
 *     `timeSinceDoneBouncing` (L85), `chunksMoveTowardPlayer` (L89, L164-174), `DroppedByPlayerID`
 *     (L91), `movingUp` (L93), `floppingFish`/`isFishable` (L95, L97 — kept as always-false: fish are
 *     unported), `movingFinalYLevel` (L99), `debrisType` (L101), `isSinking` (L104),
 *     `timeBeforeReturnToDroppingPlayer` (L114), `itemId` (L120), `item` (L122, L188-198),
 *     `player` (L126), `chunkFinalYLevel`/`chunkFinalYTarget` (L140-162);
 *   - **The constructors' logic** as three factories: {@link Debris#fromItemId} (L263-268),
 *     {@link Debris#fromResourceType} (L239-244) and {@link Debris#fromItem} (L348-355);
 *   - {@link Debris#initializeItem} (L270-295), {@link Debris#initializeResource} (L297-345),
 *     {@link Debris#initializeChunks} (L515-570), {@link Debris#approximatePosition} (L572-580),
 *     {@link Debris#playerInRange} (L582-595), {@link Debris#findBestPlayer} (L597-619),
 *     {@link Debris#shouldControlThis} (L621-628), {@link Debris#isEssentialItem} (L462-473),
 *     {@link Debris#collect} (L475-496) and {@link Debris#updateChunks} (L630-911).
 *
 * Not ported (boundary):
 *   - **Netcode** — every `NetX` field is a plain field; `player` is a direct farmer reference instead
 *     of a `NetFarmerRef` (L126);
 *   - **`ItemRegistry`** (L277, L293, L491) — unported. The headless contract: the spawner supplies a
 *     ready-made `Item` (the shell's `location.createDebrisItem` hook), exactly like the source's
 *     `Debris(Item item, …)` constructors (L348-355) and the early-return at L278-281;
 *   - **Rendering** — the Debris-level `scale` (L87), `chunksColor` (L110), the sprite fields on
 *     `Chunk`, `Debris.draw`, the GoldCoin sparkle (L716-724, `TemporaryAnimatedSprite` unported);
 *     `Chunk.scale` (Chunk.cs L72-82) and `nonSpriteChunkColor` (L108) joined the port in Phase 13 —
 *     the damage-number debris ({@link Debris#fromNumber} / {@link Debris#fromLetters}) is the first
 *     consumer;
 *   - **Multiplayer** — `DroppedByPlayerID` stays null, so the id gates at L608/L611/L695 never fire
 *     (single-player port); `Game1.player` (L678) is answered by `farmer.isLocalPlayer`, which is true
 *     for every ported farmer (Farmer.js L575);
 *   - **Water sinking** — `doesTileSinkDebris`/`sinkDebris` (L850-858, L864-875) are unported and the
 *     demo has no water tiles, so `isSinking` never becomes true; the `sinkTimer` field on `Chunk`
 *     (Chunk.cs L101) is carried but never decremented here;
 *   - **IslandNorth's bridge fix** (L834-837) — that location is unported;
 *   - **Fish flopping** — `floppingFish` stays false, so the 65-bounce / 0.6 / 0.9 arms (L815, L830,
 *     L839-843, L888) always take the non-fish side.
 *
 * @module
 */

import { Chunk } from './Chunk.js';

/**
 * `Debris.DebrisType` (Debris.cs L14-25). The shell's display categories (money/quest/stone badges)
 * are *not* members of this enum — `render/debrisPainters.js` maps the real values to its own badges.
 */
export const DEBRIS_TYPE = Object.freeze({
  CHUNKS: 0, // L17
  LETTERS: 1, // L18
  ARCHAEOLOGY: 3, // L19
  OBJECT: 4, // L20
  SPRITECHUNKS: 5, // L22
  RESOURCE: 6, // L23
  NUMBERS: 7, // L24
});

/**
 * The resource-debris ids (Debris.cs L27-45), passed to {@link Debris#fromResourceType} /
 * `Game1.createDebris` (Game1.cs L10674-10686). `stoneDebris` (14) is what the mine's rocks drop.
 */
export const DEBRIS_RESOURCE = Object.freeze({
  COPPER: 0, // L27: `copperDebris`
  IRON: 2, // L29: `ironDebris`
  COAL: 4, // L31: `coalDebris`
  GOLD: 6, // L33: `goldDebris`
  COINS: 8, // L35: `coinsDebris`
  IRIDIUM: 10, // L37: `iridiumDebris`
  WOOD: 12, // L39: `woodDebris`
  STONE: 14, // L41: `stoneDebris`
  BIG_STONE: 32, // L43: `bigStoneDebris`
  BIG_WOOD: 34, // L45: `bigWoodDebris`
});

/** `Debris.timesToBounce` (L47): the bounce budget before a chunk settles. */
export const TIMES_TO_BOUNCE = 2;

/** `Debris.gravity` (L49): px/frame² pulled off `yVelocity` while the chunk is still bouncing. */
export const GRAVITY = 0.4;

/** `Debris.timeToWaitBeforeRemoval` (L51): ms before a settled debris may be culled. */
export const TIME_TO_WAIT_BEFORE_REMOVAL = 600;

/** `Debris.marginForChunkPickup` (L53): the ±px window around the player's standing pixel that collects. */
export const MARGIN_FOR_CHUNK_PICKUP = 64;

/**
 * `Game1.recentMultiplayerRandom` (Game1.cs L817, `new Random()` at L2238): the global RNG
 * `InitializeChunks` rolls its scatter velocities with (L568). Unported as a global, so this module
 * keeps one stateful stand-in — mulberry32 seeded once from `Math.random`, with the same
 * max-exclusive `Next(min, max)` / `Next(max)` / `NextBool()` shape as `MineShaft.js`'s seeded copy
 * (MineShaft.js L167-210, `Utility.cs` L1206-1209).
 */
const globalRandom = (() => {
  let a = (Math.random() * 4294967296) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // [0, 1)
  };
  return {
    /** `System.Random.Next()` / `Next(int)` — max-exclusive. @param {number} [maxValue] */
    Next(maxValue) {
      if (maxValue === undefined) return Math.floor(next() * 2147483647);
      return Math.floor(next() * maxValue);
    },
    /** `System.Random.Next(int, int)` — [min, max), max exclusive. @param {number} min @param {number} max */
    NextMin(min, max) {
      return min + Math.floor(next() * (max - min));
    },
    /** `RandomExtensions.NextBool()` (RandomExtensions.cs L88-91): `NextDouble() < 0.5`. */
    NextBool() {
      return next() < 0.5;
    },
  };
})();

/**
 * `Debris` (Debris.cs L12-…): one dropped thing and its flying chunks.
 *
 * The source has fourteen constructors (L204, L233, L239, L247, L257, L263, L348, L358, L368, L382,
 * L394, L410, L426, L446); the demo's drop table reaches ten of them, and those collapse into the
 * base constructor (L204) plus the six factories below: {@link Debris#fromItemId} (L263-268, with
 * the single-chunk form L257-260 being `fromItemId` at `numberOfChunks = 1`),
 * {@link Debris#fromResourceType} (L239-244, likewise its single-chunk twin L233-236),
 * {@link Debris#fromChunks} (L247-254 — the cosmetic chip burst Phase 12's tree chops ride),
 * {@link Debris#fromItem} (L358-364; its L348-355 twin scatters toward the player's standing
 * position instead of a target) and Phase 13's combat pair {@link Debris#fromNumber} (L368-379) /
 * {@link Debris#fromLetters} (L382-391). The other four — the spriteSheet-chunk quartet
 * (L394, L410, L426, L446) — are unported: nothing in the demo drops sprite debris.
 */
export class Debris {
  constructor() {
    // L204-207: `public Debris() { InitNetFields(); }` — the field defaults below are the Netcode
    // defaults (`InitNetFields`, L209-230, only wires the net representation).
    this.chunks = []; // L73: `NetObjectShrinkList<Chunk> chunks`
    this.chunkType = 0; // L75: `NetInt chunkType` — NetInt defaults to 0
    this.itemQuality = 0; // L79/L128-138: `netItemQuality` behind the `itemQuality` property
    this.timeSinceDoneBouncing = 0; // L85: `public float timeSinceDoneBouncing`
    this.chunksMoveTowardPlayer = false; // L89/L164-174: `_chunksMoveTowardsPlayer` behind the property
    this.droppedByPlayerId = null; // L91: `NetLong DroppedByPlayerID` — multiplayer, stays null (boundary)
    this.movingUp = false; // L93: `private bool movingUp`
    this.floppingFish = false; // L95: `NetBool floppingFish` — fish unported, always false (boundary)
    this.isFishable = false; // L97: `public bool isFishable` — fish unported, always false (boundary)
    this.movingFinalYLevel = false; // L99: `public bool movingFinalYLevel`
    this.debrisType = DEBRIS_TYPE.CHUNKS; // L101: `NetEnum<DebrisType> debrisType = CHUNKS`
    this.isSinking = false; // L104: `NetBool isSinking` — water sinking unported (boundary)
    this.timeBeforeReturnToDroppingPlayer = 1200; // L114: `private int timeBeforeReturnToDroppingPlayer = 1200`
    this.itemId = null; // L120: `NetString itemId`
    this.item = null; // L122/L188-198: `netItem` behind the `item` property
    this.player = null; // L126: `NetFarmerRef player` — a direct farmer reference in this port
    this.chunkFinalYLevel = 0; // L140-150: `netChunkFinalYLevel` behind the property
    this.chunkFinalYTarget = 0; // L152-162: `netChunkFinalYTarget` behind the property
    this.debrisMessage = ''; // L106: `NetString debrisMessage = new NetString("")` — the LETTERS payload, kept plain
    this.nonSpriteChunkColor = { r: 255, g: 255, b: 255 }; // L108: `NetColor(Color.White)` — the `{ r, g, b }` port colour (MineShaft.js L295-297 precedent); `chunksColor` (L110) stays unported paint
    this.toHover = null; // L124: `public Character toHover` — the character the NUMBERS hover over (Farmer.cs L7434's damage number hovers the farmer)
    this.relativeXPosition = 0; // L71: `private float relativeXPosition` — the hover drift accumulator ({@link Debris#updateHoverPosition} L917)
  }

  // -------------------------------------------------------------- factories (the constructors)

  /**
   * The `Debris(string item_id, int numberOfChunks, Vector2 debrisOrigin, Vector2 playerPosition,
   * float velocityMultiplyer = 1f)` constructor (L263-268): `InitializeItem(item_id)` then
   * `InitializeChunks(...)` (L266-267).
   *
   * The `item` parameter is the headless stand-in for `ItemRegistry.Create` (L293): the source leaves
   * `item` null for object-type ids and builds it lazily inside `collect` (L491); this port has no
   * `ItemRegistry`, so the spawner (`GameLocation.spawnObjectDebris`) supplies the ready-made `Item`
   * and L278-281's early return keeps `initializeItem` from touching it.
   * @param {string} itemId qualified id, e.g. `"(O)390"`
   * @param {number} numberOfChunks
   * @param {{ x: number, y: number }} debrisOrigin tile centre in sim pixels (Game1.cs L10868: `x * 64 + 32, y * 64 + 32`)
   * @param {{ x: number, y: number }} playerPosition the scatter reference (`getStandingPosition`, Game1.cs L10868)
   * @param {number} [velocityMultiplier=1]
   * @param {object|null} [item=null] the ready-made item (the `ItemRegistry.Create` stand-in)
   * @param {{ NextMin(min: number, max: number): number, Next(max: number): number, NextBool(): boolean }} [random=globalRandom] the `Game1.random` stand-in for the chunk scatter (L267 → L568)
   * @returns {Debris}
   */
  static fromItemId(itemId, numberOfChunks, debrisOrigin, playerPosition, velocityMultiplier = 1, item = null, random = globalRandom) {
    const d = new Debris();
    d.item = item; // the L278-281 early-return contract: a pre-set item is left alone
    d.initializeItem(itemId); // L266
    d.initializeChunks(numberOfChunks, debrisOrigin, playerPosition, velocityMultiplier, random); // L267
    return d;
  }

  /**
   * The `Debris(int resource_type, int numberOfChunks, Vector2 debrisOrigin, Vector2 playerPosition,
   * float velocityMultiplyer = 1f)` constructor (L239-244): `InitializeResource(resource_type)` then
   * `InitializeChunks(...)` (L242-243). This is `Game1.createDebris` (Game1.cs L10679-10686) — the
   * route `MineShaft.checkStoneForItems`'s fallback and `breakStone`'s stone arm use.
   * @param {number} resourceType a {@link DEBRIS_RESOURCE} id (Debris.cs L27-45)
   * @param {number} numberOfChunks
   * @param {{ x: number, y: number }} debrisOrigin
   * @param {{ x: number, y: number }} playerPosition
   * @param {number} [velocityMultiplier=1]
   * @param {{ NextMin(min: number, max: number): number, Next(max: number): number, NextBool(): boolean }} [random=globalRandom] the `Game1.random` stand-in for the chunk scatter (L243 → L568)
   * @returns {Debris}
   */
  static fromResourceType(resourceType, numberOfChunks, debrisOrigin, playerPosition, velocityMultiplier = 1, random = globalRandom) {
    const d = new Debris();
    d.initializeResource(resourceType); // L242
    d.initializeChunks(numberOfChunks, debrisOrigin, playerPosition, velocityMultiplier, random); // L243
    return d;
  }

  /**
   * The cosmetic `Debris(int debrisType, int numberOfChunks, Vector2 debrisOrigin, Vector2
   * playerPosition, int groundLevel, Color? color = null)` constructor (L247-254): sets
   * `debrisType = CHUNKS` and `chunkType = debrisType` (L250-251), then `InitializeChunks(...)`
   * without a velocity multiplier (L253). This is the visual chip burst — tree chops, bush hits —
   * never collectible: the bare-itemId collect arm (Debris.js L532-540, source L491-494) resolves
   * `createItemFromId(null)` to null — chunks debris carries no `itemId` and the spawner wires no
   * seam — and `addItemToInventoryBool(null)` answers false (Farmer.js L970-971), so `collect`
   * rejects; `updateChunks` then removes the burst once the 600 ms magnet wait expires
   * (Debris.js L579-591, source L637-649: CHUNKS with `chunkType !== 8` return `true`), except for
   * the eight collectible chunk types (chunkType 8, coins, engages instead).
   *
   * Stripped per Rule 6: `chunksColor` (the `Color?` argument and the `getColorForDebris`
   * fallback, L252) is paint the headless port does not hold, and `groundLevel` is dead in the
   * ctor body — the parameter never reaches any field (L247-254 never reads it).
   * @param {number} chunkType the cosmetic chunk id (e.g. 12 = wood chips)
   * @param {number} numberOfChunks
   * @param {{ x: number, y: number }} debrisOrigin
   * @param {{ x: number, y: number }} playerPosition the scatter reference
   * @returns {Debris}
   */
  static fromChunks(chunkType, numberOfChunks, debrisOrigin, playerPosition) {
    const d = new Debris();
    d.chunkType = chunkType; // L251: `chunkType.Value = debrisType` — set BEFORE initializeChunks, which reflects across the origin when `chunkType !== -1` (L322-331)
    d.initializeChunks(numberOfChunks, debrisOrigin, playerPosition); // L253 — no velocity multiplier passed; the source default `velocityMultiplyer = 1f` (Debris.cs L515) applies
    return d;
  }

  /**
   * The `Debris(Item item, Vector2 debrisOrigin, Vector2 targetLocation)` constructor (L358-364):
   * `this.item = item`, `item.resetState()` (L362), `InitializeItem(item.QualifiedItemId)` (L363),
   * `InitializeChunks(1, debrisOrigin, targetLocation)` (L364). The single-item floating form used by
   * `Game1.createItemDebris` (Game1.cs L10719).
   * @param {object} item the dropped item
   * @param {{ x: number, y: number }} debrisOrigin
   * @param {{ x: number, y: number }} targetLocation the scatter reference
   * @returns {Debris}
   */
  static fromItem(item, debrisOrigin, targetLocation) {
    const d = new Debris();
    d.item = item; // L361
    item.resetState(); // L362 — Item.js L220 (an empty stub in the source too)
    d.initializeItem(item.qualifiedItemId); // L363
    d.initializeChunks(1, debrisOrigin, targetLocation); // L364
    return d;
  }

  /**
   * The `Debris(int number, Vector2 debrisOrigin, Color messageColor, float scale, Character
   * toHover)` constructor (L368-379): the damage-number debris. `chunkType` carries the number
   * (L371), the type is NUMBERS (L372), the colour is the message colour (L373), one chunk scatters
   * toward the player's position (L374), the chunk is scaled (L375), the hover target is recorded
   * (L376), the chunk gets a random sideways kick of `Next(-1, 2)` px/frame (L377: [-1, 2) =
   * {-1, 0, 1}) and the hover position is set immediately (L378).
   *
   * `Game1.player.Position` (L374) and `Game1.random` (L377) become parameters, the same seam the
   * other factories use for the scatter reference.
   * @param {number} number the damage value drawn (L371)
   * @param {{ x: number, y: number }} debrisOrigin
   * @param {{ r: number, g: number, b: number }} messageColor (L373)
   * @param {number} scale (L375)
   * @param {object|null} toHover the character the number hovers over (L376)
   * @param {{ x: number, y: number }} playerPosition the `Game1.player.Position` scatter reference (L374)
   * @param {{ NextMin(min: number, max: number): number }} [random=globalRandom] the `Game1.random` stand-in (L377)
   * @returns {Debris}
   */
  static fromNumber(number, debrisOrigin, messageColor, scale, toHover, playerPosition, random = globalRandom) {
    const d = new Debris();
    d.chunkType = number; // L371
    d.debrisType = DEBRIS_TYPE.NUMBERS; // L372
    // L373: `nonSpriteChunkColor.Value = messageColor` — C# `Color` is a struct, so this copies. The
    // copy matters: `updateHoverPosition` (L378 → L925-930) cycles the colour in place for numbers
    // hovering a non-farmer, and a shared frozen constant would both crash the write and corrupt the
    // constant for every later debris.
    d.nonSpriteChunkColor = { ...messageColor }; // L373 (value copy)
    d.initializeChunks(1, debrisOrigin, playerPosition, 1, random); // L374: `Game1.player.Position` — the parameter; the scatter reads the same `Game1.random` stand-in as L377
    d.chunks[0].scale = scale; // L375
    d.toHover = toHover; // L376
    d.chunks[0].xVelocity = random.NextMin(-1, 2); // L377: `Game1.random.Next(-1, 2)` — max-exclusive
    d.updateHoverPosition(d.chunks[0]); // L378
    return d;
  }

  /**
   * The `Debris(string message, int numberOfChunks, Vector2 debrisOrigin, Color messageColor,
   * float scale, float rotation)` constructor (L382-391): the letters debris — the miss popup
   * `GameLocation.damageMonster` paints over a monster that dodged the hit (GameLocation.cs
   * L4741-4744: the `Attack_Miss` string in `Color.LightGray`, scale 1, rotation 0). The message
   * rides `debrisMessage` (L386), one chunk per unit scatters toward the player's position (L388),
   * and the first chunk carries the rotation and scale (L389-390).
   * @param {string} message (L386)
   * @param {number} numberOfChunks (L388)
   * @param {{ x: number, y: number }} debrisOrigin
   * @param {{ r: number, g: number, b: number }} messageColor (L387)
   * @param {number} scale (L390)
   * @param {number} rotation (L389)
   * @param {{ x: number, y: number }} playerPosition the `Game1.player.Position` scatter reference (L388)
   * @param {{ NextMin(min: number, max: number): number, Next(max: number): number, NextBool(): boolean }} [random=globalRandom] the `Game1.random` stand-in for the chunk scatter (L388 → L568)
   * @returns {Debris}
   */
  static fromLetters(message, numberOfChunks, debrisOrigin, messageColor, scale, rotation, playerPosition, random = globalRandom) {
    const d = new Debris();
    d.debrisType = DEBRIS_TYPE.LETTERS; // L385
    d.debrisMessage = message; // L386
    d.nonSpriteChunkColor = { ...messageColor }; // L387 (value copy, as in {@link Debris.fromNumber})
    d.initializeChunks(numberOfChunks, debrisOrigin, playerPosition, 1, random); // L388: `Game1.player.Position` — the parameter; the scatter reads the same `Game1.random` stand-in
    d.chunks[0].rotation = rotation; // L389
    d.chunks[0].scale = scale; // L390
    return d;
  }

  // -------------------------------------------------------------- initialisers

  /**
   * `InitializeItem(string item_id)` (L270-295). The CHUNKS→OBJECT promotion (L272-275) is what makes
   * `createObjectDebris` debris magnetically collectable after the 600 ms wait (L653-655); the
   * `ParsedItemData` reads (L277-290: flopping fish, fishable, archaeology promotion) need
   * `ItemRegistry` and are unported — the spawner supplies the item instead (boundary).
   * @param {string} itemId
   */
  initializeItem(itemId) {
    if (this.debrisType === DEBRIS_TYPE.CHUNKS) {
      this.debrisType = DEBRIS_TYPE.OBJECT; // L272-275
    }
    this.itemId = itemId; // L276
    if (this.item != null) {
      return; // L278-281: a pre-set item is left alone — the headless contract (boundary note above)
    }
    // L277-294: `ItemRegistry.GetData` / the HasTypeObject branch (floppingFish L284, isFishable L285,
    // the Arch promotion L286-289) and `ItemRegistry.Create` (L293) are unported. Every debris this
    // port spawns carries its item from the spawner, so the null-item path never runs here.
  }

  /**
   * `InitializeResource(int item_id)` (L297-345): the resource-id → qualified-id table. The switch
   * maps both the raw debris id and its `(O)3xx` object id to the same qualified id and promotes the
   * type to RESOURCE (L305, L310, L315, L320, L325, L330, L335); the default arm keeps the raw id
   * (L338). Then `InitializeItem` runs when an id was set (L341-344).
   * @param {number} itemId a {@link DEBRIS_RESOURCE} id
   */
  initializeResource(itemId) {
    this.debrisType = DEBRIS_TYPE.OBJECT; // L299
    switch (itemId) {
      case 0:
      case 378:
        this.itemId = '(O)378'; // L304
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L305
        break;
      case 2:
      case 380:
        this.itemId = '(O)380'; // L309
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L310
        break;
      case 6:
      case 384:
        this.itemId = '(O)384'; // L314
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L315
        break;
      case 10:
      case 386:
        this.itemId = '(O)386'; // L319
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L320
        break;
      case 12:
      case 388:
        this.itemId = '(O)388'; // L324
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L325
        break;
      case 14:
      case 390:
        this.itemId = '(O)390'; // L329
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L330
        break;
      case 4:
      case 382:
        this.itemId = '(O)382'; // L334
        this.debrisType = DEBRIS_TYPE.RESOURCE; // L335
        break;
      default:
        this.itemId = '(O)' + itemId; // L338
        break;
    }
    if (this.itemId != null) {
      this.initializeItem(this.itemId); // L341-344
    }
  }

  /**
   * `InitializeChunks(int numberOfChunks, Vector2 debrisOrigin, Vector2 playerPosition, float
   * velocityMultiplyer = 1f)` (L515-570): the scatter. Three velocity branches by the player's height
   * relative to the origin (L525-559), the origin pulled back by 32 px on both axes (L560-561), the
   * velocities scaled by the multiplier (L562-565) and divided by 40 into px/frame (L568), and one
   * chunk per unit with a `Next(0, 2)` random offset (L568).
   *
   * The source rolls from `Game1.recentMultiplayerRandom` (L568); this port takes the same duck-typed
   * shape (`NextMin`/`Next`/`NextBool`) and defaults to the module's global stand-in (see
   * {@link globalRandom} above). `playerPosition` is mutated at L519 (`playerPosition -= …`), so the
   * port copies it first to keep the caller's vector intact — an observably identical scatter.
   * @param {number} numberOfChunks
   * @param {{ x: number, y: number }} debrisOrigin tile centre in sim pixels
   * @param {{ x: number, y: number }} playerPosition
   * @param {number} [velocityMultiplier=1]
   * @param {{ NextMin(min: number, max: number): number, Next(max: number): number, NextBool(): boolean }} [random]
   */
  initializeChunks(numberOfChunks, debrisOrigin, playerPosition, velocityMultiplier = 1, random = globalRandom) {
    // L517-520: `if (itemId != null || chunkType != -1) playerPosition -= (playerPosition - debrisOrigin) * 2f;`
    // — reflect the player across the origin so chunks fly away from them. Copied because the source
    // mutates its vector in place and the port's callers share theirs.
    let playerPos = { x: playerPosition.x, y: playerPosition.y };
    if (this.itemId != null || this.chunkType !== -1) {
      playerPos = {
        x: playerPos.x - (playerPos.x - debrisOrigin.x) * 2, // L519
        y: playerPos.y - (playerPos.y - debrisOrigin.y) * 2,
      };
    }
    let minXVelocity;
    let maxXVelocity;
    let minYVelocity;
    let maxYVelocity;
    if (playerPos.y >= debrisOrigin.y - 32 && playerPos.y <= debrisOrigin.y + 32) {
      // L525-540: the player is level with the origin — chunks fly sideways away from them.
      this.chunkFinalYLevel = Math.trunc(debrisOrigin.y) - 32; // L527
      minYVelocity = 250; // L528
      maxYVelocity = 300; // L529
      if (playerPos.x < debrisOrigin.x) {
        minXVelocity = 20; // L532
        maxXVelocity = 110; // L533
      } else {
        minXVelocity = -110; // L537
        maxXVelocity = -20; // L538
      }
    } else if (playerPos.y < debrisOrigin.y - 32) {
      // L541-548: the player is above — chunks are thrown up-ish and fall past.
      this.chunkFinalYLevel = Math.trunc(debrisOrigin.y) + Math.trunc(32 * velocityMultiplier); // L543
      minYVelocity = 180; // L544
      maxYVelocity = 230; // L545
      minXVelocity = -50; // L546
      maxXVelocity = 50; // L547
    } else {
      // L549-559: the player is below — the chunks rise toward a target level first.
      this.movingFinalYLevel = true; // L551
      this.chunkFinalYLevel = Math.trunc(debrisOrigin.y) - 1; // L552
      this.chunkFinalYTarget = Math.trunc(debrisOrigin.y) - Math.trunc(96 * velocityMultiplier); // L553
      this.movingUp = true; // L554
      minYVelocity = 350; // L555
      maxYVelocity = 400; // L556
      minXVelocity = -50; // L557
      maxXVelocity = 50; // L558
    }
    const origin = { x: debrisOrigin.x - 32, y: debrisOrigin.y - 32 }; // L560-561
    minXVelocity = Math.trunc(minXVelocity * velocityMultiplier); // L562
    maxXVelocity = Math.trunc(maxXVelocity * velocityMultiplier); // L563
    minYVelocity = Math.trunc(minYVelocity * velocityMultiplier); // L564
    maxYVelocity = Math.trunc(maxYVelocity * velocityMultiplier); // L565
    for (let i = 0; i < numberOfChunks; i++) {
      // L568: `new Chunk(debrisOrigin, random.Next(minX, maxX) / 40f, random.Next(minY, maxY) / 40f,
      // random.Next(0, 2))` — velocities in px/frame, offset keeps the chunks out of lockstep.
      const chunk = new Chunk(
        origin.x,
        origin.y,
        random.NextMin(minXVelocity, maxXVelocity) / 40,
        random.NextMin(minYVelocity, maxYVelocity) / 40,
      );
      chunk.randomOffset = random.Next(2); // L568: `Next(0, 2)`
      this.chunks.push(chunk);
    }
  }

  // -------------------------------------------------------------- queries

  /**
   * `approximatePosition()` (L572-580): the mean of the chunk positions.
   * @returns {{ x: number, y: number }}
   */
  approximatePosition() {
    // L574-579: `total += chunk.position` over all chunks, then `/ Count`.
    let totalX = 0;
    let totalY = 0;
    for (const chunk of this.chunks) {
      totalX += chunk.X;
      totalY += chunk.Y;
    }
    return { x: totalX / this.chunks.length, y: totalY / this.chunks.length }; // L579
  }

  /**
   * `playerInRange(Vector2 position, Farmer farmer)` (L582-595): essential items are always in range;
   * otherwise the farmer's *applied* magnetic radius (Farmer.cs L4150-4152: `Math.Max(128, MagneticRadius)`)
   * gates a ±window around the chunk's centre (the `+32` recovers the centre from the top-left-ish
   * chunk position) against the farmer's standing pixel.
   * @param {{ x: number, y: number }} position
   * @param {object} farmer
   * @returns {boolean}
   */
  playerInRange(position, farmer) {
    if (this.isEssentialItem()) {
      return true; // L584-587
    }
    const appliedMagneticRadius = farmer.getAppliedMagneticRadius(); // L588 (Farmer.cs L4150-4152)
    const playerPixel = farmer.standingPixel; // L589 (Character.js L295-297)
    if (Math.abs(position.x + 32 - playerPixel.x) <= appliedMagneticRadius) {
      // L590
      return Math.abs(position.y + 32 - playerPixel.y) <= appliedMagneticRadius; // L592
    }
    return false; // L594
  }

  /**
   * `findBestPlayer(GameLocation location)` (L597-619): the nearest in-range farmer. The
   * `IsTemporary` early-out (L599-602) and the `UniqueMultiplayerID` gates (L608, L611) are
   * multiplayer machinery this port does not carry (`DroppedByPlayerID` stays null, every farmer is
   * local), so the loop reduces to "nearest farmer within the magnetic radius" — the same answer the
   * source gives in single player. The `farmers` alias (ruleset/index.js L71) leaks monsters into the
   * collection, so the loop filters via the port's farmer duck type first — the same test
   * `updateHoverPosition` runs at L917 (and the Monster.js L92 local copy); importing Farmer here
   * would invert the dependency.
   * @param {object} location
   * @returns {object|null}
   */
  findBestPlayer(location) {
    const position = this.approximatePosition(); // L603
    let bestDistance = Infinity; // L604: `float.MaxValue`
    let bestFarmer = null; // L605
    for (const farmer of location.farmers ?? []) {
      // L606-608: the id gate never fires here (boundary note above); the range test is L608's second clause.
      if (farmer.isFarmer !== true && typeof farmer.pollInput !== 'function') {
        // the `farmers`-alias filter — a monster in the collection is not a pickup target
        continue;
      }
      if (!this.playerInRange(position, farmer)) {
        continue;
      }
      const distance =
        (farmer.position.x - position.x) ** 2 + (farmer.position.y - position.y) ** 2; // L610: LengthSquared
      if (distance < bestDistance) {
        // L611-615
        bestFarmer = farmer;
        bestDistance = distance;
      }
    }
    return bestFarmer; // L618
  }

  /**
   * `shouldControlThis(GameLocation location)` (L621-628): in the source, a non-master client only
   * controls temporary locations. This port is single-player — `Game1.IsMasterGame` is effectively
   * always true — so the answer is always `true`.
   * @param {object} _location
   * @returns {boolean}
   */
  shouldControlThis(_location) {
    return true; // L627: `return true` (the master-game arm; L623-626 is the multiplayer arm)
  }

  /**
   * `isEssentialItem()` (L462-473): the `(O)73` (something untrashable — the 73 is a special item) and
   * the `!canBeTrashed()` arms. Essential debris ignores the magnetic radius and the drop-owner delay.
   * @returns {boolean}
   */
  isEssentialItem() {
    if (this.itemId === '(O)73' || this.item?.qualifiedItemId === '(O)73') {
      return true; // L464-467
    }
    if (this.item != null && !this.item.canBeTrashed()) {
      return true; // L468-470 (Item.js L263: `canBeTrashed`)
    }
    return false; // L472
  }

  // -------------------------------------------------------------- collection

  /**
   * `collect(Farmer farmer, Chunk chunk = null)` (L475-496): hand the carried item to the farmer. The
   * item branch (L481-490) is the one this port uses — every debris carries a ready-made `Item` (the
   * `ItemRegistry.Create` stand-in, see {@link Debris#fromItemId}); the item is detached *before* the
   * add and restored when the inventory rejects it (L485-488), so a full inventory leaves the chunk
   * flying. The archaeology arm (L477-480, `Game1.farmerFindsArtifact`) is unported and unreachable
   * here: no archaeology debris is spawned. The bare-`itemId` arm (L491-494) runs for resource debris
   * (which spawns with no item) once the location wires the {@link Debris#createItemFromId} seam —
   * `GameLocation.spawnResourceDebris` does exactly that when the shell's `createDebrisItem` hook is
   * present; object debris always carries its item from the spawner instead.
   * @param {object} farmer
   * @param {Chunk|null} [chunk=null]
   * @returns {boolean} whether the collection succeeded
   */
  collect(farmer, chunk = null) {
    if (this.debrisType === DEBRIS_TYPE.ARCHAEOLOGY) {
      // L477-480: `Game1.farmerFindsArtifact(itemId)` — unported; no archaeology debris exists here.
    } else if (this.item != null) {
      const tmpItem = this.item; // L483
      this.item = null; // L484: detach first — a rejected add must be able to restore it
      if (!farmer.addItemToInventoryBool(tmpItem)) {
        // L485: Farmer.js L862-889
        this.item = tmpItem; // L487: restore on rejection
        return false; // L488
      }
    } else if (
      (this.debrisType !== DEBRIS_TYPE.CHUNKS || this.chunkType !== 8) &&
      !farmer.addItemToInventoryBool(this.createItemFromId(this.itemId, 1, this.itemQuality))
    ) {
      // L491-494: the bare-itemId arm. `ItemRegistry.Create` is unported; {@link Debris#createItemFromId}
      // is the seam the shell fills — `GameLocation.spawnResourceDebris` wires it to the location's
      // `createDebrisItem` hook, so a hooked location collects resource debris through this arm; an
      // unhooked one leaves the seam null and the add rejects (L493).
      return false; // L493
    }
    return true; // L495
  }

  /**
   * The `ItemRegistry.Create(string, int, int)` stand-in seam (L491, L293). Unassigned on the base
   * class; `GameLocation.spawnResourceDebris` assigns it (to the location's `createDebrisItem` hook)
   * so the bare-itemId collect arm can build resource debris' item at collect time.
   * @param {string} _itemId @param {number} _stack @param {number} _quality
   * @returns {object|null}
   */
  createItemFromId(_itemId, _stack, _quality) {
    return null; // the seam: no ItemRegistry in this port (boundary note above)
  }

  // -------------------------------------------------------------- physics

  /**
   * `updateChunks(GameTime time, GameLocation location)` (L630-911): one frame of the debris. Returns
   * `true` when the debris is done (all chunks gone) and the owner should remove it — the caller is
   * `GameLocation` L4153's `debris.RemoveWhere((d) => d.updateChunks(time, this))`.
   *
   * `deltaMs` is the frame's elapsed milliseconds (the source reads `time.ElapsedGameTime.Milliseconds`
   * at L636/L674 and `TotalMilliseconds` at L674); the per-frame velocity integration (L777-778,
   * L804-805) is frame-counted in the source too, so it is applied per call here.
   * @param {number} deltaMs elapsed milliseconds this frame
   * @param {object} location the owning location
   * @returns {boolean} true when the debris should be removed
   */
  updateChunks(deltaMs, location) {
    if (this.chunks.length === 0) {
      return true; // L632-635
    }
    this.timeSinceDoneBouncing += deltaMs; // L636
    // L637-659: the magnetism wait. 2500 ms for flopping fish (never here), 1800 for sprite chunks /
    // numbers, 600 for everything else — then the type switch decides whether the chunks start moving
    // toward the player. LETTERS/SPRITECHUNKS/NUMBERS end the debris here (L641-644); CHUNKS only when
    // the chunk type is 8 (coins, L645-651); ARCHAEOLOGY/OBJECT/RESOURCE always engage (L652-656).
    if (
      this.timeSinceDoneBouncing >=
      (this.floppingFish ? 2500 : this.debrisType === DEBRIS_TYPE.SPRITECHUNKS || this.debrisType === DEBRIS_TYPE.NUMBERS ? 1800 : TIME_TO_WAIT_BEFORE_REMOVAL)
    ) {
      switch (this.debrisType) {
        case DEBRIS_TYPE.LETTERS:
        case DEBRIS_TYPE.SPRITECHUNKS:
        case DEBRIS_TYPE.NUMBERS:
          return true; // L641-644
        case DEBRIS_TYPE.CHUNKS:
          if (this.chunkType !== 8) {
            return true; // L646-649
          }
          this.chunksMoveTowardPlayer = true; // L650
          break;
        case DEBRIS_TYPE.ARCHAEOLOGY:
        case DEBRIS_TYPE.OBJECT:
        case DEBRIS_TYPE.RESOURCE:
          this.chunksMoveTowardPlayer = true; // L655
          break;
      }
      this.timeSinceDoneBouncing = 0; // L658
    }
    if ((location.farmers?.length ?? 0) === 0) {
      // L660-663: `!location.farmers.Any() && !location.IsTemporary` — IsTemporary is unported and
      // false here, so an empty farmer list simply ends the frame.
      return false;
    }
    const position = this.approximatePosition(); // L664
    let farmer = this.player; // L665: `Farmer farmer = player.Value`
    if (this.isEssentialItem() && this.shouldControlThis(location) && farmer == null) {
      farmer = this.findBestPlayer(location); // L666-669
    }
    if (this.chunksMoveTowardPlayer) {
      if (this.timeBeforeReturnToDroppingPlayer > 0) {
        this.timeBeforeReturnToDroppingPlayer -= Math.trunc(deltaMs); // L672-675
      }
      if (!this.isEssentialItem()) {
        // L676-699: keep the engaged farmer honest. `Game1.player` (L678) is answered by
        // `isLocalPlayer` — true for every ported farmer (Farmer.js L575), so the arm reads the same.
        if (this.player != null && this.player.isLocalPlayer && !this.playerInRange(position, this.player)) {
          this.player = null; // L680
          farmer = null; // L681
        }
        if (this.shouldControlThis(location)) {
          if (this.player != null && this.player.currentLocation !== location) {
            this.player = null; // L687 (Character.js L411: `currentLocation`)
            farmer = null; // L688
          }
          if (farmer == null) {
            farmer = this.findBestPlayer(location); // L690-693
          }
        }
        // L695-698: the drop-owner hold (`farmer.UniqueMultiplayerID == DroppedByPlayerID`) — both ids
        // are unported multiplayer machinery (`DroppedByPlayerID` stays null, boundary), so the arm
        // can never fire in this port and is skipped rather than read off fields that do not exist.
      }
    }
    let anyCouldMove = false; // L701
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const chunk = this.chunks[i]; // L704
      // L705: `chunk.position.UpdateExtrapolation(chunk.getSpeed())` — netcode extrapolation, unported.
      if (
        chunk.alpha > 0.1 &&
        (this.debrisType === DEBRIS_TYPE.SPRITECHUNKS || this.debrisType === DEBRIS_TYPE.NUMBERS) &&
        this.timeSinceDoneBouncing > TIME_TO_WAIT_BEFORE_REMOVAL
      ) {
        chunk.alpha = (1800 - this.timeSinceDoneBouncing) / 1000; // L706-709: the fade-out
      }
      if (
        chunk.X < -128 ||
        chunk.Y < -64 ||
        chunk.X >= location.displayWidth + 64 ||
        chunk.Y >= location.displayHeight + 64
      ) {
        // L710-713: out-of-bounds chunks are culled (the map bounds are GameLocation.js L398-409).
        this.chunks.splice(i, 1);
      } else {
        if (this.item?.qualifiedItemId === '(O)GoldCoin') {
          // L716-724: the coin sparkle — `TemporaryAnimatedSprite` is unported; skipped (boundary).
        }
        let canMoveTowardPlayer = farmer != null; // L725
        if (canMoveTowardPlayer) {
          switch (this.debrisType) {
            case DEBRIS_TYPE.ARCHAEOLOGY:
            case DEBRIS_TYPE.OBJECT:
              if (this.item != null) {
                canMoveTowardPlayer = farmer.couldInventoryAcceptThisItem?.(this.item) ?? true; // L732-735
                break;
              }
              canMoveTowardPlayer =
                farmer.couldInventoryAcceptThisItemId?.(this.itemId, 1, this.itemQuality) ?? true; // L737
              // L738-741: the `(O)102` + open-menu veto — `hasMenuOpen` is unported (no menus in this
              // port) and `(O)102` is never spawned here, so the arm is skipped.
              break;
            case DEBRIS_TYPE.RESOURCE:
              canMoveTowardPlayer = farmer.couldInventoryAcceptThisItemId?.(this.itemId, 1) ?? true; // L743-744
              break;
            default:
              canMoveTowardPlayer = true; // L746-748
              break;
          }
          anyCouldMove ||= canMoveTowardPlayer; // L750
          if (canMoveTowardPlayer && this.shouldControlThis(location)) {
            this.player = farmer; // L751-754: engage the net reference
          }
        }
        if ((this.chunksMoveTowardPlayer || this.isFishable) && canMoveTowardPlayer && this.player != null) {
          // L756-797: the magnetic steering and the pickup. `IsLocalPlayer` (L758) is true for every
          // ported farmer, so the arm always runs here.
          if (chunk.X < this.player.position.x - 12) {
            // L758-763: Character.js L182/L518 — `position` is sim pixels, the same space as the chunks
            chunk.xVelocity = Math.min(chunk.xVelocity + 0.8, 8); // L762
          } else if (chunk.X > this.player.position.x + 12) {
            chunk.xVelocity = Math.max(chunk.xVelocity - 0.8, -8); // L764-767
          }
          const playerStandingY = this.player.standingPixel.y; // L768 (Character.js L295-297)
          if (chunk.Y + 32 < playerStandingY - 12) {
            chunk.yVelocity = Math.max(chunk.yVelocity - 0.8, -8); // L769-772
          } else if (chunk.Y + 32 > playerStandingY + 12) {
            chunk.yVelocity = Math.min(chunk.yVelocity + 0.8, 8); // L773-776
          }
          chunk.X += chunk.xVelocity; // L777
          chunk.Y -= chunk.yVelocity; // L778: screen-Y grows downward; the source's `yVelocity` is up-positive
          const playerPixel = this.player.standingPixel; // L779
          if (
            Math.abs(chunk.X + 32 - playerPixel.x) <= MARGIN_FOR_CHUNK_PICKUP &&
            Math.abs(chunk.Y + 32 - playerPixel.y) <= MARGIN_FOR_CHUNK_PICKUP
          ) {
            // L780: the ±64 px pickup window (`marginForChunkPickup`, L53)
            const old = this.item; // L782: the source captures `item` here only to guard its coin sound
            // (L788 — `old?.QualifiedItemId != "(O)73"`), which is unported; the capture is kept so the
            // shell seam below can resolve what was just collected.
            // The stack the chunk carries BEFORE `collect` runs. `collect` -> `Farmer.addItemToInventory`
            // mutates `item.stack` in place when the chunk merges into an existing stack (Farmer.js L888:
            // `item.stack = stackLeft`, 0 when the merge empties it), so `old` is a live reference whose
            // `stack` is already 0 by the time the hook fires. The hook must read the collected count from
            // here, not from `old.stack`. Resource debris stores no item (`old` is null), so its count
            // stays 1.
            const oldStack = old?.stack ?? 1;
            if (this.collect(this.player, chunk)) {
              // L783-794: the coin sound (L785-792) is unported; a successful collect removes the chunk.
              this.chunks.splice(i, 1); // L793
              // Phase 11.5 shell seam (NOT in the source): the location's toast hook for a just-collected
              // chunk. Duck-typed like every other shell hook: `old` is the pre-collect `this.item`
              // (null for resource debris, whose item is built inside `collect` and never stored), so the
              // shell resolves `item?.qualifiedItemId ?? debris.itemId` for its name, and `oldStack`
              // carries the collected count (the pre-collect stack, immune to the merge mutation above).
              location?.onDebrisCollected?.(old, this.player, this, oldStack);
            }
          }
        } else {
          // L798-899: the free-flight physics — integrate, gravity, bounce, settle.
          if (this.debrisType === DEBRIS_TYPE.NUMBERS) {
            this.updateHoverPosition(chunk); // L800-803 (numbers only; the combat damage numbers are the first producer)
          }
          chunk.X += chunk.xVelocity; // L804
          chunk.Y -= chunk.yVelocity; // L805
          if (this.movingFinalYLevel) {
            this.chunkFinalYLevel -= Math.ceil(chunk.yVelocity / 2); // L806-808
            if (this.chunkFinalYLevel <= this.chunkFinalYTarget) {
              this.chunkFinalYLevel = this.chunkFinalYTarget; // L811
              this.movingFinalYLevel = false; // L812
            }
          }
          if (chunk.bounces <= (this.floppingFish ? 65 : TIMES_TO_BOUNCE)) {
            // L815-825: gravity while the bounce budget lasts — 0.25 for sprite chunks, 0.4 otherwise.
            if (this.debrisType === DEBRIS_TYPE.SPRITECHUNKS) {
              chunk.yVelocity -= 0.25; // L817-820
            } else {
              chunk.yVelocity -= GRAVITY; // L821-824 (L49: `gravity = 0.4f`)
            }
          }
          let destroyThisChunk = false; // L826
          if (chunk.Y >= this.chunkFinalYLevel && chunk.hasPassedRestingLineOnce) {
            // L827-876: the resting-line contact — bounce, or sink (water, unported).
            // L829-830 compute the chunk's tile point; its only consumers — the IslandNorth bridge
            // fix (L834-837) and the sinking arm (L850-852) — are unported, so it is not computed.
            const stillBouncing = chunk.bounces <= (this.floppingFish ? 65 : TIMES_TO_BOUNCE); // L830
            if (stillBouncing) {
              // L831-863. The L859-862 `shiny4` bounce sound is unported and skipped (boundary).
              chunk.bounces += 1; // L838
              if (this.floppingFish) {
                // L839-843: the fish flop arms — never taken here (floppingFish is always false).
                chunk.yVelocity = Math.abs(chunk.yVelocity) * (this.movingUp && chunk.bounces < 2 ? 0.6 : 0.9);
                chunk.xVelocity = globalRandom.NextMin(-250, 250) / 100;
              } else {
                chunk.yVelocity = Math.abs((chunk.yVelocity * 2) / 3); // L846: the bounce reflect
                chunk.rotationVelocity = globalRandom.NextBool()
                  ? chunk.rotationVelocity / 2
                  : ((0 - chunk.rotationVelocity) * 2) / 3; // L847: rendering spin, carried for fidelity
                chunk.xVelocity -= chunk.xVelocity / 2; // L848: the bounce halves the sideways speed
              }
              // L850-858: the water-sinking arm — `doesTileSinkDebris`/`sinkDebris` unported and the
              // demo has no water (boundary), so `isSinking` never engages and L864-875 never runs.
            }
          }
          const tileX = Math.trunc((chunk.X + 32) / 64); // L877
          const tileY = Math.trunc((chunk.Y + 32) / 64); // L878
          if (
            (!chunk.hitWall &&
              location.getTile?.('Buildings', tileX, tileY) != null &&
              location.doesTileHaveProperty(tileX, tileY, 'Passable', 'Buildings') == null) ||
            location.getTile?.('Back', tileX, tileY) == null
          ) {
            // L879-883: the wall bounce — reverse X when the chunk is inside a non-passable Buildings
            // tile or outside the Back layer. `getTile` stands in for `Map.RequireLayer(...).Tiles[...]`
            // (GameLocation.js L417-419).
            chunk.xVelocity = 0 - chunk.xVelocity; // L881
            chunk.hitWall = true; // L882
          }
          if (chunk.Y < this.chunkFinalYLevel) {
            chunk.hasPassedRestingLineOnce = true; // L884-887
          }
          if (chunk.bounces > (this.floppingFish ? 65 : TIMES_TO_BOUNCE)) {
            // L888-893: settled — the chunk stops dead.
            chunk.yVelocity = 0; // L890
            chunk.xVelocity = 0; // L891
            chunk.rotationVelocity = 0; // L892
          }
          chunk.rotation += chunk.rotationVelocity; // L894: rendering spin — Chunk.js carries the field
          if (destroyThisChunk) {
            this.chunks.splice(i, 1); // L895-898 (only reachable via the unported sinking arm)
          }
        }
      }
    }
    if (!anyCouldMove && this.shouldControlThis(location)) {
      this.player = null; // L902-905
    }
    if (this.chunks.length === 0) {
      return true; // L906-909
    }
    return false; // L910
  }

  /**
   * `updateHoverPosition(Chunk chunk)` (L913-932): the NUMBERS hover — the damage number floats over
   * its target instead of flying. The chunk's X is pinned to the hover target's position plus the
   * accumulated sideways drift (L917-918), its scale breathes with the distance to the resting
   * line (L919), the resting line follows the target's standing pixel (L920), and after 250 ms the
   * alpha fades out (L921-924). The last arm (L925-930) cycles the colour of numbers hovering over
   * anything that is **not** a farmer — the monster damage numbers (`GameLocation.damageMonster`
   * passes the monster as `toHover`, L4749) — skipping the Yellow/Green constants.
   *
   * Reductions: the `(byte)` casts on the colour cycle (L927-929) clamp to 0-255 here instead of
   * wrapping — the demo's damage values (1-15 before the crit multiplier) keep every channel in
   * range anyway. The farmer test is the port's duck type (`GameLocation.isFarmerCharacter`,
   * GameLocation.js L1741-1742): polled input, since importing Farmer here would invert the
   * dependency.
   * @param {Chunk} chunk
   */
  updateHoverPosition(chunk) {
    if (this.toHover != null) {
      this.relativeXPosition += chunk.xVelocity; // L917
      chunk.X = this.toHover.position.x + 32 + this.relativeXPosition; // L918
      chunk.scale = Math.min(2, Math.max(1, 0.9 + Math.abs(chunk.Y - this.chunkFinalYLevel) / 128)); // L919
      this.chunkFinalYLevel = this.toHover.standingPixel.y + 8; // L920
      if (this.timeSinceDoneBouncing > 250) {
        chunk.alpha = Math.max(0, chunk.alpha - 0.033); // L921-924
      }
      const isFarmer = this.toHover.isFarmer === true || typeof this.toHover.pollInput === 'function';
      if (!isFarmer && !sameColor(this.nonSpriteChunkColor, COLOR_YELLOW) && !sameColor(this.nonSpriteChunkColor, COLOR_GREEN)) {
        // L925-930: the colour cycle. `chunkType` is the damage number (L371); the sin term drifts
        // the hue over `timeSinceDoneBouncing`. The source's `(byte)` casts wrap out-of-range values;
        // the port clamps (reduction above).
        const sinTerm = 400 * Math.sin(this.timeSinceDoneBouncing / (Math.PI * 256) + Math.PI / 12); // L927-929's shared factor
        this.nonSpriteChunkColor.r = clampByte(Math.max(Math.min(255, 200 + this.chunkType), Math.min(Math.min(255, 220 + this.chunkType), sinTerm))); // L927
        this.nonSpriteChunkColor.g = clampByte(Math.max(150 - this.chunkType, Math.min(255 - this.chunkType, this.nonSpriteChunkColor.r > 220 ? 300 * Math.sin(this.timeSinceDoneBouncing / (Math.PI * 256) + Math.PI / 12) : 0))); // L928
        this.nonSpriteChunkColor.b = clampByte(Math.max(0, Math.min(255, this.nonSpriteChunkColor.g > 200 ? this.nonSpriteChunkColor.g - 20 : 0))); // L929
      }
    }
  }
}

/** `Color.Yellow` (XNA: 255, 255, 0) — the crit damage-number colour (GameLocation.cs L4749). */
const COLOR_YELLOW = Object.freeze({ r: 255, g: 255, b: 0 });

/** `Color.Green` (XNA: 0, 255, 0) — the other exempted cycle colour (Debris.cs L925). */
const COLOR_GREEN = Object.freeze({ r: 0, g: 255, b: 0 });

/** `Color.Equals` on the port's `{ r, g, b }` colour (MineShaft.js L1279-1281 precedent). */
function sameColor(a, b) {
  return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b;
}

/** The `(byte)` cast's reachable range, clamped (Debris.cs L927-929 reduction). */
function clampByte(v) {
  return Math.max(0, Math.min(255, Math.trunc(v)));
}

export default Debris;