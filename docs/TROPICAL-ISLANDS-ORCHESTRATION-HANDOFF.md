# Tropical islands — orchestrator handoff

**Prepared:** 2026-12-04. **Status:** implementation handoff; no island game code has been built. The three island positions and the 2D drawing are proposals until the long fixed Isla bridge is integrated and its final constants are checked.

## Mission and inputs

Build three realistic, playable islands **north of the planned Isla bridge and west of the protected cruise channel**, following [the island spec](TROPICAL-ISLANDS.md). Palm Cay is the lush Sunbreak Caves destination; Mangrove Key is a sheltered root-channel walk; Turtle Rocks is a small tide-pool and snorkel stop. Use [the 2D plan](../output/eastern-islands-map.html) for orientation, not as exact coast vertices. The root [AGENTS.md](../AGENTS.md) sets the realism-without-performance-regression direction.

The bridge owner is still working in `/private/tmp/airport-south-rotation` on `codex/isla-larga-long-highway`. Its [map handoff](/private/tmp/airport-south-rotation/docs/ISLANDS-MAP-HANDOFF.md), [bridge spec](/private/tmp/airport-south-rotation/docs/ISLA-BRIDGE-SPEC.md), and [scenery gates](/private/tmp/airport-south-rotation/docs/ISLANDS-SPEC.md) describe the proposed crossing. **That worktree currently has extensive uncommitted changes. Read it; do not edit, clean, reset, commit, or merge it as part of island work.** Before committing to island coordinates, inspect the final shared source in `packages/shared/src/world/isla-larga.ts`, `bridge.ts`, `water.ts`, and `world/airport-interchange.ts`. Source code and passing route tests outrank the proposal drawing.

The present main checkout is `/Users/bigolehealz/workspace/brother-gta`. As prepared, `AGENTS.md`, `docs/TROPICAL-ISLANDS.md`, `output/eastern-islands-map.html`, and this handoff are local/untracked; unrelated `assets/ktx2-cache` edits are already present. A new worktree will **not** automatically contain untracked documents. Read these absolute paths first, then copy the approved planning docs into the island feature worktree if they need to travel with its PR. Preserve unrelated files.

## Coordination model

One lead agent is the orchestrator and final integrator. It owns the task graph, the shared polygon/terrain/water contract, central registries, branch history, integration tests, performance evidence, and final PR. It may run **up to three direct subagents** concurrently; subagents do not delegate further. Give each a bounded task, owning files/worktree, acceptance check, and short report. Review each result before starting its next batch.

Use a dedicated `codex/` feature branch and isolated worktree for island implementation, based on a stable, committed bridge target. If the bridge is still uncommitted, start immediately with the read-only surveys and coordinate-independent design/contract work below in a separate clean worktree. Do not copy unverified branch geometry into production or modify the bridge owner's dirty worktree. When a stable bridge checkpoint exists, update the island branch through a repository-permitted method, inspect the resulting diff and history, and recheck all clearances.

Because agents share a filesystem, assign nonoverlapping file ownership even if they use separate worktrees. The orchestrator alone edits shared land/water/bridge/map integration modules. Island agents create or change their own island definition, visual, cave, and focused test modules under paths the orchestrator names after the source audit. They hand off integration points; they do not each edit `world.ts`, `water.ts`, `physics.ts`, a central island registry, or the map baker. Never have multiple agents work in the same dirty worktree.

## Ordered work and delegation gates

### 0. Survey and baseline — start now

- Lead: inspect the current bridge branch and its remaining route QA, final world constants, old rectangular-land consumers, and test/perf commands. Record the expansion-only Low/Medium bridge, airport, channel, and 16-bot server baseline before island scenery changes. Mark every island coordinate as candidate until that survey passes.
- Optional parallel **read-only** subagent checks: (A) coastline/physics/map consumer inventory; (B) cave geometry, camera/swim/light seam inventory; (C) visual asset and performance budget inventory. No implementation edits in the bridge worktree. Each reports exact owning paths, risks, and a small proposed interface; lead resolves interface conflicts.
- Exit: a short survey note lists the stable base commit, clearance evidence or unresolved dependency, measured baseline, shared contract, and file ownership. Continue coordinate-independent preparation while waiting for bridge stabilization; surface a true external blocker only if it prevents further useful work.

### 1. Shared island foundation — lead owns

- Add a deterministic shared closed coast polygon and terrain-height definition per island, with edge classes for sand, limestone, and mangrove. Use the polygon for render, collision, beach/waterline, seabed/shoal, foam, map, spawn and traversal queries; bounding boxes serve only broad-phase and streaming. Cover the existing old land pieces without regression.
- Implement local aprons inside the final shelf, validated against the airport interchange, piers, bridge, northern shelf edge and full cruise-channel reserve. Define the per-island extension hooks for landform/foliage, cave cuts, landing and POIs before island agents edit.
- Exit: deterministic two-client/server samples agree at interior, beach, neck and apron points; old map regions still work; the 200 m wide/15 m deep/80 m overhead ship passage and approaches remain clear. Lead freezes an interface and announces exact allowed files to workers.

### 2. Three bounded island builds — three direct subagents

| Worker | Owned result after the shared contract is ready | Minimum acceptance before handoff |
| --- | --- | --- |
| **Palm Cay** | Asymmetric crescent and sheltered cove; lush but plausible low limestone vegetation; 400–550 m shore/interior walk; Sunbreak Caves with two dry exits, one sea mouth, skylit chamber, short grotto, dry ledges, automatic night cave light, one existing-pattern scavenger cache. Own Palm-specific modules/tests only. | Both dry directions work; sea-to-ledge climb and return work; cave openings match server terrain/collision; two clients agree; no dependence on unbuilt Blackwater Caves systems. |
| **Mangrove Key** | Asymmetric teardrop, flooded notches and mangrove zoning; southwest landing; 250–350 m dry loop and optional wading spur; local cosmetic wildlife/audio. Own Mangrove-specific modules/tests only. | Boat approach and turn remain root-free; neck and full loop stay walkable; swimmers are not trapped; no new tide or idle server AI. |
| **Turtle Rocks** | Unequal limestone lobes, permanently dry saddle, lee beach, tide pools, 100–160 m walk and north/west snorkel patch. Own Turtle-specific modules/tests only. | Safe landing and complete loop; tide pools have matching visual/collision depth; snorkel return works; reef stays inside apron and away from ship reserve. |

Workers must report changed paths, tests, screenshots if visual work, measured local draw/triangle cost, risks, and any contract change request. The lead reviews and integrates one result at a time, resolves shared-file edits centrally, and updates the plan if surveyed geometry forces an island to move or shrink. No worker may widen the cruise channel reserve or silently alter the bridge/airport.

### 3. Integration and final QA — lead owns

- Land each island into the shared registry and real map; verify bridge-level, sea-level, aerial, Low/Medium/High and phone-control views. All three must be recognizable without square outlines or repeated grid planting. Keep the bridge crest and channel visually obvious.
- Boat circuit: Jet Ski and RIB approach, 20 m turn, stop, wade/swim exit, walk, reboard and return at all three. Require the spec's 12 m by 40 m final approach, at least 1.5 m resting depth, and stop within 25 m of shore exit. Check player companions, late join, death/respawn, room teardown, and two-client island-to-island travel.
- Cave route: both dry exits and the sea mouth, daytime and nighttime Low, camera/ground/roof collision, two-client consistency, unload and re-enter after 30 minutes. Ensure the cache uses the existing claim/economy pattern without an invented quest system.
- Compare against the pre-island expansion baseline. Scenery gates: Low <300 draws, <800k on-screen triangles and <33 ms frame time, with main perf spawn <270 draws; Medium <800 draws, <3M triangles and <20 ms p95. First download <15 MB. Heap and GPU resources after a 30-minute revisit stay within 5% of the five-minute mark. Server with 16 bots: mean tick <4 ms, p99 <8 ms, RSS <512 MB; empty islands add no routine snapshot bytes. Do not raise budgets to pass. Follow the current branch's `ISLANDS-SPEC.md` if its gates have changed.
- Run relevant focused tests as milestones land, then one full `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, targeted `pnpm e2e`, and measured perf pass at final integration. Fix concrete failures; avoid optional repeated full runs. Include screenshots and numbers in the PR evidence.

## Deliverable and scope boundary

Deliver an implementation branch/worktree, updated island spec/map reflecting the actual geometry, focused tests, performance evidence, and a reviewable PR when complete. The lead reports exact commits, checks, measured regressions, and any remaining risks. Do not merge or deploy merely because this handoff exists; follow the owner's later instruction and repository gates. The separate Blackwater deep caves, cruise ship, resort, new vehicles, tide simulation, quests, and Isla Larga city build are outside this island task.
