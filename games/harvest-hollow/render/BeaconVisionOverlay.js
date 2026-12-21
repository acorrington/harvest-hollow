/**
 * BeaconVisionOverlay.js — M11 (Beacon Story), Q-188: the relight vision card. When the farmer
 * relights one of the three Beacons, the world flips as before and this skippable full-screen
 * storybook card opens over the paused game: one inline pixel-art vignette + a short piece of the
 * valley's lore per Beacon (what the valley was, who kept the watch-fires, why the fog took it off
 * the maps, and what the three flames hold).
 *
 * DOM-safe factory like the other modal cards: without a real `document.body` (Node tests, the
 * stub document) it returns null, so headless runs never pause on a relight. When present,
 * `open(beaconId)` shows the card and pauses the engine under `'vision'`; tapping / clicking the
 * card or the Continue button, or pressing Enter / Space / E / Escape, closes it and resumes
 * `'vision'`. `onClose` (optional) fires after a card closes.
 *
 * @module render/BeaconVisionOverlay
 */

/** The three relight visions, keyed by beacon id (`homestead` | `woods` | `mine`). */
export const BEACON_VISIONS = Object.freeze({
  homestead: Object.freeze({
    id: 'homestead',
    kicker: 'BEACON #1 · THE HOMESTEAD',
    title: 'The Hearth-Flame',
    body: 'Before the fog, this valley was a waystation on the old highway — three watch-fires strung along the road for travellers who came in after dark. When the road slipped off the maps, the first wardens lit the Hearth-Flame and swore the dark would never cross a lit threshold. One flame remembers.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#141d2a"/>
      <rect width="480" height="112" fill="#1c2a3a"/>
      <rect x="0" y="64" width="480" height="14" fill="#2b3d52"/>
      <circle cx="394" cy="34" r="18" fill="#d8d0b0" opacity=".55"/><circle cx="388" cy="29" r="5" fill="#b9b294" opacity=".4"/>
      <rect x="52" y="20" width="2" height="2" fill="#e8e0c0"/><rect x="122" y="34" width="2" height="2" fill="#e8e0c0"/>
      <rect x="300" y="18" width="2" height="2" fill="#e8e0c0"/><rect x="346" y="46" width="2" height="2" fill="#e8e0c0"/>
      <polygon points="0,112 480,112 480,200 0,200" fill="#1c2a1c"/>
      <rect x="0" y="128" width="480" height="10" fill="#2f3c26"/>
      <!-- distant pines -->
      <polygon points="18,112 42,54 66,112" fill="#0b1516"/><polygon points="56,112 82,42 108,112" fill="#0d1918"/>
      <polygon points="388,112 414,48 440,112" fill="#0b1516"/><polygon points="432,112 456,60 480,112" fill="#0d1918"/>
      <!-- the old highway running out of the valley -->
      <polygon points="0,172 206,120 274,120 480,172 480,200 0,200" fill="#4a4438"/>
      <polygon points="176,200 240,120 256,120 300,200" fill="#6b6250" opacity=".45"/>
      <rect x="222" y="132" width="36" height="3" fill="#d8cfb8" opacity=".55"/>
      <rect x="206" y="152" width="24" height="4" fill="#d8cfb8" opacity=".4"/>
      <!-- the farmhouse with lit windows -->
      <rect x="70" y="88" width="118" height="56" fill="#d9c7a0"/>
      <polygon points="58,90 129,52 200,90" fill="#8a3a2a"/>
      <rect x="84" y="98" width="22" height="20" fill="#f4c04a"/><rect x="90" y="98" width="2" height="20" fill="#5a3a22"/>
      <rect x="150" y="98" width="22" height="20" fill="#f4c04a"/><rect x="156" y="98" width="2" height="20" fill="#5a3a22"/>
      <rect x="122" y="112" width="18" height="32" fill="#6b4326"/>
      <rect x="160" y="70" width="12" height="34" fill="#7a6a58"/>
      <rect x="0" y="112" width="480" height="14" fill="#9fb4c8" opacity=".16"/>
      <!-- the hearth brazier on the porch side -->
      <rect x="212" y="134" width="32" height="8" fill="#3a4050"/><rect x="216" y="142" width="4" height="18" fill="#2a2f3a"/>
      <rect x="236" y="142" width="4" height="18" fill="#2a2f3a"/><rect x="222" y="126" width="12" height="10" fill="#ffb347"/>
      <polygon points="228,100 216,128 240,128" fill="#f0702e"/><polygon points="228,108 221,126 235,126" fill="#ffd766"/>
      <circle cx="228" cy="122" r="40" fill="#ffb85c" opacity=".14"/><circle cx="228" cy="122" r="22" fill="#ffd68a" opacity=".2"/>
      <!-- a figure carrying a lantern along the road -->
      <rect x="356" y="132" width="12" height="24" fill="#3f6fb5"/><rect x="359" y="120" width="8" height="12" fill="#e0a578"/>
      <rect x="357" y="114" width="12" height="5" fill="#b4552f"/><rect x="354" y="156" width="5" height="12" fill="#2f3a55"/>
      <rect x="365" y="156" width="5" height="12" fill="#2f3a55"/><rect x="368" y="138" width="7" height="9" fill="#f7d24f"/>
      <circle cx="371" cy="142" r="16" fill="#f7d24f" opacity=".18"/>
    </svg>`,
  }),
  woods: Object.freeze({
    id: 'woods',
    kicker: 'BEACON #2 · THE DEEP WOODS',
    title: 'The Grove-Flame',
    body: 'The second fire was kindled in the grove where the old road bends out of sight. Its smoke carried the wardens’ promise through the trees: as long as the Grove-Flame burns, the valley may hide, but it cannot forget its shape. The mist pulls back from the glade. Two flames remember.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#0f1a1a"/>
      <rect width="480" height="120" fill="#162626"/>
      <rect x="0" y="50" width="480" height="18" fill="#9fb4c8" opacity=".12"/>
      <circle cx="80" cy="34" r="17" fill="#cfd8c8" opacity=".4"/>
      <!-- deep pines framing the glade -->
      <polygon points="0,200 42,30 84,200" fill="#091212"/><rect x="39" y="190" width="8" height="10" fill="#111b16"/>
      <polygon points="58,200 102,52 146,200" fill="#0c1818"/><rect x="99" y="190" width="8" height="10" fill="#111b16"/>
      <polygon points="386,200 430,36 476,200" fill="#091212"/><rect x="426" y="190" width="8" height="10" fill="#111b16"/>
      <polygon points="334,200 368,86 402,200" fill="#0c1818"/>
      <polygon points="116,200 150,90 184,200" fill="#0a1414"/>
      <!-- the glade floor -->
      <polygon points="0,200 120,140 360,140 480,200" fill="#1f3524"/>
      <rect x="150" y="158" width="180" height="6" fill="#2d4a31"/>
      <!-- standing stones -->
      <rect x="148" y="108" width="16" height="42" fill="#4a5560"/><rect x="152" y="112" width="4" height="16" fill="#6a7884"/>
      <rect x="314" y="102" width="18" height="48" fill="#4a5560"/><rect x="318" y="108" width="4" height="18" fill="#6a7884"/>
      <!-- mist bands -->
      <rect x="0" y="118" width="480" height="12" fill="#9fb4c8" opacity=".16"/>
      <rect x="40" y="132" width="400" height="8" fill="#9fb4c8" opacity=".12"/>
      <!-- the grove brazier -->
      <rect x="222" y="138" width="36" height="8" fill="#3a4050"/><rect x="226" y="146" width="4" height="20" fill="#2a2f3a"/>
      <rect x="250" y="146" width="4" height="20" fill="#2a2f3a"/>
      <polygon points="240,84 224,138 256,138" fill="#3f8f8a"/>
      <polygon points="240,98 230,134 250,134" fill="#7fd6c8"/>
      <polygon points="240,110 234,132 246,132" fill="#e8fff0"/>
      <circle cx="240" cy="122" r="46" fill="#7fd6c8" opacity=".14"/><circle cx="240" cy="122" r="24" fill="#b8f0e0" opacity=".16"/>
      <!-- a warden with a lantern at the edge of the ring -->
      <rect x="288" y="130" width="12" height="24" fill="#3e6b50"/><rect x="291" y="118" width="8" height="12" fill="#d9ab7f"/>
      <rect x="289" y="112" width="12" height="6" fill="#28402f"/><rect x="286" y="154" width="5" height="14" fill="#2e3a35"/>
      <rect x="297" y="154" width="5" height="14" fill="#2e3a35"/><rect x="300" y="136" width="7" height="9" fill="#f7d24f"/>
      <!-- watching eyes in the fog -->
      <rect x="62" y="102" width="3" height="3" fill="#dfe8dc" opacity=".8"/><rect x="69" y="102" width="3" height="3" fill="#dfe8dc" opacity=".8"/>
      <rect x="402" y="92" width="3" height="3" fill="#dfe8dc" opacity=".65"/><rect x="409" y="92" width="3" height="3" fill="#dfe8dc" opacity=".65"/>
    </svg>`,
  }),
  mine: Object.freeze({
    id: 'mine',
    kicker: 'BEACON #3 · THE MINE',
    title: 'The Deep-Flame',
    body: 'Beneath the valley the third fire waits on the old vein. The road only knows itself again when all three flames agree — Hearth, Grove, and Deep. The Hearth-Flame burns. The Grove-Flame burns. The Deep-Flame wakes — and the way out opens.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#0f131a"/>
      <polygon points="0,0 480,0 480,200 0,200" fill="#161c26"/>
      <!-- rock strata and old timber supports -->
      <rect x="0" y="0" width="480" height="30" fill="#202836"/>
      <rect x="34" y="22" width="14" height="132" fill="#5a3f28"/><rect x="38" y="22" width="4" height="132" fill="#7a583a"/>
      <rect x="432" y="22" width="14" height="132" fill="#5a3f28"/><rect x="436" y="22" width="4" height="132" fill="#7a583a"/>
      <rect x="34" y="20" width="412" height="14" fill="#5a3f28"/><rect x="34" y="20" width="412" height="4" fill="#7a583a"/>
      <!-- shaft opening and rails -->
      <rect x="204" y="34" width="72" height="166" fill="#0a0d12"/>
      <rect x="226" y="34" width="28" height="166" fill="#0e141e"/>
      <rect x="204" y="34" width="4" height="166" fill="#2c3644"/><rect x="272" y="34" width="4" height="166" fill="#2c3644"/>
      <rect x="196" y="34" width="88" height="6" fill="#2c3644"/>
      <rect x="150" y="176" width="180" height="4" fill="#4a5560"/><rect x="166" y="180" width="6" height="12" fill="#2c3644"/><rect x="308" y="180" width="6" height="12" fill="#2c3644"/>
      <rect x="186" y="168" width="108" height="3" fill="#4a5560" opacity=".6"/>
      <!-- ore veins -->
      <rect x="86" y="86" width="16" height="5" fill="#3f7a74"/><rect x="98" y="94" width="12" height="5" fill="#3f7a74"/><rect x="106" y="84" width="8" height="4" fill="#62b0a4"/>
      <rect x="372" y="110" width="14" height="5" fill="#8a6a3a"/><rect x="382" y="118" width="12" height="5" fill="#8a6a3a"/><rect x="390" y="106" width="8" height="4" fill="#d8b45a"/>
      <rect x="102" y="134" width="12" height="4" fill="#6f7a84"/><rect x="380" y="70" width="10" height="4" fill="#6f7a84"/>
      <!-- the deep brazier at the end of the shaft -->
      <rect x="214" y="136" width="52" height="10" fill="#3a4050"/><rect x="220" y="146" width="5" height="18" fill="#2a2f3a"/>
      <rect x="255" y="146" width="5" height="18" fill="#2a2f3a"/>
      <polygon points="240,78 218,138 262,138" fill="#f0702e"/>
      <polygon points="240,92 225,136 255,136" fill="#ffb347"/>
      <polygon points="240,106 231,134 249,134" fill="#ffe28a"/>
      <circle cx="240" cy="112" r="52" fill="#ffb85c" opacity=".14"/><circle cx="240" cy="116" r="28" fill="#ffd68a" opacity=".18"/>
      <!-- a faint stair/ladder climbing back toward the dawn -->
      <rect x="236" y="44" width="3" height="30" fill="#8a94a0"/><rect x="249" y="44" width="3" height="30" fill="#8a94a0"/>
      <rect x="236" y="50" width="16" height="2" fill="#8a94a0"/><rect x="236" y="58" width="16" height="2" fill="#8a94a0"/><rect x="236" y="66" width="16" height="2" fill="#8a94a0"/>
      <rect x="240" y="4" width="2" height="2" fill="#e8e0c0"/><rect x="232" y="10" width="2" height="2" fill="#e8e0c0"/><rect x="250" y="12" width="2" height="2" fill="#e8e0c0"/>
    </svg>`,
  }),
});

/**
 * Builds the Beacon relight vision overlay.
 *
 * @param {object} deps
 * @param {import('../../../engine/GameEngine.js').GameEngine} deps.engine the engine — held paused
 *   under `'vision'` while the card is open and read for raw keys
 * @param {() => void} [deps.onClose] fired after a vision card closes
 * @returns {{ root: HTMLElement, open: (beaconId: string) => boolean, close: () => boolean,
 *            isOpen: () => boolean, currentId: () => string|null, destroy: () => void }|null}
 */
export function createBeaconVisionOverlay({ engine, onClose = null }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  /** @type {boolean} */
  let open_ = false;
  /** @type {string|null} */
  let currentId = null;
  let removeKeyListener = null;

  const root = document.createElement('div');
  root.className = 'hh-vision-root';
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: '62',
    background: 'radial-gradient(circle at 50% 25%, #1b2836 0%, #070b11 72%)',
    color: '#e8e2d0',
    font: '15px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    padding: '14px',
    boxSizing: 'border-box',
    overflow: 'auto',
    userSelect: 'none',
  });

  const style = document.createElement('style');
  style.textContent = `
    .hh-vision-card { width: 100%; max-width: 680px; background: #121a24; border: 1px solid #324256; border-radius: 16px; padding: 18px; box-sizing: border-box; box-shadow: 0 22px 70px rgba(0,0,0,.6); pointer-events: auto; }
    .hh-vision-art { width: 100%; aspect-ratio: 12 / 5; border-radius: 10px; overflow: hidden; border: 1px solid #2b3c4e; background: #0c1219; }
    .hh-vision-art svg { display: block; width: 100%; height: 100%; }
    .hh-vision-kicker { color: #e8b45a; font-size: 11px; letter-spacing: .16em; margin: 14px 0 4px; font-weight: 700; }
    .hh-vision-title { margin: 0 0 8px; font-size: clamp(21px, 4.5vw, 30px); line-height: 1.12; color: #f4ead8; }
    .hh-vision-body { margin: 0; color: #cbc5b6; font-size: clamp(14px, 2.3vw, 16px); line-height: 1.55; }
    .hh-vision-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
    .hh-vision-hint { color: #8f9aa5; font-size: 11px; }
    .hh-vision-btn { border: 1px solid #3a4e62; background: #e8b45a; border-color: #f0c878; color: #20180c; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; border-radius: 8px; padding: 11px 18px; min-height: 44px; }
    @media (max-width: 520px) { .hh-vision-card { padding: 12px; } .hh-vision-foot { margin-top: 12px; } .hh-vision-btn { width: 100%; } }
  `;
  root.appendChild(style);

  const card = document.createElement('div');
  card.className = 'hh-vision-card';
  root.appendChild(card);

  const art = document.createElement('div');
  art.className = 'hh-vision-art';
  card.appendChild(art);

  const kicker = document.createElement('div');
  kicker.className = 'hh-vision-kicker';
  card.appendChild(kicker);

  const title = document.createElement('h2');
  title.className = 'hh-vision-title';
  card.appendChild(title);

  const body = document.createElement('p');
  body.className = 'hh-vision-body';
  card.appendChild(body);

  const foot = document.createElement('div');
  foot.className = 'hh-vision-foot';
  card.appendChild(foot);

  const hint = document.createElement('div');
  hint.className = 'hh-vision-hint';
  foot.appendChild(hint);

  const continueBtn = document.createElement('button');
  continueBtn.className = 'hh-vision-btn';
  continueBtn.type = 'button';
  continueBtn.textContent = 'Carry the light';
  foot.appendChild(continueBtn);

  document.body.appendChild(root);

  function render(vision) {
    art.innerHTML = vision.art;
    kicker.textContent = vision.kicker;
    title.textContent = vision.title;
    body.textContent = vision.body;
    hint.textContent = 'Beacon relit — press Space / Enter or tap Carry the light';
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    currentId = null;
    root.style.display = 'none';
    engine?.resume?.('vision');
    onClose?.();
    return true;
  }

  function open(beaconId) {
    const vision = BEACON_VISIONS[beaconId];
    if (vision == null) return false;
    if (open_) close();
    currentId = beaconId;
    render(vision);
    open_ = true;
    root.style.display = 'flex';
    engine?.pause?.('vision');
    return true;
  }

  // Tapping the dimmed backdrop closes the card; events inside the card (including scrolling on a
  // short landscape viewport) never dismiss it and never leak through to the canvas.
  root.addEventListener('pointerdown', (event) => {
    if (!open_ || event.target !== root) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    close();
  });
  card.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
  });
  continueBtn.addEventListener('click', (event) => {
    event.preventDefault?.();
    event.stopPropagation();
    close();
  });

  removeKeyListener = engine?.input?.addKeyListener?.((event) => {
    if (!open_) return false;
    event.preventDefault?.();
    const code = event.code;
    if (code === 'Escape' || code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || code === 'KeyE') {
      close();
      return true;
    }
    return true; // swallow every other key while the vision is up
  }) ?? null;

  function destroy() {
    close();
    removeKeyListener?.();
    removeKeyListener = null;
    root.remove?.();
  }

  return {
    root,
    open,
    close,
    destroy,
    isOpen: () => open_,
    currentId: () => currentId,
  };
}
