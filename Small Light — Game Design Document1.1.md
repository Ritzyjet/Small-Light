# Small Light — Game Design Document

*Version 1.1 (movement-v1 built) · Reader: an AI coding agent that will build the game · Target: desktop web (TypeScript + Three.js)*

## 0. How to read this document

- **Priority tags.** MUST = the game is wrong without it. SHOULD = build it unless it blocks a MUST. COULD = only after everything else is done.
- **Numbers are starting values.** Every number is a first guess to be tuned by feel. Put all of them in one `tuning.ts` file so they can be changed in one place.
- **Units.** 1 world unit = 1 meter. The player is 1.7 m tall.
- **Scale is an illusion.** The game must feel kilometers wide. It does not need to be kilometers wide. Use the tricks in section 5, not literal simulation.
- **No text in the world.** There is no dialogue, no readable writing, no lore text, no HUD. Story is told only by objects, light, motion and chalk marks.
- **Where this document is silent**, choose the option that best serves the pillars in section 1, and note the choice in `DECISIONS.md`.

## 1. Vision and pillars

**Pitch.** You are a small, silent wanderer with a hand-made wooden glider, searching for someone lost long ago inside an impossibly vast, ancient machine. The machine is dark and dormant. You wake it, piece by piece, and it answers in light, color and motion. The only guide is a trail of chalk marks left by the one you are looking for.

**Inspirations.** Firefly and Star Trek (lived-in, used, old technology), Children of Time (alien life on a scale that does not care about you). Feel references: Journey and Sky (glide and swell), Shadow of the Colossus (scale and silence).

**Pillars**

1. **Awe through scale (MUST).** The player should feel small and slightly suffocated by size, constantly. When forced to choose between a fun feature and a feeling of scale, choose scale.
2. **Wake it up (MUST).** The core action is turning things on. Every activation visibly changes the space: dark becomes vivid, shapes move, paths open.
3. **Show, don’t tell (MUST).** Hint at everything and explain nothing. If something needs explaining, redesign it so it doesn’t.
4. **Movement is joy (MUST).** Falling far for speed, then levelling out into a glide, and borrowing momentum from moving things, must feel great in isolation.
5. **A small human thread (MUST).** One tiny, tender story (finding a lost child) runs through the enormity as contrast.

**Anti-pillars (do not build):** combat, inventory, crafting, dialogue, lore text, collectible checklists, map screens, achievements, difficulty settings, a death state, a HUD, a “level complete” structure.

## 2. Experience arc

| Phase | Duration (first play) | Feeling | Beats |
| --- | --- | --- | --- |
| Dark Hull | 10–15 min | Claustrophobic, quiet, curious | Low corridors. First chalk marks. A small door opens onto a cavern. |
| Dormant Hall | 10 min | Awe | First activation. Color floods the space. First glimpse of a distant landmark. |
| The Foundry | 30–40 min | Rhythm, heat, absurdity | Machines still making bombers for nobody. First glider crossings. First grapple tow. |
| Orchard Drums | 30–40 min | Strangeness, wonder | Cylinders gone wild. Gravity shifts. Creatures that do not notice you. |
| Prism Rotor | 30–40 min | Vertigo, spectacle | Rotating glass rings. Huge voids. Vistas of everywhere you have been. |
| The Heart | 10–15 min | Quiet, warmth | Silence. The reunion. The pull-back. |

Full game target: 2–3 hours. **The v1 slice is Dark Hull, Dormant Hall and the Foundry (about 45–60 minutes).** See section 13.

## 3. Player character and the glider

- **Third person (MUST).** A small figure beside enormous things is the scale reference. First person is not used.
- **The wanderer.** Hooded, long weathered coat, a scarf that trails in the wind. Faceless from every normal camera angle. Low-poly figure built from primitives with procedural animation (leg swing, scarf as a simple verlet ribbon). No skeletal assets required.
- **Silent (MUST).** The player never speaks or emits UI text.
- **Age and identity are never stated.** Hint at a long search through wear only: patched coat, weathered hands, a much-repaired glider.
- **The glider (MUST).** Wood frame, canvas sail, hemp rope. It is stowed on the back while walking. It is the **only large wooden and canvas object in the structure**. It should look warm, fragile and handmade against metal and glow. The sail carries visible patches in different fabrics (decals, no textures required).
- **Human-made rule.** The only human-made visuals in the game are: the glider, the player’s clothing, the child’s chalk marks, and the objects the child left behind. Everything else is the ancient machine or alien life.

## 4. Movement specification

This is the first thing to build and tune (milestone M1).

**States (MUST):** Grounded, Falling, Gliding, Towed (grapple), Recovering (soft catch), Stumbled (creature hit).

**Grounded.**

- Walk speed 3.0 m/s. Deliberate, no sprint. SHOULD: hold Shift to “stride” at 4.5 m/s.
- Gravity 9.8 m/s². Jump height 1.0 m. Step up 0.4 m. Slope limit 50°.
- Camera orbits at 4.5 m. **Vista drift (SHOULD):** after 4 s standing still near an edge, the camera slowly pulls back (up to 25 m) so the player becomes tiny in frame. Any input cancels it.

**Falling.**

- Stepping off an edge enters Falling. Free-fall speed caps at 70 m/s.
- Wind audio and a slight FOV rise (70° → 85°) scale with speed.

**Unfurl and glide (MUST).**

- Press Space (gamepad A) while airborne to unfurl. Unfurling takes 0.4 s with a visible sail animation. Pressing again, or landing, furls it.
- **Energy model.** Altitude is stored energy. Diving converts height to speed. Pulling up converts speed back to height. Use an arcade model, not true aerodynamics:
  - Glide speed range 14–60 m/s. Cruise speed 18 m/s.
  - Cruise sink rate 1.2 m/s (glide ratio about 15:1).
  - Nose down accelerates toward 60 m/s. Nose up bleeds speed.
  - Pull-up converts speed to height at about 70% efficiency: gain ≈ 0.7 × (v² − 18²) / (2 × 9.8).
  - **Stalls are real but never a trap (see 4a).** Below 14 m/s the sail sags and speed rebuilds when the player dives or centers the stick. The player can never be stuck in a stall.
  - Bank limit 60°. Turn rate from bank angle. Auto-roll when yawing.
- **Landing.** Touching ground at under 12 m/s relative speed furls and walks on. Faster than that triggers a 1.5 s skid-roll. Never damage.

**Lift sources (MUST).** Updraft columns from vents, machine exhausts and the sponges’ exhale cycle: cylinder volumes with an upward velocity field (+8 to +14 m/s). They are visible as drifting particles and heat shimmer so the player can read them.

**Grapple (MUST).**

- Press right mouse or RT. Range 120 m. A cone of 12° around the view direction picks the nearest **tow-able** target. Candidates have a faint shimmer (no reticle, no HUD).
- Tow-able targets are **moving** things: trains on rails, whales, conveyor-borne loads. A few static anchors exist for swinging (COULD).
- While attached, the rope pulls the player to match the target’s velocity within 2 s. Hold the button to stay attached (max 20 s or 200 m range). Releasing keeps your velocity and adds 20% of the target’s speed as a bonus (capped at 60 m/s total). Cooldown 1.5 s.
- The rope is hemp cord. No UI.

**Soft catch (MUST).** There is no death. Falling below a district’s `catchAltitude`, or being flung out of bounds, triggers a 1.2 s fade and places the player at the last safe ground (stable contact for 2 s or more), with a gust effect.

**Stuck recovery (MUST).** Holding R for 3 s triggers the same catch. This is the only escape hatch.

**Camera (MUST).** Flight chase camera at 9 m behind with smooth lag. Camera never clips through scenery (raycast pull-in). Reduce-motion setting disables FOV change and vista drift.

**Controls.**

| Action | Keyboard / mouse | Gamepad |
| --- | --- | --- |
| Move / steer | WASD (flight: W dive, S pull up, A/D bank) | Left stick |
| Look / steer | Mouse (flight: X bank and yaw, Y pitch) | Right stick |
| Jump / unfurl | Space | A |
| Grapple | Right mouse | RT |
| Stride | Shift | LB |
| Recover | Hold R | Hold Y |
| Pause | Esc | Start |

**Interact:** hold E (gamepad X) to activate nodes (section 7).

## 4a. Movement as built (movement-v1)

**Status.** M0 and M1 are built and tagged `movement-v1`, and playtested three times. The numbers and rules in this section override the matching text in section 4 wherever they differ. The repo’s `src/tuning.ts` holds every live value and `DECISIONS.md` logs every ruling and its reason. If either differs from this document, they win and this section should be updated.

**Values that changed from the original spec**

| Setting | Original (section 4) | As built |
| --- | --- | --- |
| Walk speed | 3.0 m/s | 4.5 m/s |
| Stride speed | 4.5 m/s | 7 m/s |
| Glide cruise speed | 18 m/s | 24 m/s |
| Cruise sink rate | 1.2 m/s | 1.6 m/s (15:1 glide ratio kept) |
| Top glide speed | 60 m/s | 95 m/s, bled down over 2.5 s when entered faster |
| Free-fall cap | 70 m/s | 100 m/s |
| Pull-up efficiency | 70% | 95% |
| Pitch limits | not set | dive -70 deg, climb +45 deg, 140 deg/s |
| Field of view | 70 to 85 deg | 70 to 98 deg, full at 75 m/s, up to 8 deg more in a hard climb |
| Grapple range | 120 m | 160 m |
| Train attach limit | 20 s | 40 s (whales 45 s) |
| Release bonus | 20% of target speed | 55% of target speed plus 10 m/s up, capped at 100 m/s |
| Updrafts | +8 to +14 m/s | +22 to +28 m/s, 900 to 1500 m tall, 70 to 85 m wide |

**Dive boost.** Below a 12 deg dive the glide model is unchanged. From 12 to 45 deg, gravity’s pull along the path ramps to 1.6 times, so a long dive reaches top speed in about 2.6 s. Above cruise speed, drag grows only 30% as fast as speed squared, so dive and slingshot speed lasts.

**Stalls are real but never a trap.** Below 14 m/s the sail sags: up to 7 m/s of extra sink, a visible wing shudder, and recovery at 16 m/s. A stall never turns the glider or overrides the player’s held nose angle. Diving recovers within 3 s and a centered stick within 6 s. Holding the nose up only mushes downward. There is no death: a stall near the ground ends in a landing or a skid.

**Kite grapple (replaces the tow-only grapple).**

- Every press fires a visible rope. The hook flies at 420 m/s for up to 160 m and reels back if it hits nothing. Cooldown 0.1 s.
- It ties onto any static geometry, or onto a moving target (train car, mover) within 4 m of the hook.
- Flight on the rope is a glide: same mouse and keys, same chase camera, sail open. The rope only stops the wanderer getting farther than its length.
- Static anchor: going taut swings the flight around the anchor and keeps 95% of the speed the turn costs. Swinging down on a taut rope adds 7 m/s of speed per second. Shift reels in at 18 m/s. The rope never pays out.
- Moving target: the rope pulls at up to 45 m/s squared and the wanderer’s velocity relative to the target fades at 1.2 per second, so steering moves the wanderer around it like a kite.
- Letting go keeps all momentum and adds the release bonus above. Releasing slower than 12 m/s drops into a fall.
- The rope is heard, not shown in UI: a whoosh when thrown, a thump and creak on tie-on, a pluck on release, and a hum while taut that rises with speed.
- The aim is a small warm ring and dot lying on the surface under the view’s center, shown only while something is in reach. It is part of the world, not a HUD. Moving targets shimmer.

**Wall run and climb (new states).**

- Wall run: falling or gliding within 0.9 m of a wall at 8 m/s or faster, moving along it. Speed builds like a dive (+6 m/s squared, more with W), capped at 65 m/s. Gravity is off for 0.6 s, then builds to 0.55 g by 3.5 s, when the run ends. Wind, speed streaks and field of view treat a run as 1.7 times its speed. Space kicks off the wall.
- Climb: pressing into a wall that rises past the chest for 0.25 s grabs it. Climbing moves at 2.2 m/s, Space pushes off, and climbing past a top edge pulls up onto walkable ground. There is no stamina; slowness is the limit.

**Camera.** Chase camera 9 m behind the velocity and 3.5 m up, with no roll. While falling, the orbit camera stays under mouse control. Vista drift is as specified.

**Sound as built.** The first audio is procedural wind whose loudness and pitch follow airspeed, with a low swell under climbs, starting on the title click. Rope sounds are listed above. All world sound, no UI sounds.

**Pause menu.** Esc or Start pauses. It holds Resume, volume, mouse sensitivity, invert Y, reduce motion, quality, restart (with confirm) and a controls table. The pause menu and the single first-use key glyph (which may show its key caption, such as E or Space) are the only places text appears in the game.

**Test chamber as built.** The movement test world is a dense, vertical space, not an open one.

- Obstacles: 120 pillars, 55 fins, 14 weave clusters, 180 hanging cables, 34 stepped mesas up to about 650 m, 60 floating islands, 30 blocks hanging from the fog. Four ringed flight lines (two easy and wide, two tight) are kept clear of obstacles. Rings only mark lines; nothing counts them.
- A 1500 m spire with balconies every 150 m and an updraft at its corner, girders, swinging pendulum weights, and barges circling the updrafts.
- Fourteen updrafts and six trains. The coaster loop is a closed spline about 15 km long (3.3 minutes a lap) with a 460 m drop; speed follows height from 30 m/s over crests to 90 m/s at the bottom.
- Everything is seeded and deterministic (`?seed=`). The seed changes procedural detail only. Layout, nodes, trails and collision stay fixed.

**Technical decisions as built.** Three.js WebGL 2 renderer (not WebGPU), logarithmic depth buffer, floating origin with a 3 km rebase threshold, the `postprocessing` library for bloom, vignette and tone mapping in one pass, a fixed 120 Hz simulation, and capsule collision against one merged BVH. A backtick debug panel gives a control for every tuning value and a button that copies the values. Every push runs tests, builds and deploys to GitHub Pages for playtesting from other machines.

## 5. World structure and scale

**Principle: one continuous structure, not five levels.** Districts are regions of a single place that the player can see across. No district is ever “cleared” and left behind.

**Layout.** The structure is organized around a vast central interior (“the Well”, 8–10 km across, visually). Districts hang on its walls, rings and floors. Because it is open, the player sees where they will go long before they get there.

**Scale techniques (MUST implement the first six):**

1. **Far landmarks.** Each district defines landmarks visible from earlier districts: a turning ring, a pale spire, a vast unlit lamp. They are impostors (billboards or low-poly shells) with heavy atmospheric haze. Landmarks are visible from far earlier than the player can reach them.
2. **Echoes.** Activating a node triggers delayed responses in distant props: lights ripple outward, far machinery shifts. The delay is proportional to distance. The player sees that the world is much larger than their effect on it.
3. **Unreachable vistas.** Some vistas are only vistas. At least 30% of the visible structure at any time cannot be reached.
4. **Long transit.** Lifts (45–90 s), rail rides (60–120 s) and glides (60 s or more) with nothing to do but look. Travel time should exceed activity time.
5. **Atmospheric depth.** Strong exponential fog with a tinted horizon, layered haze bands, and huge repeated forms (columns, ribs, ducts) that make distance readable.
6. **Ceilings that are lost.** Ceilings at 800–3000 m are hidden by fog and darkness. They are never rendered as detailed geometry.
7. **Revisiting (SHOULD).** Districts have `dormant`, `stirring` and `awake` states with different geometry (rotors turned, doors open). Returning shows spaces transformed.

**Thresholds.** Districts connect through small doors, narrow tunnels and long lifts. These are the loading boundaries. There are **no loading screens**. Unload the previous district’s detail while the player is in a threshold lasting 20 s or longer.

**Contrast rule.** Every big reveal is preceded by a tight, dim space: small door, then cavern. Alternate compression and release.

## 6. Districts

Each district has a palette (dormant and awake), a signature shape, a signature mechanic and a distant landmark.

**D1 — The Dark Hull (v1 slice).**

- Dormant: indigo-black with a single cyan rim light. Corridors 2.2 m high, doors 1.0 × 1.8 m, pipes, vents.
- Awake: not applicable. This area never fully wakes. It is the compression.
- Mechanic: walking, reading chalk marks, the first small door.
- Ends at the Dormant Hall.

**D1b — The Dormant Hall (v1 slice).**

- A cavern about 600 m across with a lost ceiling. Dormant: indigo and charcoal. Awake: amber and rose gold (the feeling of dawn).
- Mechanic: the first activation (a lamp-spine beacon). Color wave expands across the whole hall. Three exits visible as lit paths.
- Landmark: a faint turning ring far away (the Prism Rotor).

**D2 — The Foundry (v1 slice).**

- Dormant: charcoal. Awake: ember orange, sodium yellow, rust red, white-hot accents.
- Scale: a hall about 2 km long with a 500 m tall hangar.
- Fiction: **factories still making bombers for no one.** Assembly lines turn out identical bomber-shaped hulls that ride rails to vast doors, which open over a dark drop, and the hulls fall away into the void. Elsewhere, hangars hold thousands of identical, dust-free bombers in rows. No people, no wreckage, no explanation.
- Mechanics: moving platforms, timed machinery, heat updrafts, the first train tow, the first glide crossings.
- Landmarks: a pale spire (the Heart) very far away and, higher up, a vast unlit lamp.

**D3 — The Orchard Drums.**

- Cold teal, jade, bioluminescent green, deep blue.
- Three cylinders, each about 1.5 km across and 6 km long, overgrown with alien plant life.
- Mechanic: gravity shifts. Zones flip gravity or go weightless, and the player moves across walls and ceilings.
- Creatures live here (section 8).

**D4 — The Prism Rotor.**

- Glass, white and refracted spectrum, caustics.
- Giant rotating rings about 3 km across. Activating a node turns a ring and brings a new doorway into reach. This is the “kaleidoscope” district.
- Mechanic: long glides across voids; rotation puzzles read from a distance.
- Late in this district the player can see the whole Well, with every earlier district visible.

**D5 — The Heart.**

- Soft warm white and pale gold. Low saturation, deliberate rest after maximum color.
- A small space, roughly 300 m across, at the center of everything. Almost silent.
- See section 10 for the reunion.

## 7. The activation system (core loop)

**Loop:** see a dark place, find the way to wake it, wake it, watch it change, follow the change to the next place.

**Node types (MUST):** Beacon (lights), Valve (flows, updrafts), Rail switch (moves trains), Hatch (doors and lifts), Rotor (turns rings, D4 only).

**Activation (MUST).** The player stands at a node and holds Interact (E / X) for 1.2 s (a slow, tactile moment: the node hums up). Then:

1. A **color wave** expands outward from the node at 80 m/s to the node’s `wakeRadius`.
2. Linked machinery starts, doors open, lights rise.
3. **Echoes** fire in distant props with delays proportional to distance.
4. The node’s state is saved.

**Wake rendering (MUST).** Dormant geometry renders near-monochrome and dim. The wake wave restores saturation and emissive color. Implementation: up to 24 “wake volumes” (center, radius, start time) near the camera are uploaded as uniforms, sorted on the CPU every 0.5 s. The shader computes `wake = max over volumes of smoothstep(...)` and mixes a desaturated look with the full-color look. Persistence: every prop carries a wakeGroup (its node ID). When a wave has fully passed a prop (timed on the CPU), set that prop’s awake flag. The shader treats a prop as awake if its flag is set or a nearby wave covers it, so far-away awake regions never fall back to dormant when they drop out of the nearest 24 volumes.

**Accessibility.** The wave must never cause more than 3 luminance flashes per second. Use a soft ramp with bloom, not a flash.

**Persistence (MUST).** Save activated node IDs and the last safe position to `localStorage` in try/catch, tolerating storage that is empty or unavailable. On load, awake regions start awake with no wave.

## 8. Life: the creatures

A spectrum from threatening to uncaring. **Rule: threat costs altitude, momentum or time. It never kills.** Creatures never look at the player and are never explained.

| Creature | Disposition | Size | Behavior | Gameplay role |
| --- | --- | --- | --- | --- |
| Sky-whale | Ambivalent | 300–800 m long | Drifts on a spline loop at 6–12 m/s. If grappled for over 30 s it shudders and shakes you loose. 2–4 per large cavern. | Long tow transport. Moving landmark. |
| Filter sponge | Uncaring | 100–400 m | Cycles every 40–70 s: inhale 12 s (suction within 150 m), hold, exhale 15 s (updraft column 40 m radius, +14 m/s up to 120 m). | Timed lift. If you enter the intake you are swept through a scripted 5 s journey and spat out at its vent. |
| Light hunter | Threatening | 3–12 m, flocks of 6–20 | Drawn to color and recent activations. Speed up to 50 m/s. Chases, then bumps at most once every 4 s. | A bump gives knockback, 40% speed loss, and a 1.5 s glider flutter (lift −50%). They lose interest after 20 s of no activity or when you enter a threshold. |
| Glow-plankton | Neutral | tiny | Particle clouds that light up in your wake. | Beauty. Also marks air currents. |

The v1 slice MUST include whales and sponges, and SHOULD include hunters. Simple steering behaviors and splines are enough. Creatures are procedural shapes (smooth lofted bodies, fins, tendrils) with slow, large-scale animation.

## 9. Visual direction

- **Stylized, not realistic (MUST).** Bold silhouettes, big simple forms (rings, spires, arches, ribs, tubes), strong color fields. Surface detail is secondary.
- **Dark until woken (MUST).** Every district starts nearly monochrome, and the wake wave brings color. The contrast between the two states is the game’s signature image.
- **Light.** Mostly emissive strips and panels plus bloom. Use few real lights. **No dynamic shadows**, except a soft blob contact shadow under the player.
- **Viewpoint as a tool.** Use framing deliberately: low doorways opening on vast space, balconies facing a far ring, scripted camera pull-backs.
- **Post-processing:** bloom (MUST), fog tint grading (MUST), subtle vignette (SHOULD), film grain (COULD).
- **Human-made exceptions.** Chalk is near-white and desaturated, and stays visible even in full color. The glider and rope are warm browns and cream.
- **Machine glyphs.** Machines may carry invented decorative symbols. They are never translated and never letters.
- **Assets.** All geometry is generated procedurally from parametric primitives with seeded randomness (`?seed=` parameter for determinism). No imported art assets are required.

**Visibility floor (MUST).** Dormant spaces are dim and moody but always readable. Playtest 1 found a purely dark dormant state unplayable. A dormant space must show the shape of the whole room, its edges, hazards and updrafts without squinting. Built with: ambient and hemisphere fill, one cool key light, a fresnel rim on every big form, dark-blue fog (never black), a soft warm light following the wanderer, glowing strips on cliff lips and chasm edges, and a faint warm glow on trains. The wake wave still supplies the vivid change by adding saturation and emissive glow that dormant things hold back. All values live in `tuning.lighting`.

## 10. The human thread: chalk, objects, reunion

**Chalk trail (MUST).** The child left marks along the route, placed in data as splines with mark entries.

- **Maturity gradient (MUST).** Every mark has a maturity value `m` from 0 to 1 based on its distance along the trail. Early marks (`m≈0`) look like a young child’s: wobbly suns, stick figures, scrawled arrows, large and uneven. Late marks (`m≈1`) look like an adult’s: steady lines, confident arrows, small careful maps, tally marks, pictograms of places. Procedural generation: line jitter lerps from 8 px to 0.5 px, stroke-width variance falls, shape complexity rises. Render as canvas-generated decals or sprites.
- The player is never told how much time has passed. They feel it.
- **No letters or words.** Only pictograms, arrows, tallies and drawings.
- Mark density: one visible mark every 30–80 m along the main route, with at least one at every branching point, pointing the way.

**Left things (MUST).** Objects the child dropped or left along the way: a toy, a boot, a cup, a lantern, a coil of rope. One every 40–120 m, never in piles. They age with the trail: small and childlike early, practical and built-up late.

**Camps (SHOULD).** 3–5 small camps (a blanket, a lantern, drawings on a wall). Later camps look more lived-in and more adult.

**Ending: the reunion (MUST).**

- Player glides into the Heart. Near the center is a small camp whose walls are covered in chalk drawings of the whole structure.
- An adult stands there. **The child is now a grown adult, exact age unspecified.** The figure must read clearly as an adult, with no child-like proportions.
- As the player approaches within 6 m, controls ease out. The adult turns, sees the glider and takes a step. There is no dialogue and no cutscene text. A single gesture: the adult holds out a piece of chalk, or draws a small sun on the glider’s sail.
- The one recognizable link between past and present is an object the player has seen early in the trail, which the adult still carries.
- **Final shot:** the camera pulls back through the Heart and out, past every district, until the entire structure is visible and the two figures are invisible. The great unlit lamp (a landmark seen from D2) glows. A single audio swell. Fade to the title.
- Theme: *small lives inside enormous things.*

## 11. Audio direction: silence and swell

- **Silence is a feature (MUST).** Dormant spaces are almost silent: very low room tone (about −40 dB), distant creaks, the player’s footsteps and breath.
- **Swells (MUST).** Rare, large musical moments: the first color wave, a major vista reveal, a long glide start, a grapple release at speed, the reunion. Target no more than one swell per 3 minutes, never overlapping.
- **Layers.** Per-district drone that opens up as `wake` rises. Wind in flight scaled by speed. Machinery rhythm in the Foundry. Chalk scratch when a mark first comes into view (very quiet).
- **Implementation.** Web Audio, synthesized (pads, filtered noise, simple sequenced swells). Samples are optional (COULD). Audio starts after the first click on the title card.
- **No dialogue, no vocals, no UI sounds.**

## 12. Guidance, UI and settings

- **No HUD (MUST).** Guidance is the chalk trail, left objects, and lit paths from activated nodes.
- **Title card.** The title “Small Light” and one action (Begin/Continue). Nothing else.
- **Pause (Esc).** Resume, volume (master, music), mouse sensitivity, invert Y, reduce motion, controls display (icons), restart. This is the only real UI text in the game.
- **Accessibility.** Guidance must not rely on color alone: chalk is white, with shape and luminance. Reduce-motion option. Bounded flashing. Rebindable keys (COULD).

**Teaching without text (MUST).** Controls are taught by level design, not prompts. The first drop has a chalk drawing of a sail beside it. The first gap has a chalk arrow across it. SHOULD: a small input-glyph icon (a key or button shape, no words) may appear near the player the first time an action becomes available and fades after use. This is the only on-screen guidance besides the pause menu.

## 13. Technical specification

- **Stack (MUST).** Vite, TypeScript, Three.js (latest stable at build time, version pinned in the lockfile). Target Chrome, Firefox and Safari desktop. Keyboard and mouse with Pointer Lock, plus the Gamepad API.
- **Physics.** Custom character and glider code. SHOULD use `three-mesh-bvh` for static collision queries. No heavy physics engine.
- **Precision (MUST).** World extents reach about 20 km. Use a floating origin (rebase when the player is more than 3 km from the origin) and either a logarithmic depth buffer or reversed-Z. Camera near plane 0.3 m, far plane 30,000 m.
- **Architecture.** Modules: `core` (loop, input, camera, save), `player` (movement states, glider, grapple), `world` (district loader, thresholds, streaming), `wake` (volumes, shader patch, echoes), `life` (creatures, steering), `trail` (chalk, objects, camps), `audio`, `render` (post, fog, materials), `debug`.
- **Data-driven districts (MUST).** Each district is a data file: palettes, parametric structure definitions, nodes (type, wake radius, echo targets), trail splines, landmarks, creature volumes, thresholds, `catchAltitude`. **Adding a district should mean adding data, not code.**
- **Performance (MUST).** 60 fps on a mid-range laptop integrated GPU at 1080p (floor 30 fps). Under 800 draw calls. Use instancing for repeated forms, level of detail, impostors for far structure, frustum culling. Quality presets: low, medium, high.
- **Debug (MUST).** `?debug` shows frame time and a panel to teleport to any district, set `wake` per district, toggle fog, spawn creatures, and set the seed.
- **Determinism.** Seeded random everywhere; same seed, same world.

## 14. Build plan and acceptance criteria

| Milestone | Scope | Acceptance criteria |
| --- | --- | --- |
| M0 Scaffolding | Renderer, loop, input, floating origin, debug panel, tuning file | Stable at 60 fps in an empty scene. Origin rebasing is invisible. |
| M1 **Movement toy** | One huge test chamber (cliff, updrafts, a moving train). Walk, fall, unfurl, glide, grapple, soft catch, camera | From a 300 m dive the player reaches at least 55 m/s. Pulling up gains at least 90 m. A cruise glide from 300 m travels at least 4,000 m. Stalls are never a trap: diving recovers within 3 s, a centered stick within 6 s, and a stall never reorients the glider. Grappling a train and releasing exceeds the unassisted speed. Recovery works from every out-of-bounds case. |
| M2 Wake | Nodes, color wave shader, echoes, persistence | Wave reaches `wakeRadius` smoothly. Never more than 3 flashes/s. Reload keeps activations. 24 wake volumes cost under 1 ms per frame. |
| M3 Hull and Hall | D1 and D1b, trail early marks, small door, first reveal | Door to cavern reveal works with no load screen. First activation is satisfying. Chalk marks are visible and read as a child’s. |
| M4 Foundry | D2 with bomber lines, platforms, updrafts, train tow | Bomber line loops forever. Traversing the hall takes at least 3 min of glide and walking. |
| M5 Life | Whales, sponges, hunters | Whale tow works end to end. Sponge cycle is readable. Hunters can disrupt but never trap the player. |
| M6 **v1 slice polish** | Audio, trail maturity, performance pass | 45–60 minutes of play from start to the Foundry exit, ending on a lift rising toward the Orchard Drums with a first glimpse of them. Silence and swell implemented. 60 fps on target hardware. |
| M7–M9 | D3, D4, D5 and ending | Gravity shifts, rotors, reunion and pull-back all work. |
| M10 | Final polish, accessibility, performance | All MUSTs pass. |

## 15. Scope

**In scope:** everything marked MUST in this document.

**Out of scope:** combat, inventory, crafting, dialogue, lore text, voice acting, multiplayer, mobile and touch, VR, infinite procedural worlds, collectibles, achievements, a map screen, difficulty settings, localization.

## 16. Assumptions and open questions

The build agent should proceed on the defaults and keep these configurable:

- **Age of the reunited child.** Default: an adult of unspecified age. Player age is never stated. Keep the adult model swappable.
- **Hunters in v1.** Default: include if time allows (SHOULD).
- **Final district order and exact running time.** Default: as in section 2.
- **Title.** Working title *Small Light*.
