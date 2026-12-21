# Decisions

Choices made where the design document (`Small Light — Game Design Document.md`, "the GDD") is silent, ambiguous or contradictory (GDD 0). Newest at the bottom of each section. Every number below lives in `src/tuning.ts` once it is implemented.

## Design rulings (agreed before M0)

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D1 | Landing vs. glide minimum | The 12 m/s soft-landing threshold applies to speed along the ground's surface normal only. Gentle glide touchdowns furl and walk on; steep or fast ones skid-roll. | Glide minimum is 14 m/s, so a total-speed threshold would make every landing a skid. |
| D2 | Speed caps | Unfurling above 60 m/s (free fall caps at 70) bleeds speed down to 60 over about 1 s with a sail-snap effect. | Glide and grapple caps are 60; free fall is 70. |
| D3 | Whale tow | Whales have their own tow limit (about 45 s; shake-off at 30–45 s). While towed, the 14 m/s glide minimum is not enforced. | The 20 s grapple cap made the 30 s shake impossible and whale tows short; whales are slower than the glide minimum. |
| D4 | Whales in v1 | No whales inside the Dormant Hall (600 m across). Whales appear in the Foundry's large volume, and possibly one far off in the Well, seen from the Hall. | Whales are 300–800 m long. |
| D5 | Input glyphs | The single first-use glyph may show its key caption (e.g. "E", "Space"). This is the only exception to the no-letters rule; everything else is shape only. | A key-shaped icon without its caption doesn't teach the key. |
| D6 | Quality UI | Preset is chosen automatically at startup, can be forced with `?quality=low\|medium\|high`, and gets one "Quality" row in the pause menu. | GDD 13 requires presets; GDD 12 lists no control for them. |
| D7 | Grapple range (superseded by D40) | 120 m is the range to attach; the rope snaps beyond 200 m. | "Max 20 s or 200 m range" was ambiguous. |
| D8 | Grapple from the ground | Allowed from any state; being pulled off the ground unfurls automatically. | Unspecified. |
| D9 | Trains and "unassisted speed" (superseded by D39) | Trains run at 25–45 m/s. "Unassisted speed" in M1 acceptance means the cruise speed (18 m/s, 24 m/s since D33). | Neither was defined. |
| D10 | Last safe ground | Only static ground counts; never trains, platforms or creatures. | Respawning on a moving object could drop the player into the void. |
| D11 | Seed scope | `?seed=` changes procedural detail and decoration only. Layout, nodes, trails and collision stay fixed. Saves are keyed by seed. | A seed that moved layout would break hand-placed content and saves. |
| D12 | District state | A district's dormant / stirring / awake state is the fraction of its nodes activated. The debug "set wake per district" sets that. | Mapping from nodes to district state was unspecified. |
| D13 | Echo speed | Echo delay = distance / 300 m/s, separate from the 80 m/s wave. | Rate was unspecified. |
| D14 | Wake flags with instancing (merged geometry: D60) | The awake flag is stored per instance (instanced attribute), not per mesh. | Most repeated geometry is instanced. |
| D15 | Trail maturity | A fixed total trail length is set now. Maturity `m` is distance along that whole-game trail, so v1 marks span about m = 0–0.3. | The full trail doesn't exist yet. |
| D16 | The adult's object | Chosen and placed in the Dark Hull during M3. | It must be seen early. |
| D17 | Global layout | A rough top-level layout of the Well (district positions, elevations, `catchAltitude`) is written before M1's chamber is placed and kept in `src/data/`. | Landmarks need world positions; none are given. |
| D18 | Hall exits | Two of the Hall's three lit exits are visible but unreachable in v1 (sealed, or ending at drops). | Only the Foundry is built in v1. |
| D19 | Dark Hull length | Shorter in distance than 10–15 min at 3 m/s implies; paced with pauses, chalk and small set pieces. | 2.7 km of corridor fights the "compression" intent. |
| D20 | Small unstated rules | Fixed physics step 120 Hz with substeps (no tunnelling at 60 m/s). Without WebGL 2, show one plain message. Saves are versioned. Pause-menu "Restart" clears the save for the current seed after a confirm. "Near an edge" for vista drift = a ground drop of 20 m or more within 6 m. Reduce motion also shortens the final pull-back to a slow fade. | Unspecified. |

## Movement rulings (M1)

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D21 | Grapple cone (superseded by D40) | The 12° cone is a half-angle around the camera's forward direction, and the target needs a clear line of sight. | "A cone of 12°" could mean either; the half-angle is more forgiving with no reticle. |
| D22 | Who updrafts lift | Updrafts lift the glider only. Falling (sail stowed) and towed movement ignore them. | Teaches "open the sail to ride the column". |
| D23 | Train collision | Train cars and the rail beam don't collide; the player passes through them. Pylons do collide. | Riding on moving platforms is M4 work; tow is what M1 needs. |
| D24 | Glide model | Trim is the angle where drag balances gravity at cruise speed, so trim holds 18 m/s and sinks 1.2 m/s exactly. The 70% pull-up efficiency applies while climbing. Pitch limits: dive −70°, climb +45°. Mouse X turns directly with auto-roll; mouse Y sets a held pitch offset; A/D bank for a coordinated turn. | GDD gives the targets, not the model. |
| D25 | No-stall details (superseded by D41) | Below 14 m/s the nose drops at least 18° below trim and stays down until speed is above 18 m/s. The test requires speed to recover within 3 s, even with full pull-up held. | A gentle drop alone let speed hover just under 14 m/s for seconds. |
| D26 | Tow details (superseded by D40) | The rope reels in to a 30 m trailing length; the sail carries the player's weight while towed; A/D swing sideways, W/S drop and rise. Hitting the 20 s limit counts as a release (bonus applies); a snapped rope gives no bonus. | GDD gives velocity matching and the release bonus only. |
| D27 | Last safe ground | The safe point is where the player stood 2 s back along an unbroken stretch of ground contact, not the current spot. It is saved when it moves more than 1 m (at most every 2 s); Continue resumes there. | Using the current spot put the player right back at the edge they walked off. |
| D28 | Stumbled | A timed overlay on the current state (controls ignored for 1.5 s, with knockback, speed loss and flutter) rather than a separate physics state. Triggered from the debug panel until creatures exist (M5). | Keeps one physics model per state; GDD lists it as a state for gameplay purposes. |
| D29 | Cameras | Chase camera: 9 m behind the velocity, 3.5 m up, no roll. While falling the orbit camera stays under mouse control and backs off up to 3 m at terminal speed. | GDD gives distances only; roll was left out for comfort. |
| D30 | Wanderer readability | The wanderer's colors carry a 35% warm emissive term instead of an extra light. | From behind in flight the figure was a black shape; GDD 9 allows few real lights. |
| D31 | Where layout numbers live | District layout (positions, sizes, updraft strengths) lives in district data files; `tuning.ts` holds every number used by code. | GDD 13: districts are data. |
| D32 | Bad positions | The floating origin ignores a non-finite focus, and a non-finite player position triggers the soft catch at once. | A NaN once poisoned the origin offset in testing. |

## Playtest 1 rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D33 | Faster movement (overrides GDD numbers) | Walk 4.5 m/s (GDD 3), stride 7 (GDD 4.5). Glide cruise 24 m/s with sink 1.6 (keeps the GDD's 15:1 ratio), top speed 75 (GDD 60), pull-up efficiency 0.85 (GDD 0.7), pitch rate 140°/s, terminal fall 80 m/s (GDD 70) so the top glide speed stays below it. The 14 m/s no-stall line is unchanged. | Playtest: "movement is a little slow". |
| D34 | Dive boost | Below 12° of dive the glide model is unchanged; from 12° to 45° gravity's pull along the path ramps to 1.6×, as if the sail tucks. Cruise to 55 m/s now takes 2.6 s instead of 6.7 s. | Playtest: reach top speed sooner. A plain gravity increase would have changed trim and the glide ratio. |
| D35 | Speed and slingshot cues | FOV widens from 70° to 98° between cruise and top speed, plus up to 8° more while climbing hard. Speed streaks show from 32 m/s (off with reduce motion). Procedural wind: band-passed noise whose loudness and pitch follow airspeed, plus a low swell under climbs. The wind is the first audio; it starts on the title click. | Playtest: a clear rush on the way down, a lift on the way up. GDD 11 allows world sound; no UI sounds. |
| D36 | Visibility floor | Dormant spaces stay dim and blue-gray but readable: ambient + hemisphere fill, one cool key light, a fresnel rim on every big form, dark-blue fog (not black), a soft warm light following the wanderer, glowing strips on the cliff lip and chasm edges, and a faint warm glow on the train. All in `tuning.lighting`, live in the debug panel. | Playtest: "far too dark". GDD 9's dark-until-woken mood is kept by holding saturation and emissive glow back for woken things. |
| D37 | Obstacle field | Seeded from district data (`obstacles`): 70 lone pillars, 30 fins, 9 weave clusters with cross-beams, 140 hanging cables lost in fog, and four ringed flight lines: two easy (wide corridors, 26–32 m rings) and two tight (a pillar slalom, a cable curtain; 14–16 m corridors, 10–11 m rings). Nothing is generated inside a line's corridor, within 35 m of an updraft column or within 40 m of the rail; tests ray-check this for three seeds. | Playtest: more to fly around, with easy and tight lines. GDD rings are not collectibles: they only mark lines, nothing counts them. |
| D38 | Tuning panel | Backtick toggles a panel with a control for every value in `tuning.ts` (dev builds or `?debug`) and a button that copies them as a pasteable object literal. Values read at startup (geometry, counts) need a reload to show. | Playtest note 4. Debug only, so the no-text rule holds for players. |

## Grapple, coaster and stall rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D39 | Coaster train | The rail is a closed spline through data points (`rails[].points`) with a 460 m drop at up to 51°, climbs up to 32°, and turns banked up to 60° toward the felt force. Speed follows height like a coaster: v² = 30² + 2g(top − height), capped at 90 m/s, so 30 m/s over crests and 90 at the bottom. Car velocity is the track tangent times speed, climbs and drops included. A lap is about 15 km and 3.3 minutes. "Unassisted speed" (M1) stays the glide cruise speed. | Playtest: a much more dramatic, faster train. |
| D40 | Grapple (flight on the rope superseded by D45) | Every press fires a visible rope. Its tip flies straight through the world at 420 m/s from where it was fired, up to 160 m, and reels back if it hits nothing. It ties onto any static geometry, or onto a train car passing within 4 m of it. Aim goes to whatever is under the view's center; there is no cone and no line-of-sight rule. Cooldown is 0.1 s. On a static anchor the rope is an inextensible pendulum under full gravity: W reels in, S lets out, A/D push across the swing. On a moving target the rope drags the player to the car's velocity in about 0.8 s, follows its direction changes, and reels in to 25 m. Letting go keeps the momentum exactly; from a moving target it adds 55% of the car's current velocity plus 10 m/s upward (the slingshot), capped at 100 m/s. The car's downward velocity is not added, so letting go mid-drop never throws you down. Releasing slower than 12 m/s drops into a fall, where Space unfurls. | Playtest: grapple anything, swing, slingshot. Supersedes the 12° cone (D21), the 120 m range (D7) and the old tow details (D26). The 200 m snap on moving targets stays. Supersedes the GDD's "tow-able targets are moving things". |
| D41 | Real stalls (numbers retuned by D44, nose drop replaced by D50) | No stall protection. Below 14 m/s the sail stalls until airspeed is back above 20 m/s. While stalled, lift drains away (up to 18 m/s of extra sink at 0.7 g), the nose falls whatever the input (−40° neutral, −65° diving, −18° holding back, which is a slow mush), and the wings wobble. Diving recovers within 3 s, a centered stick within 6 s, losing under 150 m. These replace the M1 "no stalls" criterion in the tests. No death: a stall near the ground ends in a landing or skid. | Playtest: an actual stall the player can cause and fly out of. Departs from GDD 4 and the M1 "no stalls" row. |
| D42 | Train attach limit | 40 s (the GDD says 20 s), so a ride can last from the lift hill to the bottom of the drop. | At 20 s the tow usually let go on the climb, before the slingshot. |

## Playtest 2 rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D44 | Momentum, stalls, updrafts | Above cruise speed, glide drag grows only 30% as fast as v² (trim and cruise unchanged), so dive and slingshot speed lasts. Glide cap 95 m/s (bled over 2.5 s), free fall 100, pull-up efficiency 0.95. Stalls are gentler: nose falls to −22° (−45° diving, −10° mushing) at 60°/s, up to 7 m/s of lost lift, 5° wobble, no yaw wander, recovery at 16 m/s. Updrafts 22–28 m/s, 900–1500 m tall, 70–85 m wide. FOV reaches its widest at 75 m/s. | Playtest: stall recovery awkward; store more momentum; keep speed longer; updrafts should give much more height. Further from GDD 4's numbers (D33, D41). |
| D45 | Kite grapple | Flight on the rope is a glide: same mouse and keys, same chase camera, sail open. The rope only stops the wanderer getting farther than its length. On a static anchor going taut turns the flight around the anchor and gives back 85% of the speed the turn costs; a stalled sail hangs as a plain pendulum. On a moving target the rope pulls at up to 45 m/s² (6 m of stretch, then hard), and velocity relative to the target fades at 1.2/s, so steering moves the wanderer around it like a kite. On the rope W/S and mouse Y turn the flight path at 70°/s; with no input it rides up 6°/s. Shift reels in at 18 m/s; the rope never pays out. Supersedes D40's pendulum, W/S reel and velocity matching. | Playtest: the grapple should keep the camera and glider controls and give momentum like flying a kite; Shift shortens the rope. |
| D46 | Wall run and climb | Wall run: falling or gliding within 0.9 m of a wall (normal within 0.3 of horizontal), moving along it at 8 m/s or more with at least half the horizontal speed along it. The sail stows, speed is kept (fades 0.4 m/s²; W runs up to 16; cap 55), gravity is off for 0.6 s then builds to 0.55 g by 3.5 s, when the run ends. Space kicks off (8 m/s out, 7 up, speed along kept); running off the wall or slowing under 6 m/s falls. No new run for 0.35 s. Climb: pressing into a wall that rises past the chest for 0.25 s (on the ground, or falling slower than 14 m/s) grabs it. W/S/A/D move at 2.2 m/s, Space pushes off, climbing past a top edge pulls up onto walkable ground. Low ledges are still jumped. No stamina: climbing is slow, which is the limit. | Playtest: wall running near walls and a slow climb. New states beyond GDD 4's list. |
| D47 | Aim mote, not a crosshair | The rope's aim is shown in the world: a small warm ring and dot lying on the surface under the view's center, only while something is within reach, sized to stay about the same on screen. It draws over the wanderer (who covers the view's center on foot); it is always the first surface along the view ray, so nothing else hides it. Moving targets keep their shimmer. | Playtest asked for a crosshair; GDD 12's no-HUD rule stands, so the aim lives in the world. |
| D48 | Pause menu and controls | Esc (leaving pointer lock) or Start pauses the world and opens the menu: Resume, volume, mouse sensitivity (0.2–3×), invert Y, reduce motion, quality (D6), restart with a confirm, and a controls table (keyboard and gamepad keys, with short notes for wall run, climb and the rope). Clicking the view also resumes. Music volume waits for music. | Playtest: controls on the pause menu. GDD 12 lists "controls display (icons)"; key caps plus short labels, as the pause menu is the one place text is allowed. |
| D49 | Bigger and moving environment | Test chamber additions: a 120 m square spire 1500 m tall with a balcony every 150 m stepping round its faces and a 26 m/s updraft at its corner; two girders spanning wall to wall at 700 m and 850 m; three pendulum weights (30–36 m) on 1000–1150 m cables from the lost ceiling, swinging 24–28°; three barges circling the east updraft at 560 m and two circling the spire at 1150 m. Movers are kinematic, don't collide (as D23), shimmer like the train, and the rope ties onto them. Generated obstacles keep clear of the spire. | Playtest: more environment, larger things, moving things. Riding moving platforms stays M4. |

## Playtest 3 rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D50 | Stall without reorienting | A stall never turns the glider: the nose stays where the player holds it (no forced nose drop, no pitch override, no letting go of held mouse pitch). Below 14 m/s the sail sags: up to 7 m/s of extra sink at 0.35 g, while the drop feeds back 0.3 g of airspeed, and the wings shudder (visual bank only). Recovery at 16 m/s. Holding the nose up keeps it mushing downward (never a free climb); centering the stick recovers within 6 s, diving within 3 s. On the rope a stall still hangs as a pendulum (D45). | Playtest: "remove anti-stall, do something else; the glider reorienting itself feels bad." Supersedes D41/D44's nose angles. The M1 acceptance becomes "never a trap" rather than "recovers while holding full pull-up". |
| D51 | Rope sounds and swing pump | The rope is heard: a falling whoosh when thrown, a thump and fibre creak when it ties on, a soft pluck when let go, and a hum while taut that rises with speed. All synthesized, through the master volume. While taut on a static anchor the swing gains 7 m/s² of speed (up to the 100 m/s release cap), and going taut keeps 95% of the speed the turn costs. | Playtest: the grapple should play a sound and add speed as you swing. World sounds, not UI sounds (GDD 11). |
| D52 | Wall run rush | A run speeds up like a dive: +6 m/s² (+5 more with W), S brakes, cap 65 m/s. Wind, speed streaks and FOV treat a run as 1.7× its speed, so a wall run rushes like a fast dive. | Playtest: the wall run should have the same wind effect and build speed like a dive. |
| D53 | Dense, vertical chamber | The obstacle field adds 34 stepped mesas (1–4 tiers, up to about 650 m), 60 floating islands (120–1000 m up, half with a block on top) and 30 blocks hanging from the fog (bottoms 550–1150 m); pillars 120, fins 55, clusters 14, cables 180. Eight more updrafts (fourteen in all). Two more rail loops (round the spire through its updraft, and over the far floor) and a second train on the coaster: six trains. Flight lines, updraft columns and every track stay clear (tested for three seeds). | Playtest: more updrafts, more trains, way less open space, more vertical topography. |

## GDD 1.1 conflicts (sections 4a, 9, 14)

`Small Light — Game Design Document1.1.md` rewrites sections 4, 4a, 9 and 14 to match the as-built movement. Checked against `master` at `ec77e4b`, it matches D33–D53 everywhere except the rows below. Section 9 matches D36. Section 14's M1 stall criteria match D50 and are tested.

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D54 | Seed scope vs. obstacles | Conflict with D11 and GDD 4a, which say `?seed=` changes detail only and collision stays fixed. The obstacle field (D37, D53) is placed by the seeded RNG, so the seed moves pillars, mesas, islands and blocks you can hit. Ruling: keep it while the chamber is a movement toy; when obstacles meet hand-placed content (chalk, nodes, saves), fix their layout to a constant seed. | The scatter was built as seeded variety for playtesting; D11 protects hand-placed content and saves, which the chamber does not have yet. |
| D55 | Updraft speed range | `tuning.updraft.speed` still reads [8, 14] (the GDD 4 value). Live updrafts take their speed from district data (22–28 m/s, D44), and no code reads the range. GDD 4a's +22 to +28 is right. Ruling: keep [8, 14] as the GDD reference range, as the movement-v1 tuning table records it; the live values are in district data (D31). | The range reads like a live value but is only a reference; the movement-v1 snapshot labels it so. |
| D56 | `movement-v1` tag | GDD 4a says M0 and M1 are tagged `movement-v1`; no such tag exists locally or on GitHub. Ruling: tag the commit the user names as final movement. | The tag is referenced but missing. |
| D57 | Which file is the spec | `CLAUDE.md` and this file still point to `Small Light — Game Design Document.md` (version 1.0); version 1.1 is a separate, untracked file. Ruling: 1.1 is the spec. It should replace 1.0 under the original file name, so the links stay valid. | Two spec files will drift. |

## M2 Wake rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D58 | Nodes in the test chamber | Three beacon nodes on 1.4 × 1.1 m pedestals (solid): on the cliff top about 135 m from the spawn (wake radius 450 m), on the spire's first balcony about 2.6 km out (700 m), and on the far floor beyond the chasm about 5.2 km out (1000 m). Interact works within 2.6 m (horizontal) and 2.5 m (vertical) of a node, only while grounded; holding fills over 1.2 s, letting go drains twice as fast. A woken node is saved at once. Generated obstacles keep 45 m clear of every node, which shifts the seeded obstacle layout slightly for every seed. | GDD 7 says "stands at a node and holds Interact" but gives no reach. The keep-clear stops a seeded pillar landing on a node (D54). |
| D59 | Dormant and awake looks | The dormant look is the existing palette exactly, so the visibility floor (D36) is unchanged; each district's palette gains an `awake` set (strong color fields, GDD 9). Awake surfaces add 18% of their awake color as self-glow. The wave's front is a 45 m soft ramp (about 0.56 s at 80 m/s) with a dim warm band riding it. The band fades in over the wave's first 90 m, so it never fills the view at the node, and fades out over 1.5 s after the wave reaches its radius. | GDD 7 asks for "a soft ramp with bloom, not a flash". At first the band whited out the whole view at the node. |
| D60 | Per-prop awake flags (supersedes D14 where geometry is merged) | Merged geometry carries a per-vertex `aWakeGroup`; every vertex of one box gets the same value. A box gets the group of the nearest node whose wave covers it whole, its radius less the front; that group's flag is set when the wave completes, so no prop pops. Boxes no single wave covers (floor slabs, walls, ribs, girders) carry no group and stay awake through their completed wave volumes, which are never removed. They would fall back to dormant only if more than 24 volumes in one district were nearer the camera. Echo lamps each have their own group. Trains and movers have no group: they color as they pass through awake regions. | GDD 7's "every prop carries a wakeGroup" meets merged meshes; flagging a 7 km floor from one node would color it all. |
| D61 | Shader cost | Per volume the CPU uploads the squared radius, the squared fully-awake radius and the front glow strength. Each fragment rejects a volume with one squared distance, marks it fully awake inside the inner radius, and computes the soft front only in the thin shell between. Measured at 1920 × 1080 on an Apple M2 (scene pass, GPU forced to finish): 24 volumes add about 0.2 ms, median of 12 rounds. Before this change the same 24-volume test dropped the game from 64 to 46 fps. | Logarithmic depth (T2) disables early-z, so the loop runs for every overdrawn layer. |
| D62 | Echoes | Each node lists its echo props: lamps mounted between ribs on far walls, on a girder, on top of the spire, and one at the far ring 10 km away. An echo starts distance / 300 m/s after the node wakes (D13), 2–35 s here. It lights its lamp and spreads a small wave (160–1800 m) around it. Every lamp sits outside its own node's wave, so it can only light by its echo. | GDD 7 says "echoes fire in distant props"; what an echo does was unspecified. |
| D63 | Flash limit, measured | The test samples luminance at a grid over the floor and at every node and echo while all three nodes wake as fast as possible (one per 1.2 s hold) with every echo. A flash is a rise and a fall of at least 10% of the peak (as in WCAG's general flash rule), and the test counts them in any 1 s window. Worst case: 0.5 per second. A deliberately bad case (a wave every 0.3 s) counts 4, so the counter catches real flashing. | GDD 7 sets the limit at 3 per second but no measure. |
| D64 | Wake clock and restore | Waves run on simulation time, so they stop while paused. A save holds only woken node ids. On load, woken nodes, their echoes and their flags are awake at once, with no wave, sound or event, even if a wave was mid-flight when the page closed. | GDD 7: "On load, awake regions start awake with no wave." |
| D65 | Wake sounds | Holding a node: a low hum rising from 70 to 140 Hz. Waking: a deep thump, plus a slow pad swell, at most one every 3 minutes (GDD 11), so the first wave gets one. Playtest M2 (bigger, slower to grow): the swell is a six-note chord with a sine sub-bass, builds for as long as the wave travels to its radius (at least 6 s; 5.6–12.5 s here) while its filter opens, holds 2 s and releases over 14 s. An echo arriving: a soft low chime, quieter with distance, unheard beyond 8 km. All synthesized world sounds. | GDD 11 lists "the first color wave" as a swell; the rest was unspecified. |
| D66 | Teaching Interact | The E key glyph (D5) floats above a node in reach, as a world sprite, until the first node in this save has been woken. A dormant node's core also pulses faintly, so it can be found in the dark. | GDD 12 (SHOULD): a first-use glyph. |
| D67 | M2 scope | Only beacons are built. GDD 7's step 2 (linked machinery: valves, rail switches, hatches) waits for content in M3 and M4: the test chamber has no doors, lifts or switchable updrafts. The debug panel can wake a node with its wave, set the district wake instantly (D12: the first share of nodes awake), and fill all 24 volume slots to measure cost. | Keeps M2 to the acceptance criteria in GDD 14. |

## M3 Hull and Hall rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D68 | Worlds and loading | The game loads a *world*: districts built together into one collision, one set of updrafts and one list of things to tow (`src/world/world.ts`, `src/data/worlds.ts`). The default world, `well`, is the Dark Hull plus the Dormant Hall, so the small door is only a door: nothing loads behind it. `?world=chamber` loads the M1/M2 test chamber. Saves are per world and seed. A save with no `world` field predates M3, belongs to the chamber, and is ignored by the well. | GDD 5: no loading screens. Saved positions from the chamber would put a well game in empty space. |
| D69 | Small doors | A small door (1.0 × 1.8 m, GDD 6) grinds aside by itself when the wanderer comes within 4 m. It takes 2.6 s, stops blocking at 70 % open, stays open, and is saved. No Interact. Its frame is a thin glowing seam on both faces of the wall. | The door is a threshold, not a puzzle. Interact stays the "wake" verb (pillar 2). |
| D70 | Trail length (D15) | The whole-game trail is set at 12 km. The Hull's marks sit at m ≈ 0–0.05, so their line jitter is the full child value (8 px). | D15 asked for a fixed length. v1 (Hull, Hall, Foundry) is about the first 30 %. |
| D71 | Camera in low spaces | Under a ceiling within 3 m of the pivot, the orbit camera stays just under it at full distance (instead of rising into it and being pulled in tight), and eases 0.65 m out over the right shoulder, as far as the wall allows. Vista drift ignores edge probes that lie behind a wall. Chalk in corridors goes on the floor and to the right of the way on, or on end walls that face the approach. | In a 2 m corridor the wanderer otherwise hides everything ahead, wall marks are seen edge-on, and the empty space outside the Hull's walls read as a cliff. |
| D72 | Interiors as air | Interiors are authored as boxes of air. Each gets a generated shell (floor, ceiling, walls, 0.5 m thick), and every air box of the world is carved out of every solid, so corridors open into each other, into rooms, and through the Hall's wall. Solids marked `keep` (pipes, steps) are not carved. | Corridor networks stay short, readable data (D31), not hundreds of wall boxes. |
| D73 | District moods | A district can carry a dormant lighting mood and an awake one. The mood of the district the *wanderer* stands in eases in over about 1.2 s; the awake mood is blended in by how far that district's node waves have grown. | On the ledge the camera is still in the doorway, and the Hull's murk would hide the reveal. A warming Hall makes the first activation land. |
| D74 | Dark Hull layout | About 650 m and 2.5 min on foot (D19): the waking nook, a long corridor, a T with a dead-end spur (two figures drawn at its end), a 1.0 × 1.8 m pinch, the pipe gallery with the first gap (3 m wide, a 3 m pit with steps out: no death), the first camp, a passage through the Hall's 40 m wall, then the small door. Lit only by faint cyan vents, a low cyan rim (0.22) and the wanderer's light. | GDD 6, D1: the compression before the cavern. The rim is low because in corridors nearly every surface is at a grazing angle. |
| D75 | The adult's object (D16) | A small carved wooden bird, left on the blanket at the first camp, under a low-burning lantern. The child draws the same bird on walls and floors. | Seen early, small and warm. It can come back at the end. |
| D76 | Dormant Hall layout | A 600 m square cavern, its 520 m walls fading into a lost ceiling. The small door opens onto a narrow ledge 120 m up the south wall; the way down is a glide. The beacon stands in the middle, with a 170 m lamp-spine whose rings light from the bottom up (the wave is a sphere). Its wave (760 m) reaches every corner and wall top in about 9.5 s. Echoes come from lamps in the lost ceiling, a tower beyond the north window, and, about 40 s later, the Prism Rotor ring. | GDD 6, D1b. The ledge is the first reveal; the glide makes the descent part of it (pillar 4). |
| D77 | Hall exits (D18) | Three exits, shown as lit paths that are near-black while dormant and amber once awake: the north archway (reachable; until M4 it ends at a sealed wall), the great north window (from 200 m up) and an east opening (from 260 m up). Both high exits are well above the ledge, and the Hall has no lift. | D18: only the Foundry is built in v1. |
| D78 | Chalk drawing | Each mark is drawn at load on its own 256 px canvas: thick strokes drawn in 3 offset passes, pushed around by smooth wobble (the maturity jitter), and rubbed with grain. Colors are mostly white, with yellow suns, pink flowers and sometimes blue. Floor lines are 1.6× thicker. A faint self-glow (0.32) keeps marks readable on the darkest wall. Kinds: arrow, gap-jump arrow, sun, figure, pair, sail, bird, flower, house, tally. No letters. | GDD 10: canvas-generated, childlike early. |
| D79 | Left things and the Hull's wake | Left things are built from primitives with a faint self-glow. The camp lantern is the Hull's only point light. The Hull never wakes, so its materials skip the wake shader, and no wave edge passes through it. | They must read on a dark floor without becoming collectibles. Keeps D1's "never wakes" literal. |
| D80 | Deferred from M3 | GDD 5's unloading 20 s after a threshold is not built: the whole well is loaded (about 20k triangles, 60 draw calls). It waits for M6 performance work, when the Foundry adds real weight. | Nothing yet is heavy enough to need it. |

## M4 Foundry rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D81 | Waves stay in their district | A node's wave wakes only its own district's surfaces, and a prop's wake group comes only from its own district's nodes. Echoes still light whatever they reach. | Waves are spheres, and districts sit close: the Hall's wave reached into the Foundry, and the valve's would have lit a corner of the Hall. |
| D82 | Foundry placement | A sunken, roofless hall 2 km long and 400 m wide, north-west of the Hall. Its floor is 380 m below the Hall's, and its walls stay below the ledge's view of the Prism Rotor. The Hall's north archway now ends at a small door with a warm outline. Behind it, a 180 m corridor 2.2 m high opens onto a balcony on the Foundry's south wall, 380 m above the floor. This replaces D77's "sealed wall until M4". | GDD 5's contrast rule: a small door, then a cavern. Every district stays loaded, so there is still no loading screen (D68). |
| D83 | Bulkheads | Two bulkheads split the hall into three bays. Each is an open portal frame: a pier against each side wall and a lintel 130–180 m up. Heights do the gating instead. A woken furnace column tops out near y 32. The bulkhead-2 ledge and the perch are at y 10. The exit ledge is at y 40, 830 m on from the last column, so only the tow, or a slow climb of the west wall, reaches it. | Solid bulkheads cut the reveal to 500 m. The whole 2 km has to read from the balcony (pillar 1). |
| D84 | Foundry length (M4 acceptance) | The intended route: corridor, gantry, the shuttle, gantry, the valve, the furnace columns, the ledge and tunnel, the perch, the tow, the exit. The real wanderer's walk from the archway door to the valve takes over 90 s (tested). The glides and the tow add at least 85 s more at cruise speed. Estimated at about 3.5 minutes. | GDD 14: crossing the hall takes at least 3 minutes. |
| D85 | The bomber line | Identical 36 m bombers hang 12 m below a rail, at 18 m/s, one every 12 s (12 hulls in all). The rail runs 2.1 km from the assembly housing's dark mouth through both bulkheads, then climbs 230 m in bay 3 to vast doors in the west wall (160 × 90 m). The doors part for each hull: fully open from 40 m before it reaches them until 40 m after. Off the end of the rail, a hull falls into the void for 14 s, then goes round again unseen. Every hull's state is a function of time, so the line loops forever and repeats exactly. Hulls are tow targets (the 40 s limit), not grappleable inside the housing, and they let the rope go when they leave the rail. The rail is visual only, as in D23. Portal frames carry it, with their legs outside the wingtips. | GDD 6 D2: hulls ride rails to vast doors and fall away, and this is the first train tow. A tow that ends where the line ends keeps the player from being dragged into the drop. |
| D86 | The valve | GDD 7's valve, built for the Foundry. Its wave (radius 1500 m) wakes the whole Foundry and the hangar, and starts three furnace updrafts (24 m/s, 400 m tall, 45 m radius). Each column starts as the wave reaches its base and comes to full strength over about 2.5 s. Cold columns show no motes; their vents smoulder dimly. | Pillar 2: waking it visibly changes the space and opens the way on. |
| D87 | Moving platforms | Platforms are kinematic boxes on back-and-forth paths: eased, pausing at each end, a function of time. Each has its own small collision tree. The wanderer collides with static geometry and the platforms; the camera, chalk and aim use static geometry only. A wanderer standing on a platform (found by a short ray down) moves with it. The Foundry has a shuttle across bay 1's gap, three lifts up from the floor (a fall costs time, about a minute) and four press hammers (timed machinery). Hammers never reach their anvils, so nothing crushes. | GDD 6 D2's moving platforms and timed machinery, under the no-death rule. |
| D88 | The hangar | A hangar 500 m tall behind bays 1–2's north wall holds 2,280 identical, dust-free bombers: 6 racks of 19 tiers, instanced at low detail. The racks collide; the parked bombers don't. It is reached through a 440 × 320 m opening in the north wall, and there is nothing to do inside. | GDD 6 D2: hangars with thousands of bombers. It is a place to look at; nothing there needs touching. |
| D89 | Foundry landmarks | The Heart is a pale spire 2.6 km tall, 7 km west. The vast doors frame it each time they part. A vast unlit lamp hangs 2.3 km up. Neither wakes. Adds `spire` and `lamp` landmark kinds. | GDD 6 D2's landmarks. The Heart is the end of the story, so it is only glimpsed. |
| D90 | Foundry mood | Dormant: charcoal under a lighter, warm-grey haze (fog 0x2c2722 at 0.0006), so the machinery reads as silhouettes, nearest darkest, all the way down the hall. Dormant hulls get a faint self-glow (pale, dust-free). Awake: rust-red walls, sodium-yellow metal, ember light and white-hot glow edges. | Near-black fog swallowed the 2 km (tried first). GDD 5: a tinted horizon makes distance readable. |
| D91 | Foundry trail and catch | The child's trail continues at m ≈ 1300, with marks only on walkways (nothing marks a glide). The other mitten lies on the exit ledge. The world's catch altitude is the lowest district's (the Foundry's, 60 m below its floor); every other district's floors keep that from mattering there. | The trail stays continuous (D15). One catch altitude serves the whole world (D68). |
| D92 | Ribs on a base | Rib rows now stand on their row's base height. The chamber and the Hall use 0, so nothing changes there. | The Foundry's ribs start on a floor 380 m down. |
| D93 | Deferred from M4 | The exit ledge's passage ends at a sealed wall until the M6 lift. Rail-switch and hatch nodes aren't built (the line runs regardless). Foundry machinery sound waits for M6 audio. Parked hangar bombers have no collision. | Scope (GDD 14). |

## M1.5 Environment rework rulings

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D94 | The superstructure replaces the chamber | `?world=chamber` is now a streamed superstructure with no floor and no ceiling: 400 m cells, each made from its coordinates and the seed, drawn out to 3.6 km (quality medium) and dropped beyond. It goes on forever in every direction. The old box is kept as the movement-test fixture `?world=range` (file `movementRange.ts`), with the same id `test-chamber`, so the movement tests and their seeds don't change. The request named `GAME_DESIGN.md`, which doesn't exist; GDD 1.1 is the spec (D57). | Playtest: the chamber felt like a big box with things in it. Pillar 1. |
| D95 | Three scales | Huge: spars running through cells (in runs, so they line up across cell edges), girders, masses, caps and rings. Medium (20–60 m): a mismatched accreted cluster kit with random lit windows, trusses, tanks and hanging masses on cables. Small (3–10 m): cables, lights and panels. Ribs run every 30–60 m along spars and girders. Panels are instanced patches with three levels of detail per patch: greebled, plain box, major panels only. Everything is instanced: 8 pools, about 120 draw calls in all. A lower tier's things are a prefix of a higher tier's, so the far cells are the near cells with the detail left off. | The request's three scales, Borg-like panels and Straylight-like kit. |
| D96 | Hand-placed things win | District data (solids, updraft columns, rails sampled every 30 m, movers' sweeps, landmarks, nodes with their shafts and guide strips, flight lines, and `clear` sightlines) becomes keep-out capsules. A generated thing whose capsule reaches into one is left out. Each kind has its own margin in `tuning.superstructure.clearance`. Flight lines are 'easy' (wide clearance) or 'tight' (16 m or less, with things passing close: tested). | The request: landmarks, updrafts, trains and flight lines override generated cells, and the lines stay clear. |
| D97 | Density rule | `tuning.superstructure.density` (default 1) scales how many things each cell holds. The metric samples straight 48 m cruise glides (24 m/s for 2 s, pitch −12° to +4°) from open air outside keep-outs. A sample passes if something comes within 30 m. Measured 88% at density 1 across three seeds (2,000 samples each), 70% at 0.5, 81% at 0.75 and 92% at 1.25. A test holds it at 80% or more. | The request's 30 m, every 1–2 s, in 80% of the flight volume, measured at the 2 s end. A 1 s window would need about twice the clutter and would close the easy lines. |
| D98 | Height fog and haze | The fog's color depends on view direction: a dark blue-black looking down (and thicker that way), a faint cool glow looking up. A sky dome uses the same gradient. Behind it, three impostor haze layers follow the camera at 97%: ring arcs overhead, hanging masses, cube faces far below, nearer layers drawn over farther ones. | The request; no floor plane or ceiling plane anywhere. |
| D99 | The deep draft | Below 1,200 m under the start, a deep draft opens the sail by itself and lifts the wanderer (30 m/s at its top, up to 62 m/s, eased) back to 40 m above their last safe place, braking a fall first. No fade, no teleport. Only landing, a tow or the fade catch ends it; brushing a wall on the way up doesn't. If it makes no progress for 5 s (caught under something), the old fade catch takes over. Bounds are infinite and there is no catch altitude in this world. | The request: a soft catch with no floor. No death; a fall costs time. |
| D100 | Dust and sparks | Points in a 90 m box that follows the camera and wraps: dust drifts and rises in the draft, and a few warm sparks fall. Counts depend on quality. | The request; they also show speed. |
| D101 | Node beacons | Each node has a warm shaft of light, 6 m across, 5 km tall, that never gets thinner on screen than 0.0035 rad, with a wide faint halo. It breathes on a 6.5 s cycle and fades once the node is awake. A hum (49 Hz plus a fifth), panned in space, grows from 1.8 km to 25 m. Guide strips of light converge on it from all round, with light flowing inward; they appear only where node data asks for them, so not in the well. Interact reach is 6 m (was 2.6), 5 m in height. The first node is 650 m from the perch and 60 m down, in plain sight. The lines of sight from the perch to the node and to 700 m of its shaft are kept clear. | The request. Beacon shafts and hums also apply to the well's and Foundry's nodes. |
| D102 | Seeing a beacon from 2 km | In a space dense enough for D97, only about 1 in 15 random viewpoints 2–2.5 km out has an open line to some part of a shaft. Along the kept-clear lines (flight lines, the sightline from the perch, the shaft's own column) it reads, as a warm streak, from 2.4 km (checked in the browser). The shaft is not drawn through structure. | Density and seeing a beacon far off conflict. Drawing it through structure would break the scale (Pillar 1). Long, clear sightlines to each beacon are a district-layout job. |
| D103 | Performance | Quality medium: huge forms to 3.6 km, medium to 1.4 km, small to 720 m, panel LODs at 170/460/900 m. Collision is built per cell, ahead within 300 m, and dropped beyond 800 m. A cell is built at once if a query needs it. Collision always streams around the wanderer, even under the free camera. About 120 draw calls and 0.9–1M triangles. | The request: under 800 draw calls, 60 fps on the MacBook Air at medium. |
| D104 | New save key | The superstructure world saves under `superstructure`, so old chamber saves don't wake its nodes. | The chamber's node ids changed meaning. |
| D105 | Rail pylons | In the superstructure, rail pylons drop 520 m below the track into the dark instead of standing on a floor. | No floor. |

## Glide Trials rulings (glide-trials branch)

The trials doc is `Small Light Glide Trials Design Document.md`; where it is silent on movement, GDD 1.1 section 4a applies. These rulings settle what the doc left ambiguous, missing or contradictory (reviewed before T1), plus T1's own choices.

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| D106 | Spec files | The trials doc and GDD 1.1 keep their file names (`TRIALS_DESIGN.md` and `GAME_DESIGN.md` don't exist). Trials rulings continue the D-series in this section. Reviewer sessions per milestone start only when asked; until then each milestone is checked against its criteria in the build session. | One decision log; no surprise sessions. |
| D107 | Tuning profile | `tuning.trials` is a new block in `src/tuning.ts`, so every number still lives there. No story value is edited. `tuning.trials.overrides` is a partial copy of `tuning` merged over the live values only when a trials world loads; it rejects keys that don't exist. It is empty in T1. | The doc's "tuning.trials overrides tuning.ts for this mode only" alongside CLAUDE.md's "every number in tuning.ts". |
| D108 | Launching | On this branch the default world is `trials` (`?world=trials`). The story stays at `?world=well`, `?world=chamber` and `?world=range`. A trial never loads or writes the story save; it always starts on the Launch Ledge. | Trials replaces the test environment on this branch; the story isn't lost. |
| D109 | Bar scale | The bar spans 0 to the 60 s cap, with ticks every 10 s. A run starts at 30 s, half full. | The doc says both "bar full at the start" and a 60 s cap above a 30 s start. |
| D110 | Chain counting | The chain count is the number of rings in the current chain. The first ring is count 1 at step 0 (×1.0), and each further ring within 5 s of the last adds a step. Time and boost multiplier: min(1 + 0.05 × step, 1.5). Score: min(1 + 0.1 × step, 3). Once 5 s pass, the chain breaks to 0. The HUD shows the count and the multiplier the next ring would get. | "Per chain step" didn't say where counting starts. |
| D111 | Drain growth | Linear: drain = 1 × min(1 + 0.004 × rings taken, 1.6). It reaches 1.6× at 150 rings. | "Rises 0.4% per ring" read as 0.4% of the base. |
| D112 | Clock start | The clock starts when the wanderer is airborne (or climbing) outside the ledge's footprint or more than 1 m below its top, or on the first grapple shot. A hop on the ledge doesn't start it. | "Steps off the ledge" shouldn't punish a test jump. |
| D113 | Boost | Gliding: adds airspeed along the path. Falling, towed or wall running: adds velocity along the current velocity, or along the facing below 14 m/s. Grounded or climbing: time and score only. New speed = max(old, min(old + boost, 95)): a boost never lifts speed past 95 and never cuts a speed already above it (dives and releases can pass 95 and bleed off as before). | The doc caps boosted speed at 95, but movement allows more; rings shouldn't brake a fast glider. |
| D114 | Detection | Each fixed step tests the capsule center's segment (feet + half the height) against the ring's disc at ring radius + capsule radius (0.35 m), either way. Moving rings test in their own frame (each end of the segment against where the ring was at that end). A step longer than 5 m (teleport, catch, restart) is skipped. Rings don't collide. Tested at 95 and 120 m/s, both ways. | The doc's MUST, plus speeds above 95. |
| D115 | Costs and the end | Only the held Recover costs 5 s; the deep draft and its fade fallback cost only the time they take. Rings crossed during the 3 s "signal lost" don't count and can't revive the run. | No death; the end is final. |
| D116 | Restart and R | Holding Backspace (gamepad Back) for 1 s restarts at any time. On the results screen, R or the button means Run again. R presses from before the results are dropped, so the hold-R Recover can't skip them. In a trial, the pause menu's Restart restarts the run instead of clearing the save. Key taps shorter than a frame now register for every action. | The doc gives R to both Recover and Run again. A quick R tap was being lost. |
| D117 | H key | During a run, H hides everything except the time bar. | The bar "can never be hidden" (MUST) beats "H hides the whole HUD" (SHOULD). |
| D118 | Ring visibility | Hoops and pinpricks are depth-tested, so structure hides them; nothing shows through walls. Full hoop within 400 m (rare: within 200 m, no pinprick); pinprick from 400 to 1,500 m. Discovery shafts reuse the beacon shaft in lime, with a minimum on-screen width. | D102: drawing through structure would break the scale. Long sightlines are a layout job (T2). |
| D119 | Approach cone | Along the normal on both sides: the ring's radius at the ring, widening to 3 radii across (1.5 R) at 40 m (60 m for tight rings). It is kept clear of generated structure, and a test raycasts its axis and surface lines against all collision. Moving rings ride paths their movers already keep clear (D96). | The doc's "cone 40 m long and three ring radii wide". |
| D120 | Economy | "Following standard rings at 35 m/s breaks even" is measured from the start of a run (40 rings at the 140 m spacing). Later, the rising drain (D111) can outpace the 1.5× chain cap. That rising pressure is accepted. At 20 m/s a run loses time. | The doc's numbers can't all hold late in a run. |
| D121 | Fixed layout | Ring positions are data, computed from flight-line data with no seed. `?seed=` changes only the generated structure. Each ring's cones and the sightlines to the next two rings in its line keep generated structure out, so the layout stays valid for any seed. Tested for three seeds. | Ring IDs and found-ring saves must not move with the seed. |
| D122 | Reserved hue | The 70–110° ban covers colors with saturation 0.25 or more and value 0.1 or more; greys, whites and near-blacks are exempt. Lime is used only on rings, Discovery shafts and HUD echoes of rings. The palette test arrives with T2. | Hue is meaningless for greys, and the doc itself allows a lime HUD flash and lime shafts. |
| D123 | Later-milestone rulings | Deep draft at −4,000 m in T2's city; the Deep tier runs below the "5 km tall" core. Nothing needs to stop flight above the Crown in v1. Signs are grappleable only where sign data marks them (T3). In Wander, rings stay taken until restart (T4). Gamepad: Back restarts, Y is Recover and Run again. Settings live in the pause menu until T4's title screen. HUD scale arrives in T5. A ring's approach cone may be crossed by traffic, which doesn't collide (T3). | Settled now so later milestones don't reopen them. |
| D124 | T1 results screen | Score, rings by type, longest chain, time survived, distance flown, and Run again (R). Deferred: tiers visited (T2), new rings found and personal bests (T4), the Atlas, Wander and Menu buttons (T4), and ring chimes and HUD sounds (T5). The title card stays as it is until T4. Debug: `__sl.trials` (run, rings, restart); the doc's debug panel additions arrive in T2. | T1's scope. |
| D125 | T1 layout | 97 rings in the M1.5 superstructure: standard rings every 140 m along the Long glide (its first five are the dive line off the perch, now the Launch Ledge) and the West arc, plus a 6-ring descending loop around the anchor spar; tight rings along the Slalom and the Narrows; 5 moving rings above the barges; 2 rare rings (under the ledge, under the first node's platform); 1 Discovery ring framing the spire. The flight lines' old marker rings are removed. The perch's updraft column moves 120 m west so it doesn't lift gliders over the fourth ring. | "Use the existing test environment, with rings on the flight lines and in open space." |
| D126 | HUD look | Colors come from `tuning.trials.palette`: cyan above 20 s, amber from 20 to 10 s, hot pink below 10 s. The thickness pulses at 1.25 Hz below 8 s (under 3 flashes a second). Gains fill in over 0.3 s with a lime flash and a "+N s" label. Monospace type on dark translucent backings. | The doc's HUD rules and the flashing limit. |
| D127 | Signal lost | During the 3 s end, the wanderer's self-glow (the glider's lights) fades to 15%, and "signal lost" fades in at the center. | The doc's "the glider's lights fade". |
| D128 | Test timeout | Vitest's per-test limit is 30 s (was the 5 s default). The trials placement tests build collision along every ring for three seeds. Run in parallel, they pushed some story-world tests past 5 s, though those tests pass alone. | The suite stays reliable on the MacBook Air. |
| D129 | City generator and plan seed | Lantern City fills environment-v1's streamed cells, streaming, collision and draw pools through a second generator (`src/city/`), chosen per district (`superstructure.generator: 'city'`). The street plan, blocks, towers and landmarks come from `tuning.trials.city.planSeed` alone. `?seed=` changes only the dressing (bridges, cables, pipes, ledges, signs, lights). The M1.5 superstructure stays as `?world=chamber`, and T1's course as `?world=trials-t1` (the T1 tests run on it). | Ring IDs and positions live in the streets and must never move with the seed (D121). The doc says `?seed=` changes procedural dressing only. |
| D130 | City shape | An avenue runs north-south through x = 0, and the Spindle stands on the block east of it at z = 0. Blocks are 130–250 m. Streets are 48–96 m, avenues 120–160 m every fifth street, and 12% are narrow (26–34 m, for tight rings). Each block holds 1–3 towers split by 14–22 m alleys; 5% of blocks are open plazas (shafts top to bottom). The core is 6 km across; over a further 1.5 km the towers thin out and shorten into fog. Every tower starts at −5,200 m, below the deep draft, so no bottom is ever seen. Tops: most 1,580–1,990 m (ending at the top of the Skyline), 16% in the Crown (more near the middle), 7% low. Heights, tier tints and fog are data in `src/data/city/tiers.ts`. | Doc: canyons 40–160 m, a few narrower; towers continue into fog; no wall at the edge. Skyline tops sit high so the Skyline is canyon, not open air (density rule). |
| D131 | Signature shapes per tier | Crown: pale spires (55% of Crown towers) with caps, masts and magenta aircraft beacons. Skyline: sign-covered slabs, setbacks, bridges and lines. Boulevards: balconies and ledges, the most signs and lights. Underhive: pipework along, up and across the streets in sodium light. Deep: towers turn dark and windowless; bridges become thick machine layers. Lattice braces are medium detail (drawn within 1.4 km). | Doc: "pale spires above, sign-covered slabs in the middle, pipework and arches below". Arches are approximated by bridges and pipes in T2. |
| D132 | Landmarks in T2 | All eight from the doc are built now, each with its Discovery ring and lime shaft: the Spindle (with the Launch Ledge), the Halo (Skyline), Central Station (Boulevards), the Sign Forest (200 blade signs in one canyon), Skybridge Mile (1 km bridge at 900 m), the Glass Garden (lit atrium behind a 44 × 42 m window gap), Market Canyon (Underhive) and the Furnace (Deep, four strong updrafts). Their blocks are reserved, and generated dressing keeps out of their volumes. | The doc says at least 8 are hand-built for T2, while T4 lists "8 landmarks with Discovery rings": they are built now, and T4 adds tracking. Trains, traffic and crowds come in T3. |
| D133 | City ring layout | 298 rings: 250 standard, 40 tight, 8 Discovery (lines of 3–8 along streets in four tiers, 3 loops round Crown spires, 4 spiral drops down plazas, tight threads in narrow streets), with IDs from line and street. The first five are the dive line down the avenue off the Launch Ledge (1:12), continued by 8 steeper avenue rings. Every candidate line is checked against the plan's towers, the landmarks and the ledge before it is kept, and dressing then keeps out of its cones and chords for any seed (tested for three). Moving rings wait for T3's movers, rare rings for T4. Crown sightlines may reach 600 m. | Doc counts 220 / 40 / 24 / 12 / 16 for the whole city. Moving and rare rings need T3 and T4 systems; 16 landmarks is a T5 COULD. |
| D134 | Signs | Instanced emissive quads in the city palette: blade signs out from walls, billboards flat on them, small pictograms (chevron, diamond, bars; the ring glyph is kept for T4's rare-ring hints). Faces are drawn in the shader from a seed in an invented glyph script (strokes on a 3 × 5 grid, never letters or brands). Each sign has an additive glow quad as light spill. At most 600 sign quads are drawn. The budget goes to cell parts ranked by distance from the camera (`allocateSigns`): the nearest take all their signs, the one at the edge its signs nearest the camera, the rest none. It is re-run whenever cells stream in or out and every LOD step (20 m) the camera moves, so a new nearby cell takes signs from the farthest. (Until the T2 review, signs went to cells in the order they streamed in.) Static in T2. | Doc: invented glyphs, numerals and pictograms; ≤ 600 sign quads; light spill quads; animation is T3. |
| D135 | Tinted fog | Each tier has its own fog, height fog, rim, sky and ground colors, blended over 150 m either side of a boundary. Within a glowing landmark's radius the fog moves up to 35% toward that landmark's color. Lighting is emissive-first: low ambient, hemisphere and key, no extra lights. | Doc: fog follows altitude and tier, brighter and more saturated near big signs and rails. Wet look, rain, searchlights and post effects are T5 (Look and sound polish). |
| D136 | City edge | Past 6 km from the middle a crosswind pushes the glider back toward the middle, rising from 0 to 16 m/s over the next 1.5 km. It moves the glider's position (no collision: the fringe is open). No rings are placed past 5.8 km. | Doc: a steady crosswind beyond 6 km, no wall. |
| D137 | Density rule in the city | The M1.5 metric (something within 30 m of a 24 m/s glider within 2 s) is measured in six 500 m regions per tier. The whole tier must reach 0.8 and every region 0.7: avenues, plazas and landmarks are the deliberate open breaks. Lines running along the streets fill wide canyons and crossings. | Doc: "in most of the flight volume, with deliberate open breaks". Measured: Skyline 0.75–0.90, Boulevards 0.80–0.90. |
| D138 | City draw distance | In trials the huge forms are drawn to 2.6 km at medium (2 km low, 3.2 km high) instead of 3.6 km; Crown fog density is 0.00055. All tiers hold 60 fps at medium on this MacBook Air, at about 115 draw calls and under 1.25 M triangles. | The tiers' fog hides nearly everything past 2.5 km; at 3.6 km the Boulevards ran at 21 ms. |
| D139 | Launch Ledge | A 16 m wide cantilever jutting west from the Spindle's top section at 3,320 m, its far end 26 m out over the avenue. It is a district solid with cyan neon edges. The spawn faces north, down the avenue. | Doc: the Launch Ledge at the top of the tallest spire. |
| D140 | Tiers visited | The results list the tiers (Crown to Deep, top to bottom) the wanderer was in while the clock ran or the signal faded, counted at the capsule's center every step, with a count out of five. Not shown on the T1 course, which has no tiers. | Trials doc, Results screen: “tiers visited”. Deferred from T1 by D124. |
| D141 | Trials debug panel | A Glide Trials folder (`?debug`): teleport to each tier and landmark (gliding in), set the time bar (starting the clock if it waits), give a chain of N with a full window, hide the whole HUD (bar included; the H key still hides all but the bar), ring IDs as labels over the 40 nearest rings within 900 m, and wireframe approach cones for the 60 nearest within 1.2 km, drawn exactly as the placement tests define them. Also the hue audit, the restart timing, the glyph sheet and the bench. | Trials doc, Debug panel additions; promised in D124. |
| D142 | Bench | `?bench` flies a free camera along the x = 0 avenue through each tier in turn (Crown 2,300 m, Skyline 1,150, Boulevards 100, Underhive -1,000, Deep -2,600), 45 m/s toward -z, swinging ±26° every 8 s, with the wanderer drawn 8 m ahead so collision streams too. Per tier: 2 s to settle after the teleport (not counted), then 20 s measured. It reports average frame time, 1% low (the mean of the slowest 1% of frames), worst frame, CPU work per frame, and draw calls and triangles, at the current quality. Frame time is the wall-clock interval between drawn frames, so a vsync-capped display reads 16.7 ms at best. | Review: criteria need evidence. GPU time is not measurable without a timer extension, so CPU work is reported separately. |
| D143 | Restart timing | Measured with performance.now from the Run again key's keydown (or the button's click; a gamepad press from when the step sees it) on the results screen to the end of the first frame drawn after the restart, when the wanderer is on the ledge taking input. Logged to the console and shown in the debug panel (last, worst, count). | Trials doc: “under 2 seconds from the results screen”. |
| D144 | Hue audit | A debug view: the last effect after tone mapping turns every pixel in the reserved band (hue 70-110°, saturation ≥ 0.25, value ≥ 0.1, of the final sRGB color) pure magenta and the rest dim grey; ring meshes, their pinpricks and Discovery shafts are hidden while it runs. Every 30 frames the frame is read back and the share of magenta pixels shown. The HUD is HTML and not audited. | Review: find where blended light makes lime. |
| D145 | Sign script | The glyphs are a fixed alphabet of 40 stroke patterns on the 3 × 5 grid, drawn from seed `lantern-glyphs` with 5-10 strokes each, at least 3 cells from every Latin letter and numeral in a 3 × 5 font (mirrored or moved a cell any way) and from each other; signs pick one by hash. Before, every sign hashed its own pattern, so letters could appear and there was no set to check. `?glyphs` shows all 40 and the 3 pictograms. | D134's “never letters”; the review's glyph sheet needs a finite set. |
| D146 | Bench in a browser tab | `?bench` also posts its finished report to the dev server, which writes `bench/latest.json` (and a dated copy; `bench/` is git-ignored), so a run in any ordinary tab can be read back without browser tooling. macOS throttles browser windows that are hidden or covered, so a bench only counts while its window is on screen; frame time is capped by vsync at 16.67 ms, so CPU work per frame, draw calls and triangles are the columns to compare between builds. The table now also lists the most vehicles, people and sign quads drawn in any frame of each tier. | Trials doc: report frame times per tier; T3: budgets must hold. |
| D147 | Traffic | `src/living/` holds the living city's logic (headless, stepped with the world) and its drawing. Six routes in `src/data/city/traffic.ts`, each a loop along four streets in the Boulevards (snapped to the plan's streets; corners rounded to 22 m), flown both ways 9 m either side of the centerlines: 12 lanes at 15-40 m/s. A lane is the rail system's arc-length loop (`RailLoop`), one speed per lane, vehicles spaced 26-120 m nose to tail by `?seed=`, so they never overlap. A vehicle's place is a function of time alone (plus a 0.35 m bob). If a route's height is blocked by structure it is raised 12 m at a time (none needed now). Lanes keep the generated dressing 7 m clear. Four routes are within 2.6 km of the middle; 2,158 vehicles in all. | Doc: 12 lanes in the Boulevards, both directions, 15-40 m/s, data-driven, seeded. |
| D148 | Vehicle drawing | Within 600 m a vehicle is its body (one instanced mesh per type: pod, bus, cargo hauler, drone) and its lights (one instanced mesh: headlight and tail-light strips, amber window strips on pods and buses); from 600 m to 2.4 km a light streak (0.3 s of travel long), white coming toward the camera and red going away. At most 1,500 vehicles are drawn, nearest first. Six draw calls in all. | Doc: at most 1,500 drawn, light streaks beyond 600 m, LOD mandatory. |
| D149 | Vehicles and the rope | Vehicles never collide. Each is a grapple body (its long axis, radius half its larger cross dimension) and a tow target like a mover (40 s limit, D49's slingshot on release). The world offers the rope only the living bodies within 320 m of the wanderer, refreshed every 6 steps, so aiming tests a handful instead of thousands. | Doc: grapple onto a vehicle for a tow and slingshot; no collisions in v1. |
| D150 | Near miss | A vehicle's body passing within 10 m of the wanderer, faster than 8 m/s relative, plays a whoosh (noise swept down through a band-pass, louder and higher with speed) and flares the speed streaks for 0.45 s as if 40 m/s faster (off with Reduce motion, as the streaks are). Each vehicle fires once until it is 20 m away again. | Doc: near misses at 10 m or less play a whoosh and a speed streak. |
| D151 | T3 scope cuts | Decided by the user on 2026-12-21: elevators (glass shafts, cabs, their updrafts and rings riding cabs) are dropped, and so is moving-platform carry (the doc's SHOULD; cars stay grapple targets only, its own fallback). Crowds and window figures are non-essential and wait until everything else in T3 is done; the only people drawn are the riders in lit train cars (D152), counted in the bench's people column. `?living=0` builds Lantern City without its moving life, for A/B benches. | The doc allows shipping without platform carry. The T3 assessment found that elevators, people and platform carry had not been started. |
| D152 | Trains | Six maglev loops in `src/data/city/rails.ts` on the district rail system (cars, beams, keep-outs and grapple come with it), four trains of four cars each, at the rail system's crest speed (30 m/s on these level loops). Four loops run along streets in the Skyline (720-1,380 m). Two run through Central Station, on its girders at 50 m and 120 m (rail tops 0.6 m up, on the girders' neon strips), along the narrow streets beside the block. Each loop is raised 15 m at a time until its cars and the rings they carry clear the structure; no pylons (there is no floor). Lit cars: an amber window band down each side with standing silhouettes, banked with the car, the silhouettes drawn within 600 m. There are no station stops: trains pass through. | Doc: 6 loops, 4 trains each, reusing the rail system, stations, lit cars full of silhouettes; Central Station "with trains entering and leaving". |
| D153 | Moving rings in the city | 24, as the doc counts: 12 on drones (6 on each lane of `lane-drones`, 15 m above the drone) and 12 on the Skyline trains (the middle car of three trains per loop, 17 m above the car's center). IDs are `<lane or loop>-r<n>` and come from the data, never from the seed. The station loops carry none: their 26-34 m streets are too tight for a 12 m ring with its margin and the cars' lean. Every carrier's path keeps the ring's whole disc 2 m clear of structure (plus 2.5 m for banking on trains), and the dressing keeps clear of that sweep. Approach cones (D119) are checked for static rings only; a moving ring's disc is tested against the real collision all the way round its loop, for three seeds. | Doc: moving rings ride a train, elevator or drone; 24 in the city; collectible at speed (tested chasing and head on). |
| D154 | Animated signs | Every sign breathes (0.08-0.3 Hz, up to 22% dimmer), 35% scroll their glyphs (0.3-1.1 cells/s), and 8% flicker: a stutter to 25% brightness in at most one block of 0.6 s in four, so never more than 1.7 flashes a second. All of it is chosen in the shader from the sign's seed and driven by one shared clock. Reduce motion stops scrolling and flicker and keeps the breath. The glyph sheet stays still. | Doc: signs flicker, scroll and breathe; the flashing limit (D126). |
| D155 | Ambient in T3 | Steam vents: 36 grates on tower walls in the Underhive (-1,450 to -560 m, within 2.4 km of the middle), each under a small updraft (9 m/s, 7 m radius, 70 m tall) drawn with the updraft motes. They are placed from the plan seed, 120 m apart, and kept off every ring's cone and chords and every living path. Ad blimps: six slow airships (7 m/s) on loops along avenues at 1,500-2,300 m, each with an animated glyph billboard down both flanks. Their 12 sign quads come out of the 600 budget, so the cells get 588. Blimps neither collide nor take the rope. The drifting sparks are the existing drift particles. Searchlights and rain stay in T5 (D135). | Doc: steam vents can add small updrafts; ad blimps; drifting sparks; at most 600 sign quads. Blimps fly avenues because a circle at any height crosses Crown spires. |
| D156 | Underhive hitch | The T3 assessment saw a stall of over 1 s in the Underhive in two full benches, and none with `?living=0`. Running the Underhive alone, then Boulevards and Underhive, then a full bench with timing hooks, gave no main-thread long task and no living, streaming or render call over 20 ms. The stall moved to a different tier from run to run. It is treated as environment noise (the browser pane, other processes); compare CPU work per frame between builds, and repeat any bench that shows a gap. | Review: find the cause before building more. |
| D157 | Heavier trials glider | Trials profile only (`tuning.trials.overrides.glide` and `.falling`); the story keeps its values. Glide ratio 9:1 at cruise (`cruiseSinkRate` 2.67 at 24 m/s). With no pitch input the glider holds the attitude that would balance drag at `handsOffSpeedShare` (0.6) of cruise, flatter than trim, so speed bleeds about 0.7 m/s² at cruise and never trims back up: only dives, updrafts and rings add it. Banking costs `turnDragPerRad` (4 m/s² per radian of the shown bank, so mouse turns pay too). `pullUpEfficiency` 0.8 (story 0.95). Stalls at 17 m/s, recovering at 19 (story 14 and 16). `highSpeedDrag` 0.22 (story 0.3) keeps dive and slingshot speed lasting despite the extra drag. Furling mid-flight tucks into a dive (`falling.tuckDive`): gravity ×1.8, terminal 120 m/s, the body pitched nose-down along the velocity over 0.3 s; drag acts on the whole velocity, so the run is kept and the path steepens. A short rising noise rush plays on the tuck. Unfurling keeps the speed, above 95 m/s bled down as D2. | Playtest: hands-off flight felt like a plane; wanted a wingsuit or hang-glider feel where height is speed. |
| D158 | Wall run unfurl | Space during a wall run now unfurls straight off the wall, in both modes: the speed along the wall and the vertical speed are kept, `wall.unfurlPush` (3 m/s) is added outward, and the sail is open at once. The kick-off (8 m/s out, 7 m/s up, then Space again to unfurl) is gone, and `jumpOut`/`jumpUp` with it. The 0.35 s re-run cooldown is kept; the push carries the glider clear of the wall by the time it ends. | Playtest: Space on a wall should leave it gliding. |
| D159 | Rope tension | Both modes. Tension is the hand-to-anchor distance over the rope length, smoothstepped from 0.8 (slack) to 1.0 (tense). Slack, the rope sags (12% of its length, at most 6 m); tensing, it straightens, warms from hemp to `avatar.ropeTautColor` (#ff8a3a, outside the reserved hue band) and vibrates sideways (up to 8 cm at 22 Hz, growing with tension squared). The hum's gain and pitch, and the creak's rate (1.5 to 8 a second) and pitch (up an octave), follow tension, so they rise from 0.8 to 1.0 (the hum's loudness still grows with speed). Going taut tugs the camera 0.35 m toward the anchor and back over 0.25 s (off with Reduce motion) and pulses the gamepad's dual-rumble (0.7 / 0.5, 120 ms) where the browser supports it; a tense rope buzzes it lightly. | Playtest: the rope gave no feel of tension. |
| D160 | Sling release | Both modes. On letting go of a taut rope, any velocity heading away from the anchor (relative to a moving target) is removed, so the velocity is the swing's tangent, then the existing slingshot bonus is added (D49). Heading and pitch come straight from that velocity, no longer clamped to the 45° climb limit (only to 89°). The swing's angular velocity, r × v / r², is turned into pitch, heading and bank rates that carry on and fade out over `glide.releaseFadeTime` (0.5 s) while the player's pitch, bank and turn control fade in (smoothstep); the held mouse pitch is reset. Debug: `tuning.debug.flightVectors` (a checkbox in the `?debug` panel's Movement folder) draws the velocity (amber) and the flight direction's angular velocity (cyan, brighter while a release fades). | Playtest: releases snapped to a level glide instead of flinging. |
| D161 | Wind direction | Both modes. The speed streaks stream along the direction of travel as seen from the camera (velocity including updraft lift, in camera space), so they flow opposite to it: up past a dive, down past a climb. The chase camera follows the flight path closely, so the across-view part is scaled by 2.5, and bank adds sideways flow (0.5 of speed per radian). The direction is smoothed at 8/s. The wind rush pans with the sideways flow (0.7) and its band shifts up to 0.6 octave higher as air streams up past (diving), lower as it streams down. Reduce motion still turns the streaks off; the wind keeps its direction. | Playtest: streaks always came straight at the camera. |
| D162 | Crowds | The last of T3's people (D151 left them for last). Figures stand on what streams in with each cell: bridges, ledges and balconies, landmark girders (Central Station, Skybridge Mile) and the roofs of slab, stepped towers (near the edge, looking out). Densities per tier are data in `src/data/city/crowds.ts`: the Boulevards busiest, then the Underhive's markets and the Skyline, the Crown sparse, the Deep nearly empty. Who stands where is hashed from the place itself, so it is the same each time a cell streams in, and `?seed=` moves people only as it moves the dressing. Plazas are open shafts with no floor, so they hold no crowd. At most 4,000 people are drawn, train riders first and crowds nearest first with the rest: within 80 m a small hooded model (with a pack on its back, so its facing reads), to 250 m a flat dark silhouette turned to the camera, none beyond. One in five paces slowly to and fro along its edge; the rest glance about. Within 40 m they turn toward the glider (the doc's COULD). They never collide. Two draw calls; the per-frame update is about 0.02 ms of CPU with 17,000 figures in the loaded cells. | Trials doc, The living city: People (≤ 4,000 drawn, full model within 80 m, sprites to 250 m). |
| D163 | Window figures | In Lantern City, 28% of lit windows hold a silhouette (head and shoulders) drifting slowly across the window (0.04-0.14 Hz), drawn in the window shader from the window's cell hash: no instances, so they don't count toward the people budget. The story's windows stay empty (`superstructure.windows.figures` is 0 there). They keep drifting under Reduce motion: the motion is slow and small. | Trials doc: animated silhouettes in lit windows. |
| D164 | Grappleable signs | 15% of blade signs (not billboards or pictograms) are solid, picked from each sign's own seed so no other dressing moves. The rope ties onto them like any static geometry, and the aim mote shows on them in reach; they are also obstacles, 0.3 m thick. They keep out of ring cones, sightlines and living paths, as all dressing does. | Trials doc, Signs: "A few can be grappled"; D123: only where sign data marks them. |

## Technical decisions

| # | Topic | Decision | Why |
| --- | --- | --- | --- |
| T1 | Renderer | Three.js `WebGLRenderer` (WebGL 2), not `WebGPURenderer`. | Stable on Safari; GDD 7's wake shader is a uniform patch that `onBeforeCompile` handles directly. |
| T2 | Depth precision | `logarithmicDepthBuffer: true`, near 0.3 m, far 30 km. | Reversed-Z needs `EXT_clip_control`, which isn't available everywhere. Log depth disables early-Z, so if fill rate becomes a problem we revisit. |
| T3 | Floating origin | Every top-level scene object is shifted on rebase (threshold 3 km, 1 m snap). Direction-only lights opt out with `userData.noRebase`. Data and saves use absolute coordinates. | Keeps GPU world-space values small for the wake shader and fog. |
| T4 | Post | `postprocessing` library: bloom (mipmap blur), vignette and ACES tone mapping merged into one pass on a half-float buffer. | One full-screen pass plus bloom mips is cheaper than three.js's separate passes. |
| T5 | Loop | Fixed 120 Hz simulation, render interpolation, frame clamp 0.25 s, substep cap 12. | Testable movement numbers; frame-rate independent. |
| T6 | District data | Typed TypeScript objects (no logic) under `src/data/`, built through `defineDistrict()`. | "Add data, not code" with compile-time checks. |
| T7 | Debug UI | `lil-gui`, loaded only with `?debug` (dynamic import). | Small; kept out of the shipping path. |
| T8 | Quality presets | low: pixel ratio ≤ 0.75, quarter-res bloom; medium: ≤ 1.0; high: ≤ 1.5 with 4× MSAA. Auto-detect is conservative. | Target is integrated GPU at 1080p; Retina displays would otherwise render 4× the pixels. |
| T9 | Free camera | A debug fly camera (WASD, Space up, C down, Shift fast), toggled with F under `?debug`. | Inspection without the player. |
| T10 | M0 reference field | Removed in M1; the test chamber replaces it. | One scene to maintain. |
| T11 | Collision | Capsule (radius 0.35, height 1.7) against one merged BVH of closed boxes; movement is sub-stepped so no step exceeds half the radius; a capsule found behind a face is pushed out along the face normal. Ground snap uses a ring of five rays under the foot. | No tunnelling at 70 m/s; reliable step edges. |
| D43 | Hosting | Every push to `master` runs the tests, builds and deploys `dist/` to GitHub Pages (`.github/workflows/pages.yml`). The build uses relative paths (`base: './'`), so it works under the repo's Pages subpath. Add `?debug` or `?seed=` to the Pages URL as usual. | Playtesting from other machines. |

## Movement v1: final tuning (tag `movement-v1`)

A snapshot of every movement setting in `src/tuning.ts` when movement was frozen at the `movement-v1` tag. Speeds are in m/s, distances in m, times in s and angles in degrees. Change `tuning.ts`, not this table. The table records what shipped.

### player, capsule, sim

| Setting | Value | Controls |
| --- | --- | --- |
| `player.height` | 1.7 | Capsule height of the wanderer. |
| `capsule.radius` | 0.35 | Capsule radius used for all collision. |
| `sim.hz` | 120 | Fixed physics step rate. |
| `sim.maxFrameDt` | 0.25 | Longest frame time fed to the sim after a stall or tab switch. |
| `sim.maxSubsteps` | 12 | Cap on physics steps per rendered frame. |

### grounded

| Setting | Value | Controls |
| --- | --- | --- |
| `walkSpeed` | 4.5 | Top walking speed. |
| `strideSpeed` | 7 | Top speed while holding stride. |
| `gravity` | 9.8 | Gravity everywhere off the rope and out of the glide. |
| `jumpHeight` | 1 | Height of a standing jump. |
| `stepUp` | 0.4 | Tallest ledge walked up without a jump. |
| `slopeLimitDeg` | 50 | Steepest slope that counts as ground. |
| `acceleration` | 28 | How fast walking speed changes toward the stick. |
| `snapDistance` | 0.3 | How far down the feet snap to stay on ground over bumps. |
| `stepProbeMargin` | 0.1 | Extra reach of the step-up probe. |
| `coyoteTime` | 0.12 | Grace time to jump after walking off an edge. |

### falling

| Setting | Value | Controls |
| --- | --- | --- |
| `terminalSpeed` | 100 | Fastest fall without the glider. |
| `airControl` | 4 | How much the stick steers a fall. |

### glide

| Setting | Value | Controls |
| --- | --- | --- |
| `unfurlTime` | 0.4 | Time for the sail to open. |
| `minSpeed` | 14 | Speed below which the sail stalls; also the floor used for turn rate. |
| `maxSpeed` | 95 | Top glide speed. |
| `cruiseSpeed` | 24 | Hands-off trim speed. |
| `cruiseSinkRate` | 1.6 | Sink rate at cruise (sets the glide ratio). |
| `pullUpEfficiency` | 0.95 | Share of speed turned into height when pulling up. |
| `highSpeedDrag` | 0.3 | Drag scale above cruise, so a dive's speed lasts. |
| `diveBoost` | 1.6 | Extra acceleration in a steep dive. |
| `diveBoostStartDeg` | 12 | Dive angle where the boost starts. |
| `diveBoostFullDeg` | 45 | Dive angle where the boost is full. |
| `overspeedBleedTime` | 2.5 | Time to bleed a terminal-speed entry down to `maxSpeed`. |
| `dragFadeDeg` | 6 | Climb angle over which drag fades out, so pull-ups trade speed for height cleanly. |
| `minimumAirspeed` | 4 | Floor on airspeed used by the glide model. |
| `bankLimitDeg` | 60 | Steepest bank. |
| `maxDivePitchDeg` | -70 | Steepest nose-down attitude. |
| `maxClimbPitchDeg` | 45 | Steepest nose-up attitude. |
| `pitchRateDeg` | 140 | How fast the nose follows pitch input. |
| `bankRateDeg` | 160 | How fast the bank follows roll input. |
| `mouseYawGain` | 1 | Mouse turn sensitivity while gliding. |
| `mousePitchGain` | 1 | Mouse pitch sensitivity while gliding. |
| `autoRollGain` | 0.35 | How much turning banks the sail by itself. |
| `stallLiftLoss` | 0.35 | Sink acceleration while stalled, as a share of gravity. |
| `stallMaxSink` | 7 | Fastest sink while stalled. |
| `stallSpeedGain` | 0.3 | Speed regained per second of stalled sag. |
| `stallRecoverySpeed` | 16 | Speed at which a stall ends. |
| `stallSinkRecoveryTime` | 0.25 | Time constant for stall sink to fade after recovery. |
| `stallWobbleDeg` | 6 | Sail wobble size while stalled (the only stall cue). |
| `stallWobbleHz` | 2.2 | Sail wobble rate while stalled. |
| `furlBelowSpeed` | 6 | Speed below which the sail folds and the player falls. |

### wall

| Setting | Value | Controls |
| --- | --- | --- |
| `maxNormalY` | 0.3 | Steepest surface that still counts as a wall. |
| `chestHeight` | 1 | Height of the wall probe on the body. |
| `runReach` | 0.9 | How close a wall must be to start a run. |
| `runMinSpeed` | 8 | Slowest speed that starts a wall run. |
| `runMinAlongShare` | 0.5 | Share of velocity that must run along the wall. |
| `runBoost` | 6 | Speed added when a run starts. |
| `runAcceleration` | 5 | Dive-like speed gain while running. |
| `runBrake` | 12 | Slowing when the stick pulls back. |
| `runMaxSpeed` | 65 | Top wall-run speed. |
| `runOverspeedBleed` | 8 | Bleed above `runMaxSpeed`. |
| `runStickTime` | 0.6 | Time with no gravity at the start of a run. |
| `runGravityMax` | 0.55 | Share of gravity by the end of a run. |
| `runMaxTime` | 3.5 | Longest wall run. |
| `runEntryRiseMax` | 6 | Upward speed kept when a run starts. |
| `runEntrySinkMax` | 3 | Downward speed kept when a run starts. |
| `runEndSpeed` | 6 | Speed below which a run ends. |
| `runCooldown` | 0.35 | Time before the same wall can be run again. |
| `jumpOut` | 8 | Push away from the wall on a wall jump. |
| `jumpUp` | 7 | Upward kick on a wall jump. |
| `rushMultiplier` | 1.7 | How strongly wall-run speed drives the wind and FOV rush. |
| `stickSpeed` | 2 | Speed pressing the body onto the wall. |
| `climbGrabTime` | 0.25 | Time facing a wall in the air before grabbing it. |
| `climbGrabMaxFallSpeed` | 14 | Fastest fall that can still grab a wall. |
| `climbReach` | 0.5 | How close a wall must be to grab it. |
| `climbSpeed` | 2.2 | Climbing speed. |
| `climbJumpOut` | 6 | Push away on a climb jump. |
| `climbJumpUp` | 4.5 | Upward kick on a climb jump. |
| `mantleReach` | 0.8 | How far over a ledge top the mantle checks. |
| `mantleProbeHeight` | 1.8 | Height above the hands probed for a ledge top. |

### landing

| Setting | Value | Controls |
| --- | --- | --- |
| `softLandingSpeed` | 12 | Fastest impact that lands cleanly; faster becomes a skid-roll. |
| `skidRollDuration` | 1.5 | Length of the skid-roll after a hard landing. |
| `skidDeceleration` | 10 | Slowing during the skid-roll. |

### updraft

| Setting | Value | Controls |
| --- | --- | --- |
| `speed` | [8, 14] | GDD reference range; the columns read their own speeds (22–28) from district data. |
| `edgeFalloff` | 0.35 | Share of the radius over which lift fades at the edge. |
| `topFade` | 0.3 | Share of the height over which lift fades at the top. |
| `motesPerColumn` | 220 | Rising motes drawn per column. |
| `moteSize` | 2.2 | Mote size. |
| `moteRise` | 0.6 | Mote rise speed as a share of the column speed. |

### grapple

| Setting | Value | Controls |
| --- | --- | --- |
| `range` | 160 | Longest shot. |
| `shotSpeed` | 420 | Speed of the hook in flight. |
| `retractSpeed` | 600 | Speed of a missed hook coming back. |
| `bodyAimAssist` | 4 | Aim forgiveness toward moving bodies. |
| `minRopeLength` | 4 | Shortest rope that reeling in reaches. |
| `handHeight` | 1.3 | Height of the rope hand on the body. |
| `cooldown` | 0.1 | Time between shots. |
| `kitePitchRateDeg` | 70 | Pitch rate of glide steering on the rope. |
| `kiteClimbRateDeg` | 6 | Hands-off climb of the flight path on the rope. |
| `reelSpeed` | 18 | Rope shortening speed while Shift is held. |
| `ropeKeep` | 0.95 | Speed kept when the rope swings the body round a fixed anchor. |
| `ropeKeepMinSpeed` | 2 | Speed below which the rope neither keeps speed nor pumps the swing. |
| `swingPump` | 7 | Speed gained per second while swinging down on a taut rope. |
| `tautSlack` | 0.3 | Slack under which the rope counts as taut. |
| `swingMaxAttachTime` | 0 | Time limit on a fixed anchor (0 = no limit). |
| `towPull` | 45 | Pull of a moving target on the rope. |
| `towStretch` | 6 | Stretch before a moving target's pull is full. |
| `towDamping` | 1.2 | Fade of velocity relative to a moving target. |
| `maxAttachTime` | 40 | Longest tow on a train or mover before the rope lets go. |
| `snapDistance` | 200 | Distance from a moving target at which the rope snaps. |
| `whaleMaxAttachTime` | 45 | Longest tow on a whale (M5). |
| `slingshotFraction` | 0.55 | Share of tow speed kept on release. |
| `slingshotLift` | 10 | Upward kick on release. |
| `slingshotDownward` | 0 | Share of the target's downward speed kept on release. |
| `releaseSpeedCap` | 100 | Fastest speed after release. |
| `glideReleaseSpeed` | 12 | Speed above which a release goes straight into a glide. |
| `shimmerRate` | 3 | Shimmer rate of the train car or mover the aim is on. |

### catch

| Setting | Value | Controls |
| --- | --- | --- |
| `fadeDuration` | 1.2 | Fade time of the soft catch. |
| `safeGroundContactTime` | 2 | How old a ground sample must be before the soft catch can return the player to it. |
| `safeTrailInterval` | 0.25 | How often a safe ground position is sampled. |
| `recoverHoldTime` | 3 | How long Recover is held to trigger a catch when stuck. |

### camera

| Setting | Value | Controls |
| --- | --- | --- |
| `fov` | 70 | Field of view at rest. |
| `fovMaxAtSpeed` | 98 | Field of view at full speed. |
| `fovFullSpeed` | 75 | Speed that reaches `fovMaxAtSpeed`. |
| `climbFovPerMs` | 0.25 | Field of view added per m/s of climb. |
| `climbFovMax` | 8 | Most field of view added by climbing. |
| `fovResponse` | 4 | How fast the field of view follows. |
| `near` | 0.3 | Near clip plane. |
| `far` | 30000 | Far clip plane. |
| `orbitDistance` | 4.5 | Camera distance on foot. |
| `flightChaseDistance` | 9 | Camera distance in flight. |
| `pitchLimit` | 1.5 | Steepest orbit pitch (radians). |
| `pivotHeight` | 1.5 | Height of the orbit pivot. |
| `chaseHeight` | 3.5 | Height of the chase camera above the player. |
| `chaseResponse` | 4 | How fast the chase camera follows. |
| `orbitResponse` | 25 | How fast the orbit camera follows. |
| `lookAhead` | 12 | How far ahead of the flight path the camera looks. |
| `collisionMargin` | 0.3 | Gap the camera keeps from scenery. |
| `minDistance` | 0.6 | Closest the camera gets when pushed in by scenery. |
| `fallExtraDistance` | 3 | Extra distance while falling. |
| `vistaDriftDelay` | 4 | Idle time before the camera drifts toward a vista. |
| `vistaDriftMaxDistance` | 25 | Farthest vista drift. |
| `vistaEdgeDrop` | 20 | Drop that marks an edge worth drifting toward. |
| `vistaEdgeRadius` | 6 | Radius searched for such an edge. |
| `vistaDriftSpeed` | 2 | Drift speed. |
| `vistaReturnSpeed` | 30 | Return speed when the player moves. |
| `edgeCheckInterval` | 0.5 | How often the edge search runs. |
