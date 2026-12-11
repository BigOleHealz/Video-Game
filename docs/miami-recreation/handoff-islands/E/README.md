# E. Island building measurements and coverage

Research checked December 11, 2026 against BigOleHealz/Video-Game main at `7cbc5c03`. New controls and footprints are marked `delta`. Coordinates use the existing packet frame. Easting and northing are converted with `tools/miami/py/frame.py` to local metres with x east and z south from Ocean Drive and 5th Street. Absolute building elevations use metres NAVD88/GEOID18. Relative dimensions and horizontal geometry have no vertical datum.

| File | Contents |
| --- | --- |
| [Building heights](building-heights-delta.csv) | Four target checks, including sample counts, vertical statistics, existing values and actual source provenance. |
| [Footprint coverage](footprint-coverage.csv) | Shipped, current OSM, latest Overture and delta counts for all seven islands. |
| [Footprint delta](building-footprints-delta.geojson) | Eleven OSM outlines and 14 NOAA LiDAR roof-plan proxies. Geometry coordinates are packet-local `[x,z]`, following the existing packet's GeoJSON convention. |
| [Flagler Memorial](flagler-memorial-delta.csv) | City-reported heights, derived statue pedestal contribution and dimensional gaps. |
| [Palm Island Park](palm-island-park-controls-delta.csv) | Sport labels, areas, dimensions and positions for the mapped court group and its vicinity, plus the unresolved boundary. |
| [Source checks](sources.csv) | HTTP response status, retrieval date, query purpose and proxy failures. |
| [Overture snapshot](overture-island-snapshot.py), [measurement and comparison](measure-island-buildings.py) | Reproducible GeoParquet query, LiDAR measurements, footprint comparison and delta generation. |

## Target heights

Three target outlines on Star, Palm and Hibiscus contain zero NOAA class-6 returns in their current eroded footprints and each has thousands of class-2 ground returns. An all-class check found higher vegetation returns inside the Palm and Hibiscus outlines, and only unclassified and ground returns inside the Star outline. Live OSM height tags are absent. The Overture row for Hibiscus contains a 4.80 m Microsoft model-derived height. It is recorded as a provenance warning and the measured-height field is `unmeasured`. A current published measurement and roof returns matching the three residences remain unavailable in the checked sources.

Belle Isle's roof P90 is **62.84 m NAVD88**, ground P50 is **3.36 m NAVD88**, and the difference is **59.48 m**. The independent replay reproduces the existing above-ground height within 0.03 m. The exterior class-2 sample has a 2.82 m interquartile range. The 2.48 m relative-height allowance combines half that spread with the largest roof-P90 change under local registration perturbations. This height is relative to the sampled exterior band. A surveyed entrance or sidewalk datum remains unmeasured.

## Footprints

The six Venetian islands account for the 584 existing building rows. Star Island accounts for another 101. The 11 new OSM polygons are all present in the November 18 Overture GeoParquet release and all have representative points north of `SEA_LOCAL` in the shipping extractor. Three Di Lido LiDAR proxies are also north of that boundary. The other 11 LiDAR proxies add evidence within the current game extent. These are 2021 roof outlines with potential offsets from walls, roof changes after acquisition and no current imagery validation. The GeoJSON flags whether each feature's representative point is inside the shipping extent.

| Island | Prompt's approximate planning target | New OSM | New 2021 NOAA roof proxies | Total delta |
| --- | ---: | ---: | ---: | ---: |
| Biscayne | 22 | 0 | 3 | 3 |
| San Marco | 57 | 0 | 0 | 0 |
| San Marino | 44 | 0 | 0 | 0 |
| Di Lido | 77 | 11 | 6 | 17 |
| Rivo Alto | 86 | 0 | 1 | 1 |
| Belle Isle | 2 | 0 | 2 | 2 |
| Star | 7 | 0 | 2 | 2 |
| Total | 295 | 11 | 14 | 25 |

The rough targets describe requested search coverage. The remaining inventory is unmeasured. One mapped Star Island item appears in the shipping count while the comparable live OSM and Overture building counts are 100. The delta adds new polygons only. Earlier county GIS was outside the source set.

## Memorial and park

The current City park page gives 97 ft, or **29.5656 m**, matching the existing 29.57 m at centimetre precision. The formal designation report and the 2009 City restoration article say 96 ft. A 2015 City committee memo says 110 ft. Their reference planes are unstated. The designation report gives approximately 25 ft for statue plus pedestal and 18 ft for the figure, implying a nominal 2.13 m difference. The report's historical wording for the terraced base leaves its side lengths ambiguous. The PDF p. 9 ECOMB inset gives dimension lines in a draft drawing marked N.T.S., with labels that cannot be transcribed confidently. The Smithsonian catalog alternate endpoint denied the direct fetch. Base side lengths and central plinth dimensions remain unmeasured.

The live OSM response around Palm Island Park includes three tennis, two pickleball, one basketball and two unspecified pitches, plus a court group. Their geometry IDs already appear in the Overture-derived shipping land-use file. The delta gives measured plan areas and bounding dimensions for these existing geometries. A verified full park boundary remains unmeasured. Optional swimming-pool mapping was skipped.

## Reproduce the footprint and height tables

Use Python with `pyarrow`, `fsspec` and `aiohttp` for Overture. Use Python with `numpy`, `laspy[lazrs]`, `shapely`, `rasterio` and `pyproj` for the spatial analysis. Source downloads and package installations can be held in a scratch directory.

1. Save each OSM direct API map response logged as a live OSM map response into the source directory under `map-<island-id>.json`. Use the island IDs from the coverage CSV.
2. Save the four OSM building object responses as `osm-star.json`, `osm-palm.json`, `osm-hibiscus.json` and `osm-belle.json`, respectively. The three Overpass attempts are unnecessary for replay.
3. Save the NOAA COPC tiles from the source log into one or more tile directories, preserving their original filenames.
4. Use the Overture and measurement scripts in order.

```sh
python overture-island-snapshot.py --out "$MIAMI_E_SOURCE_DIR/overture-bbox.json"
python measure-island-buildings.py \
  --repo "$MIAMI_REPO" --source-dir "$MIAMI_E_SOURCE_DIR" \
  --overture "$MIAMI_E_SOURCE_DIR/overture-bbox.json" \
  --tiles "$MIAMI_E_TILE_DIR" --out "$MIAMI_E_REPLAY_DIR"
```

The Overture query reads only two intersecting file partitions via byte ranges and emits records with OpenStreetMap geometry provenance. The comparison assigns each geometry to the CUSP island by representative point, then excludes matching source IDs and significant geometry overlaps from the building delta. The height sampling follows the existing packet method of using NOAA class-6 P90 at least 2 m inside a footprint and class-2 P50 in a 3–12 m exterior band. A 12–30 m band is available when the near band is sparse. The built sampling-only LiDAR shift of 0.25 m east and 0.75 m south is reused. The LiDAR-only footprint pass detects continuous class-6 support in 1 m cells, filters small and narrow patches, requires a nearby ground sample and excludes all candidates within 2 m of current or baseline outline geometry. Geometry accuracy is limited by the 2021 survey, roof eaves and cell resolution.
