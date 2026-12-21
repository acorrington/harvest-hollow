/**
 * verify-field-guide.mjs — Q-191: Harvest Hollow · Field Guide — The Hollow's Monsters in-game.
 *
 *   - Pure data (js/codex/monsterGuide.js): five monsters in guide order, page-accurate stats,
 *     sword hit counts, drops, glance/mine-roster/sword/tips tables, lookup helper, frozen data.
 *   - Overlay (render/FieldGuideOverlay.js): DOM-safe null headless; DOM-stub test for open/pause
 *     under 'guide', overview/monster tabs, ArrowLeft/Right cycling, setTab validation, backdrop
 *     vs card pointerdown, Escape/L close, and the game's headless null wiring.
 *
 * No real DOM (small fake DOM stub only).
 */
import assert from 'node:assert/strict';
import {
  MONSTER_GUIDE, MONSTER_GUIDE_IDS, FIELD_GUIDE_STATS, FIELD_GUIDE_GLANCE,
  FIELD_GUIDE_MINE_ROSTER, FIELD_GUIDE_SWORDS, FIELD_GUIDE_TIPS, FIELD_GUIDE_LIGHT_TIPS,
  monsterGuideEntry,
} from '../js/codex/monsterGuide.js';
import { createFieldGuideOverlay } from '../games/harvest-hollow/render/FieldGuideOverlay.js';
import { readFileSync } from 'node:fs';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

check('Q-191 guide data: five monsters, frozen, page-accurate stats, hits, drops and tables', () => {
  assert.deepEqual([...MONSTER_GUIDE_IDS], ['blightCrawler', 'wispLure', 'hollowed', 'deepDweller', 'wailer']);
  assert.equal(MONSTER_GUIDE.length, 5);
  assert.equal(Object.isFrozen(MONSTER_GUIDE), true);
  const expected = {
    blightCrawler: { name: 'Blight-Crawler', hp: 24, damage: 8, speed: '1.15× walk speed', telegraphTiles: 1.8, hits: { rusty: '3 hits', steel: '2 hits', warded: '1 hit' } },
    wispLure: { name: 'Wisp-Lure', hp: 20, damage: 12, speed: '0.9× walk speed', telegraphTiles: 2.9, hits: { rusty: '3 hits', steel: '2 hits', warded: '1 hit' } },
    hollowed: { name: 'The Hollowed', hp: 90, damage: 22, speed: '0.65× walk speed', telegraphTiles: 3.0, hits: { rusty: '0 dmg (immune)', steel: '0 dmg (immune)', warded: '3 hits' } },
    deepDweller: { name: 'Deep-Dweller', hp: 65, damage: 18, speed: '0.75× walk speed', telegraphTiles: 2.2, hits: { rusty: '9 hits', steel: '4 hits', warded: '3 hits' } },
    wailer: { name: 'The Wailer', hp: 160, damage: 26, speed: '0.78× walk speed', telegraphTiles: 4.0, hits: { rusty: '20 hits', steel: '9 hits', warded: '6 hits' } },
  };
  for (const m of MONSTER_GUIDE) {
    const e = expected[m.id];
    assert.ok(e != null, `${m.id} is a known monster`);
    assert.equal(m.name, e.name);
    assert.equal(m.hp, e.hp);
    assert.equal(m.damage, e.damage);
    assert.equal(m.speed, e.speed);
    assert.equal(m.telegraphTiles, e.telegraphTiles);
    assert.deepEqual({ ...m.hits }, e.hits, `${m.name} sword hit table`);
    assert.ok(m.role.length > 3 && m.tagline.length > 20);
    assert.ok(Array.isArray(m.tags) && m.tags.length >= 4);
    assert.ok(Array.isArray(m.where) && m.where.length >= 2);
    assert.ok(Array.isArray(m.capabilities) && m.capabilities.length >= 3);
    assert.ok(Array.isArray(m.tips) && m.tips.length >= 3);
    assert.ok(m.drops.length > 5);
    assert.equal(typeof m.spriteY, 'number');
    assert.equal(monsterGuideEntry(m.id), m);
  }
  assert.equal(monsterGuideEntry('no-such'), null);
  assert.equal(monsterGuideEntry(undefined), null);
  assert.equal(FIELD_GUIDE_STATS.length, 4);
  assert.equal(FIELD_GUIDE_GLANCE.length, 5);
  assert.deepEqual(FIELD_GUIDE_GLANCE.map((r) => r.monster), ['Blight-Crawler', 'Wisp-Lure', 'The Hollowed', 'Deep-Dweller', 'The Wailer']);
  assert.equal(FIELD_GUIDE_MINE_ROSTER.length, 4);
  assert.deepEqual(FIELD_GUIDE_MINE_ROSTER.map((r) => r.floors), ['F1–5', 'F6–10', 'F11–14', 'F15']);
  assert.equal(FIELD_GUIDE_SWORDS.length, 3);
  assert.deepEqual(FIELD_GUIDE_SWORDS.map((r) => r.damage), ['8', '18', '30 · warded']);
  for (const row of FIELD_GUIDE_SWORDS) assert.equal(row.hits.length, 5);
  // Cross-check the Warded row against each monster's own hits table.
  assert.deepEqual([...FIELD_GUIDE_SWORDS[2].hits], MONSTER_GUIDE.map((m) => m.hits.warded));
  assert.ok(FIELD_GUIDE_TIPS.length >= 4 && FIELD_GUIDE_LIGHT_TIPS.length === 4);
  // The source web page still exists and carries the same five anchors.
  const html = readFileSync(new URL('../docs/monster-guide.html', import.meta.url), 'utf8');
  for (const m of MONSTER_GUIDE) assert.ok(html.includes(`id="${m.anchor}"`), `web page anchor ${m.anchor}`);
});

// Tiny DOM stub for driving FieldGuideOverlay under Node.
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.type = '';
    this.style = {};
    this.children = [];
    this.dataset = {};
    this.attrs = {};
    this._listeners = {};
    this._text = '';
    this.parent = null;
    this.scrollTop = 0;
  }
  get textContent() { return this._text; }
  set textContent(value) {
    this._text = String(value);
    if (this._text === '') this.children.length = 0;
  }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  remove() {
    if (this.parent == null) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
  }
  fire(type, event = {}) {
    const ev = { target: this, stopPropagation() {}, preventDefault() {}, ...event };
    for (const fn of this._listeners[type] ?? []) fn(ev);
  }
  find(predicate) {
    if (predicate(this)) return this;
    for (const c of this.children) { const hit = c.find(predicate); if (hit) return hit; }
    return null;
  }
  allText() {
    return [this._text, ...this.children.map((c) => c.allText())].filter(Boolean).join(' ');
  }
}

check('Q-191 FieldGuideOverlay: DOM-safe null headless; DOM-stub tabs, arrow cycling, backdrop/card and Esc/L close', () => {
  assert.equal(typeof document, 'undefined', 'suite is headless before the stub');
  assert.equal(createFieldGuideOverlay({ engine: {} }), null, 'null without document.body');
  const originalDocument = globalThis.document;
  const body = new FakeEl('body');
  globalThis.document = { body, createElement: (tag) => new FakeEl(tag) };
  try {
    let pausedReason = null;
    let resumedReason = null;
    let keyListener = null;
    const engine = {
      pause(reason) { pausedReason = reason; },
      resume(reason) { resumedReason = reason; },
      input: { addKeyListener(fn) { keyListener = fn; return () => { keyListener = null; }; } },
    };
    const overlay = createFieldGuideOverlay({ engine });
    assert.ok(overlay != null, 'overlay builds under the DOM stub');
    assert.equal(overlay.isOpen(), false);
    assert.equal(overlay.open(), true);
    assert.equal(overlay.isOpen(), true);
    assert.equal(pausedReason, 'guide', 'pauses under its own guide reason');
    assert.equal(overlay.currentTab(), 'overview');
    assert.ok(overlay.root.allText().includes('AT A GLANCE'));
    assert.ok(overlay.root.allText().includes('MINE FLOOR ROSTER'));
    assert.ok(overlay.root.allText().includes('SWORDS, HITS, AND STAYING ALIVE'));
    // Tabs: six buttons (Overview + 5 monsters), >=44px min height.
    const tabButtons = overlay.root.children[0].children[1].children;
    assert.equal(tabButtons.length, 6);
    for (const b of tabButtons) assert.equal(b.style.minHeight, '44px');
    // Selecting a monster renders its card.
    assert.equal(overlay.setTab('wailer'), true);
    assert.equal(overlay.currentTab(), 'wailer');
    const text = overlay.root.allText();
    assert.ok(text.includes('The Wailer') && text.includes('the midnight stalker'));
    assert.ok(text.includes('20 hits') && text.includes('6 hits'), 'sword hit row renders');
    assert.ok(text.includes('WHERE IT SPAWNS') && text.includes('CAPABILITIES') && text.includes('HOW TO KILL IT'));
    assert.ok(text.includes('3 Shadow Dust'), 'drops line renders');
    // Unknown tab refused.
    assert.equal(overlay.setTab('no-such-monster'), false);
    assert.equal(overlay.currentTab(), 'wailer');
    // Clicking the Overview tab switches back.
    tabButtons[0].fire('click');
    assert.equal(overlay.currentTab(), 'overview');
    // Arrow keys cycle tabs (overview -> crawler -> ... -> wailer -> overview), preventDefault called.
    let prevented = false;
    keyListener({ code: 'ArrowRight', preventDefault() { prevented = true; } });
    assert.equal(overlay.currentTab(), 'blightCrawler');
    assert.equal(prevented, true);
    keyListener({ code: 'ArrowLeft' });
    assert.equal(overlay.currentTab(), 'overview');
    keyListener({ code: 'ArrowLeft' });
    assert.equal(overlay.currentTab(), 'wailer', 'wraps backwards to the last tab');
    // Backdrop pointerdown closes; card pointerdown does not.
    overlay.root.fire('pointerdown', { target: overlay.root.children[0] });
    assert.equal(overlay.isOpen(), true, 'card tap does not close');
    overlay.root.fire('pointerdown', { target: overlay.root });
    assert.equal(overlay.isOpen(), false, 'backdrop tap closes');
    assert.equal(resumedReason, 'guide');
    // Reopen, close via L and Escape.
    overlay.open('deepDweller');
    assert.equal(overlay.currentTab(), 'deepDweller');
    assert.equal(keyListener({ code: 'KeyL', preventDefault() {} }), true);
    assert.equal(overlay.isOpen(), false);
    overlay.open();
    assert.equal(overlay.currentTab(), 'deepDweller', 'last tab remembered on plain reopen');
    keyListener({ code: 'Escape' });
    assert.equal(overlay.isOpen(), false);
    // Keyboard is ignored while closed (fold falls through).
    assert.equal(keyListener({ code: 'Escape' }), false);
    overlay.destroy();
    assert.equal(body.children.length, 0, 'destroy removes the root');
  } finally {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);
