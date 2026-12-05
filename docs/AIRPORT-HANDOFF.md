# Airport handoff: where the airport is on `main`

For a coding agent building the airport (terminal, hangars, tower, runway, aircraft) in a fork. **An airport island already exists on `main`, in the south-east, not the east.** Rebase your fork on `main` first (`git fetch upstream && git rebase upstream/main`), then build the airport there and drop the one on the east side.

You have wide freedom over the island itself: its size, shape, runway length and heading, taxiways, terminal and hangars are yours to design. The current island is only a placeholder. What is fixed is where it sits and how it connects to the rest of the world (below).

Map: [`airport-map.png`](airport-map.png) (source [`airport-map.svg`](airport-map.svg)). Coordinates are metres, **x east, z south, +Y up**, origin at the mainland spawn. Ground is y = 0, sea surface y = -0.9.

![airport map](airport-map.png)

## Where it is

- **South-east of the mainland**, across the bay and south of the Isla Larga highway. Roughly 160 to 750 m east of the mainland spawn and 240 to 445 m south of it.
- It is reached from the **highway** (z -9, running east from the mainland to Isla Larga) by "Exit 1": a trumpet interchange whose ramps drop to a **spur road at x 680**, which runs south over a **bascule drawbridge** (x 670..690, z 150..240) onto the island.
- **Today's placeholder** (`AIRPORT_ISLAND` in `packages/shared/src/world/isla-larga.ts`): a rectangle x 160..750, z 240..445, ground y 0, with an east-west runway (`AIRPORT_RUNWAY`, z 342), an apron road (`AIRPORT_APRON_Z`, z 290), two taxiways and a concrete apron on its north side. Its pavement and paint are drawn in `client/src/block-view.ts` (`airportPavement`, `airportApron`, `airportGrass`, `airportMarkings`). Change, move, enlarge or replace all of it. If you resize or reshape the island, update those functions and `client/src/airport-ground.test.ts` with it.
- The map marker `airport` (`shared/world/map.ts`) is at the island's spur; move it with the terminal.

## What is fixed (keep these connections working)

- **The drawbridge and landing**: landing x 655..705, z 122..150, bridge x 670..690, z 150..240 (`AIRPORT_LANDING`, `AIRPORT_BRIDGE`, spur at `AIRPORT_SPUR_X` = 680). Your island's road network must meet the spur where the bridge lands. If you want a bigger island, grow it away from the bridge, or keep the bridge's far end touching it.
- **The interchange** (`shared/world/airport-interchange.ts`, `isla-highway.ts`, `client/src/ramp-geometry.ts`): four one-lane ramps from the highway to the spur at x 675 and 689, with a loop north of the highway (centre about x 615, z -110). They occupy roughly x 300..1360 and z -170..150. Don't build there.
- **The highway** along z -9 (24.2 m wide, on structure, +18 m near the interchange, rising to +85 m over the channel) and its footings.
- **Ship channel** x 2400..2600, open north and south, under the bridge crest. Pylons x 2300 and 2700.
- **Tropical keys** north of the highway at x 925..2197, z -160..-540 (Palm Cay, Mangrove Key, Turtle Rocks; the map shows Palm Cay and its extent is approximate). They may still be in review PRs and absent from your `main`. Don't build there.
- **Pocket-room zone** x -112..112, z 125..212 (casino and interior rooms, fenced by buoys). The placeholder island's west edge (x 160) is 48 m east of it, so keep the island east of it.
- **Sea bounds** x -536..5165, z -810..520 (`BAY_BOUNDS` in `shared/water.ts`). The island's south edge can't go past the south wall at z 520, and leave room for the shelf and seawall (sea walls stand just outside every shore).

Everything else in the airport area is open: go as big as the sea bounds and the keep-clear list allow.

## Where to build into

- **Land and ground**: `AIRPORT_LANDS` in `shared/world/isla-larga.ts`, folded into the city in `shared/world/city.ts`. Collision is a ground slab per land with a seawall round the shores (`shared/physics.ts`).
- **Buildings**: `Footprint` entries (`shared/world/block.ts`) in the building list in `city.ts`. There are no terminal or hangar kinds yet: add a kind, or use `bespoke: true` and draw it from your own module (the military base, `client/src/base-view.ts`, is the pattern). The kit in `client/src/kit/` plans footprints into merged pieces; `destructible` buildings follow `docs/DESTRUCTION.md`.
- **Roads**: `Road` entries in `AIRPORT_ROADS` / `AIRPORT_FORECOURT_ROADS`; `highway: true` keeps city traffic off them. Traffic and the map's route graph (`lanes.ts`, `route.ts`, `mapRoadGraph`) pick roads up from the layout; end every road in a T or a bend so traffic loops.
- **Map places**: `mapPois` in `shared/world/map.ts`, placed from constants.
- **Aircraft**: `shared/aircraft.ts`; vehicle `Mooring`s with `runway: true` start an F-35B lined up for take-off (see `shared/world/military.ts` for the base's runway).
- Refer to constants (`AIRPORT_ISLAND`, `AIRPORT_RUNWAY`, ...) instead of copying numbers.

## Performance: never raise a budget

- **Low tier: under 800k triangles at the spawn view** and draw calls under 300 (keep main under 270). Main is already near the line (about 719k, swinging about 7k run to run). Check with `?stats` and the `draw-calls.yml` PR report.
- **Medium first download is 15 MB with about 0.65 MB of headroom.** New models and textures must not be in the first download. Lazy-load them when the camera nears the airport, as the military base does (`BASE_MODEL_RANGE`, `nearBase()` in `base-view.ts`).
- Everything loaded belongs to a streaming cell whose `dispose()` frees geometry, textures, materials, audio and listeners. No leaks. Dropped clones must call `releaseClone()`.
- Instance and merge repeated props (lamps, fences, cones, luggage); share materials; use LODs; compressed textures via `tools/assets`.
- **WebGPU allows at most 8 vertex buffers per mesh.** More and the mesh renders invisible on WebGPU, while WebGL hides the bug so cloud screenshots look fine. A test counts buffers.
- **The point-light pool is fixed.** Lights joining the scene re-key every shader and black out the world; `__game.lightKeyChanges` must stay 0. Fake runway and terminal lights with emissive meshes or glow cards, not real lights.
- One-off bakes go inside `withSyncPipelines`; meshes that read the frame (heat shimmer) need `screenOnly()`.
- Server tick is a hard budget (0.5 CPU / 512 MB): no per-tick allocation in new systems.

## Look and rules

- **Realistic, not cartoon.** No stylised low-poly packs.
- **Source first.** Download existing CC0 or CC BY assets and code before making anything yourself. Record source and licence in `CREDITS.md`, then run `pnpm assets:credits`. No Megascans or Fab assets. Reference assets by manifest id. Reuse existing assets in `assets/` (cars, characters, palms).
- **Check it visually.** A visual change isn't done until seen in the running game (screenshots at Low and Medium, day and night); unit tests alone don't count. Headless browsers have no pointer lock and render about 1 fps; say so if you couldn't capture something.
- **Phones have no keyboard.** Prompts go through `client/src/input-hints.ts`, every action needs a phone button, and controls are listed in `client/src/controls-data.ts`.
- **Tests**: simulation gets Vitest tests, multiplayer sync a Playwright test with `e2e/fixtures.ts`. Run `pnpm typecheck && pnpm lint && pnpm test`; `pnpm assets` before `pnpm dev`.
- Shared simulation is deterministic (seeded RNG, no `Math.random()`, no wall-clock time), and no module-level mutable state in `shared` or `server`.
- Small PRs with short descriptive branch names; only the owner merges into the main repo.

More on the crossing: `docs/PLAN.md`, "Isla Larga fixed highway, high bridge and airport interchange", and `docs/isla-larga-crossing.svg`.
