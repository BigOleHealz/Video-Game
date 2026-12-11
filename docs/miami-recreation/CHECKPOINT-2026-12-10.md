# Miami research checkpoint — 2026-12-10

**Scope remains research and requirements.** The folder contains source inventory, measured pilot controls, street-level visual notes, rights cautions, a requirements-only Claude handoff, and local-coordinate data exports. No game code, 3D asset, or geographic dataset has been integrated into the playable game. The user wants a convincing, recognizable Miami, accepts small deliberate approximations, prefers free accurate sources, and wants separate folders a Claude subagent can read selectively. This is **not a complete city reconstruction spec**.

## Measurements added in this batch

- [NOAA CUSP shore polygon controls](geography/measured-coast-controls.md): Brickell Key and South Beach island widths and the Miami River mouth opening. [2023 imagery and 2021 DEM transects](geography/south-beach-sand-profiles.md): three South Beach visible-sand widths and landward/mid-sand elevations. [Virginia Key tide datums](geography/tidal-datum-controls.md) keep water levels distinct from NAVD88 terrain.
- [Brickell river-bank ground](geography/brickell-river-ground-controls.md) and one [hard-edge top](geography/miami-river-hard-edge-crest.md): a 1.08 m NAVD88 local surface, **not** a measured vertical seawall face or continuous crest.
- Address-matched county [landmark footprints](buildings/measured-landmark-footprints.md) and reproducible 2021 NOAA LiDAR upper-roof checks: [Leslie Hotel](buildings/noaa-2021-leslie-roof.md) 16.00 m, [Panorama Tower](buildings/noaa-2021-panorama-roof.md) 252.04 m, [Four Seasons Hotel Miami](buildings/noaa-2021-four-seasons-roof.md) 236.735 m **above nearby ground**. A visible roof is a different measure from an architectural top or tip.
- [Brickell Avenue paved width and transport controls](transport/measured-transport-controls.md), [FHWA bridge inventory samples](transport/bridge-control-points.md), [train vehicle dimensions](transport/train-vehicle-controls.md), [PortMiami tunnel/channel specs](transport/portmiami-channel-tunnel-controls.md), [FAA Miami International runway sizes](transport/miami-international-runway-controls.md), and [three separate airport people-mover systems](transport/airport-people-mover-controls.md).
- [Brickell Avenue Bridge profile](transport/2021-brickell-lidar-deck-profile.md): six class-17 deck-top medians measured from separate 2018 and 2021 NOAA LiDAR acquisitions. They agree within 0.022 m at the sampling sections. North class-2 samples lie beyond the NOAA bridge polygon and are road-approach controls. The 2023 orthophoto is visually ambiguous around tall buildings; it does not independently prove the deck elevations.
- Twelve licensed photos inspected and condensed into [visual specs](visual/street-level-image-cross-check.md); a [South Beach public-tree sample](urban-detail/south-beach-tree-composition.md) describes species rhythm, with city layer reuse unresolved.

## Correction to retain

The county `StreetNetwork` line `94038` is a **110.15 m connected SE 2nd Avenue segment**, joining Brickell Avenue line `38009`; it is **not** a missing 110.15 m bridge gap. The initial one-segment bridge sampling axis was replaced with a piecewise Brickell/SE 2nd Avenue axis. Use the final six-section coordinates in the [bridge profile](transport/2021-brickell-lidar-deck-profile.md) and [compact index](requirements/pilot-control-index.md), not earlier notes or chat summaries. The cross-epoch LiDAR/NOAA bridge polygon/FHWA/FDOT evidence supports the deck attribution despite a confusing aerial appearance.

## Next independent research passes

1. **Transport:** sample Metrorail and Metromover guideway Z, station platforms, and another visually dominant bridge; reconcile the I-395 construction state against the chosen map year. Keep deck top, underside clearance, and tide/chart datum separate.
2. **Buildings:** extract more Brickell/Downtown tower shaft footprints and roofs plus representative South Beach block massing. Resolve the county height-field unit/definition from county metadata or more independent controls.
3. **Geography:** extend dated shoreline/beach transects and river/bay hard-edge samples. Survey more of the barrier island and islands before extrapolating a coast treatment.
4. **Visual/urban detail:** inspect licensed views of beach accesses, rail platforms, PortMiami, and major causeways; tie each observation to date, direction, and a mapped feature. Check city-tree item reuse terms before exporting points.
5. **Consolidation:** choose the map boundary and target reference year; then create a machine-readable control register with source IDs, coordinates, CRS, vertical datum, acquisition date, measurement definition, and confidence. The [requirements handoff](requirements/claude-city-rebuild-requirements.md) records current targets and gaps; it does not trigger city implementation.

Use each folder's `TASK.md` for a bounded Claude subagent assignment. The [dossier index](README.md) links all topic files and source pages.
