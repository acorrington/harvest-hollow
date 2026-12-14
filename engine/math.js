/**
 * math.js — game-agnostic numeric helpers for the engine runtime (Phase 1 extraction).
 *
 * No world constants, no branding, no imports: everything here is pure maths a game can
 * call from anywhere inside `src/engine/` or hand to its own code.
 *
 * @module math
 */

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * @param {number} value
 * @returns {number} `value` clamped to `[0, 1]`.
 */
export function clamp01(value) {
  return clamp(value, 0, 1);
}

/**
 * Frame-rate independent smoothing factor, for `x += (target - x) * smoothing(rate, dt)`.
 * @param {number} rate Higher snaps faster. Per-second rate, so dt is irrelevant to the feel.
 * @param {number} dt   Seconds.
 * @returns {number} The blend factor for this step, in `(0, 1)`.
 */
export function smoothing(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

/**
 * mulberry32: tiny deterministic PRNG. Seeded, so generated layouts are reproducible.
 * @param {number} seed
 * @returns {() => number} Successive values in `[0, 1)`.
 */
export function makeRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}