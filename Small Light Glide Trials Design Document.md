# Small Light: Glide Trials Design Document

Dec 20, 2026 · @Rand

Glide Trials is a timed flight game set in a vertical, living cyberpunk city. The player chains glowing rings in any order to keep a draining time bar alive, and exploration is what makes a run great.

## Pillars

Glide Trials takes the glider, grapple and wall-run from Small Light and drops them into a dense, vertical cyberpunk city. The player flies through glowing rings against a draining clock, and the best runs come from finding routes nobody pointed out.

1. **Exploration first (MUST).** There is no fixed route and no required order. Every ring is optional. Rare rings, hidden routes and landmarks reward players who look around, and the course is the city itself.
2. **Flow over precision (MUST).** Staying fast and linked together is the reward. A missed ring costs a little time, never the run.
3. **A living city (MUST).** Trains, elevators, traffic, crowds and neon keep moving whether or not the player is near them.
4. **Readable chaos (MUST).** The city is loud with neon, but rings and the path ahead read at a glance. Ring color is reserved (see Rings).
5. **Depth in both directions (MUST).** Altitude is speed: diving from a spire converts height into momentum, as in the main game. The city has no visible ground and no ceiling.

**Not in scope:** story, combat, multiplayer, online leaderboards, drivable vehicles, dialogue, shops.

**Relation to the main game.** Same engine and same movement code. It lives on the `glide-trials` branch with its own tuning profile layered over `src/tuning.ts`, so trials can change glider values without touching the story game. The main design document’s no-HUD and no-text rules do not apply here: this mode has a HUD, a timer and text. Where this document is silent about movement, the main document’s section 4a applies. Working names: the mode is *Glide Trials* and the city is *Lantern City*.

## A run

A run lasts as long as the player keeps the time bar from emptying. Every number below is a starting value for `tuning.trials`, to be tuned by feel.

1. The player spawns on the **Launch Ledge**, a platform near the top of the city’s tallest spire, with the bar full and the clock stopped.
2. The clock starts when the player steps off the ledge or fires the grapple, not before. The first dive is the run’s opening burst of speed.
3. The bar drains continuously. Flying through a ring adds time to the bar and gives a speed boost (see the table).
4. Rings may be taken in **any order**. There is no sequence, no checkpoint and no required route.
5. Collecting rings in quick succession builds a **chain**, which scales both the time gained and the boost.
6. When the bar reaches zero the run ends (“signal lost”): the glider’s lights fade, controls stay live for 3 s, then the results screen appears. There is no death.

| Parameter | Starting value | Notes |
| --- | --- | --- |
| Starting time | 30 s | Bar full at the start. |
| Bar cap | 60 s | Time gained above the cap is lost. |
| Base drain | 1 s per second | Rises 0.4% per ring collected, up to 1.6 times. |
| Chain window | 5 s | The next ring must be taken within 5 s of the last to continue. |
| Chain time multiplier | 1 + 0.05 per chain step, max 1.5 | Applies to time gained. |
| Chain boost multiplier | same as time | Applies to speed gained. |
| Chain break | resets to 0 | No other penalty. |
| Boost direction | current velocity | Below 14 m/s, the glider’s facing instead. |
| Speed cap after boost | 95 m/s | The glide top speed. |
| Recover (hold R for 3 s) | costs 5 s of the bar | Returns the player to the last safe ground. |
| Restart | hold Backspace (gamepad Back) for 1 s | Works at any time. |
| Falling far below the city | no penalty beyond lost time | A deep draft lifts the player back, as in the main game. |

**Score.** Each ring scores points (see Rings) multiplied by 1 + 0.1 per chain step, up to 3 times. A run’s score is the sum. The results screen also shows rings taken, longest chain, time survived and distance flown.

**Pause.** Esc pauses the clock and the world. Wander mode (see Exploration) has no clock at all.

## Rings

Rings are the only collectible. Each is a flat hoop the player flies through. Counts below are for the first city of about 6 km radius.

| Type | Look | Radius | Time gained | Boost | Points | Count |
| --- | --- | --- | --- | --- | --- | --- |
| Standard | Single hoop with four notches | 14 m | +4 s | +10 m/s | 100 | 220 |
| Tight | Smaller double hoop | 7 m | +7 s | +14 m/s | 250 | 40 |
| Moving | Hoop with a trailing light streak, riding a train, elevator or drone | 12 m | +6 s | +10 m/s | 150 | 24 |
| Rare | Hoop with a white outer halo, seen only within 200 m | 10 m | +12 s | +10 m/s | 500 | 12 |
| Discovery | Huge hoop framing a landmark | 18 m | +10 s | +6 m/s | 300 | 16 |

**Reserved color (MUST).** Rings glow acid lime (starting value `#c8ff3c`) with heavy bloom. No sign, vehicle, window or light anywhere in the city may use hues from 70 to 110 degrees. This is the single rule that keeps rings readable in a neon city. Types are told apart by shape and sound, never by color alone.

**Visibility.** Standard, tight and moving rings show as a bright pinprick out to 1500 m and a full hoop within 400 m. Rare rings have no distant marker. Discovery rings also stand beside a tall lime light shaft visible through fog from 3 km.

**Detection (MUST).** Each physics step, test the segment from the player’s last position to the new one against the ring’s disc. A hit is a crossing within the ring’s radius plus the capsule radius, in either direction. This must work at 95 m/s without tunneling. Moving rings test in the ring’s own frame.

**One use per run.** A collected ring bursts and fades, and does not return until the next run. The layout is fixed, so players learn the city.

**Placement rules (MUST).**

- Every ring has a clear approach: a cone 40 m long and three ring radii wide with no geometry inside it. Tight rings get a 60 m cone.
- From any standard ring, at least two other rings or a beacon are in line of sight within 300 m, except in the Crown tier, where gaps may reach 600 m.
- Average gap between standard rings is 120 to 160 m. Following standard rings at 35 m/s or faster must break even on time (see A run).
- Rings come in shapes, not only singles: **lines** of 3 to 8 along a street or canyon, **loops** around a tower, **drops** spiraling down a shaft, **threads** through buildings and tunnels, and **solos** for rare rings.
- The first five rings form a gentle dive line from the Launch Ledge.
- Layout is hand-authored in data plus generator-placed filler, with the same rules enforced by a test for three seeds.

**Sound.** Each ring has a chime. Pitch climbs a pentatonic scale with each chain step. Type sets the timbre: soft bell, glassy ping for tight, a whoosh for moving, and a deep resonant chord for rare.

## The city

Lantern City is one continuous vertical city with no visible ground and no ceiling: towers rise out of glowing fog below and vanish into haze above. It replaces the test environment on the `glide-trials` branch and reuses the streamed cell system and density rules from `environment-v1`.

**Scale.** The playable core is about 6 km in radius and about 5 km tall. Beyond 6 km the city thins into fog, rings stop appearing, and a steady crosswind pushes the player back inward. There is no wall. Heights below are relative to the Boulevard level at 0 m.

| Tier | Altitude (m) | Role | Palette (starting values) | Pace |
| --- | --- | --- | --- | --- |
| Crown | +1800 to +3400 | Corporate spires, sky-bridges, aircraft beacons, the Launch Ledge at the top of the tallest spire | Ice white, pale blue, magenta beacons | Long glides, few obstacles |
| Skyline | +600 to +1800 | Dense towers, billboards, maglev rails, bridges. The main routing zone. | Magenta, cyan, violet | Fast and dense |
| Boulevards | -400 to +600 | Air-traffic lanes, elevators, plazas, balconies, crowds, big signs | Hot pink, amber, cyan | Busy and varied |
| Underhive | -1600 to -400 | Steam, pipes, markets, tunnels, tight rings, dense crowds | Sodium orange, deep red, teal steam | Tight and slow |
| The Deep | below -1600 | Dark machine layers, glowing vents, heat updrafts. A deep draft at -4000 lifts the player back. | Furnace orange, dim violet | Sparse and dramatic |

No tier may use the reserved ring hue (see Rings).

**Structure rules.**

- Towers are parametric: a footprint, setbacks, a crown, and a style (slab, spire, stepped, cylinder, lattice). Their lower parts continue into fog and are never cut off by a floor.
- Streets are vertical canyons 40 to 160 m wide, so a glider can thread them. A few are narrower, and those hold tight rings.
- Bridges, rails, cables and pipes link towers at all heights. Every ring-dense area has several ways through it.
- Reuse the environment density rule: at cruise speed, something within 30 m should pass the glider every 1 to 2 seconds in most of the flight volume, with deliberate open breaks.
- Each tier has its own signature shape so the player always knows roughly where they are: pale spires above, sign-covered slabs in the middle, pipework and arches below.

**Landmarks.** At least 8 are hand-built for T2, rising to 16, and each holds a Discovery ring:

- **The Spindle:** the tallest spire, holding the Launch Ledge.
- **The Halo:** a huge neon ring structure the player can fly through.
- **Central Station:** a multi-level rail hub with trains entering and leaving.
- **The Sign Forest:** hundreds of blade signs packed in one canyon.
- **Skybridge Mile:** a kilometer-long bridge with traffic under it.
- **The Glass Garden:** a lit atrium reachable only through a window gap.
- **Market Canyon:** a crowded street-level market in the Underhive.
- **The Furnace:** a vast glowing machine hall in the Deep, with strong updrafts.

## The living city

Everything below moves on its own, in every tier, whether or not the player is near it. All of it is cheap, instanced and mostly non-colliding. It is dressing the player flies through and sometimes uses, not an obstacle course the player can lose to.

| System | What it does | What the player can do with it | Budget (starting values) |
| --- | --- | --- | --- |
| Traffic | Aerial lanes follow splines at set altitudes, in both directions. Vehicle types: pods, buses, long cargo haulers, small drones. Headlights and tail lights. Speeds 15 to 40 m/s. | Grapple onto a vehicle for a tow and slingshot. Near misses at 10 m or less play a whoosh and a speed streak. Vehicles do not collide with the player in v1. | 12 lanes in the Boulevard tier, at most 1500 vehicles drawn, far traffic shown as light streaks beyond 600 m |
| Trains | Maglev loops reuse the environment’s rail system, with stations and lit cars full of silhouettes. | Moving rings ride them. Grapple onto cars. SHOULD: stand on car roofs. | 6 loops, 4 trains each |
| Elevators | Glass shafts on towers. 2 to 4 cabs per shaft at 8 to 14 m/s, stopping at floors for 3 s. Cabs are lit and carry silhouettes. | Moving rings ride cabs. Grapple onto cabs. SHOULD: ride a cab on foot. Each open-top shaft gives a +12 m/s updraft for 120 m above it. | 60 shafts in the core |
| People | Crowds on balconies, plazas, bridges, rooftops and markets, plus animated silhouettes in lit windows. | Pure atmosphere. COULD: heads turn toward the glider within 40 m. | At most 4000 instanced figures drawn. Full model within 80 m, flat sprites to 250 m, none beyond. |
| Signs | Blade signs, billboards, animated hologram ads, neon outlines, wall screens, arches and flags. Flicker, scroll and breathe. | Landmarks for navigation. A few can be grappled. | At most 600 emissive sign quads drawn, with additive glow quads as light spill |
| Ambient | Steam vents, searchlights, ad blimps, rain streaks near the camera, drifting sparks. | Steam vents can add small updrafts. | Particle budgets in `tuning.trials` |

**Rules.**

- **Signs use no real words or brands.** They carry an invented glyph script, numerals and pictograms. This keeps the world strange and avoids using anyone’s trademarks.
- **Moving things never kill or trap.** Anything that could push the player is out of scope for v1.
- **Everything is data-driven.** Lanes, loops, shafts, crowd zones and sign clusters are defined in district data with density parameters, and fill in procedurally between hand-placed set pieces.
- **Everything is seeded,** so a given seed gives the same city, and `?seed=` changes procedural dressing only (as in the main game).
- **Level of detail is mandatory.** Near things are detailed, mid things are simplified, and far things are light streaks or flat sprites.

## Look and sound

The look is a rain-lit, neon-soaked megacity: dark, dense and saturated, in the spirit of classic cyberpunk films, but with its own shapes and signs. Do not copy any specific film’s designs, logos or characters.

**Palette (starting values, in `tuning.trials.palette`).**

| Role | Color | Use |
| --- | --- | --- |
| Base dark | `#0a0614` | Fog base, tower bodies, the Deep |
| Magenta | `#ff2bd6` | Main neon, signs, Skyline |
| Cyan | `#19e6ff` | Secondary neon, glass, rails |
| Violet | `#8a4bff` | Haze, distant towers |
| Amber | `#ffb02e` | Windows, markets, Boulevards |
| Hot pink | `#ff4f8b` | Accents and warnings |
| Steam teal | `#2ee6c8` | Underhive steam |
| Ring lime | `#c8ff3c` | **Rings only. Hues 70 to 110 degrees are banned everywhere else.** |

**Lighting and rendering tricks (MUST use the cheap ones).**

- Emissive-first: signs, windows and strips are bright emissive materials with strong bloom. Use at most a handful of real lights.
- **Light spill:** additive glow quads and cones around signs and windows fake light falling on nearby walls.
- **Tinted fog:** fog color follows altitude and tier, brighter and more saturated near big signs and rails.
- **Wet look:** glass and metal use a small prebaked environment map of the city. Vertical glow streaks under signs fake reflections. No screen-space reflections.
- **Weather:** light rain streaks near the camera in the Boulevards and Underhive, steam in the Underhive, clear haze above.
- **Searchlights and ad blimps:** additive cone meshes sweeping the sky, for scale and landmarks.
- **Post-processing:** bloom, subtle chromatic aberration that grows with speed, vignette, light grain. Reduce motion turns off aberration, speed streaks and field-of-view changes.
- **Flashing:** nothing in the city flashes more than 3 times a second. Sign flicker is slow and low-contrast.

**Sound (all synthesized, spatial).**

- **City bed per tier:** a low hum everywhere, distant traffic whooshes, crowd murmur near crowds, steam hiss in the Underhive, train rumble near rails. The Crown and the Deep are quieter.
- **Doppler:** passing vehicles shift pitch as they pass the glider.
- **Wind:** the main game’s airspeed wind carries over.
- **Music:** an original, synthesized layered track (pulse bass, arpeggio, pads). Layers fade in with chain length and fade out when the chain breaks.
- **Low-time warning:** under 8 s on the bar, a filter closes on the music and a soft pulse rises. This must never be harsh.
- **Ring chimes** as described under Rings.

The main game’s silence-and-swell audio rule does not apply to Glide Trials.

## Exploration

Exploration is the most important system in Glide Trials. The city is the course, and the game should reward curiosity at least as much as precision.

**Time economy favors detours (MUST).** Breaking even on standard rings leaves a little slack, and the big rewards sit off the obvious line. A 300 m detour at 35 m/s costs about 9 s and a rare ring pays +12 s, so exploring is profitable, not a gamble. Tune values so this stays true.

**Wander mode (MUST).** A mode with no clock and no drain, started from the title screen. Rings still chime and burst when collected, and count as found, but give no time. The player starts at the Launch Ledge and can fly anywhere. Wander is how players learn the city before they try to beat it.

**Found rings (MUST).** Every ring has a permanent ID. The first time a ring is collected, in any mode, it is marked found and saved. Progress is tracked per tier and per landmark.

**Rare rings and landmarks (MUST).**

- 12 rare rings are hidden in unusual places: inside atriums, under bridges, behind sign clusters, in service tunnels, on top of elevator shafts. They have no distant marker.
- A rare ring gives a faint lime shimmer and a low spatial hum within 120 m, so careful players can sense one.
- Signs in the city carry a ring pictogram near rare ring locations. Players who learn the glyph learn to read the city.
- 16 landmarks each hold a Discovery ring and a tall lime light shaft that guides players from far away.

**Atlas (SHOULD).** A screen reachable from the pause menu and the results screen. It shows the city as a vertical cross-section silhouette, with progress bars for found rings per tier and the landmarks found so far. It also draws the last run’s path as a line colored by speed. It is not available during flight, so the city is never replaced by a map.

**Cosmetic unlocks (COULD).** Finding 25, 50, 75 and 100 percent of the rings in a tier unlocks a sail patch for the glider, in keeping with the main game’s patched sail. Cosmetic only, with no gameplay effect.

**Tier crossing bonus (COULD).** The first time in a run that the player enters a new tier, the bar gains +3 s, which rewards vertical exploration.

**Learning across runs.** The layout is fixed and seeded, so players build their own routes. Each run should end with the player thinking of a route they want to try next.

## HUD and results

The HUD is small and stays out of the way of a busy neon city. It has no minimap and no waypoint arrows, so exploration is never replaced by following a marker.

**Time bar (MUST).** A thin horizontal bar at the top center, about 480 px wide at 1080p, on a dark translucent backing. Tick marks every 10 s.

- Fill is cyan above 20 s, amber from 20 to 10 s, and hot pink below 10 s. The bar’s thickness also pulses below 8 s, so the warning never relies on color alone.
- When time is gained, the new segment fills over 0.3 s with a brief lime flash and a floating “+N s” label. Lime is allowed in the HUD only to echo rings.
- The bar can never be hidden during a trial run.

**Chain display (MUST).** Under the bar: the chain count with its multiplier. A thin arc around the count empties over the 5 s chain window, so the player can see when it is about to break.

**Other HUD (SHOULD).** A small score at the top right and a ring counter at the bottom left. COULD: an optional speed readout. The H key hides the whole HUD, for screenshots.

**Title screen (MUST).** Four choices: Trial, Wander, Atlas and Settings.

**Results screen (MUST).** Appears 3 s after the bar empties.

- Score, rings by type, longest chain, time survived, distance flown, tiers visited.
- New rings found this run, and any new personal bests highlighted.
- Buttons: Run again (R), Atlas, Wander, Menu.
- Starting a new run takes under 2 seconds from the results screen.

**Accessibility.** Reduce motion removes aberration, speed streaks and field-of-view changes. HUD size has a scale setting. Nothing in the HUD flashes more than 3 times a second. Rings differ by shape and sound, not color alone.

## Technical spec

Glide Trials builds on the existing project: Vite, TypeScript and Three.js, the fixed 120 Hz simulation, the movement modules, the streamed cell system and the debug panel. It lives on the `glide-trials` branch.

**Modules to add.**

- `trials`: run state, clock, rings, chain, boost, score, results.
- `city`: tiers, towers, landmarks, and the cell kit for Lantern City.
- `living`: traffic lanes, rail loops, elevators, crowds and signs.
- `hud`: the DOM overlay (bar, chain, score, title, results). HUD is HTML, not WebGL, so it costs no draw calls.
- `atlas`: the cross-section map and run path.
- `save`: versioned local storage, in try/catch, tolerant of empty or unavailable storage.

**Tuning profile layer (MUST).** `tuning.trials` overrides values from `src/tuning.ts` for this mode only. The story game’s defaults are never edited by this branch.

**Data.** District-style data files under `src/data/city/`: tiers, landmarks, rings (ID, type, position, normal, radius, anchor), traffic lanes, rail loops, elevator shafts, crowd zones and sign clusters. Ring IDs are stable forever, because found-ring saves depend on them.

**Ring detection.** Segment-versus-disc test per physics step, in the ring’s own frame for moving rings. Collection fires once per ring per run.

**New movement requirement (SHOULD).** Moving-platform carry: a player standing on an elevator cab or train roof moves with it. The main game deferred this, so it is new work and must not destabilize existing movement. If it proves risky, ship without it and keep cabs and cars as grapple targets only.

**Performance budgets (MUST).** 60 fps on the MacBook Air at medium quality, with a floor of 30 fps on low. Under 800 draw calls through instancing and level of detail. At most 1500 vehicles, 4000 people and 600 sign quads drawn at once. Report frame times for each tier.

**Save data.** Personal bests (score, time, chain), found ring IDs, settings and unlocked patches. Key `smalllight.trials.v1`.

**Tests (MUST).**

- Ring detection catches a crossing at 95 m/s from either side.
- Placement clearance and the line-of-sight rule pass for three seeds.
- An economy simulation: a bot following a ring line at 35 m/s breaks even or better, and a bot flying at 20 m/s loses time.
- No palette color or sign material falls inside the reserved lime hue band.
- Save round-trip and a corrupt save both load without crashing.

**Debug panel additions.** Teleport to each tier and landmark, set the time bar, give a chain, toggle the HUD, show ring IDs, and show the ring approach cones.

## Build plan

Build on the `glide-trials` branch, one milestone per builder session, with a separate reviewer session checking each against the acceptance criteria before the next begins. Tag each milestone when it passes. The game must be playable after every milestone.

| Milestone | Scope | Acceptance criteria |
| --- | --- | --- |
| **T1 Rings and clock** | Tuning profile layer. Ring data, detection, the time bar, chain, boost, score, run end, results, quick restart. Use the existing test environment, with rings on the existing flight lines and in open space. | Collecting rings in any order works. Each ring adds the exact time in the Rings table, scaled by chain. Boost applies and never exceeds 95 m/s. A run with no rings ends in about 30 s. Restart from the results screen takes under 2 s. Detection passes at 95 m/s in both directions. |
| **T2 Lantern City** | Replace the environment with the city: tiers, towers, canyons, bridges, static signs, tinted fog, palette, the Launch Ledge, and ring placement across the city with all placement rules. | The player can fly from the Crown to the Deep and see no floor or ceiling. Density rule holds in the Skyline and Boulevards. First five rings form a dive line from the ledge. Clearance and line-of-sight tests pass for three seeds. No palette or sign material uses the reserved hue band. 60 fps at medium. |
| **T3 Living city** | Traffic lanes, rail loops, elevators, people, animated signs, ambient effects. Moving rings and grapple targets. Elevator updrafts. | All budgets in the technical spec hold. Moving rings are collectible at speed. Grapple works on vehicles, cars and cabs. The city visibly moves from the first second of a run. 60 fps at medium. |
| **T4 Exploration layer** | Rare rings, 8 landmarks with Discovery rings, found-ring tracking, Wander mode, the Atlas, title screen, saved bests. | Found rings persist across reloads. Wander mode gives no time and has no clock. Rare rings have no distant marker but give a shimmer and hum within 120 m. The Atlas shows found rings per tier. A detour to a rare ring is net positive on time in the economy test. |
| **T5 Polish** | City audio and music layers, ring chimes, low-time warning, HUD polish, accessibility options, a performance pass, tuning pass. COULDs: sail patches, tier crossing bonus, 16 landmarks. | All MUST items in this document pass. Audio never clips and the warning is never harsh. Reduce motion works. 60 fps at medium and 30 fps at low on the MacBook Air. |

**Your own checks.** After each milestone, the questions only a human can answer: Does flying through a chain of rings feel good? Can I read the city at speed? Do I want one more run? Am I tempted to go somewhere I haven’t been?

## Open decisions

The build agent should proceed on these defaults and keep each one configurable. Where this document is silent, choose the option that best serves the pillars and log the choice in `DECISIONS.md`.

| Decision | Default | Alternative to try later |
| --- | --- | --- |
| What happens at zero time | The run ends after a 3 s fade | A short grace period, or a free-flight mode that continues without scoring |
| Movement tools in trials | All allowed: glide, grapple, wall run, climb | Glide-only courses |
| Traffic collisions | None in v1, with near-miss feedback only | A bump that costs speed |
| Standing on moving platforms | SHOULD, with a fallback of grapple targets only | MUST, if players expect it |
| Ring layout | Fixed and learnable | A seeded daily layout |
| City size | 6 km radius, 5 km tall | Smaller if frame rate demands it |
| Persistent rewards | Cosmetic sail patches only (COULD) | Unlockable routes or shortcuts |
| Sign language | Invented glyphs, numerals and pictograms | Mixed readable text, never real brands |
| Music | Original and synthesized | Authored tracks |
| Packaging | A mode on the `glide-trials` branch | Its own repository, if it grows into a separate game |
| Names | Glide Trials and Lantern City are working names | To be chosen later |
