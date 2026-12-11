# PortMiami source and reproduction notes

The field interpretation and individual source citations are in [the PortMiami notes](../islands/dodge-island-portmiami/port-waterfront-v3.md). [The preserved LiDAR audit](port-waterfront-lidar-audit.json) provides exact tile filenames, point counts and percentile outputs for the field calculations.

Use Python with `laspy[lazrs]`, NumPy, pyproj, pyshp and Shapely 2. The NOAA index and cloud tiles are in OCM project 10338. Download the tile index including the Shapefile sidecars and the tiles named in the audit. The point cloud CRS is NAD83(2011) / UTM 17N with NAVD88 metre heights. The query transforms horizontal positions to the inherited EPSG:26917 local frame. No vertical transformation is necessary. The 2025 reference orthophoto is USDA NAIP. Download a local copy of the NAIP asset if reviewing the visually traced portal controls. [NOAA project files](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [NOAA metadata](https://www.fisheries.noaa.gov/inport/item/76028), [USDA image metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

From the repository root, choose fresh scratch outputs. More than one `--tile-dir` may be supplied when the tiles are split between cache directories.

```sh
python docs/miami-recreation/handoff-5c/method/port_waterfront.py \
  --prior-port-geojson docs/miami-recreation/handoff-4c/islands/dodge-island-portmiami/features-additions.geojson \
  --tile-index /path/to/tileindex_fl2021_miami_dade_m10338.shp \
  --tile-dir /path/to/cloud-cache \
  --output /tmp/port-waterfront-audit-rerun.json

python docs/miami-recreation/handoff-5c/method/build_port_waterfront.py \
  --prior-port-geojson docs/miami-recreation/handoff-4c/islands/dodge-island-portmiami/features-additions.geojson \
  --lidar-audit /tmp/port-waterfront-audit-rerun.json \
  --output-dir /tmp/port-waterfront-rerun
```

The first script intersects the tile index and extracts each local query. North cruise berth lines run west to east in 4c, so the positive Shapely single-sided buffer in x-east/z-south coordinates samples the landward side. The five strips measure class-2 points at 0.5–22 m landward. Use the median from the 10–15 m strip at berths 4–6 and retain the adjacent strips to check sensitivity. Landside band width, changes in cap and adjacent pavement design, and the distance from the mapped edge govern the working uncertainty. The nearest 0.5–3.5 m band at berths 8–10 records 2021 historical terrain. Project chronology determines whether a modern crest is assigned.

Locate the two visible portal cap traces and adjoining exterior roadway strips against USDA imagery using the line endpoints embedded in the first script. Overlaid classified returns align with the major cap at both ends. The 1.5 m half-width class-6 upper quartile represents the structurally higher cap; the class-2 roadway median is the corresponding local exterior road height. Read the 2.5 and 4 m half-width output for sensitivity. The report's relative relief is the difference before rounding either height. Assigned uncertainty includes sample location, road slope and complex roof profile, so it is wider than the repeatability across strips.

The second script combines the audit and reviewed public facts. The 2025 image positions remain keyed to the inherited observation IDs. Fleet service year and measurements are by family, and wharf assignment is a public operator status read on the review date. The December read cannot independently date an individual position in a 2025 frame. The source facts and candidate groups are explicit in the second script. The two LinkedIn activity post timestamps in the feature were obtained by shifting each decimal activity ID right by 22 bits and interpreting the result as Unix milliseconds. This identifies publication date and the source text gives the construction observation.

Only derived measures, interpretations and citations are shipped. The tiles, source documents, source imagery and scratch material are external inputs.
