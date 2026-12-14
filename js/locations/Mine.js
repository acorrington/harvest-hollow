/**
 * Mine.js — the dwarf's mine entrance hall: `Mine : GameLocation` (Mine.cs L5).
 *
 * A surgical port of `StardewValley.Locations/Mine.cs` (29 lines in the decompiled source). The entrance
 * is a `GameLocation` like any other, with two things of its own: the boulder that blocks access to the
 * dwarf (Mine.cs L14-15, L25-28), and the daily clear of the mushroom-level tracker {@link MineShaft}
 * keeps (Mine.cs L18-22).
 *
 * Ported, with the source line of every method:
 *   - the map/name constructor (L11-16): `base(map, name)`, then the boulder at
 *     {@link Mine#getBoulderPosition}.
 *   - {@link Mine#dayUpdate} (L18-22): `base.DayUpdate(dayOfMonth)`, then
 *     `MineShaft.mushroomLevelsGeneratedToday.Clear()`.
 *   - {@link Mine#getBoulderPosition} (L25-28): the constant tile `(27, 8)`.
 *
 * Not ported, and why:
 *   - the parameterless constructor (L7-9) — a serialization hook with an empty body; the port's default
 *     arguments reach the same state through the one constructor.
 *   - `Game1.bigCraftableData` (Object.cs L863-873), the registry lookup that would name the boulder,
 *     price it and type it `"Crafting"` — no item registry is ported, so those arms stay inert and the
 *     boulder keeps the `Object` defaults plus the two flags the constructor sets outright
 *     (`canBeSetDown`, `bigCraftable`).
 *
 * @module Mine
 */

import { GameLocation } from './GameLocation.js';
import { MineShaft } from './MineShaft.js';
import { Object as StObject } from '../objects/Object.js';

/**
 * `Mine : GameLocation` (Mine.cs L5). The entrance hall the player walks into before the generated
 * levels — a location in its own right, which is why it extends {@link GameLocation} (the skill's
 * rule-7 `is-a` exception, the same shape {@link MineShaft} takes).
 */
export class Mine extends GameLocation {
  /**
   * `Mine(string map, string name)` (Mine.cs L11-16): chains to `base(map, name)` (L12), then places
   * the boulder — `objects.Add(tile, new Object(tile, "78"))` (L14-15). The `Object(Vector2, string)`
   * constructor (Object.cs L855-877) sets `canBeSetDown` and `bigCraftable` outright (L861-862) and
   * looks the item up in `Game1.bigCraftableData` (L863-873); the registry is unported, so the
   * name/price/type/category arms stay inert (see the module header). The source's dictionary add also
   * runs `OnObjectAdded` (GameLocation.cs L1272-1276) — `obj.Location = this; obj.TileLocation = tile`
   * — mirrored here because the ported {@link GameLocation#placeObject} does not call it.
   *
   * @param {string} [map] the map path — `base(map, name)` (L12)
   * @param {string} [name] the location name (L12)
   */
  constructor(map = '', name = '') {
    super(map, name); // L12: `: base(map, name)`
    const tile = this.getBoulderPosition(); // L14: `Vector2 tile = GetBoulderPosition()`
    const boulder = new StObject({ itemId: '78', bigCraftable: true, tileLocation: tile }); // L15: `new Object(tile, "78")`
    boulder.canBeSetDown = true; // Object.cs L861: `canBeSetDown.Value = true`
    boulder.location = this; // GameLocation.cs L1274: `obj.Location = this`, via `OnObjectAdded` (L1272)
    this.placeObject(boulder, tile.x | 0, tile.y | 0); // L15: `objects.Add(tile, ...)`
  }

  /**
   * `DayUpdate(int dayOfMonth)` (Mine.cs L18-22, override): the base day rollover (L20), then the
   * mushroom-level tracker clears — `MineShaft.mushroomLevelsGeneratedToday.Clear()` (L21), the
   * {@link MineShaft} static (MineShaft.cs L158). The base rollover is the ported
   * {@link GameLocation#dayUpdate}.
   * @param {number} [dayOfMonth]
   */
  dayUpdate(dayOfMonth = 0) {
    super.dayUpdate(dayOfMonth); // L20: `base.DayUpdate(dayOfMonth)`
    MineShaft.mushroomLevelsGeneratedToday.clear(); // L21: `MineShaft.mushroomLevelsGeneratedToday.Clear()`
  }

  /**
   * `GetBoulderPosition()` (Mine.cs L25-28): the boulder tile — the constant `(27, 8)`, the position of
   * "the boulder which initially blocks access to the dwarf" (Mine.cs L24).
   * @returns {{ x: number, y: number }}
   */
  getBoulderPosition() {
    return { x: 27, y: 8 }; // L27: `new Vector2(27f, 8f)`
  }
}
