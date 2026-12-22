/**
 * NightStripComposer.js — M17 (Q-195): bakes the 4-panel Night Strip into one shareable PNG.
 *
 * The Morning Report card shows the four auto-captured night thumbnails (Dusk / 22:00 / 00:30 /
 * Dawn); "Save Night Strip" calls this composer to lay them out as a cream 2×2 contact sheet with
 * the night's title, grade stamp, panel labels/captions and a site + seed footer, then hands the
 * data URL to `downloadDataUrl`. DOM/canvas-shell only; headless returns null.
 *
 * @module render/NightStripComposer
 */
import { downloadDataUrl } from './PostcardComposer.js';

/** Layout constants (exported for tests). */
export const NIGHT_STRIP_LAYOUT = Object.freeze({
  width: 720,
  pad: 16,
  gap: 10,
  headerHeight: 66,
  imageHeight: 188,
  labelHeight: 38,
  footerHeight: 24,
  cols: 2,
  cream: '#f4ead8',
  ink: '#2a2118',
  subInk: '#6b543a',
  cell: '#1a1612',
  cellBar: '#241d17',
  barInk: '#e8dcc4',
  footerInk: '#8a745a',
});

/** Stamp colours by Morning Report tone. */
export const STRIP_STAMP_COLORS = Object.freeze({
  calm: '#6b7f72',
  good: '#4f7a45',
  warning: '#b06a1f',
  danger: '#a53a2a',
});

/**
 * Compose the Night Strip PNG.
 *
 * @param {object} options
 * @param {Document} [options.document]
 * @param {Array<{ label?: string, caption?: string, image?: object|null }>} [options.panels] four panels in order
 * @param {string} [options.title='HARVEST HOLLOW']
 * @param {string} [options.subtitle]
 * @param {string} [options.stamp]
 * @param {string} [options.stampColor]
 * @param {string} [options.footerLeft='harvest-hollow.onrender.com']
 * @param {string} [options.footerRight]
 * @returns {string|null} a `data:image/png` URL, or null when canvas composition is unavailable
 */
export function composeNightStrip({
  document: doc = typeof document !== 'undefined' ? document : null,
  panels = [],
  title = 'HARVEST HOLLOW',
  subtitle = '',
  stamp = '',
  stampColor = STRIP_STAMP_COLORS.calm,
  footerLeft = 'harvest-hollow.onrender.com',
  footerRight = '',
} = {}) {
  if (doc == null || typeof doc.createElement !== 'function') return null;
  try {
    const L = NIGHT_STRIP_LAYOUT;
    const cellW = Math.round((L.width - L.pad * 2 - L.gap * (L.cols - 1)) / L.cols);
    const cellH = L.imageHeight + L.labelHeight;
    const gridTop = L.pad + L.headerHeight;
    const rows = Math.ceil(Math.max(1, panels.length) / L.cols);
    const gridHeight = rows * cellH + Math.max(0, rows - 1) * L.gap;
    const height = gridTop + gridHeight + L.footerHeight + L.pad;

    const canvas = doc.createElement('canvas');
    canvas.width = L.width;
    canvas.height = height;
    const ctx = canvas.getContext?.('2d');
    if (ctx == null || typeof ctx.fillRect !== 'function') return null;

    const mono = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = L.cream;
    ctx.fillRect(0, 0, L.width, height);

    // Header.
    ctx.textAlign = 'left';
    ctx.fillStyle = L.ink;
    ctx.font = `bold 20px ${mono}`;
    ctx.fillText(String(title ?? 'HARVEST HOLLOW'), L.pad, L.pad + 22);
    if (typeof subtitle === 'string' && subtitle.length > 0) {
      ctx.fillStyle = L.subInk;
      ctx.font = `12px ${mono}`;
      ctx.fillText(subtitle, L.pad, L.pad + 42);
    }
    if (typeof stamp === 'string' && stamp.length > 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = stampColor;
      ctx.font = `bold 12px ${mono}`;
      ctx.fillText(stamp, L.width - L.pad, L.pad + 42);
      ctx.textAlign = 'left';
    }

    // 2×2 contact sheet.
    for (let i = 0; i < Math.max(panels.length, 4); i++) {
      const panel = panels[i] ?? null;
      const col = i % L.cols;
      const row = Math.floor(i / L.cols);
      if (row >= rows) break;
      const x = L.pad + col * (cellW + L.gap);
      const y = gridTop + row * (cellH + L.gap);
      ctx.fillStyle = L.cell;
      ctx.fillRect(x, y, cellW, cellH);
      const imgX = x + 4;
      const imgY = y + 4;
      const imgW = cellW - 8;
      const imgH = L.imageHeight - 8;
      if (panel != null && panel.image != null && typeof ctx.drawImage === 'function') {
        if ('imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false;
        ctx.drawImage(panel.image, imgX, imgY, imgW, imgH);
      } else {
        // Placeholder cell: a quiet dashed-feel bar so a missing shot still reads as a panel.
        ctx.fillStyle = 'rgba(240,230,214,0.06)';
        ctx.fillRect(imgX + 12, imgY + imgH / 2 - 1, imgW - 24, 2);
      }
      // Label bar.
      ctx.fillStyle = L.cellBar;
      ctx.fillRect(x, y + L.imageHeight, cellW, L.labelHeight);
      ctx.textAlign = 'left';
      ctx.fillStyle = L.barInk;
      ctx.font = `bold 12px ${mono}`;
      ctx.fillText(String(panel?.label ?? ''), x + 10, y + L.imageHeight + 16);
      ctx.fillStyle = '#a99c88';
      ctx.font = `11px ${mono}`;
      ctx.fillText(String(panel?.caption ?? ''), x + 10, y + L.imageHeight + 31);
    }

    // Footer.
    ctx.fillStyle = L.footerInk;
    ctx.font = `11px ${mono}`;
    const footY = height - L.pad;
    ctx.textAlign = 'left';
    ctx.fillText(footerLeft, L.pad, footY);
    if (typeof footerRight === 'string' && footerRight.length > 0) {
      ctx.textAlign = 'right';
      ctx.fillText(footerRight, L.width - L.pad, footY);
      ctx.textAlign = 'left';
    }

    const url = typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : null;
    return typeof url === 'string' && url.length > 0 ? url : null;
  } catch {
    return null;
  }
}

/**
 * Compose and download the Night Strip (used by the Morning Report card's Save button).
 * @param {object} report a Morning Report with `strip`, `nightNumber`, `day`, `stamp`, `tone`, `title`
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {string} [options.footerRight]
 * @returns {boolean} true when a download was triggered
 */
export function saveNightStrip(report, { document: doc = typeof document !== 'undefined' ? document : null, footerRight = '' } = {}) {
  if (report == null || !Array.isArray(report.strip) || report.strip.length === 0) return false;
  const url = composeNightStrip({
    document: doc,
    panels: report.strip,
    title: 'HARVEST HOLLOW — NIGHT STRIP',
    subtitle: `Night ${report.nightNumber ?? 1} · ${report.nightLabel ?? 'Night'} · Day ${report.day ?? 1}`,
    stamp: report.stamp ?? '',
    stampColor: STRIP_STAMP_COLORS[report.tone] ?? STRIP_STAMP_COLORS.calm,
    footerRight: footerRight || `seed ${report.seed ?? ''}`.trim(),
  });
  if (url == null) return false;
  const night = Number(report.nightNumber) || 1;
  const day = Number(report.day) || 1;
  return downloadDataUrl(url, `harvest-hollow-night-strip-day-${day}-night-${night}.png`, doc);
}
