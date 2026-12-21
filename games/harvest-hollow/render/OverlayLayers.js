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
 * The title card, last draw layer so it sits over everything the farm and the HUD can produce.
 *
 * It is a card over the live farm rather than a separate screen: the engine is paused under the `'title'`
 * reason, so the world buffer holds the farmer at the spawn tile, the light pass paints the 6:00 am
 * morning, and the only thing on top is this. That is why it draws to `ui` — the buffer is native
 * resolution and `beginHud` puts it in CSS pixels, so the text is sharp at any world zoom the player
 * happens to have left the window at.
 *
 * @param {object} deps
 * @param {object} deps.world the `FarmWorld` — the date and the seed the card names
 * @param {import('../../../engine/GameSession.js').GameSession} deps.session the command bus — the
 *   `WorldDate` on its state carries the year the card names (Phase 14)
 * @param {object} deps.state the runtime state (`screen`)
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
function createTitleLayer({ world, session, state, uiScale = () => 1, isTouch = () => false }) {
  return {
    id: 'title',
    target: 'ui',
    order: 50,
    draw(ctx, eng) {
      if (state.screen !== 'title') return;
      const hud = beginHud(ctx, eng);
      // Milestone 7: the card lays out in the same text-scale unit space the HUD uses, then wraps
      // its legend and shrinks its wordmark to whatever width that space gives it. Before this the
      // card was authored at 470 px and a 390 px phone clipped both of its sides.
      const s = Math.max(1, typeof uiScale === 'function' ? Number(uiScale()) || 1 : 1);
      if (s !== 1) ctx.scale(s, s);
      const W = hud.w / s;
      const H = hud.h / s;
      const touch = typeof isTouch === 'function' && isTouch() === true;

      ctx.fillStyle = 'rgba(14,18,13,0.74)';
      ctx.fillRect(0, 0, W, H);

      const cardW = Math.max(220, Math.min(470, W - 24));
      const inner = cardW - 48;

      // Legend, per input mode. Keyboard lines are the four pairs the card has always carried;
      // touch lines name the strip's own controls instead of keys a thumb does not have.
      const progression = session.state?.progression ?? {};
      const cycle = echoCycle(progression);
      const won = progression.gameWon === true;
      const legend = touch
        ? [
            'left stick  move (push far to run)  ·  double-tap  dodge',
            'ACTION  talk/open/till/swing   ·   LAMP  light / oil',
            'MAP  road map  ·  II  pause  ·  strip  slots',
            'Pause: Field Guide · Field Notes · Photo Mode',
          ]
        : [
            'WASD / arrows  move      Shift  run      Q  dodge',
            'Space, E  tool/swing   C  craft   1-6  hotbar   B  forge',
            'Esc  pause   T  sleep   N  notes   L  guide   K  photo   F5/F6  save',
            'X  enter the mine   M  farm/mine   Tab  road map   Z  lantern-bash',
          ];
      // M16 (Q-194): a won run offers New Game+ from the title card; an echo cycle names itself
      // and the echoes the valley carries.
      if (won) {
        legend.unshift(touch
          ? 'New Game+: Pause → New Game+ · Echo Cycle'
          : 'N  New Game+ — begin again; the valley remembers this run');
      }
      if (cycle > 0) {
        legend.push(`Echo Cycle ${cycle} · Beacon #1 burns · ${echoWailerCount(cycle)} Wailers · thicker fog nights`);
      }

      const mono = '"Cascadia Mono", Consolas, monospace';
      ctx.font = `12px ui-monospace, ${mono}`;
      const lines = [];
      for (const entry of legend) {
        let rest = entry;
        while (rest.length > 0) {
          if (ctx.measureText(rest).width <= inner) {
            lines.push(rest);
            break;
          }
          let cut = rest.length;
          while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > inner) cut -= 1;
          // Prefer a double-space break near the cut so wrapped lines keep the key/action pairing.
          const at = rest.lastIndexOf('  ', cut);
          const take = at > 6 ? at : cut;
          lines.push(rest.slice(0, take).replace(/\s+$/, ''));
          rest = rest.slice(take).replace(/^\s+/, '');
        }
      }
      // Baselines below are fixed (wordmark 60, divider 100, date 126, CTA 152, legend 178 + i*17), so
      // the card grows with the wrapped legend and never taller than the viewport allows. Trailing
      // lines that would fall outside a clamped card are dropped (Gate-2 nit: a short landscape phone
      // must not paint legend rows past the card's bottom edge).
      const desiredH = 192 + Math.max(0, lines.length - 1) * 17;
      const cardH = Math.max(150, Math.min(H - 24, desiredH));
      const maxLines = Math.max(0, Math.floor((cardH - 178) / 17) + 1);
      const shown = lines.slice(0, maxLines);
      const x = Math.round((W - cardW) / 2);
      const y = Math.round((H - cardH) / 2);
      const cx = W / 2;
      panel(ctx, x, y, cardW, cardH, 0.9);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';

      // The wordmark shrinks by whole steps until it fits the card it now lives in.
      let titleSize = 42;
      ctx.font = `bold ${titleSize}px ui-monospace, ${mono}`;
      while (titleSize > 18 && ctx.measureText('HARVEST HOLLOW').width > inner) {
        titleSize -= 2;
        ctx.font = `bold ${titleSize}px ui-monospace, ${mono}`;
      }
      // The same trick the menu's own text uses: a dark copy one pixel down and right, so the letters read
      // against the panel without needing a stroke.
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText('HARVEST HOLLOW', cx + 2, y + 62);
      ctx.fillStyle = '#f4ead8';
      ctx.fillText('HARVEST HOLLOW', cx, y + 60);

      ctx.font = `13px ui-monospace, ${mono}`;
      ctx.fillStyle = '#9c8f7d';
      const subtitle = 'tend the valley by day · survive it by night';
      // Ellipsize rather than clip: a phone width cannot carry the whole subtitle at 13 px.
      let sub = subtitle;
      if (ctx.measureText(sub).width > inner) {
        while (sub.length > 4 && ctx.measureText(`${sub}…`).width > inner) sub = sub.slice(0, -1);
        sub = `${sub}…`;
      }
      ctx.fillText(sub, cx, y + 82);

      ctx.strokeStyle = 'rgba(240,230,214,0.22)';
      ctx.beginPath();
      ctx.moveTo(x + 28, Math.round(y + 100) + 0.5);
      ctx.lineTo(x + cardW - 28, Math.round(y + 100) + 0.5);
      ctx.stroke();

      // The date and the seed: the farm is already generated behind the card, deterministically from this
      // seed, so naming it here is the honest version of "new game". The ported `WorldDate`
      // (WorldDate.cs L20) carries the year across the 28-day seasons, so the card names the full date
      // the source's HUD does ("Spring 1, Year 1"), read off `session.state.date`.
      ctx.font = `bold 15px ui-monospace, ${mono}`;
      ctx.fillStyle = '#f0e6d6';
      const dateLine = `${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}, Year ${session.state.date?.year ?? 1} · ${formatClock(world.clock)} · seed ${world.seed}`
        + (cycle > 0 ? ` · Echo Cycle ${cycle}` : '');
      let dateText = dateLine;
      if (ctx.measureText(dateText).width > inner) {
        while (dateText.length > 8 && ctx.measureText(`${dateText}…`).width > inner) dateText = dateText.slice(0, -1);
        dateText = `${dateText}…`;
      }
      ctx.fillText(dateText, cx, y + 126);

      ctx.font = `15px ui-monospace, ${mono}`;
      ctx.fillStyle = '#e8dcc4';
      const cta = touch ? 'TAP TO BEGIN' : 'SPACE, ENTER or E — or click — to begin · C to continue';
      let ctaText = cta;
      if (ctx.measureText(ctaText).width > inner) {
        while (ctaText.length > 6 && ctx.measureText(`${ctaText}…`).width > inner) ctaText = ctaText.slice(0, -1);
        ctaText = `${ctaText}…`;
      }
      ctx.fillText(ctaText, cx, y + 152);

      ctx.font = `12px ui-monospace, ${mono}`;
      ctx.fillStyle = '#a2988a';
      shown.forEach((line, i) => ctx.fillText(line, cx, y + 178 + i * 17));

      ctx.textAlign = 'left';
      hud.restore();
    },
  };
}

export { createOverlayLayer, createTitleLayer };