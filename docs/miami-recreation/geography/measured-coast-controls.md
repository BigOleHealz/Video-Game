# Measured shoreline controls: Brickell Key and South Beach pilot

**Measured:** 2026-12-10 from the official [NOAA National Geodetic Survey CUSP East Florida archive](https://geodesy.noaa.gov/dist_shoreline/SC_GA_E_FL_Inclusive_20261022.zip). These are measurements from a dated vector edition, **not field-survey precision or current beach widths**.

## Source and method

| Item | Value |
| --- | --- |
| Download | `SC_GA_E_FL_Inclusive_20261022.zip`, HTTP Last-Modified 2026-10-22, 277,592,361 bytes; SHA-256 `e2616eef95dc0f9250d97ec32918fb8d166cf538070b8467a7fec3800accf96d` |
| Geometry | `SC_GA_E_FL_Inclusive_20261022.shp` (polygon) with same-name `.shx`, `.dbf`, `.prj`; ZIP integrity check passed |
| CRS | The `.prj` specifies NAD83 geographic coordinates (longitude/latitude, degrees; equivalent to EPSG:4269). No elevation or tidal height is stored in this polygon file. |
| Vintage | Archive assembled October 2026. The DBF contains only an `Id` field: **individual shoreline segment acquisition dates are unavailable in this archive**. The shoreline may contain older source geometry. |
| Feature selection | Record 28615 contains the [GNIS Brickell Key/Claughton Island point](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/280504); record 28815 contains the South Beach pilot point (25.7800 N, 80.1340 W); record 261455 is the mainland polygon flanking the [GNIS Miami River mouth](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/286759). Record numbers are one-based `.shp` record ordinals in this specific ZIP, not durable NOAA IDs. |
| Measurement | Intersect each polygon ring with a fixed latitude (horizontal width) or longitude (river gap). Sort crossings and pair alternating inside spans; use bounding-box extrema only for the explicitly labeled island spreads. Convert degree differences to metres with latitude-dependent WGS84 meridional/parallel scale formulas. Values below are rounded to the nearest metre. |

## Reproducible controls

| Control | Source record and transect | Endpoints, NAD83 (`lon, lat`) | Derived dimension | Interpretation |
| --- | --- | --- | ---: | --- |
| Brickell Key east–west land span | 28615, latitude 25.7670° N | `(-80.18652676, 25.7670)` to `(-80.18336273, 25.7670)` | **317 m** | Shore-to-shore island width at this latitude; excludes surrounding bay |
| Brickell Key overall east–west spread | 28615, polygon longitude extrema | -80.18744982° to -80.18272183° at mean bbox latitude 25.76670884° | **474 m** | Bounding-box spread; **not** the width of any single transect |
| Brickell Key overall north–south spread | 28615, polygon latitude extrema | 25.76382515° to 25.76959252° at mean bbox latitude 25.76670884° | **639 m** | Bounding-box spread; **not** a shoreline path length |
| Miami River water opening near mouth | 261455, longitude -80.1890° W | `(-80.1890, 25.76968920)` south bank to `(-80.1890, 25.77021807)` north bank | **59 m** | North–south gap between mainland land spans at this meridian; island polygons were checked for intervening land |
| South Beach barrier land width, southern pilot | 28815, latitude 25.7670° N | `(-80.13698781, 25.7670)` bay side to `(-80.13046164, 25.7670)` ocean side | **655 m** | Whole barrier-island width, **not sand beach width** |
| South Beach barrier land width, lower pilot | 28815, latitude 25.7750° N | `(-80.14216754, 25.7750)` bay side to `(-80.12940150, 25.7750)` ocean side | **1,281 m** | Whole barrier-island width |
| South Beach barrier land width, middle pilot | 28815, latitude 25.7800° N | `(-80.14309283, 25.7800)` bay side to `(-80.12804225, 25.7800)` ocean side | **1,510 m** | Whole barrier-island width |
| South Beach barrier land width, northern pilot | 28815, latitude 25.7900° N | `(-80.14478504, 25.7900)` bay side to `(-80.12666572, 25.7900)` ocean side | **1,817 m** | Whole barrier-island width; still south of the city's 23rd Street boundary |

To reproduce in a GIS: download the linked ZIP; load its `.shp` with the accompanying `.prj`; select the recorded polygon by a point-in-polygon query; draw lines at the stated latitudes/longitude; intersect with the selected polygon; measure the retained span after projecting to a local metre CRS such as NAD83 / UTM zone 17N (EPSG:26917). A GIS geodesic/CRS calculation may differ slightly from the latitude-dependent conversion used here. Keep the raw endpoint coordinates as the source of truth.

## Accuracy and limits

The **numerical calculation** and one-metre rounding are reproducible from this file. **Source positional uncertainty is not quantified here**: the NOAA [CUSP metadata](https://www.fisheries.noaa.gov/inport/item/60812) describes a mean-high-water proxy with less stringent acquisition and quality controls than project-based national shoreline, and this archive has no per-segment date or accuracy fields. Treat the widths as provisional map controls, allowing at least several metres of adjustment and checking each high-visibility edge in the [2023 NOAA orthophoto](https://www.fisheries.noaa.gov/inport/item/71599) or newer imagery. That orthophoto is not tide coordinated. CUSP does not identify the back of beach, dunes, or seawall top, so **no sand beach width or ground height was measured** in this pass. Use the [2021 NOAA bare-earth DEM](https://www.fisheries.noaa.gov/inport/item/76039) and LiDAR for elevations in NAVD88, keeping tidal and vertical datums separate.
