/**
 * MineInfo.js — the per-level feature bookkeeping the mine keeps across visits.
 *
 * A surgical port of `StardewValley.Locations/MineInfo.cs` (12 lines). The class is four plain counters
 * with no behaviour: how many platform containers, chests and coal carts a level still has to offer, and
 * whether the level's elevator has already been built. `MineShaft` reads and writes it through
 * {@link MineShaft#canAdd} (MineShaft.cs L767-784) and {@link MineShaft#updateMineLevelData} (L786-811),
 * and {@link MineShaft#yearUpdate} (L750-765) resets the platform count on the three levels that get one.
 *
 * The source's fields keep their C# names (rule: keep the names), in lower camel case:
 *   - `platformContainersLeft` (L5)   — barrels/crates on the level's platforms
 *   - `chestsLeft` (L7)               — starts at 1
 *   - `coalCartsLeft` (L9)            — starts at 1
 *   - `elevator` (L11)                — 0 until the level's elevator is placed
 *
 * Nothing is stripped here: the class is data, and data ports whole.
 *
 * @module MineInfo
 */

/**
 * `MineInfo` (MineInfo.cs L3-12): the four feature counters for one mine level.
 *
 * The source gives `chestsLeft` and `coalCartsLeft` a default of 1 (L7, L9); `platformContainersLeft`
 * and `elevator` default to 0 (L5, L11 — an uninitialized int). The constructor below sets every field
 * explicitly so a reader can see the starting values rather than infer them from C# field defaults.
 */
export class MineInfo {
  constructor() {
    /** `platformContainersLeft` (MineInfo.cs L5): barrels/crates still to find on this level. */
    this.platformContainersLeft = 0;
    /** `chestsLeft` (MineInfo.cs L7): the level's chest, one until consumed. */
    this.chestsLeft = 1;
    /** `coalCartsLeft` (MineInfo.cs L9): the level's coal cart, one until consumed. */
    this.coalCartsLeft = 1;
    /** `elevator` (MineInfo.cs L11): 0 until this level's elevator has been built. */
    this.elevator = 0;
  }
}
