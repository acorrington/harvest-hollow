/**
 * utility.js — the few `Utility.cs` statics the combat phase needs, ported 1:1. Phase 13 added
 * this module for `getAwayFromPlayerTrajectory` (Utility.cs L3960-3987), the knockback vector
 * both `GreenSlime.behaviorAtGameTick` (GreenSlime.cs L987) and `GameLocation.damageMonster`
 * (GameLocation.cs L4667-4679) roll with.
 *
 * The source rolls its scatter with `Game1.random` (L3984-3985), an unported global; like
 * `Debris.js`'s `globalRandom` (Debris.js L109-130), this module keeps one stateful stand-in, and
 * every caller may inject its own RNG (the monster/location's seeded copy) for determinism.
 *
 * @module
 */

/**
 * `Game1.random` (Game1.cs L817): the global RNG the source rolls the scatter with (Utility.cs
 * L3984-3985). Unported as a global, so this module keeps one stateful stand-in — mulberry32
 * seeded once from `Math.random`, with the same max-exclusive shape as `random.js`'s seeded copies
 * (`Next(min, max)` in the source's two-int form is `NextMin` here).
 */
const globalRandom = (() => {
  let a = (Math.random() * 4294967296) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // [0, 1)
  };
  return {
    /** `System.Random.Next()` / `Next(int)` — max-exclusive. @param {number} [maxValue] */
    Next(maxValue) {
      if (maxValue === undefined) return Math.floor(next() * 2147483647);
      return Math.floor(next() * maxValue);
    },
    /** `System.Random.Next(min, max)` — [min, max), max exclusive. */
    NextMin(min, max) {
      return min + Math.floor(next() * (max - min));
    },
    /** `RandomExtensions.NextBool()` (RandomExtensions.cs L88-91). */
    NextBool() {
      return next() < 0.5;
    },
  };
})();

/**
 * `Utility.getAwayFromPlayerTrajectory(Microsoft.Xna.Framework.Rectangle monsterBox, Farmer who)`
 * (Utility.cs L3960-3987): the knockback vector that launches a monster away from the player.
 *
 * 1:1 notes, kept verbatim:
 *   - the offset is `monsterPixel - playerPixel` on X but `playerPixel - monsterPixel` on Y
 *     (L3964) — the source's own asymmetry;
 *   - the zero-length fallback switches on the *player's* facing (L3967-3981): left → `(-1, 0)`,
 *     right → `(1, 0)`, up → `(0, 1)`, down → `(0, -1)`;
 *   - `Normalize()` (L3983) divides both components by the length, then each axis is scaled by
 *     `50 + Next(-20, 20)` (L3984-3985) — the two-int `Next` form is `NextMin` in this port's
 *     RNG shape.
 *
 * `Rectangle.Center` (XNA) truncates: `X + Width / 2` with integer division (L3962).
 *
 * @param {{x:number,y:number,width:number,height:number}} monsterBox - `monsterBox.Center` source
 * @param {Object} who - the farmer (duck-typed: `standingPixel`, `facingDirection`)
 * @param {Object} [random=globalRandom] - the `Game1.random` stand-in (L3984-3985)
 * @returns {{x:number,y:number}}
 */
export function getAwayFromPlayerTrajectory(monsterBox, who, random = globalRandom) {
  const monsterPixel = {
    x: monsterBox.x + Math.trunc(monsterBox.width / 2), // L3962: `monsterBox.Center`
    y: monsterBox.y + Math.trunc(monsterBox.height / 2),
  };
  const playerPixel = who.standingPixel; // L3963: `who.StandingPixel`
  let offsetX = -(playerPixel.x - monsterPixel.x); // L3964
  let offsetY = playerPixel.y - monsterPixel.y; // L3964
  if (Math.hypot(offsetX, offsetY) <= 0) {
    // L3965-3982: the zero-length fallback, keyed on the player's facing
    switch (who.facingDirection) {
      case 3:
        offsetX = -1; // L3969-3970: `new Vector2(-1f, 0f)`
        offsetY = 0;
        break;
      case 1:
        offsetX = 1; // L3971-3972: `new Vector2(1f, 0f)`
        offsetY = 0;
        break;
      case 0:
        offsetX = 0; // L3975-3976: `new Vector2(0f, 1f)`
        offsetY = 1;
        break;
      case 2:
        offsetX = 0; // L3978-3979: `new Vector2(0f, -1f)`
        offsetY = -1;
        break;
    }
  }
  const length = Math.hypot(offsetX, offsetY) || 1; // L3983: `offset.Normalize()`
  offsetX = offsetX / length;
  offsetY = offsetY / length;
  offsetX *= 50 + random.NextMin(-20, 20); // L3984: `50 + Game1.random.Next(-20, 20)`
  offsetY *= 50 + random.NextMin(-20, 20); // L3985
  return { x: offsetX, y: offsetY };
}

/**
 * `Utility.distance(float x1, float x2, float y1, float y2)` (Utility.cs L1858-1861): the plain
 * Euclidean distance between two points. Note the source's argument order — the two X values
 * first, then the two Y values (`distance(x1, x2, y1, y2)`), which the port keeps so the callers
 * read like the source's.
 *
 * @param {number} x1 @param {number} x2 @param {number} y1 @param {number} y2
 * @returns {number} `sqrt((x2-x1)² + (y2-y1)²)`
 */
export function distance(x1, x2, y1, y2) {
  return Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)); // L1860
}

export { globalRandom };