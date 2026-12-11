# South Beach sand-width and elevation pilot

Three east–west transects through South Beach were measured from **NOAA's October 21, 2023 orthophoto**, rather than from perspective imagery or the width of the whole barrier island. The beach edge below means the seaward edge of dune vegetation/shadow where a continuous bright sand strip begins; the water edge means the first near-infrared-dark water pixel. These are image-derived **visible-sand widths at the acquisition tide**, not surveyed legal shorelines or stable design dimensions.

| Transect, approximate latitude | Landward sand edge (lon, lat) | Seaward water edge (lon, lat) | Visible-sand width | 2021 DEM at landward edge | 2021 DEM near mid-sand |
| --- | --- | --- | ---: | ---: | ---: |
| 25.775° N | -80.13043860, 25.77500620 | -80.12941147, 25.77500006 | **103 m** | 8.93 ft / 2.72 m NAVD88 | 6.25 ft / 1.91 m at 52 m west of CUSP shoreline |
| 25.780° N | -80.12931874, 25.78000764 | -80.12798241, 25.77999964 | **134 m** | 11.34 ft / 3.46 m NAVD88 | 4.85 ft / 1.48 m at 61 m west of CUSP shoreline |
| 25.790° N | -80.12779272, 25.79000676 | -80.12667569, 25.79000006 | **112 m** | 12.47 ft / 3.80 m NAVD88 | 5.92 ft / 1.80 m at 57 m west of CUSP shoreline |

## Source files and method

- [NOAA 2023 orthophoto metadata](https://www.fisheries.noaa.gov/inport/item/71599); the exact [GeoTIFF tile `585000e2853000n.tif`](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif) covers all three lines. Its [tile index](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/tileindex_MiamiFL_RGBN_2023.zip) identifies the tile. Raster CRS is NAD83(2011) / UTM zone 17N (`EPSG:6346`), 0.25 m pixels, bands 1–4 red/green/blue/near infrared, band 5 alpha. NOAA states that the image was **not tide coordinated**.
- [NOAA 2021 Miami-Dade bare-earth DEM metadata](https://www.fisheries.noaa.gov/inport/item/76039), [tile index](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/tileindex_FL_Miami_Dade_DEM_2021.zip), and exact elevation tiles: [`318755B`](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/DEM_2021_2FT_318755B.tif) for the 25.775° landward and midpoint samples, [`318455K`](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/DEM_2021_2FT_318455K.tif) for 25.780°, and [`318155O`](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/dem/FL_Miami_Dade_DEM_2021_10339/DEM_2021_2FT_318155O.tif) for 25.790°. Native horizontal CRS is NAD83(2011) / Florida East (US survey feet), `EPSG:6438`; elevation is NAVD88 GEOID18 in US survey feet, converted with 0.3048006096012192 m/ft. Grid spacing is 2 US survey feet. The DEM removes bridges and is a terrain source, not a structure-height source.
- The northing of each east–west line is fixed at the UTM projection of the corresponding 25.775°, 25.780°, or 25.790° [CUSP pilot shoreline intersection](measured-coast-controls.md). These are `2851055.30`, `2851609.95`, and `2852718.35` m respectively. Starting from CUSP eastings `587294.87`, `587427.51`, and `587558.19` m, move west by the offset `d` in the next table. The CUSP intersections establish repeatable transect placement only; **both beach edges come from the 2023 image**.

Downloaded-file checksums, to verify the exact rasters used for these measurements:

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `585000e2853000n.tif` (locally named `miami-south-beach-2023.tif`) | 478,201,682 | `276a832aa671e32798d0dac675a5411bbe83f8675aaf2ede242c6a40b9438c95` |
| `DEM_2021_2FT_318755B.tif` | 1,048,038 | `be41a3337323e6ca1714c18282a13b99b167274d64c93cdfdad6a81952fd29ca` |
| `DEM_2021_2FT_318455K.tif` | 580,846 | `435d63667194bb0ab9d6a6e6ede0c9a979649583c4b786976de4178851899a83` |
| `DEM_2021_2FT_318155O.tif` | 895,544 | `574e0678ec85b29a14a3acbc0912be63469ba72490fa83cadc78954c642b4e0b` |

| Latitude | Landward offset `d` | Water-edge offset `d` | Image classification check |
| --- | ---: | ---: | --- |
| 25.775° | +104 m | +1 m | At +104 m median red/NIR = 185/200; at +1 m = 163/30. |
| 25.780° | +128 m | -6 m | At +128 m median red/NIR = 221/194; at -6 m = 167/43. |
| 25.790° | +113 m | +1 m | At +113 m median red/NIR = 221/183; at +1 m = 153/34. |

For each integer-metre offset, take the median of red and near-infrared pixels in a **1 m east–west × 4 m north–south** box centered on the line. Scan east from offset +110 m, +140 m, or +125 m respectively. The first bright sand sample has median red >180 and near infrared >50; continuing east, the first water sample has median near infrared <50. These thresholds were checked against the RGB/NIR image at the three lines and are specific to this tile. The listed offsets are the integer-metre transition samples; subtract the water offset from the landward offset for width. Transform UTM endpoints to longitude/latitude for the table. Sample the DEM cell containing each listed landward edge and the stated sand midpoint, rather than interpolating between DEM cells. The DEM mid-sand values are from a different survey year than the image.

## Use and limits

Treat the three widths as **approximately ±5 m image-interpretation controls**, with the main ambiguity at the vegetation/sand transition and wet intertidal sand. The 0.25 m pixel spacing is finer than that interpretation uncertainty; NOAA reports 1.5 m horizontal positional accuracy at 95% confidence for the orthophoto. The water edge moves with tide and waves; these numbers describe one October 2023 capture and must not be extrapolated to every beach segment or treated as present-day widths. The 2021 DEM heights are spot cells, not 2023 beach heights. NOAA reports 9.6 cm nonvegetated vertical accuracy at 95% confidence for the DEM as a whole; temporal beach change and the dune-edge classification add uncertainty to these paired profiles. Neither data set provides building or bridge heights. For a game, these controls can anchor a pilot mesh while additional transects and more recent imagery establish spatial variation. Both source datasets are listed by NOAA as CC0 and free to download.
