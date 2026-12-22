/**
 * monsterGuide.js — Q-191: Harvest Hollow · Field Guide — The Hollow's Monsters, as pure data.
 *
 * The same content as `docs/monster-guide.html`, packaged for the in-game Field Guide overlay
 * (hotkey L / Pause → Field Guide). Pure, frozen, DOM-free; no engine, session or state reads.
 * Keep the numbers aligned with the combat/monster modules and the web page — tests pin the key
 * stats, sword hit counts and roster rows.
 *
 * @module codex/monsterGuide
 */

/** Quick stat cards shown on the Overview tab. */
export const FIELD_GUIDE_STATS = Object.freeze([
  Object.freeze({ value: '3 tiers', label: 'Rusty 8 · Steel 18 · Warded 30 damage' }),
  Object.freeze({ value: '19:30', label: 'Nightfall — outdoor raids spawn at the phase edge' }),
  Object.freeze({ value: '10–24 tiles', label: 'Outdoor raid spawn ring around the farmer' }),
  Object.freeze({ value: 'Floors 1–15', label: 'Mine bands; Floor 15 is the fixed finale' }),
]);

/** The five monsters, in guide order. */
export const MONSTER_GUIDE = Object.freeze([
  Object.freeze({
    id: 'blightCrawler',
    anchor: 'blight-crawler',
    name: 'Blight-Crawler',
    role: 'the night raider',
    spriteY: -192,
    hp: 24,
    damage: 8,
    damageLabel: '8 damage',
    speed: '1.15× walk speed',
    telegraphTiles: 1.8,
    tagline: 'Fast, fragile, and the only monster that attacks your lights and crops instead of just you.',
    tags: Object.freeze(['24 HP', '8 damage', '1.15× walk speed', 'Telegraph 1.8 tiles']),
    where: Object.freeze([
      'Night 1 Homestead rail: 1–2 Crawlers on the south two rows of the tilled field, never within 8 tiles of you.',
      'Night 2+ outdoor standard raid: 2 Blight-Crawlers + 1 Wisp-Lure, 10–24 tiles out, away from any lit tile.',
      'Beacon #1 (Homestead region) suppresses Crawlers there — raids become a single Wisp-Lure. Beacon #3 stops outdoor raids everywhere.',
      'Mine F1–5: all Crawlers; F6–10: half of the band roll.',
    ]),
    capabilities: Object.freeze([
      'Fastest monster: 1.15× walk — faster than your walk, slower than a sprint.',
      'Torch-hunter: picks the nearest lone torch (one with no other repel light covering it) and channels for 3 seconds to snuff it permanently.',
      'Crop-blight: stepping onto an unlit immature crop delays growth by 1 day; a second separate visit destroys it. Lit crops are immune.',
      'With no torch or crop target it chases and bites for 8 damage.',
    ]),
    tips: Object.freeze([
      'Sword hits: Rusty 3 · Steel 2 · Warded 1.',
      'Sprint away to break its chase, then turn and swing; a critical can one-shot it.',
      'Protect crops with a pair of overlapping torches or a lantern / Ward Post — then no torch is lone and no crop is unlit.',
      'It stops while channeling a torch: hit it during the 3-second channel.',
    ]),
    drops: '1 Shadow Dust — 60%.',
    hits: Object.freeze({ rusty: '3 hits', steel: '2 hits', warded: '1 hit' }),
  }),
  Object.freeze({
    id: 'wispLure',
    anchor: 'wisp-lure',
    name: 'Wisp-Lure',
    role: 'the disguised trap',
    spriteY: -384,
    hp: 20,
    damage: 12,
    damageLabel: '12 damage + 10 stamina drain',
    speed: '0.9× walk speed',
    telegraphTiles: 2.9,
    tagline: 'Looks like a pale, tempting light in the dark. It is not.',
    tags: Object.freeze(['20 HP', '12 damage', '+10 stamina drain', '0.9× walk speed', 'Telegraph 2.9 tiles']),
    where: Object.freeze([
      'Night 2+ outdoors: one in every standard raid (2 Crawlers + 1 Wisp-Lure). After Beacon #1, Homestead raids are only this single Wisp-Lure.',
      'Mine F11–14: the band rolls 3–5 monsters, 60% Deep-Dweller / 40% Wisp-Lure.',
      'Never on Night 1 and never in the F15 finale.',
    ]),
    capabilities: Object.freeze([
      'Disguised: starts frozen in place disguised as a pale wisp-like lure until triggered.',
      'Lunge: when you come within 2.5 tiles it springs at you once, drops the disguise, then chases without a distance gate.',
      'A landed hit deals 12 damage and drains 10 stamina (clamped at 0; the drain alone never causes exhaustion or pass-out).',
      'Slowest chaser once revealed (0.9× walk) — easy to outwalk while moving.',
    ]),
    tips: Object.freeze([
      'Sword hits: Rusty 3 · Steel 2 · Warded 1.',
      'Do not walk into its 2.5-tile bait radius while disguised — let it lunge past, then swing as it recovers, or back away and let it chase into your blade.',
      'If you are low on stamina, keep your distance: the drain only lands on contact.',
    ]),
    drops: '1 Shadow Dust — 100%. The reliable dust farm.',
    hits: Object.freeze({ rusty: '3 hits', steel: '2 hits', warded: '1 hit' }),
  }),
  Object.freeze({
    id: 'hollowed',
    anchor: 'hollowed',
    name: 'The Hollowed',
    role: 'the safe-zone edge guardian',
    spriteY: -576,
    hp: 90,
    damage: 22,
    damageLabel: '22 damage',
    speed: '0.65× walk speed',
    telegraphTiles: 3.0,
    tagline: 'The slowest and toughest monster. A plain or Steel sword can only stagger it.',
    tags: Object.freeze(['90 HP', '22 damage', '0.65× walk speed', 'Immune to non-warded swords', 'Telegraph 3.0 tiles']),
    where: Object.freeze([
      'Night 1 Homestead rail: one dormant watcher stands 8 tiles due south of the porch light. Approach within 2.5 tiles or swing at it and it melts into the pines — no fight, no loot.',
      'Mine Floor 15 Finale Chamber: one fixed Hollowed at tile (5, 6), just outside the Beacon #3 brazier’s safe radius.',
      'Never joins random bands or outdoor raids.',
    ]),
    capabilities: Object.freeze([
      'Warded-only death: any non-warded hit deals 0 damage — only knockback and a 2-second stun.',
      'Safe-zone standoff: stops at the edge of a hard or absolute light (Ward Post, streetlamp, porch/beacon). Torches and the lantern do not stop it.',
      'Silence: within 8 tiles of a live Hollowed the night ambience fades to silence.',
      'Slow but heavy: 22 damage per contact.',
    ]),
    tips: Object.freeze([
      'Only the Warded Sword can hurt it — 3 hits × 30 damage = 90 HP.',
      'Forge the Warded Sword at Gideon’s forge (B): Steel Sword + 500g + 3 Gold Bars + 3 Shadow Dust + 2 Moon-Blooms. Steel: Rusty Sword + 400g + 5 Iron Bars.',
      'Use a Ward Post, streetlamp or porch edge to hold it at arm’s length, then strike from the safe side. A non-warded swing buys 2 seconds of stun to escape.',
    ]),
    drops: '2 Shadow Dust — 100% + 1 Moon-Bloom — 30%.',
    hits: Object.freeze({ rusty: '0 dmg (immune)', steel: '0 dmg (immune)', warded: '3 hits' }),
  }),
  Object.freeze({
    id: 'deepDweller',
    anchor: 'deep-dweller',
    name: 'Deep-Dweller',
    role: 'the deep-vein guard',
    spriteY: -768,
    hp: 65,
    damage: 18,
    damageLabel: '18 damage',
    speed: '0.75× walk speed',
    telegraphTiles: 2.2,
    tagline: 'A mine-only ambusher that stands still like part of the rock until you practically step on it.',
    tags: Object.freeze(['65 HP', '18 damage', '0.75× walk speed', 'Heavy knockback resistance (0.25×)', 'Telegraph 2.2 tiles']),
    where: Object.freeze([
      'Mine F6–10: 2–4 monsters per floor, 50% Deep-Dweller / 50% Blight-Crawler.',
      'Mine F11–14: 3–5 monsters per floor, 60% Deep-Dweller / 40% Wisp-Lure.',
      'Mine F15 Finale: two fixed Deep-Dwellers at (10, 6) and (16, 6), inside the Beacon #3 brazier’s safe radius — safe light does not bother them.',
      'Never outdoors. Band monsters always spawn more than 5 tiles from the ladder/elevator.',
    ]),
    capabilities: Object.freeze([
      'Stationary guard: holds its vein tile until you stand on its exact tile, then chases you.',
      'Heavy: knockback is scaled to 0.25× — you cannot bat it away like lighter monsters.',
      'Ignores safe zones and will stand right inside the brazier light.',
      '18 damage a hit; slow enough to walk away from if you keep clear of dead ends.',
    ]),
    tips: Object.freeze([
      'Sword hits: Rusty 9 · Steel 4 · Warded 3.',
      'Fight in open tunnel, not a corner: back away between swings because knockback barely moves it.',
      'You take one hit every 1.2 s at most (post-hit invulnerability) — disengage and strafe instead of trading blows.',
      'Best early source of Gold Ore and a second source of Moon-Bloom.',
    ]),
    drops: '2–3 Iron/Gold Ore — 100% + 1 Shadow Dust — 50% + 1 Moon-Bloom — 25%.',
    hits: Object.freeze({ rusty: '9 hits', steel: '4 hits', warded: '3 hits' }),
  }),
  Object.freeze({
    id: 'wailer',
    anchor: 'wailer',
    name: 'The Wailer',
    role: 'the midnight stalker',
    spriteY: -960,
    hp: 160,
    damage: 26,
    damageLabel: '26 contact dmg · wail 14 + 15 stamina',
    speed: '0.78× walk speed',
    telegraphTiles: 4.0,
    tagline: 'A tall, bone-pale corpse in wet rags that screams at the night. Slow enough to outwalk — but it never stops, and it takes a lot of killing.',
    tags: Object.freeze(['160 HP', '26 contact dmg', '0.78× walk speed', '0.6× knockback', 'Telegraph 4.0 tiles']),
    where: Object.freeze([
      'Midnight, Night 2 onward: once the clock passes 00:00, one Wailer rises on the active outdoor surface if you are outside (waiting when you next step out if indoors).',
      'One per night: spawns 12–22 tiles from you on clear, unlit ground — never in the Mine, never on Night 1’s safety rail, never once Beacon #3 has opened the highway.',
      'Beacon #1 does not stop it: Homestead nights after Beacon #1 still get the Wailer after midnight (the raid is just a lone Wisp-Lure).',
      'Stalks across the whole outdoor map until dawn / 2:00 AM pass-out, when it vanishes.',
    ]),
    capabilities: Object.freeze([
      'Relentless: always stalks the farmer (0.78× walk = 1.56). You can outwalk it at 2.0, but it never loses interest.',
      'Absolute-light only: stops at porch / streetlamp / beacon light. Ward Posts, torches and your lantern do not stop its stride.',
      'The scream: every 12 s (first at 5 s) it screams. Beyond 7 tiles it is ambient; within 7 tiles it plants for a 1.3 s wind-up, then bursts in a 5-tile wail: 14 damage + 15 stamina drain and snuffs every placed torch in range.',
      'Hard or absolute cover (Ward Post, streetlamp, porch, beacon) blocks the wail’s damage and drain — torches and your lantern do not.',
      'Hard to stagger: knockback is 0.6×; contact is 26 damage.',
    ]),
    tips: Object.freeze([
      'Sword hits: Rusty 20 · Steel 9 · Warded 6. Any sword hurts it — it just has a deep health pool.',
      'Bait the wail: when the rings start, back out of 5 tiles or step onto a Ward Post / static light, then punish during the recovery.',
      'In the open, strafe between swings and use the ~1.2 s post-hit invulnerability; never trade hits with 26-damage contact.',
      'Every wail wipes out nearby torches (not wards/statics) — keep a Ward Post or the porch between you and it.',
    ]),
    drops: '3 Shadow Dust — 100% + 1 Moon-Bloom — 50%.',
    hits: Object.freeze({ rusty: '20 hits', steel: '9 hits', warded: '6 hits' }),
  }),
]);

/** The five ids, in guide order. */
export const MONSTER_GUIDE_IDS = Object.freeze(MONSTER_GUIDE.map((m) => m.id));

/** At-a-glance overview rows. */
export const FIELD_GUIDE_GLANCE = Object.freeze([
  Object.freeze({ monster: 'Blight-Crawler', hp: 24, hit: '8 dmg', speed: '1.15× (fastest)', where: 'Outdoor nights + Mine F1–10', kill: 'Rusty 3 · Steel 2 · Warded 1' }),
  Object.freeze({ monster: 'Wisp-Lure', hp: 20, hit: '12 dmg + 10 stamina', speed: '0.9× (after lunge)', where: 'Outdoor nights + Mine F11–14', kill: 'Rusty 3 · Steel 2 · Warded 1' }),
  Object.freeze({ monster: 'The Hollowed', hp: 90, hit: '22 dmg', speed: '0.65× (slowest)', where: 'Night 1 watcher + Mine F15 finale', kill: 'Warded Sword only — 3 hits' }),
  Object.freeze({ monster: 'Deep-Dweller', hp: 65, hit: '18 dmg', speed: '0.75×', where: 'Mine F6–15 only', kill: 'Rusty 9 · Steel 4 · Warded 3' }),
  Object.freeze({ monster: 'The Wailer', hp: 160, hit: '26 dmg · wail 14 + 15 stamina', speed: '0.78×', where: 'Outdoors after midnight, Night 2+', kill: 'Rusty 20 · Steel 9 · Warded 6' }),
]);

/** Mine floor roster rows. */
export const FIELD_GUIDE_MINE_ROSTER = Object.freeze([
  Object.freeze({ floors: 'F1–5', body: '2–3 monsters · Blight-Crawler 100% · Copper / Coal / Stone ore' }),
  Object.freeze({ floors: 'F6–10', body: '2–4 monsters · Blight-Crawler 50% · Deep-Dweller 50% · Iron / Copper / Coal ore' }),
  Object.freeze({ floors: 'F11–14', body: '3–5 monsters · Deep-Dweller 60% · Wisp-Lure 40% · Gold / Iron ore' }),
  Object.freeze({ floors: 'F15', body: 'Fixed finale chamber · Deep-Dweller ×2 at (10,6) & (16,6) · The Hollowed ×1 at (5,6)' }),
]);

/** Sword tiers vs. monsters. */
export const FIELD_GUIDE_SWORDS = Object.freeze([
  Object.freeze({ sword: 'Rusty Sword', damage: '8', how: 'Starts in weapon slot 6', hits: Object.freeze(['3 hits', '3 hits', '0 dmg (immune)', '9 hits', '20 hits']) }),
  Object.freeze({ sword: 'Steel Sword', damage: '18', how: 'Gideon: 400g + 5 Iron Bars', hits: Object.freeze(['2 hits', '2 hits', '0 dmg (immune)', '4 hits', '9 hits']) }),
  Object.freeze({ sword: 'Warded Sword', damage: '30 · warded', how: 'Gideon: Steel + 500g + 3 Gold Bars + 3 Shadow Dust + 2 Moon-Blooms', hits: Object.freeze(['1 hit', '1 hit', '3 hits', '3 hits', '6 hits']) }),
]);

/** Combat basics + light safety cheat-sheet for the Overview tab. */
export const FIELD_GUIDE_TIPS = Object.freeze([
  'Hold the sword (slot 6) and press Space / click / SWING — one swing per press; sword swings cost no stamina.',
  'Crit chance is 2% for ×3 damage; all sword tiers share it.',
  'After a hit you get about 1.2 s of invulnerability — kiting and spacing beat face-tanking.',
  'Contact damage rolls ±25% (minimum 1). Wisp-Lure stamina drain applies only when its hit lands.',
  'Danger telegraphs appear in each archetype’s strike band (Crawler 1.8, Wisp 2.9, Dweller 2.2, Hollowed 3.0, Wailer 4.0 tiles).',
  'Paranoia tells: a disguised Wisp-Lure’s flame gutters with no wind; a scarecrow whose head turns to watch you is a Scarecrow Mimic (a real one guards the crops around it); storm-night knocks with no voice are never a friend.',
]);

export const FIELD_GUIDE_LIGHT_TIPS = Object.freeze([
  'Absolute (radius 7–7.5): porch light, streetlamps, Beacons — spawns never land on them; repels The Hollowed and The Wailer.',
  'Hard (5.5): Ward Post — repels The Hollowed and blocks a Wailer’s wail.',
  'Small (3): Torch (burns 2 nights) — keeps crops safe; lone torches get snuffed by Crawlers and it does not stop The Hollowed.',
  'Soft (3.5 / 2 / 1 by fuel): your lantern — lights crops for blight safety, but does not stop The Hollowed or The Wailer.',
]);

/** Finds a monster entry by id. @param {string} id @returns {object|null} */
export function monsterGuideEntry(id) {
  return MONSTER_GUIDE.find((m) => m.id === id) ?? null;
}
