/**
 * monsterData.js — the shared plumbing for Milestone-4's Hollow monsters: the walk-speed
 * multiplier and the drop-table roll. Every archetype in `js/characters/` (Blight-Crawler,
 * Wisp-Lure, The Hollowed, Deep-Dweller) builds on these two helpers; nothing here knows a
 * concrete monster, and no AI or combat code lives in this file — the tick loop is
 * `js/monsters/monsterAI.js` (M4 Chunk 2) and the hit resolution is `js/combat/combatResolver.js`
 * (M4 Chunk 3).
 *
 * Milestone-4 demo content (pinned as `Q-147` in `docs/quirks.md`): none of the four
 * archetypes, their stats or their drop tables exist in `Source Code/`. The helpers themselves
 * are mechanics, not content — they only encode the two shapes the spec repeats.
 *
 * @module monsters/monsterData
 */

/**
 * `WALK_SPEED` (Farmer.js L184: `export const WALK_SPEED = 2`), hard-coded so this module does
 * not import the farmer. The spec's speed multipliers ("1.15x walk", "0.9x", …) scale this stat.
 * @type {number}
 */
export const WALK_SPEED_STAT = 2;

/**
 * Applies the spec's walk multiplier to a monster. {@link Character}'s `speed` stat is an
 * **integer** (`this._speed = speed | 0`, Character.js L202, and the setter truncates too), so
 * a fractional effective speed (2.3, 1.8, 1.3, 1.5) is split across the two fields the source
 * already sums raw: `speed` takes the floor, `addedSpeed` carries the remainder. `Monster.js`
 * L885 (`step = this.speed + this.addedSpeed`) and `Character.getMovementSpeed` (L879) both add
 * the two, so the effective speed is exact; the AI module (Chunk 2) reads
 * `monster.speed + monster.addedSpeed` the same way.
 *
 * @param {object} monster a `Monster` (or any `Character`)
 * @param {number} multiplier the spec's walk multiplier
 * @returns {number} the effective speed (`WALK_SPEED_STAT * multiplier`)
 */
export function applyWalkMultiplier(monster, multiplier) {
  const effective = WALK_SPEED_STAT * multiplier;
  monster.speed = Math.floor(effective); // the integer base Character's field can hold
  monster.addedSpeed = effective - monster.speed; // the fractional remainder
  return effective;
}

/**
 * Rolls a monster's drop table — the headless stand-in for the source's `monsterDrop` shed
 * (GameLocation.cs L4790+), which the demo's combat resolver (Chunk 3) calls on a kill.
 *
 * A table is an array of frozen entries, each `{ itemId | oreKinds, min, max, chance }`:
 *   - the chance roll is `rng.NextDouble() < chance` (a 1.0 entry always drops — `NextDouble`
 *     is [0, 1), max-exclusive);
 *   - the count rolls uniform in `[min, max]` via `rng.NextMin(min, max + 1)` — the port's
 *     collapse of the source's two-argument `Game1.random.Next(min, max)` (random.js L72,
 *     max-exclusive, so `NextMin(min, max + 1)` is inclusive of `max`);
 *   - a single-kind entry (`itemId`) sheds one record per piece; a multi-kind entry (`oreKinds`,
 *     the Deep-Dweller's iron/gold veins) picks a kind per piece with `rng.Next(kindCount)`
 *     (the one-argument form, [0, kindCount)).
 *
 * Every record is `{ itemId, stack: 1 }` — one debris chunk per piece, the source's shape — and
 * the Chunk-3 resolver hands them to `createDebrisItem`. Deterministic under a seeded rng
 * (`createRandomFromSeeds`), so the M4 suite pins the tables exactly.
 *
 * @param {object} monster a monster carrying a `dropTable` (archetypes pin one; a bare Monster
 *   has none and answers an empty list)
 * @param {{ NextDouble: Function, Next: Function, NextMin: Function }} rng the injected random
 *   (the monster's own `game1Random` shape — the ported `System.Random` stand-in)
 * @returns {Array<{ itemId: string, stack: number }>} the shed drops, in table order
 */
export function rollMonsterDrops(monster, rng) {
  const table = monster.dropTable;
  if (!Array.isArray(table)) return [];
  const drops = [];
  for (const entry of table) {
    if (rng.NextDouble() >= entry.chance) continue; // the miss roll — no shed
    const count = rng.NextMin(entry.min, entry.max + 1); // [min, max], NextMin is max-exclusive
    for (let i = 0; i < count; i++) {
      const itemId = entry.oreKinds ? entry.oreKinds[rng.Next(entry.oreKinds.length)] : entry.itemId;
      drops.push({ itemId, stack: 1 });
    }
  }
  return drops;
}

/**
 * Milestone 9: the danger band (in tiles) inside which each archetype shows its threat telegraph
 * — a visual proximity cue for the shell's `monsters` system and `paintMonsterArt`. The numbers
 * are demo choices (Q-165): roughly each archetype's strike reach plus a small margin.
 * @type {Readonly<Record<string, number>>}
 */
export const TELEGRAPH_RANGE_TILES = Object.freeze({
  blightCrawler: 1.8,
  wispLure: 2.9, // the lure's lungeRangeTiles (2.5) + 0.4
  hollowed: 3.0, // the standoff radius
  deepDweller: 2.2,
  wailer: 4.0, // Q-172: the midnight stalker's wail warning band
  // M19 (Q-197): the scarecrow mimic's lunge band (lungeRangeTiles 2.0 + 0.4) — only once revealed;
  // the shell suppresses the telegraph while the disguise is still up so it cannot give it away.
  scarecrowMimic: 2.4,
  slime: 1.6,
});

/**
 * The threat telegraph strength (0..1) at a farmer distance: 1 at contact, easing down to 0.5 at
 * the edge of the archetype's danger band, and 0 outside it (the painter draws the warning when
 * the value is >= 0.5). Pure; the shell's `monsters` system tags each live monster with this.
 * @param {string} archetype @param {number} distanceTiles farmer distance in tiles
 * @returns {number} 0..1
 */
export function telegraphFor(archetype, distanceTiles) {
  const range = TELEGRAPH_RANGE_TILES[archetype] ?? TELEGRAPH_RANGE_TILES.slime;
  if (!Number.isFinite(distanceTiles)) return 0;
  if (distanceTiles > range) return 0;
  return Math.max(0.5, 1 - Math.max(0, distanceTiles) / (range * 2));
}