# Buildings and urban form

The [ten-landmark control register](landmark-control-register.md) records sourced addresses and vertical controls. A [measured footprint pass](measured-landmark-footprints.md) matches three landmarks to county polygons with plan areas and bounds. Independent 2021 NOAA LiDAR samples estimate the [Leslie Hotel's upper roof](noaa-2021-leslie-roof.md) at **16.0 m**, [Panorama Tower's high roof](noaa-2021-panorama-roof.md) at **252.04 m**, and [Four Seasons Hotel Miami's upper roof tier](noaa-2021-four-seasons-roof.md) at **236.735 m** above nearby ground.

**Status:** layer schemas and published vintages checked; small Brickell and South Beach attribute samples inspected. Three named county polygons have measured plan area/bounds, and all three have independent 2021 LiDAR upper-roof estimates. District-scale extraction remains open.

## Countywide geometry and attributes

The county's [BE305 Building Footprints layer](https://services2.arcgis.com/UZV34z5ThV88pF5T/ArcGIS/rest/services/Building_Footprints/FeatureServer/32) is a polygon FeatureServer with a 2,000-feature query limit per request and GeoJSON support. Its description says it was extracted from a countywide source covering roughly **938 square miles**, but this *specific layer's published extent* is only about **34,226 × 21,405 feet** (about **10.4 × 6.5 km**). A direct geographic query of **-80.200 to -80.185 longitude, 25.755 to 25.770 latitude** returned **zero BE305 features**. The first 20 service records were in Homestead. Do not use this subset as the Brickell source. The planimetric base was updated in **2024**, with some features derived from **2018 LiDAR**; the service data edit date is December 15, 2025.

Published fields useful to a city recreation include `UBID`, `UNIQUEID`, `FOLIO`, `ADDRESS`, `CITY`, `BLDG_HEIGHT`, `FLOORS`, `YEAR_BUILT`, `BLDG_TYPE`, `ACTUAL_AREA`, `LOT_SIZE`, and geometry. `BLDG_HEIGHT` is nullable. The service's coordinate system uses feet for *horizontal* positions, but the published layer does **not** clearly define the `BLDG_HEIGHT` unit or whether the height is ground-to-roof, ground-to-architectural-top, or an appraisal estimate. Its null rate and outlier distribution are unknown. These are blocking measurement checks, not details to guess.

Two alternatives add detail or a historical cross-check:

- [BuildingFootprint2D](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprint2D_gdb/FeatureServer/0) has a much wider county extent, polygon geometry, and a nullable numeric `HEIGHT`. It is the stronger plan-geometry source for Brickell and South Beach. County metadata for the [dissolved building list](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingList2024_NEW_Exclude/FeatureServer/36/metadata?f=html&format=default) says multiple roof polygons were collapsed to a single polygon per building, reducing feature count from about 771,000 to 566,000. The original may preserve useful roof setbacks or parts; the dissolved version may be better for unique building identities.
- [County 3D building models](https://services1.arcgis.com/6677msI40mnLuuLr/ArcGIS/rest/services/MiamiBuildingFeatures/FeatureServer/0) are multipatch roof-form models at approximate LOD2. The service describes **2015** source buildings over most of the county. It can inform roof types and older neighborhoods, but cannot serve as the sole current skyline source. Its `HEIGHT` attribute is populated in both test areas below, although the published field definition does not establish its unit or height convention.

The [2021 classified LiDAR](https://www.fisheries.noaa.gov/inport/item/76028) can independently estimate visible roof elevation; subtract a local ground estimate from the [two-foot DEM](https://www.fisheries.noaa.gov/inport/item/76039). A roof return will not necessarily reach the architectural top of a spire, antenna, parapet, or a new tower built after the flight. Record the definition used for every height.

### Direct coverage/height checks, 2026-12-10

These are **feature counts in test rectangles**, not unique-building counts or measurements of physical height. Multiple roof parts may represent one building. Queries used `geometryType=esriGeometryEnvelope`, `inSR=4326`, `spatialRel=esriSpatialRelIntersects`, and only attribute fields; no sample geometry was stored.

| Test area (lon, lat bounds) | Older countywide footprint rows | Rows with numeric `HEIGHT` | `YEARUPDATE` mix | Conclusion |
| --- | ---: | ---: | --- | --- |
| Brickell test: -80.200..-80.185, 25.755..25.770 | 967 | 5 | 598 rows marked 2023, 369 marked 2015 | Footprints exist; `HEIGHT` is unusable as a bulk height source |
| South Beach test: -80.140..-80.125, 25.770..25.790 | 1,627 | 0 | 208 rows marked 2023, 1,419 marked 2015 | Footprints exist; derive height elsewhere |

The **2015 county 3D model** returned **429 Brickell features, all with numeric `HEIGHT` values** (minimum 9, median 25, maximum 761) and **1,471 South Beach features, all with numeric `HEIGHT` values** (minimum 4, median 25, maximum 368). These are raw attribute values, **not verified feet or metres**, and the 3D feature counts do not directly match unique buildings in the 2D layer. All returned rows have `YEARUPDATE=2015`. The older 3D layer is therefore a potentially useful historical height and roof-form cross-check; its units, correspondence to current footprints, and post-2015 skyline changes must be checked before using it for placement or scale.

The BE305 layer's Brickell query returned **0**. The rectangles were chosen for a quick completeness check and are **not** final district boundaries. `YEARUPDATE` is a field value; it may indicate an update to the feature, not the age of every vertex. Sample `HEIGHT` units are still undocumented. This evidence changes the recommended method: use countywide footprints for placement and LiDAR for current roof heights; use 2015 model heights as a cross-check where a feature still exists.

## Urban measurements the data can support

| Measurement | Source combination | Validation required |
| --- | --- | --- |
| Plan footprint, setbacks, orientation | Building polygons plus 2023 orthophoto | Confirm parcel-to-building match, demolition/new construction |
| Roof surface height and form | LiDAR class 6 plus bare-earth DEM; 2015 3D models for reference | Ground datum, roof class, rooftop equipment, 2021 age |
| Floors and use | County `FLOORS`, `BLDG_TYPE`, `YEAR_BUILT` | Missing or appraisal-derived values; mixed-use towers |
| Lot and block shape | County parcel/road layers and orthophotos | Parcel licensing and current curb alignment |
| Skyline profile | Measured height per building with capture date | Tall landmarks must be checked individually |

The architecture style, facade pattern, material, entrance, balcony count, and walkable interior are generally **not** specified by footprint and LiDAR datasets. They require separate references and authored design. A procedurally extruded footprint is a geometry base, not a faithful building model.

## Named urban survey areas

| Area | What the feature register must capture |
| --- | --- |
| Brickell | Tower footprints and roof heights, Miami Avenue and Brickell Avenue corridors, street grid, waterfront edge, Metrorail/Metromover crossings, Miami River approaches |
| Downtown and the Miami River | Building blocks, river bank geometry, drawbridges, rail/road grade separation, public waterfront, PortMiami approach |
| South Beach | Art Deco block scale, Ocean Drive frontage, beachfront park/walk, Atlantic sand edge, low-rise roof forms, causeway arrival streets |
| Miami Beach north of South Beach | Barrier-island width, street grid, ocean/bay shore treatments, canal and inlet cuts, parks and beach accesses |
| Biscayne islands | Actual land polygons, fill edges and seawalls, building clusters, bridge landings, marina and park footprints |

These are **survey targets**, not claims that this dossier has measured or recreated them.

## Per-building register to create from extracted data

For each selected building, record stable county ID, address/name, footprint area and vertices, ground elevation, measured roof elevation, height definition and unit, county `BLDG_HEIGHT`, floors, construction year, source dates, reference imagery, and confidence. Mark buildings absent from the 2021 LiDAR or 2024 footprint rather than filling them silently. For tall Brickell/Downtown landmarks, resolve the footprint, roof, and current exterior by hand after automated extraction.

## Free-use status

The [Miami-Dade open-data policy report](https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2016/161424.pdf) says portal data is public domain under Creative Commons Zero **unless otherwise noted**. Preserve the item's metadata and attribution/rights statement for each export. NOAA's 2021 LiDAR and DEM explicitly list CC0 in their linked records. Neither source requires buying the county's fee-based bulk LiDAR request to begin this research.
