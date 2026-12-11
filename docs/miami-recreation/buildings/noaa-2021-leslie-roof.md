# Independent 2021 LiDAR roof check: Leslie Hotel

**Measured 2026-12-10 from free NOAA 2021 source data.** The matched [Leslie Hotel county footprint](measured-landmark-footprints.md), `OBJECTID=40306`, has an independently sampled **upper roof surface about 16.0 m (52.5 ft) above adjacent ground**. This is a *2021 visible-roof estimate*, not a claim about highest decorative detail, permit height, or today's roof. It is close to the county's raw `BLDG_HEIGHT=53.7672` (likely feet, or **16.39 m** if converted); the 0.39 m difference is consistent with different roof/ground definitions but does not establish the county field's formal unit.

## Exact source and tile

- [NOAA 2021 Miami-Dade LiDAR metadata](https://www.fisheries.noaa.gov/inport/item/76028): classified LAS 1.4, 2021 acquisition, no access constraint, CC0. Its classification definition assigns **2 = ground** and **6 = building**. The orthometric bulk product uses NAD83(2011) / UTM zone 17N **EPSG:6346** horizontally and **NAVD88 / GEOID18, EPSG:5703**, in metres vertically. The LAS header of the selected tile confirms this compound CRS.
- [NOAA tile-index GeoPackage](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.gpkg), layer `tileindex_fl2021_miami_dade_m10338`, `fid=3205`, bounds roughly **E 586863.875–587244.813; N 2851859.000–2852240.750 m**. The matched building's **entire** county polygon bounding box, E 587177.239–587217.254 and N 2851993.472–2852012.262 m, lies within this tile. The tile-index CRS is EPSG:6346.
- [Exact NOAA COPC LAZ tile](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210410_318455F.copc.laz): **73,672,197 bytes**, **15,673,661 points**, SHA-256 `6c70dd9550d0baf3e2c330e550011c86ea5f90aad57ece5f9ce6b037b8b9ef14`. The date-like filename is an identifier; NOAA's metadata lists several 2021 flight windows, so it is not treated here as the precise acquisition date for this roof.
- [County address-bearing footprint query](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query): `where=OBJECTID=40306`, `returnGeometry=true`, `outSR=26917`, `f=json`. Address **1244 OCEAN DR**, `YEAR_BUILT=1937`, `UNIQUEID=D3_MDC_Building_7103`. The [Miami Beach historic inventory](https://www.miamibeachfl.gov/architecture/art-deco/) and [city-hosted site plan](https://miamibeach.novusagenda.com/agendapublic/AttachmentViewer.ashx?AttachmentID=11796&ItemID=5017#page=1) corroborate the named building and location.

## Sampling rule and result

The script [measure-noaa-roof.py](measure-noaa-roof.py) transforms the county polygon from EPSG:26917 to NOAA's EPSG:6346 and streams the one LAZ file in million-point chunks. It accepts **class 6 building returns inside the polygon at least 2 m from its edge**, and **class 2 ground returns outside the polygon 3–12 m from its edge**. This avoids most adjacent-building and wall-edge mixing. It subtracts the ground median from the roof **90th percentile**, representing a high, well-populated roof surface instead of a single possibly noisy maximum.

| Sample | Point count | NAVD88 height, metres |
| --- | ---: | ---: |
| Class 6 roof, inset 2 m | **21,528** | P50 **14.746**; P75 **17.196**; P90 **17.696**; P95 **17.776**; P99 **17.826** |
| Class 2 adjacent ground, 3–12 m outside | **9,063** | P25 **1.636**; P50 **1.696**; P75 **1.816**; P95 **2.256** |
| Upper roof minus nearby ground | — | **17.696 − 1.696 = 16.000 m** (**52.49 ft**) |

Changing the cut to **roof inset 3 m** and **ground 5–10 m outside** yields **15.89 m**, a **0.11 m** sampling-window difference. The roof has multiple height bands; its **median** is not the top roof level. The estimate describes the high roof visible to LiDAR, not parapets or rooftop equipment. The [NOAA bare-earth DEM metadata](https://www.fisheries.noaa.gov/inport/item/76039) reports 1.15 m horizontal accuracy at 95% and 9.6 cm vertical accuracy for **bare-earth DEM** in nonvegetated terrain; that DEM figure does **not** certify rooftop classification or this 16.0 m difference. Polygon age/edge alignment, roof tier choice, and any post-2021 changes are larger interpretation risks. No surveyed uncertainty interval is claimed.

## Reproduce

Download the [county polygon](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query) and the [NOAA LAZ](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210410_318455F.copc.laz). The tile choice can be independently checked by opening NOAA's GeoPackage with SQLite and intersecting the footprint's UTM bounding box against `rtree_tileindex_fl2021_miami_dade_m10338_geom`. With Python 3.10 and temporary packages `laspy==2.7.0`, `lazrs==0.8.2`, `numpy==2.2.6`, `pyproj==3.7.1`, run:

```sh
curl -L --get 'https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query' \
  --data-urlencode 'f=json' --data-urlencode 'where=OBJECTID=40306' \
  --data-urlencode 'outFields=OBJECTID,UNIQUEID,ADDRESS,YEAR_BUILT,BLDG_HEIGHT' \
  --data-urlencode 'returnGeometry=true' --data-urlencode 'outSR=26917' \
  -o /private/tmp/leslie-county-utm.json
curl -L 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210410_318455F.copc.laz' \
  -o /private/tmp/noaa-2021-leslie.copc.laz
python measure-noaa-roof.py /private/tmp/leslie-county-utm.json /private/tmp/noaa-2021-leslie.copc.laz 40306
```

The source files and decoder were kept under `/private/tmp` during research; **no LiDAR tile or generated game asset was added to the repository**.
