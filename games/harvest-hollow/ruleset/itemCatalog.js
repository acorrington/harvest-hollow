/**
 * itemCatalog.js — the shell's drop-item catalog: the stand-in for the unported
 * `ItemRegistry.Create` (Debris.cs L293, L491-494) that the debris system calls to build the
 * `Item` a chunk carries. Host-side module (the audit treats `src/games/` as host-side); no
 * ported file imports it — the location reaches it only through the duck-typed
 * `createDebrisItem` hook (GameLocation.js L1284, L1312-1316).
 *
 * Every id in {@link DROP_CATALOG} is one the ported code can actually spawn:
 *
 *   - `GameLocation.breakStone` (GameLocation.js L925-1161, GameLocation.cs L14889-15130):
 *     `(O)909` L14908, `(O)848` L14913, `(O)719` L14917, `(O)535/536/537` L14925-14933,
 *     `(O)823/824` L14938-14945, `(O)579…589` L14946-14949, `(O)881` L14950, `(O)330` L14954,
 *     `(O)749` L14958, the seven gems `(O)60/62/64/66/68/70/72` L14962-14986 + L15051-15075,
 *     `(O)390/382/378/380/384/386/74` L14994-15034, the bare name `'CalicoEgg'` L15040, and
 *     resource debris types 6/10/14 (L15082-15095) whose `InitializeResource` table
 *     (Debris.js L257-302) resolves to `(O)384/386/390`;
 *   - `GameLocation.onStoneDestroyed` (GameLocation.js L1196-1239, GameLocation.cs L14868-14878):
 *     `(O)535…537` (area-shifted), `(O)382`, `(O)390`;
 *   - `MineShaft.checkStoneForItems` (MineShaft.js L1086-1260, MineShaft.cs L3652-3749):
 *     `(O)60…70` even gems L3704, `(O)535…537`/`(O)749` geode roll L3712-3721, `(O)749`
 *     iridium roll L3726-3730, `(O)382` L3739, `getOreIdForLevel` `(O)378/380/384/386` L3742,
 *     resource debris 14 L3747;
 *   - `ResourceClump.destroy`'s report (ResourceClump.js L391-423) grants through `grantDrop`,
 *     which keeps its own `DROP_NAMES` table in game.js — the two tables deliberately overlap
 *     on `(O)390`/`(O)386`/`(O)74`/`(O)749` with the same names (see the divergence note
 *     below);
 *   - Phase 12 forestry: `Tree`'s felling/seeding arms (Tree.js L577-665, L757-791, L1218-1230,
 *     L1380-1581) and `Grass.tryDropItemsOnCut` (Grass.js L694-747) spawn wood debris 12
 *     (`(O)388`), sap `(O)92`, hardwood `(O)709`, moss `(O)Moss`, the `wildTreeData` seed ids
 *     (`(O)309/310/311`), ancient seed `(O)114` and coal debris 4 (`(O)382`) through the same
 *     Phase 11.5 hooks.
 *
 * Names: the ones marked *source-verified* come from a name the `Source Code/` actually
 * carries — an `Object` QID constant (Object.cs L101-149), a save-migration rule name
 * (SaveMigrator_1_6.cs L1877), or a menu/crate label. The stone names the real game loads
 * from the xnb `Game1.objectData` (Object.cs ctor L881-1000) are unported, so the rest are
 * the demo's content choice — pinned in `references/quirks.md` next to Q-116. Prices are
 * demo choices too, except where noted: stone/coal/ore reuse the source's own `salePrice`
 * year-1 values (Object.js L539-577, Object.cs L7239-7274) so a shipped chunk sells for
 * exactly what the source would sell it for; the gems carry the real game's values.
 *
 * Divergence note — `grantDrop`'s `DROP_NAMES` (game.js) vs this catalog: `DROP_NAMES` pins
 * `(O)386` as "Iron Ore" and `(O)74` as "Emerald", both wrong against the source constants
 * (`iridiumID = "386"` Object.cs L111, `prismaticShardID = "74"` L125). This catalog uses
 * the source-verified names; `DROP_NAMES` keeps its old labels because the meteorite's drop
 * *report* (ResourceClump.js L384/L387-389 comments) carries the same demo labels, and the
 * two tables serve different seams (clump report vs debris item). Pinned in quirks.md.
 *
 * @module
 */

import { Object as StObject } from '../../../js/objects/Object.js';

/**
 * The catalog: qualified id -> `{ name, type, price }`.
 *
 * `type` is the `Object.type` field (Object.cs L353) — it must be non-null and not `"Quest"`
 * for {@link Object#canBeShipped} (Object.js L473-484) to answer true, so everything here is
 * `"Mineral"` or `"Resource"`; the shipping bin accepts the whole table. `price` feeds
 * `sellToStorePrice` (Object.js L495-528) and the FarmWorld overnight sale.
 */
export const DROP_CATALOG = Object.freeze({
  // --- the source-verified QID constants (Object.cs L101-149) -----------------------------
  '(O)390': { name: 'Stone', type: 'Mineral', price: 20 }, // stoneID L101; price = salePrice year-1 (Object.cs L7245-7249)
  '(O)378': { name: 'Copper Ore', type: 'Mineral', price: 80 }, // copperID L103; salePrice L7257-7261
  '(O)380': { name: 'Iron Ore', type: 'Mineral', price: 150 }, // ironID L105; salePrice L7263-7268
  '(O)382': { name: 'Coal', type: 'Mineral', price: 120 }, // coalID L107; salePrice L7251-7255
  '(O)384': { name: 'Gold Ore', type: 'Mineral', price: 350 }, // goldID L109; salePrice L7270-7274
  '(O)386': { name: 'Iridium Ore', type: 'Mineral', price: 500 }, // iridiumID L111; price is a demo choice (no salePrice arm)
  // Phase 14: the metal bars — the smelting output and the blacksmith's upgrade trade items
  // (ShopBuilder.cs L195-205: 5 bars per tier, `(O)334`…`(O)337`). The QIDs are the source's own
  // (Object.cs L141-147); the furnace recipe that grants them lives in the unported Event.cs
  // (L11009-11012: 5 ore + 1 coal -> 1 bar), so the demo's smelting seam stands in for it.
  // Prices are the wiki's sale values — the source's `salePrice` table (Object.cs L7239-7284)
  // carries year-1 arms for the ores only, and bars fall to the default `price * 2` formula
  // (L7275-7283) whose base price lives in the unported `Data/Objects` pack.
  '(O)334': { name: 'Copper Bar', type: 'Mineral', price: 60 }, // copperBarQID L141; wiki sale value (demo choice)
  '(O)335': { name: 'Iron Bar', type: 'Mineral', price: 120 }, // ironBarQID L143; wiki sale value (demo choice)
  '(O)336': { name: 'Gold Bar', type: 'Mineral', price: 250 }, // goldBarQID L145; wiki sale value (demo choice)
  '(O)337': { name: 'Iridium Bar', type: 'Mineral', price: 1000 }, // iridiumBarQID L147; wiki sale value (demo choice)
  '(O)388': { name: 'Wood', type: 'Resource', price: 10 }, // woodQID L149; salePrice L7239-7243 (resource debris 12/34 resolves here)
  '(O)66': { name: 'Amethyst', type: 'Mineral', price: 150 }, // amethystClusterID L113
  '(O)62': { name: 'Aquamarine', type: 'Mineral', price: 150 }, // aquamarineID L115
  '(O)72': { name: 'Diamond', type: 'Mineral', price: 300 }, // diamondID L121
  '(O)60': { name: 'Emerald', type: 'Mineral', price: 250 }, // emeraldID L123
  '(O)74': { name: 'Prismatic Shard', type: 'Mineral', price: 2000 }, // prismaticShardID L125; price is a demo choice
  '(O)64': { name: 'Ruby', type: 'Mineral', price: 250 }, // rubyID L129
  '(O)70': { name: 'Sapphire', type: 'Mineral', price: 150 }, // sapphireID L131
  '(O)68': { name: 'Topaz', type: 'Mineral', price: 150 }, // topazID L135

  // --- source-verified names from outside Object.cs ---------------------------------------
  '(O)909': { name: 'Radioactive Ore', type: 'Mineral', price: 500 }, // SaveMigrator_1_6.cs L1877: `Default_RadioactiveOre`; price demo
  '(O)848': { name: 'Forge Shard', type: 'Resource', price: 0 }, // ForgeMenu.cs L242 / VolcanoDungeon.cs L1882: the forge currency; price 0 (not sellable content)
  '(O)823': { name: 'Field Office Donation', type: 'Resource', price: 0 }, // FieldOfficeMenu.cs L37-48: donation piece; name demo
  '(O)824': { name: 'Rare Field Office Donation', type: 'Resource', price: 0 }, // FieldOfficeMenu.cs L41-44: donation piece; name demo
  '(O)749': { name: 'Mixed Seeds', type: 'Resource', price: 5 }, // the DROP_NAMES precedent (game.js L292) + MineShaft.cs L3713-3716/L3726-3730; name/price demo

  // --- Phase 12: the forestry drops (tree + grass) ------------------------------------------
  // Ids and names are web-verified against the wiki (the xnb `Game1.objectData` is unported);
  // prices are demo choices. Spawned by the ported code through the Phase 11.5 debris hooks:
  //   - Tree.js: wood resource debris 12 -> `(O)388` (L583), sap `(O)92` (L587, L1490),
  //     hardwood `(O)709` (L623), moss `(O)Moss` (L1199 via `createMossItem`), and the
  //     `wildTreeData` seed ids (acorn / maple seed / pine cone) through the chop, seed-spread
  //     and seed-destroy arms (L631, L745-779, L1378-1381);
  //   - Grass.js: ancient seed `(O)114` (L676), coal resource debris 4 -> `(O)382` (L678),
  //     sap `(O)92` (L680) — the non-spring cave/frost cuts.
  '(O)92': { name: 'Tree Sap', type: 'Resource', price: 4 }, // StardewValley.TerrainFeatures/Tree.cs L538 (falling-branch ×5) + L1540 (stump ×2); Grass.cs L474
  '(O)709': { name: 'Hardwood', type: 'Resource', price: 15 }, // StardewValley.TerrainFeatures/Tree.cs L575 (the lumber-chop arm); same id as DROP_NAMES' stump report
  '(O)178': { name: 'Hay', type: 'Resource', price: 50 }, // Grass.cs L497-505 scythe hay arm — NEVER spawns as debris in this demo (the `tryToAddHay` silo hook is unwired, Grass.js L704); the entry keeps the catalog honest if a host ever builds a silo
  '(O)309': { name: 'Acorn', type: 'Resource', price: 2 }, // the oak's `wildTreeData.SeedItemId` (Tree.js demo table)
  '(O)310': { name: 'Maple Seed', type: 'Resource', price: 4 }, // the maple's seed id
  '(O)311': { name: 'Pine Cone', type: 'Resource', price: 2 }, // the pine's seed id
  '(O)Moss': { name: 'Moss', type: 'Resource', price: 4 }, // Tree.createMossItem (Tree.js L1317-1319, StardewValley.TerrainFeatures/Tree.cs L1278 `ItemRegistry.Create("(O)Moss", …)`)
  '(O)114': { name: 'Ancient Seed', type: 'Resource', price: 30 }, // Grass.cs L466 — the 0.005 cave/frost cut roll (Grass.js L676); price demo

  // --- demo-choice names (the xnb `Game1.objectData` is unported; Object.cs ctor L881-1000) --
  '(O)330': { name: 'Geode Mineral', type: 'Mineral', price: 50 }, // GameLocation.cs L14954 (`'818'` stone) + Utility.cs L6823 geode-crack case 2; name demo
  '(O)719': { name: 'Mussel Stone', type: 'Mineral', price: 5 }, // GameLocation.cs L14917 (`'25'` stone, the IslandLocation mussel node); name demo
  '(O)881': { name: 'Crated Goods', type: 'Resource', price: 0 }, // BreakableContainer.cs L512 + GameLocation.cs L14950 (`'816'/'817'` stones); name demo
  '(O)535': { name: 'Geode', type: 'Mineral', price: 50 }, // GameLocation.cs L14925 (`'75'` stone) + MineShaft.cs L3712 area 0; name/price demo
  '(O)536': { name: 'Frozen Geode', type: 'Mineral', price: 50 }, // GameLocation.cs L14929 (`'76'`) + MineShaft.cs L3712 area 40; name demo
  '(O)537': { name: 'Magma Geode', type: 'Mineral', price: 50 }, // GameLocation.cs L14933 (`'77'`) + MineShaft.cs L3712 area 80; name demo
  // `(O)579…589`: the `'816'/'817'` bonus roll (GameLocation.cs L14946-14949). The source
  // carries only the id literals (Bat.cs L271/274, DinoMonster.cs L232-234, MineShaft.cs
  // L3176) — no name mapping exists anywhere in `Source Code/`, so every id in the range
  // takes one neutral demo name rather than eleven invented ones.
  '(O)579': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)580': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)581': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)582': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)583': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)584': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)585': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)586': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)587': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)588': { name: 'Curio', type: 'Mineral', price: 10 },
  '(O)589': { name: 'Curio', type: 'Mineral', price: 10 },
  // The bare-name arm: `breakStone`'s `'CalicoEggStone_*'` cases spawn the item by its raw
  // name, not a qualified id (GameLocation.js L1071-1085, GameLocation.cs L15040). The
  // Desert Festival is unported, so the arm is unreachable in this demo — the entry keeps the
  // collect path honest if a host ever places the stone.
  CalicoEgg: { name: 'Calico Egg', type: 'Resource', price: 0 },

  // Milestone 3: the crafted torch's qualified id (`TORCH_ITEM_ID`, game.js — Torch.cs L31, the
  // `(O)93` test at NPC.cs L6954). The First Light errand rewards two torches through
  // `createDebrisItem` and Gideon's forge sells them, so the id needs a catalog entry of its own
  // — it sits outside the (O)950+ band below because the base game already owns the number. The
  // price is this demo's content choice: Gideon sells them for 30g (`gideon.buy[ITEM_TORCH]`),
  // the bin buys them back at a third. Pinned next to Q-146 in `references/quirks.md`.
  '(O)93': { name: 'Torch', type: 'Resource', price: 10 },

  // --- Milestone 3: the townsfolk content band (the unused (O)950+ range) ---------------------
  // These ids are never spawned as debris — they are the shop/consumable/errand vocabulary the
  // headless tables in `js/npcs/townsfolkData.js` and `js/errands/errandDefs.js` pin, built here
  // through `createDebrisItem` when a shop buys, a recipe crafts, or an errand rewards. Names,
  // types and prices are this demo's content choices (the xnb `Data/Objects` pack is unported),
  // pinned in `references/quirks.md` next to Q-116. `type` is non-null and not `"Quest"` so every
  // entry stays shippable (`Object.canBeShipped` L473-484); the autumn crops double as the
  // `CROP_DATA` harvest items (seed keys 951/953 -> harvest 950/952, see `constants.js`).
  '(O)950': { name: 'Turnip', type: 'Vegetable', price: 50 }, // autumn crop + a +15 stamina snack
  '(O)951': { name: 'Turnip Seeds', type: 'Resource', price: 30 }, // Clara sells them; the autumn crop's seed
  '(O)952': { name: 'Golden Squash', type: 'Vegetable', price: 120 }, // autumn crop, the Late-Night Kitchen input
  '(O)953': { name: 'Golden Squash Seeds', type: 'Resource', price: 60 }, // Clara sells them
  '(O)954': { name: 'Diner Stew', type: 'Resource', price: 60 }, // Marge's dish, +40 stamina / +30 health
  '(O)955': { name: 'Hearty Pie', type: 'Resource', price: 120 }, // Marge's dish, +90 stamina / +75 health
  '(O)956': { name: 'Dusk Tonic', type: 'Resource', price: 100 }, // Clara's brew, +60 stamina + a speed boost
  '(O)957': { name: 'Amber Oil', type: 'Resource', price: 120 }, // Clara's pressed oil, a full lantern top-up
  '(O)958': { name: 'Shadow Dust', type: 'Resource', price: 25 }, // the Reinforced Watch input (M4 monster drop seam)
  '(O)959': { name: 'Moon-Bloom', type: 'Resource', price: 150 }, // M4: the Warded Sword needs 2; The Hollowed drops it 30%, every Deep-Dweller 25% (Q-147)
  // --- Milestone 5: the new-crop and forage band (demo choices, pinned in quirks.md, Q-163) -----
  '(O)960': { name: 'Sun-Flax', type: 'Vegetable', price: 60 }, // 3-day crop; 2 pressed into 1 lantern oil (Clara's brew arm)
  '(O)961': { name: 'Sun-Flax Seeds', type: 'Resource', price: 40 }, // Clara sells them; CROP_DATA key 961
  '(O)962': { name: 'Raw Amber', type: 'Mineral', price: 100 }, // 4-day crop's harvest; the amber press (1 amber + 1 lantern oil -> amber oil)
  '(O)963': { name: 'Amber Seeds', type: 'Resource', price: 70 }, // Clara sells them; CROP_DATA key 963
  '(O)964': { name: 'Moon-Bloom Seeds', type: 'Resource', price: 200 }, // the night-harvest crop's seed; CROP_DATA key 964
  '(O)965': { name: 'Ghost-Cap', type: 'Resource', price: 120 }, // Deep Woods NIGHT forage - not sowable; +30 stamina / +20 health; Clara pays 90
  // Milestone 9: the survival-coupled crop band (Q-165). Wick-Reed is the fuel crop (2 -> 2 Lantern
  // Oil at the Old Mill); Ember-Beet is the mine-dive ration (+45 stamina / +10 health).
  '(O)966': { name: 'Wick-Reed Seeds', type: 'Resource', price: 35 }, // fuel crop seed; CROP_DATA key 966, Clara sells them
  '(O)967': { name: 'Wick-Reed', type: 'Vegetable', price: 45 }, // 2-day fuel crop; 2 press into 2 Lantern Oil at the Old Mill
  '(O)968': { name: 'Ember-Beet Seeds', type: 'Resource', price: 50 }, // stamina crop seed; CROP_DATA key 968, Clara sells them
  '(O)969': { name: 'Ember-Beet', type: 'Vegetable', price: 80 }, // 3-day stamina ration: +45 stamina / +10 health
  // M19 (Q-197): the Dusk Gamble crop band — the seed, the safe harvest and the two overnight verdicts.
  '(O)970': { name: 'Duskbell Seeds', type: 'Resource', price: 55 }, // gamble crop seed; CROP_DATA key 970, Clara sells them
  '(O)971': { name: 'Duskbell', type: 'Vegetable', price: 70 }, // safe harvest the moment it matures
  '(O)972': { name: 'Duskbell Bloom', type: 'Vegetable', price: 220 }, // left one lit night — the gamble pays
  '(O)973': { name: 'Hollow Husk', type: 'Vegetable', price: 6 }, // left one dark / storm-sputtered night — the gamble fails
});

/**
 * Phase 14: the furnace's smelting recipes — 5 ore -> 1 bar (Event.cs L11009-11012, the furnace's
 * own recipe grant; `Furnace.cs` has no file in `Source Code/`). The source's furnace also burns
 * 1 coal per bar as fuel; no ported code consumes coal (the furnace menu is unported), so the
 * demo's smelting seam takes ore only — the omitted coal cost is pinned as `Q-136` and the bar
 * prices themselves as `Q-141`, both in `references/quirks.md`.
 * Keyed by the ore's qualified id, valued with the bar it smelts into; the four pairs are the
 * tool-upgrade trade items `ShopBuilder.GetToolUpgradeData` asks for (ShopBuilder.cs L195-205).
 * Frozen and pure: the shell's smelt action reads this, and a host could run the same table.
 *
 * Milestone 3 divergence: the townsfolk's smelting lives in `js/npcs/townsfolkData.js` (Gideon's
 * `shop.special.recipes`) and is **fuel-based** — `5 ore + 1 coal` or `5 ore + 3 wood -> 1 bar`,
 * the source's own furnace recipe (Event.cs L11009-11012) restored. This table stays the
 * coal-free demo furnace seam (Q-136) that `ShopOverlay.js`'s smelt row reads; the two serve
 * different seams and are pinned separately in `references/quirks.md` (Q-145).
 * @type {Readonly<Record<string, string>>}
 */
export const SMELTING_RECIPES = Object.freeze({
  '(O)378': '(O)334', // 5 copper ore -> 1 copper bar
  '(O)380': '(O)335', // 5 iron ore -> 1 iron bar
  '(O)384': '(O)336', // 5 gold ore -> 1 gold bar
  '(O)386': '(O)337', // 5 iridium ore -> 1 iridium bar
});

/**
 * What an unrecognised id builds: a shippable neutral object. The fallback keeps `type`
 * non-null and non-`"Quest"` so {@link Object#canBeShipped} still answers true — an unknown
 * drop must never become an unshippable dead weight in the shipping bin.
 */
const FALLBACK_DROP = Object.freeze({ name: 'Curio', type: 'Mineral', price: 0 });

/**
 * Builds the `Item` a debris chunk carries — the `ItemRegistry.Create` stand-in
 * (Debris.cs L293 object path, L491-494 lazy resource path). The result is a full
 * `StardewValley Object` so it stacks to 999 (Object.cs L5721), ships
 * (Object.js L473-484) and sells (Object.js L495-528) like the source's item would.
 *
 * @param {string} itemId a qualified id (`"(O)390"`) or a bare name (`"CalicoEgg"`)
 * @param {number} [stack=1] the stack size the spawner asked for
 * @returns {StObject} the built item
 */
export function createDebrisItem(itemId, stack = 1) {
  const entry = DROP_CATALOG[itemId] ?? FALLBACK_DROP;
  // The `itemId` field takes the bare id half: `Object`'s ctor derives `parentSheetIndex`
  // from a numeric `itemId` (Object.js L147-157), which is what the theme registry's
  // numeric lookup key reads. A bare name parses to NaN and keeps the -1 default, exactly
  // like the host-placed `'Boulder'` precedent.
  const bareId = itemId.startsWith('(O)') ? itemId.slice(3) : itemId;
  return new StObject({
    name: entry.name,
    qualifiedItemId: itemId,
    itemId: bareId,
    type: entry.type,
    price: entry.price,
    stack,
  });
}