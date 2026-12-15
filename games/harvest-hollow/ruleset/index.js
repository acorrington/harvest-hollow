/**
 * rulesets/stardewDemo/index.js — the faithful-demo Ruleset: the seams `GameSession` plugs into
 * (content, theme, middleware, factories, state, commands), with no rule overrides. The generic
 * engine session (`src/engine/GameSession.js`) owns no game rules; everything Stardew-specific —
 * the state bag and the command handlers — lives in `./commands.js`. Host-side module (the audit
 * treats `src/games/` as host-side); a future `customGame` ruleset swaps in without touching any
 * ported file.
 *
 * Factory arguments were checked against the shipped constructors before writing:
 *   - `Mine(map = '', name = '')` (Mine.cs L11-16) — places the boulder in the constructor;
 *   - `MineShaft(level = 0)` (MineShaft.cs L361-371) — `forceLayout`/map loading unported;
 *   - both take their map through the inherited `GameLocation.setMap(map)` (GameLocation.cs L570 shape).
 *
 * When a caller passes **no** map, the factory compiles one of the ASCII mine templates (`./mineLayouts.js`)
 * and finishes the level the way a loaded one is finished: place the template's breakable stones, set
 * `stonesLeftOnThisLevel` to the exact stone count (MineShaft.cs L219-229), record the elevator light spot
 * `prepareElevator` would have found (L3007), and run `findLadder` (L832-911) so `tileBeneathLadder` /
 * `tileBeneathElevator` are current. An explicit map still takes the path it always took — attach it and
 * let the caller (e.g. `GENERATE_MINE_LEVEL`) own `stonesLeft` — so the headless suites are unaffected.
 */

import { Mine } from '../../../js/locations/Mine.js';
import { MineShaft } from '../../../js/locations/MineShaft.js';
import { Object as StObject } from '../../../js/objects/Object.js';
import { demoThemeRegistry } from './themeRegistry.js';
import { compileMineTemplate, selectMineTemplate, MINE_ENTRANCE, FINALE_MINE_LEVEL } from './mineLayouts.js';
import { assignBandOreIds, rollBandMonsterPlan, placeBandMonsters } from '../../../js/monsters/mineMonsterBands.js';
import { createStardewState, stardewCommands } from './commands.js';
import { createDebrisItem } from './itemCatalog.js';
import { stardewSerializer } from './serializer.js';

/**
 * Places a compiled template's stones as breakable `Stone` objects (Object.js L6113-6120: `category -999`
 * plus the name `Stone`), mirroring what `GameLocation.OnObjectAdded` does to a placed object — it sets
 * `Location` (GameLocation.cs L1272-1276), which the ported `placeObject` does not (Mine.js L43-44). The
 * item id is the Phase 11.5 sprite/drop hook; every template stone is a one-hit stone regardless (see
 * `mineLayouts.js`).
 * @param {Mine|MineShaft} location the location to place into
 * @param {{ stones: Array<{ x: number, y: number, itemId: string }> }} compiled a compiled template
 */
function placeTemplateStones(location, compiled) {
  for (const spec of compiled.stones) {
    const stone = new StObject({
      itemId: spec.itemId,
      name: 'Stone',
      category: -999,
      tileLocation: { x: spec.x, y: spec.y },
    });
    stone.location = location; // GameLocation.cs L1274: `obj.Location = this`, via OnObjectAdded (L1272)
    location.placeObject(stone, spec.x, spec.y);
  }
}

/**
 * Phase 11.5: wires the two host-side seams every Mine/MineShaft needs for the debris system.
 *
 *  1. `createDebrisItem` — the shell's `ItemRegistry.Create` stand-in (./itemCatalog.js), so a hooked
 *     location can build a ready-made `Item` for each dropped chunk (Debris.js L172, L489).
 *  2. `farmers` membership — the debris physics gate. `Debris.updateChunks` ends the frame when
 *     `location.farmers` is empty (Debris.js L576-580, porting Debris.cs L660-663) and
 *     `findBestPlayer` iterates it (Debris.js L437), so a mine location that only fills
 *     `characters` would freeze every dropped chunk in place: no bounce, no magnetism, no pickup.
 *     `GameLocation.addCharacter` pushes into `characters` only (GameLocation.js L1460-1466), so the
 *     alias `farmers = characters` is what carries a warped-in farmer into the collection the debris
 *     reads. `FarmWorld` does the same by hand (FarmWorld.js L232); the factories do it here so every
 *     lazily-built shaft — `enterMineLevel`'s cache (commands.js L177-180) and the Debug Inspector's
 *     `GENERATE_MINE_LEVEL` — carries it too. The demo's mines hold the farmer and no NPCs, so the
 *     alias never leaks a non-farmer into `farmers`.
 * @param {Mine|MineShaft} location the freshly-built mine location
 */
function wireDebrisSeams(location) {
  location.createDebrisItem = createDebrisItem;
  location.farmers = location.characters; // the demo's `FarmerCollection` stand-in — FarmWorld.js L232
}

export const stardewDemoRuleset = {
  id: 'harvest-hollow',
  /** Data-driven tables injected into ported classes. The demo overrides nothing: crop phase days,
   *  regrowth timers and item definitions all live in the ported modules with their source numbers. */
  content: {},
  theme: demoThemeRegistry,
  /** `before`/`after` hooks around `GameSession.dispatch()`. The faithful demo changes no rules. */
  middleware: [],
  /** Builds `session.state` (farmer, rng, the mine cache, day counter) from the
   *  session's leftover constructor options — see `./commands.js`. */
  createState: createStardewState,
  /** The demo's command handlers, registered on top of the engine's built-in `SWITCH_LOCATION`. */
  commands: stardewCommands,
  /** Phase 15 persistence seam: the lossless snapshot the engine's `SaveManager` reads and writes
   *  ({@link GameSession#exportSnapshot} / {@link GameSession#importSnapshot} delegate here). The
   *  serializer is a leaf module — `./serializer.js` imports nothing that imports this file, so the
   *  ruleset wiring adds no cycle. */
  serializer: stardewSerializer,
  factories: {
    /**
     * Builds the mine entrance hall. With no map, compiles {@link MINE_ENTRANCE}; the `Mine` constructor
     * has already placed the dwarf-blocking boulder at (27, 8) (Mine.cs L14-15, L25-28), and the entrance
     * template leaves that tile as open floor.
     * @param {object|null} [map] a stub map to attach via `setMap`; omitted to compile the entrance template
     * @returns {Mine}
     */
    createMine: (map = null) => {
      const mine = new Mine(); // Mine.cs L11: the constructor places the boulder at (27, 8) (L14-15)
      // Phase 11.5: the debris seams — `createDebrisItem` and the `farmers` alias (see the helper above).
      // The factory owns them so every Mine/MineShaft it builds carries both, including the lazily-built
      // shafts `enterMineLevel` caches (commands.js L177-180) and the Debug Inspector's generated levels
      // (`GENERATE_MINE_LEVEL`). The farm is built by the shell directly and wires them by hand.
      wireDebrisSeams(mine);
      if (map) {
        mine.setMap(map);
        return mine;
      }
      const compiled = compileMineTemplate(MINE_ENTRANCE);
      mine.setMap(compiled.map);
      placeTemplateStones(mine, compiled);
      return mine;
    },
    /**
     * Builds a generated mine level. With no map, selects the template for `level` (`selectMineTemplate`,
     * mirroring MineShaft.cs L2722-2734), compiles it, places the stones, sets `stonesLeftOnThisLevel` to
     * the exact count, records the elevator light spot, runs `findLadder`, and spawns the level's
     * monsters (`populateLevel`, reduced to the GreenSlime seam).
     *
     * Milestone 4 Chunk 4: the template path now runs the **floor bands**
     * (`js/monsters/mineMonsterBands.js`) instead of the GreenSlime spawn. The order is pinned by
     * the draw-stream contract - every band draw runs BEFORE `populateLevel` consumes the same
     * seeded `mineRandom` (Q-112): (1) `assignBandOreIds` rewrites the template stones' item ids
     * before placement; (2) `rollBandMonsterPlan` draws count + tiles + kinds (the finale floor
     * answers the fixed plan with zero draws); (3) `getMonsterForThisLevel = () => null` silences
     * the GreenSlime seam while `populateLevel` still runs; (4) `placeBandMonsters` constructs and
     * places, with no draws. Floor 15 additionally overrides `shouldCreateLadderOnThisLevel` to
     * `false` - the Finale Chamber is the run's end. The explicit-map path is unchanged.
     * @param {number} level `MineShaft.mineLevel` (MineShaft.cs L363)
     * @param {object|null} [map] a stub map to attach via `setMap`; omitted to compile a template
     * @returns {MineShaft}
     */
    createMineShaft: (level, map = null) => {
      const shaft = new MineShaft(level); // MineShaft.cs L361: `MineShaft(int level, int? forceLayout = null)`
      wireDebrisSeams(shaft); // the debris seams — `createDebrisItem` + the `farmers` alias, see above
      if (map) {
        shaft.setMap(map);
        // The explicit-map path is caller-built test/debug material: the source's load-time
        // `populateLevel` has no counterpart here, so no monsters spawn on a caller's map.
        return shaft;
      }
      const compiled = compileMineTemplate(selectMineTemplate(level).rows);
      shaft.setMap(compiled.map);
      // M4 Chunk 4 step 1: the band reassigns every template stone's item id (one weighted draw per
      // stone, compiled order) — before `placeTemplateStones` reads the ids (js/monsters/mineMonsterBands.js).
      assignBandOreIds(shaft, compiled);
      placeTemplateStones(shaft, compiled);
      // `stonesLeftOnThisLevel` (MineShaft.cs L219-229): the count `checkStoneForItems` decrements toward
      // the ladder-down spawn (L3662-3664). The compiled template knows the exact breakable count.
      shaft.stonesLeftOnThisLevel = compiled.stoneCount;
      // `ElevatorLightSpot` (MineShaft.cs L255-265): where `prepareElevator` would have painted the lit
      // elevator (L3005-3020). The template's `L` marker is the `Utility.findTile(..., 80, ...)` substitute.
      if (compiled.elevatorLightSpot) shaft.ElevatorLightSpot = { ...compiled.elevatorLightSpot };
      shaft.findLadder(); // L832-911: records tileBeneathLadder / tileBeneathElevator from the 115 / 112 tiles
      // M4 Chunk 4 step 2: the band monster plan — after `findLadder` so `getDistanceFromStart`
      // reads the real ladder tile, before `populateLevel` so the band draws precede its consumes.
      const monsterPlan = rollBandMonsterPlan(shaft);
      // M4 Chunk 4 step 3: silence the GreenSlime seam. The override answers null on every tile, so
      // `populateLevel`'s monster arm adds nothing (and the special-item roll inside `if (monsterToAdd)`
      // never fires — Q-133's stream shape is preserved per floor).
      shaft.getMonsterForThisLevel = () => null;
      if (level === FINALE_MINE_LEVEL) {
        // The Finale Chamber is the run's end: no ladder-down (MineShaft.cs L1982-1989's gate, extended).
        shaft.shouldCreateLadderOnThisLevel = () => false;
      }
      // Monster spawn pass (Phase 13): `populateLevel` (MineShaft.cs L1321-1666), reduced to the
      // monster arms — the GreenSlime seam, silenced above for the band floors. It runs after
      // `findLadder` so `getDistanceFromStart` (L4064-4072) reads the real ladder tile, and on a
      // seeded `mineRandom` the pass is deterministic.
      shaft.populateLevel();
      // M4 Chunk 4 step 4: construct + place the band monsters. No draws — the constructors and
      // `tryToAddMonster` consume nothing (js/monsters/mineMonsterBands.js docblock).
      placeBandMonsters(shaft, monsterPlan);
      return shaft;
    },
  },
};