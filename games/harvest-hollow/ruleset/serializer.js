/**
 * serializer.js — the Stardew demo's lossless snapshot seam (Phase 15).
 *
 * Implements the optional `ruleset.serializer` contract that `GameSession` consumes
 * (`src/engine/GameSession.js` L197-236): `{ serialize(session), validate(session, payload),
 * deserialize(session, payload), summary(payload) }`. Everything here is game-side: the engine
 * stays agnostic and this module is the only place that knows what a Farmer, a HoeDirt or a
 * MineShaft static is.
 *
 * The payload is plain JSON (no Maps, no classes, no `undefined`), shaped as:
 *
 *   { game: 'harvest-hollow', version: 1,
 *     state:   { ...scalar state-bag fields, date, defaultWeather, location },
 *     farmer:  { wallet, skills, inventory, hotbar, forge, position, recipes },
 *     world:   { seed, harvested, shipping, chest, objects, terrainFeatures, resourceClumps },
 *     locations: { Mine: { objects } },
 *     mine:    { permanentMineChanges, numberOfCraftedStairsUsedThisRun, mushroomLevelsGeneratedToday } }
 *
 * Load strategy (mirrors the decisions recorded in the phase plan):
 *   - the generated world is NEVER re-scattered on load (`FarmWorld.generate()` re-rolls the
 *     scatter and ends in `renderTerrain()`, which needs a DOM). Instead the dynamic collections
 *     (`objects` / `terrainFeatures` / `resourceClumps` / `debris`) are cleared and the saved walk
 *     is replayed tile by tile; the static tiles themselves are deterministic from `world.seed`
 *     and were already built at boot.
 *   - the chest and the shipping bin exist at fixed positions from the boot generate: their
 *     mutable fields are restored in place, and the chest is re-placed into the cleared objects
 *     map. The chest's `type` and `specialChestType` are ctor-derived (Chest.js L112, L216) and
 *     are deliberately NOT persisted.
 *   - mine shaft instances (`state.mineLevels`) are caches, never serialized: loading clears the
 *     cache (`clearActiveMineShafts`, exported from commands.js) and lands the farmer in the Mine
 *     lobby, the way `ADVANCE_DAY` lands him. The shaft *statics* (class-level `MineInfo` bags)
 *     ARE serialized and restored through `MineShaft.resetStaticState()` + replay.
 *   - the RNG is a seed, not a stream: the demo's `state.rng` stays `null` (weather derives from
 *     `daysPlayed` via `createDaySaveRandom`), and the world scatter re-derives from `world.seed`.
 *
 * Headless-safe: nothing here touches the DOM. `renderTerrain()` is guarded on load.
 */

import { Object as StObject } from '../../../js/objects/Object.js';
import { HoeDirt } from '../../../js/terrain/HoeDirt.js';
import { Tree } from '../../../js/terrain/Tree.js';
import { Grass } from '../../../js/terrain/Grass.js';
import { ResourceClump } from '../../../js/terrain/ResourceClump.js';
import { Crop } from '../../../js/crops/Crop.js';
import { WorldDate } from '../../../js/calendar/WorldDate.js';
import { MineShaft } from '../../../js/locations/MineShaft.js';
import { MineInfo } from '../../../js/locations/MineInfo.js';
import { FACING } from '../../../js/characters/Character.js';
import { makeHotbar } from '../world/SeedTool.js';
import { clearActiveMineShafts } from './commands.js';

/** Payload format tag — `validate` rejects anything else. */
export const SAVE_GAME_TAG = 'harvest-hollow';
/** Payload schema version. Bump + add a migration step when the shape changes. */
export const SAVE_GAME_VERSION = 1;
/** The four forge-upgradeable hotbar slots — mirrors ShopOverlay.js L48 `UPGRADE_SLOTS`. The
 * serializer is a headless leaf module, so the list is duplicated rather than imported from
 * render/; the forge queue can only ever hold one of these (a corrupt slot queues nothing). */
const UPGRADEABLE_SLOTS = Object.freeze(['hoe', 'can', 'pickaxe', 'axe']);

// ---------------------------------------------------------------------
// Items — the inventory surface stores `StObject` instances (Object.js
// L78 `Object extends Item`; the demo's `grantDrop` and the debris catalog both
// build `new StObject({...})`), so the round-trip goes through that ctor.
// ---------------------------------------------------------------------

/**
 * One inventory entry → a plain spec (or `null` for an empty slot). Empty slots are preserved
 * so the restored inventory keeps its exact slot layout (the Farmer pads to `maxItems` anyway).
 * @param {object|null} item
 * @returns {object|null}
 */
function serializeItem(item) {
  if (item == null) return null;
  return {
    // `_name` first: Object's `name` getter appends " Recipe" for recipes
    // (Object.js L417-422), and the base name is what the ctor takes.
    name: item._name ?? item.name ?? '',
    qualifiedItemId: item.qualifiedItemId ?? '',
    itemId: item.itemId ?? null,
    parentSheetIndex: item.parentSheetIndex ?? -1,
    stack: item.stack ?? 1,
    quality: item.quality ?? 0,
    specialItem: item.specialItem === true,
    isRecipe: item.isRecipe === true,
    category: item.category ?? 0,
    price: typeof item.price === 'number' ? item.price : 0,
    type: item.type ?? null,
  };
}

/**
 * A spec list → rebuilt `StObject` instances, `null` slots preserved.
 * @param {Array<object|null>} list
 * @returns {Array<object|null>}
 */
function deserializeItems(list) {
  if (!Array.isArray(list)) return [];
  return list.map((spec) => (spec == null ? null : new StObject(spec)));
}

// ---------------------------------------------------------------------
// Objects (the `objects` Map walk) — two shapes live in `world.objects`:
// `FarmProp` instances (kind/tx/ty/variant/solid, FarmWorld.js L43-77) and
// `StObject` instances (stone, boulder, chest, ...). Discriminator: `kind`.
// ---------------------------------------------------------------------

/**
 * @param {object} obj a placed object (FarmProp or StObject)
 * @returns {object|null} a tagged spec, or null for anything unrecognized
 */
function serializePlacedObject(obj) {
  if (obj == null) return null;
  if (obj.kind !== undefined) {
    // FarmProp — only the ctor-relevant fields (FarmWorld.js L43-51).
    return { __type: 'prop', kind: obj.kind, tx: obj.tx, ty: obj.ty, variant: obj.variant, solid: obj.solid };
  }
  // StObject. `minutesUntilReady` is persisted because the breakable-stone
  // ctor table (Object.js L165-184) overwrites it — the restored value is
  // re-assigned AFTER construction (see deserializePlacedObject).
  return {
    __type: 'object',
    name: obj._name ?? obj.name ?? '',
    qualifiedItemId: obj.qualifiedItemId ?? '',
    itemId: obj.itemId ?? null,
    parentSheetIndex: obj.parentSheetIndex ?? -1,
    stack: obj.stack ?? 1,
    price: typeof obj.price === 'number' ? obj.price : 0,
    bigCraftable: obj.bigCraftable === true,
    type: obj.type ?? null,
    category: obj.category ?? 0,
    canBeSetDown: obj.canBeSetDown === true,
    minutesUntilReady: typeof obj.minutesUntilReady === 'number' ? obj.minutesUntilReady : 0,
    tx: obj.tx,
    ty: obj.ty,
  };
}

/**
 * Rebuild one placed object. `placeObject` does NOT set `location` (GameLocation.js
 * L2021-2030), so the caller's world link is set here before placement.
 * @param {object} spec a tagged spec from {@link serializePlacedObject}
 * @param {object} world the location being rebuilt (FarmWorld or Mine lobby)
 * @returns {object|null}
 */
function deserializePlacedObject(spec, world) {
  if (spec == null || typeof spec !== 'object') return null;
  if (spec.__type === 'prop') {
    // addObject wraps non-FarmProp specs in `new FarmProp(spec)` (FarmWorld.js
    // L714-716), so passing a bare spec is the source-faithful path.
    world.addObject({ kind: spec.kind, tx: spec.tx, ty: spec.ty, variant: spec.variant, solid: spec.solid });
    return null;
  }
  if (spec.__type !== 'object') return null;
  const obj = new StObject({
    name: spec.name,
    qualifiedItemId: spec.qualifiedItemId,
    itemId: spec.itemId,
    parentSheetIndex: spec.parentSheetIndex,
    stack: spec.stack,
    price: spec.price,
    bigCraftable: spec.bigCraftable,
    type: spec.type,
    category: spec.category,
    tileLocation: { x: spec.tx, y: spec.ty },
  });
  obj.canBeSetDown = spec.canBeSetDown === true;
  // The ctor's stone table overwrote `minutesUntilReady`; the saved value wins.
  if (typeof spec.minutesUntilReady === 'number') obj.minutesUntilReady = spec.minutesUntilReady;
  obj.location = world;
  world.placeObject(obj);
  return obj;
}

// ---------------------------------------------------------------------
// Terrain features — HoeDirt / Tree / Grass, each rebuilt tileless and
// placed through `setTerrainFeature` (feature-first arg order, GameLocation.js
// L2072-2093, whose `onAddedToLocation` mirrors tile/location onto the feature).
// ---------------------------------------------------------------------

/**
 * @param {object} feature a terrain feature (carries `_tile` or `tile`)
 * @returns {object|null} a tagged spec
 */
function serializeTerrainFeature(feature) {
  if (feature == null) return null;
  const tx = feature._tile?.x ?? feature.tile?.x ?? 0;
  const ty = feature._tile?.y ?? feature.tile?.y ?? 0;
  if (feature.isHoeDirt === true) {
    const spec = { __type: 'dirt', tx, ty, state: feature.state, fertilizer: feature.fertilizer ?? null };
    const crop = feature.crop;
    if (crop != null) {
      // Only the mutable fields — the ctor re-derives phaseDays/rowInSpriteSheet/
      // indexOfHarvest/raisedSeeds from `Crop.cropData` (Crop.js L141-230).
      spec.crop = {
        seedIndex: crop.seedIndex,
        currentPhase: crop.currentPhase,
        dayOfCurrentPhase: crop.dayOfCurrentPhase,
        fullyGrown: crop.fullyGrown === true,
        raisedSeeds: crop.raisedSeeds === true,
        dead: crop.dead === true,
      };
    }
    return spec;
  }
  if (feature.isTree === true) {
    return {
      __type: 'tree',
      tx,
      ty,
      treeType: feature.treeType ?? null,
      growthStage: feature.growthStage ?? 0,
      stump: feature.stump === true,
      health: feature.health ?? 0,
      hasSeed: feature.hasSeed === true,
      hasMoss: feature.hasMoss === true,
      fertilized: feature.fertilized === true,
      tapped: feature.tapped === true,
      wasShakenToday: feature.wasShakenToday === true,
      stopGrowingMoss: feature.stopGrowingMoss === true,
      localSeason: feature.localSeason ?? 0,
      isTemporaryGreenRainTree: feature.isTemporaryGreenRainTree === true,
      // `flipped` comes from the shared module-level tree RNG at construction
      // (Tree.js L204+) — persist it so the load is order-independent.
      flipped: feature.flipped === true,
    };
  }
  if (feature.isGrass === true) {
    return {
      __type: 'grass',
      tx,
      ty,
      grassType: feature.grassType ?? 0,
      numberOfWeeds: feature.numberOfWeeds ?? 0,
      // `_grassBladeHealth` is a NUMBER (Grass.js L193), not an array.
      grassBladeHealth: typeof feature._grassBladeHealth === 'number' ? feature._grassBladeHealth : 1,
      whichWeed: Array.isArray(feature._whichWeed) ? feature._whichWeed.slice() : [],
      offsets: Array.isArray(feature._offset1)
        ? [{ a: feature._offset1, b: feature._offset2 }, { a: feature._offset3, b: feature._offset4 }]
        : [],
      flip: Array.isArray(feature._flip) ? feature._flip.slice() : [],
      shakeRandom: Array.isArray(feature._shakeRandom) ? feature._shakeRandom.slice() : [],
    };
  }
  return null;
}

/**
 * Rebuild one terrain feature tileless and place it. Returns the feature.
 * @param {object} spec
 * @param {object} world
 * @returns {object|null}
 */
function deserializeTerrainFeature(spec, world) {
  if (spec == null || typeof spec !== 'object') return null;
  const tx = spec.tx | 0;
  const ty = spec.ty | 0;
  if (spec.__type === 'dirt') {
    let crop = null;
    if (spec.crop != null && typeof spec.crop === 'object') {
      // The ctor resolves the data table from the seedIndex (numeric works:
      // Crop.js L102 `cropData[seedId] ?? null`), so only mutable fields are copied.
      crop = new Crop(spec.crop.seedIndex, tx, ty, null, null);
      crop.currentPhase = spec.crop.currentPhase ?? 0;
      crop.dayOfCurrentPhase = spec.crop.dayOfCurrentPhase ?? 0;
      crop.fullyGrown = spec.crop.fullyGrown === true;
      crop.raisedSeeds = spec.crop.raisedSeeds === true;
      crop.dead = spec.crop.dead === true;
    }
    const dirt = new HoeDirt(spec.state ?? 0, null, { crop, fertilizer: spec.fertilizer ?? null });
    world.setTerrainFeature(dirt, tx, ty);
    return dirt;
  }
  if (spec.__type === 'tree') {
    const tree = new Tree(spec.treeType ?? null, spec.growthStage ?? 0, spec.isTemporaryGreenRainTree === true);
    tree.stump = spec.stump === true;
    tree.health = spec.health ?? 0;
    tree.hasSeed = spec.hasSeed === true;
    tree.hasMoss = spec.hasMoss === true;
    tree.fertilized = spec.fertilized === true;
    tree.tapped = spec.tapped === true;
    tree.wasShakenToday = spec.wasShakenToday === true;
    tree.stopGrowingMoss = spec.stopGrowingMoss === true;
    tree.localSeason = spec.localSeason ?? 0;
    tree.flipped = spec.flipped === true;
    world.setTerrainFeature(tree, tx, ty);
    return tree;
  }
  if (spec.__type === 'grass') {
    const grass = new Grass(spec.grassType ?? 0, spec.numberOfWeeds ?? 0);
    if (typeof spec.grassBladeHealth === 'number') grass._grassBladeHealth = spec.grassBladeHealth;
    if (Array.isArray(spec.whichWeed) && spec.whichWeed.length === 4) grass._whichWeed = spec.whichWeed.slice();
    if (Array.isArray(spec.offsets) && spec.offsets.length === 2) {
      // `_offset1..4` are each `[0, 0, 0, 0]` arrays (Grass.js L63), and serialize stores each as
      // `{ a: _offset1, b: _offset2 }` — so the fallback must be a fresh 4-array, not `0`: a scalar
      // here would make Grass's per-weed writes (`_offset1[i] = ...`) throw in strict mode.
      const o1 = spec.offsets[0] ?? {};
      const o2 = spec.offsets[1] ?? {};
      grass._offset1 = Array.isArray(o1.a) ? o1.a.slice() : [0, 0, 0, 0];
      grass._offset2 = Array.isArray(o1.b) ? o1.b.slice() : [0, 0, 0, 0];
      grass._offset3 = Array.isArray(o2.a) ? o2.a.slice() : [0, 0, 0, 0];
      grass._offset4 = Array.isArray(o2.b) ? o2.b.slice() : [0, 0, 0, 0];
    }
    if (Array.isArray(spec.flip) && spec.flip.length === 4) grass._flip = spec.flip.slice();
    if (Array.isArray(spec.shakeRandom) && spec.shakeRandom.length === 4) grass._shakeRandom = spec.shakeRandom.slice();
    world.setTerrainFeature(grass, tx, ty);
    return grass;
  }
  return null;
}

/**
 * @param {object} clump a ResourceClump (ResourceClump.js L112-176)
 * @returns {object|null}
 */
function serializeResourceClump(clump) {
  if (clump == null) return null;
  return {
    parentSheetIndex: clump.parentSheetIndex ?? 0,
    width: clump.width ?? 1,
    height: clump.height ?? 1,
    x: clump.tile?.x ?? 0,
    y: clump.tile?.y ?? 0,
    health: typeof clump.health === 'number' ? clump.health : null,
    textureName: clump.textureName ?? null,
  };
}

// ---------------------------------------------------------------------
// Chest — the farm chest exists from the boot generate at a fixed tile;
// its mutable fields are restored in place. `type` (Chest.js L112),
// `specialChestType` (L216) and the lid frames (L127/L130/L200/L208) are
// ctor-derived and never persisted.
// ---------------------------------------------------------------------

/**
 * @param {object|null} chest the placed chest (world.chest)
 * @returns {object|null}
 */
function serializeChest(chest) {
  if (chest == null) return null;
  return {
    itemId: chest.itemId ?? '130',
    playerChest: chest.playerChest === true,
    giftbox: chest.giftbox === true,
    giftboxIndex: chest.giftboxIndex ?? 0,
    giftboxIsStarterGift: chest.giftboxIsStarterGift === true,
    // `fridge` (L140) and `dropContents` (L149) are NOT ctor params — restored after.
    fridge: chest.fridge === true,
    dropContents: chest.dropContents === true,
    items: chest.items != null && typeof chest.items.asArray === 'function' ? chest.items.asArray().map(serializeItem) : [],
  };
}

/**
 * Restore the chest in place: overwrite the item list, re-assign the
 * non-ctor fields, keep the mutex unlocked (Chest.js L195 `locked=false`),
 * re-place into the cleared objects map, and reset the lid frame.
 * @param {object|null} chest
 * @param {object|null} saved the serializeChest output
 * @param {object} world
 */
function deserializeChest(chest, saved, world) {
  if (chest == null) return;
  // A missing or corrupt spec degrades to the chest's defaults — the chest is STILL re-placed
  // into the cleared objects map. An early return here would leave `world.chest` dangling
  // outside `world.objects`, which is the map the renderer and collision walks read.
  const spec = saved != null && typeof saved === 'object' ? saved : {};
  if (Array.isArray(spec.items)) chest.items.overwriteWith(deserializeItems(spec.items));
  chest.fridge = spec.fridge === true;
  chest.dropContents = spec.dropContents === true;
  chest.playerChest = spec.playerChest === true;
  chest.giftbox = spec.giftbox === true;
  chest.giftboxIndex = spec.giftboxIndex ?? 0;
  chest.giftboxIsStarterGift = spec.giftboxIsStarterGift === true;
  chest.mutex.locked = false;
  chest.location = world;
  world.placeObject(chest);
  chest.resetLidFrame();
}

// ---------------------------------------------------------------------
// The ruleset seam itself.
// ---------------------------------------------------------------------

/**
 * The location key the farmer is saved at. The live location link is
 * `farmer.currentLocation` (Farmer.js L436; `addCharacter`/`removeCharacter`
 * maintain it, GameLocation.js L1985/L2001-2002) — `farmer.world` is the
 * spawn-fixed FarmWorld (Player.js L56) and never tracks warps. Saved inside a
 * mine shaft (the key matches the shaft pattern, or the location carries the
 * `isGeneratedMineLevel` tag) the exact shaft is NOT restorable — shafts are
 * caches — so the landing degrades to the Mine lobby, the way `ADVANCE_DAY`
 * lands him (tile 14,3, facing down).
 * @param {object} session
 * @returns {{key: string, tx: number, ty: number, x: number|null, y: number|null, facing: number}}
 */
function captureLocation(session) {
  const farmer = session?.state?.farmer ?? null;
  const world = farmer?.currentLocation ?? null;
  let key = session?.activeLocationKey ?? 'Farm';
  if (world != null) {
    for (const [registeredKey, location] of session.locations) {
      if (location === world) {
        key = registeredKey;
        break;
      }
    }
  }
  const inShaft = /^UndergroundMine\d+$/.test(key) || world?.isGeneratedMineLevel === true;
  if (inShaft) {
    // Mine lobby landing — the game's own `MINE_LOBBY_LANDING` (game.js L56).
    // x/y stay null: the warp centers on the tile and there is no sub-tile
    // position worth preserving across a shaft drop.
    return { key: 'Mine', tx: 14, ty: 3, x: null, y: null, facing: FACING.DOWN };
  }
  return {
    key,
    tx: farmer?.tile?.x ?? 0,
    ty: farmer?.tile?.y ?? 0,
    x: farmer?.position?.x ?? null,
    y: farmer?.position?.y ?? null,
    facing: farmer?.facingDirection ?? FACING.DOWN,
  };
}

/**
 * Build the full snapshot payload from a live session. Pure read — the
 * session is not mutated.
 * @param {import('../../../engine/GameSession.js').GameSession} session
 * @returns {object} the JSON-safe payload
 */
function serialize(session) {
  const state = session.state;
  const farmer = state.farmer;
  const world = farmer?.world ?? null;
  const payload = {
    game: SAVE_GAME_TAG,
    version: SAVE_GAME_VERSION,
    state: {
      daysPlayed: state.daysPlayed ?? 1,
      weatherForTomorrow: state.weatherForTomorrow ?? 'Sun',
      wasRainingYesterday: state.wasRainingYesterday === true,
      isRaining: state.isRaining === true,
      isSnowing: state.isSnowing === true,
      isLightning: state.isLightning === true,
      isDebrisWeather: state.isDebrisWeather === true,
      isGreenRain: state.isGreenRain === true,
      deepestMineLevel: state.deepestMineLevel ?? 0,
      date: state.date != null && typeof state.date.dayOfMonth === 'number'
        ? { year: state.date.year, season: state.date.season, dayOfMonth: state.date.dayOfMonth }
        : { year: 1, season: 0, dayOfMonth: 1 },
      defaultWeather: state.defaultWeather != null
        ? {
            weatherForTomorrow: state.defaultWeather.weatherForTomorrow ?? 'Sun',
            weather: state.defaultWeather.weather ?? 'Sun',
            isRaining: state.defaultWeather.isRaining === true,
            isSnowing: state.defaultWeather.isSnowing === true,
            isLightning: state.defaultWeather.isLightning === true,
            isDebrisWeather: state.defaultWeather.isDebrisWeather === true,
            isGreenRain: state.defaultWeather.isGreenRain === true,
            monthlyNonRainyDayCount: state.defaultWeather.monthlyNonRainyDayCount ?? 0,
          }
        : null,
      location: captureLocation(session),
    },
    farmer: farmer != null
      ? {
          money: farmer.money ?? 0,
          totalMoneyEarned: farmer.totalMoneyEarned ?? 0,
          stamina: farmer.stamina ?? 0,
          maxStamina: farmer.maxStamina ?? 270,
          health: farmer.health ?? 100,
          maxHealth: farmer.maxHealth ?? 100,
          farmingLevel: farmer.farmingLevel ?? 0,
          miningLevel: farmer.miningLevel ?? 0,
          combatLevel: farmer.combatLevel ?? 0,
          foragingLevel: farmer.foragingLevel ?? 0,
          fishingLevel: farmer.fishingLevel ?? 0,
          luckLevel: farmer.luckLevel ?? 0,
          experiencePoints: Array.isArray(farmer.experiencePoints) ? farmer.experiencePoints.slice() : [0, 0, 0, 0, 0, 0],
          newLevels: Array.isArray(farmer.newLevels) ? farmer.newLevels.slice() : [],
          // Slot layout preserved, padded to maxItems with trailing nulls —
          // mapped through serializeItem so the payload stays plain JSON (a raw
          // StObject carries `location` back-references that would not survive
          // JSON.stringify, and deserializeItems rebuilds from the spec shape).
          items: (farmer.items?.asArray?.() ?? []).slice(0, farmer.maxItems ?? 12).map(serializeItem),
          tool: farmer.tool ?? 'hoe',
          hotbar: farmer.hotbar != null
            ? Object.fromEntries(
                Object.entries(farmer.hotbar).map(([slot, tool]) => [
                  slot,
                  {
                    upgradeLevel: tool?.upgradeLevel ?? 0,
                    // The can's charge lives in `_waterLeft` (Tool.js L748/L753).
                    ...(tool?._waterLeft != null ? { waterLeft: tool._waterLeft } : {}),
                  },
                ]),
              )
            : {},
          toolBeingUpgraded: farmer.toolBeingUpgraded != null
            ? { hotbarSlot: farmer.toolBeingUpgraded.hotbarSlot ?? null, upgradeLevel: farmer.toolBeingUpgraded.upgradeLevel ?? 0 }
            : null,
          daysLeftForToolUpgrade: farmer.daysLeftForToolUpgrade ?? 0,
          position: { x: farmer.position?.x ?? 0, y: farmer.position?.y ?? 0 },
          // The recipe counters MUST survive the round-trip: the Torch recipe is
          // seeded once at startup (game.js L154/L159) and the crafting gate
          // `player.knowsRecipe('Torch')` (game.js L1211) would break on a reset.
          craftingRecipes: farmer.craftingRecipes instanceof Map ? [...farmer.craftingRecipes.entries()] : [],
          cookingRecipes: farmer.cookingRecipes instanceof Map ? [...farmer.cookingRecipes.entries()] : [],
          recipesCooked: farmer.recipesCooked instanceof Map ? [...farmer.recipesCooked.entries()] : [],
        }
      : null,
    world: world != null
      ? {
          seed: world.seed ?? 0x5eed,
          // `harvested` is a NUMBER (FarmWorld.js L187), not a list.
          harvested: typeof world.harvested === 'number' ? world.harvested : 0,
          // The minute-of-day the shell's clock system ticks (game.js L840). A manual save
          // mid-day must resume at that minute, not at the morning reset — the sleep
          // auto-save always lands at the day start anyway, so this only matters for F5.
          clock: typeof world.clock === 'number' ? world.clock : null,
          mapShippingBinPosition: world.mapShippingBinPosition != null
            ? { x: world.mapShippingBinPosition.x, y: world.mapShippingBinPosition.y }
            : null,
          sharedShippingBin: world.sharedShippingBin != null && typeof world.sharedShippingBin.asArray === 'function'
            ? world.sharedShippingBin.asArray().map(serializeItem)
            : [],
          lastItemShipped: serializeItem(world.lastItemShipped ?? null),
          chest: serializeChest(world.chest ?? null),
          // The chest is serialized separately (serializeChest owns its Inventory
          // and non-ctor fields), so the objects walk skips it by reference —
          // otherwise the load would rebuild a dumb StObject over the real one.
          objects: [...world.objects.values()]
            .filter((obj) => obj !== world.chest)
            .map(serializePlacedObject)
            .filter((spec) => spec != null),
          terrainFeatures: [...world.terrainFeatures.values()].map(serializeTerrainFeature).filter((spec) => spec != null),
          resourceClumps: world.resourceClumps.map(serializeResourceClump).filter((spec) => spec != null),
        }
      : null,
    locations: {
      Mine: session.locations.has('Mine')
        ? { objects: [...session.locations.get('Mine').objects.values()].map(serializePlacedObject).filter((spec) => spec != null) }
        : null,
    },
    mine: {
      permanentMineChanges: [...MineShaft.permanentMineChanges.entries()].map(([level, info]) => ({
        level,
        platformContainersLeft: info?.platformContainersLeft ?? 0,
        chestsLeft: info?.chestsLeft ?? 1,
        coalCartsLeft: info?.coalCartsLeft ?? 1,
        elevator: info?.elevator ?? 0,
      })),
      numberOfCraftedStairsUsedThisRun: MineShaft.numberOfCraftedStairsUsedThisRun ?? 0,
      mushroomLevelsGeneratedToday: [...MineShaft.mushroomLevelsGeneratedToday],
    },
  };
  return payload;
}

/**
 * The GameSession validation gate (GameSession.js L227: anything other than exactly `true`
 * throws a coded `VALIDATION_FAILED` BEFORE any mutation, so a bad load can never leave live
 * state half-imported). This is the payload-level second line of defense: SaveManager already
 * rejects wrong envelopes (INVALID_NAMESPACE / UNSUPPORTED_VERSION) before calling in, and a
 * payload stamped for another game — or from a future schema this build cannot read — fails
 * here instead of reaching `deserialize`. Structural damage inside an otherwise-valid payload
 * is `deserialize`'s job: every walk is null-guarded and degrades to "leave it alone".
 * @param {object} session
 * @param {object} payload
 * @returns {true} exactly `true` when the payload is this game's, at a readable version
 */
function validate(session, payload) {
  if (payload == null || typeof payload !== 'object') return false;
  if (payload.game !== SAVE_GAME_TAG) return false;
  // Integer-only: NaN and fractional versions slip past a `<`/`>` range check (both comparisons
  // are false for NaN), so the integer test is the gate, not the range.
  if (!Number.isInteger(payload.version) || payload.version < 1 || payload.version > SAVE_GAME_VERSION) return false;
  return true;
}

/**
 * Restore a payload onto the live session. Every walk is null-guarded, so a
 * malformed payload degrades to "leave that collection alone" instead of
 * throwing mid-mutation.
 * @param {object} session
 * @param {object} payload
 */
function deserialize(session, payload) {
  if (payload == null || typeof payload !== 'object') return;
  const state = session.state;
  const savedState = payload.state ?? {};
  const savedFarmer = payload.farmer ?? null;
  const savedWorld = payload.world ?? null;

  // --- state bag scalars -------------------------------------------------
  state.daysPlayed = savedState.daysPlayed ?? state.daysPlayed ?? 1;
  state.weatherForTomorrow = savedState.weatherForTomorrow ?? 'Sun';
  state.wasRainingYesterday = savedState.wasRainingYesterday === true;
  state.isRaining = savedState.isRaining === true;
  state.isSnowing = savedState.isSnowing === true;
  state.isLightning = savedState.isLightning === true;
  state.isDebrisWeather = savedState.isDebrisWeather === true;
  state.isGreenRain = savedState.isGreenRain === true;
  state.deepestMineLevel = savedState.deepestMineLevel ?? 0;
  if (savedState.date != null && typeof savedState.date === 'object') {
    // Numeric-only fields: a corrupt `season` string would reach WorldDate's seasonKey setter,
    // which THROWS on an unparseable key (WorldDate.js L83-90) — mid-deserialize, after the
    // shaft caches are already cleared. The payload format is numeric (serialize writes
    // `state.date.season`, an index), so anything else degrades to the calendar's default.
    // Integer-only: a fractional year/season/day is corrupt the same way a string is.
    const savedDate = savedState.date;
    const year = Number.isInteger(savedDate.year) ? savedDate.year : 1;
    const season = Number.isInteger(savedDate.season) && savedDate.season >= 0 && savedDate.season <= 3
      ? savedDate.season
      : 0;
    const day = Number.isInteger(savedDate.dayOfMonth) ? savedDate.dayOfMonth : 1;
    state.date = new WorldDate(year, season, day);
  }
  // The shell's day counter rides the calendar (ADVANCE_DAY sets `w.day = date.dayOfMonth`,
  // commands.js), so a loaded date re-syncs it — the HUD's DebugPanel read stays honest.
  if (typeof state.date?.dayOfMonth === 'number') state.day = state.date.dayOfMonth;
  if (savedState.defaultWeather != null && state.defaultWeather != null) {
    const dw = savedState.defaultWeather;
    // `isGreenRain` FIRST: its setter raises `isRaining` (LocationWeather.js L68-71).
    state.defaultWeather.isGreenRain = dw.isGreenRain === true;
    state.defaultWeather.isRaining = dw.isRaining === true;
    state.defaultWeather.isSnowing = dw.isSnowing === true;
    state.defaultWeather.isLightning = dw.isLightning === true;
    state.defaultWeather.isDebrisWeather = dw.isDebrisWeather === true;
    state.defaultWeather.weather = dw.weather ?? 'Sun';
    state.defaultWeather.weatherForTomorrow = dw.weatherForTomorrow ?? 'Sun';
    state.defaultWeather.monthlyNonRainyDayCount = dw.monthlyNonRainyDayCount ?? 0;
  }

  // --- mine shaft cache + statics ----------------------------------------
  // The shaft instances are caches: clear them (the same block ADVANCE_DAY
  // runs, commands.js) and let the farmer land in the Mine lobby.
  clearActiveMineShafts(session);
  MineShaft.resetStaticState();
  const savedMine = payload.mine ?? {};
  if (Array.isArray(savedMine.permanentMineChanges)) {
    for (const entry of savedMine.permanentMineChanges) {
      if (entry == null || typeof entry.level !== 'number') continue;
      const info = new MineInfo();
      info.platformContainersLeft = entry.platformContainersLeft ?? 0;
      info.chestsLeft = entry.chestsLeft ?? 1;
      info.coalCartsLeft = entry.coalCartsLeft ?? 1;
      info.elevator = entry.elevator ?? 0;
      MineShaft.permanentMineChanges.set(entry.level, info);
    }
  }
  MineShaft.numberOfCraftedStairsUsedThisRun = savedMine.numberOfCraftedStairsUsedThisRun ?? 0;
  if (Array.isArray(savedMine.mushroomLevelsGeneratedToday)) {
    for (const level of savedMine.mushroomLevelsGeneratedToday) MineShaft.mushroomLevelsGeneratedToday.add(level);
  }

  // --- the farm world ------------------------------------------------------
  const farmer = state.farmer;
  const world = farmer?.world ?? null;
  if (world != null && savedWorld != null && typeof savedWorld === 'object') {
    // Clear the dynamic collections, then replay the saved walk. The static
    // terrain tiles are deterministic from `world.seed` and stay untouched —
    // `generate()` is NEVER called on load (it re-scatters and needs a DOM).
    world.objects.clear();
    world.terrainFeatures.clear();
    world.resourceClumps.length = 0;
    world.debris.length = 0;

    // Chest first: it is restored in place (fixed tile from the boot generate)
    // and re-placed into the cleared objects map; the objects walk below skips
    // it by reference identity.
    if (world.chest != null) deserializeChest(world.chest, savedWorld.chest, world);

    for (const spec of Array.isArray(savedWorld.objects) ? savedWorld.objects : []) {
      // The chest spec is not in the objects walk (serializeChest owns it),
      // but a legacy payload could carry one — skip anything that IS the chest.
      deserializePlacedObject(spec, world);
    }
    for (const spec of Array.isArray(savedWorld.terrainFeatures) ? savedWorld.terrainFeatures : []) {
      deserializeTerrainFeature(spec, world);
    }
    for (const spec of Array.isArray(savedWorld.resourceClumps) ? savedWorld.resourceClumps : []) {
      if (spec == null || typeof spec !== 'object') continue; // a corrupt entry degrades to "skip it"
      const clump = new ResourceClump(
        spec.parentSheetIndex ?? 0,
        spec.width ?? 1,
        spec.height ?? 1,
        { x: spec.x ?? 0, y: spec.y ?? 0 },
        typeof spec.health === 'number' ? spec.health : null,
        spec.textureName ?? null,
      );
      world.placeResourceClump(clump);
    }

    world.seed = savedWorld.seed ?? world.seed;
    world.harvested = typeof savedWorld.harvested === 'number' ? savedWorld.harvested : 0;
    // The minute-of-day the shell ticks. A save with no clock (older format, or a world that
    // never ticked) falls back to the morning reset the shell applies on load.
    if (typeof savedWorld.clock === 'number') world.clock = savedWorld.clock;
    world.mapShippingBinPosition = savedWorld.mapShippingBinPosition != null
      ? { x: savedWorld.mapShippingBinPosition.x, y: savedWorld.mapShippingBinPosition.y }
      : world.mapShippingBinPosition;
    if (world.sharedShippingBin != null && typeof world.sharedShippingBin.overwriteWith === 'function') {
      world.sharedShippingBin.overwriteWith(deserializeItems(savedWorld.sharedShippingBin));
    }
    world.lastItemShipped = savedWorld.lastItemShipped != null ? new StObject(savedWorld.lastItemShipped) : null;
    // Terrain repaint is DOM-only — headless keeps the data, the browser snaps. The createElement
    // check matters too: renderTerrain builds its fleck canvas via document.createElement
    // (FarmWorld.js L766), so a minimal harness stub without it must not reach the call.
    if (
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      typeof world.renderTerrain === 'function'
    ) world.renderTerrain();
  }

  // --- the Mine lobby ------------------------------------------------------
  const savedLocations = payload.locations ?? {};
  const mine = session.locations.get('Mine');
  if (mine != null && savedLocations.Mine != null && typeof savedLocations.Mine === 'object') {
    mine.objects.clear();
    for (const spec of Array.isArray(savedLocations.Mine.objects) ? savedLocations.Mine.objects : []) {
      deserializePlacedObject(spec, mine);
    }
  }

  // --- the farmer ----------------------------------------------------------
  if (farmer != null && savedFarmer != null && typeof savedFarmer === 'object') {
    // Wallet order matters: zero both counters, add the saved money through
    // `addUnearnedMoney` (bypasses the setter's totalMoneyEarned bump,
    // Farmer.js L2581), then restore the earned total explicitly (L2564-2573).
    farmer.money = 0;
    farmer.totalMoneyEarned = 0;
    farmer.addUnearnedMoney(savedFarmer.money ?? 0);
    farmer.totalMoneyEarned = savedFarmer.totalMoneyEarned ?? savedFarmer.money ?? 0;
    if (world != null) world._coins = 0;

    farmer.stamina = savedFarmer.stamina ?? farmer.stamina;
    farmer.maxStamina = savedFarmer.maxStamina ?? farmer.maxStamina;
    farmer.health = savedFarmer.health ?? farmer.maxHealth ?? 100;
    farmer.maxHealth = savedFarmer.maxHealth ?? farmer.maxHealth;
    farmer.farmingLevel = savedFarmer.farmingLevel ?? farmer.farmingLevel;
    farmer.miningLevel = savedFarmer.miningLevel ?? 0;
    farmer.combatLevel = savedFarmer.combatLevel ?? 0;
    farmer.foragingLevel = savedFarmer.foragingLevel ?? 0;
    farmer.fishingLevel = savedFarmer.fishingLevel ?? 0;
    farmer.luckLevel = savedFarmer.luckLevel ?? 0;
    if (Array.isArray(savedFarmer.experiencePoints)) farmer.experiencePoints = savedFarmer.experiencePoints.slice();
    if (Array.isArray(savedFarmer.newLevels)) farmer.newLevels = savedFarmer.newLevels.slice();

    // Inventory: rebuild the stdClass list, padded to maxItems with trailing nulls.
    if (farmer.items != null && typeof farmer.items.overwriteWith === 'function') {
      const restored = deserializeItems(savedFarmer.items);
      const maxItems = farmer.maxItems ?? 12;
      while (restored.length < maxItems) restored.push(null);
      farmer.items.overwriteWith(restored.slice(0, maxItems));
    }

    // Hotbar: `makeHotbar()` returns a FROZEN all-stone hotbar (SeedTool.js
    // L85-102) — never mutate it in place. Rebuild, apply the saved tiers and
    // the can's charge, then re-freeze. `selectTool` re-points the hand cache.
    const savedHotbar = savedFarmer.hotbar != null && typeof savedFarmer.hotbar === 'object' ? savedFarmer.hotbar : {};
    const rebuilt = makeHotbar();
    for (const [slot, tool] of Object.entries(rebuilt)) {
      const savedTool = savedHotbar[slot];
      if (savedTool == null || typeof savedTool !== 'object') continue;
      if (typeof savedTool.upgradeLevel === 'number') {
        // The upgradeLevel setter resizes `waterCanMax` AND refills `_waterLeft`
        // (Tool.js L147/L152) — set the tier FIRST, the charge LAST.
        tool.upgradeLevel = savedTool.upgradeLevel;
      }
      if (tool._waterLeft != null && typeof savedTool.waterLeft === 'number') tool._waterLeft = savedTool.waterLeft;
    }
    farmer.hotbar = Object.freeze(rebuilt);
    // Own-property checks only: a corrupt slot name like `'toString'` indexes the FROZEN hotbar's
    // inherited `Object.prototype` members — truthy, so `selectTool` would resolve a nonsense tool
    // and the forge rebuild below would `new` a `Function`. Only real slots are accepted.
    const heldSlot = typeof savedFarmer.tool === 'string' && Object.hasOwn(farmer.hotbar, savedFarmer.tool)
      ? savedFarmer.tool
      : 'hoe';
    farmer.tool = heldSlot;
    if (typeof farmer.selectTool === 'function') farmer.selectTool(farmer.tool);
    else farmer.currentTool = farmer.hotbar[farmer.tool] ?? farmer.hotbar.hoe;

    // Forge queue: rebuild the queued tool the way ShopOverlay.js L192 does.
    if (savedFarmer.toolBeingUpgraded != null && typeof savedFarmer.toolBeingUpgraded === 'object') {
      const queuedSpec = savedFarmer.toolBeingUpgraded;
      const slot = queuedSpec.hotbarSlot ?? null;
      // Only the four forge-upgradeable slots can ever be queued — a held seed slot or a corrupt
      // key queues nothing (the hasOwn check still guards the frozen hotbar's prototype members).
      const held = typeof slot === 'string' && UPGRADEABLE_SLOTS.includes(slot)
        && Object.hasOwn(farmer.hotbar, slot)
        ? farmer.hotbar[slot]
        : null;
      if (held != null && typeof held.constructor === 'function' && held.constructor !== Function) {
        const queued = new held.constructor(queuedSpec.upgradeLevel ?? 0);
        queued.hotbarSlot = slot;
        farmer.toolBeingUpgraded = queued;
      } else {
        farmer.toolBeingUpgraded = null;
      }
    } else {
      farmer.toolBeingUpgraded = null;
    }
    farmer.daysLeftForToolUpgrade = savedFarmer.daysLeftForToolUpgrade ?? 0;

    // Recipe counters — restored, NOT reset (see serialize's comment). Each entry is validated
    // before the destructure: a corrupt `[null]`/number entry would throw mid-loop, AFTER the
    // map was already cleared — the recipe gates (`knowsRecipe('Torch')`) would break on a reset.
    if (farmer.craftingRecipes instanceof Map) {
      farmer.craftingRecipes.clear();
      for (const entry of Array.isArray(savedFarmer.craftingRecipes) ? savedFarmer.craftingRecipes : []) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        farmer.craftingRecipes.set(entry[0], entry[1]);
      }
    }
    if (farmer.cookingRecipes instanceof Map) {
      farmer.cookingRecipes.clear();
      for (const entry of Array.isArray(savedFarmer.cookingRecipes) ? savedFarmer.cookingRecipes : []) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        farmer.cookingRecipes.set(entry[0], entry[1]);
      }
    }
    if (farmer.recipesCooked instanceof Map) {
      farmer.recipesCooked.clear();
      for (const entry of Array.isArray(savedFarmer.recipesCooked) ? savedFarmer.recipesCooked : []) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        farmer.recipesCooked.set(entry[0], entry[1]);
      }
    }

    // Transient cleanup, mirroring Player.reset() (Player.js L76-123).
    farmer.halt?.();
    farmer.setRunning?.(false);
    farmer.toolSwing = null;
    farmer.canMoveNow?.();
    farmer.canReleaseTool = false;
    farmer.toolPower = 0;
    farmer.toolHold = 0;
    farmer.toolHoldStartTime = 0;
    farmer.stopJittering?.();
    farmer.isEmoting = false;
    farmer.currentEmote = -1;
    farmer.toolActionResult = null;
    farmer.exhausted = false;
    farmer.temporarilyInvincible = false;
    farmer.temporaryInvincibilityTimer = 0;
    farmer.walkPhase = 0;
    farmer.swing = 0;
    farmer.flash = 0;
    farmer.facingDirection = savedState.location?.facing ?? FACING.DOWN;
  }

  // --- warp: exact location + position + facing ----------------------------
  // The WARP_LOCATION command is a pure passthrough (commands.js L439-440)
  // and the game's WARPED listener (game.js L203-228) snaps the camera for
  // free. `tx`/`ty` are TILE coordinates (the warp centers on them); the
  // sub-tile pixel position is re-applied after and the cache is refreshed
  // before anything reads it back.
  const location = savedState.location ?? null;
  if (location != null && typeof location === 'object' && session.locations.has(location.key)) {
    session.dispatch({
      type: 'WARP_LOCATION',
      key: location.key,
      x: location.tx ?? 0,
      y: location.ty ?? 0,
      facing: location.facing ?? FACING.DOWN,
    });
    if (farmer != null && typeof location.x === 'number' && typeof location.y === 'number') {
      farmer.position.x = location.x;
      farmer.position.y = location.y;
      farmer._refreshCache?.();
    }
  }

  // Mirror the weather/season onto every location, the way ADVANCE_DAY does
  // (commands.js L702-705), so a loaded day is consistent everywhere.
  for (const loc of session.locations.values()) {
    if (loc != null) {
      loc.isRaining = state.isRaining === true;
      loc.season = state.date?.seasonKey ?? loc.season;
    }
  }
}

/**
 * A one-line slot summary for the save overlay (GameSession's `summary?` seam).
 * @param {object} payload
 * @returns {{date: string, money: number, location: string}}
 */
function summary(payload) {
  const state = payload?.state ?? {};
  const date = state.date ?? {};
  const year = date.year ?? 1;
  const season = date.season ?? 0;
  const day = date.dayOfMonth ?? 1;
  return {
    date: `Y${year} S${season} D${day}`,
    money: payload?.farmer?.money ?? 0,
    location: state.location?.key ?? '?',
  };
}

export const stardewSerializer = {
  serialize,
  validate,
  deserialize,
  summary,
};

export default stardewSerializer;