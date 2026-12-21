/**
 * TouchControls.js — the shell's Milestone 6 mobile touch layer (Gate-1 consult, thread
 * a5402760, Q1/Q4/Q7): a left-thumb 8-way joystick that rests visibly in the lower-left corner
 * and floats under the thumb anywhere on the left 45% of the screen when touched, a right
 * 2-button cluster (Q-180: one smart context action primary + Lantern with tap-toggle /
 * long-press oil quick-use and a live fuel ring), a compact MAP / Pause top row, and a
 * bottom-centre tappable hotbar strip that replaces the canvas hotbar row in touch mode.
 *
 * Architecture rules baked in from the consult:
 *
 *   - The top-right row is MAP / Pause (Q-180: SAVE and CRAFT were duplicates of the pause menu's
 *     own 'Save & Load' and 'Craft Torch' rows, so the row shrank to a single 44px strip in
 *     portrait and stops eating the top-right corner of the field).
 *   - The right cluster's single primary button (Q-180) follows the pure `contextAction` read:
 *     `interact` kinds (TALK / READ / INSPECT / HARVEST) call the shell helper once on
 *     pointer-down; `tool` kinds (TILL / WATER / SOW / MINE / CHOP / SWING / USE) press and
 *     release the virtual Space code through touchInput so hold-to-charge still works. Space
 *     ownership is latched to the pressing pointer, never re-read from the live context on release.
 *   - Every button reports into the {@link touchInput} state machine as a REAL virtual key code
 *     (joystick -> KeyW/A/S/D + ShiftLeft, Tool -> Space), so the engine's action names, the
 *     shell's CODE_TO_ACTION rebinds and the merged input view all work unchanged. Nothing here
 *     ever synthesizes a KeyboardEvent — the hotkey-shaped buttons (lantern, oil, pause, save,
 *     craft, mute) call the injected named shell helpers DIRECTLY.
 *   - Per-thumb tracking: every control captures its own `pointerId` (`setPointerCapture`) and
 *     the joystick owns at most one pointer at a time; `pointercancel` ends the thumb exactly
 *     like a lift. {@link suspend} drops ALL state on blur/visibilitychange/engine pause,
 *     mirroring `InputManager.clearAllStates` (an empty held set halts the farmer; no stale
 *     edge may survive a focus loss).
 *   - The joystick's Run hysteresis (engage >= 0.78 / release <= 0.65) lives in touchInput —
 *     this module only normalizes dx/dy by the stick radius and forwards. Magnitudes past the
 *     base may exceed 1; the thresholds cap their meaning.
 *   - Hotbar taps call the SAME `actions.selectSlot(index)` helper the Digit1-8 keys and the
 *     MouseWheel arm drive (its `!player.usingTool` guard applies to touch too). The strip syncs
 *     on a dirty signature, never per-frame innerHTML.
 *   - Targets are >= 44 CSS px, positioned through `env(safe-area-inset-*)`; narrow portrait
 *     shrinks slots to 38px and the strip becomes a horizontal swipe (overflow-x).
 *
 * DOM-safe like every overlay here: answers `null` without a `document.body` (the headless
 * engine test installs a stub document without one), and the shell optional-chains every call.
 *
 * @module touch/TouchControls
 */

import { fingerDistance, isPinchMotion, pinchRatio } from './pinch.js';
// Q-184: swallow the trailing synthetic click of a tap that opened a DOM overlay from pointerdown.
import { armOpeningClickGuard } from './clickGuard.js';

/** The joystick's normalization radius in CSS px — dx/dy are divided by this before moveStick. */
export const TOUCH_STICK_RADIUS = 56;

/**
 * Pointer capture can throw `NotFoundError` when the pointer is already gone (fast synthetic
 * taps, a cancelled touch); capture is an optimisation, so a failure must never break the input.
 */
function capturePointer(element, pointerId) {
  try {
    element?.setPointerCapture?.(pointerId);
  } catch {
    // no active pointer with that id — the overlay still tracks it by pointerId
  }
}

/** How long the lantern button must be held before the oil quick-use fires (ms). */
export const TOUCH_LANTERN_HOLD_MS = 450;

/**
 * Builds the touch control overlay. Returns `null` under a headless document; the shell
 * constructs it once at boot (after `engine.input` exists) and shows/hides it as the touch mode
 * and screen change.
 *
 * @param {object} options
 * @param {object} options.touchInput the {@link createTouchInputState} machine — the buttons
 *   report virtual codes through it and {@link step} drains it (the shell registers a system at
 *   order -10 that calls `step()` BEFORE world@10/work@15).
 * @param {object} options.actions the named shell helpers, called DIRECTLY (never synthesized
 *   KeyboardEvents):
 *   - `selectSlot(index)` — the same helper Digit1-8 / MouseWheel drive (`usingTool` guarded);
 *   - `interact()` — the Secondary Interact ruling: `tryInteract(null) || (loc === world && tryHarvest(null))`;
 *   - `lanternToggle()` / `lanternOil()` — tap-toggle and long-press quick-use;
 *   - `pause()`, `save()`, `craft()`, `muteToggle()` — the top-right row.
 * @param {() => { slots: Array<{ name?: string, stack?: number, color?: string }|null>, selected: number, usingTool: boolean }} [options.readHotbar]
 *   The hotbar read — 8 slots, the selected index, and whether a tool swing owns the hand
 *   (slots dim while true; the shell helper still guards the call). Omitted hides the strip.
 * @param {() => { fuel: number, isOn: boolean, oil: number }} [options.readLantern] The lantern
 *   read for the fuel ring. Omitted hides the ring.
 * @param {() => { kind: 'interact'|'tool', label: string }} [options.readAction] Q-180: the smart
 *   primary button's current action (the pure `contextAction` read). Omitted -> a plain USE tool
 *   button riding virtual Space.
 * @returns {{
 *   root: HTMLElement,
 *   show: () => void,
 *   hide: () => void,
 *   isVisible: () => boolean,
 *   step: () => void,
 *   suspend: () => void,
 *   setEnabled: (on: boolean) => void,
 *   setMuted: (muted: boolean) => void,
 *   destroy: () => void,
 * }|null}
 */
export function createTouchControls({ touchInput, actions = {}, readHotbar, readLantern, readAction }) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  // --- Scoped stylesheet: media queries and env() can't live in inline styles ------------------
  // One prefix-scoped sheet, removed with the root. Class names all start with `hh-tc-`.
  const style = document.createElement('style');
  style.id = 'hh-touch-controls-style';
  style.textContent = `
.hh-tc-root { position: fixed; inset: 0; pointer-events: none; z-index: 40;
  user-select: none; -webkit-user-select: none; touch-action: none;
  font: 12px ui-monospace, "Cascadia Mono", Consolas, monospace; }
.hh-tc-root .hh-tc-ctl { pointer-events: auto; }
.hh-tc-root.hh-tc-disabled .hh-tc-ctl { pointer-events: none; opacity: 0.35; }
.hh-tc-zone { position: absolute; left: 0; top: 0; width: 45%; height: 100%; }
/* The stick rests docked in the lower-left (above the hotbar strip) so the player can SEE that a
   joystick exists; a touch on the left 45% zone lifts it under the thumb (hh-tc-floating), and
   lifting the thumb docks it again. */
.hh-tc-stick { position: absolute; width: 112px; height: 112px; border-radius: 50%;
  border: 2px solid rgba(240,230,214,0.45); background: rgba(14,18,13,0.42);
  box-shadow: 0 2px 10px rgba(0,0,0,0.35);
  left: calc(24px + env(safe-area-inset-left)); bottom: calc(108px + env(safe-area-inset-bottom));
  margin: 0; }
.hh-tc-stick.hh-tc-active { border-color: rgba(240,230,214,0.82); background: rgba(14,18,13,0.56); }
.hh-tc-stick.hh-tc-floating { left: 0; top: 0; bottom: auto; margin: -56px 0 0 -56px; }
.hh-tc-knob { position: absolute; left: 50%; top: 50%; width: 48px; height: 48px; margin: -24px 0 0 -24px;
  border-radius: 50%; background: rgba(240,230,214,0.55); box-shadow: 0 1px 4px rgba(0,0,0,0.45); }
.hh-tc-stick.hh-tc-active .hh-tc-knob { background: rgba(240,230,214,0.82); }
.hh-tc-stick-label { position: absolute; left: 0; right: 0; bottom: -20px; text-align: center;
  font: bold 10px ui-monospace, monospace; letter-spacing: 1.2px;
  color: rgba(240,230,214,0.85); text-shadow: 0 1px 2px rgba(0,0,0,0.9); }
.hh-tc-root.hh-tc-disabled .hh-tc-stick { opacity: 0.35; }
.hh-tc-toprow { position: absolute; top: calc(8px + env(safe-area-inset-top));
  right: calc(8px + env(safe-area-inset-right)); display: flex; gap: 6px; }
.hh-tc-topbtn { width: 44px; height: 44px; border-radius: 8px; border: 1px solid rgba(240,230,214,0.30);
  background: rgba(14,18,13,0.80); color: #e8dcc4; font: bold 11px ui-monospace, monospace;
  letter-spacing: 0.5px; cursor: pointer; padding: 0; }
.hh-tc-topbtn:active, .hh-tc-ctl.hh-tc-pressed { background: rgba(240,230,214,0.25); }
.hh-tc-cluster { position: absolute; right: calc(10px + env(safe-area-inset-right));
  bottom: calc(88px + env(safe-area-inset-bottom)); display: flex; flex-direction: column;
  align-items: center; gap: 10px; }
.hh-tc-btn { width: 56px; height: 56px; border-radius: 50%; border: 1px solid rgba(240,230,214,0.30);
  background: rgba(14,18,13,0.80); color: #e8dcc4; font: bold 11px ui-monospace, monospace;
  cursor: pointer; padding: 0; }
/* Q-180: one large context primary (78px) under the 68px lantern ring — two controls where the
   old strip stacked three (ring + USE + TOOL). The data-kind attribute styles the two
   semantics: interact (warm amber, one-shot tap) vs tool (bone, press/hold-charge). */
.hh-tc-btn.hh-tc-primary { width: 78px; height: 78px; font-size: 12px; letter-spacing: 0.4px;
  border-width: 2px; color: #f4ead8; }
.hh-tc-btn.hh-tc-primary[data-kind="interact"] { border-color: #f0c878; background: rgba(64,48,22,0.90); }
.hh-tc-btn.hh-tc-primary[data-kind="tool"] { border-color: rgba(240,230,214,0.42); }
.hh-tc-ring { width: 68px; height: 68px; border-radius: 50%; display: flex;
  align-items: center; justify-content: center; }
.hh-tc-ring .hh-tc-btn { width: 52px; height: 52px; }
.hh-tc-hotbar { position: absolute; left: 50%; transform: translateX(-50%);
  bottom: calc(10px + env(safe-area-inset-bottom)); display: flex; gap: 6px; }
.hh-tc-slot { width: 44px; height: 44px; border-radius: 6px; border: 1px solid rgba(240,230,214,0.22);
  background: rgba(8,10,8,0.55); color: #efe6d8; font: bold 12px ui-monospace, monospace;
  cursor: pointer; padding: 0; position: relative; }
.hh-tc-slot.hh-tc-selected { border-color: #f0e6d6; background: rgba(240,230,214,0.18); }
.hh-tc-slot .hh-tc-stack { position: absolute; right: 3px; bottom: 2px; font: 10px ui-monospace, monospace;
  color: #e8c56a; }
.hh-tc-slot .hh-tc-swatch { position: absolute; left: 6px; top: 6px; right: 6px; bottom: 6px;
  border-radius: 3px; opacity: 0.85; }
@media (max-width: 700px) and (orientation: portrait) {
  .hh-tc-hotbar { gap: 4px; max-width: calc(100vw - 24px); overflow-x: auto; }
  .hh-tc-slot { width: 38px; height: 38px; flex: 0 0 auto; }
}
/* Milestone 6 (portrait verification): the canvas HUD card owns the top-left ~270px. Below
   ~480px wide a single 4-button row (194px, right-anchored) lands ON the card — wrap it into a
   2x2 grid hugging the right edge instead (94px wide, two 44px rows). Rows stay >= 44px taps. */
@media (max-width: 560px) and (orientation: portrait) {
  .hh-tc-toprow { flex-wrap: wrap; justify-content: flex-end; width: 94px; }
}
`;
  document.head?.appendChild(style);

  // --- DOM ------------------------------------------------------------------------------------
  const root = document.createElement('div');
  root.className = 'hh-tc-root';
  root.style.display = 'none';
  document.body.appendChild(root);

  /**
   * Joystick: a capture zone over the left 45%, and a base/knob pair that rests docked at the
   * lower-left and floats under the thumb while a pointer owns it. The base has `pointer-events:
   * none` (root default), so touching the docked stick lands on the zone underneath and simply
   * pins the floating copy at the same spot.
   */
  const zone = document.createElement('div');
  zone.className = 'hh-tc-zone hh-tc-ctl';
  root.appendChild(zone);
  const stickBase = document.createElement('div');
  stickBase.className = 'hh-tc-stick';
  const stickKnob = document.createElement('div');
  stickKnob.className = 'hh-tc-knob';
  stickBase.appendChild(stickKnob);
  const stickLabel = document.createElement('span');
  stickLabel.className = 'hh-tc-stick-label';
  stickLabel.textContent = 'MOVE';
  stickBase.appendChild(stickLabel);
  root.appendChild(stickBase);

  /** The pointer that owns the joystick, if any — one thumb, ever (consult Q1). */
  let stickPointerId = null;
  // M14 (Q-190): double-tap on the joystick zone (two short, motionless taps inside 340 ms)
  // calls `actions.dodge?.()` — the touch gesture for the dodge-step.
  let zoneTapStart = 0;
  let zoneTapMoved = false;
  let lastZoneTapAt = 0;
  const nowMs = (event) => (typeof event?.timeStamp === 'number' && event.timeStamp > 0 ? event.timeStamp : Date.now());

  /** Top-right row: Pause / Save / Craft / Mute. */
  const topRow = document.createElement('div');
  topRow.className = 'hh-tc-toprow';
  root.appendChild(topRow);

  function makeTopButton(label, run) {
    const button = document.createElement('button');
    // `hh-tc-ctl` is the hit-test contract: the root is `pointer-events: none` and only
    // `.hh-tc-ctl` re-enables it (and the disabled state dims + mutes it). The top row must
    // carry the class too — without it Pause/Save/Craft/Mute render but never receive a tap.
    button.className = 'hh-tc-topbtn hh-tc-ctl';
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      // Q-184: MAP / II open overlays synchronously — keep this tap's trailing click from landing
      // on whatever button the new card puts under the finger.
      armOpeningClickGuard();
      run();
    });
    topRow.appendChild(button);
    return button;
  }

  // Milestone 9 moved MUTE to the pause menu; Q-180 drops SAVE and CRAFT from the strip too because
  // the SAME pause menu already carries 'Save & Load' and 'Craft Torch' rows. The top row is now a
  // two-button strip (MAP / II = pause) — one 44px row in portrait, half the old 2x2 block.
  makeTopButton('MAP', () => actions.map?.());
  makeTopButton('II', () => actions.pause?.());

  /** Right cluster, top to bottom: Lantern (ring), the one smart context action primary (Q-180). */
  const cluster = document.createElement('div');
  cluster.className = 'hh-tc-cluster';
  root.appendChild(cluster);

  const lanternRing = document.createElement('div');
  lanternRing.className = 'hh-tc-ring';
  cluster.appendChild(lanternRing);
  const lanternButton = document.createElement('button');
  lanternButton.className = 'hh-tc-btn hh-tc-ctl';
  lanternButton.type = 'button';
  lanternButton.textContent = 'LAMP';
  lanternRing.appendChild(lanternButton);

  const primaryButton = document.createElement('button');
  primaryButton.className = 'hh-tc-btn hh-tc-primary hh-tc-ctl';
  primaryButton.type = 'button';
  primaryButton.dataset.kind = 'tool';
  primaryButton.textContent = 'USE';
  cluster.appendChild(primaryButton);

  /** Bottom-centre hotbar strip — hidden entirely when `readHotbar` is omitted. */
  const hotbar = document.createElement('div');
  hotbar.className = 'hh-tc-hotbar';
  hotbar.style.display = typeof readHotbar === 'function' ? 'flex' : 'none';
  root.appendChild(hotbar);

  // --- Lantern: tap toggles, long-press quick-uses oil ------------------------------------------
  /** @type {number|null} The pending hold timer, or null when no finger is down. */
  let lanternTimer = null;
  /** @type {boolean} Whether the hold already fired (so the lift must not also tap). */
  let lanternHoldFired = false;

  function clearLanternHold() {
    if (lanternTimer !== null) {
      clearTimeout(lanternTimer);
      lanternTimer = null;
    }
  }

  lanternButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    capturePointer(lanternButton, event.pointerId);
    lanternHoldFired = false;
    lanternButton.classList.add('hh-tc-pressed');
    clearLanternHold();
    lanternTimer = setTimeout(() => {
      lanternTimer = null;
      lanternHoldFired = true;
      actions.lanternOil?.();
    }, TOUCH_LANTERN_HOLD_MS);
  });

  function lanternUp(event) {
    event?.preventDefault?.();
    lanternButton.classList.remove('hh-tc-pressed');
    if (lanternTimer === null) return; // the hold already fired — the lift does nothing
    clearLanternHold();
    if (!lanternHoldFired) actions.lanternToggle?.();
    lanternHoldFired = false;
  }
  lanternButton.addEventListener('pointerup', lanternUp);
  lanternButton.addEventListener('pointercancel', (event) => {
    event.preventDefault();
    lanternButton.classList.remove('hh-tc-pressed');
    clearLanternHold();
    lanternHoldFired = false;
  });

  // --- Q-180 primary smart action: one thumb button, verb follows the facing read ----------------
  // `interact` kinds fire the shell's Secondary Interact helper once on pointer-down (talk / read
  // / inspect / harvest — all one-shot). `tool` kinds press and release virtual Space through the
  // state machine: hold-charge rides the SAME held state the keyboard's UseTool gives — the work
  // system polls `isKeyDown('UseTool')` through the merged view, so a held finger charges and a
  // tap swings. The Space ownership is latched to the pressing pointer at pointer-down (review
  // blocker 1): even if the synced context flips to a prompt mid-hold, pointer-up releases the
  // exact virtual key this pointer pressed — Space can never stick down.
  /** @type {number|null} The pointer holding the primary button, if any. */
  let primaryPointerId = null;
  /** True when the pointer that owns the primary pressed virtual Space (tool mode at press). */
  let primarySpaceHeld = false;
  /** The last synced context signature; unchanged reads skip every DOM touch. */
  let primarySignature = '';

  function currentAction() {
    if (typeof readAction === 'function') {
      const a = readAction();
      if (a != null && (a.kind === 'interact' || a.kind === 'tool')
        && typeof a.label === 'string' && a.label.length > 0) {
        return { kind: a.kind, label: a.label };
      }
    }
    return { kind: 'tool', label: 'USE' };
  }

  primaryButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (primaryPointerId !== null) return; // one thumb per button; a stray second finger is ignored
    const action = currentAction();
    primaryPointerId = event.pointerId;
    capturePointer(primaryButton, event.pointerId);
    primaryButton.classList.add('hh-tc-pressed');
    if (action.kind === 'interact') {
      primarySpaceHeld = false;
      // Q-184: an interact press can open DialogueOverlay / the notice board / the epilogue /
      // the mine prompt on pointerdown — swallow this tap's trailing click so it cannot hit a
      // button in the newly opened card (the Vance "TALK -> straight to his shop" bug).
      armOpeningClickGuard();
      actions.interact?.();
    } else {
      primarySpaceHeld = true;
      touchInput.press('Space');
    }
  });
  function primaryRelease(event) {
    if (primaryPointerId === null || (event && event.pointerId !== primaryPointerId)) return;
    primaryPointerId = null;
    primaryButton.classList.remove('hh-tc-pressed');
    if (primarySpaceHeld) {
      primarySpaceHeld = false;
      touchInput.release('Space');
    }
  }
  primaryButton.addEventListener('pointerup', primaryRelease);
  primaryButton.addEventListener('pointercancel', primaryRelease);
  // A capture loss (browser gesture takeover) must never leave the code held.
  primaryButton.addEventListener('lostpointercapture', primaryRelease);

  function syncAction() {
    const action = currentAction();
    const signature = `${action.kind}|${action.label}`;
    if (signature === primarySignature) return;
    primarySignature = signature;
    primaryButton.textContent = action.label;
    primaryButton.dataset.kind = action.kind;
  }

  // --- Joystick: docked at rest, floating at the thumb while held, per-pointer capture -----------
  /** Returns the base to its docked corner and recentres the knob (no pointer owns it). */
  function dockStick() {
    stickBase.classList.remove('hh-tc-floating', 'hh-tc-active');
    stickBase.style.left = '';
    stickBase.style.top = '';
    stickKnob.style.transform = 'translate(0px, 0px)';
  }

  zone.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (stickPointerId !== null) return; // the stick owns one thumb; extras fall to the buttons
    stickPointerId = event.pointerId;
    zoneTapStart = nowMs(event);
    zoneTapMoved = false;
    capturePointer(zone, event.pointerId);
    stickBase.classList.add('hh-tc-floating', 'hh-tc-active');
    stickBase.style.left = `${event.clientX}px`;
    stickBase.style.top = `${event.clientY}px`;
    stickKnob.style.transform = 'translate(0px, 0px)';
    touchInput.moveStick(event.pointerId, 0, 0);
  });

  zone.addEventListener('pointermove', (event) => {
    if (event.pointerId !== stickPointerId) return;
    event.preventDefault();
    const rect = stickBase.getBoundingClientRect();
    const baseX = rect.left + rect.width / 2;
    const baseY = rect.top + rect.height / 2;
    const dx = (event.clientX - baseX) / TOUCH_STICK_RADIUS;
    const dy = (event.clientY - baseY) / TOUCH_STICK_RADIUS;
    if (Math.hypot(dx, dy) > 0.15) zoneTapMoved = true;
    touchInput.moveStick(event.pointerId, dx, dy);
    // The knob tracks the raw thumb offset, clamped to the base's edge for honest feedback.
    const px = dx * TOUCH_STICK_RADIUS;
    const py = dy * TOUCH_STICK_RADIUS;
    const mag = Math.hypot(px, py);
    const clamped = mag > TOUCH_STICK_RADIUS ? TOUCH_STICK_RADIUS / mag : 1;
    stickKnob.style.transform = `translate(${px * clamped}px, ${py * clamped}px)`;
  });

  function stickEnd(event) {
    if (event.pointerId !== stickPointerId) return;
    touchInput.endStick(event.pointerId);
    stickPointerId = null;
    dockStick();
    // M14 (Q-190): a short motionless tap can be the first half of a double-tap dodge.
    if (event == null || event.type === 'pointerup' || event.type === 'lostpointercapture') {
      const at = nowMs(event);
      const shortTap = !zoneTapMoved && at - zoneTapStart >= 0 && at - zoneTapStart <= 260;
      if (shortTap) {
        if (lastZoneTapAt > 0 && at - lastZoneTapAt <= 340) {
          lastZoneTapAt = 0;
          actions.dodge?.();
        } else {
          lastZoneTapAt = at;
        }
      } else {
        lastZoneTapAt = 0;
      }
    } else {
      // pointercancel: never let a cancelled tap pair with the next one into a surprise dodge.
      zoneTapStart = 0;
      zoneTapMoved = false;
      lastZoneTapAt = 0;
    }
  }
  zone.addEventListener('pointerup', stickEnd);
  zone.addEventListener('pointercancel', stickEnd);
  zone.addEventListener('lostpointercapture', stickEnd);

  // --- Pinch to zoom (Milestone 7) -------------------------------------------------------------
  // Only pointers that start on the WORLD (the canvas) join a pinch: every strip control is an
  // `.hh-tc-ctl` element with its own capture, and the joystick zone eats the first thumb, so a
  // two-finger pinch is two touches on the open canvas. The gesture sends a RATIO against the
  // distance it began at; the shell anchors the scale (Gate-1 Q2), so the zoom never drifts by
  // accumulating per-move factors. Gate-2 blocker 2: the pair must TRAVEL the slop before it counts
  // as a pinch, so capacitive jitter never persists a zoom the player did not ask for.
  const canvasForPinch = typeof document !== 'undefined' ? document.getElementById('game') : null;
  /** @type {Map<number, {x: number, y: number}>} */
  const pinchPointers = new Map();
  let pinchStartDistance = 0;
  let pinchActive = false;
  /** Removes the four canvas listeners — `destroy()` calls it. */
  let detachPinch = null;

  function pinchReset() {
    pinchPointers.clear();
    pinchStartDistance = 0;
    if (pinchActive) actions.pinchEnd?.();
    pinchActive = false;
  }

  if (canvasForPinch && typeof canvasForPinch.addEventListener === 'function') {
    const onPinchDown = (event) => {
      if (event.pointerType !== 'touch') return;
      pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchPointers.size === 2) {
        const [a, b] = [...pinchPointers.values()];
        pinchStartDistance = fingerDistance(a, b);
        pinchActive = false; // the slop decides, not the first two contacts
      }
    };

    const onPinchMove = (event) => {
      if (!pinchPointers.has(event.pointerId)) return;
      pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchPointers.size < 2) return;
      const [a, b] = [...pinchPointers.values()];
      const distance = fingerDistance(a, b);
      if (!pinchActive) {
        if (!isPinchMotion(pinchStartDistance, distance)) return;
        pinchActive = true;
        actions.pinchStart?.();
      }
      actions.pinchTo?.(pinchRatio(pinchStartDistance, distance));
    };

    const onPinchEnd = (event) => {
      if (!pinchPointers.has(event.pointerId)) return;
      pinchPointers.delete(event.pointerId);
      if (!pinchActive) return;
      // Any pinch finger lifting ends the gesture; the surviving finger is drained so it cannot
      // slide into a surprise one-finger zoom (Gate-1 Q2). The shell persists on this call only.
      pinchActive = false;
      pinchPointers.clear();
      pinchStartDistance = 0;
      actions.pinchEnd?.();
    };

    canvasForPinch.addEventListener('pointerdown', onPinchDown, { passive: true });
    canvasForPinch.addEventListener('pointermove', onPinchMove, { passive: true });
    canvasForPinch.addEventListener('pointerup', onPinchEnd);
    canvasForPinch.addEventListener('pointercancel', onPinchEnd);
    detachPinch = () => {
      canvasForPinch.removeEventListener('pointerdown', onPinchDown);
      canvasForPinch.removeEventListener('pointermove', onPinchMove);
      canvasForPinch.removeEventListener('pointerup', onPinchEnd);
      canvasForPinch.removeEventListener('pointercancel', onPinchEnd);
    };
  }

  // --- Hotbar strip: dirty-signature sync, taps ride the shell's own selection helper --------------
  /** @type {Array<{ button: HTMLElement, stack: HTMLElement|null }>} */
  let slotButtons = [];
  /** The signature of the last synced strip — unchanged reads skip every DOM touch. */
  let hotbarSignature = '';

  // Build the eight slot buttons once at construction; syncHotbar only repaints them.
  if (typeof readHotbar === 'function') buildHotbar();

  function buildHotbar() {
    hotbar.textContent = '';
    slotButtons = [];
    for (let i = 0; i < 8; i++) {
      const button = document.createElement('button');
      button.className = 'hh-tc-slot hh-tc-ctl';
      button.type = 'button';
      const letter = document.createElement('span');
      letter.textContent = '·';
      button.appendChild(letter);
      const stack = document.createElement('span');
      stack.className = 'hh-tc-stack';
      stack.style.display = 'none';
      button.appendChild(stack);
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        // The EXACT helper Digit1-8 and MouseWheel drive — its `usingTool` guard covers touch.
        actions.selectSlot?.(i);
      });
      hotbar.appendChild(button);
      slotButtons.push({ button, stack });
    }
  }

  function syncHotbar() {
    if (typeof readHotbar !== 'function' || slotButtons.length === 0) return;
    const state = readHotbar();
    const slots = state?.slots ?? [];
    const selected = state?.selected ?? -1;
    const usingTool = state?.usingTool === true;
    let signature = `${selected}|${usingTool ? 1 : 0}|`;
    for (let i = 0; i < 8; i++) {
      const slot = slots[i];
      signature += slot == null ? '-|' : `${slot.name ?? '?'}|${slot.stack ?? 1}|${slot.color ?? ''}|`;
    }
    if (signature === hotbarSignature) return;
    hotbarSignature = signature;
    for (let i = 0; i < 8; i++) {
      const slot = slots[i];
      const cell = slotButtons[i];
      const letter = cell.button.firstElementChild;
      if (slot == null) {
        letter.textContent = '·';
        cell.button.style.background = '';
        cell.button.style.borderRadius = '';
        cell.stack.style.display = 'none';
      } else {
        letter.textContent = String(slot.name ?? '?').charAt(0).toUpperCase();
        // A tool slot carries its chip colour — render it as a swatch behind the letter, the
        // same read the canvas row makes through TOOLS.
        if (typeof slot.color === 'string' && slot.color !== '') {
          cell.button.style.background = slot.color;
        } else {
          cell.button.style.background = '';
        }
        if ((slot.stack ?? 1) > 1) {
          cell.stack.textContent = String(slot.stack);
          cell.stack.style.display = 'block';
        } else {
          cell.stack.style.display = 'none';
        }
      }
      cell.button.classList.toggle('hh-tc-selected', i === selected);
      // Dim while a swing owns the hand — the shell helper still guards the call itself.
      cell.button.style.opacity = usingTool ? '0.5' : '';
    }
  }

  // --- Lantern fuel ring: conic-gradient sweep, synced on the rounded fuel/isOn/oil signature ----
  let lanternSignature = '';

  function syncLantern() {
    if (typeof readLantern !== 'function') return;
    const state = readLantern();
    const fuel = Math.max(0, Math.round(state?.fuel ?? 0));
    const isOn = state?.isOn === true;
    const oil = Math.max(0, state?.oil ?? 0);
    const signature = `${fuel}|${isOn ? 1 : 0}|${oil}`;
    if (signature === lanternSignature) return;
    lanternSignature = signature;
    const fraction = Math.min(1, fuel / 100);
    // Lit lantern: warm gold sweep; unlit: dim bone; empty: a red warning rim. The ring reads the
    // same persisted tank the canvas HUD bar reads (`session.state.night.lantern`).
    const color = fuel <= 0 ? '#a04036' : isOn ? '#e8c56a' : '#9c8f7d';
    lanternRing.style.background = `conic-gradient(${color} ${fraction * 360}deg, rgba(240,230,214,0.12) 0deg)`;
    lanternButton.style.opacity = oil <= 0 && fuel <= 0 ? '0.6' : '';
  }

  // --- Lifecycle ----------------------------------------------------------------------------------
  let visible = false;

  function show() {
    visible = true;
    root.style.display = 'block';
    syncAction();
  }

  function hide() {
    visible = false;
    root.style.display = 'none';
    suspend();
  }

  /**
   * Drops ALL touch state and resets the visuals — blur, visibilitychange, engine pause and
   * hide all funnel here. Mirrors `InputManager.clearAllStates`: no held code, no edge, no
   * thumb survives the focus loss, so nothing keeps walking behind a menu.
   */
  function suspend() {
    touchInput.clearAll();
    stickPointerId = null;
    dockStick();
    // M14 (Q-190): a tap captured before an overlay/cancel must not pair with a later tap.
    zoneTapStart = 0;
    zoneTapMoved = false;
    lastZoneTapAt = 0;
    primaryPointerId = null;
    primarySpaceHeld = false;
    primaryButton.classList.remove('hh-tc-pressed');
    lanternButton.classList.remove('hh-tc-pressed');
    clearLanternHold();
    lanternHoldFired = false;
    // A pinch must not survive a focus loss: its fingers will never report the lift that ends it.
    pinchReset();
  }

  /**
   * Disables interaction while a DOM overlay (shop, dialogue, save menu, pause) owns the screen —
   * the strip dims and every control stops answering pointers. The overlays with a solid
   * backdrop block touches by z-order alone, but DialogueOverlay is `pointerEvents: 'none'`, so
   * the shell MUST call this to keep the joystick from firing under a conversation.
   */
  function setEnabled(on) {
    root.classList.toggle('hh-tc-disabled', on !== true);
    if (on !== true) suspend();
  }

  // Mute's MUTE/SOUND toggle label lives on the pause menu now (Milestone 9: the top row carries
  // MAP instead); this stays as a harmless no-op so the shell's existing call site keeps working.
  function setMuted(_muted) {}

  // Focus loss and tab-hiding drop state regardless of what the engine does with its pause.
  /** @type {(() => void)|null} The visibilitychange handler, kept so destroy() can remove it. */
  let onVisibilityChange = null;
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('blur', suspend);
    onVisibilityChange = () => {
      if (document.hidden === true) suspend();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  /**
   * The per-tick drain: the shell registers a system at order -10 (`touchControls.step()`) that
   * runs BEFORE world@10 and work@15, mirroring `InputManager.updateStates` — the queue folds
   * into held/edges exactly once per tick, then the dirty UI signatures resync.
   */
  function step() {
    touchInput.step();
    syncHotbar();
    syncLantern();
    syncAction();
  }

  function destroy() {
    suspend();
    detachPinch?.();
    if (typeof window !== 'undefined') window.removeEventListener('blur', suspend);
    if (onVisibilityChange) document.removeEventListener('visibilitychange', onVisibilityChange);
    style.remove();
    root.remove();
  }

  /**
   * The DOM hotbar strip's top edge in viewport CSS px, or null while hidden. The shell's HUD reads
   * this so the canvas hint line always lifts clear of the strip whatever the safe-area inset is.
   * @returns {number|null}
   */
  function stripTop() {
    if (!visible) return null;
    const rect = hotbar.getBoundingClientRect?.();
    return rect && rect.height > 0 ? rect.top : null;
  }

  return {
    root,
    show,
    hide,
    isVisible() {
      return visible;
    },
    stripTop,
    step,
    suspend,
    setEnabled,
    setMuted,
    destroy,
  };
}