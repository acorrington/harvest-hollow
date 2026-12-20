/**
 * Farmer — player input, velocity, facing (Phase 3) and the farmer's half of a tool swing (Phase 5B).
 *
 * Source of truth: `Source Code/StardewValley/Farmer.cs` (Stardew Valley 1.6.15, ILSpy-style
 * decompile) with the input-reading half in `Source Code/StardewValley/Game1.cs`. Line anchors
 * below point into `Farmer.cs` unless another file is named. This class is deliberately narrow:
 * it turns **directional input** into `movementDirections` / `xVelocity` / `yVelocity`, converts
 * the `speed` stat into a per-tick step (walk vs. run), and updates `FacingDirection`. Nothing else.
 *
 * ## What was extracted
 * | source member                          | lines         | ported as                          |
 * | -------------------------------------- | ------------- | ---------------------------------- |
 * | `const up/right/down/left/run/release` | L69-83        | {@link COMMAND}                    |
 * | `setMoving(byte command)`              | L6908-6960    | {@link Farmer#setMoving}           |
 * | `movementDirections`                   | L306          | {@link Farmer#movementDirections}  |
 * | `CanMove` / `running`                  | L1719 / L693  | `canMove` / `running` fields       |
 * | `setRunning(bool, bool)`               | L9106-9149    | {@link Farmer#setRunning}          |
 * | `getMovementSpeed()`                   | L8101-8128    | inherited, `isDiagonal()` overridden |
 * | `nextPosition` / `nextPositionHalf`    | L8186-8226    | same names (camelCase)             |
 * | `Halt()`                               | L8157-8178    | {@link Farmer#halt}                |
 * | `MovePosition(...)`                    | L8501-8599    | {@link Farmer#movePosition}        |
 * | `MovePositionImpl(...)`                | L8621-8687    | {@link Farmer#movePositionImpl}    |
 * | `moveRaft(...)`                        | L5659-5741    | {@link Farmer#moveRaft}            |
 * | `updateMovementAnimation(...)` (movement half) | L8734-8760 | {@link Farmer#updateMovementAnimation} |
 * | `Game1` keyboard → `setMoving` / `Halt` | Game1.cs L13053-13109 | {@link Farmer#pollInput}  |
 * | `Game1.checkForRunButton(...)`         | Game1.cs L13512-13542 | {@link Farmer#pollRunButton} |
 * | *Phase 5B, tool use:*                 |               |                                    |
 * | `stamina` / `maxStamina` / `exhausted` | L1242 / L599 / L532 | same fields              |
 * | the six skill levels                   | L581-596      | `farmingLevel` … `luckLevel`       |
 * | `BeginUsingTool` / `EndUsingTool`      | L6846-6885    | {@link Farmer#beginUsingTool} / {@link Farmer#endUsingTool} |
 * | `canMoveNow(Farmer)`                   | L6789-6797    | {@link Farmer#canMoveNow}          |
 * | `forceCanMove()`                       | L7128-7143    | {@link Farmer#forceCanMove}        |
 * | `useTool(Farmer)`                      | L6828-6844    | {@link Farmer#useTool}             |
 * | `toolPowerIncrease()`                  | L6962-7041    | {@link Farmer#toolPowerIncrease}   |
 * | `checkForExhaustion(float)`            | L6887-6906    | {@link Farmer#checkForExhaustion}  |
 * | `stopJittering()` / `jitter` / `jitterStrength` | L671, L680, L8180-8184 | {@link Farmer#stopJittering} |
 * | `doEmote(int)` / `isEmoting`           | L9091-9100    | {@link Farmer#doEmote}             |
 * | `Game1` charge accumulator             | Game1.cs L13011-13032 | {@link Farmer#tickToolCharge} |
 * | `Game1.toolAnimationDone(Farmer)`      | Game1.cs L11056-11127 | {@link Farmer#toolAnimationDone} |
 * | the swing frame tables                 | FarmerSprite.cs L1267-1274, L1435-1464 | {@link TOOL_SWINGS}, {@link Farmer#beginToolSwing}, {@link Farmer#tickToolSwing} |
 * | *crafting phase, recipe data:*         |               |                                    |
 * | `craftingRecipes` / `cookingRecipes` / `recipesCooked` | L221, L224, L755 | same fields, plain `Map`s (netcode unported) |
 * | `getItemCount(string)` / `getItemCountInList` | L3250-3267 | {@link Farmer#getItemCount} / {@link Farmer#getItemCountInList} |
 * | `knowsRecipe(string)`                  | L5615-5626    | {@link Farmer#knowsRecipe}         |
 * | `GetUnmodifiedSkillLevel(int)`         | L7177-7189    | {@link Farmer#getUnmodifiedSkillLevel} |
 * | `getSkillNameFromIndex` / `getSkillNumberFromName` (static) | L7191-7203, L7205-7217 | same names, static |
 * | *Phase 14, progression:*               |               |                                    |
 * | `experiencePoints` / `newLevels`       | L211 / L203   | same fields (plain array / `{x, y}` list) |
 * | `gainExperience(int, int)`             | L3027-3093    | {@link Farmer#gainExperience}     |
 * | `getEffectiveSkillLevel(int)`          | L3095-3107    | {@link Farmer#getEffectiveSkillLevel} |
 * | `checkForLevelGain` / `getBaseExperienceForLevel` (static) | L3109-3119, L3121-3137 | same names, static |
 * | `Money` (get/set) / `_money` / `totalMoneyEarned` | L1988-2014, L1962-1973, L1267-1304 | {@link Farmer#money}, `_money`, `totalMoneyEarned` |
 * | `addUnearnedMoney(int)`                | L2036-2039    | {@link Farmer#addUnearnedMoney}   |
 * | `toolBeingUpgraded` / `daysLeftForToolUpgrade` | L628-632 | same fields                       |
 * | `dayupdate(int)` (upgrade countdown half) | L3521-3538  | {@link Farmer#dayupdate}          |
 *
 * ## Deliberately NOT ported (phases 3-5B: skip inventory, networking, rendering)
 * `FarmerSprite` and every animation frame / `intervalModifier` line (L8587-8594, L8742's sprite side) —
 * with one exception: the swing frame *durations*, because they decide when `useTool` and `canMoveNow` fire,
 * and that is gameplay, not pixels. So they are ported as `TOOL_SWINGS` with no sprite sheet attached.
 * Horse mounting (L9112-9115, L8169-8173, L8756-8759), warps (L8624-8636), cutscenes and
 * `Game1.eventUp`'s cutscene branch (L8637), `temporaryPassableTiles` (L8579, L8595-8598), buffs
 * and `hasBuff("19")` (L8103-8105), `isEating` / `bathingClothes` / swimming, `armOffset` (L8166-8168),
 * `IsSitting`/`ShowSitting` (L8174-8177 — reduced to a `sitting` flag), the emote frame timing behind
 * `doEmote` (`currentEmoteFrame` / `emoteInterval`, L9097-9098) and the bubble it draws, the
 * `toolPitchAccumulator` charge audio behind `toolPowerIncrease` (L6969-6971, L7039-7040), `toolOverrideFunction`
 * (L6830-6833, how a scripted event aims a swing), `canStrafeForToolUse`'s tool-hold maths (L8601-8612 —
 * reduced to a flag), `behaviorOnMovement`'s footstep audio and tile debris (L8422-8447 — kept as an empty
 * hook), every `NetField*` and multiplayer path (L7584+ `IsLocalPlayer` block). The invincibility
 * timers (L8509-8527) and the damage surface (`takeDamage` / `checkDamage`, L7327-7479) joined the
 * port in Phase 13; `buffs` themselves stay unported — `attack` / `defense` are the port-side
 * stand-in fields the combat reads them through.
 *
 * ## Two opposite `yVelocity` conventions — kept separate on purpose
 * The decompile uses this field two different ways, and each reader matches its own writers:
 *  - **Knockback / sword lunge:** `MovePosition` integrates `position.Y -= yVelocity` (L8551), so
 *    positive is **up**. That is what `showSwordSwipe` assumes — it pushes `yVelocity = -0.5f`
 *    while facing down (L6655) and `+0.5f` while facing up (L6729).
 *  - **Raft:** `moveRaft` integrates `position.Y += yVelocity` (L5692), so positive is **down**,
 *    which is also what {@link Character#setTrajectory} and `Character.update` use.
 *
 * They never mix, because `MovePosition` returns into `moveRaft` before the impulse pass (L8532-8536).
 * This class preserves both, so {@link Farmer#movePosition} subtracts and {@link Farmer#moveRaft}
 * adds — matching the source rather than flattening the quirk into a silent sign bug.
 *
 * ## Coordinate space
 * Inherited from `Character.js`: lengths are fractions of `tileSize`, so pass `tileSize: 64` to
 * reproduce the decompile's native 4x numbers. Anything the source writes in its 64 px space
 * (`speed * ms / 64`, the raft's 64 px collision box) is multiplied by {@link Farmer#spaceScale}.
 *
 * ## Engine contract
 * Register the instance with `GameEngine.addSystem(farmer)` — the farmer is an Updatable only;
 * painting belongs to the shell (`SceneRenderer` walks the location's characters, porting Rule
 * 6). `update(deltaTime, context)` reads `context.input` — a {@link FarmerInput}, the three-method
 * input view the harness adapts for it (`src/games/harvest-hollow/world/farmerInput.js` owns the
 * adapter; per porting Rules 5 & 7 the farmer imports nothing from `engine/`), so the
 * `Keyboard.GetState()` polling
 * of `Game1.Update` becomes `input.isKeyDown('Up')`.
 * Do **not** call the inherited `Character.setMovingUp/Right/Down/Left`: those halts on release
 * (`Character.cs` L601-635), whereas the farmer's flags are derived from `movementDirections`.
 */

import { Character, FACING } from './Character.js';
import { Inventory } from '../objects/Inventory.js';
import { CraftingRecipe } from '../crafting/CraftingRecipe.js';
import { Debris } from '../debris/Debris.js';
import { createRandomFromSeeds } from '../random.js';

/**
 * The input view {@link Farmer} polls — the ported side of the harness's farmer-input contract
 * (`src/games/harvest-hollow/world/farmerInput.js` owns the adapter that produces it; per porting
 * Rules 5 & 7 the farmer names no engine class).
 *
 * Structurally, the three lookups `Game1` performs on the polled keyboard state: `isKeyDown` is
 * `Game1.isOneOfTheseKeysDown(Game1.oldKBState, Game1.options.moveUpButton)` and its siblings
 * (Game1.cs L13055-13073), `wasKeyReleased` is the `moveUpReleased` edge of the same pass
 * (L13074-13105), and `wasKeyPressed` is the run button's press edge (`Game1.checkForRunButton`,
 * L13512-13542). The source refreshes that state once per tick — `InputState.UpdateStates()`
 * (InputState.cs L25-37) re-reads `Keyboard.GetState()` every frame — which is why the edges
 * answer for a single tick only. {@link Farmer#moveRaft} (Farmer.cs L5659-5741) is the one
 * movement path that polls the view itself instead of reading `movementDirections`.
 *
 * Every lookup is feature-tested at the call site, so a partial view (a headless context without
 * edges, say) polls safe: a missing method answers `false`, exactly as the source's unbound button
 * does.
 *
 * @typedef {object} FarmerInput
 * @property {(action: string) => boolean} [isKeyDown] - held this tick (`'Up'`/`'Right'`/`'Down'`/`'Left'`).
 * @property {(action: string) => boolean} [wasKeyPressed] - pressed edge this tick (`'Run'`).
 * @property {(action: string) => boolean} [wasKeyReleased] - released edge this tick.
 */

/**
 * The `setMoving` byte protocol — `Farmer.cs` L69-83 verbatim.
 *
 * The release commands are `release | direction_bit` (`32|1 = 33`, `32|2 = 34`, `32|4 = 36`,
 * `32|8 = 40`), which is why stopping the run toggle is `48` (`run | release`, L6951). `halt` is
 * tested as `(command & 0x40) == 64` (L6955), so `64` and `65` both halt.
 */
export const COMMAND = Object.freeze({
  /** L69: the divisor in `MovePositionImpl`'s corner slide (`speed * ms / 64`, L8663). */
  MILLISECONDS_PER_SPEED_UNIT: 64,
  /** L71 */ HALT: 64,
  /** L73 */ UP: 1,
  /** L75 */ RIGHT: 2,
  /** L77 */ DOWN: 4,
  /** L79 */ LEFT: 8,
  /** L81 */ RUN: 16,
  /** L83 */ RELEASE: 32,
  /** `release | up` — the literal `33` at L6936. */ RELEASE_UP: 33,
  /** `release | right` — the literal `34` at L6939. */ RELEASE_RIGHT: 34,
  /** `release | down` — the literal `36` at L6942. */ RELEASE_DOWN: 36,
  /** `release | left` — the literal `40` at L6945. */ RELEASE_LEFT: 40,
  /** `run | release` — the literal `48` at L6951. */ RUN_RELEASE: 48,
});

/** Which direction each press command pushes into `movementDirections` (L6912-6935). */
const PRESS_TO_DIRECTION = Object.freeze({
  [COMMAND.UP]: FACING.UP,
  [COMMAND.RIGHT]: FACING.RIGHT,
  [COMMAND.DOWN]: FACING.DOWN,
  [COMMAND.LEFT]: FACING.LEFT,
});

/** Which direction each release command drops (L6936-6947). */
const RELEASE_TO_DIRECTION = Object.freeze({
  [COMMAND.RELEASE_UP]: FACING.UP,
  [COMMAND.RELEASE_RIGHT]: FACING.RIGHT,
  [COMMAND.RELEASE_DOWN]: FACING.DOWN,
  [COMMAND.RELEASE_LEFT]: FACING.LEFT,
});

/** A direction can never sit next to its opposite in `movementDirections` (L6913-6934). */
const OPPOSITE_OF = Object.freeze({
  [FACING.UP]: FACING.DOWN,
  [FACING.DOWN]: FACING.UP,
  [FACING.RIGHT]: FACING.LEFT,
  [FACING.LEFT]: FACING.RIGHT,
});

/** `setRunning` writes `speed = 5` when running (L9130) and `speed = 2` when walking (L9134). */
export const RUN_SPEED = 5;
/** Walking stat — also the exhausted value (L9118). */
export const WALK_SPEED = 2;

/** One source tick: the decompile adds velocities once per 60 Hz frame. */
const MS_PER_SOURCE_FRAME = 1000 / 60;

/** `xVelocity -= xVelocity / 16f` (L8552, L8565): the impulse decays by a 16th per frame. */
const DAMPING_DIVISOR = 16;
/** `if (Math.Abs(xVelocity) <= 0.05f) xVelocity = 0f` (L8554-8561): stops the eternal asymptote. */
const VELOCITY_DEAD_ZONE = 0.05;
/** `moveRaft`'s per-frame acceleration (L5661) and its cap (L5664/L5669). */
const RAFT_INERTIA = 0.2;
const RAFT_SPEED_LIMIT = 3;
/** The source's own tile length: its `Position` and boxes live in 64 px space. */
const SOURCE_TILE = 64;

/**
 * `Game1.toolHoldPerPowerupLevel` (Game1.cs L345): the milliseconds of held use key one charge notch
 * costs, multiplied by the tool's animation-speed modifier at L13021.
 */
export const TOOL_HOLD_PER_POWER_LEVEL = 600;

/**
 * `Farmer.toolPowerIncrease`'s jitter table (L6987, L6995, L7003, L7007, and the case-5 line the
 * decompile folds in just above): charge 1 shakes 0.25 px, charge 5 shakes 3 px. Indexed by
 * `toolPower`, so slot 0 is the idle value.
 */
export const JITTER_STRENGTH_BY_POWER = Object.freeze([0, 0.25, 0.5, 1, 2, 3]);

/** `Farmer.checkForExhaustion`'s `doEmote(36)` (L6896): the collapsed-and-exhausted emote. */
export const EMOTE_EXHAUSTED = 36;
/** `WateringCan.DoFunction`'s `who.doEmote(4)` (WateringCan.cs L224): the empty-can shrug. */
export const EMOTE_SHRUG = 4;

/**
 * `Color.Red` (XNA: 255, 0, 0) — the colour of the damage number {@link Farmer#takeDamage} spawns over
 * the farmer when a hit lands (Farmer.cs L7434). The `{ r, g, b }` port colour
 * (the MineShaft.js L295-297 precedent).
 */
const COLOR_RED = Object.freeze({ r: 255, g: 0, b: 0 });

/**
 * The two swing animations a tool can start, as `FarmerSprite`'s frame tables in milliseconds. These are not
 * decoration: `Farmer.useTool` and `Farmer.canMoveNow` are attached to specific frames of them, so a table is
 * this port's definition of when a swing hits the ground and when the farmer may walk again.
 *
 * **`hoe`** is animation 160 (`FarmerSprite.cs` L1267-1274, facing down), mirrored by 168 right (L1297-1304),
 * 176 up (L1327-1334) and 184 left (L1357-1364): wind-up 150, swipe 40, **hit** 40, hold 170, recover 75 — the
 * tool lands 190 ms after the animation starts, and the farmer is free at 475. Two terms are read per build:
 * the hold frame is `(170 + toolPower * 30) * toolSpeedModifier` (L1272), so a charge costs follow-through, and
 * every frame carries the tool's `AnimationSpeedModifier`.
 *
 * **`pour`** is animation 164 (L1451-1457, facing down), with 172 / 180 / 188 the same four frames turned
 * (L1443-1449, L1435-1441, L1459-1464), and it is the watering can's swing — `Tool.endUsing` L576-596 picks it
 * for a can and L605-621 picks the other for everything else. Its timings are literals with no tool and no
 * charge term anywhere in them, so a copper can pours exactly as slowly as an iridium one. Its first frame is
 * `0` ms — a setup frame — and `Farmer.useTool` hangs off the **end** of the 100 ms frame rather than the start,
 * so the water lands at 175 ms and the farmer is free at 675: 200 ms of pouring, then half a second of standing
 * there holding the can out.
 *
 * The `60f` / `125f` / `250f` intervals and `8` / `3` / `2` frame counts that `Tool.beginUsing` and
 * `Tool.endUsing` hand to `animateOnce` are **discarded**: `setCurrentFrame` (L551) passes the index to
 * `getAnimationFromIndex`, and the case builder ignores both arguments and writes its own durations. Which makes
 * the exhausted-swing factor in `Tool.endUsing` L571 (`addedAnimationMultiplayer`, doubling the interval
 * argument) unreachable code; the live one is `animateOnce` L690-696, which doubles every frame it just built
 * when `Stamina <= 0 && usingTool`. Both are in the shipped source; only one of them is the game.
 */
export const TOOL_SWINGS = Object.freeze({
  hoe: Object.freeze({
    frames: Object.freeze([150, 40, 40, 170, 75]),
    useFrame: 2,
    useAtFrameEnd: false,
    powerFrame: 3,
    scalesWithTool: true,
  }),
  pour: Object.freeze({
    frames: Object.freeze([0, 75, 100, 500]),
    useFrame: 2,
    useAtFrameEnd: true,
    powerFrame: -1,
    scalesWithTool: false,
  }),
});

/** The `* 30` in FarmerSprite.cs L1272: milliseconds of extra follow-through per charge notch. */
const SWING_MS_PER_POWER = 30;

/** `Rectangle.Union` (L8547). */
function unionRect(a, b) {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Shift one box, the way `collidingBox.X += (int)Math.Ceiling(xVelocity)` mutates it (L5683). */
function offsetRect(box, dx, dy) {
  return { x: box.x + dx, y: box.y + dy, width: box.width, height: box.height };
}

/**
 * The player character: `Farmer.cs L40` (`public class Farmer : Character`), owner of the
 * inventory, tools, and stamina this phase ports.
 */
export class Farmer extends Character {
  /**
   * @param {object} [options] - every `Character` option is forwarded; these are the farmer's own.
   * @param {number} [options.speed=2] - the starting stat. The source walks at 2 and runs at 5,
   *   and {@link Farmer#setRunning} owns the value from the first run-key press onward.
   * @param {boolean} [options.running=false] - the `running` field (L693).
   * @param {boolean} [options.canMove=true] - `CanMove` (L1719): gates raft input (L5662-5680) and
   *   the walk pass (L8577).
   * @param {boolean} [options.autoRun=false] - `Game1.options.autoRun`: when true, releasing the run
   *   key keeps running (Game1.cs L13535).
   * @param {number} [options.stamina=270] - the only part of `Farmer.stamina` this phase reads:
   *   `setRunning` refuses to run at or below zero (L9116-9124).
   * @param {(box: {x: number, y: number, width: number, height: number}, farmer: Farmer) => boolean} [options.collides=null]
   *   - the stand-in for `currentLocation.isCollidingPosition`. `null` means "no location yet",
   *   which the source also tolerates (L8586's `currentLocation != null` guards).
   * @param {boolean} [options.isRafting=false] - routes `movePosition` into `moveRaft` (L8532-8536).
   * @param {boolean} [options.ignoreCollisions=false] - the source's `ignoreCollisions`, applied to
   *   the walk step only (L8638).
   * @param {boolean} [options.usingTool=false] - `UsingTool`, read by the input gates (Game1.cs
   *   L13053, L13106) and by `setRunning`'s strafe branch (L9137-9148).
   * @param {boolean} [options.pauseForSingleAnimation=false] - `FarmerSprite.PauseForSingleAnimation`
   *   (L8159): while set, `halt()` leaves velocity alone.
   * @param {boolean} [options.sitting=false] - reduced `IsSitting()` (L8503-8506).
   * @param {boolean} [options.canOnlyWalk=false] - `canOnlyWalk`: `setRunning` returns early (L9108).
   * @param {boolean} [options.canStrafeForToolUse=false] - reduced `canStrafeForToolUse()` (L8601-8612).
   * @param {boolean} [options.menuUp=false] - `Game1.activeClickableMenu != null` (L8528, Game1.cs L13106).
   * @param {boolean} [options.eventUp=false] - `Game1.eventUp` (L8577) without the cutscene logic.
   * @param {boolean} [options.eventPlayerControlSequence=false] - the one `CurrentEvent` sub-condition
   *   the movement gates read.
   * @param {number} [options.pauseTimeMs=0] - `Game1.pauseTime`: while positive, input is ignored
   *   (Game1.cs L13053) — this is the engine's `freezeControls` window.
   * @param {object|null} [options.locationRequest=null] - `Game1.locationRequest`: a warp in flight
   *   also blocks input (Game1.cs L13053).
   * @param {object|null} [options.controller=null] - the touch/gamepad input object that lets the
   *   walk pass run even when `CanMove` is false (L8577).
   * @param {object|null} [options.game1Random=null] - `Game1.random` (Game1.cs L2237), the global RNG
   *   {@link Farmer#takeDamage} and {@link Farmer#checkDamage} draw their damage jitter from
   *   (L7350, L7474). Defaults to a seeded stand-in (`createRandomFromSeeds(0)`, the MineShaft.js
   *   L347 precedent) so a demo run is reproducible; the host may inject its own.
   * @param {SpriteStub|null} [options.sprite] - forwarded to `Character`.
   * @param {string} [options.id='Farmer']
   */
  constructor(options = {}) {
    const {
      speed = WALK_SPEED,
      running = false,
      canMove = true,
      autoRun = false,
      stamina = 270,
      collides = null,
      isRafting = false,
      ignoreCollisions = false,
      usingTool = false,
      pauseForSingleAnimation = false,
      sitting = false,
      canOnlyWalk = false,
      canStrafeForToolUse = false,
      menuUp = false,
      eventUp = false,
      eventPlayerControlSequence = false,
      pauseTimeMs = 0,
      locationRequest = null,
      controller = null,
      game1Random = null,
      id = 'Farmer',
      ...rest
    } = options;

    super({ ...rest, speed, id });

    /**
     * `public List<int> movementDirections` (L306): the held directions, most recent first, at most
     * two, never two opposites. {@link Farmer#setMoving} is the only thing that should touch it.
     * @type {number[]}
     */
    this.movementDirections = [];

    /** `public bool running` (L693). Drives nothing by itself — `setRunning` wrote `speed` for it. */
    this.running = Boolean(running);
    /** `CanMove` (L1719), a plain field instead of a `NetBool` property. */
    this.canMove = Boolean(canMove);
    /** Stands in for `Game1.options.autoRun` (Game1.cs L13530-13536). */
    this.autoRun = Boolean(autoRun);
    /** Reduced `stamina`: only the `<= 0` test in `setRunning` (L9116) is ported. */
    this.stamina = stamina;
    /**
     * `Farmer.maxStamina` (L599), a `NetInt(270)`: the starting farmer's whole energy bar. The HUD reads
     * this rather than a demo constant, and `Game1.newDayAfterFade` refills to it — L2070's
     * `stamina = maxStamina.Value` is the same line from the farmer's side.
     * @type {number}
     */
    this.maxStamina = options.maxStamina ?? 270;

    /**
     * M4 seam (Q-152): set the moment a hit floors {@link Farmer#health} at 0 — the 0-HP half of the
     * Cozy Fail State trigger. Chunk 5's `resolveCozyFail` reads and clears it (the 2:00 AM pass-out
     * is the other half, raised from the shell's sleep path); nothing here resolves the fail, so the
     * flag is the only state this milestone adds.
     * @type {boolean}
     */
    this.isDowned = false;

    /** The `currentLocation.isCollidingPosition` delegate, set once at world creation. */
    this.collides = collides;
    /** `isRafting` (L8532). */
    this.isRafting = Boolean(isRafting);
    /** `ignoreCollisions` (L8638). */
    this.ignoreCollisions = Boolean(ignoreCollisions);

    // ---- gates that stand in for the systems this phase skips --------------------------------
    /** `UsingTool`. */
    this.usingTool = Boolean(usingTool);
    /** `FarmerSprite.PauseForSingleAnimation` (L8159). */
    this.pauseForSingleAnimation = Boolean(pauseForSingleAnimation);
    /** Reduced `IsSitting()` (L8503). */
    this.sitting = Boolean(sitting);
    /** `canOnlyWalk` (L9108). */
    this.canOnlyWalk = Boolean(canOnlyWalk);
    /** Reduced `canStrafeForToolUse()` (L8601-8612). */
    this.canStrafeForToolUseFlag = Boolean(canStrafeForToolUse);
    /** `Game1.activeClickableMenu != null`. */
    this.menuUp = Boolean(menuUp);
    /** `Game1.eventUp`. */
    this.eventUp = Boolean(eventUp);
    /** `Game1.CurrentEvent.playerControlSequence`. */
    this.eventPlayerControlSequence = Boolean(eventPlayerControlSequence);
    /** `Game1.pauseTime`, in ms. Positive means `freezeControls` is holding the player. */
    this.pauseTimeMs = pauseTimeMs;
    /**
     * `Farmer.forceTimePass` (L708): "keep the clock running even though something has the player". Nothing
     * in this project reads it yet — there is no day clock owned by a location — but `canMoveNow`'s recovery
     * sibling {@link Farmer#forceCanMove} clears it (L7130), so the field is declared here rather than sprung
     * into existence by a method that is supposed to be resetting state.
     */
    this.forceTimePass = false;
    /** `Game1.locationRequest`. */
    this.locationRequest = locationRequest;
    /** The on-screen controller's input object (L8577). */
    this.controller = controller ?? null;

    // `Character` grew these for its own formula; the farmer owns them now.
    /** `Farmer.addedSpeed` (L8101) — boots, Spurs, and friends will add here later. */
    this.addedSpeed = 0;
    /** `Farmer.temporarySpeedBuff` (L8101), zeroed every walk pass (L8581). */
    this.temporarySpeedBuff = 0;

    // ---- tool use (Phase 5B): `Farmer`'s side of a swing ---------------------------------------
    /**
     * `Character.currentLocation` (L500, assigned by `setNewLocation` at L1498): the scene this farmer is
     * standing in. A swing needs it for every question it asks — what is on the tile, is it diggable, can
     * the can drink here — and `GameLocation.addCharacter` assigns it on the way in (L518 here), which is
     * the same write L1498 does. `null` until then, which is also a state the source tolerates (L813).
     * @type {import('../locations/GameLocation.js').GameLocation|null}
     */
    this.currentLocation = options.currentLocation ?? null;
    /**
     * `Farmer.currentTool` (L1745-1758) — really `itemsAndTools[currentToolIndex] as Tool`, i.e. "whatever
     * is in the hotbar slot". There is no inventory in Harvest Hollow yet, so the hotbar is an array the
     * host owns and this is the slot's contents, read and written directly. `null` is the source's own
     * "nothing equipped", which every gate already handles (L6857, L11059-11061).
     * @type {import('../tools/Tool.js').Tool|null}
     */
    this.currentTool = options.currentTool ?? null;

    // ---- inventory (Phase 7): the held-item surface `Farmer` gains for shipping ----------------
    /**
     * `Farmer.maxItems` (L601-602, a `NetInt(12)`): the inventory's slot count. `freeSpotsInInventory`
     * (L4799-4807) and the empty-slot search in `addItemToInventory` (L4324) both read it.
     *
     * The source's default is 12; a host may widen it through `options.maxItems`. Harvest Hollow does
     * exactly that (its `Player` passes 26: an 8-slot hotbar in slots 0-7 plus an 18-slot backpack in
     * 8-25), so the slot count is a constructor seam rather than a hard-coded 12 — the ported default
     * stays the source's own, and the suites that build a bare `Farmer` still see 12.
     * @type {number}
     */
    this.maxItems = options.maxItems ?? 12;
    /**
     * `Farmer.Items` (L1646-1647, `netItems.Value`): the slot list, nulls included — the same
     * `Inventory` the chest owns. This is the source's unified items-and-tools list (`itemsAndTools`):
     * the tools a swing runs live in the low slots alongside carried items, exactly as the source's
     * `OverwriteWith(initialTools)` puts them. Harvest Hollow's `Player` stocks the starter tools into
     * slots 0-5 and leaves 6-25 for carried goods (the 8-slot hotbar is a view over 0-7).
     * @type {Inventory}
     */
    this.items = options.items ?? new Inventory();
    // `Farmer` ctor (L2071-2075): after `OverwriteWith(initialTools)` the source pads the list with
    // nulls up to `maxItems`. Without this the empty-slot search in `addItemToInventory` (L4324:
    // `i < Items.Count`) can never run on a fresh farmer, and every harvest grant would silently fail.
    // A bare `Farmer` starts with no tools, so `items` is padded to `maxItems` null slots — the same
    // end state the source ctor produces (12 by default; a host such as Harvest Hollow's `Player`
    // widens it to 26 through `options.maxItems`).
    for (let i = this.items.count; i < this.maxItems; i++) {
      this.items.add(null); // L2072-2075
    }
    /**
     * `Farmer.BaseMagneticRadius` (L647, `128`) — the floor of the pickup radius every farmer gets.
     * `Farmer.MagneticRadius` (L1650: `Math.Max(BaseMagneticRadius + buffs.MagneticRadius, 0)`) reads
     * the buff list; buffs are unported, so the port keeps the base and answers {@link
     * Farmer#getMagneticRadius} with it — the same value a fresh farmer has in the source.
     * @type {number}
     */
    this.baseMagneticRadius = 128;
    /**
     * `Farmer.currentToolIndex` (L551-552, a `NetInt(0)`): which slot `Items` the active item reads
     * from. The source's setter (L1807-1823) calls `actionWhenStopBeingHeld` on the outgoing item —
     * an `Item` surface this port does not carry — so the field is plain here and the hotbar swap
     * stays host-owned.
     * @type {number}
     */
    this.currentToolIndex = 0;
    /** `Farmer.temporaryItem` (L554-555): an item held above the head that `ActiveItem` prefers. */
    this.temporaryItem = null;
    /** `Farmer._itemStowed` (L563): stowed means "nothing in hand", answered by the `ActiveItem` getter. */
    this._itemStowed = false;
    /**
     * `Farmer.difficultyModifier` (L668, `1f`): the pricing modifier `Object.sellToStorePrice` and
     * `Object.salePrice` apply (Object.cs L7221, L7280), read here through the host's stand-in.
     * @type {number}
     */
    this.difficultyModifier = 1;
    /**
     * `Farmer.toolPower` (L433): how far the current hold has charged. `Game1.pressUseToolButton` zeroes it
     * with every fresh press (Game1.cs L11572-11573), so it is 0 at the start of each hold, and
     * {@link Farmer#tickToolCharge} only raises it past 0 on a tool with an upgrade.
     */
    this.toolPower = 0;
    /**
     * `Farmer.toolHold` (L436): milliseconds left before the next charge notch. Armed, then counted down —
     * see {@link Farmer#tickToolCharge}.
     */
    this.toolHold = 0;
    /**
     * `Farmer.toolHoldStartTime` (L1149): the value `toolHold` was armed with, kept so the arc UI can draw a
     * progress ring as a fraction instead of knowing the 600 ms constant.
     */
    this.toolHoldStartTime = 0;
    /**
     * `Farmer.canReleaseTool` (L1520-1530 over `netCanReleaseTool`, L728 — which starts **false**, so a
     * farmer who has never pressed the use key cannot end a swing that was never begun). True means "the
     * release of the use key may end this swing". `Tool.endUsing` clears it when a charged swing fires,
     * which is what stops a full-power swing from being followed by a free single-tile one when the key
     * comes up.
     */
    this.canReleaseTool = false;
    /** `Farmer.jitterStrength` (L680): how hard the sprite shakes, set per charge notch. */
    this.jitterStrength = 0;
    /** `Farmer.jitter` (L671), the offset itself. Animation, but kept as a vector so
     * {@link Farmer#stopJittering} can zero both halves the way L8183 does.
     * @type {{ x: number, y: number }}
     */
    this.jitter = { x: 0, y: 0 };
    /**
     * `Character.lastClick` (Character.cs L183): the pixel the player aimed at, or `Vector2.Zero` when no
     * aim is pending. `beginUsingTool` passes it to `Tool.beginUsing`, and {@link Character#getToolLocation}
     * reads it when the swing has to aim itself.
     */
    this.lastClick = { x: 0, y: 0 };
    /** `Farmer.exhausted` (L532), set the first time stamina hits zero and one-way for the day
     * (L6902-6905). Reset by `Game1.newDayAfterFade` alongside stamina.
     */
    this.exhausted = false;
    /** `Farmer.farmingLevel` (L581): the skill the hoe and the can shave a tenth per level off their cost. */
    this.farmingLevel = options.farmingLevel ?? 0;
    /** `Farmer.miningLevel` (L584), declared so `gainExperience` has somewhere to write later. */
    this.miningLevel = 0;
    /** `Farmer.combatLevel` (L587). */
    this.combatLevel = 0;
    /** `Farmer.foragingLevel` (L590). */
    this.foragingLevel = 0;
    /** `Farmer.fishingLevel` (L593). */
    this.fishingLevel = 0;
    /** `Farmer.luckLevel` (L596). */
    this.luckLevel = 0;

    // ---- progression: XP, money, tool upgrades (Phase 14) ------------------------------------------
    /**
     * `Farmer.experiencePoints` (L211, `NetArray<int, NetInt>(6)`): raw XP per skill index —
     * 0 farming, 1 fishing, 2 foraging, 3 mining, 4 combat, 5 luck (the switch order in
     * {@link Farmer#gainExperience}, L3053-3079). The `NetArray` is a plain array of six zeros.
     * @type {number[]}
     */
    this.experiencePoints = [0, 0, 0, 0, 0, 0];
    /**
     * `Farmer.newLevels` (L203, `NetList<Point, NetPoint>`): level-up points awaiting acknowledgement.
     * Each entry is a `Point` (skill index, level) — `Point` is unported, so entries are plain
     * `{ x, y }` objects keeping the C# field names (`newLevels[i].X` reads as `.x`, L3104).
     * @type {Array<{x: number, y: number}>}
     */
    this.newLevels = [];
    /**
     * `Farmer._money` (L1962-1973): the money storage. The source routes it through
     * `teamRoot.Value.GetMoney(this)` (L1967); the team/wallet system is unported, so the field is
     * the wallet itself and the public {@link Farmer#money} accessor carries the L1988-2014 logic.
     * @type {number}
     */
    this._money = 0;
    /**
     * `Farmer.totalMoneyEarned` (L1267-1304): lifetime earnings, raised by the {@link Farmer#money}
     * setter (L2006). The source keeps it team-side with achievement gates (L1275-1299); those gates
     * are unported, so this is the plain counter the setter writes. @type {number}
     */
    this.totalMoneyEarned = 0;
    /**
     * `Farmer.toolBeingUpgraded` (L628-629, `NetRef<Tool>`): the tool in the blacksmith's queue,
     * `null` while no upgrade is pending. @type {object|null}
     */
    this.toolBeingUpgraded = null;
    /**
     * `Farmer.daysLeftForToolUpgrade` (L631-632, `NetInt`): days until the queued tool is returned,
     * decremented by {@link Farmer#dayupdate} (L3535-3538). @type {number}
     */
    this.daysLeftForToolUpgrade = 0;

    /** `Farmer.health` (L662): `public int health = 100` — the hit points the shaft fall spends
      * (`MineShaft.enterMineShaft` L3037: `Math.Max(1, health - levelsDown * 3)`) and {@link Farmer#takeDamage}
      * spends (L7395). Regeneration and food are unported; the field is what those methods read and
      * write. @type {number} */
    this.health = 100;
    /** `Farmer.maxHealth` (L664): `public int maxHealth = 100`, raised by food and skills in the source;
      * the base value only. @type {number} */
    this.maxHealth = 100;

    // ---- the damage surface (Phase 13) ---------------------------------------------------------
    /**
     * `Farmer.Attack` (L1845: `public int Attack => buffs.Attack`) — the port-side stand-in for the
     * unported `buffs` (L331, `BuffManager`). `MeleeWeapon.doDamage` would scale its min/max damage by
     * `who.buffs.AttackMultiplier` (MeleeWeapon.cs L1377, skipped there); this field is what a host
     * would raise to model buffs. Default 0 — the `BuffManager` default.
     * @type {number}
     */
    this.attack = 0;
    /** `buffs.Defense`, read by {@link Farmer#takeDamage} (L7351: `int defense = buffs.Defense`).
     * Same stand-in as {@link Farmer#attack}; default 0. @type {number} */
    this.defense = 0;
    /** `Farmer.temporarilyInvincible` (L723): set by {@link Farmer#takeDamage} (L7429), cleared by the
     * ms-decay in {@link Farmer#movePosition} (L8509-8520) or by the event arm (L8523-8527). Gates
     * {@link Farmer#canBeDamaged} (L7320). @type {boolean} */
    this.temporarilyInvincible = false;
    /** `Farmer.flashDuringThisTemporaryInvincibility` (L726, default **true**): the render-side flash
     * toggle read at L6320 (unported animation); {@link Farmer#takeDamage} re-arms it (L7430) and the
     * field is carried so the shell can flash the sprite. @type {boolean} */
    this.flashDuringThisTemporaryInvincibility = true;
    /** `Farmer.temporaryInvincibilityTimer` (L649): ms accumulated against
     * {@link Farmer#currentTemporaryInvincibilityDuration}; zeroed on every hit (L7431). @type {number} */
    this.temporaryInvincibilityTimer = 0;
    /** `Farmer.currentTemporaryInvincibilityDuration` (L651, default 1200): L7432 adds
     * `GetEffectsOfRingMultiplier("861") * 400` — rings unported, so the port writes the plain 1200;
     * the negative-timer reset (L8511-8514) restores the same value. @type {number} */
    this.currentTemporaryInvincibilityDuration = 1200;
    /**
     * `Farmer.hidden` (L746, `NetBool`): the hide-from-monsters flag `Monster.findPlayer` reads
     * (Monster.cs L309: `!f.hidden`). Single-player and unported netcode, so nothing sets it here —
     * the field exists so the monster's gate reads an honest field. @type {boolean}
     */
    this.hidden = false;
    /**
     * `Game1.random` (Game1.cs L2237): the global RNG {@link Farmer#takeDamage} (L7350) and
     * {@link Farmer#checkDamage} (L7474) draw their damage jitter from. Injected via the constructor
     * option; the seeded default keeps demo runs reproducible (the MineShaft.js L347 precedent).
     * @type {object}
     */
    this.game1Random = game1Random ?? createRandomFromSeeds(0);

    /**
     * The three per-farmer recipe dictionaries: `Farmer.craftingRecipes` (L224) and
     * `Farmer.cookingRecipes` (L221) count crafts/cooks per recipe key, and
     * `Farmer.recipesCooked` (L755) counts cooked dishes per menu-view index. The source's
     * `NetStringDictionary<int, NetInt>` is a plain `Map<string, number>` here — the netcode
     * sync is unported, and the counters are what {@link Farmer#knowsRecipe},
     * `CraftingRecipe`'s constructor seed (CraftingRecipe.cs L136-139) and
     * `getCraftCountText` (L499, L504) read.
     * @type {Map<string, number>}
     */
    this.craftingRecipes = new Map();
    /** @type {Map<string, number>} */
    this.cookingRecipes = new Map();
    /** @type {Map<string, number>} */
    this.recipesCooked = new Map();
    /**
     * `Farmer.isEmoting` (L9095) and `currentEmote` (L9096), reduced: the emote's frame timing is
     * animation, so these two fields are the whole rule — "one emote at a time".
     */
    this.isEmoting = false;
    /** @type {number} */
    this.currentEmote = -1;

    /**
     * The swing currently in flight, standing in for `FarmerSprite.currentAnimation` +
     * `currentAnimationIndex` + `timer` (FarmerSprite.cs L241-246, L257) while a tool animation runs. It is
     * the *clock* those three fields are: `useTool` fires partway through and `canMoveNow` at the end, so
     * the farmer needs to know where in the animation it is even without a sprite sheet to draw. `null`
     * when nothing is swinging.
     * @type {{ frames: number[], elapsed: number, fireAt: number, total: number, fired: boolean }|null}
     */
    this.toolSwing = null;

    /**
     * The last tool `doFunction` answer. The source's `DoFunction` is `void` and paints its own debris,
     * particles and sounds from inside; this port returns a summary so the host can paint it, and both
     * entry points that run a swing ({@link Farmer#useTool} and {@link Farmer#toolAnimationDone}) publish it
     * here, because a swing fired from an animation frame has no caller left to hand it to. Read it after
     * {@link Farmer#tickToolSwing} reports `fired`, or after a press for an `instantUse` tool.
     * @type {Object|null}
     */
    this.toolActionResult = null;

    /**
     * `FarmerSprite.currentAnimationIndex`, kept only because the (unported) sword lunge reads it
     * before writing velocity. It is inert here.
     */
    this.currentAnimationIndex = -1;

    // Single-player: `IsLocalPlayer` (L7584, L8734) is always true for the farmer we control, and the
    // remote-player branches (L7584+, L8763+) are the multiplayer code this phase skips.
    /** @type {boolean} */
    this.isLocalPlayer = true;
    /** Reduced `bathingClothes` (L9108) and `isEating` (L9125), kept as flags for the gates above. */
    this.bathingClothes = false;
    this.isEating = false;
    /**
     * The {@link FarmerInput} view handed to {@link Farmer#update}, so `moveRaft` — the one reader
     * that polls keys itself — can reach it without threading another parameter through every
     * caller. The host adapts whatever input source it has to this shape; nothing here imports it.
     * @type {FarmerInput|null}
     */
    this.input = null;

    /**
     * The tick's elapsed milliseconds, refreshed by {@link Farmer#movePosition}. `nextPosition` and
     * `nextPositionHalf` have no time parameter in the source because both read
     * `Game1.currentGameTime.ElapsedGameTime` — the same value `MovePosition` measured the step with
     * (L8580 vs L8192). Threading this field keeps the probe and the step in agreement when a frame
     * runs long, which a fixed 60 Hz default would not.
     * @type {number}
     */
    this.tickMs = MS_PER_SOURCE_FRAME;
  }

  // ------------------------------------------------------- inventory / held items (Phase 7)

  /**
   * `Farmer.ActiveItem` getter (L1652-1670): the item in hand. Preference order — `TemporaryItem`
   * first (L1657-1660), then "stowed" answers `null` (L1661-1664), then the slot at
   * `currentToolIndex` if it is in range and non-null (L1665-1668).
   * @returns {object|null}
   */
  get activeItem() {
    if (this.temporaryItem != null) {
      return this.temporaryItem; // L1657-1660
    }
    if (this._itemStowed) {
      return null; // L1661-1664
    }
    if (this.currentToolIndex < this.items.count && this.items.items[this.currentToolIndex] != null) {
      return this.items.items[this.currentToolIndex]; // L1665-1668
    }
    return null; // L1669
  }

  /**
   * `Farmer.ActiveItem` setter (L1671-1682): unstows first (L1673), then `null` removes the active
   * item (L1674-1677) and anything else is added at `CurrentToolIndex` (L1680). This is the write
   * the shipping bin's click uses (ShippingBin.cs L188).
   * @param {object|null} value
   */
  set activeItem(value) {
    this._itemStowed = false; // L1673: netItemStowed.Set(false)
    if (value == null) {
      this.removeItemFromInventory(this.activeItem); // L1674-1677
    } else {
      this.addItemToInventory(value, this.currentToolIndex); // L1680
    }
  }

  /**
   * `Farmer.ActiveObject` (L1685-1696): the active item when it is an `Object`, else `null`; the
   * setter forwards to `ActiveItem`. The `as Object` cast (L1690) is answered by duck typing on
   * `price` — the field `Object` declares (Object.cs L376-377) and `Item` does not — so ported
   * `Object` instances and the tests' fake subclasses answer true, plain items answer null.
   * @returns {object|null}
   */
  get activeObject() {
    const item = this.activeItem; // L1690
    if (item == null || item.price === undefined) {
      return null; // L1690: `as Object` answers null for a non-Object
    }
    return item;
  }

  /** Setter for the source's `ActiveObject` (L1692-1695): forwards to `ActiveItem`. @param {object|null} value */
  set activeObject(value) {
    this.activeItem = value; // L1692-1695
  }

  /**
   * `Farmer.CurrentItem` getter (L1786-1805): the same preference order as `ActiveItem`, but the
   * in-range slot answers even when it holds a tool — the source's `CurrentItem` is what
   * `CurrentTool` casts (L1745-1750).
   * @returns {object|null}
   */
  get currentItem() {
    if (this.temporaryItem != null) {
      return this.temporaryItem; // L1791-1794
    }
    if (this._itemStowed) {
      return null; // L1795-1798
    }
    if (this.currentToolIndex >= this.items.count) {
      return null; // L1799-1802
    }
    return this.items.items[this.currentToolIndex]; // L1803
  }

  /**
   * `Farmer.removeItemFromInventory(Item which)` (L5116-5127): null out the slot holding this exact
   * item. The `actionWhenStopBeingHeld` call (L5123) belongs to the unported `Item` surface and is
   * stripped; the slot still nulls (L5124).
   * @param {object|null} which
   */
  removeItemFromInventory(which) {
    if (which != null) {
      const i = this.items.items.indexOf(which); // L5120
      if (i >= 0 && i < this.items.count) {
        this.items.items[i] = null; // L5124
      }
    }
  }

  /**
   * `Farmer.getIndexOfInventoryItem(Item item)` (L5082-5092): the first slot that is this exact
   * item or stacks with it, else -1.
   * @param {object|null} item
   * @returns {number}
   */
  getIndexOfInventoryItem(item) {
    for (let i = 0; i < this.items.count; i++) {
      const slot = this.items.items[i];
      if (slot === item || (slot != null && item != null && item.canStackWith(slot))) {
        return i; // L5086-5089
      }
    }
    return -1; // L5091
  }

  /**
   * `Farmer.freeSpotsInInventory()` (L4799-4807): zero when the used slots already reach `maxItems`,
   * else the difference.
   * @returns {number}
   */
  freeSpotsInInventory() {
    const slotsUsed = this.items.countItemStacks(); // L4801
    if (slotsUsed >= this.maxItems) {
      return 0; // L4802-4805
    }
    return this.maxItems - slotsUsed; // L4806
  }

  /**
   * `Farmer.MagneticRadius` (L1650: `Math.Max(BaseMagneticRadius + buffs.MagneticRadius, 0)`), with
   * the buff term dropped (buffs unported — boundary). The base is the field above (L647).
   * @returns {number}
   */
  getMagneticRadius() {
    return Math.max(this.baseMagneticRadius, 0); // L1650, buff term unported
  }

  /**
   * `Farmer.GetAppliedMagneticRadius()` (L4150-4152): `Math.Max(128, MagneticRadius)` — the radius
   * the debris pickup gates read (Debris.cs L588). Always at least the base radius.
   * @returns {number}
   */
  getAppliedMagneticRadius() {
    return Math.max(128, this.getMagneticRadius()); // L4152
  }

  /**
   * `Farmer.isInventoryFull()` (L4713-4723): no null slot within `maxItems`.
   * @returns {boolean}
   */
  isInventoryFull() {
    for (let i = 0; i < this.maxItems; i++) {
      if (this.items.count > i && this.items.items[i] == null) {
        return false; // L4717-4719
      }
    }
    return true; // L4722
  }

  /**
   * `Farmer.couldInventoryAcceptThisItem(Item item)` (L4725-4759): null items are refused (L4727-4730);
   * recipes always fit (L4731-4734, `isRecipe` on Item.js); the five always-accepted QIDs (L4737-4742)
   * return true; otherwise any slot that is empty, or an `Object` stack that can take `item` within
   * `maximumStackSize()` (L4745-4751). The `is Object` clause is answered by the `itemType` tag —
   * `Object`-constructed items carry it, fake subclasses that don't declare it are not treated as
   * stackable objects (the same nominal pattern `canBeShipped` uses, Object.js L469-481). The
   * inventory-full red message (L4752-4755) is host UI, unported.
   * @param {object|null} item
   * @returns {boolean}
   */
  couldInventoryAcceptThisItem(item) {
    if (item == null) {
      return false; // L4727-4730
    }
    if (item.isRecipe) {
      return true; // L4731-4734
    }
    switch (item.qualifiedItemId) {
      case '(O)73':
      case '(O)930':
      case '(O)102':
      case '(O)858':
      case '(O)GoldCoin':
        return true; // L4737-4742
      default:
        break;
    }
    for (let i = 0; i < this.maxItems; i++) {
      const slot = this.items.items[i]; // L4745-4747
      if (this.items.count > i && (slot == null || (item.itemType === 'Object' && slot != null && slot.itemType === 'Object' && slot.stack + item.stack <= slot.maximumStackSize() && slot.canStackWith(item)))) {
        return true; // L4747-4750
      }
    }
    return false; // L4756
  }

  /**
   * The `couldInventoryAcceptThisItem(string id, int stack, int quality)` overload (L4761-4787): the
   * same five always-accepted QIDs (L4766-4771); otherwise an empty slot, or a slot whose
   * `QualifiedItemId` and `quality` match and whose stack can take `stack` more (L4774-4780). The
   * source parses the id through `ItemRegistry.GetDataOrErrorItem` (L4763) — unported; the ids the
   * debris system passes are already qualified (`(O)390` etc.), so the comparison uses them directly.
   * @param {string} itemId qualified id
   * @param {number} stack
   * @param {number} [quality=0]
   * @returns {boolean}
   */
  couldInventoryAcceptThisItemId(itemId, stack, quality = 0) {
    switch (itemId) {
      case '(O)73':
      case '(O)930':
      case '(O)102':
      case '(O)858':
      case '(O)GoldCoin':
        return true; // L4766-4771
      default:
        break;
    }
    for (let i = 0; i < this.maxItems; i++) {
      const slot = this.items.items[i]; // L4774-4776
      // The port's `Tool` is a standalone class, not an `Item` subclass, so a held tool has no
      // `maximumStackSize()` (the source's `Tool : Item` always does). Guard the call so the scan
      // skips tool slots instead of throwing when the inventory holds starter gear (Q-166).
      if (
        this.items.count > i &&
        (slot == null ||
          (typeof slot.maximumStackSize === 'function' &&
            slot.stack + stack <= slot.maximumStackSize() &&
            slot.qualifiedItemId === itemId &&
            slot.quality === quality))
      ) {
        return true; // L4776-4779
      }
    }
    return false; // L4785
  }

  /**
   * `Farmer.getItemReceiveBehavior(Item item, out bool needsInventorySpace, out bool showNotification)`
   * (L4813-4844): the out-parameters become a returned object. `SpecialItem` needs no space and no
   * notification (L4815-4820, nominal clause — answered by the item's `itemType` tag, the class not
   * being ported and a fake standing in for it); the listed QIDs need no space (L4821-4833); the
   * default needs both (L4834-4837); and a recipe never needs space but still notifies (L4839-4843).
   * @param {object} item
   * @returns {{needsInventorySpace:boolean, showNotification:boolean}}
   */
  getItemReceiveBehavior(item) {
    if (item.itemType === 'SpecialItem') {
      return { needsInventorySpace: false, showNotification: false }; // L4815-4820
    }
    switch (item.qualifiedItemId) {
      case '(O)73':
      case '(O)102':
      case '(O)858':
        return { needsInventorySpace: false, showNotification: true }; // L4823-4828
      case '(O)GoldCoin':
      case '(O)930':
        return { needsInventorySpace: false, showNotification: false }; // L4829-4833
      default:
        break; // L4834-4837 falls through to the recipe check below
    }
    let behavior = { needsInventorySpace: true, showNotification: true }; // L4835-4836
    if (item.isRecipe) {
      behavior = { needsInventorySpace: false, showNotification: true }; // L4839-4843
    }
    return behavior;
  }

  /**
   * `Farmer.addItemToInventory(Item item, List<Item> affected_items_list)` (L4288-4346) and its
   * single-argument overload (L4279-4282, `addItemToInventory(item, null)`): merge into existing
   * stacks first, then take the first empty slot within `maxItems`. The second argument dispatches
   * the C# overloads: an array is the affected-list form, a number is the positional form
   * (L4352-4394), `null`/omitted is the merge form with no list.
   * @param {object|null} item
   * @param {object[]|number|null} [second=null]
   * @returns {object|null} null when fully added, else the item with its remainder stack
   */
  addItemToInventory(item, second = null) {
    if (typeof second === 'number') {
      return this.addItemToInventoryAtPosition(item, second); // L4352-4394 overload
    }
    const affectedItemsList = second ?? null; // L4288 / L4281
    if (item == null) {
      return null; // L4290-4293
    }
    const { needsInventorySpace } = this.getItemReceiveBehavior(item); // L4294
    if (!needsInventorySpace) {
      this.onItemReceived(item, item.stack, null); // L4295-4299
      return null;
    }
    const originalStack = item.stack; // L4300
    let stackLeft = originalStack; // L4301
    for (const slot of this.items.items) {
      if (!item.canStackWith(slot)) {
        continue; // L4304-4307
      }
      const stack = item.stack; // L4308
      stackLeft = slot.addToStack(item); // L4309
      const added = stack - stackLeft; // L4310
      if (added > 0) {
        item.stack = stackLeft; // L4313
        this.onItemReceived(item, added, slot, true); // L4314
        affectedItemsList?.push(slot); // L4315
        if (stackLeft < 1) {
          break; // L4316-4319
        }
      }
    }
    if (stackLeft > 0) {
      for (let i = 0; i < this.maxItems && i < this.items.count; i++) {
        if (this.items.items[i] == null) {
          item.onDetachedFromParent(); // L4328
          this.items.items[i] = item; // L4329
          stackLeft = 0; // L4330
          this.onItemReceived(item, item.stack, null, true); // L4331
          affectedItemsList?.push(this.items.items[i]); // L4332
          break; // L4333
        }
      }
    }
    // L4337-4340: the HUD message is stripped (ShowItemReceivedHudMessageIfNeeded).
    if (stackLeft <= 0) {
      return null; // L4341-4344
    }
    return item; // L4345
  }

  /**
   * `Farmer.addItemToInventory(Item item, int position)` (L4352-4394): add at a specific slot —
   * empty slot takes it (L4366-4371), a non-stacking occupant is swapped out and returned
   * (L4372-4378), a stacking occupant absorbs and the remainder comes back (L4379-4391); an
   * out-of-range position returns the item untouched (L4392-4393).
   * @param {object|null} item
   * @param {number} position
   * @returns {object|null}
   */
  addItemToInventoryAtPosition(item, position) {
    if (item == null) {
      return null; // L4354-4357
    }
    const { needsInventorySpace } = this.getItemReceiveBehavior(item); // L4358
    if (!needsInventorySpace) {
      this.onItemReceived(item, item.stack, null); // L4359-4363
      return null;
    }
    if (position >= 0 && position < this.items.count) {
      if (this.items.items[position] == null) {
        this.items.items[position] = item; // L4366-4370
        this.onItemReceived(item, item.stack, null);
        return null;
      }
      if (!this.items.items[position].canStackWith(item)) {
        const result = this.items.items[position]; // L4372-4378
        this.items.items[position] = item;
        this.onItemReceived(item, item.stack, null);
        return result;
      }
      const stack = item.stack; // L4379
      const stackLeft = this.items.items[position].addToStack(item); // L4380
      const added = stack - stackLeft; // L4381
      if (added > 0) {
        item.stack = stackLeft; // L4384
        this.onItemReceived(item, added, this.items.items[position]); // L4385
        if (stackLeft <= 0) {
          return null; // L4386-4389
        }
        return item; // L4390
      }
    }
    return item; // L4392-4393
  }

  /**
   * `Farmer.addItemToInventoryBool(Item item, bool makeActiveObject = false)` (L4400-4432): add if
   * there's room, answering whether at least part landed. The `makeActiveObject` legacy swap
   * (L4419-4428) is ported as written; `SpecialItem` is a nominal clause (L4418-4419), read off the
   * item's `itemType` tag as in {@link Farmer#getItemReceiveBehavior}.
   * @param {object|null} item
   * @param {boolean} [makeActiveObject=false]
   * @returns {boolean}
   */
  addItemToInventoryBool(item, makeActiveObject = false) {
    if (item == null) {
      return false; // L4402-4405
    }
    if (this.isLocalPlayer) {
      // L4406: single-player demo — the farmer is always the local player (L7584).
      let remainder = null; // L4408
      const { needsInventorySpace } = this.getItemReceiveBehavior(item); // L4409
      if (needsInventorySpace) {
        remainder = this.addItemToInventory(item); // L4410-4413
      } else {
        this.onItemReceived(item, item.stack, null); // L4414-4417
      }
      const success =
        remainder?.stack !== item.stack || item.itemType === 'SpecialItem'; // L4418
      if (makeActiveObject && success && item.itemType !== 'SpecialItem' && remainder != null && item.stack <= 1) {
        // L4419-4428: swap the new item into the current tool slot.
        const newItemPosition = this.getIndexOfInventoryItem(item); // L4421
        if (newItemPosition > -1) {
          const i = this.items.items[this.currentToolIndex]; // L4424
          this.items.items[this.currentToolIndex] = this.items.items[newItemPosition]; // L4425
          this.items.items[newItemPosition] = i; // L4426
        }
      }
      return success; // L4429
    }
    return false; // L4431
  }

  /**
   * `Farmer.OnItemReceived(Item item, int countAdded, Item mergedIntoStack, bool hideHudNotification)`
   * (L4851-...): the sprite reload (L4857), the `HasBeenInInventory` gate (L4858-4861) and the HUD
   * notification (L4863+) are all presentation and are stripped; the port keeps the call sites as
   * the empty stub they reduce to.
   * @param {object} item
   * @param {number} countAdded
   * @param {object|null} mergedIntoStack
   * @param {boolean} [hideHudNotification=false]
   */
  onItemReceived(item, countAdded, mergedIntoStack, hideHudNotification = false) {
    // L4851-4867+: stripped (reloadSprite, HasBeenInInventory, HUD messages).
  }

  // ------------------------------------------------------------------- properties

  /**
   * How much a length written in the source's 4x space must shrink to land in this entity's space.
   * `1` at `tileSize: 64`, `0.25` at the demo's `16`.
   * @returns {number}
   */
  get spaceScale() { // audit-ignore-citation: host-space helper, no C# counterpart
    return this.tileSize / SOURCE_TILE;
  }

  /**
   * `CanMove` as a setter pair, because gameplay code toggles it (`farmer.CanMove = false`,
   * L5820 / L6504) rather than calling a method.
   * @param {boolean} value
   */
  setCanMove(value) {
    this.canMove = Boolean(value);
  }

  // ------------------------------------------------------------- the input command queue

  /**
   * `public void setMoving(byte command)` (L6908-6960) — the farmer's entire input vocabulary.
   *
   * Pressing a direction pushes it to the **front** of `movementDirections` only if that keeps the
   * list under two entries and doesn't pair the direction with its opposite (L6913-6934), which is
   * what makes `up, right` a legal pair and `up, down` impossible. Releasing removes one entry.
   * `halt` additionally drops `running` (L6958).
   *
   * This is the method `Game1` calls from its keyboard poll, and the one a net packet replays
   * verbatim, so the byte form is preserved rather than replaced with booleans.
   *
   * @param {number} command - a {@link COMMAND} value.
   * @returns {boolean} whether `movementDirections` changed.
   */
  setMoving(command) {
    const cmd = command | 0;
    let changed = false;

    if (Object.prototype.hasOwnProperty.call(PRESS_TO_DIRECTION, cmd)) {
      const direction = PRESS_TO_DIRECTION[cmd];
      // L6913: `Count < 2 && !Contains(dir) && !Contains(opposite(dir))`, then `Insert(0, dir)`.
      if (
        this.movementDirections.length < 2 &&
        !this.movementDirections.includes(direction) &&
        !this.movementDirections.includes(OPPOSITE_OF[direction])
      ) {
        this.movementDirections.unshift(direction);
        changed = true;
      }
    } else if (Object.prototype.hasOwnProperty.call(RELEASE_TO_DIRECTION, cmd)) {
      changed = this._removeDirection(RELEASE_TO_DIRECTION[cmd]); // L6937-6946
    } else if (cmd === COMMAND.RUN) {
      this.setRunning(true); // L6948-6950
    } else if (cmd === COMMAND.RUN_RELEASE) {
      this.setRunning(false); // L6951-6953
    }

    if ((cmd & 0x40) === COMMAND.HALT) {
      // L6955-6959: `Halt()` clears the list, so `changed` is true whenever anything was in it.
      changed = changed || this.movementDirections.length > 0;
      this.halt();
      this.running = false;
    }

    return changed;
  }

  /**
   * `movementDirections.Remove(direction)` (L6937): drops the first match only.
   * @param {number} direction - 0 up, 1 right, 2 down, 3 left.
   * @returns {boolean} whether anything was removed.
   */
  _removeDirection(direction) {
    const at = this.movementDirections.indexOf(direction);
    if (at === -1) {
      return false;
    }
    this.movementDirections.splice(at, 1);
    return true;
  }

  /**
   * The gate around the keyboard poll (Game1.cs L13053):
   * `pauseTime <= 0f && locationRequest == null && (!UsingTool || canStrafeForToolUse()) &&
   *  (!eventUp || CurrentEvent.playerControlSequence)`.
   *
   * Note the source's gate does **not** test `CanMove` — that lives on the raft keys (L5662-5680)
   * and on the walk pass (L8577) — so neither does this.
   * @returns {boolean}
   */
  canReadInput() {
    if (this.pauseTimeMs > 0) return false;
    if (this.locationRequest !== null && this.locationRequest !== undefined) return false;
    if (this.usingTool && !this.canStrafeForToolUseFlag) return false;
    if (this.eventUp && !this.eventPlayerControlSequence) return false;
    return true;
  }

  /**
   * The port of `Game1`'s keyboard branch (Game1.cs L13053-13109), with `Keyboard.GetState()`
   * replaced by the event-driven {@link FarmerInput} view the host narrows onto `context.input`:
   * `Game1.isOneOfTheseKeysDown(Game1.oldKBState, Game1.options.moveUpButton)` becomes
   * `input.isKeyDown('Up')`, and `moveUpReleased` becomes `input.wasKeyReleased('Up')`.
   *
   * Held directions press (L13055-13073), then a released **or** stale-held direction releases and
   * halts if that emptied the list (L13074-13105), then "nothing is held" halts outright
   * (L13106-13109). All four release branches in the source are the same three lines; they are kept
   * as written so the order of `setMoving(33/34/36/40)` still matches.
   *
   * @param {FarmerInput|null} input - the context's `input` view.
   * @returns {boolean} whether the input gate was open.
   */
  pollInput(input) {
    if (!input || typeof input.isKeyDown !== 'function') {
      return false;
    }

    let polledDirections = false;
    if (this.canReadInput()) {
      polledDirections = this._pollDirectionKeys(input);
    }
    // Game1.cs L13416 polls the run key at the **end** of the same input pass, outside the movement
    // gate at L13053 — so a farmer who cannot walk can still start running, exactly as in the source.
    this.pollRunButton(input);
    return polledDirections;
  }

  /**
   * The direction half of {@link Farmer#pollInput}: everything inside Game1.cs L13053's gate.
   * Split out so {@link Farmer#canReadInput} stays readable and the raft path can skip it.
   * @param {FarmerInput} input
   * @returns {boolean} always true; kept so the caller can report what it polled.
   */
  _pollDirectionKeys(input) {
    const up = input.isKeyDown('Up');
    const right = input.isKeyDown('Right');
    const down = input.isKeyDown('Down');
    const left = input.isKeyDown('Left');

    // L13055-13073: `setMoving` decides whether the pair is still legal; the test here is the same
    // `Count < 2` guard, duplicated in the source because the guard also protects net replay.
    if (this.movementDirections.length < 2) {
      if (up) this.setMoving(COMMAND.UP);
      if (right) this.setMoving(COMMAND.RIGHT);
      if (down) this.setMoving(COMMAND.DOWN);
      if (left) this.setMoving(COMMAND.LEFT);
    }

    // L13074-13105: release on the key edge, or whenever a direction is in the list its key no
    // longer justifies (that second half is what recovers from a focus loss mid-step).
    if (input.wasKeyReleased('Up') || (this.movementDirections.includes(FACING.UP) && !up)) {
      this.setMoving(COMMAND.RELEASE_UP);
      if (this.movementDirections.length === 0) this.setMoving(COMMAND.HALT);
    }
    if (input.wasKeyReleased('Right') || (this.movementDirections.includes(FACING.RIGHT) && !right)) {
      this.setMoving(COMMAND.RELEASE_RIGHT);
      if (this.movementDirections.length === 0) this.setMoving(COMMAND.HALT);
    }
    if (input.wasKeyReleased('Down') || (this.movementDirections.includes(FACING.DOWN) && !down)) {
      this.setMoving(COMMAND.RELEASE_DOWN);
      if (this.movementDirections.length === 0) this.setMoving(COMMAND.HALT);
    }
    if (input.wasKeyReleased('Left') || (this.movementDirections.includes(FACING.LEFT) && !left)) {
      this.setMoving(COMMAND.RELEASE_LEFT);
      if (this.movementDirections.length === 0) this.setMoving(COMMAND.HALT);
    }

    // L13106-13109. A menu halts the player but a held tool does not, so strafing keeps its velocity.
    if ((!up && !right && !down && !left && !this.usingTool) || this.menuUp) {
      this.halt();
    }
    return true;
  }

  /**
   * `Game1.checkForRunButton` (Game1.cs L13512-13542). Running is a **toggle-aware hold**: pressing
   * runs unless `autoRun` is on, and releasing stops unless it is — hence both edges calling
   * `setRunning` and then pushing `16` / `48` so `movementDirections`-driven code sees the change.
   *
   * The final `Halt()` (L13538-13541) is the reason toggling run mid-stride stops you for a frame:
   * the keys are still down, so {@link Farmer#pollInput} puts the direction back next tick.
   *
   * @param {FarmerInput} input
   * @returns {boolean} whether the run state was pushed.
   */
  pollRunButton(input) {
    if (this.canOnlyWalk) {
      return false; // Game1.cs L13528 / L13533
    }
    const wasRunning = this.running;
    const pressed = typeof input.wasKeyPressed === 'function' && input.wasKeyPressed('Run');
    const released = typeof input.wasKeyReleased === 'function' && input.wasKeyReleased('Run');

    if (pressed) {
      this.setRunning(!this.autoRun); // L13530
      this.setMoving(this.running ? COMMAND.RUN : COMMAND.RUN_RELEASE); // L13531
    } else if (released) {
      this.setRunning(this.autoRun); // L13535
      this.setMoving(this.running ? COMMAND.RUN : COMMAND.RUN_RELEASE); // L13536
    }

    if (this.running !== wasRunning && !this.usingTool) {
      this.halt(); // L13538-13541
      return true;
    }
    return pressed || released;
  }

  // ---------------------------------------------------------------- speed: walk vs. run

  /**
   * `public void setRunning(bool isRunning, bool force = false)` (L9106-9149).
   *
   * This is where the walk/run split actually lives: `speed = 5` running, `speed = 2` walking, and
   * no run at all when stamina is gone — which also halts a farmer who was mid-sprint (L9116-9124).
   * `movementDirections` is what makes a farmer *move*; this only changes how fast.
   *
   * @param {boolean} isRunning
   * @param {boolean} [force=false] - bypasses the `CanMove` / tool / animation gates (L9125).
   * @returns {boolean} the resulting `running` value.
   */
  setRunning(isRunning, force = false) {
    const want = Boolean(isRunning);
    // L9108 minus the event branch (events are out of scope); `bathingClothes` is kept as a plain
    // flag so a future swim port has the same early-out.
    if (this.canOnlyWalk || (this.bathingClothes && !this.running)) {
      return this.running;
    }
    // L9112-9115 is the horse branch: not ported.
    if (this.stamina <= 0) {
      this.speed = WALK_SPEED; // L9118
      if (this.running) {
        this.halt(); // L9121
      }
      this.running = false; // L9123
      return this.running;
    }
    const allowed =
      force ||
      (this.canMove &&
        !this.isEating &&
        (!this.eventUp || this.eventPlayerControlSequence) &&
        (want || !this.usingTool) &&
        !this.pauseForSingleAnimation);
    if (allowed) {
      this.running = want;
      this.speed = this.running ? RUN_SPEED : WALK_SPEED; // L9128-9135
      return this.running;
    }
    if (this.usingTool) {
      // L9137-9148: strafing with a tool still changes the stat, just not by the normal gate.
      this.running = want;
      this.speed = this.running ? RUN_SPEED : WALK_SPEED;
    }
    return this.running;
  }

  /**
   * The source tests diagonals with `movementDirections.Count > 1` (L8112), not with the move
   * flags `Character.isDiagonal` reads, because the farmer's flags are a derived copy (L8736-8739).
   * @returns {boolean}
   */
  isDiagonal() {
    return this.movementDirections.length > 1;
  }

  // ------------------------------------------------------------------- collision probe

  /**
   * `currentLocation.isCollidingPosition(box, viewport, isFarmer: true, 0, glider: false, this)`
   * (`GameLocation.cs L2358-2360` forwards exactly these flags) with the viewport and the
   * temporary-passable-tile list omitted. No world yet means nothing to collide with, matching the
   * source's `currentLocation != null` guards.
   * @param {{ x: number, y: number, width: number, height: number }} box
   * @returns {boolean}
   */
  isColliding(box) {
    return this.collides ? Boolean(this.collides(box, this)) : false;
  }

  /**
   * `public override Rectangle nextPosition(int direction)` (L8186-8205): the bounding box nudged by
   * a whole tick of travel in `direction`. The source takes `Math.Ceiling(getMovementSpeed())`, so
   * the probe always leads the actual step by up to a pixel — collisions are conservative.
   * @param {number} direction - 0 up, 1 right, 2 down, 3 left.
   * @param {number} [deltaMs=this.tickMs] - the tick the probe is for. The source omits this because
   *   both it and `MovePosition` read `Game1.currentGameTime`; see {@link Farmer#tickMs}.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  nextPosition(direction, deltaMs = this.tickMs) {
    return this._probe(direction, Math.ceil(this.getMovementSpeed(deltaMs)));
  }

  /**
   * `nextPositionHalf` (L8207-8226): the same probe at half the step, which is what lets a farmer
   * squeeze into a gap a full step would clip.
   * @param {number} direction
   * @param {number} [deltaMs=this.tickMs] - see {@link Farmer#nextPosition}.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  nextPositionHalf(direction, deltaMs = this.tickMs) {
    return this._probe(direction, Math.ceil(this.getMovementSpeed(deltaMs) / 2));
  }

  /**
   * The bounding box shifted by `step` pixels along `direction` — the `switch` of L8189-8203 and
   * L8211-8225, which differ only in the magnitude they pass. An unknown direction yields the box
   * unchanged, as in the source's unhandled `switch`.
   * @param {number} direction @param {number} step
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  _probe(direction, step) {
    switch (direction) {
      case FACING.UP:
        return offsetRect(this.getBoundingBox(), 0, -step);
      case FACING.RIGHT:
        return offsetRect(this.getBoundingBox(), step, 0);
      case FACING.DOWN:
        return offsetRect(this.getBoundingBox(), 0, step);
      case FACING.LEFT:
        return offsetRect(this.getBoundingBox(), -step, 0);
      default:
        return this.getBoundingBox();
    }
  }

  // ------------------------------------------------------------------- movement engine

  /**
   * `public override void MovePosition(GameTime, Rectangle viewport, GameLocation)` (L8501-8599),
   * minus warps, events, invincibility and animation intervals.
   *
   * Two independent passes, in the source's order:
   *  1. **Impulse** (L8537-8576): `xVelocity` / `yVelocity` — knockback, lunges, the train platform
   *     (GameLocation.cs L2887 clears them). The swept box is the **union** of the floor-shifted and
   *     ceiling-shifted box (L8544-8547) so a sub-pixel drift can't tunnel through a corner. On
   *     success the position moves by the raw velocities, `position.Y -= yVelocity` (L8551):
   *     **positive yVelocity is up here.** Either way both velocities then decay by a 16th and die
   *     inside `0.05` (L8552-8574) — note the source damps on failure too, so a wall stops the
   *     knockback rather than parking it at full speed.
   *  2. **Walk** (L8577-8586): the `movementDirections` `||` chain, tested in the source's fixed
   *     order up, down, right, left. `MovePositionImpl` returns `true` **only** for a warp (L8635)
   *     and `false` after actually stepping (L8643, L8650), so the chain does *not* short-circuit on
   *     a successful move — **every** held direction steps in the same frame. That is how diagonals
   *     work here: `getMovementSpeed` already applied the `0.707` factor (L8112-8114) to both steps.
   *     Only the warp return can cut the chain short, which is why it is still threaded through.
   *
   * @param {number} [deltaMs=16.667] - this tick's elapsed milliseconds.
   * @param {(box: object, farmer: Farmer) => boolean} [collides=this.collides] - optional per-tick
   *   override, the stand-in for the `currentLocation` parameter.
   * @returns {boolean} true when movement was fully handled (a warp would do this; L8584).
   */
  movePosition(deltaMs = MS_PER_SOURCE_FRAME, collides = this.collides) {
    // Both probes below read this, so a long frame leads the step correctly instead of assuming 60 Hz.
    this.tickMs = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : MS_PER_SOURCE_FRAME;
    if (this.sitting) {
      return false; // L8503-8506
    }
    // L8507-8527: the invincibility ms-decay — the timer added in {@link Farmer#takeDamage} (L7431)
    // burns down here, and the window closes. The event gate (`Game1.CurrentEvent == null ||
    // playerControlSequence`) is written with the port's event fields; the demo never runs an event,
    // so the first arm is always taken and the `else` (L8523-8527 — "an event stole control: drop
    // the invincibility") is dead code kept for shape. `Game1.shouldTimePass()` (Game1.cs
    // L9260-9285) is always true here — no festival, wedding, farm event, pause or clickable menu
    // exists in the demo — so it drops out of the gate.
    if (!this.eventUp || this.eventPlayerControlSequence) {
      if (this.temporarilyInvincible) {
        if (this.temporaryInvincibilityTimer < 0) {
          this.currentTemporaryInvincibilityDuration = 1200; // L8511-8514: the negative-timer reset
        }
        this.temporaryInvincibilityTimer += deltaMs; // L8515: `time.ElapsedGameTime.Milliseconds`
        if (this.temporaryInvincibilityTimer > this.currentTemporaryInvincibilityDuration) {
          this.temporarilyInvincible = false; // L8516-8520
          this.temporaryInvincibilityTimer = 0;
        }
      }
    } else if (this.temporarilyInvincible) {
      this.temporarilyInvincible = false; // L8523-8527
      this.temporaryInvincibilityTimer = 0;
    }
    // L8528-8531: a menu blocks walking, unless an event has handed control back to the player.
    if (this.menuUp && (!this.eventUp || this.eventPlayerControlSequence)) {
      return false;
    }
    if (this.isRafting) {
      this.moveRaft(deltaMs, collides); // L8532-8536 — and returns, so the passes never mix
      return false;
    }

    const resolve = collides ?? this.collides;
    const colliding = (box) => (resolve ? Boolean(resolve(box, this)) : false);

    // ---- pass 1: impulses (L8537-8576) ------------------------------------------------------
    if (this.xVelocity !== 0 || this.yVelocity !== 0) {
      // L8539-8543: one NaN would silently poison the farmer's position forever.
      if (!Number.isFinite(this.xVelocity) || !Number.isFinite(this.yVelocity)) {
        this.xVelocity = 0;
        this.yVelocity = 0;
      } else {
        const bounds = this.getBoundingBox();
        const floorBox = {
          x: bounds.x + Math.floor(this.xVelocity),
          y: bounds.y - Math.floor(this.yVelocity),
          width: bounds.width,
          height: bounds.height,
        };
        const ceilBox = {
          x: bounds.x + Math.ceil(this.xVelocity),
          y: bounds.y - Math.ceil(this.yVelocity),
          width: bounds.width,
          height: bounds.height,
        };
        const swept = unionRect(floorBox, ceilBox); // L8547
        if (!colliding(swept)) {
          this.position.x += this.xVelocity;
          this.position.y -= this.yVelocity; // L8551 — positive yVelocity is UP in this pass
        }
        this._decayImpulse();
      }
    }

    // ---- pass 2: walking (L8577-8586) -------------------------------------------------------
    if (
      this.canMove ||
      this.eventUp ||
      this.controller !== null ||
      this.canStrafeForToolUseFlag
    ) {
      const movementSpeed = this.getMovementSpeed(deltaMs);
      this.temporarySpeedBuff = 0; // L8581

      const dirs = this.movementDirections;
      // `movePositionImpl` returns false after stepping, so this chain walks *every* held direction;
      // only a warp (L8635) can cut it short. Do not "simplify" it into a single-direction step.
      return (
        (dirs.includes(FACING.UP) &&
          this.movePositionImpl(FACING.UP, 0, 0 - movementSpeed, deltaMs, colliding)) ||
        (dirs.includes(FACING.DOWN) &&
          this.movePositionImpl(FACING.DOWN, 0, movementSpeed, deltaMs, colliding)) ||
        (dirs.includes(FACING.RIGHT) &&
          this.movePositionImpl(FACING.RIGHT, movementSpeed, 0, deltaMs, colliding)) ||
        (dirs.includes(FACING.LEFT) &&
          this.movePositionImpl(FACING.LEFT, 0 - movementSpeed, 0, deltaMs, colliding))
      );
    }
    return false;
  }

  /**
   * `if (Math.Abs(v) <= 0.05f) v = 0f` after `v -= v / 16f`, for both axes (L8552-8561 and the
   * identical collision branch at L8565-8574).
   */
  _decayImpulse() {
    this.xVelocity -= this.xVelocity / DAMPING_DIVISOR;
    this.yVelocity -= this.yVelocity / DAMPING_DIVISOR;
    if (Math.abs(this.xVelocity) <= VELOCITY_DEAD_ZONE) {
      this.xVelocity = 0;
    }
    if (Math.abs(this.yVelocity) <= VELOCITY_DEAD_ZONE) {
      this.yVelocity = 0;
    }
  }

  /**
   * `protected virtual bool MovePositionImpl(int direction, float movementSpeedX, float
   * movementSpeedY, GameTime, Rectangle)` (L8621-8687): try a full step, then a half step, then
   * slide a corner.
   *
   * The corner slide (L8652-8685) only runs when a **single** direction is held, and it nudges
   * sideways by `speed * ms / 64` (`millisecondsPerSpeedUnit`, L69) when only the leading quarter of
   * the box is stuck. That is the whole reason you can graze past a tree trunk instead of sticking to
   * it, and it is why the rate is the raw stat rather than the walk step.
   *
   * @param {number} direction @param {number} movementSpeedX @param {number} movementSpeedY
   * @param {number} deltaMs @param {Function} [colliding]
   * @returns {boolean} true only when a warp consumed the move (L8635) — always false here. The
   *   source returns false after a real step too (L8643), which is what lets the second held
   *   direction in {@link Farmer#movePosition}'s chain step in the same frame.
   */
  movePositionImpl(direction, movementSpeedX, movementSpeedY, deltaMs, colliding = null) {
    const probe = colliding ?? ((box) => this.isColliding(box));
    const target = this.nextPosition(direction);

    // L8624-8636 is the warp branch: `isCollidingWithWarp` then `warpFarmer`. Out of scope.
    // L8637 is the cutscene branch, also out of scope.

    // Full step (L8638-8644). `ignoreCollisions` bypasses the probe but not the warp check.
    if (!probe(target) || this.ignoreCollisions) {
      this.position.x += movementSpeedX;
      this.position.y += movementSpeedY;
      this.behaviorOnMovement(direction);
      return false;
    }

    // Half step (L8645-8651): keeps momentum when a full step would clip a tile edge.
    if (!probe(this.nextPositionHalf(direction))) {
      this.position.x += movementSpeedX / 2;
      this.position.y += movementSpeedY / 2;
      this.behaviorOnMovement(direction);
      return false;
    }

    if (this.movementDirections.length !== 1) {
      return false;
    }

    // Corner slide (L8652-8685). `tmp.Width /= 4` is integer division in C#, hence Math.floor.
    const slide = this.speed * (deltaMs / COMMAND.MILLISECONDS_PER_SPEED_UNIT) * this.spaceScale;
    const tmp = { ...target };
    if (direction === FACING.UP || direction === FACING.DOWN) {
      tmp.width = Math.floor(tmp.width / 4);
      const leftCorner = probe(tmp);
      tmp.x += tmp.width * 3;
      const rightCorner = probe(tmp);
      if (leftCorner && !rightCorner && !probe(this.nextPosition(FACING.RIGHT))) {
        this.position.x += slide; // L8663
      } else if (rightCorner && !leftCorner && !probe(this.nextPosition(FACING.LEFT))) {
        this.position.x -= slide; // L8667
      }
    } else {
      tmp.height = Math.floor(tmp.height / 4);
      const topCorner = probe(tmp);
      tmp.y += tmp.height * 3;
      const bottomCorner = probe(tmp);
      if (topCorner && !bottomCorner && !probe(this.nextPosition(FACING.DOWN))) {
        this.position.y += slide; // L8678
      } else if (bottomCorner && !topCorner && !probe(this.nextPosition(FACING.UP))) {
        this.position.y -= slide; // L8682
      }
    }
    return false;
  }

  /**
   * `public void behaviorOnMovement(int direction)` (L8422-8447): footstep audio, tile debris and
   * stat tracking. None of it touches velocity, so this is an empty hook kept in the source's call
   * sites (L8642, L8649) — override it when the audio/tile phase lands.
   * @param {number} direction
   */
  behaviorOnMovement(direction) {
    void direction;
  }

  /**
   * `public void moveRaft(GameLocation, GameTime)` (L5659-5741), minus the puddle sprites, the water
   * sfx and the bob timer. The raft is the source's other direction-to-velocity reader, and the only
   * one that still polls keys itself — which is why it is the clearest demonstration of
   * `Keyboard.GetState()` becoming the {@link FarmerInput} view's `isKeyDown(...)`.
   *
   * Unlike {@link Farmer#movePosition}, this accumulates inertia (`0.2` per frame, capped at `±3`
   * minus half the other axis, L5662-5680), tests each axis **separately** with its own box
   * (L5682-5693) so a shore glances you instead of stopping you, integrates
   * `position.Y += yVelocity` (L5692 — **positive is down**, the opposite of the impulse pass), and
   * coasts down by `raftInertia / 2` per frame (L5725-5740).
   *
   * @param {number} [deltaMs=16.667] - unused by the source's per-frame maths; taken so callers can
   *   stay uniform, and used to scale the per-frame terms when the tick is not a 60 Hz frame.
   * @param {(box: object, farmer: Farmer) => boolean} [collides=this.collides]
   * @param {FarmerInput|null} [input=this.input] - the raft reads the keys itself (L5662-5680), so it
   *   needs the {@link FarmerInput} view rather than `movementDirections`.
   */
  moveRaft(deltaMs = MS_PER_SOURCE_FRAME, collides = this.collides, input = this.input) {
    const frames = Number.isFinite(deltaMs) ? Math.max(0, deltaMs / MS_PER_SOURCE_FRAME) : 0;
    const inertia = RAFT_INERTIA * frames;
    const held = (action) => Boolean(input && typeof input.isKeyDown === 'function' && input.isKeyDown(action) && this.canMove);

    // L5662-5680: `CanMove && isOneOfTheseKeysDown(oldKBState, options.moveUpButton)`.
    if (held('Up')) {
      this.yVelocity = Math.max(this.yVelocity - inertia, -RAFT_SPEED_LIMIT + Math.abs(this.xVelocity) / 2);
      this.faceDirection(FACING.UP);
    }
    if (held('Right')) {
      this.xVelocity = Math.min(this.xVelocity + inertia, RAFT_SPEED_LIMIT - Math.abs(this.yVelocity) / 2);
      this.faceDirection(FACING.RIGHT);
    }
    if (held('Down')) {
      this.yVelocity = Math.min(this.yVelocity + inertia, RAFT_SPEED_LIMIT - Math.abs(this.xVelocity) / 2);
      this.faceDirection(FACING.DOWN);
    }
    if (held('Left')) {
      this.xVelocity = Math.max(this.xVelocity - inertia, -RAFT_SPEED_LIMIT + Math.abs(this.yVelocity) / 2);
      this.faceDirection(FACING.LEFT);
    }

    if (this.xVelocity !== 0 || this.yVelocity !== 0) {
      if (!Number.isFinite(this.xVelocity) || !Number.isFinite(this.yVelocity)) {
        this.xVelocity = 0;
        this.yVelocity = 0;
        return;
      }
      const resolve = collides ?? this.collides;
      if (!resolve) {
        // No location: the source would throw here (`currentLocation.isCollidingPosition`), so skip
        // the move rather than teleport the raft.
        return;
      }
      // L5682: a 64x64 box rooted at Position + (0, 64 + 16), i.e. one tile wide starting a tile and
      // a quarter below the sprite origin.
      const box = {
        x: Math.floor(this.position.x),
        y: Math.floor(this.position.y + this.tileSize + this.tileSize / 4),
        width: this.tileSize,
        height: this.tileSize,
      };
      // X axis, then Y, each tested against the un-moved box of the other axis (L5683-5693).
      const stepX = Math.ceil(this.xVelocity);
      if (!resolve(offsetRect(box, stepX, 0), this)) {
        this.position.x += this.xVelocity;
      }
      const stepY = Math.floor(this.yVelocity);
      if (!resolve(offsetRect(box, 0, stepY), this)) {
        this.position.y += this.yVelocity; // L5692 — positive yVelocity is DOWN on a raft
      }
    }

    // L5725-5740: half-rate coast so the raft drifts to a stop instead of freezing on key release.
    const drag = inertia / 2;
    if (this.xVelocity > 0) {
      this.xVelocity = Math.max(0, this.xVelocity - drag);
    } else if (this.xVelocity < 0) {
      this.xVelocity = Math.min(0, this.xVelocity + drag);
    }
    if (this.yVelocity > 0) {
      this.yVelocity = Math.max(0, this.yVelocity - drag);
    } else if (this.yVelocity < 0) {
      this.yVelocity = Math.min(0, this.yVelocity + drag);
    }
  }

  // --------------------------------------------------------------------------- facing

  /**
   * `updateMovementAnimation`'s movement half (L8734-8760) — the local-player branch only, since
   * the remote branch (L8763+) is networking and the sprite branch is rendering.
   *
   * Two things happen here and nowhere else for a walking farmer: the `moveUp`/`Right`/`Down`/`Left`
   * flags are **assigned from `movementDirections`** (L8736-8739 — plain field writes, deliberately
   * not the `SetMoving*` methods, which would halt), and `FacingDirection` follows left, then right,
   * then up, then down, so a horizontal key wins a diagonal (L8740-8755).
   *
   * @returns {number} the facing after the update.
   */
  updateMovementAnimation() {
    if (!this.isLocalPlayer) {
      return this.facingDirection;
    }
    this.moveUp = this.movementDirections.includes(FACING.UP);
    this.moveRight = this.movementDirections.includes(FACING.RIGHT);
    this.moveDown = this.movementDirections.includes(FACING.DOWN);
    this.moveLeft = this.movementDirections.includes(FACING.LEFT);

    if (this.moveLeft) {
      this.facingDirection = FACING.LEFT;
    } else if (this.moveRight) {
      this.facingDirection = FACING.RIGHT;
    } else if (this.moveUp) {
      this.facingDirection = FACING.UP;
    } else if (this.moveDown) {
      this.facingDirection = FACING.DOWN;
    }
    return this.facingDirection;
  }

  /**
   * `Farmer.Halt()` (L8157-8178). The base `Halt()` is skipped while a single animation owns the
   * farmer (L8159), so knockback survives a tool swing's recovery frames; `movementDirections` is
   * cleared either way (L8163), which is the line that actually stops walking.
   *
   * Not ported: `stopJittering` and `armOffset` (L8164-8168), the horse's `Halt` (L8169-8173) and
   * `IsSitting`/`ShowSitting` (L8174-8177).
   */
  halt() {
    if (!this.pauseForSingleAnimation && !this.usingTool) {
      super.halt(); // L8161
    }
    this.movementDirections.length = 0; // L8163
  }

  // ------------------------------------------------------------------------ tool use

  /**
   * `Farmer.BeginUsingTool()` (L6846-6848) and its handler `performBeginUsingTool` (L6851-6864) in one
   * call: the event wrapper only exists to replay the press on other players' machines.
   *
   * Four lines, and three of them are the reason a swing stops the farmer walking:
   *   - `CanMove = false` (L6859) — and nothing in this method sets it back. `Tool.beginUsing` does on the two
   *     paths that decline (`instantUse` L641, empty can L671); everything else gets it back from
   *     {@link Farmer#canMoveNow}, three frames later than the tool hits the ground.
   *   - `UsingTool = true` (L6860) — read by the movement gates (L8601, L9137, and this file's
   *     {@link Farmer#pollInput}) so held direction keys are ignored mid-swing.
   *   - `canReleaseTool = true` (L6861) — the latch that lets the *release* half run. `Tool.endUsing` clears it
   *     on every release (L570), which is what stops one press from swinging twice as the key comes up.
   *   - `CurrentTool.beginUsing(currentLocation, lastClick.X, lastClick.Y, this)` (L6862) — note the
   *     arguments are `lastClick`, the raw pixel the player aimed at, NOT `GetToolLocation()`. `endUsing`
   *     is the half that aims.
   *
   * `usingTool` staying true is not a leak. A **stone tool takes this path too**: `beginUsing` L632-636 calls
   * `EndUsingTool()` and returns, and `endUsing` is the call that *starts* the swing animation
   * (`animateOnce(160, 60, 8)`, Tool.cs L605-621). So "cannot charge" and "does not swing" are different
   * statements, and only the first one is true — the swing still goes out, fires {@link Farmer#useTool} at its
   * third frame, and releases the farmer at its last. The one path that genuinely declines is `instantUse`
   * (L638-644), which runs its action inline and clears `UsingTool` itself; `Game1.pressUseToolButton` reads
   * that back at L11704 and puts the farmer's old facing back.
   *
   * `isEmoteAnimating` (L6853-6856) cuts a shrug short when the player swings through it; reduced to the
   * emote flag below.
   *
   * @returns {boolean} true when the swing is running, i.e. `UsingTool` is still set — the test
   *   `Game1.pressUseToolButton` L11704 makes before it undoes the facing change.
   */
  beginUsingTool() {
    if (!this.currentTool) return false; // L6857
    this.canMove = false; // L6859
    this.usingTool = true; // L6860
    this.canReleaseTool = true; // L6861
    this.isEmoting = false; // L6853-6856, in reduced form
    this.currentTool.beginUsing(
      this.currentLocation,
      this.lastClick.x | 0,
      this.lastClick.y | 0,
      this,
    ); // L6862
    return this.usingTool; // Game1.cs L11704
  }

  /**
   * `Farmer.EndUsingTool()` (L6866-6876) → `performEndUsingTool` (L6878-6885). The whole method is a null
   * call on the tool: `CurrentTool?.endUsing(currentLocation, this)`.
   *
   * It is safe to call at any time — an un-typed `Tool.endUsing` just clears the release latch — and the
   * source relies on that, calling it from eleven places including the tool's own `DoFunction` (L9067) and
   * `Tool.beginUsing`'s "this tool cannot charge" return (Tool.cs L634).
   *
   * What makes it more than a flag write is the tail of `Tool.endUsing` (L605-621): for anything that is not
   * a weapon, pan, shears, milk pail, slingshot or rod, `endUsing` calls `FarmerSprite.animateOnce(160|168|
   * 176|184, ...)`, and **that** is where a swing begins. So ending the hold is the start of the action: the
   * hoe's `DoFunction` runs at frame 68, ~190 ms after this call, and the farmer walks again ~300 ms after
   * that. {@link Farmer#beginToolSwing} is this port's stand-in for the `animateOnce`.
   *
   * @returns {boolean} true when a swing is now in flight.
   */
  endUsingTool() {
    this.isEmoting = false; // L6880-6883, as above
    const tool = this.currentTool;
    tool?.endUsing?.(this.currentLocation, this); // L6884
    // L605-621's type test, in the same words the source writes it: the five tool types that get no swing
    // animation all handle their own release, and none of them exist in this port yet.
    if (tool && !tool.instantUse && tool.runsSwingAnimation?.() !== false) return this.beginToolSwing() != null;
    return false;
  }

  /**
   * `Farmer.canMoveNow(Farmer who)` (L6789-6797) — the end of a swing, and the only thing that gives
   * movement back after {@link Farmer#beginUsingTool} took it away. `Tool.beginUsing` L632-636 hands it back
   * by calling `EndUsingTool`, i.e. by starting a swing that ends here; the `instantUse` and empty-can paths
   * (L641, L671) set it directly.
   *
   * It is `FarmerSprite`'s last-frame behavior — `new AnimationFrame(70, 75, ..., Farmer.canMoveNow,
   * behaviorAtEndOfFrame: true)` (L1273) — which is the second half of why a swing has weight: the tool has
   * already hit the ground at frame 68, and the farmer still cannot step for 245 ms after that.
   *
   * `usingTool = false` (L6792) is what reopens the input gate (`canReadInput`, and `movePosition`'s
   * `!UsingTool` test at L8587), and the two velocity writes (L6795-6796) are what makes a knockback expire
   * with the swing rather than sliding the farmer after it. `PauseForSingleAnimation` (L6794) is
   * {@link Farmer#pauseForSingleAnimation}, the same flag `halt()` consults at L8159.
   *
   * @returns {void}
   */
  canMoveNow() {
    this.canMove = true; // L6791
    this.usingTool = false; // L6792
    this.usingSlingshot = false; // L6793: no slingshot in this port; the flag is kept so the line is honest
    this.pauseForSingleAnimation = false; // L6794
    this.xVelocity = 0; // L6795
    this.yVelocity = 0; // L6796
  }

  /**
   * `Farmer.forceCanMove()` (L7128-7143) — the recovery path, for when a swing's animation will never finish.
   *
   * The shipped game calls it from places that cut an animation short: loading a save, warped teleport, the
   * end of a cutscene, `Game1.RespawnPlayer`. What makes it different from {@link Farmer#canMoveNow} is the
   * first half: it also drops the held direction keys (L7131), the eat-in-progress flag (L7132), the host's
   * clock gates (L7130, L7134-7135) and the fishing-rod latch (L7139-7142). `canMoveNow` is an animation
   * frame finishing normally; this one is somebody deciding the animation is never going to finish.
   *
   * It matters to a host for exactly one reason: a swing is the only state in this phase that makes the
   * farmer unable to walk, and `canMove` is only ever handed back by `canMoveNow`, which is the last frame of
   * that animation. Abandon a swing without the recovery call and the farmer is frozen in place with the key
   * held — which is the state this method exists to escape.
   *
   * @returns {void}
   */
  forceCanMove() {
    this.forceTimePass = false; // L7130
    this.movementDirections.length = 0; // L7131: `Clear()`, and the array is shared with `setMoving`
    this.isEating = false; // L7132
    this.canMove = true; // L7133
    // L7134-7135: `Game1.freezeControls = false; Game1.freezePause = 0;` — the host's own clock gates, which
    // `GameEngine` owns here (`freezeControls` is `engine.systems` gate, `pauseTimeMs` the farmer's mirror).
    this.usingTool = false; // L7136
    this.usingSlingshot = false; // L7137
    this.pauseForSingleAnimation = false; // L7138: `FarmerSprite.PauseForSingleAnimation`
    if (this.currentTool?.toolType === 'FishingRod') {
      this.currentTool.isFishing = false; // L7139-7142: no rod in this port yet; the pattern match is the gate
    }
  }

  /**
   * `Farmer.completelyStopAnimatingOrDoingAction()` (L9058-9089) — the abort-everything recovery. Where
   * {@link Farmer#forceCanMove} hands movement back, this also ends the hold, clears the eating and
   * slingshot latches, zeroes velocity through {@link Farmer#halt}, and resets the sword's special-move
   * latch. The source calls it from the melee weapon's own press gate (MeleeWeapon.cs L490) and from
   * `DoDamage`'s horse arm (MeleeWeapon.cs L1412); both call sites are ported here, so the method lives.
   *
   * Reductions: `EndEmoteAnimation` (L9063) is the emote flag the rest of the port uses; the
   * FishingRod reset (L9068-9071), the slingshot `finish()` (L9073-9076) and `Sprite.StopAnimation()`
   * (L9083) are not ported.
   *
   * @returns {void}
   */
  completelyStopAnimatingOrDoingAction() {
    this.canMove = !this.eventUp; // L9060
    if (this.isEmoting) {
      this.isEmoting = false; // L9061-9064: `isEmoteAnimating` → `EndEmoteAnimation()`, reduced to the emote flag as above
    }
    if (this.usingTool) {
      this.endUsingTool(); // L9065-9067 — L9068-9071: the FishingRod's `resetState()`, not ported
    }
    // L9073-9076: `usingSlingshot && CurrentTool is Slingshot` → `finish()` — not ported.
    this.usingTool = false; // L9077
    this.isEating = false; // L9078
    this.pauseForSingleAnimation = false; // L9079: `FarmerSprite.PauseForSingleAnimation`
    this.usingSlingshot = false; // L9080
    this.canReleaseTool = false; // L9081
    this.halt(); // L9082
    // L9083: `Sprite.StopAnimation()` — animation, not ported.
    if (this.currentTool?.toolType === 'MeleeWeapon') {
      this.currentTool.isOnSpecial = false; // L9084-9087: the weapon's special-move latch
    }
    this.stopJittering(); // L9088
  }

  /**
   * Builds the swing animation `Tool.endUsing` would have started, from {@link TOOL_SWINGS}, and puts it on
   * the clock. Called from {@link Farmer#endUsingTool}, which is the source's own entry point — `endUsing`'s
   * `animateOnce` is the swing, and this is the same thing without a sprite sheet.
   *
   * The arithmetic worth reading twice is where the charge enters. `FarmerSprite.cs` L1272 builds the hold
   * frame as `(170 + toolPower * 30) * toolSpeedModifier`: the power bonus is added **before** the tool's speed
   * modifier multiplies it, so a fast tool shortens the charged pause too, not just the wind-up. Then
   * `animateOnce`'s exhausted pass (L690-696) doubles whatever the builder produced, and its test is
   * `Stamina <= 0 && usingTool` — `usingTool` is still set here, because {@link Farmer#canMoveNow} is the line
   * that clears it and that has not run yet. So the swing that finishes you off is the slow one, which is what
   * it looks like on screen.
   *
   * `fireAt` is when `Farmer.useTool` runs: the sum of the frames before the use frame, plus the use frame's own
   * length when the behavior is attached to the frame's end (`behaviorAtEndOfFrame: true`, which is how the can
   * is built at L1456 and the hoe is not at L1271).
   *
   * @returns {Object|null} the swing, or `null` when there is nothing to swing.
   */
  beginToolSwing() {
    const tool = this.currentTool;
    if (!tool) return null;
    const shape = TOOL_SWINGS[tool.swingAnimation?.() ?? 'hoe'] ?? TOOL_SWINGS.hoe;
    const modifier = shape.scalesWithTool ? (tool.animationSpeedModifier ?? 1) : 1; // L1173-1176, can frames: n/a
    const doubled = this.stamina <= 0 && this.usingTool ? 2 : 1; // L690-696

    const frames = [];
    let fireAt = 0;
    for (let i = 0; i < shape.frames.length; i++) {
      const built = shape.frames[i] + (i === shape.powerFrame ? SWING_MS_PER_POWER * this.toolPower : 0);
      const ms = Math.trunc(built * modifier) * doubled; // L1269-1273's casts, then L694's `* 2`
      frames.push(ms);
      if (i < shape.useFrame || (i === shape.useFrame && shape.useAtFrameEnd)) fireAt += ms;
    }
    const total = frames.reduce((sum, ms) => sum + ms, 0);

    this.toolSwing = { frames, elapsed: 0, fireAt, total, fired: false };
    return this.toolSwing;
  }

  /**
   * `FarmerSprite.animateOnce(GameTime)` (L837-891) for the one animation a tool uses: advance the swing
   * clock, and run whichever frame behaviors it crossed. Two of the five frames have behaviors that are not
   * sprites — `Farmer.useTool` at frame 68 (L1271) and `Farmer.canMoveNow` at the end of frame 70 (L1273) —
   * and those two are the entire reason the animation exists in a port with no sprite sheet.
   *
   * `Tool.Update(direction, currentAnimationIndex, who)` (L873/L878) is the held-item frame index for the
   * tool's own sprite and is not ported, and neither are the swipe effect (L67's `Farmer.showToolSwipeEffect`,
   * a `TemporaryAnimatedSprite`) or the footstep and sound calls.
   *
   * @param {number} deltaMs `time.ElapsedGameTime.Milliseconds` (L843)
   * @returns {{ fired: boolean, finished: boolean, result: Object|null }} what this frame's clock crossing
   *   produced: the swing's summary when the tool hit, and whether the swing is over.
   */
  tickToolSwing(deltaMs) {
    const swing = this.toolSwing;
    if (!swing) return { fired: false, finished: false, result: null };

    swing.elapsed += Math.max(0, deltaMs); // L843: `timer += ElapsedGameTime`, on the frame's own accumulator
    let fired = false;
    let result = null;
    if (!swing.fired && swing.elapsed >= swing.fireAt) {
      swing.fired = true; // L848-850: past the last frame of the pre-use block, fire the frame behavior
      fired = true;
      result = this.useTool();
    }

    let finished = false;
    if (swing.elapsed >= swing.total) {
      this.toolSwing = null; // L862's `doneWithAnimation()`, for an animation with no `endOfAnimationFunction`
      this.canMoveNow(); // L1273's frame-end behavior
      finished = true;
    }
    return { fired, finished, result };
  }

  /**
   * `Farmer.useTool(Farmer who)` (L6828-6844) — the swing landing on the world, fired from
   * `FarmerSprite`'s third swing frame. This, not `Game1.toolAnimationDone`, is what a normal hoe or
   * watering-can swing runs: `toolAnimationDone` is the path for tools with no animation to wait for.
   *
   * Note what it does **not** do: it leaves `UsingTool` set. The swing is still animating — the farmer is on
   * frame 69, the recovery hold — and {@link Farmer#canMoveNow} clears the flag a few frames later. That is
   * also why `Hoe.DoFunction` can read `who.toolPower` and find the charge this swing was built with: nothing
   * between here and {@link Farmer#endUsingTool} resets it. (`Game1.pressUseToolButton` L11572 does, but only
   * on the next press.)
   *
   * `toolOverrideFunction` (L6830-6833) is how a scripted event makes the farmer swing at something specific;
   * events are not ported, so there is nothing to check.
   *
   * @returns {Object|null} the tool's summary of the swing, also left in
   *   {@link Farmer#toolActionResult} for a host that has no caller to return it to.
   */
  useTool() {
    const tool = this.currentTool;
    if (!tool) return null; // L6834

    const oldStamina = this.stamina; // L6836
    let result = null;
    if (this.isLocalPlayer) {
      // L6839: aimed at `GetToolLocation()`, always at power 1. `Hoe.DoFunction` L60 replaces that with
      // `who.toolPower` before choosing the area, so the charge arrives by way of the farmer.
      const target = this.getToolLocation();
      result = tool.doFunction(this.currentLocation, target.x | 0, target.y | 0, 1, this) ?? null;
    }
    this.toolActionResult = result;
    this.lastClick.x = 0; // L6841: the aim is spent
    this.lastClick.y = 0;
    this.checkForExhaustion(oldStamina); // L6842
    return result;
  }

  /**
   * `Game1.toolAnimationDone(Farmer who)` (Game1.cs L11056-11127). The path a tool takes when there is **no
   * swing animation to wait for**: `Tool.beginUsing` calls it for an `instantUse` tool (Tool.cs L640) and for
   * an empty watering can (L670), and `FarmerSprite.animateBackwardsOnce` calls it when a backwards
   * animation finishes (FarmerSprite.cs L1033). A hoe or a can mid-swing does *not* come through here — that
   * is {@link Farmer#useTool} — but the two do the same four things, so they share the shape.
   *
   * The order matters more than any single line in it:
   *
   *   1. **`oldStamina` is read first** (L11058), before anything is spent, so the exhaustion emote at
   *      L11123-11125 can tell "this swing finished me off" from "I was already out".
   *   2. **No tool, no swing** (L11059-11061): the method returns without touching `UsingTool`, so a farmer
   *      left mid-swing by an unequip stays frozen until something else ends the hold.
   *   3. **`Stamina > 0` is the gate on the whole action** (L11063). At zero, an `instantUse` tool still runs
   *      `DoFunction(0, 0, 0)` (L11106-11109 — note the target and power are literally zero), and everything
   *      else just clears `UsingTool` (L11112). That is the shipped game's exhausted swing: the animation
   *      plays and *nothing happens*, which is why the host must not run its own `DoFunction`.
   *   4. **`powerupLevel` is always `1`** (L11065) and is only ever the stamina argument — `Hoe.DoFunction`
   *      overwrites `power` with `who.toolPower` at Hoe.cs L60 before choosing the area. The charge is
   *      carried by `toolPower`, never by this parameter.
   *   5. `UsingTool = false` is set **before** `DoFunction` runs (L11073 vs L11080/L11098), unlike
   *      {@link Farmer#useTool} which leaves it set. `tilesAffected` reads `who.facingDirection`, so neither
   *      order changes the area, but an `instantUse` tool that looks at `who.usingTool` sees a farmer who has
   *      already stopped swinging.
   *   6. `lastClick = Vector2.Zero` (L11114) ends the aim, which is what makes the next `GetToolLocation()`
   *      answer from facing rather than from a stale cursor position.
   *
   * The watering-can branch (L1074-1087) calls `DoFunction` identically in all four facing cases; the source
   * had per-facing sprite maths inside each case, which is why the decompile shows a switch that does
   * nothing. `MeleeWeapon` (L1088-1091) and `ReturnScepter` (L1094-1097) only reset the held-item sprite.
   * `setRunning(options.autoRun)` (L11115-11118) hands the run key back after the swing, and
   * `FarmerSprite.StopAnimation` (L11119-11122) is animation.
   *
   * @returns {Object|null} what the tool's `doFunction` answered, or `null` when no action ran. A host uses
   *   this to paint the swing's effects; the source paints them from inside `DoFunction` instead.
   */
  toolAnimationDone() {
    const oldStamina = this.stamina; // L11058
    const tool = this.currentTool;
    if (!tool) return null; // L11059-11062

    let result = null;
    if (this.stamina > 0) {
      const powerupLevel = 1; // L11065
      const actionTile = this.getToolLocation(); // L11066
      this.usingTool = false; // L11073 — set before the swing, as above
      // L11074-11087: the watering can's four facing cases, which all call this same line.
      result = tool.doFunction(
        this.currentLocation,
        actionTile.x | 0,
        actionTile.y | 0,
        powerupLevel,
        this,
      ) ?? null;
    } else if (tool.instantUse) {
      result = tool.doFunction(this.currentLocation, 0, 0, 0, this) ?? null; // L11106-11109
    } else {
      this.usingTool = false; // L11112
    }
    this.toolActionResult = result;

    this.lastClick.x = 0; // L11114
    this.lastClick.y = 0;
    if (this.isLocalPlayer && !this.input?.isKeyDown?.('Run')) {
      // L11115-11118: `!GetKeyboardState().IsKeyDown(Keys.LeftShift)` then `setRunning(options.autoRun)` —
      // i.e. resume running only if the run key itself is not what is being held.
      this.setRunning(this.autoRun);
    }
    if (this.stamina <= 0 && oldStamina > 0) this.doEmote(EMOTE_EXHAUSTED); // L11123-11125
    return result;
  }

  /**
   * `Farmer.toolPowerIncrease()` (L6962-7041) — one notch further on the charge.
   *
   * The state changes are three: `toolPower++`, the pickaxe jumping straight over the second charge
   * (L6973-6976, because a pickaxe's level-1 swing would otherwise be a weaker version of its level-2
   * swing), and `jitterStrength` stepping 0.25 → 0.5 → 1 → 2 → 3 (L6987/6995/7003/7007) as the sprite
   * shakes harder. `toolPitchAccumulator` (L6969-6971) resets the audio pitch at the start of a hold.
   *
   * Not ported: the `Pan` early return (L6964-6967), every `FarmerSprite.CurrentFrame` write (L6983-6994),
   * the two `TemporaryAnimatedSprite` charge bursts (L7037-7038), and `Game1.playSound("toolCharge", pitch)`
   * with its day-seeded random pitch (L7039-7040).
   *
   * @returns {number} the new `toolPower`, for a caller that wants to paint the arc.
   */
  toolPowerIncrease() {
    this.toolPower += 1; // L6972
    if (this.currentTool?.toolType === 'Pickaxe' && this.toolPower === 1) {
      this.toolPower += 2; // L6973-6976
    }
    this.jitterStrength = JITTER_STRENGTH_BY_POWER[Math.min(this.toolPower, 5)] ?? 0; // L6979-7009
    return this.toolPower;
  }

  /**
   * The charge accumulator from `Game1.Update` (L13011-13032), on the farmer because every field it reads
   * belongs to the farmer or to the tool. It runs once per frame *while the use key is still held*.
   *
   * The gate is `CurrentTool != null && held && canReleaseTool && !dialogueUp && Stamina >= 1 && !(tool is
   * FishingRod)` (L13011) — so an exhausted farmer never starts charging, which is the same reason the swing
   * itself is swallowed at `Game1.toolAnimationDone` L11063. Then one of two things happens (L13014-13031):
   * `toolHold` is either armed to `600 * AnimationSpeedModifier` ms, or it counts down and fires
   * {@link Farmer#toolPowerIncrease} when it reaches zero.
   *
   * The `600` is `Game1.toolHoldPerPowerupLevel` (Game1.cs L345). The charge only advances while
   * `upgradeLevel + reachingBonus > toolPower`, so a **stone tool (`upgradeLevel` 0) never charges at all** —
   * holding the key on a stone hoe does nothing, and every swing is a single tile. That is not a missing
   * feature: it is why the first upgrade is the one that changes how the farm plays.
   *
   * @param {number} deltaMs `time.ElapsedGameTime.Milliseconds` (L13026)
   * @param {Object} [context] the frame's conditions, all six of L13011 except the tool-null test
   * @param {boolean} [context.held] `flag2`: the use key is still down
   * @param {boolean} [context.dialogueUp=false] `dialogueUp`
   * @param {boolean} [context.blocked=false] `flag3`: a menu, a rideable, or a cutscene owns input
   * @param {number} [context.reachingBonus=0] `num` at L13013: the `ReachingToolEnchantment` level.
   *   Enchantments are out of scope for this port, so a caller with none passes nothing.
   * @returns {boolean} true when this frame's countdown completed a charge
   */
  tickToolCharge(deltaMs, context = {}) {
    const tool = this.currentTool;
    if (!tool) return false;
    const { held = false, dialogueUp = false, blocked = false, reachingBonus = 0 } = context;
    if (!held || !this.canReleaseTool || dialogueUp || blocked) return false;
    if (this.stamina < 1) return false; // L13011's `player.Stamina >= 1f`

    const charged = tool.upgradeLevel + reachingBonus > this.toolPower; // L13014 / L13024
    if (!charged) return false;

    if (this.toolHold <= 0) {
      // L13016-13022: `num2` is `CurrentTool.AnimationSpeedModifier`, 1 for a tool that has none.
      this.toolHold = Math.round(TOOL_HOLD_PER_POWER_LEVEL * (tool.animationSpeedModifier ?? 1));
      this.toolHoldStartTime = this.toolHold;
      return false;
    }
    this.toolHold -= deltaMs;
    if (this.toolHold > 0) return false;
    this.toolPowerIncrease(); // L13029
    return true;
  }

  /**
   * `Farmer.checkForExhaustion(float oldStamina)` (L6887-6906), the tail every `DoFunction` calls after
   * paying for a swing. Exhaustion is a one-way flag for the day (`exhausted`, L6902-6905) plus the two
   * messages and the `doEmote(36)` collapse (L6895-6896) — the animation the player sees when the last of
   * the energy goes.
   *
   * The 15-point warning at L6898 is `Game1.showGlobalMessage`, which this project renders through the
   * toast queue, so it is reported as a return value instead of shown from here.
   *
   * @param {number} oldStamina the farmer's stamina before the swing spent it
   * @returns {{ exhaustedNow: boolean, lowWarning: boolean }} which messages this call should show
   */
  checkForExhaustion(oldStamina) {
    const out = { exhaustedNow: false, lowWarning: false };
    if (this.stamina <= 0 && oldStamina > 0) {
      // L6891-6894: "You are too exhausted to do anything else" — the global message, once per day.
      out.exhaustedNow = !this.exhausted && this.isLocalPlayer;
      this.setRunning(false); // L6895
      this.doEmote(EMOTE_EXHAUSTED); // L6896: emote 36
    } else if (this.stamina <= 15 && oldStamina > 15 && this.isLocalPlayer) {
      out.lowWarning = true; // L6898-6901: the "you're about to run out" warning
    }
    if (this.stamina <= 0) this.exhausted = true; // L6902-6905
    return out;
  }

  /**
   * `Farmer.stopJittering()` (L8180-8184): both halves of the shake go to zero together. `jitter` is the
   * per-frame offset the sprite is drawn at, so clearing `jitterStrength` alone would leave one last
   * displaced frame on screen.
   */
  stopJittering() {
    this.jitterStrength = 0; // L8182
    this.jitter.x = 0; // L8183
    this.jitter.y = 0;
  }

  /**
   * `Farmer.doEmote(int whichEmote)` (L9091-9100): start a shrug, a wave, the exhausted collapse. The
   * guard is the interesting part — a farmer who is already emoting, or is inside a cutscene, never starts
   * a second one, which is what keeps an empty watering can held on the ground from re-triggering every
   * frame (the latch for that is `WateringCan._emptyCanPlayed`, L221-229 of `WateringCan.cs`).
   *
   * The frame timing the source drives from here (`currentEmoteFrame`, `emoteInterval`, L9097-9098) is
   * animation and is not ported, so `isEmoting` only clears on the next {@link Farmer#beginUsingTool}.
   *
   * @param {number} whichEmote the emote row in `Characters.lua`; see {@link EMOTE_EXHAUSTED}
   * @returns {boolean} true when this call is the one that started the emote
   */
  doEmote(whichEmote) {
    if (this.eventUp || this.isEmoting) return false; // L9093
    this.isEmoting = true; // L9095
    this.currentEmote = whichEmote; // L9096
    return true;
  }

  // ------------------------------------------------------------------ the damage surface (Phase 13)

  /**
   * `Farmer.CanBeDamaged()` (L7318-7325): can a hit land on this farmer right now? The source's gate
   * is `!IsDedicatedPlayer && !temporarilyInvincible && !isEating && !Game1.fadeToBlack`, returning
   * `!hasBuff("21")` when it passes. Reductions: single-player, so `IsDedicatedPlayer` is false;
   * `Game1.fadeToBlack` (the blackout between scenes) is unported; and `hasBuff("21")` — the yoba
   * curse — stays unported with the rest of the buffs (L331), so the answer reduces to the two
   * fields this port carries.
   * @returns {boolean}
   */
  canBeDamaged() {
    return !this.temporarilyInvincible && !this.isEating; // L7320-7322
  }

  /**
   * M4 (Q-152): drains stamina WITHOUT the exhaustion or fail machinery — the Wisp-Lure's contact
   * drain (10 points, {@link WispLure}'s `staminaDrain`) lands here. Clamped at 0, and
   * {@link Farmer#checkForExhaustion} is deliberately NOT called, so a drained bar never collapses
   * the farmer and never raises the Cozy Fail State (the consult's risk: "the Wisp's stamina drain
   * clamps at 0 and must NOT trigger fail/exhaustion"). The fail state is Chunk 5's
   * `resolveCozyFail`, driven by 0 HP or the 2:00 AM pass-out — never by stamina.
   * @param {number} amount the stamina to drain (positive)
   * @returns {number} the stamina actually lost (clamped by what the bar held)
   */
  drainStamina(amount) { // audit-ignore-citation: M4 demo mechanic (Q-152) — no C# counterpart; the ported farmer has no stamina drain path
    if (!(amount > 0)) return 0;
    const before = this.stamina;
    this.stamina = Math.max(0, this.stamina - amount);
    return before - this.stamina;
  }

  /**
   * `Farmer.takeDamage(int damage, bool overrideParry, Monster damager)` (L7327-7438): a monster (or
   * anything else that can hurt the farmer) lands a hit. The surviving core, in source order:
   *
   *   - the event/dedicated-server/pass-out/bed gate (L7329-7332) reduces to `eventUp` — the demo
   *     never runs an event, has no server, and `FarmerSprite.isPassingOut` / `isInBed` are unported;
   *   - the parry branch (L7333-7342) is **not ported**: it needs the weapon's special move
   *     (`isOnSpecial` + `type.Value == 3`, and the sword's special is unwired) and the damager's
   *     `parried` callback, so damage always takes the `else` arm;
   *   - `monsterDamageCapable` (L7334) reduces to `damager == null || !damager.isInvincible()` —
   *     the ring-520 slime-armor clause stays unported with the rings;
   *   - the jitter (L7350): `damage += Next(min(-1, -damage/8), max(1, damage/8))`. The source's `/`
   *     is C# integer division (truncates toward zero) — `Math.trunc` — and `Next(int, int)` is
   *     max-exclusive, so `NextMin`;
   *   - the defense halving (L7356-7359): when defense is at least half the damage, a random
   *     `Next(3)/10` fraction is shaved off it (`(int)` cast → `Math.trunc`);
   *   - the ring-839 counter-damage (L7360-7373), the ring-524/yoba dodge (L7374-7379), the rumble
   *     (L7380), the DesertFestival calico adjustment (L7382-7394), the trinket hooks (L7396-7399)
   *     and the ring-863 daily revive (L7400-7428) are all **not ported** — rings, trinkets,
   *     festivals and the stats system are unported;
   *   - `damage = max(1, damage - defense)` (L7381), `health = max(0, health - damage)` (L7395);
   *   - the invincibility window (L7429-7432): the duration is the plain 1200 — the ring-861
   *     `* 400` bonus is unported;
   *   - the red damage number over the standing pixel (L7433-7434), via {@link Debris#fromNumber};
   *   - the "ow" sound and `Game1.hitShakeTimer` (L7435-7436) — audio and render, unported.
   *
   * `damager?.onDealContactDamage(this)` (L7349) is skipped too: the `Monster` base is an empty
   * virtual (Monster.cs L327-329) and the only override is `GreenSlime.onDealContactDamage`
   * (GreenSlime.cs L471-479), whose whole body is a `applyBuff("13")` application — buffs unported.
   *
   * @param {number} damage the incoming damage, before jitter and defense (L7327)
   * @param {boolean} overrideParry the source's parry-bypass flag; meaningless here (the parry
   *   branch is unported) but carried so the call shape matches the source (L7327)
   * @param {object|null} damager the monster that hit, or `null` for environment damage (L7327)
   */
  takeDamage(damage, overrideParry, damager) {
    if (this.eventUp) {
      return; // L7329-7332: the event gate (the other three arms are unported)
    }
    // L7333-7342: the parry branch — unported (see the header). L7334 reduces to the invincibility
    // test; L7336 is {@link Farmer#canBeDamaged}.
    const monsterDamageCapable = damager == null || !damager.isInvincible();
    const playerDamageable = this.canBeDamaged();
    if (!(monsterDamageCapable && playerDamageable)) {
      return; // L7345-7348: the source's `!(monsterDamageCapable & playerDamageable)` early-out
    }
    // L7349: `damager?.onDealContactDamage(this)` — skipped (see the header).
    // L7350: the jitter. `Game1.random.Next(min, max)` is max-exclusive -> `NextMin`; the source's
    // integer division truncates toward zero -> `Math.trunc`.
    damage += this.game1Random.NextMin(Math.min(-1, -Math.trunc(damage / 8)), Math.max(1, Math.trunc(damage / 8)));
    // L7351: `buffs.Defense` -> the port-side stand-in field. L7352-7355: the `Book_Defense` stat
    // bonus stays unported with the stats system.
    let defense = this.defense; // L7351: `int defense = buffs.Defense` — reassigned by the halving arm below
    if (defense >= damage * 0.5) {
      // L7356-7359: `(float)defense >= (float)damage * 0.5f`, then shave `Next(3)/10` of it off.
      defense -= Math.trunc((defense * this.game1Random.Next(3)) / 10);
    }
    // L7360-7373: the ring-839 counter-damage branch — rings unported.
    // L7374-7379: the ring-524/yoba dodge — rings unported.
    // L7380: the rumble — controller feedback, unported.
    damage = Math.max(1, damage - defense); // L7381
    // L7382-7394: the DesertFestival calico-statue adjustment — the demo has no festivals.
    this.health = Math.max(0, this.health - damage); // L7395
    // M4 seam (Q-152): the 0-HP trigger for the Cozy Fail State. Chunk 5's `resolveCozyFail` reads
    // `isDowned` (and the shell's 2:00 AM pass-out is the other trigger); the fail itself is never
    // resolved here — the save is not touched, and the wake is the shell's sleep path.
    if (this.health <= 0) this.isDowned = true;
    // L7396-7399: the trinket damage hooks — trinkets unported.
    // L7400-7428: the ring-863 daily revive — rings unported.
    this.temporarilyInvincible = true; // L7429
    this.flashDuringThisTemporaryInvincibility = true; // L7430
    this.temporaryInvincibilityTimer = 0; // L7431
    this.currentTemporaryInvincibilityDuration = 1200; // L7432: `1200 + ring-861 multiplier * 400`; rings unported
    const standing = this.standingPixel; // L7433: `Point standingPixel = StandingPixel`
    this.currentLocation?.debris?.push(
      // L7434: `new Debris(damage, new Vector2(standingPixel.X + 8, standingPixel.Y), Color.Red, 1f, this)`
      // — the scatter reference is `Game1.player.Position` (this farmer) and the RNG is
      // `Game1.random` ({@link Farmer#game1Random}).
      Debris.fromNumber(damage, { x: standing.x + 8, y: standing.y }, COLOR_RED, 1, this, this.position, this.game1Random)
    );
    // L7435-7436: `playNearbySoundAll("ow")` and `Game1.hitShakeTimer = 100 * damage` — unported.
  }

  /**
   * `Farmer.checkDamage(GameLocation location)` (L7454-7479): the contact-damage sweep — every
   * monster overlapping the farmer this tick gets to hit once. The source runs it from the end of
   * `Farmer.Update` (L7810), which {@link Farmer#update} mirrors. Reductions:
   *
   *   - the `is Monster` test (L7462) answers nominally through {@link Character#isMonster};
   *   - the parry arm (L7468-7471) is **not ported** — same reason as in {@link Farmer#takeDamage}
   *     (the sword's special move is unwired) — so the plain arm (L7474) always runs: the monster's
   *     damage plus a `Next(-D/4, D/4)` jitter (C# integer division → `Math.trunc`, max-exclusive
   *     → `NextMin`), floored at 1;
   *   - the `i < location.characters.Count` re-check (L7462) is kept: the list can shrink
   *     mid-loop when an earlier iteration's damage kills a monster.
   *
   * @param {object|null} location the location whose characters to sweep — the source's parameter;
   *   the demo's seam is {@link Farmer#currentLocation} (kept current by `addCharacter`,
   *   GameLocation.js L1457-1463), which is what {@link Farmer#update} passes
   */
  checkDamage(location) {
    if (this.eventUp) {
      return; // L7456-7459: `if (Game1.eventUp) return;`
    }
    const characters = location?.characters ?? [];
    for (let i = characters.length - 1; i >= 0; i--) {
      if (i >= characters.length) continue; // L7462's `i < location.characters.Count` re-check
      const monster = characters[i];
      if (!monster.isMonster || !monster.OverlapsFarmerForDamage(this)) continue; // L7462
      monster.currentLocation = location; // L7464
      monster.collisionWithFarmerBehavior(); // L7465
      if (monster.DamageToFarmer > 0) {
        // L7466-7475: the parry arm (L7468-7471) is unported; the plain arm's jitter is
        // `Next(-D/4, D/4)` with C# integer division -> `Math.trunc`, floored at 1 (L7474).
        const d = monster.DamageToFarmer;
        // M4 (Q-152): capture the hit gate BEFORE `takeDamage` arms the i-frame window — the Wisp's
        // drain must land exactly when its health damage does, and `canBeDamaged()` reads false the
        // moment the first monster's hit sets `temporarilyInvincible`. Mirrors takeDamage's own
        // `monsterDamageCapable && playerDamageable` gate (L7334-7348).
        const hitLands = !monster.isInvincible() && this.canBeDamaged();
        this.takeDamage(Math.max(1, d + this.game1Random.NextMin(-Math.trunc(d / 4), Math.trunc(d / 4))), false, monster);
        // M4 (Q-152): the Wisp-Lure's contact drain — clamped at 0, no exhaustion, no fail state.
        if (monster.staminaDrain > 0 && hitLands) this.drainStamina(monster.staminaDrain);
      }
    }
  }


  // ------------------------------------------------------------------ recipe data (crafting phase)

  /**
   * `Farmer.getItemCount(string itemId)` (L3250-3253): how many of `itemId` the backpack holds.
   * The `[Obsolete]` attribute (L3249) says most code should use `Items.CountId` instead, but the
   * id can be a category number or `-777` (seasonal wild seeds), which `CountId` cannot — and that
   * flexibility is exactly what `CraftingRecipe.doesFarmerHaveIngredientsInInventory` (L164) and
   * friends rely on. `Items` is the farmer's `Inventory`, read through the ported `items` field.
   * @param {string} itemId
   * @returns {number}
   */
  getItemCount(itemId) {
    return this.getItemCountInList(this.items.items, itemId); // L3252
  }

  /**
   * `Farmer.getItemCountInList(IList<Item> list, string itemId)` (L3256-3267): the same count over
   * a supplied list (the source's callers pass a chest's contents). The walk is **forward**
   * (L3259) — unlike `consumeIngredients`'s and `getCraftableCount`'s backward walks — null slots
   * are skipped (L3261), and matching stacks contribute their full `Stack` (L3263). The match
   * itself is `CraftingRecipe.ItemMatchesForCrafting` (L3261), which lives in the crafting port;
   * Farmer importing the crafting data helper is the safe direction (CraftingRecipe duck-types the
   * farmer and never imports Farmer). Note there is **no `is Object` gate** here (contrast
   * `getCraftableCount`, CraftingRecipe.cs L470/L479): the registry arm compares
   * `QualifiedItemId` on any `Item` shape — the base `Item` class defines it too (Item.cs L187) —
   * so a base `Item` counts here while `getCraftableCount` rejects it. Pinned in
   * `references/quirks.md`.
   * @param {Array<object|null>} list
   * @param {string} itemId
   * @returns {number}
   */
  getItemCountInList(list, itemId) {
    let numberFound = 0; // L3258
    for (let i = 0; i < list.length; i++) {
      // L3259: forward walk, `i++`
      if (list[i] != null && CraftingRecipe.ItemMatchesForCrafting(list[i], itemId)) {
        // L3261: null-safe, registry-free match
        numberFound += list[i].stack; // L3263
      }
    }
    return numberFound; // L3266
  }

  /**
   * `Farmer.knowsRecipe(string name)` (L5615-5626): whether the recipe key (or its base name
   * without a trailing `" Recipe"` suffix) is known. Crafting keys are checked first; if the name
   * is absent there, the cooking keys' answer is returned (L5623) — otherwise the recipe is known
   * (L5625). The dictionaries are the plain `Map`s seeded in the constructor (Farmer.cs L221,
   * L224), read through `craftingRecipes` / `cookingRecipes`.
   * @param {string} name
   * @returns {boolean}
   */
  knowsRecipe(name) {
    if (name.endsWith(' Recipe')) {
      name = name.slice(0, name.length - ' Recipe'.length); // L5617-5620
    }
    if (!this.craftingRecipes.has(name)) {
      return this.cookingRecipes.has(name); // L5621-5624
    }
    return true; // L5625
  }

  /**
   * `Farmer.GetUnmodifiedSkillLevel(int index)` (L7177-7189): the skill level at `index`, ignoring
   * profession/gender modifiers (the "unmodified" half the source's callers care about). The port
   * reads the same fields the movement phase seeded (Farmer.cs L581-596); `0` for an unknown index
   * is the source's `_ =>` arm (L7187).
   * @param {number} index the skill index — see {@link Farmer.getSkillNumberFromName} for the mapping
   * @returns {number}
   */
  getUnmodifiedSkillLevel(index) {
    switch (index) {
      case 0:
        return this.farmingLevel; // L7181
      case 3:
        return this.miningLevel; // L7182
      case 1:
        return this.fishingLevel; // L7183
      case 2:
        return this.foragingLevel; // L7184
      case 5:
        return this.luckLevel; // L7185
      case 4:
        return this.combatLevel; // L7186
      default:
        return 0; // L7187
    }
  }

  /**
   * `Farmer.getSkillNameFromIndex(int index)` (L7191-7203): the display name for a skill index.
   * The names are source literals (not `LoadString`), so they are ported as written; `""` for an
   * unknown index is the `_ =>` arm (L7201).
   * @param {number} index
   * @returns {string}
   */
  static getSkillNameFromIndex(index) {
    switch (index) {
      case 0:
        return 'Farming'; // L7195
      case 3:
        return 'Mining'; // L7196
      case 1:
        return 'Fishing'; // L7197
      case 2:
        return 'Foraging'; // L7198
      case 5:
        return 'Luck'; // L7199
      case 4:
        return 'Combat'; // L7200
      default:
        return ''; // L7201
    }
  }

  /**
   * `Farmer.getSkillNumberFromName(string name)` (L7205-7217): the reverse mapping. Ported here in
   * the Farmer because the source declares it on `Farmer`; `CraftingRecipe.TryParseLevelRequirement`
   * (CraftingRecipe.cs L233) is its only reader in the crafting phase, and that port keeps its own
   * copy of the table — the two stay byte-identical, and this is the citable original.
   * @param {string} name a skill name, case-insensitive (`name.ToLower()`, L7207)
   * @returns {number} the skill index, or -1 for an unknown name (L7215)
   */
  static getSkillNumberFromName(name) {
    switch (name.toLowerCase()) {
      case 'farming':
        return 0; // L7209
      case 'mining':
        return 3; // L7210
      case 'fishing':
        return 1; // L7211
      case 'foraging':
        return 2; // L7212
      case 'luck':
        return 5; // L7213
      case 'combat':
        return 4; // L7214
      default:
        return -1; // L7215
    }
  }

  // ------------------------------------------------------------------ money / XP / upgrades (Phase 14)

  /**
   * `Farmer.Money` getter (L1989-1994): the farmer's gold.
   * @returns {number}
   */
  get money() {
    return this._money; // L1993
  }

  /**
   * `Farmer.Money` setter (L1995-2013): only the local player's money may be written — the throw
   * guard (L1997-2000) is ported verbatim (the source throws `Exception`; the port throws `Error`
   * with the same message). Raising the balance adds the difference to
   * {@link Farmer#totalMoneyEarned} (L2003-2006). The `useSeparateWallets` stat arm (L2007-2010)
   * and `checkForMoneyAchievements` (L2011) are unported and skipped.
   * @param {number} value
   */
  set money(value) {
    if (!this.isLocalPlayer) {
      throw new Error("Cannot change another farmer's money. Use Game1.player.team.SetIndividualMoney"); // L1997-2000
    }
    const previousMoney = this._money; // L2001
    this._money = value; // L2002
    if (value > previousMoney) {
      this.totalMoneyEarned += value - previousMoney; // L2003-2006: `(uint)(value - previousMoney)` — unsigned, but a raise is positive by definition here
    }
  }

  /**
   * `Farmer.addUnearnedMoney(int)` (L2036-2039): add money **without** raising
   * {@link Farmer#totalMoneyEarned} — the direct `_money +=` write that skips the setter (L2038).
   * Used for seeded/reset money so a demo restart doesn't inflate lifetime earnings.
   * @param {number} money
   */
  addUnearnedMoney(money) {
    this._money += money; // L2038
  }

  /**
   * `Farmer.gainExperience(int which, int howMuch)` (L3027-3093): award skill XP and record the
   * level-up points it crosses. Two source branches are skipped: the non-local/server
   * `queueMessage` arm (L3033-3037 — single-player, no server) and the mastery branch (L3038-3047 —
   * `MasteryTrackerMenu` and `Game1.stats` are unported). The `which == 5` early-out (L3029) makes
   * the luck arm of the level switch (L3071-3074) unreachable in the source too; it is kept for
   * 1:1 parity.
   * @param {number} which - the skill index: 0 farming, 1 fishing, 2 foraging, 3 mining, 4 combat, 5 luck.
   * @param {number} howMuch - the XP to add; ignored when `<= 0` (L3029).
   */
  gainExperience(which, howMuch) {
    if (which === 5 || howMuch <= 0) {
      return; // L3029-3032
    }
    // L3033-3037: `!IsLocalPlayer && Game1.IsServer` → queueMessage — unported netcode, skipped.
    // L3038-3047: mastery branch (`Level >= 25`, MasteryTrackerMenu) — unported, skipped.
    const newLevel = Farmer.checkForLevelGain( // L3048
      this.experiencePoints[which],
      this.experiencePoints[which] + howMuch
    );
    this.experiencePoints[which] += howMuch; // L3049
    let oldLevel = -1; // L3050
    if (newLevel !== -1) {
      switch (which) {
        case 0:
          oldLevel = this.farmingLevel; // L3056
          this.farmingLevel = newLevel; // L3057
          break;
        case 3:
          oldLevel = this.miningLevel; // L3060
          this.miningLevel = newLevel; // L3061
          break;
        case 1:
          oldLevel = this.fishingLevel; // L3063
          this.fishingLevel = newLevel; // L3064
          break;
        case 2:
          oldLevel = this.foragingLevel; // L3068
          this.foragingLevel = newLevel; // L3069
          break;
        case 5:
          oldLevel = this.luckLevel; // L3072
          this.luckLevel = newLevel; // L3073
          break;
        case 4:
          oldLevel = this.combatLevel; // L3076
          this.combatLevel = newLevel; // L3077
          break;
      }
    }
    if (newLevel <= oldLevel) {
      return; // L3081-3084
    }
    for (let i = oldLevel + 1; i <= newLevel; i++) {
      this.newLevels.push({ x: which, y: i }); // L3085-3087: `newLevels.Add(new Point(which, i))` — Point unported, `{x, y}` keeps the field names
      // L3088-3091: the "NewIdeas" global message on the first point — the message system is unported.
    }
  }

  /**
   * `Farmer.getEffectiveSkillLevel(int)` (L3095-3107): the skill level with unacknowledged
   * level-up points subtracted — the level a profession choice is made against. The array order
   * is the source's own (L3101): farming, fishing, foraging, mining, combat, luck.
   * @param {number} whichSkill - 0-5; anything else answers `-1` (L3097-3100).
   * @returns {number}
   */
  getEffectiveSkillLevel(whichSkill) {
    if (whichSkill < 0 || whichSkill > 5) {
      return -1; // L3097-3100
    }
    const effectiveSkillLevels = [ // L3101
      this.farmingLevel,
      this.fishingLevel,
      this.foragingLevel,
      this.miningLevel,
      this.combatLevel,
      this.luckLevel,
    ];
    for (let i = 0; i < this.newLevels.length; i++) {
      effectiveSkillLevels[this.newLevels[i].x]--; // L3102-3105: `effectiveSkillLevels[newLevels[i].X]--`
    }
    return effectiveSkillLevels[whichSkill]; // L3106
  }

  /**
   * `Farmer.checkForLevelGain(int, int)` (L3109-3119), a static in the source: the level crossed
   * between two XP totals, or `-1`. Scans levels 10 down to 1 so a multi-level jump reports the
   * highest crossed level (L3111).
   * @param {number} oldXp - `experiencePoints[which]` before the award.
   * @param {number} newXp - the total after the award.
   * @returns {number} 1-10, or -1.
   */
  static checkForLevelGain(oldXp, newXp) {
    for (let level = 10; level >= 1; level--) {
      if (oldXp < Farmer.getBaseExperienceForLevel(level) && newXp >= Farmer.getBaseExperienceForLevel(level)) {
        return level; // L3113-3116
      }
    }
    return -1; // L3118
  }

  /**
   * `Farmer.getBaseExperienceForLevel(int)` (L3121-3137), a static in the source: the XP threshold
   * for levels 1-10; anything else answers `-1` (L3135), which is what makes the scan in
   * {@link Farmer.checkForLevelGain} terminate.
   * @param {number} level
   * @returns {number}
   */
  static getBaseExperienceForLevel(level) {
    switch (level) {
      case 1:
        return 100; // L3125
      case 2:
        return 380; // L3126
      case 3:
        return 770; // L3127
      case 4:
        return 1300; // L3128
      case 5:
        return 2150; // L3129
      case 6:
        return 3300; // L3130
      case 7:
        return 4800; // L3131
      case 8:
        return 6900; // L3132
      case 9:
        return 10000; // L3133
      case 10:
        return 15000; // L3134
      default:
        return -1; // L3135
    }
  }

  /**
   * `Farmer.dayupdate(int)` (L3521-3538), reduced to the tool-upgrade countdown: one source day
   * decrements the blacksmith queue's timer by one (L3535-3538). The rest of the method — sitting,
   * friendships, recipes, daily quests, the house upgrade (L3539-3552), the quest timers
   * (L3553-3565), buffs — is unported. The shell calls this during the night rollover.
   */
  dayupdate() {
    if (this.daysLeftForToolUpgrade > 0) {
      this.daysLeftForToolUpgrade--; // L3535-3538
    }
  }

  // ------------------------------------------------------------------ engine contract

  /**
   * `GameEngine` Updatable: one frame of the farmer's movement, i.e. `Game1`'s keyboard branch
   * followed by `Farmer.Update`'s `MovePosition` (L7799), `updateMovementAnimation` (L7846) and the
   * contact-damage sweep `checkDamage` (L7810).
   *
   * `super.update()` is **not** called. The base class integrates `position.y += yVelocity`, which is
   * the raft/`setTrajectory` sign; `MovePosition` integrates `position.y -= yVelocity` (L8551), the
   * knockback sign. Running both would add the impulse twice and in opposite directions, so the
   * farmer owns its integrator — the same way the source's `Farmer` does, since `Character` has no
   * velocity integration at all.
   *
   * @param {number} deltaTime - seconds since the previous update.
   * @param {{input?: FarmerInput|null}|null} [context] - the only field read is `input`, the
   *   {@link FarmerInput} view the host narrows for the farmer.
   */
  update(deltaTime, context = null) {
    const dt = Number.isFinite(deltaTime) ? Math.max(0, deltaTime) : 0;
    const deltaMs = dt * 1000;
    this.input = context?.input ?? this.input ?? null;

    this.pollInput(this.input);
    this.movePosition(deltaMs);
    this.updateMovementAnimation();
    // L7810: `checkDamage(location)` — the last line of `Farmer.Update`. The source's `location`
    // parameter is `Game1.currentLocation` (Game1.cs L9453), which in single-player is the farmer's
    // own {@link Farmer#currentLocation} (kept current by `addCharacter`).
    this.checkDamage(this.currentLocation);

    this._refreshCache();
  }
}

export default Farmer;
