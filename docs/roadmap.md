# Harvest Hollow - Roadmap (Milestones 10-20)

Seven player-facing pillars that take Harvest Hollow from cozy-farm demo to a finished, distinctive
game, followed by the post-roadmap **M17** conversion/share/feedback pillar, **M18** tactical
light-network pillar, **M19** risk-crop/paranoia pillar and **M20** weekly-cadence pillar from the joint next-level brainstorm. Each milestone is gated by the same rules as M1-M9: pure headless logic under `js/`, shell
presentation under `games/harvest-hollow/`, no save-format bump unless strictly required, every
deliberate behaviour numbered in `docs/quirks.md` and pinned by a headless test, and the generator
kept byte-deterministic.

| Milestone | Pillar | Player promise | Status |
| --- | --- | --- | --- |
| **M10 — Nightfield** | 1. Make the farm matter after dark | Daytime planting decisions have nighttime consequences: crops that glow/ward, and fog nights that send Blight-Crawlers after unlit crops | **Implemented (Q-187)** |
| **M11 — Beacon Story** | 2. Make the Beacons story beats, not checklist items | Each relight becomes a memorable moment with visible world change, a vision vignette, and a Field Notes “what now?” journal | **Implemented (Q-188)** |
| **M12 — Living Town** | 3. Make the town feel alive all week | Townsfolk react to your progress and the hour, walk door-to-door, and visible errand outcomes reshape the town | **Implemented (Q-189)** |
| **M13 — Signature Nights** | 4. One memorable set piece per few nights | A 7-day rhythm of distinct nights: watcher, Wailer’s first cry, storm night, fog-wall night, deeper-mine pressure rooms | **Implemented (Q-192)** |
| **M14 — Combat Feel** | 5. Combat and tactile feel | Hitstop, knockback, dodge-step, distinct weapon rhythm, muted-phone telegraphs and haptics | **Implemented (Q-190)** |
| **M15 — Atmosphere & Showcase** | 6. Atmosphere and showcase polish | Layered ambience, weather and dusk transitions, a photo mode, an in-game codex and first-time tips | **Implemented (Q-193)** |
| **M16 — The Valley Remembers** | 7. Optional moonshot | Endless / New Game+ where the valley carries echoes of your last escape | **Implemented (Q-194)** |
| **M17 — First 60 Seconds & The One-More-Night Loop** | 8. Conversion, share & feedback polish | Live dusk title + playable cold open, baked postcard/Night Strip PNGs, Dusk Forecast and a Morning Report | **Implemented (Q-195)** |
| **M18 - Light Network & Lantern Sight** | 9. Tactical horror-farm | Paired Ember Braziers (ember-lines that halt Crawlers/block the Hollowed, storm-resistant when paired), directional Reflector Posts (10-tile beams), and a Lantern Sight planning overlay (coverage, radii, raid lanes) | **Implemented (Q-196)** |
| **M19 - Dusk Gamble & Paranoia Tells** | 10. Risk crops & paranoia | Duskbell night-bloom gamble (safe 70g Duskbell, 220g bloom under steady light, 6g husk in the dark or a Storm sputter), Scarecrow Nights (real crop ward or disguised Mimic with a head-turn tell), Wisp-Lure gutter tell, Storm porch knock (answer for a traveller's gift or a Crawler ambush), Overworld harvest/ship fix | **Implemented (Q-197)** |
| **M20 - The Valley's Week** | 11. A 7-day cadence | Sunday Harvest Table on the town green (share a held produce stack for half again its counter worth, townsfolk gather 09:00-15:00) and the Sunday-night Hollow Tide (one Hollowed at the treeline + a tide Crawler wave + thicker night fog, layered over the signature night) | **Implemented (Q-198)** |

## M10 — Nightfield (item 1: the farm matters after dark)

**Goal:** tie the daytime farm loop to the night survival loop so the field itself becomes part of
the light-and-dark chessboard.

1. **Moon-Bloom glow** — a mature Moon-Bloom opens after dark and emits a cool soft light
   (radius 2.5, tier `soft`): it marks the tile safe for the farmer, protects itself and neighbouring
   immature crops from Blight-Crawler blight, and paints a moon-blue glow in the night light pass.
2. **Wick-Reed lantern ward** — a mature Wick-Reed burns year-round as a small hard light
   (radius 2.5, tier `hard`): Hollowed halt at its edge, the tile counts as SAFE, immature crops
   beside it are lit and untargetable by Blight-Crawlers, and at the day rollover it contributes to
   the lit-field growth bonus like any stationary repel light.
3. **Fog nights** — deterministic **Fog Night** every third night from Night 3 (`daysPlayed % 3 === 0`,
   Day-1 onboarding closed, Beacon #3 unlit): the 17:30 bell and nightfall warn the player, the night
   fog banks thicken, and the raid draws two extra Blight-Crawlers onto the Homestead field to hunt
   unlit crops (raid cap raised 3 → 5 that night). Lighting crops with torches/wards/Wick-Reeds or
   the porch lamp is the counter-play.
4. **Crop light legibility** — `SceneRenderer._paintCrop` gives Moon-Bloom and Wick-Reed distinct
   mature heads (moon-blue and ember-amber) so the player can read the light-crops in daylight too.

**Out of scope for M10:** new crops, crop processing, harvest-by-lantern changes beyond the existing
Moon-Bloom night gate, and any save change (crop lights derive from live terrain features; fog
nights derive from the clock).

## M11 — Beacon Story (item 2: story-attached Beacons + Field Notes)

- Relight vision vignettes (inline pixel-art SVG panels like the intro) for Beacon #1/#2/#3 that
  explain who raised them and why the valley slipped out of the world.
- Immediate world reaction: fog thinning in that region, lit windows/lamps, town dialogue shifted
  for the next two days.
- **Field Notes** panel from Map/Pause: current mystery, next lead, recipes learned, people met —
  derived from existing progression/errand bags, no save bump.
- A fuller epilogue sequence with one alternative ending choice.

## M12 — Living Town (item 3: townsfolk want things)

- State-reactive dialogue: comments on Beacon count, weather, hour, surviving a Wailer night,
  crops carried; short barks when passing each other.
- Door-to-door walks: NPCs cross the plaza to the Diner/Clinic/Watchtower for stops instead of
  swapping at the interior boundary; occasional two-person chats.
- Visible errand outcomes: notice-board jobs change the world (lamps lit, a stall opens, a path
  cleared).
- A recurring town ritual (evening Diner rush, morning market) so each hour feels different.

## M13 — Signature Nights (item 4: one memorable set piece per few nights)

- Night 1 watcher whisper/flinch and dawn vanish; Night 2 distant first Wailer cry and torch flicker.
- **Storm night**: streetlamps sputter, wind and rain, keep your own light alive.
- **Fog-wall night** (evolves M10 fog nights): landmarks vanish, monsters chase the lantern.
- Deeper-mine pressure rooms: collapsing bridge, pitch-dark chamber, relic room, light-reactive
  guardian.

## M14 — Combat Feel (item 5: tactical combat and tactile controls)

- Hitstop, knockback, impact particles and screen punch; short dodge-step costing stamina.
- Distinct weapon rhythm (arcs/reach) and a lantern-bash that repels without killing.
- Muted-phone readability: directional Wailer wind-up arrow, off-screen threat edge, bell ripple,
  clearer telegraphs; haptic buzz on hits and near-misses.
- Touch swing buffer and clearer hit feedback.

## M15 — Atmosphere & Showcase (item 6: polish that makes it sing)

- Audio layers: wind/fog bed, directional Wailer scream, distant bell echo, Diner hum, Beacon music
  box chime, dusk variation of the day track.
- Weather/time-of-day transitions: rain puddles, chimney smoke, fireflies at dusk, drifting leaves,
  warm light halos.
- Photo mode / postcard frame, in-game creature guide, contextual first-time tips, refreshed
  touch legend and a clearer porch-chest highlight.

## M16 — The Valley Remembers (item 7: the moonshot) — **Implemented (Q-194)**

**Status:** Implemented. A won run (the Highway Exit's `gameWon` / endless mode) can begin again as
an **Echo Cycle** from the credits card ("Begin Again"), the title card (`N`) or the pause menu.
Everything the valley remembers is derived from one optional positive `progression.cycle` integer
(save schema stays v8 — a conditional additive key, ordinary-run payloads unchanged):

- **A Beacon already lit** — Beacon #1 at the Homestead starts the cycle burning, with its crown,
  world topology and static light applied; Beacon #3 is never pre-lit (it would lift the night).
- **An extra Wailer** — `echoWailerCount(cycle)` = 1 + min(2, cycle): 2 midnight Wailers on Echo
  Cycle 1, 3 from Cycle 2 on.
- **A townsperson who remembers your name** — Marge's first conversation of the cycle uses her
  `remembers` dialogue pool (selected above `firstMeeting`, below a locked-door knock, only while
  un-met).
- **Harder fog nights** — echo Fog/Wall Nights fall on odd nights 3, 5, 7, … (Storm Nights 4, 10,
  16 stay even and keep precedence), add 0/1/2 extra Homestead crop-wave Crawlers (wave cap 2 → 3
  → 4) and thicken the fog-wall banks ×1.15 / ×1.30.
- **Showcase** — the title card names the echo cycle and its echoes, the credits card offers
  "Begin Again", the pause menu carries a New Game+ row once won, and starting New Game+ writes the
  new cycle to the `'auto'` slot immediately; KeyR remains the plain cycle-0 fresh run.

## M17 — First 60 Seconds & The One-More-Night Loop (post-roadmap pillar 8) — **Implemented (Q-195)**

**Goal:** Harvest Hollow's depth was already M16; its first 60 seconds and its share loop still felt
like a prototype. M17 closes that gap with no save-format change (schema stays v8) and no new assets:

- **Live dusk title** — an animated golden-hour Homestead diorama (dusk sky, stars, moon, pines,
  farmhouse with flickering windows, pulsing porch lamp, chimney smoke, fireflies, drifting fog,
  lit Beacon #1 crown when earned) behind real **PLAY / CONTINUE / NEW GAME+** buttons and a slimmer
  legend, hit-tested with the same pure layout the title layer draws.
- **Playable cold open** — the browser's fresh-run entry is now three hold-to-play beats on the
  highway at dusk (walk from the stalled car → raise the lantern at the watcher → light the Homestead
  porch lamp → title drop → Day 1), skippable with Esc or the 44px Skip button. The Q-176 slideshow
  stays as Pause → Replay intro and its player-facing "Fromville" leak is fixed.
- **Baked postcard PNG** — Photo Mode's Save PNG now exports the real framed cream postcard
  (snapshot + title + caption + site/seed footer), not the raw game canvas.
- **Dusk Forecast + Morning Report + Night Strip** — tonight's night is forecast on the HUD and in
  the 5:30 eve-bell / nightfall toasts; four thumbnails are auto-captured through the night
  (18:00 / 22:00 / 00:30 / dawn); the dawn Morning Report grades the night (rows for crops, torches,
  monsters turned back, close calls, goods shipped + notes) with a 2×2 Night Strip and one-click
  **Save Night Strip** PNG.

## M18 — Light Network & Lantern Sight (post-roadmap pillar 9) — **Implemented (Q-196)**

**Goal:** turn the light registry from a safety checker into an expressive, readable defense
garden — "cozy tower-defense geometry" layered on the existing tiers with no save-version bump
(optional reflector `facing` rides placed-light rows; the schema stays v8).

- **Ember Braziers** (`J`, 6 Stone + 1 Wood) — permanent `small` lights (radius 3.0) that pair with
  their nearest brazier within 8 tiles to raise a `hard`-tier **ember-line**: it blocks the Hollowed
  and halts Blight-Crawlers at the line's edge; linked pairs resist Storm Night sputter while lone
  braziers blink like streetlamps.
- **Reflector Posts** (`U`, 4 Stone + 1 Wood) — permanent `small` posts with a facing (defaults to
  your facing; press `U` again on the post to rotate 90° for free) that throw a narrow **10-tile
  beam** at `small` tier: crops under it are lit, tiles count SAFE, raid spawns avoid it, and the
  Hollowed/Wailer don't treat it as a wall.
- **Persistent world art** — bowls with embers, glowing ember links, reflector posts with glass
  diamonds, and translucent beam wedges drawn in logical world space (`LightNetworkLayer`, order 11).
- **Lantern Sight** (`I`, or Pause → Lantern Sight for touch) — a CSS-pixel planning overlay
  (`LanternSightLayer`, order 26) that always plans for 20:00 night: dark-pocket vs tier-coloured
  tile coverage, exact light-radius rings, ember/beam lines, and red inward **raid approach lanes**
  for unlit compass sectors at the 10 / 15 / 20-tile spawn rings. Reduced motion freezes the pulse.

## M19 - Dusk Gamble & Paranoia Tells (post-roadmap pillar 10) - **Implemented (Q-197)**

**Goal:** give the farm a high-risk, high-reward night decision and give the dark a few things worth
being paranoid about - with tells a careful player can learn. No save-version bump (a resolved crop
adds a conditional `gamble` key; the schema stays v8) and no new assets.

- **Duskbell, the Dusk Gamble crop** (Clara, 55g seeds; two watered days, all seasons) - pick a mature
  bud for the safe **Duskbell** (70g), or leave it one more night:
  - under a stationary repel light shining at the rollover (torch, ward, static lamp, crop light,
    reflector beam, ember-line) it **blooms** into a **Duskbell Bloom** (220g);
  - in the dark - or under a Storm Night streetlamp / unlinked-brazier sputter, sampled
    deterministically at the rollover beat - it withers to a **Hollow Husk** (6g);
  - paired Ember Braziers resist the storm and hold a Duskbell through it; the carried lantern never
    counts (it walks to bed with the farmer); resolved Duskbells keep their verdict (and save it
    conditionally), and the dawn toast reports how many bloomed and withered.
- **Scarecrow Nights** (nights 3, 7, 11, ... while Beacon #3 is unlit) - at nightfall a scarecrow
  stands on one of four field-edge sockets around the Homestead field:
  - a **real scarecrow** is a solid straw guardian that wards crops within 4.5 tiles from
    Blight-Crawler blight and targeting;
  - a **Scarecrow Mimic** (28 HP, 14 dmg, 2 Shadow Dust) is a monster disguised as the same figure -
    no health bar, no danger telegraph, no soundtrack threat and no SWING prompt. Its tell: within
    7 tiles its head turns toward the farmer and its eyes glint red every few seconds, and stepping
    inside 2 tiles or landing a hit wakes it into a lunge and chase.
- **Wisp-Lure decoy tell** - a disguised Wisp-Lure's pale flame gutters every few seconds while you
  are within 7 tiles: no wind, no shadow.
- **Storm porch knock** - on Storm Nights between 22:30 and 23:15 something knocks three times at
  the farmhouse door. Answer it (`E` / the facing prompt) or leave it:
  - a **traveller** calls through the rain (the tell) and leaves a Duskbell Bloom and two Duskbell
    Seeds;
  - a **mimic** knocks in three slow, even beats with no voice (the tell) and spills two
    Blight-Crawlers onto the porch apron;
  - ignoring it lets the knocking fade at 23:15 with no loss; the outcome is deterministic per
    seed + night and fires once per Storm Night on the Overworld.
- **Unified-Overworld farm loop fix** - harvesting, shipping and the ready-crop prompt now follow
  the active location (Space/E picks Overworld crops, the smart primary reads HARVEST, the
  Overworld shipping bin ships the held item into the shared bin's overnight sale), and the morning
  crop counts come from the Overworld field instead of the legacy starter plot.
- **Presentation** - Duskbell bud/bloom/husk crop art, scarecrow prop art, the mimic's disguised and
  revealed bodies with the glint tell, the Wisp-Lure gutter overlay, a `porchKnock` procedural cue,
  a paranoia-tells Field Guide tip, and Storm Dusk Forecast lines that name Duskbells and the knock.

## M20 - The Valley's Week (post-roadmap pillar 11) - **Implemented (Q-198)**

**Goal:** give the valley a readable 7-day rhythm - a communal daytime Sunday and a Sunday night
when the dark surges - with no vote UI, no new save keys (schema stays v8) and no new assets.

- **Sunday Harvest Table** (town green beside the Diner, `OVERWORLD_LANDMARKS.harvestTable`) - a
  temporary trestle-table prop stands every Sunday (days 7 / 14 / 21 / 28) from dawn to the next
  dawn:
  - share a held stack of produce (crops and forage) and the valley pays **half again** its counter
    worth on the spot (`round(price * stack * 1.5)`; Clara's counter price, or the item's own price
    where she does not buy it); seeds, tools, dishes and drops are refused; closed after the 5:30
    bell;
  - between 09:00 and 15:00 Clara, Marge, Gideon and Vance gather at four seats around the table;
  - the facing prompt reads `[E] Share at the Harvest Table`, the touch smart primary reads
    **SHARE**, and a faced table beats the neighbouring townsfolk.
- **Hollow Tide** (Sunday night, after onboarding, while Beacon #3 is unlit) - a modifier layered
  over whatever signature night the calendar gives (Storm / Fog-Wall Sundays keep their name and
  append the tide):
  - one **Hollowed** rises at the treeline 10-14 tiles from the farmer on dark clear ground - slow,
    stopped only by hard/absolute light (Ward Post, streetlamp, porch, ember-line);
  - a **tide wave** of 2 crop-hunting Blight-Crawlers (3 on Echo Cycle 1, 4 from Cycle 2; its own
    pool, never counted by the raid cap or Fog-Wave pools) crawls around the Homestead field;
  - the night fog thickens 1.18x through a dedicated `fogTide` hook;
  - the Dusk Forecast carries the tide all day (a calm Sunday escalates to the warning tone) and
    the Morning Report tags the night ` · Hollow Tide` with its own note.
- **Sunday morning** - the wake toast names the Harvest Table (a pass-out wake keeps Vance's
  rescue line instead); the Dusk Forecast carries the Hollow Tide all day and the nightfall toast
  names it; the Morning Report tags the night ` · Hollow Tide`.
