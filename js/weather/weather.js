/**
 * weather.js — the deterministic weather rules: `Utility.isGreenRainDay` (Utility.cs L4935-4944) and
 * `Game1.getWeatherModificationsForDate` (Game1.cs L8772-8813).
 *
 * What is ported, and what stands in for what:
 *
 *   - `getWeatherModificationsForDate` (L8772-8813) reads two `Game1` globals — `Date` (the current
 *     date, L8775) and `stats.DaysPlayed` (L8776, L8780) — both unported. The port takes them as
 *     options: `today` (defaults to `date`, so `day_offset` is 0, which is what the source's only
 *     call site produces — `UpdateWeatherForNewDay` L8817 passes `Date` itself after the date
 *     advanced at L7778-7800) and `daysPlayed` (the shell's play counter, 1-based like
 *     `Game1.stats.DaysPlayed`, incremented at L7779).
 *   - The festival arm (L8792-8795) delegates to `Utility.isFestivalDay`, whose data table
 *     (`DataLoader.Festivals_FestivalDates`, Utility.cs L320-324) is unported. The port keeps the arm
 *     but reads an injected `festivalDayKeys` set of `"<seasonKey><day>"` keys — the exact key format
 *     L320 builds (`$"{getSeasonKey(season)}{day}"`). The demo injects nothing, so the arm never
 *     fires, exactly as a festival-less data set would.
 *   - The passive-festival loop (L8796-8811) is **not ported**: `DataLoader.PassiveFestivals`,
 *     `GameStateQuery.CheckConditions` and `MapReplacements` are all unported, and the demo
 *     carries no passive-festival data that could drive it.
 *   - `isGreenRainDay` (L4935-4944) reads `Game1.year` and `Game1.uniqueIDForThisGame` (L4939); the
 *     port takes them as parameters (`year` defaults to the date's own year at the call site, and
 *     `uniqueId` defaults to 0 — the source's fresh-save value, the same stand-in
 *     {@link createDaySaveRandom} uses in random.js L109-111).
 *
 * The weather strings are the source's literals: `"Sun"`, `"Rain"`, `"GreenRain"`, `"Storm"`,
 * `"Festival"` (L8778, L8782, L8786, L8790, L8794) — the same keys `LocationWeather.UpdateDailyWeather`
 * switches on (LocationWeather.cs L139-157).
 *
 * @module weather/weather
 */

import { createRandomFromSeeds } from '../random.js';
import { seasonKey } from '../calendar/WorldDate.js';

/**
 * `Utility.isGreenRainDay(int day, Season season)` (Utility.cs L4932-4944): whether green rain is
 * scheduled for the given day. Summer only (L4937); the day comes from a seeded draw over eight
 * candidate days (L4939-4941), seeded `CreateRandom(Game1.year * 777, Game1.uniqueIDForThisGame)`.
 * @param {number} day - the day of month to check (1-28).
 * @param {number} season - the season index (0-3); only 1 (Summer) can carry green rain (L4937).
 * @param {number} year - `Game1.year` (L4939), the first seed component.
 * @param {number} [uniqueId=0] - `Game1.uniqueIDForThisGame` (L4939), the second; 0 is the fresh-save value.
 * @returns {boolean}
 */
export function isGreenRainDay(day, season, year, uniqueId = 0) {
  if (season !== 1) {
    return false; // L4937: `if (season == Season.Summer)` — every other season answers false (L4943)
  }
  const r = createRandomFromSeeds(year * 777, uniqueId); // L4939: `CreateRandom(Game1.year * 777, Game1.uniqueIDForThisGame)`
  const possibleDays = [5, 6, 7, 14, 15, 16, 18, 23]; // L4940
  return day === r.Choose(...possibleDays); // L4941: `day == r.ChooseFrom(possible_days)` — ChooseFrom is the same draw as Choose (RandomExtensions.cs L77-84 vs L63-70)
}

/**
 * `Game1.getWeatherModificationsForDate(WorldDate date, string default_weather)` (Game1.cs
 * L8772-8813): the deterministic weather overrides layered on top of a base weather string. Each
 * arm is an independent `if` that overwrites the running answer, so later arms win — the source's own
 * order (L8776-8795) is preserved exactly.
 *
 * The two `Game1` globals the source reads are injected (see header): `today` stands in for `Date`
 * (L8775) and `daysPlayed` for `stats.DaysPlayed` (L8776, L8780).
 * @param {import('../calendar/WorldDate.js').WorldDate} date - the date being weathered.
 * @param {string} defaultWeather - `default_weather` (L8774): the base weather, overwritten arm by arm.
 * @param {object} [options]
 * @param {number} [options.daysPlayed=1] - `stats.DaysPlayed` (L8776, L8780), 1-based.
 * @param {import('../calendar/WorldDate.js').WorldDate} [options.today] - `Date` (L8775); defaults to `date`, so `day_offset` is 0.
 * @param {number} [options.year] - `Game1.year` for the green-rain draw (L8784 → Utility.cs L4939); defaults to `date.year`.
 * @param {number} [options.uniqueId=0] - `Game1.uniqueIDForThisGame` (Utility.cs L4939).
 * @param {Set<string>|null} [options.festivalDayKeys=null] - the unported festival-date table as `"<seasonKey><day>"` keys (Utility.cs L320); `null`/empty means no festival day (L8792).
 * @returns {string} the weather key: `"Sun"`, `"Rain"`, `"GreenRain"`, `"Storm"` or `"Festival"`.
 */
export function getWeatherModificationsForDate(date, defaultWeather, options = {}) {
  const {
    daysPlayed = 1,
    today = date,
    year = date.year,
    uniqueId = 0,
    festivalDayKeys = null,
  } = options;

  let weather = defaultWeather; // L8774
  const dayOffset = date.totalDays - today.totalDays; // L8775: `date.TotalDays - Date.TotalDays`

  if (date.dayOfMonth === 1 || daysPlayed + dayOffset <= 4) {
    weather = 'Sun'; // L8776-8779
  }
  if (daysPlayed + dayOffset === 3) {
    weather = 'Rain'; // L8780-8783 — overwrites the Sun arm above, as in the source
  }
  if (isGreenRainDay(date.dayOfMonth, date.season, year, uniqueId)) {
    weather = 'GreenRain'; // L8784-8787
  }
  if (date.season === 1 && date.dayOfMonth % 13 === 0) {
    weather = 'Storm'; // L8788-8791: Summer days 13 and 26 (`% 13 == 0`)
  }
  if (festivalDayKeys != null && festivalDayKeys.has(`${seasonKey(date.season)}${date.dayOfMonth}`)) {
    weather = 'Festival'; // L8792-8795: the festival table itself (Utility.cs L320-324) is unported — the key format is L320's
  }
  // L8796-8811: the passive-festival loop (DataLoader.PassiveFestivals / GameStateQuery /
  // MapReplacements) is unported and skipped — see header.

  return weather; // L8812
}