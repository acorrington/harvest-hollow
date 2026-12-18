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
 * Layout (120 x 96 tiles; x 0..119, y 0..95):
 *
 *   - Homestead (upper hill, north-west): origin (10, 8)  -> x 10..57,  y 8..43
 *   - Crossroads (town cluster, centre-east): origin (66, 32) -> x 66..109, y 32..63
 *   - Deep Woods (surrounding forest, south-west): origin (6, 52) -> x 6..57, y 52..91
 *   - The open corridors carry the highway (NW edge -> upper hill -> town -> SE Crash Site),
 *     the forest scatter, the lake, ponds and the Fromville-inspired landmarks. The outer
 *     boundary ring is solid everywhere (the highway meets the NW edge at the ring, and the SE
 *     exit road ends inside the ring at y = 94 — no mouth opens the map edge to walk-offs).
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
 * @type {Readonly<Record<'homestead'|'crossroads'|'woods', { x: number, y: number }>>}
 */
export const OVERWORLD_ORIGINS = Object.freeze({
  homestead: Object.freeze({ x: 10, y: 8 }),
  crossroads: Object.freeze({ x: 66, y: 32 }),
  woods: Object.freeze({ x: 6, y: 52 }),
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
  // --- Upper hill / Homestead cluster (legacy Homestead + (10, 8)) ---------------------------
  farmhouseDoor: at('homestead', 24, 10), // (34, 18)
  porch: at('homestead', 24, 11), // (34, 19) — porch light + every sleep/pass-out landing
  porchChest: at('homestead', 22, 12), // (32, 20)
  shippingBin: at('homestead', 27, 12), // (37, 20)
  beacon1: at('homestead', 12, 31), // (22, 39)
  field: Object.freeze({ x0: 10 + 8, y0: 8 + 20, x1: 10 + 17, y1: 8 + 27 }), // (18..27, 28..35)
  pond: Object.freeze({ x0: 10 + 34, y0: 8 + 24, x1: 10 + 41, y1: 8 + 29 }), // (44..51, 32..37)
  // --- Town cluster (legacy Crossroads + (66, 32)) ------------------------------------------
  streetlamp: at('crossroads', 22, 15), // (88, 47)
  forgeDoor: at('crossroads', 8, 10), // (74, 42)
  forgeLanding: at('crossroads', 8, 11), // (74, 43)
  apothecaryDoor: at('crossroads', 33, 10), // (99, 42)
  apothecaryLanding: at('crossroads', 33, 11), // (99, 43)
  dinerDoor: at('crossroads', 9, 21), // (75, 53)
  dinerLanding: at('crossroads', 9, 20), // (75, 52)
  watchtowerDoor: at('crossroads', 33, 21), // (99, 53)
  watchtowerLanding: at('crossroads', 33, 20), // (99, 52)
  // --- Deep Woods (legacy DeepWoods + (6, 52)) ------------------------------------------------
  beacon2: at('woods', 41, 33), // (47, 85)
  glade: Object.freeze({ x0: 6 + 38, y0: 52 + 30, x1: 6 + 44, y1: 52 + 36 }), // (44..50, 82..88)
  // --- Gateway tiles carved through the old zone rings onto the highway / trails -------------
  homesteadWestGate: at('homestead', 0, 18), // (10, 26) — NW highway enters the hill
  homesteadEastGate: at('homestead', 47, 18), // (57, 26) — highway leaves the hill
  homesteadSouthGate: at('homestead', 23, 35), // (33, 43) — trail down to the woods
  woodsNorthGate: at('woods', 26, 0), // (32, 52) — the woods' north trail mouth
  crossroadsWestGate: at('crossroads', 0, 16), // (66, 48) — town main street west
  crossroadsEastGate: at('crossroads', 43, 16), // (109, 48) — town main street east, on to the Crash Site
  // --- Mine Entrance Arch (south / south-west, at the Deep Woods trail's end) ------------------
  mineArch: Object.freeze({ x: 34, y: 92 }), // step-on warp tile -> Mine lobby
  mineLanding: Object.freeze({ x: 34, y: 91 }), // where the Mine lobby's exit ladder + KeyM land (never the arch warp tile)
  // --- SE Crash Site / Fallen Tree roadblock --------------------------------------------------
  fallenTree: Object.freeze({ x: 112, y: 88 }), // the Fallen Tree prop on the road's west shoulder
  vanceExit: Object.freeze({ x: 114, y: 90 }), // Vance's post-win anchor on the road just before the exit tiles (a former mist tile)
  // --- Landmark centres (atmospheric props live around these) ---------------------------------
  stoneCircle: Object.freeze({ x: 20, y: 48 }),
  carGraveyard: Object.freeze({ x: 76, y: 71 }),
  bottleTree: Object.freeze({ x: 64, y: 7 }),
  lake: Object.freeze({ x0: 84, y0: 12, x1: 94, y1: 20 }),
  middlePond: Object.freeze({ x0: 44, y0: 45, x1: 49, y1: 49 }),
  // --- Fromville-map echoes (layout pass: closer to the reference map) -----------------------
  townPond: Object.freeze({ x0: 69, y0: 23, x1: 75, y1: 28 }), // the small pond just north of town (the map's "Bundles" tarn)
  talismanTome: Object.freeze({ x: 62, y: 21 }), // a small standing-stone ring around a slab, north-centre
  farwayTree: Object.freeze({ x: 60, y: 91 }), // the south-edge bottle tree (the map's "Farway / Bottle Tree")
  // --- Highway endpoints ---------------------------------------------------------------------
  loopLanding: Object.freeze({ x: 3, y: 12 }), // NW highway entrance: where the Loop Warp lands
  start: Object.freeze({ x: 113, y: 87 }), // fresh-run spawn: the SE road beside the Fallen Tree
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
    Object.freeze({ x: 113, y: 89 }),
    Object.freeze({ x: 114, y: 89 }),
    Object.freeze({ x: 113, y: 90 }),
    Object.freeze({ x: 114, y: 90 }),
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
 * The Highway Exit's step-on region at the SE edge, open only once Beacon #3 is lit (the
 * `highwayOpen` state clears the Fallen Tree, lifts the mist and unwires the loop warps). The
 * region ends at y = 94: the bottom boundary ring (y = 95) is WALL even when open, so the exit
 * tiles can never walk the farmer off the map.
 */
export const OVERWORLD_HIGHWAY_EXIT = Object.freeze({ x0: 113, x1: 114, y0: 91, y1: 94 });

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
 * data): the town streetlamp and the farmhouse porch, now on the unified overworld.
 * @type {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const OVERWORLD_STATIC_LIGHTS = Object.freeze([
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_LANDMARKS.streetlamp.x, y: OVERWORLD_LANDMARKS.streetlamp.y, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'porch', x: OVERWORLD_LANDMARKS.porch.x, y: OVERWORLD_LANDMARKS.porch.y, radius: 7.0 }),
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
 * registry): the farm gate/highway pair and the town approach lamp, in overworld coordinates.
 * @type {ReadonlyArray<{ key: string, kind: string, x: number, y: number, radius: number }>}
 */
export const OVERWORLD_PERK_LIGHTS = Object.freeze([
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.homestead.x + 42, y: OVERWORLD_ORIGINS.homestead.y + 18, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.homestead.x + 46, y: OVERWORLD_ORIGINS.homestead.y + 16, radius: 7.0 }),
  Object.freeze({ key: OVERWORLD_KEY, kind: 'streetlamp', x: OVERWORLD_ORIGINS.crossroads.x + 3, y: OVERWORLD_ORIGINS.crossroads.y + 17, radius: 7.0 }),
]);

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
