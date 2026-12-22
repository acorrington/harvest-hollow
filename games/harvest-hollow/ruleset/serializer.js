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
 *   { game: 'harvest-hollow', version: 5,
 *     state:   { ...scalar state-bag fields, date, defaultWeather, location, night, npcs, errands,
 *                beacons, progression },
 *     farmer:  { wallet, skills, inventory, forge, position, recipes },
 *     world:   { seed, harvested, shipping, chest, objects, terrainFeatures, resourceClumps },
 *     locations: { Mine: { objects } },
 *     mine:    { permanentMineChanges, numberOfCraftedStairsUsedThisRun, mushroomLevelsGeneratedToday } }
 *
 * v5 is the Milestone-5 bump: two new genuinely-new state keys — `beacons` (the three relight
 * flags) and `progression` (the Day-1 beat bag + the win/endless pair + the forage marks) — and
 * nothing else changes. The v5 spec's other "fields" are DERIVED and never stored: metNpcs rides
 * the v3 `npcs` bag, completedErrands/townPerks ride the v3 `errands` bag, and
 * mineElevatorMaxFloor derives from `deepestMineLevel` via ELEVATOR_CHECKPOINTS — so a v4 save
 * migrates by simply lacking both new keys: {@link deserialize} seeds fresh (all-dark) beacons and
 * the CLOSED progression shape ({@link legacyProgressionState}) — an old save is never hijacked
 * back into the Day-1 tutorial (Q-5).
 * v4 is the Milestone-4 bump: a sword rides its forge tier (the `__type: 'tool'` spec gains
 * `tierId`/`minDamage`/`maxDamage`/`isWarded`), a crop carries its `blightCount`, and the farmer's
 * stamina bar is pinned to the demo's 100 — a v3 save that still holds the source's 270 default is
 * rescaled down in {@link deserialize}'s farmer load block so the HUD and the M4 combat math read
 * one bar. v3 is
 * the unified-inventory bump (Milestone 3): the farmer's `items` array IS the 26-slot inventory —
 * hotbar slots 0-7 and backpack slots 8-25 — and the tools in slots 0-5 ride it as tagged
 * `__type: 'tool'` specs, so the separate `hotbar` payload key is gone. v1/v2 payloads carry the
 * old 12-slot `items` plus that `hotbar` payload; `deserialize` migrates them (tools rebuilt into
 * slots 0-5, old items shifted into the backpack region) — no save is lost.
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
// Milestone 3 (v3): the unified inventory puts `Tool` instances in the farmer's `items` array, so
// the item round-trip has to rebuild them as tools, not dumb `StObject`s. The tool classes are
// headless leaves like everything else here; `TOOL_ORDER`/`SEED_FOR_TOOL` name the legacy hotbar
// slots the v1/v2 migration rebuilds, and `createDebrisItem` builds the migrated seed stack.
import { Tool, Hoe, WateringCan, UPGRADE_TIER } from '../../../js/tools/Tool.js';
import { Pickaxe } from '../../../js/tools/Pickaxe.js';
import { Axe } from '../../../js/tools/Axe.js';
import { MeleeWeapon } from '../../../js/tools/MeleeWeapon.js';
// Milestone 4 (v4): the sword's forge tier rides the tool spec, so the rebuild goes through the
// tier factory when the tier is known. Headless leaf (imports MeleeWeapon only, no cycle).
import { createSword, SWORD_TIERS } from '../../../js/tools/swordTiers.js';
import { TOOL_ORDER, SEED_FOR_TOOL } from '../constants.js';
import { createDebrisItem } from './itemCatalog.js';
import { clearActiveMineShafts } from './commands.js';
// Milestone 2: the night state (lantern bag + placed lights) rides the payload. The lighting
// modules are headless leaves (no DOM, no engine), so the serializer keeps its leaf contract.
import { serializePlacedLights, importPlacedLights, pruneMineShaftLights } from '../../../js/lighting/LightRegistry.js';
import { LANTERN_MAX_FUEL } from '../../../js/lighting/Lantern.js';
// Milestone 3: v1/v2 loads RESET the npcs/errands bags — the old payload carries neither key, so
// the live session's bags are re-seeded fresh instead of leaking the current run's meetings,
// recipes and errands into the old payload's world. Both modules are import-free headless leaves
// (the same paths `commands.js` already imports them from), so the serializer keeps its leaf contract.
import { createErrandState } from '../../../js/errands/ErrandManager.js';
import { TOWNSFOLK_IDS } from '../../../js/npcs/townsfolkData.js';
// Milestone 5 (v5): the beacon bag and the progression bag seed the fresh/migrated shapes on load.
// Both are import-free headless leaves (the same paths `commands.js` imports them from).
import { createBeaconState } from '../../../js/lighting/beacons.js';
import { legacyProgressionState, BEATS_DONE } from '../../../js/progression/hollowProgression.js';
// M16 (Q-194): the echo-cycle sanitizer — `progression.cycle` is an OPTIONAL additive key written
// only on echo cycles (a first run's payload stays byte-identical, so the schema stays v8).
import { normalizeEchoCycle } from '../../../js/progression/valleyRemembers.js';
// Milestone 8 (v6): the unified overworld — the migration helper and the location key.
import { OVERWORLD_KEY } from '../../../js/world/overworld.js';
import { migrateV5ToV6 } from '../../../js/world/overworldMigration.js';
// Milestone 9 (v7): the Hollow's station state bag (discovered map markers, greenhouse beds,
// station latches, church ledger cursor, cabin cache) and the v6 -> v7 migration.
import { sanitizeStations } from '../../../js/world/hollowStations.js';
// Q-166 (v8): the v7 -> v8 overworld-scenery migration rides the same module.
import { migrateV6ToV7, migrateV7ToV8 } from '../../../js/world/saveMigration.js';

/** Payload format tag — `validate` rejects anything else. */
export const SAVE_GAME_TAG = 'harvest-hollow';
/** Payload schema version. Bump + add a migration step when the shape changes.
 * v2: Milestone 2 adds the `night` payload key (lantern bag + placed lights). v1 payloads lack
 * the key entirely — `validate` still accepts 1..VERSION and `deserialize` null-guards the walk,
 * so a v1 save loads with a fresh lantern and an empty placed-light list (no migration needed).
 * v3: Milestone 3's unified inventory — `farmer.items` is the whole 26-slot surface (hotbar 0-7,
 * backpack 8-25) and tools ride it as `__type: 'tool'` specs; the `farmer.hotbar` payload key is
 * gone. v1/v2 payloads carry the old 12-slot items + the separate hotbar payload, and
 * `deserialize` migrates them into the unified layout (see the farmer load block). v3 also adds
 * the `state.npcs` (per-townsfolk `{ met, rotation }`, plus a conditional `taught` recipe list —
 * the key rides only when the entry carries one, so an unlearned townsfolk keeps the bare shape)
 * and `state.errands` (errand bag) payload keys. v1/v2 payloads lack both: their townsfolk and
 * errands are RESET to fresh bags on load (the old run's meetings/recipes/errands are discarded,
 * never leaked into the live session — the shell re-seeds the perk streetlamps from the fresh bag
 * on SNAPSHOT_IMPORTED), and `farmer.currentToolIndex` restores the held slot (range-checked,
 * falling back to the tool chip when missing or out of range).
 * v4: Milestone 4's combat-and-mine bump. Three value-level changes, all backward-compatible:
 * (1) a sword's forge tier rides the tool spec (`tierId` + the fixed damage + `isWarded`), so a
 * forged Steel/Warded blade reloads as itself instead of collapsing to the ctor default —
 * {@link deserializeTool} rebuilds it through `createSword` when the tier is known; (2) a crop
 * carries its `blightCount` (the Blight-Crawler counter, Q-148) so a blighted crop stays blighted;
 * (3) the farmer's stamina bar is pinned to the demo's 100 (Player.js) — {@link deserialize}'s
 * farmer load block rescales a v3 payload still holding the source's 270 default (Farmer.cs
 * L599) down onto 100 so the M4 combat math and the HUD read one bar. Monsters, AI timers and
 * i-frames are runtime-only and never ride the payload.
 * v6: Milestone 8's unified-overworld bump — the three legacy outdoor location keys ('Homestead',
 * 'Crossroads', 'DeepWoods') collapse into `'Overworld'` (120x96). {@link migrateV5ToV6} (js/world/
 * overworldMigration.js) rewrites the coordinates: `state.location` and `farmer.position` shift by
 * the legacy zone's origin (tiles / tiles*64) and `state.night.placedLights` rows keyed to a
 * legacy zone move onto 'Overworld' with the same origin offsets. Everything else (world, mine,
 * beacons, perks, npcs, crops) is untouched. v6 also ADDS `locations.Overworld.terrainFeatures` so
 * crops planted in the overworld's soil field ride the save; v5 payloads lack the block and a
 * migrated v5 payload deliberately does not synthesize it.
 * v5: Milestone 5's onboarding-and-beacons bump
 * — see the shape note above: the `beacons` and `progression` state keys are new; v1-v4 payloads
 * lack both and migrate to fresh beacons and the CLOSED progression shape (Q-5 — never hijack an
 * old save into the tutorial). The load invariant `endlessMode ⇒ gameWon` is enforced in
 * {@link deserialize} (a corrupt payload can never land a save in endless mode without the win).
 * v7: Milestone 9's stations bump — one new state key, `state.stations` (discovered map markers,
 * the Greenhouse's four beds, the per-day Clinic / Colony House latches, the Church ledger cursor,
 * the first cabin's cache). {@link migrateV6ToV7} (js/world/saveMigration.js) stamps version 7 and
 * fills a fresh stations bag when missing; pre-v7 payloads otherwise load unchanged.
 * v8: Q-166's overworld-scenery bump - `locations.Overworld` gains `scenery`, the list of
 * tree/rock props the player felled, chopped, broke or left as stumps/damaged (only non-default
 * state is stored; see `HollowLocation#serializeSceneryChanges` / `#applySceneryChanges`).
 * {@link migrateV7ToV8} (js/world/saveMigration.js) stamps version 8 and gives an existing
 * Overworld block an empty list; pre-v8 payloads load with a pristine overworld.
 * M16 (Q-194): NO version bump — New Game+ adds one OPTIONAL additive `progression.cycle` integer,
 * serialized only when positive (the conditional-key rule used by `npcs.taught` and
 * `crop.blightCount`), so ordinary-run payloads keep their exact v8 shape and old saves load as
 * first runs (cycle 0). The sanitizer caps corrupt values and drops non-positive/fractional ones.
 * M19 (Q-197): NO version bump either — a resolved Duskbell gamble adds an OPTIONAL `gamble`
 * (`'bloomed' | 'withered'`) key on the crop row, written only when the verdict exists (same
 * conditional-key rule), so ordinary crops and older payloads keep their exact v8 shape. */
export const SAVE_GAME_VERSION = 8;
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
 *
 * Milestone 3 (v3): the unified inventory holds `Tool` instances in slots 0-5, and a plain
 * `StObject` rebuild would drop `upgradeLevel`/`waterLeft` — so a `Tool` serializes as a tagged
 * `__type: 'tool'` spec and {@link deserializeItems} rebuilds the class. `toolType` is the
 * constructor name (Tool.js L180-182), which is also the {@link TOOL_CLASSES} key.
 * Milestone 4 (v4): a `MeleeWeapon` spec additionally rides its forge tier — `tierId` (the
 * {@link SWORD_TIERS} key, `null` on a pre-M4 blade), the fixed `minDamage`/`maxDamage` and
 * `isWarded` — so a forged Steel/Warded blade reloads as itself ({@link deserializeTool}).
 * @param {object|null} item
 * @returns {object|null}
 */
function serializeItem(item) {
  if (item == null) return null;
  if (item instanceof Tool) { // audit-ignore-instanceof: save-format discriminator on the ported Tool class — the save stores a toolType tag, this reconstructs the instance; not cross-port coupling
    return {
      __type: 'tool',
      toolType: item.toolType,
      name: item.name ?? '',
      upgradeLevel: Number.isInteger(item.upgradeLevel) ? item.upgradeLevel : 0,
      // The can's charge lives in `_waterLeft` (Tool.js L748/L753) — only the can carries it.
      ...(item._waterLeft != null ? { waterLeft: item._waterLeft } : {}),
      // M4 (v4): sword-only — the forge tier (null on a pre-M4 blade), its fixed damage
      // and the warded flag. A bare blade rides the ctor defaults, so the round-trip is lossless.
      ...(item instanceof MeleeWeapon // audit-ignore-instanceof: save-format discriminator on the ported MeleeWeapon class — sword-tier fields ride only on blades; not cross-port coupling
        ? {
            tierId: typeof item.tierId === 'string' ? item.tierId : null,
            minDamage: item.minDamage,
            maxDamage: item.maxDamage,
            isWarded: item.isWarded === true,
          }
        : {}),
    };
  }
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
 * The tool classes the unified inventory can hold, keyed by {@link Tool#toolType} (the ctor
 * name). `SeedTool` is absent on purpose: seeds are stackable `Item`s in v3, never a tool.
 * @type {Readonly<Record<string, Function>>}
 */
const TOOL_CLASSES = Object.freeze({ Hoe, WateringCan, Pickaxe, Axe, MeleeWeapon });

/**
 * Rebuild one `Tool` from its tagged spec. The tier goes through the ctor (which sizes the can's
 * tank and fills it), and the can's saved charge is assigned AFTER — the same tier-first,
 * charge-last order the legacy hotbar load used (the `upgradeLevel` setter resizes AND refills,
 * Tool.js L152-157). An unknown `toolType` degrades to an empty slot rather than throwing.
 * Milestone 4 (v4): a sword rebuilds tier-first — a `tierId` that names a {@link SWORD_TIERS}
 * rung goes through {@link createSword} (the forge factory), so a forged Steel/Warded blade
 * reloads as itself. v3 payloads and pre-M4 blades carry no usable `tierId`, so the fallback
 * honors the spec's numeric `minDamage`/`maxDamage`/`isWarded` when present and otherwise keeps
 * the ctor defaults — v3 behavior exactly.
 * @param {object} spec a `__type: 'tool'` spec
 * @returns {object|null}
 */
function deserializeTool(spec) {
  const Ctor = TOOL_CLASSES[spec.toolType];
  if (typeof Ctor !== 'function') return null;
  if (Ctor === MeleeWeapon) {
    // Tier-first: a known tier id rebuilds through the forge factory (name/damage/warded/tierId
    // all stamped by `createSword`). A corrupt or unknown tier string falls through to the ctor
    // fallback rather than throwing — `createSword` would reject it.
    if (typeof spec.tierId === 'string' && Object.prototype.hasOwnProperty.call(SWORD_TIERS, spec.tierId)) {
      return createSword(spec.tierId);
    }
    // Fallback (v3 payloads, pre-M4 blades, corrupt tiers): honor the persisted damage/warded
    // when present, else the ctor defaults (2-5, unwarded). An empty saved name falls back to
    // the ctor's own default (MeleeWeapon.js L125).
    const options = {};
    if (spec.name) options.name = spec.name;
    if (typeof spec.minDamage === 'number') options.minDamage = spec.minDamage;
    if (typeof spec.maxDamage === 'number') options.maxDamage = spec.maxDamage;
    if (typeof spec.isWarded === 'boolean') options.isWarded = spec.isWarded;
    return new MeleeWeapon(options);
  }
  const tool = new Ctor(Number.isInteger(spec.upgradeLevel) ? spec.upgradeLevel : UPGRADE_TIER.stone);
  if (tool._waterLeft != null && typeof spec.waterLeft === 'number') tool._waterLeft = spec.waterLeft;
  return tool;
}

/**
 * A spec list → rebuilt instances, `null` slots preserved: `__type: 'tool'` specs through
 * {@link deserializeTool}, everything else through the `StObject` ctor.
 * @param {Array<object|null>} list
 * @returns {Array<object|null>}
 */
function deserializeItems(list) {
  if (!Array.isArray(list)) return [];
  return list.map((spec) => {
    if (spec == null) return null;
    if (spec.__type === 'tool') return deserializeTool(spec);
    return new StObject(spec);
  });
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
        // M4 (v4): the Blight-Crawler counter (Q-148) — a demo extension owned by
        // monsterAI.js, NOT declared on `Crop`, so it only exists after the first blight.
        // It rides conditionally (the npcs `taught` rule): a never-blighted crop and a v3
        // payload keep the bare shape, and the AI's `?? 0` default answers the absence.
        ...(typeof crop.blightCount === 'number' ? { blightCount: crop.blightCount } : {}),
        // M19 (Q-197): a resolved Duskbell gamble rides conditionally on the same rule — only a
        // mature Duskbell that has spent a night gambling carries `'bloomed' | 'withered'`, so
        // ordinary crops and older saves keep their exact shape (no save-version bump, v8 stays).
        ...(crop.gamble === 'bloomed' || crop.gamble === 'withered' ? { gamble: crop.gamble } : {}),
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
      // M4 (v4): restore the blight counter when the payload carries one (conditional key —
      // v3 payloads and never-blighted crops omit it; the AI's `?? 0` answers the absence).
      if (typeof spec.crop.blightCount === 'number') crop.blightCount = spec.crop.blightCount;
      // M19 (Q-197): restore a resolved Duskbell gamble verdict (conditional key; absent on
      // ordinary crops and older payloads — the harvest helper's absence default answers base).
      if (spec.crop.gamble === 'bloomed' || spec.crop.gamble === 'withered') crop.gamble = spec.crop.gamble;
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
      // Milestone 2: the night state. The lantern bag persists as-is (fuel carries over — a save
      // taken at midnight resumes with whatever fuel is left); only PLACED lights persist (the
      // statics are re-seeded by the shell at boot, so storing them would duplicate them). A v1
      // payload has no `night` key and `deserialize` leaves a fresh bag alone.
      night: state.night != null && typeof state.night === 'object'
        ? {
            lantern: state.night.lantern != null && typeof state.night.lantern === 'object'
              ? {
                  fuel: typeof state.night.lantern.fuel === 'number' ? state.night.lantern.fuel : LANTERN_MAX_FUEL,
                  isOn: state.night.lantern.isOn === true,
                  autoOnFiredToday: state.night.lantern.autoOnFiredToday === true,
                }
              : null,
            placedLights: state.night.lightRegistry != null
              ? serializePlacedLights(state.night.lightRegistry)
              : [],
          }
        : null,
      // Milestone 3: the townsfolk meeting flags / conversation rotations and the errand bag.
      // v1/v2 payloads carry neither key — `deserialize` RESETS both to fresh bags on load.
      // `taught` (learned recipes, NpcShopOverlay) round-trips conditionally: the key rides only
      // when the entry actually carries an array, so a never-learned townsfolk keeps the exact
      // `{ met, rotation }` shape the headless seeds pin (verify-npcs.mjs deepEqual).
      npcs: state.npcs != null && typeof state.npcs === 'object'
        ? Object.fromEntries(Object.entries(state.npcs).map(([id, entry]) => [
            id,
            entry != null && typeof entry === 'object'
              ? {
                  met: entry.met === true,
                  rotation: Number.isInteger(entry.rotation) ? entry.rotation : 0,
                  ...(Array.isArray(entry.taught) ? { taught: entry.taught.slice() } : {}),
                }
              : { met: false, rotation: 0 },
          ]))
        : null,
      errands: state.errands != null && typeof state.errands === 'object'
        ? {
            completed: Array.isArray(state.errands.completed) ? state.errands.completed.slice() : [],
            pinnedId: typeof state.errands.pinnedId === 'string' ? state.errands.pinnedId : null,
          }
        : null,
      // Milestone 5 (v5): the three beacon relight flags and the progression bag. Both are new
      // keys — v1-v4 payloads lack them (deserialize migrates to fresh/closed shapes). The v5
      // spec's other "fields" are DERIVED, never stored: metNpcs rides `npcs`, completedErrands/
      // townPerks ride `errands`, mineElevatorMaxFloor derives from `deepestMineLevel` (the
      // ELEVATOR_CHECKPOINTS rule the shell already reads). `progression` rides a fresh default
      // when the live bag is missing (a hand-built session in a test harness), so serialize never
      // writes `null` for it.
      beacons: state.beacons != null && typeof state.beacons === 'object'
        ? {
            homestead: state.beacons.homestead === true,
            woods: state.beacons.woods === true,
            mine: state.beacons.mine === true,
          }
        : null,
      progression: {
        day1IntroDone: (state.progression?.day1IntroDone) === true,
        beatIndex: Number.isInteger(state.progression?.beatIndex) ? state.progression.beatIndex : 0,
        starterChestClaimed: (state.progression?.starterChestClaimed) === true,
        gameWon: (state.progression?.gameWon) === true,
        endlessMode: (state.progression?.endlessMode) === true,
        mineGuardiansCleared: (state.progression?.mineGuardiansCleared) === true,
        foragedToday: Array.isArray(state.progression?.foragedToday)
          ? state.progression.foragedToday.filter((m) => typeof m === 'string')
          : [],
        // M16 (Q-194): New Game+ echo cycle — written ONLY when positive (the `taught`/`blightCount`
        // conditional-key rule), so an ordinary run's payload is unchanged and the schema stays v8.
        ...(normalizeEchoCycle(state.progression?.cycle) > 0
          ? { cycle: normalizeEchoCycle(state.progression.cycle) }
          : {}),
      },
      // Milestone 9 (v7): the stations bag — always written in its sanitized shape.
      stations: sanitizeStations(state.stations),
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
          // Milestone 3 (v3): the tools in slots 0-5 ride this same list as
          // `__type: 'tool'` specs — the separate `hotbar` payload key is gone.
          items: (farmer.items?.asArray?.() ?? []).slice(0, farmer.maxItems ?? 26).map(serializeItem),
          tool: farmer.tool ?? 'hoe',
          // Milestone 3: the held SLOT index rides too — the digit/wheel selection is a 0-25
          // pointer, not a slot name (an item slot holds no tool), and a load that only restored
          // the chip would snap the hand back to the named tool slot.
          currentToolIndex: Number.isInteger(farmer.currentToolIndex) ? farmer.currentToolIndex : 0,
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
      // Milestone 8 (v6): the unified overworld's worked soil and crops (planted in the Homestead
      // field inside 'Overworld'). The overworld's props/terrain tiles are rebuilt deterministically
      // at boot, so only the DYNAMIC terrain features (HoeDirt/crops, cut features) ride the save.
      // Q-166 (v8): `scenery` is the non-default tree/rock prop state (chopped trees, stumps,
      // damaged/broken rocks) so removals survive a reload; an untouched world saves [].
      Overworld: session.locations.has(OVERWORLD_KEY)
        ? {
            terrainFeatures: [...(session.locations.get(OVERWORLD_KEY).terrainFeatures?.values() ?? [])]
              .map(serializeTerrainFeature)
              .filter((spec) => spec != null),
            scenery: session.locations.get(OVERWORLD_KEY).serializeSceneryChanges?.() ?? [],
          }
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
  // Milestone 8 (v6): a pre-v6 payload is migrated to the unified overworld FIRST — a pure,
  // non-mutating clone whose legacy zone keys/coordinates are translated onto 'Overworld'. Every
  // walk below then reads the migrated payload, so v1-v5 saves load exactly like natives. Keep
  // the original version around (`originalVersion`) in case a later migration step needs it.
  const originalVersion = payload.version;
  // Milestone 9: the chain is explicit and one step per version (never run the v5 translator on a
  // payload that is already v6): < 6 translates legacy zones onto 'Overworld', < 7 adds stations.
  // Q-166: < 8 adds the overworld's empty `scenery` list to an existing Overworld block.
  if (Number.isInteger(originalVersion)) {
    if (originalVersion < 6) payload = migrateV5ToV6(payload);
    if (originalVersion < 7) payload = migrateV6ToV7(payload);
    if (originalVersion < 8) payload = migrateV7ToV8(payload);
  }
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

  // --- night state (Milestone 2) -------------------------------------------
  // v1 payloads carry no `savedState.night` — the fresh lantern and empty registry stand (the
  // "leave it alone" degradation). v2: restore the lantern bag's scalars field by field (fuel
  // clamped 0..max), then swap the placed lights: drop the live placed lights first (a repeat
  // load must not duplicate them), import the saved rows, then prune any shaft-keyed rows — the
  // shafts were cleared above, so a torch placed down a shaft never survives the day. Statics
  // (`placed: false`) are never touched here: the shell re-seeds them at boot.
  const savedNight = savedState.night ?? null;
  if (savedNight != null && typeof savedNight === 'object' && state.night != null) {
    const savedLantern = savedNight.lantern;
    if (savedLantern != null && typeof savedLantern === 'object' && state.night.lantern != null) {
      state.night.lantern.fuel =
        typeof savedLantern.fuel === 'number' && Number.isFinite(savedLantern.fuel)
          ? Math.min(LANTERN_MAX_FUEL, Math.max(0, savedLantern.fuel))
          : state.night.lantern.fuel;
      state.night.lantern.isOn = savedLantern.isOn === true;
      state.night.lantern.autoOnFiredToday = savedLantern.autoOnFiredToday === true;
    }
    if (state.night.lightRegistry != null) {
      state.night.lightRegistry.lights = state.night.lightRegistry.lights.filter((l) => l.placed !== true);
      if (Array.isArray(savedNight.placedLights)) importPlacedLights(state.night.lightRegistry, savedNight.placedLights);
      pruneMineShaftLights(state.night.lightRegistry);
    }
  }

  // --- npcs + errands (Milestone 3) ------------------------------------------
  // v1/v2 payloads carry neither key: an old save predates the townsfolk and the board, so the
  // live session's bags are RESET to fresh seeds (not "left alone" — a mid-run load would
  // otherwise leak the current run's meetings/errands into the old payload's world). The shell
  // re-seeds the non-placed lights from the fresh errand bag on SNAPSHOT_IMPORTED, so a stale
  // run's streetlamps never survive the load either. Per-NPC arms only overwrite ids the payload
  // actually names: a payload missing a townsfolk keeps that townsfolk's fresh
  // `{ met: false, rotation: 0 }`. `taught` restores conditionally, mirroring serialize — the key
  // rides only when the payload carries an array. The errand bag restores both fields;
  // `pinnedId` must be a string or null, anything else unpins.
  if (savedState.npcs != null && typeof savedState.npcs === 'object') {
    // Round-2 fix: each entry is REBUILT from fresh state, never mutated in place. Reusing the live
    // entry kept any dirty `taught` when the payload omitted the key, and left townsfolk the payload
    // never named carrying the current run's meetings — both contradict the comment above.
    const next = Object.fromEntries(TOWNSFOLK_IDS.map((id) => [id, { met: false, rotation: 0 }]));
    for (const [id, savedEntry] of Object.entries(savedState.npcs)) {
      if (savedEntry == null || typeof savedEntry !== 'object') continue;
      const live = next[id] ?? { met: false, rotation: 0 };
      live.met = savedEntry.met === true;
      live.rotation = Number.isInteger(savedEntry.rotation) && savedEntry.rotation >= 0 ? savedEntry.rotation : 0;
      // `taught` restores conditionally, mirroring serialize — the key rides only when the payload
      // carries an array; otherwise the entry keeps its fresh (absent) taught.
      if (Array.isArray(savedEntry.taught)) live.taught = savedEntry.taught.slice();
      next[id] = live;
    }
    state.npcs = next;
  } else {
    state.npcs = Object.fromEntries(TOWNSFOLK_IDS.map((id) => [id, { met: false, rotation: 0 }]));
  }
  if (savedState.errands != null && typeof savedState.errands === 'object' && state.errands != null) {
    // The bag restores BOTH fields unconditionally: a payload without an array `completed` gets the
    // fresh empty list (a dirty live list never rides an old save), and `pinnedId` must be a string
    // or null — anything else unpins.
    state.errands.completed = Array.isArray(savedState.errands.completed) ? savedState.errands.completed.slice() : [];
    state.errands.pinnedId = typeof savedState.errands.pinnedId === 'string' ? savedState.errands.pinnedId : null;
  } else {
    state.errands = createErrandState();
  }

  // --- beacons + progression (Milestone 5) ---------------------------------
  // v5's two new keys. A v1-v4 payload lacks both, and the migration is deliberate rather than
  // "leave it alone": the live session's bags are REPLACED with the fresh/migrated shapes — fresh
  // all-dark beacons, and the CLOSED progression (intro done, beats done, chest claimed — Q-5: an
  // old save is never hijacked back into the Day-1 tutorial). Per-field arms only overwrite fields
  // the payload actually carries; a corrupt field keeps the fresh default. The load invariant is
  // enforced last: `endlessMode` implies `gameWon` — a payload claiming endless without the win
  // lands the win instead (endless is only ever reachable ON TOP of the ending).
  if (savedState.beacons != null && typeof savedState.beacons === 'object') {
    state.beacons = state.beacons ?? createBeaconState();
    state.beacons.homestead = savedState.beacons.homestead === true;
    state.beacons.woods = savedState.beacons.woods === true;
    state.beacons.mine = savedState.beacons.mine === true;
  } else {
    state.beacons = createBeaconState();
  }
  if (savedState.progression != null && typeof savedState.progression === 'object') {
    const fresh = legacyProgressionState(); // every absent field starts closed; carried fields overwrite
    const saved = savedState.progression;
    state.progression = {
      ...fresh,
      day1IntroDone: typeof saved.day1IntroDone === 'boolean' ? saved.day1IntroDone : fresh.day1IntroDone,
      beatIndex: Number.isInteger(saved.beatIndex) && saved.beatIndex >= 0 && saved.beatIndex <= BEATS_DONE
        ? saved.beatIndex
        : fresh.beatIndex,
      starterChestClaimed: typeof saved.starterChestClaimed === 'boolean'
        ? saved.starterChestClaimed
        : fresh.starterChestClaimed,
      gameWon: saved.gameWon === true,
      endlessMode: saved.endlessMode === true,
      mineGuardiansCleared: saved.mineGuardiansCleared === true,
      foragedToday: Array.isArray(saved.foragedToday) ? saved.foragedToday.filter((m) => typeof m === 'string') : [],
      // M16 (Q-194): a positive integer echo cycle rides through; absent/corrupt values keep the
      // ordinary-run shape (no `cycle` key — legacyProgressionState stays the exact closed bag).
      ...(normalizeEchoCycle(saved.cycle) > 0 ? { cycle: normalizeEchoCycle(saved.cycle) } : {}),
    };
    // The invariant, both directions: endless without a win is not a state — the win lands
    // underneath it. And a win WITHOUT endless (a save taken between the Drive Out choice and the
    // credits card's Stay/Title answer) resumes in endless mode on load — the single chokepoint
    // every load passes through, so the ending never replays (M5 advisory: Drive Out is
    // non-destructive; loading a gameWon save resumes cleanly).
    if (state.progression.endlessMode === true) state.progression.gameWon = true;
    if (state.progression.gameWon === true && state.progression.endlessMode !== true) {
      state.progression.endlessMode = true;
    }
  } else {
    state.progression = legacyProgressionState();
  }

  // --- stations (Milestone 9, v7) ------------------------------------------
  // A pre-v7 payload carries no `stations` key (the migration above seeds a fresh one): the live
  // bag is REPLACED with the sanitized saved shape — or a fresh bag when absent — never left
  // alone, so a cross-run load cannot leak the previous run's discoveries or beds.
  state.stations = sanitizeStations(savedState.stations);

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

  // --- the unified overworld (Milestone 8, v6) ------------------------------
  // The overworld's worked soil + crops (planted in the Homestead field). Present ONLY in v6+
  // payloads: a migrated v5 save has no `locations.Overworld` block, so the boot-seeded overworld
  // terrain is left alone rather than wiped (an old save never had those crops anyway). The
  // overworld's props and ground are rebuilt deterministically at boot; only the dynamic terrain
  // features are restored, replayed spec by spec like the farm's.
  const overworld = session.locations.get(OVERWORLD_KEY) ?? null;
  const savedOverworld = savedLocations.Overworld;
  if (
    overworld != null &&
    savedOverworld != null &&
    typeof savedOverworld === 'object' &&
    Array.isArray(savedOverworld.terrainFeatures)
  ) {
    overworld.terrainFeatures.clear();
    for (const spec of savedOverworld.terrainFeatures) {
      deserializeTerrainFeature(spec, overworld);
    }
  }
  // Q-166 (save v8): reconcile the overworld's breakable tree/rock scenery with the save. A v8
  // payload lists only non-default scenery; a v6/v7 payload (migrated to scenery: []) or any
  // payload with an Overworld block but no scenery list loads a pristine forest. A migrated v5
  // payload has no Overworld block, so the live scenery is left alone like its terrain features.
  if (overworld != null && savedOverworld != null && typeof savedOverworld === 'object') {
    if (Array.isArray(savedOverworld.scenery) || Array.isArray(savedOverworld.terrainFeatures)) {
      overworld.applySceneryChanges?.(Array.isArray(savedOverworld.scenery) ? savedOverworld.scenery : []);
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

    // Milestone 4 (v4): the stamina tank is pinned by the LIVE farmer (Player.js L66
    // `maxStamina: 100`), never the payload — a v3 save may still carry the source's 270
    // default (Farmer.cs L599). The live bar wins: when the payload's tank is wider, the
    // saved stamina rescales proportionally onto it (`stamina / savedMax * liveMax`) so the
    // M4 combat math and the HUD read one bar. Both bars then clamp as corruption defense:
    // the Number.isFinite guards reject NaN/Infinity (a bare typeof check lets them through)
    // and the > 0 guard on the health tank also rejects a corrupt 0/negative maxHealth (which
    // would otherwise make the clamp answer a negative health), and health clamps to the
    // FINAL maxHealth — the payload's own tank when present — so a corrupt payload can never
    // load an overfull bar. Health defaults are 100/100 on both classes, so the clamp only
    // ever bites a corrupt payload.
    const liveMaxStamina = farmer.maxStamina;
    const savedMaxStamina = Number.isFinite(savedFarmer.maxStamina) ? savedFarmer.maxStamina : liveMaxStamina;
    const savedStamina = Number.isFinite(savedFarmer.stamina) ? savedFarmer.stamina : farmer.stamina;
    const rescaledStamina =
      savedMaxStamina > liveMaxStamina && liveMaxStamina > 0
        ? (savedStamina / savedMaxStamina) * liveMaxStamina
        : savedStamina;
    farmer.stamina = Math.min(Math.max(rescaledStamina, 0), liveMaxStamina);
    const liveMaxHealth = farmer.maxHealth;
    const savedMaxHealth =
      Number.isFinite(savedFarmer.maxHealth) && savedFarmer.maxHealth > 0
        ? savedFarmer.maxHealth
        : liveMaxHealth;
    const savedHealth = Number.isFinite(savedFarmer.health) ? savedFarmer.health : savedMaxHealth;
    farmer.maxHealth = savedMaxHealth;
    farmer.health = Math.min(Math.max(savedHealth, 0), savedMaxHealth);
    farmer.farmingLevel = savedFarmer.farmingLevel ?? farmer.farmingLevel;
    farmer.miningLevel = savedFarmer.miningLevel ?? 0;
    farmer.combatLevel = savedFarmer.combatLevel ?? 0;
    farmer.foragingLevel = savedFarmer.foragingLevel ?? 0;
    farmer.fishingLevel = savedFarmer.fishingLevel ?? 0;
    farmer.luckLevel = savedFarmer.luckLevel ?? 0;
    if (Array.isArray(savedFarmer.experiencePoints)) farmer.experiencePoints = savedFarmer.experiencePoints.slice();
    if (Array.isArray(savedFarmer.newLevels)) farmer.newLevels = savedFarmer.newLevels.slice();

    // Inventory: rebuild the item list, padded to maxItems with trailing nulls. Milestone 3
    // (v3): `items` IS the 26-slot surface and the tools ride it as `__type: 'tool'` specs —
    // `deserializeItems` rebuilds them as real `Tool`s. v1/v2 payloads carry the old 12-slot
    // items plus the separate `hotbar` payload; the migration below rebuilds the six tool slots
    // from it (stone-tier defaults where the payload is missing or corrupt, the same fallback
    // `makeHotbar` gave) and shifts the old item stacks into the backpack region (slots 8+),
    // so no save loses anything. The compat hotbar view is NOT rebuilt: its getters read the
    // live slots, so the `overwriteWith` below shows through to every `player.hotbar.<slot>` reader.
    if (farmer.items != null && typeof farmer.items.overwriteWith === 'function') {
      const maxItems = farmer.maxItems ?? 26;
      const legacyHotbar =
        savedFarmer.hotbar != null && typeof savedFarmer.hotbar === 'object' ? savedFarmer.hotbar : null;
      let restored;
      if (legacyHotbar != null) {
        // --- v1/v2 migration: 12-slot items + hotbar payload -> 26-slot unified layout ---
        restored = new Array(maxItems).fill(null);
        // Tool slots 0-5, by TOOL_ORDER name. Defaults are the old `makeHotbar`'s stone tier;
        // a saved entry overrides its tier (and the can's charge). Tier FIRST, charge LAST —
        // the ctor sizes the can's tank from the tier, and the charge assignment must not be
        // overwritten by a later tier resize (Tool.js L152-157's setter resizes AND refills).
        const legacyCtors = { hoe: Hoe, can: WateringCan, pickaxe: Pickaxe, axe: Axe };
        for (let i = 0; i < TOOL_ORDER.length && i < maxItems; i++) {
          const slot = TOOL_ORDER[i];
          const savedTool =
            typeof slot === 'string' && Object.hasOwn(legacyHotbar, slot) && typeof legacyHotbar[slot] === 'object'
              ? legacyHotbar[slot]
              : null;
          const tier = savedTool != null && Number.isInteger(savedTool.upgradeLevel)
            ? savedTool.upgradeLevel
            : UPGRADE_TIER.stone;
          if (slot === 'seeds') {
            // The legacy slot held a `SeedTool` — v3's slot holds a stackable seed `Item`
            // instead, and the legacy payload carries no seed id, so it comes back as the
            // current start seed (`SEED_FOR_TOOL.seeds`, the turnip at the Autumn boot).
            restored[i] = createDebrisItem(`(O)${SEED_FOR_TOOL.seeds}`);
          } else if (slot === 'sword') {
            restored[i] = new MeleeWeapon({}); // options-only ctor; the demo's rusty sword
          } else {
            const tool = new legacyCtors[slot](tier);
            if (tool._waterLeft != null && typeof savedTool?.waterLeft === 'number') {
              tool._waterLeft = savedTool.waterLeft;
            }
            restored[i] = tool;
          }
        }
        // Old item stacks shift into the backpack region (slots 8+), order preserved.
        const oldItems = deserializeItems(savedFarmer.items);
        for (let i = 0; i < oldItems.length; i++) {
          const dest = 8 + i;
          if (oldItems[i] != null && dest < maxItems) restored[dest] = oldItems[i];
        }
      } else {
        // --- v3: the whole surface is already in `items`, tools included ---
        restored = deserializeItems(savedFarmer.items);
      }
      while (restored.length < maxItems) restored.push(null);
      farmer.items.overwriteWith(restored.slice(0, maxItems));
    }

    // Hand cache: own-property checks only — a corrupt slot name like `'toString'` indexes the
    // compat view's inherited `Object.prototype` members (truthy), so the fallback must reject
    // anything that is not a real TOOL_ORDER slot. `selectTool` re-points the hand cache through
    // the unified inventory; a duck-typed farmer without it gets the direct write.
    const heldSlot = typeof savedFarmer.tool === 'string' && Object.hasOwn(farmer.hotbar ?? {}, savedFarmer.tool)
      ? savedFarmer.tool
      : 'hoe';
    farmer.tool = heldSlot;
    // Milestone 3: the held SLOT index restores first when the payload carries a sane one —
    // `selectSlot` re-points `currentTool`/`currentToolIndex` AND the chip (slots 0-5), so the
    // hand lands exactly where the save held it (an item slot holds no tool name; the chip keeps
    // the saved value, mirroring in-game behaviour). The index is range-checked HERE because
    // `Player.selectSlot` has no guard of its own; a missing or out-of-range index falls back to
    // the tool-chip path below.
    const savedToolIndex = savedFarmer.currentToolIndex;
    const itemSlots = farmer.items?.items ?? [];
    if (
      Number.isInteger(savedToolIndex) && savedToolIndex >= 0 &&
      savedToolIndex < (farmer.maxItems ?? 26) && savedToolIndex < itemSlots.length &&
      typeof farmer.selectSlot === 'function'
    ) {
      farmer.selectSlot(savedToolIndex);
    } else if (typeof farmer.selectTool === 'function') {
      farmer.selectTool(farmer.tool);
    } else if (farmer.hotbar != null) {
      farmer.currentTool = farmer.hotbar[farmer.tool] ?? farmer.hotbar.hoe;
    }

    // Forge queue: rebuild the queued tool the way ShopOverlay.js L192 does — from the unified
    // inventory's tool slot now, not a separate hotbar object.
    if (savedFarmer.toolBeingUpgraded != null && typeof savedFarmer.toolBeingUpgraded === 'object') {
      const queuedSpec = savedFarmer.toolBeingUpgraded;
      const slot = queuedSpec.hotbarSlot ?? null;
      // Only the four forge-upgradeable slots can ever be queued — a held seed slot or a corrupt
      // key queues nothing (the UPGRADEABLE_SLOTS check is the guard the hasOwn check used to be).
      const held = typeof slot === 'string' && UPGRADEABLE_SLOTS.includes(slot)
        ? farmer.items?.items?.[TOOL_ORDER.indexOf(slot)] ?? null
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
    // Milestone 4: the 0-HP downed latch is transient — a load always wakes the farmer, never
    // mid-collapse (mirrors Player.reset, which clears it alongside the pair above).
    farmer.isDowned = false;
    farmer.walkPhase = 0;
    farmer.swing = 0;
    farmer.flash = 0;
    farmer.facingDirection = savedState.location?.facing ?? FACING.DOWN;
  }

  // --- warp: exact location + position + facing ----------------------------
  // The WARP_LOCATION command moves the farmer between locations (commands.js
  // `warpFarmer`) and the game's WARPED listener (game.js L203-228) snaps the
  // camera for free. `bypassCurfew: true` skips the Milestone-2 curfew door lock:
  // a save taken at 23:00 must load its farmer back onto the tile he saved on,
  // even inside a locked town interior. `tx`/`ty` are TILE coordinates (the warp
  // centers on them); the sub-tile pixel position is re-applied after and the
  // cache is refreshed before anything reads it back.
  const location = savedState.location ?? null;
  if (location != null && typeof location === 'object' && session.locations.has(location.key)) {
    const targetLoc = session.locations.get(location.key) ?? null;
    let tx = location.tx ?? 0;
    let ty = location.ty ?? 0;
    let px = typeof location.x === 'number' ? location.x : null;
    let py = typeof location.y === 'number' ? location.y : null;
    // Q-168: an interior whose layout shrank (Farmhouse 14x10 -> 11x8) can leave an old save's tile
    // in a wall / out of bounds / under new furniture. Fall back to the room's entry tile and drop
    // the stale sub-tile pixel position so the farmer is centred there instead of in the furniture.
    if (
      targetLoc != null && targetLoc.entryTile != null &&
      typeof targetLoc.isWalkableTile === 'function' && !targetLoc.isWalkableTile(tx, ty)
    ) {
      tx = targetLoc.entryTile.x;
      ty = targetLoc.entryTile.y;
      px = null;
      py = null;
    }
    session.dispatch({
      type: 'WARP_LOCATION',
      key: location.key,
      x: tx,
      y: ty,
      facing: location.facing ?? FACING.DOWN,
      bypassCurfew: true,
    });
    if (farmer != null && px != null && py != null) {
      farmer.position.x = px;
      farmer.position.y = py;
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