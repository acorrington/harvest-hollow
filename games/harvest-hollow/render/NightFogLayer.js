/**
 * NightFogLayer.js — Q-171: the outdoor night fog. Draws to the `fog` buffer (order 25, between the
 * light buffer and the ui) as the dark comes on: cool horizontal haze bands, pale fog veils creeping
 * in from the screen edges, and slow world-space fog banks that drift across the active outdoor
 * location. Density follows the clock's darkness curve — 0 through the day, ramping from the 18:00
 * curfew to full at the 19:30 nightfall, held through the night.
 *
 * Demo-only visual flourish: nothing here touches simulation state. The layer reads the active
 * location (`isOutdoors`), the dark-location predicate (the Mine and shafts stay fog-free — a
 * cave's dark is the lantern's job), `world.clock` and `state.drift` (which freezes while paused, so
 * the fog holds still under a pause/sleep). All drawing is plain Canvas 2D gradients and paths, so
 * it works headless with a stub context.
 *
 * @module render/NightFogLayer
 */
import { darknessAt, NIGHT_DARKNESS } from '../../../js/lighting/HollowClock.js';
import { ART_TILE, SIM_TILE } from '../constants.js';

/** World-space grid spacing of the drifting fog banks, in tiles (Q-171). */
export const FOG_BANK_SPACING_TILES = 12;

/** Deterministic per-cell hash (0..1) so the fog field is stable across frames and reloads. */
function hashCell(gx, gy, salt) {
  let h = Math.imul(gx | 0, 374761393) + Math.imul(gy | 0, 668265263) + Math.imul(salt | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function mod(value, span) {
  if (!(span > 0)) return 0;
  return ((value % span) + span) % span;
}

/**
 * Q-171: how thick the night fog is at a clock minute — 0 through the day, ramping with
 * {@link darknessAt} from the 18:00 curfew to 1.0 at nightfall, held at 1.0 through the night.
 * @param {number} minute absolute minute (360..1560)
 * @returns {number} 0..1
 */
export function fogDensityAt(minute) {
  const darkness = darknessAt(minute);
  if (!(darkness > 0)) return 0;
  return Math.max(0, Math.min(1, darkness / NIGHT_DARKNESS));
}

/**
 * Q-171: the deterministic field of drifting fog banks for a location of the given sim-pixel size
 * at a given drift time. Positions wrap around the location so the wind carries banks across the
 * whole map; each bank has a main lobe + an offset second lobe (deformed puffs), a radius in tiles
 * and an alpha multiplier.
 * @param {{ pixelWidth: number, pixelHeight: number, drift?: number, spacingTiles?: number }} options
 * @returns {Array<{ gx:number, gy:number, x:number, y:number, radiusTiles:number, alpha:number, ox:number, oy:number, r2:number }>}
 */
export function fogBankField({ pixelWidth, pixelHeight, drift = 0, spacingTiles = FOG_BANK_SPACING_TILES }) {
  if (!(pixelWidth > 0 && pixelHeight > 0)) return [];
  const sx = spacingTiles * SIM_TILE;
  const sy = spacingTiles * 0.75 * SIM_TILE;
  const cols = Math.max(1, Math.ceil(pixelWidth / sx));
  const rows = Math.max(1, Math.ceil(pixelHeight / sy));
  const t = Number.isFinite(drift) ? drift : 0;
  const banks = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const jx = (hashCell(gx, gy, 1) - 0.5) * sx * 0.8;
      const jy = (hashCell(gx, gy, 2) - 0.5) * sy * 0.8;
      const speed = 7 + hashCell(gx, gy, 3) * 13; // sim px / s: a slow ground wind
      const swayFreq = 0.05 + hashCell(gx, gy, 4) * 0.05;
      const swayPhase = hashCell(gx, gy, 5) * Math.PI * 2;
      const bobPhase = hashCell(gx, gy, 6) * Math.PI * 2;
      const x = mod((gx + 0.5) * sx + jx + t * speed + Math.sin(t * 0.13 + swayPhase) * sx * 0.12, pixelWidth);
      const y = mod((gy + 0.5) * sy + jy + Math.sin(t * swayFreq + bobPhase) * sy * 0.22, pixelHeight);
      banks.push({
        gx, gy, x, y,
        radiusTiles: 4.0 + hashCell(gx, gy, 7) * 3.2,
        alpha: 0.55 + hashCell(gx, gy, 8) * 0.45,
        ox: (hashCell(gx, gy, 9) - 0.5) * 1.5,
        oy: (hashCell(gx, gy, 10) - 0.5) * 0.6,
        r2: 0.55 + hashCell(gx, gy, 11) * 0.3,
      });
    }
  }
  return banks;
}

/** One soft, flattened radial fog puff in logical screen coordinates. */
function drawFogLobe(ctx, cx, cy, radius, scaleX, scaleY, alpha) {
  if (!(alpha > 0.002) || !(radius > 0)) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scaleX, scaleY);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, `rgba(196,212,232,${alpha.toFixed(3)})`);
  g.addColorStop(0.45, `rgba(170,190,216,${(alpha * 0.7).toFixed(3)})`);
  g.addColorStop(0.8, `rgba(132,154,184,${(alpha * 0.25).toFixed(3)})`);
  g.addColorStop(1, 'rgba(120,142,172,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Q-171: builds the night fog draw layer.
 * @param {object} deps
 * @param {import('../../../engine/GameSession.js').GameSession} deps.session active location lookup
 * @param {{ clock: number }} deps.world the FarmWorld (its `clock` minute drives the density)
 * @param {{ drift: number }} deps.state shell runtime state (frozen drift while paused)
 * @param {{ worldToLogical: (x:number, y:number) => { x:number, y:number } }} deps.camera camera
 * @param {(key: string) => boolean} [deps.isDarkLocation] dark-location predicate (Mine/shafts)
 * @param {() => boolean} [deps.fogBoost] M10 Fog Night read — true multiplies the band/veil/bank
 *   alphas by 1.55 (clamped at 1); omitted/false keeps the pre-M10 density exactly
 * @param {() => number} [deps.fogThin] M11 Beacon afterglow read — 0..1 fraction of the three
 *   Beacons lit; each lit flame thins the valley fog by 10% (up to 30% when all three burn)
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: { view: { logicalWidth: number, logicalHeight: number } }) => void }}
 */
export function createNightFogLayer({
  session, world, state, camera, isDarkLocation = () => false, fogBoost = () => false, fogThin = () => 0,
  fogWall = () => false,
  // M16 (Q-194): echo-cycle fog-wall density multiplier (1..2, clamped; 1/omitted = pre-M16).
  fogEcho = () => 1,
  // M20 (Q-198): Hollow Tide night-fog multiplier (1..2, clamped; 1/omitted = pre-M20). Applies
  // whenever the callback answers > 1 (any outdoor night), unlike fogEcho which only applies on a
  // Fog-Wall night.
  fogTide = () => 1,
}) {
  return {
    id: 'fog',
    target: 'fog',
    order: 25,
    draw(ctx, eng) {
      const key = session.activeLocationKey;
      const loc = session.activeLocation ?? world;
      // Outdoor-only: interiors (the shelter rule) and the dark Mine/shafts never see the fog veil.
      if (isDarkLocation(key) || loc.isOutdoors !== true) return;
      const density = fogDensityAt(world.clock);
      if (!(density > 0.01)) return;
      // M10 Fog Night: the banks thicken (and their alpha rises ~55%) when the evening is a fog night.
      // M11: every relit Beacon thins the fog a little (10% per flame, max 30% at 3/3).
      const boosted = typeof fogBoost === 'function' && fogBoost() === true;
      // M13 (Q-192): Fog-Wall Nights thicken the M10 fog banks another 22% (a wall, not a veil).
      const wall = typeof fogWall === 'function' && fogWall() === true;
      const thinRaw = typeof fogThin === 'function' ? Number(fogThin()) : 0;
      const thin = Number.isFinite(thinRaw) ? Math.max(0, Math.min(1, thinRaw)) : 0;
      // M16 (Q-194): echo cycles thicken the Fog-Wall strength a further 1.15x / 1.30x (clamped 1..2).
      const echoRaw = typeof fogEcho === 'function' ? Number(fogEcho()) : 1;
      const echo = wall && Number.isFinite(echoRaw) ? Math.max(1, Math.min(2, echoRaw)) : 1;
      const tideRaw = typeof fogTide === 'function' ? Number(fogTide()) : 1;
      const tide = Number.isFinite(tideRaw) ? Math.max(1, Math.min(2, tideRaw)) : 1;
      const strength = (boosted ? 1.55 : 1) * (wall ? 1.22 : 1) * echo * tide * (1 - 0.30 * thin);
      const view = eng?.view ?? { logicalWidth: 0, logicalHeight: 0 };
      const W = view.logicalWidth;
      const H = view.logicalHeight;
      if (!(W > 0 && H > 0)) return;
      const drift = Number.isFinite(state.drift) ? state.drift : 0;

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      // 1. Cool night haze bands drifting slowly across the view (the Milestone 2 veil).
      const bands = 4;
      const bandH = H / bands;
      for (let i = 0; i < bands; i++) {
        const y = i * bandH + Math.sin(drift * 0.22 + i * 1.9) * bandH * 0.22;
        const g = ctx.createLinearGradient(0, y, 0, y + bandH * 1.15);
        g.addColorStop(0, 'rgba(18,24,44,0)');
        g.addColorStop(0.5, `rgba(18,24,44,${Math.min(1, 0.13 * density * strength).toFixed(3)})`);
        g.addColorStop(1, 'rgba(18,24,44,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, W, bandH * 1.15);
      }

      // 2. Pale fog veils creeping in from the four screen edges, framing the map in weather.
      const edgeVeils = [
        // [x, y, w, h, gradX0, gradY0, gradX1, gradY1, alpha]
        [0, 0, W, H * 0.34, 0, 0, 0, H * 0.34, 0.10],
        [0, H * 0.66, W, H * 0.34, 0, H, 0, H * 0.66, 0.15],
        [0, 0, W * 0.26, H, 0, 0, W * 0.26, 0, 0.08],
        [W * 0.74, 0, W * 0.26, H, W, 0, W * 0.74, 0, 0.08],
      ];
      for (const [x, y, w, h, x0, y0, x1, y1, a] of edgeVeils) {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, `rgba(150,172,200,${Math.min(1, a * density * strength).toFixed(3)})`);
        g.addColorStop(1, 'rgba(150,172,200,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
      }

      // 3. World-space fog banks drifting across the active outdoor map (culled to the view).
      if (typeof camera?.worldToLogical === 'function') {
        const worldW = loc.pixelWidth ?? (loc.width ? loc.width * SIM_TILE : 0);
        const worldH = loc.pixelHeight ?? (loc.height ? loc.height * SIM_TILE : 0);
        const banks = fogBankField({ pixelWidth: worldW, pixelHeight: worldH, drift });
        for (const b of banks) {
          const c = camera.worldToLogical(b.x, b.y);
          const r = b.radiusTiles * ART_TILE;
          const reachX = r * 1.9;
          const reachY = r * 1.0;
          if (c.x < -reachX || c.x > W + reachX || c.y < -reachY || c.y > H + reachY) continue;
          drawFogLobe(ctx, c.x, c.y, r, 1.65, 0.62, Math.min(1, 0.14 * density * strength * b.alpha));
          drawFogLobe(ctx, c.x + b.ox * r, c.y + b.oy * r, r * b.r2, 1.45, 0.58, Math.min(1, 0.09 * density * strength * b.alpha));
        }
      }

      ctx.restore();
    },
  };
}
