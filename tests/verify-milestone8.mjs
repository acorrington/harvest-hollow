/**
 * verify-milestone8.mjs — Milestone 8 checks: the closer camera & FOV policy, the unified
 * 120 x 96 Overworld (origin translation, highway, Loop Warp, Mine Entrance Arch, landmarks),
 * viewport light culling, unified light/safety coordinates, region-aware night spawns and the
 * v5 -> v6 save migration (including v6 overworld terrain-feature persistence).
 *
 * Pure / headless: every module under test is Node-safe (overworld.js and overworldMigration.js
 * are js/ leaves; hollowWorld.js bakes terrain only when `document` exists; viewPolicy.js and
 * culling.js are pure; the serializer and ruleset factories run without a DOM).
 */

import assert from 'node:assert/strict';

import {
  OVERWORLD_KEY,
  OVERWORLD_WIDTH,
  OVERWORLD_HEIGHT,
  OVERWORLD_ORIGINS,
  OVERWORLD_ZONE_SIZES,
  OVERWORLD_LANDMARKS as L,
  OVERWORLD_START,
  OVERWORLD_PORCH_LANDING,
  OVERWORLD_LOOP_WARP,
  OVERWORLD_LOOP_LANDING,
  OVERWORLD_STATIC_LIGHTS,
  OVERWORLD_BEACON_LIGHTS,
  OVERWORLD_PERK_LIGHTS,
  OVERWORLD_HIGHWAY_EXIT,
  OVERWORLD_MOON_BLOOM_FORAGE_SPOTS,
  OVERWORLD_GHOST_CAP_FORAGE_SPOTS,
  OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS,
  legacyZoneOf,
  legacyToOverworldTile,
  legacyToOverworldPoint,
  overworldRegionAt,
  overworldZoneRect,
  isHighwayExitTile,
  gladeBorderTiles,
} from '../js/world/overworld.js';
import { migrateV5ToV6, OVERWORLD_SAVE_VERSION } from '../js/world/overworldMigration.js';
import { buildHollowWorld } from '../games/harvest-hollow/world/hollowWorld.js';
import { TILE_TYPE, SIM_TILE, SEED_FOR_TOOL } from '../games/harvest-hollow/constants.js';
import {
  clampShakeOffset,
  computeZoomPlan,
  stepZoom,
  zoomFloorFor,
  autoScaleFor,
  tilesVisible,
  K_MIN,
  K_MAX,
  ZOOM_OUT_FACTOR,
} from '../games/harvest-hollow/render/viewPolicy.js';
import {
  lightsInViewport,
  lightInViewport,
  tileRectInViewport,
  LIGHT_CULL_MARGIN_TILES,
} from '../games/harvest-hollow/render/culling.js';
import { createLightRegistry, seedStaticLight, placeLight, getSafetyState } from '../js/lighting/LightRegistry.js';
import { getNightSpawnPlan, NIGHT1_RAIL } from '../js/monsters/nightSpawnPlan.js';
import { stardewDemoRuleset } from '../games/harvest-hollow/ruleset/index.js';
import { SAVE_GAME_VERSION, SAVE_GAME_TAG } from '../games/harvest-hollow/ruleset/serializer.js';
import { GameSession } from '../engine/GameSession.js';
import { Farmer } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';
import { HoeDirt } from '../js/terrain/HoeDirt.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (err) {
    results.push(`FAIL  ${name}\n      ${err.message}`);
  }
}

const { locations: hollow } = buildHollowWorld();
const overworld = hollow.get(OVERWORLD_KEY);

/** A farmer-shaped probe parked far off the map, the verify-engine/verify-hollow-world stand-in. */
const PARK = -4096;
const park = {
  isFarmer: true,
  pollInput() {},
  speed: 2,
  addedSpeed: 0,
  position: { x: PARK, y: PARK },
  getBoundingBox() { return { x: PARK, y: PARK, width: 12, height: 8 }; },
  update() {},
};
/** A 12x8 box centred on tile (tx, ty) in the sim's 64 px space, so the probe asks one tile only. */
function probe(tx, ty) {
  return { x: tx * SIM_TILE + SIM_TILE / 2 - 6, y: ty * SIM_TILE + SIM_TILE / 2 - 4, width: 12, height: 8 };
}

// ---------------------------------------------------------------------------
// Section 1: the unified overworld definition (js/world/overworld.js)
// ---------------------------------------------------------------------------

check('Section 1: the overworld is 120 x 96 and the three legacy regions sit inside it without overlap', () => {
  assert.equal(OVERWORLD_WIDTH, 120);
  assert.equal(OVERWORLD_HEIGHT, 96);
  assert.equal(OVERWORLD_KEY, 'Overworld');
  assert.deepEqual(OVERWORLD_ORIGINS, {
    homestead: { x: 4, y: 2 },
    crossroads: { x: 52, y: 38 },
    woods: { x: 0, y: 56 },
  });
  assert.deepEqual(overworldZoneRect('homestead'), { x0: 4, y0: 2, x1: 51, y1: 37 });
  assert.deepEqual(overworldZoneRect('crossroads'), { x0: 52, y0: 38, x1: 95, y1: 69 });
  assert.deepEqual(overworldZoneRect('woods'), { x0: 0, y0: 56, x1: 51, y1: 95 });
  // Every region fits inside the map and no two overlap.
  const rects = ['homestead', 'crossroads', 'woods'].map(overworldZoneRect);
  for (const r of rects) {
    assert.ok(r.x0 >= 0 && r.y0 >= 0 && r.x1 < OVERWORLD_WIDTH && r.y1 < OVERWORLD_HEIGHT);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlap = a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
      assert.equal(overlap, false, 'the legacy regions must not overlap');
    }
  }
  assert.deepEqual(OVERWORLD_ZONE_SIZES.homestead, { width: 48, height: 36 });
  assert.deepEqual(OVERWORLD_ZONE_SIZES.crossroads, { width: 44, height: 32 });
  assert.deepEqual(OVERWORLD_ZONE_SIZES.woods, { width: 52, height: 40 });
});

check('Section 1: pure translation maps every legacy tile/pixel onto the overworld (origin offsets)', () => {
  assert.equal(legacyZoneOf('Homestead'), 'homestead');
  assert.equal(legacyZoneOf('Crossroads'), 'crossroads');
  assert.equal(legacyZoneOf('DeepWoods'), 'woods');
  assert.equal(legacyZoneOf('homestead'), 'homestead');
  assert.equal(legacyZoneOf('crossroads'), 'crossroads');
  assert.equal(legacyZoneOf('deep_woods'), 'woods');
  assert.equal(legacyZoneOf('Overworld'), null);
  assert.equal(legacyZoneOf('Mine'), null);
  assert.equal(legacyZoneOf('Forge'), null);

  assert.deepEqual(legacyToOverworldTile('Homestead', 24, 11), { key: OVERWORLD_KEY, tx: 28, ty: 13 });
  assert.deepEqual(legacyToOverworldTile('Crossroads', 22, 15), { key: OVERWORLD_KEY, tx: 74, ty: 53 });
  assert.deepEqual(legacyToOverworldTile('DeepWoods', 41, 33), { key: OVERWORLD_KEY, tx: 41, ty: 89 });
  assert.equal(legacyToOverworldTile('Mine', 1, 1), null);
  assert.deepEqual(legacyToOverworldPoint('Homestead', 64, 128), { x: 64 + 4 * 64, y: 128 + 2 * 64 });
  assert.equal(legacyToOverworldPoint('Mine', 64, 128), null);
  assert.deepEqual(legacyToOverworldTile('crossroads', 0, 16), { key: OVERWORLD_KEY, tx: 52, ty: 54 });

  assert.equal(overworldRegionAt(28, 13), 'homestead');
  assert.equal(overworldRegionAt(74, 53), 'crossroads');
  assert.equal(overworldRegionAt(41, 89), 'woods');
  assert.equal(overworldRegionAt(2, 11), null, 'the NW highway entrance is open corridor, not a region');
  assert.equal(overworldRegionAt(100, 90), null, 'the SE exit road is open corridor');
});

check('Section 1: landmarks, landings, lights and forage spots are the translated legacy coordinates', () => {
  assert.deepEqual(L.porch, { x: 28, y: 13 }); // legacy Homestead (24,11) + (4,2)
  assert.deepEqual(L.porchChest, { x: 26, y: 14 });
  assert.deepEqual(L.shippingBin, { x: 31, y: 14 });
  assert.deepEqual(L.beacon1, { x: 16, y: 33 }); // legacy (12,31)
  assert.deepEqual(L.beacon2, { x: 41, y: 89 }); // legacy DeepWoods (41,33) + (0,56)
  assert.deepEqual(L.streetlamp, { x: 74, y: 53 }); // legacy Crossroads (22,15) + (52,38)
  assert.deepEqual(L.forgeDoor, { x: 60, y: 48 });
  assert.deepEqual(L.apothecaryDoor, { x: 85, y: 48 });
  assert.deepEqual(L.dinerDoor, { x: 61, y: 59 });
  assert.deepEqual(L.watchtowerDoor, { x: 85, y: 59 });
  assert.deepEqual(L.clinicDoor, { x: 67, y: 46 });
  assert.deepEqual(L.churchDoor, { x: 76, y: 46 });
  assert.deepEqual(L.field, { x0: 12, y0: 22, x1: 21, y1: 29 }); // legacy (8..17, 20..27) + (4,2)
  assert.deepEqual(L.mineArch, { x: 28, y: 94 });
  assert.deepEqual(L.mineLanding, { x: 28, y: 93 });
  assert.equal(L.mineLanding.y + 1, L.mineArch.y, 'the landing is directly north of the arch');
  assert.deepEqual(L.fallenTree, { x: 79, y: 88 });
  assert.deepEqual(L.vanceExit, { x: 81, y: 90 });
  // Layout pass (closer to the From reference map): the tarn north-west of town, the Talisman Tome
  // clearing, the south-edge Farway Tree, the Colony House and its Greenhouse, and the town loop.
  assert.deepEqual(L.townPond, { x0: 53, y0: 30, x1: 58, y1: 35 });
  assert.deepEqual(L.talismanTome, { x: 62, y: 21 });
  assert.deepEqual(L.farwayTree, { x: 60, y: 91 });
  assert.deepEqual(L.colonyHouse, { x: 70, y: 25 });
  assert.deepEqual(L.colonyHouseLanding, { x: 70, y: 26 });
  assert.deepEqual(L.greenhouse, { x: 79, y: 24 });
  assert.deepEqual(L.greenhouseLanding, { x: 79, y: 25 });
  // The cabins and the town Clinic / Church: doors + the frontage tiles their interiors exit onto.
  assert.deepEqual(L.clinicDoor, { x: 67, y: 46 });
  assert.deepEqual(L.clinicLanding, { x: 67, y: 47 });
  assert.deepEqual(L.churchDoor, { x: 76, y: 46 });
  assert.deepEqual(L.churchLanding, { x: 76, y: 47 });
  assert.deepEqual(L.cabinOne, { x: 71, y: 10 });
  assert.deepEqual(L.cabinOneLanding, { x: 71, y: 11 });
  assert.deepEqual(L.cabinTwo, { x: 79, y: 12 });
  assert.deepEqual(L.cabinTwoLanding, { x: 79, y: 13 });
  // The east-woods destination: the Old Mill, its waterwheel and yard lamp, the millpond, and the
  // trail mouth / lake-shore end of the spill trail.
  assert.deepEqual(L.oldMill, { x: 108, y: 47 });
  assert.deepEqual(L.oldMillLanding, { x: 108, y: 48 });
  assert.deepEqual(L.millLamp, { x: 112, y: 47 });
  assert.deepEqual(L.millWheel, { x: 112, y: 44 });
  assert.deepEqual(L.millpond, { x0: 108, y0: 50, x1: 114, y1: 56 });
  assert.deepEqual(L.eastTrail, { x: 96, y: 54 });
  assert.deepEqual(L.lakeEastShore, { x: 96, y: 16 });
  assert.ok(L.oldMill.x > 95 && L.millLamp.x > 95 && L.lakeEastShore.x > 95, 'the mill landmarks sit in the east third');
  assert.deepEqual(L.townLoopLane, { x0: 53, y0: 50, x1: 94, y1: 51 });
  assert.deepEqual(L.townStreet, { x0: 52, y0: 54, x1: 95, y1: 55 });
  assert.deepEqual(L.townAvenue, { x0: 71, y0: 38, x1: 72, y1: 69 });
  assert.deepEqual(L.stoneCircle, { x: 38, y: 47 });
  assert.deepEqual(L.carGraveyard, { x: 58, y: 75 });
  // The town sits nearer the map centre than the old right-hand placement.
  assert.ok(L.streetlamp.x > 50 && L.streetlamp.x < 90 && L.streetlamp.y > 40 && L.streetlamp.y < 64);

  assert.equal(OVERWORLD_START.key, OVERWORLD_KEY);
  assert.deepEqual({ x: OVERWORLD_START.x, y: OVERWORLD_START.y }, L.start);
  assert.equal(OVERWORLD_START.x, 80);
  assert.equal(OVERWORLD_START.y, 87);
  assert.equal(OVERWORLD_START.facing, FACING.DOWN);
  assert.equal(OVERWORLD_LOOP_LANDING.x, L.loopLanding.x);
  assert.equal(OVERWORLD_LOOP_LANDING.y, L.loopLanding.y);
  assert.equal(L.loopLanding.x, 2);
  assert.equal(L.loopLanding.y, 11);
  assert.equal(OVERWORLD_PORCH_LANDING.x, L.porch.x);
  assert.equal(OVERWORLD_PORCH_LANDING.y, L.porch.y);

  // Static + beacon light coordinates: all on the Overworld, at the landmark tiles. The third
  // static is the Old Mill yard lamp (streetlamp kind, radius 7.0) in the east woods.
  assert.equal(OVERWORLD_STATIC_LIGHTS.length, 3);
  for (const light of OVERWORLD_STATIC_LIGHTS) assert.equal(light.key, OVERWORLD_KEY);
  assert.ok(OVERWORLD_STATIC_LIGHTS.some((l) => l.kind === 'porch' && l.x === L.porch.x && l.y === L.porch.y && l.radius === 7.0));
  assert.ok(OVERWORLD_STATIC_LIGHTS.some((l) => l.kind === 'streetlamp' && l.x === L.streetlamp.x && l.y === L.streetlamp.y && l.radius === 7.0));
  assert.ok(OVERWORLD_STATIC_LIGHTS.some((l) => l.kind === 'streetlamp' && l.x === L.millLamp.x && l.y === L.millLamp.y && l.radius === 7.0));
  assert.deepEqual(OVERWORLD_BEACON_LIGHTS.map((l) => [l.beaconId, l.key, l.x, l.y, l.radius]), [
    ['homestead', OVERWORLD_KEY, L.beacon1.x, L.beacon1.y, 7.5],
    ['woods', OVERWORLD_KEY, L.beacon2.x, L.beacon2.y, 7.5],
  ]);
  assert.equal(OVERWORLD_PERK_LIGHTS.length, 3);
  for (const lamp of OVERWORLD_PERK_LIGHTS) {
    assert.equal(lamp.key, OVERWORLD_KEY);
    assert.equal(overworldRegionAt(lamp.x, lamp.y) !== null, true, 'every perk lamp sits on the overworld regions');
  }

  // Forage spots: overworld tiles (legacy + origin), all inside the woods region.
  const expected = (legacyTx, legacyTy) => ({ tx: legacyTx + OVERWORLD_ORIGINS.woods.x, ty: legacyTy + OVERWORLD_ORIGINS.woods.y });
  assert.deepEqual(OVERWORLD_MOON_BLOOM_FORAGE_SPOTS, [expected(10, 12), expected(34, 26)]);
  assert.deepEqual(OVERWORLD_GHOST_CAP_FORAGE_SPOTS, [expected(13, 12), expected(36, 26)]);
  assert.deepEqual(OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS, [expected(20, 33), expected(34, 37)]);
  for (const spot of [...OVERWORLD_MOON_BLOOM_FORAGE_SPOTS, ...OVERWORLD_GHOST_CAP_FORAGE_SPOTS, ...OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS]) {
    assert.equal(overworldRegionAt(spot.tx, spot.ty), 'woods');
  }
});

// ---------------------------------------------------------------------------
// Section 2: the built overworld — highway, loop warp, mine arch, landmarks
// ---------------------------------------------------------------------------

check('Section 2: the highway is a connected NW -> SE road through the hill, the town and the Crash Site', () => {
  const road = (x, y) => assert.equal(overworld.tileAt(x, y), TILE_TYPE.PATH, `(${x},${y}) must be PATH`);
  road(1, 6); // the NW highway entry, just inside the west ring
  road(3, 14); // the NW diagonal down to the hill
  road(4, 20); // Homestead west gate
  road(16, 20); // through the upper hill (row 20 = legacy row 18 + origin)
  road(28, 20); // in front of the farmhouse apron
  road(51, 20); // Homestead east gate
  road(61, 29); // the long NE diagonal to town
  road(71, 38); // town north avenue top
  road(71, 45); // north avenue
  road(74, 50); // loop lane (north lane)
  road(88, 50); // town loop lane
  road(71, 52); // the avenue crossing the median
  road(74, 54); // main street
  road(88, 54);
  road(88, 55);
  road(52, 54); // Crossroads west gate
  road(95, 54); // Crossroads east gate
  road(53, 52); // town loop west connector
  road(54, 53);
  road(94, 52); // town loop east connector
  road(93, 53);
  road(71, 60); // south avenue below the main street
  road(71, 69); // town south exit
  road(75, 75); // the SE diagonal to the Crash Site
  road(80, 82); // Crash Site road column
  road(81, 85);
  road(81, 88); // the fresh-run spawn
  road(81, 94); // the exit road behind the mist
  // The outer boundary ring is sealed at both highway ends: the road meets the NW ring (the
  // mouth tiles (0,5)/(0,6) are WALL) and the exit road ends inside the SE ring (y = 95 WALL
  // even once the highway opens), so nothing can walk off the map.
  assert.equal(overworld.tileAt(0, 5), TILE_TYPE.WALL);
  assert.equal(overworld.tileAt(0, 6), TILE_TYPE.WALL);
  assert.equal(overworld.isCollidingPosition(probe(0, 5), park), true, 'the NW ring mouth blocks');
  assert.equal(overworld.tileAt(OVERWORLD_HIGHWAY_EXIT.x0, 95), TILE_TYPE.WALL);
  assert.equal(overworld.tileAt(OVERWORLD_HIGHWAY_EXIT.x1, 95), TILE_TYPE.WALL);
  assert.equal(overworld.isCollidingPosition(probe(OVERWORLD_HIGHWAY_EXIT.x0, 95), park), true, 'the SE ring edge blocks');
});

check('Section 2: the Loop Warp is the SE roadblock mist -> the NW highway entrance (not the old Homestead tile)', () => {
  assert.equal(OVERWORLD_LOOP_WARP.triggerTiles.length, 4);
  for (const t of OVERWORLD_LOOP_WARP.triggerTiles) {
    assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.MIST);
    const warp = overworld.warpAt(t.x, t.y);
    assert.equal(warp.key, OVERWORLD_KEY);
    assert.equal(warp.fade, true);
    assert.equal(warp.x, L.loopLanding.x);
    assert.equal(warp.y, L.loopLanding.y);
    assert.ok(warp.x < 20 && warp.y < 30, 'the loop lands at the NW highway entrance');
  }
  // The landing tile itself is on the NW highway road, walkable, and not a warp.
  assert.equal(overworld.tileAt(L.loopLanding.x, L.loopLanding.y), TILE_TYPE.PATH);
  assert.equal(overworld.isCollidingPosition(probe(L.loopLanding.x, L.loopLanding.y), park), false);
  assert.equal(overworld.warpAt(L.loopLanding.x, L.loopLanding.y), null);
  // The mist tiles sit directly north of the exit road and the Fallen Tree stands on the shoulder.
  assert.equal(overworld.getObjectAt(L.fallenTree.x, L.fallenTree.y)?.kind, 'tree');
});

check('Section 2: the Mine Entrance Arch warps to the Mine lobby; the landing and the old mine mouth are sane', () => {
  const warp = overworld.warpAt(L.mineArch.x, L.mineArch.y);
  assert.equal(warp.key, 'Mine');
  assert.equal(warp.x, 14);
  assert.equal(warp.y, 3);
  assert.equal(overworld.interactableAt(L.mineArch.x, L.mineArch.y)?.kind, 'mineArch');
  assert.equal(overworld.getObjectAt(L.mineArch.x, L.mineArch.y)?.kind, 'mineArch');
  // The legacy north mine opening (legacy Homestead 23,0 -> overworld (27,2)) is sealed by a boulder;
  // the tile below (27,3 = legacy 23,1) stays walkable grass for migrated v5 saves.
  assert.equal(overworld.getObjectAt(27, 2)?.kind, 'rock');
  assert.equal(overworld.tileAt(27, 3), TILE_TYPE.GRASS);
  assert.equal(overworld.getObjectAt(27, 3), null);
});

check('Section 2: the Fromville-inspired landmarks exist as props/stubs and the regions stay connected', () => {
  // Stone Circle: standing stones around the heart interactable.
  assert.equal(overworld.interactableAt(L.stoneCircle.x, L.stoneCircle.y)?.kind, 'stoneCircle');
  assert.ok([...overworld.objects.values()].some((o) => o.kind === 'standingStone'));
  // Car Graveyard: wrecks south of town.
  assert.ok([...overworld.objects.values()].some((o) => o.kind === 'carWreck'));
  assert.equal(overworld.interactableAt(L.carGraveyard.x, L.carGraveyard.y + 1)?.kind, 'carWreck');
  // Bottle Tree: north.
  assert.equal(overworld.getObjectAt(L.bottleTree.x, L.bottleTree.y)?.kind, 'bottleTree');
  assert.equal(overworld.interactableAt(L.bottleTree.x, L.bottleTree.y)?.kind, 'bottleTree');
  // Talisman Tome (north-centre standing-stone ring) and the Farway Tree (south edge).
  assert.equal(overworld.interactableAt(L.talismanTome.x, L.talismanTome.y)?.kind, 'talismanTome');
  assert.ok([...overworld.objects.values()].filter((o) => o.kind === 'standingStone').length >= 14, 'the Stone Circle + Talisman Tome ring stones');
  assert.equal(overworld.interactableAt(L.farwayTree.x, L.farwayTree.y)?.kind, 'farwayTree');
  assert.equal(overworld.getObjectAt(L.farwayTree.x, L.farwayTree.y)?.kind, 'bottleTree');
  // The north-west-of-town tarn (water, refillable).
  assert.equal(overworld.tileAt(55, 32), TILE_TYPE.WATER);
  assert.equal(overworld.canRefillWateringCanOnTile(55, 32), true, 'the town tarn refills the watering can');
  // Log cabins: two enterable WALL+DOOR buildings in the NE clearing; each door warps to its own
  // interior (CabinOne / CabinTwo) and the landing below the door is walkable, non-warp grass.
  for (const [name, door, landing, key] of [
    ['First cabin', L.cabinOne, L.cabinOneLanding, 'CabinOne'],
    ['Second cabin', L.cabinTwo, L.cabinTwoLanding, 'CabinTwo'],
  ]) {
    assert.equal(overworld.tileAt(door.x, door.y), TILE_TYPE.DOOR, `${name} door must be a DOOR tile`);
    assert.equal(overworld.interactableAt(door.x, door.y)?.kind, 'door', `${name} door is a door interactable`);
    assert.equal(overworld.warpAt(door.x, door.y)?.key, key, `${name} door warps to ${key}`);
    assert.equal(overworld.tileAt(landing.x, landing.y), TILE_TYPE.GRASS, `${name} landing is walkable grass`);
    assert.equal(overworld.warpAt(landing.x, landing.y), null, `${name} landing is not a warp`);
  }
  // From-map named buildings: the Clinic & Church inside the town block, the Colony House & its
  // Greenhouse north of town — each enterable through a door warp to its own interior.
  for (const [name, p, landing, key, landingTile] of [
    ['Clinic', L.clinicDoor, L.clinicLanding, 'Clinic', TILE_TYPE.PATH],
    ['Church', L.churchDoor, L.churchLanding, 'Church', TILE_TYPE.PATH],
    ['Colony House', L.colonyHouse, L.colonyHouseLanding, 'ColonyHouse', TILE_TYPE.PATH],
    ['Greenhouse', L.greenhouse, L.greenhouseLanding, 'Greenhouse', TILE_TYPE.GRASS],
  ]) {
    assert.equal(overworld.tileAt(p.x, p.y), TILE_TYPE.DOOR, `${name} door must be a DOOR tile`);
    assert.equal(overworld.warpAt(p.x, p.y)?.key, key, `${name} door warps to ${key}`);
    assert.equal(overworld.interactableAt(p.x, p.y)?.kind, 'door', `${name} door is a door interactable`);
    assert.equal(overworld.tileAt(p.x, p.y - 1), TILE_TYPE.WALL, `${name} wall above the door`);
    assert.equal(overworld.tileAt(landing.x, landing.y), landingTile, `${name} landing tile`);
    assert.equal(overworld.warpAt(landing.x, landing.y), null, `${name} landing is not a warp`);
  }
  assert.equal(overworld.tileAt(L.clinicDoor.x - 2, L.clinicDoor.y - 3), TILE_TYPE.WALL, 'the Clinic footprint is solid');
  assert.equal(overworld.tileAt(L.churchDoor.x, L.churchDoor.y - 3), TILE_TYPE.WALL, 'the Church footprint is solid');
  assert.equal(overworld.tileAt(L.colonyHouse.x - 2, L.colonyHouse.y - 4), TILE_TYPE.WALL, 'the Colony House footprint is solid');
  assert.equal(overworld.tileAt(L.greenhouse.x, L.greenhouse.y - 2), TILE_TYPE.WALL, 'the Greenhouse footprint is solid');

  // The east-woods destination — the Old Mill: an enterable WALL+DOOR house (footprint 105..111 x
  // 41..47, door (108,47) -> the OldMill interior), a timber waterwheel on its east wall, the
  // yard lamp beside the door, the millpond south-east of the yard, and the trail that leaves the
  // town's east gate.
  assert.equal(overworld.tileAt(L.oldMill.x, L.oldMill.y), TILE_TYPE.DOOR, 'the Old Mill door must be a DOOR tile');
  assert.equal(overworld.warpAt(L.oldMill.x, L.oldMill.y)?.key, 'OldMill', 'the Old Mill door warps to the OldMill interior');
  assert.equal(overworld.interactableAt(L.oldMill.x, L.oldMill.y)?.kind, 'door', 'the Old Mill door is a door interactable');
  assert.equal(overworld.tileAt(L.oldMillLanding.x, L.oldMillLanding.y), TILE_TYPE.PATH, 'the Old Mill landing is the yard frontage');
  assert.equal(overworld.warpAt(L.oldMillLanding.x, L.oldMillLanding.y), null, 'the Old Mill landing is not a warp');
  assert.equal(overworld.tileAt(L.oldMill.x, L.oldMill.y - 1), TILE_TYPE.WALL, 'the Old Mill wall above the door is solid');
  for (const [tx, ty] of [[105, 41], [111, 41], [105, 47], [111, 47], [108, 44], [109, 46]]) {
    assert.equal(overworld.tileAt(tx, ty), TILE_TYPE.WALL, `the Old Mill footprint (${tx},${ty}) is solid`);
  }
  assert.equal(overworld.getObjectAt(L.millWheel.x, L.millWheel.y)?.kind, 'waterwheel');
  assert.equal(overworld.interactableAt(L.millWheel.x, L.millWheel.y)?.kind, 'waterwheel');
  assert.equal(overworld.getObjectAt(L.millLamp.x, L.millLamp.y)?.kind, 'lamp');
  assert.equal(overworld.interactableAt(L.millLamp.x, L.millLamp.y)?.kind, 'lamp');
  assert.equal(overworld.tileAt(111, 53), TILE_TYPE.WATER, 'the millpond centre is WATER');
  assert.equal(overworld.canRefillWateringCanOnTile(111, 53), true, 'the millpond refills the watering can');
  assert.equal(overworld.tileAt(108, 50), TILE_TYPE.GRASS, 'the millpond corners are rounded back to grass');
  assert.equal(overworld.tileAt(114, 56), TILE_TYPE.GRASS, 'the millpond south-east corner is rounded back to grass');
  // The east trail: east gate -> north-east bend -> mill frontage (door landing + lamp) -> north
  // up column 115 -> west along row 16 to the lake's east shore.
  for (const [tx, ty] of [
    [96, 54], [98, 54], [100, 54], [102, 52], [104, 50], [105, 49], [105, 48], [108, 48], [112, 48],
    [114, 48], [115, 47], [115, 40], [115, 30], [115, 16], [105, 16], [96, 16],
  ]) {
    assert.equal(overworld.tileAt(tx, ty), TILE_TYPE.PATH, `east trail tile (${tx},${ty}) must be PATH`);
  }
  assert.equal(overworld.tileAt(95, 54), TILE_TYPE.PATH, 'the trail starts at the town east gate');
  assert.equal(overworld.interactableAt(L.lakeEastShore.x, L.lakeEastShore.y)?.kind, 'lakeShore');
  assert.ok([...overworld.objects.values()].some((o) => o.kind === 'waterwheel' && o.tx > 95), 'the waterwheel stands in the east woods');

  // Lake + ponds are water.
  assert.equal(overworld.tileAt(89, 16), TILE_TYPE.WATER);
  assert.equal(overworld.tileAt(10, 44), TILE_TYPE.WATER);
  // The forest scatter planted trees outside the regions, never inside them.
  const outsideTrees = [...overworld.objects.values()].filter((o) => o.kind === 'tree' && overworldRegionAt(o.tx, o.ty) === null && o.tx > 12);
  assert.ok(outsideTrees.length > 100, `expected a surrounding forest, found ${outsideTrees.length} scattered pines`);

  // Connectivity: flood-fill from the spawn (warp tiles are not crossed) reaches every landing,
  // gate and landmark approach.
  const passable = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= overworld.width || ty >= overworld.height) return false;
    return !overworld.isCollidingPosition(probe(tx, ty), park);
  };
  const seen = new Set();
  const queue = [[OVERWORLD_START.x, OVERWORLD_START.y]];
  seen.add(`${OVERWORLD_START.x},${OVERWORLD_START.y}`);
  while (queue.length) {
    const [x, y] = queue.shift();
    if (overworld.warpAt(x, y)) continue; // a step-on warp (the mist) teleports; never traverse through it
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const k = `${nx},${ny}`;
      if (seen.has(k) || !passable(nx, ny)) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  const standable = (p, name) => assert.ok(seen.has(`${p.x},${p.y}`), `${name} (${p.x},${p.y}) must be reachable on foot from the spawn`);
  standable(L.loopLanding, 'loop landing');
  standable(L.porch, 'porch');
  standable(L.mineLanding, 'mine landing');
  standable(L.forgeLanding, 'forge landing');
  standable(L.apothecaryLanding, 'apothecary landing');
  standable(L.dinerLanding, 'diner landing');
  standable(L.watchtowerLanding, 'watchtower landing');
  standable(L.stoneCircle, 'stone circle heart');
  standable(L.talismanTome, 'talisman tome heart');
  standable(L.clinicDoor, 'Clinic door');
  standable(L.churchDoor, 'Church door');
  standable(L.colonyHouse, 'Colony House door');
  standable(L.greenhouse, 'Greenhouse door');
  standable(L.oldMill, 'Old Mill door');
  standable(L.oldMillLanding, 'Old Mill door landing');
  standable(L.clinicLanding, 'Clinic landing');
  standable(L.churchLanding, 'Church landing');
  standable(L.colonyHouseLanding, 'Colony House landing');
  standable(L.greenhouseLanding, 'Greenhouse landing');
  standable(L.cabinOneLanding, 'first cabin landing');
  standable(L.cabinTwoLanding, 'second cabin landing');
  standable(L.lakeEastShore, 'lake east shore');
  standable({ x: 115, y: 30 }, 'the Old Mill spill trail');
  standable({ x: L.field.x0 + 1, y: L.field.y0 + 1 }, 'homestead field');
  standable({ x: 28, y: 93 }, 'mine landing via the woods trail');
  // Interactable-only landmarks (solid props) are reachable from at least one adjacent tile.
  const adjacentReachable = (p, name) => assert.ok(
    [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen.has(`${p.x + dx},${p.y + dy}`)),
    `${name} (${p.x},${p.y}) must have a reachable adjacent tile`,
  );
  adjacentReachable(L.porchChest, 'porch chest');
  adjacentReachable(L.shippingBin, 'shipping bin');
  adjacentReachable(L.beacon1, 'Beacon #1');
  adjacentReachable(L.beacon2, 'Beacon #2');
  adjacentReachable(L.streetlamp, 'streetlamp');
  adjacentReachable(L.bottleTree, 'Bottle Tree');
  adjacentReachable(L.farwayTree, 'Farway Tree');
  adjacentReachable(L.millLamp, 'Old Mill yard lamp');
  adjacentReachable(L.millWheel, 'Old Mill waterwheel');
});

check('Section 2: the Crash Site firebreak funnels the road into the mist — no grass bypass before Beacon #3', () => {
  const passable = (loc, tx, ty) => tx >= 0 && ty >= 0 && tx < loc.width && ty < loc.height
    && !loc.isCollidingPosition(probe(tx, ty), park);
  /** Flood from the spawn; with `avoidWarps` the warp tiles are never stepped on (no Loop Warp). */
  const flood = (loc, avoidWarps) => {
    const seen = new Set();
    const queue = [[OVERWORLD_START.x, OVERWORLD_START.y]];
    seen.add(`${OVERWORLD_START.x},${OVERWORLD_START.y}`);
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const k = `${nx},${ny}`;
        if (seen.has(k) || !passable(loc, nx, ny)) continue;
        if (avoidWarps && loc.warpAt(nx, ny)) continue; // stepping there would warp; not a way through
        seen.add(k);
        queue.push([nx, ny]);
      }
    }
    return seen;
  };
  const exitTiles = [];
  for (let tx = OVERWORLD_HIGHWAY_EXIT.x0; tx <= OVERWORLD_HIGHWAY_EXIT.x1; tx++) {
    for (let ty = OVERWORLD_HIGHWAY_EXIT.y0; ty <= OVERWORLD_HIGHWAY_EXIT.y1; ty++) exitTiles.push([tx, ty]);
  }

  // Closed world: both shoulders are solid firebreak trees for rows 83-94 (the Fallen Tree's own
  // tile excepted), and NO exit tile can be reached without stepping on the mist.
  for (let ty = 83; ty <= 94; ty++) {
    for (const tx of [79, 82]) {
      assert.ok(overworld.getObjectAt(tx, ty) != null, `firebreak (${tx},${ty}) must hold a solid prop`);
      assert.equal(overworld.isCollidingPosition(probe(tx, ty), park), true, `firebreak (${tx},${ty}) must block`);
    }
  }
  const closedReach = flood(overworld, true);
  for (const [tx, ty] of exitTiles) {
    assert.equal(closedReach.has(`${tx},${ty}`), false, `exit tile (${tx},${ty}) must be unreachable without crossing the Loop Warp`);
  }
  // The whole closed fog of war stays inside the ring: no walk-off beyond the map edge.
  for (const k of closedReach) {
    const [x, y] = k.split(',').map(Number);
    assert.ok(x >= 1 && y >= 1 && x <= OVERWORLD_WIDTH - 2 && y <= OVERWORLD_HEIGHT - 2, `reach ${k} must stay inside the ring`);
  }

  // Open world (Beacon #3 lit): the mist is PATH, the exit tiles are reachable on foot, and Vance's
  // post-win anchor (81,90) is a road tile just before the exit.
  const open = buildHollowWorld({ highwayOpen: true }).locations.get(OVERWORLD_KEY);
  const openReach = flood(open, true);
  for (const [tx, ty] of exitTiles) {
    assert.ok(openReach.has(`${tx},${ty}`), `open exit tile (${tx},${ty}) must be reachable`);
  }
  assert.equal(open.tileAt(L.vanceExit.x, L.vanceExit.y), TILE_TYPE.PATH, 'Vance exit spot is on the open road');
  assert.ok(openReach.has(`${L.vanceExit.x},${L.vanceExit.y}`), 'Vance exit spot is reachable on the open road');
  // Even open, the map edge stays sealed: the bottom ring row is WALL.
  for (let tx = OVERWORLD_HIGHWAY_EXIT.x0; tx <= OVERWORLD_HIGHWAY_EXIT.x1; tx++) {
    assert.equal(open.tileAt(tx, 95), TILE_TYPE.WALL);
    assert.equal(open.isCollidingPosition(probe(tx, 95), park), true);
  }
});

check('Section 2: the beacons live on the overworld and carry their own beaconId (no key-based inference)', () => {
  assert.equal(overworld.interactableAt(L.beacon1.x, L.beacon1.y)?.beaconId, 'homestead');
  assert.equal(overworld.interactableAt(L.beacon2.x, L.beacon2.y)?.beaconId, 'woods');
  assert.equal(overworld.getObjectAt(L.beacon1.x, L.beacon1.y)?.kind, 'beacon');
  assert.equal(overworld.getObjectAt(L.beacon2.x, L.beacon2.y)?.kind, 'beacon');
  // The glade fog ring tiles are all MIST while Beacon #2 is unlit, and the glade border list
  // matches the DeepWoods layout translated by the origin.
  for (const t of gladeBorderTiles()) assert.equal(overworld.tileAt(t.x, t.y), TILE_TYPE.MIST);
  assert.equal(gladeBorderTiles().length, 2 * (L.glade.x1 - L.glade.x0 + 1) + 2 * (L.glade.y1 - L.glade.y0 - 1));
});

// ---------------------------------------------------------------------------
// Section 3: closer camera, zoom-out floor and the shake clamp
// ---------------------------------------------------------------------------

check('Section 3: the closer camera targets 16 across (desktop) / 10 across (touch) with a raised floor', () => {
  const desktop = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine' });
  assert.ok(Math.abs(tilesVisible(1222, 1186, desktop.k).x - 16) < 1e-6);
  const phone = computeZoomPlan({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch' });
  assert.ok(Math.abs(tilesVisible(390, 844, phone.k).x - 10) < 1e-6);
  assert.equal(K_MIN, 2, '32 px/tile absolute floor (raised from 24)');
  assert.equal(K_MAX, 8, '128 px/tile ceiling (raised from 64 for the closer camera)');
  assert.equal(ZOOM_OUT_FACTOR, 0.65);
  // The zoom-out floor is viewport-relative: auto * 0.65 when that is above the absolute floor.
  const floor = zoomFloorFor({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine' });
  assert.ok(Math.abs(floor - autoScaleFor({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine' }) * 0.65) < 1e-9);
  const out = computeZoomPlan({ cssWidth: 1222, cssHeight: 1186, deviceClass: 'fine', userK: 1 });
  assert.equal(out.k, floor);
  const wide = tilesVisible(1222, 1186, out.k);
  assert.ok(wide.x < 26, `desktop zoom-out must stop well short of the 120-wide overworld (got ${wide.x.toFixed(1)} tiles)`);
  // On a phone the absolute floor wins (auto 2.44 * 0.65 = 1.58 < 2).
  const phoneFloor = zoomFloorFor({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch' });
  assert.equal(phoneFloor, K_MIN);
  const phoneOut = computeZoomPlan({ cssWidth: 390, cssHeight: 844, deviceClass: 'touch', userK: 0.5 });
  assert.equal(phoneOut.k, K_MIN);
  assert.ok(tilesVisible(390, 844, phoneOut.k).x < 13);
});

check('Section 3: stepZoom respects the passed floor (no dead-zone presses at the floor)', () => {
  const floor = 3.1;
  assert.deepEqual(stepZoom(floor, -1, floor), { userK: floor });
  assert.deepEqual(stepZoom(floor, 1, floor), { userK: floor * 1.25 });
  assert.deepEqual(stepZoom(7.5, 1, 3.1), { userK: K_MAX });
  assert.deepEqual(stepZoom(2.2, -1, 2), { userK: 2 });
  assert.deepEqual(stepZoom(5, 0, 3.1), { userK: 'auto' });
});

check('Section 3: clampShakeOffset keeps the shaken frame inside the map and leaves small maps alone', () => {
  const view = { logicalWidth: 320, logicalHeight: 180 }; // at pixelZoom 4 => 1280 x 720 world px
  const bounds = { width: OVERWORLD_WIDTH * SIM_TILE, height: OVERWORLD_HEIGHT * SIM_TILE }; // 7680 x 6144
  // Left edge: a positive offset would expose void on the left (visible left = x - offsetX < 0).
  const left = { x: 0, y: 0, offsetX: 6, offsetY: 6, pixelZoom: 4 };
  clampShakeOffset(left, bounds, view);
  assert.equal(left.offsetX, 0, 'positive x-shake at the left border is clamped away');
  assert.equal(left.offsetY, 0, 'positive y-shake at the top border is clamped away');
  const leftNeg = { x: 0, y: 0, offsetX: -6, offsetY: -6, pixelZoom: 4 };
  clampShakeOffset(leftNeg, bounds, view);
  assert.equal(leftNeg.offsetX, -6, 'a negative offset at the left border stays inside the map');
  // Right edge: the camera sits at mapW - 1280, so a negative offset exposes void on the right.
  const right = { x: bounds.width - 1280, y: bounds.height - 720, offsetX: -6, offsetY: -6, pixelZoom: 4 };
  clampShakeOffset(right, bounds, view);
  assert.equal(right.offsetX, 0);
  assert.equal(right.offsetY, 0);
  // Mid-map: the offset rides through untouched.
  const mid = { x: 3000, y: 2000, offsetX: 6, offsetY: -6, pixelZoom: 4 };
  clampShakeOffset(mid, bounds, view);
  assert.equal(mid.offsetX, 6);
  assert.equal(mid.offsetY, -6);
  // Small centred interior (14x10 tiles = 896 x 640 < 1280 x 720): the shake is never clamped.
  const interior = { x: (896 - 1280) / 2, y: (640 - 720) / 2, offsetX: 6, offsetY: -6, pixelZoom: 4 };
  clampShakeOffset(interior, { width: 896, height: 640 }, view);
  assert.equal(interior.offsetX, 6);
  assert.equal(interior.offsetY, -6);
  // The invariant itself: after the clamp the visible rectangle [x - offsetX, x - offsetX + w]
  // lies inside [0, map] on every border.
  for (const cam of [left, leftNeg, right]) {
    const visLeft = cam.x - cam.offsetX;
    const visTop = cam.y - cam.offsetY;
    assert.ok(visLeft >= 0 && visLeft + 1280 <= bounds.width, 'visible x-range inside the map');
    assert.ok(visTop >= 0 && visTop + 720 <= bounds.height, 'visible y-range inside the map');
  }
});

// ---------------------------------------------------------------------------
// Section 4: light/safety queries in unified coordinates + light culling
// ---------------------------------------------------------------------------

check('Section 4: static and beacon lights key on the Overworld and answer safety in unified tiles', () => {
  const registry = createLightRegistry();
  for (const l of OVERWORLD_STATIC_LIGHTS) seedStaticLight(registry, l.key, l.x, l.y, l.kind, l.radius);
  const night = 23 * 60; // night, well past the curfew and nightfall
  // The farmhouse porch (28,13) is absolute-safe; a far field-edge tile (20,30) is not.
  assert.deepEqual(getSafetyState(registry, OVERWORLD_KEY, L.porch.x, L.porch.y, { minute: night }), { safe: true, tier: 'absolute' });
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 20, 30, { minute: night }).tier, 'none');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 20, 30, { minute: night }).safe, false);
  // The town streetlamp (74,53) covers the street; a tile in the Homestead region is not covered.
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.streetlamp.x, L.streetlamp.y + 1, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 30, 26, { minute: night }).tier, 'none');
  // The Old Mill yard lamp (112,47) is the east woods' absolute-safe pocket: it covers the mill
  // door, the frontage and the pond's north shore, while the trail mouth stays uncovered.
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.millLamp.x, L.millLamp.y + 1, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.oldMill.x, L.oldMill.y, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 111, 53, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 99, 47, { minute: night }).tier, 'none', 'the trail mouth is outside the mill lamp');
  // A sealed light keyed to a legacy zone key no longer matches the unified location.
  seedStaticLight(registry, 'Homestead', L.beacon1.x, L.beacon1.y, 'beacon', 7.5);
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.beacon1.x, L.beacon1.y, { minute: night }).tier, 'none');
  // Seed the real Beacon #1 light (as rebuildWorldLights does when lit): its tile is absolute-safe
  // and a tile 3 away is inside the 7.5 radius; a tile 8 away is outside.
  seedStaticLight(registry, OVERWORLD_KEY, L.beacon1.x, L.beacon1.y, 'beacon', 7.5);
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.beacon1.x, L.beacon1.y, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.beacon1.x + 7, L.beacon1.y, { minute: night }).tier, 'absolute');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, L.beacon1.x + 8, L.beacon1.y, { minute: night }).tier, 'none');
  // Placed torch on the overworld: small tier at night; the tile still reads safe by day.
  placeLight(registry, { locationKey: OVERWORLD_KEY, x: 40, y: 40, kind: 'torch' });
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 40, 40, { minute: night }).tier, 'small');
  assert.equal(getSafetyState(registry, OVERWORLD_KEY, 40, 40, { minute: 12 * 60 }).safe, true);
  // Daytime at an uncovered tile: safe without any cover.
  assert.deepEqual(getSafetyState(registry, OVERWORLD_KEY, 5, 45, { minute: 12 * 60 }), { safe: true, tier: 'none' });
});

check('Section 4: lightsInViewport culls by tile-AABB + radius + margin (pure)', () => {
  const viewport = { x: 0, y: 0, width: 1024, height: 576 }; // 16 x 9 tiles at 64 px
  assert.equal(LIGHT_CULL_MARGIN_TILES, 2);
  const torchNear = { x: 8, y: 4, radius: 3 };
  const torchFar = { x: 40, y: 4, radius: 3 }; // 32 tiles away -> culled
  const streetlampEdge = { x: 17, y: 4, radius: 7.0 }; // 1 tile outside the right edge, radius 7 -> drawn
  const justOutsideMargin = { x: 20, y: 4, radius: 1 }; // centre 10.5 tiles from x=0 .. beyond 16+2 margin + radius 1 -> culled
  assert.equal(lightInViewport(torchNear, viewport, SIM_TILE, 2), true);
  assert.equal(lightInViewport(torchFar, viewport, SIM_TILE, 2), false);
  assert.equal(lightInViewport(streetlampEdge, viewport, SIM_TILE, 2), true, 'a big radius reaching the view is kept');
  assert.equal(lightInViewport(justOutsideMargin, viewport, SIM_TILE, 2), false);
  const filtered = lightsInViewport([torchNear, torchFar, streetlampEdge, justOutsideMargin], viewport, SIM_TILE, 2);
  assert.deepEqual(filtered, [torchNear, streetlampEdge]);
  // No viewport yet (first frame): keep everything rather than cull the whole scene.
  assert.deepEqual(lightsInViewport([torchNear, torchFar], null, SIM_TILE, 2), [torchNear, torchFar]);
  // A malformed light is kept, never crashing a frame.
  assert.equal(lightInViewport({ x: NaN, y: 0, radius: 3 }, viewport, SIM_TILE, 2), true);
  // Lit windows: rect AABB against the same grown viewport.
  assert.equal(tileRectInViewport({ x: 2, y: 2, w: 2, h: 2 }, viewport, SIM_TILE, 2), true);
  assert.equal(tileRectInViewport({ x: 60, y: 2, w: 2, h: 2 }, viewport, SIM_TILE, 2), false);
  assert.equal(tileRectInViewport({ x: 17, y: 0, w: 2, h: 2 }, viewport, SIM_TILE, 2), true, 'within the 2-tile margin');
  assert.equal(tileRectInViewport({ x: 19, y: 0, w: 2, h: 2 }, viewport, SIM_TILE, 2), false, 'beyond the margin');
  // The real overworld's lit windows: a far-off town window is culled when the farmer is at the porch.
  const porchViewport = { x: (L.porch.x - 8) * SIM_TILE, y: (L.porch.y - 5) * SIM_TILE, width: 16 * SIM_TILE, height: 9 * SIM_TILE };
  const visibleWindows = overworld.litWindows.filter((w) => tileRectInViewport(w, porchViewport, SIM_TILE, 2));
  assert.ok(visibleWindows.length > 0, 'the farmhouse windows are visible at the porch');
  assert.ok(visibleWindows.every((w) => overworldRegionAt(w.x, w.y) === 'homestead'), 'town/cabin windows are culled at the porch');
});

// ---------------------------------------------------------------------------
// Section 5: region-aware night spawn plan
// ---------------------------------------------------------------------------

check('Section 5: getNightSpawnPlan applies the Homestead rules only in the homestead region of the Overworld', () => {
  const night1 = (region) => getNightSpawnPlan({ daysPlayed: 1, locationKey: OVERWORLD_KEY, region, day1IntroDone: false });
  assert.equal(night1('homestead').reason, 'night-1-rail');
  assert.deepEqual(night1('homestead').rail, NIGHT1_RAIL);
  assert.equal(night1('crossroads').reason, 'night-1-quiet');
  assert.equal(night1('woods').reason, 'night-1-quiet');
  assert.equal(night1(null).reason, 'night-1-quiet');

  // Day 3: Beacon #1 suppresses the crawlers in the homestead region only; elsewhere the standard raid.
  const day3 = (region, beacons) => getNightSpawnPlan({ daysPlayed: 3, locationKey: OVERWORLD_KEY, region, beacons, day1IntroDone: true });
  const lit1 = { homestead: true, woods: false, mine: false };
  assert.equal(day3('homestead', lit1).reason, 'beacon-1-crawlers-suppressed');
  assert.deepEqual(day3('homestead', lit1).roster, ['wispLure']);
  assert.equal(day3('crossroads', lit1).reason, 'standard-raid');
  assert.deepEqual(day3('woods', lit1).roster, ['blightCrawler', 'blightCrawler', 'wispLure']);
  assert.equal(day3('homestead', { homestead: false, woods: false, mine: false }).reason, 'standard-raid');

  // Beacon #3 lifts every outdoor raid; the mine keeps its band plan.
  assert.equal(day3('homestead', { homestead: true, woods: true, mine: true }).reason, 'beacon-3-highway-open');
  assert.equal(getNightSpawnPlan({ locationKey: 'Mine', region: 'homestead' }).reason, 'mine-bands');
  assert.equal(getNightSpawnPlan({ locationKey: 'UndergroundMine7' }).reason, 'mine-bands');
  // Legacy callers (locationKey 'Homestead') still mean the homestead region.
  assert.equal(getNightSpawnPlan({ daysPlayed: 1, locationKey: 'Homestead', day1IntroDone: false }).reason, 'night-1-rail');
});

// ---------------------------------------------------------------------------
// Section 6: serializer v5 -> v6 migration (pure + end-to-end)
// ---------------------------------------------------------------------------

function legacyV5Payload({ locationKey, tx, ty, px, py, placedLights }) {
  // A minimal but complete v5-shaped payload: the fields the migration must leave alone are
  // planted with distinctive values so a test can prove they survive.
  return {
    game: SAVE_GAME_TAG,
    version: 5,
    state: {
      daysPlayed: 7,
      weatherForTomorrow: 'Sun',
      wasRainingYesterday: false,
      isRaining: false,
      isSnowing: false,
      isLightning: false,
      isDebrisWeather: false,
      isGreenRain: false,
      deepestMineLevel: 12,
      date: { year: 1, season: 2, dayOfMonth: 7 },
      defaultWeather: null,
      location: { key: locationKey, tx, ty, x: px, y: py, facing: FACING.DOWN },
      night: {
        lantern: { fuel: 55, isOn: false, autoOnFiredToday: false },
        placedLights,
      },
      npcs: { vance: { met: true, rotation: 2 } },
      errands: { completed: ['roadsideLamps'], pinnedId: 'roadsideLamps' },
      beacons: { homestead: true, woods: false, mine: true },
      progression: {
        day1IntroDone: true, beatIndex: 4, starterChestClaimed: true,
        gameWon: false, endlessMode: false, mineGuardiansCleared: true, foragedToday: [],
      },
    },
    farmer: {
      money: 123,
      totalMoneyEarned: 456,
      stamina: 77,
      maxStamina: 100,
      health: 90,
      maxHealth: 100,
      position: { x: px, y: py },
      items: [],
      tool: 'hoe',
      currentToolIndex: 0,
    },
    world: { seed: 1, harvested: 3, clock: 600, objects: [], terrainFeatures: [], resourceClumps: [] },
    locations: { Mine: { objects: [] } },
    mine: {
      permanentMineChanges: [{ level: 5, platformContainersLeft: 1, chestsLeft: 1, coalCartsLeft: 1, elevator: 1 }],
      numberOfCraftedStairsUsedThisRun: 2,
      mushroomLevelsGeneratedToday: [],
    },
  };
}

check('Section 6: migrateV5ToV6 translates Homestead / Crossroads / DeepWoods coordinates by the origins', () => {
  assert.equal(OVERWORLD_SAVE_VERSION, 6);
  assert.equal(SAVE_GAME_VERSION, 8); // M9 bumped to 7, Q-166 to 8; the v5 -> v6 step still stamps 6
  const cases = [
    { key: 'Homestead', origin: OVERWORLD_ORIGINS.homestead, tx: 24, ty: 11 },
    { key: 'Crossroads', origin: OVERWORLD_ORIGINS.crossroads, tx: 39, ty: 16 },
    { key: 'DeepWoods', origin: OVERWORLD_ORIGINS.woods, tx: 41, ty: 33 },
  ];
  for (const c of cases) {
    const px = c.tx * 64 + 5;
    const py = c.ty * 64 + 7;
    const lights = [
      { locationKey: c.key, x: c.tx, y: c.ty, kind: 'torch', nightsLeft: 2 },
      { locationKey: 'Mine', x: 14, y: 3, kind: 'ward', nightsLeft: 2 },
      { locationKey: 'UndergroundMine5', x: 3, y: 4, kind: 'torch', nightsLeft: 1 },
    ];
    const v5 = legacyV5Payload({ locationKey: c.key, tx: c.tx, ty: c.ty, px, py, placedLights: lights });
    const snapshotBefore = JSON.stringify(v5);
    const v6 = migrateV5ToV6(v5);

    // Non-mutating: the input payload is untouched.
    assert.equal(JSON.stringify(v5), snapshotBefore, 'migrateV5ToV6 must not mutate its input');
    assert.notEqual(v6, v5);
    assert.equal(v6.version, 6);
    // Location: key -> Overworld, tile + pixel offsets.
    assert.equal(v6.state.location.key, OVERWORLD_KEY);
    assert.equal(v6.state.location.tx, c.tx + c.origin.x);
    assert.equal(v6.state.location.ty, c.ty + c.origin.y);
    assert.equal(v6.state.location.x, px + c.origin.x * 64);
    assert.equal(v6.state.location.y, py + c.origin.y * 64);
    // Farmer pixels offset by the same origin; the tile is derived from the warp tiles anyway.
    assert.equal(v6.farmer.position.x, px + c.origin.x * 64);
    assert.equal(v6.farmer.position.y, py + c.origin.y * 64);
    // Placed lights: legacy rows move key + tile; the Mine and shaft rows are untouched.
    assert.deepEqual(v6.state.night.placedLights[0], {
      locationKey: OVERWORLD_KEY, x: c.tx + c.origin.x, y: c.ty + c.origin.y, kind: 'torch', nightsLeft: 2,
    });
    assert.deepEqual(v6.state.night.placedLights[1], lights[1]);
    assert.deepEqual(v6.state.night.placedLights[2], lights[2]);
    // Nothing else changes: beacons, perks, elevator progress, crops (world), clock, date.
    assert.deepEqual(v6.state.beacons, { homestead: true, woods: false, mine: true });
    assert.deepEqual(v6.state.errands, { completed: ['roadsideLamps'], pinnedId: 'roadsideLamps' });
    assert.deepEqual(v6.state.npcs, { vance: { met: true, rotation: 2 } });
    assert.equal(v6.state.deepestMineLevel, 12);
    assert.deepEqual(v6.mine, v5.mine);
    assert.deepEqual(v6.world, v5.world);
    assert.equal(v6.farmer.money, 123);
    // v5 never serialized overworld terrain features: the migration does not synthesize a block.
    assert.equal('Overworld' in v6.locations, false);
  }
});

check('Section 6: migrateV5ToV6 leaves interior/Mine/Farm locations alone and is idempotent on v6', () => {
  // A save inside the Forge: the interior is not a legacy outdoor key, so nothing shifts.
  const forge = legacyV5Payload({ locationKey: 'Forge', tx: 7, ty: 8, px: 7 * 64, py: 8 * 64, placedLights: [] });
  const forgeV6 = migrateV5ToV6(forge);
  assert.equal(forgeV6.version, 6);
  assert.deepEqual(forgeV6.state.location, forge.state.location);
  assert.deepEqual(forgeV6.farmer.position, forge.farmer.position);
  // A save inside the Mine lobby: untouched.
  const mine = legacyV5Payload({ locationKey: 'Mine', tx: 14, ty: 3, px: 14 * 64, py: 3 * 64, placedLights: [] });
  const mineV6 = migrateV5ToV6(mine);
  assert.deepEqual(mineV6.state.location, mine.state.location);
  // v4 and older also migrate (any integer version < 6).
  const v4 = legacyV5Payload({ locationKey: 'Homestead', tx: 1, ty: 2, px: 64, py: 128, placedLights: [] });
  v4.version = 4;
  assert.equal(migrateV5ToV6(v4).version, 6);
  assert.equal(migrateV5ToV6(v4).state.location.key, OVERWORLD_KEY);
  // Idempotent: a v6 payload comes back as the SAME object (no clone, no second offset).
  const once = migrateV5ToV6(legacyV5Payload({ locationKey: 'Homestead', tx: 1, ty: 2, px: 64, py: 128, placedLights: [] }));
  const twice = migrateV5ToV6(once);
  assert.equal(twice, once);
  assert.equal(twice.state.location.tx, 1 + OVERWORLD_ORIGINS.homestead.x);
  // Junk passes through untouched.
  assert.equal(migrateV5ToV6(null), null);
  assert.equal(migrateV5ToV6('x'), 'x');
  const noVersion = { state: {} };
  assert.equal(migrateV5ToV6(noVersion), noVersion);
});

function hostSession(locations, farmer = null) {
  return new GameSession({
    ruleset: stardewDemoRuleset,
    locations,
    activeLocationKey: OVERWORLD_KEY,
    farmer,
    rng: null,
  });
}

check('Section 6: a v5 payload loads through the serializer onto the unified Overworld (end to end)', () => {
  const mine = stardewDemoRuleset.factories.createMine();
  const farmer = new Farmer({ tileSize: 64, stamina: 270, collides: () => false });
  const session = hostSession(new Map([[OVERWORLD_KEY, overworld], ['Mine', mine]]), farmer);
  // The legacy save was written in the old Crossroads at (39,16) with pixel position (39*64+4, 16*64+9).
  const px = 39 * 64 + 4;
  const py = 16 * 64 + 9;
  const v5 = legacyV5Payload({
    locationKey: 'Crossroads', tx: 39, ty: 16, px, py,
    placedLights: [
      { locationKey: 'Crossroads', x: 22, y: 15, kind: 'torch', nightsLeft: 2 },
      { locationKey: 'Homestead', x: 24, y: 11, kind: 'ward', nightsLeft: 2 },
    ],
  });
  session.importSnapshot(v5);
  // The farmer lands on the Overworld at the translated tile/pixel position.
  assert.equal(session.activeLocationKey, OVERWORLD_KEY);
  assert.equal(farmer.tile.x, 39 + OVERWORLD_ORIGINS.crossroads.x);
  assert.equal(farmer.tile.y, 16 + OVERWORLD_ORIGINS.crossroads.y);
  assert.equal(farmer.position.x, px + OVERWORLD_ORIGINS.crossroads.x * 64);
  assert.equal(farmer.position.y, py + OVERWORLD_ORIGINS.crossroads.y * 64);
  // Placed lights landed keyed to the Overworld with their offsets.
  const placed = session.state.night.lightRegistry.lights.filter((l) => l.placed === true).map((l) => [l.locationKey, l.kind, l.x, l.y]);
  assert.deepEqual(placed.sort(), [
    [OVERWORLD_KEY, 'torch', 22 + OVERWORLD_ORIGINS.crossroads.x, 15 + OVERWORLD_ORIGINS.crossroads.y],
    [OVERWORLD_KEY, 'ward', 24 + OVERWORLD_ORIGINS.homestead.x, 11 + OVERWORLD_ORIGINS.homestead.y],
  ].sort());
  // The rest of the v5 payload survives: beacons, perks, elevator progress, date.
  assert.deepEqual(session.state.beacons, { homestead: true, woods: false, mine: true });
  assert.deepEqual(session.state.errands.completed, ['roadsideLamps']);
  assert.equal(session.state.deepestMineLevel, 12);
  assert.equal(session.state.date.dayOfMonth, 7);
  assert.equal(session.state.date.season, 2);
});

check('Section 6: v6 persists the overworld soil field (crops) and a v5 load never wipes boot-seeded features', () => {
  // Build a fresh overworld location for the session and plant a turnip in the soil field.
  const built = buildHollowWorld().locations.get(OVERWORLD_KEY);
  built.season = 'fall';
  const tx = L.field.x0 + 2;
  const ty = L.field.y0 + 2;
  const dirt = built.setTerrainFeature(new HoeDirt(0, built), tx, ty);
  assert.equal(dirt.plant(SEED_FOR_TOOL.seeds), true, 'the turnip seed takes in the autumn field');
  const session = hostSession(new Map([[OVERWORLD_KEY, built], ['Mine', stardewDemoRuleset.factories.createMine()]]), null);
  const payload = session.exportSnapshot();
  assert.equal(payload.version, 8); // M9 bumped to 7, Q-166 to 8; the v6 terrainFeatures block still rides
  assert.ok(Array.isArray(payload.locations.Overworld?.terrainFeatures), 'v6+ payloads carry locations.Overworld.terrainFeatures');
  const dirtSpec = payload.locations.Overworld.terrainFeatures.find((s) => s?.__type === 'dirt');
  assert.ok(dirtSpec, 'the planted HoeDirt spec rides the save');
  assert.equal(dirtSpec.tx, tx);
  assert.equal(dirtSpec.ty, ty);
  assert.ok(dirtSpec.crop != null, 'the crop rides with the dirt');

  // Clear the live location and load the payload back: the crop returns.
  built.terrainFeatures.clear();
  assert.equal(built.getTerrainFeatureAt(tx, ty) == null, true);
  session.importSnapshot(payload);
  const restored = built.getTerrainFeatureAt(tx, ty);
  assert.ok(restored && restored.isHoeDirt === true, 'the HoeDirt is restored onto the live overworld');
  assert.ok(restored.crop != null, 'the crop is restored');

  // A v5 payload carries no `locations.Overworld` block: the migration omits it and the load must
  // NOT clear the boot-seeded overworld terrain features.
  const v5 = legacyV5Payload({ locationKey: 'Homestead', tx: 20, ty: 20, px: 20 * 64, py: 20 * 64, placedLights: [] });
  assert.equal('Overworld' in migrateV5ToV6(v5).locations, false);
  session.importSnapshot(v5);
  const kept = built.getTerrainFeatureAt(tx, ty);
  assert.ok(kept && kept.isHoeDirt === true, 'a migrated v5 load leaves the live overworld terrain alone');
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const line of results) {
  console.log(line);
  if (line.startsWith('FAIL')) failed++;
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed > 0) process.exit(1);
