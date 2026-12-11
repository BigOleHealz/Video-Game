# Terrain, coast, beaches, and water

**Status:** official sources and metadata checked; NOAA CUSP shoreline vectors, the 2023 South Beach orthophoto, and 2021 Miami-Dade bare-earth DEM tiles were sampled for the linked pilots. No source pixels or meshes have been imported into the game.

## Land elevation and objects above it

| Source | Published measurements and formats | Use | Limitation |
| --- | --- | --- | --- |
| [NOAA 2021 Miami-Dade classified LiDAR](https://www.fisheries.noaa.gov/inport/item/76028) | 615 square miles; LAS 1.4/LAZ point cloud; classifications include ground, buildings, water, and bridge decks; [custom area download](https://coast.noaa.gov/dataviewer/#/lidar/search/where:ID=10338/details/10338) | Measure roof, elevated road/rail, seawall, and vegetation heights relative to ground | Captured in 2021; large data volume; point classification needs inspection |
| [NOAA 2021 Miami-Dade bare-earth DEM](https://www.fisheries.noaa.gov/inport/item/76039) | 2-foot grid (~0.61 m); floating elevation raster; [custom download](https://coast.noaa.gov/dataviewer/#/lidar/search/where:ID=10339/details/10339), [bulk index](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/index.html) | Terrain, road grades at ground level, island relief | Bridges are intentionally removed; hydro-flattened water surfaces are not surveyed bathymetry |
| [County 2021 five-foot DEM](https://opendata.miamidade.gov/) | Five-foot hydro-enforced grid advertised on open-data home page | Convenient county cross-check | Coarser than NOAA's two-foot release |

The NOAA bulk DEM's native horizontal coordinates are NAD83(2011) Florida State Plane East in **US survey feet**, with **NAVD88/GEOID18** elevations in feet. A custom NOAA download can request another projection/datum. Record the downloaded file's actual metadata before conversion; do not infer vertical units from a different layer's horizontal CRS. The [LiDAR metadata](https://www.fisheries.noaa.gov/inport/item/76028) offers CC0 reuse and describes bulk and custom access. The [DEM metadata](https://www.fisheries.noaa.gov/inport/item/76039) explicitly says bridge surfaces are omitted.

The NOAA supplemental [2021 LiDAR GeoPackage](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/supplemental/2021_LiDAR.gpkg) contains breaklines and bridge/overpass-related features. Its tables and exact coverage still need inspection. It is a candidate for separating dry ground from bridge and water geometry.

## Shoreline, islands, and beaches

The [measured Brickell Key–South Beach pilot](measured-coast-controls.md) contains eight dimensions extracted from NOAA's October 2026 CUSP polygon archive, including island spans, a near-mouth Miami River opening, and four whole-barrier-island widths. Its endpoints and method are reproducible. It does not assert sand beach width or current shoreline survey accuracy.

The [South Beach sand and elevation pilot](south-beach-sand-profiles.md) adds three actual visible-sand widths (103–134 m) from NOAA's 2023 orthophoto and paired spot elevations from the 2021 bare-earth DEM. It records both image-derived endpoints, source tiles, units, and uncertainty.

The [Brickell Key and Miami River ground controls](brickell-river-ground-controls.md) sample the 2021 DEM at four named shore/bank anchors, 5 and 20 m inland. They establish local NAVD88 terrain levels while leaving seawall-top height unresolved.

One [Miami River south-bank hard-edge crest pilot](miami-river-hard-edge-crest.md) uses classified 2021 LiDAR to measure a 1.08 m NAVD88 edge-top median over a 2 m waterfront segment. The 2023 orthophoto supports a hard paved edge; the wall's vertical face and continuity remain unmeasured.

The first [named coast and island control table](coast-island-controls.md) locates Brickell Key, PortMiami, Venetian islands, Fisher Island, Virginia Key, Key Biscayne, and a named beach using GNIS representative points. It also records the city's South Beach and Lummus Park extents. These are location anchors; **sand beach** and wider-area shoreline measurements still require extraction.

[NOAA's Continually Updated Shoreline Product (CUSP)](https://www.fisheries.noaa.gov/inport/item/60812) provides high-resolution vector coast segments through its [download viewer](https://www.ngs.noaa.gov/CUSP/). It is the best starting line for Biscayne Bay, barrier islands, inlets, and the Atlantic edge. Segment dates and exact local coverage must be checked. A shoreline is a water/land reference, not a full beach polygon or a fixed high-tide surf line.

The [2023 NOAA Miami orthomosaic](https://www.fisheries.noaa.gov/inport/item/71599) was photographed on October 21, 2023 at **0.25 m per pixel** in RGB and near-infrared. [Bulk GeoTIFF tiles](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/index.html) and [custom downloads](https://coast.noaa.gov/dataviewer/#/imagery/search/where:ID=9996) are free under CC0. Its approximate published bounds cover central Miami and Miami Beach; the exact Brickell and South Beach tiles must be selected and checked. NOAA notes that the photographs were **not tide coordinated**. Sand width, wet beach edge, and water color therefore should not be treated as timeless measurements.

[USGS/USDA NAIP](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip) can fill imagery gaps beyond NOAA's 2023 mosaic. Check the year, pixel size, and downloaded tile metadata before measuring. The county's public [2025 aerial map service](https://gisweb.miamidade.gov/arcgis/rest/services/MapCache/MDCImagery_WebMercator/MapServer) is useful for visual recency checks, but the [county GIS request page](https://www.miamidade.gov/global/service.page?Mduid_service=ser1468850841882434) lists raw orthophotography, full LiDAR, and MrSID products as fee-based. A public web viewer is not by itself permission to package its image tiles in the game.

For each shoreline reach, register: source segment ID; date; land/water classification; seawall, sand, rock, mangrove, or pier treatment; beach width at multiple transects; datum/tide assumption; and whether a 2023 image check agrees. Include South Beach, the full Miami Beach ocean edge, Government Cut, the Miami River mouth, major Biscayne islands, and the causeway shore fills.

## Bay floor, channels, and navigational details

- [NOAA Miami integrated topographic/bathymetric DEM](https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem:5166): approximately 10 m grid in NAVD88; good for broad underwater form. Input surveys include much older data, so shoals and dredged channels need a date audit.
- [NOAA Biscayne Bay S200 bathymetry](https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem:biscayne_bay_S200_2018): approximately 10 m grid in MLLW; metadata warns of substantially historical source data. Do not join its heights to NAVD88 land without a conversion.
- [NOAA Electronic Navigational Charts](https://www.charts.noaa.gov/ENCs/ENCs.shtml): free S-57 vectors for charted shoreline, channels, soundings, aids to navigation, and bridge/navigation features. Useful for the Miami River, Government Cut, PortMiami, and Biscayne Bay routes. Charted depth and clearance datums must be retained.
- [NOAA VDatum](https://nauticalcharts.noaa.gov/learn/vdatum.html): conversion reference for tidal versus land elevation datums. Verify local transformation coverage and error.

The game sea surface must choose one documented level relative to NAVD88. A NAVD88 zero elevation is not automatically today's mean tide or the LiDAR waterline. [Verified NOAA tide-station datum controls](tidal-datum-controls.md) give the Virginia Key published MHW, MSL, and MLLW offsets relative to NAVD88 and flag the old Miami Beach station. NOAA charts may use MLLW. Keep those datums separate in the source register and convert before using a number as a game height.

## Measurements still needed

- Ground elevation transects through Brickell, Downtown, the Miami River banks, PortMiami, causeway approaches, South Beach, and beach dune/berm profiles.
- Full coastline length and island polygon geometry beyond the measured pilot, after the full AOI is fixed.
- Seawall top, roadway top, bridge deck, pier top, and water surface heights from point cloud slices; point density and class quality at each site.
- Actual beach polygon and access path widths, which are not supplied directly by CUSP.
- Bathymetric uncertainty and survey date per channel/shore reach.

The source grids are precise enough to measure, but this document intentionally contains no invented Miami elevations.
