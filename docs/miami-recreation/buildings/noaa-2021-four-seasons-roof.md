# Four Seasons Hotel Miami: 2021 LiDAR upper-roof control

**Measured 2026-12-10.** The 2021 NOAA point cloud puts a classified upper roof tier of the Four Seasons tower at **236.735 m (776.69 ft) above nearby ground**, using its 90th-percentile elevation minus median ground elevation. This is a visible **roof-surface** control, not the building's architectural height. The [Council on Vertical Urbanism building record](https://www.skyscrapercenter.com/building/four-seasons-hotel-tower/977) publishes **240.4 m (789 ft) architectural height** and **243.8 m (800 ft) to tip**. The sampled roof tier is **3.665 m below the architectural figure**; parapets, crown geometry, and the council's entrance datum may account for the difference, but this LiDAR extraction does not resolve those components.

## Identity and source

The [Four Seasons hotel facts](https://press.fourseasons.com/miami/hotel-facts/) give **1435 Brickell Avenue** and an October 2003 opening. The address-bearing [Miami-Dade county polygon](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0) has `OBJECTID=528613`, `UBID=CJXGX6X4+XJW-0-0-0-0`, `FOLIO=0141390640010`, `UNIQUEID=D1_MDC_Building_87`, `ADDRESS=1435 BRICKELL AVE`, and `YEAR_BUILT=2003`. Its broad 11,941.7 m² footprint encompasses tower and lower complex. The [measured polygon record](measured-landmark-footprints.md) explains the match. The council's **1441 Brickell Avenue** tower address differs from the hotel address; the footprint match relies on the hotel and county records, location, and construction year, not a street-number-only join.

The point source is [NOAA's 2021 Miami-Dade classified LiDAR collection](https://www.fisheries.noaa.gov/inport/item/76028), listed as public domain/CC0. NOAA's [tile index](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.gpkg) intersects the county polygon in four COPC/LAZ tiles. Their downloadable URLs and SHA-256 checksums are:

| Tile URL | Bytes | SHA-256 |
| --- | ---: | --- |
| [20210409_319051B.copc.laz](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_319051B.copc.laz) | 67,303,884 | `423f169bd06e6fbbfec5009ee582985c4d8168899102f8f83dd2d02c4a3211b5` |
| [20210409_319051F.copc.laz](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_319051F.copc.laz) | 74,169,369 | `22879f781519a1dd46f279b34ec5ce64975de3a01f69d1934258aa8ad2532606` |
| [20210409_319051G.copc.laz](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_319051G.copc.laz) | 25,219,365 | `9f28107fe7d4cc0fba18a4d7daa7f9d2227c0c1039187242943b36cad509aa19` |
| [20210409_319051C.copc.laz](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_319051C.copc.laz) | 45,614,161 | `3b7c53f59043e16bd091a6eb0b55e65d12e58f1bc2adc72a0b8fc025e967f99a` |

## Extraction and result

The [reproduction script](measure-noaa-four-seasons-roof.py) reads the county polygon requested in **EPSG:26917** (NAD83 / UTM 17N), transforms it to the tiles' **EPSG:6346** horizontal coordinates (NAD83(2011) / UTM 17N), and reads LiDAR `Z` as **NAVD88/GEOID18 metres**. From all four tiles, it retains class **6** building points inside the polygon at least **2 m** from its edge. There are no retained class-6 returns from **70 to 220 m NAVD88**: lower complex and tower roof form separate elevation bands. Selecting class-6 returns **≥220 m** isolates the upper tower band (**80,775 points**) within an approximate **49.71 × 39.48 m** XY bound, far narrower than the complex polygon. The **≥235 m** upper roof tier contains **5,045** of those points. This is a height-separated point cluster, not a traced tower-shaft polygon.

| Statistic | NAVD88 elevation or derived height |
| --- | ---: |
| Upper-tier class-6 P50 / P90 / P95 / P99 | 237.403 / **237.653** / 237.683 / 237.753 m |
| Nearby class-2 ground, outside polygon and 3–12 m from its edges; 56,834 points, P50 | **0.917 m** |
| Upper-tier P90 − ground P50 | **236.735 m = 776.69 ft** |
| Upper-tier P95 − ground P50 | 236.765 m |

Changing the upper-tier cutoff from **235** to **234 or 236 m** changes the P90-minus-ground result to **236.725 or 236.735 m**. Requiring a **3 m** polygon inset and ground points **5–10 m** outside yields **236.750 m**. These checks support a stable measured upper roof tier to a few centimetres under these rules; they do not establish survey-grade absolute accuracy. The ground ring may include sidewalk grades other than the council's lowest significant entrance. NOAA's [DEM accuracy statement](https://www.fisheries.noaa.gov/inport/item/76039) must not be transferred to the roof-return estimate.

The county's old 3D model reports raw `HEIGHT=761` with no documented unit or height convention. Interpreting it as feet gives **231.953 m**, close to the LiDAR *middle* tower roof tier (P90 **232.943 m NAVD88** minus ground P50 **0.917 m** = **232.026 m**). This supports, but does not prove, that the field is feet and refers to a lower surface. The county value should not replace either LiDAR or the published architectural height.

Class-1 unclassified points inside the broad polygon include **822 returns above 240 m NAVD88**, reaching **276.153 m**. Their extreme exceeds even the published 243.8 m tip; they may include noise or other objects. The method therefore excludes them and makes **no measured tip or spire-height claim**. The roof's stepped tiers and broad county polygon also prevent assigning every return to a specific roof element without a detailed roof plan or newer 3D survey.

## Reproduce

Fetch the exact polygon with the county [query endpoint](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query), using `where=OBJECTID=528613`, `returnGeometry=true`, `outSR=26917`, and `f=json`. Download the four linked LAZ files above and verify their SHA-256 checksums. With Python `laspy`, `lazrs`, `numpy`, and `pyproj` installed, run:

```sh
python docs/miami-recreation/buildings/measure-noaa-four-seasons-roof.py county-utm.json 20210409_319051B.copc.laz 20210409_319051F.copc.laz 20210409_319051G.copc.laz 20210409_319051C.copc.laz
```

The script prints the point counts, bands, percentiles, ground control, and cutoff/inset sensitivity as JSON. No point cloud or third-party geometry is imported into the game by this measurement.
