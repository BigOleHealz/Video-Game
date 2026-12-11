# Tide and land-height datum controls

**Verified 2026-12-10 from [NOAA CO-OPS Metadata API](https://api.tidesandcurrents.noaa.gov/mdapi/prod/).** These values support a consistent vertical reference for terrain, shorelines, bridges, and water. They are published tidal datums, not today's instantaneous water level or a 2026 local sea-level estimate.

## Station records and calculation

NOAA's station datum API returns all values in **metres above that station's `STND` reference**. For a tide datum's elevation relative to NAVD88, subtract the same station's `NAVD88` value: `datum_relative_to_NAVD88 = datum_value - NAVD88_value`. The table shows the actual API values and this derived difference.

| Station and status | NOAA datum values above `STND` (m) | Derived elevation relative to NAVD88 (m) | Source vintage |
| --- | --- | --- | --- |
| [8723214 Virginia Key](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723214.json?expand=details), **active**, 25.7314, -80.1618 | [MHW 3.750; MSL 3.431; MLLW 3.089; NAVD88 3.703](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723214/datums.json?units=metric) | **MHW +0.047; MSL -0.272; MLLW -0.614** | NOAA lists 1983–2001 tidal epoch, accepted Nov 6, 2020; analysis periods extend through Mar 2019 |
| [8723170 Miami Beach](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723170.json?expand=details), **removed July 29, 1981**, 25.7683, -80.1317 | [MHW 1.558; MSL 1.188; MLLW 0.760; NAVD88 1.481](https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/8723170/datums.json?units=metric) | **MHW +0.077; MSL -0.293; MLLW -0.721** | NOAA lists 1983–2001 epoch label, but station's datum analysis period is 1970–1978 and the station is inactive; historical comparison only |

The Virginia Key row is the safer initial water-level reference for the pilot because it is an active station with a much later analysis period. The Miami Beach row demonstrates local variation and why an obsolete station should not silently set the current South Beach sea surface. The apparent **0.030 m difference** between the stations' MHW-to-NAVD88 offsets is a difference in these published station records, not a measured 2026 gradient across Biscayne Bay.

## Modeling implications

- NOAA's [2021 Miami-Dade bare-earth DEM](https://www.fisheries.noaa.gov/inport/item/76039) uses NAVD88/GEOID18 elevations. If a game water surface is authored at the **Virginia Key published MHW**, set it at **NAVD88 +0.047 m** at that station after confirming the DEM tile's units. A surface at published MSL would be **NAVD88 -0.272 m**. Choose and record the intended game condition; waves and tides can vary around it.
- A charted depth in MLLW at Virginia Key has a datum zero **0.614 m below NAVD88 zero** at that station. Do not subtract a chart sounding directly from a NAVD88 terrain height. Use [NOAA VDatum](https://nauticalcharts.noaa.gov/learn/vdatum.html) or a locally valid transformation for other positions and products.
- An FHWA bridge's navigation clearance is not automatically tied to NAVD88 or to either of these station datums. Inspect the bridge record's definition and local chart before deriving deck height. The bare-earth DEM removes bridge decks; use classified LiDAR for deck profiles.
- Shoreline and beach appearance changes with tide, storms, nourishment, and sea-level change. These fixed published tidal datums should not be mistaken for the actual waterline in the non-tide-coordinated [2023 NOAA orthophoto](https://www.fisheries.noaa.gov/inport/item/71599).

**Next check:** sample a small NOAA DEM/2021 LiDAR tile near a selected shore and compare its ground/sea-wall heights with this datum choice. Keep the source raster, vertical unit, geoid, station record, and transformation version in the feature evidence register.
