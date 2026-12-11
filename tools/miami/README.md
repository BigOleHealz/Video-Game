# tools/miami: real Miami data pipeline (MI0)

Builds `assets/miami/` and `docs/miami/approximations.md` for the real-Miami area ([docs/MIAMI-ISLAND.md](../../docs/MIAMI-ISLAND.md)) from clean sources only. Nothing here runs in the game build; the outputs are committed. County GIS data is a cross-check only and never reaches `assets/`.

| Step | Script | Source | Writes |
| --- | --- | --- | --- |
| 1 | `py/overture.py` | Overture Maps 2026-11-18.0 GeoParquet on S3 (OpenStreetMap-sourced features only), NOAA CUSP shoreline from the pinned packet | `.cache/footprints.json`, `.cache/building-parts.json`, `assets/miami/streets.json`, `rail.json`, `landuse.json`, `shoreline.json` |
| 2 | `py/lidar.py heights` | NOAA 2021 Miami-Dade LiDAR, COPC tiles on S3 (`py/lidar-tiles.json` indexes the 282 tiles) | `.cache/heights.json`, `.cache/part-heights.json` |
| 3 | `py/landmarks.py` | the research packet's landmark and nightlife CSVs at commit `7bc65fb` | `.cache/landmarks.json` (+ `.cache/landmark-crosscheck.json`, county ids, local only) |
| 4 | `py/build.py` | the three above + Overture places (to pick a landmark's footprint) | `assets/miami/buildings.json`, `landmarks.json`, `meta.json`, `docs/miami/approximations.md` |
| 5 | `py/handfix.py derive`, then `apply` | NOAA 2021 LiDAR roof plan + the shipped OSM outlines | `py/handfix.json` (committed); `apply` patches `buildings.json`, `meta.json` and the register in place (build.py also applies it) |
| 6 | `py/coast.py` | `assets/miami/shoreline.json` (NOAA CUSP) + `landuse.json` (OSM beach and sand) | `packages/shared/src/world/miami/coast-data.ts` (the game's Miami lands, MI3) |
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
python3 county_check.py                 # optional, local report
python3 lidar.py spot                   # optional: the method against the packet's LiDAR controls
cd ../../.. && pnpm test -- tools/miami # spot checks, register coverage, appearance vs status, rights
```

The LiDAR pass reads each needed tile whole (classes 2 and 6 kept) and caches it under `.cache/lidar/` (about 4.3 GB for the whole area; ~5 minutes cold). DuckDB's httpfs extension can't be downloaded in cloud sessions, so Overture is read with pyarrow over HTTPS range requests.

**Frame:** UTM 17N, `local x = E − 587042.398`, `z = 2851015.762 − N`, world = local + (4500, 4100). The NAD83(2011) LiDAR sits about 0.25 m east and 0.75 m south of OSM footprints (measured on 390 isolated OSM buildings); `--shift 0.25,0.75` moves outlines by that only while sampling.

**Hand fixes (`py/handfix.py`):** outlines OSM gets wrong are redrawn from the LiDAR roof plan (class-6 points rasterised at 0.5 m, fitted with right angles or simplified, ≤ 16 corners, clipped to the neighbours' OSM footprints; `outlineSource: 'lidar-2021-hand'`), and each `tower-in-podium` polygon gets either a shaft part traced from the LiDAR (`pt-lidar-<id>-<n>`) or `towerIds` naming the neighbouring OSM tower whose roof overhangs it.

**Heights:** LiDAR class-6 P90 inside the footprint (2 m in) minus class-2 P50 in a 3–12 m ring, the packet's own method; then published/planned heights for buildings that changed after 2021, OSM tags, levels × 3.2 m, an area estimate. Every record carries `roofSource` and `roofConfidence`; every estimate is in the register.

**Open:** `MSL_NAVD88` (NOAA Virginia Key 8723214 datums) couldn't be looked up: tidesandcurrents.noaa.gov is not on the cloud network allowlist. Put the datums in `py/msl.json` (`{station, epoch, MSL_m, NAVD88_m, MSL_NAVD88_m, source_url}`) and re-run `build.py`.
