/**
 * rulesets/stardewDemo/commands.js — the Stardew/Mine state and the faithful demo's command
 * handlers, registered on the generic `GameSession` command bus (`src/engine/GameSession.js`).
 *
 * The session itself knows nothing about mines, farmers or days: it runs the ruleset's middleware,
 * looks up the command, queues and notifies events. Every game rule lives here — `createStardewState`
 * builds the state bag from the session's leftover constructor options, and `stardewCommands` maps
 * command types to handlers. Handlers talk to the session through its public surface only
 * (`session.state`, `session.locations`, `session.activeLocationKey`, `session.emit`), so the engine
 * runtime carries no Stardew knowledge and lifts into another project untouched.
 *
 * The rules (demo-shell skill, Rule 4): input and HUD code never mutate ported internals. Keystrokes
 * and clicks become semantic **commands**; `GameSession.dispatch()` runs the ruleset's middleware,
 * executes the command against ported methods, and notifies subscribers — the debug panel and any
 * renderer listen via `session.onEvent`, while pollers take the queue once per frame via
 * `session.drainEvents()`.
 *
 * Command set — the skill's five, plus `CHECK_STONES`, which the source requires: `OnStoneDestroyed`
 * (GameLocation.cs L14836-14887) routes a break on a *generated* level to
 * `MineShaft.checkStoneForItems` (L14885), not straight to `breakStone` — that method is what decrements
 * `stonesLeftOnThisLevel` and rolls the ladder chance (MineShaft.cs L3662-3675). `BREAK_STONE` keeps
 * the plain `breakStone` call for non-generated levels (L14881).
 *
 * The mine-traversal commands: `WARP_LOCATION` (the `Game1.warpFarmer` shape, L9743-9756),
 * `ENTER_MINE_LEVEL` (`Game1.enterMine` L10552-10559 through the `GetMine` cache L5018-5044, landing
 * via `resetLocalState`'s warp L3456-3458), `CHECK_ACTION` (drains the `pendingAction` the ported mine
 * arm records instead of driving the follow-up inline, MineShaft.cs L3068-3139), and `FALL_DOWN_SHAFT`
 * (`enterMineShaft`/`afterFall` L3022-3060). `ADVANCE_DAY` drops the level cache, mirroring
 * `clearActiveMines` (L4758-4765).
 *
 * Phase 14: `ADVANCE_DAY` also owns the calendar and the weather rollover, in the source's order —
 * `_newDayAfterFade` (Game1.cs L7760-8500) advances `Date`/`stats.DaysPlayed` (L7778-7800), runs
 * `clearActiveMines` (L7908), `player.dayupdate` (L7915), `UpdateWeatherForNewDay` (L8342 →
 * L8815-8852), `ApplyWeatherForNewDay` (L8348 → L8854-8883), the per-location `DayUpdate` pass
 * (L8411-8415) and the rain re-wet sweep (L8467-8489). The date is the ported `WorldDate`
 * (`src/js/calendar/`), the deterministic weather rules the ported `getWeatherModificationsForDate`
 * (`src/js/weather/weather.js`), and the per-location flags the ported `LocationWeather`
 * (`src/js/weather/LocationWeather.js`); the shell supplies the two unported inputs — the per-season
 * precipitation roll (stands in for `data.WeatherConditions`, LocationWeather.cs L171-178) and the
 * day-save RNG bag — and mirrors the result onto every registered location, which the demo treats as
 * one valley weather context (no `LocationContextData` is ported, so every location shares the
 * "Default" context's weather exactly as `CopyWeatherFromLocation` would fold them).
 *
 * `CHECK_ACTION` also reads the tile under the active location's front-facing interaction point and
 * resolves the mine-side interactions the shell's `U`/`D`/`E` keys need: the `Mine` entrance's exit
 * ladder (tile 115) warps home, its entrance ladder (tile 173) enters the mine, and the elevator
 * platform (tile 112) on a `% 5` shaft floor opens the elevator prompt — the `MineElevatorMenu`
 * gate, `deepestMineLevel >= 5` (MineShaft.cs L3081-3086, GameLocation.cs L9806-9815). The tile
 * read uses the ported `GameLocation.getTileIndexAt` (L810, source L14784-14787); the entrance
 * branch is host-side because the ported `GameLocation.checkAction` consumes nothing (L950-952).
 */

import { LAYER, MINE_TILES, MINE_TILE_SHEET_ID } from '../../../js/constants.js';
import { WorldDate, seasonKey } from '../../../js/calendar/WorldDate.js';
import { getWeatherModificationsForDate } from '../../../js/weather/weather.js';
import { LocationWeather } from '../../../js/weather/LocationWeather.js';
import { createDaySaveRandom } from '../../../js/random.js';
// Milestone 2 (light): the lantern bag and the light registry ride the state bag and the serializer.
import { createLantern } from '../../../js/lighting/Lantern.js';
import { createLightRegistry, tickPlacedLights, pruneMineShaftLights, seedStaticLight, lightsFor } from '../../../js/lighting/LightRegistry.js';
// Milestone 9: the stations bag (greenhouse beds), the lit-field growth bonus and the crop table.
import { createStationsState, greenhouseAdvanceDay } from '../../../js/world/hollowStations.js';
import { litGrowthKeys, applyLitGrowth } from '../../../js/crops/litGrowth.js';
import { cropLightsFor } from '../../../js/crops/cropLights.js';
import { DIRT_STATE } from '../../../js/terrain/HoeDirt.js';
// M19 (Q-197): the Duskbell night-bloom gamble and the Storm Night calendar it samples.
import { resolveDuskGamble, applyDuskGamble } from '../../../js/crops/duskGamble.js';
import { stormNightAt } from '../../../js/monsters/signatureNights.js';
import { CROP_DATA } from '../constants.js';
// Milestone 3 (townsfolk, dialogue & errands): the headless errand bag and the townsfolk table.
// `createErrandState` seeds the notice board's persisted bag; `TOWNSFOLK_IDS` seeds a `{ met,
// rotation }` flag pair per townsfolk for the dialogue selector; `doorLockMinute` answers the
// per-door lock-out minute the `WARP_LOCATION` curfew gate reads, and `hasPerk` reads the bag for
// the Late-Night Kitchen perk that holds the Diner's door an hour past the bell. The serializer
// round-trips both bags.
import { createErrandState, hasPerk } from '../../../js/errands/ErrandManager.js';
import { TOWNSFOLK_IDS, doorLockMinute } from '../../../js/npcs/townsfolkData.js';
// Milestone 5 (Day-1 onboarding, beacons & the win/endless pair): the beacon bag and the
// progression bag seed fresh here and ride serializer v5. Both are import-free headless leaves
// (the same paths the shell's world/lighting seams import), so the ruleset keeps its leaf contract.
import { createBeaconState } from '../../../js/lighting/beacons.js';
import { createProgressionState } from '../../../js/progression/hollowProgression.js';
// Milestone 4 (mine floors 1-15): the finale floor constant — the host-side fall clamp and the
// F15 beacon seeding pin the same number the band module and the template selector use.
import { FINALE_MINE_LEVEL } from './mineLayouts.js';
// Milestone 8: the unified overworld's key + the Mine Entrance Arch landing (the lobby's exit
// ladder lands on the walkable tile north of the arch, never on the arch's step-on warp tile).
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../../../js/world/overworld.js';

/**
 * Phase 14, demo-only content: the per-season precipitation chance the weather roll answers with.
 * The source's `data.WeatherConditions` table (LocationWeather.cs L171-178, `LocationContextData` +
 * `GameStateQuery` — both unported) is what decides a location's tomorrow weather, so the demo
 * substitutes one draw per day: `random.NextDouble() < chance` for the season the forecast is for,
 * rain on the hit (snow in winter — winter precipitation is the `Snow` weather key, the one
 * `LocationWeather` flags as `isSnowing`, L154-155), sun on the miss. The chances themselves are
 * this demo's content choice — pinned as `Q-139` in `references/quirks.md` — but the shape is the source's:
 * one roll per location per day, folded into `weatherForTomorrow` only when no festival overrules.
 */
export const PRECIP_CHANCE = Object.freeze({ spring: 0.2, summer: 0.1, fall: 0.2, winter: 0.3 });

/**
 * The shell's stand-in for the `data.WeatherConditions` loop (LocationWeather.cs L171-178): roll
 * tomorrow's weather for the given date. Injected into {@link LocationWeather#updateDailyWeather}
 * as `rollWeatherForTomorrow`, so the ported class stays headless and this stays host-side.
 * @param {object|null} random the RNG bag the roll draws from (`Game1.random`'s stand-in)
 * @param {import('../../../js/calendar/WorldDate.js').WorldDate} tomorrow the date being forecast
 * @returns {string} `'Rain'` / `'Snow'` on the hit, `'Sun'` on the miss
 */
export function rollTomorrowWeather(random, tomorrow) {
  const key = seasonKey(tomorrow.season);
  const chance = PRECIP_CHANCE[key] ?? 0;
  if (chance > 0 && random != null && random.NextDouble() < chance) {
    return key === 'winter' ? 'Snow' : 'Rain'; // winter precipitation is snow (LocationWeather.cs L154-155)
  }
  return 'Sun';
}

/**
 * Builds the demo's state bag from the session's leftover constructor options — everything the
 * generic session does not own itself (locations and the active key stay on the session).
 *
 * @param {Object} [options]
 * @param {object|null} [options.farmer] the `Farmer` stand-in commands pass as `who`
 * @param {object|null} [options.rng] a `System.Random`-shaped stand-in for `Game1.random`
 * @param {import('../../../js/calendar/WorldDate.js').WorldDate|null} [options.date] the starting
 *   date; the parameterless {@link WorldDate} default (Spring 1, Year 1) when omitted
 * @param {number} [options.daysPlayed=1] the 1-based `Game1.stats.DaysPlayed` stand-in (L7779)
 * @param {string} [options.weatherForTomorrow='Sun'] the starting forecast — `Game1.weatherForTomorrow`'s
 *   boot value (Game1.cs L3171)
 * @returns {{
 *   farmer: object|null, rng: object|null,
 *   mineLevels: Map<number, object>, deepestMineLevel: number, day: number,
 *   date: import('../../../js/calendar/WorldDate.js').WorldDate, daysPlayed: number,
 *   weatherForTomorrow: string, wasRainingYesterday: boolean,
 *   isRaining: boolean, isSnowing: boolean, isLightning: boolean, isDebrisWeather: boolean, isGreenRain: boolean,
 *   defaultWeather: import('../../../js/weather/LocationWeather.js').LocationWeather
 * }}
 */
export function createStardewState({ farmer = null, rng = null, date = null, daysPlayed = 1, weatherForTomorrow = 'Sun' } = {}) {
  // Phase 14: the weather state. The source keeps one `LocationWeather` per location context behind
  // `netWorldState.GetWeatherForLocation` (NetWorldState.cs L841-853), with "Default" the valley's
  // own context; `LocationContextData` is unported, so the demo keeps exactly one — the Default —
  // seeded with the day-one answer (no flags raised, sun today and sun forecast), and every
  // rollover mirrors its `isRaining` onto each registered location (see `ADVANCE_DAY`). The
  // `weather` seed is the flag-derived answer the `CopyFrom` fallback chain would give an empty
  // weather string with no flags raised (LocationWeather.cs L191-213): `'Sun'`.
  const defaultWeather = new LocationWeather();
  defaultWeather.weather = 'Sun';
  defaultWeather.weatherForTomorrow = 'Sun';
  const worldDate = date ?? new WorldDate();
  return {
    farmer,
    rng,
    /**
     * The mine-level cache — the demo's stand-in for `MineShaft.activeMines` (MineShaft.cs L75) and its
     * `GetMine(string)` lookup (L5018-5044): level number -> the generated mine shaft. `GetMine` reuses a
     * cached shaft for the level and only generates a fresh one on a miss (`new MineShaft(level)` L5040 +
     * `generateContents` L5042); keying by level number is the same identity. `ADVANCE_DAY` drops it,
     * mirroring `clearActiveMines` (L4758-4765, run on the new day at Game1.cs L7908).
     * @type {Map<number, object>}
     */
    mineLevels: new Map(),
    /**
     * `Game1.player.deepestMineLevel` (MineShaft.cs L3431) — the deepest non-side-branch level reached this
     * run. The ported `Farmer` carries no such field, so the demo tracks it in state (a cited
     * deviation, like `MineShaft.pendingAction`); C# resets it nowhere, so it persists for the session's
     * life.
     * @type {number}
     */
    deepestMineLevel: 0,
    /** Session day counter — the shell's stand-in for `Game1.dayOfMonth` where the farm's own
     *  counter is not registered here (the demo keeps the farm's day in `FarmWorld`). Seeded from the
     *  date's own day so a custom start date agrees with the calendar from the first frame. */
    day: worldDate.dayOfMonth,
    /**
     * The ported calendar date (Phase 14) — the `Game1.date` / `Game1.dayOfMonth` stand-in. `ADVANCE_DAY`
     * advances `totalDays` and reads `dayOfMonth`/`seasonKey` off it, exactly like `_newDayAfterFade`
     * (Game1.cs L7778-7800). @type {import('../../../js/calendar/WorldDate.js').WorldDate}
     */
    date: worldDate,
    /**
     * `Game1.stats.DaysPlayed` (Game1.cs L7779 increments it before the weather call) — the 1-based
     * counter `getWeatherModificationsForDate` consumes for its deterministic arms. @type {number}
     */
    daysPlayed,
    /**
     * The valley forecast the next `getWeatherModificationsForDate` call folds into — `Game1.weatherForTomorrow`
     * (boot value `'Sun'`, Game1.cs L3171). `ADVANCE_DAY` recomputes it (L8817). @type {string}
     */
    weatherForTomorrow,
    /** `Game1.wasRainingYesterday` (L8826) — whether the day that just ended was wet or stormy. @type {boolean} */
    wasRainingYesterday: false,
    /** The mirrored "Default"-context flags (L8856-8862) — `Game1.isRaining` & friends. @type {boolean} */
    isRaining: false,
    isSnowing: false,
    isLightning: false,
    isDebrisWeather: false,
    isGreenRain: false,
    /**
     * The one "Default"-context `LocationWeather` (NetWorldState.cs L841-853) — seeded with the
     * day-one answer (sun today, sun forecast). `ADVANCE_DAY` folds the forecast into it and mirrors
     * its flags onto every registered location.
     * @type {import('../../../js/weather/LocationWeather.js').LocationWeather}
     */
    defaultWeather,
    /**
     * Milestone 2: the night state — the lantern bag and the light registry. Both are persisted
     * (the serializer's `night` payload key); the static lights are re-seeded by the shell at boot
     * and never stored. Phase and the midnight surge are NOT stored — {@link isCurfew} /
     * {@link isNight} / {@link isMidnightSurge} derive them from `farmer.world.clock` on read.
     * @type {{ lantern: import('../../../js/lighting/Lantern.js').LanternBag,
     *          lightRegistry: import('../../../js/lighting/LightRegistry.js').LightRegistry }}
     */
    night: {
      lantern: createLantern(),
      lightRegistry: createLightRegistry(),
    },
    /**
     * Milestone 3: the townsfolk dialogue flags and the errand bag. `npcs` is keyed by townsfolk id —
     * each a `{ met, rotation }` pair the dialogue selector reads (`met` gates the first-meeting pool,
     * `rotation` indexes the daytime chatter); the shell flips `met` and bumps `rotation` after each
     * conversation. Vance's `taught` list grows when he teaches a recipe. `errands` is the notice
     * board's persisted bag (`{ completed, pinnedId }`). Both seed fresh here so every run starts from
     * the same empty slate; the serializer round-trips them.
     * @type {{ [id: string]: { met: boolean, rotation: number, taught?: string[] } }}
     */
    npcs: Object.fromEntries(TOWNSFOLK_IDS.map((id) => [id, { met: false, rotation: 0 }])),
    /** @type {{ completed: string[], pinnedId: string|null }} */
    errands: createErrandState(),
    /**
     * Milestone 5: the three Beacons, all dark at boot — the shell's world builder seeds their
     * static lights ONLY when the matching flag is lit, so a fresh run's beacons are unlit world
     * furniture until the player relights them in person. Serializer v5 persists the bag; a v4
     * payload migrates to exactly this shape.
     * @type {{ homestead: boolean, woods: boolean, mine: boolean }}
     */
    beacons: createBeaconState(),
    /**
     * Milestone 5: the Day-1 beat spine and the win/endless pair (the headless
     * `js/progression/hollowProgression.js` bag). `beatIndex` 0-3 names the live beat, 4 means the
     * intro is done; `day1IntroDone` closes on BOTH day-1 exits (sleep and pass-out);
     * `starterChestClaimed` gates the porch chest's one-time loot; `foragedToday` carries the
     * night-harvest respawn marks (cleared on ADVANCE_DAY). Serializer v5 persists the whole bag;
     * a v4 payload migrates to the CLOSED shape (Q-5 — an old save is never hijacked into the
     * tutorial).
     */
    progression: createProgressionState(),
    /**
     * Milestone 9: the Hollow's station state (js/world/hollowStations.js) — discovered map
     * markers, the Greenhouse's four beds, the per-day Clinic / Colony House latches, the Church
     * ledger cursor and the first cabin's one-time cache. Serializer v7 persists the bag; pre-v7
     * payloads migrate to a fresh one.
     */
    stations: createStationsState(),
  };
}

/**
 * Move the session's farmer between the registered locations' character maps — the
 * `Game1.warpCharacter` seam (Game1.cs L9694-9721): remove from the old location's `characters`
 * (which nulls `currentLocation`, GameLocation.js removeCharacter), add to the target's (which
 * re-sets it), and switch the active key. The demo's `update`/`drawEntities` seams run on
 * `session.activeLocation`, so every warp that changes location must carry the membership with
 * it — the source performs the same three steps inside `warpCharacter` before `currentLocation`
 * lands on the target. No farmer: the key still switches (the location is active either way);
 * an unregistered key: nothing moves and nothing switches.
 *
 * @param {import('../../../engine/GameSession.js').GameSession} session
 * @param {string} key the target location key
 * @param {object} [from] the location the farmer leaves — defaults to the current active location
 * @returns {boolean} true when the target resolved and the switch ran
 */
function moveFarmerCharacter(session, key, from = session.activeLocation) {
  const target = session.locations.get(key) ?? null;
  if (!target) return false;
  const { farmer } = session.state;
  if (farmer) {
    if (from && from !== target) from.removeCharacter(farmer); // L9694-9700: nulls currentLocation
    target.addCharacter(farmer); // L9710-9721: re-sets currentLocation = target
  }
  session.activeLocationKey = key;
  return true;
}

/**
 * `MineShaft.clearActiveMines` (MineShaft.cs L4758-4765, run on the new day at Game1.cs L7908):
 * drop the mine-level cache and every ephemeral shaft location, so a shaft never gets a
 * `dayUpdate` for the day it is deleted on. The regex matches the key derivation in
 * {@link enterMineLevel}: `GetLevelName` returns exactly `UndergroundMine${level}` (C# L4933), so
 * duck-typed keys and this removal agree. Non-mine locations (the entrance `Mine`) stay. Exported
 * for the persistence layer (`LOAD_GAME` clears the same caches before rebuilding state — the
 * shafts are caches, never save data).
 *
 * @param {import('../../../engine/GameSession.js').GameSession} session
 */
export function clearActiveMineShafts(session) {
  const { mineLevels, farmer } = session.state;
  mineLevels.clear();
  for (const key of [...session.locations.keys()]) {
    if (/^UndergroundMine\d+$/.test(key)) {
      // A day rolled over inside the mine (the F2 panel's "Day +1"): detach the farmer from the
      // shaft being deleted BEFORE it goes, so his `currentLocation` never dangles on a removed
      // location — `removeCharacter` nulls it (GameLocation.js L1057-1059), exactly as leaving a
      // location would. The active key clears with it (below). The guard mirrors
      // {@link moveFarmerCharacter}: a session may carry no farmer at all.
      if (farmer) session.locations.get(key).removeCharacter?.(farmer);
      session.locations.delete(key);
      if (session.activeLocationKey === key) session.activeLocationKey = null;
    }
  }
}

/**
 * The `Game1.warpFarmer` body, shared by the `WARP_LOCATION` command and the mine-entrance exit arm
 * of `CHECK_ACTION` so both warps are one atomic move: move the farmer between the registered
 * locations' character maps ({@link moveFarmerCharacter}), center on the tile, set the facing, and
 * clear the elevator flag on arrival. `flip` reverses the facing (L9745); an explicit `facing` wins
 * over it (L9748-9751). An unregistered `key` aborts before the farmer moves — the move and the
 * switch stand or fall together.
 *
 * @param {import('../../../engine/GameSession.js').GameSession} session
 * @param {{ x: number, y: number, key?: string, facing?: number, flip?: boolean }} command
 * @returns {boolean} true when the warp ran (false only for an unregistered `key`)
 */
function warpFarmer(session, command) {
  if (typeof command.key === 'string' && !moveFarmerCharacter(session, command.key)) return false;
  const { farmer } = session.state;
  if (farmer) {
    farmer.centerOnTile(command.x, command.y); // Character.js L527-531: exact at any tileSize
    if (typeof command.facing === 'number') {
      farmer.facingDirection = command.facing; // L9748-9751: the explicit facing wins
    } else if (command.flip) {
      farmer.facingDirection = (farmer.facingDirection + 2) % 4; // L9745
    }
    farmer.ridingMineElevator = false; // LocationRequest.cs L32: every warp clears it
  }
  session.emit({ type: 'WARPED', x: command.x, y: command.y, key: command.key ?? null });
  return true;
}

/**
 * The mine tile index under `(x, y)` on the Buildings layer of the mine sheet, or `null` when there
 * is no mine tile there. The read is the ported `GameLocation.getTileIndexAt` (L810, source
 * L14784-14787) — the same one `MineShaft.checkAction` uses for its own tile arms (L1094) — narrowed
 * to the `mine` sheet (`MINE_TILE_SHEET_ID`, MineShaft.cs L71), which answers `-1` for an empty cell
 * or a tile on another sheet. Host-side: the audit's host detection covers `src/games/`, and the
 * entrance branch needs this read because the ported `GameLocation.checkAction` consumes nothing
 * (L950-952) at the `Mine` entrance.
 *
 * @param {object} loc the active location
 * @param {number} x @param {number} y
 * @returns {number|null} the tile index, or `null`
 */
function mineTileAt(loc, x, y) {
  if (typeof loc.getTileIndexAt !== 'function') return null;
  const index = loc.getTileIndexAt(x, y, LAYER.BUILDINGS, MINE_TILE_SHEET_ID); // L14784-14787
  return index < 0 ? null : index;
}

/**
 * Enter a generated mine level — the demo's `Game1.enterMine` (Game1.cs L10552-10559) through
 * the `GetMine(string)` cache (MineShaft.cs L5018-5044): a cached shaft for the level is reused
 * (L5029-5038), a miss builds one through the ruleset factory — the `new MineShaft(level)` L5040 +
 * `generateContents()` L5042 pair, the factory owning both — then mirrors `resetLocalState`'s entry
 * state (L3413-3463): the elevator-light arm (L3421-3427), `deepestMineLevel` (L3429-3431) and the
 * arrival warp (L3456-3458 — `mineEntrancePosition` L634-641, which overrides `enterMine`'s (6, 6)
 * L10554). Facing 2 on every entry, as `enterMine` passes it (L10554 → the warpFarmer overload
 * L9748-9751). M4 Chunk 4 adds one host-side arm: entering the finale floor (`FINALE_MINE_LEVEL`)
 * seeds Beacon #3 as a static light on the chamber's `elevatorLightSpot`.
 *
 * @param {import('../../../engine/GameSession.js').GameSession} session
 * @param {number} level the level to enter
 * @param {string|null} [via] how the player got here — `'elevator'` when the MineElevatorMenu
 *   click set `ridingMineElevator` before the warp (MineElevatorMenu.cs L94-95); any other value
 *   or omission is a ladder, shaft or direct entry
 * @returns {object} the entered shaft
 */
function enterMineLevel(session, level, via = null) {
  const { mineLevels, farmer } = session.state;
  // GetMine L5029-5038: the cache is keyed by the level's name — keyed by level number here, the
  // same identity. A miss (L5040-5042) builds and generates a fresh shaft: the factory pair.
  let shaft = mineLevels.get(level);
  if (!shaft) {
    shaft = session.ruleset.factories.createMineShaft(level);
    mineLevels.set(level, shaft);
  }
  // The location key is the level name (L5031: `mine.Name == name`), duck-typed off the shaft's
  // constructor so the demo keeps no import and no `instanceof` across ports. The ported static
  // returns exactly `UndergroundMine${level}` (MineShaft.js GetLevelName ← C# L4933), so the
  // regex removal in ADVANCE_DAY agrees with this derivation.
  const key = shaft.constructor.GetLevelName?.(level) ?? `UndergroundMine${level}`;
  session.locations.set(key, shaft);
  // The farmer joins the entered level's character map and the active key switches with it
  // (Game1.cs L9694-9721 `warpCharacter`): leave the previous location's `characters`, join this
  // one's, set `currentLocation`. `updateCharacters`/`drawEntities` run on `session.activeLocation`,
  // so the membership move is part of the entry — farmer or not, the key switches.
  moveFarmerCharacter(session, key);

  // resetLocalState L3421-3427: a pending ding takes the delayed-light timer instead (L3423:
  // `timeUntilElevatorLightUp = 1500`, unported); otherwise a fresh elevator floor lights up.
  // The ported `elevatorShouldDing` defaults false, so the else-if is the arm that runs on entry.
  if (shaft.elevatorShouldDing) {
    // L3423 — the delayed-light timer, unported: nothing to do here yet.
  } else if (shaft.mineLevel % 5 === 0 && shaft.getMineArea() !== 121) {
    shaft.setElevatorLit(); // L3427: paint tile 48 at ElevatorLightSpot (L540)
  }

  // M4 Chunk 4 / M5: Beacon #3 — the finale chamber's brazier is a static beacon light seeded onto the
  // compiled `elevatorLightSpot` (the `L` tile of FINALE_CHAMBER_F15; the `% 5` arm above paints the
  // tile-48 sprite on the same tile, the two coexist). Idempotent per tile, and shaft lights are
  // pruned by ADVANCE_DAY / save import (`pruneMineShaftLights`), so every entry re-seeds it —
  // the beacon is world furniture, never persisted. Radius 7.5 is the M4 pin (the consult's
  // brazier coverage — the Hollowed Guardian stands just outside it).
  // Milestone 5: the seeding is RELIGHT-GATED — the brazier is cold stone until the player relights
  // Beacon #3 in person (`js/lighting/beacons.js`), so an un-lit F15 entry seeds no light and the
  // guardians fight in the dark (the arena-fairness browser pin). A session predating the bag (a v4
  // load mid-deserialize) null-guards to "unlit".
  if (level === FINALE_MINE_LEVEL && shaft.ElevatorLightSpot && session.state.night && session.state.beacons?.mine === true) {
    const spot = shaft.ElevatorLightSpot;
    seedStaticLight(session.state.night.lightRegistry, key, spot.x, spot.y, 'beacon', 7.5);
  }

  // resetLocalState L3429-3431: the deepest non-side-branch level reached this run. The ported
  // Farmer carries no such field, so the demo tracks it in state (a cited shell stand-in); the source
  // resets it nowhere, so it persists for the session's life. Only the quarry (77377) is a side
  // branch (isSideBranch ← C# L3898-3905).
  if (!shaft.isSideBranch(level)) {
    session.state.deepestMineLevel = Math.max(session.state.deepestMineLevel, level); // L3431
  }

  // The arrival warp (L3456-3458). `via: 'elevator'` mirrors the menu click: the flag the warp
  // tile reads is set before the warp (MineElevatorMenu.cs L94-95), and every warp clears it on
  // arrival (LocationRequest.cs L32: `Warped` runs `ridingMineElevator = false`).
  if (via === 'elevator' && farmer) {
    farmer.ridingMineElevator = true; // MineElevatorMenu.cs L94
  }
  if (farmer) {
    const warp = shaft.mineEntrancePosition(farmer); // L3456: under the elevator when riding it (L636-640), else under the ladder (L638)
    farmer.centerOnTile(warp.x, warp.y); // L3457-3458: the warp target tiles
    farmer.facingDirection = 2; // enterMine L10554: facing 2 on every mine entry (down)
    farmer.ridingMineElevator = false; // LocationRequest.cs L32: Warped clears the flag on arrival
  }
  session.emit({ type: 'MINE_ENTERED', level, key, via });
  return shaft;
}

/**
 * The demo's command handlers, registered on the engine session on top of its built-in
 * `SWITCH_LOCATION`. Handler shape: `(command, session) => result`.
 */
export const stardewCommands = {
  /**
   * Builds a generated mine level through the ruleset factory and activates it. The factory owns
   * instantiation (so a custom game can return `CustomMineShaft extends MineShaft`); the command owns
   * the map attachment, because the caller supplies the stub map. The key defaults to `'MineShaft'`
   * — the test seam's name, deliberately NOT the `UndergroundMine${level}` derivation
   * {@link enterMineLevel} uses, so ADVANCE_DAY's regex drop never touches a debug-generated level.
   *
   * The activation mirrors {@link enterMineLevel}'s membership move (Game1.cs L9694-9721): the
   * farmer leaves the old location's character map and joins this one's, and `currentLocation`
   * follows — a generated level the Debug Inspector activates must not leave him a member of two
   * maps with a stale `currentLocation`. The level cache (`state.mineLevels`) is deliberately NOT
   * touched: this command registers a caller-built shaft under a caller-chosen key, and the cache
   * is the entry route's own (`enterMineLevel` fills it on a miss).
   * @param {{ level: number, map?: object|null, stonesLeft?: number, key?: string }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  GENERATE_MINE_LEVEL(command, session) {
    const shaft = session.ruleset.factories.createMineShaft(command.level, command.map ?? null);
    // `stonesLeftOnThisLevel` (MineShaft.cs L219-229) is assigned when the level loads — the source's
    // `Game1` does it, so the command does it here rather than a UI handler poking the field.
    if (typeof command.stonesLeft === 'number') shaft.stonesLeftOnThisLevel = command.stonesLeft;
    const key = command.key ?? 'MineShaft';
    session.locations.set(key, shaft);
    // The character-map move with the key switch ({@link moveFarmerCharacter}): out of the old map,
    // into this one, `currentLocation` re-set. No farmer is a no-op — the key still switches.
    moveFarmerCharacter(session, key);
    session.emit({ type: 'MINE_LEVEL_GENERATED', level: command.level, key });
    return shaft;
  },

  /**
   * `Tool.doFunction(location, x, y, power, who)` (Tool.js L263) — the same call the demo's swing
   * path makes; pixel coordinates, the source's shape. With no active location the swing has nothing
   * to act on: the tool is skipped (no crash on a null location) and `TOOL_USE_SKIPPED` records it.
   * @param {{ tool: object, pixelX: number, pixelY: number, power?: number }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  USE_TOOL(command, session) {
    const loc = session.activeLocation;
    if (loc == null) {
      session.emit({ type: 'TOOL_USE_SKIPPED' });
      return null;
    }
    const result = command.tool.doFunction(
      loc,
      command.pixelX,
      command.pixelY,
      command.power ?? 1,
      session.state.farmer,
    );
    session.emit({ type: 'TOOL_USED', command, result });
    return result;
  },

  /**
   * The non-generated-level route (GameLocation.cs L14881): `breakStone` straight (GameLocation.js
   * L925+). The port answers `experience > 0` (L15129) — true whenever a ported farmer broke it; the
   * event records what it answered. With no active location the break is skipped and
   * `STONE_BREAK_SKIPPED` records it.
   * @param {{ stoneId: string, tileX: number, tileY: number }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  BREAK_STONE(command, session) {
    const loc = session.activeLocation;
    if (loc == null) {
      session.emit({ type: 'STONE_BREAK_SKIPPED', tileX: command.tileX, tileY: command.tileY });
      return null;
    }
    const dropped = loc.breakStone(command.stoneId, command.tileX, command.tileY, session.state.farmer, session.state.rng);
    session.emit({ type: 'STONE_BROKEN', tileX: command.tileX, tileY: command.tileY, dropped });
    return dropped;
  },

  /**
   * The generated-level route (GameLocation.cs L14885): `MineShaft.checkStoneForItems` (L3652-3749)
   * decrements `stonesLeftOnThisLevel` (L3662) and rolls the ladder chance (L3663-3675), then calls
   * `breakStone` itself (L3676). Locations without the method (plain `GameLocation`) answer null.
   * @param {{ stoneId: string, tileX: number, tileY: number }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  CHECK_STONES(command, session) {
    const loc = session.activeLocation;
    if (loc == null || typeof loc.checkStoneForItems !== 'function') {
      session.emit({ type: 'STONE_CHECK_SKIPPED', tileX: command.tileX, tileY: command.tileY });
      return null;
    }
    const broke = loc.checkStoneForItems(command.stoneId, command.tileX, command.tileY, session.state.farmer);
    session.emit({
      type: 'STONE_CHECKED',
      tileX: command.tileX,
      tileY: command.tileY,
      broke,
      stonesLeft: loc.stonesLeftOnThisLevel,
      ladderHasSpawned: loc.ladderHasSpawned,
    });
    return broke;
  },

  /**
   * `Game1.warpFarmer` (Game1.cs L9743-9756): move the farmer onto a tile of the active location.
   * `flip` reverses the facing (L9745: `(FacingDirection + 2) % 4`); an explicit `facing` wins over
   * it (L9748-9751: the int-facing overload); neither keeps the facing. Every warp clears the
   * elevator flag on arrival, like `LocationRequest.Warped` (L32). An optional `key` also moves the
   * farmer between the registered locations' character maps — {@link moveFarmerCharacter}
   * (Game1.cs L9694-9721) — and switches the active location, so a farm <-> mine warp is one atomic
   * command. An unregistered key aborts the whole warp before the farmer moves: no teleport on the
   * old location, no switch, no WARPED event — the move and the switch stand or fall together.
   *
   * Milestone 2 (curfew): a warp into a `curfewLocked` location (the four town interiors) is
   * refused from 18:00 on — no move, no switch, no WARPED — and the handler emits `WARP_REFUSED`
   * (the shell toasts the refusal and skips its fade). The clock is read off the farmer's world
   * (`farmer.world.clock`, the single stored minute); a session with no farmer or no clock has no
   * curfew to enforce and the warp runs. The serializer's load-time re-dispatch passes
   * `bypassCurfew: true` — a save taken at 23:00 must still load its farmer back onto the tile he
   * saved on, even inside a town.
   * @param {{ x: number, y: number, key?: string, facing?: number, flip?: boolean, bypassCurfew?: boolean }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   * @returns {boolean} true when the warp ran; false for an unregistered `key` or a curfew refusal
   */
  WARP_LOCATION(command, session) {
    if (typeof command.key === 'string' && command.bypassCurfew !== true) {
      const target = session.locations.get(command.key) ?? null;
      const clock = session.state.farmer?.world?.clock;
      if (target?.curfewLocked === true && typeof clock === 'number') {
        // Milestone 3: the lock minute is per-door, not one bell for all — `doorLockMinute`
        // answers the curfew bell (1080) for every interior except the Diner with the
        // Late-Night Kitchen errand done, which holds an hour past it (1140). The perk read is
        // the persisted errand bag; a session without one has no perk and the bell rules.
        const lateKitchen = hasPerk(session.state.errands ?? { completed: [] }, 'lateNightKitchen');
        if (clock >= doorLockMinute(command.key, lateKitchen)) {
          session.emit({ type: 'WARP_REFUSED', key: command.key, minute: clock, reason: 'curfew' });
          return false;
        }
      }
    }
    return warpFarmer(session, command);
  },

  /**
   * `Game1.enterMine` (Game1.cs L10552-10559) through the `GetMine` cache (MineShaft.cs
   * L5018-5044) — see {@link enterMineLevel}. `via` models how the player got here: `'elevator'`
   * is the MineElevatorMenu click (MineElevatorMenu.cs L94-95 — the flag set before the warp);
   * anything else is a ladder, shaft or direct entry. The menu's `lowestLevelReached >= 5` gate
   * (GameLocation.cs L9806-9815) belongs to the overlay, not the command.
   * @param {{ level: number, via?: string|null }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  ENTER_MINE_LEVEL(command, session) {
    return enterMineLevel(session, command.level, command.via ?? null);
  },

  /**
   * MineShaft.checkAction (L3068-3139) records the consumed arm into `pendingAction` — the source
   * carries no pending field, it drives each follow-up inline (the menu at L3084, the inline
   * `enterMine` at L3099). The command drains the record here: `ladderDown` descends immediately
   * (L3098-3101 enters inline), `exit` warps out of the mine (ExitMine_Leave, GameLocation.cs
   * L12393-12407), and `elevator`/`shaft`/`coalCart` are recorded only — the shell drives those
   * follow-ups (the menu click arrives as `ENTER_MINE_LEVEL`, the jump as `FALL_DOWN_SHAFT`).
   *
   * Before the fall-through the command reads the Buildings-layer tile under the interaction point
   * ({@link mineTileAt}) and resolves the mine-entrance markers host-side — the ported
   * `GameLocation.checkAction` consumes nothing at the `Mine` entrance (L950-952), so the entrance
   * has no ported arm to record into `pendingAction`:
   *
   *   - `U` = 115 (`LADDER_UP_EXIT`) at the entrance: the farmer climbs out to the Homestead's north
   *     trail, landing one tile inside the ring opening facing down ({@link warpFarmer}).
   *   - `D` = 173 (`LADDER_DOWN`) at the entrance: descend into the mine — `ENTER_MINE_LEVEL 1`
   *     through {@link enterMineLevel}, the same entry the ladder-down arm uses.
   *
   * The read is scoped to the `Mine` entrance key: on the shaft floors these same indices are the
   * ported `checkAction`'s own arms (115 -> `exit`, 173 -> `ladderDown` with `mineLevel + 1`), which
   * must fall through to it rather than be re-resolved here.
   *
   * The elevator gate mirrors the `MineElevatorMenu`'s `lowestLevelReached >= 5` arm
   * (GameLocation.cs L9806-9815): the `elevator` arm the ported `checkAction` records on a `% 5`
   * floor (tile 112) opens the prompt only once the deepest level reached is 5 or more; below that
   * the source refuses the interaction, so the command answers `elevatorLocked` and the shell toasts
   * it. The entrance template carries no elevator (verify-mine-templates pins `elevatorUp === null`),
   * so this gate is the shaft-floor path, never the entrance's.
   * @param {{ tileX: number, tileY: number }} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  CHECK_ACTION(command, session) {
    const loc = session.activeLocation;
    if (loc == null || typeof loc.checkAction !== 'function') {
      session.emit({ type: 'ACTION_CHECK_SKIPPED', tileX: command.tileX, tileY: command.tileY });
      return null;
    }
    // Step 5: the mine-entrance markers, resolved host-side before the fall-through. Scoped to the
    // entrance key so the shaft floors' ported arms (115 -> `exit`, 173 -> `ladderDown`) stand.
    if (session.activeLocationKey === 'Mine') {
      const tile = mineTileAt(loc, command.tileX, command.tileY);
      if (tile === MINE_TILES.LADDER_UP_EXIT) {
        // U (115) at the entrance: climb out to the overworld's Mine Entrance Arch landing — the
        // walkable tile north of the arch (OVERWORLD_LANDMARKS.mineLanding = overworld (28, 93)),
        // facing UP the woods trail, away from the arch (the arch's step-on warp is one tile
        // SOUTH of the landing) — the same landing and facing KeyM uses. One atomic warp ({@link
        // warpFarmer}): character-map move, key switch, tile, facing, flag clear, WARPED — the
        // camera listener snaps on it.
        if (!session.locations.has(OVERWORLD_KEY)) {
          session.emit({ type: 'ACTION_CHECK_SKIPPED', tileX: command.tileX, tileY: command.tileY, reason: 'overworld-unregistered' });
          return null;
        }
        return warpFarmer(session, {
          key: OVERWORLD_KEY,
          x: OVERWORLD_LANDMARKS.mineLanding.x,
          y: OVERWORLD_LANDMARKS.mineLanding.y,
          facing: 0, // FACING.UP — up the woods trail, away from the arch
        });
      }
      if (tile === MINE_TILES.LADDER_DOWN) {
        // D (173) at the entrance: descend into the mine — level 1, the entry the ladder-down arm
        // uses (L3098-3101). The hall's pre-placed ladder is the way down; MINE_ENTERED snaps the
        // camera on the new level.
        return enterMineLevel(session, 1, 'ladder');
      }
    }
    const consumed = loc.checkAction({ x: command.tileX, y: command.tileY }, session.state.farmer); // L3068: the tile + who
    const pending = loc.pendingAction ?? null;
    // Drain means take-and-clear: the record has served once the event below and the follow-ups
    // carry it, and a cached shaft must never hold one into its next check. `checkAction` clears
    // `pendingAction` at its top (MineShaft.js L1077) but not `pendingLevelChange` — the
    // ladderDown arm's sibling seam (L3099) — so the drain takes and clears both.
    loc.pendingAction = null;
    loc.pendingLevelChange = null;
    // The elevator gate (GameLocation.cs L9806-9815): the `elevator` arm recorded on a `% 5` floor
    // opens the prompt only once the deepest level reached is 5 or more. Below that the source
    // refuses the interaction, so the command answers `elevatorLocked` — the shell toasts it instead
    // of opening the overlay. The gate never fires at the entrance (no `E` tile there); it is the
    // shaft-floor path.
    if (pending?.kind === 'elevator' && (session.state.deepestMineLevel ?? 0) < 5) {
      session.emit({
        type: 'ACTION_CHECKED',
        tileX: command.tileX,
        tileY: command.tileY,
        consumed,
        kind: 'elevatorLocked',
      });
      return { kind: 'elevatorLocked', tileX: command.tileX, tileY: command.tileY };
    }
    session.emit({
      type: 'ACTION_CHECKED',
      tileX: command.tileX,
      tileY: command.tileY,
      consumed,
      kind: pending?.kind ?? null,
    });
    if (pending?.kind === 'ladderDown') {
      // L3098-3101: the source enters the next level inline — the command does it here.
      return enterMineLevel(session, pending.targetLevel, 'ladder');
    }
    if (pending?.kind === 'exit') {
      // ExitMine_Leave (GameLocation.cs L12393-12407): the "leave" answer warps to the Mine
      // entrance (23, 8) keeping the facing (L12405 — `flip: false` takes L9745's keep branch).
      // The name is the source's own ("Mine", L12405); the quarry arm (67, 10, flip: true,
      // L12397) and the skull-caves arm ((3, 4), L12401) are out of scope.
      const mine = session.locations.get('Mine') ?? null;
      // The switch runs whenever the entrance is registered — {@link enterMineLevel} switches the key
      // the same way, farmer or not. Only the warp itself needs a farmer.
      if (mine) {
        // The farmer leaves the shaft's character map for the entrance's (Game1.cs L9694-9721):
        // the warp is a `warpCharacter`, so the membership move and the key switch run with it.
        moveFarmerCharacter(session, 'Mine', loc);
        const { farmer } = session.state;
        if (farmer) {
          farmer.centerOnTile(23, 8); // L12405: `warpFarmer("Mine", 23, 8, flip: false)`
          farmer.ridingMineElevator = false; // LocationRequest.cs L32
        }
        session.emit({ type: 'LOCATION_SWITCHED', key: 'Mine' });
      }
      return mine; // null when the entrance is not registered — the follow-up could not run
    }
    return pending; // 'elevator'/'shaft'/'coalCart' — recorded only; null when nothing was consumed
  },

  /**
   * The shaft fall on the active location — the shaft the player stands on. `enterMineShaft`
   * (L3022-3050) rolls the fall (3…8 levels, doubled-minus-one on a 10% roll), deals the damage and
   * sets the flag; `afterFall` (L3052-3060) returns the destination level (`mineLevel +
   * lastLevelsDownFallen`, L3056) — the C# calls `Game1.enterMine` inline there, so the command
   * enters it like any mine entry. M4 Chunk 4 clamps the destination to `FINALE_MINE_LEVEL` (15)
   * host-side: the demo's mine ends at the Finale Chamber, and a fall from any floor lands at or
   * above it. The "Jump / Do nothing" dialogue (L3104-3109) is the shell's to offer; this command
   * is its confirmation.
   * @param {Record<string, never>} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   */
  FALL_DOWN_SHAFT(command, session) {
    const shaft = session.activeLocation;
    if (shaft == null || typeof shaft.enterMineShaft !== 'function') {
      session.emit({ type: 'SHAFT_FALL_SKIPPED' });
      return null;
    }
    shaft.enterMineShaft(session.state.farmer); // L3022-3050: the fall maths, the damage, the flag
    // M4 Chunk 4 (Q-156): the demo's mine tops out at floor 15 (the Finale Chamber) — clamp the
    // landing host-side. The ported `enterMineShaft` keeps its own 220 clamp; `afterFall` (L3056)
    // can still answer past the finale, and the fall event reports the clamped destination.
    const destination = Math.min(shaft.afterFall(), FINALE_MINE_LEVEL); // L3056 + the M4 cap
    session.emit({
      type: 'SHAFT_FELL',
      from: shaft.mineLevel,
      levelsDown: shaft.lastLevelsDownFallen,
      to: destination,
    });
    return enterMineLevel(session, destination, 'shaft');
  },

  /**
   * The day rollover — the whole of `Game1._newDayAfterFade` (Game1.cs L7760-8500), in the source's
   * order, as one atomic command: the calendar advances, the mine cache clears, the farmer's upgrade
   * countdown ticks, the weather rolls over, every registered location gets one `DayUpdate`, and the
   * rain re-wet sweep waters the outdoor farm. The session's own `day` counter moves with the date
   * and is the day every location's `dayUpdate` receives.
   *
   * Order (all Game1.cs, `_newDayAfterFade` unless noted):
   *   1. L7778-7800 — `dayOfMonth++` / `stats.DaysPlayed++` / season-year rollover, ported as one
   *      {@link WorldDate} `totalDays++` (the class derives day, season and year itself).
   *   2. L7908 — `MineShaft.clearActiveMines` (L4758-4765): the level cache and every shaft go.
   *   3. L7915 — `player.dayupdate(timeWentToSleep)`: the tool-upgrade countdown.
   *   4. L8342 → `UpdateWeatherForNewDay` (L8815-8852): recompute the forecast, fold it into the
   *      one "Default"-context `LocationWeather`, raise today's flags and roll tomorrow's.
   *   5. L8348 → `ApplyWeatherForNewDay` (L8854-8883): the Default flags become the globals, are
   *      mirrored onto every location, and drive the monthly non-rainy counter.
   *   6. L8411-8415 — one `DayUpdate(dayOfMonth)` per remaining location.
   *   7. L8467-8489 — the rain re-wet sweep: outdoor + raining waters every non-hidden HoeDirt.
   *
   * `showToolUpgradeAvailability` (L7920) is unported (the message system is shell-side). The
   * `CopyWeatherFromLocation` netcode fold (L8836-8851) is skipped — one context, nothing to copy.
   * @param {Record<string, never>} command
   * @param {import('../../../engine/GameSession.js').GameSession} session
   * @returns {{ day: number, farmSummary: object|null, duskGamble: { bloomed: number, withered: number } }}
   *   the new day, the farm's overnight readout and the Duskbell gamble tally
   */
  ADVANCE_DAY(command, session) {
    const { farmer, date } = session.state;
    const w = session.state;

    // 1. The calendar (Game1.cs L7778-7800). `dayOfMonth++` is the whole rollover in the source —
    //    its season/year switch is what {@link WorldDate#totalDays} already derives — so one
    //    increment carries Spring 28 → Summer 1 exactly. `stats.DaysPlayed++` (L7779) is the 1-based
    //    counter `getWeatherModificationsForDate` reads, and the shell's `day` counter moves with the
    //    date so `FarmWorld.dayUpdate` and the HUD keep reading one number.
    date.totalDays++;
    w.daysPlayed++;
    w.day = date.dayOfMonth;

    // Milestone 5: the night-harvest forage marks are per-DAY — cleared on the rollover (Q-2:
    // the mark closes the same-night warp-respawn exploit inside one night; the next morning
    // re-opens the clearings' forage). A session predating the bag (a v4 load mid-deserialize)
    // null-guards through.
    if (w.progression != null && Array.isArray(w.progression.foragedToday)) w.progression.foragedToday = [];

    // 2. `clearActiveMines` runs FIRST on the new day (MineShaft.cs L4758-4765, called from Game1.cs
    //    L7908 — before the per-location `DayUpdate` pass at L8411-8415): the level cache and every
    //    shaft location go, so an ephemeral shaft never gets a `dayUpdate` for the day it is deleted
    //    on. The shared helper (exported for the persistence layer's LOAD_GAME — the shafts are
    //    caches, so a load lands in the Mine lobby, not inside a deleted shaft) runs the same
    //    removal; see {@link clearActiveMineShafts}.
    clearActiveMineShafts(session);

    // 3. `player.dayupdate(timeWentToSleep)` (Game1.cs L7915) — the tool-upgrade countdown. The
    //    ported `Farmer.dayupdate` (Farmer.cs L3521-3538) decrements `daysLeftForToolUpgrade`; the
    //    `showToolUpgradeAvailability` call that follows (L7920) is unported (message system is
    //    shell-side). A session may carry no farmer.
    farmer?.dayupdate?.();

    // 4. `UpdateWeatherForNewDay` (Game1.cs L8342 → L8815-8852).
    //    L8817: `weatherForTomorrow = getWeatherModificationsForDate(Date, weatherForTomorrow)`.
    //    `Date` is the new day (advanced above), so `today` defaults to it and `day_offset` is 0 —
    //    the deterministic arms read `daysPlayed` off the state (L8776, L8780).
    w.weatherForTomorrow = getWeatherModificationsForDate(date, w.weatherForTomorrow, { daysPlayed: w.daysPlayed });
    // L8824: the one "Default"-context weather carries the forecast (NetWorldState.cs L841-853).
    w.defaultWeather.weatherForTomorrow = w.weatherForTomorrow;
    // L8826: `wasRainingYesterday = isRaining || isLightning` — read BEFORE today's flags move.
    w.wasRainingYesterday = w.isRaining || w.isLightning;
    // L8832-8835: one `UpdateDailyWeather` per location context. The demo has a single context, so
    //    it runs once: today's flags rise from the forecast, then tomorrow's forecast is rolled —
    //    festival first (never fires here; the table is unported), then the shell's per-season
    //    precipitation draw. The draw comes from a day-save RNG bag (`createDaySaveRandom`,
    //    random.js L109-111), the same stand-in the mines use, seeded off `daysPlayed`.
    const dayRandom = createDaySaveRandom(w.daysPlayed, 0);
    w.defaultWeather.updateDailyWeather(date, { rollWeatherForTomorrow: rollTomorrowWeather, random: dayRandom });
    // L8836-8851: the `CopyWeatherFromLocation` netcode fold is skipped — one context, nothing to copy.

    // 5. `ApplyWeatherForNewDay` (Game1.cs L8348 → L8854-8883). The Default context's flags become
    //    the globals (L8856-8862) and `weatherForTomorrow` folds back off it (L8857).
    w.isRaining = w.defaultWeather.isRaining;
    w.isSnowing = w.defaultWeather.isSnowing;
    w.isLightning = w.defaultWeather.isLightning;
    w.isDebrisWeather = w.defaultWeather.isDebrisWeather;
    w.isGreenRain = w.defaultWeather.isGreenRain;
    w.weatherForTomorrow = w.defaultWeather.weatherForTomorrow;
    // L8874-8881: the monthly non-rainy counter — reset on day 1, incremented on every dry day.
    if (date.dayOfMonth === 1) w.defaultWeather.monthlyNonRainyDayCount = 0;
    if (!w.defaultWeather.isRaining) w.defaultWeather.monthlyNonRainyDayCount++;
    // Mirror the rain flag and the season onto every registered location — the demo's stand-in for
    // `GetWeatherForLocation(contextId).IsRaining` (GameLocation.cs L1435), which the ported
    // `GameLocation.isRaining` field (L364) and `isRainingHere` (L1906-1907) read, and for
    // `Game1.season`, which `GameLocation.getSeason` (L2897-2898) reads off its own `season` field
    // (L373). Setting the season here is what activates the crop season gate (`Crop.inSeason`),
    // exactly as the source's global `season` does for every location.
    for (const loc of session.locations.values()) {
      loc.isRaining = w.defaultWeather.isRaining;
      loc.season = date.seasonKey;
    }

    // 6. One `DayUpdate` per remaining location per day (L8411-8415). The farm's override returns the
    //    overnight readout (`{ grown, ready, dried, sold }`); every other location's `dayUpdate`
    //    returns nothing, so `farmSummary` stays null away from the farm key.
    // Milestone 9: the lit-field snapshot runs BEFORE the dayUpdate pass (which dries the soil
    // after growing the crop). Only the Overworld's own HoeDirt features count, under the
    // Overworld's STATIONARY repel lights in the registry — the carried lantern walks to bed
    // with the farmer and never lights a field.
    const litRegistry = w.night?.lightRegistry ?? null;
    // M19 (Q-197): the Overworld location is looked up independently of the night bag so the
    // overnight readout and the Duskbell gamble still answer for a headless session without night state.
    const overworldLoc = session.locations.has(OVERWORLD_KEY) ? session.locations.get(OVERWORLD_KEY) : null;
    const overworldLit = litRegistry != null ? overworldLoc : null;
    // M10: a mature Wick-Reed is a stationary repel light too (daytime snapshot, so `isNight:false`
    // leaves the Moon-Bloom's night-only glow out) and grants the same lit-field bonus day.
    const cropLightsAtRollover = overworldLit != null
      ? cropLightsFor(overworldLit.terrainFeatures, { isNight: false })
      : [];
    const litKeys = overworldLit != null
      ? litGrowthKeys(overworldLit.terrainFeatures, [...lightsFor(litRegistry, OVERWORLD_KEY), ...cropLightsAtRollover])
      : [];
    // M19 (Q-197): snapshots taken BEFORE the dayUpdate pass:
    //   - the Overworld's crop phases, so the overnight readout counts what actually grew on the
    //     unified field (the legacy `Farm` owns only the shared shipping bin's sale now);
    //   - the Duskbell gamble verdicts, so a Duskbell that MATURES during this rollover's dayUpdate
    //     (or lit-field bonus) does not gamble on the same rollover it first becomes ripe — it gets
    //     its ripe-bud day like every other crop, and only a bud that was already mature at sleep
    //     is gambled. NIGHT crop lights (a mature Moon-Bloom's glow) are read from this same
    //     pre-dayUpdate snapshot: a Moon-Bloom that only matures overnight cannot retroactively
    //     light a Duskbell through the night that just ended.
    const overworldBefore = new Map();
    let duskVerdicts = [];
    if (overworldLoc != null) {
      for (const dirt of overworldLoc.terrainFeatures.values()) {
        if (dirt?.crop && !dirt.crop.dead) overworldBefore.set(dirt, dirt.crop.currentPhase);
      }
      const night = Math.max(1, (Number(w.daysPlayed) || 2) - 1);
      const storm = stormNightAt({
        daysPlayed: night,
        day1IntroDone: w.progression?.day1IntroDone === true,
        beacons: w.beacons,
      }).active;
      const nightCropLights = cropLightsFor(overworldLoc.terrainFeatures, { isNight: true });
      const gambleLights = litRegistry != null
        ? [...lightsFor(litRegistry, OVERWORLD_KEY), ...nightCropLights]
        : nightCropLights;
      duskVerdicts = resolveDuskGamble({
        terrainFeatures: overworldLoc.terrainFeatures,
        lights: gambleLights,
        stormNight: storm,
        daysPlayed: night,
      });
    }
    let farmSummary = null;
    for (const [key, loc] of session.locations) {
      const result = loc.dayUpdate?.(w.day);
      if (key === 'Farm') farmSummary = result ?? null;
    }
    // Milestone 9: the lit-field bonus day (one extra growth day for every lit, growing crop) and
    // the Greenhouse beds' double-speed, season-proof advance.
    if (litKeys.length > 0 && overworldLit != null) applyLitGrowth(overworldLit.terrainFeatures, litKeys);
    if (w.stations != null) greenhouseAdvanceDay(w.stations, CROP_DATA);

    // M19 (Q-197): the Overworld is the real field once the unified overworld exists, so its
    // overnight readout (grown / ready / dried) replaces the legacy starter plot's counts while the
    // legacy `Farm` still supplies `sold` (the shared shipping bin's overnight sale). Without an
    // Overworld (headless farm-only sessions) `farmSummary` is untouched.
    if (overworldLoc != null) {
      let grown = 0;
      let ready = 0;
      let dried = 0;
      for (const dirt of overworldLoc.terrainFeatures.values()) {
        const crop = dirt?.crop;
        if (!crop || crop.dead) continue;
        if (overworldBefore.has(dirt) && crop.currentPhase > overworldBefore.get(dirt)) grown += 1;
        if (typeof dirt.readyForHarvest === 'function' && dirt.readyForHarvest()) ready += 1;
        if (dirt.state !== DIRT_STATE.WATERED) dried += 1;
      }
      farmSummary = {
        grown,
        ready,
        dried,
        sold: Math.max(0, Number(farmSummary?.sold) || 0),
      };
    }

    // M19 (Q-197): stamp the pre-dayUpdate Duskbell verdicts onto the live crops and tally them for
    // the dawn readout / DAY_ADVANCED event. A bud that only matured this rollover has no verdict
    // and will gamble on the next night it is left out.
    let duskGamble = { bloomed: 0, withered: 0 };
    if (overworldLoc != null && duskVerdicts.length > 0) {
      applyDuskGamble(overworldLoc.terrainFeatures, duskVerdicts);
      for (const verdict of duskVerdicts) {
        if (verdict.outcome === 'bloomed') duskGamble.bloomed += 1;
        else duskGamble.withered += 1;
      }
    }

    // 7. The rain re-wet sweep (Game1.cs L8467-8489): an outdoor location that is raining waters its
    //    soil for free — every HoeDirt whose state is not hidden (2) goes to watered (1). The PetBowl
    //    arm (L8473-8479) is unported (no buildings collection here). Duck-typed off the `isHoeDirt`
    //    tag (HoeDirt.js L324-326), the port's stand-in for the source's `is HoeDirt` test. Running
    //    it AFTER the dayUpdate pass (step 6) is the source's own order — `HoeDirt.dayUpdate` dries
    //    the soil first and has no rain arm (HoeDirt.cs L908-940), pinned as `Q-140` in
    //    `references/quirks.md`.
    if (w.isRaining) {
      for (const loc of session.locations.values()) {
        if (loc.isOutdoors !== true || !loc.isRainingHere?.()) continue;
        for (const feature of loc.terrainFeatures.values()) {
          if (feature.isHoeDirt === true && feature.state !== 2) feature.state = 1; // L8482-8484
        }
      }
    }

    // 8. Milestone 2: the night rollover. Placed lights age one night (`tickPlacedLights` burns a
    //    torch's `nightsLeft` and drops it at 0 — a ward and the statics never decay), the lantern
    //    goes dark and its nightfall auto-on latch clears (a lantern still lit at 2:00 AM must not
    //    burn through the new day — `tickLantern` spends fuel every tick it is lit, day or night,
    //    so the sleep/pass-out rollover is where the flame dies), and any lights the player placed
    //    inside an ephemeral mine shaft go with the shafts (step 2 deleted them; the regex prune
    //    here mirrors {@link clearActiveMineShafts} — the serializer imports the same helper).
    const night = w.night ?? null;
    // Milestone 6 (Gate-1 Q2): the burn count rides the event so the shell's AudioManager can sound
    // the dawn burnout cue — the rules module counts, the event carries, the shell renders. Zero is
    // the common case (no torches placed, or none due); the shell only cues on > 0.
    let torchesBurned = 0;
    if (night) {
      torchesBurned = tickPlacedLights(night.lightRegistry);
      if (night.lantern) {
        night.lantern.isOn = false;
        night.lantern.autoOnFiredToday = false;
      }
      pruneMineShaftLights(night.lightRegistry);
    }

    session.emit({
      type: 'DAY_ADVANCED',
      day: w.day,
      date: { season: date.seasonKey, day: date.dayOfMonth, year: date.year },
      torchesBurned,
      // M19 (Q-197): the Duskbell verdict tally this rollover (`{ bloomed, withered }`).
      duskGamble,
    });
    return { day: w.day, farmSummary, duskGamble };
  },

  // -------------------------------------------------------------------------
  // Phase 15: the save/load commands. Thin wrappers over two seams the session
  // already owns — `session.saveManager` (host-supplied infrastructure, kept
  // out of `session.state`) and the ruleset's `serializer` (decides what a
  // snapshot contains). The commands own no save logic themselves: the
  // serializer serializes, the manager stores, and `importSnapshot` runs the
  // validate-before-mutate gate (VALIDATION_FAILED before a byte of live state
  // is touched) plus the canonical `SNAPSHOT_IMPORTED` event the shell listens
  // for. Every rejection is a SaveError-shaped throw — `err.name ===
  // 'SaveError'`, `err.code` an engine SAVE_ERROR_CODES entry (or this file's
  // NO_SAVE_MANAGER) — and callers check `err?.code`, never `instanceof`.
  // -------------------------------------------------------------------------

  /**
   * Write a slot: serialize the live session, stamp the display summary, store.
   * @param {{ slot: string }} command the slot id (SaveManager's id rule applies)
   * @returns {{ slot: string, savedAt: string, summary: object|null }} the write receipt
   */
  SAVE_GAME(command, session) {
    const manager = session.saveManager;
    if (manager == null || typeof manager.save !== 'function') {
      const err = new Error('This session has no save manager; SAVE_GAME is unavailable.');
      err.name = 'SaveError';
      err.code = 'NO_SAVE_MANAGER';
      throw err;
    }
    const payload = session.exportSnapshot(); // ruleset serializer; throws NO_SERIALIZER without one
    const serializer = session.ruleset.serializer;
    const summary = typeof serializer?.summary === 'function' ? serializer.summary(payload) : null;
    return manager.save(command.slot, payload, summary);
  },

  /**
   * Read a slot and rebuild the live session from it. The manager's load is
   * read-only and migrating (NOT_FOUND / CORRUPT_SAVE / NAMESPACE_MISMATCH /
   * UNSUPPORTED_VERSION all throw before anything mutates), then
   * `importSnapshot` validates and applies — on success the shell's
   * `SNAPSHOT_IMPORTED` listener snaps the camera, closes overlays and resumes
   * the pause there, so `deserialize` itself stays DOM-free.
   * @param {{ slot: string }} command the slot id to read
   * @returns {any} whatever the ruleset's `deserialize` returns
   */
  LOAD_GAME(command, session) {
    const manager = session.saveManager;
    if (manager == null || typeof manager.load !== 'function') {
      const err = new Error('This session has no save manager; LOAD_GAME is unavailable.');
      err.name = 'SaveError';
      err.code = 'NO_SAVE_MANAGER';
      throw err;
    }
    const envelope = manager.load(command.slot);
    return session.importSnapshot(envelope.payload);
  },

  /**
   * Delete a slot. Idempotent: deleting an empty slot is not an error.
   * @param {{ slot: string }} command the slot id to remove
   * @returns {boolean} true when the slot existed and was removed
   */
  DELETE_SAVE(command, session) {
    const manager = session.saveManager;
    if (manager == null || typeof manager.delete !== 'function') {
      const err = new Error('This session has no save manager; DELETE_SAVE is unavailable.');
      err.name = 'SaveError';
      err.code = 'NO_SAVE_MANAGER';
      throw err;
    }
    return manager.delete(command.slot);
  },
};