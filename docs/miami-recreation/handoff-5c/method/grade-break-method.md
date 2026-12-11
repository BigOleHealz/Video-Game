# Built grade breaks

[Grade-break additions](../ground/grade-breaks-additions-v3.geojson) supplies 18 LiDAR-supported line portions. Add these to the 4c controls, using the `replaces` links and [item-by-item disposition of the eight prior non-ramp controls](../ground/grade-break-prior-review-v3.csv). The 60 inherited ramp-end records remain estimated approach/deck controls. All geometries use x east and z south from the handoff origin in EPSG:26917. Height values are metres NAVD88.

| Area | Lines | Interpretation |
| --- | ---: | --- |
| Brickell Key | 2 | Short west and east condominium podium or lower-terrace interfaces. West 1.229 to 5.619 m and east 1.869 to 3.834 m. The samples describe exposed 2021 surfaces and their local offsets. Tree cover and shadow limit the adjoining traces and make the architectural association less certain. |
| Bayfront Park | 5 | Four adjacent Tina Hills seat tiers with local rises from 0.310 to 0.400 m. The north amphitheater concourse control spans a 0.466 to 0.530 m cross-edge height change on a sloped shoulder. |
| South Pointe Park | 8 | Individual tiers adjoining the splash-play amphitheater. Median rises from 0.420 to 0.470 m. The design team's Cutwalk statement of 12–18 inches above adjacent park grade describes another feature and supplies no location for an individual interface here. |
| Lummus Park | 3 | Short crest centerlines along the existing coral-rock Serpentine Walkway wall near 7th and 6th Streets. Median cap elevations 2.863–2.913 m, compared with the adjoining west walk at 2.233–2.253 m. The two faces and the wall's full extents remain open. |

The master association confirms Brickell Key's existing Baywalk and landscaped interior. The separate south redevelopment at the former Mandarin Oriental site broke ground in October 2026 and targets 2030. No proposed or demolished podium has been represented as existing. [Brickell Key Master Association](https://websites.kw-ic.com/brickellkeymaster/), [Mandarin Oriental groundbreaking](https://press.mandarinoriental.com/miami-ground-breaking/?lang=eng), [Swire's project description](https://www.swireproperties.com/en/portfolio/current-developments/the-residences-at-mandarin-oriental-miami/).

At Bayfront, the park trust identifies the existing Noguchi amphitheater complex. At South Pointe, the design team describes the playground and seatwall amphitheater. At Lummus, the city's site analysis distinguishes the coral-rock wall at the Serpentine Walkway from the hardpack and dunes on its ocean side. The estimated 4c dune line is 60 m or more seaward of the located wall. [Bayfront Park Management Trust](https://www.bayfrontparkmiami.com/bayfront-park), [South Pointe design team](https://www.archdaily.com/152230/south-pointe-park-hargreaves-associates), [Lummus Park city report](https://miamibeach.novusagenda.com/agendapublic/AttachmentViewer.ashx?AttachmentID=45122&ItemID=20841#page=2), [Lummus Park existing conditions](https://docmgmt.miamibeachfl.gov/WebLink/edoc/265188/Presentation%20Zyscovich%20Architects%20ADCD%20Meeting%202%20%2801-22-21%29.pdf?dbid=0&repo=CityClerk#page=4).

## Precision and fields

Each feature stops at its first and last accepted cross-edge stations. The listed `profiles` give source-backed locations, sample count and upper/lower medians. The strips extend up to 1.5 m each way along the seed trace. Profiles classify candidate point strips on two sides into neighboring surfaces using their modal height bands. Six points per side are the minimum, with at least 66% in each local height band. The between-surface location uses the midpoint between the lower-side and upper-side return distributions nearest the interface. For the cap-centerline method, opposing walk surfaces give way to a narrow raised return slice and a sample of the west walk. The cap line follows the middle of the coherent cluster. `upper_side_along_feature` uses geographic left/right in the line direction. It is `cap_centerline` for the three wall-top traces. The surveyed source yields class 1, 2 and 6 returns. Dated imagery and return continuity guided rejection of roofs, canopies, temporary setups, ramps and ambiguous breaks.

Nine individual step or seating-tier interfaces meet the conditional ±0.15 m local-profile target. Their largest half-gap or straight-fit residual is 0.071–0.104 m. Three multi-station interfaces have wider uncertainty of 0.192–0.308 m. The three short two-station controls and the three Lummus cap-centerline controls leave the target field blank. Width of a cap return cluster is recorded for those walls, distinct from the location of a vertical face. NOAA reports tested open-terrain nonvegetated vertical accuracy of 0.094 m at 95% and a horizontal positional specification of ±1.15 m at 95%. The ≤0.15 m target result only describes the local edge fit inside the cloud. This handoff cannot establish 0.15 m absolute georeferencing, latest construction grades or a survey of hidden risers. [NOAA LiDAR quality metadata](https://www.fisheries.noaa.gov/inport/item/76028).

## Reproduce

Download the seven COPC assets in [the input manifest](grade-break-lidar-inputs.csv) and extract the NOAA tile-index Shapefile with its sidecars. Python needs `laspy[lazrs]`, `numpy`, `pyproj` and `pyshp`, plus `rasterio` and `pillow` for review crops. The reviewed seed table keeps accepted and withheld hypotheses. The script uses the accepted station intervals when drawing the final output. Raw imagery stays at its source. [NOAA cloud catalog](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [NOAA tile index](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.zip).

The review used the October 21, 2023 NOAA mosaic tile `579000e2853000n.tif` for mainland and Brickell sites, `585000e2853000n.tif` for preliminary Miami Beach crosschecks, and USDA NAIP `m_2508015_se_17_030_20251117.tif` for park-wall and seatwall trace checks. Review crops use the imagery date declared on each accepted row. NOAA NGS supplied the RGBN mosaic. Credit NOAA Digital Coast for the distributed point cloud and USDA Farm Production and Conservation Business Center for NAIP. [NOAA 2023 imagery](https://www.fisheries.noaa.gov/inport/item/71599), [NOAA GeoTIFF directory](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/index.html), [USDA NAIP asset](https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif), [NAIP asset metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

```sh
HANDOFF5C=docs/miami-recreation/handoff-5c
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python3 "$HANDOFF5C/method/grade_breaks.py" \
  --baseline docs/miami-recreation/handoff-4c/ground/grade-breaks-additions.geojson \
  --controls "$HANDOFF5C/method/grade-break-controls.csv" \
  --tile-index inputs/tileindex_fl2021_miami_dade_m10338.shp \
  --lidar inputs/grade-copc --output /tmp/grade-breaks-reproduced.geojson
python3 "$HANDOFF5C/method/grade-break-review-crops.py" \
  /tmp/grade-breaks-reproduced.geojson inputs/579000e2853000n.tif \
  inputs/m_2508015_se_17_030_20251117.tif /tmp/grade-break-review.png
```

Add `--screen /tmp/grade-break-screen.json` to retain candidate profiles, including the withheld lines. Choose fresh output names on subsequent runs.
