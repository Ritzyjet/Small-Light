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
| D7 | Grapple range | 120 m is the range to attach; the rope snaps beyond 200 m. | "Max 20 s or 200 m range" was ambiguous. |
| D8 | Grapple from the ground | Allowed from any state; being pulled off the ground unfurls automatically. | Unspecified. |
| D9 | Trains and "unassisted speed" | Trains run at 25–45 m/s. "Unassisted speed" in M1 acceptance means the 18 m/s cruise. | Neither was defined. |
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
| T9 | M0 controller | A debug fly camera (WASD, Space up, C down, Shift fast) stands in until the player exists in M1. | M0 has no player. |
