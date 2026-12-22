/**
 * constants.js — Harvest Hollow's shell-side constants and vocabulary.
 *
 * Everything here is demo shell state: the coordinate-space contract (SIM / ART / PIXEL_ZOOM /
 * VIEW_SCALE), the farm's tile vocabulary, the hotbar's shape, the day's clock, the hotkey map, and
 * the two small formatters the HUD reads. None of it is ported simulation code — the ported
 * constants live under `src/js/` and cite their C# lines; this file is the shell's own.
 *
 * @module constants
 */
import { SOURCE_TILE_SIZE } from '../../js/constants.js';
import { Crop } from '../../js/crops/Crop.js';
import { Tree } from '../../js/terrain/Tree.js';
// Milestone 2: the day clock's vocabulary now lives headless in `js/lighting/HollowClock.js` —
// this file re-exports it so the shell keeps one import path for the day's constants.
import {
  DAY_START_MINUTE, DAY_END_MINUTE, SECONDS_PER_DAY,
  AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, MIDNIGHT_MINUTE, minutesPerSecond,
} from '../../js/lighting/HollowClock.js';

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

/**
 * Source-scale pixels per tile — every simulation coordinate (tiles→px, bounding boxes, speeds, camera
 * bounds) lives in this space. Stardew runs `tileSize = 64` (`Game1.cs` L103), and every ported constant
 * in this project is authored in those pixels, so the sim adopts the source's scale outright (Phase 11.0).
 */
const SIM_TILE = SOURCE_TILE_SIZE;
/** Painted pixels per tile: the placeholder art and the terrain cache are drawn at the source's sprite scale. */
const ART_TILE = 16;
/** How many sim px one painted px covers — the source's `pixelZoom` (`Game1.cs` L101), inverted for the renderer. */
const PIXEL_ZOOM = SIM_TILE / ART_TILE;
/** The renderer's world scale: sim px drawn into logical px. Applied once, as a wrapper around `world.draw`. */
const VIEW_SCALE = 1 / PIXEL_ZOOM;
/** Farm size, in tiles. 6144x4608 sim pixels — larger than the view, so it scrolls. */
const MAP_TILES_X = 96;
const MAP_TILES_Y = 72;

/**
 * Field-of-view zoom range and step, as multiples of the auto-fit framing (`engine.view.fitScale`) that
 * the window boots at: `1` is the authored view, `0.5` is a far-out view that takes in the whole farm,
 * `4` is close enough to count individual tiles. The multiples are relative rather than absolute because
 * the fit differs from window to window, and `-` / `=` / `0` should travel the same distance everywhere.
 *
 * The canvas never changes size when these move (the view runs in fill mode, see `startGame`): a bigger
 * multiple means fewer visible world pixels and bigger art, a smaller one means more of the world.
 */
const ZOOM_STEP = 1.25;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;

/**
 * Walk/run stats come from `Farmer.setRunning` (`Farmer.cs` L9128-9135): `speed = 2` walking,
 * `speed = 5` running. `Farmer` owns those numbers and switches them when the Run key changes; the
 * HUD just reports `player.speed` so the number on screen is the number in the ported formula.
 */
/** Height of the placeholder farmer art, measured up from the bounding box's bottom edge. */
const PLAYER_ART_HEIGHT = 14;
// Milestone 2: the day is now 6:00 AM → 2:00 AM (minutes 360 → 1560) over 600 real seconds —
// `DAY_START_MINUTE`, `DAY_END_MINUTE` and `SECONDS_PER_DAY` are imported from
// `js/lighting/HollowClock.js` above and re-exported at the bottom of this file, so the headless
// clock math and the shell share one source of truth. Collapse when the clock hits 1560.

// There is no energy, water-tank or swing-cost constant in this file any more, and the reach helper that
// used to need one is gone too. Phase 5B moved all four onto the ported classes: energy is
// `Farmer.stamina` with `Farmer.maxStamina` behind it (Farmer.cs L532 / L599), the tank is
// `WateringCan.waterLeft` with `waterCanMax` behind it (WateringCan.cs L21-23), what a swing costs is
// decided inside `doFunction` (Hoe.cs L56-59, WateringCan.cs L167-170), and how far an aim may travel is
// `Utility.withinRadiusOfPlayer` (Utility.cs L4118), ported as `Character.aimIsReachable`.

/**
 * Farmer's spawn tile. `FarmWorld.generate()` guarantees the 7x7 around it is walkable grass, so a
 * scattered tree can never swallow the player at boot or after `R`.
 */
const SPAWN = Object.freeze({ tx: 62, ty: 40 });

/**
 * The crop catalogue, standing in for the game's `Data/Crops` content asset — `Crop.javaToDictionary`
 * (L181-246) loads that one, `Crop.tryGetData` reads it, and it is keyed by the *seed* item, which is
 * why the entry below is 472 (parsnip seeds) and not 18 (the parsnip it grows). Only the fields
 * {@link Crop} and {@link HoeDirt} consult are filled in; the numbers are this demo's own.
 */
const CROP_DATA = Object.freeze({
  // The key doubles as the seed item ID: `HoeDirt.plant` L538-539 resolves the item it was handed and
  // looks that up verbatim, and `Crop.resolveSeedId` has no mixed-seed bags to expand here.
  472: Object.freeze({
    name: 'Parsnip',
    // `DaysInPhase`: how many watered days each visual step takes. `Crop` appends its own
    // `finalPhaseLength` sentinel to this, and that sentinel is what stops a mature crop advancing.
    daysInPhase: [1, 1, 1, 1],
    // `Seasons`: what `Crop.IsInSeason` and `HoeDirt.plant` match `location.getSeason()` against.
    seasons: ['spring'],
    // `HarvestItemId`, plus the price and farming experience the game takes from `Data/Objects` and
    // `Farmer.gainExperience`.
    harvestItemId: 18,
    harvestName: 'Parsnip',
    price: 35,
    experience: 7,
    // `HarvestMethod`. Parsnip is `Grab`: one pull takes the whole plant, so the tile goes back to bare
    // soil. `Scythe` is the regrowing berries and hay crops.
    harvestMethod: 'grab',
    // `IsRaised`: a trellis crop, which blocks walking under it.
    isRaised: false,
  }),
  // Milestone 3: the autumn crops. The game boots in Autumn (the Hollow's short farming season), so
  // these are the two crops a fresh run can actually sow — Clara sells both seed bands. Same shape as
  // the parsnip above; the key is again the *seed* item id (951 / 953) and `harvestItemId` the crop it
  // grows (950 / 952), matching the `(O)950`+ band in `ruleset/itemCatalog.js`. Both are `Grab`.
  951: Object.freeze({
    name: 'Turnip',
    daysInPhase: [1, 1, 1, 1],
    seasons: ['fall'],
    harvestItemId: 950,
    harvestName: 'Turnip',
    price: 50,
    experience: 7,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  953: Object.freeze({
    name: 'Golden Squash',
    daysInPhase: [1, 1, 1, 1, 1], // a longer crop than the turnip — the errand ingredient earns its wait
    seasons: ['fall'],
    harvestItemId: 952,
    harvestName: 'Golden Squash',
    price: 120,
    experience: 10,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  // Milestone 5: the Hollow's three new crops. The consult's Q-8 rule shapes them — ALL THREE are
  // sowable in all four seasons (the endless rollovers never wither a field mid-contract), and
  // the parsnip above stays spring-only because the M1 pins read it. The key is again the *seed*
  // item id (961 / 963 / 964) and `harvestItemId` the crop it grows (960 / 962 / 959) — moon-bloom
  // harvests into the SAME `(O)959` the Deep-Dweller drops, so the crop is an additional source of
  // one currency, not a second item. `nightHarvestOnly` (moon-bloom only) is READ by the shell's
  // pure gate `js/crops/harvestGates.js` before the engine's harvest arm — `Crop`/`HoeDirt` never
  // see it (Q-148 discipline: the ported crop classes stay untouched).
  961: Object.freeze({
    name: 'Sun-Flax',
    daysInPhase: [1, 1, 1], // three watered days — the pressing crop pays in two oil's worth of flax
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 960,
    harvestName: 'Sun-Flax',
    price: 60,
    experience: 8,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  963: Object.freeze({
    name: 'Amber-Seed',
    daysInPhase: [1, 1, 1, 1], // four watered days — the slow resin crop, the amber press's input
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 962,
    harvestName: 'Raw Amber',
    price: 100,
    experience: 12,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  964: Object.freeze({
    name: 'Moon-Bloom',
    daysInPhase: [1, 1], // two watered days — fast, but it only opens after dark
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 959,
    harvestName: 'Moon-Bloom',
    price: 150,
    experience: 15,
    harvestMethod: 'grab',
    isRaised: false,
    // The night-harvest gate: `harvestGates.canHarvestCrop` blocks the harvest before nightfall
    // (19:30). Uprooting stays always-allowed — the gate is on HARVEST only (Q-2).
    nightHarvestOnly: true,
  }),
  // Milestone 9: the two survival-coupled crops (Q-165). Wick-Reed is the fuel crop — 2 harvests
  // press into 2 Lantern Oil at the Old Mill (2 days); Ember-Beet is the mine-dive stamina ration
  // (+45 stamina / +10 health, 3 days) and its 50g/80g pricing leaves Golden Squash the top cash
  // crop at 12g/day. Both are all-season like the M5 band and keyed by their seed ids 966 / 968.
  966: Object.freeze({
    name: 'Wick-Reed',
    daysInPhase: [1, 1], // two watered days — the quick fuel crop
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 967,
    harvestName: 'Wick-Reed',
    price: 45,
    experience: 6,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  968: Object.freeze({
    name: 'Ember-Beet',
    daysInPhase: [1, 1, 1], // three watered days — the stamina ration for deeper mine runs
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 969,
    harvestName: 'Ember-Beet',
    price: 80,
    experience: 12,
    harvestMethod: 'grab',
    isRaised: false,
  }),
  // M19 (Q-197): the Dusk Gamble crop. Duskbell is a two-day, all-season, high-risk night-bloom:
  // picked the moment it matures it is the safe 70g Duskbell (971); left ONE more night it gambles
  // at the day rollover — under a stationary light it blooms into a 220g Duskbell Bloom (972),
  // in the dark (or under a Storm Night sputter) it withers to a 6g Hollow Husk (973). The gamble
  // itself lives in the pure `js/crops/duskGamble.js`; this row only pins the growable stats, and
  // its `price` is the safe harvest's (the shell reads the verdict's own price at pick time).
  // Keyed by seed id 970; harvestItemId 971.
  970: Object.freeze({
    name: 'Duskbell',
    daysInPhase: [1, 1], // two watered days
    seasons: ['spring', 'summer', 'fall', 'winter'],
    harvestItemId: 971,
    harvestName: 'Duskbell',
    price: 70,
    experience: 10,
    harvestMethod: 'grab',
    isRaised: false,
  }),
});

// `Crop.tryGetData` reads the static table exactly where the source reads its loaded asset, so this is
// the one line that makes seeds plantable.
Crop.cropData = CROP_DATA;

/**
 * The wild-tree catalogue, standing in for `Data/WildTrees` — the asset the source loads through
 * `DataLoader` (StardewValley.TerrainFeatures/Tree.cs L252-279, unported; `WildTreeData.cs` does not exist in `Source Code/`).
 * {@link Tree.wildTreeData} is the same static-table shape {@link Crop.cropData} uses, keyed by the
 * tree type id ({@link Tree}'s `BUSHY_TREE`/`LEAFY_TREE`/`PINE_TREE`, StardewValley.TerrainFeatures/Tree.cs L45-51).
 *
 * The seed item ids are the only web-verified facts (Acorn `(O)309`, Maple Seed `(O)310`, Pine Cone
 * `(O)311`); every other value is this demo's content choice — the leafy/stump flags below follow
 * the trees' real-world behaviour (oak and maple drop their leaves in winter, pine stays green),
 * and the drop chances are pinned in `references/quirks.md` next to the Phase 12 entries. The
 * `GrowthChance`/`FertilizedGrowthChance`/`SeedSpreadChance` numbers match the ported defaults
 * (Tree.js L1013-1014, L1032), so omitting them would behave the same — they are spelled out so
 * the table reads as a complete contract.
 */
const WILD_TREE_DATA = Object.freeze({
  // Oak — `Tree.bushyTree` (StardewValley.TerrainFeatures/Tree.cs L45).
  1: Object.freeze({
    DropWoodOnChop: true, // StardewValley.TerrainFeatures/Tree.cs L526-534: the wood debris arm
    DropHardwoodOnLumberChop: true, // StardewValley.TerrainFeatures/Tree.cs L541-547: the Forestry-profession hardwood rolls
    ChopItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L548-572: resolves through the unported ItemQueryResolver (Tree.js stub) — empty keeps the arm honest
    SeedOnChopChance: 0.75, // StardewValley.TerrainFeatures/Tree.cs L577-581: gated on Foraging >= 1 (Tree.js L629)
    SeedItemId: '(O)309', // Acorn — web-verified
    SeedDropItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L671-690: tryGetDrop stub table
    ShakeItems: Object.freeze([]), // StardewValley.TerrainFeatures/Tree.cs L720-730: tryGetDrop stub table
    SeedOnShakeChance: 0.05, // StardewValley.TerrainFeatures/Tree.cs L945: the shake-loose-seed roll
    IsLeafy: true,
    IsLeafyInWinter: false, // bare in winter (Tree.js L910-916)
    IsLeafyInFall: true, // leafy through fall (Tree.js L911-914)
    GrowsInWinter: false, // Tree.js L866
    IsStumpDuringWinter: false, // Tree.js L1019-1021
    GrowsMoss: false, // Tree.js L1097 — the moss arm stays test-only in the demo
    GrowthChance: 0.2, // Tree.js L1013 (the ported default)
    FertilizedGrowthChance: 1, // Tree.js L1014 (the ported default)
    SeedSpreadChance: 0.15, // Tree.js L1032 (the ported default)
  }),
  // Maple — `Tree.leafyTree` (StardewValley.TerrainFeatures/Tree.cs L48). Same shape as the oak, its own seed.
  2: Object.freeze({
    DropWoodOnChop: true,
    DropHardwoodOnLumberChop: true,
    ChopItems: Object.freeze([]),
    SeedOnChopChance: 0.75,
    SeedItemId: '(O)310', // Maple Seed — web-verified
    SeedDropItems: Object.freeze([]),
    ShakeItems: Object.freeze([]),
    SeedOnShakeChance: 0.05,
    IsLeafy: true,
    IsLeafyInWinter: false,
    IsLeafyInFall: true,
    GrowsInWinter: false,
    IsStumpDuringWinter: false,
    GrowsMoss: false,
    GrowthChance: 0.2,
    FertilizedGrowthChance: 1,
    SeedSpreadChance: 0.15,
  }),
  // Pine — `Tree.pineTree` (StardewValley.TerrainFeatures/Tree.cs L51). Evergreen: leafy in winter and fall alike.
  3: Object.freeze({
    DropWoodOnChop: true,
    DropHardwoodOnLumberChop: true,
    ChopItems: Object.freeze([]),
    SeedOnChopChance: 0.75,
    SeedItemId: '(O)311', // Pine Cone — web-verified
    SeedDropItems: Object.freeze([]),
    ShakeItems: Object.freeze([]),
    SeedOnShakeChance: 0.05,
    IsLeafy: true,
    IsLeafyInWinter: true, // the evergreen arm (Tree.js L910)
    IsLeafyInFall: true,
    GrowsInWinter: false,
    IsStumpDuringWinter: false,
    GrowsMoss: false,
    GrowthChance: 0.2,
    FertilizedGrowthChance: 1,
    SeedSpreadChance: 0.15,
  }),
});

// `Tree.tryGetData` reads the static table exactly where the source reads its loaded asset, so this
// is the one line that makes the scattered trees felling-able (Phase 12).
Tree.wildTreeData = WILD_TREE_DATA;

/**
 * The hotbar's tool slots, in slot order — `Farmer.itemsAndTools` (Farmer.cs L1745-1758) for the six
 * slots the demo names. Each entry is a real {@link Tool} from `Tool.js`, so the swing rules are the
 * ported ones; the display fields are the demo's own, for the HUD chip and the swing arc's colour.
 *
 * Milestone 3: the unified inventory puts the hotbar at slots 0-7 of `Farmer.items` and the backpack
 * at 8-25, so this list is the *tool* half of the hotbar, not all of it — slots 6 and 7 are item
 * slots with no tool name. The seed slot's old `Tool` subclass fudge is gone: seeds are stackable
 * {@link Item}s now, sown through `Player#sowSeeds` (the instant-use path `Game1.tryToPlaceItem`
 * actually is); {@link SeedTool} is kept only as the exported class whose refusals
 * `Player#sowSeeds` still answers verbatim.
 */
const TOOL_ORDER = ['hoe', 'can', 'seeds', 'pickaxe', 'axe', 'sword'];

/**
 * The seed each sowing slot hands to `HoeDirt.plant` (L522), keyed by slot. Must be a {@link CROP_DATA} key.
 *
 * Milestone 3: the game boots in **Autumn**, so the starter sowing slot sows the turnip (`951`) — a fall
 * crop a fresh run can actually plant — rather than the spring-only parsnip. Clara sells both the turnip
 * and golden-squash seed bands; this is only what the hotbar starts holding.
 */
const SEED_FOR_TOOL = Object.freeze({ seeds: '951' });

/**
 * Slot metadata for the HUD chip and the swing arc. The `id` doubles as `player.tool`, the field the hotbar
 * keys and the tests read, so switching slots is one assignment plus `player.currentTool`.
 */
const TOOLS = Object.freeze({
  hoe: { id: 'hoe', name: 'Hoe', color: '#c9a36a' },
  can: { id: 'can', name: 'Watering Can', color: '#6fb7d8' },
  // Milestone 3: the Autumn boot sows the turnip band (`SEED_FOR_TOOL.seeds = '951'`), so the chip
  // names the seed the slot actually holds.
  seeds: { id: 'seeds', name: 'Turnip Seeds', color: '#a9d168' },
  pickaxe: { id: 'pickaxe', name: 'Pickaxe', color: '#9c9a95' },
  axe: { id: 'axe', name: 'Axe', color: '#b0623a' },
  // Phase 13: the mine's weapon slot — `MeleeWeapon` (MeleeWeapon.cs L128-140), the rusty-sword stats
  // (2-5 damage, knockback 1, crit 0.02 ×3). Slot 6, `Digit6`; the first five slots are untouched.
  sword: { id: 'sword', name: 'Rusty Sword', color: '#b3aa9e' },
});

/** Tile ids. Mirrors the "one int per cell" shape of `Game1.currentLocation.map`. */
const TILE_TYPE = Object.freeze({
  GRASS: 0,
  PATH: 1,
  SOIL: 2,
  WATER: 3,
  SAND: 4,
  /**
   * Step 5: the one-tile Farm -> Mine marker `FarmWorld.generate()` paints at the top of the path.
   * Walkable and not farmable (the farmer stands at the mouth); `renderTerrain()` bakes it as a
   * distinct cave opening, and `tryInteract` next to it dispatches the warp.
   */
  MINE_ENTRANCE: 5,
  // Milestone 1 (Harvest Hollow world topology): the vocabulary the Hollow zones speak on top of the
  // farm's six. `FLOOR` is interior boards, `WALL` is a building facade / interior wall (solid, like
  // water), `DOOR` is the one walkable tile in a wall or perimeter ring (a door or a trail mouth),
  // and `MIST` is the fog the highway and the glades are made of — walkable like grass
  // (`HollowMap.getTile` answers `null` for it), painted as fog; the highway mist doubles as the
  // loop warp's trigger. Only `HollowMap` reads these; the farm's `FarmMap` never sees them.
  FLOOR: 6,
  WALL: 7,
  DOOR: 8,
  MIST: 9,
});

const COLORS = Object.freeze({
  grass: ['#4a7d3a', '#52893f', '#3f6e33'],
  grassFleck: '#67a34e',
  path: '#8a7150',
  pathSpeck: '#9c8362',
  soil: '#6b4a2c',
  tilled: '#7d5735',
  watered: '#553a24',
  water: '#2f6ba3',
  waterShallow: '#3f83bb',
  sand: '#c2a877',
  trunk: '#5b3a22',
  canopy: ['#2f5f2a', '#376b2e', '#285225'],
  rock: '#7c7a76',
  rockHi: '#9c9a95',
  entranceDark: '#221a10',
  playerShirt: '#3f6fb5',
  playerPants: '#2f3a55',
  playerSkin: '#e0a578',
  playerHat: '#b4552f',
  crop: '#69c94b',
  cropHead: '#f2e2a8',
  // Phase 13: the mine's monster art and the combat HUD's health bar.
  slimeBody: '#5aa63c',
  slimeHi: '#82c95e',
  healthBar: '#d9534f',
  // M4: the four mine archetypes — one palette each (body / accent), read by `paintMonsterArt`
  // in place of `instanceof` (the nominal `archetype` tag, Rule 4).
  crawlerBody: '#5e3d8f', // Blight-Crawler: blighted violet
  crawlerEye: '#ff5d5d',
  wispBody: '#a8ecff', // Wisp-Lure: pale lure cyan
  wispGlow: '#e8fbff',
  hollowedBody: '#41414c', // The Hollowed: hollow grey
  hollowedEye: '#e8e8f0',
  dwellerBody: '#7a4a2a', // Deep-Dweller: deep rust
  dwellerEye: '#ffb03a',
  // Q-172: The Wailer — a tall, bone-pale figure in wet rags with a screaming maw.
  wailerBody: '#b8b2a6',
  wailerShade: '#6f6a64',
  wailerRag: '#2f3440',
  wailerEye: '#e8f0d8',
  wailerMaw: '#d8c8a0',
  torchAsh: '#4a443c', // M4: the snuffed torch's ash puff (the `torchSnuffed` AI event's burst)
  chestBody: '#8a5a2b',
  chestLid: '#a5713a',
  chestTrim: '#5b3a22',
  chestDark: '#3a2415',
  binBody: '#7a4f28',
  binLid: '#9c6a35',
  binTrim: '#4f3220',
  binDark: '#33200f',
  binGoods: '#d8b45a',
  // Milestone 1: the hollow zones' baked terrain vocabulary — plank walls, floorboards, doorways
  // and the highway fog. Read by `hollowWorld.js`'s terrain bake only.
  wall: '#6b5a45',
  wallHi: '#7d6b52',
  floor: '#9c7e5a',
  floorHi: '#a98a64',
  floorLine: '#8a6d4b',
  door: '#3a2a1c',
  doorFrame: '#8a6d4b',
  mist: '#c3ccd4',
  // Milestone 2: the night palette. `night` is the darkness tint the 'light' buffer fills with
  // (alpha = darknessAt * 0.82 via HollowClock), `lamp` is the warm amber every lit source punches
  // and glows with (lantern, torch, lit windows, beacons), and `fog` is the night fog band tint.
  night: '#0b1026',
  lamp: '#ffb85c',
  fog: '#141a30',
});

/** Hotkey codes handled outside the polling path (they must work while paused). */
// Every code handled in the hotkey switch below must appear here: the listener early-returns on codes
// that are absent, so a case without an entry here is dead code (this once silently ate `KeyP`).
// Milestone 9: 'Tab' toggles Vance's road map (guarded so it only opens from live play).
const HOTKEY_CODES = ['Escape', 'KeyP', 'Tab', 'KeyN', 'F2', 'F3', 'F4', 'F5', 'F6', 'F8', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Minus', 'Equal', 'Digit0', 'Backquote', 'KeyR', 'KeyB', 'KeyT', 'KeyM', 'KeyF', 'KeyG', 'KeyH', 'KeyO', 'KeyQ', 'KeyZ', 'KeyL', 'KeyK', 'KeyI', 'KeyJ', 'KeyU'];

/** Movement + tool codes, polled through `InputManager`'s action bindings. */
const POLLED_CODES = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight', 'KeyC', 'KeyE',
  // `Keys.X` — the source's action/interact button, the default binding of `Options.actionButton`
  // (Options.cs L728-732). The work system polls it as the interact press (Game1.cs L11280+).
  'KeyX',
  // Milestone 3: browse the counter of a townsfolk within a tile. Polled by the work system like
  // `KeyX`/`KeyC` (the counter's own listener folds first while it is open), so the code must be
  // tracked here or the press never reaches the polling queue — the browser verification caught
  // exactly that: an untracked code is dropped by `InputManager._handleKey` before the queue.
  'KeyV',
];

/**
 * Harvest Hollow's action bindings, handed to `InputManager` through `codeToAction` (Phase 1:
 * the engine's defaults stay generic; the game owns its full map). The action names are what the
 * ported classes poll — `Farmer` reads `'Up'`/`'Right'`/`'Down'`/`'Left'`/`'Run'` — and the rest
 * mirror the shell's own polled vocabulary (`Space`/`KeyE` interact, `KeyC` examine). Merged over
 * the engine defaults, so a binding named here wins over the generic one.
 */
const CODE_TO_ACTION = {
  Up: ['KeyW', 'ArrowUp'],
  Down: ['KeyS', 'ArrowDown'],
  Left: ['KeyA', 'ArrowLeft'],
  Right: ['KeyD', 'ArrowRight'],
  Run: ['ShiftLeft', 'ShiftRight'],
  UseTool: ['Space', 'KeyE', 'LeftMouse'],
  Examine: ['KeyC'],
  Menus: ['Escape'],
  Scroll: ['MouseWheel'],
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/**
 * @param {number} minutes
 * @returns {string} "6:20 AM" style clock, matching `Game1.timeOfDay` + `game1.dayOfMonth`.
 */
function formatClock(minutes) {
  const total = Math.floor(minutes) % (24 * 60);
  const h24 = Math.floor(total / 60);
  const mm = String(total % 60).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${suffix}`;
}

/** `'spring'` -> `'Spring'`, for the one place a season name is shown to the player. */
function cap(text) {
  return String(text).charAt(0).toUpperCase() + String(text).slice(1);
}

/**
 * Milestone 3: the season display names. The internal `SEASON` keys stay lowercase (`'fall'`), but the
 * fiction the player reads spells the farming season **Autumn** — the HUD's date line, the title card
 * and the boot toast all route through this map, falling back to {@link cap} for anything unlisted.
 * Only the rendering changes; `CROP_DATA.seasons`, `GameLocation.season` and `WorldDate.seasonKey`
 * all keep speaking the lowercase keys.
 */
const SEASON_DISPLAY = Object.freeze({ spring: 'Spring', summer: 'Summer', fall: 'Autumn', winter: 'Winter' });

/**
 * Back-layer tile for the pond, and for the space outside the farm. `GameLocation.isCollidingPosition`
 * treats the *presence* of a `Passable` key on the Back layer as impassable (`GameLocation.cs` L2780-2803) —
 * that is how the shipped maps mark water and cliffs — so this is one of the two solid-tile vocabulary
 * the ported collision code speaks (the other is {@link WALL_TILE}, the same marker without the `Water`
 * key). It is frozen because the location asks for tiles thousands of times a frame and never writes to them.
 *
 * `Water` is the second half of what this tile is for: {@link GameLocation#canRefillWateringCanOnTile}
 * (L2299-2303) reads exactly this property before it lets the can drink, and `GameLocation.isWaterTile`
 * (L13228-13235) reads it for the paddy check. The farm overrides `isWaterTile` from its own tile ids, so
 * the property is consistency with the shipped maps rather than a second source of truth — but it is the
 * source's own key, which is why the demo's water carries it.
 */
const WATER_TILE = Object.freeze({
  properties: Object.freeze({ Passable: 'true', Water: 'true' }),
  indexProperties: Object.freeze({}),
});

/**
 * Back-layer tile for a solid wall: the hollow zones' ring border and the interior shells. Same blocking
 * marker as {@link WATER_TILE}, deliberately **without** the `Water` key — the wall must not become a
 * watering-can refill source, and {@link GameLocation#canRefillWateringCanOnTile} (L2299-2303) reads the
 * `Water` property directly off whatever `getTile` answers, so sharing WATER_TILE here would let the
 * farmer refill from every wall in the zone.
 *
 * The value is never read: on the Back layer the mere *presence* of the `Passable` key blocks, in
 * `isTilePassable` (L2902-2905) and in the collision corner scan (L2778-2803) alike. `'false'` is written
 * because it reads correctly even for a caller who misreads the quirk as value-based — every reader in
 * this port tests presence (`hasKey` / `!= null`), never the string.
 */
const WALL_TILE = Object.freeze({
  properties: Object.freeze({ Passable: 'false' }),
  indexProperties: Object.freeze({}),
});

/**
 * Back-layer tile for everything the farmer can work: grass, the path, the soil. `Diggable` is written with
 * an **empty value**, because that is how the shipped maps write it — `doesTileHaveProperty`
 * (L13190-13193) reports a key by returning its value, and `Hoe.DoFunction` (Hoe.cs L86) tests that against
 * `null`, never for truth. A `Diggable: 'false'` tile is still diggable in Stardew, and so is this one.
 */
const DIGGABLE_TILE = Object.freeze({
  properties: Object.freeze({ Diggable: '' }),
  indexProperties: Object.freeze({}),
});

export {
  SIM_TILE, ART_TILE, PIXEL_ZOOM, VIEW_SCALE,
  MAP_TILES_X, MAP_TILES_Y,
  ZOOM_STEP, ZOOM_MIN, ZOOM_MAX,
  PLAYER_ART_HEIGHT,
  DAY_START_MINUTE, DAY_END_MINUTE, SECONDS_PER_DAY,
  AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, MIDNIGHT_MINUTE, minutesPerSecond,
  SPAWN, CROP_DATA, WILD_TREE_DATA,
  TOOL_ORDER, SEED_FOR_TOOL, TOOLS, TILE_TYPE, COLORS,
  HOTKEY_CODES, POLLED_CODES, CODE_TO_ACTION,
  formatClock, cap, SEASON_DISPLAY,
  WATER_TILE, WALL_TILE, DIGGABLE_TILE,
};
