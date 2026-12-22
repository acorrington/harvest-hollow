/**
 * ColdOpenOverlay.js — M17 (Q-195): the tiny DOM touch affordance for the playable cold open.
 *
 * The ColdOpenLayer draws the scene, captions, prompts and hold bar on the canvas. This overlay
 * adds exactly one real button — a 44px "Skip ▸" in the top-right corner — so touch players can
 * bail out without a keyboard (the canvas itself is the hold surface). DOM-safe: returns null
 * without `document.body` (headless tests / engine stub), and every call site optional-chains.
 *
 * @module render/ColdOpenOverlay
 */

/**
 * @param {object} deps
 * @param {() => void} deps.onSkip called when the Skip button is pressed
 * @returns {{ root: object, open: () => void, close: () => void, isOpen: () => boolean, destroy: () => void }|null}
 */
export function createColdOpenOverlay({ onSkip } = {}) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  let open_ = false;
  const root = document.createElement('div');
  root.className = 'hh-coldopen-root';
  Object.assign(root.style, {
    position: 'fixed', inset: '0', display: 'none', zIndex: '64', pointerEvents: 'none',
  });

  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'hh-coldopen-skip';
  skip.textContent = 'Skip ▸';
  skip.setAttribute('aria-label', 'Skip the prologue');
  Object.assign(skip.style, {
    position: 'absolute', top: 'calc(10px + env(safe-area-inset-top, 0px))',
    right: 'calc(12px + env(safe-area-inset-right, 0px))',
    minHeight: '44px', minWidth: '72px', padding: '10px 14px', borderRadius: '8px',
    border: '1px solid rgba(240,230,214,0.32)', background: 'rgba(14,18,13,0.72)', color: '#e8dcc4',
    font: 'bold 12px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
    pointerEvents: 'auto', touchAction: 'manipulation', userSelect: 'none',
  });
  skip.addEventListener('click', (event) => {
    event.stopPropagation?.();
    event.preventDefault?.();
    if (open_) onSkip?.();
  });
  root.appendChild(skip);
  document.body.appendChild(root);

  function open() {
    if (open_) return false;
    open_ = true;
    root.style.display = 'block';
    return true;
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    return true;
  }

  function destroy() {
    open_ = false;
    root.remove?.();
  }

  return { root, open, close, isOpen: () => open_, destroy };
}
