# Kickoff prompt for the new repo

Paste everything below the line into the first Claude session in the new repo.

---

We're rebuilding Goy Theft Auto from scratch. It's a browser-based, open-world multiplayer crime sandbox set in a fictional Miami. The goal is to make it look and feel as realistic as a browser game can.

**Read first:** `docs/HANDOFF.md`. It covers the world map, the full feature list (the major ideas to keep and reimagine; don't recreate them exactly), the assets, the realism targets, the known constraints, and the decision to rebuild. The old game is the reference implementation. Its code is in the GitHub repo BigOleHealz/crowd-sourced-game, and on my Mac at ~/workspace/crowd-sourced-game. Read it when you need exact behaviour, but don't copy its rendering approach. A rough sketch of the old map is in `reference/map/world-map.svg`, with the original layout files beside it. Use them for the big picture, then design the new map yourself.

**Goal.** Realistic visuals: real 3D models, PBR materials, image-based and dynamic lighting, soft shadows, a day-to-night cycle, and post-processing. No procedural boxes standing in for buildings or props in shipped art. Be honest about the browser ceiling. Tell me when a target isn't reachable, and propose the closest thing that is.

**Rules:**

1. **Reuse the existing assets.** Use the models, characters, songs and sounds in `assets/` (credits in `CREDITS.md`). Don't swap in new versions of things we already have, such as the palm trees, the cars or the characters, unless I ask. Only add new assets for things we don't have, and record each one's source and license in `CREDITS.md`.
2. **The server is authoritative.** Gameplay state lives on the server. Clients predict their own movement and reconcile smoothly. No rubber-banding, no visible snapbacks. Port the old game's multiplayer sync closely, because it's proven. Use its rules for heists, mini games, police heat and the economy as a starting point, and adjust them where the reimagined game needs it.
3. **Performance is a feature.** Hit the frame-rate and load-time targets in HANDOFF.md, with quality tiers from day one. No memory leaks: dispose of geometry, textures, audio and listeners when they unload, and keep memory flat over a long session. The production server has 0.5 CPU, so treat per-tick server cost as a hard budget.
4. **Tests.** Simulation and server logic get automated tests. Multiplayer sync gets an end-to-end test with real clients. Add a regression test with every bug fix. Add a performance check (frame time and memory) for the slice.
5. **Keep tokens lean.** Read code before you reach for screenshots or video. Run only the tests that failed while you fix them. Keep replies short and lead with the result.

**First deliverable: a plan, no game code yet.** Write `docs/PLAN.md` with:

- **Stack:** a recommended engine or renderer, language, build tool, networking, physics, asset pipeline (compression, LODs, streaming) and hosting. Give your reasons and the main alternative you rejected.
- **Architecture:** client, server and shared simulation, how state syncs, and how assets load and unload.
- **Milestones:** start with a realistic vertical slice of one district block. It should have walking, one drivable car, day and night lighting, two players in sync, and a frame-rate and memory check on a mid-range laptop and a phone. Then the rest of the game in order, porting gameplay systems as each one gets its setting.
- **Risks:** what could stop us reaching the realism targets, and the go or no-go check after the slice.

Then write `CLAUDE.md` with the commands, architecture, rules above, and conventions for future sessions. Stop there so I can review before any game code is written.
