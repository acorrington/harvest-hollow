/**
 * PhotoOverlay.js — M15 (Q-193): Photo Mode / postcard frame.
 *
 * A centred DOM postcard card showing a snapshot of the live game canvas (`canvas.toDataURL`)
 * inside a warm cream postcard border, captioned with the pure `postcardCaption` line
 * ("Autumn 1 · 6:00 AM · The Valley"). Buttons: Save PNG (download the data URL) and Close; holds
 * the engine paused under `'photo'`; closes on Escape / K / backdrop / Close. DOM-safe null
 * without `document.body`; a canvas without `toDataURL` shows a gentle fallback note instead of
 * throwing.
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
    background: 'rgba(6,8,6,0.78)', zIndex: '63', padding: '12px', boxSizing: 'border-box',
    overflow: 'auto', userSelect: 'none', touchAction: 'auto',
  });
  root.className = 'hh-photo-root';

  const card = document.createElement('div');
  Object.assign(card.style, {
    width: 'min(720px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto',
    boxSizing: 'border-box', padding: '14px', background: '#f4ead8', color: '#2a2118',
    border: '1px solid rgba(60,44,26,0.4)', borderRadius: '8px',
    boxShadow: '0 24px 70px rgba(0,0,0,.65)', font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  const frame = document.createElement('div');
  Object.assign(frame.style, {
    background: '#1a1612', border: '6px solid #fffaf0', borderRadius: '4px', overflow: 'hidden',
    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.2)', minHeight: '120px',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  });
  card.appendChild(frame);

  const img = document.createElement('img');
  img.alt = 'Harvest Hollow postcard snapshot';
  Object.assign(img.style, { display: 'block', width: '100%', height: 'auto', imageRendering: 'pixelated' });
  frame.appendChild(img);

  const fallback = document.createElement('div');
  fallback.textContent = 'Snapshot unavailable in this browser — but the view is worth remembering.';
  Object.assign(fallback.style, { display: 'none', padding: '26px 16px', color: '#cbbfae', textAlign: 'center' });
  frame.appendChild(fallback);

  const title = document.createElement('div');
  Object.assign(title.style, { marginTop: '10px', fontWeight: 'bold', letterSpacing: '2px', fontSize: '15px', color: '#5a3d1f' });
  card.appendChild(title);

  const line = document.createElement('div');
  Object.assign(line.style, { marginTop: '3px', fontSize: '12px', color: '#6b543a' });
  card.appendChild(line);

  const actions = document.createElement('div');
  Object.assign(actions.style, { display: 'flex', gap: '10px', marginTop: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' });
  card.appendChild(actions);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.textContent = 'Save PNG';
  Object.assign(saveBtn.style, {
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid #5a3d1f',
    background: '#5a3d1f', color: '#fff6e4', font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  });
  saveBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (currentDataUrl == null) return;
    try {
      const a = document.createElement('a');
      a.href = currentDataUrl;
      a.download = currentCaption.filename;
      // M15 review fix: attach the anchor briefly for Firefox/Safari download reliability.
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
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid #8a745a',
    background: '#efe2c8', color: '#2a2118', font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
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
      fallback.style.display = 'none';
      saveBtn.disabled = false;
      saveBtn.style.opacity = '';
    } else {
      img.style.display = 'none';
      fallback.style.display = 'block';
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
    // M15 review fix: let Enter/Space activate a focused postcard button (Save PNG) instead of
    // closing the card; Escape/K always close.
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
