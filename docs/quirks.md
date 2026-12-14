# Harvest Hollow — C# Quirks & Bug Catalog

Per **Porting Rule 3 (Keep the quirks)**, when the decompiled C# in `Source Code/` contains a bug,
off-by-one error, integer-division truncation, unreachable branch, or subtle side effect, Harvest Hollow
reproduces that exact behavior. Every quirk here looks like a bug in the port until you read the line it
comes from — most of them look like a bug in the *game*. If a future phase appears to "fix" one of these,
it has broken a port: the pinning test fails (or the check does not exist yet), so read this file before
changing anything.

**For AI agents:** Never "fix" a catalogued quirk during refactoring. Whenever you encounter and preserve
a C# quirk while porting a phase:

1. Assign the next sequential ID (`Q-###`).
2. Add a row to the **Index** table.
3. Append a full entry using the **Entry Template** below, citing exact line numbers from `Source Code/`.
4. Write a unit test that locks in the quirky behavior and cite that test in the entry.

Verified against the local decompile. Line numbers are `Source Code/` as of this project's copy. The
catalogued quirks below are grouped by phase and keep their original per-phase detail; the Index assigns
each one a sequential `Q-###` ID in phase order so new entries can continue the sequence at `Q-121`.

---

## Entry Template

Copy this block for every new quirk. Choose a category from: `Integer Division`, `Float Precision`,
`Off-by-One`, `Dead Branch`, `Operator Precedence`, `State Side Effect`, `RNG / Seed`,
`Order of Evaluation`.

```markdown
### Q-###: <Short descriptive title>

- **Phase:** <Phase name>
- **Category:** <Category>
- **C# Source:** `<File.cs> L<start>-L<end>` (`<MethodName>`)
- **JS Port:** `<path/to/File.js> L<start>-L<end>` (`<methodName>`)
- **Locked by Test:** `<path/to/file.test.js>` — `"<exact test description>"`

**Observed C# Behavior**
<1-3 sentences stating exactly what the decompiled C# code executes, including the specific expression or branch.>

**Why It Looks Like a Bug**
<1-2 sentences explaining what a developer would normally expect vs. what actually happens.>

**JS Preservation Note**
<Name the "obvious" JS construct that would accidentally fix the quirk, so a future refactor does not reach for it and silently change the pinned behaviour.>
```

---

## Index

| ID | Phase | C# Source | Test |
| :--- | :--- | :--- | :--- |
| `Q-001` | Tools and the swing | `Tool.cs` L915 | `tests/verify-tools.mjs` |
| `Q-002` | Tools and the swing | `Tool.cs` L1007-1016 | `tests/verify-tools.mjs` |
| `Q-003` | Tools and the swing | `Tool.cs` L1018-1023, L1053-1058 | `tests/verify-tools.mjs` |
| `Q-004` | Tools and the swing | `Tool.cs` L918, L1061-1072 | `tests/verify-tools.mjs` |
| `Q-005` | Tools and the swing | `Hoe.cs` L56-60 | `tests/verify-tools.mjs` |
| `Q-006` | Tools and the swing | `Hoe.cs` L86-89, L106, L119 | `tests/verify-tools.mjs` |
| `Q-007` | Tools and the swing | `Hoe.cs` L77-89, L106-118 | `tests/verify-tools.mjs` |
| `Q-008` | Tools and the swing | `Hoe.cs` L77-89 | `tests/verify-tools.mjs` |
| `Q-009` | Tools and the swing | `Tool.cs` L632-636 · `Game1.cs` L13014 | `tests/verify-tools.mjs` |
| `Q-010` | Tools and the swing | `Farmer.cs` L6972, L6979-7009 · `Game1.cs` L13014 | `tests/verify-tools.mjs` |
| `Q-011` | Tools and the swing | `Farmer.cs` L6973-6976 | `tests/verify-tools.mjs` |
| `Q-012` | Tools and the swing | `FarmerSprite.cs` L1272 | `tests/verify-tools.mjs` |
| `Q-013` | Tools and the swing | `FarmerSprite.cs` L1435-1464 | `tests/verify-tools.mjs` |
| `Q-014` | Tools and the swing | `FarmerSprite.cs` L690-696 | `tests/verify-tools.mjs` |
| `Q-015` | Tools and the swing | `WateringCan.cs` L165-192 | `tests/verify-tools.mjs` |
| `Q-016` | Tools and the swing | `WateringCan.cs` L155-158 | `tests/verify-tools.mjs` |
| `Q-017` | Tools and the swing | `WateringCan.cs` L14-15, L25-34, L189-192 | `tests/verify-tools.mjs` |
| `Q-018` | Tools and the swing | `WateringCan.cs` L221-229, L242-244 | `tests/verify-tools.mjs` |
| `Q-019` | Tools and the swing | `Tool.cs` L638-644 | `tests/verify-tools.mjs` |
| `Q-020` | Tools and the swing | `Utility.cs` L4118-4126 | `tests/verify-tools.mjs` |
| `Q-021` | Tools and the swing | `Character.cs` L1193-1241 · `Farmer.cs` L6839-6841 | `tests/verify-tools.mjs` |
| `Q-022` | Mining | `Tool.cs` L79 · `ResourceClump.cs` L142-146 | `tests/verify-mining.mjs` |
| `Q-023` | Mining | `Pickaxe.cs` L90 · `Utility.cs` L1851-1856 | `tests/verify-mining.mjs` |
| `Q-024` | Mining | `Pickaxe.cs` L99-126 | `tests/verify-mining.mjs` |
| `Q-025` | Mining | `Pickaxe.cs` L137, L169-178 | `tests/verify-mining.mjs` |
| `Q-026` | Mining | `Pickaxe.cs` L139 · `Object.cs` L1123 | `tests/verify-mining.mjs` |
| `Q-027` | Mining | `Pickaxe.cs` L12, L202 | `tests/verify-mining.mjs` |
| `Q-028` | Mining | `Pickaxe.cs` L191-204 | `tests/verify-mining.mjs` |
| `Q-029` | Mining | `ResourceClump.cs` L223, L248 | `tests/verify-mining.mjs` |
| `Q-030` | Mining | `GameLocation.cs` L16290-16306 · `Pickaxe.cs` L94-97 | `tests/verify-mining.mjs` |
| `Q-031` | Mining | `GameLocation.cs` L4167-4170 · `ResourceClump.cs` L504-515 | `tests/verify-mining.mjs` |
| `Q-032` | Mining | `ResourceClump.cs` L401-438 | `tests/verify-mining.mjs` |
| `Q-033` | Mining | `Object.cs` L2753-2760 | `tests/verify-mining.mjs` |
| `Q-034` | Farming | `Crop.cs` L457-466, L262-263, L850, L856 · `HoeDirt.cs` L453 | `tests/verify-farming.mjs` |
| `Q-035` | Farming | `Crop.cs` L840 | `tests/verify-farming.mjs` |
| `Q-036` | Farming | `Crop.cs` L288-292 · `HoeDirt.cs` L453 | `tests/verify-farming.mjs` |
| `Q-037` | Farming | `Crop.cs` L615, L636 | `tests/verify-farming.mjs` |
| `Q-038` | Farming | `HoeDirt.cs` L1051-1067, L1033-1040 | `tests/verify-farming.mjs` |
| `Q-039` | Farming | `HoeDirt.cs` L933 | `tests/verify-farming.mjs` |
| `Q-040` | Farming | `HoeDirt.cs` L927-930 · `Crop.cs` L835 | `tests/verify-farming.mjs` |
| `Q-041` | Farming | `HoeDirt.cs` L877-885 | `tests/verify-farming.mjs` |
| `Q-042` | Farming | `GameLocation.cs` L5076, L5081-5084 | `tests/verify-farming.mjs` |
| `Q-043` | Farming | `HoeDirt.cs` L943-960 | `tests/verify-farming.mjs` |
| `Q-044` | Movement, collision, the farmer | `Farmer.cs` L6955 | `tests/verify-farmer.mjs` |
| `Q-045` | Movement, collision, the farmer | `Farmer.cs` L6913-6934 | `tests/verify-farmer.mjs` |
| `Q-046` | Movement, collision, the farmer | `Farmer.cs` L8112 | `tests/verify-farmer.mjs` |
| `Q-047` | Movement, collision, the farmer | `Game1.cs` L13057 | `tests/verify-farmer.mjs` |
| `Q-048` | Movement, collision, the farmer | `Farmer.cs` L8551, L5692 | `tests/verify-farmer.mjs` |
| `Q-049` | Movement, collision, the farmer | `Farmer.cs` L8552-8561, L8539-8543 | `tests/verify-farmer.mjs` |
| `Q-050` | Movement, collision, the farmer | `Farmer.cs` L8101-8120 | `tests/verify-farmer.mjs` |
| `Q-051` | Movement, collision, the farmer | `Farmer.cs` L8103-8106 | `tests/verify-farmer.mjs` |
| `Q-052` | Movement, collision, the farmer | `Character.cs` L1355 | `tests/verify-character.mjs` |
| `Q-053` | Collision (GameLocation) | `GameLocation.cs` L2785-2799, L2827 | `tests/verify-gamelocation.mjs` |
| `Q-054` | Collision (GameLocation) | `GameLocation.cs` L2502-2513 | `tests/verify-gamelocation.mjs` |
| `Q-055` | Collision (GameLocation) | `GameLocation.cs` L2392-2418 | `tests/verify-gamelocation.mjs` |
| `Q-056` | Collision (GameLocation) | `GameLocation.cs` L2548-2553 | `tests/verify-gamelocation.mjs` |
| `Q-057` | Collision (GameLocation) | `GameLocation.cs` L2540-2547 | `tests/verify-gamelocation.mjs` |
| `Q-058` | Collision (GameLocation) | `GameLocation.cs` L2514-2517 | `tests/verify-gamelocation.mjs` |
| `Q-059` | Collision (GameLocation) | `GameLocation.cs` L2687 | `tests/verify-gamelocation.mjs` |
| `Q-060` | Collision (GameLocation) | `GameLocation.cs` L2679-2683 | `tests/verify-gamelocation.mjs` |
| `Q-061` | Collision (GameLocation) | `GameLocation.cs` L2522 | `tests/verify-gamelocation.mjs` |
| `Q-062` | Chests and inventories | `Chest.cs` L852-855, L1140-1163 | `tests/verify-objects.mjs` |
| `Q-063` | Chests and inventories | `Chest.cs` L40-47, L246, L286-288, L329-332 | `tests/verify-objects.mjs` |
| `Q-064` | Chests and inventories | `Chest.cs` L794-842 | `tests/verify-objects.mjs` |
| `Q-065` | Chests and inventories | `Chest.cs` L381-465, L1076-1083 | `tests/verify-objects.mjs` |
| `Q-066` | Chests and inventories | `Chest.cs` L867-889 | `tests/verify-objects.mjs` |
| `Q-067` | Chests and inventories | `Chest.cs` L891-905 | `tests/verify-objects.mjs` |
| `Q-068` | Chests and inventories | `Item.cs` L226-237, L504-522, L658-670 | `tests/verify-objects.mjs` |
| `Q-069` | Chests and inventories | `Inventory.cs` L28-29, L74-77, L120-133, L363-368 | `tests/verify-objects.mjs` |
| `Q-070` | Chests and inventories | `Chest.cs` L758-844 | `tests/verify-objects.mjs` |
| `Q-071` | Chests and inventories | `Chest.cs` L766-772, L829-842 | `tests/verify-objects.mjs` |
| `Q-072` | Shipping bin and pricing | `ShippingBin.cs` L38, L42, L113, L127 | `tests/verify-shipping.mjs` |
| `Q-073` | Shipping bin and pricing | `ShippingBin.cs` L121 | `tests/verify-shipping.mjs` |
| `Q-074` | Shipping bin and pricing | `TemporaryAnimatedSprite.cs` L1685-1688, L1731 | `tests/verify-shipping.mjs` |
| `Q-075` | Shipping bin and pricing | `TemporaryAnimatedSprite.cs` L1866, L1916 | `tests/verify-shipping.mjs` |
| `Q-076` | Shipping bin and pricing | `TemporaryAnimatedSprite.cs` L1882-1891, L1892-1896 | `tests/verify-shipping.mjs` |
| `Q-077` | Shipping bin and pricing | `ShippingBin.cs` L34 · `TemporaryAnimatedSprite.cs` L1937-1952 | `tests/verify-shipping.mjs` |
| `Q-078` | Shipping bin and pricing | `ShippingBin.cs` L177-178 | `tests/verify-shipping.mjs` |
| `Q-079` | Shipping bin and pricing | `ShippingBin.cs` L186, L193 | `tests/verify-shipping.mjs` |
| `Q-080` | Shipping bin and pricing | `Building.cs` L361-369 · `ShippingBin.cs` L109, L123, L140 | `tests/verify-shipping.mjs` |
| `Q-081` | Shipping bin and pricing | `Item.cs` L532, L538 | `tests/verify-shipping.mjs` |
| `Q-082` | Shipping bin and pricing | `Object.cs` L7219-7222, L7215-7218 | `tests/verify-shipping.mjs` |
| `Q-083` | Shipping bin and pricing | `Object.cs` L7209-7212 | `tests/verify-shipping.mjs` |
| `Q-084` | Shipping bin and pricing | `Object.cs` L7237-7274 | `tests/verify-shipping.mjs` |
| `Q-085` | Shipping bin and pricing | `Farmer.cs` L4418, L4313, L4345, L4399 | `tests/verify-shipping.mjs` |
| `Q-086` | Shipping bin and pricing | `SpecialItem.cs` L156-214 · `Item.cs` L74, L560-563 | `tests/verify-shipping.mjs` |
| `Q-087` | Shipping bin and pricing | `Farmer.cs` L601-602, L2072-2075 | `tests/verify-shipping.mjs` |
| `Q-088` | Shipping bin and pricing | `Game1.cs` L8047-8049, L8061, L8202-8203 · `Object.cs` L7213, L7277 | `tests/verify-shipping.mjs` |
| `Q-089` | Shipping bin and pricing | `Game1.cs` L7970-8000 | `tests/verify-shipping.mjs` |
| `Q-090` | Crafting | `CraftingRecipe.cs` L284, L310, L392, L417 | `tests/verify-crafting.mjs` |
| `Q-091` | Crafting | `CraftingRecipe.cs` L284 · `Item.cs` L668 | `tests/verify-crafting.mjs` |
| `Q-092` | Crafting | `CraftingRecipe.cs` L280, L382, L468 · `Farmer.cs` L3256-3267 | `tests/verify-crafting.mjs` |
| `Q-093` | Crafting | `CraftingRecipe.cs` L159-180, L470, L479 · `Item.cs` L187 | `tests/verify-crafting.mjs` |
| `Q-094` | Crafting | `CraftingRecipe.cs` L458, L486-489 | `tests/verify-crafting.mjs` |
| `Q-095` | Crafting | `CraftingRecipe.cs` L443-454 | `tests/verify-crafting.mjs` |
| `Q-096` | Crafting | `CraftingRecipe.cs` L93-104 | `tests/verify-crafting.mjs` |
| `Q-097` | Crafting | `CraftingRecipe.cs` L128-132 | `tests/verify-crafting.mjs` |
| `Q-098` | Crafting | `CraftingRecipe.cs` L121 | `tests/verify-crafting.mjs` |
| `Q-099` | Crafting | `Farmer.cs` L5615-5626 · `CraftingPage.cs` L108-119 | `tests/verify-crafting.mjs` |
| `Q-100` | Engine | `Game1.Update` shape | `tests/verify-engine.mjs` |
| `Q-101` | Engine | `Game1.cs` L298-306, L952, L2132, L2021 | `tests/verify-engine.mjs` |
| `Q-102` | Engine | port-side rule (`InputManager`) | `tests/verify-engine.mjs` |
| `Q-103` | Engine | port-side rule (`InputManager`) | `tests/verify-engine.mjs` |
| `Q-104` | Engine | — | `tests/verify-engine.mjs` |
| `Q-105` | Host (main.js) | `Game1.cs` L11617-11629 | `tests/verify-engine.mjs` |
| `Q-106` | Host (main.js) | `Game1.cs` L13007 | `tests/verify-engine.mjs` |
| `Q-107` | Host (main.js) | `main.js` `advanceDay` (host rule) | `tests/verify-engine.mjs` |
| `Q-108` | Host (main.js) | port-side rule (`main.js`) | `tests/verify-engine.mjs` |
| `Q-109` | Host (main.js) | `InputManager.js` L645-652 | `tests/verify-engine.mjs` |
| `Q-110` | Host (main.js) | port-side rule (`main.js`) | `tests/verify-engine.mjs` |
| `Q-111` | Host (main.js) | `InputManager.js` L218-221 | `tests/verify-engine.mjs` |
| `Q-112` | Mine (MineShaft) | `MineShaft.cs` L77, L3627, L905-906 · `Game1.cs` L2237 | `tests/verify-mineshaft.mjs` |
| `Q-113` | Mine (MineShaft) | `Utility.cs` L1221, L1161-1164 | `tests/verify-mineshaft.mjs` |
| `Q-114` | Mine (MineShaft) | `GameLocation.cs` L7556 | `tests/verify-mineshaft.mjs` |
| `Q-115` | Mine (MineShaft) | `MineShaft.cs` L3888-3891 | `tests/verify-mineshaft.mjs` |
| `Q-116` | Mine (MineShaft) | `GameLocation.cs` L14889-15130, L14897-14900, L15129 · `MineShaft.cs` L3676-3679, L3680-3707 | `tests/verify-debris.mjs` · `tests/verify-mineshaft.mjs` · `tests/verify-game-session.mjs` |
| `Q-117` | Mine (MineShaft) | `MineShaft.cs` L900-910 | `tests/verify-mineshaft.mjs` |
| `Q-118` | Mine (MineShaft) | `MineShaft.cs` L98, L900-911, L3038, L648, L5040-5042 | `tests/verify-game-session.mjs` |
| `Q-119` | Mine (Object) | `Object.cs` L3080-3084, L3089-3107 | `tests/verify-objects.mjs` |
| `Q-120` | Mine (MineShaft) | `Game1.cs` L10666-10672, L10871-10875 · `GameLocation.cs` L14994, L14998, L15004, L15010 | `tests/verify-debris.mjs` |
| `Q-121` | Forestry (Axe) | `Axe.cs` L56-61 | `tests/verify-forestry.mjs` |
| `Q-122` | Forestry (Axe) | `Axe.cs` L66-69 · `Pickaxe.cs` L88 | `tests/verify-forestry.mjs` |
| `Q-123` | Forestry (Axe) | `Axe.cs` L74-78 | `tests/verify-forestry.mjs` |
| `Q-124` | Forestry (Axe) | `Axe.cs` L79, L96 · `PowerfulEnchantment.cs` L30-33, L46-49 · `StardewValley.TerrainFeatures/Tree.cs` L1177-1185 | `tests/verify-forestry.mjs` |
| `Q-125` | Forestry (Tree) | `StardewValley.TerrainFeatures/Tree.cs` L1200-1204, L1489-1511, L1512-1518, L583-590, L1501-1504 | `tests/verify-forestry.mjs` |
| `Q-126` | Forestry (Grass) | `Grass.cs` L206-211, L263, L380-395 | `tests/verify-forestry.mjs` |
| `Q-127` | Forestry (Grass) | `Grass.cs` L212-226 | `tests/verify-forestry.mjs` |
| `Q-128` | Forestry (Grass) | `Grass.cs` L247, L393 | `tests/verify-forestry.mjs` |
| `Q-129` | Forestry (Grass) | `Grass.cs` L319-321 | `tests/verify-forestry.mjs` |
| `Q-130` | Forestry (Grass) | `Grass.cs` L461-476, L477-512 | `tests/verify-forestry.mjs` |
| `Q-131` | Forestry (Tree) | `StardewValley.TerrainFeatures/Tree.cs` L252-279 (`_LoadWildTreeData`, unported) | `tests/verify-forestry.mjs` |
| `Q-132` | Combat (MeleeWeapon) | `StardewValley.Tools/MeleeWeapon.cs` L484-501 (`leftClick`) · L1307-1312 (`actionWhenStopBeingHeld`) · `StardewValley/Tool.cs` L720-723 | `tests/verify-combat.mjs` |
| `Q-133` | Combat (Monster spawn) | `StardewValley.Locations/MineShaft.cs` L1321-1666 (`populateLevel`) · L4074-4330 (`getMonsterForThisLevel`) · L68 (`monsterLimit`) | `tests/verify-mine-templates.mjs` |
| `Q-134` | Combat (MeleeWeapon stats) | `StardewValley.Tools/MeleeWeapon.cs` L55-79 (stat fields) · L142-172 (`ReloadData`, unported) · L194-202 (`TryGetData`) | `tests/verify-combat.mjs` |
| `Q-135` | Combat (GreenSlime data row) | `StardewValley.Monsters/GreenSlime.cs` L139 · `StardewValley.Monsters/Monster.cs` L424-463 (`parseMonsterInfo`, unported) · L443 (`moveTowardPlayer`) · `StardewValley/NPC.cs` L5332-5361 · `GreenSlime.cs` L1019 (jump trigger) | `tests/verify-combat.mjs` |
| `Q-136` | Progression (smelting) | `StardewValley/Event.cs` L11009-11012 · `StardewValley/Object.cs` L141-147 (bar QIDs) | `tests/verify-progression.mjs` |
| `Q-137` | Progression (blacksmith) | `StardewValley.Internal/ShopBuilder.cs` L134-177 (`GetToolUpgradeData`; no `ToolUpgradeData.cs` file) | `tests/verify-progression.mjs` |
| `Q-138` | Progression (blacksmith) | `StardewValley.Internal/ShopBuilder.cs` L171 (`player.Items.ContainsId`, unported) | `tests/verify-progression.mjs` |
| `Q-139` | Progression (weather) | `StardewValley.Network/LocationWeather.cs` L171-178 (`data.WeatherConditions`, unported) · L154-155 (Snow) | `tests/verify-progression.mjs` |
| `Q-140` | Progression (weather) | `StardewValley.TerrainFeatures/HoeDirt.cs` L908-940 (`dayUpdate`, no rain arm) · `StardewValley/Game1.cs` L8467-8489 (rain sweep) | `tests/verify-progression.mjs` |
| `Q-141` | Progression (economy data) | `StardewValley/Object.cs` L141-147 (bar QIDs; prices are XNB data, wiki-verified) | `tests/verify-progression.mjs` |
| `Q-142` | Progression (blacksmith) | `StardewValley/Tool.cs` L879-887 (`Items.GetById` predecessor removal) | `tests/verify-progression.mjs` |

---

## Catalogued quirks

The full detail for every ID above, grouped by phase. Each entry keeps the source's exact line references
and the test description that pins it.

## Tools and the swing

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-001` | `tilesAffected` opens with `power++`, so a charge of 0 is "level 1". A tap tills one tile, a full charge tills the 25-tile block | `Tool.cs` L915 | `charge 0-5 maps to levels 1-6, so a tap is one tile and a full charge is 25 (L915-917)` |
| `Q-002` | **Level 4 *shrinks* the line.** After `power >= 3` appended the two farthest tiles, `power >= 4` does `RemoveAt` twice and adds a six-tile block instead. A charged hoe makes a wider shape, never a longer one | `Tool.cs` L1007-1016 (down-facing; every facing repeats it) | `level 4 drops the two farthest tiles instead of widening (L939-940, L1009-1016)` |
| `Q-003` | **Level 5 copies backwards.** It loops `i` from the end of the list it just built and appends `tileLocations[i] + offset`, so the fan's own order is reversed in the second half | `Tool.cs` L1018-1023, L1053-1058 | `level 5 copies the list it already built, backwards (L950-953, L1020-1023)` |
| `Q-004` | **The facing `switch` has no `default:`,** and `extremePowerPosition` is initialised to `Vector2.Zero`. For a facing outside 0-3 the switch adds nothing, then the `power >= 6` block *outside* the switch builds its 5×5 around tile 0,0 — the map origin, not the farmer | `Tool.cs` L918, L1061-1072 | `the facing switch has no default, so a bad facing builds its 5x5 at the map origin (L1061)` |
| `Q-005` | **A hoe pays stamina from the `power` argument and only then overwrites `power` with `who.toolPower`.** So a full-charge swing that hits nothing is billed as a tap, and a tap that lands is billed correctly. Read `isEfficient` first: an efficient tool pays nothing at all | `Hoe.cs` L56-60 | `stamina is paid from the passed power, before the charge is read (Hoe.cs L56-60)` · `an efficient tool pays nothing at all (Hoe.cs L56)` |
| `Q-006` | **`Game1.stats.DirtHoed++` sits below the passability gate**, outside the `if` that tills. Any diggable tile in the fan increments the stat, whether or not the hoe could reach it, and the `continue` at L88 is what keeps un-diggable ground out | `Hoe.cs` L86-89, L106, L119 | `dirtHoed counts diggable ground the hoe could not reach (Hoe.cs L86-89 vs L106, L119)` |
| `Q-007` | **No `continue` after breaking an object.** The object branch closes at L85 and control falls through to the Diggable test, so one swing clears a weed and tills the soil under it | `Hoe.cs` L77-89 vs L106-118 | `a charged swing breaks debris and tills the same tile in one go (Hoe.cs L77-85, L106-118)` |
| `Q-008` | An object that *refuses* the tool returns false and is left in the dictionary, but it still blocks the tile for the rest of the swing's pass — `makeHoeDirt` never sees that tile | `Hoe.cs` L77-89 | `an object that refuses the hoe keeps the tile until the end of the day (Hoe.cs L77-89)` |
| `Q-009` | **A stone tool cannot charge but swings anyway.** The accumulator only advances while `upgradeLevel + reachingBonus > toolPower`, so tier 0 never arms; `beginUsing` then calls `who.EndUsingTool()` → `animateOnce`, so the swing still happens at power 0. **A Pickaxe never charges at any tier** — the `||` is outside the tier comparison — and a FishingRod and MeleeWeapon are excepted from the tier test. No Pickaxe class is ported, so the port keeps that clause nominally on `toolType`, which is what the mines phase will switch on | `Tool.cs` L632-636 · `Game1.cs` L13014 | `a stone tool cannot charge, and still swings on the press (L632-636, L605-621)` · `a pickaxe never charges at any tier, so the tier test is only half the branch (Tool.cs L632)` · `a stone tool never charges, however long the key is held (Game1.cs L13014)` |
| `Q-010` | **`toolPowerIncrease` does not cap.** `toolPower++` is unconditional and the switch stops at case 5, so a 6th charge changes nothing visible — the limit is the *caller's* `upgradeLevel + reachingBonus > toolPower` test, not this method | `Farmer.cs` L6972, L6979-7009 vs `Game1.cs` L13014 | `toolPowerIncrease caps at five and drives the jitter ladder (Farmer.cs L6972-7009)` |
| `Q-011` | A pickaxe skips charge 1 entirely: `if (CurrentTool is Pickaxe && toolPower == 1) toolPower += 2` | `Farmer.cs` L6973-6976 | `a pickaxe-style tool skips charge 1 as the source does (Farmer.cs L6973-6976)` |
| `Q-012` | A charge buys **only** the hold frame: `(170 + toolPower * 30) * toolSpeedModifier`. It does not make the swing start sooner | `FarmerSprite.cs` L1272 | `the recovery hold is what a charge actually buys (L1272)` |
| `Q-013` | The pour's frame table ignores the tool's speed modifier that the hoe's table applies | `FarmerSprite.cs` L1435-1464 | `the pour ignores the tool speed modifier (FarmerSprite.cs L1435-1464)` |
| `Q-014` | **Every swing begun at `Stamina <= 0` while `usingTool` is set takes double frames.** `canMoveNow` is the line that clears `usingTool` and it runs at the end of the animation, so the flag is still set when the frames are built. The swing that *drains* you is not doubled — it was built while stamina was still positive | `FarmerSprite.animateOnce` L690-696 | `an exhausted farmer swings at half speed (FarmerSprite.animateOnce L690-696)` |
| `Q-015` | The can pays `2 * (power + 1)` stamina for tiles it will not touch (it pays for its own fan), and spends `power + 1` from the tank. `pouringOn` counts only soil that actually accepted water, and the water is spent regardless | `WateringCan.cs` L165-192 | `a charged can waters its fan and pays for the tile under the spout (L167-170, L191)` · `pouring on grass waters nothing and still spends the water (L165, L191)` |
| `Q-016` | Refill is decided by the **aimed tile alone**, before the area is computed, so a full-charge swing aimed at a pond fills the can and waters nothing in its own fan | `WateringCan.cs` L155-158 | `the refill is decided by the aimed tile, whatever the area covers (L155-158)` |
| `Q-017` | A bottomless can lies through its getter (`waterLeft` always reads max) and never spends | `WateringCan.cs` L14-15, L25-34, L189-192 | `a bottomless can always reads full and never spends (WateringCan.cs L14-15, L25-34, L189-192)` |
| `Q-018` | `emptyCanPlayed` latches until **every** use key is up again, so an empty can shrugs once per press, not once per frame. The reset is in `tickUpdate`, not in `resetLocalState` | `WateringCan.cs` L221-229 (latch) · L242-244 (`areAllOfTheseKeysUp` reset) | `an empty can waters nothing, shrugs once, and latches (L221-229, HoeDirt.cs L683)` |
| `Q-019` | Seeds are the one tool resolved on the **press**: `DoFunction` runs inline and returns, no swing | `Tool.cs` L638-644 | `sowing is the one tool that resolves on the press (Tool.cs L638-644)` |
| `Q-020` | A click past arm's length does not refuse the action, it **silently falls back** to the faced tile. `withinRadiusOfPlayer` is Chebyshev ≤ 1 of the tile underfoot | `Utility.cs` L4118-4126 | `a click past arm's length falls back to the facing tile (Utility.withinRadiusOfPlayer L4118-4126)` |
| `Q-021` | A facing swing lands **one tile ahead of the box**: `GetToolLocation` is the box edge + 48 px in the facing direction at the source's `tileSize: 64`, which is one tile beyond a 12×8 box centred in a 64 px tile | `Character.cs` L1193-1241 | `useTool aims by facing and spends the aim (Farmer.cs L6839-6841)` |

## Mining: the pickaxe and the resource clumps

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-022` | **The clump dedupe ticker is seeded at `-1`, not 0.** The source seeds `Tool.swingTicker` with `Game1.random.Next(999999)` (Tool.cs L79) so a fresh tool's first hit never collides with a clump's default `lastToolHitTicker = 0`; this port seeds `swingTicker = 0` (Tool.js L136-140), so `ResourceClump._lastToolHitTicker = -1` compensates — no tool can hold that value, and the first hit always lands. A refused swing still consumes the ticker slot, because L146 writes it **before** the switch | `Tool.cs` L79 · `ResourceClump.cs` L142-146 | `the dedupe: first hit lands, a second call from the same swing is refused (ResourceClump.cs L142-146)` · `the ticker is written before the switch, so a refused swing consumes the slot (ResourceClump.cs L146)` |
| `Q-023` | **`Utility.clampToTile` is called and discarded.** Pickaxe.cs L90 clamps a temporary `Vector2` — it mutates the temp, never the `x`/`y` scalars the strike reads — and the result is thrown away. The port keeps the line as a comment (`Pickaxe.js` L163-164); no call, no behaviour to pin | `Pickaxe.cs` L90 · `Utility.cs` L1851-1856 | (comment only — the scan tests below pin the scalars the discarded call never touches) |
| `Q-024` | **The margin scan moves the scalars even when it finds nothing.** The ±8 px slide rewrites `tileX`/`tileY` whether or not an object is there, so `aimedAt` is the **post-scan** tile; the terrain-feature question (L123-126) is the one place the source answers from the **pre-scan** vector, and only when the aimed tile had no object | `Pickaxe.cs` L99-126 | `the margin scan slides the aim by the 8 px margin, up/down first when facing up or down (Pickaxe.cs L99-110)` · `the margin scan asks the terrain feature of the ORIGINAL tile (Pickaxe.cs L123-126, the quirk)` |
| `Q-025` | **`MinutesUntilReady > 0` is the gate, not the health.** A stone whose timer is already spent skips the damage line entirely (L137), and the break runs on the *next* hit through the `<= 0` branch (L169-178) — a spent stone is not "free", it just never takes damage again | `Pickaxe.cs` L137, L169-178 | `the MinutesUntilReady > 0 gate: a spent stone skips the damage and breaks on the next hit (Pickaxe.cs L137, L169-178)` |
| `Q-026` | **Two stone damage formulas coexist.** `Pickaxe.doFunction` deals `max(1, upgradeLevel + 1) + additionalPower` (L139, floored, additive power); `Object.performToolAction`'s own stone arm deals `upgradeLevel + 1` (L1123, no floor, no `additionalPower`). Both are ported as written; the divergence is not a port bug | `Pickaxe.cs` L139 · `Object.cs` L1123 | `the stone arm: damage, the 200 ms shake, and the early return while it stands (Pickaxe.cs L131-146)` · `Object.performToolAction stone arm: the zero-damage table and the 100 ms shake (Object.cs L1121-1137)` |
| `Q-027` | **`BoulderStrength` is declared and never read.** L12 declares the constant as 4; the break test at L202 uses the literal `4`. The port keeps both — the constant as data, the literal as the strike | `Pickaxe.cs` L12, L202 | `the boulder break runs at the literal 4, not BoulderStrength (Pickaxe.cs L12, L202)` |
| `Q-028` | **The boulder reset charges nothing.** A swing on a *different* tile resets `hitsToBoulder = 0` and stores the tile — no `+ power + 1`, no shake (L196-201). The first swing on any boulder always resets, so four charged swings on one tile are needed before the literal-4 break | `Pickaxe.cs` L191-204 | `the boulder arm: refusal below steel, the charge on the same tile, the reset on a new one (Pickaxe.cs L180-235)` |
| `Q-029` | **A surviving mine-rock hit overwrites the 500 ms shake with 100.** L223 arms 500 for the mine rocks; L248 then sets `shakeTimer = 100` on every surviving hit — the same call, the long wobble never survives a hit | `ResourceClump.cs` L223 vs L248 | `the mine-rock 500 is overwritten to 100 on a surviving hit (ResourceClump.cs L223 vs L248)` |
| `Q-030` | **The location veto fires only on a break.** `GameLocation.performToolAction` returns true only when a clump **broke** (L16292-16297); a surviving hit keeps the loop going and the method answers false at L16306. So the pickaxe's `swingBlocked` early return (L94-97) is a *break* veto, not a "something is there" veto | `GameLocation.cs` L16290-16306 · `Pickaxe.cs` L94-97 | `performToolAction hits the clump under the aim and returns true only on the break (GameLocation.cs L16290-16297)` · `the location veto ends the swing before any object is looked at (Pickaxe.cs L94-97)` |
| `Q-031` | **The clump tick counts seconds as milliseconds.** `GameLocation.updateResourceClumps` passes `deltaTime` (seconds) to `tickUpdate`, which subtracts from a millisecond timer — the source's own unit slip, kept. `tickUpdate` also always answers false, and its countdown can go negative within one tick | `GameLocation.cs` L4167-4170 · `ResourceClump.cs` L504-515 | `the clump tick loop counts seconds as milliseconds and never removes (GameLocation.cs L4167-4170)` · `tickUpdate counts milliseconds down and always answers false (ResourceClump.cs L504-515)` |
| `Q-032` | **The green-rain bush's `destroy` answer is inverted in the port.** The source answers `true` for a green-rain bush (L436, after sprites, XP and the moss debris — all green-rain content); the port answers `false` for every unknown clump, so a bush is never "destroyed" here. A documented deviation, not a port bug | `ResourceClump.cs` L401-438 | `the green-rain bush arms the 500 ms shake, and the port's destroy branch answers false (ResourceClump.cs L226-233, L400-438)` |
| `Q-033` | **The Object shake tick stubs its health reset.** `updateWhenCurrentLocation` (L2753-2760) decrements `shakeTimer` in milliseconds; the source's `health = 10` reset belongs to the unported health surface, so the port clamps the timer at 0 and leaves `health` alone | `Object.cs` L2753-2760 | `updateWhenCurrentLocation decrements the shake in milliseconds and clamps at zero (Object.cs L2753-2760)` |

Port-side stand-ins the mining phase pinned (not source bugs, but the same "looks wrong until you read
the comment" class): `destroy()` **reports** `{ tile, drops }` instead of scattering debris — the source's
`createRadialDebris`/`createMultipleItemDebris` (ResourceClump.cs L243, L299-398) are unported, so the
location's `onResourceClumpDestroyed` hook (GameLocation.js L724, no source counterpart) delivers the
report and the demo grants it through `player.addItemToInventoryBool` plus a toast (`main.js` `grantDrop`,
L1785); the chance drops (sap 0.1 at L286, emerald 0.25 at L387) are rolled by the host with
`Math.random()`, and the port's `destroy` accepts an injected roll source for tests. The demo's stones are
built with raw `itemId: '8'/'10'/'12'/'14'/'25'` so the constructor's stone table fires (ItemRegistry is
unported; `(O)390` = Stone is this project's naming convention), and `DROP_NAMES` stands in for the
`Game1.objectData` name lookup. The Axe clause in `ResourceClump` is nominal — `toolType === 'Axe'` with
fake-subclass fixtures standing in, since `Axe.cs` is not ported — and the dead `Pickaxe` clause in
`Tool.beginUsing` stays dead (Pickaxe overrides `beginUsing` outright, Pickaxe.cs L75-80).

## Farming

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-034` | **`fullyGrown` is never set for a one-shot crop** — `growCompletely` only sets it inside `if (RegrowsAfterHarvest())`. "Ready to pick" is the phase test `currentPhase >= phaseDays.Count - 1`, and what stops a mature crop growing is the `99999` sentinel appended to `phaseDays` | `Crop.cs` L457-466, L262-263, L850, L856 · `HoeDirt.cs` L453 | `the sentinel, not a flag, is what stops a mature crop (L850 + L856)` · `phaseDays is the data plus the 99999 sentinel (Crop.cs L262-263)` |
| `Q-035` | The night's water test is the literal `state != 1`, not a "is wet" call, so a `HIDDEN` dirt (state 2) counts as dry and grows nothing while still drying out | `Crop.cs` L840 | `a dry night grows nothing, and the test is the literal 1 (Crop.cs L840-847)` |
| `Q-036` | **An unknown seed ID still plants** and comes back instantly mature: the lookup's `else` arm copies the seed ID into `netSeedIndex`/`indexOfHarvest` and never sets `phaseDays`, so `currentPhase >= phaseDays.Count - 1` is true on a zero-length list | `Crop.cs` L288-292 · `HoeDirt.cs` L453 | `an unknown seed still plants, and is instantly mature (L288-292 + HoeDirt.cs L453)` |
| `Q-037` | Fertilizer cannot compound — `applySpeedIncreases` **rebuilds** `phaseDays` from the data before measuring it — and it can never shorten phase 0 below one day | `Crop.cs` L615, L636 | `speed increases do not compound, because phaseDays is rebuilt first (L615)` · `the first phase can be shortened but never emptied (L636)` |
| `Q-038` | One fertilizer per tile; `(O)368`/`(O)369` are refused once the crop has left phase 0; the `'0'` slot means "none" | `HoeDirt.cs` L1051-1067, L1033-1040 | `fertilizer rules: one per tile, and the cheap ones go on before sprouting (L1051-1067)` |
| `Q-039` | `dayUpdate`'s dry-out assigns `state = 0` unconditionally, so a `HIDDEN` dirt comes back as ordinary visible soil overnight | `HoeDirt.cs` L933 | `dayUpdate dries a HIDDEN dirt back to visible soil (L933 assigns 0 unconditionally)` |
| `Q-040` | Winter kills an outdoor out-of-season crop but leaves a wild seed standing as dead stalks | `HoeDirt.cs` L927-930 · `Crop.cs` L835 | `winter destroys an outdoor out-of-season crop, but leaves a wild seed as dead stalks (L835, L927-930)` |
| `Q-041` | The paddy cache is trusted until something explicitly asks for a re-check, so a pond placed later does not water an existing crop until the cache is invalidated | `HoeDirt.cs` L877-885 | `the paddy cache is trusted until asked to re-check (L877-885)` |
| `Q-042` | `dayUpdate` snapshots the feature dictionary first, so a feature destroyed during the night cannot make the loop skip its neighbour; a feature that has left the map is dropped rather than updated | `GameLocation.cs` L5076, L5081-5084 | `dayUpdate snapshots the map first, so a removal cannot skip a feature (L5076)` |
| `Q-043` | Season update consumes the fertilizer **only** when nothing in-season is growing on the tile | `HoeDirt.cs` L943-960 | `seasonUpdate consumes fertilizer only when nothing in-season is growing (L943-960)` |

## Movement, collision, the farmer

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-044` | `halt()` matches on `(command & 0x40) == 64`, so a command of 65 (halt OR a direction bit) also halts | `Farmer.cs` L6955 | `halt matches on (command & 0x40) == 64, so 65 halts too (L6955)` |
| `Q-045` | A press **inserts at the front** of `movementDirections` and the list caps at 2, so a third simultaneous direction is silently refused | `Farmer.cs` L6913-6934 | `a press inserts at the front, so the newest direction leads` · `a third direction is refused by the Count < 2 guard` |
| `Q-046` | The diagonal factor 0.707 keys off `movementDirections.Count`, not the move flags | `Farmer.cs` L8112 | `the 0.707 diagonal factor keys off movementDirections, not the move flags (L8112)` |
| `Q-047` | Opposite keys held at once leave the **first test in charge** — the up/down branch is tested before left/right and returns | `Game1.cs` L13057 | `opposite keys held at once leave the first test in charge (L13057 first)` |
| `Q-048` | Knockback sign: `position.Y -= yVelocity` in `MovePosition`, but the raft integrates `position.Y += yVelocity`. Positive `yVelocity` means **up** for the farmer and **down** for the raft | `Farmer.cs` L8551 vs L5692 | `a positive yVelocity moves UP, per position.Y -= yVelocity (L8551)` · `a raft integrates position.Y += yVelocity, opposite to knockback (L5692)` |
| `Q-049` | A blocked impulse still decays rather than parking at full speed; a NaN velocity is scrubbed rather than carried into `Position` | `Farmer.cs` L8552-8561, L8539-8543 | `a blocked impulse still decays instead of parking at full speed (L8565-8574)` |
| `Q-050` | `getMovementSpeed` floors at **1 pixel** (`Math.Max(1f, …)`), so a farmer with speed 0 still creeps, and the whole formula is `(speed + addedSpeed) * 0.066 * ElapsedGameTime.Milliseconds` — milliseconds, not seconds | `Farmer.cs` L8101-8120 (0.066 at L8109, floor at L8110-8111, 0.707 at L8112-8114) | `the source floor of one pixel survives a zero stat` · `getMovementSpeed is (speed + addedSpeed) * 0.066 * ms in the source space` |
| `Q-051` | **Mid-swing strafing returns a flat `2f`** — not the walk stat, not `speed + addedSpeed`: `if (UsingTool && canStrafeForToolUse()) return 2f`. A running farmer who swings drops to a literal 2 | `Farmer.cs` L8103-8106 | `holding a tool still swaps the stat so strafing changes speed (L9137-9148)` |
| `Q-052` | The bounding box is a `(int)` cast of a fractional position, and `Tile` is measured from the **box centre**, not from `Position` | `Character.cs` L1355 | `a fractional position floors like the (int) cast` · `Tile is measured from the box centre, not from Position` |

## Collision (GameLocation)

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-053` | **The `Passable` key means the opposite thing on the two layers.** On Back, its presence blocks; on Buildings, a bare tile blocks and `Passable` opens it. Key *presence* is all that matters, so `Passable=""` still blocks | `GameLocation.cs` L2785-2799 vs L2827 | `Back layer: a Passable key BLOCKS (L2785-2797)` · `Buildings layer: Passable means walkable here (L2827) - the asymmetry this suite exists for` |
| `Q-054` | `isCollidingPosition` returns **false** for a box that is out of bounds — the map border has to be made of impassable tiles, and hanging off the far edge is explicitly *not* out of bounds | `GameLocation.cs` L2502-2513 | `isCollidingPosition returns FALSE for an out-of-bounds box (L2502-2513)` |
| `Q-055` | Corner order differs between the two probe helpers, and `_TestCornersTiles` visits **bottom-left before bottom-right**. `_TestCornersWorld` does not dedupe, so a degenerate box tests one point four times | `GameLocation.cs` L2392-2418 | `_TestCornersTiles order is TR, TL, BL, BR` · `_TestCornersWorld does not dedupe…` |
| `Q-056` | Current corners are inclusive — `(Right - 1)`, `(Bottom - 1)` — while next-position corners divide like C# ints, so a full tile edge counts as the next column | `GameLocation.cs` L2548-2553 | `current corners are inclusive: (Right - 1) and (Bottom - 1) (L2548-2553)` |
| `Q-057` | Standing still is always legal, even inside a solid tile: the current-corner set is skipped | `GameLocation.cs` L2540-2547 | `standing still is always legal, even inside a solid tile (current-corner skip)` |
| `Q-058` | `null` character **is** a collision unless `ignoreCharacterRequirement` is passed | `GameLocation.cs` L2514-2517 | `a null character IS a collision (L2514-2517)` |
| `Q-059` | A terrain feature is asked `isPassable(character)`, so the answer depends on who asks (a trellis crop blocks the farmer and not a junimo) | `GameLocation.cs` L2687 | `terrainFeatures ask isPassable(character), so the answer can depend on who asks (L2687)` |
| `Q-060` | The bump-response pass runs even when no corner changed (null current corners), and passes `speed + addedSpeed` as the impact | `GameLocation.cs` L2679-2683 | `the bump pass runs even when no corner changed (null current corners, L2679)` |
| `Q-061` | `biggerThanTile` is width-only | `GameLocation.cs` L2522 | `biggerThanTile is width-only (L2522)` |

## Chests and inventories

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-062` | **A placed chest empties itself.** `performOpenChest` only sets `frameCounter = 5` (L854); the lid walk counts down one frame at a time (L1146-1158) with a 10-tick hold between frames (L1157) and **five extra ticks on the last frame** (L1159-1162, so 15). When the countdown lands on the last frame, `dumpContents()` runs and `frameCounter` goes to `-1` (L1151-1156) — the chest hands every item to the player without a menu and without a second interaction | `Chest.cs` L852-855, L1140-1163 | `a placed chest walks its lid open one frame per hold (Chest.cs L1140-1162)` · `a placed chest auto-dumps when its lid lands on the last frame (Chest.cs L1151-1156)` |
| `Q-063` | The lid is a **frame range, not a count**: `getLastLidFrame() = startingLidFrame + lidFrameCount - 1` (L329-332). A placed chest runs 501→503 (`lidFrameCount = 3`, L246); a giftbox keeps 5 (L286-288); a player chest's start is `ParentSheetIndex + 1` (L237-243) | `Chest.cs` L40-47, L246, L286-288, L329-332 | `a placed chest: lidFrameCount 3, startingLidFrame 501, last frame 503 (Chest.cs L40, L42, L246, L329-332)` · `a giftbox keeps lidFrameCount 5 (Chest.cs L42, L286-288)` |
| `Q-064` | **An empty chest is removed on interact — even when the same press just opened its lid.** `checkForAction` runs the open branch, then falls through to `if (items.count === 0 && (!playerChest || this.giftbox)) location.removeObjectAt(...)` (L829-842): the lid starts animating on an object that is already gone from the dictionary | `Chest.cs` L794-842 | `an empty placed chest is removed from the world when interacted with (Chest.cs L829-842)` |
| `Q-065` | The pickaxe break demands an **exact** state: empty, lid on the LAST frame, and `frameCounter === -1` (L452-465) — a closed lid, a non-empty chest or a mid-animation chest all refuse. A **player chest never breaks** from a heavy tool, it only shakes (L395-450), and the shake decays in milliseconds with `health` snapping back to 10 (L1076-1083) | `Chest.cs` L381-465, L1076-1083 | `a pickaxe breaks an empty placed chest whose lid is on the LAST frame (Chest.cs L452-465)` · `the pickaxe break refuses a closed lid, a non-empty chest and a mid-animation chest (Chest.cs L452)` · `a player chest never breaks from a heavy tool - it only shakes (Chest.cs L395-450)` · `the shake decays in milliseconds and snaps health back to 10 (Chest.cs L1076-1083)` |
| `Q-066` | **`addItem` merges first, spends a slot second, and counts nulls against capacity.** The stack sweep runs over *every* slot and each merge can overflow (L872-882); only after the sweep does the capacity test compare the **slot count** — nulls included — against `getActualCapacity()` (L883-887). A chest full of nulls is full. The answer is the leftover item, or `null` when everything fit | `Chest.cs` L867-889 | `addItem merges into a matching stack first and spends a slot for the remainder (Chest.cs L872-886)` · `addItem counts SLOTS against the capacity, nulls and all (Chest.cs L870, L883)` · `addItem hands back the item when the chest is full (Chest.cs L883-888)` |
| `Q-067` | Capacity is a slot count by special type: 9 (mini shipping bin, Junimo chest), 1 (enricher), 70 (big chest), **36 default** (L891-905) | `Chest.cs` L891-905 | `GetActualCapacity answers 9 / 1 / 70 / 36 by special type (Chest.cs L891-905)` |
| `Q-068` | **`consumeStack` answers `null` when it consumes to zero** — the item vanishes rather than becoming a zero-stack (L658-670). `addItem` reads that `null` as "the whole stack fit" (L877-880). The `Stack` getter floors at 0 (L226) and the setter does **not** clamp outside game mode 3 (L230-237) — the clamp is a multiplayer guard, and dropping it is what makes `addToStack`'s overflow arithmetic (L504-522) reachable at all | `Item.cs` L226-237, L504-522, L658-670 | `Item.consumeStack(0) answers this, consuming to zero answers null (Item.cs L658-670)` · `Item.Stack setter stores untouched in single-player (Item.cs L230-237)` · `Item.addToStack reports the overflow and caps the stack (Item.cs L504-522)` |
| `Q-069` | `Inventory.Count` **includes null slots** (L28-29), so `HasEmptySlots` is `Count > CountItemStacks()` (L74-77) and `RemoveEmptySlots` sweeps **backwards** with an early-out when there is nothing to remove (L120-133). `Remove(null)` answers false without touching the list, and `Remove` takes the **first** identity match, leaving duplicates (L363-368) | `Inventory.cs` L28-29, L74-77, L120-133, L363-368 | `Inventory.Count includes null slots (Inventory.cs L28-29)` · `Inventory.HasEmptySlots is Count > CountItemStacks (Inventory.cs L74-77)` · `Inventory.RemoveEmptySlots sweeps backwards and stops at full (Inventory.cs L120-133)` · `Inventory.Remove(null) answers false without touching the list (Inventory.cs L363-366)` |
| `Q-070` | `checkForAction` **always answers true** (L843) — the activity probe cannot be refused by a chest; "nothing happened" is expressed by the branches themselves, not by the return value | `Chest.cs` L758-844 | `checkForAction answers true to the activity probe (Chest.cs L760-763)` |
| `Q-071` | A **giftbox** dumps its contents straight to the player, halts the farmer, and leaves the world on the same interact (L766-772, L829-842) | `Chest.cs` L766-772, L829-842 | `a giftbox halts the farmer, dumps its contents and leaves the world (Chest.cs L766-772, L829-842)` |

## Shipping bin and pricing

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-072` | The lid starts **paused** with `pingPongMotion` **0** — motion is only ever set by open/close, so a fresh bin is still and closed until a farmer walks into the open area | `ShippingBin.cs` L38, L42 vs L113, L127 | `initLid builds the lid with the source sprite literals (ShippingBin.cs L30-46)` |
| `Q-073` | `closeShippingBinLid` **refuses to move a lid already at frame 0** (the `> 0` gate), so the close animation never runs on a closed bin | `ShippingBin.cs` L121 | `closeShippingBinLid only moves a lid above frame 0 (ShippingBin.cs L118-130)` |
| `Q-074` | A paused sprite returns **before** the timer accrues, so a resume steps exactly the frames the unpaused time earns — no burst on the first tick after opening | `TemporaryAnimatedSprite.cs` L1685-1688 before L1731 | `tickLid: a paused sprite accrues no timer and moves no frame (TemporaryAnimatedSprite.cs L1685-1688 before L1731)` |
| `Q-075` | `timer > interval` is **strict** and the while-loop can step several frames in one tick, subtracting one interval per step | `TemporaryAnimatedSprite.cs` L1866, L1916 | `tickLid: the timer is strict and one tick can step several frames (TemporaryAnimatedSprite.cs L1866, L1916)` |
| `Q-076` | The ping-pong reversal clamps **inside** the strip: the top end sets motion -1 and the frame back to `animationLength - 1`; the bottom end sets motion 1 and the frame to 0 | `TemporaryAnimatedSprite.cs` L1882-1891, L1892-1896 | `tickLid: the top reversal clamps inside the strip (TemporaryAnimatedSprite.cs L1882-1891)` · `tickLid: the bottom reversal clamps to frame 0 (TemporaryAnimatedSprite.cs L1892-1896)` |
| `Q-077` | `holdLastFrame` (the lid's flag) is **inert** under ping-pong — the reversal clamps first, so the `holdLastFrame` clamp never runs. The flag stays on the ported state for the day a non-ping-pong sprite arrives | `ShippingBin.cs` L34 vs `TemporaryAnimatedSprite.cs` L1937-1952 | `initLid builds the lid with the source sprite literals (ShippingBin.cs L30-46)` |
| `Q-078` | The click hit rect is the footprint shifted **up** one tile and extended downward (`Y -= 64`, `Height += 64`), so the tall lid is clickable from the tile in front | `ShippingBin.cs` L177-178 | `canLeftClick: the hit rect is the footprint shifted up one tile and extended (ShippingBin.cs L174-180)` |
| `Q-079` | `leftClicked` gates on distance ≤ 2 from `(tileX + 0.5, tileY)` and consumes the click **only on success** | `ShippingBin.cs` L186, L193 | `leftClicked ships a shippable active item within 2 tiles and consumes the click (ShippingBin.cs L182-196)` · `leftClicked gates: distance > 2, unshippable item, or no farm all fall through (ShippingBin.cs L184-195)` |
| `Q-080` | `IsInCurrentLocation` degenerates to "has a location assigned" in the one-location demo, and its only source callers are the **stripped `localSound` gates** — the port keeps the method as the query it is, on `Building` where the source defines it | `Building.cs` L361-369 · callers `ShippingBin.cs` L109, L123, L140 | `Building.IsInCurrentLocation degenerates to "has a location" in the one-location demo (Building.cs L361-369)` |
| `Q-081` | The base `Item.sellToStorePrice` is `salePrice() / 2`, which on the base's -1 is **-0.5** — a negative half, not a clamp | `Item.cs` L532, L538 | `Item.sellToStorePrice is salePrice / 2, so the base answers -0.5 (Item.cs L529-533, L538)` |
| `Q-082` | `Object.sellToStorePrice` floors at 1 **only when the price is positive**, and `(O)493` halves **after** the multipliers | `Object.cs` L7219-7222, L7215-7218 | `Object.sellToStorePrice: the difficulty floor applies only to positive prices (Object.cs L7219-7222)` · `Object.sellToStorePrice: (O)493 halves after the multipliers (Object.cs L7215-7218)` |
| `Q-083` | The tackle branch gates on `Category == -22`, **not on the class**, and reads `FishingRod.maxTackleUses` — a static — off the constructor. The port reads it as `this.constructor.maxTackleUses`, so a fake supplies the constant the way a real tackle item would | `Object.cs` L7209-7212 | `Object.sellToStorePrice: the tackle branch scales by remaining uses and truncates (Object.cs L7209-7212)` |
| `Q-084` | The QID table inside `salePrice` runs its `Game1.year <= 1` arms because the port pins `GAME_YEAR = 1` (year unported) — the early-game prices are live, the later-year arms are dead code until a year exists | `Object.cs` L7237-7274 | `Object.salePrice: the QID table runs its Game1.year <= 1 arms because GAME_YEAR = 1 (Object.cs L7237-7274)` |
| `Q-085` | **`addItemToInventoryBool`'s success test is vacuous.** `addItemToInventory` mutates the item and returns that same object as the remainder, so `remainder?.Stack != item.Stack` compares the object with itself — a **partial landing answers false**, contradicting the doc comment's "at least partially added". Only a full landing (null remainder) or a `SpecialItem` succeeds | `Farmer.cs` L4418 vs L4313, L4345; doc at L4399 | `Farmer.addItemToInventoryBool: a partial landing answers false — the vacuous Stack compare (Farmer.cs L4400-4432)` |
| `Q-086` | A bare `SpecialItem` **is** trashed: the class's ctors never set the `specialItem` flag — callers set it on plain items — and `canBeTrashed` gates on the flag, not on the class | `SpecialItem.cs` L156-214 · `Item.cs` L74, L560-563 · callers `Event.cs` L1642, `Game1.cs` L7532 | `Item.canBeTrashed: the specialItem flag gate, not the class (Item.cs L560-563)` |
| `Q-087` | `Farmer` pads its inventory with nulls up to `maxItems` = 12 **in the constructor** — without the padding every harvest grant would fail | `Farmer.cs` L601-602, L2072-2075 | `Farmer pads its inventory with nulls up to maxItems = 12 (Farmer.cs L601-602, L2072-2075)` |
| `Q-088` | The overnight sale pays `sellToStorePrice(-1) * Stack` — the **raw** price — not the doubled `salePrice` the shop UI would show, and counts only `Object`-nominal items; it clears the bin and `lastItemShipped` after | `Game1.cs` L8047-8049, L8061, L8202-8203 vs `Object.cs` L7213 vs L7277 | `the overnight sale pays Object-nominal items only and clears the bin after (Game1.cs L8035-8062, L8202-8203)` |
| `Q-089` | A mini-shipping chest folds into the bin **before** the sale runs; the demo's one chest is a plain placed chest, so the fold loop is inert there and exercised only by a fake | `Game1.cs` L7970-8000 | `a mini-shipping chest folds into the bin before the sale runs (Game1.cs L7963-8005)` |

Port-side stand-ins the shipping phase pinned (not source bugs, but the same "looks wrong until you read
the comment" class): the lid's open area and the building bounding box scale the source's 64px literals by
the **location's** `tileSize` (`ShippingBin.cs` L44-45, `Building.cs` L2153-2156); `ShippingBin.leftClicked`
takes the farmer as a parameter because the source reads the `Game1.player` global; demo harvest crops carry
an explicit `type: 'Vegetable'` so they pass the shipping gate (`Object.cs` L1627 — the seed pack that would
set it is unported); `difficultyModifier` and `maxTackleUses` are constructor/option stand-ins for
`Game1.MasterPlayer.difficultyModifier` and the `FishingRod` static.

## Crafting

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-090` | **The backpack consume loop forgets its clamp.** `consumeIngredients` takes `toRemove = requiredCount` raw (L284), while the container loop right below it (L310) and both loops of `ConsumeAdditionalIngredients` (L392, L417) clamp with `Math.Min`. For any positive stack the two agree; they diverge only when the matched stack reads **0** — the unclamped form hands `consumeStack` a positive count and the slot clears via its `null` answer, the clamped form hands `0` and `consumeStack(0)` is a no-op that keeps the slot | `CraftingRecipe.cs` L284 vs L310, L392, L417 | `the unclamped backpack loop clears a zero-stack slot the clamped loop would keep (CraftingRecipe.cs L284 vs L310)` |
| `Q-091` | **A negative requirement inflates the stack in both consume forms.** `toRemove` negative makes `stack - toRemove` grow, and the port's `stack` getter floors negatives at 0 (Item.js L101-103) rather than refusing | `CraftingRecipe.cs` L284 · `Item.cs` L668 | `a negative requirement inflates the stack in both consume forms (CraftingRecipe.cs L284, Item.cs L668)` |
| `Q-092` | **The consume walks and the count walks disagree on direction.** `consumeIngredients` sweeps the backpack **backwards** (L280) and `ConsumeAdditionalIngredients` walks the pair list backwards too (L382), while `getItemCountInList` walks its list **forwards** (Farmer.cs L3256-3267) and `getCraftableCount` walks backwards again (L468) — order cannot matter to a sum, and the source disagrees anyway | `CraftingRecipe.cs` L280, L382, L468 · `Farmer.cs` L3256-3267 | `consumeIngredients walks the backpack backwards and stops at the requirement (CraftingRecipe.cs L280-291)` · `getItemCountInList walks a supplied list forward and sums stacks (Farmer.cs L3256-3267)` · `ConsumeAdditionalIngredients clamps both loops and walks the pair list backwards (CraftingRecipe.cs L380-441)` |
| `Q-093` | **The two ingredient counts disagree on purpose.** `getItemCountInList` and `ItemMatchesForCrafting` compare `QualifiedItemId` on **any** `Item` shape — the base class defines it (Item.cs L187) — while `getCraftableCount` gates on `is Object` (L470, L479). A bare-`Item` stack counts toward "do I have the ingredients" and not toward "how many can I craft" | `CraftingRecipe.cs` L159-180, L470, L479 · `Item.cs` L187 | `getCraftableCount counts only Object-shaped items and divides per ingredient (CraftingRecipe.cs L456-492)` · `doesFarmerHaveIngredientsInInventory checks the backpack, then the extra list (CraftingRecipe.cs L159-180)` |
| `Q-094` | **An empty recipe list answers -1, not 0.** `getCraftableCount` seeds `craftableCount = -1` (L458) and the first ingredient seeds it unconditionally (L486-489) — with no ingredients the "unknown" sentinel survives | `CraftingRecipe.cs` L458, L486-489 | `getCraftableCount answers -1 for an empty recipe list and applies the (O) rule (CraftingRecipe.cs L458, L464-467)` |
| `Q-095` | **The chest overload dereferences a null chest.** L450 flattens `additional_material_chests[c].Items` with no null check — a null entry throws in the source. The port dispatches the two C# overloads on shape (an array whose entries carry an `items` inventory is chests, the `addItemToInventory` precedent) and skips nulls instead | `CraftingRecipe.cs` L443-454 | `getCraftableCount flattens a chest list through the L443-454 overload` |
| `Q-096` | **The name lookup falls back to the literal `'Torch'`.** A name in neither dictionary re-reads the static `craftingRecipes["Torch"]` (L103-104) — the demo registers under that exact key, so the fallback is the live path, not dead code | `CraftingRecipe.cs` L93-104 | `the dictionary lookup prefers cooking when flagged, else crafting, else Torch (CraftingRecipe.cs L93-104)` |
| `Q-097` | **The output loop is last-count-wins.** Repeated output pairs overwrite `itemToProduce` / `numberProducedPerCraft` (L128-132) — the **last** pair is the one that crafts | `CraftingRecipe.cs` L128-132 | `the output loop is last-count-wins (CraftingRecipe.cs L128-132)` |
| `Q-098` | **`bigCraftable` reads field 3 for crafting recipes only** (L121), and the field's parser accepts only `"true"`/`"false"` — anything else takes the false default, so the demo's `"0"` means false | `CraftingRecipe.cs` L121 | `bigCraftable reads field 3 only for crafting recipes (CraftingRecipe.cs L121)` |
| `Q-099` | **`knowsRecipe` reads the farmer's own dictionaries, not the static tables** — and checks crafting **before** cooking after stripping a trailing `" Recipe"` (Farmer.cs L5615-5626). The menu's display filter (`CraftingPage.GetRecipesToDisplay`, L108-119) gates on the same farmer dictionary, so seeding it is the right gate | `Farmer.cs` L5615-5626 · `CraftingPage.cs` L108-119 | `knowsRecipe strips " Recipe", checks crafting first, then cooking (Farmer.cs L5615-5626)` |

Port-side stand-ins the crafting phase pinned (not source bugs, but the same "looks wrong until you read
the comment" class): `InitShared` (CraftingRecipe.cs L72-76) reaches `DataLoader`/`Game1.content` and is
unported, so the static `Map`s are host-filled — the demo registers one recipe, `'Torch'`, with a demo
content string `'390 5//93 1/0//Torch'` (the `DROP_NAMES` precedent): the **5-stone cost is the demo's own**
(the shipped recipe wants wood, and no wood source exists in this world — the mine rocks' `(O)390` is the
only reliably obtainable material), while the **output id "93" is the source's** (`Torch.cs` L30-33:
`Torch() : base("93", initialStack)`, confirmed by NPC.cs L6954's `"(O)93"` test) and field 5 carries the
display name because `getItemData` is a stub. `getItemData`/`createItem`/`LogParseError` stay stubs
(ItemRegistry unported), `TokenParser.ParseText` passes through, and every `Game1.player` read takes a
duck-typed `farmer` parameter — with one deliberate duplication: `getSkillNumberFromName` lives in
**both** `Farmer.js` (L2080, the source's own copy at Farmer.cs L7205-7217) and `CraftingRecipe.js`
(`skillNumberFromName`), because the reverse import (CraftingRecipe → Farmer) would close the cycle the
`ShippingBin.leftClicked(player)` precedent keeps open. The craft trigger key is a host choice too: the
source's default options bind `C` to `useToolButton` (Options.cs L311-315), and the demo polls `Space`/`E`
as the use button instead, which leaves `C` free for the craft press. And the decompile has **no
`StackItem` class** — the port's `StackItem` (Item.js L281, extends `Item`) is the demo's stand-in for the
plain stackables the game models as `Object` subclasses, so the nominal `is Object` test counts it
alongside `Object`.

## Engine

| ID | Quirk | Source | Pinned by |
| --- | --- | --- | --- |
| `Q-100` | The fixed step caps how much catch-up one frame may do and **drops** the rest with a `drop-steps` event rather than spiralling after a slow frame, while whatever is left under a step stays as accumulator debt so nothing is silently discarded | `Game1.Update` shape | `fixed step caps catch-up and reports dropped steps` · `paused keeps rendering but stops ticks and drains the accumulator` |
| `Q-101` | The phase bytes are the game's, not this engine's numbering, and the constructor default is `Title` (0) because `Game1._gameMode` is an **uninitialized byte** — the field's default value is what the game boots in, and what `ExitToTitle` re-sets | `Game1.cs` L298-306, L952, L2132, L2021 | `the game phases are the source bytes, not this engine numbering them` |
| `Q-102` | Held keys are **released on focus loss and stay released on refocus**, so a farmer does not walk into a wall while the window was away — and a key still physically held latches until it is released and pressed again | port-side rule (`InputManager`); this partial decompile has no input-polling class to cite | `held keys are released on blur and stay released on refocus` · `a key held across a focus loss latches until physically released` |
| `Q-103` | Sub-frame taps produce **both** edges in one tick, because the input manager samples rather than streams | as above | `a sub-frame tap is not swallowed and leaves nothing held` |
| `Q-104` | An exception thrown by one system or one draw layer is caught and reported on the `error` event; the loop keeps running and still composites | — | `a throwing system is isolated and reported every tick` · `a throwing draw layer still composites and keeps the next frame alive` |

## Host (main.js)

Ordering rules the host owns, and the ones a refactor is most likely to break. The first three are the
source's:

- **Q-105 — Harvesting beats the tool.** `canGrabSomethingFromHere` is asked on the *press*, before any tool is
  consulted, and `performUseAction` returns true there — so a pick costs no swing, no stamina, and changes
  no facing (`Game1.cs` L11617-11629).
- **Q-106 — Tool switching is refused mid-swing** — and this *is* the source's rule, not a convenience:
  `Game1.cs` L13007 gates `pressSwitchToolButton` on `!player.UsingTool && !dialogueUp && player.CanMove`,
  alongside `!flag3` and a non-empty inventory. `main.js` keeps the two gates the demo can express.
- **Q-107 — A day rollover restores stamina and never the can.** Only rain and a refill change the tank.
- **Q-108 — `state.screen` is the title flag, never `engine.paused`.** Escape pauses too, so a layer that asks the
  engine whether it is paused hides the HUD on the first Escape. `screen` is what the HUD layer, the pause
  card and the card layer all read.
- **Q-109 — The title's raw key listener is registered BEFORE the hotkey listener.** `InputManager._handleKey`
  folds the listener array in registration order and `break`s at the first `true` (L645-652), so a listener
  added earlier in the array would still let Escape pause a game nobody has started. Swapping the two
  registration lines is the bug; nothing else about the code changes.
- **Q-110 — One use press is dropped on the frame the card lifts** (`state.swallowUsePress`). A key consumed on the
  way in never reaches the polling Sets, but the engine's pointer listener has already recorded a click
  before the dismissal runs, so only the click path can leak a press — and the leak is invisible unless you
  know to look at the tile the farmer is facing.
- **Q-111 — A pointer *release* belongs on the window, not the canvas.** `InputManager` listens for `pointerdown` on
  the canvas and `pointerup` on the target (L218-221), so a synthetic `pointerup` dispatched at the canvas is
  silently ignored and the left button stays logically held — which swallows the *next* click's press edge,
  in whoever's test runs next.

## Mine (MineShaft)

The mine phase's RNG and placement quirks: the deterministic seeded RNG stand-ins that replace the
source's clock-seeded draws, the seed fold that mirrors `Utility` but never reproduces its values, the
global-location `IsOutdoors` read in `isTilePlaceable`, the `getMineArea` jungle gate that reads the
instance's level instead of its argument, the `breakStone` stub that never reports a break, the
shaft-fall landing guard the source does not have, and the shaft landing itself — dead in shipped
code, because the instance-scoped fall flag never reaches the freshly generated level that reads it.

### Q-112: The mine's RNG fields are deterministic seeded stand-ins, not the source's clock-seeded `new Random()`

- **Phase:** Mine (MineShaft)
- **Category:** RNG / Seed
- **C# Source:** `MineShaft.cs` L77, L905-906, L3627 (`mineRandom`, `findLadder`, `createLadderDown`) · `Game1.cs` L2237 (`Game1` constructor)
- **JS Port:** `src/js/locations/MineShaft.js` L277, L426 (`mineRandom`, `game1Random`)
- **Locked by Test:** `tests/verify-mineshaft.mjs` — `"the fall is seeded from the level and the Game1 stand-ins, so it is reproducible"` · `"the shaft fall lands on a random clear tile and clears the flag"`

**Observed C# Behavior**
`mineRandom = new Random()` (MineShaft.cs L77) and `random = new Random()` (Game1.cs L2237) are both unseeded, so the runtime seeds them from the clock. The desert ladder roll reads `mineRandom.NextDouble() < 0.2` (L3627) and the shaft-fall landing draws `Game1.random.Next(1, …)` (L905-906), so neither draw repeats from one run to the next.

**Why It Looks Like a Bug**
An unseeded `new Random()` reads as "this RNG is meant to be random," but the non-determinism is really just the missing seed — and headless, it means a test can never assert on the landing tile or the desert ladder chance.

**JS Preservation Note**
The "obvious" JS construct — `Math.random()`, or seeding a PRNG from `Date.now()` — would quietly restore the source's non-reproducibility. The port pins `createRandom(0)` (L277) and `createRandomFromSeeds(0)` (L426): deterministic mulberry32 stand-ins behind the same `System.Random` API. Do not swap them for an unseeded generator.

### Q-113: The seed fold mirrors `Utility.CreateRandomSeed`'s legacy sum, but the generator is mulberry32, so no draw ever matches .NET

- **Phase:** Mine (MineShaft)
- **Category:** RNG / Seed
- **C# Source:** `Utility.cs` L1219-1223 (`CreateRandomSeed`) · L1161-1164 (`CreateDaySaveRandom`)
- **JS Port:** `src/js/locations/MineShaft.js` L158-164 (`createRandomSeed`), L228-230 (`createDaySaveRandom`)
- **Locked by Test:** `tests/verify-mineshaft.mjs` — `"enterMineShaft falls 3-8 levels, spends 3 health per level, and flags the fall"` · `"QUIRK: the 10% deep fall doubles the level count minus one"`

**Observed C# Behavior**
`CreateRandomSeed` folds its seeds by summing each modulo 2147483647 and taking the result modulo 2147483647 again (L1221) when `Game1.UseLegacyRandom` is set (L1219), or hashes them through `GetDeterministicHashCode` otherwise (L1223). `CreateDaySaveRandom` feeds `DaysPlayed` and `uniqueIDForThisGame / 2` into that fold (L1163). The port reproduces the legacy sum (`createRandomSeed`, L158-164) and the day-save fold (`createDaySaveRandom`, L228-230), but drives it with mulberry32, not `System.Random`.

**Why It Looks Like a Bug**
The fold looks like it should reproduce the game's RNG, but only its shape does: the exact seed value and every draw come from mulberry32, so none of the port's numbers ever equal the .NET ones.

**JS Preservation Note**
Do not "improve" the fold to a stronger hash, nor swap mulberry32 for another PRNG — the pinned fall values (8 levels / 76 health, and 13 / 61 on the doubling branch) are this fold feeding this generator. Changing either silently changes every seeded draw.

### Q-114: `isTilePlaceable` reads the *global* location's `IsOutdoors`, not `this`

- **Phase:** Mine (MineShaft)
- **Category:** State Side Effect
- **C# Source:** `GameLocation.cs` L7549-7560 (the `NoFurniture` branch of `isTilePlaceable`)
- **JS Port:** `src/js/locations/GameLocation.js` L769-778 (the `NoFurniture` branch; the method is L759-780)
- **Locked by Test:** `tests/verify-mineshaft.mjs` — `"isTilePlaceable refuses NoFurniture=total and, indoors, any other NoFurniture value"`

**Observed C# Behavior**
The `NoFurniture` branch gates a non-`total` value on `itemIsPassable` **and** `Game1.currentLocation.IsOutdoors` (L7556) — the game's *current* location, not the location whose tile is being tested (`this`). Placing into a different location than the one the player stands in therefore reads the wrong outdoors flag.

**Why It Looks Like a Bug**
A method that takes a tile position and tests `this`'s tiles would be expected to read `this.IsOutdoors`; reading the global `currentLocation` instead is a scoping slip in the source, not a design.

**JS Preservation Note**
The "obvious" fix — threading a real global-location reference through so the read matches the source — would change the pinned behavior. The port reads `this.isOutdoors` (L774), which carries the same flag whenever the caller places into the location it is standing in (the common case); keep that, do not "correct" it to a global lookup.

### Q-115: `getMineArea`'s jungle gate reads the instance's `mineLevel`, not the `level` argument

- **Phase:** Mine (MineShaft)
- **Category:** State Side Effect
- **C# Source:** `MineShaft.cs` L3888-3891 (the jungle gate in `getMineArea`'s `default` arm)
- **JS Port:** `src/js/locations/MineShaft.js` L512-514 (the same gate in `getMineArea`)
- **Locked by Test:** `tests/verify-mineshaft.mjs` — `"QUIRK: the L3888 jungle test reads mineLevel, not the level argument"`

**Observed C# Behavior**
`getMineArea(int level = -1)` classifies a level through a switch, and its `default` arm's jungle test is `if (level > 10 && mineLevel < 30) return 10;` (L3888-3891) — the first half reads the **argument**, the second half reads the **instance field** `mineLevel`. So `getMineArea(15)` on a level-35 instance answers 0 (the instance is past 30), and `getMineArea(35)` on a level-5 instance answers 10 (the instance is under 30).

**Why It Looks Like a Bug**
A classifier that takes the level as a parameter reads as "classify *this* level"; half the gate answering from the instance instead is a scoping slip in the source, not a design. The two halves disagree only for levels 11-30 asked about a different level than the instance stands on.

**JS Preservation Note**
The "obvious" tidy-up — writing `level < 30` so both halves read the argument — changes the pinned answers the suite locks (`getMineArea(15)` on level 35 → 0, `getMineArea(35)` on level 5 → 10). The port keeps the mixed read exactly as written (L512); do not "correct" it to a single variable.

### Q-116: `breakStone` is ported and answers `experience > 0` — the MineShaft's own `'44'` gem arm is dead code, and the drop names are demo choices

- **Phase:** Mine (MineShaft)
- **Category:** Dead Branch
- **C# Source:** `GameLocation.cs` L14889-15130 (`breakStone`; L14897-14900 the `'44'` remap, L15129 `return experience > 0`) · `MineShaft.cs` L3676-3679 (the break branch), L3680-3707 (the `'44'` gem arm)
- **JS Port:** `src/js/locations/GameLocation.js` L925-1165 (`breakStone`; remap L936-937, return L1164) · `src/js/locations/MineShaft.js` L1152-1154 (break branch), L1155-1209 (gem arm)
- **Locked by Test:** `tests/verify-debris.mjs` — `"breakStone remaps the gem node '44' to a random even ore id…"` · `"checkStoneForItems' gem node '44' breaks via breakStone's remap…"` · `"the shaft gem arm is dead code for \"44\"…"` · `tests/verify-mineshaft.mjs` — `"checkStoneForItems places a ladder when the last stone breaks"` · `tests/verify-game-session.mjs` — `"BREAK_STONE answers the ported breakStone (false for an armless indoor stone) and queues the event"`

**Observed C# Behavior**
`breakStone` seeds `experience = 0` (L14891), remaps the gem node `"44"` to `r.Next(1, 8) * 2` (L14897-14900) — an even id {2, 4, …, 14}, every one of which is a gem arm that grants experience — then walks the drop switch over every stone id, grants mining XP (L15128) and answers `experience > 0` (L15129). `checkStoneForItems` reads that answer to stop early (MineShaft.cs L3676-3679), and `OnStoneDestroyed` routes generated levels to `checkStoneForItems` (L14885) and everything else straight to `breakStone` with a day-save RNG (L14881).

**Why It Looks Like a Bug**
Two things read as wrong. First, the MineShaft carries its own `"44"` gem arm (L3680-3707) that draws `r.Next(59, 70)`, even-ifies it and drops `"(O)" + whichGem` — but it can never run: `breakStone` remaps `"44"` to an even gem id that always answers `true`, so `checkStoneForItems` returns at L3676-3679 first. The arm is dead in the source too, not just the port. Second, the drop names the debris carries (`Stone`, `Copper Ore`, `Iridium Ore`, …) are not all the source's: the real game loads the stone names from the xnb `Game1.objectData` (Object.cs ctor L881-1000), which is unported, so `src/games/farm-demo/ruleset/itemCatalog.js` supplies demo names for every id the `Source Code/` carries no constant for, and keeps the source-verified names (`stoneID` L101, `copperID` L103, `iridiumID` L111, `prismaticShardID` L125, …) wherever a constant exists.

**JS Preservation Note**
Do NOT "fix" the dead gem arm — it is faithful to the source, and wiring it to run would invent a drop path the source never takes; `tests/verify-debris.mjs` pins the even-ify and area-reroll math as pure arithmetic instead of forcing a draw through the dead path. Do NOT blank or "correct" the demo names — the catalog is the demo's content surface, and the two name tables serve different seams: `DROP_NAMES` in `game.js` keeps the meteorite report's old labels (`(O)386` "Iron Ore", `(O)74` "Emerald") because `ResourceClump.destroy`'s report carries them, while `itemCatalog.js` uses the source-verified names for the debris item. The divergence is deliberate; pin it here, do not unify the tables.

### Q-117: The shaft-fall landing walk is guarded by `if (this.map)` — a guard the source does not have

- **Phase:** Mine (MineShaft)
- **Category:** State Side Effect
- **C# Source:** `MineShaft.cs` L900-910 (`findLadder`'s fall landing; L905-906 read `map.Layers[0]` directly)
- **JS Port:** `src/js/locations/MineShaft.js` L951-967 (the guard is L955)
- **Locked by Test:** `tests/verify-mineshaft.mjs` — `"QUIRK: the fall landing is guarded by \`if (this.map)\` — a tileless level skips it"`

**Observed C# Behavior**
When `isFallingDownShaft` is set, `findLadder` lands the player on a random clear tile: it redraws `p` until `isTileClearForMineObjects(p)` passes, drawing `Game1.random.Next(1, map.Layers[0].LayerWidth/Height)` each time (L900-910). The source assumes a loaded map — with none, L905-906 would throw — and the flag clears at L911 regardless.

**Why It Looks Like a Bug**
The guard is an addition the source does not have, so a reader diffing the two sees the port skipping work the source performs. It is not a missing behaviour: on a tileless level the redraw loop could never terminate (no tile is ever clear), so the port skips the landing instead of hanging or throwing.

**JS Preservation Note**
The "obvious" simplification — deleting the guard to match the source line for line — would make every headless run on a mapless shaft throw or spin. Keep the guard: the landing is skipped, `tileBeneathLadder` stays `{ x: 0, y: 0 }`, and the flag still clears (L968, the source's L911).

### Q-118: `isFallingDownShaft` is an instance field — the random shaft landing (L900-911) never fires in shipped code

- **Phase:** Mine (MineShaft)
- **Category:** Dead Branch
- **C# Source:** `MineShaft.cs` L98 (the instance field, no `static`), L900-911 (`findLadder`'s landing), L3038 (`enterMineShaft` sets it), L648 (`findLadder`'s only caller, inside `generateContents`), L5040-5042 (`GetMine`'s miss path builds a fresh instance)
- **JS Port:** `src/js/locations/MineShaft.js` L348 (the field), L951-968 (the landing, kept verbatim), L1037 (`enterMineShaft` sets it on the source)
- **Locked by Test:** `tests/verify-game-session.mjs` — `"headless E2E: the full mine traversal — entry, swing, ladder, shaft fall, elevator, exit, new day"` (the shaft fall lands deterministically on the destination template's ladder-up marker)

**Observed C# Behavior**
`enterMineShaft` (L3022-3050) sets `isFallingDownShaft = true` on the shaft the player falls from (L3038), then `afterFall` (L3052-3060) enters the destination level through `Game1.enterMine` (L3056). The destination comes from `GetMine`'s miss path, which constructs a fresh instance (L5040) and runs `generateContents` (L5042) — `findLadder`'s only caller (L648). The fresh instance's own flag is false (L98), so the random landing walk at L900-910 never executes and the clear at L911 is a no-op. A tree-wide search finds exactly five references to the field — L98 (declaration), L900 (read), L911 (clear), L3038 (set), L3046 (the Desert Festival rating read, on the same instance immediately after the set) — and nothing outside MineShaft.cs touches it. A cached source can keep a stale `true`, but `findLadder` is the only reader that could observe the flag across instances and never runs on a cache hit.

**Why It Looks Like a Bug**
The field and the landing branch read as "a shaft fall must land somewhere random," and the branch is exactly the kind of code a reviewer assumes is reachable. It is not: the write site and the only cross-instance read site live on different instances, and the read site only ever runs on a freshly generated one. (Presumably a relic of an older build where the field was static.)

**JS Preservation Note**
Do NOT make the ported field static — that would invent propagation the source does not have and turn the deterministic template landing into a random one. Keep the instance field (L348), the write on the source shaft (L1037), and the landing branch verbatim (L951-968); the branch stays dead exactly as in the shipped C#. The E2E pins the consequence: a shaft fall lands on the destination template's ladder-up marker (level 9 → CAVERN_A, tile (12, 3)).

### Q-119: `GetBoundingBoxAt(x, y)` never reads `x`/`y` — both arms rebuild the box from `tileLocation`, and the query writes its result back

- **Phase:** Mine (Object)
- **Category:** State Side Effect
- **C# Source:** `Object.cs` L3089-3107 (`GetBoundingBoxAt`), L3080-3084 (`GetBoundingBox` delegates to it)
- **JS Port:** `src/js/objects/Object.js` L245-265 (`getBoundingBoxAt`), L214-216 (`getBoundingBox`)
- **Locked by Test:** `tests/verify-objects.mjs` — `"QUIRK: GetBoundingBoxAt ignores x/y and always reads tileLocation (Object.cs L3089-3100; Q-119)"`

**Observed C# Behavior**
`GetBoundingBoxAt` copies the `boundingBox` field into a local (L3091), then both arms of the L3092 condition assign `bounds.X`/`bounds.Y` from `tileLocation` — the Torch/`(O)590` arm at `* 64 + 24` (L3094-3095), the else arm at `* 64` (L3099-3100) — so the `x`/`y` parameters are never read and the answer is always the object's **own** tile's box. If the local differs from the field, the adjusted box is written back (L3102-3105), and `return bounds` (L3106) hands back the struct copy. `GetBoundingBox` is not a plain field read either: it reads `tileLocation` (L3082) and delegates to `GetBoundingBoxAt` (L3083), so the +24 arm and the write-back apply to every caller, collision probe included.

**Why It Looks Like a Bug**
The XML doc promises the parameters are "the tile X/Y position to use **instead of** the object's current position" (L3087-3088) and the name says "At(x, y)" — a caller would reasonably expect the box at the probed tile. It is always the object's own tile, and the "query" silently mutates the stored field when the arm fires or the field is stale.

**JS Preservation Note**
The "obvious" fixes — wiring the parameters in (`bounds.x = x * 64`) or flattening `getBoundingBox` to a field read — change the pinned answers for any probe off the object's own tile and drop the write-back repair path. Keep the parameters in the signature unread (they exist for call-site parity), keep the delegation, and keep the four-field write-back; the shipped call sites all pass the object's own tile, so the quirk is behaviorally invisible there and stays that way only if the port does.

### Q-120: `spawnObjectDebris` folds `createMultipleObjectDebris`'s N-chunk burst into one chunk carrying `stack = N`

- **Phase:** Mine (MineShaft)
- **Category:** Demo Simplification
- **C# Source:** `Game1.cs` L10666-10672 (`createMultipleObjectDebris`), L10871-10875 (`createObjectDebris`) · `GameLocation.cs` L14994, L14998, L15004, L15010 (the stone/coal/copper/iron arms call the multiple form)
- **JS Port:** `src/js/locations/GameLocation.js` L1292-1299 (`spawnObjectDebris`)
- **Locked by Test:** `tests/verify-debris.mjs` — `"spawnObjectDebris bursts one chunk at the tile centre and carries the hook-built item (Game1.cs L10871-10875)"`

**Observed C# Behavior**
`breakStone`'s ore and stone arms call `Game1.createMultipleObjectDebris(id, x, y, number, …)` (copper L15004, iron L15010, stone L14994, coal L14998), which loops `createObjectDebris` `number` times (L10668-10671). Each call adds one `Debris` through the 3-arg ctor (L10874) — `numberOfChunks = 1`, stack 1 — so a 3-ore copper node bursts **three separate 1-chunk `Debris` entries**, each scattering from the tile centre off the breaker's standing position.

**Why It Looks Like a Bug**
The port's `spawnObjectDebris(itemId, x, y, who, stack)` pushes exactly **one** `Debris` whose single chunk carries `stack = N`. Diffed against the source, the N-chunk scatter looks like it went missing — and the pickup count travels in `item.stack` instead of in the debris list length.

**JS Preservation Note**
Do NOT "fix" this by looping `stack` times: the single-chunk fold is the demo's chosen shape — the same total quantity from one scatter origin, collected in one pickup, and the shell's toast reads the whole stack ("Picked up 3x Copper Ore."). Looping would fire N pickup hooks and N toasts per stone and break the `debris.length` assertions in `tests/verify-debris.mjs`. The `spawnObjectDebris` JSDoc carries the same note; the fold is a boundary choice, not a misread of `createObjectDebris` (which really is one-chunk — the multiplicity lives in the caller's loop).
### Q-121: The axe's `beginUsing` ends the hold at once — there is no charge window and the press pays nothing

- **Phase:** Forestry (Axe)
- **Category:** State Side Effect
- **C# Source:** `Axe.cs` L56-61 (`beginUsing`)
- **JS Port:** `src/js/tools/Axe.js` L87-105 (`beginUsing`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"beginUsing ends the hold at once and pays nothing (Axe.cs L56-61)"` (pinned as Q-121)

**Observed C# Behavior**
`beginUsing` (L56-61) runs `Update(who.FacingDirection, 0, who)` to swing the sprite, immediately calls `who.EndUsingTool()`, and returns `true`. There is no hold: the press line both starts and ends the hold in the same call, and no stamina is charged here — the swing pays in `DoFunction` (L66-69), not on the press.

**Why It Looks Like a Bug**
A `beginUsing` that ends the hold it just began reads like a stub or a missing charge window (compare a tool that waits for the press-and-release). It is not: the axe is a one-press tool by design, and the "begin" half exists only to orient and play the swing.

**JS Preservation Note**
Do NOT add a charge/hold state to the ported `beginUsing` — the port mirrors the source exactly: `EndUsingTool` fires on the press, stamina stays untouched, and the returned `true` ends the hold. A future refactor that "completes" the press/release pair would silently change the feel and break the pinned `stamina === 100` assertion.

---

### Q-122: The axe bills `2 * power`, one unit short of the pickaxe's `2 * (power + 1)`

- **Phase:** Forestry (Axe)
- **Category:** Off-by-One
- **C# Source:** `Axe.cs` L66-69 (`DoFunction`) · `Pickaxe.cs` L88 (`DoFunction`)
- **JS Port:** `src/js/tools/Axe.js` L139-146 (`doFunction`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"stamina is 2 * power minus a tenth per foraging level, and an efficient axe swings free (Axe.cs L66-69)"` (pinned as Q-122)

**Observed C# Behavior**
`Axe.DoFunction` charges `2 * power - who.ForagingLevel * 0.1f` when the tool is not efficient (L66-69). The pickaxe's formula is `2 * (power + 1) - who.MiningLevel * 0.1f` (Pickaxe.cs L88). The axe therefore bills exactly one stamina unit less than the pickaxe at the same power, and its skill discount reads Foraging, not Mining.

**Why It Looks Like a Bug**
Every other tool in the family bills `2 * (power + 1)`; the axe looks like it dropped a `+ 1` and a skill name. It did not — the asymmetry is in the shipped game, pinned by the charge-2 assertion (`staminaUsed === 2` at power 2, i.e. `2 * 2 - 0 * 0.1`, with no `+ 1`).

**JS Preservation Note**
Do NOT "harmonize" the formula to `STANDARD_STAMINA_REDUCTION * (power + 1)` to match the pickaxe — the port's `2 * power` is the source shape. The `+ 1` asymmetry is the pinned behavior; a refactor that reaches for a shared stamina helper would silently change it.

---

### Q-123: The `TreeStump` gate refuses the swing AFTER stamina is paid — the cost lands on a refused swing

- **Phase:** Forestry (Axe)
- **Category:** Order of Evaluation
- **C# Source:** `Axe.cs` L66-78 (`DoFunction`: stamina L66-69, gate L74-78)
- **JS Port:** `src/js/tools/Axe.js` L139-176 (`doFunction`: stamina charge L139-146, `TreeStump` gate L166-176)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"the TreeStump gate refuses the swing after stamina is paid, and the tree underneath is untouched (Axe.cs L74-78)"` (pinned as Q-123)

**Observed C# Behavior**
`DoFunction` charges stamina first (L66-69), then reads the Buildings layer's tile-index properties for a `"TreeStump"` key (L74). When the key is present it draws the `TreeStumpPlaced` dialogue (L76) and returns (L77) — after the stamina bill has already been paid. The gate sits between the cost and the `upgradeLevel` bump (L79), so a refused swing still costs stamina.

**Why It Looks Like a Bug**
A guard that refuses the swing reads like it should refund the cost — the natural guess is that the check runs before any payment. It does not: the source pays first and refuses second, and the port keeps that order.

**JS Preservation Note**
Do NOT hoist the `TreeStump` gate above the stamina charge to "avoid charging for a refused swing" — the port mirrors L66-78 exactly (pay, then gate). Moving the gate would change the pinned `staminaUsed` on a refused swing and diverge from the source's evaluation order.

---

### Q-124: `additionalPower` is bumped onto `upgradeLevel` and rolled back inside the SAME swing — the bump re-applies every swing while the enchantment is set

- **Phase:** Forestry (Axe)
- **Category:** State Side Effect
- **C# Source:** `Axe.cs` L79, L96 (`DoFunction`) · `PowerfulEnchantment.cs` L30-33, L46-49 (`_ApplyTo`/`_UnapplyTo`) · `StardewValley.TerrainFeatures/Tree.cs` L1177-1185 (the damage table reads `upgradeLevel`)
- **JS Port:** `src/js/tools/Axe.js` L178 (bump), L221 (rollback) (`doFunction`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"additionalPower rides exactly one swing through the tree damage table, then rolls back (Axe.cs L79/L96, StardewValley.TerrainFeatures/Tree.cs L1177-1185)"` (pinned as Q-124)

**Observed C# Behavior**
`DoFunction` does `upgradeLevel += additionalPower` at L79 and `upgradeLevel -= additionalPower` at L96 — inside the same method, so the bump lives only for the damage lookup (StardewValley.TerrainFeatures/Tree.cs reads `upgradeLevel` at L1177-1185) and is rolled back before the swing ends. Meanwhile `PowerfulEnchantment._ApplyTo` (L30-33) sets the persistent `additionalPower` NetInt to `2 * level` and `_UnapplyTo` (L46-49) removes it only when the enchantment leaves the tool. The net effect: the bump re-applies EVERY swing while the enchantment is on, the tree damage table always sees the enhanced level, and `upgradeLevel` never drifts.

**Why It Looks Like a Bug**
A bump-then-rollback inside one method reads like bookkeeping around a temporary field — the natural guess is that `additionalPower` is consumed/cleared after use. It is not: it is a persistent enchantment stat, and the rollback exists so the displayed level stays honest while the damage level stays buffed.

**JS Preservation Note**
Do NOT "fix" this by clearing `additionalPower` after the swing or moving the bump outside `doFunction` — that would permanently change the tool's displayed level or stop the enchantment from applying. The port keeps the bump/rollback pair verbatim (L178/L221); the test asserts `upgradeLevel` equals the tier before and after a swing.

---

### Q-125: Felling is two-tick — ten swings tip the tree but it stays, the ticks drop the loot, `-100` is the "already looted" sentinel, and the second `shakeLeft = true` is unreachable

- **Phase:** Forestry (Tree)
- **Category:** Dead Branch
- **C# Source:** `StardewValley.TerrainFeatures/Tree.cs` L1200-1204 (`performToolAction` damage gate), L1489-1511 (`performTreeFall` first hit), L1512-1518 (the stump arm pins `health = -100`), L583-590 (`tickUpdate` reads the sentinel), L1501-1504 (the unreachable `shakeLeft = true`)
- **JS Port:** `src/js/terrain/Tree.js` L1492-1569 (`performTreeFall` — the `-100` pin at L1522, the stump arm's `!falling` removal gate at L1564-1566); the `tickUpdate` two-tick checks at L521-527 (standing) and L660-665 (falling-branch sentinel read + pin); the unreachable-arm note at L1510-1511
- **Locked by Test:** `tests/verify-forestry.mjs` — `"the felling cycle: ten swings tip the tree, the ticks drop the loot, the stump chops remove it (StardewValley.TerrainFeatures/Tree.cs L1200-1204, L1489-1511, L491-591, L1518-1521)"`, `"felling removal is two-tick: a mid-fall stump chop pins -100 and the completion tick removes it (StardewValley.TerrainFeatures/Tree.cs L583-586, L1518)"`, and `"a tree tipped past a right angle with health <= 0 lands, pins -100, and is removed once its leaves land (StardewValley.TerrainFeatures/Tree.cs L461-465, L500-502, L587-590)"` (pinned as Q-125)

**Observed C# Behavior**
A mature tree's health is 10; a stone axe deals 1 per swing (StardewValley.TerrainFeatures/Tree.cs L1177-1185), so ten swings reach `health <= 0` and call `performTreeFall` (L1201). The FIRST fall hit sets `stump = true`, `health = 5`, `falling = true` (L1495-1497) and returns `false` — the feature STAYS on the map. The `tickUpdate` falling branch then drops the loot over roughly 126 ticks (past π/2 of the fall animation) and, on the stump arm, pins `health = -100` (L1518); `tickUpdate` treats `-100` as "already looted" and returns `true` to remove the feature (L583-586), while a stump swing also removes it (L1518-1521 region). Separately, `shakeLeft` is set only when `toolUser?.isLocalPlayer === true` (L1498), and the `shakeLeft = true` at L1501-1504 sits inside a `getLastFarmerToUse() == null` check that the L1498 guard has already made impossible — it can never run.

**Why It Looks Like a Bug**
Three things read as bugs: (1) a tree that "falls" but stays standing for two ticks, (2) a health value of exactly `-100` used as a sentinel, and (3) an assignment no input can reach. All three are the shipped game's shape: the two-tick fall is how the loot animation gets its window, `-100` is the "already looted" marker, and the unreachable line is a decompile artifact of the original guard.

**JS Preservation Note**
Do NOT collapse the fall into one step (remove the feature at swing ten) — the test walks the full cycle: ten swings → `stump` with `health = 5` → ticks drop debris → stump chops remove the feature. Do NOT "fix" the unreachable `shakeLeft` by hoisting it above the guard; the port keeps it verbatim with a note, because hoisting would change debris scatter direction for non-local players.

---

### Q-126: The mow arm fires on the SAME contact that shakes the grass — `shake()` resets `shakeRotation` to upright, so the `< 0.001` gate passes immediately

- **Phase:** Forestry (Grass)
- **Category:** Order of Evaluation
- **C# Source:** `Grass.cs` L206-211 (`doCollisionAction` mow arm), L263 (`shake` resets `shakeRotation = 0f`), L380-395 (`performToolAction` takes one weed per hit)
- **JS Port:** `src/js/terrain/Grass.js` L402-450 (`doCollisionAction`), L465-485 (`reduceBy`), L495-501 (`shake` — the upright reset at L498)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"four MeleeWeapon collisions cut four weeds and the tile comes off on the last cut (Grass.cs L208-211, L369-395)"` (pinned as Q-126)

**Observed C# Behavior**
`doCollisionAction` shakes the grass (L206) when the farmer's `CurrentTool` is a MeleeWeapon, and `shake` sets `shakeRotation = 0f` (L263). The mow arm's gate is `Math.Abs(shakeRotation) < 0.001f` (L208) — so the SAME contact that shakes the grass also passes the gate, and the cut (`performToolAction`, L380-395) takes one weed per hit (L380). Four weeds → four hits → the tile comes off on the last cut (L210).

**Why It Looks Like a Bug**
The gate reads like "only cut when the grass is NOT shaking" — the natural guess is that shaking blocks the cut. It does the opposite: the shake is what RESETS the rotation, so the gate passes on the shaking contact itself.

**JS Preservation Note**
Do NOT reorder the shake before/after the gate "to be safe" — the port mirrors the source order exactly, and the test asserts the cut lands on the same contact as the shake. Inverting the order would silently turn mowing into "cut only when still".

---

### Q-127: Every farmer collision pays a speed debuff, whether or not the grass is cut — and cobwebs overwrite it with -3

- **Phase:** Forestry (Grass)
- **Category:** State Side Effect
- **C# Source:** `Grass.cs` L212-226 (`doCollisionAction`)
- **JS Port:** `src/js/terrain/Grass.js` L439-449 (`doCollisionAction`) — the buff rides into `Character.getMovementSpeed` (Character.js L864-873), which reads `temporarySpeedBuff ?? 0` inside the product
- **Locked by Test:** `tests/verify-forestry.mjs` — `"every farmer collision pays the speed debuff, and cobwebs overwrite it with -3 (Grass.cs L212-226)"` and `"the grass debuff rides inside getMovementSpeed's product, and the scale floor holds it (Character.js L864-873, Farmer.cs L8111)"` (pinned as Q-127)

**Observed C# Behavior**
`doCollisionAction` applies `temporarySpeedBuff = -1f` to the colliding farmer on EVERY Farmer collision (L212-221), regardless of whether the grass was cut — with the `Book_Grass` stat read reducing it to `-0.33f` (L214-217). Cobwebs (`grassType == 6`) then overwrite the buff with `-3f` (L222-225). The debuff is a movement penalty for brushing through grass.

**Why It Looks Like a Bug**
A speed penalty attached to a *cut* action reads like it should only fire when the cut succeeds. It does not — walking into uncut grass, or grass you cannot cut (wrong tool), still pays. Cobwebs paying triple looks arbitrary but is the shipped constant.

**JS Preservation Note**
Do NOT move the debuff inside the cut branch — the port applies it unconditionally on every farmer collision, matching L212-226. The test pins the debuff on a collision that does NOT cut, so a "fix" would break it.

---

### Q-128: The weed subtraction is unconditional — a golden scythe takes four from a four-weed tile and lands on `-2`

- **Phase:** Forestry (Grass)
- **Category:** Off-by-One
- **C# Source:** `Grass.cs` L393 (`performToolAction` subtracts unconditionally), L247 (`reduceBy` subtracts unconditionally)
- **JS Port:** `src/js/terrain/Grass.js` L647-674 (`performToolAction`), L465-485 (`reduceBy`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"a scythe cuts two weeds per hit and the golden scythe cuts four (Grass.cs L381-388)"` (pinned as Q-128)

**Observed C# Behavior**
`performToolAction` subtracts the weapon's weed count unconditionally (L393): a scythe (`itemId '53'`) takes 2 (L381-384), the golden scythe (`'66'`) takes 4 (L385-388). There is no clamp at zero — a golden scythe on a four-weed tile leaves `numberOfWeeds = -2`. `reduceBy` (L247) subtracts the same way.

**Why It Looks Like a Bug**
A counter that can go negative reads like a missing `Math.max(0, ...)`. The source genuinely allows it: the "empty tile" answer comes from the return value (L395), not from the count, so the negative count is harmless in-game — the tile is gone either way.

**JS Preservation Note**
Do NOT clamp to zero — the test asserts `numberOfWeeds === -2` after the golden scythe empties a four-weed tile. The hay test starts at 2 weeds precisely to land on exactly 0 without the clamp.

---

### Q-129: Regrowth only for spring grass (1) and blue grass (7), never in winter, and clamped to 4 — a negative count is repaired to 0 on the rollover

- **Phase:** Forestry (Grass)
- **Category:** State Side Effect
- **C# Source:** `Grass.cs` L319-321 (`dayUpdate`)
- **JS Port:** `src/js/terrain/Grass.js` L561-577 (`dayUpdate`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"grass regrows in spring and on blue grass, never in winter, never past 4 weeds (Grass.cs L316-332)"` (pinned as Q-129)

**Observed C# Behavior**
`dayUpdate` regrows only when `grassType == 1 || grassType == 7` (spring grass / blue grass), the season is not winter (unless the `AllowGrassGrowInWinter` map property is set), and `numberOfWeeds < 4` (L319). It then sets `numberOfWeeds = Utility.Clamp(numberOfWeeds + Game1.random.Next(1, 4), 0, 4)` (L321) — a 1-3 weed gain clamped into `[0, 4]`. Frost, lava, cave and cobweb grass never regrow, and a tile driven negative by Q-128 is repaired to 0 by the clamp on the next rollover.

**Why It Looks Like a Bug**
A regrowth gate that silently excludes most grass types reads like missing coverage — the natural guess is that every grass type regrows. It does not: only types 1 and 7 do, and the `Next(1, 4)` gain is capped so a tile can never exceed 4 weeds overnight.

**JS Preservation Note**
Do NOT widen the regrowth gate to all types or drop the `Clamp` — the port mirrors L319-321 exactly. The clamp is also the repair path for Q-128's negative counts; removing it would let a `-2` tile regrow from `-2` and stay negative.

---

### Q-130: The cut-drop table is seed-folded per tile — `Next(1, 2)` always yields 1, so the coal branch is single-chunk by construction

- **Phase:** Forestry (Grass)
- **Category:** RNG / Seed
- **C# Source:** `Grass.cs` L461-476 (`TryDropItemsOnCut` non-spring/bluegrass branches), L477-512 (the scythe hay roll)
- **JS Port:** `src/js/terrain/Grass.js` L694-747 (`tryDropItemsOnCut`)
- **Locked by Test:** `tests/verify-forestry.mjs` — `"the cut-drop table is seed-folded per tile: coal and sap branches are reachable by tile choice (Grass.cs L461-476)"` and `"the scythe hay roll runs on spring grass and stores nothing without a silo (Grass.cs L477-512)"` (pinned as Q-130)

**Observed C# Behavior**
On a cut (weeds ≤ 0), non-spring/non-blue grass rolls three independent chances off a tile-seeded RNG (`CreateRandom(uniqueIDForThisGame, tileX * 1000, tileY * 11, …)`, L463): ancient seed `(O)114` at 0.005 (L464-467), coal debris type 4 at 0.01 with `Next(1, 2)` chunks — which is always exactly 1 (L468-471), and sap `(O)92` at 0.02, whose `Next(2, 4)` draw is NOT a chunk count — it is the fourth argument, the `whichPlayer` id, of the `createObjectDebris(string, int, int, long, GameLocation)` overload (Game1.cs L10871-10875: `GetPlayer(whichPlayer) ?? player`) (L472-475). Spring/blue grass cut with a scythe rolls a hay chance (golden `'66'` = 1.0, scythe `'53'` = 0.75, else 0.5; winter × 0.33, L481-493) and stores hay via `StoreHayInAnySilo` (L497), which returns 0 with no silo — the hay is lost (L499-509).

**Why It Looks Like a Bug**
`Next(1, 2)` reads like "1 or 2 chunks" — the .NET two-argument `Next(min, max)` is max-exclusive, so it always returns 1. The three drop branches also look like they should be `else if` on a single roll; they are three SEQUENTIAL independent `NextDouble()` draws off the same seeded stream, so which branch a given tile reaches is fold-determined by the tile seed, not by a weighted table.

**JS Preservation Note**
Do NOT "fix" `Next(1, 2)` to `Next(1, 3)` or replace the sequential draws with one weighted roll — the port keeps `NextMin(1, 2)` (always 1) and the three-draw sequence verbatim. The sap arm's `Next(2, 4)` is NOT a chunk count either: it is the `whichPlayer` argument, and with the player registry unported (`GetPlayer(whichPlayer) ?? player` always collapses to the local player) the draw is unobservable — the port skips it rather than passing a player id through `spawnObjectDebris`. The test pins the coal branch's single-chunk shape and the tile-seeded reachability; a weighted-table refactor would change both.

---

### Q-131: The demo's `WILD_TREE_DATA` table is a shell choice — the real `_LoadWildTreeData` is unported, and the demo ships three species with web-verified seed ids

- **Phase:** Forestry (Tree)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.TerrainFeatures/Tree.cs` L252-279 (`_LoadWildTreeData`, unported) · `src/games/farm-demo/constants.js` L120-185 (`WILD_TREE_DATA`)
- **JS Port:** `src/js/terrain/Tree.js` L196 (`static wildTreeData`, assigned from the shell) · `src/games/farm-demo/constants.js` L120-185
- **Locked by Test:** `tests/verify-forestry.mjs` — the test substitutes its own `TEST_TREES` table (L128) and pins the acorn `(O)309` through the Foraging-gated chop in `"a felled tree with Foraging >= 1 drops its seed on the chop roll (StardewValley.TerrainFeatures/Tree.cs L577-581)"` (L558-576) (pinned as Q-131)

**Observed C# Behavior**
The shipped game loads tree species data from `Data/WildTrees` via `_LoadWildTreeData` (StardewValley.TerrainFeatures/Tree.cs L252-279), which also builds a seed→species lookup. That loader is unported. The demo instead freezes a three-species table (`WILD_TREE_DATA`, constants.js L120-185) and assigns it to `Tree.wildTreeData` — the same static-table shape `Crop.cropData` uses. Seed ids are web-verified: Acorn `(O)309`, Maple Seed `(O)310`, Pine Cone `(O)311`.

**Why It Looks Like a Bug**
A frozen demo table standing in for a data loader reads like a shortcut that will drift from the real data. It is a deliberate boundary: the port exposes `wildTreeData` as a swappable static, the shell assigns the demo table, and the test swaps in its own — so the port itself never hardcodes species.

**JS Preservation Note**
Do NOT inline the three-species table into `Tree.js` — the port reads `Tree.wildTreeData` at call time so the shell (and the test) can swap it. Inlining would break the test's `TEST_TREES` substitution and couple the port to demo content.

---

### Q-132: The sword swings once per press — the mid-swing re-press combo (`anotherClick`) and the per-frame swipe re-damage are unported, and `currentAnimationIndex` stays `-1`, which makes the source's animation-index gates dead code

- **Phase:** Combat (MeleeWeapon)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Tools/MeleeWeapon.cs` L484-501 (`leftClick`) · L1307-1312 (`actionWhenStopBeingHeld`) · `StardewValley/Tool.cs` L720-723 (`beginUsing`'s melee arm)
- **JS Port:** `src/js/tools/MeleeWeapon.js` (`setFarmerAnimating`, `endUsing`, `anotherClick`, `leftClick`) · `src/js/tools/Tool.js` (`beginUsing`'s melee arm)
- **Locked by Test:** `tests/verify-combat.mjs` — `"Q-132: the press damages once — beginUsingTool runs the melee arm and the slime loses health"` · `"Q-132: the release recovers — endUsingTool unwinds the hold and hands movement back"` · `"Q-132: leftClick is the press headless shape — stop, latch-clear, swing; the re-press arm is gone"` (pinned as Q-132)

**Observed C# Behavior**
`leftClick` (L484-501) is driven by `FarmerSprite.currentAnimationIndex`: the first press passes the L488 gate (index above `5` for the club/dagger types, above `0` otherwise) and starts a full swing — `completelyStopAnimatingOrDoingAction`, `CanMove = false`, `UsingTool = true`, `canReleaseTool = true`, `setFarmerAnimating` (L490-494); a re-press **mid-swing** passes the weaker L496 gate and instead latches `anotherClick = true` (L498), the combo flag `Game1`'s left-button poll consumes to chain the next swing (Game1.cs L12981-12985). `showSwordSwipe` re-damages on every animation frame of the swing, and `actionWhenStopBeingHeld` (L1307-1312) clears `UsingTool` and `anotherClick` when the button is released.

**Why It Looks Like a Bug**
The port's sword has no sprite animation, so `currentAnimationIndex` never advances and stays `-1` — both `leftClick` gates (L488, L496) are keyed off animation indices the port never sets, so the re-press arm is dead code. The demo sword instead lands its damage **on the press** (`Tool.beginUsing`'s melee arm → `setFarmerAnimating` → `doSwipe`/`doDamage`), and recovers **on release** via `endUsing`, which mirrors `actionWhenStopBeingHeld` (L1309-1310: `UsingTool = false`, `anotherClick = false`) plus the explicit `canMove` restore the sprite's last frame would have made (`canMoveNow`, FarmerSprite.cs L1273). With the index at `-1`, `getAreaOfEffect`'s animation-index switches take only their base (no-offset) path — the offset arms are unreachable here too.

**JS Preservation Note**
Do NOT re-key the press gate onto `usingTool` or add a re-press combo — the port's contract is exactly one swing per press, recovery on release. `anotherClick` (MeleeWeapon.js L207) stays `false` forever: the two halves that would set and consume it (`leftClick`'s second arm and `tickUpdate`'s poll) are the unported sides. If a future phase ports the weapon's swing animation, the L488/L496 gates and the `anotherClick` combo must come back **together** — adding one half alone would recreate the dead-branch shape this quirk documents.

---

### Q-133: The mine's monster-spawn pass runs a divergent `mineRandom` stream — the unported monster-type rolls (Bug, RockCrab) and the unported object/stone/item arm draws are skipped, and the collection clears at the top of `populateLevel` are not ported

- **Phase:** Combat (Monster spawn)
- **Category:** RNG / Seed
- **C# Source:** `StardewValley.Locations/MineShaft.cs` L1321-1666 (`populateLevel`) · L4074-4330 (`getMonsterForThisLevel`) · L68 (`monsterLimit`)
- **JS Port:** `src/js/locations/MineShaft.js` (`populateLevel`, `getMonsterForThisLevel`, `adjustLevelChances`) · `src/games/farm-demo/ruleset/index.js` (`createMineShaft`)
- **Locked by Test:** `tests/verify-mine-templates.mjs` — `"populateLevel spawn table: the seeded stream and the skipped Bug/RockCrab rolls pin which tiles spawn GreenSlimes (Q-133)"` (pinned as Q-133)

**Observed C# Behavior**
`populateLevel` (L1321-1666) opens by clearing the level's collections (L1323-1329: `objects`, `terrainFeatures`, `resourceClumps`, `debris`, `characters`, plus `ghostAdded` and `stonesLeftOnThisLevel`), rolls the base spawn chances off `mineRandom` (L1335-1338), then walks the Back layer tile by tile (L1407-1410) behind the `% 10` loop gate (L1404). Every clear tile rolls `mineRandom.NextDouble() <= monsterChance` and, on a hit, asks `getMonsterForThisLevel(mineLevel, j, k)` (L1496, L1655) for a monster. In the area-0/10 arm (L4125-4141) the source draws a Bug roll (L4127, `mineRandom.NextDouble() < 0.25 && !mustKillAllMonstersToAdvance()`), a RockCrab roll (L4137, `< 0.15`), and computes `distanceFromLadder` (L4077) before it answers the GreenSlime (L4141). The monster arm also draws a special-item roll per spawned monster (L1584, `< 0.00175`), and the else-arm spawn (L1649-1664) gates on a fifth condition — `AnyOnlineFarmerHasBuff("23") && getMineArea() != 121` (L1651).

**Why It Looks Like a Bug**
The demo ports one monster type, so the port's `getMonsterForThisLevel` skips the Bug/RockCrab rolls and the `distanceFromLadder` computation, and `populateLevel` skips the stone/item/clump/terrain/barrel arm draws (L1341-1455, L1593-1648) and the L1323-1329 clears — so the port's `mineRandom` stream is shorter than the source's by exactly the skipped draws, and the spawn table (which tiles spawn, and with which health) is a function of that shorter stream. The GreenSlime constructor shares the `mineRandom` stream (`game1Random: this.mineRandom`), so its cute roll — and therefore each slime's health — lands on the port's stream position. The clears are not ported because the shell places the template's stones before the spawn pass and `objects.Clear()` would wipe them; `characters` starts empty on a freshly built shaft, so the clear's monster effect (L1327) is moot. `monsterLimit = 30` (L68) is dead code the source never reads as a live cap, and the demo does not wire it.

**JS Preservation Note**
Do NOT "restore" the skipped `mineRandom` draws to make the stream match the source's — the Bug roll (L4127), the RockCrab roll (L4137), the `distanceFromLadder` computation (L4077) and the object-arm `NextDouble()` draws stay un-consumed. Adding any of them shifts every subsequent roll (including the GreenSlime ctor's cute roll on the shared stream), changing which tiles spawn and with which health; `verify-mine-templates.mjs`'s spawn-table check fails. Do NOT add `objects.Clear()` (L1323) to `populateLevel` either — the factory places the template's stones first and the clear would delete them. Do NOT wire `monsterLimit` (L68) as a live spawn cap, and do NOT set `isSlimeArea` true — the slime-area head (L4078-4091) is never the demo's spawn path; the area-0/10 arm is.

---

### Q-134: The demo sword's stats are task defaults, not source data — `ReloadData`/`TryGetData` read the unported `Game1.weaponData` XNB registry, so the Rusty Sword's real numbers are not verifiable from `Source Code/`

- **Phase:** Combat (MeleeWeapon stats)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Tools/MeleeWeapon.cs` L55-79 (`minDamage`/`maxDamage`/`knockback`/`critChance`/`critMultiplier` fields) · L142-172 (`ReloadData`) · L194-202 (`TryGetData`)
- **JS Port:** `src/js/tools/MeleeWeapon.js` (the constructor's stat defaults) · `tests/verify-combat.mjs` (`"sword defaults match the task stats: defenseSword type, 2-5 damage, knockback 1, crit 0.02 ×3"`)
- **Locked by Test:** `tests/verify-combat.mjs` — `"sword defaults match the task stats: defenseSword type, 2-5 damage, knockback 1, crit 0.02 ×3"` (pinned as Q-134)

**Observed C# Behavior**
The source never hardcodes a weapon's numbers: `ReloadData` (L142-172) fills `minDamage`, `maxDamage`, `knockback`, `speed`, `type`, `critChance` and `critMultiplier` from a `WeaponData` row that `TryGetData` (L194-202) looks up in `Game1.weaponData` — a dictionary loaded from XNB content at boot. The decompiled `Source Code/` carries the fields and the lookup, not the table, so the Rusty Sword's shipped values (and every other weapon's) cannot be read from it.

**Why It Looks Like a Bug**
A 1:1 port appears to "invent" numbers: the demo sword ships the task's documented defaults — `defenseSword` type (3), 2-5 damage, knockback 1, crit chance 0.02 × crit multiplier 3 — with no `Source Code/` citation behind any of them. The `type.Value == 0 → 3` rename (L159-162) is the one stat-shaped behavior the source DOES carry, and the port keeps it (a legacy `stabbingSword` (0) input renames to `defenseSword` (3) on construction).

**JS Preservation Note**
Do NOT cite `MeleeWeapon.cs` line numbers for the stat VALUES — the citations cover the fields and the unported registry read, nothing more. If a future phase ports `Game1.weaponData` (XNB content), the defaults move behind a data table and this quirk retires; until then the task defaults are the demo's source of truth, and `verify-combat.mjs`'s stats check is the pin that keeps them from drifting silently.

---

### Q-135: The GreenSlime's data-row fields are pinned — stats are task defaults (10/2, not the row's 24/5), and the chase threshold is the shipped field-9 value (4), applied through `parseMonsterInfo`'s own `moveTowardPlayer` call

- **Phase:** Combat (GreenSlime data row)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Monsters/GreenSlime.cs` L139 (`parseMonsterInfo("Green Slime")`) · `StardewValley.Monsters/Monster.cs` L424-463 (`parseMonsterInfo`, unported `DataLoader.Monsters` read) · L443 (`moveTowardPlayer(Convert.ToInt32(monsterInfo[9]))`) · `StardewValley/NPC.cs` L5332-5336 (`moveTowardPlayer`) · L5343-5361 (both `withinPlayerThreshold` forms) · `GreenSlime.cs` L1019 (the jump trigger's no-arg call)
- **JS Port:** `src/js/characters/GreenSlime.js` (the ctor's `moveTowardPlayerThreshold` option, default 4, and the `moveTowardPlayer` call) · `src/js/characters/Monster.js` (`withinPlayerThreshold`'s default-threshold form)
- **Locked by Test:** `tests/verify-combat.mjs` — `"GreenSlime ctor arms the chase: threshold 4 (the data row field 9) and isWalkingTowardPlayer true (Monster.cs L443 → NPC.cs L5334-5335)"` · `"the jump trigger (GreenSlime.cs L1019) fires from two tiles away — the pinned threshold 4, not the base default 0"` (pinned as Q-135)

**Observed C# Behavior**
Every constructed GreenSlime runs `parseMonsterInfo("Green Slime")` (L139; the base ctor at L345-350 runs it too), which reads the `Monsters.xnb` row and calls `moveTowardPlayer(Convert.ToInt32(monsterInfo[9]))` (Monster.cs L443) — NPC.cs L5332-5336 sets `isWalkingTowardPlayer = true` AND the tile-radius threshold. The no-arg `withinPlayerThreshold()` override (Monster.cs L336-343, focused arm first) reads that threshold, and the jump trigger (GreenSlime.cs L1019) gates on it: with the shipped field-9 value the slime hops away from the player from up to 4 tiles out; at threshold 0 it would jump only on the player's own tile.

**Why It Looks Like a Bug**
The data row's values are not in the decompiled `Source Code/` — `DataLoader.Monsters` reads XNB content. The row's shipped field 9 is **4** (per the modding wiki's raw `Monsters.xnb` dump: `24/5/0/0/false/1000/<drops>/1/.01/4/2/.00/true/3/Green Slime`), while the demo's health/damage are task pins (10/2, not the row's 24/5 — the same data-deviation shape as Q-134). A port that skips the threshold entirely leaves the base default 0 and silently changes the jump trigger's reach.

**JS Preservation Note**
Do NOT bypass the ctor's `moveTowardPlayer(moveTowardPlayerThreshold)` call by assigning the field directly — the source's own call also arms `isWalkingTowardPlayer` (NPC.cs L5334), and the ctor-time `true` is part of the shape (`takeDamage` L400 re-arms it; the miss arm must not touch it). Do NOT change the default away from 4 without the wiki dump to back it, and do NOT "fix" health/damage to the row's 24/5 — those are task pins (Q-134's shape). The threshold consumes no RNG, so the pinned spawn tables (Q-133) are unaffected.

---

### Q-136: Smelting omits the furnace's coal cost — 5 ore → 1 bar with no fuel, because no ported code consumes coal

- **Phase:** Progression (smelting)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley/Event.cs` L11009-11012 (quest `992553` grants `craftingRecipes.TryAdd("Furnace", 0)` + `addQuest("11")` — the furnace's unlock) · `StardewValley/Object.cs` L141-147 (the bar QIDs `(O)334`-`(O)337`)
- **JS Port:** `src/games/farm-demo/render/ShopOverlay.js` L243-255 (`smeltOre`) · `src/games/farm-demo/ruleset/itemCatalog.js` L155-160 (`SMELTING_RECIPES`)
- **Locked by Test:** `tests/verify-progression.mjs` — `"smeltOre: succeeds with exactly 5 ore"` · `"smeltOre: refuses with fewer than 5"` (pinned as Q-136)

**Observed C# Behavior**
The source's furnace is unlocked by completing quest `992553` (Event.cs L11009-11012), which adds the `"Furnace"` crafting recipe. The recipe itself — 5 ore **plus 1 coal** → 1 bar (wiki-verified; the smelting math lives in unported XNB crafting data, and `Furnace.cs` has no file in `Source Code/`) — is not in the decompile. The bar QIDs are: copper `(O)334`, iron `(O)335`, gold `(O)336`, iridium `(O)337` (Object.cs L141-147).

**Why It Looks Like a Bug**
The demo's furnace runs fuel-free: bars appear from ore alone, and the source's 1-coal-per-bar cost is silently missing. A player comparing against the wiki sees free metal.

**JS Preservation Note**
Do NOT "add" a coal gate to `smeltOre` without a ported coal source — the demo economy has no coal acquisition path, so a coal check would make every bar (and therefore every tool upgrade, Q-137/Q-142) permanently unobtainable. The grant side is also source-shaped: `consumeStacks` nulls the exhausted slot and `addItemToInventoryBool` refills the first empty slot (Farmer.cs L4328-4329) — the test pins both halves, so do not "simplify" the slot handling to one call.

---

### Q-137: `ToolUpgradeData`/`ToolData` have no class file — the ported entry shape is the construction site itself

- **Phase:** Progression (blacksmith)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Internal/ShopBuilder.cs` L134-177 (`GetToolUpgradeData`; L145-151 constructs the conventional entry; L171 reads `Condition`/`RequireToolId`) · `StardewValley/Tool.cs` L879 (`GetToolData()` call site) · `ItemQueryResolver.cs` L625 (the other usage site)
- **JS Port:** `src/js/shops/ShopBuilder.js` L88-125 (`getToolUpgradeData`) — entry `{ requireToolId, price, tradeItemId, tradeItemAmount }`, tool `{ upgradeLevel, conventionalUpgradeFrom, upgradeFrom }`
- **Locked by Test:** `tests/verify-progression.mjs` — `"upgradeOfferFor: the stone hoe offers copper"` · `"upgradeOfferFor: copper price is 2000"` (pinned as Q-137)

**Observed C# Behavior**
The decompiled tree carries no `ToolUpgradeData.cs` or `ToolData.cs` — only usage sites. The only visible shape is the object initializer at ShopBuilder.cs L145-151 (four fields: `RequireToolId`, `Price`, `TradeItemId`, `TradeItemAmount = 5`) plus the two condition reads at L171. The port mirrors exactly that: four entry fields, three tool fields, and `Condition` dropped — `GameStateQuery` is unported and no demo entry sets a condition, so L171's first conjunct passes unconditionally.

**Why It Looks Like a Bug**
A data-driven upgrade system whose row type appears nowhere in the source — the fields are reverse-engineered from one construction site, and the "table" is hand-built per call.

**JS Preservation Note**
Do NOT invent a `condition` field or a condition checker in `getToolUpgradeData` — every ported entry passes L171's condition arm unconditionally, and a fake evaluator would change which entry wins at L173 the moment a second entry exists. The `upgradeFrom` slot stays `null` in the demo (no special entries), which is why L140's null check and L165-168's early return are both live code paths, not dead ones.

---

### Q-138: `player.Items.ContainsId` is unported — the `RequireToolId` scan answers against the hotbar, not the inventory

- **Phase:** Progression (blacksmith)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Internal/ShopBuilder.cs` L171 (second conjunct, `player.Items.ContainsId(upgrade.RequireToolId)`) · `StardewValley/Inventory.cs` L136-297 (`ContainsId`, unported)
- **JS Port:** `src/js/shops/ShopBuilder.js` L135-141 (`defaultContainsId` — a `qualifiedItemId` scan of `items.items`) · `src/games/farm-demo/render/ShopOverlay.js` L149-153 (the injected hotbar scan)
- **Locked by Test:** `tests/verify-progression.mjs` — `"upgradeOfferFor: a missing slot offers nothing"` · `"purchaseUpgrade: refuses without bars"` (pinned as Q-138)

**Observed C# Behavior**
L171 gates every upgrade on the player *holding* the predecessor tool (`RequireToolId`). The demo's tools live in the frozen hotbar, not in `player.items`, so a literal inventory scan would answer false for every entry and no offer would ever appear. The port makes the scan injectable: the default stays inventory-shaped (Inventory.js header L9-13: every id query is answerable by a scan of `items`), and the overlay injects the hotbar answer so the offer gate reads where the demo's tools actually are.

**Why It Looks Like a Bug**
The offer gate reads a surface (the inventory) where the demo's tools never exist — a port that kept the literal scan would show an empty shop forever.

**JS Preservation Note**
Do NOT "fix" `defaultContainsId` to also scan the hotbar — the default stays inventory-shaped for hosts that keep tools in the inventory (the source's own behavior), and the hotbar answer belongs to the overlay's injection. Merging the two would give inventory hosts a hotbar leak and hide which surface answered a yes.

---

### Q-139: `PRECIP_CHANCE` is a demo choice — the source's `data.WeatherConditions` table is unported

- **Phase:** Progression (weather)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Network/LocationWeather.cs` L171-178 (`UpdateDailyWeather`'s condition loop; `LocationContextData` + `GameStateQuery` unported) · L154-155 (`"Snow"` → `IsSnowing`)
- **JS Port:** `src/games/farm-demo/ruleset/commands.js` L69 (`PRECIP_CHANCE`) · L79-86 (`rollTomorrowWeather`) · `src/js/weather/LocationWeather.js` L103+ (`updateDailyWeather`'s injected `rollWeatherForTomorrow`)
- **Locked by Test:** `tests/verify-progression.mjs` — `"PRECIP_CHANCE: the pinned demo chances"` · `"rollTomorrowWeather: winter can snow"` · `"rollTomorrowWeather: winter never rains"` (pinned as Q-139)

**Observed C# Behavior**
Tomorrow's weather comes from a per-location `data.WeatherConditions` walk (LocationWeather.cs L171-178): the first condition whose `GameStateQuery.CheckConditions` passes wins. That table is XNB-loaded context data with no file in `Source Code/`. The demo substitutes one roll per day — `random.NextDouble() < PRECIP_CHANCE[season]`, rain on the hit (snow in winter, the one key `LocationWeather` flags as `isSnowing`, L154-155), sun on the miss — folded into `weatherForTomorrow` only when no festival overrules (the festival arms at L161-170 are unported and never fire). The shape is the source's; the numbers are not.

**Why It Looks Like a Bug**
Hardcoded 0.2/0.1/0.2/0.3 probabilities stand in for a data table the source reads, so the demo's weather is authored content, not simulated data.

**JS Preservation Note**
Do NOT treat the chances as source data or "correct" them toward any wiki figure — every forecast pin (including the 40-day determinism replay in `verify-progression.mjs`) is calibrated against them, and changing one silently rewrites the demo's weather history. The roll also consumes exactly one `NextDouble()` per day from the day-save bag (`createDaySaveRandom`, commands.js L681); adding a second draw shifts every subsequent forecast.

---

### Q-140: Rain does not water crops in `HoeDirt.dayUpdate` — the re-wet sweep runs AFTER every location's day update

- **Phase:** Progression (weather)
- **Category:** Order of Evaluation
- **C# Source:** `StardewValley.TerrainFeatures/HoeDirt.cs` L908-940 (`dayUpdate` — no rain arm; L932-935 dries the soil unconditionally unless paddy water or the fertilizer retention roll holds it) · `StardewValley/Game1.cs` L8467-8489 (the master-game `ForEachLocation` rain sweep: outdoor + raining locations set every non-hidden `HoeDirt` to `state = 1`, L8482-8484)
- **JS Port:** `src/games/farm-demo/ruleset/commands.js` L707-714 (the per-location `dayUpdate` pass) then L716-727 (the sweep, duck-typed off `isHoeDirt`) · `src/js/terrain/HoeDirt.js` L628-655 (`dayUpdate`, drying at L652-654)
- **Locked by Test:** `tests/verify-progression.mjs` — `"rain sweep: a dry night leaves the dayUpdate-dried soil dry"` · `"rain sweep: the forced-rain night re-wets the soil after the dayUpdate pass (Q-140)"` (pinned as Q-140)

**Observed C# Behavior**
A rainy morning does NOT water soil inside `dayUpdate`: the per-feature pass runs first and dries everything (L932-935 — the retention roll is the only hold), and only then does Game1's sweep (L8467-8489) walk every outdoor, raining location and set every non-hidden HoeDirt to watered. Net effect: crops grow on a rainy day from the *previous* night's state, and the free watering lands after growth, benefiting the next day. The `!= 2` gate (L8482) skips hidden dirt.

**Why It Looks Like a Bug**
Rain "should" water crops the moment it starts — instead the same night's `dayUpdate` first dries the soil, and the watering is a separate post-pass that a port can easily fold into `dayUpdate` and thereby reorder.

**JS Preservation Note**
Do NOT move the sweep into `HoeDirt.dayUpdate` or run it before the location pass — the order IS the behavior, and the test pins it by starting the dirt WATERED: only a post-`dayUpdate` sweep can leave it WATERED in the morning. The sweep is also master-game-gated in the source (L8467) and the PetBowl arm (L8473-8479) is unported (no buildings collection); do not "restore" either without the systems they read.

---

### Q-141: Bar sell prices are wiki-verified, not source-verified — the XNB object table has no file in `Source Code/`

- **Phase:** Progression (economy data)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley/Object.cs` L141-147 (the bar QIDs — the only bar fact the decompile carries) · the prices themselves are `ObjectSheet`/XNB data with no file in `Source Code/`
- **JS Port:** `src/games/farm-demo/ruleset/itemCatalog.js` L155-160 (`SMELTING_RECIPES`) · `DROP_CATALOG` L62+ (the bar entries' sell prices)
- **Locked by Test:** `tests/verify-progression.mjs` — `"SMELTING_RECIPES: copper"` · `"SMELTING_RECIPES: iron"` · `"SMELTING_RECIPES: gold"` · `"SMELTING_RECIPES: iridium"` (pinned as Q-141)

**Observed C# Behavior**
The decompile carries the bar QIDs (`(O)334`-`(O)337`, Object.cs L141-147) and the smelting grant shape, but no item's sell price — prices load from XNB content at boot. The demo's bar prices (copper 60g, iron 120g, gold 250g, iridium 1000g) and the furnace recipe (5 ore + 1 coal → 1 bar) were verified against the Stardew Wiki (via the `r.jina.ai` proxy; the wiki 403s direct fetches), not read from `Source Code/`.

**Why It Looks Like a Bug**
Every other economy number in the port traces to a cited C# line; these four trace to a website. A future reader auditing citations will find no `Source Code/` anchor for the prices themselves.

**JS Preservation Note**
Do NOT cite a C# line for a bar price — the citations cover the QIDs and the recipe shape only (the same discipline as Q-134/Q-135's data-row pins). If the prices ever need to change, the wiki re-check is the source of truth, and this entry is the record of where the current numbers came from.

---

### Q-142: The old tool stays in hand until receipt — the source's predecessor removal scans `player.items`, where the demo's tools never live

- **Phase:** Progression (blacksmith)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley/Tool.cs` L879-887 (`actionWhenPurchased("ClintUpgrade")`: `ShopBuilder.GetToolUpgradeData(...)?.RequireToolId` → `Items.GetById(previousToolId).FirstOrDefault()` → `removeItemFromInventory` → `UpgradeFrom(oldTool)`) · `StardewValley/Locations/GameLocation.cs` L10969-10984 (the receipt branch)
- **JS Port:** `src/games/farm-demo/render/ShopOverlay.js` L157-200 (`purchaseUpgrade` — the removal deliberately not reproduced) · L202-231 (`receiveUpgradedTool` — the hotbar swap that stands in for it)
- **Locked by Test:** `tests/verify-progression.mjs` — `"purchaseUpgrade: the tool is queued at the forge"` · `"receiveUpgradedTool: the hotbar slot carries the copper tool"` (pinned as Q-142)

**Observed C# Behavior**
At purchase, the source looks the predecessor tool up through `player.Items.GetById(previousToolId)` and removes it from the inventory, copying enchantments via `UpgradeFrom(oldTool)` (L882-887). The demo's tools live in the frozen hotbar, not in `player.items`, so the literal scan finds nothing — the port skips the removal entirely, and the old tool stays in hand until the receipt (`GameLocation.blacksmith`, L10969-10984) swaps the queued tool into its hotbar slot two days later. The receipt's free-inventory-slot gate (L10971) does not apply: the hotbar slot always exists.

**Why It Looks Like a Bug**
For two days the player holds the OLD tool after paying for the new one — the upgrade appears not to have taken effect until the receipt.

**JS Preservation Note**
Do NOT "fix" the gap by scanning the hotbar for the predecessor at purchase time — the source's own scan is inventory-shaped, and the demo's equivalence argument is that the net observable state (old tool out, new tool in hand, two days later, gold and bars spent) is identical at receipt. The swap rebuilds the frozen hotbar (`Object.freeze({ ...player.hotbar, [slot]: tool })`, ShopOverlay.js L225) because `SeedTool.js` freezes the object; mutating it in place would throw in strict mode and break the pin. The queued tool's `hotbarSlot` stamp is demo-only content — the source's destination is the unified inventory.