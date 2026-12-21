/**
 * PrecipitationLayer.js — the outdoor rain/snow visual, the shell's stand-in for the source's
 * `Game1.DrawRain` / `Game1.DrawSnow` passes (both screen-space backbuffer effects; the source's
 * drop sprites live in the unported `TileSprite`/content pipeline, so the demo draws the same
 * observable thing with plain canvas: slanted streaks for rain, drifting flecks for snow).
 *
 * Demo-only flourish (demo-shell skill): nothing here touches simulation state. The layer reads
 * the session's weather flags — the same `isRaining`/`isSnowing` the `ADVANCE_DAY` rollover raises
 * from the forecast (ruleset/commands.js) — and the active location's `isOutdoors`, and draws
 * screen-space particles over the composited scene. The mine (and every shaft: no `Outdoors` map
 * property, so `isOutdoors` is not `true`) never sees weather, exactly as the source's indoor
 * locations draw no rain.
 *
 * It draws to the `ui` buffer at order 20 — above the world/light composite, below the HUD panel
 * (30) — so the streaks sit over the scene but under the day/time panel, and in CSS pixels (the
 * `ui` buffer is native-resolution), which keeps the drop size stable at every world zoom.
 *
 * @module render/PrecipitationLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';

/** Drop/fleck counts — fixed pools, seeded once, wrapped forever. Demo-only constants. */
const RAIN_COUNT = 90;
const SNOW_COUNT = 70;

/**
 * Builds the precipitation draw layer.
 *
 * @param {object} deps
 * @param {import('../../../engine/GameSession.js').GameSession} deps.session the command bus — the
 *   active location and the weather flags it carries
 * @param {object} deps.world the `FarmWorld` — stands in while nothing is active
 * @param {object} deps.state the runtime state (`screen`; the title card covers the scene, so no
 *   weather is drawn under it)
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
export function createPrecipitationLayer({ session, world, state, storm = () => false }) {
  /** @type {Array<{x: number, y: number, speed: number, len: number}>|null} */
  let rain = null;
  /** @type {Array<{x: number, y: number, speed: number, drift: number, phase: number}>|null} */
  let snow = null;
  /** @type {number|null} */
  let lastElapsed = null;

  function seedRain(w, h) {
    rain = [];
    for (let i = 0; i < RAIN_COUNT; i++) {
      rain.push({
        x: Math.random() * w,
        y: Math.random() * h,
        speed: 560 + Math.random() * 160, // px/s — the source's rain falls fast; this reads as rain
        len: 9 + Math.random() * 7,
      });
    }
  }

  function seedSnow(w, h) {
    snow = [];
    for (let i = 0; i < SNOW_COUNT; i++) {
      snow.push({
        x: Math.random() * w,
        y: Math.random() * h,
        speed: 42 + Math.random() * 48, // px/s — a slow drift, the readable difference from rain
        drift: 14 + Math.random() * 20, // horizontal sway amplitude, px
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  return {
    id: 'precipitation',
    target: 'ui',
    order: 20,
    draw(ctx, eng) {
      if (state.screen === 'title') return;
      const loc = session.activeLocation ?? world;
      // Indoor answer: the mine and its shafts carry no `Outdoors` property, so only the farm (and
      // any future outdoor location) draws weather — the source's own indoor exclusion.
      if (loc.isOutdoors !== true) return;
      const w = session.state;
      // M13 (Q-192): Storm Nights bring their own driving rain + strong wind lean even on a
      // forecast-Sun day (session weather flags stay untouched; this is presentation).
      const storming = typeof storm === 'function' && storm() === true;
      const raining = w.isRaining === true || w.isGreenRain === true || storming;
      const snowing = w.isSnowing === true;
      if (!raining && !snowing) return;

      const hud = beginHud(ctx, eng);
      // Frame delta off the engine clock. `elapsedTime` freezes while paused, so the rain stands
      // still under the pause menu exactly as the frozen simulation should; the clamp keeps a
      // backgrounded tab's long gap from teleporting the whole pool on the first frame back.
      const elapsed = eng.elapsedTime ?? 0;
      const dt = lastElapsed == null ? 0 : Math.min(0.1, Math.max(0, elapsed - lastElapsed));
      lastElapsed = elapsed;

      if (rain == null) seedRain(hud.w, hud.h);
      if (snow == null) seedSnow(hud.w, hud.h);

      if (raining) {
        // Slanted streaks: a slight wind lean on ordinary rain; Storm Night drives it hard sideways.
        const lean = storming ? 0.34 : 0.12;
        ctx.strokeStyle = storming ? 'rgba(178,206,238,0.72)' : 'rgba(168,198,232,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const drop of rain) {
          drop.y += drop.speed * (storming ? 1.25 : 1) * dt;
          drop.x += drop.speed * lean * dt;
          if (drop.y > hud.h) {
            drop.y = -drop.len;
            drop.x = Math.random() * hud.w;
          }
          if (drop.x > hud.w) drop.x -= hud.w;
          ctx.moveTo(drop.x, drop.y);
          ctx.lineTo(drop.x - drop.len * lean, drop.y - drop.len);
        }
        ctx.stroke();
      }
      if (snowing) {
        ctx.fillStyle = 'rgba(240,244,250,0.85)';
        for (const flake of snow) {
          flake.y += flake.speed * dt;
          flake.phase += dt * 1.4;
          if (flake.y > hud.h) {
            flake.y = -2;
            flake.x = Math.random() * hud.w;
          }
          const x = flake.x + Math.sin(flake.phase) * flake.drift;
          ctx.fillRect(x < 0 ? x + hud.w : x > hud.w ? x - hud.w : x, flake.y, 2, 2);
        }
      }
      hud.restore();
    },
  };
}
