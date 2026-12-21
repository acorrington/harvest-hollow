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
| `Q-143` | Milestone 2 (lantern supplies) | none — demo content; the source has no lantern | `tests/verify-progression.mjs` |
| `Q-144` | Milestone 2 (lights) | none — demo content; no Ward item exists in the source | `tests/verify-engine.mjs` |
| `Q-145` | Milestone 3 (smelting divergence) | `StardewValley/Event.cs` L11009-11012 (furnace unlock; the 5-ore-plus-1-coal recipe is wiki-verified — Q-136) · `StardewValley/Internal/ShopBuilder.cs` L134-177 | `tests/verify-progression.mjs` · `tests/verify-npcs.mjs` |
| `Q-146` | Milestone 3 (content band) | none — demo content; every id in the `(O)950+` band is unused by the decompiled constants | `tests/verify-npcs.mjs` · `tests/verify-inventory.mjs` |
| `Q-147` | Milestone 4 (combat content) | none — demo content; the sword ladder, the four Hollow monsters and Moon-Bloom `(O)959` trace to nothing in `Source Code/` | `tests/verify-monsters.mjs` |
| `Q-148` | Milestone 4 (crop blight) | `StardewValley.TerrainFeatures/Crop.cs` L163 (`dayOfCurrentPhase`; the ported crop has no blight concept) · demo extension on top | `tests/verify-monsters.mjs` |
| `Q-149` | Milestone 4 (torch snuff) | none — demo content; demo torches exist only as registry entries, so the snuff needs no placed-object removal | `tests/verify-monsters.mjs` |
| `Q-150` | Milestone 4 (tool stamina) | `Hoe.cs` L56-59 · `WateringCan.cs` L167-170 · `Axe.cs` L66-69 · `Pickaxe.cs` L86-89 (the power-scaled formulas the demo replaces with a flat 2) | `tests/verify-tools.mjs` · `tests/verify-forestry.mjs` · `tests/verify-mining.mjs` |
| `Q-151` | Milestone 4 (i-frames) | `Farmer.cs` L651, L7432 (the 1200 ms window the port keeps against the consult's 0.8-1.0s advice) | `tests/verify-combat.mjs` · `tests/verify-monsters.mjs` |
| `Q-152` | Milestone 4 (combat seams) | none — demo content; the source's `damageMonster` has no hit-context argument and no monster has an immunity gate | `tests/verify-monsters.mjs` |
| `Q-153` | Milestone 4 (monster drive) | `Monster.cs` L677-741 (`update` — the invincibility decay, the `farmers.Any()` gate, `behaviorAtGameTick`, the stun decay, the out-of-bounds removal — every arm still runs for untagged monsters) | `tests/verify-monsters.mjs` |
| `Q-154` | Milestone 4 (night raid) | none — the source has no outdoor night raid; the seam traces to the M4 spec and the consult's spawn-risk item | `tests/verify-monsters.mjs` |
| `Q-155` | Milestone 4 (floor bands) | `MineShaft.cs` L1735/L1763/L1772 (`getOreIdForLevel` — copper-only below 40), L1321-1666 (`populateLevel`) | `tests/verify-mine-templates.mjs` |
| `Q-156` | Milestone 4 (shaft fall) | `MineShaft.cs` L3022-3050 (`enterMineShaft` — the fall roll and the `100 - levelsDown * 3` damage) | `tests/verify-game-session.mjs` |
| `Q-157` | Milestone 4 (coal hook) | `GameLocation.cs` L15018 (`breakStone`'s coal-node ids shed `(O)382`) | `tests/verify-mine-templates.mjs` |
| `Q-158` | Milestone 4 (tile cache) | `Character.cs` L344-371 (`StandingPixel`/`Tile`/`TilePoint` recompute-on-read) | `tests/verify-monsters.mjs` · `tests/verify-mine-templates.mjs` |
| `Q-159` | Milestone 4 (Cozy Fail loss) | none — demo content; the source's pass-out sheds no carried items and has no tool-slot exemption | `tests/verify-monsters.mjs` |
| `Q-160` | Milestone 4 (pass-out penalty) | none — demo content; the fraction, the cap, the item count and the Reinforced Watch halving trace to nothing in `Source Code/` | `tests/verify-monsters.mjs` |
| `Q-161` | Milestone 4 (sword forge) | none — demo content; the source has no sword ladder (`WeaponData` unported — Q-147) and the sword row drops the two-day tool queue | `tests/verify-progression.mjs` |
| `Q-162` | Milestone 4 (save v4) | none — demo content; the v4 stamina rescale targets the source's 270 default (Q-147) and `tierId` has no source counterpart | `tests/verify-persistence.mjs` |
| `Q-163` | Milestone 5 (Day-1 content band) | none — demo content; the M5 crop/forage items, the three beacon recipes, the night-1 rail geometry and the Day-1 beat structure trace to nothing in `Source Code/` | `tests/verify-milestone5.mjs` |
| `Q-164` | Milestone 8 (unified overworld coordinates & closer camera) | none — demo content; the 120x96 overworld layout, the legacy-zone origin offsets, the loop-warp geometry, and the FOV/zoom/clamp policy are authored choices, not ports | `tests/verify-milestone8.mjs` |
| `Q-165` | Milestone 9 (The Hollow Wakes: road map, stations, survival crops, balance, living town) | none — demo content; the map data, station numbers, Wick-Reed / Ember-Beet crops, lit-field bonus, leads, telegraph bands, mine tiers, commute windows, 17:30 eve bell and save v7 stations bag are authored choices | `tests/verify-milestone9.mjs` |
| `Q-166` | Post-M9 fix (Overworld scenery tree/rock tool verbs) | none - demo content; the prop tool surface, the 10/5/4 hit numbers, the wood/sap/stone drops, the fog-bound locks and the v8 `locations.Overworld.scenery` save block are authored choices reusing the ported Axe/Pickaxe seams | `tests/verify-hollow-world.mjs`, `tests/verify-engine.mjs`, `tests/verify-milestone9.mjs` |
| `Q-167` | Post-M9 Stage C art pass (all slices: sprite ground bake + autotile + animated water, foliage trees, farmer/townsfolk/monster animation, building/interior tiles + furniture, Moon-Bloom/wildflower fix) | none - demo art; the layout fields, ground/edge/water/building tiles, interiors cells, foliage, walk/monster animation frames, selectors and the cosmetic moonBloom prop-kind split are authored choices, visual-only (no save/gameplay changes) | `tests/verify-stagec.mjs`, `tests/verify-milestone6.mjs` |
| `Q-168` | Post-M9 Stage C follow-up (Farmhouse Cozy Pass: 11x8 room, multi-tile prop footprints + decal rug, big furniture sheet, save-arrival fallback) | none - demo content; the room size, furniture layout/footprints, decal rug depth, interiors/interior_big cells and the load-time arrival fallback are authored choices, visual-only (no save format bump; old Farmhouse saves snap to the entry tile) | `tests/verify-stagec.mjs`, `tests/verify-engine.mjs` |
| `Q-169` | Post-M9 Stage C follow-up (Interior Cozy Pass across the other eleven interiors: compact rooms, signature multi-tile pieces, 13 new interior_big cells, station approaches re-pinned) | none - demo content/layout & art; the room sizes, furniture layout/footprints, 13 new interior_big cells and the retargeted overworld door warps are authored choices, visual-only (no save format bump; old interior saves on now-blocked tiles snap to each room's entryTile). Station tiles/messages/rules are unchanged; only the Clinic cot (2x2 at 10,2) and CabinTwo bunk (2x2 at 8,2) approaches changed to (9,2)/(7,2) | `tests/verify-stagec.mjs`, `tests/verify-engine.mjs`, `tests/verify-milestone9.mjs` |
| `Q-170` | Post-M9 Stage C follow-up (Exterior building facades: per-style roofs/facades/doors/windows/signs painted into the baked Overworld terrain) | none - demo art; the twelve facade styles, roof silhouettes, clapboard/plaster/log/stone/glass/diner cladding, pixel signs, window units and door steps are authored pixel-art choices baked at ART resolution, visual-only (no collision, footprint, warp, save or litWindows changes) | `tests/verify-stagec.mjs` |
| `Q-171` | Post-M9 Stage C follow-up (Night fog layer: world-space drifting fog banks + edge veils + haze bands ramping in with darkness, outdoors only) | none - demo art/weather; the fog grid, drift speeds, gradients, density ramp (curfew -> nightfall) and outdoor-only rule are authored visual choices with no gameplay or save impact | `tests/verify-stagec.mjs` |
| `Q-172` | Post-M9 Stage C follow-up (The Wailer: midnight outdoor stalker, 160 HP / 26 dmg / 0.78x walk, 0.6x knockback, absolute-light-only standoff, 1.3s windup 5-tile wail for 14 dmg + 15 stamina + torch snuff, 3 Shadow Dust 100% + Moon-Bloom 50%) | none - demo content; the Wailer, its wail numbers and drops are original design (Q-147 family). Runtime-only monster state, no save bump | `tests/verify-monsters.mjs`, `tests/verify-milestone5.mjs`, `tests/verify-stagec.mjs` |
| `Q-173` | Post-M9 Stage C follow-up (Monster art pass: monster_anim 4x6 of 32x32 detailed/scary sprites + Wailer row, repainted 16x16 monsters_items portraits, dynamic painter anchors and wail ring overlay) | none - demo art; the 32x32 repaint, palettes, detail/shading choices and larger visual footprint (collision stays 1 tile) are authored visual choices | `tests/verify-stagec.mjs`, `tests/verify-milestone6.mjs` |
| `Q-174` | Post-M9 Stage C follow-up (Adaptive procedural soundtrack: day/night/mine mood buses + monster-proximity threat layer + Wailer scream cues, 12->3 tile threat ramp, 0.42s step sequencer) | none - demo audio; the soundtrack moods, melodies, threat ramp/weights, mixing levels and Wailer scream synthesis are authored procedural Web Audio choices (no audio assets) | `tests/verify-milestone6.mjs` |
| `Q-175` | Post-M9 Stage C follow-up (Crash Site Fallen Tree legibility: horizontal uprooted `foliage/fallenTree` cell + `fallen` prop flag preserved through scenery baseline, wide shadow, procedural fallback and a faced-tile Inspect prompt) | none - demo art/UX; the Fallen Tree stays the same locked scenery tree prop (Q-166), visual-only + prompt string | `tests/verify-stagec.mjs`, `tests/verify-engine.mjs` |
| `Q-176` | Post-M9 Stage C follow-up (Story intro for fresh runs: 5-panel skippable DOM storybook between the title card and play, explaining the highway, the Fallen Tree, the fog watchers, the three Beacons and Vance; inline SVG vignettes) | none - demo narrative/UI; the story beats, panel art and overlay flow are authored presentation content, runtime-only, headless-safe (factory returns null without document.body; fresh-run latch never serialized) | `tests/verify-milestone6.mjs` |
| `Q-177` | Post-M9 Stage C follow-up (Day music revision: removed the continuous day pad/drone, 32-step day loop with a 12-step phrase + 20-step silent break, soft short bass notes, occasional procedural bird chirps outdoors during breaks, birds quiet near monsters) | none - demo audio; the phrase/rest shape, bird synthesis patterns and outdoor-only birds rule are authored procedural Web Audio choices (no assets) | `tests/verify-milestone6.mjs` |
| `Q-178` | Post-M9 Stage C follow-up (HUD hint-line legibility: dark backing strip + warm high-contrast text for the bottom message/hover row, moving with the touch strip lift) | none - demo UI; pure readability styling over the world, no gameplay/state change | browser QA (HUD layer rendered in verify-engine smoke) |
| `Q-179` | Post-M9 Stage C follow-up (Mobile session resilience + Replay intro: AudioContext resume on background/foreground, hide/pagehide auto-save flush into the sleep auto slot, pause-menu Replay intro row) | none - demo shell/browser-lifecycle resilience; the pure autosave guard refuses off-screen/faded/downed/un-established runs so a phone player loses no day and a mistaken New Game never clobbers a multi-day save, no save format change | `tests/verify-milestone6.mjs` |
| `Q-180` | Post-M9 Stage C follow-up (Portrait touch ergonomics: one smart context action primary replacing USE + TOOL, two-button MAP/II top row, compact 196px HUD panel on touch portrait) | none - demo touch UI; the pure contextAction read prioritises prompts/harvest and only lets the held sword steal a conversational prompt in combat, no gameplay rules change | `tests/verify-milestone6.mjs` |
| `Q-181` | Post-M9 Stage C follow-up (Q-180 regression fix: the smart touch primary reads facing world interactables - chest OPEN, door ENTER, bed SLEEP, station/beacon/prop/mine USE, forage PICK - before held-tool/combat branches) | none - demo touch UI; the interact press still runs the unchanged tryInteract path, only the button verb/choice changes | `tests/verify-milestone6.mjs`, `tests/verify-engine.mjs` |
| `Q-182` | Post-M9 Stage C follow-up (Character art pass: 16x32 farmer + townsfolk walk cells with detailed shaded designs, outfits, updated anchors and repainted 16x16 fallback cells) | none - demo art; 16x32 cells in farmer_walk.png/npc_walk.png, 16px characters_npcs.png unchanged, collision unchanged, generator deterministic | `tests/verify-stagec.mjs` |
| `Q-183` | Post-M9 Stage C follow-up (Player-facing text rebrand: title tagline "tend the valley by day · survive it by night", refreshed touch legend, meta/package description, README copy and title screenshot - no Stardew Valley/port references in player-facing text) | none - copy/presentation only; internal engineering comments and quirks citations unchanged | `tests/verify-engine.mjs` (title card tagline + no-reference pin) |
| `Q-184` | Post-M9 Stage C follow-up (Opening-click guard: swallow the trailing synthetic click of a tap that opens a DOM overlay from pointerdown, so TALK on Vance cannot ghost-click Browse shop / Map / intro buttons) | none - browser touch/pointer event handling; pure one-shot window capture guard, no gameplay/save change | `tests/verify-milestone6.mjs` |
| `Q-185` | Post-M9 Stage C follow-up (Touch dialogue card centres clear of the joystick + LAMP/TALK thumb cluster; desktop keeps the bottom dialogue slot — Browse shop no longer sits on the TALK spot) | none - demo DOM presentation; open-time `isTouch` placement branch only, no gameplay/save change | `tests/verify-milestone6.mjs` |
| `Q-186` | Post-M9 Stage C follow-up (Afternoon errand strolls: townsfolk walk repeated closed loops around their Crossroads posts 12:30–17:20 with anchor pauses, animated by the 4-direction walk sprites, instead of standing still for five hours) | none - demo living-town behaviour; pure clock-minute `strollAt` + per-NPC `strollRoute`, no save change | `tests/verify-milestone9.mjs`, `tests/verify-engine.mjs` |
| `Q-187` | M10 Nightfield (light crops: mature Moon-Bloom night glow soft r2.5, mature Wick-Reed hard ward r2.5; Fog Nights every third night from Night 3 with thicker fog, eve/nightfall warnings and a 5-cap Homestead crop wave) | none - demo crop-light/fog-night layer; derived from live terrain features and the clock, no save change | `tests/verify-milestone10.mjs`, `tests/verify-engine.mjs` |
| `Q-188` | M11 Beacon Story (relight vision cards Hearth/Grove/Deep, two-day afterBeacon town dialogue pool, fog thinning by lit Beacons, Field Notes journal from pause/N, alternative Take-the-Watch ending with touch epilogue buttons) | none - demo narrative/UI; derived from existing bags + runtime-only afterglow/ending markers, no save bump | `tests/verify-milestone11.mjs`, `tests/verify-npcs.mjs` |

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

### Q-142: The old tool stays in hand until receipt — the source's predecessor removal is an id lookup, and the demo's receipt overwrites the slot in place

- **Phase:** Progression (blacksmith)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley/Tool.cs` L879-887 (`actionWhenPurchased("ClintUpgrade")`: `ShopBuilder.GetToolUpgradeData(...)?.RequireToolId` → `Items.GetById(previousToolId).FirstOrDefault()` → `removeItemFromInventory` → `UpgradeFrom(oldTool)`) · `StardewValley/Locations/GameLocation.cs` L10969-10984 (the receipt branch)
- **JS Port:** `games/harvest-hollow/render/ShopOverlay.js` L160-197 (`purchaseUpgrade` — the removal deliberately not reproduced) · L199-240 (`receiveUpgradedTool` — the items-write branch that stands in for it; the legacy frozen-spread stays as the headless fakes' fallback)
- **Locked by Test:** `tests/verify-progression.mjs` — `"purchaseUpgrade: the tool is queued at the forge"` · `"receiveUpgradedTool: the hotbar slot carries the copper tool"` (pinned as Q-142)

**Observed C# Behavior**
At purchase, the source looks the predecessor tool up through `player.Items.GetById(previousToolId)` and removes it from the inventory, copying enchantments via `UpgradeFrom(oldTool)` (L882-887). The demo's tools never carried a registry id — and Milestone 3's unified inventory (tools in `player.items` slots 0-5) did not change that — so `Items.GetById`'s id lookup still finds nothing, the port skips the removal entirely, and the old tool stays in hand until the receipt (`GameLocation.blacksmith`, L10969-10984) swaps the queued tool into its slot two days later. The receipt's free-inventory-slot gate (L10971) does not apply: the destination slot always exists.

**Why It Looks Like a Bug**
For two days the player holds the OLD tool after paying for the new one — the upgrade appears not to have taken effect until the receipt.

**JS Preservation Note**
Do NOT "fix" the gap by scanning the inventory for the predecessor at purchase time — the source's own scan is id-shaped (`Items.GetById`), and the demo's equivalence argument is that the net observable state (old tool out, new tool in hand, two days later, gold and bars spent) is identical at receipt. Since Milestone 3 the receipt's write IS the source's own destination shape: `player.items.items[slotIndex] = tool` (ShopOverlay.js L215-225) overwrites the predecessor's slot in place, and the hand cache refreshes through `player.selectSlot` when the overwritten slot is the one held. The frozen-spread rebuild (`Object.freeze({ ...player.hotbar, [slot]: tool })`, L227-235) survives only as the legacy fallback for the headless suites' plain `{ hotbar }` fakes (verify-progression pins `Object.isFrozen`); a real `Player` never reaches it. The queued tool's `hotbarSlot` stamp is demo-only content — the source's destination is the unified inventory — and it rides the save as `{ hotbarSlot, upgradeLevel }` (serializer v3), so an in-flight upgrade survives the v2→v3 migration: the load rebuilds the queued tool from the unified inventory's slot (`farmer.items.items[TOOL_ORDER.indexOf(slot)]`).

---

### Q-143: Lantern Oil is demo content — the id, price and refill have no `Source Code/` anchor and no wiki check

- **Phase:** Milestone 2 (lantern supplies)
- **Category:** Demo Simplification
- **C# Source:** none — the source has no lantern, no lamp oil and no supply-counter row; nothing in `Source Code/` corresponds to this item
- **JS Port:** `games/harvest-hollow/render/ShopOverlay.js` (`LANTERN_OIL`, `purchaseOil`, the supply row in `buildRows`) · `js/lighting/Lantern.js` (`OIL_REFILL`, `refillLantern`)
- **Locked by Test:** `tests/verify-progression.mjs` — `"purchaseOil: 75g buys one Lantern Oil"` · `"purchaseOil: no gold refuses, wallet untouched"` (pinned as Q-143)

**Observed C# Behavior**
Nothing in `Source Code/` maps to this row. The qualified id `(O)441` (absent from `DROP_CATALOG` and from every decompiled constant), the 75g price and the +50-fuel refill (`OIL_REFILL`) are all Milestone 2 demo content choices. Only the grant *shape* follows the source — `addItemToInventoryBool` (Farmer.cs L4482) — and the refund-on-full-pack mirrors `smeltOre`'s (Q-136).

**Why It Looks Like a Bug**
Every other economy number in the port traces to a cited C# line or a wiki re-check (Q-141); this id and price trace to nothing at all. A future reader auditing citations will find no anchor, not even a website.

**JS Preservation Note**
Do NOT cite a C# line or the Stardew Wiki for the oil's id or price — they are demo content, and this entry is the record of that. If the price or id changes, update this entry and the `LANTERN_OIL` const together. Do NOT add `(O)441` to `DROP_CATALOG`: the oil is *purchased*, never dropped, and a catalog entry would imply a debris path that does not exist. The flask is built directly with `new StObject` rather than `createDebrisItem`, which would fall back to the name 'Curio' for an unknown id.

---

### Q-144: KeyH places a free chalk ward — the source has no Ward item, so the hotkey is the whole supply chain

- **Phase:** Milestone 2 (lights)
- **Category:** Demo Simplification
- **C# Source:** none — no Ward item, post or placeable light exists in `Source Code/`; the source's only placeable light is the crafted torch (Torch.cs, CraftingPage recipe)
- **JS Port:** `js/lighting/LightRegistry.js` (`placeLight`, `KIND_DEFAULTS.ward` — hard tier, 5.5 tiles, repels) · `games/harvest-hollow/game.js` (the `KeyH` hotkey arm)
- **Locked by Test:** `tests/verify-engine.mjs` — `"placeLight: a ward post is hard, permanent and repels"` (pinned as Q-144)

**Observed C# Behavior**
Nothing in `Source Code/` corresponds to a ward. The demo's ward is a hotkey-only light: press `KeyH` and a ward post lands at the farmer's facing tile, free and instant — no item in the pack, no gold, no craft. The "chalk ward" flavor (the farmer draws the ward in chalk) is the demo's explanation for why no item is consumed.

**Why It Looks Like a Bug**
Every other placeable light in the demo is an item you must hold and spend (the torch is crafted from 5 stone — Q-096 records the demo's own cost, standing in for the shipped recipe's wood). The ward asks for nothing, so it reads as a cheat or a missing-cost bug rather than a deliberate free light.

**JS Preservation Note**
Do NOT "fix" the ward by routing it through an inventory item — there is no Ward item to route, and the hotkey is the intended supply chain (pinned in `references/quirks.md` as demo content). The ward is `permanent` in the registry (no `nightsLeft`, unlike the torch's 2-night burn) — `tickPlacedLights` must never decrement it. If a future milestone adds a ward *item*, this entry becomes the record of why the hotkey form existed first.

---

### Q-145: Two smelting tables coexist — the coal-free demo furnace (Q-136) beside Gideon's fuel-based NPC recipes

- **Phase:** Milestone 3 (smelting divergence)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley/Event.cs` L11009-11012 (the furnace unlock; the recipe itself — 5 ore **plus 1 coal** → 1 bar — is wiki-verified, the smelting math lives in unported XNB crafting data; Q-136) · `StardewValley/Internal/ShopBuilder.cs` L134-177 (the upgrade trade items the bars feed)
- **JS Port:** `games/harvest-hollow/ruleset/itemCatalog.js` (`SMELTING_RECIPES` — the coal-free seam that `ShopOverlay.js`'s `smeltOre` reads) · `js/npcs/townsfolkData.js` (Gideon's `shop.special.recipes` — the fuel-based arms that `js/shops/ShopLogic.js`'s `craftSpecial` runs)
- **Locked by Test:** `tests/verify-progression.mjs` — the Q-136 `smeltOre` pins (the coal-free seam stays pinned) · `tests/verify-npcs.mjs` — the fuel-based recipe pins (Milestone 3 suite)

**Observed C# Behavior**
The source's furnace burns 1 coal per bar (wiki-verified; Q-136). The demo has always carried two answers to that cost: the Phase-14 furnace seam drops the coal entirely because no ported code consumed coal (Q-136), and Milestone 3's Gideon table restores the source's fuel shape — `5 ore + 1 coal` or `5 ore + 3 wood` → 1 bar. The coal arm rides the demo's existing coal supply (the stone-debris side-roll, `breakStone`'s 8% arm); Gideon buys coal at 60g but does not sell it, so the shop is a sink for coal, not its source.

**Why It Looks Like a Bug**
Two tables call themselves "the smelting recipes" and disagree: the overlay's furnace row smelts with ore alone, while Gideon's shop demands fuel. A player or auditor diffing the two sees the source's coal cost present in one seam and absent in the other.

**JS Preservation Note**
Do NOT unify the two tables. `SMELTING_RECIPES` is the Q-136 seam and stays coal-free — its pins (`smeltOre: succeeds with exactly 5 ore`) are about the demo furnace, and adding a fuel gate there would re-trigger Q-136's "every bar permanently unobtainable" warning for any host that wires `smeltOre` without Gideon's shop. Gideon's recipes run through `craftSpecial`'s all-or-nothing `consumeAll`, the shape that can carry a fuel cost. The `5 ore + 3 wood` arm is a demo choice — the source has no wood-fuel smelting arm (the wiki-verified recipe is coal-only); pin it here, do not cite `Event.cs` for it. If a future port adds the real furnace menu, this entry is the record of which seam it replaces.

---

### Q-146: The Milestone-3 content band `(O)950`–`(O)958` is demo content — ids, prices and effects trace to nothing in `Source Code/`

- **Phase:** Milestone 3 (content band)
- **Category:** Demo Simplification
- **C# Source:** none — no turnip, golden squash, diner stew, hearty pie, dusk tonic, amber oil or shadow dust exists in `Source Code/`; the `(O)950+` band is unused by every decompiled id constant the catalog cites
- **JS Port:** `games/harvest-hollow/ruleset/itemCatalog.js` (`DROP_CATALOG` `(O)950`–`(O)958`) · `games/harvest-hollow/constants.js` (`CROP_DATA` keys 951/953, the two autumn crop rows) · `js/npcs/townsfolkData.js` (the id consts, shop prices, recipe inputs/outputs) · `js/items/Consumables.js` (the stamina/health/speed effects)
- **Locked by Test:** `tests/verify-npcs.mjs` — the price and recipe pins · `tests/verify-inventory.mjs` — the consumable-effect pins (Milestone 3 suites)

**Observed C# Behavior**
Nothing in `Source Code/` maps to any id in the band. The turnip/golden-squash crop pair, the two cooked dishes, the dusk tonic, the amber oil and the shadow dust are all Milestone-3 demo content, in the same spirit as Q-143's lantern oil and Q-144's ward: the demo invents supply chains the source never had. The band was chosen because it is unused — every decompiled constant the catalog cites sits below `(O)950`, so nothing collides.

**Why It Looks Like a Bug**
Every other economy number in the port traces to a cited C# line or a wiki re-check (Q-141); these ids, the prices (seeds 20/30/60g, oils 75/120g, tonic 100g, dishes 60/120g, the buy-back table) and the effects (+15/+40/+90 stamina, +30/+75 health, the tonic's 30-minute speed boost, amber oil's full-tank refill) trace to nothing at all. A future reader auditing citations will find no anchor, not even a website.

**JS Preservation Note**
Do NOT cite a C# line or the Stardew Wiki for any id, price or effect in the band — they are demo content, and this entry is the record of that, next to Q-116's demo-name divergence and Q-143's oil precedent. If a price or id changes, update this entry, the catalog row and the townsfolk table together — the three must not drift. Do NOT move the band below 950: the cited constants and the shipping ids all sit under it, and the band's unused-ness is the only thing keeping the invented items from colliding with a future port of real content. Two seams inside the band are deliberately open: lantern oil `(O)441` is Q-143's (its refill reuses `OIL_REFILL` so the two can never drift), and shadow dust `(O)958` has **no acquisition path yet** — it is Milestone 4's monster-drop seam, so the Reinforced Watch errand (`js/errands/errandDefs.js`, 5 copper bars + 3 shadow dust) is uncompletable until that drop lands. That dead end is intentional, not a missing recipe.

---

### Q-147: Milestone 4's combat content — the sword ladder, the four Hollow monsters and Moon-Bloom `(O)959` — is demo content; two `js/` fields carry demo-only flags

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** none — no Blight-Crawler, Wisp-Lure, Hollowed or Deep-Dweller exists in `Source Code/`; `Game1.weaponData` (the registry `MeleeWeapon.ReloadData` would read) is unported, and Moon-Bloom's id is unused by every decompiled constant
- **JS Port:** `js/tools/swordTiers.js` (`SWORD_TIERS` 8/18/30, `createSword`) · `js/characters/BlightCrawler.js` · `js/characters/WispLure.js` · `js/characters/Hollowed.js` · `js/characters/DeepDweller.js` · `js/monsters/monsterData.js` (`applyWalkMultiplier`, `rollMonsterDrops`) · `js/tools/MeleeWeapon.js` (`isWarded`) · `js/characters/Monster.js` (`knockbackMultiplier`) · `games/harvest-hollow/ruleset/itemCatalog.js` (`(O)959`) · `games/harvest-hollow/world/Player.js` (`maxStamina: 100`)
- **Locked by Test:** `tests/verify-monsters.mjs` — the ladder, archetype-stat, drop-table, immunity-gate and player-bar pins (Milestone 4 suite)

**Observed C# Behavior**
Nothing in `Source Code/` maps to any of it. The source's sword ladder is registry data (`WeaponData`, unported) and the demo's starting sword was the ctor's 2-5 default (Q-134); M4's spec overrides the *demo's* slot-5 sword to a fixed 8 and adds two forging tiers (Steel 18, Warded 30) above it, while the `MeleeWeapon` ctor defaults stay 2-5 so every pre-M4 rig is untouched. The four archetypes and their stats (24/8 @1.15x, 20/12 @0.9x, 90/22 @0.65x, 65/18 @0.75x) and drop tables are pure spec content; Moon-Bloom extends Q-146's band 958 → 959 under the same never-below-950 rule. The player's 100/100 bars deviate from the source's 270-stamina farmer on purpose: the `Farmer` ctor default stays 270 and the demo's `Player` passes `maxStamina: 100` via options.

**Why It Looks Like a Bug**
Two fields on ported classes have no source counterpart: `MeleeWeapon.isWarded` (default false) and `Monster.knockbackMultiplier` (default 1). Both are declared on the base so the combat resolver and the Hollowed's damage gate never branch on archetype — the immunity lives on the monster (`Hollowed.takeDamage`'s optional hit context), never in an `instanceof` check inside `doDamage`. A reader diffing against the C# will find the fields "extra"; they are the consult's decision (d), not drift.

**JS Preservation Note**
Do NOT cite a C# line or the wiki for any M4 stat, price or drop chance — they are the spec's, and this entry is the record. The Deep-Dweller's 25% Moon-Bloom is **universal across every Deep-Dweller** (including the F6-10 guards) with **no pity timer** — a user-locked decision that resolved the moon-bloom supply deadlock; do not "smooth" it into a floor or a first-kill guarantee. Fractional walk speeds ride `speed` (floor) + `addedSpeed` (remainder) because `Character.speed` is an integer field; the effective speed is the raw sum (`Monster.js` L885). If any M4 number changes, update this entry, the archetype file and `tests/verify-monsters.mjs` together — the three must not drift.

---

### Q-148: The crop-blight counter is a demo-extension field — the ported `Crop` has no blight concept, and destruction takes two SEPARATE visits

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.TerrainFeatures/Crop.cs` L163 (`dayOfCurrentPhase` — the growth field the blight delays) · L419-459 (`newDay`, the growth arm the pushback re-dates) · no blight, blight-count or crop-destruction mechanic exists anywhere in the source
- **JS Port:** `js/monsters/monsterAI.js` (the Blight-Crawler episode model — `ai.cropEpisodeTile`, the per-tick `getTerrainFeatureAt` check, `blightCount + 1`, the `dayOfCurrentPhase` pushback by `cropBlightDelayDays`, the `blightDestroysAfter` kill arm) · `tests/verify-monsters.mjs` (the crop stub carries `blightCount`)
- **Locked by Test:** `tests/verify-monsters.mjs` — the blight-delay and two-visit-destruction pins, the mature-crop exemption, the phase-0 floor no-op, and the lit-crop exemption (light on the crop tile untargets AND unblights)

**Observed C# Behavior**
Nothing in `Source Code/` maps to any of it. The spec says a Blight-Crawler reaching an unlit crop "delays growth 1 day, destroyed if blighted twice" — both halves are demo content. The ported `Crop` (`js/crops/Crop.js`) has no `blightCount` field; the AI treats `blightCount` as a duck-typed demo-extension field it owns (initialized 0, incremented on each NEW-ARRIVAL blight). The demo's crops therefore carry a counter the ported class never declared — same shape as Q-147's `isWarded`/`knockbackMultiplier`, and the same rule applies: the field is declared where the demo needs it, not smuggled into the ported class.

**Why It Looks Like a Bug**
Three things read as drift to a source-diffing reader. (1) `Crop` gains a field nothing in `js/crops/` declares. (2) The blight check is a DIRECT per-tick read of the monster's tile (`getTerrainFeatureAt`), not the throttled 500ms scan — the scan (`ai.cropTiles`) is for TARGETING only, and reading the blight off the scan snapshot would let a monster walk over a crop between scans and never blight it. (3) **Destruction requires two separate visits**, not two ticks on one tile: the episode model clears `ai.cropEpisodeTile` when no blightable crop sits under the monster, and a new arrival (tile mismatch) is what fires the blight — so a crawler standing still on one crop blights it exactly once, and killing the crop takes a walk away and back. That is the spec's "blighted twice", and a per-tick counter would destroy any crop the crawler merely lingered on.

**JS Preservation Note**
Do NOT move `blightCount` into `Crop.js`, and do NOT cite `Crop.cs` for it — `Crop.cs` is the citation for what blight *touches* (`dayOfCurrentPhase`, the `newDay` growth arm), never for the counter itself. Mature crops are exempt (the `isMature` gate precedes the episode logic) — a blight on a ready crop is a no-op, and that exemption is pinned. The pushback re-dates `dayOfCurrentPhase` rather than decrementing a day counter, because the ported growth model keys off the phase date. The pushback CLAMPS AT THE PHASE FLOOR: a crop whose current phase is 1 day long (both fall crops — Turnip `[1,1,1,1]`, Golden Squash `[1,1,1,1,1]`, `games/harvest-hollow/constants.js`) never accumulates `dayOfCurrentPhase` (`newDay` advances the phase before a day can bank), so blight #1's growth delay is a no-op there BY CONSTRUCTION — and a true delay for 1-day phases would need a second counter inside the ported `Crop`, the same smuggling this entry forbids. The blight still lands (`blightCount + 1`) and the second-visit kill is unaffected for every crop; the delay seam stays the phase date. If the two-visit rule ever changes to a linger-based one, update this entry, `monsterAI.js` and the pins together.

---

### Q-149: The torch snuff is registry-only — clearing the `LightRegistry` entry IS the atomic removal, because the demo's torches have no placed object

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** none — the source has no torch-snuffing monster; the M4 spec's "snuffed torches destroyed" traces to the spec, and the demo's torches are `LightRegistry` entries, not world objects
- **JS Port:** `js/lighting/LightRegistry.js` (`removeLight` — accepts a light object or an id string, returns boolean; the header records the atomicity reasoning) · `js/monsters/monsterAI.js` (the 3s channel — `ai.channelMs`, halt while channeling, channel reset when off the tile, `torchSnuffed` event carrying `lightId`) · `tests/verify-monsters.mjs` — the snuff, channel-reset and re-target pins
- **Locked by Test:** `tests/verify-monsters.mjs` — the channel-then-snuff sequence, the off-torch channel reset, and the "gone from the registry" assertion

**Observed C# Behavior**
Nothing in `Source Code/` maps to any of it. The M4 consult flagged a cross-cutting risk: a full port where torches are *both* registry entries and placed world objects would have to clear both, atomically, or the player would see a torch object on the ground with no light behind it. The demo resolved this by construction — its torches exist ONLY as `LightRegistry` entries (`farm|torch|x|y|placed` ids, 2-night burn), so `removeLight` alone is the atomic removal. The channel model is spec content: 3 seconds standing on the torch tile, monster halted, `removeLight` at the end, `torchSnuffed` event for the rendering layer; step off the tile and the channel resets (no partial credit).

**Why It Looks Like a Bug**
A reader expecting the consult's two-sided removal sees one `removeLight` call and no placed-object cleanup, and will hunt for the missing half. There is no missing half: the demo has no placed-torch object to clear (`game.js` places torches through `placeLight` only). The snuffed torch is also permanently destroyed, not burned back — a placed torch's 2-night countdown never gets a chance to restore it, and the AI filters the snuffed torch out of `ai.torchTiles` so the crawler re-targets immediately instead of retrying a dead light.

**JS Preservation Note**
Do NOT add a second removal call "to match the consult" — if a future milestone makes torches real world objects, THAT change must add the object-side removal and update this entry; today's single call is correct and pinned. The lone-torch check goes through `getSafetyStateExcluding(registry, locationKey, x, y, ctx, torch.id)` (the torch's own glow must not count as cover), and the snuff only ever fires from tier `'none'` — a torch inside a ward's radius is not lone. `removeLight` accepting object-or-id keeps the AI and any future renderer seam free to pass whichever they hold; do not narrow it to one form.

---

### Q-150: Every basic tool swing pays a flat 2 stamina — the source's power-scaled formula is replaced at all four sites, and the `isEfficient` free gate stays

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `StardewValley.Tools/Hoe.cs` L56-59 (`2 * power − farmingLevel/10`; Q-005 records the pay-before-overwrite) · `WateringCan.cs` L167-170 (`2 * (power + 1) − farmingLevel/10`; Q-015) · `Axe.cs` L66-69 (`2 * power − foragingLevel/10`, no `+ 1`; Q-122) · `Pickaxe.cs` L86-89 (`2 * (power + 1) − miningLevel/10`; Q-122)
- **JS Port:** `js/tools/Tool.js` L52 (`M4_TOOL_STAMINA_COST` export), L624-630 (the hoe arm), L861-867 (the can arm) · `js/tools/Axe.js` L139-145 · `js/tools/Pickaxe.js` L155-161
- **Locked by Test:** `tests/verify-tools.mjs` — `"stamina is a flat 2 per swing, whatever the charge or the skill level (M4 Q-150)"` · `tests/verify-forestry.mjs` — `"stamina is a flat 2 per swing whatever the charge or the skill, and an efficient axe swings free (M4 Q-150)"` · `tests/verify-mining.mjs` — `"stamina is a flat 2 per swing whatever the charge or the skill (M4 Q-150)"`

**Observed C# Behavior**
All four tools bill inside `if (!isEfficient.Value)`, and the price scales with the held charge — `2 * power`, plus the can's and pickaxe's own `+ 1` — while each skill level shaves a tenth off (`FarmingLevel`/`ForagingLevel`/`MiningLevel * 0.1f`). The hoe pays from the passed `power` argument before overwriting it with the farmer's charge (Q-005), and the can pays for its own fan before knowing what it will water (Q-015).

**Why It Looks Like a Bug**
The M4 spec pins the player at a 100-stamina bar (Q-147) and a flat 2 per basic swing, so the port replaces the formula at all four sites with the exported constant `M4_TOOL_STAMINA_COST = 2`. A charged hoe that tills a 25-tile block now costs the same 2 as a tap — the source's charge/economy trade-off is gone on purpose, and the skill rebates have nothing to do in the demo. A reader diffing against the C# will find the formula missing at every site and the rebates silently dropped.

**JS Preservation Note**
Do NOT restore the power formula or the skill rebates — the `farmingLevel`/`miningLevel`/`foragingLevel` fields stay on `Farmer` (they exist for `gainExperience`'s shape), but no cost site reads them any more, and the pins assert exactly that (mining level 10 still pays 2). Keep the `isEfficient` gate at all four sites: the golden tool still swings free, and that gate predates and survives the flat cost. All four sites read the single export in `Tool.js` — if the cost ever changes, update the constant and the three suites together; do not reintroduce per-tool literals, and do not let a sword ever bill stamina (the resolver's 0-stamina pin is the other half of the M4 economy).

---

### Q-151: The 1200 ms i-frame window stays — the consult advised 0.8-1.0s and the port keeps the source's own duration

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `Farmer.cs` L651 (`currentTemporaryInvincibilityDuration = 1200` default) · L7432 (`takeDamage` re-arms `1200 + GetEffectsOfRingMultiplier("861") * 400`; the ring bonus is unported, so the ported value is the plain 1200)
- **JS Port:** `js/characters/Farmer.js` L639 (the default), L2390-2393 (the window inside `takeDamage`), L1495-1508 (the ms-decay in `movePosition`, negative-timer reset included)
- **Locked by Test:** `tests/verify-combat.mjs` — `"takeDamage: jitter, defense floor, health floor, and the 1200 ms invincibility window"` · `tests/verify-monsters.mjs` — `"the Wisp-Lure contact drain lands with the hit, gates on i-frames, and clamps without exhaustion"` (the second contact inside the window lands neither damage nor drain)

**Observed C# Behavior**
`takeDamage` arms `temporaryInvincibilityTimer = 0` and the 1200 ms duration (L7429-7432), and the window decays in milliseconds until it closes and `canBeDamaged` answers true again. The M4 consult flagged the 100 HP bar against contact damage and advised a ~0.8-1.0s window; the port measured the existing 1200 ms against that advice and kept it — the source's own number, strictly more protective than the advisory.

**Why It Looks Like a Bug**
The consult's risk list says "~0.8-1.0s" and the code says 1200, so a reviewer diffing the two reads the gap as drift. It is a recorded conservative deviation, not drift: the consult's number was a guard against one-frame drains, and the ported window already exceeds the guard. The Wisp pin is what proves the window actually gates M4 contact damage — `checkDamage` captures `hitLands` BEFORE `takeDamage` arms the window, so a second overlapping hit inside 1200 ms lands neither HP damage nor the stamina drain.

**JS Preservation Note**
Do NOT lower the window to the consult's 0.8-1.0s — the deviation is deliberate and this entry is the record; if the consult number ever becomes load-bearing, update this entry first. Do not raise it either: 1200 is the source's number, and the ms-decay shape (including the negative-timer reset to 1200) is pinned around it. Keep the `hitLands` capture order in `checkDamage` — reading `canBeDamaged()` after `takeDamage` armed the window would drain stamina on every gated hit and invert the pin.

---

### Q-152: The resolver's hit context is a demo seam — `damageMonster`'s twelfth argument, `takeDamage`'s seventh, and the Hollowed's gate lives on the monster

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** none — the source's 11-argument `damageMonster` overload (`GameLocation.cs` L4638) ends at `isProjectile` and carries no hit context, `Monster.takeDamage` takes six arguments (`Monster.cs` L591), and no monster has an immunity gate; the resolver and the archetype drop tables trace to the M4 consult's decisions (d) and (i)
- **JS Port:** `js/combat/combatResolver.js` (`resolveMonsterSwing` — builds `{ isWarded, onHit }`, rolls `rollMonsterDrops` on kills, sheds through `spawnObjectDebris`, aggregates the result) · `js/locations/GameLocation.js` L1552 (the optional twelfth `hitContext`), L1626-1629 (forwarded as `takeDamage`'s seventh), L1682-1697 (the `onHit` report) · `js/characters/Hollowed.js` L91-100 (the gate) · `js/tools/MeleeWeapon.js` L713-716 (the press path forwards `{ isWarded }` too)
- **Locked by Test:** `tests/verify-monsters.mjs` — `"The Hollowed resists non-warded swords: 0 damage, a 2s stun and a /3 knockback instead"` · `"The Warded Sword kills The Hollowed in exactly three swings (90 HP / 30 fixed)"` · `"the resolver rolls the archetype drop table on kills: 2 Shadow Dust, Moon-Bloom skipped"`

**Observed C# Behavior**
Nothing in `Source Code/` maps to any of it. The resolver WRAPS the canonical sweep rather than re-implementing it: it computes the area exactly the way `MeleeWeapon.doDamage` computes it, drives `damageMonster` with the new optional context, and rolls the archetype's frozen drop table on every kill — the archetypes' `objectsToDrop` is empty, so the legacy `monsterDrop` chain sheds nothing for them (Q-147).

**Why It Looks Like a Bug**
Three things read as drift. (1) Two ported methods grew arguments the C# never had — `damageMonster`'s twelfth `hitContext` and `Monster.takeDamage`'s seventh `ctx`. Both are optional and default-null, so every pre-M4 call site (bombs, projectiles, the verify-combat pins) is untouched. (2) The resolver duplicates part of `doDamage`'s call shape — deliberately: the resolver and the weapon's press path must agree on the area, and `doDamage` itself forwards the context, so both paths land the same hit. (3) The Hollowed's immunity is a gate on the monster (`ctx.isWarded === true`), never an `instanceof` branch inside the sweep — the consult's decision (d), pinned by the resist/kill pair.

**JS Preservation Note**
Do NOT collapse the context into type checks — `instanceof Hollowed` or a `requiresWardedWeapon` tag read inside the damage path; the tag exists for the AI and UI, and the immunity stays `Hollowed.takeDamage`'s own override. Do NOT move the drop roll into `monsterDrop`: the empty `objectsToDrop` is the seam's design, the resolver owns the tables, and the records flow through `spawnObjectDebris` — the same debris seam mining and foraging use. Keep `hitContext` optional and defaulted-null, and keep the knockback scale (`knockbackMultiplier`, `GameLocation.js` L1581-1584) inside `damageMonster` — the resolver never touches the trajectory.

---

### Q-153: Archetype monsters skip the ported `Monster.update` drive — `tickMonsters` is the sole driver

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `Monster.cs` L677-741 (`update` — the invincibility decay L688-695, the `farmers.Any()` gate L696-699, `behaviorAtGameTick` L706-709, the stun decay L712-716, the out-of-bounds removal L733-736) — every one of those arms still exists and still runs for untagged monsters
- **JS Port:** `js/characters/Monster.js` L700+ (`update` — the `if (this.archetype)` gate after the init flag) · `js/monsters/monsterAI.js` L386-419 (`tickMonsters` — the sole driver: timer decay, stun freeze, `ARCHETYPE_TICKS` dispatch, `_refreshCache`)
- **Locked by Test:** `tests/verify-monsters.mjs` — the archetype drive pin (added with Chunk 4): a tagged monster's `update` moves nothing and decays no timer, while `tickMonsters` drives it

**Observed C# Behavior**
Nothing in `Source Code/` maps to it — the source has one drive path (`Monster.update` → `behaviorAtGameTick` → `movePosition`). The M4 archetypes need a headless, event-returning AI layer (`tickMonsters`, consult item (b)), and the ported `update` is still driven for every monster by `GameLocation.updateCharacters` (L2794-2798) each frame. Left un-gated, both drivers run every frame: double movement, double timer decay, and the inverted-x chase quirk (deviation 5) fighting the archetype's own pathing.

**Why It Looks Like a Bug**
`Monster.update` silently stops driving tagged monsters — a reader tracing `updateCharacters` → `Monster.update` finds the farmers gate and `behaviorAtGameTick` skipped with no trace in the call site. The gate is the record: an `archetype` tag (the duck-tag seam `monsterData.js` pins) routes movement and timers to `tickMonsters`, which the shell drives with `worldCtx` each frame. `GreenSlime` sets no tag, so its ported chase is untouched — the gate is per-instance, not per-class.

**JS Preservation Note**
Do NOT remove the gate and "fix" the double drive by unwiring `tickMonsters` — the archetype behaviors (torch snuff, crop blight, lunge, standoff) exist only in the AI layer. Do NOT extend the gate to untagged monsters, and do NOT let the shell feed GreenSlimes through `tickMonsters`: the ported chase is the pinned behavior for them. Keep the bounds removal and `_refreshCache` on both paths — a tagged monster that leaves the map is still removed, and the cache still refreshes. If a future monster class wants the ported chase, it must not set `archetype`.

---

### Q-154: The outdoor night raid is a shell seam — it spawns on the nightfall phase edge into surface locations, and the `outdoorRaid` tag is the whole despawn filter

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** none — the source has no outdoor night raid; the nearest analogues (the mine's per-level `populateLevel` spawn, `MineShaft.cs` L1321-1666, and the witching/event system) are not ported, and neither spawns anything on the farm at night. The seam traces to the M4 spec's nighttime outdoor threats and the M4 consult's spawn-risk item ("no spawns inside safe zones or on ladder landings").
- **JS Port:** `games/harvest-hollow/game.js` — `spawnNightThreats` (L983), `despawnNightThreats` (L1029), the nightfall phase-edge call (L1523), the dawn despawn inside the `beginSleep` morning callback (L2684), the `KeyR` fresh-run call (L1282), the `SNAPSHOT_IMPORTED` call (L453); the `monsters` system (L1793) feeds `tickMonsters`. The raid archetypes are `js/characters/BlightCrawler.js` and `js/characters/WispLure.js`.
- **Locked by Test:** none headless yet — the seam lives in `game.js`, which the headless suites do not import; the M4 browser verification is its pending pin. The behaviors the raid spawns (torch snuff, crop blight, lunge) are pinned in `tests/verify-monsters.mjs`.

**Observed C# Behavior**
Nothing maps to it. The M4 spec wants outdoor threats at night — Blight-Crawlers rushing unlit crops and lone torches, Wisp-Lures draining stamina — but the source's monster generation is mine-only (`populateLevel`) and event-only (witching). The demo's shell adds a raid seam: on the phase edge INTO nightfall it spawns a party of 2 Blight-Crawlers + 1 Wisp-Lure into the active location, capped at three alive, and clears the party at dawn, on a fresh run and on a load.

**Why It Looks Like a Bug**
Three things read as drift. (1) The raid is location-agnostic above the surface line, not farm-only: the gate is `loc.isOutdoors !== true` (L985), so the farm (`FarmWorld.js` L160, `isOutdoors = true`) AND the hollow zones (`hollowWorld.js` L493/L557/L623, `isOutdoors: true`) both take a raid, while interiors (L712, `false`) and the mine (no `isOutdoors` — `undefined`) keep their own monster plans. The design note converged on farm-only; the port went surface-agnostic because the zones carry placeable torches (KeyG works anywhere outdoors) and the per-tile light gate already keeps spawns out of safe ground. (2) The despawn sweeps EVERY registered location, not just the farm — a raid that spawned in a zone is cleared at dawn even if the farmer is home. (3) The raid monsters are constructed WITHOUT a rng bag, so each falls back to the default `createRandomFromSeeds(0)` stream (`Monster.js` L243) — deterministic, but two crawlers share one stream.

**JS Preservation Note**
Keep the spawn deterministic: every tile is drawn from `world.game1Random` (the location's seeded bag, `GameLocation.js` L400), never `Math.random` — the raid is sim-adjacent state and a save reload must redraw the same tiles. Keep the four gates exactly as pinned: in-bounds (`isTileOnMap`, L999), ≥8 tiles squared-distance from the farmer (`dx*dx + dy*dy < 64`, L1003), NO light cover (`getSafetyState(...).tier !== 'none'` skips a lit tile, L1006 — the raid never spawns inside the light it would have to fight), and clear ground (the ported single-tile box `x+8/y+16/48x32`, L1008-1009). Keep the 40-draw cap per monster (L994) — a monster that finds no tile simply does not spawn; do not relax it into an infinite loop. Keep the `outdoorRaid` tag (L1011) as the SOLE despawn filter: the mine's band monsters carry no tag and must survive a dawn, and the raid cap (`alive >= 3`, L990) counts only tagged monsters. Do NOT move the despawn into the time system's phase edge — the `beginSleep` callback re-syncs `state.phase` to dawn first, so the time system never sees a night -> day transition; the callback (plus KeyR and SNAPSHOT_IMPORTED) is the complete set. And refresh the cache after every `setTilePosition` (Q-158) — the raid seam does it at L1015.

---

### Q-155: The floor bands are demo content — they reassign the template stones' ids and ignore `monsterChance`, replacing the source's copper-only ore roll and the GreenSlime seam

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `MineShaft.getOreIdForLevel` (`MineShaft.cs` L1735/L1763/L1772 — copper-only below level 40, so the source's shallow floors never roll iron/gold) · `MineShaft.populateLevel` L1321-1666 (the per-level spawn; the port keeps only the GreenSlime arm, Q-133) · `adjustLevelChances` / `monsterChance` (the %10 rest floors zero the chance)
- **JS Port:** `js/monsters/mineMonsterBands.js` (`MINE_BANDS` L110-163, `bandForLevel` L196, `assignBandOreIds`, `rollBandMonsterPlan`, `placeBandMonsters`, `FINALE_MONSTER_PLAN` L175) · `games/harvest-hollow/ruleset/index.js` `createMineShaft` (the factory wiring: `getMonsterForThisLevel = () => null`, the band draws run BEFORE `populateLevel` consumes the same stream)
- **Locked by Test:** `tests/verify-mine-templates.mjs` — "populateLevel spawn table: M4 bands replace the GreenSlime seam — the seeded stream pins which tiles spawn which archetype (supersedes Q-133)" (L283) · "assignBandOreIds: the band table pins every floor's stone ids — the seeded stream is deterministic (M4 Chunk 4)" (L333)

**Observed C# Behavior**
The source generates per-level content inside `populateLevel` from `mineRandom`: an ore roll (`getOreIdForLevel`, copper-only below 40) and a monster roll gated on `monsterChance` (the GreenSlime arm the port kept). The demo's M4 replaces BOTH with three frozen floor bands — F1-5 copper/coal/stone + 2-3 Blight-Crawlers, F6-10 iron/copper/coal + 2-4 Blight-Crawler & Deep-Dweller, F11-15 gold/iron + 3-5 Deep-Dweller & Wisp-Lure — and the weights are the demo's own, chosen and frozen in `MINE_BANDS`.

**Why It Looks Like a Bug**
Four things read as drift. (1) The bands REASSIGN the template stones' item ids at placement time (`assignBandOreIds`) rather than relying on the generic ore roll — every template stone is still a one-hit `Stone`, but its id (`751` copper, `290` iron, `764` gold, `BasicCoalNode0` coal, `343`/`450` plain) is the sprite/drop hook `breakStone` reads, and the source's copper-only-below-40 roll never produces iron/gold shallow. (2) The band plan IGNORES `monsterChance`: the slime seam was the ONLY monsterChance-gated path and it is gone, so band monsters spawn on ALL template floors — including the %10 rest floors whose `adjustLevelChances` zeroes the chance (the pin shows levels 10 and 20 still spawning). (3) Floor 15 is NOT a band floor for monsters: it answers `FINALE_MONSTER_PLAN` verbatim with ZERO draws (two Deep-Dwellers inside the Beacon #3 radius, the Hollowed just outside it). (4) Floors past 15 clamp to band 3 (`bandForLevel`), so a rest floor at 20 still gets a deep plan. The draw order is pinned: `assignBandOreIds` is the FIRST consumer of the shaft's fixed `createRandom(0)` (Q-112), then `rollBandMonsterPlan`, then `placeBandMonsters` (no draws — the constructors are pure assignment, `Monster.js` L141-244).

**JS Preservation Note**
Do NOT reintroduce a `monsterChance` gate on the band plan — the spec wants every floor populated, and the pin asserts levels 10/20 spawn. Do NOT let the bands import from `games/` (the layer rule): `MINE_FINAL_LEVEL` mirrors the host's `FINALE_MINE_LEVEL` and the invariant suite pins the two equal. Keep the draw order exactly — `assignBandOreIds` first (it is the seeded stream's first consumer, so the distribution depends only on band + stone count: floors sharing a band AND a stone count share the draw prefix and answer identically), then the plan roll, then placement with NO draws. Keep the candidate scan's two gates (`isTileClearForMineObjects` + `getDistanceFromStart > 5`) so no monster lands on or beside a ladder landing (the consult's spawn risk). The weights are demo content — if a future milestone retunes them, the two pins above shift row by row; that is the pin doing its job, not a regression.

---

### Q-156: The host clamps a shaft fall to the finale floor — the ported `afterFall` can answer past 15, and the damage stays the raw pre-clamp roll

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `MineShaft.enterMineShaft` (`MineShaft.cs` L3022-3050 — the fall roll and the damage `100 - levelsDown * 3` at L3037), L3032-3035 (the ported clamp caps at 220 only), L3056 (`afterFall` = `mineLevel + lastLevelsDownFallen`)
- **JS Port:** `games/harvest-hollow/ruleset/commands.js` — `FALL_DOWN_SHAFT` (L688), with `Math.min(shaft.afterFall(), FINALE_MINE_LEVEL)` at L698
- **Locked by Test:** `tests/verify-game-session.mjs` — "FALL_DOWN_SHAFT clamps the landing to the finale floor — floor 15 caps every shaft fall (M4 Chunk 4)" (L625)

**Observed C# Behavior**
A shaft fall rolls `levelsDown` from the level's own seeds and lands at `mineLevel + levelsDown`; the source only caps at 220 and bills `100 - levelsDown * 3` health for the RAW distance. The demo's mine tops out at floor 15 (the Finale Chamber), so the host clamps the DESTINATION to `FINALE_MINE_LEVEL` before entering — but the damage stays the raw roll's, computed pre-clamp, and the `SHAFT_FELL` event reports the clamped destination.

**Why It Looks Like a Bug**
The pin is level 12: its own seeded roll (`createRandomFromSeeds(12, 0, 0)`) answers `levelsDown` 7, so `afterFall` says 19 — past the finale. The ported clamp (220) does nothing, so the HOST clamps 19 -> 15. A reader diffing the two sees the fall event report `to: 15` while the farmer still takes the RAW 7-distance damage (100 - 7*3 = 79): the clamp shortens the fall's destination but not its toll. That asymmetry is deliberate — the demo's floor 15 is the deepest reachable floor, and capping the landing there is the whole point of the finale.

**JS Preservation Note**
Keep the clamp host-side in `FALL_DOWN_SHAFT` (L698), NOT inside the ported `afterFall` — `afterFall` stays the faithful L3056 port and the 220 clamp (L3032-3035) stays untouched; the demo cap is a shell decision layered on top. Keep the damage as the RAW roll (pre-clamp, L3037's shape) — clamping the toll to the clamped distance would under-bill every deep fall and break the pin's `farmer.health === 79`. Keep the `SHAFT_FELL` event reporting the CLAMPED destination (`to: 15`, not 19) — the event is the shell's record of where the farmer actually landed. Do NOT raise `FINALE_MINE_LEVEL` without re-pinning: the elevator checkpoints (`ELEVATOR_CHECKPOINTS = [5, 10, 15]`) and the band clamp (`bandForLevel`) both key off floor 15.

---

### Q-157: Coal is a deterministic id hook — the band table carries `BasicCoalNode0`, the id `breakStone` already reads for `(O)382`

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `GameLocation.breakStone` (`GameLocation.cs` L15018 — the coal-node ids `BasicCoalNode0/1` and `VolcanoCoalNode0/1` shed `(O)382`); in the source the coal nodes are real world objects with their own ids, not stone variants
- **JS Port:** `js/monsters/mineMonsterBands.js` — the band ore tables carry `itemId: 'BasicCoalNode0'` as a weighted entry (L116 band 1 weight 20, L132 band 2 weight 15) · `js/locations/GameLocation.js` L1079-1086 (`case 'BasicCoalNode0':` -> `spawnObjectDebris('(O)382', ...)`, the ported arm)
- **Locked by Test:** `tests/verify-mine-templates.mjs` — the assignBandOreIds pin counts `BasicCoalNode0` in the band stone tables (L341-345: band 1 `{ BasicCoalNode0: 3 }`, band 2 `{ BasicCoalNode0: 6 }`)

**Observed C# Behavior**
The source's coal comes from dedicated coal-node objects (`BasicCoalNode0/1`, `VolcanoCoalNode0/1`), each shedding `(O)382` when broken. The demo's mine has no coal-node objects — its stones are template `Stone` objects whose item id is the sprite/drop hook `breakStone` reads. M4 assigns coal by giving some template stones the deterministic id `BasicCoalNode0`, which the already-ported `breakStone` arm (L1079) resolves to `(O)382` with the source's own coal experience (10) and debris count.

**Why It Looks Like a Bug**
A reader expects coal to come from a coal object or a generic ore roll; instead the band table carries a literal `BasicCoalNode0` string as a stone id, and the "coal node" is just a stone wearing the id `breakStone` recognizes. There is no coal object in the demo's mine, and the band's coal weight (20/15) is the demo's own — the source has no band table and no weighted coal assignment. The id is doing double duty: it is both the band's coal label and the `breakStone` drop hook.

**JS Preservation Note**
Keep `BasicCoalNode0` as the coal id hook — it is the deterministic id the ported `breakStone` arm (L1079-1086) already reads for `(O)382`, so no new drop arm is needed; do NOT invent a coal object or a generic coal roll. The other band ids follow the same hook pattern (`751 -> (O)378` copper, `290 -> (O)380` iron, `764 -> (O)384` gold, `343`/`450` plain stone) and all fire BEFORE any generic table in `breakStone`. If a future milestone makes coal a real object, THAT change must add the object-side seam and update this entry; today the id hook is correct and pinned. The weights are demo content — retuning them shifts the assignBandOreIds pin's coal counts row by row.

---

### Q-158: `setTilePosition` does not refresh the port's lazy tile cache — every placement seam calls `_refreshCache()` explicitly

- **Phase:** Milestone 4 (monsters, combat, mine floors)
- **Category:** Demo Simplification
- **C# Source:** `Character.StandingPixel` (`Character.cs` L344-358) and `Tile`/`TilePoint` (L360-371) — the source RECOMPUTES them on read (and invalidates on position change), so a freshly placed character never reads a stale tile
- **JS Port:** `js/characters/Character.js` L900-916 (`_refreshCache` — the port caches the two values behind lazy getters instead of recomputing on read) · `js/characters/Monster.js` L321 (`setTilePosition` writes `position` but not the cache) · `js/monsters/mineMonsterBands.js` L337 (`placeBandMonsters` refreshes after `tryToAddMonster`) · `js/monsters/monsterAI.js` L410/L416 (`tickMonsters` refreshes every frame) · `games/harvest-hollow/game.js` L1015 (the raid seam refreshes after `setTilePosition`)
- **Locked by Test:** `tests/verify-monsters.mjs` — the `teleport` helper's explicit refresh (L204-208) documents the staleness for a between-tick relocation · `tests/verify-mine-templates.mjs` — the band spawn pin reads `m.tilePoint.x/y` (L321), which only answers the placed tile after the refresh

**Observed C# Behavior**
The source's `StandingPixel`/`Tile`/`TilePoint` are live properties: they recompute from the current position on every read, so writing `Position` (the source's mine-spawn placement form, `NPC.setTilePosition`, `NPC.cs` L7158-7166) is immediately visible. The port caches the two values (`_cachedStandingPixel`/`_cachedTile`, `Character.js` L906-916) and recomputes them only in `_refreshCache` — which the normal move/update paths call, but a direct `setTilePosition` does NOT.

**Why It Looks Like a Bug**
`setTilePosition` writes the sprite origin (`position = { x: x * 64, y: y * 64 }`, `Monster.js` L321-326) and leaves the lazily-cached `tilePoint`/`standingPixel` at their previous value. A monster placed this way reads a STALE tile until something calls `_refreshCache` — so the AI's channel/blight/lunge logic (which keys off `tilePoint`) would act on the wrong tile, and a test that reads `tilePoint` right after placement would see the old tile. The source never has this problem because it recomputes on read.

**JS Preservation Note**
Every seam that places a monster with `setTilePosition` MUST call `_refreshCache()` immediately after: the band seam does it in `placeBandMonsters` (L337), the raid seam does it in `spawnNightThreats` (L1015), and `tickMonsters` refreshes at the end of every iteration (L410/L416) so the next tick reads a fresh tile. Do NOT "fix" this by making `setTilePosition` refresh internally — the cache shape is pinned around `_refreshCache` being the explicit recompute point (the `teleport` helper's comment is the record), and a silent refresh inside `setTilePosition` would hide the seam's obligation and drift from the source's invalidate-on-read model. Keep the bounds removal and the cache refresh on BOTH drive paths (Q-153): a tagged monster that leaves the map is still removed, and the cache still refreshes.

---

### Q-159: The Cozy Fail item loss takes random CARRIED items only — the six tool slots and any tool-duck-typed item are never losable

- **Phase:** Milestone 4 (Cozy Fail State)
- **Category:** Demo Simplification
- **C# Source:** none — demo content. The source's pass-out sheds no carried items, and no tool-slot exemption for a loss exists in `Source Code/`; the item-loss axis is Harvest Hollow's design.
- **JS Port:** `js/monsters/cozyFail.js` (`resolveCozyFail` L81 step 3, `removeRandomCarriedItems` L123) — `toolSlotCount` is a PARAMETER (the doc at L71-72/L120), not an import: this headless module must not reach into `games/harvest-hollow/constants.js`, so the shell passes `TOOL_ORDER.length` (6) and the tests pass the same.
- **Locked by Test:** `tests/verify-monsters.mjs` — "resolveCozyFail: the loss never reaches into the tool slots — a gear-only pack loses nothing" (L1076) · "resolveCozyFail: a tool duck-typed out of a carry slot is never losable" (L1091)

**Observed C# Behavior**
Nothing maps to it. The M4 spec's Cozy Fail State loses "2 random non-tool items" (base) or "1 item" (Reinforced Watch). The demo implements the loss as a DOUBLE gate in `removeRandomCarriedItems`: slots `0 .. toolSlotCount-1` are skipped BY INDEX (the six `TOOL_ORDER` slots — hoe / can / seeds / pickaxe / axe / sword), and any item whose `toolType != null` is skipped BY DUCK-TYPE wherever it sits (belt-and-braces against a stray tool parked past the tool slots). Candidates are re-collected after every removal (the backing list shifts on `splice`), so the picks stay uniform and no index goes stale. The loss STOPS early when the pack holds no losable items — it never reaches into the tool slots to make up the count.

**Why It Looks Like a Bug**
A reader expects a random loss to take anything, or to "top up" from tools when the pack is thin. Instead a gear-only pack (slots 0-5 filled, no carried items) loses ZERO items even when the penalty asks for two — the loss stops at zero rather than eating the starter gear. And a stray tool dropped into a carry slot (a pickaxe in slot 10) survives too, because the duck-type check catches it regardless of its index. Both are deliberate: the starter gear and the sword must always survive a faint.

**JS Preservation Note**
Keep BOTH gates — the index skip (`i >= toolSlotCount`) AND the duck-type skip (`item.toolType == null`). Neither alone is sufficient: the index skip alone would let a stray tool in a carry slot be lost (the L1091 pin), and the duck-type skip alone would still leave the starter-gear slots scannable. Do NOT let the loss "top up" from tool slots when the pack is thin — the gear-only pack loses zero (the L1076 pin). Keep `toolSlotCount` a PARAMETER, never an import from `games/`: the layer rule forbids `js/` reaching into the shell's constants, and the default (0) is the honest headless floor (every non-tool item losable, tools still protected by the duck-type check — the sword's `toolType` is `'MeleeWeapon'`, `Tool.js` L189). Keep the re-collect-after-every-removal loop — a single stale-index pass would pick a nulled slot after a splice.

---

### Q-160: The pass-out penalty's cap and halving live in `faintPenalty`/`PASS_OUT_PENALTY` — one source of truth the resolver never re-derives

- **Phase:** Milestone 4 (Cozy Fail State)
- **Category:** Demo Simplification
- **C# Source:** none — demo content. The fraction (10%/5%), the cap (100g/50g), the item count (2/1) and the Reinforced Watch errand are Harvest Hollow's design; no errand/perk penalty table exists in `Source Code/`.
- **JS Port:** `js/errands/errandDefs.js` (`PASS_OUT_PENALTY` L91 — the frozen six-axis table) · `js/errands/ErrandManager.js` (`faintPenalty` L151 — the only place both branches clamp) · `js/monsters/cozyFail.js` (`resolveCozyFail` L86 reads `penalty.gold`/`penalty.items`, never re-derives)
- **Locked by Test:** `tests/verify-monsters.mjs` — "resolveCozyFail: base penalty is 10% capped at 100g + 2 items, heals to full, wakes at 50" (L1015) · "resolveCozyFail: the gold cap holds at any balance, and zero gold loses zero" (L1044) · "resolveCozyFail: Reinforced Watch halves every axis — 5% capped at 50g, one item" (L1061)

**Observed C# Behavior**
Nothing maps to it. The spec's Cozy Fail State loses "10% of Gold (max 100g) + 2 random items", or with the Reinforced Watch "5% (max 50g) + 1 item". The demo encodes this as a frozen six-axis table (`PASS_OUT_PENALTY`: `baseGoldFraction` 0.10, `baseGoldCap` 100, `baseItemLoss` 2, `reinforcedGoldFraction` 0.05, `reinforcedGoldCap` 50, `reinforcedItemLoss` 1). `faintPenalty` is the SINGLE source of truth: both branches compute `Math.min(Math.floor(Math.max(0, gold) * fraction), cap)` and return the item count. The gold is floored at 0 BEFORE the fraction (a non-negative bar never yields a negative loss), and the cap is what keeps a faint from becoming a wealth tax on a rich farmer (a 50,000g farmer loses 100g, not 5,000g). The perk halves every axis EXACTLY — rate 10%→5%, cap 100g→50g, items 2→1 — so it is a clean 2x below the cap on every axis at once.

**Why It Looks Like a Bug**
Two things read as drift. (1) The cap means the gold loss is NOT proportional at high balances — a reader diffing "10% of gold" against the code sees `Math.min(..., 100)` and wonders why a rich farmer pays so little. The cap is deliberate (the spec's "max 100g"). (2) The cap lives INSIDE `faintPenalty`, not in `resolveCozyFail` — a reader looking for the clamp in the resolver finds none. That is the design: the resolver reads `penalty.gold`/`penalty.items` and never re-derives or re-clamps, so the two fail triggers (the 0-HP collapse and the 2:00 AM pass-out) can never drift apart. The resolver's own `Math.max(0, farmer.money - penalty.gold)` is the WALLET floor (belt-and-braces — a fraction ≤ 0.10 of a non-negative number, then capped, is always ≤ the balance), NOT a second penalty clamp.

**JS Preservation Note**
Keep the cap inside `faintPenalty`/`PASS_OUT_PENALTY` — do NOT add a second clamp in `resolveCozyFail` or the shell; the cap has one home, and a second one can drift. Keep the floor-before-fraction order (`Math.max(0, gold)` → `* fraction` → `Math.min(..., cap)`); clamping the other way (cap then floor) changes the result at a negative balance. Keep the perk's halving exact on all three axes — do NOT "smooth" it into a flat discount or a first-kill guarantee. The counts are read from `faintPenalty` BEFORE the wallet moves, so the fraction is taken on the gold the farmer actually had at the moment of passing out — keep that order. If the penalty numbers change, update `PASS_OUT_PENALTY`, this entry and the three verify-monsters pins together — the three must not drift.

---

### Q-161: The sword forge's "Steel Sword" ingredient is a TIER GATE on the held blade, not a catalog item — and the ladder has no two-day queue

- **Phase:** Milestone 4 (sword forging)
- **Category:** Demo Simplification
- **C# Source:** none — demo content. The source has no sword ladder (`Game1.weaponData`/`WeaponData` unported — Q-147). The nearest C# shape is the tool-upgrade purchase gate (gold + the tier's bars, then a two-day `toolBeingUpgraded` queue, the shape the shop-upgrade entry cites) — the sword ladder deliberately drops the queue.
- **JS Port:** `js/tools/swordForge.js` (`SWORD_FORGE_RECIPES` L52 — the `from`/`to` tier table, `SWORD_SLOT` L45, `heldSword` L71, `canForgeUpgrade` L98, `executeForgeUpgrade` L131) · `games/harvest-hollow/render/ShopOverlay.js` (the sword row — no queue gate)
- **Locked by Test:** `tests/verify-progression.mjs` — the sword-forging-ladder section: "canForgeUpgrade: an untagged sword is not a target" (L930) · "executeForgeUpgrade: the swap succeeds" (L938) · "executeForgeUpgrade: a refusal spends nothing" (L950) · "executeForgeUpgrade: steel -> warded succeeds" (L961)

**Observed C# Behavior**
Nothing maps to it (the sword ladder is demo content, Q-147). Two demo-specific choices. (1) The spec lists "Steel Sword + 3 Gold Bars + 3 Shadow Dust + 2 Moon-Blooms + 500g" as the Warded recipe's inputs — but the "Steel Sword" is NOT a catalog item to consume. Swords are not catalog items: they live in hotbar slot 5 as `MeleeWeapon` instances (`Player.restockStartGear`). The recipe's `from: 'steel'` field IS that requirement — `canForgeUpgrade` reads the HELD blade's `tierId` and offers the Warded recipe only when the held tier is `steel`, and the in-place swap retires the old blade rather than consuming an item. (2) The tool upgrades park a tool at Clint's for two days (`toolBeingUpgraded`); the sword ladder has NO queue — the swap is immediate, so the sword row is never blocked by a tool already at the forge.

**Why It Looks Like a Bug**
A reader diffing the recipe against the spec sees the Warded row consume only gold + bars + dust + blooms, with no "Steel Sword" to spend — and wonders where the requirement went. It did not go anywhere: it is the `from: 'steel'` tier gate, enforced by `canForgeUpgrade` reading the held blade. And a reader expecting the sword row to behave like the tool rows (a two-day queue) finds it immediate — that asymmetry is the spec's (the sword ladder has no queue).

**JS Preservation Note**
Keep the tier gate as the "ingredient" — do NOT add a Steel Sword catalog item to consume (swords are not catalog items; adding one would split the blade's identity between an item and a slot). Keep `SWORD_SLOT = 5` pinned as a literal — the shell's constants are unreachable from `js/` (the same wall `cozyFail.js`'s `toolSlotCount` parameter sidesteps), and the demo carries exactly one sword slot, so a parameter would add ceremony without a second shape to serve. Keep the transaction all-or-nothing: `executeForgeUpgrade` re-reads the gate before it touches anything, so a refusal spends nothing (the gold is gated and the material consumption is `consumeAll`'s check-then-consume, which never leaves a half-spent pack). Keep the hand-cache refresh a DIRECT write only when the sword slot IS the held slot (`Farmer` has no `selectSlot`, so the direct-write path is the tested one; the `selectSlot` path is the `Player` fallback). Do NOT add a two-day queue to the sword row.

---

### Q-162: Save v4's backward-compatible value-level changes — a sword's forge tier rides the tool spec, and a v3 270-tank stamina bar rescales onto the live 100

- **Phase:** Milestone 4 (save v4)
- **Category:** State Side Effect
- **C# Source:** none — demo content. The v4 stamina rescale targets the source's 270-stamina farmer default (the `Farmer` ctor value Q-147 records; the demo's `Player` passes `maxStamina: 100`), and `tierId` has no source counterpart (`WeaponData` unported — Q-147).
- **JS Port:** `games/harvest-hollow/ruleset/serializer.js` (`SAVE_GAME_VERSION` L111, `serializeItem`'s MeleeWeapon fields L151, `deserializeTool`'s tier-first rebuild L196/L203, the farmer-load stamina rescale L988-995) · `js/tools/swordTiers.js` (`createSword`, `SWORD_TIERS`)
- **Locked by Test:** `tests/verify-persistence.mjs` — "a forged sword rides its forge tier through the v4 save round-trip" · "an untagged blade round-trips its persisted damage through the ctor fallback" · "a v3 payload still on the 270 stamina tank rescales onto the live 100 bar, clamped" · "the legacy v1/v2 hotbar migration rebuilds its sword untagged, never a forge target" · "a blighted crop rides blightCount through the save, and an unblighted one keeps the bare shape"

**Observed C# Behavior**
Nothing maps to it — v4 is a demo schema bump with three backward-compatible value-level changes, all inside `deserialize` (there is NO standalone migration function; `validate` accepts integer versions 1..4, so a v3 save loads as-is). (1) A sword's forge tier rides the tool spec as `tierId` + the fixed damage + `isWarded`; `deserializeTool` rebuilds it TIER-FIRST — a `tierId` that names a `SWORD_TIERS` entry rebuilds through `createSword`, so a forged Steel/Warded blade reloads as itself instead of collapsing to the ctor default. (2) A crop carries its `blightCount` (Q-148) CONDITIONALLY — the key rides only after the first blight (mirroring the npcs `taught` rule), so a blighted crop stays blighted and a never-blighted crop keeps the bare v3 shape. (3) The stamina bar is pinned to the demo's 100: a v3 payload still holding the source's 270 default RESCALES proportionally onto the live 100 tank (a half-full 135/270 bar lands as 50/100), clamped to `[0, liveMax]`; the LIVE tank wins — the payload's 270 is never restored onto `farmer.maxStamina`.

**Why It Looks Like a Bug**
Two things read as drift. (1) Loading a v3 save SILENTLY changes the stamina number — a 135/270 bar becomes 50/100 with no warning. That is the rescale doing its job (the M4 combat math and the HUD read one bar), not corruption. (2) A v3 sword (no usable `tierId`) rebuilds through the CTOR FALLBACK (damage 2-5, unwarded, `tierId` null) rather than the ladder — a reader might expect every sword to be a forge tier. The fallback is deliberate: a pre-M4 / tierless blade is NOT a forge target (Q-147's ctor defaults stay 2-5), and the legacy v1/v2 hotbar migration also rebuilds its sword untagged (`new MeleeWeapon({})`).

**JS Preservation Note**
Keep the tier-first guard exact — `typeof spec.tierId === 'string'` AND `Object.prototype.hasOwnProperty.call(SWORD_TIERS, spec.tierId)`; a corrupt or unknown `tierId` must fall through to the ctor fallback, never throw. Keep the fallback honoring `name` / numeric `minDamage` / `maxDamage` / boolean `isWarded` WHEN PRESENT (typeof-guarded), else the ctor defaults — that preserves v3 behavior exactly. Keep `farmer.maxStamina` NOT reassigned on load (the live 100 tank wins; only the stamina VALUE rescales) and keep the `liveMaxStamina > 0` guard (a zero live tank must not divide by zero). Keep `blightCount` conditional — a never-blighted crop keeps the bare shape, and the AI's `?? 0` default answers an absent field. Keep monsters / AI timers / i-frames / `pendingFail` OFF the payload — they are runtime-only: the serializer never walks `location.characters`, `pendingFail` lives on game.js's runtime `state` bag (never `session.state`), and `SNAPSHOT_IMPORTED` calls `despawnNightThreats()`. If the v4 shape changes, bump `SAVE_GAME_VERSION`, add the migration note in the module doc, and update the verify-persistence pins together.

---

### Q-163: Milestone 5's Day-1 content band — the new crops, the forage items, the three beacon recipes, the night-1 rail geometry and the beat structure are all demo choices

- **Phase:** Milestone 5 (Day-1 onboarding, the night-1 rail, the beacons, win/endless)
- **Category:** Demo Simplification
- **C# Source:** none — demo content. The M5 crop/forage item band, the three beacon relight recipes, the night-1 safety-rail geometry and the Day-1 beat structure trace to nothing in `Source Code/` (the source has no onboarding beats, no beacon relight ladder and no scripted first-night rail — Q-147).
- **JS Port:** `games/harvest-hollow/ruleset/itemCatalog.js` L171-176 (`(O)960`-`(O)965`) · `js/npcs/townsfolkData.js` L100-111 (the item ids) · `js/lighting/beacons.js` L55-71 (`BEACON_RECIPES`) · `js/monsters/nightSpawnPlan.js` L37-46 (`NIGHT1_RAIL`) · `js/progression/hollowProgression.js` L47-64 (`BEATS`)
- **Locked by Test:** `tests/verify-milestone5.mjs` — the beacon recipe table, the night-1 rail geometry, the Day-1 beat progression and the win/endless transitions · `tests/verify-hollow-world.mjs` — the forage tables and the beacon tiles · `tests/verify-persistence.mjs` — the serializer-v5 progression round-trip

**Observed C# Behavior**
Nothing maps to it — Milestone 5 is a demo content band and every number in it is an authored design choice, not a port. (1) The crop/forage band: Sun-Flax (`(O)960`, 60g, a 3-day crop) and Sun-Flax Seeds (`(O)961`, 40g), Raw Amber (`(O)962`, 100g, a 4-day crop's harvest) and Amber Seeds (`(O)963`, 70g), Moon-Bloom Seeds (`(O)964`, 200g), and Ghost-Cap (`(O)965`, 120g — the Deep Woods NIGHT forage: not sowable, edible at +30 stamina / +20 health, and Clara pays 90 for it). (2) The three beacon relight recipes: #1 Homestead = 20 Wood + 5 Copper Bars + 5 Lantern Oil; #2 Deep Woods = 30 Wood + 5 Iron Bars + 5 Moon-Blooms + 5 Shadow Dust; #3 Mine F15 = 5 Gold Bars + 5 Amber Oil + 5 Moon-Blooms. (3) The night-1 safety rail: `crawlerCountRange [1, 2]` (the exact count is the shell's seeded roll), the watcher's `standoffTiles: 8` (it stands 8 tiles south of the porch light — the pinned tile (24,19), exactly 8.00 tiles from (24,11)), and `meltDistance: 2.5` (it melts back into the pines once the farmer closes under 2.5 tiles, or on its swing). (4) The Day-1 beat structure: four beats (`BEATS`, `BEATS_DONE = 4`) — beat1 Vance met + the Fallen Tree inspected — the shell parks Vance at `OVERWORLD_LANDMARKS.vanceStart` (81,88), on the road beside the Fallen Tree right next to the spawn (80,87), while beat 1 is on deck and day 1's onboarding is live, then returns him to his routine anchors (Watchtower mornings, the town avenue (72,48) from noon to 18:00, the Watchtower indoors by evening; `parkTownsfolk`, pinned by `tests/verify-engine.mjs`) — beat2 the Homestead porch chest, beat3 the three Crossroads townsfolk, beat4 the 6:00 curfew bell — and the win/endless pair (`gameWon`, `endlessMode`) where "Drive Out" is NON-destructive (it sets `gameWon`, auto-saves, and the credits card offers Stay, which flips `endlessMode`).

**Why It Looks Like a Bug**
A reader diffing these tables against the spec sees demo-chosen numbers with no C# counterpart — the crop prices, the beacon recipe counts, the rail's 8-tile standoff and 2.5-tile melt, the four-beat order — and wonders whether they are placeholders or drift. They are not: they are the milestone's authored content, pinned here so a refactor cannot silently retune them. The rail distances in particular look arbitrary (why 8? why 2.5?) — they are the rail's whole design, measured against the porch light's geometry: the watcher stands `standoffTiles` out from the porch light and despawns the moment the farmer closes to `meltDistance` or swings at it.

**JS Preservation Note**
Keep the content band in its single home per concern and let the five reference sites read from it — do NOT duplicate the recipe counts, crop prices or rail distances inline in the shell. Keep `NIGHT1_RAIL`'s distances (`standoffTiles: 8`, `meltDistance: 2.5`) as the rail's only source — the shell positions the watcher from the porch-light geometry and despawns it under `meltDistance` or on swing, reading `plan.rail` (never re-declaring the numbers). Keep the beacon recipes' item ids shared with `js/npcs/townsfolkData.js` (the same qualified ids) so the tables cannot drift. Keep Ghost-Cap NOT sowable (a night-forage-only drop) and keep the Moon-Bloom harvest gate a pure `js/crops/` predicate the shell calls BEFORE the engine harvest. Keep the beat objectives off `errands.pinnedId` (Q-4 discipline — the objective channel and the pinned-errand channel stay separate). If any of these numbers change, update this entry and the verify-milestone5 / verify-hollow-world / verify-persistence pins together.

---

### Q-164: Milestone 8's unified overworld coordinates and closer-camera policy — the origins, the loop-warp geometry and the zoom bounds are demo content

- **Phase:** Milestone 8 (closer camera & Fromville-inspired unified overworld)
- **Category:** Demo Simplification
- **C# Source:** none — demo content. The source has three separate outdoor maps (`Farm`, `Town`, `Forest`, `Backwoods`...) and no 120x96 Fromville-inspired overworld, no origin-translation coordinate scheme and no loop-warp roadblock; the camera's zoom bounds are likewise authored for this demo.
- **JS Port:** `js/world/overworld.js` (origins, landmarks, light coordinates, loop warp, exit tiles) · `js/world/overworldMigration.js` (`migrateV5ToV6`) · `games/harvest-hollow/world/hollowWorld.js` (`buildOverworld`, `stampZone`, `configureHighway`) · `games/harvest-hollow/render/viewPolicy.js` (`FOV`, `PX_PER_TILE`, `ZOOM_OUT_FACTOR`, `clampShakeOffset`) · `games/harvest-hollow/render/culling.js` (`lightsInViewport`, `tileRectInViewport`)
- **Locked by Test:** `tests/verify-milestone8.mjs` — the 120x96 bounds, the origin mapping, the warp graph, the loop-warp repositioning, the FOV/zoom clamp and `clampShakeOffset`, light/safety queries in unified coordinates, the light-culling predicates, the region-aware night plan, and the v5 -> v6 migration + v6 overworld terrain round-trip · `tests/verify-hollow-world.mjs` — the unified topology and perimeter rule · `tests/verify-milestone5.mjs` — the highway/beacon in-place flips re-expressed on the Overworld

**Observed C# Behavior**
Nothing maps to it — Milestone 8 is a demo layout & presentation milestone. (1) The three legacy outdoor zones are pure translations onto ONE 120x96 `Overworld` GameLocation: Homestead origin (4,2) [48x36] -> x 4..51, y 2..37, Crossroads origin (52,38) [44x32] -> x 52..95, y 38..69 (near the map centre), DeepWoods origin (0,56) [52x40] -> x 0..51, y 56..95; the three rectangles do not overlap; every legacy tile/pixel and every legacy-keyed placed light shifts by the origin (`overworld = legacy + origin`, pixels `+ origin*64`). The legacy zone rings are dropped; the 120x96 outer ring is a single UNBROKEN WALL boundary (no openings — the collision core lets a character walk out of bounds, so the ring is the only border guard: the NW highway meets the ring at x = 1 and the SE exit road ends at y = 94 inside it, with the bottom ring row y = 95 WALL in both highway states). (2) The winding NW -> SE highway (a longer continuous diagonal): NW edge (1,6) -> diagonal to the Homestead west gate (4,20) -> one-tile hill road along row 20 -> east gate (51,20) -> diagonal down to the town's north avenue (x 71-72, top row 38, legacy x 19-20) -> through the town loop lane (rows 50-51), the median (rows 52-53) and the two-wide town street (rows 54-55) -> south exit at (71-72, 69) -> SE diagonal to (80,82) -> the Crash Site road down columns 80-81 to the exit; the town street's loop lane is joined to it by two-tile connectors at x 53-54 and 93-94 so the streetlamp (74,53) sits on the median (the From map's oval loop), and the top-middle block holds the Clinic (footprint 65..70 x 41..46, door (67,46), exit landing (67,47)) and Church (footprint 74..79 x 41..46, door (76,46), exit landing (76,47)), while north of town sit the Colony House (footprint 66..74 x 18..25, door (70,25), exit landing (70,26) on the trail south to the highway at (70,37)) and the Greenhouse (footprint 77..82 x 19..24, door (79,24), exit landing (79,25)) — all are real `building()` WALL+DOOR exteriors with lit windows, door warps to their own interiors and `footprints` entries (the two log cabins add footprints 69..74 x 5..10 and 77..82 x 7..12, doors (71,10) / (79,12), exit landings (71,11) / (79,13)); the town tarn (53..58, 30..35), Talisman Tome (62,21), Farway Tree (60,91), Stone Circle (38,47) and Car Graveyard (58,75) are placed around the town; the east third has its own destination — a dirt trail leaves the town's east gate (95,54) for the Old Mill: an enterable WALL+DOOR mill house (footprint 105..111 x 41..47, door (108,47) warping to the OldMill interior, exit landing (108,48) on the yard frontage, lit windows), a timber waterwheel prop at (112,44) (kind 'waterwheel', solid, painted by painters.js), the mill yard lamp at (112,47) (a third static 'streetlamp' light, radius 7.0, absolute-safe — OVERWORLD_STATIC_LIGHTS now has 3 entries: town streetlamp, porch, mill lamp) and the millpond (108..114, 50..56), with the trail's frontage at row 48 (door landing (108,48)) and a spill trail north up column 115 and west along row 16 to the lake's east shore (96,16, 'lakeShore' inspect); the Fallen Tree prop sits on the west shoulder at (79,88), the four mist loop-warp tiles at (80..81, 89-90) warp (fade) to the NW entrance (2,11), a firebreak of solid trees lines both road shoulders (columns 79 and 82, rows 83-94) so the roadblock cannot be walked around before Beacon #3, and the epilogue exit tiles are (80..81, 91..94). (3) The Mine Entrance Arch is at (28,94) (step-on warp to Mine 14,3); the Mine lobby exit ladder and the KeyM lift land at (28,93), directly north of the arch — never on the warp tile — facing UP the trail away from the arch. (4) The closer camera: `FOV.fine = { across: 16, tall: 8 }`, `FOV.touch = { across: 10, tall: 10 }`; `PX_PER_TILE = { min: 32, max: 128 }` (k 2..8); the zoom-out floor is the higher of the absolute 32 px/tile floor and `autoK * 0.65` (so a desktop 1222 px window can widen only to ~24.6 tiles across, a 390 px phone to ~12.2), and the shake offset is clamped so the shaken frame stays inside `[0, map - view]` without touching `engine/Camera.js`. (5) The light layer culls registry lights by tile-AABB + radius + 2-tile margin and lit windows by AABB; the night raid samples a 10-24 tile ring around the farmer; the Homestead-only night rules key on the region (`overworldRegionAt`). (6) Save v6 migrates v5 payloads by origin offsets and adds `locations.Overworld.terrainFeatures` (the Homestead-field soil/crops now persist). (7) Every building with a door is enterable: the twelve Overworld door tiles (Farmhouse, Forge, Apothecary, Diner, Watchtower, Clinic, Church, Colony House, Greenhouse, CabinOne, CabinTwo, OldMill) each carry a door warp to their own interior — 12 doors + 12 interior exit doors + the Mine Entrance Arch + 4 mist loop warps = 29 warp edges closed (25 with the highway open) — and the six town interiors (Forge, Apothecary, Diner, Watchtower, Clinic, Church) are curfew-locked while the other six stay open. Every interior arrival sits at (doorX, height - 3), two tiles north of the bottom-wall exit door (doorX, height - 1) and facing UP, and a WARPED event swallows any direction held at that moment until it is released (game.js `warpSwallow`): walking into a door while holding its approach direction — the Diner and Watchtower doors sit on their buildings' north faces — stops the farmer on the landing instead of chaining enter -> exit -> enter. Touch HUD layout: the canvas hint line lifts above the measured DOM hotbar strip (`stripTop` -> `touchStripLift`, CSS px = strip height + 6px gap - 11px glyph height x textScale) and the toast is drawn at the top, centred under the objective line (or lines), instead of under the docked joystick strip. (8) HUD honesty: the objective line WRAPS at word boundaries instead of ellipsizing (the first line reserves the beacon tracker's corner, overflow continues full-width underneath, 14-unit line step), the toast likewise wraps onto extra lines and its panel grows to fit (15-unit line step; desktop grows upward keeping its bottom edge, touch grows downward under the objective) so no sentence is cut off, and the full panel's carried / mine-or-bin row drops the held-item parenthetical (" · 1x Name", already named by the hand chip) when the two cells would overprint on a narrow panel (10px gap, 212px inner width), so the whole beat text is readable on a phone; the hand chip reads the selected hotbar slot's actual contents — 'Empty hand' on a dim swatch for an empty slot (a fresh run boots empty-handed: the tools are the porch chest's loot at (26,14), claimed with X/USE, which grants Hoe, Watering Can, Turnip Seeds, Pickaxe, Axe, Rusty Sword, Sun-Flax Seeds and flips the chip to 'Hoe') rather than repeating the stale slot name the ported farmer carries; and the touch prompt reads 'USE: Talk to ...' / 'USE: Read the notice board' instead of naming the E / V keys a phone does not have.

**Why It Looks Like a Bug**
A reader sees `x 28, y 13` where the old Homestead was `24, 11`, a single `'Overworld'` location key where three used to exist, a `v5 -> v6` migration that only shifts numbers, and a `viewPolicy` whose floor is a fraction of the auto scale (`0.65`) rather than a constant. All of it is the milestone's authored coordinate/camera policy: the offsets are the origin table (`OVERWORLD_ORIGINS`), the 0.65 factor is what stops pinch-out from revealing the whole 120x96 map, and the 8-tall desktop budget is what keeps 16:9 monitors inside the 14-18 tiles-across band.

**JS Preservation Note**
Keep `js/world/overworld.js` the single source of the overworld coordinates (origins, landmarks, static/beacon/perk light coordinates, loop-warp tiles/landing, exit rect); the shell re-exports names but must not re-declare the numbers. Keep the `Overworld` key hard (no legacy-key aliases in `session.locations`); only save payloads speak the legacy keys, and only through `migrateV5ToV6` (non-mutating, idempotent on v6, never synthesizing `locations.Overworld` for v5). Keep landing tiles non-warp (mine landing north of the arch, interior porches, loop landing, spawn). Keep `clampShakeOffset` in the shell — `engine/Camera.js` stays game-agnostic and untouched. Keep the FOV/clamp numbers in `viewPolicy.js` (tests pin `16/8`, `10/10`, `32..128`, `0.65`); retuning them is a decision, not a refactor.

---

### Q-165: Milestone 9's Hollow Wakes band - the road map, the seven interior stations, the survival crops, the lit-field bonus, the leads, the telegraphs, the mine tiers, the commute windows and save v7 are demo content

- **Phase:** Milestone 9 (The Hollow Wakes: diegetic map & wayfinding, interior station verbs, survival crops/breadcrumbs/light synergy, playtest/balance pass, living town)
- **Category:** Demo Simplification
- **C# Source:** none - demo content. The source has no exploration road map, no interior stations, no lit-field growth bonus, no survival-coupled crop band, no beacon leads, no threat telegraphs, no commute interpolation and no 17:30 eve bell; the save format's v7 stations bag is this demo's own.
- **JS Port:** `js/world/hollowStations.js` (stations bag, pure rules, MILL_RECIPES, CHURCH_LEAVES) · `js/world/hollowMap.js` (HOLLOW_MAP_MARKERS/REGIONS/WATER/ROADS, SIGNPOSTS, MAP_DISCOVERY_RADIUS, discoverAround, objectivePin) · `js/world/saveMigration.js` (migrateV6ToV7) · `js/crops/litGrowth.js` (coveredByRepelLight, litGrowthKeys, applyLitGrowth) · `js/npcs/NpcRoutine.js` (stops in routineAt, COMMUTE_WINDOWS, commuteAt) · `js/npcs/townsfolkData.js` (stops, commuteRoute, Wick-Reed / Ember-Beet ids, Clara's stock) · `js/progression/hollowProgression.js` (BEACON_LEADS, nextLead) · `js/lighting/HollowClock.js` (CURFEW_EVE_MINUTE, curfewEveEdge) · `js/monsters/monsterData.js` (TELEGRAPH_RANGE_TILES, telegraphFor) · `js/monsters/mineMonsterBands.js` (mineTierOf) · `games/harvest-hollow/render/MapOverlay.js` · `games/harvest-hollow/render/painters.js` (signpost, threat telegraph) · `games/harvest-hollow/game.js` (parkTownsfolk commute, useStation, discovery tick, low-stamina warning, eve bell, Tab/MAP map toggle, readObjective) · `games/harvest-hollow/world/hollowWorld.js` (signpost props, station interactables) · `games/harvest-hollow/ruleset/commands.js` (ADVANCE_DAY greenhouse + lit-field bonus, stations seed) · `games/harvest-hollow/ruleset/serializer.js` (v7, state.stations) · `games/harvest-hollow/touch/TouchControls.js` (top row MAP replaces MUTE)
- **Locked by Test:** `tests/verify-milestone9.mjs` - the map data (markers, regions, water, roads, signposts), discovery, objective pins, station rules, new crops and economy niches, lit-field growth and ADVANCE_DAY end-to-end, nextLead, telegraphFor, mineTierOf, mine-band invariants, traversal/pacing invariants, commute routes and stops, the 17:30 edge, and the v6 -> v7 migration + stations round-trip · `tests/verify-milestone5.mjs` / `verify-milestone8.mjs` / `verify-persistence.mjs` - SAVE_GAME_VERSION 7 and the stations bag round-trip · `tests/verify-npcs.mjs` - stops, commutes, routes, Clara's stock · `tests/verify-engine.mjs` - outpost wake landing, commuting NPCs parked mid-route, low-stamina toast, HUD empty hand / wrapped objective+toast / carried row · `tests/verify-milestone6.mjs` - the touch strip's 4-button top row (MAP)

**Observed C# Behavior**
Nothing maps to it - Milestone 9 is a demo content band. (1) Map & wayfinding: HOLLOW_MAP_MARKERS = 12 buildings on their door tiles (farmhouse 28,12; forge 60,48; apothecary 85,48; diner 61,59; watchtower 85,59; clinic 67,46; church 76,46; colonyHouse 70,25; greenhouse 79,24; cabinOne 71,10; cabinTwo 79,12; oldMill 108,47), beacons 1-2 (16,33)/(41,89), sites town (74,53), crashSite (79,88), mineArch (28,94), lakeEastShore (96,16), logCabins (76,8), landmarks stoneCircle (38,47), carGraveyard (58,75), bottleTree (64,7), farwayTree (60,91), talismanTome (62,21), millWheel (112,44), and water lake {84,12,94,20}, millpond {108,50,114,56}, town tarn {53,30,58,35}, ponds {38,26,45,31} and {8,42,13,47}; MAP_DISCOVERY_RADIUS = 9 tiles Chebyshev, recorded in `state.stations.discovered` while standing on the Overworld (the boot tick stays quiet); objectivePin: beat1 -> vanceStart (81,88), beat2 -> porchChest (26,14), beat3 -> streetlamp (74,53), beat4 -> porch (28,13), win -> vanceExit (81,90), errand -> dinerDoor (61,59; the notice board is inside the Diner), epilogue/hint -> none. Tab (raw hotkey, guarded to live play only) or the touch top-row MAP button (replacing MUTE, which stays in the pause menu) opens MapOverlay, paused under the 'map' reason; it shows regions, water, roads, discovered markers and labels, the player arrow (or the building they are inside), the objective pin, lit beacons, stationary safe lights, and legend - never monsters, never undiscovered markers. SIGNPOSTS (solid 'signpost' props + direction toasts): homesteadEast (50,21), homesteadSouth (28,38), colonyJunction (69,39), townEast (96,53), crashSite (82,82). (2) Stations (`state.stations`; each grants only after hasRoomForOutputs passes): Greenhouse four beds at (3,4),(5,4),(9,4),(11,4) - plant the held seed (a CROP_DATA key, consumed), growth += 2 growth-days per ADVANCE_DAY (ignores season/water/weather), harvest 1 produce at the harvestGates night rule; Old Mill MILL_RECIPES: millstone (8,3) 2 Turnip -> 1 Lantern Oil, workbench (3,3) 1 Golden Squash + 1 Turnip -> 1 Diner Stew, grain cupboard (12,3) 2 Wick-Reed -> 2 Lantern Oil, sacks (2,6) 1 Raw Amber + 1 Sun-Flax -> 1 Amber Oil; Colony House hearth (12,5) once per day +40 stamina / +25 health (a distinct "already full" line); Clinic cot (10,2) once per day clears exhaustion, refills stamina, +25 health; Church ledger (11,3) cycles 7 CHURCH_LEAVES (the three beacon needs built from BEACON_RECIPES, shadow dust, the mill, the greenhouse + 5:30 bell, the fallen-tree loop); CabinOne cupboard (9,6) one-time cache 2 Lantern Oil + 3 Torches; CabinTwo bunk (8,2) sleeps and wakes at cabinTwoLanding (79,13) instead of the porch. (3) Crops & light: Wick-Reed seeds (O)966 (35g) / produce (O)967 (45g), CROP_DATA key 966 [1,1] all seasons, not edible; Ember-Beet seeds (O)968 (50g) / produce (O)969 (80g), CROP_DATA key 968 [1,1,1] all seasons, CONSUMABLES food +45 stamina / +10 health; Clara sells both seed packs and buys both harvests. Lit-field bonus: Overworld HoeDirt growing tonight (watered or needsWatering false) under a stationary repel light of OVERWORLD_KEY in the light registry (carried lantern excluded) gets one extra crop.newDay(DIRT_WATERED) after the ADVANCE_DAY dayUpdate pass (not when already mature one-shot). nextLead (Days 2-5, once the Day-1 beats are over and the run is not won) = the first unlit beacon's recipe line from BEACON_RECIPES, fed as the HUD hint and as the morning wake toast "Lead: ..." (day >= 2, unless a fail note spoke). (4) Balance: telegraphFor danger bands (tiles) blightCrawler 1.8, wispLure 2.9, hollowed 3.0, deepDweller 2.2, slime 1.6 -> 1 at contact easing to 0.5 at the edge; the monsters system tags EVERY live monster in the active location (Overworld or Mine) with threatTelegraph and paintMonsterArt draws a pulsing tick + floor ring at >= 0.5; the low-stamina toast fires below 20% of max stamina and re-arms only at >= 40% (or dawn/reset/load); mineTierOf: 1 = floors 1-5, 2 = 6-10, 3 = 11-14, null = 15 (finale) and out-of-range; crop sale profit/day = (produce price - seed price) / growDays: parsnip (35-20)/4 = 3.75, turnip (50-30)/4 = 5, golden squash (120-60)/5 = 12 (top cash crop), sun-flax (60-40)/3 = 6.67, amber (100-70)/4 = 7.5, wick-reed (45-35)/2 = 5 (fuel niche: 2 -> 2 oil), ember-beet (80-50)/3 = 10 (stamina niche), moon-bloom (150 catalog / 200 seed, night-harvest niche). Pacing: daylight 6:00-18:00 = 720 in-game minutes = 360 real seconds (night 18:00-2:00 = 240 s), walk 2.0625 tiles/s, run 5.156 tiles/s; verify-milestone9 pins the measured BFS distances (spawn -> porch 126 tiles, spawn -> streetlamp, porch -> streetlamp, streetlamp -> mineLanding, streetlamp -> oldMillLanding). (5) Living town: stops - Clara 540-630 at Greenhouse (7,5), Vance 570-630 at Clinic (7,5); commutes - half-open windows [705,735) noon (work -> errand) and [1050,1080) evening (errand -> indoor, arriving exactly at the 18:00 curfew, nothing walks after lock), routes between the landing tiles (forgeLanding 60,49; apothecaryLanding 85,49; dinerLanding 61,58; watchtowerLanding 85,58) and the errand tiles (gideon 67,53; clara 77,50; vance 72,48; marge 64,56), fractional position + rounded tilePoint while walking; 17:30 eve bell (CURFEW_EVE_MINUTE = 1050, curfewEveEdge) -> curfewBell cue + toast "The 5:30 bell — the town is closing up. Doors lock at six." (6) Save v7: `state.stations` (discovered, greenhouse 4 beds, clinicDay, colonyDay, churchReads, cabinCacheClaimed) + migrateV6ToV7 (stamps 7, fresh stations when absent; non-mutating, idempotent; the v5 -> v6 chain unchanged and gated explicitly by version).

**Why It Looks Like a Bug**
A reader sees a parchment overlay drawing coordinates from a pure table, station rules that live in `js/` while their toasts live in the shell, a save version 7 whose migration adds only a default bag, and numbers like 2x greenhouse growth, 35/45 and 50/80 seed/produce prices, a 9-tile discovery radius, 15-minute commute windows and a 17:30 bell. None is a magic constant of the port: every one is a Milestone-9 demo content choice, pinned in this entry and by verify-milestone9 so a refactor cannot retune them silently.

**JS Preservation Note**
Keep the map coordinates in `js/world/hollowMap.js` derived from `OVERWORLD_LANDMARKS` (never re-declared in the overlay or the world builder); keep the station rules pure in `js/world/hollowStations.js` (CROP_DATA passed in - `js/` never imports `games/`); keep every station grant behind `hasRoomForOutputs` and the greenhouse harvest behind `harvestBlockReason`; keep the carried lantern out of the lit-field bonus and apply it only to Overworld HoeDirt; keep the commute windows half-open and ending at the 18:00 curfew; keep Tab/Map guarded to live play and the overlay free of monsters; keep `BEACON_RECIPES` as the single source of the beacon need numbers (leads + church leaves read from it). If any of these numbers change, update this entry and verify-milestone9 together.

---

### Q-166: Overworld scenery trees and rocks are tool-breakable HollowProps, not ported Tree/StObject instances (demo content; saved in v8)

- **Phase:** Post-Milestone 9 fix (the axe and pickaxe work on the unified overworld's scenery trees and rocks)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - the source's maps hold real `StardewValley.TerrainFeatures.Tree` features and breakable `StardewValley.Object` stones; the ported `Axe` (Axe.cs L81-96) and `Pickaxe` (Pickaxe.cs L131-179) already duck-type those seams (`terrainFeatures` / `objects.isBreakableStone()` / `performToolAction`). The unified overworld's scenery lives in `HollowProp` (`games/harvest-hollow/world/hollowWorld.js`), which originally carried only collision and paint, so both tools fell through silently.
- **JS Port:** `games/harvest-hollow/world/hollowWorld.js` - `TREE_PROP_HEALTH` 10, `TREE_PROP_STUMP_HEALTH` 5, `ROCK_PROP_HEALTH` 4, `ROCK_PROP_STONE_ID` '846'; `HollowProp#performToolAction` (tree: Axe's object arm via non-null `type: 'Tree'`; mature-tree axe damage table - 1 / 1.25 / 1.67 / 2.5 / 5 at upgrade levels 0-4, else level+1 - 1-2 chip chunks per hit, the fall turns the prop into a 5-health stump and spawns 12(+1 pine) Wood resource debris + 5 `(O)92` Tree Sap, the stump's last hit spawns 5(+1) Wood + 2 sap and returns true so Axe removes the prop); `HollowProp#isBreakableStone`/`minutesUntilReady`/`itemId`/`performRemoveAction` (rock: Pickaxe's stone arm, `breakStone('846')` drops 1-3 `(O)390` Stone + an 8% `(O)382` Coal side-roll); `locked` on the Crash Site Fallen Tree and (while the highway is closed) the firebreak flanks so the roadblock cannot be chopped open; `addProp` and `stampZone` set `prop.location` to the overworld so the tool seams target the live location -> `games/harvest-hollow/game.js` (wires `createDebrisItem` + `onDebrisCollected` on every hollow location; `propTreeAt` + the `paintSwing` axe arm report the prop hit/fell/stump/fog messages and the `chop` cue rides Axe's `hitObject`/prop-tree result) -> `games/harvest-hollow/render/painters.js` (stump art, `shakeTimer` 40 ms jitter for props) -> `js/characters/Farmer.js` (`couldInventoryAcceptThisItemId` guards `typeof slot.maximumStackSize === 'function'`, because the port's `Tool` is a standalone class rather than an `Item` subclass and a held tool has no `maximumStackSize`). **Save v8 persistence:** `js/world/saveMigration.js` (`HOLLOW_SCENERY_SAVE_VERSION = 8`, `migrateV7ToV8` - pure, idempotent, stamps 8, gives an existing `locations.Overworld` block an empty `scenery: []`, never synthesizes an Overworld block for a migrated v5 save) -> `games/harvest-hollow/ruleset/serializer.js` (`SAVE_GAME_VERSION = 8`; explicit chain `< 6` / `< 7` / `< 8`; `locations.Overworld.scenery` written from `serializeSceneryChanges()` and reconciled on load by `applySceneryChanges()`) -> `games/harvest-hollow/world/hollowWorld.js` (`sceneryBaseline` captured at the end of `buildOverworld`; the `removeObjectAt` override tracks player removals of non-locked tree/rock props in `removedScenery`, guarded by `_applyingScenery` during loads).
- **Locked by Test:** `tests/verify-hollow-world.mjs` - "Q-166: scenery trees and rocks carry the axe/pickaxe seams; the Fallen Tree and closed firebreak are fog-bound" (prop surfaces, 10-hit fell -> 5-health stump -> removal, wood/sap debris, locked Fallen Tree + closed firebreak, open build and `applyHighwayState(true)` unlock). `tests/verify-engine.mjs` - "Overworld tool verbs: the axe fells a scenery tree to a stump, the pickaxe breaks a scenery rock, and the fog-bound Fallen Tree refuses" (real Space swings on the Homestead tree at (8,14) from (8,15) and rock at (27,2) from (27,3): messages, debris, 17+ Wood / 7 Tree Sap / Stone pickup, pickaxe-on-tree and axe-on-rock refusal, Fallen Tree fog message). `tests/verify-milestone9.mjs` - "save v8: migrateV7ToV8 is pure, idempotent, adds the scenery list to an Overworld block, and leaves the earlier steps at 6 and 7" and "save v8: chopped trees, stumps and broken rocks round-trip through the serializer; a v7 payload loads pristine" (damaged/stumped trees and damaged/removed rocks export as the 5-entry `scenery` list, round-trip onto a fresh world that had its own live removal reverted, re-export keeps the removals, a v7 payload without `scenery` resets the live overworld to pristine and re-exports `[]`).

**Observed C# Behavior**
Nothing maps to it - the unified overworld and `HollowProp` are demo content. The numbers mirror the ported mature `Tree` and stone tables where they exist: a mature tree has 10 health and takes the axe tier table (Tree.js L1177-1185; 1 at stone tier), fells into a 5-health stump (Tree.js L1495-1496) that scatters 12(+extra) Wood and 5 Tree Sap (Tree.js L526-539), and the stump chop scatters 5(+extra) Wood and 2 sap (Tree.js L1518-1577). Scenery rocks reuse the breakable-stone surface with `itemId: '846'` so `GameLocation.breakStone` takes its plain-stone case (1-3 Stone + 8% Coal) - the rock's 4 health is the demo's pick (4 stone-pickaxe hits at 1 damage each, like a small stone), not a `StObject` constructor-table row.

**Why It Looks Like a Bug**
A player swings the stone axe at a scenery tree or the pickaxe at a scenery rock and nothing happens, no message, no sound, no particles - because the ported tools only reach `terrainFeatures` (real `Tree`s) and `objects` entries carrying the breakable-stone / `performToolAction` seams, while the overworld's 619 trees and 71 rocks were plain `HollowProp`s in `objects`. A second bug surfaced once debris existed: `Farmer.couldInventoryAcceptThisItemId` called `slot.maximumStackSize()` on every non-null slot, and the starter tools (the port's `Tool` is not an `Item` subclass) have no such method - once the porch chest filled the tool slots, the throw aborted `Debris.updateChunks` for the whole location, so wood/stone chunks neither magnetised nor aged out. The guard in `js/characters/Farmer.js` fixes pickup for every location (farm, mine, overworld). A third gap was persistence: before save v8 the overworld layout was rebuilt pristine at boot, so chopped trees and broken rocks came back after a page reload - v8 records the non-default scenery so removals and stumps survive a reload and a load reverts in-session edits that the save does not carry.

**JS Preservation Note**
Keep the hit numbers in the `TREE_PROP_*` / `ROCK_PROP_*` exports and update this entry and both tests together if they change. Keep the fog-bound `locked` flag on the Fallen Tree and on the closed-world firebreak flanks - unlocking the flanks while the highway is closed lets the axe open a grass bypass around the Loop Warp mist (Milestone 8 Gate-2 blocker 3). Keep `prop.location` pointed at the overworld in `addProp` and `stampZone`; a legacy-layout location would receive the debris and removals instead. Save v8 (`locations.Overworld.scenery`) stores ONLY non-default scenery: damaged/stumped trees and damaged rocks (`removed: false`, `health`, `stump`) plus removed props (`removed: true`, with the baseline spec needed to re-add one); an untouched world saves `[]`; locked/fog-bound props and pristine trees/rocks are never listed. Keep `sceneryBaseline` (captured at the end of `buildOverworld`) as the load reconciliation source, and keep the `removeObjectAt` override restricted to non-locked tree/rock removals (the Fallen Tree and closed firebreak are owned by the highway state, not the player). A v6/v7 payload has no `scenery` list and must load a pristine overworld; a migrated v5 payload has no `locations.Overworld` block and must leave the live scenery alone. Bump `SAVE_GAME_VERSION` with `HOLLOW_SCENERY_SAVE_VERSION` and update this entry and verify-milestone9 together. The `Farmer.couldInventoryAcceptThisItemId` guard must stay until `Tool` actually inherits `Item`.

---

### Q-167: Stage C art pass - variable-cell sprite layout, autotiled sprite ground + animated water, foliage trees + farmer walk, building/interior tiles + furniture, animated monsters + townsfolk walks, and the flower/fence/log/bin sprite fixes (demo content; visual-only)

- **Phase:** Post-Milestone 9 Stage C art pass (all slices: sprite ground bake + foliage + farmer walk; autotile edges + animated water; building/interior tiles + furniture; animated monsters + townsfolk walks; Moon-Bloom/wildflower + fence/log/bin sprite fixes)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo art. The source draws its terrain/characters/trees from large art atlases with multi-frame animations; this slice keeps the Stage B sprite bundle contract (PNG sheets + one layout table + per-sheet fallback) and fills the three biggest procedural gaps (open-air ground, scenery trees, farmer motion) with generated pixel-art cells. No gameplay, collision, save or simulation state changes (the only data tweak is cosmetic: the harvestable Moon-Bloom prop now has its own kind so it draws a distinct bloom sprite, while the X-to-pick night-forage logic on the same tile is unchanged).
- **JS Port:** `games/harvest-hollow/ruleset/spriteLayout.js` - sheets gain `generated: true` and optional `cellW`/`cellH` grid cells plus per-cell `w`/`h` overrides (`spriteSheetSize`/`spriteFrame` honour both); `terrain.png` gains row 2 (`grassA/B/C`, `pathA/B`, `waterA`, `soilA/B`) and row 3 (`waterB/C`), seamless 16x16 ground cells; rows 0-1 untouched); new `foliage.png` (32x32 `tree0..2` + 16x16 `stump` in a 32x32 grid slot) and `farmer_walk.png` (4 rows = FACING 0..3 up/right/down/left, 4 columns = `[stepL, idle, stepR, idle]`); pure `farmerWalkFrame(facing, moving, walkPhase)` selector (idle/invalid phase -> column 1; moving maps walkPhase radians across 2*PI; invalid facing -> down). -> `scripts/generate-stageb-assets.mjs` - per-cell `w`/`h` clipping for `PixelCanvas.cell`/`outlineSilhouette`, Stage C painters (groundGrass/Path/Water/Soil, foliageTree 0-2, foliageStump, farmerWalkFigure with offline L/R mirroring), `generatedSheetNames()` skips `generated: false` sheets, `npm run assets` alias in package.json. -> `games/harvest-hollow/render/painters.js` - `paintPlayerArt` tries `farmerWalkFrame` at (x-8, y-16) with NO sine bob and the tool swing anchored at `y - 16`, then the Stage B `characters_npcs/farmer` cell with the old bob, then the procedural body; `paintProp` kind `'tree'` draws `foliage/tree0..2` at (x-8+jitter, y-16) (variant mod 3, shadow stays procedural) and `foliage/stump` at (x+jitter, y), falling back to the Q-166 procedural art. -> `games/harvest-hollow/world/hollowWorld.js` - `HollowLocation` stores `_atlases` (bakeTerrain(atlases) remembers it so bare rebakes from applyHighwayState/beacon flips keep the art); `bakeTerrain` shares a `drawGround(cell, x, y)` helper and draws terrain row-2 cells via `drawSpriteFrame` 1:1 in art px with `imageSmoothingEnabled = false` for GRASS (seeded tone -> grassA/B/C), PATH (pathA/B), WATER (waterA/B/C, three ripple phases), SOIL (soilA/B) and the grass under MIST (fog wash stays procedural), per-tile fallback to the Stage B procedural fills when the sheet/cell is missing; FLOOR/WALL/DOOR and `FarmWorld.renderTerrain` stay procedural. -> `games/harvest-hollow/game.js` - boot calls `loc.bakeTerrain(atlases)`. (`painters.js`/`hollowWorld.js` import the Node-safe sprite helpers only inside `games/harvest-hollow/`; `engine/` untouched; `js/npcs/NpcRoutine.js` gains only the travel-sign-aware `facing` field on `commuteAt`.) **Stage C slices 2-4:** `spriteLayout.js` adds `ground_edges.png` (12x4: 16-mask path/soil/water transition cells, blocks at cols 0-3/4-7/8-11, `GROUND_EDGE_BITS` 1 N / 2 E / 4 S / 8 W), `water_anim.png` (4 transparent ripple frames, `WATER_ANIM_FRAME_COUNT`), `terrain.png` row 4 (`floorA/B`, `wallInt`, `doorIn`, `wallExt`, `roofExt`, `doorExt`, `windowPane`; sheet is now 8x5 = 128x80), `interiors.png` (29 outlined 16x16 cells: bed, table, counter, cabinet, bench, pew, altar, stove, furnace, anvil, rack, press, planter, booth, jukebox, board, rope, window, millstone, sacks, ladder, waterwheel, signpost, lamp, flower, moonBloom, fence, log, bin), `monster_anim.png` (4 frames x 5 archetype rows: slime, blightCrawler, wispLure, hollowed, deepDweller; `monsterAnimFrame(archetype, timeSeconds)` at per-archetype fps 5/7/3/2.5/2.5, unknown archetype -> slime, non-finite time -> frame 0, negative wraps), `npc_walk.png` (16 cols = 4 NPCs x 4 frames, 4 rows = FACING order up/right/down/left; `npcWalkFrame(npcId, facing, moving, walkPhase)` with the same guards, unknown portrait -> null). -> `scripts/generate-stageb-assets.mjs` - groundEdge/grassFringe/waterShore/waterRipple, floorPlanks/wallInterior/wallExterior/roofShingles/doorCell/windowPaneCell, `interiorProp(g, kind)`, `paintMonsterFrame(g, archetype, frame)`, `villagerWalkFigure(g, pal, dir, frame)` with `NPC_WALK_PALETTES`; `FULL_BLEED` adds `ground_edges` + `water_anim`. -> `games/harvest-hollow/world/hollowWorld.js` - `bakeTerrain` computes neighbour masks for PATH/SOIL (border GRASS/MIST -> ground_edges grass lip) and WATER (border GRASS/MIST/PATH/SOIL/SAND -> `ground_edges/water<mask>` shoreline, else waterA/B/C) and records each sprite-drawn water tile `{ x, y, frame, offset: (tx*7 + ty*13) & 3 }` in `_waterTiles`; FLOOR draws floorA/B ((tx+ty)&1), indoor WALL wallInt, outdoor WALL roofExt on a footprint top row (`footprintAt(tx,ty)` -> `ty === fp.y0`) else wallExt, DOOR doorExt outdoors / doorIn indoors; after the tile loop it stamps `windowPane` over every `litWindows` rect tile that is WALL (24 windows, 2x2); `updateWaterAnimation(elapsedSeconds)` runs at 4 fps (`tick = floor(t * 4)`), redraws each water tile's baked base/shoreline frame then a transparent `water_anim` ripple frame with per-tile phase, returns false for same tick / missing sheet / no water / no canvas; the two Deep Woods clearings plant the harvestable Moon-Bloom as prop kind `moonBloom` and the framing tufts as `flower`. -> `games/harvest-hollow/game.js` - world draw layer calls `loc.updateWaterAnimation(eng.elapsedTime)` (engine clock frozen while paused); `bakeTerrain(atlases)` at boot; `parkTownsfolk` sets `actor.facingDirection = walk.facing`, `actor.isMoving = true`, `actor.walkPhase = minute * 3.5` while commuting and resets stationary actors to facing DOWN / idle; the monsters loop tags `monster.animTime = state.drift`. -> `js/npcs/NpcRoutine.js` `commuteAt` returns `facing` from the local route direction times the travel sign (noon d grows along the route, evening d shrinks). -> `games/harvest-hollow/render/painters.js` - `paintProp` tries `spriteFrame('interiors', prop.kind)` first for every kind (draws at x+jitter, y and returns; existing branches stay as fallback, so fence/log/bin/flower/moonBloom/window/table/... all draw sprites); `paintMonsterArt` tries `monsterAnimFrame(archetype, (animTime ?? 0) + pos.x*0.01 + pos.y*0.013)` then the Stage B `monsters_items` cell then procedural (health bar + telegraph shared); `paintNpcArt` tries `npcWalkFrame(portrait, facingDirection, isMoving, walkPhase)` then the Stage B portrait cell then procedural.
- **Locked by Test:** `tests/verify-stagec.mjs` - (1) layout: 11 sheets, generated flags, grid/per-cell sizes, bounds + pairwise AABB non-overlap, exact frames for terrain ground/building rows, ground_edges masks, water_anim, interiors cells, monster_anim, npc_walk, foliage and farmer_walk, committed PNG IHDR dims, `generatedSheetNames()`; (2) `farmerWalkFrame` mapping, wrap, invalid facing/phase fallbacks; (3) ground bake with stub atlases + mock 2D context: row-2/3 draws, smoothing off, arg-less rebake retains atlases, null sheet falls back to procedural fills, Node no-DOM no-op still remembers `_atlases`; (4) `paintProp` tree variants/stump anchor + shake jitter + null sheet procedural fallback; (5) `paintPlayerArt` idle/walk cells across directions, no bob on sprite frames, tool-swing rects, Stage B farmer-cell fallback with bob, procedural body with null bundle; (6) autotile masks for a path strip, a lone soil tile and a 2-tile pond + `updateWaterAnimation` tick/phase/base-redraw/no-op branches; (7) building/interior tile cells, footprint roof row, litWindows `windowPane` stamp + non-wall ignore, furniture sprite cells + procedural fallback, tree staying on foliage; (8) `monsterAnimFrame`/`npcWalkFrame` mapping + guards, stub-atlas monster/npc draw branches + Stage B/procedural fallbacks, `commuteAt` facing across noon/evening legs. `tests/verify-milestone6.mjs` updated where the pins intentionally expanded (Stage B four sheets stay; per-cell width/height from the layout).

**Observed C# Behavior**
Nothing maps to it - Stage C is demo presentation art. Where the ported source has an analogue, the shapes match: a 16-px art grid staying crisp at pixelZoom 4; a 4-frame directional walk cycle; stumps drawn smaller than full trees; trees anchored at their trunk base so Y-sorting keeps the farmer in front when south of a tree. The ground tiles use the procedural `COLORS.grass` / `path` / `water` / `soil` tones (harmonised at the edges, no per-tile dark border) so the sprite ground keeps the Stage B/A palette and reads under the night multiply pass. Autotile edges follow the usual 4-bit N/E/S/W mask convention; the water ripple overlay sits on top of a redrawn baked shoreline cell so animated water never erases the pond edge; interior/exterior tiles mirror the old procedural banding (floorboards, panelled walls, clapboard facade, roof top row, door, window); townsfolk and monsters reuse the Stage B 16x16 anchors and palettes with 4-frame loops.

**Why It Looks Like a Bug**
A reader sees `SPRITE_SHEETS` no longer purely 16x16 (32x32 foliage cells with a 16x16 stump override), `spriteFrame` reading `cellW`/`cellH`/`w`/`h` instead of the constant `SPRITE_FRAME`, a `farmerWalkFrame` helper living in a data-only layout module, terrain row 0 still painted-but-unconsumed while rows 2-3 are the bake's source, a player who stops walking snapping between the walk sheet's idle column and the Stage B `farmer` cell only when the walk sheet failed to load, and `bakeTerrain(atlases)` storing state on the location. These are all intentional: the Stage B 4 sheets and every existing cell stay byte-for-byte intact (rows appended, coordinates unchanged), the walk/monster selectors are pure and guarded, and the per-tile fallbacks keep Node/tests and a failed sheet load pixel-identical to Stage B. Likewise a fence post / wooden bin / fallen log / wildflower falling through to `paintProp`'s generic last-resort branch (the old green square with two yellow dots) is what the sprite cells for `fence`, `bin`, `log`, `flower` and `moonBloom` replaced; the harvestable Moon-Bloom is drawn as the pale silver bloom while the decorative tufts are golden wildflowers, so the one interactable tile per clearing is visually distinct.

**JS Preservation Note**
Keep the Stage B four sheets and every existing cell coordinate unchanged (append rows/cells; never renumber); keep `generated: true` on generator-owned sheets - flip a sheet to `generated: false` only when a hand-authored PNG replaces it 1-for-1, since a re-run of `npm run assets` skips non-generated sheets. Keep the foliage anchor at dx = -8, dy = -16 art px (trunk base on the tile bottom; collision box and `sortDepth` unchanged) and the stump 16x16 at (0, 0). Keep `farmerWalkFrame` pure and NaN/out-of-range-safe in `games/harvest-hollow/` (never imported from `js/`/`engine/`), keep the sprite walk frames free of the old sine bob, and keep the fallback chain walk sheet -> Stage B farmer cell -> procedural body (and the terrain bake's per-tile procedural fallback + `_atlases` persistence). Keep the ground_edges mask bit order (1 N / 2 E / 4 S / 8 W) and `updateWaterAnimation`'s base-frame-then-ripple order plus its 4 fps tick and per-tile offset; keep the interior/exterior tile selection (`isOutdoors`, footprint top row -> roofExt, `windowPane` only over WALL tiles at litWindows rects); keep `interiors/` as `paintProp`'s first attempt with the procedural branches as fallback; keep the actor fallback chains (monster_anim -> monsters_items -> procedural; npc_walk -> characters_npcs -> procedural) and `commuteAt`'s travel-sign-aware `facing`; keep the Moon-Bloom prop kind split cosmetic (interactable stays at (x0+1,y0+1), X after dark, once per day, `(O)959`). Deferred: FarmWorld terrain/trees/crops, animated water outside the terrain cache, and hand-authored Aseprite sheets. If any of these numbers/anchors change, update this entry, verify-stagec.mjs and verify-milestone6.mjs together.

---

### Q-168: Farmhouse Cozy Pass - 11x8 room, multi-tile HollowProp footprints and decal rug, interior_big furniture cells, and the load-time arrival fallback for resized interiors (demo content; visual-only + layout)

- **Phase:** Post-Milestone 9 Stage C follow-up (Farmhouse interior cozy pass; first interior multi-tile furniture pass)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo layout & art. The source farmhouse is a compact map whose furniture is drawn from multi-tile sprites with matching collision rectangles; this pass brings the demo Farmhouse closer to that density (11x8 instead of 14x10; 2x2 bed/table, 2x1 counter/window, 3x2 rug decal) without touching gameplay, stations or the save format.
- **JS Port:** `games/harvest-hollow/world/hollowWorld.js` - `HollowProp` gains `w`/`h` (tile footprint; `getBoundingBox()` = w*64 x h*64, `sortDepth` sorts from the bottom row) and `decal` (rug: non-solid, `sortDepth = -1e6 + ty*64` so actors always draw over it); `HollowLocation.footprintObjects` (a tile->prop index filled by `addProp` for non-decal props with w>1||h>1, cleared by `removeObjectAt`, consulted by the `_testObjectAt` override that repeats the base passability/box/collideWith/passableTiles gate on every covered tile, and by `isWalkableTile`); `buildInterior` stores `entryTile = { x: doorX, y: height - 3 }` and registers a message prop's interactable on EVERY footprint tile (so the bed/table/window/counter work from whichever side is approached); the Farmhouse is now 11x8, doorX 5, seed unchanged, with 15 props: 2x2 bed (1,1), nightstand (3,1), chest (1,3), 3x2 rug decal (2,3), 2x1 window (4,1), wall pictures (2,0)/(7,0), 2x1 counter (6,1), stove (8,1), cabinet (9,1), 2x2 table (6,3), chairs (8,3)/(6,5), coatRack (2,6), plantPot (9,5); the Homestead farmhouse door warp target moves from Farmhouse (7,7) to (5,5) (legacy tile (24,10) -> overworld (28,12)). -> `games/harvest-hollow/ruleset/spriteLayout.js` - `interiors.png` grows to 8x5 (128x80, 34 cells) with `nightstand`, `chair`, `plantPot` (row 3 cols 5-7) and `coatRack`, `picture` (row 4 cols 0-1); new `interior_big.png` (3x2 grid of 48x32 cells = 144x64: `bedBig` 32x32, `tableBig` 32x32, `windowWide` 32x16, `rug` 48x32, `counterWide` 32x16). -> `scripts/generate-stageb-assets.mjs` - `interiorProp` cases for the five new small cells and `bigInteriorProp(g, kind)` for the multi-tile furniture. -> `games/harvest-hollow/render/painters.js` - `interiorPropCell(prop)` selects by kind + footprint (2x2 bed -> bedBig, 2x2 table -> tableBig, w>=2 counter -> counterWide, w>=2 window -> windowWide, rug -> rug, else kind); `paintProp` tries `interiors/<cell>` then `interior_big/<cell>` before its procedural branches (a missing bundle keeps the 1-tile procedural fallback). -> `games/harvest-hollow/ruleset/serializer.js` - the warp block's load-time arrival guard: if the saved location has an `entryTile` and the saved tile fails `isWalkableTile` (out of bounds, wall, or under new furniture), the farmer lands on `entryTile` and the stale sub-tile x/y is dropped (valid tiles keep their saved coordinates and pixels).
- **Locked by Test:** `tests/verify-stagec.mjs` - "Q-168 Farmhouse cozy pass: 11x8 room, multi-tile footprints, decal rug, furniture sprites and save arrival fallback": room geometry + `entryTile` (5,5) + door warps (overworld door (28,12) -> (5,5) facing up; exit on (5,7)), 2x2 bed / 2x2 table / 2x1 counter block every covered tile while the 2x1 window is passable, rug decal depth < 0 + walkable, wall pictures on row 0, BFS reachability from (5,5) to the exit and beside every furnished prop, sprite-frame selection from `interior_big` / `interiors` + null-bundle fallback, serializer fallback for an out-of-bounds legacy tile, a bed-covered tile, and a still-walkable tile. `tests/verify-engine.mjs` safety/warp pins updated to Farmhouse (5,5).

**Observed C# Behavior**
Nothing maps to it - this is a demo interior pass. Where the source has an analogue the shapes match: furniture sprites span their collision rectangle, a rug is floor dressing the farmer walks over, big furniture sorts from its bottom edge, and a room's door lands the farmer two tiles north of the exit.

**Why It Looks Like a Bug**
A reader sees a multi-tile prop stored in the objects map once (under its anchor tile) yet blocking every covered tile, `sortDepth` reading `ty + h - 1`, a prop with a negative sort depth, one message written into several interactable tiles, and the serializer silently rewriting a loaded Farmhouse tile to (5,5). All intentional: `footprintObjects` keeps the objects map single-entry for rendering while collision and `isWalkableTile` cover the whole footprint, the rug must draw under actors (negative depth) and stay non-solid, duplicated interactables let the bed/window/counter be used from any side, and the arrival guard keeps pre-11x8 Farmhouse saves from loading inside a wall/out of bounds or under the new bed.

**JS Preservation Note**
Keep `footprintObjects` registered in `addProp` and cleared in `removeObjectAt`, and keep the `_testObjectAt` override in the same passability -> bounding box -> `collideWith` -> `passableTiles` order as `GameLocation._testObjectAt`. Keep multi-tile props in `objects` under the anchor only (the renderer draws them once) and the rug decal non-solid with negative `sortDepth`. Keep `entryTile` on every `buildInterior` room and the serializer's `isWalkableTile` fallback whenever a room is resized or refurnished. Keep the big cells in `interior_big.png` (per-cell `w`/`h` on the 48x32 grid) with selection in `interiorPropCell`, and never renumber existing `interiors.png` cells. If the Farmhouse layout/footprints change, update this entry and verify-stagec together. Other interiors still use single-tile furniture - apply the same kit there next.

### Q-169: Interior Cozy Pass - the Farmhouse furniture kit across the other eleven interiors (compact rooms, multi-tile signature pieces, 13 new interior_big cells, re-pinned station approaches) (demo content; visual-only + layout)

- **Phase:** Post-Milestone 9 Stage C follow-up (Interior Cozy Pass; second multi-tile interior furniture pass, after Q-168's Farmhouse)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo layout & art. Like Q-168, the source's enterable buildings are denser tile maps whose furniture is drawn from multi-tile sprites with matching collision rectangles; this pass brings the other eleven interiors to the same density with their own signature pieces without touching station rules, save format, or the M9 station tiles.
- **JS Port:** `games/harvest-hollow/world/hollowWorld.js` - the eleven remaining interiors are compacted/re-zoned: Forge 12x9 doorX 6 (furnace 2x2, anvil 2x1, rack 2x1, counter 2x1, window, rug); Apothecary 12x9 doorX 6 (press 2x2, counter, window, planters); Diner 14x10 doorX 7 (counter 3x1, two 2x2 booths, 2x2 table, jukebox, board, rug); Watchtower 11x9 doorX 5 (2x2 map table, bench 2x1, rack 2x1, rope, rug); Clinic 13x9 doorX 6 (2x2 bedClinic at (10,2), counter, waiting bench, medicine cabinet, planter, rug); Church 14x10 doorX 7 (3x1 altar at (5,2), 2x1 stained window variant 1 at (6,1), 16 pews, side table at (11,3), rug); ColonyHouse 15x10 doorX 7 (2x2 hearth at (12,5), two 2x2 bunks at (10,1)/(12,1), 2x2 table, bench 2x1, counter, cupboard, rug, coat rack); Greenhouse 14x10 doorX 7 (8 planters incl. the 4 station beds on row 4, 2x2 potting table at (2,7), cupboard, rug); CabinOne/CabinTwo 12x9 doorX 6 (2x2 beds at (1,1)/(8,2), 2x2 tables, stoves, cabinets at the cabinCache/cabinOutpost station tiles, rugs); OldMill 14x10 doorX 7 (2x2 millstone at (8,3), two 2x2 tables at (3,3)/(10,7), 2x1 sacks at (2,6), cabinet at (12,3), ladder, rug). Each Overworld door warp target is re-pinned to `(doorX, height - 3)`, matching `buildInterior`'s `entryTile` and the serializer arrival fallback. Station anchors stay on their documented prop tiles/messages: Clinic's 2x2 cot at (10,2) is now grabbed from (9,2) (west) and CabinTwo's 2x2 bunk at (8,2) from (7,2) (west); all other station approaches keep a reachable neighbour (Greenhouse row 4 from row 5, Old Mill millstone from (7,3), Colony House hearth from (11,5), Church ledger from (11,4), CabinOne cupboard from (8,6)). -> `games/harvest-hollow/ruleset/spriteLayout.js` - `interior_big.png` grows from 3x2 (144x64) to 3x6 (144x192) adding 13 cells: row 1 `windowChapel` (32x16); row 2 `furnaceBig`, `pressBig`, `hearthBig` (32x32); row 3 `millstoneBig`, `boothBig`, `bedClinic` (32x32); row 4 `counterLong` (48x16), `altarBig` (48x16), `sacksWide` (32x16); row 5 `anvilWide`, `rackWide`, `benchWide` (32x16). -> `scripts/generate-stageb-assets.mjs` - `bigInteriorProp(g, kind)` cases for the 13 new cells (and `FRAME_PAINTERS` entries). -> `games/harvest-hollow/render/painters.js` - `interiorPropCell(prop)` routes by kind + footprint: counter w>=3 -> counterLong else w>=2 -> counterWide; window w>=2 with variant 1 -> windowChapel else windowWide; 2x2 stove -> hearthBig; 2x2 furnace -> furnaceBig; w>=2 anvil -> anvilWide; w>=2 rack -> rackWide; 2x2 press -> pressBig; 2x2 booth -> boothBig; w>=3 altar -> altarBig; w>=2 millstone -> millstoneBig; w>=2 sacks -> sacksWide; w>=2 bench -> benchWide; bedClinic -> bedClinic; rug -> rug; everything else keeps its `interiors` cell name. The bed procedural branch also covers `bedClinic` so a null atlas bundle still paints a stub.
- **Locked by Test:** `tests/verify-stagec.mjs` - "Q-169 Interior Cozy Pass: the other eleven interiors use the kit, keep stations reachable and handle shrunk save tiles": room dimensions/doorX/entryTile + Overworld door warp target (x, y, facing up) for all eleven; every prop fits the floor ring, solid prop footprints block collision and `isWalkableTile` on every covered tile, pinned signature footprints, a rug decal in every room; BFS from the entry tile reaches the exit door, every walkable floor tile and an adjacent tile for every prop; every one of the 13 station anchors keeps its prop-tile interactable and is pinned with a reachable adjacent approach tile (and no unpublished station exists); every townsfolk work/indoor anchor inside these rooms stays walkable (Diner Marge's (6,4)/(8,5) stays clear); the 13 new `interior_big` cells are pinned by `spriteFrame` and by `paintProp` selection, plus the null-atlas procedural fallback for all 13 kinds; serializer arrival fallback snaps legacy out-of-bounds tiles in Forge/ColonyHouse/OldMill to each room's `entryTile` while a still-walkable Diner tile keeps its saved tile + sub-tile pixels. `tests/verify-engine.mjs` updated for the Q-169 pins: Diner arrival (8,9) -> (7,7) in the enter/exit loop test, Clinic cot approached from (9,2) facing right, CabinTwo bunk approached from (7,2) facing right. `tests/verify-milestone9.mjs` station-anchor pins are unchanged and still pass.

**Observed C# Behavior**
Nothing maps to it - this is a demo interior pass. Where the source has an analogue the shapes match: multi-tile furniture blocks its whole sprite rectangle, rugs are floor dressing actors walk over, each signature piece (furnace, press, booth, altar, hearth, millstone, cot) spans its tiles, and every room's door lands the farmer two tiles north of the exit.

**Why It Looks Like a Bug**
A reader sees thirteen more `interior_big` cells selected by magic footprint thresholds in `interiorPropCell` (counter width 3 -> counterLong, window variant 1 -> windowChapel), the Clinic cot and CabinTwo bunk now blocking the tiles the old one-tile props left open, and the Overworld door warps pointing at new interior coordinates for rooms that shrank. All intentional: the kit is footprint-driven so one prop kind renders as a wide or long variant without new prop kinds, the station anchors stayed on the documented prop tiles while their grabbable approach moved one tile west, and each resized room's door warp + `entryTile` + serializer fallback moved together so old saves land safely.

**JS Preservation Note**
Keep the station anchor tiles and `station()` calls unchanged: Clinic (10,2), CabinTwo (8,2), Greenhouse row-4 x=3,5,9,11, Old Mill (8,3)/(3,3)/(12,3)/(2,6), Colony House (12,5), Church (11,3), CabinOne (9,6). The station test requires each station tile to stay the prop's anchor tile in the objects map; if a station prop grows, keep its anchor put and verify a reachable adjacent approach tile (BFS, not straight-line distance). Keep townsfolk work/indoor anchors (Marge Diner (6,4)/(8,5), Gideon Forge (6,3)/(7,5), Clara Apothecary (5,4)/(7,5), Vance Watchtower (7,5)/(6,5)) on walkable floor whenever a room is refurnished. Keep the `interiorPropCell` footprint routing in sync with `spriteLayout.js` / the generator, never renumber existing `interiors`/`interior_big` cells, and re-pin the Overworld door warp target and verify-stagec whenever a room size or `doorX` changes.

### Q-170: Exterior building facades - per-style roofs, cladding, custom doors, framed windows, pixel signs and silhouette details painted into the baked Overworld terrain (demo art; visual-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (Exterior building pass; after Q-168/Q-169's interior passes)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo layout & art. Where the source has an analogue the shapes match: buildings read from their roof plane, facade and door rather than as one flat wall texture, doors sit on the street-facing footprint edge, and windows light individually at night. Footprints, collision, door tiles, warps and `litWindows` are unchanged.
- **JS Port:** `games/harvest-hollow/render/buildingArt.js` - new pure pixel-art facade painter (`paintBuildingExterior(ctx, fp, litWindows)`, `hasBuildingStyle(style)`, `BUILDING_STYLE_NAMES`), using only `ctx.fillRect` at ART_TILE (16 px) resolution and a hand-drawn 5x7 bitmap font for signs, so it is Node-safe, deterministic and needs no new atlas sheet. Twelve styles in the `STYLES` table: `farmhouse` (terracotta shingle roof + chimney + round attic window, cream clapboard, green shutters + flower boxes, heart plaque, shingled porch awning, wall lantern), `forge` (charcoal slate roof + glowing stone forge chimney with soot, stone facade, furnace-glow iron windows, iron-strapped oak door, FORGE sign), `apothecary` (moss-green shingle roof + brick chimney + louvered cupola, cream plaster with dark-green timber framing + ivy, sage door, herb window boxes, HERBS sign + leaf sprigs + painted herb pots), `diner` (north-facing: retro teal standing-seam metal roof + rooftop coffee-cup menu board and vents, cream/turquoise/chrome facade with red-cream checker band, glass door, booth-and-blinds shop windows, DINER sign, projecting red/cream striped marquee over the top-row door), `watchtower` (north-facing: navy slate roof strip with a glowing watch-lantern cupola, stone facade, ironbound arched door, leaded-lattice windows, WATCH sign, flanking lanterns), `clinic` (teal metal roof + skylight + vent, clean white clapboard with teal trim, aqua glass door, bright cross-decal windows with herb boxes, CLINIC + red cross sign, feverfew tufts), `church` (slate roof with a central pointed steeple, gold cross, louvered belfry, whitewashed stone facade, stone buttresses + cross plaque, arched oak double door, jewel-tone stained-glass lancets), `colony` (slate-green roof with two chimneys and a central cream gable dormer, two-storey facade: cream timber-framed plaster upper + stone lower with string course, lower decorative windows, pedimented portico with two columns + medallion + lanterns, green double doors, shuttered upper windows + flower boxes, ivy + flower borders), `greenhouse` (glass pane roof + vent cupola + brass pennant finial, glass-pane walls with pots/leaves and a brick plinth, glass door, leafy glasshouse windows, sprout sign, painted pots/vines), `cabin1` / `cabin2` (log walls with log ends, stone/brick chimney, cedar vs slate roofs, rough Z-braced doors with wreath/horseshoe, green vs red shutters, firewood stacks, plaque), `mill` (weathered shake roof with moss streaks, lucam loft dormer, sack-hoist beam + pulley + rope, plank walls with belt beam, flour dust, barn double door, dusty pane windows, MILL sign, painted millstone wheel + flour sacks). Geometry: south-face buildings (door on the bottom row) paint a 2-tile roof across the top rows with the facade under it and the door on the bottom row; north-face buildings (Diner/Watchtower, door on the top row) paint the facade at the top and a 2-tile roof strip at the bottom; every `litWindows` rect inside a footprint becomes one framed window unit so the night amber punch still lands on panes. -> `games/harvest-hollow/world/hollowWorld.js` - `building(x0,y0,x1,y1,doorX,doorY,style=null)` stores an optional `style` on the footprint (copied by `stampZone` when the legacy layouts are translated onto the Overworld); the twelve calls are tagged `farmhouse`, `forge`, `apothecary`, `diner`, `watchtower`, `clinic`, `church`, `cabin1`, `cabin2`, `colony`, `greenhouse`, `mill`; `bakeTerrain` skips the flat `roofExt`/`wallExt`/`doorExt` tile cells for styled footprint tiles, calls `paintBuildingExterior` per styled footprint after the tile pass, and the legacy `windowPane` stamp skips styled footprints (unstyled footprints keep the Stage C tile behaviour and tests).
- **Locked by Test:** `tests/verify-stagec.mjs` - "Q-170 exterior facades: every overworld building has a styled facade, baked tiles hand off to buildingArt, and unstyled footprints keep the old tiles": all 12 Overworld footprints carry a known style, 2 litWindows each inside the footprint, expected style list; `paintBuildingExterior` returns geometry metadata (south-facing roof at top, north-facing Diner/Watchtower roof at bottom), deterministic rect lists, and distinct paint signatures per style; a styled `HollowLocation.bakeTerrain` renders zero `terrain` wall/roof/door/windowPane sprite draws for its footprint while its rect calls cover the footprint and draw a window where the litWindow rect is; a null-atlas bake still paints the styled facade procedurally; an unstyled control footprint still emits the legacy roofExt/wallExt/doorExt/windowPane tile sprite draws; the existing Stage C buildings check keeps pinning the unstyled fallback tiles. `tests/verify-hollow-world.mjs` footprint/door/topology pins are unchanged.
- **Observed C# Behavior**
Nothing maps to it - this is a demo exterior art pass. The visual contract stays tile-shaped: each roof occupies the top two tile rows of a south-facing footprint (or the bottom two of a north-facing one), every window sits inside its existing `litWindows` rect, and the door stays on its existing DOOR tile.

**Why It Looks Like a Bug**
A reader sees a building's WALL tiles painting no roofExt/wallExt sprite at all, a separate painter drawing hundreds of 1-px fillRects into the terrain canvas after the tile loop, and signs spelling DINER/FORGE/HERBS/CLINIC/WATCH/MILL from a hand-coded bitmap font. All intentional: the styled buildings replace the flat tile paint wholesale, the terrain canvas is baked once at ART resolution before scaling, and the bitmap font keeps signs crisp and identical headless with no canvas text dependency.

**JS Preservation Note**
Keep exterior footprints styled only through the optional `style` field on `building()` / `loc.footprints`; collision, perimeter tiles, the DOOR tile, warps and `litWindows` stay untouched. Keep `paintBuildingExterior` fillRect-only (no DOM/canvas text APIs) so `bakeTerrain` stays Node-safe and works with null atlases. When adding a style, add it to `STYLES`, tag the `building()` call, and extend the Q-170 verify-stagec check; keep the unstyled footprint path intact for tests and the legacy `windowPane` stamp. If a footprint changes size or door side, re-check the roof/facade split and sign placement.

### Q-171: Night fog - world-space drifting fog banks, creeping screen-edge veils and cool haze bands that roll in as darkness falls, outdoors only (demo art; visual-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (night atmosphere pass; after Q-170's exterior facades)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo weather/atmosphere. The source's outdoor dark is a screen multiply and rain/snow are screen-space passes; this layer adds the demo's signature From-style night fog between the light and ui buffers without touching simulation state.
- **JS Port:** `games/harvest-hollow/render/NightFogLayer.js` - new deps-injected draw layer (`createNightFogLayer({ session, world, state, camera, isDarkLocation })`, `fogDensityAt(minute)`, `fogBankField({ pixelWidth, pixelHeight, drift, spacingTiles })`, `FOG_BANK_SPACING_TILES = 12`). Density follows the clock's darkness curve: 0 through the day, ramping linearly with `darknessAt(minute) / NIGHT_DARKNESS` from the 18:00 curfew to full at the 19:30 nightfall and held at 1 through the night (so the fog arrives with the dusk, not only after nightfall). Draws to the `fog` buffer (source-over, between the light multiply and the ui) in logical coordinates: (1) four cool dark-blue horizontal haze bands drifting on `state.drift`; (2) four pale fog veils creeping in from the screen edges (top/bottom/left/right linear gradients); (3) deterministic world-space fog banks on a 12 x 9 tile grid whose positions wrap around the location's pixel bounds, drift slowly on the wind (`state.drift`) with sway/bob and wrap, each drawn as a flattened radial-gradient main lobe plus an offset second lobe, culled to the viewport via `camera.worldToLogical`. Outdoor-only and shelter-rule safe: returns early unless `isDarkLocation(key)` is false and `loc.isOutdoors === true` (the FarmWorld and Overworld draw fog; interiors and the Mine/shafts never do). `state.drift` freezes with the engine, so a pause or sleeping night holds the fog still. -> `games/harvest-hollow/game.js` - the inline Milestone 2 `fog` draw layer is replaced by `engine.addDrawLayer(createNightFogLayer({ session, world, state, camera, isDarkLocation }), 25)`; the existing nightfall toast already says "the dark rolls in, and the fog with it".
- **Locked by Test:** `tests/verify-stagec.mjs` - "Q-171 night fog: density ramps with darkness, banks drift in world space, and the layer draws outdoors only": `fogDensityAt` is 0 at dawn/amber/curfew edge, ~0.5 at 18:45, 1 at nightfall and deep night; `fogBankField` is deterministic, returns one bank per 12 x 9 tile grid cell in bounds (110 for the 120 x 96 overworld) with radius/alpha in range, drifts when `drift` changes and returns [] for empty bounds; with a recording mock context the layer draws nothing at noon, draws both radial fog lobes and linear haze/veil gradients at 18:45 and at night, draws denser radial fog at night than at dusk, is deterministic at fixed drift, changes its draw ops when drift changes, draws nothing in an interior or a dark Mine location at night, and still draws on the outdoor farm. `tests/verify-milestone8.mjs` light culling and `verify-engine` layer pins are unchanged.
- **Observed C# Behavior**
Nothing maps to it - this is a demo night-atmosphere pass. It layers over the existing darkness multiply, lantern glow and lit-window punch-outs without changing any of their numbers.

**Why It Looks Like a Bug**
A reader sees the fog grid wrapping each bank to the opposite map edge, an outdoor-only guard written as `loc.isOutdoors !== true` (stricter than the old `=== false`, so the Mine lobby and shafts also stay clear), and a `fogDensityAt` that starts at the curfew bell instead of nightfall. All intentional: wrapping keeps a steady bank supply around the whole 120 x 96 map without storing state, the outdoor flag is the shelter rule's single source of truth, and the fog is meant to roll in through dusk alongside the dark ramp.

**JS Preservation Note**
Keep `NightFogLayer.js` free of simulation state and DOM/canvas dependencies beyond the 2D context it is handed (it must stay Node-safe with the mock context). Keep the `fog` target at order 25 so fog composites after the light multiply and before the ui/HUD and title layers. Keep `state.drift` as the only time source so pausing/sleeping freezes the fog; do not switch to wall-clock time. Keep `fogDensityAt` tied to `darknessAt / NIGHT_DARKNESS` and the outdoor + `isDarkLocation` gates intact when tuning alpha, grid spacing or bank radii; update this entry and the Q-171 verify-stagec check together if the field shape or density curve changes.

### Q-172: The Wailer - the midnight outdoor stalker (slow, hard to kill, screams; wail wind-up burst + absolute-light-only standoff) (demo content; runtime-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (new Hollow monster; after Q-170/Q-171)
- **Category:** Demo Simplification
- **C# Source:** none - the Wailer is original demo content (Q-147 family); no archetype or wail mechanic exists in `Source Code/`.
- **JS Port:** `js/characters/Wailer.js` - archetype `'wailer'`: **160 HP, 26 contact damage, 0.78x walk (speed 1 + added 0.56 = 1.56), 0.6x knockback**, drop table **3 Shadow Dust (100%) + 1 Moon-Bloom (50%)**, exports `WAILER_SCREAM_COOLDOWN_MS = 12000`, `WAILER_FIRST_SCREAM_MS = 5000`, `WAILER_WAIL_RANGE_TILES = 7`, `WAILER_WAIL_WINDUP_MS = 1300`, `WAILER_WAIL_RADIUS_TILES = 5`, `WAILER_WAIL_DAMAGE = 14`, `WAILER_WAIL_STAMINA_DRAIN = 15`; instance fields `wailing`/`wailPulse` drive the painter's scream rings. Not warded-immune: Rusty 20 hits, Steel 9, Warded 6. -> `js/monsters/monsterAI.js` `tickWailer`: always stalks the player (same dominant-axis stepToward/movePosition as the others); probes the next tile with `getSafetyStateExcluding` and is stopped ONLY by tier `absolute` (porch / streetlamp / beacon) — hard Ward Posts, torches and the lantern do not hold it. Scream timer (first at 5 s, then 12 s cooldown): when ready within 7 tiles it halts, faces the player and winds up 1.3 s (`wailerWindup` event, `monster.wailing = true`, `wailPulse` grows), then emits `wailerWailed` and resets; beyond 7 tiles it emits an ambient `wailerScream` and keeps stalking. Existing stun skips the tick and freezes the wind-up. -> `js/monsters/monsterData.js` `TELEGRAPH_RANGE_TILES.wailer = 4.0`. -> `js/monsters/nightSpawnPlan.js` `wailerSpawnAt({ minute, daysPlayed, day1IntroDone, beacons, isOutdoors, isMine, alreadySpawnedTonight })`: due only when minute is in [MIDNIGHT_MINUTE, DAY_END_MINUTE), daysPlayed >= 2, day1IntroDone, Beacon #3 unlit, outdoors, not mine, not already spawned tonight (Night 1 rail and Beacon #3 unchanged). -> `games/harvest-hollow/game.js`: `spawnMidnightWailer` draws one Wailer per night into the active outdoor location at an in-bounds, unlit, clear tile 12-22 tiles from the farmer (seeded `world.game1Random`, 40 attempts), tags `outdoorRaid = true` so `despawnNightThreats` clears it at dawn/KeyR/load, sets runtime `state.wailerSpawnedTonight` (reset in despawnNightThreats, never serialized) and plays `wailerScream`. `handleMonsterEvent`: `wailerScream` -> distance-attenuated `audio.cue('wailerScream', { volume })`; `wailerWindup` -> `wailerWindup` cue + camera shake + particles; `wailerWailed` -> `wailerBurst` cue + big shake/particles; if the farmer is within 5 tiles, cover is evaluated BEFORE snuffing (tier `hard`/`absolute` blocks the burst with a toast; otherwise `player.takeDamage(14)` respecting i-frames and `drainStamina(15)` only when the hit lands, clamped at 0, never exhaustion/pass-out); all placed `torch` lights within 5 tiles are removed via `removeLight` (statics, wards and the carried lantern untouched; torches are registry-only per Q-149). Killing the Wailer clears `wailing`/`wailPulse`; `KILL_BURST_COLORS.wailer = COLORS.wailerBody`. Camera/audio feedback only; no save format bump.
- **Locked by Test:** `tests/verify-monsters.mjs` - Wailer stats/drops/speed/knockback constants; `tickWailer` chase/absolute-light halt/wind-up/wail burst/cooldown/ambient scream/stun; `wailerSpawnAt` boundary rules (Night 1/mine/Beacon #3/before midnight/already spawned/indoors). `tests/verify-milestone9.mjs` telegraph key list includes `wailer`. `tests/verify-stagec.mjs` monster anim row 5, 32x32 cells and painter anchors/fallback. `tests/verify-milestone6.mjs` cue vocabulary includes the three Wailer cues.
- **Observed C# Behavior**
Nothing maps to it - the Wailer is a demo monster. Its behavior mirrors the other candidates: dominant-axis steering, safety-tier probes, and an event list resolved by the shell.
- **Why It Looks Like a Bug**
A reader sees a monster that walks straight through Ward Posts and torchlight, a scream that stops mid-wind-up when stunned, and a once-per-night flag that resets in the raid despawner. All intentional: the Wailer is the midnight escalation above the Hollowed's hard-light standoff, the existing stun gate owns the freeze, and `despawnNightThreats` already runs on dawn/KeyR/load.
**JS Preservation Note**
Keep the Wailer's standoff check strictly `tier === 'absolute'` and the wail burst's player cover check `hard || absolute` evaluated before any torch snuff. Keep `wailerSpawnedTonight` runtime-only and cleared in `despawnNightThreats`. Keep the AI emitting events only (damage/stamina/snuff resolution stays in the shell), and update the tests/quirks if any Wailer number changes.

### Q-173: Monster art pass - 32x32 detailed/scary monster_anim repaint (4x6 incl. Wailer), repainted 16x16 monsters_items portraits, dynamic painter anchoring (demo art; visual-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (monster graphics pass)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo art. The source's monsters come from larger art atlases; this pass enlarges the demo's monster loop cells for detail while keeping the 1-tile collision box.
- **JS Port:** `games/harvest-hollow/ruleset/spriteLayout.js` - `MONSTER_ANIM_ARCHETYPES` adds `'wailer'` (6 rows: slime, blightCrawler, wispLure, hollowed, deepDweller, wailer); `monster_anim.png` is now a 4x6 grid of **32x32** cells (128x192, `cellW/cellH: 32`), `MONSTER_ANIM_FPS.wailer = 1.8`; `monsters_items.png` stays 128x64 (8x4 16x16 grid; item cells untouched) with row 0 repainted and `wailer` at col 5 row 0. -> `scripts/generate-stageb-assets.mjs` `paintMonsterFrame` repainted at 32x32 (Blight-Crawler: splayed legs/spines/blight sores/four eyes/split fanged mandibles; Wisp-Lure: jagged cyan flame with a long spectral mask, slanted hollow sockets, needle-toothed maw and cold tears; Hollowed: branching antlers, black face void with blazing slit eyes, ribbed chest cavity, clawed arms and ragged hem; Deep-Dweller: plated rust burrower with tusks/claws/amber eyes; Wailer: tall bone-pale corpse with stringy black hair, black eye pits + tear trails, huge unhinged screaming maw with jagged teeth, ribcage, wet rags and long clawed arms; slime refreshed) plus `monsterPortrait` for the 16x16 row 0 cells. Deterministic primitives; outline pass still bakes `#1b1d29`. -> `games/harvest-hollow/render/painters.js` `paintMonsterArt`: 32x32 anim frames draw bottom-centre at (-16, -34) (~2 tiles tall visually, collision box still 1 tile); health bar and telegraph anchor dynamically to the drawn cell height (`top = -2 - spriteH`, bar `top - 4`), so the 16x16 `monsters_items` fallback and procedural branches keep their -8/-18 anchors; Wailer wind-up draws expanding pale scream rings around its maw from `monster.wailing`/`wailPulse`; procedural fallback bodies refreshed for every archetype including `wailer` (barTop -24). `games/harvest-hollow/ruleset/themeRegistry.js` adds `monsters.wailer` label 'The Wailer'; `constants.js` adds wailer palette colors.
- **Locked by Test:** `tests/verify-stagec.mjs` - sheet size `monster_anim` 128x192, 32x32 cell pins for all archetypes, Wailer row coords/cell, 32px painter draw anchoring + scream rings + 16px fallback + procedural bodies. `tests/verify-milestone6.mjs` - monsters_items size unchanged, opt-in draw branch still draws once and dead never draws; `verify-milestone9` telegraph keys include wailer.
- **Observed C# Behavior**
Nothing maps to it - demo art. The sprite is visually ~2 tiles tall (like the 32x32 foliage trees) while the collision box stays one tile.
- **Why It Looks Like a Bug**
A reader sees 32x32 sprites drawn with a -34 vertical offset, a health bar that moves with sprite height, and an outline pass applied around 32px cells. That is the Q-167 per-cell grid + Q-173 larger cells working as intended.
**JS Preservation Note**
Keep the 32x32 `monster_anim` grid and `monsters_items` 128x64 item cells unchanged; repaint via deterministic generator primitives and keep the generator byte-deterministic. Keep `paintMonsterArt`'s anchors/bar derived from `animFrame.sw/sh` so 16px fallbacks stay aligned, and keep the procedural branches for null atlases.

### Q-174: Adaptive procedural soundtrack - day / night / mine mood buses, monster-proximity threat layer/ducking, 0.42s step sequencer and Wailer scream cues (demo audio; no assets, runtime-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (audio track pass)
- **Category:** Demo Simplification
- **C# Source:** no direct counterpart - demo audio. The source's music pipeline is unported; this is synthesized in Web Audio with zero audio asset files and an injectable recording backend for headless tests.
- **JS Port:** `js/audio/cueRules.js` - pure `soundtrackAt({ minute, isOutdoors, isMine, nearestMonsterTiles, nearestMonsterArchetype })` -> `{ mood: 'day'|'night'|'mine', threat: 0..1, moodDuck }`: mood `mine` whenever `isMine` (Mine lobby + UndergroundMine*), else `night` when outdoors in [NIGHTFALL_MINUTE, DAY_END_MINUTE), else `day` (day outdoors and all interiors); threat 0 with no monster or distance >= 12 tiles, linear ramp to 1 at <= 3 tiles scaled by `MUSIC_ARCHETYPE_THREAT_WEIGHT` (wailer 1.0, hollowed 0.9, deepDweller 0.85, others 0.75); `moodDuck = 1 - 0.4 * threat`. Exports `MUSIC_THREAT_START_TILES = 12`, `MUSIC_THREAT_FULL_TILES = 3`, `MUSIC_DUCK_FACTOR = 0.4`, `MUSIC_STEP_SECONDS = 0.42`, `MUSIC_MOODS`, `MUSIC_ARCHETYPE_THREAT_WEIGHT`, and `MUSIC_MELODIES` (16-step sparse day C-major pentatonic, night minor/diminished, mine low hollow phrases, with rests). `AUDIO_CUES` adds `'wailerScream'`, `'wailerWindup'`, `'wailerBurst'`. -> `games/harvest-hollow/audio/AudioManager.js`: `setMusic({ mood, threat, moodDuck })` lazily builds four buses through master on first unlocked call (`_ensureMusic`): day (warm C-major pad - pad later removed by Q-177), night (cold minor/dim drone), mine (hollow low drone), threat (dissonant 466/494 Hz whine + 73 Hz sub throb), each built from oscillators + slow LFO gain wobble; mood switches crossfade the existing buses over 1.1 s without rebuilding; the active mood bus scales by `moodDuck`; the threat bus ramps with `threat`; values are quantized (threat to 0.05, duck to 0.02) and unchanged targets are ignored so per-tick calls do not spam ramps. `tickMusic(dt)` clamps dt to one 0.42 s step (no burst after a tab-switch gap) and plays one melody note into the active mood bus per step plus a low double-thump heartbeat into the threat bus every second step when threat > 0.05. `cue(name, options = {})` gains an optional `volume` multiplier (backward compatible; used for the distance-attenuated `wailerScream`); Wailer cues synthesize a rising-falling saw shriek + bandpass breath (`wailerScream`), 1.3 s inharmonic saw climb + rising noise (`wailerWindup`), and a descending screech/square shard/sub drop (`wailerBurst`). Music respects mute/volume via the master bus; `dispose()` stops every music oscillator/LFO. -> `games/harvest-hollow/game.js` time system: `nearestLiveMonster(loc)` finds the nearest live monster (all archetypes), calls `audio.setMusic(soundtrackAt({ minute, isOutdoors: loc.isOutdoors === true && !isMineLoc, isMine: isMineLoc, nearestMonsterTiles, nearestMonsterArchetype }))` and `audio.tickMusic(dt)` every tick (existing `audio.setCricket` unchanged). Title screen runs no time system, so music only starts once playing after the first-gesture unlock.
- **Locked by Test:** `tests/verify-milestone6.mjs` - `soundtrackAt` pure mood/threat/duck boundary tests (day/night boundary at nightfall, interiors day, mine at any hour, 12->3 ramp, archetype weights, null/NaN); `AudioManager` with the recording backend: `setMusic` builds the graph once, switches day->night->mine with crossfade ramps and no rebuild, dedupes unchanged quantized targets, ramps the threat bus and ducks the mood, `tickMusic` emits notes and threat heartbeats and clamps dt to one step, Wailer cues synthesize voices and honour `volume`, mute/volume still apply to master, `dispose` stops music sources; pinned cue vocabulary updated with the three Wailer cues.
- **Observed C# Behavior**
Nothing maps to it - demo audio. The music is arranged in three evolving procedural pads plus a melodic step sequencer and a threat overlay; no audio files are loaded.
- **Why It Looks Like a Bug**
A reader sees a per-tick `setMusic` call that usually returns immediately, a melody that pauses while the game is paused, and a threat layer that ducks the main mood. All intentional: quantized state-change ramps avoid clicks/zipper noise, the sequencer rides the engine tick so pause freezes it, and ducking makes the dissonant threat layer read clearly over the music.
**JS Preservation Note**
Keep `soundtrackAt` + all music tuning/melodies pure in `js/audio/cueRules.js` (no DOM/AudioContext); keep synthesis in `AudioManager` with only the backend methods the headless fake provides. Keep the quantized de-dupe and one-step-per-call clamp, the master-bus mute/volume path, and `dispose()` cleanup. Keep Wailer cue volume optional so existing callers/tests stay compatible. Music is session-only (never serialized, no save bump).

### Q-175: Fallen Tree legibility - the Crash Site roadblock tree is drawn as a real uprooted horizontal trunk and shows an Inspect prompt (demo art/UX; visual-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (Day-1 onboarding clarity fix)
- **Category:** Demo Simplification
- **C# Source:** none - demo art/UX. The Fallen Tree is already a locked scenery tree prop (Q-166); this changes only how it is painted and prompted. Its tile, collision, axe refusal and inspect flag are unchanged.
- **JS Port:** `games/harvest-hollow/ruleset/spriteLayout.js` - `foliage` grows from 4x1 to 4x2 32px cells (128x64) adding `fallenTree: { col: 0, row: 1 }`; `scripts/generate-stageb-assets.mjs` adds `foliageFallenTree(g)` (fanned roots on the left, horizontal bark trunk with grooves + hollow knot, snapped branches, torn pale splinter end on the right, moss and scattered leaves) and registers `foliage/fallenTree`. -> `games/harvest-hollow/world/hollowWorld.js` - `HollowProp` gains `fallen` (spec flag, default false); `configureHighway` adds `fallen: true` to the locked Fallen Tree prop; `sceneryBaseline` records `fallen` and `applySceneryChanges` re-adds/syncs it so loaded saves keep the fallen painter. -> `games/harvest-hollow/render/painters.js` `paintProp`: when `prop.kind === 'tree' && prop.fallen === true` it draws a wide ground shadow and the 32x32 `foliage/fallenTree` cell at dx 0 / dy -14 (spanning the west-shoulder tile onto the road edge beside Vance and the mist square), with a procedural horizontal-trunk fallback for null/missing atlases; upright trees and the stump branch are untouched. -> `games/harvest-hollow/game.js` prompt scan: facing/aiming at a `fallenTree` interactable now sets `state.promptText` (`USE: Inspect the fallen tree` on touch, `[E] Inspect the fallen tree` on keyboard); the existing `tryInteract` fallenTree branch still sets `fallenTreeInspected` + toast + `tryBeats()` (which completes beat 1 only after Vance is met).
- **Locked by Test:** `tests/verify-stagec.mjs` - foliage sheet size 128x64, `foliage/fallenTree` cell pin at sx 0 / sy 32, `paintProp` fallen-tree sprite draw (dx 0, dy -14, 32x32) + wide shadow + null-atlas procedural fallback, upright tree/stump pins unchanged. `tests/verify-engine.mjs` pins `fallen.fallen === true` alongside the existing locked/axe-refusal/tree-kind checks; beat-1 inspect test stays green.
- **Observed C# Behavior**
Nothing maps to it - demo art/UX. The tree prop still lives on tile (79,88), is locked, and cannot be chopped.
- **Why It Looks Like a Bug**
A reader sees a locked "tree" prop whose painter draws a horizontal log across two tiles, a runtime `fallen` flag mirrored in the scenery baseline, and a prompt case for a scenery prop. All intentional: the original upright-tree sprite hid the Day-1 objective target among the firebreak trees, and the baseline sync keeps the visual stable across save loads.
**JS Preservation Note**
Keep `kind: 'tree'`, tile (79,88), `locked: true` and the `fallenTree` interactable kind; only the `fallen` flag and sprite branch are visual. Keep `fallen` in both `sceneryBaseline` and `applySceneryChanges` re-adds. Keep the prompt string consistent between keyboard and touch.

### Q-176: Fresh-run story intro - a five-panel skippable storybook before play (the highway, the Fallen Tree, the fog watchers, the three Beacons and Vance at the crash site) (demo narrative/UI; runtime-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (Day-1 onboarding / narrative intro)
- **Category:** Demo Simplification
- **C# Source:** none - demo narrative & UI. The source has no equivalent intro card in this port (its title/menus are unported); this is an authored HTML/DOM storybook over the title screen.
- **JS Port:** `games/harvest-hollow/render/IntroOverlay.js` - DOM-safe factory `createIntroOverlay({ engine, onDone })` plus exported frozen `INTRO_SLIDES` (5 panels: "The highway out of Fromville", "The tree came down", "The fog is not empty", "Relight the Beacons", "Someone is waiting"). Each slide has kicker/title/body + an inline pixel-art SVG vignette (no external assets, crisp edges, responsive `aspect-ratio: 12/5`). Controls: pointer/tap or Space/Enter/ArrowRight/E advances, ArrowLeft/Backspace goes back, Escape or the Skip intro button skips, Back/Next(or Begin) buttons work on touch (click listeners stop propagation so buttons never double-advance). `open()` sets the card to flex, renders slide 0 and pauses the engine under `'intro'`; `skip()`/final-panel `next()` hide the card, resume `'intro'` and call `onDone` (game.js sets `state.screen` back to `'title'` and runs `startPlaying()`). Registered raw key listener swallows keys while open; hidden it returns false and folds through. Without a real `document.body` (Node tests, stub document) the factory returns `null`. -> `games/harvest-hollow/game.js`: imports/creates `introOverlay` after the epilogue overlay; new `beginNewRun()` is the title-card entry (title key listener + canvas primary pointerdown call it instead of `startPlaying` directly). It opens the intro only when the browser overlay exists, `state.introSeen !== true` (runtime latch, set as soon as shown) and the run is fresh (`progression.beatIndex === 0`, `day1IntroDone !== true`, `starterChestClaimed !== true`); otherwise it falls straight through to `startPlaying()`. While open `state.screen === 'intro'` (title key listener ignores keys; title layer stops drawing; canvas pointer starts are ignored) and the overlay is included in the overlay layer's `isOverlayOpen` so the canvas PAUSED card never peeks behind it. `showTitle()` closes `introOverlay` (idempotent); `SNAPSHOT_IMPORTED` sets `state.introSeen = true` so a loaded run never replays the intro; `game.introOverlay` and `game.beginNewRun` are exposed on the handle for browser QA. No save bump; `introSeen` and the overlay are never serialized.
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-176 intro storybook: five story panels and a headless-safe DOM factory": five slides with non-empty kicker/title/body/art SVG, text explains the fallen tree and the three Beacons, and `createIntroOverlay({ engine: {} })` returns null with no document. `tests/verify-engine.mjs` title-card tests are unchanged (their stub document has no `document.body`, so `beginNewRun` goes straight to `startPlaying` and one Enter still starts play). Browser QA: desktop screenshot of a story panel, advance/skip works, fresh run lands in play at the crash site.
- **Observed C# Behavior**
Nothing maps to it - the source's title/menu flow (TitleMenu) is unported; this is a browser DOM storybook layered between the canvas title card and the live run.
- **Why It Looks Like a Bug**
A reader sees a new `'intro'` screen state outside `'title'/'playing'`, a title key listener that calls `beginNewRun` instead of `startPlaying`, and a fresh-run latch that can show the overlay only once. All intentional: `'intro'` suppresses the title layer and hotkeys while the DOM card owns input, and the overlay closes before `startPlaying` runs so the pause reasons (`'intro'` then `'title'`) peel cleanly.
**JS Preservation Note**
Keep `IntroOverlay` DOM-safe (null without `document.body`) so headless tests keep a one-Enter title flow; keep `state.screen = 'intro'` while it is open so the earlier-registered title input listener ignores keys; keep `onDone` restoring `state.screen = 'title'` before calling `startPlaying`; keep `introSeen` runtime-only and set on load. Keep the inline SVG art self-contained (no external assets).

### Q-177: Day music revision - no continuous drone, a 12-step phrase into a 20-step silent break, soft bass notes and occasional outdoor bird chirps (demo audio; no assets)

- **Phase:** Post-Milestone 9 Stage C follow-up (day soundtrack polish, refining Q-174)
- **Category:** Demo Simplification
- **C# Source:** none - demo audio (synthesized with the same zero-asset Web Audio graph as Q-174).
- **JS Port:** `js/audio/cueRules.js` - `MUSIC_MELODIES.day` becomes a 32-step loop: a 12-step gentle C-major phrase (9 notes + rests: 261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 349.23, 392.0) followed by 20 `null` steps — a real break between tunes. `soundtrackAt(...)` now also returns `birds: boolean`, true only when `mood === 'day' && isOutdoors === true && isMine !== true` (outdoor daytime surface; false in interiors, at night and in the Mine). -> `games/harvest-hollow/audio/AudioManager.js`: `_ensureMusic` removes the three continuous day pad/LFO oscillators (day bus starts empty — only night 5 pads, mine 4 pads and threat 3 pads remain, 24 oscillators total); `setMusic` accepts and dedupes a `birds` boolean (quantized state unchanged -> no-op); `tickMusic` indexes the active pattern by loop slot: on the day bus, short soft bass notes at slots 0 (130.81 Hz, 1.2 s) and 6 (196.0 Hz, 1.0 s) accompany the phrase (no sustained drone), then the rest slots are silent; when `m.birds` is true and `m.threat < 0.35`, occasional procedural `birdChirp(...)` calls (2-4 quick high sine glides 2800-4050 Hz with partial + tiny high-pass noise ticks, cycling 3 deterministic patterns) fire at slots 14, 19, 24 and 28; when a monster is near (threat >= 0.35) the birds fall silent (only the threat heartbeat continues). -> `games/harvest-hollow/game.js` already forwards the whole `soundtrackAt(...)` object to `audio.setMusic`, so `birds` rides through with no extra call.
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-177 day music: phrases with real silent breaks (no drone) and occasional bird chirps outdoors": day pattern length 32 with 9 notes in first 12 steps and 20 trailing nulls; after setMusic the graph has exactly 24 pad oscillators (no day pad); bird-on vs bird-off at rest slot 14 (chirp adds voices; birds-off rest is silent); threat=1 suppresses bird chirps (only two heartbeat thumps at slot 14); existing Q-174 tests updated for the 24-oscillator build, day bass note+melody step, and `birds` in `soundtrackAt`.
- **Observed C# Behavior**
Nothing maps to it - demo audio. The day loop is a short phrase, a real quiet gap with bird chirps outdoors, then the phrase again.
- **Why It Looks Like a Bug**
A reader sees the day bus with no pad voices, a 32-step day melody mostly filled with `null`, and high-frequency chirps that vanish when `threat` rises. All intentional: silence is the gap between tunes (with birds filling it outdoors), and birds going quiet around a nearby monster is part of the threat layer.
**JS Preservation Note**
Keep the day bus free of sustained pad oscillators; schedule day voices only from `tickMusic` so the phrase/rest shape stays exact. Keep `birds` pure in `soundtrackAt` (outdoor day only) and gate chirps on `m.birds && m.threat < 0.35`. Keep the one-step-per-call clamp and quantized `setMusic` de-dupe (now including birds), and update the Q-177 verify-milestone6 check if the day pattern slots change.

### Q-178: HUD hint-line legibility - the bottom message / hover row gets a dark backing strip and warm high-contrast text (demo UI; visual-only)

- **Phase:** Post-Milestone 9 Stage C follow-up (mobile HUD readability polish)
- **Category:** Demo Simplification
- **C# Source:** none - demo HUD styling. The ported HUD panel and hint row are this project's own; no gameplay values change.
- **JS Port:** `games/harvest-hollow/render/HudLayer.js` - the bottom hint row (player.message, left; desktop hover/walk readout, right) computed `hintY = H - 22 - stripLift`; the HUD paints text with the top baseline (the panel rows set it and nothing resets it), so the 11px hint glyphs occupy `hintY..hintY+11` (descenders to +12). When either line is non-empty it now draws a full-width dark strip centered on that glyph box (`rgba(8,12,16,0.72)`, 19 px tall from `hintY-4` to `hintY+15`, with a 1 px top highlight and 2 px soft lower edge) and explicitly sets `ctx.textBaseline = top` before the row, then paints the message in warm `#f0e8d8` (flash stays `#ff8a7b`) and the hover readout in `#d8ceb8` instead of the old flat `#8d8375` over bright grass. The strip moves with the touch hotbar lift (`stripLift`), so touch portrait/landscape and desktop all keep the text clear of the hotbar and readable over any terrain; empty messages paint no strip.
- **Locked by Test:** browser QA: touch portrait (430x932) HUD screenshot with the hint row readable over bright grass above the DOM hotbar strip; desktop smoke passes; `npm test` / `npm run audit` unchanged and green.
- **Observed C# Behavior**
Nothing maps to it - demo HUD styling.
- **Why It Looks Like a Bug**
A reader sees a translucent black bar pinned to the bottom hint baseline and two new hex colors. Intentional: the old grey text vanished against daylight grass on phones; the strip guarantees contrast while preserving the existing layout and touch lift.
**JS Preservation Note**
Keep the strip anchored to `hintY` (the same `H - 22 - stripLift` baseline the prompt/hotbar/touch layout depends on) and skip it when both hint and hover are empty. Keep flash text red; keep the left-right alignment dance around the hover readout.

### Q-179: Mobile browser session resilience and Replay intro - background audio resume, hide/pagehide auto-save flush and a pause-menu Replay intro row (demo shell/browser lifecycle; no save-format change)

- **Phase:** Post-Milestone 9 Stage C follow-up (mobile session robustness, from the post-Q-178 advisory)
- **Category:** Demo Simplification
- **C# Source:** none - browser shell lifecycle. The ported loop has no mobile tab/background concept; this is purely the browser shell protecting a phone player's run.
- **JS Port:** `games/harvest-hollow/audio/AudioManager.js` - new `resume()` method: if a context exists and its state is `suspended` or iOS Safari's `interrupted`, call `ctx.resume()` inside try/catch and swallow any returned promise rejection (engines reject a resume outside a user gesture); returns true only when a resume was requested. `unlock()` now calls `manager.resume()`. The one-shot first-gesture unlock listeners were unified into one lifetime capture listener set (window keydown/pointerdown/touchstart, capture/passive) that calls `unlock()` before the first unlock and `resume()` afterwards; window focus and document visibilitychange (only when not hidden) also call `resume()`. Each DOM probe is guarded separately; every listener is removed in `dispose()`. -> `games/harvest-hollow/world/autosaveGuard.js` (new, pure): `shouldFlushAutoSave({ screen, sleeping, fadeTarget, epilogueOpen, progression, daysPlayed, health, clock, dayEndMinute })` answers true only on the live play screen, not sleeping, not mid-fade (`fadeTarget === 0`), epilogue card closed, `health > 0`, `clock < dayEndMinute`, and an ESTABLISHED run (`beatIndex > 0` or `day1IntroDone` or `starterChestClaimed` or `daysPlayed > 1`) so a mistaken New Game followed by an app switch cannot overwrite a multi-day `'auto'` save. -> `games/harvest-hollow/game.js`: `flushAutoSave()` feeds the guard and dispatches `SAVE_GAME` into slot `'auto'` inside try/catch (a refused write at teardown is swallowed, no toast). Wired to document `visibilitychange` (when `document.hidden`) and window `pagehide`; a `flushedWhileHidden` latch (reset when visible) collapses the usual mobile hidden-then-pagehide pair into one synchronous localStorage write. `game.flushAutoSave` is exposed for browser QA. -> Replay intro: `touch/PauseOverlay.js` takes an optional `onReplayIntro` and renders a `Replay intro` row before `Return to Title` only when that callback is a function; `game.js` adds `replayIntro()` (only from live play, not sleeping/fading): sets `introReturn = 'playing'` and `state.screen = 'intro'`, calls `introOverlay.open()` FIRST (acquires the `'intro'` pause hold), THEN `pauseOverlay.close()` (releases `'menu'`) so the engine never unpauses between the two cards, and hides the touch strip. `IntroOverlay.onDone` reads `introReturn`: `'playing'` restores `state.screen = 'playing'`, re-shows the strip on touch and sets `swallowUsePress` (no toast, no startPlaying); `'title'` runs the existing fresh-run path. `introReturn` resets to `'title'` in `beginNewRun`, `showTitle`, the `SNAPSHOT_IMPORTED` handler (which also closes `introOverlay`), and at the top of `onDone`. `game.replayIntro` is exposed for QA. No save bump; settings untouched.
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-179 AudioManager.resume: background suspend/interrupted resume, promise rejections swallowed, listeners removed on dispose" (fake window/document event maps: first gesture unlocks, next gesture resumes suspended, interrupted resumes, hidden visibilitychange does not attempt, visible does, rejected promise does not throw unhandled, dispose removes every listener); "Q-179 autosave guard: only an established live run off cooldown may flush" (all refusal and acceptance branches including fresh-run non-clobber); "Q-179 IntroOverlay: open pauses under intro, next/prev/keys drive slides, skip resumes and fires onDone once" (fake DOM); existing title-card tests unchanged (headless still one-Enter starts play). Browser QA: 430x932 portrait run, Replay intro from pause returns to live play with the strip restored; `harvestHollow.flushAutoSave()` writes the auto slot and Continue restores it.
- **Observed C# Behavior**
Nothing maps to it - browser tab/app lifecycle and pause-menu presentation, not game rules.
- **Why It Looks Like a Bug**
A reader sees lifetime capture listeners that no longer detach after the first unlock, a save write on `visibilitychange`/`pagehide`, and an intro that can open from the pause menu over a live run. All intentional: mobile browsers suspend audio on background and evict backgrounded tabs, so the shell must resume audio and flush the day on the way out; Replay intro reuses the existing overlay with a return flag instead of rolling anything back.
**JS Preservation Note**
Keep the resume listeners attached for the manager's lifetime (only `dispose()` removes them) and keep the hidden-tab guard on visibilitychange. Keep `shouldFlushAutoSave` refusing un-established fresh runs, downed/past-pass-out clocks and fades, and keep the flush silent (no toast). Keep `replayIntro()` opening the intro before closing the pause menu, and reset `introReturn` on every close/showTitle/load path.

### Q-180: Portrait touch ergonomics - one smart context action primary, two-button MAP/II top row and compact touch HUD panel (demo touch UI; no gameplay rule change)

- **Phase:** Post-Milestone 9 Stage C follow-up (portrait phone ergonomics / HUD declutter, from the post-Q-178 advisory)
- **Category:** Demo Simplification
- **C# Source:** none - demo touch UI. The ported tools/interacts are unchanged; this is which on-screen button sends them.
- **JS Port:** `games/harvest-hollow/touch/contextAction.js` (new, pure DOM-free): `promptVerb(promptText)` parses Talk/Read/Inspect/other from either the touch `USE: ...` or keyboard `[E] ...` prompt format; `contextAction({ promptText, readyToHarvest, toolId, combat })` returns `{ kind: 'interact'|'tool', label }`: a prompt gives kind `interact` with label TALK / READ / INSPECT / USE; a ready facing crop gives kind `interact` label HARVEST; otherwise the held slot's tool id paints TILL / WATER / SOW / MINE / CHOP / SWING (empty hand / item -> USE, kind `tool`). Combat rule: `combat === true` only steals the primary while the sword is in hand, and only from a conversational prompt (talk/read/inspect) or the harvest context - an unknown/escape prompt keeps its interact meaning so the player can always leave. -> `games/harvest-hollow/touch/TouchControls.js`: the right cluster drops the separate USE and TOOL circles and becomes lantern ring + ONE 78px primary button (`hh-tc-primary`, `data-kind` = interact amber / tool bone). New `readAction` dep feeds the label; `step()`/`show()` sync it on a dirty `kind|label` signature. On pointer-down an `interact` action calls `actions.interact?.()` once (no virtual key); a `tool` action sets `primarySpaceHeld` and presses virtual Space through `touchInput`, and pointer-up/cancel/lostpointercapture releases Space based on that latched flag, never on the live context - a mid-hold flip to a prompt cannot leave Space stuck. `suspend()` clears the latch and pressed visual. The top-right row drops SAVE and CRAFT (both already exist as the pause menu's `Save & Load` and `Craft Torch` rows) and is MAP / II only - a single 44px row on portrait instead of the old 2x2 block. -> `games/harvest-hollow/game.js`: `readAction()` feeds `contextAction` from `state.promptText`, the farm-facing tile's `world.getTerrainFeatureAt(tx, ty)?.readyForHarvest?.() === true` (only when the active location is the farm world; the facing pixel comes from `player.getToolLocation(null, true)`), the selected slot's tool id only when the slot actually holds its gear (slots 0/1/3/4/5 are Tool objects, slot 2 is the seed Item), and `combat` = `nearestLiveMonster(loc).tiles <= 2`. -> `games/harvest-hollow/render/HudLayer.js`: `canvasHotbarHidden` is read at the top of the draw; `compact` now also applies on touch when `W < 560` (previously only W < 400), and the touch narrow panel width caps at 196 instead of 232. The compact panel is 122 units tall (vs 160), keeps date/clock/coins, the three bars, the hand chip (name now ellipsized with `fitText(handChip.name, barWC - 24)`), the lantern bar and SAFE/EXPOSED, and drops only the numeric counts and the optional carrying/year rows; the objective and touch toast anchors move up with it. Desktop stays exactly as before. Prompt text stays `USE: ...` (the primary button shows the specific verb; the prompt line remains the sentence).
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-180 smart action: prompt verbs, harvest, tool verbs, and the sword-only combat rule"; "Q-180 TouchControls primary: label syncs, interact is one-shot, tool holds Space and releases after a mid-hold flip" (fake DOM: TALK label, interact one-shot without Space, SWING press holds UseTool, label flips to INSPECT mid-hold, pointer-up still releases UseTool, suspend clears, destroy clean); the existing joystick/strip check updated to expect top row MAP / II and a two-child cluster. Browser QA: 430x932 portrait screenshot showing the compact 196px panel, one-row MAP/II block and two-button right cluster; tapping the primary at spawn (TALK) opens Vance's dialogue; selecting the hoe shows TILL and holds/charges.
- **Observed C# Behavior**
Nothing maps to it - on-screen touch controls and HUD layout are this project's own.
- **Why It Looks Like a Bug**
A reader sees one button whose label changes with facing, a button that sometimes presses virtual Space and sometimes calls interact once, SAVE/CRAFT gone from the top row, and a compact HUD triggered below 560 width only on touch. All intentional: one thumb button covers both old USE/TOOL roles with a clearer verb, SAVE/CRAFT live in the pause menu, and portrait phones get the compact card so the field is visible. The combat rule deliberately never lets the sword steal an unknown/escape prompt.
**JS Preservation Note**
Keep `contextAction` pure and keep the sword-only/escape-prompt limits on the combat override. In `TouchControls` keep Space ownership latched at pointer-down (never re-read `readAction` on release), keep the root children order (zone, stick, topRow, cluster, hotbar) the geometry tests index, and keep the top row MAP / II (do not re-add SAVE/CRAFT). Keep the HUD's desktop branch untouched and keep `fitText` on the compact hand-chip name.

### Q-181: Smart touch primary honours facing world interactables - chests, doors, stations, forage and mine tiles turn the primary into an interact press (Q-180 regression fix; demo touch UI)

- **Phase:** Post-Milestone 9 Stage C follow-up (phone bug fix after Q-180: "I am unable to open the chest - when I click use it says the torch has no use right now")
- **Category:** Demo Simplification
- **C# Source:** none - demo touch UI. The interact behaviour itself is the unchanged ported `tryInteract` path; this only makes the single smart button choose it when the facing tile is interactable.
- **JS Port:** The Q-180 smart primary only switched to `interact` for `promptText` (NPC / notice board / fallen tree), a ready crop, or combat; every other world interactable in `loc.interactableAt` (porch chest, storage chest, doors, beds, beacons, stations, forage, signposts/props, shipping bin) and the mine's ladders/elevator/cart/brazier were not in the prompt scan, so facing the porch chest with a torch (or any held slot) produced label `USE` and a virtual Space press -> "Torch has no use right now." Fix: -> `games/harvest-hollow/touch/contextAction.js`: exports `INTERACTABLE_ACTION_LABELS` (`npc` TALK, `board` READ, `fallenTree` INSPECT, `chest` OPEN, `door` ENTER, `bed` SLEEP, `moonBloom`/`ghostCap` PICK, everything else USE) and `contextAction({ promptText, readyToHarvest, toolId, interactable, combat })`. A prompt verb still answers first (with the Q-180 sword-only combat override); then any non-null `interactable` returns `{ kind: 'interact', label }` BEFORE the combat swing and before the harvest/tool branches, so a chest/door/station can never be shadowed by a held tool or a nearby monster. -> `games/harvest-hollow/game.js`: new `facingInteraction(loc)` mirrors the tile branches of `tryInteract` without mutating anything - `npcNearTile`, `loc.interactableAt(tx, ty)?.kind`, the Farm mine entrance tile when faced/stood on, the mine Buildings tile ids (elevator 112, ladder-up exit 115, ladder-down 173, shaft 174, coal cart 194 via `loc.getTileIndexAt(tx, ty, LAYER.BUILDINGS, MINE_TILE_SHEET_ID)`), the F15 Beacon #3 brazier light spot, and a placed Crafting/interactive object. `readAction()` passes that as `interactable`; `game.readTouchAction` is exposed for QA/tests.
- **Locked by Test:** `tests/verify-milestone6.mjs` - the Q-180 smart-action check extended with `interactable` cases: chest -> interact OPEN (with empty hand and with prompt text), door ENTER, bed SLEEP, board READ, fallenTree INSPECT, moonBloom/ghostCap PICK, station/beacon/mine/unknown prop USE, sword-in-combat never steals chest or npc interactables while a conversational prompt is still overridable. `tests/verify-engine.mjs` - "Q-181: the touch smart primary reads the porch chest/door as interact (OPEN/ENTER), not a held-tool swing": boots the shell, spawn reads TALK, porch chest apron (27,14 facing LEFT) reads OPEN empty-handed and still OPEN with the hoe selected, plain ground with the hoe reads tool TILL, Diner door (61,59 from 61,60 facing UP) reads ENTER. Browser QA 430x932 portrait: warped to the chest apron with the real shell, primary showed amber OPEN, a pointer tap on it claimed the starter chest (`starterChestClaimed === true`, slot 0 Hoe, porch chest toast), no console errors.
- **Observed C# Behavior**
Nothing maps to it - the ported interact press still runs `tryInteract`; only the touch button's choice of verb is this project's UX.
- **Why It Looks Like a Bug**
A reader sees `facingInteraction` duplicating the tile lookup that `tryInteract` also performs. Intentional: `tryInteract` mutates (warp, claim, open overlay) so it cannot be probed for a label; the read-only mirror keeps the button's label and the press in agreement, and the pure `contextAction` rule keeps interactables ahead of held tools and combat.
**JS Preservation Note**
Keep `INTERACTABLE_ACTION_LABELS` and the `interactable` branch ahead of the combat/harvest/tool branches in `contextAction` (a held tool or sword-in-combat must never shadow a facing chest/door/station). If a new interactable kind is added to `hollowWorld`'s `interactableAt` table it automatically reads as interact USE; add a nicer label in `INTERACTABLE_ACTION_LABELS` when wanted. Keep `facingInteraction` read-only (never dispatch commands or open overlays).

### Q-182: Character art pass - 16x32 farmer and townsfolk walk sprites with shaded, detailed outfits (demo art; generator deterministic)

- **Phase:** Post-Milestone 9 Stage C follow-up (art polish request: "make the farmer and npcs graphics look better? More detailed and cleaner looking?")
- **Category:** Demo Simplification
- **C# Source:** none - demo pixel art. The walk cycles and 4-direction sprite contract are this project's own; no gameplay or collision values change (the farmer/actors still use their one-tile collision and feet anchor).
- **JS Port:** `games/harvest-hollow/ruleset/spriteLayout.js`: `farmer_walk` and `npc_walk` now declare `cellW: 16, cellH: 32` (sheets 64x128 and 256x128; the 4x4 grid and 16-column NPC blocks are unchanged, selector functions need no code change beyond the layout fields). `scripts/generate-stageb-assets.mjs`: new `CHARACTER_DESIGNS` table (farmer + gideon/clara/vance/marge) with four-tone palettes and outfit specs, and a new 16x32 renderer `drawCharacter` (`drawCharacterFront` for up/down, `drawCharacterProfile` for right, mirrored for left) replacing the 16x16 `farmerWalkFigure`/`villagerWalkFigure`. Shared vertical layout: headwear 2..7 (wide-brim hats for farmer/Clara, peaked watchman cap with brass badge for Vance, dotted headscarf for Marge, short hair + full beard for Gideon), head 7..13 with shaded cheeks, 2x2 sparkle eyes, brows, nose/mouth, torso 14..22 with per-character outfits (blue shirt + denim overalls with brass buttons/bib pocket for the farmer; leather apron with rolled sleeves for Gideon; green dress + cream apron with a hat flower for Clara; long navy watchman coat with brass buttons, belt, scarf and cap for Vance; orange dress + cream apron + rosy cheeks for Marge), arms 15..23 swinging opposite the legs with rolled/long sleeves + skin forearms, legs 23..28 and boots 28..30 with stride frames 0/2 lifting one leg and idle frames 1/3. The 16x16 `characters_npcs.png` fallback cells (`villagerFigure`) were repainted with the same designs/palettes (sheet stays 128x16). `games/harvest-hollow/render/painters.js`: `paintPlayerArt` draws the 16x32 walk frame at `x-8, y-31` (boot rim row 30 lands on y-1 like the old cell) and anchors `paintToolSwing` at hand height `y-18`; `paintNpcArt` draws walk frames at `-8, -33` (boot rim at -3); Stage B fallbacks keep their 16x16 anchors. `tests/verify-stagec.mjs` geometry pins updated to 16x32 cells/offsets.
- **Locked by Test:** `tests/verify-stagec.mjs` - layout check pins `spriteSheetSize('npc_walk') = 256x128`, `spriteSheetSize('farmer_walk') = 64x128`, every farmer/npc cell frame `sw:16, sh:32` at `row*32`; farmerWalkFrame/npcWalkFrame selectors pin `sy = row*32`; paintPlayerArt draw pins `dy:-31` (no bob), `dw:16, dh:32`; paintNpcArt pins `dy:-33`. Generator determinism: `node scripts/generate-stageb-assets.mjs` re-run produces byte-identical sheets (12 PNGs). Browser QA 430x932 portrait: farmer + Vance at the Crash Site read clear at phone scale with boots on the shadow; 2x contact sheet inspected for all five characters x four directions x four frames.
- **Observed C# Behavior**
Nothing maps to it - the pixel art is this project's own generated sheets.
- **Why It Looks Like a Bug**
A reader sees 16x32 walk cells in a game whose base tile grid is 16x16 and actor draw offsets `y-31` / `-33`. Intentional: the classic 1-tile-wide, 2-tile-tall character proportion gives the face, outfits and walk stride room to read cleanly; the boot rim still lands on the old feet/shadow line and collision stays one tile, so movement and interaction are unchanged.
**JS Preservation Note**
Keep `farmer_walk` and `npc_walk` on a 16x32 grid (`cellW:16, cellH:32`) and keep the row order up/right/down/left, frame order `[stepL, idle, stepR, idle]` — `farmerWalkFrame`/`npcWalkFrame` and the tests derive `sx/sy` from the layout. Keep the farmer anchor `x-8, y-31` and NPC anchor `-8, -33` so boots sit on the feet line; keep `characters_npcs` at 16x16 cells for the Stage B fallback.

### Q-183: Player-facing text rebrand - the title tagline, touch legend, site metadata and README speak only for Harvest Hollow (copy/presentation only)

- **Phase:** Post-Milestone 9 Stage C follow-up (text polish request: "remove a Stardew Valley port. Add something more meaningful. I don't want the game to reference Stardew Valley.")
- **Category:** Demo Simplification
- **C# Source:** none - presentation copy. No gameplay, save, audio or sprite behaviour changes.
- **JS Port:** `games/harvest-hollow/render/OverlayLayers.js`: the title-card subtitle is now `tend the valley by day · survive it by night` (replacing the old port line); the touch legend is refreshed for the Q-180 controls (`ACTION talk/open/till · LAMP light / oil` / `MAP road map · II pause · strip slots`, each fitting one line on a 430px phone). `index.html` meta description is now the game's own hook ("a cozy farming RPG that turns into a survival horror after dark. Tend the valley by day, keep the lights burning by night."). `package.json` description updated likewise. `README.md`: opening tagline, "What it is" blurb, audit line, quirks-catalog line and License paragraph rewritten as an original game (no Stardew Valley / MonoGame / port wording; all art, audio and code described as made for this project). `docs/screenshots/title.png` replaced with a fresh capture of the new title card. The Day-1 beat-2 objective was later reworded from the unclear "The fog is walking you home. Reach the Homestead and open the porch chest." to "The fog is rolling in. Head to the Homestead and open the porch chest for your tools." (the pin in `tests/verify-milestone5.mjs` updated). Internal engineering docs/code comments (quirks catalog, source-line citations in comments) are unchanged: they are maintenance references, not player-facing text.
- **Locked by Test:** `tests/verify-engine.mjs` title-card check asserts the canvas draws the tagline (`tend the valley by day` + `survive it by night`) and that no title-card text matches `/stardew|monogame|\bport\b/i`. Browser QA: title card on desktop and touch shows the new tagline/legend; README/meta verified by inspection; `docs/screenshots/title.png` refreshed.
- **Observed C# Behavior**
Nothing maps to it - Harvest Hollow's own copy.
- **Why It Looks Like a Bug**
A reader sees a comment in `OverlayLayers.js` and internal quirks entries still citing the historical source line numbers while player-facing copy says nothing about another game. Intentional: only the surfaces a player or reader sees (title screen, page metadata, package blurb, README, screenshot) were rebranded; the engineering citations stay for maintenance.
**JS Preservation Note**
Keep the title subtitle and touch legend free of other-game/port references; if the controls change again update the legend lines. Keep the meta description and package description in sync with the README tagline.

### Q-184: Opening-click guard - a touch that opens an overlay cannot ghost-click a button in the new card (fixes "TALK on Vance jumped straight to his shop")

- **Phase:** Post-Milestone 9 Stage C follow-up (phone bug report: "I was trying to talk to vance... pressed talk. It didn't show the dialogue, it just went straight to his shop. Other times it shows the dialog")
- **Category:** Demo Simplification
- **C# Source:** none - browser touch/pointer event handling in the demo shell. No gameplay, dialogue or shop rules change.
- **JS Port:** Cause: the touch strip's smart primary acts on `pointerdown` (Q-180), which opens DialogueOverlay synchronously. A phone tap then ends with a synthetic compatibility `click` at the SAME screen coordinates, now hit-testing the freshly shown card. On a 430x932 portrait screen the TALK circle (bottom-right) overlaps the new card's full-width `Browse shop` button whenever the dialogue line wraps to the shorter card height, so the same tap that opened the conversation clicked `Browse shop` and jumped straight into Vance's counter; taps landing lower on the card hit the card's own reveal/close click instead, which is why it "sometimes" showed the dialogue. (`MAP` / `II` on pointerdown and the title tap opening the intro card had the same class of hazard.) Fix: new `games/harvest-hollow/touch/clickGuard.js` - `armOpeningClickGuard({ win, timeoutMs = 4000, postReleaseMs = 450, setTimer, clearTimer })` installs a one-shot capture-phase `click` listener on `window` that calls `stopPropagation()` + `preventDefault()` and removes itself on the first click. It also listens once for capture `pointerup`/`pointercancel`: a held opening tap stays guarded until the finger lifts, then the listener stays armed for a short 450 ms post-release grace window for the browser's delayed synthetic click; a 4000 ms safety timer releases everything if no click ever arrives. Re-arming replaces the previous guard; without a window the helper answers null (DOM-safe, timers `.unref?.()` so tests never hang). Wired at every pointerdown that can open an overlay: `touch/TouchControls.js` arms it before the primary's `interact` action (dialogue, notice board, epilogue, mine prompt) and inside every top-row button's pointerdown (`MAP` map overlay, `II` pause menu); `game.js` arms it in the canvas title pointerdown before `beginNewRun()` (fresh-run intro card). Overlays opened from a `click` (Browse shop, Forge, Save & Load, Replay intro, menu rows) need no guard because their gesture is already complete.
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-184 opening click guard: swallows the trailing synthetic click of an opening tap, re-arms after pointerup, releases on timeout": no-window null; first click swallowed in capture with stopPropagation+preventDefault and listeners removed/timers cleared; pointerup switches from the 4000 ms safety timer to the 450 ms post-release grace timer and still swallows the following click; timeout releases every listener when no click arrives; TouchControls interact primary pointerdown arms the guard and the fake window's click is swallowed. Browser QA 430x932 portrait: pointerdown on TALK at (370,775) opens DialogueOverlay, the element under the release point is the `Browse shop` button, dispatching the trailing click there is swallowed (dialogue stays open, shop stays closed), and a later deliberate `Browse shop` click still opens Vance's counter.
- **Observed C# Behavior**
Nothing maps to it - the source has no touch strip or browser compatibility-click issue.
- **Why It Looks Like a Bug**
A reader sees a global click-swallowing listener armed on pointerdown with timers and pointerup tracking. Intentional: it exists only for the trailing synthetic click of the tap that opened an overlay; it swallows exactly one click, releases immediately after, and falls back to a timeout when no click arrives.
**JS Preservation Note**
Keep the guard armed at every pointerdown path that can open a DOM overlay (`TouchControls` primary interact + top-row MAP/II, `game.js` title pointerdown). Keep the capture-phase listener so it runs before the new card's own click handlers, keep it one-shot (release inside `swallow`), and keep the post-release grace window + safety timeout. Do not attach it to click-opened overlays (no trailing click follows a click).

### Q-185: Touch dialogue card centres clear of the thumb controls - no more Browse shop button sitting on the TALK spot (follow-up to Q-184)

- **Phase:** Post-Milestone 9 Stage C follow-up (player insight after Q-184: "On mobile, the browse shop button is in the same place as talk.")
- **Category:** Demo Simplification
- **C# Source:** none - demo DOM presentation. No gameplay, dialogue-pool or shop rules change.
- **JS Port:** `games/harvest-hollow/render/DialogueOverlay.js`: `createDialogueOverlay` takes an optional `isTouch` predicate; `open()` re-evaluates it and sets `root.style.alignItems = 'center'` + `card.style.marginBottom = '0'` on touch layouts, while desktop keeps the classic `flex-end` bottom dialogue box with `marginBottom: '12vh'`. `games/harvest-hollow/game.js` passes `isTouch: () => touchMode.isTouch` (the closure reads the detector only at open time, long after `touchMode` is constructed). Why: on a 430x932 portrait phone the old bottom card sat at y 628..820 and its full-width `Browse shop` row at y 740..784, directly over the bottom-left joystick (24..136 x 712..824) and the bottom-right LAMP (688..756) / TALK (766..844) cluster — the exact spot the thumb just tapped to say TALK, so even with Q-184's ghost-click guard the next tap there would hit Browse shop (or Forge for Gideon). Centred on touch: portrait card ~370..562, landscape 844x390 card 142..702 x 99..291, clearing the joystick, LAMP/TALK cluster and hotbar in both orientations. Desktop layout unchanged.
- **Locked by Test:** `tests/verify-milestone6.mjs` - "Q-185 DialogueOverlay layout: touch centres the card clear of the thumb cluster; desktop keeps the bottom dialogue slot" (fake DOM: `isTouch` true -> `alignItems: 'center'`, `marginBottom: '0'`; false -> `alignItems: 'flex-end'`, `marginBottom: '12vh'`; destroy clean). Browser QA 430x932 portrait: dialogue card 16..414 x 370..562, Browse shop 35..395 x 482..526, TALK 342..420 x 766..844 -> no overlap; 844x390 landscape: card 142..702 x 99..291 vs TALK 756..834 and stick 24..136 -> no overlap.
- **Observed C# Behavior**
Nothing maps to it - browser DOM layout for the demo's own dialogue card.
- **Why It Looks Like a Bug**
A reader sees the dialogue card jump from bottom-anchored on desktop to vertically centred on touch. Intentional: the touch strip owns the bottom ~250px with the joystick and the LAMP / primary buttons, so the card must live above that strip; desktop has no thumb controls and keeps the bottom dialogue-box slot.
**JS Preservation Note**
Keep the `isTouch` predicate on `createDialogueOverlay` and keep the open-time branch (so a hybrid device that flips modes gets the right placement on the next conversation). Do not move the touch card back to the bottom slot; Q-184's click guard stays as the second line of defence for every pointerdown-opened overlay.

### Q-186: Afternoon errand strolls - townsfolk walk repeated loops around their Crossroads posts instead of standing still all afternoon (demo behaviour; no save change)

- **Phase:** Post-Milestone 9 Stage C follow-up (player report: "I am walking around town and the npcs are just standing around not moving... Do they walk from one place to another or just teleport? I want something more dynamic than just standing still somewhere.")
- **Category:** Demo Simplification
- **C# Source:** none - demo living-town behaviour. Milestone 9's own `NpcRoutine` commute/idle model; no ported rules change.
- **JS Port:** Before: `js/npcs/NpcRoutine.js` walked NPCs only during the two 30-minute commute windows (noon [705,735) work -> errand; evening [1050,1080) errand -> indoor); for the whole 5h15m errand block between 12:15 and 17:30 they stood frozen on one tile at the Crossroads (and routine transitions outside those commutes teleport). Fix: new exported `STROLL_WINDOW = { start: 750, end: 1040 }` (12:30–17:20) and pure `strollAt(npc, minute)` in `NpcRoutine.js`: inside the window, for an `errand` state (and no covering stop/commute), the NPC walks its `strollRoute` — a closed orthogonal loop that starts and ends on the errand tile — once per 58-minute `strollCycleMinutes`: `strollWalkMinutes` of smooth fractional movement (same `pointAlongRoute`/`facingAlongRoute` helpers as `commuteAt`, `state: 'stroll'`, `fx/fy/tile/facing`) followed by a pause back at the anchor (returns null so the shell falls back to `routineAt` anchor + idle sprite). Every cycle is 58 minutes, so five whole cycles fill the 290-minute window; the fifth pause lands on the anchor before the 17:20 rest and the 17:30 evening commute, and the noon commute still ends on the anchor at 12:15 with a 15-minute anchor rest before 12:30. `js/npcs/townsfolkData.js`: each townsfolk gets `strollRoute` + `strollWalkMinutes` + `strollCycleMinutes` around their errand post — Gideon [[67,53],[67,50],[63,50],[63,53],[67,53]] (14 tiles, 40 walk + 18 rest), Clara [[77,50],[81,50],[81,56],[77,56],[77,50]] (20 tiles, 46 + 12), Vance [[72,48],[72,54],[68,54],[68,48],[72,48]] (20 tiles, 44 + 14), Marge [[64,56],[64,53],[58,53],[58,57],[64,57],[64,56]] (20 tiles, 42 + 16); all routes start/end on the errand tile and stay on walkable Crossroads tiles. `games/harvest-hollow/game.js`: `parkTownsfolk` now resolves `commuteAt(...) ?? strollAt(...)`, so strolling actors get fractional `position`, integer-rounded `tilePoint`, `isMoving = true`, walk-cycle `facingDirection` and `walkPhase = minute * 3.5` — the existing `npc_walk` 16x32 sheet animates them; pauses/other hours keep the idle facing-camera pose. Vance's Day-1 Crash-Site beat and Highway-Exit win override still take precedence (he keeps his story posts). No save change: positions derive purely from the clock minute.
- **Locked by Test:** `tests/verify-milestone9.mjs` - "Q-186 living town: afternoon errands stroll a closed, walkable loop around each post and pause at the anchor": pins STROLL_WINDOW 750..1040, each NPC's closed loop start/end on errand tile, orthogonal segments, every tile walkable on the built Overworld, 58-minute cycle divisibility, null outside the window/at pause minutes/stops, movement at 12:35 and 2:00 PM, tile rounding/facing, and exact 58-minute cycle repeat. `tests/verify-engine.mjs` - "Q-186 living town: townsfolk stroll their afternoon errand loops instead of standing frozen at their posts": boots the shell with beat 1 done, 2:00 PM — all four actors on the Overworld, `isMoving === true`, `walkPhase > 0`, off their errand posts, moving again a minute later; at 17:15 all four are back on their errand tiles idle before the 17:30 commute. The existing Milestone 9 commute check's noon-anchor sample moved from 12:30 to 12:20 (12:15 arrival anchor rest; 12:30 is now the first stroll start) and all other commute/stop/routine pins stay unchanged. Browser QA 430x932: at 2:00 PM all four actors `moving: true` advance along their loops over real seconds, and a 2:10 PM screenshot shows Vance walking the street while Gideon and Marge pause at their posts.
- **Observed C# Behavior**
Nothing maps to it - the demo's living-town routine layer is this project's own.
- **Why It Looks Like a Bug**
A reader sees townsfolk walking loops during the afternoon and standing still at the exact 12:15–12:30, 17:20–17:30 and per-cycle pause windows. Intentional: the 58-minute cycle (walk + anchor pause) makes the stroll readable as errands (walk, look around, come back) and keeps the anchor continuous with the noon and evening commute routes.
**JS Preservation Note**
Keep `strollAt` pure and deterministic from the clock minute, keep every `strollRoute` closed on the errand tile with orthogonal walkable segments, and keep `strollCycleMinutes` dividing the 290-minute window (58) so the last pause lands on the anchor before 17:30. Keep `commuteAt` checked before `strollAt` in `parkTownsfolk`, and keep story overrides (Vance's Crash-Site beat / Highway Exit) ahead of both.

### Q-187: M10 Nightfield - light crops (Moon-Bloom glow, Wick-Reed ward) and Fog Nights with a Homestead crop wave (demo behaviour; no save change)

- **Phase:** Milestone 10 (Roadmap item 1 - make the farm matter after dark)
- **Category:** Demo Simplification
- **C# Source:** none - the demo's own crop-light / fog-night layer; ported Crop/HoeDirt/GameLocation are untouched (the Q-148 discipline: reads only, derived from live terrain features).
- **JS Port:** -> `js/crops/cropLights.js` (new, pure): `CROP_LIGHT_SPECS` + `cropLightFor(dirt, { isNight })` + `cropLightsFor(terrainFeatures, { isNight })` (sorted by y, x, kind). A mature, alive HoeDirt crop emits a LightRegistry-shaped dynamic light (`cropLight: true`, never persisted): Moon-Bloom (seed `'964'`) only when `isNight` -> `{ kind:'moonBloom', radius:2.5, tier:'soft', repels:true }` (cool glow; SAFE for the farmer; covers adjacent immature crops from Blight-Crawler targeting; does not halt Hollowed); Wick-Reed (seed `'966'`) day and night -> `{ kind:'wickReed', radius:2.5, tier:'hard', repels:true }` (warm ward; Hollowed halt at its edge; neighbours lit; counts as a stationary repel light in the lit-field growth snapshot). Dead/immature/other crops and non-HoeDirt features answer null. -> `js/lighting/LightRegistry.js`: `getSafetyState` / `getSafetyStateExcluding` accept optional `lightCtx.extraLights` merged with the lantern through `lightsFor` (query-only; no registry mutation). -> `games/harvest-hollow/ruleset/commands.js`: the ADVANCE_DAY lit-field snapshot merges `cropLightsFor(overworld.terrainFeatures, { isNight:false })` (daytime snapshot: Wick-Reed only, Moon-Bloom night glow never grants the rollover bonus). -> `games/harvest-hollow/game.js`: `cropLightsAt(loc)` (outdoor only, `isNight(world.clock)`), merged into HUD `extraLights`, monster-AI `worldCtx.extraLights`, the raid/Wailer/rail spawn safety gates, and the night light pass (Moon-Bloom cool `rgba(150,215,255,0.36)` drifting slow pulse, Wick-Reed ember `rgba(255,176,86,0.36)` faster ember pulse; ordinary lights keep `rgba(255,184,92,0.30)`). -> `games/harvest-hollow/render/HudLayer.js`: optional `extraLights` dep passed into both compact and full `getSafetyState` calls. -> `games/harvest-hollow/render/SceneRenderer.js`: `_paintCrop` paints late light-crop heads Moon-Bloom `#bfe0ff` / Wick-Reed `#ffb347` (generic `#f2e2a8`). -> Fog Nights: `js/monsters/nightSpawnPlan.js` exports `FOG_NIGHT_EVERY = 3` and `fogNightAt({ daysPlayed, day1IntroDone, beacons })` -> `{ active: true, reason:'fog-night' }` on nights 3, 6, 9, … (`daysPlayed >= 3 && daysPlayed % 3 === 0`) once the Day-1 onboarding closed and while `beacons.mine !== true` (else `beacon-3-highway-open` / `day-1-onboarding` / `clear-night`). `game.js` `isFogNightNow()`: the 17:30 eve-bell toast and the nightfall toast warn (`fog is gathering` / `a fog night. Blight-Crawlers will crawl for unlit crops.`); NightFogLayer gets `fogBoost: () => isFogNightNow()` multiplying band/veil/bank alphas by 1.55 (clamped 1); `spawnNightThreats` keeps two separate pools (`RAID_CAP = 3` normal roster; `FOG_NIGHT_WAVE_CAP = 2` crop wave, tagged `fogNightCrawler = true` alongside `outdoorRaid`): on a fog night the roster fills only up to 3 normal monsters and `spawnFogNightCrawlers(loc, night, key, remaining, spawnLights, picked)` places the missing fog crawlers on unlit, clear tiles inside the Homestead field rect expanded by 3 tiles, only on the Overworld, at least 4 tiles from the farmer, with the active lantern light merged into the safety query (seeded `world.game1Random`, 80 attempts per crawler). `game.cropLightsAt` / `game.isFogNightNow` exposed for QA. No save bump; everything derives from terrain features, `daysPlayed`, `day1IntroDone` and `beacons`.
- **Locked by Test:** `tests/verify-milestone10.mjs` (8 checks): cropLights specs/echoes (Moon-Bloom night-only soft r2.5, Wick-Reed always hard r2.5, null for dead/immature/food/non-dirt); deterministic sorted `cropLightsFor` (Map or generic iterable); `extraLights` safety coverage + overlapping tier precedence (soft + small torch -> small, excluding the torch falls back to soft, hard Wick-Reed outranks small, null entries skipped) + no registry mutation; Wick-Reed grants the lit-field bonus day in the pure snapshot while daytime excludes Moon-Bloom; **monster AI** reads `worldCtx.extraLights` (a Moon-Bloom-lit immature crop is skipped/not blighted by a real BlightCrawler; the same crawler on the same crop without extraLights blights it); **ADVANCE_DAY end to end** with real HoeDirt/Crop instances (a turnip beside a mature Wick-Reed gets 2 phases vs 1 in the dark); `fogNightAt` branches (days 3/6/9 active; 1/2/4/5/7/8 clear; onboarding/Beacon #3/fractional/default false); NightFogLayer `fogBoost` raises max alpha > 1.3x while omitted keeps the pre-M10 look. `tests/verify-engine.mjs` - "M10 Nightfield: Fog Nights raise the raid to five crawlers with a Homestead crop wave, and light crops feed cropLightsAt": boots the shell at Night 3 (`isFogNightNow` true); the 17:30 eve-bell crossing warns (`fog is gathering`); at nightfall the normal roster is exactly 3 and the fog wave is 1-2 tagged `fogNightCrawler` Blight-Crawlers inside the Homestead field rect ±3 tiles (`fogNightCrawler` + `outdoorRaid`); the nightfall toast names the crop wave; a second night phase edge spawns no duplicates (same total, same Wisp-Lure count); after removing the fog pair and covering the field with a ward light, the next night edge spawns 0 fog crawlers AND leaves the normal roster at 3 (the separate-pool cap fix); injected mature Wick-Reed + Moon-Bloom give the night/day `cropLightsAt` lists. The existing Milestone 8 raid-cap check now sits on Day 4 (a clear night; Day 3 is a Fog Night). Browser QA 430x932: planted mature Wick-Reed + two Moon-Bloom on the Overworld at 10:03 PM — heads render amber/blue, crop lights glow in the night pass, HUD reads SAFE inside the Wick-Reed ward; a fog-night phase edge in the browser produced five raid monsters and the fog-night toast with no console errors.
- **Observed C# Behavior**
Nothing maps to it - the light crops and fog-night system are the demo's own layer over the ported crop/terrain/AI code.
- **Why It Looks Like a Bug**
A reader sees patches of `extraLights` threaded through the HUD, monster AI, spawn gates and light pass, plus a raid cap that changes from 3 to 5 on some nights. Intentional: crop lights are ephemeral dynamic lights derived from live HoeDirts (never persisted, so no save schema change), and Fog Night is a deterministic every-third-night event with an explicit counter-play (light the crops).
**JS Preservation Note**
Keep `cropLightsFor` pure and derived (never mutate crops/terrain or push into `lightRegistry.lights`); keep Moon-Bloom night-only/soft and Wick-Reed always/hard, radius 2.5. Keep `extraLights` in both LightRegistry safety queries and in HUD + `worldCtx` + spawn gates + light draw. Keep the Fog Night raid cap at 5 only when `fogNightAt` is active, keep the two fog crawlers on unlit clear Homestead-field tiles at least 4 tiles from the farmer, and keep the 58-minute / every-third-night math aligned with existing tests.

### Q-188: M11 Beacon Story - relight vision cards, two-day town afterglow, fog thinning, the Field Notes journal and the Take-the-Watch ending (demo narrative/UI; no save bump)

- **Phase:** Milestone 11 (Roadmap item 2 - make the Beacons story beats, not checklist items)
- **Category:** Demo Simplification
- **C# Source:** none - story/UI/derived presentation. No ported simulation rule changes; all new data derives from existing save fields plus runtime-only markers.
- **JS Port:** -> **Beacon visions** (`games/harvest-hollow/render/BeaconVisionOverlay.js`, new): exports frozen `BEACON_VISIONS` keyed `homestead`/`woods`/`mine` — each `{ id, kicker, title, body, art }` with an inline pixel-art SVG vignette (480x200, crispEdges): The Hearth-Flame (old highway waystation / first wardens' threshold), The Grove-Flame (the grove promise / watching eyes in the fog), The Deep-Flame (three flames agree / the way out opens). `createBeaconVisionOverlay({ engine, onClose })` is DOM-safe (null without `document.body`), pauses under `'vision'`, closes on tap / Continue button / Enter / Space / E / Escape (swallows other keys), z-index 62. `game.js` creates it with the overlays; `tryRelightBeacon` sets `state.beaconAfterglow = { day: daysPlayed, beaconId }` and calls `beaconVisionOverlay?.open(beaconId)` AFTER the toast; headless stays unpaused. Closes in `showTitle` and `SNAPSHOT_IMPORTED`; included in the overlay layer's `isOverlayOpen`. -> **Fog thinning** (`render/NightFogLayer.js`): optional `fogThin` read (0..1) scales band/veil/bank alpha by `1 - 0.30 * clamp(thin)` (10% per lit Beacon, max 30% at 3/3); `game.js` passes `fogThin: () => litBeaconLights().length / 3` (works with M10 `fogBoost`: boosted days still thicker). -> **Town afterglow** (`js/npcs/selectDialoguePool.js` + `js/npcs/townsfolkData.js` + `render/DialogueOverlay.js`): `POOL_PRIORITY` becomes `lockedDoorKnock > firstMeeting > beaconReactions > afterBeacon > preCurfewWarning > daytimeChatter`; each townsfolk carries a 2-line frozen `afterBeacon` pool (Gideon/Clara/Vance/Marge reactions to a recently lit Beacon); `selectDialoguePool` reads `context.afterBeacon`; `DialogueOverlay.open` forwards `context.afterBeacon`; `game.js` tracks runtime-only `state.beaconAfterglow` and `beaconAfterglowActive()` (`0 <= daysPlayed - day <= 2`), passed on face-to-face talk and locked-door knock opens; cleared on `showTitle`, `SNAPSHOT_IMPORTED` and the KeyR fresh-run reset (never serialized). -> **Field Notes** (`js/progression/fieldNotes.js`, new pure): `buildFieldNotes({ progression, beacons, daysPlayed, errands, npcs, recipes, hint })` returns `{ subtitle, mystery:{heading,lines}, lead:{heading,text}, beacons:{heading,rows}, people:{heading,rows,metCount}, recipes:{heading,items} }`: mystery lines by lit count (0/1/2/3) and ending (drive-out / endless / long-watch); lead = `nextLead(...)` (Days 2–5 Beacon recipes) falling back to `objective(...)`; the three Beacon rows use `BEACON_LEADS` details when dark and lit descriptions when burning; people rows carry all four townsfolk with their persisted `met` flag; recipes combine known crafting recipe names with Vance's persisted `taught` ids mapped through `TOWNSFOLK.vance.shop.special.recipes` labels (deduped, raw-id fallback). `render/FieldNotesOverlay.js` (new, DOM-safe) renders the model on every open in a centred scrollable card (z-index 58, >= 44px X/Close, mystery / next lead / Beacon marks / met-people list with a gentle "No one yet" line / recipes bullets); pauses under `'notes'`; closes on Escape/N/Enter/Space, backdrop tap, X or Close. `game.js` creates it, exposes `readFieldNotes` from live session/player (`player.craftingRecipes.keys()`), `openFieldNotes()` (opens notes FIRST then closes the pause menu so the engine never unpauses between cards), `toggleFieldNotes()`; `touch/PauseOverlay.js` gets an optional `onFieldNotes` row `Field Notes` before `Replay intro`; new `KeyN` in `constants.js` `HOTKEY_CODES` and a hotkey case toggle Field Notes from live play; desktop title legend mentions `N field notes`; included in `isOverlayOpen`, `showTitle`, `SNAPSHOT_IMPORTED`; `game` exposes `fieldNotesOverlay/openFieldNotes/toggleFieldNotes/beaconAfterglowActive/beaconVisionOverlay`. -> **Alternative ending** (`js/progression/hollowProgression.js`): `chooseEpilogue(progression, 'takeWatch')` sets `gameWon = true`, `endlessMode = true` and runtime-only `ending = 'watch'` (never serialized — a reloaded watch save reads as Endless); `buildRunSummary` returns `'Harvest Hollow — The Long Watch'` with `'The road is open. Vance drove out at dawn; you kept the watch.'` when `progression.ending === 'watch'`; existing drive-out/endless titles and lines unchanged. `render/EpilogueOverlay.js`: new `onTakeWatch` callback, `[W]` key in the epilogue phase, three real touch/mouse buttons on the epilogue card (`Drive Out [D]`, `Take the Watch [W]`, `Stay in the Hollow [S]`) and two on the credits card (`Stay in the Hollow [S]`, `Return to Title [T]`) — >= 44px tall, wrapping row, card `minWidth` replaced by `min(600px, calc(100vw - 24px))` + `pointerEvents: 'auto'` so phones can finally make the choice without a keyboard; `game.js` passes `onTakeWatch` (chooseEpilogue + toast); copy and prompt list the third choice. No save-format bump.
- **Locked by Test:** `tests/verify-milestone11.mjs` (5 checks): Beacon visions data (three distinct Hearth/Grove/Deep lore cards, inline SVG, frozen keys, DOM-safe null factories); Field Notes model (mystery 0/1/2/3 flames + drive-out/endless/watch endings, lead precedence, Beacon rows using BEACON_LEADS, people met count, recipe+lesson mapping/dedupe/raw fallback, subtitle, safe default call); dialogue afterglow (POOL_PRIORITY order, 2+ line `afterBeacon` pool on every townsfolk, priority vs near-beacon/first-meeting/locked-door/daytime, rotation); fog thinning (1 flame < 0 flames, 3 flames < 1, 3/3 ≈ 70%, 0 = baseline, >1 clamps, NaN ignored, fogBoost still thickens); alternative ending (takeWatch flags, Long Watch title/lines, driveOut/stay/invalid unchanged, fresh bag has no ending marker). `tests/verify-npcs.mjs` updated for the six-pool order and afterBeacon priority. Review-hardening pins added in the same files: Drive Out clears a stale runtime `ending` marker (`chooseEpilogue('driveOut')`); a pinned errand outranks the next-lead hint in Field Notes (matching HUD/Map precedence); a known "Torch" recipe absorbs the duplicate Torch lesson label; `fogBoost + fogThin(1)` compose at `1.55 * 0.70`; and `tests/verify-engine.mjs` - "M11 Beacon Story: vision and Field Notes overlays are headless-safe null; beaconAfterglowActive covers the 2-day window and clears on title" (both DOM overlays null headless, afterglow elapsed -1/0/1/2/3 boundaries, showTitle clears it). Browser QA 430x932: real Beacon #1 relight at (17,33) facing the brazier (materials injected) opened the Hearth-Flame vision card paused under `'vision'`, Space closed and resumed; N opened Field Notes with the day/Beacon/people subtitle, mystery, next lead, Beacon rows and Torch recipe (no console errors); the pause menu's Field Notes row opened the same journal and closed the pause card; the Highway Exit epilogue showed all three buttons, Take the Watch flipped `ending:'watch'`, the credits rendered The Long Watch title + line, and Stay closed the card.
- **Observed C# Behavior**
Nothing maps to it - the source's title/menu/epilogue presentation is unported; this is the demo's own story layer over the existing Beacon/relationship/emergency flags.
- **Why It Looks Like a Bug**
A reader sees a runtime-only `beaconAfterglow` / `ending:'watch'` marker that is deliberately absent from the serializer, plus whisper-thin coupling from `game.js` into the light, dialogue, pause and epilogue cards. Intentional: M11 is narrative/presentation derived from existing save fields; a reloaded save simply loses the two-day dialogue afterglow and reads a watch run as Endless — no save-format bump and no migration.
**JS Preservation Note**
Keep `buildFieldNotes` pure and derived (never read or write save fields directly); keep `BEACON_VISIONS` inline-SVG/frozen and the vision card DOM-safe null headless; keep `POOL_PRIORITY` with `afterBeacon` between `beaconReactions` and `preCurfewWarning` plus the 2-line `afterBeacon` pool on every townsfolk; keep the fog-thinning clamp at 10% per flame / 30% max; keep `openFieldNotes()` opening the notes before closing the pause menu and `FieldNotesOverlay` >= 44px touch targets; keep the epilogue's DOM buttons (the only touch path to the ending choice) and the Long Watch summary lines gated on `progression.ending === 'watch'` without serializing it.
