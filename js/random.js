/**
 * random.js — the seeded `System.Random` stand-in shared by the location ports (Phase 11.5 moved it
 * out of `MineShaft.js` so `GameLocation.js` can build the same day-save RNG the drop tables call
 * without a locations→locations import cycle).
 *
 * The source's RNG surface, with the line of every piece:
 *   - `Utility.CreateRandomSeed`'s legacy-sum branch (Utility.cs L1219-1221): the seed combination,
 *     gated on `Game1.UseLegacyRandom` (L1219); the non-legacy branch (L1223) hashes through
 *     `Game1.hash.GetDeterministicHashCode`, which is unported.
 *   - `Utility.CreateRandom(seedA, seedB, …)` (Utility.cs L1206-1209): a `System.Random` over the
 *     combined seed.
 *   - `Utility.CreateDaySaveRandom(seedA, seedB, seedC)` (Utility.cs L1161-1164): `CreateRandom` over
 *     `Game1.stats.DaysPlayed`, `Game1.uniqueIDForThisGame / 2` and the caller's seeds — the two
 *     globals are unported, so the owning location's stand-in fields supply them
 *     ({@link GameLocation#daySaveRandom}, `MineShaft#daySaveRandom`).
 *   - `RandomExtensions.NextBool()` (RandomExtensions.cs L88-91) and `RandomExtensions.Choose`
 *     (L14-91): the extension methods the drop tables call.
 *
 * The PRNG itself is mulberry32 — the `main.js` L330-338 precedent the demo already chose — behind the
 * `System.Random` API shape the source calls. `Next(min, max)` is **max-exclusive**, as
 * `System.Random.Next(int, int)` is. The exact seed values do not match .NET's hash and the
 * distribution is mulberry32's; both are pinned as `Q-113` in `references/quirks.md`.
 *
 * @module
 */

/**
 * `Utility.CreateRandomSeed`'s legacy-sum branch (Utility.cs L1221): `(int)((seedA % 2147483647 + …) %
 * 2147483647)`. `Game1.UseLegacyRandom` is the gate the source branches on (L1219); the non-legacy
 * branch (L1223) is unported.
 * @param {...number} seeds
 * @returns {number}
 */
export function createRandomSeed(...seeds) {
  let sum = 0;
  for (const seed of seeds) {
    sum += seed % 2147483647.0; // L1221: `seedA % 2147483647.0 + …`
  }
  return Math.trunc(sum % 2147483647.0); // L1221: `(int)(… % 2147483647.0)`
}

/**
 * A seeded `System.Random` stand-in: mulberry32 (the `main.js` L330-338 PRNG the demo already chose)
 * behind the methods the drop tables call. `Next(min, max)` is **max-exclusive**, as
 * `System.Random.Next(int, int)` is — `Next(3, 9)` yields 3…8, which is what makes the shaft fall's
 * damage range what it is.
 * @param {number} seed
 */
export function createRandom(seed) {
  let a = createRandomSeed(seed) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // [0, 1)
  };
  return {
    /** `System.Random.NextDouble()` — [0, 1). */
    NextDouble: next,
    /**
     * `System.Random.Next()` / `Next(int maxValue)` — one method for both arities, the way the source's
     * two overloads collapse into one JS function. With no argument it answers a large non-negative
     * integer (`Next()`); with a `maxValue` it answers `[0, maxValue)`, max exclusive — exactly
     * `System.Random.Next(int)`.
     * @param {number} [maxValue]
     */
    Next(maxValue) {
      if (maxValue === undefined) return Math.floor(next() * 2147483647); // `Next()`: a large non-negative int
      return Math.floor(next() * maxValue); // `Next(maxValue)`: [0, maxValue), max exclusive
    },
    /** `System.Random.Next(min, max)` — [min, max), max exclusive. */
    NextMin(min, max) {
      return min + Math.floor(next() * (max - min)); // [min, max)
    },
    /** `RandomExtensions.NextBool()` (RandomExtensions.cs L88-91): `NextDouble() < 0.5`. */
    NextBool() {
      return next() < 0.5; // L90
    },
    /**
     * `RandomExtensions.Choose` — the params overload (L63-70): `options[Next(options.Length)]`. The
     * two/three/four-argument overloads (L14-55) are the same draw spelled differently; the ports only
     * ever call the params form and the two-argument form, both of which reduce to this.
     * @template T @param {T[]} options
     */
    Choose(...options) {
      if (options.length === 0) return undefined; // L65-68: `default`
      return options[Math.floor(next() * options.length)]; // L69: `options[random.Next(options.Length)]`
    },
  };
}

/**
 * `Utility.CreateRandom(seedA, seedB, …)` (Utility.cs L1206-1209): a `System.Random` seeded from the
 * combined seeds.
 * @param {...number} seeds
 */
export function createRandomFromSeeds(...seeds) {
  return createRandom(createRandomSeed(...seeds));
}

/**
 * `Utility.CreateDaySaveRandom(seedA, seedB, seedC)` (Utility.cs L1161-1164): `CreateRandom(DaysPlayed,
 * uniqueIDForThisGame / 2, seedA, seedB, seedC)`. `Game1.stats.DaysPlayed` and
 * `Game1.uniqueIDForThisGame` are unported globals, so the owning location's stand-in fields supply
 * them; the mine reads them through `MineShaft#daySaveRandom`, the base location through
 * {@link GameLocation#daySaveRandom}.
 * @param {number} [daysPlayed] @param {number} [uniqueId] @param {...number} seeds
 */
export function createDaySaveRandom(daysPlayed, uniqueId, ...seeds) {
  return createRandomFromSeeds(daysPlayed, (uniqueId ?? 0) / 2, ...seeds); // L1163
}
