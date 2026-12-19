/**
 * mineMonsterBands.js — Milestone-4 Chunk 4: the floor-band ore and monster generation for the
 * demo's Mine floors 1-15.
 *
 * The source generates mine content per level from `mineRandom` inside `populateLevel`
 * (`MineShaft.cs` L1321-1666), and the demo's port keeps only the GreenSlime arm
 * (Phase 13, Q-133). M4 replaces that arm with **floor bands** — the spec's three ore/monster
 * envelopes:
 *
 *   - **F1-5**: Copper / Coal / Stone, 2-3 Blight-Crawlers;
 *   - **F6-10**: Iron / Copper / Coal, 2-4 Blight-Crawler & Deep-Dweller;
 *   - **F11-15**: Gold / Iron, 3-5 Deep-Dweller & Wisp-Lure.
 *
 * The bands are demo content (pinned in `docs/quirks.md` — Q-155, alongside Q-147): the weights below are
 * the demo's own, chosen and pinned here — the source has no band table, and `getOreIdForLevel`
 * answers copper-only below level 40, so the bands **reassign the template stones' item ids at
 * placement time** rather than relying on the generic ore roll. Every template stone is still a
 * one-hit `Stone` (mineLayouts.js); the id is the sprite/drop hook `breakStone` reads
 * (`751 -> (O)378`, `290 -> (O)380`, `764 -> (O)384`, `BasicCoalNode0 -> (O)382` fire before any
 * generic table).
 *
 * --------------------------------------------------------------------------- the draw order
 * Everything is deterministic under the shaft's seeded `mineRandom` (`createRandom(0)`,
 * MineShaft.js L207, Q-112), and the factory runs the band draws BEFORE `populateLevel` consumes
 * the same stream (ruleset/index.js `createMineShaft`):
 *
 *   1. {@link assignBandOreIds} — one weighted `Next(totalWeight)` per template stone, in
 *      compiled-stone order (row-major, the compiler's own scan);
 *   2. {@link rollBandMonsterPlan} — one `NextMin(min, max + 1)` count draw, then one full
 *      Fisher-Yates shuffle of the candidate tiles (`rng.Next(i + 1)` per swap), then one
 *      weighted kind draw per monster, in plan order;
 *   3. {@link placeBandMonsters} — **no draws**: the constructors consume nothing
 *      (Monster.js L141-244 is pure assignment) and `tryToAddMonster` draws nothing either.
 *
 * The candidate scan mirrors `populateLevel`'s iteration (x outer / y inner, L1513-1515) and its
 * two gates: {@link MineShaft#isTileClearForMineObjects} (which excludes the ladder/elevator
 * tiles, occupancies, non-'Stone' Back tiles and every placed stone object) and
 * `getDistanceFromStart > 5` — no monster lands on or beside a ladder landing (M4 consult risk).
 *
 * --------------------------------------------------------------------------- the finale
 * Floor 15 is **not** a band floor: it is the fixed Finale Chamber
 * (`FINALE_CHAMBER_F15` in the host's mineLayouts.js), and {@link rollBandMonsterPlan} answers
 * {@link FINALE_MONSTER_PLAN} verbatim with **zero draws** — two Deep-Dwellers stand inside the
 * Beacon #3 safe radius (they may; only the Hollowed is safe-zone-repelled) and the Hollowed
 * stands just outside it near the brazier. `MINE_FINAL_LEVEL` mirrors the host template's
 * `FINALE_MINE_LEVEL`; the invariant suite pins the two equal, and the module never imports from
 * `games/` (the layer rule).
 *
 * @module monsters/mineMonsterBands
 */

import { BlightCrawler } from '../characters/BlightCrawler.js';
import { WispLure } from '../characters/WispLure.js';
import { Hollowed } from '../characters/Hollowed.js';
import { DeepDweller } from '../characters/DeepDweller.js';

/**
 * The demo's final mine floor. Mirrors `FINALE_MINE_LEVEL` in
 * `games/harvest-hollow/ruleset/mineLayouts.js` — the host template file owns the chamber, this
 * module owns the plan; the test suite pins the two constants equal. Never import from `games/`.
 * @type {number}
 */
export const MINE_FINAL_LEVEL = 15;

/**
 * The kind -> class table. The plan carries kind **strings** (pure data, frozen), and the class
 * resolves only at placement time — the same duck-tag seam `monsterData.js` pins and
 * `monsterAI.js` dispatches on (`ARCHETYPE_TICKS`), never an `instanceof` branch.
 * @type {Readonly<Record<string, Function>>}
 */
const ARCHETYPE_CLASSES = Object.freeze({
  blightCrawler: BlightCrawler,
  wispLure: WispLure,
  hollowed: Hollowed,
  deepDweller: DeepDweller,
});

/**
 * One band's ore envelope: the weighted item ids the band assigns its template stones. The ids
 * are the source's own ore ids (`getAppropriateOre`, MineShaft.cs L1735/L1763/L1772) plus the
 * two plain-stone ids (GameLocation.cs L17241/L17247) and the coal node hook
 * (`BasicCoalNode0`, the deterministic id `breakStone` reads for `(O)382` — M4 Chunk 4 decision (b),
 * Q-157, pinned in the test suite). Weights are the demo's own and frozen with the table.
 * @typedef {object} BandOre
 * @property {string} itemId the stone object's item id hook
 * @property {number} weight the draw's weight for this entry
 * @property {string} label the band-table label (test vocabulary)
 */

/**
 * One band's monster envelope. `min`/`max` are the inclusive count range; `kinds` are the
 * weighted archetype draws.
 * @typedef {object} BandMonsters
 * @property {number} min @property {number} max inclusive
 * @property {ReadonlyArray<{ kind: string, weight: number }>} kinds
 */

/**
 * @typedef {object} MineBand
 * @property {number} minLevel @property {number} maxLevel inclusive floor range
 * @property {ReadonlyArray<BandOre>} ores
 * @property {BandMonsters} monsters
 */

/**
 * The three bands, frozen. F15 belongs to the third band for **ore** (its decorative stones take
 * the deep table) but not for monsters — the finale plan overrides there.
 * @type {ReadonlyArray<MineBand>}
 */
export const MINE_BANDS = Object.freeze([
  Object.freeze({
    minLevel: 1,
    maxLevel: 5,
    ores: Object.freeze([
      Object.freeze({ itemId: '751', weight: 30, label: 'copper' }),
      Object.freeze({ itemId: 'BasicCoalNode0', weight: 20, label: 'coal' }),
      Object.freeze({ itemId: '343', weight: 25, label: 'stone' }),
      Object.freeze({ itemId: '450', weight: 25, label: 'stone' }),
    ]),
    monsters: Object.freeze({
      min: 2,
      max: 3,
      kinds: Object.freeze([Object.freeze({ kind: 'blightCrawler', weight: 1 })]),
    }),
  }),
  Object.freeze({
    minLevel: 6,
    maxLevel: 10,
    ores: Object.freeze([
      Object.freeze({ itemId: '290', weight: 25, label: 'iron' }),
      Object.freeze({ itemId: '751', weight: 25, label: 'copper' }),
      Object.freeze({ itemId: 'BasicCoalNode0', weight: 15, label: 'coal' }),
      Object.freeze({ itemId: '343', weight: 20, label: 'stone' }),
      Object.freeze({ itemId: '450', weight: 15, label: 'stone' }),
    ]),
    monsters: Object.freeze({
      min: 2,
      max: 4,
      kinds: Object.freeze([
        Object.freeze({ kind: 'blightCrawler', weight: 50 }),
        Object.freeze({ kind: 'deepDweller', weight: 50 }),
      ]),
    }),
  }),
  Object.freeze({
    minLevel: 11,
    maxLevel: MINE_FINAL_LEVEL,
    ores: Object.freeze([
      Object.freeze({ itemId: '764', weight: 25, label: 'gold' }),
      Object.freeze({ itemId: '290', weight: 30, label: 'iron' }),
      Object.freeze({ itemId: '343', weight: 25, label: 'stone' }),
      Object.freeze({ itemId: '450', weight: 20, label: 'stone' }),
    ]),
    monsters: Object.freeze({
      min: 3,
      max: 5,
      kinds: Object.freeze([
        Object.freeze({ kind: 'deepDweller', weight: 60 }),
        Object.freeze({ kind: 'wispLure', weight: 40 }),
      ]),
    }),
  }),
]);

/**
 * The Floor-15 finale plan — fixed, no draws. Positions verified against the compiled chamber:
 * row 6 is clear floor, the stones sit on rows 3/5/7/9, and the Beacon #3 brazier is the
 * compiled `elevatorLightSpot` at (14, 6) with radius 7.5. The two Deep-Dwellers at (10, 6) and
 * (16, 6) stand at distance 4 and 2 from the brazier — **inside** the safe radius, which the
 * Deep-Dweller does not mind (only the Hollowed is safe-zone-repelled); the Hollowed stands at
 * (5, 6), distance 9 — **outside** the radius, guarding the brazier's outer edge. All three are
 * more than 5 tiles from the ladder landing at (19, 11) (distances 10.3 / 5.83 / 14.9).
 * @type {ReadonlyArray<{ kind: string, x: number, y: number }>}
 */
export const FINALE_MONSTER_PLAN = Object.freeze([
  Object.freeze({ kind: 'deepDweller', x: 10, y: 6 }),
  Object.freeze({ kind: 'deepDweller', x: 16, y: 6 }),
  Object.freeze({ kind: 'hollowed', x: 5, y: 6 }),
]);

/**
 * One planned monster: a kind string and the tile it lands on. The plan is pure data — the
 * classes resolve in {@link placeBandMonsters}.
 * @typedef {object} MonsterPlanEntry
 * @property {string} kind one of the {@link ARCHETYPE_CLASSES} keys
 * @property {number} x @property {number} y the tile (top-left, `setTilePosition`'s contract)
 */

/**
 * Picks the band a level belongs to. Levels outside 1-15 clamp to the nearest band (the host
 * clamps shaft falls to {@link MINE_FINAL_LEVEL}, so nothing past 15 is reachable in M4; a
 * level below 1 — a test rig — reads the first band).
 * @param {number} level the mine level
 * @returns {MineBand}
 */
export function bandForLevel(level) {
  for (const band of MINE_BANDS) {
    if (level >= band.minLevel && level <= band.maxLevel) return band;
  }
  return level < MINE_BANDS[0].minLevel ? MINE_BANDS[0] : MINE_BANDS[MINE_BANDS.length - 1];
}

/**
 * Milestone 9: the mine's three difficulty tiers — tier 1 is floors 1-5 (copper), tier 2 is 6-10
 * (iron), tier 3 is 11-14 (gold); floor 15 is the fixed Finale Chamber and has no tier (null), as
 * does any out-of-range level. Pure band helper for balance tests and the telegraph tuning.
 * @param {number} level the mine level
 * @returns {1|2|3|null}
 */
export function mineTierOf(level) {
  if (!Number.isInteger(level)) return null;
  if (level >= 1 && level <= 5) return 1;
  if (level >= 6 && level <= 10) return 2;
  if (level >= 11 && level <= 14) return 3;
  return null;
}

/**
 * Reassigns every compiled template stone's item id from the level's band — one weighted
 * `Next(totalWeight)` per stone, in compiled order. Mutates `compiled.stones` in place BEFORE
 * the factory's `placeTemplateStones` reads the ids (ruleset/index.js `createMineShaft`).
 *
 * The draw count is exactly the stone count (the compiled template knows it), so the pass is
 * deterministic under the shaft's seeded `mineRandom` and leaves the stream positioned for the
 * band monster plan and `populateLevel` to consume next.
 *
 * @param {object} shaft the MineShaft — read for `mineLevel` (the band) and `mineRandom` (the draws)
 * @param {object} compiled the compiled template — `stones[].itemId` is rewritten in place
 * @returns {number} the number of stones reassigned
 */
export function assignBandOreIds(shaft, compiled) {
  const band = bandForLevel(shaft.mineLevel);
  const totalWeight = band.ores.reduce((sum, ore) => sum + ore.weight, 0);
  for (const stone of compiled.stones) {
    let roll = shaft.mineRandom.Next(totalWeight); // [0, total) — the weighted table walk
    let chosen = band.ores[band.ores.length - 1];
    for (const ore of band.ores) {
      if (roll < ore.weight) {
        chosen = ore;
        break;
      }
      roll -= ore.weight;
    }
    stone.itemId = chosen.itemId;
  }
  return compiled.stones.length;
}

/**
 * Scans the level's candidate tiles for band monsters: clear for mine objects AND more than
 * 5 tiles from the start (the ladder-down / elevator tile). Row-major (x outer, y inner), the
 * same iteration `populateLevel` runs (MineShaft.js L1513-1515), so the candidate order is
 * stable and the shuffle below is reproducible.
 * @param {object} shaft the MineShaft — read for `map.layerWidth/layerHeight`, the clear-tile
 *   gates and the start distance
 * @returns {Array<{ x: number, y: number }>} the candidates, in scan order
 */
function scanCandidateTiles(shaft) {
  const candidates = [];
  const layerWidth = shaft.map?.layerWidth ?? 0;
  const layerHeight = shaft.map?.layerHeight ?? 0;
  for (let x = 0; x < layerWidth; x++) {
    for (let y = 0; y < layerHeight; y++) {
      if (!shaft.isTileClearForMineObjects(x, y)) continue;
      if (shaft.getDistanceFromStart(x, y) <= 5) continue; // M4 consult risk: never a ladder landing
      candidates.push({ x, y });
    }
  }
  return candidates;
}

/**
 * Rolls the level's monster plan. The finale floor answers {@link FINALE_MONSTER_PLAN} verbatim
 * with **zero draws**; every other floor draws, in the pinned order:
 *
 *   1. the count — `NextMin(min, max + 1)` (the inclusive-range idiom, as every M4 drop roll);
 *   2. the tile shuffle — one full Fisher-Yates over the candidates, `rng.Next(i + 1)` per swap;
 *   3. the kinds — one weighted `Next(totalKindWeight)` per monster, in plan order.
 *
 * A candidate list shorter than the count clamps the count to the list (defensive — the demo's
 * templates never run short: every band asks for at most 5 and every floor has dozens of
 * clear tiles past the start gate).
 *
 * @param {object} shaft the MineShaft — read for `mineLevel`, `mineRandom` and the scan
 * @returns {ReadonlyArray<MonsterPlanEntry>} the plan, empty when the finale has no candidates
 *   to speak of (it never does — the plan is fixed and its tiles are pre-verified)
 */
export function rollBandMonsterPlan(shaft) {
  if (shaft.mineLevel === MINE_FINAL_LEVEL) return FINALE_MONSTER_PLAN;

  const band = bandForLevel(shaft.mineLevel);
  const rng = shaft.mineRandom;
  let count = rng.NextMin(band.monsters.min, band.monsters.max + 1); // inclusive [min, max]

  const candidates = scanCandidateTiles(shaft);
  if (candidates.length === 0) return Object.freeze([]);
  if (count > candidates.length) count = candidates.length;

  // Fisher-Yates, high end down — one `Next(i + 1)` per swap, the ported rng's 1-arg shape.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = rng.Next(i + 1); // [0, i]
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  const kinds = band.monsters.kinds;
  const totalWeight = kinds.reduce((sum, kind) => sum + kind.weight, 0);
  /** @type {Array<MonsterPlanEntry>} */
  const plan = [];
  for (let i = 0; i < count; i++) {
    let roll = rng.Next(totalWeight);
    let kind = kinds[kinds.length - 1];
    for (const entry of kinds) {
      if (roll < entry.weight) {
        kind = entry;
        break;
      }
      roll -= entry.weight;
    }
    plan.push(Object.freeze({ kind: kind.kind, x: candidates[i].x, y: candidates[i].y }));
  }
  return Object.freeze(plan);
}

/**
 * Places a rolled plan: constructs each archetype with the shaft's seeded `mineRandom`
 * (`game1Random` — the combat miss rolls and the AI's later draws share the level's stream) and
 * `mineMonster: true`, then `tryToAddMonster` — which re-checks the clear/occupied gates at
 * placement time, so a tile that changed between roll and placement (it cannot, on the factory's
 * order, but the check is the ported one) simply fails that entry. **No draws**: the constructors
 * consume nothing (Monster.js L141-244) and `tryToAddMonster` draws nothing (MineShaft.js
 * L1465-1473).
 *
 * @param {object} shaft the MineShaft — `characters` receives the placed monsters
 * @param {ReadonlyArray<MonsterPlanEntry>} plan a {@link rollBandMonsterPlan} result
 * @returns {Array<{ monster: object, placed: boolean }>} one record per plan entry, in plan order
 */
export function placeBandMonsters(shaft, plan) {
  /** @type {Array<{ monster: object, placed: boolean }>} */
  const records = [];
  for (const entry of plan) {
    const Ctor = ARCHETYPE_CLASSES[entry.kind];
    if (!Ctor) throw new Error(`placeBandMonsters: unknown archetype kind "${entry.kind}"`);
    const monster = new Ctor({ game1Random: shaft.mineRandom, mineMonster: true });
    const placed = shaft.tryToAddMonster(monster, entry.x, entry.y);
    // `setTilePosition` (inside `tryToAddMonster`) writes the sprite origin without refreshing the
    // lazily-cached `tilePoint`/`standingPixel` — the old GreenSlime path never hit this because its
    // ctor received the tile position and refreshed at construction. The same refresh the AI tick
    // ends with (`monsterAI.js` `tickMonsters`) keeps a freshly placed monster's cache honest for
    // headless readers; the first in-game tick would refresh it anyway.
    if (placed) monster._refreshCache();
    records.push({ monster, placed });
  }
  return records;
}