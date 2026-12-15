/**
 * verify-mining.mjs — Phase 8 (mining) checks for `js/terrain/ResourceClump.js` (the port of
 * `StardewValley.TerrainFeatures/ResourceClump.cs`, 516 lines), `js/tools/Pickaxe.js` (the port
 * of `StardewValley.Tools/Pickaxe.cs`, 261 lines), the stone surface of
 * `js/objects/Object.js` (`StardewValley/Object.cs`) and the clump wiring in
 * `js/locations/GameLocation.js` (`GameLocation.cs` L16271-16307, L4167-4170, L1275-1292,
 * L895-896).
 *
 * Same rule as every other suite here: an expectation either cites a line in `Source Code/` or it
 * does not belong in this file. `Source Code/StardewValley.TerrainFeatures/ResourceClump.cs` is
 * cited as `ResourceClump.cs`, `Source Code/StardewValley.Tools/Pickaxe.cs` as `Pickaxe.cs`, and
 * `Object.cs` / `GameLocation.cs` / `Tool.cs` / `Farmer.cs` by name.
 *
 * The quirks this file exists to pin, because each one is something a reader would "fix" into a bug:
 *   - the clump's power formula has **no floor inside** the `Math.max` (ResourceClump.cs L147):
 *     `max(1, (upgradeLevel + 1) * 0.75)` — a level-1 pickaxe deals 1.5, and the mine-rock branch
 *     does not clamp it either;
 *   - the ticker is written **before** the switch (ResourceClump.cs L146), so a refused swing still
 *     marks the clump as hit by that swing — a second call from the same swing is deduped;
 *   - the mine-rock branch arms `shakeTimer = 500` (ResourceClump.cs L223) and the surviving-hit
 *     tail **overwrites** it to 100 in the same call (L248) — the 500 only survives on the breaking
 *     hit, which returns through `destroy` before L248;
 *   - an **unknown clump index has no tool gate at all** (ResourceClump.cs L226-233 default branch):
 *     anything that swings at it damages it;
 *   - `destroy` answers `false` for a null tool on every branch (ResourceClump.cs L268-271,
 *     L329-332, L366-369) — and the port's drop report is `{ tile, drops }` in place of the
 *     source's debris scatter (a documented deviation, `references/quirks.md`);
 *   - the source seeds `Tool.swingTicker` with `Game1.random.Next(999999)` (Tool.cs L79) so a
 *     fresh tool's first hit never collides with the clump's default `lastToolHitTicker` (0);
 *     this port seeds the ticker deterministically at 0 (Tool.js L136-140), so the clump's initial
 *     value is **-1** — no tool can hold it, and the first hit always lands, as the source's random
 *     seed guarantees;
 *   - the pickaxe's `clampToTile` result is **discarded** (Pickaxe.cs L90): the call mutates a
 *     temporary `Vector2` while `x`/`y` are value-type parameters, so there is nothing to port;
 *   - the margin scan asks the terrain feature of the **original** tile (Pickaxe.cs L123-126 sits
 *     inside the `o == null` block, and `tile` there is still the vector L93 built from the
 *     pre-scan scalars — the scan mutates the scalars, not the vector), so a swing at an empty tile
 *     beside a `HoeDirt` can clear that dirt even though the object scan moved on;
 *   - **two damage formulas for the same stone**: `Pickaxe.DoFunction` L139 deals
 *     `max(1, upgradeLevel + 1) + additionalPower`, while `Object.performToolAction`'s own stone
 *     arm (Object.cs L1121-1137) deals `upgradeLevel + 1` with a zero-damage table
 *     (`(O)12` at level 0-1, `(O)14` at level 0). The pickaxe's stone arm intercepts breakable
 *     stone **before** the generic arm can (Pickaxe.cs L131), so in practice the L139 formula is
 *     the one that runs — both are ported as written;
 *   - the stone arm's `MinutesUntilReady > 0` gate (Pickaxe.cs L137): a stone already at or below
 *     zero **skips the damage block entirely** and falls through to the removal check at L169, so
 *     it breaks on the next hit whatever the tier says;
 *   - `BoulderStrength` (Pickaxe.cs L12) is declared as 4 and **never referenced** — L202 runs the
 *     literal 4;
 *   - the boulder charge is `power + 1` per hit on the **same** tile (Pickaxe.cs L193) and resets
 *     to 0 on a different tile (L196-201); below steel tier the strike is refused outright
 *     (L186-190);
 *   - the `Object` constructor's breakable-stone table switches on the **raw string** `itemId`
 *     (Object.cs L922-943): `'8'` → 4, `'10'` → 8, `'12'` → 16, `'14'` → 12, `'25'` → 8, default 1;
 *   - the `Boulder` **object** gate reads the raw `name` field and wants iridium (Object.cs
 *     L1142-1149: `upgradeLevel < 4 || !(t is Pickaxe)`), while the pickaxe's own boulder arm only
 *     asks for steel (Pickaxe.cs L186) — two different gates on two different "boulders";
 *   - `Object.updateWhenCurrentLocation` decrements `shakeTimer` by elapsed **milliseconds** and
 *     resets `health = 10` at zero (Object.cs L2753-2760) — `health` is outside the ported stone
 *     surface, so the reset is a stub and the timer clamps to 0;
 *   - the location's clump loop is a plain `foreach` with **no removal** (GameLocation.cs
 *     L4167-4170): `tickUpdate` always answers `false` (ResourceClump.cs L514), so ticking never
 *     removes a clump — only a breaking swing does, via the backwards loop at L16290-16297;
 *   - the clump containment test builds its point at `tile * 64` (GameLocation.cs L16292) and
 *     `getBoundingBox` scales by the same literal 64 (ResourceClump.cs L445), so the two scales
 *     cancel — a 16px demo world hits clumps identically to a 64px map, and mixing `this.tileSize`
 *     into the point would miss every clump in the demo.
 */

import assert from 'node:assert/strict';
import { GameLocation } from '../js/locations/GameLocation.js';
import { HoeDirt, DIRT_STATE } from '../js/terrain/HoeDirt.js';
import {
  ResourceClump,
  STUMP_INDEX,
  HOLLOW_LOG_INDEX,
  METEORITE_INDEX,
  BOULDER_INDEX,
  QUARRY_BOULDER_INDEX,
  MINE_ROCK_INDICES,
  GREEN_RAIN_BUSH_1_INDEX,
  GREEN_RAIN_BUSH_2_INDEX,
} from '../js/terrain/ResourceClump.js';
import { Pickaxe } from '../js/tools/Pickaxe.js';
import { Tool, UPGRADE_TIER } from '../js/tools/Tool.js';
import { Object as StObject } from '../js/objects/Object.js';
import { Farmer } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Stand-ins for the unported classes (nominal constructor-name clauses, per the HoeDirt.js
// L121-125 pattern). `Axe` is not ported yet, so its fake exists only to give `toolType` /
// `constructor.name` the source's value; `Pickaxe` is ported and the real class runs.
// ---------------------------------------------------------------------------------------------

/** `StardewValley.Tools.Axe` — unported. Nominal only: the clump's `t is Axe` reads the tag. */
class Axe extends Tool {
  constructor(upgradeLevel = 0) {
    super('Axe', upgradeLevel, 0, 0); // sprite data is irrelevant to the gates
  }
}

/** A location at the source's own 64 px tile scale, so every pixel figure reads off the decompile. */
function makeFarm(tileSize = 64) {
  const location = new GameLocation('Maps\\TestFarm', 'TestFarm');
  location.tileSize = tileSize;
  return location;
}

/** A farmer standing still in `location`, holding `tool`, facing `facing`. */
function makeFarmer(location, options = {}) {
  const { tx = 10, ty = 10, facing = FACING.UP, stamina = 270, tool = null, tileSize = 64 } = options;
  const farmer = new Farmer({ tileSize, stamina, collides: () => false, currentTool: tool });
  location.addCharacter(farmer);
  farmer.centerOnTile(tx, ty);
  farmer.facingDirection = facing;
  return farmer;
}

/** A tile's centre in pixels, in the location's own tile scale. */
function px(location, tx, ty) {
  const size = location.tileSize;
  return { x: (tx + 0.5) * size, y: (ty + 0.5) * size };
}

/** A breakable stone object, the demo's content shape (Object.cs L920-943). */
function stone(itemId, tx, ty, extra = {}) {
  return new StObject({
    itemId,
    name: 'Stone',
    category: -999, // the breakable-stone category (Object.cs L6113-6120)
    tileLocation: { x: tx, y: ty },
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// ResourceClump: the health table, the predicates, the dedupe
// ---------------------------------------------------------------------------

check('getDefaultHealth is the source table (ResourceClump.cs L103-122)', () => {
  assert.equal(ResourceClump.getDefaultHealth(STUMP_INDEX), 10, 'L107-109: 600 → 10');
  assert.equal(ResourceClump.getDefaultHealth(BOULDER_INDEX), 10, 'L107-109: 672 → 10');
  assert.equal(ResourceClump.getDefaultHealth(QUARRY_BOULDER_INDEX), 20, 'L110-113: 148 → 20');
  assert.equal(ResourceClump.getDefaultHealth(HOLLOW_LOG_INDEX), 20, 'L110-113: 602 → 20');
  assert.equal(ResourceClump.getDefaultHealth(METEORITE_INDEX), 20, 'L110-113: 622 → 20');
  for (const index of MINE_ROCK_INDICES) {
    assert.equal(ResourceClump.getDefaultHealth(index), 8, `L114-118: ${index} → 8`);
  }
  assert.equal(ResourceClump.getDefaultHealth(999), 1, 'L119-120: anything else → 1');
  // The constructor takes the table when health is null (L90).
  assert.equal(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 0, y: 0 }).health, 8);
  assert.equal(new ResourceClump(STUMP_INDEX, 1, 1, { x: 0, y: 0 }, 3).health, 3, 'an override wins (L90)');
});

check('isPassable is always false and isGreenRainBush is 44/46 only (ResourceClump.cs L125-138)', () => {
  const clump = new ResourceClump(STUMP_INDEX, 1, 1, { x: 0, y: 0 });
  assert.equal(clump.isPassable(), false, 'L127');
  assert.equal(clump.isPassable({}), false, 'the character parameter is unused (L125-128)');
  assert.equal(new ResourceClump(GREEN_RAIN_BUSH_1_INDEX, 1, 1, { x: 0, y: 0 }).isGreenRainBush(), true, 'L137');
  assert.equal(new ResourceClump(GREEN_RAIN_BUSH_2_INDEX, 1, 1, { x: 0, y: 0 }).isGreenRainBush(), true, 'L133-136');
  assert.equal(clump.isGreenRainBush(), false, 'L133-136');
});

check('the dedupe: first hit lands, a second call from the same swing is refused (ResourceClump.cs L142-146)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone); // swingTicker 0 (Tool.js L136-140)

  // The port's initial `lastToolHitTicker` is -1, not the source's C# default 0, because the port
  // seeds `swingTicker` deterministically at 0 instead of `Game1.random.Next(999999)` (Tool.cs
  // L79) — no tool can hold -1, so the first hit always lands, as the source's seed guarantees.
  assert.equal(clump.performToolAction(pickaxe, 1, clump.tile), false, 'a surviving hit answers false (L250)');
  assert.equal(clump.health, 7, 'L235: 8 - power 1');

  // The same swing again: deduped at L142, health untouched.
  assert.equal(clump.performToolAction(pickaxe, 1, clump.tile), false, 'L142-145: dedupe');
  assert.equal(clump.health, 7, 'a deduped call changes nothing');

  // A new swing (the ticker counts up, Tool.cs L568) lands again.
  pickaxe.swingTicker += 1;
  assert.equal(clump.performToolAction(pickaxe, 1, clump.tile), false);
  assert.equal(clump.health, 6, 'L235: 7 - 1');

  // A null tool never lands (L142).
  assert.equal(clump.performToolAction(null, 1, clump.tile), false, 'L142: null tool');
  assert.equal(clump.health, 6);
});

check('the ticker is written before the switch, so a refused swing consumes the slot (ResourceClump.cs L146)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(STUMP_INDEX, 1, 1, { x: 5, y: 5 }));

  // A stone axe is refused at L153-159 — but L146 already wrote the ticker.
  const stoneAxe = new Axe(UPGRADE_TIER.stone);
  assert.equal(clump.performToolAction(stoneAxe, 1, clump.tile), false, 'L153-159: refused');
  assert.equal(clump.health, 10, 'a refused swing does no damage');

  // A copper axe with the *same* swing number is deduped at L142 — the refusal consumed the slot.
  // (In the source this collision is a 1-in-999999 accident of the random seed; the port's
  // deterministic 0 makes it reachable, and the L146 ordering is what makes it matter.)
  const copperAxe = new Axe(UPGRADE_TIER.copper);
  assert.equal(copperAxe.swingTicker, stoneAxe.swingTicker, 'both fresh tools carry ticker 0');
  assert.equal(clump.performToolAction(copperAxe, 1, clump.tile), false, 'L142: deduped despite the better tool');
  assert.equal(clump.health, 10, 'the dedupe ran before the switch could help');
});

// ---------------------------------------------------------------------------
// ResourceClump: the power formula and the per-index gates
// ---------------------------------------------------------------------------

check('power is max(1, (upgradeLevel + 1) * 0.75) with no floor inside (ResourceClump.cs L147)', () => {
  const farm = makeFarm();
  // Level 1: (1 + 1) * 0.75 = 1.5 — the max floors the *level-0* case only, and nothing clamps 1.5.
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
  clump.performToolAction(new Pickaxe(UPGRADE_TIER.copper), 1, clump.tile);
  assert.equal(clump.health, 8 - 1.5, 'L147 + L235: 8 - 1.5 = 6.5, a fraction kept');
});

check('the power ladder is exact at every tier (ResourceClump.cs L147)', () => {
  // max(1, (L + 1) * 0.75): L0 → 1 (0.75 floored), L1 → 1.5, L2 → 2.25, L3 → 3, L4 → 3.75.
  const farm = makeFarm();
  const expected = [1, 1.5, 2.25, 3, 3.75];
  for (let level = 0; level <= 4; level++) {
    const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
    clump.performToolAction(new Pickaxe(level), 1, clump.tile);
    assert.equal(clump.health, 8 - expected[level], `L147 at tier ${level}: power ${expected[level]}`);
  }
});

check('stump 600 is axe-only, and a stone axe is refused (ResourceClump.cs L152-165)', () => {
  const farm = makeFarm();
  const stump = farm.placeResourceClump(new ResourceClump(STUMP_INDEX, 1, 1, { x: 5, y: 5 }));

  assert.equal(stump.performToolAction(new Axe(UPGRADE_TIER.stone), 1, stump.tile), false, 'L153-159: stone axe refused');
  assert.equal(stump.health, 10, 'the refusal does no damage');
  stump._lastToolHitTicker = -1; // reset the dedupe slot the refusal consumed (L146)

  assert.equal(stump.performToolAction(new Pickaxe(UPGRADE_TIER.iridium), 1, stump.tile), false, 'L160-163: not an axe');
  assert.equal(stump.health, 10);
  stump._lastToolHitTicker = -1;

  stump.performToolAction(new Axe(UPGRADE_TIER.copper), 1, stump.tile); // L164: an axe works
  assert.equal(stump.health, 10 - 1.5, 'L235: copper axe power 1.5');
});

check('hollow log 602 needs a copper axe or better (ResourceClump.cs L166-179)', () => {
  const farm = makeFarm();
  const log = farm.placeResourceClump(new ResourceClump(HOLLOW_LOG_INDEX, 1, 1, { x: 5, y: 5 }));

  assert.equal(log.performToolAction(new Axe(UPGRADE_TIER.stone), 1, log.tile), false, 'L167-173');
  assert.equal(log.health, 20);
  log._lastToolHitTicker = -1;
  assert.equal(log.performToolAction(new Axe(UPGRADE_TIER.copper), 1, log.tile), false, 'L167-173: copper is < 2');
  assert.equal(log.health, 20);
  log._lastToolHitTicker = -1;
  log.performToolAction(new Axe(UPGRADE_TIER.steel), 1, log.tile); // L178
  assert.equal(log.health, 20 - 2.25, 'L235: steel axe power 2.25');
});

check('quarry 148 and meteorite 622 need a gold pickaxe or better (ResourceClump.cs L180-196)', () => {
  const farm = makeFarm();
  for (const index of [QUARRY_BOULDER_INDEX, METEORITE_INDEX]) {
    const clump = farm.placeResourceClump(new ResourceClump(index, 1, 1, { x: 5, y: 5 }));
    assert.equal(clump.performToolAction(new Pickaxe(UPGRADE_TIER.steel), 1, clump.tile), false, `${index}: L182-189`);
    assert.equal(clump.health, 20);
    clump._lastToolHitTicker = -1;
    assert.equal(clump.performToolAction(new Axe(UPGRADE_TIER.iridium), 1, clump.tile), false, `${index}: L190-193`);
    assert.equal(clump.health, 20);
    clump._lastToolHitTicker = -1;
    clump.performToolAction(new Pickaxe(UPGRADE_TIER.gold), 1, clump.tile); // L194
    assert.equal(clump.health, 20 - 3, `${index}: L235 gold power 3`);
  }
});

check('boulder 672 needs a steel pickaxe or better (ResourceClump.cs L197-212)', () => {
  const farm = makeFarm();
  const boulder = farm.placeResourceClump(new ResourceClump(BOULDER_INDEX, 2, 2, { x: 5, y: 5 }));

  assert.equal(boulder.performToolAction(new Pickaxe(UPGRADE_TIER.copper), 1, boulder.tile), false, 'L198-205');
  assert.equal(boulder.health, 10);
  boulder._lastToolHitTicker = -1;
  boulder.performToolAction(new Pickaxe(UPGRADE_TIER.steel), 1, boulder.tile); // L210
  assert.equal(boulder.health, 10 - 2.25, 'L235: steel power 2.25');
});

check('mine rocks 752-758 take any pickaxe, with no tier gate (ResourceClump.cs L213-225)', () => {
  const farm = makeFarm();
  for (const index of MINE_ROCK_INDICES) {
    const clump = farm.placeResourceClump(new ResourceClump(index, 1, 1, { x: 5, y: 5 }));
    assert.equal(clump.performToolAction(new Axe(UPGRADE_TIER.iridium), 1, clump.tile), false, `${index}: L217-220`);
    assert.equal(clump.health, 8);
    clump._lastToolHitTicker = -1;
    clump.performToolAction(new Pickaxe(UPGRADE_TIER.stone), 1, clump.tile); // L221: the lowest tier works
    assert.equal(clump.health, 7, `${index}: L235`);
  }
});

check('an unknown index has no tool gate at all (ResourceClump.cs L226-233, default branch)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(999, 1, 1, { x: 5, y: 5 }));
  // The default branch gates on nothing: a plain tool, an axe, anything damages it.
  clump.performToolAction(new Tool(), 1, clump.tile);
  assert.equal(clump.health, 0, 'L235: 1 - 1 (the default health is 1, L119-120)');
  // Health hit zero, so `destroy` ran — and its default branch answers false (L438): an unknown
  // clump is never "destroyed" through the port's report.
  assert.equal(clump.health, 0);
});

check('the green-rain bush arms the 500 ms shake, and the port\'s destroy branch answers false (ResourceClump.cs L226-233, L400-438)', () => {
  const farm = makeFarm();
  const bush = farm.placeResourceClump(new ResourceClump(GREEN_RAIN_BUSH_1_INDEX, 1, 1, { x: 5, y: 5 }));
  const answer = bush.performToolAction(new Pickaxe(UPGRADE_TIER.stone), 1, bush.tile);
  // L230 arms 500; health 1 - 1 = 0 goes straight to `destroy` (L244-247) — so L248 never runs
  // and the 500 survives on the bush. **Deviation:** the source's default destroy branch answers
  // `true` for a green-rain bush (L401-436: sprites, XP and the moss debris, all green-rain
  // content, out of scope) and `false` only for everything else (L438); the port answers `false`
  // for every unknown clump, so a bush is never "destroyed" here — pinned in `references/quirks.md`.
  assert.equal(answer, false, 'the port\'s default destroy branch (ResourceClump.cs L438)');
  assert.equal(bush.shakeTimer, 500, 'L230, untouched by L248 because the clump broke');
  assert.equal(bush.health, 0, 'L235');
});

check('the mine-rock 500 is overwritten to 100 on a surviving hit (ResourceClump.cs L223 vs L248)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
  clump.performToolAction(new Pickaxe(UPGRADE_TIER.stone), 1, clump.tile);
  assert.equal(clump.shakeTimer, 100, 'L248 overwrites the L223 500 in the same call');

  // On the breaking hit the tail never runs: health hits zero, `destroy` answers, and the 500 the
  // branch armed at L223 is what is left.
  clump.health = 1;
  clump._lastToolHitTicker = -1;
  const answer = clump.performToolAction(new Pickaxe(UPGRADE_TIER.stone), 1, clump.tile);
  assert.equal(clump.shakeTimer, 500, 'L223 survives on the breaking hit');
  assert.ok(answer && Array.isArray(answer.drops), 'the break answers the drop report (L244-247)');
});

// ---------------------------------------------------------------------------
// ResourceClump: destroy's drop tables
// ---------------------------------------------------------------------------

check('destroy reports the stone table: 15 for the boulder, 10 for the rest (ResourceClump.cs L322-364)', () => {
  const boulder = new ResourceClump(BOULDER_INDEX, 2, 2, { x: 3, y: 4 });
  const report = boulder.destroy(new Pickaxe(UPGRADE_TIER.steel), null, { x: 3, y: 4 });
  assert.deepEqual(report.drops, [{ itemId: '(O)390', count: 15 }], 'L333/L337: 672 → 15 stone');
  assert.deepEqual(report.tile, { x: 3, y: 4 }, 'the report carries the tile (L363)');

  for (const index of [QUARRY_BOULDER_INDEX, ...MINE_ROCK_INDICES]) {
    const clump = new ResourceClump(index, 1, 1, { x: 0, y: 0 });
    const dropped = clump.destroy(new Pickaxe(UPGRADE_TIER.gold), null, { x: 0, y: 0 });
    assert.deepEqual(dropped.drops, [{ itemId: '(O)390', count: 10 }], `${index}: L333/L341: 10 stone, no extras`);
  }
});

check('destroy reports the wood table: 8 for the log, 2 for the stump, plus a 10% sap (ResourceClump.cs L265-321)', () => {
  const log = new ResourceClump(HOLLOW_LOG_INDEX, 1, 1, { x: 0, y: 0 });
  const logReport = log.destroy(new Axe(UPGRADE_TIER.steel), null, { x: 0, y: 0 });
  assert.equal(logReport.drops[0].itemId, '(O)709', 'L299: hardwood');
  assert.equal(logReport.drops[0].count, 8, 'L277: 602 → 8 chunks');
  assert.deepEqual(logReport.drops[1], { itemId: '(O)292', count: 1, chance: 0.1 }, 'L312-314: the 10% sap');

  const stump = new ResourceClump(STUMP_INDEX, 1, 1, { x: 0, y: 0 });
  const stumpReport = stump.destroy(new Axe(UPGRADE_TIER.copper), null, { x: 0, y: 0 });
  assert.equal(stumpReport.drops[0].count, 2, 'L277: 600 → 2 chunks');
});

check('destroy reports the meteorite table plus a 25% emerald (ResourceClump.cs L365-399)', () => {
  const meteorite = new ResourceClump(METEORITE_INDEX, 1, 1, { x: 0, y: 0 });
  const report = meteorite.destroy(new Pickaxe(UPGRADE_TIER.gold), null, { x: 0, y: 0 });
  assert.deepEqual(
    report.drops.filter((d) => d.chance === undefined),
    [
      { itemId: '(O)386', count: 10 }, // L384: iron
      { itemId: '(O)390', count: 8 }, // L385: stone
      { itemId: '(O)749', count: 2 }, // L386: the mystery drop
    ],
    'the guaranteed drops are always present',
  );
  assert.deepEqual(report.drops[3], { itemId: '(O)74', count: 1, chance: 0.25 }, 'L387-389: the 25% emerald');
});

check('destroy answers false for a null tool on every branch (ResourceClump.cs L268-271, L329-332, L366-369)', () => {
  for (const index of [STUMP_INDEX, HOLLOW_LOG_INDEX, QUARRY_BOULDER_INDEX, BOULDER_INDEX, METEORITE_INDEX, MINE_ROCK_INDICES[0]]) {
    const clump = new ResourceClump(index, 1, 1, { x: 0, y: 0 });
    assert.equal(clump.destroy(null, null, { x: 0, y: 0 }), false, `${index}: null tool`);
  }
});

check('an injected roll source cannot change the reported chance (ResourceClump.cs L286, L387)', () => {
  // The source seeds its rolls from the game id and the tile (L286, L387) — neither exists here —
  // so the port takes a `random` parameter and reports the chance for the host.
  const stump = new ResourceClump(STUMP_INDEX, 1, 1, { x: 0, y: 0 });
  const never = stump.destroy(new Axe(UPGRADE_TIER.copper), null, { x: 0, y: 0 }, () => 0.99);
  assert.equal(never.drops[1].chance, 0.1, 'the chance is reported either way');
  const meteorite = new ResourceClump(METEORITE_INDEX, 1, 1, { x: 0, y: 0 });
  const always = meteorite.destroy(new Pickaxe(UPGRADE_TIER.gold), null, { x: 0, y: 0 }, () => 0.01);
  assert.equal(always.drops[3].chance, 0.25);
});

// ---------------------------------------------------------------------------
// ResourceClump: geometry and ticking
// ---------------------------------------------------------------------------

check('getBoundingBox is the tile origin times 64 with the tile count as size (ResourceClump.cs L442-446)', () => {
  const clump = new ResourceClump(BOULDER_INDEX, 2, 2, { x: 3, y: 4 });
  assert.deepEqual(clump.getBoundingBox(), { x: 3 * 64, y: 4 * 64, width: 128, height: 128 }, 'L445: tiles scaled by 64');
  const single = new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 0, y: 0 });
  assert.deepEqual(single.getBoundingBox(), { x: 0, y: 0, width: 64, height: 64 }, 'a 1x1 clump is a 64x64 box, not half a tile');
});

check('occupiesTile is the tile-space containment test (ResourceClump.cs L448-456)', () => {
  const clump = new ResourceClump(BOULDER_INDEX, 2, 2, { x: 3, y: 4 });
  assert.equal(clump.occupiesTile(3, 4), true, 'L451-454: the anchor tile');
  assert.equal(clump.occupiesTile(4, 5), true, 'L451-454: the far corner of a 2x2');
  assert.equal(clump.occupiesTile(2, 4), false, 'L451: x < tile.X');
  assert.equal(clump.occupiesTile(5, 4), false, 'L454: x - tile.X >= width');
  assert.equal(clump.occupiesTile(3, 6), false, 'L454: y - tile.Y >= height');
});

check('tickUpdate counts milliseconds down and always answers false (ResourceClump.cs L504-515)', () => {
  const clump = new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 0, y: 0 });
  clump.shakeTimer = 500;
  clump.needsUpdate = true;
  assert.equal(clump.tickUpdate(200), false, 'L514: never removed by ticking');
  assert.equal(clump.shakeTimer, 300, 'L506-508');
  assert.equal(clump.tickUpdate(400), false);
  assert.equal(clump.shakeTimer, -100, 'L506-508: the source does not clamp — it just goes negative');
  assert.equal(clump.needsUpdate, true, 'L510-512: the flag clears only once the timer is at or below zero…');
  assert.equal(clump.tickUpdate(0), false);
  assert.equal(clump.needsUpdate, false, 'L510-512: …and the next tick with a dead timer clears it');
});

check('performUseAction takes the right-click answer as a parameter (ResourceClump.cs L481-502)', () => {
  // The source gates on `Game1.didPlayerJustRightClick` (L483) — a static with no stand-in here.
  const boulder = new ResourceClump(BOULDER_INDEX, 2, 2, { x: 0, y: 0 });
  assert.equal(boulder.performUseAction({ x: 0, y: 0 }), false, 'L486: a left click is refused');
  assert.equal(boulder.performUseAction({ x: 0, y: 0 }, true), true, 'L493-495: 672 takes the press (dialogue stripped)');
  const meteorite = new ResourceClump(METEORITE_INDEX, 1, 1, { x: 0, y: 0 });
  assert.equal(meteorite.performUseAction({ x: 0, y: 0 }, true), true, 'L496-498');
  const stump = new ResourceClump(STUMP_INDEX, 1, 1, { x: 0, y: 0 });
  assert.equal(stump.performUseAction({ x: 0, y: 0 }, true), false, 'L499-500: only 602/672/622 answer true');
});

// ---------------------------------------------------------------------------
// GameLocation: the clump loop, the hooks, the tick
// ---------------------------------------------------------------------------

check('placeResourceClump assigns the location and removeResourceClump clears it (GameLocation.cs L895-896, L1280-1292)', () => {
  const farm = makeFarm();
  const clump = new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 });
  assert.equal(clump.location, null, 'the clump starts unowned');
  farm.placeResourceClump(clump);
  assert.equal(clump.location, farm, 'L1282: OnResourceClumpAdded assigns Location');
  assert.ok(farm.resourceClumps.includes(clump), 'the collection holds it (L895: OnValueAdded)');
  farm.removeResourceClump(clump);
  assert.equal(clump.location, null, 'L1291: OnResourceClumpRemoved clears Location');
  assert.ok(!farm.resourceClumps.includes(clump));
  assert.equal(farm.removeResourceClump(clump), false, 'removing twice is a no-op');
});

check('performToolAction hits the clump under the aim and returns true only on the break (GameLocation.cs L16290-16297)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);

  // A surviving hit: the clump took the swing (L16292 asked it), but the clump answered false
  // (ResourceClump.cs L250), so the loop's condition is false and the method answers false at the
  // tail — the pickaxe's early return at L94-97 only fires on a **break**.
  assert.equal(farm.performToolAction(pickaxe, 5, 5), false, 'L16292: a surviving hit answers false');
  assert.equal(clump.health, 7, 'L235 through the clump');
  assert.ok(farm.resourceClumps.includes(clump), 'a surviving clump stays in the collection');

  // The break: spliced out (L16294), the removed hook fires (L896), the port's destroyed hook
  // carries the report, and the loop still answers true.
  clump.health = 1;
  clump._lastToolHitTicker = -1;
  let removed = null;
  let destroyed = null;
  // The source wires `OnValueRemoved += OnResourceClumpRemoved` (L896) — the handler itself is the
  // thing that clears `Location` (L1291). The test replaces the handler to record the call, so it
  // must still call through to the default or the L1291 clear never runs.
  const defaultRemoved = farm.onResourceClumpRemoved.bind(farm);
  farm.onResourceClumpRemoved = (c) => {
    removed = c;
    defaultRemoved(c);
  };
  farm.onResourceClumpDestroyed = (c, answer) => {
    destroyed = { clump: c, answer };
  };
  assert.equal(farm.performToolAction(pickaxe, 5, 5), true, 'L16295');
  assert.ok(!farm.resourceClumps.includes(clump), 'L16294: RemoveAt');
  assert.equal(removed, clump, 'L896: OnValueRemoved fires on the break loop too');
  assert.equal(clump.location, null, 'L1291 through the removed hook');
  assert.equal(destroyed.clump, clump, 'the port hook delivers the broken clump');
  assert.deepEqual(destroyed.answer.drops, [{ itemId: '(O)390', count: 10 }], 'the report rides along (L322-364)');

  // An aim that misses every clump answers false (L16306).
  assert.equal(farm.performToolAction(pickaxe, 20, 20), false, 'L16306: no clump under the aim');
});

check('the containment point shares the box 64 scale, so a 16px world hits clumps identically (GameLocation.cs L16292)', () => {
  // The source builds the point as `tileX * 64` and `getBoundingBox` scales by the same literal 64
  // (ResourceClump.cs L445), so the scales cancel: the test reduces to `occupiesTile` at any
  // tile size. Mixing `this.tileSize` into the point would miss every clump in the 16px demo.
  const farm = makeFarm(16); // the demo's tile size
  const clump = farm.placeResourceClump(new ResourceClump(BOULDER_INDEX, 2, 2, { x: 5, y: 5 }));
  const pickaxe = new Pickaxe(UPGRADE_TIER.steel);
  // A surviving hit still proves the clump was reached — the answer is false either way, so the
  // health drop is the evidence: the anchor tile lands at 16px exactly like at 64px.
  assert.equal(farm.performToolAction(pickaxe, 5, 5), false, 'a surviving hit answers false');
  assert.equal(clump.health, 10 - 2.25, 'L235 through the clump at 16px');
  // The far corner of the 2x2 reaches the same clump…
  pickaxe.swingTicker += 1;
  assert.equal(farm.performToolAction(pickaxe, 6, 6), false);
  assert.equal(clump.health, 10 - 4.5, 'the far corner hit too');
  // …and one tile past the footprint misses (L454) — health untouched.
  pickaxe.swingTicker += 1;
  assert.equal(farm.performToolAction(pickaxe, 7, 5), false, 'one tile past the footprint misses');
  assert.equal(clump.health, 10 - 4.5, 'a miss changes nothing');
  // A break at 16px answers true and removes the clump (L16294-16295).
  clump.health = 1;
  clump._lastToolHitTicker = -1;
  pickaxe.swingTicker += 1;
  assert.equal(farm.performToolAction(pickaxe, 5, 5), true, 'L16295: the break');
  assert.ok(!farm.resourceClumps.includes(clump), 'L16294: RemoveAt');
});

check('the clump tick loop counts seconds as milliseconds and never removes (GameLocation.cs L4167-4170)', () => {
  const farm = makeFarm();
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 5, y: 5 }));
  clump.shakeTimer = 500;
  // `update` receives seconds (the engine's fixed step); `tickUpdate` counts ms — the loop converts.
  farm.updateResourceClumps(0.05); // 50 ms
  assert.equal(clump.shakeTimer, 450, 'L506-508 through the seconds → ms conversion');
  assert.ok(farm.resourceClumps.includes(clump), 'L4167-4170: a plain foreach, no RemoveWhere');
  assert.equal(clump.tickUpdate(0), false, 'ResourceClump.cs L514');
});

// ---------------------------------------------------------------------------
// Object: the stone surface
// ---------------------------------------------------------------------------

check('the constructor stone table switches on the raw itemId string (Object.cs L920-943)', () => {
  assert.equal(stone('8', 0, 0).minutesUntilReady, 4, 'L924-926');
  assert.equal(stone('10', 0, 0).minutesUntilReady, 8, 'L927-929');
  assert.equal(stone('12', 0, 0).minutesUntilReady, 16, 'L930-932');
  assert.equal(stone('14', 0, 0).minutesUntilReady, 12, 'L933-935');
  assert.equal(stone('25', 0, 0).minutesUntilReady, 8, 'L936-938');
  assert.equal(stone('999', 0, 0).minutesUntilReady, 1, 'L939-941: the default arm');
  // The table is gated: a non-stone object of the same itemId gets nothing (L920: IsBreakableStone).
  const notStone = new StObject({ itemId: '8', name: 'Clay', category: 0, tileLocation: { x: 0, y: 0 } });
  assert.equal(notStone.minutesUntilReady, 0, 'L920: the gate never fired');
  assert.equal(notStone.isBreakableStone(), false, 'L6113-6120: not the litter category, not named Stone');
  // `itemId` derives `parentSheetIndex` (the port's spec field, Item.cs L328).
  assert.equal(stone('8', 0, 0).parentSheetIndex, 8);
});

check('isBreakableStone reads the display name and the litter category (Object.cs L6113-6120)', () => {
  assert.equal(stone('8', 0, 0).isBreakableStone(), true, 'L6115-6118');
  const renamed = stone('8', 0, 0);
  renamed.name = 'Stone Recipe'; // the Name getter appends " Recipe" for recipes (L620-629)
  renamed.isRecipe = true;
  assert.equal(renamed.isBreakableStone(), false, 'L6117: the display name is no longer exactly "Stone"');
  const wrongCategory = new StObject({ itemId: '8', name: 'Stone', category: 0, tileLocation: { x: 0, y: 0 } });
  assert.equal(wrongCategory.isBreakableStone(), false, 'L6113-6114: category -999 only');
});

check('Object.performToolAction stone arm: the zero-damage table and the 100 ms shake (Object.cs L1121-1137)', () => {
  // Damage is `upgradeLevel + 1` (L1123) — note: **not** the pickaxe arm's `max(1, …) + additionalPower`.
  const bigStone = stone('12', 5, 5); // 16 HP
  assert.equal(bigStone.performToolAction(new Pickaxe(UPGRADE_TIER.copper)), false, 'L1136: still standing');
  assert.equal(bigStone.minutesUntilReady, 16 - 2, 'L1123 + L1129: copper deals 2');
  assert.equal(bigStone.shakeTimer, 100, 'L1135');

  // The zero-damage table (L1124-1127) keys off the **qualified item id**: `(O)12` at level 0-1
  // and `(O)14` at level 0 deal nothing. The port's stones carry their QID as a spec field.
  const twelveAtStone = stone('12', 5, 5, { qualifiedItemId: '(O)12' });
  twelveAtStone.performToolAction(new Pickaxe(UPGRADE_TIER.stone));
  assert.equal(twelveAtStone.minutesUntilReady, 16, 'L1124-1127: (O)12 at level 0 deals 0');
  const twelveAtCopper = stone('12', 5, 5, { qualifiedItemId: '(O)12' });
  twelveAtCopper.performToolAction(new Pickaxe(UPGRADE_TIER.copper));
  assert.equal(twelveAtCopper.minutesUntilReady, 16, 'L1124: (O)12 at level 1 deals 0 too');
  const fourteenAtStone = stone('14', 5, 5, { qualifiedItemId: '(O)14' });
  fourteenAtStone.performToolAction(new Pickaxe(UPGRADE_TIER.stone));
  assert.equal(fourteenAtStone.minutesUntilReady, 12, 'L1124: (O)14 at level 0 deals 0');
  const fourteenAtCopper = stone('14', 5, 5, { qualifiedItemId: '(O)14' });
  fourteenAtCopper.performToolAction(new Pickaxe(UPGRADE_TIER.copper));
  assert.equal(fourteenAtCopper.minutesUntilReady, 10, 'L1123: (O)14 at level 1 is not in the table, so it deals 2');

  // The break: at or below zero the arm answers true (L1130-1133) and skips the shake.
  const small = stone('8', 5, 5); // 4 HP
  small.minutesUntilReady = 1;
  assert.equal(small.performToolAction(new Pickaxe(UPGRADE_TIER.stone)), true, 'L1130-1133');
  assert.equal(small.minutesUntilReady, 0, 'L1129: 1 - 1');
  assert.equal(small.shakeTimer, 0, 'L1134-1135 never ran');
});

check('the Boulder object gate wants iridium and reads the raw name (Object.cs L1142-1149)', () => {
  const boulder = new StObject({ name: 'Boulder', category: -999, tileLocation: { x: 5, y: 5 } });
  // `upgradeLevel < 4 || !(t is Pickaxe)` (L1142): everything short of iridium is refused, and the
  // refusal answers false — the object survives, untouched.
  assert.equal(boulder.performToolAction(new Pickaxe(UPGRADE_TIER.iridium - 1)), false, 'L1142-1148');
  assert.equal(boulder.performToolAction(new Axe(UPGRADE_TIER.iridium)), false, 'L1142: not a pickaxe');
  assert.equal(boulder.performToolAction(null), false, 'L1109-1120: the null-tool arm removes nothing here');
  // An iridium pickaxe skips the refusal gate (L1142's condition is false), but every arm below it
  // — weeds, twigs, crates, the Crafting smash — is unported, so the fall-through is the source's
  // `return false` (L1442). The breakable-stone arms above never match a Boulder either: its name
  // is not "Stone", so the constructor table never fired and `isBreakableStone` is false.
  assert.equal(boulder.performToolAction(new Pickaxe(UPGRADE_TIER.iridium)), false, 'L1142 skipped, L1442 fall-through');
});

check('updateWhenCurrentLocation decrements the shake in milliseconds and clamps at zero (Object.cs L2753-2760)', () => {
  const rock = stone('8', 5, 5);
  rock.shakeTimer = 200; // the pickaxe arm's write (Pickaxe.cs L141)
  rock.updateWhenCurrentLocation(50);
  assert.equal(rock.shakeTimer, 150, 'L2755: milliseconds');
  rock.updateWhenCurrentLocation(200);
  assert.equal(rock.shakeTimer, 0, 'L2756-2759: the source resets `health = 10` here — unported, the timer clamps');
  rock.updateWhenCurrentLocation(100);
  assert.equal(rock.shakeTimer, 0, 'a dead timer does not go negative through this port');
});

// ---------------------------------------------------------------------------
// Pickaxe: beginUsing, the margin scan, the four arms
// ---------------------------------------------------------------------------

check('beginUsing ends the hold on the press line and answers true (Pickaxe.cs L75-80)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  let ended = 0;
  farmer.endUsingTool = () => {
    ended += 1;
  };
  assert.equal(pickaxe.beginUsing(farm, 0, 0, farmer), true, 'L79: nothing left to wait for');
  assert.equal(ended, 1, 'L78: EndUsingTool ran');
});

check('the pickaxe constructor carries the source data (Pickaxe.cs L22-25)', () => {
  const pickaxe = new Pickaxe();
  assert.equal(pickaxe.toolType, 'Pickaxe', 'L22: base("Pickaxe", …)');
  assert.equal(pickaxe.upgradeLevel, UPGRADE_TIER.stone, 'L23: the default tier is stone');
  assert.equal(pickaxe.initialParentTileIndex, 105, 'L23: the Tools sheet sprite index');
  assert.equal(pickaxe.indexOfMenuItemView, 131, 'L23: the hotbar slot art index');
  assert.equal(Pickaxe.hitMargin, 8, 'L10');
  assert.equal(Pickaxe.boulderStrength, 4, 'L12: declared…');
  assert.equal(pickaxe.additionalPower, 0, 'L20');
  assert.equal(pickaxe.hitsToBoulder, 0, 'L16');
  assert.equal(pickaxe.boulderTileX, 0, 'L14');
  assert.equal(pickaxe.boulderTileY, 0, 'L15');
});

check('stamina is a flat 2 per swing whatever the charge or the skill (M4 Q-150)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { stamina: 270, facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  // Power 0 paid 2 under the source formula too (the pickaxe's `+ 1` floor); the demo keeps the number
  // but drops the formula — every swing pays the same flat 2.
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.staminaUsed, 2, 'flat 2 (Q-150)');
  assert.equal(farmer.stamina, 268, 'the stamina is spent');

  // A charged swing costs the same 2 — the `2 * (power + 1)` scaling is gone.
  farmer.toolPower = 2;
  pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 2, farmer);
  assert.equal(farmer.stamina, 266, 'flat 2 at power 2 (Q-150): 268 - 2');

  // The mining level no longer shaves a tenth per level — the demo cost is flat.
  farmer.miningLevel = 10;
  farmer.toolPower = 0;
  pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(farmer.stamina, 264, 'flat 2 even at mining level 10 (Q-150): 266 - 2');
});

check('the location veto ends the swing before any object is looked at (Pickaxe.cs L94-97)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  // The location's loop answers true only when a clump **breaks** (GameLocation.cs L16292-16296:
  // a surviving hit keeps the loop going and the method answers false at L16306), so the veto is
  // tested with a one-health clump: the swing breaks it, the location answers true, and the early
  // return at L94-97 ends the strike — the stone behind it is never looked at.
  const clump = farm.placeResourceClump(new ResourceClump(MINE_ROCK_INDICES[0], 1, 1, { x: 10, y: 9 }, 1));
  const behind = farm.placeObject(stone('8', 10, 9));
  behind.location = farm;
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.swingBlocked, true, 'L94-97: the location answered true on the break');
  assert.equal(clump.health, 0, 'the clump took the swing and broke (ResourceClump.cs L235, L244-247)');
  assert.ok(!farm.resourceClumps.includes(clump), 'GameLocation.cs L16294: RemoveAt');
  assert.equal(result.hitStone, false, 'the object behind the clump was never asked');
  assert.equal(behind.minutesUntilReady, 4, 'the stone is untouched');
});

check('the margin scan slides the aim by the 8 px margin, up/down first when facing up or down (Pickaxe.cs L99-110)', () => {
  const farm = makeFarm();
  // Facing UP (0): the scan slides X, negative first (L103), then positive (L107).
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  const target = farm.placeObject(stone('8', 11, 10));
  target.location = farm;
  // Aim at the *edge* of tile (10, 10): 8 px into tile (11, 10) is found by the negative slide…
  // tile 10 centre + 60 px = 700; (700 - 8) / 64 = 10.8 → tile 10 (miss), (700 + 8) / 64 = 11.1 → tile 11 (hit).
  const result = pickaxe.doFunction(farm, 10 * 64 + 60, 10 * 64 + 32, 0, farmer);
  assert.equal(result.hitStone, true, 'L104-108: the scan found the stone one tile over');
  assert.deepEqual(result.aimedAt, { x: 11, y: 10 }, 'L121-122: the pixel snapped to the scanned tile');
  assert.equal(target.minutesUntilReady, 3, 'L139-140: the scan landed the hit');

  // Facing RIGHT (1): the scan slides Y, positive first (L113).
  const farm2 = makeFarm();
  const farmer2 = makeFarmer(farm2, { facing: FACING.RIGHT });
  const pickaxe2 = new Pickaxe(UPGRADE_TIER.stone);
  const target2 = farm2.placeObject(stone('8', 10, 11));
  target2.location = farm2;
  const result2 = pickaxe2.doFunction(farm2, 10 * 64 + 32, 10 * 64 + 60, 0, farmer2);
  assert.equal(result2.hitStone, true, 'L113-114: the Y slide found it');
  assert.deepEqual(result2.aimedAt, { x: 10, y: 11 }, 'L121-122');
});

check('the margin scan asks the terrain feature of the ORIGINAL tile (Pickaxe.cs L123-126, the quirk)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  // Dirt on the *aimed* tile (10, 10); nothing on either scanned tile. The scan finds no object,
  // so L123-126 runs — and asks the terrain feature of the vector L93 built from the PRE-scan
  // scalars: the dirt at (10, 10), not the post-scan tile.
  const dirt = new HoeDirt(DIRT_STATE.DRY, farm);
  farm.setTerrainFeature(dirt, 10, 10);
  const result = pickaxe.doFunction(farm, 10 * 64 + 60, 10 * 64 + 32, 0, farmer);
  assert.equal(result.removedTerrain, true, 'L123-126: the ORIGINAL tile\'s dirt was asked and removed');
  assert.equal(farm.getTerrainFeatureAt(10, 10), null, 'L125: removeTerrainFeature ran');
  // The scan still moved the scalars even though it found nothing: 700 - 8 → tile 10 (miss),
  // 700 + 8 → tile 11 (miss, but tileX now reads 11). `aimedAt` is the post-scan tile — the quirk
  // is only that the terrain question used the pre-scan (10, 10).
  assert.deepEqual(result.aimedAt, { x: 11, y: 10 }, 'L128-129: the post-scan scalars, found or not');
});

check('the stone arm: damage, the 200 ms shake, and the early return while it stands (Pickaxe.cs L131-146)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  const rock = farm.placeObject(stone('12', 10, 9)); // 16 HP
  rock.location = farm;

  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.hitStone, true, 'L131');
  assert.equal(result.stoneBroken, false, 'L142: still standing');
  assert.equal(result.stoneRemaining, 15, 'L140 + L150: 16 - max(1, 0 + 1) - 0 = 15');
  assert.equal(rock.minutesUntilReady, 15, 'L139-140: the pickaxe formula, not the Object arm\'s');
  assert.equal(rock.shakeTimer, 200, 'L141: the stone shake, not the boulder\'s 190');

  // `additionalPower` stacks on top (L139).
  pickaxe.additionalPower = 3;
  pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(rock.minutesUntilReady, 11, 'L139: 15 - (1 + 3)');
});

check('the MinutesUntilReady > 0 gate: a spent stone skips the damage and breaks on the next hit (Pickaxe.cs L137, L169-178)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  // A stone pre-damaged to zero by anything else — the gate at L137 skips the whole damage block
  // and falls through to the removal check, so even a stone-tier pickaxe breaks it.
  const rock = farm.placeObject(stone('12', 10, 9)); // 16 HP, but spent
  rock.location = farm;
  rock.minutesUntilReady = 0;
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.hitStone, true);
  assert.equal(result.stoneBroken, true, 'L169-178: the removal ran');
  assert.equal(farm.getObjectAt(10, 9), null, 'L172: Objects.Remove');
  assert.equal(result.stoneRemaining, 0, 'L150: the spent value');
});

check('the stone break removes the object and reports it (Pickaxe.cs L169-178)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.iridium);
  const rock = farm.placeObject(stone('8', 10, 9)); // 4 HP
  rock.location = farm;
  let removed = 0;
  rock.performRemoveAction = () => {
    removed += 1;
  };
  // Iridium deals max(1, 5) = 5 ≥ 4, so one swing breaks it.
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.stoneBroken, true, 'L169');
  assert.equal(removed, 1, 'L171: performRemoveAction ran');
  assert.equal(farm.getObjectAt(10, 9), null, 'L172');
});

check('the boulder arm: refusal below steel, the charge on the same tile, the reset on a new one (Pickaxe.cs L180-235)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const stonePickaxe = new Pickaxe(UPGRADE_TIER.stone);
  const boulder = farm.placeObject(new StObject({ name: 'Boulder', category: -999, tileLocation: { x: 10, y: 9 } }));
  boulder.location = farm;

  // L186-190: below steel the strike is refused — the boulder is untouched, the summary says so.
  const refused = stonePickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(refused.hitBoulder, true, 'L180');
  assert.equal(refused.boulderRefused, true, 'L186-190');
  assert.equal(farm.getObjectAt(10, 9), boulder, 'the refusal removed nothing');

  // Steel tier: the first swing on a fresh tool takes the **reset** branch (L196-201) — the stored
  // tile is (0, 0), so (10, 9) is a different tile: the counter goes to 0, the tile is stored, and
  // the swing charges nothing and shakes nothing.
  const steel = new Pickaxe(UPGRADE_TIER.steel);
  farmer.toolPower = 0;
  const first = steel.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(first.boulderHits, 0, 'L198: the first swing resets');
  assert.equal(first.boulderBroken, false);
  assert.equal(steel.boulderTileX, 10, 'L199');
  assert.equal(steel.boulderTileY, 9, 'L200');
  assert.equal(boulder.shakeTimer, 0, 'L194: no shake on the resetting swing');

  // A second swing on the *same* tile charges `power + 1` and shakes 190 (L191-195).
  const second = steel.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(steel.hitsToBoulder, 1, 'L193: 0 + power 0 + 1');
  assert.equal(second.boulderHits, 1, 'the summary carries the charge');
  assert.equal(boulder.shakeTimer, 190, 'L194');

  // A different tile resets the counter — and charges nothing on that swing (L196-201).
  const other = farm.placeObject(new StObject({ name: 'Boulder', category: -999, tileLocation: { x: 12, y: 9 } }));
  other.location = farm;
  const elsewhere = steel.doFunction(farm, px(farm, 12, 9).x, px(farm, 12, 9).y, 0, farmer);
  assert.equal(steel.hitsToBoulder, 0, 'L198: reset to 0, no charge on the reset swing');
  assert.equal(elsewhere.boulderHits, 0);
  assert.equal(steel.boulderTileX, 12, 'L199');
  assert.equal(steel.boulderTileY, 9, 'L200');

  // Back to the first boulder: the stored tile is (12, 9), so (10, 9) resets *again*. Four
  // charged swings on one tile are needed before the literal-4 break (L202).
  const back = steel.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(steel.hitsToBoulder, 0, 'L198: the tile change reset it again');
  assert.equal(back.boulderHits, 0);
  assert.equal(farm.getObjectAt(10, 9), boulder, 'nothing broke yet');
});

check('the boulder break runs at the literal 4, not BoulderStrength (Pickaxe.cs L12, L202)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.iridium);
  const boulder = farm.placeObject(new StObject({ name: 'Boulder', category: -999, tileLocation: { x: 10, y: 9 } }));
  boulder.location = farm;
  // Swing 1 on a fresh tool takes the reset branch (L196-201): the counter starts at 0 and the
  // tile is stored — no charge, no break.
  const first = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(first.boulderHits, 0, 'L198: the first swing resets');
  assert.equal(first.boulderBroken, false, 'L202: 0 < 4');
  // A charged swing on the same tile adds `power + 1` (L193): 0 + 3 + 1 = 4, so the literal test
  // at L202 fires on that very call. (`BoulderStrength` is 4 too, so this test cannot tell them
  // apart — it pins that the break happens at exactly 4 accumulated charge, which both readings
  // agree on; the quirk is that the source never references the constant.)
  farmer.toolPower = 3;
  const second = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 3, farmer);
  assert.equal(pickaxe.hitsToBoulder, 4, 'L193: 0 + (3 + 1) = 4');
  assert.equal(second.boulderHits, 4, 'the summary carries the charge');
  assert.equal(second.boulderBroken, true, 'L202: 4 >= 4 — the literal, not BoulderStrength');
  assert.equal(farm.getObjectAt(10, 9), null, 'L204: the boulder is gone');
});

check('the generic object arm hands the swing to the object and removes it on a true answer (Pickaxe.cs L236-244)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  // A plain breakable stand-in, the shape the hoe's debris test uses (verify-tools.mjs L127-143).
  let broke = 0;
  let removed = 0;
  const crate = {
    tx: 10,
    ty: 9,
    performToolAction() {
      broke += 1;
      return true;
    },
    performRemoveAction() {
      removed += 1;
    },
  };
  farm.placeObject(crate);
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  assert.equal(result.hitObject, true, 'L236-244');
  assert.equal(broke, 1, 'L236: performToolAction was asked');
  assert.equal(removed, 1, 'L238: performRemoveAction ran');
  assert.equal(farm.getObjectAt(10, 9), null, 'L243: Objects.Remove');

  // An object that answers false survives untouched (L244-245).
  const sturdy = {
    tx: 12,
    ty: 9,
    performToolAction() {
      return false;
    },
    performRemoveAction() {
      throw new Error('must not run');
    },
  };
  farm.placeObject(sturdy);
  const result2 = pickaxe.doFunction(farm, px(farm, 12, 9).x, px(farm, 12, 9).y, 0, farmer);
  assert.equal(result2.hitObject, false, 'L244-245: a false answer removes nothing');
  assert.equal(farm.getObjectAt(12, 9), sturdy, 'the object is still there');
});

check('the empty-tile arm has no ported effect (Pickaxe.cs L246-259)', () => {
  const farm = makeFarm();
  const farmer = makeFarmer(farm, { facing: FACING.UP });
  const pickaxe = new Pickaxe(UPGRADE_TIER.stone);
  const staminaBefore = farmer.stamina;
  const result = pickaxe.doFunction(farm, px(farm, 10, 9).x, px(farm, 10, 9).y, 0, farmer);
  // The sound (L250) and the Diggable dust sprite (L252-257) are unported, so the arm does nothing
  // — but the stamina was still paid at L86-89 before the tile was ever looked at.
  assert.equal(result.hitStone, false);
  assert.equal(result.hitBoulder, false);
  assert.equal(result.hitObject, false);
  assert.equal(result.removedTerrain, false);
  assert.equal(farmer.stamina, staminaBefore - 2, 'L86-89: the swing was paid for in empty air');
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const failed = results.filter((r) => r.startsWith('FAIL'));
for (const line of results) console.log(line);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exit(1);