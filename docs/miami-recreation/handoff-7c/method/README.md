# Replaying the 6c measurements

The five `-v4.py` scripts recover the numerical analysis and export programs run as inline Python during 6c. Input paths are now command-line arguments. `crest-review-controls-v4.csv` holds the original imagery-review decisions and does not supply crest heights. The berth script retains the original obstruction exclusion and 1.2 m minimum for accepted historical cap-area station samples. The cap-width script retains the documented visual exclusions. The portal script retains the original patch geometry. Use a fresh scratch location for outputs. The `-v4` names in scratch are intentional for comparison with the 6c handoff.

## Inputs

- Install Python packages `laspy[lazrs] numpy shapely pyproj pyshp rasterio pillow`. The scripts reuse the project-frame and COPC helpers in `handoff-5c/method`.
- Download and unpack the NOAA COPC tile-index archive with all Shapefile sidecars. Keep the original LAZ basenames. Pass the directory holding the locally downloaded tiles as `--lidar`, repeating the flag for each separate cache. For the headwalls, the tiles covering each 180 m query square are listed in the 6c surface-control table. For historical berths 4–6, use the tiles listed in the 6c observation table. For the crest screen, select all indexed tiles intersecting the 17 m-padded reach midpoints. The historical screen uses the NOAA grid with the inherited EPSG:26917 frame origin directly, while the portal and berth programs use the 5c helper's NAD83(2011) to NAD83 transform. Heights retain distributed metres NAVD88. [NOAA dataset 10338](https://www.fisheries.noaa.gov/inport/item/76028), [NOAA LAZ catalog](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [NOAA tile-index archive](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.zip).
- Download the NOAA coastal RGBN tiles `579000e2850000n.tif`, `579000e2853000n.tif`, `585000e2853000n.tif`, `576000e2853000n.tif`, and `582000e2853000n.tif`. They are dated October 21, 2023. The fallback 2025 USDA NAIP tile is dated November 17, 2025 and named `naip.tif` in the example. The image sources remain external. [NOAA imagery metadata](https://www.fisheries.noaa.gov/inport/item/71599), [NOAA imagery index](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/index.html), [USDA NAIP tile](https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif).

## Commands

Run from the repository root. Set `inputs` to the folder containing the NOAA index and image files and `lidar` to your LAZ directory. The cap-width program can also read the checked-in 6c crest GeoJSON. The portal height replay needs only the point cloud because the imagery-review patch coordinates are encoded in the script. The crest screen writes reference contact sheets to scratch.

```sh
method=docs/miami-recreation/handoff-7c/method
inputs=/path/to/downloaded/inputs
lidar=/path/to/downloaded/copc-tiles
index="$inputs/tileindex_fl2021_miami_dade_m10338.shp"
replay=$(mktemp -d)
export PYTHONDONTWRITEBYTECODE=1

python3 "$method/screen-crest-strips-v4.py" --tile-index "$index" --lidar "$lidar" \
  --ortho "$inputs/579000e2850000n.tif" "$inputs/579000e2853000n.tif" \
  "$inputs/585000e2853000n.tif" "$inputs/naip.tif" "$inputs/576000e2853000n.tif" \
  --out "$replay/crest-candidates"
python3 "$method/export-crest-strips-v4.py" \
  --candidates "$replay/crest-candidates/candidates-brickell-key-all.json" --out "$replay"
python3 "$method/measure-cap-widths-v4.py" \
  --crests "$replay/water/seawall-crests-additions-v4.geojson" \
  --ortho "$inputs/579000e2850000n.tif" "$inputs/579000e2853000n.tif" \
  "$inputs/585000e2853000n.tif" "$inputs/naip.tif" \
  --out "$replay/water/seawall-cap-widths-v4.csv"
python3 "$method/measure-headwalls-v4.py" --tile-index "$index" --lidar "$lidar" \
  --out "$replay/headwalls"
python3 "$method/measure-berth-caps-v4.py" --tile-index "$index" --lidar "$lidar" \
  --ortho "$inputs/582000e2853000n.tif" --out "$replay/berths"
```

Compare the replay files to `handoff-6c/water` and `handoff-6c/islands/dodge-island-portmiami`. Compare CSVs after decoding rows if your Python setup changes line endings. Compare the exact source tiles and imagery order before interpreting a missing or shifted candidate.
