# Airport handoff: where the airport is on `main`

For a coding agent building the airport's details (terminal, hangars, tower, apron props) in a fork. **The airport island already exists on `main`, in the south-east, not the east.** Rebase your fork on `main` first (`git fetch upstream && git rebase upstream/main`), then move your terminal, hangars and tower onto this island. Anything built on an east-side island needs repositioning.

Map: [`airport-map.png`](airport-map.png) (source [`airport-map.svg`](airport-map.svg)), drawn from the constants below. Coordinates are metres, **x east, z south, +Y up**, origin at the mainland spawn. Ground is y = 0 and the sea surface is y = -0.9 (`WATER_LEVEL`).

![airport map](airport-map.png)

Everything here was read from the code (file and constant named beside each number). If code and this doc disagree, the code wins; tell the owner. Plan for the crossing: `docs/PLAN.md`, "Isla Larga fixed highway, high bridge and airport interchange", diagram `docs/isla-larga-crossing.svg`.

## 1. Where it is

| Thing | Value | Source |
|---|---|---|
| Airport island (made land, a rectangle) | x 160..750, z 240..445 (590 x 205 m), ground y 0 | `AIRPORT_ISLAND`, `shared/world/isla-larga.ts` |
| Mainland edge nearest it | mainland is x -76..43, z -60..76; the island's north-west corner is 117 m east and 164 m south of the mainland's south-east corner | `MAINLAND_BOUNDS`, `shared/world/mainland.ts` |
| Highway | z -9, x 43..4700, 24.2 m wide, deck +18 m near the interchange, +85 m over the channel | `isla-highway.ts` |
| Runway 09/27 | centre line z 342, x 185..725 (540 m), 45 m wide, so z 319.5..364.5. East-west | `AIRPORT_RUNWAY` |
| Apron road | z 290, 10 m wide, x 185..740 | `AIRPORT_APRON_Z`, `AIRPORT_ROADS` |
| Taxiways | x 300 and x 610, 18 m wide, from the apron road (z 290) down to the runway's north edge (z 319.5) | `TAXIWAYS`, `client/src/block-view.ts` |
| Apron (concrete) | x 180..740, z 246..285 (the "terminal and hangars will stand here" area) | `airportApron()` |
| Spur road | x 680, 10 m wide, z 124..295, over the drawbridge | `AIRPORT_SPUR_X` |
| Landing (north end of the bridge) | x 655..705, z 122..150 | `AIRPORT_LANDING` |
| Bascule drawbridge | x 670..690, z 150..240 (90 m), same bascule as the causeway (2.55 m rise, 18 m opening) | `AIRPORT_BRIDGE`, `shared/bridge.ts` |
| Forecourt loop | road z 262 from x 675..740, then x 735 from z 257..295 (10 m wide), so traffic can turn back | `AIRPORT_FORECOURT_ROADS`, `airport-interchange.ts` |
| Map marker | POI `airport` at (680, 276) | `shared/world/map.ts` |

The runway is paved and painted (edge lines, dashed centre line, thresholds) in `airportPavement()` / `airportMarkings()` / `airportApron()` / `airportGrass()` in `client/src/block-view.ts`. `airport-ground.test.ts` pins that these don't overlap and stay on the island. Change them with care and keep that test green.

## 2. The interchange (how you drive there)

A trumpet off the highway; the island's roads carry only highway traffic (`highway: true`), not the city's.

- Spur carriageways run north from the landing: southbound at x 675, northbound at x 689, one lane each, on viaduct ramps (7.5 m wide, 1.8 m girder). They pass **under** the highway at +6 m.
- Westbound exit: off the north side at x 905, S-bend over the spur, 60 m loop (centre x 615, z -110), down to the southbound spur.
- Airport to westbound: northbound spur passes under the highway, swings round the outside of the loop (74 m, then 80 m radius), merges by x 315.
- Eastbound exit: off the south side at x 300, 90 m curve, down beside the southbound spur.
- Airport to eastbound: off the northbound spur, 100 m curve, up beside the highway's south side, merging by x 1360.
- Code: `shared/world/airport-interchange.ts` (ramps and forecourt), `shared/world/isla-highway.ts` (`RAMP_JOINS`, `RAMP_NODES`), `client/src/ramp-geometry.ts` (meshes), `shared/world/lanes.ts` and `route.ts` (traffic and map route graph).

**Do not build on or near**: the ramps and spur (they spread over roughly x 300..1360 and z -170..150, with the spur at x 650..710; see the map), the highway and its footings (z -9 +/- 13 m, x 43..4700), or the interchange's pillars. The ramps' columns never go through a road below, so don't add anything that expects open ground under the ramps.

## 3. Where buildings may go (free land)

All inside the island rectangle, keeping 6 m off the edge (a seawall stands just outside it):

| Zone | Bounds | Use |
|---|---|---|
| **Terminal and apron strip** (best) | x 180..650, z 247..284, on concrete apron | Terminal, tower, gates, jet bridges. 37 m deep. Keep x 660..700 clear (spur) |
| Small plot east of the spur | x 695..730, z 268..284 | Kiosk, fuel truck bay, security post |
| **South side** | x 175..745, z 372..432 | Hangars, cargo shed, fuel farm, GA parking. **No taxiway exists here yet**: add one along its north edge (suggest z 372..390, 18 m wide, joined to the runway's south edge) so aircraft can reach hangars. This is a suggestion, not existing code |
| Island margins west and east of runway | x 160..185 and 725..750, z 319.5..364.5 | **Keep clear** (runway overrun) |
| Taxiway band | x 185..740, z 295..319.5 | **Keep clear of buildings**: ground vehicles, parked aircraft, low props only |

Heights: nothing near the runway axis higher than a control tower would need; keep structures off the extended centre line (z 342) beyond both runway ends over water.

## 4. Clearances to keep

- **Ship channel x 2400..2600**, open north and south, under the bridge crest (+85 m). Pylons at x 2300 and 2700, anchor piers x 2100 and 2900. Nothing in the channel.
- **Highway and ramp decks**, see section 2.
- **Tropical keys** north of the highway, x 925..2197, z -160..-540 (Palm Cay, Mangrove Key, Turtle Rocks; extents on the map are approximate). They were still in review PRs when this was written; they may not be on your fork's `main` yet. Don't put anything there.
- **Pocket-room zone** x -112..112, z 125..212: the casino and interior rooms float there, fenced by buoys (`POCKET_ZONE`, `shared/water.ts`). The airport island's west edge (x 160) is 48 m east of it. Nothing flies or sails through.
- **Sea bounds**: `BAY_BOUNDS` x -536..5165, z -810..520. The island's south edge (z 445) is 75 m from the south wall. The sandy shelf and drop-off exist; don't extend the island south.

## 5. How to add things (the files to build into)

- **Land and ground**: `AIRPORT_LANDS` in `shared/world/isla-larga.ts`, folded into the city in `shared/world/city.ts` (`LANDS`). Collision is a cuboid slab per land top at y 0 (`shared/physics.ts` constructor) with a seawall round every shore. `shared/world/ground-zones.ts` deliberately excludes `AIRPORT_LANDS` from the city's sidewalk and ground zones: add zones there only if you want city-style ground on the island.
- **Buildings**: a `Footprint` (`shared/world/block.ts`: id, centre x/z, `w`, `d`, roof `h`, `kind`, optional `bespoke` / `open` / `destructible`) goes in the building list in `shared/world/city.ts`. `FootprintKind` has no terminal or hangar kinds. Either add a kind or use `bespoke: true` and draw it from your own module (the pattern used by `client/src/base-view.ts` for the military base). The kit (`client/src/kit/`) plans footprints into merged-per-material pieces and `fracture()` chunks if `destructible`. Destruction design: `docs/DESTRUCTION.md`.
- **Roads and taxiways**: add `Road` entries to `AIRPORT_ROADS` / `AIRPORT_FORECOURT_ROADS` (axis, at, width, from, to, `highway: true` to keep city traffic out). The lane graph and the map's route graph (`lanes.ts`, `route.ts`, `mapRoadGraph`) pick roads up from the layout; keep every road end a T or a bend so traffic loops. Tests in `lanes.test.ts` and `airport-interchange.test.ts` will tell you if you broke it.
- **Map**: places worth finding go in `mapPois` in `shared/world/map.ts`, placed from constants (like `AIRPORT_APRON_Z`), never hard-coded numbers.
- **Aircraft**: moorings with `runway: true` start an F-35B lined up for a runway take-off (`Mooring` in `block.ts`; the military base's usage is in `shared/world/military.ts`). Aircraft code is `shared/aircraft.ts`. The runway here is 540 m, longer than the base's 310 m.
- **Constants**: reference `AIRPORT_ISLAND`, `AIRPORT_RUNWAY`, `AIRPORT_APRON_Z`, `AIRPORT_SPUR_X` from code instead of copying numbers, so your work follows if the owner moves things.
- **Online-ready rules** (CLAUDE.md): no module-level mutable state in `shared` or `server`; world state belongs to the `Room`; shared simulation is deterministic (seeded RNG, no `Math.random()`, no wall-clock time); player-facing prompts go through `client/src/input-hints.ts`.

## 6. Performance: do not break the budgets

Never raise a budget. Cut or lazy-load instead.

- **Low tier: under 800k triangles at the spawn view**, and draw calls under 300 (keep `main` under 270). `main` is already near the line (about 719k, and it swings about 7k run to run). The airport is not near the spawn view, but any new always-loaded geometry counts toward the budget somewhere; check with `?stats` and the `draw-calls.yml` PR report.
- **Medium first download is 15 MB with about 0.65 MB of headroom.** New models and textures must not load in the first download. Lazy-load: download only when the camera comes within range of the airport, as the military base does (`BASE_MODEL_RANGE` and `nearBase()` in `client/src/base-view.ts`). The airport is 250+ m from spawn, so a range check like that works.
- Stream through cells: everything loaded belongs to a cell whose `dispose()` frees geometry, textures, materials, audio and listeners. No leaks.
- Use instancing and merged meshes for repeated props (lamps, fences, cones, luggage); share materials; use LODs; keep textures compressed (KTX2 pipeline in `tools/assets`).
- **WebGPU limit: at most 8 vertex buffers per mesh.** Beyond that the mesh renders invisible on WebGPU, but WebGL hides the bug so cloud screenshots look fine. A unit test counts buffers; don't add vertex attributes lightly.
- **Fixed point-light pool.** Lights joining the scene re-key every shader and black out the world. `__game.lightKeyChanges` must stay 0. Don't add real lights (runway lights, terminal lamps); fake them with emissive meshes, additive glow cards, or baked light.
- Pipelines build async behind the loading screen: one-off bakes go inside `withSyncPipelines` or shadows go pitch black. Dropped clones must call `releaseClone()`. Meshes that read the frame (heat shimmer) need `screenOnly()`.
- Server tick is a hard budget (0.5 CPU / 512 MB in production): no per-tick allocation in new systems.

## 7. Look and rules

- **Realistic, not cartoon.** The owner wants realistic looks. No stylised low-poly packs in shipped art.
- **Source first.** Download existing CC0 or CC BY assets and code before making anything yourself. Record each asset's source and licence in `CREDITS.md`, then run `pnpm assets:credits`. No Megascans or Fab assets. Assets are referenced by manifest id, never by raw path. Reuse the assets already in `assets/` (cars, characters, palms) rather than swapping them.
- **Check visually.** A visual change isn't done until you have seen it in the running game (screenshots, Low and Medium, day and night). Unit tests alone don't count. Headless browsers have no pointer lock and render at about 1 fps; say so if you couldn't capture something.
- **Phones have no keyboard.** Every on-screen prompt goes through `client/src/input-hints.ts` (`pressHint`, `holdHint`, `control`, `keyTag`), and every action needs a phone button. A test fails on raw key names. Add controls to `client/src/controls-data.ts`.
- **Tests**: simulation logic gets Vitest tests; multiplayer sync gets a Playwright test using `e2e/fixtures.ts`. Run `pnpm typecheck && pnpm lint && pnpm test`. `pnpm assets` before `pnpm dev`.
- **Branches and PRs**: short descriptive branch names, small PRs, one step each; only the owner merges to the main repo.

## 8. Quick checklist

1. Rebase on `main`; delete or move any airport you made in the east.
2. Open `docs/airport-map.png` and place your terminal on the apron strip (x 180..650, z 247..284).
3. Put hangars on the south side and add the south taxiway.
4. Keep the taxiway band, runway ends, spur, ramps, highway and channel clear.
5. Lazy-load models; no new lights; check triangle and draw-call counts on Low.
6. Screenshots at Low and Medium, day and night, plus a phone-controls check.
