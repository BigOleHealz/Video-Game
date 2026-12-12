# tools/miami: real Miami data pipeline (MI0)

Builds `assets/miami/` and `docs/miami/approximations.md` for the real-Miami area ([docs/MIAMI-ISLAND.md](../../docs/MIAMI-ISLAND.md)) from clean sources only. Nothing here runs in the game build; the outputs are committed. County GIS data is a cross-check only and never reaches `assets/`.

| Step | Script | Source | Writes |
| --- | --- | --- | --- |
| 1 | `py/overture.py` | Overture Maps 2026-11-18.0 GeoParquet on S3 (OpenStreetMap-sourced features only), NOAA CUSP shoreline from the pinned packet | `.cache/footprints.json`, `.cache/building-parts.json`, `assets/miami/streets.json`, `rail.json`, `landuse.json`, `shoreline.json` |
| 2 | `py/lidar.py heights` | NOAA 2021 Miami-Dade LiDAR, COPC tiles on S3 (`py/lidar-tiles.json` indexes the 374 tiles: the Miami sea's 282 and, since #1335, those under Key Biscayne and southern Virginia Key) | `.cache/heights.json`, `.cache/part-heights.json` |
| 3 | `py/landmarks.py` | the research packet's landmark and nightlife CSVs at commit `7bc65fb` | `.cache/landmarks.json` (+ `.cache/landmark-crosscheck.json`, county ids, local only) |
| 4 | `py/build.py` | the three above + Overture places (to pick a landmark's footprint) | `assets/miami/buildings.json`, `landmarks.json`, `meta.json`, `docs/miami/approximations.md` |
| 5 | `py/handfix.py derive`, then `apply` | NOAA 2021 LiDAR roof plan + the shipped OSM outlines | `py/handfix.json` (committed); `apply` patches `buildings.json`, `meta.json` and the register in place (build.py also applies it) |
| 6 | `py/coast.py` | `assets/miami/shoreline.json` (NOAA CUSP) + `landuse.json` (OSM beach and sand) | `packages/shared/src/world/miami/coast-data.ts` (the game's Miami lands, MI3) |
| 7 | `py/blockout.py` | `assets/miami/buildings.json`, `streets.json`, `landuse.json`, `landmarks.json` + the lands in `coast-data.ts` | `packages/shared/src/world/miami/blockout-data.ts` (MI3: buildings as massing, streets, grass and sand, each building's cell and each tile's district; lazy, not in the shared index) and `assets/miami/tiles/index.json` (F1: districts as tile sets, per-tile boxes and counts) |
| 8 | `py/codex_civic.py` | Codex lane A civic drops via `codex_sources` (git blobs of `codex/miami-specs-6a`, which builds on 5a; 6a photo files are deltas and are layered over 5a, the 6a site-controls table is read as `siteControls`; add a newer branch to `LANES` and re-run) | `assets/miami/civic.json`; merges 20 civic rows into `landmarks.json` and `landmark` into `buildings.json` (a full `landmarks.py`/`build.py` run does the same through `civic.json`); a Phase notes block in `docs/miami/approximations.md` |
| 8b | `py/codex_sb_landmarks.py` (`--plot DIR` draws the data plot) | Codex handoff-2 South Beach additions (git blobs of `codex/miami-specs-2`; handoff-3's newer rows and stand positions on `codex/miami-specs-3` as cross-checks and locators only), `buildings.json`, `streets.json`, `landuse.json`, `shoreline.json`, Overture places (locator), NOAA 2021 LiDAR (COPC range reads, the Ocean Rescue HQ roof) | `assets/miami/sb-landmarks.json` (#1333, packet-local); merges 28 rows (Post Office filled, not replaced) and the Park Central, Delano and Congress roofs into `landmarks.json`, `landmark` into `buildings.json`, and its block plus the Spot checks table into `docs/miami/approximations.md`. Run after `codex_civic.py`; `landmarks.py`/`build.py` do the same from `sb-landmarks.json`. Re-run `places.py` after it (landmark hotel names) |
| 8c | `py/nightlife.py` (`--plot DIR` draws the two data plots, `--check` verifies) | the pinned `nightlife-southbeach.csv` + Codex handoff-2 `nightlife/nightlife-southbeach-additions.csv` and `nightlife-brickell.csv` (in the repo), `landmarks.json`, `buildings.json`, Overture places (locator) | `assets/miami/nightlife.json` (#1334, 34 venues, packet-local); the nightlife names (parodies in `landmarks.DECO_NAMES`) and the two pending venue footprints into `landmarks.json`, `landmark` into `buildings.json`, its block in `docs/miami/approximations.md`. Run after `codex_sb_landmarks.py`, then `places.py` (a venue's name goes only on its own footprint) |
| heroes | `src/hero-footprints.ts` (`pnpm --filter @game/miami hero-footprints`) | `assets/miami/buildings.json` and `MIAMI_HEROES` | `assets/miami/hero-footprints.json` (the hero hotels' footprints the client reads; run after steps 4 or 5 or a new hero; `src/facades.test.ts` fails while it is stale) |
| grid | `py/grid.py` | `assets/miami/buildings.json` | stamps each building's `owner` point (area centroid, or a point inside the footprint) and 64 m `cell` (F1, #1569); build.py and `handfix.py apply` do the same. `--check` fails on stale stamps |
| 9 | `py/crossings.py` (then `py/crossings_bake.py`, which it runs) | `py/crossings-manifest.json`, `assets/miami/streets.json`, NOAA 2021 LiDAR (classes 17 and 2), the packet's deck controls; the bake reads the lands in `coast-data.ts` | `assets/miami/crossings.json` (MI4 decks), then `sections`/`road` in it and `packages/shared/src/world/miami/crossings-data.ts` (runtime copy + seawall landings, #1570) |
| places | `py/places.py` (with `py/places_map.py`, `py/parody.py`) | Overture Maps places 2026-11-18.0 (CDLA-Permissive-2.0 and CC0 sources only) + `assets/miami/buildings.json`, `streets.json`, `landmarks.json`, `tiles/index.json` | `assets/miami/places.json` (#1342: businesses on their footprints, storefront types, generated parody names, packet-local) and `py/places-name-hashes.json` (hashes of the real names the no-real-name test checks); shipped as the table `miami/places`. `--check` fails on stale files. Re-run after `blockout.py` or a footprint change |
| furniture | `py/furniture.py` | Codex handoff-2 `ground/street-furniture.csv` (newest in lane b, `codex_sources`) + `assets/miami/streets.json`, `landuse.json`, `shoreline.json` | `assets/miami/street-furniture.json` (#1340: mapped bus stops, shelters and lamps packet-local and tied to streets, the 15 streetscape typologies matched to street ids, Ocean Drive's design controls, a default per street class); read with `shared/world/miami/furniture.ts`. `--check` fails on a stale file. Re-run after `overture.py` or a street change |
| waterfront | `py/waterfront.py` (plots: `py/waterfront_plot.py OUT_DIR`, needs matplotlib) | `assets/miami/shoreline.json` (NOAA CUSP), `water/seawalls.json`, `water/port.json`, `water/marinas.json`, `water/beach.json`, `landuse.json`, `buildings.json`, `streets.json`, the shipped DEM `ground/`, and the raw handoff-2 `ground/seawalls.geojson` and `islands/*/features[-v2].geojson` on main (each frame-checked) | `assets/miami/waterfront.json` (#1341: every metre of CUSP shore in the sea typed, hard edges with a NAVD88 crest and its basis, Codex reaches off the shore, promenades, piers/breakwaters/berths/marinas; packet-local); read with `shared/world/miami/waterfront.ts` (`edgeAt`, `crestYAt`). `--check` fails on a stale file. Re-run after `overture.py`, `codex_water.py` or a DEM change |
| islands | `py/islands.py` (+ `py/beyond.py`, `py/footprint_source.py`) | the packet's 17 NOAA CUSP island outlines (`docs/miami-recreation/data/islands/`), the handoff-2 island collections (frame-checked), Overture 2026-11-18.0 buildings and NOAA 2021 LiDAR for Key Biscayne and southern Virginia Key | `island` on every island building in `buildings.json` (build.py calls it too) and the post-2021 statuses; `beyond.py` writes `assets/miami/buildings-beyond.json` (#1335: buildings centred south of the sea, `beyondSea: true`); the island block of `docs/miami/approximations.md` (coverage, heights vs the packet, controls, placement checks, uncovered lands). `--check` fails on stale tags or a stale block. `--footprints osm` (default) is the footprint source switch; `county` refuses without `--county-clearance <letter-ref>` |
| island realm | `py/island_realm.py` (`--plot DIR` draws one plot per island group, `--check` verifies) | the packet's 17 NOAA CUSP island outlines (archive SHA-256 checked), terrain and vegetation summaries, the 34 waterfront/landmark controls and height controls, the 10 m vegetation proxy and the Miami Beach tree points (`docs/miami-recreation/data/islands/`), the handoff-2 island collections (all frame-checked), `streets.json`, `landuse.json`, `buildings.json`, `coast-data.ts`, and Overture 2026-11-18.0 segments over the islands (OSM access tags; cache `overture-islands`, ~4 s) | `assets/miami/islands.json` (outlines unsimplified with holes, record/ring ids, DEM summary, `beyondSea`, road `access`), `island-streets.json` (island tags and OSM `access` on streets.json segments; native-OSM ways and the parts past the sea wall with geometry and `widthSource`), `island-features.json` (OSM public realm), `island-landmarks.json` (34 controls with stated uncertainty), `vegetation-density.json` (0..1 hint per world 64 m cell, tree counts only); all packet-local (#1336). Also its block in `docs/miami/approximations.md` (the placement diff). Re-run after `overture.py` or `coast.py` |
| move | `py/reframe.py` (`--to-local`: convert a pre-#1644 branch's world-frame data once) | `frame.SEGMENTS` / `MIAMI_ORIGIN` | checks the move is whole 256 m tiles each way and re-runs the generators (`coast.py`, `blockout.py`, `crossings_bake.py`); then `pnpm miami:hash`. The data is packet-local and never moves. |
| check | `py/county_check.py` | the packet's county footprints and heights | a report outside the repo (`/mnt/project-files/miami-island/mi0/county-crosscheck.md`) |

```
pip install -r tools/miami/py/requirements.txt
cd tools/miami/py
python3 overture.py                     # ~30 s cold; cached in tools/miami/.cache (gitignored)
python3 lidar.py heights --footprints ../.cache/footprints.json --out ../.cache/heights.json --shift 0.25,0.75
python3 lidar.py heights --footprints ../.cache/building-parts.json --out ../.cache/part-heights.json --shift 0.25,0.75
python3 landmarks.py
python3 build.py                        # applies py/handfix.json
python3 handfix.py derive               # only to re-trace: Clevelander outline, tower shafts (~10 s, 25 tiles)
python3 handfix.py apply                # patch the shipped files without a full rebuild
python3 coast.py                        # Miami lands -> shared coast-data.ts; also lists buildings and streets over water; --plot out.png draws it
python3 codex_sb_landmarks.py           # #1333: South Beach additions (after codex_civic.py); then places.py
python3 nightlife.py                    # #1334: nightlife table (after codex_sb_landmarks.py); then places.py
python3 grid.py                         # owner points + cells into buildings.json (build.py does it too); --check to verify
python3 blockout.py                     # MI3 blockout -> shared blockout-data.ts + tiles/index.json (run after coast.py); --check to verify
python3 crossings.py                    # MI4 decks (needs the LiDAR cache); runs crossings_bake.py
python3 crossings_bake.py               # re-bake game heights + landings only (after coast.py or a manifest tweak), no network
python3 beyond.py                       # #1335: Key Biscayne + southern Virginia Key -> buildings-beyond.json (~3 min cold)
python3 islands.py                      # #1335: island tags + the register's island block; --check to verify
python3 island_realm.py                 # #1336: island land, streets, public realm, controls, vegetation; --check, --plot DIR
python3 county_check.py                 # optional, local report
python3 lidar.py spot                   # optional: the method against the packet's LiDAR controls
cd ../../.. && pnpm test -- tools/miami # spot checks, register coverage, appearance vs status, rights
```

The LiDAR pass reads each needed tile whole (classes 2 and 6 kept) and caches it under `.cache/lidar/` (about 4.3 GB for the whole area; ~5 minutes cold). DuckDB's httpfs extension can't be downloaded in cloud sessions, so Overture is read with pyarrow over HTTPS range requests.

**Frame:** UTM 17N, `local x = E − 587042.398`, `z = 2851015.762 − N`, world = local + `MIAMI_ORIGIN` = (4500, −8188) (north of the original map since 2026-12-11; it was (4500, 4100)). `MIAMI_ORIGIN` is repeated in `py/frame.py`, `src/data.ts` and shared `world/miami/frame.ts`, and the segments table in `py/frame.py` `SEGMENTS` and `frame.ts` `MIAMI_SEGMENTS`; `src/frame.test.ts` ties them. Every committed data file is packet-local and says `"frame": "packet-local"` (#1644); generators read it placed (`frame.load_placed`, the keys in `tools/miami/frame-fields.json`) and a world-metre writer writes through `frame.unplace`. Only the generated modules hold world metres. The NAD83(2011) LiDAR sits about 0.25 m east and 0.75 m south of OSM footprints (measured on 390 isolated OSM buildings); `--shift 0.25,0.75` moves outlines by that only while sampling.

**Hand fixes (`py/handfix.py`):** outlines OSM gets wrong are redrawn from the LiDAR roof plan (class-6 points rasterised at 0.5 m, fitted with right angles or simplified, ≤ 16 corners, clipped to the neighbours' OSM footprints; `outlineSource: 'lidar-2021-hand'`), and each `tower-in-podium` polygon gets either a shaft part traced from the LiDAR (`pt-lidar-<id>-<n>`) or `towerIds` naming the neighbouring OSM tower whose roof overhangs it.

**Heights:** LiDAR class-6 P90 inside the footprint (2 m in) minus class-2 P50 in a 3–12 m ring, the packet's own method; then published/planned heights for buildings that changed after 2021, OSM tags, levels × 3.2 m, an area estimate. Every record carries `roofSource` and `roofConfidence`; every estimate is in the register.

**Open:** `MSL_NAVD88` (NOAA Virginia Key 8723214 datums) couldn't be looked up: tidesandcurrents.noaa.gov is not on the cloud network allowlist. Put the datums in `py/msl.json` (`{station, epoch, MSL_m, NAVD88_m, MSL_NAVD88_m, source_url}`) and re-run `build.py`.

**Blockout (`py/blockout.py`, MI3):** the buildings of the four districts and the mainland and Miami Beach `outer` ones whose centroid is on a built land (Miami Beach and its sand and north end, Downtown, Spring Garden, Brickell, Brickell Key; never the bay's islands), each as prisms (outline and holes, ground to `roofM`; with OSM parts, the base to the lowest part's roof and each part above it); streets cut at their `bridgeAt`/`tunnelAt` ranges and clipped to those lands; parks and grass clipped to them less the beach, beach and sand to them. Quantised to 0.1 m, varint steps in base64 strings (the format is in the script's docstring and `shared/world/miami/blockout.ts`, which decodes it). Deterministic. `pnpm test -- tools/miami` checks it against the sources (outlines within 0.1 m, the right buildings in, streets on land). The client loads it as its own chunk inside the lazy Miami view; the server's Miami zone imports it (`@game/shared/miami-blockout`).

## Codex research drops (ingest)

`py/codex_sources.py` resolves the newest file per name from the `codex/miami-specs-*` branches (`LANES` lists the branch per lane; newest handoff folder, then highest `-vN`, wins). Three re-runnable ingests read it and write `assets/miami/`:

| Lane | Script | Writes |
| --- | --- | --- |
| a civic | `py/codex_civic.py` | `civic.json`, civic rows in `landmarks.json`/`buildings.json` |
| b photos, looks, transit | `py/codex_appearance.py` | `appearance.json`, `transit.json`, `photo-register.json` (references only, no images), `photo-credits.json` |
| c water, ground, crossings | `py/codex_water.py` (+ `codex_water_bathywest.py`, `_bridges.py`, `_port.py`, `_ground.py`, one per 6c dataset, hooked in) | `water/` (bathymetry.bin + json, bathymetry-west.bin + json, seawalls with crest audit, beach, grade breaks, bridges with interstate/Venetian/Signature tables, marinas with X44 bed, port with tunnel portals, berth caps, crane rails, sources) |

New drop (e.g. 6a): `git fetch origin 'refs/heads/codex/*:refs/remotes/origin/codex/*'`, add the branch to `LANES`, run the script, run `pnpm exec vitest run tools/miami`. County-derived values are dropped and counted; photos never ship.

Lane c tables are packet-local metres (no world coordinates), so a `MIAMI_ORIGIN` move never touches them A dataset whose rows cite a county source is dropped row by row (counts in `water/sources.json`); FDOT values stay. New 7c drop: add its branch to `LANES['c']`, fetch, run `python3 codex_water.py`, then `pnpm exec vitest run tools/miami`.

**Crossings (`py/crossings.py`, `py/crossings_bake.py`, MI4 + #1570):** `crossings.py` measures each carriageway in the manifest (OSM plan, LiDAR deck every 5 m, packet controls kept as `s` + height only). `crossings_bake.py` is pure and offline: sections by CUSP land (segment midpoints, water gaps under 30 m joined), twin carriageways moved apart until their decks meet barrier to barrier (`shift`), the game road where it differs from the measured deck (samples steeper than 8% from both neighbours dropped, eased on land to the flat street at ≤ 4%, open ends on land ramped down at ≤ 7.9%, ends joined end to end at one height, then a design pass that lays the whole profile on AASHTO vertical curves under 7.8%, numpy), and the coast edges each deck lands on (no wall where the soffit is under 2.5 m over the seawall top, parapet without the vehicle rail up to 20.85 m). Deterministic; `pnpm exec vitest run packages/shared/src/world/miami/crossings.test.ts` checks it against the controls, the coast and a drive test.

## Shipping a table to the game (#1551)

The game never reads `assets/miami/` itself: `pnpm assets` builds each registered table into a content-hashed binary
under `dist-assets/miami/` with a manifest id, and the server (`MiamiTables`) and the client's Miami chunk
(`MiamiTablesClient`) load it by that id. To add one (docs/miami/ARCHITECTURE.md section 2, "Data tables"):

1. Add its id to `MIAMI_TABLE_IDS` in `packages/shared/src/world/miami/tables.ts`.
2. Add an entry to `tools/assets/src/miami/registry.ts`: its source files, a schema version, the meta fields it ships,
   and `build`, which returns the sections (per packet-local tile where readers want one tile at a time; columns via
   `encodeColumns`). Keep research-only fields (notes, photo lists, URLs, provenance) out.
3. Add a round-trip case to `tools/assets/src/miami/tables.test.ts` (floats within 1 mm, heights within 0.5 cm).
4. Add its sources to `EXTRA_SHIPPED_DATA` in `tools/miami/src/data-hash.ts` and run `pnpm miami:hash`.
5. Read it with `tables.load('miami/<name>')` (server: from the zone, on wake; client: from the lazy chunk). A decoder
   that turns sections into game structures goes in `packages/shared/src/world/miami/` and stays pure.

Users to come: crossings (#1339), street furniture (#1340), waterfront/port (#1341), places/civic (#1342), islands
(#1336), nightlife (#1334), island land and realm (#1336, packet-local JSON, not yet a table), bathymetry's reader (#1344), the road graph (#1450).
