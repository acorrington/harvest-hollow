/**
 * ResourceClump.js — Phase 8: Mining — the resource clump, ported from
 * `Source Code/StardewValley.TerrainFeatures/ResourceClump.cs` (516 lines, read in full).
 *
 * A resource clump is a `TerrainFeature`-derived tile obstacle that a tool breaks over several
 * swings: tree stumps (600), hollow logs (602), meteorites (148, 622), farm boulders (672),
 * quarry boulders (148) and the four mine rocks (752/754/756/758). The class holds four pieces of
 * state and the rules that turn swings into progress:
 *
 *   - `health` (L50, `NetFloat`) — the HP a swing chips off. `getDefaultHealth` (L103-122) says
 *     how much each index starts with: 10 for stumps and boulders (600, 672), 20 for quarry
 *     boulders, hollow logs and meteorites (148, 602, 622), 8 for the mine rocks
 *     (752/754/756/758), 1 for anything else.
 *   - `shakeTimer` (L57, a plain `float`, not a `NetFloat`) — the wobble left after a hit, in
 *     milliseconds. This port counts real milliseconds, ticked down by {@link ResourceClump#tickUpdate}.
 *   - `lastToolHitTicker` (L61, `private int`) — the swing counter of the last hit that landed, so
 *     one swing cannot hit the same clump twice (the dedupe at L142-146).
 *   - `parentSheetIndex` (L44) — which index this is, and therefore which tool works and what it drops.
 *
 * The per-index gates in `performToolAction` (L140-251) are the heart of it, and every one of them
 * is a tool-class test in the source (`t is Axe`, `t is Pickaxe`). `Axe` is not ported yet, so the
 * axe clauses test the nominal `toolType` through the `isKindOf` pattern {@link HoeDirt} uses
 * (HoeDirt.js L121-125: null → false, a string `toolType` compared, else the constructor name);
 * the fake-subclass tests stand in for the unported `Axe`. The pickaxe clauses test the same way
 * against the ported {@link Pickaxe}.
 *
 * The power formula is one line for every branch (L147):
 * `power = Math.max(1, (upgradeLevel + 1) * 0.75)` — note there is **no floor** inside the
 * `Math.max`, so a level-1 pickaxe deals `1.5`, and the mine-rock branch does not clamp it either.
 *
 * When `health` reaches zero, `destroy()` (L253-440) fires. The source drops debris through
 * `Game1.createRadialDebris` / `createMultipleItemDebris` / `createMultipleObjectDebris` — the
 * debris system is **not ported** — so this port *reports* the drops instead of placing them:
 * `destroy()` answers `{ tile, drops }` (or `false` when `t == null`, exactly as every source
 * branch answers `false`), and the host grants them. That substitution is a documented deviation,
 * pinned in `references/quirks.md`.
 *
 * The clump is also a collision and geometry target: `getBoundingBox` (L442-446) is the tile's
 * origin at `tile * 64` with the clump's own `width`/`height` in tiles scaled by 64 — **not** a
 * half-tile box — and `occupiesTile` (L448-456) is the tile-space test the collision and the
 * location's tool loop read.
 *
 * Not ported (all cited where they would have been): `loadSprite`/`draw` (L458-479, pixels), the
 * `ShavingEnchantment` debris drop (L236-242), `createRadialDebris` (L243), the secret-note branch
 * (L255-262), the Forester profession bonus (L288-298), `gainExperience` (L276, L428), the
 * `DROP_QI_BEANS` special order (L316-319), and the green-rain-bush content (indices 44/46 — the
 * `isGreenRainBush` predicate and the `shakeTimer` write stay, the moss/twig debris does not).
 *
 * @module ResourceClump
 */

/**
 * `ResourceClump.greenRainBush1Index` / `greenRainBush2Index` (L15, L17). The green-rain event
 * content is out of scope; the indices are kept because `isGreenRainBush` (L131-138) and the
 * default branch of `performToolAction` (L226-233) branch on them.
 */
export const GREEN_RAIN_BUSH_1_INDEX = 44; // L15
export const GREEN_RAIN_BUSH_2_INDEX = 46; // L17

/** `ResourceClump.stumpIndex` (L19): a tree stump. Axe only. */
export const STUMP_INDEX = 600;

/** `ResourceClump.hollowLogIndex` (L21): a hollow log. Axe only, and it needs a copper axe. */
export const HOLLOW_LOG_INDEX = 602;

/** `ResourceClump.meteoriteIndex` (L23): a meteorite. Pickaxe, gold tier or better. */
export const METEORITE_INDEX = 622;

/** `ResourceClump.boulderIndex` (L25): a farm boulder. Pickaxe, steel tier or better. */
export const BOULDER_INDEX = 672;

/** `ResourceClump.mineRock1Index` … `mineRock4Index` (L27-33): the four mine rocks. Any pickaxe. */
export const MINE_ROCK_1_INDEX = 752;
export const MINE_ROCK_2_INDEX = 754;
export const MINE_ROCK_3_INDEX = 756;
export const MINE_ROCK_4_INDEX = 758;

/** `ResourceClump.quarryBoulderIndex` (L35): the quarry boulder. Pickaxe, gold tier or better. */
export const QUARRY_BOULDER_INDEX = 148;

/** The four mine-rock indices, as a frozen list the host and the tests can iterate. */
export const MINE_ROCK_INDICES = Object.freeze([
  MINE_ROCK_1_INDEX,
  MINE_ROCK_2_INDEX,
  MINE_ROCK_3_INDEX,
  MINE_ROCK_4_INDEX,
]);

/**
 * The `t is Axe` / `t is Pickaxe` type tests of {@link ResourceClump#performToolAction}, answered
 * nominally instead of with `instanceof` — the same pattern {@link HoeDirt} uses (HoeDirt.js
 * L121-125), duplicated here rather than imported so this module stays dependency-free: a null
 * tool is never a match, anything with a string `toolType` is compared by name, and anything else
 * falls back to its constructor's name. A fake `Axe` subclass in the tests identifies itself by
 * declaring `toolType`, which is what the source's `is` test reads anyway.
 *
 * @param {Object|null} tool @param {string} typeName
 * @returns {boolean}
 */
function isKindOf(tool, typeName) {
  if (tool == null) return false;
  if (typeof tool.toolType === 'string') return tool.toolType === typeName;
  return tool.constructor?.name === typeName;
}

/**
 * `StardewValley.TerrainFeatures.ResourceClump` (L13). The constructor is
 * `ResourceClump(int parentSheetIndex, int width, int height, Vector2 tile, int? health = null,
 * string textureName = null)` (L82-92); `textureName` is sprite data and is kept as a field but
 * never drawn.
 */
export class ResourceClump {
  /**
   * @param {number} parentSheetIndex the clump's index, a key of the exported constants above
   * @param {number} width the clump's width **in tiles** (L38) — a 2x2 clump is `2`, not `128`
   * @param {number} height the clump's height **in tiles** (L41)
   * @param {{ x: number, y: number }} tile the anchor tile (L54, `netTile`)
   * @param {number|null} [health=null] HP override; `null` takes {@link ResourceClump#getDefaultHealth} (L90)
   * @param {string|null} [textureName=null] sprite sheet name (L47), data only
   */
  constructor(parentSheetIndex, width, height, tile, health = null, textureName = null) {
    /** `ResourceClump.parentSheetIndex` (L44). */
    this.parentSheetIndex = parentSheetIndex;
    /** `ResourceClump.width` (L38), in tiles. */
    this.width = width;
    /** `ResourceClump.height` (L41), in tiles. */
    this.height = height;
    /** `ResourceClump.netTile` (L54) behind the `Tile` property (L65-75). */
    this.tile = { x: tile.x, y: tile.y };
    /** `ResourceClump.textureName` (L47). Sprite data; kept, never drawn. */
    this.textureName = textureName ?? null;
    /** `ResourceClump.health` (L50), the `NetFloat` behind it. L90: `health ?? GetDefaultHealth(...)`. */
    this.health = health ?? ResourceClump.getDefaultHealth(parentSheetIndex);
    /**
     * `ResourceClump.shakeTimer` (L57): a **plain `float`**, not a `NetFloat` — the one timing field
     * on the class that is not networked. Milliseconds, counted down by {@link ResourceClump#tickUpdate}.
     */
    this.shakeTimer = 0;
    /**
     * `ResourceClump.lastToolHitTicker` (L61, `private int`): the swing counter of the last landed
     * hit. Private in the source, so it carries the underscore here; the dedupe reads it at L142.
     * The source leaves this at its C# default, 0, and seeds `Tool.swingTicker` with
     * `Game1.random.Next(999999)` (Tool.cs L79) — so a fresh tool's first hit can essentially
     * never collide with it. This port seeds `swingTicker` deterministically at 0 (Tool.js
     * L136-140), so the initial value here is **-1** instead: no tool can hold it (the ticker
     * only counts up from 0), and the first hit always lands, the way the source's random seed
     * guarantees. Pinned in `references/quirks.md`.
     */
    this._lastToolHitTicker = -1;
    /**
     * `TerrainFeature.Location`, the clump's owning location. The source sets it from
     * `GameLocation.OnResourceClumpAdded` (L1280-1284); {@link GameLocation} does the same through
     * {@link GameLocation#onResourceClumpAdded}, and `performToolAction` reads it at L148.
     * @type {Object|null}
     */
    this.location = null;
    /**
     * `TerrainFeature.NeedsUpdate` — the "this wants ticking" flag the source sets next to every
     * `shakeTimer` write (L224, L249) and clears in `tickUpdate` (L512). Kept as state; the demo's
     * tick loop reads {@link ResourceClump#tickUpdate}, which answers `false` always (L514), so a
     * clump is never removed by ticking.
     * @type {boolean}
     */
    this.needsUpdate = false;
  }

  /**
   * `ResourceClump.getDefaultHealth(int parentSheetIndex)` (L103-122), `protected virtual` in the
   * source. The table is the whole method: 600/672 → 10, 148/602/622 → 20, the mine rocks → 8,
   * everything else → 1.
   * @param {number} parentSheetIndex
   * @returns {number}
   */
  static getDefaultHealth(parentSheetIndex) {
    switch (parentSheetIndex) {
      case STUMP_INDEX: // 600
      case BOULDER_INDEX: // 672
        return 10; // L107-109
      case QUARRY_BOULDER_INDEX: // 148
      case HOLLOW_LOG_INDEX: // 602
      case METEORITE_INDEX: // 622
        return 20; // L110-113
      case MINE_ROCK_1_INDEX: // 752
      case MINE_ROCK_2_INDEX: // 754
      case MINE_ROCK_3_INDEX: // 756
      case MINE_ROCK_4_INDEX: // 758
        return 8; // L114-118
      default:
        return 1; // L119-120
    }
  }

  /**
   * `ResourceClump.isPassable(Character c = null)` (L125-128): a clump is never passable. The
   * character parameter is unused in the source and unused here.
   * @returns {boolean} always `false`
   */
  isPassable(_character = null) {
    return false; // L127
  }

  /**
   * `ResourceClump.IsGreenRainBush()` (L131-138): true for indices 44 and 46. Ported as state —
   * the green-rain event itself is out of scope, but the default branch of `performToolAction`
   * (L226-233) and of `destroy` (L400-438) branch on it, and a clump of either index must answer
   * the same question the source does.
   * @returns {boolean}
   */
  isGreenRainBush() {
    if (this.parentSheetIndex !== GREEN_RAIN_BUSH_1_INDEX) {
      return this.parentSheetIndex === GREEN_RAIN_BUSH_2_INDEX; // L133-136
    }
    return true; // L137
  }

  /**
   * `ResourceClump.performToolAction(Tool t, int damage, Vector2 tileLocation)` (L140-251).
   *
   * The order of operations is the source's and matters:
   *
   *   1. **The dedupe** (L142-145): a null tool, or a tool whose `swingTicker` already landed on
   *      this clump, answers `false` without touching anything. One swing hits one clump once.
   *   2. **The ticker is written before the switch** (L146), not after — so even a refused swing
   *      marks the clump as hit by that swing, and a second call from the same swing is deduped.
   *   3. **The power** (L147) is computed once, for every branch: `Math.max(1, (upgradeLevel + 1)
   *      * 0.75)`. There is no floor applied afterwards, so a level-1 pickaxe deals 1.5 and the
   *      mine-rock branch (which the source does not clamp) deals the same.
   *   4. **The per-index gates** (L150-234). Each refused branch in the source plays a sound,
   *      draws a dialogue string and sets `Game1.player.jitterStrength = 1f` before returning
   *      `false`; the sound, the dialogue and the jitter are stripped (no audio, no dialogue
   *      system, no `Game1` static), and what remains is the `return false`.
   *   5. **The health** drops by `power` (L235). At or below zero, `destroy` answers (L244-247);
   *      a surviving hit always sets `shakeTimer = 100` (L248) — which **overwrites** the 500 ms
   *      the mine-rock branch armed at L223 in the same call, a quirk pinned in `quirks.md`.
   *
   * The `damage` argument is read by nothing on this class (the source ignores it too — the
   * location passes `1` at GameLocation.cs L16292 and the clump computes its own power); it is
   * kept in the signature so the call sites read like the source's.
   *
   * @param {Object|null} t the swinging tool
   * @param {number} _damage unused, as in the source
   * @param {{ x: number, y: number }} tileLocation the tile the swing aimed at
   * @returns {boolean|Object} `false` when nothing broke; the {@link ResourceClump#destroy}
   *   answer (`{ tile, drops }` or `false`) when the clump's health reached zero
   */
  performToolAction(t, _damage, tileLocation) {
    // L142-145: the dedupe. `t.swingTicker` is the swing counter `Tool.endUsing` increments
    // (Tool.js L356), so two calls from one swing carry the same number.
    if (t == null || this._lastToolHitTicker === t.swingTicker) {
      return false;
    }
    this._lastToolHitTicker = t.swingTicker; // L146 — written before the switch, not after

    // L147: one power formula for every branch. `upgradeLevel` is the tool's tier (0-4).
    const power = Math.max(1, (t.upgradeLevel + 1) * 0.75);

    // L148: `GameLocation location = Location;` — the owning location, read by the (stripped)
    // sound calls below and handed to `destroy` at L246.
    const location = this.location;

    // L149: the debris count for `createRadialDebris` (L243). The debris system is not ported, so
    // the variable is kept only to keep the branch structure readable; every write to it is inert.
    let radialDebris = 12;

    switch (this.parentSheetIndex) {
      case STUMP_INDEX: // 600 — axe only (L152-165)
        if (isKindOf(t, 'Axe') && t.upgradeLevel < 1) {
          // L153-159: a stone axe refuses a stump — sound, dialogue, jitter, all stripped.
          return false;
        }
        if (!isKindOf(t, 'Axe')) {
          return false; // L160-163: anything that is not an axe is refused outright
        }
        // L164: `playSound("axchop")` — stripped.
        break;
      case HOLLOW_LOG_INDEX: // 602 — axe only, copper or better (L166-179)
        if (isKindOf(t, 'Axe') && t.upgradeLevel < 2) {
          // L167-173: a stone or copper-less axe refuses a hollow log — stripped dialogue/jitter.
          return false;
        }
        if (!isKindOf(t, 'Axe')) {
          return false; // L174-177
        }
        // L178: `playSound("axchop")` — stripped.
        break;
      case QUARRY_BOULDER_INDEX: // 148 — pickaxe, gold tier or better (L180-196)
      case METEORITE_INDEX: // 622 — same gate, same body (L180-196)
        if (isKindOf(t, 'Pickaxe') && t.upgradeLevel < 3) {
          // L182-189: a steel pickaxe refuses — `clubhit` + `clank`, dialogue, jitter, stripped.
          return false;
        }
        if (!isKindOf(t, 'Pickaxe')) {
          return false; // L190-193
        }
        // L194: `playSound("hammer")` — stripped.
        radialDebris = 14; // L195 — inert without the debris system
        break;
      case BOULDER_INDEX: // 672 — pickaxe, steel tier or better (L197-212)
        if (isKindOf(t, 'Pickaxe') && t.upgradeLevel < 2) {
          // L198-205: a stone or copper pickaxe refuses a boulder — stripped.
          return false;
        }
        if (!isKindOf(t, 'Pickaxe')) {
          return false; // L206-209
        }
        // L210: `playSound("hammer")` — stripped.
        radialDebris = 14; // L211 — inert
        break;
      case MINE_ROCK_1_INDEX: // 752
      case MINE_ROCK_2_INDEX: // 754
      case MINE_ROCK_3_INDEX: // 756
      case MINE_ROCK_4_INDEX: // 758 — any pickaxe, no tier gate (L213-225)
        if (!isKindOf(t, 'Pickaxe')) {
          return false; // L217-220
        }
        // L221: `playSound("hammer")` — stripped.
        radialDebris = 14; // L222 — inert
        this.shakeTimer = 500; // L223 — the long wobble, **overwritten to 100 at L248 below**
        this.needsUpdate = true; // L224
        break;
      default:
        // L226-233: the green-rain bush. The sound (L229) and the 36-piece debris (L231) are not
        // ported; the 500 ms wobble is state and stays. Any other index falls through with **no
        // tool gate at all** — a quirk: an unknown clump is damaged by anything that swings at it.
        if (this.isGreenRainBush()) {
          this.shakeTimer = 500; // L230
        }
        break;
    }

    this.health -= power; // L235
    // L236-242: the `ShavingEnchantment` hardwood chip — enchantments and the debris system are
    // both unported, so the whole block is skipped.
    // L243: `Game1.createRadialDebris(...)` — not ported.
    if (this.health <= 0) {
      return this.destroy(t, location, tileLocation); // L244-247
    }
    this.shakeTimer = 100; // L248 — overwrites the mine rock's 500 armed above, in the same call
    this.needsUpdate = true; // L249
    return false; // L250
  }

  /**
   * `ResourceClump.destroy(Tool t, GameLocation location, Vector2 tileLocation)` (L253-440).
   *
   * **Deviation, pinned in `quirks.md`:** the source drops its loot through the debris system
   * (`createRadialDebris`, `createMultipleItemDebris`, `createMultipleObjectDebris`) and answers
   * `true`. The debris system is not ported, so this method *reports* the drops instead of placing
   * them: it answers `{ tile, drops }` — a truthy object the caller's `health <= 0` check and the
   * location's removal loop both read as "the clump is gone" — or `false` when `t == null`, which
   * is what every source branch answers (L268-271, L329-332, L366-369). The host grants the drops
   * to the player (`Farmer.addItemToInventoryBool`) and toasts them.
   *
   * The drop tables, straight from the source:
   *   - 600 / 602 (L265-321): hardwood `(O)709` × (`602 ? 8 : 2`) (L277, L299), plus a 10% sap
   *     `(O)292` (L312-315).
   *   - 148 / 672 / 752-758 (L322-364): stone `(O)390` × (`672 ? 15 : 10`) (L333). The quarry
   *     boulder (148) drops **only** stone — the iron/coin/gem table below is the meteorite's.
   *   - 622 (L365-399): iron `(O)386` × 10 (L384), stone `(O)390` × 8 (L385), `(O)749` × 2
   *     (L386), plus a 25% emerald `(O)74` (L387-390).
   *
   * The source seeds its chance rolls from `Game1.uniqueIDForThisGame` and the tile (L286, L387)
   * — neither exists here — so this port does not roll at all: each chance drop is reported as a
   * `{ itemId, count, chance }` entry and the host rolls `Math.random()` in its
   * `onResourceClumpDestroyed` handler. The guaranteed drops are always present.
   *
   * Not ported: the secret-note branch (L255-262), the `StumpsChopped` stat and the Forester
   * bonus (L272-298), `gainExperience` (L276), the `DROP_QI_BEANS` special order (L316-319), and
   * every sprite/sound call.
   *
   * @param {Object|null} t the tool that broke it
   * @param {Object|null} location the owning location (unused here; the source reads only its
   *   stripped sound calls)
   * @param {{ x: number, y: number }} tileLocation the tile the clump stood on
   * @param {() => number} [random=Math.random] unused: the report carries each chance drop's
   *   probability for the host to roll, so an injected source cannot change it
   * @returns {false | { tile: { x: number, y: number }, drops: { itemId: string, count: number, chance?: number }[] }}
   *   `false` when `t == null`; otherwise the drop report
   */
  destroy(t, location, tileLocation, random = Math.random) {
    void location; // the source reads `location` only for the stripped sound calls (L308, L343, L392)

    switch (this.parentSheetIndex) {
      case STUMP_INDEX: // 600
      case HOLLOW_LOG_INDEX: {
        // 602
        if (t == null) return false; // L268-271
        // L272-298: the `StumpsChopped` stat, `gainExperience(2, 25)` and the Forester bonus —
        // all unported. The chunk count is the bare table: 8 for a hollow log, 2 for a stump (L277).
        const chunks = this.parentSheetIndex === HOLLOW_LOG_INDEX ? 8 : 2; // L277
        const drops = [{ itemId: '(O)709', count: chunks }]; // L299: hardwood
        // L312-315: a 10% sap. The source seeds its random from the game id and the tile (L286);
        // this port reports the chance and leaves the roll to the host (see `onResourceClumpDestroyed`).
        drops.push({ itemId: '(O)292', count: 1, chance: 0.1 }); // L312-314: sap
        return { tile: { x: tileLocation.x, y: tileLocation.y }, drops }; // L320: `return true`
      }
      case QUARRY_BOULDER_INDEX: // 148
      case BOULDER_INDEX: // 672
      case MINE_ROCK_1_INDEX: // 752
      case MINE_ROCK_2_INDEX: // 754
      case MINE_ROCK_3_INDEX: // 756
      case MINE_ROCK_4_INDEX: {
        // 758
        if (t == null) return false; // L329-332
        // L333: 15 stone for a farm boulder, 10 for everything else — the quarry boulder is in
        // this arm and drops stone only.
        const chunks = this.parentSheetIndex === BOULDER_INDEX ? 15 : 10; // L333
        const drops = [{ itemId: '(O)390', count: chunks }]; // L337/L341: stone
        // L343-362: the `boulderBreak` sound, the 32-piece debris and the per-rock tinted sprite —
        // all stripped.
        return { tile: { x: tileLocation.x, y: tileLocation.y }, drops }; // L363: `return true`
      }
      case METEORITE_INDEX: {
        // 622
        if (t == null) return false; // L366-369
        const drops = [
          { itemId: '(O)386', count: 10 }, // L384: iron
          { itemId: '(O)390', count: 8 }, // L385: stone
          { itemId: '(O)749', count: 2 }, // L386: the mystery box item
        ];
        // L387-390: a 25% emerald. The source seeds its random from the game id and the tile;
        // this port reports the chance and leaves the roll to the host.
        drops.push({ itemId: '(O)74', count: 1, chance: 0.25 }); // L387-389: emerald
        // L392-398: the `boulderBreak` sound, the debris and the five flash sprites — stripped.
        return { tile: { x: tileLocation.x, y: tileLocation.y }, drops }; // L399: `return true`
      }
      default:
        // L400-438: the green-rain bush pays moss, twigs and a mossy seed — green-rain content is
        // out of scope, so an unknown clump is never destroyed here. `return false` (L438).
        return false;
    }
  }

  /**
   * `ResourceClump.getBoundingBox()` (L442-446): `new Rectangle(tile.X * 64, tile.Y * 64,
   * width * 64, height * 64)`. Note the size is the clump's own tile count scaled by 64 — a 2x2
   * clump is a 128x128 box, **not** a half-tile box — and the origin is the anchor tile's top-left.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  getBoundingBox() {
    return {
      x: this.tile.x * 64, // L445
      y: this.tile.y * 64, // L445
      width: this.width * 64, // L445: `width.Value * 64`, tiles not pixels
      height: this.height * 64, // L445
    };
  }

  /**
   * `ResourceClump.occupiesTile(int x, int y)` (L448-456): the tile-space containment test —
   * `x >= tile.X && x - tile.X < width && y >= tile.Y && y - tile.Y < height`, with the two y
   * halves of the source's `if`/`return` kept as one expression. This is what the location's
   * tool loop and the demo's collision read.
   * @param {number} x @param {number} y tile coordinates
   * @returns {boolean}
   */
  occupiesTile(x, y) {
    // L451-454: the source splits the test across an `if` and a `return`; one expression reads the same.
    return x >= this.tile.x && x - this.tile.x < this.width && y >= this.tile.y && y - this.tile.y < this.height;
  }

  /**
   * `ResourceClump.performUseAction(Vector2 tileLocation)` (L481-502): the right-click interact.
   * The source gates on `Game1.didPlayerJustRightClick(...)` (L483) — a `Game1` static with no
   * stand-in here — so the port takes the answer as a parameter: a left click (or any non-right
   * press) answers `false` at L486, exactly as the source does. The three dialogue branches
   * (602/672/622, L490-498) draw strings through `Game1.drawObjectDialogue`; the dialogue is
   * stripped and the branches answer `true`, which is what tells the host "this press was taken".
   *
   * @param {{ x: number, y: number }} _tileLocation the tile aimed at (unused — the source reads
   *   only `parentSheetIndex`)
   * @param {boolean} [rightClicked=false] the `didPlayerJustRightClick` answer, host-supplied
   * @returns {boolean} `true` when the press was a right click on 602/672/622
   */
  performUseAction(_tileLocation, rightClicked = false) {
    if (!rightClicked) {
      // L483-487: `haltAfterCheck = false` is a `Game1` static — stripped.
      return false;
    }
    switch (this.parentSheetIndex) {
      case HOLLOW_LOG_INDEX: // 602 — L490-492: dialogue stripped
      case BOULDER_INDEX: // 672 — L493-495: dialogue stripped
      case METEORITE_INDEX: // 622 — L496-498: dialogue stripped
        return true;
      default:
        return false; // L499-500
    }
  }

  /**
   * `ResourceClump.tickUpdate(GameTime time)` (L504-515): count the shake down. The source
   * subtracts `time.ElapsedGameTime.Milliseconds` when the timer is above zero and clears
   * `NeedsUpdate` otherwise; it **always answers `false`** (L514), so a clump is never removed by
   * ticking — the location's clump loop (GameLocation.cs L4167-4170) is a plain `foreach` with no
   * removal, unlike the terrain-feature loop above it.
   *
   * @param {number} deltaMs elapsed milliseconds
   * @returns {boolean} always `false` (L514)
   */
  tickUpdate(deltaMs) {
    if (this.shakeTimer > 0) {
      this.shakeTimer -= deltaMs; // L506-508
    } else {
      this.needsUpdate = false; // L510-512
    }
    return false; // L514
  }
}

export default ResourceClump;