/**
 * CombatFeelLayer.js — M14 (Q-190): the UI-space combat-feel and muted-phone readability layer.
 *
 * Painted before the HUD (UI buffer order 28) so every readout stays crisp above these transient
 * overlays. It owns ONLY presentation — every number it draws was decided by the pure helpers in
 * `js/combat/combatFeel.js` or written by the shell's combat wrappers:
 *
 *   - swing arcs: weapon-specific arc span / reach / colour (`state.swingFx`), with a bright core
 *     and tip spark;
 *   - lantern-bash shockwave: an expanding golden ring + facing wedge (`state.lanternBashFx`);
 *   - Wailer telegraphs: a dashed wail-radius ring around a winding-up Wailer, plus a high-contrast
 *     directional arrow orbiting the farmer and pointing at the Wailer (muted-phone readability);
 *   - off-screen threat edges: clamped edge chevrons for live monsters outside the visible view;
 *   - bell ripple: expanding amber rings from the top-centre when the curfew / eve bell tolls;
 *   - hit flash / screen punch vignette and dodge streak lines.
 *
 * Coordinate contract (Gemini M14 review blocker): the `ui` buffer is a NATIVE surface laid out in
 * CSS pixels through `beginHud` (HudLayer's own contract), while `camera.worldToLogical` and
 * `ART_TILE` are in the zoom-dependent logical game space. Every logical point/radius is therefore
 * multiplied by `view.scale` and all viewport maths / edge clamping uses `hud.w`/`hud.h` (CSS px),
 * so the overlays line up with the farmer, monsters and screen edges at every zoom and DPR.
 *
 * DOM-free and headless-safe: it only touches the 2D context the engine hands it.
 *
 * @module render/CombatFeelLayer
 */

import { beginHud } from '../../../engine/ui/hudHelpers.js';
import { ART_TILE, SIM_TILE } from '../constants.js';
import {
  edgeIndicatorFor, bellRippleState, facingAngle, BELL_RIPPLE_MS,
} from '../../../js/combat/combatFeel.js';

/** Clamp a value into [0, 1]. */
function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * Creates the combat-feel draw layer.
 * @param {object} deps
 * @param {object} deps.state shell runtime state (reads swingFx/lanternBashFx/hitFlash/bellRippleMs/
 *   dodge fields/drift)
 * @param {object} deps.player the farmer (reads standingPixel)
 * @param {object} deps.session active location + characters
 * @param {object} deps.camera `worldToLogical`
 * @param {object} deps.world fallback location when nothing is active
 * @returns {{ id: string, target: string, order: number, draw: (ctx: object, eng: object) => void }}
 */
export function createCombatFeelLayer({ state, player, session, camera, world }) {
  function drawSwingArc(ctx, pc, s) {
    const fx = state.swingFx;
    if (fx == null || !(fx.ms > 0) || !(fx.totalMs > 0)) return;
    const progress = clamp01(1 - fx.ms / fx.totalMs);
    const angle = facingAngle(fx.dir);
    const span = ((fx.span ?? 120) * Math.PI) / 180;
    const outer = (0.55 + 0.55 * (fx.reach ?? 1)) * ART_TILE * s;
    const inner = outer * 0.48;
    const start = angle - span / 2;
    const end = start + span * Math.max(0.18, progress);
    const baseWidth = Math.max(2, Math.min(4.5, s * 0.85));
    ctx.save();
    ctx.translate(pc.x, pc.y);
    ctx.globalAlpha = (1 - progress * 0.72) * 0.92;
    ctx.strokeStyle = fx.color ?? '#efe6cf';
    ctx.lineWidth = fx.arc === 'wide' ? baseWidth * 1.25 : fx.arc === 'crescent' ? baseWidth * 1.1 : baseWidth;
    ctx.beginPath();
    ctx.arc(0, 0, outer, start, end);
    ctx.stroke();
    if (fx.kind === 'hit' || fx.kind === 'kill' || fx.kind === 'resist') {
      ctx.globalAlpha = (1 - progress) * 0.9;
      ctx.strokeStyle = '#fff8e6';
      ctx.lineWidth = Math.max(1.2, baseWidth * 0.45);
      ctx.beginPath();
      ctx.arc(0, 0, inner + (outer - inner) * 0.45, start + (end - start) * 0.18, end);
      ctx.stroke();
    }
    // Tip spark at the leading edge of the swing.
    const tipX = Math.cos(end) * outer;
    const tipY = Math.sin(end) * outer;
    const spark = Math.max(2, Math.min(4, s * 0.7));
    ctx.globalAlpha = Math.max(0, 1 - progress * 1.2);
    ctx.fillStyle = '#fff8e6';
    ctx.fillRect(Math.round(tipX - spark / 2), Math.round(tipY - spark / 2), spark, spark);
    ctx.restore();
  }

  function drawLanternBash(ctx, pc, s) {
    const fx = state.lanternBashFx;
    if (fx == null || !(fx.ms > 0) || !(fx.totalMs > 0)) return;
    const progress = clamp01(1 - fx.ms / fx.totalMs);
    const radius = (0.7 + progress * 1.7) * ART_TILE * s;
    const angle = facingAngle(fx.dir);
    const baseWidth = Math.max(2, Math.min(4.5, s * 0.85));
    ctx.save();
    ctx.translate(pc.x, pc.y);
    ctx.globalAlpha = (1 - progress) * 0.78;
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = baseWidth;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = (1 - progress) * 0.55;
    ctx.strokeStyle = '#fff3cf';
    ctx.lineWidth = baseWidth * 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.82, angle - 1.35, angle + 1.35);
    ctx.stroke();
    ctx.restore();
  }

  function drawWailerTelegraphs(ctx, monsters, pc, vw, vh, s, tileSize) {
    for (const monster of monsters) {
      if (monster.archetype !== 'wailer' || monster.wailing !== true) continue;
      const cx = monster.position.x + tileSize / 2;
      const cy = monster.position.y + tileSize / 2;
      const world = camera.worldToLogical(cx, cy);
      const c = { x: world.x * s, y: world.y * s };
      const progress = clamp01(monster.wailPulse ?? 0);
      // Wail-radius ring: shows exactly where the burst will land (in CSS px).
      const radius = (monster.wailRadiusTiles ?? 5) * ART_TILE * s;
      const pulse = 0.5 + 0.5 * Math.sin(state.drift * 10);
      const line = Math.max(1.4, Math.min(3, s * 0.75));
      ctx.save();
      ctx.strokeStyle = progress > 0.62
        ? `rgba(255,120,92,${0.34 + 0.42 * progress})`
        : `rgba(240,224,196,${0.22 + 0.32 * progress})`;
      ctx.lineWidth = line + progress * line;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // Faint inner ring closing on the Wailer as the wind-up completes.
      ctx.globalAlpha = 0.25 + 0.35 * pulse;
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(4, radius * (1 - progress * 0.75)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // Directional wind-up arrow orbiting the farmer, pointing at the Wailer.
      let dx = c.x - pc.x;
      let dy = c.y - pc.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) { dx = 0; dy = -1; } else { dx /= dist; dy /= dist; }
      const orbit = Math.max(40, Math.min(76, Math.min(vw, vh) * 0.15));
      const ax = pc.x + dx * orbit;
      const ay = pc.y + dy * orbit;
      const angle = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(angle);
      const urgent = progress > 0.62;
      const size = Math.max(1, Math.min(1.6, s * 0.55));
      ctx.fillStyle = urgent ? 'rgba(255,108,78,0.96)' : 'rgba(248,232,200,0.94)';
      ctx.strokeStyle = 'rgba(20,14,12,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(10 * size, 0);
      ctx.lineTo(-6 * size, -6 * size);
      ctx.lineTo(-2 * size, 0);
      ctx.lineTo(-6 * size, 6 * size);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // A short duration bar under the arrow when urgent, so muted players can read the timing.
      if (urgent) {
        const barW = Math.max(24, 22 * size);
        ctx.save();
        ctx.fillStyle = 'rgba(22,16,12,0.7)';
        ctx.fillRect(Math.round(ax - barW / 2), Math.round(ay + 15), Math.round(barW), 4);
        ctx.fillStyle = 'rgba(255,120,92,0.95)';
        ctx.fillRect(Math.round(ax - barW / 2) + 1, Math.round(ay + 16), Math.round((barW - 2) * progress), 2);
        ctx.restore();
      }
    }
  }

  function drawThreatEdges(ctx, monsters, pc, vw, vh, s, tileSize) {
    const pulse = 0.5 + 0.5 * Math.sin(state.drift * 8);
    let drawn = 0;
    for (const monster of monsters) {
      if (drawn >= 6) break;
      const world = camera.worldToLogical(
        monster.position.x + tileSize / 2,
        monster.position.y + tileSize / 2,
      );
      const c = { x: world.x * s, y: world.y * s };
      const edge = edgeIndicatorFor({ x: c.x, y: c.y, viewWidth: vw, viewHeight: vh, margin: 22 });
      if (edge.inside) continue;
      const distTiles = Math.hypot(
        (monster.position.x + tileSize / 2 - player.standingPixel.x) / tileSize,
        (monster.position.y + tileSize / 2 - player.standingPixel.y) / tileSize,
      );
      const wailer = monster.archetype === 'wailer';
      const urgent = wailer || distTiles <= 7;
      const color = urgent
        ? `rgba(255,${Math.round(104 + pulse * 40)},78,${0.62 + 0.3 * pulse})`
        : `rgba(255,176,86,${0.5 + 0.25 * pulse})`;
      const angle = Math.atan2(edge.dirY, edge.dirX);
      ctx.save();
      ctx.translate(edge.x, edge.y);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      ctx.strokeStyle = 'rgba(18,12,10,0.82)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -5.5);
      ctx.lineTo(-1.5, 0);
      ctx.lineTo(-4, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      drawn += 1;
    }
  }

  function drawBellRipple(ctx, vw, vh, s) {
    if (!(state.bellRippleMs > 0)) return;
    const ripple = bellRippleState(state.bellRippleMs, state.bellRippleTotalMs ?? BELL_RIPPLE_MS);
    if (!ripple.active) return;
    const bx = vw / 2;
    const by = Math.max(34, Math.min(64, vh * 0.08));
    const rippleScale = Math.max(0.9, Math.min(1.8, s * 0.7));
    ctx.save();
    ctx.strokeStyle = '#f0c878';
    for (const ring of ripple.rings) {
      ctx.globalAlpha = ring.alpha;
      ctx.lineWidth = ring.width * Math.max(0.8, rippleScale * 0.7);
      ctx.beginPath();
      ctx.arc(bx, by, ring.radius * rippleScale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDodgeStreaks(ctx, pc) {
    if (!(state.dodgeMs > 0) || !(state.dodgeTotalMs > 0)) return;
    const progress = clamp01(state.dodgeMs / state.dodgeTotalMs);
    const speed = Math.hypot(state.dodgeVx ?? 0, state.dodgeVy ?? 0) || 1;
    const dx = (state.dodgeVx ?? 0) / speed;
    const dy = (state.dodgeVy ?? 0) / speed;
    const px = -dy;
    const py = dx;
    ctx.save();
    ctx.strokeStyle = `rgba(214,236,210,${0.2 + 0.4 * progress})`;
    ctx.lineWidth = 1.5;
    for (const off of [-4, 0, 4]) {
      const sx = pc.x + px * off - dx * 5;
      const sy = pc.y + py * off - dy * 5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dx * (10 + 8 * progress), sy - dy * (10 + 8 * progress));
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHitFlash(ctx, vw, vh) {
    const alpha = clamp01(state.hitFlash);
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.strokeStyle = `rgba(255,236,204,${alpha * 0.55})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, Math.max(0, vw - 6), Math.max(0, vh - 6));
    ctx.globalAlpha = alpha * 0.12;
    ctx.fillStyle = '#ffe8c4';
    ctx.fillRect(0, 0, vw, vh);
    ctx.restore();
  }

  return {
    id: 'combat-feel',
    target: 'ui',
    order: 28,
    draw(ctx, eng) {
      if (state.screen === 'title' || state.screen === 'intro' || state.screen === 'epilogue') return;
      const view = eng.view;
      const s = Number.isFinite(view.scale) && view.scale > 0 ? view.scale : 1;
      // The `ui` buffer is a native CSS-pixel surface: beginHud pins the transform to dpr and
      // answers the CSS dimensions every coordinate below uses.
      const hud = beginHud(ctx, eng);
      const vw = hud.w;
      const vh = hud.h;
      const loc = session.activeLocation ?? world;
      const tileSize = loc?.tileSize ?? SIM_TILE;
      const monsters = (loc?.characters ?? []).filter((c) => c != null && c.isMonster === true
        && c.health > 0 && c !== state.railWatcher);
      const standing = player.standingPixel;
      const logicalPlayer = camera.worldToLogical(standing.x, standing.y);
      const pc = { x: logicalPlayer.x * s, y: logicalPlayer.y * s };
      drawDodgeStreaks(ctx, pc);
      drawWailerTelegraphs(ctx, monsters, pc, vw, vh, s, tileSize);
      drawThreatEdges(ctx, monsters, pc, vw, vh, s, tileSize);
      drawSwingArc(ctx, pc, s);
      drawLanternBash(ctx, pc, s);
      drawBellRipple(ctx, vw, vh, s);
      drawHitFlash(ctx, vw, vh);
      hud.restore();
    },
  };
}
