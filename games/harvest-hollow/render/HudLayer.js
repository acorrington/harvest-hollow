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
 * Milestone 3 additions (all in the `ui` buffer, CSS-pixel space, fitted around the existing
 * 232x160 panel + bottom rows):
 *
 *   - **hotbar row** — bottom-centre: the 8 hotbar slots (`items.items[0..7]`), the selected slot
 *     (`player.currentToolIndex`) outlined, its name printed above. The wheel/Digit keys cycle.
 *   - **pinned objective** — under the panel's top-left corner: the errand the notice board pins
 *     (`pinnedObjective(session.state.errands)`), or nothing when unpinned.
 *   - **beacon tracker** — under the panel's top-right corner: the seeded beacon count and whether
 *     the farmer stands near one, from the injected `beaconTracker` dep.
 *   - **`[E]` prompt** — above the hotbar: whatever the shell's per-tick scan says is reachable
 *     (`state.promptText`), e.g. "[E] Talk to Gideon".
 *   - **vignette** — a screen-edge darkening that thickens with the hour: clear by day, amber at
 *     the golden hour, heavy from the curfew bell, heaviest in a cave. Drawn first so every panel
 *     stays crisp over it.
 *
 * @module render/HudLayer
 */
import { beginHud, panel, drawBar } from '../../../engine/ui/hudHelpers.js';
import { clamp01 } from '../../../engine/math.js';
import { TOOLS, TOOL_ORDER, COLORS, formatClock, cap, SEASON_DISPLAY, AMBER_MINUTE, CURFEW_MINUTE } from '../constants.js';
import { FACING_NAME } from '../world/Player.js';
// Milestone 3 (round-2 fix): the hotbar swatch resolves a tool slot against {@link TOOLS} —
// `Tool` instances never carry a `color` field of their own, so the old `slot.color` branch
// was dead code and every tool slot drew the item letter instead of its chip swatch.
import { Tool } from '../../../js/tools/Tool.js';
import { tileName } from './painters.js';
// Milestone 2: the night readouts. `getSafetyState` is the same Safe/Exposed answer the HUD badge and
// Milestone 4's monster AI share; the lantern helpers build the player's dynamic light so the badge
// knows a lit lantern counts as cover.
import { getSafetyState } from '../../../js/lighting/LightRegistry.js';
import { lanternRadius, lanternRepels } from '../../../js/lighting/Lantern.js';
// Milestone 3: the pinned-objective line reads the errand bag through the headless manager, so the
// HUD and the notice board can never disagree about what is pinned.
import { pinnedObjective } from '../../../js/errands/ErrandManager.js';
import { ERRANDS } from '../../../js/errands/errandDefs.js';

/**
 * Builds the HUD draw layer.
 *
 * @param {object} deps
 * @param {object} deps.world the `FarmWorld` — the persistent home base whose day, clock, coins and
 *   shared shipping bin the panel reads even while the farmer stands elsewhere
 * @param {object} deps.player the `Player` (a `Farmer`) — stamina, water, tool, carried items, message
 * @param {object} deps.session the `GameSession` — `activeLocationKey` selects the mine-aware panel arm
 * @param {object} deps.state the runtime state (`screen`, `toast`, `toastLife`, `hover`, `drift`,
 *   `promptText` — the Milestone 3 `[E]` prompt the shell's per-tick scan writes)
 * @param {(key: string) => boolean} deps.isDarkLocation whether a location key is a cave (dark at every
 *   hour) — the shell's answer, fed to `getSafetyState` as `dark` so the badge matches the light layer
 * @param {() => { total: number, near: boolean }} [deps.beaconTracker] the Milestone 3 beacon read —
 *   how many beacons are seeded in the run, and whether the farmer stands near one. Omitted (or
 *   answering nothing) skips the tracker line.
 * @param {() => { source: string, id: string, text: string }} [deps.objectiveTracker] the Milestone 5
 *   objective read — the headless {@link objective} precedence (win -> epilogue -> live beat ->
 *   pinned errand -> hint) over the live progression/errand bags. Its `{ source, id, text }` answers
 *   the line; the errand source renders the errand's human name when the table knows it. Omitted (or
 *   answering nothing) falls back to the Milestone 3 pinned-errand-only line.
 * @param {() => boolean} [deps.hideCanvasHotbar] Milestone 6: the touch-mode predicate. When it answers
 *   true the canvas hotbar row is skipped — the shell's DOM hotbar strip (44px tappable slots, the same
 *   `selectHotbarSlot` helper) replaces it at the bottom of the screen. Omitted (desktop) draws the row.
 * @param {() => number} [deps.touchStripLift] Touch layout: CSS px the hint line must lift from the
 *   HUD's desktop baseline to clear the measured DOM hotbar strip (strip height + gap + glyph height).
 *   Only read when `hideCanvasHotbar` answers true; 0/omitted falls back to TOUCH_STRIP_TOAST_LIFT.
 * @param {() => { text: string, color?: string }|null} [deps.forecastTracker] M17 (Q-195): tonight's
 *   Dusk Forecast line, drawn under the objective in its tone colour (wrapped). Omitted -> nothing.
 * @returns {{ id: string, target: string, order: number, draw: (ctx: CanvasRenderingContext2D, eng: object) => void }}
 */
/**
 * Milestone 6: how far the bottom-centre toast lifts when the canvas hotbar row is hidden and the
 * shell's DOM hotbar strip owns the bottom of the screen instead. The strip is 44px of slots plus
 * ~8px of margin (52px, plus safe-area on notched phones); the toast panel is 28px tall and its
 * desktop top sits at `hud.h - 64`, so lifting 48px clears the strip with room to spare.
 */
const TOUCH_STRIP_TOAST_LIFT = 48;

function createHudLayer({ world, player, session, state, isDarkLocation, beaconTracker, objectiveTracker, forecastTracker = null, hideCanvasHotbar, touchStripLift, uiScale, extraLights = null }) {
  /** M10: extraLights may be a callback (the shell's live read) or a plain array of lights. */
  const readExtraLights = () => {
    if (typeof extraLights === 'function') return extraLights();
    return Array.isArray(extraLights) ? extraLights : null;
  };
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
      // Milestone 7: the text-size setting lays the HUD out in a smaller unit space and lets the
      // native surface rasterise it at the display's real resolution — the contract `pushUIMode`
      // describes (and the reason this layer keeps `beginHud`'s CSS-pixel pin: the units are CSS
      // px, the setting just changes how many of them make a look). `W`/`H` are the layout units
      // every coordinate below uses; with the default scale they are `hud.w`/`hud.h` exactly.
      const s = Math.max(1, typeof uiScale === 'function' ? Number(uiScale()) || 1 : 1);
      if (s !== 1) ctx.scale(s, s);
      const W = hud.w / s;
      const H = hud.h / s;
      // The HUD belongs to live play only: no HUD over the title card, the playable cold open or
      // the storybook intro (M17 review fix — skips the whole HUD pass behind ColdOpenLayer).
      if (state.screen !== 'playing') {
        hud.restore();
        return;
      }
      // The engine's own overlay is drawn in the same CSS-pixel space at (8,8), one 14 px line tall.
      const offset = eng.showFps ? 22 : 0;

      // Milestone 3: the vignette — a screen-edge darkening that thickens with the hour, drawn
      // FIRST so every panel and the hotbar stay crisp over it. Clear by day, a faint amber-hour
      // shade, heavy from the curfew bell (the same minute the doors lock), heaviest in a cave
      // (`isDarkLocation` — dark at every hour, so the shade never lifts there).
      const minuteNow = world.clock;
      const vignetteAlpha = isDarkLocation(session.activeLocationKey)
        ? 0.45
        : minuteNow >= CURFEW_MINUTE
          ? 0.38
          : minuteNow >= AMBER_MINUTE
            ? 0.16
            : 0;
      if (vignetteAlpha > 0) {
        const cx = W / 2;
        const cy = H / 2;
        const gradient = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.max(W, H) * 0.72);
        gradient.addColorStop(0, 'rgba(6,8,6,0)');
        gradient.addColorStop(1, `rgba(6,8,6,${vignetteAlpha})`);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, W, H);
      }

      // Phase 14: the panel grew one row — the calendar/weather line at y=126 (118 -> 142 tall).
      // Milestone 2: one more row at y=142 for the lantern fuel meter and the Safe/Exposed badge
      // (142 -> 160 tall), so the night readouts live under the day's panel instead of floating.
      //
      // Milestone 7: the panel is the first thing a narrow window gives width to. On wide screens
      // every coordinate below is the value it always was (panelW 232 => right edge 244, gold 186);
      // below 560 HUD units it narrows with the window, and below 400 it drops the optional rows
      // (carrying / mine-or-bin, the calendar row) and keeps clock, coins, the three bars, the tool
      // chip, the lantern meter and the safety badge. The charge notches are a secondary readout
      // and hide as soon as the panel narrows; the rounded bar counts move with the bar.
      const narrow = W < 560;
      const canvasHotbarHidden = typeof hideCanvasHotbar === 'function' && hideCanvasHotbar() === true;
      // Q-180: touch portrait screens also take the compact panel (W < 560, not only W < 400) and
      // cap its width at 196 instead of 232, so the phone viewport is not half covered by the HUD
      // card; the compact branch keeps every vital (date/clock/coins, three bars, hand chip,
      // lantern meter, SAFE/EXPOSED) and drops only the numeric count texts and optional rows.
      const compact = W < 400 || (canvasHotbarHidden && narrow);
      const panelX = 12;
      // Narrow screens reserve the touch strip's top-right button block (94 CSS px; Q-180 shrank it
      // to one row of two 44px buttons), which sits over this same corner: at textScale 1.25 on a
      // 320px phone the old 232-unit panel ran under it. Wide screens keep the full 232.
      const panelMaxW = canvasHotbarHidden && narrow ? 196 : 232;
      const panelW = Math.max(150, Math.min(panelMaxW, W - 24 - (narrow ? 84 : 0)));
      const panelR = panelX + panelW;
      const rowRight = panelR - 12;
      const goldX = panelR - 58;
      const barW = Math.min(128, panelW - 104);
      const countX = panelX + 10 + barW + 6;

      // What the selected hotbar slot ACTUALLY holds. A fresh run boots empty-handed — the starter
      // tools are the porch chest's loot — so the chip must not repeat the stale slot name ('hoe')
      // the ported farmer carries before the chest: an empty slot reads "Empty hand" on a dim
      // swatch, a tool reads its {@link TOOLS} name/colour, an item its own name.
      const handIndex = player.currentToolIndex;
      const handSlot = player.items?.items?.[handIndex] ?? null;
      const handToolChip = handSlot instanceof Tool // audit-ignore-instanceof: host-side HUD rendering on the ported Tool class — tool swatch vs item letter, not cross-port coupling
        ? (TOOLS[TOOL_ORDER[handIndex]] ?? { name: handSlot.name, color: '#5a4a2a' })
        : null;
      const handChip = handSlot == null
        ? { name: 'Empty hand', color: 'rgba(255,255,255,0.10)' }
        : (handToolChip ?? { name: handSlot.name ?? 'Item', color: '#5a4a2a' });

      // Text helpers for the whole HUD (defined before the panel rows that already need them):
      // `fitText` is the last-resort ellipsis for a single overlong word; `wrapText` breaks a
      // sentence into word-wrapped lines against the current `ctx.font` (the objective and the
      // toast use it so phone-width HUD text is never cut off).
      const fitText = (text, maxW) => {
        if (ctx.measureText(text).width <= maxW) return text;
        let t = text;
        while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
        return `${t}…`;
      };
      const wrapText = (text, firstMaxW, restMaxW) => {
        const words = String(text).split(' ');
        const lines = [];
        let line = '';
        let maxW = Math.max(40, firstMaxW);
        for (const word of words) {
          const candidate = line === '' ? word : `${line} ${word}`;
          if (line !== '' && ctx.measureText(candidate).width > maxW) {
            lines.push(line);
            line = word;
            maxW = Math.max(40, restMaxW);
          } else {
            line = candidate;
          }
        }
        if (line !== '') lines.push(line);
        return lines;
      };

      if (compact) {
        // --- compact panel: stacked, numbers dropped, never wider than the corner it owns ---------
        const minuteC = world.clock;
        let clockColorC = '#cbbfae';
        if (minuteC >= CURFEW_MINUTE) {
          const pulseC = 0.5 + 0.5 * Math.sin(state.drift * 6);
          clockColorC = `rgb(${Math.round(200 + 55 * pulseC)}, 74, 62)`;
        } else if (minuteC >= AMBER_MINUTE) {
          clockColorC = '#e8a54a';
        }
        const canC = player.wateringCan;
        const shownC = Math.max(0, player.stamina);
        const waterLeftC = canC?.waterLeft ?? 0;
        const waterMaxC = canC?.waterCanMax ?? 0;
        const nightC = session.state.night;
        const lanternC = nightC?.lantern ?? null;
        const fuelC = (lanternC?.fuel ?? 0) <= 0 ? 0 : Math.max(1, Math.round(lanternC?.fuel ?? 0));
        const lanternLightC = lanternC?.isOn
          ? {
              x: player.tilePoint.x,
              y: player.tilePoint.y,
              radius: lanternRadius(lanternC),
              repels: lanternRepels(lanternC),
              tier: 'soft',
            }
          : null;
        const safetyC = nightC
          ? getSafetyState(nightC.lightRegistry, session.activeLocationKey, player.tilePoint.x, player.tilePoint.y, {
              minute: world.clock,
              lantern: lanternLightC,
              extraLights: readExtraLights(),
              dark: isDarkLocation(session.activeLocationKey),
              indoor: session.activeLocation?.isOutdoors === false,
            })
          : { safe: true, tier: 'none' };

        panel(ctx, panelX, 12 + offset, panelW, 122);
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#f0e6d6';
        ctx.font = 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillText(`${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}`, panelX + 10, 18 + offset);
        ctx.fillStyle = '#e8c56a';
        ctx.textAlign = 'right';
        ctx.fillText(`${world.coins}g`, rowRight, 18 + offset);
        ctx.textAlign = 'left';
        ctx.fillStyle = clockColorC;
        ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillText(formatClock(world.clock), panelX + 10, 33 + offset);

        const barXC = panelX + 10;
        const barWC = panelW - 20;
        drawBar(ctx, barXC, 49 + offset, barWC, 7, shownC / player.maxStamina, '#7fc44f');
        drawBar(ctx, barXC, 62 + offset, barWC, 7, waterMaxC > 0 ? waterLeftC / waterMaxC : 0, '#6fb7d8');
        drawBar(ctx, barXC, 75 + offset, barWC, 7, clamp01(player.health / player.maxHealth), COLORS.healthBar);

        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(barXC, 86 + offset, barWC, 18);
        ctx.fillStyle = handChip.color;
        ctx.fillRect(barXC + 2, 88 + offset, 14, 14);
        ctx.fillStyle = handSlot == null ? '#9c8f7d' : '#efe6d8';
        ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
        // Q-180: the compact panel can be as narrow as 150-196 units — ellipsize a long held name
        // against the chip's inner width so it never overprints the panel edge.
        ctx.fillText(fitText(handChip.name, barWC - 24), barXC + 20, 89 + offset);

        drawBar(ctx, barXC, 110 + offset, 60, 6, clamp01(fuelC / 100), COLORS.lamp);
        // The bar IS the fuel readout at this width; a "lantern N%" label would run into SAFE.
        ctx.textAlign = 'right';
        ctx.fillStyle = safetyC.safe ? '#7fc44f' : '#ff7a6b';
        ctx.fillText(safetyC.safe ? 'SAFE' : 'EXPOSED', rowRight, 106 + offset);
        ctx.textAlign = 'left';
      } else {
      panel(ctx, panelX, 12 + offset, panelW, 160);
      ctx.fillStyle = '#f0e6d6';
      ctx.font = 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textBaseline = 'top';
      // Phase 14: the source's own date format — `Game1.Date` reads "Spring 1, Year 1" on its HUD;
      // the demo panel carries the season and day here, the year on the calendar row below.
      ctx.fillText(`${SEASON_DISPLAY[world.season] ?? cap(world.season)} ${world.day}`, panelX + 10, 20 + offset);
      ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
      // Milestone 2: the clock wears the day's phase. Plain `#cbbfae` through the morning, amber from
      // the golden hour (16:00), and a pulsing red from the curfew bell (18:00) — the same minute the
      // `WARP_LOCATION` gate locks the town doors, so the colour and the lock share one clock. The
      // pulse breathes on `state.drift`, which freezes with the engine, so a paused night holds still.
      const minute = world.clock;
      let clockColor = '#cbbfae';
      if (minute >= CURFEW_MINUTE) {
        const pulse = 0.5 + 0.5 * Math.sin(state.drift * 6);
        clockColor = `rgb(${Math.round(200 + 55 * pulse)}, 74, 62)`;
      } else if (minute >= AMBER_MINUTE) {
        clockColor = '#e8a54a';
      }
      ctx.fillStyle = clockColor;
      // x=102, not 92: the date reads "Autumn 28" at bold 13px — ten characters, ~78px from x=22,
      // so a 92px clock start touched the date's tail on the longest day names. The clock ends
      // ~164 ("12:00 AM"), clear of the coins column at 186.
      ctx.fillText(formatClock(world.clock), 102, 20 + offset);
      ctx.fillStyle = '#e8c56a';
      ctx.fillText(`${world.coins}g`, goldX, 20 + offset);

      // Energy + water, both read straight off the ported fields. `stamina` is `Farmer.stamina` (L532) over
      // `Farmer.maxStamina` (L599, 270 in the source; the demo's Player passes 100 — Q-147), so the number
      // on screen is the number a swing spends — a charged hoe costs `2 * power - farmingLevel * 0.1` of it
      // (Hoe.cs L56-59). The tank is `WateringCan.waterLeft`
      // (WateringCan.cs L23) over that can's `waterCanMax` (L21): 40 on a stone can, 100 on an iridium one.
      //
      // `stamina` is allowed to read negative — a swing is paid for *after* it is committed, so the last one
      // of the day routinely lands below zero, which is why the source gates an action on `Stamina > 0`
      // (Game1.cs L11063) rather than on having enough for the cost. Only the bar and its number are clamped.
      const can = player.wateringCan;
      const shown = Math.max(0, player.stamina);
      // Milestone 5: a fresh run boots empty-handed, before the porch chest — no can sits in the
      // slot, so the tank reads an honest 0/0 and the bar stays empty instead of throwing on the
      // null hold. (`player.wateringCan` is the hotbar slot getter; it is null until the chest lands.)
      const waterLeft = can?.waterLeft ?? 0;
      const waterMax = can?.waterCanMax ?? 0;
      drawBar(ctx, panelX + 10, 40 + offset, barW, 7, shown / player.maxStamina, '#7fc44f');
      drawBar(ctx, panelX + 10, 54 + offset, barW, 7, waterMax > 0 ? waterLeft / waterMax : 0, '#6fb7d8');
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`${Math.round(shown)}/${player.maxStamina}`, countX, 39 + offset);
      ctx.fillText(`${waterLeft}/${waterMax}`, countX, 53 + offset);

      // Phase 13: health, straight off `Farmer.health` / `Farmer.maxHealth` (Farmer.js L542-545). A
      // monster's hit lands through `Farmer.takeDamage` (Farmer.js L2300: `Math.max(0, health - damage)`)
      // and the number never walks back on its own — recovery is food and sleep, neither ported — so
      // the bar is honest damage bookkeeping, not a regen meter.
      drawBar(ctx, panelX + 10, 68 + offset, barW, 7, clamp01(player.health / player.maxHealth), COLORS.healthBar);
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`${Math.round(player.health)}/${player.maxHealth}`, countX, 67 + offset);

      // Hand chip, and the charge the hand is holding.
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(panelX + 10, 84 + offset, Math.min(152, panelW - 80), 20);
      ctx.fillStyle = handChip.color;
      ctx.fillRect(panelX + 12, 86 + offset, 16, 16);
      ctx.fillStyle = handSlot == null ? '#9c8f7d' : '#efe6d8';
      ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(handChip.name, panelX + 34, 89 + offset);

      // Five notches: `toolPower` can never pass five (`Farmer.toolPowerIncrease` stops there), and only the
      // first `upgradeLevel` of them are ever reachable, because the charge accumulator advances while
      // `upgradeLevel + reachingBonus > toolPower` (Game1.cs L13014). A stone tool has zero reachable
      // notches, so holding the key on one fills nothing at all — the dim row on the left is the whole reason
      // the first upgrade at Clint's is the one that changes how the farm plays.
      const power = player.toolPower;
      const reachCap = player.currentTool?.upgradeLevel ?? 0; // not the `cap` season-name helper — different name, same scope
      if (!narrow) {
        ctx.fillStyle = '#7d7367';
        ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillText('charge', goldX, 77 + offset);
        for (let notch = 0; notch < 5; notch++) {
          const x = goldX + notch * 10;
          if (notch < power) ctx.fillStyle = '#ffd98a';
          else if (notch < reachCap) ctx.fillStyle = 'rgba(255,255,255,0.22)';
          else ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.fillRect(x, 92 + offset, 7, 7);
        }
      }

      // Carried items, read straight off the ported inventory: the farmer's slot list (`Farmer.Items`,
      // Farmer.cs L1646-1647). The carried count is the number of non-empty slots; the parenthetical names
      // whatever is in hand (`activeItem`, Farmer.cs L1652-1670) — the same item a click on the bin would
      // ship (ShippingBin.cs L184). The compact branch above already returned this row's data, so this
      // body runs only on the full panel.
      const carried = player.items.countItemStacks();
      const active = player.activeItem;
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      // Step 5: mine-aware panel. The shipping bin is a farm-only thing — it lives on the farm and the
      // overnight sale runs there — so away from the farm the right-hand cell names the mine instead:
      // how deep the session has reached (`deepestMineLevel`, MineShaft.cs L3431), the one number the
      // mine's own commands and the elevator prompt read.
      const rightRow = session.activeLocationKey !== 'Farm'
        ? `mine · deepest ${session.state.deepestMineLevel ?? 0}`
        : (() => {
            const binCount = world.sharedShippingBin.countItemStacks();
            return `bin ${binCount}`;
          })();
      // The two cells share one row inside the panel's inner width. On a phone-width panel a held
      // item's parenthetical (" · 1x Torch") runs straight through the right-hand cell, so it is
      // dropped first — the hand chip above already names what is held — and the bare count is
      // ellipsized only if even that would collide. Nothing is allowed to overprint.
      const rowInnerW = panelW - 20;
      const rowGap = 10;
      let carriedText = `carrying ${carried}${active ? ` · ${active.stack}x ${active.name}` : ''}`;
      if (ctx.measureText(carriedText).width + rowGap + ctx.measureText(rightRow).width > rowInnerW) {
        carriedText = `carrying ${carried}`;
      }
      const carriedRoom = rowInnerW - rowGap - ctx.measureText(rightRow).width;
      ctx.fillText(fitText(carriedText, carriedRoom), panelX + 10, 108 + offset);
      ctx.textAlign = 'right';
      ctx.fillText(rightRow, rowRight, 108 + offset);
      ctx.textAlign = 'left';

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
      ctx.fillText(`Year ${date?.year ?? 1}`, panelX + 10, 126 + offset);
      ctx.textAlign = 'right';
      ctx.fillText(weatherWord, rowRight, 126 + offset);
      ctx.textAlign = 'left';

      // Milestone 2: the night row — the lantern's fuel meter and the Safe/Exposed badge. The bar reads
      // the persisted bag (`session.state.night.lantern`); the badge is `getSafetyState`'s answer for the
      // farmer's tile, with a lit lantern passed as a dynamic light so holding one counts as cover. A
      // cave (`isDarkLocation`) needs cover at every hour, the outdoors once nightfall lands, and a
      // non-dark interior (`isOutdoors === false`) is shelter at any hour.
      const night = session.state.night;
      const lantern = night?.lantern ?? null;
      // A positive tank is at least `flicker` tier, so it must not print 0% — round then clamp to
      // 1 so the readout and `lanternTier` agree (dim = exactly 0 fuel).
      const rawFuel = lantern?.fuel ?? 0;
      const fuel = rawFuel <= 0 ? 0 : Math.max(1, Math.round(rawFuel));
      drawBar(ctx, panelX + 10, 143 + offset, 70, 7, clamp01(fuel / 100), COLORS.lamp);
      ctx.fillStyle = '#8d8375';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`lantern ${fuel}%`, panelX + 86, 142 + offset);
      const lanternLight =
        lantern?.isOn
          ? {
              x: player.tilePoint.x,
              y: player.tilePoint.y,
              radius: lanternRadius(lantern),
              repels: lanternRepels(lantern),
              tier: 'soft', // the lantern's safety tier — the dim aura is excluded via `repels: false`
            }
          : null;
      const safety = night
        ? getSafetyState(night.lightRegistry, session.activeLocationKey, player.tilePoint.x, player.tilePoint.y, {
            minute: world.clock,
            lantern: lanternLight,
            extraLights: readExtraLights(),
            dark: isDarkLocation(session.activeLocationKey),
            indoor: session.activeLocation?.isOutdoors === false,
          })
        : { safe: true, tier: 'none' };
      ctx.textAlign = 'right';
      ctx.fillStyle = safety.safe ? '#7fc44f' : '#ff7a6b';
      ctx.fillText(safety.safe ? 'SAFE' : 'EXPOSED', rowRight, 142 + offset);
      ctx.textAlign = 'left';
      }

      // Milestone 3: the pinned objective, under the panel's top-left corner. The errand bag is the
      // single source of truth (`pinnedObjective`); nothing pinned prints nothing — the line is a
      // promise the notice board made, not a permanent fixture.
      // Milestone 5: the line now answers the headless {@link objective} precedence — the win
      // objective, the epilogue pair, the live day-1 beat, then the pinned errand, then a resting
      // hint. The injected `objectiveTracker` dep owns the precedence; the errand source still
      // renders the errand's human name when the table knows it (the M3 display), and an omitted
      // dep falls back to the pinned-errand-only line so the old seam keeps working.
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      const objectiveResult = typeof objectiveTracker === 'function' ? objectiveTracker() : null;
      let objectiveText = null;
      if (objectiveResult != null && typeof objectiveResult.text === 'string' && objectiveResult.text !== '') {
        if (objectiveResult.source === 'errand' && ERRANDS[objectiveResult.id] != null) {
          objectiveText = `objective: ${ERRANDS[objectiveResult.id].name}`;
        } else {
          objectiveText = `objective: ${objectiveResult.text}`;
        }
      } else {
        const pinnedId = session.state.errands != null ? pinnedObjective(session.state.errands) : null;
        if (pinnedId != null && ERRANDS[pinnedId] != null) objectiveText = `objective: ${ERRANDS[pinnedId].name}`;
      }
      // Milestone 6 (portrait verification): the beacon label is read BEFORE the objective line so
      // the objective can reserve its room — on a 390px phone the old unclipped line ran off the
      // right edge (and under the beacon text). The objective now WRAPS instead of ellipsizing:
      // the first line leaves the beacon tracker its corner, and any overflow continues on
      // full-width lines underneath (with `fitText` only as a safety net for an overlong word), so
      // the whole instruction stays readable on a phone. Wide screens keep the single line.
      const beacon = typeof beaconTracker === 'function' ? beaconTracker() : null;
      const beaconLabel = beacon != null ? (beacon.near === true ? 'beacon: near' : `beacons ${beacon.total}`) : null;
      const beaconW = beaconLabel != null ? ctx.measureText(beaconLabel).width + 20 : 0;
      const objectiveY = compact ? 12 + offset + 122 + 6 : 178 + offset;
      const objectiveLineH = 14;
      /** Top of the last objective line actually drawn — the touch toast sits below it. */
      let objectiveLastY = objectiveY;
      if (objectiveText != null) {
        ctx.fillStyle = '#e8c56a';
        const firstW = W - 24 - beaconW;
        const lines = wrapText(objectiveText, firstW, W - 24);
        lines.forEach((line, i) => {
          ctx.fillText(fitText(line, i === 0 ? firstW : W - 24), 12, objectiveY + i * objectiveLineH);
        });
        objectiveLastY = objectiveY + (lines.length - 1) * objectiveLineH;
      }

      // Milestone 3: the beacon tracker, right-aligned on the first objective row. The shell counts
      // the seeded beacons (the always-lit statics) and answers whether the farmer stands near one —
      // the same proximity that flips the townsfolk's beacon-reactions dialogue pool.
      if (beaconLabel != null) {
        ctx.textAlign = 'right';
        ctx.fillStyle = beacon.near === true ? '#7fc44f' : '#8d8375';
        ctx.fillText(beaconLabel, W - 14, objectiveY);
        ctx.textAlign = 'left';
      }

      // M17 (Q-195): the Dusk Forecast line sits under the objective — what tonight will be,
      // derived from the same signature-night rules that run the night (tone-coloured, wrapped).
      const forecast = typeof forecastTracker === 'function' ? forecastTracker() : null;
      if (forecast != null && typeof forecast.text === 'string' && forecast.text.length > 0) {
        ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillStyle = typeof forecast.color === 'string' ? forecast.color : '#c9a66b';
        const forecastY = objectiveLastY + 15;
        const forecastText = `forecast: ${forecast.text}`;
        const fLines = wrapText(forecastText, W - 24, W - 24);
        fLines.forEach((line, i) => ctx.fillText(fitText(line, W - 24), 12, forecastY + i * objectiveLineH));
        objectiveLastY = forecastY + (fLines.length - 1) * objectiveLineH;
      }

      // Milestone 6 (Gate-1 Q4): touch mode swaps this row for the shell's DOM hotbar strip —
      // `canvasHotbarHidden` (read at the top of the draw, Q-180) answers true while the touch
      // overlay owns slot selection, so the canvas row stays clean under the 44px tappable slots.
      // Touch layout: the DOM hotbar strip owns the bottom of the screen (the canvas row AND the
      // hint line's desktop baseline sit where its slots are). `touchStripLift` is the shell's live
      // measurement of the strip's top edge plus the hint's own height gap, in CSS px — so the hint
      // line clears the strip on any phone, safe-area inset and text-size setting. Without the
      // measurement (headless suites) the constant lift stands. The toast no longer lives down
      // here at all: in touch mode it is drawn at the top, just under the objective line.
      const measuredLift = typeof touchStripLift === 'function' ? Number(touchStripLift()) || 0 : 0;
      const stripLift = canvasHotbarHidden
        ? (measuredLift > 0 ? measuredLift / s : TOUCH_STRIP_TOAST_LIFT)
        : 0;

      // Milestone 3: the hotbar row — bottom-centre, the 8 hotbar slots (`items.items[0..7]`), the
      // selected slot (`player.currentToolIndex`) outlined and its name printed above. Tools carry
      // their chip colour; items carry their first letter and stack count. Digits pick, the wheel
      // cycles (the shell's `MouseWheel` arm) — this row is the readout for both.
      const slots = player.items?.items ?? [];
      const slotSize = 30;
      const slotGap = 4;
      const rowWidth = 8 * slotSize + 7 * slotGap;
      const rowX = Math.round(W / 2 - rowWidth / 2);
      // `rowY` stays defined even when the row hides: the `[E]` prompt below anchors to it, and a
      // hidden row must not move the prompt around.
      const rowY = H - 100;
      const selected = player.currentToolIndex;
      if (!canvasHotbarHidden) {
        for (let i = 0; i < 8; i++) {
          const x = rowX + i * (slotSize + slotGap);
          ctx.fillStyle = i === selected ? 'rgba(240,230,214,0.18)' : 'rgba(8,10,8,0.55)';
          ctx.fillRect(x, rowY, slotSize, slotSize);
          ctx.strokeStyle = i === selected ? '#f0e6d6' : 'rgba(240,230,214,0.22)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, rowY + 0.5, slotSize - 1, slotSize - 1);
          const slot = slots[i];
          if (slot == null) continue;
          // A Tool: its chip colour from {@link TOOLS}, keyed by the slot's OWN name — the six tool
          // slots are `TOOL_ORDER[i]` (the same id the panel chip and the tests read), and the
          // table carries the colour. A tool parked outside the six tool slots (a corrupt payload)
          // falls through to the item letter below, never a blank swatch.
          const toolChip = i < TOOL_ORDER.length ? TOOLS[TOOL_ORDER[i]] : null;
          if (slot instanceof Tool && toolChip != null) { // audit-ignore-instanceof: host-side HUD rendering on the ported Tool class — swatch vs item letter, not cross-port coupling
            ctx.fillStyle = toolChip.color;
            ctx.fillRect(x + 5, rowY + 5, slotSize - 10, slotSize - 10);
          } else {
            // An item: first letter + stack count, bottom-right.
            ctx.fillStyle = '#efe6d8';
            ctx.font = 'bold 12px ui-monospace, "Cascadia Mono", Consolas, monospace';
            ctx.fillText(String(slot.name ?? '?').charAt(0).toUpperCase(), x + 4, rowY + 4);
            if ((slot.stack ?? 1) > 1) {
              ctx.font = '10px ui-monospace, "Cascadia Mono", Consolas, monospace';
              ctx.fillStyle = '#e8c56a';
              ctx.textAlign = 'right';
              ctx.fillText(String(slot.stack), x + slotSize - 3, rowY + slotSize - 13);
              ctx.textAlign = 'left';
            }
          }
        }
        const held = slots[selected] ?? null;
        if (held != null) {
          ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
          ctx.fillStyle = '#cbbfae';
          ctx.textAlign = 'center';
          ctx.fillText(held.name ?? '', W / 2, rowY - 14);
          ctx.textAlign = 'left';
        }
      }

      // Milestone 3: the `[E]` prompt — whatever the shell's per-tick scan says is reachable
      // (an NPC in talk range, the notice board, a door), centred above the hotbar. The shell owns
      // the text; the HUD only prints it, so the prompt and the key that answers it never drift.
      if (typeof state.promptText === 'string' && state.promptText.length > 0) {
        ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
        ctx.fillStyle = '#f4ecdd';
        ctx.textAlign = 'center';
        ctx.fillText(state.promptText, W / 2, rowY - 32);
        ctx.textAlign = 'left';
      }

      // Toast. Desktop: bottom-centre, above the canvas hotbar row. Touch: the bottom of the screen
      // belongs to the DOM hotbar strip, the docked joystick (lower-left) and the button cluster
      // (right), so the toast sits at the top, centred just under the panel and objective line —
      // clear of all three, and never fighting the dock for the same pixels. Long toasts WRAP onto
      // extra lines and the panel grows to fit (desktop grows upward, keeping its bottom edge), so
      // a full sentence is never cut off with an ellipsis.
      if (state.toastLife > 0 && state.toast) {
        const alpha = clamp01(state.toastLife / 0.6);
        ctx.globalAlpha = alpha;
        ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
        const maxToastW = W - 24;
        const toastLines = wrapText(state.toast, maxToastW - 28, maxToastW - 28);
        const widest = Math.max(...toastLines.map((line) => ctx.measureText(line).width));
        const w = Math.max(140, Math.min(maxToastW, widest + 28));
        const lineH = 15;
        const toastH = 28 + (toastLines.length - 1) * lineH;
        const toastX = (W - w) / 2;
        // M17 (Q-195): the forecast row extends `objectiveLastY`; keep the touch toast panel clear
        // of its descenders (panel starts at toastY, so +32 leaves the 11px forecast line breathing).
        // M17 review fix: also clamp so a long toast on a short landscape screen never runs over
        // the [E] prompt row (rowY - 32 = H - 132) or the lifted bottom hint strip.
        const toastY = canvasHotbarHidden
          ? Math.min(objectiveLastY + 32, Math.max(40, H - 146 - toastH))
          : H - 36 - toastH;
        panel(ctx, toastX, toastY, w, toastH, 0.6);
        ctx.fillStyle = '#f4ecdd';
        ctx.textAlign = 'center';
        toastLines.forEach((line, i) => {
          ctx.fillText(line, toastX + w / 2, toastY + 7 + i * lineH);
        });
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }

      // Hint line. Touch mode: lifted over the DOM hotbar strip (see `stripLift`), ellipsized to
      // the viewport, and the right-hand hover readout is skipped entirely — it is a mouse-cursor
      // debug line, and on a phone its fallback text collided with the message on the shared
      // baseline (portrait verification).
      //
      // Q-178: the hint line sits over the world (bright grass by day), where the old flat grey
      // #8d8375 text was nearly unreadable on a phone. It now paints a full-width dark strip
      // behind the row (with a subtle top highlight) and uses warm high-contrast text (#f0e8d8 /
      // #d8ceb8); the flash colour stays bright red. The strip moves with the touch lift.
      // The HUD paints all its text with the 'top' baseline (the panel rows set it and nothing
      // resets it), so the 11px hint glyphs occupy hintY..hintY+11 and descenders reach +12.
      const hintY = H - 22 - stripLift;
      const hintText = fitText(player.message ?? '', W - 28);
      const hoverText = !canvasHotbarHidden && !narrow
        ? (state.hover.valid
            ? `tile ${state.hover.tx},${state.hover.ty}  ${tileName(world, state.hover.tx, state.hover.ty)}`
            : `${player.running ? 'run' : 'walk'} x${player.speed}  facing ${FACING_NAME[player.facingDirection]}  tile ${player.tilePoint.x},${player.tilePoint.y}`)
        : '';
      if (hintText.length > 0 || hoverText.length > 0) {
        // Center the strip on the top-baseline glyph box: 4px above the cap tops and 3px below
        // the deepest descender (barY..barY+19 covers hintY-4..hintY+15).
        const barY = hintY - 4;
        const barH = 19;
        ctx.fillStyle = 'rgba(8,12,16,0.72)';
        ctx.fillRect(0, barY, W, barH);
        ctx.fillStyle = 'rgba(240,230,214,0.14)';
        ctx.fillRect(0, barY, W, 1);
        ctx.fillStyle = 'rgba(8,12,16,0.28)';
        ctx.fillRect(0, barY + barH, W, 2);
      }
      ctx.textBaseline = 'top';
      ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      if (hintText.length > 0) {
        ctx.fillStyle = player.flash > 0 ? '#ff8a7b' : '#f0e8d8';
        ctx.fillText(hintText, 14, hintY);
      }

      // The right-hand readout is a mouse-cursor debug line (and the hover text). Touch mode already
      // hides it; Milestone 7 also hides it on a narrow HUD, where it collided with the message.
      if (hoverText.length > 0) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#d8ceb8';
        ctx.fillText(hoverText, W - 14, hintY);
        ctx.textAlign = 'left';
      }
      hud.restore();
    },
  };
}

export { createHudLayer };