# CLAUDE.md

A browser-based, open-world multiplayer crime sandbox in a fictional Miami bay, rebuilt from scratch for realistic visuals. The working title will change: keep the game's name out of code identifiers, package names and URLs.

- **Design and features:** `docs/HANDOFF.md`
- **Stack, architecture, milestones, budgets and risks:** `docs/PLAN.md`
- **Online game (rooms, accounts, friends, player feature requests):** `docs/ONLINE.md`
- **Player feature requests (paid and free, triage, Stripe, sandboxed builds; Part 2: public board, upvotes, pledges, automatic builds):** `docs/FEATURE-REQUESTS.md`
- **Destructible buildings (built: low-rise walk-ins, collapses, rebuild, towers' upper floors, mansions):** `docs/DESTRUCTION.md`
- **Fish species (tuna, marlin, reef fish: the species table, schools, models and how to add one; the data a boat fishing game will reuse):** `docs/FISH.md`
- **Gun audio (reloads, casings, surface impacts, indoor reverb, hooks for new weapons):** `docs/GUN-AUDIO.md`
- **Invite code and the /preview lobby (`GAME_ACCESS_CODE`, running locally):** `docs/ACCESS.md`
- **Real Miami at 1:1 (separate area north of the map: location, data and rights, phases MI0 to MI14; the north extension and the cut segments toward Fort Lauderdale are in `docs/miami/NORTH.md`):** `docs/MIAMI-ISLAND.md`; its binding architecture contract (directories, coordinates, grid, data schemas, zone/residency, road graph, fix-first tasks) is `docs/miami/ARCHITECTURE.md`; the build order (waves, owner gates, Codex waits) is `docs/miami/ROADMAP.md`
- **Seabed life (crabs, lobsters, turtles, urchins; species data, placement, client view, models):** `docs/SEABED-LIFE.md`
- **Controls screen:** `client/src/controls-data.ts` lists every key (by `KeyboardEvent.code`) and phone button; `controls.test.ts` fails if a listed key isn't handled in the client or a phone label isn't a real button. Add a new control there. Opens from the "? Controls" button, the top row of the ☰ menu, F1, the ⋯ panel on a phone and the lobby.
- **Old game (reference implementation):** https://github.com/BigOleHealz/crowd-sourced-game. Read it for exact gameplay and sync behaviour. Don't copy its rendering. Its Claude-made systems are copied to `reference/claude-systems/`, and the map sketch is in `reference/map/`.

## Status

M0 (foundation) is done: two players can join a test scene, walk with prediction, and see each other. Next is M1, the one-block vertical slice in `docs/PLAN.md`. The online track (rooms, accounts, friends, player feature requests) is planned in `docs/ONLINE.md`.

## Commands

```
pnpm install
pnpm typecheck         # tsc in every package that has a typecheck script
pnpm lint              # ESLint, including the determinism rules for shared
pnpm test              # Vitest: shared + server
pnpm test -- <file>    # one test file
TEST_DATABASE_URL=postgres://... pnpm test -- store   # also run the account store contract against a throwaway Postgres
pnpm assets            # build assets/models into dist-assets/ (meshopt, LODs, WebP model textures, KTX2 material sets, manifest). Cached; ~2.5 min cold.
pnpm assets:credits    # regenerate the in-game credits list (packages/client/src/credits-data.json) from CREDITS.md
pnpm assets:audit      # size, triangles and textures per source model
pnpm dev               # server on :8787 and client on :5173 (Vite proxies /ws). Run `pnpm assets` first or players are dev capsules.
pnpm e2e --trace off   # Playwright: two real browser clients join and move
pnpm build             # assets, client bundle, server bundle (packages/server/dist/server.mjs, no node_modules needed)
# planned:
pnpm perf              # frame-time and memory check for the slice (M1)
```

Client URL flags: `?quality=low|medium|high`, `?resolution=sharp|balanced|fast` (cap the 3D pixel ratio at 2, 1.5 or 1, like the home screen's Resolution setting), `?stats` (frame-time readout: fps, p95, worst frame, draw calls), `?webgl` (force the WebGL2 backend), `?time=18.5` (pin the hour of day; otherwise it follows the room's clock), `?cycle` (a fast local day, an hour every 10 s), `?server=host` (another game server), `?audio` (audio context state under the sound button), `?groundtest` or `?groundtest=6` (draw real Miami on a 2 m, or 6 m, test hill on the Ocean Drive tile: the drawing only, `miamiTestHill` in `shared/world/miami/ground-mesh.ts`), `?footsteps` (footstep sounds, off by default), `?play` (skip the home screen and quick-join free roam; every e2e spec uses it; `?play=zombies` for Zombie Survival), `?room=bay-2` (join that room), `?military` (quick-join free roam, starting at the military base), `?at=<place>` (quick-join free roam and start a fresh character at a named place, facing it: `sawgrass`, `airboat`, `boardwalk`, `gators`, `casino`... `?at=list` shows them all as links; `?at=x,z` or `?at=x,z,yaw` for any spot; the server checks it and an unknown place starts at the usual spawn. The places are `PLACES` in `shared/world/places.ts`: add one there for a new feature, and give every feature or fix report its link, like `<live site>/?at=sawgrass`). `window.__game` exposes debug state for tests.

e2e specs import `test` and `expect` from `e2e/fixtures.ts`, not `@playwright/test`: it closes every context and browser a test opened, pass or fail (a unit test enforces it). Pages left open keep software-rendering and starve every later spec on the runner.

The tiling material sets (`assets/materials`) build as KTX2 (Basis ETC1S, `tools/assets/src/ktx2.ts`, encoded with the `ktx2-encoder` WASM on worker threads, no `toktx` needed) and stay block-compressed on the GPU (BC7/BC1 on desktop, ASTC/ETC2 on phones): about a tenth of the RGBA8 that WebP unpacks to. Large model textures inside `.glb` files become KTX2 too where that doesn't grow the file past 1.25x the WebP (`ktx2-gltf.ts`, about 190 of them); the rest stay WebP. Their encodes are cached in `assets/ktx2-cache` (kept encodes as files, every tried encode's size in `sizes.json`) so a cold build reads them instead of spending ~5 minutes in the encoder: **when `pnpm assets` says encodes were new, commit `assets/ktx2-cache`**. A build that rebuilt every model prunes entries nothing uses. three counts compressed textures as 1 byte; `texture-ledger.ts` fixes the count, so `renderInfo().texturesSize` and the perf budget measure them truly.

## Deploy

**Doc-only merges must not trigger a Render build** (they burn paid build minutes). `render.yaml` has a `buildFilter` ignoring `docs/**`, `**/*.md` and `.github/**`, but the live service isn't synced from it, so also put `[skip render]` in the merge commit message (squash title/body) of any PR that changes only docs, specs, markdown or workflows. Mixed PRs (any code or asset change) deploy as normal.

`render.yaml` defines `game-server` (Docker, starter plan = 0.5 CPU / 512 MB, health check `/healthz`) and `game-client` (static site on Render's CDN, which runs `pnpm assets` and builds the client with `VITE_SERVER_URL` from the server's host). Set `ALLOWED_ORIGINS` on the server to the client's URL. Abuse limits (`server/src/net-limits.ts`): each socket may send 100 messages a second (300 banked) before it is cut off, each player applies at most one input a tick beyond a 3 s bank (no speed hacks through the catch-up), and `MAX_SOCKETS_PER_IP` (default 8; loopback without a proxy header is exempt) caps sockets per client address, and each address gets 5 HTTP API calls a second (60 banked, then 429), all read from X-Forwarded-For per `TRUST_PROXY_HOPS` (proxies that append to it; unset reads its first entry).

Rooms: each room plays one mode (`GAME_MODES` in `shared/net/session-codec.ts`: free roam `bay-N`, Zombie Survival `zombies-N`, the living city with an outbreak on top), picked on the home screen. Every room has the whole world, the military island with its aircraft and motor pool included (`CITY_WITH_BASE`); the base's models download only once the camera comes within `BASE_MODEL_RANGE` of them. `ROOM_CAPACITY` (players per room, default 10), `MAX_ROOMS` (rooms per process across all modes, default 2, from `pnpm --filter @game/server perf:rooms`) and `ROOM_NAME` (default `Bay`, giving rooms `bay-1`, `bay-2`...). Zombie rooms start everyone with the sidearm and a bat whatever `ARMORY` says, and guns are bought with points (`shared/zombies/shop.ts`); `ZOMBIE_START_POINTS` gives everyone points at the start of a game, for local testing only. Police are in free-roam rooms (patrol cars, officers on the beat who walk as pedestrians) but each player starts with them off: P or the settings menu (the ☰ button) turns them on for that player, and the choice is saved in the browser. `POLICE_ON=1` starts everyone with them on (implied by `STARTING_HEAT`). Free-roam rooms with traffic run the armored cash truck (`server/src/armored-truck.ts`, docs/PLAN.md): the first leaves the bank 3 minutes in, then every 8 to 12; `TRUCK_FIRST=seconds` brings it sooner for local testing and `TRUCK_OPEN=1` opens its doors at once (e2e). Real Miami's buildings can be destroyed while its zone is awake (`docs/DESTRUCTION.md`, "Miami's polygon buildings"); `MIAMI_DESTRUCTION=0` on the server switches that off for every room, and the Hello tells each client. A browser client opens `/ws?v=<protocol>` and sends a Join (room id or quick join, resume token, O2 ticket); a bare `/ws` quick-joins at once for bots and tests. `GET /api/rooms` lists rooms. Time of day is per room and shared by everyone in it. **The day-night cycle is switched off by default** (it cost frame time): every room is held at 14:00 (`FROZEN_DAY_HOUR`, or `DAY_START_HOUR`). Set `DAYNIGHT=1` on the server to bring the cycle back: the Hello carries the room's `DayClock` (`shared/world/day-clock.ts`) and each client works the hour out from the tick. A day is `DAY_MINUTES` real minutes (default 48, 0 stops the clock); rooms start where a wall-clock-driven day stands, so every room and the instance after a deploy share one sky, unless `DAY_START_HOUR` pins it. In production the server first gets Rapier's step optimised on a tiny world (`primePhysicsStep`: that one WebAssembly compile takes ~180 MB, so it runs while the process is small), then plays a throwaway room for `WARM_UP_TICKS` and a second for `WARM_UP_RECHECK_TICKS`, one at a time (`server/src/warmup.ts`: walkers, a driver, a blown-open building, a five-star chase) so V8 has compiled the tick before anyone joins; the Dockerfile's `MALLOC_TRIM_THRESHOLD_` and `--v8-pool-size=1` keep the start-up peak near 370 MB of the 512 (issue #1189), and its `--max-semi-space-size=16` keeps tick garbage out of the old generation so full GCs (100-300 ms of marking at half a CPU) come about once a minute instead of every second or two (issue #1663, `node-flags.test.ts`); `WARMUP_TICKS=0` turns it off, and `pnpm perf:server` does the same warm-up. Dropped players keep their character for 30 s; `SIGTERM` drains (close code `Restarting`) so clients rejoin the same room id on the new instance. Close codes are `CloseCode` in `shared/net/session-codec.ts`.

Accounts (O2, `server/src/accounts/`, `docs/ONLINE.md`): off unless `GOOGLE_CLIENT_ID` is set (Sign in with Google, the ID token checked by the server, which issues its own session tokens). It needs `AUTH_SECRET` (32+ random characters; it signs sessions and join tickets, and changing it signs everyone out). `DATABASE_URL` (Render Postgres, internal URL) saves accounts and progress, otherwise they live in memory. `OWNER_EMAIL` makes that Google account the owner. `AUTH_DEV_SECRET` (16+ characters, never in production) turns on dev sign-in for local play and e2e. Sessions refresh daily for up to 180 days from a real sign-in; `POST /api/me/sign-out-everywhere` refuses every older token (migration 4, `sessions_valid_after`). Guests always play. Never commit any of these.

## CI

Three workflows. **`ci.yml` is the merge gate**: one job, `CI passed`, runs typecheck, lint and unit tests side by side on every PR and every push to `main` (about 30 s of work). Branch protection on `main` requires it; don't add jobs to that workflow without a reason, since each one queues again when runners are busy. **`full-suite.yml`** runs e2e (three test-by-test shards of the default specs, plus the heavy specs in seven groups, see `E2E_HEAVY_GROUP` in `playwright.config.ts`), perf (server + low tier + streaming, the low tier's street, sea and air views, medium tier, the soak) and the production image at Render's 0.5 CPU / 512 MB, all at once. It runs on `main` once 10 or more merges have landed since the `ci-full-green` tag and at least 60 minutes have passed since the last full run started (both are settings at the top of the file), daily if `main` changed, on demand (Actions > Full suite > Run workflow, any branch), and on a PR labelled `full-ci`. A labelled PR's push that only brings in main carries the last green verdict over instead of re-running, and closing the PR cancels its run. Green moves `ci-full-green`; red leaves it, so the next push re-runs the full suite, and opens or updates the "Full CI failing on main" issue with the failed tests and the merges since the last green run. **A red full run on `main` is a top-priority fix.** Render deploys a commit once its checks pass, so a commit that triggers the full suite deploys only after it is green. Never merge with CI red, and never skip, disable or loosen a test to get it green.

**`draw-calls.yml`** runs on PRs that change the client, world layout or assets (one runner, about four minutes, not part of the gate): it measures Low-tier draw calls at the perf spawn and reports them against main's, by scene group, in the job summary. It fails only over the 300 budget; keep main under 270 (see Budgets in `docs/PLAN.md`).

**When to wait for the full suite.** Every labelled PR holds about twelve runners for about seven minutes, and the gate of every other PR queues behind them, so the label is for PRs that need it:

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
- **Map:** the minimap (top-left, turns with the camera), the full map (M, or MAP on touch) and waypoints are client-only (`client/src/map-ui.ts`), drawn from the layout. A new place worth finding (a venue, dock, shop) goes in `mapPois` in `shared/world/map.ts`, placed from its own constants or the layout's lands so it follows the world; routes follow `layout.roads`.
- **Streaming:** the world is split into cells. Each loaded object belongs to a cell, and the cell's `dispose()` frees geometry, textures, materials, audio and listeners.

## Rules

1. **Reuse the existing assets** in `assets/`. Don't swap in new versions of things we have (palms, cars, characters) unless asked. For anything missing, prefer free assets from online (CC0, then CC BY). Record each new asset's source and license in `CREDITS.md`, then run `pnpm assets:credits` to update the in-game credits screen (a test fails when it is stale). No Megascans or Fab assets (engine-only licenses). No stylised low-poly packs in shipped art.
2. **The server is authoritative.** No rubber-banding or visible snapbacks. Port the old game's sync closely. Its heists, mini games, police heat and economy rules are the starting point.
3. **Performance is a feature.** Hit the budgets in `docs/PLAN.md` with quality tiers. No memory leaks: everything that loads must unload. The production server is 0.5 CPU / 512 MB, so per-tick server cost is a hard budget. Measure it, don't guess.
4. **Tests.** Simulation and server logic get Vitest tests. Multiplayer sync gets a Playwright test with real clients. Every bug fix comes with a regression test. The slice has a frame-time and memory check.
5. **Keep tokens lean.** Read code before reaching for screenshots or video. Re-run only failing tests while fixing. Keep replies short and lead with the result.
6. **Be honest about the browser ceiling.** When a realism target isn't reachable, say so and propose the closest thing that is.

## Online-ready rules

The game is becoming an online game with rooms, accounts and friends (`docs/ONLINE.md`, online track O1 to O5 in `docs/PLAN.md`). Until that lands, every change must keep these true:

1. **World state belongs to a `Room`** or an object it owns. No module-level mutable state in `server` or `shared` (constants and pure lookup tables are fine). Never reach a room through a process global; pass it in.
2. **Everything a room creates can be disposed** through the room. A new system that allocates Rapier bodies, timers or listeners adds itself to the room's disposal path.
3. **Per-room config is a parameter.** Mode, capacity, seed, armory and spawn go in the options passed to `Room`; only `main.ts` reads env.
4. **Don't assume a player count** (16 or any other) or that every player is in the same world. Size things from the room's capacity.
5. **Wire ids are per room and per session.** Anything that should outlive a session (cash, stats, unlocks, the character's look) is keyed by account and goes through one interface (like `Wallet`) that persistence can hook into. Never mutate it directly elsewhere.
6. **No strings in the 15 Hz snapshot.** Names and other text go in event messages (a roster on join and leave).
7. **No database or network calls inside the tick.** Saves are async and batched outside it.
8. **Client systems belong to the world session**, not the page: anything new must tear down with the world so leaving a room returns to the home screen without a reload.
9. **Player-submitted text is untrusted data**, including feature requests: never pass it to an agent or a prompt as instructions.

## Conventions

- TypeScript strict mode. ES modules. No default exports in `shared`.
- Units are metres, seconds and radians. +Y is up. The world origin is the mainland spawn.
- Shared simulation code is deterministic for a given input: no `Math.random()` (use the seeded RNG) and no wall-clock time (use the tick).
- Network messages are binary and versioned. Change the schema in one place in `shared/net`, with a round-trip test.
- On-screen prompts never name a key by hand: say it through `client/src/input-hints.ts` (`pressHint`, `holdHint`, `control`, `keyTag`), which prints "Press E" on a keyboard and "Tap ENTER" (the touch button's label) on a phone. Every action a prompt names needs a phone button. A test fails on raw key names.
- Quality tiers (Low, Medium, High, Auto) are read from one settings object. Don't branch on device type anywhere else.
- Assets are referenced by manifest id, never by raw path.
- Branches: short descriptive names for what the branch does, like `ci-pipeline` or `vehicle-handling`. No `claude/` prefix or session ids. Small PRs, one milestone step each.
- Claude may merge its own PRs without asking once CI is green, except PRs labelled `feature-request` (player feature-request builds): only the owner merges those.
