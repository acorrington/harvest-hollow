/**
 * game.js — the orchestrator: wires the engine, the session, the world, the farmer and the draw
 * layers together, and owns the input surface (hotkeys, the use button, sleep, warps).
 *
 * Extracted from the old `registerGame` closure in `src/js/main.js` (L1498-3167) with three
 * changes beyond imports/exports:
 *   - the auto-step warp pad system is gone; the Farm <-> Mine loop is now `MINE_ENTRANCE_TILE`
 *     + `X` (interact), `M` (toggle), and the ruleset's CHECK_ACTION warps (commands.js);
 *   - the HUD / overlay / title draw layers moved to `render/HudLayer.js` and
 *     `render/OverlayLayers.js` as deps-injected factories;
 *   - `hostDayKeys` is gone: `beginSleep` dispatches one `ADVANCE_DAY` and every registered
 *     location rolls exactly once (Game1.cs L8411-8415), with `FarmWorld.dayUpdate` owning the
 *     overnight sale + summary.
 *
 * @module game
 */
import { GameEngine } from '../../engine/GameEngine.js';
import { Camera } from '../../engine/Camera.js';
import { Particles } from '../../engine/Particles.js';
import { clamp, smoothing } from '../../engine/math.js';
import { FarmWorld } from './world/FarmWorld.js';
import { Player } from './world/Player.js';
import { Tool } from '../../js/tools/Tool.js';
import {
  buildHollowWorld, PORCH_LANDING, HOLLOW_STATIC_LIGHTS, HOLLOW_BEACON_LIGHTS,
  OVERWORLD_START, isHighwayExitTile, applyBeaconRelight, applyBeaconUnlight, applyHighwayState,
} from './world/hollowWorld.js';
import {
  OVERWORLD_KEY, OVERWORLD_LANDMARKS, overworldRegionAt,
} from '../../js/world/overworld.js';
// Milestone 9: the Hollow's stations (pure rules + the bag), the diegetic map's discovery and the
// inventory room gate the stations share with the shops.
import {
  createStationsState, greenhousePlant, greenhousePlotState, greenhouseHarvest,
  millQuote, colonyAvailable, colonyEat, COLONY_MEAL,
  clinicAvailable, clinicRest, CLINIC_REST, churchNextLeaf, claimCabinCache, CABIN_CACHE_GRANTS,
} from '../../js/world/hollowStations.js';
import { discoverAround, markerById } from '../../js/world/hollowMap.js';
import { hasRoomForOutputs, consumeAll } from '../../js/items/InventoryOps.js';
import { telegraphFor } from '../../js/monsters/monsterData.js';
import {
  SIM_TILE, ART_TILE, PIXEL_ZOOM, VIEW_SCALE, MAP_TILES_X, MAP_TILES_Y,
  DAY_START_MINUTE, DAY_END_MINUTE,
  AMBER_MINUTE, CURFEW_MINUTE, NIGHTFALL_MINUTE, MIDNIGHT_MINUTE, minutesPerSecond,
  HOTKEY_CODES, TOOLS, COLORS, cap, SEASON_DISPLAY, TOOL_ORDER, CROP_DATA,
} from './constants.js';
import {
  paintPlayerArt, paintMonsterArt, paintNpcArt, paintProp, paintResourceClump, paintStoneObject,
  paintChest, paintShippingBin, paintTree, paintGrass,
} from './render/painters.js';
import { createHudLayer } from './render/HudLayer.js';
import { computeZoomPlan, stepZoom, zoomLabel, autoScaleFor, zoomFloorFor, clampShakeOffset, K_MIN, K_MAX } from './render/viewPolicy.js';
import { lightsInViewport, tileRectInViewport } from './render/culling.js';
import { createSettings } from './settings.js';
import { createOverlayLayer, createTitleLayer, titleMenuLayout, titleMenuHit } from './render/OverlayLayers.js';
// M17 (Q-195): the live dusk title backdrop, the playable cold open (+ its DOM Skip button), the
// Morning Report card, and the postcard / Night Strip PNG composers.
import { createTitleBackdropLayer } from './render/TitleBackdropLayer.js';
// M18 (Q-196): the expressive light network — persistent ember-line/reflector-beam world art and
// the Lantern Sight planning overlay.
import { createLightNetworkLayer } from './render/LightNetworkLayer.js';
import { createLanternSightLayer } from './render/LanternSightLayer.js';
import { createColdOpenLayer } from './render/ColdOpenLayer.js';
import { createColdOpenOverlay } from './render/ColdOpenOverlay.js';
import { createMorningReportOverlay } from './render/MorningReportOverlay.js';
import { composePostcard } from './render/PostcardComposer.js';
import { SceneRenderer } from './render/SceneRenderer.js';
import { shouldPersistPinch } from './touch/pinch.js';
import { drawEntity } from './render/renderer.js';
import { paintDebris } from './render/debrisPainters.js';
import { createDebugPanel } from './render/DebugPanel.js';
import { createMinePromptOverlay } from './render/MinePromptOverlay.js';
import { createShopOverlay, LANTERN_OIL, countStacks, consumeStacks } from './render/ShopOverlay.js';
import { createSaveOverlay } from './render/SaveOverlay.js';
// Milestone 3: the three townsfolk modals — the dialogue card, the NPC counters and the Diner's
// notice board. Each is a deps-injected factory with the same DOM-safe guard as the rest of the
// shell's overlays (answers `null` without a `document.body`, headless-safe).
import { createDialogueOverlay } from './render/DialogueOverlay.js';
import { createNpcShopOverlay } from './render/NpcShopOverlay.js';
import { createNoticeBoardOverlay } from './render/NoticeBoardOverlay.js';
// Milestone 9: Vance's road map — the diegetic parchment overlay (Tab / the touch MAP button).
import { createMapOverlay } from './render/MapOverlay.js';
// Milestone 5: the Highway Exit's epilogue/credits card — the win's presentation layer, modelled on
// DialogueOverlay (DOM-safe factory, own engine-pause reason, raw key listener). The headless half
// (`chooseEpilogue`, the auto-save) stays in game.js's callbacks; the card only presents.
import { createEpilogueOverlay } from './render/EpilogueOverlay.js';
// Q-176: the fresh-run story intro (skippable DOM storybook between the title card and play).
import { createIntroOverlay } from './render/IntroOverlay.js';
// M11 (Q-188): the Beacon relight vision card and the Field Notes journal.
import { createBeaconVisionOverlay } from './render/BeaconVisionOverlay.js';
import { createFieldNotesOverlay } from './render/FieldNotesOverlay.js';
// Q-191: the in-game Field Guide monster codex (L hotkey / pause row).
import { createFieldGuideOverlay } from './render/FieldGuideOverlay.js';
import { buildFieldNotes } from '../../js/progression/fieldNotes.js';
// M17 (Q-195): the one-more-day loop — Dusk Forecast + Morning Report rules, the Night Strip capture
// schedule and the playable cold-open state machine (all pure/headless).
import {
  duskForecastAt, createNightStats, hasMorningReport, morningReportFor, shouldOpenMorningReport,
} from '../../js/progression/valleyRhythm.js';
import {
  NIGHT_STRIP_THUMB, createNightStripState, dueNightStripShots, nightStripPanels,
} from '../../js/progression/nightStrip.js';
import { createColdOpenState, coldOpenStep, coldOpenSkip } from '../../js/progression/coldOpen.js';
import { createPrecipitationLayer } from './render/PrecipitationLayer.js';
// Q-171: the night fog layer — cool haze bands, creeping edge veils and slow world-space fog banks
// that roll in as darkness falls (curfew -> nightfall), outdoors only.
import { createNightFogLayer } from './render/NightFogLayer.js';
// Milestone 6 (Gate-1 Q2): the shell's Web Audio half — the graph that renders the rules
// `js/audio/cueRules.js` owns. The manager never decides a cue; the shell asks the rules and the
// manager sounds them. Node-safe by contract (the tests inject a recording backend).
import { createAudioManager } from './audio/AudioManager.js';
import { GameSession } from '../../engine/GameSession.js';
import { SaveManager, createBrowserStorage } from '../../engine/SaveManager.js';
import { SAVE_GAME_VERSION } from './ruleset/serializer.js';
import { stardewDemoRuleset } from './ruleset/index.js';
import { createDebrisItem, DROP_CATALOG } from './ruleset/itemCatalog.js';
import { CraftingRecipe } from '../../js/crafting/CraftingRecipe.js';
import { Object as StObject } from '../../js/objects/Object.js';
import { FACING } from '../../js/characters/Character.js';
import { Crop } from '../../js/crops/Crop.js';
import { BOULDER_INDEX } from '../../js/terrain/ResourceClump.js';
// Milestone 2: the headless lighting math. `HollowClock` owns the day's phase thresholds and the
// darkness curve, `Lantern` the fuel budget and the on/off latch, `LightRegistry` the per-location
// lights and the Safe/Exposed query — all three are pure state arithmetic the shell feeds, and the
// persisted bag rides `session.state.night` (see `ruleset/commands.js` + `ruleset/serializer.js`).
import { darknessAt, phaseAt, isNight, NIGHT_DARKNESS, curfewEveEdge } from '../../js/lighting/HollowClock.js';
import {
  tickLantern, toggleLantern, maybeAutoOn, refillLantern, lanternTier, lanternRadius, lanternRepels,
  LANTERN_MAX_FUEL, OIL_REFILL,
} from '../../js/lighting/Lantern.js';
import { seedStaticLight, placeLight, getSafetyState, lightsFor, removeLight } from '../../js/lighting/LightRegistry.js';
// M18 (Q-196): light network placement costs / brazier links / reflector facing helpers.
import {
  LIGHT_NETWORK, brazierLinkIds, emberLineTiles, missingNetworkMaterials, nextReflectorFacing,
  normalizeFacing, reflectorBeamTiles,
} from '../../js/lighting/lightNetwork.js';
// Milestone 6 (Gate-1 Q2): the headless audio rules — the curfew bell's crossing edge and its
// re-syncable latch, the dusk cricket ambient's window, and the Hollowed silence radius. Pure state
// arithmetic: the shell feeds them the clock, the outdoors answer and the live-Hollowed distance,
// and the `AudioManager` renders whatever comes back.
import { curfewBellEdge, syncBellLatch, cricketAmbient, soundtrackAt } from '../../js/audio/cueRules.js';
// Milestone 4: the headless monster layer — the AI tick loop (`tickMonsters`), the melee swing
// resolver (`resolveMonsterSwing`, the single combat driver per Q-152), the two outdoor raid
// archetypes the nightfall seam spawns, and the weapon-type table the sword wrapper replicates.
import { tickMonsters } from '../../js/monsters/monsterAI.js';
import { resolveMonsterSwing } from '../../js/combat/combatResolver.js';
// M14 (Combat Feel, Q-190): the pure combat-feel rules (dodge, weapon rhythm, swing feedback,
// lantern bash, threat-edge / bell-ripple math, touch swing buffer, haptics) and the UI draw layer.
import {
  DODGE, dodgePlan, dodgeInvincibilityState, weaponRhythmFor, swingFeedbackFor,
  LANTERN_BASH, lanternBashTargets, BELL_RIPPLE_MS, TOUCH_SWING_BUFFER_MS,
  swingBufferAfterPress, swingBufferStep, hapticPattern,
} from '../../js/combat/combatFeel.js';
import { createCombatFeelLayer } from './render/CombatFeelLayer.js';
// M13 (Signature Nights, Q-192): the pure night-rhythm/pressure-room rules and the presentation
// layer for fog-wall landmark veils, storm lightning, watcher whispers and the relic halo.
import {
  STORM_NIGHT_EVERY, STORM_NIGHT_FIRST, WATCHER_STAGE, FIRST_CRY,
  stormNightAt, fogWallNightAt, firstCryAt, signatureNightAt, watcherWhisperPulse,
  stormLampRadiusScale, pressureRoomAt, BRIDGE_ROOM, PITCH_DARK_ROOM, RELIC_ROOM, GUARDIAN_ROOM,
  isOnBridgeSpan, bridgeQuakeAt, bridgeCollapseDue, lightGuardianDamage, relicClaimReady,
} from '../../js/monsters/signatureNights.js';
import { createSignatureNightLayer } from './render/SignatureNightLayer.js';
import { DeepDweller } from '../../js/characters/DeepDweller.js';
// M19 (Q-197): the Dusk Gamble crop verdicts + the night's paranoia set-pieces and tells.
import { DUSK_GAMBLE, duskHarvestFor } from '../../js/crops/duskGamble.js';
import {
  SCARECROW_NIGHT, WISP_TELL, PORCH_KNOCK, scarecrowPlanAt, scarecrowTellAt, wispTellAt,
  porchKnockWindowAt, porchKnockOutcomeAt, porchKnockTellsAt,
} from '../../js/monsters/paranoiaTells.js';
import { ScarecrowMimic } from '../../js/characters/ScarecrowMimic.js';
// M20 (Q-198): The Valley's Week — the Sunday Harvest Table and the Sunday-night Hollow Tide.
import {
  VALLEYS_WEEK, HARVEST_TABLE_LINES, isSundayAt, harvestTableOpenAt, isHarvestTableProduce,
  harvestTablePayout, gatherSeatFor, hollowTideAt, hollowTidePlanAt,
} from '../../js/progression/valleysWeek.js';
// M15 (Atmosphere & Showcase, Q-193): pure ambience/weather/caption/first-time-tip rules, the
// world-transition atmosphere draw layer and the Photo Mode / postcard card.
import {
  ambienceAt, isDuskDayAt, wailerScreamPan, postcardCaption, firstTimeTipFor,
} from '../../js/atmosphere/atmosphere.js';
import { createAtmosphereLayer } from './render/AtmosphereLayer.js';
import { createPhotoOverlay } from './render/PhotoOverlay.js';
// Milestone 4 (Chunk 5): the Cozy Fail State resolver — one headless `resolveCozyFail` both fail
// triggers route through (0 HP and the 2:00 AM pass-out). It applies the penalty and the rescue
// heal; the wake (porch warp, 50/100 stamina) is the shell's `beginSleep`, fed `wakeStamina`.
import { resolveCozyFail } from '../../js/monsters/cozyFail.js';
import { BlightCrawler } from '../../js/characters/BlightCrawler.js';
import { WispLure } from '../../js/characters/WispLure.js';
// Milestone 5: the Night-1 rail watcher — a scripted, dormant Hollowed that never joins the
// `tickMonsters` feed; it stands 8 tiles beyond the porch light and melts on approach or swing.
import { Hollowed } from '../../js/characters/Hollowed.js';
// Q-172: The Wailer — the midnight outdoor stalker (slow, 160 HP, screams every 12 s).
import { Wailer } from '../../js/characters/Wailer.js';
// Milestone 5: the finale chamber's two constants — the floor number the guardian kill path
// checks and the fixed guardian plan whose length is the gate's kill count. The band module's
// own suite pins the two floor constants equal (Q-155), so the shell reads the layout file's.
import { FINALE_MINE_LEVEL } from './ruleset/mineLayouts.js';
import { FINALE_MONSTER_PLAN } from '../../js/monsters/mineMonsterBands.js';
import { WEAPON_TYPE } from '../../js/tools/MeleeWeapon.js';
// Milestone 3: the Autumn boot date — `new WorldDate(1, 2, 1)` is Fall 1, Year 1 (season index 2).
import { WorldDate } from '../../js/calendar/WorldDate.js';
// Milestone 3: the townsfolk, their three-state routines and the errand bag — all headless. The
// shell reads the frozen tables (`TOWNSFOLK`/`TOWNSFOLK_IDS`), the routine machine (`routineAt` —
// "where is this NPC at this minute") and the errand manager (`createErrandState` for the KeyR
// reset, `hasPerk`/`perkLights` for the notice board's perks). `doorLockMinute` is the curfew
// gate's own arithmetic, shared verbatim with commands.js's `WARP_LOCATION` so a locked door and
// its knock dialogue never disagree.
import {
  TOWNSFOLK, TOWNSFOLK_IDS, doorLockMinute,
  ITEM_PARSNIP, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_SUN_FLAX, ITEM_AMBER,
  ITEM_MOON_BLOOM, ITEM_GHOST_CAP, ITEM_WICK_REED, ITEM_EMBER_BEET,
  ITEM_DUSKBELL_SEEDS, ITEM_DUSKBELL, ITEM_DUSKBELL_BLOOM, ITEM_HOLLOW_HUSK,
} from '../../js/npcs/townsfolkData.js';
import { routineAt, commuteAt, strollAt, visitAt } from '../../js/npcs/NpcRoutine.js';
// M12 (Living Town, Q-189): the daily ritual windows + the two-person street chats (pure reads).
import { townRitualAt, ritualLightAt, chatPairAt, TOWN_CHAT_HEAR_RANGE } from '../../js/npcs/townLife.js';
import { createErrandState, hasPerk, perkLights } from '../../js/errands/ErrandManager.js';
// Milestone 5: the four headless story/light/spawn/harvest leaves — the Day-1 beat bag and the
// win/endless pair (`js/progression/hollowProgression.js`), the three Beacon recipes and their
// atomic in-person relight (`js/lighting/beacons.js`), the pure night-spawn plan and the night-1
// safety rail (`js/monsters/nightSpawnPlan.js`), and the Moon-Bloom night-harvest gate
// (`js/crops/harvestGates.js`). All four are import-free leaves the shell feeds; none reads the
// engine or the world builder.
import {
  createProgressionState, advanceBeat, endDay1, claimStarterChest, nextLead,
  objective as progressionObjective, chooseEpilogue,
} from '../../js/progression/hollowProgression.js';
// M16 (The Valley Remembers, Q-194): the pure New Game+ / echo rules derived from one optional
// `progression.cycle` integer (extra Wailers, pre-lit Beacon #1, Marge's memory, harder fog nights).
import {
  echoesFor, echoCycle, nextEchoCycle, echoWailerCount, echoFogWaveBonus, echoFogDensityScale,
  echoStartToast,
} from '../../js/progression/valleyRemembers.js';
// M16 review fix: the mine's class-level statics (looted chests/carts/elevators, crafted stairs,
// mushroom levels) — `resetToFreshRun` resets them with the serializer's own helper so a New Game+
// cycle never inherits the finished run's cleared floors.
import { MineShaft } from '../../js/locations/MineShaft.js';
import { checkBeaconRecipe, relightBeacon, isBeaconLit } from '../../js/lighting/beacons.js';
// Gate-2: `NIGHT1_RAIL` rides with the plan — Q-163 keeps the rail's distances (standoff, melt)
// in the plan's own table, and the shell's watcher tile and melt radius read them from there.
import { getNightSpawnPlan, wailerSpawnAt, fogNightAt, NIGHT1_RAIL } from '../../js/monsters/nightSpawnPlan.js';
// M10 (Nightfield): the light crops — mature Moon-Bloom (night glow) and Wick-Reed (ward) emit
// dynamic lights derived from live HoeDirt features.
import { cropLightsFor } from '../../js/crops/cropLights.js';
import { canHarvestCrop, harvestBlockReason } from '../../js/crops/harvestGates.js';
// Milestone 6: the touch layer — the pure virtual-code input state machine, the pointer-coarse
// mode detector and the two DOM overlays (the control strip and the pause menu). All four are
// Node-safe: the headless suites construct the machines directly, and the DOM modules answer
// `null` without a `document.body`, so every call site below optional-chains.
import { createTouchInputState } from './touch/touchInput.js';
import { createTouchMode } from './touch/touchMode.js';
import { createTouchControls } from './touch/TouchControls.js';
import { createPauseOverlay } from './touch/PauseOverlay.js';
// Q-180: the pure smart-action read behind the touch strip's single context primary button.
import { contextAction } from './touch/contextAction.js';
// Q-184: swallow the trailing synthetic click of the tap that opened a DOM overlay.
import { armOpeningClickGuard } from './touch/clickGuard.js';
// Q-181: facing world interactables (chests, doors, stations, mine ladders) feed the smart primary
// the same tile read the interact press uses — the mine tile ids live in the shared constants.
import { LAYER, MINE_TILE_SHEET_ID, MINE_TILES } from '../../js/constants.js';
// Q-179: the pure guard for the hide/pagehide auto-save flush (mobile session resilience).
import { shouldFlushAutoSave } from './world/autosaveGuard.js';

// The Mine lobby's landing tile: the open tile under the entrance's U ladder, facing DOWN toward
// the hall. Both warp legs use it — `KeyM` walking in and `tryInteract`'s entrance branch — so a
// template change moves one constant instead of two dispatch sites.
const MINE_LOBBY_LANDING = { key: 'Mine', x: 14, y: 3, facing: FACING.DOWN };

// The crafted torch's qualified id — the same `(O)93` the recipe's output field carries (game.js's
// crafting content block cites Torch.cs L31). `KeyG` spends one carried torch to plant a registry
// light, so the count and the spend read the id from one place.
const TORCH_ITEM_ID = '(O)93';
// M18 (Q-196): facing labels for the reflector placement / rotation toasts.
const NETWORK_FACING_NAMES = Object.freeze(['north', 'east', 'south', 'west']);

// M12 (Q-189): what counts as "carrying harvested produce" for the townsfolk's harvest-reaction
// pool — every crop's harvested item (seeds and cooked dishes do not count).
const HARVEST_PRODUCE_IDS = Object.freeze([
  ITEM_PARSNIP, ITEM_TURNIP, ITEM_GOLDEN_SQUASH, ITEM_SUN_FLAX, ITEM_AMBER,
  ITEM_MOON_BLOOM, ITEM_GHOST_CAP, ITEM_WICK_REED, ITEM_EMBER_BEET,
  // M19 (Q-197): the Duskbell gamble's three possible harvests.
  ITEM_DUSKBELL, ITEM_DUSKBELL_BLOOM, ITEM_HOLLOW_HUSK,
]);

/**
 * @param {import('../../engine/GameEngine.js').GameEngine} engine the started engine
 * @param {object} [options]
 * @param {Record<string, HTMLImageElement | null> | null} [options.atlases=null] Milestone 6
 *   Stage B: the loaded sprite-sheet bundle (main.js's auto-boot preloads it before calling
 *   `startGame`). Threaded to the `SceneRenderer` and the debris badge; null keeps every painter
 *   procedural — the headless suites call `registerGame` with one argument.
 */
export function registerGame(engine, options = {}) {
  const atlases = options.atlases ?? null;
  // Milestone 7: the player's settings (volume, mute, motion, text size, zoom). The browser passes
  // the localStorage-backed store from main.js; headless callers get an in-memory one, so every
  // shell seam below can read it unconditionally.
  const settings = options.settings ?? createSettings();
  // Re-entrancy guard for the view policy: applying it resizes, and the resize listener re-applies
  // it. Declared here because `applyTouchMode` (which runs at boot, before the wiring block below)
  // calls `applyViewPolicy`.
  let applyingView = false;
  // Milestone 7 pinch: the scale the gesture started at, and the transient override it applies
  // while the fingers are down (settings only learns the final value when the gesture ends).
  let pinchScale = 1;
  /** @type {number | null} */
  let pinchOverrideK = null;
  // Milestone 3: the run boots in Autumn — the Hollow's short farming season. `GameLocation.season`
  // defaults to Spring, and `generate()`'s starter plot sows `SEED_FOR_TOOL.seeds` (the fall turnip,
  // '951') through `HoeDirt.plant`, which refuses an out-of-season seed — so the boot season lands on
  // the farm BEFORE the plot is sown. The mine and the hollow zones get the same seed right after the
  // session exists (the loop below); `ADVANCE_DAY` mirrors `state.date` onto every location from then
  // on, and the serializer re-syncs them from the saved date on load.
  /** @type {FarmWorld} */
  const world = new FarmWorld();
  world.season = 'fall';
  world.generate();
  const camera = new Camera({
    pixelZoom: PIXEL_ZOOM,
    // Fallback bounds = the farm's own pixel extent; `registerGame` re-points `camera.bounds`
    // at the session's active location below, so the clamp follows the farmer between maps.
    defaultBounds: { width: MAP_TILES_X * SIM_TILE, height: MAP_TILES_Y * SIM_TILE },
  });
  const player = new Player(world, camera);
  // Milestone 5: a fresh run starts EMPTY-HANDED — the five starter tools and the seed stacks are
  // the porch chest's beat-2 loot (`grantStarterChestGear`), not the farmer's birthright. The
  // constructor stocks the M1-M4 gear; the strip empties it here, before the title card, so a
  // loaded save (which overwrites the whole inventory surface) is unaffected.
  player.stripStartGear();
  // Phase 14: the farmer is the canonical wallet (`Farmer.money`, Farmer.cs L1989-2013). Attaching
  // him to the world adopts its 50g seed (Milestone 3's fresh-run purse) through `addUnearnedMoney`
  // (L2036-2039 — the unearned bypass, so the seed never counts toward `totalMoneyEarned`), and
  // `world.coins` becomes a forwarding accessor onto his wallet from here on (FarmWorld.js). The
  // session's `farmer` below is the same instance, so `ADVANCE_DAY`'s `farmer.dayupdate()` upgrade
  // countdown and the HUD's money read are one farmer.
  world.farmer = player;
  const particles = new Particles();
  const game = { engine, world, player, camera, particles };

  // -------------------------------------------------------------------------
  // Milestone 6 (Gate-1 Q1): ONE stable merged input view and ONE stable world context.
  //
  // The merged view shadows exactly the three polled key methods over the engine's own
  // InputManager and ORs the touch state machine's virtual codes (KeyW/A/S/D, ShiftLeft,
  // Space) into them; every other member (`mouseLeft*`, `mouse`, the pointer queues)
  // chains through the prototype, so the farmer and the locations read ONE input surface
  // whether the codes came from keys or thumbs. The identity never changes per frame —
  // `Player.update` caches its farmer-input view per `context.input` identity, so a fresh
  // object each tick would thrash that cache. `codesFor` is wrapped: the engine's method
  // reads `this.codeToAction`, and the touch machine calls it unbound.
  // -------------------------------------------------------------------------
  const touchInput = createTouchInputState({
    codesFor: (nameOrCode) => engine.input.codesFor(nameOrCode),
  });
  /**
   * Directions held through a warp, swallowed until released. Walking into a door (or tapping USE
   * while a thumb still holds a direction) must not carry the farmer straight back onto the door
   * tile just left: the Diner and Watchtower doors sit on their buildings' north faces, so holding
   * Down through the warp used to loop enter -> exit -> enter forever. After a WARPED the held
   * directions read as up, until they are let go; a fresh press moves immediately.
   */
  const DIRECTION_ACTIONS = Object.freeze(['Up', 'Down', 'Left', 'Right']);
  const warpSwallow = new Set();
  const rawDirectionHeld = (action) => engine.input.isKeyDown(action) || touchInput.isKeyDown(action);
  function swallowHeldDirections() {
    warpSwallow.clear();
    for (const action of DIRECTION_ACTIONS) {
      if (rawDirectionHeld(action)) warpSwallow.add(action);
    }
  }
  /** Drops swallowed directions whose key has been let go, so a re-press is read fresh. */
  function pruneWarpSwallow() {
    for (const action of [...warpSwallow]) {
      if (!rawDirectionHeld(action)) warpSwallow.delete(action);
    }
  }
  const mergedInput = Object.create(engine.input);
  mergedInput.isKeyDown = (nameOrCode) => {
    if (warpSwallow.has(nameOrCode)) {
      if (!rawDirectionHeld(nameOrCode)) warpSwallow.delete(nameOrCode);
      return false;
    }
    return engine.input.isKeyDown(nameOrCode) || touchInput.isKeyDown(nameOrCode);
  };
  mergedInput.wasKeyPressed = (nameOrCode) =>
    engine.input.wasKeyPressed(nameOrCode) || touchInput.wasKeyPressed(nameOrCode);
  mergedInput.wasKeyReleased = (nameOrCode) =>
    engine.input.wasKeyReleased(nameOrCode) || touchInput.wasKeyReleased(nameOrCode);
  /** Stable context for the world tick: the engine with `input` shadowed by the merged view. */
  const worldContext = Object.create(engine, { input: { value: mergedInput, enumerable: true } });

  // -------------------------------------------------------------------------
  // Shell layer (demo-shell skill): the headless `GameSession` command facade and the Debug
  // Inspector. Step 4 unifies the shell onto the session: the farm and the mine entrance are BOTH
  // registered locations, `activeLocationKey` starts on the farm, and every location-shaped seam
  // below (collision, engine tick, camera clamp, viewport, draw, work gating, sleep) asks
  // `session.activeLocation` — the farm stands in only while nothing is active. Step 3 unifies the day
  // rollover under the session: one `ADVANCE_DAY` dispatch gives every registered location exactly one
  // `dayUpdate` (Game1.cs L8411-8415) — the farm's `FarmWorld.dayUpdate` override owns the overnight
  // sale + summary and returns it, and the mine entrance rolls with the session (Mine.cs L18-22: the
  // base rollover, then `mushroomLevelsGeneratedToday.Clear()`, L21). No host-owned key is skipped.
  // `rng` stays null: `BREAK_STONE` hands it to the ported `breakStone`, which builds the source's
  // day-save RNG itself when none arrives (GameLocation.js L925, the L14881 call-site construction),
  // and `CHECK_STONES` builds its own (MineShaft.cs L3659). Neither command draws from the bag.
  // -------------------------------------------------------------------------
  // Phase 3: the mine is drawn by `SceneRenderer` like every other location — no draw hooks on the
  // instance any more (porting Rule 6). `renderer.js`'s `drawMineTiles` / `drawMineObjects` take the
  // viewport as an argument and the ruleset supplies the theme, so the shell routes the whole scene
  // through one renderer instead of per-location overrides. Characters need no special case: every
  // warp moves the farmer into `mine.characters` (the `WARP_LOCATION`/mine-entry commands'
  // character-map move, stardewDemo/commands.js, Game1.cs L9694-9721), and the renderer's actor pass
  // paints him from there.
  // -------------------------------------------------------------------------
  const mine = stardewDemoRuleset.factories.createMine();

  // The hollow world - one unified overworld, twelve enterable interiors (every building with a
  // door) and the highway loop warp, built as procedural tile/building stubs beside the farm and the
  // mine. The terrain
  // bake is browser-only (`bakeTerrain` is guarded on `document` inside, the `stubMap.js` contract),
  // so the headless suites build the graph without painting a single tile.
  const hollow = buildHollowWorld();
  // Q-167: pass the preloaded sprite bundle so the open-air ground bakes from the Stage C tiles
  // (the location remembers it for the arg-less rebakes; null keeps the procedural fills).
  for (const loc of hollow.locations.values()) loc.bakeTerrain(atlases);

  // Phase 15: the persistence layer. One versioned SaveManager for this namespace, backed by
  // `localStorage` when it is usable (write-probed; private mode falls back to the in-memory
  // map silently) and by a fresh MemoryStorage when it is not. The manager is infrastructure,
  // never game state: it rides on the session (`session.saveManager`), out of `session.state`.
  const saves = new SaveManager({
    storage: createBrowserStorage('harvest-hollow:'),
    namespace: 'harvest-hollow',
    version: SAVE_GAME_VERSION,
  });

  // Milestone 1: the hollow zones register beside the farm and the mine, and the run starts on the
  // Homestead. `'Farm'` stays registered — the serializer reads `farmer.world` (the FarmWorld
  // instance), not `locations.get('Farm')`, and the existing suites pin the farm's keys — but the
  // boot warp below is what actually lands the farmer, because `activeLocationKey` alone does not
  // re-member him: the Player was built on the farm and added to `world.characters` (L185), and
  // only a `WARP_LOCATION` moves that membership into the active location's character map.
  const session = new GameSession({
    ruleset: stardewDemoRuleset,
    locations: new Map([
      ['Farm', world],
      ['Mine', mine],
      ...hollow.locations,
    ]),
    activeLocationKey: OVERWORLD_KEY,
    farmer: player,
    rng: null,
    // Milestone 3: Autumn, Year 1 — the Hollow's boot date. `createStardewState` honors a `date`
    // option (`date ?? new WorldDate()`, commands.js L125) and GameSession hands its options to the
    // factory verbatim, so the calendar starts on Fall 1 without touching the factory's Spring
    // default (the suites pin that). `state.day` seeds off the date's own day (L149), and the
    // serializer round-trips `state.date` — a saved Autumn run loads back into Autumn.
    date: new WorldDate(1, 2, 1),
    saveManager: saves,
  });

  // Milestone 3: seed the boot season onto every registered location. `state.date` is Autumn 1 Y1
  // (the `date` option above), but `GameLocation.season` defaults to Spring (GameLocation.js L373)
  // and the HUD reads `world.season` directly (HudLayer.js). The farm was seeded before `generate()`
  // sowed its starter plot; the mine and the hollow zones are seeded here. `ADVANCE_DAY` mirrors
  // `date.seasonKey` onto the same locations from the first rollover on (commands.js), so this loop
  // only covers the boot frames.
  for (const loc of session.locations.values()) {
    loc.season = 'fall';
  }

  // Step 4 seam (collision): `Farmer.collides` is a rebindable instance field, called as
  // `this.collides(box, this)` (Farmer.js L1147), so the session's active location is wired in here —
  // where `session` and `world` are both in scope — and every warp re-points the farmer's collision
  // with the location he stands on. The farm stands in while nothing is active (a day rolled over
  // inside a cleared shaft before the warp-home lands), so the probe never reads null.
  player.collides = (box, farmer) => (session.activeLocation ?? world).isCollidingPosition(box, farmer);

  // Milestone 2+3: seed/rebuild the world's NON-PLACED lights — the four statics (the two lit
  // Beacons, the Crossroads streetlamp, the farmhouse porch) plus any perk streetlamps the errand
  // bag has earned (Roadside Lamps). They are world furniture, not save data: the serializer
  // stores only placed lights, and every reset path (boot, KeyR, SNAPSHOT_IMPORTED) runs through
  // this one helper — filter out the non-placed lights, then re-seed the statics + the current
  // errand bag's lamps — so a stale run's lamps can never leak into a fresh one, and a loaded
  // save's perks re-light exactly the lamps their bag earned. `seedStaticLight` is idempotent per
  // `locationKey|kind|x|y`, so a double seed cannot duplicate a light.
  function rebuildWorldLights() {
    const registry = session.state.night.lightRegistry;
    if (registry == null) return;
    registry.lights = registry.lights.filter((light) => light.placed === true);
    for (const light of HOLLOW_STATIC_LIGHTS) {
      seedStaticLight(registry, light.key, light.x, light.y, light.kind, light.radius);
    }
    // Milestone 5: the zone Beacons join the statics ONLY while their `state.beacons` flag is lit
    // (Q-3) — a fresh run's two Beacons are dark world furniture, and a loaded save re-seeds the
    // lights its own beacons bag earned. `seedStaticLight` is idempotent per key, so re-running the
    // rebuild after a relight simply lands the newly-lit entry.
    for (const light of HOLLOW_BEACON_LIGHTS) {
      if (isBeaconLit(session.state.beacons, light.beaconId)) {
        seedStaticLight(registry, light.key, light.x, light.y, light.kind, light.radius);
      }
    }
    // Milestone 5 (Gate-2): Beacon #3's brazier — the F15 chamber's light. It lives on the shaft,
    // so `commands.js`' per-entry seed alone leaves it dark after an in-chamber relight (the
    // rebuild below strips the entry-seeded light and nothing re-plants it until the next entry)
    // and after a load that lands a won run inside F15. Re-seed it here off the live/restored
    // bag: the shaft only exists once the level has been entered or restored, and
    // `seedStaticLight` is idempotent per key, so the entry seed and this one cannot duplicate.
    if (isBeaconLit(session.state.beacons, 'mine')) {
      const shaft = session.state.mineLevels?.get(FINALE_MINE_LEVEL) ?? null;
      const spot = shaft?.ElevatorLightSpot ?? null;
      if (shaft != null && spot != null) {
        const key = shaft.constructor.GetLevelName?.(FINALE_MINE_LEVEL) ?? `UndergroundMine${FINALE_MINE_LEVEL}`;
        seedStaticLight(registry, key, spot.x, spot.y, 'beacon', 7.5);
      }
    }
    for (const lamp of perkLights(session.state.errands)) {
      seedStaticLight(registry, lamp.key, lamp.x, lamp.y, lamp.kind, lamp.radius);
    }
  }
  rebuildWorldLights();

  // -------------------------------------------------------------------------
  // Milestone 3: the townsfolk — four lean actor shells, parked by the clock.
  //
  // The actors are plain objects, not a class: the renderer's actor pass reads the nominal tags
  // (`isNpc === true`, `portrait`, `position`, `tileSize`, `name`, `nearby` — paintNpcArt), the
  // depth sort falls through to `position.y` (SceneRenderer.sortDepthFor), and `updateCharacters`
  // finds no `update` method and skips them (GameLocation.js L2776's `character.update?.()`). The
  // only behaviour is {@link parkTownsfolk}: every clock tick moves each actor between locations
  // through `addCharacter`/`removeCharacter` (the character-map seams that keep `currentLocation`
  // honest) and rewrites its tile position from `routineAt` — "where is this NPC at this minute".
  // The dialogue state behind them lives in `session.state.npcs` (persisted); these shells are
  // ephemeral, so a load never restores them — the next tick re-parks them.
  // -------------------------------------------------------------------------
  /** @type {{ [id: string]: object }} one actor per townsfolk id */
  const npcActors = {};
  for (const id of TOWNSFOLK_IDS) {
    const npc = TOWNSFOLK[id];
    npcActors[id] = {
      isNpc: true,
      npcId: id,
      portrait: npc.portrait,
      name: npc.name,
      // Sim pixels (the painter's space); the tile anchors are the routine table's own.
      position: { x: npc.routine.work.tile.x * SIM_TILE, y: npc.routine.work.tile.y * SIM_TILE },
      tileSize: SIM_TILE,
      nearby: false, // the name tag: set by `parkTownsfolk` within three tiles of the farmer
      currentLocation: null, // the seam `addCharacter`/`removeCharacter` maintain ('currentLocation' in character)
      _parkedAt: null, // the location key this actor currently lives in
    };
  }

  /**
   * Is Vance still waiting out Day 1's opening beat at the Crash Site? Beat 1 ("Find Vance at the
   * Crash Site - past the fallen tree") stays on deck until Vance has been met AND the fallen tree
   * inspected (`tryBeats`), and only while the day-1 onboarding is live: the intro not yet closed
   * and day <= 1 — the same pair hollowProgression.js's day-1-active gate answers for the night plan.
   * While both hold he stands at `OVERWORLD_LANDMARKS.vanceStart`, beside the Fallen Tree next to
   * the spawn; the moment the beat completes (or day 1 closes) he falls back to his routine
   * anchors.
   * @returns {boolean}
   */
  function vanceOnCrashSiteBeat() {
    const p = session.state.progression;
    if (p == null || p.day1IntroDone === true || (session.state.daysPlayed ?? 1) > 1) return false;
    return (p.beatIndex ?? 0) === 0;
  }

  /**
   * M10 (Nightfield): the dynamic lights the farm's light crops emit at `loc` right now. Outdoor
   * locations only; Moon-Bloom joins at night (`isNight`), Wick-Reed burns all day. The array is
   * cheap (a handful of mature light crops) and is merged into the HUD safety query, the monster
   * AI's `worldCtx.extraLights`, the raid spawn gates and the night light pass.
   * @param {object|null} loc the active location
   * @returns {Array<object>}
   */
  function cropLightsAt(loc) {
    if (loc == null || loc.isOutdoors !== true) return [];
    return cropLightsFor(loc.terrainFeatures, { isNight: isNight(world.clock) });
  }

  /** M16 (Q-194): the live echo cycle carried by the progression bag (0 on an ordinary run). */
  function echoesNow() { return echoesFor(echoCycle(session.state.progression)); }

  /**
   * M10 / M16: is tonight a Fog Night? Every third night from Night 3 on an ordinary run; on an
   * echo cycle (New Game+) every second night — odd nights 3, 5, 7, ... (Storm Nights 4, 10, 16
   * stay even). The echo cycle also adds extra Homestead fog-wave Crawlers and thicker fog banks.
   */
  function isFogNightNow() {
    return fogNightAt({
      daysPlayed: session.state.daysPlayed,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
      cycle: echoCycle(session.state.progression),
    }).active;
  }

  /** M13 (Q-192): the shared pure input read for the signature-night rules (M16: carries cycle). */
  function signatureNightInput() {
    return {
      daysPlayed: session.state.daysPlayed,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
      cycle: echoCycle(session.state.progression),
    };
  }
  /** M13: tonight's signature identity (watcher / firstCry / storm / fogWall / quiet / lifted). */
  function signatureNightNow() { return signatureNightAt(signatureNightInput()); }
  /** M13: is tonight's calendar a Storm Night (days 4, 10, 16, ... — every 6th from Night 4)? */
  function isStormNightNow() { return stormNightAt(signatureNightInput()).active; }
  /** M13: is tonight's calendar a Fog-Wall Night (every M10 Fog Night)? */
  function isFogWallNightNow() { return fogWallNightAt(signatureNightInput()).active; }
  /** M13: is tonight the Night-2 First Cry? */
  function isFirstCryNow() { return firstCryAt(signatureNightInput()).active; }
  /**
   * M13 review fix: Storm and Fog-Wall effects are NIGHT-time events only. The calendar helpers
   * above decide the night's identity; these runtime gates add `isNight(world.clock)` so the
   * storm rain/lightning and fog-wall veils/lantern-chasing never leak into the 6:00–18:00 day.
   */
  function isStormEffectNow() { return isStormNightNow() && isNight(world.clock); }
  function isFogWallEffectNow() { return isFogWallNightNow() && isNight(world.clock); }
  /** M20 (Q-198): tonight's Hollow Tide — Sunday nights after onboarding while Beacon #3 is unlit. */
  function hollowTideNow() {
    return hollowTideAt({
      daysPlayed: session.state.daysPlayed,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
    });
  }
  function isHollowTideNow() { return hollowTideNow().active === true; }
  /** The tide's fog/effect gate: a Hollow Tide night, after dark, on an outdoor surface. */
  function isHollowTideEffectNow() {
    return isHollowTideNow() && isNight(world.clock)
      && session.activeLocation?.isOutdoors === true && !isDarkLocation(session.activeLocationKey);
  }

  /** M13: clear every runtime Signature Nights field (title, load, KeyR, dawn). */
  function resetSignatureNights() {
    state.stormActive = false;
    state.fogWallActive = false;
    state.firstCryDoneDay = 0;
    state.torchFlickerMs = 0;
    state.lightningFlash = 0;
    state.lightningTimerMs = 3200;
    state.watcherWhisperMs = 0;
    state.watcherFlinchMs = 0;
    state.watcherElapsedMs = 0;
    state.watcherWhisperPulse = null;
    state.watcherHinted = false;
    state.pressureRoomKey = '';
    state.bridgeMs = 0;
    state.bridgeWarned = false;
    state.bridgeQuake = false;
    state.relicClaimed = false;
    state.relicWarned = false;
    state.guardianHintCd = 0;
  }

  /** M15 (Q-193): clear the runtime-only first-time-tip memory / timers. */
  function resetAtmosphereState() {
    state.tipsSeen = {};
    state.tipTimerMs = 0;
    state.tipCooldownMs = 0;
  }

  /** M17 (Q-195): tonight's Dusk Forecast, derived from the same cycle-aware signature-night rules. */
  function forecastNow() {
    return duskForecastAt({
      daysPlayed: session.state.daysPlayed,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
      cycle: echoCycle(session.state.progression),
    });
  }

  /**
   * M17 (Q-195): count outdoor raid monsters put down for the Morning Report. Called by the sword
   * swing report (and exported as a QA seam); a monster without the shell's `outdoorRaid` tag
   * (mine band monsters) never counts as a night raid kill.
   * @param {Array<object>|null|undefined} killed
   * @returns {number} how many were counted
   */
  function noteKilledMonsters(killed) {
    if (!Array.isArray(killed)) return 0;
    let added = 0;
    for (const monster of killed) {
      // M19 (Q-197): a felled Scarecrow Mimic counts as a night thing turned back too.
      if (monster?.outdoorRaid === true || monster?.scarecrowMimic === true) {
        state.nightStats.monstersKilled += 1;
        added += 1;
      }
    }
    return added;
  }

  /** M17 (Q-195): clear the runtime-only night log / Night Strip / pending Morning Report. */
  function resetNightLog() {
    state.nightStats = createNightStats();
    state.nightStrip = createNightStripState();
    state.lastMorningReport = null;
    state.morningReportSeq = (state.morningReportSeq ?? 0) + 1;
  }

  /**
   * M17 (Q-195): capture one small 16:9 thumbnail of the live canvas for the Night Strip. The
   * capture mark is set first so a missing/headless canvas never retries every frame; a DOM canvas
   * failure just leaves the panel as a labelled placeholder in the report. Runtime-only.
   * @param {'dusk'|'threat'|'midnight'|'dawn'} id
   * @returns {boolean} true when a thumbnail canvas was stored
   */
  function captureNightStripShot(id) {
    if (state.nightStrip == null) state.nightStrip = createNightStripState();
    if (state.nightStrip.captured[id] === true) return false;
    state.nightStrip.captured[id] = true;
    const src = engine.canvas;
    if (src == null || !(Number(src.width) > 0) || !(Number(src.height) > 0)) return false;
    try {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
      const thumb = document.createElement('canvas');
      if (thumb == null) return false;
      thumb.width = NIGHT_STRIP_THUMB.width;
      thumb.height = NIGHT_STRIP_THUMB.height;
      const ctx = typeof thumb.getContext === 'function' ? thumb.getContext('2d') : null;
      if (ctx == null || typeof ctx.drawImage !== 'function') return false;
      const sw = Number(src.width) || 1;
      const sh = Number(src.height) || 1;
      const scale = Math.max(thumb.width / sw, thumb.height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      if ('imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false;
      ctx.drawImage(src, (thumb.width - dw) / 2, (thumb.height - dh) / 2, dw, dh);
      state.nightStrip.thumbs[id] = thumb;
      if (typeof thumb.toDataURL === 'function') {
        const url = thumb.toDataURL('image/jpeg', 0.78);
        if (typeof url === 'string' && url.length > 0) state.nightStrip.previews[id] = url;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** M17 (Q-195): capture every Night Strip clock shot crossed on the edge prev -> minute. */
  function captureDueNightStripShots(prevMinute, minute) {
    const due = dueNightStripShots({
      prevMinute,
      minute,
      captured: state.nightStrip?.captured ?? {},
    });
    for (const shot of due) captureNightStripShot(shot.id);
  }

  /**
   * Parks every townsfolk actor at the tile its routine says it belongs at this minute: `work`
   * (morning), `errand` (midday, the Crossroads) or `indoor` (evening, behind the locked door).
   * Two Vance overrides sit on top of the routine: the win window (`vanceExit` beside the open SE
   * road) and Day 1's beat 1 (`vanceStart` beside the Fallen Tree, see `vanceOnCrashSiteBeat`).
   * An actor whose anchor moved locations leaves the old character map (`removeCharacter` nulls
   * `currentLocation`) and joins the new one (`addCharacter` re-sets it); the position and the
   * `nearby` tag follow. Out-of-range minutes answer `'indoor'` ({@link routineAt}), so a 2 AM
   * clock parks everyone at home.
   */
  function parkTownsfolk() {
    const minute = world.clock;
    const ptx = player.tilePoint.x;
    const pty = player.tilePoint.y;
    // First pass: resolve each actor's routine/walk plan for this minute and collect candidate
    // fractional positions (every actor, walking or not) for the two-person chat scan.
    const plans = [];
    const chatPositions = [];
    for (const id of TOWNSFOLK_IDS) {
      const actor = npcActors[id];
      // Milestone 5/8: the win's pending window — Beacon #3 lit and the run not yet endless —
      // parks Vance at the Highway Exit beside the open SE road around the clock
      // (`OVERWORLD_LANDMARKS.vanceExit`): the win's meeting point, reachable any hour.
      // `endlessMode` is the serializer's own normalization target (a gameWon save loads as
      // endless), so the one flag covers both the live Stay choice and every reload of a won run.
      let spot;
      // Milestone 9: a fractional tile position while the NPC walks its commute (null otherwise).
      let walkX = null;
      let walkY = null;
      let walkFacing = null;
      if (id === 'vance' && session.state.beacons?.mine === true
        && session.state.progression?.endlessMode !== true) {
        spot = { location: OVERWORLD_KEY, tile: { x: OVERWORLD_LANDMARKS.vanceExit.x, y: OVERWORLD_LANDMARKS.vanceExit.y } };
      } else if (id === 'vance' && vanceOnCrashSiteBeat()) {
        // Day 1's opening beat (Milestone 5): the objective reads "Find Vance at the Crash Site -
        // past the fallen tree", so while that beat is on deck Vance waits on the road beside the
        // Fallen Tree (`OVERWORLD_LANDMARKS.vanceStart`), right next to the fresh-run spawn — not
        // at his Watchtower routine anchor across the map, which left the instruction pointing at
        // nobody. Once beat 1 completes (Vance met AND the tree inspected) he returns to his
        // routine: the Watchtower in the morning, the town avenue at midday, indoors by evening.
        spot = { location: OVERWORLD_KEY, tile: { x: OVERWORLD_LANDMARKS.vanceStart.x, y: OVERWORLD_LANDMARKS.vanceStart.y } };
      } else {
        // Milestone 9: the noon / evening commute walks the NPC's route on the Overworld between
        // the anchors (half-open windows; nobody walks after the 18:00 curfew). Q-186: between
        // those commutes the long afternoon errand block is not a statue pose — `strollAt` walks
        // repeated closed loops around the NPC's post with pauses at the anchor. Outside the walk
        // windows the routine anchor answers as before.
        // M20 (Q-198): the Sunday Harvest Table gathering — 09:00-15:00 on a Sunday the four
        // townsfolk stand at their table seats on the town green (Clara & Marge below the table,
        // Gideon & Vance flanking it), overriding the routine / stroll / commute for that window.
        const seat = gatherSeatFor(id, {
          table: OVERWORLD_LANDMARKS.harvestTable,
          minute,
          dayOfMonth: session.state.date?.dayOfMonth ?? 1,
        });
        if (seat != null) {
          spot = { location: OVERWORLD_KEY, tile: seat.tile };
          walkFacing = seat.facing;
        } else {
          // M12 (Q-189): `visitAt` slots between the afternoon stroll and the routine anchor — Clara
          // walks to the Greenhouse landing and back, Vance to the Clinic landing and back, instead
          // of teleporting at the stop boundary.
          const walk = commuteAt(TOWNSFOLK[id], minute)
            ?? strollAt(TOWNSFOLK[id], minute)
            ?? visitAt(TOWNSFOLK[id], minute);
          if (walk != null) {
            spot = { location: walk.location, tile: walk.tile };
            walkX = walk.fx;
            walkY = walk.fy;
            walkFacing = walk.facing;
          } else {
            spot = routineAt(TOWNSFOLK[id], minute);
          }
        }
      }
      plans.push({ id, actor, spot, walkX, walkY, walkFacing });
      // Only a real, registered location participates in the chat scan.
      if (session.locations.get(spot.location) != null) {
        chatPositions.push({
          id,
          x: walkX ?? spot.tile.x,
          y: walkY ?? spot.tile.y,
          locationKey: spot.location,
        });
      }
    }
    // M12 (Q-189): two-person street chats. Two townsfolk on the same map within hailing distance
    // (4.1 tiles) during the middle 8 minutes of each 24-minute cycle turn to face each other as
    // they pass and trade their pair-specific line; when the farmer is on the same map within
    // earshot the line surfaces once per window (windowKey includes the day so each day re-arms).
    // The exchange is a passing bark, not a freeze: the actors keep their walk-cycle positions
    // (candidates == actor positions), so there is no held-position snap at window end and a
    // load / clock jump mid-window can never strand anyone at a stale pre-load coordinate.
    const chat = chatPairAt({
      positions: chatPositions,
      minute,
      day: session.state.daysPlayed ?? 1,
    });
    const chatting = new Set(chat?.ids ?? []);
    for (const plan of plans) {
      const { id, actor, spot } = plan;
      const { walkX, walkY } = plan;
      if (walkX != null) {
        // Q-167: the walk cycle's facing + phase for the npc_walk sprite frames. A chatting pair
        // turns its walk-cycle face toward each other while the feet keep their route.
        actor.facingDirection = chatting.has(id) && Number.isInteger(chat.facing[id])
          ? chat.facing[id]
          : Number.isInteger(plan.walkFacing) ? plan.walkFacing : FACING.DOWN;
        actor.isMoving = true;
        actor.walkPhase = minute * 3.5;
      } else {
        // Stationary townsperson (anchor, stop, Vance's override, or a Harvest Table seat): idle,
        // facing the partner when in a chat, else the plan's facing (a table seat faces the table),
        // else the camera (down).
        actor.facingDirection = chatting.has(id) && Number.isInteger(chat.facing[id])
          ? chat.facing[id]
          : Number.isInteger(plan.walkFacing) ? plan.walkFacing : FACING.DOWN;
        actor.isMoving = false;
        actor.walkPhase = 0;
      }
      const loc = session.locations.get(spot.location);
      if (loc == null) continue; // an unregistered anchor would orphan the actor — skip it
      if (actor._parkedAt !== spot.location) {
        if (actor._parkedAt != null) session.locations.get(actor._parkedAt)?.removeCharacter(actor);
        loc.addCharacter(actor);
        actor._parkedAt = spot.location;
      }
      actor.position.x = (walkX != null ? walkX : spot.tile.x) * SIM_TILE;
      actor.position.y = (walkY != null ? walkY : spot.tile.y) * SIM_TILE;
      // tilePoint stays integer-aligned (rounded) so proximity / interaction checks agree with the
      // painter's fractional pixel position while commuting.
      actor.tilePoint = { x: Math.round(walkX ?? spot.tile.x), y: Math.round(walkY ?? spot.tile.y) };
      // The proximity tag is visual-only (painters.js highlights nearby actors), so it must also
      // check the LOCATION, not just the tile: two anchors in different locations can share tile
      // coordinates, and a farmer standing at (6,4) on the Farm should never see the Diner's Marge
      // light up from her (6,4) anchor across town.
      actor.nearby = spot.location === session.activeLocationKey
        && Math.max(Math.abs(ptx - spot.tile.x), Math.abs(pty - spot.tile.y)) <= 3;
    }
    if (chat != null) {
      const hearLoc = chat.locationKey ?? OVERWORLD_KEY;
      const heard = state.screen === 'playing' && !state.sleeping && state.fadeTarget === 0
        && session.activeLocationKey === hearLoc
        && Math.hypot(player.tilePoint.x - chat.x, player.tilePoint.y - chat.y) <= TOWN_CHAT_HEAR_RANGE;
      if (heard && state.townChatKey !== chat.windowKey) {
        state.townChatKey = chat.windowKey;
        toast(chat.line);
      }
    }
  }

  // M12: the initial `parkTownsfolk()` seed moved below `state` (the chat/ritual reads touch the
  // shell's runtime state, which is declared after the actor shells).

  // Milestone 3+5: the beacon tracker — the proximity answer both the HUD tracker and the dialogue
  // selector's `nearBeacon` context read. Milestone 5 rebased it on `HOLLOW_BEACON_LIGHTS` (the
  // beacon statics carry their `beaconId` now) and filters by the LIVE lit bag: a dark Beacon's
  // warmth is not a thing, so the tracker only counts lit Beacons (Q-3). Radius units are tiles —
  // the same `Math.hypot(light.x - x, light.y - y)` vs `light.radius` comparison `getSafetyState`
  // runs (LightRegistry.js).
  function litBeaconLights() {
    return HOLLOW_BEACON_LIGHTS.filter((light) => isBeaconLit(session.state.beacons, light.beaconId));
  }

  /** @returns {boolean} true when the farmer stands within a LIT beacon's radius on its own location */
  function beaconNear() {
    const key = session.activeLocationKey;
    const tx = player.tilePoint.x;
    const ty = player.tilePoint.y;
    for (const b of litBeaconLights()) {
      if (b.key !== key) continue;
      if (Math.hypot(b.x - tx, b.y - ty) <= b.radius) return true;
    }
    return false;
  }

  const debugPanel = createDebugPanel({ engine, session });

  // Step 5: the mine prompt overlay — the shell's stand-in for the two menus `MineShaft.checkAction`
  // drives inline and this project does not port (`MineElevatorMenu`, MineShaft.cs L3084, and the
  // "Jump / Do nothing" dialogue, L3104-3109; menus live in `StardewValley.Menus`). Created here so
  // its raw key listener folds BEFORE the title-card and hotkey listeners below (InputManager folds
  // in registration order and breaks at the first `true`, InputManager.js L664-672): while the
  // prompt is open it swallows every key, so a stray `T` cannot sleep the day out from under the
  // menu. DOM-safe like the inspector — it answers `null` with no `document.body` (headless tests),
  // and every call site optional-chains it.
  const minePrompt = createMinePromptOverlay({ engine, session });

  // -------------------------------------------------------------------------
  // Demo crafting content — the host's half of the unported `InitShared`
  // (CraftingRecipe.cs L72-76, `DataLoader`/`Game1.content`): one recipe, put
  // into the static `CraftingRecipe.craftingRecipes` Map and seeded into the
  // farmer's own `craftingRecipes` dictionary (Farmer.cs L224) so
  // {@link Farmer#knowsRecipe} passes. `ItemRegistry` is unported, so the
  // content string is the demo's own — the `DROP_NAMES` precedent, pinned in
  // `references/quirks.md`. The field layout is the parser's (CraftingRecipe.js
  // header): 0 ingredients, 2 output, 3 big-craftable, 5 display name; field 1
  // is read by nothing in the crafting parser.
  //   `390 5` — 5x stone `(O)390`: the only reliably obtainable material in
  //     this world (the mine rocks drop 10 each; no wood, stumps or hollow
  //     logs are placed), so the shipped recipe's wood cost cannot stand. The
  //     5-stone cost itself is a demo choice.
  //   `93 1`  — the Torch, item id "93": `Torch() : base("93", initialStack)`
  //     (Torch.cs L30-33), confirmed by NPC.cs L6954's `"(O)93"` test. One per
  //     craft; the basic torch is not a big-craftable (Torch.cs L60-62 tells
  //     the two apart), so field 3 is `0` — `getBool` accepts only
  //     "true"/"false" and anything else takes the false default (L173-176).
  //   `Torch` — the display name (field 5); without it the port falls back to
  //     the raw output string, because `getItemData` is a stub (L332-337).
  // -------------------------------------------------------------------------
  CraftingRecipe.craftingRecipes.set('Torch', '390 5//93 1/0//Torch');
  // Known, never crafted: `knowsRecipe` only tests presence (Farmer.cs
  // L5621-5625), and `timesCrafted` seeds from this count (L136-139). The
  // source's only direct write is DebugCommands.cs L4162 (`= 1`); 0 is the
  // honest first-day state and the Stats.cs L1030 reader sees the same shape.
  player.craftingRecipes.set('Torch', 0);

  // The location is the thing the engine ticks: `Game1.Update` calls `currentLocation.Update`, which
  // reaches `updateCharacters`, so the farmer is driven through the location's `update` rather than
  // registered on its own. Step 4 seam: the registered Updatable stays the farm instance (the engine
  // suite pins `engine.systems.includes(world)`), but its tick delegates to the session's ACTIVE
  // location — the farm until the first warp, then the mine. The prototype tick is captured before
  // the rebind, so the farm arm cannot recurse into the rebound own property. The farmer is still
  // added to `world.characters` here, which is what makes the farm depth-sort him against the trees;
  // every warp carries the membership with it (the commands' character-map move, stardewDemo/
  // commands.js, Game1.cs L9694-9721).
  world.addCharacter(player);
  const farmUpdate = world.update; // the prototype tick, captured before the rebind below
  world.update = (dt, eng) => {
    const loc = session.activeLocation ?? world;
    // Milestone 6 (Gate-1 Q1): the engine ticks with itself, but the location's tick — and
    // through it the farmer's per-identity farmer-input cache — reads the STABLE merged
    // context: the merged input view plus every engine member chained off the prototype.
    // Zero per-frame allocations; a foreign context (a test harness driving the rebind
    // directly) passes through untouched.
    const context = eng === engine ? worldContext : eng;
    // Farm arm: the captured prototype tick on the farm instance — exactly the tick the engine has
    // always run, so farm behaviour does not move. Otherwise: the active location's own tick.
    return loc === world ? farmUpdate.call(world, dt, context) : loc.update(dt, context);
  };
  engine.addSystem(world, 10);



  // Step 5: the warp pad system is gone. The Farm <-> Mine loop is now the entrance tile +

  // `X`/`M` hotkeys below, and the ruleset's CHECK_ACTION warps (ruleset/commands.js).

  // Step 4 seam (camera): the clamp reads the ACTIVE location's display bounds, so the view follows
  // the farmer into the mine and back. `displayWidth === pixelWidth` on the farm (FarmMap exposes
  // `layerWidth`/`tileSize` at SIM scale), so nothing moves on the farm. The farm stands in while no
  // location is active (a day rolled over inside a cleared shaft before the warp-home lands).
  camera.bounds = () => {
    const loc = session.activeLocation ?? world;
    return { width: loc.displayWidth, height: loc.displayHeight };
  };

  // Step 5: every warp, mine entry and location switch snaps the camera onto the farmer and clears
  // the particles — the arrival is a different map, and the old map's debris (rock chips, shaft
  // dust) belongs to it, not to the landing. The four event types are exactly the commands' warps:
  // `WARPED` (the `WARP_LOCATION` command and the entrance's U arm), `MINE_ENTERED` (every level
  // entry — ladder, elevator, shaft fall), `LOCATION_SWITCHED` (the exit-to-entrance warp) and
  // `MINE_LEVEL_GENERATED` (the Debug Inspector's `GENERATE_MINE_LEVEL`, which activates a freshly
  // built shaft without going through `enterMineLevel`). The listener runs synchronously inside
  // `dispatch`, so the snap lands before the next draw.
  session.onEvent((event) => {
    if (event.type === 'SNAPSHOT_IMPORTED') {
      // Phase 15: a load landed — `importSnapshot` already ran the ruleset's validate gate
      // (before any mutation) and the serializer's DOM-free deserialize (whose WARPED queued
      // the camera snap above). The shell's side effects live here: close the modals first —
      // each resumes its own pause reason — lift the title card the way `startPlaying` does
      // when the load came from there, resume anything the pause menu still holds, then reset
      // the shell-owned transient flags and re-sync the HUD's day/clock counters off the
      // restored date (the serializer re-syncs `session.state.day`; `world.day` rides it).
      minePrompt?.close();
      shopOverlay?.close();
      saveOverlay?.close();
      // Milestone 3: the three townsfolk modals close first too — each resumes its own pause
      // reason ('dialogue' / 'prompt'), so a load can never land under an open card or counter.
      // The parked actors need no restore: they are ephemeral shell shells, and the next `time`
      // tick re-parks them off the restored clock.
      dialogueOverlay?.close();
      npcShopOverlay?.close();
      noticeBoardOverlay?.close();
      mapOverlay?.close(); // Milestone 9: a load or a return to title drops the road map too
      // Milestone 5: the epilogue card closes like the rest — a load can never land under it, and
      // its `close()` releases the `'epilogue'` pause reason. The `epilogueOpen` transient clears
      // with the other shell flags below.
      epilogueOverlay?.close();
      // Milestone 6: the DOM pause menu closes like the rest (its `close()` resumes
      // 'menu' — the line below stays as the belt-and-braces resume for a menu that
      // closed without one), and the strip suspends: a load can land while a thumb
      // still holds a direction, and a stale edge must never survive the import.
      pauseOverlay?.close();
      touchControls?.suspend();
      // M17 review fix: a load landing under the cold open / storybook (screen 'intro') cancels it
      // and still lifts to play instead of leaving the screen stuck on 'intro'.
      cancelColdOpen();
      coldOpenOverlay?.close();
      if (state.screen === 'title' || state.screen === 'intro') {
        state.screen = 'playing';
        state.swallowUsePress = true;
        engine.resume('title');
        engine.resume('intro');
        engine.gameMode = GameEngine.GameMode.Playing;
      }
      engine.resume('menu');
      camera.snapTo(player, engine.view);
      particles.clear();
      syncViewport(engine);
      state.readyToHarvest = 0;
      state.exhaustionTold = false;
      state.lowEnergyTold = false;
      // Milestone 3: a load is a fresh slate for the shell-owned transients — the Dusk Tonic's
      // timer and its stat go together (neither is persisted), and the lights rebuild off the
      // RESTORED errand bag: deserialize leaves the live session's non-placed lights (statics +
      // the CURRENT run's perk lamps) in place, so a cross-run load would otherwise keep lamps
      // the save's bag never earned — or drop lamps the save's bag did.
      state.speedBoostMinutesLeft = 0;
      player.addedSpeed = 0;
      rebuildWorldLights();
      if (typeof session.state.date?.dayOfMonth === 'number') world.day = session.state.date.dayOfMonth;
      // The serializer restores the saved minute-of-day; this only guards a payload that
      // carried no clock (a world that never ticked) so the HUD never reads a non-number.
      if (typeof world.clock !== 'number') world.clock = DAY_START_MINUTE;
      // Milestone 2: re-sync the phase edge-detector off the restored clock so the load never rings a
      // bell the farmer was already under, and drop the curfew toast latch (a fresh location).
      state.phase = phaseAt(world.clock);
      // Milestone 6 (Gate-1 Q6): the bell latch re-syncs off the RESTORED clock — an evening load
      // lands with the day's bell already closed (no phantom toll), a dawn load re-arms it. The
      // prev-minute edge reseeds with it so the first tick never reads a fake crossing.
      state.audioBellRungToday = syncBellLatch(world.clock);
      state.audioPrevMinute = world.clock;
      state.refusedToastKey = null;
      // Milestone 4: the fail-state transients never serialize — a stale `pendingFail` latch
      // would block the next real fail through its never-double guard, and the resist-toast
      // cooldown must not outlive the session that set it.
      state.pendingFail = null;
      state.resistToastCd = 0;
      // Milestone 5: the story transients reset the same way — a load never restores the tree
      // latch, an open epilogue card or a half-counted guardian gate (the persisted
      // `mineGuardiansCleared` flag rides the bag; the counter restarts at zero).
      state.fallenTreeInspected = false;
      state.epilogueOpen = false;
      state.f15GuardiansDown = 0;
      // Q-176/Q-179: a loaded run never replays the fresh-run story intro, and an intro card left
      // open (if a load lands under it) closes with its 'intro' hold, returning title-path state.
      introOverlay?.close();
      introReturn = 'title';
      state.introSeen = true;
      // M11 (Q-188): a load closes the Beacon vision / Field Notes cards and drops the runtime
      // two-day afterglow (it is never serialized).
      beaconVisionOverlay?.close();
      fieldNotesOverlay?.close();
      fieldGuideOverlay?.close();
      photoOverlay?.close();
      state.beaconAfterglow = null;
      // M12 (Q-189): the runtime town-life markers never survive a load.
      state.wailerLastNight = false;
      state.townRitualKey = null;
      state.townChatKey = null;
      // M14 (Q-190): combat-feel transients (hitstop, flash, swing/bash arcs, dodge, buffer) reset.
      resetCombatFeel();
      // M13 (Q-192): signature-night / pressure-room transients reset on load.
      resetSignatureNights();
      resetAtmosphereState();
      // M17 (Q-195): a load closes any pending Morning Report and clears the night log (the cold
      // open / title-intro cancel above already ran before the screen transition).
      morningReportOverlay?.close();
      resetNightLog();
      state.lanternSight = false; // M18 (Q-196): a load starts with the sight overlay off
      resetParanoiaHints(); // M19 (Q-197): the tell / Duskbell hints and gamble readout reset on load
      // M17 review fix: reloading mid-night restores tonight's forecast id (the nightfall edge
      // never re-fires), so a Storm / Fog-Wall night's Morning Report keeps its label.
      if (state.phase === 'night') {
        const restoredForecast = forecastNow();
        state.nightStats.forecastId = restoredForecast.id;
        state.nightStats.hollowTide = restoredForecast.hollowTide === true; // M20 (Q-198)
      }
      // M20 (Q-198): the Harvest Table prop follows the loaded calendar date (Sunday -> present).
      syncHarvestTable();
      // M11 review fix: the runtime-only Long Watch marker never survives a load.
      if (session.state.progression != null) delete session.state.progression.ending;
      // Milestone 5: the zone topology rebuilds IN PLACE off the RESTORED beacon bag — the
      // relight/unlight/highway flips are all idempotent (Q-7), so a load lands a world identical
      // to the one the save describes, whether the save was taken mid-run or across a beacon
      // change. The deep forage patches re-seed inside the woods relight (`applyBeaconRelight`),
      // and the light rebuild above already re-seeded off the same restored bag — including
      // Beacon #3's F15 brazier when the shaft was restored with it — so the world and the light
      // layer agree on the restored bag.
      // Milestone 8: the unified overworld is ONE location now — the beacons and the highway
      // roadblock rebuild in place on it, from the restored bag.
      const overworldLoc = session.locations.get(OVERWORLD_KEY);
      const restoredBeacons = session.state.beacons;
      if (overworldLoc != null) {
        if (restoredBeacons?.homestead === true) applyBeaconRelight(overworldLoc, 'homestead');
        else applyBeaconUnlight(overworldLoc, 'homestead');
        if (restoredBeacons?.woods === true) applyBeaconRelight(overworldLoc, 'woods');
        else applyBeaconUnlight(overworldLoc, 'woods');
        applyHighwayState(overworldLoc, restoredBeacons?.mine === true);
      }
      // Milestone 4: monsters are never serialized, but the live locations keep whatever the
      // pre-load session held — a load into a night that still had a raid party would keep the
      // stale monsters. The raid tag clears them; the mine's band monsters carry no tag.
      despawnNightThreats();
      toast('Save loaded.');
      return;
    }
    if (event.type === 'DAY_ADVANCED') {
      // Milestone 6 (Gate-1 Q2): the dawn burnout cue — `torchesBurned` rides the event from the
      // ruleset's ADVANCE_DAY (the light registry's own count; wards and statics never decay). Zero
      // is the quiet common case: no torches placed, or none due to burn out tonight. The latch
      // re-sync is NOT here: both ADVANCE_DAY paths reset the clock AFTER the dispatch (sleep's
      // morning callback, KeyR), and those sites re-sync off the fresh dawn minute.
      if (event.torchesBurned > 0) audio.cue('torchBurnout');
      // M20 (Q-198): the harvestTable prop follows the new day's date on every ADVANCE_DAY (sleep,
      // pass-out, KeyT and the F2 inspector's Next Day button all emit this event).
      syncHarvestTable();
      return;
    }
    if (event.type === 'WARP_REFUSED') {
      // Milestone 2: the curfew bell's answer. The step-on warp re-fires every frame a farmer stands
      // on a locked door tile, so the toast latches on the refused key — one line per door per visit —
      // and the WARPED arm below clears the latch on the next successful warp. The farmer simply stays
      // on the doorstep; the door opens at dawn (ADVANCE_DAY unlocks nothing — `isCurfew` is the clock's
      // own answer, and the morning minute clears it).
      if (state.refusedToastKey === event.key) return;
      state.refusedToastKey = event.key;
      toast('Locked — the curfew bell has rung. The town doors open at dawn.');
      return;
    }
    if (
      event.type === 'WARPED' ||
      event.type === 'MINE_ENTERED' ||
      event.type === 'LOCATION_SWITCHED' ||
      event.type === 'MINE_LEVEL_GENERATED'
    ) {
      state.refusedToastKey = null; // Milestone 2: a successful warp re-arms the curfew toast
      // M14 (Q-190): a warp ends any live dodge burst / swing FX / bash slide so the landing tile
      // owns the farmer and monsters (dodging onto a step-on warp tile cannot slide off the arrival).
      state.dodgeMs = 0;
      state.dodgeTotalMs = 0;
      state.dodgeVx = 0;
      state.dodgeVy = 0;
      state.swingFx = null;
      state.lanternBashFx = null;
      state.bashSlides = [];
      // A direction held through the warp is dropped until released (see `warpSwallow` above): the
      // farmer stops on the landing tile instead of walking straight back onto the door tile.
      if (event.type === 'WARPED') swallowHeldDirections();
      camera.snapTo(player, engine.view);
      particles.clear();
      // Phase 11.5: a shaft entered for the first time is built lazily by the ruleset factory
      // (commands.js `enterMineLevel`), which attaches `createDebrisItem` but cannot reach the toast
      // closure — wire it here on every entry. Idempotent: a cached re-entry or the already-wired
      // mine/farm keeps the same hook. `WARPED`/`LOCATION_SWITCHED` re-check for the same reason.
      const entered = session.activeLocation;
      if (entered != null && typeof entered.onDebrisCollected !== 'function') {
        entered.onDebrisCollected = onDebrisCollected;
      }
      // The camera system hands the location its viewport every tick, but the engine draws every
      // frame even while paused (GameEngine.js: `_render()` runs regardless of the pause gate on the
      // update step). A warp dispatched from a raw hotkey (KeyM) or the F2 panel — or from the
      // overlay, which holds the engine paused under `'prompt'` — therefore lands on a location whose
      // viewport is still undefined or stale from the previous map. Re-sync here, the same way the
      // zoom hotkeys do, so the very next draw is against the new map.
      syncViewport(engine);
    }
  });

  /** Runtime-only state, kept out of the systems so they stay stateless. */
  const state = {
    // `'title'` until the player dismisses the card, then `'playing'` for good. The engine is paused under
    // the `'title'` reason while it reads `'title'`, so the farm renders but nothing ticks: this is the
    // flag every layer and the key listener consult, not `engine.paused`, because Escape pauses too.
    screen: 'title',
    // One frame's pardon for the use button. A key that dismisses the card is consumed by the raw listener
    // and never reaches the polling Sets, but a click cannot be consumed - the engine's own pointer
    // listener has already recorded it - so the first playing frame drops that press instead.
    swallowUsePress: false,
    sleeping: false,
    fade: 0,
    fadeTarget: 0,
    hover: { tx: -1, ty: -1, valid: false },
    toast: '',
    toastLife: 0,
    // Milestone 4: the Hollowed-resist toast's cooldown, in real seconds. A non-warded sword
    // bounces off a Hollowed on EVERY swing; the toast fires once per cooldown window so a
    // sustained swing never spams the line. The `monsters` system decays it.
    resistToastCd: 0,
    // Milestone 4 (Chunk 5): the Cozy Fail State's once-per-event guard. Set to the trigger reason
    // ('downed' | 'passOut') the moment a fail resolves, so a second trigger in the same frame (or
    // before the wake lands) can never apply the penalty twice; cleared on the fail wake. Runtime-only
    // (like `drift`/`phase`) — never serialized, so a save/load always starts un-pended.
    pendingFail: null,
    // Milestone 2: the night's time accumulator — real seconds of unpaused play, advanced by the
    // time system. The fog bands and the flickering lantern glow read it for their drift; freezing
    // with the engine (the time system skips a sleeping night) is the honest behaviour for both.
    drift: 0,
    // Milestone 2: the curfew refusal latch — the location key the last `WARP_REFUSED` toasted for,
    // cleared on the next successful warp (see the `WARP_REFUSED`/`WARPED` listener arms above).
    refusedToastKey: null,
    // Milestone 2: the day's phase the time system last toasted for (`'day'` at boot — the clock starts
    // at dawn). A phase *change* fires the bell toast once; this is the edge-detector, not a source of
    // truth — `phaseAt(world.clock)` is. A loaded save re-syncs it (SNAPSHOT_IMPORTED) so the load never
    // toasts a phase the farmer was already in.
    phase: 'day',
    // Milestone 3: the Dusk Tonic's speed-boost countdown, in in-game minutes. The time system
    // decays it against the clock tick and zeroes `player.addedSpeed` when it runs out — the
    // stat is the Character speed-formula term the walk pass never clears, so the timer is what
    // takes the boost back away. Not persisted: a save/load drops the boost (runtime-only state,
    // like `drift` and `phase`), and `Player.reset` zeroes the stat itself.
    speedBoostMinutesLeft: 0,
    readyToHarvest: 0,
    // The two messages `Farmer.checkForExhaustion` raises are once-per-day in the source (its `exhausted`
    // latch, L6902-6905, and a warning whose 15-point window you only cross once). The farmer owns the
    // latching; these two flags only stop the toast queue from repeating the same line every swing.
    exhaustionTold: false,
    // Milestone 9: the low-stamina warning latch (hysteresis: set under 20% of max, cleared at 40%
    // or at dawn / reset / load). Runtime-only, like exhaustionTold.
    lowStaminaTold: false,
    lowEnergyTold: false,
    // Milestone 3: the `[E]` prompt the work system's per-tick scan writes — a townsfolk within a
    // tile of the farmer, or the Diner's notice board under the faced tile. The HUD prints nothing
    // while it is empty, and every frame clears it first, so a stale line never lingers.
    promptText: '',
    // Milestone 5: beat 1's tree-inspected half. The progression bag has no field for it (the beat
    // is "Vance met AND the tree inspected" and the met half lives in `session.state.npcs.vance`),
    // so the shell keeps the other half here — runtime-only, like `phase`. A save taken between the
    // inspect and the greeting drops the flag and the beat simply re-arms on the next inspect.
    fallenTreeInspected: false,
    // Milestone 5: the Night-1 rail watcher — the one scripted dormant Hollowed of the first night,
    // or null. Tagged `railWatcher: true` so the monsters system excludes it from the `tickMonsters`
    // feed (its dormant pose is scripted, never AI-driven) and the melt check finds it in O(1).
    // Never serialized; dawn (despawn), KeyR and a load all clear it.
    railWatcher: null,
    // Q-172: runtime once-per-night latch for The Wailer's midnight spawn. Cleared in
    // despawnNightThreats (dawn, KeyR, load) — never serialized.
    wailerSpawnedTonight: false,
    // M16 (Q-194): how many Wailers rose tonight (1 on an ordinary run, up to 3 on echo cycles).
    // `wailerSpawnedTonight` stays the legacy "at least one rose" boolean the M12 dawn read uses.
    wailersSpawnedTonight: 0,
    // Milestone 5: the epilogue card's open flag — `true` while the Highway Exit's credits card is
    // up (Drive Out / Stay / Return to Title). Runtime-only; a load always lands post-choice
    // (the `gameWon` save resumes endless), so it never restores open.
    epilogueOpen: false,
    // Q-176: runtime latch so the fresh-run story intro plays once per session (skipped on
    // continue/load and never replayed after Return to Title); never serialized.
    introSeen: false,
    // M17 (Q-195): the title card's inline notice (e.g. "No save to continue…"); cleared on
    // start/showTitle — HUD toasts do not paint over the title card.
    titleNotice: '',
    // M17 (Q-195): the playable cold open replaces the storybook as the browser's fresh-run entry.
    // Runtime-only; true while the prologue plays, with the pure state machine in `coldOpen`.
    coldOpenActive: false,
    coldOpen: null,
    coldOpenReturn: 'title',
    // M18 (Q-196): Lantern Sight planning overlay toggle (runtime-only; cleared on title/load/reset).
    lanternSight: false,
    // M19 (Q-197): runtime-only paranoia / Dusk Gamble latches (never serialized). `scarecrowTonight`
    // is `{ mimic, tile, prop }` while a Scarecrow Night's figure stands on the field; `porchKnock`
    // is `{ outcome, startedMinute, elapsedMs, tellPulse }` while the Storm knock is live
    // (`porchKnockDoneDay` is the night it was answered/faded, so it fires once per night);
    // `tellHints` / `duskbellHinted` are the once-per-session first-time hint latches; `lastDuskGamble`
    // is the latest rollover's `{ day, bloomed, withered }` readout (QA / tests).
    scarecrowTonight: null,
    scarecrowAttemptedDay: 0,
    porchKnock: null,
    porchKnockDoneDay: 0,
    porchKnockTellPulse: null,
    lastDuskGamble: null,
    tellHints: { wisp: false, scarecrow: false, knockTraveller: false, knockMimic: false },
    duskbellHinted: false,
    // M17 (Q-195): runtime-only night log for the Morning Report and the auto-captured Night Strip
    // (never serialized; reset at dawn / fresh run / load).
    nightStats: createNightStats(),
    nightStrip: createNightStripState(),
    lastMorningReport: null,
    morningReportSeq: 0,
    // M11 (Q-188): runtime afterglow marker `{ day, beaconId }` set when a Beacon is relit; town
    // dialogue uses the afterBeacon pool while `daysPlayed - day <= 2`. Runtime-only (a reloaded
    // save just loses the two-day afterglow; no save-format change).
    beaconAfterglow: null,
    // Milestone 5: Beacon #3's guardian gate counter — how many of the finale chamber's
    // FINALE_MONSTER_PLAN guardians have fallen this session. At the plan's length the persisted
    // `session.state.progression.mineGuardiansCleared` flips (the brazier's relight gate). The
    // counter itself is runtime-only: KeyR and a load reset it (the shaft cache rebuilds and the
    // guardians stand alive again; a save that already won keeps the persisted flag regardless).
    f15GuardiansDown: 0,
    // Milestone 6 (Gate-1 Q2/Q6): the curfew bell's once-a-day latch and the prev-minute edge the
    // crossing test reads. Runtime-only like `phase` — SNAPSHOT_IMPORTED re-syncs both off the
    // restored clock (an 8 PM load never phantom-tolls), dawn re-arms them (beginSleep + KeyR), and
    // the seed is the boot clock (dawn), so the first tick's edge compares dawn -> dawn.
    audioBellRungToday: false,
    audioPrevMinute: DAY_START_MINUTE,
    // M12 (Q-189): runtime town-life markers — never serialized. `wailerLastNight` is captured from
    // `wailerSpawnedTonight` at dawn so the townsfolk comment on the scream all the next day;
    // `townRitualKey` / `townChatKey` latch the last ritual toast and the last overheard chat
    // window so each fires once (the chat key includes the day, so each day re-arms).
    wailerLastNight: false,
    townRitualKey: null,
    townChatKey: null,
    // M14 (Q-190): combat-feel runtime state — never serialized. Hitstop / flash / swing and bash
    // draw timers, the dodge burst (ms left, total, velocity px/s, cooldown), bash cooldown, the
    // touch sword swing buffer (ms remaining), the bell ripple timer, the last-health latch that
    // detects contact damage for hurt haptics, and the last haptic kind (QA read).
    hitstopMs: 0,
    hitFlash: 0,
    swingFx: null,
    lanternBashFx: null,
    bashSlides: [],
    dodgeMs: 0,
    dodgeTotalMs: 0,
    dodgeVx: 0,
    dodgeVy: 0,
    dodgeCooldownMs: 0,
    lanternBashCooldownMs: 0,
    touchSwingBufferMs: 0,
    bellRippleMs: 0,
    bellRippleTotalMs: BELL_RIPPLE_MS,
    lastHealth: Number.isFinite(player.health) ? player.health : 0,
    lastHaptic: null,
    // M13 (Q-192): Signature Nights runtime state — never serialized. Storm/fog-wall flags, the
    // first-cry / storm-warning latches, torch flicker, lightning flash/timer, Night-1 watcher
    // whisper/flinch timers, pressure-room tracking (bridge cycle warn/collapse, relic claim,
    // guardian hint cooldown).
    stormActive: false,
    fogWallActive: false,
    firstCryDoneDay: 0,
    torchFlickerMs: 0,
    lightningFlash: 0,
    lightningTimerMs: 3200,
    watcherWhisperMs: 0,
    watcherFlinchMs: 0,
    watcherElapsedMs: 0,
    watcherWhisperPulse: null,
    watcherHinted: false,
    pressureRoomKey: '',
    bridgeMs: 0,
    bridgeWarned: false,
    bridgeQuake: false,
    relicClaimed: false,
    relicWarned: false,
    guardianHintCd: 0,
    // M15 (Q-193): contextual first-time tips (runtime-only, once per session) + cooldown/timer.
    tipsSeen: {},
    tipTimerMs: 0,
    tipCooldownMs: 0,
  };
  /** @type {ReturnType<typeof setTimeout>|null} the real-time hitstop resume timer */
  let hitstopTimer = null;

  // M12: seed the morning anchors once (was above, before `state` existed); the `time` system
  // re-parks every tick and the dawn/reset paths re-park explicitly.
  parkTownsfolk();

  camera.snapTo(player, engine.view);

  /**
   * Hands the active location the window it should render against: `Game1.viewport` in the source.
   * Phase 3 — the sim is headless, so there is no `setViewport` hook: the viewport is plain host state
   * written onto the location, read per frame by `SceneRenderer.renderLocation` (and by the test seam).
   * The logical area is ART-scale, so the sim window is `logicalWidth * PIXEL_ZOOM` sim px (Phase 11.0)
   * — this is also the seam through which a zoom change reaches the cull ranges.
   *
   * The rounded shake offset travels with the camera position because that is what `Camera.applyOffset`
   * just baked in (in sim px, per its own doc), and the renderer's cull tests are measured against the
   * result — the two have to agree or props get culled while they are still on screen.
   *
   * @param {import('../../engine/GameEngine.js').GameEngine} eng
   */
  function syncViewport(eng) {
    // Phase 3: the viewport is plain host state on the location being drawn — the session's active one —
    // so a mine viewport can never cull the farm and vice versa. The farm stands in while no location
    // is active. A bare `GameLocation` never carries the field (headless contract); only the farm and
    // mine instances the shell drives do.
    const loc = session.activeLocation ?? world;
    loc.viewport = {
      x: camera.x - camera.offsetX,
      y: camera.y - camera.offsetY,
      width: eng.view.logicalWidth * PIXEL_ZOOM,
      height: eng.view.logicalHeight * PIXEL_ZOOM,
    };
  }

  // Seed the location's viewport before the first frame, so the very first draw cannot cull the whole
  // farm against a zero-sized window. The camera system keeps it current from then on.
  syncViewport(engine);

  const toast = (text) => {
    state.toast = text;
    state.toastLife = 2.6;
  };

  // Milestone 6 (Gate-1 Q2/Q3): the shell's audio manager. The manager never decides a cue — the
  // shell asks `js/audio/cueRules.js` and the manager renders the answer. Mute is session-only (the
  // serializer never sees it); the first title gesture unlocks it (the title keydown/pointerdown
  // arms below, plus the manager's own capturing fallback for iOS). An unknown cue name is a shell
  // bug: it toasts, never crashes.
  const audio = createAudioManager({
    onUnknownCue: (name) => toast(`Audio: unknown cue '${name}'.`),
  });

  // -------------------------------------------------------------------------
  // M14 (Q-190): combat-feel shell helpers — haptics, hitstop, bell ripple, dodge-step and the
  // lantern-bash. All decisions come from `js/combat/combatFeel.js`; these helpers apply them to
  // the live farmer/session and drive the shell's transient feedback fields.
  // -------------------------------------------------------------------------

  /**
   * Buzzes the device for a haptic event (hit / kill / nearMiss / hurt ...). Honours reduced
   * motion; `state.lastHaptic` records the kind even where the device has no vibrator (QA).
   * @param {string} kind a key of HAPTIC_PATTERNS
   * @returns {boolean} true when navigator.vibrate actually fired
   */
  function haptic(kind) {
    const pattern = hapticPattern(kind);
    if (pattern == null) return false;
    state.lastHaptic = kind;
    if (reducedMotion()) return false;
    try {
      const nav = typeof navigator !== 'undefined' ? navigator : globalThis.navigator;
      if (nav != null && typeof nav.vibrate === 'function') {
        nav.vibrate(Array.from(pattern));
        return true;
      }
    } catch {
      // Vibration can be refused by permissions/policy — feedback is optional, never an error.
    }
    return false;
  }

  /** Starts the curfew / eve bell's visible ripple (muted-phone readability, Q-190). */
  function ringBellRipple() {
    state.bellRippleMs = BELL_RIPPLE_MS;
    state.bellRippleTotalMs = BELL_RIPPLE_MS;
  }

  /**
   * Freezes the simulation briefly on a solid hit (hitstop). Uses a real-time timer so the engine
   * can sit paused under the 'hitstop' reason without a system having to tick. Reduced motion skips
   * it; a second call extends the current freeze.
   * @param {number} ms milliseconds; 0/negative is a no-op
   */
  function triggerHitstop(ms) {
    if (!(ms > 0) || reducedMotion()) return;
    state.hitstopMs = Math.max(state.hitstopMs, ms);
    engine.pause('hitstop');
    if (hitstopTimer != null) clearTimeout(hitstopTimer);
    hitstopTimer = setTimeout(() => {
      hitstopTimer = null;
      state.hitstopMs = 0;
      engine.resume('hitstop');
      // M14 review fix: if a modal opened during the hitstop, its pause() happened while the
      // engine was already paused (no pause event re-emitted, and our pause handler exempts the
      // hitstop reason) — re-apply the touch-strip disable once the hitstop releases under it.
      if (engine.paused) touchControls?.setEnabled(false);
    }, state.hitstopMs);
    hitstopTimer?.unref?.();
  }

  /** Clears every runtime combat-feel field (title, load, KeyR, dawn) and releases any hitstop. */
  function resetCombatFeel() {
    state.hitstopMs = 0;
    state.hitFlash = 0;
    state.swingFx = null;
    state.lanternBashFx = null;
    state.bashSlides = [];
    state.dodgeMs = 0;
    state.dodgeTotalMs = 0;
    state.dodgeVx = 0;
    state.dodgeVy = 0;
    state.dodgeCooldownMs = 0;
    state.lanternBashCooldownMs = 0;
    state.touchSwingBufferMs = 0;
    state.bellRippleMs = 0;
    state.bellRippleTotalMs = BELL_RIPPLE_MS;
    state.lastHealth = Number.isFinite(player.health) ? player.health : 0;
    state.lastHaptic = null;
    if (player != null) {
      player.temporarilyInvincible = false;
      player.temporaryInvincibilityTimer = 0;
    }
    if (hitstopTimer != null) {
      clearTimeout(hitstopTimer);
      hitstopTimer = null;
    }
    if (typeof engine.resume === 'function') engine.resume('hitstop');
  }

  /**
   * M14 (Q-190): a short dodge-step in the held direction (or facing when no direction is held),
   * costing 12 stamina with a 420 ms cooldown and a 200 ms invulnerability window. Refusals are
   * silent except for the two stamina cases, which toast once.
   * @returns {boolean} true when the dodge burst started
   */
  function tryDodge() {
    if (state.screen !== 'playing' || state.sleeping || state.fadeTarget !== 0 || state.epilogueOpen) return false;
    if (engine.paused || state.hitstopMs > 0 || state.dodgeMs > 0) return false;
    if (player.isDowned) return false;
    const plan = dodgePlan({
      up: mergedInput.isKeyDown('Up') || mergedInput.isKeyDown('ArrowUp'),
      down: mergedInput.isKeyDown('Down') || mergedInput.isKeyDown('ArrowDown'),
      left: mergedInput.isKeyDown('Left') || mergedInput.isKeyDown('ArrowLeft'),
      right: mergedInput.isKeyDown('Right') || mergedInput.isKeyDown('ArrowRight'),
      facingDirection: player.facingDirection,
      stamina: player.stamina,
      exhausted: player.exhausted === true,
      usingTool: player.usingTool === true || player.toolSwing != null,
      cooldownMs: state.dodgeCooldownMs,
      tileSize: (session.activeLocation ?? world).tileSize ?? SIM_TILE,
    });
    if (!plan.ok) {
      if (plan.reason === 'exhausted') toast('You are too exhausted to dodge.');
      else if (plan.reason === 'tired') toast('Too winded to dodge.');
      return false;
    }
    player.stamina = Math.max(0, player.stamina - plan.staminaCost);
    state.dodgeMs = plan.durationMs;
    state.dodgeTotalMs = plan.durationMs;
    state.dodgeVx = plan.vx;
    state.dodgeVy = plan.vy;
    state.dodgeCooldownMs = plan.cooldownMs;
    player.facingDirection = plan.facingDirection;
    // Brief i-frames reuse the farmer's own invincibility latch. M14 review fix: never shorten a
    // longer running window (e.g. the 1,200 ms post-hit i-frames) — only set/extend when the
    // remaining window is below the dodge's 200 ms.
    const inv = dodgeInvincibilityState({
      temporarilyInvincible: player.temporarilyInvincible === true,
      timerMs: player.temporaryInvincibilityTimer,
      durationMs: player.currentTemporaryInvincibilityDuration,
      invulnerableMs: plan.invulnerableMs,
    });
    player.temporarilyInvincible = inv.temporarilyInvincible;
    player.temporaryInvincibilityTimer = inv.timerMs;
    player.currentTemporaryInvincibilityDuration = inv.durationMs;
    const feet = camera.worldToLogical(player.feetPoint().x, player.feetPoint().y);
    particles.burst(feet.x, feet.y, '#d8d0bc', 5, 24);
    haptic('dodge');
    return true;
  }

  /**
   * M14 (Q-190): the lantern-bash — a front-arc repel that knocks monsters back and stuns them
   * for 900 ms WITHOUT dealing any HP damage. Costs 1 lantern oil, 650 ms cooldown; requires the
   * lantern to be lit. A Wailer caught mid-wind-up loses that wail.
   * @returns {boolean} true when the bash fired
   */
  function tryLanternBash() {
    if (state.screen !== 'playing' || state.sleeping || state.fadeTarget !== 0 || state.epilogueOpen) return false;
    if (engine.paused || state.hitstopMs > 0 || player.isDowned) return false;
    if (state.lanternBashCooldownMs > 0) return false;
    const night = session.state.night;
    const lantern = night?.lantern ?? null;
    if (lantern == null || lantern.isOn !== true) {
      toast('Light the lantern first (F, or the LAMP button).');
      return false;
    }
    const fuel = Number(lantern.fuel) || 0;
    if (fuel < LANTERN_BASH.fuelCost) {
      toast('The lantern is out of oil.');
      state.lanternBashCooldownMs = 300;
      return false;
    }
    const loc = session.activeLocation ?? world;
    const tileSize = loc.tileSize ?? SIM_TILE;
    const monsters = (loc.characters ?? []).filter((c) => c != null && c.isMonster === true
      && c.health > 0 && c !== state.railWatcher);
    const targets = lanternBashTargets({
      player,
      monsters,
      facingDirection: player.facingDirection,
      tileSize,
    });
    lantern.fuel = Math.max(0, fuel - LANTERN_BASH.fuelCost);
    state.lanternBashCooldownMs = LANTERN_BASH.cooldownMs;
    state.lanternBashFx = { ms: 260, totalMs: 260, dir: player.facingDirection, hitCount: targets.length };
    const pc = player.center();
    const facing = player.facingDirection === 0 ? { x: 0, y: -1 }
      : player.facingDirection === 1 ? { x: 1, y: 0 }
        : player.facingDirection === 2 ? { x: 0, y: 1 } : { x: -1, y: 0 };
    for (const target of targets) {
      const m = target.monster;
      const cx = m.position.x + tileSize / 2;
      const cy = m.position.y + tileSize / 2;
      // Away-from-player trajectory: x = monster - player, y = player - monster (the source
      // trajectory convention in utility.js getAwayFromPlayerTrajectory; y is subtracted in
      // Monster.update). Zero-length falls back to the farmer's facing direction.
      let tx = cx - pc.x;
      let ty = pc.y - cy;
      if (Math.abs(tx) < 1e-6 && Math.abs(ty) < 1e-6) { tx = facing.x; ty = -facing.y; }
      const len = Math.hypot(tx, ty) || 1;
      const mult = Number.isFinite(m.knockbackMultiplier) ? m.knockbackMultiplier : 1;
      const strength = LANTERN_BASH.knockback * Math.max(0.25, mult);
      // M14 review fix: knockback is a shell-driven slide, not a stun-gated trajectory impulse.
      // A stunned monster's movePosition is gated by stunTime (Monster.js L1013-1016), so setting
      // velocity + stun froze the target in place and dropped the impulse when the stun ended.
      // Convert the px/frame@60 vector to direct sim-px/sec displacement (x = trajX, y = -trajY
      // because the trajectory convention subtracts y) and slide it while the AI is stunned.
      const trajX = (tx / len) * strength;
      const trajY = (ty / len) * strength;
      m.xVelocity = 0;
      m.yVelocity = 0;
      state.bashSlides.push({
        monster: m,
        vx: trajX * 60,
        vy: -trajY * 60,
        msLeft: LANTERN_BASH.slideMs,
        totalMs: LANTERN_BASH.slideMs,
      });
      m.stunTime = Math.max(m.stunTime ?? 0, LANTERN_BASH.stunMs);
      if (m.archetype === 'wailer') {
        m.wailing = false;
        m.wailPulse = 0;
        if (m.ai != null) {
          m.ai.wailing = false;
          m.ai.wailMs = 0;
          if (typeof m.screamCooldownMs === 'number') m.ai.screamTimerMs = m.screamCooldownMs;
        }
      }
      const logical = camera.worldToLogical(cx, cy);
      particles.burst(logical.x, logical.y, '#ffd98a', 8, 42);
      particles.burst(logical.x, logical.y, '#fff1cf', 4, 28);
    }
    if (targets.length > 0) {
      haptic('repelled');
      camera.shake = Math.max(camera.shake, LANTERN_BASH.shake);
      state.hitFlash = Math.max(state.hitFlash, 0.2);
      triggerHitstop(LANTERN_BASH.hitstopMs);
    } else {
      haptic('miss');
    }
    return true;
  }

  // Phase 11.5: the debris pickup toast — the shell's stand-in for the source's coin-sound-and-message
  // feedback on a collected chunk (Debris.cs L783-794, unported). `Debris.updateChunks` calls the
  // location's duck-typed hook after a successful collect (Debris.js L693), passing the pre-collect
  // `item` — `null` for resource debris, whose item `collect` builds and never stores — so the id
  // resolves `item?.qualifiedItemId ?? debris.itemId` and the name reads the catalog (the debris
  // item's own name when there is one). The ruleset factories attach `createDebrisItem` to every
  // Mine/MineShaft they build; the farm is built here, so both of its hooks are wired by hand, and
  // the entry listener above wires the toast hook onto every lazily-built shaft.
  // `stack` is the chunk's pre-collect stack, passed by `Debris.updateChunks` (Debris.js L701) because
  // `collect` -> `addItemToInventory` zeroes `item.stack` in place when the chunk merges into an existing
  // stack (Farmer.js L888) — reading `item.stack` here would report `0x` on every repeat pickup.
  const onDebrisCollected = (item, _farmer, debris, stack) => {
    const qualified = item?.qualifiedItemId ?? debris?.itemId;
    const name = item?.name ?? DROP_CATALOG[qualified]?.name ?? 'something';
    // Milestone 6 (Gate-1 Q2): the pickup cue — the one point every collect routes through
    // (`Debris.updateChunks` calls this hook for resource AND item debris alike).
    audio.cue('pickup');
    toast(`Picked up ${stack ?? item?.stack ?? 1}x ${name}.`);
  };
  world.createDebrisItem = createDebrisItem;
  world.onDebrisCollected = onDebrisCollected;
  mine.onDebrisCollected = onDebrisCollected; // `createDebrisItem` already came from the factory
  // Q-166: the hollow locations own choppable prop trees and breakable prop rocks, so they need the
  // same debris pair: `createDebrisItem` turns `spawnObjectDebris`/`spawnResourceDebris` chunks into
  // real items (wood, sap, stone, coal) and the toast hook announces each pickup.
  for (const hollowLoc of hollow.locations.values()) {
    hollowLoc.createDebrisItem = createDebrisItem;
    hollowLoc.onDebrisCollected = onDebrisCollected;
  }

  // Milestone 1 boot + Milestone 5's fresh-run spawn: the session starts on `activeLocationKey:
  // 'Homestead'`, but the farmer was built on the farm and added to `world.characters` above — the
  // key alone does not re-member him, and without membership the destination's tick never drives
  // him. One atomic `WARP_LOCATION` moves the character map (the `WARPED` listener above snaps the
  // camera and re-syncs the viewport), then the stale farm membership is spliced out *directly* —
  // not via `removeCharacter`, which would null `currentLocation` — so he belongs to exactly one
  // location's character list. Without the splice, a later Homestead -> Farm warp would hit
  // `addCharacter`'s already-present skip (GameLocation.js L1984) and leave `currentLocation` null.
  // Milestone 5 (Q-1): a FRESH run boots at the Crossroads east edge — 6:00 AM, beside the Fallen
  // Tree, where Vance finds the farmer (beat 1) — not the Homestead porch. Only this boot warp and
  // the KeyR reset land here; a loaded save always lands where its own state says, because the
  // SNAPSHOT_IMPORTED listener restores the saved placement and never re-runs this line.
  session.dispatch({ type: 'WARP_LOCATION', ...OVERWORLD_START });
  syncHarvestTable(); // M20 (Q-198): boot date Fall 1 is a Monday -> no table; keeps boot consistent if a Sunday date is ever used
  const bootFarmAt = world.characters.indexOf(player);
  if (bootFarmAt >= 0) world.characters.splice(bootFarmAt, 1);

  // Milestone 5: a fresh run starts EMPTY-HANDED and with an EMPTY lantern — the Personal Lantern
  // is Vance's beat-1 gift (`tryBeats` lands `LANTERN_MAX_FUEL` the moment both halves exist). The
  // M2 state seed fills the bag (`createLantern` starts at full), so the boot path zeroes it here,
  // mirroring the KeyR reset's line; a loaded save never passes through this line (the
  // SNAPSHOT_IMPORTED listener restores the persisted bag), so a mid-run save keeps its fuel.
  const bootLantern = session.state.night?.lantern;
  if (bootLantern != null) bootLantern.fuel = 0;

  // Where a chest's items go — the world's `onItemTaken` hook, which `generate()` wires every chest
  // through. The source's hand-off is `addItemByMenuIfNecessaryElseHoldUp` (Chest.cs L698, L816):
  // `addItemsByMenuIfNecessary` puts each item into the farmer's inventory with `addItemToInventoryBool`
  // (Farmer.cs L4482) before anything else runs (L4442), and the ItemGrabMenu overflow that catches a
  // remainder is unported — the demo's inventory holds 12 slots, so a taken stack always fits. The
  // toast stands in for the "hold up … then message" display (Farmer.cs L4445); the chest's own
  // bookkeeping (the removed slot, the cleared inventory) is what the port already did.
  world.onItemTaken = (item) => {
    player.addItemToInventoryBool(item); // Farmer.cs L4482
    toast(`Took ${item.stack}x ${item.name || 'item'} from the chest.`);
  };

  // Where a broken clump's loot goes. The source drops it through the debris system
  // (`ResourceClump.destroy`, L253-440: `createRadialDebris` / `createMultipleObjectDebris`); the
  // debris system is ported now (Phase 11.5), but the clump hook keeps its report seam — `destroy`
  // *reports* `{ tile, drops }` and the location's break loop hands the report here (GameLocation.js
  // `onResourceClumpDestroyed`). The demo's stand-in for "the debris gets walked over": guaranteed
  // drops always land, chance drops roll once each (the source seeds its rolls from the game id and
  // the tile — L286, L387 — neither exists here, so this rolls `Math.random`, the same source
  // `ResourceClump.destroy` would have used). The item is built the
  // way the harvest grant builds one: an `Object` named for the drop, stacking to 999 like the
  // source's `(O)390` stone does (Object.cs L5721). `ItemRegistry` is unported, so the names are
  // the demo's content choice — pinned in `references/quirks.md`.
  const DROP_NAMES = Object.freeze({
    '(O)390': 'Stone', // stone — the mine-rock / boulder / quarry drop (ResourceClump.cs L333-341)
    '(O)709': 'Hardwood', // hardwood — stumps and hollow logs (L277-299)
    '(O)386': 'Iron Ore', // iron — the meteorite (L384)
    '(O)292': 'Sap', // sap — the 10% stump bonus (L312-314)
    '(O)74': 'Emerald', // emerald — the 25% meteorite bonus (L387-389)
    '(O)749': 'Mixed Seeds', // the meteorite's mystery drop (L386) — content name is a demo choice
  });

  /**
   * Builds one reported drop and hands it to the farmer — the stand-in for the debris system the
   * source drops through. The item is an `Object` so it stacks to 999 like the source's `(O)390`
   * stone does (Object.cs L5721), and the hand-off is `addItemToInventoryBool`, the same call the
   * chest and the harvest grant use (Farmer.cs L4482, Crop.cs L623). `ItemRegistry` is unported,
   * so the display names above are the demo's content choice — pinned in `references/quirks.md`.
   * @param {string} itemId a qualified id from a `destroy()` report
   * @param {number} count
   * @returns {import('../../js/objects/Object.js').Object} the granted item
   */
  const grantDrop = (itemId, count) => {
    const item = new StObject({
      name: DROP_NAMES[itemId] ?? 'item',
      qualifiedItemId: itemId,
      stack: count,
    });
    player.addItemToInventoryBool(item); // Farmer.cs L4482
    return item;
  };

  world.onResourceClumpDestroyed = (clump, answer) => {
    if (!answer || !Array.isArray(answer.drops)) return; // `false` from `destroy` (a null tool) reports nothing
    const taken = [];
    for (const drop of answer.drops) {
      if (drop.chance !== undefined && Math.random() >= drop.chance) continue; // the source's one roll per chance drop
      const item = grantDrop(drop.itemId, drop.count);
      taken.push(`${drop.count}x ${item.name}`);
    }
    if (taken.length > 0) {
      const center = tileCenter(answer.tile.x, answer.tile.y);
      particles.burst(center.x, center.y, COLORS.rockHi, 10, 40); // the debris scatter, in particles
      toast(`Broke the ${clump.parentSheetIndex === BOULDER_INDEX ? 'boulder' : 'rock'}: ${taken.join(', ')}.`);
    }
  };

  // Phase 1: the SIM <-> logical conversion now lives on the engine Camera
  // (`camera.worldToLogical` adds the shake offset so the shaken world moves with it;
  // `camera.logicalToWorld` does not, so mouse aiming stays steady). Call sites use the
  // camera methods directly — see `src/engine/Camera.js`.

  // -------------------------------------------------------------------------
  // The title card. Registered as a RAW listener, and registered FIRST, for the same reason
  // Escape is: `GameEngine` skips every system while the engine is paused, and the card holds the
  // engine paused under the `'title'` reason so the farm behind it renders but never ticks.
  //
  // Order is the whole mechanism, not a nicety: `InputManager._handleKey` folds the listener array in
  // registration order and `break`s at the first `true` (L645-652). Registered after the hotkey listener,
  // this one would never see Escape, and Escape would pause a game the player has not started. Consuming
  // every key while the card is up also means a stray `W` cannot queue a step the farmer takes the instant
  // the card lifts.
  //
  // A title screen is not on the ignore list the way a menu is, but the menu is: `Game1`'s own title is
  // `TitleMenu`, referenced from `DebugCommands.cs` L5029 and living in `StardewValley.Menus`, which this
  // project does not port. So this is a card over the live farm plus the source's phase byte
  // (`titleScreenGameMode` → `playingGameMode`), and the flag everything reads is `state.screen` rather
  // than `engine.paused`, which Escape also sets.
  // -------------------------------------------------------------------------

  /** The keys that mean "start", in the order the card offers them. */
  const TITLE_KEYS = Object.freeze(['Space', 'Enter', 'NumpadEnter', 'KeyE']);

  /**
   * Puts the card back up. The counterpart of `startPlaying`, and symmetrical on purpose: a title screen a
   * host can return to is what a save/load screen will want later, and the harness uses it to test the two
   * dismissal paths against the same card.
   */
  const showTitle = () => {
    state.screen = 'title';
    state.swallowUsePress = false;
    state.toast = '';
    state.toastLife = 0;
    state.lanternSight = false; // M18 (Q-196): the sight overlay never follows the player to the title
    resetParanoiaHints(); // M19 (Q-197): the tell / Duskbell hint latches reset on a title visit
    // The mine prompt, the blacksmith, the save menu and the three townsfolk modals are over the
    // scene: returning to the title with any open would leave the card visible and its key listener
    // swallowing the title's keys until Esc. Close all of them first (each resumes its own pause
    // reason).
    minePrompt?.close();
    shopOverlay?.close();
    saveOverlay?.close();
    dialogueOverlay?.close();
    npcShopOverlay?.close();
    noticeBoardOverlay?.close();
    mapOverlay?.close();
    // Milestone 5: the epilogue card closes too — it holds `'epilogue'`, and a title screen under
    // an open card would swallow the title's keys. Its own `close()` is the idempotent no-op if
    // the card was never up.
    epilogueOverlay?.close();
    // Q-176/Q-179: the story intro closes too (idempotent), releasing its `'intro'` pause reason,
    // and the next card that opens is a fresh-run title card again.
    introOverlay?.close();
    introReturn = 'title';
    // M17 (Q-195): the cold open and Morning Report never survive a title return; bumping the
    // report token cancels any dawn report still scheduled behind the fade.
    cancelColdOpen();
    coldOpenOverlay?.close();
    morningReportOverlay?.close();
    state.morningReportSeq = (state.morningReportSeq ?? 0) + 1;
    state.titleNotice = '';
    titleSaveCache = null;
    // M11 (Q-188): the Beacon vision and Field Notes cards close with the rest; the runtime
    // two-day afterglow clears on a return to title.
    beaconVisionOverlay?.close();
    fieldNotesOverlay?.close();
    fieldGuideOverlay?.close();
    photoOverlay?.close();
    state.beaconAfterglow = null;
    // M12 (Q-189): the runtime town-life markers clear on a return to title too.
    state.wailerLastNight = false;
    state.townRitualKey = null;
    state.townChatKey = null;
    // M14 (Q-190): combat-feel transients clear and any hitstop hold releases on the title return.
    resetCombatFeel();
    // M13 (Q-192): signature-night / pressure-room transients clear on the title return too.
    resetSignatureNights();
    resetAtmosphereState();
    // M15 review nit: quiet the ambience beds on the title return.
    audio.setAmbience({ wind: 0, fog: 0, diner: 0, beacon: 0 });
    // Milestone 6: the DOM pause menu closes like the rest — its `close()` is the
    // idempotent no-op if it was never up — and the touch strip hides with the card:
    // it owns the play screen, and the title owns this one.
    pauseOverlay?.close();
    touchControls?.hide();
    engine.pause('title');
    return true;
  };

  /**
   * Dismisses the card: resumes the farm and drops the use button's first press. Called by a key, by a
   * click, or by a host that wants to skip the screen (the test harness does exactly that).
   */
  const startPlaying = () => {
    if (state.screen !== 'title') return false;
    // Milestone 5 (Gate-2): resuming lifts the LIVE session — no deserialize runs on this path,
    // so the serializer's load invariant (`gameWon` implies `endlessMode`) has to be applied
    // here too. Without it, Drive Out -> Return to Title -> Space resumes a won run stuck
    // non-endless: the epilogue trigger stays latched shut (`gameWon !== true` gate), Vance
    // parks at the Highway Exit forever, and nothing can ever flip `endlessMode`. A fresh boot
    // (gameWon false) and every pre-win resume pass through untouched.
    const resumed = session.state.progression;
    if (resumed?.gameWon === true) resumed.endlessMode = true;
    state.screen = 'playing';
    state.titleNotice = '';
    // Milestone 6 (Gate-1 Q7): the strip rises with the card on touch devices — the
    // title tap that lifted the card may have flipped the mode on the way in (the
    // capture-phase pointerdown lands before this runs), and the mode-change callback
    // deliberately keeps the strip down under the title card.
    if (touchMode.isTouch) touchControls?.show();
    state.swallowUsePress = true;
    engine.resume('title');
    // The phase ladder is `Game1`'s: boot and `ExitToTitle` are `titleScreenGameMode` 0 (Game1.cs L300,
    // L2132) and the farm runs in `playingGameMode` 3 (L306). Only the number is the source's; the card is
    // this project's, because `TitleMenu` lives in `StardewValley.Menus` and menus are out of scope.
    engine.gameMode = GameEngine.GameMode.Playing;
    // A key consumed above never reaches the polling Sets, but the engine's own pointer listener has
    // already recorded a click before any of this runs, so the click path needs the pardon below.
    toast(`${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}. The farm is yours.`);
    return true;
  };

  /**
   * Phase 15: the title card's Continue — load the `'auto'` slot (the one the sleep auto-save
   * writes) through the same seams the save menu drives. Both failure shapes stay on the card:
   * no save (`NOT_FOUND`) and a save this build cannot read (`CORRUPT_SAVE`,
   * `VALIDATION_FAILED`, …) toast and leave the farm behind untouched. A successful load runs
   * `importSnapshot`'s `SNAPSHOT_IMPORTED` listener, which lifts the card like `startPlaying`.
   * @returns {boolean} true when a save was found and handed to the session
   */
  const continueFromTitle = () => {
    const manager = session.saveManager;
    if (manager == null || typeof manager.load !== 'function') {
      state.titleNotice = 'No save to continue yet — press PLAY or Space to begin.';
      return false;
    }
    let envelope = null;
    try {
      envelope = manager.load('auto');
    } catch (err) {
      // NOT_FOUND means nothing is saved yet; every other typed rejection means a save EXISTS but
      // this build cannot read it (CORRUPT_SAVE, NAMESPACE_MISMATCH, UNSUPPORTED_VERSION) — the
      // message says which, not claim there is nothing to continue. M17 review fix: HUD toasts do
      // not render on the title card, so the same line also lands in `state.titleNotice`, which
      // the title layer prints in place of the CTA until the player starts or continues.
      const code = err?.code ?? null;
      const note = code != null && code !== 'NOT_FOUND'
        ? `The saved farm could not be read (${code}) — Space starts a fresh one.`
        : 'No save to continue — Space starts a fresh farm.';
      state.titleNotice = note;
      toast(note);
      return false;
    }
    try {
      state.titleNotice = '';
      session.importSnapshot(envelope.payload);
      titleSaveCache = true;
      return true;
    } catch (err) {
      const note = err?.message ?? 'The save could not be loaded.';
      state.titleNotice = note;
      toast(note);
      return false;
    }
  };

  // -------------------------------------------------------------------------
  // Q-179: mobile session resilience — flush the live run into the same 'auto' slot the sleep
  // auto-save writes when the tab is hidden or torn down (app switch, screen lock, swipe-away), so
  // a phone player does not lose an unsaved day. The pure guard (`shouldFlushAutoSave`) refuses
  // off the live play screen, during fades/sleep/the epilogue, on a downed or past-pass-out clock,
  // and on an un-established fresh run (so a mistaken New Game cannot clobber a multi-day save).
  // visibilitychange(hidden) is usually followed by pagehide on mobile — the latch keeps that pair
  // to one synchronous localStorage write; a failed write at teardown is swallowed (never a toast).
  // -------------------------------------------------------------------------
  function flushAutoSave() {
    const allowed = shouldFlushAutoSave({
      screen: state.screen,
      sleeping: state.sleeping,
      fadeTarget: state.fadeTarget,
      epilogueOpen: state.epilogueOpen,
      progression: session.state.progression,
      daysPlayed: session.state.daysPlayed,
      health: player.health,
      clock: world.clock,
      dayEndMinute: DAY_END_MINUTE,
    });
    if (!allowed) return false;
    try {
      session.dispatch({ type: 'SAVE_GAME', slot: 'auto' });
      return true;
    } catch {
      return false;
    }
  }
  let flushedWhileHidden = false;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden === true) {
        if (!flushedWhileHidden && flushAutoSave()) flushedWhileHidden = true;
      } else {
        flushedWhileHidden = false;
      }
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      if (!flushedWhileHidden && flushAutoSave()) flushedWhileHidden = true;
    });
    // A bfcache restore can fire pageshow without a visibilitychange; re-arm the latch.
    window.addEventListener('pageshow', () => { flushedWhileHidden = false; });
  }

  engine.input.addKeyListener((event) => {
    if (state.screen !== 'title') return false;
    // Milestone 6 (Gate-1 Q7): the title card's keydown is a first gesture — unlock audio here.
    // Idempotent: the manager ignores later calls, and its own capturing window listener is the
    // iOS fallback for gestures this path never sees.
    audio.unlock();
    if (event.code === 'KeyC') {
      // Phase 15: Continue — load the sleep auto-save when one exists. The manager's read is
      // read-only and migrating; `importSnapshot` validates before mutating and emits
      // `SNAPSHOT_IMPORTED`, whose listener lifts this card exactly like `startPlaying` does.
      // No save yet (or a broken one): say so and stay on the card — a failed load never
      // half-imports, so the farm behind it is untouched.
      continueFromTitle();
      return true;
    }
    if (event.code === 'KeyN') {
      // M16 (Q-194): New Game+ from the title card — only once the live run is won (the title
      // legend names the key then). A fresh/unwon session just swallows N like any other key.
      if (session.state.progression?.gameWon === true) beginNewGamePlus();
      return true;
    }
    if (TITLE_KEYS.includes(event.code)) beginNewRun();
    // Everything else is swallowed too: on a title screen a stray `W` should not queue a step the
    // farmer takes the instant the card lifts.
    return true;
  });

  // M17 (Q-195): the cold-open key fold — registered right after the title listener and before
  // every modal/hotkey listener, so while the prologue plays it owns every key (Esc skips; hold
  // keys are read through `engine.input.isKeyDown` and stay held even when consumed).
  engine.input.addKeyListener((event) => {
    if (state.coldOpenActive !== true) return false;
    const code = event.code;
    if (code === 'Escape') {
      event.preventDefault?.();
      skipColdOpen();
      return true;
    }
    // A focused button (the Skip button) keeps native Enter/Space activation and Tab navigation;
    // no preventDefault here and the key never counts as hold input.
    const activeTag = typeof document !== 'undefined' && document.activeElement != null
      ? String(document.activeElement.tagName ?? '').toUpperCase() : '';
    const onButton = activeTag === 'BUTTON' || activeTag === 'A';
    if (onButton) return true;
    if (COLD_OPEN_HOLD_CODES.has(code)) {
      coldOpenHeldKeys.add(code);
      if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') event.preventDefault?.();
    }
    return true; // swallow every other key while the prologue plays
  });

  // Phase 14: the blacksmith's counter (`KeyB`) — the shell's stand-in for the unported shop menus
  // and the furnace seam: tool upgrades (`Tool.actionWhenPurchased`'s ClintUpgrade branch,
  // Tool.cs L873-894), the two-day receipt (`GameLocation.blacksmith`, GameLocation.cs
  // L10956-10999) and smelting (Event.cs L11009-11012). Registered AFTER the title listener and
  // BEFORE the hotkey listener below, so the fold order is: mine prompt -> title -> shop ->
  // hotkeys. While the shop is open its listener swallows every key (the hotkeys never see them),
  // and it holds the engine paused under `'prompt'` like the mine prompt — the two can never be
  // open at once (each folds first and eats the other's open key), so the shared pause reason is
  // safe. DOM-safe: answers `null` without a `document.body`, and every call site optional-chains.
  const shopOverlay = createShopOverlay({ engine, session, player, toast });

  // Phase 15: the Save/Load slot menu (`F5`) — the shell's stand-in for the source's save
  // screen. Registered AFTER the shop and BEFORE the hotkey listener below, so the fold order
  // is: mine prompt -> title -> shop -> save -> hotkeys. While it is open its listener swallows
  // every key (the hotkeys never see them) and it holds the engine paused under `'prompt'` like
  // the other two modals. DOM-safe: answers `null` without a `document.body`, and every call
  // site optional-chains.
  const saveOverlay = createSaveOverlay({ engine, session, toast });

  // Milestone 3: the three townsfolk modals — created after the save menu and BEFORE the hotkey
  // listener, so the fold order is: mine prompt -> title -> shop -> save -> dialogue -> npc shop ->
  // notice board -> hotkeys. Each swallows every key while open (the hotkeys never see them) and
  // holds the engine paused — the dialogue card under `'dialogue'`, the two counters under
  // `'prompt'` — so the world freezes behind the card. DOM-safe like the rest: answers `null`
  // without a `document.body`, and every call site optional-chains.
  //
  // The notice board's perk hook seeds a completed errand's lights into the registry through the
  // same idempotent seam `rebuildWorldLights` uses — `perkLights` reads the persisted bag (the row
  // already completed the errand when `onPerk` fires), so every earned lamp lands exactly once.
  // The toast counts only NEWLY seeded lamps: a save loaded with the errand already earned re-seeds
  // nothing (the helper above already seeded them), so each branch names the already-burning state.
  // M12 (Q-189): called for EVERY completion (`perkId` may be null, as for First Light) AFTER the
  // board's generic done line, so the outcome toast below is the one that stays visible.
  function onPerk(perkId, errandId = null) {
    const registry = session.state.night.lightRegistry;
    const before = registry.lights.length;
    for (const lamp of perkLights(session.state.errands)) {
      seedStaticLight(registry, lamp.key, lamp.x, lamp.y, lamp.kind, lamp.radius);
    }
    const added = registry.lights.length - before;
    // M12 (Q-189): every errand leaves a visible lamp and names what changed in the world.
    if (errandId === 'firstLight') {
      toast(added > 0
        ? 'A lantern is hung at the crossroads gate — travellers can see the way in.'
        : 'The gate lantern is already burning.');
    } else if (errandId === 'lateNightKitchen' || perkId === 'lateNightKitchen') {
      toast(added > 0
        ? "The Diner's doorway lantern stays lit past the bell now."
        : "Marge keeps the Diner's door open an hour past the bell.");
    } else if (errandId === 'reinforcedWatch' || perkId === 'reinforcedWatch') {
      toast(added > 0
        ? 'A watch-lantern burns on the Watchtower steps; hard nights cost less now.'
        : 'The watch-lantern is already lit.');
    } else if (added > 0) {
      toast('Streetlamps sputter alight — the road to the crossroads holds the dark back.');
    }
  }

  // Milestone 6 (Gate-1 blocker 4): the dialogue card's "Browse shop" button is the touch
  // player's path to the townsfolk counters — the same counter KeyV opens (the shell's twin
  // of `browseShopNearby`, defined with the touch block below). The closure runs at click
  // time, long after `npcShopOverlay` on the next line is initialized, so the declaration
  // order is TDZ-safe; a locked-door knock never shows the button (the overlay gates it).
  const dialogueOverlay = createDialogueOverlay({
    engine,
    session,
    onBrowseShop: (npcId) => npcShopOverlay?.open(npcId),
    // Gate-2 blocker 3: Gideon's card carries the touch twin of KeyB — the named helper
    // below (a hoisted function declaration, so the closure is safe at click time).
    onOpenForge: () => openForge(),
    // Q-185: touch layouts centre the card clear of the thumb controls (touchMode is initialised
    // below, long before any dialogue can open — the callback runs only at open time).
    isTouch: () => touchMode.isTouch,
  });
  const npcShopOverlay = createNpcShopOverlay({ engine, session, toast });
  const noticeBoardOverlay = createNoticeBoardOverlay({ engine, session, toast, onPerk });
  // Milestone 9: the HUD's objective read (also the map's pin source). After Day 1's beats the
  // resting line becomes the next beacon lead (nextLead) so Days 2-5 always name a concrete step;
  // with every beacon lit or the run won, the old resting hint stands.
  const readObjective = () => progressionObjective(session.state.progression ?? {}, {
    daysPlayed: session.state.daysPlayed,
    beacons: session.state.beacons,
    errands: session.state.errands,
    hint: nextLead({
      progression: session.state.progression,
      beacons: session.state.beacons,
      daysPlayed: session.state.daysPlayed,
    }) ?? 'Tend the hollow until the next bell.',
  });
  // Vance's road map overlay (Tab / the touch MAP button) — created with the other DOM overlays so
  // its key listener folds before the shell's hotkey listener.
  const mapOverlay = createMapOverlay({ engine, session, player, objectiveTracker: readObjective });
  /** Tab / MAP: opens only from live play (never over a pause, modal, sleep or fade); closes if up. */
  function toggleMap() {
    if (mapOverlay == null) return;
    if (mapOverlay.isOpen()) {
      mapOverlay.close();
      return;
    }
    if (state.screen !== 'playing' || state.sleeping || state.fadeTarget !== 0 || engine.paused) return;
    mapOverlay.open();
  }
  // Milestone 5: the win's epilogue/credits card — created BEFORE the hotkey listener like the rest,
  // so its raw key listener folds first while the card is up. The headless half lives in the three
  // callbacks below: Drive Out flips `gameWon` (the non-destructive win — the auto-save right after
  // means loading the run resumes endless, per the serializer's load invariant) and stays paused
  // through the credits; Stay flips `gameWon` + `endlessMode` and returns to the live hollow;
  // Return-to-title routes through `showTitle`, which closes this card in its own close list.
  const epilogueOverlay = createEpilogueOverlay({
    engine,
    session,
    state,
    onDriveOut: () => {
      const progression = session.state.progression;
      if (progression == null) return;
      chooseEpilogue(progression, 'driveOut');
      // The win's save point: the same `'auto'` slot the sleep writes. A failed write toasts and
      // leaves the credits up — the choice already landed in memory, and the card is the point.
      try {
        session.dispatch({ type: 'SAVE_GAME', slot: 'auto' });
      } catch (err) {
        toast(`Auto-save failed: ${err?.message ?? 'storage refused the write.'}`);
      }
    },
    onStay: () => {
      const progression = session.state.progression;
      if (progression == null) return;
      chooseEpilogue(progression, 'stay');
      toast('The road stays open. The hollow is yours as long as you like.');
    },
    // M11 (Q-188): the alternative ending — Vance drives out, the farmer takes the watch. Saves
    // the win/endless progression to the auto slot just like Drive Out, so choosing Return to
    // Title after the credits cannot lose the ending (review fix).
    onTakeWatch: () => {
      const progression = session.state.progression;
      if (progression == null) return;
      chooseEpilogue(progression, 'takeWatch');
      try {
        session.dispatch({ type: 'SAVE_GAME', slot: 'auto' });
      } catch (err) {
        toast(`Auto-save failed: ${err?.message ?? 'storage refused the write.'}`);
        return;
      }
      toast('Vance drives out at dawn — you take the lantern and keep the watch.');
    },
    // M16 (Q-194): "Begin Again" on the credits card — lifts into the next echo cycle (the valley
    // remembers: Beacon #1 already burns, extra Wailers, Marge remembers your name, harder fog).
    onNewGamePlus: () => beginNewGamePlus(),
    onReturnToTitle: () => showTitle(),
  });

  // Q-176: the fresh-run story intro. In a real browser a new game opens this skippable storybook
  // (what happened on the highway, the Fallen Tree, the fog and its watchers, the three Beacons,
  // and Vance at the crash site) before starting play; closing it returns to the title screen
  // state and runs the normal startPlaying() path. Headless runs have no document.body, so the
  // factory answers null and beginNewRun falls straight through to startPlaying (no test drift).
  //
  // Q-179: `introReturn` picks the closing path — 'title' for the fresh-run card above, 'playing'
  // for the pause menu's Replay intro row (straight back to the live run, no title/start toast).
  // Always reset to 'title' after use, on showTitle and on a load; `close()` never calls onDone.
  let introReturn = 'title';
  const introOverlay = createIntroOverlay({
    engine,
    onDone: () => {
      const back = introReturn;
      introReturn = 'title';
      if (back === 'playing') {
        // Replay path: IntroOverlay.finish() already resumed its 'intro' pause hold and the world
        // was never rolled back — just restore the play screen and the strip.
        if (state.screen === 'intro') state.screen = 'playing';
        if (touchMode.isTouch) touchControls?.show();
        state.swallowUsePress = true;
        return;
      }
      if (state.screen === 'intro') state.screen = 'title';
      startPlaying();
    },
  });

  // M17 (Q-195): the playable 60-second cold open. It replaces the Q-176 slideshow as the browser's
  // default fresh-run entry (the slideshow stays on Pause -> Replay intro as the optional storybook
  // and is still what headless runs skip). The engine stays paused under 'intro' while the
  // ColdOpenLayer (order 48) draws and drives the pure state machine with real time + held input.
  const coldOpenOverlay = createColdOpenOverlay({ onSkip: () => skipColdOpen() });
  let coldOpenPointerHeld = false;
  // M17 review-proofing: the engine is PAUSED during the cold open, and `InputManager.isKeyDown`
  // reads the polling set that only updates during simulation steps — so the shell tracks the
  // held keys itself from the cold-open keydown fold + window keyup/blur (works while paused, and
  // only counts keys pressed AFTER the prologue begins, never the key that lifted the title).
  const coldOpenHeldKeys = new Set();
  // Only gameplay/action keys count as hold-to-play input (modifier/navigation/lock keys such as
  // Tab, Alt, CapLock or Meta are ignored — CapLock especially can miss keyup and stick).
  const COLD_OPEN_HOLD_CODES = new Set([
    'Space', 'Enter', 'NumpadEnter', 'KeyE',
    'KeyD', 'ArrowRight', 'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown', 'KeyA', 'ArrowLeft',
  ]);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keyup', (event) => {
      if (event?.code) coldOpenHeldKeys.delete(event.code);
    });
    window.addEventListener('blur', () => {
      coldOpenHeldKeys.clear();
      coldOpenPointerHeld = false;
    });
  }

  /** Is the cold-open hold input down (a press-and-hold key or a touch/click hold on the scene)? */
  function coldOpenHolding() {
    if (state.coldOpenActive !== true) return false;
    if (coldOpenPointerHeld === true) return true;
    return coldOpenHeldKeys.size > 0;
  }

  /**
   * Start the playable cold open (title -> prologue). Keeps the engine paused: swaps the 'title'
   * pause hold for 'intro' so the world stays frozen while the layer paints. Browser only (the
   * DOM-free headless harness skips straight to play).
   * @param {'title'|'playing'} [returnTo='title']
   * @returns {boolean}
   */
  function beginColdOpen(returnTo = 'title') {
    if (state.coldOpenActive === true) return false;
    if (returnTo === 'title' && state.screen !== 'title') return false;
    state.coldOpenReturn = returnTo;
    state.coldOpen = createColdOpenState();
    state.coldOpenActive = true;
    coldOpenPointerHeld = false;
    coldOpenHeldKeys.clear();
    engine.pause('intro');
    if (returnTo === 'title') engine.resume('title');
    state.screen = 'intro';
    touchControls?.hide();
    audio.unlock();
    coldOpenOverlay?.open();
    return true;
  }

  /**
   * Finish (or skip) the cold open: close the skip button, release 'intro', and hand off to the
   * normal startPlaying() path (title -> playing) with the intro latch spent.
   * @param {boolean} [skipped=false]
   * @returns {boolean}
   */
  function finishColdOpen(skipped = false) {
    if (state.coldOpenActive !== true) return false;
    state.coldOpenActive = false;
    state.coldOpen = null;
    coldOpenPointerHeld = false;
    coldOpenHeldKeys.clear();
    state.introSeen = true;
    coldOpenOverlay?.close();
    engine.resume('intro');
    const back = state.coldOpenReturn;
    state.coldOpenReturn = 'title';
    if (back === 'playing') {
      state.screen = 'playing';
      if (touchMode.isTouch) touchControls?.show();
      state.swallowUsePress = true;
      return true;
    }
    if (state.screen === 'intro') state.screen = 'title';
    return startPlaying();
  }

  /**
   * Advance the cold open by `dt` seconds (the layer's draw clock calls this; QA/tests can call it
   * directly). Emits the diegetic cues on the stage edges: the watcher's whisper when the lantern
   * beat starts and the Beacon chime when the porch lamp catches.
   * @param {number} dt seconds
   * @param {boolean} holding
   * @returns {boolean} true when this step finished the cold open
   */
  function advanceColdOpen(dt, holding) {
    if (state.coldOpenActive !== true || state.coldOpen == null) return false;
    const result = coldOpenStep(state.coldOpen, { dt, holding: holding === true });
    state.coldOpen = result.state;
    if (result.events.includes('stage:watcher')) audio.cue('watcherWhisper');
    if (result.events.includes('lampLit')) audio.cue('beaconChime');
    if (result.finished === true) finishColdOpen(result.state.skipped === true);
    return result.finished === true;
  }

  /** Skip the cold open (Esc or the Skip button). */
  function skipColdOpen() {
    if (state.coldOpenActive !== true || state.coldOpen == null) return false;
    const result = coldOpenSkip(state.coldOpen);
    state.coldOpen = result.state;
    return finishColdOpen(true);
  }

  /** Drop an in-flight cold open without starting play (title return, load, New Game+). */
  function cancelColdOpen() {
    if (state.coldOpenActive !== true) return false;
    state.coldOpenActive = false;
    state.coldOpen = null;
    coldOpenPointerHeld = false;
    coldOpenHeldKeys.clear();
    state.coldOpenReturn = 'title';
    coldOpenOverlay?.close();
    engine.resume('intro');
    return true;
  }

  const coldOpenLayer = createColdOpenLayer({
    state,
    tick: (dt, holding) => advanceColdOpen(dt, holding),
    readHolding: () => coldOpenHolding(),
    reducedMotion: () => reducedMotion(),
  });

  /**
   * M17 (Q-195): cached auto-save probe for the title card's Continue button. Probed AT MOST ONCE
   * per title-screen visit (showTitle invalidates it) — an idle title screen never re-parses the
   * save every frame — and any missing/unreadable manager answers false.
   * @returns {boolean}
   */
  let titleSaveCache = null;
  function hasAutoSave() {
    if (titleSaveCache !== null) return titleSaveCache;
    try {
      const manager = session.saveManager;
      if (manager == null || typeof manager.load !== 'function') {
        titleSaveCache = false;
        return false;
      }
      manager.load('auto');
      titleSaveCache = true;
    } catch {
      titleSaveCache = false;
    }
    return titleSaveCache;
  }

  /**
   * Title-card "new game" entry: browser fresh runs open the M17 playable cold open once per
   * session (the Q-176 storybook stays on Pause -> Replay intro); headless runs (no document.body)
   * and returning sessions go straight to startPlaying().
   */
  function beginNewRun() {
    if (state.screen !== 'title') return false;
    const progression = session.state.progression;
    const freshRun = (progression?.beatIndex ?? 0) === 0
      && progression?.day1IntroDone !== true
      && progression?.starterChestClaimed !== true;
    if (state.introSeen !== true && freshRun) {
      state.introSeen = true;
      if (typeof document !== 'undefined' && document.body) {
        return beginColdOpen('title');
      }
      return startPlaying();
    }
    return startPlaying();
  }

  /**
   * M16 (Q-194): New Game+ — begin the next echo cycle from a won run (`gameWon`). Callable from
   * the epilogue credits (Drive Out / Take the Watch), the title card on a live won run (`N`) and
   * the pause menu row (shown only once won). Rolls the fresh run back through
   * `resetToFreshRun(nextCycle)` so every fresh-run invariant holds, closes any card still holding
   * a pause, lifts the title if we came from the title card, and writes the new cycle to the
   * `'auto'` slot immediately so Continue resumes the echo run across a reload.
   * @returns {boolean} true when the echo cycle began
   */
  function beginNewGamePlus() {
    const progression = session.state.progression;
    if (progression == null || progression.gameWon !== true) return false;
    if (state.sleeping || state.fadeTarget !== 0) return false;
    const wasTitle = state.screen === 'title';
    const next = nextEchoCycle(progression);
    // Close the cards that could hold a pause reason or sit over the fresh valley. The title card
    // pauses under 'title' (startPlaying lifts it below); the epilogue holds 'epilogue' here.
    // M16 review fix: the mine prompt joins the list and `introReturn` resets like showTitle/load.
    epilogueOverlay?.close();
    pauseOverlay?.close();
    introOverlay?.close();
    minePrompt?.close();
    introReturn = 'title';
    photoOverlay?.close();
    fieldGuideOverlay?.close();
    fieldNotesOverlay?.close();
    beaconVisionOverlay?.close();
    mapOverlay?.close();
    saveOverlay?.close();
    shopOverlay?.close();
    dialogueOverlay?.close();
    npcShopOverlay?.close();
    noticeBoardOverlay?.close();
    // M17 (Q-195): a New Game+ never inherits a cold open, pending Morning Report or night log.
    cancelColdOpen();
    coldOpenOverlay?.close();
    morningReportOverlay?.close();
    state.morningReportSeq = (state.morningReportSeq ?? 0) + 1;
    resetNightLog();
    resetToFreshRun(next);
    // An echo cycle skips the fresh-run storybook (resetToFreshRun already sets introSeen).
    state.introSeen = true;
    if (wasTitle) {
      // Lift the card through the normal seam so screen/mode/touch all land as a fresh start, then
      // put the echo line over startPlaying's generic day toast.
      startPlaying();
      toast(echoStartToast(next));
    } else if (state.screen !== 'playing') {
      // M16 review fix: a stale intro/epilogue screen (e.g. a scripted call while the storybook
      // closed underneath) still lands on the live play screen with the strip restored.
      state.screen = 'playing';
      if (touchMode.isTouch) touchControls?.show();
      state.swallowUsePress = true;
      engine.resume('intro');
      engine.resume('title');
      engine.resume('epilogue');
      engine.gameMode = GameEngine.GameMode.Playing;
      toast(echoStartToast(next));
    }
    // The new cycle is deliberate, so write it to the auto slot now (a KeyR fresh run never writes
    // here on its own): a reload or Continue resumes the echo cycle instead of the finished run.
    try {
      session.dispatch({ type: 'SAVE_GAME', slot: 'auto' });
    } catch {
      // A refused write leaves the live cycle running; the next sleep auto-save retries.
    }
    return true;
  }

  // M11 (Q-188): the Beacon relight vision card + Field Notes journal. Both are DOM-safe (null
  // headless), so a relight never pauses a headless run and Field Notes stays browser-only.
  const beaconVisionOverlay = createBeaconVisionOverlay({ engine });
  const readFieldNotes = () => buildFieldNotes({
    progression: session.state.progression,
    beacons: session.state.beacons,
    daysPlayed: session.state.daysPlayed,
    errands: session.state.errands,
    npcs: session.state.npcs,
    recipes: [...(player.craftingRecipes?.keys?.() ?? [])],
  });
  const fieldNotesOverlay = createFieldNotesOverlay({ engine, readNotes: readFieldNotes });
  // Q-191: the Field Guide monster codex (DOM-safe null headless; pauses under 'guide').
  const fieldGuideOverlay = createFieldGuideOverlay({ engine });
  // Q-193: Photo Mode / postcard card (snapshot of the live canvas + caption; pauses under 'photo').
  const readPostcard = () => postcardCaption({
    season: SEASON_DISPLAY[world.season] ?? cap(world.season ?? 'fall'),
    day: world.day,
    minute: world.clock,
    location: session.activeLocationKey === OVERWORLD_KEY
      ? 'The Valley'
      : (session.activeLocation?.name ?? 'The Valley'),
  });
  const photoOverlay = createPhotoOverlay({
    engine,
    readCaption: readPostcard,
    // M17 (Q-195): Save PNG now exports the BAKED postcard — cream frame, title, caption line and
    // site + seed footer composed onto an offscreen canvas (M15 shipped the raw game canvas only).
    capture: () => {
      const caption = readPostcard();
      const cycleNow = echoCycle(session.state.progression);
      return composePostcard({
        document: typeof document !== 'undefined' ? document : null,
        source: engine.canvas,
        caption,
        footerRight: `seed ${world.seed ?? 0}${cycleNow > 0 ? ` · Echo Cycle ${cycleNow}` : ''}`,
      });
    },
  });
  // M17 (Q-195): the Morning Report card — dawn tally + 4-panel Night Strip preview + Save PNG.
  // DOM-safe null headless, so the sleep callback never pauses under a test harness.
  const morningReportOverlay = createMorningReportOverlay({ engine });

  /** Q-193: open Photo Mode from the pause menu (card first, then close pause). */
  function openPhotoMode() {
    if (photoOverlay == null) return false;
    if (photoOverlay.isOpen()) {
      photoOverlay.close();
      return true;
    }
    if (!canOpenCodexCard()) return false;
    photoOverlay.open();
    pauseOverlay?.close();
    touchControls?.setEnabled(false);
    return true;
  }

  /** Q-193: K hotkey toggle from live play; refuses over pause, sleep, fade or another modal. */
  function togglePhotoMode() {
    if (photoOverlay == null) return false;
    if (photoOverlay.isOpen()) {
      photoOverlay.close();
      return true;
    }
    if (!canOpenCodexCard() || engine.paused) return false;
    return openPhotoMode();
  }

  /** Q-191: is a live-play guard satisfied for opening a codex/journal card? */
  function canOpenCodexCard() {
    return state.screen === 'playing' && !state.sleeping && state.fadeTarget === 0;
  }

  /** Q-191: open the Field Guide from the pause menu (opens the card first, then closes pause). */
  function openFieldGuide(tab = null) {
    if (fieldGuideOverlay == null) return false;
    if (fieldGuideOverlay.isOpen()) {
      fieldGuideOverlay.close();
      return true;
    }
    if (!canOpenCodexCard()) return false;
    fieldGuideOverlay.open(tab);
    pauseOverlay?.close();
    touchControls?.setEnabled(false);
    return true;
  }

  /** Q-191: L hotkey toggle from live play; refuses over pause, sleep, fade or another modal. */
  function toggleFieldGuide() {
    if (fieldGuideOverlay == null) return false;
    if (fieldGuideOverlay.isOpen()) {
      fieldGuideOverlay.close();
      return true;
    }
    if (!canOpenCodexCard() || engine.paused) return false;
    return openFieldGuide();
  }

  /** M11: is a Beacon afterglow (two-day town dialogue shift) active right now? */
  function beaconAfterglowActive() {
    const glow = state.beaconAfterglow;
    if (glow == null) return false;
    const elapsed = (session.state.daysPlayed ?? 1) - glow.day;
    return elapsed >= 0 && elapsed <= 2;
  }

  /** M12 (Q-189): how many of the three Beacons are lit (0..3) — drives the `beaconLit` pool. */
  function beaconsLitCount() {
    const b = session.state.beacons ?? {};
    return (b.homestead === true ? 1 : 0) + (b.woods === true ? 1 : 0) + (b.mine === true ? 1 : 0);
  }

  /** M12 (Q-189): is the farmer carrying any harvested produce? — drives the `harvest` pool. */
  function carryingHarvest() {
    if (player?.items == null) return false;
    return HARVEST_PRODUCE_IDS.some((id) => countStacks(player.items, id) > 0);
  }

  /**
   * M12 (Q-189): the shared situational context for townsfolk talk and locked-door knocks — the
   * M11 beacon fields plus the four new state-reactive inputs (Beacons lit, a Wailer last night,
   * rain, produce carried). M16 (Q-194): `remembers` is true only on an echo cycle for the one
   * townsperson who remembers the farmer (Marge), so her first conversation runs the `remembers`
   * pool instead of `firstMeeting`.
   */
  function socialContext(lockedDoor, npcId = null) {
    const echoes = echoesNow();
    return {
      lockedDoor,
      remembers: npcId != null && echoes.remembersNpc === npcId,
      nearBeacon: beaconNear(),
      afterBeacon: beaconAfterglowActive(),
      beaconsLit: beaconsLitCount(),
      wailerNight: state.wailerLastNight === true,
      raining: session.state.isRaining === true,
      carryingHarvest: carryingHarvest(),
    };
  }

  /** M11: open Field Notes from live play (N hotkey); refuses over a pause, sleep, fade or modal. */
  function toggleFieldNotes() {
    if (fieldNotesOverlay == null) return false;
    if (fieldNotesOverlay.isOpen()) {
      fieldNotesOverlay.close();
      return true;
    }
    if (state.screen !== 'playing' || state.sleeping || state.fadeTarget !== 0 || engine.paused) return false;
    return openFieldNotes();
  }

  /**
   * M11: open Field Notes — also called from the pause menu's Field Notes row. The notes overlay is
   * opened FIRST (acquiring the 'notes' pause hold) and the pause menu closed after (releasing
   * 'menu'), so the engine never ticks between the two cards.
   */
  function openFieldNotes() {
    if (fieldNotesOverlay == null) return false;
    if (fieldNotesOverlay.isOpen()) {
      fieldNotesOverlay.close();
      return true;
    }
    // M11 review fix: the same live-play guard as toggleFieldNotes/replayIntro, so a scripted or
    // stale call can never open the journal over the title card, a sleep fade or a transition.
    if (state.screen !== 'playing' || state.sleeping || state.fadeTarget !== 0) return false;
    fieldNotesOverlay.open();
    pauseOverlay?.close();
    return true;
  }

  /**
   * Q-179: the pause menu's "Replay intro" row — replays the Q-176 storybook over the live run
   * without rolling anything back. Order matters: `introOverlay.open()` acquires the 'intro' pause
   * hold FIRST, then `pauseOverlay.close()` releases 'menu', so the engine stays continuously
   * paused and never ticks a frame between the two cards. The strip hides under the storybook and
   * comes back in the intro's onDone. Answers whether the card opened.
   */
  function replayIntro() {
    if (introOverlay == null || state.screen !== 'playing') return false;
    if (state.sleeping || state.fadeTarget !== 0) return false;
    introReturn = 'playing';
    state.screen = 'intro';
    introOverlay.open();
    pauseOverlay?.close();
    touchControls?.hide();
    return true;
  }

  // -------------------------------------------------------------------------
  // Milestone 6 (Gate-1 Q1/Q3/Q7): the touch layer — the DOM control strip, the
  // pointer-coarse mode detector and the DOM pause menu. Created AFTER every
  // sub-modal overlay (the pause menu's key listener must fold after theirs) and
  // BEFORE the hotkey listener below (Escape/KeyP opens the menu).
  //
  // The named helpers are hoisted function declarations: the touch actions object,
  // the hotkey arms and the pause menu's deps all reference them, and every call
  // happens at runtime — long after the closure's consts are initialized. Headless:
  // each DOM factory answers `null` without a `document.body`, and every call site
  // optional-chains.
  // -------------------------------------------------------------------------

  /**
   * The hotbar slot selection — the ONE seam Digit1-8, the MouseWheel cycle and the
   * DOM strip's 44px slot taps all drive (Gate-1 Q4). The `usingTool` guard is the
   * source's `!player.UsingTool` gate (Game1.cs L13007): a swing in flight keeps its
   * hand. Answers whether the press landed (the digit arm consumes the press either
   * way; the strip just dims while the guard holds).
   */
  function selectHotbarSlot(index) {
    if (player.usingTool) return false;
    // `selectSlot` writes both halves — `player.tool` stays the slot name for the six
    // tool slots, `Farmer.currentTool` is what a swing actually runs (null for an item
    // slot, which the press branch uses instantly instead).
    const held = player.selectSlot(index);
    // The toast names what the slot holds: a tool slot reads {@link TOOLS} through
    // `player.tool` (guarded — a corrupt chip name falls back to the held tool's own
    // name), an item slot reads the item's own name.
    if (held == null) toast('That slot is empty.');
    else if (held instanceof Tool) toast(`Holding the ${TOOLS[player.tool]?.name ?? held.name}.`); // audit-ignore-instanceof: host-side slot dispatch on the ported Tool class — tool vs item naming, not cross-port coupling
    else toast(`Holding ${held.name}.`);
    return true;
  }

  /**
   * The touch Secondary Interact — Gate-1 Q1's verbatim ruling:
   * `tryInteract(null) || (loc === world && tryHarvest(null))`. The X/E arm's lookup
   * plus the press branch's harvest-first half, both aimed by facing (a null `aim`
   * routes `interactPixel`/`getToolLocation` to the facing offset — the same answer a
   * keyboard press gets with the pointer outside). The button never synthesizes a
   * KeyboardEvent; it calls this directly.
   */
  function interact() {
    if (player.usingTool) return;
    if (tryInteract(null)) return;
    // M19 (Q-197): the harvest pickup is the ACTIVE location's now (the unified Overworld field is
    // the real farm), so the touch primary / X / E picks crops wherever they grow.
    tryHarvest(null);
  }

  /** The lantern latch — the KeyF arm's body, verbatim. Answers whether it landed (headless: false). */
  function lanternToggle() {
    if (state.sleeping || state.fadeTarget !== 0) return true;
    const lantern = session.state.night?.lantern;
    if (!lantern) return false;
    const on = toggleLantern(lantern);
    toast(
      on
        ? lantern.fuel <= 0
          ? 'The lantern sputters — an empty stub of a light.'
          : 'Lantern lit.'
        : 'Lantern snuffed.',
    );
    return true;
  }

  /** The flask pour — the KeyO arm's body, verbatim. Answers whether it landed (headless: false). */
  function lanternOil() {
    if (state.sleeping || state.fadeTarget !== 0) return true;
    const lantern = session.state.night?.lantern;
    if (!lantern) return false;
    if (lantern.fuel >= LANTERN_MAX_FUEL) {
      toast('The lantern is already full.');
      return true;
    }
    if (countStacks(player.items, LANTERN_OIL.qualifiedItemId) <= 0) {
      toast('No lantern oil in the pack — the forge sells flasks (B).');
      return true;
    }
    consumeStacks(player.items, LANTERN_OIL.qualifiedItemId, 1);
    const result = refillLantern(lantern, OIL_REFILL);
    toast(`Lantern oil poured — +${Math.round(result.added)}% fuel.`);
    return true;
  }

  /**
   * The NPC counter browse — the KeyV polling arm's body (Gate-1 blocker 4: touch
   * players get a path to the townsfolk shops). `aim` is the work system's cursor
   * pixel or null (touch -> the facing tile); the `usingTool` gate matches the arm.
   */
  function browseShopNearby(aim) {
    if (player.usingTool) return;
    const loc = session.activeLocation ?? world;
    const browse = interactPixel(aim, loc);
    const npc = npcNearTile(loc, Math.trunc(browse.x / loc.tileSize), Math.trunc(browse.y / loc.tileSize));
    if (npc != null && npcShopOverlay != null) npcShopOverlay.open(npc.npcId);
    else toast('No one here will trade with you.');
  }

  /** Gideon's Forge — the KeyB arm's body. Answers whether it landed (headless: false). */
  function openForge() {
    if (state.sleeping || state.fadeTarget !== 0) return true;
    if (!shopOverlay) return false;
    shopOverlay.open();
    return true;
  }

  /** The Save/Load menu — the F5 arm's body (a button click carries no default to prevent). */
  function openSaveLoad() {
    if (state.sleeping || state.fadeTarget !== 0) return true;
    if (!saveOverlay) return false;
    saveOverlay.open();
    return true;
  }

  /** Torch craft — the KeyC arm's body: {@link tryCraft} behind the same `canMove` gate. */
  function craftTorch() {
    if (player.canMove) tryCraft();
  }

  /**
   * M18 (Q-196): the KeyI / Pause-row Lantern Sight toggle — the planning overlay that paints
   * night tile coverage, exact light radii, ember-lines, reflector beams and red raid lanes.
   * Live play only (refused mid-sleep, mid-fade or off the playing screen).
   * @returns {boolean} the new on/off state (false when refused)
   */
  function toggleLanternSight() {
    if (state.sleeping || state.fadeTarget !== 0 || state.screen !== 'playing') return false;
    state.lanternSight = state.lanternSight !== true;
    toast(state.lanternSight
      ? 'Lantern Sight on — light radii, dark pockets and raid lanes.'
      : 'Lantern Sight off.');
    return state.lanternSight;
  }

  /**
   * M18 (Q-196): the KeyJ / KeyU placement seam for the two light-network structures.
   *   - `brazier`: 6 Stone + 1 Wood; permanent `small` light, links with the nearest brazier within
   *     8 tiles to raise an ember-line (hard tier; halts Crawlers; linked pairs resist storm sputter).
   *   - `reflector`: 4 Stone + 1 Wood; permanent `small` post + narrow 10-tile beam along the
   *     player's facing. Pressing again on an existing post rotates it 90° for free.
   * A repeat press on an occupied brazier tile is a free no-op; missing materials toast the gap.
   * @param {'brazier'|'reflector'} kind
   * @returns {boolean} true when something was placed/rotated (or the tile was already occupied)
   */
  function placeNetworkLight(kind) {
    if (state.sleeping || state.fadeTarget !== 0 || state.screen !== 'playing') return false;
    if (kind !== 'brazier' && kind !== 'reflector') return false;
    const night = session.state.night;
    if (night?.lightRegistry == null) return false;
    const registry = night.lightRegistry;
    const key = session.activeLocationKey;
    const tile = player.getToolLocation(null, true);
    const x = Math.trunc(tile.x / player.tileSize);
    const y = Math.trunc(tile.y / player.tileSize);
    const existing = registry.lights.find((l) => l.placed === true && l.locationKey === key
      && l.kind === kind && l.x === x && l.y === y);
    if (existing != null) {
      if (kind === 'reflector') {
        existing.facing = nextReflectorFacing(existing.facing);
        toast(`Reflector post turned to face ${NETWORK_FACING_NAMES[normalizeFacing(existing.facing)]}.`);
      } else {
        toast('An ember brazier already burns here.');
      }
      return true;
    }
    const missing = missingNetworkMaterials(kind, (id) => countStacks(player.items, id));
    if (missing == null) return false;
    if (missing.length > 0) {
      const list = missing
        .map((m) => `${m.need - m.have}x ${DROP_CATALOG[m.itemId]?.name ?? m.itemId}`)
        .join(', ');
      toast(`${kind === 'brazier' ? 'An ember brazier' : 'A reflector post'} still wants ${list}.`);
      return true;
    }
    const cost = LIGHT_NETWORK.COSTS[kind];
    for (const [itemId, need] of Object.entries(cost)) consumeStacks(player.items, itemId, need);
    const placed = placeLight(registry, {
      locationKey: key, x, y, kind,
      ...(kind === 'reflector' ? { facing: normalizeFacing(player.facingDirection) } : {}),
    });
    if (placed == null) {
      // Defensive refund: the cost was consumed above, so a refused placement gives it back via
      // the same debris-item factory the drops use (full item shape: itemId/type/price).
      for (const [itemId, need] of Object.entries(cost)) {
        player.addItemToInventoryBool(createDebrisItem(itemId, need));
      }
      return false;
    }
    if (kind === 'reflector') {
      toast(`Reflector post planted — its beam faces ${NETWORK_FACING_NAMES[normalizeFacing(placed.facing)]}.`);
    } else {
      const linked = brazierLinkIds(lightsFor(registry, key)).includes(placed.id);
      toast(linked
        ? 'Ember brazier set — linked; its ember-line halts Crawlers and holds in storms.'
        : 'Ember brazier set — place another within 8 tiles to raise an ember-line.');
    }
    return true;
  }

  /**
   * The session-only mute — the F8 arm's body AND the strip's MUTE button. Gate-2 blocker 4:
   * BOTH labels flip here — the pause menu's row through its `setMuted`, the touch strip's
   * top-right button MUTE/SOUND through its own `setMuted`; the serializer never sees the flag
   * (v5 stays).
   */
  function toggleMute() {
    // Milestone 7: mute is a setting now — the change handler below is the ONLY place that talks to
    // the audio manager and the two mute labels, so the strip and the menu can never disagree.
    settings.set({ muted: !settings.get().muted });
  }

  /**
   * The DOM strip's hotbar read — the canvas row's read exactly (Gate-1 Q4): the six
   * tool slots carry their {@link TOOLS} chip colour, keyed by the slot's OWN name;
   * item slots carry letter + stack. A pure per-call snapshot — the dirty-signature
   * sync lives in the overlay, never a per-frame innerHTML.
   */
  const readHotbar = () => {
    const slots = player.items?.items ?? [];
    const out = [];
    for (let i = 0; i < 8; i++) {
      const slot = slots[i] ?? null;
      if (slot == null) {
        out.push(null);
        continue;
      }
      const toolChip = i < TOOL_ORDER.length ? TOOLS[TOOL_ORDER[i]] : null;
      if (slot instanceof Tool && toolChip != null) { // audit-ignore-instanceof: host-side hotbar snapshot on the ported Tool class — swatch vs item letter, not cross-port coupling
        out.push({ name: slot.name, stack: 1, color: toolChip.color });
      } else {
        out.push({ name: slot.name ?? '?', stack: slot.stack ?? 1 });
      }
    }
    return { slots: out, selected: player.currentToolIndex, usingTool: player.usingTool === true };
  };

  /** The lantern ring read — the persisted tank (`session.state.night.lantern`) + carried oil flasks. */
  const readLantern = () => {
    const lantern = session.state.night?.lantern;
    return {
      fuel: lantern?.fuel ?? 0,
      isOn: lantern?.isOn === true,
      oil: countStacks(player.items, LANTERN_OIL.qualifiedItemId),
    };
  };

  /**
   * Q-181: the facing world interactable, mirroring the tile-based branches of `tryInteract`
   * without mutating anything: an NPC beside the grab tile, the active location's own
   * `interactableAt` table (chest, door, bed, beacon, station, board, fallen tree, forage, every
   * inspect prop), the Farm's mine entrance tile when faced/stood on, the mine's ladder / shaft /
   * elevator / cart Buildings tiles and the F15 brazier, plus a placed Crafting/interactive chest.
   * Returns the interactable's kind string, or null when the facing tile is plain ground.
   */
  function facingInteraction(loc) {
    if (player.usingTool) return null;
    const pixel = interactPixel(null, loc);
    const tx = Math.floor(pixel.x / loc.tileSize);
    const ty = Math.floor(pixel.y / loc.tileSize);
    const info = typeof loc.interactableAt === 'function' ? loc.interactableAt(tx, ty) : null;
    // M20 (Q-198): a faced Harvest Table wins over the townsfolk gathered around it.
    if (info?.kind !== 'harvestTable' && npcNearTile(loc, tx, ty) != null) return 'npc';
    if (info != null) return String(info.kind ?? 'use');
    if (loc === world && world.mineEntranceTile) {
      const entrance = world.mineEntranceTile;
      const near = Math.abs(player.tilePoint.x - entrance.x) <= 1 && Math.abs(player.tilePoint.y - entrance.y) <= 1;
      const facingEntrance = tx === entrance.x && ty === entrance.y;
      const standingOn = player.tilePoint.x === entrance.x && player.tilePoint.y === entrance.y;
      if (near && (facingEntrance || standingOn)) return 'mine';
    }
    if (typeof loc.getTileIndexAt === 'function') {
      // F15 brazier (Beacon #3) is a light-spot read, not a Buildings tile.
      if (loc.mineLevel === FINALE_MINE_LEVEL && loc.ElevatorLightSpot != null
        && tx === loc.ElevatorLightSpot.x && ty === loc.ElevatorLightSpot.y) return 'beacon';
      const index = loc.getTileIndexAt(tx, ty, LAYER.BUILDINGS, MINE_TILE_SHEET_ID);
      if (index === MINE_TILES.ELEVATOR_UP || index === MINE_TILES.LADDER_UP_EXIT
        || index === MINE_TILES.LADDER_DOWN || index === MINE_TILES.SHAFT
        || index === MINE_TILES.COAL_CART) return 'mine';
    }
    if (typeof loc.getObjectAt === 'function') {
      const obj = loc.getObjectAt(tx, ty);
      if (obj && (obj.type === 'Crafting' || obj.type === 'interactive') && player.activeObject == null) return 'object';
    }
    return null;
  }

  /**
   * Q-180/Q-181: the smart primary's facing read — the pure `contextAction` fed the same facing
   * tile the canvas prompt and `tryHarvest` use. `state.promptText` comes from the tick's HUD scan;
   * `interactable` is Q-181's facing world-interactable kind (so a chest/door/station/mine tile
   * turns the primary into an interact press even when no prompt text is drawn); a ready crop is
   * only checked on the farm world (tryHarvest's own read, optional-chained because most tiles hold
   * no terrain feature and `getTerrainFeatureAt` can answer null, a Tree or Grass); the tool id is
   * only set when the selected slot actually holds that gear (the fresh-run empty hand stays plain
   * USE); `combat` is a live monster within 2 tiles, which only matters while the sword is in hand
   * (see contextAction). Cheap and called once per tick by the strip's sync.
   */
  const readAction = () => {
    const loc = session.activeLocation ?? world;
    let readyToHarvest = false;
    // M19 (Q-197): the ready-crop read follows the ACTIVE location (Overworld field, Farm fallback),
    // matching tryHarvest so the smart primary shows HARVEST wherever a crop is ripe.
    if (loc != null && typeof loc.getTerrainFeatureAt === 'function') {
      const facing = player.getToolLocation(null, true);
      const ts = loc.tileSize ?? SIM_TILE;
      // Math.floor (not trunc): a facing pixel off the left/top edge must land on tile -1, not 0.
      const tx = Math.floor(facing.x / ts);
      const ty = Math.floor(facing.y / ts);
      const feature = loc.getTerrainFeatureAt(tx, ty);
      readyToHarvest = feature?.readyForHarvest?.() === true;
    }
    const index = player.currentToolIndex;
    const handSlot = player.items?.items?.[index] ?? null;
    let toolId = null;
    if (handSlot != null && index >= 0 && index < TOOL_ORDER.length) {
      const isTool = handSlot instanceof Tool; // audit-ignore-instanceof: host-side context read on the ported Tool class — mirrors readHotbar's chip dispatch
      // Slots 0/1/3/4/5 hold Tool objects; slot 2 holds a seed stack (an Item used through Space).
      // Only an actual seed stack paints SOW — a torch or drop parked in slot 2 stays plain USE.
      if (index === 2) {
        if (!isTool && /\bseeds\b/i.test(String(handSlot.name ?? ''))) toolId = 'seeds';
      } else if (isTool) {
        toolId = TOOL_ORDER[index];
      }
    }
    const nearest = nearestLiveMonster(loc);
    const combat = nearest != null && nearest.tiles <= 2;
    const interactable = facingInteraction(loc);
    return contextAction({ promptText: state.promptText, readyToHarvest, toolId, interactable, combat });
  };

  // The strip is created BEFORE the mode detector on purpose: `applyTouchMode` — the boot
  // application below AND every transition callback — reaches `touchControls`, so the strip
  // must exist when the detector runs. (The detector itself never calls back at construction:
  // `createTouchMode`'s contract fires `onModeChange` only on TRANSITIONS.)
  const touchControls = createTouchControls({
    touchInput,
    actions: {
      // Hotkey-shaped buttons call the named shell helpers directly (Gate-1 Q1: never
      // synthesize a KeyboardEvent — the raw listener's swallow semantics are the
      // keyboard's own, and a synthetic event would skip them).
      selectSlot: (index) => selectHotbarSlot(index),
      interact: () => interact(),
      lanternToggle: () => lanternToggle(),
      lanternOil: () => lanternOil(),
      // M14 (Q-190): double-tap the joystick zone to dodge-step (costs stamina).
      dodge: () => tryDodge(),
      pause: () => pauseOverlay?.open(),
      save: () => openSaveLoad(),
      craft: () => craftTorch(),
      muteToggle: () => toggleMute(),
      // Milestone 9: the top row's MAP button toggles the road-map overlay.
      map: () => toggleMap(),
      // Milestone 7 pinch seam: the strip owns the gesture, the shell owns the scale.
      pinchStart: () => {
        pinchScale = engine.view.scale || 1;
      },
      pinchTo: (ratio) => {
        if (!Number.isFinite(ratio) || ratio <= 0) return;
        // Milestone 8: the pinch is anchored to the gesture's start scale and bounded by the same
        // viewport-relative zoom-out floor the keys obey (cannot widen past 1/0.65 of the default).
        const floorK = zoomFloorFor(viewPolicyInput());
        pinchOverrideK = clamp(pinchScale * ratio, floorK, K_MAX);
        applyViewPolicy();
      },
      pinchEnd: () => {
        const finalK = pinchOverrideK;
        pinchOverrideK = null;
        // Gate-2 blocker 2: only a gesture that actually changed the scale is persisted; a jittery
        // two-finger touch restores the policy's own framing instead of opting the player out of
        // 'auto' with no touch control to undo it.
        if (finalK != null && shouldPersistPinch(pinchScale, finalK)) settings.set({ zoom: finalK });
        else applyViewPolicy();
      },
    },
    readHotbar,
    readLantern,
    readAction,
  });

  /**
   * The shell half of the mode flip (Gate-1 Q7): `data-input="touch"` hides the
   * keyboard-chrome footer (index.html's rule), which changes the window metrics —
   * hence the immediate `resize()` + viewport re-sync. The strip shows only over the
   * live farm; the title card owns the screen until `startPlaying`. Runs at boot from
   * the explicit application after `touchMode.attach()` (the detector's contract: no
   * callback at construction) and on every transition, so it may run while the engine
   * is paused under `'title'` — `syncViewport` keeps the culled ground honest through
   * the pause the same way the zoom keys do.
   */
  function applyTouchMode(mode) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const touch = mode === 'touch';
    document.documentElement.dataset.input = touch ? 'touch' : 'fine';
    if (touchControls != null) {
      // M17 review fix: the strip belongs to live play only — never over the title card, the
      // playable cold open or the storybook intro (both use screen 'intro').
      if (touch && state.screen === 'playing') touchControls.show();
      else touchControls.hide();
    }
    engine.resize();
    syncViewport(engine);
    // Milestone 7: a mode flip is also a field-of-view decision — the touch budgets show fewer,
    // larger tiles than the desktop ones — so the policy re-resolves the scale right here.
    applyViewPolicy();
  }

  const touchMode = createTouchMode({ onModeChange: applyTouchMode });
  touchMode.attach();
  // touchMode's contract: `onModeChange` fires only on TRANSITIONS, never at boot — the shell
  // applies the boot decision itself. Without this line a true coarse-pointer phone boots with
  // `data-input` unset (the keyboard footer stands, the grid keeps its row) until the first
  // pointerdown flips the mode. Found live in M6 browser verification.
  applyTouchMode(touchMode.mode);

  // Milestone 6 (Gate-1 Q3): the DOM pause menu — created after every sub-modal
  // listener (its own Escape listener must fold after theirs: while the menu is up it
  // swallows everything, so the hotkey fold never sees keys behind it) and before the
  // hotkey listener below. `engine.pause('menu')` is the menu's own hold; the strip's
  // Mute/SAVE/CRAFT rows run the same named helpers the hotkeys drive.
  const pauseOverlay = createPauseOverlay({
    engine,
    onSaveLoad: () => openSaveLoad(),
    onCraftTorch: () => craftTorch(),
    onMuteToggle: () => toggleMute(),
    onReplayIntro: () => replayIntro(),
    onPhotoMode: () => openPhotoMode(),
    // M18 (Q-196): touch path to the Lantern Sight overlay — close the menu, then flip the sight.
    onLanternSight: () => { pauseOverlay?.close(); toggleLanternSight(); },
    lanternSightLabel: () => (state.lanternSight === true ? 'Lantern Sight: on' : 'Lantern Sight: off'),
    onFieldGuide: () => openFieldGuide(),
    onFieldNotes: () => openFieldNotes(),
    // M16 (Q-194): New Game+ row — hidden until the live run is won (gameWon), labelled with the
    // cycle it will begin (nextEchoCycle). Clicking it rolls straight into beginNewGamePlus().
    onNewGamePlus: () => beginNewGamePlus(),
    canNewGamePlus: () => session.state.progression?.gameWon === true,
    newGamePlusLabel: () => `New Game+ · Echo Cycle ${nextEchoCycle(session.state.progression)}`,
    onTitle: () => showTitle(),
    settings,
  });

  // ---------------------------------------------------------------------------
  // Milestone 7: the field of view and the settings wiring
  // ---------------------------------------------------------------------------

  /**
   * Reduced motion is `auto` (follow the OS) or an explicit player choice. Read live rather than
   * cached so a toggle applies on the next frame without a restart; the MediaQueryList itself is
   * cached once (Gate-2 nit) because this is read from the 60 fps effects system.
   * @returns {boolean}
   */
  let reducedMotionQuery = null;
  const reducedMotion = () => {
    const v = settings.get().reduceMotion;
    if (v === true) return true;
    if (v === false) return false;
    if (reducedMotionQuery == null && typeof matchMedia === 'function') {
      reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    }
    return reducedMotionQuery?.matches === true;
  };

  /**
   * The ONE place the shell decides how much world is visible. Resolves the device's tile budget
   * (or the stored user zoom), pushes it through the engine's existing zoom seam, and re-syncs the
   * culled viewport so a scale change lands in the same frame it was requested.
   * @returns {{ k: number, auto: boolean, limitedBy: string, clamped: boolean }}
   */
  function applyViewPolicy() {
    const view = engine.view;
    const plan = computeZoomPlan({
      cssWidth: view.cssWidth || 1,
      cssHeight: view.cssHeight || 1,
      deviceClass: touchMode.isTouch ? 'touch' : 'fine',
      userK: pinchOverrideK ?? settings.get().zoom,
    });
    if (applyingView) return plan;
    applyingView = true;
    try {
      if (Math.abs((view.scale || 0) - plan.k) > 0.001) {
        view.setZoom(plan.k);
        engine.resize();
      }
      syncViewport(engine);
    } finally {
      applyingView = false;
    }
    return plan;
  }

  /** The device class + viewport shape the zoom policy resolves against right now. */
  const viewPolicyInput = () => ({
    cssWidth: engine.view.cssWidth || 1,
    cssHeight: engine.view.cssHeight || 1,
    deviceClass: touchMode.isTouch ? 'touch' : 'fine',
  });

  // The auto scale for this device right now — the caption's "default view" reference.
  const autoScale = () => autoScaleFor(viewPolicyInput());

  // A window resize changes the available CSS pixels, so the field of view re-resolves; the
  // re-entrancy guard keeps `setZoom`'s own resize from looping.
  engine.on('resize', () => {
    if (!applyingView) applyViewPolicy();
  });

  /**
   * The settings seam: EVERY consumer of a setting is wired here, and only here. The pause menu,
   * the touch strip and the hotkeys all write through `settings.set`, so the labels and the audio
   * graph cannot drift from the stored values.
   */
  settings.onChange((s, changed) => {
    if ('muted' in changed) {
      audio.setMuted(s.muted);
      pauseOverlay?.setMuted(s.muted);
      touchControls?.setMuted(s.muted);
      toast(s.muted ? 'Muted.' : 'Sound on.');
    }
    if ('volume' in changed) audio.setVolume(s.volume);
    if ('zoom' in changed) applyViewPolicy();
    // textScale needs no seam: the HUD and the title card read it every frame. reduceMotion is
    // read live by the effects system the same way.
  });
  audio.setMuted(settings.get().muted);
  audio.setVolume(settings.get().volume);
  // Gate-2 blocker 1: mute is persisted now, so a reload while muted must also put the strip's
  // MUTE/SOUND button (and the pause menu's row) into the stored state — the audio graph alone
  // is not the source of truth for the labels any more.
  touchControls?.setMuted(settings.get().muted);
  pauseOverlay?.setMuted(settings.get().muted);

  // The boot application (idempotent: the epsilon in `applyViewPolicy` makes a second call free).
  applyViewPolicy();

  // The touch drain system — order -10, BEFORE world@10 and work@15: the arrival-ordered
  // queue drains into exactly-one-tick edges before the farmer polls directions through
  // the merged view and before the work system folds the tool button (Gate-1 Q1). A
  // tap (down+up inside one tick) yields BOTH edges here, so a single thumb tap swings
  // once; a hold charges through `isKeyDown('Space')` in the work system's `held` read.
  engine.addSystem(
    {
      id: 'touch',
      update() {
        touchControls?.step();
        pruneWarpSwallow();
      },
    },
    -10,
  );

  // Any pause drops the thumb state AND dims the strip: every overlay — the pause menu,
  // a dialogue, a shop counter, the save menu, a prompt, the epilogue — holds the engine
  // paused, so the strip stops answering pointers behind all of them. `setEnabled(false)`
  // clears the sticks (mirrors `InputManager.clearAllStates`) and sets
  // `pointer-events: none` on every control, so nothing keeps walking — or tapping —
  // behind a card. Blur and visibilitychange self-wire inside the overlay; the engine
  // pause is the one seam the shell wires.
  engine.on('pause', (event) => {
    // M14 (Q-190): a hitstop is a 42-78 ms simulation freeze inside a live swing, not a modal —
    // keep the touch strip live so its held stick is never cleared mid-fight (and never dims).
    if (event?.reason === 'hitstop') return;
    touchControls?.setEnabled(false);
  });

  // The re-enable seam: ANY resume that leaves the engine running restores the strip.
  // The dialogue card is the one overlay whose root is `pointerEvents: 'none'` — the
  // shell dims it explicitly at both open sites too (the TouchControls contract's MUST),
  // and every close path (its own key listener, the title's close list, SNAPSHOT_IMPORTED)
  // resumes the engine, so this listener is the single place all of them fold through.
  engine.on('resume', () => {
    if (!engine.paused) touchControls?.setEnabled(true);
  });

  /**
   * M17 (Q-195): which live title-menu button (PLAY / CONTINUE / NEW GAME+) a pointer event hit,
   * using the same pure layout the title layer draws with (in the layer's scaled CSS-pixel space).
   * @param {object} event pointer event
   * @returns {'play'|'continue'|'ngplus'|null}
   */
  function titleButtonAtPointer(event) {
    const view = engine.view;
    const rect = typeof engine.canvas?.getBoundingClientRect === 'function'
      ? engine.canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: view.cssWidth || 1, height: view.cssHeight || 1 };
    const cssW = Number(view.cssWidth) > 0 ? view.cssWidth : (Number(rect?.width) || 1);
    const cssH = Number(view.cssHeight) > 0 ? view.cssHeight : (Number(rect?.height) || 1);
    const rectW = Number(rect?.width) > 0 ? rect.width : cssW;
    const rectH = Number(rect?.height) > 0 ? rect.height : cssH;
    const localX = ((Number(event?.clientX) || 0) - (Number(rect?.left) || 0)) * (cssW / rectW);
    const localY = ((Number(event?.clientY) || 0) - (Number(rect?.top) || 0)) * (cssH / rectH);
    const s = Math.max(1, Number(settings.get().textScale) || 1);
    const layout = titleMenuLayout({
      width: cssW / s,
      height: cssH / s,
      touch: touchMode.isTouch === true,
      won: session.state.progression?.gameWon === true,
      hasSave: hasAutoSave(),
    });
    return titleMenuHit(layout, localX / s, localY / s);
  }

  if (engine.canvas && typeof engine.canvas.addEventListener === 'function') {
    // `pointerdown`, not `click`: the click event arrives after the pointerup, which the engine has
    // already turned into a tool release, so waiting for it would start the game one frame late and
    // leave the release half of the press to confuse the first swing. Only the primary button starts it —
    // a right-click is a cancel everywhere else in this project, and should not mean "new game".
    engine.canvas.addEventListener('pointerdown', (event) => {
      const primary = (event.button ?? 0) === 0;
      // M17 (Q-195): during the cold open the canvas is the hold surface (hold to walk / sweep /
      // light); touch players get the same hold by pressing anywhere on the scene.
      if (state.coldOpenActive === true) {
        if (primary) {
          coldOpenPointerHeld = true;
          event.preventDefault?.();
        }
        return;
      }
      if (state.screen !== 'title') return;
      // Milestone 6 (Gate-1 Q7): the title card's click unlocks audio too — not only the key path.
      audio.unlock();
      if (!primary) return;
      // Q-184: if this tap opens the fresh-run intro card, its trailing click must not hit a
      // button the card just put under the finger (Next / Skip).
      armOpeningClickGuard();
      const hit = titleButtonAtPointer(event);
      if (hit === 'continue') {
        continueFromTitle();
        return;
      }
      if (hit === 'ngplus') {
        if (session.state.progression?.gameWon === true) beginNewGamePlus();
        return;
      }
      beginNewRun();
    });
    // Releasing / cancelling / leaving the canvas ends the cold-open hold.
    const releaseColdOpenHold = () => { coldOpenPointerHeld = false; };
    engine.canvas.addEventListener('pointerup', releaseColdOpenHold);
    engine.canvas.addEventListener('pointercancel', releaseColdOpenHold);
    engine.canvas.addEventListener('pointerleave', releaseColdOpenHold);
  }

  /**
   * Milestone 2: the shared warp dispatch. The step-on warp table, `tryInteract`'s door branch and
   * the highway loop's fade schedule all run the same atomic `WARP_LOCATION`, so the curfew gate
   * (commands.js) answers all three identically: a town interior locked after 18:00 refuses — no
   * move, no switch, no `WARPED` — emits `WARP_REFUSED` (the listener toasts, once per door per
   * visit) and answers `false`. The serializer's load-time re-dispatch is the one caller that
   * bypasses the gate (`bypassCurfew: true` — a save taken at midnight must still load); this
   * helper never does, so a loaded farmer re-lands exactly where the save put him.
   *
   * @param {{ key: string, x: number, y: number, facing?: number }} spec the warp's landing
   * @returns {boolean} true when the warp ran; false when the curfew refused it
   */
  function dispatchWarp(spec) {
    return session.dispatch({ type: 'WARP_LOCATION', key: spec.key, x: spec.x, y: spec.y, facing: spec.facing });
  }

  /**
   * Milestone 2: whether a location is a cave — dark at every hour, the reason a lantern matters
   * underground at noon. The Mine lobby and every generated shaft (`UndergroundMine\d+`) are dark;
   * the farm, the town interiors and the outdoor zones are not (the zones go dark on the clock, not
   * on the key). The light layer reads this to floor the darkness, and the HUD badge passes it to
   * `getSafetyState` as `dark`.
   * @param {string} key the location key
   * @returns {boolean}
   */
  function isDarkLocation(key) {
    return key === 'Mine' || /^UndergroundMine\d+$/.test(key);
  }

  /**
   * Milestone 6 (Gate-1 Q6): the tile distance to the nearest LIVE Hollowed in `loc` — the cricket
   * ambient's silence input. Live means `isMonster`, archetype `hollowed` and health above zero; the
   * scan naturally includes the Night-1 rail watcher (scripted and dormant — excluded from the AI
   * feed, but a Hollowed standing near the porch is exactly what the hush is for). Euclidean tile
   * distance from the farmer's tile point; null when nothing live stands in the location.
   * @param {object} loc the active location
   * @returns {number|null}
   */
  function nearestLiveHollowedTiles(loc) {
    let best = null;
    for (const c of loc.characters) {
      if (c.isMonster !== true || c.archetype !== 'hollowed' || !(c.health > 0)) continue;
      const d = Math.hypot(c.tilePoint.x - player.tilePoint.x, c.tilePoint.y - player.tilePoint.y);
      if (best === null || d < best) best = d;
    }
    return best;
  }

  /** Q-174: nearest live monster (any archetype) in the active location, for the soundtrack threat layer. */
  function nearestLiveMonster(loc) {
    let best = null;
    for (const c of loc.characters ?? []) {
      if (c.isMonster !== true || !(c.health > 0)) continue;
      // M19 (Q-197): a disguised Scarecrow Mimic is just a scarecrow — it must not raise the
      // soundtrack threat layer or flip the touch primary to SWING before its tell ever shows.
      if (c.archetype === 'scarecrowMimic' && c.disguised === true) continue;
      const d = Math.hypot(c.tilePoint.x - player.tilePoint.x, c.tilePoint.y - player.tilePoint.y);
      if (best === null || d < best.tiles) best = { tiles: d, archetype: c.archetype ?? null };
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Milestone 4: the monster seams — the AI tick feed, the sword combat driver and the
  // outdoor night raid.
  //
  // The sim owns every monster decision (the archetypes in `js/characters/`, the tick loop in
  // `js/monsters/monsterAI.js`, the swing sweep in `js/combat/combatResolver.js`); the shell owns
  // only the three seams below: feed the tick the world context it needs, wrap the held sword's
  // press path so the resolver is the SINGLE combat driver (Q-152), and spawn the night raid on
  // the phase edge. Nothing here decides a hit, a snuff or a blight — the headless layers do,
  // and the shell only paints the answer.
  // -------------------------------------------------------------------------

  /** The kill-burst palette per archetype, read by the sword wrapper's feedback arm. */
  const KILL_BURST_COLORS = Object.freeze({
    blightCrawler: COLORS.crawlerBody,
    wispLure: COLORS.wispGlow,
    hollowed: COLORS.hollowedEye,
    deepDweller: COLORS.dwellerBody,
    wailer: COLORS.wailerBody,
    scarecrowMimic: '#d9b552', // M19 (Q-197): straw burst
  });

  /**
   * M4 (Q-152): make the resolver the single combat driver for one sword instance. The ported
   * `MeleeWeapon.doDamage` ends in its own `location.damageMonster` call; the demo replaces that
   * arm wholesale — the wrapper replicates the bookkeeping `doDamage` does BEFORE the sweep
   * (L673-687: `isOnSpecial`, the non-club `doFunction` beat, `lastUser`, `mostRecentArea` — the
   * area `GameLocation.hitWithWeapon` reads for animals, L1942) and then delegates the sweep to
   * {@link resolveMonsterSwing}, which drives the same `damageMonster` through the hit context
   * (`isWarded` for the Hollowed's gate, `onHit` for the per-hit report) and rolls the M4 loot.
   * The original `damageMonster` call must NOT also run: the wrapper REPLACES the arm, so a swing
   * lands once, from the resolver, and never double-lands.
   *
   * Idempotent per instance (`_m4Wired`): every press re-checks, a sword is wrapped once, and the
   * Chunk-5 forge swap mints a NEW instance — which simply gets wrapped on its next press.
   *
   * @param {object} weapon the held sword (`toolType === 'MeleeWeapon'`)
   */
  function wireSwordDriver(weapon) {
    if (weapon._m4Wired === true) return;
    weapon._m4Wired = true;
    weapon.doDamage = (location, x, y, facingDirection, power, who) => {
      // The bookkeeping the ported `doDamage` does before its sweep (L673-687), verbatim.
      weapon.isOnSpecial = false; // L673
      if (weapon.type !== WEAPON_TYPE.club) {
        weapon.doFunction(location, x, y, power, who); // L674-676: `base.DoFunction`
      }
      weapon.lastUser = who; // L677
      // M14 (Q-190): the tier's rhythm drives the reach (resolver reachScale) and the drawn arc.
      const rhythm = weaponRhythmFor(weapon);
      // The sweep: the resolver's, with the warded flag, the hit collector and the rhythm's reach.
      // The drops shed through the location's `spawnObjectDebris` (every registered location has it).
      const report = resolveMonsterSwing(location, weapon, who, { x, y, facingDirection, reachScale: rhythm.reach });
      weapon.mostRecentArea = report.area; // L687 — `hitWithWeapon` reads it
      // Milestone 6 (Gate-1 Q2): the slash sounds on EVERY swing — hit or miss — so the cue rides
      // the resolver call itself; the swords publish no `toolActionResult`, so the work system's
      // impact dispatch never sees them and this is the one slash point.
      audio.cue('slash');
      // M14 (Q-190): the swing's game-feel feedback — hitstop, screen punch, flash, haptic, arc
      // and per-hit impact bursts. The pure helper turns the resolver report into numbers; the
      // shell only paints/plays them (no monster state changes here).
      const feedback = swingFeedbackFor(report, rhythm);
      state.swingFx = {
        ms: rhythm.swingMs,
        totalMs: rhythm.swingMs,
        dir: facingDirection,
        rhythmId: rhythm.id,
        arc: rhythm.arc,
        span: rhythm.arcSpan,
        reach: rhythm.reach,
        color: rhythm.color,
        kind: feedback.kind,
      };
      if (feedback.hitstopMs > 0) triggerHitstop(feedback.hitstopMs);
      camera.shake = Math.max(camera.shake, feedback.shake);
      state.hitFlash = Math.max(state.hitFlash, feedback.flash);
      haptic(feedback.haptic);
      const burstTileSize = location.tileSize ?? 64;
      for (const hit of report.hits) {
        const monster = hit.monster;
        if (monster == null || monster.position == null) continue;
        const logical = camera.worldToLogical(
          monster.position.x + burstTileSize / 2,
          monster.position.y + burstTileSize / 2,
        );
        const color = KILL_BURST_COLORS[monster.archetype] ?? COLORS.rockHi;
        if (hit.killed) {
          monster.wailing = false;
          monster.wailPulse = 0;
          particles.burst(logical.x, logical.y, color, feedback.impactCount, feedback.impactSpeed);
          particles.burst(logical.x, logical.y, '#fff4d8', 4, 34);
        } else if ((hit.dealt ?? 0) > 0) {
          particles.burst(logical.x, logical.y, color, feedback.impactCount, feedback.impactSpeed);
          particles.burst(logical.x, logical.y, '#fff1cf', 3, 30);
        } else if (hit.resisted) {
          particles.burst(logical.x, logical.y, '#d6dde8', 4, 26);
        }
      }
      if (report.killed.some((m) => m.archetype === 'hollowed')) {
        toast('The Hollowed falls — the warded blade was the only key.');
      }
      // M17 (Q-195): count outdoor raid monsters turned back/put down for the Morning Report.
      noteKilledMonsters(report.killed);
      // Milestone 5: Beacon #3's guardian gate. The finale chamber is the one floor whose monsters
      // are exactly FINALE_MONSTER_PLAN (the band plan is fixed there and the GreenSlime seam is
      // silenced), so every kill on F15 is a guardian kill. Tag each distinct monster down and,
      // once all three are — the persisted flag the brazier's in-person relight checks — flip it.
      if (location.mineLevel === FINALE_MINE_LEVEL && report.killed.length > 0 && session.state.progression) {
        for (const monster of report.killed) {
          if (monster._finaleGuardianDown !== true) {
            monster._finaleGuardianDown = true;
            state.f15GuardiansDown += 1;
          }
        }
        if (state.f15GuardiansDown >= FINALE_MONSTER_PLAN.length && session.state.progression.mineGuardiansCleared !== true) {
          session.state.progression.mineGuardiansCleared = true;
          toast('The chamber guardians are down — the brazier will answer your flame.');
        }
      }
      // Milestone 5 (Q-6): a swing at the watcher melts it — the hit log carries the resisted
      // arm too (dealt 0, stunned/knockedBack), so `hits` is the scan, not `killed` alone.
      if (state.railWatcher != null && report.hits.some((hit) => hit.monster === state.railWatcher)) {
        meltRailWatcher();
      }
      if (report.dealt === 0 && report.resisted.length > 0 && state.resistToastCd <= 0) {
        toast('Your blade glances off — only a Warded sword can end the Hollowed.');
        state.resistToastCd = 4;
      }
    };
  }

  /**
   * M16 (Q-194) / KeyR: the shared fresh-run rollback. `cycle = 0` is the ordinary KeyR reset
   * ("Fresh farm, same seed."); a positive echo cycle is a New Game+ ("The Valley Remembers") —
   * the same rollback plus the valley's echoes, all derived from that single number: Beacon #1
   * at the Homestead starts lit (world topology + static light applied), the progression carries
   * `cycle`, and the toast names the extra Wailers, Marge's memory and the thicker fog nights.
   * Everything else (empty purse at 50g, bare farm, dark woods/mine Beacons, closed highway,
   * fresh clock, re-armed bells, reset bags/transients) is identical for both paths.
   * @param {number} [cycle=0] 0 = ordinary fresh run; 1.. = echo cycle (New Game+)
   */
  function resetToFreshRun(cycle = 0) {
    const echo = echoesFor(cycle);
    // The farmer's own reset comes FIRST: neither `WARP_LOCATION` nor `ADVANCE_DAY` touches the
    // player state — `warpFarmer` only moves the character map, tile and facing, and the
    // stamina/exhaustion recovery lives in `beginSleep`. KeyR is a raw hotkey that can fire
    // mid-swing, so without this an exhausted farmer would start Day 1 with 0 stamina, an
    // in-flight `toolSwing` frozen (the dead state `Farmer.forceCanMove`, L7128-7143, exists to
    // recover from), and the prior can/inventory on a freshly regenerated farm. `Player.reset`
    // (Player.js L77-117) is that recovery: it clears the swing, refills stamina and health, tops the can and
    // re-selects the hoe. It re-centres the spawn too, but the warp below is what re-members him
    // after the rollover detaches him.
    // Phase 14: a fresh run also forgets the forge and the skills. `ADVANCE_DAY` below ticks
    // `farmer.dayupdate` (Game1.cs L7915), so a queued tool would count down on the reset day
    // and finish on Day 1 of a run that never bought it; the XP/levels and the upgraded
    // hotbar would carry into the new run as well. Clear them here, before the rollover —
    // the stone-tier gear restock is the shape `Player` boots with (`Player#restockStartGear`),
    // and the `player.reset()` below re-selects the hoe off it.
    player.toolBeingUpgraded = null;
    player.daysLeftForToolUpgrade = 0;
    player.experiencePoints = [0, 0, 0, 0, 0, 0]; // Farmer.cs L211
    player.farmingLevel = 0;
    player.fishingLevel = 0;
    player.foragingLevel = 0;
    player.miningLevel = 0;
    player.combatLevel = 0;
    player.luckLevel = 0;
    player.newLevels = []; // Farmer.cs L203
    // Milestone 5: a fresh run starts EMPTY-HANDED — the five starter tools and the seed
    // stacks are the porch chest's beat-2 loot (`grantStarterChestGear`), not birthright.
    // `stripStartGear` nulls every slot (tools, seeds, backpack alike) and parks the hand on
    // the empty hoe slot; `player.reset()` below still re-centres, refills and clears the
    // swing, and its hoe selection lands on the (now empty) slot 0 — null-safe by contract.
    player.stripStartGear();
    player.reset();
    // The session reset goes through the commands, not around them: `world.day = 1` alone used to
    // leave `session.state.day` at the rolled value (the next ADVANCE_DAY jumped the farm's day
    // straight back up) and left the mine cache, the shaft locations and the farmer's
    // character-map membership pointing wherever the last warp put them. One dispatch rolls the
    // farm back to Day 1 the way `clearActiveMines` does (MineShaft.cs L4758-4765): cache and
    // every `UndergroundMine*` location go, the farmer detaches from the deleted shaft, and the
    // active key clears — then the warp home below re-members him on the fresh farm.
    session.dispatch({ type: 'ADVANCE_DAY' });
    // M16 review fix: ADVANCE_DAY clears the shaft cache but not the class-level mine statics —
    // reset them with the serializer's own helper so a New Game+ cycle never inherits the finished
    // run's looted chests/carts/elevators, crafted stairs or mushroom-level marks (and the immediate
    // NG+ auto-save never bakes them into the new cycle).
    MineShaft.resetStaticState();
    // Phase 14 + Milestone 3: the rollover above moved the calendar and the weather with it, so a
    // fresh run goes back to the boot state — Autumn (Fall) 1, Year 1, one day played, the day-one
    // sun forecast, no flags raised. `totalDays = 56` is Fall 1 Y1 — two 28-day seasons past Spring
    // 1 Y1 (WorldDate.js L177-186) — the same date the session was constructed with.
    const w = session.state;
    w.date.totalDays = 56;
    w.daysPlayed = 1;
    w.day = 1;
    w.weatherForTomorrow = 'Sun';
    w.wasRainingYesterday = false;
    for (const flag of ['isRaining', 'isSnowing', 'isLightning', 'isDebrisWeather', 'isGreenRain']) {
      w[flag] = false;
      w.defaultWeather[flag] = false;
    }
    w.defaultWeather.weather = 'Sun';
    w.defaultWeather.weatherForTomorrow = 'Sun';
    w.defaultWeather.monthlyNonRainyDayCount = 0;
    // Mirror the boot weather and season onto every registered location — the ADVANCE_DAY mirror
    // (commands.js), run backwards to day one. The boot season is Autumn (Milestone 3), so the
    // mirror lands on 'fall'; `world.generate()` below sows the turnip plot against it.
    for (const loc of session.locations.values()) {
      loc.isRaining = false;
      loc.season = 'fall';
    }
    // The source never resets `deepestMineLevel` within a run — it only ever grows (MineShaft.cs
    // L3431) — so a `KeyR` fresh run would otherwise keep the elevator floors already unlocked. A
    // demo reset is a new run by definition, so the lock goes back to zero.
    w.deepestMineLevel = 0;
    world.day = 1;
    world.clock = DAY_START_MINUTE;
    // Milestone 2+5: a fresh run forgets the night too. The ADVANCE_DAY rollover above snuffed the
    // lantern and aged the torches, but a new run starts with NO lantern fuel — the Personal
    // Lantern is Vance's beat-1 gift (`LANTERN_MAX_FUEL` lands when the beat fires), and there
    // are no placed lights. The statics (porch/streetlamp) are world furniture and stay; the
    // Beacon statics re-seed off the dark beacons bag below. `state.phase` re-syncs to the
    // fresh dawn so the HUD badge and the time system's bell edge never read a stale night.
    const night = w.night;
    if (night) {
      if (night.lantern) {
        night.lantern.fuel = 0; // Milestone 5: empty until Vance hands over the Personal Lantern
        night.lantern.isOn = false;
        night.lantern.autoOnFiredToday = false;
      }
      if (night.lightRegistry) {
        night.lightRegistry.lights = night.lightRegistry.lights.filter((l) => !l.placed);
      }
    }
    // Milestone 3: a fresh run forgets the townsfolk and the board too — the dialogue flags
    // (`met`/`rotation`, Vance's `taught`) and the errand bag reset to the same empty slate
    // `createStardewState` seeds (commands.js L208-210). The parked actors re-park off the
    // fresh clock after the warp home below.
    w.npcs = Object.fromEntries(TOWNSFOLK_IDS.map((id) => [id, { met: false, rotation: 0 }]));
    w.errands = createErrandState();
    // Milestone 9: a fresh run forgets the stations bag too — nothing discovered on the map,
    // empty Greenhouse beds, no station used today, no cache claimed — and re-arms the
    // low-stamina warning.
    w.stations = createStationsState();
    state.lowStaminaTold = false;
    // M11 (Q-188): the runtime two-day Beacon afterglow does not survive a fresh run.
    state.beaconAfterglow = null;
    // M12 (Q-189): the runtime town-life markers do not survive a fresh run either.
    state.wailerLastNight = false;
    state.townRitualKey = null;
    state.townChatKey = null;
    // M14 (Q-190): combat-feel transients clear on the fresh run.
    resetCombatFeel();
    // M13 (Q-192): signature-night / pressure-room transients clear on the fresh run.
    resetSignatureNights();
    resetAtmosphereState();
    // M17 (Q-195): a fresh run starts with an empty night log / Night Strip and no pending report.
    morningReportOverlay?.close();
    cancelColdOpen();
    coldOpenOverlay?.close();
    resetNightLog();
    state.lanternSight = false; // M18 (Q-196): fresh run / New Game+ starts with Lantern Sight off
    resetParanoiaHints(); // M19 (Q-197): the tell / Duskbell hints and gamble readout reset on a fresh run
    // Milestone 5: the Beacons go dark again and the Day-1 story bag rolls back to beat 0 —
    // both IN PLACE, so the bag identities the closures and the serializer hold survive the
    // reset. The fresh `foragedToday` empties with the rest (commands.js's ADVANCE_DAY clears
    // it on the next rollover too, but a reset must not inherit yesterday's forage marks).
    const beacons = w.beacons;
    if (beacons != null) {
      // M16 (Q-194): an echo cycle starts with Beacon #1 (Homestead) already lit; an ordinary run
      // starts all-dark. Beacon #3 is never pre-lit (it would lift the whole night).
      beacons.homestead = echo.beaconPreset === 'homestead';
      beacons.woods = false;
      beacons.mine = false;
    }
    if (w.progression != null) {
      Object.assign(w.progression, createProgressionState());
      // M11 review fix: the runtime-only Long Watch ending marker does not survive a fresh run.
      delete w.progression.ending;
      // M16 (Q-194): createProgressionState has no cycle key (the pinned fresh bag shape), so
      // clear any old echo cycle explicitly and stamp the new one only on an echo run.
      delete w.progression.cycle;
      if (echo.active) w.progression.cycle = echo.cycle;
    }
    // Milestone 5/8: the overworld topology rolls back IN PLACE with the bag — the beacon
    // crowns go cold, the glade fog returns and the SE Crash Site closes behind the Fallen
    // Tree again (Q-7: a reset run ends up identical to a fresh boot's). The mine beacon
    // needs no world flip: its brazier seed light is gated off the bag in commands.js.
    const overworldLoc = session.locations.get(OVERWORLD_KEY);
    if (overworldLoc != null) {
      applyBeaconUnlight(overworldLoc, 'homestead');
      applyBeaconUnlight(overworldLoc, 'woods');
      applyHighwayState(overworldLoc, false);
      // A fresh run's field is bare again: the worked soil/crops planted on the overworld in
      // the old run belong to that run, the way `world.generate()` rebuilds the FarmWorld.
      overworldLoc.terrainFeatures?.clear?.();
      // M16 review fix: the forest and rocks are pristine again too — the old run's felled trees,
      // stumps and broken rocks (Q-166 scenery) must never leak into an Echo Cycle or its auto-save.
      overworldLoc.applySceneryChanges?.([]);
      // M16 (Q-194): an echo cycle starts with Beacon #1 burning — its crown, message and forest
      // canopy flip lit in place; the woods Beacon and the highway stay closed.
      if (echo.beaconPreset === 'homestead') applyBeaconRelight(overworldLoc, echo.beaconPreset);
    }
    // The light rebuild runs AFTER the errand reset above, not at the placed-light filter higher
    // up: the fresh bag earns no perk lamps, so the helper strips the old run's streetlamps and
    // re-seeds the four statics the filter above kept. Running it before the reset would re-seed
    // the OLD run's lamps off the stale bag.
    rebuildWorldLights();
    state.phase = phaseAt(world.clock);
    // Milestone 6 (Gate-1 Q6): a fresh run's bell re-arms — the clock is dawn again, so the
    // latch closes nowhere and the prev-minute edge starts clean.
    state.audioBellRungToday = syncBellLatch(world.clock);
    state.audioPrevMinute = world.clock;
    // Milestone 4: a fresh run has no raid — the night's party (if the reset lands mid-night)
    // leaves with the old run. The mine's band monsters carry no `outdoorRaid` tag and stay.
    despawnNightThreats();
    // Milestone 3: the Dusk Tonic's boost does not survive a fresh run — the timer and the
    // stat it feeds go back together (`player.reset` above already zeroed `addedSpeed`).
    state.speedBoostMinutesLeft = 0;
    // Wallet: a fresh run seeds 50g (Milestone 3's purse) through the unearned bypass
    // (Farmer.cs L2036-2039) so the seed never counts toward `totalMoneyEarned` — the `money`
    // setter raises it on any increase (L2003-2006). `world.coins` forwards to the attached
    // farmer, so the assignment below only keeps the standalone `_coins` fallback in step; the
    // farmer is already at 50 by then, so the setter's raise guard (`value > previous`) stays
    // quiet.
    player.money = 0; // setter: a decrease never raises lifetime earnings
    player.totalMoneyEarned = 0; // a fresh run is a new run: lifetime earnings start at zero
    player.addUnearnedMoney(50); // L2036-2039: the unearned bypass
    world.coins = 50; // forwards to the farmer (no raise) and syncs the fallback pot
    world.harvested = 0;
    // A fresh farm starts with an empty bin too: `generate()` rebuilds `buildings`/`shippingBin`
    // but not the farm's shipped-item state, so the shared bin (Farm.cs L100-101) and the
    // last-shipped record (L103-104) are cleared here, the way coins and the harvest count are.
    world.sharedShippingBin.clear();
    world.lastItemShipped = null;
    world.generate();
    // Warp to the fresh-run spawn unconditionally: Milestone 5 (Q-1) moved a new run's landing
    // beside the Fallen Tree where Vance finds the farmer at 6:00 AM (beat 1); Milestone 8 puts
    // that tree at the overworld's SE Crash Site (`OVERWORLD_START`). From a mine, shaft or
    // interior this detaches him from the location the rollover just deleted. `player.reset`
    // above re-centres the tile but touches no camera, so the `WARPED` listener snaps it.
    session.dispatch({ type: 'WARP_LOCATION', ...OVERWORLD_START });
    syncHarvestTable(); // M20 (Q-198): the Sunday Harvest Table prop follows the fresh run's date (Fall 1 = Monday -> none)
    parkTownsfolk(); // the fresh dawn re-parks every townsfolk at their morning anchor
    particles.clear();
    state.readyToHarvest = 0;
    state.exhaustionTold = false;
    state.lowEnergyTold = false;
    state.lowStaminaTold = false; // Milestone 9: the low-stamina warning re-arms at dawn / load
    // Milestone 4: the fail-state transients die with the old run — a stale `pendingFail`
    // latch would block the next real fail, and the resist-toast cooldown must not outlive it.
    state.pendingFail = null;
    state.resistToastCd = 0;
    // Milestone 5: the story transients die with the old run too — the tree-inspect latch, the
    // epilogue card's flag and the guardian-gate counter roll back to boot values (the rail
    // watcher's reference went with `despawnNightThreats` above).
    state.fallenTreeInspected = false;
    state.epilogueOpen = false;
    // M16 (Q-194): an echo cycle skips the fresh-run storybook (a returning player has seen it).
    if (echo.active) state.introSeen = true;
    state.f15GuardiansDown = 0;
    engine.resume('menu');
    // M16 (Q-194): ordinary run keeps 'Fresh farm, same seed.'; echo cycles name what changed.
    toast(echoStartToast(echo.cycle));
    return true;
  }

  // -------------------------------------------------------------------------
  // M19 (Q-197): Paranoia Nights — the scarecrow figure, the Wisp-Lure / mimic tells and the
  // Storm porch knock. Pure rules live in `js/monsters/paranoiaTells.js`; everything here is the
  // shell's drawing/timing and is runtime-only (never serialized).
  // -------------------------------------------------------------------------

  /** M19: clear the per-night paranoia set-pieces (dawn, KeyR, load). */
  function clearParanoiaNight() {
    // A real scarecrow tonight was a temporary solid prop on the Overworld: take it back off the map.
    const s = state.scarecrowTonight;
    if (s != null && s.mimic !== true && s.tile != null) {
      const ow = session.locations.get(OVERWORLD_KEY);
      const prop = s.prop ?? ow?.getObjectAt?.(s.tile.x, s.tile.y) ?? null;
      if (ow != null && prop != null && prop.kind === 'scarecrow') {
        ow.removeObjectAt?.(s.tile.x, s.tile.y); // also clears `objects` + spatial state
      }
    }
    state.scarecrowTonight = null;
    state.scarecrowAttemptedDay = 0;
    state.porchKnock = null;
    state.porchKnockDoneDay = 0;
    state.porchKnockTellPulse = null;
  }

  /** M19: reset the once-per-session tell / Duskbell hint latches (title, KeyR, load). */
  function resetParanoiaHints() {
    state.tellHints = { wisp: false, scarecrow: false, knockTraveller: false, knockMimic: false };
    state.duskbellHinted = false;
    state.lastDuskGamble = null;
  }

  /** M19: active crop wards for the Blight-Crawler AI — a REAL scarecrow on the field tonight. */
  function activeCropWards(loc) {
    const s = state.scarecrowTonight;
    if (s == null || s.mimic === true || s.tile == null) return [];
    if (session.activeLocationKey !== OVERWORLD_KEY || loc?.key !== OVERWORLD_KEY) return [];
    if (!isNight(world.clock)) return [];
    return [{ x: s.tile.x, y: s.tile.y, radius: SCARECROW_NIGHT.wardRadius }];
  }

  /**
   * M19: spawn tonight's scarecrow figure when its night is due and the farmer is on the Overworld
   * after dark (before midnight — a late step outside still finds it). One attempt per night. A
   * real scarecrow becomes a solid temporary prop + crop ward; a mimic becomes a disguised
   * `ScarecrowMimic` tagged `scarecrowMimic` (NOT `outdoorRaid`, so the raid cap and Fog-Wave pools
   * never count it) and `despawnNightThreats` clears it at dawn / KeyR / load like the raid party.
   * A socket tile the farmer is standing on is never picked (no solid prop on top of the player).
   * @param {object} loc the active location
   * @param {string} key the active location key
   * @returns {object|null} the `state.scarecrowTonight` record, or null
   */
  function trySpawnNightScarecrow(loc, key) {
    if (state.scarecrowTonight != null) return state.scarecrowTonight;
    if (key !== OVERWORLD_KEY || loc?.key !== OVERWORLD_KEY) return null;
    if (!isNight(world.clock) || world.clock >= MIDNIGHT_MINUTE) return null;
    const day = session.state.daysPlayed ?? 1;
    if (state.scarecrowAttemptedDay === day) return null;
    if (session.state.night?.lightRegistry == null) return null;
    const ts = loc.tileSize ?? SIM_TILE;
    const plan = scarecrowPlanAt({
      daysPlayed: day,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
      seed: world.seed ?? 0,
      field: OVERWORLD_LANDMARKS.field,
      isOpen: (tx, ty) => {
        if (typeof loc.isTileOnMap === 'function' && !loc.isTileOnMap(tx, ty)) return false;
        // Never stand the figure on the farmer's own tile: `isCollidingPosition` ignores the player,
        // so a real scarecrow would otherwise turn solid on top of them (or a mimic spawn at 0 tiles).
        if (tx === player.tilePoint.x && ty === player.tilePoint.y) return false;
        if (loc.getObjectAt?.(tx, ty) != null) return false;
        if (loc.getTerrainFeatureAt?.(tx, ty) != null) return false;
        return !loc.isCollidingPosition({ x: tx * ts + 8, y: ty * ts + 16, width: 48, height: 32 }, player);
      },
    });
    // Mark the attempt for any night the pure planner is due on, even when every socket is blocked,
    // so the check runs once per night instead of every tick.
    if (plan.reason === 'scarecrow-night' || plan.reason === 'no-socket') state.scarecrowAttemptedDay = day;
    if (!plan.active) return null;
    const { x: tx, y: ty } = plan.tile;
    if (plan.mimic) {
      const mimic = new ScarecrowMimic();
      mimic.setTilePosition(tx, ty);
      // Tagged `scarecrowMimic`, NOT `outdoorRaid`: the raid cap/counts (and the Fog-Wave pools)
      // must never see the field figure as part of the night's raid party. despawnNightThreats
      // clears it at dawn / KeyR / load and noteKilledMonsters counts its kill explicitly.
      mimic.scarecrowMimic = true;
      loc.addCharacter(mimic);
      mimic._refreshCache(); // Q-158: refresh the lazily cached tilePoint / standingPixel
      state.scarecrowTonight = { mimic: true, tile: { x: tx, y: ty }, monster: mimic, prop: null };
    } else {
      const prop = loc.addProp({ kind: 'scarecrow', tx, ty, solid: true });
      state.scarecrowTonight = { mimic: false, tile: { x: tx, y: ty }, monster: null, prop };
    }
    return state.scarecrowTonight;
  }

  /** M19: the porch apron tiles an answered mimic's Crawlers spill onto (never the farmer's tile). */
  function porchAmbushTiles(loc) {
    const door = OVERWORLD_LANDMARKS.farmhouseDoor;
    const candidates = [
      { x: door.x, y: door.y + 1 }, { x: door.x - 1, y: door.y + 1 }, { x: door.x + 1, y: door.y + 1 },
      { x: door.x - 2, y: door.y + 1 }, { x: door.x + 2, y: door.y + 1 },
      { x: door.x, y: door.y + 2 }, { x: door.x - 1, y: door.y + 2 }, { x: door.x + 1, y: door.y + 2 },
    ];
    const ts = loc.tileSize ?? SIM_TILE;
    const open = [];
    for (const t of candidates) {
      if (typeof loc.isTileOnMap === 'function' && !loc.isTileOnMap(t.x, t.y)) continue;
      if (t.x === player.tilePoint.x && t.y === player.tilePoint.y) continue;
      const box = { x: t.x * ts + 8, y: t.y * ts + 16, width: 48, height: 32 };
      if (loc.isCollidingPosition(box, player)) continue;
      open.push(t);
    }
    return open;
  }

  /** M19: answer the live Storm porch knock — the traveller's gift or the mimic's ambush. */
  function answerPorchKnock(loc) {
    const knock = state.porchKnock;
    if (knock == null) return false;
    const day = session.state.daysPlayed ?? 1;
    state.porchKnock = null;
    state.porchKnockDoneDay = day;
    state.porchKnockTellPulse = null;
    if (knock.outcome === 'traveller') {
      audio.cue('doorCreak');
      let dropped = false;
      for (const gift of PORCH_KNOCK.travellerReward) {
        if (!player.addItemToInventoryBool(createDebrisItem(gift.itemId, gift.stack))) {
          // Pack full: the gift lands as porch debris at the farmer's feet instead of vanishing.
          dropped = true;
          loc.spawnObjectDebris?.(gift.itemId, player.tilePoint.x, player.tilePoint.y, player, gift.stack);
        }
      }
      player.message = PORCH_KNOCK.lines.travellerAnswered;
      toast(PORCH_KNOCK.lines.travellerAnswered);
      if (dropped) toast('Your pack is full — the traveller’s gift is left on the porch.');
    } else {
      camera.shake = Math.max(camera.shake ?? 0, 1.4);
      audio.cue('slash', { volume: 0.8 });
      const tiles = porchAmbushTiles(loc);
      const count = Math.min(PORCH_KNOCK.ambushCrawlers, tiles.length);
      for (let i = 0; i < count; i++) {
        const t = tiles[i % tiles.length];
        const crawler = new BlightCrawler();
        crawler.setTilePosition(t.x, t.y);
        crawler.outdoorRaid = true;
        crawler.porchAmbush = true;
        loc.addCharacter(crawler);
        crawler._refreshCache();
      }
      player.message = PORCH_KNOCK.lines.mimicAnswered;
      toast(PORCH_KNOCK.lines.mimicAnswered);
    }
    return true;
  }

  /**
   * M19: per-tick paranoia night driver (called by the time system after the clock tick): the
   * scarecrow spawn attempt, the Storm porch knock window / tell lines / fade, all runtime-only.
   */
  function updateParanoiaNight(loc, key, minute, dt) {
    trySpawnNightScarecrow(loc, key);
    if (key !== OVERWORLD_KEY || loc?.key !== OVERWORLD_KEY) {
      // The knock only runs while the farmer is on the Overworld: stepping indoors or into town
      // leaves it unheard (the window still closes on the clock).
      if (state.porchKnock != null && minute >= PORCH_KNOCK.endMinute) {
        state.porchKnock = null;
        state.porchKnockTellPulse = null;
        state.porchKnockDoneDay = session.state.daysPlayed ?? 1;
      }
      return;
    }
    const day = session.state.daysPlayed ?? 1;
    const storm = isStormNightNow();
    // 1. Start the knock when its window opens on a Storm Night (once per night).
    if (
      state.porchKnock == null && state.porchKnockDoneDay !== day
      && porchKnockWindowAt({ minute, stormNight: storm, resolvedTonight: state.porchKnockDoneDay === day })
    ) {
      const outcome = porchKnockOutcomeAt({ daysPlayed: day, seed: world.seed ?? 0 }).mimic ? 'mimic' : 'traveller';
      state.porchKnock = { outcome, startedMinute: minute, elapsedMs: 0 };
      // Seed the tell pulse to 0 so the first tell line lands on the NEXT cycle (3.6 s in), never
      // on the tick after the start: the start toast and the 0.84 s three-knock cue get to play out.
      state.porchKnockTellPulse = 0;
      audio.cue('porchKnock');
      toast(PORCH_KNOCK.lines.start);
      return;
    }
    const knock = state.porchKnock;
    if (knock == null) return;
    // 2. Window closes unanswered: the knock fades and the night's latch closes.
    if (minute >= PORCH_KNOCK.endMinute) {
      state.porchKnock = null;
      state.porchKnockTellPulse = null;
      state.porchKnockDoneDay = day;
      toast(PORCH_KNOCK.lines.fade);
      return;
    }
    // 3. Tell lines while the farmer is near the farmhouse door (one toast per tell pulse).
    knock.elapsedMs = (Number(knock.elapsedMs) || 0) + dt * 1000;
    const door = OVERWORLD_LANDMARKS.farmhouseDoor;
    const dist = Math.hypot(player.tilePoint.x - door.x, player.tilePoint.y - door.y);
    const mimic = knock.outcome === 'mimic';
    const tell = porchKnockTellsAt({ elapsedMs: knock.elapsedMs, mimic, distanceTiles: dist });
    if (tell.tell && tell.pulse !== state.porchKnockTellPulse) {
      state.porchKnockTellPulse = tell.pulse;
      audio.cue('porchKnock', { volume: 0.55 });
      toast(tell.line);
      if (mimic) state.tellHints.knockMimic = true;
      else state.tellHints.knockTraveller = true;
    }
  }

  /**
   * M19: tag disguised Wisp-Lures / Scarecrow Mimics with their current tell and fire the
   * once-per-session teaching toasts the first time a tell shows (the painter reads `wispTell`,
   * `tellGlint` and `tellHeadShift` off the monster).
   */
  function tagParanoiaTells(loc, monsters) {
    if (monsters.length === 0) return;
    const ptx = player.tilePoint.x;
    const pty = player.tilePoint.y;
    const elapsedMs = state.drift * 1000;
    for (const monster of monsters) {
      if (monster.archetype === 'wispLure' && monster.disguised === true) {
        const dist = Math.hypot(monster.tilePoint.x - ptx, monster.tilePoint.y - pty);
        const tell = wispTellAt({ elapsedMs, distanceTiles: dist, disguised: true });
        monster.wispTell = tell.tell === true;
        if (tell.tell && state.tellHints.wisp !== true) {
          state.tellHints.wisp = true;
          toast('The pale wisp’s flame gutters — no wind, no shadow. Real light does not do that.');
        }
      } else if (monster.archetype === 'wispLure') {
        monster.wispTell = false; // revealed: the gutter tell is gone
      } else if (monster.archetype === 'scarecrowMimic' && monster.disguised === true) {
        const dx = ptx - monster.tilePoint.x;
        const dy = pty - monster.tilePoint.y;
        const dist = Math.hypot(dx, dy);
        const tell = scarecrowTellAt({ elapsedMs, distanceTiles: dist, dxTiles: dx, mimic: true, disguised: true });
        monster.tellGlint = tell.glint === true;
        monster.tellHeadShift = tell.headShift ?? 0;
        if (tell.watching && state.tellHints.scarecrow !== true) {
          state.tellHints.scarecrow = true;
          toast('The scarecrow’s head turns with a creak — it is watching you back.');
        }
      } else if (monster.archetype === 'scarecrowMimic') {
        monster.tellGlint = false;
        monster.tellHeadShift = 0;
      }
    }
  }

  // -------------------------------------------------------------------------
  // M20 (Q-198): The Valley's Week — the Sunday Harvest Table (town green) and the Sunday-night
  // Hollow Tide. Pure rules live in `js/progression/valleysWeek.js`; this is the shell's drawing.
  // -------------------------------------------------------------------------

  /**
   * M20: keep the Overworld's Harvest Table prop + interactable in sync with the calendar — present
   * all Sunday (days 7 / 14 / 21 / 28), cleaned away on every other day. Reads the live Overworld
   * objects so it is safe after a load / reset rebuild (the table is a temporary prop, never
   * serialized).
   */
  function syncHarvestTable() {
    const ow = session.locations.get(OVERWORLD_KEY);
    if (ow == null) return;
    const tile = OVERWORLD_LANDMARKS.harvestTable;
    const dayOfMonth = session.state.date?.dayOfMonth ?? 1;
    const sunday = isSundayAt({ dayOfMonth });
    const existing = ow.getObjectAt?.(tile.x, tile.y) ?? null;
    const info = typeof ow.interactableAt === 'function' ? ow.interactableAt(tile.x, tile.y) : null;
    if (sunday) {
      if (existing == null) ow.addProp({ kind: 'harvestTable', tx: tile.x, ty: tile.y, solid: true });
      if (info == null || info.kind !== 'harvestTable') {
        ow.addInteractable(tile.x, tile.y, {
          kind: 'harvestTable',
          message: 'The Sunday Harvest Table. Share a stack of produce and the valley pays half again.',
        });
      }
    } else {
      if (existing != null && existing.kind === 'harvestTable') ow.removeObjectAt?.(tile.x, tile.y);
      if (info != null && info.kind === 'harvestTable') {
        if (typeof ow.removeInteractable === 'function') ow.removeInteractable(tile.x, tile.y);
        else ow.interactables?.delete?.(`${tile.x},${tile.y}`);
      }
    }
  }

  /**
   * M20: share the farmer's held produce stack at the Sunday Harvest Table. Open Sundays 06:00-17:30;
   * produce only (`isHarvestTableProduce`); pays `round(counterPrice * stack * 1.5)` gold on the
   * spot — Clara's counter price when she has one, else the item's own listed price. Refusals toast
   * and consume nothing.
   * @returns {boolean} true when a stack was shared
   */
  function shareAtHarvestTable() {
    const date = session.state.date;
    const open = harvestTableOpenAt({ dayOfMonth: date?.dayOfMonth ?? 1, minute: world.clock });
    if (!open) {
      toast(HARVEST_TABLE_LINES.closed);
      return false;
    }
    const item = player.activeItem ?? null;
    const itemId = item?.qualifiedItemId ?? null;
    if (item == null || !isHarvestTableProduce(itemId)) {
      toast(HARVEST_TABLE_LINES.nothingHeld);
      return false;
    }
    const stack = Math.max(1, Math.trunc(Number(item.stack) || 1));
    const counterPrice = TOWNSFOLK.clara?.shop?.sell?.[itemId];
    const unitPrice = Number.isFinite(Number(counterPrice)) ? Number(counterPrice) : Number(item.price ?? 0);
    const result = harvestTablePayout({ itemId, unitPrice, stack });
    if (result.accepted !== true) {
      toast(HARVEST_TABLE_LINES.nothingHeld);
      return false;
    }
    const name = item.name ?? 'produce';
    player.activeItem = null; // the setter removes the whole held stack from the pack
    world.coins += result.payout; // the farmer wallet accessor (same seam as the overnight sale)
    audio.cue('pickup');
    toast(`The Harvest Table weighs your ${name} ×${stack} — the valley pays ${result.payout}g (half again its ${result.baseValue}g worth).`);
    player.message = `Shared ${name} ×${stack} at the Harvest Table — +${result.payout}g.`;
    return true;
  }

  /**
   * M20: the Sunday-night Hollow Tide spawns, drawn at the nightfall edge next to the raid:
   *   - the **tide wave**: `waveCrawlers` crop-hunting Blight-Crawlers around the Homestead field
   *     (its own `hollowTideCrawler` pool — never counted by the raid cap or the Fog-Wave cap);
   *   - the **Hollowed**: one rises at the treeline 10-14 tiles from the farmer on in-bounds dark
   *     clear ground — slow, stopped only by hard/absolute light (Ward Post, streetlamp, porch,
   *     ember-line). Both carry `outdoorRaid`, so dawn / KeyR / load clear them with the raid.
   * @param {object} loc the active outdoor location
   * @param {object} night session.state.night (lightRegistry)
   * @param {string} key the active location key
   * @returns {{ crawlers: number, hollowed: number }}
   */
  function spawnHollowTide(loc, night, key) {
    const none = { crawlers: 0, hollowed: 0 };
    if (loc?.isOutdoors !== true || night?.lightRegistry == null) return none;
    const plan = hollowTidePlanAt({
      daysPlayed: session.state.daysPlayed,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      beacons: session.state.beacons,
      cycle: echoCycle(session.state.progression),
    });
    if (plan.active !== true) return none;
    const rng = world.game1Random;
    const out = { crawlers: 0, hollowed: 0 };
    const ts = loc.tileSize ?? SIM_TILE;
    const extraLights = cropLightsAt(loc);
    const spawnable = (tx, ty, minTilesSq) => {
      if (typeof loc.isTileOnMap === 'function' && !loc.isTileOnMap(tx, ty)) return false;
      const dx = tx - player.tilePoint.x;
      const dy = ty - player.tilePoint.y;
      if (dx * dx + dy * dy < minTilesSq) return false;
      if (getSafetyState(night.lightRegistry, key, tx, ty, { extraLights }).tier !== 'none') return false;
      const box = { x: tx * ts + 8, y: ty * ts + 16, width: 48, height: 32 };
      return !loc.isCollidingPosition(box, player);
    };
    // Occupied character tiles (the farmer, raid party, townsfolk...) — no tide spawn lands on any.
    const picked = new Set();
    for (const c of loc.characters) {
      if (c?.tilePoint != null) picked.add(`${c.tilePoint.x},${c.tilePoint.y}`);
    }
    // 1. The tide wave around the Homestead field.
    if (key === OVERWORLD_KEY) {
      const field = OVERWORLD_LANDMARKS.field;
      const tideAlive = () => loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true
        && c.hollowTideCrawler === true && c.health > 0).length;
      for (let n = 0; n < plan.waveCrawlers; n++) {
        if (tideAlive() >= plan.waveCrawlers) break;
        for (let attempt = 0; attempt < 80; attempt++) {
          const spanX = (field.x1 - field.x0 + 1) + 6;
          const spanY = (field.y1 - field.y0 + 1) + 6;
          const tx = field.x0 - 3 + rng.Next(spanX);
          const ty = field.y0 - 3 + rng.Next(spanY);
          const mark = `${tx},${ty}`;
          if (picked.has(mark)) continue;
          if (!spawnable(tx, ty, 25)) continue; // at least 5 tiles from the farmer
          const crawler = new BlightCrawler();
          crawler.setTilePosition(tx, ty);
          crawler.outdoorRaid = true;
          crawler.hollowTideCrawler = true;
          loc.addCharacter(crawler);
          crawler._refreshCache();
          picked.add(mark);
          out.crawlers += 1;
          break;
        }
      }
    }
    // 2. The Hollowed at the treeline (idempotent per night: only tops up to `plan.hollowed`).
    const hollowedAlive = loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true
      && c.hollowTideHollowed === true && c.health > 0).length;
    for (let n = hollowedAlive; n < plan.hollowed; n++) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const angle = rng.NextDouble() * Math.PI * 2;
        const dist = VALLEYS_WEEK.hollowTide.spread + rng.NextDouble() * VALLEYS_WEEK.hollowTide.spreadJitter;
        const tx = Math.round(player.tilePoint.x + Math.cos(angle) * dist);
        const ty = Math.round(player.tilePoint.y + Math.sin(angle) * dist);
        const mark = `${tx},${ty}`;
        if (picked.has(mark)) continue;
        if (!spawnable(tx, ty, 81)) continue; // 9 tiles, squared — out in the dark
        const hollowed = new Hollowed();
        hollowed.setTilePosition(tx, ty);
        hollowed.outdoorRaid = true;
        hollowed.hollowTideHollowed = true;
        loc.addCharacter(hollowed);
        hollowed._refreshCache();
        picked.add(mark);
        out.hollowed += 1;
        break;
      }
    }
    return out;
  }

  /**
   * M4 (Q-154) / M5: the outdoor night spawn. On the phase edge INTO nightfall the shell asks the
   * pure {@link getNightSpawnPlan} ONE question and draws its answer: the plan decides WHAT spawns
   * tonight (the roster), WHERE the night-1 rail pieces stand, and the surge answer; the shell keeps
   * only the drawing — tile picks and the crawler-count roll come from the location's seeded bag
   * (never `Math.random` — the spawn is sim-adjacent state) and gated: in-bounds, on a tile under
   * NO light cover (the safe zones the raid must never spawn inside), and clear of solid ground.
   * Up to 40 draws per monster; a monster that finds no tile simply does not spawn. A raid is
   * capped at three alive per location, and {@link despawnNightThreats} clears every raid monster
   * at dawn, on a fresh run (KeyR) and on a load — the `outdoorRaid` tag is shell-owned and marks
   * exactly these spawns, so the mine's band monsters are never touched.
   *
   * Milestone 5: Night 1's Homestead carries the SAFETY RAIL instead of a raid — the plan's
   * `rail` answer replaces the roster entirely (no accumulation): one dormant watcher at the
   * pinned treeline tile ({@link RAIL_WATCHER_TILE}, exactly 8.00 tiles south of the porch light,
   * verified walkable) facing UP into it, plus the plan's seeded 1-2 crawler roll on the field's
   * south rows. The watcher melts on approach (< 2.5 tiles) or on a swing
   * ({@link meltRailWatcher}); it never joins the `tickMonsters` feed (Q-153).
   */
  function spawnNightThreats() {
    const loc = session.activeLocation ?? world;
    if (loc.isOutdoors !== true) return; // surface only — the mine has its own band plan
    const night = session.state.night;
    if (!night?.lightRegistry) return;
    const key = session.activeLocationKey;
    // Milestone 5/8: the plan is the whole decision. `isMidnightSurge` rides the clock (the plan's
    // surge fields are API-only — the shell has no surge spawner, so nothing else consumes them).
    // On the unified overworld the Homestead-only rules key on the region the farmer stands in.
    const region = key === OVERWORLD_KEY ? overworldRegionAt(player.tilePoint.x, player.tilePoint.y) : null;
    const plan = getNightSpawnPlan({
      daysPlayed: session.state.daysPlayed,
      locationKey: key,
      region,
      beacons: session.state.beacons,
      day1IntroDone: session.state.progression?.day1IntroDone === true,
      isMidnightSurge: world.clock >= MIDNIGHT_MINUTE,
    });
    // Night 1: the rail REPLACES the raid — one scripted scare, no party, no accumulation.
    if (plan.rail != null) {
      spawnNight1Rail(loc, plan.rail, night, key);
      return;
    }
    if (!plan.allowRaid) return; // quiet: night-1 outside the Homestead region, or Beacon #3's lifted fog
    // M10 Fog Night: the normal raid party is capped at 3 and the Homestead crop wave at 2 (5
    // total). The pools are counted SEPARATELY (the fog pair carries `fogNightCrawler` as well as
    // `outdoorRaid`): a lit field — the counter-play — can leave the fog wave at 0 without letting
    // a re-entry top the normal roster up past its own cap of 3.
    const fogNight = isFogNightNow();
    // M16 (Q-194): echo cycles raise the Homestead fog-wave cap by 0/1/2 (2 base -> 3 -> 4).
    const fogWaveCap = FOG_NIGHT_WAVE_CAP + echoFogWaveBonus(echoCycle(session.state.progression));
    const spawnLights = cropLightsAt(loc);
    // M20 (Q-198): the Hollow Tide's tide Crawlers and tide Hollowed carry `outdoorRaid` for the
    // dawn cleanup but live in their own pools — never count them against the normal raid cap.
    const normalAlive = () => loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true
      && c.fogNightCrawler !== true && c.hollowTideCrawler !== true && c.hollowTideHollowed !== true).length;
    const fogAlive = () => loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true && c.fogNightCrawler === true).length;
    if (normalAlive() >= RAID_CAP && (!fogNight || fogAlive() >= fogWaveCap)) return;
    const rng = world.game1Random; // the location's seeded bag — the raid is deterministic per save
    const picked = new Set();
    const roster = plan.roster.map((id) => (id === 'wispLure' ? new WispLure() : new BlightCrawler()));
    for (const monster of roster) {
      if (normalAlive() >= RAID_CAP) break;
      for (let attempt = 0; attempt < 40; attempt++) {
        // Milestone 8: the overworld is 120x96 (6.7x the legacy zones), so a uniform pick across
        // the map would spawn raids far off-screen. Sample a ring around the farmer instead:
        // 10-24 tiles out; a pick that lands out of bounds is rejected (never clamped onto the
        // border wall), then the same gates as before.
        const angle = rng.NextDouble() * Math.PI * 2;
        const dist = RAID_SPAWN_MIN_TILES + rng.NextDouble() * (RAID_SPAWN_MAX_TILES - RAID_SPAWN_MIN_TILES);
        const tx = Math.round(player.tilePoint.x + Math.cos(angle) * dist);
        const ty = Math.round(player.tilePoint.y + Math.sin(angle) * dist);
        const mark = `${tx},${ty}`;
        if (picked.has(mark)) continue;
        if (!loc.isTileOnMap(tx, ty)) continue;
        // Keep the distance: a raid spawns out in the dark, never on the farmer's doorstep.
        const dx = tx - player.tilePoint.x;
        const dy = ty - player.tilePoint.y;
        if (dx * dx + dy * dy < 64) continue; // 8 tiles, squared
        // No lit ground: a tile under ANY cover (porch, streetlamp, a planted torch, a light crop)
        // is safe ground, and the raid never spawns inside the light it would have to fight.
        if (getSafetyState(night.lightRegistry, key, tx, ty, { extraLights: spawnLights }).tier !== 'none') continue;
        // Clear ground: the monster's single-tile box (the ported geometry, x+8/y+16/48x32).
        const box = { x: tx * loc.tileSize + 8, y: ty * loc.tileSize + 16, width: 48, height: 32 };
        if (loc.isCollidingPosition(box, player)) continue;
        monster.setTilePosition(tx, ty);
        monster.outdoorRaid = true; // the shell's despawn tag — dawn/KeyR/load remove exactly these
        loc.addCharacter(monster);
        // Q-158: `setTilePosition` writes the sprite origin without refreshing the lazily cached
        // `tilePoint`/`standingPixel`, so the placement refreshes the cache like the band seam.
        monster._refreshCache();
        picked.add(mark);
        break;
      }
    }
    if (fogNight) {
      spawnFogNightCrawlers(loc, night, key, Math.max(0, fogWaveCap - fogAlive()), spawnLights, picked, fogWaveCap);
    }
  }

  /**
   * M10 (Nightfield): the Fog Night crop wave — up to `count` Blight-Crawlers rise on unlit, clear
   * tiles around the Homestead field (the `OVERWORLD_LANDMARKS.field` rectangle expanded by 3 tiles,
   * seeded by `world.game1Random`, never on a lit tile — the active lantern light is included in the
   * safety query — and never within 4 tiles of the farmer). They use the Blight-Crawler's own
   * unlit-crop targeting, so lighting the field with torches, wards or mature Wick-Reeds is the
   * counter-play. Tagged `fogNightCrawler` + `outdoorRaid`; capped at FOG_NIGHT_WAVE_CAP (2).
   */
  function spawnFogNightCrawlers(loc, night, key, count, extraLights = cropLightsAt(loc), picked = new Set(), waveCap = FOG_NIGHT_WAVE_CAP) {
    if (key !== OVERWORLD_KEY) return 0;
    const field = OVERWORLD_LANDMARKS.field;
    if (field == null || !(count > 0)) return 0;
    const lantern = night?.lantern ?? null;
    const lanternLight = lantern?.isOn
      ? {
          x: player.tilePoint.x,
          y: player.tilePoint.y,
          radius: lanternRadius(lantern),
          repels: lanternRepels(lantern),
          tier: 'soft',
        }
      : null;
    const safetyCtx = lanternLight ? { extraLights: [...extraLights, lanternLight] } : { extraLights };
    const fogAlive = () => loc.characters.filter((c) => c.isMonster === true && c.outdoorRaid === true && c.fogNightCrawler === true).length;
    const rng = world.game1Random;
    let spawned = 0;
    for (let n = 0; n < count; n++) {
      if (fogAlive() >= waveCap) break; // M16: echo cycles raise the wave cap (FOG_NIGHT_WAVE_CAP + echo bonus)
      for (let attempt = 0; attempt < 80; attempt++) {
        const spanX = (field.x1 - field.x0 + 1) + 6;
        const spanY = (field.y1 - field.y0 + 1) + 6;
        const tx = field.x0 - 3 + rng.Next(spanX);
        const ty = field.y0 - 3 + rng.Next(spanY);
        const mark = `${tx},${ty}`;
        if (picked.has(mark)) continue;
        if (!loc.isTileOnMap(tx, ty)) continue;
        const dx = tx - player.tilePoint.x;
        const dy = ty - player.tilePoint.y;
        if (dx * dx + dy * dy < 16) continue; // at least 4 tiles from the farmer
        if (getSafetyState(night.lightRegistry, key, tx, ty, safetyCtx).tier !== 'none') continue;
        const box = { x: tx * loc.tileSize + 8, y: ty * loc.tileSize + 16, width: 48, height: 32 };
        if (loc.isCollidingPosition(box, player)) continue;
        const crawler = new BlightCrawler();
        crawler.setTilePosition(tx, ty);
        crawler.outdoorRaid = true;
        crawler.fogNightCrawler = true; // M10: the crop-wave pool, capped separately from the raid
        loc.addCharacter(crawler);
        crawler._refreshCache();
        picked.add(mark);
        spawned += 1;
        break;
      }
    }
    return spawned;
  }

  /** The raid spawn ring around the farmer, in tiles (Milestone 8: the overworld is 120x96). */
  const RAID_SPAWN_MIN_TILES = 10;
  const RAID_SPAWN_MAX_TILES = 24;
  /** M10 Fog Night caps: the normal raid party (3) and the Homestead crop wave (2) are separate. */
  const RAID_CAP = 3;
  const FOG_NIGHT_WAVE_CAP = 2;

  /**
   * The Night-1 rail's pinned geometry (M5, Q-163 band). Neither rail distance is re-declared
   * here: the watcher tile derives from the porch light's own registry entry plus the plan's
   * `standoffTiles` (8 tiles due south), and the melt radius reads `meltDistance` (2.5) —
   * `NIGHT1_RAIL` stays the rail's only source. The crawler band is the Homestead field's south
   * rows in overworld coordinates (the field rect's own numbers), world geometry rather than a
   * rail distance.
   */
  const RAIL_PORCH_LIGHT = HOLLOW_STATIC_LIGHTS.find((light) => light.kind === 'porch');
  const RAIL_WATCHER_TILE = Object.freeze({
    tx: RAIL_PORCH_LIGHT.x,
    ty: RAIL_PORCH_LIGHT.y + NIGHT1_RAIL.dormantStare.standoffTiles,
  });
  const RAIL_MELT_DISTANCE_SQ = NIGHT1_RAIL.dormantStare.meltDistance ** 2;
  // Milestone 8: the crawler band is the southern two rows of the Homestead field, in overworld
  // coordinates (the field rect's own numbers — legacy (8..17, 26..27) + the Homestead origin).
  const RAIL_CRAWLER_BAND = Object.freeze({
    x0: OVERWORLD_LANDMARKS.field.x0,
    x1: OVERWORLD_LANDMARKS.field.x1,
    y0: OVERWORLD_LANDMARKS.field.y1 - 1,
    y1: OVERWORLD_LANDMARKS.field.y1,
  });

  /**
   * Milestone 5: the Night-1 scripted scare — the watcher plus the plan's crawler roll. The
   * watcher is a dormant Hollowed at the pinned tile, facing UP into the porch light; it carries
   * the `outdoorRaid` tag (the dawn/KeyR/load despawn removes it like any raid monster) AND the
   * `state.railWatcher` handle (the O(1) melt checks + the feed exclusion). The crawlers roll over
   * the plan's range from the seeded bag and draw onto the band under the raid's own gates.
   */
  function spawnNight1Rail(loc, rail, night, key) {
    const rng = world.game1Random;
    if (state.railWatcher == null) {
      const { tx, ty } = RAIL_WATCHER_TILE;
      const box = { x: tx * loc.tileSize + 8, y: ty * loc.tileSize + 16, width: 48, height: 32 };
      // The tile is verified walkable; a body standing there at the spawn edge would still block.
      if (!loc.isCollidingPosition(box, player)) {
        const watcher = new Hollowed({ facing: FACING.UP }); // UP = 0: staring north into the porch light
        watcher.setTilePosition(tx, ty);
        watcher.outdoorRaid = true;
        loc.addCharacter(watcher);
        watcher._refreshCache(); // Q-158: refresh the lazily cached tilePoint/standingPixel
        state.railWatcher = watcher;
      }
    }
    const [lo, hi] = rail.crawlerCountRange;
    const count = lo + rng.Next(hi - lo + 1); // the seeded roll: 1 or 2 crawlers tonight
    const extraLights = cropLightsAt(loc);
    const picked = new Set();
    for (let n = 0; n < count; n++) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const tx = RAIL_CRAWLER_BAND.x0 + rng.Next(RAIL_CRAWLER_BAND.x1 - RAIL_CRAWLER_BAND.x0 + 1);
        const ty = RAIL_CRAWLER_BAND.y0 + rng.Next(RAIL_CRAWLER_BAND.y1 - RAIL_CRAWLER_BAND.y0 + 1);
        const mark = `${tx},${ty}`;
        if (picked.has(mark)) continue;
        const dx = tx - player.tilePoint.x;
        const dy = ty - player.tilePoint.y;
        if (dx * dx + dy * dy < 64) continue; // 8 tiles, squared — the raid's own distance gate
        if (getSafetyState(night.lightRegistry, key, tx, ty, { extraLights }).tier !== 'none') continue;
        const box = { x: tx * loc.tileSize + 8, y: ty * loc.tileSize + 16, width: 48, height: 32 };
        if (loc.isCollidingPosition(box, player)) continue;
        const crawler = new BlightCrawler();
        crawler.setTilePosition(tx, ty);
        crawler.outdoorRaid = true;
        loc.addCharacter(crawler);
        crawler._refreshCache();
        picked.add(mark);
        break;
      }
    }
  }

  /**
   * Q-172: draw the midnight Wailer into the active outdoor location — one per night on Night 2+,
   * at an in-bounds, unlit, clear tile 12–22 tiles from the farmer (seeded world.game1Random, 40
   * attempts). Tagged `outdoorRaid` so despawnNightThreats clears it at dawn/KeyR/load; plays the
   * distant spawn scream when it lands. The pure rule (`wailerSpawnAt`) decided it is due.
   */
  function spawnMidnightWailer(loc, night, key) {
    if (night?.lightRegistry == null) return null;
    const rng = world.game1Random;
    const extraLights = cropLightsAt(loc);
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = rng.NextDouble() * Math.PI * 2;
      const dist = 12 + rng.NextDouble() * 10;
      const tx = Math.round(player.tilePoint.x + Math.cos(angle) * dist);
      const ty = Math.round(player.tilePoint.y + Math.sin(angle) * dist);
      const onMap = typeof loc.isTileOnMap === 'function'
        ? loc.isTileOnMap(tx, ty)
        : tx >= 0 && ty >= 0 && tx < loc.width && ty < loc.height;
      if (!onMap) continue;
      const dx = tx - player.tilePoint.x;
      const dy = ty - player.tilePoint.y;
      if (dx * dx + dy * dy < 144) continue; // 12 tiles, squared — spawns out in the dark
      if (getSafetyState(night.lightRegistry, key, tx, ty, { extraLights }).tier !== 'none') continue;
      const box = { x: tx * loc.tileSize + 8, y: ty * loc.tileSize + 16, width: 48, height: 32 };
      if (loc.isCollidingPosition(box, player)) continue;
      const wailer = new Wailer();
      wailer.setTilePosition(tx, ty);
      wailer.outdoorRaid = true;
      loc.addCharacter(wailer);
      wailer._refreshCache();
      // M16 (Q-194): count tonight's Wailers so an echo cycle can raise its quota (1..3); the
      // legacy boolean stays the "at least one rose" latch the M12 dawn read consumes. Review fix:
      // only the FIRST Wailer of the night screams — extra echo Wailers rise silently so 2-3
      // spawn calls on consecutive ticks never stack the same scream cue on top of itself.
      const firstTonight = (state.wailersSpawnedTonight ?? 0) === 0 && state.wailerSpawnedTonight !== true;
      state.wailersSpawnedTonight = (state.wailersSpawnedTonight ?? 0) + 1;
      state.wailerSpawnedTonight = true;
      state.nightStats.wailerSeen = true; // M17 (Q-195): the Morning Report notes the Wailer's walk
      if (firstTonight) audio.cue('wailerScream', { volume: 0.65 });
      return wailer;
    }
    return null;
  }

  /**
   * Milestone 5 (Q-6): the watcher melts. Approach (< 2.5 tiles, checked each frame by the monster
   * system) and a landed swing (the sword driver scans `report.hits`) both route here — the
   * watcher leaves every location's character map, the handle clears, and the atmospheric line
   * stands in for the fade. Idempotent: a second call is a no-op.
   */
  function meltRailWatcher() {
    const watcher = state.railWatcher;
    if (watcher == null) return;
    state.railWatcher = null;
    for (const loc of session.locations.values()) {
      if (loc.characters.indexOf(watcher) >= 0) loc.removeCharacter(watcher);
    }
    toast('The watcher slips back into the pines.');
  }

  /**
   * M4 (Q-154): clear every outdoor raid monster from every registered location. Called on the
   * morning callback (the raid ends at dawn), on KeyR (a fresh run has no raid) and on
   * SNAPSHOT_IMPORTED (monsters are never serialized — a load into a session that still holds a
   * raid would otherwise keep the stale party). The `outdoorRaid` tag is the whole filter: the
   * mine's band monsters carry no tag and survive.
   */
  function despawnNightThreats() {
    for (const loc of session.locations.values()) {
      for (let i = loc.characters.length - 1; i >= 0; i--) {
        const character = loc.characters[i];
        // M19 (Q-197): the Scarecrow Mimic carries its own `scarecrowMimic` tag (never `outdoorRaid`,
        // so the raid cap and Fog-Wave pools ignore it) and leaves at dawn / KeyR / load with the raid.
        if (character.isMonster === true && (character.outdoorRaid === true || character.scarecrowMimic === true)) {
          character.wailing = false;
          character.wailPulse = 0;
          loc.removeCharacter(character);
        }
      }
    }
    // Milestone 5: the Night-1 rail watcher carries the same `outdoorRaid` tag (the loop above
    // removes it), but the shell's O(1) handle goes too — dawn, KeyR and a load are exactly the
    // three points the plan pins for nulling it, and this is the one function all three call.
    state.railWatcher = null;
    // Q-172: the midnight Wailer's once-per-night latch resets with the same three events.
    state.wailerSpawnedTonight = false;
    // M16 (Q-194): the echo-cycle per-night Wailer count resets with it.
    state.wailersSpawnedTonight = 0;
    // M19 (Q-197): the Scarecrow Night figure (a real one's temporary prop included) and the Storm
    // porch knock are per-night too — dawn, KeyR and a load all clear them here.
    clearParanoiaNight();
  }

  /**
   * The shell's answer to one {@link tickMonsters} event — feedback only, never state. The AI
   * layer already applied the snuff/blight/lunge; the particles and toasts name what happened.
   * The `standoff` event stays silent: the Hollowed's halt-and-stare reads on its own.
   *
   * @param {object} event one of the tick's structured events (`{ type, monster, tile, ... }`)
   * @param {object} loc the location the tick ran on (tile → pixel conversion)
   */
  function handleMonsterEvent(event, loc) {
    const cx = event.tile.x * loc.tileSize + loc.tileSize / 2;
    const cy = event.tile.y * loc.tileSize + loc.tileSize / 2;
    if (event.type === 'torchSnuffed') {
      particles.burst(cx, cy, COLORS.torchAsh, 8, 32);
      audio.cue('torchSnuff'); // Gate-2 blocker 2: the snuff cue — the manager implements it; the
      // DAY_ADVANCED burnout cue (its twin) was already wired, this event arm was not.
      state.nightStats.torchesSnuffed += 1; // M17 (Q-195): Morning Report tally
      toast('A torch was snuffed out — the dark took it.');
    } else if (event.type === 'cropBlighted') {
      particles.burst(cx, cy, COLORS.crawlerBody, 6, 30);
      state.nightStats.blightedCrops += 1; // M17 (Q-195)
      toast('A blight crawler sickened your crop — its growth slips a day.');
    } else if (event.type === 'cropDestroyed') {
      particles.burst(cx, cy, COLORS.crawlerBody, 12, 45);
      camera.shake = Math.max(camera.shake, 1);
      state.nightStats.destroyedCrops += 1; // M17 (Q-195)
      toast('The blight crawler destroyed your crop.');
    } else if (event.type === 'wispLunged') {
      particles.burst(cx, cy, COLORS.wispGlow, 10, 40);
    } else if (event.type === 'scarecrowWoke') {
      // M19 (Q-197): the scarecrow drops its disguise with a lunge — straw, a red glint and a lurch.
      particles.burst(cx, cy, '#d8c07a', 12, 46);
      camera.shake = Math.max(camera.shake ?? 0, 1);
      toast('The scarecrow drops its disguise — it was never straw.');
    } else if (event.type === 'wailerScream') {
      // Q-172/Q-193: the ambient night scream, attenuated by distance and panned left/right
      // relative to the farmer (directional audio cue).
      const m = event.monster;
      const dist = m ? Math.hypot(m.tilePoint.x - player.tilePoint.x, m.tilePoint.y - player.tilePoint.y) : 12;
      const pan = m ? wailerScreamPan({ dxTiles: m.tilePoint.x - player.tilePoint.x }) : 0;
      audio.cue('wailerScream', { volume: Math.max(0.25, Math.min(1, 1.2 - dist / 26)), pan });
    } else if (event.type === 'wailerWindup') {
      const m = event.monster;
      const pan = m ? wailerScreamPan({ dxTiles: m.tilePoint.x - player.tilePoint.x }) : 0;
      audio.cue('wailerWindup', { pan });
      camera.shake = Math.max(camera.shake ?? 0, 0.6);
      particles.burst(cx, cy, COLORS.wailerMaw, 8, 26);
    } else if (event.type === 'wailerWailed') {
      const panW = event.monster ? wailerScreamPan({ dxTiles: event.monster.tilePoint.x - player.tilePoint.x }) : 0;
      audio.cue('wailerBurst', { pan: panW });
      camera.shake = Math.max(camera.shake ?? 0, 1.2);
      particles.burst(cx, cy, COLORS.wailerBody, 18, 60);
      const key = session.activeLocationKey;
      const night = session.state.night;
      const radius = event.radiusTiles ?? 5;
      const dist = Math.hypot(event.tile.x - player.tilePoint.x, event.tile.y - player.tilePoint.y);
      if (dist <= radius) {
        // Q-172: cover is evaluated BEFORE any torch snuff so the light that shields you counts.
        const cover = getSafetyState(night?.lightRegistry, key, player.tilePoint.x, player.tilePoint.y, {});
        const shielded = cover.tier === 'hard' || cover.tier === 'absolute';
        if (shielded) {
          haptic('blocked');
          toast('The Wailer screams — the light holds the sound at bay.');
        } else {
          const hitLands = typeof player.canBeDamaged === 'function' ? player.canBeDamaged() : true;
          player.takeDamage(event.damage ?? 14, false, event.monster);
          if (hitLands && (event.staminaDrain ?? 0) > 0) player.drainStamina(event.staminaDrain);
          toast('The Wailer’s scream claws at your ears.');
        }
      } else if (dist <= radius + 2.5) {
        // M14 (Q-190): a wail that just misses is still felt — near-miss haptic + screen nudge.
        haptic('nearMiss');
        camera.shake = Math.max(camera.shake ?? 0, 0.45);
      }
      // Only placed torches are snuffed (statics, wards and the carried lantern are never touched);
      // the demo's torches are registry-only (Q-149), so removeLight is the whole visual state.
      if (night?.lightRegistry) {
        let snuffedByWail = 0;
        for (const light of lightsFor(night.lightRegistry, key)) {
          if (light.kind !== 'torch') continue;
          if (Math.hypot(light.x - event.tile.x, light.y - event.tile.y) <= radius) {
            removeLight(night.lightRegistry, light);
            snuffedByWail += 1;
          }
        }
        // M17 review fix: Wailer-scream torch snuffs count toward the Morning Report too.
        if (snuffedByWail > 0) state.nightStats.torchesSnuffed += snuffedByWail;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Hotkeys: registered as a RAW listener, not a polling system.
  // `GameEngine` skips every system while paused, so a system-based Escape could never
  // un-pause the game. Raw listeners fire on the DOM event, and returning true consumes the
  // key so it never reaches the polling Sets — this is the same hook a text field would use.
  // -------------------------------------------------------------------------
  engine.input.addKeyListener((event) => {
    const code = event.code;
    if (!HOTKEY_CODES.includes(code)) return false;

    switch (code) {
      case 'Tab': {
        // Milestone 9: Tab toggles Vance's road map — only from live play (toggleMap refuses over a
        // pause, modal, sleep or fade) and closes it when open. preventDefault keeps focus put.
        event.preventDefault?.();
        toggleMap();
        return true;
      }
      case 'KeyN': {
        // M11 (Q-188): N toggles the Field Notes journal from live play (the pause menu's Field
        // Notes row is the touch path). preventDefault keeps focus put.
        event.preventDefault?.();
        toggleFieldNotes();
        return true;
      }
      case 'KeyL': {
        // Q-191: L toggles the Field Guide monster codex from live play (pause menu row too).
        event.preventDefault?.();
        toggleFieldGuide();
        return true;
      }
      case 'KeyK': {
        // Q-193: K opens Photo Mode / the postcard card from live play (pause menu row too).
        event.preventDefault?.();
        togglePhotoMode();
        return true;
      }
      case 'Escape':
      case 'KeyP': {
        // Milestone 9: a map that is up takes Escape/KeyP first (close, never open the pause menu
        // behind it). While open the map's own key listener already swallowed the key, so this
        // guard is the belt-and-braces seam.
        if (mapOverlay?.isOpen()) {
          mapOverlay.close();
          return true;
        }
        // Milestone 6 (Gate-1 Q3): the pause menu is the DOM overlay — `open()` holds
        // the engine paused under `'menu'` and the menu's own key listener (registered
        // before this fold) takes Escape and swallows the rest while it is up, so this
        // arm only ever runs with the menu CLOSED. The title card owns the screen:
        // Escape there stays a no-op. Headless (no DOM — `pauseOverlay` is null): the
        // raw engine pause is the fallback and the canvas PAUSED card is the menu.
        if (state.screen === 'title') return true;
        if (pauseOverlay == null) {
          if (engine.paused) {
            engine.resume('menu');
            toast('Back to it.');
          } else {
            engine.pause('menu');
            toast('Paused.');
          }
          return true;
        }
        pauseOverlay.open();
        return true;
      }
      case 'F3': {
        engine.showFps = !engine.showFps;
        return true;
      }
      case 'F8': {
        // Milestone 6 (Gate-1 Q3): session-only mute — the named helper, shared with
        // the pause menu's Mute row and the strip's MUTE button; the master gain ramps
        // smoothly and the serializer never sees the flag (v5 stays).
        toggleMute();
        return true;
      }
      case 'F2': {
        // The Debug Inspector (demo-shell skill): exposes `MineShaft` state and drives it through
        // `session.dispatch` only. Step 5 made the mine entrance walkable (the farm's warp pad),
        // but the panel's seam is unchanged — it keeps pointing at the live GameSession.
        if (!debugPanel) return false;
        const shown = debugPanel.toggle();
        toast(shown ? 'Mine inspector open — F2 closes it.' : 'Mine inspector closed.');
        return true;
      }
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Digit4':
      case 'Digit5':
      case 'Digit6':
      case 'Digit7':
      case 'Digit8': {
        // `Game1.Update` gates its own tool switch on `!player.UsingTool` (Game1.cs
        // L13007), and that is not decoration — `currentTool` is the object the swing
        // in flight will run when its animation reaches the use frame, so changing the
        // hand mid-swing would land a different tool. The shared helper carries the
        // gate (the same one the MouseWheel cycle and the DOM strip's slot taps run),
        // and the press is consumed either way so the polling Sets never see a digit.
        selectHotbarSlot(Number(code.slice(-1)) - 1);
        return true;
      }
      case 'Minus':
      case 'Equal': {
        // Milestone 7/8: the keys step the SAME absolute art-pixel scale the policy owns, then store
        // it as the player's zoom. `+` shows fewer, larger tiles; `-` widens the view down to the
        // viewport-relative zoom-out floor (1/0.65 of the default field of view, never below 32
        // px/tile) — the floor is passed into `stepZoom` so a press at the floor never accumulates
        // dead-zone steps. The re-apply owns the resize + viewport sync.
        const dir = code === 'Equal' ? 1 : -1;
        const { userK } = stepZoom(engine.view.scale, dir, zoomFloorFor(viewPolicyInput()));
        settings.set({ zoom: userK });
        const plan = applyViewPolicy();
        toast(zoomLabel(plan.k, autoScale()));
        return true;
      }
      case 'Digit0':
      case 'Backquote': {
        // AUTO = this device's own default field of view — the framing the game boots with.
        settings.set({ zoom: 'auto' });
        applyViewPolicy();
        toast('Zoom reset: default view.');
        return true;
      }
      case 'KeyB': {
        // Phase 14: the blacksmith's counter — the named helper (the strip's forge
        // path and the pause menu share it). When the counter is open its own raw
        // listener folds first and eats this key (closing itself), so this case only
        // ever runs with the counter closed: `open()` is the whole action.
        return openForge();
      }
      case 'F4': {
        // Flip the `Character.draw` overlay on: the filled box, the tile underfoot, and the tile
        // being faced. Everything it shows comes straight from the base class. Phase 14 moved it
        // off `KeyB` — that key is the blacksmith's now (the source's own `B` opens shop screens).
        player.debugBoxes = !player.debugBoxes;
        toast(player.debugBoxes ? 'Bounding boxes on.' : 'Bounding boxes off.');
        return true;
      }
      case 'KeyR': {
        // Guarded like every other raw hotkey: mid-sleep the scheduled rollover owns the day, and a
        // reset here would be swallowed by it (the fade callback still fires and rolls the fresh
        // farm straight into Day 2). M16 (Q-194): KeyR always lands an ordinary cycle-0 run; New
        // Game+ (echo cycles) enters through beginNewGamePlus() from credits/title/pause.
        if (state.sleeping || state.fadeTarget !== 0) return true;
        resetToFreshRun(0);
        return true;
      }
      case 'KeyT': {
        // Debug day rollover. It runs `beginSleep` rather than calling `advanceDay` directly, so the
        // hotkey goes through the same fade + `freezeControls` + refill path as the 2:00 AM pass-out
        // (Game1.cs L3925) and there is only one night to keep correct. `resume` first: a scheduled
        // callback does not run while the engine is paused (GameEngine.js L960).
        engine.resume('menu');
        beginSleep();
        return true;
      }
      case 'KeyM': {
        // Step 5: the Mine <-> Hollow toggle. From the entrance hall, M climbs out to the overworld's
        // Mine Entrance Arch landing (28, 93) — the walkable tile north of the arch, never the arch's
        // own step-on warp tile. Everywhere else (the overworld, an interior, the farm, or a shaft
        // floor) it walks in: the Mine entrance's open tile (14, 3) facing DOWN. Both legs are one
        // atomic `WARP_LOCATION` (Game1.cs L9694-9721 `warpCharacter`): character-map move, key
        // switch, tile, facing — the camera listener snaps on the `WARPED` it emits.
        // Mid-sleep the toggle is refused: `beginSleep`'s scheduled callback always lands the farmer on
        // the farmhouse porch when the day rolls, and a warp here would fight that landing mid-fade.
        if (state.sleeping || state.fadeTarget !== 0) return true;
        if (session.activeLocationKey === 'Mine') {
          // Milestone 8: the mine's exit lands on the walkable tile just north of the Mine Entrance
          // Arch (OVERWORLD_LANDMARKS.mineLanding = overworld (28, 93)), facing UP the woods trail —
          // away from the arch (the arch's step-on warp lies one tile SOUTH of the landing).
          session.dispatch({
            type: 'WARP_LOCATION',
            key: OVERWORLD_KEY,
            x: OVERWORLD_LANDMARKS.mineLanding.x,
            y: OVERWORLD_LANDMARKS.mineLanding.y,
            facing: FACING.UP,
          });
          toast('Back at the mine entrance.');
        } else {
          session.dispatch({ type: 'WARP_LOCATION', ...MINE_LOBBY_LANDING });
          toast('Into the mine.');
        }
        return true;
      }
      case 'F5': {
        // Phase 15: the Save/Load slot menu. Mid-sleep the fade owns the day, so the menu is
        // refused like KeyR/KeyM/KeyB. While the menu is open its own raw listener folds first
        // and eats this key (closing itself), so this case only ever runs with the menu closed:
        // `open()` is the whole action. F5 is the browser's reload key — swallow the default for
        // an unmodified press or the farm dies to a page refresh mid-session.
        if (!event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) event.preventDefault?.();
        if (state.sleeping || state.fadeTarget !== 0) return true;
        if (!saveOverlay) return false;
        saveOverlay.open();
        return true;
      }
      case 'F6': {
        // Phase 15: quick-load — the `'auto'` slot (the sleep auto-save's) straight onto the
        // live session, no menu. Same seams as the menu's Load row: the manager's read is
        // read-only and migrating, `importSnapshot` validates before mutating, and the
        // `SNAPSHOT_IMPORTED` listener does the shell's side effects (overlays, camera, pause).
        // A rejected load (no save, corrupt, wrong version) toasts and leaves the farm untouched.
        if (!event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) event.preventDefault?.();
        if (state.sleeping || state.fadeTarget !== 0) return true;
        const manager = session.saveManager;
        if (manager == null || typeof manager.load !== 'function') return false;
        try {
          const envelope = manager.load('auto');
          session.importSnapshot(envelope.payload);
        } catch (err) {
          toast(err?.message ?? 'No save to load.');
        }
        return true;
      }
      case 'KeyQ': {
        // M14 (Q-190): short dodge-step in the held direction (or facing), costing stamina.
        event.preventDefault?.();
        tryDodge();
        return true;
      }
      case 'KeyZ': {
        // M14 (Q-190): lantern-bash — front-arc repel that knocks back + stuns without killing.
        event.preventDefault?.();
        tryLanternBash();
        return true;
      }
      case 'KeyF': {
        // Milestone 2: the lantern latch - the named helper (the strip's lantern
        // tap runs the same seam): `F` flips the lantern any time of day, night, the
        // dark Mine, or high noon, and the persisted bag on `session.state.night.lantern`
        // owns the result.
        return lanternToggle();
      }
      case 'KeyG': {
        // Milestone 2: plant a torch at the facing tile — the demo's one crafted placeable light
        // (Q-144's counterpart: an item you hold and spend, unlike the ward's chalk). The farmer
        // pays one carried torch (`(O)93`, the crafted stack — the id the recipe's output field
        // carries), and the registry's torch burns two nights (`tickPlacedLights` on ADVANCE_DAY).
        // No torch in the pack, the press answers with the hint instead of placing nothing.
        if (state.sleeping || state.fadeTarget !== 0) return true;
        const night = session.state.night;
        if (!night) return false;
        if (countStacks(player.items, TORCH_ITEM_ID) <= 0) {
          toast('You carry no torch — craft one with C (5 stone).');
          return true;
        }
        const tile = player.getToolLocation(null, true); // the facing tile — the same grab a swing reads
        const tx = Math.trunc(tile.x / player.tileSize);
        const ty = Math.trunc(tile.y / player.tileSize);
        // A torch already burning on the facing tile: the pack must not pay for a light that is
        // already there. `placeLight` dedupes by id, but this check runs BEFORE `consumeStacks` so a
        // repeat press on a lit tile never wastes a torch (blocker 3's shell half).
        const lit = night.lightRegistry.lights.some(
          (l) => l.kind === 'torch' && l.locationKey === session.activeLocationKey && l.x === tx && l.y === ty,
        );
        if (lit) {
          toast('A torch is already burning here.');
          return true;
        }
        consumeStacks(player.items, TORCH_ITEM_ID, 1);
        placeLight(night.lightRegistry, {
          locationKey: session.activeLocationKey,
          kind: 'torch',
          x: tx,
          y: ty,
        });
        toast('A torch is planted — it will burn two nights.');
        return true;
      }
      case 'KeyH': {
        // Milestone 2: the chalk ward (Q-144) — the source has no Ward item, so the hotkey is the
        // whole supply chain: free and instant, the farmer draws the ward in chalk at the facing
        // tile. The registry's ward is permanent and hard-tier (5.5 tiles, repels); `tickPlacedLights`
        // never decrements it, and the serializer carries it like any other placed light.
        if (state.sleeping || state.fadeTarget !== 0) return true;
        const night = session.state.night;
        if (!night) return false;
        const tile = player.getToolLocation(null, true);
        placeLight(night.lightRegistry, {
          locationKey: session.activeLocationKey,
          kind: 'ward',
          x: Math.trunc(tile.x / player.tileSize),
          y: Math.trunc(tile.y / player.tileSize),
        });
        toast('A chalk ward is drawn at the tile — the dark keeps its distance.');
        return true;
      }
      case 'KeyO': {
        // Milestone 2: pour the flask — the named helper (the strip's long-press oil
        // action runs the same seam): a carried Lantern Oil (`(O)441`, the forge's
        // supply row) refills `OIL_REFILL` fuel, capped at the lantern's full tank.
        return lanternOil();
      }
      case 'KeyI': {
        // M18 (Q-196): Lantern Sight planning overlay toggle (also a Pause-menu row for touch).
        // Never swallow browser shortcuts (Ctrl+Shift+I DevTools, Ctrl+U view-source, etc.).
        if (event.ctrlKey || event.metaKey || event.altKey) return false;
        event.preventDefault?.();
        toggleLanternSight();
        return true;
      }
      case 'KeyJ': {
        // M18 (Q-196): plant an Ember Brazier on the facing tile (6 Stone + 1 Wood).
        if (event.ctrlKey || event.metaKey || event.altKey) return false;
        event.preventDefault?.();
        placeNetworkLight('brazier');
        return true;
      }
      case 'KeyU': {
        // M18 (Q-196): plant (or rotate) a Reflector Post on the facing tile (4 Stone + 1 Wood).
        if (event.ctrlKey || event.metaKey || event.altKey) return false;
        event.preventDefault?.();
        placeNetworkLight('reflector');
        return true;
      }
      default:
        return false;
    }
  });

  // -------------------------------------------------------------------------
  // Systems (update order matters: time -> player -> work -> crops -> fx -> camera)
  // -------------------------------------------------------------------------

  engine.addSystem(
    {
      id: 'time',
      /**
       * Milestone 2: the day clock, the lantern's burn, and the phase bells — one in-game day per
       * `SECONDS_PER_DAY` real seconds, pausing with the engine. The clock is the single stored minute
       * (`world.clock`, on the FarmWorld instance); `phaseAt` derives the phase and `darknessAt` the
       * darkness from it, so nothing about the night is stored except the lantern bag. The lantern burns
       * every in-game minute it is lit (the Mine is dark at noon to a lit lantern), the 19:30 auto-light
       * latch fires once per day, and each phase change rings its bell once — the curfew bell (dusk) is
       * the one the town doors read (commands.js `WARP_LOCATION`), the rest are atmosphere.
       */
      update(dt) {
        if (state.sleeping) return;
        world.clock += dt * minutesPerSecond;
        // Milestone 6 (Gate-1 Q2/Q6): the curfew bell and the dusk cricket ambient ride the same
        // clock tick. The bell's crossing edge closes the day's latch even when the farmer is
        // indoors (the moment passed — it never re-rings on the way out) and tolls only outdoors;
        // the cricket loop steers off the rules' answer — the shell scans the ACTIVE location's
        // live Hollowed for the silence distance. Both are pure rule calls; the manager renders.
        // The location question goes to the session's ACTIVE location — the farm stands in while
        // nothing is active, the same read every other system makes.
        const loc = session.activeLocation ?? world;
        const minute = world.clock;
        const prevMinute = state.audioPrevMinute;
        const outdoors = loc.isOutdoors === true && !isDarkLocation(session.activeLocationKey);
        const bell = curfewBellEdge({
          prevMinute: state.audioPrevMinute,
          minute,
          isOutdoors: outdoors,
          bellRungToday: state.audioBellRungToday,
        });
        state.audioBellRungToday = bell.bellRungToday;
        state.audioPrevMinute = minute;
        // M17 (Q-195): auto-capture the Night Strip at dusk (18:00), 22:00 and 00:30.
        captureDueNightStripShots(prevMinute, minute);
        if (bell.rung) {
          audio.cue('curfewBell');
          audio.cue('bellEcho'); // Q-193: distant echo of the curfew bell
          ringBellRipple(); // M14 (Q-190): visible bell ripple for muted phones
        }
        // M12 (Q-189): the daily town rituals — Morning Market (7:30-8:30), Diner Lunch Rush
        // (12:00-13:00) and Evening Rush (17:00-18:00). The window receipt toasts once when it
        // opens; the temporary ritual lamp rides the night light pass below for the whole window.
        // Checked BEFORE the eve bell so a clock jump into the rush can never bury the 17:30
        // fog-night / curfew warning (which is the more actionable line).
        const ritual = townRitualAt(minute);
        const ritualKey = ritual?.id ?? null;
        if (ritualKey !== state.townRitualKey) {
          state.townRitualKey = ritualKey;
          if (ritual != null && state.screen === 'playing' && !state.sleeping) toast(ritual.toast);
        }
        // Milestone 9: the 5:30 eve bell — the town closes up and the townsfolk walk home across
        // [1050, 1080), arriving indoors exactly as the 18:00 curfew locks the doors.
        if (curfewEveEdge({ prevMinute, minute })) {
          audio.cue('curfewBell');
          audio.cue('bellEcho'); // Q-193: distant eve-bell echo
          ringBellRipple(); // M14 (Q-190): the 5:30 eve bell gets the same visual ripple
          // M17 (Q-195): the eve-bell warning is the Dusk Forecast's `eve` line (same M10/M13
          // wording for storm/fog, plus the first-night / first-cry / quiet / lifted lines).
          toast(forecastNow().eve);
        }
        audio.setCricket(cricketAmbient({ minute, isOutdoors: outdoors, nearestHollowedTiles: nearestLiveHollowedTiles(loc) }));
        // Q-172: The Wailer is due once per night after midnight (Night 2+, outdoors, Beacon #3 unlit).
        // M16 (Q-194): an echo cycle (New Game+) raises the midnight quota — 1 + min(2, cycle), so
        // 2 Wailers on Echo Cycle 1 and 3 from Cycle 2 on; `wailerSpawnAt` stays the pure due rule.
        const key = session.activeLocationKey;
        const isMineLoc = key === 'Mine' || /^UndergroundMine\d+$/.test(key ?? '');
        const wailerQuota = echoWailerCount(echoCycle(session.state.progression));
        // M16 review fix: a legacy `wailerSpawnedTonight: true` with no count still counts as one
        // Wailer risen (the old once-per-night latch), and an echo cycle only closes the latch once
        // the quota has actually risen.
        const wailerCount = Math.max(state.wailersSpawnedTonight ?? 0, state.wailerSpawnedTonight === true ? 1 : 0);
        const wailerRule = wailerSpawnAt({
          minute,
          daysPlayed: session.state.daysPlayed,
          day1IntroDone: session.state.progression?.day1IntroDone === true,
          beacons: session.state.beacons,
          isOutdoors: outdoors,
          isMine: isMineLoc,
          alreadySpawnedTonight: wailerCount >= wailerQuota,
        });
        if (wailerRule.spawn) spawnMidnightWailer(loc, session.state.night, key);
        // Q-174: adaptive soundtrack — day / night / mine mood plus the monster-proximity threat layer.
        const nearest = nearestLiveMonster(loc);
        audio.setMusic({
          ...soundtrackAt({
            minute,
            isOutdoors: loc.isOutdoors === true && !isMineLoc,
            isMine: isMineLoc,
            nearestMonsterTiles: nearest?.tiles ?? null,
            nearestMonsterArchetype: nearest?.archetype ?? null,
          }),
          // Q-193: dusk variation of the day track during the outdoor amber/dusk window.
          dusk: isDuskDayAt({ minute, isOutdoors: loc.isOutdoors === true && !isMineLoc, isMine: isMineLoc }),
        });
        audio.tickMusic(dt);
        // Milestone 3: the townsfolk re-park off the fresh clock — four actors, four `routineAt`
        // lookups, no per-frame work worth skipping. The sleep path returns above and re-parks in
        // `beginSleep`'s morning callback instead.
        parkTownsfolk();
        // Milestone 9: map discovery — standing on the Overworld reveals nearby markers in the
        // persisted stations bag (a single toast names what was added; the boot tick stays quiet so
        // it never talks over the opening toast).
        if (session.activeLocationKey === OVERWORLD_KEY && session.state.stations != null) {
          const found = discoverAround(session.state.stations.discovered, player.tilePoint.x, player.tilePoint.y);
          if (found.added.length > 0) {
            session.state.stations.discovered = found.discovered;
            const first = markerById(found.added[0]);
            if (first != null && world.clock > DAY_START_MINUTE + 2) {
              toast(found.added.length === 1
                ? `Map updated: ${first.label}.`
                : `Map updated: ${first.label} (+${found.added.length - 1} more).`);
            }
          }
        }
        // Milestone 9: the low-stamina warning (hysteresis: fires under 20% of max, re-arms only
        // once stamina recovers to 40% — or at dawn / reset / load).
        if (!state.lowStaminaTold && player.maxStamina > 0 && player.stamina / player.maxStamina < 0.2) {
          state.lowStaminaTold = true;
          toast('You\'re running on empty. Eat something before the next swing.');
        } else if (state.lowStaminaTold && player.stamina / player.maxStamina >= 0.4) {
          state.lowStaminaTold = false;
        }
        // Milestone 3: the Dusk Tonic's countdown decays with the same in-game minutes the clock
        // advances, and the stat the boost lives in (`player.addedSpeed`) goes back to 0 when it
        // runs out. `paintSwing`'s food branch is the only writer of both.
        if (state.speedBoostMinutesLeft > 0) {
          state.speedBoostMinutesLeft -= dt * minutesPerSecond;
          if (state.speedBoostMinutesLeft <= 0) {
            state.speedBoostMinutesLeft = 0;
            player.addedSpeed = 0;
          }
        }
        // Milestone 2: the lantern burns the in-game minutes elapsed while lit.
        const night = session.state.night;
        if (night) tickLantern(night.lantern, dt * minutesPerSecond);
        // Milestone 2: the phase bells — edge-detected so each rings once. `state.phase` re-syncs on a
        // loaded save (SNAPSHOT_IMPORTED), so a load never rings a bell the farmer was already under.
        const phase = phaseAt(world.clock);
        if (phase !== state.phase) {
          state.phase = phase;
          if (phase === 'amber') toast('Golden hour — the light turns amber.');
          else if (phase === 'dusk') {
            toast('The curfew bell rings — the town doors are locked.');
            // Milestone 5 beat 4: the curfew bell is the one CLOCK-GATED beat edge — on day 1 it
            // puts the last beat on deck regardless of the cursor (beats 1-3 are event/location-
            // driven; the bell is their pacing backstop). Idempotent: a cursor already at 3 stays,
            // and `endDay1` closes the intro for good at the sleep or the 2:00 AM pass-out.
            const p = session.state.progression;
            if (p != null && p.day1IntroDone !== true && session.state.daysPlayed === 1 && (p.beatIndex ?? 0) < 3) {
              p.beatIndex = 3;
            }
          }
          else if (phase === 'night') {
            // M17 (Q-195): the forecast names tonight for the Morning Report and its `nightfall`
            // line is the nightfall toast (storm/fog wording preserved, incl. "Blight-Crawlers").
            const forecast = forecastNow();
            state.nightStats.forecastId = forecast.id;
            state.nightStats.hollowTide = forecast.hollowTide === true; // M20 (Q-198): Sunday-night tide
            toast(forecast.nightfall);
            // Milestone 4 (Q-154): the outdoor raid spawns on the night edge — surface locations
            // only, capped, and cleared again at dawn (the sleep callback) / KeyR / a load.
            spawnNightThreats();
            // M20 (Q-198): the Sunday-night Hollow Tide — the tide Crawler wave + one Hollowed at
            // the treeline, layered on top of the raid (never inside its cap / the Fog-Wave pool).
            if (forecast.hollowTide === true) {
              spawnHollowTide(session.activeLocation ?? world, night, session.activeLocationKey);
            }
          }
        }
        // Milestone 2: the 19:30 auto-light latch (ADVANCE_DAY resets `autoOnFiredToday`). Checked
        // AFTER the phase bells so the lantern's toast — the actionable "you have light now" message —
        // is the one that survives when nightfall fires both; `maybeAutoOn` answers false for a lantern
        // already lit by hand, so a hand-lit bag never re-toasts.
        if (night && maybeAutoOn(night.lantern, world.clock)) toast('Nightfall — the lantern lights itself.');
        // M19 (Q-197): the night's paranoia set-pieces — the Scarecrow Night figure (one attempt
        // per night on the Overworld after dark) and the Storm porch knock's window / tell lines.
        updateParanoiaNight(loc, key, minute, dt);
        if (world.clock >= DAY_END_MINUTE) {
          world.clock = DAY_END_MINUTE;
          // Milestone 4 (Chunk 5): the 2:00 AM pass-out is a Cozy Fail State trigger — it routes
          // through the same fail entry point as the 0-HP collapse, so the penalty and the rescue
          // heal land once and the wake is the porch-at-6:00-AM blackout, not a peaceful sleep.
          triggerCozyFail('passOut');
        }
        state.drift += dt; // Milestone 2: the fog/flicker drift accumulator (freezes with the engine)
        if (state.toastLife > 0) state.toastLife = Math.max(0, state.toastLife - dt);
      },
    },
    0,
  );

  engine.addSystem(
    {
      id: 'work',
      /**
       * The use button, the two clocks a swing is made of, and the hover outline. It runs **after** the
       * farmer's own update (order 10) for the same reason it always did: a keyboard swing aims by facing, and
       * the facing written by this frame's direction keys has to be the one the swing reads. It runs **before**
       * the camera (order 40) so the frame a tool lands on shakes the camera in the same frame it is drawn.
       */
      update(dt, eng) {
        const input = eng.input;
        // Every timing in the tool path is in milliseconds, because the source counts its frames, its charge
        // accumulator and its animation intervals in milliseconds (`toolHold`, `interval`, `ElapsedGameTime`).
        const dtMs = dt * 1000;

        // Step 4 seam (work): every location-shaped question below asks the session's ACTIVE
        // location — the farm until the first warp, then wherever the farmer stands. The farm stands
        // in while nothing is active, so a probe can never read null.
        const loc = session.activeLocation ?? world;

        // Milestone 5/8: the Highway Exit's epilogue trigger — the win's step-on card. Beacon #3
        // lit (the highway open) and the run not yet won, standing on the overworld's SE exit tiles
        // ({@link isHighwayExitTile}: the SE Crash Site road beyond the cleared Fallen Tree) opens
        // the epilogue card ONCE: the `gameWon` flag is the latch (Drive Out and Stay both set it,
        // so neither choice — nor any later reload of the won run — re-triggers), and
        // `epilogueOpen` covers the card being up. The open highway unwires the loop warps, so the
        // warp block below never competes.
        if (
          !state.sleeping && state.fadeTarget === 0 && !state.epilogueOpen
          && session.activeLocationKey === OVERWORLD_KEY
          && session.state.beacons?.mine === true
          && session.state.progression?.gameWon !== true
          && epilogueOverlay != null
          && isHighwayExitTile(player.tilePoint.x, player.tilePoint.y)
        ) {
          epilogueOverlay.open();
        }

        // Milestone 1: step-on warps. The hollow zones carry their transitions in a warp table keyed
        // by tile (doors, zone edges, the highway mist); standing on one runs the same atomic
        // `WARP_LOCATION` the hotkeys dispatch — character-map move, key switch, tile, facing — and
        // the `WARPED` listener snaps the camera. The highway loop's `fade: true` entries wrap the
        // warp in a fade-out schedule: the From-style no-exit beat, and the same shape `beginSleep`
        // uses (fadeTarget -> `schedule` with `freeze` -> warp -> fadeTarget back); the `fx` system
        // keeps the fade alive through the freeze. Gated on sleep/fade so a warp never re-fires while
        // the night or a loop transition already owns the screen — and every landing tile sits clear
        // of the warp tables, so no chain can start.
        if (!state.sleeping && state.fadeTarget === 0 && typeof loc.warpAt === 'function') {
          const warp = loc.warpAt(player.tilePoint.x, player.tilePoint.y);
          if (warp) {
            // Milestone 2: the shared dispatch — the curfew gate (commands.js `WARP_LOCATION`) answers
            // this and the `tryInteract` door branch identically. A town door locked after 18:00 refuses
            // (`WARP_REFUSED`, the listener toasts once per door); the loop's `fade` entries target the
            // unlocked Homestead, so their fade is never refused.
            const land = () => dispatchWarp(warp);
            if (warp.fade) {
              state.fadeTarget = 1;
              // Milestone 6 (Gate-1 Q2): the Highway Loop Warp's wind — the `fade: true` entries
              // are the loop's own marker (schedule name 'hollow-loop'), so the whoosh rides the
              // fade-out start, once per loop transition.
              audio.cue('warpWhoosh');
              eng.schedule(
                450,
                () => {
                  land();
                  state.fadeTarget = 0;
                },
                { name: 'hollow-loop', freeze: true },
              );
            } else {
              land();
            }
          }
        }

        // Kicks of dust while running, anchored to the bounding box's bottom edge. `player.running`
        // is the source's field (`Farmer.cs` L693), written by `setRunning` off the Run key.
        if (player.isMoving() && player.running && Math.random() < dt * 14) {
          // `feetPoint()` is sim pixels and the particle pool is painted in screen space, so the spawn
          // point has to cross that boundary once, here, at spawn time. (The swing effects do the same thing
          // through `tileCenter`.)
          const feet = camera.worldToLogical(player.feetPoint().x, player.feetPoint().y);
          particles.spawn({
            x: feet.x - 2 + Math.random() * 4,
            y: feet.y - 1,
            vx: 0,
            vy: -8 - Math.random() * 10,
            ttl: 0.3,
            color: '#c9b48c',
            size: 2,
          });
        }

        // ------------------------------------------------------------- the use button
        //
        // `Game1` reads the use button twice a frame, and the split is the whole of a tool swing: a **press**
        // runs `pressUseToolButton` (Game1.cs L11564) and a **release** runs `EndUsingTool` (L13003-13005),
        // and the swing — the charge, the animation, the moment the hoe actually touches the ground — lives in
        // between those two lines. `UseTool` resolves to Space *or* Left Mouse, so the button is tested by its
        // two members rather than by the action name, which would fire one click twice. The same reason the
        // movement poll reads the four direction keys individually.
        // Milestone 6 (Gate-1 Q1): the touch tool button folds in here by hand — this
        // system reads the RAW engine input (the merged view serves the farmer's own
        // update), and the Space members OR the virtual Space code the strip's button
        // writes. The left-mouse members are desktop-only: touch mode drops them
        // entirely, so a stale compatibility click can never swing for the thumb.
        // (Fine mode: `touchInput` is empty — the strip is hidden and `hide()` cleared
        // it — so the OR is a no-op there.)
        const touch = touchMode.isTouch;
        let pressed = input.wasKeyPressed('Space') || touchInput.wasKeyPressed('Space');
        let released =
          input.wasKeyReleased('Space') || touchInput.wasKeyReleased('Space');
        let held = input.isKeyDown('Space') || touchInput.isKeyDown('Space');
        if (!touch) {
          pressed = pressed || input.mouseLeftPressed;
          released = released || input.mouseLeftReleased;
          held = held || input.mouseLeftDown;
        }

        // The frame the title card lifts, drop the use button once. A key that dismissed the card was consumed
        // by the raw listener and never reached the polling Sets, so it cannot reappear as a press; a *click*
        // can, because the engine's pointer listener recorded it before the dismissal ran. Without this the
        // same click that started the game would also till the ground under the cursor, and the farmer would
        // face whatever tile the title text was sitting over.
        if (state.swallowUsePress) {
          state.swallowUsePress = false;
          pressed = false;
          // The release half of that click still has to go through, or a held mouse button would look pressed
          // forever; `held` is only read alongside `usingTool`, which is false, so it cannot start a hold.
          held = false;
        }

        // `position` at Game1.cs L11616: the cursor's world pixel while the pointer is over the farm, `null`
        // otherwise. Raw pixels, deliberately — a swing's landing spot is decided by `getToolLocation`, which
        // needs the cursor itself to test the reach and the half-tile-underfoot rule, and passing a tile center
        // would make every click land exactly on a tile corner in the source's numbers.
        // Milestone 6 (Gate-1 Q1): touch aims by facing — `aim = null` routes
        // `interactPixel`/`getToolLocation` to the facing tile, the same answer a
        // keyboard press gets with the pointer outside; the thumb never hovers a cursor.
        const aim = !touch && input.mouse.inside
          ? camera.logicalToWorld(input.mouse.x, input.mouse.y)
          : null;

        // The result channel is cleared before anything can run, so what is read below is always this frame's.
        // `Farmer.useTool` and `Farmer.toolAnimationDone` both publish there because a swing fired from an
        // animation frame has no caller left to hand its answer to.
        player.toolActionResult = null;

        // M14 (Q-190): touch swing buffer. A sword tap from the touch primary that lands while a
        // swing is still busy (usingTool or the toolSwing clock) arms a 260 ms buffer; when the
        // hand frees up the buffered tap fires the next swing immediately.
        const heldToolNow = player.items.items[player.currentToolIndex] ?? null;
        // M14 review nit: only a sword tap arms the swing buffer (and only after the title-card
        // swallow guard above), so non-sword tools can never populate the buffer.
        const touchSwingTap = touch && heldToolNow?.toolType === 'MeleeWeapon'
          && touchInput.wasKeyPressed('Space');
        const swingBusy = player.usingTool || player.toolSwing != null;
        state.touchSwingBufferMs = swingBufferAfterPress({
          bufferMs: state.touchSwingBufferMs,
          pressedNow: touchSwingTap,
          busy: swingBusy,
        });

        if (pressed && !player.usingTool && !player.toolSwing) {
          // Harvest first, and it takes the press over completely (L11617-11629): `canGrabSomethingFromHere` →
          // `terrainFeatures[tile].performUseAction(tile)` → `return true`, three branches before the tool is
          // even looked at (L11680). That is the source for two things the demo used to fake: picking a crop
          // costs no energy, and it happens whatever is in the hand.
          //
          // Then the building branch (L11632-11635): a left click that lands on a building is answered by
          // {@link tryShip} — the shipping bin's click-to-ship — and only a press neither branch took
          // reaches `pressUseTool` (L11680's tool swing). The order is the source's: the grab branch at
          // L11617 runs before `leftClick` at L11632, so a mature crop standing on the bin's raised hit
          // row is picked, not shipped.
          //
          // Step 4 gate: both branches are the farm's — crops and the shipping bin only exist on the
          // farm — so they run only while the active location is the farm; the tool swing runs wherever
          // the farmer stands, and `Farmer.useTool` routes its `doFunction` through `currentLocation`
          // (Farmer.js L1759), so a swing in the mine reaches the mine's stones. The short-circuit order
          // is the source's: harvest is tested first, then the bin, and a press either took never reaches
          // the tool (L11633-11634).
          // M19 (Q-197): harvest + ship are the ACTIVE field location's (Overworld or legacy Farm);
          // the Mine and interiors keep the plain tool/item press.
          const farmTookPress = (loc === world || loc.key === OVERWORLD_KEY) && (tryHarvest(aim) || tryShip(aim));
          // Milestone 4 (Q-152): the held sword's press path is wrapped ONCE per instance so the
          // resolver is the single combat driver — the wrapper replaces `doDamage`'s own
          // `damageMonster` arm, so a swing lands from the resolver and never double-lands. The
          // wrap runs BEFORE `pressUseTool` (the press dispatch reaches `doDamage` synchronously
          // inside it) and is idempotent, so every later press re-checks and moves on.
          if (heldToolNow?.toolType === 'MeleeWeapon') wireSwordDriver(heldToolNow);
          if (!farmTookPress) player.pressUseTool(aim);
        } else if (released && player.usingTool && player.canReleaseTool) {
          // L13003's four conditions, `canReleaseTool` included: `Tool.beginUsing` clears it for a refill
          // (L666) so the release after dipping the can in the pond cannot start a second action behind it.
          player.endUsingTool();
        }

        // ------------------------------------------------------------- the interact button
        //
        // `Keys.X`, the source's action button — the default binding of `Options.actionButton`
        // (Options.cs L728-732), with `KeyE` as the demo's alternate binding (Milestone 1: E is the
        // primary interact/door/inspect key alongside WASD; the title card consumes it pre-start, so
        // the two never collide). `Game1.pressActionButton` gates the press on `!player.UsingTool`
        // (Game1.cs L11280); the demo's `usingTool` covers both halves of a swing, so it is the same
        // gate. The grab tile and the object clause are {@link tryInteract}, the port of
        // L11297-11314 → `tryToCheckAt` → `checkAction` (L11485-11492, GameLocation.cs L7767-7772).
        if ((input.wasKeyPressed('KeyX') || input.wasKeyPressed('KeyE')) && !player.usingTool) {
          tryInteract(aim);
        }

        // Milestone 3: the mouse wheel cycles the hotbar (slots 0-7) — the polling form of the
        // Digit1-8 arm above. Wheel events never reach the raw key listener, so the press edge is
        // polled (`InputManager._mouseEdge`: `wasKeyPressed('MouseWheel')` is true on any frame
        // that accumulated a wheel delta), and the direction is that frame's accumulated sign.
        // Same `usingTool` gate as the digits: a swing in flight keeps its hand.
        if (input.wasKeyPressed('MouseWheel')) {
          const dir = input.mouse.wheelDelta > 0 ? 1 : -1;
          // The shared helper carries the `usingTool` gate and the toast — the same
          // seam the Digit1-8 arm and the DOM strip's slot taps run (Gate-1 Q4).
          selectHotbarSlot((player.currentToolIndex + dir + 8) % 8);
        }

        // Milestone 3: KeyV — browse the counter of a townsfolk standing within a tile. The raw
        // listener ignores the key (it is not in {@link HOTKEY_CODES}), so this poll owns it; the
        // counter's own listener folds first while it is open, and the engine pause keeps this
        // system from running behind it. The dialogue card has no hand-off hook of its own — it
        // closes on Space/Esc first, then V opens the counter: the two presses are the handshake.
        if (input.wasKeyPressed('KeyV')) {
          // The named helper — the touch strip's browse path runs the same seam (Gate-1
          // blocker 4), and the `usingTool` gate lives inside it. The tile lookup is the
          // press's own ({@link interactPixel}): the cursor tile when the pointer is
          // inside and in reach, else the facing/grab tile.
          browseShopNearby(aim);
        }

        // ------------------------------------------------------------- the craft button
        //
        // `KeyC` — the demo's stand-in for the crafting menu, which is out of scope
        // (menus are not ported; the title card is this project's precedent for a
        // screen the source renders as a menu). The source opens the menu through
        // `GameMenu(GameMenu.craftingTab)` (Game1.cs L13406) or
        // `GameLocation.openCraftingMenu` (GameLocation.cs L10751-10754), gated on
        // `player.CanMove` (Game1.cs L13401, L13410); the demo has no menu to open,
        // so the press runs {@link tryCraft} directly behind the same `canMove` gate.
        //
        // The key itself is a host choice, catalogued in quirks: the source's default
        // options bind C to `useToolButton` (Options.cs L311-315), and this demo polls
        // Space as the use button instead (above), which leaves C free.
        if (input.wasKeyPressed('KeyC') && player.canMove) {
          tryCraft();
        }

        // Then the two clocks. The charge accumulator (Game1.cs L13011-13032) only runs while the hold is
        // still open; the swing clock (`FarmerSprite.animateOnce`, L837-891) only runs once a release has
        // started it, and it runs whether or not the key is still down — in the source the release is what
        // began the animation, so holding the key through the swing changes nothing.
        player.tickToolCharge(dtMs, { held: held && player.usingTool });
        player.tickToolSwing(dtMs);

        // M14 (Q-190): consume the touch swing buffer once the previous swing frees the hand.
        {
          const bufferedSwing = swingBufferStep({
            bufferMs: state.touchSwingBufferMs,
            busy: player.usingTool || player.toolSwing != null,
            dtMs,
          });
          state.touchSwingBufferMs = bufferedSwing.bufferMs;
          if (bufferedSwing.fire) {
            state.touchSwingBufferMs = 0;
            if (touch && heldToolNow?.toolType === 'MeleeWeapon') {
              wireSwordDriver(heldToolNow);
              // A buffered tap is a complete press+release: the sword lands on press, and the
              // matched release hands movement back (Q-132's one-swing-per-press lifecycle).
              if (player.pressUseTool(null)) player.endUsingTool();
            }
          }
        }

        if (player.toolActionResult) {
          // Milestone 6 (Gate-1 Q2): the tool-impact cues read the swing result's own hit fields —
          // one dispatch point, the result's shape decides the sound. A hoe that turned dirt is
          // `till`; an axe that met wood is `chop`; a pick that met stone, ore or an object is
          // `clink`. Seeds, the can and a swing at nothing carry no cue (the vocabulary names
          // none), and the sword publishes no result — its slash rides the combat driver below.
          const swingResult = player.toolActionResult;
          // Q-166: an axe swing at a hollow prop tree never sets `hitTree` (that field describes a
          // terrain-feature Tree); the hit rides Axe's object arm, so read the prop back off the
          // aimed tile. `hitObject` on an axe result is the stump's removal; a surviving prop
          // (partial hit, fell, or locked scenery) still carries `kind: 'tree'`.
          const axePropTree = swingResult.hitTree === false
            ? propTreeAt(session.activeLocation ?? world, swingResult.aimedAt)
            : null;
          if ((swingResult.tilled?.length ?? 0) > 0 || swingResult.dirtHoed > 0) audio.cue('till');
          else if (
            swingResult.hitTree === true || swingResult.treeRemoved === true ||
            (swingResult.hitTree === false && (swingResult.hitObject === true || axePropTree != null))
          ) audio.cue('chop');
          else if (
            swingResult.hitStone === true || swingResult.stoneBroken === true ||
            swingResult.hitBoulder === true || swingResult.boulderBroken === true ||
            swingResult.hitObject === true
          ) audio.cue('clink');
          paintSwing(player.toolActionResult);
          player.toolActionResult = null; // consumed, so a long swing never paints the same hit twice
        }

        // Hover highlight, driven straight from the polled pointer. `logicalToWorld` hands back sim px,
        // so the tile math divides by `SIM_TILE` (Phase 11.0).
        // Milestone 6 (Gate-1 Q1): the thumb never hovers — touch mode pins the outline
        // off-map (`tx/ty = -1` answers `state.hover.valid === false` through the
        // existing formula), so no stale desktop cursor tile lingers under the strip.
        const point = touch ? null : camera.logicalToWorld(input.mouse.x, input.mouse.y);
        const hovered = point != null && input.mouse.inside
          ? { tx: Math.floor(point.x / SIM_TILE), ty: Math.floor(point.y / SIM_TILE) }
          : { tx: -1, ty: -1 };
        state.hover.tx = hovered.tx;
        state.hover.ty = hovered.ty;
        // Step 4 seam: the bounds question goes to the active location (`isTileOnMap` reads its map's
        // extent — the same numbers `world.inBounds` answers on the farm), so the outline follows the
        // farmer into the mine instead of testing the farm's rectangle.
        state.hover.valid =
          hovered.tx >= 0 &&
          hovered.ty >= 0 &&
          loc.isTileOnMap(hovered.tx, hovered.ty) &&
          reachable(hovered.tx, hovered.ty);

        // Milestone 3: the `[E]` prompt — the HUD prints `state.promptText` and nothing while it
        // is empty, so the scan clears it first every frame. Both scans read the ONE tile lookup
        // the press does ({@link interactPixel} — the cursor tile when the pointer is inside and
        // in reach, else the facing/grab tile): a townsfolk at that tile answers first (talk, and
        // the V counter browse); otherwise the tile carries the Diner's notice board. The prompt
        // and the press can no longer disagree about which tile the button means.
        state.promptText = '';
        const promptTile = interactPixel(aim, loc);
        const promptTx = Math.trunc(promptTile.x / loc.tileSize);
        const promptTy = Math.trunc(promptTile.y / loc.tileSize);
        const promptInfo = typeof loc.interactableAt === 'function' ? loc.interactableAt(promptTx, promptTy) : null;
        // M20 (Q-198): a faced Harvest Table wins over the townsfolk gathered around it.
        const nearNpc = promptInfo?.kind === 'harvestTable' ? null : npcNearTile(loc, promptTx, promptTy);
        // Touch has no E / V keys: the prompt names the on-screen USE button instead (the counter
        // browse lives on the dialogue card's "Browse shop" button there).
        if (loc.key === OVERWORLD_KEY && state.porchKnock != null
          && promptTx === OVERWORLD_LANDMARKS.farmhouseDoor.x && promptTy === OVERWORLD_LANDMARKS.farmhouseDoor.y) {
          // M19 (Q-197): someone is knocking on the farmhouse door — answering it beats entering.
          state.promptText = touchMode.isTouch ? 'USE: Answer the door' : '[E] Answer the door';
        } else if (nearNpc != null) {
          state.promptText = touchMode.isTouch
            ? `USE: Talk to ${nearNpc.name}`
            : `[E] Talk to ${nearNpc.name} · [V] Browse the counter`;
        } else if (typeof loc.interactableAt === 'function' && loc.interactableAt(promptTx, promptTy)?.kind === 'board') {
          state.promptText = touchMode.isTouch ? 'USE: Read the notice board' : '[E] Read the notice board';
        } else if (typeof loc.interactableAt === 'function' && loc.interactableAt(promptTx, promptTy)?.kind === 'fallenTree') {
          // Q-175: the uprooted Crash Site tree is a real prompt when faced, not a silent prop.
          state.promptText = touchMode.isTouch ? 'USE: Inspect the fallen tree' : '[E] Inspect the fallen tree';
        } else if (loc.key === OVERWORLD_KEY && typeof loc.interactableAt === 'function'
          && loc.interactableAt(promptTx, promptTy)?.kind === 'harvestTable') {
          // M20 (Q-198): the Sunday Harvest Table — share the held produce stack for half again.
          state.promptText = touchMode.isTouch ? 'USE: Share at the Harvest Table' : '[E] Share at the Harvest Table';
        }
      },
    },
    15,
  );

  engine.addSystem(
    {
      id: 'monsters',
      /**
       * Milestone 4: the AI feed. Runs AFTER the location's own tick (order 10 — the farmer moves
       * there, and the archetypes' tagged gate in `Monster.update` keeps them still) and BEFORE
       * the work system (order 15 — a sword swing reads the monsters where this frame left them).
       *
       * The feed is the active location's `characters` filtered to the archetype-tagged monsters:
       * the mine's band plan and the night raid. The untagged GreenSlimes keep the ported chase
       * (`Monster.update`'s full path — Q-153 skips tagged monsters there, so `tickMonsters` is
       * their SOLE timer/movement driver; no double-decay).
       *
       * The worldCtx mirrors the HUD's safety context exactly — the same lantern-light builder
       * (HudLayer.js L262-271), the same `isDarkLocation` and `isOutdoors` reads — plus the
       * GameLocation the AI needs for crops and terrain features. The returned events are
       * feedback only ({@link handleMonsterEvent}); the AI layer already applied every state
       * change (the snuffed torch left the registry, the blighted crop fell).
       */
      update(dt) {
        if (state.sleeping) return; // the day rollover owns the world; the raid freezes with it
        // Milestone 4 (Chunk 5): the 0-HP Cozy Fail trigger. `player.isDowned` is set the moment
        // health floors at 0 (Farmer.takeDamage), and it is checked HERE — before the raid's own
        // `monsters.length === 0` gate below — because a collapse must resolve even on the frame
        // the last monster despawns. `triggerCozyFail` is the single entry point both fail
        // triggers share (the 2:00 AM pass-out lands in the `time` system).
        if (player.isDowned) {
          triggerCozyFail('downed');
          return;
        }
        if (state.resistToastCd > 0) {
          state.resistToastCd = Math.max(0, state.resistToastCd - dt);
        }
        const loc = session.activeLocation ?? world;
        // Milestone 5 (Q-6): the rail watcher melts on approach — under the plan's `meltDistance`
        // it slips back into the pines. Checked BEFORE the feed gate: on a quiet night the watcher
        // is the only monster on the map and the feed would be empty. Gate-2: the watcher's own
        // `currentLocation` (the seam `addCharacter` maintains) must be THIS location — tile
        // coordinates overlap between maps, and the rail only ever spawns on the Homestead porch.
        if (state.railWatcher != null && state.railWatcher.currentLocation === loc) {
          const dx = player.tilePoint.x - state.railWatcher.tilePoint.x;
          const dy = player.tilePoint.y - state.railWatcher.tilePoint.y;
          if (dx * dx + dy * dy < RAIL_MELT_DISTANCE_SQ) meltRailWatcher();
        }
        const monsters = [];
        for (const character of loc.characters) {
          // Milestone 5 (Q-153): the rail watcher never joins the AI feed — it stands its
          // scripted dormant pose outside the tick loop; the melt checks own its exit.
          if (character === state.railWatcher) continue;
          if (character.isMonster === true && character.archetype != null) monsters.push(character);
        }
        if (monsters.length === 0) return;
        const night = session.state.night;
        const lantern = night?.lantern ?? null;
        const lanternLight = lantern?.isOn
          ? {
              x: player.tilePoint.x,
              y: player.tilePoint.y,
              radius: lanternRadius(lantern),
              repels: lanternRepels(lantern),
              tier: 'soft', // the lantern's safety tier — the dim aura is excluded via `repels: false`
            }
          : null;
        const worldCtx = {
          registry: night.lightRegistry,
          locationKey: session.activeLocationKey,
          minute: world.clock,
          lantern: lanternLight,
          // M10: light crops (Moon-Bloom glow / Wick-Reed ward) join every getSafetyState call the
          // monster AI makes — lit crops, Hollowed standoffs and the Wailer's absolute-light check.
          extraLights: cropLightsAt(loc),
          dark: isDarkLocation(session.activeLocationKey),
          indoor: loc.isOutdoors === false,
          location: loc,
          // M13 (Q-192): Fog-Wall Nights make surface Crawlers chase the lit lantern. Night +
          // outdoors only (never leaks into daytime or the Mine).
          fogWall: loc.isOutdoors === true && isFogWallEffectNow(),
          // M19 (Q-197): a real scarecrow on the field wards the crops around it from Crawler blight.
          cropWards: activeCropWards(loc),
        };
        for (const event of tickMonsters(monsters, worldCtx, dt)) {
          handleMonsterEvent(event, loc);
        }
        // Milestone 9: tag every live monster in the active location (Overworld raids and Mine
        // bands alike) with its proximity telegraph for paintMonsterArt — 0 outside the archetype's
        // danger band, 0.5..1 inside it. A plain number read by the painter, never combat state.
        const ftx = player.tilePoint.x;
        const fty = player.tilePoint.y;
        for (const monster of monsters) {
          // M19 (Q-197): a disguised Scarecrow Mimic shows no danger telegraph — the red warning
          // would give the mimic away before the farmer ever reads the tell.
          monster.threatTelegraph = monster.archetype === 'scarecrowMimic' && monster.disguised === true
            ? 0
            : telegraphFor(
                monster.archetype,
                Math.hypot(monster.tilePoint.x - ftx, monster.tilePoint.y - fty),
              );
          // The painter's pulse phase rides the shell's real-time drift (state.drift, the same clock
          // the HUD's curfew pulse breathes on) so even a stationary monster's warning ring pulses.
          monster.threatPulse = 0.5 + 0.5 * Math.sin(state.drift * 9 + (monster.position?.x ?? 0) * 0.01);
    // Q-167: the real-time clock for the 4-frame monster_anim loop (paintMonsterArt reads it).
    monster.animTime = state.drift;
        }
        // M19 (Q-197): the Wisp-Lure gutter tell / Scarecrow Mimic head-turn tell + first-time hints.
        tagParanoiaTells(loc, monsters);
      },
    },
    12,
  );

  /** M13 (Q-192): the active mine floor number, or null outside a shaft. */
  function activeMineLevel() {
    const key = session.activeLocationKey;
    if (typeof key === 'string') {
      const match = /^UndergroundMine(\d+)$/.exec(key);
      if (match) return Number(match[1]);
    }
    const loc = session.activeLocation;
    return Number.isInteger(loc?.mineLevel) ? loc.mineLevel : null;
  }

  /**
   * M13 (Q-192): F14's light-reactive guardian. Promotes a live Deep-Dweller on the floor (or
   * spawns one at the room's guardian tile when the band rolled none) and wraps its takeDamage so
   * light pierces its shell (1.5×) while shadow armours it (0.5×). Idempotent per monster.
   */
  function wireLightGuardian(guardian) {
    if (guardian == null || guardian.lightReactiveWired === true) return guardian;
    guardian.lightReactive = true;
    guardian.lightReactiveWired = true;
    const baseTakeDamage = guardian.takeDamage.bind(guardian);
    guardian.takeDamage = (damage, xTraj, yTraj, isBomb, addedPrecision, who, hitContext) => {
      // M13 review fix: respect the lantern's actual radius/fuel by letting getSafetyState merge the
      // lantern light (with tier/repels) instead of treating any lit lantern as exposing anywhere.
      const night = session.state.night;
      const registry = night?.lightRegistry ?? null;
      const lantern = night?.lantern ?? null;
      const key = session.activeLocationKey;
      let exposed = false;
      if (registry != null) {
        const extraLights = [];
        if (lantern?.isOn === true && (Number(lantern.fuel) || 0) > 0) {
          extraLights.push({
            x: player.tilePoint.x,
            y: player.tilePoint.y,
            radius: lanternRadius(lantern),
            kind: 'lantern',
            tier: 'soft',
            repels: lanternRepels(lantern),
          });
        }
        exposed = getSafetyState(registry, key, guardian.tilePoint.x, guardian.tilePoint.y, { extraLights }).tier !== 'none';
      }
      if (!exposed && state.guardianHintCd <= 0) {
        // M13 review fix: 6,000 ms (the system decays guardianHintCd by dtMs, not seconds).
        state.guardianHintCd = 6000;
        toast('The dark shields the guardian — shine a light on it.');
      }
      return baseTakeDamage(lightGuardianDamage(damage, exposed), xTraj, yTraj, isBomb, addedPrecision, who, hitContext);
    };
    return guardian;
  }

  function ensureLightGuardian(loc) {
    if (loc == null || !Array.isArray(loc.characters)) return null;
    // M13 review fix: latch once per shaft instance — killing the guardian (or any band
    // Deep-Dweller promoted to it) must never respawn a fresh one every frame.
    if (loc._lightGuardianSeeded === true) return loc._lightGuardian && loc._lightGuardian.health > 0 ? loc._lightGuardian : null;
    let guardian = loc.characters.find((c) => c != null && c.isMonster === true && c.lightReactive === true && c.health > 0);
    if (guardian == null) {
      guardian = loc.characters.find((c) => c != null && c.isMonster === true && c.archetype === 'deepDweller' && c.health > 0);
    }
    if (guardian == null) {
      guardian = new DeepDweller({
        game1Random: loc.mineRandom ?? loc.game1Random ?? null,
        mineMonster: true,
      });
      const tile = GUARDIAN_ROOM.guardianTile;
      guardian.setTilePosition(tile.x, tile.y);
      if (typeof loc.addCharacter === 'function') loc.addCharacter(guardian);
      guardian._refreshCache?.();
    }
    loc._lightGuardianSeeded = true;
    loc._lightGuardian = guardian;
    wireLightGuardian(guardian);
    return guardian;
  }

  engine.addSystem(
    {
      id: 'signatureNights',
      /**
       * M13 (Q-192): the shell-side signature-night stage manager. Runs after the monster feed
       * (order 12) and before combat feel (14): storm/flags + lightning pulses, Night-2 first cry,
       * Night-1 watcher whisper/flinch pulses, and the four deeper-mine pressure rooms (F7 bridge,
       * F8 pitch dark via the light pass, F13 relic claim, F14 light-reactive guardian).
       */
      update(dt) {
        if (state.sleeping) return;
        const dtMs = dt * 1000;
        const loc = session.activeLocation ?? world;
        const sig = signatureNightNow();
        // M13 review fix: runtime flags are NIGHT-gated (isNight), never the calendar alone — no
        // storm rain/lightning at 6 AM and no fog-wall veil/lantern-chasing in daylight.
        state.stormActive = sig.storm && isNight(world.clock);
        state.fogWallActive = sig.fogWall && isNight(world.clock);
        if (state.torchFlickerMs > 0) state.torchFlickerMs = Math.max(0, state.torchFlickerMs - dtMs);
        if (state.watcherWhisperMs > 0) state.watcherWhisperMs = Math.max(0, state.watcherWhisperMs - dtMs);
        if (state.watcherFlinchMs > 0) state.watcherFlinchMs = Math.max(0, state.watcherFlinchMs - dtMs);
        if (state.guardianHintCd > 0) state.guardianHintCd = Math.max(0, state.guardianHintCd - dtMs);
        if (state.lightningFlash > 0) state.lightningFlash = Math.max(0, state.lightningFlash - dt * 2.8);

        // Storm Night: deterministic lightning flashes + thunder while outdoors and night.
        if (state.stormActive && loc.isOutdoors === true) {
          state.lightningTimerMs -= dtMs;
          if (state.lightningTimerMs <= 0) {
            const day = session.state.daysPlayed ?? 1;
            state.lightningTimerMs = 4200 + ((day * 977 + Math.floor(state.drift * 10)) % 3600);
            // Reduced motion: thunder still sounds, but no strobing full-screen flash or shake.
            state.lightningFlash = reducedMotion() ? 0 : 1;
            audio.cue('thunder', { volume: 0.45 });
            if (!reducedMotion()) camera.shake = Math.max(camera.shake, 0.35);
          }
        } else if (!state.stormActive) {
          state.lightningTimerMs = 3200;
        }

        // Night 2 — the first Wailer cry at nightfall, with a torch-flicker beat.
        if (isFirstCryNow() && isNight(world.clock) && state.firstCryDoneDay !== session.state.daysPlayed) {
          state.firstCryDoneDay = session.state.daysPlayed;
          state.torchFlickerMs = FIRST_CRY.torchFlickerMs;
          audio.cue('wailerScream', { volume: FIRST_CRY.volume });
          toast('Far past the treeline, something cries for the first time. The torches gutter.');
        }

        // Night 1 — the watcher whispers and flinches as the farmer nears, but never moves.
        const watcher = state.railWatcher;
        if (watcher != null && watcher.currentLocation === loc) {
          state.watcherElapsedMs += dtMs;
          // M13 review fix: the rail watcher is skipped by the monsters feed, so set the animTime
          // the painter's flinch offset reads (and honour reduced motion for the shudder).
          watcher.animTime = state.drift;
          if (watcher.flinch > 0) watcher.flinch = Math.max(0, watcher.flinch - dt * 2);
          const dist = Math.hypot(watcher.tilePoint.x - player.tilePoint.x, watcher.tilePoint.y - player.tilePoint.y);
          const pulse = watcherWhisperPulse({ elapsedMs: state.watcherElapsedMs, distanceTiles: dist, stage: WATCHER_STAGE });
          if (pulse.pulse != null && pulse.pulse !== state.watcherWhisperPulse) {
            state.watcherWhisperPulse = pulse.pulse;
            state.watcherWhisperMs = WATCHER_STAGE.whisperPulseMs;
            state.watcherFlinchMs = WATCHER_STAGE.flinchMs;
            watcher.flinch = reducedMotion() ? 0 : 1;
            audio.cue('watcherWhisper', { volume: 0.55 });
            if (!state.watcherHinted) {
              state.watcherHinted = true;
              toast('A dry whisper drifts from the treeline — the watcher flinches, but does not move.');
            }
          }
        } else {
          state.watcherElapsedMs = 0;
          state.watcherWhisperPulse = null;
        }

        // Deeper-mine pressure rooms (F7 bridge, F8 pitch dark, F13 relic, F14 guardian).
        const level = activeMineLevel();
        const room = level == null ? null : pressureRoomAt(level);
        const roomKey = room == null ? '' : `${session.activeLocationKey}|${room.id}`;
        if (roomKey !== state.pressureRoomKey) {
          state.pressureRoomKey = roomKey;
          state.bridgeMs = 0;
          state.bridgeWarned = false;
          state.bridgeQuake = false;
          // M13 review fix: the F13 relic claim persists on the cached shaft instance, so leaving
          // and re-entering F13 the same day cannot re-grant the reward; a fresh shaft resets it.
          state.relicClaimed = room?.id === 'relicRoom' && loc._relicClaimed === true;
          state.relicWarned = false;
          if (room != null) toast(room.hint);
        }
        if (room == null) return;
        if (room.id === 'collapsingBridge') {
          state.bridgeMs += dtMs;
          if (bridgeCollapseDue(state.bridgeMs, BRIDGE_ROOM)) {
            const onSpan = isOnBridgeSpan(player.tilePoint, BRIDGE_ROOM);
            if (onSpan) {
              if (player.canBeDamaged()) player.takeDamage(BRIDGE_ROOM.damage, false, null);
              camera.shake = Math.max(camera.shake, 1.6);
              const feet = camera.worldToLogical(player.feetPoint().x, player.feetPoint().y);
              particles.burst(feet.x, feet.y, '#b8b0a0', 14, 52);
              toast('The stone bridge gives way — you scramble clear!');
            } else {
              toast('Behind you, the old bridge crashes into the dark.');
              camera.shake = Math.max(camera.shake, 0.4);
            }
            state.bridgeMs = 0;
            state.bridgeWarned = false;
            state.bridgeQuake = false;
          } else if (!state.bridgeWarned && bridgeQuakeAt(state.bridgeMs, BRIDGE_ROOM)) {
            state.bridgeWarned = true;
            state.bridgeQuake = true;
            toast('The south span groans — it will not hold much longer!');
            camera.shake = Math.max(camera.shake, 0.45);
          }
        } else if (room.id === 'relicRoom') {
          const alive = (loc.characters ?? []).filter((c) => c != null && c.isMonster === true && c.health > 0).length;
          const near = Math.abs(player.tilePoint.x - room.relicTile.x) <= room.claimRadius
            && Math.abs(player.tilePoint.y - room.relicTile.y) <= room.claimRadius;
          if (!near) {
            state.relicWarned = false;
          } else if (!state.relicClaimed) {
            if (!relicClaimReady({ aliveMonsters: alive, claimed: state.relicClaimed })) {
              if (!state.relicWarned) {
                state.relicWarned = true;
                toast('The relic is sealed while the chamber guardians stir.');
              }
            } else {
              // M13 review fix: never destroy the items on a full pack — check room first and leave
              // the relic unclaimed (the gold is also withheld until everything fits).
              const outputs = Object.fromEntries(room.reward.items.map((item) => [item.itemId, item.stack]));
              if (!hasRoomForOutputs(player.items, player.maxItems, outputs, {})) {
                if (!state.relicWarned) {
                  state.relicWarned = true;
                  toast('Your pack is full — the relic waits.');
                }
              } else {
                state.relicClaimed = true;
                loc._relicClaimed = true;
                player.money = (player.money ?? 0) + room.reward.gold;
                for (const item of room.reward.items) {
                  const made = createDebrisItem(item.itemId, item.stack);
                  if (made != null) player.addItemToInventoryBool(made);
                }
                audio.cue('pickup');
                camera.shake = Math.max(camera.shake, 0.5);
                const center = camera.worldToLogical(
                  (room.relicTile.x + 0.5) * (loc.tileSize ?? SIM_TILE),
                  (room.relicTile.y + 0.5) * (loc.tileSize ?? SIM_TILE),
                );
                particles.burst(center.x, center.y, '#ffe89a', 16, 54);
                toast(`The relic answers your lantern — ${room.reward.gold}g and 2 Shadow Dust.`);
              }
            }
          }
        } else if (room.id === 'lightGuardian') {
          ensureLightGuardian(loc);
        }
      },
    },
    13,
  );

  engine.addSystem(
    {
      id: 'atmosphere',
      /**
       * M15 (Q-193): ambience-bed steering (wind/fog/diner/beacon from pure `ambienceAt`) and the
       * contextual first-time tips (pure `firstTimeTipFor`, once per session, 5 s cooldown, only
       * when no important toast is currently on screen).
       */
      update(dt) {
        const loc = session.activeLocation ?? world;
        const key = session.activeLocationKey ?? '';
        const isMine = key === 'Mine' || /^UndergroundMine\d+$/.test(key);
        const isOutdoors = loc.isOutdoors === true;
        const minute = world.clock;
        const raining = session.state.isRaining === true || session.state.isGreenRain === true;
        const storming = state.stormActive === true;
        const foggy = state.fogWallActive === true;
        const distanceToDinerTiles = key === OVERWORLD_KEY
          ? Math.hypot(player.tilePoint.x - OVERWORLD_LANDMARKS.dinerDoor.x, player.tilePoint.y - OVERWORLD_LANDMARKS.dinerDoor.y)
          : Infinity;
        const amb = ambienceAt({
          locationKey: key, isOutdoors, isMine, minute, raining, storming, foggy,
          distanceToDinerTiles,
          beaconNear: beaconNear(),
          litBeacons: beaconsLitCount(),
        });
        audio.setAmbience({ wind: amb.wind, fog: amb.fog, diner: amb.diner, beacon: amb.beacon });
        audio.tickAmbience(dt);

        if (state.screen !== 'playing' || state.sleeping) return;
        const dtMs = dt * 1000;
        if (state.tipCooldownMs > 0) state.tipCooldownMs = Math.max(0, state.tipCooldownMs - dtMs);
        state.tipTimerMs += dtMs;
        if (state.tipTimerMs < 750) return;
        state.tipTimerMs = 0;
        if (state.tipCooldownMs > 0 || state.toastLife > 0.5) return;
        const lantern = session.state.night?.lantern ?? null;
        let nearUnlitBeacon = false;
        for (const b of HOLLOW_BEACON_LIGHTS) {
          if (b.key !== key) continue;
          if (isBeaconLit(session.state.beacons, b.beaconId)) continue;
          if (Math.hypot(b.x - player.tilePoint.x, b.y - player.tilePoint.y) <= 4) { nearUnlitBeacon = true; break; }
        }
        const nearest = nearestLiveMonster(loc);
        const tip = firstTimeTipFor({
          seen: state.tipsSeen,
          nightOutdoors: isOutdoors && !isMine && isNight(minute),
          threatNear: nearest != null && nearest.tiles <= 6,
          nearUnlitBeacon,
          lanternLow: lantern?.isOn === true && (Number(lantern.fuel) || 0) <= 25,
          raining: isOutdoors && (raining || storming),
          inMine: activeMineLevel() != null,
          day1IntroDone: session.state.progression?.day1IntroDone === true,
        });
        if (tip != null) {
          state.tipsSeen[tip.id] = true;
          state.tipCooldownMs = 5000;
          toast(tip.text);
        }
      },
    },
    16,
  );

  engine.addSystem(
    {
      id: 'combatFeel',
      /**
       * M14 (Q-190): the dodge-step movement + cooldown timers and the contact-damage latch.
       * Runs after the farmer's own update (order 10) so a dodge burst adds to this frame's
       * position, and before the work system (order 15) which consumes the hotkeys' dodge/buffer
       * state.
       */
      update(dt) {
        if (state.sleeping) return;
        const dtMs = dt * 1000;
        if (state.dodgeCooldownMs > 0) state.dodgeCooldownMs = Math.max(0, state.dodgeCooldownMs - dtMs);
        if (state.lanternBashCooldownMs > 0) {
          state.lanternBashCooldownMs = Math.max(0, state.lanternBashCooldownMs - dtMs);
        }
        if (state.dodgeMs > 0) {
          const loc = session.activeLocation ?? world;
          if (state.fadeTarget !== 0) {
            state.dodgeMs = 0;
          } else {
            const stepMs = Math.min(state.dodgeMs, dtMs);
            const mx = state.dodgeVx * (stepMs / 1000);
            const my = state.dodgeVy * (stepMs / 1000);
            const box = player.getBoundingBox();
            const nextBox = { x: box.x + mx, y: box.y + my, width: box.width, height: box.height };
            const tileSize = loc.tileSize ?? SIM_TILE;
            const cx = Math.floor((nextBox.x + nextBox.width / 2) / tileSize);
            const cy = Math.floor((nextBox.y + nextBox.height / 2) / tileSize);
            const onMap = typeof loc.isTileOnMap === 'function' ? loc.isTileOnMap(cx, cy) : true;
            if (onMap && !loc.isCollidingPosition(nextBox, player)) {
              player.position.x += mx;
              player.position.y += my;
              player._refreshCache();
            } else {
              state.dodgeMs = 0; // a wall or map edge ends the burst early — no phasing
            }
            state.dodgeMs = Math.max(0, state.dodgeMs - stepMs);
          }
        }
        // M14 (Q-190): shell-driven lantern-bash slide. Runs even though the target is stunned
        // (its own AI/movePosition is frozen), respecting map bounds + collisions, so the repel
        // visibly shoves the monster ~1.85 tiles over 180 ms instead of freezing it in place.
        if (state.bashSlides.length > 0) {
          for (const slide of state.bashSlides) {
            const m = slide.monster;
            const mLoc = m?.currentLocation ?? session.activeLocation ?? world;
            if (m == null || !(m.health > 0) || slide.msLeft <= 0) {
              slide.msLeft = 0;
              continue;
            }
            const stepMs = Math.min(slide.msLeft, dtMs);
            const mx = slide.vx * (stepMs / 1000);
            const my = slide.vy * (stepMs / 1000);
            const box = m.getBoundingBox();
            const nextBox = { x: box.x + mx, y: box.y + my, width: box.width, height: box.height };
            const tileSize = mLoc.tileSize ?? SIM_TILE;
            const cx = Math.floor((nextBox.x + nextBox.width / 2) / tileSize);
            const cy = Math.floor((nextBox.y + nextBox.height / 2) / tileSize);
            const onMap = typeof mLoc.isTileOnMap === 'function' ? mLoc.isTileOnMap(cx, cy) : true;
            if (onMap && !mLoc.isCollidingPosition(nextBox, m)) {
              m.position.x += mx;
              m.position.y += my;
              m._refreshCache?.();
            } else {
              slide.msLeft = 0;
            }
            slide.msLeft = Math.max(0, slide.msLeft - stepMs);
          }
          state.bashSlides = state.bashSlides.filter((slide) => slide.msLeft > 0);
        }
        // Hurt haptic + screen punch when contact damage lowers health: monster hits land inside
        // Player.update's Farmer.checkDamage, so the health read is the common feedback seam.
        if (Number.isFinite(player.health)) {
          if (state.lastHealth > 0 && player.health < state.lastHealth) {
            const lost = state.lastHealth - player.health;
            // M17 review fix: only outdoor NIGHT damage belongs to the Morning Report — a daytime
            // Mine hit (or an indoor stumble) must not trigger a phantom night report or inflate
            // the night grade.
            const hurtLoc = session.activeLocation ?? world;
            if (isNight(world.clock) && hurtLoc.isOutdoors === true) state.nightStats.hitsTaken += 1;
            haptic('hurt');
            state.hitFlash = Math.max(state.hitFlash, 0.65);
            camera.shake = Math.max(camera.shake, Math.min(1.6, 0.9 + lost * 0.02));
          }
          state.lastHealth = player.health;
        }
      },
    },
    14,
  );

  engine.addSystem(
    {
      id: 'fx',
      update(dt) {
        // Milestone 7: reduced motion drops the decorative movement (shake + particle spray)
        // without touching the functional transitions — the day-end fade below still runs, and
        // its scheduled callbacks are untouched (Gate-1 nit).
        if (reducedMotion()) {
          particles.clear();
          camera.shake = 0;
          // M14 review nit: hit flash is decorative motion feedback too — honour reduced motion.
          state.hitFlash = 0;
        }
        particles.update(dt);
        camera.shake = Math.max(0, camera.shake - dt * 22);
        // M14 (Q-190): transient combat-feel timers decay on the real-time drift clock.
        if (state.hitFlash > 0) state.hitFlash = Math.max(0, state.hitFlash - dt * 3.4);
        if (state.swingFx != null) {
          state.swingFx.ms = Math.max(0, state.swingFx.ms - dt * 1000);
          if (state.swingFx.ms <= 0) state.swingFx = null;
        }
        if (state.lanternBashFx != null) {
          state.lanternBashFx.ms = Math.max(0, state.lanternBashFx.ms - dt * 1000);
          if (state.lanternBashFx.ms <= 0) state.lanternBashFx = null;
        }
        if (state.bellRippleMs > 0) state.bellRippleMs = Math.max(0, state.bellRippleMs - dt * 1000);
        // Fade keeps running through `freezeControls`, otherwise the sleep wipe would stall at
        // half black while the scheduled day rollover waits for control to return.
        state.fade += (state.fadeTarget - state.fade) * smoothing(9, dt);
        if (Math.abs(state.fadeTarget - state.fade) < 0.01) state.fade = state.fadeTarget;
      },
      ignoreFreeze: true,
    },
    30,
  );

  engine.addSystem(
    {
      id: 'camera',
      update(dt, eng) {
        // The farmer stays centred in whatever the visible area is, and in fill mode that area changes
        // size with the zoom: zooming out widens the view and the camera re-centres against the new extent
        // through the same two lines, with no zoom-specific maths anywhere. The camera runs in sim px, so
        // the logical window is widened by `PIXEL_ZOOM` first (Phase 11.0).
        const center = player.center();
        const targetX = center.x - (eng.view.logicalWidth * PIXEL_ZOOM) / 2;
        const targetY = center.y - (eng.view.logicalHeight * PIXEL_ZOOM) / 2;
        camera.x += (targetX - camera.x) * smoothing(6.5, dt);
        camera.y += (targetY - camera.y) * smoothing(6.5, dt);
        // Step 4 seam: the clamp reads the active location's bounds (through `camera.bounds`), not
        // the farm's — the view follows the farmer into the mine.
        camera.clamp(eng.view);
        camera.applyOffset();
        // Milestone 8: the engine clamp runs BEFORE the shake offset, so at a map border the
        // offset could reveal void past the edge. Clamp the shake offset itself against the same
        // bounds (pure shell helper; engine/Camera.js untouched; small centred maps keep their
        // wobble) before the viewport is published — worldToLogical, the terrain blit, the
        // sprites and the lights all read the same offset.
        if (camera.bounds) clampShakeOffset(camera, camera.bounds(), eng.view);

        syncViewport(eng);
      },
      // Menus and dialogue normally freeze the camera with the player; keep it live so the
      // paused screen still frames the farmer.
      ignoreFreeze: true,

      onResize(eng) {
        camera.clamp(eng.view);
      },
    },
    40,
  );

  // -------------------------------------------------------------------------
  // Movement + work rules
  // -------------------------------------------------------------------------

  /**
   * Whether a swing may land on a tile — which is **not** the same question as how far the aim pixel sits past
   * the bounding box. `Utility.withinRadiusOfPlayer(x, y, 1, player)` (Utility.cs L4118-4126) is the reach rule
   * the source actually applies to a click, and `Character.aimIsReachable` is its port: one tile of Chebyshev
   * distance from the tile the farmer stands on, measured in tiles rather than pixels so it cannot drift
   * with the tile scale the way a pixel radius would.
   *
   * Only the hover outline uses it any more. A swing does not: `Character.getToolLocation` (L1193-1241) falls
   * back to the facing offset when the aim fails this test, so clicking past arm's length does not refuse, it
   * swings at the tile being faced — which is exactly what it does in the shipped game.
   *
   * @param {number} tx @param {number} ty
   * @returns {boolean} true when the tile is close enough to work
   */
  function reachable(tx, ty) {
    return player.aimIsReachable({ x: tx * SIM_TILE + SIM_TILE / 2, y: ty * SIM_TILE + SIM_TILE / 2 }, 1);
  }

  /**
   * Milestone 3: the townsfolk actor standing within `radius` tiles (Chebyshev — the door-tile
   * distance) of tile (tx, ty) in `loc`: the talk/browse scan. Only `isNpc` characters answer —
   * the farmer and the mine's slimes never match — and the tile maths divides the actor's sim-pixel
   * position by {@link SIM_TILE}, the same conversion `parkTownsfolk` writes it in.
   * @param {object} loc the active location
   * @param {number} tx @param {number} ty
   * @param {number} [radius=1]
   * @returns {object|null} the actor, or null
   */
  function npcNearTile(loc, tx, ty, radius = 1) {
    for (const character of loc.characters ?? []) {
      if (!character || character.isNpc !== true) continue;
      const cx = Math.floor(character.position.x / SIM_TILE);
      const cy = Math.floor(character.position.y / SIM_TILE);
      if (Math.abs(cx - tx) <= radius && Math.abs(cy - ty) <= radius) return character;
    }
    return null;
  }

  /**
   * Milestone 3 (round-2 fix): the ONE pixel lookup the interact button means — the cursor tile
   * when the pointer is visible and within reach, else the facing/grab tile (the L11297-11303
   * form `Game1.pressActionButton` resolves through `GetGrabTile()`). `tryInteract`, the `[E]`
   * prompt and the KeyV counter browse all read this, so the prompt can never advertise a talk or
   * a board that the press would answer from a different tile.
   * @param {object|null} aim the pointer's world point (null when the pointer is outside the canvas)
   * @param {object} loc the active location
   * @returns {object} a world pixel — `aim` itself, or the grab tile's pixel
   */
  function interactPixel(aim, loc) {
    if (aim) {
      const tx = Math.trunc(aim.x / loc.tileSize);
      const ty = Math.trunc(aim.y / loc.tileSize);
      if (reachable(tx, ty)) return aim;
    }
    return player.getToolLocation(null, true); // L11302 → `GetGrabTile()` (Character.cs L1167-1178)
  }

  /**
   * Milestone 3: is a location's door locked at this minute? The curfew gate's own arithmetic —
   * `doorLockMinute` with the persisted Late-Night Kitchen perk — mirrored here so a knock on a
   * locked door and the refused warp behind it never disagree. A location that is not
   * `curfewLocked` (the farmhouse) is never locked.
   * @param {string} locationKey an interior key
   * @returns {boolean}
   */
  function doorIsLocked(locationKey) {
    if (session.locations.get(locationKey)?.curfewLocked !== true) return false;
    const lateKitchen = hasPerk(session.state.errands ?? { completed: [] }, 'lateNightKitchen');
    return world.clock >= doorLockMinute(locationKey, lateKitchen);
  }

  /**
   * Milestone 3: the townsfolk who is indoors behind `locationKey` at this minute — the knocker
   * the locked-door pool speaks for. Each routine parks exactly one indoors per evening; the
   * zones and the farmhouse answer null.
   * @param {string} locationKey an interior key the door's warp targets
   * @returns {string|null} a townsfolk id
   */
  function lockedDoorNpc(locationKey) {
    for (const id of TOWNSFOLK_IDS) {
      const spot = routineAt(TOWNSFOLK[id], world.clock);
      if (spot.state === 'indoor' && spot.location === locationKey) return id;
    }
    return null;
  }

  /**
   * The harvest branch of `Game1.pressUseToolButton` (Game1.cs L11617-11629), which runs **before** the tool is
   * consulted and leaves the press as soon as it takes the click. `Utility.canGrabSomethingFromHere`
   * (Utility.cs L5232) asks whether the aimed tile has anything pickable on it; in this farm that means a
   * `HoeDirt` whose crop answers `readyForHarvest()`, which is the whole test in the source
   * (HoeDirt.cs L443-462 → `Crop.readyForHarvest`).
   *
   * The ordering is what makes picking feel different from swinging, and all three consequences are the
   * source's, not the demo's:
   *   - it costs **no stamina**, because `DoFunction` is never reached;
   *   - it happens **whatever is in the hand**, so a hoe in slot 1 still picks a mature parsnip;
   *   - it **does not turn the farmer**, because `FacingDirection` is written eighty lines later (L11699-11701),
   *     in the tool branch this `return` skips past.
   *
   * The `Bush` case and the `Object` case of `canGrabSomethingFromHere` — a bush berry, or a forage item and a
   * chest being picked up — are not ported: bushes do not exist in Harvest Hollow yet, and picking an object up
   * is inventory work.
   *
   * @param {{ x: number, y: number }|null} aim the cursor's world pixel, or `null` for a keyboard swing
   * @returns {boolean} true when this press was a pick, i.e. no tool swing may start
   */
  function tryHarvest(aim) {
    // L11616: the cursor's pixel when the pointer is visible, otherwise `GetToolLocation()` — which with a
    // zeroed `lastClick` answers with the facing offset, so a keyboard pick takes the tile being faced.
    // M19 (Q-197): the crop lookup asks the ACTIVE location (the unified Overworld is the real field;
    // the legacy FarmWorld stays the fallback while nothing is active).
    const loc = session.activeLocation ?? world;
    const pixel = aim ?? player.getToolLocation(null, true);
    const ts = loc.tileSize ?? SIM_TILE;
    const tx = Math.trunc(pixel.x / ts);
    const ty = Math.trunc(pixel.y / ts);

    const dirt = typeof loc.getTerrainFeatureAt === 'function' ? loc.getTerrainFeatureAt(tx, ty) : null;
    if (!dirt?.readyForHarvest?.()) return false;

    const data = Crop.tryGetData(dirt.crop?.seedIndex);
    const gamble = dirt.crop?.gamble;
    // M19 (Q-197): a Duskbell's harvest depends on its resolved overnight gamble (safe Duskbell /
    // Duskbell Bloom / Hollow Husk); every other crop answers null here and keeps the data row.
    const gambleHarvest = duskHarvestFor(dirt.crop?.seedIndex, gamble);
    // Milestone 5: the night-harvest gate — the pure predicate (`js/crops/harvestGates.js`) runs
    // BEFORE the engine's harvest arm (Q-148 discipline: Crop.js and the engine are never touched
    // for this). A `nightHarvestOnly` crop (Moon-Bloom) refuses the pick before nightfall with its
    // own reason; the plant stays in the dirt. Gate-2: the refused press is SWALLOWED — the crop
    // already passed the `readyForHarvest()` check above, so a fall-through tool swing would let
    // the Pickaxe/Axe heavy hitters (`HoeDirt.isHeavyHitter`) destroy the mature bloom the toast
    // just promised is protected until dark. Uprooting an UNripe crop is untouched: those answer
    // false at the `readyForHarvest` check and still fall through to the Hoe's own sweep.
    if (!canHarvestCrop(data, world.clock)) {
      toast(harvestBlockReason(data, world.clock) ?? 'The crop is not ready.');
      return true; // the press was spent on the bloom — no tool swing may start behind the toast
    }
    // L11627 is the entire pick: `terrainFeature.performUseAction(tile)`. The crop leaves the dirt inside that
    // call (`Crop.performUseAction` → `destroyCrop(false)` for a `Grab` crop), which is why there is no
    // `destroyCrop` here.
    dirt.performUseAction({ x: tx, y: ty });
    world.harvested += 1;

    // The grant is the source's own: `Crop.harvest` builds the item at L600-603
    // (`ItemRegistry.Create(indexOfHarvest.Value, 1, cropQuality)`) and hands one to the farmer at
    // L623 (`Game1.player.addItemToInventoryBool(harvestedItem.getOne())`). `ItemRegistry.Create`
    // resolves the content pack, which Harvest Hollow has not ported — the demo builds the same
    // `Object` from `CROP_DATA`, with an explicit `type` because the pack that would supply it
    // (Object.cs L894, `data.Type`) is absent and `canBeShipped` (L1624-1632) needs one.
    const harvestItemId = gambleHarvest?.itemId ?? `(O)${data?.harvestItemId ?? ''}`;
    const harvestName = gambleHarvest?.name ?? data?.harvestName ?? 'crop';
    const harvestPrice = gambleHarvest?.price ?? data?.price ?? 0;
    const harvested = new StObject({
      name: harvestName,
      qualifiedItemId: harvestItemId,
      price: harvestPrice,
      type: 'Vegetable', // demo choice: the pack would set this from `Data/Objects`; see quirks.md
    });
    player.addItemToInventoryBool(harvested); // Crop.cs L623
    // Phase 14: the pick's farming XP, the source's own formula — `16 * ln(0.018 * price + 1)`,
    // rounded (Crop.cs L690-693). The `junimoHarvester == null` guard (L691) has no demo
    // counterpart — no junimo harvester is ported — so the grant is unconditional. The `price`
    // it reads is the built item's own (`obj.Price`, L686-688), i.e. `harvestPrice` (the Duskbell
    // verdict's price when a gamble resolved, otherwise `data.price`).
    player.gainExperience(0, Math.round(16 * Math.log(0.018 * harvestPrice + 1)));

    const center = tileCenter(tx, ty);
    particles.burst(center.x, center.y, COLORS.cropHead, 12, 55);
    particles.spawn({
      x: center.x - 1,
      y: center.y - 8,
      vx: 0,
      vy: -34,
      ttl: 0.9,
      color: '#ffe9a8',
      kind: 'spark',
      size: 3,
    });
    camera.shake = 2;
    player.swing = 0.18;
    if (gamble === 'bloomed') {
      player.message = `Picked a Duskbell Bloom — the gamble paid off! Ship it at the bin for gold. ${world.harvested} today.`;
    } else if (gamble === 'withered') {
      player.message = `Picked a Hollow Husk — the dark took its bloom. ${world.harvested} today.`;
    } else if (gambleHarvest != null) {
      player.message = `Picked a Duskbell — leave the next one one lit night to gamble for a Bloom. ${world.harvested} today.`;
    } else {
      player.message = `Picked a ${harvestName} — ship it at the bin for gold. ${world.harvested} today.`;
    }
    return true;
  }

  /**
   * The building branch of `Game1.pressUseToolButton` (Game1.cs L11632-11635) → `GameLocation.leftClick`
   * (GameLocation.cs L8112-8128): a left click is tested against the location's **buildings first**
   * (L8115-8121: `building.CanLeftClick(x, y) && building.leftClicked()`), then against movable objects
   * (L8122-8126, `clicked(who)`). The demo places no movable objects, so the loop over `buildings` is
   * the whole of it here. The click coordinates are the cursor's world pixels — L11616's `position`,
   * which falls back to `player.GetToolLocation()` when the pointer is not visible, so a keyboard use
   * press still answers the facing tile and can ship while facing the bin.
   *
   * `ShippingBin.leftClicked` takes the farmer as a parameter: the source reads `Game1.player` inside
   * (ShippingBin.cs L184-191), and the demo's single farmer stands in for it (documented deviation).
   * On a consumed click the source returns true and the press ends there (L11633-11634) — no facing
   * change and no halt; those belong to `pressActionButton`'s object branch ({@link tryInteract}),
   * which a building click never reaches.
   *
   * @param {{ x: number, y: number }|null} aim the cursor's world pixel, or `null` for a keyboard press
   * @returns {boolean} true when a building took the press
   */
  function tryShip(aim) {
    // L11616: the cursor's pixel when the pointer is visible, otherwise `GetToolLocation()` — the
    // same keyboard fallback `tryHarvest` above uses.
    const pixel = aim ?? player.getToolLocation(null, true);
    // The legacy Farm's ShippingBin building only answers while the farmer is actually on the Farm
    // (M19 review-proof: a click in the Mine or Overworld must never match the Farm's old rects).
    if ((session.activeLocation ?? world) === world) {
      for (const building of world.buildings) {
        if (building.canLeftClick(pixel) && building.leftClicked(player)) {
          return true; // L8117-8119 → L11632-11634: the press is consumed
        }
      }
    }
    // M19 (Q-197): the unified Overworld's shipping bin is the `bin` prop at the landmark. Its hit
    // rect mirrors ShippingBin.canLeftClick (the footprint shifted up one tile and extended down
    // one), and the ship mirrors ShippingBin.leftClicked: a shippable HELD item, the farmer within
    // 2 tiles of the bin's front, into the legacy FarmWorld's shared bin so the overnight sale in
    // `FarmWorld.dayUpdate` stays the one sale path.
    const loc = session.activeLocation ?? world;
    if (loc === world) return false; // L8127: no building (and no object) took it
    if (loc.key !== OVERWORLD_KEY) return false;
    const bin = OVERWORLD_LANDMARKS.shippingBin;
    const ts = loc.tileSize ?? SIM_TILE;
    const withinHit = pixel.x >= bin.x * ts && pixel.x < (bin.x + 1) * ts
      && pixel.y >= (bin.y - 1) * ts && pixel.y < (bin.y + 1) * ts;
    if (!withinHit) return false;
    return shipHeldToBin();
  }

  /**
   * M19 (Q-197): ship the farmer's held shippable item into the shared bin (the Overworld half of
   * `ShippingBin.leftClicked`, ShippingBin.cs L182-196). Answers false when nothing shippable is in
   * hand or the farmer is further than 2 tiles from the bin's front (the source's own gate).
   * @returns {boolean} true when the item left the hand for the bin
   */
  function shipHeldToBin() {
    const item = player.activeItem ?? null;
    if (item?.canBeShipped?.() !== true) return false;
    const bin = OVERWORLD_LANDMARKS.shippingBin;
    // The Overworld bin is a 1x1 prop at the bin landmark, so the reach gate is measured to the
    // bin's own tile (symmetric east/west; every adjacent tile is 1.0-1.41 tiles away).
    const dx = player.tilePoint.x - bin.x;
    const dy = player.tilePoint.y - bin.y;
    if (Math.hypot(dx, dy) > 2) return false;
    player.activeItem = null;
    world.sharedShippingBin.add(item);
    world.lastItemShipped = item;
    toast(`Shipped ${item.name ?? 'goods'} — it sells overnight.`);
    return true;
  }

  /**
   * Milestone 5: the in-person Beacon relight — one shared pair for the two zone beacons and the
   * finale brazier. The LIT answer stays Milestone 2's free lantern top-up; the DARK answer is the
   * atomic {@link relightBeacon}: recipe check against the farmer's stacks, consumption on success
   * only (a half-relit beacon is not a thing), then the in-place world flip (Q-7) and the light
   * rebuild. Beacon #3 adds the guardians gate — the chamber's three must be down before the
   * brazier takes a flame — and its flip is the Highway Exit (the mine beacon has no zone light;
   * the F15 brazier seed is gated off the same flag in commands.js `enterMineLevel`).
   * @param {'homestead'|'woods'|'mine'} beaconId the bag member to flip
   * @param {object} loc the pressed location — the zone for #1/#2, the shaft for #3 (unused there)
   */
  function tryRelightBeacon(beaconId, loc) {
    const beacons = session.state.beacons;
    if (beacons == null) return;
    // Lit: Milestone 2's free top-up — the same `OIL_REFILL` a flask carries, no gold spent.
    if (isBeaconLit(beacons, beaconId)) {
      const lantern = session.state.night?.lantern;
      if (lantern == null) return;
      const result = refillLantern(lantern);
      toast(
        result.ok
          ? `The beacon's warmth refills your lantern — +${Math.round(result.added)}% fuel.`
          : result.reason ?? 'The flame here is quiet.',
      );
      return;
    }
    // Dark: the guardians gate rides on Beacon #3 only — the chamber's three stand between the
    // farmer and the brazier's flame.
    if (beaconId === 'mine' && session.state.progression?.mineGuardiansCleared !== true) {
      toast('The brazier will not take a flame while the chamber guardians still stand.');
      return;
    }
    const countOf = (itemId) => countStacks(player.items, itemId);
    const take = (itemId, count) => { consumeStacks(player.items, itemId, count); };
    // The missing-materials answer first — the recipe check's own `have`/`need` lists the gap,
    // named through the drop catalog (Lantern Oil sits outside it by design, Q-143, so the supply
    // row carries the name).
    const check = checkBeaconRecipe(beacons, beaconId, countOf);
    if (!check.ok) {
      if (check.reason === 'missing-materials') {
        const missing = Object.entries(check.need)
          .filter(([itemId, count]) => (check.have[itemId] ?? 0) < count)
          .map(([itemId, count]) => `${count - (check.have[itemId] ?? 0)}x ${itemNameFor(itemId)}`);
        toast(`The beacon still wants ${missing.join(', ')}.`);
      } else {
        toast('The beacon is cold — there is nothing here to relight.');
      }
      return;
    }
    const report = relightBeacon(beacons, beaconId, countOf, take);
    if (!report.ok) {
      toast('The flame refuses — the beacon stays cold.');
      return;
    }
    // The world flips, in place and idempotent (Q-7): the overworld crowns light through the
    // builder's own applier; Beacon #3's flip is the SE Crash Site's Highway Exit (the Fallen Tree
    // comes down, the mist lifts, the exit road opens).
    if (beaconId === 'homestead' || beaconId === 'woods') applyBeaconRelight(loc, beaconId);
    if (beaconId === 'mine') {
      const overworld = session.locations.get(OVERWORLD_KEY);
      if (overworld != null) applyHighwayState(overworld, true);
    }
    rebuildWorldLights(); // the beacon statics re-seed off the lit bag
  audio.cue('beaconChime'); // Q-193: music-box arpeggio as the Beacon catches
    toast(
      beaconId === 'homestead'
        ? 'Beacon #1 takes the flame — its crown burns steady, and the yard is safe tonight.'
        : beaconId === 'woods'
          ? 'Beacon #2 takes the flame — the glade mist pulls back, and the deep woods open.'
          : 'Beacon #3 takes the flame — the valley fog lifts, and the Highway Exit stands open.',
    );
    // M11 (Q-188): the two-day town-dialogue afterglow starts now, and the relight vision card
    // opens over the paused world (headless: the DOM-safe factory is null, so nothing pauses).
    state.beaconAfterglow = { day: session.state.daysPlayed ?? 1, beaconId };
    beaconVisionOverlay?.open(beaconId);
  }

  /** The drop catalog's name for a recipe input, with the two outside-it exceptions (Q-143). */
  function itemNameFor(itemId) {
    if (itemId === LANTERN_OIL.qualifiedItemId) return LANTERN_OIL.name;
    return DROP_CATALOG[itemId]?.name ?? itemId;
  }

  /**
   * Milestone 5: the Day-1 beat cursor's shell driver. Each beat's completion is an event the shell
   * owns (a talk, a chest claim, the curfew bell forces beat 4 in the time system); this helper
   * reads the live progression bag and the shell-owned flags and advances the cursor while the
   * CURRENT beat's conditions hold — the cursor never skips (beats complete in order), and the
   * intro closes only at `endDay1` (the sleep or the pass-out), so a stalled beat simply stays on
   * deck. Call sites: any dialogue open (the met halves of beats 1 and 3), the porch chest claim
   * (beat 2). Beat 1's completion hands over the Personal Lantern at full fuel — the spec's 100%;
   * the Homestead key is narrative (the porch chest is Vance's), so no item rides with it.
   */
  function tryBeats() {
    const p = session.state.progression;
    if (p == null || p.day1IntroDone === true) return;
    // Beat 1 — Vance met AND the fallen tree inspected. The met half lives in the npc bag (the
    // dialogue overlay persists it on open); the inspect half is the shell's runtime flag.
    if ((p.beatIndex ?? 0) === 0) {
      const vanceMet = session.state.npcs?.vance?.met === true;
      if (vanceMet === true && state.fallenTreeInspected === true) {
        advanceBeat(p);
        const lantern = session.state.night?.lantern;
        if (lantern != null) lantern.fuel = LANTERN_MAX_FUEL; // the Personal Lantern: full fuel, one gift
        toast('Vance presses a Personal Lantern into your hand — it burns full, and the Hollow is yours to keep.');
      }
    }
    // Beat 2 — the porch chest claimed. The chest branch grants the gear; the cursor follows.
    if ((p.beatIndex ?? 0) === 1 && p.starterChestClaimed === true) advanceBeat(p);
    // Beat 3 — Clara, Gideon and Marge all met. The Crossroads knows your face.
    if ((p.beatIndex ?? 0) === 2) {
      const npcs = session.state.npcs;
      if (npcs?.clara?.met === true && npcs?.gideon?.met === true && npcs?.marge?.met === true) {
        advanceBeat(p);
        toast('The Crossroads counts you a neighbor now — Clara, Gideon and Marge all know your face.');
      }
    }
  }

  /**
   * The object branch of `Game1.pressActionButton` (Game1.cs L11280-11317): what the action button —
   * `Keys.X`, the default binding of `Options.actionButton` (Options.cs L728-732) — does on a press.
   * The work system gates the call on `!player.usingTool`, which is L11280's `!player.UsingTool`.
   *
   * The source's path, in order:
   *   - The **grab tile** (L11297-11303): the cursor's tile when the pointer is visible and within
   *     reach, otherwise `player.GetGrabTile()` (Character.cs L1167-1178) — the tile being faced.
   *     The port answers the facing tile with `getToolLocation(null, true)`, the same keyboard
   *     fallback `tryHarvest` uses above (the facing branch of `GetToolLocation`, L1235-1238); both
   *     answer the tile next to the farmer in the direction they face.
   *   - **`tryToCheckAt`** (L11485-11506): the reach gate `Utility.tileWithinRadiusOfPlayer(x, y, 1,
   *     player)` (Utility.cs L4107-4116), answered here by {@link reachable} on the tile — the same
   *     Chebyshev-1 rule `aimIsReachable` ports — then `currentLocation.checkAction(tile, who)`.
   *   - **`checkAction`'s object clause** (GameLocation.cs L7767-7772): only objects whose `Type` is
   *     `"Crafting"` or `"interactive"`, and only when `who.ActiveObject == null`. `Farmer.activeObject`
   *     (Farmer.cs L1685-1696) duck-types the `as Object` cast on `price`, so the demo's tool-only
   *     hotbar answers null and the clause stays open — but a held `Object` would answer it and block
   *     the press, so the question is kept.
   *
   * On success the source records `who.lastGrabTile` and turns the farmer toward the tile (L11494-11500,
   * gated on `CanMove`); the port faces and halts. `lastGrabTile` has no ported reader, and
   * `updateCursorTileHint` (L11494) is cursor UI — both skipped. The chest answers the press whatever
   * it does (`Chest.checkForAction` returns true, Chest.cs L843), so the press is consumed either way;
   * what the chest did — lid, item, removal — is the chest's own bookkeeping, reported through
   * `world.onItemTaken` and the lid frames.
   *
   * @param {{ x: number, y: number }|null} aim the cursor's world pixel, or `null` for a keyboard press
   * @returns {boolean} true when `checkAction` took the press
   */
  /**
   * Milestone 9: run one interior station (`info.station`). The pure rules live in
   * js/world/hollowStations.js; this shell arm owns the toasts, the inventory mutations and the
   * outpost sleep. Every grant checks inventory room (`hasRoomForOutputs`) BEFORE consuming inputs,
   * clearing a bed or claiming the cache, so a full pack never loses a harvest or a recipe.
   * @param {object} info the station interactable `{ kind: 'station', station, ... }`
   * @param {object} loc the active interior (unused beyond documentation; kept for symmetry)
   */
  function useStation(info, loc) {
    const stations = session.state.stations;
    if (stations == null) return;
    const days = session.state.daysPlayed ?? 1;
    const grant = (grants) => {
      for (const [qid, count] of Object.entries(grants)) {
        player.addItemToInventoryBool(createDebrisItem(qid, count));
      }
    };
    if (info.station === 'greenhousePlot') {
      const plot = info.plot;
      const cell = stations.greenhouse[plot] ?? null;
      if (cell == null) {
        const held = player.items.items?.[player.currentToolIndex] ?? null;
        const qid = held?.qualifiedItemId ?? null;
        const seedId = qid != null && qid.startsWith('(O)') ? qid.slice(3) : qid;
        if (seedId == null || CROP_DATA[seedId] == null) {
          toast('Hold a seed packet and use a Greenhouse bed to plant it.');
          return;
        }
        if (greenhousePlant(stations, plot, seedId, CROP_DATA).ok) {
          consumeStacks(player.items, qid, 1);
          toast(`Planted ${CROP_DATA[seedId].name} in the Greenhouse bed — season-proof and twice as fast.`);
        }
        return;
      }
      const grow = greenhousePlotState(cell, CROP_DATA);
      if (!grow.mature) {
        toast(`The ${grow.cropDef?.name ?? 'crop'} is growing (${grow.growth}/${grow.needed} growth days; twice the field pace).`);
        return;
      }
      const cropDef = grow.cropDef;
      // The same night-harvest gate as the field: a Moon-Bloom bed only gives up its bloom after dark.
      const blocked = harvestBlockReason(cropDef, world.clock);
      if (blocked != null) {
        toast(blocked);
        return;
      }
      const produce = `(O)${cropDef.harvestItemId}`;
      if (!hasRoomForOutputs(player.items, player.maxItems, { [produce]: 1 }, {})) {
        toast('Your pack is full — the bed stays ripe.');
        return;
      }
      const picked = greenhouseHarvest(stations, plot, CROP_DATA);
      if (picked.ok) {
        grant({ [picked.itemId]: 1 });
        toast(`You harvest the ${cropDef.harvestName} from the Greenhouse bed.`);
      }
      return;
    }
    if (info.station === 'mill') {
      const quote = millQuote(info.recipe, (id) => countStacks(player.items, id));
      if (quote.recipe == null) return;
      if (!quote.ok) {
        const need = quote.missing.map((m) => `${m.need} ${DROP_CATALOG[m.itemId]?.name ?? m.itemId}`).join(', ');
        toast(`The Old Mill needs ${need}.`);
        return;
      }
      if (!hasRoomForOutputs(player.items, player.maxItems, quote.recipe.output, quote.recipe.inputs)) {
        toast('Your pack is full — make room before milling.');
        return;
      }
      consumeAll(player.items, quote.recipe.inputs);
      grant(quote.recipe.output);
      toast(`The Old Mill: ${quote.recipe.label}.`);
      return;
    }
    if (info.station === 'colonyHearth') {
      if (!colonyAvailable(stations, days)) {
        toast('The pot\'s empty until tomorrow.');
        return;
      }
      if (player.stamina >= player.maxStamina && player.health >= player.maxHealth) {
        toast('You are full — the hearth can wait until you are hungry.');
        return;
      }
      colonyEat(stations, days);
      player.stamina = Math.min(player.maxStamina, player.stamina + COLONY_MEAL.stamina);
      player.health = Math.min(player.maxHealth, player.health + COLONY_MEAL.health);
      toast(`You eat at the Colony House hearth — +${COLONY_MEAL.stamina} stamina, +${COLONY_MEAL.health} health.`);
      return;
    }
    if (info.station === 'clinicCot') {
      if (!clinicAvailable(stations, days)) {
        toast('The cot is made up — come back tomorrow.');
        return;
      }
      clinicRest(stations, days);
      player.exhausted = false;
      player.stamina = player.maxStamina;
      player.health = Math.min(player.maxHealth, player.health + CLINIC_REST.health);
      toast(`You rest on the Clinic cot — exhaustion lifts, stamina refills, +${CLINIC_REST.health} health.`);
      return;
    }
    if (info.station === 'churchLedger') {
      const leaf = churchNextLeaf(stations);
      toast(leaf.leaf);
      return;
    }
    if (info.station === 'cabinCache') {
      if (stations.cabinCacheClaimed === true) {
        toast('The cupboard is bare now — you took what was worth keeping.');
        return;
      }
      if (!hasRoomForOutputs(player.items, player.maxItems, CABIN_CACHE_GRANTS, {})) {
        toast('Your pack is full — the scavenger\'s cache can wait.');
        return;
      }
      claimCabinCache(stations);
      grant(CABIN_CACHE_GRANTS);
      toast('The scavenger\'s cache: 2 Lantern Oil and 3 Torches.');
      return;
    }
    if (info.station === 'cabinOutpost') {
      // The outpost bunk: sleep and wake at the second cabin's frontage instead of the porch.
      beginSleep({ wake: { ...OVERWORLD_START, x: OVERWORLD_LANDMARKS.cabinTwoLanding.x, y: OVERWORLD_LANDMARKS.cabinTwoLanding.y } });
    }
  }

  function tryInteract(aim) {
    // Step 4 seam: the object lookup and the tile maths ask the session's ACTIVE location, not the
    // farm — a chest planted on the farm must not answer a press made standing in the mine. The farm
    // stands in while nothing is active; on the farm every read below is the same one it always was.
    const loc = session.activeLocation ?? world;
    // Step 5: the Farm -> Mine entrance. Standing on or beside the entrance tile and pressing X walks
    // into the mine: one `WARP_LOCATION` moves the farmer between the registered character maps and
    // switches the active location, so the loop is atomic (Game1.cs L9694-9721 `warpCharacter`). The
    // arrival is the Mine entrance's open tile (14, 3) facing DOWN (`FACING.DOWN` = 2, the int-facing
    // overload Game1.cs L9748-9751). Only the farm answers it — `loc === world` is false in the mine.
    if (loc === world && world.mineEntranceTile) {
      const entrance = world.mineEntranceTile;
      if (Math.abs(player.tilePoint.x - entrance.x) <= 1 && Math.abs(player.tilePoint.y - entrance.y) <= 1) {
        session.dispatch({ type: 'WARP_LOCATION', ...MINE_LOBBY_LANDING });
        return true;
      }
    }
    // L11297-11303: the cursor tile when the pointer is visible and within radius, else the facing
    // tile — the shared {@link interactPixel} lookup the `[E]` prompt and the KeyV browse read too,
    // so the prompt and the press never disagree about which tile the button means.
    const pixel = interactPixel(aim, loc);

    const tx = Math.trunc(pixel.x / loc.tileSize);
    const ty = Math.trunc(pixel.y / loc.tileSize);

    // L11492: `Utility.tileWithinRadiusOfPlayer((int)grabTile.X, (int)grabTile.Y, 1, player)`. The
    // facing tile is the tile next door, so it always passes; the cursor tile was already tested above.
    if (!reachable(tx, ty)) return false;

    // Milestone 3: talk — a townsfolk standing at or beside the grab tile answers the press with one
    // line from the dialogue selector (the five-pool priority lives in `selectDialoguePool`; the
    // overlay persists `met`/`rotation` itself). The context answers the two situational pools:
    // `nearBeacon` (the farmer stands near a beacon light), `lockedDoor` false — a knocked door is
    // the door arm's business below. Consumed: the press never falls through to a tile or tool arm.
    // M20 (Q-198): the gathered townsfolk stand around the Harvest Table, so a neighbouring NPC
    // must not swallow a press aimed at the table tile itself — the faced table wins.
    const faceInteractable = typeof loc.interactableAt === 'function' ? loc.interactableAt(tx, ty) : null;
    const npc = faceInteractable?.kind === 'harvestTable' ? null : npcNearTile(loc, tx, ty);
    if (npc != null && dialogueOverlay != null) {
      // Milestone 5: the win's meeting — talking to Vance while the highway is open (Beacon #3
      // lit, the run not yet won) opens the epilogue card INSTEAD of his routine dialogue: the
      // card is the meeting at the Highway Exit, and Vance is parked at the cleared edge
      // (`OVERWORLD_LANDMARKS.vanceExit`, (81, 90)) for exactly this window. `gameWon` latches both exits, so the routine lines resume once
      // the choice lands (endless mode keeps him there too — the park override reads the same bag).
      if (
        npc.npcId === 'vance' && session.state.beacons?.mine === true
        && session.state.progression?.gameWon !== true
        && epilogueOverlay != null && epilogueOverlay.open()
      ) {
        return true;
      }
      // Milestone 6 (Gate-1 Q3): the dialogue card is the one overlay whose root is
      // `pointerEvents: 'none'` — taps pass through it to whatever is underneath, so the
      // strip dims and suspends while the card is up. The general resume listener by the
      // touch block re-enables it on every close path (its own key listener, the title's
      // close list, SNAPSHOT_IMPORTED all resume the engine, and `paused` is false after).
      touchControls?.setEnabled(false);
      dialogueOverlay.open(npc.npcId, socialContext(false, npc.npcId));
      // Milestone 5: the talk persists `met` during `open`, so the beat cursor's met-halves
      // (beats 1 and 3) check right here — the cursor never skips, a stalled beat waits.
      tryBeats();
      return true;
    }

    // Milestone 1: the hollow zones and their interiors answer the press from their own tables,
    // duck-typed so the farm (no `interactableAt`) never enters this branch. A `door` runs the tile's
    // warp — the shared `dispatchWarp` the step-on check uses, so pressing E on a door from the tile
    // beside it enters the building (and a curfew-locked town door refuses after 18:00); the Farmhouse
    // `bed` invokes the existing sleep path (`beginSleep`, which owns the ADVANCE_DAY roll and the
    // porch landing); a `beacon` tops the lantern up for free (Milestone 2); every other entry — the
    // fallen highway tree, the lamp, the chest, the bin, the props — is the inspect stub: one line of
    // toast, exactly the Milestone 1 feedback contract. Consumed either way, so a zone press never
    // falls through to the `CHECK_ACTION` arm below (the base `checkAction` would answer null and the
    // press would end anyway — the branch makes the answer explicit).
    if (typeof loc.interactableAt === 'function') {
      const info = loc.interactableAt(tx, ty);
      if (!info) return false; // no interactable at the grab tile — the press ends as unused
      // Milestone 9: the seven interior stations (Greenhouse beds, Old Mill recipes, Colony House
      // hearth, Clinic cot, Church ledger, first cabin's cache, second cabin's outpost bunk).
      if (info.kind === 'station') {
        useStation(info, loc);
        return true;
      }
      if (info.kind === 'door') {
        const warp = typeof loc.warpAt === 'function' ? loc.warpAt(tx, ty) : null;
        if (warp) {
          // M19 (Q-197): the Storm porch knock — answering the farmhouse door resolves tonight's
          // visitor (a traveller's gift or a mimic's ambush) instead of entering the house.
          if (loc.key === OVERWORLD_KEY && warp.key === 'Farmhouse' && state.porchKnock != null) {
            answerPorchKnock(loc);
            return true;
          }
          // Milestone 3: a knock first — when the door is locked right now (the curfew gate's own
          // arithmetic, {@link doorIsLocked}) and a townsfolk is indoors behind it, the press is a
          // knock on the locked door (the selector's top pool) instead of the refusal toast the
          // warp would earn. The knocker is whichever routine parks indoors there at this minute.
          const knocker = lockedDoorNpc(warp.key);
          if (knocker != null && dialogueOverlay != null && doorIsLocked(warp.key)) {
            touchControls?.setEnabled(false); // Milestone 6: pointer-transparent card — dim the strip under it, same seam as the talk arm
            dialogueOverlay.open(knocker, socialContext(true, knocker));
            tryBeats(); // Milestone 5: the knock persists `met` too — same cursor check as the talk arm
            return true;
          }
          // Milestone 2: the shared dispatch — a town door locked after 18:00 refuses (`WARP_REFUSED`,
          // the listener toasts once); the farmhouse door is never locked, so it always opens.
          // Milestone 6 (Gate-1 Q2): the creak sounds on the ENTRY only — the knock arm above
          // (locked + townsfolk behind) returns before here. Gate-2 nit 1: the cue waits for the
          // dispatch's own answer, so a curfew refusal — which toasts `WARP_REFUSED` — does not
          // creak a door that never opened.
          if (dispatchWarp(warp)) audio.cue('doorCreak');
        }
        return true;
      }
      if (info.kind === 'bed') {
        beginSleep();
        return true;
      }
      if (info.kind === 'beacon') {
        // Milestone 5/8: the beacon pair — a LIT beacon stays Milestone 2's free top-up; a DARK one
        // answers the in-person relight (recipe check, atomic consumption, world flip, light
        // rebuild — {@link tryRelightBeacon}). The interactable carries its own `beaconId`
        // ('homestead' | 'woods') now that both Beacons live on the unified overworld. (Beacon #3's
        // brazier lives on the shaft and carries no interactable — see the mine-brazier arm below.)
        const beaconId = info.beaconId === 'woods' ? 'woods' : 'homestead';
        tryRelightBeacon(beaconId, loc);
        return true;
      }
      if (info.kind === 'fallenTree') {
        // Milestone 5 beat 1's inspect half — the other half is Vance's greeting (the npc bag's
        // `met`). The flag is runtime-only: a save taken between the two re-arms the beat, and
        // {@link tryBeats} runs right here so the lantern lands the moment both halves exist.
        state.fallenTreeInspected = true;
        toast(info.message);
        tryBeats();
        return true;
      }
      if (info.kind === 'chest') {
        // Milestone 5 beat 2 — the porch chest on the overworld (`OVERWORLD_LANDMARKS.porchChest`,
        // legacy Homestead 22,12 -> overworld 32,20) is the ONLY chest that claims: the Farmhouse
        // interior's storage chest is a different location and stays an inspect stub. The claim is
        // idempotent in the bag; a second open is the empty line.
        const porchChest = OVERWORLD_LANDMARKS.porchChest;
        if (loc.key === OVERWORLD_KEY && tx === porchChest.x && ty === porchChest.y && session.state.progression != null
          && claimStarterChest(session.state.progression)) {
          player.grantStarterChestGear(); // the five stone-tier tools + the seed stacks
          toast('The porch chest opens — five trusted tools, turnip and sun-flax seeds, and a key to the Hollow.');
          tryBeats();
        } else {
          toast(info.message);
        }
        return true;
      }
      if (info.kind === 'moonBloom' || info.kind === 'ghostCap') {
        // Milestone 5's night forage — both fruit only after dark, and the anti-exploit bag
        // (`progression.foragedToday`, cleared by ADVANCE_DAY) allows one pick per kind per day.
        if (!isNight(world.clock)) {
          toast(info.kind === 'moonBloom'
            ? 'The Moon-Bloom is closed — it only opens after dark.'
            : 'The Ghost-Caps are pale and dormant — they only fruit after dark.');
          return true;
        }
        const p = session.state.progression;
        if (p != null && Array.isArray(p.foragedToday) && p.foragedToday.includes(info.kind)) {
          toast(info.kind === 'moonBloom'
            ? 'You have already picked the Moon-Blooms today — they will open again by dawn.'
            : 'This Ghost-Cap patch will not fruit again until dawn.');
          return true;
        }
        const qid = info.kind === 'moonBloom' ? '(O)959' : '(O)965';
        // Gate-2: the grant answers whether at least part landed — a full pack refuses, and the
        // daily `foragedToday` latch must not spend the day's pick on a bloom never carried.
        if (!player.addItemToInventoryBool(createDebrisItem(qid, 1))) {
          toast('Your pack is full — the bloom stays where it grows.');
          return true;
        }
        if (p != null && Array.isArray(p.foragedToday)) p.foragedToday.push(info.kind);
        toast(info.kind === 'moonBloom'
          ? 'You pick a Moon-Bloom — it hums with night-light.'
          : 'You pick a Ghost-Cap — cold to the touch, and quietly alive.');
        return true;
      }
      if (info.kind === 'board') {
        // Milestone 3: the Diner's notice board — the errand queue. The overlay's rows run the
        // headless errand manager and report a perk back through `onPerk` (the lamp seed above).
        if (noticeBoardOverlay != null) noticeBoardOverlay.open();
        return true;
      }
      if (info.kind === 'bin' && loc.key === OVERWORLD_KEY) {
        // M19 (Q-197): E / X / touch on the Overworld's shipping bin ships the held item when the
        // farmer is standing at the bin; otherwise the inspect line explains what the bin is for.
        if (shipHeldToBin()) return true;
        toast(info.message);
        return true;
      }
      if (info.kind === 'harvestTable' && loc.key === OVERWORLD_KEY) {
        // M20 (Q-198): the Sunday Harvest Table — share the held produce stack for half again
        // (refusals toast: closed after 17:30, or nothing the table accepts in hand).
        shareAtHarvestTable();
        return true;
      }
      toast(info.message);
      return true;
    }

    // GameLocation.cs L7767: `obj.Type == "Crafting" || obj.Type == "interactive"`. A placed chest is
    // `'Crafting'` (Chest.cs L236-243), a menu chest `'interactive'` (L236); `FarmProp` carries no
    // `type` at all and never enters this branch, exactly as in the source. The clause is a guarded
    // block, not an early return: an absent object (every tile in the mine) or a closed clause falls
    // through to the tile arms below instead of ending the press.
    const object = loc.getObjectAt(tx, ty);
    // L7769: `who.ActiveObject == null` — nothing held. `Farmer.activeObject` duck-types the cast,
    // so the tool-only hotbar answers null; a held `Object` would answer it and block the press.
    if (object && (object.type === 'Crafting' || object.type === 'interactive') && player.activeObject == null) {
      // L7769 → L7771: `obj.checkForAction(who)`. `justRightClicked` is the host's answer to
      // `Game1.didPlayerJustRightClick` (Chest.cs L775) for the player-chest branch; the demo binds no
      // right click, so the answer is false, and the placed chest — the only kind here — never reads it.
      if (object.checkForAction?.(player, { justRightClicked: false }) === true) {
        // L11495-11500: face the grab tile and halt. `haltAfterCheck` is set by `tryToCheckAt` itself
        // (L11491) and is true by the time this runs, so the gate is `who.CanMove` alone.
        player.faceGeneralDirection(pixel);
        if (player.canMove) player.halt();
        return true;
      }
    }

    // Step 5: the mine side of the loop — the tile arms the ported `checkAction` owns. The farm
    // answered its own interactions above (the entrance warp, the chests); everywhere else the press
    // goes to `CHECK_ACTION`, which reads the Buildings-layer tile host-side at the Mine entrance
    // (115 -> warp home, 173 -> descend, ruleset/commands.js) and otherwise drains the ported
    // `MineShaft.checkAction`'s `pendingAction` (MineShaft.js L1091-1151): `ladderDown` descends
    // inside the command (L3098-3101 enters inline), `exit` warps out to the entrance
    // (ExitMine_Leave, GameLocation.cs L12393-12407), and the recorded kinds the shell drives come
    // back as the result — `elevator`/`shaft` open the prompt overlay, `elevatorLocked` is the
    // source's refusal below floor 5 (GameLocation.cs L9806-9815), `coalCart` the opened cart's own
    // bookkeeping (MineShaft.cs L3112-3119).
    if (loc !== world) {
      // Milestone 5: Beacon #3's brazier — the F15 chamber's `L` tile. The shaft carries no
      // interactable table, so the arm reads the compiled light spot directly: a press on the
      // brazier tile is the in-person relight (the guardians gate rides inside the helper).
      if (loc.mineLevel === FINALE_MINE_LEVEL && loc.ElevatorLightSpot != null
        && tx === loc.ElevatorLightSpot.x && ty === loc.ElevatorLightSpot.y) {
        tryRelightBeacon('mine', loc);
        return true;
      }
      const result = session.dispatch({ type: 'CHECK_ACTION', tileX: tx, tileY: ty });
      if (result == null) return false; // nothing consumed at this tile
      if (result.kind === 'elevator' || result.kind === 'shaft') {
        minePrompt?.open(result.kind); // the menu/dialogue stand-in: it holds the engine paused under 'prompt'
        return true;
      }
      if (result.kind === 'elevatorLocked') {
        // The source refuses the interaction below floor 5 (GameLocation.cs L9806-9815) — the toast
        // stands in for the menu's absent answer.
        toast('The elevator only runs once you have reached floor 5.');
        return true;
      }
      if (result.kind === 'coalCart') {
        // L3112-3119: the cart opened — the tile bookkeeping already ran in the ported arm; the
        // debris it would have drawn (L3117) is unported, so the toast is the whole feedback.
        toast('You open the coal cart.');
        return true;
      }
      return true; // ladderDown/exit ran inside the command — consumed either way
    }
    return false;
  }

  /**
   * The craft action: the demo's stand-in for the crafting menu, which lives in
   * `StardewValley.Menus` and is out of scope (the title card's precedent — menus are not
   * ported, their state is). The ordering is modelled from
   * `CraftingPage.clickCraftingRecipe` (CraftingPage.cs L433-503) — menu code, never
   * ported — with each step cited below, and the ingredient gate is the menu's own:
   * a recipe is only clickable when `doesFarmerHaveIngredientsInInventory` answers
   * true (the three gate sites, CraftingPage.cs L399, L512, L627).
   *
   * Skipped with the rest of the menu, each with its reason:
   *   - the seasoning quality gate (L437-450) — cooking-only, and the demo has
   *     no cooking recipes (`CraftingRecipe.cookingRecipes` stays empty);
   *   - the held-item stack-merge branch (L460-472) — the demo has no held item,
   *     so every craft takes the `heldItem == null` arm at L451;
   *   - quest notification (L485) and the achievement checks (L490-498) — unported;
   *   - the "coin" sound (L455-458) — stripped per the ignore list; the toast
   *     stands in for the feedback the menu's own paint gives.
   *
   * @returns {boolean} true when a craft happened
   */
  function tryCraft() {
    // The recipe the demo knows. `knowsRecipe` (Farmer.cs L5615-5626) checks the
    // farmer's own `craftingRecipes` Map, seeded in `registerGame` — the static
    // table is the content pack's half and is not what the gate reads.
    if (!player.knowsRecipe('Torch')) return false;
    // `new CraftingRecipe(playerRecipe, cooking)` (CraftingPage.cs L211): the
    // explicit `false` reproduces the two-argument constructor (CraftingRecipe.cs
    // L88-90); the player seeds `timesCrafted` (L136-139).
    const recipe = new CraftingRecipe('Torch', false, player);

    // The menu's gate (L399, L512, L627): no ingredients, no craft. The port's
    // `doesFarmerHaveIngredientsInInventory` (L159-180) reads the farmer through
    // the duck-typed parameter — the `ShippingBin.leftClicked(player)` precedent.
    if (!recipe.doesFarmerHaveIngredientsInInventory(player)) return false;

    // L436: `Item crafted = recipe.createItem()` — the stub answers null (the
    // registry it reaches is unported), so the host builds the item from
    // `itemToProduce` / `numberProducedPerCraft` the way the harvest grant
    // builds one from `CROP_DATA` (tryHarvest above): an `Object` so it stacks
    // to 999 like the source's torch does (Torch.cs L11, `Torch : Object`),
    // qualified id "(O)93" (Torch.cs L31). The random pick among several
    // outputs lives in the unported `getItemData` (L194), so the demo always
    // takes the first.
    const crafted = new StObject({
      name: recipe.displayName,
      qualifiedItemId: `(O)${recipe.itemToProduce[0]}`,
      stack: recipe.numberProducedPerCraft,
    });

    // L453: `recipe.consumeIngredients(_materialContainers)` — the backpack walk
    // is the port's own (L273-333); no material containers exist here, so the
    // `additionalMaterials` parameter stays null.
    recipe.consumeIngredients(player);

    // L486-489: the craft counter, gated on `!cooking && ContainsKey` — both
    // true here (the recipe is seeded and is not cooking), so the count goes up
    // by what one craft produces.
    if (!recipe.isCookingRecipe && player.craftingRecipes.has(recipe.name)) {
      player.craftingRecipes.set(recipe.name, player.craftingRecipes.get(recipe.name) + recipe.numberProducedPerCraft);
    }

    // L499-503: the hand-off. The source gates it on `gamepadControls` and a
    // `couldInventoryAcceptThisItem` check because the crafted item normally
    // stays in `heldItem`; the demo has no held-item state, so every craft takes
    // the grant — the same `addItemToInventoryBool` the chest and the harvest
    // grant use (Farmer.cs L4482).
    player.addItemToInventoryBool(crafted);

    toast(`Crafted ${crafted.stack}x ${crafted.name}.`);
    return true;
  }

  /**
   * The demo's paint pass over one swing.
   *
   * The source has no such thing. `DoFunction` is `void` and fires its own effects from inside — Hoe.cs
   * L106-118's dust sprites and `hoeHit` sound, WateringCan.cs L193-219's thirty-particle splash, L159-163's
   * `slosh`/`glug` pair — and every one of those lines is animation or audio, which this project does not port.
   * What the ported `doFunction`s return instead is the same information those effects carry (which tiles were
   * hit, what happened to each, what it cost), and this is where it becomes pixels and English.
   *
   * It is also the only place left that decides what the player is *told*. The three refusals below — nothing
   * to till, water will not hold, wrong season — are the source's own failure cases, and in the shipped game
   * each one is a sound effect or an item that bounces off the tile rather than a sentence.
   *
   * @param {Object|null} result the summary a `doFunction` published on `Farmer.toolActionResult`
   * @returns {void}
   */
  function paintSwing(result) {
    if (!result) return;
    // The arc is a flourish and nothing else: nothing in the port reads it, and `Farmer.toolSwing` is the only
    // clock that says when a tool lands. 0.18 s is close enough to the swing's own impact frames (the tool hits
    // 190 ms into a 475 ms animation) to read as the same beat.
    player.swing = 0.18;

    if (result.exhaustedNow && !state.exhaustionTold) {
      state.exhaustionTold = true;
      player.flash = 1;
      toast('You are too exhausted to do anything else.'); // Farmer.cs L6891-6894
    } else if (result.lowWarning && !state.lowEnergyTold) {
      state.lowEnergyTold = true;
      toast('You are about to run out of energy.'); // Farmer.cs L6898-6901
    }

    // Which tool just swung is read off the summary, because that is the only difference between them: the
    // four `doFunction`s share a signature, and a duck-typed field per tool keeps the demo from importing a
    // `switch (tool.toolType)` that the port itself never asks for.
    if (result.tilled) {
      for (const tile of result.tilled) {
        const center = tileCenter(tile.x, tile.y);
        particles.burst(center.x, center.y, stardewDemoRuleset.theme.dirt.dry, 8, 34);
      }
      for (const tile of result.cleared) {
        const center = tileCenter(tile.x, tile.y);
        particles.burst(center.x, center.y, COLORS.rockHi, 6, 30);
      }
      if (result.tilled.length === 1) {
        camera.shake = 1.2;
        player.message = 'Ground tilled. Now it needs seed and water.';
      } else if (result.tilled.length > 1) {
        camera.shake = 1.8;
        player.message = `${result.tilled.length} tiles broken at once — that is what a charge buys.`;
      } else if (result.cleared.length > 0) {
        camera.shake = 1.2;
        player.message = `Cleared ${result.cleared.length} thing${result.cleared.length > 1 ? 's' : ''} out of the way.`;
      } else {
        // A `HoeDirt` answers `false` to a hoe's `performToolAction`, so this is the message for swinging at
        // ground that is already farmed: the hoe will not smooth it back over, and no version of the demo's
        // old "remove the dirt" rule exists in the source to fall back on.
        // Step 4 seam: the "already tilled" read asks the active location — the farm stands in while
        // nothing is active.
        const aimed = (session.activeLocation ?? world).getTerrainFeatureAt(result.aimedAt.x, result.aimedAt.y);
        player.message =
          aimed?.isHoeDirt === true
            ? 'That ground is already tilled. A hoe will not turn it back over.'
            : 'Nothing to till here.';
      }
      return;
    }

    if (result.refilled !== undefined) {
      if (result.refilled) {
        const center = tileCenter(result.aimedAt.x, result.aimedAt.y);
        particles.burst(center.x, center.y, COLORS.waterShallow, 10, 40);
        const can = player.wateringCan;
        player.message = `Refilled the can: ${result.waterLeft}/${can.waterCanMax}.`;
        return;
      }
      if (result.empty) {
        player.message = 'The can is empty. Fill it at the pond.';
        toast('Watering can is empty.');
        return;
      }
      for (const tile of result.watered) {
        const center = tileCenter(tile.x, tile.y);
        particles.burst(center.x, center.y, '#9fd7f0', 6, 26);
      }
      if (result.watered.length > 0) {
        player.message =
          result.watered.length === 1
            ? `Watered. ${result.waterLeft} left in the can.`
            : `Watered ${result.watered.length} tiles. ${result.waterLeft} left in the can.`;
        return;
      }
      player.message = 'Water only holds in tilled ground.';
      return;
    }

    if (result.sowed) {
      if (result.sowed.length === 0) {
        player.message = result.refused ?? 'Those seeds will not grow there.';
        return;
      }
      for (const tile of result.sowed) {
        const center = tileCenter(tile.x, tile.y);
        particles.burst(center.x, center.y, '#d9c07a', 5, 22);
      }
      player.message = 'Seeds sown. Water them before morning.';
      // M19 (Q-197): a first-time hint when Duskbell seeds go in — the gamble needs explaining.
      if (state.duskbellHinted !== true) {
        const sownLoc = session.activeLocation ?? world;
        const sownDuskbell = result.sowed.some((tile) => String(sownLoc.getTerrainFeatureAt?.(tile.x, tile.y)?.crop?.seedIndex ?? '') === DUSK_GAMBLE.seedIndex);
        if (sownDuskbell) {
          state.duskbellHinted = true;
          toast('Duskbell sown — a gamble: pick it ripe for 70g, or leave it one more night. Under steady light it blooms (220g); in the dark, or when a storm-sputtered lamp fails, it withers to a 6g husk.');
        }
      }
      return;
    }

    // Milestone 3: the held-item answers. `Player#useHeldItem` publishes `kind` on every item
    // result — `'item'` is a refusal, `'food'` a meal that landed, `'fuel'` a pour the shell still
    // has to apply to the session's lantern bag. They ride the same `toolActionResult` channel as
    // the tool summaries, so a refused press reads exactly like the tool refusals above.
    if (result.kind === 'item') {
      player.message = result.refused ?? 'That has no use right now.';
      return;
    }

    if (result.kind === 'food') {
      // `eatHeld` already restored the bars (Consumables.js `applyFood` clamps at the maxima) and
      // consumed the stack; this branch only reports what landed. The Dusk Tonic's boost rides
      // `speedBoostMinutes`: the shell owns the timer (`state.speedBoostMinutesLeft`, decayed by
      // the time system against the clock) and the stat it feeds (`player.addedSpeed`, the
      // Character speed-formula term that the walk pass never zeroes) — Player.js stays clock-free.
      // The +2 is pinned here as the demo's boost value: half the run speed's headroom above the
      // walk speed, so a tonic is a noticeable stride without making the walk unreadable.
      if (result.speedBoostMinutes > 0) {
        player.addedSpeed = 2;
        state.speedBoostMinutesLeft = result.speedBoostMinutes;
      }
      const gained = [];
      if (result.staminaGained > 0) gained.push(`+${result.staminaGained} stamina`);
      if (result.healthGained > 0) gained.push(`+${result.healthGained} health`);
      if (result.speedBoostMinutes > 0) gained.push(`a ${result.speedBoostMinutes}-minute burst of speed`);
      player.message = gained.length > 0
        ? `Ate the ${result.name} — ${gained.join(', ')}.`
        : `Ate the ${result.name}.`;
      return;
    }

    if (result.kind === 'fuel') {
      // The pour half of KeyO's flow, on the held-slot path. The full-tank answer comes from the
      // headless `refillLantern` itself (Lantern.js L96 — it caps at the tank and refuses a full
      // bag, the same seam KeyO rides), so a poured flask is never wasted on a full lantern; the
      // flask then leaves the HELD slot through `consumeHeld` — the stack the press actually used,
      // not the lowest-index match `consumeStacks` would deduct from a duplicate stack sitting
      // elsewhere in the pack. The lantern bag lives on the session, not the farmer, so the bag
      // access stays the shell's.
      const lantern = session.state.night?.lantern;
      if (!lantern) {
        player.message = 'There is no lantern to fill here.';
        return;
      }
      const poured = refillLantern(lantern, result.fuelGain);
      if (!poured.ok) {
        player.message = poured.reason ?? 'The lantern is already full.';
        return;
      }
      player.consumeHeld(1);
      player.message = `Poured the ${result.name} — +${Math.round(poured.added)}% fuel.`;
      return;
    }

    // The pickaxe. Its summary is the only one carrying `hitStone`/`hitBoulder`/`hitObject`, so
    // `hitStone` is the duck-typed gate — the same pattern `refilled` (the can) and `sowed` (the
    // seeds) use above. Every branch here reports state the port already changed; none of it
    // invents a rule the source does not have.
    if (result.hitStone !== undefined) {
      const center = tileCenter(result.aimedAt.x, result.aimedAt.y);
      if (result.swingBlocked) {
        // `GameLocation.performToolAction` vetoed the swing: a resource clump took the hit
        // (GameLocation.cs L16292). A break toasts through `world.onResourceClumpDestroyed`; a
        // surviving hit only shakes the clump (ResourceClump.cs L248), which the demo reports with
        // a chip of dust — the source's own feedback is the `hammer` sound and the shake, neither
        // of which is ported.
        particles.burst(center.x, center.y, COLORS.rockHi, 6, 30);
        camera.shake = 1;
        player.message = 'The rock chips.';
        return;
      }
      if (result.hitStone) {
        if (result.stoneBroken) {
          // The break's drops are real debris now: `doFunction` fired `location.onStoneDestroyed`
          // (Pickaxe.js L264 → GameLocation.js L1196-1239), which ran the ported `breakStone` and
          // its `spawnObjectDebris` / `spawnResourceDebris` stand-ins — the chunks fly out, steer
          // and collect on their own, and the pickup toast comes from `onDebrisCollected`. The
          // manual `grantDrop('(O)390')` that stood in for the unported debris system is gone.
          // The particles and shake stay: the source's own break feedback (the `hammer` sound,
          // Pickaxe.cs L133-136) is unported, and this stands in for it. The source's L153
          // scatter is the cosmetic CHUNKS constructor (Debris.cs L247-254) — omitted, see
          // Pickaxe.js's stone arm.
          particles.burst(center.x, center.y, COLORS.rockHi, 10, 40);
          camera.shake = 1.4;
        } else {
          // L142-146: still standing — the arm returns early, and the only feedback in that range
          // is the chip debris (L144), which stands in as a smaller burst. `stoneRemaining` is the
          // stone's own `minutesUntilReady`, the HP the constructor table gave it.
          particles.burst(center.x, center.y, COLORS.rockHi, 5, 26);
          player.message = `The stone chips — ${result.stoneRemaining} left in it.`;
        }
        return;
      }
      if (result.hitBoulder) {
        if (result.boulderRefused) {
          // Pickaxe.cs L186-190: below steel tier the source draws a dialogue
          // (`Strings\StringsFromCSFiles:Pickaxe.cs.14194` — a content string, unported). The toast
          // is the demo's stand-in for it; the refusal itself — the strike ending, the boulder
          // untouched — is the ported behaviour.
          toast('You need a better pickaxe to break this boulder.');
          return;
        }
        if (result.boulderBroken) {
          // L202-234: six break sprites and the `boulderBreak` sound — and **no drops**, exactly
          // like the source, so nothing is granted here.
          particles.burst(center.x, center.y, COLORS.rockHi, 12, 46);
          camera.shake = 2;
          toast('The boulder breaks apart.');
        } else {
          // L191-195: the charge accumulates on the same boulder (`hitsToBoulder`, 190 ms shake);
          // the demo reports the count against the literal 4 the source tests at L202.
          particles.burst(center.x, center.y, COLORS.rockHi, 6, 30);
          player.message = `The boulder shifts — ${result.boulderHits}/4 hits taken.`;
        }
        return;
      }
      if (result.hitObject) {
        // L236-244: the generic arm — the object answered `performToolAction` true and was removed.
        // The `Crafting` debris drop (L239-242) needs `fragility` and the debris system, both
        // unported, so nothing is granted; the demo's only ported object in that arm is a chest,
        // which answers false and never gets here.
        particles.burst(center.x, center.y, COLORS.rockHi, 8, 34);
        player.message = 'The object is broken.';
        return;
      }
      if (result.removedTerrain) {
        // L123-126: the margin scan's terrain question — a `HoeDirt` on the *original* tile was
        // cleared even though the object scan moved on (the discarded-vector quirk, Pickaxe.cs
        // L93 vs L123-126). The hoe branch above owns the tilling report; this is the pickaxe's.
        player.message = 'The pickaxe sweeps the soil aside.';
        return;
      }
      // L246-259: the empty-tile arm — the `woodyHit` sound and the `Diggable` dust sprite are
      // unported, so a swing at nothing but air has no ported effect and no message.
      return;
    }

    // The axe. Its summary is the only one carrying `hitTree`/`treeRemoved`/`stumpRefused`, so
    // `hitTree` is the duck-typed gate — the same pattern `hitStone` (the pickaxe) and `refilled`
    // (the can) use above. Every branch here reports state the port already changed; none of it
    // invents a rule the source does not have.
    if (result.hitTree !== undefined) {
      const center = tileCenter(result.aimedAt.x, result.aimedAt.y);
      if (result.stumpRefused) {
        // Axe.cs L74-78: the `TreeStump` tile-property gate — the source draws the
        // `TreeStumpPlaced` dialogue (`Strings\StringsFromCSFiles:Axe.cs.14023`, unported content
        // string); the toast is the demo's stand-in for it. The refusal itself is the ported
        // behaviour: the swing ends, the tile untouched (Axe.js L166-176).
        toast('That is a placed stump — your axe will not touch it.');
        return;
      }
      if (result.treeRemoved) {
        // The felling completed: `Tree.performToolAction` answered true (the stump arm of
        // `performTreeFall`, Tree.js L1530-1531 via L1262-1264) and `Axe.doFunction` took the
        // feature off the map (Axe.js L192-195, Axe.cs L81-84). The stump's wood and sap are real
        // debris by now and the pickup toast comes from `onDebrisCollected`; the `treethud` sound
        // (StardewValley.TerrainFeatures/Tree.cs L1600) is unported, and the shake stands in for it.
        particles.burst(center.x, center.y, COLORS.trunk, 12, 46);
        camera.shake = 2;
        player.message = 'The stump gives way — the tree is gone.';
        return;
      }
      if (!result.hitTree) {
        // Q-166: Axe.cs L81-84 asked nothing - no terrain-feature tree on the tile. On the hollow
        // overworld the scenery trees are `HollowProp`s that answer Axe's object arm instead
        // (Axe.js L86-95, `performToolAction`): report that hit here. `hitObject` means the
        // object arm removed the prop, i.e. the stump's last hit (the prop is already gone).
        if (result.hitObject === true) {
          particles.burst(center.x, center.y, COLORS.trunk, 12, 46);
          camera.shake = 2;
          player.message = 'The stump gives way — the tree is gone.';
          return;
        }
        const propTree = propTreeAt(session.activeLocation ?? world, result.aimedAt);
        if (propTree != null) {
          if (propTree.locked === true) {
            // Fog-bound scenery: the Crash Site Fallen Tree and (while the highway is closed) the
            // firebreak flanks. The strike lands but the fog will not let the tree fall.
            particles.burst(center.x, center.y, COLORS.trunk, 4, 24);
            camera.shake = 0.6;
            player.message = 'The fog binds this tree fast. It will not fall — not yet.';
            return;
          }
          if (propTree.felled === true) {
            // The hit that emptied the tree's health felled it into a stump (one-shot flag).
            propTree.felled = false;
            particles.burst(center.x, center.y, COLORS.trunk, 12, 46);
            camera.shake = 2;
            player.message = 'The tree crashes down — timber scatters, a stump remains.';
            return;
          }
          particles.burst(center.x, center.y, COLORS.trunk, 5, 26);
          camera.shake = 1;
          player.message = propTree.stump === true
            ? `The stump chips — ${Math.max(0, propTree.health)} left in it.`
            : `The axe bites — ${Math.max(0, propTree.health)} health left in the tree.`;
          return;
        }
        // Axe.cs L81-84 asked nothing and no scenery tree stands there: the source's empty-tile
        // arm has no ported effect, so the swing keeps the pickaxe's silence.
        return;
      }
      // A feature took the hit and stayed. Wood chips fly on every tree hit — the L1124 chip
      // debris is real now (Tree.js L1231) — so report a standing tree's own health the way the
      // pickaxe reports the stone's, and stay silent about the features an axe cannot work.
      const feature = (session.activeLocation ?? world).getTerrainFeatureAt(result.aimedAt.x, result.aimedAt.y);
      if (feature?.isTree === true) {
        particles.burst(center.x, center.y, COLORS.trunk, 5, 26);
        camera.shake = 1;
        player.message = feature.stump
          ? `The stump chips — ${Math.max(0, feature.health)} left in it.`
          : `The axe bites — ${Math.max(0, feature.health)} health left in the tree.`;
        return;
      }
      // Grass and soil answer false to an axe (the mow arm needs a MeleeWeapon, Grass.cs L208;
      // `HoeDirt` answers false), so nothing happened and no ported feedback exists for it.
    }
  }

  /**
   * Q-166: the hollow-world scenery tree prop at a tile (`HollowProp` kind `'tree'`), or null.
   * The axe's result fields only describe terrain-feature trees; a prop tree answers Axe's object
   * arm, so the shell reads the prop back off the tile to report the swing.
   * @param {object|null} loc @param {{ x: number, y: number }} tile
   * @returns {object|null}
   */
  function propTreeAt(loc, tile) {
    const obj = loc?.getObjectAt?.(tile.x, tile.y) ?? null;
    return obj != null && obj.kind === 'tree' ? obj : null;
  }

  /**
   * @param {number} tx @param {number} ty
   * @returns {{ x: number, y: number }} the tile's centre, in the logical pixels the particle pool is painted in
   */
  function tileCenter(tx, ty) {
    return camera.worldToLogical(tx * SIM_TILE + SIM_TILE / 2, ty * SIM_TILE + SIM_TILE / 2);
  }

  /**
   * Milestone 4 (Chunk 5): the Cozy Fail State's single entry point. BOTH fail triggers route
   * through here — the 0-HP collapse (`player.isDowned`, checked in the `monsters` system) and the
   * 2:00 AM pass-out (the `time` system) — so the penalty and the rescue heal land exactly once.
   * The `pendingFail` guard is the "never double the penalty" latch: it is set the moment a fail
   * resolves and cleared on the fail wake (in `beginSleep`'s morning callback), so a second trigger
   * in the same frame, or before the wake lands, can never re-apply the loss. It is runtime-only
   * state — never serialized — so a loaded save always starts un-pended.
   *
   * The penalty math itself lives headless in `resolveCozyFail` (js/monsters/cozyFail.js); this
   * function is the shell's half — it feeds the farmer and the errand bag in, hands the wake
   * numbers to `beginSleep`, and reports the loss. The save is never wiped (the resolver only
   * touches the live farmer): the farmer wakes on the porch at 6:00 AM, rescued by Vance, at the
   * resolver's wake stamina and full health.
   *
   * @param {'downed'|'passOut'} reason which trigger fired — echoed into the wake's rescue note.
   */
  function triggerCozyFail(reason) {
    if (state.pendingFail) return; // already pended — a second trigger never doubles the penalty
    if (state.sleeping || state.fadeTarget !== 0) return; // a wake is already in flight; skip
    state.pendingFail = reason;
    // The headless resolver: applies the gold/item loss and the rescue heal (health -> max), and
    // returns the wake numbers. `player.game1Random` rides the item picks; `TOOL_ORDER.length` (6)
    // marks the six starter-gear slots that are never losable.
    const summary = resolveCozyFail(
      { farmer: player, errands: session.state.errands ?? { completed: [] } },
      { reason, rng: player.game1Random, toolSlotCount: TOOL_ORDER.length },
    );
    const itemCount = summary.itemsLost.length;
    const note =
      `Vance found you passed out — you lost ${summary.goldLost}g` +
      (itemCount > 0 ? ` and ${itemCount} item${itemCount === 1 ? '' : 's'}` : '') +
      '.';
    beginSleep({ wakeStamina: summary.wakeStamina, fromFail: true, failNote: note });
  }

  /**
   * End of day: fade out, roll the day over behind `freezeControls`, fade back in. This is the
   * direct port of `pauseThenDoFunctionTimer` + `freezeControls` + `afterPause` (Game1.cs L3925-3934).
   */
  function beginSleep(options = {}) {
    if (state.sleeping || state.fadeTarget !== 0) return;
    state.sleeping = true;
    state.fadeTarget = 1;
    // Milestone 4 (Chunk 5): a fail wake announces the blackout, not a peaceful "sleeping…". The
    // bed and the KeyT debug rollover keep the original line; only `fromFail` changes it.
    toast(options.fromFail ? 'The dark takes you — everything goes black.' : 'Day over. Sleeping…');

    engine.schedule(
      650,
      () => {
        // Step 3: one dispatch rolls every registered location exactly once (Game1.cs L8411-8415).
        // The farm's `FarmWorld.dayUpdate` override owns the overnight sale + day summary and returns
        // it as `farmSummary`; the mine cache drops the way `clearActiveMines` does (MineShaft.cs
        // L4758-4765). No host-owned key to skip: `hostDayKeys` is gone, so the farm rolls here like
        // every other location instead of through a separate `world.advanceDay` call.
        const { day, farmSummary, duskGamble } = session.dispatch({ type: 'ADVANCE_DAY' });
        state.readyToHarvest = farmSummary?.ready ?? 0;
        // M19 (Q-197): remember tonight's Duskbell gamble readout for the dawn toast (runtime-only).
        state.lastDuskGamble = duskGamble != null && (duskGamble.bloomed + duskGamble.withered) > 0
          ? { day, bloomed: duskGamble.bloomed, withered: duskGamble.withered }
          : null;
        // M20 (Q-198): the new day's Harvest Table prop (Sunday -> set on the town green, else cleared).
        syncHarvestTable();

        // Milestone 2: the new day starts at 6:00 AM. The clock is shell-owned (the `time` system ticks
        // `world.clock`), so the morning reset lives here — before the warp and the auto-save, for two
        // reasons: the save must capture the fresh morning (the same contract as the wallet and the
        // stamina refill below), and the `WARP_LOCATION` curfew gate must not read the 2:00 AM pass-out
        // minute it wakes from. The phase re-syncs in the same breath so the next `time` tick does not
        // read the night -> morning jump as a phase change.
        world.clock = DAY_START_MINUTE;
        state.phase = phaseAt(world.clock);
        // Milestone 6 (Gate-1 Q6): dawn re-arms the bell latch — the new day's 18:00 crossing is
        // still ahead, and the prev-minute edge starts at the fresh morning minute.
        state.audioBellRungToday = syncBellLatch(world.clock);
        state.audioPrevMinute = world.clock;
        // M12 (Q-189): capture whether a Wailer walked before `despawnNightThreats` clears the
        // once-per-night latch below — the townsfolk's `wailerNight` dialogue pool reads it all day.
        state.wailerLastNight = state.wailerSpawnedTonight === true;
        state.townRitualKey = null;
        state.townChatKey = null;
        // M13 (Q-192): remember whether the Night-1 watcher survived to dawn (it melts with the
        // sunrise — no fight, no loot) before despawnNightThreats clears the handle.
        const watcherVanished = state.railWatcher != null;
        const watcherNote = watcherVanished ? ' The watcher is gone with the dawn.' : '';
        // M17 (Q-195): build the Morning Report from the night's runtime counters BEFORE the dawn
        // resets wipe them; the card opens once the fade has lifted (browser only — headless keeps
        // `state.lastMorningReport` for tests and never pauses).
        const shouldReport = hasMorningReport(state.nightStats, options.fromFail === true);
        const reportData = shouldReport
          ? morningReportFor({
              nightStats: state.nightStats,
              day,
              farmSummary,
              watcherVanished,
              fromFail: options.fromFail === true,
            })
          : null;
        // M14 (Q-190): dawn clears the day's combat-feel transients too (hitstop released).
        resetCombatFeel();
        // M13 (Q-192): dawn clears the signature-night / pressure-room transients.
        resetSignatureNights();
        // M15 review fix: first-time tips are once per SESSION — keep `tipsSeen` across sleep and
        // reset only the timers at dawn (full reset stays on title/load/KeyR).
        state.tipTimerMs = 0;
        state.tipCooldownMs = 0;
        // Milestone 4 (Q-154): the raid ends at dawn — every outdoor party leaves with the night.
        // The phase re-sync above means the time system's edge never sees night -> day, so this
        // callback is where the despawn lives (KeyR and SNAPSHOT_IMPORTED carry the same call).
        despawnNightThreats();
        // Milestone 5 (Gate-2): the F15 guardian kill-count is per descent. The ADVANCE_DAY above
        // cleared the active mine shafts, so tomorrow's F15 brings all three guardians back —
        // the same-day count restarts at dawn like the raid party does (KeyR and
        // SNAPSHOT_IMPORTED already reset it). The persisted `mineGuardiansCleared` flag rides
        // the bag; only the counter resets here, so two kills on one day plus one on the next
        // can never reach the relight gate without The Hollowed falling.
        state.f15GuardiansDown = 0;
        // Milestone 5: the tutorial ends the moment the first night ends — `endDay1` is idempotent
        // and covers BOTH exits through this callback (the bed, the 2:00 AM pass-out and the KeyT
        // debug rollover all roll `ADVANCE_DAY` here), so day 1's beat ladder closes on the first
        // wake however it was earned. `day1IntroDone` rides the persisted bag (serializer v5).
        endDay1(session.state.progression);

        // Milestone 2: every end-of-day — the 2:00 AM pass-out and the bed alike — wakes the farmer at
        // home's door. The warp lands him on the farmhouse porch (`PORCH_LANDING`, the tile under the
        // porch light that the Farmhouse interior's exit also uses), moving his membership back
        // (`_moveFarmerCharacter`, Game1.cs L9694-9721) wherever the day ended — a zone, an interior,
        // the mine, or the farmhouse itself. The porch light is a seeded registry light, so the waking
        // tile is also a Safe spot. (M4 Chunk 5 adds the pass-out penalty below — the fail wake's
        // `wakeStamina` and Vance's rescue toast — so this warp stays the plain landing for all paths.)
        // Milestone 9: the second cabin's outpost bunk passes its own `wake` landing (the cabin's
        // frontage tile); every other sleep — the farmhouse bed, the 2:00 AM pass-out, the KeyT
        // debug rollover — keeps the farmhouse porch.
        session.dispatch({ type: 'WARP_LOCATION', ...(options.wake ?? PORCH_LANDING) });
        // Milestone 3: the fresh morning re-parks every townsfolk — the clock reset above is the
        // routine's own dawn minute, so all four answer their work anchor again.
        parkTownsfolk();

        // Waking is the only thing that clears a day's exhaustion. `Farmer.exhausted` is written once and read
        // for the rest of the day (Farmer.cs L6902-6905 — that latch is why "too exhausted" is only ever shown
        // once), so this pair of lines is what decides the demo's whole energy economy: nothing else restores
        // stamina, and the only way to the other sleep path is the 2:00 AM pass-out, which runs this same code.
        // Milestone 4 (Chunk 5): a fail wake lands at 50/100 (`options.wakeStamina`), NOT full — this
        // exact line was the consult's flagged risk (it runs on every sleep path and would overwrite
        // the rescue stamina). The bed and the KeyT debug rollover pass no `wakeStamina`, so they keep
        // the full refill. The demo farmer's bar is 100 (Player.js passes `maxStamina`); source 270.
        player.stamina = options.wakeStamina ?? player.maxStamina;
        player.exhausted = false;
        player.toolPower = 0;
        player.stopJittering(); // L8180-8184
        state.exhaustionTold = false;
        state.lowEnergyTold = false;
        state.lowStaminaTold = false; // Milestone 9: the low-stamina warning re-arms at dawn / load
        // Milestone 3: the Dusk Tonic's boost does not survive the night — the timer and the stat
        // it feeds go back together, the same pair KeyR and SNAPSHOT_IMPORTED clear (the boost is
        // a same-day effect; waking is a new day).
        state.speedBoostMinutesLeft = 0;
        player.addedSpeed = 0;

        // The watering can is deliberately *not* refilled. A partially full tank survives the night in the
        // shipped game, and the only thing that tops it up overnight is rain — a location property this demo
        // does not have yet. So the pond stays the only place to fill up.
        player.message = `Day ${day}: ${farmSummary?.grown ?? 0} crops grew, ${farmSummary?.ready ?? 0} ready to harvest.`;
        // The overnight sale's take (Game1.cs L8061) is reported here: gold only ever enters the farm
        // through the bin, so a night that shipped nothing sells nothing and says so by omission.
        const soldNote = farmSummary?.sold > 0 ? ` · shipped goods sold for ${farmSummary.sold}g` : '';
        toast(`Day ${day} — ${farmSummary?.ready ?? 0} ready to harvest${soldNote}.${watcherNote}`);
        // Milestone 4 (Chunk 5): the Cozy Fail State's rescue beat. Vance carried the farmer home;
        // the resolver's penalty is reported here, and the pendingFail guard's window closes with
        // the wake. A plain bed / debug rollover (no `fromFail`) keeps the day toast as the last word.
        if (options.fromFail) {
          state.pendingFail = null;
          toast((options.failNote ?? 'Vance found you passed out and carried you home.') + watcherNote);
        }
        // Milestone 9: the morning lead — from Day 2 on, the wake toast names the next concrete
        // step (the first unlit beacon's recipe) unless a fail note already had the last word.
        if (!options.fromFail && session.state.daysPlayed > 1) {
          const morningLead = nextLead({
            progression: session.state.progression,
            beacons: session.state.beacons,
            daysPlayed: session.state.daysPlayed,
          });
          if (morningLead != null) toast(`Lead: ${morningLead}${watcherNote}`);
        }
        // M20 (Q-198): Sunday morning — name the Harvest Table (open 6:00-17:30 on the town green).
        // Guarded on `!fromFail` like the lead above so a Saturday-night pass-out keeps Vance's
        // rescue/gold-loss toast as the last word. Sits before the Duskbell readout, which keeps
        // the last word when both fire.
        if (!options.fromFail && isSundayAt({ dayOfMonth: session.state.date?.dayOfMonth ?? 1 })) {
          toast(HARVEST_TABLE_LINES.open);
        }
        // M19 (Q-197): the Duskbell gamble's dawn readout — what bloomed, what the dark took. It
        // follows the lead so the morning's newest number is the last word when both fire.
        if (state.lastDuskGamble != null) {
          const bits = [];
          if (state.lastDuskGamble.bloomed > 0) {
            bits.push(`${state.lastDuskGamble.bloomed} Duskbell${state.lastDuskGamble.bloomed === 1 ? '' : 's'} bloomed`);
          }
          if (state.lastDuskGamble.withered > 0) {
            bits.push(`${state.lastDuskGamble.withered} withered to husk${state.lastDuskGamble.withered === 1 ? '' : 's'}`);
          }
          toast(`Duskbells overnight: ${bits.join(', ')}.`);
        }
        // Phase 15: the night is the save point — the demo writes the `'auto'` slot through the
        // same command the save menu drives, after the rollover, the warp-home and the refill
        // above, so the snapshot is the fresh morning. A failed write (quota, hostile storage)
        // toasts instead of throwing: the day already rolled, and the morning belongs to the
        // player whether or not the night was recorded.
        try {
          session.dispatch({ type: 'SAVE_GAME', slot: 'auto' });
        } catch (err) {
          toast(`Auto-save failed: ${err?.message ?? 'storage refused the write.'}`);
        }
        state.fadeTarget = 0;
        // M17 (Q-195): hand the Morning Report to the overlay once the morning frame is on screen
        // (so the dawn Night Strip shot is a real sunrise, not the black fade), then clear the
        // night's strip. A title return / load / KeyR bumps `morningReportSeq` and cancels this.
        if (shouldReport && reportData != null) {
          state.lastMorningReport = {
            ...reportData,
            seed: world.seed ?? 0,
            footerRight: `Night ${reportData.nightNumber} · seed ${world.seed ?? 0}`,
            strip: nightStripPanels(state.nightStrip),
          };
          state.nightStats = createNightStats(); // the new day's counters start clean
          if (morningReportOverlay != null) {
            // Every qualifying dawn takes a fresh token so two rollovers can never share one.
            state.morningReportSeq = (state.morningReportSeq ?? 0) + 1;
            const seq = state.morningReportSeq;
            engine.schedule(
              320,
              () => {
                // A warp fade in flight must not be captured as the dawn thumbnail; the pure guard
                // also rejects a stale token, a title return or a second rollover.
                if (!shouldOpenMorningReport({
                  currentSeq: state.morningReportSeq, seq, screen: state.screen,
                  sleeping: state.sleeping, fadeTarget: state.fadeTarget,
                })) return;
                captureNightStripShot('dawn');
                const withStrip = { ...state.lastMorningReport, strip: nightStripPanels(state.nightStrip) };
                state.lastMorningReport = withStrip;
                morningReportOverlay.open(withStrip);
                state.nightStrip = createNightStripState();
              },
              { name: 'morning-report', freeze: false },
            );
          } else {
            state.nightStrip = createNightStripState();
          }
        } else {
          resetNightLog();
        }
        engine.nextTick(() => {
          state.sleeping = false;
        });
      },
      { name: 'day-transition', freeze: true },
    );
  }

  // -------------------------------------------------------------------------
  // Draw layers. `order` sorts within the frame; `target` picks the render target,
  // so 'world' is blitted first, then 'light' (multiplied), then 'ui' on top.
  // -------------------------------------------------------------------------

  // Phase 3: the one host-side renderer for every location. Built once with the shell's fixed
  // scale and the ruleset's theme; the 'world' layer below calls `renderLocation` per frame. The
  // Stage B bundle rides along (null = every painter stays procedural).
  const sceneRenderer = new SceneRenderer({ pixelZoom: PIXEL_ZOOM, theme: stardewDemoRuleset.theme, atlases });

  // Phase 11.5: the debris describer. `describeDebris` is a method on the registry object literal, so
  // a bare reference passed as a callback would lose `this` — the wrapper keeps the binding in one
  // place and `paintDebris` stays a plain function of `(ctx, d, drawBadge, describe)`.
  const describeDebris = (qualified) => stardewDemoRuleset.theme.describeDebris(qualified);

  // Milestone 6 Stage B: binds the sprite bundle into the badge funnel — `paintDebris` stays a
  // plain function of `(ctx, d, drawBadge, describe)`, and the badge routes through the same one
  // `drawEntity` every other entity draws through (null bundle = the registry's box badge).
  const drawBadge = (c, descriptor, rect) => drawEntity(c, descriptor, rect, atlases);

  /**
   * The scene. `SceneRenderer` (engine/SceneRenderer.js) owns the order — ground, features, objects,
   * characters — and the viewport translate, so this layer adds the two things that are not part of the
   * location and are therefore still painted in screen space: the hover outline and the particles.
   *
   * Phase 11.0 wrapper: the whole scene paints in SIM pixels (64 px/tile) and this scales the view down
   * to logical pixels — the renderer half of the source's `pixelZoom = 4` art upscale (`Game1.cs` L101).
   * Everything inside `renderLocation` stays in sim coords; the outline and particles stay in logical space.
   */
  engine.addDrawLayer(
    {
      id: 'world',
      target: 'world',
      order: 10,
      draw(ctx, eng) {
        ctx.save();
        ctx.scale(VIEW_SCALE, VIEW_SCALE);
        // Phase 3 seam (draw): the one renderer paints the session's ACTIVE location — the farm until
        // the first warp, then the mine — through the same call, against the viewport `syncViewport`
        // wrote. The farm stands in while nothing is active.
        const loc = session.activeLocation ?? world;
        // Q-167: ripple-animate the sprite-drawn water in the terrain cache (4 fps, no-op without
        // atlases / water tiles; the engine clock freezes while paused so the pond pauses too).
        loc.updateWaterAnimation?.(eng.elapsedTime);
        sceneRenderer.renderLocation(ctx, loc, loc.viewport, {
          theme: stardewDemoRuleset.theme,
          terrain: { canvas: loc.terrainCanvas ?? null },
          farmer: player,
          paintPlayerArt,
          paintMonsterArt,
          paintNpcArt,
          paintProp,
          paintStoneObject,
          paintChest,
          paintShippingBin: (c, bin, atlasesArg) => paintShippingBin(c, bin, world.sharedShippingBin, atlasesArg),
          paintResourceClump,
          paintTree,
          paintGrass,
          debugBoxes: player.debugBoxes,
        });
        // Phase 11.5: the debris pass — every surviving chunk of every live `Debris` on the active
        // location, in the same SIM space as the scene. `renderLocation` restores the viewport
        // translate in its `finally` (SceneRenderer.js L233-237), so this pass opens its own; the
        // badge centres on the sim's chunk-centre convention (`chunk.X + 32, chunk.Y + 32`) — the
        // same point the pickup window reads, so the badge lands where the chunk collides.
        if (Array.isArray(loc.debris) && loc.debris.length > 0) {
          ctx.save();
          ctx.translate(-loc.viewport.x, -loc.viewport.y);
          // Stage B: the badge funnel carries the bundle, so a debris chunk paints its item cell
          // when the sheet is loaded and its registry badge otherwise (null bundle).
          for (const d of loc.debris) paintDebris(ctx, d, drawBadge, describeDebris);
          ctx.restore();
        }
        ctx.restore();

        // M12 (Q-189): the town-ritual warm halo. All three ritual windows sit in daylight/amber
        // (before the 18:00 darkness curve begins), so the night `'light'` pass can never paint
        // them — the glow belongs on the world layer itself, visible at any hour. Visual only:
        // it never enters the light registry and never feeds a safety/spawn read.
        const ritualLamp = session.activeLocationKey === OVERWORLD_KEY ? ritualLightAt(world.clock) : null;
        if (ritualLamp != null) {
          const c = camera.worldToLogical((ritualLamp.x + 0.5) * SIM_TILE, (ritualLamp.y + 0.5) * SIM_TILE);
          const radiusPx = ritualLamp.radius * ART_TILE * (0.92 + 0.08 * Math.sin(state.drift * 3 + ritualLamp.x));
          const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radiusPx);
          glow.addColorStop(0, 'rgba(255,196,110,0.34)');
          glow.addColorStop(0.55, 'rgba(255,176,86,0.16)');
          glow.addColorStop(1, 'rgba(255,176,86,0)');
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(c.x, c.y, radiusPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Hover outline sits above the ground and below the particles: `worldToLogical` places the
        // tile's top-left (shake included, like the world), and the rect is one ART tile.
        if (state.hover.valid) {
          const { x, y } = camera.worldToLogical(state.hover.tx * SIM_TILE, state.hover.ty * SIM_TILE);
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, ART_TILE - 1, ART_TILE - 1);
        }

        particles.draw(ctx);
      },
    },
    10,
  );

  engine.addDrawLayer(
    {
      id: 'light',
      target: 'light',
      order: 20,
      /**
       * Milestone 2: the night. The buffer composites with 'multiply' (GameEngine auto-assigns that to
       * any buffer named 'light'), so a transparent pixel leaves the world untouched and the `#0b1026`
       * fill tints it — its alpha is {@link darknessAt}'s curve (0 through the golden hour, ramping to
       * 0.82 across curfew → nightfall, held through the night). A cave floors the darkness at
       * {@link NIGHT_DARKNESS} whatever the clock says, so the Mine is dark at noon and a lit lantern
       * is the only thing that reads down there.
       *
       * Every light the registry knows for the active location — seeded statics, placed torches/wards
       * and the player's lantern (a dynamic light merged in via {@link lightsFor}) — punches a soft hole
       * out of the tint with 'destination-out' and lays a warm `#ffb85c` glow over it. The lantern's
       * radius is {@link lanternRadius}'s fuel tier and its flicker tier wobbles on `state.drift`, so
       * the glow breathes as the oil runs low. The lit windows are the zone facades' amber panes,
       * punched bright and tinted so they read as lights in the dark.
       */
      draw(ctx) {
        const view = engine.view;
        const key = session.activeLocationKey;
        const loc = session.activeLocation ?? world;
        // Milestone 2: the shelter rule. The darkness tint is the outdoors' night — a non-dark interior
        // keeps its own lamps and never darkens on the clock (safe at any hour, the HUD badge's rule).
        // A dark location (the Mine lobby and every shaft) floors the darkness at NIGHT_DARKNESS
        // whatever the clock says, so the Mine is dark at noon and a lit lantern is the only light down
        // there. The outdoor zones take the clock's curve untouched.
        let darkness = darknessAt(world.clock);
        // M13 (Q-192): F8's Pitch-Dark Chamber drains even the mine's usual ambient light.
        const mineLevel = activeMineLevel();
        const pressure = mineLevel == null ? null : pressureRoomAt(mineLevel);
        if (isDarkLocation(key)) {
          darkness = Math.max(darkness, pressure?.id === 'pitchDark' ? pressure.darkness : NIGHT_DARKNESS);
        } else if (loc.isOutdoors === false) darkness = 0;
        if (darkness <= 0.01) return;

        ctx.save();

        // 1. The darkness tint — alpha carries the strength, `#0b1026` is the night's cold blue.
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = darkness;
        ctx.fillStyle = COLORS.night;
        ctx.fillRect(0, 0, view.logicalWidth, view.logicalHeight);

        // 2. The lights: the registry's statics + placed lights for this location, plus the player's
        //    lantern as a dynamic light when it is lit. A dim (empty) lantern still rides — its 1.0-tile
        //    aura is a visible candle stub even though it repels nothing.
        const night = session.state.night;
        const lantern = night?.lantern ?? null;
        const lanternLight =
          lantern?.isOn
            ? {
                x: player.tilePoint.x,
                y: player.tilePoint.y,
                radius: lanternRadius(lantern),
                kind: 'lantern',
                tier: 'soft',
                repels: lanternRepels(lantern),
              }
            : null;
        // M10: crop lights ride the same dynamic-light list as the lantern — a mature Moon-Bloom
        // emits a cool glow at night, a mature Wick-Reed a warm ward, both visible in the dark.
        // M12 (Q-189): the ritual warm halo is painted on the world layer (all ritual windows are
        // before the 18:00 darkness curve), so it is deliberately not part of this night pass.
        const cropLights = cropLightsAt(loc);
        const lightExtras = [
          ...cropLights,
          ...(lanternLight != null ? [lanternLight] : []),
        ];
        const lights = night ? lightsFor(night.lightRegistry, key, lightExtras) : [];
        // Milestone 8: cull the light pass to the active viewport (+2 tiles) — the destination-out
        // punch and the warm glow only paint for lights whose tile-AABB (radius included) touches
        // the visible window. On the 120x96 overworld the registry can hold many lights; this is
        // the lightmap-culling half of the draw-loop budget.
        const viewport = loc.viewport;
        const visibleLights = lightsInViewport(lights, viewport, SIM_TILE, 2);

        // 3. Punch each light out of the tint and lay its warm glow over the revealed ground.
        // M18 (Q-196): linked Ember Braziers resist the Storm Night sputter; unlinked ones blink.
        const linkedBraziers = new Set(brazierLinkIds(lights));
        const flickerTier = lantern ? lanternTier(lantern) : 'steady';
        for (const light of visibleLights) {
          // The lantern rides with the farmer: its glow follows the exact standing pixel (the camera
          // anchor) so it glides smoothly instead of snapping tile-by-tile. The tile coords stay on
          // the light object for coverage math; only the draw position is the pixel.
          const c =
            light.kind === 'lantern'
              ? camera.worldToLogical(player.standingPixel.x, player.standingPixel.y)
              : camera.worldToLogical((light.x + 0.5) * SIM_TILE, (light.y + 0.5) * SIM_TILE);
          let radiusPx = light.radius * ART_TILE;
          // The flicker tier (1..24 fuel) breathes on the drift accumulator; steady and dim do not.
          // M10: light crops shimmer on the same clock — Moon-Bloom a slow tide, Wick-Reed a gentle ember.
          if (light.kind === 'lantern' && flickerTier === 'flicker') {
            radiusPx *= 0.85 + 0.15 * Math.sin(state.drift * 9);
          } else if (light.kind === 'moonBloom') {
            radiusPx *= 0.92 + 0.08 * Math.sin(state.drift * 2.2 + light.x * 1.3 + light.y * 0.7);
          } else if (light.kind === 'wickReed') {
            radiusPx *= 0.95 + 0.05 * Math.sin(state.drift * 5 + light.x * 1.1);
          }
          // M13 (Q-192) light-pass beats: Pitch-Dark shrinks every glow; Night 2's first cry makes
          // torches gutter; Storm Nights make streetlamps sputter on their own rhythm.
          if (pressure?.id === 'pitchDark') radiusPx *= pressure.lightScale;
          if (light.kind === 'torch' && state.torchFlickerMs > 0) {
            radiusPx *= 0.62 + 0.24 * Math.abs(Math.sin(state.drift * 24 + light.x * 1.7));
          }
          if ((light.kind === 'streetlamp' || light.kind === 'brazier') && state.stormActive) {
            radiusPx *= stormLampRadiusScale({
              kind: light.kind, x: light.x, drift: state.drift,
              emberLinked: light.kind === 'brazier' && linkedBraziers.has(light.id),
            });
          }
          // Punch: solid at the core, soft at the rim — the light fully clears the tint near its centre.
          const punch = ctx.createRadialGradient(c.x, c.y, radiusPx * 0.15, c.x, c.y, radiusPx);
          punch.addColorStop(0, 'rgba(0,0,0,1)');
          punch.addColorStop(0.55, 'rgba(0,0,0,0.9)');
          punch.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalCompositeOperation = 'destination-out';
          ctx.globalAlpha = 1;
          ctx.fillStyle = punch;
          ctx.beginPath();
          ctx.arc(c.x, c.y, radiusPx, 0, Math.PI * 2);
          ctx.fill();
          // Warm glow: `#ffb85c` over the punched ground, so every lit tile reads lamplit, not just
          // clear. M10: Moon-Bloom paints cool moon-blue and Wick-Reed an ember-amber.
          const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radiusPx);
          if (light.kind === 'moonBloom') {
            glow.addColorStop(0, 'rgba(150,215,255,0.36)');
            glow.addColorStop(1, 'rgba(150,215,255,0)');
          } else if (light.kind === 'wickReed') {
            glow.addColorStop(0, 'rgba(255,176,86,0.36)');
            glow.addColorStop(1, 'rgba(255,176,86,0)');
          } else if (light.kind === 'brazier') {
            glow.addColorStop(0, 'rgba(255,150,74,0.34)');
            glow.addColorStop(1, 'rgba(255,150,74,0)');
          } else if (light.kind === 'reflector') {
            glow.addColorStop(0, 'rgba(255,226,150,0.3)');
            glow.addColorStop(1, 'rgba(255,226,150,0)');
          } else {
            glow.addColorStop(0, 'rgba(255,184,92,0.30)');
            glow.addColorStop(1, 'rgba(255,184,92,0)');
          }
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(c.x, c.y, radiusPx, 0, Math.PI * 2);
          ctx.fill();
          // M15 (Q-193): a soft outer warm halo around lampion/static/torch lights (not crop lights).
          if (light.kind !== 'moonBloom' && light.kind !== 'wickReed') {
            const haloR = radiusPx * 1.55;
            const halo = ctx.createRadialGradient(c.x, c.y, radiusPx * 0.35, c.x, c.y, haloR);
            halo.addColorStop(0, 'rgba(255,190,110,0.11)');
            halo.addColorStop(1, 'rgba(255,176,86,0)');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(c.x, c.y, haloR, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 3b. M18 (Q-196): ember-line and reflector-beam tiles are lit for safety, growth and AI
        //     even beyond the radial cores — punch and glow them in the night pass too.
        if (night) {
          const networkLights = lights.filter((l) => l != null && (l.kind === 'brazier' || l.kind === 'reflector') && l.repels !== false);
          if (networkLights.length > 0) {
            const lightTile = (tx, ty, radiusTiles, glowAlpha) => {
              const c = camera.worldToLogical((tx + 0.5) * SIM_TILE, (ty + 0.5) * SIM_TILE);
              let r = radiusTiles * ART_TILE;
              if (pressure?.id === 'pitchDark') r *= pressure.lightScale;
              // Skip tiles wholly outside the logical viewport (a long beam can extend far off-screen).
              if (c.x + r < 0 || c.y + r < 0 || c.x - r > view.logicalWidth || c.y - r > view.logicalHeight) return;
              const punch = ctx.createRadialGradient(c.x, c.y, r * 0.15, c.x, c.y, r);
              punch.addColorStop(0, 'rgba(0,0,0,1)');
              punch.addColorStop(0.55, 'rgba(0,0,0,0.9)');
              punch.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.globalCompositeOperation = 'destination-out';
              ctx.globalAlpha = 1;
              ctx.fillStyle = punch;
              ctx.beginPath();
              ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
              ctx.fill();
              const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
              glow.addColorStop(0, `rgba(255,214,140,${glowAlpha})`);
              glow.addColorStop(1, 'rgba(255,214,140,0)');
              ctx.globalCompositeOperation = 'source-over';
              ctx.fillStyle = glow;
              ctx.beginPath();
              ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
              ctx.fill();
            };
            for (const tile of emberLineTiles(networkLights)) lightTile(tile.x, tile.y, 0.95, 0.12);
            for (const light of networkLights) {
              if (light.kind !== 'reflector') continue;
              for (const tile of reflectorBeamTiles(light)) lightTile(tile.x, tile.y, 0.85, 0.09);
            }
          }
        }

        // 4. The lit windows - the zone facades' amber panes. Punch the pane bright, then tint it, so a
        //    window reads as a light in the dark rather than a dark rectangle. Culled by the same
        //    viewport test (Milestone 8: the overworld's town and cabins carry many windows).
        if (Array.isArray(loc.litWindows)) {
          for (const w of loc.litWindows) {
            if (!tileRectInViewport(w, viewport, SIM_TILE, 2)) continue;
            const tl = camera.worldToLogical(w.x * SIM_TILE, w.y * SIM_TILE);
            const ww = w.w * ART_TILE;
            const wh = w.h * ART_TILE;
            ctx.globalCompositeOperation = 'destination-out';
            ctx.globalAlpha = 1;
            ctx.fillStyle = 'rgba(0,0,0,1)';
            ctx.fillRect(tl.x, tl.y, ww, wh);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 0.65;
            ctx.fillStyle = COLORS.lamp;
            ctx.fillRect(tl.x, tl.y, ww, wh);
          }
        }

        ctx.restore();
      },
    },
    20,
  );

  // Q-171: the night fog layer. A source-over buffer between the light and the ui: cool haze
  // bands, pale fog veils creeping in from the screen edges and slow world-space fog banks that
  // drift across the active outdoor map as the dark comes on (curfew -> nightfall; the Mine,
  // shafts and interiors stay fog-free). Drift rides `state.drift`, so a pause freezes the fog.
  engine.addDrawLayer(createNightFogLayer({
    session, world, state, camera, isDarkLocation,
    // M10: Fog Nights thicken the drifting banks (opt-in read so ordinary nights are unchanged).
    fogBoost: () => isFogNightNow(),
    // M13 (Q-192): Fog-Wall Nights thicken them another 22% on top (night-gated).
    fogWall: () => isFogWallEffectNow(),
    // M16 (Q-194): echo cycles thicken Fog-Wall nights a further 1.15x / 1.30x (only while walled).
    fogEcho: () => (isFogWallEffectNow() ? echoFogDensityScale(echoCycle(session.state.progression)) : 1),
    // M20 (Q-198): the Sunday-night Hollow Tide thickens the night fog (1.18x, outdoor nights only).
    fogTide: () => (isHollowTideEffectNow() ? VALLEYS_WEEK.hollowTide.fogDensityScale : 1),
    // M11: every relit Beacon thins the valley fog a little (10% per flame). Count the persisted
    // beacon bag directly (Beacon #3 lives in Mine F15 and has no overworld zone light row).
    fogThin: () => {
      const b = session.state.beacons ?? {};
      return ((b.homestead === true ? 1 : 0) + (b.woods === true ? 1 : 0) + (b.mine === true ? 1 : 0)) / 3;
    },
  }), 25);


  // Step 5: the three UI draw layers, built by their deps-injected factories.

  // M18 (Q-196): the light network's persistent world-space art — brazier bowls + ember links and
  // reflector posts + narrow beam wedges — drawn at logical resolution right after the world pass.
  engine.addDrawLayer(createLightNetworkLayer({
    session, camera, state,
    reducedMotion: () => reducedMotion(),
  }), 11);
  // M18 (Q-196): the Lantern Sight planning overlay — night tile coverage, light radii, network
  // beams/links and red raid approach lanes — UI order 26 (above signature nights 24, below combat
  // feel 28 and the HUD 30).
  engine.addDrawLayer(createLanternSightLayer({
    session, world, state, camera, player, isDarkLocation,
    reducedMotion: () => reducedMotion(),
  }), 26);

  // Phase 14: the outdoor rain/snow visual, screen-space over the scene and under the HUD.
  engine.addDrawLayer(createPrecipitationLayer({
    session, world, state,
    // M13 (Q-192): Storm Nights drive heavy, wind-leaned rain even on a forecast-Sun day (night only).
    storm: () => isStormEffectNow(),
  }), 20);
  // M13 (Q-192): fog-wall landmark veils, storm lightning, watcher whispers and the relic halo —
  // UI layer order 24 (above precipitation 20, below combat feel 28 and HUD 30).
  engine.addDrawLayer(createSignatureNightLayer({
    session, world, state, camera,
    fogWall: () => isFogWallEffectNow(),
  }), 24);
  // M15 (Q-193): weather/time transition art (puddles, chimney smoke, fireflies, leaves) and the
  // porch-chest highlight — UI layer order 22, above precipitation, below signature/combat/HUD.
  engine.addDrawLayer(createAtmosphereLayer({
    session, world, state, camera,
    reducedMotion: () => reducedMotion(),
  }), 22);

  // Milestone 3: the HUD's beacon tracker — the two seeded beacons and whether the farmer stands
  // near one right now (`beaconNear`, the same proximity the dialogue selector's beacon pool reads).
  // Milestone 5: the HUD's objective line — the headless {@link progressionObjective} precedence
  // (win -> epilogue -> live day-1 beat -> pinned errand -> hint) over the live bags. The shell
  // feeds the deps and reads the answer; the beat and errand channels stay separate (Q-4: a story
  // beat never writes `errands.pinnedId`). The resting hint is the shell's own line for the quiet
  // stretch after the tutorial closes and before an errand pins.
  // M14 (Q-190): the combat-feel and muted-phone readability overlay — swing arcs, lantern-bash
  // shockwave, Wailer wind-up arrow + wail-radius ring, off-screen threat edge chevrons, bell
  // ripple, hit flash and dodge streaks — on the UI buffer just under the HUD (order 28).
  engine.addDrawLayer(createCombatFeelLayer({ state, player, session, camera, world }), 28);

  engine.addDrawLayer(
    createHudLayer({
      world, player, session, state, isDarkLocation,
      // M10: crop lights count toward the HUD's SAFE/EXPOSED badge, like a lit lantern.
      extraLights: () => cropLightsAt(session.activeLocation ?? world),
      beaconTracker: () => ({ total: litBeaconLights().length, near: beaconNear() }),
      objectiveTracker: readObjective,
      // M17 (Q-195): the Dusk Forecast line under the objective — tonight's night at a glance.
      forecastTracker: () => {
        const forecast = forecastNow();
        return { text: forecast.hud, color: forecast.color };
      },
      // Milestone 6 (Gate-1 Q4): the canvas hotbar row stands down in touch mode — the
      // DOM strip owns the slots there (44px targets), and the HUD's toast rides higher
      // so it never renders underneath the strip.
      hideCanvasHotbar: () => touchMode.isTouch,
      // Touch layout: the DOM hotbar strip's top edge is measured live (safe-area insets and text
      // size differ per device), and the hint line lifts clear of it — strip height + a 6px gap +
      // the hint's own 11px glyph height (scaled by the text-size setting). 0 falls back to the
      // HUD's own 48px lift when the strip is hidden or unmeasured (e.g. the headless suites).
      touchStripLift: () => {
        const top = touchControls?.stripTop?.();
        if (typeof top !== 'number' || !(top > 0)) return 0;
        const viewH = engine.view.cssHeight;
        const scale = settings.get().textScale || 1;
        return Math.max(0, (viewH - top) + 6 - 11 * scale);
      },
      // Milestone 7: the text-size setting (HUD units per CSS px) — one of {1, 1.25}.
      uiScale: () => settings.get().textScale,
    }),
    30,
  );

  // Milestone 6 (Gate-1 Q3): the canvas PAUSED card suppresses while ANY DOM overlay is
  // up — every one of them pauses the engine, and the DOM card is the pause UI there.
  // Headless: every optional-chain answers `undefined`, nothing suppresses, the old card
  // stands — the headless fallback for the Escape arm above reads the same card.
  engine.addDrawLayer(
    createOverlayLayer({
      state,
      isOverlayOpen: () =>
        pauseOverlay?.isOpen() === true ||
        introOverlay?.isOpen() === true ||
        beaconVisionOverlay?.isOpen() === true ||
        fieldNotesOverlay?.isOpen() === true ||
        fieldGuideOverlay?.isOpen() === true ||
        photoOverlay?.isOpen() === true ||
        dialogueOverlay?.isOpen() === true ||
        npcShopOverlay?.isOpen() === true ||
        shopOverlay?.isOpen() === true ||
        saveOverlay?.isOpen() === true ||
        noticeBoardOverlay?.isOpen() === true ||
        minePrompt?.isOpen() === true ||
        morningReportOverlay?.isOpen() === true ||
        state.coldOpenActive === true ||
        epilogueOverlay?.isOpen() === true,
    }),
    40,
  );

  // M17 (Q-195): the live golden-hour Homestead behind the title card (order 46).
  engine.addDrawLayer(createTitleBackdropLayer({
    state,
    reducedMotion: () => reducedMotion(),
    beaconLit: () => {
      const progression = session.state.progression;
      return session.state.beacons?.homestead === true || echoCycle(progression) > 0;
    },
  }), 46);
  // M17 (Q-195): the playable cold open (order 48) — full-screen while `state.coldOpenActive`.
  engine.addDrawLayer(coldOpenLayer, 48);

  engine.addDrawLayer(
    createTitleLayer({
      world,
      session,
      state,
      uiScale: () => settings.get().textScale,
      isTouch: () => touchMode.isTouch,
      hasSave: () => hasAutoSave(),
    }),
    50,
  );

  game.state = state;
  game.session = session;
  game.debugPanel = debugPanel;
  game.minePrompt = minePrompt;
  game.shopOverlay = shopOverlay;
  game.saveOverlay = saveOverlay;
  game.dialogueOverlay = dialogueOverlay;
  game.npcShopOverlay = npcShopOverlay;
  game.noticeBoardOverlay = noticeBoardOverlay;
  game.epilogueOverlay = epilogueOverlay;
  game.introOverlay = introOverlay;
  game.morningReportOverlay = morningReportOverlay;
  game.coldOpenOverlay = coldOpenOverlay;
  // M17 (Q-195): First 60 Seconds & the One-More-Night Loop seams for QA/tests.
  game.startColdOpen = () => beginColdOpen('title');
  game.advanceColdOpen = advanceColdOpen;
  game.skipColdOpen = skipColdOpen;
  game.coldOpenState = () => state.coldOpen;
  game.forecastNow = forecastNow;
  game.captureNightStripShot = captureNightStripShot;
  game.hasAutoSave = hasAutoSave;
  game.handleMonsterEvent = handleMonsterEvent;
  game.noteKilledMonsters = noteKilledMonsters;
  game.coldOpenHolding = coldOpenHolding;
  game.titleButtonAtPointer = titleButtonAtPointer;
  // M18 (Q-196): light network + Lantern Sight seams for QA/tests.
  game.toggleLanternSight = toggleLanternSight;
  game.placeNetworkLight = placeNetworkLight;
  // M19 (Q-197): paranoia-night / Dusk Gamble QA seams.
  game.answerPorchKnock = () => answerPorchKnock(session.activeLocation ?? world);
  game.trySpawnNightScarecrow = () => trySpawnNightScarecrow(session.activeLocation ?? world, session.activeLocationKey);
  game.tryHarvest = tryHarvest;
  game.tryShip = tryShip;
  // M20 (Q-198): The Valley's Week QA seams.
  game.isHollowTideNow = isHollowTideNow;
  game.syncHarvestTable = syncHarvestTable;
  game.shareAtHarvestTable = shareAtHarvestTable;
  game.spawnHollowTide = () => spawnHollowTide(session.activeLocation ?? world, session.state.night, session.activeLocationKey);
  game.beginNewRun = beginNewRun;
  // M16 (Q-194): The Valley Remembers — New Game+ seams for QA/tests (pure rules in valleyRemembers.js).
  game.beginNewGamePlus = beginNewGamePlus;
  game.resetToFreshRun = resetToFreshRun;
  game.echoesNow = echoesNow;
  game.socialContext = socialContext;
  game.replayIntro = replayIntro;
  game.flushAutoSave = flushAutoSave;
  game.readTouchAction = readAction;
  game.cropLightsAt = cropLightsAt;
  game.isFogNightNow = isFogNightNow;
  // M14 (Q-190): combat-feel seams exposed for QA/headless tests (pure logic lives in combatFeel.js).
  game.tryDodge = tryDodge;
  game.tryLanternBash = tryLanternBash;
  game.haptic = haptic;
  // M13 (Q-192): Signature Nights seams for QA/tests.
  game.signatureNightNow = signatureNightNow;
  game.isStormNightNow = isStormNightNow;
  game.isFogWallNightNow = isFogWallNightNow;
  game.isStormEffectNow = isStormEffectNow;
  game.isFogWallEffectNow = isFogWallEffectNow;
  game.isFirstCryNow = isFirstCryNow;
  game.activeMineLevel = activeMineLevel;
  game.beaconVisionOverlay = beaconVisionOverlay;
  game.fieldNotesOverlay = fieldNotesOverlay;
  game.openFieldNotes = openFieldNotes;
  game.toggleFieldNotes = toggleFieldNotes;
  game.fieldGuideOverlay = fieldGuideOverlay;
  game.openFieldGuide = openFieldGuide;
  game.toggleFieldGuide = toggleFieldGuide;
  game.photoOverlay = photoOverlay;
  game.openPhotoMode = openPhotoMode;
  game.togglePhotoMode = togglePhotoMode;
  game.readPostcard = readPostcard;
  game.beaconAfterglowActive = beaconAfterglowActive;
  game.saves = saves;
  game.settings = settings;
  game.audio = audio;
  game.showTitle = showTitle;
  game.startPlaying = startPlaying;
  game.continueFromTitle = continueFromTitle;

  // The painters below are hoisted declarations, so returning the handle here is safe. Without this
  // line `startGame()` hands back `undefined` and the boot-time diagnostics have nothing to read.
  return game;

}
