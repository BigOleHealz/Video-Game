# Rail and people-mover control points

**Source inspected 2026-12-10:** Miami-Dade's [current static GTFS ZIP](https://www.miamidade.gov/transit/googletransit/current/google_transit.zip), linked from its [official feed page](https://www.miamidade.gov/global/transportation/open-data-feeds.page). The downloaded feed's calendar covers **November 23, 2026–April 25, 2027**. These are service-stop and route-shape records, not surveyed track, platform, or elevated guideway geometry. Retain the ZIP snapshot and date for any implementation.

| GTFS route ID | Label in feed | GTFS mode | Unique route-shape IDs | Distinct stop IDs in route trips |
| --- | --- | --- | ---: | ---: |
| `31612` | Regular Metrorail service | Rail | 9 | 46 (including northbound/southbound stop IDs) |
| `14457` | Metromover Inner Loop | Tram/light rail code | 2 | 9 |
| `14456` | Metromover Omni/Brickell Outer Loop | Tram/light rail code | 4 | 35 (several duplicate platform names) |
| `14458` | Airport People Mover | Tram/light rail code | 2 | 2 |

Route-shape IDs represent direction/branch/service patterns and are not necessarily a full-system length. Do not sum them to claim network kilometres. The GTFS feed does **not** include Brightline or Tri-Rail as route operators; [FDOT's railroad route layer](https://gis.fdot.gov/arcgis/rest/services/RCI_Layers/MapServer/10) is a corridor reference, and separate operator sources will be needed for stations/service if those are inside the playable scope.

## Selected official stop coordinates

These coordinates are from `stops.txt` in the same ZIP. Duplicate IDs at identical coordinates likely represent different service patterns/platform records. Use as route and station anchors, not precise station-building corners.

| Stop ID | GTFS stop name | Latitude | Longitude |
| --- | --- | ---: | ---: |
| `9514` | Brickell Station Rail southbound | 25.763833 | -80.195532 |
| `9515` | Brickell Station Rail northbound | 25.763828 | -80.195420 |
| `802`/`820` | Brickell Metromover Station | 25.762664 | -80.195261 |
| `804`/`818` | Brickell City Centre Metromover Station | 25.766888 | -80.192121 |
| `801`/`821` | Financial District Metromover Station | 25.760381 | -80.192881 |
| `813` | Government Center Metromover Station | 25.775864 | -80.196093 |
| `799`/`827` | Miami Worldcenter Station | 25.782476 | -80.190643 |
| `10494` | Miami International Airport Station southbound | 25.797965 | -80.258590 |
| `10495` | Miami International Airport Station northbound | 25.798002 | -80.258746 |

The Brickell-to-Downtown station chain gives immediately usable map control points. For a visual rail model, validate the GTFS traces against [county line GIS](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/layers), [2021 LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), and street-level views. Missing: platform length and roof shape, guideway height, track count, exact curve radius, train dimensions, and current construction changes.
