/**
 * SignatureNightLayer.js — M13 (Q-192): the presentation half of Signature Nights.
 *
 * A DOM-free UI draw layer (order 24, native CSS-pixel surface through beginHud + view.scale)
 * painting only what the pure `js/monsters/signatureNights.js` rules and shell runtime state ask:
 *
 *   - **Fog-Wall Night**: rolling pale fog blobs swallow the Overworld's landmarks (porch, beacons,
 *     stone circle, car graveyard, bottle tree, Old Mill, town doors) while the M10 fog banks thicken;
 *   - **Storm Night**: full-screen lightning flashes driven by `state.lightningFlash` (the shell
 *     pulses it deterministically during a storm);
 *   - **Night 1 watcher**: pale whisper chevrons echo out from the rail watcher while
 *     `state.watcherWhisperMs > 0`;
 *   - **F13 Relic Room**: a pulsing gold halo marks the relic tile until claimed.
 *
 * @module render/SignatureNightLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';
import { SIM_TILE } from '../constants.js';
import { OVERWORLD_KEY, OVERWORLD_LANDMARKS } from '../../../js/world/overworld.js';
import { BRIDGE_ROOM, RELIC_ROOM } from '../../../js/monsters/signatureNights.js';

/** Landmarks the Fog-Wall swallows. */
const FOG_WALL_LANDMARK_POINTS = Object.freeze([
  'farmhouseDoor', 'porch', 'beacon1', 'beacon2', 'stoneCircle', 'carGraveyard', 'bottleTree',
  'oldMill', 'townPond', 'talismanTome', 'farwayTree', 'lake',
].map((key) => {
  const spot = OVERWORLD_LANDMARKS[key];
  if (spot == null) return null;
  if (Number.isFinite(spot.x) && Number.isFinite(spot.y)) return Object.freeze({ x: spot.x, y: spot.y });
  return Object.freeze({ x: (spot.x0 + spot.x1) / 2, y: (spot.y0 + spot.y1) / 2 });
}).filter(Boolean));

function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * @param {object} deps
 * @param {object} deps.session
 * @param {object} deps.world
 * @param {object} deps.state
 * @param {object} deps.camera
 * @param {() => boolean} [deps.fogWall]
 */
export function createSignatureNightLayer({ session, world, state, camera, fogWall = () => false }) {
  function drawFogWall(ctx, vw, vh, s, tileSize) {
    if (typeof fogWall !== 'function' || fogWall() !== true) return;
    if (session.activeLocationKey !== OVERWORLD_KEY) return;
    const drift = Number.isFinite(state.drift) ? state.drift : 0;
    for (let i = 0; i < FOG_WALL_LANDMARK_POINTS.length; i++) {
      const p = FOG_WALL_LANDMARK_POINTS[i];
      const worldPt = camera.worldToLogical((p.x + 0.5) * tileSize, (p.y + 0.5) * tileSize);
      const cx = worldPt.x * s;
      const cy = worldPt.y * s;
      const radius = 3.4 * 16 * s * (0.9 + 0.1 * Math.sin(drift * 0.9 + i * 1.7));
      if (cx < -radius * 1.6 || cx > vw + radius * 1.6 || cy < -radius || cy > vh + radius) continue;
      ctx.save();
      ctx.translate(cx + Math.sin(drift * 0.5 + i) * 6, cy);
      ctx.scale(1.55, 1);
      const g = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius);
      g.addColorStop(0, 'rgba(196,206,208,0.58)');
      g.addColorStop(0.55, 'rgba(176,190,198,0.42)');
      g.addColorStop(1, 'rgba(168,182,192,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawLightning(ctx, vw, vh) {
    const flash = clamp01(state.lightningFlash);
    if (flash <= 0.01) return;
    ctx.save();
    ctx.fillStyle = `rgba(214,228,255,${(flash * 0.34).toFixed(3)})`;
    ctx.fillRect(0, 0, vw, vh);
    // A jagged bolt from the top edge on strong flashes.
    if (flash > 0.55) {
      const seed = Math.floor((state.drift || 0) * 30);
      let x = vw * (0.18 + ((seed * 37) % 64) / 100);
      let y = 0;
      ctx.strokeStyle = `rgba(240,246,255,${(flash * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, Math.min(3, vw * 0.005));
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 0; i < 5; i++) {
        x += (((seed + i * 13) % 9) - 4) * (vw * 0.016);
        y += vh * 0.1;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWatcherWhisper(ctx, s, tileSize) {
    const watcher = state.railWatcher;
    if (watcher == null) return;
    // M13 review fix: only paint the whisper around a watcher on the active location (stepping
    // indoors within the pulse window must not draw Overworld whisper arcs inside the house).
    if (watcher.currentLocation !== (session.activeLocation ?? world)) return;
    const whisper = clamp01((state.watcherWhisperMs ?? 0) / 700);
    const flinch = clamp01((state.watcherFlinchMs ?? 0) / 550);
    if (whisper <= 0.01 && flinch <= 0.01) return;
    const pos = watcher.position ?? { x: 0, y: 0 };
    const worldPt = camera.worldToLogical(pos.x + tileSize / 2, pos.y + tileSize / 2);
    const cx = worldPt.x * s;
    const cy = worldPt.y * s - (flinch > 0 ? Math.sin(state.drift * 40) * 2.5 * flinch : 0);
    ctx.save();
    ctx.strokeStyle = `rgba(224,210,245,${(0.25 + 0.55 * Math.max(whisper, flinch)).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const radius = (10 + i * 7) * Math.max(0.8, Math.min(1.5, s * 0.55)) + (1 - whisper) * 8;
      ctx.globalAlpha = (1 - i * 0.28) * Math.max(whisper, flinch);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    // Three small "whisper" ticks above the watcher's head.
    ctx.globalAlpha = Math.max(whisper, flinch);
    ctx.fillStyle = '#efe4ff';
    const tick = Math.max(3, Math.min(5, s * 0.9));
    for (let i = -1; i <= 1; i++) {
      ctx.fillRect(Math.round(cx + i * tick * 2.2 - tick / 2), Math.round(cy - 20 * Math.max(1, s * 0.5) - (i === 0 ? tick : 0)), tick, tick);
    }
    ctx.restore();
  }

  function drawRelicHalo(ctx, s, tileSize) {
    const loc = session.activeLocation ?? world;
    if (loc == null) return;
    if (loc.mineLevel !== RELIC_ROOM.floor && session.activeLocationKey !== `UndergroundMine${RELIC_ROOM.floor}`) return;
    // M13 review fix: the claim latch lives on the shaft instance too (`loc._relicClaimed`).
    if (state.relicClaimed === true || loc._relicClaimed === true) return;
    const t = RELIC_ROOM.relicTile;
    const worldPt = camera.worldToLogical((t.x + 0.5) * tileSize, (t.y + 0.5) * tileSize);
    const cx = worldPt.x * s;
    const cy = worldPt.y * s;
    const pulse = 0.5 + 0.5 * Math.sin((state.drift || 0) * 4.2);
    const radius = (0.9 + pulse * 0.45) * 16 * s;
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    g.addColorStop(0, `rgba(255,228,150,${0.5 + 0.25 * pulse})`);
    g.addColorStop(0.5, `rgba(255,200,90,${0.22 + 0.15 * pulse})`);
    g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,230,160,${0.55 + 0.3 * pulse})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // M13 review nit: the F7 collapsed span gets a visible dusty warning band (pulsing red while the
  // quake warning runs) so players can see which south tiles are about to give way.
  function drawBridgeCue(ctx, s, tileSize) {
    const loc = session.activeLocation ?? world;
    if (loc == null) return;
    if (loc.mineLevel !== BRIDGE_ROOM.floor && session.activeLocationKey !== `UndergroundMine${BRIDGE_ROOM.floor}`) return;
    const span = BRIDGE_ROOM.span;
    const a = camera.worldToLogical(span.x0 * tileSize, span.y0 * tileSize);
    const b = camera.worldToLogical((span.x1 + 1) * tileSize, (span.y1 + 1) * tileSize);
    const x = a.x * s;
    const y = a.y * s;
    const w = (b.x - a.x) * s;
    const h = (b.y - a.y) * s;
    const pulse = 0.5 + 0.5 * Math.sin((state.drift || 0) * (state.bridgeQuake ? 18 : 3));
    ctx.save();
    ctx.fillStyle = state.bridgeQuake
      ? `rgba(240,132,74,${(0.16 + 0.2 * pulse).toFixed(3)})`
      : 'rgba(214,190,140,0.08)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = state.bridgeQuake
      ? `rgba(255,150,92,${(0.55 + 0.35 * pulse).toFixed(3)})`
      : 'rgba(214,190,140,0.32)';
    ctx.lineWidth = state.bridgeQuake ? 2 : 1;
    ctx.strokeRect(x, y, w, h);
    // A few crack ticks across the span so it reads as unsafe stone.
    ctx.fillStyle = state.bridgeQuake ? 'rgba(30,18,12,0.55)' : 'rgba(60,48,36,0.35)';
    for (let i = 1; i <= 4; i++) {
      const cx = x + (w * i) / 5;
      ctx.fillRect(Math.round(cx - 1), Math.round(y + h * 0.25), 2, Math.round(h * 0.5));
    }
    ctx.restore();
  }

  return {
    id: 'signature-night',
    target: 'ui',
    order: 24,
    draw(ctx, eng) {
      if (state.screen === 'title' || state.screen === 'intro' || state.screen === 'epilogue') return;
      const view = eng.view;
      const s = Number.isFinite(view.scale) && view.scale > 0 ? view.scale : 1;
      const hud = beginHud(ctx, eng);
      const vw = hud.w;
      const vh = hud.h;
      const loc = session.activeLocation ?? world;
      const tileSize = loc?.tileSize ?? SIM_TILE;
      drawFogWall(ctx, vw, vh, s, tileSize);
      drawBridgeCue(ctx, s, tileSize);
      drawLightning(ctx, vw, vh);
      drawWatcherWhisper(ctx, s, tileSize);
      drawRelicHalo(ctx, s, tileSize);
      hud.restore();
    },
  };
}
