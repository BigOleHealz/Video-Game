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
  blockout-physics.ts   collider parts per tile, imported from @game/shared/miami-blockout-physics so it stays out of the entry chunk (MI3, F4)
  crossings.ts          viaducts/boxes from crossings.json                   (MI4)
  deco-facade.ts        facade record type + checks                          (MI5)
  heroes.ts             MIAMI_HERO_IDS                                       (MI5)
  grid.ts               the only cell/tile/square/district math (#1569; a test greps for any other)
  ground.ts             the only ground height: miamiGroundY, miamiBaseY, the height field (#1571); eager, kept small
  ground-mesh.ts        making a field and cutting flat ground along it (@game/shared/miami-ground, lazy)
  road-graph.ts         TARGET #1450: decoder + pure builder (the tool calls the builder)
  tables.ts             the MIAT data-table container reader (#1551); with ground-pack.ts and ground-store.ts behind
                        the subpath export @game/shared/miami-tables (never the eager index)
packages/server/src/miami-tables.ts MiamiTables: one per process (game-server.ts), passed to every Room; reads tables on wake
tools/assets/src/miami/             the asset step: registry.ts (one entry a table), container.ts (writer), build.ts
packages/server/src/miami-zone.ts   MiamiZone: owned by Room, wakes/sleeps, owns every Miami server allocation
packages/client/src/miami/          everything here is in the lazy Miami chunk (imported by miami-view.ts)
```

**Rules**
- Only `index.ts`'s small tables may be in the eager bundle. Generated data and Miami view code load through subpath exports and `import()`, on both server and client. A guard test arrives with #1578.
- Shared code stays deterministic and DOM-free. No module-level mutable state. `provideMiamiCoast` mutating `MIAMI_LANDS` is the one known exception, and #1578 removes it.
- Each generated data module is decoded once per process and cached in a WeakMap keyed by the constant data, then shared by both rooms. Rapier objects, graphs, NPCs and destruction tables are per room and owned by `MiamiZone`.
- Data is rebuilt by re-running `tools/miami`. No hand edits in `assets/miami/` except through the pipeline's hand-fix inputs (`py/handfix.json`).

**Data tables (#1551, built).** Two ways ship generated data, and new data takes the second:
- *TS modules* (MI3's `blockout-data.ts`, `coast-data.ts`): imported through subpath exports. They stay until a phase moves them over; nothing new is added this way.
- *Binary tables through `pnpm assets`*: each table in `tools/assets/src/miami/registry.ts` (its sources, a schema version, the meta fields it ships, a `build`) becomes `dist-assets/miami/<name>.<hash>.bin` with the manifest id `miami/<name>` (`Manifest.miami`: file, bytes, records, schemaVersion, sourceSha256). The container (`MIAT`, `shared/world/miami/tables.ts`) is a header, the shipped meta as JSON, and a directory of sections, one per column per **packet-local tile** (or `WHOLE_TABLE`), each 4-byte aligned and optionally raw deflate: one tile is read without the rest. Columnar tables use `f32` metres, `cm16` heights, `u8` enums, `u32`, `str` (one deduplicated string table) and `line` (offsets + flat x, z) columns (`encodeColumns`). Research-only fields never ship: `build` lists what it keeps.
- Registered today: `miami/ground` (#1338's 505 DEM tiles, 521 KB) and `miami/bathymetry` (#1344's 10 m bed, 443 KB). Next to register when their runtime lands: crossings (#1339), street furniture (#1340), seawalls/waterfront/port (#1341), places/civic (#1342), islands (#1336), nightlife (#1334), the road graph (#1450). The how-to is in `tools/miami/README.md`.
- **Server:** `MiamiTables` (one per process, made by the game server and handed to each `Room`, never to the warm-up's) reads a table from its own built files (`STATIC_DIR/game-assets/` in the image, `dist-assets/` in development), never over HTTP, the first time a zone wakes, and every room shares it. Nothing is read at start-up.
- **Client:** `MiamiTablesClient` (lazy chunk, made by `MiamiView`) fetches by manifest id from `game-assets/` (immutable) and drops everything with the view.
- **Ground:** `MiamiGroundStore` keeps the ground table's tiles compressed and decodes a tile (17 KB) only while a holder wants it; each zone holds the tiles within 600 m of its players, the view those within 600 m of the camera, and the store keeps the union. `zone.groundField` / `view.tables.groundField` is a `MiamiGroundField` whose tiles come and go. **Not read yet:** the physics and the drawn ground take it when the DEM ground goes live (#1338 runtime, after #1341's seawall crests), since that is a visible change.
- **Guards:** no code under `packages/` names `assets/miami/` or imports a Miami JSON (`read-by-id.test.ts`); every table source is in `MIAMI_DATA_HASH` (`EXTRA_SHIPPED_DATA`, a test checks), so regenerated data reloads clients; round trips per table in `tools/assets/src/miami/tables.test.ts`.

## 3. Coordinates

- **World frame:** x is east, z is south, +y is up, in metres. `world = packet-local + MIAMI_ORIGIN`, where packet-local is `(UTM17N_E − 587042.398, 2851015.762 − UTM17N_N)` (Ocean Drive & 5th St at local (0, 0)), with no rotation and no scaling. Use `miamiToWorld` and `miamiToLocal` in `frame.ts`; never re-derive them.
- **Where it stands (moved 2026-12-11): north of the original map.** `MIAMI_ORIGIN = (4500, −8188)`. The owner asked for Miami to keep growing north (Wynwood, the Design District, later Fort Lauderdale), and at the first position (origin (4500, 4100), south of the map) every step north ran into the original world. Now the original map is south of Miami and nothing lies north of it. Facts every phase relies on:
  - The move was `(0, −12288)`: **48 whole 256 m tiles**, so every building kept its 64 m cell, 256 m tile and stream order. x did not change, so Miami Beach still lines up with the barrier island's Atlantic beach, now to the *south* of it.
  - North Point's tip (z −3003) to South Pointe is about 3.8 km of open sea and to Fisher Island about 3.0 km; Sawgrass Island's north hammock to the nearest Miami islet is 2.14 km, which is more than `MIAMI_RANGE` + slack (2000 m), so **nobody on the original map wakes the server zone or loads Miami's client chunk**. A test (`miami.test.ts`, "stands north of the original map") holds this.
  - The Northgate backdrop (a far region, z −4000..−1160) stays south of the Miami sea's south wall; no far region is inside or touching the Miami seas.
- **Bounds** (`frame.ts`; all Miami rectangles are written in packet-local metres and placed by the origin, never as world literals):
  - `MIAMI_SEA` local x −8100..860, z −2200..3400 = world x −3600..5360, z −10388..−4788
  - `MIAMI_CHANNEL` world x 560..5360, z −4788..−3300: the full width of the wetland annex sea (`GLADE_ANNEX`), whose north wall it opens. The bay's south wall (z 520) is whole again.
  - `SOUTH_BEACH_AREA`, `BRICKELL_AREA`
  - `MIAMI_ZONE_REACH` 1500 m, measured to Miami *land* (`miamiDistance`)
  - `MIAMI_ZONE_LINGER` 60 s
  - `MIAMI_RANGE` is 1800 m (`frame.ts`, the only definition; a test pins code and docs to it). Tickets and docs say "MIAMI_RANGE", never a number.
  - **Not reserved:** Virginia Key and Key Biscayne (south of local z 3400) would fall on the channel and Sawgrass Island. If they are ever built they come as a cut segment (below), not by moving the south wall.
- **Moving the frame (rule):** only by a whole number of 256 m tiles in each axis. Change `MIAMI_ORIGIN` in `frame.ts`, `tools/miami/py/frame.py` and `tools/miami/src/data.ts` together (a tool test ties them and every data file's `miamiOrigin`), run `tools/miami/py/reframe.py`, then `coast.py` and `blockout.py`. Game code and tests never hold a Miami world literal: bounds use `placed()`, spots and places use `miamiToWorld`, and tables (`bank.ts`) are packet-local.
- **Coordinates written before the move:** tickets, PRs and notes from before 2026-12-11 quote world coordinates in the first frame. The rule: new z = old z − 12288, x unchanged (or old world − (4500, 4100) = packet-local). Old `?at=x,z` links still work as written: `resolvePlace` reads a spot that is outside today's world but was inside the first Miami sea through `fromFirstMiamiFrame`. New tickets and docs quote packet-local metres or a named `?at=` place.
- **Data frames (today, and the TARGET):** the MI0 files (`buildings`, `landmarks`, `landuse`, `rail`, `shoreline`, `streets`, `meta`), `civic.json`, `water/bathymetry.json` (`originWorld`) and `py/handfix.json` hold **world** metres and each records its `miamiOrigin`; `transit.json` and the other `water/*.json` hold **packet-local** metres. `reframe.py` lists which fields of which file are world coordinates; **a phase that adds a world-frame file adds it to that list in the same PR** (MI4's `crossings.json` is the first). TARGET (#1644, before the first cut segment): committed source data is packet-local only, and the generators place it through the frame, so a move or a cut touches no data file. Generated game modules (`coast-data.ts`, `blockout-data.ts`, tile tables) stay in world metres.
- **Growing north (MI15):** there is no collision limit north of Miami, so the extension is plain rectangles. `MIAMI_EXTENT` is a list of packet-local rectangles; `MIAMI_SEA` is its first entry and each extension adds one (the first: the core north to about local z −5380, snapped to a tile line, with its east wall further east because the real coast runs north-north-east: the beach at 44th Street is near local x 1200, past today's east wall at 860). Each joins `SEA_BOUNDS` the way `MIAMI_SEA` does, so `seaWalls()` and the airspace follow. Every "is this Miami" test (data clip, respawn, map coverage, placement checks) reads `inMiamiExtent`, not `MIAMI_SEA`. Details in [NORTH.md](NORTH.md).
- **Cut segments (Fort Lauderdale and anything else far away):** the owner wants the forgettable stretches between Miami and Fort Lauderdale cut out. The frame becomes a small table of **segments**: each has a packet-local band (the real stretch it keeps) and its own origin; `world = local + segment origin`. Rules:
  - A segment's origin differs from `MIAMI_ORIGIN` by a multiple of 256 m in **both** axes (x too, so the coast and A1A can be lined up across a cut where the real coast has drifted east).
  - Within a segment everything is still exactly 1:1. Nothing is ever scaled or rotated.
  - Between two kept stretches is a **seam of 512 m** (two tiles): invented connector ground (the beach, the coast road, the waterway and generic fabric carried straight across), listed in `approximations.md`. Cut at a real inlet or causeway where there is one (Haulover, Port Everglades) so the seam is mostly water.
  - `miamiToWorld` / `miamiToLocal` take the segment from the local z band; a point inside a cut has no world position, and tools drop it with a count.
  - Every segment is its own set of districts (whole tiles) with per-tile residency (#1572) and lazy chunks (#1361). Nothing about a far segment loads or wakes for players in another.
- **Precision limit:** player state and Rapier positions are 32-bit floats. Their step is 1 mm between 8 and 16 km from the world origin and 2 mm between 16 and 32 km. Miami's core (to z −13.6 km) is in the 1 mm band, which the move was checked at. **Nothing is built north of world z −16384 until the precision gate (#1645) passes** (parked and driven cars, walking on stairs, stacked debris, the camera at 25 km, with numbers), and no coordinate ever passes ±32768 without a rebase design (camera-relative rendering and zone-local physics). The cut plan in NORTH.md puts Fort Lauderdale's north end near z −27 km.
- **Heights (built by #1571, `shared/world/miami/ground.ts`):**
  - **The datum rule:** Miami's ground is game y 0 (`MIAMI_GROUND_DATUM`) wherever no height data covers it. Today none does (`MIAMI_GROUND_FIELD` is null), so all ground is y 0 and every building's base is 0. Real terrain arrives only as a **ground field**, in game y: a NAVD88 height `h` goes in as `navd88ToGameY(h)` (`frame.ts`: mean sea level at the game's water surface, −0.9; `MSL_NAVD88 = −0.25` is an estimate, as NOAA datums are blocked from cloud). Real ground is about +1 to +1.6 m game y (`groundNavd88` in `buildings.json`), so the day a field ships, the city rises by that much with everything on it. #1217 (grade breaks, seawall crests) and #1338 (4 m DEMs) bring it.
  - **One function:** `miamiGroundY(x, z, field = MIAMI_GROUND_FIELD)` is the only Miami ground height. Physics `carGround` (cars, aircraft, the sim) on a zone land, the walkers' `floorAt`, the zone's ground collider (`groundMesh` in `makeZonePieces`), the drawn paving, sand, streets and parks (`groundPieces`), the far proxy, and building bases all read it. A literal ground height in Miami code is a bug: `tools/miami/src/ground-literals.test.ts` greps for one. Crossings (MI4, `crossings.ts` `roadY`/`bedY`, `const ground = 0` on its branch) must read it when they merge.
  - **The field** (`MiamiGroundField`): `step` metres between samples (it divides 256) and, per 256 m tile (`tileKey`), `(256/step + 1)²` heights row by row from the tile's north-west corner, so a tile's heights load and free with the tile. A tile with no entry is at the datum. Tiles that meet hold the same samples on their shared edge (the data's contract). Sampling is bilinear: one map lookup and four reads, nothing at all with no field. Where a field has a tile, ground meshes are cut along its sample lines (`groundPieces` in `ground-mesh.ts`; a field made by `makeGroundField` carries its `cut`, so the eager physics never imports the cutting code), so the collider and the drawing lie on the same surface; with no field they are byte-identical to before (tested).
  - **Where the field comes from at runtime:** Miami's lands carry it (`Land.groundField`; unset means `MIAMI_GROUND_FIELD`), and `groundFieldOf(lands)` reads it: the physics world, `carGround`, the server zone's `BlockoutColliders` and the client views all get it from the lands, so a test (or later the DEM loader) gives the lands a field and everything moves together. The client's `?groundtest` draws Miami on `miamiTestHill()` (`ground-mesh.ts`) (a 2 m hill on the Ocean Drive tile; drawing only, the physics stay flat).
  - **Building base:** `miamiBaseY(blockout, b, field)` is the lowest ground under the building's footprint corners. A prism's world heights are `baseY + prismBottom` / `baseY + prismTop`, and its walls' foot is `baseY + MASSING_FOOT` (1 m below), so no building floats on a slope; the uphill side meets the ground in its wall. It is derived from the field, not shipped in the blockout, so there is one source of height and the encoding stays as it was. **Never sit a base on `groundNavd88` or on 0**: kit, heroes and every later building read `miamiBaseY`.
  - **Not yet on the field (stay at the datum until their data):** seawalls (drawn and physical; crests come with #1217's `seawalls.json`), the beach's wading slope (`beachGround`, `sandCoast`'s sweep; sloped beach colliders are #1218).
- **Winding:** outer rings are counter-clockwise on a north-up map (negative shoelace in raw x,z) and holes are clockwise, with no closing point.

## 4. Spatial partition (built by #1569)

Before #1569 the code used several grids that disagreed:
- 64 m `CELL_SIZE`, owned by the footprint centre;
- MI3's 256 m `MIAMI_TILE`, owned by the mean vertex of the first ring;
- 512 m flat and ground tiles, 1500 m bed tiles and 2048 m proxy tiles;
- 52 fabric tiles along street bands;
- five different meanings of "district".

Mean vertex and area centroid put 330 buildings in different 64 m cells and 71 in different 256 m tiles. The contract, as built (`shared/world/miami/grid.ts`, `tools/miami/py/grid.py`):

| Unit | Definition | Used for |
| --- | --- | --- |
| **cell** | `(floor(x/64), floor(z/64))`, the world's `CELL_SIZE` | ownership, residency of kit/props/NPC spawns, AI spatial index |
| **tile** | `(cx >> 2, cz >> 2)` = 256 m, MI3's `tileKey` encoding | collider parts, Low draw batches, hero view, residency of colliders, far masks |
| **district** | a named **set of tiles** (never a polygon or box) with a `slot` and a lazy `chunk` | lazy chunk split (#1361), MI2 destruction id slots, sign atlases |
| **square** | 2^n tiles a side (`squareIndex`): the flat ground and streets (2), the far proxy (8) | meshes merged wider than a tile; edges are tile edges |
| **fabric tile** | street-band tiles (#1362 rule, `tools/miami/src/fabric-tiles.ts` with its test) | **tools and tickets only**: never a runtime partition |

- **Owner point:** each building's area centroid. If that falls outside the footprint (L shapes, courtyards: 241 of 9,412), its pole of inaccessibility. Rounded to 0.1 m and always inside the footprint (test). `py/grid.py` works it out once (build.py and `handfix.py apply` call it) and ships `owner` and `cell` per building in `buildings.json`; the blockout ships the cell. No runtime code recomputes ownership, and a building lives in exactly one cell, tile and district for every system (colliders, massing, district: test).
- **Districts** are assigned per tile by `py/grid.py` `district_of_tiles`: the district most of the tile's buildings come from (`south-pointe` and Miami Beach `outer` count as `south-beach`); a tile of mainland `outer` buildings only takes the nearest Brickell or Downtown tile's. Slots: south-beach 1, brickell 2, downtown 3, islands 4, crossings 5. `islands` and `crossings` hold no tiles yet (the islands aren't built; MI4's decks are rebuilt by #1570): their slots are reserved so nothing renumbers. Runtime: `districtOfTile(blockout, tx, tz)`.
- **Not tiles:** the bay bed's 1,500 m mesh squares (`miami-view.ts` `BED_TILE`, water only) and the far proxy's 128 m ground-clipping cells are geometry splits, not ownership; they own no building.
- **Big buildings:** 485 footprints are wider than 64 m. They are still owned by one cell. Residency radii are padded by the tile's `bounds` so nothing pops.
- **`assets/miami/tiles/index.json`** (written by `py/blockout.py` with the blockout, so a move re-runs it rather than `reframe.py` moving it; it records `miamiOrigin`, one tile a line; `python3 blockout.py --check` fails if it or the blockout is stale):
```json
{ "version": 1, "cell": 64, "tile": 256, "miamiOrigin": [4500.0, -8188.0],
  "districts": [ { "id": "south-beach", "slot": 1, "chunk": "miami-south-beach", "tiles": [[12, -41]] } ],
  "tiles": [ { "t": [17, 8], "district": 0, "bounds": [x0, z0, x1, z1, yMax], "buildings": 42, "colliderTris": 3120 } ] }
```

## 5. Data schemas

**Buildings** (`assets/miami/buildings.json`, MI0; spec §6):
- `{id, osm, district, place, outline, holes?, roofM, roofTopM?, roofSource, roofConfidence, groundNavd88, levels?, landmark?, name?, lidarFlags?}`.
- `id` is `<prefix>-w<osm way id>`. It is stable while OSM keeps the way, and MI5's tool throws if a hero id disappears.
- `owner` ([x, z], world) and `cell` ([cx, cz]) per building (#1569; `reframe.py` moves `owner` as a point and `cell` by the move in cells). `destructible` (true for every building but the heroes, #1574; stamped by `grid.py` from `MIAMI_HERO_IDS`, shipped as bit 0 of the blockout's `flags` stream). The base height is not a field here: it is `miamiBaseY` (§3, #1571), derived from the ground field.

**Blockout encoding** (`blockout-data.ts`, MI3):
- base64 varints of prisms, rings, heights and street lines, all with a global building index. Buildings come a tile at a time; the `cells` stream gives each tile's step, district and count, then each building's cell in its tile (`cellPlace`), and `districts` the district table (#1569). The `flags` stream (#1574) is one varint per building in blockout order, bit 0 = destructible.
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

**Destruction ids** (§9): a kit district's chunk is `slot << 16 | local` and its building `slot << 10 | local`, the slot being the canonical district's from the grid (`MIAMI_DISTRICT_SLOTS`: south-beach 1, brickell 2, downtown 3, islands 4, crossings 5, checked against `tiles/index.json` and the decoded blockout; a district with any other name takes the next free slot above those); a polygon building's chunk is `(POLY_SLOT + b) * 65536 + local` and its building index `POLY_INDEX + b`, where `b` is its blockout index. Core-city ids are unchanged.

## 6. Runtime contracts

**Zone lifecycle (server)**
- `Room` owns one `MiamiZone`. It wakes when a player or their vehicle comes within `MIAMI_ZONE_REACH` of Miami land, and sleeps `MIAMI_ZONE_LINGER` after the last one leaves.
- Everything Miami allocates on the server is created by the zone and freed on sleep and on `dispose()`: colliders, graphs, NPCs, destruction tables and timers. Tests check that sleep frees everything.
- Physics:
  - `openZone(zone)` registers the zone and builds nothing.
  - `fillZone(zone, points, budget, now, reach, cap)` takes the tiles within `reach` of a point and builds their ground, seawall and (#1570) crossing pieces, nearest first, within a per-tick budget; pieces within `now` are built at once, up to `cap`.
  - `trimZone(zone, points, free, tiles)` frees the tiles past `free` from every point, a few a tick. `removeZoneMesh(zone, key)` frees one building mesh; `BlockoutColliders.build`/`trim` do the same for buildings.
  - Residency alone decides which shared building parts are in. A building cut into chunks (§9) is in `BlockoutColliders`' exclusion set, which is apart from residency and outlives a tile's freeing: `exclude`/`include` make a part again only if it is in now, and a tile that loads again is made without the excluded buildings. A cut building's own chunk colliders are the simulation's, not a tile's: `trim` never frees them, only its rebuild or the zone's sleep does.
  - `freeZone(zone)` frees all of them.
  - `buildZone` builds everything at once, for tests only.
- **Per-tile residency (built, #1572):** `world/miami/residency.ts` `TileResidency` is the one bookkeeper, keyed by `grid.ts` tiles, a tile's distance measured to its box (the union of what it holds). Every zone piece has a tile: ground polygons are clipped along tile edges (a piece a land a tile), seawall bins and crossing bins go by their centre, building parts (at most ~200 triangles, cut between a building's blocks) by their building's owner tile. Reaches (`residency.ts`): server `MIAMI_SERVER_REACH` 600 m round every player (or their vehicle) and 60 m round every vehicle parked in Miami; client prediction `MIAMI_PREDICT_REACH` 200 m round its player; the blockout view the camera's far plane plus `MIAMI_VIEW_MARGIN` 300 m (past it, the far proxy draws Miami). Each frees a tile `MIAMI_TILE_SLACK` (256 m) past its reach. The zone still wakes and sleeps whole (the outer switch); `freeZone` on sleep frees everything; builders that keep their own record start over on `zoneEpoch`.
- **Fill budgets (#1572):** 20 ground units and 150 building triangles a tick (halved), a piece that would overrun the budget waits (unless it is the tick's first), build-now (40 m) capped at twice the budget. Measured making cost (dev box): ground ~5.5 µs a unit, seawalls ~3 µs, building meshes ~0.5–0.9 µs a triangle.
- No database or network calls in the tick, and no unbounded work per tick. Every builder takes a budget.
- Measured on MI3 on a dev box, which is about 3x faster than Render:
  - fill: 539 ticks, p99 6.5–8.3 ms;
  - awake: about +2.5–7 MB heap and +3 MB wasm per room;
  - 1,259 meshes and 5,118 ground colliders.
- Measured after #1572 (`PERF_LAYOUT=rooms pnpm --filter @game/server perf:miami`, two rooms each with a player starting in Miami at once, Ocean Drive and Brickell, stepped at 30 Hz):
  - dev box: 95 ticks a room to fill (was 539 for one), tick p99 2.8 ms, worst 3.8 ms; about 26–34 of 519 ground tiles and 22–28 of 310 building tiles loaded round a player.
  - production limits (`docker run --cpus=0.5 --memory=512m node:22-slim`, `--v8-pool-size=1`), 8 runs: p99 4.3–7.8 ms in 6 runs, worst 5–15 ms in 5. Runs with a full GC (75–220 ms mark-compact, V8's concurrent marking sharing the half CPU) in the fill: p99 79–84 ms, worst 48–84 ms. The same two rooms with nobody in Miami: p99 2.6–2.9 ms, worst 6–18 ms. Main before #1572, same script and box: p99 96–99 ms, worst 177–412 ms, 1,068 ticks to fill.
  - a drive Ocean Drive to Brickell over MacArthur and back at 40 m/s: the zone's share of a tick mean 0.05 ms, p99 0.3 ms, worst 1–1.8 ms at 0.5 CPU.
- MI4 alone builds 5,601 colliders in one tick (70–183 ms). #1570 fixes that.

**Client**
- `miami-view.ts` is the lazy chunk. It loads within `MIAMI_RANGE` and frees on leaving.
- **TARGET:** views build per tile, merged per material per tile, with a detail range per tile:
  - #1573 for heroes; today all heroes are one mesh;
  - #1577 for massing and the Low draw batch;
  - #1360 for kit and props per 64 m cell.
- MI7's kit mid tier *replaces* massing in a cell; it is never drawn over it.
- Client prediction builds the same colliders as the server from the same data, within `MIAMI_PREDICT_REACH` of its player. Input is held until the colliders under the player exist; the hold gives up after 15 s and says so (`miami/hold.ts`, #1572) instead of waiting forever if the import fails. A failed server load is retried on the next wake.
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

**Destruction** (MI2 merged; the polygon model built by #1574, server and client): see §9. A cut building is excluded from its tile's shared collider parts whether or not that tile is loaded, and its chunk colliders stay when the tile is freed (damaged state the server owns until its rebuild or the zone's sleep); only the shared parts follow residency, and they come back without it. A building is cut wherever it is hit, in a loaded tile or not, and a hand-over whose tile is freed half way goes on at its pace and ends excluded with no part made (`poly-handover.test.ts`, `poly-physics.test.ts`, `miami-poly.test.ts`). `Simulation.setMiamiPoly({ source, colliders })` gives and takes the polygon source, `stepPolyHandover()` moves the collider hand-over on once a tick, `freePolyBuilding(index)` frees a whole cut building, `freeAllPoly()` stands everything up and returns `{ restored, remap }`, and `onPolyWake` / `onPolyFree` tell the views. `Destruction.setPolySource(null)` shelves what is down (the chunk ids are kept aside for the next source) instead of forgetting it.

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
| #1569 | F1 one grid + owner point per building (**built**) | before MI6/MI7 | MI3 merged | #1571 #1572 #1573 #1574 #1360 #1361 #1348 |
| #1570 | F2 MI4 crossings on the sliced fill, baked deck heights, seawall gaps, drive test, rebase | **before MI4 merges** | MI3 merged | #1196 #1575 |
| #1571 | F3 one ground function + `baseY` (**built**) | before MI7 / terrain | #1569 | #1217 #1450 #1199 |
| #1572 | F4 per-tile residency + fill spikes (**built**) | before MI7 / MI12 | #1569 | #1360 #1507 #1501 #1199 |
| #1573 | F5 heroes per tile + hero colliders | **before MI6** | MI5, #1569 | #1198 #1200 #1201 #1574 |
| #1574 | F6 destruction model for polygons | before MI14 (decide early) | #1569 #1573 MI2 | #1206 |
| #1575 | F7 decks for 104 bridged streets without one | before MI12 | #1570 | #1450 #1501 |
| #1576 | F8 (CL0) AI search at Miami scale | before MI12 | none | #1500 #1501 #1504 #1505 |
| #1577 | F9 explain and cut MI3's ~468 Low draws (done: 468 not reproducible, 148 -> ~110, gated) | **before MI6** | MI3 merged | #1198 #1199 |
| #1578 | F10 data hash, entry-chunk guard, range drift, no module state | before MI7 | MI3 merged | #1199 |
| #1450 | CL1 road graph: amended to build offline with stable ids and deck links | MI12 | #1569 #1571 #1575 #1551 | CL2–CL8 |
| #1551 | N1 Miami tables through the asset pipeline: reconcile with §2 (binary tables, manifest ids, per-tile offsets, data hash) and update §2 in the same PR | before #1450 and #1338 | #1569 #1578 | #1450 #1338 |
| #1644 | F11 committed source data in packet-local metres, placed through the frame (so a move or a cut touches no data file) | before MI16 | #1569 #1570 #1578 | #1646 |
| #1645 | F12 precision gate: 32-bit positions between 16 and 32 km from the origin, measured | before anything north of world z −16384 | none | #1646 |

**What is solid and stays:**
- the frame (moved north of the original map on 2026-12-11 by whole tiles, §3) and the rights split;
- MI0 data kept out of runtime;
- subpath exports plus dynamic imports;
- per-process decode caches;
- MI3's trimesh tile parts with budgeted, nearest-first, deterministic fill, ground before buildings, and everything freed on sleep;
- exact coast triangulation, and courtyards handled by bridging holes;
- Overture connector topology and the one-way data;
- MI4's carriageways as viaducts;
- MI2's per-district id slots;
- data-driven hero records.

## 9. Destruction of polygon buildings (F6, #1574)

**The choice: polygon fracture in each building's own turned frame, done lazily per building.** Not oriented-box footprints. Measured on the blockout (7,837 buildings): 91% are right-angled (95% of their wall length within 4 degrees of one direction), but 22% stand turned about 37 degrees (South Beach) and 9% have diagonal or curved walls; 98.7% are one prism; the median is 6.6 m tall, 828 are over 15 m and 121 over 100 m. Boxes on the world's axes would cut every South Beach wall on the diagonal, and boxes fitted to a building leave invisible walls wherever the outline isn't a rectangle. So a building is cut along a grid turned to its own dominant wall direction and snapped to its corners, and what is drawn and what collides are the same pieces.

**Lazy, per building.** Nothing of a Miami building exists in `Destruction` until something hits it. Standing whole it is what MI3 made it: triangles in its tile's shared collider part and in its tile's merged massing mesh. Its first hit fractures that one building: a blast's `Destruction.near` reaching its footprint in plan and no higher than a blast radius over its roof, a vehicle's hard impact on its wall, or a chunk id from the server. Its chunks then get their colliders, and it leaves its shared parts (each is made again without it: parts are about 200 triangles, and a big building's blocks are in several); the client cuts it out of the massing and draws its own mesh (not built yet). Its rebuild (10 minutes after its last damage, the room's `Rebuilds`), or the zone's sweep every 5 s that finds it fractured but whole, frees its table and puts it back in the shared part and the massing. Districts are not fractured as a whole: a district of 4,000 buildings would be about a million chunks.

**The hand-over is sliced.** A cut building's chunk colliders go in 250 a tick (`POLY_COLLIDERS_A_TICK`, in `Simulation`, so prediction does the same), nearest the hit first, the first slice in the tick of the hit. Until the last is in, the building stays in its shared part: solid everywhere at every tick, with the chunk colliders already in overlapping the prism. A hole therefore opens up to `ceil(chunks / 250) - 1` ticks after the blast (four for the biggest building). A piece that falls before its turn gets no collider. A vehicle's hard hit ends the hand-over of the building it hits at once.

**Which buildings:** the blockout ships a `destructible` bit per building (`flags` stream; `buildings.json` carries `destructible`, stamped by `tools/miami/py/grid.py`): every building except the heroes (`MIAMI_HERO_IDS`, drawn by their own views; #1573 gives them their own collider parts and MI14 their own chunks). A room option switches the whole model (`MIAMI_DESTRUCTION=0` on the server turns it off; the Hello tells the client).

**Fracture** (`shared/world/miami/poly-fracture.ts`, pure and deterministic):
- Frame: yaw = the length-weighted dominant edge direction mod 90 degrees, worked out without trigonometry; origin at the middle of the prisms' bounding box in that turn, to the centimetre (not the outline's first vertex). Every vertex is put on a 1 mm lattice in the frame, and coordinates within 0.2 m of each other are merged onto one line, so a wall the data leaves a few centimetres off straight is straight.
- Grid, per prism: lines at its bounding box's ends and on its walls that lie along a frame axis (the longest first, none within a metre of one already kept, or 2/7 of the cell if that is more), then gaps wider than the cell split evenly.
- Storey bands: equal bands of about 3.4 m from the base to the roof (`Storeys`: `ground = floorHeight`), so `storeyFloor` holds.
- Pieces, in id order: per prism, per band, **wall** pieces (an edge along a frame axis cut at the grid lines it crosses, any other edge cut evenly into pieces a cell long at most; one straight piece a chunk, an oriented box 0.3 m thick inside the outline); **slab** tiles 0.3 m thick (each band's floor above the first, per grid cell inside the outline: a box, or for a cell an edge runs through its exact clipped shape as convex pieces); **partition** panels 0.14 m thick on every other inner grid line with gaps for doorways (the rooms a blown facade shows); **roof** tiles 0.3 m thick at the prism's top, last.
- A size ladder keeps a building under about 1,000 chunks: cell 3.5 m and one storey a band for ordinary buildings, wider cells and two to four storeys a band for the biggest.
- A chunk (`Chunk`) holds its world centre, its half extents in its own turn and that turn (`yaw`), so anything reading a chunk as a box is right about where it is. The rules (touching, support, storeys, lopsided) run on each chunk's box in the building's frame (`Table.rule`), so they are the core city's rules unchanged.

**Rules** (the core's, `shared/destruction.ts`): buildings of four bands or more stand by the tower storey rule (a band fails under half its wall length, three failed bands crush to the street, a lopsided failure topples); lower ones by connection plus `hangingWalls`. They differ from the kit's in two places, both for polygon buildings only. `wallReach`: a polygon building's floor tiles run out under its walls, so only a wall that had no wall under it when whole counts as standing on a slab. `storeyWalls`: a prism that starts part-way up a band has a first row that doesn't count as load-bearing, and a band with no wall starting at its floor counts every wall piece in it.

**Topples.** A topple is worked out in the building's frame (`toppleBlockOf`) and falls along one of the building's own four axes. Its obstacles are the Miami buildings round it (their roof heights from the blockout, or what still stands of a fractured one), each as its real outline clipped to the strip the tower falls along (the block's width across, shrunk 0.3 m, beyond the hinge): `ToppleObstacle.outline`, `toppleSpan`. A neighbour that only stands beside the strip is no obstacle, where its bounding box in the frame used to be one. A kit toppler is unchanged (a checksum over 72 kit falls is the same as before). Where a polygon toppler lands it breaks every chunk of the building it lands on across the whole width of its swath (`toppleBreaks`), and crushes (250) whoever and whatever is under the block's own shadow (`toppleUnder`), not along its centre line. Neighbours are fractured at their first hit; the debris field and the mound are placed back through the frame (`Mound.yaw`).

**Ids and wire:** see Destruction ids in §5. Chunk ids were already 32-bit; Rebuild and Topple building indices are 32-bit too (protocol 143, round-trip tests). A client without the blockout (far from Miami) keeps a polygon building's chunk ids aside and applies them when its blockout loads.

**Lifecycle:** `MiamiZone` owns it. Awake with the blockout loaded, it gives the simulation the polygon source. Going to sleep, and on dispose, it frees the physics zone first, then every fractured building is stood up (clients are told through one Rebuild message) and freed, then the source is taken away (`setPolySource(null)`, which on a client shelves what is down for the next source rather than forgetting it). A room holds at most 48 damaged polygon buildings (`MIAMI_POLY_CAP`, about 16 MB of heap at the size of a big one): past that the one damaged longest ago is rebuilt early, whether or not anyone is near, unless someone stands in it. MI2's kit districts in Miami (today only the development test block) take their name and slot from the grid's canonical districts (`MIAMI_DISTRICT_SLOTS`), exist only while the zone is awake, and are stood up and freed by the zone when it sleeps.

**What it costs:** measured numbers are in `docs/DESTRUCTION.md` ("Miami's polygon buildings"): a first hit is 3 to 13 ms in its tick on the dev box, a bombarded block a mean 2 ms a tick, about 200 KB of heap a damaged building.

**The client** (built 2026-12-12, `docs/DESTRUCTION.md` "The client"): its prediction gets the source while the blockout is loaded and the zone is held, a cut building leaves its tile's massing (`MiamiBlockoutView.setCut`) and is drawn as one mesh on the massing's material (`miami/miami-poly-mesh.ts`, `miami-poly-view.ts`), and a Topple that arrives before the building can be cut is kept (`poly-session.ts`). **Not yet:** fire cells, window holes, venue props (MI14); heroes; the far proxy still shows a collapsed building whole from beyond the massing's range; ground heights other than the datum (the source carries each building's `miamiBaseY` as `base`, the fracture stands its chunks on it and a blast's reach reads the roof from it, but the rules' boxes, topples and mounds still measure from y 0: untested until a field ships); a polygon toppler and a kit building don't see each other.
