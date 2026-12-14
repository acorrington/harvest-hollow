/**
 * verify-farmer.mjs — Phase 3 checks for `js/characters/Farmer.js`.
 *
 * Every expectation is pinned to a line in `Source Code/StardewValley/Farmer.cs` (or `Game1.cs`),
 * because "it feels right" is not a porting standard. Where the decompile is self-contradictory —
 * above all the two opposite `yVelocity` signs — the test asserts the source's own behaviour, so a
 * later "cleanup" that flattens the quirk shows up as a failure instead of a silent sign flip.
 *
 * No DOM stubs are needed: `Farmer.js` imports only ported modules (`Character.js`, `Inventory.js`,
 * `CraftingRecipe.js` — none of which touch the DOM), and the input view is the three-method fake
 * below standing in for the `FarmerInput` contract — the same shape the harness adapter
 * (`games/harvest-hollow/world/farmerInput.js`) narrows the engine's input down to.
 */

import assert from 'node:assert/strict';
import { Farmer, COMMAND, RUN_SPEED, WALK_SPEED } from '../js/characters/Farmer.js';
import { FACING } from '../js/characters/Character.js';
import { createFarmerInput, FARMER_INPUT_ACTIONS } from '../games/harvest-hollow/world/farmerInput.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(`PASS  ${name}`);
  } catch (error) {
    results.push(`FAIL  ${name}\n      ${error.message}`);
  }
}

/** One 60 Hz source frame, in ms — the value `Game1.currentGameTime.ElapsedGameTime` holds. */
const FRAME = 1000 / 60;
const near = (a, b, epsilon = 1e-9) => Math.abs(a - b) < epsilon;

/**
 * Minimal stand-in for `InputManager`: the three lookups `Farmer.pollInput` performs.
 * @param {string[]} held - action names currently down
 * @param {object} [edges] - `{ pressed: [...], released: [...] }`, true for this tick only
 */
function inputStub(held = [], edges = {}) {
  const heldSet = new Set(held);
  const pressed = new Set(edges.pressed ?? []);
  const released = new Set(edges.released ?? []);
  return {
    isKeyDown: (name) => heldSet.has(name),
    wasKeyPressed: (name) => pressed.has(name),
    wasKeyReleased: (name) => released.has(name),
  };
}

/** A farmer in the demo's 16 px space unless a test asks for the source's 64 px space. */
function makeFarmer(options = {}) {
  return new Farmer({ tileSize: 16, ...options });
}

/**
 * A location built from solid rectangles — the stand-in for `isCollidingPosition`. Records every box
 * it is asked about, so a test can assert on the probe itself rather than inferring it.
 * @param {Array<{x: number, y: number, width: number, height: number}>} solids
 */
function solidWorld(solids) {
  const probes = [];
  const collides = (box) => {
    probes.push({ ...box });
    return solids.some((s) => overlaps(box, s));
  };
  return { collides, probes };
}

/** `Rectangle.Intersects`. */
function overlaps(a, b) {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

// ---------------------------------------------------------------------------
// The command bytes (Farmer.cs L69-83)
// ---------------------------------------------------------------------------

check('command flags keep the source bit values', () => {
  assert.equal(COMMAND.UP, 1);
  assert.equal(COMMAND.RIGHT, 2);
  assert.equal(COMMAND.DOWN, 4);
  assert.equal(COMMAND.LEFT, 8);
  assert.equal(COMMAND.RUN, 16);
  assert.equal(COMMAND.RELEASE, 32);
  assert.equal(COMMAND.HALT, 64);
  assert.equal(COMMAND.MILLISECONDS_PER_SPEED_UNIT, 64);
});

check('release and run-release commands are release OR direction bit', () => {
  // L6936-6953 spells these as literals (33/34/36/40/48); they are `release | bit` by construction.
  assert.equal(COMMAND.RELEASE_UP, COMMAND.RELEASE | COMMAND.UP);
  assert.equal(COMMAND.RELEASE_RIGHT, COMMAND.RELEASE | COMMAND.RIGHT);
  assert.equal(COMMAND.RELEASE_DOWN, COMMAND.RELEASE | COMMAND.DOWN);
  assert.equal(COMMAND.RELEASE_LEFT, COMMAND.RELEASE | COMMAND.LEFT);
  assert.equal(COMMAND.RUN_RELEASE, COMMAND.RELEASE | COMMAND.RUN);
  assert.equal(COMMAND.RELEASE_UP, 33);
  assert.equal(COMMAND.RELEASE_DOWN, 36);
  assert.equal(COMMAND.RUN_RELEASE, 48);
});

check('halt matches on (command & 0x40) == 64, so 65 halts too (L6955)', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.DOWN);
  farmer.setRunning(true);
  farmer.setMoving(COMMAND.HALT | COMMAND.UP); // 65: the mask, not the exact value, is what matters
  assert.deepEqual(farmer.movementDirections, []);
  assert.equal(farmer.running, false, 'L6958 clears running with the halt');
});

// ---------------------------------------------------------------------------
// movementDirections semantics (L306, L6908-6960)
// ---------------------------------------------------------------------------

check('a press inserts at the front, so the newest direction leads', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.RIGHT);
  farmer.setMoving(COMMAND.DOWN);
  assert.deepEqual(farmer.movementDirections, [FACING.DOWN, FACING.RIGHT], 'L6915 is Insert(0, dir)');
});

check('a third direction is refused by the Count < 2 guard', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.UP);
  farmer.setMoving(COMMAND.RIGHT);
  farmer.setMoving(COMMAND.DOWN); // legal against right, but the list is already full (L6913)
  assert.deepEqual(farmer.movementDirections, [FACING.RIGHT, FACING.UP]);
});

check('opposite directions can never coexist (L6913-6934)', () => {
  const vertical = makeFarmer();
  vertical.setMoving(COMMAND.UP);
  vertical.setMoving(COMMAND.DOWN);
  assert.deepEqual(vertical.movementDirections, [FACING.UP]);

  const horizontal = makeFarmer();
  horizontal.setMoving(COMMAND.RIGHT);
  horizontal.setMoving(COMMAND.LEFT);
  assert.deepEqual(horizontal.movementDirections, [FACING.RIGHT]);
});

check('each release command drops exactly its own direction (L6936-6947)', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.DOWN);
  farmer.setMoving(COMMAND.RIGHT); // list is [right, down]
  farmer.setMoving(COMMAND.RELEASE_RIGHT);
  assert.deepEqual(farmer.movementDirections, [FACING.DOWN]);
  farmer.setMoving(COMMAND.RELEASE_DOWN);
  assert.deepEqual(farmer.movementDirections, []);
});

check('releasing a direction that is not held is a no-op', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.LEFT);
  farmer.setMoving(COMMAND.RELEASE_UP);
  assert.deepEqual(farmer.movementDirections, [FACING.LEFT]);
});

check('setMoving(16) and setMoving(48) route to setRunning (L6948-6953)', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.RUN);
  assert.equal(farmer.running, true);
  assert.equal(farmer.speed, RUN_SPEED);
  farmer.setMoving(COMMAND.RUN_RELEASE);
  assert.equal(farmer.running, false);
  assert.equal(farmer.speed, WALK_SPEED);
});

// ---------------------------------------------------------------------------
// Walk vs. run stats (setRunning, L9106-9149)
// ---------------------------------------------------------------------------

check('walk is speed 2 and run is speed 5', () => {
  const farmer = makeFarmer();
  assert.equal(farmer.speed, 2, 'a fresh farmer walks');
  farmer.setRunning(true);
  assert.equal(farmer.speed, RUN_SPEED, 'L9130');
  farmer.setRunning(false);
  assert.equal(farmer.speed, WALK_SPEED, 'L9134');
});

check('exhaustion drops to a walk and halts a sprinter (L9116-9124)', () => {
  const farmer = makeFarmer();
  farmer.setRunning(true);
  farmer.setMoving(COMMAND.RIGHT);
  farmer.xVelocity = 2;
  farmer.stamina = 0;
  farmer.setRunning(true);
  assert.equal(farmer.running, false, 'no running at zero stamina');
  assert.equal(farmer.speed, WALK_SPEED, 'L9118 pins the stat to 2');
  assert.deepEqual(farmer.movementDirections, [], 'L9121 halts the sprint');
  assert.equal(farmer.xVelocity, 0, 'the halt zeroes the impulse');
});

check('canOnlyWalk refuses running outright (L9108)', () => {
  const farmer = makeFarmer({ canOnlyWalk: true });
  farmer.setRunning(true);
  assert.equal(farmer.running, false);
  farmer.setRunning(true, true); // `force` does not bypass canOnlyWalk in the source either
  assert.equal(farmer.running, false);
});

check('CanMove=false refuses running unless forced (L9125)', () => {
  const farmer = makeFarmer({ canMove: false });
  farmer.setRunning(true);
  assert.equal(farmer.running, false, 'the gate blocks it');
  farmer.setRunning(true, true);
  assert.equal(farmer.running, true, 'force bypasses it');
  assert.equal(farmer.speed, RUN_SPEED);
});

check('holding a tool still swaps the stat so strafing changes speed (L9137-9148)', () => {
  const farmer = makeFarmer({ usingTool: true });
  farmer.setRunning(true);
  assert.equal(farmer.running, true, 'isRunning || !UsingTool passes');
  assert.equal(farmer.speed, RUN_SPEED);
  farmer.setRunning(false);
  assert.equal(farmer.running, false, 'the tool branch at L9137 catches the stop');
  assert.equal(farmer.speed, WALK_SPEED);
});

// ---------------------------------------------------------------------------
// getMovementSpeed (L8101-8128) and the probes (L8186-8226)
// ---------------------------------------------------------------------------

check('getMovementSpeed is (speed + addedSpeed) * 0.066 * ms in the source tile space', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  const expected = Math.max(1, 5 * 0.066 * FRAME);
  assert.ok(near(farmer.getMovementSpeed(FRAME), expected), `${farmer.getMovementSpeed(FRAME)} vs ${expected}`);
  farmer.addedSpeed = 1; // boots / Spurs
  assert.ok(near(farmer.getMovementSpeed(FRAME), Math.max(1, 6 * 0.066 * FRAME)));
});

check('the 0.707 diagonal factor keys off movementDirections, not the move flags (L8112)', () => {
  const farmer = makeFarmer({ speed: 5 });
  const straight = farmer.getMovementSpeed(FRAME);
  farmer.setMoving(COMMAND.RIGHT);
  assert.equal(farmer.isDiagonal(), false, 'one direction is not a diagonal');
  farmer.setMoving(COMMAND.UP);
  assert.equal(farmer.isDiagonal(), true);
  assert.ok(near(farmer.getMovementSpeed(FRAME), straight * 0.707), 'L8114');
});

check('nextPosition offsets the box by ceil(getMovementSpeed) per direction (L8186-8205)', () => {
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320 });
  const step = Math.ceil(farmer.getMovementSpeed(FRAME));
  const box = farmer.getBoundingBox();
  assert.ok(step > 1, `probe should lead by more than a pixel, got ${step}`);
  assert.deepEqual(farmer.nextPosition(FACING.UP), { ...box, y: box.y - step });
  assert.deepEqual(farmer.nextPosition(FACING.RIGHT), { ...box, x: box.x + step });
  assert.deepEqual(farmer.nextPosition(FACING.DOWN), { ...box, y: box.y + step });
  assert.deepEqual(farmer.nextPosition(FACING.LEFT), { ...box, x: box.x - step });
});

check('nextPositionHalf moves half as far and rounds up (L8207-8226)', () => {
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320 });
  const box = farmer.getBoundingBox();
  const full = Math.ceil(farmer.getMovementSpeed(FRAME));
  const half = Math.ceil(farmer.getMovementSpeed(FRAME) / 2);
  assert.ok(half < full);
  assert.equal(farmer.nextPositionHalf(FACING.DOWN).y - box.y, half);
  assert.equal(farmer.nextPositionHalf(FACING.LEFT).x - box.x, -half);
});

check('the probes follow the tick they are called for, not an assumed 60 Hz', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  const before = farmer.tickMs;
  farmer.movePosition(3 * FRAME);
  assert.equal(farmer.tickMs, 3 * FRAME, 'L8192 reads the same ElapsedGameTime as L8580');
  assert.equal(before, FRAME, 'and starts at one source frame');
  const step3 = Math.ceil(farmer.getMovementSpeed(3 * FRAME));
  const step1 = Math.ceil(farmer.getMovementSpeed(FRAME));
  assert.ok(step3 > step1);
  assert.equal(farmer.nextPosition(FACING.DOWN).y - farmer.getBoundingBox().y, step3);
});

// ---------------------------------------------------------------------------
// pollInput (Game1.cs L13053-13109) — the Keyboard.GetState() replacement
// ---------------------------------------------------------------------------

check('pollInput turns a held key into a setMoving press', () => {
  const farmer = makeFarmer();
  farmer.pollInput(inputStub(['Right']));
  assert.deepEqual(farmer.movementDirections, [FACING.RIGHT]);
});

check('pollInput releases through 33/34/36/40 and halts when the list empties', () => {
  const farmer = makeFarmer();
  farmer.xVelocity = 4;
  farmer.setMoving(COMMAND.DOWN);
  // Nothing held and no key edge: the `Contains(dir) && !held` half of L13090 still catches it.
  farmer.pollInput(inputStub());
  assert.deepEqual(farmer.movementDirections, []);
  assert.equal(farmer.xVelocity, 0, 'an emptied list takes setMoving(64) -> Halt()');
});

check('a release edge drops one direction while the other keeps walking', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.UP);
  farmer.setMoving(COMMAND.RIGHT); // list is [right, up]
  farmer.pollInput(inputStub(['Up'], { released: ['Right'] }));
  assert.deepEqual(farmer.movementDirections, [FACING.UP], 'only the released direction leaves');
});

check('opposite keys held at once leave the first test in charge (L13057 first)', () => {
  const farmer = makeFarmer();
  farmer.pollInput(inputStub(['Down', 'Up']));
  assert.deepEqual(farmer.movementDirections, [FACING.UP]);
});

check('pollInput halts when nothing is held and no tool is out (L13106-13109)', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.LEFT);
  farmer.pollInput(inputStub());
  assert.deepEqual(farmer.movementDirections, []);
});

check('a direction whose key is gone leaves the list, even with a tool out (L13084)', () => {
  // The release branch has no `UsingTool` guard, so the list still empties — and empties it with
  // `setMoving(64)`, which is where the real stop comes from. `UsingTool` only changes what `Halt`
  // does (next check), not whether the direction leaves.
  const strafing = makeFarmer({ usingTool: true, canStrafeForToolUse: true });
  strafing.setMoving(COMMAND.RIGHT);
  strafing.pollInput(inputStub());
  assert.deepEqual(strafing.movementDirections, []);
});

check('a menu halts even with keys still held (L13106)', () => {
  const menu = makeFarmer({ menuUp: true });
  menu.setMoving(COMMAND.RIGHT);
  menu.xVelocity = 2;
  menu.pollInput(inputStub(['Right']));
  assert.deepEqual(menu.movementDirections, []);
  assert.equal(menu.xVelocity, 0, 'nothing guards the menu halt');
});

check('a tool swing keeps its velocity; an idle walk does not (L13106, L8159)', () => {
  // Nothing held, so the L13106 `Halt()` is the only halt in the pass — and it excludes `UsingTool`.
  // That is what lets `showSwordSwipe`'s lunge (L6655) survive the swing that set it.
  const idle = makeFarmer();
  idle.xVelocity = 2;
  idle.pollInput(inputStub());
  assert.equal(idle.xVelocity, 0, 'idle with no tool: the impulse is killed');

  const swinging = makeFarmer({ usingTool: true }); // gate closed -> L13106 is not even reached
  swinging.xVelocity = 2;
  swinging.pollInput(inputStub());
  assert.equal(swinging.xVelocity, 2, 'the swing blocks the whole direction block, halt included');

  const strafing = makeFarmer({ usingTool: true, canStrafeForToolUse: true }); // gate open
  strafing.xVelocity = 2;
  strafing.pollInput(inputStub());
  assert.equal(strafing.xVelocity, 2, 'L8159: Halt clears directions but skips base.Halt()');
});

check('pauseTime and locationRequest close the input gate (Game1.cs L13053)', () => {
  for (const options of [{ pauseTimeMs: 250 }, { locationRequest: { target: 'Town' } }]) {
    const farmer = makeFarmer(options);
    farmer.pollInput(inputStub(['Down']));
    assert.deepEqual(farmer.movementDirections, [], `gate ${JSON.stringify(options)} must block presses`);
  }
});

check('eventUp closes the gate unless the player keeps control (flag3, L13053)', () => {
  const cutscene = makeFarmer({ eventUp: true });
  cutscene.pollInput(inputStub(['Down']));
  assert.deepEqual(cutscene.movementDirections, []);

  const playable = makeFarmer({ eventUp: true, eventPlayerControlSequence: true });
  playable.pollInput(inputStub(['Down']));
  assert.deepEqual(playable.movementDirections, [FACING.DOWN]);
});

check('canStrafeForToolUse reopens the gate mid-swing (L13053)', () => {
  const blocked = makeFarmer({ usingTool: true });
  blocked.pollInput(inputStub(['Down']));
  assert.deepEqual(blocked.movementDirections, []);

  const strafing = makeFarmer({ usingTool: true, canStrafeForToolUse: true });
  strafing.pollInput(inputStub(['Down']));
  assert.deepEqual(strafing.movementDirections, [FACING.DOWN]);
});

// ---------------------------------------------------------------------------
// checkForRunButton (Game1.cs L13512-13542)
// ---------------------------------------------------------------------------

check('Shift press runs and release walks when autoRun is off', () => {
  const farmer = makeFarmer();
  farmer.pollInput(inputStub(['Run'], { pressed: ['Run'] }));
  assert.equal(farmer.running, true, 'L13530 setRunning(!autoRun)');
  assert.equal(farmer.speed, RUN_SPEED);
  farmer.pollInput(inputStub([], { released: ['Run'] }));
  assert.equal(farmer.running, false, 'L13535 setRunning(autoRun)');
  assert.equal(farmer.speed, WALK_SPEED);
});

check('autoRun turns the hold into a toggle', () => {
  const farmer = makeFarmer({ autoRun: true });
  farmer.pollInput(inputStub(['Run'], { pressed: ['Run'] }));
  assert.equal(farmer.running, false, 'pressing with autoRun on means "walk for a moment"');
  farmer.pollInput(inputStub(['Run'], { released: ['Run'] }));
  assert.equal(farmer.running, true, 'releasing with autoRun on means "stay running"');
  assert.equal(farmer.speed, RUN_SPEED);
});

check('changing run state halts the stride (Game1.cs L13538-13541)', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.RIGHT);
  farmer.pollInput(inputStub(['Run', 'Right'], { pressed: ['Run'] }));
  assert.deepEqual(farmer.movementDirections, [], 'the source stops you for a frame on a run change');
});

check('the run key is polled even while the movement gate is shut (Game1.cs L13416)', () => {
  const farmer = makeFarmer({ pauseTimeMs: 400 });
  farmer.pollInput(inputStub(['Run'], { pressed: ['Run'] }));
  assert.equal(farmer.running, true, 'L13416 sits outside the L13053 gate');
  assert.deepEqual(farmer.movementDirections, [], 'but the direction gate stays shut');
});

check('canOnlyWalk swallows the run key entirely (Game1.cs L13528)', () => {
  const farmer = makeFarmer({ canOnlyWalk: true });
  farmer.pollInput(inputStub(['Run'], { pressed: ['Run'] }));
  assert.equal(farmer.running, false);
});

// ---------------------------------------------------------------------------
// updateMovementAnimation: flags + FacingDirection (L8734-8760)
// ---------------------------------------------------------------------------

check('direction flags are derived from movementDirections, not written by the setters', () => {
  const farmer = makeFarmer();
  farmer.setMoving(COMMAND.UP);
  assert.equal(farmer.moveUp, false, 'setMoving must not touch the flags directly');
  farmer.updateMovementAnimation();
  assert.equal(farmer.moveUp, true, 'L8736 assigns them from the list');
  assert.equal(farmer.isMoving(), true);
});

check('facing prefers left, then right, then up, then down (L8740-8755)', () => {
  const upRight = makeFarmer();
  upRight.setMoving(COMMAND.RIGHT);
  upRight.setMoving(COMMAND.UP);
  assert.equal(upRight.updateMovementAnimation(), FACING.RIGHT, 'a horizontal key beats up');

  const upLeft = makeFarmer();
  upLeft.setMoving(COMMAND.UP);
  upLeft.setMoving(COMMAND.LEFT);
  assert.equal(upLeft.updateMovementAnimation(), FACING.LEFT, 'left is tested first (L8740)');

  const downOnly = makeFarmer();
  downOnly.setMoving(COMMAND.DOWN);
  assert.equal(downOnly.updateMovementAnimation(), FACING.DOWN);
});

check('a remote farmer keeps its facing (L8761+ is networking, not ours)', () => {
  const farmer = makeFarmer();
  farmer.isLocalPlayer = false;
  farmer.facingDirection = FACING.LEFT;
  farmer.setMoving(COMMAND.RIGHT);
  assert.equal(farmer.updateMovementAnimation(), FACING.LEFT);
});

// ---------------------------------------------------------------------------
// MovePosition (L8501-8599)
// ---------------------------------------------------------------------------

check('one held direction steps by exactly getMovementSpeed', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  farmer.setMoving(COMMAND.DOWN);
  const before = farmer.position.y;
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.position.y - before, farmer.getMovementSpeed(FRAME)));
});

check('both held directions step in the same frame (L8643 returns false)', () => {
  // The `||` chain looks like an exclusive branch, but `MovePositionImpl` only returns true for a
  // warp (L8635). After a real step it returns false, so up *and* right move, each at the 0.707
  // diagonal rate. Making the chain exclusive would halve the diagonal speed and read as a bug.
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  farmer.setMoving(COMMAND.RIGHT);
  farmer.setMoving(COMMAND.UP); // [up, right]
  const step = farmer.getMovementSpeed(FRAME);
  assert.ok(step < 5 * 0.066 * FRAME, 'the diagonal factor is applied to the step itself');
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.position.y - before.y, -step), `up moved ${farmer.position.y - before.y}`);
  assert.ok(near(farmer.position.x - before.x, step), `right moved ${farmer.position.x - before.x}`);
});

check('the chain tests up, then down, then right, then left (L8582)', () => {
  // The four legal pairs. Up/down and left/right can never be held together (L6913), so those two
  // pairs of the ordering are untestable by construction rather than untested by choice.
  const visited = [];
  for (const [first, second] of [
    [COMMAND.DOWN, COMMAND.RIGHT],
    [COMMAND.LEFT, COMMAND.DOWN],
    [COMMAND.UP, COMMAND.LEFT],
    [COMMAND.RIGHT, COMMAND.UP],
  ]) {
    const farmer = makeFarmer({ speed: 5, tileSize: 64 });
    farmer.setMoving(second); // newest first, so the press order is not the visit order
    farmer.setMoving(first);
    const seen = [];
    const impl = Farmer.prototype.movePositionImpl;
    farmer.movePositionImpl = (direction, ...rest) => {
      seen.push(direction);
      return impl.call(farmer, direction, ...rest);
    };
    farmer.movePosition(FRAME);
    visited.push(seen.join(','));
  }
  assert.deepEqual(visited, ['2,1', '2,3', '0,3', '0,1'], 'visit order per held pair');
});

check('CanMove=false stops walking but not knockback, and a controller reopens it (L8577)', () => {
  const farmer = makeFarmer({ canMove: false, speed: 5, tileSize: 64 });
  farmer.setMoving(COMMAND.RIGHT);
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.deepEqual(farmer.position, before, 'no walk pass without CanMove');

  farmer.controller = { active: true }; // L8577's `controller != null` term
  farmer.movePosition(FRAME);
  assert.ok(farmer.position.x > before.x, 'a live controller reopens the walk pass');
});

check('sitting and an open menu both veto movement (L8503, L8528)', () => {
  for (const options of [{ sitting: true }, { menuUp: true }]) {
    const farmer = makeFarmer({ speed: 5, ...options });
    farmer.setMoving(COMMAND.DOWN);
    const before = { ...farmer.position };
    farmer.movePosition(FRAME);
    assert.deepEqual(farmer.position, before, `${JSON.stringify(options)} must veto movement`);
  }
});

// ---------------------------------------------------------------------------
// MovePositionImpl (L8621-8687)
// ---------------------------------------------------------------------------

check('a blocked full step falls back to a half step (L8645-8651)', () => {
  // speed 10 in 64 px space: the full probe leads by 11 px and the half probe by 6. A wall 9 px
  // south of the box is inside the full probe but out of reach of the half one.
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320 });
  const box = farmer.getBoundingBox();
  const wall = { x: box.x, y: box.y + box.height + 9, width: box.width, height: 4 };
  farmer.collides = solidWorld([wall]).collides;
  farmer.setMoving(COMMAND.DOWN);

  const before = farmer.position.y;
  farmer.movePosition(FRAME);
  const moved = farmer.position.y - before;
  assert.ok(near(moved, farmer.getMovementSpeed(FRAME) / 2), `moved ${moved}, wanted a half step`);
});

check('a fully blocked step does not move at all', () => {
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320 });
  farmer.collides = () => true;
  farmer.setMoving(COMMAND.RIGHT);
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.deepEqual(farmer.position, before);
});

check('ignoreCollisions walks straight through the wall (L8638)', () => {
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320, ignoreCollisions: true });
  farmer.collides = () => true;
  farmer.setMoving(COMMAND.DOWN);
  const before = farmer.position.y;
  farmer.movePosition(FRAME);
  assert.ok(farmer.position.y > before);
});

check('the corner slide grazes past a post it cannot pass (L8652-8668)', () => {
  // Single direction held, full and half probes both blocked. The source shrinks the probe to a
  // quarter of its width, finds only the leading quarter stuck, checks the sideways escape is clear,
  // then nudges by `speed * ms / 64` — `millisecondsPerSpeedUnit` (L69), the raw stat, not the step.
  const farmer = makeFarmer({ speed: 20, tileSize: 64, x: 320, y: 320 });
  const box = farmer.getBoundingBox();
  const full = Math.ceil(farmer.getMovementSpeed(FRAME));
  const half = Math.ceil(farmer.getMovementSpeed(FRAME) / 2);
  const quarter = Math.floor(box.width / 4);
  // Inside both probes' y range, deep enough into the box's left edge to catch the leading quarter
  // and leave the trailing one clear.
  const wall = { x: box.x, y: box.y + full + 2, width: quarter + 1, height: 2 };
  const fullProbe = { ...box, y: box.y + full };
  const halfProbe = { ...box, y: box.y + half };
  const escape = { ...box, x: box.x + full };
  assert.ok(overlaps(fullProbe, wall) && overlaps(halfProbe, wall), 'both probes must be blocked');
  assert.ok(overlaps({ ...fullProbe, width: quarter }, wall), 'the leading quarter is the stuck one');
  assert.ok(!overlaps({ ...fullProbe, x: box.x + quarter * 3, width: quarter }, wall), 'the trailing quarter is clear');
  assert.ok(!overlaps(escape, wall), 'the sideways escape must be clear (L8661)');

  farmer.collides = solidWorld([wall]).collides;
  farmer.setMoving(COMMAND.DOWN);
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.position.x - before.x, 20 * (FRAME / 64)), `slid ${farmer.position.x - before.x}`);
  assert.equal(farmer.position.y, before.y, 'the blocked axis stays blocked');
});

check('the corner slide needs exactly one held direction (L8652)', () => {
  const farmer = makeFarmer({ speed: 20, tileSize: 64, x: 320, y: 320 });
  farmer.collides = () => true;
  farmer.setMoving(COMMAND.DOWN);
  farmer.setMoving(COMMAND.RIGHT);
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.deepEqual(farmer.position, before, 'two directions held -> no corner slide');
});

check('behaviorOnMovement fires on accepted steps only (L8642, L8649)', () => {
  const farmer = makeFarmer({ speed: 10, tileSize: 64, x: 320, y: 320 });
  const seen = [];
  farmer.behaviorOnMovement = (direction) => seen.push(direction);
  farmer.setMoving(COMMAND.DOWN);
  farmer.movePosition(FRAME);
  assert.deepEqual(seen, [FACING.DOWN]);
  farmer.collides = () => true;
  farmer.movePosition(FRAME);
  assert.deepEqual(seen, [FACING.DOWN], 'a blocked step must not fire it');
});

// ---------------------------------------------------------------------------
// Impulse pass (L8537-8576): the knockback convention
// ---------------------------------------------------------------------------

check('a positive yVelocity moves UP, per position.Y -= yVelocity (L8551)', () => {
  const farmer = makeFarmer({ tileSize: 64 });
  farmer.yVelocity = 1.5;
  const before = farmer.position.y;
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.position.y, before - 1.5), 'the knockback reader subtracts');
});

check('the impulse sweep is the union of the floor- and ceiling-shifted box (L8544-8547)', () => {
  const farmer = makeFarmer({ tileSize: 64, x: 320, y: 320 });
  farmer.xVelocity = 0.5; // floor -> 0, ceil -> 1: the probe has to cover both
  const world = solidWorld([]);
  farmer.collides = world.collides;
  farmer.movePosition(FRAME);
  const box = farmer.getBoundingBox();
  const swept = world.probes[0];
  assert.equal(swept.height, box.height, 'an x-only impulse must not grow the box vertically');
  assert.equal(swept.width, box.width + 1, 'the floor..ceil span grows the box by one pixel');
  assert.equal(swept.x, box.x, 'the union starts at the floor shift');
});

check('impulses decay by a 16th per frame and die inside 0.05 (L8552-8561)', () => {
  const farmer = makeFarmer({ tileSize: 64 });
  farmer.xVelocity = 1;
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.xVelocity, 1 - 1 / 16), `${farmer.xVelocity}`);
  farmer.xVelocity = 0.049;
  farmer.yVelocity = -0.049;
  farmer.movePosition(FRAME);
  assert.equal(farmer.xVelocity, 0, 'the dead zone stops the eternal asymptote');
  assert.equal(farmer.yVelocity, 0);
});

check('a blocked impulse still decays instead of parking at full speed (L8565-8574)', () => {
  const farmer = makeFarmer({ tileSize: 64 });
  farmer.xVelocity = 1;
  farmer.collides = () => true;
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.deepEqual(farmer.position, before, 'the wall held');
  assert.ok(near(farmer.xVelocity, 1 - 1 / 16), 'the collision branch damps too');
});

check('a NaN velocity is scrubbed, never carried into Position (L8539-8543)', () => {
  const farmer = makeFarmer({ tileSize: 64 });
  farmer.xVelocity = Number.NaN;
  farmer.yVelocity = 3;
  const before = { ...farmer.position };
  farmer.movePosition(FRAME);
  assert.equal(farmer.xVelocity, 0);
  assert.equal(farmer.yVelocity, 0);
  assert.deepEqual(farmer.position, before, 'both are zeroed before anything is applied');
  assert.ok(Number.isFinite(farmer.position.x) && Number.isFinite(farmer.position.y));
});

check('halt keeps knockback while a single animation owns the farmer (L8159)', () => {
  const plain = makeFarmer();
  plain.xVelocity = 2;
  plain.setMoving(COMMAND.DOWN);
  plain.halt();
  assert.equal(plain.xVelocity, 0);
  assert.deepEqual(plain.movementDirections, []);

  const animating = makeFarmer({ pauseForSingleAnimation: true });
  animating.xVelocity = 2;
  animating.setMoving(COMMAND.DOWN);
  animating.halt();
  assert.equal(animating.xVelocity, 2, 'L8159 skips base.Halt()');
  assert.deepEqual(animating.movementDirections, [], 'L8163 clears the list either way');
});

// ---------------------------------------------------------------------------
// moveRaft (L5659-5741): the other convention, deliberately
// ---------------------------------------------------------------------------

check('raft input accumulates inertia and faces the way it steers (L5662-5680)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64, collides: () => false });
  const first = farmer.position.y;
  farmer.moveRaft(FRAME, farmer.collides, inputStub(['Down']));
  assert.ok(near(farmer.position.y - first, 0.2), `integrated ${farmer.position.y - first}`);
  assert.ok(near(farmer.yVelocity, 0.1), 'ends the tick at 0.2 minus the half-rate coast');
  assert.equal(farmer.facingDirection, FACING.DOWN);
});

check('raft speed caps at 3 minus half the other axis (L5664, L5669)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64, collides: () => false });
  farmer.xVelocity = 1;
  farmer.yVelocity = -3; // already past the limit the other axis implies
  farmer.moveRaft(FRAME, farmer.collides, inputStub(['Up']));
  assert.ok(near(farmer.yVelocity, -2.5 + 0.1), 'pulled back to -(3 - 1/2), then coasted by 0.1');

  const straight = makeFarmer({ isRafting: true, tileSize: 64, collides: () => false });
  for (let i = 0; i < 80; i++) straight.moveRaft(FRAME, straight.collides, inputStub(['Right']));
  assert.ok(Math.abs(straight.xVelocity) <= 3 + 1e-9, `xVelocity ${straight.xVelocity} exceeded the cap`);
  assert.ok(straight.xVelocity > 2.5, `it should settle near the cap, got ${straight.xVelocity}`);
});

check('a raft integrates position.Y += yVelocity, opposite to knockback (L5692)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64, collides: () => false });
  farmer.yVelocity = 2;
  const before = farmer.position.y;
  farmer.moveRaft(FRAME, farmer.collides, inputStub());
  assert.ok(near(farmer.position.y, before + 2), 'the raft reader adds');
});

check('a raft tests each axis separately, so a shore glances instead of stopping (L5682-5693)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 16, x: 100, y: 100 });
  // The raft box is rooted one tile and a quarter below Position (L5682: Position.Y + 64 + 16).
  const anchored = Math.floor(farmer.position.y + farmer.tileSize + farmer.tileSize / 4);
  assert.equal(anchored, 120);
  // Anything shifted south off that anchor line is water's edge; the x probe stays on it.
  farmer.collides = (box) => box.y > anchored;
  farmer.xVelocity = 1.2;
  farmer.yVelocity = 1.2;
  const before = { ...farmer.position };
  farmer.moveRaft(FRAME, farmer.collides, inputStub());
  assert.ok(near(farmer.position.x - before.x, 1.2), 'the free axis moved');
  assert.equal(farmer.position.y, before.y, 'the blocked axis did not');
});

check('a raft with no location does not move (L5684 would throw)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64 });
  farmer.xVelocity = 2;
  const before = { ...farmer.position };
  farmer.moveRaft(FRAME, null, inputStub());
  assert.deepEqual(farmer.position, before);
});

check('movePosition routes to moveRaft and never runs the impulse pass (L8532-8536)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64, collides: () => false });
  farmer.yVelocity = 2; // MovePosition's own reader would move this UP
  farmer.input = inputStub();
  const before = farmer.position.y;
  farmer.movePosition(FRAME);
  assert.ok(near(farmer.position.y, before + 2), 'the raft reader ran instead');
});

check('CanMove=false freezes the raft controls but not its drift (L5662)', () => {
  const farmer = makeFarmer({ isRafting: true, tileSize: 64, canMove: false, collides: () => false });
  farmer.yVelocity = 1;
  farmer.moveRaft(FRAME, farmer.collides, inputStub(['Down']));
  assert.ok(farmer.yVelocity < 1 && farmer.yVelocity > 0, 'it coasts down without steering');
});

// ---------------------------------------------------------------------------
// update() — the engine contract
// ---------------------------------------------------------------------------

check('update polls, walks and re-derives facing in one tick', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  const before = { ...farmer.position };
  farmer.update(FRAME / 1000, { input: inputStub(['Left']) });
  assert.ok(farmer.position.x < before.x, 'a held Left key moved the farmer');
  assert.equal(farmer.facingDirection, FACING.LEFT);
  assert.equal(farmer.isMoving(), true);
});

check('update without an input manager is inert but not fatal', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  farmer.setMoving(COMMAND.DOWN);
  const before = farmer.position.y;
  farmer.update(FRAME / 1000, null);
  assert.ok(farmer.position.y > before, 'a direction already in the list still walks');
  assert.ok(Number.isFinite(farmer.position.y));
  farmer.update(FRAME / 1000, { input: null });
  assert.ok(farmer.position.y > before);
});

check('velocity is integrated once, with the knockback sign (no double integration)', () => {
  // `Character.update` adds yVelocity to position; `MovePosition` subtracts it (L8551). Calling both
  // would either cancel a knockback to zero or move it the wrong way, so the farmer owns its own
  // integrator and this pins both the magnitude and the direction.
  const farmer = makeFarmer({ tileSize: 64 });
  farmer.yVelocity = 2;
  const before = { ...farmer.position };
  farmer.update(FRAME / 1000, null);
  assert.ok(near(farmer.position.y - before.y, -2), `moved ${farmer.position.y - before.y}`);
  assert.equal(farmer.position.x, before.x);
});

check('a long frame scales the step instead of assuming 60 Hz', () => {
  const farmer = makeFarmer({ speed: 5, tileSize: 64 });
  farmer.setMoving(COMMAND.DOWN);
  const before = farmer.position.y;
  farmer.movePosition(3 * FRAME);
  assert.ok(near(farmer.position.y - before, farmer.getMovementSpeed(3 * FRAME)));
});

check('spaceScale is 1 in the source space and 0.25 at the demo tile size', () => {
  assert.equal(makeFarmer({ tileSize: 64 }).spaceScale, 1);
  assert.equal(makeFarmer({ tileSize: 16 }).spaceScale, 0.25);
});

// ---------------------------------------------------------------------------
// Phase 4 Step 5: the FarmerInput contract and the nominal item tags
// ---------------------------------------------------------------------------

check('FARMER_INPUT_ACTIONS is the frozen five-action vocabulary the farmer polls', () => {
  // Game1.cs L13055-13073 reads the four direction buttons; L13512-13542 reads the run button.
  assert.deepEqual([...FARMER_INPUT_ACTIONS], ['Up', 'Right', 'Down', 'Left', 'Run']);
  assert.ok(Object.isFrozen(FARMER_INPUT_ACTIONS));
});

check('createFarmerInput narrows a full source to exactly the three lookups, passed through', () => {
  const stub = inputStub(['Up', 'Run'], { pressed: ['Run'], released: ['Down'] });
  const view = createFarmerInput(stub);
  assert.deepEqual(Object.keys(view).sort(), ['isKeyDown', 'wasKeyPressed', 'wasKeyReleased']); // nothing else leaks through
  assert.equal(view.isKeyDown('Up'), true); // Game1.cs L13055-13073: held direction
  assert.equal(view.isKeyDown('Left'), false);
  assert.equal(view.wasKeyPressed('Run'), true); // L13512-13542: the run edge, for this tick only
  assert.equal(view.wasKeyReleased('Down'), true);
  assert.equal(view.wasKeyReleased('Up'), false);
  assert.ok(Object.isFrozen(view));
});

check('createFarmerInput degrades a missing source or lookup to false, and the farmer polls it identically', () => {
  const empty = createFarmerInput(null);
  assert.equal(empty.isKeyDown('Up'), false);
  assert.equal(empty.wasKeyPressed('Run'), false);
  assert.equal(empty.wasKeyReleased('Run'), false);
  const partial = createFarmerInput({ isKeyDown: () => true });
  assert.equal(partial.isKeyDown('Up'), true);
  assert.equal(partial.wasKeyPressed('Run'), false); // an unbound button answers false, as in the source
  // The narrowed view polls exactly like the raw fake: same directions, same step.
  const stub = inputStub(['Right'], {});
  const raw = makeFarmer({ tileSize: 64 });
  const narrowed = makeFarmer({ tileSize: 64 });
  raw.update(FRAME / 1000, { input: stub });
  narrowed.update(FRAME / 1000, { input: createFarmerInput(stub) });
  assert.deepEqual(narrowed.movementDirections, raw.movementDirections);
  assert.equal(narrowed.position.x, raw.position.x);
  assert.equal(narrowed.position.y, raw.position.y);
});

check('the SpecialItem clause reads the itemType tag, not the class name (Farmer.cs L4815-4820)', () => {
  const farmer = makeFarmer({ tileSize: 64 });
  // `SpecialItem` is not ported; a duck-typed item that declares the tag stands in for it — and the
  // tag wins over the QID clauses that follow (L4821-4833).
  const tagged = { itemType: 'SpecialItem', qualifiedItemId: '(O)73', isRecipe: false };
  assert.deepEqual(farmer.getItemReceiveBehavior(tagged), { needsInventorySpace: false, showNotification: false });
  // The reverse: a class *named* SpecialItem whose tag says otherwise is not special — the tag is
  // the contract, not the class name.
  class SpecialItem {}
  const impostor = new SpecialItem();
  impostor.itemType = 'Object';
  assert.deepEqual(farmer.getItemReceiveBehavior(impostor), { needsInventorySpace: true, showNotification: true }); // L4835-4836
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

console.log(results.join('\n'));
const failed = results.filter((line) => line.startsWith('FAIL')).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
