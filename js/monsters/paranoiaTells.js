/**
 * paranoiaTells.js — M19 (Q-197): the pure rules behind the night's paranoia set-pieces and the
 * tells that let a careful player read them before it is too late.
 *
 * Three deterministic set pieces, layered on the existing night systems:
 *
 *   1. **Scarecrow Night** (nights 3, 7, 11, … — `SCARECROW_NIGHT.every` 4 from `first` 3, once the
 *      Day-1 onboarding closed and while Beacon #3 is unlit): at nightfall a scarecrow stands at
 *      one of four field-edge sockets around the Homestead field (`scarecrowPlanAt`). It is either
 *      a **real scarecrow** — a genuine straw guardian that wards crops within
 *      `SCARECROW_NIGHT.wardRadius` (4.5) tiles from the Blight-Crawler's crop-blight
 *      (`cropWardCovers`, fed to the AI as `worldCtx.cropWards`) — or a **Scarecrow Mimic**, a
 *      monster that stays frozen until the farmer comes within `lungeRangeTiles` (2.0) or strikes
 *      it. The tell (`scarecrowTellAt`): inside `tellRangeTiles` (7) a mimic's head turns toward
 *      the farmer and its eyes glint every `tellEveryMs` for `tellPulseMs`; a real scarecrow only
 *      sways in the wind. The choice of socket and real/mimic is deterministic over the seed and
 *      the night number.
 *   2. **Wisp-Lure decoy tell** (`wispTellAt`): a disguised Wisp-Lure's pale flame gutters once
 *      every `WISP_TELL.everyMs` for `WISP_TELL.pulseMs` while the farmer is within
 *      `WISP_TELL.rangeTiles` (7) — a flicker with no wind and no shadow. Revealed Wisp-Lures never
 *      gutter again.
 *   3. **Storm porch knock** (`PORCH_KNOCK`): on a Storm Night, between 22:30 (`startMinute` 1350)
 *      and 23:15 (`endMinute` 1395), something knocks three times at the farmhouse door
 *      (`porchKnockWindowAt`). The farmer can answer the door (E on the farmhouse door while the
 *      knock is live) or leave it. The outcome is deterministic over the seed and the night
 *      (`porchKnockOutcomeAt`): a **traveller** — a soaked stranger who leaves a Duskbell Bloom and
 *      two Duskbell Seeds — or a **mimic** — an ambush of two Blight-Crawlers at the door. The tell
 *      (`porchKnockTellsAt`): while the farmer is within `tellRangeTiles` (14), the knock repeats a
 *      tell line every `tellEveryMs` — a voice under the rain for a traveller, three slow even
 *      beats with no voice and no breath for a mimic.
 *
 * Pure and headless: no DOM, no engine, no session, no clock reads. The shell supplies the tiles
 * and elapsed real time; the module answers data.
 *
 * @module monsters/paranoiaTells
 */

/** Frozen tuning for Scarecrow Nights. */
export const SCARECROW_NIGHT = Object.freeze({
  /** Cadence: every 4th night ... */
  every: 4,
  /** ... first on Night 3 (nights 3, 7, 11, 15, …). */
  first: 3,
  /** A real scarecrow wards crops within this many tiles from Blight-Crawler blight. */
  wardRadius: 4.5,
  /** The mimic's head-turn / eye-glint tell shows while the farmer is within this many tiles. */
  tellRangeTiles: 7,
  /** Tell cycle: every `tellEveryMs` the mimic watches for `tellPulseMs`. */
  tellEveryMs: 2800,
  tellPulseMs: 750,
  /** Distance at which a disguised mimic drops the disguise and lunges (tiles). */
  lungeRangeTiles: 2.0,
  /**
   * Field-edge sockets around the Homestead field rect (one tile OUTSIDE each edge, never on the
   * tilled soil): west = (x0-1, y0+dy), north = (x0+dx, y0-1), east = (x1+1, y0+dy),
   * south = (x1+dx, y1+1). See {@link scarecrowSockets}.
   */
  sockets: Object.freeze([
    Object.freeze({ side: 'west', dy: 3 }),    // west edge, mid-field
    Object.freeze({ side: 'north', dx: 4 }),   // north edge
    Object.freeze({ side: 'east', dy: 5 }),    // east edge (x = field.x1 + 1)
    Object.freeze({ side: 'south', dx: -3 }),  // south edge (y = field.y1 + 1)
  ]),
});

/** Frozen tuning for the Wisp-Lure decoy tell. */
export const WISP_TELL = Object.freeze({
  rangeTiles: 7,
  everyMs: 3200,
  pulseMs: 650,
});

/** Frozen tuning + copy for the Storm porch knock. */
export const PORCH_KNOCK = Object.freeze({
  /** 22:30 — the knock begins (absolute minute of day). */
  startMinute: 22 * 60 + 30,
  /** 23:15 — if nobody answers, the knocking stops. */
  endMinute: 23 * 60 + 15,
  /** Tell cycle (real ms) while the farmer is near the farmhouse door. */
  tellEveryMs: 3600,
  tellPulseMs: 1600,
  /** How close (tiles, to the farmhouse door) the farmer must be to hear the tell. */
  tellRangeTiles: 14,
  /** How many Blight-Crawlers spill out when a mimic's door is answered. */
  ambushCrawlers: 2,
  /** What a traveller leaves behind (qualified item ids: Duskbell Bloom + 2 Duskbell Seeds). */
  travellerReward: Object.freeze([
    Object.freeze({ itemId: '(O)972', stack: 1 }),
    Object.freeze({ itemId: '(O)970', stack: 2 }),
  ]),
  lines: Object.freeze({
    start: 'Three knocks at the farmhouse door… then three more.',
    fade: 'The knocking stops. The rain keeps on.',
    travellerTell: 'A voice under the rain: "Please — I can see your lamp. Let me in!"',
    mimicTell: 'The knock comes again — three slow, even beats. No voice. No breath.',
    travellerAnswered: 'You open the door on a soaked traveller, who presses a warm bloom and two seeds into your hands and hurries back into the rain.',
    mimicAnswered: 'You open the door on nothing human — two Blight-Crawlers spill out of the rain!',
  }),
});

/**
 * Is tonight a Scarecrow Night? Deterministic over the calendar — no RNG, no stored state.
 * Nights 3, 7, 11, 15, … once onboarding closed, while Beacon #3 is unlit.
 * @param {{ daysPlayed?: number, day1IntroDone?: boolean, beacons?: object|null }} [state]
 * @returns {{ active: boolean, reason: string }}
 */
export function scarecrowNightAt({ daysPlayed = 1, day1IntroDone = false, beacons = null } = {}) {
  if (beacons?.mine === true) return { active: false, reason: 'beacon-3-highway-open' };
  if (day1IntroDone !== true) return { active: false, reason: 'day-1-onboarding' };
  const day = daysPlayed;
  const onCadence = Number.isInteger(day) && day >= SCARECROW_NIGHT.first
    && (day - SCARECROW_NIGHT.first) % SCARECROW_NIGHT.every === 0;
  if (!onCadence) return { active: false, reason: 'clear-night' };
  return { active: true, reason: 'scarecrow-night' };
}

/**
 * The four field-edge sockets around a field rect (pure over the rect).
 * @param {{ x0: number, y0: number, x1: number, y1: number }} field
 * @returns {Array<{ x: number, y: number }>}
 */
export function scarecrowSockets(field) {
  if (field == null) return [];
  const out = [];
  for (const s of SCARECROW_NIGHT.sockets) {
    if (s.side === 'west') out.push({ x: field.x0 - 1, y: field.y0 + s.dy });
    else if (s.side === 'north') out.push({ x: field.x0 + s.dx, y: field.y0 - 1 });
    else if (s.side === 'east') out.push({ x: field.x1 + 1, y: field.y0 + s.dy });
    else out.push({ x: field.x1 + s.dx, y: field.y1 + 1 }); // south
  }
  return out;
}

/**
 * Tonight's scarecrow plan — no scarecrow, a REAL one, or a Scarecrow Mimic — and the field-edge tile
 * it stands on. Deterministic over `seed` and `daysPlayed`; the optional `isOpen(tx, ty)` predicate
 * lets the shell skip a socket whose tile is blocked (it tries the sockets from the hashed start
 * index onward and wraps).
 *
 * @param {object} [input]
 * @param {number} [input.daysPlayed=1]
 * @param {boolean} [input.day1IntroDone=false]
 * @param {{ homestead?: boolean, woods?: boolean, mine?: boolean }|null} [input.beacons=null]
 * @param {number} [input.seed=0] the run's world seed
 * @param {{ x0: number, y0: number, x1: number, y1: number }|null} [input.field=null] the field rect
 * @param {((x: number, y: number) => boolean)|null} [input.isOpen=null] optional tile predicate
 * @returns {{ active: boolean, mimic: boolean, tile: { x: number, y: number }|null, socketIndex: number, reason: string }}
 */
export function scarecrowPlanAt({
  daysPlayed = 1,
  day1IntroDone = false,
  beacons = null,
  seed = 0,
  field = null,
  isOpen = null,
} = {}) {
  const idle = { active: false, mimic: false, tile: null, socketIndex: -1 };
  const due = scarecrowNightAt({ daysPlayed, day1IntroDone, beacons });
  if (!due.active) return { ...idle, reason: due.reason };
  const sockets = scarecrowSockets(field);
  if (sockets.length === 0) return { ...idle, reason: 'no-field' };
  const s = Math.trunc(Number(seed) || 0) >>> 0;
  const day = Number.isInteger(daysPlayed) ? daysPlayed : 1;
  const start = (s + day) % sockets.length;
  let picked = -1;
  let tile = null;
  for (let i = 0; i < sockets.length; i++) {
    const index = (start + i) % sockets.length;
    const candidate = sockets[index];
    let open = true;
    if (typeof isOpen === 'function') {
      try {
        open = isOpen(candidate.x, candidate.y) !== false;
      } catch {
        open = true;
      }
    }
    if (!open) continue;
    picked = index;
    tile = candidate;
    break;
  }
  if (picked < 0) return { ...idle, reason: 'no-socket' };
  // Deterministic coin: half the nights the straw man is real, half it is the mimic.
  const mimic = (((s + day * 7) % 2) + 2) % 2 === 0;
  return { active: true, mimic, tile: { x: tile.x, y: tile.y }, socketIndex: picked, reason: 'scarecrow-night' };
}

/**
 * The Scarecrow Mimic's tell at a moment: inside tell range it turns its head toward the farmer
 * (`headShift` -1 left / 1 right / 0 none, from `dxTiles`) and its eyes glint for `tellPulseMs`
 * every `tellEveryMs`. A real scarecrow (`mimic: false`) or a revealed mimic never tells.
 *
 * @param {object} [input]
 * @param {number} [input.elapsedMs=0] real ms since nightfall (the night's tell clock)
 * @param {number} [input.distanceTiles=Infinity] farmer distance in tiles
 * @param {number} [input.dxTiles=0] farmer tile x minus the mimic's tile x
 * @param {boolean} [input.mimic=false] is the scarecrow a mimic?
 * @param {boolean} [input.disguised=true] is it still disguised?
 * @returns {{ pulse: number|null, watching: boolean, glint: boolean, headShift: -1|0|1 }}
 */
export function scarecrowTellAt({
  elapsedMs = 0, distanceTiles = Infinity, dxTiles = 0, mimic = false, disguised = true,
} = {}) {
  const quiet = { pulse: null, watching: false, glint: false, headShift: 0 };
  if (mimic !== true || disguised !== true) return quiet;
  if (!(Number.isFinite(distanceTiles) && distanceTiles <= SCARECROW_NIGHT.tellRangeTiles)) return quiet;
  const t = Math.max(0, Number(elapsedMs) || 0);
  const cycle = Math.floor(t / SCARECROW_NIGHT.tellEveryMs);
  const within = t - cycle * SCARECROW_NIGHT.tellEveryMs;
  if (!(within < SCARECROW_NIGHT.tellPulseMs)) return quiet;
  const headShift = dxTiles > 0.25 ? 1 : dxTiles < -0.25 ? -1 : 0;
  return { pulse: cycle, watching: true, glint: true, headShift };
}

/**
 * The Wisp-Lure decoy tell: a disguised Wisp-Lure's pale flame gutters once per cycle while the
 * farmer is within `WISP_TELL.rangeTiles`. Revealed lures and distant ones never tell.
 *
 * @param {object} [input]
 * @param {number} [input.elapsedMs=0]
 * @param {number} [input.distanceTiles=Infinity]
 * @param {boolean} [input.disguised=true]
 * @returns {{ pulse: number|null, tell: boolean }}
 */
export function wispTellAt({ elapsedMs = 0, distanceTiles = Infinity, disguised = true } = {}) {
  if (disguised !== true) return { pulse: null, tell: false };
  if (!(Number.isFinite(distanceTiles) && distanceTiles <= WISP_TELL.rangeTiles)) return { pulse: null, tell: false };
  const t = Math.max(0, Number(elapsedMs) || 0);
  const cycle = Math.floor(t / WISP_TELL.everyMs);
  const within = t - cycle * WISP_TELL.everyMs;
  if (within < WISP_TELL.pulseMs) return { pulse: cycle, tell: true };
  return { pulse: null, tell: false };
}

/**
 * Is the Storm porch knock live right now? Only on a Storm Night, inside the 22:30–23:15 window,
 * and only while it has not been resolved (answered or faded) tonight.
 *
 * @param {object} [input]
 * @param {number} [input.minute=0] absolute minute of day
 * @param {boolean} [input.stormNight=false]
 * @param {boolean} [input.resolvedTonight=false]
 * @returns {boolean}
 */
export function porchKnockWindowAt({ minute = 0, stormNight = false, resolvedTonight = false } = {}) {
  if (stormNight !== true || resolvedTonight === true) return false;
  const m = Number(minute) || 0;
  return m >= PORCH_KNOCK.startMinute && m < PORCH_KNOCK.endMinute;
}

/**
 * Tonight's knock outcome — a traveller or a mimic — deterministic over the seed and the night
 * (the same inputs every time, so a reload or a re-entry cannot reroll it).
 *
 * @param {{ daysPlayed?: number, seed?: number }} [input]
 * @returns {{ mimic: boolean }}
 */
export function porchKnockOutcomeAt({ daysPlayed = 1, seed = 0 } = {}) {
  const s = Math.trunc(Number(seed) || 0) >>> 0;
  const day = Number.isInteger(daysPlayed) ? daysPlayed : 1;
  return { mimic: (((s + day * 11) % 2) + 2) % 2 === 0 };
}

/**
 * The porch knock's tell at a moment: while the farmer is near the farmhouse door (within
 * `tellRangeTiles`), a line surfaces every `tellEveryMs` for `tellPulseMs` — a voice under the rain
 * for a traveller, three slow even beats with no voice for a mimic.
 *
 * @param {object} [input]
 * @param {number} [input.elapsedMs=0] real ms since the knock began
 * @param {boolean} [input.mimic=false]
 * @param {number} [input.distanceTiles=Infinity] farmer distance to the farmhouse door
 * @returns {{ pulse: number|null, tell: boolean, line: string|null }}
 */
export function porchKnockTellsAt({ elapsedMs = 0, mimic = false, distanceTiles = Infinity } = {}) {
  const quiet = { pulse: null, tell: false, line: null };
  if (!(Number.isFinite(distanceTiles) && distanceTiles <= PORCH_KNOCK.tellRangeTiles)) return quiet;
  const t = Math.max(0, Number(elapsedMs) || 0);
  const cycle = Math.floor(t / PORCH_KNOCK.tellEveryMs);
  const within = t - cycle * PORCH_KNOCK.tellEveryMs;
  if (!(within < PORCH_KNOCK.tellPulseMs)) return quiet;
  return {
    pulse: cycle,
    tell: true,
    line: mimic === true ? PORCH_KNOCK.lines.mimicTell : PORCH_KNOCK.lines.travellerTell,
  };
}

/**
 * Does any active crop ward (e.g. a real scarecrow's `{ x, y, radius }`) cover the tile? Pure;
 * used by the Blight-Crawler AI to skip warded crops.
 *
 * @param {ReadonlyArray<{ x: number, y: number, radius?: number, radiusTiles?: number }>|null|undefined} wards
 * @param {number} tx @param {number} ty
 * @returns {boolean}
 */
export function cropWardCovers(wards, tx, ty) {
  if (!Array.isArray(wards) || wards.length === 0) return false;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return false;
  for (const ward of wards) {
    if (ward == null) continue;
    const wx = Number(ward.x);
    const wy = Number(ward.y);
    const radius = Number(ward.radius ?? ward.radiusTiles ?? SCARECROW_NIGHT.wardRadius);
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !(radius > 0)) continue;
    if (Math.hypot(wx - tx, wy - ty) <= radius) return true;
  }
  return false;
}
