/**
 * verify-progression.mjs — Phase 14: the calendar/weather day loop, Farmer XP + money, seasonal
 * planting, and the blacksmith upgrade + smelting economy. The progression spine: everything this
 * phase added has to stay honest against the source, and everything the demo shell added has to
 * stay honest against the demo's pinned choices.
 *
 * What this suite pins (all against source-cited behaviour, with the demo-only choices flagged):
 *  - `WorldDate`: 28-day seasons (WorldDate.cs L14), the 4-season year (L11), the 0-based
 *    `TotalDays` decomposition (L93-107), the day-of-week fold (`GetDayOfWeekFor`, L235-240),
 *    `TryGetDayOfWeekFor` (L267-312), the season-key bridge (`Utility.getSeasonKey`, Utility.cs
 *    L1676-1686) and the free `sameDate`/`notSameDate` operators (L187-201).
 *  - `LocationWeather.copyFrom` (LocationWeather.cs L181-214): the null-weather fallback chain —
 *    lightning > rain > snow > debris > sun — and the green-rain-implies-rain setter (L105-112).
 *  - `LocationWeather.updateDailyWeather` (L136-179): the five weather switch arms, the flag reset,
 *    the festival short-circuit and the injected precipitation roll.
 *  - `getWeatherModificationsForDate` (Game1.cs L8772-8813) + `isGreenRainDay` (Utility.cs
 *    L4932-4944): every overwrite arm in source order — opening Sun, day-3 Rain, the seeded
 *    green-rain draw, Summer 13/26 Storm, festival precedence.
 *  - The shell's forecast roll (`rollTomorrowWeather`, commands.js): the per-season precipitation
 *    chances are the demo's pinned content (quirks.md), but the shape is the source's — one draw
 *    per day, winter precipitation is snow (LocationWeather.cs L154-155).
 *  - `ADVANCE_DAY` (commands.js, the Game1.cs L7778-7800 + L8815-8883 day-loop order): totalDays++
 *    → daysPlayed++ → mine cache drop → farmer.dayupdate countdown → weather rollover → the
 *    season/rain mirror → per-location dayUpdate. Deterministic on its day-save RNG, so the same
 *    session seed replays the same days.
 *  - `Farmer.money` (Farmer.cs L1989-2013): the local-player throw guard, the earned-only-on-a-raise
 *    setter, `addUnearnedMoney` (L2036-2039) as the bypass, and `FarmWorld.coins`/`farmer`
 *    forwarding (decision 1 of the Phase 14 advisory round).
 *  - `Farmer.gainExperience` (Farmer.cs L3027-3093): the which→field map, the level-up sweep into
 *    `newLevels`, `getBaseExperienceForLevel` (L3121-3137: 100/380/770/…) and `checkForLevelGain`
 *    (L3109-3119); plus `getEffectiveSkillLevel` (L3095-3107), the level minus pending points.
 *  - Seasonal planting: `Crop.isInSeason` (Crop.cs L367-378) against the demo's crop table —
 *    parsnip seeds ('472') are spring-only, so a summer location refuses them.
 *  - Smelting: the demo's 5-ore-to-1-bar recipe (the source's furnace also burns coal, which is
 *    unported — quirks.md), consume-before-grant, slot-null at exhaustion (Item.cs L658-670), and
 *    the full-inventory refusal that refunds the batch instead of destroying it.
 *  - The blacksmith loop: `ShopBuilder.GetToolUpgradeData` (ShopBuilder.cs L134-177) price/material
 *    tables (L181-205) tested directly, the purchase gate (`Tool.actionWhenPurchased("ClintUpgrade")`,
 *    Tool.cs L863-894: gold + 5 bars, 2-day countdown), and the receipt (`GameLocation.blacksmith`,
 *    GameLocation.cs L10969-10984) swapping the queued tool into its hotbar slot — refreshing the
 *    hand cache (`player.currentTool`) when the upgraded slot is the one in hand.
 */
import {
  WorldDate,
  seasonKey,
  seasonNumber,
  sameDate,
  notSameDate,
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
} from '../js/calendar/WorldDate.js';
import { LocationWeather } from '../js/weather/LocationWeather.js';
import { Farmer } from '../js/characters/Farmer.js';
import { Crop } from '../js/crops/Crop.js';
import { HoeDirt, DIRT_STATE } from '../js/terrain/HoeDirt.js';
import {
  getToolUpgradeConventionalPrice,
  getToolUpgradeConventionalTradeItem,
  getToolUpgradeData,
} from '../js/shops/ShopBuilder.js';
import { Hoe, WateringCan, UPGRADE_TIER } from '../js/tools/Tool.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { Axe } from '../js/tools/Axe.js';
import { createRandom, createRandomFromSeeds } from '../js/random.js';
import { isGreenRainDay, getWeatherModificationsForDate } from '../js/weather/weather.js';
import { GameSession } from '../engine/GameSession.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { createStardewState, rollTomorrowWeather, PRECIP_CHANCE } from '../games/harvest-hollow/ruleset/commands.js';
import { FarmWorld } from '../games/harvest-hollow/world/FarmWorld.js';
import { SMELTING_RECIPES, createDebrisItem } from '../games/harvest-hollow/ruleset/itemCatalog.js';
import '../games/harvest-hollow/constants.js'; // assigns `Crop.cropData` (constants.js L104)
import {
  UPGRADE_SLOTS,
  SMELT_AMOUNT,
  shopState,
  upgradeOfferFor,
  purchaseUpgrade,
  receiveUpgradedTool,
  smeltOre,
} from '../games/harvest-hollow/render/ShopOverlay.js';

// `FarmWorld.generate()` bakes the terrain canvas at the end (`renderTerrain()`, FarmWorld.js L703 →
// L765), which needs a browser canvas. The headless stub is the minimal shape the other suites use
// (verify-character.mjs L95-118): a canvas whose 2D context only records fill operations. Installed
// only when the environment has no document, so a browser-run copy is untouched.
if (globalThis.document === undefined) {
  globalThis.document = {
    createElement: (tag) =>
      tag === 'canvas'
        ? { width: 0, height: 0, style: {}, getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }) }
        : { style: {} },
  };
}

let passed = 0;
let failed = 0;
const failures = [];

function ok(name, cond, detail = '') {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`  FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(name, a === e, `got ${a}, expected ${e}`);
}

// ---------------------------------------------------------------------------
// WorldDate (WorldDate.cs)
// ---------------------------------------------------------------------------
{
  const d = new WorldDate(); // the parameterless default: Year 1, Spring, day 1 (L119-125)
  eq('WorldDate: boots at Spring 1 Year 1', [d.year, d.season, d.dayOfMonth], [1, 0, 1]);
  ok('WorldDate: seasonIndex 0 = spring', d.seasonIndex === 0);
  eq('WorldDate: seasonKey', d.seasonKey, 'spring');
  ok('WorldDate: explicit ctor (year, seasonIndex, day)', (() => {
    const x = new WorldDate(2, 3, 14);
    return x.year === 2 && x.season === 3 && x.dayOfMonth === 14;
  })());
  ok('WorldDate: season key string ctor', new WorldDate(1, 'fall', 5).season === 2);
  // The string ctor routes through the SeasonKey setter (WorldDate.cs L155 → L83-90): an
  // unparseable key throws, exactly as the C# `Enum.Parse` would. `autumn` is the sharp case —
  // `Utility.getSeasonNumber` accepts it as a Fall synonym (L1694, pinned below), but the `Season`
  // enum has no Autumn member, so the setter's own parse rejects it: two parsers, two answers.
  ok('WorldDate: an invalid season key throws', (() => {
    try {
      new WorldDate(1, 'autumn', 5);
      return false;
    } catch {
      return true;
    }
  })());
  ok('WorldDate: an unknown season key throws', (() => {
    try {
      new WorldDate(1, 'nonsense', 5);
      return false;
    } catch {
      return true;
    }
  })());

  eq('WorldDate: constants', [DAYS_PER_MONTH, DAYS_PER_YEAR], [28, 112]);

  // TotalDays is 0-based (L93-107 + the GetDaysPlayed `- 1`, L264): Spring 1 Y1 is day 0.
  ok('WorldDate: TotalDays is 0-based', d.totalDays === 0);
  ok(
    'WorldDate: TotalDays decomposes year/season/day',
    new WorldDate(2, 1, 5).totalDays === (2 - 1) * 4 * 28 + 1 * 28 + (5 - 1),
  );
  // The setter's decomposition round-trips (L103-106).
  const round = new WorldDate();
  round.totalDays = 112; // one full year on
  eq('WorldDate: TotalDays setter carries into Year 2 Spring', [round.year, round.season, round.dayOfMonth], [2, 0, 1]);
  const carry = new WorldDate(1, 0, 28); // Spring 28 = totalDays 27
  carry.totalDays++;
  eq('WorldDate: Spring 28 + 1 = Summer 1', [carry.season, carry.dayOfMonth], [1, 1]);
  const yearCarry = new WorldDate(1, 3, 28); // Winter 28 Y1 = totalDays 111
  yearCarry.totalDays++;
  eq('WorldDate: Winter 28 + 1 = Year 2 Spring 1', [yearCarry.year, yearCarry.season, yearCarry.dayOfMonth], [2, 0, 1]);

  // Day of week: `GetDayOfWeekFor` = dayOfMonth % 7, Sunday = 0 (L235-240).
  eq('WorldDate: day 7 is Sunday', WorldDate.getDayOfWeekFor(7), 0);
  eq('WorldDate: day 1 is Monday', WorldDate.getDayOfWeekFor(1), 1);
  eq('WorldDate: day 14 is Sunday', WorldDate.getDayOfWeekFor(14), 0);
  eq('WorldDate: dayOfWeek getter folds the date', new WorldDate(1, 0, 7).dayOfWeek, 0);

  // TryGetDayOfWeekFor (L267-312): numeric days and day names; the failure path defaults to Sunday.
  eq('WorldDate: tryGetDayOfWeekFor numeric', WorldDate.tryGetDayOfWeekFor('13'), { dayOfWeek: 6, parsed: true }); // 13 % 7 = 6 (Saturday)
  eq('WorldDate: tryGetDayOfWeekFor name', WorldDate.tryGetDayOfWeekFor('Mon'), { dayOfWeek: 1, parsed: true });
  eq('WorldDate: tryGetDayOfWeekFor full name', WorldDate.tryGetDayOfWeekFor('sunday'), { dayOfWeek: 0, parsed: true });
  eq('WorldDate: tryGetDayOfWeekFor garbage defaults to Sunday', WorldDate.tryGetDayOfWeekFor('funday'), { dayOfWeek: 0, parsed: false });
  // The numeric arm mirrors `int.TryParse` (L273, default `NumberStyles.Integer`): surrounding
  // whitespace and a sign are accepted; exponent and hex forms are not — `Number('1e2')` /
  // `Number('0x10')` would wrongly parse them, which is why the port matches a regex instead.
  eq('WorldDate: tryGetDayOfWeekFor trims whitespace', WorldDate.tryGetDayOfWeekFor(' 7 '), { dayOfWeek: 0, parsed: true });
  eq('WorldDate: tryGetDayOfWeekFor accepts a sign', WorldDate.tryGetDayOfWeekFor('+14'), { dayOfWeek: 0, parsed: true });
  eq('WorldDate: tryGetDayOfWeekFor rejects "1e2"', WorldDate.tryGetDayOfWeekFor('1e2'), { dayOfWeek: 0, parsed: false });
  eq('WorldDate: tryGetDayOfWeekFor rejects "0x10"', WorldDate.tryGetDayOfWeekFor('0x10'), { dayOfWeek: 0, parsed: false });

  // The season-key bridge (Utility.cs L1676-1697).
  eq('seasonKey: index answers the key', seasonKey(2), 'fall');
  eq('seasonKey: string passes through lowercase', seasonKey('Winter'), 'winter');
  eq('seasonNumber: keys parse back', seasonNumber('autumn'), 2); // `autumn` is Fall (L1694-1697)
  eq('seasonNumber: unknown is -1', seasonNumber('nonsense'), -1);

  // The free operators (L187-201): null-tolerant value equality on TotalDays.
  ok('sameDate: equal dates', sameDate(new WorldDate(1, 0, 3), new WorldDate(1, 0, 3)));
  ok('sameDate: different years differ', !sameDate(new WorldDate(1, 0, 3), new WorldDate(2, 0, 3)));
  ok('sameDate: null-tolerant', sameDate(null, null) && !sameDate(null, new WorldDate()));
  ok('notSameDate: negation', notSameDate(new WorldDate(1, 0, 3), new WorldDate(1, 0, 4)));

  // forDaysPlayed (L248-256).
  eq('forDaysPlayed: 28 days lands on Summer 1', (() => {
    const f = WorldDate.forDaysPlayed(28);
    return [f.year, f.season, f.dayOfMonth];
  })(), [1, 1, 1]);
}

// ---------------------------------------------------------------------------
// LocationWeather (LocationWeather.cs)
// ---------------------------------------------------------------------------
{
  const mk = (flags) => {
    const w = new LocationWeather();
    if (flags.raining) w.isRaining = true;
    if (flags.snowing) w.isSnowing = true;
    if (flags.lightning) w.isLightning = true;
    if (flags.debris) w.isDebrisWeather = true;
    if (flags.greenRain) w.isGreenRain = true;
    return w;
  };

  // The green-rain setter implies rain (L105-112).
  const green = new LocationWeather();
  green.isGreenRain = true;
  ok('LocationWeather: green rain implies rain', green.isGreenRain === true && green.isRaining === true);

  // copyFrom copies every field (L183-190).
  const dst = new LocationWeather();
  dst.copyFrom(mk({ raining: true, lightning: true }));
  ok('copyFrom: rain + lightning copy', dst.isRaining === true && dst.isLightning === true);

  // The null-weather fallback chain (L191-213): lightning > rain > snow > debris > sun.
  eq('copyFrom: lightning derives Storm', (() => {
    const w = new LocationWeather();
    w.copyFrom(mk({ raining: true, lightning: true }));
    return w.weather;
  })(), 'Storm');
  eq('copyFrom: rain derives Rain', (() => {
    const w = new LocationWeather();
    w.copyFrom(mk({ raining: true }));
    return w.weather;
  })(), 'Rain');
  eq('copyFrom: snow derives Snow', (() => {
    const w = new LocationWeather();
    w.copyFrom(mk({ snowing: true }));
    return w.weather;
  })(), 'Snow');
  eq('copyFrom: debris derives Wind', (() => {
    const w = new LocationWeather();
    w.copyFrom(mk({ debris: true }));
    return w.weather;
  })(), 'Wind');
  eq('copyFrom: nothing derives Sun', (() => {
    const w = new LocationWeather();
    w.copyFrom(new LocationWeather());
    return w.weather;
  })(), 'Sun');
  // A carried weather string is never re-derived (L183, the guard at L191).
  eq('copyFrom: an explicit weather string wins', (() => {
    const src = new LocationWeather();
    src.weather = 'Sun';
    src.isRaining = true;
    const w = new LocationWeather();
    w.copyFrom(src);
    return w.weather;
  })(), 'Sun');
}

// ---------------------------------------------------------------------------
// weather.js — getWeatherModificationsForDate (Game1.cs L8772-8813) and the green-rain
// draw (Utility.cs L4932-4944). Every arm is an independent overwrite in the source's
// order, so later arms win; these pins walk each arm in isolation.
// ---------------------------------------------------------------------------
{
  // The green-rain draw is seeded `CreateRandom(year * 777, uniqueId)` over eight candidate days
  // (Utility.cs L4939-4941) — the same seeding the function uses, so the drawn day is computable.
  const candidates = [5, 6, 7, 14, 15, 16, 18, 23]; // L4940
  const drawn = createRandomFromSeeds(1 * 777, 0).Choose(...candidates);
  ok('isGreenRainDay: the seeded draw lands on a candidate', candidates.includes(drawn));
  ok('isGreenRainDay: Summer + the drawn day is green rain', isGreenRainDay(drawn, 1, 1, 0) === true);
  ok('isGreenRainDay: a non-candidate Summer day is not', isGreenRainDay(3, 1, 1, 0) === false);
  ok('isGreenRainDay: every other season answers false', [0, 2, 3].every((s) => isGreenRainDay(drawn, s, 1, 0) === false));
  ok('isGreenRainDay: deterministic on its seeds', isGreenRainDay(drawn, 1, 1, 0) === isGreenRainDay(drawn, 1, 1, 0));

  // Arm 1 (L8776-8779): day 1, or the opening week (`daysPlayed + dayOffset <= 4`), is Sun.
  eq('getWeatherModificationsForDate: day 1 forces Sun', getWeatherModificationsForDate(new WorldDate(1, 0, 1), 'Rain', { daysPlayed: 40 }), 'Sun');
  eq('getWeatherModificationsForDate: the opening week is Sun', getWeatherModificationsForDate(new WorldDate(1, 0, 10), 'Rain', { daysPlayed: 1 }), 'Sun');
  // The dayOffset arm: `today` stands in for `Game1.Date` (L8775) — a forecast five days out with
  // daysPlayed 1 leaves the opening window (1 + 5 > 4), so the base weather survives.
  eq('getWeatherModificationsForDate: dayOffset leaves the opening window', getWeatherModificationsForDate(new WorldDate(1, 0, 6), 'Rain', { daysPlayed: 1, today: new WorldDate(1, 0, 1) }), 'Rain');
  // Arm 2 (L8780-8783): `daysPlayed + dayOffset === 3` forces Rain, overwriting the Sun arm
  // (3 ≤ 4 also satisfies arm 1 — the overwrite is the point). Same forced-rain day the
  // rain-sweep test below uses.
  eq('getWeatherModificationsForDate: day 3 forces Rain over Sun', getWeatherModificationsForDate(new WorldDate(1, 0, 3), 'Sun', { daysPlayed: 3 }), 'Rain');
  // Arm 3 (L8784-8787): the green-rain draw overwrites the base.
  eq('getWeatherModificationsForDate: the drawn Summer day is GreenRain', getWeatherModificationsForDate(new WorldDate(1, 1, drawn), 'Sun', { daysPlayed: 40 }), 'GreenRain');
  // Arm 4 (L8788-8791): Summer days 13 and 26 (`% 13 === 0`) storm — and only in Summer.
  eq('getWeatherModificationsForDate: Summer 13 storms', getWeatherModificationsForDate(new WorldDate(1, 1, 13), 'Sun', { daysPlayed: 40 }), 'Storm');
  eq('getWeatherModificationsForDate: Summer 26 storms', getWeatherModificationsForDate(new WorldDate(1, 1, 26), 'Sun', { daysPlayed: 40 }), 'Storm');
  eq('getWeatherModificationsForDate: Spring 13 does not', getWeatherModificationsForDate(new WorldDate(1, 0, 13), 'Sun', { daysPlayed: 40 }), 'Sun');
  // Arm 5 (L8792-8795): the festival key wins over every arm before it — the last `if` in source order.
  eq('getWeatherModificationsForDate: a festival day beats Storm', getWeatherModificationsForDate(new WorldDate(1, 1, 13), 'Sun', { daysPlayed: 40, festivalDayKeys: new Set(['summer13']) }), 'Festival');
  eq('getWeatherModificationsForDate: a festival day beats GreenRain', getWeatherModificationsForDate(new WorldDate(1, 1, drawn), 'Sun', { daysPlayed: 40, festivalDayKeys: new Set([`summer${drawn}`]) }), 'Festival');
  eq('getWeatherModificationsForDate: a festival day beats the opening Sun', getWeatherModificationsForDate(new WorldDate(1, 0, 1), 'Rain', { daysPlayed: 40, festivalDayKeys: new Set(['spring1']) }), 'Festival');
  // The injected globals default the way the fresh-save globals would: `today` = the date itself
  // (dayOffset 0) and `year` = the date's year, so the green-rain draw seeds off the date's own year.
  eq('getWeatherModificationsForDate: defaults match the date', getWeatherModificationsForDate(new WorldDate(2, 1, drawn), 'Sun', { daysPlayed: 200 }), getWeatherModificationsForDate(new WorldDate(2, 1, drawn), 'Sun', { daysPlayed: 200, today: new WorldDate(2, 1, drawn), year: 2 }));
}

// ---------------------------------------------------------------------------
// LocationWeather.updateDailyWeather (LocationWeather.cs L136-179): the five weather
// arms, the flag reset, the festival short-circuit and the injected precipitation roll.
// ---------------------------------------------------------------------------
{
  const today = new WorldDate(1, 0, 5); // Spring 5 → tomorrow Spring 6

  // Each forecast string raises exactly the flags the source's switch raises (L141-155), and the
  // flags from a previous day are reset first (initializeDayWeather, L138 → L129-133).
  const arms = [
    ['Rain', (w) => w.isRaining && !w.isSnowing && !w.isLightning && !w.isDebrisWeather && !w.isGreenRain],
    ['GreenRain', (w) => w.isGreenRain && w.isRaining && !w.isSnowing && !w.isLightning && !w.isDebrisWeather],
    ['Storm', (w) => w.isRaining && w.isLightning && !w.isSnowing && !w.isDebrisWeather && !w.isGreenRain],
    ['Wind', (w) => w.isDebrisWeather && !w.isRaining && !w.isSnowing && !w.isLightning && !w.isGreenRain],
    ['Snow', (w) => w.isSnowing && !w.isRaining && !w.isLightning && !w.isDebrisWeather && !w.isGreenRain],
    ['Sun', (w) => !w.isRaining && !w.isSnowing && !w.isLightning && !w.isDebrisWeather && !w.isGreenRain],
  ];
  for (const [forecast, check] of arms) {
    const w = new LocationWeather();
    // Pre-raise every flag: the reset must clear all of them before the arm re-raises its own.
    w.isRaining = true;
    w.isSnowing = true;
    w.isLightning = true;
    w.isDebrisWeather = true;
    w.isGreenRain = true;
    w.weatherForTomorrow = forecast;
    w.updateDailyWeather(today);
    ok(`updateDailyWeather: "${forecast}" raises exactly its flags`, check(w));
    eq(`updateDailyWeather: "${forecast}" rolls the forecast to Sun`, w.weatherForTomorrow, 'Sun');
    eq(`updateDailyWeather: "${forecast}" becomes today's weather`, w.weather, forecast);
  }

  // The festival short-circuit (L161-165): tomorrow's key wins, and the precipitation roll is
  // never consulted. The key is tomorrow's season + day — the Spring 28 → Summer 1 boundary pins
  // that the forecast rolls across the season, not within it.
  let rollCalled = false;
  const festival = new LocationWeather();
  festival.weatherForTomorrow = 'Sun';
  festival.updateDailyWeather(new WorldDate(1, 0, 28), {
    festivalDayKeys: new Set(['summer1']),
    rollWeatherForTomorrow: () => {
      rollCalled = true;
      return 'Rain';
    },
  });
  ok('updateDailyWeather: a festival tomorrow short-circuits the roll', festival.weatherForTomorrow === 'Festival' && !rollCalled);

  // The injected roll (L171-178 stand-in): its answer becomes the forecast, and it receives the
  // tomorrow date — the season-boundary forecast above proves which date that is.
  let seenTomorrow = null;
  const rolled = new LocationWeather();
  rolled.weatherForTomorrow = 'Sun';
  rolled.updateDailyWeather(today, {
    rollWeatherForTomorrow: (_random, tomorrow) => {
      seenTomorrow = tomorrow;
      return 'Rain';
    },
  });
  eq('updateDailyWeather: the roll answers the forecast', rolled.weatherForTomorrow, 'Rain');
  eq('updateDailyWeather: the roll receives tomorrow', [seenTomorrow?.season, seenTomorrow?.dayOfMonth], [0, 6]);
  // A roll that answers null leaves the Sun default (L175's guard).
  const nullRoll = new LocationWeather();
  nullRoll.weatherForTomorrow = 'Sun';
  nullRoll.updateDailyWeather(today, { rollWeatherForTomorrow: () => null });
  eq('updateDailyWeather: a null roll leaves Sun', nullRoll.weatherForTomorrow, 'Sun');
}

// ---------------------------------------------------------------------------
// The shell forecast roll (demo-only chances, source shape)
// ---------------------------------------------------------------------------
{
  // Determinism: the same seed + same date gives the same weather.
  const springDay = new WorldDate(1, 0, 5);
  eq('rollTomorrowWeather: deterministic on seed', rollTomorrowWeather(createRandom(42), springDay), rollTomorrowWeather(createRandom(42), springDay));
  ok('PRECIP_CHANCE: the pinned demo chances', PRECIP_CHANCE.spring === 0.2 && PRECIP_CHANCE.summer === 0.1 && PRECIP_CHANCE.fall === 0.2 && PRECIP_CHANCE.winter === 0.3);

  // Winter precipitation is snow, never rain (commands.js L83, LocationWeather.cs L154-155).
  let sawSnow = false;
  let sawRainInWinter = false;
  const winterDay = new WorldDate(1, 3, 1);
  for (let i = 0; i < 300; i++) {
    const rolled = rollTomorrowWeather(createRandom(i + 1), winterDay);
    if (rolled === 'Snow') sawSnow = true;
    if (rolled === 'Rain') sawRainInWinter = true;
  }
  ok('rollTomorrowWeather: winter can snow', sawSnow);
  ok('rollTomorrowWeather: winter never rains', !sawRainInWinter);

  // The roll answers the source's weather keys.
  const sunny = rollTomorrowWeather(createRandom(1), new WorldDate(1, 1, 1)); // summer, 10% chance
  ok('rollTomorrowWeather: answers a weather key', sunny === 'Sun' || sunny === 'Rain');
}

// ---------------------------------------------------------------------------
// ADVANCE_DAY — the day loop (commands.js, Game1.cs L7778-7800 + L8815-8883 order)
// ---------------------------------------------------------------------------
function makeSession(seed = 0x5eed) {
  const world = new FarmWorld(seed).generate();
  const farmer = new Farmer({ id: 'Farmer', name: 'Test' });
  world.farmer = farmer; // adopts the 120g seed through addUnearnedMoney (FarmWorld.js L277-283)
  const session = new GameSession({
    ruleset: stardewDemoRuleset,
    locations: new Map([['Farm', world]]),
    activeLocationKey: 'Farm',
    farmer,
    rng: createRandom(seed),
  });
  return { world, farmer, session };
}

{
  const { world, session } = makeSession(12345);
  const w = session.state;
  ok('ADVANCE_DAY: starts on Spring 1 Year 1', w.date.year === 1 && w.date.season === 0 && w.date.dayOfMonth === 1);
  ok('ADVANCE_DAY: starts sunny', !w.isRaining && !w.isSnowing && !w.isLightning);
  ok('ADVANCE_DAY: daysPlayed starts at 1', w.daysPlayed === 1);
  ok('ADVANCE_DAY: world.day mirrors the date', world.day === 1);
  ok('ADVANCE_DAY: world.season mirrors the date', world.season === 'spring');
  ok('ADVANCE_DAY: farmer adopted the 120g seed', world.coins === 120 && w.farmer.money === 120);

  // Roll forward 40 days — past the 28-day spring into summer — and check the carry.
  for (let i = 0; i < 40; i++) session.dispatch({ type: 'ADVANCE_DAY' });
  ok('ADVANCE_DAY: 40 days later is Summer 13', w.date.season === 1 && w.date.dayOfMonth === 13,
    `got season ${w.date.season} day ${w.date.dayOfMonth}`);
  ok('ADVANCE_DAY: year still 1', w.date.year === 1);
  ok('ADVANCE_DAY: world.day mirrors', world.day === 13);
  ok('ADVANCE_DAY: daysPlayed counted all 40', w.daysPlayed === 41);
  ok('ADVANCE_DAY: world.season mirrored to summer', world.season === 'summer');
  ok('ADVANCE_DAY: the DAY_ADVANCED event fired', session.drainEvents().some((e) => e.type === 'DAY_ADVANCED'));

  // Determinism: a fresh session replays the same 40 days identically. The weather draw is
  // seed-independent by design — the day-save bag seeds off `daysPlayed` alone (uniqueId
  // stand-in 0, commands.js L681, the same stand-in weather.js's green-rain draw uses) — so
  // every session sees the same forecast sequence; this pins the replay shape, not a seed.
  const replay = makeSession(12345);
  for (let i = 0; i < 40; i++) replay.session.dispatch({ type: 'ADVANCE_DAY' });
  eq(
    'ADVANCE_DAY: deterministic day-to-day replay',
    [replay.session.state.date.year, replay.session.state.date.season, replay.session.state.date.dayOfMonth,
      replay.session.state.isRaining, replay.session.state.isSnowing],
    [w.date.year, w.date.season, w.date.dayOfMonth, w.isRaining, w.isSnowing],
  );

  // The weekday folds from the date itself (WorldDate.cs L59).
  ok('ADVANCE_DAY: day-of-week folds from the date', w.date.dayOfWeek === w.date.dayOfMonth % 7);

  // The state factory's defaults match the source's boot values (createStardewState).
  const bare = createStardewState();
  eq('createStardewState: boot date is Spring 1 Y1', [bare.date.year, bare.date.season, bare.date.dayOfMonth], [1, 0, 1]);
  ok('createStardewState: boot forecast is Sun', bare.weatherForTomorrow === 'Sun');
  ok('createStardewState: Default weather context boots sun', bare.defaultWeather.weather === 'Sun');
}

// ---------------------------------------------------------------------------
// The rain re-wet sweep (Game1.cs L8467-8489) — it runs AFTER every location's
// `dayUpdate`, which dries the soil first (HoeDirt.cs L932-935), so a rainy night
// ends with the farm watered for free. The order is the quirk (Q-140).
// ---------------------------------------------------------------------------
{
  const { world, session } = makeSession(4242);
  // Start WATERED on purpose: the night's `dayUpdate` dries it (HoeDirt.js L652-654 — no
  // fertilizer, so the retention roll at chance 0 always fails), so the only thing that can
  // leave it WATERED in the morning is the sweep — which proves it runs after the dayUpdate
  // pass, in the source's order. Day 3 is forced rain: `daysPlayed === 3` overwrites the
  // Sun arm with Rain (weather.js L88-90, Game1.cs L8780-8783), so the outcome is seed-proof.
  const dirt = world.setTerrainFeature(new HoeDirt(DIRT_STATE.WATERED, world), 20, 20);
  session.dispatch({ type: 'ADVANCE_DAY' }); // day 2 — dry night, the dirt dries
  eq('rain sweep: a dry night leaves the dayUpdate-dried soil dry', dirt.state, DIRT_STATE.DRY);
  session.dispatch({ type: 'ADVANCE_DAY' }); // day 3 — forced rain, the sweep re-wets it
  eq('rain sweep: the forced-rain night re-wets the soil after the dayUpdate pass (Q-140)', dirt.state, DIRT_STATE.WATERED);
}

// ---------------------------------------------------------------------------
// Farmer.money (Farmer.cs L1989-2013) + FarmWorld.coins forwarding
// ---------------------------------------------------------------------------
{
  const farmer = new Farmer({ id: 'Farmer' });
  eq('money: boots at 0', farmer.money, 0);
  farmer.money = 250;
  eq('money: setter writes', farmer.money, 250);
  eq('money: a raise counts toward totalMoneyEarned', farmer.totalMoneyEarned, 250);
  farmer.money = 100; // a decrease does not touch the earned counter (L2003-2006: only `value > previous`)
  eq('money: a decrease does not count as earned', farmer.totalMoneyEarned, 250);
  const before = farmer.totalMoneyEarned;
  farmer.addUnearnedMoney(50); // L2036-2039: the direct bypass
  eq('addUnearnedMoney: raises money without the earned counter', [farmer.money - 100, farmer.totalMoneyEarned - before], [50, 0]);

  // The world forwarding (decision 1): coins forwards to the attached farmer's wallet.
  const world = new FarmWorld(7);
  eq('coins: a bare world keeps its 120g seed', world.coins, 120);
  const wFarmer = new Farmer({ id: 'Farmer' });
  world.farmer = wFarmer; // adoption: the seed moves into the wallet unearned (FarmWorld.js L277-283)
  eq('coins: attaching the farmer adopts the seed', [wFarmer.money, world.coins], [120, 120]);
  eq('adoption: the seed never counts as earned', wFarmer.totalMoneyEarned, 0);
  world.coins = 300;
  eq('coins setter: writes through to the farmer', wFarmer.money, 300);
  wFarmer.money = 350;
  eq('money setter: reads back through coins', world.coins, 350);
  eq('forwarded raise: counts as earned', wFarmer.totalMoneyEarned, 300 - 120 + (350 - 300));

  // The throw guard (Farmer.cs L1997-2000): only the local player's wallet may be written —
  // the source throws `Exception`, the port throws `Error` with the same message shape.
  const remote = new Farmer({ id: 'Remote' });
  remote.isLocalPlayer = false;
  let threw = false;
  try {
    remote.money = 5;
  } catch (e) {
    threw = /another farmer's money/.test(e.message);
  }
  ok('money: a non-local farmer throws on write', threw);
  eq('money: the throw leaves the wallet untouched', remote.money, 0);
}

// ---------------------------------------------------------------------------
// Farmer XP (Farmer.cs L3027-3093, L3109-3137)
// ---------------------------------------------------------------------------
{
  const farmer = new Farmer({ id: 'Farmer' });
  eq('XP: boots at level 0 in all six skills', farmer.experiencePoints, [0, 0, 0, 0, 0, 0]);

  // The thresholds (L3121-3137): 100 / 380 / 770 / 1300 / 2150 / 3300 / 4800 / 6900 / 10000 / 15000.
  eq('getBaseExperienceForLevel: the source table', [1, 2, 3, 10, 11].map((l) => Farmer.getBaseExperienceForLevel(l)), [100, 380, 770, 15000, -1]);

  // gainExperience: which 0 = farming -> field 0 (L3056-3057).
  farmer.gainExperience(0, 100);
  eq('gainExperience: farming lands in field 0', farmer.experiencePoints[0], 100);
  eq('gainExperience: farming level 1 fires at 100 XP', farmer.farmingLevel, 1);
  farmer.gainExperience(3, 50); // mining (L3060-3061)
  eq('gainExperience: mining lands in field 3', farmer.experiencePoints[3], 50);
  ok('gainExperience: mining below its threshold stays level 0', farmer.miningLevel === 0);
  farmer.gainExperience(1, 20); // fishing (L3063-3064)
  eq('gainExperience: fishing lands in field 1', farmer.experiencePoints[1], 20);

  // The luck early-out (L3029-3032): which 5 is ignored.
  farmer.gainExperience(5, 500);
  eq('gainExperience: luck is ignored (L3029 early-out)', farmer.experiencePoints[5], 0);
  // Non-positive awards are ignored too.
  farmer.gainExperience(0, 0);
  eq('gainExperience: a zero award is ignored', farmer.experiencePoints[0], 100);

  // Level 2 at 380 total: 100 + 280.
  farmer.gainExperience(0, 280);
  eq('gainExperience: level 2 at 380 XP', farmer.farmingLevel, 2);
  // The level-up sweep records the crossed points (L3085-3087).
  ok('gainExperience: newLevels records the crossed point', farmer.newLevels.some((p) => p.x === 0 && p.y === 2));
  // Below the next threshold: no level, XP still accumulates.
  farmer.gainExperience(0, 100);
  eq('gainExperience: sub-threshold XP accumulates without a level', [farmer.farmingLevel, farmer.experiencePoints[0]], [2, 480]);

  // checkForLevelGain (L3109-3119): the level crossed between two totals, or -1.
  eq('checkForLevelGain: crosses one level', Farmer.checkForLevelGain(0, 100), 1);
  eq('checkForLevelGain: no crossing is -1', Farmer.checkForLevelGain(100, 150), -1);
  eq('checkForLevelGain: a multi-level jump reports the highest', Farmer.checkForLevelGain(0, 1000), 3); // 770 <= 1000 < 1300

  // getEffectiveSkillLevel (L3095-3107): the level with unacknowledged points subtracted — the
  // level a profession choice is made against. The array order is the source's own (L3101):
  // farming, fishing, foraging, mining, combat, luck.
  const eff = new Farmer({ id: 'Farmer' });
  eff.farmingLevel = 2;
  eff.miningLevel = 3;
  eq('getEffectiveSkillLevel: no pending points answers the level', [eff.getEffectiveSkillLevel(0), eff.getEffectiveSkillLevel(3)], [2, 3]);
  eff.newLevels.push({ x: 0, y: 2 }, { x: 0, y: 1 }); // two unacknowledged farming points
  eq('getEffectiveSkillLevel: pending points subtract', eff.getEffectiveSkillLevel(0), 0);
  eq('getEffectiveSkillLevel: other skills are untouched', eff.getEffectiveSkillLevel(3), 3);
  eq('getEffectiveSkillLevel: out of range is -1', [eff.getEffectiveSkillLevel(6), eff.getEffectiveSkillLevel(-1)], [-1, -1]);
}

// ---------------------------------------------------------------------------
// Seasonal planting (Crop.isInSeason, Crop.cs L367-378)
// ---------------------------------------------------------------------------
{
  // The port's own answer: the crop's seasons table vs the location's season.
  const springLoc = { getSeason: () => 'spring' };
  const summerLoc = { getSeason: () => 'summer' };
  ok("Crop.isInSeason: parsnip seeds ('472') in spring", Crop.isInSeason(springLoc, '472') === true);
  ok('Crop.isInSeason: parsnip seeds refused in summer', Crop.isInSeason(summerLoc, '472') === false);
  // The two permissive arms the source carries (L369-372): greenhouse ignores seasons, a location
  // without a calendar cannot reject.
  ok('Crop.isInSeason: seedsIgnoreSeasonsHere overrides', Crop.isInSeason({ getSeason: () => 'winter', seedsIgnoreSeasonsHere: () => true }, '472') === true);
  ok('Crop.isInSeason: a calendar-less location cannot reject', Crop.isInSeason({}, '472') === true);
}

// ---------------------------------------------------------------------------
// Smelting (demo recipe: 5 ore -> 1 bar, coal omitted — quirks.md)
// ---------------------------------------------------------------------------
{
  // The recipe table (Event.cs L11009-11012, coal omitted): four ore -> bar pairs.
  eq('SMELTING_RECIPES: copper', SMELTING_RECIPES['(O)378'], '(O)334');
  eq('SMELTING_RECIPES: iron', SMELTING_RECIPES['(O)380'], '(O)335');
  eq('SMELTING_RECIPES: gold', SMELTING_RECIPES['(O)384'], '(O)336');
  eq('SMELTING_RECIPES: iridium', SMELTING_RECIPES['(O)386'], '(O)337');
  eq('SMELT_AMOUNT (overlay): the recipe table agrees', SMELT_AMOUNT, 5);

  // Consume-before-grant against a real Farmer inventory: 5 ore -> 1 bar, the ore slot nulls at
  // exhaustion (Item.cs L658-670 via consumeStacks, ShopOverlay.js L112-123).
  const farmer = new Farmer({ id: 'Farmer' });
  const ore = createDebrisItem('(O)378', 5);
  farmer.items.items[0] = ore;
  ok('smeltOre: succeeds with exactly 5 ore', smeltOre(farmer, '(O)378').ok === true);
  ok('smeltOre: no ore stack remains anywhere', !farmer.items.items.some((i) => i != null && i.qualifiedItemId === '(O)378'));
  // The consume nulls the slot (Item.cs L658-670), but the grant that follows refills the first
  // empty slot (Farmer.cs L4328-4329) — so the bar lands back in slot 0. Both halves are the
  // source's behaviour: consume clears, add reuses.
  eq('smeltOre: the granted bar reuses the emptied slot', farmer.items.items[0]?.qualifiedItemId, '(O)334');
  ok('smeltOre: a copper bar was granted', farmer.items.items.some((i) => i != null && i.qualifiedItemId === '(O)334' && i.stack === 1));
  ok('smeltOre: refuses with fewer than 5', smeltOre(new Farmer({ id: 'F' }), '(O)378').ok === false);
  ok('smeltOre: an unknown ore is refused', smeltOre(farmer, '(O)999').ok === false);

  // The full-inventory refusal (the grant is conditional, Farmer.cs L4400-4432): every slot
  // filled, the ore stack too big to free a slot, no bar stack to merge into — the bar cannot
  // land, so the batch is refunded whole instead of destroyed. `createDebrisItem` builds a full
  // `StObject` (stacks to 999, Object.cs L5721), so the refunded 5 merge back into the 5 that
  // remain in slot 0 and the inventory ends exactly where it started.
  const stuffed = new Farmer({ id: 'Farmer' });
  stuffed.items.items[0] = createDebrisItem('(O)378', 10); // 10 ore: consume 5, 5 remain — no slot frees
  for (let i = 1; i < stuffed.maxItems; i++) {
    stuffed.items.items[i] = createDebrisItem(`(O)9${i}`, 1); // distinct fillers: nothing merges with the bar
  }
  const refused = smeltOre(stuffed, '(O)378');
  ok('smeltOre: a full inventory refuses the grant', refused.ok === false);
  eq('smeltOre: the ore is refunded whole', stuffed.items.items[0]?.stack, 10);
  ok('smeltOre: no bar was created', !stuffed.items.items.some((i) => i != null && i.qualifiedItemId === '(O)334'));
  eq('smeltOre: the inventory is byte-identical after the refusal', stuffed.items.items.filter((i) => i != null).length, stuffed.maxItems);
}

// ---------------------------------------------------------------------------
// The blacksmith loop (ShopBuilder.cs + Tool.cs L863-894 + GameLocation.cs L10969-10984)
// ---------------------------------------------------------------------------
{
  // The price/material tables (ShopBuilder.cs L181-205): the level being upgraded TO.
  eq('upgrade prices: 2000/5000/10000/25000', [1, 2, 3, 4].map(getToolUpgradeConventionalPrice), [2000, 5000, 10000, 25000]);
  eq('trade bars: copper/iron/gold/iridium', [1, 2, 3, 4].map(getToolUpgradeConventionalTradeItem), ['334', '335', '336', '337']);

  // The demo's tool surface: a hotbar of stone-tier tools (the demo's `makeHotbar` shape).
  const makeHotbarLike = () => ({
    hoe: new Hoe(),
    can: new WateringCan(),
    pickaxe: new Pickaxe(),
    axe: new Axe(),
  });
  const player = { hotbar: makeHotbarLike() };
  const farmer = new Farmer({ id: 'Farmer' });
  farmer.money = 5000;
  for (const barQid of ['(O)334', '(O)335', '(O)336', '(O)337']) {
    farmer.items.items.push(createDebrisItem(barQid, 5));
  }

  eq('UPGRADE_SLOTS: the four Tool.cs L865 gates', UPGRADE_SLOTS, ['hoe', 'can', 'pickaxe', 'axe']);

  // The offer (ShopBuilder.cs L134-177 through the overlay's injection): copper tier is 2000g + 5 copper bars.
  const entry = upgradeOfferFor(farmer, player, 'hoe');
  ok('upgradeOfferFor: the stone hoe offers copper', entry != null);
  eq('upgradeOfferFor: copper price is 2000', entry?.offer?.price, 2000);
  eq('upgradeOfferFor: copper needs 5 bars', entry?.offer?.tradeItemAmount, 5);
  eq('upgradeOfferFor: the bar is copper (334)', entry?.offer?.tradeItemId, '334');
  eq('upgradeOfferFor: next tier is copper', entry?.nextTier, UPGRADE_TIER.copper);
  ok('upgradeOfferFor: a missing slot offers nothing', upgradeOfferFor(farmer, player, 'sword') === null);

  // The purchase gate (Tool.cs L863-894): gold + the tier's bars, then the 2-day countdown.
  const bought = purchaseUpgrade(farmer, player, 'hoe');
  ok('purchaseUpgrade: gold + 5 bars buys the copper tier', bought.ok === true);
  eq('purchaseUpgrade: money debited', farmer.money, 3000);
  eq('purchaseUpgrade: the copper bars are consumed', farmer.items.items.filter((i) => i != null && i.qualifiedItemId === '(O)334').length, 0);
  ok('purchaseUpgrade: the tool is queued at the forge', farmer.toolBeingUpgraded != null);
  eq('purchaseUpgrade: the 2-day countdown starts', farmer.daysLeftForToolUpgrade, 2);
  eq('purchaseUpgrade: the queued tool is copper tier', farmer.toolBeingUpgraded?.upgradeLevel, UPGRADE_TIER.copper);
  eq('purchaseUpgrade: the queue carries the hotbar slot', farmer.toolBeingUpgraded?.hotbarSlot, 'hoe');

  // One tool at a time (Tool.cs L865/L875): a second purchase is refused while one is at the forge.
  ok('purchaseUpgrade: refuses a second purchase while one is queued', purchaseUpgrade(farmer, player, 'axe').ok === false);

  // Refusal without the bars: a fresh farmer with gold but no bars.
  const poor = new Farmer({ id: 'Farmer' });
  poor.money = 5000;
  const poorPlayer = { hotbar: makeHotbarLike() };
  ok('purchaseUpgrade: refuses without bars', purchaseUpgrade(poor, poorPlayer, 'hoe').ok === false);
  eq('purchaseUpgrade: no money moved on refusal', poor.money, 5000);
  ok('purchaseUpgrade: nothing queued on refusal', poor.toolBeingUpgraded === null);

  // The receipt (GameLocation.cs L10969-10984): not ready while the countdown runs, then the swap.
  ok('receiveUpgradedTool: refuses while the countdown runs', receiveUpgradedTool(farmer, player).ok === false);
  farmer.daysLeftForToolUpgrade = 0; // Farmer.dayupdate's decrement (Farmer.cs L3521-3538) lands here
  const receipt = receiveUpgradedTool(farmer, player);
  ok('receiveUpgradedTool: the countdown done, the tool lands', receipt.ok === true);
  eq('receiveUpgradedTool: the hotbar slot carries the copper tool', player.hotbar.hoe?.upgradeLevel, UPGRADE_TIER.copper);
  eq('receiveUpgradedTool: the queue clears', farmer.toolBeingUpgraded, null);
  ok('receiveUpgradedTool: the hotbar object is rebuilt frozen', Object.isFrozen(player.hotbar));

  // The hand cache (blocker 1): `Player.selectTool` (Player.js L136-140) caches `currentTool`,
  // and `pressUseTool` (L163) + the HUD (HudLayer.js L112) read the cache rather than the
  // hotbar — receipting into the equipped slot must refresh it, or the old tier stays in hand
  // until the player switches away and back.
  const handPlayer = { hotbar: makeHotbarLike(), tool: 'hoe' };
  handPlayer.currentTool = handPlayer.hotbar.hoe; // what `selectTool('hoe')` booted with
  let selectedSlot = null;
  handPlayer.selectTool = (id) => {
    selectedSlot = id;
    handPlayer.currentTool = handPlayer.hotbar[id]; // the port's own cache write (Player.js L139)
  };
  const handFarmer = new Farmer({ id: 'Farmer' });
  handFarmer.money = 5000;
  handFarmer.items.items.push(createDebrisItem('(O)334', 5));
  ok('currentTool: the equipped-slot purchase succeeds', purchaseUpgrade(handFarmer, handPlayer, 'hoe').ok === true);
  handFarmer.daysLeftForToolUpgrade = 0;
  ok('currentTool: the receipt succeeds', receiveUpgradedTool(handFarmer, handPlayer).ok === true);
  eq('currentTool: selectTool ran with the equipped slot', selectedSlot, 'hoe');
  eq('currentTool: the hand carries the new tier', handPlayer.currentTool?.upgradeLevel, UPGRADE_TIER.copper);

  // The duck-typed branch: a plain player object without `selectTool` gets the direct cache write.
  const plainPlayer = { hotbar: makeHotbarLike(), tool: 'axe' };
  plainPlayer.currentTool = plainPlayer.hotbar.axe;
  const plainFarmer = new Farmer({ id: 'Farmer' });
  plainFarmer.money = 5000;
  plainFarmer.items.items.push(createDebrisItem('(O)334', 5));
  ok('currentTool: the plain-player purchase succeeds', purchaseUpgrade(plainFarmer, plainPlayer, 'axe').ok === true);
  plainFarmer.daysLeftForToolUpgrade = 0;
  ok('currentTool: the plain-player receipt succeeds', receiveUpgradedTool(plainFarmer, plainPlayer).ok === true);
  eq('currentTool: the plain hand carries the new tier', plainPlayer.currentTool?.upgradeLevel, UPGRADE_TIER.copper);

  // The other-slot case: the hand cache is untouched — the receipt only swaps the hotbar entry.
  const otherPlayer = { hotbar: makeHotbarLike(), tool: 'can' };
  otherPlayer.currentTool = otherPlayer.hotbar.can;
  const otherFarmer = new Farmer({ id: 'Farmer' });
  otherFarmer.money = 5000;
  otherFarmer.items.items.push(createDebrisItem('(O)334', 5));
  ok('currentTool: the other-slot purchase succeeds', purchaseUpgrade(otherFarmer, otherPlayer, 'hoe').ok === true);
  otherFarmer.daysLeftForToolUpgrade = 0;
  ok('currentTool: the other-slot receipt succeeds', receiveUpgradedTool(otherFarmer, otherPlayer).ok === true);
  ok('currentTool: the hand keeps its own tool', otherPlayer.currentTool === otherPlayer.hotbar.can);
}

// ---------------------------------------------------------------------------
// ShopBuilder.getToolUpgradeData (ShopBuilder.cs L134-177) — direct: the conventional
// entry, the `conventional.Concat(upgradeFrom)` order and the default containsId scan.
// ---------------------------------------------------------------------------
{
  // A null tool answers null (L136-139).
  ok('getToolUpgradeData: a null tool is null', getToolUpgradeData(null, { items: { items: [] } }) === null);

  // The conventional entry alone (L141-157): price/material from the level tables, amount 5, and
  // the default containsId scan answers against `player.items` (L171, second half).
  const carrying = { items: { items: [{ qualifiedItemId: 'Hoe' }] } };
  const bare = { items: { items: [] } };
  const hoeData = { upgradeLevel: 1, conventionalUpgradeFrom: 'Hoe', upgradeFrom: null };
  eq('getToolUpgradeData: the conventional entry', getToolUpgradeData(hoeData, carrying), {
    requireToolId: 'Hoe',
    price: 2000,
    tradeItemId: '334',
    tradeItemAmount: 5,
  });
  ok('getToolUpgradeData: the carried tool qualifies', getToolUpgradeData(hoeData, carrying) != null);
  ok('getToolUpgradeData: an uncarried tool is null', getToolUpgradeData(hoeData, bare) === null);
  // A viewer without an inventory answers false (the scan's guard), never throws.
  ok('getToolUpgradeData: an inventory-less viewer is null', getToolUpgradeData(hoeData, {}) === null);

  // The Concat order (L160-161): the conventional entry is built FIRST and concatenated AHEAD of
  // `tool.upgradeFrom`, so with the predecessor carried, the conventional entry wins; without it,
  // the loop falls through to the special entry (whose `requireToolId == null` passes L171).
  const special = { requireToolId: null, price: 1, tradeItemId: '334', tradeItemAmount: 1 };
  const mixed = { upgradeLevel: 2, conventionalUpgradeFrom: 'Hoe', upgradeFrom: [special] };
  eq('getToolUpgradeData: conventional wins when carried', getToolUpgradeData(mixed, carrying).price, 5000);
  eq('getToolUpgradeData: the special entry wins when not carried', getToolUpgradeData(mixed, bare).price, 1);

  // No conventional upgrade and no special entries: null (L165-168).
  ok('getToolUpgradeData: nothing to offer is null', getToolUpgradeData({ upgradeLevel: 1, conventionalUpgradeFrom: null, upgradeFrom: null }, carrying) === null);
  // An empty `upgradeFrom` array is the conventional-alone path (L154-157: `length <= 0`).
  eq('getToolUpgradeData: an empty upgradeFrom falls back to conventional', getToolUpgradeData({ upgradeLevel: 1, conventionalUpgradeFrom: 'Hoe', upgradeFrom: [] }, carrying).tradeItemAmount, 5);
}

// ---------------------------------------------------------------------------
// shopState — the overlay's read model
// ---------------------------------------------------------------------------
{
  const player = { hotbar: { hoe: new Hoe(), can: new WateringCan(), pickaxe: new Pickaxe(), axe: new Axe() } };
  const farmer = new Farmer({ id: 'Farmer' });
  farmer.money = 1234;
  farmer.items.items.push(createDebrisItem('(O)378', 12), createDebrisItem('(O)334', 2));

  const state = shopState(farmer, player);
  ok('shopState: nothing at the forge', state.receipt === null && state.forge === null);
  ok('shopState: offers all four slots', state.upgrades.length === 4);
  eq('shopState: the hoe offer is affordable=false (2 bars < 5)', state.upgrades.find((u) => u.slotId === 'hoe')?.affordable, false);
  ok('shopState: lists the smeltable ore', state.smelting.some((s) => s.oreQid === '(O)378' && s.have === 12));

  // The forge branch: a queued tool with days left reads as `forge`, zero days as `receipt`.
  farmer.toolBeingUpgraded = { upgradeLevel: UPGRADE_TIER.copper, hotbarSlot: 'hoe' };
  farmer.daysLeftForToolUpgrade = 2;
  const forging = shopState(farmer, player);
  ok('shopState: a queued tool with days left is the forge', forging.forge != null && forging.receipt === null);
  eq('shopState: the forge counts the days left', forging.forge.daysLeft, 2);
  ok('shopState: no second purchase while one is queued', forging.upgrades.length === 0);
  farmer.daysLeftForToolUpgrade = 0;
  const ready = shopState(farmer, player);
  ok('shopState: a finished tool is the receipt', ready.receipt != null && ready.forge === null);
  eq('shopState: the receipt names the slot', ready.receipt.slot, 'hoe');
}

// ---------------------------------------------------------------------------
console.log(`\nverify-progression: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error(`\n${failed} failing checks:`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}