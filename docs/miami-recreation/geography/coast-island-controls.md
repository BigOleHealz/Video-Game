# Coast and island location controls

**Status (2026-12-10):** named-location anchors, not a surveyed shoreline. No coastal vector, orthophoto tile, or beach transect has been downloaded and measured for this table.

## Point anchors

Coordinates are **latitude, longitude (decimal degrees)**, rounded to four decimals. These are USGS Geographic Names Information System (GNIS) *representative feature points*. The GNIS identifiers and coordinates were transcribed from public GNIS-derived indexes for [Miami](https://theusalmanac.com/fl/miami-dade-county/miami/), [Miami Beach](https://theusalmanac.com/fl/miami-dade-county/miami-beach/), and [Key Biscayne](https://theusalmanac.com/fl/miami-dade-county/key-biscayne/) and checked against the accessible [Fisher Island primary record](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/282501). The [USGS GNIS search/record system](https://www.usgs.gov/tools/geographic-names-information-system-gnis) and [USGS National Map names service](https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer) are the official sources; individual GNIS records are linked below. A point identifies a named feature, **not** its centroid, coast edge, waterline, or a control of survey accuracy. Most GNIS record pages did not expose their coordinate text to the research fetcher, so re-query the official service and inspect the actual shoreline before production use.

| Named control | Latitude | Longitude | GNIS ID / source | Role and verification |
| --- | ---: | ---: | --- | --- |
| Miami River mouth | 25.7704 | -80.1867 | [286759](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/286759) | Brickell/Downtown northern water boundary; coordinate from GNIS-derived index |
| Claughton Island (Brickell Key) | 25.7670 | -80.1859 | [280504](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/280504); [county confirms Brickell Key alias](https://www.miamidade.gov/govaction/matter.asp?file=true&fileAnalysis=false&matter=051568&yearFolder=Y2005) | Brickell-side island anchor; coordinate from GNIS-derived index |
| Dodge Island (PortMiami) | 25.7745 | -80.1709 | [1884389](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/1884389) | Port island between mainland and Miami Beach; coordinate from GNIS-derived index |
| Biscayne Island | 25.7904 | -80.1753 | [278850](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/278850) | Venetian island west of Miami Beach; coordinate from GNIS-derived index |
| Di Lido Island | 25.7901 | -80.1589 | [281545](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/281545) | Venetian island east of Biscayne Island; coordinate from GNIS-derived index |
| Fisher Island | 25.7609 | -80.1406 | [282501](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/282501) | South of Government Cut; primary GNIS record indexed |
| Virginia Key | 25.7437 | -80.1487 | [292783](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/292783) | South of Fisher Island and north of Bear Cut; coordinate from GNIS-derived index |
| Key Biscayne island | 25.6982 | -80.1614 | [294314](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/294314) | Outer barrier-island anchor; coordinate from GNIS-derived index; distinct from the Village of Key Biscayne civic centroid |
| Crandon Beach | 25.7067 | -80.1519 | [2078649](https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/2078649) | Named beach on Key Biscayne; coordinate from GNIS-derived index, not the surf-line position |

The four-decimal rounding describes map-scale anchors only. It is **not** an accuracy claim: a GNIS representative point can be much farther from the relevant shore than the rounding interval. For island outlines, use the actual [NOAA CUSP shoreline segments](https://www.fisheries.noaa.gov/inport/item/60812) and check against [2023 NOAA Miami orthophotos](https://www.fisheries.noaa.gov/inport/item/71599). Preserve segment dates and the photo's tide limitation.

## South Beach and beach transect controls

| Reach | Official control | Measurement status |
| --- | --- | --- |
| South Beach | The [City of Miami Beach defines it](https://www.miamibeachfl.gov/city-hall/tourism-culture/film-print/frequently-asked-questions/) from the tip of South Pointe Park to 23rd Street. | **Named extent, not a measured length or polygon.** Use this to set the pilot's north/south limits. |
| South Pointe | [South Pointe Park](https://www.miamibeachfl.gov/city-hall/parks-and-recreation/parks-facilities-directory/south-pointe-park/) is at 1 Washington Avenue and has beach access. | **Address anchor only.** Locate its ocean and Government Cut shore edges in CUSP/orthophotos. |
| Lummus beachfront | [Lummus Park](https://www.miamibeachfl.gov/city-hall/parks-and-recreation/parks-facilities-directory/lummus-park/) runs along Ocean Drive from 5th Street to 14th Place; the city reports 26.34 acres for the park. | **Named alongshore reach, not sand width.** Choose perpendicular transects at 5th, 10th, and 14th Streets, then measure dune/vegetation edge to shoreline in dated imagery. |
| Crandon Beach | The GNIS point above locates the named Key Biscayne beach. | **Point only.** Select at least one cross-shore transect after shoreline and imagery extraction. |

No beach width is asserted here. Width changes with tide, storms, nourishment, and the chosen landward edge. A future transect record should contain both endpoint coordinates, distance in metres after projection, shoreline date, image date, tide assumption, and the definition of the inland edge. The 2023 NOAA imagery was **not tide coordinated**, so its wet edge cannot by itself stand for mean high water.

## Datum-safe use

Use a single projected horizontal system in metres for geometry, then convert NOAA's 2021 LiDAR/DEM elevations from the file's **NAVD88/GEOID18 US survey feet** to metres. Keep the chosen in-game water surface as a documented offset from NAVD88. The [2-foot NOAA DEM](https://www.fisheries.noaa.gov/inport/item/76039) represents bare ground and omits bridge decks; it is not a bathymetric source. Check each NOAA CUSP segment's shoreline definition and date; charted water depths may use MLLW. Use [NOAA VDatum](https://nauticalcharts.noaa.gov/learn/vdatum.html) before combining vertical values from different datums.
