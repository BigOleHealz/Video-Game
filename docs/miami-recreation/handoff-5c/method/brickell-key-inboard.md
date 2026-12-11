# Brickell Key and Fisher Island companion controls

## Brickell Key inboard coping

The dated orthophoto shows a narrow bright cap inland of the CUSP shore edge along parts of Brickell Key. The intervening rock toe and shadows make a single water-to-land transition unsuitable for these crest samples. The four retained points are on the inboard cap. Each references the original shoreline line by ID. The property `related_4c_edge_id` identifies the nearby toe or shoreline used to start the search.

The method screens for a bright narrow ridge across at least three of five shoreline-normal image profiles. For each usable station it takes the median of at least nine unclassified or ground LiDAR returns in a strip 0.68 m across and 2.30 m along the ridge. Retention requires at least two qualifying strips, each with a P05–P95 range of 0.15 m or less and a difference between station medians of 0.12 m or less. Review crops confirmed the cap trace for four of seven candidates. A partially shadowed termination, a tree-obscured candidate and a bare construction surface were excluded. The ±0.15 m vertical value is an estimated working uncertainty from the local returns. NOAA's open-ground NVA specification and the cross-vintage alignment do not certify that accuracy on the wall.

Download the original tile and the two cloud tiles. Keep the Shapefile sidecars together. The source catalog identifies the cloud as NAD83(2011) / UTM zone 17N with elevations in metres NAVD88. The local frame follows handoff 4c. [NOAA mosaic metadata](https://www.fisheries.noaa.gov/inport/item/71599), [NOAA bulk mosaic](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/index.html), [NOAA cloud tile catalog](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [tile 318751L](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751L.copc.laz), [tile 318751P](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751P.copc.laz).

Run from the repository root with the same Python environment as the seawall extract and a fresh output path.

```sh
HANDOFF5C=docs/miami-recreation/handoff-5c
python "$HANDOFF5C/method/brickell-key-inboard-crests.py" \
  docs/miami-recreation/handoff-4c/water/seawall-crests-additions-v2.geojson \
  inputs/tileindex_fl2021_miami_dade_m10338.shp inputs/579000e2850000n.tif \
  --lidar inputs/brickell-copc \
  --selected "$HANDOFF5C/method/brickell-key-inboard-selected.txt" \
  --output /tmp/brickell-key-inboard-crest-controls.geojson
```

Omit `--selected` and `--output` to see candidate IDs. Add `--review-dir /tmp/brickell-cap-crops` to inspect placement. Reproducing the full seven-candidate screen requires the overlapping cloud tiles across both Brickell Key groups. The two listed tiles suffice for the four reviewed controls.

## Fisher Island published reach evidence

The 2023 inspection describes individual structures and construction sections. The evidence CSV transcribes selected dimensions and descriptions in metric units, with page references. The match column lists approximate 4c reaches where the section map and dated USDA imagery support the join. Crest ranges apply at the report's section scale. [Fisher Island inspection and section location map](https://www.fisherislandfica.com/wp-content/uploads/2023/08/2023-08-26-FICA-Seawall-Assessment_Inspection-Report-_R2_S.pdf#page=12), [USDA imagery asset metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

```sh
python docs/miami-recreation/handoff-5c/method/fisher-inspection-controls.py \
  /tmp/fisher-shoreline-inspection-evidence.csv
```
