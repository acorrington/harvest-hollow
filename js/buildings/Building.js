/**
 * Building.js — the minimal `StardewValley.Buildings.Building` surface the shipping-bin phase needs,
 * ported from `Source Code/StardewValley.Buildings/Building.cs` (fields L55-234, parent location
 * L355-369, size-from-data L508-509, interaction L905-921, geometry L2094-2182, move hooks
 * L2409-2413).
 *
 * Boundary: the phase ports one building (`ShippingBin`), so the base class carries only what a
 * placed building must own — its tile footprint, whether it can be clicked, and the geometry the
 * shipping bin's lid-open check uses. Construction, movement animation, day-cycle events, and the
 * Netcode layer stay out; `daysOfConstructionLeft` and `isMoving` are ported as plain state the
 * host writes, because `ShippingBin` reads both (ShippingBin.cs L68, L293-304).
 *
 * The port keeps the source's names in lower camel case and its quirks:
 *   - `tilesWide` / `tilesHigh` come from the `BuildingData.Size` table (L508-509), which is a
 *     content table with no ported counterpart, so the constructor takes them as options (default 1,
 *     cited to L221-222 where the constructor stores them) and the demo placement documents its own
 *     size choice.
 *   - `isMoving` is a backing field with a setter pair (L181-202): setting it `true` calls
 *     `OnStartMove()` (L2409-2410) and setting it `false` calls `OnEndMove()` (L2411-2412), both
 *     empty hooks in the source, kept as empty hooks here.
 *   - `GetBoundingBox()` (L2153-2156) is a source literal in the game's 64px tile space; the port
 *     scales by the **parent location's** `tileSize` (`this.location.tileSize`), matching the
 *     convention `GameLocation.js` L46/L199 established, so a building sitting in the demo's 16px
 *     world stays comparable to a `Character` bounding box computed in that location's space
 *     (`Character.getBoundingBox()` uses the entity's own `tileSize`, Character.js L583-596).
 *   - The parent location is assigned by the host — as the `location` constructor option or by
 *     assignment (`building.location = this`), the same pattern as `chest.location = this`,
 *     mirroring `GetParentLocation()` (L356-358) — buildings do not find their own location in the
 *     port. `ShippingBin.initLid()` runs in the constructor and reads `location.tileSize` for the
 *     lid-open area, so a scaled world must pass the location as an option.
 */

/**
 * `StardewValley.Buildings.Building` (Building.cs L46), minimal. A tile-footprint obstacle the
 * shipping bin derives from; no drawing, no save data.
 */
export class Building {
  /**
   * @param {object} [options]
   * @param {number} [options.tileX=0] `Building.tileX` (L58-61) — the building's anchor tile.
   * @param {number} [options.tileY=0] `Building.tileY` (L62-65).
   * @param {number} [options.tilesWide=1] `Building.tilesWide` (L66-68), set from `BuildingData.Size`
   *   in the source (L508-509); the unported content table makes this a constructor option.
   * @param {number} [options.tilesHigh=1] `Building.tilesHigh` (L66-68), as `tilesWide`.
   * @param {number} [options.daysOfConstructionLeft=0] `Building.daysOfConstructionLeft` (L76-77),
   *   stored from the constructor argument at L223-224. `ShippingBin` reads it (L68, L293-304).
   * @param {object|null} [options.location=null] `Building.parentLocation` (L146-149), the host's
   *   half of `GetParentLocation()` (L356-358). Passed at construction when a subclass reads it
   *   during its own constructor: `ShippingBin.initLid()` reads `location.tileSize` for the
   *   lid-open area (ShippingBin.cs L44).
   */
  constructor({ tileX = 0, tileY = 0, tilesWide = 1, tilesHigh = 1, daysOfConstructionLeft = 0, location = null } = {}) {
    /** `Building.tileX` (L58-61). */
    this.tileX = tileX;
    /** `Building.tileY` (L62-65). */
    this.tileY = tileY;
    /** `Building.tilesWide` (L66-68), from `BuildingData.Size` in the source (L508-509). */
    this.tilesWide = tilesWide;
    /** `Building.tilesHigh` (L66-68), from `BuildingData.Size` in the source (L508-509). */
    this.tilesHigh = tilesHigh;
    /** `Building.daysOfConstructionLeft` (L76-77, stored at L223-224). */
    this.daysOfConstructionLeft = daysOfConstructionLeft;
    /** `Building.isMoving` backing field (L181-186), toggled through {@link Building#setIsMoving}. */
    this.isMoving = false;
    /**
     * `Building.parentLocation` (L146-149) as a plain field assigned by the host — the port's answer
     * to `GetParentLocation()` (L356-358) and `IsInCurrentLocation()` (L361-369), the same pattern
     * as `chest.location = this`. Passed as the `location` constructor option when a subclass reads
     * it during construction (`ShippingBin.initLid()` reads `tileSize` from it).
     * @type {object|null}
     */
    this.location = location;
  }

  // ------------------------------------------------------------------ construction / movement

  /**
   * `Building.isMoving` setter (L181-202): flipping it on calls `OnStartMove()` (L2409-2410),
   * flipping it off calls `OnEndMove()` (L2411-2412). Both hooks are empty in the source; the port
   * keeps them as empty hooks so the call sites stay.
   * @param {boolean} value
   */
  setIsMoving(value) {
    const moving = Boolean(value);
    if (moving === this.isMoving) {
      return;
    }
    if (moving) {
      this.onStartMove(); // L187 → L2409-2410 (empty)
    } else {
      this.onEndMove(); // L196 → L2411-2412 (empty)
    }
    this.isMoving = moving; // L198-201 backing field
  }

  /** `Building.OnStartMove()` (L2409-2410): empty in the source, kept empty. */
  onStartMove() {}

  /** `Building.OnEndMove()` (L2411-2412): empty in the source, kept empty. */
  onEndMove() {}

  /**
   * `Building.IsInCurrentLocation()` (L361-369): the source compares `Game1.currentLocation` against
   * the building's parent-location name. The demo has exactly one location and the host assigns it,
   * so "in the current location" degenerates to "has a location assigned" — duck-typed per the
   * `HoeDirt.js` L121-125 pattern. Its only source callers are the stripped `localSound` gates in
   * `ShippingBin` (ShippingBin.cs L109, L123, L140), so the port keeps the method as the query it is.
   * @returns {boolean}
   */
  isInCurrentLocation() {
    return this.location != null; // Building.cs L364-368, degenerated to one location
  }

  // ------------------------------------------------------------------- per-day / interaction

  /**
   * `Building.resetLocalState()` (L905-910): resets the lid/animation state each day. Empty in the
   * base; `ShippingBin` overrides it (ShippingBin.cs L53-64).
   */
  resetLocalState() {}

  /**
   * `Building.CanLeftClick(Point point)` (L912-916): true when the point is inside this building's
   * bounding box. `ShippingBin` overrides it with a taller hit box (ShippingBin.cs L174-180).
   * @param {{x:number,y:number}} point
   * @returns {boolean}
   */
  canLeftClick(point) {
    const box = this.getBoundingBox();
    return (
      point.x >= box.x &&
      point.x < box.x + box.width &&
      point.y >= box.y &&
      point.y < box.y + box.height
    );
  }

  /**
   * `Building.leftClicked(Game1 game, Farmer who)` (L918-921): base answers `false` — no building
   * does anything on click by itself. `ShippingBin` overrides it (ShippingBin.cs L182-196).
   * @returns {boolean}
   */
  leftClicked() {
    return false;
  }

  // ------------------------------------------------------------------------- geometry

  /**
   * `Building.occupiesTile(Tile tile)` (L2094-2106): true when the tile sits inside the footprint.
   * The source compares tile coordinates against the building's tile rectangle; the port takes the
   * tile's coordinates directly.
   * @param {{tileX:number,tileY:number}} tile
   * @returns {boolean}
   */
  occupiesTile(tile) {
    return (
      tile.tileX >= this.tileX &&
      tile.tileX < this.tileX + this.tilesWide &&
      tile.tileY >= this.tileY &&
      tile.tileY < this.tileY + this.tilesHigh
    ); // L2095-2105
  }

  /**
   * `Building.isUnderConstruction(bool ignoreUpgrades = true)` (L2073-2080): true while
   * `daysOfConstructionLeft > 0`. The `ignoreUpgrades = false` branch reads `daysUntilUpgrade`, which is
   * not ported (the demo's buildings are never upgraded), so the port keeps the `ignoreUpgrades`
   * parameter and the `daysOfConstructionLeft` answer the default path takes.
   * @param {boolean} [_ignoreUpgrades=true] kept for signature parity; the upgrade branch is unported
   * @returns {boolean}
   */
  isUnderConstruction(_ignoreUpgrades = true) {
    return this.daysOfConstructionLeft > 0; // L2079
  }

  /**
   * `Building.isTilePassable(Vector2 tile)` (L2108-2121): a tile under a building is passable when the
   * building does not occupy it, or when its `BuildingData` says so. The `BuildingData` content table is
   * not ported, so {@link Building#getData} answers `null` and the source's `data != null` arm (L2115-2119)
   * is unreachable — what remains is the under-construction gate (L2111-2114) and the `!occupied`
   * fallthrough (L2120). A building under construction makes its own tiles impassable; a finished one is
   * passable everywhere except its footprint.
   * @param {{tileX:number,tileY:number}} tile
   * @returns {boolean}
   */
  isTilePassable(tile) {
    const occupied = this.occupiesTile(tile); // L2110
    if (occupied && this.isUnderConstruction()) {
      return false; // L2111-2114: under construction → impassable
    }
    // L2115-2119: `GetData()` is null here (no `BuildingData` table), so the data-driven passability arm
    // never runs. Cited stub.
    return !occupied; // L2120
  }

  /**
   * `Building.GetData()` (L459-461): the `BuildingData` content table entry for this building. No content
   * table is ported, so this answers `null` — the same answer the source gives for an unknown building
   * id. {@link Building#isTilePassable} and the placement checks read it.
   * @returns {null}
   */
  getData() {
    return null; // L459-461: `Data.Buildings` lookup — no content table ported
  }

  /**
   * `Building.GetBoundingBox()` (L2153-2156): source literal `(tileX * 64, tileY * 64, tilesWide *
   * 64, tilesHigh * 64)` in the game's 64px space. The port scales the literals by the parent
   * location's `tileSize` so the box stays comparable to a `Character` bounding box in the demo's
   * 16px world (convention: `GameLocation.js` L46/L199, `Character.getBoundingBox()` Character.js
   * L583-596). With no location assigned the source literal 64 stands in, matching the source's
   * fixed scale.
   * @returns {{x:number,y:number,width:number,height:number}}
   */
  getBoundingBox() {
    const ts = this.location?.tileSize ?? 64; // L2154-2155 literals scaled by the location
    return {
      x: this.tileX * ts,
      y: this.tileY * ts,
      width: this.tilesWide * ts,
      height: this.tilesHigh * ts,
    };
  }

  /**
   * `Building.intersects(BoundingBox bbox)` (L2158-2182): whether the two boxes overlap. The
   * source's four edge comparisons (L2160-2177) are `a.x < b.x + b.width` style; the port answers
   * the same rectangle-overlap test.
   * @param {{x:number,y:number,width:number,height:number}} bbox
   * @returns {boolean}
   */
  intersects(bbox) {
    const a = this.getBoundingBox();
    return (
      a.x < bbox.x + bbox.width &&
      bbox.x < a.x + a.width &&
      a.y < bbox.y + bbox.height &&
      bbox.y < a.y + a.height
    ); // L2160-2181
  }
}