/**
 * OverlayLayers.js — the two full-screen draw layers that sit over the scene: the sleep wipe +
 * paused card, and the title card.
 *
 * Extracted verbatim from the old `registerGame` closure (main.js L3027-3155) into factories:
 * both read the runtime state through an injected dependency instead of closing over it.
 *
 * Title-card hotkey fixes (Step 5): the sleep line read `Enter  sleep, next day`, but the hotkey is
 * `KeyT` -> `beginSleep` (`HOTKEY_CODES.Sleep`), so it now reads `T  sleep, next day`, and a fourth
 * line names the two mine keys — `X` (interact at the entrance tile) and `M` (toggle Farm/Mine).
 *
 * @module render/OverlayLayers
 */
import { beginHud, panel } from '../../../engine/ui/hudHelpers.js';
import { clamp01 } from '../../../engine/math.js';
import { cap, formatClock, SEASON_DISPLAY } from '../constants.js';
import { echoCycle, echoWailerCount } from '../../../js/progression/valleyRemembers.js';

/**
 * Sleep wipe + the paused card. Both draw to the UI buffer so they sit above the light pass.
 *
 * @param {object} deps
 * @param {object} deps.state the runtime state (`screen`, `fade`)
 * @param {() => boolean} [deps.isOverlayOpen] Milestone 6: whether a DOM overlay (the touch
 *   pause menu, a dialogue, a shop counter, the save menu, a prompt, the epilogue) is open.
 *   Every DOM overlay pauses the engine too, so without this the canvas PAUSED card draws
 *   behind them and peeks out around their edges. Omitted (headless): the old behavior stands.
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
function createOverlayLayer({ state, isOverlayOpen }) {
  return {
    id: 'overlay',
    target: 'ui',
    order: 40,
    draw(ctx, eng) {
      const view = eng.view;
      // Same fixed-size space as the HUD, so the pause card and the wipe cover the window without
      // growing or shrinking with the world zoom.
      const hud = beginHud(ctx, eng);

      if (state.fade > 0.001) {
        ctx.fillStyle = `rgba(0,0,0,${clamp01(state.fade)})`;
        ctx.fillRect(0, 0, hud.w, hud.h);
      }

      // Milestone 6 (Gate-1 Q3): the DOM card IS the pause UI when a DOM overlay is up —
      // the canvas card would draw behind it and peek out around its edges (the Mine
      // prompt's 260px card is narrower than this panel's 300px). Headless: nothing is
      // open, and the card draws as before.
      if (!eng.paused || state.screen === 'title' || isOverlayOpen?.() === true) {
        // The title card holds the engine paused under its own reason, so `paused` alone is not enough to
        // mean "the player asked for the pause menu" — and the loading screen this project boots on is
        // exactly that pause state with a card of its own already covering the window.
        hud.restore();
        return;
      }
      // Phase 14: the card grew a line (the blacksmith + debug boxes) and with it the panel:
      // six 17 px lines put the last baseline at centre + 73, so the panel spans centre - 76 .. + 76.
      panel(ctx, hud.w / 2 - 150, hud.h / 2 - 76, 300, 152, 0.86);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f0e6d6';
      ctx.font = 'bold 20px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText('PAUSED', hud.w / 2, hud.h / 2 - 40);
      ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#b7ab9a';
      const lines = [
        'Esc  resume        R  replant the farm',
        'F3  perf overlay   0  reset zoom   - =  zoom in/out',
        'F2  mine inspector (session + MineShaft state)',
        // Phase 14: the two new keys — the blacksmith's counter and the debug boxes that moved
        // off `KeyB` onto `F4`.
        'B  blacksmith (upgrades + smelting)  F4  boxes',
        // The two numbers that describe a field-of-view zoom: how far the world is from its default
        // framing, and how much of it therefore fits in the window.
        `zoom x${(view.scale / (view.fitScale || 1)).toFixed(2)}  view ${view.logicalWidth}x${view.logicalHeight}  canvas ${Math.round(view.cssWidth)}x${Math.round(view.cssHeight)}`,
        `ticks ${eng.ticks}  ${eng.fps.toFixed(0)} fps`,
      ];
      lines.forEach((line, index) => ctx.fillText(line, hud.w / 2, hud.h / 2 - 12 + index * 17));
      ctx.textAlign = 'left';
      hud.restore();
    },
  };
}

/**
 * Pure layout for the live title menu (M17, Q-195). Works in the title layer's scaled CSS-pixel
 * space (width/height after uiScale); the shell hit-tests pointer presses with the same helper.
 * Short landscape screens use one horizontal row of buttons; tall/portrait screens stack them.
 *
 * @param {object} input
 * @param {number} input.width scaled width
 * @param {number} input.height scaled height
 * @param {boolean} [input.touch=false]
 * @param {boolean} [input.won=false] show the New Game+ button
 * @param {boolean} [input.hasSave=false] style Continue as live
 * @returns {{
 *   W: number, H: number, short: boolean, compact: boolean, titleSize: number,
 *   wordmarkY: number, subtitleY: number, dateY: number,
 *   buttons: Array<{ id: 'play'|'continue'|'ngplus', label: string, x: number, y: number, w: number, h: number, primary: boolean, enabled: boolean }>,
 *   ctaY: number, legendTop: number, legendMaxH: number
 * }}
 */
export function titleMenuLayout({ width = 430, height = 932, touch = false, won = false, hasSave = false } = {}) {
  const W = Math.max(1, Number(width) || 1);
  const H = Math.max(1, Number(height) || 1);
  const short = H < 560;
  const compact = W < 520;
  let titleSize = short ? 30 : Math.round(Math.min(W * 0.115, H * 0.105));
  titleSize = Math.max(28, Math.min(62, titleSize));
  const wordmarkY = short ? Math.round(H * 0.17) : Math.round(H * 0.19);
  const subtitleY = wordmarkY + (short ? 22 : 30);
  const dateY = subtitleY + (short ? 22 : 26);
  const ids = won ? ['play', 'continue', 'ngplus'] : ['play', 'continue'];
  const labels = { play: 'PLAY', continue: 'CONTINUE', ngplus: 'NEW GAME+' };
  const gap = short ? 8 : 10;
  const buttons = [];
  if (short) {
    const bw = Math.min(190, Math.floor((W - 48 - gap * (ids.length - 1)) / ids.length));
    const total = ids.length * bw + (ids.length - 1) * gap;
    const x0 = Math.round((W - total) / 2);
    const y0 = Math.min(H - 150, dateY + 14);
    ids.forEach((id, i) => {
      buttons.push({
        id, label: labels[id], x: x0 + i * (bw + gap), y: y0, w: bw, h: 44,
        primary: id === 'play', enabled: id !== 'continue' || hasSave === true,
      });
    });
  } else {
    const bw = Math.min(300, Math.max(160, W - 48));
    const bh = compact ? 46 : 48;
    const y0 = Math.round(Math.max(dateY + 26, H * 0.38));
    ids.forEach((id, i) => {
      buttons.push({
        id, label: labels[id], x: Math.round((W - bw) / 2), y: y0 + i * (bh + gap), w: bw, h: bh,
        primary: id === 'play', enabled: id !== 'continue' || hasSave === true,
      });
    });
  }
  const last = buttons[buttons.length - 1];
  const buttonsBottom = last != null ? last.y + last.h : dateY;
  const ctaY = buttonsBottom + (short ? 18 : 22);
  // Clear the CTA glyph box with a comfortable margin before the legend panel starts.
  const legendTop = ctaY + 22;
  const legendMaxH = Math.max(0, H - legendTop - 12);
  return {
    W, H, short, compact, titleSize, wordmarkY, subtitleY, dateY, buttons, ctaY, legendTop, legendMaxH,
  };
}

/**
 * Which title button (if any) contains a point in the layout's scaled CSS-pixel space.
 * @param {ReturnType<typeof titleMenuLayout>} layout
 * @param {number} x @param {number} y
 * @returns {'play'|'continue'|'ngplus'|null}
 */
export function titleMenuHit(layout, x, y) {
  if (layout == null || !Array.isArray(layout.buttons)) return null;
  for (const b of layout.buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
  }
  ctx.closePath();
}

function drawTitleButton(ctx, b, mono, { touch, hasSave }) {
  const dim = b.id === 'continue' && hasSave !== true;
  const r = 8;
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  roundedRectPath(ctx, b.x + 1, b.y + 3, b.w, b.h, r);
  ctx.fill();
  if (b.primary === true) {
    const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    g.addColorStop(0, '#f6c877');
    g.addColorStop(1, '#d9973f');
    ctx.fillStyle = g;
    roundedRectPath(ctx, b.x, b.y, b.w, b.h, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,238,196,0.85)';
    ctx.lineWidth = 1;
    roundedRectPath(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, r);
    ctx.stroke();
    ctx.fillStyle = '#20180c';
    ctx.font = `bold ${b.h >= 48 ? 16 : 15}px ui-monospace, ${mono}`;
  } else {
    ctx.fillStyle = dim ? 'rgba(12,16,12,0.56)' : 'rgba(12,16,12,0.78)';
    roundedRectPath(ctx, b.x, b.y, b.w, b.h, r);
    ctx.fill();
    ctx.strokeStyle = dim ? 'rgba(240,230,214,0.2)' : 'rgba(240,230,214,0.42)';
    ctx.lineWidth = 1;
    roundedRectPath(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, r);
    ctx.stroke();
    ctx.fillStyle = dim ? 'rgba(232,220,196,0.55)' : '#f0e6d6';
    ctx.font = 'bold 14px ui-monospace, "Cascadia Mono", Consolas, monospace';
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  if (touch !== true) {
    const hint = b.id === 'play' ? 'SPACE' : b.id === 'continue' ? 'C' : 'N';
    ctx.font = '10px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = b.primary === true ? 'rgba(32,24,12,0.65)' : 'rgba(240,230,214,0.45)';
    ctx.fillText(hint, b.x + b.w - 12, b.y + b.h / 2 + 1);
    ctx.textAlign = 'center';
  }
  ctx.textBaseline = 'alphabetic';
}

/**
 * The title card, last draw layer so it sits over the live dusk backdrop (TitleBackdropLayer, 46).
 *
 * M17 (Q-195): the static dark panel is gone. The card is now typography + a clean button menu
 * over the animated Homestead: the wordmark, subtitle and date sit over a soft scrim; PLAY /
 * CONTINUE (and NEW GAME+ once won) are drawn as real buttons (the shell hit-tests them with
 * `titleMenuHit` over the same layout); the wrapped control legend lives in a slim translucent
 * panel below. Headless/legacy callers keep working: the canvas draws every control hint
 * ("...to begin...", "C to continue", the legend) and keyboard shortcuts are unchanged.
 *
 * @param {object} deps
 * @param {object} deps.world the `FarmWorld` — date + seed the card names
 * @param {import('../../../engine/GameSession.js').GameSession} deps.session the command bus — carries
 *   the `WorldDate` the card names and the progression bag (cycle / win legend)
 * @param {object} deps.state the runtime state (`screen`)
 * @param {() => number} [deps.uiScale] the text-size setting
 * @param {() => boolean} [deps.isTouch]
 * @param {() => boolean} [deps.hasSave] whether the auto-save slot exists (styles Continue)
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
function createTitleLayer({ world, session, state, uiScale = () => 1, isTouch = () => false, hasSave = () => false }) {
  return {
    id: 'title',
    target: 'ui',
    order: 50,
    draw(ctx, eng) {
      if (state.screen !== 'title') return;
      const hud = beginHud(ctx, eng);
      // Milestone 7: the card lays out in the same text-scale unit space the HUD uses. Before
      // this the card was authored at 470 px and a 390 px phone clipped both of its sides.
      const s = Math.max(1, typeof uiScale === 'function' ? Number(uiScale()) || 1 : 1);
      if (s !== 1) ctx.scale(s, s);
      const W = hud.w / s;
      const H = hud.h / s;
      if (!(W > 0 && H > 0)) {
        hud.restore();
        return;
      }
      const touch = typeof isTouch === 'function' && isTouch() === true;
      const progression = session.state?.progression ?? {};
      const cycle = echoCycle(progression);
      const won = progression.gameWon === true;
      const saveExists = typeof hasSave === 'function' && hasSave() === true;
      const layout = titleMenuLayout({ width: W, height: H, touch, won, hasSave: saveExists });
      const mono = '"Cascadia Mono", Consolas, monospace';

      // Readability scrims over the live dusk backdrop (top for the wordmark, bottom for the menu).
      const topGrad = ctx.createLinearGradient(0, 0, 0, H * 0.44);
      topGrad.addColorStop(0, 'rgba(6,9,14,0.72)');
      topGrad.addColorStop(1, 'rgba(6,9,14,0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, W, H * 0.44);
      const botGrad = ctx.createLinearGradient(0, H * 0.46, 0, H);
      botGrad.addColorStop(0, 'rgba(4,6,8,0)');
      botGrad.addColorStop(1, 'rgba(4,6,8,0.8)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, H * 0.46, W, H * 0.54);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const cx = W / 2;

      // Wordmark shrinks by whole steps until it fits the card it lives in.
      let titleSize = layout.titleSize;
      const maxWordW = Math.min(W - 32, 760);
      ctx.font = `bold ${titleSize}px ui-monospace, ${mono}`;
      while (titleSize > 18 && ctx.measureText('HARVEST HOLLOW').width > maxWordW) {
        titleSize -= 2;
        ctx.font = `bold ${titleSize}px ui-monospace, ${mono}`;
      }
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText('HARVEST HOLLOW', cx + 2, layout.wordmarkY + 2);
      ctx.fillStyle = '#f7edd9';
      ctx.fillText('HARVEST HOLLOW', cx, layout.wordmarkY);

      ctx.font = `13px ui-monospace, ${mono}`;
      ctx.fillStyle = '#dccfb4';
      const subtitle = 'tend the valley by day · survive it by night';
      let sub = subtitle;
      if (ctx.measureText(sub).width > W - 36) {
        while (sub.length > 4 && ctx.measureText(`${sub}…`).width > W - 36) sub = sub.slice(0, -1);
        sub = `${sub}…`;
      }
      ctx.fillText(sub, cx, layout.subtitleY);

      // Small gold divider, the date line, and the echo-cycle tag.
      ctx.fillStyle = 'rgba(232,180,90,0.7)';
      ctx.fillRect(Math.round(cx - 24), Math.round(layout.dateY - 15), 48, 2);
      ctx.font = `bold 13px ui-monospace, ${mono}`;
      ctx.fillStyle = '#f0e6d6';
      const dateLine = `${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}, Year ${session.state.date?.year ?? 1} · ${formatClock(world.clock)} · seed ${world.seed}`
        + (cycle > 0 ? ` · Echo Cycle ${cycle}` : '');
      let dateText = dateLine;
      if (ctx.measureText(dateText).width > W - 32) {
        while (dateText.length > 8 && ctx.measureText(`${dateText}…`).width > W - 32) dateText = dateText.slice(0, -1);
        dateText = `${dateText}…`;
      }
      ctx.fillText(dateText, cx, layout.dateY);

      // Buttons (PLAY / CONTINUE / NEW GAME+ when won).
      for (const button of layout.buttons) {
        drawTitleButton(ctx, button, mono, { touch, hasSave: saveExists });
      }

      // Start hint line (keeps the "to begin" copy the title-card tests pin). A title notice
      // (e.g. Continue with no save) replaces it in warm warning colour until the next action.
      ctx.textAlign = 'center';
      ctx.font = `13px ui-monospace, ${mono}`;
      const notice = typeof state.titleNotice === 'string' ? state.titleNotice : '';
      ctx.fillStyle = notice.length > 0 ? '#ffb38a' : '#e6dbc6';
      const cta = notice.length > 0
        ? notice
        : (touch ? 'TAP TO BEGIN' : 'SPACE, ENTER or E — or click — to begin · C to continue');
      let ctaText = cta;
      if (ctx.measureText(ctaText).width > W - 32) {
        while (ctaText.length > 6 && ctx.measureText(`${ctaText}…`).width > W - 32) ctaText = ctaText.slice(0, -1);
        ctaText = `${ctaText}…`;
      }
      ctx.fillText(ctaText, cx, layout.ctaY);

      // Legend, per input mode. Keyboard lines are the four pairs the card has always carried;
      // touch lines name the strip's own controls instead of keys a thumb does not have.
      const legend = touch
        ? [
            'left stick  move (push far to run)  ·  double-tap  dodge',
            'ACTION  talk/open/till/swing   ·   LAMP  light / oil',
            'MAP  road map  ·  II  pause  ·  strip  slots',
            'Pause: Field Guide · Notes · Photo Mode · Lantern Sight',
          ]
        : [
            'WASD / arrows  move      Shift  run      Q  dodge',
            'Space, E  tool/swing   C  craft   1-6  hotbar   B  forge',
            'Esc  pause   T  sleep   N  notes   L  guide   K  photo   F5/F6  save',
            'X  enter the mine   M  farm/mine   Tab  road map   Z  lantern-bash',
            'I  lantern sight   J  ember brazier   U  reflector post   G  torch   H  ward',
          ];
      if (won) {
        legend.unshift(touch
          ? 'New Game+: Pause → New Game+ · Echo Cycle'
          : 'N  New Game+ — begin again; the valley remembers this run');
      }
      if (cycle > 0) {
        legend.push(`Echo Cycle ${cycle} · Beacon #1 burns · ${echoWailerCount(cycle)} Wailers · thicker fog nights`);
      }

      if (layout.legendMaxH >= 24) {
        const legendBoxW = Math.min(W - 24, 620);
        const legendX = Math.round((W - legendBoxW) / 2);
        const innerLegend = legendBoxW - 28;
        ctx.font = `12px ui-monospace, ${mono}`;
        const lines = [];
        for (const entry of legend) {
          let rest = entry;
          while (rest.length > 0) {
            if (ctx.measureText(rest).width <= innerLegend) {
              lines.push(rest);
              break;
            }
            let cut = rest.length;
            while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > innerLegend) cut -= 1;
            // Prefer a double-space break near the cut so wrapped lines keep the key/action pairing.
            const at = rest.lastIndexOf('  ', cut);
            const take = at > 6 ? at : cut;
            lines.push(rest.slice(0, take).replace(/\s+$/, ''));
            rest = rest.slice(take).replace(/^\s+/, '');
          }
        }
        const maxLines = Math.max(0, Math.floor((layout.legendMaxH - 14) / 16));
        const shown = lines.slice(0, maxLines);
        if (shown.length > 0) {
          const boxH = 12 + shown.length * 16;
          const legendY = Math.min(layout.legendTop, H - boxH - 8);
          panel(ctx, legendX, legendY, legendBoxW, boxH, 0.66);
          ctx.font = `12px ui-monospace, ${mono}`;
          ctx.fillStyle = '#d6cab6';
          ctx.textAlign = 'center';
          shown.forEach((line, i) => ctx.fillText(line, cx, legendY + 19 + i * 16));
        }
      }

      ctx.textAlign = 'left';
      hud.restore();
    },
  };
}

export { createOverlayLayer, createTitleLayer };
