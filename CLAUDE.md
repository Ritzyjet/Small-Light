# Small Light

Third-person exploration game for desktop web (Vite + TypeScript + Three.js). A small wanderer with a wooden glider wakes a vast dormant machine while following a lost child's chalk trail.

- Spec: `Small Light — Game Design Document.md` (the GDD). Read the relevant section before building a feature.
- Rulings where the GDD is silent or contradicts itself: `DECISIONS.md`. Add a row for every new choice.
- Every number used by code goes in `src/tuning.ts`. No magic numbers in code. District layout is data in `src/data/districts/` (D31).

## Pillars (all MUST)

1. **Awe through scale.** The player should always feel small. When fun and scale conflict, choose scale.
2. **Wake it up.** The core action is turning things on; every activation visibly changes the space.
3. **Show, don't tell.** Hint at everything, explain nothing. If it needs explaining, redesign it.
4. **Movement is joy.** Diving, gliding and borrowing momentum must feel great on their own.
5. **A small human thread.** One tender story (finding a lost child) runs through the enormity.

## Hard rules

- **No text.** No dialogue, readable writing, lore or UI sounds. Only the title card and pause menu have text; the first-use input glyph may show its key caption (D5).
- **No HUD.** Guidance is chalk marks, left objects and lit paths only.
- **No death.** Threats cost altitude, momentum or time. Falling out triggers the soft catch.
- Never build: combat, inventory, crafting, collectibles, achievements, map screens, difficulty settings, "level complete".
- All geometry is procedural with seeded randomness (`?seed=`). No imported art.

## The glide-trials branch

- On the `glide-trials` branch, `Small Light Glide Trials Design Document.md` (the trials doc) is the spec for the new mode, Glide Trials.
- The main GDD (`Small Light — Game Design Document1.1.md`) still covers shared movement: its section 4a applies wherever the trials doc is silent.
- Trials may show a HUD and text. The no-HUD and no-text hard rules above apply to the story game only.
- On this branch `npm run dev` opens Glide Trials in Lantern City (`?world=trials`); `?world=well` is the story game, `?world=trials-t1` the T1 course. Trials numbers live in `tuning.trials`, run code in `src/trials/`, the city generator, landmarks and ring placement in `src/city/`, tier data in `src/data/city/` (D106–D145).

## Milestones (GDD §14)

| | Scope |
| --- | --- |
| M0 | Scaffolding: renderer, loop, input, floating origin, debug panel, tuning file |
| M1 | Movement toy: walk, fall, glide, grapple, soft catch, camera in a test chamber |
| M1.5 | Environment rework: streamed superstructure with no floor or ceiling, height fog, deep draft, node beacons |
| M2 | Wake: nodes, color-wave shader, echoes, persistence |
| M3 | Dark Hull and Dormant Hall: early chalk, small door, first reveal |
| M4 | Foundry: bomber lines, platforms, updrafts, train tow |
| M5 | Life: whales, sponges, hunters |
| M6 | v1 slice polish: audio, trail maturity, performance |
| M7–M9 | Orchard Drums, Prism Rotor, Heart and ending |
| M10 | Final polish, accessibility, performance |

## Commands

- `npm run dev`: dev server (add `?debug` for the debug panel); the game starts in the Dark Hull, `?world=chamber` loads the streamed superstructure, `?world=range` the old movement-test box
- Glide Trials measurement (D142-D145): `?bench` flies a scripted camera through each tier and prints frame times; `?glyphs` shows the sign script's glyph sheet; the `?debug` panel's Glide Trials folder has the hue audit and restart timing
- `npm test`: Vitest (movement acceptance tests run headless on the real collision of the range fixture)
- `npm run typecheck`
