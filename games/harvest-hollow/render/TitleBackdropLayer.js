/**
 * TitleBackdropLayer.js — M17 (Q-195): the live golden-hour Homestead behind the title card.
 *
 * Instead of dimming the paused farm behind a static panel, the title screen is now a small
 * animated diorama painted straight onto the native UI buffer (order 46, below the title card at
 * 50): indigo-to-amber dusk sky with twinkling stars and a crescent moon, layered hills and
 * swaying pines, the farmhouse silhouette with flickering warm windows, a pulsing porch lamp,
 * curling chimney smoke, drifting fog bands, fireflies over the field, a lit Beacon #1 crown when
 * the save has earned it, and a vignette. Its own clock (injected for tests) drives the motion
 * even though the engine is paused under `'title'`; reduced motion freezes the drift.
 *
 * DOM-free; all coordinates are CSS pixels via `beginHud` + `view.cssWidth/cssHeight`.
 *
 * @module render/TitleBackdropLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';

function hash01(i, salt = 0) {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * @param {object} deps
 * @param {object} deps.state runtime state bag (`screen`)
 * @param {() => boolean} [deps.reducedMotion] freeze the animation when true
 * @param {() => boolean} [deps.beaconLit] draw the Homestead Beacon crown lit (Beacon #1 lit / echo)
 * @param {() => number} [deps.clock] monotonic seconds (defaults to performance.now()/1000)
 * @returns {{ id: string, target: string, order: number, draw: Function }}
 */
export function createTitleBackdropLayer({ state, reducedMotion = () => false, beaconLit = () => false, clock = null } = {}) {
  let lastNow = 0;
  let time = 0;
  const readClock = typeof clock === 'function'
    ? clock
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() / 1000 : Date.now() / 1000);

  function drawSky(ctx, W, H, horizonY, t) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#0d1226');
    sky.addColorStop(0.38, '#1c2440');
    sky.addColorStop(0.68, '#4a3048');
    sky.addColorStop(0.86, '#9c4c42');
    sky.addColorStop(1, '#e0924e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, horizonY + 2);

    // Stars in the upper sky.
    const starCount = Math.min(46, Math.max(18, Math.round(W / 14)));
    for (let i = 0; i < starCount; i++) {
      const sx = hash01(i, 1) * W;
      const sy = hash01(i, 2) * horizonY * 0.62;
      const twinkle = 0.45 + 0.4 * Math.sin(t * 1.3 + i * 1.7);
      ctx.fillStyle = `rgba(236,232,214,${(twinkle * 0.65).toFixed(3)})`;
      ctx.fillRect(Math.round(sx), Math.round(sy), i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
    }

    // Crescent moon with a soft halo.
    const mr = Math.max(14, Math.min(30, W * 0.035));
    const mx = W * 0.78;
    const my = horizonY * 0.26;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.6);
    halo.addColorStop(0, 'rgba(240,226,186,0.22)');
    halo.addColorStop(1, 'rgba(240,226,186,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#efe2bc';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c2440';
    ctx.beginPath();
    ctx.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHills(ctx, W, horizonY) {
    // Two rolling hill layers.
    const hill = (baseY, amp, freq, phase, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 4);
      ctx.lineTo(0, baseY);
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const x = (W * i) / steps;
        const y = baseY - Math.sin(i * freq + phase) * amp - Math.sin(i * freq * 2.3 + phase * 1.7) * amp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, horizonY + 4);
      ctx.closePath();
      ctx.fill();
    };
    hill(horizonY - 20, 14, 0.55, 1.2, '#1c2636');
    hill(horizonY - 6, 10, 0.8, 2.6, '#131c28');
  }

  function drawPines(ctx, W, H, horizonY, t) {
    const groundY = horizonY + 6;
    const pine = (x, baseY, h, color, sway) => {
      const w = h * 0.42;
      const tipX = x + Math.sin(t * 0.7 + sway) * h * 0.025;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.55, baseY);
      ctx.lineTo(tipX, baseY - h);
      ctx.lineTo(x + w * 0.55, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - w * 0.68, baseY - h * 0.28);
      ctx.lineTo(tipX, baseY - h * 0.92);
      ctx.lineTo(x + w * 0.68, baseY - h * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(Math.round(x - 1), Math.round(baseY - 4), 2, Math.max(4, h * 0.12));
    };
    const count = Math.max(10, Math.round(W / 46));
    for (let i = 0; i < count; i++) {
      const nx = (i + 0.5) / count;
      // Leave a clearing around the farmhouse (right of centre).
      if (nx > 0.52 && nx < 0.86) continue;
      const x = nx * W + (hash01(i, 5) - 0.5) * 24;
      const h = 34 + hash01(i, 6) * 46 + H * 0.035;
      const baseY = groundY + 2 + (hash01(i, 7) - 0.5) * 6;
      pine(x, baseY, h, i % 2 === 0 ? '#0e1720' : '#0b131b', i * 0.9);
    }
  }

  function drawBeacon(ctx, W, H, horizonY, t, lit) {
    const bx = W * 0.14;
    const by = horizonY + 4;
    const bh = Math.max(46, Math.min(86, H * 0.09));
    const bw = Math.max(10, bh * 0.2);
    ctx.fillStyle = '#0b1218';
    ctx.fillRect(Math.round(bx - bw * 0.35), Math.round(by - bh), Math.round(bw * 0.7), Math.round(bh));
    ctx.fillStyle = '#131e26';
    ctx.beginPath();
    ctx.moveTo(bx - bw, by - bh);
    ctx.lineTo(bx, by - bh - bw * 0.9);
    ctx.lineTo(bx + bw, by - bh);
    ctx.closePath();
    ctx.fill();
    if (lit === true) {
      const flicker = 0.82 + 0.18 * Math.sin(t * 7.3);
      const fy = by - bh - bw * 0.7;
      const glow = ctx.createRadialGradient(bx, fy, 1, bx, fy, bw * 3.4);
      glow.addColorStop(0, `rgba(255,210,120,${(0.55 * flicker).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(255,176,86,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(bx, fy, bw * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffcf78';
      ctx.beginPath();
      ctx.arc(bx, fy, Math.max(3, bw * 0.34), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFarmhouse(ctx, W, H, horizonY, t) {
    const houseW = Math.max(128, Math.min(300, W * 0.36));
    const houseH = houseW * 0.58;
    const cx = W * 0.64;
    const baseY = horizonY + 4;
    const left = cx - houseW / 2;
    const top = baseY - houseH;

    // Ground / field.
    const ground = ctx.createLinearGradient(0, horizonY, 0, H);
    ground.addColorStop(0, '#16211a');
    ground.addColorStop(0.4, '#0f1813');
    ground.addColorStop(1, '#080d0a');
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // Field rows receding toward the horizon.
    ctx.fillStyle = 'rgba(40,58,40,0.34)';
    for (let i = 0; i < 5; i++) {
      const fy = horizonY + 22 + i * ((H - horizonY) * 0.11);
      const inset = W * (0.08 - i * 0.012);
      ctx.fillRect(Math.round(inset), Math.round(fy), Math.round(W * 0.42), 3);
    }

    // Path from the porch to the foreground.
    ctx.fillStyle = 'rgba(84,72,54,0.55)';
    ctx.beginPath();
    ctx.moveTo(left - houseW * 0.32, baseY);
    ctx.lineTo(left + houseW * 0.02, baseY);
    ctx.lineTo(left - houseW * 0.18, H);
    ctx.lineTo(left - houseW * 0.72, H);
    ctx.closePath();
    ctx.fill();

    // Porch lamp glow (behind the house silhouette so the lamp blooms outward).
    const lampX = left - houseW * 0.06;
    const lampY = top + houseH * 0.44;
    const pulse = 0.86 + 0.14 * Math.sin(t * 2.4) + 0.04 * Math.sin(t * 11.7);
    const haloR = houseW * 0.62;
    const halo = ctx.createRadialGradient(lampX, lampY, 2, lampX, lampY, haloR);
    halo.addColorStop(0, `rgba(255,206,118,${(0.55 * pulse).toFixed(3)})`);
    halo.addColorStop(0.45, `rgba(255,176,86,${(0.22 * pulse).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(255,176,86,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(lampX, lampY, haloR, 0, Math.PI * 2);
    ctx.fill();
    // Warm pool of light on the yard.
    ctx.fillStyle = `rgba(255,196,110,${(0.09 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse?.(lampX, baseY + 10, houseW * 0.44, houseH * 0.14, 0, 0, Math.PI * 2);
    if (typeof ctx.ellipse !== 'function') ctx.arc(lampX, baseY + 10, houseW * 0.2, 0, Math.PI * 2);
    ctx.fill();

    // House body, roof, chimney.
    ctx.fillStyle = '#0b1117';
    ctx.fillRect(Math.round(left), Math.round(top), Math.round(houseW), Math.round(houseH));
    ctx.beginPath();
    ctx.moveTo(left - houseW * 0.09, top);
    ctx.lineTo(cx, top - houseH * 0.52);
    ctx.lineTo(left + houseW * 1.09, top);
    ctx.closePath();
    ctx.fill();
    const chimX = left + houseW * 0.76;
    const chimW = Math.max(8, houseW * 0.07);
    const chimH = houseH * 0.34;
    ctx.fillRect(Math.round(chimX), Math.round(top - houseH * 0.6), Math.round(chimW), Math.round(chimH));

    // Porch post + roof lip.
    ctx.fillRect(Math.round(left - houseW * 0.1), Math.round(top + houseH * 0.2), Math.max(2, houseW * 0.025), Math.round(houseH * 0.8));
    ctx.fillRect(Math.round(left - houseW * 0.13), Math.round(top + houseH * 0.18), Math.round(houseW * 0.18), Math.max(2, houseH * 0.05));

    // Porch lamp.
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(Math.round(lampX - 2), Math.round(lampY - 3), 5, 7);

    // Lit windows with gentle flicker.
    const winW = houseW * 0.14;
    const winH = houseH * 0.2;
    const winA = 0.86 + 0.14 * Math.sin(t * 3.1 + 0.6);
    ctx.fillStyle = `rgba(247,208,110,${winA.toFixed(3)})`;
    ctx.fillRect(Math.round(left + houseW * 0.24), Math.round(top + houseH * 0.3), Math.round(winW), Math.round(winH));
    ctx.fillRect(Math.round(left + houseW * 0.52), Math.round(top + houseH * 0.3), Math.round(winW), Math.round(winH));
    ctx.fillStyle = 'rgba(60,40,20,0.85)';
    ctx.fillRect(Math.round(left + houseW * 0.24 + winW / 2 - 1), Math.round(top + houseH * 0.3), 2, Math.round(winH));
    ctx.fillRect(Math.round(left + houseW * 0.52 + winW / 2 - 1), Math.round(top + houseH * 0.3), 2, Math.round(winH));

    // Chimney smoke: three slow puffs.
    for (let i = 0; i < 3; i++) {
      const phase = ((t * 0.13 + i / 3) % 1 + 1) % 1;
      const sx = chimX + chimW / 2 + Math.sin(t * 0.8 + i * 1.6) * (3 + phase * 10) + phase * 12;
      const sy = top - houseH * 0.6 - phase * houseH * 0.75;
      const r = 4 + phase * 9;
      const alpha = 0.16 * (1 - phase) * (1 - phase) + 0.02;
      ctx.fillStyle = `rgba(208,214,216,${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFogAndFireflies(ctx, W, H, horizonY, t) {
    // Fog bands drifting across the horizon.
    for (let i = 0; i < 3; i++) {
      const y = horizonY - 10 + i * 15;
      const x = ((t * (7 + i * 4) + i * 190) % (W + 260)) - 130;
      const g = ctx.createLinearGradient(x, 0, x + 260, 0);
      g.addColorStop(0, 'rgba(170,190,214,0)');
      g.addColorStop(0.5, `rgba(170,190,214,${(0.1 - i * 0.02).toFixed(3)})`);
      g.addColorStop(1, 'rgba(170,190,214,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 260, 16 + i * 6);
    }
    // Fireflies over the field.
    const count = 9;
    for (let i = 0; i < count; i++) {
      const bx = (hash01(i, 11) * 0.8 + 0.08) * W;
      const by = horizonY + 22 + hash01(i, 12) * (H - horizonY) * 0.55;
      const x = bx + Math.sin(t * 0.55 + i * 1.9) * 16;
      const y = by + Math.cos(t * 0.43 + i * 1.3) * 10;
      const glow = 0.4 + 0.5 * Math.sin(t * 2.2 + i * 2.4);
      const alpha = Math.max(0.05, glow) * 0.75;
      ctx.fillStyle = `rgba(214,242,138,${(alpha * 0.35).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(Math.round(x - 1), Math.round(y - 1), 2, 2);
    }
    // Foreground grass fringe.
    ctx.fillStyle = '#070c09';
    ctx.fillRect(0, H - 18, W, 18);
    for (let i = 0; i < Math.round(W / 14); i++) {
      const gx = i * 14 + (hash01(i, 15) - 0.5) * 8;
      const gh = 10 + hash01(i, 16) * 16;
      const sway = Math.sin(t * 1.1 + i * 0.6) * 2.4;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(10,18,12,0.95)' : 'rgba(6,11,8,0.95)';
      ctx.beginPath();
      ctx.moveTo(gx - 2, H);
      ctx.lineTo(gx + sway, H - gh);
      ctx.lineTo(gx + 2, H);
      ctx.closePath();
      ctx.fill();
    }
  }

  return {
    id: 'titleBackdrop',
    target: 'ui',
    order: 46,
    draw(ctx, eng) {
      if (state.screen !== 'title') {
        lastNow = 0;
        return;
      }
      const hud = beginHud(ctx, eng);
      const W = hud.w;
      const H = hud.h;
      if (W > 0 && H > 0) {
        let t = time;
        const now = readClock();
        if (reducedMotion() !== true) {
          if (lastNow > 0 && Number.isFinite(now)) {
            const dt = Math.max(0, Math.min(0.1, now - lastNow));
            time += dt;
          }
          lastNow = now;
          t = time;
        } else {
          t = 1.4; // frozen, but posed at a lively moment (stars up, smoke curled)
        }
        const horizonY = Math.round(H * 0.62);
        ctx.save();
        drawSky(ctx, W, H, horizonY, t);
        drawHills(ctx, W, horizonY);
        drawBeacon(ctx, W, H, horizonY, t, beaconLit() === true);
        drawPines(ctx, W, H, horizonY, t);
        drawFarmhouse(ctx, W, H, horizonY, t);
        drawFogAndFireflies(ctx, W, H, horizonY, t);
        // Vignette so the title text and menu stay readable at any aspect.
        const vig = ctx.createRadialGradient(W / 2, H * 0.42, Math.min(W, H) * 0.25, W / 2, H * 0.5, Math.max(W, H) * 0.72);
        vig.addColorStop(0, 'rgba(4,6,8,0)');
        vig.addColorStop(0.72, 'rgba(4,6,8,0.18)');
        vig.addColorStop(1, 'rgba(4,6,8,0.62)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      hud.restore();
    },
  };
}
