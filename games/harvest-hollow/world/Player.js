/**
 * Player.js — the demo's farmer: the one `Character`, extended from the ported `Farmer`.
 *
 * Every piece of spatial state comes from the ported base class; this file adds the hotbar, the
 * demo's farming-state bookkeeping, and the FarmerInput narrowing seam.
 *
 * @module world/Player
 */
import { Farmer } from '../../../js/characters/Farmer.js';
import { FACING } from '../../../js/characters/Character.js';
import { createFarmerInput } from './farmerInput.js';
import { makeHotbar } from './SeedTool.js';
import { SIM_TILE, SPAWN, TOOLS } from '../constants.js';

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
    /** The hotbar. `player.tool` names the slot; `currentTool` is what a swing runs. */
    this.hotbar = makeHotbar();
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
    this.reset();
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
    // The damage-luck window closes with the reset. The source never clears the flag on waking — the
    // timer simply decays inside `movePosition` (Farmer.cs L8516-8527) — but `R` is the demo's full
    // recovery, and a fresh start should not inherit a mid-flight invincibility timer.
    this.temporarilyInvincible = false;
    this.temporaryInvincibilityTimer = 0;
    // The can's tank is `WateringCan.waterLeft`, which belongs to the item rather than to the day. `R` is a
    // fresh start, so it is topped up here; sleeping does not do this, because a partially full can survives
    // the night in the shipped game unless it rains.
    this.hotbar.can.waterLeft = this.hotbar.can.waterCanMax;
    this.selectTool('hoe');
    this.walkPhase = 0;
    this.swing = 0; // the demo's own arc flourish; `toolSwing` above is the real clock
    this.flash = 0; // red "exhausted" flash on the HUD
    this.message = 'Hoe the grass, sow seeds, water them, then wait for morning.';
  }

  /**
   * Puts a slot in the hand. `Farmer.CurrentTool` (L1745-1758) is `itemsAndTools[currentToolIndex]`, and the
   * hotkey that does this there is `Game1.pressSwitchToolButton`; here the slot is named, because the demo's
   * hotbar has four fixed slots and no inventory to scroll.
   *
   * The can is refilled on the way out — `WateringCan.waterLeft` (L23) is the state the HUD's water bar
   * shows, and switching cans mid-day used to hand the demo a free top-up.
   *
   * @param {string} id one of {@link TOOL_ORDER}
   * @returns {import('../../../js/tools/Tool.js').Tool} the tool now in hand
   */
  selectTool(id) {
    const tool = this.hotbar[id] ?? this.hotbar.hoe;
    this.tool = TOOLS[this.hotbar[id] ? id : 'hoe'].id;
    this.currentTool = tool;
    return tool;
  }

  /** The watering can in the hotbar, whatever is in the hand — the HUD reads its tank off this. */
  get wateringCan() {
    return this.hotbar.can;
  }

  /**
   * `Game1.pressUseToolButton()` (Game1.cs L11564-11710) — the press half, from the four lines the demo
   * needs. Aiming comes first: `GetToolLocation(position)` decides the pixel, and the farmer then turns to
   * face it (L11699-11701) before `lastClick` is written (L11702). The order is not decoration:
   * `beginUsing` and everything after it read `FacingDirection`, so a farmer that had not turned yet would
   * swing at the old facing.
   *
   * `toolPower`/`toolHold` are zeroed here (L11572-11573) rather than at the end of a swing, which is why
   * `toolPower` is still readable after the fact — the arc UI uses it to keep the last charge on screen.
   *
   * @param {{ x: number, y: number }|null} [aim] world pixel the pointer is on, or `null` for a keyboard
   *   swing aimed by facing
   * @returns {boolean} true when a swing started
   */
  pressUseTool(aim = null) {
    if (!this.currentTool || this.usingTool) return false;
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
