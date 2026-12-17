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
function createTitleLayer({ world, session, state }) {
  return {
    id: 'title',
    target: 'ui',
    order: 50,
    draw(ctx, eng) {
      if (state.screen !== 'title') return;
      const hud = beginHud(ctx, eng);

      ctx.fillStyle = 'rgba(14,18,13,0.74)';
      ctx.fillRect(0, 0, hud.w, hud.h);

      const w = Math.min(470, hud.w - 24);
      const h = Math.min(238, hud.h - 24);
      const x = (hud.w - w) / 2;
      const y = (hud.h - h) / 2;
      const cx = hud.w / 2;
      panel(ctx, x, y, w, h, 0.9);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.font = 'bold 42px ui-monospace, "Cascadia Mono", Consolas, monospace';
      // The same trick the menu's own text uses: a dark copy one pixel down and right, so the letters read
      // against the panel without needing a stroke.
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText('HARVEST HOLLOW', cx + 2, y + 64);
      ctx.fillStyle = '#f4ead8';
      ctx.fillText('HARVEST HOLLOW', cx, y + 62);

      ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#9c8f7d';
      ctx.fillText('a Stardew Valley port · Canvas 2D, no dependencies', cx, y + 86);

      ctx.strokeStyle = 'rgba(240,230,214,0.22)';
      ctx.beginPath();
      ctx.moveTo(x + 28, Math.round(y + 104) + 0.5);
      ctx.lineTo(x + w - 28, Math.round(y + 104) + 0.5);
      ctx.stroke();

      // The date and the seed: the farm is already generated behind the card, deterministically from this
      // seed, so naming it here is the honest version of "new game". Phase 14 gave the port a `year` —
      // the ported `WorldDate` (WorldDate.cs L20), which the `ADVANCE_DAY` rollover carries across the
      // 28-day seasons — so the card now names the full date the way the source's HUD does
      // ("Spring 1, Year 1"), read off `session.state.date`.
      ctx.font = 'bold 15px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#f0e6d6';
      ctx.fillText(
        `${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}, Year ${session.state.date?.year ?? 1} · ${formatClock(world.clock)} · seed ${world.seed}`,
        cx,
        y + 128,
      );

      ctx.font = '15px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#e8dcc4';
      ctx.fillText('SPACE, ENTER or E — or click — to begin · C to continue', cx, y + 160);

      ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#a2988a';
      // Four short pairs rather than long lines: the panel is 470 CSS px and 12 px monospace is
      // ~7.2 px a character, so anything past ~60 characters walks through the frame. Step 5 fixes the
      // sleep hotkey (it was listed under Enter; the binding is `KeyT`) and names the mine keys.
      // Phase 14 folds the two new keys in — the blacksmith's counter (`B`) and the debug boxes
      // (`F4`) — into the second and third lines, keeping the four-line shape inside the 238 px card.
      const lines = [
        'WASD / arrows  move      Shift  run',
        'Space, E  tool   C  craft   1-6  hotbar   B  forge',
        'Esc  pause   T  sleep   F5/F6  save & load   F4  boxes',
        'X  enter the mine        M  farm/mine toggle',
      ];
      // Four lines inside the 238 px card: the last baseline at y + 233 keeps the text off the bottom edge.
      lines.forEach((line, i) => ctx.fillText(line, cx, y + 182 + i * 17));

      ctx.textAlign = 'left';
      hud.restore();
    },
  };
}

export { createOverlayLayer, createTitleLayer };