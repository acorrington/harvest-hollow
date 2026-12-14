/**
 * Character — base spatial/movement entity (Phase 2).
 *
 * Source of truth: `Source Code/StardewValley/Character.cs` (Stardew Valley 1.6.15,
 * ILSpy-style decompile). Line anchors below point into that file unless another file is
 * named. Deliberately NOT ported, per the phase brief:
 *   - every `NetField*` member and its `[XmlIgnore]` / `[XmlElement]` metadata, plus all
 *     multiplayer sync (`NetVector2 position` becomes a plain `{ x, y }` here);
 *   - the real `AnimatedSprite Sprite` and every `SpriteBatch`/texture call (`draw`,
 *     `drawAboveObjects`, `doDraw`, `animate`, `turnToFaceFarmer`, emote and glow bubbles);
 *   - jump/gravity (`yJumpVelocity`, `yJumpGravity` L217-220), `speak()`, NPC dialogue and
 *     marriage state, `checkForTemporaryPassableDirections`. (`temporarySpeedBuff` — L8101 — is read by
 *     {@link Character#getMovementSpeed} as of Phase 12, where `Grass.doCollisionAction` slows the walker;
 *     entities without the field answer `0` through the `?? 0` in that sum.)
 *
 * ## Coordinate space (important)
 * In the source, `Position` is **map pixels at 4x art scale**, i.e. 64 px per tile:
 * `GetBoundingBox()` adds `+8` / `+16` with height `32` (L1355), `Tile` divides the box by
 * 64 (L1172-1175), and `setTileLocation` multiplies by `64f` (L1395). Since Phase 11.0 the
 * simulation runs at exactly that scale — the default tile size is the source's 64 — and the
 * shell scales the view by 0.25 so the world still lands on the demo's 16 px art grid. Every
 * length here is expressed as a fraction of one tile, so an explicit smaller `tileSize`
 * (what the early phases and the art-scale tests use) scales the whole table:
 *
 * | expression               | `tileSize: 64` (default, source) | `tileSize: 16` (art-scale override) |
 * | ------------------------ | ------------------------------- | ----------------------------------- |
 * | `getBoundingBox().x`     | `x + 8`                         | `x + 2`                             |
 * | `getBoundingBox().y`     | `y + 16`                        | `y + 4`                             |
 * | `getBoundingBox().width` | `48`                            | `12`                                |
 * | `getBoundingBox().height`| `32`                            | `8`                                 |
 *
 * The default reproduces the decompiled numbers verbatim.
 *
 * ## Engine contract
 * A `Character` is an Updatable only: register it with `GameEngine.addSystem(character, order)`
 * (`update(deltaTime, context)`, `deltaTime` in **seconds**). Rendering is the shell's job —
 * porting Rule 6 ("state, never pixels") keeps this class free of `draw`, of a buffer `target`
 * and of a paint `order`; the host's `SceneRenderer` walks `location.characters` and paints
 * them instead. `id` only feeds the engine's debug labels; `ignoreFreeze` opts the entity out
 * of input freezing, standing in for the source's `ignoreMovementControls` (L188).
 */

import { SOURCE_TILE_SIZE } from '../constants.js';

/** Facing constants — semantics from `setMovingInFacingDirection` (L637-654) and `getDirection` (L730-750). */
export const FACING = Object.freeze({
  UP: 0,
  RIGHT: 1,
  DOWN: 2,
  LEFT: 3,
});

/** Source's `Rectangle.Empty` (L1351): nothing to draw, nothing to collide with. */
const EMPTY_BOX = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/** One source tick: the decompile adds velocities once per 60 Hz frame. */
const MS_PER_SOURCE_FRAME = 1000 / 60;

/**
 * A mutable pixel coordinate; stands in for `Microsoft.Xna.Framework.Vector2`. The source
 * mutates `Position.X` / `Position.Y` in place (`Farmer.cs` L5686 `position.X +=
 * xVelocity`), so callers may mutate `character.position` the same way.
 *
 * @typedef {{ x: number, y: number }} Vector2
 */

/**
 * An axis-aligned box in {@link Vector2} space; stands in for
 * `Microsoft.Xna.Framework.Rectangle` (`X/Y/Width/Height` in camelCase).
 *
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 */

/**
 * The minimal sprite surface this class needs until the sprite sheets are wired up. It
 * mirrors the two `AnimatedSprite` members the geometry actually reads.
 *
 * @typedef {{ spriteWidth: number, currentFrame: number }} SpriteStub
 */

export class Character {
  /**
   * Default tile size in map pixels: `SOURCE_TILE_SIZE` (64), the decompile's native 4x space.
   * Phase 11.0 made source scale the simulation default; the shell scales the view by 0.25 so
   * it still lands on the demo's 16 px art grid. Art-scale hosts pass an explicit smaller
   * `tileSize` (what the early-phase tests pin).
   * @type {number}
   */
  static TILE_SIZE = SOURCE_TILE_SIZE;

  /**
   * Sprite-cell width used when no sprite is described, i.e. the `16` the source falls back
   * to in `GetSpriteWidthForPositioning()` (L1336-1345).
   * @type {number}
   */
  static DEFAULT_SPRITE_WIDTH = 16;

  /**
   * @param {object} [options]
   * @param {number} [options.x=0] - `Position.X`, drawing-space px from the map's top-left.
   * @param {number} [options.y=0] - `Position.Y`, same space.
   * @param {number} [options.speed=4] - the `speed` stat; the source's NPC default is 4
   *   (L970).
   * @param {number} [options.tileSize=Character.TILE_SIZE] - px per tile for this entity.
   * @param {number} [options.spriteWidth=Character.DEFAULT_SPRITE_WIDTH] - the
   *   `Sprite.SpriteWidth` input to the box width.
   * @param {SpriteStub|null} [options.sprite=undefined] - pass `null` to model the source's
   *   `Sprite == null` state, where `getBoundingBox()` returns an empty rectangle
   *   (L1349-1352); omit for an auto-built stub.
   * @param {boolean} [options.forceOneTileWide=false] - the source's `forceOneTileWide`
   *   `NetBool` (L129-130): clamp the box's width input to one tile.
   * @param {number} [options.facing=FACING.DOWN] - initial `FacingDirection`.
   * @param {number} [options.walkSpeed=0] - manual walk rate in px/frame@60. `0` (the
   *   default) means derive it from the `speed` stat via {@link Character#getMovementSpeed}.
   * @param {boolean} [options.applyMoveFlags=false] - move from `moveUp/Down/Left/Right`
   *   inside `update`, so `setMovingInFacingDirection()` alone walks. Off by default because
   *   the source's base class only integrates `xVelocity`/`yVelocity`; walking lives in
   *   `Farmer`.
   * @param {number} [options.movementMultiplier=0.066] - the source's px-per-stat-ms
   *   constant (`Farmer.cs` L8109).
   * @param {string} [options.id="Character"] - debug label for the engine.
   * @param {string} [options.name=""] - plain stand-in for `NetString name` (L126-127).
   * @param {boolean} [options.ignoreFreeze=false] - engine input-freeze opt-out.
   */
  constructor(options = {}) {
    const {
      x = 0,
      y = 0,
      speed = 4,
      tileSize = Character.TILE_SIZE,
      spriteWidth = Character.DEFAULT_SPRITE_WIDTH,
      sprite = undefined,
      forceOneTileWide = false,
      facing = FACING.DOWN,
      walkSpeed = 0,
      applyMoveFlags = false,
      movementMultiplier = 0.066,
      id = 'Character',
      name = '',
      ignoreFreeze = false,
    } = options;

    // ---- engine integration -----------------------------------------------------
    /** Debug label, surfaced by `GameEngine._label`. */
    this.id = id;
    /** Plain string replacing the source's `NetString name` (L126-127). */
    this.name = name;
    /**
     * Updatable opt-out of engine input freezing — the stand-in for the source's
     * `ignoreMovementControls` (L188). `GameEngine` reads it as `system.ignoreFreeze`.
     * @type {boolean}
     */
    this.ignoreFreeze = ignoreFreeze;

    // ---- space ------------------------------------------------------------------
    /** Pixels per tile for this entity's coordinate space. */
    this.tileSize = tileSize;
    /**
     * Stands in for the source's `AnimatedSprite Sprite`. Only two members are consulted
     * before sprite sheets arrive; setting it to `null` reproduces the source's
     * "no sprite, no box" guard. Replaced by the real sprite in the animation phase.
     * @type {SpriteStub|null}
     */
    this.sprite =
      sprite === undefined ? { spriteWidth, currentFrame: 0 } : sprite;
    /** Source's `forceOneTileWide` (L129-130). */
    this.forceOneTileWide = forceOneTileWide;

    // ---- movement flags: `protected bool moveUp/moveRight/moveDown/moveLeft;` L132-138 --
    /** @type {boolean} */ this.moveUp = false;
    /** @type {boolean} */ this.moveRight = false;
    /** @type {boolean} */ this.moveDown = false;
    /** @type {boolean} */ this.moveLeft = false;
    /** Source's `freezeMotion` (L140): blocks animation, never position. Unused pre-sprites. */
    this.freezeMotion = false;
    /** Source's `stopAnimation` (L172): animation flag only; it does not affect geometry. */
    this.stopAnimation = false;

    /**
     * Pixel coordinates within the current location, ignoring the bounding box, relative to
     * the map's top-left corner — source's `public Vector2 Position` (L327-342).
     * @type {Vector2}
     */
    this.position = { x, y };

    /**
     * Horizontal impulse added straight onto `Position` (field at L177; consumer
     * `Farmer.cs` L5686). Units: px per 60 Hz frame in this entity's space — knockback and
     * raft drift, not walk speed (source magnitudes are 0.3-0.6, raft clamps to ±3).
     * @type {number}
     */
    this.xVelocity = 0;
    /** Vertical impulse, same units as {@link Character#xVelocity} (field at L180). */
    this.yVelocity = 0;

    /**
     * The raw `speed` stat (field L264, ctor arg L569-574). It is **not** a velocity:
     * `Farmer` converts it inside `getMovementSpeed()` (`Farmer.cs` L8101-8128), which is
     * ported as {@link Character#getMovementSpeed}.
     * @type {number}
     */
    this._speed = speed | 0;
    /** The source's `Farmer.addedSpeed` term, kept so callers can grow the stat alike. */
    this.addedSpeed = 0;
    /**
     * The source's `Farmer.movementMultiplier`, which `getMovementSpeed` itself assigns as
     * `0.066f` (`Farmer.cs` L8109). It is the px-per-stat-ms conversion: `speed 4` at 60 Hz
     * yields `4 * 0.066 * 16.67 ≈ 4.4` px per frame in the source's 64 px/tile space, i.e.
     * about four tiles per second.
     * @type {number}
     */
    this.movementMultiplier = movementMultiplier;

    /**
     * `FacingDirection` (L403-413): 0 up, 1 right, 2 down, 3 left.
     * @type {number}
     */
    this._facingDirection = facing;

    /** Walk rate used when `applyMoveFlags` is on, in px/frame@60. */
    this.walkSpeed = walkSpeed;
    this.applyMoveFlags = applyMoveFlags;

    /**
     * `Character.lastClick` (L183), `Vector2.Zero` until something aims. The pixel the player pointed at:
     * the press handler writes it, `Tool.beginUsing` is handed it, and {@link Character#getToolLocation}
     * reads it when the swing has to decide where to land on its own. `Game1.toolAnimationDone` clears it
     * back to zero once the swing resolves (Game1.cs L11114), which is why "zero" is a real value here and
     * not a missing aim.
     * @type {{ x: number, y: number }}
     */
    this.lastClick = { x: 0, y: 0 };

    /**
     * `Character.currentTool`'s stand-in for the type tests in {@link Character#toolLocationOnOwnTile}:
     * `GetToolLocation` asks `Game1.player.CurrentTool.CanUseOnStandingTile()`, and `Character` has no tool
     * of its own — in the source the field is only ever read through the player. Declared `null` here so a
     * bare `Character` answers the same question instead of throwing.
     * @type {Object|null}
     */
    this.currentTool = null;

    this._refreshCache();
  }

  // ------------------------------------------------------------------- properties

  /**
   * Source's `public int Speed { get; set; }` (L391-401) over the `speed` field.
   * @returns {number}
   */
  get speed() {
    return this._speed;
  }

  /** Setter for the source's `Speed` (L397-400): the plain-number arm of the property. @param {number} value */
  set speed(value) {
    this._speed = value | 0;
  }

  /**
   * Source's `public virtual int FacingDirection { get; set; }` (L403-413). Out-of-range
   * writes are ignored, mirroring the guard the source applies in `faceDirection`.
   * @returns {number} 0 up, 1 right, 2 down, 3 left.
   */
  get facingDirection() {
    return this._facingDirection;
  }

  /** Setter for the source's `FacingDirection` (L409-412). @param {number} value - 0 up, 1 right, 2 down, 3 left. */
  set facingDirection(value) {
    const dir = value | 0;
    if (dir < 0 || dir > 3) {
      return;
    }
    this._facingDirection = dir;
  }

  /**
   * Source's `TilePoint` / `Tile` (L360-371): the tile holding the bounding box centre.
   * @returns {Vector2}
   */
  get tile() {
    return { x: this._cachedTile.x, y: this._cachedTile.y };
  }

  /** Alias for {@link Character#tile}, named after the source's `TilePoint` (L377-389, a cached `Point` over the same `Tile` vector). */
  get tilePoint() {
    return this.tile;
  }

  /**
   * Source's `StandingPixel` (L344-358): pixel coordinates at the centre of the bounding
   * box — what `Game1.isIntersecting` and NPC pathing read.
   * @returns {Vector2}
   */
  get standingPixel() {
    return { x: this._cachedStandingPixel.x, y: this._cachedStandingPixel.y };
  }

  /**
   * The nominal type tag for the source's `is Monster` tests — e.g. `Farmer.checkDamage`'s
   * `location.characters[i] is Monster monster` (Farmer.cs L7462). `false` on the base class;
   * `Monster` (and its subclasses) override it to `true`. The port answers these type tests
   * nominally instead of `instanceof` (Rule 4), the same pattern as {@link HoeDirt}'s `isHoeDirt`
   * (HoeDirt.js L324-326) and {@link MineShaft}'s `isGeneratedMineLevel` (MineShaft.js L1082-1084).
   * @returns {boolean}
   */
  get isMonster() {
    return false;
  }

  // -------------------------------------------------------------- movement API

  /**
   * Source's `SetMovingUp(bool b)` (L601-608). Releasing a direction halts, which is the
   * only reason these setters touch velocity in the source at all.
   * @param {boolean} value
   */
  setMovingUp(value) {
    this.moveUp = Boolean(value);
    if (!this.moveUp) {
      this.halt();
    }
  }

  /** Source's `SetMovingRight(bool b)` (L610-617). @param {boolean} value */
  setMovingRight(value) {
    this.moveRight = Boolean(value);
    if (!this.moveRight) {
      this.halt();
    }
  }

  /** Source's `SetMovingDown(bool b)` (L619-626). @param {boolean} value */
  setMovingDown(value) {
    this.moveDown = Boolean(value);
    if (!this.moveDown) {
      this.halt();
    }
  }

  /** Source's `SetMovingLeft(bool b)` (L628-635). @param {boolean} value */
  setMovingLeft(value) {
    this.moveLeft = Boolean(value);
    if (!this.moveLeft) {
      this.halt();
    }
  }

  /**
   * Source's `setMovingInFacingDirection()` (L637-654): start walking where we are looking.
   */
  setMovingInFacingDirection() {
    switch (this._facingDirection) {
      case FACING.UP:
        this.setMovingUp(true);
        break;
      case FACING.RIGHT:
        this.setMovingRight(true);
        break;
      case FACING.DOWN:
        this.setMovingDown(true);
        break;
      case FACING.LEFT:
        this.setMovingLeft(true);
        break;
    }
  }

  /**
   * Source's `Halt()` (L684-691): zero both velocities and drop every move flag.
   */
  halt() {
    this.xVelocity = 0;
    this.yVelocity = 0;
    this.moveUp = false;
    this.moveRight = false;
    this.moveDown = false;
    this.moveLeft = false;
  }

  /**
   * Source's `stopWithoutChangingFrame()` (L1358-1364): clear the flags but keep velocity —
   * the "don't reset the walk frame" variant of halting.
   */
  stopWithoutChangingFrame() {
    this.moveDown = false;
    this.moveLeft = false;
    this.moveRight = false;
    this.moveUp = false;
  }

  /**
   * Source's `setTrajectory(Vector2 trajectory, int faceDirection)` (L673-682): set both
   * velocities and report the direction they imply.
   * @param {number} xVelocity - px/frame@60.
   * @param {number} yVelocity - px/frame@60.
   * @param {boolean} [face=true] - also apply the derived facing.
   * @returns {number} the facing direction implied by the trajectory.
   */
  setTrajectory(xVelocity, yVelocity, face = true) {
    this.xVelocity = xVelocity;
    this.yVelocity = yVelocity;
    const direction = this.getDirection();
    if (face) {
      this.facingDirection = direction;
    }
    return direction;
  }

  /**
   * Source's `faceDirection(int direction, int defaultFacingDirection = -1)` (L713-728):
   * validate, then face. The source additionally re-anchors the sprite row for the new
   * direction; that belongs to the sprite port, not here.
   * @param {number} direction - 0 up, 1 right, 2 down, 3 left.
   * @param {number} [defaultFacingDirection=-1] - fallback when `direction` is out of range.
   * @returns {boolean} whether the facing actually changed.
   */
  faceDirection(direction, defaultFacingDirection = -1) {
    if (direction < 0 || direction > 3) {
      if (defaultFacingDirection < 0 || defaultFacingDirection > 3) {
        return false;
      }
      direction = defaultFacingDirection;
    }
    if (this._facingDirection === direction) {
      return false;
    }
    this._facingDirection = direction;
    return true;
  }

  /**
   * Source's `getDirection()` (L730-750): the direction of the current velocity, falling
   * back to the facing. The source compares magnitudes with `==`, so a perfectly diagonal
   * velocity falls through all eight tests and returns `FacingDirection`; that quirk is
   * reproduced here on purpose.
   * @returns {number} 0 up, 1 right, 2 down, 3 left.
   */
  getDirection() {
    const x = this.xVelocity;
    const y = this.yVelocity;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    if (y < 0 && x >= 0 && ax === ay) {
      return FACING.UP;
    }
    if (y > 0 && x <= 0 && ax === ay) {
      return FACING.DOWN;
    }
    if (y <= 0 && x > 0 && ax === ay) {
      return FACING.RIGHT;
    }
    if (y >= 0 && x < 0 && ax === ay) {
      return FACING.LEFT;
    }
    if (x < 0 && ax > ay) {
      return FACING.LEFT;
    }
    if (x > 0 && ax > ay) {
      return FACING.RIGHT;
    }
    if (y < 0 && ay > ax) {
      return FACING.UP;
    }
    if (y > 0 && ay > ax) {
      return FACING.DOWN;
    }
    return this._facingDirection;
  }

  /**
   * Source's `getFacingDirection()` (L656-671), which derives facing from the sprite row
   * (`currentFrame` 0-3 down, 4-7 right, 8-11 up, 12-15 left). The sprite sheet is not
   * wired up yet, so this reads the stub's frame when one is present and otherwise reports
   * the current facing.
   * @returns {number} 0 up, 1 right, 2 down, 3 left.
   */
  getFacingDirection() {
    if (!this.sprite) {
      return this._facingDirection;
    }
    const frame = this.sprite.currentFrame | 0;
    if (frame < 4) {
      return FACING.DOWN;
    }
    if (frame < 8) {
      return FACING.RIGHT;
    }
    if (frame < 12) {
      return FACING.UP;
    }
    if (frame < 16) {
      return FACING.LEFT;
    }
    return this._facingDirection;
  }

  /**
   * Source's `isMoving()` (L1384-1391): true while any direction flag is set. It ignores
   * velocity, so knockback alone is not "moving" — same as the source.
   * @returns {boolean}
   */
  isMoving() {
    return this.moveUp || this.moveRight || this.moveDown || this.moveLeft;
  }

  /**
   * Source's `setTileLocation(Vector2 tile)` (L1393-1402): centre the sprite on a tile.
   * @param {number} tileX
   * @param {number} tileY
   */
  setTileLocation(tileX, tileY) {
    this.position = {
      x: (tileX + 0.5) * this.tileSize,
      y: (tileY + 0.5) * this.tileSize,
    };
    this._refreshCache();
  }

  /**
   * Centre the **bounding box** on a tile. `setTileLocation` (L1393-1402) centres the sprite origin, which
   * leaves the box centre a whole tile away in the source's own math (`Tile` then reports
   * `tile + 1`); this is the variant gameplay needs when placing an entity on a tile. Because
   * the box centre always sits `tileSize / 2` from `position`, the result is exact at any
   * `tileSize`.
   * @param {number} tileX
   * @param {number} tileY
   */
  centerOnTile(tileX, tileY) { // audit-ignore-citation: gameplay helper, no direct C# counterpart
    this.position.x = (tileX + 0.5) * this.tileSize - this.tileSize / 2;
    this.position.y = (tileY + 0.5) * this.tileSize - this.tileSize / 2;
    this._refreshCache();
  }

  /**
   * The point the entity stands on: bottom-centre of the bounding box. The source has no
   * single name for it, but this is the anchor its depth sorting and shadow placement use.
   * @returns {Vector2}
   */
  feetPoint() { // audit-ignore-citation: demo helper, no C# counterpart
    const box = this.getBoundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height };
  }

  /**
   * Source's `getLocalPosition(Character other)` (L1378-1382): our standing pixel relative
   * to another character's.
   * @param {Character} other
   * @returns {Vector2}
   */
  getLocalPosition(other) {
    const mine = this.standingPixel;
    const theirs = other.standingPixel;
    return { x: mine.x - theirs.x, y: mine.y - theirs.y };
  }

  // ------------------------------------------------------------------- geometry

  /**
   * Source's `GetSpriteWidthForPositioning()` (L1336-1345): `16` when `forceOneTileWide` is
   * set, otherwise `Sprite.SpriteWidth`. Expressed per `tileSize` so a 16-wide sprite yields
   * 16 at `tileSize: 16` and 64 at `tileSize: 64`.
   * @returns {number}
   */
  getSpriteWidthForPositioning() {
    if (this.forceOneTileWide) {
      return this.tileSize;
    }
    const spriteWidth = this.sprite ? this.sprite.spriteWidth : Character.DEFAULT_SPRITE_WIDTH;
    return spriteWidth * (this.tileSize / 16);
  }

  /**
   * Source's `GetBoundingBox()` (L1347-1356):
   * ```csharp
   * if (Sprite == null) return Rectangle.Empty;
   * Vector2 position = Position;
   * int width = GetSpriteWidthForPositioning() * 4 * 3 / 4;
   * return new Rectangle((int)position.X + 8, (int)position.Y + 16, width, 32);
   * ```
   * `* 4 * 3 / 4` scales the 16 px sprite cell into the 4x space and then takes three
   * quarters of it; tile-relatively that is `spriteWidth * 3/4`, giving `48` at
   * `tileSize: 64` and `12` at `tileSize: 16`.
   *
   * A fresh object is returned every call: the source returns a value type and its callers
   * mutate the result (`Farmer.cs` L5683 `collidingBox.X += (int)Math.Ceiling(xVelocity)`),
   * so never hold on to one.
   *
   * @returns {Rect}
   */
  getBoundingBox() {
    if (!this.sprite) {
      return { ...EMPTY_BOX };
    }
    const width = Math.floor(this.getSpriteWidthForPositioning() * (3 / 4));
    const box = {
      x: Math.floor(this.position.x) + Math.floor(this.tileSize / 8),
      y: Math.floor(this.position.y) + Math.floor(this.tileSize / 4),
      width,
      height: Math.floor(this.tileSize / 2),
    };
    this._refreshCache(box);
    return box;
  }

  /**
   * Source's `getStandingPosition()` (L1372-1376): the box centre as a vector.
   * @returns {Vector2}
   */
  getStandingPosition() {
    const box = this.getBoundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  /**
   * `Character.GetToolLocation(Vector2 targetPosition, bool ignoreClick)` (L1193-1241) — the pixel a swing
   * lands on, which is *not* the pixel the player aimed at.
   *
   * The whole method is a choice between two answers, and both of them matter to how the game feels:
   *
   *   - **A click somewhere else moves the aim** (L1211-1231). When `targetPosition` is a real click and
   *     the player is within one tile of it, the swing lands on the clicked pixel — but only when the click
   *     is at least half a tile away from where the player is standing (L1226). A click inside that centre
   *     square falls through to the box answer below, so tapping the ground under your own feet does not
   *     teleport the swing to the cursor.
   *   - **Otherwise the swing is the facing offset** (L1232-1240): four positions, each `48` px beyond the
   *     bounding box in the direction faced — `bb.Y - 48` up, `bb.X + bb.Width + 48` right, and so on. `48`
   *     is three quarters of the source's 64 px tile, which is why it is written as `tileSize * 3/4` here:
   *     at the demo's 16 px tiles the reach shrinks to 12 px, still exactly three quarters of a tile.
   *
   * The first branch of the source (L1196-1210) is the same four offsets at `64` instead of `48`, taken when
   * the aim tile *is* the farmer's own tile and the tool cannot be used while standing on it. It is the
   * shipped game's answer for "why does my hoe hit the tile in front of me when I click my own feet", and it
   * is ported as {@link Character#toolLocationOnOwnTile} because it needs the reach constant twice.
   *
   * `Game1.player` appears throughout the source's conditions because `GetToolLocation` is a base-class
   * method being called for the local player; here it is always `this`, which is what the single-player case
   * compiles to anyway. `Game1.wasMouseVisibleThisFrame` (L1245) is the reason a keyboard swing ignores a
   * stale cursor, and it is the caller's business: pass `ignoreClick = true` for a keyboard swing.
   *
   * @param {{ x: number, y: number }|null} [targetPosition=this.lastClick] the pixel that was aimed at
   * @param {boolean} [ignoreClick=false] L1211: skip the aim branch and use facing
   * @returns {{ x: number, y: number }} world pixels
   */
  getToolLocation(targetPosition = this.lastClick, ignoreClick = false) {
    const aim = targetPosition ?? { x: 0, y: 0 };
    const own = this.toolLocationOnOwnTile(aim);
    if (own) return own; // L1196-1210

    const box = this.getBoundingBox();
    const reach = this.tileSize * (3 / 4); // L1235-1238's 48, in this entity's space
    const center = this.standingPixel; // L1225's `StandingPixel`, in this space
    if (!ignoreClick && !(aim.x === 0 && aim.y === 0) && this.aimIsReachable(aim)) {
      // L1218-1229. `allow_clicking_on_same_tile` (L1214-1217) is the same question the branch above asked,
      // and the tool is only allowed to land underfoot when it says yes.
      if (this.currentTool?.canUseOnStandingTile?.() === true) return { x: aim.x, y: aim.y }; // L1223
      if (Math.abs(aim.x - center.x) >= this.tileSize / 2 || Math.abs(aim.y - center.y) >= this.tileSize / 2) {
        return { x: aim.x, y: aim.y }; // L1226-1229
      }
    }

    switch (this.facingDirection) {
      case FACING.UP:
        return { x: box.x + box.width / 2, y: box.y - reach }; // L1235
      case FACING.RIGHT:
        return { x: box.x + box.width + reach, y: box.y + box.height / 2 }; // L1236
      case FACING.DOWN:
        return { x: box.x + box.width / 2, y: box.y + box.height + reach }; // L1237
      case FACING.LEFT:
        return { x: box.x - reach, y: box.y + box.height / 2 }; // L1238
      default:
        return this.getStandingPosition(); // L1239 — the `_ =>` arm of the switch expression
    }
  }

  /**
   * `Character.GetToolLocation`'s first branch (L1196-1210): the aim when the click landed on the farmer's
   * own tile and the tool is not allowed to be used there. The offsets are a whole tile (64) rather than
   * {@link Character#getToolLocation}'s three quarters, so the swing reaches past the body instead of
   * starting inside it.
   *
   * @param {{ x: number, y: number }} targetPosition
   * @returns {{ x: number, y: number }|null} `null` when the branch does not apply
   */
  toolLocationOnOwnTile(targetPosition) {
    if (this.currentTool && this.currentTool.canUseOnStandingTile()) return null; // L1196
    const tile = this.tilePoint;
    if (Math.trunc(targetPosition.x / this.tileSize) !== tile.x) return null;
    if (Math.trunc(targetPosition.y / this.tileSize) !== tile.y) return null;

    const box = this.getBoundingBox();
    const size = this.tileSize;
    switch (this.facingDirection) {
      case FACING.UP:
        return { x: box.x + box.width / 2, y: box.y - size }; // L1202
      case FACING.RIGHT:
        return { x: box.x + box.width + size, y: box.y + box.height / 2 }; // L1204
      case FACING.DOWN:
        return { x: box.x + box.width / 2, y: box.y + box.height + size }; // L1206
      case FACING.LEFT:
        return { x: box.x - size, y: box.y + box.height / 2 }; // L1208
      default:
        return null; // L1209: the switch has no default, so an unhandled facing falls through both branches
    }
  }

  /**
   * `Utility.withinRadiusOfPlayer(x, y, 1, player)` (Utility.cs L4118-4126): the tile the aim falls in has
   * to be within `tileRadius` Chebyshev distance of the farmer's tile. This is the gate that stops a click
   * on the far side of the farm from steering the swing.
   *
   * @param {{ x: number, y: number }} aim
   * @param {number} [tileRadius=1] the `1` every caller in the source passes
   * @returns {boolean}
   */
  aimIsReachable(aim, tileRadius = 1) {
    const here = this.tilePoint;
    const tile = this.tileSize;
    return (
      Math.abs(Math.trunc(aim.x / tile) - here.x) <= tileRadius &&
      Math.abs(Math.trunc(aim.y / tile) - here.y) <= tileRadius
    );
  }

  /**
   * `Character.getGeneralDirectionTowards(Vector2 target, int yBias, bool opposite, bool useTileCalculations)`
   * (L1252-1289): which of the four facings points at a pixel. This is what makes a click turn the farmer
   * before the swing goes out (`Game1.pressUseToolButton`, Game1.cs L11700-11701), and the answer comes from
   * **tiles**, not pixels, when the target is a tile away (L1258-1270): the comparison is between whole-tile
   * offsets, so standing one tile diagonally off a target reads as a tie and resolves to up or down, never
   * sideways. Only when the target is on the farmer's own tile does the source fall back to sub-tile
   * distance (L1263-1269) — and it multiplies `yBias` by the tile length in that branch (L1268), because the
   * units it is about to compare just changed.
   *
   * `yBias` is how a caller says "prefer the horizontal axis": it is added to the vertical tolerance, so a
   * positive bias makes sideways facing harder to win, not easier. No caller in the demo uses it.
   *
   * @param {{ x: number, y: number }} target world pixels
   * @param {number} [yBias=0] L1276/L1280's slack on the vertical comparison
   * @param {boolean} [opposite=false] L1254: answer with the facing pointing *away* from the target
   * @param {boolean} [useTileCalculations=true] L1258: compare tiles, falling back to pixels on the same one
   * @returns {number} one of {@link FACING}
   */
  getGeneralDirectionTowards(target, yBias = 0, opposite = false, useTileCalculations = true) {
    const sign = opposite ? -1 : 1; // L1254
    const here = this.standingPixel;
    let xDif;
    let yDif;
    let bias = yBias;
    if (useTileCalculations) {
      const tile = this.tilePoint;
      const tx = Math.trunc(target.x / this.tileSize);
      const ty = Math.trunc(target.y / this.tileSize);
      xDif = (tx - tile.x) * sign; // L1261
      yDif = (ty - tile.y) * sign; // L1262
      if (xDif === 0 && yDif === 0) {
        // L1265-1268: same tile, so compare against its centre instead, and re-scale the bias to match.
        const center = { x: (tx + 0.5) * this.tileSize, y: (ty + 0.5) * this.tileSize };
        xDif = Math.trunc(center.x - here.x) * sign;
        yDif = Math.trunc(center.y - here.y) * sign;
        bias *= this.tileSize;
      }
    } else {
      xDif = Math.trunc(target.x - here.x) * sign; // L1273
      yDif = Math.trunc(target.y - here.y) * sign; // L1274
    }

    if (xDif > Math.abs(yDif) + bias) return FACING.RIGHT; // L1276-1279
    if (Math.abs(xDif) > Math.abs(yDif) + bias) return FACING.LEFT; // L1280-1283
    if (yDif > 0 || (here.y - target.y) * sign < 0) return FACING.DOWN; // L1284-1287
    return FACING.UP; // L1288
  }

  /**
   * `Character.getBoundingBox`'s partner in the aim rules, and the one the tool path calls: turn to face a
   * pixel. `faceGeneralDirection` (L1291-1299) is these two lines.
   *
   * @param {{ x: number, y: number }} target world pixels
   * @param {number} [yBias=0] @param {boolean} [opposite=false]
   * @returns {number} the facing now set
   */
  faceGeneralDirection(target, yBias = 0, opposite = false) {
    this.facingDirection = this.getGeneralDirectionTowards(target, yBias, opposite);
    return this.facingDirection;
  }

  /**
   * `Rectangle.Intersects` — the overlap test the source leans on for collision
   * (`Farmer.cs` L6680, L8537).
   * @param {Rect} a
   * @param {Rect} b
   * @returns {boolean}
   */
  static intersects(a, b) {
    return (
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
    );
  }

  /**
   * `Rectangle.Empty` equivalent test (L1351).
   * @param {Rect} box
   * @returns {boolean} true when the box has no area.
   */
  static isEmpty(box) {
    return !(box.width > 0 && box.height > 0);
  }

  // ------------------------------------------------------------ engine contract

  /**
   * `GameEngine` Updatable: apply the current velocity to `Position`.
   *
   * The source has **no** integrator on the base class — `Farmer` adds `xVelocity` /
   * `yVelocity` straight onto `Position` once per frame (`Farmer.cs` L5686), which is why
   * those fields are px/frame@60. Our engine hands `deltaTime` in **seconds**, hence the
   * frames conversion: at the engine's fixed 60 Hz step this adds exactly one source frame
   * of velocity, and a dropped or throttled frame scales the step instead of teleporting.
   *
   * @param {number} deltaTime - seconds since the previous update.
   * @param {object} [context] - the engine, for entities that need game time.
   */
  update(deltaTime, context = null) {
    const dt = Number.isFinite(deltaTime) ? Math.max(0, deltaTime) : 0;
    const deltaMs = dt * 1000;
    const frames = deltaMs / MS_PER_SOURCE_FRAME;

    if (this.applyMoveFlags) {
      const dx = (this.moveRight ? 1 : 0) - (this.moveLeft ? 1 : 0);
      const dy = (this.moveDown ? 1 : 0) - (this.moveUp ? 1 : 0);
      if (dx !== 0 || dy !== 0) {
        const step =
          this.walkSpeed > 0 ? this.walkSpeed * frames : this.getMovementSpeed(deltaMs);
        this.position.x += dx * step;
        this.position.y += dy * step;
      }
    }

    if (this.xVelocity !== 0) {
      this.position.x += this.xVelocity * frames;
    }
    if (this.yVelocity !== 0) {
      this.position.y += this.yVelocity * frames;
    }

    this._refreshCache();
  }

  /**
   * Source's `Farmer.getMovementSpeed()` (`Farmer.cs` L8101-8128), minus the horse, buff and
   * event branches:
   * ```csharp
   * movementMultiplier = 0.066f;
   * movementSpeed = Math.Max(1f, (speed + addedSpeed + temporarySpeedBuff)
   *     * movementMultiplier * Game1.currentGameTime.ElapsedGameTime.Milliseconds);
   * if (movementDirections.Count > 1) movementSpeed *= 0.707f;
   * ```
   * `temporarySpeedBuff` is in the product (L8111) and is read with `?? 0` — `Grass.doCollisionAction`
   * (Grass.cs L193-227) is the first writer (walking through tall grass slows you by -1), and entities
   * that never see grass simply carry no field. The floor `Math.max(1f, …)` in source is `Math.max(scale, …)`
   * here because the whole answer is scaled to `tileSize / 64`.
   * Because the source multiplies by the frame's elapsed milliseconds, the result is already
   * "pixels for this tick" — no extra frame scaling. The source's space is 64 px/tile, so the
   * answer is scaled by `tileSize / 64` to land in this entity's space.
   *
   * @param {number} [deltaMs=MS_PER_SOURCE_FRAME] - elapsed milliseconds for this tick
   *   (the engine's `deltaTime` times 1000).
   * @param {boolean} [diagonal=this.isDiagonal()] - apply the source's 0.707 two-key factor.
   * @returns {number} pixels to add to `position` for this tick.
   */
  getMovementSpeed(deltaMs = MS_PER_SOURCE_FRAME, diagonal = this.isDiagonal()) {
    const scale = this.tileSize / 64;
    const ms = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
    let speed = (this._speed + this.addedSpeed + (this.temporarySpeedBuff ?? 0)) * this.movementMultiplier * ms * scale; // L8111
    speed = Math.max(scale, speed); // L8111 — the source floor is `Math.Max(1f, …)`, scaled here
    if (diagonal) {
      speed *= 0.707;
    }
    return speed;
  }

  /**
   * True when opposite-perpendicular directions are held at once, which is what the source
   * tests with `movementDirections.Count > 1` (`Farmer.cs` L8112`).
   * @returns {boolean}
   */
  isDiagonal() {
    const horizontal = this.moveRight !== this.moveLeft;
    const vertical = this.moveDown !== this.moveUp;
    return horizontal && vertical;
  }

  // ------------------------------------------------------------------ internals

  /**
   * Recompute the two lazily-cached values behind the source's `StandingPixel` (L344-358)
   * and `Tile`/`TilePoint` (L360-371) properties. The source invalidates them on position
   * change; we recompute on read/update, which is cheap and can't go stale.
   * @param {Rect} [box] - box to measure; computed when omitted.
   */
  _refreshCache(box = null) {
    const rect = box ?? this.getBoundingBox();
    this._cachedStandingPixel = {
      x: Math.floor(rect.x + rect.width / 2),
      y: Math.floor(rect.y + rect.height / 2),
    };
    this._cachedTile = {
      x: Math.floor(this._cachedStandingPixel.x / this.tileSize),
      y: Math.floor(this._cachedStandingPixel.y / this.tileSize),
    };
  }

  /** Human-readable snapshot for debugging. */
  toString() { // audit-ignore-citation: debug helper, no C# counterpart
    const tile = this._cachedTile;
    return `Character(${this.name || this.id} tile=${tile.x},${tile.y} facing=${this._facingDirection})`;
  }
}

export default Character;
