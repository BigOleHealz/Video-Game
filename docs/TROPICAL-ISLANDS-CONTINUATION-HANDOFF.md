# Tropical islands continuation handoff

Updated 2026-12-05. This is a checkpoint for a new lead integrator, not a claim that the islands are complete. The user's kickoff request controls the task; `TROPICAL-ISLANDS-ORCHESTRATION-HANDOFF.md` is the requested task graph.

## Objective and boundaries

Finish three realistic, playable islands north of the planned fixed Isla bridge and west of the protected cruise channel: Palm Cay with the complete Sunbreak coastal cave network, Mangrove Key, and Turtle Rocks. Preserve existing city, airport, bridge, channel, and old-map behavior. Keep the channel 200 m wide, 15 m deep, and with 80 m air clearance. Meet the Low/Medium, first-download, resource-revisit, and 16-bot server gates in the task graph using measurements. The separate Blackwater deep caves are outside this scope. Do not merge or deploy without a later user instruction.

## Worktrees and branch

- Island implementation: `/private/tmp/tropical-islands`, branch `codex/tropical-islands`; baseline implementation commit `d17d7a8`, followed by these handoff docs. It tracks `fork/codex/tropical-islands`, published at <https://github.com/BigOleHealz/Video-Game/tree/codex/tropical-islands>. The code tree at `d17d7a8` is identical to the earlier local `4b1675a`; the 24 unpublished feature commits were rewritten only to use Matt's GitHub no-reply email after a privacy rejection.
- `fork` is writable `BigOleHealz/Video-Game`; `origin` is `Nobyar/Video-Game` and the connected account has no push permission there. Confirm the intended PR base and its current history before creating the final PR. No PR exists yet.
- Main checkout: `/Users/bigolehealz/workspace/brother-gta`, based on `f38d9a8` when this branch began. It has unrelated changes and untracked planning files; preserve them. The worktree has untracked `AGENTS.md` and `node_modules` setup entries; do not stage them.
- Bridge owner: `/private/tmp/airport-south-rotation`, branch `codex/isla-larga-long-highway`, HEAD `e4a931d` with **44 dirty paths** on 2026-12-05. Treat it as read-only. Do not edit, clean, reset, commit, or merge that worktree.

## Read first

1. `/Users/bigolehealz/workspace/brother-gta/AGENTS.md` and this repository's `docs/TROPICAL-ISLANDS.md`.
2. `docs/TROPICAL-ISLANDS-ORCHESTRATION-HANDOFF.md` and `docs/tropical-islands-survey.md` in the island worktree. The survey records source inventory, candidate clearance boxes, baseline commands and results, implementation decisions, and all remaining gates.
3. `/Users/bigolehealz/workspace/brother-gta/output/eastern-islands-map.html` for orientation only.
4. The bridge owner's `docs/ISLANDS-MAP-HANDOFF.md`, `docs/ISLA-BRIDGE-SPEC.md`, `docs/ISLANDS-SPEC.md`, and final owning source in `packages/shared/src/world/isla-larga.ts`, `bridge.ts`, `water.ts`, and `world/airport-interchange.ts`. Source and passing route checks outrank the drawing.

## Implemented and owned

- The lead owns shared `coast-polygon`, `coast-mesh`, `coast-route`, `coast-apron`, `coast-clearance`, `coast-landing`, and `tropical-island` contracts; shared water, physics, swim, server cache and client shore, ground, water, and map hooks. Polygon geometry, one terrain-height function, cutouts, aprons, and translated local plans feed render and collision. Old rectangular lands retain their previous path. Client prediction retains the near coast mesh for rendering; the server does not keep a second array copy.
- The three direct workers have completed their bounded local modules, and the lead reviewed and cherry-picked them. Palm owns `packages/shared/src/world/palm-cay.ts`, `packages/shared/src/sunbreak-caves.ts`, and matching `packages/client/src/islands/` views/tests. Mangrove owns `world/mangrove-key.ts` and its view/tests. Turtle owns `world/turtle-rocks.ts` and its view/tests. Do not restart those builds or let workers edit central integration files.
- Palm has a 400–550 m route, safe cove landing, two dry cave exits, an accessible sea mouth, skylit chamber, separate grotto, and an opt-in dry cache. Mangrove has a 348 m dry loop, root-channel notches, and streamed/cullable foliage. Turtle has a 156 m route and three collider-matched tide pools. Local route, cave, landing, water, render/collision, map-symbol, and cache tests are in the branch.
- `BlockLayout.islandPois` and `dryCaches` are opt-in hooks. **No actual island land, views, POIs, or cache are registered in the final world layout yet.** Candidate boxes in the survey are not final footprints. No integrated game screenshots exist.

## Evidence and limits

- Baseline is a disposable snapshot of the *dirty bridge branch*, not a final expansion target. Low spawn was 249 draws / 693,876 triangles at noon, 11.03 MB first download; Medium was 543 draws / 2,356,425 triangles at noon, 14.78 MB first download. The bridge baseline's world plus worst traffic already exceeded its 800k triangle gate. A 16-bot, 20-second local server run measured 1.884 ms mean tick, 4.22 ms p99, and 688.5 MB RSS; this RSS includes bot clients, so it is not service-only. SwiftShader timings do not establish physical GPU frame budgets. See the survey for the six expansion views and exact caveats.
- Local coast meshes: Palm 37,623 near / 1,560 far triangles; Mangrove 19,264 / 664; Turtle 8,624 / 348. The three retained near vertex/index arrays total about 1.2 MB before runtime overhead. One Palm near mesh build took about 204 ms; wrapping the cached physics arrays for the render view took 7.4 ms in a local probe. Worker Low detail costs are recorded in the survey. These are not integrated GPU, download, or 30-minute revisit measurements.
- Latest verification: monorepo typecheck and lint pass; production client build passes; focused coast tests pass 9/9. The 500-file serial suite passed 496 files / 3,440 tests but four unrelated tests hit its 20-second timeout with no assertion mismatch. Those four files then passed 38/38 together in 7.97 seconds. Do not call the full-suite run green. Earlier focused simulation tests passed the sea-mouth-to-dry-ledge-and-back route, both dry exits in both directions, and the cache's claim/respawn.

## Next integration sequence

1. Recheck the bridge branch and wait for a **stable committed** bridge/interchange/channel target with clearance route checks. Until then, keep every island offset provisional and the bridge worktree read-only. Coordinate-independent fixes may continue on the island branch.
2. Inspect the committed target's actual geometry and tests; update the island branch against that target using a repository-permitted method (do not merge main into a feature branch). Review resulting diff and history so already-merged features survive. Remeasure the expansion-only baseline if the bridge changed.
3. Choose exact offsets and validate every coast polygon, 45 m maximum apron, shoal, walking/boat route, airport and pier separation, shelf boundary, full cruise-channel reserve and approaches, 200 m width, 15 m depth, and 80 m air clearance. Only then register lands, views, `islandPois`, and Palm's dry cache. Update the island spec and 2D map to the actual geometry.
4. Run three-island Jet Ski and RIB approach/turn/stop/reboard/return, cave sea and dry routes by day and night, camera/roof/ground seams, two-client travel and late join, companion, respawn, room teardown, old-map regression, and 30-minute unload/revisit. Capture real screenshots.
5. Compare measured Low/Medium draws, triangles, physical GPU frame times, first download, memory/revisit, and 16-bot server metrics against the committed expansion baseline and task-graph budgets. Resolve failures, run the required typecheck/lint/test/build/e2e gates, then open a reviewable PR from the writable fork. Include screenshots, numbers, commits, and material limitations. Do not merge or deploy.

Give concise milestone checkpoints with decisions, changed files, checks, measured performance, blockers, and next work.
