/**
 * ShippingBin.js — the `StardewValley.Buildings.ShippingBin` port, from
 * `Source Code/StardewValley.Buildings/ShippingBin.cs` (L1-305, read in full) with its lid timing
 * from `Source Code/StardewValley/TemporaryAnimatedSprite.cs` (`update`, L1683-1954).
 *
 * Boundary: the port carries the bin's **state** — the lid's ping-pong frame, the open area the
 * farmer's bounding box is tested against, and the click-to-ship interaction — not its pixels. The
 * lid sprite is reduced to the timing state `TemporaryAnimatedSprite.update` actually moves
 * (`timer`, `currentParentTileIndex`, `pingPongMotion`, `paused`); `showShipment` and `doAction`'s
 * `ItemGrabMenu` are stripped to cited stubs, but every state assignment the host reads
 * (`lastItemShipped`, the bin inventory) stays. Sounds (`doorCreak`, `doorCreakReverse`, `woodyStep`,
 * `backpackIN`, `Ship`, `shwip`) are stripped per the port rules.
 *
 * Tile-space convention: the source's `(tileX - 1) * 64, (tileY - 1) * 64, 256, 192` lid-open area
 * (L44) becomes `(tileX - 1) * ts, (tileY - 1) * ts, 4 * ts, 3 * ts` where `ts` is the **parent
 * location's** `tileSize`, so the area stays comparable with a `Character` bounding box, which is
 * computed in the entity's own `tileSize` space (Character.js L583-596; `GameLocation.js` L46/L199).
 * The demo world runs `tileSize: 16`; tests run `64` and match the source literals exactly.
 */

import { Building } from './Building.js';

/**
 * `StardewValley.Buildings.ShippingBin` (ShippingBin.cs L9). Constructed by the host with the
 * building's tile position and footprint; the lid is initialised in the constructor via `initLid`
 * (L19-23 → L30-46).
 */
export class ShippingBin extends Building {
  /**
   * @param {object} [options] as {@link Building}, plus:
   * @param {object|null} [options.location=null] the parent location, assigned by the host (the
   *   port's answer to `GetParentLocation()`, Building.cs L356-358 — same pattern as
   *   `chest.location = this`). `initLid` reads `location.tileSize` for the open area.
   */
  constructor(options = {}) {
    super(options);
    /**
     * `ShippingBin.farm` (L13): the farm that owns the shared bin. The port stores it as an option
     * instead of resolving `Game1.getFarm()` (L69-72), the same host-assignment pattern as the
     * location. `shipItem`/`leftClicked` read it (L163-165, L186-191).
     * @type {object|null}
     */
    this.farm = options.farm ?? null;
    /**
     * `ShippingBin.shippingBinLid` (L11) as plain timing state — the subset of
     * `TemporaryAnimatedSprite` the lid's behaviour actually reads (see {@link #initLid}).
     * @type {object|null}
     */
    this.lid = null;
    /** `ShippingBin.shippingBinLidOpenArea` (L15, set at L44) in location-pixel space. */
    this.lidOpenArea = null;
    /**
     * `ShippingBin._lidGenerationPosition` (L17, set at L45): the tile the lid was built for; when
     * the building's tiles move, `update` re-inits the lid (L76-95).
     */
    this.lidGenerationPosition = null;
    this.initLid(); // L22
  }

  // ------------------------------------------------------------------------ lid state

  /**
   * `ShippingBin.initLid()` (L30-46): builds the lid sprite state and the open area. The source's
   * sprite literals map to timing state:
   *   - `interval = 20f` (L36) → ms between frame steps,
   *   - `animationLength = 13` (L37) → frames 0..12,
   *   - `paused = true` (L38) → the lid starts closed and still,
   *   - `pingPong = true` / `pingPongMotion = 0` (L41-42) → motion starts undefined; `open`/`close`
   *     set it to 1/-1 (L113, L127),
   *   - `holdLastFrame = true` (L34) → kept as a flag; under ping-pong the `holdLastFrame` clamp at
   *     TemporaryAnimatedSprite.cs L1937-1952 never fires (the reversal at L1880-1891 clamps first),
   *     so it is inert state, catalogued in quirks.
   * `destroyable = false` (L35) is sprite lifecycle plumbing with no ported equivalent.
   * The open area (L44) scales by the parent location's `tileSize` per the header convention.
   */
  initLid() {
    this.lid = {
      /** `TemporaryAnimatedSprite.timer` (L1731 accumulates ms). */
      timer: 0,
      /** `TemporaryAnimatedSprite.currentParentTileIndex` (L1868) — the frame, 0..12. */
      currentParentTileIndex: 0,
      /** `TemporaryAnimatedSprite.pingPongMotion` (L42: starts 0). */
      pingPongMotion: 0,
      /** `TemporaryAnimatedSprite.paused` (L38: starts true). */
      paused: true,
      /** `TemporaryAnimatedSprite.pingPong` (L41). */
      pingPong: true,
      /** `TemporaryAnimatedSprite.interval` (L36), in ms. */
      interval: 20,
      /** `TemporaryAnimatedSprite.animationLength` (L37). */
      animationLength: 13,
      /** `TemporaryAnimatedSprite.holdLastFrame` (L34) — inert under ping-pong, kept as state. */
      holdLastFrame: true,
    };
    const ts = this.location?.tileSize ?? 64; // L44 literals scaled by the location's tile size
    /** `ShippingBin.shippingBinLidOpenArea` (L44): `(tileX-1)*64, (tileY-1)*64, 256, 192`. */
    this.lidOpenArea = {
      x: (this.tileX - 1) * ts,
      y: (this.tileY - 1) * ts,
      width: 4 * ts, // 256 / 64
      height: 3 * ts, // 192 / 64
    };
    /** `ShippingBin._lidGenerationPosition` (L45). */
    this.lidGenerationPosition = { x: this.tileX, y: this.tileY };
  }

  // -------------------------------------------------------------------------- per-frame

  /**
   * `ShippingBin.Update(GameTime)` (L66-96), in the host's seconds-delta convention:
   * 1. farm resolution (L69-72) is host-assigned, so nothing to do;
   * 2. lid generation check (L76): while the lid matches the building's tiles, test each farmer's
   *    bounding box against the open area (L79-86) — any hit opens the lid; no hit closes it
   *    (L87-90);
   * 3. tick the lid (L91);
   * 4. tiles moved → re-init the lid (L95).
   * @param {number} deltaSeconds the engine's per-tick delta (converted to ms at L1731's convention)
   */
  update(deltaSeconds) {
    if (this.lid == null) {
      this.initLid(); // L95 fallback
      return;
    }
    if (
      this.lidGenerationPosition.x === this.tileX &&
      this.lidGenerationPosition.y === this.tileY // L76
    ) {
      let opening = false;
      const farmers = this.location?.farmers ?? [];
      for (const farmer of farmers) {
        // L79-86: a farmer's bounding box intersecting the open area opens the lid. The farmer's
        // box is in the farmer's own pixel space (Character.js L583-596) — comparable because the
        // open area is built from the same location's tileSize.
        const box = farmer.getBoundingBox?.();
        if (box && this.intersectsRect(box, this.lidOpenArea)) {
          this.openShippingBinLid(); // L83
          opening = true; // L84
        }
      }
      if (!opening) {
        this.closeShippingBinLid(); // L87-90
      }
      this.updateShippingBinLid(deltaSeconds * 1000); // L91 (ms per TemporaryAnimatedSprite L1731)
      return;
    }
    this.initLid(); // L95
  }

  /**
   * Plain rectangle overlap — the port of `Rectangle.Intersects`, used for the farmer-box vs
   * open-area test (ShippingBin.cs L81) and `Building.intersects` (Building.cs L2158-2182).
   * @param {{x:number,y:number,width:number,height:number}} a
   * @param {{x:number,y:number,width:number,height:number}} b
   * @returns {boolean}
   */
  intersectsRect(a, b) {
    return (
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
    ); // Building.cs L2160-2181
  }

  /**
   * `ShippingBin.openShippingBinLid()` (L105-116): set `pingPongMotion = 1`, unpause. The
   * `doorCreak` sound behind the L109-112 gate is stripped.
   */
  openShippingBinLid() {
    if (this.lid != null) {
      this.lid.pingPongMotion = 1; // L113
      this.lid.paused = false; // L114
    }
  }

  /**
   * `ShippingBin.closeShippingBinLid()` (L118-130): only starts closing when the frame is above 0
   * (L121) — a lid already at frame 0 stays put. Sets `pingPongMotion = -1`, unpauses; the
   * `doorCreakReverse` sound (L123-126) is stripped.
   */
  closeShippingBinLid() {
    if (this.lid != null && this.lid.currentParentTileIndex > 0) {
      this.lid.pingPongMotion = -1; // L127
      this.lid.paused = false; // L128
    }
  }

  /**
   * `ShippingBin.updateShippingBinLid(GameTime)` (L132-147): pause checks first, then the sprite
   * tick.
   *   - fully open **and** still moving up → pause at the top (L134-137);
   *   - frame 0 **and** still moving down → pause at the bottom (L138-145, `woodyStep` stripped);
   *   - then `shippingBinLid.update(time)` (L146).
   * @param {number} elapsedMs the tick's elapsed milliseconds
   */
  updateShippingBinLid(elapsedMs) {
    if (this.isShippingBinLidOpen(true) && this.lid.pingPongMotion === 1) {
      this.lid.paused = true; // L134-137
    } else if (this.lid.currentParentTileIndex === 0 && this.lid.pingPongMotion === -1) {
      this.lid.paused = true; // L138-145 (sound stripped)
    }
    this.tickLid(elapsedMs); // L146 → TemporaryAnimatedSprite.update timing
  }

  /**
   * The lid sprite's timing core, ported from `TemporaryAnimatedSprite.update`
   * (TemporaryAnimatedSprite.cs L1683-1954), reduced to what a ping-pong lid moves:
   *   - a paused sprite returns at L1685-1688, **before** the timer accrues at L1731 — so the timer
   *     is frozen while paused and a resume steps exactly the frames the unpaused time earns;
   *   - `timer += elapsedMs` (L1731);
   *   - while `timer > interval` (L1866): advance `currentParentTileIndex += pingPongMotion`
   *     (L1868) and `timer -= interval` (L1916);
   *   - ping-pong reversal (L1880-1908): the source compares sprite sourceRect-X bounds; in JS the
   *     same ends are frame bounds — at the top end (frame would reach `animationLength`, L1882-1891)
   *     set `pingPongMotion = -1` and clamp back to `animationLength - 1`; at the bottom end
   *     (frame < 0, L1892-1896) set `pingPongMotion = 1` and clamp to 0.
   * The `holdLastFrame` clamp (L1937-1952) is inert under ping-pong because the reversal clamps
   * first, so it never runs; the flag stays on the lid state (quirks).
   * @param {number} elapsedMs
   */
  tickLid(elapsedMs) {
    const lid = this.lid;
    if (lid == null) {
      return;
    }
    if (lid.paused) {
      return; // L1685-1688: a paused sprite returns before the timer accrues (L1731)
    }
    lid.timer += elapsedMs; // L1731
    while (lid.timer > lid.interval) {
      lid.timer -= lid.interval; // L1916
      lid.currentParentTileIndex += lid.pingPongMotion; // L1868
      if (lid.pingPong) {
        if (lid.currentParentTileIndex >= lid.animationLength) {
          // L1882-1891: top end — reverse downward, clamp back inside the strip.
          lid.pingPongMotion = -1;
          lid.currentParentTileIndex = lid.animationLength - 1;
        } else if (lid.currentParentTileIndex < 0) {
          // L1892-1896: bottom end — reverse upward, clamp to frame 0.
          lid.pingPongMotion = 1;
          lid.currentParentTileIndex = 0;
        }
      }
    }
  }

  /**
   * `ShippingBin.isShippingBinLidOpen(bool requiredToBeFullyOpen = false)` (L149-156): frame ≥ 1
   * when "open", frame ≥ `animationLength - 1` (12) when "fully open".
   * @param {boolean} [requiredToBeFullyOpen=false]
   * @returns {boolean}
   */
  isShippingBinLidOpen(requiredToBeFullyOpen = false) {
    if (
      this.lid != null &&
      this.lid.currentParentTileIndex >=
        (requiredToBeFullyOpen ? this.lid.animationLength - 1 : 1) // L151
    ) {
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------- shipping

  /**
   * `ShippingBin.shipItem(Item i, Farmer who)` (L158-172): pull the item out of the farmer's
   * inventory, put it in the farm's shipping bin, record it as `lastItemShipped`. The
   * `showShipment` throw animation (L164, L198-257) is stripped to a stub; `Game1.player` at
   * L166-169 is the demo's single farmer, so `who` stands in for it.
   *
   * The source null-guards L163 (`farm?.getShippingBin(who).Add(i)`) but not the very next line
   * (L165 `farm.lastItemShipped = i`), so a null `farm` is a NullReferenceException in the source.
   * This port guards the whole method instead: with no farm there is no bin to ship into, so it
   * does nothing and leaves `i` in the farmer's inventory — pulling it out first would silently
   * lose the item. Same reading as the siblings, `showShipment` (L200-203) and `leftClicked`
   * (L186), which both treat `farm == null` as "do nothing".
   * @param {object|null} i the item to ship
   * @param {object} who the farmer shipping it
   */
  shipItem(i, who) {
    if (this.farm == null) return; // the source's L165 would NPE on a null farm; see docblock
    if (i != null) {
      who.removeItemFromInventory(i); // L162
      this.farm.getShippingBin(who).add(i); // L163
      this.showShipment(i, false); // L164 (animation stripped; see stub)
      this.farm.lastItemShipped = i; // L165
      if (who.activeItem == null) {
        // L166-170: showNotCarrying is HUD chrome (stripped); Halt keeps the farmer still.
        who.halt?.();
      }
    }
  }

  /**
   * `ShippingBin.showShipment(Item item, bool playThrowSound = true)` (L198-257): the throw sprite,
   * the item-fade sprite and the sounds are all pixels/sound and are stripped per the port rules.
   * The only state it feeds other systems is the shipped-item bookkeeping, and that lives on the
   * caller (`shipItem` L165 sets `farm.lastItemShipped`), so the stub keeps the signature and the
   * `farm == null` early-out (L200-203).
   * @param {object} item
   * @param {boolean} [playThrowSound=true]
   */
  showShipment(item, playThrowSound = true) {
    if (this.farm == null) {
      return; // L200-203
    }
    // L204-256 stripped: temporarySprites, sounds, ItemRegistry lookups, ColoredObject colouring.
  }

  // --------------------------------------------------------------------- interaction

  /**
   * `Building.CanLeftClick(int x, int y)` (Building.cs L912-916 overridden by ShippingBin.cs
   * L174-180): the hit rect is the building footprint shifted **up** one tile and extended to cover
   * the shifted row — `Y -= 64`, `Height += 64` (L177-178), scaled by the location's tile size so
   * the hit area matches the drawn lid.
   * @param {{x:number,y:number}} point location-pixel coordinates
   * @returns {boolean}
   */
  canLeftClick(point) {
    const ts = this.location?.tileSize ?? 64; // L176 literals scaled by the location
    const hitRect = {
      x: this.tileX * ts,
      y: this.tileY * ts - ts, // L177: hit_rect.Y -= 64
      width: this.tilesWide * ts,
      height: this.tilesHigh * ts + ts, // L178: hit_rect.Height += 64
    };
    return (
      point.x >= hitRect.x &&
      point.x < hitRect.x + hitRect.width &&
      point.y >= hitRect.y &&
      point.y < hitRect.y + hitRect.height // L179: hit_rect.Contains
    );
  }

  /**
   * `ShippingBin.leftClicked()` (L182-196): clicking the bin with a shippable active item ships it
   * when the farmer stands within 2 tiles of the bin's front. Gates, in source order:
   *   - `item?.canBeShipped()` truthy (L184-186);
   *   - `farm != null` (L186);
   *   - `Vector2.Distance(Game1.player.Tile, (tileX + 0.5, tileY)) <= 2` (L186) — the demo's single
   *     farmer stands in for `Game1.player`.
   * On success: `ActiveItem = null` (removes the item, L188), the item goes into the bin (L190),
   * `lastItemShipped` is set (L191), `showShipment` runs (L192, stripped) and the click is consumed
   * (L193). `showNotCarrying` (L189) is HUD chrome and is stripped.
   * @returns {boolean} whether the click was consumed
   */
  leftClicked(player) {
    const item = player?.activeItem ?? null; // L184 (Game1.player → the demo's farmer)
    const shippable = item?.canBeShipped();
    if (shippable === true && this.farm != null) {
      // L185-186 gates
      const tile = player.tile ?? { x: 0, y: 0 };
      const dx = tile.x - (this.tileX + 0.5);
      const dy = tile.y - this.tileY;
      const distance = Math.sqrt(dx * dx + dy * dy); // L186: Vector2.Distance(...) <= 2f
      if (distance <= 2) {
        player.activeItem = null; // L188: setter with null removes the active item (Farmer.cs L1652-1683)
        this.farm.getShippingBin(player).add(item); // L190
        this.farm.lastItemShipped = item; // L191
        this.showShipment(item); // L192 (animation stripped)
        return true; // L193
      }
    }
    return super.leftClicked(); // L195 → Building.leftClicked (Building.cs L918-921), false
  }

  /**
   * `ShippingBin.doAction(Vector2 tileLocation, Farmer who)` (L259-285): the right-click branch
   * opens an `ItemGrabMenu` (L267-272) — a menu with no ported counterpart — so the whole menu path
   * is stripped, cited here. The tile-gate state (construction finished, clicked tile is the front
   * row, L261) stays readable for later phases, and the `Game1.player.FacingDirection == 1` halt
   * (L277-280) is kept on the ported farmer because it is player state, not menu state.
   * @param {{x:number,y:number}} tileLocation the clicked tile
   * @param {object} who the interacting farmer
   * @returns {boolean} always `false` in this port (the menu path is stripped); `Building` has no
   *   base `doAction`, so the L284 fallback is a cited no-op.
   */
  doAction(tileLocation, who) {
    if (
      this.daysOfConstructionLeft <= 0 &&
      tileLocation.x >= this.tileX &&
      tileLocation.x <= this.tileX + 1 &&
      tileLocation.y === this.tileY // L261
    ) {
      // L263-266: the source asks whether a right-click just happened; with the ItemGrabMenu
      // stripped (L267-283) there is nothing to open, so the branch falls through.
      if (who?.facingDirection === 1) {
        who.halt?.(); // L277-280: facing down → stop, player state kept
      }
    }
    return false; // L284 fallback (Building has no doAction in this port)
  }

  // ------------------------------------------------------------------------- per-day

  /**
   * `ShippingBin.resetLocalState()` (L53-64): the source keeps the lid if it exists (L56-59) and
   * re-inits it otherwise (L60-63). Ported literally.
   */
  resetLocalState() {
    super.resetLocalState(); // L55 (Building.cs L905-910, empty)
    if (this.lid != null) {
      // L56-59: keep the existing lid and open area.
    } else {
      this.initLid(); // L60-63
    }
  }

  // ------------------------------------------------------------------------ drawing

  /**
   * `ShippingBin.draw(SpriteBatch)` (L293-304) has no pixels here, but its state gates are read by
   * the host's own drawing: the bin draws only when `!isMoving` (L295) and the lid only when the lid
   * exists and `daysOfConstructionLeft <= 0` (L298-302). Exposed as a question the host asks.
   * @returns {boolean} whether the host should draw the bin's lid
   */
  shouldDrawLid() {
    return !this.isMoving && this.lid != null && this.daysOfConstructionLeft <= 0; // L295, L298
  }
}