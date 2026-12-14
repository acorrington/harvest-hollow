/**
 * verify-gamelocation.mjs — Phase 4 checks for `js/locations/GameLocation.js`.
 *
 * Same rule as the other suites: every expectation points at a line in
 * `Source Code/StardewValley/GameLocation.cs`, and the quirks are pinned as loudly as the features. The
 * ones this file exists to protect are the ones a well-meaning refactor would "fix":
 *   - out of bounds is NOT a collision (L2502-2513);
 *   - `character == null` IS a collision (L2514-2517);
 *   - `Passable` on the Back layer blocks, while `Passable` on the Buildings layer lets you through
 *     (L2780-2803 vs L2807-2850);
 *   - `_TestCornersTiles` order, its dedupe set, and its "don't re-test the tiles I am already on" skip
 *     (L2389-2420).
 *
 * No DOM is needed: `GameLocation.js` imports nothing, and the map is the tiny stub below.
 */

import assert from 'node:assert/strict';
import {
  GameLocation,
  COLLISION_MASK,
  LAYER,
  SOURCE_TILE_SIZE,
  rectIntersects,
  tileKey,
} from '../js/locations/GameLocation.js';
import { Farmer } from '../js/characters/Farmer.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/** A box in the shape the source's `Rectangle` uses: right and bottom are exclusive. */
const box = (x, y, width = 12, height = 8) => ({ x, y, width, height });

/**
 * The `LocationMap` stand-in: tiles are sparse, keyed `Layer|x_y`. Anything not written is `null`, which
 * is what `map.RequireLayer(...).Tiles[x, y]` returns for an empty cell.
 * @param {number} [width] @param {number} [height] @param {number} [tileSize]
 */
function stubMap(width = 20, height = 20, tileSize = SOURCE_TILE_SIZE) {
  const tiles = new Map();
  const map = {
    layerWidth: width,
    layerHeight: height,
    tileSize,
    tiles,
    getTile(layer, x, y) {
      return tiles.get(`${layer}|${x}_${y}`) ?? null;
    },
    /** @param {string} layer @param {number} x @param {number} y @param {TileLike} [tile] */
    setTile(layer, x, y, tile = { properties: {}, indexProperties: {} }) {
      tiles.set(`${layer}|${x}_${y}`, tile);
      return tile;
    },
    /** Convenience for the quirk tests: a Back tile flagged impassable, as the shipped maps do. */
    block(x, y) {
      return this.setTile(LAYER.BACK, x, y, { properties: { Passable: 'true' }, indexProperties: {} });
    },
  };
  return map;
}

/** A location on a stub map, in the source's 64 px space unless a test says otherwise. */
function makeLocation({ tileSize = SOURCE_TILE_SIZE, width = 20, height = 20 } = {}) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  location.tileSize = tileSize;
  const map = stubMap(width, height, tileSize);
  location.setMap(map);
  return { location, map };
}

/**
 * Something standing in the location that is not a farmer: no polled input, so
 * `isFarmerCharacter` says false, exactly as the source's `character as Farmer` does for an NPC.
 */
function makeCharacter(options = {}) {
  return {
    Name: 'NPC',
    speed: 2,
    addedSpeed: 0,
    // Deliberately parked on tile 0,0: the tile tests probe a box on tile 1,1, and if the character's
    // own box were on that tile too the current-corner skip (L2546-2554) would swallow the probe and
    // every layer test below would pass for the wrong reason.
    position: { x: 0, y: 0 },
    getBoundingBox() {
      return box(this.position.x, this.position.y, 12, 8);
    },
    update() {},
    ...options,
  };
}

/** A farmer-shaped character: `pollInput` is the marker `GameLocation` duck-types on. */
function makeFarmerLike(options = {}) {
  return { ...makeCharacter(options), isFarmer: true, pollInput() {} };
}

// ---------------------------------------------------------------------------
// _TestCornersWorld — L2368-2387
// ---------------------------------------------------------------------------

check('_testCornersWorld visits pixel corners in the source order: TR, BR, TL, BL', () => {
  const { location } = makeLocation();
  const seen = [];
  const hit = location._testCornersWorld(10, 20, 30, 40, (x, y) => {
    seen.push(`${x},${y}`);
    return false;
  });
  assert.equal(hit, false);
  assert.deepEqual(seen, ['40,10', '40,20', '30,10', '30,20']);
});

check('_testCornersWorld stops at the first true corner', () => {
  const { location } = makeLocation();
  const seen = [];
  const hit = location._testCornersWorld(0, 64, 0, 64, (x, y) => {
    seen.push(`${x},${y}`);
    return x === 64 && y === 64;
  });
  assert.equal(hit, true);
  assert.deepEqual(seen, ['64,0', '64,64']);
});

check('_testCornersWorld does not dedupe, so a degenerate box tests the same point four times', () => {
  const { location } = makeLocation();
  let count = 0;
  location._testCornersWorld(5, 5, 5, 5, () => (count += 1, false));
  assert.equal(count, 4);
});

// ---------------------------------------------------------------------------
// _TestCornersTiles — L2389-2420
// ---------------------------------------------------------------------------

const t = (x, y) => ({ x, y });

/** Calls `_testCornersTiles` with all six "current" corners omitted, as L2679 does. */
function probeAll(location, corners, action, bigger = false) {
  return location._testCornersTiles(
    corners.tr,
    corners.tl,
    corners.br,
    corners.bl,
    corners.tm,
    corners.bm,
    null,
    null,
    null,
    null,
    null,
    null,
    bigger,
    action,
  );
}

const CORNERS_00 = {
  tr: t(1, 0),
  tl: t(0, 0),
  br: t(1, 1),
  bl: t(0, 1),
  tm: t(0, 0),
  bm: t(0, 1),
};

check('_TestCornersTiles order is TR, TL, BL, BR — bottom-left before bottom-right (L2392-2407)', () => {
  const { location } = makeLocation();
  const seen = [];
  probeAll(location, CORNERS_00, (tile) => (seen.push(`${tile.x},${tile.y}`), false));
  assert.deepEqual(seen, ['1,0', '0,0', '0,1', '1,1']);
});

check('_TestCornersTiles only probes the mid-edges when the box is wider than a tile (L2408-2418)', () => {
  const { location } = makeLocation();
  const seen = [];
  probeAll(location, CORNERS_00, (tile) => (seen.push(`${tile.x},${tile.y}`), false), false);
  assert.equal(seen.length, 4);
  const wide = [];
  const bigCorners = { ...CORNERS_00, tm: t(2, 0), bm: t(2, 1) };
  probeAll(location, bigCorners, (tile) => (wide.push(`${tile.x},${tile.y}`), false), true);
  assert.deepEqual(wide, ['1,0', '0,0', '0,1', '1,1', '2,0', '2,1']);
});

check('_TestCornersTiles dedupes through _visitedCollisionTiles (L2391-2392)', () => {
  const { location } = makeLocation();
  const same = { tr: t(0, 0), tl: t(0, 0), br: t(0, 0), bl: t(0, 0), tm: t(0, 0), bm: t(0, 0) };
  const seen = [];
  probeAll(location, same, (tile) => (seen.push(tile), false), true);
  assert.equal(seen.length, 1);
});

check('_TestCornersTiles skips corners the character already occupies (L2392, L2400)', () => {
  const { location } = makeLocation();
  const seen = [];
  const hit = location._testCornersTiles(
    t(1, 0),
    t(0, 0),
    t(1, 1),
    t(0, 1),
    t(0, 0),
    t(0, 1),
    t(1, 0), // currentTopRight === next top-right, so it is not re-tested
    null,
    null,
    t(0, 1), // currentBottomLeft === next bottom-left, likewise
    null,
    null,
    false,
    (tile) => (seen.push(`${tile.x},${tile.y}`), false),
  );
  assert.equal(hit, false);
  assert.deepEqual(seen, ['0,0', '1,1']);
});

check('_TestCornersTiles skips the whole callback when every corner is unchanged', () => {
  const { location } = makeLocation();
  let count = 0;
  const hit = location._testCornersTiles(
    t(1, 0), t(0, 0), t(1, 1), t(0, 1), t(0, 0), t(0, 1),
    t(1, 0), t(0, 0), t(1, 1), t(0, 1), t(0, 0), t(0, 1),
    true,
    () => (count += 1, true),
  );
  assert.equal(hit, false, 'an unchanged box may never report a collision — that is how standing still works');
  assert.equal(count, 0);
});

check('_TestCornersTiles clears the visit set per call, not per location', () => {
  const { location } = makeLocation();
  let first = 0;
  probeAll(location, CORNERS_00, () => (first += 1, false));
  let second = 0;
  probeAll(location, CORNERS_00, () => (second += 1, false));
  assert.equal(first, 4);
  assert.equal(second, 4);
});

// ---------------------------------------------------------------------------
// IsOutOfBounds — L2480-2492
// ---------------------------------------------------------------------------

check('IsOutOfBounds: wholly left of, or above, the map is out of bounds', () => {
  const { location } = makeLocation({ width: 10, height: 10 }); // 640 x 640 px
  assert.equal(location.isOutOfBounds(box(-100, 100, 12, 8)), true, 'right edge < 0');
  assert.equal(location.isOutOfBounds(box(100, -100, 12, 8)), true, 'bottom edge < 0');
});

check('IsOutOfBounds: past the right/bottom edge uses Left and Top, not Right/Bottom', () => {
  const { location } = makeLocation({ width: 10, height: 10 });
  assert.equal(location.isOutOfBounds(box(641, 100, 12, 8)), true, 'x > DisplayWidth');
  assert.equal(location.isOutOfBounds(box(640, 100, 12, 8)), false, 'x == DisplayWidth is still in bounds');
  assert.equal(location.isOutOfBounds(box(100, 641, 12, 8)), true, 'y > DisplayHeight');
  assert.equal(location.isOutOfBounds(box(100, 640, 12, 8)), false, 'y == DisplayHeight is still in bounds');
});

check('IsOutOfBounds: hanging off the far edge is NOT out of bounds, so tiles must block it', () => {
  const { location } = makeLocation({ width: 10, height: 10 });
  const straddlingSouthEdge = box(596, 596, 12, 8); // bottom = 604, past nothing, but y is inside
  assert.equal(location.isOutOfBounds(straddlingSouthEdge), false);
  const offRight = box(630, 100, 64, 8); // right = 694 > 640, yet x = 630 <= 640
  assert.equal(location.isOutOfBounds(offRight), false);
});

check('isCollidingPosition returns FALSE for an out-of-bounds box (L2502-2513)', () => {
  const { location, map } = makeLocation({ width: 10, height: 10 });
  map.block(-1, 1); // would block if the tile check were reached
  const result = location.isCollidingPosition(box(-64, 64, 12, 8), makeFarmerLike());
  assert.equal(result, false, 'out of bounds is legal here; borders are made of impassable tiles');
});

check('tile corners truncate toward zero, so the map border has to be made of impassable tiles', () => {
  const { location, map } = makeLocation({ width: 10, height: 10 });
  // C# `int / int` truncates toward zero, so a box one pixel above the top edge is still on ROW 0, and
  // `isCollidingPosition` is content with that: there is no "you left the map" branch to fall back on,
  // because `isOutOfBounds` only fires once the whole box is gone. This is why shipped farm maps put
  // cliffs and water on their edge tiles, and why `FarmWorld.generate` draws a shoreline.
  const onePixelOffTheTop = box(64, -1, 12, 8);
  assert.equal(location.isOutOfBounds(onePixelOffTheTop), false, 'the box still overlaps the map');
  assert.equal(
    location.isCollidingPosition(onePixelOffTheTop, makeFarmerLike()),
    false,
    'row 0 is open grass in this fixture, so the truncation lets it through',
  );
  map.block(1, 0); // an edge tile that says `Passable`, i.e. a cliff
  assert.equal(
    location.isCollidingPosition(onePixelOffTheTop, makeFarmerLike()),
    true,
    'with the edge tile impassable, the same probe is stopped',
  );
});

check('isTileOnMap matches isTileOnMap(int, int) in the source (L2947-2953)', () => {
  const { location } = makeLocation({ width: 3, height: 2 });
  assert.equal(location.isTileOnMap(0, 0), true);
  assert.equal(location.isTileOnMap(2, 1), true);
  assert.equal(location.isTileOnMap(3, 1), false);
  assert.equal(location.isTileOnMap(2, 2), false);
  assert.equal(location.isTileOnMap(-1, 0), false);
});

// ---------------------------------------------------------------------------
// Entry rules — L2514, L2540
// ---------------------------------------------------------------------------

check('a null character IS a collision (L2514-2517)', () => {
  const { location } = makeLocation();
  assert.equal(location.isCollidingPosition(box(100, 100), null), true);
  assert.equal(location.isCollidingPosition(box(100, 100)), true);
});

check('ignoreCharacterRequirement lets a null character through', () => {
  const { location } = makeLocation();
  assert.equal(
    location.isCollidingPosition(box(100, 100), null, { ignoreCharacterRequirement: true }),
    false,
  );
});

check('a location with no map reports no collision', () => {
  const location = new GameLocation();
  assert.equal(location.isCollidingPosition(box(100, 100), makeFarmerLike()), false);
});

check('isFarmerCharacter duck-types on polled input, never on a class import', () => {
  assert.equal(GameLocation.isFarmerCharacter(makeFarmerLike()), true);
  assert.equal(GameLocation.isFarmerCharacter(makeCharacter()), false);
  assert.equal(GameLocation.isFarmerCharacter(null), false);
});

// ---------------------------------------------------------------------------
// The two map layers — L2727-2854
// ---------------------------------------------------------------------------

const FARMER = () => makeFarmerLike();

check('Back layer: a Passable key BLOCKS (L2785-2797) — the name is misleading, the maps use it that way', () => {
  const { location, map } = makeLocation();
  map.block(1, 1);
  const here = box(64, 64, 12, 8); // corners land on tile 1,1
  assert.equal(location.isCollidingPosition(here, FARMER()), true);
});

check('Back layer: the same key works from TileIndexProperties too (L2785)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BACK, 1, 1, { properties: {}, indexProperties: { Passable: 'true' } });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

check('Back layer: no Passable key means walkable (L2799)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BACK, 1, 1, { properties: { Decor: 'flowers' }, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('Back layer: only key presence matters, so Passable="" still blocks (L2785 ContainsKey)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BACK, 1, 1, { properties: { Passable: '' }, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

check('Buildings layer: a bare tile BLOCKS, the opposite of the Back layer (L2827)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

check('Buildings layer: Passable means walkable here (L2827) — the asymmetry this suite exists for', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: { Passable: 'true' }, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
  map.tiles.clear();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: { Passable: 'true' } });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('Buildings layer: a Shadow tile is scenery, not furniture (L2827)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: { Shadow: 'true' } });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('Buildings layer: NPCPassable lets an NPC through but never a farmer (L2829-2840)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: { NPCPassable: 'true' }, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true, 'farmers ignore NPCPassable');
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), makeCharacter()), false);
});

check('Buildings layer: canPassThroughActionTiles is an NPC-only escape hatch (L2835-2839)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: { Action: 'door' }, indexProperties: {} });
  const walker = makeCharacter({ canPassThroughActionTiles: () => true });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), walker), false);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), makeCharacter()), true);
});

check('Buildings layer: ProjectilePassable only helps projectiles (L2827)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: { ProjectilePassable: 'true' }, indexProperties: {} });
  const opts = { ignoreCharacterRequirement: true, projectile: true };
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), null, opts), false);
  assert.equal(
    location.isCollidingPosition(box(64, 64, 12, 8), FARMER(), { projectile: false }),
    true,
  );
});

check('TemporaryBarrier on the Back layer blocks (L2766-2777)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BACK, 1, 1, { properties: { TemporaryBarrier: 'true' }, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

check('passableTiles overrides both layers (L2792, L2845-2849)', () => {
  const { location, map } = makeLocation();
  map.block(1, 1);
  const contains = (x, y) => x === 1 && y === 1;
  const farmer = FARMER();
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer, { passableTiles: null }), true);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer, { passableTiles: { contains } }), false);

  map.tiles.clear();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: {} });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer), true);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer, { passableTiles: { contains } }), false);
});

check('shouldCollideWithBuildingLayer=false skips the Buildings layer (L2804)', () => {
  const { location, map } = makeLocation();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: {} });
  const skipper = makeFarmerLike({ shouldCollideWithBuildingLayer: () => false });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), skipper), false);
});

check('isTilePassable carries the same asymmetry without a bounding box (L2899-2912)', () => {
  const { location, map } = makeLocation();
  assert.equal(location.isTilePassable(1, 1), true, 'empty cell is walkable');
  map.block(1, 1);
  assert.equal(location.isTilePassable(1, 1), false, 'Back Passable is impassable');
  map.tiles.clear();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: {} });
  assert.equal(location.isTilePassable(1, 1), false, 'a bare Buildings tile blocks');
  map.tiles.clear();
  map.setTile(LAYER.BUILDINGS, 1, 1, { properties: {}, indexProperties: { Shadow: 'true' } });
  assert.equal(location.isTilePassable(1, 1), true, 'shadow is walkable');
});

check('glider skips entity and tile-object checks, but a farmer glider still hits map geometry', () => {
  const { location, map } = makeLocation();
  map.block(1, 1);
  const farmer = FARMER();
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer, { glider: true }), true);
  const npc = makeCharacter();
  assert.equal(
    location.isCollidingPosition(box(64, 64, 12, 8), npc, { glider: true }),
    false,
    'L2761-2764: a gliding non-projectile character falls out early',
  );
  assert.equal(
    location.isCollidingPosition(box(64, 64, 12, 8), npc, { glider: true, projectile: true }),
    true,
    '...unless it is a projectile',
  );
});

// ---------------------------------------------------------------------------
// objects — L2652-2674
// ---------------------------------------------------------------------------

/** A prop that blocks: `isPassable()` false and a box that overlaps. */
function prop(solid = true, bounds = box(64, 64, 12, 8), extra = {}) {
  return {
    isPassable: () => !solid,
    getBoundingBox: () => bounds,
    ...extra,
  };
}

check('an impassable object on a tested corner blocks (L2654-2672)', () => {
  const { location } = makeLocation();
  location.placeObject(prop(true), 1, 1);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

check('a passable object never blocks (L2656-2659)', () => {
  const { location } = makeLocation();
  location.placeObject(prop(false), 1, 1);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('an impassable object only blocks if its own box really intersects (L2660-2661)', () => {
  const { location } = makeLocation();
  location.placeObject(prop(true, box(96, 96, 8, 8)), 1, 1);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('an object outside the corner set is not asked about at all', () => {
  const { location } = makeLocation();
  let asked = 0;
  location.placeObject(
    prop(true, box(0, 0, 12, 8), { getBoundingBox: () => (asked += 1, box(0, 0, 12, 8)) }),
    0,
    0,
  );
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
  assert.equal(asked, 0);
});

check('collideWith=false lets the character walk through this object (L2661)', () => {
  const { location } = makeLocation();
  location.placeObject(prop(true), 1, 1);
  const farmer = makeFarmerLike({ collideWith: () => false });
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer), false);
});

check('passableTiles covering an object box opens it up (L2667-2670)', () => {
  const { location } = makeLocation();
  location.placeObject(prop(true), 1, 1);
  const covers = { intersects: (other) => other.width === 12, contains: () => false };
  assert.equal(
    location.isCollidingPosition(box(64, 64, 12, 8), FARMER(), { passableTiles: covers }),
    false,
  );
});

// ---------------------------------------------------------------------------
// terrainFeatures — L2679-2690
// ---------------------------------------------------------------------------

/** A feature: blocking is decided by `isPassable(character)`, unlike objects. */
function feature(passable = true, bounds = box(64, 64, 16, 16), extra = {}) {
  return { isPassable: () => passable, getBoundingBox: () => bounds, ...extra };
}

check('terrainFeatures ask isPassable(character), so the answer can depend on who asks (L2687)', () => {
  const { location } = makeLocation();
  location.setTerrainFeature(feature(true), 1, 1);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
  location.terrainFeatures.clear();
  let asked = null;
  location.setTerrainFeature(
    { isPassable: (who) => (asked = who, false), getBoundingBox: () => box(64, 64, 16, 16) },
    1,
    1,
  );
  const npc = makeCharacter();
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), npc), true);
  assert.equal(asked, npc);
});

check('a feature that is passed blocks only where its box overlaps (L2681)', () => {
  const { location } = makeLocation();
  location.setTerrainFeature(feature(false, box(128, 128, 16, 16)), 2, 2);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('doCollisionAction fires with speed+addedSpeed as the impact (L2683)', () => {
  const { location } = makeLocation();
  const calls = [];
  location.setTerrainFeature(
    feature(false, box(64, 64, 16, 16), {
      doCollisionAction: (bumpBox, power, tile, who) => calls.push({ bumpBox, power, tile, who }),
    }),
    1,
    1,
  );
  const farmer = makeFarmerLike({ speed: 2, addedSpeed: 3 });
  location.isCollidingPosition(box(64, 64, 12, 8), farmer);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].power, 5);
  assert.deepEqual(calls[0].tile, { x: 1, y: 1 });
  assert.equal(calls[0].who, farmer);
});

check('the bump pass ignores pathfinding and skipCollisionEffects (L2681)', () => {
  const { location } = makeLocation();
  let count = 0;
  location.setTerrainFeature(
    feature(true, box(64, 64, 16, 16), { doCollisionAction: () => (count += 1) }),
    1,
    1,
  );
  const farmer = FARMER();
  location.isCollidingPosition(box(64, 64, 12, 8), farmer, { pathfinding: true });
  assert.equal(count, 0, 'path probes never bump');
  location.isCollidingPosition(box(64, 64, 12, 8), farmer, { skipCollisionEffects: true });
  assert.equal(count, 0, 'and effects can be skipped wholesale');
  location.isCollidingPosition(box(64, 64, 12, 8), farmer);
  assert.equal(count, 1);
});

check('the bump pass runs even when no corner changed (null current corners, L2679)', () => {
  const { location } = makeLocation();
  let count = 0;
  location.setTerrainFeature(
    feature(true, box(64, 64, 16, 16), { doCollisionAction: () => (count += 1) }),
    1,
    1,
  );
  const farmer = FARMER();
  const here = box(64, 64, 12, 8);
  location.isCollidingPosition(here, farmer);
  location.isCollidingPosition(here, farmer);
  assert.equal(count, 2, 'a stationary farmer keeps bumping the bush it is standing in');
});

// ---------------------------------------------------------------------------
// Glider / event / entity hooks
// ---------------------------------------------------------------------------

check('the entity hook is consulted before the object and tile checks, and blocks when it says so', () => {
  const { location, map } = makeLocation();
  const order = [];
  location.testEntityCollisions = () => (order.push('entities'), true);
  map.block(1, 1);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
  assert.deepEqual(order, ['entities']);

  const location2 = makeLocation().location;
  location2.testEntityCollisions = () => false;
  assert.equal(location2.isCollidingPosition(box(64, 64, 12, 8), FARMER()), false);
});

check('the entity hook is skipped while gliding (L2563)', () => {
  const { location } = makeLocation();
  let called = 0;
  location.testEntityCollisions = () => (called += 1, true);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER(), { glider: true }), false);
  assert.equal(called, 0);
});

check('the characters hook is skipped for pathfinding probes (L2696)', () => {
  const { location } = makeLocation();
  let called = 0;
  location.testCharacterCollisions = () => (called += 1, true);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER(), { pathfinding: true }), false);
  assert.equal(called, 0);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), FARMER()), true);
});

// ---------------------------------------------------------------------------
// Entity layer: buildings & resource clumps — L2580-2626
// ---------------------------------------------------------------------------

/** A minimal building stand-in: a tile footprint with the geometry the collision core reads. */
function makeBuilding({ tileX = 1, tileY = 1, tilesWide = 1, tilesHigh = 1, location = null } = {}) {
  const ts = location?.tileSize ?? SOURCE_TILE_SIZE;
  return {
    tileX,
    tileY,
    tilesWide,
    tilesHigh,
    isMoving: false,
    location,
    getBoundingBox() {
      return { x: tileX * ts, y: tileY * ts, width: tilesWide * ts, height: tilesHigh * ts };
    },
    intersects(bbox) {
      const a = this.getBoundingBox();
      return a.x < bbox.x + bbox.width && bbox.x < a.x + a.width && a.y < bbox.y + bbox.height && bbox.y < a.y + a.height;
    },
    occupiesTile(tile) {
      return tile.tileX >= tileX && tile.tileX < tileX + tilesWide && tile.tileY >= tileY && tile.tileY < tileY + tilesHigh;
    },
    isTilePassable(tile) {
      return !this.occupiesTile(tile);
    },
  };
}

/** A minimal resource-clump stand-in: a tile-space box the collision core reads off `getBoundingBox`. */
function makeClump({ tileX = 1, tileY = 1, width = 1, height = 1, location = null } = {}) {
  const ts = location?.tileSize ?? SOURCE_TILE_SIZE;
  return {
    tile: { x: tileX, y: tileY },
    width,
    height,
    getBoundingBox() {
      return { x: tileX * ts, y: tileY * ts, width: width * ts, height: height * ts };
    },
    occupiesTile(x, y) {
      return x >= tileX && x - tileX < width && y >= tileY && y - tileY < height;
    },
    isPassable() {
      return false;
    },
  };
}

check('a building blocks a farmer whose box reaches its footprint (L2580-2592)', () => {
  const { location } = makeLocation();
  location.buildings = [makeBuilding({ tileX: 1, tileY: 1, location })];
  // The farmer stands at 0,0 and probes a box that reaches onto tile 1,1 (the building's tile, box
  // 64,64,64,64). A probe at 60,60,12,8 spans x 60-72 / y 60-68, which overlaps the building's box.
  const farmer = makeFarmerLike({ position: { x: 48, y: 48 } }); // own box 48,48,12,8 → on tile 0, not the building
  assert.equal(location.isCollidingPosition(box(60, 60, 12, 8), farmer), true, 'the probe overlaps the building');
});

check('a building does not trap a farmer already inside it (L2584: currentBounds escape)', () => {
  const { location } = makeLocation();
  location.buildings = [makeBuilding({ tileX: 1, tileY: 1, location })];
  // A farmer whose own box already intersects the building: `currentBounds` overlaps, so the building
  // is skipped — the source's anti-trap rule. The farmer's box is on tile 1,1 (64,64), the building too.
  const farmer = makeFarmerLike({ position: { x: 64, y: 64 } });
  farmer.getBoundingBox = () => box(64, 64, 12, 8); // the farmer's own box, on the building's tile
  // Probe a box that also reaches the building, but the farmer is already inside it.
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer), false, 'already overlapping → not blocked');
});

check('a resource clump blocks a farmer whose box reaches it (L2616-2626)', () => {
  const { location } = makeLocation();
  location.resourceClumps = [makeClump({ tileX: 1, tileY: 1, location })];
  const farmer = makeFarmerLike({ position: { x: 48, y: 48 } });
  assert.equal(location.isCollidingPosition(box(60, 60, 12, 8), farmer), true, 'the probe overlaps the clump');
});

check('a resource clump does not trap a farmer already inside it (L2621: currentBounds escape)', () => {
  const { location } = makeLocation();
  location.resourceClumps = [makeClump({ tileX: 1, tileY: 1, location })];
  const farmer = makeFarmerLike({ position: { x: 64, y: 64 } });
  farmer.getBoundingBox = () => box(64, 64, 12, 8);
  assert.equal(location.isCollidingPosition(box(64, 64, 12, 8), farmer), false, 'already overlapping → not blocked');
});

check('the entity layer is skipped while gliding (L2563)', () => {
  const { location } = makeLocation();
  location.buildings = [makeBuilding({ tileX: 1, tileY: 1, location })];
  location.resourceClumps = [makeClump({ tileX: 1, tileY: 1, location })];
  const farmer = makeFarmerLike({ position: { x: 48, y: 48 } });
  assert.equal(
    location.isCollidingPosition(box(56, 56, 12, 8), farmer, { glider: true }),
    false,
    'gliding skips the whole entity layer',
  );
});

check('IsTileOccupiedBy counts a still building on its footprint (L7426-7435)', () => {
  const { location } = makeLocation();
  const building = makeBuilding({ tileX: 3, tileY: 4, location });
  location.buildings = [building];
  assert.equal(location.IsTileOccupiedBy({ x: 3, y: 4 }), true, 'the footprint tile is occupied');
  assert.equal(location.IsTileOccupiedBy({ x: 5, y: 4 }), false, 'a tile outside the footprint is free');
  building.isMoving = true;
  assert.equal(location.IsTileOccupiedBy({ x: 3, y: 4 }), false, 'a moving building never counts');
});

check('IsTileOccupiedBy honours ignorePassables via the building\'s own isTilePassable (L7430)', () => {
  const { location } = makeLocation();
  // The two arms of L7430 must disagree on this building, or the test proves nothing: it occupies
  // the tile yet calls it passable. The default arm counts the occupant; with the Buildings bit in
  // ignorePassables the building's own `isTilePassable` decides, and lets the caller through.
  location.buildings = [{ isMoving: false, occupiesTile: () => true, isTilePassable: () => true }];
  assert.equal(location.IsTileOccupiedBy({ x: 3, y: 4 }), true, 'the default mask counts the occupant');
  assert.equal(
    location.IsTileOccupiedBy({ x: 3, y: 4 }, COLLISION_MASK.BUILDINGS, COLLISION_MASK.BUILDINGS),
    false,
    'ignoring passables defers to the building\'s own isTilePassable',
  );
});

check('IsTileOccupiedBy honours ignorePassables on the characters arm (L7378)', () => {
  const { location } = makeLocation();
  // L7378: `!ignorePassables.HasFlag(Characters) || !character.farmerPassesThrough` — the NPC is
  // counted by default; with the Characters bit in ignorePassables its own pass-through answer
  // decides. A character that never answers (no field) counts, the port's missing-answer convention.
  location.characters = [{ ...makeCharacter({ position: { x: 64, y: 64 } }), farmerPassesThrough: true }];
  assert.equal(location.IsTileOccupiedBy({ x: 1, y: 1 }), true, 'the default mask counts the NPC');
  assert.equal(
    location.IsTileOccupiedBy({ x: 1, y: 1 }, COLLISION_MASK.CHARACTERS, COLLISION_MASK.CHARACTERS),
    false,
    'ignoring passables lets a pass-through NPC through',
  );
  location.characters = [makeCharacter({ position: { x: 64, y: 64 } })]; // no `farmerPassesThrough` field
  assert.equal(
    location.IsTileOccupiedBy({ x: 1, y: 1 }, COLLISION_MASK.CHARACTERS, COLLISION_MASK.CHARACTERS),
    true,
    'a character that never answers pass-through still counts',
  );
});

check('IsTileOccupiedBy honours ignorePassables on the resource-clump arm (L7398)', () => {
  const { location } = makeLocation();
  // L7398: `!ignorePassables.HasFlag(TerrainFeatures) || !resourceClump.isPassable()`.
  location.resourceClumps = [{ occupiesTile: () => true, isPassable: () => true }];
  assert.equal(location.IsTileOccupiedBy({ x: 1, y: 1 }), true, 'the default mask counts the passable clump');
  assert.equal(
    location.IsTileOccupiedBy({ x: 1, y: 1 }, COLLISION_MASK.TERRAIN_FEATURES, COLLISION_MASK.TERRAIN_FEATURES),
    false,
    'ignoring passables lets a passable clump through',
  );
  location.resourceClumps = [{ occupiesTile: () => true, isPassable: () => false }];
  assert.equal(
    location.IsTileOccupiedBy({ x: 1, y: 1 }, COLLISION_MASK.TERRAIN_FEATURES, COLLISION_MASK.TERRAIN_FEATURES),
    true,
    'an impassable clump counts either way',
  );
});

check('IsTileOccupiedBy honours ignorePassables on the terrain-feature arm (L7417)', () => {
  const { location } = makeLocation();
  // L7414-7419: the bounding-box hit picks the relevant mask from `isFlooring` (L7416), then applies
  // the same `!HasFlag || !isPassable` shape. No Flooring flag here, so TerrainFeatures is the bit.
  location.setTerrainFeature({ getBoundingBox: () => box(64, 64, 64, 64), isPassable: () => true }, 1, 1);
  assert.equal(location.IsTileOccupiedBy({ x: 1, y: 1 }), true, 'the default mask counts the passable feature');
  assert.equal(
    location.IsTileOccupiedBy({ x: 1, y: 1 }, COLLISION_MASK.TERRAIN_FEATURES | COLLISION_MASK.FLOORING, COLLISION_MASK.TERRAIN_FEATURES),
    false,
    'ignoring the relevant mask lets a passable feature through',
  );
  location.setTerrainFeature({ getBoundingBox: () => box(128, 64, 64, 64), isPassable: () => false }, 2, 1);
  assert.equal(
    location.IsTileOccupiedBy({ x: 2, y: 1 }, COLLISION_MASK.TERRAIN_FEATURES | COLLISION_MASK.FLOORING, COLLISION_MASK.TERRAIN_FEATURES),
    true,
    'an impassable feature counts either way',
  );
});

check('placeBuilding appends once and assigns the parent location (L1572, L356-358)', () => {
  const { location } = makeLocation();
  const building = makeBuilding({ location: null });
  location.placeBuilding(building);
  location.placeBuilding(building); // idempotent on the same building
  assert.equal(location.buildings.length, 1, 'the same building is not added twice');
  assert.equal(building.location, location, 'the parent location is assigned');
});

// ---------------------------------------------------------------------------
// Corner maths against the source's own arithmetic
// ---------------------------------------------------------------------------

check('next-position corners divide like C# ints, so a full tile edge counts as the next column', () => {
  const { location } = makeLocation();
  // right = 64 exactly: 64 / 64 == 1 in C#, so column 1 is probed even though pixel 63 is the last one
  // the box occupies. The farmer stops one pixel early against walls, and that is the source's behaviour.
  const corners = location.tileCornersOf(box(52, 64, 12, 8));
  assert.deepEqual(corners.topRight, { x: 1, y: 1 });
  assert.deepEqual(corners.topLeft, { x: 0, y: 1 });
});

check('biggerThanTile is width-only (L2522)', () => {
  const { location } = makeLocation();
  assert.equal(location.tileCornersOf(box(0, 0, 64, 200)).biggerThanTile, false, 'tall but narrow');
  assert.equal(location.tileCornersOf(box(0, 0, 65, 8)).biggerThanTile, true, 'wide by one pixel');
});

check('current corners are inclusive: (Right - 1) and (Bottom - 1) (L2548-2553)', () => {
  const { location } = makeLocation();
  const farmer = makeFarmerLike();
  farmer.getBoundingBox = () => box(52, 64, 12, 8); // right = 64 -> (64-1)/64 = 0
  const corners = location.currentTileCornersOf(farmer, farmer.getBoundingBox());
  assert.deepEqual(corners.currentTopRight, { x: 0, y: 1 });
  assert.deepEqual(corners.currentBottomRight, { x: 0, y: 1 });
});

check('standing still is always legal, even inside a solid tile (current-corner skip)', () => {
  const { location, map } = makeLocation();
  map.block(1, 1);
  map.block(2, 1);
  const farmer = makeFarmerLike();
  const inside = box(64, 64, 12, 8); // entirely on the blocked tile 1,1
  farmer.getBoundingBox = () => inside;
  assert.equal(location.isCollidingPosition(inside, farmer), false, 'no corner changed, so nothing is asked');
  // Slide by one pixel: still one tile, so still legal — the source stops the farmer at tile edges, not
  // at pixel edges. Only a probe that reaches a NEW corner tile gets tested, and that one is blocked.
  assert.equal(location.isCollidingPosition(box(65, 64, 12, 8), farmer), false);
  assert.equal(location.isCollidingPosition(box(116, 64, 12, 8), farmer), true);
});

check('a 16 px demo box only ever asks about the tiles its corners land on', () => {
  const { location, map } = makeLocation({ tileSize: 16 });
  const asked = new Set();
  const realGetTile = map.getTile.bind(map);
  map.getTile = (layer, x, y) => {
    asked.add(`${layer}|${x}_${y}`);
    return realGetTile(layer, x, y);
  };
  // A demo farmer box (12x8): right = 48 -> column 3, left = 36 -> column 2, and both the top (36) and
  // the bottom (44) are still on row 2. Two tiles get asked about, and nothing else does.
  location.isCollidingPosition({ x: 36, y: 36, width: 12, height: 8 }, makeFarmerLike());
  const backTiles = [...asked].filter((key) => key.startsWith(`${LAYER.BACK}|`));
  assert.deepEqual(
    backTiles.sort(),
    [`${LAYER.BACK}|2_2`, `${LAYER.BACK}|3_2`],
    'two corner columns, one row: no extra tiles, and no mid-edge probes at width 12',
  );
  assert.equal(asked.has(`${LAYER.BACK}|2_1`), false);
  assert.equal(asked.has(`${LAYER.BACK}|3_3`), false);
});

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

check('tileKey is the saved "x_y" form of the source Vector2 key', () => {
  assert.equal(tileKey(1, 2), '1_2');
  assert.equal(tileKey(-1, 0), '-1_0');
  assert.equal(tileKey(1.9, 2.1), '1_2', 'truncated like the (int) casts in the source');
});

check('object dictionary round-trips by tile (NetVector2Dictionary, L296 analogue)', () => {
  const { location } = makeLocation();
  const chest = prop(true);
  location.placeObject(chest, 3, 4);
  assert.equal(location.getObjectAt(3, 4), chest);
  assert.equal(location.objects.size, 1);
  assert.equal(location.removeObjectAt(3, 4), chest);
  assert.equal(location.getObjectAt(3, 4), null);
});

check('an object that carries its own tile needs no coordinates', () => {
  const { location } = makeLocation();
  location.placeObject({ tx: 5, ty: 6, isPassable: () => true });
  assert.ok(location.objects.has(tileKey(5, 6)));
});

check('terrain feature add/remove fires the OnTerrainFeature hooks (L1297, L1323)', () => {
  const { location } = makeLocation();
  const events = [];
  location.onTerrainFeatureAdded = (f) => events.push(['added', f]);
  location.onTerrainFeatureRemoved = (f) => events.push(['removed', f]);
  const tree = feature(false);
  location.setTerrainFeature(tree, 2, 2);
  location.removeTerrainFeature(2, 2);
  assert.deepEqual(events.map((e) => e[0]), ['added', 'removed']);
  assert.equal(events[0][1], tree);
});

check('characters add once, and currentLocation follows them in and out', () => {
  const { location } = makeLocation();
  const npc = makeCharacter({ currentLocation: null });
  location.addCharacter(npc);
  location.addCharacter(npc);
  assert.equal(location.characters.length, 1);
  assert.equal(npc.currentLocation, location);
  assert.equal(location.removeCharacter(npc), true);
  assert.equal(location.removeCharacter(npc), false);
  assert.equal(npc.currentLocation, null);
});

check('a character without a currentLocation field is not given one (Character.js has no such field)', () => {
  const { location } = makeLocation();
  const plain = { update() {} };
  location.addCharacter(plain);
  assert.equal('currentLocation' in plain, false);
  assert.equal(location.characters[0], plain);
});

// ---------------------------------------------------------------------------
// update cascade — L4051, L4326-4350, L4158-4165
// ---------------------------------------------------------------------------

check('update() refreshes the map first, then cascades (L4053)', () => {
  const { location } = makeLocation();
  const order = [];
  location.updateMap = () => order.push('map');
  location.updateCharacters = () => order.push('characters');
  location.updateObjects = () => order.push('objects');
  location.updateTerrainFeatures = () => order.push('features');
  location.update(0.016, null);
  assert.deepEqual(order, ['map', 'characters', 'objects', 'features']);
});

check('updateCharacters walks backwards and hands each one (deltaTime, engine) (L4329-4335)', () => {
  const { location } = makeLocation();
  const seen = [];
  const engine = { id: 'engine' };
  const a = makeCharacter({ id: 'a', update: (dt, ctx) => seen.push(['a', dt, ctx]) });
  const b = makeCharacter({ id: 'b', update: (dt, ctx) => seen.push(['b', dt, ctx]) });
  location.addCharacter(a);
  location.addCharacter(b);
  location.updateCharacters(1 / 60, engine);
  assert.deepEqual(seen.map((s) => s[0]), ['b', 'a']);
  assert.equal(seen[0][1], 1 / 60);
  assert.equal(seen[0][2], engine);
});

check('updateCharacters falls back to the location as context, as the source does (L4335)', () => {
  const { location } = makeLocation();
  let context = null;
  location.addCharacter(makeCharacter({ update: (dt, ctx) => (context = ctx) }));
  location.updateCharacters(0.016, null);
  assert.equal(context, location);
});

check('updateCharacters tolerates holes and a list that shrinks underneath it (L4336)', () => {
  const { location } = makeLocation();
  const survivor = makeCharacter({ id: 'survivor', update: () => {} });
  const leaver = makeCharacter({
    id: 'leaver',
    update: () => location.removeCharacter(leaver),
  });
  location.addCharacter(survivor);
  location.addCharacter(leaver);
  location.addCharacter(null);
  location.updateCharacters(0.016, null);
  assert.deepEqual(location.characters, [survivor]);
});

check('updateObjects passes (deltaTime, location, engine)', () => {
  const { location } = makeLocation();
  const seen = [];
  location.placeObject({ update: (dt, loc, eng) => seen.push([dt, loc, eng]) }, 0, 0);
  const engine = {};
  location.updateObjects(0.1, engine);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], 0.1);
  assert.equal(seen[0][1], location);
  assert.equal(seen[0][2], engine);
});

check('a terrain feature that returns true from tickUpdate is removed (L4158-4165)', () => {
  const { location } = makeLocation();
  const removed = [];
  location.onTerrainFeatureRemoved = (f) => removed.push(f);
  const gone = feature(true, box(0, 0, 1, 1), { tickUpdate: () => true });
  const stays = feature(true, box(0, 0, 1, 1), { tickUpdate: () => false });
  location.setTerrainFeature(gone, 0, 0);
  location.setTerrainFeature(stays, 1, 0);
  location.updateTerrainFeatures(0.016, null);
  assert.deepEqual(removed, [gone]);
  assert.equal(location.terrainFeatures.has(tileKey(0, 0)), false);
  assert.equal(location.terrainFeatures.has(tileKey(1, 0)), true);
});

// ---------------------------------------------------------------------------
// Headless: no draw plumbing (porting Rule 6 — the shell's SceneRenderer paints)
// ---------------------------------------------------------------------------

check('GameLocation has no draw methods or viewport state', () => {
  const { location } = makeLocation();
  assert.equal(typeof location.draw, 'undefined', 'GameLocation must stay headless');
  assert.equal(typeof location.drawBackground, 'undefined');
  assert.equal(typeof location.drawMap, 'undefined');
  assert.equal(typeof location.drawMapProperties, 'undefined');
  assert.equal(typeof location.drawEntities, 'undefined');
  assert.equal(typeof location.drawForeground, 'undefined');
  assert.equal(typeof location.queueEntity, 'undefined');
  assert.equal(typeof location.queuePaint, 'undefined');
  assert.equal(typeof location.flushPaintQueue, 'undefined');
  assert.equal(typeof location.sortDepthFor, 'undefined');
  assert.equal(typeof location.isEntityVisible, 'undefined');
  assert.equal(typeof location.setViewport, 'undefined');
  assert.equal(typeof location.visibleTileBounds, 'undefined');
  assert.equal('viewport' in location, false);
  assert.equal('_paintQueue' in location, false);
  // The state the renderer reads is still here:
  assert.equal(location.tileSize, 64);
  assert.deepEqual(location.characters, []);
  assert.equal(location.getSeason(), location.season);
});

// ---------------------------------------------------------------------------
// End to end: a real Farmer moving through a real location
// ---------------------------------------------------------------------------

check('a Farmer walks on open ground and stops at a Back-layer Passable tile', () => {
  const { location, map } = makeLocation({ tileSize: 16, width: 40, height: 40 });
  const farmer = new Farmer({
    id: 'Farmer',
    tileSize: 16,
    collides: (probeBox) => location.isCollidingPosition(probeBox, farmer),
  });
  location.addCharacter(farmer);

  // The input shape `Farmer.pollInput` reads out of `engine.input`, with the source's action names.
  const up = { input: { isKeyDown: (name) => name === 'Up', wasKeyPressed: () => false, wasKeyReleased: () => false } };
  const step = (frames) => {
    for (let frame = 0; frame < frames; frame += 1) farmer.update(1 / 60, up);
  };

  // `position` is the anchor the sprite hangs off; the box is what collision sees, so the box is what
  // these assertions measure.
  farmer.centerOnTile(10, 10);
  const start = farmer.getBoundingBox().y;
  step(20);
  assert.ok(
    farmer.getBoundingBox().y < start,
    `open ground should let the farmer walk, moved ${(start - farmer.getBoundingBox().y).toFixed(2)}px`,
  );

  // Wall off row 0, stand next to it, and walk at it for two seconds.
  for (let x = 0; x < 40; x += 1) map.block(x, 0);
  farmer.centerOnTile(10, 1);
  step(120);
  const stopped = farmer.getBoundingBox().y;
  assert.ok(
    stopped >= 16 && stopped <= 17,
    `the wall must hold the farmer's box on row 1, ended at y=${stopped}`,
  );
  assert.equal(location.isCollidingPosition({ x: 162, y: 15, width: 12, height: 8 }, farmer), true);
});

check('trees in the objects dictionary stop the same farmer, bushes do not', () => {
  const { location } = makeLocation({ tileSize: 16, width: 40, height: 40 });
  const farmer = new Farmer({
    id: 'Farmer',
    tileSize: 16,
    collides: (probeBox) => location.isCollidingPosition(probeBox, farmer),
  });
  location.addCharacter(farmer);

  const propOn = (tx, ty, solid) => ({
    isPassable: () => !solid,
    getBoundingBox: () => box(tx * 16, ty * 16, 16, 16),
  });
  const up = { input: { isKeyDown: (name) => name === 'Up', wasKeyPressed: () => false, wasKeyReleased: () => false } };
  const step = (frames) => {
    for (let frame = 0; frame < frames; frame += 1) farmer.update(1 / 60, up);
  };

  // The tile straight above the farmer: a bush is walkable, so the farmer walks clean over it.
  location.placeObject(propOn(10, 9, false), 10, 9);
  farmer.centerOnTile(10, 10);
  const from = farmer.getBoundingBox().y;
  step(30);
  const overBush = farmer.getBoundingBox().y;
  assert.ok(
    overBush < 10 * 16 && overBush < from,
    `a bush is walkable, so the box should be inside its tile, ended at box y=${overBush}`,
  );

  location.objects.clear();
  location.placeObject(propOn(10, 9, true), 10, 9);
  farmer.centerOnTile(10, 10);
  const before = farmer.getBoundingBox().y;
  step(30);
  const stopped = farmer.getBoundingBox().y;
  assert.ok(stopped < before, 'the farmer should still have walked a little');
  assert.ok(
    stopped >= 10 * 16,
    `a trunk one tile up must stop the box at its tile edge, ended at box y=${stopped}`,
  );
});

check('rectIntersects matches Rectangle.Intersects: touching edges are not an intersection', () => {
  assert.equal(rectIntersects(box(0, 0, 16, 16), box(16, 0, 16, 16)), false);
  assert.equal(rectIntersects(box(0, 0, 16, 16), box(15, 0, 16, 16)), true);
  assert.equal(rectIntersects(box(0, 0, 16, 16), box(0, 16, 16, 16)), false);
  assert.equal(rectIntersects(box(0, 0, 16, 16), box(8, 8, 16, 16)), true);
});

check('toString names the location and its map size', () => {
  const { location } = makeLocation({ width: 3, height: 4 });
  assert.equal(String(location), '[GameLocation TestFarm 3x4]');
});

// ---------------------------------------------------------------------------

const failed = results.filter((line) => line.startsWith('FAIL'));
process.stdout.write(`${results.join('\n')}\n\n${results.length - failed.length}/${results.length} checks passed\n`);
if (failed.length) process.exitCode = 1;
