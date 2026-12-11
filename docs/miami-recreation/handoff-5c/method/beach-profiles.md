# South Beach profiles

[Profile stations v3](../ground/beach-profiles-additions-v3.csv) contain 5,958 rows across the 51 inherited transects. [Feature lines v3](../ground/beach-lines-additions-v3.geojson) retain the inherited dune crest, dune toe and vegetation lines. They replace the dry-sand limit and add a separately identified as-imaged waterline. [Image controls](../ground/beach-profile-controls-v3.csv) record both coastal edges, each prior endpoint and a comparison shoreline from 2025. [Peak audit](../ground/beach-lidar-peak-audit-v3.csv) records the local classes and elevations behind the two structural exclusions.

## Elevated returns at 14th–15th Streets

The sb-40 and sb-41 maxima at x 271.11 and 273.71 m are on the Il Villaggio complex at 1455 Ocean Drive. The 2023 NOAA and 2025 USDA aerials show the traverses crossing roof, raised deck or covered grade at this address. The 2021 returns include a class-2 median of 6.139 m NAVD88 at sb-40, where class-6 building returns have an 8.689 m median, and a class-2 median of 9.179 m at sb-41. The bright and shaded areas change location between images as viewpoint and illumination change. The overlap with the elevated complex and the return classes together identify structural influence in the terrain profile. These window statistics do not establish the elevation beneath the deck. [City staff report HPB24-0611](https://miamibeach.novusagenda.com/agendapublic/AttachmentViewer.ashx?AttachmentID=79586&ItemID=35450#page=1), [2021 classified LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), [NOAA 2023 imagery](https://www.fisheries.noaa.gov/inport/item/71599), [USDA 2025 aerial tile](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

The revised series withholds usable ground along the marked overbuilt runs from x 243 to 308 m at sb-40 and from x 239 to 320 m at sb-41. The old values, including 6.147 and 9.246 m, stay in `raw_dem_m_navd88` and `prior_ground_m_navd88`. The rest of each transect peaks on the dune at 4.301 and 4.706 m respectively. There are 74 structure or covered-grade stations. The ground surface beneath those portions of the complex remains unresolved.

## Waterline and wet sand

The north–south profile spacing and the prior local axes and origins are preserved. The as-imaged 21 October 2023 contact is the first sustained reach of low near-infrared response with green greater than red. We sampled 0.25 m across the image along each inherited transect, used the median over 11 parallel samples spanning 2.75 m and smoothed across five cross-shore samples. The water threshold is the offshore infrared median plus 32% of the contrast to the bright land median. Requiring a further 2 m of low infrared response reduces isolated foam and image noise. Comparing infrared-only thresholds of 24% and 40% across the strips moves the inferred contact by 0.50–1.75 m. The working horizontal allowance is ±2.5 m. [NOAA 2023 imagery metadata](https://www.fisheries.noaa.gov/inport/item/71599), [original tile](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif).

The dry–wet control is the first quarter-metre seaward of the last bright red-band sample landward of contact, within a 15 m landward search. Its brightness criterion is a 9-digital-number drop relative to the local dry-sand 55th percentile. The damp band is visible in the image strips and may include the shoreward edge of swash. Its working horizontal allowance is ±3 m. Across the 51 profiles the estimated wet band ranges from 3.0 to 6.25 m wide. There are 103 wet-sand stations, up from 81. Of these, 36 were dry-sand rows in v2 and one is a new 2 m sample before the endpoint. The classifications describe optical surface appearance during the image acquisition. Soil moisture, survey-grade wet/dry position and persistent intertidal bounds remain unresolved.

The final row of every profile marks the 2023 contact. Moving to that observation extends 36 prior endpoints, shortens six and leaves nine in place. The shifts range from −1.25 to +2.50 m and the median shift is +0.50 m. The same contact rule on the 17 November 2025 ortho, with a wider search window, corroborates a visible shoreline at every transect and yields positions −7.75 to +14.75 m relative to the 2023 contact. Tide, runup, image timing and genuine beach movement are confounded between the two dates. The 2023 rows stay aligned with the 2023 classifications. [USDA 2025 metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

The old ground values and sample positions are inherited where usable. Rows that coincide with the −1.100 m hydroflattened surface retain the number in the raw field and leave the usable ground field empty. Additional stations retain a bilinear 2021 DEM value as ground only where all contributing cells are usable. Each as-imaged waterline row leaves its height blank. Its older DEM context is in `raw_dem_m_navd88` with `raw_dem_status`. This preserves the timing and nature of the −1.1 to +1.1 m elevation range in v2. The first three line features and the 2020 FDEP comparison survey stay available in the inherited releases. [2021 NOAA DEM](https://www.fisheries.noaa.gov/inport/item/76039), [FDEP shoreline survey archive](https://floridadep.gov/rcp/beach-survey-services/content/historic-shoreline-database).

[Ocean Drive east kerb control](../ground/ocean-drive-east-kerb-v3.csv) reports the station-zero checkpoints and the [kerb method](ocean-drive-kerb.md) describes the adjustment. Use this alongside the inherited geometry. North of the terminus the prior origin remains a Beachwalk proxy.

## Reproduction

Use Python with NumPy, Rasterio, pyproj, laspy with lazrs, and Pillow for the optional visual QA. The [input manifest](beach-inputs-v3.csv) supplies original URLs and SHA-256 values for all ten source files. DEM filenames in the two cache directories are interchangeable by basename. The DEM's horizontal search uses NAD83(2011) / Florida East (US survey feet), EPSG:6438, and its NAVD88 elevations convert by multiplying by 1200/3937. The direct point audit samples 2.4 m square windows centered on the old peaks using the published EPSG:6346 coordinates and NAVD88 metre elevations. Only output profiles and controls are provided here.

Run from the repository root with a fresh output directory.

```sh
base=docs/miami-recreation/handoff-4c/ground
method=docs/miami-recreation/handoff-5c/method
out=/tmp/beach-v3
mkdir "$out"
python3 "$method/beach_shore_controls.py" "$base/beach-profiles-additions-v2.csv" \
  /path/to/585000e2853000n.tif /path/to/port-naip-20251117.tif \
  "$out/beach-profile-controls-v3.csv"
python3 "$method/beach_profiles.py" "$base/beach-profiles-additions-v2.csv" \
  "$base/beach-lines-additions-v2.geojson" "$out/beach-profile-controls-v3.csv" \
  "$method/beach-structure-controls.csv" "$out" --dem-dir /path/to/dem
python3 "$method/beach_lidar_audit.py" "$method/beach-structure-controls.csv" \
  /path/to/20210410_318455C.copc.laz "$out/beach-lidar-peak-audit-v3.csv"
python3 "$method/review_beach_imagery.py" "$base/beach-profiles-additions-v2.csv" \
  /path/to/585000e2853000n.tif "$out/review" --naip-ortho /path/to/port-naip-20251117.tif
```
