/**
 * verify-hollow-world.mjs — Milestone 1 checks for the Harvest Hollow world topology
 * (`games/harvest-hollow/world/hollowWorld.js`): the walkable shape of the four outdoor zones, the
 * five enterable interiors and the highway loop warp, built as procedural tile/building stubs on
 * top of the ported `GameLocation` collision core.
 *
 * The contract this file exists to protect:
 *   - the eight hollow locations register under stable keys, and — beside the Mine — they are the
 *     nine topology locations the session knows about. (`'Farm'` stays registered for the
 *     serializer's persistence contract, but no hollow warp targets it, so this suite never builds
 *     one; the real `FarmWorld` needs the DOM stubs verify-engine supplies.)
 *   - every step-on warp resolves to a registered location and lands on a walkable tile — and never
 *     lands on another warp tile, so no warp chains (`hollowWorld.js` header: "landing tiles are
 *     never warp tiles").
 *   - every zone frames itself with a solid WALL ring. That is the only border rule the ported
 *     collision has, because out-of-bounds is *legal* (`GameLocation.cs` L2502-2513 returns false),
 *     exactly like the shipped maps; the ring is carved to walkable openings only where a warp lives
 *     — a DOOR door tile, or (on the Crossroads east edge) the highway's MIST fog — and a Back-layer
 *     `Passable` key is what makes a tile block (`GameLocation.cs` L2780-2803, `isTilePassable`
 *     L2899-2912).
 *   - MIST is walkable like grass — `HollowMap.getTile` answers `null` for it — which is what lets
 *     the farmer step onto the highway fog and trigger the loop warp.
 *   - the boot landing (`HOLLOW_START`) and the loop-warp landing (`HOLLOW_LOOP_LANDING`) are
 *     walkable and are not themselves warp tiles.
 *   - building footprints stay solid: a path may lead to a building's door but never run *through*
 *     its footprint — a bisected building is the milestone-1 review's blocker.
 *   - a WALL tile blocks without carrying the `Water` key: walls are not watering-can refill sources
 *     (`canRefillWateringCanOnTile` reads the property off whatever `getTile` answers, L2299-2303).
 *
 * No DOM is needed: `hollowWorld.js` is Node-safe by contract (the terrain bake is guarded on
 * `document`, the `stubMap.js` contract), and the collision probes use the same duck-typed farmer
 * stand-in the ported collision core accepts (`GameLocation.isFarmerCharacter` L2526).
 */

import assert from 'node:assert/strict';
import {
  buildHollowWorld,
  HollowLocation,
  HOLLOW_START,
  HOLLOW_LOOP_LANDING,
} from '../games/harvest-hollow/world/hollowWorld.js';
import { TILE_TYPE, SIM_TILE } from '../games/harvest-hollow/constants.js';
import { LAYER } from '../js/locations/GameLocation.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

// The world, built once. `bakeTerrain()` is deliberately not called here — it is a browser-only
// no-op under Node, and collision reads the tile grid, not the paint.
const { locations: hollow } = buildHollowWorld();

// The Mine beside the eight hollow zones: the nine topology locations the session registers. Built
// the canonical way (the ruleset factory compiles `MINE_ENTRANCE`), headless-safe.
const mine = stardewDemoRuleset.factories.createMine();
const registry = new Map([...hollow, ['Mine', mine]]);

/**
 * A farmer-shaped probe parked far off the map. Its "tiles I am already standing on" corner set
 * (`currentTileCornersOf`, GameLocation.cs L2546-2554) can never overlap a probe tile, so
 * `isCollidingPosition` asks every corner of the probe — the probe answers purely whether the
 * target tile is passable. Duck-typed as a farmer via `pollInput` (L2526), the same stand-in the
 * ported core accepts.
 */
const PARK = -4096;
function parkedFarmer() {
  return {
    isFarmer: true,
    pollInput() {},
    speed: 2,
    addedSpeed: 0,
    position: { x: PARK, y: PARK },
    getBoundingBox() {
      return { x: PARK, y: PARK, width: 12, height: 8 };
    },
    update() {},
  };
}

/**
 * A 12x8 box centred on tile (tx, ty) in the sim's 64 px space (`SIM_TILE`). All four corners land
 * on that one tile and the box is not bigger than a tile, so `tileCornersOf` asks exactly whether
 * that single tile is passable — no neighbour bleeds in.
 */
function probe(tx, ty) {
  return {
    x: tx * SIM_TILE + SIM_TILE / 2 - 6,
    y: ty * SIM_TILE + SIM_TILE / 2 - 4,
    width: 12,
    height: 8,
  };
}

/** Every perimeter tile of a location, the four corners counted once. */
function perimeterTiles(loc) {
  const tiles = [];
  for (let tx = 0; tx < loc.width; tx++) {
    tiles.push([tx, 0]);
    tiles.push([tx, loc.height - 1]);
  }
  for (let ty = 1; ty < loc.height - 1; ty++) {
    tiles.push([0, ty]);
    tiles.push([loc.width - 1, ty]);
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// Registration — the nine topology locations
// ---------------------------------------------------------------------------

check('buildHollowWorld registers the eight hollow locations under stable keys', () => {
  assert.deepEqual(
    [...hollow.keys()].sort(),
    ['Apothecary', 'Crossroads', 'DeepWoods', 'Diner', 'Farmhouse', 'Forge', 'Homestead', 'Watchtower'],
  );
  for (const [key, loc] of hollow) {
    assert.ok(loc instanceof HollowLocation, `${key} must be a HollowLocation`);
    assert.ok(loc.map !== null, `${key} must carry a map for the collision core`);
    assert.ok(loc.width > 0 && loc.height > 0, `${key} must have dimensions`);
  }
});

check('the nine topology locations register beside the mine (the farm is serializer-only)', () => {
  assert.equal(registry.size, 9); // eight hollow zones + the Mine entrance
  assert.ok(registry.has('Mine'));
  assert.ok(mine.map !== null); // the entrance compiled its template
  // The three outdoor zones read as outdoors; the five interiors do not.
  for (const key of ['Homestead', 'Crossroads', 'DeepWoods']) {
    assert.equal(hollow.get(key).isOutdoors, true, `${key} is outdoors`);
  }
  for (const key of ['Farmhouse', 'Forge', 'Apothecary', 'Diner', 'Watchtower']) {
    assert.equal(hollow.get(key).isOutdoors, false, `${key} is an interior`);
  }
});

// ---------------------------------------------------------------------------
// The warp graph — every edge resolves, lands walkable, never chains
// ---------------------------------------------------------------------------

check('every warp target resolves to a registered location (18 edges in the graph)', () => {
  let warps = 0;
  for (const [key, loc] of hollow) {
    for (const warp of loc.warps.values()) {
      warps++;
      assert.ok(
        registry.has(warp.key),
        `${key} warp (${warp.tx},${warp.ty}) targets unregistered key '${warp.key}'`,
      );
    }
  }
  // The exact topology: Homestead 4, Crossroads 8 (4 doors + 3 mist + 1 west), DeepWoods 1, and one
  // door per interior. A drift here means an edge was added or dropped.
  assert.equal(warps, 18, `expected the Milestone 1 warp graph (18), found ${warps}`);
});

check('every warp target tile is walkable and never itself a warp (no chain)', () => {
  const farmer = parkedFarmer();
  for (const [key, loc] of hollow) {
    for (const warp of loc.warps.values()) {
      const target = registry.get(warp.key);
      assert.equal(
        target.isCollidingPosition(probe(warp.x, warp.y), farmer),
        false,
        `${key} (${warp.tx},${warp.ty}) lands on ${warp.key} (${warp.x},${warp.y}), which is not walkable`,
      );
      // The Mine is a plain GameLocation (no warp table); the hollow zones answer `warpAt`.
      if (typeof target.warpAt === 'function') {
        assert.equal(
          target.warpAt(warp.x, warp.y),
          null,
          `${key} (${warp.tx},${warp.ty}) lands on ${warp.key} (${warp.x},${warp.y}), which is itself a warp`,
        );
      }
    }
  }
});

check('the boot landing and the loop-warp landing are walkable and not warp tiles', () => {
  const farmer = parkedFarmer();
  for (const landing of [HOLLOW_START, HOLLOW_LOOP_LANDING]) {
    const target = registry.get(landing.key);
    assert.ok(target, `landing key '${landing.key}' must be registered`);
    assert.equal(
      target.isCollidingPosition(probe(landing.x, landing.y), farmer),
      false,
      `landing ${landing.key} (${landing.x},${landing.y}) must be walkable`,
    );
    assert.equal(
      target.warpAt(landing.x, landing.y),
      null,
      `landing ${landing.key} (${landing.x},${landing.y}) must not be a warp (no chain on arrival)`,
    );
  }
});

// ---------------------------------------------------------------------------
// The border rule — a solid ring, carved to walkable openings only where a warp lives
// ---------------------------------------------------------------------------

check('the perimeter ring is solid WALL everywhere except the walkable warp openings', () => {
  const farmer = parkedFarmer();
  for (const [key, loc] of hollow) {
    for (const [tx, ty] of perimeterTiles(loc)) {
      const type = loc.tileAt(tx, ty);
      const blocked = loc.isCollidingPosition(probe(tx, ty), farmer);
      // The ring's only gaps: a DOOR door tile, or the highway's MIST fog on the Crossroads east
      // edge. Both are walkable and both carry the warp they exist for.
      const isOpening = type === TILE_TYPE.DOOR || type === TILE_TYPE.MIST;
      if (isOpening) {
        assert.equal(blocked, false, `${key} perimeter opening (${tx},${ty}) must be walkable`);
        assert.ok(loc.warpAt(tx, ty), `${key} perimeter opening (${tx},${ty}) must carry a warp`);
      } else {
        assert.equal(
          type,
          TILE_TYPE.WALL,
          `${key} perimeter (${tx},${ty}) must be WALL or a warp opening, got ${type}`,
        );
        assert.equal(blocked, true, `${key} perimeter wall (${tx},${ty}) must block — out-of-bounds is legal, the ring is not`);
      }
    }
  }
});

check('each interior has one south door warping to a walkable outdoor porch', () => {
  const farmer = parkedFarmer();
  const outdoor = new Set(['Homestead', 'Crossroads', 'DeepWoods']);
  for (const key of ['Farmhouse', 'Forge', 'Apothecary', 'Diner', 'Watchtower']) {
    const loc = hollow.get(key);
    const doors = [...loc.warps.values()].filter((w) => w.ty === loc.height - 1);
    assert.equal(doors.length, 1, `${key} must have exactly one south door warp`);
    const door = doors[0];
    assert.ok(outdoor.has(door.key), `${key} door must lead outside, got '${door.key}'`);
    const target = registry.get(door.key);
    assert.equal(target.isOutdoors, true, `${key} door must land outdoors`);
    assert.equal(
      target.isCollidingPosition(probe(door.x, door.y), farmer),
      false,
      `${key} door lands on ${door.key} (${door.x},${door.y}), which is not walkable`,
    );
  }
});

// ---------------------------------------------------------------------------
// MIST — walkable like grass, the highway fog doubles as the loop warp's trigger
// ---------------------------------------------------------------------------

check('mist is walkable like grass — the highway fog and the glade', () => {
  const farmer = parkedFarmer();
  const crossroads = hollow.get('Crossroads');

  // The structural pin: `HollowMap.getTile` answers `null` for MIST (it is neither WATER, WALL nor
  // SOIL), so the Back-layer impassable check never fires on it.
  for (const ty of [15, 16, 17]) {
    assert.equal(crossroads.map.getTile(LAYER.BACK, 43, ty), null, `highway mist (43,${ty}) must read null`);
    assert.equal(crossroads.tileAt(43, ty), TILE_TYPE.MIST, `highway (43,${ty}) must be MIST`);
  }

  // The behavioural pin: the fog is walkable, each tile carries the loop warp, and the warp fades
  // (the From-style no-exit beat) back to the Homestead's west side.
  for (const ty of [15, 16, 17]) {
    assert.equal(
      crossroads.isCollidingPosition(probe(43, ty), farmer),
      false,
      `highway mist (43,${ty}) must be walkable — step in and the loop takes you back`,
    );
    const warp = crossroads.warpAt(43, ty);
    assert.ok(warp, `highway mist (43,${ty}) must carry the loop warp`);
    assert.equal(warp.fade, true, 'the loop warp must fade');
    assert.equal(warp.key, 'Homestead');
    assert.equal(warp.x, HOLLOW_LOOP_LANDING.x);
    assert.equal(warp.y, HOLLOW_LOOP_LANDING.y);
  }

  // The glade fog in the Deep Woods is walkable too — Beacon #2 sits inside it, unlit.
  const deepWoods = hollow.get('DeepWoods');
  assert.equal(deepWoods.tileAt(38, 30), TILE_TYPE.MIST, 'the glade rim must be MIST');
  assert.equal(deepWoods.map.getTile(LAYER.BACK, 38, 30), null, 'glade mist must read null');
  assert.equal(
    deepWoods.isCollidingPosition(probe(38, 30), farmer),
    false,
    'the glade mist must be walkable',
  );
});

// ---------------------------------------------------------------------------
// Building footprints — the exterior stub stays solid; no path bisects a building
// ---------------------------------------------------------------------------

check('building footprints stay solid — no path runs through a footprint (the bisected-building blocker)', () => {
  let footprints = 0;
  for (const [key, loc] of hollow) {
    for (const fp of loc.footprints) {
      footprints++;
      let doors = 0;
      for (let ty = fp.y0; ty <= fp.y1; ty++) {
        for (let tx = fp.x0; tx <= fp.x1; tx++) {
          const type = loc.tileAt(tx, ty);
          assert.notEqual(
            type,
            TILE_TYPE.PATH,
            `${key}: a path runs through the building footprint (${fp.x0},${fp.y0})-(${fp.x1},${fp.y1}) at (${tx},${ty}) — it bisects the building`,
          );
          assert.ok(
            type === TILE_TYPE.WALL || type === TILE_TYPE.DOOR,
            `${key}: footprint tile (${tx},${ty}) must be WALL or the door, got ${type}`,
          );
          if (type === TILE_TYPE.DOOR) doors++;
        }
      }
      assert.equal(doors, 1, `${key}: the footprint must carve exactly one door`);
      assert.equal(
        loc.tileAt(fp.doorX, fp.doorY),
        TILE_TYPE.DOOR,
        `${key}: (${fp.doorX},${fp.doorY}) must be the carved door`,
      );
    }
  }
  // The five exteriors: the farmhouse, the Forge, the Apothecary, the Diner, the Watchtower. A drift
  // here means `building()` stopped recording its footprint.
  assert.equal(footprints, 5, `expected the five building exteriors, found ${footprints}`);
});

check('every building door is walkable and carries its warp to a registered location', () => {
  const farmer = parkedFarmer();
  for (const [key, loc] of hollow) {
    for (const fp of loc.footprints) {
      assert.equal(
        loc.isCollidingPosition(probe(fp.doorX, fp.doorY), farmer),
        false,
        `${key}: the door (${fp.doorX},${fp.doorY}) must be walkable`,
      );
      const warp = loc.warpAt(fp.doorX, fp.doorY);
      assert.ok(warp, `${key}: the door (${fp.doorX},${fp.doorY}) must carry a warp`);
      assert.ok(registry.has(warp.key), `${key}: the door warp must target a registered location, got '${warp.key}'`);
    }
  }
});

// ---------------------------------------------------------------------------
// The wall tile — impassable, and never water: the can must not refill off a wall
// ---------------------------------------------------------------------------

check('a hollow wall blocks without the Water key — walls are not watering-can refill sources', () => {
  const farmer = parkedFarmer();
  for (const [key, loc] of hollow) {
    // (0, 0) is ring WALL in every zone and interior — no opening touches a corner.
    const tile = loc.map.getTile(LAYER.BACK, 0, 0);
    assert.ok(tile, `${key}: (0,0) must answer a Back-layer tile`);
    assert.ok(
      Object.prototype.hasOwnProperty.call(tile.properties, 'Passable'),
      `${key}: the wall must carry the Passable marker — presence is what blocks (L2778-2803)`,
    );
    assert.ok(
      !Object.prototype.hasOwnProperty.call(tile.properties, 'Water'),
      `${key}: the wall must NOT carry the Water key — a wall is not a refill source`,
    );
    assert.equal(loc.isTilePassable(0, 0), false, `${key}: (0,0) wall must not be passable`);
    assert.equal(loc.isCollidingPosition(probe(0, 0), farmer), true, `${key}: (0,0) wall must block`);
    assert.equal(
      loc.canRefillWateringCanOnTile(0, 0),
      false,
      `${key}: the can must not refill off a wall (the blocker: WALL tiles answered WATER_TILE)`,
    );
  }
  // The other half: the pond is still water and still refills — the fix must not flatten WATER.
  const homestead = hollow.get('Homestead');
  assert.equal(homestead.tileAt(37, 26), TILE_TYPE.WATER, 'the pond centre must be WATER');
  assert.equal(
    homestead.canRefillWateringCanOnTile(37, 26),
    true,
    'the pond must still refill the can',
  );
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
