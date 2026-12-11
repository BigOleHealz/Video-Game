# Marina location checks

[Marina register v4](../water/marinas-additions-v4.csv) supersedes the 4c v3 register. [Location controls](../water/marina-position-controls-v4.csv) include additional site references and document how each point was selected. Coordinates use EPSG:26917 with local x east and z south from easting 587042.3982486561 m and northing 2851015.7623790684 m. Latitude and longitude are WGS84. Off-grid distances are shortest distances to the edge of the inherited bathymetry raster. Open-water points locate general basins or frontage. They carry no individual berth clearance or approach depth.

## Brickell Key

The x −5485, z +925 point is a west baywalk frontage reference about 90 m north of the bridge vicinity. The DDA places its possible water taxi site B11 on this part of the island in a schematic 2024 exhibit. The approximate 60 m working location allowance reflects that exhibit and the generic frontage reference. The 2025 aerial shows a continuous seawall and waterfront path at the reference. The master association prohibits docking and passenger unloading. A City capital plan described a 50 ft floating taxi dock as an unfunded proposal. The historic marina applications went through several changes and the 2002 recommended order called for denial of the amended lease and permit. These records document proposals. An operating slip basin and precise future docking coordinates remain unverified. [DDA exhibit B](https://www.miamirivercommission.org/PDF/Agenda%2007.15.2024/2024_007_Waterborne_Transportation_Reso_v6_GW_NS_As%20Amended_FINAL%20PKG.pdf#page=8), [Brickell Key Association baywalk rules](https://websites.kw-ic.com/brickellkeymaster/), [City capital plan, taxi dock](https://archive.miami.gov/budget/docs/FY22/FY22ProposedCapital.pdf#page=271), [recommended order, case 01-3217](https://flrules.elaws.us/Gateway/CourtOrders/2001/01-003217/01003217.PDF#page=41), [2025 NAIP east tile](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

## Miami River and Maule Lake

The Hurricane Cove operator publishes 25.787436° N, 80.226369° W. That point falls on the boatyard pavement in 2025 NAIP and is 879 m west of the grid. The separate ortho point x −9540, z −1312 lies in the water between its piers. At River Cove the ortho point x −9710, z −1395 lies between the main finger piers fronting the address in marine operating permit MOP-097. It is 1,110 m west of the grid. The published 2024 permit inventory lists 72 River Cove wet slips and the operator reports separate wet- and lift-slip size limits. Upstream basin bed levels remain outside the 4c grid. [Hurricane Cove operator contact](https://hurricanecovemiami.com/contact/), [River Cove operator](https://www.rivercovemarina.com/), [published permit inventory p. 107](https://www.miamidade.gov/resources/environment/documents/mpp-2025-clean-complete.pdf#page=107), [2025 NAIP west tile](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_sw_17_030_20251117).

River Landing's operator lists ten slips and a property contact coordinate 323.08 m west of the grid. Maule Lake stays outside the map box. Its state-published approximate southern boundary point is 14.34 km north of the grid's north edge. The register leaves the lake coordinate blank and provides the regulatory boundary reference only in the location controls. [River Landing operator](https://www.riverlandingmiami.com/marina/), [Florida Administrative Code, Maule Lake boundary](https://flrules.org/gateway/readRefFile.asp?filename=417_3c2--68C-22_ManateeSanctuary_eff_6-13-12.pdf&refId=3179#page=157).

## X44

The coastal launch ramp is x −4567, z −915. This register preserves [the inherited OSM aerodrome ID](https://www.openstreetmap.org/node/1327354294) as a prior reference. The FAA aeronautical reference is about 0.89 km southeast in open water. The old point near the apron edge and the ramp reference locate separate physical features. Private-use terminal facilities are listed by FDOT. The slip count and local ramp-bed elevation fields remain empty. See the [X44 evidence and method](x44-approach.md) for the approach profile, plan toe datum and gap in qualified nearshore bed returns. [2021 permit, existing conditions](https://www.miamidade.gov/govaction/legistarfiles/Matters/Y2021/210948.pdf#page=17), [FAA X44 listing](https://aeronav.faa.gov/Upload_313-d/supplements/CS_SE_20261029.pdf#page=141), [FDOT airport directory](https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/aviation/2026_fl_airport_directory.pdf#page=79).

## Reproduction

The input CSVs preserve the editorial point picks and reference roles. The generator checks the frame and derives coordinates, distance and grid scope using the inherited raster. From the repository root, run the generator with Python, pyproj and Rasterio. Use Pillow as well for the optional scratch imagery overlays. Open the two original USDA NAIP assets from their STAC items above. The overlays align both using EPSG:26917. X44 additionally uses the NOAA ortho and published permit in its companion method.

```sh
method=docs/miami-recreation/handoff-5c/method
old_water=docs/miami-recreation/handoff-4c/water
python3 "$method/marina_positions.py" \
  --prior-register "$old_water/marinas-additions-v3.csv" \
  --prior-grid "$old_water/bathymetry-10m.tif" \
  --location-controls "$method/marina-location-controls.csv" \
  --review-fields "$method/marina-review-fields.csv" \
  --output-dir /tmp/marina-rerun
python3 "$method/review_marina_imagery.py" \
  --east-naip /path/to/m_2508015_se_17_030_20251117.tif \
  --west-naip /path/to/m_2508015_sw_17_030_20251117.tif \
  --position-controls /tmp/marina-rerun/marina-position-controls-v4.csv \
  --output-dir /tmp/marina-review-images
```
