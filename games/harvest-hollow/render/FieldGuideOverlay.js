/**
 * FieldGuideOverlay.js — Q-191: the in-game Harvest Hollow · Field Guide — The Hollow's Monsters.
 *
 * The web page `docs/monster-guide.html` distilled into a centred, scrollable DOM card driven by
 * the pure `js/codex/monsterGuide.js` data. Opened from the pause menu's Field Guide row or the
 * L hotkey; pauses the engine under `'guide'`. Tabs: Overview + the five monsters; ArrowLeft /
 * ArrowRight cycle tabs, Escape / L / tap outside / X / Close closes the card. Every tab target
 * and close control is >= 44px for touch. Uses the generated monster_anim.png sheet when present
 * with a colour-graded fallback glow, so a missing asset never breaks the card.
 *
 * DOM-safe factory like the other modals: returns null without `document.body`.
 *
 * @module render/FieldGuideOverlay
 */
import {
  MONSTER_GUIDE, MONSTER_GUIDE_IDS, FIELD_GUIDE_STATS, FIELD_GUIDE_GLANCE,
  FIELD_GUIDE_MINE_ROSTER, FIELD_GUIDE_SWORDS, FIELD_GUIDE_TIPS, FIELD_GUIDE_LIGHT_TIPS,
  monsterGuideEntry,
} from '../../../js/codex/monsterGuide.js';

const TAB_IDS = Object.freeze(['overview', ...MONSTER_GUIDE_IDS]);

/** @param {string} tag @param {object} [style] @param {string} [text] */
function el(tag, style = {}, text = undefined) {
  const node = document.createElement(tag);
  if (tag === 'button') node.type = 'button';
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {object} deps
 * @param {import('../../../engine/GameEngine.js').GameEngine} deps.engine
 * @returns {{ root: HTMLElement, open: (tab?: string) => boolean, close: () => boolean,
 *   isOpen: () => boolean, currentTab: () => string, setTab: (tab: string) => boolean,
 *   destroy: () => void }|null}
 */
export function createFieldGuideOverlay({ engine }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  let open_ = false;
  let activeTab = 'overview';

  const root = el('div', {
    position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(6,8,6,0.76)', zIndex: '61', padding: '12px', boxSizing: 'border-box',
    overflow: 'auto', userSelect: 'none', touchAction: 'auto',
  });
  root.className = 'hh-guide-root';

  const card = el('div', {
    width: 'min(760px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 24px)', boxSizing: 'border-box',
    display: 'flex', flexDirection: 'column', padding: '14px 16px',
    background: 'rgba(14,18,13,0.98)', border: '1px solid rgba(240,230,214,0.28)', borderRadius: '10px',
    color: '#e8dcc4', font: '13px/1.45 ui-monospace, "Cascadia Mono", Consolas, monospace',
    boxShadow: '0 20px 60px rgba(0,0,0,.6)',
  });
  root.appendChild(card);

  // Header
  const head = el('div', { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', marginBottom: '8px' });
  card.appendChild(head);
  const titles = el('div', { minWidth: '0' });
  head.appendChild(titles);
  titles.appendChild(el('div', { fontWeight: 'bold', letterSpacing: '2px', fontSize: '15px', color: '#f0e6d6' }, 'FIELD GUIDE'));
  titles.appendChild(el('div', { marginTop: '3px', fontSize: '11px', color: '#e8c56a' }, 'Harvest Hollow · The Hollow’s Monsters'));
  const closeX = el('button', {
    minWidth: '44px', minHeight: '44px', flexShrink: '0', background: 'rgba(240,230,214,0.08)',
    border: '1px solid rgba(240,230,214,0.25)', borderRadius: '6px', color: '#e8dcc4',
    font: 'bold 15px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  }, 'X');
  closeX.setAttribute('aria-label', 'Close field guide');
  closeX.addEventListener('click', (event) => { event.stopPropagation(); close(); });
  head.appendChild(closeX);

  // Tabs
  const tabBar = el('div', { display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' });
  card.appendChild(tabBar);
  const tabButtons = new Map();
  function makeTab(id, label) {
    const btn = el('button', {
      minHeight: '44px', padding: '8px 10px', borderRadius: '6px', cursor: 'pointer',
      border: '1px solid rgba(240,230,214,0.22)', background: 'rgba(240,230,214,0.06)',
      color: '#cbbfae', font: 'bold 11px ui-monospace, "Cascadia Mono", Consolas, monospace',
    }, label);
    btn.dataset.tab = id;
    btn.addEventListener('click', (event) => { event.stopPropagation(); setTab(id); });
    tabBar.appendChild(btn);
    tabButtons.set(id, btn);
  }
  makeTab('overview', 'Overview');
  for (const m of MONSTER_GUIDE) makeTab(m.id, m.name);

  // Scrollable content
  const content = el('div', { overflowY: 'auto', minHeight: '0', flex: '1 1 auto', paddingRight: '2px' });
  card.appendChild(content);

  const foot = el('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginTop: '10px', flexWrap: 'wrap' });
  card.appendChild(foot);
  foot.appendChild(el('div', { color: '#8f9aa5', fontSize: '11px' }, 'Tap a tab · ←/→ cycles · Esc or L closes'));
  const closeBtn = el('button', {
    minHeight: '44px', padding: '10px 16px', borderRadius: '8px', border: '1px solid #f0c878',
    background: '#e8b45a', color: '#20180c', font: 'bold 13px ui-monospace, "Cascadia Mono", Consolas, monospace', cursor: 'pointer',
  }, 'Close');
  closeBtn.addEventListener('click', (event) => { event.stopPropagation(); close(); });
  foot.appendChild(closeBtn);
  document.body.appendChild(root);

  function section(title) {
    const wrap = el('div', { borderTop: '1px solid rgba(240,230,214,0.12)', paddingTop: '9px', marginTop: '9px' });
    wrap.appendChild(el('div', { color: '#e8c56a', fontWeight: 'bold', fontSize: '11px', letterSpacing: '1.2px', marginBottom: '5px' }, title.toUpperCase()));
    return wrap;
  }
  function para(parent, text, style = {}) {
    const p = el('div', { lineHeight: '1.5', ...style }, text);
    parent.appendChild(p);
    return p;
  }
  function list(parent, items, bullet = '•') {
    for (const text of items) {
      const row = el('div', { display: 'flex', gap: '6px', lineHeight: '1.5', margin: '2px 0' });
      row.appendChild(el('span', { color: '#e8c56a', flexShrink: '0' }, bullet));
      row.appendChild(el('span', {}, text));
      parent.appendChild(row);
    }
  }
  function pill(text, background = '#223044', color = '#e8dcc4') {
    return el('span', {
      display: 'inline-block', borderRadius: '999px', padding: '1px 8px', fontSize: '11px', fontWeight: 'bold',
      margin: '2px 4px 2px 0', background, color,
    }, text);
  }
  function table(headers, rows, style = {}) {
    const wrap = el('div', { overflowX: 'auto' });
    const t = el('table', { width: '100%', borderCollapse: 'collapse', fontSize: '12px', ...style });
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of headers) hr.appendChild(el('th', { textAlign: 'left', padding: '5px 6px', color: '#e8c56a', borderBottom: '1px solid rgba(240,230,214,0.2)', fontSize: '11px' }, h));
    thead.appendChild(hr);
    t.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const cell of row) tr.appendChild(el('td', { padding: '5px 6px', borderBottom: '1px solid rgba(240,230,214,0.08)', verticalAlign: 'top' }, String(cell)));
      tbody.appendChild(tr);
    }
    t.appendChild(tbody);
    wrap.appendChild(t);
    return wrap;
  }

  function renderOverview() {
    const stats = el('div', { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginBottom: '10px' });
    for (const s of FIELD_GUIDE_STATS) {
      const box = el('div', { background: 'rgba(240,230,214,0.05)', border: '1px solid rgba(240,230,214,0.14)', borderRadius: '8px', padding: '8px 10px' });
      box.appendChild(el('div', { color: '#e8b45a', fontWeight: 'bold', fontSize: '15px' }, s.value));
      box.appendChild(el('div', { color: '#9c8f7d', fontSize: '11px' }, s.label));
      stats.appendChild(box);
    }
    content.appendChild(stats);
    content.appendChild(el('div', { color: '#e8c56a', fontWeight: 'bold', fontSize: '11px', letterSpacing: '1.2px', margin: '8px 0 4px' }, 'AT A GLANCE'));
    content.appendChild(table(
      ['Monster', 'HP', 'Hit', 'Speed', 'Where', 'Kill with'],
      FIELD_GUIDE_GLANCE.map((r) => [r.monster, r.hp, r.hit, r.speed, r.where, r.kill]),
    ));
    const mine = section('Mine floor roster');
    for (const r of FIELD_GUIDE_MINE_ROSTER) {
      const line = el('div', { display: 'flex', gap: '8px', margin: '3px 0' });
      line.appendChild(el('strong', { color: '#e8c56a', minWidth: '46px', flexShrink: '0' }, r.floors));
      line.appendChild(el('span', {}, r.body));
      mine.appendChild(line);
    }
    content.appendChild(mine);
    const swords = section('Swords, hits, and staying alive');
    swords.appendChild(table(
      ['Sword', 'Dmg', 'How to get it', 'Crawler', 'Wisp', 'Hollowed', 'Dweller', 'Wailer'],
      FIELD_GUIDE_SWORDS.map((r) => [r.sword, r.damage, r.how, ...r.hits]),
    ));
    content.appendChild(swords);
    const basics = section('Combat basics');
    list(basics, FIELD_GUIDE_TIPS);
    content.appendChild(basics);
    const light = section('Light & safety cheat-sheet');
    list(light, FIELD_GUIDE_LIGHT_TIPS);
    content.appendChild(light);
  }

  function renderMonster(entry) {
    const headRow = el('div', { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' });
    content.appendChild(headRow);
    const portrait = el('div', {
      width: '96px', height: '96px', flex: '0 0 96px', borderRadius: '12px',
      border: '1px solid rgba(240,230,214,0.22)', overflow: 'hidden', position: 'relative',
      background: 'radial-gradient(circle at 50% 55%, #2a3b4e 0, #0c131c 72%)',
    });
    const sprite = el('div', {
      width: '96px', height: '96px', backgroundImage: "url('games/harvest-hollow/assets/monster_anim.png')",
      backgroundRepeat: 'no-repeat', backgroundSize: '384px 576px',
      backgroundPosition: `0 ${entry.spriteY / 2}px`, imageRendering: 'pixelated',
    });
    sprite.setAttribute('role', 'img');
    sprite.setAttribute('aria-label', `${entry.name} sprite`);
    portrait.appendChild(sprite);
    headRow.appendChild(portrait);
    const info = el('div', { flex: '1', minWidth: '180px' });
    headRow.appendChild(info);
    const nameLine = el('div', { fontSize: '18px', fontWeight: 'bold', color: '#f0e6d6' }, entry.name);
    nameLine.appendChild(el('span', { color: '#9c8f7d', fontWeight: '400', fontSize: '13px' }, ` · ${entry.role}`));
    info.appendChild(nameLine);
    const tagWrap = el('div', { margin: '5px 0 6px' });
    for (const tag of entry.tags) tagWrap.appendChild(pill(tag, '#223044', '#e8dcc4'));
    info.appendChild(tagWrap);
    para(info, entry.tagline, { color: '#cbbfae', fontStyle: 'italic' });
    const hits = section('Your sword against it');
    hits.appendChild(table(['Sword', 'Hits to kill'], [
      ['Rusty Sword (8)', entry.hits.rusty],
      ['Steel Sword (18)', entry.hits.steel],
      ['Warded Sword (30 · warded)', entry.hits.warded],
    ]));
    content.appendChild(hits);
    const where = section('Where it spawns');
    list(where, entry.where);
    content.appendChild(where);
    const caps = section('Capabilities');
    list(caps, entry.capabilities);
    content.appendChild(caps);
    const tips = section('How to kill it');
    list(tips, entry.tips);
    content.appendChild(tips);
    const drops = section('Drops');
    para(drops, entry.drops, { color: '#cbbfae' });
    content.appendChild(drops);
  }

  function syncTabs() {
    for (const [id, btn] of tabButtons) {
      const selected = id === activeTab;
      btn.style.background = selected ? '#e8b45a' : 'rgba(240,230,214,0.06)';
      btn.style.color = selected ? '#20180c' : '#cbbfae';
      btn.style.borderColor = selected ? '#f0c878' : 'rgba(240,230,214,0.22)';
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    }
  }

  function render() {
    content.textContent = '';
    syncTabs();
    if (activeTab === 'overview') renderOverview();
    else {
      const entry = monsterGuideEntry(activeTab);
      if (entry) renderMonster(entry); else renderOverview();
    }
    content.scrollTop = 0;
  }

  function setTab(tab) {
    if (!TAB_IDS.includes(tab)) return false;
    activeTab = tab;
    if (open_) render();
    return true;
  }

  function cycleTab(delta) {
    const i = TAB_IDS.indexOf(activeTab);
    activeTab = TAB_IDS[(i + delta + TAB_IDS.length) % TAB_IDS.length];
    if (open_) render();
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('guide');
    return true;
  }

  function open(tab = null) {
    if (open_) close();
    if (typeof tab === 'string' && TAB_IDS.includes(tab)) activeTab = tab;
    if (!TAB_IDS.includes(activeTab)) activeTab = 'overview';
    render();
    open_ = true;
    root.style.display = 'flex';
    engine?.pause?.('guide');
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
    if (code === 'Escape' || code === 'KeyL' || code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
      event.preventDefault?.();
      close();
      return true;
    }
    if (code === 'ArrowLeft') { event.preventDefault?.(); cycleTab(-1); return true; }
    if (code === 'ArrowRight') { event.preventDefault?.(); cycleTab(1); return true; }
    // Swallow other keys from the game's hotkey fold WITHOUT preventDefault, so Ctrl/Meta/Alt
    // shortcuts and ArrowUp/ArrowDown/PageUp/PageDown scrolling keep their browser defaults.
    return true;
  }) ?? null;

  function destroy() {
    close();
    removeKeyListener?.();
    root.remove?.();
  }

  return {
    root, open, close, destroy, setTab,
    isOpen: () => open_,
    currentTab: () => activeTab,
  };
}
