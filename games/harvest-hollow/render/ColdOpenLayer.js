/**
 * ColdOpenLayer.js — M17 (Q-195): the drawn, hold-to-play 60-second cold open.
 *
 * Runs while `state.coldOpenActive` is true (screen `'intro'`, engine paused under `'intro'`), so
 * it is a native CSS-pixel UI layer (order 48) that owns the whole screen. Its draw call also
 * drives the pure state machine (`tick(dt, holding)` — the engine is paused, so the layer reads a
 * real-time clock and the shell's held-input flag). Three scenes:
 *
 *   - `road`    — dusk highway, dying headlights, fog, the Fallen Tree; walking parallax.
 *   - `watcher` — the tall silhouette at the treeline; the lantern beam sweeps and it steps back.
 *   - `lamp`    — the Homestead porch; the lamp flares, the fog pulls back, the title drops.
 *
 * Captions/prompts/hold bar are drawn in the same pass. Reduced motion freezes the ambient
 * flicker/drift (the hold progress itself still advances). Esc / the DOM Skip button skips.
 *
 * @module render/ColdOpenLayer
 */
import { beginHud } from '../../../engine/ui/hudHelpers.js';
import { COLD_OPEN_TITLE, COLD_OPEN_SUBTITLE, coldOpenView } from '../../../js/progression/coldOpen.js';

function hash01(i, salt = 0) {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line.length > 0 ? `${line} ${word}` : word;
    if (line.length > 0 && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

/**
 * @param {object} deps
 * @param {object} deps.state shell runtime state (`coldOpenActive`, `coldOpen`)
 * @param {(dt: number, holding: boolean) => void} deps.tick the shell's stepper (wraps coldOpenStep)
 * @param {() => boolean} deps.readHolding held input (keyboard/touch)
 * @param {() => boolean} [deps.reducedMotion]
 * @param {() => number} [deps.clock] monotonic seconds
 * @returns {{ id: string, target: string, order: number, draw: Function }}
 */
export function createColdOpenLayer({
  state, tick, readHolding = () => false, reducedMotion = () => false, clock = null,
}) {
  let lastNow = 0;
  let ambient = 0;
  const readClock = typeof clock === 'function'
    ? clock
    : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() / 1000 : Date.now() / 1000);

  function drawSky(ctx, W, H, horizonY, t) {
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#0c1124');
    sky.addColorStop(0.42, '#1a2340');
    sky.addColorStop(0.72, '#53304a');
    sky.addColorStop(0.9, '#a85242');
    sky.addColorStop(1, '#e29a52');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, horizonY + 2);
    for (let i = 0; i < Math.min(40, Math.max(14, Math.round(W / 16))); i++) {
      const sx = hash01(i, 21) * W;
      const sy = hash01(i, 22) * horizonY * 0.6;
      const tw = 0.4 + 0.4 * Math.sin(t * 1.4 + i * 1.9);
      ctx.fillStyle = `rgba(236,232,214,${(tw * 0.6).toFixed(3)})`;
      ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
    }
    const mr = Math.max(12, Math.min(26, W * 0.03));
    const mx = W * 0.24;
    const my = horizonY * 0.3;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.4);
    halo.addColorStop(0, 'rgba(240,226,186,0.18)');
    halo.addColorStop(1, 'rgba(240,226,186,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#efe2bc';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a2340';
    ctx.beginPath();
    ctx.arc(mx + mr * 0.42, my - mr * 0.16, mr * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTreeline(ctx, W, H, horizonY, t, shift = 0) {
    const groundY = horizonY + 4;
    const pine = (x, baseY, h, color, sway) => {
      const w = h * 0.44;
      const tipX = x + Math.sin(t * 0.8 + sway) * h * 0.02;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.55, baseY);
      ctx.lineTo(tipX, baseY - h);
      ctx.lineTo(x + w * 0.55, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - w * 0.72, baseY - h * 0.26);
      ctx.lineTo(tipX, baseY - h * 0.9);
      ctx.lineTo(x + w * 0.72, baseY - h * 0.26);
      ctx.closePath();
      ctx.fill();
    };
    // Distant treeline.
    for (let i = 0; i < 16; i++) {
      const x = ((i / 15) * (W + 140) - 70 - shift * 0.25 + W) % (W + 140) - 70;
      pine(x, groundY - 4, 26 + hash01(i, 25) * 26, '#131e2a', i * 1.1);
    }
    // Nearer trees framing the road, leaving the centre open.
    for (let i = 0; i < 7; i++) {
      const leftSide = i % 2 === 0;
      const frac = hash01(i, 27);
      let x = leftSide
        ? W * 0.04 + frac * W * 0.2
        : W * 0.76 + frac * W * 0.2;
      x = ((x - shift * 0.6) % (W + 80) + W + 80) % (W + 80) - 40;
      pine(x, groundY + 8, 62 + hash01(i, 28) * 48, '#0a131b', i * 0.8);
    }
  }

  function drawRoad(ctx, W, H, horizonY, progress, shift) {
    const vpX = W * 0.5;
    const vpY = horizonY + 4;
    // Ground either side of the road.
    const ground = ctx.createLinearGradient(0, horizonY, 0, H);
    ground.addColorStop(0, '#131c15');
    ground.addColorStop(0.45, '#0d1510');
    ground.addColorStop(1, '#070c09');
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // Asphalt trapezoid.
    ctx.fillStyle = '#1a1d23';
    ctx.beginPath();
    ctx.moveTo(vpX - 14, vpY);
    ctx.lineTo(vpX + 14, vpY);
    ctx.lineTo(W * 1.12 - shift * 0.2, H);
    ctx.lineTo(-W * 0.12 - shift * 0.2, H);
    ctx.closePath();
    ctx.fill();
    // Shoulder lines.
    ctx.strokeStyle = 'rgba(160,150,128,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(vpX - 14, vpY);
    ctx.lineTo(-W * 0.12 - shift * 0.2, H);
    ctx.moveTo(vpX + 14, vpY);
    ctx.lineTo(W * 1.12 - shift * 0.2, H);
    ctx.stroke();
    // Centre dashes rushing toward the camera as you walk.
    const phase = ((progress * 3.2 + shift * 0.004) % 1 + 1) % 1;
    for (let i = 0; i < 5; i++) {
      const tt = ((i + phase) / 5);
      const y0 = vpY + (H - vpY) * tt * tt;
      const y1 = vpY + (H - vpY) * (tt + 0.07) * (tt + 0.07);
      const halfW0 = 1 + 7 * tt;
      ctx.fillStyle = `rgba(232,214,160,${(0.25 + 0.5 * tt).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(vpX - halfW0 * 0.22, y0);
      ctx.lineTo(vpX + halfW0 * 0.22, y0);
      ctx.lineTo(vpX + halfW0 * 0.42, y1);
      ctx.lineTo(vpX - halfW0 * 0.42, y1);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawFallenTree(ctx, W, H, horizonY) {
    const x = W * 0.64;
    const y = horizonY - 6;
    const s = Math.max(0.7, Math.min(1.35, W / 480));
    ctx.fillStyle = '#0d1116';
    ctx.beginPath();
    ctx.moveTo(x - 70 * s, y + 10 * s);
    ctx.lineTo(x - 46 * s, y - 10 * s);
    ctx.lineTo(x + 62 * s, y - 20 * s);
    ctx.lineTo(x + 78 * s, y - 4 * s);
    ctx.lineTo(x + 54 * s, y + 8 * s);
    ctx.lineTo(x - 10 * s, y + 10 * s);
    ctx.closePath();
    ctx.fill();
    // Roots and snapped branches.
    ctx.beginPath();
    ctx.moveTo(x - 62 * s, y - 4 * s);
    ctx.lineTo(x - 88 * s, y - 28 * s);
    ctx.lineTo(x - 72 * s, y - 2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 40 * s, y - 18 * s);
    ctx.lineTo(x + 58 * s, y - 44 * s);
    ctx.lineTo(x + 54 * s, y - 14 * s);
    ctx.closePath();
    ctx.fill();
  }

  function drawCar(ctx, W, H, horizonY, t, reduced) {
    const s = Math.max(0.62, Math.min(1.15, W / 520));
    const cx = W * 0.2;
    const cy = horizonY + (H - horizonY) * 0.44;
    // Flickering headlight glow spilling onto the road.
    const flick = reduced ? 0.8 : (Math.sin(t * 13.7) > -0.85 ? 0.78 + 0.18 * Math.sin(t * 31) : 0.12);
    const beam = ctx.createRadialGradient(cx + 44 * s, cy + 4 * s, 2, cx + 44 * s, cy + 4 * s, 170 * s);
    beam.addColorStop(0, `rgba(247,210,110,${(0.34 * flick).toFixed(3)})`);
    beam.addColorStop(0.5, `rgba(247,210,110,${(0.1 * flick).toFixed(3)})`);
    beam.addColorStop(1, 'rgba(247,210,110,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.arc(cx + 44 * s, cy + 4 * s, 170 * s, 0, Math.PI * 2);
    ctx.fill();
    // Car body (a stalled sedan, nose toward the right / road).
    ctx.fillStyle = '#141920';
    ctx.fillRect(Math.round(cx - 64 * s), Math.round(cy - 18 * s), Math.round(108 * s), Math.round(34 * s));
    ctx.beginPath();
    ctx.moveTo(cx - 48 * s, cy - 18 * s);
    ctx.lineTo(cx - 30 * s, cy - 42 * s);
    ctx.lineTo(cx + 16 * s, cy - 42 * s);
    ctx.lineTo(cx + 38 * s, cy - 18 * s);
    ctx.closePath();
    ctx.fill();
    // Window glint.
    ctx.fillStyle = 'rgba(128,160,184,0.28)';
    ctx.beginPath();
    ctx.moveTo(cx - 38 * s, cy - 22 * s);
    ctx.lineTo(cx - 24 * s, cy - 38 * s);
    ctx.lineTo(cx + 2 * s, cy - 38 * s);
    ctx.lineTo(cx + 2 * s, cy - 22 * s);
    ctx.closePath();
    ctx.fill();
    // Wheels.
    ctx.fillStyle = '#07090b';
    ctx.beginPath();
    ctx.arc(cx - 42 * s, cy + 18 * s, 11 * s, 0, Math.PI * 2);
    ctx.arc(cx + 22 * s, cy + 18 * s, 11 * s, 0, Math.PI * 2);
    ctx.fill();
    // Headlight.
    ctx.fillStyle = `rgba(255,228,150,${(0.5 + 0.45 * flick).toFixed(3)})`;
    ctx.fillRect(Math.round(cx + 38 * s), Math.round(cy - 8 * s), Math.round(8 * s), Math.round(7 * s));
  }

  function drawFogBands(ctx, W, H, horizonY, t) {
    for (let i = 0; i < 4; i++) {
      const y = horizonY - 84 + i * 26;
      const x = ((t * (6 + i * 3) + i * 173) % (W + 300)) - 150;
      const g = ctx.createLinearGradient(x, 0, x + 300, 0);
      g.addColorStop(0, 'rgba(178,196,220,0)');
      g.addColorStop(0.5, `rgba(178,196,220,${(0.1 - i * 0.018).toFixed(3)})`);
      g.addColorStop(1, 'rgba(178,196,220,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, 300, 22 + i * 4);
    }
  }

  function drawFarmer(ctx, W, H, horizonY, t, view) {
    const s = Math.max(0.8, Math.min(1.3, W / 480));
    const stage = view.stage?.id ?? (view.phase === 'outro' ? 'lamp' : 'road');
    const holding = view.progress > 0 && view.progress < 1;
    const bob = stage === 'road' && holding ? Math.abs(Math.sin(t * 9)) * 3 * s : Math.sin(t * 1.7) * 1.2;
    const fx = W * (stage === 'lamp' || view.phase === 'outro' ? 0.36 : 0.46);
    const fy = horizonY + (H - horizonY) * 0.52;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(fx, fy + 2, 20 * s, 0, Math.PI * 2);
    ctx.fill();
    // Legs + coat + hat (the farmer silhouette).
    ctx.fillStyle = '#070b10';
    ctx.fillRect(Math.round(fx - 9 * s), Math.round(fy - 34 * s - bob), Math.round(18 * s), Math.round(28 * s));
    ctx.fillRect(Math.round(fx - 8 * s), Math.round(fy - 8 * s - bob), 6 * s, 12 * s);
    ctx.fillRect(Math.round(fx + 2 * s), Math.round(fy - 8 * s - bob), 6 * s, 12 * s);
    ctx.beginPath();
    ctx.arc(fx, Math.round(fy - 40 * s - bob), 7 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(Math.round(fx - 15 * s), Math.round(fy - 46 * s - bob), Math.round(30 * s), Math.round(4 * s));
    ctx.fillRect(Math.round(fx - 9 * s), Math.round(fy - 55 * s - bob), Math.round(18 * s), Math.round(11 * s));
    // Lantern arm.
    const lx = fx + 20 * s + Math.sin(t * 3) * 1.5;
    const ly = fy - 22 * s - bob + Math.cos(t * 2.2) * 1.2;
    ctx.fillRect(Math.round(fx + 6 * s), Math.round(fy - 30 * s - bob), Math.round(14 * s), 4 * s);
    return { lx, ly, s };
  }

  function drawLanternGlow(ctx, W, H, lx, ly, s, t, reduced, boost = 0) {
    const flick = reduced ? 0.9 : 0.86 + 0.1 * Math.sin(t * 17.3) + 0.04 * Math.sin(t * 5.1);
    const r = (70 + boost * 90) * s;
    const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, r);
    glow.addColorStop(0, `rgba(255,214,130,${(0.62 * flick).toFixed(3)})`);
    glow.addColorStop(0.45, `rgba(255,176,86,${(0.2 * flick).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(255,176,86,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, ly, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe3a0';
    ctx.fillRect(Math.round(lx - 3), Math.round(ly - 3), 6, 7);
  }

  function drawWatcherStage(ctx, W, H, horizonY, t, view, reduced) {
    const s = Math.max(0.8, Math.min(1.35, W / 480));
    const p = view.progress;
    // The watcher stands at the right treeline; the lantern beam pushes it back as p rises.
    const retreat = p * 46 * s;
    const fade = 1 - Math.max(0, (p - 0.55) / 0.45) * 0.92;
    const wx = W * 0.68 + retreat;
    const wy = horizonY + 14;
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.fillStyle = '#06090d';
    ctx.fillRect(Math.round(wx - 7 * s), Math.round(wy - 76 * s), Math.round(14 * s), Math.round(62 * s));
    ctx.beginPath();
    ctx.arc(wx, Math.round(wy - 82 * s), Math.round(6 * s), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(Math.round(wx - 16 * s), Math.round(wy - 64 * s), 6 * s, 38 * s);
    ctx.fillRect(Math.round(wx + 10 * s), Math.round(wy - 66 * s), 6 * s, 40 * s);
    // Pale eyes (close as the light sweeps them).
    const eyeA = Math.max(0, 1 - p * 1.5);
    ctx.fillStyle = `rgba(238,244,228,${eyeA.toFixed(3)})`;
    ctx.fillRect(Math.round(wx - 3 * s), Math.round(wy - 84 * s), 2 * s, 3 * s);
    ctx.fillRect(Math.round(wx + 2 * s), Math.round(wy - 84 * s), 2 * s, 3 * s);
    ctx.restore();
  }

  function drawLanternBeam(ctx, W, H, lx, ly, view, t, reduced) {
    const p = view.progress;
    const flick = reduced ? 0.9 : 0.85 + 0.12 * Math.sin(t * 13.1);
    const reach = Math.max(W, H);
    const spread = 0.1 + 0.24 * Math.max(0.3, p);
    const g = ctx.createLinearGradient(lx, ly, lx + reach, ly - reach * 0.1);
    g.addColorStop(0, `rgba(255,226,150,${(0.3 * flick + 0.25 * p).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + reach, ly - reach * spread);
    ctx.lineTo(lx + reach, ly + reach * (spread * 0.35));
    ctx.closePath();
    ctx.fill();
  }

  function drawPorchScene(ctx, W, H, horizonY, t, view, reduced) {
    // Sky + hills shared; a farmhouse with a cold porch lamp, waking as the hold completes.
    const ground = ctx.createLinearGradient(0, horizonY, 0, H);
    ground.addColorStop(0, '#16211a');
    ground.addColorStop(0.5, '#0e1712');
    ground.addColorStop(1, '#070b08');
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    const s = Math.max(0.8, Math.min(1.35, W / 480));
    const houseW = 190 * s;
    const houseH = 118 * s;
    const left = W * 0.58 - houseW / 2;
    const baseY = horizonY + (H - horizonY) * 0.42;
    const top = baseY - houseH;
    const lit = view.phase === 'outro';
    const p = lit ? 1 : view.progress;

    // Path toward the porch.
    ctx.fillStyle = 'rgba(84,72,54,0.42)';
    ctx.beginPath();
    ctx.moveTo(left - houseW * 0.16, baseY);
    ctx.lineTo(left + houseW * 0.06, baseY);
    ctx.lineTo(left - houseW * 0.42, H);
    ctx.lineTo(left - houseW * 1.02, H);
    ctx.closePath();
    ctx.fill();

    // Farmhouse.
    ctx.fillStyle = '#0b1117';
    ctx.fillRect(Math.round(left), Math.round(top), Math.round(houseW), Math.round(houseH));
    ctx.beginPath();
    ctx.moveTo(left - houseW * 0.08, top);
    ctx.lineTo(left + houseW * 0.5, top - houseH * 0.5);
    ctx.lineTo(left + houseW * 1.08, top);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0b1117';
    ctx.fillRect(Math.round(left + houseW * 0.74), Math.round(top - houseH * 0.62), Math.round(houseW * 0.07), Math.round(houseH * 0.34));
    // Porch post + roof lip.
    const lampX = left - houseW * 0.14;
    const lampY = top + houseH * 0.36;
    ctx.fillRect(Math.round(left - houseW * 0.17), Math.round(top + houseH * 0.18), Math.max(2, houseW * 0.03), Math.round(houseH * 0.82));
    ctx.fillRect(Math.round(left - houseW * 0.2), Math.round(top + houseH * 0.16), Math.round(houseW * 0.25), Math.max(2, houseH * 0.05));

    // Lamp glow grows with hold progress; full flare + expanding rings on lit.
    const pulse = reduced ? 0.9 : 0.86 + 0.14 * Math.sin(t * 2.6) + (lit ? 0.05 * Math.sin(t * 12) : 0);
    const r = (lit ? houseW * 1.5 : houseW * (0.14 + 0.5 * p)) * (0.94 + 0.06 * pulse);
    if (r > 4) {
      const glow = ctx.createRadialGradient(lampX, lampY, 2, lampX, lampY, r);
      glow.addColorStop(0, `rgba(255,220,140,${(0.32 + 0.55 * p).toFixed(3)})`);
      glow.addColorStop(0.42, `rgba(255,182,90,${(0.12 + 0.24 * p).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(255,176,86,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lampX, lampY, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Lamp bulb.
    ctx.fillStyle = lit ? '#fff2c0' : `rgba(232,196,120,${(0.25 + 0.6 * p).toFixed(3)})`;
    ctx.fillRect(Math.round(lampX - 3), Math.round(lampY - 4), 7, 9);
    // Windows warm up once lit.
    if (lit) {
      ctx.fillStyle = `rgba(247,208,110,${(0.86 + 0.1 * pulse).toFixed(3)})`;
      ctx.fillRect(Math.round(left + houseW * 0.26), Math.round(top + houseH * 0.3), Math.round(houseW * 0.15), Math.round(houseH * 0.22));
      ctx.fillRect(Math.round(left + houseW * 0.54), Math.round(top + houseH * 0.3), Math.round(houseW * 0.15), Math.round(houseH * 0.22));
    }
    // Expanding light rings on the flare.
    if (lit) {
      for (let i = 0; i < 2; i++) {
        const rr = ((view.outroProgress * 1.6 + i * 0.5) % 1) * houseW * 1.4;
        const alpha = (1 - ((view.outroProgress * 1.6 + i * 0.5) % 1)) * 0.3;
        ctx.strokeStyle = `rgba(255,220,150,${alpha.toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lampX, lampY, Math.max(2, rr), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Chimney smoke.
    if (lit) {
      const chimX = left + houseW * 0.775;
      const chimTop = top - houseH * 0.62;
      for (let i = 0; i < 3; i++) {
        const phase = ((t * 0.16 + i / 3) % 1 + 1) % 1;
        ctx.fillStyle = `rgba(208,214,216,${(0.14 * (1 - phase) * (1 - phase) + 0.02).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(chimX + Math.sin(t + i) * 5 + phase * 14, chimTop - phase * houseH * 0.7, 4 + phase * 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Foreground grass.
    ctx.fillStyle = '#070c09';
    ctx.fillRect(0, H - 18, W, 18);
    // Fireflies arrive when the lamp is lit.
    if (lit) {
      for (let i = 0; i < 7; i++) {
        const fx = (hash01(i, 31) * 0.7 + 0.12) * W + Math.sin(t * 0.7 + i * 2) * 14;
        const fy = horizonY + 26 + hash01(i, 32) * (H - horizonY) * 0.45 + Math.cos(t * 0.5 + i) * 9;
        const glow = 0.4 + 0.5 * Math.sin(t * 2.4 + i * 2.1);
        ctx.fillStyle = `rgba(214,242,138,${(Math.max(0.05, glow) * 0.7).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(fx, fy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(Math.round(fx - 1), Math.round(fy - 1), 2, 2);
      }
    }
  }

  function drawTextOverlay(ctx, W, H, view, stage, t) {
    const maxTextW = Math.min(W - 44, 560);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    if (view.phase === 'outro') {
      const a = Math.min(1, Math.max(0, view.outroProgress * 2.2));
      // Soft gradient band for readability behind the dropped title (no hard rectangle edge).
      const band = ctx.createLinearGradient(0, H * 0.17, 0, H * 0.49);
      band.addColorStop(0, 'rgba(6,8,10,0)');
      band.addColorStop(0.22, `rgba(6,8,10,${(0.46 * a).toFixed(3)})`);
      band.addColorStop(0.76, `rgba(6,8,10,${(0.46 * a).toFixed(3)})`);
      band.addColorStop(1, 'rgba(6,8,10,0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, H * 0.17, W, H * 0.32);
      const size = Math.max(26, Math.min(54, Math.round(Math.min(W * 0.105, H * 0.085))));
      ctx.fillStyle = `rgba(0,0,0,${(0.6 * a).toFixed(3)})`;
      ctx.font = `bold ${size}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
      ctx.fillText(COLD_OPEN_TITLE, W / 2 + 2, H * 0.33 + 2);
      ctx.fillStyle = `rgba(244,234,216,${a.toFixed(3)})`;
      ctx.fillText(COLD_OPEN_TITLE, W / 2, H * 0.33);
      ctx.font = `13px ui-monospace, "Cascadia Mono", Consolas, monospace`;
      const sub = COLD_OPEN_SUBTITLE;
      let shown = sub;
      if (ctx.measureText(shown).width > maxTextW) {
        while (shown.length > 4 && ctx.measureText(`${shown}…`).width > maxTextW) shown = shown.slice(0, -1);
        shown = `${shown}…`;
      }
      ctx.fillStyle = `rgba(232,180,90,${(0.95 * a).toFixed(3)})`;
      ctx.fillText(shown, W / 2, H * 0.33 + 26);
      ctx.font = `12px ui-monospace, "Cascadia Mono", Consolas, monospace`;
      ctx.fillStyle = `rgba(210,200,182,${a.toFixed(3)})`;
      ctx.fillText('Autumn. The first morning.', W / 2, H * 0.33 + 50);
      return;
    }

    if (stage == null) return;
    const topY = Math.max(64, H * 0.105);
    ctx.font = 'bold 11px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = stage.accent;
    ctx.fillText(stage.kicker, W / 2, topY - 26);

    // Shrink-to-fit the title on narrow (320-360px) screens so it never clips at the edge.
    let titlePx = Math.max(18, Math.min(26, Math.round(W * 0.05)));
    const maxTitleW = W - 28;
    ctx.font = `bold ${titlePx}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
    while (titlePx > 14 && ctx.measureText(stage.title).width > maxTitleW) {
      titlePx -= 1;
      ctx.font = `bold ${titlePx}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
    }
    ctx.fillStyle = '#f4ead8';
    ctx.fillText(stage.title, W / 2, topY);

    ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#d6ccb8';
    const captionLines = wrapText(ctx, stage.caption, maxTextW);
    captionLines.forEach((line, i) => ctx.fillText(line, W / 2, topY + 24 + i * 18));

    // Prompt + hold bar near the bottom, clear of thumbs.
    const baseY = H - Math.max(92, H * 0.1);
    ctx.font = 'bold 15px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#fff4dc';
    ctx.fillText(stage.prompt, W / 2, baseY - 18);
    const barW = Math.min(300, W - 84);
    const barX = Math.round(W / 2 - barW / 2);
    const barY = Math.round(baseY);
    ctx.fillStyle = 'rgba(8,10,8,0.62)';
    ctx.fillRect(barX - 2, barY - 2, barW + 4, 12);
    ctx.fillStyle = 'rgba(240,230,214,0.16)';
    ctx.fillRect(barX, barY, barW, 8);
    ctx.fillStyle = stage.accent;
    ctx.fillRect(barX, barY, Math.round(barW * Math.max(0, Math.min(1, view.progress))), 8);

    ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#b3a895';
    ctx.fillText(stage.hint, W / 2, barY + 30);
    ctx.fillStyle = '#8f8575';
    ctx.fillText('Esc — skip', W / 2, barY + 48);
    ctx.textAlign = 'left';
  }

  return {
    id: 'coldOpen',
    target: 'ui',
    order: 48,
    draw(ctx, eng) {
      if (state.coldOpenActive !== true || state.coldOpen == null) {
        lastNow = 0;
        return;
      }
      const now = readClock();
      let dt = 0;
      if (lastNow > 0 && Number.isFinite(now)) dt = Math.max(0, Math.min(0.1, now - lastNow));
      lastNow = now;
      const reduced = reducedMotion() === true;
      if (!reduced && dt > 0) ambient += dt;
      const t = reduced ? 1.3 : ambient;
      if (typeof tick === 'function') tick(dt, readHolding() === true);
      if (state.coldOpenActive !== true || state.coldOpen == null) return;

      const view = coldOpenView(state.coldOpen);
      const hud = beginHud(ctx, eng);
      const W = hud.w;
      const H = hud.h;
      if (W > 0 && H > 0) {
        const horizonY = Math.round(H * (W > H ? 0.52 : 0.56));
        const stageId = view.stage?.id ?? 'lamp';
        ctx.save();
        drawSky(ctx, W, H, horizonY, t);
        if (view.phase === 'outro' || stageId === 'lamp') {
          drawTreeline(ctx, W, H, horizonY, t, 0);
          drawPorchScene(ctx, W, H, horizonY, t, view, reduced);
          drawFogBands(ctx, W, H, horizonY, t);
        } else {
          const shift = stageId === 'road' ? view.progress * 90 : 90;
          drawTreeline(ctx, W, H, horizonY, t, shift);
          drawFallenTree(ctx, W, H, horizonY);
          drawRoad(ctx, W, H, horizonY, stageId === 'road' ? view.progress : 1, shift);
          drawCar(ctx, W, H, horizonY, t, reduced);
          drawFogBands(ctx, W, H, horizonY, t);
          if (stageId === 'watcher') drawWatcherStage(ctx, W, H, horizonY, t, view, reduced);
          const hand = drawFarmer(ctx, W, H, horizonY, t, view);
          drawLanternGlow(ctx, W, H, hand.lx, hand.ly, hand.s, t, reduced, stageId === 'watcher' ? view.progress * 0.5 : 0);
          if (stageId === 'watcher') drawLanternBeam(ctx, W, H, hand.lx, hand.ly, view, t, reduced);
        }
        // Vignette.
        const vig = ctx.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.3, W / 2, H * 0.5, Math.max(W, H) * 0.72);
        vig.addColorStop(0, 'rgba(4,6,8,0)');
        vig.addColorStop(1, 'rgba(4,6,8,0.58)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
        drawTextOverlay(ctx, W, H, view, view.stage, t);
        ctx.restore();
      }
      hud.restore();
    },
  };
}
