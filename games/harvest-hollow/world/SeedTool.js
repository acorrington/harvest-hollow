/**
 * SeedTool.js — the seed slot's old `Tool`-subclass stand-in, kept for `main.js`'s export surface.
 *
 * Milestone 3 moved seeds out of the tool surface entirely: the sowing slot holds a stackable
 * seed `Item` (`(O)951` turnip seeds at the Autumn boot), and sowing runs through
 * `Player#sowSeeds` — the instant-use path `Game1.tryToPlaceItem` actually is in the source. The
 * {@link SeedTool} class below is the history of that move: it stands in for `Game1.tryToPlaceItem`
 * on a seed `Object` by making the slot a `Tool`, so the sowing shared the swing timer, the facing,
 * the reach and the charge gate with the other slots. Nothing instantiates it any more (the
 * `makeHotbar` factory that did is deleted; `Player#restockStartGear` stocks the seed stack), but
 * the class stays exported because `main.js` lists the shell's classes and the refusals it pins are
 * the ones `Player#sowSeeds` still answers verbatim.
 *
 * @module world/SeedTool
 */
import { Tool, UPGRADE_TIER } from '../../../js/tools/Tool.js';

/**
 * Sowing, standing in for `Game1.tryToPlaceItem` on a seed `Object`.
 *
 * Everything about a swing that is *not* about the item — when it fires, where it aims, which tiles it
 * covers, whether the farmer may walk — comes from `Tool`, so this overrides only the one line the source
 * does not share with the other two slots: given a tile, put a crop in its dirt. `HoeDirt.plant` (L522-560)
 * is still the only thing that writes the crop, and it still answers false for an untilled or occupied or
 * out-of-season tile, so nothing here invents a planting rule — `Player#sowSeeds` answers the same
 * three refusals verbatim.
 *
 * `instantUse` is what a real seed item would have (Tool.cs L67: "should this tool be used instantly,
 * without a charge or animation window"), and it is the difference the source keeps between sowing and
 * tilling: `Tool.beginUsing` L638-644 ends the hold on the spot, so sowing never pauses the farmer and
 * never charges. Milestone 3's item path is that instant use made literal — the slot is a stackable
 * `Item` now and `pressUseTool` branches it before `beginUsingTool` ever runs.
 */
class SeedTool extends Tool {
  /** @param {string} seedId the seed item ID, a key of {@link CROP_DATA} @param {string} [name] */
  constructor(seedId, name = 'Seeds') {
    super(name, UPGRADE_TIER.stone, 0, 0, { instantUse: true, stackable: true });
    /** The seed this slot sows — `Object.QualifiedItemId` for the real item. */
    this.seedId = seedId;
  }

  /**
   * `Tool.CanUseOnStandingTile()` (L1280), true here as it is for the watering can: you can sow the tile
   * you are standing on, and {@link Character#getToolLocation} has to know that before it pushes the aim
   * one tile past the body.
   *
   * @returns {boolean}
   */
  canUseOnStandingTile() {
    return true;
  }

  /**
   * The one line the seed slot owns. Sowing costs nothing in the source — `Game1.tryToPlaceItem` spends no
   * stamina — so there is no `standardStaminaReduction` here to subtract.
   *
   * @param {import('../../../js/locations/GameLocation.js').GameLocation} location
   * @param {number} x @param {number} y pixel target
   * @param {number} _power unused: seeds do not charge
   * @param {import('../../../js/characters/Farmer.js').Farmer} _who unused, kept for the `Tool.doFunction` shape
   * @returns {{ aimedAt: { x: number, y: number }, sowed: { x: number, y: number }[], refused: string|null }}
   *   what the swing did, for the host to report. `aimedAt` matches the other two tools' summaries so the paint
   *   pass has one tile to talk about whatever just happened.
   */
  doFunction(location, x, y, _power, _who) {
    const tileSize = location.tileSize ?? 64;
    const tx = Math.trunc(x / tileSize);
    const ty = Math.trunc(y / tileSize);
    const result = { aimedAt: { x: tx, y: ty }, sowed: [], refused: null };
    const dirt = location.getTerrainFeatureAt(tx, ty);
    if (!dirt || dirt.isHoeDirt !== true) {
      result.refused = 'Till the ground before sowing.';
      return result;
    }
    if (dirt.crop) {
      result.refused = 'Something is already growing there.';
      return result;
    }
    if (!dirt.plant(this.seedId)) {
      result.refused = `${location.getSeason()} is not the season for those seeds.`;
      return result;
    }
    result.sowed.push({ x: tx, y: ty });
    return result;
  }
}

export { SeedTool };
