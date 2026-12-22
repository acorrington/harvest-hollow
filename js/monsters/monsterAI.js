/**
 * monsterAI.js — the headless monster AI layer (M4 Chunk 2).
 *
 * The consult's contract (Gate 1, item b): ONE headless `tickMonsters(monsters, worldCtx, dt)`
 * that drives every archetype and returns a list of structured EVENTS. Characters never import
 * this file — the shell (game.js, a later chunk) wires it, and so do the unit tests. Each
 * archetype dispatches on `monster.archetype` (the duck-tags `monsterData.js` pins).
 *
 * What this layer does NOT do: damage (Chunk 3's combat resolver owns the hit math), rendering
 * (`games/harvest-hollow/` owns the sprites and the mine overlay), or persistence (monsters are
 * never serialized — the per-monster `ai` state this file lazily attaches lives and dies with the
 * instance; Q-147's save rule already says so).
 *
 * The movement contract is the engine's, not a reimplementation:
 *   - direction flags are plain public fields (`moveUp/moveRight/moveDown/moveLeft`); the file
 *     sets ONE flag per tick by direct field write, never `setMoving*(false)` — that calls
 *     `halt()` and zeroes every flag and velocity (Monster.js L599-609);
 *   - `monster.movePosition(deltaMs)` is the only mover: it gates on `stunTime` (L775 — a stunned
 *     monster does not move at all, channel included), runs the velocity arm (knockback/lunge
 *     impulses, damped by `slipperiness`, subtract-y convention) and the direction arm in the same
 *     call;
 *   - the engine's own `update()` chase quirk (Monster.js L660-668 inverts x when the player is
 *     below the monster) is NOT reproduced — `tickMonsters` computes directions itself and never
 *     calls `behaviorAtGameTick`/`update`.
 *
 * @module js/monsters/monsterAI.js
 */

import { FACING } from '../characters/Character.js';
import { lightsFor, getSafetyState, getSafetyStateExcluding, removeLight } from '../lighting/LightRegistry.js';
// M18 (Q-196): ember-lines between linked Ember Braziers halt Blight-Crawlers at the line.
import { emberLineBlocksStep } from '../lighting/lightNetwork.js';
// M19 (Q-197): a real scarecrow's crop ward / the scarecrow mimic's lunge constant.
import { cropWardCovers, SCARECROW_NIGHT } from './paranoiaTells.js';
import { tileKey } from '../constants.js';

/**
 * The Wisp-Lure's lunge impulse in pixels/frame at 60 Hz (source's `setTrajectory` units; the
 * engine damps it by `slipperiness` on every tick — Monster.js L821-827). A flat, data-free
 * constant: the archetype's own numbers (drain, range) live on the instance; the impulse is this
 * layer's tuning. Y uses the engine's subtract convention (positive yVelocity moves UP).
 */
export const WISP_LUNGE_IMPULSE = 3.2;

/** Lazily attach/reuse the per-monster AI state. Monsters are never serialized, so these
 *  fields are safe (Q-147). `retargetMs` throttles the torch/crop scan; the rest are the
 *  episode/standoff/lunge/wail hysteresis flags the archetype rules need. */
function ensureAi(monster) {
  if (!monster.ai) {
    monster.ai = {
      channelMs: 0,          // Blight-Crawler: elapsed torch-snuff channel, ms
      torchTarget: null,     // the light id currently being snuffed
      cropEpisodeTile: null, // tileKey of the tile the current blight episode started on (null = none)
      cropTarget: null,      // Blight-Crawler: nearest unlit-crop tile from the last scan
      torchTiles: null,      // Blight-Crawler: the lone-torch tiles from the last scan
      cropTiles: null,       // Blight-Crawler: the unlit-crop tiles from the last scan
      standoff: false,       // Hollowed: the one-shot standoff event fired
      lunged: false,         // Wisp-Lure: the lunge has been released
      retargetMs: 0,         // throttle for the Blight-Crawler's nearest-target scan
      screamTimerMs: null,   // Wailer: ms until the next ambient scream / wail (Q-172)
      wailing: false,        // Wailer: in the 1.3 s wail wind-up
      wailMs: 0,             // Wailer: wind-up remaining, ms
    };
  }
  return monster.ai;
}

/** The nearest target tile among a list, or null. Distance is in tiles (hypot of tile deltas). */
function nearestTile(monster, tiles) {
  let best = null;
  let bestDist = Infinity;
  for (const t of tiles) {
    const d = Math.hypot(t.x - monster.tile.x, t.y - monster.tile.y);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

/** Point `monster` at `target` by writing ONE direction flag. The engine's direction arm then
 *  faces the monster on the first step (Monster.js `_directionArm`). */
function stepToward(monster, target) {
  monster.moveUp = false;
  monster.moveRight = false;
  monster.moveDown = false;
  monster.moveLeft = false;
  const dx = target.x - monster.tile.x;
  const dy = target.y - monster.tile.y;
  // Dominant axis wins; ties go vertical-first (the engine's else-if chain order is up→right→
  // down→left, and a 1-tile step on the dominant axis is the only move this layer makes).
  if (Math.abs(dy) >= Math.abs(dx)) {
    if (dy < 0) monster.moveUp = true;
    else if (dy > 0) monster.moveDown = true;
    else if (dx > 0) monster.moveRight = true;
    else if (dx < 0) monster.moveLeft = true;
  } else {
    if (dx > 0) monster.moveRight = true;
    else if (dx < 0) monster.moveLeft = true;
    else if (dy < 0) monster.moveUp = true;
    else if (dy > 0) monster.moveDown = true;
  }
}

/**
 * Face `monster` at `target` the manual way: the engine has no `faceTowards` (Character has only
 * `faceDirection(direction)` with the FACING constants 0 up / 1 right / 2 down / 3 left), and
 * `_directionArm` re-faces from the movement flags only while moving. The Hollowed's standoff
 * needs a face while standing still, so compute it here from the tile delta. Ties (equal |dx|,
 * |dy|) prefer the dominant chase axis the caller used; a pure diagonal delta faces vertical.
 */
function faceTowards(monster, target) {
  const dx = target.x - monster.tile.x;
  const dy = target.y - monster.tile.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    monster.faceDirection(dx >= 0 ? FACING.RIGHT : FACING.LEFT);
  } else {
    monster.faceDirection(dy >= 0 ? FACING.DOWN : FACING.UP);
  }
}

/** The Blight-Crawler's unlit-crop tiles in the location: every HoeDirt whose crop is alive but
 *  immature (`isMature` false — a mature crop is past the "delays growth" rule) and not dead, AND
 *  whose tile carries no light at all ({@link getSafetyState} answers tier 'none'). The spec's
 *  "unlit crop" is the light registry's answer, not a clock reading: tier is time-independent, so
 *  a torch, ward, streetlamp or lantern all make the crop lit and untargetable. `worldCtx`
 *  carries the `{ minute, lantern, dark, indoor }` fields the registry query reads. */
function unlitCropTiles(worldCtx) {
  const tiles = [];
  if (!worldCtx || !worldCtx.location || !worldCtx.location.terrainFeatures) return tiles;
  for (const feature of worldCtx.location.terrainFeatures.values()) {
    if (!feature?.crop || feature.crop.dead || feature.crop.isMature) continue;
    const cover = getSafetyState(worldCtx.registry, worldCtx.locationKey, feature.tile.x, feature.tile.y, worldCtx);
    if (cover.tier !== 'none') continue;
    // M19 (Q-197): a real scarecrow's ward keeps the crops around it off the Crawler's menu.
    if (cropWardCovers(worldCtx.cropWards, feature.tile.x, feature.tile.y)) continue;
    tiles.push({ x: feature.tile.x, y: feature.tile.y });
  }
  return tiles;
}

/**
 * The Blight-Crawler's torch tiles: every lit torch in the registry that is LONE — no OTHER
 * repel light covers its tile ({@link getSafetyStateExcluding} with the torch's own id excluded
 * answers tier 'none'). Statics (streetlamps, porch lights) are NOT snuffable by the rule; only
 * placed torches are, and only the lone ones.
 */
function loneTorchTiles(monster, worldCtx) {
  const tiles = [];
  const lights = lightsFor(worldCtx.registry, worldCtx.locationKey);
  for (const light of lights) {
    if (light.kind !== 'torch') continue;
    const covering = getSafetyStateExcluding(
      worldCtx.registry,
      worldCtx.locationKey,
      light.x,
      light.y,
      worldCtx,
      light.id,
    );
    if (covering.tier === 'none') tiles.push({ x: light.x, y: light.y, light });
  }
  return tiles;
}

/**
 * The Blight-Crawler's crop-blight episode on one tile (spec + Q-148). Each unlit, alive,
 * immature crop carries its own `blightCount` (a demo-extension field, Q-148). A NEW ARRIVAL
 * on a crop tile applies blight #1 — counter +1 AND the growth pushed back
 * `cropBlightDelayDays` days (`cropBlighted` event); when the counter already sits at
 * `blightDestroysAfter - 1`, this visit is the crop's SECOND SEPARATE visit and DESTROYS it —
 * counter +1, `crop.kill()` (`cropDestroyed` event). STAYING on the episode tile is a no-op
 * (no repeat blight while standing): destruction requires leaving and re-arriving, matching
 * "destroyed if blighted twice". The caller clears `ai.cropEpisodeTile` when the monster
 * leaves a blightable tile (off-crop, crop dead, crop mature), so the next visit re-arms.
 */
function applyCropBlight(monster, worldCtx, ai, event) {
  const tile = monster.tile;
  // Caller's guarantee: a blightable crop sits here AND this is not a stay on the episode tile.
  const crop = worldCtx.location.getTerrainFeatureAt(tile.x, tile.y)?.crop;
  if ((crop.blightCount ?? 0) >= (monster.blightDestroysAfter ?? 2) - 1) {
    crop.blightCount = (crop.blightCount ?? 0) + 1;
    crop.kill();
    ai.cropEpisodeTile = tileKey(tile.x, tile.y);
    event.push({ type: 'cropDestroyed', monster, tile: { x: tile.x, y: tile.y } });
    return;
  }
  crop.blightCount = (crop.blightCount ?? 0) + 1;
  // Growth delay: push the current phase back one day. A crop already at phase 0 (freshly
  // regrown) stays at 0 — the push is a no-op there, which is the documented behavior.
  crop.dayOfCurrentPhase = Math.max(0, crop.dayOfCurrentPhase - (monster.cropBlightDelayDays ?? 1));
  ai.cropEpisodeTile = tileKey(tile.x, tile.y);
  event.push({
    type: 'cropBlighted',
    monster,
    tile: { x: tile.x, y: tile.y },
    blightCount: crop.blightCount,
  });
}

/**
 * The Blight-Crawler's tick: nearest of (lone torch tiles, unlit crop tiles); no target → chase
 * the player (the standard `withinPlayerThreshold` gate keeps it idle when the player is far).
 * Standing on a torch tile starts the 3s snuff channel (halted — the monster does not move while
 * channeling, and the channel freezes under stun because `movePosition`'s stun gate never runs
 * while stunned and this layer skips the archetype dispatch entirely); standing on an unlit crop
 * tile runs the blight episode.
 */
function tickBlightCrawler(monster, worldCtx, dt, event) {
  const ai = ensureAi(monster);
  const deltaMs = dt * 1000;
  const tiles = monster.tile;

  // ---- Crop episode: runs whenever the crawler stands on a crop tile, even mid-channel. ----
  const cropFeature = worldCtx.location?.getTerrainFeatureAt?.(tiles.x, tiles.y);
  const crop = cropFeature?.crop;
  // A LIT crop (any light covering its tile) is not blightable — the spec's rush target is an
  // UNLIT crop, so a lit one resets the episode exactly like a gone or mature crop. M19 (Q-197): a
  // real scarecrow's crop ward protects its neighbourhood the same way.
  const lit = crop != null && !crop.dead && !crop.isMature &&
    (getSafetyState(worldCtx.registry, worldCtx.locationKey, tiles.x, tiles.y, worldCtx).tier !== 'none'
      || cropWardCovers(worldCtx.cropWards, tiles.x, tiles.y));
  if (!crop || crop.dead || crop.isMature || lit) {
    // Not on a blightable crop: the episode resets (left the tile, or the crop is gone/mature/lit).
    ai.cropEpisodeTile = null;
  } else if (ai.cropEpisodeTile !== tileKey(tiles.x, tiles.y)) {
    // New arrival on a crop tile: blight #1 — or destroy, when this is the crop's second visit.
    applyCropBlight(monster, worldCtx, ai, event);
  }
  // Staying on the episode tile: a no-op — destruction requires leaving and re-arriving.

  // M18 (Q-196): an ember-line between linked Ember Braziers halts a Blight-Crawler at its edge —
  // probe the dominant-axis next tile toward `target` (emberLineBlocksStep) before any step.
  const emberBlocked = (target) => target != null && emberLineBlocksStep(
    lightsFor(worldCtx.registry, worldCtx.locationKey),
    tiles.x, tiles.y, target.x, target.y,
  );

  // M13 (Q-192) Fog-Wall: a surface Crawler with a lit lantern on the field chases the lantern
  // carrier directly (ungated). The crop-blight episode above still applies, and the M10 fog-wave
  // Crawlers (`fogNightCrawler`) keep their crop/torch targeting so the farm-defense loop holds.
  // M20 (Q-198): the Hollow Tide's crop-hunting Crawlers (`hollowTideCrawler`) keep their crop /
  // torch targeting on a Fog-Wall + Hollow Tide night, like the M10 fog-wave Crawlers.
  if (worldCtx.fogWall === true && worldCtx.lantern != null && monster.fogNightCrawler !== true
    && monster.hollowTideCrawler !== true) {
    const player = monster.findPlayer();
    if (player) {
      ai.channelMs = 0;
      if (emberBlocked(player.tile)) {
        monster.halt();
        return;
      }
      stepToward(monster, player.tile);
      monster.movePosition(deltaMs);
      return;
    }
  }

  // ---- Torch channel: standing on the torch being snuffed → channel, halt, snuff at 3s. ----
  const torchHere = ai.torchTarget
    ? lightsFor(worldCtx.registry, worldCtx.locationKey).find((l) => l.id === ai.torchTarget)
    : null;
  if (torchHere && torchHere.x === tiles.x && torchHere.y === tiles.y) {
    ai.channelMs += deltaMs;
    monster.halt();
    if (ai.channelMs >= (monster.torchSnuffSeconds ?? 3) * 1000) {
      removeLight(worldCtx.registry, torchHere); // atomic: the demo's torches are registry-only (Q-149)
      event.push({ type: 'torchSnuffed', monster, tile: { x: tiles.x, y: tiles.y }, lightId: torchHere.id });
      ai.channelMs = 0;
      ai.torchTarget = null;
      // Drop the snuffed torch from the throttled scan list so the crawler re-targets at once
      // instead of lingering on the stale tile for up to the 500 ms rescan.
      if (ai.torchTiles) ai.torchTiles = ai.torchTiles.filter((t) => t.light?.id !== torchHere.id);
    }
    return;
  }
  ai.channelMs = 0; // moved off the torch (or lost it): the channel resets

  // ---- Retarget (throttled): nearest lone torch or unlit crop. ----
  ai.retargetMs -= deltaMs;
  if (ai.retargetMs <= 0) {
    ai.retargetMs = 500; // rescan every 500 ms
    ai.torchTiles = loneTorchTiles(monster, worldCtx);
    ai.cropTiles = unlitCropTiles(worldCtx);
    ai.torchTarget = nearestTile(monster, ai.torchTiles)?.light?.id ?? null;
    ai.cropTarget = nearestTile(monster, ai.cropTiles); // scan-time snapshot, for the tests' visibility
  }

  // ---- Pick the nearest target among the last scan; chase the player when there is none. ----
  // The scan is throttled, but the nearest pick recomputes every tick — the monster's tile moves
  // between scans. The pick is the NEAREST of the two lists (the docstring's promise); an exact
  // distance tie goes to the torch — snuffing is the destructive goal, and the tie-break keeps
  // the scan deterministic.
  const torchTarget = nearestTile(monster, ai.torchTiles ?? []);
  const cropTarget = nearestTile(monster, ai.cropTiles ?? []);
  let target = torchTarget;
  if (cropTarget != null) {
    if (target == null) target = cropTarget;
    else {
      const torchDist = Math.hypot(torchTarget.x - tiles.x, torchTarget.y - tiles.y);
      const cropDist = Math.hypot(cropTarget.x - tiles.x, cropTarget.y - tiles.y);
      if (cropDist < torchDist) target = cropTarget;
    }
  }
  if (target) {
    // M18 (Q-196): an ember-line in the way halts the Crawler (it never crosses the line).
    if (emberBlocked(target)) {
      monster.halt();
      return;
    }
    stepToward(monster, target);
    monster.movePosition(deltaMs);
    // Landing exactly on the torch tile arms the channel for the NEXT tick's check.
    return;
  }
  // Fallback: chase the player, gated by the engine's own farmer/hidden filter.
  if (monster.withinPlayerThreshold()) {
    const player = monster.findPlayer();
    if (player) {
      if (emberBlocked(player.tile)) {
        monster.halt();
        return;
      }
      stepToward(monster, player.tile);
      monster.movePosition(deltaMs);
    }
  }
}

/**
 * The Wisp-Lure's tick: stationary while disguised; the player inside `lungeRangeTiles`
 * releases the lunge (one-shot `wispLunged` event + a `setTrajectory` impulse toward the
 * player) and falls through to the chase on the SAME tick, so the impulse integrates while the
 * disguise drops. Once revealed it chases ungated — the wisp stalks whenever a player exists.
 * The impulse is damped by `slipperiness` on the engine's velocity arm (Monster.js L821-827).
 */
function tickWispLure(monster, worldCtx, dt, event) {
  const ai = ensureAi(monster);
  const deltaMs = dt * 1000;

  if (monster.disguised) {
    // Stationary: no flags, no movement. Only the lunge trigger can wake it.
    monster.halt();
    const player = monster.findPlayer();
    if (!player) return;
    const dist = Math.hypot(player.tile.x - monster.tile.x, player.tile.y - monster.tile.y);
    if (dist > (monster.lungeRangeTiles ?? 2.5) || ai.lunged) return;
    // Lunge release: the one-shot impulse toward the player, then fall through to the chase.
    ai.lunged = true;
    monster.disguised = false;
    const dx = player.tile.x - monster.tile.x;
    const dy = player.tile.y - monster.tile.y;
    // setTrajectory units are px/frame at 60 Hz; y uses the engine's subtract convention.
    monster.setTrajectory(dx * WISP_LUNGE_IMPULSE, -dy * WISP_LUNGE_IMPULSE);
    event.push({ type: 'wispLunged', monster, tile: { x: monster.tile.x, y: monster.tile.y } });
  }

  // Revealed: chase the player — ungated.
  const player = monster.findPlayer();
  if (player) {
    stepToward(monster, player.tile);
    monster.movePosition(deltaMs);
  }
}

/**
 * M19 (Q-197): the Scarecrow Mimic's tick. Stationary while disguised; the farmer inside
 * `lungeRangeTiles` (2.0) — or a landed hit that chipped its health — releases the one-shot lunge
 * (a `scarecrowWoke` event + a `setTrajectory` impulse toward the player, scaled by
 * `lungeImpulseScale`) and falls through to the chase on the SAME tick. Once revealed it chases
 * ungated, like the Wisp-Lure.
 */
function tickScarecrowMimic(monster, worldCtx, dt, event) {
  const deltaMs = dt * 1000;
  const player = monster.findPlayer();
  if (monster.disguised) {
    monster.halt();
    if (!player) return;
    const dist = Math.hypot(player.tile.x - monster.tile.x, player.tile.y - monster.tile.y);
    const struck = Number.isFinite(monster.health) && Number.isFinite(monster.maxHealth)
      && monster.health < monster.maxHealth;
    if (!struck && dist > (monster.lungeRangeTiles ?? SCARECROW_NIGHT.lungeRangeTiles)) return;
    monster.disguised = false;
    monster.tellGlint = false;
    monster.tellHeadShift = 0;
    const dx = player.tile.x - monster.tile.x;
    const dy = player.tile.y - monster.tile.y;
    const scale = WISP_LUNGE_IMPULSE * (monster.lungeImpulseScale ?? 1.2);
    // The lunge vector is capped at the lunge range (2.0 tiles) so a ranged hit that wakes the
    // mimic from across the field still produces a one-lunge hop, never a map-crossing launch.
    const cap = Math.max(0.5, monster.lungeRangeTiles ?? SCARECROW_NIGHT.lungeRangeTiles);
    const wakeDist = Math.hypot(dx, dy);
    const reach = wakeDist > cap ? cap / wakeDist : 1;
    monster.setTrajectory(dx * reach * scale, -dy * reach * scale);
    event.push({ type: 'scarecrowWoke', monster, tile: { x: monster.tile.x, y: monster.tile.y } });
  }

  // Revealed: chase the player — ungated (the Wisp-Lure's revealed behaviour).
  if (player) {
    stepToward(monster, player.tile);
    monster.movePosition(deltaMs);
  }
}

/**
 * The Hollowed's tick: chase, but the next step is probed against the light registry — a HARD or
 * ABSOLUTE cover on the candidate tile (a Ward Post, a Streetlamp, a Farmhouse porch) BLOCKS the
 * step; soft (lantern) and small (torch) tiers do NOT. On block: halt, face the player, and fire
 * the one-shot `standoff` event with hysteresis (cleared when the block lifts).
 */
function tickHollowed(monster, worldCtx, dt, event) {
  const ai = ensureAi(monster);
  const deltaMs = dt * 1000;

  // Ungated chase: the Hollowed stalks whenever a player exists — the standoff is about the
  // safe-zone EDGE, not tile distance (the grounding names no threshold gate).
  const player = monster.findPlayer();
  if (!player) return;

  const dx = player.tile.x - monster.tile.x;
  const dy = player.tile.y - monster.tile.y;
  if (dx === 0 && dy === 0) return;

  // Probe the dominant-axis next tile — ties go VERTICAL, matching stepToward's own tie rule
  // (`Math.abs(dy) >= Math.abs(dx)`), so the probe always covers the tile the step lands on.
  // A tile under hard/absolute cover blocks the step. (After the dx==dy==0 guard above, a
  // vertical-dominant delta always has dy != 0 — the probe never degenerates to a no-op.)
  const dominantVertical = Math.abs(dy) >= Math.abs(dx);
  const next = dominantVertical
    ? { x: monster.tile.x, y: monster.tile.y + Math.sign(dy) }
    : { x: monster.tile.x + Math.sign(dx), y: monster.tile.y };
  const cover = getSafetyStateExcluding(worldCtx.registry, worldCtx.locationKey, next.x, next.y, worldCtx);
  const blocked = cover.tier === 'hard' || cover.tier === 'absolute';

  if (blocked) {
    // Standoff: halt at the edge, face the player, one-shot event with hysteresis.
    monster.halt();
    faceTowards(monster, player.tile);
    if (!ai.standoff) {
      ai.standoff = true;
      event.push({ type: 'standoff', monster, tile: { x: monster.tile.x, y: monster.tile.y } });
    }
    return;
  }

  // Unblocked: clear the hysteresis and step.
  ai.standoff = false;
  stepToward(monster, player.tile);
  monster.movePosition(deltaMs);
}

/**
 * The Deep-Dweller's tick: a stationary guard that chases only when the player is on its tile
 * (`moveTowardPlayerThreshold` defaults to 0 — the engine's exact-tile chase, Monster.js L155).
 */
function tickDeepDweller(monster, worldCtx, dt, event) {
  const deltaMs = dt * 1000;
  // Exact-tile guard: the Dweller holds its ore tile until the player stands ON it.
  if (!monster.withinPlayerThreshold()) return;
  const player = monster.findPlayer();
  if (player) {
    stepToward(monster, player.tile);
    monster.movePosition(deltaMs);
  }
}

/**
 * Q-172: The Wailer's tick. It always stalks the player across the active outdoor location
 * (dominant-axis steering like the others). It probes the next tile with
 * {@link getSafetyStateExcluding} and is stopped ONLY by tier `absolute` light (porch, streetlamp,
 * beacon) — hard Ward Posts, torches and the lantern do not hold it. Its scream timer runs every
 * tick: when it fires within `wailRangeTiles` (7) the Wailer halts, faces the player and enters a
 * `wailWindupMs` (1.3 s) wind-up (`wailerWindup` event, `monster.wailing = true` + `wailPulse`
 * for the painter), then emits `wailerWailed` and resets the 12 s cooldown. Outside 7 tiles the
 * scream is the ambient `wailerScream` event (no wind-up) and it keeps stalking. The shell
 * resolves the burst (damage/stamina/torch snuff). The first scream lands `firstScreamMs` (5 s)
 * after spawn; existing stun gates skip the tick and freeze the wind-up.
 */
function tickWailer(monster, worldCtx, dt, event) {
  const ai = ensureAi(monster);
  const deltaMs = dt * 1000;
  const player = monster.findPlayer();
  if (ai.screamTimerMs == null) ai.screamTimerMs = monster.firstScreamMs ?? 5000;

  if (ai.wailing) {
    monster.halt();
    if (player) faceTowards(monster, player.tile);
    ai.wailMs = Math.max(0, ai.wailMs - deltaMs);
    const windup = Math.max(1, monster.wailWindupMs ?? 1300);
    monster.wailing = true;
    monster.wailPulse = Math.max(0, Math.min(1, 1 - ai.wailMs / windup));
    if (ai.wailMs <= 0) {
      ai.wailing = false;
      monster.wailing = false;
      monster.wailPulse = 0;
      ai.screamTimerMs = monster.screamCooldownMs ?? 12000;
      event.push({
        type: 'wailerWailed',
        monster,
        tile: { x: monster.tile.x, y: monster.tile.y },
        radiusTiles: monster.wailRadiusTiles ?? 5,
        damage: monster.wailDamage ?? 14,
        staminaDrain: monster.wailStaminaDrain ?? 15,
      });
    }
    return;
  }

  ai.screamTimerMs = Math.max(0, ai.screamTimerMs - deltaMs);
  if (!player) return;
  const dx = player.tile.x - monster.tile.x;
  const dy = player.tile.y - monster.tile.y;
  const dist = Math.hypot(dx, dy);

  if (ai.screamTimerMs <= 0) {
    if (dist <= (monster.wailRangeTiles ?? 7)) {
      ai.wailing = true;
      ai.wailMs = monster.wailWindupMs ?? 1300;
      monster.wailing = true;
      monster.wailPulse = 0;
      monster.halt();
      faceTowards(monster, player.tile);
      event.push({ type: 'wailerWindup', monster, tile: { x: monster.tile.x, y: monster.tile.y } });
      return;
    }
    ai.screamTimerMs = monster.screamCooldownMs ?? 12000;
    event.push({ type: 'wailerScream', monster, tile: { x: monster.tile.x, y: monster.tile.y } });
  }

  if (dx === 0 && dy === 0) return;
  // The Wailer only respects absolute light (porch / streetlamp / beacon) — Ward Posts, torches
  // and the lantern do not stop its stride.
  const dominantVertical = Math.abs(dy) >= Math.abs(dx);
  const next = dominantVertical
    ? { x: monster.tile.x, y: monster.tile.y + Math.sign(dy) }
    : { x: monster.tile.x + Math.sign(dx), y: monster.tile.y };
  const cover = getSafetyStateExcluding(worldCtx.registry, worldCtx.locationKey, next.x, next.y, worldCtx);
  if (cover.tier === 'absolute') {
    monster.halt();
    faceTowards(monster, player.tile);
    return;
  }
  stepToward(monster, player.tile);
  monster.movePosition(deltaMs);
}

/** The archetype dispatch table: duck-tag → tick. Data-driven per the consult (item b). */
const ARCHETYPE_TICKS = Object.freeze({
  blightCrawler: tickBlightCrawler,
  wispLure: tickWispLure,
  scarecrowMimic: tickScarecrowMimic, // M19 (Q-197)
  hollowed: tickHollowed,
  deepDweller: tickDeepDweller,
  wailer: tickWailer,
});

/**
 * Tick every monster: decay the engine's timers (invincibility, stun — mirroring Monster.update
 * L709-726 so a stunned monster skips its archetype and cannot move), then dispatch on
 * `monster.archetype`. Returns the structured events this tick produced (possibly empty).
 *
 * @param {Array<object>} monsters the live monster instances
 * @param {object} worldCtx `{ registry, locationKey, minute, lantern, dark, indoor, location }`
 *        — the same shape the HUD's `getSafetyState` context uses, plus the GameLocation for
 *        crop/terrain access.
 * @param {number} dt seconds since the last tick (the engine's frame delta)
 * @returns {Array<object>} structured events: `torchSnuffed` / `cropBlighted` / `cropDestroyed` /
 *          `wispLunged` / `standoff`, each `{ type, monster, ...payload }`
 */
export function tickMonsters(monsters, worldCtx, dt) {
  const event = [];
  const deltaMs = dt * 1000;

  for (const monster of monsters) {
    // The engine's `addCharacter` (GameLocation.js L1985) sets `currentLocation` on spawn; the
    // headless driver syncs it here so `findPlayer()`/`withinPlayerThreshold()` (which read
    // `currentLocation`, Monster.js L353-403) answer without the shell wiring first.
    if (monster.currentLocation == null && worldCtx.location != null) {
      monster.currentLocation = worldCtx.location;
    }

    // ---- Timer decay: mirror Monster.update's own arms (ms, clamped at 0). ----
    if (monster.invincibleCountdown > 0) {
      monster.invincibleCountdown = Math.max(0, monster.invincibleCountdown - deltaMs);
    }
    const stunned = monster.stunTime > 0;
    if (stunned) {
      monster.stunTime = Math.max(0, monster.stunTime - Math.trunc(deltaMs));
    }
    if (stunned) {
      // Stunned monsters do not move at all — the engine's `movePosition` gate would refuse
      // anyway (L775), but the archetype dispatch (channel, lunge trigger, standoff) is skipped
      // so a stun genuinely freezes the behavior, channel included.
      monster._refreshCache();
      continue;
    }

    const tick = ARCHETYPE_TICKS[monster.archetype];
    if (tick) tick(monster, worldCtx, dt, event);
    monster._refreshCache();
  }
  return event;
}