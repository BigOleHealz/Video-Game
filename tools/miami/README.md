# tools/miami: real Miami data pipeline (MI0)

Builds `assets/miami/` and `docs/miami/approximations.md` for the real-Miami area ([docs/MIAMI-ISLAND.md](../../docs/MIAMI-ISLAND.md)) from clean sources only. Nothing here runs in the game build; the outputs are committed. County GIS data is a cross-check only and never reaches `assets/`.

| Step | Script | Source | Writes |
| --- | --- | --- | --- |
| 1 | `py/overture.py` | Overture Maps 2026-11-18.0 GeoParquet on S3 (OpenStreetMap-sourced features only), NOAA CUSP shoreline from the pinned packet | `.cache/footprints.json`, `.cache/building-parts.json`, `assets/miami/streets.json`, `rail.json`, `landuse.json`, `shoreline.json` |
| 2 | `py/lidar.py heights` | NOAA 2021 Miami-Dade LiDAR, COPC tiles on S3 (`py/lidar-tiles.json` indexes the 282 tiles) | `.cache/heights.json`, `.cache/part-heights.json` |
| 3 | `py/landmarks.py` | the research packet's landmark and nightlife CSVs at commit `7bc65fb` | `.cache/landmarks.json` (+ `.cache/landmark-crosscheck.json`, county ids, local only) |
| 4 | `py/build.py` | the three above + Overture places (to pick a landmark's footprint) | `assets/miami/buildings.json`, `landmarks.json`, `meta.json`, `docs/miami/approximations.md` |
| 5 | `py/codex_civic.py` | Codex lane A civic drops via `codex_sources` (git blobs of `codex/miami-specs-5a`; add a newer branch to `LANES` and re-run) | `assets/miami/civic.json`; merges 20 civic rows into `landmarks.json` and `landmark` into `buildings.json` (a full `landmarks.py`/`build.py` run does the same through `civic.json`); a Phase notes block in `docs/miami/approximations.md` |
| 6 | `py/crossings.py` | `py/crossings-manifest.json`, `assets/miami/streets.json`, NOAA 2021 LiDAR (classes 2 and 17, corridor cells cached in `.cache/crossings/`), the packet's bridge-deck CSVs at `7bc65fb`, `a8a17c91` and `03aca5e0` (only `s` and height kept) | `assets/miami/crossings.json` (MI4) |
| check | `py/county_check.py` | the packet's county footprints and heights | a report outside the repo (`/mnt/project-files/miami-island/mi0/county-crosscheck.md`) |

```
pip install -r tools/miami/py/requirements.txt
cd tools/miami/py
python3 overture.py                     # ~30 s cold; cached in tools/miami/.cache (gitignored)
python3 lidar.py heights --footprints ../.cache/footprints.json --out ../.cache/heights.json --shift 0.25,0.75
python3 lidar.py heights --footprints ../.cache/building-parts.json --out ../.cache/part-heights.json --shift 0.25,0.75
python3 landmarks.py
python3 build.py
python3 crossings.py                    # MI4 bridges and causeways (--only macarthur to redo one)
python3 county_check.py                 # optional, local report
python3 lidar.py spot                   # optional: the method against the packet's LiDAR controls
cd ../../.. && pnpm test -- tools/miami # spot checks, register coverage, appearance vs status, rights
```

The LiDAR pass reads each needed tile whole (classes 2 and 6 kept) and caches it under `.cache/lidar/` (about 4.3 GB for the whole area; ~5 minutes cold). DuckDB's httpfs extension can't be downloaded in cloud sessions, so Overture is read with pyarrow over HTTPS range requests.

**Frame:** UTM 17N, `local x = E − 587042.398`, `z = 2851015.762 − N`, world = local + (4500, 4100). The NAD83(2011) LiDAR sits about 0.25 m east and 0.75 m south of OSM footprints (measured on 390 isolated OSM buildings); `--shift 0.25,0.75` moves outlines by that only while sampling.

**Heights:** LiDAR class-6 P90 inside the footprint (2 m in) minus class-2 P50 in a 3–12 m ring, the packet's own method; then published/planned heights for buildings that changed after 2021, OSM tags, levels × 3.2 m, an area estimate. Every record carries `roofSource` and `roofConfidence`; every estimate is in the register.

**Open:** `MSL_NAVD88` (NOAA Virginia Key 8723214 datums) couldn't be looked up: tidesandcurrents.noaa.gov is not on the cloud network allowlist. Put the datums in `py/msl.json` (`{station, epoch, MSL_m, NAVD88_m, MSL_NAVD88_m, source_url}`) and re-run `build.py`.

## Codex research drops (ingest)

`py/codex_sources.py` resolves the newest file per name from the `codex/miami-specs-*` branches (`LANES` lists the branch per lane; newest handoff folder, then highest `-vN`, wins). Three re-runnable ingests read it and write `assets/miami/`:

| Lane | Script | Writes |
| --- | --- | --- |
| a civic | `py/codex_civic.py` | `civic.json`, civic rows in `landmarks.json`/`buildings.json` |
| b photos, looks, transit | `py/codex_appearance.py` | `appearance.json`, `transit.json`, `photo-register.json` (references only, no images), `photo-credits.json` |
| c water, ground, crossings | `py/codex_water.py` | `water/` (bathymetry.bin + json, seawalls, beach, grade breaks, bridges, marinas, port, sources) |

New drop (e.g. 6a): `git fetch origin 'refs/heads/codex/*:refs/remotes/origin/codex/*'`, add the branch to `LANES`, run the script, run `pnpm exec vitest run tools/miami`. County-derived values are dropped and counted; photos never ship.
