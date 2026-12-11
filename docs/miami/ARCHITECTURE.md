# Real Miami: architecture contract

The binding technical contract for the real-Miami area (spec: [docs/MIAMI-ISLAND.md](../MIAMI-ISLAND.md), epic #1207, phases MI0–MI14). Every Miami ticket follows it. A fresh agent should be able to build any phase from this file, the ticket and the code, without earlier conversations. When a phase changes a contract, it updates this file in the same PR.

The first version came from the pre-Phase-4 audit (2026-12-11), which read the code on main and on the unmerged MI2–MI5 branches. Parts marked **TARGET** don't exist yet: the fix-first tickets in §8 deliver them, and later phases must build on the target, not on today's stand-in.

## 1. Where things stand (2026-12-11)

| Phase | State | Where |
| --- | --- | --- |
| MI0 data pipeline | merged | `tools/miami/` → `assets/miami/` |
| MI1 frame, sea, lazy zone | merged | `shared/world/miami/{frame,lands,bank}.ts`, `server/src/miami-zone.ts`, `client/src/miami/miami-view.ts` |
| MI2 lazy destruction | **PR #1213, not merged** | branch `miami-lazy-destruction` |
| MI3 blockout | PR #1563, owner review 1 | branch `miami-blockout` |
| MI4 crossings | PR #1550, needs #1570 first | branch `miami-crossings` |
| MI5 Deco kit + 4 heroes | PR #1561, owner review 2 | branch `miami-deco-heroes` |

MI3, MI4 and MI5 each branch from main on their own. MI4 and MI3 conflict in `physics.ts` and `miami-zone.ts`; MI5 and MI3 conflict in `heroes.ts` (take MI5's table) and break `blockout.test.ts:112`. The merge order is **MI3 → MI4 (rebased by #1570) → MI5 (with #1573)**, with MI2 at any point.

## 2. Packages and boundaries

```
tools/miami/            offline only: Python (py/) + TS checks (src/). Reads Overture/OSM, NOAA LiDAR, CUSP, the research packet.
                        Writes assets/miami/ and generated TS data modules. Never imported by the game.
assets/miami/           committed outputs (JSON). Shipping data: never county-derived (CLAUDE.md, spec §5).
docs/miami/             this file, approximations.md (register), requirements-matrix.md, facades.md
packages/shared/src/world/miami/
  index.ts              eager, small: frame, lands, bank, places/map points, hero ids. Anything big stays out.
  frame.ts              coordinates, bounds, reach/range constants
  blockout.ts           decode + geometry helpers for the blockout data      (MI3)
  blockout-data.ts      generated, ~675 KB: subpath export @game/shared/miami-blockout, dynamic import only   (MI3)
  coast-data.ts         generated: subpath export @game/shared/miami-coast   (MI3)
  blockout-physics.ts   collider parts per tile                              (MI3)
  crossings.ts          viaducts/boxes from crossings.json                   (MI4)
  deco-facade.ts        facade record type + checks                          (MI5)
  heroes.ts             MIAMI_HERO_IDS                                       (MI5)
  grid.ts               TARGET #1569: the only cell/tile/district math
  ground.ts             TARGET #1571: the only ground height
  road-graph.ts         TARGET #1450: decoder + pure builder (the tool calls the builder)
packages/server/src/miami-zone.ts   MiamiZone: owned by Room, wakes/sleeps, owns every Miami server allocation
packages/client/src/miami/          everything here is in the lazy Miami chunk (imported by miami-view.ts)
```

**Rules**
- Only `index.ts`'s small tables may be in the eager bundle. Generated data and Miami view code load through subpath exports and `import()`, on both server and client. A guard test arrives with #1578.
- Shared code stays deterministic and DOM-free. No module-level mutable state. `provideMiamiCoast` mutating `MIAMI_LANDS` is the one known exception, and #1578 removes it.
- Each generated data module is decoded once per process and cached in a WeakMap keyed by the constant data, then shared by both rooms. Rapier objects, graphs, NPCs and destruction tables are per room and owned by `MiamiZone`.
- Data is rebuilt by re-running `tools/miami`. No hand edits in `assets/miami/` except through the pipeline's hand-fix inputs (`py/handfix.json`).

## 3. Coordinates

- **World frame:** x is east, z is south, +y is up, in metres. `world = (UTM17N_E − 587042.398, 2851015.762 − UTM17N_N) + (4500, 4100)`, with no rotation and no scaling. Ocean Drive & 5th St sits at world (4500, 4100). Use `miamiToWorld` and `miamiToLocal` in `frame.ts`; never re-derive them.
- **Bounds** (`frame.ts`):
  - `MIAMI_SEA` x −3600..5360, z 1900..7500
  - `MIAMI_CHANNEL` x 600..5360, z 520..1900
  - `SOUTH_BEACH_AREA`, `BRICKELL_AREA`
  - `MIAMI_ZONE_REACH` 1500 m, measured to Miami *land* (`miamiDistance`)
  - `MIAMI_ZONE_LINGER` 60 s
  - `MIAMI_RANGE` (client chunk): 2000 on main, 1800 on MI3, so it has drifted. #1578 settles one value.
  - **Planned, MI15 (#1585, [NORTH.md](NORTH.md) §5):** `MIAMI_NORTH` x 3100..5360, z 1100..1900, joined with `MIAMI_SEA` in `MIAMI_EXTENT`. Every "is this Miami" test (data clip, respawn, map coverage, placement checks) reads `inMiamiExtent`, not `MIAMI_SEA`. The sea rectangles and `seaWalls()` don't change: the new land sits inside `MIAMI_CHANNEL`. The zone reach is re-measured then, because Miami land comes within about 1.1 km of Isla Larga. MI15b adds `MIAMI_MAINLAND_NORTH` (extent, x -3600..600, z 200..1900) and `MIAMI_BAY_NORTH` (sea, x -950..600, z 200..1900, which opens the bay's south wall between x -536 and 600), trims the Westshore far region to z 200 and removes four backdrop keys. Miami land then ends about 1.3 km from the mainland spawn, so the `edgewater` and `wynwood` districts load per tile by distance, never by `MIAMI_RANGE` (#1608).
- **Heights:**
  - Game y 0 is the ground on Miami land, and that is the rule today.
  - `navd88ToGameY` uses `MSL_NAVD88 = −0.25`, which is an estimate (NOAA datums are blocked from cloud).
  - Real ground is about +1 to +1.6 m game y (`groundNavd88` in `buildings.json`). Until #1217 brings a DEM, all ground is y 0 and every building's base is 0.
  - **TARGET #1571:** `miamiGroundY(x, z)` is the only ground source. Physics `carGround`, walkers, the zone's ground mesh, crossings `roadY`/`bedY`, the drawn ground and building bases all read it. A literal `0` for ground in Miami code is a bug.
- **Winding:** outer rings are counter-clockwise on a north-up map (negative shoelace in raw x,z) and holes are clockwise, with no closing point.

## 4. Spatial partition (TARGET #1569; today there are six or seven different ones)

Today the code uses several grids that disagree:
- 64 m `CELL_SIZE`, owned by the footprint centre;
- MI3's 256 m `MIAMI_TILE`, owned by the mean vertex of the first ring;
- 512 m flat and ground tiles, 1500 m bed tiles and 2048 m proxy tiles;
- 52 fabric tiles along street bands;
- five different meanings of "district".

Mean vertex and area centroid put 330 buildings in different 64 m cells and 71 in different 256 m tiles. The contract:

| Unit | Definition | Used for |
| --- | --- | --- |
| **cell** | `(floor(x/64), floor(z/64))`, the world's `CELL_SIZE` | ownership, residency of kit/props/NPC spawns, AI spatial index |
| **tile** | `(cx >> 2, cz >> 2)` = 256 m, MI3's `tileKey` encoding | collider parts, Low draw batches, hero view, residency of colliders, far masks |
| **district** | a named **set of tiles** (never a polygon or box) with a `slot` and a lazy `chunk` | lazy chunk split (#1361), MI2 destruction id slots, sign atlases |
| **fabric tile** | street-band tiles (#1362 rule) | **tools and tickets only**: never a runtime partition |

- **Owner point:** each building's area centroid. If that falls outside the footprint (L shapes, courtyards), use a point inside it. The data build works it out once and ships `cell` per building. No runtime code recomputes ownership, and a building lives in exactly one cell, tile and district for every system.
- **Big buildings:** 485 footprints are wider than 64 m. They are still owned by one cell. Residency radii are padded by the tile's `bounds` so nothing pops.
- **`assets/miami/tiles/index.json`** (core, small):
```json
{ "version": 1, "cell": 64, "tile": 256,
  "districts": [ { "id": "south-beach", "slot": 1, "chunk": "miami-south-beach", "tiles": [[17, 8]] } ],
  "tiles": [ { "t": [17, 8], "district": 0, "bounds": [x0, z0, x1, z1, yMax], "buildings": 42, "colliderTris": 3120 } ] }
```

## 5. Data schemas

**Buildings** (`assets/miami/buildings.json`, MI0; spec §6):
- `{id, osm, district, place, outline, holes?, roofM, roofTopM?, roofSource, roofConfidence, groundNavd88, levels?, landmark?, name?, lidarFlags?}`.
- `id` is `<prefix>-w<osm way id>`. It is stable while OSM keeps the way, and MI5's tool throws if a hero id disappears.
- **TARGET:** adds `cell` (#1569), `baseY` (#1571) and `destructible` (#1574).

**Blockout encoding** (`blockout-data.ts`, MI3):
- base64 varints of prisms, rings, heights and street lines, all with a global building index.
- It is decoded whole today. **TARGET #1569/#1361:** per-tile byte offsets, so one tile can be decoded alone. The far and collider data stay in a core chunk of about 380 KB brotli, and the kit fields go to the district chunks, keyed by building id.

**Coast** (`coast-data.ts`, MI3):
- CUSP land/sand rings, gated on `zone: 'miami'`.
- Every city-wide land loop skips `l.zone` lands (MI1 rule).

**Crossings** (`assets/miami/crossings.json`, MI4):
- 16 carriageways, made of an OSM plan plus NOAA LiDAR deck samples. Profile codes are D/G/I/E/A.
- **TARGET #1570:** each section carries its kind (`bridge|fill|land`) and height, baked offline, so runtime never tests land outlines to find deck heights.
- **TARGET #1575:** every drivable bridged street range links to a carriageway, or is marked non-routable.

**Streets** (`assets/miami/streets.json`, MI0):
- 12,774 Overture segments (OSM only), with fields `class, oneway, widthM, widthSource, maxSpeedKmh, bridge/bridgeAt, tunnel/tunnelAt, level/levelRules, connectors[[index, at]], osmWays, points, clipped`, plus a top-level connector id list.
- The topology is good: connectors are shared at junctions and absent at grade separations, and positions agree within p99 0.18 m.
- **Lanes are always null, and all 6,747 drivable widths are class defaults.**
- Connector indices follow parquet read order, so they are not stable across releases. Clipped parts copy the whole connector list. Both are fixed by #1450.
- Not a runtime input: runtime reads the road graph.

**Road graph** (TARGET #1450, `assets/miami/road-graph`):
- Built offline, with a compact encoding and a dynamic import on wake. Runtime only decodes it into typed arrays.
- Ids:
  - node `c:<Overture connector id>`
  - junction `j:<lowest member connector>`
  - edge `e:<segment id>:<a>><b>`
- Hand overrides key on the OSM way id plus a range.
- Shape:
```json
{ "meta": { "version": 1, "inputs": { "streets": "sha256", "tags": "sha256", "crossings": "sha256" } },
  "nodes": [ { "id": "c:..", "x": 0, "z": 0, "j": "j:..|null", "end": "junction|dead|wall|sink" } ],
  "junctions": [ { "id": "j:..", "nodes": ["c:.."], "x": 0, "z": 0, "tile": [17, 8], "signal": "none|signal|stop|yield" } ],
  "edges": [ { "id": "e:..", "seg": "..", "osm": "w..", "t": [0.21, 0.64], "a": "c:..", "b": "c:..", "pts": [[0, 0]],
               "class": "primary", "speedKmh": 48, "widthM": 13.2, "widthSrc": "osm|lanes|class|lidar",
               "lanes": { "fwd": 2, "back": 2, "centre": 0, "src": "osm|fhwa|class" }, "level": 0,
               "deck": { "cw": "macarthur-eb", "s": [684.2, 1428.7] }, "flags": ["noCars", "private", "gated"] } ],
  "turns": [ ["j:..", "e:..", 1, 0, "e:..", 1, 0, "right"] ] }
```
- The graph's `widthM` is the single source of width. MI3's street strips draw it, and MI4's decks override it on bridges.
- The walk graph (#1503) follows the same id rules. The source has 2,423 mapped sidewalks and 612 crosswalks; footways plus non-motorway roads form 33 components, the largest holding 95.2% of nodes.

**Facades** (`assets/miami/facades/<key>.json`, MI5; guide `docs/miami/facades.md`):
- One record per hero: volumes, bays, signs and site items.
- Adding a hero means adding a JSON file and its id. There is no code change.

**Destruction ids** (MI2): chunk `slot << 16 | local`, building `slot << 10 | local`; core-city ids are unchanged. **TARGET #1574:** the slot comes from the district in `tiles/index.json`.

## 6. Runtime contracts

**Zone lifecycle (server)**
- `Room` owns one `MiamiZone`. It wakes when a player or their vehicle comes within `MIAMI_ZONE_REACH` of Miami land, and sleeps `MIAMI_ZONE_LINGER` after the last one leaves.
- Everything Miami allocates on the server is created by the zone and freed on sleep and on `dispose()`: colliders, graphs, NPCs, destruction tables and timers. Tests check that sleep frees everything.
- Physics:
  - `openZone(zone)` registers the zone and builds nothing.
  - `fillZone(zone, points, budget)` builds ground, seawall, building and (TARGET #1570) crossing pieces, nearest first, within a per-tick budget.
  - `freeZone(zone)` frees all of them.
  - `buildZone` builds everything at once, for tests only.
  - **TARGET #1572:** `removeZoneMesh(key)` plus a shared `TileResidency`. Inside an awake zone, colliders exist only for tiles within about 600 m of a player (server) and about 150 m of the local player (client prediction).
- No database or network calls in the tick, and no unbounded work per tick. Every builder takes a budget.
- Measured on MI3 on a dev box, which is about 3x faster than Render:
  - fill: 539 ticks, p99 6.5–8.3 ms;
  - awake: about +2.5–7 MB heap and +3 MB wasm per room;
  - 1,259 meshes and 5,118 ground colliders.
- MI4 alone builds 5,601 colliders in one tick (70–183 ms). #1570 fixes that.

**Client**
- `miami-view.ts` is the lazy chunk. It loads within `MIAMI_RANGE` and frees on leaving.
- **TARGET:** views build per tile, merged per material per tile, with a detail range per tile:
  - #1573 for heroes; today all heroes are one mesh;
  - #1577 for massing and the Low draw batch;
  - #1360 for kit and props per 64 m cell.
- MI7's kit mid tier *replaces* massing in a cell; it is never drawn over it.
- Client prediction builds the same colliders as the server from the same data. Input is held until the colliders under the player exist. **TARGET #1572:** the hold times out instead of waiting forever if the import fails.
- Budgets are never raised (CLAUDE.md): Low under 800k triangles and 270 draws at every perf position, Medium first download unchanged, Medium textures within 600 MB.

**Low draw batch (#1577)**
- Gate: `perf/slice.spec.ts` "low views: draws and triangles in real Miami" puts the camera at each id in `MIAMI_VIEWS` (place ids, so they follow `MIAMI_ORIGIN`), looks four ways, builds Miami whole (`__game.buildMiami()`) and holds every view under 270 draws and 800k triangles. A new Miami perf position is a place id added there.
- Measured 2026-12-11 on main after MI3, Low, night, Ocean Drive looking west (the worst way): 148 draws, 282k triangles. MI3's "about 468" did not reproduce on main at any heading, height or hour; it was most likely read on an earlier MI3 revision. Of the 148:
  - Miami ~85: massing 27 (23 view + 4 shadow, 256 m tiles inside the 720 m far plane), far proxy 17 (2048 m squares), flat layers ~30 (ground 9, paths 8, streets 7, grass 6, sand 2), bay bed 6, beach 2, seawalls 2.
  - Core city ~35, 5 km off: ~20 merged meshes (streets, kerbs, paint, signs, lamps, signals) wholly past the far plane, kept by three's plane test because their spheres are huge and off to one side; the drawbridge leaves 8 (4 materials, view and shadow, unculled); the casino fountains 2; the far layers (skyline, cays, glades, highway, warship) ~10, which are meant to be seen.
- Fixed in #1577: `SmallFeatureCull` hides every culled mesh wholly past the far plane's corners on every tier (`pastFar`); the drawbridge's instanced leaves and the fountains got detail ranges. Ocean Drive's worst is now about 100 to 110 draws and 160 to 170k triangles; Brickell Avenue's about 100 to 125.
- Rules for MI6/MI7, so their facades fit the ~150 draws left:
  - The 64 m cell stays the unit of ownership and residency. The 256 m tile is the Low draw batch: one draw per material per tile, never per building or per cell.
  - The kit mid tier *replaces* massing in a tile; it is never drawn over it.
  - Hiding one cell inside a tile's batch (kit took it over, a building came down) must not split or rebuild the draw: give batched geometry a vertex `cell` attribute (0 to 15 within its tile) and each tile a 16-bit visibility mask (a uniform, or one small DataTexture for all tiles), and collapse the vertices of hidden cells in the vertex shader. Massing would use 4 vertex buffers of the 8 WebGPU allows. Not prototyped here: MI3 is under the gate without it.
  - Anything Miami draws unculled (`frustumCulled = false`: animated water, instanced movers) registers a detail range with `smallCull.addRange`, or it draws from anywhere.
  - Squeezed far layers (`squeezePastFar`) keep `frustumCulled = false`, or `pastFar` would hide them past the far plane, which is where they draw.

**Heroes**
- `MIAMI_HERO_IDS` buildings skip massing.
- **TARGET #1573:** they also skip the shared collider parts. Their colliders come from their facade volumes and site items, as their own keyed parts. Today a hero's collider is MI3's flat prism to `roofM`, which leaves invisible walls over lower wings and a pool deck you can't walk on.

**Destruction** (MI2, unmerged)
- Fracture works on axis-aligned rectangle `Footprint`s. Miami buildings are polygons.
- **TARGET #1574** chooses between polygon fracture and oriented-box footprints. Destructible ids get their own collider parts, and MI2's district lifecycle is driven by `MiamiZone`.

**AI** (MI12)
- Traffic, pedestrians, police and pursuit are per room, but they are built once from the city layout.
- Their search is O(N²) and sized for about 60–100 nodes. Signals use two world-wide groups. Id ranges are fixed, and there is no `dispose`.
- **TARGET #1576 (CL0):** a cell index, compact adjacency arrays (CSR), heap-based search, signals per junction (`junction` id on `Lane`/`WalkEdge`), and constructors that take a network and an id range and have `dispose()`. `MiamiZone` owns the Miami instances.
- Island rule: walkers only within 450 m of a player.

**Ground and height queries:** one function each (§3), on server, client and AI alike.

**Data version** (TARGET #1578): a `MIAMI_DATA_HASH` over all shipped Miami data, sent in the Hello. On a mismatch the client reloads. The CDN client and the Docker server deploy separately.

## 7. Invariants every phase keeps

1. Re-running `tools/miami` with new data must not need code changes. Ids derive from source ids, never from file order.
2. One owner per building: a single cell, tile and district.
3. One ground function, one width source (the road graph), and one deck source (`crossings.json`).
4. Server and client build identical colliders from identical data, in any load order.
5. Every allocation inside Miami belongs to `MiamiZone` (server) or the lazy chunk and its tiles or cells (client), and is freed by them.
6. Nothing Miami-sized is in the eager bundle or parsed at server boot.
7. Every per-tick builder has a budget. Any PR touching the tick reports `perf:miami` numbers and is labelled `full-ci`.
8. No county data ships, and every estimate goes in `approximations.md`.

## 8. Known gaps and fix-first tasks (audit 2026-12-11)

The order these run in, and what each content ticket waits for, is in [ROADMAP.md](ROADMAP.md). #1569, #1570, #1577 and #1578 are blocked by #1226 (MI3 accepted), not the MI3 phase issue, which made a cycle with #1551.

| # | Task | Severity | Blocked by | Blocks |
| --- | --- | --- | --- | --- |
| #1569 | F1 one grid + owner point per building | before MI6/MI7 | MI3 merged | #1571 #1572 #1573 #1574 #1360 #1361 #1348 |
| #1570 | F2 MI4 crossings on the sliced fill, baked deck heights, seawall gaps, drive test, rebase | **before MI4 merges** | MI3 merged | #1196 #1575 |
| #1571 | F3 one ground function + `baseY` | before MI7 / terrain | #1569 | #1217 #1450 #1199 |
| #1572 | F4 per-tile residency + fill spikes | before MI7 / MI12 | #1569 | #1360 #1507 #1501 #1199 |
| #1573 | F5 heroes per tile + hero colliders | **before MI6** | MI5, #1569 | #1198 #1200 #1201 #1574 |
| #1574 | F6 destruction model for polygons | before MI14 (decide early) | #1569 #1573 MI2 | #1206 |
| #1575 | F7 decks for 104 bridged streets without one | before MI12 | #1570 | #1450 #1501 |
| #1576 | F8 (CL0) AI search at Miami scale | before MI12 | none | #1500 #1501 #1504 #1505 |
| #1577 | F9 explain and cut MI3's ~468 Low draws (done: 468 not reproducible, 148 -> ~110, gated) | **before MI6** | MI3 merged | #1198 #1199 |
| #1578 | F10 data hash, entry-chunk guard, range drift, no module state | before MI7 | MI3 merged | #1199 |
| #1450 | CL1 road graph: amended to build offline with stable ids and deck links | MI12 | #1569 #1571 #1575 #1551 | CL2–CL8 |
| #1551 | N1 Miami tables through the asset pipeline: reconcile with §2 (binary tables, manifest ids, per-tile offsets, data hash) and update §2 in the same PR | before #1450 and #1338 | #1569 #1578 | #1450 #1338 |

**What is solid and stays:**
- the frame and the rights split;
- MI0 data kept out of runtime;
- subpath exports plus dynamic imports;
- per-process decode caches;
- MI3's trimesh tile parts with budgeted, nearest-first, deterministic fill, ground before buildings, and everything freed on sleep;
- exact coast triangulation, and courtyards handled by bridging holes;
- Overture connector topology and the one-way data;
- MI4's carriageways as viaducts;
- MI2's per-district id slots;
- data-driven hero records.
