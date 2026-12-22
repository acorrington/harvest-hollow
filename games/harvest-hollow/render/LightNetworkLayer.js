/**
 * LightNetworkLayer.js — M18 (Q-196): the persistent world-space art for the light network.
 *
 * A logical-space `world` layer (order 11, after the world pass at 10) that draws the physical
 * network structures the registry knows about, day or night:
 *
 *   - **Reflector Posts** — a slim post with a glass diamond and a short facing tick, plus the
 *     narrow translucent 10-tile beam wedge it throws along its facing (the same tiles
 *     `reflectorBeamTiles` lights for safety and crop protection).
 *   - **Ember Braziers** — a small iron bowl with a warm pulsing ember; linked braziers
 *     (`brazierLinksDetailed`) are joined by glowing ember-line strokes — the visible edge of the
 *     barrier that halts Blight-Crawlers and blocks the Hollowed.
 *
 * Coordinates are logical pixels via `camera.worldToLogical` (one tile = ART_TILE logical px), the
 * same convention the light pass uses. Purely visual: the registry + `lightNetwork.js` own every
 * rule. Reduced motion freezes the pulse. DOM-free and headless-safe.
 *
 * @module render/LightNetworkLayer
 */
import { ART_TILE, SIM_TILE } from '../constants.js';
import { lightsFor } from '../../../js/lighting/LightRegistry.js';
import {
  LIGHT_NETWORK, normalizeFacing, brazierLinksDetailed, reflectorBeamSegment,
} from '../../../js/lighting/lightNetwork.js';

/**
 * @param {object} deps
 * @param {object} deps.session the GameSession (`activeLocationKey`, `state.night`)
 * @param {{ worldToLogical: (x: number, y: number) => { x: number, y: number } }} deps.camera
 * @param {object} deps.state shell runtime state (`screen`, `drift`)
 * @param {() => boolean} [deps.reducedMotion]
 * @returns {{ id: string, target: string, order: number, draw: Function }}
 */
export function createLightNetworkLayer({ session, camera, state, reducedMotion = () => false }) {
  return {
    id: 'lightNetwork',
    target: 'world',
    order: 11,
    draw(ctx) {
      if (state.screen !== 'playing') return;
      const night = session.state.night;
      if (night?.lightRegistry == null) return;
      const key = session.activeLocationKey;
      const lights = lightsFor(night.lightRegistry, key);
      const network = lights.filter((l) => l.kind === 'brazier' || l.kind === 'reflector');
      if (network.length === 0) return;
      const frozen = reducedMotion() === true;
      const t = frozen ? 1.2 : (Number.isFinite(state.drift) ? state.drift : 0);
      const pix = (light) => camera.worldToLogical((light.x + 0.5) * SIM_TILE, (light.y + 0.5) * SIM_TILE);
      const T = ART_TILE;

      ctx.save();

      // 1. Reflector beams: narrow pale-gold wedges 10 tiles long along the facing.
      for (const light of network) {
        if (light.kind !== 'reflector') continue;
        const seg = reflectorBeamSegment(light);
        const c = pix(light);
        const dx = seg.dx;
        const dy = seg.dy;
        const length = LIGHT_NETWORK.REFLECTOR_BEAM_LENGTH * T;
        const endX = c.x + dx * length;
        const endY = c.y + dy * length;
        const half = T * 0.34;
        const px = -dy * half;
        const py = dx * half;
        ctx.fillStyle = 'rgba(255,224,138,0.11)';
        ctx.beginPath();
        ctx.moveTo(c.x - px * 0.35, c.y - py * 0.35);
        ctx.lineTo(endX - px, endY - py);
        ctx.lineTo(endX + px, endY + py);
        ctx.lineTo(c.x + px * 0.35, c.y + py * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,232,160,0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        // Small arrowhead at the far end so the beam direction reads at a glance.
        ctx.fillStyle = 'rgba(255,236,176,0.62)';
        ctx.beginPath();
        ctx.moveTo(endX + dx * 5, endY + dy * 5);
        ctx.lineTo(endX - px * 0.55 - dx * 2, endY - py * 0.55 - dy * 2);
        ctx.lineTo(endX + px * 0.55 - dx * 2, endY + py * 0.55 - dy * 2);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Ember links between linked brazier pairs: warm glow + pulsing core.
      const pulse = 0.72 + 0.28 * Math.sin(t * 4.2);
      for (const link of brazierLinksDetailed(network)) {
        const a = pix(link.a);
        const b = pix(link.b);
        ctx.strokeStyle = `rgba(255,150,70,${(0.2 + 0.08 * pulse).toFixed(3)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,196,110,${(0.5 + 0.35 * pulse).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 3. The posts / bowls themselves, always visible (the demo's placed lights are registry-only
      //    — M18 gives the two network kinds a readable silhouette in the world).
      for (const light of network) {
        const c = pix(light);
        if (light.kind === 'brazier') {
          const glowR = T * (0.72 + 0.12 * pulse);
          const glow = ctx.createRadialGradient(c.x, c.y - T * 0.2, 0.5, c.x, c.y - T * 0.2, glowR);
          glow.addColorStop(0, `rgba(255,190,100,${(0.55 + 0.2 * pulse).toFixed(3)})`);
          glow.addColorStop(1, 'rgba(255,150,70,0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(c.x, c.y - T * 0.2, glowR, 0, Math.PI * 2);
          ctx.fill();
          // Iron bowl + legs.
          ctx.fillStyle = '#1b1b20';
          ctx.beginPath();
          ctx.moveTo(c.x - T * 0.34, c.y - T * 0.12);
          ctx.lineTo(c.x + T * 0.34, c.y - T * 0.12);
          ctx.lineTo(c.x + T * 0.22, c.y + T * 0.26);
          ctx.lineTo(c.x - T * 0.22, c.y + T * 0.26);
          ctx.closePath();
          ctx.fill();
          ctx.fillRect(Math.round(c.x - T * 0.28), Math.round(c.y + T * 0.26), Math.max(1, T * 0.09), Math.max(1, T * 0.24));
          ctx.fillRect(Math.round(c.x + T * 0.19), Math.round(c.y + T * 0.26), Math.max(1, T * 0.09), Math.max(1, T * 0.24));
          // Ember core.
          ctx.fillStyle = `rgba(255,214,130,${(0.75 + 0.25 * pulse).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(c.x, c.y - T * 0.12, Math.max(1.2, T * 0.16), 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Reflector Post: post, glass diamond and a facing tick.
          const facing = normalizeFacing(light.facing);
          const [dx, dy] = LIGHT_NETWORK.FACING_DELTAS[facing];
          ctx.fillStyle = '#15191e';
          ctx.fillRect(Math.round(c.x - T * 0.08), Math.round(c.y - T * 0.42), Math.max(2, T * 0.16), Math.round(T * 0.78));
          ctx.fillStyle = 'rgba(255,232,160,0.86)';
          ctx.beginPath();
          ctx.moveTo(c.x, c.y - T * 0.62);
          ctx.lineTo(c.x + T * 0.24, c.y - T * 0.38);
          ctx.lineTo(c.x, c.y - T * 0.14);
          ctx.lineTo(c.x - T * 0.24, c.y - T * 0.38);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,236,176,0.7)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(c.x, c.y - T * 0.38);
          ctx.lineTo(c.x + dx * T * 0.62, c.y - T * 0.38 + dy * T * 0.62);
          ctx.stroke();
        }
      }

      ctx.restore();
    },
  };
}
