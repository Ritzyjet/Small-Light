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
| D14 | Wake flags with instancing | The awake flag is stored per instance (instanced attribute), not per mesh. | Most repeated geometry is instanced. |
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
| D40 | Grapple | Every press fires a visible rope. Its tip flies straight through the world at 420 m/s from where it was fired, up to 160 m, and reels back if it hits nothing. It ties onto any static geometry, or onto a train car passing within 4 m of it. Aim goes to whatever is under the view's center; there is no cone and no line-of-sight rule. Cooldown is 0.1 s. On a static anchor the rope is an inextensible pendulum under full gravity: W reels in, S lets out, A/D push across the swing. On a moving target the rope drags the player to the car's velocity in about 0.8 s, follows its direction changes, and reels in to 25 m. Letting go keeps the momentum exactly; from a moving target it adds 55% of the car's current velocity plus 10 m/s upward (the slingshot), capped at 100 m/s. The car's downward velocity is not added, so letting go mid-drop never throws you down. Releasing slower than 12 m/s drops into a fall, where Space unfurls. | Playtest: grapple anything, swing, slingshot. Supersedes the 12° cone (D21), the 120 m range (D7) and the old tow details (D26). The 200 m snap on moving targets stays. Supersedes the GDD's "tow-able targets are moving things". |
| D41 | Real stalls | No stall protection. Below 14 m/s the sail stalls until airspeed is back above 20 m/s. While stalled, lift drains away (up to 18 m/s of extra sink at 0.7 g), the nose falls whatever the input (−40° neutral, −65° diving, −18° holding back, which is a slow mush), and the wings wobble. Diving recovers within 3 s, a centered stick within 6 s, losing under 150 m. These replace the M1 "no stalls" criterion in the tests. No death: a stall near the ground ends in a landing or skid. | Playtest: an actual stall the player can cause and fly out of. Departs from GDD 4 and the M1 "no stalls" row. |
| D42 | Train attach limit | 40 s (the GDD says 20 s), so a ride can last from the lift hill to the bottom of the drop. | At 20 s the tow usually let go on the climb, before the slingshot. |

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
