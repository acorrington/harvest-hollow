/**
 * FieldNotesOverlay.js — M11 (Beacon Story), Q-188: the Field Notes journal card.
 *
 * A centred, scrollable DOM card (touch-friendly, >= 44px close targets) that renders the pure
 * model from `js/progression/fieldNotes.js` on every open: the valley's current mystery, the next
 * lead, the three Beacons' status, who you've met, and the recipes/lessons you know. Opened from
 * the pause menu's "Field Notes" row (touch + mouse) or the N hotkey; holds the engine paused under
 * `'notes'` and closes on Escape / N / tap outside / the X or Close button.
 *
 * DOM-safe factory like the other modal cards: without a real `document.body` (Node tests, the
 * stub document) it answers null and every shell call site optional-chains.
 *
 * @module render/FieldNotesOverlay
 */

/**
 * Builds the Field Notes overlay.
 *
 * @param {object} deps
 * @param {import('../../../engine/GameEngine.js').GameEngine} deps.engine the engine — held paused
 *   under `'notes'` while the card is up and read for raw keys
 * @param {() => object} deps.readNotes returns the `buildFieldNotes(...)` model at open time
 * @returns {{ root: HTMLElement, open: () => boolean, close: () => boolean, isOpen: () => boolean,
 *            destroy: () => void }|null}
 */
export function createFieldNotesOverlay({ engine, readNotes }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  /** @type {boolean} */
  let open_ = false;

  const root = document.createElement('div');
  root.className = 'hh-notes-root';
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(6,8,6,0.72)',
    zIndex: '58',
    padding: '12px',
    boxSizing: 'border-box',
    overflow: 'auto',
    userSelect: 'none',
    touchAction: 'auto',
  });

  const card = document.createElement('div');
  card.className = 'hh-notes-card';
  Object.assign(card.style, {
    width: 'min(620px, calc(100vw - 24px))',
    maxHeight: 'calc(100dvh - 24px)',
    overflowY: 'auto',
    boxSizing: 'border-box',
    padding: '16px 18px',
    background: 'rgba(14,18,13,0.98)',
    border: '1px solid rgba(240,230,214,0.28)',
    borderRadius: '10px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    boxShadow: '0 20px 60px rgba(0,0,0,.55)',
  });
  root.appendChild(card);

  // --- Header: title, subtitle, >= 44px close button -------------------------------------
  const head = document.createElement('div');
  Object.assign(head.style, {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '10px',
    marginBottom: '12px',
  });
  card.appendChild(head);

  const headingWrap = document.createElement('div');
  headingWrap.style.minWidth = '0';
  head.appendChild(headingWrap);

  const title = document.createElement('div');
  title.textContent = 'FIELD NOTES';
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '2px',
    fontSize: '15px',
    color: '#f0e6d6',
  });
  headingWrap.appendChild(title);

  const subtitle = document.createElement('div');
  Object.assign(subtitle.style, {
    marginTop: '4px',
    fontSize: '11px',
    color: '#e8c56a',
  });
  headingWrap.appendChild(subtitle);

  const closeX = document.createElement('button');
  closeX.type = 'button';
  closeX.textContent = 'X';
  closeX.setAttribute('aria-label', 'Close field notes');
  Object.assign(closeX.style, {
    minWidth: '44px',
    minHeight: '44px',
    flexShrink: '0',
    background: 'rgba(240,230,214,0.08)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '6px',
    color: '#e8dcc4',
    font: 'bold 15px ui-monospace, "Cascadia Mono", Consolas, monospace',
    cursor: 'pointer',
  });
  closeX.addEventListener('click', (event) => {
    event.stopPropagation();
    close();
  });
  head.appendChild(closeX);

  const body = document.createElement('div');
  body.style.display = 'flex';
  body.style.flexDirection = 'column';
  body.style.gap = '12px';
  card.appendChild(body);

  const foot = document.createElement('div');
  Object.assign(foot.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
    marginTop: '14px',
    flexWrap: 'wrap',
  });
  card.appendChild(foot);

  const hint = document.createElement('div');
  hint.textContent = 'Tap outside, press Esc or N to close';
  Object.assign(hint.style, { color: '#8f9aa5', fontSize: '11px' });
  foot.appendChild(hint);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  Object.assign(closeBtn.style, {
    minHeight: '44px',
    padding: '10px 16px',
    borderRadius: '8px',
    border: '1px solid #f0c878',
    background: '#e8b45a',
    color: '#20180c',
    font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace',
    cursor: 'pointer',
  });
  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    close();
  });
  foot.appendChild(closeBtn);

  document.body.appendChild(root);

  // --- Rendering helpers -----------------------------------------------------------------
  function addSection(model) {
    const section = document.createElement('section');
    Object.assign(section.style, {
      borderTop: '1px solid rgba(240,230,214,0.12)',
      paddingTop: '10px',
    });
    const h = document.createElement('div');
    h.textContent = model.heading.toUpperCase();
    Object.assign(h.style, {
      color: '#e8c56a',
      fontWeight: 'bold',
      fontSize: '11px',
      letterSpacing: '1.2px',
      marginBottom: '6px',
    });
    section.appendChild(h);
    body.appendChild(section);
    return section;
  }

  function addLine(parent, text, style = {}) {
    const div = document.createElement('div');
    div.textContent = text;
    Object.assign(div.style, { lineHeight: '1.5', ...style });
    parent.appendChild(div);
    return div;
  }

  function render() {
    const notes = typeof readNotes === 'function' ? readNotes() : null;
    body.textContent = '';
    if (notes == null) {
      subtitle.textContent = '';
      addLine(body, 'The notes are blank.', { color: '#9c8f7d' });
      return;
    }
    subtitle.textContent = notes.subtitle ?? '';

    // The Mystery
    const mystery = addSection(notes.mystery ?? { heading: 'The Mystery', lines: [] });
    for (const line of notes.mystery?.lines ?? []) addLine(mystery, line);

    // Next Lead
    const lead = addSection(notes.lead ?? { heading: 'Next Lead', text: '' });
    addLine(lead, notes.lead?.text ?? '', { color: '#f0e6d6' });

    // The Three Beacons
    const beacons = addSection(notes.beacons ?? { heading: 'The Three Beacons', rows: [] });
    for (const row of notes.beacons?.rows ?? []) {
      const line = document.createElement('div');
      Object.assign(line.style, { display: 'flex', gap: '8px', alignItems: 'baseline', lineHeight: '1.5' });
      const mark = document.createElement('span');
      mark.textContent = row.lit ? '●' : '○';
      Object.assign(mark.style, { color: row.lit ? '#7fc44f' : '#6b7280', flexShrink: '0' });
      line.appendChild(mark);
      const text = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = row.name;
      Object.assign(name.style, { color: row.lit ? '#f0e6d6' : '#cbbfae' });
      text.appendChild(name);
      if (row.detail) {
        const detail = document.createElement('span');
        detail.textContent = ` — ${row.detail}`;
        Object.assign(detail.style, { color: '#9c8f7d', fontSize: '12px' });
        text.appendChild(detail);
      }
      line.appendChild(text);
      beacons.appendChild(line);
    }

    // People Met — only the townsfolk you've actually met; a gentle pointer when none yet.
    const people = addSection(notes.people ?? { heading: 'People Met', rows: [] });
    const metPeople = (notes.people?.rows ?? []).filter((person) => person.met === true);
    if (metPeople.length === 0) {
      addLine(people, 'No one yet — the Crossroads is a good place to start.', { color: '#9c8f7d' });
    } else {
      for (const person of metPeople) {
        const line = document.createElement('div');
        Object.assign(line.style, { display: 'flex', gap: '8px', alignItems: 'baseline', lineHeight: '1.5' });
        const mark = document.createElement('span');
        mark.textContent = '●';
        Object.assign(mark.style, { color: '#7fc44f', flexShrink: '0' });
        line.appendChild(mark);
        const text = document.createElement('span');
        text.textContent = `${person.name} — ${person.role}`;
        Object.assign(text.style, { color: '#e8dcc4' });
        line.appendChild(text);
        people.appendChild(line);
      }
    }

    // Recipes & Lessons
    const recipes = addSection(notes.recipes ?? { heading: 'Recipes & Lessons', items: [] });
    const items = notes.recipes?.items ?? [];
    if (items.length === 0) {
      addLine(recipes, 'Nothing learned yet.', { color: '#9c8f7d' });
    } else {
      for (const item of items) addLine(recipes, `• ${item}`);
    }
  }

  // --- Lifecycle -------------------------------------------------------------------------
  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('notes');
    return true;
  }

  function open() {
    if (open_) close();
    render();
    open_ = true;
    root.style.display = 'flex';
    engine?.pause?.('notes');
    return true;
  }

  root.addEventListener('pointerdown', (event) => {
    if (event.target !== root) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    close();
  });
  card.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });

  const removeKeyListener = engine?.input?.addKeyListener?.((event) => {
    if (!open_) return false;
    event.preventDefault?.();
    const code = event.code;
    if (code === 'Escape' || code === 'KeyN' || code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
      close();
      return true;
    }
    return true; // swallow every other key while the notes are up
  }) ?? null;

  function destroy() {
    close();
    removeKeyListener?.();
    root.remove?.();
  }

  return {
    root,
    open,
    close,
    destroy,
    isOpen: () => open_,
  };
}
