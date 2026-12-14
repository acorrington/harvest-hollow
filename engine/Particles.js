/**
 * Particles.js — the engine runtime's particle pool (Phase 1 extraction).
 *
 * Game-agnostic: fixed capacity, allocation-free, and a full pool degrades instead of growing.
 * A game supplies colors, counts and gravity through the seed; the pool owns recycling.
 *
 * @module Particles
 */

/**
 * @typedef {Object} ParticleSeed
 * @property {number} x
 * @property {number} y
 * @property {number} [vx] Pixels per second.
 * @property {number} [vy]
 * @property {number} [ttl] Seconds.
 * @property {string} [color]
 * @property {number} [size]
 * @property {number} [gravity] Pixels per second^2.
 * @property {'square'|'spark'} [kind]
 */

export class Particles {
  /** @param {number} [capacity=420] */
  constructor(capacity = 420) {
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.items[i] = { alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, ttl: 0, size: 2, color: '#fff', gravity: 0, kind: 'square' };
    }
    this.cursor = 0;
    this.capacity = capacity;
  }

  /** @param {Partial<ParticleSeed>} seed */
  spawn(seed) {
    // Wrap-around cursor: overwriting the oldest is the correct behaviour when the pool is full.
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    p.alive = true;
    p.x = seed.x ?? 0;
    p.y = seed.y ?? 0;
    p.vx = seed.vx ?? 0;
    p.vy = seed.vy ?? 0;
    p.life = 0;
    p.ttl = seed.ttl ?? 0.5;
    p.size = seed.size ?? 2;
    p.color = seed.color ?? '#ffffff';
    p.gravity = seed.gravity ?? 0;
    p.kind = seed.kind ?? 'square';
  }

  /**
   * Radial burst: the demo's dust and impact puff.
   * @param {number} x @param {number} y
   * @param {string} color
   * @param {number} [count=8] @param {number} [speed=40] px/s.
   */
  burst(x, y, color, count = 8, speed = 40) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      this.spawn({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - 20,
        ttl: 0.35 + Math.random() * 0.4,
        color,
        size: Math.random() < 0.5 ? 2 : 3,
        gravity: 120,
      });
    }
  }

  /** @param {number} dt Seconds. */
  update(dt) {
    for (const p of this.items) {
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.ttl) {
        p.alive = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** @param {CanvasRenderingContext2D} ctx */
  draw(ctx) {
    for (const p of this.items) {
      if (!p.alive) continue;
      const t = 1 - p.life / p.ttl;
      ctx.globalAlpha = t > 0.6 ? 1 : Math.max(0, t / 0.6);
      ctx.fillStyle = p.color;
      const size = p.kind === 'spark' ? p.size : Math.max(1, Math.round(p.size * (0.5 + t * 0.5)));
      ctx.fillRect(Math.round(p.x), Math.round(p.y), size, size);
    }
    ctx.globalAlpha = 1;
  }

  /** Retire every particle (a scene change or a reset). */
  clear() {
    for (const p of this.items) p.alive = false;
  }
}
