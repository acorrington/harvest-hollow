/**
 * hollowMap.js — Milestone 9: the Hollow's diegetic road map as pure data plus the discovery and
 * objective-pin rules the shell's map overlay reads. Every coordinate is derived from
 * `js/world/overworld.js`'s landmark table, so the map can never drift from the world it draws.
 *
 *   - HOLLOW_MAP_MARKERS — the named places the map can show once discovered: the twelve enterable
 *     buildings, the two overworld beacons, the sites (town hub, Crash Site, Mine Entrance Arch,
 *     lake east shore, log cabins), the landmark props and the named water. Each marker is
 *     `{ id, kind: 'building'|'beacon'|'site'|'landmark'|'water', label, x, y }` in overworld tiles.
 *   - HOLLOW_MAP_REGIONS / HOLLOW_MAP_WATER / HOLLOW_MAP_ROADS — schematic geometry for the
 *     parchment drawing (the regions come straight from `overworldZoneRect`; water and roads are
 *     polylines/rects keyed to the same landmarks).
 *   - SIGNPOSTS — the five carved posts at the valley's forks: where they stand in the world and
 *     the direction lines they speak when inspected. The world builder plants them from this
 *     table; tests pin that the tiles are free and have a walkable neighbour.
 *   - MAP_DISCOVERY_RADIUS / discoverAround — a marker is added to `stations.discovered` the
 *     first time the farmer stands within the radius (Chebyshev) of it on the Overworld.
 *   - objectivePin — turns the HUD's objective answer into the tile the map should ring.
 *
 * Strictly headless: imports only `overworld.js`; no DOM, canvas or engine.
 *
 * @module js/world/hollowMap
 */
import {
  OVERWORLD_LANDMARKS,
  OVERWORLD_ZONE_IDS,
  overworldZoneRect,
} from './overworld.js';

const L = OVERWORLD_LANDMARKS;

/** Midpoint of an inclusive tile rect (rounded). */
const mid = (r) => ({ x: Math.round((r.x0 + r.x1) / 2), y: Math.round((r.y0 + r.y1) / 2) });

const ZONE_LABELS = Object.freeze({
  homestead: 'HOMESTEAD',
  crossroads: 'CROSSROADS',
  woods: 'DEEP WOODS',
});

/**
 * The three legacy regions as map rectangles (the same rects `overworldRegionAt` answers).
 * @type {ReadonlyArray<{ id: string, label: string, rect: { x0: number, y0: number, x1: number, y1: number } }>}
 */
export const HOLLOW_MAP_REGIONS = Object.freeze(
  OVERWORLD_ZONE_IDS.map((id) => Object.freeze({
    id,
    label: ZONE_LABELS[id] ?? id.toUpperCase(),
    rect: Object.freeze({ ...overworldZoneRect(id) }),
  })),
);

/**
 * The named water on the map: the lake, the Old Mill's millpond, the town tarn, the Homestead
 * pond and the pond in the corridor between the hill and the woods.
 * @type {ReadonlyArray<{ id: string, label: string, rect: { x0: number, y0: number, x1: number, y1: number } }>}
 */
export const HOLLOW_MAP_WATER = Object.freeze([
  Object.freeze({ id: 'lake', label: 'Lake', rect: Object.freeze({ ...L.lake }) }),
  Object.freeze({ id: 'millpond', label: 'Millpond', rect: Object.freeze({ ...L.millpond }) }),
  Object.freeze({ id: 'townTarn', label: 'Town tarn', rect: Object.freeze({ ...L.townPond }) }),
  Object.freeze({ id: 'homesteadPond', label: 'Pond', rect: Object.freeze({ ...L.pond }) }),
  Object.freeze({ id: 'middlePond', label: 'Pond', rect: Object.freeze({ ...L.middlePond }) }),
]);

const lakeMid = mid(L.lake);
const millpondMid = mid(L.millpond);
const tarnMid = mid(L.townPond);
const homesteadPondMid = mid(L.pond);
const middlePondMid = mid(L.middlePond);

/**
 * Every named place the road map can reveal. Coordinates are overworld tiles taken from
 * `OVERWORLD_LANDMARKS` (buildings sit on their door tile); water markers sit at their centre.
 * @type {ReadonlyArray<{ id: string, kind: 'building'|'beacon'|'site'|'landmark'|'water', label: string, x: number, y: number }>}
 */
export const HOLLOW_MAP_MARKERS = Object.freeze([
  // --- the twelve enterable buildings (their door tiles) --------------------------------------
  Object.freeze({ id: 'farmhouse', kind: 'building', label: 'Farmhouse', x: L.farmhouseDoor.x, y: L.farmhouseDoor.y }),
  Object.freeze({ id: 'forge', kind: 'building', label: 'The Forge', x: L.forgeDoor.x, y: L.forgeDoor.y }),
  Object.freeze({ id: 'apothecary', kind: 'building', label: 'The Apothecary', x: L.apothecaryDoor.x, y: L.apothecaryDoor.y }),
  Object.freeze({ id: 'diner', kind: 'building', label: 'Roadside Diner', x: L.dinerDoor.x, y: L.dinerDoor.y }),
  Object.freeze({ id: 'watchtower', kind: 'building', label: 'The Watchtower', x: L.watchtowerDoor.x, y: L.watchtowerDoor.y }),
  Object.freeze({ id: 'clinic', kind: 'building', label: 'Clinic', x: L.clinicDoor.x, y: L.clinicDoor.y }),
  Object.freeze({ id: 'church', kind: 'building', label: 'Church', x: L.churchDoor.x, y: L.churchDoor.y }),
  Object.freeze({ id: 'colonyHouse', kind: 'building', label: 'Colony House', x: L.colonyHouse.x, y: L.colonyHouse.y }),
  Object.freeze({ id: 'greenhouse', kind: 'building', label: 'Greenhouse', x: L.greenhouse.x, y: L.greenhouse.y }),
  Object.freeze({ id: 'cabinOne', kind: 'building', label: 'First Cabin', x: L.cabinOne.x, y: L.cabinOne.y }),
  Object.freeze({ id: 'cabinTwo', kind: 'building', label: 'Second Cabin', x: L.cabinTwo.x, y: L.cabinTwo.y }),
  Object.freeze({ id: 'oldMill', kind: 'building', label: 'Old Mill', x: L.oldMill.x, y: L.oldMill.y }),
  // --- the two overworld beacons ---------------------------------------------------------------
  Object.freeze({ id: 'beacon1', kind: 'beacon', label: 'Beacon #1', x: L.beacon1.x, y: L.beacon1.y }),
  Object.freeze({ id: 'beacon2', kind: 'beacon', label: 'Beacon #2', x: L.beacon2.x, y: L.beacon2.y }),
  // --- sites -----------------------------------------------------------------------------------
  Object.freeze({ id: 'town', kind: 'site', label: 'The Crossroads', x: L.streetlamp.x, y: L.streetlamp.y }),
  Object.freeze({ id: 'crashSite', kind: 'site', label: 'Crash Site', x: L.fallenTree.x, y: L.fallenTree.y }),
  Object.freeze({ id: 'mineArch', kind: 'site', label: 'Mine Entrance', x: L.mineArch.x, y: L.mineArch.y }),
  Object.freeze({ id: 'lakeEastShore', kind: 'site', label: 'Lake Shore', x: L.lakeEastShore.x, y: L.lakeEastShore.y }),
  Object.freeze({ id: 'logCabins', kind: 'site', label: 'Log Cabins', x: 76, y: 8 }),
  // --- landmarks -------------------------------------------------------------------------------
  Object.freeze({ id: 'stoneCircle', kind: 'landmark', label: 'Stone Circle', x: L.stoneCircle.x, y: L.stoneCircle.y }),
  Object.freeze({ id: 'carGraveyard', kind: 'landmark', label: 'Car Graveyard', x: L.carGraveyard.x, y: L.carGraveyard.y }),
  Object.freeze({ id: 'bottleTree', kind: 'landmark', label: 'Bottle Tree', x: L.bottleTree.x, y: L.bottleTree.y }),
  Object.freeze({ id: 'farwayTree', kind: 'landmark', label: 'Farway Tree', x: L.farwayTree.x, y: L.farwayTree.y }),
  Object.freeze({ id: 'talismanTome', kind: 'landmark', label: 'Talisman Tome', x: L.talismanTome.x, y: L.talismanTome.y }),
  Object.freeze({ id: 'millWheel', kind: 'landmark', label: 'Mill Wheel', x: L.millWheel.x, y: L.millWheel.y }),
  // --- water -----------------------------------------------------------------------------------
  Object.freeze({ id: 'lake', kind: 'water', label: 'Lake', x: lakeMid.x, y: lakeMid.y }),
  Object.freeze({ id: 'millpond', kind: 'water', label: 'Millpond', x: millpondMid.x, y: millpondMid.y }),
  Object.freeze({ id: 'townTarn', kind: 'water', label: 'Town tarn', x: tarnMid.x, y: tarnMid.y }),
  Object.freeze({ id: 'homesteadPond', kind: 'water', label: 'Pond', x: homesteadPondMid.x, y: homesteadPondMid.y }),
  Object.freeze({ id: 'middlePond', kind: 'water', label: 'Pond', x: middlePondMid.x, y: middlePondMid.y }),
]);

/** @param {string} id @returns {object|null} the marker with this id, or null */
export function markerById(id) {
  return HOLLOW_MAP_MARKERS.find((m) => m.id === id) ?? null;
}

/**
 * The schematic roads drawn on the parchment: polylines in overworld tile coordinates (fractional
 * tiles allowed so a two-wide street can be drawn down its middle). Endpoints and corners follow
 * the landmark table (highway entry, gates, avenue, street, trails, loop lane, colony trail).
 * @type {ReadonlyArray<{ id: string, points: ReadonlyArray<readonly [number, number]> }>}
 */
export const HOLLOW_MAP_ROADS = Object.freeze([
  // NW highway diagonal into the Homestead west gate, the hill road along row 20, the long
  // diagonal to the town's north avenue, the avenue through town and out to the Crash Site.
  Object.freeze({
    id: 'highway',
    points: Object.freeze([
      [L.highwayEntry.x, L.highwayEntry.y],
      [L.homesteadWestGate.x, L.homesteadEastGate.y],
      [L.homesteadEastGate.x, L.homesteadEastGate.y],
      [L.townAvenue.x0, L.townAvenue.y0],
      [L.townAvenue.x0 + 1, L.townAvenue.y1],
      [80, 82],
      [80.5, 93],
    ]),
  }),
  // The town main street (rows 54-55) west to east.
  Object.freeze({ id: 'townStreet', points: Object.freeze([[L.crossroadsWestGate.x, L.crossroadsWestGate.y + 0.5], [L.crossroadsEastGate.x, L.crossroadsEastGate.y + 0.5]]) }),
  // The north loop lane with its two-tile end connectors (the oval).
  Object.freeze({
    id: 'townLoop',
    points: Object.freeze([
      [L.crossroadsWestGate.x + 1.5, L.crossroadsWestGate.y + 0.5],
      [L.townLoopLane.x0 + 1.5, L.townLoopLane.y0 + 0.5],
      [L.townLoopLane.x1 - 0.5, L.townLoopLane.y0 + 0.5],
      [L.crossroadsEastGate.x, L.crossroadsEastGate.y + 0.5],
    ]),
  }),
  // The Homestead south gate trail down through the Deep Woods to the Mine landing.
  Object.freeze({
    id: 'woodsTrail',
    points: Object.freeze([
      [L.homesteadSouthGate.x, L.homesteadSouthGate.y],
      [L.woodsNorthGate.x, L.woodsNorthGate.y],
      [L.mineLanding.x, L.mineLanding.y],
    ]),
  }),
  // The east trail: town east gate -> Old Mill frontage -> north up column 115 -> lake east shore.
  Object.freeze({
    id: 'eastTrail',
    points: Object.freeze([
      [L.crossroadsEastGate.x, L.crossroadsEastGate.y],
      [L.eastTrail.x + 4, L.eastTrail.y],
      [105, 48.5],
      [114, 48.5],
      [115, 47],
      [115, L.lakeEastShore.y],
      [L.lakeEastShore.x, L.lakeEastShore.y],
    ]),
  }),
  // The Colony House trail from its door down to the highway diagonal.
  Object.freeze({ id: 'colonyTrail', points: Object.freeze([[L.colonyHouseLanding.x, L.colonyHouseLanding.y], [L.colonyHouseLanding.x, 37]]) }),
]);

/**
 * The five signposts at the valley's forks. `x, y` are overworld tiles (free grass beside the
 * road — the world builder plants a solid 'signpost' prop and a direction interactable there);
 * `text` is the one-line toast the farmer reads.
 * @type {ReadonlyArray<{ id: string, x: number, y: number, text: string }>}
 */
export const SIGNPOSTS = Object.freeze([
  Object.freeze({
    id: 'homesteadEast', x: 50, y: 21,
    text: 'A carved post: "West — the Homestead. East then south — the Crossroads. Mind the bell."',
  }),
  Object.freeze({
    id: 'homesteadSouth', x: 28, y: 38,
    text: 'A carved post: "South — the Deep Woods and the Mine. North — the Homestead."',
  }),
  Object.freeze({
    id: 'colonyJunction', x: 69, y: 39,
    text: 'A carved post: "North — the Colony House and its Greenhouse. South-east — the Crossroads."',
  }),
  Object.freeze({
    id: 'townEast', x: 96, y: 53,
    text: 'A carved post: "East — the Old Mill, then north to the lake shore. West — the Crossroads."',
  }),
  Object.freeze({
    id: 'crashSite', x: 82, y: 82,
    text: 'A carved post: "North — the Crossroads. South — the Crash Site and the fallen tree."',
  }),
]);

/** Chebyshev tile radius within which standing on the Overworld discovers a marker. */
export const MAP_DISCOVERY_RADIUS = 9;

/**
 * Reveal every undiscovered marker within `radius` (Chebyshev) tiles of (tx, ty). Pure: returns
 * a new array (or a copy of the input) and the ids added by this call, in marker-table order.
 * @param {ReadonlyArray<string>} discovered the current discovered-id list
 * @param {number} tx @param {number} ty the farmer's overworld tile
 * @param {number} [radius=MAP_DISCOVERY_RADIUS]
 * @returns {{ discovered: string[], added: string[] }}
 */
export function discoverAround(discovered, tx, ty, radius = MAP_DISCOVERY_RADIUS) {
  const current = Array.isArray(discovered) ? discovered : [];
  const known = new Set(current.filter((id) => typeof id === 'string'));
  const added = [];
  for (const marker of HOLLOW_MAP_MARKERS) {
    if (known.has(marker.id)) continue;
    if (Math.max(Math.abs(marker.x - tx), Math.abs(marker.y - ty)) <= radius) {
      known.add(marker.id);
      added.push(marker.id);
    }
  }
  return { discovered: added.length > 0 ? [...known] : current.slice(), added };
}

/**
 * The map pin for the HUD's current objective answer ({ source, id } from
 * `progressionObjective`): the tile the map should ring and a short label. The four errands are
 * all pinned at Marge's notice board inside the Diner, so an errand pins the Diner door.
 * @param {{ source: string, id: string }|null|undefined} objectiveResult
 * @returns {{ x: number, y: number, label: string }|null}
 */
export function objectivePin(objectiveResult) {
  if (objectiveResult == null || typeof objectiveResult !== 'object') return null;
  if (objectiveResult.source === 'beat') {
    switch (objectiveResult.id) {
      case 'beat1': return { x: L.vanceStart.x, y: L.vanceStart.y, label: 'Vance — Crash Site' };
      case 'beat2': return { x: L.porchChest.x, y: L.porchChest.y, label: 'Porch chest — Homestead' };
      case 'beat3': return { x: L.streetlamp.x, y: L.streetlamp.y, label: 'The Crossroads' };
      case 'beat4': return { x: L.porch.x, y: L.porch.y, label: 'Home before the bell' };
      default: return null;
    }
  }
  if (objectiveResult.source === 'win') return { x: L.vanceExit.x, y: L.vanceExit.y, label: 'Vance — Highway Exit' };
  if (objectiveResult.source === 'errand') return { x: L.dinerDoor.x, y: L.dinerDoor.y, label: 'Notice board — Diner' };
  return null;
}
