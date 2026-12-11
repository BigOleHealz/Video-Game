# Sample street-network attributes

**Source inspected 2026-12-10:** [Miami-Dade Street Network FeatureServer](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services/StreetNetwork_gdb/FeatureServer/0). These are counts of **polyline segments intersecting small test rectangles**, not numbers of whole streets, traffic lanes on the ground, or a complete district inventory. Queries used `inSR=4326`, envelope intersection, and attribute fields only. No street geometry was imported into the game.

| Test area (lon, lat bounds) | Matching segments | `LANES` distribution | `SPEEDLIMIT` distribution | `ONEWAY` codes | `F_ZLEV` / `T_ZLEV` |
| --- | ---: | --- | --- | --- | --- |
| Brickell: -80.200..-80.185, 25.755..25.770 | 222 | 2: 164; 3: 26; 1: 16; 4: 11; 5: 2; 6: 3 | 30: 121; 25: 33; 40: 24; 15: 21; 55: 14; others: 9 | `B`: 152; `FT`: 51; `TF`: 19 | mostly 0; 14–15 endpoints at level 1 |
| South Beach: -80.140..-80.125, 25.770..25.790 | 362 | 2: 348; 1: 9; 4: 5 | 30: 134; 20: 116; 25: 69; 35: 36; others: 7 | `B`: 347; `FT`: 13; `TF`: 2 | all 0 |

Every sampled segment had non-null `LANES`, `SPEEDLIMIT`, `ONEWAY`, and endpoint level fields. **Every** sampled `BRIDGE`, `RAMP`, and `TUNNEL` value was null. The latter flags therefore cannot be the sole bridge/ramp/tunnel detector in this pilot. The `ONEWAY` code meanings and speed unit need confirmation from authoritative field documentation and a visual/manual topology check. In particular, do not infer that all South Beach streets are bidirectional merely because many records have `B`.

These samples support a realistic **pattern** for ordinary street massing, but not road surface widths: combine actual centerline geometry with [pavement edges](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services/EdgeOfPavement_gdb/FeatureServer/0), [FDOT roadway widths](https://www.fdot.gov/statistics/gis/default.shtm), and the [licensed street-level image studies](../visual/street-level-image-cross-check.md) on recognizable routes. A player is more likely to notice a wrong Brickell/MacArthur connection or Ocean Drive park/road arrangement than a one-lane discrepancy on a side street.
