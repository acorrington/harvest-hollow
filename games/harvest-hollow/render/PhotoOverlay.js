/**
 * PhotoOverlay.js — M15/M17 (Q-193, Q-195): Photo Mode / postcard frame.
 *
 * Shows the live postcard preview on a dark viewer card. Since M17 the injected `capture()`
 * returns the BAKED postcard PNG (cream border, dark mat, snapshot, title, caption and site/seed
 * footer — see PostcardComposer), so the modal is a pure dark photo-viewer: the baked postcard
 * image itself fills the frame, with no second cream card/frame/title/caption duplicated around
 * it. If capture is unavailable the viewer falls back to a gentle note + the plain title/caption.
 *
 * Buttons: Save PNG (downloads the baked postcard data URL under the caption filename), Close;
 * holds the engine paused under `'photo'`; closes on Escape / K / backdrop / Close (Enter/Space
 * activate a focused button and otherwise close). DOM-safe null without `document.body`.
 *
 * @module render/PhotoOverlay
 */
export function createPhotoOverlay({ engine, readCaption, capture }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  let open_ = false;
  let currentDataUrl = null;
  let currentCaption = { title: 'HARVEST HOLLOW', line: '', filename: 'harvest-hollow-postcard.png' };

  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(6,8,6,0.82)', zIndex: '63', padding: '12px', boxSizing: 'border-box',
    overflow: 'auto', userSelect: 'none', touchAction: 'auto',
  });
  root.className = 'hh-photo-root';

  // Dark photo-viewer shell (not a second cream postcard — the baked PNG is the postcard).
  const card = document.createElement('div');
  Object.assign(card.style, {
    width: 'min(740px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto',
    boxSizing: 'border-box', padding: '12px', background: 'rgba(12,15,12,0.94)',
    border: '1px solid rgba(240,230,214,0.22)', borderRadius: '10px',
    boxShadow: '0 24px 70px rgba(0,0,0,.7)', color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  const frame = document.createElement('div');
  Object.assign(frame.style, {
    background: '#0e120e', border: '1px solid rgba(240,230,214,0.14)', borderRadius: '8px',
    overflow: 'hidden', minHeight: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center',
  });
  card.appendChild(frame);

  const img = document.createElement('img');
  img.alt = 'Harvest Hollow postcard snapshot';
  Object.assign(img.style, { display: 'none', width: '100%', height: 'auto' });
  frame.appendChild(img);

  const fallback = document.createElement('div');
  fallback.textContent = 'Snapshot unavailable in this browser — but the view is worth remembering.';
  Object.assign(fallback.style, { display: 'none', padding: '26px 16px', color: '#cbbfae', textAlign: 'center' });
  frame.appendChild(fallback);

  // Plain caption shown only with the fallback note (the baked postcard carries its own).
  const meta = document.createElement('div');
  Object.assign(meta.style, { display: 'none', marginTop: '8px' });
  card.appendChild(meta);
  const title = document.createElement('div');
  Object.assign(title.style, { fontWeight: 'bold', letterSpacing: '2px', fontSize: '14px', color: '#f0e6d6' });
  meta.appendChild(title);
  const line = document.createElement('div');
  Object.assign(line.style, { marginTop: '3px', fontSize: '12px', color: '#b7ab9a' });
  meta.appendChild(line);

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' });
  card.appendChild(actions);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.textContent = 'Save PNG';
  Object.assign(saveBtn.style, {
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid #5a3d1f',
    background: '#e8b45a', color: '#20180c', font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  });
  saveBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (currentDataUrl == null) return;
    try {
      const a = document.createElement('a');
      a.href = currentDataUrl;
      a.download = currentCaption.filename;
      // Attach the anchor briefly for Firefox/Safari download reliability.
      document.body.appendChild(a);
      a.click?.();
      a.remove?.();
    } catch {
      // Download refused — the user can still long-press/save the image.
    }
  });
  actions.appendChild(saveBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  Object.assign(closeBtn.style, {
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid rgba(240,230,214,0.32)',
    background: 'rgba(240,230,214,0.08)', color: '#e8dcc4', font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  });
  closeBtn.addEventListener('click', (event) => { event.stopPropagation(); close(); });
  actions.appendChild(closeBtn);

  document.body.appendChild(root);

  function render() {
    currentCaption = (typeof readCaption === 'function' ? readCaption() : null)
      ?? { title: 'HARVEST HOLLOW', line: '', filename: 'harvest-hollow-postcard.png' };
    title.textContent = currentCaption.title;
    line.textContent = currentCaption.line;
    let url = null;
    try {
      url = typeof capture === 'function' ? capture() : null;
    } catch {
      url = null;
    }
    currentDataUrl = typeof url === 'string' && url.length > 0 ? url : null;
    if (currentDataUrl != null) {
      img.src = currentDataUrl;
      img.style.display = 'block';
      img.alt = `Harvest Hollow postcard — ${currentCaption.line || currentCaption.title}`;
      fallback.style.display = 'none';
      meta.style.display = 'none';
      saveBtn.disabled = false;
      saveBtn.style.opacity = '';
    } else {
      img.style.display = 'none';
      fallback.style.display = 'block';
      meta.style.display = 'block';
      saveBtn.disabled = true;
      saveBtn.style.opacity = '0.5';
    }
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('photo');
    return true;
  }

  function open() {
    if (open_) close();
    render();
    open_ = true;
    root.style.display = 'flex';
    engine?.pause?.('photo');
    return true;
  }

  root.addEventListener('pointerdown', (event) => {
    if (event.target !== root) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    close();
  });
  card.addEventListener('pointerdown', (event) => { event.stopPropagation(); });

  const removeKeyListener = engine?.input?.addKeyListener?.((event) => {
    if (!open_) return false;
    const code = event.code;
    // Let Enter/Space activate a focused viewer button (Save PNG / Close); Escape/K always close.
    const activeTag = typeof document !== 'undefined' && document.activeElement != null
      ? String(document.activeElement.tagName ?? '').toUpperCase() : '';
    const onButton = activeTag === 'BUTTON' || activeTag === 'A';
    if (code === 'Escape' || code === 'KeyK' || ((code === 'Enter' || code === 'NumpadEnter' || code === 'Space') && !onButton)) {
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
    dataUrl: () => currentDataUrl,
    caption: () => ({ ...currentCaption }),
  };
}
