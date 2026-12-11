# Seawall crests and shoreline types

[Seawall GeoJSON](../water/seawall-crests-additions-v3.geojson) uses the inherited NAD83 / UTM zone 17N frame, with x east and z south from easting 587042.3982486561 m and northing 2851015.7623790684 m. Its coordinates are local metres. Heights are metres NAVD88. Replace each 4c feature by exact `replaces` ID. The seven new NOAA CUSP shoreline portions have null `replaces` and no wall crest. Brickell Key's separately located inboard points identify the older coping behind the mapped rock toe. [Brickell Key companion controls](../water/brickell-key-inboard-crest-controls.geojson).

## Reproduction

Run from the repository root with Python 3 and packages `laspy[lazrs]`, `numpy`, `pillow`, `pyproj`, `pyshp`, `rasterio` and `shapely`. Keep the Shapefile sidecars together. Download the 86 COPC assets in [seawall-lidar-inputs.csv](seawall-lidar-inputs.csv) into `inputs/copc/`. The other inputs are the NOAA tile index, three NOAA RGB/NIR GeoTIFFs and one USDA RGB/NIR NAIP tile. Preserve the NOAA ortho order shown in the command. [NOAA LiDAR metadata](https://www.fisheries.noaa.gov/inport/item/76028), [NOAA tile index and catalog](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [NOAA RGB/NIR mosaic catalog](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/index.html).

| Local name | Public asset |
| --- | --- |
| `inputs/tileindex_fl2021_miami_dade_m10338.shp` and sidecars | [NOAA shapefile archive](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.zip) |
| `inputs/579000e2853000n.tif` | [NOAA GeoTIFF](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2853000n.tif) |
| `inputs/579000e2850000n.tif` | [NOAA GeoTIFF](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2850000n.tif) |
| `inputs/585000e2853000n.tif` | [NOAA GeoTIFF](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif) |
| `inputs/m_2508015_se_17_030_20251117.tif` | [USDA NAIP GeoTIFF](https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif), [STAC metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117) |

Choose a fresh output filename. Optionally add `--output-candidates /tmp/seawall-candidates.json --review-dir /tmp/seawall-review` to retain intermediate elevations and image chips.

```sh
miami_docs=docs/miami-recreation
seawall_docs="$miami_docs/handoff-5c"
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python3 "$seawall_docs/method/seawall_crests.py" \
  --baseline "$miami_docs/handoff-4c/water/seawall-crests-additions-v2.geojson" \
  --tile-index inputs/tileindex_fl2021_miami_dade_m10338.shp \
  --lidar inputs/copc \
  --noaa-ortho inputs/579000e2853000n.tif \
  --noaa-ortho inputs/579000e2850000n.tif \
  --noaa-ortho inputs/585000e2853000n.tif \
  --naip inputs/m_2508015_se_17_030_20251117.tif \
  --review "$seawall_docs/method/seawall-review-controls.csv" \
  --published "$seawall_docs/water/fisher-shoreline-inspection-evidence.csv" \
  --cusp "$miami_docs/data/shoreline-cusp.geojson" \
  --natural-controls "$seawall_docs/method/seawall-natural-controls.csv" \
  --output /tmp/seawall-reproduced.geojson
```

## Interpretation

Five candidate stations per inherited reach look for the transition from water to a low-chroma hard edge in 0.25 m NOAA imagery from October 21, 2023, then 0.30 m USDA imagery from November 17, 2025 where NOAA tiles do not cover. The 2021 LiDAR search retains LAS classes 1 and 2. Each strip is approximately 2.1 m long and 0.50 m wide. A candidate needs at least nine returns, P95–P05 no greater than 0.16 m and agreement with an overlapping strip shifted 0.30 m inland where it also supplies nine returns. At least two successful stations must be visually checked against the actual top of a hard feature. `crest_m_navd88` is the representative accepted station's P50. Other sample locations and quantiles are in `crest_samples_5c`. Imagery-marker agreement is evaluated at the sample locations, and does not extend the measurement to an entire reach.

New strip estimates carry working vertical uncertainty of ±0.15 m or ±0.20 m where Fisher construction or the change of surface across vintages adds ambiguity. NOAA's open-terrain nonvegetated vertical accuracy was 0.094 m at 95 percent and the stated horizontal specification was ±1.15 m at 95 percent. Neither independently verifies cap-specific elevation or horizontal alignment. The 2021 survey dates are encoded in the COPC filenames. River floodwalls, boats, docks, rock toes, lawn and water can lie near the mapped shoreline. Some apparently coherent returns were cleared after checking the samples against dated photography. The 4c estimates retained without a new direct measure retain their previous uncertainty. [NOAA LiDAR quality and coordinate-system metadata](https://www.fisheries.noaa.gov/inport/item/76028), [NOAA imagery metadata](https://www.fisheries.noaa.gov/inport/item/71599).

Cap width from imagery applies to visible coping where the two edges separate across several pixels, with ±0.30 m working uncertainty. Published width and material on Fisher Island apply only to a visible match with a report section. Published band fields are grouped inspection values. The guardrail field at Section 4 records photographic evidence within the section and leaves its endpoints unlocated. Fisher's reconstructed Resident Marina and Brickell Key construction grades require newer surveys for current crest. Palm's 2025 living-wall replacement has no positively identified 4c match. [Fisher Island 2023 inspection, cap and guardrail photograph](https://www.fisherislandfica.com/wp-content/uploads/2023/08/2023-08-26-FICA-Seawall-Assessment_Inspection-Report-_R2_S.pdf#page=30), [Brickell Key coastal resiliency study](https://www.cumminscederberg.com/portfolio/brickell-key-island-coastal-resiliency-study/), [Palm Island replacement](https://www.kinddesigns.com/projects/palm-island/).

The natural-reach controls clip the existing NOAA CUSP shoreline in local coordinates where RGB/NIR imagery shows a beach or natural vegetated fringe. The mangrove classifications indicate the visible shoreline growth form, with species or exact boundary unconfirmed. Rock and natural-edge nulls are inapplicable sea-wall heights. Waterline and beach features inherit the approximate CUSP MHW proxy. Credit NOAA National Geodetic Survey and NOAA Digital Coast for the CUSP, imagery and distributed LiDAR. Credit USDA Farm Production and Conservation Business Center for NAIP. The private Fisher report is cited for selected factual observations and dimensions. [NOAA CUSP collection](https://www.fisheries.noaa.gov/inport/item/60812), [Watson boat-ramp project vegetation context](https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2021/210690.pdf#page=55).

## Remaining measurements

Of the inherited reaches, 24 with no prior crest gained a direct top measurement (465.50 m), and 82 old strip proxies were upgraded (1,633.05 m). Crests remain open on 586 inherited reaches of vertical wall or bulkhead (11,406.99 m) and 357 inherited heights remain estimates, with most open hard-wall footage in Venetian, South Beach Bay and Brickell Key. Other inherited nulls cover 105 rock or mangrove shorelines (1,982.13 m). The four Brickell Key inboard points are additional observations on a different line. Lengths refer to the reach records rather than the total length each lidar strip directly resolves.

## Input integrity and output checks

SHA-256 fingerprints of the four source rasters, in command order.

```text
fcc8da53dd98af921612623c39f389cfb92aa5f97ab8cd8b7ab578f163b5f858  579000e2853000n.tif
5262a13c3edf4de4cab8e760dc3e48f4390181fe8af22a6788840af7c147c61d  579000e2850000n.tif
276a832aa671e32798d0dac675a5411bbe83f8675aaf2ede242c6a40b9438c95  585000e2853000n.tif
2032ffdafea8bcd21662c6e408c5923251c45cebe2d1b6b191ae794a4f380d3f  m_2508015_se_17_030_20251117.tif
```

```sh
python3 "$seawall_docs/method/seawall-qa.py" \
  "$miami_docs/handoff-4c/water/seawall-crests-additions-v2.geojson" \
  /tmp/seawall-reproduced.geojson
cmp /tmp/seawall-reproduced.geojson "$seawall_docs/water/seawall-crests-additions-v3.geojson"
```
