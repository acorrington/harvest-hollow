/**
 * debrisPainters.js — the shell's physical-debris painter: one routine that walks a live `Debris`
 * and paints every surviving chunk.
 *
 * Host-side module (the audit treats `src/games/` as host-side; porting Rule 6 — the sim's `Debris`
 * and `Chunk` never touch pixels). The real game's `Debris.draw` / `Chunk.draw` blit a sprite sheet
 * keyed by the debris type and the carried `Object` texture (`Chunk.cs` `GetVisualPosition`, the
 * netScale sprite); the demo draws the same thing from plain primitives, so a sprite pass later
 * rewrites only this file:
 *
 *   - every chunk gets one small badge of the item the debris carries, centred on the chunk's
 *     centre point — the sim's own convention: the tile math and the pickup window both read
 *     `chunk.X + 32, chunk.Y + 32` as the centre (Debris.js L721-722, L744-745, L679-680), so the
 *     badge lands exactly where the chunk collides;
 *   - the id is resolved `d.item?.qualifiedItemId ?? d.itemId`: object debris carries its built
 *     `Item` from the spawner (GameLocation.js L1284), resource debris spawns bare and only grows
 *     an item at collect time (Debris.js L257-302, L506-515), so the raw `itemId` is the one id
 *     both seams agree on;
 *   - Phase 13 combat text: `NUMBERS` debris (the damage popup — `chunkType` carries the number,
 *     Debris.js L292) and `LETTERS` debris (the `Miss` popup — the message rides `debrisMessage`,
 *     Debris.js L327) paint as text at the chunk's centre in the debris's own message colour
 *     (`nonSpriteChunkColor`), not as item badges. The source draws these with its sprite font
 *     (Debris.cs `draw`); the demo mirrors the shape with `fillText` and keeps the colour, the
 *     per-chunk `alpha` fade and the hover float (the chunk position IS the hover position —
 *     `updateHoverPosition`, Debris.js L904) honest.
 *   - cosmetic CHUNKS bursts (Phase 12's chip seam, `Tree.js` L609) carry no `itemId` at all —
 *     the source paints those by `chunkType` through `getColorForDebris` (Debris.cs L498-512),
 *     so the demo mirrors that table host-side (`CHUNK_TYPE_COLORS` below) instead of dropping
 *     the burst on the floor;
 *   - `chunk.rotation` (the ported rendering spin, Debris.js L767) and `chunk.alpha` ride along —
 *     both fields the sim carries for fidelity, read here and nowhere else in the shell.
 *
 * Draw order note: `updateChunks` moves and collects before the next frame's draw, so the shell
 * mirrors the source by painting only the survivors — the draw pass in game.js runs after the tick.
 *
 * @module render/debrisPainters
 */

import { PIXEL_ZOOM } from '../constants.js';
import { DEBRIS_TYPE } from '../../../js/debris/Debris.js';

/**
 * The cosmetic chunk colors, mirroring `Debris.getColorForDebris` (Debris.cs L498-512) — the table
 * the source's cosmetic constructor (L247-254) feeds to `chunksColor` for the chip bursts. The hex
 * values are the XNA color constants at 1:1; only the ids the demo can spawn are listed.
 */
const CHUNK_TYPE_COLORS = Object.freeze({
  12: '#aa6a2e', // L502: `new Color(170, 106, 46)` — the wood-chip burst tree chops spawn
  100001: '#90ee90', // L504: Color.LightGreen
  100002: '#add8e6', // L509: Color.LightBlue
  100003: '#ff0000', // L505: Color.Red
  100004: '#ffff00', // L506: Color.Yellow
  100005: '#000000', // L507: Color.Black
  100006: '#808080', // L503: Color.Gray
  100007: '#696969', // L508: Color.DimGray
});

/** L510: `_ => Color.White` — the unknown-chunkType fallback. */
const CHUNK_TYPE_FALLBACK = '#ffffff';

/**
 * The `rgb()` string for a debris message's colour — `nonSpriteChunkColor` (Debris.js L298, L328),
 * the `{r, g, b}` copy of the C# `Color` the combat seams pass in: orange for a hovered damage
 * number, yellow for a crit, light gray for the `Miss` letters, red for the farmer's own damage.
 * @param {{ r: number, g: number, b: number }} color
 * @returns {string}
 */
function messageColorCss(color) {
  return `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;
}

/**
 * Paint one live debris entity — one badge per surviving chunk.
 *
 * The badge is drawn through the shell's single `drawEntity` funnel in ART space: the wrapper
 * anchors at the chunk's centre in sim px and scales up by `PIXEL_ZOOM`, so the 8×8 art badge
 * below is unchanged (the same SIM -> ART seam every `painters.js` painter opens with). An 8-px
 * badge reads as a pebble next to the 16-px farmer; the theme registry's descriptors are all
 * 'box' badges, and `drawEntity` has no smaller shape to reach for.
 *
 * @param {CanvasRenderingContext2D} ctx a context already scaled by `VIEW_SCALE` and translated
 *   by the viewport (the world draw pass in game.js owns both)
 * @param {import('../../../js/debris/Debris.js').Debris} d the live debris — only `d.chunks`,
 *   `d.item`, `d.itemId` and `d.chunkType` are read; the debris TYPE is deliberately not branched
 *   on, because OBJECT and RESOURCE debris both paint from the theme registry and the cosmetic
 *   CHUNKS bursts (no `itemId`) paint from the `chunkType` color table
 * @param {(ctx: CanvasRenderingContext2D, descriptor: object, rect: object) => void} drawBadge
 *   the shell's `drawEntity` funnel (`render/renderer.js`)
 * @param {(qualifiedItemId: string) => object} describe the theme registry's `describeDebris` —
 *   resolves any id to a descriptor, never undefined (the registry's neutral fallback)
 */
export function paintDebris(ctx, d, drawBadge, describe) {
  // Phase 13 combat text: NUMBERS carries the damage value in `chunkType` (one chunk, Debris.js
  // L299); LETTERS carries the message in `debrisMessage` (one chunk per letter, L329). Both paint
  // as text at the FIRST chunk's centre — the chunks all hover together (`updateHoverPosition`
  // moves them as one), so the whole string lands on one spot and the per-chunk alpha fade still
  // applies. The colour is the debris's own `nonSpriteChunkColor` copy, which the colour cycle has
  // already advanced in place (Debris.js L298, L328).
  if (d.debrisType === DEBRIS_TYPE.NUMBERS || d.debrisType === DEBRIS_TYPE.LETTERS) {
    const chunk = d.chunks[0];
    if (!chunk) return;
    const text = d.debrisType === DEBRIS_TYPE.NUMBERS ? String(d.chunkType) : d.debrisMessage;
    if (!text) return;
    ctx.save();
    ctx.globalAlpha = chunk.alpha; // Chunk.js L46 — the fade the sim already advanced
    ctx.translate(chunk.X + 32, chunk.Y + 32); // the sim's centre convention — see the header
    ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM); // SIM -> ART, the painters.js wrapper seam
    // No rotation: the chunk's spin is a sprite-chunk flourish; text stays upright, as the source's
    // sprite-font popups do.
    ctx.font = 'bold 9px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = messageColorCss(d.nonSpriteChunkColor ?? { r: 255, g: 255, b: 255 });
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return;
  }

  // The one id both item-carrying seams agree on: the built item's qualified id when the debris
  // carries one, the raw `itemId` otherwise (resource debris until collect builds the item).
  const qualified = d.item?.qualifiedItemId ?? d.itemId;
  // Cosmetic CHUNKS bursts (Phase 12's chip seam) carry no id at all — the source colors them by
  // `chunkType`, so the demo mirrors the table instead of dropping the burst on the floor.
  const descriptor =
    qualified != null ? describe(qualified) : { fill: CHUNK_TYPE_COLORS[d.chunkType] ?? CHUNK_TYPE_FALLBACK };
  for (const chunk of d.chunks) {
    ctx.save();
    ctx.globalAlpha = chunk.alpha; // Chunk.js L46: `NetFloat alpha`, 1 until a (unported) water sink fades it
    ctx.translate(chunk.X + 32, chunk.Y + 32); // the sim's centre convention — see the header
    ctx.rotate(chunk.rotation); // Debris.js L767: the rendering spin, radians
    ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM); // SIM -> ART, the painters.js wrapper seam
    drawBadge(ctx, descriptor, { x: -4, y: -4, width: 8, height: 8 }); // centred 8×8 art pebble
    ctx.restore();
  }
}
