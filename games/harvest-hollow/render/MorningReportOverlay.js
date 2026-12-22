/**
 * MorningReportOverlay.js — M17 (Q-195): the dawn tally card ("one more day" receipt).
 *
 * Shown once at the morning reveal after a night that actually happened (the shell opens it with
 * the pure `morningReportFor(...)` result + the 4-panel Night Strip previews): the night's grade
 * stamp, the rows (crops blighted/lost, torches snuffed, night things turned back, close calls,
 * goods shipped), notes, a 2×2 Night Strip preview grid and two buttons — `Save Night Strip`
 * (bakes the 4-panel PNG via NightStripComposer) and `Start the Day` (primary).
 *
 * Holds the engine paused under `'report'`; closes on Start the Day, button, backdrop, Escape /
 * Enter / Space while open. DOM-safe: null without `document.body`, so headless runs never pause.
 *
 * @module render/MorningReportOverlay
 */
import { saveNightStrip } from './NightStripComposer.js';

/**
 * @param {object} deps
 * @param {object} deps.engine the running engine (`pause`/`resume` under `'report'`, key listener)
 * @param {(report: object) => boolean} [deps.onSaveStrip] override the Save Night Strip action
 * @returns {{ root: object, open: (report: object) => boolean, close: () => void,
 *   isOpen: () => boolean, report: () => object|null, destroy: () => void }|null}
 */
export function createMorningReportOverlay({ engine, onSaveStrip = null } = {}) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  let open_ = false;
  let current = null;

  const root = document.createElement('div');
  root.className = 'hh-report-root';
  Object.assign(root.style, {
    position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(6,8,6,0.72)', zIndex: '58', padding: '12px', boxSizing: 'border-box',
    overflow: 'auto', userSelect: 'none', pointerEvents: 'auto',
  });

  const card = document.createElement('div');
  card.className = 'hh-report-card';
  Object.assign(card.style, {
    width: 'min(620px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto',
    boxSizing: 'border-box', padding: '16px 18px', background: 'rgba(16,20,15,0.98)',
    color: '#e8dcc4', border: '1px solid rgba(240,230,214,0.28)', borderRadius: '10px',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    boxShadow: '0 24px 70px rgba(0,0,0,.65)',
  });
  root.appendChild(card);

  const header = document.createElement('div');
  Object.assign(header.style, { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', marginBottom: '10px' });
  card.appendChild(header);

  const heading = document.createElement('div');
  header.appendChild(heading);
  const titleEl = document.createElement('div');
  Object.assign(titleEl.style, { fontWeight: 'bold', fontSize: '16px', letterSpacing: '1px', color: '#f4ead8' });
  heading.appendChild(titleEl);
  const subEl = document.createElement('div');
  Object.assign(subEl.style, { marginTop: '3px', fontSize: '11px', color: '#a99c88' });
  heading.appendChild(subEl);
  const stampEl = document.createElement('div');
  Object.assign(stampEl.style, {
    padding: '5px 9px', borderRadius: '6px', border: '1px solid currentColor',
    fontSize: '10px', fontWeight: 'bold', letterSpacing: '1px', whiteSpace: 'nowrap',
  });
  header.appendChild(stampEl);

  const rowsEl = document.createElement('div');
  Object.assign(rowsEl.style, {
    display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px', padding: '8px 10px',
    background: 'rgba(240,230,214,0.05)', border: '1px solid rgba(240,230,214,0.12)', borderRadius: '8px',
  });
  card.appendChild(rowsEl);

  const notesEl = document.createElement('div');
  Object.assign(notesEl.style, { marginTop: '8px', color: '#c9bda8', fontSize: '12px', lineHeight: '1.5' });
  card.appendChild(notesEl);

  const stripTitle = document.createElement('div');
  Object.assign(stripTitle.style, { marginTop: '12px', fontSize: '11px', fontWeight: 'bold', letterSpacing: '1px', color: '#e8b45a' });
  stripTitle.textContent = 'NIGHT STRIP';
  card.appendChild(stripTitle);

  const stripEl = document.createElement('div');
  Object.assign(stripEl.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' });
  card.appendChild(stripEl);

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px', justifyContent: 'flex-end' });
  card.appendChild(actions);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.textContent = 'Save Night Strip';
  Object.assign(saveBtn.style, {
    minHeight: '44px', padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(240,230,214,0.3)',
    background: 'rgba(240,230,214,0.08)', color: '#e8dcc4', font: 'bold 12px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  });
  actions.appendChild(saveBtn);

  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.textContent = 'Start the Day';
  Object.assign(startBtn.style, {
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid #f0c878',
    background: '#e8b45a', color: '#20180c', font: 'bold 12px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  });
  actions.appendChild(startBtn);

  document.body.appendChild(root);

  const TONE_COLORS = { calm: '#9fb4a6', good: '#8fc47a', warning: '#f0a24a', danger: '#ff8a6b' };

  function saveStrip() {
    if (current == null) return false;
    const result = typeof onSaveStrip === 'function'
      ? onSaveStrip(current)
      : saveNightStrip(current, { document, footerRight: current.footerRight ?? '' });
    if (result === true) {
      saveBtn.textContent = 'Saved ✓';
      saveBtn.disabled = true;
    }
    return result;
  }

  function render(report) {
    current = report;
    titleEl.textContent = report.title ?? 'Morning Report';
    subEl.textContent = report.subtitle ?? '';
    const toneColor = TONE_COLORS[report.tone] ?? TONE_COLORS.calm;
    stampEl.textContent = report.stamp ?? report.grade ?? '';
    stampEl.style.color = toneColor;

    rowsEl.textContent = '';
    for (const row of Array.isArray(report.rows) ? report.rows : []) {
      const label = document.createElement('div');
      label.textContent = row.label;
      label.style.color = '#c9bda8';
      const value = document.createElement('div');
      value.textContent = String(row.value);
      value.style.fontWeight = 'bold';
      value.style.textAlign = 'right';
      value.style.color = row.value === 0 || row.value === '0g' ? '#8a8274' : '#f4ead8';
      rowsEl.appendChild(label);
      rowsEl.appendChild(value);
    }
    notesEl.textContent = Array.isArray(report.notes) && report.notes.length > 0 ? report.notes.join(' ') : '';
    notesEl.style.display = notesEl.textContent.length > 0 ? 'block' : 'none';

    stripEl.textContent = '';
    const panels = Array.isArray(report.strip) ? report.strip : [];
    let anyPreview = false;
    for (const panel of panels) {
      const cell = document.createElement('div');
      Object.assign(cell.style, {
        background: '#0e120e', border: '1px solid rgba(240,230,214,0.14)', borderRadius: '6px', overflow: 'hidden',
      });
      const frame = document.createElement('div');
      Object.assign(frame.style, {
        aspectRatio: '16 / 9', background: '#111612', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#5f665e', fontSize: '11px',
      });
      if (typeof panel.preview === 'string' && panel.preview.length > 0) {
        anyPreview = true;
        const img = document.createElement('img');
        img.src = panel.preview;
        img.alt = `${panel.label ?? 'Night'} — ${panel.caption ?? 'Night Strip panel'}`;
        Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'cover', display: 'block' });
        frame.appendChild(img);
      } else {
        frame.textContent = 'no shot';
      }
      cell.appendChild(frame);
      const bar = document.createElement('div');
      Object.assign(bar.style, { padding: '4px 7px 5px', background: '#171b16' });
      const lab = document.createElement('div');
      lab.textContent = `${panel.label ?? ''} · ${panel.caption ?? ''}`;
      Object.assign(lab.style, { fontSize: '10px', color: '#cfc3ad', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
      bar.appendChild(lab);
      cell.appendChild(bar);
      stripEl.appendChild(cell);
    }
    stripEl.style.display = panels.length > 0 ? 'grid' : 'none';
    stripTitle.style.display = panels.length > 0 ? 'block' : 'none';
    saveBtn.style.display = panels.length > 0 ? '' : 'none';
    saveBtn.disabled = !anyPreview;
    saveBtn.style.opacity = anyPreview ? '' : '0.45';
    saveBtn.textContent = 'Save Night Strip';
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('report');
    return true;
  }

  function open(report) {
    if (report == null || typeof report !== 'object') return false;
    render(report);
    open_ = true;
    root.style.display = 'flex';
    engine?.pause?.('report');
    return true;
  }

  startBtn.addEventListener('click', (event) => { event.stopPropagation?.(); close(); });
  saveBtn.addEventListener('click', (event) => { event.stopPropagation?.(); if (!saveBtn.disabled) saveStrip(); });
  root.addEventListener('pointerdown', (event) => {
    if (event.target !== root) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    close();
  });
  card.addEventListener('pointerdown', (event) => { event.stopPropagation?.(); });

  const removeKeyListener = engine?.input?.addKeyListener?.((event) => {
    if (!open_) return false;
    const code = event.code;
    // M17 review fix: keep Tab focus navigation and focused-button Enter/Space activation working
    // (same rule as PhotoOverlay); only the close keys preventDefault, and hotkeys behind the card
    // are still swallowed by returning true.
    const activeTag = typeof document !== 'undefined' && document.activeElement != null
      ? String(document.activeElement.tagName ?? '').toUpperCase() : '';
    const onButton = activeTag === 'BUTTON' || activeTag === 'A';
    if (code === 'Escape' || code === 'KeyE' || ((code === 'Enter' || code === 'NumpadEnter' || code === 'Space') && !onButton)) {
      event.preventDefault?.();
      close();
      return true;
    }
    return true;
  }) ?? null;

  function destroy() {
    close();
    removeKeyListener?.();
    root.remove?.();
  }

  return {
    root, open, close, destroy,
    isOpen: () => open_,
    report: () => current,
  };
}
