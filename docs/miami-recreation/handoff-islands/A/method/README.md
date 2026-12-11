# Reproduce the shoreline and survey tables

Run these commands from the repository root. Use the branch baseline's `assets/miami/water/seawalls.json` and `tools/miami/py/frame.py`.

Install `laspy[lazrs]`, NumPy, pyproj, pyshp, rasterio and Shapely in a Python environment. Create a fresh scratch folder for raw inputs and outputs. Use the URLs and status checks in [the source registry](../source-verification.csv).

1. Download and unpack the NOAA tile index (`noaa-index`), including its shapefile sidecars. Keep the original basenames of the COPC tiles. The `lidar_tiles` and `missing_lidar_tiles` columns name the exact indexed point-cloud objects for this replay. The pilot row links its exact COPC object. All the objects share that directory.
2. Retrieve the NOAA RGBN archive tiles by the names in the command below. The source registry lists their exact verified URLs. The NOAA images are October 21, 2023. The LiDAR tiles are 2021 and retain NAVD88 GEOID18 heights in metres.
3. Retrieve the zipped FDEP Dade profile survey (`fdep-profile`). The measured distance/elevation pairs use the section format in `fdep-format`. Surveys predate the upload dates of the zip members.

To build the raw tile file list from the delivered table:

```sh
method=docs/miami-recreation/handoff-islands/A/method
python3 - "$method/../shore-crest-strips-delta.csv" <<'PY'
import csv
import sys

with open(sys.argv[1], newline="") as source:
    tiles = {tile for row in csv.DictReader(source)
             for field in ("lidar_tiles", "missing_lidar_tiles")
             for tile in row[field].split("|") if tile}
print("\n".join(sorted(tiles)))
PY
```

Use the same NOAA-distributed geoid18 LAZ objects with no local height correction. Install copies of downloaded artifacts in any folder passed with `--lidar`. The ortho input filenames below are the catalog basenames. Do not reuse an existing output filename.

```sh
method=docs/miami-recreation/handoff-islands/A/method
inputs=/path/to/downloads
out=$(mktemp -d)
export PYTHONDONTWRITEBYTECODE=1

python3 "$method/measure_shore.py" \
  --tile-index "$inputs/tileindex_fl2021_miami_dade_m10338.shp" \
  --lidar "$inputs/copc" \
  --ortho "$inputs/579000e2850000n.tif" "$inputs/579000e2853000n.tif" \
    "$inputs/582000e2853000n.tif" "$inputs/585000e2853000n.tif" \
    "$inputs/576000e2853000n.tif" "$inputs/582000e2850000n.tif" \
    "$inputs/585000e2850000n.tif" \
  --retrieval-date 2026-12-11 --out "$out/shore-crest-strips-delta.csv"

python3 "$method/fdep_profiles.py" --archive "$inputs/DADPZ.ZIP" \
  --retrieval-date 2026-12-11 --out "$out/fdep-profile-stations-delta.csv"
```

The NOAA hard-edge method builds on the cross-shore step logic in handoff 7c's `measure-crest-steps-v5.py`. This pass starts from the current baseline's open wall geometries, its estimated control reaches on Star, Palm and Hibiscus, and Terminal Island's new shoreline search windows. `shore-anchors.csv` records the new locators. The Terminal windows divide the hard perimeter located by the NOAA CUSP island ring (source record 28625) and visible in the 2023 RGBN image. The Virginia Key, Hobie and Monument locators come from the 2023 NOAA image with CUSP shoreline context.

Each sampled step needs at least four adjacent stations. At each station, a narrow coherent class-2/6 upper strip must have five or more returns, a lower class-2 or class-9 surface at least 0.45 m away vertically, and a neighboring class-2 ground reference. A search of at most 3 m on either side of the inherited line accounts for edge placement. A low RGBN near-infrared signal on the seaward side and a brighter landward sample test alignment. The manual decisions in `ortho-review.csv` additionally require a visibly corresponding hard margin. The retained heights use the P50 of the pooled upper returns and a ±0.35 m working allowance. NOAA's stated open-ground vertical accuracy is 0.094 m at 95% confidence. Classification, shoreline offsets, tide, temporal changes and thin coping can contribute larger uncertainties. Both the horizontal trace support and the vertical accuracy apply locally. Failed strips retain `unmeasured`.

Natural and riprap rows report the median of upper ground-envelope values from 3 m corridors around the indicated shoreline locator. Each station's envelope is the class-2 P90, with at least six returns. Use these as surface strips at the indicated locations. Sea-level effects, fill, armoring changes and vegetation make generalized crests uncertain. Many of the Fisher rock rows use disconnected baseline intervals, so 380 m refers to the sum of parent line segments that returned useful proxies. That length describes the evaluated reaches. The Virginia and Hobie sample lines are terrain guides. The historic engineered extent remains unresolved.

The pilot queries the exact rectangle documented in `docs/miami-recreation/geography/miami-river-hard-edge-crest.md`, with class-2 returns at UTM E 581321.2952–581323.2952 and N 2850428.2602–2850428.7602 m. The full open source tile SHA-256 was `13a7dfa9488ccd9f0d4043c92f29ddd73f40afcdf5c49ad12b88064d3f2edb65`.

The NOAA step and pilot code transform EPSG:6346 to EPSG:26917 and call the packet's `frame.utm_to_local`. FDEP parser converts survey polar offsets in US survey feet from their NAD83 Florida East realization, EPSG:6438 for the September 2020 source and EPSG:2236 for the August 2007 source. It converts elevations from US survey feet using 1200/3937 and reuses the same packet frame. Cite Florida DEP Beach Survey Services and the archived survey contractors, Morgan and Eklund (MAE) and Coastal Planning and Engineer (CPE, archive abbreviation). The source archive SHA-256 was `67d06ada01a3e41aa55737f350ee9f5e943e3ea73be6fb9b58bfc65413a582c5`. Point elevations are published observations and measured dune features still require interpretation.
