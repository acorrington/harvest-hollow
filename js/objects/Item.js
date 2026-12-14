/**
 * Item.js — the minimal `StardewValley.Item` surface the chest phase needs, ported from
 * `Source Code/StardewValley/Item.cs`.
 *
 * Boundary: `Chest.addItem` (Chest.cs L867-889) is the only reader here, and it needs exactly four
 * things an item can do — say whether it can stack with another (`canStackWith`, Item.cs L720-751),
 * merge a stack into itself and report the overflow (`addToStack`, L504-522), consume itself
 * (`ConsumeStack`, L658-670), and report how big a stack may get (`maximumStackSize`, abstract at
 * L456). Everything else on `Item` — sprites, quality effects, equipment, tooltips — is outside this
 * phase's boundary and stays out.
 *
 * The mining phase adds the two id fields `Object`'s constructor needs: `itemId` (the `NetString` at
 * Item.cs L66-68, behind the `ItemId` property at L168-183) and `parentSheetIndex` (the `NetInt` at
 * L62-64, behind the property at L146-156, set to -1 by the protected constructor at L325-329).
 * `Object`'s breakable-stone table switches on the **string** `itemId` (Object.cs L922-942), and
 * {@link Item#migrateLegacyItemId} (Item.cs L338-341) is the source's own way of deriving one from
 * the other for vanilla items.
 *
 * The port keeps the source's names in lower camel case and its quirks:
 *   - `Stack`'s getter floors at zero (L226: `Math.Max(0, stack.Value)`), and its setter only clamps
 *     to `maximumStackSize()` in game mode 3 (L230-237) — the clamp is a multiplayer guard, and this
 *     port is single-player, so the setter stores what it is given. That is what makes `addToStack`'s
 *     overflow arithmetic (L514-518) reachable at all.
 *   - `addToStack` returns the amount that did NOT fit (L503's doc comment says exactly this), and
 *     answers `otherStack.Stack` untouched when `maxStack == 1` (L522) — a one-stack item never
 *     absorbs anything.
 *   - `ConsumeStack(0)` returns `this` (L660-663), and consuming to zero returns `null` (L664-667) —
 *     the null is how the caller learns the stack is gone.
 *
 * No `instanceof` across ports: `canStackWith`'s `other.GetType() != GetType()` (L722) and the
 * `is X` clauses of `canBeTrashed` are answered by the {@link Item#itemType} tag — the item-side
 * twin of `Tool.toolType` — the same nominal test the rest of the project uses.
 */

/**
 * `StardewValley.Item` (Item.cs L1-...), minimal. An item is a named stack of one qualified id.
 *
 * The C# class is abstract (`maximumStackSize()` at L456 is `abstract`); the JS base answers a default
 * of 1 so a plain record can stand in for it, and a real item subclass overrides it the way
 * `Object.maximumStackSize` does in the source.
 */
export class Item {
  /**
   * @param {object} [spec]
   * @param {string} [spec.name] `Item.Name` (L204-214) — `canStackWith` compares it (L746-749).
   * @param {string} [spec.qualifiedItemId] `Item.QualifiedItemId` (L742-745) — the stack identity.
   * @param {string|null} [spec.itemId=null] `Item.itemId` (the `NetString` at L66-68, behind the
   *   `ItemId` property at L168-183): the unqualified id, a **string** — `Object`'s breakable-stone
   *   table switches on it (Object.cs L922-942). Null on the base; the source's `ItemId` getter
   *   migrates it from `parentSheetIndex` on first read (L172-176), which the port keeps as
   *   {@link Item#migrateLegacyItemId} instead of a lazy getter.
   * @param {number} [spec.parentSheetIndex=-1] `Item.parentSheetIndex` (the `NetInt` at L62-64,
   *   behind the property at L146-156); the protected constructor sets -1 (L325-329).
   * @param {number} [spec.stack=1] `Item.Stack` (L222-239), floored at 0 on read (L226).
   * @param {number} [spec.quality=0] `Item.Quality` (L242-252) — `canStackWith` compares it (L738-741).
   * @param {boolean} [spec.specialItem=false] `Item.specialItem` (L74) — gates `canBeTrashed` (L560-563).
   * @param {boolean} [spec.isRecipe=false] `Item.isRecipe` (L76-77) — `Object.salePrice` prices recipes at
   *   `price * 10` (Object.cs L7233-7235).
   * @param {number} [spec.category=0] `Item.category` (the NetInt at L41, read through the `Category`
   *   property at L115-126) — `Object.appliesProfitMargins` and the tackle formula read it.
   */
  constructor({ name = '', qualifiedItemId = '', itemId = null, parentSheetIndex = -1, stack = 1, quality = 0, specialItem = false, isRecipe = false, category = 0 } = {}) {
    this.name = name;
    this.qualifiedItemId = qualifiedItemId;
    /**
     * `Item.itemId` (L66-68). The source's setter also clears the cached `_qualifiedItemId` (L181);
     * the port never derives `qualifiedItemId` from `itemId` — the spec supplies it directly — so
     * there is no cache to invalidate.
     * @type {string|null}
     */
    this.itemId = itemId;
    /** `Item.parentSheetIndex` (L62-64); -1 from the protected constructor (L328). @type {number} */
    this.parentSheetIndex = parentSheetIndex;
    /** `Item.stack` (the NetInt behind the `Stack` property, L222-239). */
    this._stack = stack;
    /** `Item.quality` (L242-252). */
    this.quality = quality;
    /** `Item.specialItem` (L74): plain bool in the source. */
    this.specialItem = specialItem;
    /** `Item.isRecipe` (L76-77). */
    this.isRecipe = isRecipe;
    /** `Item.category` (NetInt at L41; the `Category` property at L115-126 reads it). */
    this.category = category;
  }

  /**
   * The name the source's `is X` type tests would use for this class — the item-side twin of
   * `Tool.toolType` (Tool.js L180-182). `Item.canBeTrashed` (L557-573) branches on `this is
   * MeleeWeapon` / `is FishingRod` / `is Pan` / `is Slingshot` / `is Tool`, and `Object.canBeShipped`
   * (L1627, L1629) on `is Furniture` / `is Wallpaper`; those classes are not ported, so the checks
   * read this tag instead of `instanceof`. The constructor's name is the tag's default — how the
   * source's own `is` test reads anyway — so a subclass declared in a host, or a fake in the tests,
   * identifies itself for free, and a duck-typed item can claim a kind by declaring the tag
   * outright. Consumers read the tag as the identity, full stop: a plain object literal — whose
   * `constructor.name` is `'Object'` like every `{}` — does not pass for an `Object`, so a
   * stand-in that means `Object` declares the tag (CraftingRecipe.js `isPortableObject`).
   *
   * @returns {string}
   */
  get itemType() {
    return this.constructor.name;
  }

  /**
   * `Item.MigrateLegacyItemId()` (L338-341): set `itemId` to the string form of `parentSheetIndex`,
   * for vanilla items in saves created before 1.6. The source calls it lazily from the `ItemId`
   * getter whenever `itemId` is null (L172-176); the port keeps the field plain and offers this as
   * the cited method, so a host that constructs an item from a sprite index can derive the id the
   * same way the source does.
   * @returns {void}
   */
  migrateLegacyItemId() {
    this.itemId = String(this.parentSheetIndex); // L340: `itemId.Value = ParentSheetIndex.ToString()`
  }

  /**
   * `Item.Stack` getter (L222-227): `Math.Max(0, stack.Value)` — a negative stack reads as zero.
   * @returns {number}
   */
  get stack() {
    return Math.max(0, this._stack);
  }

  /**
   * `Item.Stack` setter (L228-238). The source clamps to `maximumStackSize()` only when
   * `Game1.gameMode == 3` (L230-237) — the multiplayer guard — so single-player stores the value
   * untouched, which is what lets `addToStack` overflow and report the remainder (L514-518).
   * @param {number} value
   */
  set stack(value) {
    this._stack = value;
  }

  /**
   * `Item.maximumStackSize()` (L456): abstract in the source. The base answers 1 — the value every
   * non-stackable item takes — and a subclass overrides it. `canStackWith` refuses to stack anything
   * whose maximum is 1 (L730-733), and `addToStack` refuses to absorb into a 1-stack (L507, L522).
   * @returns {number}
   */
  maximumStackSize() {
    return 1;
  }

  /**
   * `Item.addToStack(Item otherStack)` (L504-522): merge `otherStack` into this stack and report the
   * amount that did not fit (L503). A `maxStack == 1` item absorbs nothing and hands the whole other
   * stack back (L522). The `IsSpawnedObject` fix-up at L510-513 is an `Object`-only quirk with no
   * ported `Object` yet, so it is skipped.
   * @param {Item} otherStack the stack to merge in
   * @returns {number} the amount that could not be added (0 when everything fit)
   */
  addToStack(otherStack) {
    const maxStack = this.maximumStackSize();
    if (maxStack !== 1) {
      this._stack += otherStack.stack;
      if (this._stack > maxStack) {
        const result = this._stack - maxStack;
        this._stack = maxStack;
        return result;
      }
      return 0;
    }
    return otherStack.stack;
  }

  /**
   * `Item.ConsumeStack(int amount)` (L658-670): reduce the stack, answering `null` when it reaches
   * zero and `this` otherwise. `amount == 0` is a no-op that still answers `this` (L660-663). The
   * exhausted branch returns `null` **without zeroing the stack** (L664-667 test before the
   * decrement) — the null return is the only exhaustion signal, and the old stack value stays
   * readable on the dead item.
   * @param {number} amount
   * @returns {Item|null} null when the stack is exhausted
   */
  consumeStack(amount) {
    if (amount === 0) {
      return this;
    }
    if (this.stack - amount <= 0) {
      return null;
    }
    this._stack -= amount;
    return this;
  }

  /**
   * `Item.canStackWith(ISalable other)` (L720-751): the full identity test — same runtime type
   * (L722, answered here by comparing the {@link Item#itemType} tags: an item that declares
   * another's tag stacks with it, the contract a declared tag always carries), both stack sizes
   * above 1 (L730-733), same quality (L738-741), same qualified id (L742-745), same name
   * (L746-749). The `ColoredObject` colour check (L726-729) and the `Object.orderData` check
   * (L734-737) belong to classes that are not ported, and no ported item carries either, so both
   * read as "equal" here.
   * @param {Item|null} other
   * @returns {boolean}
   */
  canStackWith(other) {
    if (!other || other.itemType !== this.itemType) {
      return false; // L722-725
    }
    if (this.maximumStackSize() <= 1 || other.maximumStackSize() <= 1) {
      return false; // L730-733
    }
    if (this.quality !== other.quality) {
      return false; // L738-741
    }
    if (this.qualifiedItemId !== other.qualifiedItemId) {
      return false; // L742-745
    }
    if (this.name !== other.name) {
      return false; // L746-749
    }
    return true;
  }

  /**
   * `Item.resetState()` (L930-932): an empty stub in the source, and `Chest.addItem` calls it on
   * everything it takes (Chest.cs L869). Kept as the stub it is.
   */
  resetState() {}

  // ------------------------------------------------------------- shipping / trash surface

  /**
   * `Item.sellToStorePrice(long specificPlayerID = -1L)` (L529-533): half the sale price. The
   * `specificPlayerID` parameter is shop-discount plumbing with no ported reader, so the port keeps
   * the parameter (documented, unused) and the `/ 2`.
   * @param {number} [specificPlayerID=-1]
   * @returns {number}
   */
  sellToStorePrice(specificPlayerID = -1) {
    return this.salePrice() / 2; // L532
  }

  /**
   * `Item.salePrice(bool ignoreProfitMargins = false)` (L535-539): the base answers -1 — an unpriced
   * item. `Object` overrides it with the real pricing table (Object.cs L7227-7285).
   * @param {boolean} [ignoreProfitMargins=false]
   * @returns {number}
   */
  salePrice(ignoreProfitMargins = false) {
    return -1; // L538
  }

  /**
   * `Item.appliesProfitMargins()` (L541-545): false on the base; `Object` returns true unless the
   * player has the Trader profession (Object.cs L7288-7295, professions unported).
   * @returns {boolean}
   */
  appliesProfitMargins() {
    return false; // L544
  }

  /**
   * `Item.canBeTrashed()` (L557-573): special items are never trashed (L560-563); fishing rod, pan
   * and slingshot always are (L566-569); tools never are (L570); a melee weapon is trashed unless
   * it is a scythe (L564-565, L572). The weapon/rod/pan/slingshot/tool classes are not ported, so
   * the type checks read the {@link Item#itemType} tag — the fake subclasses the tests supply
   * inherit it from the class name, the same pattern `HoeDirt.js` L121-125 uses for unported
   * classes.
   * @returns {boolean}
   */
  canBeTrashed() {
    if (this.specialItem) {
      return false; // L560-563
    }
    if (this.itemType !== 'MeleeWeapon') {
      if (this.itemType === 'FishingRod' || this.itemType === 'Pan' || this.itemType === 'Slingshot') {
        return true; // L566-569
      }
      return this.itemType !== 'Tool'; // L570
    }
    return !this.isScythe?.(); // L572 (unported scythe check, duck-typed)
  }

  /**
   * `Item.canBeShipped()` (L617-621): false on the base. `Object` overrides it (Object.cs
   * L1624-1632) and that override is the shipping bin's gate (ShippingBin.cs L185-186).
   * @returns {boolean}
   */
  canBeShipped() {
    return false; // L620
  }

  /**
   * `Item.onDetachedFromParent()` (L623-627): clears the Netcode parent pointer. With no Netcode
   * ported this is the empty stub the overnight sale calls (Game1.cs L7985, L7996), kept as the
   * stub it is.
   */
  onDetachedFromParent() {}
}

/**
 * `Object`-era stand-in for a plain stackable item: the shape `Chest.addItem` actually receives in
 * this demo (a crop, a forage item). `Object.maximumStackSize` is 999 for ordinary objects in the
 * shipped game; the demo keeps the source's own default-of-1 base and lets the host declare the
 * stack size it wants, which is the one number this phase's tests care about.
 */
export class StackItem extends Item { // audit-ignore-citation: demo stand-in, no C# class by this name
  /** @param {object} [spec] as `Item`, plus `maxStack` for `maximumStackSize()` */
  constructor({ maxStack = 999, ...spec } = {}) {
    super(spec);
    this.maxStack = maxStack;
  }

  /**
   * Override of the source's abstract `Item.maximumStackSize()` (Item.cs L456).
   * @returns {number} the stack ceiling this item was declared with
   */
  maximumStackSize() {
    return this.maxStack;
  }
}
