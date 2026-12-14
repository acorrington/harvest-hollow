/**
 * SeedTool.js — the hotbar's seed slot, and the factory that builds the whole hotbar.
 *
 * Sowing stands in for `Game1.tryToPlaceItem` on a seed `Object`: everything about the swing that
 * is not about the item comes from the ported `Tool` base, so this subclass owns only the one line
 * the source does not share — given a tilled tile, put a crop in its dirt.
 *
 * @module world/SeedTool
 */
import { Tool, Hoe, WateringCan, UPGRADE_TIER } from '../../../js/tools/Tool.js';
import { Pickaxe } from '../../../js/tools/Pickaxe.js';
import { Axe } from '../../../js/tools/Axe.js';
import { MeleeWeapon } from '../../../js/tools/MeleeWeapon.js';
import { SEED_FOR_TOOL } from '../constants.js';

/**
 * Sowing, standing in for `Game1.tryToPlaceItem` on a seed `Object`.
 *
 * Everything about a swing that is *not* about the item — when it fires, where it aims, which tiles it
 * covers, whether the farmer may walk — comes from `Tool`, so this overrides only the one line the source
 * does not share with the other two slots: given a tile, put a crop in its dirt. `HoeDirt.plant` (L522-560)
 * is still the only thing that writes the crop, and it still answers false for an untilled or occupied or
 * out-of-season tile, so nothing here invents a planting rule.
 *
 * `instantUse` is what a real seed item would have (Tool.cs L67: "should this tool be used instantly,
 * without a charge or animation window"), and it is the difference the source keeps between sowing and
 * tilling: `Tool.beginUsing` L638-644 ends the hold on the spot, so sowing never pauses the farmer and
 * never charges.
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

/** @returns {Object} a fresh hoe/can/seed/pickaxe/axe/sword set, so `R` and each test get their own tank and charge state. */
function makeHotbar() {
  return Object.freeze({
    hoe: new Hoe(UPGRADE_TIER.stone),
    can: new WateringCan(UPGRADE_TIER.stone),
    seeds: new SeedTool(SEED_FOR_TOOL.seeds, 'Parsnip Seeds'),
    // Stone tier, like the starter tool in the source: tier 0 refuses boulders (Pickaxe.cs L186-190)
    // and the 672 clump (ResourceClump.cs L198-205), and the refusal toast is the ported behaviour.
    pickaxe: new Pickaxe(UPGRADE_TIER.stone),
    // `Axe(toolUpgradeLevel)` (Axe.cs L13) — the axe port's own ctor defaults to stone, matching the
    // other slots; `additionalPower` stays 0 until a phase ports upgrades (Axe.cs L9).
    axe: new Axe(UPGRADE_TIER.stone),
    // Phase 13: slot 6, `Digit6`. `MeleeWeapon()` (MeleeWeapon.cs L128-140) with the task's rusty-sword
    // stats standing in for the registry (2-5 damage, knockback 1, crit 0.02 ×3 — MeleeWeapon.js L125-140).
    // The ctor's `game1Random` seam stays null: the swing's scatter rolls ride `GameLocation.damageMonster`'s
    // `game1Random` (GameLocation.cs L4717+), not the weapon's own.
    sword: new MeleeWeapon({ name: 'Rusty Sword' }),
  });
}

export { SeedTool, makeHotbar };
