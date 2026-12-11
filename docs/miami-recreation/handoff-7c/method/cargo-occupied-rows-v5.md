# Occupied container row segments

The [delta GeoJSON](../islands/dodge-island-portmiami/cargo-occupied-rows-delta-v5.geojson) contains eight visible occupied row segments on an open pad in the east cargo yard, west of the denser RTG-served stacks. The observations use the November 17, 2025 USDA NAIP image at 0.30 m ground sample distance. Distinct container roofs, stack edges and intervening open pavement were checked against the crop. Polygons follow visually traceable roof bands, with short internal gaps retained where the rest of the band was unambiguous. The working horizontal allowance is ±4 m for orthophoto registration, stack-height displacement and edge reading. [NAIP tile](https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif), [capture metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117), [USDA license](https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery).

The rows are observations of occupied portions on the capture date. The eight segments occupy five distinct visible lanes and exclude obstructed or ambiguously aligned stacks, white staging units, empty positions, the dense stacks across the aisle and the rest of the terminal. The v4 polygons characterize broad storage groups at December 2026 image scale. Current row limits and a published operator block inventory remain unresolved. The Seaboard RFP calls for assessment of existing stacks and future design of block geometry. [Seaboard Marine RFP](https://www.seaboardmarine.com/notices/request-for-proposal-port-miami-container-terminal/).

The [review controls](cargo-occupied-row-controls-v5.csv) store the four picked corners per segment in a rotated 1560 × 900 pixel crop. To reconstruct the crop, set the top-left corner to local x = −2500 m and z = 560 m. The increasing column direction is 2.7° south of east at 0.30 m per pixel. The increasing row direction is perpendicular toward the yard's south side. Reproject the USDA raster into that affine transform with the project EPSG:26917 origin. The script applies the same transform to the reviewed crop coordinates. It saves the polygon data without saving imagery.

```sh
method=docs/miami-recreation/handoff-7c/method
python3 "$method/build-cargo-occupied-rows-v5.py" \
  --controls "$method/cargo-occupied-row-controls-v5.csv" \
  --out /tmp/miami-occupied-row-replay.geojson
```
