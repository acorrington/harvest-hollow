# Harvest Hollow

**A cozy farming RPG that turns into a survival horror after dark. Tend the valley by day — keep the lights burning by night — in a zero-build, dependency-free HTML5 Canvas 2D game.**

[**▶ Play the live build**](https://harvest-hollow.onrender.com/) · [MIT License](LICENSE)

![Harvest Hollow title screen](docs/screenshots/title.png)

| The Homestead | The farm |
| --- | --- |
| ![The Homestead — farmhouse, porch chest, field and pond](docs/screenshots/homestead.png) | ![The farm — tilled plot and crops](docs/screenshots/farm.png) |

## What it is

Harvest Hollow is a small valley town that keeps its lights on for a reason. By day it is a cozy
farming life: hoe soil, sow seeds, water, harvest, ship crops for gold, talk to the townsfolk,
browse the shops, and work the mine.

When the light fails, the valley changes. A curfew fogs the map, monsters come out of the
treeline, and a lantern — or a lit Beacon — is the difference between safe ground and a bad
night. Relight **three old Beacons** and clear the fallen highway tree to open the road out.
Survive that, and the run opens into an endless mode.

Everything is plain ES modules with **no build step and no dependencies**: `index.html` serves
the game straight from the repository.

## Controls

| Input | Action |
| --- | --- |
| `WASD` / arrows | Move |
| `Shift` | Run |
| `Space` / `E` / click | Use the selected tool · harvest a ready crop · ship the held item at the shipping bin |
| `X` | Interact · enter the mine · talk · share produce at the Sunday Harvest Table (with `E` / `X`, or the touch SHARE button) |
| `1`–`6` | Select hotbar slot |
| `C` / `B` | Craft · forge |
| `M` | Toggle farm ⇄ mine |
| `T` | Sleep |
| `N` | Field Notes journal (on a won title card: New Game+) |
| `L` | Field Guide — The Hollow's Monsters (also Pause → Field Guide) |
| `K` | Photo Mode — postcard snapshot with Save PNG (also Pause → Photo Mode) |
| `Q` | Dodge-step in the held direction (costs 12 stamina, brief i-frames) |
| `Z` | Lantern-bash: knock back and stun monsters in front without killing |
| `I` | Lantern Sight — planning overlay showing night tile coverage, light radii, ember-lines, beams and red raid lanes (also Pause → Lantern Sight) |
| `J` | Place an Ember Brazier on the facing tile (6 Stone + 1 Wood; pair within 8 tiles for an ember-line that halts Crawlers and resists storms) |
| `U` | Place (or rotate 90° for free) a Reflector Post (4 Stone + 1 Wood; narrow 10-tile beam along your facing) |
| `Esc` | Pause menu |
| `F5` / `F6` | Quick save / quick load (plus autosave on sleep) |
| `F3` | Performance overlay |
| `-` `=` `0` | Zoom out / in / reset |
| `Tab` | Vance's road map (toggles the parchment map overlay) |

On phones and tablets a touch control strip appears automatically: a joystick docked in the
lower-left that floats under your thumb anywhere on the left half of the screen, tool/lantern
buttons on the right, a slot strip, a top row with MAP / pause / save / craft (mute lives in the
pause menu), and a DOM pause menu. Double-tap the joystick to dodge-step; the touch primary also
buffers a sword tap made during the previous swing for 260 ms.

The title screen offers **PLAY / CONTINUE** (plus **NEW GAME+** once you have won), with `Space` /
`C` / `N` as keyboard shortcuts. A fresh browser run opens with a short playable prologue — hold
`Space` / `E` / arrows (or touch and hold the scene) to walk the highway, raise your lantern at the
watcher, and light the porch lamp; press `Esc` or **Skip** to jump straight to Day 1.

## Run it locally

```bash
npm start          # http://localhost:8123/
```

ES modules need an HTTP origin, so `npm start` runs a 60-line static server
(`scripts/serve.mjs`) — no install step, no bundler.

```bash
npm test           # 1,280 headless checks across 40 verification suites
npm run audit      # architecture audit (196 files, 0 errors)
npm run assets     # regenerate the generated sprite sheets (skips hand-authored ones)
```

## Architecture

Three layers, with boundaries enforced by `npm run audit`:

| Layer | Contents | Contract |
| --- | --- | --- |
| [`engine/`](engine/) | GameEngine, InputManager, Camera, GameView, Particles, GameSession, SaveManager, math, HUD helpers | Carries **zero game knowledge**. No imports outside `engine/`, no world constants, no branding. |
| [`js/`](js/) | Characters, locations, crops, terrain features, items, inventory, combat, persistence | Strictly **headless**: no DOM, canvas, or Web Audio. Runs under Node for the test suites. |
| [`games/harvest-hollow/`](games/harvest-hollow/) | Shell, rendering, HUD, DOM overlays, touch controls, audio manager | The only place game content and presentation live. |

- `tests/` holds the headless verification suites; `npm test` runs all 40.
- [`docs/roadmap.md`](docs/roadmap.md) lays out the seven later milestones (M10–M16) beyond the M1–M9 arc — all implemented — plus the post-roadmap **M17 First 60 Seconds & The One-More-Night Loop** polish pillar, **M18 Light Network & Lantern Sight** tactical pillar, **M19 Dusk Gamble & Paranoia Tells** risk-crop/paranoia pillar and **M20 The Valley's Week** weekly-cadence pillar.
- `docs/quirks.md` is the design and engineering quirks catalog: every intentional quirk or
  deliberate divergence is numbered (`Q-###`) and pinned by a test.
- Type tests are answered **nominally** (rule 4): `feature.isHoeDirt`, `feature.isTree`,
  `character.isMonster` — never `instanceof` or duck-typing on game classes.

## Milestones

| Milestone | Delivered |
| --- | --- |
| M1–M4 | Farming world, curfew/light safety loop, townsfolk & economy, monsters, combat, mine floors |
| M5 | Day-1 onboarding beats, three Beacons + relight topology, night-harvest/forage gates, Night-1 safety rail, Highway win/epilogue/endless, save format v5 |
| M6 | Touch controls (joystick, hotbar strip, pause menu), Web Audio with headless cue rules, preloaded sprite sheets with procedural fallback |
| Hotfix | HUD hover readout reads terrain features by nominal tag — no more `isWatered` crash on grass/tree tiles |
| M7 | Playable Everywhere: field-of-view policy in tiles, pinch-to-zoom, responsive title/HUD, settings (volume, mute, reduce motion, text size, reset zoom) |
| M8 | Closer camera & Fromville-inspired unified 120×96 overworld (one `Overworld` location replacing Homestead/Crossroads/DeepWoods, NW→SE highway + Loop Warp, Mine Entrance Arch, landmarks, the east-woods Old Mill & millpond with its own lamp and lake trail, every building with a door enterable — 12 interiors, light culling, region-aware night raids), save format v6 with v5→v6 migration |
| Cozy Pass | Farmhouse interior pass (`Q-168`): room shrunk 14×10 → 11×8 with zoned multi-tile furniture (2×2 bed & table, 2×1 counter & curtained window, 3×2 rug decal, nightstand, chairs, cupboard, coat rack, plant pot, wall pictures); `HollowProp` gains `w`/`h` footprints + footprint-aware collision/walkability and `interior_big.png` cell selection; old Farmhouse saves snap to the entry tile on load |
| Cozy Pass II | Interior Cozy Pass (`Q-169`): the other eleven interiors use the same multi-tile kit with their own signature pieces — Forge furnace/anvil/rack, Apothecary oil press, Diner long counter + booths, Watchtower map table/long bench, Clinic cot, Church altar + stained-glass window, Colony House hearth + bunks, Old Mill millstone/sacks, cabins and Greenhouse tables/cabinets; `interior_big.png` grows to 3×6 with 13 new furniture cells, rooms are compacted and door warps re-pinned, M9 station tiles stay in place (Clinic/CabinTwo approaches moved one tile west), and old interior saves on now-blocked tiles snap to `entryTile` |
| Exterior Pass | Exterior building facades (`Q-170`): the twelve overworld buildings get bespoke pixel-art exteriors baked into the terrain canvas — terracotta farmhouse with porch awning and heart plaque, glowing stone Forge with forge chimney, timber-framed herb Apothecary, retro teal Diner with checker band + marquee + shop windows, Watchtower with lantern cupola, clean Clinic with red-cross sign, whitewashed Church with steeple + stained-glass lancets, two-storey porticoed Colony House, glass Greenhouse with weathervane, log cabins with chimneys/firewood/wreath/horseshoe, and the Old Mill with lucam loft + sack hoist + flour sacks; bitmap-font signs (DINER/FORGE/HERBS/CLINIC/WATCH/MILL), coherent multi-tile windows on the existing `litWindows` rects, south/north-facing roof orientation, and legacy flat tiles kept as the unstyled fallback |
| Night Fog | Night fog pass (`Q-171`): as the dark comes on (curfew → nightfall, full through the night) the outdoor map is veiled by cool haze bands, pale fog creeping in from the screen edges and slow world-space fog banks that drift and wrap across the Farm and Overworld; pauses freeze the fog, density follows the darkness curve, and interiors plus the Mine stay clear |
| Fallen Tree | Crash Site Fallen Tree legibility (`Q-175`): the locked Day-1 tree beside Vance is now drawn as a wide horizontal uprooted trunk with roots, snapped branches, moss and a pale torn end (new `foliage/fallenTree` cell + procedural fallback, `fallen` flag preserved through load reconciliation), and facing it shows `USE / [E] Inspect the fallen tree` |
| Story Intro | Optional storybook (`Q-176`, M17 `Q-195`): the five-panel skippable storybook — the highway into the hollow, the Fallen Tree coming down, the fog and its watchers, the three Beacons that open the road, and Vance waiting at the crash site — with inline pixel-art vignettes, keyboard/tap controls and Skip; from M17 fresh browser runs open the playable cold open instead and this storybook lives on Pause → Replay intro |
| The Wailer | Midnight stalker (`Q-172`): from Night 2 onward one Wailer rises outdoors after midnight — 160 HP, 26 contact damage, 0.78× walk, 0.6× knockback, ignoring Ward Posts/torches/lantern (stopped only by porch/streetlamp/beacon light). It screams every ~12 s; inside 7 tiles it winds up 1.3 s (pale rings + rising shriek) then bursts in a 5-tile wail for 14 damage + 15 stamina and snuffs placed torches, blocked by Ward Post / static light cover; Rusty 20 / Steel 9 / Warded 6 hits; drops 3 Shadow Dust + 50% Moon-Bloom |
| Monster Art | Monster graphics pass (`Q-173`): `monster_anim.png` grows to 4×6 32×32 cells (drawn ~2 tiles tall, 1-tile collision) with detailed, scarier repaints of every archetype + the Wailer row (branch-antlered Hollowed, spined/mandibled Crawler, spectral-face Wisp-Lure, plated clawed Deep-Dweller, bone-pale screaming Wailer), repainted 16×16 portraits, dynamic health-bar/telegraph anchoring, scream-ring overlay, and refreshed procedural fallbacks |
| Soundtrack | Adaptive procedural audio (`Q-174`): day / night / mine mood buses crossfade by location and clock; the 0.42 s step sequencer plays sparse notes plus a heartbeat/dissonance threat layer that ramps in from 12 to 3 tiles from any live monster (Wailer weighted highest) and ducks the mood; three synthesized Wailer scream cues with distance-attenuated volume; all Web Audio, no assets |
| Day Music | Day soundtrack revision (`Q-177`): the continuous day pad is gone — the day loop is a 12-step gentle phrase with soft short bass notes, then a 20-step silent break; occasional procedural bird chirps fill the breaks when outdoors in daytime (quiet in interiors, night, mines, and when a monster is near) |
| Hint Bar | HUD hint-line legibility (`Q-178`): the bottom message/hover row now sits on a full-width dark strip with warm high-contrast text (`#f0e8d8` / `#d8ceb8`) instead of flat grey over bright grass, lifting with the touch hotbar strip |
| Session Resilience | Mobile session resilience + Replay intro (`Q-179`): the AudioContext resumes after backgrounding/screen-lock (suspended or iOS interrupted, on next gesture/focus/visibility), the live run flushes into the sleep `'auto'` slot on `visibilitychange(hidden)` / `pagehide` (pure guard refuses title/fades/epilogue/downed/past-pass-out/un-established fresh runs), and the pause menu gains a `Replay intro` row that replays the storybook over the live run and returns straight to play |
| Touch Ergonomics | Portrait touch ergonomics (`Q-180`): the right cluster is now a lantern ring + ONE smart context primary button (TALK / READ / INSPECT / HARVEST for prompts and ready crops; TILL / WATER / SOW / MINE / CHOP / SWING / USE for the held tool, hold-to-charge preserved; combat only steals a conversational prompt while the sword is in hand); the top row is MAP / II only (SAVE and CRAFT stay in the pause menu); touch portrait HUD panels use the compact 122-tall layout capped at 196 wide |
| Smart Primary | Facing world interactables on the smart touch button (`Q-181`): chests read OPEN, doors ENTER, beds SLEEP, forage PICK, stations/beacons/props/mine ladders USE — ahead of the held tool and combat branches, so the porch chest opens even with a torch in hand (fixes the Q-180 regression) |
| Character Art | Character art pass (`Q-182`): `farmer_walk.png` and `npc_walk.png` move to 16×32 cells (1 tile wide, 2 tiles tall) with a full four-direction walk cycle, shaded faces with 2×2 sparkle eyes, brows and cheeks, and distinct outfits — the farmer's wide-brim hat, blue shirt and denim overalls; Gideon's leather apron, rolled sleeves and full beard; Clara's green hat with a flower, long hair and cream apron dress; Vance's navy watch cap, long coat, brass buttons and scarf; Marge's dotted kerchief, orange dress and apron; the 16×16 `characters_npcs.png` fallback cells were repainted to match |
| Rebrand | Player-facing text rebrand (`Q-183`): the title tagline now reads “tend the valley by day · survive it by night”, the touch legend matches the ACTION / LAMP / MAP / II controls, and the page metadata, package description, README and title screenshot no longer mention any other game or a port |
| Click Guard | Opening-click guard (`Q-184`): a touch that opens a card on pointerdown (TALK opening a dialogue, MAP / II opening a map or menu, tapping the title into the intro) swallows its own trailing synthetic click, so it can no longer ghost-click a button in the newly opened card (e.g. TALK on Vance jumping straight to his shop) |
| Dialogue Card | Touch dialogue placement (`Q-185`): on touch layouts the conversation card is centred clear of the joystick and the LAMP / TALK thumb cluster (desktop keeps the bottom dialogue slot), so its full-width Browse shop / Forge rows no longer sit under the button the thumb just tapped |
| Town Strolls | Afternoon errand strolls (`Q-186`): between the noon and evening commutes (12:30–17:20) the four townsfolk no longer stand frozen at the Crossroads — each walks a repeating closed loop around their errand post (Gideon by the Forge corner, Clara past the Apothecary, Vance around the square, Marge by the Diner) with a pause back at the post between loops, animated by the 16×32 walk sprites |
| M10 Nightfield | Make the farm matter after dark (`Q-187`): mature Moon-Bloom glows moon-blue after dark (soft 2.5-tile light, SAFE, shields neighbouring crops from Blight-Crawlers) and mature Wick-Reed burns as a hard 2.5-tile ward day and night (Hollowed halt, lit-field growth bonus); **Fog Nights** fall every third night from Night 3 — eve-bell and nightfall warnings, thicker fog banks, and two extra Blight-Crawlers hunting unlit crops on the Homestead field (raid cap 5); light crops get distinct amber/moon-blue mature heads |
| M11 Beacon Story | Beacons as story beats (`Q-188`): relighting a Beacon opens a skippable pixel-art lore card (The Hearth-Flame / Grove-Flame / Deep-Flame), thins the night fog by 10% per flame, and switches every townsfolk to a two-day afterglow dialogue pool; `Field Notes` (pause menu row or `N`) derives the Mystery, Next Lead, three Beacon statuses, people met and recipes/lessons from the live save; the Highway Exit epilogue now has touch-friendly buttons and a third alternative ending — **Take the Watch** (The Long Watch credits) |
| M12 Living Town | The town feels alive (`Q-189`): Gideon, Clara, Vance and Marge react to the Beacons you have lit, rain, last night's Wailer and the crops you carry; Clara and Vance walk door-to-door to the Greenhouse and Clinic instead of teleporting; afternoon walkers turn to face each other and chat (six pair conversations) when they pass within earshot; every completed notice-board errand leaves a visible lamp in the world (gate lantern, three streetlamps, Diner doorway lamp, Watchtower lantern); and the Morning Market, Diner Lunch Rush and Evening Rush give each day a rhythm with toasts and temporary warm daylit halos at the west gate / Diner doorway |
| Field Guide | Harvest Hollow · Field Guide — The Hollow's Monsters in-game (`Q-191`): the web guide is now a searchable-in-a-tap codex card opened with `L` or Pause → Field Guide — Overview stats/glance/mine roster/sword hit table/light cheat-sheet plus five monster tabs with monster-sheet portraits, spawn notes, capabilities, kill tips, drops and per-tier hit counts; also linked from the web page |
| M13 Signature Nights | A signature set piece every few nights (`Q-192`): **Night 1** the watcher whispers and flinches before vanishing with the dawn; **Night 2** the first distant Wailer cry rings out and torches gutter; **Storm Nights** (every 6th night from Night 4: 4, 10, 16…) bring wind-lashed rain, lightning/thunder and sputtering streetlamps; **Fog-Wall Nights** (every M10 Fog Night) thicken the fog 22% further, swallow Overworld landmarks and make Crawlers ignore crops/torches to chase the lantern; **deeper-mine pressure rooms** — F7 collapsing bridge, F8 pitch-dark chamber, F13 relic room (75g + 2 Shadow Dust once cleared) and F14 light-reactive guardian (1.5× damage in light, 0.5× in shadow) |
| M20 The Valley's Week | Weekly-cadence pillar (`Q-198`): the week runs on the calendar's own Sunday rule (days 7/14/21/28). **Sunday Harvest Table** — a trestle table stands on the town green beside the Diner from dawn to dawn; share a held stack of produce (crops and forage) and the valley pays **half again** its counter worth on the spot (no menu, no vote, no roll; seeds/tools/dishes refused; closed after the 5:30 bell), while Clara, Marge, Gideon and Vance gather at four seats around it from 09:00 to 15:00. The facing prompt reads `[E] Share at the Harvest Table` and the touch smart primary reads **SHARE**. **Hollow Tide** (Sunday nights after onboarding, while Beacon #3 is unlit) layers over whatever signature night the calendar gives — a Storm or Fog-Wall Sunday keeps its name and appends the tide: one **Hollowed** rises at the treeline 10–14 tiles out (held only by hard/absolute light), a wave of 2 crop-hunting Blight-Crawlers (3 on Echo Cycle 1, 4 from Cycle 2; its own pool, never counted by the raid cap or Fog-Wave pools) crawls for the field, the night fog thickens 1.18×, the Dusk Forecast carries the tide all day (a calm Sunday escalates to the warning tone), the Morning Report tags the night ` · Hollow Tide`, and a Sunday wake toast names the Harvest Table. Save stays v8 (no new keys); new `harvestTable` prop art. |
| M19 Dusk Gamble & Paranoia Tells | Risk-crop + paranoia pillar (`Q-197`): **Duskbell** seeds (Clara, 55g; two watered days) are a night-bloom gamble — pick a mature bud for the safe 70g Duskbell, or leave it one more night: under a stationary light that is shining at the rollover it **blooms** into a 220g **Duskbell Bloom** (torches, wards, crop lights, reflector beams and ember-lines all count), in the dark — or under a Storm Night streetlamp / unlinked-brazier sputter — it withers to a 6g **Hollow Husk** (paired braziers resist); the dawn toast reports bloomed/withered. **Scarecrow Nights** (nights 3, 7, 11…): a scarecrow stands on a field edge — either a real guardian that wards crops within 4.5 tiles from Crawler blight, or a disguised **Scarecrow Mimic** (28 HP, 14 dmg) with no health bar or telegraph until its head turns toward you and its eyes glint red (then it lunges); a disguised **Wisp-Lure**'s flame gutters as its decoy tell; and on **Storm Nights** between 22:30 and 23:15 three knocks come at the farmhouse door — a voice under the rain means a traveller (a Duskbell Bloom + 2 seeds if you answer with E), three even beats with no voice mean a 2-Crawler ambush. Also fixes the unified-Overworld farm loop: Space/E harvests ready crops wherever they grow, the smart primary reads HARVEST, the Overworld shipping bin ships the held item into the overnight sale, and the morning/wake crop counts come from the real field. Save stays v8 (resolved crops add a conditional `gamble` key); new `porchKnock` audio cue; Field Guide gains a paranoia-tells tip |
| M18 Light Network & Lantern Sight | Tactical light-network pillar (`Q-196`): **Ember Braziers** (`J`, 6 Stone + 1 Wood) are permanent small lights that pair with their nearest brazier within 8 tiles to raise a **hard-tier ember-line** — it blocks the Hollowed and **halts Blight-Crawlers** at its edge, and linked pairs resist Storm Night sputter (unlinked ones sputter like streetlamps); **Reflector Posts** (`U`, 4 Stone + 1 Wood) throw a narrow **10-tile `small`-tier beam** along your facing (lighting crops, counting as SAFE, steering raids) and a repeated press rotates them free; both get persistent world-space art (bowls/embers, glowing links, beam wedges, glass posts); **Lantern Sight** (`I` or Pause → Lantern Sight) is a planning overlay that paints night tile coverage (dark pockets red, lit tiers coloured), exact light radii, ember/beam lines and red inward **raid approach lanes** for unlit compass sectors at the 10/15/20-tile spawn rings; save stays v8 (reflector rows add conditional `facing`) |
| M17 First 60 Seconds & The One-More-Night Loop | The post-roadmap conversion + share + "one more day" polish pillar (`Q-195`): **live animated dusk Homestead title** with real **PLAY / CONTINUE / NEW GAME+** buttons and a slimmer legend; a **playable hold-to-play cold open** (road → watcher → lantern sweep → porch lamp → title drop) replaces the slideshow as the fresh-run entry (the storybook stays on Pause → Replay intro, with its Fromville leak fixed); Photo Mode's **Save PNG now exports the baked cream postcard** (frame, snapshot, title, caption, site + seed footer); a **Dusk Forecast** line under the HUD objective (tonight's night from the signature-night rules, also the 5:30 eve-bell / nightfall toast); a **Morning Report** dawn card grading the night (crops blighted/lost, torches snuffed, night things turned back, close calls, goods shipped, notes) with an **auto-captured 4-panel Night Strip** (18:00 / 22:00 / 00:30 / dawn) and a one-click **Save Night Strip** PNG |
| M16 The Valley Remembers | New Game+ / echo cycles (`Q-194`): a won run can begin again from the credits ("Begin Again"), the title (`N`) or the pause menu, and the valley remembers — **Beacon #1 starts already lit** (crown, topology and static light), **2 midnight Wailers** rise on Echo Cycle 1 and 3 from Cycle 2 on, **Marge remembers your name** on her first conversation (`remembers` dialogue pool), and **fog nights hit harder** (odd nights 3, 5, 7… instead of every third night, +1/+2 Homestead wave Crawlers, fog walls +15%/+30% thicker). Everything derives from one optional `progression.cycle` integer (schema stays v8, ordinary saves unchanged); KeyR stays the plain fresh run |
| M15 Atmosphere & Showcase | Polish that makes it sing (`Q-193`): layered procedural ambience (wind/fog bed, Diner hum, Beacon music-box chimes near lit flames, distant curfew/eve bell echoes, stereo-panned Wailer screams, lower dusk variation of the day track); weather/time transitions (rain puddles + ripples, chimney smoke, fireflies at dusk, drifting leaves, warm outer light halos); **Photo Mode** (`K` or Pause → Photo Mode) snapshots the live canvas into a captioned postcard card with Save PNG; six contextual first-time tips; refreshed keyboard/touch title legends; and a pulsing gold halo/chevron over the porch chest while Day-1 beat 2 is live |
| M14 Combat Feel | Tactical combat and tactile controls (`Q-190`): a stamina-priced **dodge-step** with brief i-frames (`Q`, or double-tap the touch joystick), per-tier sword rhythm with distinct arcs/reach (Rusty wide, Steel sweep 1.15 tiles, Warded crescent 1.3 tiles), **hitstop** and screen punch/flash/impact bursts on clean hits, a **lantern-bash** (`Z`) that knocks back and stuns monsters without killing (1 oil), muted-phone readability (Wailer wail-radius ring + orbiting pre-fire arrow, off-screen threat edge chevrons, curfew/eve bell ripple, clearer telegraphs), haptic buzzes for hits/kills/near-misses/hurt, and a 260 ms touch sword swing buffer |
| Stage C | Art pass (all slices): variable-cell sprite layout (`cellW`/`cellH` + per-cell `w`/`h`, `generated` flag); open-air ground baked from seamless sprite tiles with 4-bit path/soil/water autotile edges and animated water ripples (`ground_edges.png`, `water_anim.png`); 32x32 foliage trees + stump sprites; 4-direction farmer and townsfolk walk cycles + 4-frame monster loops (`farmer_walk.png`, `npc_walk.png`, `monster_anim.png`); interior/exterior building tiles + facade windows and 29 furniture/station/landmark prop sprites (`interiors.png`); distinct Moon-Bloom vs wildflower sprites and fence/log/bin sprites; visual-only, with per-tile procedural fallbacks |
| Q-166 | Overworld tool verbs & scenery persistence: the axe fells scenery trees to stumps (wood/sap debris) and the pickaxe breaks scenery rocks (stone/coal debris); the fog-bound Crash Site Fallen Tree and closed firebreak refuse the axe until Beacon #3; chopped/damaged scenery persists in save format v8 (`locations.Overworld.scenery`, explicit v5→v6→v7→v8 migrations) |
| M9 | The Hollow Wakes: Vance's diegetic road map & discovery (Tab / touch MAP) + signposts; a gameplay verb for each of the seven new interiors (Greenhouse beds, Old Mill recipes, Colony House hearth, Clinic cot, Church ledger, cabin cache & outpost bunk); Wick-Reed & Ember-Beet crops; lit-field growth bonus; Days 2–5 beacon leads; threat telegraphs, low-stamina warning, mine tiers & pacing invariants; townsfolk stops, commute walks and the 17:30 eve bell; save format v7 (`state.stations`) with a v6→v7 migration |

Each milestone is gated by an independent review pass (plan review, then diff review) before
it is committed.

## Deployment

The live build is a [Render](https://render.com/) static site (config in
[`render.yaml`](render.yaml)); Render redeploys on every push to `main`. A GitHub Pages mirror
is also published from the same tree. Continuous integration runs the full suite plus the
architecture audit on every push (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## License

[MIT](LICENSE). Harvest Hollow is an original game: its world, characters, writing, pixel art,
generated sprite sheets and procedural audio are made for this project.
