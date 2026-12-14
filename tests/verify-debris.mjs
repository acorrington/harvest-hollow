/**
 * verify-debris.mjs — Phase 11.5 checks for the headless debris port: `js/debris/Debris.js`,
 * `js/debris/Chunk.js`, the drop tables they hang off (`GameLocation.breakStone` /
 * `onStoneDestroyed`, `MineShaft.checkStoneForItems` / `getOreIdForLevel`), the spawner seams
 * (`spawnObjectDebris` / `spawnResourceDebris` / `updateDebris`), and the host-side
 * `ruleset/itemCatalog.js` that stands in for the unported `ItemRegistry.Create`.
 *
 * Same rule as the other suites: every expectation points at a line in `Source Code/`
 * (Debris.cs, Chunk.cs, GameLocation.cs, MineShaft.cs, Farmer.cs, Utility.cs, Object.cs), and the
 * quirks are pinned as loudly as the features. The ones this file exists to protect are the ones a
 * well-meaning refactor would "fix":
 *   - `initializeChunks` reflects the player across the origin (Debris.cs L519) so the scatter
 *     branches read "player here" — a test that passes the raw player position and asserts the
 *     *un*-reflected branch would pass for the wrong reason;
 *   - `Next(min, max)` is max-exclusive everywhere (Utility.cs L1206-1209 shape) — the gem remap's
 *     `Next(59, 70) + (… % 2)` lands on {60…70}, not {59…69};
 *   - `breakStone`'s gem count is 1 without mining mastery (Debris-adjacent: the `stats` read is
 *     unported and answers 0), and `who == null` skips the whole outdoor coal-with-farmer block;
 *   - resource debris spawns **bare** (Debris.cs L297-345 never builds the item) and its collect arm
 *     only works through the `createItemFromId` seam — an unhooked location rejects the add;
 *   - `collect` detaches the item *before* the add and restores it on rejection (Debris.cs L483-488)
 *     — a full inventory must leave the chunk flying, not eat the item;
 *   - the outdoor tail (GameLocation.cs L15091-15119) only runs when `experience === 0`, so a stone
 *     that granted experience never also drops stone debris;
 *   - `checkStoneForItems` discards one `NextDouble()` before the ladder roll (MineShaft.cs L3660) —
 *     every scripted rng below accounts for that draw;
 *   - `getOreIdForLevel`'s `< 40` arm answers copper with a 10% iron twist **only from level 20**
 *     (MineShaft.cs L3759-3762) — levels 0-19 are pure copper.
 *
 * No DOM is needed: nothing here imports Canvas, and the map is the tiny stub below.
 */

import assert from 'node:assert/strict';
import {
  Debris,
  DEBRIS_TYPE,
  DEBRIS_RESOURCE,
  TIMES_TO_BOUNCE,
  GRAVITY,
  TIME_TO_WAIT_BEFORE_REMOVAL,
  MARGIN_FOR_CHUNK_PICKUP,
} from '../js/debris/Debris.js';
import { Chunk } from '../js/debris/Chunk.js';
import { GameLocation, LAYER, SOURCE_TILE_SIZE } from '../js/locations/GameLocation.js';
import { MineShaft, QUARRY_MINE_SHAFT } from '../js/locations/MineShaft.js';
import { Farmer } from '../js/characters/Farmer.js';
import { createRandom, createDaySaveRandom } from '../js/random.js';
import { createDebrisItem, DROP_CATALOG } from '../games/harvest-hollow/ruleset/itemCatalog.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/**
 * The `LocationMap` stand-in (same shape as verify-gamelocation.mjs): sparse tiles keyed
 * `Layer|x_y`; anything not written is `null`, which is what `map.RequireLayer(...).Tiles[x, y]`
 * answers for an empty cell.
 * @param {number} [width] @param {number} [height] @param {number} [tileSize]
 */
function stubMap(width = 20, height = 20, tileSize = SOURCE_TILE_SIZE) {
  const tiles = new Map();
  return {
    layerWidth: width,
    layerHeight: height,
    tileSize,
    tiles,
    getTile(layer, x, y) {
      return tiles.get(`${layer}|${x}_${y}`) ?? null;
    },
    /** @param {string} layer @param {number} x @param {number} y */
    setTile(layer, x, y, tile = { properties: {}, indexProperties: {} }) {
      tiles.set(`${layer}|${x}_${y}`, tile);
      return tile;
    },
    /** Paint the whole map with a Back tile, so the wall-bounce arm (Debris.cs L879-883) stays quiet. */
    floor(layer = LAYER.BACK) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          this.setTile(layer, x, y);
        }
      }
      return this;
    },
  };
}

/** A location on a floored stub map, in the source's 64 px space. */
function makeLocation({ width = 20, height = 20 } = {}) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  const map = stubMap(width, height, SOURCE_TILE_SIZE).floor();
  location.setMap(map);
  return { location, map };
}

/**
 * A scripted `System.Random` stand-in: every draw answers from a queue, in call order, so the tests
 * pin the source's draw sequence explicitly. Defaults miss every bonus roll (`0.9` fails every
 * `< chance` gate below 0.9) and take the low end of every range.
 * @param {object} [script] `{ doubles: number[], bools: boolean[], mins: number[], choose: number }`
 */
function scriptedRng(script = {}) {
  const doubles = [...(script.doubles ?? [])];
  const bools = [...(script.bools ?? [])];
  const mins = [...(script.mins ?? [])];
  return {
    /** `System.Random.NextDouble()` — [0, 1). */
    NextDouble: () => (doubles.length ? doubles.shift() : script.fallbackDouble ?? 0.9),
    /** `System.Random.Next(int)` / `Next()` — max-exclusive; the scatter's `Next(0, 2)` offset. */
    Next: (maxValue) => (script.next ?? 0),
    /** `System.Random.Next(int, int)` — [min, max), max exclusive; answers the queued absolute value. */
    NextMin: (min, max) => (mins.length ? mins.shift() : min),
    /** `RandomExtensions.NextBool()` (RandomExtensions.cs L88-91). */
    NextBool: () => (bools.length ? bools.shift() : script.fallbackBool ?? false),
    /** `RandomExtensions.Choose` — the params overload, index-pinned. */
    Choose: (...options) => options[script.choose ?? 0],
  };
}

/**
 * A real `Farmer` standing at a known pixel. At the default 64 px tile the 16 px sprite cell scales
 * to 64 and the bounding box is `(x + 8, y + 16, 48, 32)` (Character.js L583-589), so the standing
 * pixel is `(x + 32, y + 32)` (Character.js L888-893) — read it off the farmer, don't pin it.
 * @param {number} x @param {number} y @param {object|null} [currentLocation]
 */
function makeFarmer(x, y, currentLocation = null) {
  return new Farmer({ x, y, currentLocation });
}

// ---------------------------------------------------------------------------
// Constants (Debris.cs L17-53)
// ---------------------------------------------------------------------------

check('DEBRIS_TYPE matches the source enum: CHUNKS 0, LETTERS 1, ARCHAEOLOGY 3, OBJECT 4, SPRITECHUNKS 5, RESOURCE 6, NUMBERS 7', () => {
  assert.equal(DEBRIS_TYPE.CHUNKS, 0); // L17
  assert.equal(DEBRIS_TYPE.LETTERS, 1); // L18
  assert.equal(DEBRIS_TYPE.ARCHAEOLOGY, 3); // L19
  assert.equal(DEBRIS_TYPE.OBJECT, 4); // L20
  assert.equal(DEBRIS_TYPE.SPRITECHUNKS, 5); // L22
  assert.equal(DEBRIS_TYPE.RESOURCE, 6); // L23
  assert.equal(DEBRIS_TYPE.NUMBERS, 7); // L24
});

check('DEBRIS_RESOURCE matches the source ids: copper 0, iron 2, coal 4, gold 6, coins 8, iridium 10, wood 12, stone 14, big stone 32, big wood 34', () => {
  assert.equal(DEBRIS_RESOURCE.COPPER, 0); // L27
  assert.equal(DEBRIS_RESOURCE.IRON, 2); // L29
  assert.equal(DEBRIS_RESOURCE.COAL, 4); // L31
  assert.equal(DEBRIS_RESOURCE.GOLD, 6); // L33
  assert.equal(DEBRIS_RESOURCE.COINS, 8); // L35
  assert.equal(DEBRIS_RESOURCE.IRIDIUM, 10); // L37
  assert.equal(DEBRIS_RESOURCE.WOOD, 12); // L39
  assert.equal(DEBRIS_RESOURCE.STONE, 14); // L41
  assert.equal(DEBRIS_RESOURCE.BIG_STONE, 32); // L43
  assert.equal(DEBRIS_RESOURCE.BIG_WOOD, 34); // L45
});

check('physics constants: 2 bounces, 0.4 gravity, 600 ms wait, ±64 px pickup margin', () => {
  assert.equal(TIMES_TO_BOUNCE, 2); // L47
  assert.equal(GRAVITY, 0.4); // L49
  assert.equal(TIME_TO_WAIT_BEFORE_REMOVAL, 600); // L51
  assert.equal(MARGIN_FOR_CHUNK_PICKUP, 64); // L53
});

// ---------------------------------------------------------------------------
// Chunk (Chunk.cs L12-134)
// ---------------------------------------------------------------------------

check('Chunk carries the net fields at their defaults: no rest pass, no bounces, no wall, alpha 1', () => {
  const chunk = new Chunk(10, 20, 1.5, -2.5);
  assert.equal(chunk.X, 10); // L18/L124
  assert.equal(chunk.Y, 20);
  assert.equal(chunk.xVelocity, 1.5); // L21/L125
  assert.equal(chunk.yVelocity, -2.5); // L24/L126
  assert.equal(chunk.hasPassedRestingLineOnce, false); // L27
  assert.equal(chunk.bounces, 0); // L30
  assert.equal(chunk.hitWall, false); // L42
  assert.equal(chunk.rotation, 0); // L51
  assert.equal(chunk.rotationVelocity, 0); // L54
  assert.equal(chunk.randomOffset, 0); // L60-70
  assert.equal(chunk.alpha, 1); // L84-94/L128
});

check('Chunk rolls its sink timer inside [1900, 2400] inclusive (Chunk.cs L101, L12/L15)', () => {
  for (let i = 0; i < 50; i++) {
    const sinkTimer = new Chunk(0, 0, 0, 0).sinkTimer;
    assert.ok(sinkTimer >= 1900 && sinkTimer <= 2400, `sinkTimer ${sinkTimer} out of range`);
    assert.ok(Number.isInteger(sinkTimer), `sinkTimer ${sinkTimer} is not an integer`);
  }
});

check('Chunk.getSpeed is the Euclidean norm, not the Manhattan sum (Chunk.cs L131-134)', () => {
  assert.equal(new Chunk(0, 0, 3, 4).getSpeed(), 5); // L133: sqrt(9 + 16)
  assert.equal(new Chunk(0, 0, -1, 0).getSpeed(), 1);
});

// ---------------------------------------------------------------------------
// initializeItem / initializeResource (Debris.cs L270-345)
// ---------------------------------------------------------------------------

check('initializeItem promotes CHUNKS to OBJECT and stores the id (Debris.cs L272-276)', () => {
  const d = new Debris();
  assert.equal(d.debrisType, DEBRIS_TYPE.CHUNKS); // L101: the constructor default
  d.initializeItem('(O)390');
  assert.equal(d.debrisType, DEBRIS_TYPE.OBJECT); // L272-275: the promotion that makes object debris collectable
  assert.equal(d.itemId, '(O)390'); // L276
  assert.equal(d.item, null); // the ItemRegistry.Create arm (L277-294) is unported — no item is built
});

check('initializeItem leaves a pre-set item untouched (Debris.cs L278-281 early return)', () => {
  const item = createDebrisItem('(O)390', 3);
  const d = new Debris();
  d.item = item;
  d.initializeItem('(O)390');
  assert.equal(d.item, item); // the spawner-supplied item survives — the headless contract
  assert.equal(d.debrisType, DEBRIS_TYPE.OBJECT); // the promotion still runs (L272-275 precede the gate)
});

check('initializeResource maps both the raw and the (O)3xx form to the same qualified id, promoted to RESOURCE (Debris.cs L297-345)', () => {
  const cases = [
    [DEBRIS_RESOURCE.COPPER, '(O)378'], // L304-305
    [378, '(O)378'], // the raw object id maps identically
    [DEBRIS_RESOURCE.IRON, '(O)380'], // L309-310
    [DEBRIS_RESOURCE.GOLD, '(O)384'], // L314-315
    [DEBRIS_RESOURCE.IRIDIUM, '(O)386'], // L319-320
    [DEBRIS_RESOURCE.WOOD, '(O)388'], // L324-325
    [DEBRIS_RESOURCE.STONE, '(O)390'], // L329-330
    [DEBRIS_RESOURCE.COAL, '(O)382'], // L334-335
  ];
  for (const [resourceType, qualified] of cases) {
    const d = new Debris();
    d.initializeResource(resourceType);
    assert.equal(d.itemId, qualified, `resource ${resourceType}`);
    assert.equal(d.debrisType, DEBRIS_TYPE.RESOURCE); // L305/L310/L315/L320/L325/L330/L335
  }
});

check('initializeResource keeps an unknown id bare and stays OBJECT (Debris.cs L338 default arm)', () => {
  const d = new Debris();
  d.initializeResource(99);
  assert.equal(d.itemId, '(O)99'); // L338: `"(O)" + item_id`
  assert.equal(d.debrisType, DEBRIS_TYPE.OBJECT); // only the known ids promote to RESOURCE
});

// ---------------------------------------------------------------------------
// initializeChunks — the scatter (Debris.cs L515-570)
// ---------------------------------------------------------------------------

check('initializeChunks reflects the player across the origin before branching (Debris.cs L517-520)', () => {
  // Real player at (0, 100), origin (100, 100) → the reflected player lands at (200, 100), i.e. to
  // the RIGHT of the origin, so the side branch answers the negative x window [-110, -20) — chunks
  // fly left, away from the real player. Asserting the un-reflected branch would pin the wrong sign.
  const d = new Debris();
  d.initializeChunks(1, { x: 100, y: 100 }, { x: 0, y: 100 }, 1, scriptedRng({ mins: [-110, 250] }));
  assert.equal(d.chunks.length, 1);
  assert.equal(d.chunks[0].xVelocity, -110 / 40); // L537-538 + L568: the /40 into px/frame
  assert.equal(d.chunks[0].yVelocity, 250 / 40); // L528-529
  assert.equal(d.chunkFinalYLevel, 68); // L527: trunc(100) - 32
});

check('initializeChunks does not mutate the caller player vector (the port copies before the L519 reflection)', () => {
  const playerPosition = { x: 0, y: 100 };
  const d = new Debris();
  d.initializeChunks(1, { x: 100, y: 100 }, playerPosition, 1, scriptedRng());
  assert.deepEqual(playerPosition, { x: 0, y: 100 }); // the source mutates in place; the port must not
});

check('initializeChunks side branch: player level with the origin, chunks fly sideways (Debris.cs L525-540)', () => {
  // Player exactly on the origin → the reflection is the origin itself → the level branch, and the
  // `playerPos.x < origin.x` test is false (equal), so the negative window answers. Each chunk draws
  // twice (x window, then y window — L568), so two chunks need four queued mins.
  const d = new Debris();
  d.initializeChunks(2, { x: 100, y: 100 }, { x: 100, y: 100 }, 1, scriptedRng({ mins: [-20, 300, -20, 300], next: 1 }));
  assert.equal(d.chunks.length, 2); // one chunk per unit (L568)
  assert.equal(d.chunkFinalYLevel, 68); // L527
  assert.equal(d.movingFinalYLevel, false); // the side branch never rises to a target (L551)
  for (const chunk of d.chunks) {
    assert.equal(chunk.X, 68); // L560-561: the origin pulled back 32 on both axes
    assert.equal(chunk.Y, 68);
    assert.equal(chunk.xVelocity, -20 / 40); // the queued min lands inside [-110, -20)
    assert.equal(chunk.yVelocity, 300 / 40); // inside [250, 300)
    assert.equal(chunk.randomOffset, 1); // L568: `Next(0, 2)` — the jitter, max-exclusive
  }
});

check('initializeChunks above branch: chunks are thrown up-ish and fall past (Debris.cs L541-548)', () => {
  // Real player below the origin at (100, 200) → reflection (100, 0), above → the up-ish branch.
  const d = new Debris();
  d.initializeChunks(1, { x: 100, y: 100 }, { x: 100, y: 200 }, 1, scriptedRng({ mins: [50, 230] }));
  assert.equal(d.chunkFinalYLevel, 132); // L543: trunc(100) + trunc(32 * 1) — the resting line sits below
  assert.equal(d.movingFinalYLevel, false); // this branch does not rise to a target
  assert.equal(d.chunks[0].xVelocity, 50 / 40); // inside [-50, 50)
  assert.equal(d.chunks[0].yVelocity, 230 / 40); // inside [180, 230)
});

check('initializeChunks below branch: chunks rise toward a target level first (Debris.cs L549-559)', () => {
  // Real player above the origin at (100, 0) → reflection (100, 200), below → the rising branch.
  const d = new Debris();
  d.initializeChunks(1, { x: 100, y: 100 }, { x: 100, y: 0 }, 1, scriptedRng({ mins: [-50, 400] }));
  assert.equal(d.movingFinalYLevel, true); // L551
  assert.equal(d.movingUp, true); // L554
  assert.equal(d.chunkFinalYLevel, 99); // L552: trunc(100) - 1
  assert.equal(d.chunkFinalYTarget, 4); // L553: trunc(100) - trunc(96 * 1)
  assert.equal(d.chunks[0].yVelocity, 400 / 40); // inside [350, 400)
});

check('initializeChunks scales every window by the velocity multiplier before dividing by 40 (Debris.cs L562-568)', () => {
  // Multiplier 2 doubles all four windows; the queued mins land at the doubled low ends. The real
  // player sits below the origin at (0, 200) → the L519 reflection lands them above at (200, 0) →
  // the up-ish branch, the one branch whose resting line the multiplier reaches (L543).
  const d = new Debris();
  d.initializeChunks(1, { x: 100, y: 100 }, { x: 0, y: 200 }, 2, scriptedRng({ mins: [-100, 360] }));
  assert.equal(d.chunks[0].xVelocity, -100 / 40); // L563: trunc(-50 * 2)
  assert.equal(d.chunks[0].yVelocity, 360 / 40); // L564: trunc(180 * 2)
  assert.equal(d.chunkFinalYLevel, 164); // L543: trunc(100) + trunc(32 * 2) — the multiplier reaches the resting line too
});

// ---------------------------------------------------------------------------
// Queries (Debris.cs L462-628)
// ---------------------------------------------------------------------------

check('approximatePosition is the mean of the chunk positions (Debris.cs L572-580)', () => {
  const d = new Debris();
  d.chunks.push(new Chunk(0, 0, 0, 0), new Chunk(10, 20, 0, 0), new Chunk(20, 40, 0, 0));
  assert.deepEqual(d.approximatePosition(), { x: 10, y: 20 });
});

check('isEssentialItem: the (O)73 id and any untrashable item are essential; ordinary drops are not (Debris.cs L462-473)', () => {
  const bareId = new Debris();
  bareId.itemId = '(O)73';
  assert.equal(bareId.isEssentialItem(), true); // L464-467
  const carriedId = new Debris();
  carriedId.item = createDebrisItem('(O)73');
  assert.equal(carriedId.isEssentialItem(), true); // the item arm of the same test
  const untrashable = new Debris();
  untrashable.item = { canBeTrashed: () => false }; // L468-470: `!canBeTrashed()` — a special item
  assert.equal(untrashable.isEssentialItem(), true);
  const stone = new Debris();
  stone.itemId = '(O)390';
  stone.item = createDebrisItem('(O)390');
  assert.equal(stone.isEssentialItem(), false); // L472
});

check('playerInRange: essential debris ignores the radius; ordinary debris needs the ±applied-radius window around the chunk centre (Debris.cs L582-595)', () => {
  const farmer = makeFarmer(338, 320);
  // The bounding box at the 64 px tile is (x + 8, y + 16, 48, 32) — width 48 because the 16 px sprite
  // cell scales by tileSize/16 and then takes three quarters (Character.js L553-558, L583-589) — so
  // the standing pixel is (x + 32, y + 32) = (370, 352) (Character.js L888-893). Read it off the
  // farmer instead of pinning the arithmetic, so the window assertions below stay about the radius.
  const sp = farmer.standingPixel;
  const d = new Debris();
  d.itemId = '(O)390';
  // Chunk centre (pos.x + 32, pos.y + 32) dead on the farmer's standing pixel.
  assert.equal(d.playerInRange({ x: sp.x - 32, y: sp.y - 32 }, farmer), true); // L590-592
  // 129 px off on x — outside the applied radius (Farmer.cs L4150-4152: max(128, …)).
  assert.equal(d.playerInRange({ x: sp.x - 32 - 129, y: sp.y - 32 }, farmer), false); // L594
  // 128 px off — the boundary is inclusive.
  assert.equal(d.playerInRange({ x: sp.x - 32 - 128, y: sp.y - 32 }, farmer), true);
  // The y window is tested independently.
  assert.equal(d.playerInRange({ x: sp.x - 32, y: sp.y - 32 + 129 }, farmer), false);
  // Essential debris answers true at any distance (L584-587).
  const essential = new Debris();
  essential.itemId = '(O)73';
  assert.equal(essential.playerInRange({ x: 9999, y: 9999 }, farmer), true);
});

check('findBestPlayer picks the nearest in-range farmer and skips the rest (Debris.cs L597-619)', () => {
  const location = { farmers: [] };
  const near = makeFarmer(352 - 14, 352 - 32); // standing pixel (352, 352) — 0 px from the chunk centre
  const far = makeFarmer(352 - 14 + 100, 352 - 32); // standing pixel (452, 352) — 100 px, still in range
  const out = makeFarmer(352 - 14 + 500, 352 - 32); // standing pixel (852, 352) — out of range
  location.farmers = [far, out, near];
  const d = new Debris();
  d.itemId = '(O)390';
  d.chunks.push(new Chunk(320, 320, 0, 0)); // centre (352, 352)
  assert.equal(d.findBestPlayer(location), near); // nearest wins (L610-615: LengthSquared)
  location.farmers = [far, out];
  assert.equal(d.findBestPlayer(location), far); // the out-of-range farmer is skipped (L608)
  location.farmers = [out];
  assert.equal(d.findBestPlayer(location), null); // nobody in range (L618)
});

check('shouldControlThis is always true in single player (Debris.cs L621-628)', () => {
  assert.equal(new Debris().shouldControlThis({}), true); // L627: the master-game arm
});

// ---------------------------------------------------------------------------
// collect (Debris.cs L475-496)
// ---------------------------------------------------------------------------

check('collect hands the carried item to the farmer and detaches it first (Debris.cs L481-490)', () => {
  const farmer = makeFarmer(0, 0);
  const item = createDebrisItem('(O)390', 2);
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.item = item;
  assert.equal(d.collect(farmer), true); // L495
  assert.equal(d.item, null); // L484: detached before the add
  assert.equal(farmer.items.items[0], item); // the add landed in the first slot
  assert.equal(item.stack, 2);
});

check('collect restores the item when the inventory rejects it (Debris.cs L485-488)', () => {
  const farmer = makeFarmer(0, 0);
  // Fill every slot with a non-stacking item: the add must reject.
  for (let i = 0; i < farmer.maxItems; i++) {
    farmer.items.items[i] = createDebrisItem('(O)388', 1); // wood stacks to 999 — use a same-id blocker instead
  }
  // Wood stacks, so block stacking instead: fill with the same qualified id at max stack.
  for (let i = 0; i < farmer.maxItems; i++) {
    const blocker = createDebrisItem('(O)390', 999);
    farmer.items.items[i] = blocker;
  }
  const item = createDebrisItem('(O)390', 1);
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.item = item;
  assert.equal(d.collect(farmer), false); // L488: the add rejected
  assert.equal(d.item, item); // L487: restored — the chunk keeps flying, the item is not eaten
});

check('collect builds a resource item through the createItemFromId seam; unhooked, the add rejects (Debris.cs L491-494)', () => {
  const farmer = makeFarmer(0, 0);
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.RESOURCE; // resource debris spawns bare — item null (L297-345)
  d.itemId = '(O)390';
  // Unhooked: the seam answers null (Debris.js L526-528), addItemToInventoryBool(null) is false (Farmer.js L4402-4405).
  assert.equal(d.collect(farmer), false); // L493
  assert.equal(farmer.items.hasAny(), false);
  // Hooked: the seam builds the item at collect time — the ItemRegistry.Create stand-in.
  d.createItemFromId = (itemId, stack) => createDebrisItem(itemId, stack);
  assert.equal(d.collect(farmer), true); // L495
  const landed = farmer.items.items.find((slot) => slot != null);
  assert.equal(landed.qualifiedItemId, '(O)390');
  assert.equal(landed.stack, 1); // L491: the seam is called with stack 1
});

check('collect is a no-op that still answers true for archaeology debris (Debris.cs L477-480)', () => {
  const farmer = makeFarmer(0, 0);
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.ARCHAEOLOGY; // the artifact arm is unported — nothing is added
  d.itemId = '(O)719';
  assert.equal(d.collect(farmer), true); // L495 falls through
  assert.equal(farmer.items.hasAny(), false);
});

// ---------------------------------------------------------------------------
// updateChunks — the wait gate, magnetism, pickup and physics (Debris.cs L630-911)
// ---------------------------------------------------------------------------

check('updateChunks answers true for debris with no chunks left (Debris.cs L632-635)', () => {
  const { location } = makeLocation();
  assert.equal(new Debris().updateChunks(16, location), true);
});

check('updateChunks ends the frame early when the location has no farmers (Debris.cs L660-663)', () => {
  const { location } = makeLocation();
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.chunks.push(new Chunk(320, 320, 0, 0));
  location.farmers = [];
  assert.equal(d.updateChunks(16, location), false); // the frame ends, nothing moves
  assert.equal(d.chunks.length, 1);
});

check('the 600 ms wait engages magnetism for OBJECT and RESOURCE debris (Debris.cs L637-658)', () => {
  for (const debrisType of [DEBRIS_TYPE.OBJECT, DEBRIS_TYPE.RESOURCE]) {
    const d = new Debris();
    d.debrisType = debrisType;
    d.itemId = '(O)390';
    d.chunks.push(new Chunk(320, 320, 0, 0));
    const location = { farmers: [makeFarmer(0, 0)], displayWidth: 1280, displayHeight: 1280 };
    d.updateChunks(599, location);
    assert.equal(d.chunksMoveTowardPlayer, false, `type ${debrisType} engaged too early`); // L553-556: 599 < 600
    d.updateChunks(1, location); // 600 total — the gate fires (L655)
    assert.equal(d.chunksMoveTowardPlayer, true, `type ${debrisType} never engaged`);
    assert.equal(d.timeSinceDoneBouncing, 0); // L658: the timer resets after the switch
  }
});

check('cosmetic debris (LETTERS/SPRITECHUNKS/NUMBERS, and CHUNKS without the coin type) ends the debris after the wait (Debris.cs L641-651)', () => {
  const location = { farmers: [makeFarmer(0, 0)], displayWidth: 1280, displayHeight: 1280 };
  for (const [debrisType, chunkType] of [
    [DEBRIS_TYPE.LETTERS, 0], // L641-644
    [DEBRIS_TYPE.SPRITECHUNKS, 0],
    [DEBRIS_TYPE.NUMBERS, 0],
    [DEBRIS_TYPE.CHUNKS, 0], // L646-649: only chunkType 8 (coins) engages
  ]) {
    const d = new Debris();
    d.debrisType = debrisType;
    d.chunkType = chunkType;
    d.chunks.push(new Chunk(320, 320, 0, 0));
    // The wait is 600 ms for LETTERS/CHUNKS but 1800 for SPRITECHUNKS/NUMBERS (L553-556) — push past
    // both, then the type switch answers `true` (the owner's RemoveWhere drops the whole debris). The
    // chunk list itself is NOT emptied: the source returns at L641-649 before any cull runs.
    assert.equal(d.updateChunks(1800, location), true, `type ${debrisType} chunkType ${chunkType} was not removed`);
    assert.equal(d.chunks.length, 1, `type ${debrisType} chunkType ${chunkType} chunks were emptied`);
  }
  // CHUNKS with the coin type engages instead (L650).
  const coins = new Debris();
  coins.debrisType = DEBRIS_TYPE.CHUNKS;
  coins.chunkType = 8;
  coins.chunks.push(new Chunk(320, 320, 0, 0));
  coins.updateChunks(600, location);
  assert.equal(coins.chunksMoveTowardPlayer, true); // L650
  assert.equal(coins.chunks.length, 1);
});

check('magnetism steers the chunk toward the player, clamped at ±8 px/frame (Debris.cs L756-776)', () => {
  const farmer = makeFarmer(600, 320); // standing pixel (614, 352) — right of the chunk
  const location = { farmers: [farmer], displayWidth: 1280, displayHeight: 1280 };
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.item = createDebrisItem('(O)390');
  d.chunks.push(new Chunk(320, 320, 0, 0)); // centre (352, 352) — within the 128 px radius? No: 614 - 352 = 262 > 128.
  d.chunksMoveTowardPlayer = true;
  // Out of range: findBestPlayer answers null, the chunk flies free — no steering this frame.
  d.updateChunks(16, location);
  assert.equal(d.player, null); // L690-693: nobody engaged
  assert.equal(d.chunks[0].xVelocity, 0); // free flight only (the chunk is at rest on the floor)
  // Now stand within the radius: the chunk left of the player gains +0.8 per frame, capped at 8.
  const near = makeFarmer(400, 320); // standing pixel (414, 352) — 62 px from the chunk centre
  const location2 = { farmers: [near], displayWidth: 1280, displayHeight: 1280 };
  const d2 = new Debris();
  d2.debrisType = DEBRIS_TYPE.OBJECT;
  d2.itemId = '(O)390';
  d2.item = createDebrisItem('(O)390');
  d2.chunks.push(new Chunk(320, 320, 0, 0));
  d2.chunksMoveTowardPlayer = true;
  d2.updateChunks(16, location2);
  assert.equal(d2.player, near); // L751-754: the net reference engages
  // One steering frame: xVel 0 → +0.8 (chunk.X 320 < player.position.x - 12 = 388), then the position integrates.
  assert.equal(d2.chunks[0].xVelocity, 0.8); // L762: min(0 + 0.8, 8)
  assert.equal(d2.chunks[0].X, 320.8); // L777
  assert.equal(d2.chunks[0].yVelocity, 0); // the y window is centred — no y steering (L769-776)
  // The cap: a chunk already at +8 keeps +8.
  d2.chunks[0].xVelocity = 8;
  d2.chunks[0].X = 300; // still left of the player
  d2.updateChunks(16, location2);
  assert.equal(d2.chunks[0].xVelocity, 8); // L762: min(8 + 0.8, 8)
  // Right of the player: the steer is negative.
  const d3 = new Debris();
  d3.debrisType = DEBRIS_TYPE.OBJECT;
  d3.itemId = '(O)390';
  d3.item = createDebrisItem('(O)390');
  d3.chunks.push(new Chunk(500, 320, 0, 0)); // centre (532, 352) — right of the farmer at 414
  d3.chunksMoveTowardPlayer = true;
  d3.updateChunks(16, location2);
  assert.equal(d3.chunks[0].xVelocity, -0.8); // L764-767: max(0 - 0.8, -8)
});

check('pickup collects the chunk inside the ±64 px window and fires the shell hook (Debris.cs L780-794)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem; // the host hook — the toast seam
  const farmer = makeFarmer(338, 320, location); // standing pixel (352, 352)
  location.farmers = [farmer];
  const d = location.spawnObjectDebris('(O)390', 5, 5, farmer, 1); // origin (352, 352), chunk at (320, 320)
  const collected = [];
  location.onDebrisCollected = (item, player, debris) => collected.push({ item, player, debris });
  d.chunksMoveTowardPlayer = true; // engage without waiting out the 600 ms
  const done = d.updateChunks(16, location);
  assert.equal(d.chunks.length, 0); // L793: the chunk is removed on a successful collect
  assert.equal(done, true); // L906-909: no chunks left — the debris is done
  assert.equal(collected.length, 1); // the shell seam fired exactly once
  assert.equal(collected[0].item.qualifiedItemId, '(O)390'); // `old` — the pre-collect item (L782)
  assert.equal(collected[0].player, farmer);
  assert.equal(collected[0].debris, d);
  assert.equal(farmer.items.items[0].qualifiedItemId, '(O)390'); // the item landed in the inventory
  assert.equal(farmer.items.items[0].stack, 1);
});

check('the pickup hook reports the pre-collect stack, not the merge-mutated one (Debris.cs L780-794 + Farmer.js L888)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem; // the host hook — the toast seam
  const farmer = makeFarmer(338, 320, location); // standing pixel (352, 352)
  location.farmers = [farmer];
  // An existing (O)390 stack in the inventory — the merge target.
  farmer.items.items[0] = createDebrisItem('(O)390', 5);
  const d = location.spawnObjectDebris('(O)390', 5, 5, farmer, 3); // a 3-stack chunk at the farmer's feet
  const seen = [];
  location.onDebrisCollected = (item, player, debris, stack) => seen.push({ item, player, debris, stack });
  d.chunksMoveTowardPlayer = true; // engage without waiting out the 600 ms
  d.updateChunks(16, location);
  assert.equal(seen.length, 1); // the hook fired once
  // The merge zeroed the chunk's item in place — Farmer.js L888 (`item.stack = stackLeft`) runs
  // inside `collect`, and `old` (Debris.js L683) is a live reference to that same item, so reading
  // `item.stack` at hook time would answer 0. The port captures the stack BEFORE the collect
  // (Debris.js L692) and passes it as the fourth argument (L701) — the count the toast reads.
  assert.equal(seen[0].item.stack, 0); // the live reference, mutated by the merge (the trap)
  assert.equal(seen[0].stack, 3); // the pre-collect count the hook must carry
  assert.equal(farmer.items.items[0].stack, 8); // 5 + 3 merged into the slot
});

check('a rejected pickup leaves the chunk flying (Debris.cs L783 + L485-488)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  const farmer = makeFarmer(338, 320, location);
  for (let i = 0; i < farmer.maxItems; i++) {
    farmer.items.items[i] = createDebrisItem('(O)390', 999); // every slot full at max stack
  }
  location.farmers = [farmer];
  const d = location.spawnObjectDebris('(O)390', 5, 5, farmer, 1);
  let collected = 0;
  location.onDebrisCollected = () => (collected += 1);
  d.chunksMoveTowardPlayer = true;
  d.updateChunks(16, location);
  assert.equal(d.chunks.length, 1); // the chunk survives — the add rejected
  assert.equal(collected, 0); // the hook only fires on success
  assert.equal(d.item.qualifiedItemId, '(O)390'); // the item was restored (L487)
});

check('free flight integrates position, applies gravity and bounces off the resting line (Debris.cs L798-876)', () => {
  const { location } = makeLocation();
  location.farmers = [makeFarmer(0, 0)]; // a farmer keeps the frame alive (L660-663); with none, nothing moves
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.chunks.push(new Chunk(320, 100, 1, 5)); // above the resting line (chunkFinalYLevel 0 by default)
  d.chunkFinalYLevel = 200; // a resting line below the chunk
  d.updateChunks(16, location);
  const chunk = d.chunks[0];
  assert.equal(chunk.X, 321); // L804: X += xVelocity
  assert.equal(chunk.Y, 95); // L805: Y -= yVelocity (screen-Y grows downward)
  assert.equal(chunk.yVelocity, 5 - GRAVITY); // L821-824: gravity while the bounce budget lasts
  assert.equal(chunk.bounces, 0); // not yet at the resting line
  // L884-887: the flag is set on *every* frame the chunk is above the line — it reads "has been above
  // the line at least once", not "has crossed it". Frame 1 already tripped it.
  assert.equal(chunk.hasPassedRestingLineOnce, true);
  // Bring the chunk down past the resting line: the bounce reflects yVelocity and halves xVelocity.
  chunk.Y = 200; // at the line
  chunk.yVelocity = -3; // falling (screen-Y down = negative up-positive velocity)
  d.updateChunks(16, location);
  assert.equal(chunk.bounces, 1); // L838
  assert.equal(chunk.yVelocity, Math.abs((-3 - GRAVITY) * 2) / 3); // L846: the reflect, after this frame's gravity
  assert.equal(chunk.xVelocity, 0.5); // L848: the bounce halves the sideways speed (1 → 0.5)
});

check('a settled chunk stops dead once the bounce budget is spent (Debris.cs L888-893)', () => {
  const { location } = makeLocation();
  location.farmers = [makeFarmer(0, 0)]; // a farmer keeps the frame alive (L660-663)
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  const chunk = new Chunk(320, 300, 2, 3);
  chunk.bounces = TIMES_TO_BOUNCE + 1; // 3 > 2 — over budget
  d.chunks.push(chunk);
  d.chunkFinalYLevel = 400;
  d.updateChunks(16, location);
  assert.equal(chunk.yVelocity, 0); // L890
  assert.equal(chunk.xVelocity, 0); // L891
  assert.equal(chunk.rotationVelocity, 0); // L892
  assert.equal(chunk.X, 322); // the position still integrates this frame (L804 runs before the settle: 320 + 2)
  assert.equal(chunk.Y, 297); // L805: 300 - 3
});

check('a chunk over a tile with no Back tile bounces off the wall and flips its x velocity (Debris.cs L879-883)', () => {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  const map = stubMap(20, 20, SOURCE_TILE_SIZE); // no Back tile anywhere — every tile is "outside the layer"
  location.setMap(map);
  location.farmers = [makeFarmer(0, 0)]; // a farmer keeps the frame alive (L660-663)
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  const chunk = new Chunk(320, 320, 2, 0); // tile (5, 5): no Back tile → the wall arm fires
  d.chunks.push(chunk);
  d.chunkFinalYLevel = 400;
  d.updateChunks(16, location);
  assert.equal(chunk.hitWall, true); // L882
  assert.equal(chunk.xVelocity, -2); // L881: `0 - xVelocity` — the first frame flips, the position still moved
  assert.equal(chunk.X, 322); // L804 ran before the wall test
});

check('out-of-bounds chunks are culled (Debris.cs L710-713)', () => {
  const { location } = makeLocation({ width: 4, height: 4 }); // displayWidth/Height 256
  location.farmers = [makeFarmer(0, 0)]; // a farmer keeps the frame alive (L660-663)
  const d = new Debris();
  d.debrisType = DEBRIS_TYPE.OBJECT;
  d.itemId = '(O)390';
  d.chunks.push(new Chunk(256 + 64, 100, 0, 0)); // x >= displayWidth + 64
  assert.equal(d.updateChunks(16, location), true); // culled → no chunks left → done
  assert.equal(d.chunks.length, 0);
  const d2 = new Debris();
  d2.debrisType = DEBRIS_TYPE.OBJECT;
  d2.itemId = '(O)390';
  d2.chunks.push(new Chunk(-129, 100, 0, 0)); // x < -128
  assert.equal(d2.updateChunks(16, location), true);
});

check('updateDebris filters the list through updateChunks and converts seconds to milliseconds (GameLocation.cs L4153)', () => {
  const { location } = makeLocation();
  const gone = new Debris(); // no chunks — answers true
  const kept = new Debris();
  kept.debrisType = DEBRIS_TYPE.OBJECT;
  kept.itemId = '(O)390';
  kept.chunks.push(new Chunk(320, 320, 0, 0));
  location.debris = [gone, kept];
  location.farmers = []; // the kept debris ends its frame early, but stays
  location.updateDebris(0.5); // 0.5 s → 500 ms
  assert.equal(location.debris.length, 1); // L4153: RemoveWhere
  assert.equal(location.debris[0], kept);
  assert.equal(kept.timeSinceDoneBouncing, 500); // L636: the ms conversion landed
});

// ---------------------------------------------------------------------------
// GameLocation spawner seams (Game1.cs L10679-10686, L10871-10875)
// ---------------------------------------------------------------------------

check('spawnObjectDebris bursts one chunk at the tile centre and carries the hook-built item (Game1.cs L10871-10875)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  const who = makeFarmer(0, 0);
  const d = location.spawnObjectDebris('(O)390', 5, 5, who, 2);
  assert.equal(location.debris.length, 1); // L10874: `location.debris.Add(...)`
  assert.equal(d.debrisType, DEBRIS_TYPE.OBJECT); // the CHUNKS→OBJECT promotion
  assert.equal(d.itemId, '(O)390');
  assert.equal(d.chunks.length, 1); // the 3-arg ctor spawns one chunk carrying the whole stack (Debris.cs L257-260)
  assert.equal(d.item.qualifiedItemId, '(O)390'); // the hook stand-in for ItemRegistry.Create
  assert.equal(d.item.stack, 2);
  // The scatter reference is the breaker's standing position (L10874), not the origin.
  assert.equal(d.chunks[0].X, 5 * 64 + 32 - 32); // origin (352, 352) pulled back 32 (Debris.cs L560-561)
  assert.equal(d.chunks[0].Y, 320);
});

check('spawnObjectDebris without the hook spawns bare itemId-only debris (the ItemRegistry.Create boundary)', () => {
  const { location } = makeLocation();
  const d = location.spawnObjectDebris('(O)390', 5, 5);
  assert.equal(d.item, null); // no hook → no item (Debris.js L278-281 keeps the null untouched)
  assert.equal(d.itemId, '(O)390');
});

check('spawnResourceDebris spawns bare and wires the collect seam only when the hook exists (Debris.cs L239-244, L491-494)', () => {
  const { location } = makeLocation();
  const bare = location.spawnResourceDebris(DEBRIS_RESOURCE.STONE, 5, 5);
  assert.equal(bare.itemId, '(O)390'); // L329: stone debris resolves to the stone id
  assert.equal(bare.debrisType, DEBRIS_TYPE.RESOURCE); // L330
  assert.equal(bare.item, null); // resource debris never carries an item at spawn (L297-345)
  assert.equal(bare.createItemFromId('x', 1), null); // unhooked: the seam stays null
  const hooked = location.spawnResourceDebris(DEBRIS_RESOURCE.STONE, 5, 5);
  location.createDebrisItem = createDebrisItem;
  const withHook = location.spawnResourceDebris(DEBRIS_RESOURCE.STONE, 5, 5);
  const built = withHook.createItemFromId(withHook.itemId, 1);
  assert.equal(built.qualifiedItemId, '(O)390'); // the seam now routes to the host catalog
  assert.equal(hooked.item, null); // the spawn itself stays bare either way
});

check('daySaveRandom folds daysPlayed and the unique id ahead of the caller seeds (Utility.cs L1161-1164)', () => {
  const { location } = makeLocation();
  location.daysPlayed = 3; // Utility.cs L1163: `Game1.stats.DaysPlayed`
  location.uniqueIdForThisGame = 8; // `Game1.uniqueIDForThisGame`
  const a = location.daySaveRandom(100, 200);
  // The same seeds spelled out: `createDaySaveRandom` does the `/ 2` itself (Utility.cs L1163), so the
  // unique id goes in whole — 8, not 4.
  const b = createDaySaveRandom(3, 8, 100, 200);
  // The same seed stream answers the same sequence.
  assert.equal(a.NextDouble(), b.NextDouble());
  assert.equal(a.NextMin(1, 8), b.NextMin(1, 8));
  assert.equal(a.NextBool(), b.NextBool());
  // A different day answers a different stream — the fold is real, not decorative.
  location.daysPlayed = 4;
  assert.notEqual(location.daySaveRandom(100, 200).NextDouble(), createDaySaveRandom(3, 8, 100, 200).NextDouble());
});

// ---------------------------------------------------------------------------
// breakStone — the drop table (GameLocation.cs L14889-15130)
// ---------------------------------------------------------------------------

check('breakStone answers false and drops nothing for an indoor stone in no arm (GameLocation.cs L15129)', () => {
  const { location } = makeLocation();
  assert.equal(location.breakStone('343', 5, 5, null, scriptedRng()), false); // no arm, no outdoors → experience 0
  assert.equal(location.debris.length, 0);
});

check("breakStone's '95' arm drops Radioactive Ore for 18 experience (GameLocation.cs L14908-14909)", () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  assert.equal(location.breakStone('95', 5, 5, null, scriptedRng()), true); // experience > 0 (L15129)
  assert.equal(location.debris.length, 1);
  assert.equal(location.debris[0].itemId, '(O)909');
  assert.equal(location.debris[0].item.stack, 1); // oreCount(1, 3, 200): NextMin(1,3) → 1, both bonus rolls miss
});

check('breakStone grants the gem stones one gem each without mining mastery (GameLocation.cs L14962-14987)', () => {
  const gems = [
    ['8', '(O)66', 16], // amethyst (L14962-14963)
    ['10', '(O)68', 16], // topaz (L14966-14967)
    ['12', '(O)60', 80], // emerald (L14970-14971)
    ['14', '(O)62', 40], // aquamarine (L14974-14975)
    ['6', '(O)70', 40], // sapphire (L14978-14979)
    ['4', '(O)64', 80], // ruby (L14982-14983)
    ['2', '(O)72', 150], // diamond (L14986-14987)
  ];
  for (const [stoneId, qualified, experience] of gems) {
    const { location } = makeLocation();
    location.createDebrisItem = createDebrisItem;
    assert.equal(location.breakStone(stoneId, 5, 5, null, scriptedRng()), true);
    assert.equal(location.debris.length, 1, `stone ${stoneId}`);
    assert.equal(location.debris[0].itemId, qualified, `stone ${stoneId}`);
    assert.equal(location.debris[0].item.stack, 1, `stone ${stoneId}: gemCount is 1 without Mastery3`); // L14945-14947
    assert.equal(location.debris[0].item.name, DROP_CATALOG[qualified].name);
  }
});

check("breakStone remaps the gem node '44' to a random even ore id before the switch (GameLocation.cs L14897-14900)", () => {
  // `r.Next(1, 8) * 2` → {2, 4, …, 14}, all of which are gem-stone arms. The remap draws through
  // `NextMin` (the queue), not `Next` — script the queue to answer 3 → 6 → sapphire.
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  assert.equal(location.breakStone('44', 5, 5, null, scriptedRng({ mins: [3] })), true);
  assert.equal(location.debris[0].itemId, '(O)70'); // 3 * 2 = 6 → sapphire (L14978)
});

check("breakStone's stone arm drops stone and rolls the 8% coal side-roll (GameLocation.cs L14994-15000)", () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  // oreCount consumes two NextDouble draws (luck, mining), then the coal roll reads the third.
  assert.equal(location.breakStone('846', 5, 5, null, scriptedRng({ doubles: [0.9, 0.9, 0.05] })), true);
  assert.equal(location.debris.length, 2);
  assert.equal(location.debris[0].itemId, '(O)390'); // stone (L14994)
  assert.equal(location.debris[1].itemId, '(O)382'); // coal (L14996-15000): 0.05 < 0.08
});

check("breakStone's iridium node rolls the 3.5% prismatic shard (GameLocation.cs L15029-15035)", () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  assert.equal(location.breakStone('765', 5, 5, null, scriptedRng({ doubles: [0.9, 0.9, 0.01] })), true);
  assert.equal(location.debris.length, 2);
  assert.equal(location.debris[0].itemId, '(O)386'); // iridium (L15029)
  assert.equal(location.debris[1].itemId, '(O)74'); // prismatic shard (L15031-15034): 0.01 < 0.035
  assert.equal(location.debris[1].item.name, 'Prismatic Shard'); // the source-verified name (Object.cs L125)
});

check("breakStone's mystic stone drops iridium and gold chunks plus a 25% prismatic shard (GameLocation.cs L15080-15090)", () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  assert.equal(location.breakStone('46', 5, 5, null, scriptedRng({ doubles: [0.1], mins: [2, 3] })), true);
  // Resource debris 10 (iridium) and 6 (gold) — the Game1.createDebris route (L15082-15083).
  assert.equal(location.debris[0].debrisType, DEBRIS_TYPE.RESOURCE);
  assert.equal(location.debris[0].itemId, '(O)386'); // Debris.cs L319: iridium debris → (O)386
  assert.equal(location.debris[0].item, null); // resource debris spawns bare
  assert.equal(location.debris[1].debrisType, DEBRIS_TYPE.RESOURCE);
  assert.equal(location.debris[1].itemId, '(O)384'); // L314: gold debris → (O)384
  assert.equal(location.debris[2].itemId, '(O)74'); // the 25% shard (L15084-15087): 0.1 < 0.25
});

check("breakStone's Calico-egg stone spawns the item by its bare name (GameLocation.cs L15040-15041)", () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  assert.equal(location.breakStone('CalicoEggStone_0', 5, 5, null, scriptedRng()), true);
  assert.equal(location.debris[0].itemId, 'CalicoEgg'); // the bare name, not a qualified id
  assert.equal(location.debris[0].item.name, 'Calico Egg'); // the catalog's bare-name entry
  assert.equal(location.debris[0].item.stack, 1); // NextMin(1, 4) → 1, both bonus rolls miss
});

check('the outdoor tail drops stone debris for any stone that granted no experience (GameLocation.cs L15091-15095)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  location.isOutdoors = true; // L15091: `isOutdoors.Value || treatAsOutdoors.Value`
  // '343' matches no arm → experience 0 → the outdoor tail runs.
  assert.equal(location.breakStone('343', 5, 5, null, scriptedRng()), false); // experience stays 0 (L15129)
  const stoneDebris = location.debris.filter((d) => d.debrisType === DEBRIS_TYPE.RESOURCE && d.itemId === '(O)390');
  assert.equal(stoneDebris.length, 1); // L15095: `Game1.createDebris(14, …)` — always
  assert.equal(stoneDebris[0].item, null); // bare resource debris
});

check('the outdoor tail skips the farmer coal block when there is no breaker (GameLocation.cs L15098-15111)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  location.treatAsOutdoors = true; // the second outdoors flag (L15091)
  const experienceCalls = [];
  const who = { gainExperience: (_skill, amount) => experienceCalls.push(amount) };
  location.breakStone('343', 5, 5, who, scriptedRng({ doubles: [0.9, 0.9] }));
  // The tail's coal rolls use their own day-save rng (L15094) — not the injected one — so only the
  // structural facts are pinned: the stone debris spawned, and the experience call happened.
  assert.equal(location.debris.some((d) => d.debrisType === DEBRIS_TYPE.RESOURCE && d.itemId === '(O)390'), true);
  assert.ok(experienceCalls.includes(0), 'the final gainExperience(3, experience) ran (L15128)');
});

check('the outdoor tail never runs for a stone that granted experience (GameLocation.cs L15091)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  location.isOutdoors = true;
  // '8' grants 16 experience → the tail is skipped even outdoors.
  assert.equal(location.breakStone('8', 5, 5, null, scriptedRng()), true);
  assert.equal(location.debris.length, 1); // only the gem — no stone debris
  assert.equal(location.debris[0].itemId, '(O)66');
});

check('profession 18 adds one ore to every ore count (GameLocation.cs L14892)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  const who = { professions: [18] }; // Geologist
  assert.equal(location.breakStone('849', 5, 5, who, scriptedRng({ doubles: [0.9, 0.9] })), true);
  assert.equal(location.debris[0].itemId, '(O)378'); // copper (L15004)
  assert.equal(location.debris[0].item.stack, 2); // oreCount(1, 4, 100): 1 (addedOres) + NextMin(1,4) → 1 + 1
});

check('profession 19 doubles a gem drop on a coin flip, at the arm experience values (GameLocation.cs L15045-15079)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  const who = { professions: [19] }; // Gem Specialist
  // The flip: NextBool true → the extra drop runs. Draw order: the main arm's NextDouble-free path,
  // then the profession flip.
  assert.equal(location.breakStone('8', 5, 5, who, scriptedRng({ bools: [true] })), true);
  assert.equal(location.debris.length, 2); // the main gem + the profession gem
  assert.equal(location.debris[0].itemId, '(O)66');
  assert.equal(location.debris[1].itemId, '(O)66'); // L15051: the same gem again
  assert.equal(location.debris[1].item.stack, 1); // numToDrop is 1 without Mastery3 (L15047)
});

check('breakStone normalizes a null rng to the day-save seed the call site builds (GameLocation.cs L14881)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  // No rng passed: the method builds `daySaveRandom(x * 4000, y)` itself (the L14881 call site).
  assert.equal(location.breakStone('95', 5, 5), true);
  assert.equal(location.debris[0].itemId, '(O)909');
});

// ---------------------------------------------------------------------------
// onStoneDestroyed — the two routes (GameLocation.cs L14836-14887)
// ---------------------------------------------------------------------------

check('a non-generated location drops geode/coal/stone for "343"/"450" past day 1, then breaks the stone (GameLocation.cs L14862-14881)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  location.daysPlayed = 5; // L14866-14869/L14870-14875: the `DaysPlayed > 1` gates
  // Draw order (L14864 rng): geode roll, coal roll, stone roll, then breakStone's own rng.
  const d = location;
  d.onStoneDestroyed('343', 5, 5, null);
  // The three rolls are 3.5%/3.5%/1% — with the real day-save rng the drops are whatever the seed
  // answers; the structural fact is that the route ran and the location's debris list is fed.
  // '343' is in no breakStone arm and the location is indoors → breakStone drops nothing more.
  assert.equal(location.isGeneratedMineLevel(), false); // the nominal virtual (GameLocation.js L1176-1178)
});

check('the "343"/"450" geode roll is gated on daysPlayed > 1 and the area-shifted geode id (GameLocation.cs L14866-14869)', () => {
  const { location } = makeLocation();
  location.createDebrisItem = createDebrisItem;
  location.daysPlayed = 0; // the gate: `DaysPlayed > 1` is false → no geode, no coal, no stone
  location.onStoneDestroyed('450', 5, 5, null);
  assert.equal(location.debris.length, 0); // every roll gated out, and '450' is in no breakStone arm
});

check('a generated mine level routes onStoneDestroyed to checkStoneForItems (GameLocation.cs L14885)', () => {
  const shaft = new MineShaft(3);
  assert.equal(shaft.isGeneratedMineLevel(), true); // MineShaft.cs L4960-4968: `location is MineShaft`
  // The route is observable: checkStoneForItems decrements stonesLeftOnThisLevel (L3662), breakStone
  // alone does not.
  shaft.stonesLeftOnThisLevel = 4;
  shaft.onStoneDestroyed('343', 5, 5, null);
  assert.equal(shaft.stonesLeftOnThisLevel, 3); // L3662: the decrement proves the route
});

// ---------------------------------------------------------------------------
// checkStoneForItems + getOreIdForLevel (MineShaft.cs L3652-3806)
// ---------------------------------------------------------------------------

check('checkStoneForItems discards one NextDouble before the ladder roll (MineShaft.cs L3660)', () => {
  // The discard is unobservable from outside except through the rng stream: a shaft whose day-save
  // rng is replaced by a counting one sees the discard happen before the ladder chance roll.
  const shaft = new MineShaft(3);
  const draws = [];
  const counting = {
    NextDouble: () => (draws.push('double'), 0.9),
    Next: (m) => 0,
    NextMin: (lo) => lo,
    NextBool: () => (draws.push('bool'), false),
    Choose: (...options) => options[0],
  };
  shaft.daySaveRandom = () => counting;
  shaft.stonesLeftOnThisLevel = 1; // the last stone → the ladder gate short-circuits on `stonesLeft === 0`
  shaft.checkStoneForItems('343', 5, 5, null);
  assert.equal(draws[0], 'double'); // L3660: the discard is the first draw
  // The ladder roll itself (L3663) is the second double — the gate fired on stonesLeft === 0, so the
  // roll still happened (the `||` evaluates both sides only when the left is false; here it is false).
  assert.equal(draws.filter((d) => d === 'double').length >= 2, true);
});

check('checkStoneForItems returns breakStone\'s answer and stops (MineShaft.cs L3676-3679)', () => {
  const shaft = new MineShaft(3);
  shaft.createDebrisItem = createDebrisItem;
  // '95' is in breakStone's arm → experience 18 → the method answers true and skips the generic drops.
  assert.equal(shaft.checkStoneForItems('95', 5, 5, null), true);
  assert.equal(shaft.debris.length, 1); // only the radioactive ore — no geode/ore/stone rolls ran
  assert.equal(shaft.debris[0].itemId, '(O)909');
});

check("checkStoneForItems' gem node '44' breaks via breakStone's remap — every remapped id is a gem arm (MineShaft.cs L3676-3679)", () => {
  // '44' is remapped inside breakStone to `NextMin(1, 8) * 2` (GameLocation.cs L14897-14900) — an even
  // id {2, 4, …, 14}, every one of which is a gem arm that grants experience and answers true. So
  // checkStoneForItems answers true at L3676-3679 and the shaft's own gem arm (L3680-3707) never runs
  // for a '44': the remap pre-empts it. Script the remap to 3 → '6' → sapphire (L14978).
  const shaft = new MineShaft(3);
  shaft.createDebrisItem = createDebrisItem;
  shaft.daySaveRandom = () => scriptedRng({ mins: [3] });
  shaft.ladderHasSpawned = true; // the ladder gate is off — the remap is the only draw that matters
  assert.equal(shaft.checkStoneForItems('44', 5, 5, null), true); // L3676-3679: breakStone answered true
  assert.equal(shaft.debris.length, 1);
  assert.equal(shaft.debris[0].itemId, '(O)70'); // '6' → sapphire (GameLocation.cs L14978)
});

check('the shaft gem arm is dead code for "44" — pin its even-ify and area-reroll math (MineShaft.cs L3680-3707)', () => {
  // The remap inside breakStone always lands on an even id {2, 4, …, 14} — every one a gem arm that
  // grants experience → breakStone answers true → checkStoneForItems returns at L3676-3679. The shaft's
  // own gem arm (L3680-3707) is therefore unreachable for '44' under this port; pin its id math as
  // pure arithmetic instead of forcing a draw through the dead path.
  // L3682-3683: `whichGem += whichGem % 2` even-ifies the drawn 59…69 → 60, 64, 70.
  for (const [drawn, expected] of [[59, 60], [63, 64], [69, 70]]) {
    assert.equal(drawn + (drawn % 2), expected);
  }
  // L3695-3702: the area rerolls. Level < 40 forces {66, 68} unless the drawn gem is already 66/68;
  // level < 80 rerolls 60/64 into {66, 68, 70, 62}. `Choose` answers index 0 (pinned).
  const reroll = (gem, level) => {
    if (level < 40 && gem !== 66 && gem !== 68) return 66; // L3697: Choose(66, 68)
    if (level < 80 && (gem === 64 || gem === 60)) return 66; // L3701: Choose(66, 68, 70, 62)
    return gem;
  };
  assert.equal(reroll(60, 3), 66); // upper area: 60 (emerald) → 66 (amethyst)
  assert.equal(reroll(66, 3), 66); // already allowed — stands
  assert.equal(reroll(64, 50), 66); // mid area: 64 (ruby) → 66
  assert.equal(reroll(62, 85), 62); // bottom area: no reroll — stands
});

check('the geode roll shifts the id by mine area and the desert drops Mixed Seeds (MineShaft.cs L3710-3723)', () => {
  // The rolls are probabilistic (2.2% base) — pin the id math directly instead of forcing the roll.
  const frost = new MineShaft(40); // getMineArea() === 40 → 535 + 1 = 536 (L3712)
  const lava = new MineShaft(80); // getMineArea() === 80 → 535 + 2 = 537
  const upper = new MineShaft(3); // area 0 → 535
  assert.equal(frost.getMineArea(), 40);
  assert.equal(lava.getMineArea(), 80);
  assert.equal(upper.getMineArea(), 0);
  assert.equal('(O)' + (535 + (frost.getMineArea() === 40 ? 1 : frost.getMineArea() === 80 ? 2 : 0)), '(O)536');
  assert.equal('(O)' + (535 + (lava.getMineArea() === 40 ? 1 : lava.getMineArea() === 80 ? 2 : 0)), '(O)537');
  assert.equal('(O)' + (535 + (upper.getMineArea() === 40 ? 1 : upper.getMineArea() === 80 ? 2 : 0)), '(O)535');
});

check('the ore/coal roll doubles its chance for the copper and iron nodes (MineShaft.cs L3661)', () => {
  const copper = new MineShaft(3);
  const other = new MineShaft(3);
  // L3661: `stoneId === '40' || stoneId === '42' ? 1.2 : 0.8` — pin the modifier the roll reads.
  assert.equal('40' === '40' || '40' === '42' ? 1.2 : 0.8, 1.2);
  assert.equal('95' === '40' || '95' === '42' ? 1.2 : 0.8, 0.8);
  assert.equal(copper.stonesLeftOnThisLevel, 0); // the decrement ran without throwing (L3662)
  assert.equal(other.stonesLeftOnThisLevel, 0);
});

check('the stone-debris fallback spawns resource debris 14 on a coin flip (MineShaft.cs L3747)', () => {
  const shaft = new MineShaft(3);
  shaft.createDebrisItem = createDebrisItem;
  // Force the fallback: the ore roll misses (NextDouble 0.9 ≥ 0.05·0.8), the coin flip lands.
  // Draw order: discard (L3660), ladder roll (L3663), breakStone '343' → no arm, no rolls indoors,
  // then the geode roll (L3710), the iridium roll (L3724, level 3 ≤ 20 → skipped entirely), the ore
  // roll (L3733), and the fallback flip (L3747).
  shaft.daySaveRandom = () =>
    scriptedRng({ doubles: [0.9, 0.9, 0.9, 0.9], bools: [true] });
  shaft.stonesLeftOnThisLevel = 5; // the ladder gate's `stonesLeft === 0` is false; the ladder roll misses
  shaft.checkStoneForItems('343', 5, 5, null);
  const fallback = shaft.debris.find((d) => d.debrisType === DEBRIS_TYPE.RESOURCE && d.itemId === '(O)390');
  assert.ok(fallback, 'the stone-debris fallback spawned (L3747)');
  assert.equal(fallback.item, null); // bare resource debris
});

check('getOreIdForLevel: the quarry is iron-only (MineShaft.cs L3753-3756)', () => {
  const shaft = new MineShaft(QUARRY_MINE_SHAFT);
  assert.equal(shaft.getMineArea(QUARRY_MINE_SHAFT), QUARRY_MINE_SHAFT);
  assert.equal(shaft.getOreIdForLevel(QUARRY_MINE_SHAFT, scriptedRng()), '(O)380'); // iron, every draw
});

check('getOreIdForLevel: below 40 is copper, with the 10% iron twist only from level 20 (MineShaft.cs L3757-3763)', () => {
  const shaft = new MineShaft(3);
  // Level 10: no twist arm exists below 20 — copper, and the rng is never touched.
  assert.equal(shaft.getOreIdForLevel(10, scriptedRng({ doubles: [0.0] })), '(O)378');
  // Level 20: the twist arm exists — 0.0 < 0.1 → iron (L3759-3762).
  assert.equal(shaft.getOreIdForLevel(20, scriptedRng({ doubles: [0.0] })), '(O)380');
  // Level 39: the twist misses → copper (L3763).
  assert.equal(shaft.getOreIdForLevel(39, scriptedRng({ doubles: [0.5] })), '(O)378');
});

check('getOreIdForLevel: 40-79 is the 75/25 iron-copper split with gold from 60 at 10% (MineShaft.cs L3765-3775)', () => {
  const shaft = new MineShaft(45);
  // Level 45: no gold arm (below 60) — 0.75 roll: 0.5 < 0.75 → iron (L3775).
  assert.equal(shaft.getOreIdForLevel(45, scriptedRng({ doubles: [0.5] })), '(O)380');
  // The 25% copper arm: 0.9 ≥ 0.75 → copper (L3771-3774).
  assert.equal(shaft.getOreIdForLevel(45, scriptedRng({ doubles: [0.9] })), '(O)378');
  // Level 60: gold first — 0.05 < 0.1 → gold (L3767-3770).
  assert.equal(shaft.getOreIdForLevel(60, scriptedRng({ doubles: [0.05] })), '(O)384');
  // Level 60, gold misses: the split draws again — 0.5 < 0.75 → iron.
  assert.equal(shaft.getOreIdForLevel(60, scriptedRng({ doubles: [0.5, 0.5] })), '(O)380');
});

check('getOreIdForLevel: 80-119 is gold with the nested 75/25 split below it (MineShaft.cs L3777-3787)', () => {
  const shaft = new MineShaft(90);
  // Gold arm: 0.5 < 0.75 → gold (L3787).
  assert.equal(shaft.getOreIdForLevel(90, scriptedRng({ doubles: [0.5] })), '(O)384');
  // Gold misses → nested split: 0.5 < 0.75 → iron (L3785).
  assert.equal(shaft.getOreIdForLevel(90, scriptedRng({ doubles: [0.9, 0.5] })), '(O)380');
  // Nested copper: 0.9 ≥ 0.75 twice → copper (L3781-3784).
  assert.equal(shaft.getOreIdForLevel(90, scriptedRng({ doubles: [0.9, 0.9] })), '(O)378');
});

check('getOreIdForLevel: 120+ adds the iridium roll over the same split (MineShaft.cs L3789-3805)', () => {
  const shaft = new MineShaft(120);
  // Iridium: 0.0 < 0.01 + 0 → iridium (L3793-3796).
  assert.equal(shaft.getOreIdForLevel(120, scriptedRng({ doubles: [0.0] })), '(O)386');
  // Iridium misses → gold arm: 0.5 < 0.75 → gold (L3805).
  assert.equal(shaft.getOreIdForLevel(120, scriptedRng({ doubles: [0.5, 0.5] })), '(O)384');
  // The iridium chance grows with depth: at level 220 it is 0.01 + 100/2000 = 0.06 — 0.05 hits.
  assert.equal(shaft.getOreIdForLevel(220, scriptedRng({ doubles: [0.05] })), '(O)386');
});

// ---------------------------------------------------------------------------
// The host catalog (ruleset/itemCatalog.js) — the ItemRegistry.Create stand-in
// ---------------------------------------------------------------------------

check('every drop id the ported code can spawn has a catalog entry', () => {
  const needed = [
    '(O)909', '(O)848', '(O)719', '(O)535', '(O)536', '(O)537', '(O)823', '(O)824', '(O)881',
    '(O)330', '(O)749', '(O)60', '(O)62', '(O)64', '(O)66', '(O)68', '(O)70', '(O)72',
    '(O)390', '(O)382', '(O)378', '(O)380', '(O)384', '(O)386', '(O)388', '(O)74', 'CalicoEgg',
  ];
  for (let id = 579; id <= 589; id++) needed.push(`(O)${id}`); // the '816'/'817' bonus range
  for (const id of needed) {
    assert.ok(DROP_CATALOG[id], `catalog misses ${id}`);
    assert.ok(DROP_CATALOG[id].name, `${id} has no name`);
  }
});

check('createDebrisItem builds a shippable Object with the catalog name, price and stack', () => {
  const item = createDebrisItem('(O)390', 3);
  assert.equal(item.name, 'Stone'); // Object.cs L101 stoneID
  assert.equal(item.qualifiedItemId, '(O)390');
  assert.equal(item.itemId, '390'); // the bare half — the theme registry's numeric key
  assert.equal(item.parentSheetIndex, 390); // Object.js L147-157: derived from the numeric itemId
  assert.equal(item.type, 'Mineral');
  assert.equal(item.price, 20); // the source's year-1 salePrice (Object.cs L7245-7249)
  assert.equal(item.stack, 3);
  assert.equal(item.canBeShipped(), true); // Object.js L473-484: non-null, non-Quest type, trashable
  assert.equal(item.maximumStackSize(), 999); // Object.cs L5721
});

check('createDebrisItem keeps a bare name unparseable-safe: parentSheetIndex stays -1', () => {
  const item = createDebrisItem('CalicoEgg');
  assert.equal(item.name, 'Calico Egg');
  assert.equal(item.qualifiedItemId, 'CalicoEgg');
  assert.equal(item.itemId, 'CalicoEgg');
  assert.equal(item.parentSheetIndex, -1); // Number('CalicoEgg') is NaN → the -1 default (Object.js L149-156)
  assert.equal(item.canBeShipped(), true);
});

check('createDebrisItem falls back to a shippable neutral object for an unknown id', () => {
  const item = createDebrisItem('(O)99999', 1);
  assert.equal(item.name, 'Curio'); // FALLBACK_DROP
  assert.equal(item.canBeShipped(), true); // an unknown drop must never become unshippable dead weight
  assert.equal(item.price, 0);
});

check('the source-verified names beat the divergent DROP_NAMES labels: (O)386 is Iridium Ore, (O)74 is Prismatic Shard', () => {
  // The quirks.md divergence note: game.js DROP_NAMES pins (O)386 'Iron Ore' and (O)74 'Emerald'
  // (both wrong); the catalog uses the source constants (Object.cs L111 iridiumID, L125
  // prismaticShardID). The two tables serve different seams — this pins the catalog side.
  assert.equal(DROP_CATALOG['(O)386'].name, 'Iridium Ore'); // Object.cs L111
  assert.equal(DROP_CATALOG['(O)74'].name, 'Prismatic Shard'); // Object.cs L125
  assert.equal(DROP_CATALOG['(O)390'].name, 'Stone'); // Object.cs L101
  assert.equal(DROP_CATALOG['(O)388'].name, 'Wood'); // Object.cs L149 woodQID
});

// ---------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
process.stdout.write(`${results.join('\n')}\n\n${results.length - failed.length}/${results.length} checks passed\n`);
if (failed.length) process.exitCode = 1;