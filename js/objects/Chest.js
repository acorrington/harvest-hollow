/**
 * Chest.js — `StardewValley.Objects.Chest`, ported from `Source Code/StardewValley.Objects/Chest.cs`
 * (1,405 lines, read in full). This is the first `StardewValley.Objects` class in the project.
 *
 * Boundary. This phase ports the chest's **state and logic**: the lid-frame clock, the capacity and
 * stacking rules of `addItem`, the interaction branches of `checkForAction`, the tool answer of
 * `performToolAction`, the item flow of `dumpContents`, and the per-frame `updateWhenCurrentLocation`
 * — plus the minimal `Inventory` and `Item` stacking surface they need (`Inventory.js`, `Item.js`).
 *
 * What is deliberately NOT here, per the ignore list in the port skill:
 *   - `SpriteBatch` / `draw` (Chest.cs L1242-1394): the host paints the lid frame from
 *     `currentLidFrame`; the port exposes the number, never the pixels.
 *   - `Game1` globals and multiplayer: `NetInt`/`NetBool`/`NetRef`/`NetMutex`/`NetEvent0` fields are
 *     plain JS values, `Game1.player` calls are duck-typed on `who`, and the mutex is a local stub
 *     (see {@link Chest#getMutex}).
 *   - `StardewValley.Menus/*`: `ShowMenu` (L919-952), `OpenMiniShippingMenu` (L846-850),
 *     `grabItemFromChest` (L857-865) and `grabItemFromInventory` (L954-978) are menu wiring. The
 *     *state* they set (`frameCounter`, the lock, the item hand-off) is kept; the menus are not.
 *   - Audio: every `playSound`/`localSound` line is kept as a comment where a flag was set beside it.
 *   - `StardewValley.Network.ChestHit` (L36-37, L117-148, L336-377) and the kick animation
 *     (L97-103, L1041-1073): the hit-timer sync and the shove-across-tiles kick have no demo
 *     equivalent; `shakeTimer` still decays (L1076-1083) because the host reads it.
 *   - The separate-wallet split (`separateWalletItems`, L53, L993-1001) and the global-inventory
 *     indirection (`globalInventoryId`, L112, L987-990): both need `Game1.player.team`, which does
 *     not exist here. The branches are kept as comments at their call sites.
 *
 * The base class. `Container.cs` and `BigCraftable.cs` are absent from the local decompile (see
 * `references/source-map.md`), so the `Object` surface Chest actually uses is ported as fields here,
 * each cited to `Object.cs`: `shakeTimer` (L469), `health` (L497, `= 10`), `canBeSetDown` (L356,
 * set true by the big-craftable constructor L861-862), `bigCraftable` (set true there too, L862),
 * and `performToolAction`'s base shape (L1092-1180), of which a plain chest satisfies none of the
 * type branches — so the base call inside {@link Chest#performToolAction} answers `false`, the same
 * as the source for a chest that is not a weed, twig or breakable stone.
 *
 * Type tests are nominal, never `instanceof`: `t is Pickaxe` (L452) reads `t.toolType === 'Pickaxe'`,
 * `t is MeleeWeapon` (L391, L431) reads `t.toolType === 'MeleeWeapon'`, the same stand-in pattern
 * `Tool.js` already uses for `HoeDirt.performToolAction`.
 */

import { Inventory } from './Inventory.js';

/**
 * `Chest.SpecialChestTypes` (Chest.cs L22-32). The obsolete `Mill` value (L29-30) is kept because
 * the enum carries it, with the source's own note.
 * @enum {string}
 */
export const SPECIAL_CHEST_TYPES = Object.freeze({
  None: 'None',
  MiniShippingBin: 'MiniShippingBin',
  JunimoChest: 'JunimoChest',
  AutoLoader: 'AutoLoader',
  Enricher: 'Enricher',
  /** `[Obsolete("This value is only used in mobile versions of the game.")]` (Chest.cs L29). */
  Mill: 'Mill',
  BigChest: 'BigChest',
});

/**
 * `StardewValley.Objects.Chest` (Chest.cs L20).
 *
 * A chest is an `Object` with an `Inventory` and a lid. The lid is the whole animation: the source
 * counts sprite frames, and this port counts the same frames — `currentLidFrame` walks from
 * `startingLidFrame` to `getLastLidFrame()` one frame at a time, paced by `frameCounter`.
 */
export class Chest {
  /**
   * `Chest.capacity` (Chest.cs L34): the default slot count. `getActualCapacity` (L891-905) is the
   * real answer per special type; this constant is what the source declares and what the default
   * branch of `getActualCapacity` returns (L903).
   * @type {number}
   */
  static capacity = 36;

  /**
   * @param {object} [spec]
   * @param {boolean} [spec.playerChest=false] `Chest.playerChest` (L62): the cabin-chest flag. A
   *   player chest opens to a menu and never dumps itself; a placed chest auto-dumps when its lid
   *   reaches the last frame (L1151-1155).
   * @param {{ x: number, y: number }} [spec.tileLocation] `Chest.TileLocation` (L233): the tile the
   *   chest sits on, in tiles. The host's `placeObject` keys on `tx`/`ty`, so both are kept.
   * @param {string} [spec.itemId='130'] the chest's item id; `"130"` is the wooden chest the source
   *   defaults to (L232, L251).
   * @param {Item[]|null} [spec.items=null] starting contents, for the giftbox-style constructor
   *   (L279-295).
   * @param {boolean} [spec.giftbox=false] `Chest.giftbox` (L69).
   * @param {number} [spec.giftboxIndex=0] `Chest.giftboxIndex` (L73).
   * @param {boolean} [spec.giftboxIsStarterGift=false] `Chest.giftboxIsStarterGift` (L76).
   */
  constructor({
    playerChest = false,
    tileLocation = { x: 0, y: 0 },
    itemId = '130',
    items = null,
    giftbox = false,
    giftboxIndex = 0,
    giftboxIsStarterGift = false,
  } = {}) {
    // --- The four constructors, merged (Chest.cs L226-295) -----------------------------
    // L226-230 (the parameterless one) sets Name "Chest" and type "interactive"; L232-249 and
    // L251-267 (the placed ones) set type "Crafting"; L269-277 (the explicit-lid one) is not
    // represented — the demo has no chest with a hand-built lid; L279-295 (the items one) sets
    // type "interactive" and the giftbox fields. The demo places chests, so the placed shape is
    // the default and the rest are flags on the same object.
    /** `Object.Name` (Chest.cs L228, L235, L254, L281). */
    this.name = 'Chest';
    /**
     * `Object.type` (Chest.cs L229, L236, L255, L282). The constructor **kind** decides it, not the
     * flags: the placed constructors say "Crafting" even for a player chest (L236 runs before the
     * L237-243 branch), and only the items constructor says "interactive" (L282). `giftbox` is a
     * parameter of the items constructor, so it never changes the answer on its own.
     */
    this.type = items !== null ? 'interactive' : 'Crafting';
    /** `Object.QualifiedItemId` — the host reads it for `setSpecialChestType` (L549) and the pickaxe
     *  break (L452). Kept as the raw id; the `(BC)` prefix is added where the source adds it. */
    this.itemId = itemId;

    /** `Chest.tileLocation` (L233, L294), in tiles. */
    this.tileLocation = { x: tileLocation.x, y: tileLocation.y };
    /** The host's tile key, mirroring `tileLocation` — `GameLocation.placeObject` reads `tx`/`ty`. */
    this.tx = tileLocation.x;
    this.ty = tileLocation.y;
    /** `Object.Location` (Chest.cs L397, L474, L637): set by the host when the chest is placed. */
    this.location = null;

    // --- Lid frames (Chest.cs L40-47) ---------------------------------------------------
    /** `Chest.startingLidFrame` (L40): the closed lid's sprite frame, 501 by default. */
    this.startingLidFrame = 501;
    /** `Chest.lidFrameCount` (L42): 5 frames for a player chest, 3 for everything else (L246, L265,
     *  L288). */
    this.lidFrameCount = 5;
    /** `Chest.currentLidFrame` (L44): the frame being drawn/animed right now. */
    this.currentLidFrame = 0;
    /** `Chest.frameCounter` (L47): the animation clock. `-1` means "not animating". */
    this.frameCounter = -1;

    // --- Flags (Chest.cs L62-88) ---------------------------------------------------------
    /** `Chest.playerChest` (L62). */
    this.playerChest = playerChest;
    /** `Chest.fridge` (L65): only changes the open sound (L788). */
    this.fridge = false;
    /** `Chest.giftbox` (L69): interact and the contents arrive directly, then the chest is gone. */
    this.giftbox = giftbox;
    /** `Chest.giftboxIndex` (L73). */
    this.giftboxIndex = giftboxIndex;
    /** `Chest.giftboxIsStarterGift` (L76). */
    this.giftboxIsStarterGift = giftboxIsStarterGift;
    /** `Chest.dropContents` (L82): when true, `dumpContents` drops items as debris instead of
     *  handing them to the player (L673-688). */
    this.dropContents = false;
    /** `Chest.synchronized` (L88): the multiplayer sync flag. Nothing in this port sets it true, but
     *  four branches read it (L643, L689, L799, L1037), so it is kept as the source keeps it. */
    this.synchronized = false;
    /** `Chest.specialChestType` (L109) and its property (L151-161). */
    this.specialChestType = SPECIAL_CHEST_TYPES.None;
    /** `Chest.globalInventoryId` (L112): the team-global inventory indirection. Needs
     *  `Game1.player.team`, which is not ported, so it stays empty and {@link Chest#getItemsForPlayer}
     *  never takes that branch (L987-990). */
    this.globalInventoryId = null;

    // --- The base `Object` surface Chest uses (Object.cs) ---------------------------------
    /** `Object.shakeTimer` (Object.cs L469): milliseconds of shake left; the host reads it. */
    this.shakeTimer = 0;
    /** `Object.health` (Object.cs L497): reset to 10 when the shake ends (Chest.cs L1081). */
    this.health = 10;
    /** `Object.canBeSetDown` (Object.cs L356, set true by the big-craftable constructor L861-862). */
    this.canBeSetDown = true;
    /** `Object.bigCraftable` (Object.cs L862): true for a player chest (Chest.cs L241, L260, L275). */
    this.bigCraftable = playerChest;

    // --- Contents (Chest.cs L51, L191) ----------------------------------------------------
    /** `Chest.netItems` → `Chest.Items` (L51, L191): the chest's inventory. */
    this.items = new Inventory(items);

    // --- Multiplayer-only state, kept as the inert fields the source declares --------------
    /** `Chest.separateWalletItems` (L53): per-player wallets for the mini shipping bin. Needs
     *  `Game1.player.team.useSeparateWallets` (L994), which is not ported. */
    this.separateWalletItems = new Map();
    /** `Chest.tint` / `Chest.playerChoiceColor` (L56, L59): draw-only colours, no ported reader. */
    this.tint = null;
    this.playerChoiceColor = null;
    /** `Chest._shippingBinFrameCounter` (L91) and `Chest._farmerNearby` (L94): the mini shipping
     *  bin's proximity lid animation (L1087-1113, L1166-1209). Kept because `updateWhenCurrentLocation`
     *  and `actionOnPlayerEntry` branch on them; the bin itself is a later phase. */
    this._shippingBinFrameCounter = 0;
    this._farmerNearby = false;
    /** `Chest.kickStartTile` / `localKickStartTile` / `kickProgress` (L97-103): the shove-across-tiles
     *  kick animation. Not ported (see the boundary note); `updateWhenCurrentLocation` keeps the
     *  `kickProgress = -1` reset (L1072) so the field means the same thing it does in the source. */
    this.kickProgress = -1;
    /** `Chest.mailToAddOnItemDump` (L85): mail system, not ported; `dumpContents` keeps the branch
     *  as a comment (L700-703). */
    this.mailToAddOnItemDump = null;

    /** `Chest.mutex` (L115): the local stand-in for `NetMutex` — see {@link Chest#getMutex}. */
    this.mutex = new LocalMutex();

    // --- The constructor bodies, in the source's order ------------------------------------
    if (playerChest) {
      // L237-243 / L256-262: a player chest's lid starts one frame past its parent sheet index.
      this.startingLidFrame = this.parentSheetIndex + 1;
      this.bigCraftable = true; // L241, L260
      this.canBeSetDown = true; // L242, L261
    } else if (!giftbox) {
      // L246, L265: the placed constructors set 3 for any non-player chest. L286-288: the items
      // constructor sets 3 **only when it is not a giftbox** — a giftbox keeps the field's default
      // of 5 (L42). A placed chest is never a giftbox (the flag has no parameter there), so the
      // merged condition reproduces every constructor that exists.
      this.lidFrameCount = 3;
    }
    if (giftbox) {
      // L283-285: the giftbox constructor's own fields.
      this.giftbox = true;
      this.giftboxIndex = giftboxIndex;
      this.giftboxIsStarterGift = giftboxIsStarterGift;
    }
    this.setSpecialChestType(); // L248
    this.resetLidFrame(); // L297-300: the source's constructors leave `currentLidFrame` at 0 and
    // `fixLidFrame` (L304-307) repairs it on the first update; resetting here is the same repair,
    // one step earlier, so a chest reads correctly before its first tick.
  }

  /**
   * `Object.ParentSheetIndex` for a chest: the numeric part of the item id, which is what
   * `Chest.cs` L240 reads (`startingLidFrame = ParentSheetIndex + 1`). `"130"` → 130.
   * @returns {number} the parsed index, or -1 when the id has no digits
   */
  get parentSheetIndex() {
    const match = /-?\d+/.exec(this.itemId);
    return match ? parseInt(match[0], 10) : -1;
  }

  // ---------------------------------------------------------------------------------------
  // The lid clock (Chest.cs L297-332)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.resetLidFrame()` (L297-300): park the lid on its starting frame.
   */
  resetLidFrame() {
    this.currentLidFrame = this.startingLidFrame;
  }

  /**
   * `Chest.fixLidFrame()` (L302-327): repair a lid frame that drifted out of a legal state.
   *
   * The quirks this keeps, because each one looks like a bug until you read the line:
   *   - A frame of exactly `0` is always illegal and snaps back to `startingLidFrame` (L304-307) —
   *     0 is not a lid frame, it is "unset".
   *   - The mini shipping bin is exempt from every repair below (L308-311): its lid is driven by
   *     proximity, not by the menu, so a stale frame here is not stale.
   *   - A player chest with the lock held by **someone else** (`IsLocked() && !IsLockHeld()`,
   *     L314-317) snaps to the **last** frame — the chest is open for them, so this client must not
   *     draw it closed. A player chest with **no** lock (L318-321) snaps to the **starting** frame.
   *   - A placed chest only snaps to the last frame when it is *already* on the starting frame and
   *     the lock is held elsewhere (L323-326) — the one case where "closed" and "open by another
   *     player" are indistinguishable without the lock state.
   */
  fixLidFrame() {
    if (this.currentLidFrame === 0) {
      this.currentLidFrame = this.startingLidFrame; // L304-307
    }
    if (this.specialChestType === SPECIAL_CHEST_TYPES.MiniShippingBin) {
      return; // L308-311
    }
    if (this.playerChest) {
      if (this.getMutex().isLocked() && !this.getMutex().isLockHeld()) {
        this.currentLidFrame = this.getLastLidFrame(); // L314-317
      } else if (!this.getMutex().isLocked()) {
        this.currentLidFrame = this.startingLidFrame; // L318-321
      }
    } else if (
      this.currentLidFrame === this.startingLidFrame &&
      this.getMutex().isLocked() &&
      !this.getMutex().isLockHeld()
    ) {
      this.currentLidFrame = this.getLastLidFrame(); // L323-326
    }
  }

  /**
   * `Chest.getLastLidFrame()` (L329-332): the fully-open frame — `startingLidFrame + lidFrameCount - 1`.
   * For the default placed chest that is 501 + 3 - 1 = 503.
   * @returns {number}
   */
  getLastLidFrame() {
    return this.startingLidFrame + this.lidFrameCount - 1;
  }

  // ---------------------------------------------------------------------------------------
  // Tools (Chest.cs L379-467)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.performToolAction(Tool t)` (L379-467): what a swing gets back from this chest.
   *
   * The two halves are different animals:
   *   - A **player chest** refuses every tool that is not a heavy, non-melee hitter, and even then
   *     only shakes and syncs a hit — it never breaks (L385-451, and the `return false` at L450).
   *   - A **placed chest** breaks under a pickaxe only when it is empty, closed (`currentLidFrame`
   *     on the last frame) and not mid-animation (`frameCounter == -1`) (L452-465), and answers
   *     `true` so the caller removes it.
   *
   * The `t.getLastFarmerToUse() != Game1.player` guard (L381-384) is kept nominally: a tool last
   * used by someone else does nothing to this chest. In this port there is one farmer, so the guard
   * passes; the clause stays because the mines phase will have more users.
   *
   * @param {import('../tools/Tool.js').Tool|null} t
   * @param {import('../characters/Farmer.js').Farmer} [player] the farmer the swing belongs to
   *   (`Game1.player`, L381, L398)
   * @returns {boolean} true when the chest should be removed by the caller
   */
  performToolAction(t, player = null) {
    // L381-384: a tool belonging to another farmer does nothing here.
    if (t?.getLastFarmerToUse?.() != null && t.getLastFarmerToUse() !== player) {
      return false;
    }
    if (this.playerChest) {
      // L385-451: the player-chest branch.
      if (t == null) {
        return false; // L387-390
      }
      // L391-394: a melee weapon or anything that is not a heavy hitter is refused outright.
      if (t.toolType === 'MeleeWeapon' || !t.isHeavyHitter()) {
        return false;
      }
      // L395-449: the base call. A plain chest is not a weed, twig or breakable stone
      // (Object.cs L1121, L1138, L1150, L1182), so the base answers false and this whole block
      // is skipped in the source too — kept as the call it is, with the base's answer inline.
      if (this.basePerformToolAction(t)) {
        // L397-448: the hit-sync block. `HitTimerInstance` (L432, L436) is the ChestHit network
        // timer, not ported; `shakeTimer = 100` (L435) is kept because the host reads it, and the
        // kick/move sync (L363-373 via `HandleChestHit`) has no demo equivalent.
        this.shakeTimer = 100; // L435
        // L436: `HitTimerInstance.Milliseconds = 10000` — the 10-second "recently hit" window for
        // the chest-hit kick. Not ported (no ChestHitTimer), so the window simply does not exist.
      }
      return false; // L450: a player chest never breaks from a tool.
    }
    // L452-465: the placed-chest break. A pickaxe, the lid already fully open, no animation running,
    // and nothing inside — then the chest is destroyed and the caller removes it.
    if (
      t?.toolType === 'Pickaxe' &&
      this.currentLidFrame === this.getLastLidFrame() &&
      this.frameCounter === -1 &&
      this.isEmpty()
    ) {
      // L454: `Location.playSound("woodWhack")` — audio, not ported.
      // L455-463: the eight splinter sprites and the radial debris — `SpriteBatch`/`Game1` effects,
      // not ported. The host paints its own burst from the `true` this method returns.
      return true; // L464
    }
    return false; // L466
  }

  /**
   * The base `Object.performToolAction` (Object.cs L1092-1180) as a plain chest answers it: every
   * branch is a type test — breakable stone (L1121, L1138), Boulder (L1142), weeds (L1150), twigs
   * (L1182), supply crates (L1192) — and a chest satisfies none, so the base falls through to
   * `false`. The `(BC)165` kiln-holding-a-chest branch (L1099-1108) needs a held object, which no
   * ported chest has. Kept as the stub the source reduces to for this class, cited so the day a
   * chest grows a held object the reader knows where the real branches live.
   * @param {import('../tools/Tool.js').Tool} _t
   * @returns {boolean} always false for a plain chest
   */
  basePerformToolAction(_t) {
    return false;
  }

  // ---------------------------------------------------------------------------------------
  // Special types and capacity (Chest.cs L547-565, L891-905)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.SetSpecialChestType()` (L547-565): the item id picks the special type. The switch is on
   * `QualifiedItemId`, so the port compares the `(BC)`-prefixed id the registry would hand back.
   */
  setSpecialChestType() {
    const qualified = this.qualifiedItemId;
    switch (qualified) {
      case '(BC)BigChest':
      case '(BC)BigStoneChest':
        this.specialChestType = SPECIAL_CHEST_TYPES.BigChest; // L551-554
        break;
      case '(BC)248':
        this.specialChestType = SPECIAL_CHEST_TYPES.MiniShippingBin; // L555-557
        break;
      case '(BC)256':
        this.specialChestType = SPECIAL_CHEST_TYPES.JunimoChest; // L558-560
        break;
      case '(BC)275':
        this.specialChestType = SPECIAL_CHEST_TYPES.AutoLoader; // L561-563
        break;
      default:
        // L564: no case matches, and the type stays whatever it was — the source has no `else`.
        break;
    }
  }

  /**
   * `Chest.GetActualCapacity()` (L891-905): the slot count for this chest's special type. The
   * default is `Chest.capacity` (L34, L903); the shipping bin and Junimo chest hold 9, the
   * enricher 1, the big chest 70.
   * @returns {number}
   */
  getActualCapacity() {
    switch (this.specialChestType) {
      case SPECIAL_CHEST_TYPES.MiniShippingBin:
      case SPECIAL_CHEST_TYPES.JunimoChest:
        return 9; // L895-897
      case SPECIAL_CHEST_TYPES.Enricher:
        return 1; // L898-899
      case SPECIAL_CHEST_TYPES.BigChest:
        return 70; // L900-901
      default:
        return 36; // L902-903
    }
  }

  /**
   * `Chest.QualifiedItemId` for a chest: the `(BC)` prefix the item registry gives a big craftable.
   * `setSpecialChestType` (L549) and the draw branches (L1257) read it, so the port builds it the
   * same way instead of storing a second id field.
   * @returns {string}
   */
  get qualifiedItemId() {
    return `(BC)${this.itemId}`;
  }

  // ---------------------------------------------------------------------------------------
  // Contents (Chest.cs L857-889, L980-1028)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.getItemsForPlayer()` (L980-1007): the inventory this chest's items live in.
   *
   * The three indirections are all `Game1.player.team` territory and are not ported: the global
   * inventory id (L987-990), the separate-wallet split for the mini shipping bin (L993-1001), and
   * the shared Junimo chest (L1003-1004). A plain chest — the only kind this demo places — falls
   * through to its own `Items` (L1006), which is what this port returns.
   * @returns {Inventory}
   */
  getItemsForPlayer() {
    return this.items;
  }

  /**
   * `Chest.isEmpty()` (L1009-1023): whether the chest holds anything. The mini shipping bin's
   * wallet sweep (L1011-1021) needs `Game1.player.team.useSeparateWallets`, which is not ported,
   * so the plain test — no items in the player's inventory (L1022) — is the whole answer here.
   * @returns {boolean}
   */
  isEmpty() {
    return !this.getItemsForPlayer().hasAny();
  }

  /**
   * `Chest.clearNulls()` (L1025-1028): sweep the null slots out of the inventory.
   */
  clearNulls() {
    this.getItemsForPlayer().removeEmptySlots();
  }

  /**
   * `Chest.addItem(Item item)` (L867-889): put an item into the chest, stacking first and only
   * then spending a slot.
   *
   * The order is the quirk worth pinning: the stack sweep runs over **every** slot (L872-882) and
   * each merge can overflow — `addToStack` reports what did not fit (Item.cs L503-522) and
   * `ConsumeStack` removes exactly that much from the incoming stack (L876-877), so a half-full
   * chest absorbs a partial stack and the remainder keeps looking for a slot. Only when the sweep
   * is done does the capacity test run (L883-887), and it compares the **slot count** (including
   * any nulls) against `getActualCapacity()` — not the stack count. A chest that is full of nulls
   * is full. The answer is the leftover item, or `null` when everything fit (L879, L886, L888).
   *
   * @param {import('./Item.js').Item} item
   * @returns {import('./Item.js').Item|null} the part that did not fit, or null when all of it did
   */
  addItem(item) {
    item.resetState(); // L869
    this.clearNulls(); // L870
    const itemList = this.getItemsForPlayer(); // L871
    for (let i = 0; i < itemList.count; i++) {
      // L872-882: the stack sweep.
      if (itemList.items[i] != null && itemList.items[i].canStackWith(item)) {
        const toRemove = item.stack - itemList.items[i].addToStack(item); // L876
        if (item.consumeStack(toRemove) == null) {
          return null; // L877-880: the whole stack fit.
        }
      }
    }
    if (itemList.count < this.getActualCapacity()) {
      itemList.add(item); // L883-886
      return null;
    }
    return item; // L888: no slot left, the item comes back.
  }

  // ---------------------------------------------------------------------------------------
  // Interaction (Chest.cs L744-855)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.getMutex()` (L744-755): the lock that decides who may edit this chest.
   *
   * The source hands back a team-global mutex for a global inventory (L746-749) or the shared
   * Junimo chest (L750-753), and the chest's own `NetMutex` otherwise (L754). Neither global exists
   * here, so every chest answers its own local stub — see {@link LocalMutex} for what the stub
   * keeps of the network semantics.
   * @returns {LocalMutex}
   */
  getMutex() {
    // L746-753: the global-inventory and Junimo branches need `Game1.player.team`, not ported.
    return this.mutex; // L754
  }

  /**
   * `Chest.checkForAction(Farmer who, bool justCheckingForActivity)` (L758-844): what interacting
   * with the chest does.
   *
   * The three branches, in the source's order:
   *   - A **giftbox** dumps its contents straight to the player and the chest is gone (L766-772,
   *     and the removal at L829-842 once it is empty).
   *   - A **player chest** only opens on a right-click (L775-778 — `Game1.didPlayerJustRightClick`
   *     is input polling, so the host passes the answer in as `justRightClicked`), takes the lock,
   *     and starts the lid animation toward the menu (L779-792).
   *   - A **placed chest** opens its lid when it is closed and idle (L796-807), or hands over one
   *     item at a time while it is open (L808-827).
   *
   * And then the removal that binds them: an empty non-player chest (or any empty giftbox) is
   * removed from the world the moment its contents run out (L829-842) — the splinter sprites and
   * debris are not ported, the removal is.
   *
   * @param {import('../characters/Farmer.js').Farmer} who the farmer interacting
   * @param {object} [options]
   * @param {boolean} [options.justCheckingForActivity=false] L760-763: the "is there anything to
   *   do here" probe, which answers true for any chest.
   * @param {boolean} [options.justRightClicked=false] L775: the host's answer to
   *   `Game1.didPlayerJustRightClick`, for the player-chest branch.
   * @returns {boolean} true — the source always takes the press (L843).
   */
  checkForAction(who, { justCheckingForActivity = false, justRightClicked = false } = {}) {
    if (justCheckingForActivity) {
      return true; // L760-763
    }
    const location = this.location; // L764
    const items = this.getItemsForPlayer(); // L765
    if (this.giftbox) {
      // L766-772: the giftbox branch. `Game1.player.Halt()` and `freezePause = 1000` are the
      // farmer's own clocks — `who.halt()` is the ported equivalent; the port's `Farmer` carries no
      // `freezePause` field (its pause is `pauseTimeMs`, the host's clock), so the freeze write is
      // duck-typed and skipped until a host provides the field; the "Ship" sound (L770) is audio.
      who?.halt?.();
      if (who && 'freezePause' in who) who.freezePause = 1000; // L769
      this.dumpContents(who);
    } else if (this.playerChest) {
      // L773-793: the player-chest branch.
      if (!justRightClicked) {
        return false; // L775-778: a left click does nothing to a player chest.
      }
      // L779-792: the lock is taken and the callback runs inside it. The stub's `requestLock` runs
      // the callback immediately (see {@link LocalMutex}), which is the single-player equivalent of
      // the network grant.
      this.getMutex().requestLock(() => {
        if (this.specialChestType === SPECIAL_CHEST_TYPES.MiniShippingBin) {
          this.openMiniShippingMenu(); // L781-784: menu, not ported — the stub is a no-op.
        } else {
          this.frameCounter = 5; // L787: start the lid animation.
          // L788: `Game1.playSound(fridge ? "doorCreak" : "openChest")` — audio, not ported.
          who?.halt?.(); // L789
          if (who && 'freezePause' in who) who.freezePause = 1000; // L790
        }
      });
    } else {
      // L794-828: the placed-chest branch.
      if (this.currentLidFrame === this.startingLidFrame && this.frameCounter <= -1) {
        // L796-807: closed and idle — open the lid.
        // L798: `location.playSound("openChest")` — audio, not ported.
        if (this.synchronized) {
          // L799-802: the sync path fires `openChestEvent` under the lock. The event is a Netcode
          // broadcast, not ported; the local answer is the same callback the event would run.
          this.getMutex().requestLock(() => this.performOpenChest());
        } else {
          this.performOpenChest(); // L805
        }
      } else if (
        this.currentLidFrame === this.getLastLidFrame() &&
        items.count > 0 &&
        !this.synchronized
      ) {
        // L808-827: open, with something inside — hand over the first item.
        const item = items.items[0]; // L810
        items.removeAt(0); // L811
        // L812-815: `Game1.mine?.chestConsumed()` — the mine's own counter, not ported.
        // L816: `who.addItemByMenuIfNecessaryElseHoldUp(item)` — the menu-or-hold-up hand-off.
        // The host decides where the item goes; the port hands it over and reports it.
        this.onItemTaken?.(item, who);
        // L817-826: the ItemGrabMenu cleanup wiring — menus, not ported.
      }
    }
    if (items.count === 0 && (!this.playerChest || this.giftbox)) {
      // L829-842: the removal. An empty placed chest (or any empty giftbox) leaves the world.
      // L831: `location.removeObject(TileLocation, showDestroyedObject: false)`.
      location?.removeObjectAt?.(this.tx, this.ty);
      // L832: `location.playSound("woodWhack")` — audio, not ported.
      // L833-841: the eight splinter sprites and the radial debris — effects, not ported.
    }
    return true; // L843
  }

  /**
   * `Chest.OpenMiniShippingMenu()` (L846-850): the mini shipping bin's menu. Menus are not ported,
   * so this is the stub the source reduces to without `Game1.activeClickableMenu` — the sound
   * (L848) and `ShowMenu` (L849) are both menu/audio territory.
   */
  openMiniShippingMenu() {
    // L848: `Game1.playSound("shwip")` — audio, not ported.
    // L849: `ShowMenu()` — menus, not ported.
  }

  /**
   * `Chest.performOpenChest()` (L852-855): start the lid animation. This is what the source's
   * `openChestEvent` runs (L215), and what the placed-chest branch calls directly (L805).
   */
  performOpenChest() {
    this.frameCounter = 5; // L854
  }

  // ---------------------------------------------------------------------------------------
  // Dumping (Chest.cs L635-742)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.dumpContents()` (L635-742): empty the chest, giving every item to the player.
   *
   * The gates, in the source's order:
   *   - No location, nothing happens (L637-641).
   *   - A synchronized chest owned by someone else is not dumped here (L643-646) — the sync flag
   *     is kept, the multiplayer check is not.
   *   - The dump runs when there is something to dump **and** the lock is held locally or the chest
   *     is not a player chest (L647) — a locked player chest belongs to whoever opened it.
   *
   * Inside the loop (L659-709) the source sets a temp-data flag (L665), special-cases the
   * `(O)434` starter gift (L666-672), drops debris when `dropContents` is set (L673-688), or hands
   * the item to the player (L689-699). The hand-off is the host's: this port calls
   * `onItemTaken` per item, exactly where `addItemByMenuIfNecessaryElseHoldUp` (L698) sits. The
   * mail, Caldera and quest lines (L653-657, L700-707) are systems that do not exist here.
   *
   * After the loop: the inventory is cleared (L710-711), the mine is told (L712, not ported), the
   * grab-menu cleanup is wired (L713-722, menus), the player gains experience (L724, `Game1.player`
   * — the host's clock), and a giftbox removes itself from the world (L725-741).
   *
   * @param {import('../characters/Farmer.js').Farmer} [who] the farmer receiving the items
   *   (`Game1.player`, L698)
   */
  dumpContents(who = null) {
    const location = this.location; // L637
    if (location == null) {
      return; // L638-641
    }
    const items = this.items; // L642: `IInventory items = Items;` — the chest's own inventory, not
    // `GetItemsForPlayer()` (the two differ only for global/shared chests, which are not ported).
    if (
      this.synchronized &&
      (this.getMutex().isLocked() || !this.isMasterGame()) &&
      !this.getMutex().isLockHeld()
    ) {
      // L643-646: the synchronized-chest guard. `Game1.IsMasterGame` is a multiplayer constant,
      // so the port answers true and the branch reduces to the lock test.
      return;
    }
    if (items.count > 0 && (this.getMutex().isLockHeld() || !this.playerChest)) {
      // L647-648: the dump gate.
      // L649-658: the starter-gift quest wiring — quests and the FarmHouse, not ported.
      for (const item of items.items) {
        // L659-709: the per-item loop.
        if (item == null) {
          continue; // L661-664
        }
        // L665: `item.SetTempData("FromStarterGiftBox", true)` — temp data, not ported.
        // L666-672: the `(O)434` starter-gift eat/mail special case — mail and eating, not ported.
        if (this.dropContents) {
          // L673-688: debris drop. `Game1.createItemDebris` is an effect, not ported; the Volcano
          // nut-drop switch (L676-687) is a location system that does not exist here.
        } else if (!this.synchronized || this.getMutex().isLockHeld()) {
          // L689-699: the hand-off to the player.
          // L691: `item.onDetachedFromParent()` — parent tracking, not ported.
          // L692-695: the ItemGrabMenu branch — menus, not ported.
          this.onItemTaken?.(item, who); // L698: `who.addItemByMenuIfNecessaryElseHoldUp(item)`
          // L700-707: mail and Caldera lines — not ported.
        }
      }
      items.clear(); // L710
      this.clearNulls(); // L711
      // L712: `Game1.mine?.chestConsumed()` — the mine, not ported.
      // L713-722: the ItemGrabMenu cleanup wiring — menus, not ported.
    }
    // L724: `Game1.player.gainExperience(5, 25 + Game1.CurrentMineLevel)` — the farmer's clock and
    // the mine's depth, neither ported; the host owns experience.
    if (this.giftbox) {
      // L725-741: the giftbox removes itself once dumped.
      // L727-731: the opening sprite — effects, not ported.
      // L732-736: the `netObjects` check and the broadcast — multiplayer; the local removal is
      // `location.removeObject(TileLocation, showDestroyedObject: false)` (L735).
      if (location.getObjectAt?.(this.tx, this.ty) === this) {
        location.removeObjectAt?.(this.tx, this.ty); // L735
      } else {
        // L739: `location.temporarySprites.Add(sprite)` — the sprite, not ported.
      }
    }
  }

  /**
   * The single-player stand-in for `Game1.IsMasterGame` (Chest.cs L643): this port has one game
   * and it is the master, so the flag is constant-true — the same reason `isLocalPlayer` is kept
   * as a constant in `characters/Farmer.js`.
   * @returns {boolean} true
   */
  isMasterGame() {
    return true;
  }

  // ---------------------------------------------------------------------------------------
  // The frame clock (Chest.cs L1030-1164)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.updateWhenCurrentLocation(GameTime time)` (L1030-1164): one tick of the chest.
   *
   * The order is the source's, and it matters:
   *   1. The synchronized poll and the kick animation (L1037-1073) — neither ported; the kick's
   *      `kickProgress = -1` reset (L1072) is kept so the field keeps its meaning.
   *   2. `fixLidFrame()` (L1074) and the mutex update (L1075) — the lid is repaired before anything
   *      reads it.
   *   3. The shake decay (L1076-1083): `shakeTimer` counts down in milliseconds and `health` snaps
   *      back to 10 when it runs out.
   *   4. The hit timer (L1084) — not ported.
   *   5. The lid animation, which splits by chest kind:
   *      - A **player chest** counts `frameCounter` down toward the menu (L1115-1131) and closes
   *        again when the menu goes away (L1132-1138). The mini shipping bin's proximity lid
   *        (L1087-1113) is kept as the state it drives.
   *      - A **placed chest** opens one frame at a time and, when the lid reaches the last frame,
   *        **dumps its contents by itself** (L1151-1155) — this is the auto-dump, and it is why a
   *        placed chest never needs a menu. The hold at the last frame is `frameCounter = 15`
   *        (L1157 + L1161), not 10: the source adds 5 more ticks when the lid lands.
   *
   * @param {number} deltaTimeMs the frame's elapsed milliseconds (`time.ElapsedGameTime`, L1062,
   *   L1078)
   */
  updateWhenCurrentLocation(deltaTimeMs) {
    const environment = this.location; // L1032
    if (environment == null) {
      return; // L1033-1036
    }
    // L1037-1040: the synchronized `openChestEvent` poll — Netcode, not ported.
    // L1041-1073: the kick animation — not ported. The reset below keeps `kickProgress` meaningful.
    this.kickProgress = -1; // L1072
    this.fixLidFrame(); // L1074
    this.getMutex().update(environment); // L1075: the stub's update is a no-op (see LocalMutex).
    if (this.shakeTimer > 0) {
      // L1076-1083: the shake decay, in milliseconds.
      this.shakeTimer -= deltaTimeMs; // L1078
      if (this.shakeTimer <= 0) {
        this.health = 10; // L1081
      }
    }
    // L1084: `hitTimerInstance?.Update(time)` — the ChestHit timer, not ported.
    if (this.playerChest) {
      // L1085-1139: the player-chest clock.
      if (this.specialChestType === SPECIAL_CHEST_TYPES.MiniShippingBin) {
        // L1087-1113: the mini shipping bin's proximity lid. The state machine is kept exactly —
        // a farmer arriving opens the lid over five ticks, one leaving closes it — because
        // `actionOnPlayerEntry` (L1216-1219) drives it and the shipping-bin phase will read it.
        this.updateFarmerNearby();
        if (this._shippingBinFrameCounter > -1) {
          this._shippingBinFrameCounter -= 1; // L1092
          if (this._shippingBinFrameCounter <= 0) {
            this._shippingBinFrameCounter = 5; // L1095
            if (this._farmerNearby && this.currentLidFrame < this.getLastLidFrame()) {
              this.currentLidFrame += 1; // L1096-1099
            } else if (!this._farmerNearby && this.currentLidFrame > this.startingLidFrame) {
              this.currentLidFrame -= 1; // L1100-1103
            } else {
              this._shippingBinFrameCounter = -1; // L1104-1107
            }
          }
        }
        if (this.activeMenu() == null && this.getMutex().isLockHeld()) {
          this.getMutex().releaseLock(); // L1110-1113
        }
      } else if (this.frameCounter > -1 && this.currentLidFrame < this.getLastLidFrame() + 1) {
        // L1115-1131: opening toward the menu.
        this.frameCounter -= 1; // L1117
        if (this.frameCounter <= 0 && this.getMutex().isLockHeld()) {
          // L1118-1130
          if (this.currentLidFrame === this.getLastLidFrame()) {
            this.showMenu(); // L1122: menus, not ported — the stub is a no-op.
            this.frameCounter = -1; // L1123
          } else {
            this.frameCounter = 5; // L1127
            this.currentLidFrame += 1; // L1128
          }
        }
      } else if (
        ((this.frameCounter === -1 && this.currentLidFrame > this.startingLidFrame) ||
          this.currentLidFrame >= this.getLastLidFrame()) &&
        this.activeMenu() == null &&
        this.getMutex().isLockHeld()
      ) {
        // L1132-1138: the menu went away while the lid was open — close it.
        this.getMutex().releaseLock(); // L1134
        this.currentLidFrame = this.getLastLidFrame(); // L1135
        this.frameCounter = 2; // L1136
        // L1137: `environment.localSound("doorCreakReverse")` — audio, not ported.
      }
    } else {
      // L1140-1163: the placed chest's clock.
      if (this.frameCounter <= -1 || this.currentLidFrame > this.getLastLidFrame()) {
        return; // L1142-1145: idle, or already past the last frame.
      }
      this.frameCounter -= 1; // L1146
      if (this.frameCounter > 0) {
        return; // L1147-1150: still counting down to the next frame.
      }
      if (this.currentLidFrame === this.getLastLidFrame()) {
        // L1151-1156: the lid has landed — dump the chest and stop. This is the auto-dump.
        this.dumpContents();
        this.frameCounter = -1; // L1154
        return;
      }
      this.frameCounter = 10; // L1157: the hold between frames.
      this.currentLidFrame += 1; // L1158
      if (this.currentLidFrame === this.getLastLidFrame()) {
        this.frameCounter += 5; // L1159-1162: the last frame gets five extra ticks of hold.
      }
    }
  }

  /**
   * The host's answer to `Game1.activeClickableMenu == null` (Chest.cs L1110, L1132): whether a
   * clickable menu is open. This port has no menus, so the chest reads the host's flag when it has
   * one and answers "no menu" otherwise — which is the state every ported chest lives in.
   * @returns {object|null} null, always, until a menu phase exists
   */
  activeMenu() {
    return this.location?.activeClickableMenu ?? null;
  }

  /**
   * `Chest.ShowMenu()` (L919-952): open the ItemGrabMenu for this chest. Menus are not ported, so
   * this is the stub the source reduces to without `Game1.activeClickableMenu` — the per-type menu
   * construction (L922-946) and the old-menu carry-over (L947-951) are both menu territory. The
   * call site (L1122) keeps its line so the day a menu phase arrives, this is where it lands.
   */
  showMenu() {
    // L919-952: menus, not ported.
  }

  /**
   * `Chest.UpdateFarmerNearby(bool animate)` (L1166-1209): the mini shipping bin's proximity lid.
   *
   * A farmer within one tile (Chebyshev, L1174) opens the bin; one leaving closes it. The change is
   * only acted on when the flag actually flips (L1180-1183), and the flip restarts the five-tick
   * frame counter (L1185). With `animate: false` the lid snaps instead of walking (L1186-1197) —
   * that is what `actionOnPlayerEntry` uses (L1218). The creak sounds (L1202, L1206) are audio.
   *
   * @param {boolean} [animate=true]
   */
  updateFarmerNearby(animate = true) {
    const location = this.location; // L1168
    let shouldOpen = false; // L1169
    const curTile = this.tileLocation; // L1170
    for (const farmer of location?.farmers ?? location?.characters ?? []) {
      // L1171-1179: any farmer within one tile, in either axis. The source walks
      // `location.farmers` (GameLocation's farmer list); this port keeps every character in
      // `location.characters`, so the duck-typed read accepts either.
      const playerTile = farmer.tilePoint;
      if (Math.abs(playerTile.x - curTile.x) <= 1 && Math.abs(playerTile.y - curTile.y) <= 1) {
        shouldOpen = true;
        break;
      }
    }
    if (shouldOpen === this._farmerNearby) {
      return; // L1180-1183: nothing changed.
    }
    this._farmerNearby = shouldOpen; // L1184
    this._shippingBinFrameCounter = 5; // L1185
    if (!animate) {
      // L1186-1197: snap the lid instead of animating it.
      this._shippingBinFrameCounter = -1; // L1188
      this.currentLidFrame = shouldOpen ? this.getLastLidFrame() : this.startingLidFrame; // L1189-1196
    } else if (this.gameMode() !== 6) {
      // L1198-1208: the creak sounds — audio, not ported. `Game1.gameMode != 6` is the
      // "not in a cutscene" gate, kept as the host's mode check.
    }
  }

  /**
   * The host's answer to `Game1.gameMode` (Chest.cs L1198): the current game phase byte. The port
   * reads the host's phase when it has one and answers the source's boot phase otherwise.
   * @returns {number} the host's game mode, or 0 (`Title`) when the host has none
   */
  gameMode() {
    return this.location?.gameMode ?? 0;
  }

  // ---------------------------------------------------------------------------------------
  // Entry (Chest.cs L1212-1226)
  // ---------------------------------------------------------------------------------------

  /**
   * `Chest.actionOnPlayerEntry()` (L1212-1226): what happens when the player walks into the
   * chest's location.
   *
   * The base call (L1214) is `Object.actionOnPlayerEntry`, which for a plain chest does nothing
   * ported. Then: repair the lid (L1215), snap the mini shipping bin's lid to its proximity state
   * without animating (L1216-1219), reset the kick (L1220-1221), and — the quirk worth pinning —
   * an **empty placed chest parks its lid on the last frame** (L1222-1225): an empty chest is
   * drawn open, because there is nothing to hide.
   */
  actionOnPlayerEntry() {
    // L1214: `base.actionOnPlayerEntry()` — nothing ported on a plain chest.
    this.fixLidFrame(); // L1215
    if (this.specialChestType === SPECIAL_CHEST_TYPES.MiniShippingBin) {
      this.updateFarmerNearby(false); // L1216-1219
    }
    this.kickProgress = -1; // L1220
    // L1221: `localKickStartTile = null` — the kick, not ported.
    if (!this.playerChest && this.getItemsForPlayer().count === 0) {
      this.currentLidFrame = this.getLastLidFrame(); // L1222-1225
    }
  }
}

/**
 * The local stand-in for `NetMutex` (Chest.cs L115).
 *
 * The source's mutex is a network lock: `RequestLock` sends a request and runs its callback when
 * the grant arrives, `IsLocked` means "someone holds it", and `IsLockHeld` means "*this* client
 * holds it". With one client there is no "someone else", so the stub collapses the two states:
 *   - `requestLock(fn)` takes the lock and runs `fn` immediately — the single-player grant is
 *     synchronous, which is why {@link Chest#checkForAction}'s player-chest branch reads the same
 *     as L779-792.
 *   - `isLocked()` and `isLockHeld()` answer the same boolean, so the `IsLocked() && !IsLockHeld()`
 *     branches in `fixLidFrame` (L314, L323) simply never fire here — they are kept, cited, and
 *     inert, the way the port skill says to keep a clause whose system is not ported.
 *   - `update()` (L1075) is a no-op: there is no network tick to service.
 */
export class LocalMutex {
  constructor() {
    /** Whether the lock is taken. */
    this.locked = false;
  }

  /** `NetMutex.IsLocked()` (Chest.cs L314, L323, L606, L643): whether anyone holds the lock. */
  isLocked() {
    return this.locked;
  }

  /** `NetMutex.IsLockHeld()` (Chest.cs L314, L323, L643, L689, L1118, L1132): whether *this* client
   * holds it. With one client, the same as {@link LocalMutex#isLocked}. */
  isLockHeld() {
    return this.locked;
  }

  /**
   * `NetMutex.RequestLock(Action)` (Chest.cs L347, L779, L801): take the lock and run the callback.
   * The source's grant is asynchronous and networked; here it is immediate, which is the
   * single-player truth.
   * @param {() => void} callback
   */
  requestLock(callback) {
    this.locked = true;
    callback();
  }

  /** `NetMutex.ReleaseLock()` (Chest.cs L375, L1112, L1134): give the lock up. */
  releaseLock() {
    this.locked = false;
  }

  /** `NetMutex.Update(GameLocation)` (Chest.cs L1075): the network tick. Nothing to service. */
  update(_location) {}
}
