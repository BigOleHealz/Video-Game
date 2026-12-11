# Independent 2021 LiDAR roof check: Panorama Tower

**Measured 2026-12-10.** A 2021 NOAA LiDAR sample of the **high tower roof** gives **252.04 m (826.9 ft) above nearby ground**. This is an estimate of a densely sampled upper roof surface, not the tower tip. It aligns closely with the [Council on Vertical Urbanism (formerly CTBUH) architectural height of 251.9 m / 827 ft](https://www.skyscrapercenter.com/building/building/781), but its ground reference is a nearby median rather than the council's defined lowest significant pedestrian entrance. The council separately lists **264.3 m / 867 ft to tip**; the [developer's 868 ft](https://fecr.com/company-directors/casey-kaplan/) is approximately that tip measure. Those published numbers describe different parts of the same tower.

## Matched sources and tile coverage

- [County address-bearing building polygon](measured-landmark-footprints.md): `OBJECTID=342487`, `UBID=C2X6XFX3+XMX-0-0-0-0`, `ADDRESS=1100 BRICKELL BAY DR`, matching [Panorama's lobby address](https://www.panoramatower.com/?a=contact). Its **6,082.1 m² polygon includes the broad podium/site mass**, not just the shaft. County `FLOORS=81`, `YEAR_BUILT=2016`, and `BLDG_HEIGHT=null`; the council independently lists 81 floors and 2018 completion. The address/floor/location combination supports the building match, while the county's build-year field is not a completion date to impose on the model.
- [NOAA 2021 Miami-Dade classified LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), free and CC0, uses **class 2 = ground**, **class 6 = building**. The bulk LAZ tiles and LAS headers use **EPSG:6346 NAD83(2011) / UTM 17N** horizontally and **EPSG:5703 NAVD88 / GEOID18 metres** vertically. The county polygon was requested in EPSG:26917 and transformed to EPSG:6346 before point tests.
- The [NOAA GeoPackage tile index](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/tileindex_fl2021_miami_dade_m10338.gpkg) intersects Panorama's entire county polygon (E **581144.564–581245.422**, N **2849641.541–2849750.152 m**) with exactly two tiles: [`20210409_318751N.copc.laz`](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751N.copc.laz), `fid=4079`, **63,750,813 bytes**, SHA-256 `246b152e889e883f0b402318745b3feddff9ceab5a1c65383364f444ad3526b0`; and [`20210409_318751O.copc.laz`](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751O.copc.laz), `fid=4071`, **49,632,827 bytes**, SHA-256 `4d475127ce0370ae2544987ca992b321acaa3547b4612458fa546e39501ad07e`. Tile names are identifiers; the exact flight date over this building was not inferred from them.

## Isolating the shaft from the podium

The [measurement script](measure-noaa-panorama-roof.py) streams both tiles and clips classified points to the county polygon. The class 6 building-return histogram has **150,036 points at 50–60 m NAVD88** (broad podium/lower mass), **2,405 at 140–150 m**, and **190,469 above 200 m**, mostly 245–254 m; there are **no class 6 points in 150–240 m** within the 2 m inset sample. The **200 m threshold** is chosen from that large observed vertical gap, independent of the published tower height. The high cluster occupies about **45.01 × 72.71 m** in plan, E **581163.74–581208.75**, N **2849663.32–2849736.03 m**, much narrower than the 100.86 × 108.61 m full county polygon. It is a roof-return extent, **not a surveyed shaft polygon**.

| Classified point sample | Count | NAVD88 elevation, metres |
| --- | ---: | ---: |
| High class 6 building returns, inside county polygon, at least 2 m from edge, Z ≥ 200 m | **190,469** | P05 **245.575**; P50 **249.635**; P75 **252.765**; P90 **253.045**; P95 **253.135**; P99 **253.445** |
| Class 2 ground, outside polygon 3–12 m from edge | **38,375** | P25 **0.905**; P50 **1.005**; P75 **1.215**; P90 **2.195** |
| High roof P90 minus nearby ground P50 | — | **253.045 − 1.005 = 252.040 m** (**826.90 ft**) |

The P95 roof minus median ground is **252.13 m**. Tightening the roof inset to **3 m** and ground annulus to **5–10 m** produces **252.10 m**, only **0.06 m** above the primary rule. The roof cluster itself spans several metres of stepped/curved surface (P05 245.575 to P95 253.135). Ground along a large bayfront complex varies as well: using the sampled **P90 ground of 2.195 m** with the same roof P90 would give **250.85 m**. Therefore the apparent **0.14 m agreement** with the council's 251.9 m architectural height should **not** be described as survey-grade confirmation. Entrance grade and architectural top need separate plan-level confirmation.

There are also **1,573 unclassified class 1 returns above 255 m** inside the broad county polygon, reaching **263.035 m NAVD88**. They may include crown or technical features, facade reflections, and classification noise. A maximum unclassified point is not a reliable tip measurement. The sampled high roof at ~252 m and higher candidate returns to ~263 m make the distinction between the **827 ft architectural/roof level** and **867–868 ft tip** plausible, but do not locate the exact tip or establish the roof form in detail. The [council's measurement definitions](https://www.skyscrapercenter.com/building/building/781) should govern any published architectural-versus-tip comparison.

## Reproduce

Use the public [county query endpoint](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query), the two NOAA tiles above, and Python 3.10 with `laspy==2.7.0`, `lazrs==0.8.2`, `numpy==2.2.6`, `pyproj==3.7.1` installed in a **temporary** environment. The exact one-feature query and script were rerun and returned 252.04 m.

```sh
curl -L --get 'https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0/query' \
  --data-urlencode 'f=json' --data-urlencode 'where=OBJECTID=342487' \
  --data-urlencode 'outFields=OBJECTID,UBID,ADDRESS,YEAR_BUILT,FLOORS,BLDG_HEIGHT' \
  --data-urlencode 'returnGeometry=true' --data-urlencode 'outSR=26917' \
  -o /private/tmp/panorama-county-utm.json
curl -L 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751N.copc.laz' -o /private/tmp/20210409_318751N.copc.laz
curl -L 'https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/20210409_318751O.copc.laz' -o /private/tmp/20210409_318751O.copc.laz
python measure-noaa-panorama-roof.py /private/tmp/panorama-county-utm.json /private/tmp/20210409_318751N.copc.laz /private/tmp/20210409_318751O.copc.laz
```

The LAZ tiles and decoder remained under `/private/tmp`. No game code, dependency, or generated game asset changed.
