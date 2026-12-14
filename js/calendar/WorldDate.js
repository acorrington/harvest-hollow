/**
 * WorldDate.js — the port of `Source Code/StardewValley/WorldDate.cs` (313 lines).
 *
 * An in-game calendar date: a year, a season, and a day of month, with the arithmetic the game's day
 * loop needs — total days, day-of-week, rollover, and the season-key bridge to the shell's strings.
 *
 * Port notes (decompiler gaps + the headless rule):
 *
 *   - **No `Season` enum file exists in `Source Code/`** (grep confirms only usage sites), so the season
 *     is stored as the index the enum would hold — 0 = Spring, 1 = Summer, 2 = Fall, 3 = Winter, per the
 *     doc comment on `SeasonIndex` (L41-43) — and converted to/from the shell's lowercase `SEASON`
 *     strings (`src/games/harvest-hollow/constants.js`) by {@link seasonKey}, the port of
 *     `Utility.getSeasonKey` (Utility.cs L1676-1686).
 *   - The C# comparison operators (L190-233) have no JS equivalent (JS `===` is identity), so they port
 *     as the free function `sameDate` below; ordering reads compare `.totalDays` directly, the same way
 *     the operators do (L208, L216, L224, L232).
 *   - `Now()` (L243-246) reads `Game1.year` / `Game1.season` / `Game1.dayOfMonth` statics, which are
 *     unported — the shell owns the live date, so `Now` is not ported. `Localize()` (L159-163) delegates
 *     to `Utility.getDateStringFor` (localization), also unported — the HUD formats its own date line.
 *     `GetDaysPlayed` (L262-265) is a pure static and ports 1:1.
 *   - `stats.DaysPlayed` (the Game1 stats counter the weather rules read) is a different, 1-based
 *     counter from `TotalDays`; it is passed into the weather port as a parameter, not stored here.
 *
 * @module calendar/WorldDate
 */

/** `WorldDate.MonthsPerYear` (L11). */
export const MONTHS_PER_YEAR = 4;

/** `WorldDate.DaysPerMonth` (L14). */
export const DAYS_PER_MONTH = 28;

/** `WorldDate.DaysPerYear` (L17). */
export const DAYS_PER_YEAR = 112;

/**
 * The four season keys, in `Season` enum order (Spring = 0 .. Winter = 3) — the order the switch in
 * `Utility.getSeasonKey` (Utility.cs L1676-1686) enumerates, and the order `SeasonIndex`'s doc comment
 * pins (L41-43).
 */
export const SEASONS = Object.freeze(['spring', 'summer', 'fall', 'winter']);

/**
 * `Utility.getSeasonKey(Season)` (Utility.cs L1676-1686): the unique key for a season. The port takes
 * the season index and answers the lowercase key; a string input passes through its own lowercase
 * (the C# `_ =>` arm, L1684).
 * @param {number|string} season - a season index (0-3) or a season name.
 * @returns {string} one of `spring`, `summer`, `fall`, `winter` (or the input's lowercase name).
 */
export function seasonKey(season) {
  if (typeof season === 'string') {
    return season.toLowerCase(); // L1684 `_ => season.ToString().ToLower()`
  }
  return SEASONS[season] ?? String(season).toLowerCase(); // L1680-1683 + L1684
}

/**
 * The C# `DayOfWeek` enum (Sunday = 0 .. Saturday = 6 — the BCL ordering `GetDayOfWeekFor`'s cast
 * relies on, L239). Ported as plain ints on the same ordering, since the demo only reads the index.
 */
export const DAY_OF_WEEK = Object.freeze({
  SUNDAY: 0,
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
});

/**
 * `Utility.getSeasonNumber(string)` (Utility.cs L1688-1697 region): parse a season key back to its
 * index. `autumn` is accepted as a synonym of Fall (L1694); an unparseable key is `-1`, the same
 * "not a season" answer the C# `TryParseEnum` failure path produces.
 * @param {string} whichSeason
 * @returns {number} 0-3, or -1.
 */
export function seasonNumber(whichSeason) {
  if (typeof whichSeason !== 'string') {
    return -1;
  }
  const lower = whichSeason.toLowerCase();
  if (lower === 'autumn') {
    return 2; // L1694-1697: `autumn` is Fall.
  }
  const index = SEASONS.indexOf(lower);
  return index === -1 ? -1 : index; // TryParseEnum failure → -1
}

/**
 * The port of `StardewValley.WorldDate` (WorldDate.cs L8-313).
 */
export class WorldDate {
  /**
   * The ctor cluster (L119-157): the parameterless ctor defaults year 1 / Spring / day 1 (the field
   * defaults at L20, L23, L26), the copy ctor clones another date (L127-133), and the explicit ctors
   * take `(year, season, dayOfMonth)` with the season as an index (L139-145) or a season key string
   * (L151-157). JS has no overloading, so the first argument dispatches: `null`/`undefined`/`object`
   * → default or copy, number → the explicit form.
   * @param {WorldDate|number|null} [yearOrOther] - a date to copy, or the calendar year.
   * @param {number|string} [season] - a season index (0-3) or key, when the explicit form is used.
   * @param {number} [dayOfMonth] - the calendar day, when the explicit form is used.
   */
  constructor(yearOrOther = null, season = 0, dayOfMonth = 1) {
    if (yearOrOther != null && typeof yearOrOther === 'object') {
      // Copy ctor (L127-133): Year / Season / DayOfMonth from the other date.
      this.year = yearOrOther.year;
      this.season = yearOrOther.season;
      this.dayOfMonth = yearOrOther.dayOfMonth;
      return;
    }
    /** `WorldDate.year` (L20, `NetInt(1)`). @type {number} */
    this.year = typeof yearOrOther === 'number' ? yearOrOther : 1; // L20 default / L142
    /**
     * `WorldDate.season` (L23, `NetEnum<Season>(Season.Spring)`): the season index (0-3). The number
     * form is the index (L139-145); a string goes through the {@link WorldDate#seasonKey} setter —
     * the C# string ctor (L151-157) assigns `SeasonKey`, whose setter (L83-90) throws on an
     * unparseable key — so an invalid key throws here exactly as the source would.
     * @type {number}
     */
    if (typeof season === 'string') {
      this.seasonKey = season; // L155: `SeasonKey = seasonKey` — throws on an unparseable key (L87)
    } else {
      this.season = season; // L143
    }
    /** `WorldDate.dayOfMonth` (L26, `NetInt(1)`). @type {number} */
    this.dayOfMonth = dayOfMonth; // L144 / L156
  }

  /**
   * `WorldDate.SeasonIndex` (L41-43): the season as its enum index (0 = Spring .. 3 = Winter).
   * @returns {number}
   */
  get seasonIndex() {
    return this.season; // L43: `(int)season.Value`
  }

  /**
   * `WorldDate.DayOfWeek` (L59): the day of week for this date's day of month.
   * @returns {number} 0-6, Sunday = 0 (the BCL `DayOfWeek` ordering, L239).
   */
  get dayOfWeek() {
    return WorldDate.getDayOfWeekFor(this.dayOfMonth); // L59
  }

  /**
   * `WorldDate.SeasonKey` getter (L77-82): this date's season as the lowercase key.
   * @returns {string}
   */
  get seasonKey() {
    return seasonKey(this.season); // L81: `Utility.getSeasonKey(season.Value)`
  }

  /**
   * `WorldDate.SeasonKey` setter (L83-90): parse a key back into the season index, throwing on an
   * unparseable value — the C# throws `ArgumentException` (L87), so the port throws `Error` with the
   * same message shape.
   * @param {string} value - one of `spring`, `summer`, `fall`, `winter` (case-insensitive; `autumn` is not a `Season` name in the C# enum, so it throws here exactly as the source would).
   */
  set seasonKey(value) {
    const parsed = typeof value === 'string' ? seasonNumber(value) : -1;
    if (parsed === -1 || (typeof value === 'string' && value.toLowerCase() === 'autumn')) {
      throw new Error(`Can't parse '${value}' as a season key.`); // L87
    }
    this.season = parsed; // L89
  }

  /**
   * `WorldDate.TotalDays` getter (L93-100): the absolute day count since the game began, delegating to
   * the static {@link WorldDate#getDaysPlayed} (L99). Zero-based: the first day of Spring Y1 is 0,
   * which the setter's decomposition (L103-106) and `ForDaysPlayed` (L250-256) both agree on.
   * @returns {number}
   */
  get totalDays() {
    return WorldDate.getDaysPlayed(this.year, this.season, this.dayOfMonth); // L99
  }

  /**
   * `WorldDate.TotalDays` setter (L101-107): decompose an absolute day count back into the calendar.
   * @param {number} value - the absolute day count.
   */
  set totalDays(value) {
    // C# integer division truncates toward zero (L103), so `Math.trunc`, not `Math.floor` — the
    // two differ only for negative counts (the pre-calendar days of Game1.cs L8491-8492).
    const totalMonths = Math.trunc(value / DAYS_PER_MONTH); // L103: `value / 28`
    this.dayOfMonth = (value % DAYS_PER_MONTH) + 1; // L104
    this.season = totalMonths % MONTHS_PER_YEAR; // L105: `(Season)(totalMonths % 4)`
    this.year = Math.trunc(totalMonths / MONTHS_PER_YEAR) + 1; // L106: `totalMonths / 4 + 1`
  }

  /**
   * `WorldDate.TotalWeeks` (L110-111): the number of whole weeks since the game began.
   * @returns {number}
   */
  get totalWeeks() {
    return Math.trunc(this.totalDays / 7); // L111: `TotalDays / 7` — C# integer division truncates toward zero
  }

  /**
   * `WorldDate.TotalSundayWeeks` (L113-114): the number of Sundays since the game began.
   * @returns {number}
   */
  get totalSundayWeeks() {
    return Math.trunc((this.totalDays + 1) / 7); // L114: `(TotalDays + 1) / 7` — truncates toward zero, as C# does
  }

  /**
   * `WorldDate.ToString()` (L165-169): a non-translated string representation for debug purposes.
   * @returns {string}
   */
  toString() {
    return `Year ${this.year}, ${this.seasonKey} ${this.dayOfMonth}, ${this.dayOfWeek}`; // L168
  }

  /**
   * `WorldDate.Equals(object)` (L171-179): value equality on `TotalDays`.
   * @param {WorldDate|null} other
   * @returns {boolean}
   */
  equals(other) {
    if (other instanceof WorldDate) { // audit-ignore-instanceof: WorldDate is declared in this same module — a same-file check, not a cross-port one
      return this.totalDays === other.totalDays; // L176
    }
    return false; // L178
  }

  /**
   * `WorldDate.GetHashCode()` (L181-185): the hash is `TotalDays`; JS has no hash contract, so the
   * port answers the same number for debug/logging parity.
   * @returns {number}
   */
  hashCode() {
    return this.totalDays; // L184
  }
}

/**
 * `WorldDate.GetDayOfWeekFor(int)` (L235-240): the day of week for a day number, between 1 and 28.
 * The cast `(DayOfWeek)(dayOfMonth % 7)` relies on the BCL enum ordering (Sunday = 0 .. Saturday = 6):
 * day 7 is the first Sunday, day 8 the first Monday, and so on.
 * @param {number} dayOfMonth - between 1 and 28.
 * @returns {number} 0-6, Sunday = 0.
 */
WorldDate.getDayOfWeekFor = function getDayOfWeekFor(dayOfMonth) {
  return dayOfMonth % 7; // L239
};

/**
 * `WorldDate.ForDaysPlayed(int)` (L248-256): the date for a number of days played (0-based, per
 * `TotalDays`' decomposition L103-106).
 * @param {number} daysPlayed
 * @returns {WorldDate}
 */
WorldDate.forDaysPlayed = function forDaysPlayed(daysPlayed) {
  const date = new WorldDate(); // L252: `new WorldDate { ... }`
  date.totalDays = daysPlayed; // L254
  return date;
};

/**
 * `WorldDate.GetDaysPlayed(int year, Season season, int dayOfMonth)` (L258-265): the absolute day
 * count for a calendar date. Note the `- 1` on the day (L264): Spring 1 Y1 is day 0, which the
 * doc comment's "starting at 1" phrasing (L93) elides — the formula is the truth.
 * @param {number} year
 * @param {number} season - the season index (0-3).
 * @param {number} dayOfMonth
 * @returns {number}
 */
WorldDate.getDaysPlayed = function getDaysPlayed(year, season, dayOfMonth) {
  return ((year - 1) * MONTHS_PER_YEAR + season) * DAYS_PER_MONTH + (dayOfMonth - 1); // L264
};

/**
 * `WorldDate.TryGetDayOfWeekFor(string day, out DayOfWeek dayOfWeek)` (L267-312): parse a day of
 * week from a numeric day-of-month or a short/full English day name. C#'s `out` parameter has no JS
 * equivalent, so the port answers `{ dayOfWeek, parsed }` — `parsed` is the C# return value (L276,
 * L283, ..., L310), and `dayOfWeek` defaults to Sunday on the failure path (L309) exactly as the
 * `out` does.
 * @param {string} day - a numeric day of month (1-28), or a day name like `'Mon'` / `'Monday'`.
 * @returns {{ dayOfWeek: number, parsed: boolean }}
 */
WorldDate.tryGetDayOfWeekFor = function tryGetDayOfWeekFor(day) {
  // C#'s `int.TryParse` (L273, default `NumberStyles.Integer`) accepts optional surrounding
  // whitespace, an optional sign and digits only — JS's `Number(...)` would also accept '1e2'
  // or '0x10', which the source rejects, so the numeric arm is a regex over the trimmed string.
  const trimmed = typeof day === 'string' ? day.trim() : '';
  const numeric = /^[+-]?\d+$/.test(trimmed) ? Number(trimmed) : null;
  if (numeric !== null) {
    return { dayOfWeek: WorldDate.getDayOfWeekFor(numeric), parsed: true }; // L273-277
  }
  switch (typeof day === 'string' ? day.toLowerCase() : day) {
    case 'mon':
    case 'monday':
      return { dayOfWeek: DAY_OF_WEEK.MONDAY, parsed: true }; // L280-283
    case 'tue':
    case 'tuesday':
      return { dayOfWeek: DAY_OF_WEEK.TUESDAY, parsed: true }; // L284-287
    case 'wed':
    case 'wednesday':
      return { dayOfWeek: DAY_OF_WEEK.WEDNESDAY, parsed: true }; // L288-291
    case 'thu':
    case 'thursday':
      return { dayOfWeek: DAY_OF_WEEK.THURSDAY, parsed: true }; // L292-295
    case 'fri':
    case 'friday':
      return { dayOfWeek: DAY_OF_WEEK.FRIDAY, parsed: true }; // L296-299
    case 'sat':
    case 'saturday':
      return { dayOfWeek: DAY_OF_WEEK.SATURDAY, parsed: true }; // L300-303
    case 'sun':
    case 'sunday':
      return { dayOfWeek: DAY_OF_WEEK.SUNDAY, parsed: true }; // L304-307
    default:
      return { dayOfWeek: DAY_OF_WEEK.SUNDAY, parsed: false }; // L308-310
  }
};

/**
 * `WorldDate.operator==(WorldDate, WorldDate)` (L187-193): null-tolerant value equality on TotalDays.
 * JS `===` is identity, so the port is a free function.
 * @param {WorldDate|null} a
 * @param {WorldDate|null} b
 * @returns {boolean}
 */
export function sameDate(a, b) {
  return (a?.totalDays ?? null) === (b?.totalDays ?? null); // L192: `a?.TotalDays == b?.TotalDays`
}

/**
 * `WorldDate.operator!=(WorldDate, WorldDate)` (L195-201): the negation.
 * @param {WorldDate|null} a
 * @param {WorldDate|null} b
 * @returns {boolean}
 */
export function notSameDate(a, b) {
  return (a?.totalDays ?? null) !== (b?.totalDays ?? null); // L200
}

/**
 * `WorldDate.operator<` / `operator>` / `operator<=` / `operator>=` (L203-233) all compare
 * `TotalDays` with null-tolerant reads (L208, L216, L224, L232). JS ordering is the same read, so no
 * free functions are ported for them — callers compare `.totalDays` directly, guarded for null the
 * same way the operators are.
 */