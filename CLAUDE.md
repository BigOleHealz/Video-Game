# CLAUDE.md

A browser-based, open-world multiplayer crime sandbox in a fictional Miami bay, rebuilt from scratch for realistic visuals. The working title will change: keep the game's name out of code identifiers, package names and URLs.

- **Design and features:** `docs/HANDOFF.md`
- **Stack, architecture, milestones, budgets and risks:** `docs/PLAN.md`
- **Old game (reference implementation):** https://github.com/BigOleHealz/crowd-sourced-game. Read it for exact gameplay and sync behaviour. Don't copy its rendering. Its Claude-made systems are copied to `reference/claude-systems/`, and the map sketch is in `reference/map/`.

## Status

M0 (foundation) is done: two players can join a test scene, walk with prediction, and see each other. Next is M1, the one-block vertical slice in `docs/PLAN.md`.

## Commands

```
pnpm install
pnpm typecheck         # tsc in every package that has a typecheck script
pnpm lint              # ESLint, including the determinism rules for shared
pnpm test              # Vitest: shared + server
pnpm test -- <file>    # one test file
pnpm assets            # build assets/models into dist-assets/ (meshopt, LODs, WebP or KTX2 textures, manifest). Cached; ~30 s cold.
pnpm assets:audit      # size, triangles and textures per source model
pnpm dev               # server on :8787 and client on :5173 (Vite proxies /ws). Run `pnpm assets` first or players are dev capsules.
pnpm e2e --trace off   # Playwright: two real browser clients join and move
pnpm build             # assets, client bundle, server bundle (packages/server/dist/server.mjs, no node_modules needed)
# planned:
pnpm perf              # frame-time and memory check for the slice (M1)
```

Client URL flags: `?quality=low|medium|high`, `?stats` (frame-time readout: fps, p95, worst frame, draw calls), `?webgl` (force the WebGL2 backend), `?time=18.5` (hour of day), `?cycle` (run the day cycle), `?server=host` (another game server). `window.__game` exposes debug state for tests.

KTX2 textures need `toktx` from KTX-Software on the build machine; without it the pipeline writes WebP and warns.

## Deploy

`render.yaml` defines `game-server` (Docker, starter plan = 0.5 CPU / 512 MB, health check `/healthz`) and `game-client` (static site on Render's CDN, which runs `pnpm assets` and builds the client with `VITE_SERVER_URL` from the server's host). Set `ALLOWED_ORIGINS` on the server to the client's URL.

## CI

Two workflows. **`ci.yml` is the merge gate**: one job, `CI passed`, runs typecheck, lint and unit tests side by side on every PR and every push to `main` (about 30 s of work). Branch protection on `main` requires it; don't add jobs to that workflow without a reason, since each one queues again when runners are busy. **`full-suite.yml`** runs e2e (two test-by-test shards of the default specs, plus the heavy specs in three groups, see `E2E_HEAVY_GROUP` in `playwright.config.ts`), perf (server + low tier + streaming, medium tier, the soak) and the production image at Render's 0.5 CPU / 512 MB, all at once. It runs on `main` once 10 or more merges have landed since the `ci-full-green` tag and at least 60 minutes have passed since the last full run started (both are settings at the top of the file), daily if `main` changed, on demand (Actions > Full suite > Run workflow, any branch), and on a PR labelled `full-ci`. A labelled PR's push that only brings in main carries the last green verdict over instead of re-running, and closing the PR cancels its run. Green moves `ci-full-green`; red leaves it, so the next push re-runs the full suite, and opens or updates the "Full CI failing on main" issue with the failed tests and the merges since the last green run. **A red full run on `main` is a top-priority fix.** Render deploys a commit once its checks pass, so a commit that triggers the full suite deploys only after it is green. Never merge with CI red, and never skip, disable or loosen a test to get it green.

**When to wait for the full suite.** Every labelled PR holds about nine runners for about seven minutes, and the gate of every other PR queues behind them, so the label is for PRs that need it:

- **Merge on `CI passed` alone** (no label) for gameplay, content, art, UI, docs and anything else the unit tests cover. `main`'s own full run catches the rest within ten merges.
- **Label `full-ci` and wait for `Full suite passed`** when the PR changes netcode or prediction (`shared/net`, snapshots, reconciliation), an e2e or perf spec or its config, a perf budget or the server tick's hot path, or the CI workflows.
- **Add the label once the PR is otherwise done**, not on the first push: each push re-runs it.
- **A red full run blocks only for the PR's own failures.** A failure in a spec the PR doesn't touch that is also failing on `main` (the "Full CI failing on main" issue lists them) isn't the PR's to fix: merge on `CI passed` and say so in the PR. Never re-run or retry until green.

## Architecture

```
packages/shared   simulation and rules. Pure TS, no DOM, no Three.js. Runs on the server; the client runs it only to predict itself.
packages/server   rooms, 30 Hz tick, ws networking, persistence
packages/client   Three.js WebGPURenderer (WebGL2 fallback), audio, input, UI, prediction
tools/assets      gltf-transform pipeline: meshopt, LODs, textures, clip sets, PBR material sets, the building kit (kit.ts, authored in code), manifest (per-cell manifests in M2)
tools/rig         Blender (bpy) authoring scripts: Rocketbox characters on their full rig, in-place mocap clip sets
assets/           source assets (models, audio, materials). Never edit in place; the pipeline writes built copies.
```

- **The server is authoritative.** The client predicts the local player and their vehicle, replays unacknowledged inputs on each snapshot, and blends out errors. Everything else renders interpolated about 100 ms in the past.
- **Destruction:** the server tracks chunk state and broadcasts seeded events. Debris is client-only and never synced. Rubble collision comes from coarse server shapes.
- **Buildings:** `packages/client/src/kit/` plans each layout footprint into kit pieces (seeded by building id), merges them per material, and cuts destructible buildings along their shared `fracture()` chunks so the server's chunk ids drive what disappears.
- **Streaming:** the world is split into cells. Each loaded object belongs to a cell, and the cell's `dispose()` frees geometry, textures, materials, audio and listeners.

## Rules

1. **Reuse the existing assets** in `assets/`. Don't swap in new versions of things we have (palms, cars, characters) unless asked. For anything missing, prefer free assets from online (CC0, then CC BY). Record each new asset's source and license in `CREDITS.md`. No Megascans or Fab assets (engine-only licenses). No stylised low-poly packs in shipped art.
2. **The server is authoritative.** No rubber-banding or visible snapbacks. Port the old game's sync closely. Its heists, mini games, police heat and economy rules are the starting point.
3. **Performance is a feature.** Hit the budgets in `docs/PLAN.md` with quality tiers. No memory leaks: everything that loads must unload. The production server is 0.5 CPU / 512 MB, so per-tick server cost is a hard budget. Measure it, don't guess.
4. **Tests.** Simulation and server logic get Vitest tests. Multiplayer sync gets a Playwright test with real clients. Every bug fix comes with a regression test. The slice has a frame-time and memory check.
5. **Keep tokens lean.** Read code before reaching for screenshots or video. Re-run only failing tests while fixing. Keep replies short and lead with the result.
6. **Be honest about the browser ceiling.** When a realism target isn't reachable, say so and propose the closest thing that is.

## Conventions

- TypeScript strict mode. ES modules. No default exports in `shared`.
- Units are metres, seconds and radians. +Y is up. The world origin is the mainland spawn.
- Shared simulation code is deterministic for a given input: no `Math.random()` (use the seeded RNG) and no wall-clock time (use the tick).
- Network messages are binary and versioned. Change the schema in one place in `shared/net`, with a round-trip test.
- Quality tiers (Low, Medium, High, Auto) are read from one settings object. Don't branch on device type anywhere else.
- Assets are referenced by manifest id, never by raw path.
- Branches: short descriptive names for what the branch does, like `ci-pipeline` or `vehicle-handling`. No `claude/` prefix or session ids. Small PRs, one milestone step each.
- Claude may merge its own PRs without asking once CI is green.
