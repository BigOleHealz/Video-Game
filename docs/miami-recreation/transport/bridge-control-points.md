# Sample named bridge measurements

**Source:** [FHWA 2026 Florida NBI GeoJSON](https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson), filtered to Miami-Dade County code 86 and matched by bridge number/name. The [download page](https://www.fhwa.dot.gov/bridge/nbi/nbi_data_2026.cfm) lists 13,162 Florida bridges. The [FHWA SNBI crosswalk](https://www.fhwa.dot.gov/bridge/snbi/datacrosswalk.cfm) establishes feet for the shown length, width, span, and navigation-clearance fields. Values below are source-record attributes, **not field surveys by this project**. Metres are `feet × 0.3048`, rounded to 0.1 m.

| FHWA ID and named span | Total bridge length | Out-to-out width | Longest span | Listed lanes on carried highway | Navigation minimum vertical clearance* |
| --- | ---: | ---: | ---: | ---: | ---: |
| `870759` Brickell Avenue over Miami River | 419.0 ft / 127.7 m | 99.7 ft / 30.4 m | 149.3 ft / 45.5 m | 5 | 22.9 ft / 7.0 m |
| `870771` MacArthur Causeway westbound, Intracoastal span | 2,467.9 ft / 752.2 m | 79.7 ft / 24.3 m | 145.0 ft / 44.2 m | 4 | 65.0 ft / 19.8 m |
| `870772` MacArthur Causeway eastbound, Intracoastal span | 2,454.0 ft / 748.0 m | 78.3 ft / 23.9 m | 145.0 ft / 44.2 m | 4 | 65.0 ft / 19.8 m |
| `870301` Julia Tuttle Causeway, western listed bridge | 2,160.0 ft / 658.4 m | 118.1 ft / 36.0 m | 129.9 ft / 39.6 m | 6 | 54.7 ft / 16.7 m |
| `870302` Julia Tuttle Causeway, eastern listed bridge | 1,138.1 ft / 346.9 m | 125.9 ft / 38.4 m | 98.1 ft / 29.9 m | 6 | 36.0 ft / 11.0 m |
| `874459` Venetian Draw West | 2,001.8 ft / 610.1 m | 41.9 ft / 12.8 m | 138.4 ft / 42.2 m | 2 | 16.0 ft / 4.9 m |
| `874474` Venetian Draw East | 304.2 ft / 92.7 m | 41.6 ft / 12.7 m | 84.7 ft / 25.8 m | 2 | 16.0 ft / 4.9 m |
| `874545` Rickenbacker Causeway, listed Intracoastal bridge | 3,629.0 ft / 1,106.1 m | 94.0 ft / 28.7 m | 143.1 ft / 43.6 m | 5 | 76.0 ft / 23.2 m |

\*Navigation clearance is the NBI `NavMinVertClearance_BN02` on a waterway feature. It is **not** road deck elevation above NAVD88, and it needs its chart/tidal datum and current condition checked before modeling a marine passage. [FHWA warns](https://www.fhwa.dot.gov/bridge/nbi/nbi_data.cfm) that NBI clearance values are not current route-clearance data. They are useful visual scale controls for a game after comparison with LiDAR and NOAA charts.

The rows describe **individual inventory bridges**, not the full causeway from mainland to island. A causeway includes land fills and multiple structures. The out-to-out width may include directional carriageways, sidewalks, median, or structural width depending on the bridge; do not turn it into a lane width. The published year built is not the latest rehabilitation date.

## Cross-check and data-cleaning warning

The [county bridge GIS layer](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services/Bridge_gdb/FeatureServer/0) returned 210 rows. It includes `BRIDGE_NO`, `STREETNAME`, `SPANS`, `HORIZONTAL`, `VERTICAL_C`, and `BRIDGE_LEN`, but its metadata did not state measurement units. Its `STREETNAME` field labels many unrelated canal bridges “RICKENBACKER CSWY,” so a street-name search alone is unreliable. Match by official bridge number and location. For example, county ID `874545` reports `BRIDGE_LEN=3614.7`, whereas 2026 FHWA reports **3,629.0 ft**; that difference and the dataset dates require reconciliation before using the county number as a design dimension.

These controls demonstrate that actual structure measurements can be collected for priority landmarks. [Six 2018/2021 NOAA class-17 top-surface sections](2021-brickell-lidar-deck-profile.md) now span the mapped Brickell Bridge `870759` corridor, with class-2 approach checks at both ends. The movable-leaf seam, underside, and operating geometry remain unverified. These records do **not** complete the bridge atlas. Remaining crossings, piers, and approach-to-deck design details need source-specific measurements for visible views and gameplay routes.
