/**
 * HudLayer.js — the day/time/energy panel, the toast, and the hint line.
 *
 * Extracted verbatim from the old `registerGame` closure (main.js L2896-3025) into a factory:
 * the draw layer reads the world, the farmer, the session and the runtime state through injected
 * dependencies instead of closing over them, so the orchestrator (`game.js`) owns the wiring and
 * this module owns only the pixels.
 *
 * Step 5 addition: the panel is mine-aware. When the session's active location is not the farm,
 * the shipping-bin readout (a farm-only thing — the bin lives on the farm and only sells there)
 * becomes the mine's depth readout, so the panel never names a bin the player cannot reach.
 *
 * @module render/HudLayer
 */
import { beginHud, panel, drawBar } from '../../../engine/ui/hudHelpers.js';
import { clamp01 } from '../../../engine/math.js';
import { TOOLS, COLORS, formatClock, cap } from '../constants.js';
import { FACING_NAME } from '../world/Player.js';
import { tileName } from './painters.js';

/**
 * Builds the HUD draw layer.
 *
 * @param {object} deps
 * @param {object} deps.world the `FarmWorld` — the persistent home base whose day, clock, coins and
 *   shared shipping bin the panel reads even while the farmer stands elsewhere
 * @param {object} deps.player the `Player` (a `Farmer`) — stamina, water, tool, carried items, message
 * @param {object} deps.session the `GameSession` — `activeLocationKey` selects the mine-aware panel arm
 * @param {object} deps.state the runtime state (`screen`, `toast`, `toastLife`, `hover`)
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
function createHudLayer({ world, player, session, state }) {
  return {
    id: 'hud',
    target: 'ui',
    order: 30,
    /**
     * Not `pushUIMode()`: that multiplies in `view.uiScale`, which follows the world zoom, so the panel
     * would inflate and deflate with every press of `-` / `=`. `beginHud` pins the surface to CSS
     * pixels instead — the `ui` buffer is a native one (`resolution: 'native'` in the engine options),
     * so the HUD is laid out and rasterised in a space whose size does not depend on the zoom at all.
     * For menus that *should* scale, `pushUIMode()` on that same buffer is the sharp version: a
     * `view.uiWidth / uiScale` space drawn once at the display's real resolution.
     */
    draw(ctx, eng) {
      const hud = beginHud(ctx, eng);
      // The day/time/energy panel belongs to the day, and the day has not started yet: the title card holds
      // the engine paused at Spring 1, 6:00 am, and a HUD over the card is a HUD over a title screen.
      if (state.screen === 'title') {
        hud.restore();
        return;
      }
      // The engine's own overlay is drawn in the same CSS-pixel space at (8,8), one 14 px line tall.
      const offset = eng.showFps ? 22 : 0;

      // Phase 14: the panel grew one row — the calendar/weather line at y=126 (118 -> 142 tall).
      panel(ctx, 12, 12 + offset, 232, 142);
      ctx.fillStyle = '#f0e6d6';
      ctx.font = 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textBaseline = 'top';
      // Phase 14: the source's own date format — `Game1.Date` reads "Spring 1, Year 1" on its HUD;
      // the demo panel carries the season and day here, the year on the calendar row below.
      ctx.fillText(`${cap(world.season)} ${world.day}`, 22, 20 + offset);
      ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = '#cbbfae';
      ctx.fillText(formatClock(world.clock), 92, 20 + offset);
      ctx.fillStyle = '#e8c56a';
      ctx.fillText(`${world.coins}g`, 186, 20 + offset);

      // Energy + water, both read straight off the ported fields. `stamina` is `Farmer.stamina` (L532) over
      // `Farmer.maxStamina` (L599, 270), so the number on screen is the number a swing spends — a charged hoe
      // costs `2 * power - farmingLevel * 0.1` of it (Hoe.cs L56-59). The tank is `WateringCan.waterLeft`
      // (WateringCan.cs L23) over that can's `waterCanMax` (L21): 40 on a stone can, 100 on an iridium one.
      //
      // `stamina` is allowed to read negative — a swing is paid for *after* it is committed, so the last one
      // of the day routinely lands below zero, which is why the source gates an action on `Stamina > 0`
      // (Game1.cs L11063) rather than on having enough for the cost. Only the bar and its number are clamped.
      const can = player.wateringCan;
      const shown = Math.max(0, player.stamina);
      drawBar(ctx, 22, 40 + offset, 128, 7, shown / player.maxStamina, '#7fc44f');
      drawBar(ctx, 22, 54 + offset, 128, 7, can.waterLeft / can.waterCanMax, '#6fb7d8');
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`${Math.round(shown)}/${player.maxStamina}`, 156, 39 + offset);
      ctx.fillText(`${can.waterLeft}/${can.waterCanMax}`, 156, 53 + offset);

      // Phase 13: health, straight off `Farmer.health` / `Farmer.maxHealth` (Farmer.js L542-545). A
      // monster's hit lands through `Farmer.takeDamage` (Farmer.js L2300: `Math.max(0, health - damage)`)
      // and the number never walks back on its own — recovery is food and sleep, neither ported — so
      // the bar is honest damage bookkeeping, not a regen meter.
      drawBar(ctx, 22, 68 + offset, 128, 7, clamp01(player.health / player.maxHealth), COLORS.healthBar);
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`${Math.round(player.health)}/${player.maxHealth}`, 156, 67 + offset);

      // Tool chip, and the charge the hand is holding.
      const tool = TOOLS[player.tool];
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(22, 84 + offset, 152, 20);
      ctx.fillStyle = tool.color;
      ctx.fillRect(24, 86 + offset, 16, 16);
      ctx.fillStyle = '#efe6d8';
      ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(tool.name, 46, 89 + offset);

      // Five notches: `toolPower` can never pass five (`Farmer.toolPowerIncrease` stops there), and only the
      // first `upgradeLevel` of them are ever reachable, because the charge accumulator advances while
      // `upgradeLevel + reachingBonus > toolPower` (Game1.cs L13014). A stone tool has zero reachable
      // notches, so holding the key on one fills nothing at all — the dim row on the left is the whole reason
      // the first upgrade at Clint's is the one that changes how the farm plays.
      const power = player.toolPower;
      const reachCap = player.currentTool?.upgradeLevel ?? 0; // not the `cap` season-name helper — different name, same scope
      ctx.fillStyle = '#7d7367';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText('charge', 186, 77 + offset);
      for (let notch = 0; notch < 5; notch++) {
        const x = 186 + notch * 10;
        if (notch < power) ctx.fillStyle = '#ffd98a';
        else if (notch < reachCap) ctx.fillStyle = 'rgba(255,255,255,0.22)';
        else ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(x, 92 + offset, 7, 7);
      }

      // Carried items, read straight off the ported inventory: the farmer's slot list (`Farmer.Items`,
      // Farmer.cs L1646-1647). The carried count is the number of non-empty slots; the parenthetical names
      // whatever is in hand (`activeItem`, Farmer.cs L1652-1670) — the same item a click on the bin would
      // ship (ShippingBin.cs L184).
      const carried = player.items.countItemStacks();
      const active = player.activeItem;
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(
        `carrying ${carried}${active ? ` · ${active.stack}x ${active.name}` : ''}`,
        22,
        108 + offset,
      );
      // Step 5: mine-aware panel. The shipping bin is a farm-only thing — it lives on the farm and the
      // overnight sale runs there — so away from the farm the right-hand cell names the mine instead:
      // how deep the session has reached (`deepestMineLevel`, MineShaft.cs L3431), the one number the
      // mine's own commands and the elevator prompt read.
      if (session.activeLocationKey !== 'Farm') {
        ctx.textAlign = 'right';
        ctx.fillText(`mine · deepest ${session.state.deepestMineLevel ?? 0}`, 232, 108 + offset);
        ctx.textAlign = 'left';
      } else {
        const binCount = world.sharedShippingBin.countItemStacks();
        ctx.textAlign = 'right';
        ctx.fillText(`bin ${binCount}`, 232, 108 + offset);
        ctx.textAlign = 'left';
      }

      // Phase 14: the calendar/weather row. The year is `WorldDate.year` (WorldDate.cs L20, the
      // field the `ADVANCE_DAY` rollover's `totalDays++` carries across seasons); the weather word
      // reads the same flags the rollover raises (step 5 of `ADVANCE_DAY`) — the source's HUD
      // carries a weather icon sprite, and the demo answers the same question with a word.
      // Lightning outranks rain, rain outranks snow, sun otherwise — the precedence the ported
      // `LocationWeather.copyFrom` fallback chain answers with (LocationWeather.cs L191-213).
      const date = session.state.date;
      const weatherWord = session.state.isLightning
        ? 'storm'
        : session.state.isRaining || session.state.isGreenRain
          ? 'rain'
          : session.state.isSnowing
            ? 'snow'
            : 'clear';
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`Year ${date?.year ?? 1}`, 22, 126 + offset);
      ctx.textAlign = 'right';
      ctx.fillText(weatherWord, 232, 126 + offset);
      ctx.textAlign = 'left';

      // Toast, bottom-centre.
      if (state.toastLife > 0 && state.toast) {
        const alpha = clamp01(state.toastLife / 0.6);
        ctx.globalAlpha = alpha;
        ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
        const w = Math.max(160, ctx.measureText(state.toast).width + 28);
        panel(ctx, (hud.w - w) / 2, hud.h - 64, w, 28, 0.6);
        ctx.fillStyle = '#f4ecdd';
        ctx.textAlign = 'center';
        ctx.fillText(state.toast, hud.w / 2, hud.h - 57);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }

      // Hint line.
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillStyle = player.flash > 0 ? '#ff7a6b' : '#8d8375';
      ctx.fillText(player.message, 14, hud.h - 22);

      const hover = state.hover.valid
        ? `tile ${state.hover.tx},${state.hover.ty}  ${tileName(world, state.hover.tx, state.hover.ty)}`
        : `${player.running ? 'run' : 'walk'} x${player.speed}  facing ${FACING_NAME[player.facingDirection]}  tile ${player.tilePoint.x},${player.tilePoint.y}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8d8375';
      ctx.fillText(hover, hud.w - 14, hud.h - 22);
      ctx.textAlign = 'left';
      hud.restore();
    },
  };
}

export { createHudLayer };