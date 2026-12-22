/**
 * overworld.js — Milestone 8: the unified overworld's shared geometry, origin constants, light
 * coordinates and loop-warp data.
 *
 * Headless leaf (imports only from `js/`), owned by the sim layer so the ruleset (`commands.js`,
 * `serializer.js`) and the shell (`games/harvest-hollow/world/hollowWorld.js`, `game.js`) read ONE
 * source of truth for the 120x96 overworld's coordinates.
 *
 * Milestone 8 replaced the three outdoor zones (Homestead 48x36, Crossroads 44x32, DeepWoods 52x40)
 * with one continuous `Overworld` GameLocation. Each legacy zone keeps its own layout, translated
 * into the overworld by its ORIGIN (a pure tile offset), so the region rectangles below are the
 * legacy zone dimensions at their origin and every legacy tile maps to exactly one overworld tile:
 *
 *   overworldX = legacyX + origin.x
 *   overworldY = legacyY + origin.y
 *
 * That pure translation is also the v5 -> v6 save migration invariant (overworldMigration.js):
 * a saved tile or pixel position inside a legacy zone shifts by the same origin.
 *
 * Layout (120 x 96 tiles; x 0..119, y 0..95) — the Fromville-map layout pass:
 *
 *   - Homestead (upper hill, north-west):        origin (4, 2)   -> x 4..51,   y 2..37
 *   - Crossroads (town cluster, near the centre): origin (52, 38) -> x 52..95,  y 38..69
 *   - Deep Woods (forest, south-west):             origin (0, 56)  -> x 0..51,   y 56..95
 *
 *   The winding NW -> SE highway enters at the NW edge (west boundary, rows ~6-7), cuts diagonally
 *   through the upper hill (Homestead row 20), runs diagonally down to the town's north avenue
 *   (x 71-72), passes through the town loop / main street and exits at the town's south side, then
 *   runs SE to the Crash Site roadblock on the vertical road at x 80-81 (rows 82-94). The Fallen
 *   Tree sits on the west shoulder (79, 88), the mist loop-warp tiles at (80-81, 89-90) warp back
 *   to the NW entrance (2, 11), and the epilogue exit tiles are (80-81, 91-94).
 *
 *   The town is the From map's cluster: the main street (rows 54-55) plus a north loop lane
 *   (rows 50-51) joined by connectors (the oval loop), a north-south avenue (x 71-72) through the
 *   middle, the four town shops (Forge, Apothecary, Diner, Watchtower) and the top-middle
 *   block's Clinic and Church. North of town sits the Colony House with its Greenhouse, the town
 *   tarn (the map's "Bundles" pond), the Talisman Tome ring, the Bottle Tree, the Log Cabins and
 *   the Lake in the north-east. The corridor between the hill and the woods holds the Stone
 *   Circle and a pond; south of town sit the Car Graveyard, the Farway Tree and the Crash Site;
 *   the Mine Entrance Arch ends the Deep Woods trail in the south-west. Every building with a
 *   door is enterable: all twelve door tiles carry a warp to their own interior room. On Day 1's
 *   opening beat Vance waits at the Crash Site beside the Fallen Tree (`vanceStart`, (81,88)),
 *   right next to the fresh-run spawn (80,87), until beat 1 completes.
 *
 *   The east third has its own destination: a dirt trail leaves the town's east gate (95,54) for
 *   the Old Mill — an enterable mill house at 105..111 x 41..47 (door 108,47), a timber
 *   waterwheel against its east wall (112,44), the yard lamp (112,47, the third static light),
 *   and the millpond at 108..114 x 50..56 — and a spur north up column 115 ends at the lake's
 *   east shore (96,16).
 *
 *   The outer boundary ring is solid everywhere (the highway meets the ring at the NW edge, and
 *   the SE exit road ends inside the ring at y = 94 — no mouth opens the map edge to walk-offs).
 *
 * No classes, no DOM, no engine imports.
 *
 * @module js/world/overworld
 */

import { FACING } from '../characters/Character.js';

/** The unified outdoor location's registry key (replaces 'Homestead' | 'Crossroads' | 'DeepWoods'). */
export const OVERWORLD_KEY = 'Overworld';

/** The overworld grid in tiles. */
export const OVERWORLD_WIDTH = 120;
export const OVERWORLD_HEIGHT = 96;

/** The three legacy regions, in id form (lowercase ids are the polygon/rectangle vocabulary). */
export const OVERWORLD_ZONE_IDS = Object.freeze(['homestead', 'crossroads', 'woods']);

/** Legacy zone dimensions in tiles, keyed by zone id. */
export const OVERWORLD_ZONE_SIZES = Object.freeze({
  homestead: Object.freeze({ width: 48, height: 36 }),
  crossroads: Object.freeze({ width: 44, height: 32 }),
  woods: Object.freeze({ width: 52, height: 40 }),
});

/**
 * Legacy zone origins in overworld tiles — the single translation constant every legacy coordinate
 * (tiles, props, lights, saved positions) is offset by.
 *
 * Layout pass: Homestead up in the north-west corner (upper hill), Crossroads near the middle of
 * the map (the From map's central town), Deep Woods along the south-west (the woods and the Mine
 * Entrance Arch in the south-west). The three rectangles do not overlap:
 *   homestead x 4..51,  y 2..37
 *   crossroads x 52..95, y 38..69
 *   woods      x 0..51,  y 56..95
 * @type {Readonly<Record<'homestead'|'crossroads'|'woods', { x: number, y: number }>>}
 */
export const OVERWORLD_ORIGINS = Object.freeze({
  homestead: Object.freeze({ x: 4, y: 2 }),
  crossroads: Object.freeze({ x: 52, y: 38 }),
  woods: Object.freeze({ x: 0, y: 56 }),
});

/**
 * Legacy key spellings -> zone id. Both the legacy registry keys ('Homestead', 'Crossroads',
 * 'DeepWoods') and the brief's/ids' lowercase forms ('homestead', 'crossroads', 'deep_woods',
 * 'woods') resolve, so a v5 save written under any of them migrates.
 * @type {Readonly<Record<string, 'homestead'|'crossroads'|'woods'>>}
 */
export const LEGACY_ZONE_BY_KEY = Object.freeze({
  Homestead: 'homestead',
  homestead: 'homestead',
  Crossroads: 'crossroads',
  crossroads: 'crossroads',
  DeepWoods: 'woods',
  deepWoods: 'woods',
  deep_woods: 'woods',
  woods: 'woods',
});

/**
 * @param {string} key a legacy location key or zone id
 * @returns {'homestead'|'crossroads'|'woods'|null} the zone id, or null for a non-outdoor key
 */
export function legacyZoneOf(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_ZONE_BY_KEY, key)
    ? LEGACY_ZONE_BY_KEY[key]
    : null;
}

/**
 * The inclusive overworld tile rectangle a zone covers (legacy size at its origin).
 * @param {'homestead'|'crossroads'|'woods'} zone
 * @returns {{ x0: number, y0: number, x1: number, y1: number }|null}
 */
export function overworldZoneRect(zone) {
  const origin = OVERWORLD_ORIGINS[zone];
  const size = OVERWORLD_ZONE_SIZES[zone];
  if (!origin || !size) return null;
  return { x0: origin.x, y0: origin.y, x1: origin.x + size.width - 1, y1: origin.y + size.height - 1 };
}

/**
 * Which legacy region (if any) an overworld tile belongs to — the region-aware answer the shell's
 * night-spawn plan, NPC parking and debug overlay read.
 * @param {number} tx @param {number} ty
 * @returns {'homestead'|'crossroads'|'woods'|null}
 */
export function overworldRegionAt(tx, ty) {
  for (const zone of OVERWORLD_ZONE_IDS) {
    const r = overworldZoneRect(zone);
    if (tx >= r.x0 && tx <= r.x1 && ty >= r.y0 && ty <= r.y1) return zone;
  }
  return null;
}

/**
 * Translate a legacy-zone tile to its overworld tile. Returns the `{ key, tx, ty }` landing/warp
 * shape (key = 'Overworld') or null when the key is not a legacy outdoor zone.
 * @param {string} key legacy zone key ('Homestead' | 'Crossroads' | 'DeepWoods' | ids)
 * @param {number} tx @param {number} ty
 * @returns {{ key: string, tx: number, ty: number }|null}
 */
export function legacyToOverworldTile(key, tx, ty) {
  const zone = legacyZoneOf(key);
  if (!zone) return null;
  const origin = OVERWORLD_ORIGINS[zone];
  return { key: OVERWORLD_KEY, tx: tx + origin.x, ty: ty + origin.y };
}

/**
 * Translate a legacy-zone pixel position to overworld pixels (the migration's farmer.position
 * rule). Pixel offsets are the origin in tiles times the sim tile size (64 px/tile).
 * @param {string} key @param {number} px @param {number} py @param {number} [tileSize=64]
 * @returns {{ x: number, y: number }|null}
 */
export function legacyToOverworldPoint(key, px, py, tileSize = 64) {
  const zone = legacyZoneOf(key);
  if (!zone) return null;
  const origin = OVERWORLD_ORIGINS[zone];
  return { x: px + origin.x * tileSize, y: py + origin.y * tileSize };
}

/**
 * `tileSize` the pixel-ratio migration uses. Kept beside the origins so `overworldMigration.js`
 * and the shell's SIM_TILE agree without importing the shell's constants file.
 */
export const OVERWORLD_SIM_TILE = 64;

/** @param {'homestead'|'crossroads'|'woods'} zone @param {number} tx @param {number} ty */
function at(zone, tx, ty) {
  const o = OVERWORLD_ORIGINS[zone];
  return Object.freeze({ x: tx + o.x, y: ty + o.y });
}

/**
 * Every named overworld tile the shell and the rules use. Values are overworld tile coordinates;
 * the comment beside each group names the legacy coordinate it is the pure translation of.
 * @type {Readonly<Record<string, any>>}
 */
export const OVERWORLD_LANDMARKS = Object.freeze({
  // --- Upper hill / Homestead cluster (legacy Homestead + (4, 2)) ----------------------------
  farmhouseDoor: at('homestead', 24, 10), // (28, 12)
  porch: at('homestead', 24, 11), // (28, 13) — porch light + every sleep/pass-out landing
  porchChest: at('homestead', 22, 12), // (26, 14)
  shippingBin: at('homestead', 27, 12), // (31, 14)
  beacon1: at('homestead', 12, 31), // (16, 33)
  field: Object.freeze({ x0: 4 + 8, y0: 2 + 20, x1: 4 + 17, y1: 2 + 27 }), // (12..21, 22..29)
  pond: Object.freeze({ x0: 4 + 34, y0: 2 + 24, x1: 4 + 41, y1: 2 + 29 }), // (38..45, 26..31)
  // --- Town cluster (legacy Crossroads + (52, 38)) ------------------------------------------
  streetlamp: at('crossroads', 22, 15), // (74, 53) — on the median between the loop lane and the street
  forgeDoor: at('crossroads', 8, 10), // (60, 48)
  forgeLanding: at('crossroads', 8, 11), // (60, 49)
  apothecaryDoor: at('crossroads', 33, 10), // (85, 48)
  apothecaryLanding: at('crossroads', 33, 11), // (85, 49)
  dinerDoor: at('crossroads', 9, 21), // (61, 59)
  dinerLanding: at('crossroads', 9, 20), // (61, 58)
  watchtowerDoor: at('crossroads', 33, 21), // (85, 59)
  watchtowerLanding: at('crossroads', 33, 20), // (85, 58)
  // From-map named buildings inside the town block; both doors warp to their own interiors.
  clinicDoor: at('crossroads', 15, 8), // (67, 46)
  clinicLanding: at('crossroads', 15, 9), // (67, 47) — the frontage tile below the door, the exit landing
  churchDoor: at('crossroads', 24, 8), // (76, 46)
  churchLanding: at('crossroads', 24, 9), // (76, 47) — the frontage tile below the door, the exit landing
  // M20 (Q-198): the Sunday Harvest Table — the open green beside the Diner (legacy Crossroads
  // 13,19 -> overworld (65,57)), with four free tiles around it for the gathering townsfolk.
  harvestTable: at('crossroads', 13, 19), // (65, 57)
  // Town street geometry (translated legacy rects): loop lane rows 50-51, median rows 52-53,
  // main street rows 54-55, north-south avenue x 71-72 from the top row 38 down to the bottom 69.
  townLoopLane: Object.freeze({ x0: 53, y0: 50, x1: 94, y1: 51 }),
  townStreet: Object.freeze({ x0: 52, y0: 54, x1: 95, y1: 55 }),
  townAvenue: Object.freeze({ x0: 71, y0: 38, x1: 72, y1: 69 }),
  // --- Deep Woods (legacy DeepWoods + (0, 56)) ------------------------------------------------
  beacon2: at('woods', 41, 33), // (41, 89)
  glade: Object.freeze({ x0: 0 + 38, y0: 56 + 30, x1: 0 + 44, y1: 56 + 36 }), // (38..44, 86..92)
  // --- Gateway tiles carved through the old zone rings onto the highway / trails -------------
  homesteadWestGate: at('homestead', 0, 18), // (4, 20) — NW highway enters the hill
  homesteadEastGate: at('homestead', 47, 18), // (51, 20) — highway leaves the hill
  homesteadSouthGate: at('homestead', 23, 35), // (27, 37) — trail down to the woods
  woodsNorthGate: at('woods', 26, 0), // (26, 56) — the woods' north trail mouth
  crossroadsWestGate: at('crossroads', 0, 16), // (52, 54) — town main street west
  crossroadsEastGate: at('crossroads', 43, 16), // (95, 54) — town main street east
  // --- Mine Entrance Arch (south / south-west, at the Deep Woods trail's end) ------------------
  mineArch: Object.freeze({ x: 28, y: 94 }), // step-on warp tile -> Mine lobby
  mineLanding: Object.freeze({ x: 28, y: 93 }), // where the Mine lobby's exit ladder + KeyM land (never the arch warp tile)
  // --- SE Crash Site / Fallen Tree roadblock --------------------------------------------------
  fallenTree: Object.freeze({ x: 79, y: 88 }), // the Fallen Tree prop on the road's west shoulder
  vanceStart: Object.freeze({ x: 81, y: 88 }), // Vance's Day-1 beat-1 post: on the road beside the Fallen Tree, next to the spawn
  vanceExit: Object.freeze({ x: 81, y: 90 }), // Vance's post-win anchor on the road just before the exit tiles (a former mist tile)
  // --- From-map named buildings north of town (each door warps to its own interior) -----------
  colonyHouse: Object.freeze({ x: 70, y: 25 }), // the Colony House door (footprint 66..74 x 18..25)
  colonyHouseLanding: Object.freeze({ x: 70, y: 26 }), // the porch tile below the door, the exit landing
  greenhouse: Object.freeze({ x: 79, y: 24 }), // the Greenhouse door (footprint 77..82 x 19..24)
  greenhouseLanding: Object.freeze({ x: 79, y: 25 }), // the tile below the door, the exit landing
  // The two log cabins in the north-east clearing (footprints 69..74 x 5..10 and 77..82 x 7..12).
  cabinOne: Object.freeze({ x: 71, y: 10 }), // the first cabin's door
  cabinOneLanding: Object.freeze({ x: 71, y: 11 }),
  cabinTwo: Object.freeze({ x: 79, y: 12 }), // the second cabin's door
  cabinTwoLanding: Object.freeze({ x: 79, y: 13 }),
  // --- Landmark centres (atmospheric props live around these) ---------------------------------
  stoneCircle: Object.freeze({ x: 38, y: 47 }),
  carGraveyard: Object.freeze({ x: 58, y: 75 }),
  bottleTree: Object.freeze({ x: 64, y: 7 }),
  lake: Object.freeze({ x0: 84, y0: 12, x1: 94, y1: 20 }),
  middlePond: Object.freeze({ x0: 8, y0: 42, x1: 13, y1: 47 }),
  // The small tarn just north-west of town (the From map's "Bundles" pond), beside the highway's bend.
  townPond: Object.freeze({ x0: 53, y0: 30, x1: 58, y1: 35 }),
  // A small standing-stone ring around a slab, north-centre (the From map's Talisman Tome).
  talismanTome: Object.freeze({ x: 62, y: 21 }),
  // The south-edge bottle tree (the From map's "Farway / Bottle Tree").
  farwayTree: Object.freeze({ x: 60, y: 91 }),
  // --- The east woods: the Old Mill, its millpond and the lake's east shore -------------------
  oldMill: Object.freeze({ x: 108, y: 47 }), // the Old Mill door (footprint 105..111 x 41..47)
  oldMillLanding: Object.freeze({ x: 108, y: 48 }), // the yard frontage below the door, the exit landing
  millLamp: Object.freeze({ x: 112, y: 47 }), // the yard lamp beside the mill door (a static light)
  millWheel: Object.freeze({ x: 112, y: 44 }), // the timber waterwheel against the mill's east wall
  millpond: Object.freeze({ x0: 108, y0: 50, x1: 114, y1: 56 }),
  eastTrail: Object.freeze({ x: 96, y: 54 }), // the mill trail's mouth, just outside the town's east gate (95,54)
  lakeEastShore: Object.freeze({ x: 96, y: 16 }), // the spill trail's west end at the lake's east shore
  // --- Highway endpoints ---------------------------------------------------------------------
  highwayEntry: Object.freeze({ x: 1, y: 6 }), // the NW highway mouth at the west boundary ring
  loopLanding: Object.freeze({ x: 2, y: 11 }), // NW highway entrance: where the Loop Warp lands
  start: Object.freeze({ x: 80, y: 87 }), // fresh-run spawn: the SE road beside the Fallen Tree
});

/**
 * The fresh-run spawn (was `CROSSROADS_START` beside the old Crossroads Fallen Tree): on the SE
 * highway beside the Fallen Tree / Crash Site, where Vance finds the farmer at 6:00 AM on Day 1
 * and where the KeyR reset lands.
 */
export const OVERWORLD_START = Object.freeze({
  key: OVERWORLD_KEY,
  x: OVERWORLD_LANDMARKS.start.x,
  y: OVERWORLD_LANDMARKS.start.y,
  facing: FACING.DOWN,
});

/** Every sleep / pass-out wake landing: the farmhouse porch (was `PORCH_LANDING`). */
export const OVERWORLD_PORCH_LANDING = Object.freeze({
  key: OVERWORLD_KEY,
  x: OVERWORLD_LANDMARKS.porch.x,
  y: OVERWORLD_LANDMARKS.porch.y,
  facing: FACING.DOWN,
});

/**
 * The Highway Loop Warp — "loop-warp telemetry" in one table: the mist tiles at the SE Crash Site
 * roadblock that trigger it (before Beacon #3 is relit), the NW highway entrance tile it lands
 * on, and the `fade: true` marker the shell's step-on warp arm wraps in a fade + wind whoosh.
 */
export const OVERWORLD_LOOP_WARP = Object.freeze({
  triggerTiles: Object.freeze([
    Object.freeze({ x: 80, y: 89 }),
    Object.freeze({ x: 81, y: 89 }),
    Object.freeze({ x: 80, y: 90 }),
    Object.freeze({ x: 81, y: 90 }),
  ]),
  landing: Object.freeze({
    key: OVERWORLD_KEY,
    x: OVERWORLD_LANDMARKS.loopLanding.x,
    y: OVERWORLD_LANDMARKS.loopLanding.y,
    facing: FACING.DOWN,
  }),
  fade: true,
});

/** The Loop Warp's landing constant (alias kept by the shell as `HOLLOW_LOOP_LANDING`). */
export const OVERWORLD_LOOP_LANDING = OVERWORLD_LOOP_WARP.landing;

/**
 * The Highway Exit's step-on region inside the Crash Site's exit road, open only once Beacon #3
 * is lit (the `highwayOpen` state clears the Fallen Tree, lifts the mist and unwires the loop
 * warps). The region ends at y = 94: the bottom boundary ring (y = 95) is WALL even when open, so
 * the exit tiles can never walk the farmer off the map.
 */
export const OVERWORLD_HIGHWAY_EXIT = Object.freeze({ x0: 80, x1: 81, y0: 91, y1: 94 });

/**
 * @param {number} tx @param {number} ty
 * @returns {boolean} true for the open highway's epilogue step-on tiles (SE exit road)
 */
export function isHighwayExitTile(tx, ty) {
  return tx >= OVERWORLD_HIGHWAY_EXIT.x0 && tx <= OVERWORLD_HIGHWAY_EXIT.x1
    && ty >= OVERWORLD_HIGHWAY_EXIT.y0 && ty <= OVERWORLD_HIGHWAY_EXIT.y1;
}

/**
 * The static lights the world builder owns (world furniture, re-seeded every boot — never save
 * data): the town streetlamp, the farmhouse porch and the Old Mill yard lamp, all on the unified
 * overworld. The mill lamp makes the east woods' mill yard an absolute-safe pocket at night.
 * @type {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const OVERWORLD_STATIC_LIGHTS = Object.freeze([
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_LANDMARKS.streetlamp.x, y: OVERWORLD_LANDMARKS.streetlamp.y, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'porch', x: OVERWORLD_LANDMARKS.porch.x, y: OVERWORLD_LANDMARKS.porch.y, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_LANDMARKS.millLamp.x, y: OVERWORLD_LANDMARKS.millLamp.y, radius: 7.0 }),
]);

/**
 * The two overworld Beacons as seedable lights — seeded only while the matching `state.beacons`
 * flag is lit (Beacon #3's brazier lives in the Mine's F15 chamber).
 * @type {ReadonlyArray<{ beaconId: string, key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const OVERWORLD_BEACON_LIGHTS = Object.freeze([
  Object.freeze({ beaconId: 'homestead', key: OVERWORLD_KEY, kind: 'beacon', x: OVERWORLD_LANDMARKS.beacon1.x, y: OVERWORLD_LANDMARKS.beacon1.y, radius: 7.5 }),
  Object.freeze({ beaconId: 'woods', key: OVERWORLD_KEY, kind: 'beacon', x: OVERWORLD_LANDMARKS.beacon2.x, y: OVERWORLD_LANDMARKS.beacon2.y, radius: 7.5 }),
]);

/**
 * The Roadside Lamps perk's three permanent streetlamps (errandDefs.js seeds them into the light
 * registry): the farm-gate/highway pair and the town street lamp, in overworld coordinates.
 * @type {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const OVERWORLD_PERK_LIGHTS = Object.freeze([
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.homestead.x + 42, y: OVERWORLD_ORIGINS.homestead.y + 18, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.homestead.x + 46, y: OVERWORLD_ORIGINS.homestead.y + 16, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.crossroads.x + 3, y: OVERWORLD_ORIGINS.crossroads.y + 17, radius: 7.0 }),
]);

/**
 * M12 (Living Town), Q-189: the visible errand lamps. Every completed notice-board job leaves a
 * small permanent lamp in the world (seeded into the light registry by `perkLights` and re-seeded
 * on load via `rebuildWorldLights`): First Light hangs a lantern on the Crossroads west gate,
 * Roadside Lamps keeps its three streetlamps, Late-Night Kitchen lights the Diner's doorway, and
 * Reinforced Watch lights the Watchtower steps. All are `ward`-tier lights (hard cover, radius
 * 3.5) except the Roadside Lamps streetlamps (absolute, 7.0).
 */
export const OVERWORLD_ERRAND_LIGHTS = Object.freeze({
  firstLight: Object.freeze([
    // Crossroads west gate (`OVERWORLD_LANDMARKS.crossroadsWestGate` = 52, 54).
    Object.freeze({ key: OVERWORLD_KEY, kind: 'ward', x: 52, y: 54, radius: 3.5 }),
  ]),
  roadsideLamps: OVERWORLD_PERK_LIGHTS,
  lateNightKitchen: Object.freeze([
    Object.freeze({ key: OVERWORLD_KEY, kind: 'ward', x: 61, y: 58, radius: 3.5 }),
  ]),
  reinforcedWatch: Object.freeze([
    Object.freeze({ key: OVERWORLD_KEY, kind: 'ward', x: 85, y: 58, radius: 3.5 }),
  ]),
});

/** Like {@link at} but the tile-position shape `{ tx, ty }` the forage tables have always used. */
function atTile(zone, tx, ty) {
  const o = OVERWORLD_ORIGINS[zone];
  return Object.freeze({ tx: tx + o.x, ty: ty + o.y });
}

/**
 * The night forage spots in overworld coordinates: the two Moon-Bloom clearings' blooms, the
 * Ghost-Cap patches (night-fruiting), and Beacon #2's deeper patches (seeded only once lit).
 * @type {ReadonlyArray<{ tx: number, ty: number }>}
 */
export const OVERWORLD_MOON_BLOOM_FORAGE_SPOTS = Object.freeze([
  atTile('woods', 10, 12), // clearing one, west woods
  atTile('woods', 34, 26), // clearing two, mid-woods
]);
export const OVERWORLD_GHOST_CAP_FORAGE_SPOTS = Object.freeze([
  atTile('woods', 13, 12), // clearing one
  atTile('woods', 36, 26), // clearing two
]);
export const OVERWORLD_DEEP_GHOST_CAP_FORAGE_SPOTS = Object.freeze([
  atTile('woods', 20, 33), // south trail bend
  atTile('woods', 34, 37), // below the glade
]);

/**
 * Beacon #2's glade fog ring: the border tiles of the glade rectangle, listed once so the
 * relight / unlight / builder all toggle the same tiles. Interior grass is untouched.
 * @returns {Array<{ x: number, y: number }>}
 */
export function gladeBorderTiles() {
  const g = OVERWORLD_LANDMARKS.glade;
  const tiles = [];
  for (let tx = g.x0; tx <= g.x1; tx++) {
    tiles.push({ x: tx, y: g.y0 });
    tiles.push({ x: tx, y: g.y1 });
  }
  for (let ty = g.y0 + 1; ty <= g.y1 - 1; ty++) {
    tiles.push({ x: g.x0, y: ty });
    tiles.push({ x: g.x1, y: ty });
  }
  return tiles;
}
