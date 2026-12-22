/**
 * PostcardComposer.js — M17 (Q-195): bakes the Photo Mode postcard into a real PNG.
 *
 * M15's Photo Mode showed a cream postcard frame + caption in the DOM, but "Save PNG" downloaded
 * the raw game canvas — no frame, no title, no caption, no URL. This module composes the whole
 * postcard on an offscreen 2D canvas (cream border, dark mat, the live snapshot, the title, the
 * caption line, and the site + seed footer) and returns a `data:image/png` URL, so the saved
 * file looks exactly like the card on screen and carries the game's address + seed when shared.
 *
 * DOM/canvas-shell only (never imported by js/ or engine/); safe to call headless — any missing
 * DOM/canvas capability returns null and PhotoOverlay falls back to its gentle "unavailable" note.
 *
 * @module render/PostcardComposer
 */

/** Layout constants (exported so tests and QA can pin them). */
export const POSTCARD_LAYOUT = Object.freeze({
  width: 720,
  pad: 16,
  matPad: 10,
  maxShotHeight: 500,
  captionHeight: 96,
  titleBaseline: 30,
  lineBaseline: 52,
  footerInset: 18,
  cream: '#f4ead8',
  mat: '#1a1612',
  ink: '#2a2118',
  subInk: '#6b543a',
  footerInk: '#8a745a',
});

/**
 * Compose the framed postcard PNG from a live canvas snapshot.
 *
 * @param {object} options
 * @param {Document} [options.document] injected document (defaults to globalThis.document)
 * @param {{ width: number, height: number }} options.source the live canvas (drawn via drawImage)
 * @param {{ title?: string, line?: string, filename?: string }} [options.caption] the caption
 * @param {string} [options.footerLeft='harvest-hollow.onrender.com']
 * @param {string} [options.footerRight] right footer text (seed / day)
 * @returns {string|null} a `data:image/png` URL, or null when canvas composition is unavailable
 */
export function composePostcard({
  document: doc = typeof document !== 'undefined' ? document : null,
  source = null,
  caption = null,
  footerLeft = 'harvest-hollow.onrender.com',
  footerRight = '',
} = {}) {
  if (doc == null || typeof doc.createElement !== 'function' || source == null) return null;
  try {
    const srcW = Number(source.width) || 0;
    const srcH = Number(source.height) || 0;
    if (!(srcW > 0 && srcH > 0)) return null;

    const L = POSTCARD_LAYOUT;
    const matX = L.pad;
    const matY = L.pad;
    const matW = L.width - L.pad * 2;
    const innerW = matW - L.matPad * 2;
    const scale = Math.min(innerW / srcW, L.maxShotHeight / srcH);
    const shotW = Math.max(1, Math.round(srcW * scale));
    const shotH = Math.max(1, Math.round(srcH * scale));
    const shotX = Math.round((L.width - shotW) / 2);
    const shotY = matY + L.matPad;
    const matH = shotH + L.matPad * 2;
    const matBottom = matY + matH;
    const height = matBottom + L.captionHeight;

    const canvas = doc.createElement('canvas');
    canvas.width = L.width;
    canvas.height = height;
    const ctx = canvas.getContext?.('2d');
    if (ctx == null || typeof ctx.drawImage !== 'function' || typeof ctx.fillRect !== 'function') return null;

    // Cream card.
    ctx.fillStyle = L.cream;
    ctx.fillRect(0, 0, L.width, height);
    // Dark mat behind the snapshot.
    ctx.fillStyle = L.mat;
    ctx.fillRect(matX, matY, matW, matH);
    // The live snapshot, pixel-crisp.
    if ('imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, shotX, shotY, shotW, shotH);

    const title = typeof caption?.title === 'string' && caption.title.length > 0 ? caption.title : 'HARVEST HOLLOW';
    const line = typeof caption?.line === 'string' ? caption.line : '';
    const mono = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = L.ink;
    ctx.font = `bold 20px ${mono}`;
    ctx.fillText(title, L.pad + 4, matBottom + L.titleBaseline);
    ctx.fillStyle = L.subInk;
    ctx.font = `13px ${mono}`;
    ctx.fillText(line, L.pad + 4, matBottom + L.lineBaseline);
    // Footer: address on the left, seed / cycle on the right.
    ctx.fillStyle = L.footerInk;
    ctx.font = `11px ${mono}`;
    const footY = height - L.footerInset;
    ctx.fillText(footerLeft, L.pad + 4, footY);
    if (typeof footerRight === 'string' && footerRight.length > 0) {
      ctx.textAlign = 'right';
      ctx.fillText(footerRight, L.width - L.pad - 4, footY);
      ctx.textAlign = 'left';
    }

    const url = typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : null;
    return typeof url === 'string' && url.length > 0 ? url : null;
  } catch {
    return null;
  }
}

/**
 * Trigger a browser download of a data URL via a temporary anchor (appended to the body so
 * Firefox/Safari honour it, then removed). Shared by Photo Mode and the Night Strip save button.
 * @param {string|null} url
 * @param {string} filename
 * @param {Document} [doc]
 * @returns {boolean} true when the anchor click was dispatched
 */
export function downloadDataUrl(url, filename, doc = typeof document !== 'undefined' ? document : null) {
  if (typeof url !== 'string' || url.length === 0) return false;
  if (doc == null || typeof doc.createElement !== 'function') return false;
  try {
    const a = doc.createElement('a');
    a.href = url;
    a.download = String(filename ?? 'harvest-hollow.png');
    doc.body?.appendChild?.(a);
    a.click?.();
    a.remove?.();
    return true;
  } catch {
    return false;
  }
}
