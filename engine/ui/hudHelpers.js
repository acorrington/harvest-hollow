/**
 * hudHelpers.js — the engine runtime's HUD drawing primitives (Phase 1 extraction).
 *
 * Game-agnostic: the helpers take explicit rects, ratios and colors; nothing here names a game
 * concept. The engine blits its UI buffer at logical resolution, so these draw in logical px and
 * never multiply by DPI.
 *
 * @module ui/hudHelpers
 */

import { clamp01 } from '../math.js';

/**
 * Starts a HUD pass and returns the area it covers.
 *
 * The `ui` buffer is declared `resolution: 'native'`, so its surface is the visible canvas's own
 * pixel size and its transform is `view.dpr` — one HUD unit is one CSS pixel, the same unit the
 * DOM chrome around the canvas uses, and text is rasterised once at the size it is displayed at.
 * That replaces dividing the world zoom back out of a logical surface: a logical HUD at 4x zoom
 * would be laid out in a shrunken area and every label baked ~4x too small before being upscaled.
 * Nothing in here may reference the zoom at all.
 *
 * Caller must `hud.restore()` when it is done.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ view: import('../GameView.js').GameView }} engine
 * @returns {{ w: number, h: number, scale: number, dpr: number, restore: () => void }} the drawing area
 *   in CSS pixels, plus the buffer multiplier applied
 */
export function beginHud(ctx, engine) {
  const view = engine.view;
  ctx.save();
  // Absolute rather than relative to the transform already in force: a native surface is already at
  // `dpr` after `setRenderTarget('ui')`, and pinning it here means the layout is identical if a layer
  // ever points at the screen instead — the HUD then covers the window at the right size too, rather
  // than inflating with the world's zoom.
  const scale = view.dpr > 0 ? view.dpr : 1;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return { w: view.cssWidth, h: view.cssHeight, scale, dpr: view.dpr, restore: () => ctx.restore() };
}

/**
 * A flat HUD panel with rounded corners: the backdrop shape behind every HUD readout.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x @param {number} y
 * @param {number} w @param {number} h
 * @param {number} [alpha=0.72]
 */
export function panel(ctx, x, y, w, h, alpha = 0.72) {
  const r = 4;
  ctx.fillStyle = `rgba(12, 9, 8, ${alpha})`;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 140, 110, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/**
 * A meter bar: track, fill and a 1px frame.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x @param {number} y
 * @param {number} w @param {number} h
 * @param {number} ratio Fill fraction, clamped to [0, 1].
 * @param {string} color Fill color.
 */
export function drawBar(ctx, x, y, w, h, ratio, color) {
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.round(w * clamp01(ratio)), h);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
