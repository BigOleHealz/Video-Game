# Miami research handoff 2 report

Research checked December 10, 2026. The current facade and photo files are the -v3 pair. Brickell Key and Watson Island use their -v2 collections. The first checkpoint is e261895. The [README](README.md) documents the file selection rules, licences, projection and source vintages.

## Facades and landmarks

The packet covers **118 facade entries** and **159 licensed photo references** across **77 landmarks**. The mainland photo pass found one or more matches for **24 of the 42** entries that lacked references. Across both areas, **21** meet the 3–5 photo target, **20** have a confirmed front view, **9** have a nighttime reference, and **2** have both. Three photo records have no usable capture year. No image files are bundled.

The three requested roof and footprint matches are **Park Central 22.23 m** (OSM way 255394411), **Delano 46.01 m** (way 263592326), and **Congress 12.00 m** (way 380875534). All three heights are measured above nearby ground in NOAA 2021 LiDAR. The Delano value describes the matched main mass. [Building footprints](landmarks/landmark-footprints.geojson), [NOAA LiDAR](https://www.fisheries.noaa.gov/inport/item/76028).

| File | Rows or features | Basis and coverage |
| --- | ---: | --- |
| [facades/landmark-facades-v3.csv](facades/landmark-facades-v3.csv) | 118 | Current. 70 published and 39 estimated floor counts. Roof references comprise 41 measured roofs, 60 published architectural values and 17 blanks. All 94 floor pitches and 9 podium heights are estimates. |
| [facades/landmark-photos-v3.csv](facades/landmark-photos-v3.csv) | 159 | Current. Published Commons licensing and capture metadata. View labels follow the file or visual interpretation where possible. |
| [facades/landmark-facades-v2.csv](facades/landmark-facades-v2.csv) | 118 | Earlier facade register. Used with the earlier photo register. |
| [facades/landmark-photos-v2.csv](facades/landmark-photos-v2.csv) | 154 | Earlier Commons register before the final night-photo pass. |
| [facades/landmark-facades.csv](facades/landmark-facades.csv) | 118 | First facade checkpoint. |
| [facades/landmark-photos.csv](facades/landmark-photos.csv) | 124 | First photo checkpoint. |
| [landmarks/landmarks-southbeach-additions.csv](landmarks/landmarks-southbeach-additions.csv) | 31 | 28 additions plus the three baseline roof supplements. 16 measured heights and 15 gaps. |
| [landmarks/landmark-footprints.geojson](landmarks/landmark-footprints.geojson) | 16 | Published OSM outlines and measured above-ground LiDAR roofs. |

### Facade and landmark gaps

The remaining mainland photo gaps are Brickell City Centre North Squared, Okan Tower, The Residences at 1428 Brickell, Baccarat Residences Miami, Mercedes-Benz Places, Santander Tower, E11EVEN Club Hotel & Residences, E11EVEN Club Residences Beyond, Legacy Hotels & Residences, Miami River Phase 1, Una Residences, Downtown 6th, LOFTY Brickell, Miami World Towers 1, Avant at Met Square, Parkline South, Downtown 5th East Tower, and Downtown 5th West Tower. North Squared is a proposed site. For the remaining entries, candidate files were absent, could not be matched to the correct building, or did not provide usable license evidence. Commons search and category metadata requests also returned rate limits.

The 15 unresolved South Beach roof or footprint matches are Netherland Condominium, Fillmore Miami Beach at the Jackie Gleason Theater, Española Way east block ensemble, Miami Beach Main Post Office, Miami Beach Ocean Rescue Headquarters, 5th Street Lifeguard Tower, 6th Street Lifeguard Tower, 8th Street Lifeguard Tower, 10th Street Lifeguard Tower, 12th Street Lifeguard Tower, 13th Street Lifeguard Tower, 14th Street Lifeguard Tower, 15th Street Lifeguard Tower, Lincoln Road Lifeguard Tower, and 17th Street Lifeguard Tower. Lifeguard station names are place references. Only a subset has a licensed, dated design reference. The 8th Street anniversary wrap is a 2026 appearance record. Shelborne and the Raleigh are north of the pilot boundary. Podium heights are blank for 109 facade entries, and exact floor-by-floor stepbacks and glazing finishes still need design evidence or field measurement.

## Nightlife

| File | Rows | Basis and coverage |
| --- | ---: | --- |
| [nightlife/nightlife-brickell.csv](nightlife/nightlife-brickell.csv) | 16 | 14 open, one closed, one operating status unverified. Published address and status evidence. Signage impressions and placement remain estimated. |
| [nightlife/nightlife-southbeach-additions.csv](nightlife/nightlife-southbeach-additions.csv) | 15 | Eight new venue or former-location records and seven supplements. Includes the street-level Clevelander pool and Medium Cool’s old and current addresses. |

Better Days has a published 2026 license record and unverified current operation. Many signs have no licensed front view, and queue layout, opening hours and detailed stage positions can change. [State license record](https://www2.myfloridalicense.com/abt/documents/CityFeeDistribution3rdQtr2025-2026.pdf#page=1165), [Clevelander](https://www.clevelander.com/clevelander-beach-club.htm), [Medium Cool](https://www.mediumcool.miami/home).

## Islands and crossings

| File | Features or rows | Basis and coverage |
| --- | ---: | --- |
| [islands/brickell-key/features-v2.geojson](islands/brickell-key/features-v2.geojson) | 129 | Building heights 23 measured, 1 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/brickell-key/notes-v2.md](islands/brickell-key/notes-v2.md), [islands/brickell-key/notes.md](islands/brickell-key/notes.md) |
| [islands/brickell-key/features.geojson](islands/brickell-key/features.geojson) | 105 | Earlier checkpoint. Use the revised collection above. |
| [islands/dodge-island-portmiami/features.geojson](islands/dodge-island-portmiami/features.geojson) | 571 | Building heights 91 measured, 13 published, 4 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/dodge-island-portmiami/notes.md](islands/dodge-island-portmiami/notes.md) |
| [islands/fisher-island/features.geojson](islands/fisher-island/features.geojson) | 669 | Building heights 118 measured, 6 published, 11 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/fisher-island/notes.md](islands/fisher-island/notes.md) |
| [islands/key-biscayne/features.geojson](islands/key-biscayne/features.geojson) | 3,184 | Building heights 1686 measured, 17 published, 33 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/key-biscayne/notes.md](islands/key-biscayne/notes.md) |
| [islands/star-palm-hibiscus/features.geojson](islands/star-palm-hibiscus/features.geojson) | 702 | Building heights 470 measured, 5 published, 56 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/star-palm-hibiscus/notes.md](islands/star-palm-hibiscus/notes.md) |
| [islands/venetian-islands/features.geojson](islands/venetian-islands/features.geojson) | 928 | Building heights 567 measured, 15 published, 2 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/venetian-islands/notes.md](islands/venetian-islands/notes.md) |
| [islands/virginia-key/features.geojson](islands/virginia-key/features.geojson) | 769 | Building heights 159 measured, 20 published, 15 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/virginia-key/notes.md](islands/virginia-key/notes.md) |
| [islands/watson-island/features-v2.geojson](islands/watson-island/features-v2.geojson) | 302 | Building heights 38 measured, 2 published, 5 estimated. Published NOAA shoreline and OSM geometry plus scoped imagery estimates. [islands/watson-island/notes-v2.md](islands/watson-island/notes-v2.md), [islands/watson-island/notes.md](islands/watson-island/notes.md) |
| [islands/watson-island/features.geojson](islands/watson-island/features.geojson) | 302 | Earlier checkpoint. Use the revised collection above. |
| [crossings/causeways.geojson](crossings/causeways.geojson) | 270 | 224 published OSM road segments and 46 bridge-tagged intervals across eight corridors. |
| [crossings/bridge-deck-samples.csv](crossings/bridge-deck-samples.csv) | 538 | 518 measured on OSM axes. 20 measured NOAA fallback heights re-stationed from county-reference axes. |
| [crossings/bridge-approaches.csv](crossings/bridge-approaches.csv) | 92 | All 46 intervals have two published map joins. 62 ends have estimated outer controls and 78 ends have a nearby measured deck return. Lane counts are published on 64 rows, estimated on eight and open on 20. |

The active island collections include 3,357 buildings with 3,152 measured, 78 published and 127 estimated heights. Native OSM coverage varies on Key Biscayne, and mapped private docks, marina slips and seawall faces are incomplete. Terminal and crane positions represent the stored imagery date, with four examples of a ship at berth. New terminal changes and typical 2026 occupancy remain open. [NOAA CUSP](https://www.fisheries.noaa.gov/inport/item/60812), [NOAA imagery](https://www.fisheries.noaa.gov/inport/item/71599).

Bridge intervals follow OSM tagging and split a physical bridge where the mapping does. True ramp starts, bearing and pier geometry, future reconfigurations, and underside clearance remain open. Seven mapped intervals lack accepted deck samples. The western Rickenbacker approaches and newer construction need further survey. [FHWA 2026 inventory](https://www.fhwa.dot.gov/bridge/nbi/nbi_data_2026.cfm), [NOAA LiDAR](https://www.fisheries.noaa.gov/inport/item/76028).

## Ground and street detail

| File | Rows, features or valid cells | Basis and coverage |
| --- | ---: | --- |
| [ground/terrain-brickell-downtown-4m.tif](ground/terrain-brickell-downtown-4m.tif) | 568,283 | Measured NOAA 2021 DEM derived 4 m ground cells in a 649 × 1,225 raster. |
| [ground/terrain-islands-biscayne-4m.tif](ground/terrain-islands-biscayne-4m.tif) | 527,744 | Measured NOAA 2021 DEM derived 4 m ground cells in a 723 × 1,764 raster. |
| [ground/terrain-islands-central-4m.tif](ground/terrain-islands-central-4m.tif) | 273,118 | Measured NOAA 2021 DEM derived 4 m ground cells in a 1,501 × 910 raster. |
| [ground/terrain-islands-venetian-4m.tif](ground/terrain-islands-venetian-4m.tif) | 53,753 | Measured NOAA 2021 DEM derived 4 m ground cells in a 850 × 267 raster. |
| [ground/terrain-islands-virginia-4m.tif](ground/terrain-islands-virginia-4m.tif) | 248,402 | Measured NOAA 2021 DEM derived 4 m ground cells in a 932 × 741 raster. |
| [ground/terrain-southbeach-4m.tif](ground/terrain-southbeach-4m.tif) | 183,343 | Measured NOAA 2021 DEM derived 4 m ground cells in a 376 × 504 raster. |
| [ground/terrain-sources.csv](ground/terrain-sources.csv) | 119 | Published NOAA source tile URLs for the two pilot mosaics. |
| [ground/terrain-island-sources.csv](ground/terrain-island-sources.csv) | 236 | Published NOAA source tile URLs and hashes for the four island mosaics. |
| [ground/street-furniture.csv](ground/street-furniture.csv) | 155 | 114 mapped bus stops, 22 mapped lamps, 15 estimated streetscape rows and four published design controls. |
| [ground/seawalls.geojson](ground/seawalls.geojson) | 20 | 10 published waterfront path lines, one mapped seawall, four estimated hard-edge traces, one measured edge top and four measured DEM ground controls. |

The South Beach grid fills all 183,343 CUSP land cells. Brickell/Downtown fills 568,283 of 568,304 CUSP land cells, with 21 cells left as NoData. These are bare-earth data. Use bridge deck and edge-surface controls for above-ground features. Bathymetry, continuous structural wall crests, actual lamp heights and surveyed sidewalk and palm spacing remain open. Scatter and dimension values in the furniture rows are explicitly estimated. [NOAA bare-earth DEM](https://www.fisheries.noaa.gov/inport/item/76039).

## Validation

Checked CSV headers and field counts, photo identity and license fields, local-frame geometry and unique feature IDs, cross-file references, and all six GeoTIFF reads. The two additions CSVs retain the original headers. The three requested roof controls are positive, above-ground measured values tied to their named OSM outlines. All changes are additive and under the handoff folder.
