/**
 * LanternSightLayer.js — M18 (Q-196): the Lantern Sight planning overlay (`I`, or Pause →
 * Lantern Sight). A native CSS-pixel UI layer (order 26, above signature nights and below the HUD)
 * that turns the valley into a readable light map:
 *
 *   - **Tile coverage** — every visible tile is tinted by the NIGHT safety answer at 20:00 (so it
 *     works by day too): unlit "dark pocket" tiles glow faint red, lit tiles take their tier's
 *     colour (absolute gold / hard green / small amber / soft blue). Sheltered interiors are
 *     already safe, so their unlit tiles are left untinted (no phantom dark pockets indoors).
 *   - **Light radii** — a ring + faint disc for every repel light on the active location (statics,
 *     placed torches/wards/braziers/reflectors, the lit lantern, mature Moon-Bloom / Wick-Reed)
 *     drawn at its exact radius in CSS pixels. A dim, empty lantern (`repels: false`) is skipped.
 *   - **Network geometry** — ember-lines between linked braziers (warm orange) and bright
 *     reflector beam lines along their facing.
 *   - **Raid approach lanes** — twelve compass sectors around the farmer: any sector that still
 *     has an unlit, on-map tile at the 10 / 15 / 20-tile spawn rings gets an inward-pointing red
 *     arrow (`raidApproachLanes`). Light the lane and the arrow disappears.
 *
 * Performance: the visible tile bounds come from the camera (`logicalToWorld` of the CSS viewport
 * corners), and the frame's active lights, ember-line tiles and beam-tile set are precomputed ONCE
 * and checked with a tiny per-tile loop (no `getSafetyState` / `lightsFor` / link building inside
 * the tile loop).
 *
 * Toggled by the shell; hidden under title / cold open / sleep / fades. Reduced motion freezes the
 * pulse. DOM-free and headless-safe.
 *
 * @module render/LanternSightLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';
import { ART_TILE, SIM_TILE } from '../constants.js';
import { lightsFor } from '../../../js/lighting/LightRegistry.js';
import { lanternRadius, lanternRepels } from '../../../js/lighting/Lantern.js';
import { cropLightsFor } from '../../../js/crops/cropLights.js';
import {
  LIGHT_NETWORK, brazierLinksDetailed, reflectorBeamSegment, reflectorBeamTiles, emberLineTiles,
  raidApproachLanes,
} from '../../../js/lighting/lightNetwork.js';

/** Tier ladder (mirrors LightRegistry's TIER_RANK — local so the tile loop stays allocation-free). */
const TIER_RANK = Object.freeze({ none: 0, soft: 1, small: 2, hard: 3, absolute: 4 });

/**
 * @param {object} deps
 * @param {object} deps.session the GameSession
 * @param {object} deps.world the FarmWorld fallback
 * @param {object} deps.state shell runtime state (`lanternSight`, `screen`, `sleeping`, `fade`, `drift`)
 * @param {{ worldToLogical: Function, logicalToWorld?: Function }} deps.camera
 * @param {object} deps.player the Player (tilePoint)
 * @param {(key: string) => boolean} [deps.isDarkLocation]
 * @param {() => boolean} [deps.reducedMotion]
 * @returns {{ id: string, target: string, order: number, draw: Function }}
 */
export function createLanternSightLayer({
  session, world, state, camera, player, isDarkLocation = () => false, reducedMotion = () => false,
}) {
  return {
    id: 'lanternSight',
    target: 'ui',
    order: 26,
    draw(ctx, eng) {
      if (state.lanternSight !== true || state.screen !== 'playing' || state.sleeping === true) return;
      if ((Number(state.fade) || 0) > 0.02) return;
      const night = session.state.night;
      const registry = night?.lightRegistry;
      if (registry == null) return;
      const view = eng.view;
      const s = Number.isFinite(view.scale) && view.scale > 0 ? view.scale : 1;
      const hud = beginHud(ctx, eng);
      const W = hud.w;
      const H = hud.h;
      if (!(W > 0 && H > 0)) {
        hud.restore();
        return;
      }
      const loc = session.activeLocation ?? world;
      const key = session.activeLocationKey;
      const tileSize = loc?.tileSize ?? SIM_TILE;
      const T = ART_TILE;
      const frozen = reducedMotion() === true;
      const t = frozen ? 1.2 : (Number.isFinite(state.drift) ? state.drift : 0);

      // Planner context: always NIGHT, with night crop lights + the carried lantern when lit.
      const extraLights = cropLightsFor(loc?.terrainFeatures, { isNight: true });
      const lantern = night.lantern ?? null;
      const lanternLight = lantern?.isOn === true
        ? {
            id: 'lantern|sight', kind: 'lantern', x: player.tilePoint.x, y: player.tilePoint.y,
            radius: lanternRadius(lantern), repels: lanternRepels(lantern), tier: 'soft',
          }
        : null;
      const allLights = lightsFor(registry, key, [...extraLights, ...(lanternLight != null ? [lanternLight] : [])]);

      // Precompute the frame-invariant coverage data ONCE (no per-tile link scans/allocations).
      const activeLights = allLights.filter((l) => l != null && l.repels !== false
        && Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.radius));
      const emberTiles = new Set(emberLineTiles(allLights).map((p) => `${p.x},${p.y}`));
      const beamTiles = new Set();
      for (const l of allLights) {
        if (l == null || l.kind !== 'reflector' || l.repels === false) continue;
        for (const p of reflectorBeamTiles(l)) beamTiles.add(`${p.x},${p.y}`);
      }
      /** The NIGHT safety tier at a tile, matching getSafetyState + networkBonusTier. */
      const tierAt = (tx, ty) => {
        let tier = 'none';
        let best = 0;
        for (const l of activeLights) {
          const dx = l.x - tx;
          const dy = l.y - ty;
          if (dx * dx + dy * dy > l.radius * l.radius) continue;
          const rank = TIER_RANK[l.tier] ?? 0;
          if (rank > best) {
            best = rank;
            tier = l.tier;
          }
        }
        const k = `${tx},${ty}`;
        if (emberTiles.has(k)) {
          if (best < TIER_RANK.hard) tier = LIGHT_NETWORK.EMBER_LINE_TIER;
        } else if (beamTiles.has(k)) {
          if (best < TIER_RANK.small) tier = LIGHT_NETWORK.REFLECTOR_BEAM_TIER;
        }
        return tier;
      };

      // Sheltered non-dark interiors are safe without any light: unlit tiles there are NOT dark
      // pockets. Outdoors (planning at night) and the dark Mine still need light.
      const darkLoc = isDarkLocation(key) === true;
      const sheltered = !darkLoc && loc?.isOutdoors === false;

      const inMap = (x, y) => (typeof loc?.isTileOnMap === 'function'
        ? loc.isTileOnMap(x, y)
        : (x >= 0 && y >= 0 && (loc?.width == null || x < loc.width) && (loc?.height == null || y < loc.height)));
      const logical = (tx, ty) => camera.worldToLogical((tx + 0.5) * tileSize, (ty + 0.5) * tileSize);

      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Soft dark scrim so the overlay reads over bright daytime fields.
      ctx.fillStyle = 'rgba(4,8,14,0.26)';
      ctx.fillRect(0, 0, W, H);

      // 1. Tile coverage: bounds derived from the visible viewport (camera.logicalToWorld), with a
      //    player-centred fallback for headless cameras that only implement worldToLogical.
      const ptx = Math.round(player.tilePoint.x);
      const pty = Math.round(player.tilePoint.y);
      const tileCss = T * s;
      let minTx; let maxTx; let minTy; let maxTy;
      if (typeof camera?.logicalToWorld === 'function') {
        const tl = camera.logicalToWorld(0, 0);
        const br = camera.logicalToWorld(W / s, H / s);
        minTx = Math.floor(Math.min(tl.x, br.x) / tileSize);
        maxTx = Math.floor(Math.max(tl.x, br.x) / tileSize);
        minTy = Math.floor(Math.min(tl.y, br.y) / tileSize);
        maxTy = Math.floor(Math.max(tl.y, br.y) / tileSize);
      } else {
        const halfCols = Math.ceil((W / 2) / tileCss) + 2;
        const halfRows = Math.ceil((H / 2) / tileCss) + 2;
        minTx = ptx - halfCols;
        maxTx = ptx + halfCols;
        minTy = pty - halfRows;
        maxTy = pty + halfRows;
      }
      if (Number.isFinite(loc?.width)) {
        minTx = Math.max(0, minTx);
        maxTx = Math.min(loc.width - 1, maxTx);
      }
      if (Number.isFinite(loc?.height)) {
        minTy = Math.max(0, minTy);
        maxTy = Math.min(loc.height - 1, maxTy);
      }
      // Pathological-viewport guard: never scan more than 11k tiles (fallback camera only).
      if ((maxTx - minTx + 1) * (maxTy - minTy + 1) > 11000) {
        minTx = Math.max(minTx, ptx - 52);
        maxTx = Math.min(maxTx, ptx + 52);
        minTy = Math.max(minTy, pty - 52);
        maxTy = Math.min(maxTy, pty + 52);
      }
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!inMap(tx, ty)) continue;
          const tier = tierAt(tx, ty);
          // Sheltered interiors are safe with no lights: no red phantom dark pockets there.
          if (tier === 'none' && sheltered) continue;
          const c = logical(tx, ty);
          const cx = c.x * s;
          const cy = c.y * s;
          if (cx < -tileCss || cx > W + tileCss || cy < -tileCss || cy > H + tileCss) continue;
          const color = tier === 'none'
            ? LIGHT_NETWORK.SIGHT_COLORS.dark
            : (LIGHT_NETWORK.SIGHT_COLORS[tier] ?? LIGHT_NETWORK.SIGHT_COLORS.soft);
          ctx.globalAlpha = tier === 'none' ? 0.1 : 0.13;
          ctx.fillStyle = color;
          ctx.fillRect(Math.round(cx - tileCss / 2), Math.round(cy - tileCss / 2), Math.round(tileCss), Math.round(tileCss));
        }
      }
      ctx.globalAlpha = 1;

      // 2. Reflector beams + ember links at full strength.
      for (const light of allLights) {
        if (light == null || light.kind !== 'reflector' || light.repels === false) continue;
        const seg = reflectorBeamSegment(light);
        const a = logical(light.x, light.y);
        const b = logical(seg.x1, seg.y1);
        ctx.strokeStyle = 'rgba(255,224,138,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x * s, a.y * s);
        ctx.lineTo(b.x * s, b.y * s);
        ctx.stroke();
      }
      const pulse = frozen ? 0.85 : 0.7 + 0.3 * Math.sin(t * 4.2);
      for (const link of brazierLinksDetailed(allLights)) {
        const a = logical(link.a.x, link.a.y);
        const b = logical(link.b.x, link.b.y);
        ctx.strokeStyle = `rgba(255,154,77,${(0.55 + 0.35 * pulse).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(a.x * s, a.y * s);
        ctx.lineTo(b.x * s, b.y * s);
        ctx.stroke();
      }

      // 3. Light radii rings + faint discs (dim non-repel lights such as an empty lantern are skipped).
      for (const light of allLights) {
        if (light == null || light.repels === false) continue;
        if (!Number.isFinite(light.x) || !Number.isFinite(light.y) || !Number.isFinite(light.radius)) continue;
        const c = logical(light.x, light.y);
        const cx = c.x * s;
        const cy = c.y * s;
        const r = Math.max(2, light.radius * T * s);
        const color = LIGHT_NETWORK.SIGHT_COLORS[light.tier] ?? LIGHT_NETWORK.SIGHT_COLORS.soft;
        ctx.globalAlpha = 0.07;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = light.kind === 'brazier' ? 0.85 : 0.58;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // 4. Raid approach lanes: red arrows for open compass sectors around the farmer.
      if (loc?.isOutdoors === true) {
        const lanes = raidApproachLanes({
          origin: { x: player.tilePoint.x, y: player.tilePoint.y },
          isOnMap: inMap,
          isOpen: (x, y) => tierAt(x, y) === 'none',
        });
        const pc = logical(player.tilePoint.x, player.tilePoint.y);
        const pcx = pc.x * s;
        const pcy = pc.y * s;
        const tipR = 5.2 * T * s;
        const baseR = 6.4 * T * s;
        const perp = Math.max(3, 0.46 * T * s);
        const lanePulse = frozen ? 0.88 : 0.72 + 0.28 * Math.sin(t * 3.1);
        for (const lane of lanes) {
          const dx = lane.dirX;
          const dy = lane.dirY;
          const tipX = pcx + dx * tipR;
          const tipY = pcy + dy * tipR;
          const bx = pcx + dx * baseR;
          const by = pcy + dy * baseR;
          ctx.fillStyle = `rgba(255,90,74,${(0.55 + 0.4 * lanePulse).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(bx - dy * perp, by + dx * perp);
          ctx.lineTo(bx + dy * perp, by - dx * perp);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = `rgba(255,120,100,${(0.45 + 0.35 * lanePulse).toFixed(3)})`;
          ctx.lineWidth = Math.max(2, perp * 0.55);
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(pcx + dx * (baseR + 1.2 * T * s), pcy + dy * (baseR + 1.2 * T * s));
          ctx.stroke();
        }
      }

      ctx.restore();
      hud.restore();
    },
  };
}
