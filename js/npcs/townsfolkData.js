/**
 * townsfolkData.js — Harvest Hollow's four townsfolk as pure content data: their three-state daily
 * routines, their five dialogue pools, and their shop inventories / special recipes. This is the
 * headless half of Milestone 3 — everything a plain-Node test can assert without touching the DOM —
 * so the shell (`games/harvest-hollow/`) keeps only the presentation half: portrait sprites, the
 * dialogue box styling and the overlay chrome.
 *
 * The split follows the architecture consult (Q1, Option A): logic AND content both live under
 * `js/npcs/` so the headless suites can validate all four townsfolk without importing from `games/`.
 *
 * --- The routine ---------------------------------------------------------------
 * Every townsfolk runs the same three-state day, keyed off the absolute minute of `world.clock`
 * (the single stored clock value, see `js/lighting/HollowClock.js`):
 *
 *   work    6:00 AM – 12:00 PM  (minute 360–720)   at their place of work
 *   errand  12:00 PM – 6:00 PM  (minute 720–1080)  out and about at the Crossroads
 *   indoor  6:00 PM – 2:00 AM   (minute 1080–1560) back inside, locked in at the curfew bell
 *
 * The indoor state begins exactly at the curfew bell (minute 1080, {@link
 * import('../lighting/HollowClock.js').CURFEW_MINUTE}) — the same instant the town doors lock, so a
 * townsfolk is always indoors when their door is locked. Marge's Diner is the one exception to the
 * lock: the Late-Night Kitchen errand ({@link import('../errands/errandDefs.js')}) keeps it open to
 * 7:00 PM, and {@link dinerOpenUntilMinute} answers the minute the door actually locks.
 *
 * Anchors are fixed tiles per state — no pathfinding in Milestone 3 (Q5). The shell reads the anchor
 * and parks the {@link NpcActor} there; a townsfolk never walks between states, it simply appears at
 * the next anchor when the minute crosses a boundary.
 *
 * --- The dialogue pools ---------------------------------------------------------
 * Five buckets per townsfolk, selected by priority in `selectDialoguePool.js`:
 *   lockedDoorKnock > firstMeeting > beaconReactions > preCurfewWarning > daytimeChatter
 * Each pool is a short array of lines. `daytimeChatter` rotates through its lines; the rest are
 * single lines (or a small fixed set for beacon reactions). Lines are strings — the shell prefixes
 * the speaker's name and portrait.
 *
 * --- The shops -----------------------------------------------------------------
 * `shop.buy` is what the NPC sells to the player (item id -> price), `shop.sell` is what the NPC buys
 * from the player (item id -> price). `shop.special` is the townsfolk's craft: Gideon's smelting,
 * Clara's brewing/pressing, Marge's cooking. Prices are demo choices (the xnb `Data/Objects` pack is
 * unported); the item ids are the catalog's qualified ids, and the new Milestone-3 ids
 * (`(O)950`+) are pinned as demo choices in `references/quirks.md` next to Q-116.
 *
 * Nothing here touches the DOM, the engine or the session — it is a frozen table a host could load.
 *
 * @module js/npcs/townsfolkData
 */

// Milestone 8: the midday errand anchors live on the unified Overworld — their tiles are the
// legacy Crossroads anchors translated by the Crossroads origin (pure offset, one source of truth).
import { OVERWORLD_KEY, OVERWORLD_ORIGINS } from '../world/overworld.js';

/** The Crossroads origin, kept short for the errand-anchor table below. */
const CROSSROADS_ORIGIN = OVERWORLD_ORIGINS.crossroads;

// ---------------------------------------------------------------------------
// Item ids (qualified). The Milestone-3 content ids live in the unused (O)950+ band.
// ---------------------------------------------------------------------------

/** Parsnip — the one crop that predates Milestone 3 (CROP_DATA key 472, harvest item 18). */
export const ITEM_PARSNIP = '(O)18';
/** Parsnip seeds — the sowing item (CROP_DATA key 472). */
export const ITEM_PARSNIP_SEEDS = '(O)472';
/** Lantern oil — Clara's pressed oil, refills the lantern (ShopOverlay's `(O)441`). */
export const ITEM_LANTERN_OIL = '(O)441';
/** Torch — Vance's teaching item, the craftable light (recipe `390 5//93 1`). */
export const ITEM_TORCH = '(O)93';
/** Stone — the torch recipe's input (`390 5 -> 93 1`). */
export const ITEM_STONE = '(O)390';
/** Wood — errand + smelting-fuel input. */
export const ITEM_WOOD = '(O)388';
/** Coal — smelting fuel. */
export const ITEM_COAL = '(O)382';
/** Copper ore / copper bar — the smelting pair and the Reinforced Watch errand input. */
export const ITEM_COPPER_ORE = '(O)378';
export const ITEM_COPPER_BAR = '(O)334';
/** Iron ore / iron bar — the smelting pair. */
export const ITEM_IRON_ORE = '(O)380';
export const ITEM_IRON_BAR = '(O)335';
/** Gold ore — the Deep-Dweller's guarded-vein drop (Milestone 4's drop seam). */
export const ITEM_GOLD_ORE = '(O)384';
/** Gold bar — the smelted gold (`SMELTING_RECIPES` `384 -> 336`); the Warded Sword forge input (M4) and Beacon #3's recipe input (M5). */
export const ITEM_GOLD_BAR = '(O)336';

// --- the Milestone-3 content band (demo choices, pinned in quirks.md) ---------
/** Turnip — an autumn crop and a +15 stamina snack. */
export const ITEM_TURNIP = '(O)950';
/** Turnip seeds — Clara sells them; an autumn crop. */
export const ITEM_TURNIP_SEEDS = '(O)951';
/** Golden squash — an autumn crop, the Late-Night Kitchen errand input. */
export const ITEM_GOLDEN_SQUASH = '(O)952';
/** Golden squash seeds — Clara sells them; an autumn crop. */
export const ITEM_GOLDEN_SQUASH_SEEDS = '(O)953';
/** Diner stew — Marge's cooked dish, +40 stamina / +30 health. */
export const ITEM_DINER_STEW = '(O)954';
/** Hearty pie — Marge's cooked dish, +90 stamina / +75 health. */
export const ITEM_HEARTY_PIE = '(O)955';
/** Dusk tonic — Clara's brew, +60 stamina and a brief speed boost. */
export const ITEM_DUSK_TONIC = '(O)956';
/** Amber oil — Clara's pressed oil, a richer lantern fuel than lantern oil. */
export const ITEM_AMBER_OIL = '(O)957';
/** Shadow dust — the Reinforced Watch errand input (a monster drop, Milestone 4's seam). */
export const ITEM_SHADOW_DUST = '(O)958';
/** Moon-bloom — the Warded Sword's forging ingredient; a rare Hollowed / Deep-Dweller drop (M4). */
export const ITEM_MOON_BLOOM = '(O)959';

// --- the Milestone-5 content band (demo choices, pinned in quirks.md, Q-163) -------------------
/** Sun-flax — a 3-day crop; the lantern-oil pressing input (Clara's new brew arm). */
export const ITEM_SUN_FLAX = '(O)960';
/** Sun-flax seeds — the sowing item (CROP_DATA key 961); Clara sells them. */
export const ITEM_SUN_FLAX_SEEDS = '(O)961';
/** Raw amber — a 4-day crop's harvest; the amber-oil press input (with lantern oil). */
export const ITEM_AMBER = '(O)962';
/** Amber-seed — the sowing item (CROP_DATA key 963); Clara sells them. */
export const ITEM_AMBER_SEEDS = '(O)963';
/** Moon-bloom seeds — the night-harvest crop's sowing item (CROP_DATA key 964); Clara sells them. */
export const ITEM_MOON_BLOOM_SEEDS = '(O)964';
/** Ghost-cap — the Deep Woods night forage: not sowable, edible, and Clara pays well for it. */
export const ITEM_GHOST_CAP = '(O)965';

// --- the Milestone-9 content band: survival-coupled crops (demo choices, Q-165) -----------------
/** Wick-reed seeds — the 2-day fuel crop's sowing item (CROP_DATA key 966); Clara sells them. */
export const ITEM_WICK_REED_SEEDS = '(O)966';
/** Wick-reed — the fuel crop's harvest; 2 press into 2 lantern oil at the Old Mill. */
export const ITEM_WICK_REED = '(O)967';
/** Ember-beet seeds — the 3-day stamina crop's sowing item (CROP_DATA key 968); Clara sells them. */
export const ITEM_EMBER_BEET_SEEDS = '(O)968';
/** Ember-beet — the hearty harvest: +45 stamina / +10 health, the mine-dive ration. */
export const ITEM_EMBER_BEET = '(O)969';

// --- the Milestone-19 Dusk Gamble band: the night-bloom risk crop (demo choices, Q-197) ----------
/** Duskbell seeds — the gamble crop's sowing item (CROP_DATA key 970); Clara sells them at 55g. */
export const ITEM_DUSKBELL_SEEDS = '(O)970';
/** Duskbell — a mature Duskbell's safe harvest before any overnight gamble (70g). */
export const ITEM_DUSKBELL = '(O)971';
/** Duskbell Bloom — a Duskbell left overnight under stationary light (220g). */
export const ITEM_DUSKBELL_BLOOM = '(O)972';
/** Hollow Husk — a Duskbell that spent a night in the dark and withered (6g). */
export const ITEM_HOLLOW_HUSK = '(O)973';

// ---------------------------------------------------------------------------
// Routine boundaries (absolute minutes — the day runs 360..1560)
// ---------------------------------------------------------------------------

/** 12:00 PM — minute 720. The morning-work state ends and the afternoon errand begins. */
export const ERRAND_START_MINUTE = 12 * 60;
/** 6:00 PM — minute 1080. The curfew bell: errands end, everyone is indoors, doors lock. */
export const INDOOR_START_MINUTE = 18 * 60;
/** 2:00 AM — minute 1560. Pass-out; the day ends and the routine resets at dawn. */
export const DAY_END_MINUTE = 26 * 60;
/** 7:00 PM — minute 1140. The Late-Night Kitchen perk's Diner lock-out (one hour past curfew). */
export const DINER_PERK_LOCK_MINUTE = 19 * 60;

/**
 * The three routine states, in the order a day runs them. Each is `{ id, start, end }` in absolute
 * minutes; the anchor tile and location hang off the townsfolk, not the state.
 * @type {ReadonlyArray<{ id: 'work'|'errand'|'indoor', start: number, end: number }>}
 */
export const ROUTINE_STATES = Object.freeze([
  Object.freeze({ id: 'work', start: 6 * 60, end: ERRAND_START_MINUTE }),
  Object.freeze({ id: 'errand', start: ERRAND_START_MINUTE, end: INDOOR_START_MINUTE }),
  Object.freeze({ id: 'indoor', start: INDOOR_START_MINUTE, end: DAY_END_MINUTE }),
]);

// ---------------------------------------------------------------------------
// The four townsfolk
// ---------------------------------------------------------------------------

/**
 * Gideon — the blacksmith. Works the Forge in the morning, walks the Crossroads at midday, and is
 * indoors by the curfew bell. His craft is the smelting furnace: 5 ore plus a fuel (1 coal, or 3 wood
 * as the softer fuel) smelts into 1 bar. He buys ore, coal and bars, and sells torches.
 */
const GIDEON = Object.freeze({
  id: 'gideon',
  name: 'Gideon',
  role: 'Blacksmith',
  /** The location he works in and locks himself inside at — also his shop's home. */
  home: 'Forge',
  portrait: 'gideon',
  routine: Object.freeze({
    work: Object.freeze({ location: 'Forge', tile: Object.freeze({ x: 6, y: 3 }) }),
    errand: Object.freeze({ location: OVERWORLD_KEY, tile: Object.freeze({ x: CROSSROADS_ORIGIN.x + 15, y: CROSSROADS_ORIGIN.y + 15 }) }), // legacy Crossroads (15,15)
    indoor: Object.freeze({ location: 'Forge', tile: Object.freeze({ x: 7, y: 5 }) }),
  }),
  // Milestone 9: the noon walk to his errand post (Forge landing -> errand tile corner list; the
  // evening walk home is the same line reversed and ends at the door before the 18:00 curfew).
  commuteRoute: Object.freeze([[60, 49], [60, 50], [67, 50], [67, 53]]),
  // Q-186: the afternoon errand stroll — a closed loop around his Crossroads post (14 tiles, 40
  // walking minutes + 18-minute pause at the anchor, 58-minute cycle; five cycles fill 12:30–17:20).
  strollRoute: Object.freeze([[67, 53], [67, 50], [63, 50], [63, 53], [67, 53]]),
  strollWalkMinutes: 40,
  strollCycleMinutes: 58,
  dialogue: Object.freeze({
    firstMeeting: Object.freeze([
      'Gideon sizes you up. "New blood, huh. The forge\'s open if you\'ve got ore worth my time."',
    ]),
    daytime: Object.freeze([
      '"Steel doesn\'t lie. Neither does the dark, out there."',
      '"Bring me copper or iron and I\'ll make you something that lasts."',
      '"Keep your lantern fed. Cold iron\'s no good if you\'re too scared to swing it."',
    ]),
    preCurfew: Object.freeze([
      '"Bell\'s about to ring. Get inside — the roads aren\'t safe after six."',
    ]),
    lockedDoorKnock: Object.freeze([
      '"Door\'s locked, friend. Come back when there\'s light to work by."',
    ]),
    beacon: Object.freeze([
      '"That beacon\'s been dark a long time. Light it and maybe the dark\'ll hold off a while."',
      '"Three beacons, they say. Light all three and the hollow breathes easier. Or so the story goes."',
    ]),
    // M11 (Q-188): the two-day afterglow pool — a Beacon was relit recently.
    afterBeacon: Object.freeze([
      '"A flame is up on the valley. I felt the air change from the forge — keep it fed."',
      '"That light buys us a quieter night. Don\'t waste it."',
    ]),
    // M12 (Q-189): state-reactive pools — line picked by Beacons lit (1..3), rain, a Wailer night
    // survived, or produce carried.
    beaconLit: Object.freeze([
      '"One flame back on the map. I felt the Forge settle when it caught."',
      '"Two flames now. The valley feels less like it is holding its breath."',
      '"All three burn. I might sleep through a night for once."',
    ]),
    weather: Object.freeze([
      '"Rain\'s good for the soil. Bad for anyone caught on the road at dusk."',
    ]),
    wailerNight: Object.freeze([
      '"Something screamed over the valley last night. I kept the Forge hot till dawn."',
    ]),
    harvest: Object.freeze([
      '"That\'s a solid haul you\'re carrying. Bring ore next time and I\'ll make it a tool."',
    ]),
  }),
  shop: Object.freeze({
    /** What Gideon sells to the player: item id -> price in gold. */
    buy: Object.freeze({
      [ITEM_TORCH]: 30,
    }),
    /** What Gideon buys from the player: item id -> price in gold. */
    sell: Object.freeze({
      [ITEM_COPPER_ORE]: 40,
      [ITEM_IRON_ORE]: 75,
      [ITEM_COAL]: 60,
      [ITEM_COPPER_BAR]: 90,
      [ITEM_IRON_BAR]: 180,
    }),
    /**
     * The smelting furnace. Each recipe consumes the `inputs` (a map of item id -> count) and grants
     * the `output` (item id -> count). Fuel is either 1 coal or 3 wood — two recipes, same bar out.
     */
    special: Object.freeze({
      id: 'smelt',
      label: 'Smelt',
      recipes: Object.freeze([
        Object.freeze({
          id: 'copper-coal',
          label: 'Copper Bar (5 ore + 1 coal)',
          inputs: Object.freeze({ [ITEM_COPPER_ORE]: 5, [ITEM_COAL]: 1 }),
          output: Object.freeze({ [ITEM_COPPER_BAR]: 1 }),
        }),
        Object.freeze({
          id: 'copper-wood',
          label: 'Copper Bar (5 ore + 3 wood)',
          inputs: Object.freeze({ [ITEM_COPPER_ORE]: 5, [ITEM_WOOD]: 3 }),
          output: Object.freeze({ [ITEM_COPPER_BAR]: 1 }),
        }),
        Object.freeze({
          id: 'iron-coal',
          label: 'Iron Bar (5 ore + 1 coal)',
          inputs: Object.freeze({ [ITEM_IRON_ORE]: 5, [ITEM_COAL]: 1 }),
          output: Object.freeze({ [ITEM_IRON_BAR]: 1 }),
        }),
        Object.freeze({
          id: 'iron-wood',
          label: 'Iron Bar (5 ore + 3 wood)',
          inputs: Object.freeze({ [ITEM_IRON_ORE]: 5, [ITEM_WOOD]: 3 }),
          output: Object.freeze({ [ITEM_IRON_BAR]: 1 }),
        }),
      ]),
    }),
  }),
});

/**
 * Clara — the herbalist. Runs the Apothecary: she sells seeds and oil, buys crops and forage, brews
 * the Dusk Tonic and presses lantern oil and amber oil.
 */
const CLARA = Object.freeze({
  id: 'clara',
  name: 'Clara',
  role: 'Herbalist',
  home: 'Apothecary',
  portrait: 'clara',
  routine: Object.freeze({
    work: Object.freeze({ location: 'Apothecary', tile: Object.freeze({ x: 5, y: 4 }) }),
    errand: Object.freeze({ location: OVERWORLD_KEY, tile: Object.freeze({ x: CROSSROADS_ORIGIN.x + 25, y: CROSSROADS_ORIGIN.y + 12 }) }), // legacy Crossroads (25,12)
    indoor: Object.freeze({ location: 'Apothecary', tile: Object.freeze({ x: 7, y: 5 }) }),
  }),
  // Milestone 9: one daytime stop inside a new interior — Clara tends the Greenhouse beds from
  // 9:00 to 10:30 (minutes 540..630); and her noon commute along the loop lane.
  stops: Object.freeze([
    Object.freeze({ id: 'greenhouse', start: 540, end: 630, location: 'Greenhouse', tile: Object.freeze({ x: 7, y: 5 }) }),
  ]),
  // M12 (Q-189): door-to-door stop walks — Clara walks from the Apothecary landing to the
  // Greenhouse landing (8:00–9:00) and back (10:30–11:30) instead of swapping at the boundary.
  stopWalks: Object.freeze([
    Object.freeze({
      id: 'greenhouse',
      route: Object.freeze([[85, 49], [72, 49], [72, 38], [80, 38], [80, 25], [79, 25]]),
      to: Object.freeze({ start: 480, end: 540 }),
      back: Object.freeze({ start: 630, end: 690 }),
    }),
  ]),
  commuteRoute: Object.freeze([[85, 49], [85, 50], [77, 50]]),
  // Q-186: Clara's afternoon stroll — a loop east and south of her post past the Apothecary corner
  // (20 tiles, 46 walking minutes + 12-minute pause; 58-minute cycle).
  strollRoute: Object.freeze([[77, 50], [81, 50], [81, 56], [77, 56], [77, 50]]),
  strollWalkMinutes: 46,
  strollCycleMinutes: 58,
  dialogue: Object.freeze({
    firstMeeting: Object.freeze([
      'Clara looks up from her jars. "You\'re the new farmer. I\'ve got seeds, tonics, and a press that\'ll trade them for oil."',
    ]),
    daytime: Object.freeze([
      '"Autumn\'s short. Plant what\'ll keep — turnips hold the frost better than parsnips do."',
      '"Bring me what you grow and I\'ll pay you fair. No bargaining."',
      '"Dusk tonic tastes like dirt and lightning. It works, though."',
    ]),
    preCurfew: Object.freeze([
      '"The light\'s going. Get your lantern lit before the doors lock, dear."',
    ]),
    lockedDoorKnock: Object.freeze([
      '"Locked up for the night. The jars don\'t like the dark any more than you do."',
    ]),
    beacon: Object.freeze([
      '"Beacons? I\'ve only ever pressed oil by candlelight. Light them if you can — the moths never like it."',
    ]),
    // M11 (Q-188): afterglow pool for the two days after a relight.
    afterBeacon: Object.freeze([
      '"I saw the glow from the Apothecary window. The jars stopped humming — that\'s a good sign."',
      '"One more flame on the map. The fog has been thinner on the lane ever since."',
    ]),
    // M12 (Q-189): state-reactive pools.
    beaconLit: Object.freeze([
      '"One flame back. The herbs in the window turned toward it overnight."',
      '"Two flames. The mist on the garden path is already thinner."',
      '"All three burn. The whole valley smells of rain and green things again."',
    ]),
    weather: Object.freeze([
      '"Rain, rain. Good for the beds — just mind the lane, it turns to soup."',
    ]),
    wailerNight: Object.freeze([
      '"I heard the scream too. I did not open the door. Did you?"',
    ]),
    harvest: Object.freeze([
      '"Now that is a harvest. Bring it by the counter and I will weigh you fair."',
    ]),
  }),
  shop: Object.freeze({
    buy: Object.freeze({
      [ITEM_PARSNIP_SEEDS]: 20,
      [ITEM_TURNIP_SEEDS]: 30,
      [ITEM_GOLDEN_SQUASH_SEEDS]: 60,
      // Milestone 5: the new crop seeds. The prices keep the no-arbitrage line (a crop sells back
      // above its seed only after the multi-day wait — sun-flax 40/60, amber-seed 70/100; the
      // moon-bloom seed is never bought back by Clara, so the 200 seed is a forging investment,
      // not a loop).
      [ITEM_SUN_FLAX_SEEDS]: 40,
      [ITEM_AMBER_SEEDS]: 70,
      [ITEM_MOON_BLOOM_SEEDS]: 200,
      // Milestone 9: the survival-coupled seed packs (Wick-Reed 35g -> 45g produce over 2 days = 5g/day
      // sale profit but 2 -> 2 lantern oil at the Mill; Ember-Beet 50g -> 80g over 3 days = 10g/day,
      // the stamina ration — both below Golden Squash's 12g/day cash niche, Q-165).
      [ITEM_WICK_REED_SEEDS]: 35,
      [ITEM_EMBER_BEET_SEEDS]: 50,
      // M19 (Q-197): the Dusk Gamble seed. 55g -> 70g safe Duskbell over 2 days (a thin margin, the
      // point of the gamble), 220g Duskbell Bloom if the mature bud is left one lit night, 6g Hollow
      // Husk if the night is dark or a storm-sputtered lamp lets it down.
      [ITEM_DUSKBELL_SEEDS]: 55,
      [ITEM_LANTERN_OIL]: 75,
      [ITEM_AMBER_OIL]: 120,
      [ITEM_DUSK_TONIC]: 100,
    }),
    sell: Object.freeze({
      [ITEM_PARSNIP]: 35,
      [ITEM_TURNIP]: 50,
      [ITEM_GOLDEN_SQUASH]: 120,
      // Milestone 5: the new crop harvests and the night forage. Ghost-cap is the strong one —
      // the forage's sink is its sell price plus its edible restoration (no recipe wiring).
      [ITEM_SUN_FLAX]: 60,
      [ITEM_AMBER]: 100,
      [ITEM_GHOST_CAP]: 90,
      // Milestone 9: the survival-coupled harvests (same prices as their itemCatalog rows).
      [ITEM_WICK_REED]: 45,
      [ITEM_EMBER_BEET]: 80,
      // M19 (Q-197): the Duskbell gamble's three possible harvests.
      [ITEM_DUSKBELL]: 70,
      [ITEM_DUSKBELL_BLOOM]: 220,
      [ITEM_HOLLOW_HUSK]: 6,
      [ITEM_WOOD]: 8,
      [ITEM_STONE]: 15,
    }),
    special: Object.freeze({
      id: 'brew',
      label: 'Brew / Press',
      recipes: Object.freeze([
        Object.freeze({
          id: 'dusk-tonic',
          label: 'Dusk Tonic',
          inputs: Object.freeze({ [ITEM_TURNIP]: 2, [ITEM_GOLDEN_SQUASH]: 1 }),
          output: Object.freeze({ [ITEM_DUSK_TONIC]: 1 }),
        }),
        Object.freeze({
          id: 'lantern-oil',
          label: 'Lantern Oil (3 wood)',
          inputs: Object.freeze({ [ITEM_WOOD]: 3 }),
          output: Object.freeze({ [ITEM_LANTERN_OIL]: 1 }),
        }),
        // Milestone 5: the sun-flax pressing — the crop feeds the oil economy a second way. The
        // output is the SAME lantern oil the 3-wood arm and the shop produce; distinct recipe ids,
        // distinct inputs, no shared output collision.
        Object.freeze({
          id: 'sun-flax-press',
          label: 'Lantern Oil (2 sun-flax)',
          inputs: Object.freeze({ [ITEM_SUN_FLAX]: 2 }),
          output: Object.freeze({ [ITEM_LANTERN_OIL]: 1 }),
        }),
        Object.freeze({
          id: 'amber-oil',
          label: 'Amber Oil (2 golden squash + 1 lantern oil)',
          inputs: Object.freeze({ [ITEM_GOLDEN_SQUASH]: 2, [ITEM_LANTERN_OIL]: 1 }),
          output: Object.freeze({ [ITEM_AMBER_OIL]: 1 }),
        }),
        // Milestone 5: the raw-amber pressing — the second amber-oil arm (the golden-squash arm
        // above stays exactly as Milestone 3 pinned it). Distinct id, distinct inputs.
        Object.freeze({
          id: 'amber-press',
          label: 'Amber Oil (1 raw amber + 1 lantern oil)',
          inputs: Object.freeze({ [ITEM_AMBER]: 1, [ITEM_LANTERN_OIL]: 1 }),
          output: Object.freeze({ [ITEM_AMBER_OIL]: 1 }),
        }),
      ]),
    }),
  }),
});

/**
 * Vance — the watchman. Keeps the Watchtower, patrols the Crossroads at midday, and is indoors by the
 * bell. He sells torches, teaches the torch and the ward post, and trades in rumors of the beacons
 * and the mine. The shell's `parkTownsfolk` overrides these routine anchors on Day 1's opening beat
 * (he waits at the Crash Site beside the Fallen Tree until met and the tree inspected) and during
 * the win window (the Highway Exit).
 */
const VANCE = Object.freeze({
  id: 'vance',
  name: 'Vance',
  role: 'Watchman',
  home: 'Watchtower',
  portrait: 'vance',
  routine: Object.freeze({
    work: Object.freeze({ location: 'Watchtower', tile: Object.freeze({ x: 7, y: 5 }) }),
    errand: Object.freeze({ location: OVERWORLD_KEY, tile: Object.freeze({ x: CROSSROADS_ORIGIN.x + 20, y: CROSSROADS_ORIGIN.y + 10 }) }), // legacy Crossroads (20,10)
    indoor: Object.freeze({ location: 'Watchtower', tile: Object.freeze({ x: 6, y: 5 }) }),
  }),
  // Milestone 9: Vance looks in on the Clinic from 9:30 to 10:30 (minutes 570..630) and walks
  // the avenue to his noon post (Watchtower landing -> stub -> street -> avenue -> errand tile).
  stops: Object.freeze([
    Object.freeze({ id: 'clinic', start: 570, end: 630, location: 'Clinic', tile: Object.freeze({ x: 7, y: 5 }) }),
  ]),
  // M12 (Q-189): door-to-door stop walks — Vance walks Watchtower landing -> Clinic landing
  // (8:55–9:30) and back (10:30–11:10).
  stopWalks: Object.freeze([
    Object.freeze({
      id: 'clinic',
      route: Object.freeze([[85, 58], [85, 54], [72, 54], [72, 47], [67, 47]]),
      to: Object.freeze({ start: 535, end: 570 }),
      back: Object.freeze({ start: 630, end: 670 }),
    }),
  ]),
  commuteRoute: Object.freeze([[85, 58], [85, 56], [85, 54], [72, 54], [72, 48]]),
  // Q-186: Vance's afternoon patrol — a beat around the town square south of his post (20 tiles,
  // 44 walking minutes + 14-minute pause; 58-minute cycle).
  strollRoute: Object.freeze([[72, 48], [72, 54], [68, 54], [68, 48], [72, 48]]),
  strollWalkMinutes: 44,
  strollCycleMinutes: 58,
  dialogue: Object.freeze({
    firstMeeting: Object.freeze([
      'Vance rests a hand on his lantern. "Watchman. I count what comes out of the dark. You count your beacons — we should talk."',
    ]),
    daytime: Object.freeze([
      '"Moved three last night, west of the crossroads. Too quiet for that many."',
      '"The mine\'s deeper than it used to be. Something down there keeps score."',
      '"Carry a torch. Not for the light — for the courage."',
    ]),
    preCurfew: Object.freeze([
      '"Bell\'s nearly. I\'ll be inside by six, and so should you. Don\'t be counting sheep in the roads."',
    ]),
    lockedDoorKnock: Object.freeze([
      '"Door\'s barred. Whatever you\'re after, it\'ll have to wait for daylight."',
    ]),
    beacon: Object.freeze([
      '"Light the beacons and I\'ll watch the roads one less way. That\'s the deal."',
      '"When all three burn, even the midday gets a little easier to believe in."',
    ]),
    // M11 (Q-188): afterglow pool for the two days after a relight.
    afterBeacon: Object.freeze([
      '"A flame is up. I can feel the road remembering itself — keep going."',
      '"That\'s one watch-fire back on the map. The fog pulls back a little every time."',
    ]),
    // M12 (Q-189): state-reactive pools.
    beaconLit: Object.freeze([
      '"One flame back on the map. I can feel the road remembering itself."',
      '"Two flames. The fog is pulling back from the crossroads already."',
      '"All three burn. The Highway Exit is open — the rest is up to you."',
    ]),
    weather: Object.freeze([
      '"Rain hides footprints. Fine by me — the dark hates a clean trail."',
    ]),
    wailerNight: Object.freeze([
      '"It walked last night. You are still standing, so you did something right."',
    ]),
    harvest: Object.freeze([
      '"A farmer with a full pack. Good. The valley needs people who plant things."',
    ]),
  }),
  shop: Object.freeze({
    buy: Object.freeze({
      [ITEM_TORCH]: 30,
    }),
    sell: Object.freeze({}),
    /** Vance "teaches" rather than crafts: the lessons unlock knowledge, not items. */
    special: Object.freeze({
      id: 'teach',
      label: 'Learn',
      recipes: Object.freeze([
        Object.freeze({ id: 'torch', label: 'Torch (5 stone -> 1 torch)', inputs: Object.freeze({}), output: Object.freeze({}), teaches: ITEM_TORCH }),
        Object.freeze({ id: 'ward-post', label: 'Ward Post (chalk wards)', inputs: Object.freeze({}), output: Object.freeze({}), teaches: 'ward-post' }),
      ]),
    }),
  }),
});

/**
 * Marge — the diner owner. Runs the Roadside Diner all day and locks it at the bell — unless the
 * Late-Night Kitchen errand is done, which keeps the door open an extra hour. Her notice board is
 * indoors, by the door, and is the town's errand queue.
 */
const MARGE = Object.freeze({
  id: 'marge',
  name: 'Marge',
  role: 'Diner Owner',
  home: 'Diner',
  portrait: 'marge',
  routine: Object.freeze({
    work: Object.freeze({ location: 'Diner', tile: Object.freeze({ x: 6, y: 4 }) }),
    errand: Object.freeze({ location: OVERWORLD_KEY, tile: Object.freeze({ x: CROSSROADS_ORIGIN.x + 12, y: CROSSROADS_ORIGIN.y + 18 }) }), // legacy Crossroads (12,18)
    indoor: Object.freeze({ location: 'Diner', tile: Object.freeze({ x: 8, y: 5 }) }),
  }),
  // Milestone 9: Marge's noon walk (Diner landing -> stub -> errand tile on the south side).
  commuteRoute: Object.freeze([[61, 58], [61, 56], [64, 56]]),
  // Q-186: Marge's afternoon rounds — a loop around the Diner's south side (20 tiles, 42 walking
  // minutes + 16-minute pause; 58-minute cycle).
  strollRoute: Object.freeze([[64, 56], [64, 53], [58, 53], [58, 57], [64, 57], [64, 56]]),
  strollWalkMinutes: 42,
  strollCycleMinutes: 58,
  dialogue: Object.freeze({
    firstMeeting: Object.freeze([
      'Marge wipes the counter. "Fresh face! Good. Sit down, eat something, and stop letting that thing outside win."',
    ]),
    // M16 (Q-194): the echo-cycle first conversation — on New Game+ Marge remembers the farmer
    // who walked out of (or stayed in) the hollow on the previous run. Selected only while
    // `met` is still false and the shell passes `remembers: true`; once met, the other pools run.
    remembers: Object.freeze([
      'Marge looks up from the counter before you speak. "I remember you, honey — I remember your name. You came back."',
      '"Back at my counter again. I remembered your face and your name the moment you walked in."',
    ]),
    daytime: Object.freeze([
      '"Stew\'s hot, the pie\'s honest, and the notice board\'s got work for anyone brave enough."',
      '"You eat real food or you eat the dark, farmer. Your pick."',
      '"Board\'s by the door. Read it, or ignore it — but the roads don\'t care either way."',
    ]),
    preCurfew: Object.freeze([
      '"Kitchen\'s closing. Eat now, or go home and bar your door."',
    ]),
    lockedDoorKnock: Object.freeze([
      '"Door\'s locked, hon. Unless I\'m cooking past six — and even then, don\'t knock like that."',
    ]),
    beacon: Object.freeze([
      '"Beacons, huh. Marge used to read those stories to the trucks that don\'t come anymore."',
    ]),
    // M11 (Q-188): afterglow pool for the two days after a relight.
    afterBeacon: Object.freeze([
      '"A flame\'s lit? Smell that — air\'s clearer already. Come by the Diner, first stew\'s on the house."',
      '"One of those old stories just woke up. Don\'t you let it go out."',
    ]),
    // M12 (Q-189): state-reactive pools.
    beaconLit: Object.freeze([
      '"One of those old beacons is lit! The Diner sign buzzed when it caught."',
      '"Two flames now. The whole town is talking about the road again."',
      '"Three flames! Sit down, eat — tonight the coffee is on the house."',
    ]),
    weather: Object.freeze([
      '"Rainy day means soup day. Come by the Diner before the bell."',
    ]),
    wailerNight: Object.freeze([
      '"I heard that scream past midnight. Locked the door and put the kettle on. You look like you need a bowl."',
    ]),
    harvest: Object.freeze([
      '"Look at those vegetables! Bring them by the Diner and I\'ll cook you something proper."',
    ]),
  }),
  shop: Object.freeze({
    buy: Object.freeze({
      [ITEM_DINER_STEW]: 60,
      [ITEM_HEARTY_PIE]: 120,
    }),
    sell: Object.freeze({
      [ITEM_TURNIP]: 40,
      [ITEM_GOLDEN_SQUASH]: 100,
    }),
    special: Object.freeze({
      id: 'cook',
      label: 'Cook',
      recipes: Object.freeze([
        Object.freeze({
          id: 'diner-stew',
          label: 'Diner Stew (2 turnip + 1 wood fuel)',
          inputs: Object.freeze({ [ITEM_TURNIP]: 2, [ITEM_WOOD]: 1 }),
          output: Object.freeze({ [ITEM_DINER_STEW]: 1 }),
        }),
        Object.freeze({
          id: 'hearty-pie',
          label: 'Hearty Pie (2 golden squash + 1 turnip)',
          inputs: Object.freeze({ [ITEM_GOLDEN_SQUASH]: 2, [ITEM_TURNIP]: 1 }),
          output: Object.freeze({ [ITEM_HEARTY_PIE]: 1 }),
        }),
      ]),
    }),
  }),
});

/**
 * All four townsfolk, keyed by id and listed in the order the player meets them down the highway.
 * @type {Readonly<Record<string, object>>}
 */
export const TOWNSFOLK = Object.freeze({
  gideon: GIDEON,
  clara: CLARA,
  vance: VANCE,
  marge: MARGE,
});

/** The townsfolk ids, in meeting order. @type {ReadonlyArray<string>} */
export const TOWNSFOLK_IDS = Object.freeze(['gideon', 'clara', 'vance', 'marge']);

/**
 * The minute a location's door actually locks. Every curfew-locked interior locks at the bell
 * (minute 1080); the Diner alone holds an hour past it when the Late-Night Kitchen errand is done.
 * @param {string} locationKey the interior's key (`'Diner'`, `'Forge'`, ...)
 * @param {boolean} [lateNightKitchen=false] whether the Late-Night Kitchen errand is complete
 * @returns {number} the lock-out minute (absolute)
 */
export function doorLockMinute(locationKey, lateNightKitchen = false) {
  if (locationKey === 'Diner' && lateNightKitchen) return DINER_PERK_LOCK_MINUTE;
  return INDOOR_START_MINUTE;
}

/**
 * Is a townsfolk indoors (locked in) at a minute? True from the bell onward — the same instant their
 * door locks — so the shell can answer "can the player reach them?" without a second clock.
 * @param {object} npc a {@link TOWNSFOLK} entry
 * @param {number} minute the absolute minute
 * @returns {boolean}
 */
export function isIndoorAt(npc, minute) {
  return minute >= INDOOR_START_MINUTE;
}