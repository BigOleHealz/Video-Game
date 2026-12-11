# Central Miami rail and people-mover supplement

**Checked 2026-12-10.** This is a source register for the MiamiCentral–Downtown–Brickell rail area. It distinguishes confirmed station connections and published point coordinates from physical dimensions that still require measurement. It is not an imported track model.

## Confirmed connections and anchors

| Place or service | Confirmed official fact | Geometry confidence |
| --- | --- | --- |
| MiamiCentral | [Brightline](https://www.gobrightline.com/train-stations/fl/miami) and [Tri-Rail](https://www.tri-rail.com/stations/miami-central) both list **600 NW 1st Avenue, Miami, FL 33136**. Tri-Rail identifies ticket machines on its **Track 4 and Track 5 platforms**. | Address and track labels are confirmed; platform coordinates, widths, heights, and rail elevations are not. |
| MiamiCentral transfers | [Tri-Rail](https://www.tri-rail.com/stations/miami-central) lists Metrorail at **Government Center or Historic Overtown**, and Metromover at **Government Center or Wilkie D. Ferguson, Jr.** [Miami-Dade's destination guide](https://www.miamidade.gov/global/transportation/web-component/popular-destinations.page) names Historic Overtown/Lyric Theatre and Wilkie D. Ferguson, Jr. as the Brightline-station connections. | These are passenger connections, not a claim that all systems share one platform or rail alignment. |
| Metrorail | [Miami-Dade](https://www.miamidade.gov/global/transportation/metrorail.page) describes a **25-mile dual-track system** and identifies Historic Overtown/Lyric Theatre as the Brightline transfer. Its [system map](https://www.miamidade.gov/resources/transportation_publicworks/documents/metrorail-map.pdf) locates Government Center and the Downtown/Brickell station chain. | System length is not a measured length for the pilot area; guideway elevation and individual track spacing are open. |
| Metromover | The county's [Metromover map](https://www.miamidade.gov/resources/transportation_publicworks/documents/metromover-map.pdf) locates the **Omni, Inner, and Brickell loops**. Wilkie D. Ferguson, Jr. is the MiamiCentral side transfer; Government Center is a Metrorail transfer; Brickell Loop continues through Brickell City Centre, Brickell, and Financial District. | Route topology and station order are confirmed; schematic line spacing is not engineering geometry. |

The county's [current static GTFS feed](https://www.miamidade.gov/global/transportation/open-data-feeds.page), sampled in [rail control points](rail-control-points.md), supplies stop coordinates and service shapes. Examples: Brickell Metrorail southbound `25.763833, -80.195532`; Brickell Metromover `25.762664, -80.195261`; Government Center Metromover `25.775864, -80.196093`. These are **stop anchors**, not platform corners or track survey points. The sampled feed covers November 23, 2026–April 25, 2027; retain that snapshot date when using it.

## Free geometry and feed sources

| Source | Usable records | Limit for a game model |
| --- | --- | --- |
| Miami-Dade [Metrorail stations](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/50), [Metrorail line](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/51), [Metromover stations](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/52), and [Metromover line](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/53) | Official station points and two-dimensional line geometry. The [county layer catalog](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/layers) lists station names/coordinates and line route fields. | `HasZ: false`; no guideway or platform height. Query by area and paginate before treating linework as complete. |
| [Miami-Dade GTFS](https://www.miamidade.gov/global/transportation/open-data-feeds.page) | `shapes.txt`, `stops.txt`, route and trip data for Metrorail, Metromover, and bus connections. | Service traces can simplify or duplicate physical tracks. The county feed does not include Brightline or Tri-Rail operators. |
| [FDOT railroad routes](https://gis.fdot.gov/arcgis/rest/services/RCI_Layers/MapServer/10) | Statewide railroad route polylines and route/mileage fields; check the MiamiCentral approach and FEC/Tri-Rail corridors. | A route line does not establish individual track centers, track count, switches, ownership, or elevation. |
| [Brightline official GTFS index](https://feed.gobrightline.com/) | Public `bl_gtfs.zip` for Brightline stops, shapes, and service; index showed a December 7, 2026 file. | Free access is confirmed. Reuse terms for bundling the feed or derived game data need separate confirmation. |
| [Tri-Rail MiamiCentral station page](https://www.tri-rail.com/stations/miami-central) and [system map](https://www.tri-rail.com/pages/view/system-map) | Operator-confirmed station, transfers, track labels, and route context. | The pages do not supply surveyed platform polygons or guideway sections; reuse terms for operator map artwork are separate from factual measurements. |

## Measurements still needed

1. Extract Downtown/Brickell GIS lines and station points, then register an official point and route ID for each station from Historic Overtown through Brickell and Financial District. Cross-check against the dated GTFS feed and the county's current map.
2. Measure MiamiCentral approach and platforms, Metrorail/Metromover guideway heights, platform lengths and widths, parallel-track spacing, switches, support spacing, and vertical clearance from the [2021 Miami-Dade LiDAR](https://www.fisheries.noaa.gov/inport/item/76028), with manual sections at street crossings and the Miami River. Record the vertical datum and acquisition year.
3. Verify Tri-Rail and Brightline rail separation, platform numbering, and any changes since the GIS/imagery acquisition dates using operator station material and current site-specific views. Do not infer a deck profile from the bare-earth DEM or the two-dimensional GTFS trace.
4. Ask the county or operators about specific reuse rights before shipping their feed extracts or map artwork. Factual station positions can guide an independently generated model; the source record should still keep publisher, URL, date, and license status.

