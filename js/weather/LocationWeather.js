/**
 * LocationWeather.js — the port of `Source Code/StardewValley.Network/LocationWeather.cs` (215 lines).
 *
 * One location's weather state: today's flags (rain / snow / lightning / debris / green rain), the
 * weather string behind them, tomorrow's forecast, and the monthly non-rainy-day counter.
 *
 * Port notes:
 *
 *   - The `NetString` / `NetBool` / `NetInt` fields (L9-23) are plain JS fields — the netcode sync is
 *     unported, and the defaults carry over (`NetString` → `''`, `NetBool` → `false`, `NetInt` → `0`).
 *   - The pass-through properties (L27-97) are the fields themselves; only `IsGreenRain` (L99-113) has
 *     a setter with behaviour — setting it true also sets `IsRaining` (L108-111) — so it ports as a
 *     getter/setter pair over a backing field.
 *   - `UpdateDailyWeather` (L136-179) reads three unported globals: `Game1.Date` (L159, the today the
 *     tomorrow is computed from — injected as a parameter), `Utility.isFestivalDay` /
 *     `Utility.TryGetPassiveFestivalDataForDay` (L161, L166 — festival data unported; the active-festival
 *     arm reads an injected `festivalDayKeys` set of `"<seasonKey><day>"` keys, the format
 *     `Utility.isFestivalDay` builds at Utility.cs L320, and the passive-festival arm is skipped), and
 *     `data.WeatherConditions` (L171-178 — `LocationContextData` + `GameStateQuery` unported; the shell's
 *     per-season precipitation roll stands in, injected as `rollWeatherForTomorrow`).
 *   - `CopyFrom` (L181-214) ports 1:1, including the null-weather fallback chain (L191-213).
 *
 * @module weather/LocationWeather
 */

import { WorldDate, seasonKey } from '../calendar/WorldDate.js';

/**
 * The port of `StardewValley.Network.LocationWeather` (LocationWeather.cs L7-215).
 */
export class LocationWeather {
  constructor() {
    /** `weatherForTomorrow` (L9, `NetString`). @type {string} */
    this.weatherForTomorrow = '';
    /** `weather` (L11, `NetString`). @type {string} */
    this.weather = '';
    /** `isRaining` (L13, `NetBool`). @type {boolean} */
    this.isRaining = false;
    /** `isSnowing` (L15, `NetBool`). @type {boolean} */
    this.isSnowing = false;
    /** `isLightning` (L17, `NetBool`). @type {boolean} */
    this.isLightning = false;
    /** `isDebrisWeather` (L19, `NetBool`). @type {boolean} */
    this.isDebrisWeather = false;
    /**
     * `isGreenRain` (L21, `NetBool`) — backing field; the property below carries the L105-112 setter.
     * @type {boolean}
     * @private
     */
    this._isGreenRain = false;
    /** `monthlyNonRainyDayCount` (L23, `NetInt`). @type {number} */
    this.monthlyNonRainyDayCount = 0;
  }

  /**
   * `IsGreenRain` getter (L99-104).
   * @returns {boolean}
   */
  get isGreenRain() {
    return this._isGreenRain; // L103
  }

  /**
   * `IsGreenRain` setter (L105-112): green rain implies rain — setting the flag true also sets
   * `IsRaining` (L108-111).
   * @param {boolean} value
   */
  set isGreenRain(value) {
    this._isGreenRain = value; // L107
    if (value) {
      this.isRaining = true; // L108-111
    }
  }

  /**
   * `InitializeDayWeather()` (L126-134): today's weather becomes tomorrow's forecast, and every flag
   * resets — the caller then re-raises the flags the weather string implies.
   */
  initializeDayWeather() {
    this.weather = this.weatherForTomorrow; // L128
    this.isRaining = false; // L129
    this.isSnowing = false; // L130
    this.isLightning = false; // L131
    this.isDebrisWeather = false; // L132
    this.isGreenRain = false; // L133
  }

  /**
   * `UpdateDailyWeather(string locationContextId, LocationContextData data, Random random)`
   * (LocationWeather.cs L136-179): raise today's flags from the forecast, then compute tomorrow's
   * forecast — festival first, then the per-condition weather roll.
   *
   * The unported reads are injected (see header): `today` stands in for `Game1.Date` (L159),
   * `festivalDayKeys` for the festival table (L161), and `rollWeatherForTomorrow` for the
   * `data.WeatherConditions` loop (L171-178). The passive-festival arm (L166-170) is skipped —
   * `Utility.TryGetPassiveFestivalDataForDay` is unported.
   * @param {import('../calendar/WorldDate.js').WorldDate} today - `Game1.Date` (L159): the date being rolled over.
   * @param {object} [options]
   * @param {Set<string>|null} [options.festivalDayKeys=null] - active festival days as `"<seasonKey><day>"` keys (Utility.cs L320 format); `null`/empty means none.
   * @param {Function|null} [options.rollWeatherForTomorrow=null] - the shell's per-season precipitation roll (stands in for L171-178): `(random, tomorrow) => string`. Called only when no festival overrules; `tomorrow` is the date being forecast.
   * @param {object|null} [options.random=null] - the RNG the roll draws from (`random`, L136/L173).
   */
  updateDailyWeather(today, options = {}) {
    const { festivalDayKeys = null, rollWeatherForTomorrow = null, random = null } = options;

    this.initializeDayWeather(); // L138
    switch (this.weatherForTomorrow) {
      case 'Rain':
        this.isRaining = true; // L141-142
        break;
      case 'GreenRain':
        this.isGreenRain = true; // L144-145 — the L105-112 setter raises IsRaining too
        break;
      case 'Storm':
        this.isRaining = true; // L147-149
        this.isLightning = true;
        break;
      case 'Wind':
        this.isDebrisWeather = true; // L151-152
        break;
      case 'Snow':
        this.isSnowing = true; // L154-155
        break;
    }
    this.weatherForTomorrow = 'Sun'; // L158

    const tomorrow = new WorldDate(today); // L159-160: `new WorldDate(Game1.Date); tomorrow.TotalDays++`
    tomorrow.totalDays++;
    const tomorrowKey = `${seasonKey(tomorrow.season)}${tomorrow.dayOfMonth}`;
    if (festivalDayKeys != null && festivalDayKeys.has(tomorrowKey)) {
      this.weatherForTomorrow = 'Festival'; // L161-165: the festival table itself is unported (Utility.cs L320-324) — the key format is L320's
      return;
    }
    // L166-170: the passive-festival arm (`Utility.TryGetPassiveFestivalDataForDay`) is unported and
    // skipped — its answer would only re-affirm "Sun", the value already set at L158.
    // L171-178: `data.WeatherConditions` + `GameStateQuery.CheckConditions` are unported; the shell's
    // per-season precipitation roll stands in, drawing from the same RNG the source would hand the
    // condition checks (L173). It receives `tomorrow` so a season-boundary forecast (day 28 → day 1 of
    // the next season) rolls against the season the forecast is actually for.
    if (typeof rollWeatherForTomorrow === 'function') {
      const rolled = rollWeatherForTomorrow(random, tomorrow);
      if (rolled != null) {
        this.weatherForTomorrow = rolled; // L175: `WeatherForTomorrow = weatherCondition.Weather`
      }
    }
  }

  /**
   * `CopyFrom(LocationWeather other)` (LocationWeather.cs L181-214): copy every field, then — if the
   * copied weather is null/empty — re-derive it from the flags (L191-213): lightning wins over rain,
   * rain over snow, snow over debris, and sun otherwise.
   * @param {LocationWeather} other
   */
  copyFrom(other) {
    this.weather = other.weather; // L183
    this.isRaining = other.isRaining; // L184
    this.isSnowing = other.isSnowing; // L185
    this.isLightning = other.isLightning; // L186
    this.isDebrisWeather = other.isDebrisWeather; // L187
    this.isGreenRain = other.isGreenRain; // L188
    this.weatherForTomorrow = other.weatherForTomorrow; // L189
    this.monthlyNonRainyDayCount = other.monthlyNonRainyDayCount; // L190
    if (this.weather == null || this.weather === '') {
      // L191-213: the null-weather fallback chain. `NetString`'s null answers as `''` here, so the
      // empty-string case folds into the same arm.
      if (this.isLightning) {
        this.weather = 'Storm'; // L193-196
      } else if (this.isRaining) {
        this.weather = 'Rain'; // L197-200
      } else if (this.isSnowing) {
        this.weather = 'Snow'; // L201-204
      } else if (this.isDebrisWeather) {
        this.weather = 'Wind'; // L205-208
      } else {
        this.weather = 'Sun'; // L209-212
      }
    }
  }
}

export default LocationWeather;