# Rights, evidence, and measurement register

**Status:** source metadata researched on 2026-12-10. County GIS geometry/attributes, a NOAA CUSP shoreline archive, selected 2021 LiDAR, 2023 orthophoto and 2021 DEM tiles, the 2026 FHWA bridge download, NOAA tide datums, the county GTFS ZIP, and twelve licensed photographs were inspected. No third-party geometry or raster has been imported into the game.

## Free access and game reuse

| Source family | Access cost | Published reuse position | Action before packaging |
| --- | --- | --- | --- |
| [NOAA 2021 LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), [two-foot DEM](https://www.fisheries.noaa.gov/inport/item/76039), [2023 Miami orthophotos](https://www.fisheries.noaa.gov/inport/item/71599) | Free custom or bulk downloads | Each metadata record explicitly lists CC0; NOAA orthophotos also say no US copyright | Save item URL, download metadata, tile IDs, acquisition date, datum |
| [NOAA CUSP shoreline](https://www.fisheries.noaa.gov/inport/item/60812), [ENCs](https://www.charts.noaa.gov/ENCs/ENCs.shtml), [coastal DEM](https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem:5166) | Free downloads | Public NOAA data; CUSP requests credit in reports/publications | Check each item's actual metadata and display a source credit |
| [Miami-Dade Open Data Hub](https://opendata.miamidade.gov/) and its public GIS services | No account or download fee for public layers | [County 2016 report](https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2016/161424.pdf) says portal data is public domain with CC0 **unless otherwise noted** | Check each chosen item for exceptions and retain its metadata/snapshot |
| [FDOT GIS shapefiles](https://www.fdot.gov/statistics/gis/default.shtm) and [FHWA NBI](https://www.fhwa.dot.gov/bridge/nbi/nbi_data_2026.cfm) | Free download | Government GIS data pages offer downloads; no blanket game-redistribution statement verified for FDOT in this pass | Check selected layer's terms before bundling a derivative; preserve attribution |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Free | ODbL attribution and share-alike on OSM-derived databases | Keep OSM-derived features identifiable; publish required derivative data or method on request and credit contributors |
| County aerial map viewer, county raw TIFF/LAS request, commercial map services | Viewer may be free; county [raw requests can cost money](https://www.miamidade.gov/global/service.page?Mduid_service=ser1468850841882434) | Viewer access does not establish rights to package map tiles or imagery | Prefer the explicit NOAA CC0 imagery/LiDAR; do not ship viewer tiles as assets without terms |

The [OSM Foundation's legal FAQ](https://osmfoundation.org/wiki/Licence/Licence_and_Legal_FAQ) distinguishes a finished visual work from an adapted map database. It says attribution is required, and a publicly used derivative database must remain under ODbL or be made available as required. This does **not** by itself require open-sourcing every part of the game, but the classification of a particular exported map package needs care. Use county/FDOT/NOAA geometry as separate documented layers when possible. Do not trace copyrighted commercial map or Street View imagery into reusable assets without a license.

FDOT's [finished map program](https://fdot.gov/gis/programs.shtm) gives reproduction restrictions for some published cartographic maps. The GIS feature downloads are the intended data route; a map PDF should be treated as reference only until its terms are checked.

## Reproducible evidence for each measurement

Every exported layer and every high-visibility measured object should get a source record containing:

1. Agency, dataset name, item URL, layer ID, download timestamp, acquisition date, data-edit date, and license/terms snapshot.
2. Original file name and hash; coordinate reference system, horizontal/vertical units, and vertical datum.
3. Original feature ID(s) and exact query, tile, point-cloud class, or raster pixel window used.
4. Measured value in its original unit and converted metres; method, tolerance, and confidence; manual correction with reason.
5. Validation reference and reviewer; whether the result describes 2021, 2023, 2024, or the selected target year.

For ArcGIS FeatureServer layers, use area-of-interest queries and pagination or `returnIdsOnly` followed by feature-ID batches. Many listed layers cap a response at 2,000 records; truncation can quietly omit city blocks. Keep raw extracts separate from normalized data and do not use a map screenshot as the measurement source when a vector/raster exists.

## Specific checks that remain open

| Check | Why it matters | Current result |
| --- | --- | --- |
| BE305 building layer coverage | Its description refers to a 938-square-mile source, while its published extent is only ~10.4 × 6.5 km | **Checked for Brickell**: 0 features in the test rectangle; use the older countywide footprint source. Other areas remain open |
| Building height fields' units/meaning | A horizontal feet CRS does not prove a height field's units or roof definition | **Partly checked**: countywide 2D layer has only 5/967 heights in Brickell test and 0/1,627 in South Beach; 2015 3D model has numeric heights on 429/429 and 1,471/1,471 features. [Leslie LiDAR](../buildings/noaa-2021-leslie-roof.md) gives a 16.0 m roof difference near a 53.77 raw county height; [Four Seasons LiDAR](../buildings/noaa-2021-four-seasons-roof.md) yields a 236.735 m upper roof and a lower roof tier near raw county `HEIGHT=761` if feet. Feet are a strong inference, but the formal county unit/height convention remains open |
| County bridge clearance units and datum | A wrong unit or water datum visibly distorts bridges | **Open**: compare county/FHWA/NOAA values and LiDAR sections |
| Rail and bridge deck Z | Most county street and transit lines are 2D | **Partly checked**: six [Brickell bridge class-17 deck-top sections](../transport/2021-brickell-lidar-deck-profile.md) match separate 2018 and 2021 LiDAR surveys inside NOAA's bridge polygon; the orthophoto does not independently resolve the deck amid adjacent high rises. Underside, movable-leaf mechanics, other bridges, and rail guideways remain open |
| 2023 orthophoto exact tile coverage | Published bounds are broader than a guaranteed usable tile at each point | **Partly checked**: one NOAA tile covers [three measured South Beach transects](../geography/south-beach-sand-profiles.md); Brickell tile and coverage remain open |
| Shoreline date and beach tide | Beaches migrate; 2023 imagery was not tide coordinated | **Partly checked**: eight geometry controls measured from the 2026 CUSP archive, but its DBF lacks per-segment vintages; [NOAA tide offsets](../geography/tidal-datum-controls.md) derived for Virginia Key. Actual beach width and image tide remain open |
| Bathymetry source age | Some source surveys are decades old | **Open**: date and confidence per channel; use as approximation where old |
| County and FDOT item-level rights | Free download is not identical to unconditional game redistribution | **Open**: retain specific item terms and obtain written clarification if a selected item has ambiguous conditions |
| Current construction | 2021 LiDAR and 2024 planimetrics can miss new towers/roads | **Open**: set map reference date and manually audit priority areas |
| Brightline feed reuse | A public GTFS download is not a blanket redistribution license for a game package | **Open**: check the operator's terms before bundling derived feed data; [official feed index](https://feed.gobrightline.com/) is listed in the [rail supplement](../transport/central-miami-rail-supplement.md) |
| City of Miami Beach public-tree layer reuse | The [public GIS service](https://gis.miamibeachfl.gov/public/rest/services/gc/gc_TreeInventory/FeatureServer/0) has 56,448 historical tree points, but its layer page lacks an explicit game-redistribution license | **Open**: obtain item-level terms before shipping extracted tree points/derived placement data; [urban-detail guide](../urban-detail/urban-detail-sources-and-coverage.md) records dates and sample coverage |

## Measurement register structure

The next consolidation artifact should be a machine-readable table for **priority anchors and representative district samples**, with one row per measured feature and these columns:

`feature_id, feature_type, name, district, fidelity_tier, source_ids, geometry_ref, source_date, horizontal_crs, vertical_datum, original_value, original_unit, metres, measurement_definition, method, uncertainty, review_status, notes`

Priority groups: coast/island polygons; DEM transects; buildings/roofs that define the skyline; road centerlines and pavement edges on recognizable routes; major bridge decks; rail guideways and stations; beach transects. Bathymetry, port/airport surfaces, parks/canals/marinas can be sampled to the level needed for gameplay and visible views. The present documents contain both source inventory and individual measurement tables, but no unified machine-readable register yet.
