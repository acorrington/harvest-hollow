/**
 * MapOverlay.js — Milestone 9: Vance's road map, a diegetic parchment overlay of the 120x96
 * Overworld. Everything it draws comes from the pure data in `js/world/hollowMap.js` (markers,
 * regions, water, roads) and the live session state (discovered marker ids, lit beacons, stationary
 * safe lights, the player's tile, the HUD's current objective pin). Undiscovered markers stay
 * hidden, so the map fills in as the farmer explores — and it never shows monsters.
 *
 * Opened with Tab (desktop) or the MAP button on the touch strip (`toggle()`); closed with Tab,
 * Esc, the 44px X button, or a tap on the dimmed backdrop. Holds the engine paused under the
 * 'map' reason, which also disables/re-enables the touch strip through the shell's pause/resume
 * listeners. The canvas is capped by both width and height so landscape phones never clip the
 * close button or legend.
 *
 * DOM-safe: answers null without a `document.body` (the headless suites).
 *
 * @module render/MapOverlay
 */
import {
  HOLLOW_MAP_MARKERS,
  HOLLOW_MAP_REGIONS,
  HOLLOW_MAP_ROADS,
  HOLLOW_MAP_WATER,
  markerById,
  objectivePin,
} from '../../../js/world/hollowMap.js';
import { OVERWORLD_KEY, OVERWORLD_WIDTH, OVERWORLD_HEIGHT } from '../../../js/world/overworld.js';

/** Canvas pixels per overworld tile. */
const MAP_SCALE = 8;
/** Which map marker id a building interior location key lights up as "you are here". */
const LOCATION_MARKER = Object.freeze({
  Farmhouse: 'farmhouse',
  Forge: 'forge',
  Apothecary: 'apothecary',
  Diner: 'diner',
  Watchtower: 'watchtower',
  Clinic: 'clinic',
  Church: 'church',
  ColonyHouse: 'colonyHouse',
  Greenhouse: 'greenhouse',
  CabinOne: 'cabinOne',
  CabinTwo: 'cabinTwo',
  OldMill: 'oldMill',
});

/**
 * Build the map overlay.
 * @param {object} options
 * @param {object} options.engine the GameEngine (`pause('map')` / `resume('map')`)
 * @param {object} options.session the GameSession (state.stations.discovered, state.beacons, light registry)
 * @param {object} options.player the farmer (tilePoint)
 * @param {() => ({ source: string, id: string, text: string }|null)} [options.objectiveTracker] the HUD's objective read
 * @returns {{ root: HTMLElement, open: () => void, close: () => void, toggle: () => void,
 *   isOpen: () => boolean, render: () => void, destroy: () => void }|null}
 */
export function createMapOverlay({ engine, session, player, objectiveTracker }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  const W = OVERWORLD_WIDTH * MAP_SCALE;
  const H = OVERWORLD_HEIGHT * MAP_SCALE;

  let open_ = false;
  let tick = 0;

  const style = document.createElement('style');
  style.id = 'hh-map-overlay-style';
  style.textContent = `
.hh-map-card { display: flex; flex-direction: column; gap: 8px; width: min(960px, calc(100vw - 20px));
  max-height: calc(100vh - 20px); padding: 12px 14px; box-sizing: border-box; overflow: hidden;
  background: #e9dab8; color: #35261a; border: 2px solid #6b4a2c; border-radius: 10px;
  box-shadow: 0 10px 40px rgba(0,0,0,0.55);
  font: 12px ui-monospace, "Cascadia Mono", Consolas, monospace; }
.hh-map-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.hh-map-title { font-weight: bold; font-size: 14px; letter-spacing: 1px; color: #3a2616; }
.hh-map-close { min-width: 44px; min-height: 44px; border-radius: 8px; border: 1px solid #6b4a2c;
  background: #d8c39a; color: #35261a; font: bold 16px ui-monospace, monospace; cursor: pointer; }
.hh-map-canvas { display: block; width: 100%; height: auto; max-height: calc(100vh - 150px);
  object-fit: contain; border: 1px solid #8a6a42; border-radius: 6px; background: #e4d3ad; }
.hh-map-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: #4a3524; }
.hh-map-legend b { color: #2f2013; }
@media (max-height: 520px) { .hh-map-legend { display: none; } .hh-map-canvas { max-height: calc(100vh - 92px); } }
`;
  document.head?.appendChild(style);

  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(8,10,8,0.72)',
    zIndex: '56',
    userSelect: 'none',
    touchAction: 'none',
  });

  const card = document.createElement('div');
  card.className = 'hh-map-card';
  root.appendChild(card);

  const head = document.createElement('div');
  head.className = 'hh-map-head';
  const title = document.createElement('div');
  title.className = 'hh-map-title';
  title.textContent = 'THE HOLLOW — VANCE\'S ROAD MAP';
  const closeX = document.createElement('button');
  closeX.className = 'hh-map-close';
  closeX.type = 'button';
  closeX.textContent = 'X';
  closeX.setAttribute('aria-label', 'Close the map');
  closeX.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  closeX.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  head.appendChild(title);
  head.appendChild(closeX);
  card.appendChild(head);

  const canvas = document.createElement('canvas');
  canvas.className = 'hh-map-canvas';
  canvas.width = W;
  canvas.height = H;
  card.appendChild(canvas);
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

  const legend = document.createElement('div');
  legend.className = 'hh-map-legend';
  legend.innerHTML = '<span><b>▲</b> you</span><span><b>◎</b> objective</span>'
    + '<span><b>◆</b> beacon (lit / dark)</span><span><b>■</b> building</span>'
    + '<span><b>●</b> landmark</span><span><b>✸</b> safe light</span>'
    + '<span><b>Tab / Esc</b> close</span>';
  card.appendChild(legend);
  document.body.appendChild(root);

  // Backdrop tap closes (the card itself stops the bubble through its own hit area).
  root.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (event.target === root) close();
  });
  card.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });

  /** A small filled diamond (beacons, landmarks). */
  function diamond(cx, cy, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  /** A label with a pale halo so it reads on parchment over roads and water. */
  function label(text, x, y, color = '#35261a') {
    ctx.font = 'bold 10px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(240,230,205,0.9)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function render() {
    if (ctx == null) return;
    tick++;
    ctx.clearRect(0, 0, W, H);
    // --- parchment ---------------------------------------------------------------------------
    ctx.fillStyle = '#e6d5ae';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(107,74,44,0.10)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < OVERWORLD_WIDTH; gx += 8) {
      ctx.beginPath();
      ctx.moveTo(gx * MAP_SCALE + 0.5, 0);
      ctx.lineTo(gx * MAP_SCALE + 0.5, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < OVERWORLD_HEIGHT; gy += 8) {
      ctx.beginPath();
      ctx.moveTo(0, gy * MAP_SCALE + 0.5);
      ctx.lineTo(W, gy * MAP_SCALE + 0.5);
      ctx.stroke();
    }
    // outer wall ring
    ctx.strokeStyle = '#6b4a2c';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, W - 3, H - 3);

    // --- regions -----------------------------------------------------------------------------
    for (const region of HOLLOW_MAP_REGIONS) {
      const r = region.rect;
      const x = r.x0 * MAP_SCALE;
      const y = r.y0 * MAP_SCALE;
      const w = (r.x1 - r.x0 + 1) * MAP_SCALE;
      const h = (r.y1 - r.y0 + 1) * MAP_SCALE;
      ctx.fillStyle = 'rgba(120,90,50,0.09)';
      ctx.fillRect(x, y, w, h);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(107,74,44,0.55)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
      ctx.restore();
      ctx.font = 'bold 11px ui-monospace, "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(80,56,34,0.75)';
      ctx.fillText(region.label, x + 6, y + 5);
    }

    // --- water -------------------------------------------------------------------------------
    for (const w of HOLLOW_MAP_WATER) {
      const r = w.rect;
      const x = r.x0 * MAP_SCALE;
      const y = r.y0 * MAP_SCALE;
      const width = (r.x1 - r.x0 + 1) * MAP_SCALE;
      const height = (r.y1 - r.y0 + 1) * MAP_SCALE;
      ctx.fillStyle = '#8fb6c6';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, width, height, 10);
      else ctx.rect(x, y, width, height);
      ctx.fill();
      ctx.strokeStyle = '#5c8aa0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // --- roads -------------------------------------------------------------------------------
    for (const pass of [{ color: '#9c7a4c', width: MAP_SCALE * 1.7 }, { color: '#dcc38f', width: MAP_SCALE * 0.8 }]) {
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = pass.width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const road of HOLLOW_MAP_ROADS) {
        ctx.beginPath();
        road.points.forEach(([rx, ry], i) => {
          const px = (rx + 0.5) * MAP_SCALE;
          const py = (ry + 0.5) * MAP_SCALE;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }
    }

    // --- live state --------------------------------------------------------------------------
    const stations = session.state?.stations ?? null;
    const discovered = new Set(Array.isArray(stations?.discovered) ? stations.discovered : []);
    const beacons = session.state?.beacons ?? null;
    const activeKey = session.activeLocationKey;

    // stationary safe lights on the Overworld (never monsters, never the carried lantern)
    const registry = session.state?.night?.lightRegistry;
    if (registry != null && Array.isArray(registry.lights)) {
      ctx.fillStyle = '#f2b33c';
      for (const light of registry.lights) {
        if (light == null || light.locationKey !== OVERWORLD_KEY) continue;
        if (light.kind === 'beacon') continue; // drawn as a beacon marker
        const lx = (light.x + 0.5) * MAP_SCALE;
        const ly = (light.y + 0.5) * MAP_SCALE;
        ctx.beginPath();
        ctx.arc(lx, ly, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(90,60,20,0.6)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // discovered markers
    const beaconLit = {
      beacon1: beacons?.homestead === true,
      beacon2: beacons?.woods === true,
      beacon3: beacons?.mine === true,
    };
    const structureMarkers = [];
    for (const m of HOLLOW_MAP_MARKERS) {
      if (!discovered.has(m.id)) continue;
      const mx = (m.x + 0.5) * MAP_SCALE;
      const my = (m.y + 0.5) * MAP_SCALE;
      if (m.kind === 'building') {
        structureMarkers.push(m);
        ctx.fillStyle = '#7a5634';
        ctx.strokeStyle = '#3a2614';
        ctx.lineWidth = 1.5;
        ctx.fillRect(mx - 6, my - 6, 12, 12);
        ctx.strokeRect(mx - 6, my - 6, 12, 12);
        ctx.fillStyle = '#e9dab8';
        ctx.fillRect(mx - 2, my + 2, 4, 4); // the door
      } else if (m.kind === 'beacon') {
        const lit = beaconLit[m.id] === true;
        diamond(mx, my, 8, lit ? '#ffb347' : '#c9b28a', lit ? '#7a3a10' : '#6b4a2c');
        if (lit) {
          ctx.fillStyle = 'rgba(255,180,70,0.35)';
          ctx.beginPath();
          ctx.arc(mx, my, 12 + (tick % 2), 0, Math.PI * 2);
          ctx.fill();
        }
        diamond(mx, my, 3.5, lit ? '#fff3c4' : '#8a745a', null);
      } else if (m.kind === 'landmark') {
        diamond(mx, my, 5.5, '#8a8780', '#3f3a34');
      } else if (m.kind === 'site') {
        ctx.fillStyle = '#6d7a5a';
        ctx.strokeStyle = '#2f3a26';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mx, my, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (m.kind === 'water') {
        ctx.fillStyle = '#2f5a70';
        ctx.beginPath();
        ctx.arc(mx, my, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Beacon #3 lives in the Mine, not on the Overworld: show it at the Mine Entrance once the
    // entrance is discovered and the brazier is lit.
    if (discovered.has('mineArch') && beaconLit.beacon3) {
      const arch = markerById('mineArch');
      if (arch != null) diamond((arch.x + 0.5) * MAP_SCALE - 12, (arch.y + 0.5) * MAP_SCALE, 6, '#ffb347', '#7a3a10');
    }

    // objective pin
    const objectiveResult = typeof objectiveTracker === 'function' ? objectiveTracker() : null;
    const pin = objectivePin(objectiveResult);
    if (pin != null) {
      const px = (pin.x + 0.5) * MAP_SCALE;
      const py = (pin.y + 0.5) * MAP_SCALE;
      const pulse = 13 + (tick % 2) * 2;
      ctx.strokeStyle = '#c98a12';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px, py, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, pulse - 2, 0, Math.PI * 2);
      ctx.stroke();
      label(pin.label, Math.max(70, Math.min(W - 70, px)), py - pulse - 10, '#5a3a10');
    }

    // player marker (or the building the farmer is inside)
    if (activeKey === OVERWORLD_KEY && player != null) {
      const ptx = player.tilePoint.x;
      const pty = player.tilePoint.y;
      const px = (ptx + 0.5) * MAP_SCALE;
      const py = (pty + 0.5) * MAP_SCALE;
      ctx.fillStyle = '#1f4f8a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py - 8);
      ctx.lineTo(px + 6, py + 6);
      ctx.lineTo(px, py + 3);
      ctx.lineTo(px - 6, py + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (activeKey != null) {
      const markerId = LOCATION_MARKER[activeKey] ?? (activeKey === 'Mine' ? 'mineArch' : null);
      const m = markerId != null ? markerById(markerId) : null;
      if (m != null) {
        const px = (m.x + 0.5) * MAP_SCALE;
        const py = (m.y + 0.5) * MAP_SCALE;
        ctx.strokeStyle = '#1f4f8a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, 13, 0, Math.PI * 2);
        ctx.stroke();
        label('you are inside', px, py + 24, '#1f4f8a');
      }
    }

    // --- labels for the structures (drawn last so they sit above the icons) ---------------------
    for (const m of structureMarkers) {
      label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE + 16);
    }
    for (const m of HOLLOW_MAP_MARKERS) {
      if (!discovered.has(m.id)) continue;
      // The objective pin already names the marker it sits on — never print both labels.
      if (pin != null && pin.x === m.x && pin.y === m.y) continue;
      if (m.kind === 'beacon') label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE - 18);
      else if (m.kind === 'site' && m.id === 'town') {
        // The hub label sits below the lamp so it never runs into the shops' labels above.
        label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE + 22);
      } else if (m.kind === 'site') label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE - 14);
      else if (m.kind === 'landmark') label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE - 14, '#4a3d30');
      else if (m.kind === 'water') label(m.label, (m.x + 0.5) * MAP_SCALE, (m.y + 0.5) * MAP_SCALE, '#173a4c');
    }
  }

  // While the map is up this listener takes every key (it was registered at creation, before the
  // shell's hotkey fold, so it folds first); Tab or Esc closes it and nothing leaks behind it.
  const removeKeyListener = typeof engine.input?.addKeyListener === 'function'
    ? engine.input.addKeyListener((event) => {
        if (!open_) return false;
        if (event.code === 'Tab' || event.code === 'Escape') {
          // Gate-2 nit: swallow Tab's default so closing the map never shifts browser focus.
          event.preventDefault?.();
          close();
        }
        return true;
      })
    : null;

  function open() {
    if (open_) return;
    open_ = true;
    render();
    root.style.display = 'flex';
    engine.pause('map');
  }

  function close() {
    if (!open_) return;
    open_ = false;
    root.style.display = 'none';
    engine.resume('map');
  }

  function toggle() {
    if (open_) close();
    else open();
  }

  return {
    root,
    open,
    close,
    toggle,
    isOpen() {
      return open_;
    },
    render,
    destroy() {
      close();
      removeKeyListener?.();
      style.remove();
      root.remove();
    },
  };
}
