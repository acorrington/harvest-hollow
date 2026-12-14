/**
 * Object.js — the `StardewValley.Object` port, from `Source Code/StardewValley/Object.cs` (fields
 * L353-439, `Name` L620-634, `Type` L639-650, `maximumStackSize` L5708-5723, `canBeShipped`
 * L1624-1632, pricing L7203-7365). This is the class the shipping bin actually sells: the
 * overnight sale counts only `Object`-nominal items (Game1.cs L8047-8050).
 *
 * Boundary: the pricing surface (`sellToStorePrice`, `salePrice`, `appliesProfitMargins`,
 * `getPriceAfterMultipliers`), the shipping gate (`canBeShipped`), and — since the mining phase —
 * the stone surface: `isBreakableStone` (L6113-6120), the `minutesUntilReady` property (L769-780)
 * and the constructor's breakable-stone table (L912-943), `shakeTimer` (L469) and
 * `isTemporarilyInvisible` (L433), and the stone path of `performToolAction` (L1092-1149).
 * Everything else on `Object` — machines, placement, lighting, debris, weeds, twigs, supply
 * crates, the `Crafting` smash branch — is outside the phase's boundary.
 *
 * The port keeps the source's names in lower camel case and its quirks:
 *   - `Name` appends " Recipe" when `isRecipe` is set (L620-634); the port answers it with a
 *     getter over the backing name, so the base constructor's `this.name = ...` write lands on the
 *     setter and the getter composes the display name.
 *   - The `(O)388`-style QID table in `salePrice` (L7237-7274) branches on `Game1.year <= 1`, and
 *     `Game1.year` is **unported** — the demo never advances the year (it starts in year 1), so the
 *     stand-in constant below keeps the branch structure visible and the `> 1` arms documented as
 *     unreachable in this port.
 *   - `difficultyModifier` comes from `Game1.MasterPlayer.difficultyModifier` (L7221, L7280); the
 *     source's default is `1f` (Farmer.cs L668), and the host assigns it, the same pattern as every
 *     other `Game1.*` stand-in.
 *   - The tackle branch (L7209-7212) reads the static `FishingRod.maxTackleUses`; `FishingRod` is
 *     unported, so the port reads the constant off the item's own constructor — the nominal
 *     stand-in the tests' fake subclasses supply — and no ported item carries category -22.
 *   - `appliesProfitMargins` (L7288-7295) calls `isSapling()`, unported; duck-typed per the
 *     `HoeDirt.js` L121-125 pattern, so a ported item reads it as false.
 *   - `getPriceAfterMultipliers` (L7297-7365): every multiplier arm keys off professions, events or
 *     stats — all unported — so the loop's `saleMultiplier` stays 1 and the method returns
 *     `startPrice * 1`; the two bookkeeping lines (L7363, L7365) are kept.
 *   - The constructor's breakable-stone table (L920-943) switches on the **string** `itemId`
 *     (Object.cs L922, L942 — `ItemId.Value == "8"` etc.), and `parentSheetIndex` is derived from
 *     it as a stand-in for the unported `ResetParentSheetIndex` registry lookup (Item.cs L382-385):
 *     a vanilla object carries its sprite index as its item id.
 *   - The constructor chain (L912-943) reads the **raw** `name` field (L550-560) for its Fence arm,
 *     while `isBreakableStone` (L6113-6120) and `isWeeds`/`isTwig` (L6148-6155, L6129-6136) read
 *     the `Name` display property (L620-634), which appends " Recipe". The port keeps both:
 *     `_name` is the raw one, the `name` getter is `Name`.
 *   - `performToolAction`'s stone arm deals `upgradeLevel + 1` damage with a zero-damage table
 *     (L1121-1137) — a **different formula** from the one `Pickaxe.cs` L139 applies to the same
 *     object (`max(1, upgradeLevel + 1) + additionalPower`). Both are ported as written; the
 *     divergence is pinned in `references/quirks.md`.
 */

import { Item } from './Item.js';

/**
 * The nominal `is X` type test, the `HoeDirt.js` L121-125 / `ResourceClump.js` L100-103 pattern:
 * null → false, a string `toolType` compared by name, else the constructor name. The source's
 * `t is Pickaxe` (Object.cs L1121, L1138, L1142) reads this way anyway — `Tool.toolType`
 * (Tool.js L180-182) is `constructor.name` — and the tests' fake Pickaxe subclass stands in for
 * the ported class the same way `verify-objects.mjs` does for Furniture and Wallpaper.
 *
 * @param {object|null|undefined} tool
 * @param {string} typeName
 * @returns {boolean}
 */
function isKindOf(tool, typeName) {
  if (tool == null) return false;
  if (typeof tool.toolType === 'string') return tool.toolType === typeName;
  return tool.constructor?.name === typeName;
}

/**
 * Stand-in for `Game1.year` in the `salePrice` QID table (Object.cs L7240, L7246, L7252, L7258,
 * L7264, L7270): the year is unported and the demo never leaves year 1, so the source's
 * `Game1.year <= 1` test is always true here. The `> 1` return arms stay in the table as cited
 * dead code.
 */
const GAME_YEAR = 1;

/**
 * `StardewValley.Object` (Object.cs L62), the pricing-and-shipping surface only.
 */
export class Object extends Item {
  /**
   * @param {object} [spec] as {@link Item}, plus:
   * @param {number} [spec.price=0] `Object.price` (Object.cs L376-377) — every pricing arm reads it.
   * @param {boolean} [spec.bigCraftable=false] `Object.bigCraftable` (L382-383) — gates `canBeShipped` (L1627).
   * @param {string|null} [spec.type=null] `Object.type` (L353, via the `Type` property L639-650) —
   *   `"Quest"` is excluded from shipping (L1627).
   * @param {number} [spec.uses=0] `Object.uses` (L422-423) — the tackle formula reads it (L7211).
   * @param {number} [spec.difficultyModifier=1] stand-in for `Game1.MasterPlayer.difficultyModifier`
   *   (L7221, L7280); the source default is `1f` (Farmer.cs L668), host-assigned.
   * @param {number} [spec.minutesUntilReady=0] `Object.minutesUntilReady` (the NetIntDelta at L414-415,
   *   behind the `MinutesUntilReady` property at L769-780): hit points of the stone surface. The
   *   breakable-stone constructor table (L920-943) overwrites it for stone objects.
   * @param {{x:number,y:number}} [spec.tileLocation={x:0,y:0}] `Object.tileLocation` (the NetVector2 at
   *   L347), in tiles — the host's placement info, mirrored onto `tx`/`ty` the way Chest.js L117-121 does.
   */
  constructor({ price = 0, bigCraftable = false, type = null, uses = 0, difficultyModifier = 1, minutesUntilReady = 0, tileLocation = { x: 0, y: 0 }, ...spec } = {}) {
    super(spec);
    /** `Object.price` (L376-377). */
    this.price = price;
    /** `Object.bigCraftable` (L382-383). */
    this.bigCraftable = bigCraftable;
    /** `Object.type` (L353), read/written through {@link Object#type}. */
    this._type = type;
    /** `Object.uses` (L422-423). */
    this.uses = uses;
    /** Stand-in for `Game1.MasterPlayer.difficultyModifier` (L7221, L7280; default `1f`, Farmer.cs L668). */
    this.difficultyModifier = difficultyModifier;
    /**
     * `Object.minutesUntilReady` (L414-415), read/written through {@link Object#minutesUntilReady}.
     * @type {number}
     */
    this.minutesUntilReady = minutesUntilReady;
    /**
     * `Object.isTemporarilyInvisible` (L433): the flag `performToolAction` answers early-false on
     * (L1095-1098). @type {boolean}
     */
    this.isTemporarilyInvisible = false;
    /**
     * `Object.shakeTimer` (public int at L469): milliseconds of shake left; the stone arm sets 100
     * on a surviving hit (L1135). @type {number}
     */
    this.shakeTimer = 0;
    /** `Object.tileLocation` (NetVector2 at L347), in tiles. @type {{x:number,y:number}} */
    this.tileLocation = { x: tileLocation.x, y: tileLocation.y };
    /** The host's tile key, mirroring `tileLocation` — `GameLocation.placeObject` reads `tx`/`ty`
     *  (the Chest.js L119-121 pattern). @type {number} */
    this.tx = tileLocation.x;
    /** @type {number} */
    this.ty = tileLocation.y;
    /** `Object.Location` (virtual property at L529): set by the host when the object is placed —
     *  the Chest.js L122-123 pattern; `performToolAction`'s `t == null` arm reads it (L1094).
     *  @type {import('../locations/GameLocation.js').GameLocation|null} */
    this.location = null;
    /**
     * `Object.boundingBox` (NetRectangle field, L417-418, default-constructed 0/0/0/0): the
     * footprint the collision sweep and the drawing offset read. The port's rect shape is
     * `{x, y, width, height}` — the one `GameLocation.rectIntersects` (L167-169),
     * `ResourceClump.getBoundingBox` (L439-446) and the host-side `FarmProp.getBoundingBox`
     * (main.js L494-496) already speak. Filled by {@link Object#recalculateBoundingBox} at the
     * end of this constructor (see the ctor's L961-965 comment).
     * @type {{x:number,y:number,width:number,height:number}}
     */
    this.boundingBox = { x: 0, y: 0, width: 0, height: 0 };
    // L887-888: `ItemId = itemId; ResetParentSheetIndex();` — the registry lookup that fills
    // `parentSheetIndex` is unported (Item.cs L382-385, `ItemRegistry.GetData(...).SpriteIndex`),
    // and for vanilla items the sprite index **is** the item id, so the port derives it from the
    // string `itemId` the spec supplied. A null itemId keeps the -1 from Item's constructor (L328);
    // so does an empty one — `Number('')` is 0, not NaN, so the empty string gets its own guard.
    if (this.itemId != null && this.itemId !== '') {
      const parsed = Number(this.itemId);
      // A non-numeric `itemId` — a raw name the host placed, e.g. the demo's `'Boulder'` — parses
      // to NaN, which the source never produces because `ItemRegistry` always resolves a real
      // sprite index (Item.cs L382-385, `ResetParentSheetIndex`). Keep the -1 default rather than
      // store NaN, so the numeric lookup in `themeRegistry.describeObject` simply misses and falls
      // through to `itemId` / `_name`.
      if (!Number.isNaN(parsed)) {
        this.parentSheetIndex = parsed;
      }
    }
    // L912-943: the constructor chain. `itemId == "449" || IsWeeds() || IsTwig()` sets
    // `fragility = 2` (L913-915) and a raw-name `Contains("Fence")` sets the scale (L916-919);
    // `fragility`, `scale`, `IsWeeds` (L6148-6155) and `IsTwig` (L6129-6136) are all unported, so
    // those two arms are inert here (kept as cited comments). The arm with a ported effect is the
    // breakable-stone table (L920-943), which switches on the **string** `itemId` (L922:
    // `switch (itemId)`; L942: the default arm is the plain stone):
    if (this.itemId !== '449' && !this._name.includes('Fence') && this.isBreakableStone()) {
      switch (this.itemId) {
        case '8':
          this.minutesUntilReady = 4; // L924-926
          break;
        case '10':
          this.minutesUntilReady = 8; // L927-929
          break;
        case '12':
          this.minutesUntilReady = 16; // L930-932
          break;
        case '14':
          this.minutesUntilReady = 12; // L933-935
          break;
        case '25':
          this.minutesUntilReady = 8; // L936-938
          break;
        default:
          this.minutesUntilReady = 1; // L939-941
          break;
      }
    }
    // L944-947: `Category == -22` → `scale.Y = 1f`. `scale` is unported; inert.

    // L961-965: `RecalculateBoundingBox()` — the source reaches it through the placement flow
    // (`GameLocation.placeObject` → the `TileLocation` setter L539-546, which recalcs at L544),
    // and `OnObjectAdded` (GameLocation.cs L1272-1276) is what fires that for anything added to a
    // location. The ported `tileLocation` is a plain field with no setter, so the recalc runs here
    // at the end of the constructor instead: same observation point (the spec's tile is known, the
    // object is not yet in `location.objects`). A host that overwrites the plain field afterwards
    // has its stale box repaired by the first `getBoundingBoxAt` read — the write-back at
    // L3102-3105 is exactly that repair path in the source.
    this.recalculateBoundingBox();
  }

  // ---------------------------------------------------------------------- bounding box

  /**
   * `Object.RecalculateBoundingBox()` (L961-965): rebuild the box from `tileLocation` at the
   * 64 px/tile simulation scale. C# L963 reads the `TileLocation` property (the raw field behind
   * it, L537) and L964 assigns `boundingBox.Value = new Rectangle((int)tile.X * 64, (int)tile.Y * 64,
   * 64, 64)` in one write. The port mutates the stored object's four fields in place rather than
   * replacing it, so the NetRectangle-field habit of holding a reference survives (C# replaces the
   * whole `NetRectangle.Value`, but no ported consumer caches the field object itself — they go
   * through `getBoundingBox()`/`getBoundingBoxAt()` or read fields fresh).
   */
  recalculateBoundingBox() {
    this.boundingBox.x = this.tileLocation.x * 64; // L964 (first component)
    this.boundingBox.y = this.tileLocation.y * 64; // L964 (second component)
    this.boundingBox.width = 64; // L964 (`64`)
    this.boundingBox.height = 64; // L964 (`64`)
  }

  /**
   * `Object.GetBoundingBox()` (L3080-3084): reads `tileLocation` (L3082) and **delegates** to
   * `GetBoundingBoxAt((int)tile.X, (int)tile.Y)` (L3083) — not a plain field read. The port keeps
   * the delegation, so the Torch/`(O)590` arm below applies here too, exactly as in C#.
   * @returns {{x:number,y:number,width:number,height:number}}
   */
  getBoundingBox() {
    return this.getBoundingBoxAt(this.tileLocation.x, this.tileLocation.y); // L3082-3083
  }

  /**
   * `Object.GetBoundingBoxAt(int x, int y)` (L3089-3107) — the collision probe's view of the box.
   *
   * C# quirk (quirks.md Q-119): the `x`/`y` parameters are **never read** — both arms assign
   * `bounds.X`/`bounds.Y` from `tileLocation` (L3094-3095 torch arm, L3099-3100 else arm), so a
   * caller probing an arbitrary tile gets the object's *actual* tile's box back. The parameters
   * stay in the ported signature for call-site parity but are unused.
   *
   * The arm condition (L3092) is `(this is Torch && !bigCraftable) || QualifiedItemId == "(O)590"`
   * — note the `(O)590` disjunct applies to **any** object with that qualified id, torch or not.
   * `this is Torch` is a true type test; the port matches it nominally via the `itemType` tag
   * (`this.itemType === 'Torch'`, the Item.js getter), the same pattern `canBeShipped`'s
   * Furniture/Wallpaper exclusion uses (no cross-port `instanceof`). No Torch exists in the demo
   * yet; the arm is
   * ported verbatim so a future torch lands on C# behavior the day one appears. And per the
   * porting rules, `qualifiedItemId` is spec-supplied (Item.js L63-66, default `''`) — never
   * derived from `itemId` — so the mine boulder (`itemId: '78'`) can never trip this arm, same as
   * in C# where `QualifiedItemId` is its own field.
   *
   * Write-back (L3102-3105): C# stores the adjusted box back **only when it differs**
   * (`boundingBox.Value != bounds`, Rectangle value equality over all four fields). The port
   * mirrors that with a four-field compare. `return bounds` (L3106) hands back the struct **copy**;
   * the port returns a fresh object so callers can't corrupt the stored field.
   *
   * @param {number} x unused (Q-119)
   * @param {number} y unused (Q-119)
   * @returns {{x:number,y:number,width:number,height:number}}
   */
  getBoundingBoxAt(x, y) {
    // L3090-3091: `x`/`y` are never read — see Q-119. Kept for call-site parity.
    const bounds = { ...this.boundingBox }; // L3091: local copy of the field (struct semantics)
    if ((this.itemType === 'Torch' && !this.bigCraftable) || this.qualifiedItemId === '(O)590') {
      // L3092-3095: torch (non-big-craftable) or `(O)590` arm — offset +24 on both axes.
      bounds.x = this.tileLocation.x * 64 + 24; // L3094
      bounds.y = this.tileLocation.y * 64 + 24; // L3095
    } else {
      bounds.x = this.tileLocation.x * 64; // L3099
      bounds.y = this.tileLocation.y * 64; // L3100
    }
    if (bounds.x !== this.boundingBox.x || bounds.y !== this.boundingBox.y || bounds.width !== this.boundingBox.width || bounds.height !== this.boundingBox.height) {
      // L3102-3105: write the adjusted box back when it differs (Rectangle `!=` is a full
      // four-field value compare).
      this.boundingBox.x = bounds.x;
      this.boundingBox.y = bounds.y;
      this.boundingBox.width = bounds.width;
      this.boundingBox.height = bounds.height;
    }
    return { ...bounds }; // L3106: struct-copy semantics — a fresh object.
  }

  // ---------------------------------------------------------------------- stone surface

  /**
   * `Object.MinutesUntilReady` (L769-780): plain accessor over the `minutesUntilReady` field.
   * @returns {number}
   */
  get minutesUntilReady() {
    return this._minutesUntilReady; // L772-775
  }

  /** Setter for `Object.MinutesUntilReady` (L776-779). @param {number} value */
  set minutesUntilReady(value) {
    this._minutesUntilReady = value; // L776-779
  }

  /**
   * `Object.IsBreakableStone()` (L6113-6120): true for the litter category (-999) items named
   * exactly "Stone". The name comparison reads the `Name` **display** property (L6117), so a
   * recipe-named stone would fail here even though the constructor's Fence arm reads the raw name.
   * @returns {boolean}
   */
  isBreakableStone() {
    if (this.category === -999) {
      return this.name === 'Stone'; // L6115-6118
    }
    return false; // L6119
  }

  // ---------------------------------------------------------------- tool action (stone path)

  /**
   * `Object.performToolAction(Tool t)` (L1092-1443) — the stone surface only. The single tool
   * argument matches the call sites that reach an `Object` here: `Tool.doFunction`'s object arm
   * (`target.performToolAction(this)`, Tool.js L630) and `Pickaxe.doFunction`'s stone arm.
   *
   * Ported, in source order:
   *   - `isTemporarilyInvisible` early false (L1095-1098);
   *   - the `t == null` arm (L1109-1120): remove the object from its location's `objects` map when
   *     the stored tile entry is this one. `tileObj.Equals(this)` is reference equality here — the
   *     ported classes carry no value-equality override — and the `farmers.Count` gate plus the
   *     radial debris (L1113-1116) are unported;
   *   - the breakable-stone arm (L1121-1137): `damage = upgradeLevel + 1`, the zero-damage table
   *     (`(O)12` at tier 1, `(O)12`/`(O)14` at tier 0 — L1124-1128), `minutesUntilReady -= damage`,
   *     true at `<= 0`, else shake 100 and false. **This is a different damage formula from the one
   *     `Pickaxe.cs` L139 applies to the same object** (`max(1, upgradeLevel + 1) + additionalPower`);
   *     both are ported as written and the divergence is pinned in `references/quirks.md`.
   *   - the dead duplicate stone arm (L1138-1141) and the "Boulder" gate (L1142-1149), kept as
   *     cited comments/code below.
   *
   * Not ported: the `(BC)165` chest branch (L1099-1108 — `heldObject`/`Chest.isEmpty` are unported
   * and the demo's chest is the duck-typed `Chest` class, not an `Object`), the weed arm
   * (L1150-1179), the twig arm (L1182-1191), the supply-crate arm (L1192-1345) and the `Crafting`
   * smash arm (L1346-1442). Every unported arm ends at `return false` (L1442), which is this
   * method's fall-through.
   *
   * @param {object|null} t the tool, or null for the "remove me" call
   * @returns {boolean} true when the object should be removed from the location
   */
  performToolAction(t) {
    // L1094: `GameLocation location = Location;` — read lazily below, the `t == null` arm only.
    if (this.isTemporarilyInvisible) {
      return false; // L1095-1098
    }
    // L1099-1108: the `(BC)165` chest branch. `heldObject` and `Chest.isEmpty`/`clearNulls` are
    // unported, and a chest placed in this demo is the standalone `Chest` class, never an `Object`
    // instance, so the branch can never fire here. Stub, as commented.
    if (t == null) {
      const location = this.location; // L1094 + L1111
      if (location) {
        const tileObj = location.getObjectAt?.(this.tx, this.ty) ?? null; // L1111 TryGetValue
        if (tileObj === this) {
          // L1113-1116: `location.farmers.Count > 0` gates the radial debris (4-10 sprites) —
          // the debris system is unported, so the gate has nothing to guard.
          location.removeObjectAt?.(this.tx, this.ty); // L1117
        }
      }
      return false; // L1119 — removal is not a "break"
    }
    if (this.isBreakableStone() && isKindOf(t, 'Pickaxe')) {
      let damage = (t.upgradeLevel ?? 0) + 1; // L1123: `t.upgradeLevel.Value + 1`
      if (
        (this.qualifiedItemId === '(O)12' && (t.upgradeLevel ?? 0) === 1) ||
        ((this.qualifiedItemId === '(O)12' || this.qualifiedItemId === '(O)14') && (t.upgradeLevel ?? 0) === 0)
      ) {
        damage = 0; // L1124-1127: the crafting stone takes no damage; the "crafting" sound is unported
      }
      this.minutesUntilReady -= damage; // L1129
      if (this.minutesUntilReady <= 0) {
        return true; // L1130-1133
      }
      // L1134: `playNearbySoundAll("hammer")` — sounds are unported.
      this.shakeTimer = 100; // L1135
      return false; // L1136
    }
    // L1138-1141: `if (IsBreakableStone() && t is Pickaxe) return false;` — a duplicate of the arm
    // above, which always returns, so this branch is unreachable in the source too. Kept as a
    // comment; it changes no behaviour.
    if (this._name === 'Boulder' && ((t.upgradeLevel ?? 0) < 4 || !isKindOf(t, 'Pickaxe'))) {
      // L1142-1149: the raw `name` field (L550), unlike `isBreakableStone`'s display name. A
      // boulder shrugs off anything that is not an iridium pickaxe; L1144-1147 plays the hammer
      // sound for a heavy hitter (unported), then refuses either way.
      return false; // L1148
    }
    // L1150-1442: weeds (L1150-1179), twigs (L1182-1191), supply crates (L1192-1345) and the
    // `Crafting` smash (L1346-1442) — all outside this phase's boundary; the method's fall-through
    // is the source's `return false` (L1442).
    return false;
  }

  // ------------------------------------------------------------------------------- tick

  /**
   * `Object.updateWhenCurrentLocation(GameTime time)` (L2644) — the shake-decrement slice of it
   * (L2753-2760), the only part the ported stone surface reads: while `shakeTimer` is positive it
   * loses `time.ElapsedGameTime.Milliseconds` per tick, so the unit here is milliseconds, matching
   * the engine's `updateObjects` pass (main.js L1060-1062) and the source's own `Milliseconds`.
   * The source resets `health = 10` once the timer bottoms out (L2756-2759); `health` is the
   * protected field at L497, outside this phase's stone surface, so the reset is a stub — no
   * ported state reads it. The rest of L2644 (machine animations L2645-2752, `(O)590` sparkle
   * L2761-2765, …) is unported surface.
   * @param {number} deltaMs elapsed milliseconds since the last tick
   * @returns {void}
   */
  updateWhenCurrentLocation(deltaMs) {
    if (this.shakeTimer > 0) {
      this.shakeTimer -= deltaMs; // L2755
      if (this.shakeTimer <= 0) {
        // L2756-2759: `health = 10` — `health` (L497) is unported; nothing in the stone surface
        // reads it, so the reset is dropped and the timer simply stops. Stub, not invention.
        this.shakeTimer = 0; // clamp so the jitter in the painters does not oscillate on negatives
      }
    }
  }

  // ------------------------------------------------------------------------- name / type

  /**
   * `Object.Name` getter (L620-629): a recipe's display name is its name plus " Recipe".
   * @returns {string}
   */
  get name() {
    if (!this.isRecipe) {
      return this._name; // L624-627
    }
    return this._name + ' Recipe'; // L628
  }

  /**
   * `Object.Name` setter (L630-633): stores the base name.
   * @param {string} value
   */
  set name(value) {
    this._name = value;
  }

  /**
   * `Object.Type` (L639-650): plain accessor over the `type` field (L353).
   * @returns {string|null}
   */
  get type() {
    return this._type; // L642-645
  }

  /** Setter for `Object.Type` (L646-649). @param {string|null} value */
  set type(value) {
    this._type = value; // L647-649
  }

  /**
   * `Object.maximumStackSize()` (L5708-5723): three QIDs stack to 1 (L5712-5715), tackle items
   * (category -22) stack to 1 (L5717-5720), everything else stacks to 999 (L5721).
   * @returns {number}
   */
  maximumStackSize() {
    switch (this.qualifiedItemId) {
      case '(O)79':
      case '(O)842':
      case '(O)911':
        return 1; // L5712-5715
      default:
        if (this.category === -22) {
          return 1; // L5717-5720
        }
        return 999; // L5721
    }
  }

  // --------------------------------------------------------------------- shipping gate

  /**
   * `Object.canBeShipped()` (L1624-1632): shippable when it is not a big craftable, has a type that
   * is not "Quest", can be trashed, and is neither Furniture nor Wallpaper. The Furniture and
   * Wallpaper clauses (L1627, L1629) are answered through the `itemType` tag — the fake subclasses
   * the tests supply inherit it from the class name and stand in for the unported classes.
   * @returns {boolean}
   */
  canBeShipped() {
    if (
      !this.bigCraftable &&
      this._type != null &&
      this.type !== 'Quest' &&
      this.canBeTrashed() &&
      this.itemType !== 'Furniture' // L1627: !(this is Furniture)
    ) {
      return this.itemType !== 'Wallpaper'; // L1629: !(this is Wallpaper)
    }
    return false; // L1631
  }

  // -------------------------------------------------------------------------- pricing

  /**
   * `Object.sellToStorePrice(long specificPlayerID = -1L)` (L7203-7224):
   *   - Fence → full `price` (L7205-7208, nominal clause);
   *   - category -22 (tackle) → `price * (1 + quality * 0.25) * ((maxTackleUses - uses) / maxTackleUses)`,
   *     truncated to int (L7209-7212); `FishingRod.maxTackleUses` is unported, so the constant is
   *     read off the item's constructor — the nominal stand-in the fake subclasses supply;
   *   - otherwise `(int)(price * (1 + Quality * 0.25))` (L7213), through the multipliers (L7214),
   *     halved for `(O)493` (L7215-7218), and floored at 1 after the difficulty modifier when
   *     positive (L7219-7222).
   * @param {number} [specificPlayerID=-1]
   * @returns {number}
   */
  sellToStorePrice(specificPlayerID = -1) {
    if (this.itemType === 'Fence') {
      return this.price; // L7205-7208
    }
    if (this.category === -22) {
      const maxTackleUses = this.constructor.maxTackleUses; // L7211: static FishingRod.maxTackleUses, unported
      return Math.trunc(
        this.price * (1 + this.quality * 0.25) * ((maxTackleUses - this.uses) / maxTackleUses)
      ); // L7211 ((int) truncates)
    }
    let salePrice = Math.trunc(this.price * (1 + this.quality * 0.25)); // L7213 ((int) truncates)
    salePrice = this.getPriceAfterMultipliers(salePrice, specificPlayerID); // L7214
    if (this.qualifiedItemId === '(O)493') {
      salePrice /= 2; // L7215-7218
    }
    if (salePrice > 0) {
      salePrice = Math.max(1, salePrice * this.difficultyModifier); // L7219-7222
    }
    return Math.trunc(salePrice); // L7223 ((int) truncates)
  }

  /**
   * `Object.salePrice(bool ignoreProfitMargins = false)` (L7227-7285):
   *   - Fence → full `price` (L7229-7232, nominal clause);
   *   - recipe → `price * 10` (L7233-7236);
   *   - the QID table (L7237-7274) branches on `Game1.year <= 1` — unported, stand-in `GAME_YEAR`
   *     documented at the top of this file; the `> 1` arms are unreachable in this port;
   *   - default: `(int)(price * 2) * (1 + quality * 0.25)`, with the difficulty modifier applied
   *     unless the margins are ignored or don't apply (L7275-7283).
   * @param {boolean} [ignoreProfitMargins=false]
   * @returns {number}
   */
  salePrice(ignoreProfitMargins = false) {
    if (this.itemType === 'Fence') {
      return this.price; // L7229-7232
    }
    if (this.isRecipe) {
      return this.price * 10; // L7233-7236
    }
    switch (this.qualifiedItemId) {
      case '(O)388':
        if (GAME_YEAR <= 1) {
          return 10; // L7239-7243
        }
        return 50; // L7244
      case '(O)390':
        if (GAME_YEAR <= 1) {
          return 20; // L7245-7249
        }
        return 100; // L7250
      case '(O)382':
        if (GAME_YEAR <= 1) {
          return 120; // L7251-7255
        }
        return 250; // L7256
      case '(O)378':
        if (GAME_YEAR <= 1) {
          return 80; // L7257-7261
        }
        return 160; // L7262
      case '(O)380':
        if (GAME_YEAR <= 1) {
          return 150; // L7263-7268
        }
        return 250; // L7269
      case '(O)384':
        if (GAME_YEAR <= 1) {
          return 350; // L7270-7274
        }
        return 750;
      default: {
        let salePrice = Math.trunc(this.price * 2 * (1 + this.quality * 0.25)); // L7277 ((int) truncates)
        if (!ignoreProfitMargins && this.appliesProfitMargins()) {
          salePrice = Math.max(1, Math.trunc(salePrice * this.difficultyModifier)); // L7278-7281
        }
        return Math.trunc(salePrice); // L7282
      }
    }
  }

  /**
   * `Object.appliesProfitMargins()` (L7288-7295): true for category -74 or saplings, otherwise the
   * base's answer. `isSapling()` is unported and duck-typed (no ported item carries it), so a
   * ported item with category -74 applies margins and any other category defers to the base.
   * @returns {boolean}
   */
  appliesProfitMargins() {
    if (this.category !== -74 && !this.isSapling?.()) {
      return super.appliesProfitMargins(); // L7290-7293
    }
    return true; // L7294
  }

  /**
   * `Object.getPriceAfterMultipliers(float startPrice, long specificPlayerID = -1L)`
   * (L7297-7365): every multiplier arm (L7323-7362) keys off professions, events or stats — all
   * unported — so the loop's `saleMultiplier` stays 1 and the method returns `startPrice * 1`. The
   * two bookkeeping lines are kept: `saleMultiplier = Math.Max(saleMultiplier, multiplier)` (L7363)
   * and `startPrice * saleMultiplier` (L7365).
   * @param {number} startPrice
   * @param {number} [specificPlayerID=-1]
   * @returns {number}
   */
  getPriceAfterMultipliers(startPrice, specificPlayerID = -1) {
    const lowerName = this.name.toLowerCase(); // L7299
    const animalGood =
      lowerName.includes('mayonnaise') ||
      lowerName.includes('cheese') ||
      lowerName.includes('cloth') ||
      lowerName.includes('wool'); // L7300 — feeds only the unported profession arms
    let saleMultiplier = 1; // L7301
    // L7302-7364: the farmer loop. Professions (L7323-7350), events (L7351-7358) and the
    // artifact-book stat (L7359-7362) are unported, so every arm is inert and `multiplier` stays 1.
    void animalGood;
    saleMultiplier = Math.max(saleMultiplier, 1); // L7363 with the inert multiplier
    return startPrice * saleMultiplier; // L7365
  }
}