# Miami recreation research dossier

[Current research checkpoint](CHECKPOINT-2026-12-10.md) records the latest measurements, a corrected bridge/street-network interpretation, and the next bounded research passes. The [machine-readable export](data/README.md) and [requirements-only handoff](requirements/claude-city-rebuild-requirements.md) are the entry points for the later city rebuild.

**Research date:** 2026-12-10. **Status:** official-source inventory plus measured shoreline, sand, ground, landmark-footprint, three LiDAR roofs, road, and rail controls; eight bridge inventory records; NOAA tide-datum conversion; a transit feed sample; twelve inspected licensed photographs; and the [local-coordinate data export](data/README.md). This is an incomplete map dossier and is not authorization to replace the current game world.

## What is established

Free public sources exist for the shape of the land, two-foot ground elevations, classified LiDAR points, aerial photographs, building polygons and height attributes, street centerlines and pavement edges, road and bridge inventories, rail alignments, station locations, and navigational features. The linked records identify what can be downloaded. They do **not** establish that every real-world measurement has been extracted, quality checked, or incorporated into a single consistent map.

| Subject | Strongest source | Published detail | Research status |
| --- | --- | --- | --- |
| Ground elevation | [NOAA 2021 Miami-Dade DEM](https://www.fisheries.noaa.gov/inport/item/76039) | 2-foot bare-earth grid, NAVD88 | Three South Beach landward/mid-sand profiles and four Brickell Key/Miami River near-shore sites measured; one short riverfront hard-edge top sampled from LiDAR, continuous seawall geometry open |
| Roofs, bridge decks, other above-ground shapes | [NOAA 2018](https://www.fisheries.noaa.gov/inport/item/64464) and [2021 classified LiDAR](https://www.fisheries.noaa.gov/inport/item/76028) | Independent point-cloud epochs with bridge class | Leslie Hotel upper visible roof 16.00 m, Panorama Tower high roof 252.04 m, and Four Seasons Hotel Miami upper roof tier 236.735 m measured above nearby ground; six Brickell Bridge deck-top sections agree between 2018 and 2021; movable-leaf mechanics and rail profiles open |
| Land and beach edges | [NOAA CUSP shoreline](https://www.fisheries.noaa.gov/inport/item/60812), [2023 Miami orthophotos](https://www.fisheries.noaa.gov/inport/item/71599) | Vector shoreline; 0.25 m/pixel imagery in a smaller area | Eight October-2026-archive polygon controls and three 2023 visible-sand widths measured; per-segment source age/current widths open |
| Buildings | [Countywide BuildingFootprint2D](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprint2D_gdb/FeatureServer/0), [address-bearing county polygons](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/BuildingFootprintUBIDFolio_gdb/FeatureServer/0), [NOAA LiDAR](https://www.fisheries.noaa.gov/inport/item/76028) | Footprint polygons and roof heights | Three named polygon IDs/areas and three independent LiDAR roofs measured; architectural heights distinguished from roof surfaces and tips; bulk county height units still formally undocumented |
| Streets | [Miami-Dade street network](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services/StreetNetwork_gdb/FeatureServer/0), [pavement edges](https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/ArcGIS/rest/services/EdgeOfPavement_gdb/FeatureServer/0) | Centerlines, lane and direction fields, pavement outlines | Brickell 30 m paved cross-section and selected road endpoints/approach geometry measured; 3D grades open |
| Bridges | [FDOT GIS](https://www.fdot.gov/statistics/gis/default.shtm), [FHWA 2026 Florida bridge inventory](https://www.fhwa.dot.gov/bridge/nbi/nbi_data_2026.cfm), [2018/2021 NOAA LiDAR](transport/2021-brickell-lidar-deck-profile.md) | Bridge inventory plus class-17 deck surface | Eight named inventory records; six-section Brickell deck profile and approach checks measured; structural underside and leaf mechanism open |
| Trains | [Miami-Dade GIS rail layers](https://gisweb.miamidade.gov/arcgis/rest/services/MD_LandInformation/MapServer/layers), [county GTFS](https://www.miamidade.gov/global/transportation/open-data-feeds.page), [FDOT railroad routes](https://gis.fdot.gov/arcgis/rest/services/RCI_Layers/MapServer/10) | Routes, stations, schedules, rail corridors | Brickell/Government Center/MiamiCentral-side station points extracted; track/guideway elevations open |
| Bay floor and channels | [NOAA Miami coastal DEM](https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem:5166), [NOAA ENCs](https://www.charts.noaa.gov/ENCs/ENCs.shtml) | Approximate bathymetry and charted channels | Sources verified; local age/coverage not audited |

## Documents

Each folder has its own `TASK.md` so it can be handed to one Claude subagent without loading this entire dossier. Geography, Buildings, Transport, and Visual can deepen research in parallel. Rights checks their selected sources; Architecture should consume their results before finalizing interfaces.

- [Geography](geography/terrain-coast-water.md): terrain, coast, beaches, water, bathymetry, [one Miami River hard-edge crest pilot](geography/miami-river-hard-edge-crest.md), [four Brickell Key and Miami River ground controls](geography/brickell-river-ground-controls.md), [three measured South Beach sand-width and elevation transects](geography/south-beach-sand-profiles.md), [eight measured NOAA shoreline controls](geography/measured-coast-controls.md), [nine named location anchors](geography/coast-island-controls.md), and [NOAA tide-to-NAVD88 controls](geography/tidal-datum-controls.md).
- [Buildings](buildings/buildings-and-urban-form.md): footprint coverage, height availability, roofs, district massing, [ten named landmarks](buildings/landmark-control-register.md), [three matched polygon measurements](buildings/measured-landmark-footprints.md), and independent NOAA LiDAR roof checks for [Leslie Hotel](buildings/noaa-2021-leslie-roof.md), [Panorama Tower](buildings/noaa-2021-panorama-roof.md), and [Four Seasons Hotel Miami](buildings/noaa-2021-four-seasons-roof.md).
- [Transport](transport/transport-and-infrastructure.md): streets, bridges, trains, and infrastructure, with [six measured geometry controls](transport/measured-transport-controls.md), [street-attribute samples](transport/road-attribute-samples.md), [eight named bridge records](transport/bridge-control-points.md), [2018/2021 Brickell LiDAR deck profile](transport/2021-brickell-lidar-deck-profile.md), [PortMiami channel and tunnel controls](transport/portmiami-channel-tunnel-controls.md), [Miami International runway controls](transport/miami-international-runway-controls.md), [airport people-mover controls](transport/airport-people-mover-controls.md), [current rail stop/route controls](transport/rail-control-points.md), [central Miami rail supplement](transport/central-miami-rail-supplement.md), [train vehicle dimensions](transport/train-vehicle-controls.md), and [dated construction changes](transport/dated-infrastructure-changes.md).
- [Urban detail](urban-detail/urban-detail-sources-and-coverage.md): official park/beach/water polygons, beach access, marina and path layers, airport/port outlines, and Miami Beach public-tree points, with a [South Beach species mix](urban-detail/south-beach-tree-composition.md) and reuse caveats.
- [Visual references](visual/street-level-image-cross-check.md): nine inspected licensed photos plus [three pilot-area views](visual/2026-pilot-photo-controls.md), condensed into specs without an image bundle for Claude.
- [Rights and measurements](rights/rights-and-measurement-register.md): data reuse, source provenance, and targeted measurement checks.
- [Requirements handoff](requirements/claude-city-rebuild-requirements.md): geographic, visual, and measurement targets for a later rebuild, with a [compact measured control index](requirements/pilot-control-index.md). System design remains a separate task.

## Geographic scope to survey

The requested recreation spans Brickell and Downtown Miami; the Miami River; Biscayne Bay and its islands; South Beach and the wider Miami Beach barrier island; the Atlantic beaches; causeways, highways, and bridges; and rail service. The map boundary must be chosen explicitly before claiming completeness. Airport, PortMiami, canals, parks, marina edges, and the nearby rail corridor should be included in the inventory even if some become background scenery.

## Fidelity target

The target is **recognizable, convincing Miami at game speed**, not survey-grade reproduction. Use three levels of effort:

1. **Anchor accurately:** coastline/island silhouette, Brickell and South Beach street topology, major causeways and bridge profiles, rail corridors, and the most visible skyline landmarks.
2. **Match measured patterns:** ordinary block dimensions, building massing, beach width, seawalls, smaller bridges, and station shapes can be sampled and extrapolated within each district.
3. **Approximate deliberately:** minor facades, street furniture, vegetation placement, and interiors can be authored for visual coherence and gameplay. Label substantial guesses so they can be improved later.

The test is whether a player familiar with Miami recognizes locations, route relationships, and views without noticing obvious scale or placement errors. This makes a small set of calibrated control points more useful than measuring every asset.

## What remains before a faithful rebuild can be specified

1. Extend the sampled vectors, orthophoto, DEM, and LiDAR across one shared area of interest. The first sand/ground profiles, three roof samples, and a six-section Brickell deck-top profile are measured; bridge mechanics/underside, rail profiles, precise tower shaft outlines, and more shoreline dates remain. Confirm building height units and elevations against additional known sites.
2. Build a named feature register for the **high-visibility anchors**: principal buildings, bridges, highways, stations, beaches, islands, waterfront edges, port, and airport. Record which secondary features are inferred from local patterns.
3. Check version conflicts: 2021 ground and LiDAR, 2023 imagery, 2024 footprint updates, and 2026 road/bridge records cannot be assumed to depict one moment in time.
4. Choose a reference year and record manual corrections for newer construction, roadworks, shoreline movement, and demolition.
5. Decide whether the game is geographically exact or an edited playable Miami. Both need a source-of-truth map and a documented scale policy.

Small public GIS **geometry and attribute samples**, one NOAA shoreline ZIP, selected LiDAR tiles, and selected orthophoto/DEM tiles were measured outside the game. No third-party geometry, imagery, or dataset has been imported into the game by this research pass.
