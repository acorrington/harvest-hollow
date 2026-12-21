/**
 * AtmosphereLayer.js — M15 (Q-193): weather/time-of-day transition art and the porch-chest beacon.
 *
 * A DOM-free UI draw layer (native CSS-pixel surface via beginHud + view.scale) painted under the
 * signature/combat overlays and HUD (order 22):
 *
 *   - **Rain puddles** — soft dark puddles with expanding ripple rings when it rains or on a
 *     Storm Night;
 *   - **Chimney smoke** — slow translucent puffs rising from the Overworld's ten roof anchors in
 *     the morning, evening/night and rain;
 *   - **Fireflies at dusk** — warm green-gold motes drifting through the 17:30–23:30 evening window;
 *   - **Drifting leaves** — autumn leaf flecks tumbling across the outdoor view;
 *   - **Porch-chest highlight** — while the Day-1 beat 2 (open the porch chest) is live, a pulsing
 *     gold halo, ring and bobbing chevron mark the chest at (26, 14).
 *
 * All levels come from the pure helpers in `js/atmosphere/atmosphere.js`. Reduced motion keeps
 * the functional porch highlight but freezes the decorative drift (no falling leaves/firefly
 * motion; smoke/puddles stay static).
 *
 * @module render/AtmosphereLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';
import { SIM_TILE } from '../constants.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../../../js/world/overworld.js';
import {
  chimneySmokeAt, rainPuddlesAt, fireflyLevelAt, leafLevelAt, porchChestHighlightAt,
} from '../../../js/atmosphere/atmosphere.js';

/** Roof smoke anchors (tile coords) on the Overworld. */
const CHIMNEYS = Object.freeze([
  ['farmhouseDoor', 0, -2], ['forgeDoor', 0, -2], ['apothecaryDoor', 0, -2], ['dinerDoor', 0, -2],
  ['watchtowerDoor', 0, -3], ['clinicDoor', 0, -2], ['churchDoor', 0, -3], ['colonyHouse', 0, -2],
  ['greenhouse', 0, -2], ['oldMill', 0, -2],
].map(([key, ox, oy]) => {
  const spot = OVERWORLD_LANDMARKS[key];
  return spot == null ? null : Object.freeze({ x: spot.x + ox, y: spot.y + oy });
}).filter(Boolean));

const LEAF_COLORS = Object.freeze(['#d98a3a', '#c96a35', '#e0b04a', '#a85a32']);

export function createAtmosphereLayer({
  session, world, state, camera, reducedMotion = () => false,
}) {
  function drawPuddles(ctx, vw, vh, drift) {
    const frozen = reducedMotion() === true;
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const px = ((i * 97 + 53) % 100) / 100 * vw;
      const py = vh * (0.28 + (((i * 61) % 100) / 100) * 0.58);
      const rx = 16 + (i % 4) * 7;
      const ry = 4 + (i % 3) * 1.5;
      ctx.fillStyle = 'rgba(26,40,58,0.28)';
      ctx.beginPath();
      ctx.ellipse?.(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      // Expanding ripple ring on each puddle.
      const t = frozen ? 0.5 : ((drift * 0.8 + i * 0.37) % 1);
      ctx.strokeStyle = `rgba(178,208,236,${(0.38 * (1 - t)).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse?.(px, py, rx * (0.35 + 0.65 * t), ry * (0.35 + 0.65 * t), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawChimneySmoke(ctx, vw, vh, s, tileSize, drift, raining, storming) {
    if (!chimneySmokeAt({ minute: world.clock, isOutdoors: true, isMine: false, raining, storming })) return;
    const frozen = reducedMotion() === true;
    const swayDrift = frozen ? 0 : drift;
    for (let i = 0; i < CHIMNEYS.length; i++) {
      const c = CHIMNEYS[i];
      const worldPt = camera.worldToLogical((c.x + 0.5) * tileSize, (c.y + 0.5) * tileSize);
      const cx = worldPt.x * s;
      const cy = worldPt.y * s;
      if (cx < -60 || cx > vw + 60 || cy < -90 || cy > vh + 40) continue;
      for (let p = 0; p < 3; p++) {
        const t = frozen ? 0.45 : ((drift * 0.22 + p / 3 + i * 0.17) % 1);
        const px = cx + Math.sin(swayDrift * 0.9 + p * 1.7 + i) * (4 + t * 9) + t * 10;
        const py = cy - t * 34;
        const r = 5 + t * 8;
        const alpha = 0.16 * (1 - t) * (1 - t) + 0.03;
        ctx.fillStyle = `rgba(208,214,216,${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawFireflies(ctx, vw, vh, level, drift) {
    if (!(level > 0.01)) return;
    const frozen = reducedMotion() === true;
    const d = frozen ? 0 : drift;
    ctx.save();
    const count = Math.round(6 + 8 * level);
    for (let i = 0; i < count; i++) {
      const bx = ((i * 73 + 19) % 100) / 100 * vw;
      const by = vh * (0.18 + (((i * 47 + 11) % 100) / 100) * 0.58);
      const t = d * 0.6 + i * 1.3;
      const x = bx + (frozen ? 0 : Math.sin(t) * 18);
      const y = by + (frozen ? 0 : Math.cos(t * 0.8 + i) * 12);
      const glow = 0.45 + 0.45 * Math.sin(d * 3.1 + i * 2.1);
      const alpha = level * glow;
      ctx.fillStyle = `rgba(210,242,130,${(alpha * 0.28).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(238,252,168,${alpha.toFixed(3)})`;
      ctx.fillRect(Math.round(x - 1), Math.round(y - 1), 2, 2);
    }
    ctx.restore();
  }

  function drawLeaves(ctx, vw, vh, level, drift) {
    if (!(level > 0.01) || reducedMotion() === true) return;
    const count = Math.round(5 + 8 * level);
    ctx.save();
    for (let i = 0; i < count; i++) {
      const speed = 14 + (i % 4) * 5;
      const x = ((i * 89 + 31) % 100) / 100 * vw + Math.sin(drift * (0.7 + i * 0.07) + i) * 14 - drift * 6;
      const y = ((drift * speed + i * 71) % (vh + 30)) - 15;
      const xr = ((x % vw) + vw) % vw;
      ctx.fillStyle = LEAF_COLORS[i % LEAF_COLORS.length];
      ctx.globalAlpha = 0.65 * level;
      ctx.fillRect(Math.round(xr), Math.round(y), 3, 2);
      ctx.fillRect(Math.round(xr) + 1, Math.round(y) + (i % 2 === 0 ? -1 : 2), 2, 1);
    }
    ctx.restore();
  }

  function drawPorchChest(ctx, s, tileSize, drift) {
    const info = porchChestHighlightAt({
      activeLocationKey: session.activeLocationKey,
      progression: session.state.progression,
    });
    if (!info.active) return;
    const t = info.tile;
    const worldPt = camera.worldToLogical((t.x + 0.5) * tileSize, (t.y + 0.25) * tileSize);
    const cx = worldPt.x * s;
    const cy = worldPt.y * s;
    const d = reducedMotion() === true ? 0 : drift;
    const pulse = 0.5 + 0.5 * Math.sin(d * 4.4);
    const radius = (0.65 + 0.2 * pulse) * 16 * s;
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    g.addColorStop(0, `rgba(255,224,140,${0.42 + 0.22 * pulse})`);
    g.addColorStop(0.6, `rgba(255,198,92,${0.2 + 0.14 * pulse})`);
    g.addColorStop(1, 'rgba(255,198,92,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,230,150,${0.68 + 0.3 * pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    // Bobbing chevron above (clear silhouette cue even in bright daylight).
    const bob = Math.sin(d * 3.2) * 3;
    const ay = cy - radius - 9 + bob;
    ctx.fillStyle = 'rgba(255,226,134,0.96)';
    ctx.strokeStyle = 'rgba(24,16,10,0.85)';
    ctx.lineWidth = 1.6;
    const u = Math.max(3, Math.min(5, s * 1.4));
    ctx.beginPath();
    ctx.moveTo(cx, ay + u * 1.2);
    ctx.lineTo(cx - u, ay - u * 0.6);
    ctx.lineTo(cx - u * 0.35, ay - u * 0.6);
    ctx.lineTo(cx, ay + u * 0.35);
    ctx.lineTo(cx + u * 0.35, ay - u * 0.6);
    ctx.lineTo(cx + u, ay - u * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  return {
    id: 'atmosphere',
    target: 'ui',
    order: 22,
    draw(ctx, eng) {
      if (state.screen === 'title' || state.screen === 'intro' || state.screen === 'epilogue') return;
      const view = eng.view;
      const s = Number.isFinite(view.scale) && view.scale > 0 ? view.scale : 1;
      const hud = beginHud(ctx, eng);
      const vw = hud.w;
      const vh = hud.h;
      const loc = session.activeLocation ?? world;
      const key = session.activeLocationKey ?? '';
      const tileSize = loc?.tileSize ?? SIM_TILE;
      const isOutdoors = loc?.isOutdoors === true;
      const isMine = key === 'Mine' || /^UndergroundMine\d+(?:$|\|)/.test(key);
      const raining = session.state.isRaining === true || session.state.isGreenRain === true || state.stormActive === true;
      const storming = state.stormActive === true;
      const drift = Number.isFinite(state.drift) ? state.drift : 0;
      if (rainPuddlesAt({ isOutdoors, isMine, raining, storming })) {
        drawPuddles(ctx, vw, vh, drift);
      }
      if (isOutdoors && key === OVERWORLD_KEY && !isMine) {
        drawChimneySmoke(ctx, vw, vh, s, tileSize, drift, raining, storming);
      }
      const fireflies = fireflyLevelAt({ minute: world.clock, isOutdoors, isMine, raining, storming });
      drawFireflies(ctx, vw, vh, fireflies, drift);
      const leaves = leafLevelAt({ minute: world.clock, isOutdoors, isMine, raining, storming });
      drawLeaves(ctx, vw, vh, leaves, drift);
      drawPorchChest(ctx, s, tileSize, drift);
      hud.restore();
    },
  };
}
