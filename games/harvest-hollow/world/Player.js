/**
 * Player.js — the demo's farmer: the one `Character`, extended from the ported `Farmer`.
 *
 * Every piece of spatial state comes from the ported base class; this file adds the demo's
 * farming-state bookkeeping and the FarmerInput narrowing seam. Milestone 3 moved the tool
 * surface into the ported farmer's own unified inventory: slots 0-7 are the hotbar (the six
 * {@link TOOL_ORDER} tools in 0-5 plus two item slots) and slots 8-25 are the backpack —
 * {@link Player#restockStartGear} stocks the starter gear, {@link Player#selectSlot} puts a
 * slot in the hand, and {@link Player#pressUseTool} branches a held `Tool` (swing) from a held
 * item (instant use: seeds sow, food eats, fuel pours). `player.hotbar` survives as a frozen
 * compat view over the six tool slots — getters onto the live slots, so every reader of
 * `player.hotbar.<slot>` (HUD, serializer, shop) still sees the same tool objects.
 *
 * @module world/Player
 */
import { Farmer } from '../../../js/characters/Farmer.js';
import { FACING } from '../../../js/characters/Character.js';
import { Tool, Hoe, WateringCan, UPGRADE_TIER } from '../../../js/tools/Tool.js';
import { Pickaxe } from '../../../js/tools/Pickaxe.js';
import { Axe } from '../../../js/tools/Axe.js';
import { createSword } from '../../../js/tools/swordTiers.js';
import { createDebrisItem } from '../ruleset/itemCatalog.js';
import { consumableEffect, applyFood, fuelGain } from '../../../js/items/Consumables.js';
import { createFarmerInput } from './farmerInput.js';
// Milestone 5: the porch chest's Sun-Flax stack names the shared catalog id (the same qualified
// id `js/npcs/townsfolkData.js`'s shop/brew tables and `constants.js`' CROP_DATA row key on).
import { ITEM_SUN_FLAX_SEEDS } from '../../../js/npcs/townsfolkData.js';
import { CROP_DATA, SIM_TILE, SPAWN, SEED_FOR_TOOL, TOOL_ORDER } from '../constants.js';

/** Direction vectors keyed by the facing constants from `Character.js`. */
const FACING_VECTOR = Object.freeze({
  [FACING.UP]: { x: 0, y: -1 },
  [FACING.RIGHT]: { x: 1, y: 0 },
  [FACING.DOWN]: { x: 0, y: 1 },
  [FACING.LEFT]: { x: -1, y: 0 },
});

/** Names for the debug line; `FacingDirection` is an int, and "0" tells the player nothing. */
const FACING_NAME = Object.freeze({ [FACING.UP]: 'up', [FACING.RIGHT]: 'right', [FACING.DOWN]: 'down', [FACING.LEFT]: 'left' });

/**
 * The farmer: the demo's one `Character`, so every piece of spatial state — `Position`, the bounding
 * box, `FacingDirection`, the tile underfoot — comes from the ported base class instead of a local
 * copy. As of Phase 3 it is a `Farmer`, so the source's own input vocabulary (`movementDirections`,
 * the `setMoving` command bytes), its walk/run stat split and its two-pass `MovePosition` are what
 * the demo actually runs on; `Player` keeps only the farming state.
 *
 * This is also what makes it a first-class engine citizen: `registerGame` hands the instance to both
 * `addSystem` (which drives `pollInput` → `movePosition` → `updateMovementAnimation`) and
 * `addDrawLayer`.
 */
class Player extends Farmer {
  /** @param {FarmWorld} world @param {Camera} camera */
  constructor(world, camera) {
    super({
      id: 'Farmer',
      name: 'Aaron',
      tileSize: SIM_TILE,
      // Paint above the ground and crop layers; `GameEngine.addDrawLayer` reads `order`.
      order: 20,
      // Milestone 3: the unified inventory — 8 hotbar slots (0-7) + 18 backpack slots (8-25).
      // `Farmer` pads `items` out to this many null slots (Farmer.js L473-475); the ported
      // default stays 12, so the bare-`Farmer` suites are untouched.
      maxItems: 26,
      // Milestone 4: the demo's energy bar is 100, not the source's 270 (the `Farmer` ctor
      // default at L382 stays 270 — every bare-`Farmer` suite keeps it). The M4 spec pins
      // 100 HP / 100 stamina; basic tool swings cost 2 of the bar (Chunk 3's stamina audit)
      // and sword swings cost nothing.
      maxStamina: 100,
      // `MovePosition`'s `currentLocation` parameter, now literally: the location owns the map, the
      // entity collections and the collision rules, and the farmer only asks it about a box. Passing
      // `this` matters — `isCollidingPosition` needs to know who is asking (L2514 makes an anonymous box
      // a collision, and L2546 needs this farmer's own box to skip the tiles it already stands on).
      // This is the farm-bound default. Step 4 seam: `registerGame` rebinds `player.collides` once the
      // session exists, so the question goes to the session's ACTIVE location — a class at module
      // scope cannot see `registerGame`'s locals, hence the rebind (of the rebindable field, Farmer.js
      // L328) instead of a late-bound closure in here.
      collides: (box) => world.isCollidingPosition(box, this),
    });
    this.world = world;
    /**
     * Only used by the HUD's world-anchored callouts now: the location translates the context once for
     * the whole scene, so `Player.draw` no longer undoes a view transform of its own.
     */
    this.camera = camera;
    this.debugBoxes = false; // F4 flips this; the entity layer then fills `getBoundingBox()`
    // Phase 4 Step 5 seam (input): the ported farmer polls the three-method `FarmerInput` view, never
    // the engine's input surface itself. `update` narrows the context's `input` through the harness
    // adapter and caches the narrowed context per source identity, so a steady 60 Hz loop allocates
    // nothing. The symbol sentinel guarantees the first context is always adapted — even one carrying
    // no `input` field — instead of passing the empty cache through.
    this._inputSource = Symbol();
    this._farmerContext = null;
    // Milestone 3: stock the starter gear into the unified inventory, then build the frozen
    // compat hotbar view over the six tool slots — getters onto the live slots, so every
    // `player.hotbar.<slot>` reader (HUD, serializer, shop) still sees the same tool objects.
    this.restockStartGear();
    this.hotbar = this._buildHotbarView();
    this.reset();
  }

  /**
   * Stocks the starter gear into the unified inventory — the Milestone-3 replacement for the
   * deleted `makeHotbar()`: slots 0-5 take the six {@link TOOL_ORDER} tools in order, and slot 2
   * (the sowing slot) holds the turnip-seed stack `SEED_FOR_TOOL.seeds` names instead of the old
   * `SeedTool` — seeds are stackable `Item`s now, sown through {@link Player#sowSeeds}. Slots
   * 6-25 stay null: 6-7 are the empty hotbar item slots, 8-25 the backpack (`Farmer`'s ctor
   * padded them). Also puts slot 0 in the hand — `currentToolIndex`/`currentTool`/`tool`, the
   * state a fresh farmer or an `R` reset starts in — so the constructor and the `R` binding
   * (game.js KeyR) each get their own tank and charge state, the old `makeHotbar` doc's promise.
   */
  restockStartGear() {
    const slots = this.items.items;
    slots[0] = new Hoe(UPGRADE_TIER.stone);
    slots[1] = new WateringCan(UPGRADE_TIER.stone);
    slots[2] = createDebrisItem(`(O)${SEED_FOR_TOOL.seeds}`);
    // Stone tier, like the starter tool in the source: tier 0 refuses boulders (Pickaxe.cs
    // L186-190) and the 672 clump (ResourceClump.cs L198-205), and the refusal toast is the
    // ported behaviour.
    slots[3] = new Pickaxe(UPGRADE_TIER.stone);
    // `Axe(toolUpgradeLevel)` (Axe.cs L13) — the axe port's own ctor defaults to stone, matching
    // the other slots; `additionalPower` stays 0 until a phase ports upgrades (Axe.cs L9).
    slots[4] = new Axe(UPGRADE_TIER.stone);
    // Milestone 4: the mine's weapon slot is the ladder's first rung — `createSword('rusty')`
    // (js/tools/swordTiers.js, Q-147): the demo's fixed 8 damage, overriding the Q-134 2-5
    // defaults the `MeleeWeapon` ctor still carries for pre-M4 rigs. Steel (18) and Warded (30,
    // the Hollowed's kill key) are forged at Gideon's in Chunk 5. The ctor's `game1Random` seam
    // stays null: the swing's scatter rolls ride `GameLocation.damageMonster`'s `game1Random`
    // (GameLocation.cs L4717+), not the weapon's own.
    slots[5] = createSword('rusty');
    // Round-2 fix: the reset must empty the pack, not just re-stock the tools. Slots 6-7 are the
    // hotbar's item slots and 8-25 the backpack; anything carried there (bought goods, held drops)
    // leaks across a fresh run unless it is nulled here — game.js's KeyR comment promises exactly
    // that ("slots 6-25 emptied"), so the promise now holds.
    for (let i = 6; i < this.maxItems && i < slots.length; i++) slots[i] = null;
    this.currentToolIndex = 0;
    this.currentTool = slots[0];
    this.tool = 'hoe';
  }

  /**
   * Milestone 5: the fresh run starts EMPTY-HANDED — the tools are the porch chest's beat-2 loot,
   * not the farmer's birthright. {@link Player#grantStarterChestGear} is the only path that puts
   * them back. Every slot goes null (tools, seeds, backpack alike) and the hand parks on the empty
   * hoe slot: `pressUseTool` answers false on a null hold, the Digit keys toast "That slot is
   * empty.", and the HUD's water-bar read is already null-guarded (reset's `can != null` guard), so
   * an empty farmer never throws. The stale `'hoe'` chip name is safe-by-convention — `selectSlot`
   * only refreshes `player.tool` off real slots.
   */
  stripStartGear() {
    const slots = this.items.items;
    for (let i = 0; i < slots.length; i++) slots[i] = null;
    this.currentToolIndex = 0;
    this.currentTool = null;
    this.tool = 'hoe'; // stale-but-safe chip (see doc); no slot backs it until the chest lands
  }

  /**
   * Milestone 5: the porch chest's one-time loot (beat 2) — the five stone-tier starter tools in
   * their {@link TOOL_ORDER} slots, the turnip-seed stack (6) in the sowing slot, and the
   * Sun-Flax stack (4) in the first free slot after the hotbar. Gate-2: "additive" means ADDITIVE —
   * a fresh run boots empty-handed right beside the shops, so a Day-1 purchase can land in slots
   * 0-5 before the chest is claimed; those items are RELOCATED to free slots (backpack first)
   * before the starter gear is written, never overwritten. A second call merely overwrites the
   * tool slots with fresh stone tier — the shell gates the call behind `claimStarterChest`, so it
   * runs once per run either way.
   */
  grantStarterChestGear() {
    const slots = this.items.items;
    // Gate-2: relocate anything the farmer already carries in the six gear slots into free pack
    // slots (scanning from the top down keeps the hotbar-adjacent item slots 6-7 for real items).
    for (let i = 0; i < TOOL_ORDER.length; i++) {
      const carried = slots[i];
      if (carried == null) continue;
      let spot = -1;
      for (let j = slots.length - 1; j >= TOOL_ORDER.length; j--) {
        if (slots[j] == null) { spot = j; break; }
      }
      if (spot >= 0) {
        slots[spot] = carried;
        slots[i] = null; // the gear slot opens for the starter tool
      }
      // else: the pack is completely full — no free slot to relocate into, and the gear below
      // overwrites this slot anyway; a fully-stocked pack (unreachable in Day-1 pre-chest play:
      // empty-handed with a 50g purse) is the one edge where the carried item is the loss.
    }
    slots[0] = new Hoe(UPGRADE_TIER.stone);
    slots[1] = new WateringCan(UPGRADE_TIER.stone);
    slots[2] = createDebrisItem(`(O)${SEED_FOR_TOOL.seeds}`, 6); // 6 Turnip Seeds
    slots[3] = new Pickaxe(UPGRADE_TIER.stone);
    slots[4] = new Axe(UPGRADE_TIER.stone);
    slots[5] = createSword('rusty');
    // 4 Sun-Flax Seeds: the first slot at/after the hotbar that is still null.
    const flax = createDebrisItem(ITEM_SUN_FLAX_SEEDS, 4);
    for (let i = TOOL_ORDER.length; i < slots.length; i++) {
      if (slots[i] == null) {
        slots[i] = flax;
        break;
      }
    }
    this.selectTool('hoe'); // the hand lands on the fresh hoe, the reset's own default
  }

  /**
   * The frozen compat view over the six tool slots: `player.hotbar.<slot>` reads slot `i` of the
   * live inventory through a getter, so every reader that predates the unified inventory — the
   * HUD's water bar and tool chip, the serializer's save/load, ShopOverlay's upgrade offer —
   * keeps seeing the same tool objects, and a slot swap in `items` shows through immediately.
   * Frozen like the old `makeHotbar` object was (verify-progression pins `Object.isFrozen` on
   * the receipt path's view); the getters are the one seam that keeps `Object.isFrozen` and live
   * slots both true.
   * @returns {Readonly<Record<string, import('../../../js/tools/Tool.js').Tool|null>>}
   */
  _buildHotbarView() {
    const view = {};
    for (let i = 0; i < TOOL_ORDER.length; i++) {
      const slot = TOOL_ORDER[i];
      Object.defineProperty(view, slot, {
        enumerable: true,
        get: () => this.items.items[i] ?? null,
      });
    }
    return Object.freeze(view);
  }

  /** Back to the spawn tile with a full tank and health. Bound to `R`. */
  reset() {
    // `centerOnTile` puts the 48x32 bounding box dead centre in a 64 px tile, which is what makes
    // the first step in any direction unobstructed. `setTileLocation` would offset it by a tile.
    this.centerOnTile(SPAWN.tx, SPAWN.ty);
    this.facingDirection = FACING.DOWN;
    // `Farmer.halt` zeroes velocity *and* clears `movementDirections`, which is the whole stop.
    this.halt();
    this.setRunning(false);

    // A reset is a new day by definition, so everything a swing owns goes back to idle — including a swing
    // still in flight, which is the case that would otherwise leave the farmer frozen: `canMove` is cleared by
    // `beginUsingTool` and only ever handed back by `canMoveNow`, which is the last frame of that animation.
    // Dropping the animation without that call is exactly the dead state `Farmer.forceCanMove` (L7128-7143)
    // exists to recover from in the shipped game, so this calls the recovery line rather than re-inventing it.
    this.toolSwing = null;
    this.canMoveNow(); // L6789-6797: canMove, usingTool, pauseForSingleAnimation and both velocities
    this.canReleaseTool = false; // L570, the state `endUsing` leaves behind once nothing is holding the key
    this.toolPower = 0; // Game1.cs L11572
    this.toolHold = 0; // Game1.cs L11573
    this.toolHoldStartTime = 0;
    this.stopJittering(); // L8180-8184
    this.isEmoting = false;
    this.currentEmote = -1;
    this.toolActionResult = null;

    // Energy is `Farmer.stamina` now, not a demo counter, so a reset writes the source's field and the
    // exhausted latch goes with it — `exhausted` is one-way for the day (Farmer.cs L6902-6905), and a reset
    // is a new day by definition. Health rides the same rule: `dayupdate` restores `health = maxHealth`
    // on waking (Farmer.cs L3593, inside L3521), and the demo has no death/respawn loop — `R` is the
    // recovery path after a mine fight, and a one-way trip to 0 with no respawn would strand it.
    this.exhausted = false;
    this.stamina = this.maxStamina;
    this.health = this.maxHealth;
    // Milestone 3: the Dusk Tonic's speed boost does not survive a reset — `addedSpeed` goes back
    // to the Character field's own 0 (Character.js L203-204), and the shell's countdown timer
    // (`state.speedBoostMinutesLeft`, game.js) is zeroed alongside at the `R` binding.
    this.addedSpeed = 0;
    // The damage-luck window closes with the reset. The source never clears the flag on waking — the
    // timer simply decays inside `movePosition` (Farmer.cs L8516-8527) — but `R` is the demo's full
    // recovery, and a fresh start should not inherit a mid-flight invincibility timer.
    this.temporarilyInvincible = false;
    this.temporaryInvincibilityTimer = 0;
    // Milestone 4: the 0-HP downed latch (Farmer.js L2387) clears with the reset — a fresh run
    // wakes the farmer, never mid-collapse.
    this.isDowned = false;
    // The can's tank is `WateringCan.waterLeft`, which belongs to the item rather than to the day. `R` is a
    // fresh start, so it is topped up here; sleeping does not do this, because a partially full can survives
    // the night in the shipped game unless it rains. The compat-view getter can answer null on a
    // corrupt load, so the refill is guarded — a reset must not throw on an emptied slot.
    const can = this.hotbar.can;
    if (can != null) can.waterLeft = can.waterCanMax;
    this.selectTool('hoe');
    this.walkPhase = 0;
    this.swing = 0; // the demo's own arc flourish; `toolSwing` above is the real clock
    this.flash = 0; // red "exhausted" flash on the HUD
    this.message = 'Hoe the grass, sow seeds, water them, then wait for morning.';
  }

  /**
   * Puts slot `index` of the unified inventory in the hand — the demo's form of
   * `Farmer.CurrentTool` (L1745-1758: `itemsAndTools[currentToolIndex]`), which the source's
   * hotkey (`Game1.pressSwitchToolButton`) drives by index. A held `Tool` becomes `currentTool`
   * (what a swing runs); any other item leaves `currentTool` null and is used instantly by
   * {@link Player#pressUseTool}'s item branch.
   *
   * `player.tool` — the HUD chip and hotkey-toast name — follows the slot only for the six tool
   * slots (0-5, {@link TOOL_ORDER}); an item slot leaves the chip stale-but-safe until the HUD
   * batch reads item names.
   *
   * @param {number} index a slot of `items` (0-25)
   * @returns {object|null} the slot now in hand — a `Tool`, an `Item`, or null
   */
  selectSlot(index) {
    const slot = this.items.items[index] ?? null;
    this.currentToolIndex = index;
    this.currentTool = slot instanceof Tool ? slot : null; // audit-ignore-instanceof: host-side slot dispatch on the ported Tool class — nulling currentTool for item slots; not cross-port coupling
    if (index < TOOL_ORDER.length) this.tool = TOOL_ORDER[index];
    return slot;
  }

  /**
   * Selects a tool slot by its {@link TOOL_ORDER} name — the `reset` and legacy-hotkey form. An
   * unknown id falls back to slot 0 (the hoe), the same default `selectTool` used to take.
   *
   * @param {string} id one of {@link TOOL_ORDER}
   * @returns {object|null} the slot now in hand
   */
  selectTool(id) {
    const index = TOOL_ORDER.indexOf(id);
    return this.selectSlot(index >= 0 ? index : 0);
  }

  /** The watering can in the hotbar, whatever is in the hand — the HUD reads its tank off this. */
  get wateringCan() {
    return this.hotbar.can;
  }

  /**
   * `Game1.pressUseToolButton()` (Game1.cs L11564-11710) — the press half. Milestone 3 splits it on
   * what the hand holds: a `Tool` runs the swing below (unchanged), any other item is used instantly
   * ({@link Player#useHeldItem}) and publishes its answer through `toolActionResult` for `paintSwing`
   * to report — no swing starts, so an item never reaches `beginUsingTool` (which null-guards
   * `currentTool` and would refuse a held item outright).
   *
   * Aiming comes first: `GetToolLocation(position)` decides the pixel, and the farmer then turns to
   * face it (L11699-11701) before `lastClick` is written (L11702). The order is not decoration:
   * `beginUsing` and everything after it read `FacingDirection`, so a farmer that had not turned yet
   * would swing at the old facing.
   *
   * `toolPower`/`toolHold` are zeroed here (L11572-11573) rather than at the end of a swing, which is
   * why `toolPower` is still readable after the fact — the arc UI uses it to keep the last charge on
   * screen.
   *
   * @param {{ x: number, y: number }|null} [aim] world pixel the pointer is on, or `null` for a keyboard
   *   swing aimed by facing
   * @returns {boolean} true when a tool swing started (an item use always answers false)
   */
  pressUseTool(aim = null) {
    if (this.usingTool) return false;
    const held = this.items.items[this.currentToolIndex] ?? null;
    if (held == null) return false;
    // The branch MUST happen before `beginUsingTool`: Player.js null-guards `currentTool` and the
    // ported `beginUsing` call is unconditional, so a held item would be refused (or worse) on the
    // tool path. An item use is instant-on-press and never starts a swing.
    if (!(held instanceof Tool)) return this.useHeldItem(held, aim); // audit-ignore-instanceof: host-side use dispatch on the ported Tool class — item use vs tool swing branch; not cross-port coupling

    this.toolPower = 0; // Game1.cs L11572
    this.toolHold = 0; // Game1.cs L11573

    const previousFacing = this.facingDirection;
    if (aim) this.lastClick = { x: aim.x, y: aim.y };
    else this.lastClick = this.getToolLocation(null, true); // aimed by facing, as a gamepad/keyboard swing is
    const target = this.getToolLocation(this.lastClick, Boolean(aim));
    this.facingDirection = this.getGeneralDirectionTowards(target);
    if (!this.beginUsingTool()) this.facingDirection = previousFacing; // L11704-11707
    // Demo flourish for the melee press: the source's sword swing is a sprite animation the port
    // leaves spriteless (Q-132, `currentAnimationIndex` stays -1), so a sword press gets the same
    // 0.18 s arc beat `paintSwing` gives a tool hit — `paintFarmer`'s tool-coloured blip
    // (`TOOLS[farmer.tool].color`) stands in for the slash. Tool hits arrive here through
    // `Farmer.toolActionResult`; the sword publishes no result, so the flourish rides the press.
    if (this.usingTool && this.currentTool?.toolType === 'MeleeWeapon') this.swing = 0.18;
    return this.usingTool;
  }

  /**
   * Milestone 3: the held-item press — the demo's form of `Game1.tryToPlaceItem` for seeds and of
   * eating/pouring for consumables. Three branches, in the source's order of claims:
   *
   *   1. **seeds** — a bare id that is a {@link CROP_DATA} key sows the aimed tile through
   *      {@link Player#sowSeeds}, which keeps `SeedTool.doFunction`'s refusals verbatim;
   *   2. **food / fuel** — a {@link CONSUMABLES} id is eaten ({@link Player#eatHeld}) or poured
   *      ({@link Player#pourHeld}); the lantern bag lives on the session, so the fuel branch only
   *      answers the gain and lets the shell apply it (KeyO's full-tank refusal is mirrored there);
   *   3. **anything else** — a refused press, `kind: 'item'`, nothing consumed.
   *
   * Consumption follows one rule everywhere: the item leaves the slot only when the effect lands
   * (the `consumeStack` idiom, Item.js L175), so a refused press never eats for nothing.
   *
   * @param {import('../../../js/objects/Item.js').Item} held the non-`Tool` slot in the hand
   * @param {{ x: number, y: number }|null} [aim] world pixel, or null for a facing aim
   * @returns {boolean} always false — an item use never starts a swing
   */
  useHeldItem(held, aim = null) {
    const qid = held.qualifiedItemId;
    // Seed recognition: strip the `(O)` prefix and test the bare id against {@link CROP_DATA} —
    // its numeric keys coerce to strings, and `Crop.resolveSeedId` is a passthrough here, so the
    // bare id is what `HoeDirt.plant` takes. Harvest ids (950/952) are NOT keys, so a harvested
    // crop is never mistaken for its own seed.
    const bareId = qid.startsWith('(O)') ? qid.slice(3) : qid;
    if (CROP_DATA[bareId] != null) return this.sowSeeds(held, bareId, aim);
    const effect = consumableEffect(qid);
    if (effect == null) {
      this.toolActionResult = { kind: 'item', refused: `${held.name} has no use right now.` };
      return false;
    }
    if (effect.kind === 'food') return this.eatHeld(held);
    return this.pourHeld(held);
  }

  /**
   * Sowing the held seeds onto the aimed tile — `SeedTool.doFunction`'s ported body (SeedTool.js
   * L61-81), refusals verbatim, and `HoeDirt.plant` still the only thing that writes the crop.
   *
   * The turn is the tool path's: `getGeneralDirectionTowards(target)` before the tile is read, so a
   * keyboard press (aim null) sows the facing tile and a click on the farmer's own tile lands the
   * sow one tile past the body — `getToolLocation`'s own-tile offset (Character.js L687) applies
   * because the `canUseOnStandingTile` escape is optional-chained on a null `currentTool`. A
   * refused press restores the old facing: nothing happened, so nothing changes.
   *
   * @param {import('../../../js/objects/Item.js').Item} seedItem the held seed stack (consumed on success)
   * @param {string} seedId the bare {@link CROP_DATA} key the qualified id resolved to
   * @param {{ x: number, y: number }|null} [aim] world pixel, or null for a facing aim
   * @returns {boolean} always false — sowing publishes `{ aimedAt, sowed, refused }`, no swing
   */
  sowSeeds(seedItem, seedId, aim = null) {
    const location = this.currentLocation;
    if (location == null) {
      this.toolActionResult = { kind: 'item', refused: 'There is no ground here to sow.' };
      return false;
    }
    const previousFacing = this.facingDirection;
    const target = aim ? this.getToolLocation(aim, false) : this.getToolLocation(null, true);
    this.facingDirection = this.getGeneralDirectionTowards(target);
    const tileSize = location.tileSize ?? 64;
    const tx = Math.trunc(target.x / tileSize);
    const ty = Math.trunc(target.y / tileSize);
    const result = { aimedAt: { x: tx, y: ty }, sowed: [], refused: null };
    const dirt = location.getTerrainFeatureAt(tx, ty);
    if (!dirt || dirt.isHoeDirt !== true) {
      result.refused = 'Till the ground before sowing.';
    } else if (dirt.crop) {
      result.refused = 'Something is already growing there.';
    } else if (!dirt.plant(seedId)) {
      result.refused = `${location.getSeason()} is not the season for those seeds.`;
    } else {
      result.sowed.push({ x: tx, y: ty });
      this.consumeHeld(1); // the stack leaves the slot only once the crop is in the dirt
    }
    if (result.refused != null) this.facingDirection = previousFacing;
    this.toolActionResult = result;
    return false;
  }

  /**
   * Eating the held food — {@link applyFood} (Consumables.js L95-111) restores the bars and answers
   * what actually landed. A meal that lands nothing (both bars full and no speed boost to give) is
   * refused and consumes nothing; the Dusk Tonic at full stamina still lands its boost, so the
   * refusal test is "nothing at all landed", not "a bar is full".
   *
   * The boost rides the answer's `speedBoostMinutes` — the shell (game.js) owns the timer that
   * decays it against the clock and sets `addedSpeed`, so this module stays clock-free.
   *
   * @param {import('../../../js/objects/Item.js').Item} foodItem the held food stack (consumed on success)
   * @returns {boolean} always false — eating publishes `kind: 'food'`, no swing
   */
  eatHeld(foodItem) {
    const answer = applyFood(this, foodItem.qualifiedItemId);
    if (
      !answer.ok ||
      (answer.staminaGained === 0 && answer.healthGained === 0 && answer.speedBoostMinutes === 0)
    ) {
      this.toolActionResult = { kind: 'item', refused: 'You are already full.' };
      return false;
    }
    this.consumeHeld(1);
    this.toolActionResult = {
      kind: 'food',
      name: answer.name,
      staminaGained: answer.staminaGained,
      healthGained: answer.healthGained,
      speedBoostMinutes: answer.speedBoostMinutes,
    };
    return false;
  }

  /**
   * Pouring the held fuel — the lantern bag lives on the session (`session.state.night.lantern`),
   * not on the farmer, so this branch only answers the table's gain and publishes
   * `{ kind: 'fuel', name, fuelGain }`; the shell applies it capped at `LANTERN_MAX_FUEL` and
   * consumes the flask there — KeyO's full-tank refusal comes first there too, so a poured flask
   * is never wasted on a full lantern (game.js KeyO).
   *
   * @param {import('../../../js/objects/Item.js').Item} fuelItem the held fuel stack
   * @returns {boolean} always false — pouring publishes `kind: 'fuel'`, no swing
   */
  pourHeld(fuelItem) {
    this.toolActionResult = {
      kind: 'fuel',
      name: fuelItem.name,
      itemId: fuelItem.qualifiedItemId, // the shell consumes this stack after the pour lands
      fuelGain: fuelGain(fuelItem.qualifiedItemId),
    };
    return false;
  }

  /**
   * Removes `count` from the held slot — the ported `consumeStack` idiom (Item.js L175: the slot's
   * own clearer, `null` at exhaustion), the same form `InventoryOps.consumeStacks` uses stack by
   * stack. The held item is the slot `currentToolIndex` names, which is where `pressUseTool` read
   * it from, so a success-path consumption always eats what was just used.
   *
   * @param {number} [count=1]
   * @returns {import('../../../js/objects/Item.js').Item|null} the item as it was before the consume
   */
  consumeHeld(count = 1) {
    const held = this.items.items[this.currentToolIndex] ?? null;
    if (held == null) return null;
    this.items.items[this.currentToolIndex] = held.consumeStack(count);
    return held;
  }

  /**
   * `GameEngine` Updatable. All the movement work is `Farmer.update` — poll the keys into
   * `movementDirections`, run `MovePosition`'s impulse + walk passes, then re-derive the direction
   * flags and `FacingDirection` from the list. What is left here is the demo's own bookkeeping, plus
   * the walk cycle phase the placeholder art bobs on.
   *
   * Phase 4 Step 5 seam (input): the context's `input` is narrowed through the harness's
   * {@link createFarmerInput} before it reaches the ported farmer, which polls the three-method
   * `FarmerInput` view (Farmer.js) and never the engine's input surface itself.
   * @param {number} deltaTime Seconds.
   * @param {GameEngine|null} [context]
   */
  update(deltaTime, context = null) {
    // Rebuild only when the source changes identity: the engine hands this whole instance as the
    // context every frame, so the steady state passes the cached view straight through. The cache
    // holds exactly the one field `Farmer.update` reads — `input`, narrowed through the adapter —
    // so no engine state crosses the boundary, stale or otherwise.
    if (context && context.input !== this._inputSource) {
      this._inputSource = context.input;
      this._farmerContext = { input: createFarmerInput(context.input) };
    }
    super.update(deltaTime, context ? this._farmerContext : context);

    // The farmer's `running` flag is the source's (L693), written by `setRunning` off the Run key, so
    // the placeholder walk cycle speeds up with it instead of with a polled key.
    if (this.isMoving()) {
      this.walkPhase += deltaTime * (this.running ? 11 : 7);
    } else {
      this.walkPhase = 0;
    }

    if (this.swing > 0) this.swing = Math.max(0, this.swing - deltaTime);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - deltaTime * 2);
  }
  /** The tile the bounding box's bottom edge stands on. @returns {{ tx: number, ty: number }} */
  feetTile() {
    const feet = this.feetPoint();
    return { tx: Math.floor(feet.x / SIM_TILE), ty: Math.floor(feet.y / SIM_TILE) };
  }

  /**
   * Tile the player is facing, the default target when working by keyboard. One tile past
   * {@link Player#feetTile}, which is how the source frames it too: it offsets a whole tile in
   * the facing direction from `TilePoint` (`Character.cs` L1526). A probe of fixed pixel length
   * cannot work here — the box is 32 px tall inside a 64 px tile, so any constant is either too
   * short near the top of a tile or long enough to skip one.
   * @returns {{ tx: number, ty: number }}
   */
  facingTile() {
    const here = this.feetTile();
    const dir = FACING_VECTOR[this.facingDirection];
    return { tx: here.tx + dir.x, ty: here.ty + dir.y };
  }

  /** @returns {{ x: number, y: number }} sim px at the middle of the body (camera anchor). */
  center() {
    return this.standingPixel;
  }

}

export { FACING_VECTOR, FACING_NAME, Player };
