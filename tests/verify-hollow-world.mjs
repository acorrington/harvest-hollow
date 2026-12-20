/**
 * verify-hollow-world.mjs — the Milestone 1 topology checks, re-expressed for Milestone 8's
 * unified overworld (`games/harvest-hollow/world/hollowWorld.js`): ONE 120 x 96 outdoor
 * `Overworld` GameLocation plus the five enterable interiors, the highway loop warp and the Mine
 * Entrance Arch.
 *
 * The contract this file exists to protect:
 *   - the six hollow locations register under stable keys — the unified overworld and the five
 *     interiors — beside the Mine: the seven topology locations the session knows about.
 *   - the Overworld is OVERWORLD_WIDTH x OVERWORLD_HEIGHT (120 x 96) and its outer ring is a solid
 *     WALL boundary all the way round — no opening lets the farmer walk off the map (the collision
 *     core allows out-of-bounds, so the ring is the only border guard).
 *   - every step-on warp resolves to a registered location and lands on a walkable tile — and never
 *     lands on another warp tile, so no warp chains. The five interior door warps land on walkable
 *     Overworld porches; the Mine Entrance Arch warps to the Mine lobby and the lobby's exit
 *     landing (mineLanding) is a walkable non-warp tile beside the arch.
 *   - MIST is walkable like grass — `HollowMap.getTile` answers `null` for it — which is what lets
 *     the farmer step onto the SE roadblock's mist and trigger the fade Loop Warp back to the NW
 *     entrance, and walk the glade rim.
 *   - the boot landing (`OVERWORLD_START`, the SE road beside the Fallen Tree) and the Loop Warp
 *     landing (`OVERWORLD_LOOP_LANDING`, the NW highway entrance) are walkable and not warp tiles.
 *   - building footprints stay solid: a path may lead to a building's door but never run *through*
 *     its footprint — a bisected building is the milestone-1 review's blocker.
 *   - a WALL tile blocks without carrying the `Water` key: walls are not watering-can refill sources.
 *
 * No DOM is needed: `hollowWorld.js` is Node-safe by contract (the terrain bake is guarded on
 * `document`, the `stubMap.js` contract), and the collision probes use the same duck-typed farmer
 * stand-in the ported collision core accepts (`GameLocation.isFarmerCharacter` L2526).
 */

import assert from 'node:assert/strict';
import {
  buildHollowWorld,
  applyHighwayState,
  HollowLocation,
  OVERWORLD_START,
  OVERWORLD_LOOP_LANDING,
  OVERWORLD_KEY,
  OVERWORLD_LANDMARKS,
  OVERWORLD_WIDTH,
  OVERWORLD_HEIGHT,
  OVERWORLD_LOOP_WARP,
  OVERWORLD_HIGHWAY_EXIT,
  TREE_PROP_HEALTH,
  TREE_PROP_STUMP_HEALTH,
  ROCK_PROP_HEALTH,
} from '../games/harvest-hollow/world/hollowWorld.js';
import { TILE_TYPE, SIM_TILE } from '../games/harvest-hollow/constants.js';
import { LAYER } from '../js/locations/GameLocation.js';
import { FACING } from '../js/characters/Character.js';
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
const overworld = hollow.get(OVERWORLD_KEY);

// The Mine beside the six hollow locations: the seven topology locations the session registers.
// Built the canonical way (the ruleset factory compiles `MINE_ENTRANCE`), headless-safe.
const mine = stardewDemoRuleset.factories.createMine();
const registry = new Map([...hollow, ['Mine', mine]]);

const INTERIOR_KEYS = [
  'Apothecary', 'CabinOne', 'CabinTwo', 'Church', 'Clinic', 'ColonyHouse', 'Diner',
  'Farmhouse', 'Forge', 'Greenhouse', 'OldMill', 'Watchtower',
];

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
// Registration — the fourteen topology locations
// ---------------------------------------------------------------------------

check('buildHollowWorld registers the unified Overworld + twelve interiors under stable keys', () => {
  assert.deepEqual(
    [...hollow.keys()].sort(),
    ['Apothecary', 'CabinOne', 'CabinTwo', 'Church', 'Clinic', 'ColonyHouse', 'Diner',
      'Farmhouse', 'Forge', 'Greenhouse', 'OldMill', 'Overworld', 'Watchtower'],
  );
  for (const [key, loc] of hollow) {
    assert.ok(loc instanceof HollowLocation, `${key} must be a HollowLocation`);
    assert.ok(loc.map !== null, `${key} must carry a map for the collision core`);
    assert.ok(loc.width > 0 && loc.height > 0, `${key} must have dimensions`);
  }
});

check('the fourteen topology locations register beside the mine; one outdoors, twelve interiors', () => {
  assert.equal(registry.size, 14); // Overworld + twelve interiors + the Mine entrance
  assert.ok(registry.has('Mine'));
  assert.ok(mine.map !== null); // the entrance compiled its template
  assert.equal(hollow.get(OVERWORLD_KEY).isOutdoors, true, 'the Overworld is outdoors');
  for (const key of INTERIOR_KEYS) {
    assert.equal(hollow.get(key).isOutdoors, false, `${key} is an interior`);
  }
});

check('the unified Overworld is 120 x 96 tiles and the legacy zone origins sit inside it', () => {
  assert.equal(overworld.width, OVERWORLD_WIDTH);
  assert.equal(overworld.height, OVERWORLD_HEIGHT);
  assert.equal(OVERWORLD_WIDTH, 120);
  assert.equal(OVERWORLD_HEIGHT, 96);
  // The three legacy regions (Homestead / Crossroads / DeepWoods) are pure translations now.
  const L = OVERWORLD_LANDMARKS;
  assert.equal(overworld.tileAt(L.porch.x, L.porch.y), TILE_TYPE.PATH); // legacy Homestead (24,11) -> (28,13)
  assert.equal(overworld.tileAt(L.streetlamp.x, L.streetlamp.y + 1), TILE_TYPE.PATH); // legacy street row 16 -> 54
  assert.equal(overworld.tileAt(L.beacon1.x, L.beacon1.y), TILE_TYPE.GRASS);
});

// ---------------------------------------------------------------------------
// The warp graph — every edge resolves, lands walkable, never chains
// ---------------------------------------------------------------------------

check('every warp target resolves to a registered location (29 edges closed, 25 with the highway open)', () => {
  let warps = 0;
  for (const [key, loc] of hollow) {
    for (const warp of loc.warps.values()) {
      warps++;
      assert.ok(registry.has(warp.key), `${key} warp (${warp.tx},${warp.ty}) targets unregistered key '${warp.key}'`);
    }
  }
  // Closed: Overworld 17 (12 building door warps + 1 Mine Entrance Arch + 4 mist loop warps) +
  // 12 interior exit doors = 29.
  assert.equal(warps, 29, `expected 29 warp edges on the closed world, found ${warps}`);

  const openWorld = buildHollowWorld({ highwayOpen: true }).locations;
  let openWarps = 0;
  for (const loc of openWorld.values()) openWarps += loc.warps.size;
  assert.equal(openWarps, 25, `expected 25 warp edges with the highway open, found ${openWarps}`);
});

check('every building door is enterable: 12 door warps, one per building, each to its own interior', () => {
  const doors = [];
  for (const [tx, ty, warp] of [...overworld.warps.values()].map((w) => [w.tx, w.ty, w])) {
    if (overworld.tileAt(tx, ty) === TILE_TYPE.DOOR) doors.push(warp);
  }
  assert.equal(doors.length, 12, `expected 12 enterable doors on the Overworld, found ${doors.length}`);
  const targets = new Set();
  for (const warp of doors) {
    const interior = hollow.get(warp.key);
    assert.ok(interior, `door (${warp.tx},${warp.ty}) warps to missing interior '${warp.key}'`);
    assert.equal(interior.isOutdoors, false, `${warp.key} must be an interior`);
    assert.equal(overworld.interactableAt(warp.tx, warp.ty)?.kind, 'door', `door (${warp.tx},${warp.ty}) must be a door interactable`);
    assert.equal(targets.has(warp.key), false, `${warp.key} is the target of two doors`);
    targets.add(warp.key);
    // The interior's arrival sits two tiles north of its bottom-wall exit door, facing UP, on a
    // walkable tile that is not itself a warp (the cushion against enter -> exit chaining).
    const exit = interior.warps.get(`${warp.x},${interior.height - 1}`);
    assert.ok(exit, `${warp.key} must carry its exit warp on the bottom-wall door (${warp.x},${interior.height - 1})`);
    assert.equal(exit.key, OVERWORLD_KEY, `${warp.key}'s exit door must return to the Overworld`);
    assert.equal(interior.interactableAt(warp.x, interior.height - 1)?.kind, 'door', `${warp.key}'s exit tile is a door`);
    assert.equal(warp.y, interior.height - 3, `${warp.key} must land two tiles north of its exit door`);
    assert.equal(warp.x, exit.tx, `${warp.key}'s arrival column is the door column`);
    assert.equal(warp.facing, FACING.UP, `${warp.key} must land facing UP into the room`);
    assert.equal(interior.warpAt(warp.x, warp.y), null, `${warp.key} arrival tile must not be a warp`);
    assert.equal(interior.isCollidingPosition(probe(warp.x, warp.y), parkedFarmer()), false, `${warp.key} arrival tile must be walkable`);
    // The far side of the same coin: the interior's exit lands on the exterior landing tile in
    // front of that door, walkable and not itself a warp.
    const landing = overworld.warpAt(exit.x, exit.y);
    assert.equal(landing, null, `${warp.key} exit landing (${exit.x},${exit.y}) must not be a warp tile`);
    assert.equal(overworld.isCollidingPosition(probe(exit.x, exit.y), parkedFarmer()), false, `${warp.key} exit landing (${exit.x},${exit.y}) must be walkable`);
  }
  assert.equal(targets.size, INTERIOR_KEYS.length, 'every interior has exactly one enterable door');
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

check('the Mine Entrance Arch warps to the Mine lobby; its landing is beside the arch, never on it', () => {
  const arch = OVERWORLD_LANDMARKS.mineArch;
  const landing = OVERWORLD_LANDMARKS.mineLanding;
  const warp = overworld.warpAt(arch.x, arch.y);
  assert.ok(warp, 'the arch tile must carry a warp');
  assert.equal(warp.key, 'Mine');
  assert.equal(warp.x, 14);
  assert.equal(warp.y, 3);
  const farmer = parkedFarmer();
  assert.equal(overworld.isCollidingPosition(probe(landing.x, landing.y), farmer), false, 'mineLanding must be walkable');
  assert.equal(overworld.warpAt(landing.x, landing.y), null, 'mineLanding must not be a warp tile');
  assert.equal(arch.x, landing.x);
  assert.equal(arch.y, landing.y + 1, 'the landing sits directly north of the arch');
});

check('the boot landing and the loop-warp landing are walkable and not warp tiles', () => {
  const farmer = parkedFarmer();
  for (const landing of [OVERWORLD_START, OVERWORLD_LOOP_LANDING]) {
    assert.equal(landing.key, OVERWORLD_KEY);
    assert.equal(
      overworld.isCollidingPosition(probe(landing.x, landing.y), farmer),
      false,
      `landing ${landing.key} (${landing.x},${landing.y}) must be walkable`,
    );
    assert.equal(overworld.warpAt(landing.x, landing.y), null, 'a landing must not be a warp (no chain on arrival)');
  }
  // The fresh-run spawn is at the SE Crash Site beside the Fallen Tree; the Loop Warp lands on
  // the NW highway entrance.
  assert.equal(OVERWORLD_START.x, OVERWORLD_LANDMARKS.start.x);
  assert.equal(OVERWORLD_LOOP_LANDING.x, OVERWORLD_LANDMARKS.loopLanding.x);
});

// ---------------------------------------------------------------------------
// The border rule — a solid ring, carved to walkable openings only where a mouth lives
// ---------------------------------------------------------------------------

check('the Overworld perimeter ring is solid WALL all the way round (no walk-off openings)', () => {
  const farmer = parkedFarmer();
  for (const [tx, ty] of perimeterTiles(overworld)) {
    const type = overworld.tileAt(tx, ty);
    const blocked = overworld.isCollidingPosition(probe(tx, ty), farmer);
    assert.equal(type, TILE_TYPE.WALL, `Overworld perimeter (${tx},${ty}) must be WALL, got ${type}`);
    assert.equal(blocked, true, `Overworld perimeter wall (${tx},${ty}) must block — out-of-bounds is legal, the ring is not`);
  }
  // Walking off the map never collides by itself (the collision core allows out-of-bounds), so the
  // ring is what keeps the farmer in: every ring tile blocks, including the old mouth spots.
  for (const [tx, ty] of [[0, 5], [0, 6], [80, 95], [81, 95]]) {
    assert.equal(overworld.isCollidingPosition(probe(tx, ty), farmer), true, `ring (${tx},${ty}) must block`);
  }
});

check('each interior ring is solid WALL except its one south DOOR, which carries the exit warp', () => {
  const farmer = parkedFarmer();
  for (const key of INTERIOR_KEYS) {
    const loc = hollow.get(key);
    for (const [tx, ty] of perimeterTiles(loc)) {
      const type = loc.tileAt(tx, ty);
      const blocked = loc.isCollidingPosition(probe(tx, ty), farmer);
      if (type === TILE_TYPE.DOOR) {
        assert.equal(blocked, false, `${key} door (${tx},${ty}) must be walkable`);
        assert.ok(loc.warpAt(tx, ty), `${key} door (${tx},${ty}) must carry a warp`);
        assert.equal(ty, loc.height - 1, `${key}: the only ring opening is the south door`);
      } else {
        assert.equal(type, TILE_TYPE.WALL, `${key} perimeter (${tx},${ty}) must be WALL, got ${type}`);
        assert.equal(blocked, true, `${key} perimeter wall (${tx},${ty}) must block`);
      }
    }
  }
});

check('each interior has one south door warping to a walkable Overworld porch', () => {
  const farmer = parkedFarmer();
  for (const key of INTERIOR_KEYS) {
    const loc = hollow.get(key);
    const doors = [...loc.warps.values()].filter((w) => w.ty === loc.height - 1);
    assert.equal(doors.length, 1, `${key} must have exactly one south door warp`);
    const door = doors[0];
    assert.equal(door.key, OVERWORLD_KEY, `${key} door must lead to the Overworld, got '${door.key}'`);
    const target = registry.get(door.key);
    assert.equal(target.isOutdoors, true, `${key} door must land outdoors`);
    assert.equal(
      target.isCollidingPosition(probe(door.x, door.y), farmer),
      false,
      `${key} door lands on ${door.key} (${door.x},${door.y}), which is not walkable`,
    );
    assert.equal(target.warpAt(door.x, door.y), null, `${key} door landing must not be another warp`);
  }
  // The five porches are the OVERWORLD_LANDMARKS landings translated from the legacy doors.
  const L = OVERWORLD_LANDMARKS;
  for (const [key, landing] of [
    ['Farmhouse', L.porch], ['Forge', L.forgeLanding], ['Apothecary', L.apothecaryLanding],
    ['Diner', L.dinerLanding], ['Watchtower', L.watchtowerLanding],
  ]) {
    const door = [...hollow.get(key).warps.values()].find((w) => w.ty === hollow.get(key).height - 1);
    assert.equal(door.x, landing.x, `${key} exit x`);
    assert.equal(door.y, landing.y, `${key} exit y`);
  }
});

// ---------------------------------------------------------------------------
// MIST — walkable like grass, the SE roadblock mist doubles as the loop warp's trigger
// ---------------------------------------------------------------------------

check('the SE Crash Site mist triggers the fade Loop Warp back onto the NW highway entrance', () => {
  const farmer = parkedFarmer();
  for (const t of OVERWORLD_LOOP_WARP.triggerTiles) {
    assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.MIST, `mist (${t.x},${t.y}) must be MIST`);
    assert.equal(overworld.map.getTile(LAYER.BACK, t.x, t.y), null, `mist (${t.x},${t.y}) must read null`);
    assert.equal(
      overworld.isCollidingPosition(probe(t.x, t.y), farmer),
      false,
      `mist (${t.x},${t.y}) must be walkable — step in and the loop takes you back`,
    );
    const warp = overworld.warpAt(t.x, t.y);
    assert.ok(warp, `mist (${t.x},${t.y}) must carry the loop warp`);
    assert.equal(warp.fade, true, 'the loop warp must fade');
    assert.equal(warp.key, OVERWORLD_KEY);
    assert.equal(warp.x, OVERWORLD_LOOP_LANDING.x);
    assert.equal(warp.y, OVERWORLD_LOOP_LANDING.y);
  }
});

check('the glade rim is MIST and walkable; Beacon #2 stands inside it unlit', () => {
  const farmer = parkedFarmer();
  const g = OVERWORLD_LANDMARKS.glade;
  assert.equal(overworld.tileAt(g.x0, g.y0), TILE_TYPE.MIST, 'the glade rim must be MIST');
  assert.equal(overworld.map.getTile(LAYER.BACK, g.x0, g.y0), null, 'glade mist must read null');
  assert.equal(overworld.isCollidingPosition(probe(g.x0, g.y0), farmer), false, 'the glade mist must be walkable');
  assert.equal(overworld.getObjectAt(OVERWORLD_LANDMARKS.beacon2.x, OVERWORLD_LANDMARKS.beacon2.y)?.kind, 'beacon');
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
  // The twelve enterable building exteriors: the farmhouse, the Forge, the Apothecary, the Diner,
  // the Watchtower, the Clinic, the Church, the Colony House, the Greenhouse, the two log cabins
  // and the Old Mill.
  assert.equal(footprints, 12, `expected the twelve building exteriors, found ${footprints}`);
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
    // (0, 0) is ring WALL in every location — no opening touches a corner.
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
  // The other half: the Homestead pond (legacy (37,26) -> overworld (41,28)) is still water and refills.
  assert.equal(overworld.tileAt(41, 28), TILE_TYPE.WATER, 'the pond centre must be WATER');
  assert.equal(
    overworld.canRefillWateringCanOnTile(41, 28),
    true,
    'the pond must still refill the can',
  );
});

check('Q-166: scenery trees and rocks carry the axe/pickaxe seams; the Fallen Tree and closed firebreak are fog-bound', () => {
  const ow = buildHollowWorld().locations.get(OVERWORLD_KEY);
  // A Homestead scenery tree (stamped by zone translation) points at the overworld for its tool
  // seams, and carries the mature-tree surface Axe's object arm duck-types.
  const tree = ow.getObjectAt(8, 14);
  assert.equal(tree?.kind, 'tree');
  assert.equal(tree.location, ow, 'a stamped tree must target the overworld for debris/removal');
  assert.equal(tree.type, 'Tree');
  assert.equal(tree.health, TREE_PROP_HEALTH);
  assert.equal(tree.stump, false);
  assert.equal(tree.locked, false);
  // A scenery rock carries the Pickaxe stone-arm surface, and the axe must not catch it.
  const rock = ow.getObjectAt(27, 2);
  assert.equal(rock?.kind, 'rock');
  assert.equal(rock.location, ow);
  assert.equal(rock.isBreakableStone(), true);
  assert.equal(rock.minutesUntilReady, ROCK_PROP_HEALTH);
  assert.equal(rock.name, 'Stone');
  assert.equal(rock.type, undefined, 'the axe object arm must not catch a rock prop');
  // Scatter rocks (outside the legacy regions) carry the same surface.
  const scatterRock = [...ow.objects.values()].find((o) => o.kind === 'rock' && o.tx !== 27 && o.ty !== 2);
  assert.ok(scatterRock, 'the forest scatter plants breakable rocks');
  assert.equal(scatterRock.location, ow);
  assert.equal(scatterRock.isBreakableStone(), true);
  // The pickaxe never chops a tree; the stone axe takes 1 health per hit, fells into a 5-health
  // stump (with wood + sap debris) on the 10th hit, and answers true (remove) on the stump's 5th.
  const axe = { toolType: 'Axe', upgradeLevel: 0, lastUser: null };
  const pick = { toolType: 'Pickaxe', upgradeLevel: 0, lastUser: null };
  assert.equal(tree.performToolAction(pick), false);
  assert.equal(tree.health, TREE_PROP_HEALTH, 'a pickaxe swing does not chop a tree prop');
  assert.equal(tree.performToolAction(axe), false);
  assert.equal(tree.health, TREE_PROP_HEALTH - 1, 'one stone-axe hit takes one health off the tree');
  for (let i = 0; i < 8; i++) assert.equal(tree.performToolAction(axe), false);
  assert.equal(tree.health, 1);
  assert.equal(tree.stump, false);
  assert.equal(tree.performToolAction(axe), false, 'the felling hit leaves the stump prop on the map');
  assert.equal(tree.stump, true);
  assert.equal(tree.felled, true);
  assert.equal(tree.health, TREE_PROP_STUMP_HEALTH);
  assert.ok(ow.debris.some((d) => d.itemId === '(O)388'), 'the fall scatters wood resource debris');
  assert.ok(ow.debris.some((d) => d.itemId === '(O)92'), 'the fall scatters tree sap debris');
  for (let i = 0; i < 4; i++) assert.equal(tree.performToolAction(axe), false);
  assert.equal(tree.performToolAction(axe), true, "the stump's last hit asks Axe to remove the prop");
  // The Fallen Tree and the closed-world firebreak are fog-bound: no tool damages them.
  const fallen = ow.getObjectAt(OVERWORLD_LANDMARKS.fallenTree.x, OVERWORLD_LANDMARKS.fallenTree.y);
  assert.equal(fallen?.locked, true, 'the Fallen Tree is fog-bound');
  assert.equal(fallen.performToolAction(axe), false);
  assert.equal(fallen.health, TREE_PROP_HEALTH, 'the Fallen Tree takes no axe damage');
  for (let ty = 83; ty <= 94; ty++) {
    for (const tx of [OVERWORLD_LANDMARKS.fallenTree.x, OVERWORLD_LANDMARKS.fallenTree.x + 3]) {
      if (tx === OVERWORLD_LANDMARKS.fallenTree.x && ty === OVERWORLD_LANDMARKS.fallenTree.y) continue;
      const flank = ow.getObjectAt(tx, ty);
      assert.equal(flank?.kind, 'tree');
      assert.equal(flank.locked, true, `closed-world firebreak tree (${tx},${ty}) must be fog-bound`);
    }
  }
  // An open-highway build plants the firebreak choppable and leaves no Fallen Tree.
  const open = buildHollowWorld({ highwayOpen: true }).locations.get(OVERWORLD_KEY);
  assert.equal(open.getObjectAt(OVERWORLD_LANDMARKS.fallenTree.x, OVERWORLD_LANDMARKS.fallenTree.y), null);
  for (let ty = 83; ty <= 94; ty++) {
    for (const tx of [OVERWORLD_LANDMARKS.fallenTree.x, OVERWORLD_LANDMARKS.fallenTree.x + 3]) {
      if (tx === OVERWORLD_LANDMARKS.fallenTree.x && ty === OVERWORLD_LANDMARKS.fallenTree.y) continue;
      assert.equal(open.getObjectAt(tx, ty)?.locked, false, `open-world firebreak tree (${tx},${ty}) unlocks`);
    }
  }
  // The runtime highway flip unlocks the firebreak in place; its trees then take axe damage.
  applyHighwayState(ow, true);
  const opened = ow.getObjectAt(OVERWORLD_LANDMARKS.fallenTree.x + 3, 88);
  assert.equal(opened?.locked, false, 'applyHighwayState(true) unlocks the firebreak');
  assert.equal(opened.performToolAction(axe), false);
  assert.equal(opened.health, TREE_PROP_HEALTH - 1, 'an unlocked firebreak tree takes axe damage');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
