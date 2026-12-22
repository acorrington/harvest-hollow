/**
 * lightNetwork.js — M18 (Q-196): the pure rules for the expressive light network — paired Ember
 * Braziers with ember-lines, directional Reflector Posts with narrow 10-tile beams, material costs,
 * and the planning geometry behind the Lantern Sight overlay (raid approach lanes).
 *
 * Two new placeable light kinds sit on top of the existing LightRegistry ladder:
 *
 *   - **Ember Brazier** (`brazier`) — a small permanent light (tier `small`, radius 3.0). Braziers
 *     on the same location pair with their nearest brazier within 8 tiles (`brazierLinks`); every
 *     tile on the segment between a pair (within `EMBER_LINE_HALF_WIDTH` 0.75 tiles) carries the
 *     `hard` ember-line tier, which blocks the Hollowed (hard tier) and halts Blight-Crawlers
 *     (`emberLineBlocksStep`). An UNLINKED brazier sputters on Storm Nights like a streetlamp;
 *     a LINKED pair resists the storm sputter (`stormLampRadiusScale(..., emberLinked: true) === 1`).
 *   - **Reflector Post** (`reflector`) — a small permanent post (tier `small`, radius 1.75) with a
 *     facing (0 up / 1 right / 2 down / 3 left). A narrow 1-tile-wide beam covers the 10 tiles in
 *     front of it (`reflectorBeamTiles`) at tier `small` — lighting crops, keeping the HUD SAFE,
 *     and steering raid spawns away from the beam line. Pressing the place key again on an existing
 *     post rotates it (`nextReflectorFacing`).
 *
 * `networkBonusTier(lights, x, y, excludeId)` is the one query LightRegistry's `bestCoverTier`
 * folds into every safety answer, so AI, HUD, spawn gates and the night light pass agree.
 *
 * Also exported: `missingNetworkMaterials` / `LIGHT_NETWORK.COSTS`, the `raidApproachLanes` pure
 * geometry behind Lantern Sight's red arrows, and the sight palette.
 *
 * Pure and headless: no imports, no DOM, no engine, no session.
 *
 * @module lighting/lightNetwork
 */

/** Frozen tuning + sight palette for the light network. */
export const LIGHT_NETWORK = Object.freeze({
  BRAZIER_TIER: 'small',
  BRAZIER_RADIUS: 3.0,
  REFLECTOR_TIER: 'small',
  REFLECTOR_RADIUS: 1.75,
  /** Two braziers on one location pair when within this many tiles (inclusive). */
  BRAZIER_LINK_RANGE: 8,
  /** The constructed ember-line tile tier (blocks the Hollowed; halts Crawlers via the step rule). */
  EMBER_LINE_TIER: 'hard',
  /** A tile centre within this many tiles of the pair segment is on the ember-line. */
  EMBER_LINE_HALF_WIDTH: 0.75,
  /** Reflector beam reach in tiles (narrow, 1 tile wide). */
  REFLECTOR_BEAM_LENGTH: 10,
  REFLECTOR_BEAM_TIER: 'small',
  /** Lantern Sight: 12 compass sectors sampled at these tile radii around the farmer. */
  SIGHT_SECTORS: 12,
  SIGHT_RADII: Object.freeze([10, 15, 20]),
  /** Sight palette: tier coverage + network art (hex; the layer applies alpha). */
  SIGHT_COLORS: Object.freeze({
    absolute: '#ffd27a',
    hard: '#8fd18a',
    small: '#f0b070',
    soft: '#b8d8ff',
    dark: '#ff5a4a',
    ember: '#ff9a4d',
    beam: '#ffe08a',
    lane: '#ff5a4a',
  }),
  /** Material costs placed from the pack (item ids: (O)390 Stone, (O)388 Wood). */
  COSTS: Object.freeze({
    brazier: Object.freeze({ '(O)390': 6, '(O)388': 1 }),
    reflector: Object.freeze({ '(O)390': 4, '(O)388': 1 }),
  }),
  /** Facing index -> [dx, dy] (0 up, 1 right, 2 down, 3 left — Character.FACING order). */
  FACING_DELTAS: Object.freeze([
    Object.freeze([0, -1]),
    Object.freeze([1, 0]),
    Object.freeze([0, 1]),
    Object.freeze([-1, 0]),
  ]),
});

/** Clamp a facing value to 0..3 (default 2 = down). */
export function normalizeFacing(facing) {
  if (!Number.isInteger(facing) || facing < 0 || facing > 3) return 2;
  return facing;
}

/** The next clockwise reflector facing (0→1→2→3→0). */
export function nextReflectorFacing(facing) {
  return (normalizeFacing(facing) + 1) % 4;
}

/** Distance from point (px,py) to the segment a-b. */
function pointSegmentDistance(ax, ay, bx, by, px, py) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (!(lenSq > 0)) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * vx + (py - ay) * vy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Pair every Ember Brazier on one location with its nearest other brazier within 8 tiles. Each
 * brazier contributes at most one link; mutual choices collapse to one pair, and ties break by
 * lower array index so the result is deterministic. Non-brazier lights are ignored.
 * @param {Array<object>} lights
 * @returns {Array<{ aIndex: number, bIndex: number, distance: number }>}
 */
export function brazierLinks(lights) {
  if (!Array.isArray(lights)) return [];
  const braziers = [];
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    if (l != null && l.kind === 'brazier' && l.repels !== false) braziers.push(l);
  }
  const pairs = new Map();
  const range = LIGHT_NETWORK.BRAZIER_LINK_RANGE;
  for (let i = 0; i < braziers.length; i++) {
    let best = -1;
    let bestDist = Infinity;
    for (let j = 0; j < braziers.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(braziers[i].x - braziers[j].x, braziers[i].y - braziers[j].y);
      if (d > range + 1e-9) continue;
      if (d < bestDist - 1e-9 || (Math.abs(d - bestDist) <= 1e-9 && j < best)) {
        best = j;
        bestDist = d;
      }
    }
    if (best < 0) continue;
    const lo = Math.min(i, best);
    const hi = Math.max(i, best);
    const key = `${lo}:${hi}`;
    if (!pairs.has(key)) pairs.set(key, { aIndex: lo, bIndex: hi, distance: bestDist });
  }
  return [...pairs.values()].sort((p, q) => (p.aIndex - q.aIndex) || (p.bIndex - q.bIndex));
}

// Fix the link indices to point at the FILTERED brazier list order: callers that need the actual
// light objects use `brazierLinksDetailed`, which returns references.
/**
 * Like {@link brazierLinks} but returns the linked light objects directly (used by layers/tests).
 * @param {Array<object>} lights
 * @returns {Array<{ a: object, b: object, distance: number }>}
 */
export function brazierLinksDetailed(lights) {
  if (!Array.isArray(lights)) return [];
  const braziers = lights.filter((l) => l != null && l.kind === 'brazier' && l.repels !== false);
  return brazierLinks(braziers).map((p) => ({
    a: braziers[p.aIndex],
    b: braziers[p.bIndex],
    distance: p.distance,
  }));
}

/** Ids of every brazier that participates in at least one ember link. */
export function brazierLinkIds(lights) {
  const ids = [];
  for (const link of brazierLinksDetailed(lights)) {
    if (link.a?.id != null && !ids.includes(link.a.id)) ids.push(link.a.id);
    if (link.b?.id != null && !ids.includes(link.b.id)) ids.push(link.b.id);
  }
  return ids;
}

/**
 * Is the tile (x, y) on any ember-line segment between a linked brazier pair? Accepts any light
 * array — non-braziers are ignored, so dynamic lantern/crop lights never affect the answer.
 * @param {Array<object>} lights
 * @param {number} x @param {number} y
 * @returns {boolean}
 */
export function onEmberLine(lights, x, y) {
  for (const link of brazierLinksDetailed(lights)) {
    if (pointSegmentDistance(link.a.x, link.a.y, link.b.x, link.b.y, x, y) <= LIGHT_NETWORK.EMBER_LINE_HALF_WIDTH + 1e-9) {
      return true;
    }
  }
  return false;
}

/**
 * Every integer tile whose centre lies on an ember-line segment between linked braziers (used by
 * tests and the sight overlay — sorted by y then x).
 * @param {Array<object>} lights
 * @returns {Array<{ x: number, y: number }>}
 */
export function emberLineTiles(lights) {
  const tiles = new Map();
  const half = LIGHT_NETWORK.EMBER_LINE_HALF_WIDTH + 1e-9;
  for (const link of brazierLinksDetailed(lights)) {
    const minX = Math.floor(Math.min(link.a.x, link.b.x) - 1);
    const maxX = Math.ceil(Math.max(link.a.x, link.b.x) + 1);
    const minY = Math.floor(Math.min(link.a.y, link.b.y) - 1);
    const maxY = Math.ceil(Math.max(link.a.y, link.b.y) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (pointSegmentDistance(link.a.x, link.a.y, link.b.x, link.b.y, x, y) <= half) {
          tiles.set(`${x},${y}`, { x, y });
        }
      }
    }
  }
  return [...tiles.values()].sort((p, q) => (p.y - q.y) || (p.x - q.x));
}

/**
 * Would a Blight-Crawler stepping from (fromX, fromY) toward (targetX, targetY) halt on an
 * ember-line? Uses the same dominant-axis step rule as `stepToward` (vertical wins ties), probes
 * the tile the step would enter, and answers whether that tile lies on an ember-line.
 * @param {Array<object>} lights
 * @param {number} fromX @param {number} fromY @param {number} targetX @param {number} targetY
 * @returns {boolean}
 */
export function emberLineBlocksStep(lights, fromX, fromY, targetX, targetY) {
  const dx = targetX - fromX;
  const dy = targetY - fromY;
  if (dx === 0 && dy === 0) return false;
  const dominantVertical = Math.abs(dy) >= Math.abs(dx);
  const next = dominantVertical
    ? { x: fromX, y: fromY + Math.sign(dy) }
    : { x: fromX + Math.sign(dx), y: fromY };
  return onEmberLine(lights, next.x, next.y);
}

/**
 * The 10 beam tiles in front of a Reflector Post (steps 1..10 along its facing).
 * @param {{ x: number, y: number, facing?: number }} light
 * @returns {Array<{ x: number, y: number }>}
 */
export function reflectorBeamTiles(light) {
  if (light == null || !Number.isFinite(light.x) || !Number.isFinite(light.y)) return [];
  const [dx, dy] = LIGHT_NETWORK.FACING_DELTAS[normalizeFacing(light.facing)];
  const tiles = [];
  for (let step = 1; step <= LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH; step++) {
    tiles.push({ x: light.x + dx * step, y: light.y + dy * step });
  }
  return tiles;
}

/**
 * Beam endpoints in tile coordinates: the post at (x0,y0) and the last beam tile at (x1,y1).
 * @param {{ x: number, y: number, facing?: number }} light
 * @returns {{ x0: number, y0: number, x1: number, y1: number, dx: number, dy: number }}
 */
export function reflectorBeamSegment(light) {
  const facing = normalizeFacing(light?.facing);
  const [dx, dy] = LIGHT_NETWORK.FACING_DELTAS[facing];
  const x0 = Number(light?.x) || 0;
  const y0 = Number(light?.y) || 0;
  return {
    x0, y0,
    x1: x0 + dx * LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH,
    y1: y0 + dy * LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH,
    dx, dy,
  };
}

/** Does a Reflector Post's narrow beam cover tile (x, y)? (Steps 1..10 only — never the post tile.) */
export function reflectorCovers(light, x, y) {
  if (light == null) return false;
  const facing = normalizeFacing(light.facing);
  const [dx, dy] = LIGHT_NETWORK.FACING_DELTAS[facing];
  const relX = x - light.x;
  const relY = y - light.y;
  const step = relX * dx + relY * dy;
  if (step < 1 || step > LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH) return false;
  return relX * dy - relY * dx === 0; // on the cardinal axis through the post
}

/**
 * The extra coverage contributed by the network structures (ember lines + reflector beams) at a
 * tile. LightRegistry folds this into `bestCoverTier`; the regular radius loop already covers the
 * brazier / reflector cores. `excludeId` drops a light from the link computation too.
 * @param {Array<object>} lights
 * @param {number} x @param {number} y
 * @param {string|null} [excludeId=null]
 * @returns {'none'|'small'|'hard'}
 */
export function networkBonusTier(lights, x, y, excludeId = null) {
  if (!Array.isArray(lights)) return 'none';
  const active = lights.filter((l) => l != null && l.repels !== false && (excludeId == null || l.id !== excludeId));
  const braziers = active.filter((l) => l.kind === 'brazier');
  if (braziers.length >= 2 && onEmberLine(braziers, x, y)) return LIGHT_NETWORK.EMBER_LINE_TIER;
  for (const l of active) {
    if (l.kind === 'reflector' && reflectorCovers(l, x, y)) return LIGHT_NETWORK.REFLECTOR_BEAM_TIER;
  }
  return 'none';
}

/**
 * The missing materials for placing a network light, or null for an unknown kind.
 * @param {'brazier'|'reflector'} kind
 * @param {(itemId: string) => number} countOf inventory stack count
 * @returns {Array<{ itemId: string, need: number, have: number }>|null}
 */
export function missingNetworkMaterials(kind, countOf) {
  const cost = LIGHT_NETWORK.COSTS[kind];
  if (cost == null) return null;
  const missing = [];
  for (const [itemId, need] of Object.entries(cost)) {
    const have = typeof countOf === 'function' ? Math.max(0, Number(countOf(itemId)) || 0) : 0;
    if (have < need) missing.push({ itemId, need, have });
  }
  return missing;
}

/**
 * Lantern Sight planning geometry: the compass sectors around the farmer that still have at least
 * one open (unlit, on-map) sample at the raid spawn ring radii (10 / 15 / 20 tiles by default).
 * Sectors start at north (angle -π/2) and run clockwise; the overlay draws an inward-pointing red
 * arrow for each open sector. Pure: the caller supplies the map/light predicates.
 *
 * @param {object} [input]
 * @param {{ x: number, y: number }} [input.origin] the farmer's tile
 * @param {number} [input.sectorCount=12]
 * @param {ReadonlyArray<number>} [input.radii=[10,15,20]]
 * @param {(x: number, y: number) => boolean} [input.isOnMap]
 * @param {(x: number, y: number) => boolean} [input.isOpen] true when the tile is a dark spawn lane
 * @returns {Array<{ sector: number, angle: number, dirX: number, dirY: number, openCount: number,
 *   nearestRadius: number, samples: Array<{ r: number, x: number, y: number }> }>}
 */
export function raidApproachLanes({
  origin = { x: 0, y: 0 },
  sectorCount = LIGHT_NETWORK.SIGHT_SECTORS,
  radii = LIGHT_NETWORK.SIGHT_RADII,
  isOnMap = () => true,
  isOpen = () => false,
} = {}) {
  const count = Math.max(1, Number.isInteger(sectorCount) ? sectorCount : LIGHT_NETWORK.SIGHT_SECTORS);
  const ring = Array.isArray(radii) ? radii : LIGHT_NETWORK.SIGHT_RADII;
  const ox = Number(origin?.x) || 0;
  const oy = Number(origin?.y) || 0;
  const lanes = [];
  for (let sector = 0; sector < count; sector++) {
    const angle = -Math.PI / 2 + (sector * Math.PI * 2) / count;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const samples = [];
    for (const r of ring) {
      if (!(Number.isFinite(r) && r > 0)) continue;
      const x = Math.round(ox + dirX * r);
      const y = Math.round(oy + dirY * r);
      if (isOnMap(x, y) !== true) continue;
      if (isOpen(x, y) !== true) continue;
      samples.push({ r, x, y });
    }
    if (samples.length === 0) continue;
    lanes.push({
      sector, angle, dirX, dirY,
      openCount: samples.length,
      nearestRadius: samples[0].r,
      samples,
    });
  }
  return lanes;
}
