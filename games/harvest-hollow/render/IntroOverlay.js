/**
 * IntroOverlay.js — Q-176: the "New Game" story intro. A skippable full-screen storybook shown
 * between the title card and the fresh run in the browser (M17: now the optional Pause -> Replay
 * intro storybook, and the fallback for headless runs; the default first entry is the playable
 * ColdOpenLayer): what happened on the highway into the hollow, how the Fallen Tree came down, the
 * fog and its watchers, the three Beacons that open the road, and the watchman waiting at the
 * crash site.
 *
 * DOM-safe factory like the other modal cards: without a real `document.body` (Node tests, a stub
 * document) it returns null, so headless runs go straight from the title card to play with no
 * change. When present, `open()` shows the card and holds the engine paused under `'intro'`;
 * skip/finish closes it (releasing `'intro'`) and calls `onDone`, where game.js returns to the
 * title screen state and runs its normal `startPlaying()` path.
 *
 * The five pixel-art vignettes are inline SVG (no external assets, crisp edges, responsive).
 *
 * @module render/IntroOverlay
 */

/** The five intro story panels (exported for tests/documentation). */
export const INTRO_SLIDES = Object.freeze([
  Object.freeze({
    kicker: 'BEFORE THE CRASH SITE',
    title: 'The highway into the hollow',
    body: 'You were driving the old highway out of town when the fog rolled across the road. No signs. No other cars. Just pines, headlights, and a valley that was not on any map.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#1b2636"/>
      <rect width="480" height="84" fill="#243348"/>
      <rect x="0" y="42" width="480" height="10" fill="#31445c"/>
      <circle cx="392" cy="36" r="17" fill="#d8d0b0" opacity=".5"/>
      <circle cx="386" cy="32" r="5" fill="#b8b094" opacity=".4"/>
      <polygon points="28,118 44,42 60,118" fill="#0c1516"/><rect x="41" y="112" width="5" height="26" fill="#16211c"/>
      <polygon points="68,126 88,34 108,126" fill="#0e1a1a"/><rect x="85" y="120" width="6" height="30" fill="#16211c"/>
      <polygon points="112,122 128,56 144,122" fill="#0c1516"/><rect x="125" y="116" width="5" height="24" fill="#16211c"/>
      <polygon points="366,124 386,30 406,124" fill="#0e1a1a"/><rect x="383" y="118" width="6" height="32" fill="#16211c"/>
      <polygon points="418,120 436,46 454,120" fill="#0c1516"/><rect x="433" y="114" width="5" height="28" fill="#16211c"/>
      <polygon points="446,128 462,62 478,128" fill="#0b1416"/>
      <polygon points="150,200 330,200 262,108 240,108" fill="#4d4438"/>
      <polygon points="206,200 274,200 248,108 240,108" fill="#6d6250" opacity=".55"/>
      <rect x="0" y="104" width="480" height="16" fill="#9fb4c8" opacity=".20"/>
      <rect x="0" y="140" width="480" height="22" fill="#9fb4c8" opacity=".16"/>
      <rect x="0" y="176" width="480" height="14" fill="#9fb4c8" opacity=".12"/>
      <rect x="184" y="150" width="52" height="22" rx="3" fill="#7a3f34"/>
      <rect x="194" y="136" width="30" height="16" fill="#8a4a3c"/>
      <rect x="197" y="139" width="24" height="9" fill="#9fc4d6"/>
      <rect x="192" y="172" width="12" height="8" fill="#1c1c22"/><rect x="220" y="172" width="12" height="8" fill="#1c1c22"/>
      <rect x="234" y="162" width="22" height="6" fill="#f7d24f" opacity=".55"/>
      <rect x="182" y="160" width="14" height="5" fill="#e8c56a"/>
      <rect x="238" y="160" width="46" height="6" fill="#f7d24f" opacity=".22"/>
      <rect x="250" y="182" width="20" height="2" fill="#d8d0b0" opacity=".45"/>
      <rect x="286" y="188" width="26" height="2" fill="#d8d0b0" opacity=".35"/>
    </svg>`,
  }),
  Object.freeze({
    kicker: 'THE ROAD CLOSES',
    title: 'The tree came down',
    body: 'A crack of timber, and the road was gone. A huge tree lay across the asphalt, its roots torn out of the earth. The fog settled around it and did not lift. You got out to look for a way around.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#19222e"/>
      <rect width="480" height="96" fill="#202d3c"/>
      <rect x="0" y="60" width="480" height="18" fill="#8fa4b8" opacity=".18"/>
      <polygon points="0,200 190,200 246,116 228,114" fill="#463e34"/>
      <polygon points="290,200 480,200 282,114 264,116" fill="#463e34"/>
      <rect x="0" y="130" width="480" height="16" fill="#9fb4c8" opacity=".18"/>
      <rect x="0" y="164" width="480" height="14" fill="#9fb4c8" opacity=".14"/>
      <rect x="34" y="112" width="26" height="10" fill="#7a3f34"/><rect x="40" y="100" width="20" height="12" fill="#8a4a3c"/>
      <rect x="42" y="102" width="15" height="7" fill="#9fc4d6"/><rect x="38" y="122" width="9" height="7" fill="#16161c"/>
      <rect x="54" y="122" width="9" height="7" fill="#16161c"/><rect x="60" y="113" width="30" height="5" fill="#f7d24f" opacity=".28"/>
      <rect x="96" y="126" width="330" height="34" fill="#5a3f28"/>
      <rect x="92" y="122" width="324" height="5" fill="#b08a5c"/>
      <rect x="96" y="158" width="330" height="7" fill="#3f2a1a"/>
      <rect x="132" y="132" width="3" height="14" fill="#4a3320"/><rect x="194" y="128" width="3" height="18" fill="#4a3320"/>
      <rect x="262" y="132" width="3" height="15" fill="#4a3320"/><rect x="330" y="128" width="3" height="18" fill="#4a3320"/>
      <rect x="130" y="124" width="26" height="4" fill="#3f2a1a"/><rect x="286" y="120" width="22" height="4" fill="#3f2a1a"/>
      <rect x="200" y="88" width="10" height="36" fill="#6a4a2c"/><rect x="208" y="78" width="6" height="18" fill="#8a643c"/>
      <rect x="330" y="72" width="10" height="52" fill="#6a4a2c"/><rect x="336" y="56" width="6" height="24" fill="#8a643c"/>
      <rect x="320" y="90" width="12" height="5" fill="#5a3f28"/><rect x="200" y="96" width="10" height="5" fill="#5a3f28"/>
      <rect x="90" y="108" width="12" height="42" fill="#5a3f28"/><rect x="74" y="102" width="18" height="8" fill="#6a4a2c"/>
      <rect x="86" y="140" width="16" height="8" fill="#4a3320"/><rect x="76" y="152" width="12" height="6" fill="#5a3f28"/>
      <rect x="82" y="112" width="8" height="7" fill="#5f7d4a"/><rect x="344" y="118" width="9" height="7" fill="#5f7d4a"/>
      <rect x="426" y="124" width="10" height="6" fill="#e0be86"/>
      <rect x="0" y="146" width="480" height="16" fill="#9fb4c8" opacity=".20"/>
      <rect x="0" y="180" width="480" height="12" fill="#9fb4c8" opacity=".12"/>
    </svg>`,
  }),
  Object.freeze({
    kicker: 'THE VALLEY',
    title: 'The fog is not empty',
    body: 'Something moved in the treeline. Pale shapes — too tall, too patient. They keep to the dark and flinch from the light. At night they come closer. Porch lights, streetlamps and ward posts hold them back; the dark does not.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#121a24"/>
      <rect width="480" height="120" fill="#182432"/>
      <circle cx="86" cy="40" r="16" fill="#c8d0d8" opacity=".45"/>
      <polygon points="0,180 48,60 92,180" fill="#0a1214"/><rect x="43" y="170" width="7" height="26" fill="#111b18"/>
      <polygon points="70,184 126,44 182,184" fill="#0c1618"/><rect x="121" y="174" width="8" height="26" fill="#111b18"/>
      <polygon points="150,186 198,76 246,186" fill="#0a1214"/>
      <polygon points="360,188 410,48 460,188" fill="#0c1618"/><rect x="405" y="178" width="8" height="22" fill="#111b18"/>
      <polygon points="320,184 362,84 404,184" fill="#0a1214"/>
      <rect x="0" y="100" width="480" height="22" fill="#9fb4c8" opacity=".16"/>
      <rect x="0" y="142" width="480" height="18" fill="#9fb4c8" opacity=".20"/>
      <!-- the watcher: tall thin silhouette with pale eyes at the treeline -->
      <rect x="272" y="74" width="16" height="74" fill="#0b0f16"/>
      <rect x="276" y="62" width="8" height="14" fill="#0d1219"/>
      <rect x="262" y="86" width="10" height="44" fill="#0b0f16"/><rect x="288" y="86" width="10" height="48" fill="#0b0f16"/>
      <rect x="267" y="130" width="5" height="30" fill="#0b0f16"/><rect x="282" y="130" width="5" height="30" fill="#0b0f16"/>
      <rect x="276" y="66" width="2" height="3" fill="#eef4e4"/><rect x="282" y="66" width="2" height="3" fill="#eef4e4"/>
      <rect x="278" y="72" width="5" height="2" fill="#1d0b0f"/>
      <!-- distant pale watcher in the fog -->
      <rect x="316" y="104" width="9" height="38" fill="#3a4654" opacity=".7"/>
      <rect x="319" y="100" width="3" height="4" fill="#dfe8dc" opacity=".8"/>
      <!-- the farmer with a lantern -->
      <rect x="118" y="132" width="14" height="26" fill="#3f6fb5"/>
      <rect x="121" y="118" width="10" height="14" fill="#e0a578"/>
      <rect x="118" y="113" width="16" height="5" fill="#b4552f"/>
      <rect x="115" y="158" width="6" height="16" fill="#2f3a55"/><rect x="127" y="158" width="6" height="16" fill="#2f3a55"/>
      <rect x="133" y="140" width="6" height="8" fill="#e8c56a"/>
      <circle cx="136" cy="144" r="16" fill="#f7d24f" opacity=".16"/>
      <circle cx="136" cy="144" r="8" fill="#f7d24f" opacity=".26"/>
      <rect x="0" y="168" width="480" height="14" fill="#9fb4c8" opacity=".14"/>
    </svg>`,
  }),
  Object.freeze({
    kicker: 'THE RULE OF THE VALLEY',
    title: 'Relight the Beacons',
    body: 'There is a way out. Three old Beacons stand across the valley — at the Homestead, in the deep woods, and down in the mine. Relight all three and the highway opens. Until then, the fog keeps you here.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#101923"/>
      <rect x="18" y="16" width="444" height="168" fill="#16232a"/>
      <rect x="18" y="16" width="444" height="168" fill="none" stroke="#2f4250" stroke-width="2"/>
      <polygon points="62,76 96,42 130,76" fill="#3c5a3f"/><rect x="72" y="76" width="48" height="26" fill="#6b5a45"/>
      <rect x="88" y="86" width="12" height="16" fill="#e8c56a"/>
      <text x="96" y="126" text-anchor="middle" fill="#c9d4d8" font-size="10" font-family="monospace">HOMESTEAD</text>
      <polygon points="198,128 236,86 274,128" fill="#24443a"/><rect x="212" y="128" width="48" height="18" fill="#1c2a22"/>
      <text x="236" y="162" text-anchor="middle" fill="#c9d4d8" font-size="10" font-family="monospace">DEEP WOODS</text>
      <polygon points="338,114 374,74 410,114" fill="#3f4a5e"/><rect x="346" y="114" width="56" height="22" fill="#2b3240"/>
      <rect x="364" y="120" width="20" height="12" fill="#f2a33c"/><rect x="370" y="122" width="8" height="8" fill="#f7d24f"/>
      <text x="374" y="152" text-anchor="middle" fill="#c9d4d8" font-size="10" font-family="monospace">THE MINE</text>
      <!-- beacons: two cold, one burning -->
      <rect x="92" y="64" width="8" height="16" fill="#6e6a63"/><polygon points="96,44 88,66 104,66" fill="#4a463f"/>
      <rect x="232" y="108" width="8" height="16" fill="#6e6a63"/><polygon points="236,88 228,110 244,110" fill="#4a463f"/>
      <rect x="370" y="56" width="10" height="20" fill="#6e6a63"/><polygon points="375,30 364,58 386,58" fill="#f2a33c"/>
      <polygon points="375,22 369,40 381,40" fill="#f7d24f"/><circle cx="375" cy="36" r="16" fill="#f7d24f" opacity=".16"/>
      <!-- route arrows -->
      <rect x="138" y="70" width="42" height="3" fill="#7d8a94"/><rect x="176" y="64" width="6" height="15" fill="#7d8a94"/>
      <rect x="282" y="94" width="40" height="3" fill="#7d8a94"/><rect x="274" y="88" width="6" height="15" fill="#7d8a94"/>
      <rect x="96" y="110" width="270" height="0" fill="none"/>
      <polygon points="430,164 420,146 440,146" fill="#e8b45a"/><rect x="426" y="150" width="8" height="4" fill="#f4ead8"/>
      <text x="410" y="178" text-anchor="middle" fill="#e8b45a" font-size="10" font-family="monospace">HIGHWAY OPEN</text>
      <rect x="420" y="166" width="30" height="3" fill="#8a7a5a"/>
    </svg>`,
  }),
  Object.freeze({
    kicker: 'THE CRASH SITE',
    title: 'Someone is waiting',
    body: 'A watchman named Vance is waiting beside the fallen tree. Talk to him, then inspect the tree beside the road. He knows how this valley works — and he has a lantern for you.',
    art: `<svg viewBox="0 0 480 200" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">
      <rect width="480" height="200" fill="#18241d"/>
      <rect y="0" width="480" height="60" fill="#1d2c35"/>
      <polygon points="60,200 190,200 232,44 214,42" fill="#4b4436"/>
      <polygon points="290,200 420,200 266,42 248,44" fill="#4b4436"/>
      <polygon points="30,200 60,96 92,200" fill="#12201a"/><rect x="58" y="188" width="6" height="12" fill="#16211c"/>
      <polygon points="388,200 420,88 452,200" fill="#12201a"/><rect x="417" y="188" width="6" height="12" fill="#16211c"/>
      <!-- the pale mist square across the road -->
      <rect x="224" y="124" width="72" height="52" fill="#a9c4bc" opacity=".72"/>
      <rect x="224" y="124" width="72" height="8" fill="#c4d8d0" opacity=".5"/>
      <!-- fallen trunk on the west shoulder -->
      <rect x="152" y="92" width="76" height="22" fill="#5a3f28"/>
      <rect x="152" y="88" width="70" height="5" fill="#b08a5c"/>
      <rect x="150" y="112" width="78" height="5" fill="#3f2a1a"/>
      <rect x="148" y="74" width="10" height="20" fill="#6a4a2c"/><rect x="160" y="68" width="6" height="14" fill="#8a643c"/>
      <rect x="190" y="70" width="8" height="22" fill="#6a4a2c"/><rect x="194" y="60" width="5" height="14" fill="#8a643c"/>
      <rect x="226" y="92" width="5" height="18" fill="#e0be86"/>
      <!-- Vance by the road -->
      <rect x="250" y="112" width="14" height="26" fill="#33506e"/>
      <rect x="253" y="98" width="10" height="14" fill="#c4906a"/>
      <rect x="250" y="92" width="16" height="7" fill="#1f3247"/>
      <rect x="247" y="138" width="6" height="14" fill="#2a2e36"/><rect x="260" y="138" width="6" height="14" fill="#2a2e36"/>
      <rect x="266" y="116" width="6" height="8" fill="#f2c14e"/><circle cx="269" cy="120" r="12" fill="#f7d24f" opacity=".16"/>
      <!-- the player arriving -->
      <rect x="286" y="132" width="14" height="26" fill="#3f6fb5"/>
      <rect x="289" y="118" width="10" height="14" fill="#e0a578"/>
      <rect x="286" y="113" width="16" height="5" fill="#b4552f"/>
      <rect x="283" y="158" width="6" height="14" fill="#2f3a55"/><rect x="295" y="158" width="6" height="14" fill="#2f3a55"/>
      <text x="186" y="42" fill="#e8dcc4" font-size="10" font-family="monospace" opacity=".7">FALLEN TREE</text>
      <text x="244" y="70" fill="#e8dcc4" font-size="10" font-family="monospace" opacity=".7">VANCE</text>
    </svg>`,
  }),
]);

/**
 * Builds the story intro overlay.
 *
 * @param {object} deps
 * @param {import('../../../engine/GameEngine.js').GameEngine} deps.engine the engine — the card
 *   pauses it under `'intro'` while open and registers a raw key listener for advancing/skipping
 * @param {() => void} [deps.onDone] called after the card closes (skip or final panel) — game.js
 *   returns to the title screen state and calls its normal startPlaying() there
 * @returns {{ root: HTMLElement, open: () => boolean, close: () => void, next: () => void,
 *            prev: () => void, skip: () => void, isOpen: () => boolean, slideIndex: () => number,
 *            destroy: () => void }|null}
 */
export function createIntroOverlay({ engine, onDone }) {
  // DOM-safe: real browsers have document.body; Node tests and the engine's stub document do not.
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }
  /** @type {boolean} */
  let open_ = false;
  let index = 0;
  let removeKeyListener = null;

  const root = document.createElement('div');
  root.className = 'hh-intro-root';
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: '65',
    background: 'radial-gradient(circle at 50% 20%, #182433 0%, #080c12 70%)',
    color: '#e8e2d0',
    font: '15px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    padding: '14px',
    boxSizing: 'border-box',
    overflow: 'auto',
  });

  const style = document.createElement('style');
  style.textContent = `
    .hh-intro-card { width: 100%; max-width: 720px; background: #121a24; border: 1px solid #2f4052; border-radius: 16px; padding: 18px; box-sizing: border-box; box-shadow: 0 20px 60px rgba(0,0,0,.55); }
    .hh-intro-art { width: 100%; aspect-ratio: 12 / 5; border-radius: 10px; overflow: hidden; border: 1px solid #283848; background: #0d141c; }
    .hh-intro-art svg { display: block; width: 100%; height: 100%; }
    .hh-intro-kicker { color: #e8b45a; font-size: 11px; letter-spacing: .16em; margin: 14px 0 4px; font-weight: 700; }
    .hh-intro-title { margin: 0 0 8px; font-size: clamp(21px, 4.5vw, 30px); line-height: 1.12; color: #f4ead8; }
    .hh-intro-body { margin: 0; color: #c8c2b2; font-size: clamp(14px, 2.3vw, 16px); line-height: 1.55; }
    .hh-intro-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
    .hh-intro-dots { display: flex; gap: 6px; }
    .hh-intro-dot { width: 8px; height: 8px; border-radius: 50%; background: #324354; }
    .hh-intro-dot.on { background: #e8b45a; }
    .hh-intro-actions { display: flex; gap: 8px; align-items: center; margin-left: auto; }
    .hh-intro-btn { border: 1px solid #3a4e62; background: #1b2836; color: #e8e2d0; border-radius: 8px; padding: 9px 14px; font: inherit; font-size: 13px; cursor: pointer; }
    .hh-intro-btn.primary { background: #e8b45a; border-color: #f0c878; color: #20180c; font-weight: 700; }
    .hh-intro-btn[disabled] { opacity: .35; cursor: default; }
    .hh-intro-hint { margin-top: 10px; color: #8f9aa5; font-size: 11px; text-align: center; }
    @media (max-width: 520px) { .hh-intro-card { padding: 12px; } .hh-intro-foot { margin-top: 12px; } .hh-intro-btn { padding: 10px 12px; } }
  `;
  root.appendChild(style);

  const card = document.createElement('div');
  card.className = 'hh-intro-card';
  root.appendChild(card);

  const art = document.createElement('div');
  art.className = 'hh-intro-art';
  card.appendChild(art);

  const kicker = document.createElement('div');
  kicker.className = 'hh-intro-kicker';
  card.appendChild(kicker);

  const title = document.createElement('h2');
  title.className = 'hh-intro-title';
  card.appendChild(title);

  const body = document.createElement('p');
  body.className = 'hh-intro-body';
  card.appendChild(body);

  const foot = document.createElement('div');
  foot.className = 'hh-intro-foot';
  card.appendChild(foot);

  const dots = document.createElement('div');
  dots.className = 'hh-intro-dots';
  foot.appendChild(dots);
  const dotEls = INTRO_SLIDES.map(() => {
    const dot = document.createElement('span');
    dot.className = 'hh-intro-dot';
    dots.appendChild(dot);
    return dot;
  });

  const actions = document.createElement('div');
  actions.className = 'hh-intro-actions';
  foot.appendChild(actions);

  const skipBtn = document.createElement('button');
  skipBtn.className = 'hh-intro-btn';
  skipBtn.type = 'button';
  skipBtn.textContent = 'Skip intro';
  actions.appendChild(skipBtn);

  const prevBtn = document.createElement('button');
  prevBtn.className = 'hh-intro-btn';
  prevBtn.type = 'button';
  prevBtn.textContent = 'Back';
  actions.appendChild(prevBtn);

  const nextBtn = document.createElement('button');
  nextBtn.className = 'hh-intro-btn primary';
  nextBtn.type = 'button';
  nextBtn.textContent = 'Next';
  actions.appendChild(nextBtn);

  const hint = document.createElement('div');
  hint.className = 'hh-intro-hint';
  hint.textContent = 'Tap / click or press Space / Enter to continue — Esc skips';
  card.appendChild(hint);

  document.body.appendChild(root);

  function render() {
    const slide = INTRO_SLIDES[index];
    art.innerHTML = slide.art;
    kicker.textContent = slide.kicker;
    title.textContent = slide.title;
    body.textContent = slide.body;
    dotEls.forEach((dot, i) => { dot.className = i === index ? 'hh-intro-dot on' : 'hh-intro-dot'; });
    prevBtn.disabled = index === 0;
    nextBtn.textContent = index === INTRO_SLIDES.length - 1 ? 'Begin' : 'Next';
    // Keep keyboard listeners in sync with the on-screen buttons.
    nextBtn.onclick = (event) => { event.stopPropagation(); next(); };
    prevBtn.onclick = (event) => { event.stopPropagation(); prev(); };
    skipBtn.onclick = (event) => { event.stopPropagation(); skip(); };
  }

  function close() {
    if (!open_) return false;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('intro');
    return true;
  }

  function finish() {
    if (!open_) return;
    open_ = false;
    root.style.display = 'none';
    engine?.resume?.('intro');
    onDone?.();
  }

  function next() {
    if (!open_) return;
    if (index >= INTRO_SLIDES.length - 1) {
      finish();
      return;
    }
    index += 1;
    render();
  }

  function prev() {
    if (!open_ || index <= 0) return;
    index -= 1;
    render();
  }

  function skip() {
    if (!open_) return;
    finish();
  }

  function open() {
    if (open_) return false;
    open_ = true;
    index = 0;
    render();
    root.style.display = 'flex';
    engine?.pause?.('intro');
    return true;
  }

  // Clicking/tapping the scene/card advances (buttons stop propagation).
  root.addEventListener('pointerdown', (event) => {
    if (!open_) return;
    if (event.target === skipBtn || event.target === prevBtn || event.target === nextBtn) return;
    next();
  });

  removeKeyListener = engine?.input?.addKeyListener?.((event) => {
    if (!open_) return false;
    const code = event.code;
    if (code === 'Escape') {
      skip();
      return true;
    }
    if (code === 'ArrowLeft' || code === 'Backspace') {
      prev();
      return true;
    }
    if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter' || code === 'ArrowRight' || code === 'KeyE') {
      next();
      return true;
    }
    return true; // swallow every other key while the story card is up
  });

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
    next,
    prev,
    skip,
    destroy,
    isOpen: () => open_,
    slideIndex: () => index,
  };
}
