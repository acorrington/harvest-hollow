/**
 * Chunk.js — one visual debris chunk, from `Source Code/StardewValley/Chunk.cs` (fields L17-94, the
 * constructors L99-129, `getSpeed` L131-134). A chunk is the *art* of a {@link Debris} entry: the flying
 * stone sprite that bounces toward the player and hands its item over when it lands.
 *
 * Phase 11.5 boundary: the physics fields (position, velocities, bounce counters, timers) and
 * `getSpeed`. The rendering fields — the sprite-sheet indices (L44-48), `bob` (L34,
 * the water-sink bobbing offset, only read by `GetVisualPosition` L137-144 and the unported sinking
 * arm) — are unported; the shell paints the chunk from its parent debris's item instead. `scale`
 * (L72-82) joined the port in Phase 13: the damage numbers the combat port spawns are scaled by it
 * (Debris.cs L375, L919). The
 * netcode plumbing (`NetPosition`/`NetFloat` wrappers, `InitNetFields` L102-118, the delta-aggregate
 * tick selection L111-118) flattens to plain fields, as everywhere in this port.
 *
 * @module
 */

/**
 * `Chunk : INetObject<NetFields>` (Chunk.cs L9).
 *
 * The two constructors: the parameterless one (L99-119) seeds `sinkTimer` from the global RNG
 * (L101: `Game1.random.Next(1900, 2401)` — the inclusive range bounded by `MinSinkTimer`/`MaxSinkTimer`,
 * L12/L15) and wires the net fields; the four-argument one (L121-129) sets position, velocities,
 * `randomOffset` and `alpha = 1f`. This port keeps the four-argument shape and rolls the sink timer
 * from `Math.random` — the headless stand-in for `Game1.random`, the same source
 * `ResourceClump.destroy`'s chance rolls use.
 */
export class Chunk {
  /**
   * @param {number} x position X in sim pixels (L124: `position.Value = position`)
   * @param {number} y position Y in sim pixels
   * @param {number} xVelocity px/frame, up-right positive (L125)
   * @param {number} yVelocity px/frame, up-right positive (L126)
   */
  constructor(x, y, xVelocity, yVelocity) {
    this.X = x; // L18/L124: `NetPosition position` flattened to the two coordinates
    this.Y = y;
    this.xVelocity = xVelocity; // L21/L125: `NetFloat xVelocity`
    this.yVelocity = yVelocity; // L24/L126: `NetFloat yVelocity`
    this.hasPassedRestingLineOnce = false; // L27: `NetBool hasPassedRestingLineOnce(value: false)`
    this.bounces = 0; // L30: `public int bounces`
    this.hitWall = false; // L42: `public bool hitWall`
    this.rotation = 0; // L51: `public float rotation` — rendering spin, carried for fidelity (Debris L894)
    this.rotationVelocity = 0; // L54: `public float rotationVelocity`
    // L60-70: `randomOffset` is a property over `netDebrisType` — the jitter that keeps a pile of
    // chunks out of lockstep (set from `Next(0, 2)` by Debris#InitializeChunks, L568).
    this.randomOffset = 0;
    this.scale = 0; // L72-82: `scale` over `netScale` (L56, `new NetFloat()` — NetFloat defaults to 0). The spawners set it explicitly (Debris.cs L375, L390, L405, L421)
    this.alpha = 1; // L84-94/L128: `NetFloat alpha`, set to `1f` by the constructor
    // L101 (parameterless constructor): `sinkTimer.Value = Game1.random.Next(1900, 2401)` — inclusive
    // of 2400, the `MinSinkTimer`/`MaxSinkTimer` bounds (L12/L15). Unported water sinking never
    // decrements it (Debris.js boundary), but the field is carried so a future water port has it.
    this.sinkTimer = Math.floor(1900 + Math.random() * 501);
  }

  /**
   * `getSpeed()` (Chunk.cs L131-134): `Math.Sqrt(xVelocity² + yVelocity²)` — the Euclidean speed,
   * not the Manhattan sum. Only the netcode extrapolation (Debris.cs L705, unported) reads it here;
   * the tests assert it directly.
   * @returns {number} the chunk's speed in px/frame
   */
  getSpeed() {
    return Math.sqrt(this.xVelocity * this.xVelocity + this.yVelocity * this.yVelocity); // L133
  }
}